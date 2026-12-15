import { NextResponse, type NextRequest } from "next/server"

import { getSession } from "@/lib/auth/session"
import {
  ClosingImpactAiRequestSchema,
  type ClosingImpactAiErrorCode,
  type ClosingImpactAiErrorResponse,
  type ClosingImpactAiResponse,
} from "@/lib/closing-impact-assistant"
import {
  CLOSING_IMPACT_AI_MAX_BODY_BYTES,
  isClosingImpactAiRateLimited,
  runClosingImpactAiCoach,
} from "@/server/closing-impact-ai/impact-coach"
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

function errorResponse(
  status: number,
  code: ClosingImpactAiErrorCode,
  error: string,
  extra?: { retryAfterSeconds?: number; headers?: Record<string, string> }
): NextResponse {
  const payload: ClosingImpactAiErrorResponse = {
    ok: false,
    code,
    error,
    ...(extra?.retryAfterSeconds !== undefined ? { retryAfterSeconds: extra.retryAfterSeconds } : {}),
  }
  return jsonResponse(payload, status, extra?.headers)
}

function mapBodyError(error: string, status: 400 | 413 | 415): { code: ClosingImpactAiErrorCode; messageVi: string } {
  if (status === 413 || error === "payload_too_large") {
    return {
      code: "PAYLOAD_TOO_LARGE",
      messageVi: "Nội dung báo cáo tổng kết gửi kiểm tra vượt quá giới hạn tối đa 16 KB. Vui lòng rút gọn rồi thử lại.",
    }
  }
  if (status === 415 || error === "unsupported_media_type") {
    return {
      code: "UNSUPPORTED_MEDIA_TYPE",
      messageVi: "Định dạng yêu cầu không hợp lệ (cần Content-Type: application/json).",
    }
  }
  if (error === "invalid_json") {
    return {
      code: "INVALID_INPUT",
      messageVi: "Nội dung JSON gửi lên không hợp lệ.",
    }
  }
  return {
    code: "INVALID_INPUT",
    messageVi: "Dữ liệu báo cáo tổng kết gửi lên không hợp lệ.",
  }
}

/**
 * POST /api/campaigns/impact-report-ai-check (Give v32A Phase 1, DOS/Give#663)
 *
 * Authenticated opt-in AI Closing Impact Report Coach & Decree 13/93 Check:
 * 1. Same-origin CSRF check (`isSameOriginRequest`) -> `403 FORBIDDEN_ORIGIN`
 * 2. Authenticated session check (`getSession`) -> `401 UNAUTHORIZED`
 * 3. Strict `application/json` + 16 KiB streaming body cap (`415` / `413` / `400`)
 * 4. Strict Zod request validation (`400 INVALID_INPUT`)
 * 5. Read-only durable per-user HMAC + global daily rate-limit pre-check (`10 req / 15 min`, NEVER consumes quota) -> `429` / `503` + `Retry-After`
 * 6. Execute `runClosingImpactAiCoach` under `dbAs(session.accessToken)` (`owner` with
 *    whitelisted public BigInt totals OR `#264` editor `content_only`, mutating rate-limit
 *    consumption AFTER PostgREST authz & status eligibility check)
 *
 * Every response (success and error) carries `Cache-Control: no-store` and
 * `X-Content-Type-Options: nosniff`.
 */
export async function POST(request: NextRequest) {
  // 1. Same-origin CSRF defense
  if (!isSameOriginRequest(request)) {
    return errorResponse(403, "FORBIDDEN_ORIGIN", "Yêu cầu không hợp lệ do khác nguồn gốc (origin).")
  }

  // 2. Authenticated session check
  const session = await getSession()
  if (!session) {
    return errorResponse(401, "UNAUTHORIZED", "Vui lòng đăng nhập để sử dụng trợ lý báo cáo tổng kết chiến dịch.")
  }

  // 3. Strict application/json + 16 KiB streaming body cap
  const bodyResult = await readBoundedJsonBody(request, CLOSING_IMPACT_AI_MAX_BODY_BYTES)
  if (!bodyResult.ok) {
    const mapped = mapBodyError(bodyResult.error, bodyResult.status)
    return errorResponse(bodyResult.status, mapped.code, mapped.messageVi)
  }

  // 4. Strict Zod validation
  const validated = ClosingImpactAiRequestSchema.safeParse(bodyResult.data)
  if (!validated.success) {
    return errorResponse(
      400,
      "INVALID_INPUT",
      "Dữ liệu báo cáo tổng kết chưa đúng định dạng hoặc vượt quá giới hạn cho phép."
    )
  }

  // 5. Read-only durable per-user + global daily rate-limit pre-check (never
  //    consumes quota before PostgREST verifies the JWT & campaign access).
  const rateLimitPreCheck = await isClosingImpactAiRateLimited(session.user.id)
  if (!rateLimitPreCheck.allowed) {
    const retryAfterSeconds = Math.max(1, Math.ceil(rateLimitPreCheck.retryAfterSeconds))
    if (rateLimitPreCheck.scope === "store_unavailable") {
      return errorResponse(
        503,
        "AI_UNAVAILABLE",
        "Trợ lý báo cáo tổng kết AI tạm thời gián đoạn do hệ thống kiểm soát lưu lượng chưa sẵn sàng. Bạn vẫn có thể sử dụng bộ đối soát và che dữ liệu cá nhân trên trình duyệt.",
        {
          retryAfterSeconds,
          headers: { "Retry-After": String(retryAfterSeconds) },
        }
      )
    }
    const messageVi =
      rateLimitPreCheck.scope === "global"
        ? "Hệ thống đã đạt hạn mức trợ lý báo cáo tổng kết AI trong ngày để bảo đảm dịch vụ ổn định. Bạn vẫn có thể sử dụng bộ đối soát và kiểm tra dữ liệu cá nhân trên trình duyệt, hoặc thử lại vào ngày mai."
        : `Bạn đã dùng hết ${rateLimitPreCheck.limit} lượt trợ lý báo cáo tổng kết AI trong 15 phút qua. Vui lòng thử lại sau ${retryAfterSeconds} giây; bộ đối soát và kiểm tra dữ liệu cá nhân trên trình duyệt vẫn luôn hoạt động.`
    return errorResponse(429, "RATE_LIMITED", messageVi, {
      retryAfterSeconds,
      headers: { "Retry-After": String(retryAfterSeconds) },
    })
  }

  // 6. Execute RLS-only closing impact report AI coach
  try {
    const result = await runClosingImpactAiCoach(validated.data, session)
    if (!result.ok) {
      if ((result.status === 429 || result.status === 503) && result.retryAfterSeconds !== undefined) {
        const retryAfterSeconds = Math.max(1, Math.ceil(result.retryAfterSeconds))
        return errorResponse(result.status, result.code, result.error, {
          retryAfterSeconds,
          headers: { "Retry-After": String(retryAfterSeconds) },
        })
      }
      return errorResponse(result.status, result.code, result.error)
    }

    return jsonResponse(result.data satisfies ClosingImpactAiResponse, 200)
  } catch {
    return errorResponse(
      500,
      "INTERNAL_ERROR",
      "Không thể chạy trợ lý báo cáo tổng kết lúc này. Bạn vẫn có thể sử dụng bộ đối soát và che dữ liệu cá nhân trên trình duyệt."
    )
  }
}
