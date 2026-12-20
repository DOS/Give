import { createHmac } from "node:crypto"

import { metric } from "@vercel/functions"
import { NextResponse, type NextRequest } from "next/server"
import { z } from "zod"

import { getSession } from "@/lib/auth/session"
import {
  compareOrgLegalName,
  normalizeVietnameseTaxCode,
  type OrgLegalNameComparison,
  type TaxLookupSnapshot,
} from "@/lib/org-verification"
import { dbAs } from "@/lib/supabase"
import { isSessionRejected } from "@/server/contributions"
import { isSameOriginRequest, readBoundedJsonBody } from "@/server/dosclaw-chat"
import { lookupVietnameseTaxCode } from "@/server/org-verification"
import {
  checkAiRateLimitDryRun,
  consumeAiRateLimit,
  resolveAiDailyCap,
  resolveAiRateLimitHmacSecret,
} from "@/server/rate-limit/ai-rate-limit"

export const dynamic = "force-dynamic"
export const maxDuration = 30

const MAX_BODY_BYTES = 4 * 1024

const RATE_LIMIT_ENDPOINT = "org_tax_lookup"
const RATE_LIMIT_MAX_REQUESTS = 15
const RATE_LIMIT_WINDOW_SECONDS = 15 * 60
const DAILY_CAP_ENV_KEY = "GIVE_AI_DAILY_CAP_ORG_TAX_LOOKUP"
const DAILY_CAP_DEFAULT = 1_000

const FAIL_OPEN_SUFFIX_VI = "Không chặn việc tạo hồ sơ — bạn vẫn có thể tự nhập đúng tên theo Giấy phép kinh doanh."

const SECURITY_HEADERS: Readonly<Record<string, string>> = {
  "Cache-Control": "no-store",
  "X-Content-Type-Options": "nosniff",
}

const TaxLookupRequestSchema = z
  .object({
    taxId: z.string().trim().min(1).max(32),
    declaredLegalName: z.string().trim().max(300).nullish(),
  })
  .strict()

type TaxLookupMetricOutcome =
  | "found"
  | "not_found"
  | "invalid_tax_id"
  | "invalid_input"
  | "unauthorized"
  | "forbidden"
  | "rate_limited"
  | "timeout"
  | "unavailable"
  | "error"

export type TaxLookupApiErrorStatus =
  | "forbidden"
  | "unauthorized"
  | "unsupported_media_type"
  | "payload_too_large"
  | "invalid_input"
  | "invalid_tax_id"
  | "rate_limited"
  | "unavailable"
  | "internal_error"

export interface TaxLookupApiErrorResponse {
  ok: false
  status: TaxLookupApiErrorStatus
  messageVi: string
  retryAfterSeconds?: number
}

export interface TaxLookupApiFoundResponse {
  ok: true
  status: "found"
  taxId: string
  snapshot: TaxLookupSnapshot
  nameComparison: OrgLegalNameComparison | null
  messageVi: string
}

export interface TaxLookupApiMissResponse {
  ok: true
  status: "not_found" | "timeout" | "rate_limited" | "unavailable"
  taxId: string
  snapshot: null
  nameComparison: null
  messageVi: string
}

export type TaxLookupApiResponse = TaxLookupApiFoundResponse | TaxLookupApiMissResponse | TaxLookupApiErrorResponse

function emitTaxLookupMetrics(startedAt: number, outcome: TaxLookupMetricOutcome): void {
  const rawElapsed = performance.now() - startedAt
  const durationMs = Number.isFinite(rawElapsed) ? Math.max(0, Math.round(rawElapsed * 100) / 100) : 0
  try {
    metric("org_verification.tax_lookup.requests", 1, { outcome })
    metric("org_verification.tax_lookup.duration_ms", durationMs, { outcome })
  } catch {
    // Metrics must never disrupt API responses or HTTP status codes.
  }
}

function jsonResponse(body: TaxLookupApiResponse, status: number, extraHeaders?: Record<string, string>): NextResponse {
  return NextResponse.json(body, {
    status,
    headers: { ...SECURITY_HEADERS, ...extraHeaders },
  })
}

function errorResponse(
  startedAt: number,
  httpStatus: number,
  status: TaxLookupApiErrorStatus,
  metricOutcome: TaxLookupMetricOutcome,
  messageVi: string,
  extra?: { retryAfterSeconds?: number; headers?: Record<string, string> }
): NextResponse {
  emitTaxLookupMetrics(startedAt, metricOutcome)
  const payload: TaxLookupApiErrorResponse = {
    ok: false,
    status,
    messageVi,
    ...(extra?.retryAfterSeconds !== undefined ? { retryAfterSeconds: extra.retryAfterSeconds } : {}),
  }
  return jsonResponse(payload, httpStatus, extra?.headers)
}

function deriveUserRateLimitKey(userId: string): string {
  const secret = resolveAiRateLimitHmacSecret(process.env)
  return createHmac("sha256", secret).update(`give:org-tax-lookup:user:${userId.trim()}`).digest("base64url")
}

