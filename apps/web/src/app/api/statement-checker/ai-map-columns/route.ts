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
 * - DOS Claw primary + Vercel AI Gateway fallback; returns ONLY `DetectedBankLayout`
 * - Zero logging of raw rows, filenames, or PII; `Cache-Control: no-store`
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

  const clientKey = deriveAiColumnMapperClientKey(request.headers)
  const limit = checkAiColumnMapperRateLimit(clientKey)
  if (!limit.allowed) {
    const retryAfterSeconds = Math.max(1, Math.ceil(limit.retryAfterSeconds))
    return jsonResponse(
      {
        error: "rate_limited",
        messageVi: `Bạn đã dùng quá giới hạn nhận diện cột bằng AI (5 lần mỗi 15 phút). Vui lòng thử lại sau ${retryAfterSeconds} giây.`,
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
