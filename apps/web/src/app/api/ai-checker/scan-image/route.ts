import { NextResponse, type NextRequest } from "next/server"

import {
  IMAGE_SCAN_ALLOWED_MIME_TYPES,
  IMAGE_SCAN_MAX_BYTES,
  type ImageScanDegradedReason,
  type ImageScanErrorCode,
  type ImageScanErrorResponse,
  type ImageScanResponse,
} from "@/lib/ai-screening/image-scanner-types"
import type { Db } from "@/lib/campaigns"
import { detectImageType } from "@/lib/media"
import { dbAs } from "@/lib/supabase"
import {
  checkImageScanRateLimit,
  deriveImageScanClientKey,
  scanProofImageAndScreen,
} from "@/server/ai-screening/image-scanner"
import { isSameOriginRequest } from "@/server/dosclaw-chat"

export const dynamic = "force-dynamic"
export const maxDuration = 90

/** Multipart boundary & field-header allowance on top of the 4.5 MB image cap. */
const MULTIPART_OVERHEAD_BYTES = 65_536
const MAX_MULTIPART_BODY_BYTES = IMAGE_SCAN_MAX_BYTES + MULTIPART_OVERHEAD_BYTES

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
  code: ImageScanErrorCode,
  error: string,
  extra?: {
    retryAfterSeconds?: number
    degradedReason?: ImageScanDegradedReason
    headers?: Record<string, string>
  }
): NextResponse {
  const payload: ImageScanErrorResponse = {
    ok: false,
    code,
    error,
    ...(extra?.retryAfterSeconds !== undefined ? { retryAfterSeconds: extra.retryAfterSeconds } : {}),
    ...(extra?.degradedReason !== undefined ? { degradedReason: extra.degradedReason } : {}),
  }
  return jsonResponse(payload, status, extra?.headers)
}

function tryCreateAnonDb(): Db | undefined {
  try {
    return dbAs()
  } catch {
    return undefined
  }
}

type BoundedBytesResult =
  { ok: true; bytes: Uint8Array<ArrayBuffer> } | { ok: false; status: 400 | 413; code: ImageScanErrorCode }

/**
 * Reads a request stream in RAM with a hard byte ceiling so chunked uploads
 * without a `Content-Length` header can never exhaust memory.
 */
