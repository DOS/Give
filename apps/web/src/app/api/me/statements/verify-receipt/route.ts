import { createHmac } from "node:crypto"

import { NextResponse, type NextRequest } from "next/server"

import { getSession } from "@/lib/auth/session"
import { bankLabel } from "@/lib/banks"
import { parsePreflightVndBigInt } from "@/lib/campaign-preflight"
import { isStaff } from "@/lib/campaigns"
import {
  DOSAFE_DOC_FORGERY_ALLOWED_MIMES,
  evaluateReceiptValidity,
  parseReceiptDateToVietnamYmd,
  VERIFY_RECEIPT_MAX_UPLOAD_BYTES,
  type VerifyReceiptErrorCode,
  type VerifyReceiptErrorResponse,
  type VerifyReceiptResponse,
} from "@/lib/dosafe-doc-forgery"
import { isUuid } from "@/lib/ids"
import { detectImageType } from "@/lib/media"
import { FINANCE_ROLES, getAccount, type ReceivingAccount } from "@/lib/receiving-accounts"
import { accountLabel } from "@/lib/statement-import"
import { dbAs } from "@/lib/supabase"
import { detectDosafeDocForgery } from "@/server/ai-screening/dosafe-client"
import { isSessionRejected } from "@/server/contributions"
import { isSameOriginRequest } from "@/server/dosclaw-chat"
import {
  checkAiRateLimitDryRun,
  consumeAiRateLimit,
  resolveAiDailyCap,
  resolveAiRateLimitHmacSecret,
} from "@/server/rate-limit/ai-rate-limit"

export const dynamic = "force-dynamic"
export const maxDuration = 60

const MULTIPART_OVERHEAD_BYTES = 65_536
const MAX_MULTIPART_BODY_BYTES = VERIFY_RECEIPT_MAX_UPLOAD_BYTES + MULTIPART_OVERHEAD_BYTES

const RATE_LIMIT_ENDPOINT = "statement_verify_receipt"
const RATE_LIMIT_MAX_REQUESTS = 10
const RATE_LIMIT_WINDOW_SECONDS = 15 * 60
const DAILY_CAP_ENV_KEY = "GIVE_AI_DAILY_CAP_STATEMENT_VERIFY_RECEIPT"
const DAILY_CAP_DEFAULT = 300

const MAX_EXPECTED_AMOUNT_VND = 10_000_000_000_000n
const REFERENCE_CODE_RE = /^(?:GV|XM)[A-Z0-9]{4,24}$/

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
  code: VerifyReceiptErrorCode,
  error: string,
  extra?: { retryAfterSeconds?: number; headers?: Record<string, string> }
): NextResponse {
  const payload: VerifyReceiptErrorResponse = {
    ok: false,
    code,
    error,
    ...(extra?.retryAfterSeconds !== undefined ? { retryAfterSeconds: extra.retryAfterSeconds } : {}),
  }
  return jsonResponse(payload, status, extra?.headers)
}

function deriveUserRateLimitKey(userId: string): string {
  const secret = resolveAiRateLimitHmacSecret(process.env)
  return createHmac("sha256", secret).update(`give:statement-verify-receipt:user:${userId.trim()}`).digest("base64url")
}

type BoundedBytesResult =
  { ok: true; bytes: Uint8Array<ArrayBuffer> } | { ok: false; status: 400 | 413; code: VerifyReceiptErrorCode }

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

function parseOptionalExpectedAmountVnd(
  raw: FormDataEntryValue | null
): { valid: true; value: string | null } | { valid: false } {
  if (raw === null) return { valid: true, value: null }
  if (typeof raw !== "string") return { valid: false }
  const trimmed = raw.trim()
  if (!trimmed) return { valid: true, value: null }

  const cleaned = trimmed.replace(/(?:vnđ|vnd|đồng|dong|đ|₫)/gi, "").trim()
  const parsed = parsePreflightVndBigInt(cleaned)
  if (parsed === null || parsed <= 0n || parsed > MAX_EXPECTED_AMOUNT_VND) {
    return { valid: false }
  }
  return { valid: true, value: parsed.toString() }
}

