import { NextResponse, type NextRequest } from "next/server"

import { getSession } from "@/lib/auth/session"
import { PREFLIGHT_MAX_FAQ_COUNT } from "@/lib/campaign-preflight"
import {
  CAMPAIGN_PREFLIGHT_MAX_BODY_BYTES,
  CampaignPreflightRequestSchema,
  deriveCampaignPreflightRateLimitKey,
  isCampaignPreflightRateLimited,
  runCampaignPreflight,
} from "@/server/campaign-preflight/preflight-service"
import { isSameOriginRequest, readBoundedJsonBody } from "@/server/dosclaw-chat"

export const dynamic = "force-dynamic"
export const maxDuration = 90

const SECURITY_HEADERS: Readonly<Record<string, string>> = {
  "Cache-Control": "no-store",
  "X-Content-Type-Options": "nosniff",
}

function jsonResponse(body: unknown, status: number, extraHeaders?: Record<string, string>): NextResponse {
  return NextResponse.json(body, {
    status,
    headers: { ...SECURITY_HEADERS, ...extraHeaders },
  })
}

function bodyErrorMessageVi(error: string, status: 400 | 413 | 415): string {
  if (status === 413 || error === "payload_too_large") {
    return "Nội dung bản nháp gửi kiểm tra vượt quá giới hạn tối đa 24 KB. Vui lòng rút gọn nội dung trước khi thử lại."
  }
  if (status === 415 || error === "unsupported_media_type") {
    return "Định dạng yêu cầu không hợp lệ (cần Content-Type: application/json)."
  }
  if (error === "invalid_json") {
    return "Nội dung JSON gửi lên không hợp lệ."
  }
  return "Dữ liệu bản nháp chiến dịch gửi lên không hợp lệ."
}

/**
 * POST /api/campaigns/ai-preflight (Give v30 Phase 1, DOS/Give#631)
 *
 * Authenticated AI Campaign Pre-Flight & Decree 93 Transparency Coach:
 * 1. Same-origin CSRF check (`403`)
 * 2. Authenticated session check via `getSession()` (`401`)
 * 3. Strict `application/json` + 24 KB streaming body cap (`415` / `413` / `400`)
 * 4. Strict Zod schema & 47-bank NAPAS BIN allowlist validation (`400`)
 * 5. Read-only durable cross-instance HMAC-SHA256 rate-limit pre-check (`8 req / 15 min`,
 *    NEVER consumes quota) + global daily cap (`429` / `503` + `Retry-After`)
 * 6. RLS-scoped PostgREST JWT verification + owner / `#264` co-organizer isolation (`401`/`403`)
 *    followed by post-authz durable quota consumption + live DOSafe + DOS Claw /
 *    deterministic coaching (`200`, `Cache-Control: no-store`, `X-Content-Type-Options: nosniff`)
 */
function normalizeRequestBody(raw: unknown): unknown {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    return raw
  }
  const record = raw as Record<string, unknown>
  if (
    typeof record.faqCount === "number" &&
    Number.isFinite(record.faqCount) &&
    Number.isInteger(record.faqCount) &&
    record.faqCount >= 0
  ) {
    return {
      ...record,
      faqCount: Math.min(PREFLIGHT_MAX_FAQ_COUNT, record.faqCount),
    }
  }
  return raw
}

export async function POST(request: NextRequest) {
  if (!isSameOriginRequest(request)) {
    return jsonResponse(
      {
        error: "forbidden",
        messageVi: "Yêu cầu không hợp lệ do khác nguồn gốc (origin).",
      },
      403
    )
  }

  const session = await getSession()
  if (!session) {
    return jsonResponse(
      {
        error: "unauthorized",
        messageVi: "Vui lòng đăng nhập để sử dụng tính năng kiểm tra tiền kiểm chiến dịch bằng AI.",
      },
      401
    )
  }

  const bodyResult = await readBoundedJsonBody(request, CAMPAIGN_PREFLIGHT_MAX_BODY_BYTES)
  if (!bodyResult.ok) {
    return jsonResponse(
      {
        error: bodyResult.error,
        messageVi: bodyErrorMessageVi(bodyResult.error, bodyResult.status),
      },
      bodyResult.status
    )
  }

  const validated = CampaignPreflightRequestSchema.safeParse(normalizeRequestBody(bodyResult.data))
  if (!validated.success) {
    const firstIssue = validated.error.issues[0]?.message
    return jsonResponse(
      {
        error: "invalid_input",
        messageVi:
          firstIssue && firstIssue.includes("NAPAS")
            ? firstIssue
            : "Dữ liệu bản nháp chiến dịch chưa đúng định dạng hoặc vượt giới hạn cho phép.",
      },
      400
    )
  }

  // 5. Read-only durable per-user + global daily rate-limit pre-check (never
  //    consumes quota before PostgREST verifies the JWT & campaign access inside
  //    `runCampaignPreflight`).
  const clientKey = deriveCampaignPreflightRateLimitKey({
    userId: session.user.id,
  })
  const rateLimit = await isCampaignPreflightRateLimited(clientKey)
  if (!rateLimit.allowed) {
    const retryAfterSeconds = Math.max(1, Math.ceil(rateLimit.retryAfterSeconds))
    if (rateLimit.scope === "store_unavailable") {
      return jsonResponse(
        {
          error: "ai_unavailable",
          messageVi:
            "Tính năng kiểm tra tiền kiểm AI tạm thời gián đoạn do hệ thống kiểm soát lưu lượng chưa sẵn sàng. Vui lòng thử lại sau ít phút.",
          retryAfterSeconds,
        },
        503,
        { "Retry-After": String(retryAfterSeconds) }
      )
    }
    const messageVi =
      rateLimit.scope === "global"
        ? "Hệ thống đã đạt hạn mức kiểm tra tiền kiểm AI trong ngày để bảo đảm dịch vụ ổn định. Vui lòng thử lại vào ngày mai."
        : `Bạn đã dùng quá giới hạn kiểm tra tiền kiểm AI (${rateLimit.limit} lần mỗi 15 phút). Vui lòng thử lại sau ${retryAfterSeconds} giây.`
    return jsonResponse(
      {
        error: "rate_limited",
        messageVi,
        retryAfterSeconds,
      },
      429,
      { "Retry-After": String(retryAfterSeconds) }
    )
  }

  try {
    const result = await runCampaignPreflight(validated.data, session)
    if (!result.ok) {
      if ((result.status === 429 || result.status === 503) && result.retryAfterSeconds !== undefined) {
        const retryAfterSeconds = Math.max(1, Math.ceil(result.retryAfterSeconds))
        return jsonResponse(
          {
            error: result.error,
            messageVi: result.messageVi,
            retryAfterSeconds,
          },
          result.status,
          { "Retry-After": String(retryAfterSeconds) }
        )
      }
      return jsonResponse(
        {
          error: result.error,
          messageVi: result.messageVi,
        },
        result.status
      )
    }

    return jsonResponse(result.data, 200)
  } catch {
    return jsonResponse(
      {
        error: "preflight_failed",
        messageVi: "Không thể chạy kiểm tra tiền kiểm AI lúc này. Vui lòng thử lại sau ít phút.",
      },
      500
    )
  }
}