async function readBoundedRequestBytes(request: NextRequest, maxBytes: number): Promise<BoundedBytesResult> {
  if (!request.body) {
    return { ok: false, status: 400, code: "INVALID_IMAGE" }
  }

  const reader = request.body.getReader()
  const chunks: Uint8Array[] = []
  let totalBytes = 0
  try {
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
    return { ok: false, status: 400, code: "INVALID_IMAGE" }
  } finally {
    reader.releaseLock()
  }

  if (totalBytes === 0) {
    return { ok: false, status: 400, code: "INVALID_IMAGE" }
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
 * POST /api/ai-checker/scan-image (DOS/Give#615)
 *
 * Ephemeral in-RAM Vision Screenshot Scanner + 47-bank NAPAS & DOSafe Auto-Check:
 * 1. Same-origin CSRF check (`isSameOriginRequest`) -> 403 `FORBIDDEN_ORIGIN`
 * 2. Strict `multipart/form-data` Content-Type check -> 415 `UNSUPPORTED_MEDIA_TYPE`
 * 3. Preliminary `Content-Length` check (`<= 4.5 MB + 64 KB`) -> 413 `PAYLOAD_TOO_LARGE`
 * 4. Dedicated per-IP HMAC-SHA256 rate limit (5 req / 15 min) -> 429 `RATE_LIMITED` + `Retry-After`
 * 5. Hard streaming byte-cap read in RAM + multipart parse (zero disk writes)
 * 6. Magic-bytes validation via `detectImageType` (JPEG/PNG/WebP only; rejects SVG/HTML/PDF/spoofed files)
 * 7. Multimodal Vision extraction -> 47-bank NAPAS normalization -> `runTrustScreening`
 * 8. `Cache-Control: no-store` & `X-Content-Type-Options: nosniff`, zero PII/image logging
 */
export async function POST(request: NextRequest) {
  const clientKey = deriveImageScanClientKey(request.headers)

  // 1. Same-origin CSRF check + durable per-client throttling for non-browser /
  //    missing-Origin probes (does not burn the global daily cap for real users)
  if (!isSameOriginRequest(request)) {
    const originCheckLimit = await checkImageScanRateLimit(clientKey, { includeGlobalCap: false })
    if (!originCheckLimit.allowed && originCheckLimit.scope === "client") {
      const retryAfterSeconds = Math.max(1, Math.ceil(originCheckLimit.retryAfterSeconds))
      return errorResponse(
        429,
        "RATE_LIMITED",
        `Bạn đã dùng hết 5 lượt quét ảnh AI trong 15 phút qua. Vui lòng thử lại sau ${retryAfterSeconds} giây, hoặc chuyển sang tab Kiểm tra thủ công.`,
        {
          retryAfterSeconds,
          headers: { "Retry-After": String(retryAfterSeconds) },
        }
      )
    }
    return errorResponse(403, "FORBIDDEN_ORIGIN", "Yêu cầu không hợp lệ do khác nguồn gốc (origin).")
  }

  // 2. Strict multipart/form-data Content-Type check
  const rawContentType = request.headers.get("content-type")?.trim() ?? ""
  const mediaType = rawContentType.split(";")[0]?.trim().toLowerCase() ?? ""
  if (mediaType !== "multipart/form-data") {
    return errorResponse(
      415,
      "UNSUPPORTED_MEDIA_TYPE",
      "Định dạng yêu cầu không hợp lệ (cần multipart/form-data chứa tệp ảnh JPEG, PNG hoặc WebP)."
    )
  }

  // 3. Preliminary Content-Length check
  const contentLengthHeader = request.headers.get("content-length")?.trim()
  if (contentLengthHeader) {
    const declared = Number(contentLengthHeader)
    if (!Number.isFinite(declared) || declared < 0) {
      return errorResponse(400, "INVALID_IMAGE", "Kích thước dữ liệu gửi lên không hợp lệ.")
    }
    if (declared > MAX_MULTIPART_BODY_BYTES) {
      return errorResponse(
        413,
        "PAYLOAD_TOO_LARGE",
        "Ảnh tải lên vượt quá giới hạn tối đa 4,5 MB. Vui lòng nén hoặc cắt gọn ảnh rồi thử lại."
      )
    }
  }

  // 4. Durable cross-instance per-IP (5 / 15 min) + global daily cap before body streaming & Vision LLM call
  const limit = await checkImageScanRateLimit(clientKey)
  if (!limit.allowed) {
    const retryAfterSeconds = Math.max(1, Math.ceil(limit.retryAfterSeconds))
    if (limit.scope === "store_unavailable") {
      return errorResponse(
        503,
        "AI_UNAVAILABLE",
        "Dịch vụ quét ảnh AI tạm thời chưa sẵn sàng do hệ thống kiểm soát lưu lượng đang gián đoạn. Vui lòng thử lại sau ít phút hoặc chuyển sang tab Kiểm tra thủ công.",
        {
          retryAfterSeconds,
          headers: { "Retry-After": String(retryAfterSeconds) },
        }
      )
    }
    const messageVi =
      limit.scope === "global"
        ? "Hệ thống đã đạt hạn mức quét ảnh AI trong ngày để bảo đảm dịch vụ ổn định. Vui lòng thử lại vào ngày mai hoặc chuyển sang tab Kiểm tra thủ công để nhập số điện thoại và số tài khoản."
        : `Bạn đã dùng hết 5 lượt quét ảnh AI trong 15 phút qua. Vui lòng thử lại sau ${retryAfterSeconds} giây, hoặc chuyển sang tab Kiểm tra thủ công.`
    return errorResponse(429, "RATE_LIMITED", messageVi, {
      retryAfterSeconds,
      headers: { "Retry-After": String(retryAfterSeconds) },
    })
  }

  // 5. Hard streaming byte-cap read into RAM + multipart parse
  const rawBody = await readBoundedRequestBytes(request, MAX_MULTIPART_BODY_BYTES)
  if (!rawBody.ok) {
    if (rawBody.status === 413) {
      return errorResponse(
        413,
        "PAYLOAD_TOO_LARGE",
        "Ảnh tải lên vượt quá giới hạn tối đa 4,5 MB. Vui lòng nén hoặc cắt gọn ảnh rồi thử lại."
      )
    }
    return errorResponse(400, "INVALID_IMAGE", "Không thể đọc tệp ảnh gửi lên. Vui lòng thử chọn ảnh lại.")
  }

  let formData: FormData
  try {
    formData = await new Response(rawBody.bytes, {
      headers: { "content-type": rawContentType },
    }).formData()
  } catch {
    return errorResponse(400, "INVALID_IMAGE", "Dữ liệu biểu mẫu ảnh (multipart/form-data) không hợp lệ.")
  }

  // 6. Extract `image` File, enforce 4.5 MB cap, and verify magic bytes in RAM
  const imageEntry = formData.get("image")
  if (!imageEntry || typeof imageEntry === "string") {
    return errorResponse(400, "INVALID_IMAGE", "Thiếu tệp ảnh cần quét (trường `image`).")
  }

  if (imageEntry.size === 0) {
    return errorResponse(400, "INVALID_IMAGE", "Tệp ảnh trống (0 byte). Vui lòng chọn ảnh hợp lệ.")
  }

  if (imageEntry.size > IMAGE_SCAN_MAX_BYTES) {
    return errorResponse(
      413,
      "PAYLOAD_TOO_LARGE",
      "Ảnh tải lên vượt quá giới hạn tối đa 4,5 MB. Vui lòng nén hoặc cắt gọn ảnh rồi thử lại."
    )
  }

  const imageBytes = new Uint8Array(await imageEntry.arrayBuffer())
  if (imageBytes.byteLength === 0) {
    return errorResponse(400, "INVALID_IMAGE", "Tệp ảnh trống (0 byte). Vui lòng chọn ảnh hợp lệ.")
  }
  if (imageBytes.byteLength > IMAGE_SCAN_MAX_BYTES) {
    return errorResponse(
      413,
      "PAYLOAD_TOO_LARGE",
      "Ảnh tải lên vượt quá giới hạn tối đa 4,5 MB. Vui lòng nén hoặc cắt gọn ảnh rồi thử lại."
    )
  }

  const detected = detectImageType(imageBytes)
  if (!detected || !IMAGE_SCAN_ALLOWED_MIME_TYPES.includes(detected.mime)) {
    return errorResponse(
      415,
      "UNSUPPORTED_MEDIA_TYPE",
      "Chỉ hỗ trợ tệp ảnh JPEG, PNG hoặc WebP hợp lệ (không hỗ trợ SVG, HTML, PDF hoặc tệp đổi đuôi giả mạo)."
    )
  }

  // 7. Ephemeral in-RAM proof image forgery check via DOSafe ($0 AI Gateway spend).
  //    Strictly anonymous RLS DB client via `dbAs()` — never `dbService()`.
  const scanResult = await scanProofImageAndScreen(
    {
      bytes: imageBytes,
      mimeType: detected.mime,
    },
    {
      screeningOptions: { db: tryCreateAnonDb() },
      dosafeOptions: { clientIdSeed: clientKey },
    }
  )

  if (!scanResult.ok) {
    const status =
      scanResult.code === "SCAN_TIMEOUT"
        ? 504
        : scanResult.code === "AI_UNAVAILABLE"
          ? 503
          : scanResult.code === "RATE_LIMITED"
            ? 429
            : scanResult.code === "PAYLOAD_TOO_LARGE"
              ? 413
              : scanResult.code === "UNSUPPORTED_MEDIA_TYPE"
                ? 415
                : scanResult.code === "INVALID_IMAGE"
                  ? 400
                  : 502
    const retryAfterHeaders =
      scanResult.retryAfterSeconds !== undefined
        ? { "Retry-After": String(Math.max(1, Math.ceil(scanResult.retryAfterSeconds))) }
        : undefined
    return errorResponse(status, scanResult.code, scanResult.error, {
      retryAfterSeconds: scanResult.retryAfterSeconds,
      degradedReason: scanResult.degradedReason,
      headers: retryAfterHeaders,
    })
  }

  return jsonResponse(scanResult satisfies ImageScanResponse, 200)
}
