import { createHmac } from "node:crypto"

import { NextResponse, type NextRequest } from "next/server"

import { getSession } from "@/lib/auth/session"
import { detectImageType } from "@/lib/media"
import {
  normalizeVietnameseTaxCode,
  ORG_LICENSE_ALLOWED_MIMES,
  ORG_LICENSE_MAX_UPLOAD_BYTES,
} from "@/lib/org-verification"
import { dbAs } from "@/lib/supabase"
import { isSessionRejected } from "@/server/contributions"
import { isSameOriginRequest } from "@/server/dosclaw-chat"
import { verifyOrgLicenseImage } from "@/server/org-verification"
import {
  checkAiRateLimitDryRun,
  consumeAiRateLimit,
  resolveAiRateLimitHmacSecret,
} from "@/server/rate-limit/ai-rate-limit"

export const dynamic = "force-dynamic"
export const maxDuration = 60

const ADMIN_ORG_VERIFICATION_ROLES = ["moderator", "finance", "admin"] as const

const MULTIPART_OVERHEAD_BYTES = 65_536
const MAX_MULTIPART_BODY_BYTES = ORG_LICENSE_MAX_UPLOAD_BYTES + MULTIPART_OVERHEAD_BYTES

const RATE_LIMIT_ENDPOINT = "admin_org_verification_license"
const RATE_LIMIT_MAX_REQUESTS = 30
const RATE_LIMIT_WINDOW_SECONDS = 60 * 60
const GLOBAL_DAILY_CAP = 300

const MAX_DECLARED_LEGAL_NAME_CHARS = 300
const MAX_RAW_TAX_ID_CHARS = 32

const SECURITY_HEADERS: Readonly<Record<string, string>> = {
  "Cache-Control": "no-store",
  "X-Content-Type-Options": "nosniff",
}

type AdminOrgLicenseErrorCode =
  | "FORBIDDEN_ORIGIN"
  | "UNAUTHORIZED"
  | "FORBIDDEN"
  | "INVALID_INPUT"
  | "UNSUPPORTED_MEDIA_TYPE"
  | "PAYLOAD_TOO_LARGE"
  | "RATE_LIMITED"
  | "SERVICE_UNAVAILABLE"
  | "INTERNAL_ERROR"

function jsonResponse(body: unknown, status: number, extraHeaders?: Record<string, string>): NextResponse {
  return NextResponse.json(body, {
    status,
    headers: { ...SECURITY_HEADERS, ...extraHeaders },
  })
}

function errorResponse(
  status: number,
  code: AdminOrgLicenseErrorCode,
  error: string,
  extra?: { retryAfterSeconds?: number; headers?: Record<string, string> }
): NextResponse {
  return jsonResponse(
    {
      ok: false,
      code,
      error,
      ...(extra?.retryAfterSeconds !== undefined ? { retryAfterSeconds: extra.retryAfterSeconds } : {}),
    },
    status,
    extra?.headers
  )
}

function deriveAdminLicenseRateLimitKey(userId: string): string {
  const secret = resolveAiRateLimitHmacSecret(process.env)
  return createHmac("sha256", secret)
    .update(`give:admin-org-verification-license:user:${userId.trim()}`)
    .digest("base64url")
}

