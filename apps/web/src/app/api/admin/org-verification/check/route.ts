import { createHmac } from "node:crypto"

import { NextResponse, type NextRequest } from "next/server"
import { z } from "zod"

import { getSession } from "@/lib/auth/session"
import { isStaff } from "@/lib/campaigns"
import {
  buildDomainVerificationTxtHost,
  isValidDomainVerificationToken,
  normalizeOfficialDomain,
  normalizeVietnameseTaxCode,
} from "@/lib/org-verification"
import { dbAs } from "@/lib/supabase"
import { isSessionRejected } from "@/server/contributions"
import { isSameOriginRequest } from "@/server/dosclaw-chat"
import { generateDomainVerificationToken, lookupVietnameseTaxCode, verifyDomainDnsTxt } from "@/server/org-verification"
import { consumeAiRateLimit, resolveAiRateLimitHmacSecret } from "@/server/rate-limit/ai-rate-limit"

export const dynamic = "force-dynamic"
export const maxDuration = 30

const ADMIN_ORG_VERIFICATION_ROLES = ["moderator", "finance", "admin"] as const

const MAX_JSON_BODY_BYTES = 8 * 1024

const RATE_LIMIT_ENDPOINT = "admin_org_verification_check"
const RATE_LIMIT_MAX_REQUESTS = 60
const RATE_LIMIT_WINDOW_SECONDS = 60 * 60
const GLOBAL_DAILY_CAP = 600

const SECURITY_HEADERS: Readonly<Record<string, string>> = {
  "Cache-Control": "no-store",
  "X-Content-Type-Options": "nosniff",
}

type AdminOrgCheckErrorCode =
  | "FORBIDDEN_ORIGIN"
  | "UNAUTHORIZED"
  | "FORBIDDEN"
  | "INVALID_INPUT"
  | "UNSUPPORTED_MEDIA_TYPE"
  | "PAYLOAD_TOO_LARGE"
  | "RATE_LIMITED"
  | "SERVICE_UNAVAILABLE"
  | "INTERNAL_ERROR"

const GenerateTokenRequestSchema = z
  .object({
    action: z.literal("generate_token"),
    domain: z.string().trim().min(1, "Vui lòng nhập tên miền chính thức.").max(253, "Tên miền quá dài."),
  })
  .strict()

const CheckRequestSchema = z
  .object({
    action: z.literal("check"),
    taxId: z.string().trim().max(32, "Mã số thuế quá dài.").optional(),
    declaredLegalName: z.string().trim().max(300, "Tên pháp lý khai báo quá dài.").optional(),
    domain: z.string().trim().max(253, "Tên miền quá dài.").optional(),
    expectedDomainToken: z.string().trim().max(128, "Mã xác minh DNS TXT quá dài.").optional(),
  })
  .strict()

const AdminOrgCheckRequestSchema = z.discriminatedUnion("action", [GenerateTokenRequestSchema, CheckRequestSchema])

function jsonResponse(body: unknown, status: number, extraHeaders?: Record<string, string>): NextResponse {
  return NextResponse.json(body, {
    status,
    headers: { ...SECURITY_HEADERS, ...extraHeaders },
  })
}