function bodyErrorDetails(
  error: string,
  status: 400 | 413 | 415
): { apiStatus: TaxLookupApiErrorStatus; messageVi: string } {
  if (status === 413 || error === "payload_too_large") {
    return {
      apiStatus: "payload_too_large",
      messageVi: "Dữ liệu tra cứu mã số thuế vượt quá giới hạn cho phép.",
    }
  }
  if (status === 415 || error === "unsupported_media_type") {
    return {
      apiStatus: "unsupported_media_type",
      messageVi: "Định dạng yêu cầu không hợp lệ (cần Content-Type: application/json).",
    }
  }
  if (error === "invalid_json") {
    return {
      apiStatus: "invalid_input",
      messageVi: "Nội dung JSON gửi lên không hợp lệ.",
    }
  }
  return {
    apiStatus: "invalid_input",
    messageVi: "Dữ liệu tra cứu mã số thuế gửi lên không hợp lệ.",
  }
}

function upstreamMissMessageVi(status: "not_found" | "timeout" | "rate_limited" | "unavailable"): string {
  switch (status) {
    case "not_found":
      return `Không tìm thấy doanh nghiệp với mã số thuế này trên dữ liệu VietQR. ${FAIL_OPEN_SUFFIX_VI}`
    case "timeout":
      return `Hệ thống tra cứu VietQR phản hồi quá thời gian chờ. ${FAIL_OPEN_SUFFIX_VI}`
    case "rate_limited":
      return `Hệ thống tra cứu VietQR đang tạm giới hạn lượt gọi. ${FAIL_OPEN_SUFFIX_VI}`
    case "unavailable":
      return `Hệ thống tra cứu VietQR tạm thời chưa sẵn sàng. ${FAIL_OPEN_SUFFIX_VI}`
  }
}

/**
 * POST /api/me/org-verification/tax-lookup (DOS/Give#1020)
 *
 * Stateless authenticated Vietnamese Tax ID (MST) lookup for organizer profile
 * auto-fill on `/tao-chien-dich`, backed by Layer 1 VietQR Business API (#1013):
 * 1. Same-origin CSRF check (`isSameOriginRequest`) -> `403`
 * 2. Authenticated session check (`getSession`) -> `401`
 * 3. Bounded `application/json` body read (`<= 4 KiB`) -> `415` / `413` / `400`
 * 4. Strict Zod validation & MST normalization (`normalizeVietnameseTaxCode`) -> `400`
 * 5. Read-only durable per-user HMAC rate-limit dry-run (`15 req / 15 min` + daily cap) -> `429` / `503`
 * 6. Lightweight PostgREST RLS probe verifying the caller JWT (`dbAs(session.accessToken)`) -> `401`
 * 7. Consume durable rate-limit slot strictly AFTER JWT verification and BEFORE calling VietQR -> `429` / `503`
 * 8. Call `lookupVietnameseTaxCode()` + optional `compareOrgLegalName()` -> `200` with `Cache-Control: no-store`.
 */
