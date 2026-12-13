import { NextResponse, type NextRequest } from "next/server"

import { getSession } from "@/lib/auth/session"
import {
  CAMPAIGN_PREFLIGHT_MAX_BODY_BYTES,
  CampaignPreflightRequestSchema,
  checkCampaignPreflightRateLimit,
  deriveCampaignPreflightRateLimitKey,
  runCampaignPreflight,
} from "@/server/campaign-preflight/preflight-service"
import { isSameOriginRequest, readBoundedJsonBody } from "@/server/dosclaw-chat"

export const dynamic = "force-dynamic"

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
 * 5. Dedicated HMAC-SHA256 sliding-window rate limit (`8 req / 15 min`, `429` + `Retry-After`)
 * 6. RLS-scoped owner / `#264` co-organizer isolation (`403` for unowned `campaignId`) +
 *    live DOSafe + DOS Claw / AI Gateway / deterministic coaching (`200`, `Cache-Control: no-store`,
 *    `X-Content-Type-Options: nosniff`)
 */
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

  const validated = CampaignPreflightRequestSchema.safeParse(bodyResult.data)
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

  const clientKey = deriveCampaignPreflightRateLimitKey({
    userId: session.user.id,
    headers: request.headers,
  })
  const rateLimit = checkCampaignPreflightRateLimit(clientKey)
  if (!rateLimit.allowed) {
    const retryAfterSeconds = Math.max(1, Math.ceil(rateLimit.retryAfterSeconds))
    return jsonResponse(
      {
        error: "rate_limited",
        messageVi: `Bạn đã dùng quá giới hạn kiểm tra tiền kiểm AI (${rateLimit.limit} lần mỗi 15 phút). Vui lòng thử lại sau ${retryAfterSeconds} giây.`,
        retryAfterSeconds,
      },
      429,
      { "Retry-After": String(retryAfterSeconds) }
    )
  }

  try {
    const result = await runCampaignPreflight(validated.data, session)
    if (!result.ok) {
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