function errorResponse(
  status: number,
  code: AdminOrgCheckErrorCode,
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

function deriveAdminRateLimitKey(userId: string): string {
  const secret = resolveAiRateLimitHmacSecret(process.env)
  return createHmac("sha256", secret)
    .update(`give:admin-org-verification-check:user:${userId.trim()}`)
    .digest("base64url")
}

type BoundedJsonResult =
  { ok: true; data: unknown } | { ok: false; status: 400 | 413; code: "INVALID_INPUT" | "PAYLOAD_TOO_LARGE" }

async function readBoundedJson(request: NextRequest, maxBytes: number): Promise<BoundedJsonResult> {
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

  try {
    const text = new TextDecoder().decode(combined)
    return { ok: true, data: JSON.parse(text) }
  } catch {
    return { ok: false, status: 400, code: "INVALID_INPUT" }
  }
}

/**
 * POST /api/admin/org-verification/check (DOS/Give#1021)
 *
 * Staff-only stateless Layer 1 (VietQR MST lookup + legal-name comparison) and
 * Layer 2A (DNS TXT domain verification + CSPRNG token generator) endpoint for
 * `/admin/ai-screening` Tab 2:
 * 1. Same-origin CSRF check (`isSameOriginRequest`) -> `403`
 * 2. Authenticated session check (`getSession`) -> `401`
 * 3. Staff RBAC check (`isStaff(dbAs(accessToken), ["moderator", "finance", "admin"])`, NEVER `dbService()`) -> `403`
 * 4. Strict `application/json` + bounded 8 KiB streaming body read + Zod validation -> `415` / `413` / `400`
 * 5. Fail-closed durable per-admin HMAC rate limit (`60 req / hour`) -> `429` / `503`
 * 6. Execute `generateDomainVerificationToken()` or `lookupVietnameseTaxCode()` / `verifyDomainDnsTxt()` -> `200` with `Cache-Control: no-store`.
 */
export async function POST(request: NextRequest) {
  // 1. Same-origin CSRF check
  if (!isSameOriginRequest(request)) {
    return errorResponse(403, "FORBIDDEN_ORIGIN", "Yêu cầu không hợp lệ do khác nguồn gốc (origin).")
  }

  // 2. Authenticated session check
  const session = await getSession()
  if (!session) {
    return errorResponse(401, "UNAUTHORIZED", "Vui lòng đăng nhập để sử dụng công cụ xác minh pháp nhân tổ chức.")
  }

  // 3. Staff RBAC check strictly under caller-authenticated RLS (never dbService)
  const db = dbAs(session.accessToken)
  let allowed = false
  try {
    allowed = await isStaff(db, [...ADMIN_ORG_VERIFICATION_ROLES])
  } catch (error) {
    if (isSessionRejected(error)) {
      return errorResponse(401, "UNAUTHORIZED", "Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.")
    }
    return errorResponse(500, "INTERNAL_ERROR", "Không thể xác minh quyền quản trị lúc này. Vui lòng thử lại sau.")
  }
  if (!allowed) {
    return errorResponse(
      403,
      "FORBIDDEN",
      "Bạn không có quyền sử dụng công cụ xác minh pháp nhân tổ chức (yêu cầu quyền kiểm duyệt, tài chính hoặc quản trị)."
    )
  }

  // 4. Strict application/json Content-Type & preliminary Content-Length check
  const rawContentType = request.headers.get("content-type")?.trim() ?? ""
  const mediaType = rawContentType.split(";")[0]?.trim().toLowerCase() ?? ""
  if (mediaType !== "application/json") {
    return errorResponse(415, "UNSUPPORTED_MEDIA_TYPE", "Định dạng yêu cầu không hợp lệ (cần application/json).")
  }

  const contentLengthHeader = request.headers.get("content-length")?.trim()
  if (contentLengthHeader) {
    const declared = Number(contentLengthHeader)
    if (!Number.isFinite(declared) || declared < 0) {
      return errorResponse(400, "INVALID_INPUT", "Kích thước dữ liệu gửi lên không hợp lệ.")
    }
    if (declared > MAX_JSON_BODY_BYTES) {
      return errorResponse(413, "PAYLOAD_TOO_LARGE", "Dữ liệu yêu cầu vượt quá giới hạn cho phép.")
    }
  }

  const rawJson = await readBoundedJson(request, MAX_JSON_BODY_BYTES)
  if (!rawJson.ok) {
    if (rawJson.status === 413) {
      return errorResponse(413, "PAYLOAD_TOO_LARGE", "Dữ liệu yêu cầu vượt quá giới hạn cho phép.")
    }
    return errorResponse(400, "INVALID_INPUT", "Dữ liệu JSON không hợp lệ.")
  }

  const parsed = AdminOrgCheckRequestSchema.safeParse(rawJson.data)
  if (!parsed.success) {
    const firstIssue = parsed.error.issues[0]?.message ?? "Dữ liệu xác minh tổ chức không hợp lệ."
    return errorResponse(400, "INVALID_INPUT", firstIssue)
  }

  const payload = parsed.data

  // Validate action-specific normalized inputs BEFORE consuming rate-limit quota.
  if (payload.action === "generate_token") {
    const normalizedDomain = normalizeOfficialDomain(payload.domain)
    const recordName = normalizedDomain ? buildDomainVerificationTxtHost(normalizedDomain) : null
    if (!normalizedDomain || !recordName) {
      return errorResponse(
        400,
        "INVALID_INPUT",
        "Tên miền chính thức không hợp lệ (chỉ chấp nhận tên miền công khai dạng to-chuc.vn, không gồm http:// hay đường dẫn)."
      )
    }

    const rate = await consumeAiRateLimit({
      endpoint: RATE_LIMIT_ENDPOINT,
      clientKey: deriveAdminRateLimitKey(session.user.id),
      clientLimit: RATE_LIMIT_MAX_REQUESTS,
      clientWindowSeconds: RATE_LIMIT_WINDOW_SECONDS,
      globalDailyCap: GLOBAL_DAILY_CAP,
      failClosedOnStoreError: true,
    })

    if (!rate.allowed) {
      const retryAfterSeconds = Math.max(1, Math.ceil(rate.retryAfterSeconds))
      if (rate.scope === "store_unavailable") {
        return errorResponse(
          503,
          "SERVICE_UNAVAILABLE",
          "Hệ thống kiểm soát lưu lượng đang tạm gián đoạn. Vui lòng thử lại sau ít phút.",
          { retryAfterSeconds, headers: { "Retry-After": String(retryAfterSeconds) } }
        )
      }
      const msg =
        rate.scope === "global"
          ? "Hệ thống đã đạt hạn mức xác minh pháp nhân tự động trong ngày. Vui lòng thử lại vào ngày mai."
          : `Bạn đã dùng hết ${RATE_LIMIT_MAX_REQUESTS} lượt xác minh pháp nhân trong 1 giờ qua. Vui lòng thử lại sau ${retryAfterSeconds} giây.`
      return errorResponse(429, "RATE_LIMITED", msg, {
        retryAfterSeconds,
        headers: { "Retry-After": String(retryAfterSeconds) },
      })
    }

    const token = generateDomainVerificationToken()
    return jsonResponse(
      {
        ok: true,
        action: "generate_token",
        domain: normalizedDomain,
        recordName,
        recordType: "TXT",
        token,
        generatedAt: new Date().toISOString(),
        remaining: rate.remaining,
        limit: RATE_LIMIT_MAX_REQUESTS,
      },
      200
    )
  }

  // Action: "check" (Layer 1 MST VietQR + legal-name comparison and/or Layer 2A DNS TXT)
  const rawTaxId = payload.taxId ?? ""
  const rawDomain = payload.domain ?? ""
  const rawToken = payload.expectedDomainToken ?? ""
  const declaredLegalName = payload.declaredLegalName || undefined

  if (!rawTaxId && !rawDomain) {
    if (rawToken) {
      return errorResponse(400, "INVALID_INPUT", "Vui lòng nhập tên miền chính thức đi kèm mã xác minh DNS TXT.")
    }
    return errorResponse(400, "INVALID_INPUT", "Vui lòng nhập mã số thuế (MST) hoặc tên miền chính thức cần xác minh.")
  }

  let normalizedTaxId: string | null = null
  if (rawTaxId) {
    normalizedTaxId = normalizeVietnameseTaxCode(rawTaxId)
    if (!normalizedTaxId) {
      return errorResponse(
        400,
        "INVALID_INPUT",
        "Mã số thuế không hợp lệ (cần đúng 10 chữ số hoặc 13 chữ số dạng 0123456789-001)."
      )
    }
  }

  let normalizedDomain: string | null = null
  let validToken: string | null = null
  if (rawDomain) {
    normalizedDomain = normalizeOfficialDomain(rawDomain)
    const recordName = normalizedDomain ? buildDomainVerificationTxtHost(normalizedDomain) : null
    if (!normalizedDomain || !recordName) {
      return errorResponse(
        400,
        "INVALID_INPUT",
        "Tên miền chính thức không hợp lệ (chỉ chấp nhận tên miền công khai dạng to-chuc.vn, không gồm http:// hay đường dẫn)."
      )
    }
    if (!isValidDomainVerificationToken(rawToken)) {
      return errorResponse(
        400,
        "INVALID_INPUT",
        "Vui lòng nhập hoặc tạo mã xác minh DNS TXT hợp lệ (định dạng give-verify-...) trước khi kiểm tra tên miền."
      )
    }
    validToken = rawToken
  } else if (rawToken) {
    return errorResponse(400, "INVALID_INPUT", "Vui lòng nhập tên miền chính thức đi kèm mã xác minh DNS TXT.")
  }

  // 5. Fail-closed durable per-admin rate limit strictly BEFORE outbound VietQR / DNS calls
  const rate = await consumeAiRateLimit({
    endpoint: RATE_LIMIT_ENDPOINT,
    clientKey: deriveAdminRateLimitKey(session.user.id),
    clientLimit: RATE_LIMIT_MAX_REQUESTS,
    clientWindowSeconds: RATE_LIMIT_WINDOW_SECONDS,
    globalDailyCap: GLOBAL_DAILY_CAP,
    failClosedOnStoreError: true,
  })

  if (!rate.allowed) {
    const retryAfterSeconds = Math.max(1, Math.ceil(rate.retryAfterSeconds))
    if (rate.scope === "store_unavailable") {
      return errorResponse(
        503,
        "SERVICE_UNAVAILABLE",
        "Hệ thống kiểm soát lưu lượng đang tạm gián đoạn. Vui lòng thử lại sau ít phút.",
        { retryAfterSeconds, headers: { "Retry-After": String(retryAfterSeconds) } }
      )
    }
    const msg =
      rate.scope === "global"
        ? "Hệ thống đã đạt hạn mức xác minh pháp nhân tự động trong ngày. Vui lòng thử lại vào ngày mai."
        : `Bạn đã dùng hết ${RATE_LIMIT_MAX_REQUESTS} lượt xác minh pháp nhân trong 1 giờ qua. Vui lòng thử lại sau ${retryAfterSeconds} giây.`
    return errorResponse(429, "RATE_LIMITED", msg, {
      retryAfterSeconds,
      headers: { "Retry-After": String(retryAfterSeconds) },
    })
  }

  // 6. Run Layer 1 (VietQR MST + legal-name cross-check) and/or Layer 2A (DNS TXT) in parallel
  try {
    const [taxLookup, domainVerification] = await Promise.all([
      normalizedTaxId
        ? lookupVietnameseTaxCode(normalizedTaxId, {
            declaredOrgName: declaredLegalName,
            signal: request.signal,
          })
        : Promise.resolve(null),
      normalizedDomain && validToken ? verifyDomainDnsTxt(normalizedDomain, validToken) : Promise.resolve(null),
    ])

    return jsonResponse(
      {
        ok: true,
        action: "check",
        taxLookup,
        domainVerification,
        checkedAt: new Date().toISOString(),
        remaining: rate.remaining,
        limit: RATE_LIMIT_MAX_REQUESTS,
      },
      200
    )
  } catch {
    return errorResponse(500, "INTERNAL_ERROR", "Không thể hoàn tất xác minh pháp nhân lúc này. Vui lòng thử lại sau.")
  }
}