function parseOptionalReferenceCode(
  raw: FormDataEntryValue | null
): { valid: true; value: string | null } | { valid: false } {
  if (raw === null) return { valid: true, value: null }
  if (typeof raw !== "string") return { valid: false }
  const trimmed = raw.trim().toUpperCase()
  if (!trimmed) return { valid: true, value: null }
  if (!REFERENCE_CODE_RE.test(trimmed)) return { valid: false }
  return { valid: true, value: trimmed }
}

function parseOptionalDateIso(
  raw: FormDataEntryValue | null
): { valid: true; value: string | null } | { valid: false } {
  if (raw === null) return { valid: true, value: null }
  if (typeof raw !== "string") return { valid: false }
  const trimmed = raw.trim()
  if (!trimmed) return { valid: true, value: null }
  const parsed = parseReceiptDateToVietnamYmd(trimmed)
  if (!parsed) return { valid: false }
  return { valid: true, value: parsed }
}

/**
 * POST /api/me/statements/verify-receipt (DOS/Give#985)
 *
 * Ephemeral in-RAM receipt / bank voucher authenticity & validity auto-verifier
 * via DOSafe (`POST /v1/dosafe/detect-doc-forgery`), designed for organizers
 * using banks outside Tingee's 15 real-time banks:
 * 1. Same-origin CSRF check (`isSameOriginRequest`) -> `403`
 * 2. Authenticated session check (`getSession`) -> `401`
 * 3. Strict `multipart/form-data` Content-Type check -> `415`
 * 4. Preliminary `Content-Length` check (`<= 4 MB + 64 KiB`, staying under Vercel's 4.5 MB cap) -> `413`
 * 5. Read-only durable per-user HMAC rate-limit dry-run (`10 req / 15 min` + daily cap) -> `429` / `503`
 * 6. Bounded streaming read (`4 MB + 64 KiB`, chunked-safe) -> `413` / `400`
 * 7. Parse FormData: validate `file` (`1..4 MB`, JPEG/PNG/WebP magic bytes) + optional fields
 * 8. Verify JWT & optional `accountId` strictly under `dbAs(session.accessToken)` RLS (NEVER `dbService()`)
 * 9. Consume durable per-user HMAC rate limit strictly AFTER RLS verification and BEFORE calling DOSafe
 * 10. Call `detectDosafeDocForgery()` + `evaluateReceiptValidity()` -> `200` with `Cache-Control: no-store`.
 */