type BoundedBytesResult =
  { ok: true; bytes: Uint8Array<ArrayBuffer> } | { ok: false; status: 400 | 413; code: AdminOrgLicenseErrorCode }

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
 * POST /api/admin/org-verification/verify-license (DOS/Give#1021)
 *
 * Staff-only stateless Layer 2B GPKD / Quyết định thành lập forgery screening
 * endpoint powered by `verifyOrgLicenseImage()` (DOSafe, `$0` AI Gateway spend,
 * magic-byte validation, fixed `business-license.${ext}` outbound filename, fail-open):
 * 1. Same-origin CSRF check (`isSameOriginRequest`) -> `403`
 * 2. Authenticated session check (`getSession`) -> `401`
 * 3. Staff RBAC check (`dbAs(accessToken).rpc("is_admin", { p_roles })`, NEVER `dbService()`) -> `401` / `403` / `500`
 * 4. Strict `multipart/form-data` Content-Type check -> `415`
 * 5. Preliminary `Content-Length` check (`<= 4 MB + 64 KiB`) -> `413`
 * 6. Fail-closed dry-run rate-limit pre-check BEFORE streaming up to 4 MB into RAM -> `429` / `503`
 * 7. Bounded streaming body read (`4 MB + 64 KiB`, chunked-safe) -> `413` / `400`
 * 8. Parse FormData: validate `file` (`1..4 MB`, JPEG/PNG/WebP magic bytes) + optional metadata
 * 9. Consume durable per-admin HMAC rate limit strictly BEFORE calling DOSafe -> `429` / `503`
 * 10. Call `verifyOrgLicenseImage()` -> `200` with `Cache-Control: no-store`.
 */
export async function POST(request: NextRequest) {
  // 1. Same-origin CSRF check
  if (!isSameOriginRequest(request)) {
    return errorResponse(403, "FORBIDDEN_ORIGIN", "Yêu cầu không hợp lệ do khác nguồn gốc (origin).")
  }

  // 2. Authenticated session check
  const session = await getSession()
  if (!session) {
    return errorResponse(401, "UNAUTHORIZED", "Vui lòng đăng nhập để kiểm tra ảnh giấy phép tổ chức.")
  }

  // 3. Staff RBAC check strictly under caller-authenticated RLS (never dbService)
  const db = dbAs(session.accessToken)
  try {
    const { data, error } = await db.rpc("is_admin", { p_roles: [...ADMIN_ORG_VERIFICATION_ROLES] })
    if (error) {
      if (isSessionRejected(error)) {
        return errorResponse(401, "UNAUTHORIZED", "Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.")
      }
      return errorResponse(500, "INTERNAL_ERROR", "Không thể xác minh quyền quản trị lúc này. Vui lòng thử lại sau.")
    }
    if (data !== true) {
      return errorResponse(
        403,
        "FORBIDDEN",
        "Bạn không có quyền sử dụng công cụ kiểm tra ảnh giấy phép tổ chức (yêu cầu quyền kiểm duyệt, tài chính hoặc quản trị)."
      )
    }
  } catch (error) {
    if (isSessionRejected(error)) {
      return errorResponse(401, "UNAUTHORIZED", "Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.")
    }
    return errorResponse(500, "INTERNAL_ERROR", "Không thể xác minh quyền quản trị lúc này. Vui lòng thử lại sau.")
  }

  // 4. Strict multipart/form-data Content-Type check
  const rawContentType = request.headers.get("content-type")?.trim() ?? ""
  const mediaType = rawContentType.split(";")[0]?.trim().toLowerCase() ?? ""
  if (mediaType !== "multipart/form-data") {
    return errorResponse(
      415,
      "UNSUPPORTED_MEDIA_TYPE",
      "Định dạng yêu cầu không hợp lệ (cần multipart/form-data chứa ảnh GPKD/QĐTL JPEG, PNG hoặc WebP)."
    )
  }

  // 5. Preliminary Content-Length check (<= 4 MB + 64 KiB, staying under Vercel's 4.5 MB cap)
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
        "Ảnh giấy phép vượt quá giới hạn tối đa 4 MB. Vui lòng nén hoặc chụp gọn ảnh rồi thử lại."
      )
    }
  }

  // 6. Read-only durable rate-limit pre-check BEFORE streaming up to 4 MB into RAM
  const clientKey = deriveAdminLicenseRateLimitKey(session.user.id)
  const preCheck = await checkAiRateLimitDryRun({
    endpoint: RATE_LIMIT_ENDPOINT,
    clientKey,
    clientLimit: RATE_LIMIT_MAX_REQUESTS,
    clientWindowSeconds: RATE_LIMIT_WINDOW_SECONDS,
    globalDailyCap: GLOBAL_DAILY_CAP,
    failClosedOnStoreError: true,
  })
  if (!preCheck.allowed) {
    const retryAfterSeconds = Math.max(1, Math.ceil(preCheck.retryAfterSeconds))
    if (preCheck.scope === "store_unavailable") {
      return errorResponse(
        503,
        "SERVICE_UNAVAILABLE",
        "Hệ thống kiểm soát lưu lượng đang tạm gián đoạn. Vui lòng thử lại sau ít phút.",
        { retryAfterSeconds, headers: { "Retry-After": String(retryAfterSeconds) } }
      )
    }
    const msg =
      preCheck.scope === "global"
        ? "Hệ thống đã đạt hạn mức kiểm tra ảnh giấy phép tự động trong ngày. Vui lòng đối chiếu trực tiếp bản gốc."
        : `Bạn đã dùng hết ${RATE_LIMIT_MAX_REQUESTS} lượt kiểm tra ảnh giấy phép trong 1 giờ qua. Vui lòng thử lại sau ${retryAfterSeconds} giây.`
    return errorResponse(429, "RATE_LIMITED", msg, {
      retryAfterSeconds,
      headers: { "Retry-After": String(retryAfterSeconds) },
    })
  }

  // 7. Hard streaming byte-cap read into RAM (4 MB + 64 KiB, chunked-safe)
  const rawBody = await readBoundedRequestBytes(request, MAX_MULTIPART_BODY_BYTES)
  if (!rawBody.ok) {
    if (rawBody.status === 413) {
      return errorResponse(
        413,
        "PAYLOAD_TOO_LARGE",
        "Ảnh giấy phép vượt quá giới hạn tối đa 4 MB. Vui lòng nén hoặc chụp gọn ảnh rồi thử lại."
      )
    }
    return errorResponse(400, "INVALID_INPUT", "Không thể đọc dữ liệu ảnh giấy phép gửi lên. Vui lòng thử lại.")
  }

  // 8. Parse FormData & validate image file + optional display-context metadata
  let formData: FormData
  try {
    formData = await new Response(rawBody.bytes, {
      headers: { "content-type": rawContentType },
    }).formData()
  } catch {
    return errorResponse(400, "INVALID_INPUT", "Dữ liệu biểu mẫu (multipart/form-data) không hợp lệ.")
  }

  const fileEntry = formData.get("file")
  if (!fileEntry || typeof fileEntry === "string") {
    return errorResponse(
      400,
      "INVALID_INPUT",
      "Vui lòng chọn ảnh GPKD hoặc Quyết định thành lập cần kiểm tra (JPEG, PNG hoặc WebP)."
    )
  }

  if (fileEntry.size === 0) {
    return errorResponse(400, "INVALID_INPUT", "Tệp ảnh giấy phép trống (0 byte). Vui lòng chọn ảnh hợp lệ.")
  }

  if (fileEntry.size > ORG_LICENSE_MAX_UPLOAD_BYTES) {
    return errorResponse(
      413,
      "PAYLOAD_TOO_LARGE",
      "Ảnh giấy phép vượt quá giới hạn tối đa 4 MB. Vui lòng nén hoặc chụp gọn ảnh rồi thử lại."
    )
  }

  const rawDeclaredLegalName = formData.get("declaredLegalName")
  if (rawDeclaredLegalName !== null) {
    if (
      typeof rawDeclaredLegalName !== "string" ||
      rawDeclaredLegalName.trim().length > MAX_DECLARED_LEGAL_NAME_CHARS
    ) {
      return errorResponse(400, "INVALID_INPUT", "Tên pháp lý khai báo không hợp lệ (tối đa 300 ký tự).")
    }
  }

  const rawTaxId = formData.get("taxId")
  if (rawTaxId !== null) {
    if (typeof rawTaxId !== "string" || rawTaxId.trim().length > MAX_RAW_TAX_ID_CHARS) {
      return errorResponse(400, "INVALID_INPUT", "Mã số thuế không hợp lệ.")
    }
    const trimmedTaxId = rawTaxId.trim()
    if (trimmedTaxId && !normalizeVietnameseTaxCode(trimmedTaxId)) {
      return errorResponse(
        400,
        "INVALID_INPUT",
        "Mã số thuế không hợp lệ (cần đúng 10 chữ số hoặc 13 chữ số dạng 0123456789-001)."
      )
    }
  }

  let imageBytes: Uint8Array
  try {
    imageBytes = new Uint8Array(await fileEntry.arrayBuffer())
  } catch {
    return errorResponse(400, "INVALID_INPUT", "Không thể đọc nội dung tệp ảnh giấy phép. Vui lòng chọn ảnh lại.")
  }

  if (imageBytes.byteLength === 0) {
    return errorResponse(400, "INVALID_INPUT", "Tệp ảnh giấy phép trống (0 byte). Vui lòng chọn ảnh hợp lệ.")
  }

  if (imageBytes.byteLength > ORG_LICENSE_MAX_UPLOAD_BYTES) {
    return errorResponse(
      413,
      "PAYLOAD_TOO_LARGE",
      "Ảnh giấy phép vượt quá giới hạn tối đa 4 MB. Vui lòng nén hoặc chụp gọn ảnh rồi thử lại."
    )
  }

  const detected = detectImageType(imageBytes)
  if (!detected || !(ORG_LICENSE_ALLOWED_MIMES as readonly string[]).includes(detected.mime)) {
    return errorResponse(
      415,
      "UNSUPPORTED_MEDIA_TYPE",
      "Chỉ hỗ trợ ảnh giấy phép định dạng JPEG, PNG hoặc WebP hợp lệ (không hỗ trợ SVG, HTML, PDF hoặc tệp giả mạo đuôi)."
    )
  }

  // 9. Consume durable per-admin HMAC rate limit strictly BEFORE calling DOSafe
  const rateLimit = await consumeAiRateLimit({
    endpoint: RATE_LIMIT_ENDPOINT,
    clientKey,
    clientLimit: RATE_LIMIT_MAX_REQUESTS,
    clientWindowSeconds: RATE_LIMIT_WINDOW_SECONDS,
    globalDailyCap: GLOBAL_DAILY_CAP,
    failClosedOnStoreError: true,
  })
  if (!rateLimit.allowed) {
    const retryAfterSeconds = Math.max(1, Math.ceil(rateLimit.retryAfterSeconds))
    if (rateLimit.scope === "store_unavailable") {
      return errorResponse(
        503,
        "SERVICE_UNAVAILABLE",
        "Hệ thống kiểm soát lưu lượng đang tạm gián đoạn. Vui lòng thử lại sau ít phút.",
        { retryAfterSeconds, headers: { "Retry-After": String(retryAfterSeconds) } }
      )
    }
    const msg =
      rateLimit.scope === "global"
        ? "Hệ thống đã đạt hạn mức kiểm tra ảnh giấy phép tự động trong ngày. Vui lòng đối chiếu trực tiếp bản gốc."
        : `Bạn đã dùng hết ${RATE_LIMIT_MAX_REQUESTS} lượt kiểm tra ảnh giấy phép trong 1 giờ qua. Vui lòng thử lại sau ${retryAfterSeconds} giây.`
    return errorResponse(429, "RATE_LIMITED", msg, {
      retryAfterSeconds,
      headers: { "Retry-After": String(retryAfterSeconds) },
    })
  }

  // 10. Delegate to verifyOrgLicenseImage ($0 AI Gateway spend, fixed safe filename, fail-open)
  try {
    const report = await verifyOrgLicenseImage(
      {
        bytes: imageBytes,
      },
      {
        clientIdSeed: session.user.id,
        signal: request.signal,
      }
    )

    return jsonResponse(
      {
        ok: true,
        report,
        checkedAt: report.checkedAtIso,
        remaining: rateLimit.remaining,
        limit: RATE_LIMIT_MAX_REQUESTS,
      },
      200
    )
  } catch {
    return errorResponse(
      500,
      "INTERNAL_ERROR",
      "Không thể kiểm tra ảnh giấy phép lúc này. Vui lòng đối chiếu trực tiếp bản gốc."
    )
  }
}
