import { NextResponse, type NextRequest } from "next/server"

import { isSameOriginRequest, readBoundedJsonBody } from "@/server/dosclaw-chat"
import {
  AI_MAPPER_MAX_BODY_BYTES,
  AiColumnMapRequestSchema,
  checkAiColumnMapperRateLimit,
  deriveAiColumnMapperClientKey,
  mapStatementColumnsWithAi,
} from "@/server/statement-checker/ai-column-mapper"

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
    return "Dữ liệu mẫu gửi đi vượt quá giới hạn tối đa 8 KB. Vui lòng chỉ gửi phần tiêu đề và tối đa 3 dòng mẫu."
  }
  if (status === 415 || error === "unsupported_media_type") {
    return "Định dạng yêu cầu không hợp lệ (cần Content-Type: application/json)."
  }
  if (error === "invalid_json") {
    return "Nội dung JSON gửi lên không hợp lệ."
  }
  return "Dữ liệu mẫu sao kê gửi lên không hợp lệ."
}

/**
 * POST /api/statement-checker/ai-map-columns (DOS/Give#608)
 *
 * Opt-in privacy-safe AI column mapper for exotic Vietnamese bank statements:
 * - Same-origin CSRF protection
 * - Strict `application/json` + 8,192-byte streaming body cap (header + actual read bytes)
 * - Strict Zod validation (2–15 rows, <= 16 columns)
 * - Per-IP HMAC-SHA256 rate limit (5 requests / 15 minutes)
 * - DOS Claw provider only (no Vercel AI Gateway fallback); returns ONLY `DetectedBankLayout`
 * - Zero logging of raw rows, filenames, or PII; `Cache-Control: no-store`
 */
export async function POST(request: NextRequest) {
  const clientKey = deriveAiColumnMapperClientKey(request.headers)

  if (!isSameOriginRequest(request)) {
    const originCheckLimit = await checkAiColumnMapperRateLimit(clientKey, { includeGlobalCap: false })
    if (!originCheckLimit.allowed && originCheckLimit.scope === "client") {
      const retryAfterSeconds = Math.max(1, Math.ceil(originCheckLimit.retryAfterSeconds))
      return jsonResponse(
        {
          error: "rate_limited",
          messageVi: `Bạn đã dùng quá giới hạn nhận diện cột bằng AI (5 lần mỗi 15 phút). Vui lòng thử lại sau ${retryAfterSeconds} giây, hoặc chọn cột thủ công.`,
          retryAfterSeconds,
        },
        429,
        { "Retry-After": String(retryAfterSeconds) }
      )
    }
    return jsonResponse(
      {
        error: "forbidden",
        messageVi: "Yêu cầu không hợp lệ do khác nguồn gốc (origin).",
      },
      403
    )
  }

  const bodyResult = await readBoundedJsonBody(request, AI_MAPPER_MAX_BODY_BYTES)
  if (!bodyResult.ok) {
    return jsonResponse(
      {
        error: bodyResult.error,
        messageVi: bodyErrorMessageVi(bodyResult.error, bodyResult.status),
      },
      bodyResult.status
    )
  }

  const validated = AiColumnMapRequestSchema.safeParse(bodyResult.data)
  if (!validated.success) {
    return jsonResponse(
      {
        error: "invalid_input",
        messageVi:
          "Dữ liệu mẫu gửi lên chưa đúng cấu trúc (cần từ 2 đến 15 dòng và tối đa 16 cột, có tối thiểu 2 cột dữ liệu).",
      },
      400
    )
  }

  const limit = await checkAiColumnMapperRateLimit(clientKey)
  if (!limit.allowed) {
    const retryAfterSeconds = Math.max(1, Math.ceil(limit.retryAfterSeconds))
    if (limit.scope === "store_unavailable") {
      return jsonResponse(
        {
          error: "ai_unavailable",
          messageVi:
            "Dịch vụ AI hỗ trợ nhận diện cột tạm thời gián đoạn do hệ thống kiểm soát lưu lượng chưa sẵn sàng. Bạn vẫn có thể chọn cột thủ công trực tiếp trên trình duyệt.",
          retryAfterSeconds,
        },
        503,
        { "Retry-After": String(retryAfterSeconds) }
      )
    }
    const messageVi =
      limit.scope === "global"
        ? "Hệ thống đã đạt hạn mức nhận diện cột bằng AI trong ngày để bảo đảm dịch vụ ổn định. Bạn vẫn có thể chọn cột thủ công hoặc xuất sao kê định dạng CSV/Excel chuẩn để đối chiếu ngay."
        : `Bạn đã dùng quá giới hạn nhận diện cột bằng AI (5 lần mỗi 15 phút). Vui lòng thử lại sau ${retryAfterSeconds} giây, hoặc chọn cột thủ công.`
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

  const result = await mapStatementColumnsWithAi(validated.data)
  if (!result.ok) {
    return jsonResponse(
      {
        error: "ai_unavailable",
        messageVi: result.messageVi,
      },
      503
    )
  }

  return jsonResponse(
    {
      layout: result.layout,
      provider: result.provider,
      confidence: result.confidence,
    },
    200
  )
}