export async function POST(request: NextRequest) {
  const startedAt = performance.now()

  // 1. Same-origin CSRF check
  if (!isSameOriginRequest(request)) {
    return errorResponse(startedAt, 403, "forbidden", "forbidden", "Yêu cầu không hợp lệ do khác nguồn gốc (origin).")
  }

  // 2. Authenticated session check
  const session = await getSession()
  if (!session) {
    return errorResponse(
      startedAt,
      401,
      "unauthorized",
      "unauthorized",
      "Vui lòng đăng nhập để tra cứu mã số thuế tổ chức."
    )
  }

  // 3. Bounded JSON body read (<= 4 KiB)
  const bodyResult = await readBoundedJsonBody(request, MAX_BODY_BYTES)
  if (!bodyResult.ok) {
    const { apiStatus, messageVi } = bodyErrorDetails(bodyResult.error, bodyResult.status)
    return errorResponse(startedAt, bodyResult.status, apiStatus, "invalid_input", messageVi)
  }

  // 4. Strict Zod payload & MST validation
  const validated = TaxLookupRequestSchema.safeParse(bodyResult.data)
  if (!validated.success) {
    return errorResponse(
      startedAt,
      400,
      "invalid_input",
      "invalid_input",
      "Vui lòng nhập mã số thuế hợp lệ (10 chữ số hoặc 13 chữ số dạng 0123456789-001)."
    )
  }

  const normalizedTaxCode = normalizeVietnameseTaxCode(validated.data.taxId)
  if (!normalizedTaxCode) {
    return errorResponse(
      startedAt,
      400,
      "invalid_tax_id",
      "invalid_tax_id",
      "Mã số thuế không hợp lệ. Vui lòng nhập đúng 10 chữ số (hoặc 13 chữ số dạng 0123456789-001 cho chi nhánh)."
    )
  }

  const declaredLegalName = validated.data.declaredLegalName?.trim() || null

  // 5. Read-only durable rate-limit dry-run BEFORE hitting PostgREST or upstream VietQR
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
        startedAt,
        503,
        "unavailable",
        "unavailable",
        `Hệ thống kiểm soát lưu lượng đang tạm gián đoạn. ${FAIL_OPEN_SUFFIX_VI}`,
        { retryAfterSeconds, headers: { "Retry-After": String(retryAfterSeconds) } }
      )
    }
    const messageVi =
      preCheck.scope === "global"
        ? `Hệ thống đã đạt hạn mức tra cứu mã số thuế trong ngày. ${FAIL_OPEN_SUFFIX_VI}`
        : `Bạn đã dùng hết ${RATE_LIMIT_MAX_REQUESTS} lượt tra cứu mã số thuế trong 15 phút qua. Vui lòng thử lại sau ${retryAfterSeconds} giây. ${FAIL_OPEN_SUFFIX_VI}`
    return errorResponse(startedAt, 429, "rate_limited", "rate_limited", messageVi, {
      retryAfterSeconds,
      headers: { "Retry-After": String(retryAfterSeconds) },
    })
  }

  // 6. Lightweight PostgREST RLS probe verifies the session JWT signature & expiry
  //    BEFORE consuming quota or calling VietQR so forged/expired cookies cannot burn
  //    rate-limit budget or proxy outbound requests.
  try {
    const db = dbAs(session.accessToken)
    const { error: probeError } = await db
      .from("organizers")
      .select("user_id")
      .eq("user_id", session.user.id)
      .maybeSingle()
    if (probeError) {
      if (isSessionRejected(probeError)) {
        return errorResponse(
          startedAt,
          401,
          "unauthorized",
          "unauthorized",
          "Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại."
        )
      }
      return errorResponse(
        startedAt,
        500,
        "internal_error",
        "error",
        `Không thể xác minh phiên làm việc lúc này. ${FAIL_OPEN_SUFFIX_VI}`
      )
    }
  } catch (error) {
    if (isSessionRejected(error)) {
      return errorResponse(
        startedAt,
        401,
        "unauthorized",
        "unauthorized",
        "Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại."
      )
    }
    return errorResponse(
      startedAt,
      500,
      "internal_error",
      "error",
      `Không thể xác minh phiên làm việc lúc này. ${FAIL_OPEN_SUFFIX_VI}`
    )
  }

  // 7. Consume durable per-user HMAC rate limit strictly AFTER JWT verification
  //    and BEFORE calling VietQR.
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
        startedAt,
        503,
        "unavailable",
        "unavailable",
        `Hệ thống kiểm soát lưu lượng đang tạm gián đoạn. ${FAIL_OPEN_SUFFIX_VI}`,
        { retryAfterSeconds, headers: { "Retry-After": String(retryAfterSeconds) } }
      )
    }
    const messageVi =
      rateLimit.scope === "global"
        ? `Hệ thống đã đạt hạn mức tra cứu mã số thuế trong ngày. ${FAIL_OPEN_SUFFIX_VI}`
        : `Bạn đã dùng hết ${RATE_LIMIT_MAX_REQUESTS} lượt tra cứu mã số thuế trong 15 phút qua. Vui lòng thử lại sau ${retryAfterSeconds} giây. ${FAIL_OPEN_SUFFIX_VI}`
    return errorResponse(startedAt, 429, "rate_limited", "rate_limited", messageVi, {
      retryAfterSeconds,
      headers: { "Retry-After": String(retryAfterSeconds) },
    })
  }

  // 8. Call SSRF-locked Layer 1 VietQR tax code lookup engine + optional legal name comparison.
  try {
    const lookupResult = await lookupVietnameseTaxCode(normalizedTaxCode, {
      declaredOrgName: declaredLegalName,
      signal: request.signal,
    })

    if (lookupResult.status === "invalid_tax_code") {
      return errorResponse(
        startedAt,
        400,
        "invalid_tax_id",
        "invalid_tax_id",
        "Mã số thuế không hợp lệ. Vui lòng kiểm tra lại đúng 10 chữ số (hoặc 13 chữ số cho chi nhánh)."
      )
    }

    if (lookupResult.status === "found") {
      const nameComparison = declaredLegalName
        ? (lookupResult.snapshot.legalNameComparison ??
          compareOrgLegalName(declaredLegalName, lookupResult.snapshot.officialName))
        : null

      emitTaxLookupMetrics(startedAt, "found")
      const payload: TaxLookupApiFoundResponse = {
        ok: true,
        status: "found",
        taxId: lookupResult.snapshot.taxCode,
        snapshot: lookupResult.snapshot,
        nameComparison,
        messageVi: "Đã tìm thấy thông tin doanh nghiệp từ dữ liệu mã số thuế VietQR.",
      }
      return jsonResponse(payload, 200)
    }

    emitTaxLookupMetrics(startedAt, lookupResult.status)
    const payload: TaxLookupApiMissResponse = {
      ok: true,
      status: lookupResult.status,
      taxId: normalizedTaxCode,
      snapshot: null,
      nameComparison: null,
      messageVi: upstreamMissMessageVi(lookupResult.status),
    }
    return jsonResponse(payload, 200)
  } catch {
    return errorResponse(
      startedAt,
      500,
      "internal_error",
      "error",
      `Không thể tra cứu mã số thuế lúc này. ${FAIL_OPEN_SUFFIX_VI}`
    )
  }
}