export async function POST(request: NextRequest) {
  // 1. Same-origin CSRF check
  if (!isSameOriginRequest(request)) {
    return errorResponse(403, "FORBIDDEN_ORIGIN", "Yêu cầu không hợp lệ do khác nguồn gốc (origin).")
  }

  // 2. Authenticated session check
  const session = await getSession()
  if (!session) {
    return errorResponse(401, "UNAUTHORIZED", "Vui lòng đăng nhập để kiểm tra xác thực chứng từ ngân hàng.")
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

  // 4. Preliminary Content-Length check (<= 4 MB + 64 KiB, staying under Vercel's 4.5 MB cap)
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

  // 5. Read-only durable rate-limit pre-check BEFORE streaming up to 4 MB into RAM
  const clientKey = deriveUserRateLimitKey(session.user.id)
  const globalDailyCap = resolveAiDailyCap(DAILY_CAP_ENV_KEY, DAILY_CAP_DEFAULT, process.env)
  const preCheck = await checkAiRateLimitDryRun({
    endpoint: RATE_LIMIT_ENDPOINT,
    clientKey,
    clientLimit: RATE_LIMIT_MAX_REQUESTS,
    clientWindowSeconds: RATE_LIMIT_WINDOW_SECONDS,
    globalDailyCap,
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
        ? "Hệ thống đã đạt hạn mức kiểm tra chứng từ tự động trong ngày. Vui lòng thử lại vào ngày mai hoặc đối chiếu trực tiếp sao kê gốc."
        : `Bạn đã dùng hết ${RATE_LIMIT_MAX_REQUESTS} lượt kiểm tra chứng từ tự động trong 15 phút qua. Vui lòng thử lại sau ${retryAfterSeconds} giây.`
    return errorResponse(429, "RATE_LIMITED", msg, {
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

  // 7. Parse FormData & validate image file + optional cross-check fields
  let formData: FormData
  try {
    formData = await new Response(rawBody.bytes, {
      headers: { "content-type": rawContentType },
    }).formData()
  } catch {
    return errorResponse(400, "INVALID_INPUT", "Dữ liệu biểu mẫu (multipart/form-data) không hợp lệ.")
  }

  const fileEntry = formData.get("file") ?? formData.get("image")
  if (!fileEntry || typeof fileEntry === "string") {
    return errorResponse(
      400,
      "INVALID_INPUT",
      "Vui lòng chọn ảnh chứng từ / biên lai cần kiểm tra (JPEG, PNG hoặc WebP)."
    )
  }

  if (fileEntry.size === 0) {
    return errorResponse(400, "INVALID_INPUT", "Tệp ảnh chứng từ trống (0 byte). Vui lòng chọn ảnh hợp lệ.")
  }

  if (fileEntry.size > VERIFY_RECEIPT_MAX_UPLOAD_BYTES) {
    return errorResponse(
      413,
      "PAYLOAD_TOO_LARGE",
      "Ảnh chứng từ vượt quá giới hạn tối đa 4 MB. Vui lòng nén hoặc cắt gọn ảnh rồi thử lại."
    )
  }

  let imageBytes: Uint8Array
  try {
    imageBytes = new Uint8Array(await fileEntry.arrayBuffer())
  } catch {
    return errorResponse(400, "INVALID_INPUT", "Không thể đọc nội dung tệp ảnh chứng từ. Vui lòng chọn ảnh lại.")
  }

  if (imageBytes.byteLength === 0) {
    return errorResponse(400, "INVALID_INPUT", "Tệp ảnh chứng từ trống (0 byte). Vui lòng chọn ảnh hợp lệ.")
  }

  if (imageBytes.byteLength > VERIFY_RECEIPT_MAX_UPLOAD_BYTES) {
    return errorResponse(
      413,
      "PAYLOAD_TOO_LARGE",
      "Ảnh chứng từ vượt quá giới hạn tối đa 4 MB. Vui lòng nén hoặc cắt gọn ảnh rồi thử lại."
    )
  }

  const detected = detectImageType(imageBytes)
  if (!detected || !(DOSAFE_DOC_FORGERY_ALLOWED_MIMES as readonly string[]).includes(detected.mime)) {
    return errorResponse(
      415,
      "UNSUPPORTED_MEDIA_TYPE",
      "Chỉ hỗ trợ ảnh chứng từ định dạng JPEG, PNG hoặc WebP hợp lệ (không hỗ trợ SVG, HTML, PDF hoặc tệp giả mạo đuôi)."
    )
  }

  const rawAccountId = formData.get("accountId")
  let accountId: string | null = null
  if (rawAccountId !== null) {
    if (typeof rawAccountId !== "string") {
      return errorResponse(400, "INVALID_INPUT", "Mã tài khoản nhận tiền không hợp lệ.")
    }
    const trimmedAccountId = rawAccountId.trim()
    if (trimmedAccountId) {
      if (!isUuid(trimmedAccountId)) {
        return errorResponse(400, "INVALID_INPUT", "Mã tài khoản nhận tiền không đúng định dạng.")
      }
      accountId = trimmedAccountId
    }
  }

  const amountParsed = parseOptionalExpectedAmountVnd(formData.get("expectedAmountVnd"))
  if (!amountParsed.valid) {
    return errorResponse(400, "INVALID_INPUT", "Số tiền VNĐ dự kiến không hợp lệ (nhập số nguyên dương).")
  }

  const refParsed = parseOptionalReferenceCode(formData.get("expectedReferenceCode"))
  if (!refParsed.valid) {
    return errorResponse(
      400,
      "INVALID_INPUT",
      "Mã tham chiếu không hợp lệ (chỉ chấp nhận mã GV… hoặc XM… gồm 6–26 ký tự chữ và số)."
    )
  }

  const dateParsed = parseOptionalDateIso(formData.get("expectedDateIso"))
  if (!dateParsed.valid) {
    return errorResponse(400, "INVALID_INPUT", "Ngày giao dịch dự kiến không hợp lệ.")
  }

  // 8. Verify session JWT & optional receiving account strictly under caller RLS
  //    (NEVER dbService — fail closed on unauthorized or unknown accountId).
  const db = dbAs(session.accessToken)
  let account: ReceivingAccount | null = null

  try {
    if (accountId) {
      const [loadedAccount, staff] = await Promise.all([getAccount(db, accountId), isStaff(db, FINANCE_ROLES)])
      if (
        !loadedAccount ||
        (loadedAccount.owner_user_id !== session.user.id && !staff) ||
        loadedAccount.verification_status === "rejected"
      ) {
        return errorResponse(
          403,
          "FORBIDDEN",
          "Bạn không có quyền đối chiếu chứng từ với tài khoản nhận tiền này hoặc tài khoản không khả dụng."
        )
      }
      account = loadedAccount
    } else {
      // Lightweight RLS probe verifies the session JWT with PostgREST BEFORE consuming
      // quota or calling DOSafe so forged/expired cookies cannot burn rate-limit budget.
      const { error } = await db.from("receiving_accounts").select("id").limit(1)
      if (error) {
        if (isSessionRejected(error)) {
          return errorResponse(401, "UNAUTHORIZED", "Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.")
        }
        return errorResponse(500, "INTERNAL_ERROR", "Không thể xác minh phiên làm việc lúc này. Vui lòng thử lại sau.")
      }
    }
  } catch (error) {
    if (isSessionRejected(error)) {
      return errorResponse(401, "UNAUTHORIZED", "Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.")
    }
    return errorResponse(500, "INTERNAL_ERROR", "Không thể xác minh thông tin tài khoản nhận tiền lúc này.")
  }

  // 9. Consume durable per-user HMAC rate limit strictly AFTER RLS verification
  //    and BEFORE calling DOSafe: fail-closed pre-upstream consumption prevents
  //    unthrottled upstream flood loops during DOSafe degradation or outages.
  const rateLimit = await consumeAiRateLimit({
    endpoint: RATE_LIMIT_ENDPOINT,
    clientKey,
    clientLimit: RATE_LIMIT_MAX_REQUESTS,
    clientWindowSeconds: RATE_LIMIT_WINDOW_SECONDS,
    globalDailyCap,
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
        ? "Hệ thống đã đạt hạn mức kiểm tra chứng từ tự động trong ngày. Vui lòng thử lại vào ngày mai hoặc đối chiếu trực tiếp sao kê gốc."
        : `Bạn đã dùng hết ${RATE_LIMIT_MAX_REQUESTS} lượt kiểm tra chứng từ tự động trong 15 phút qua. Vui lòng thử lại sau ${retryAfterSeconds} giây.`
    return errorResponse(429, "RATE_LIMITED", msg, {
      retryAfterSeconds,
      headers: { "Retry-After": String(retryAfterSeconds) },
    })
  }

  // 10. Run DOSafe document-forgery detection + deterministic validity cross-check.
  try {
    const dosafeCall = await detectDosafeDocForgery(
      {
        bytes: imageBytes,
        filename: fileEntry.name || "bank-receipt",
        mimeType: detected.mime,
      },
      {
        clientIdSeed: session.user.id,
        signal: request.signal,
      }
    )

    const validity = evaluateReceiptValidity({
      serviceStatus: dosafeCall.status,
      dosafe: dosafeCall.status === "ok" ? dosafeCall.result : null,
      expectedAmountVnd: amountParsed.value,
      expectedDateIso: dateParsed.value,
      expectedBankBin: account?.bank_bin ?? null,
      expectedBankName: account?.bank_bin ? bankLabel(account.bank_bin) : null,
      expectedAccountNumber: account?.account_number ?? null,
      expectedReferenceCode: refParsed.value,
    })

    const response: VerifyReceiptResponse = {
      ok: true,
      validity,
      accountLabel: account ? accountLabel(account) : null,
      checkedAt: new Date().toISOString(),
    }

    return jsonResponse(response, 200)
  } catch {
    return errorResponse(
      500,
      "INTERNAL_ERROR",
      "Không thể kiểm tra chứng từ lúc này. Vui lòng đối chiếu trực tiếp với sao kê gốc từ ngân hàng."
    )
  }
}
