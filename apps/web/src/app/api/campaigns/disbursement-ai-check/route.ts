import { NextResponse, type NextRequest } from "next/server"

import { getSession } from "@/lib/auth/session"
import {
  DISBURSEMENT_AI_ALLOWED_MIMES,
  DISBURSEMENT_AI_MAX_BYTES,
  type DisbursementAiCheckErrorResponse,
  type DisbursementAiCheckResponse,
  type DisbursementAiErrorCode,
} from "@/lib/disbursement-receipt"
import { isUuid } from "@/lib/ids"
import { detectImageType } from "@/lib/media"
import {
  deriveDisbursementAiRateLimitKey,
  isDisbursementAiRateLimited,
  runDisbursementReceiptAiCheck,
} from "@/server/disbursement-ai/receipt-reader"
import { isSameOriginRequest } from "@/server/dosclaw-chat"

export const dynamic = "force-dynamic"
export const maxDuration = 90

/** Multipart boundary & field-header allowance on top of the 4 MB image cap. */
const MULTIPART_OVERHEAD_BYTES = 65_536
const MAX_MULTIPART_BODY_BYTES = DISBURSEMENT_AI_MAX_BYTES + MULTIPART_OVERHEAD_BYTES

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
  code: DisbursementAiErrorCode,
  error: string,
  extra?: { retryAfterSeconds?: number; headers?: Record<string, string> }
): NextResponse {
  const payload: DisbursementAiCheckErrorResponse = {
    ok: false,
    code,
    error,
    ...(extra?.retryAfterSeconds !== undefined ? { retryAfterSeconds: extra.retryAfterSeconds } : {}),
  }
  return jsonResponse(payload, status, extra?.headers)
}

type BoundedBytesResult =
  { ok: true; bytes: Uint8Array<ArrayBuffer> } | { ok: false; status: 400 | 413; code: DisbursementAiErrorCode }

/**
 * Reads a request stream into RAM with a hard byte cap so chunked uploads
 * without a `Content-Length` header can never exhaust memory.
 */
async function readBoundedRequestBytes(request: NextRequest, maxBytes: number): Promise<BoundedBytesResult> {
  if (!request.body) {
    return { ok: false, status: 400, code: "INVALID_INPUT" }
  }

  let reader: ReadableStreamDefaultReader<Uint8Array> | null = null
  const chunks: Uint8Array[] = []
  let totalBytes = 0
  try {
    reader = request.body.getReader()
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      if (!value) continue
      totalBytes += value.byteLength
      if (totalBytes > maxBytes) {
        await reader.cancel().catch(() => {})
        return { ok: false, status: 413, code: "PAYLOAD_TOO_LARGE" }
      }
      chunks.push(value)
    }
  } catch {
    return { ok: false, status: 400, code: "INVALID_INPUT" }
  } finally {
    try {
      reader?.releaseLock()
    } catch {
      // Ignore release errors when the stream lock was already released.
    }
  }

  if (totalBytes === 0) {
    return { ok: false, status: 400, code: "INVALID_INPUT" }
  }

  const combined = new Uint8Array(totalBytes)
  let offset = 0
  for (const chunk of chunks) {
    combined.set(chunk, offset)
    offset += chunk.byteLength
  }
  return { ok: true, bytes: combined }
}

/**
 * POST /api/campaigns/disbursement-ai-check (Give v31A Phase 1, DOS/Give#639)
 *
 * Owner-only ephemeral RAM-only Vision Disbursement Receipt Reconciliation &
 * Decree 13 PII Risk Check:
 * 1. Same-origin CSRF check (`isSameOriginRequest`) -> `403`
 * 2. Authenticated session check (`getSession`) -> `401`
 * 3. Strict `multipart/form-data` Content-Type check -> `415`
 * 4. Preliminary `Content-Length` check (`<= 4 MB + 64 KiB`) -> `413`
 * 5. Durable per-user HMAC-SHA256 rate-limit dry-run pre-check (`10 req / 15 min`, IP-independent) + global daily cap -> `429` / `503` + `Retry-After`
 * 6. Hard streaming byte-cap read into RAM (`4 MB + 64 KiB`, chunked-safe) -> `413` / `400`
 * 7. Parse `FormData`: validate UUIDs `campaignId` & `transactionId` (`400`),
 *    validate `image` file `1..4 MB` (`400`/`413`) + magic-bytes JPEG/PNG/WebP (`415`)
 * 8. Execute `runDisbursementReceiptAiCheck` strictly under `dbAs(session.accessToken)` -> `200`/error
 *
 * Every response sets `Cache-Control: no-store` and `X-Content-Type-Options: nosniff`.
 */
export async function POST(request: NextRequest) {
  // 1. Same-origin CSRF check
  if (!isSameOriginRequest(request)) {
    return errorResponse(403, "FORBIDDEN_ORIGIN", "Yêu cầu không hợp lệ do khác nguồn gốc (origin).")
  }

  // 2. Authenticated session check
  const session = await getSession()
  if (!session) {
    return errorResponse(401, "UNAUTHORIZED", "Vui lòng đăng nhập để sử dụng trợ lý AI kiểm tra chứng từ giải ngân.")
  }

  // 3. Strict multipart/form-data Content-Type check
  const rawContentType = request.headers.get("content-type")?.trim() ?? ""
  const mediaType = rawContentType.split(";")[0]?.trim().toLowerCase() ?? ""
  if (mediaType !== "multipart/form-data") {
    return errorResponse(
      415,
      "UNSUPPORTED_MEDIA_TYPE",
      "Định dạng yêu cầu không hợp lệ (cần multipart/form-data chứa ảnh chứng từ JPEG, PNG hoặc WebP)."
    )
  }

  // 4. Preliminary Content-Length check (<= 4 MB + 64 KiB)
  const contentLengthHeader = request.headers.get("content-length")?.trim()
  if (contentLengthHeader) {
    const declared = Number(contentLengthHeader)
    if (!Number.isFinite(declared) || declared < 0) {
      return errorResponse(400, "INVALID_INPUT", "Kích thước dữ liệu gửi lên không hợp lệ.")
    }
    if (declared > MAX_MULTIPART_BODY_BYTES) {
      return errorResponse(
        413,
        "PAYLOAD_TOO_LARGE",
        "Ảnh chứng từ vượt quá giới hạn tối đa 4 MB. Vui lòng nén hoặc cắt gọn ảnh rồi thử lại."
      )
    }
  }

  // 5. Read-only durable per-user + global daily rate-limit pre-check (rejects
  //    already-limited owners before streaming 4 MB into RAM, WITHOUT consuming
  //    quota before PostgREST verifies the JWT & campaign ownership inside
  //    `runDisbursementReceiptAiCheck`).
  const clientKey = deriveDisbursementAiRateLimitKey({ userId: session.user.id })
  const rateLimitPreCheck = await isDisbursementAiRateLimited(clientKey)
  if (!rateLimitPreCheck.allowed) {
    const retryAfterSeconds = Math.max(1, Math.ceil(rateLimitPreCheck.retryAfterSeconds))
    if (rateLimitPreCheck.scope === "store_unavailable") {
      return errorResponse(
        503,
        "AI_UNAVAILABLE",
        "Trợ lý AI đọc chứng từ tạm thời gián đoạn do hệ thống kiểm soát lưu lượng chưa sẵn sàng. Bạn vẫn có thể sử dụng công cụ che thông tin cá nhân trên trình duyệt và tự nhập giải trình.",
        {
          retryAfterSeconds,
          headers: { "Retry-After": String(retryAfterSeconds) },
        }
      )
    }
    const messageVi =
      rateLimitPreCheck.scope === "global"
        ? "Hệ thống đã đạt hạn mức đọc chứng từ giải ngân bằng AI trong ngày để bảo đảm dịch vụ ổn định. Bạn vẫn có thể sử dụng công cụ che thông tin cá nhân trên trình duyệt và tự nhập giải trình, hoặc thử lại vào ngày mai."
        : `Bạn đã dùng hết ${rateLimitPreCheck.limit} lượt kiểm tra chứng từ bằng AI trong 15 phút qua. Vui lòng thử lại sau ${retryAfterSeconds} giây; công cụ che thông tin cá nhân trên trình duyệt vẫn luôn sẵn sàng.`
    return errorResponse(429, "RATE_LIMITED", messageVi, {
      retryAfterSeconds,
      headers: { "Retry-After": String(retryAfterSeconds) },
    })
  }

  // 6. Hard streaming byte-cap read into RAM (4 MB + 64 KiB, chunked-safe)
  const rawBody = await readBoundedRequestBytes(request, MAX_MULTIPART_BODY_BYTES)
  if (!rawBody.ok) {
    if (rawBody.status === 413) {
      return errorResponse(
        413,
        "PAYLOAD_TOO_LARGE",
        "Ảnh chứng từ vượt quá giới hạn tối đa 4 MB. Vui lòng nén hoặc cắt gọn ảnh rồi thử lại."
      )
    }
    return errorResponse(400, "INVALID_INPUT", "Không thể đọc dữ liệu chứng từ gửi lên. Vui lòng thử lại.")
  }

  // 7. Parse FormData, validate UUIDs & image size + magic bytes
  let formData: FormData
  try {
    formData = await new Response(rawBody.bytes, {
      headers: { "content-type": rawContentType },
    }).formData()
  } catch {
    return errorResponse(400, "INVALID_INPUT", "Dữ liệu biểu mẫu (multipart/form-data) không hợp lệ.")
  }

  const rawCampaignId = formData.get("campaignId")
  const rawTransactionId = formData.get("transactionId")
  const campaignId = typeof rawCampaignId === "string" ? rawCampaignId.trim() : ""
  const transactionId = typeof rawTransactionId === "string" ? rawTransactionId.trim() : ""

  if (!isUuid(campaignId) || !isUuid(transactionId)) {
    return errorResponse(400, "INVALID_INPUT", "Mã chiến dịch hoặc mã giao dịch giải ngân không hợp lệ.")
  }

  const imageEntry = formData.get("image")
  if (!imageEntry || typeof imageEntry === "string") {
    return errorResponse(400, "INVALID_INPUT", "Thiếu tệp ảnh chứng từ cần kiểm tra (trường `image`).")
  }

  if (imageEntry.size === 0) {
    return errorResponse(400, "INVALID_INPUT", "Tệp ảnh chứng từ trống (0 byte). Vui lòng chọn ảnh hợp lệ.")
  }

  if (imageEntry.size > DISBURSEMENT_AI_MAX_BYTES) {
    return errorResponse(
      413,
      "PAYLOAD_TOO_LARGE",
      "Ảnh chứng từ vượt quá giới hạn tối đa 4 MB. Vui lòng nén hoặc cắt gọn ảnh rồi thử lại."
    )
  }

  let imageBytes: Uint8Array
  try {
    imageBytes = new Uint8Array(await imageEntry.arrayBuffer())
  } catch {
    return errorResponse(400, "INVALID_INPUT", "Không thể đọc nội dung tệp ảnh chứng từ. Vui lòng chọn ảnh lại.")
  }
  if (imageBytes.byteLength === 0) {
    return errorResponse(400, "INVALID_INPUT", "Tệp ảnh chứng từ trống (0 byte). Vui lòng chọn ảnh hợp lệ.")
  }

  if (imageBytes.byteLength > DISBURSEMENT_AI_MAX_BYTES) {
    return errorResponse(
      413,
      "PAYLOAD_TOO_LARGE",
      "Ảnh chứng từ vượt quá giới hạn tối đa 4 MB. Vui lòng nén hoặc cắt gọn ảnh rồi thử lại."
    )
  }

  const detected = detectImageType(imageBytes)
  if (!detected || !DISBURSEMENT_AI_ALLOWED_MIMES.includes(detected.mime)) {
    return errorResponse(
      415,
      "UNSUPPORTED_MEDIA_TYPE",
      "Chỉ hỗ trợ ảnh chứng từ định dạng JPEG, PNG hoặc WebP hợp lệ (không hỗ trợ SVG, HTML, PDF hoặc tệp giả mạo đuôi)."
    )
  }

  // 8. Execute owner-only DOSafe forgery + Vision reconciliation strictly under dbAs(session.accessToken)
  try {
    const result = await runDisbursementReceiptAiCheck(
      {
        campaignId,
        transactionId,
        bytes: imageBytes,
        mimeType: detected.mime,
        filename: imageEntry.name || "disbursement-receipt",
      },
      session,
      { signal: request.signal }
    )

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

    return jsonResponse(result.data satisfies DisbursementAiCheckResponse, 200)
  } catch {
    return errorResponse(
      500,
      "INTERNAL_ERROR",
      "Không thể kiểm tra chứng từ bằng AI lúc này. Bạn vẫn có thể dùng công cụ che thông tin cá nhân trên trình duyệt và tự nhập giải trình."
    )
  }
}
