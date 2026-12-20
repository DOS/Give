import "server-only"

import { z } from "zod"

import {
  compareOrgLegalName,
  normalizeVietnameseTaxCode,
  TaxLookupSnapshotSchema,
  type TaxLookupResult,
  type TaxLookupSnapshot,
} from "@/lib/org-verification"

export const VIETQR_BUSINESS_API_ORIGIN = "https://api.vietqr.io"
export const VIETQR_BUSINESS_API_BASE_URL = `${VIETQR_BUSINESS_API_ORIGIN}/v2/business`
export const VIETQR_TAX_LOOKUP_TIMEOUT_MS = 6_000
export const VIETQR_TAX_LOOKUP_MAX_RESPONSE_BYTES = 64 * 1024

export interface TaxLookupOptions {
  declaredOrgName?: string | null
  bankAccountHolderName?: string | null
  timeoutMs?: number
  fetchImpl?: typeof fetch
  signal?: AbortSignal
  now?: () => Date
}

const UpstreamVietQrBusinessResponseSchema = z.object({
  code: z.string().trim().min(1).max(16),
  desc: z.string().nullish(),
  data: z.unknown().nullish(),
})

const UpstreamVietQrBusinessDataSchema = z.object({
  id: z.string().trim().min(1).max(32),
  name: z.string().trim().min(1).max(300),
  internationalName: z.string().max(1000).nullish(),
  shortName: z.string().max(1000).nullish(),
  address: z.string().max(1000).nullish(),
  status: z.string().max(1000).nullish(),
})

const XML_TAG_RE = /<\/?[a-zA-Z!|][^<>]*>/g

function sanitizeBusinessText(raw: string | null | undefined, maxChars: number): string | null {
  if (typeof raw !== "string") return null
  const bounded = raw.slice(0, maxChars * 4)
  let stripped = ""
  for (let i = 0; i < bounded.length; i += 1) {
    const code = bounded.charCodeAt(i)
    if (code === 0x09 || code === 0x0a || code === 0x0d) {
      stripped += " "
      continue
    }
    if (code <= 0x1f || code === 0x7f) continue
    stripped += bounded[i]
  }
  const clean = stripped
    .replace(XML_TAG_RE, "")
    .replace(/[<>]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, maxChars)
    .trim()
  return clean || null
}

function isTimeoutError(error: unknown, timeoutSignal: AbortSignal): boolean {
  if (timeoutSignal.aborted) return true
  return typeof error === "object" && error !== null && (error as { name?: unknown }).name === "TimeoutError"
}

function parseContentLength(headerValue: string | null): number | null {
  if (!headerValue) return null
  const trimmed = headerValue.trim()
  if (!/^\d+$/.test(trimmed)) return null
  const parsed = Number(trimmed)
  return Number.isSafeInteger(parsed) && parsed >= 0 ? parsed : null
}

async function readBoundedTextWithLimit(
  response: Response,
  maxBytes: number,
  signal?: AbortSignal
): Promise<{ text: string; exceeded: boolean }> {
  if (!response.body) return { text: "", exceeded: false }
  const reader = response.body.getReader()
  const chunks: Uint8Array[] = []
  let total = 0
  let completed = false
  let exceeded = false
  let aborted = false
  let cancelPromise: Promise<void> | null = null

  const onAbort = () => {
    aborted = true
    cancelPromise ??= reader.cancel(signal?.reason).catch(() => {})
  }
  if (signal) {
    if (signal.aborted) {
      onAbort()
    } else {
      signal.addEventListener("abort", onAbort, { once: true })
    }
  }

  try {
    if (aborted) {
      throw signal?.reason ?? new DOMException("The operation was aborted due to timeout", "TimeoutError")
    }
    while (true) {
      const { value, done } = await reader.read()
      if (aborted) {
        throw signal?.reason ?? new DOMException("The operation was aborted due to timeout", "TimeoutError")
      }
      if (done) {
        completed = true
        break
      }
      const remaining = maxBytes - total
      if (value.byteLength > remaining) {
        exceeded = true
        break
      }
      chunks.push(value)
      total += value.byteLength
    }
  } finally {
    signal?.removeEventListener("abort", onAbort)
    if (!completed) {
      cancelPromise ??= reader.cancel().catch(() => {})
      await cancelPromise
    }
    reader.releaseLock()
  }

  if (exceeded || total === 0) return { text: "", exceeded }
  return { text: Buffer.concat(chunks, total).toString("utf8"), exceeded: false }
}

function buildLockedVietQrBusinessUrl(normalizedTaxCode: string): string | null {
  const encodedTaxCode = encodeURIComponent(normalizedTaxCode)
  const candidate = `${VIETQR_BUSINESS_API_BASE_URL}/${encodedTaxCode}`
  try {
    const parsed = new URL(candidate)
    if (parsed.protocol !== "https:") return null
    if (parsed.origin !== VIETQR_BUSINESS_API_ORIGIN) return null
    if (parsed.username || parsed.password || parsed.search || parsed.hash || parsed.port) return null
    if (parsed.pathname !== `/v2/business/${encodedTaxCode}`) return null
    return parsed.toString()
  } catch {
    return null
  }
}

/**
 * Layer 1 Organization Verification: looks up official Vietnamese business
 * registration metadata for a 10-digit or 13-digit tax code (MST) via the
 * SSRF-locked VietQR Business API (`https://api.vietqr.io/v2/business/<mst>`).
 *
 * Security & resilience invariants:
 * - Strictly validates MST format BEFORE any outbound request.
 * - Hard-locks destination to `https://api.vietqr.io/v2/business/<encoded-mst>`
 *   with `redirect: "error"`, 6s timeout, and <= 64 KiB bounded response reads.
 * - Validates upstream JSON via strict Zod schemas and verifies returned MST matches.
 * - Fail-open: never throws unhandled exceptions and never logs raw payloads.
 */
export async function lookupVietnameseTaxCode(
  rawTaxCode: string | null | undefined,
  options: TaxLookupOptions = {}
): Promise<TaxLookupResult> {
  const mst = normalizeVietnameseTaxCode(rawTaxCode)
  if (!mst) {
    return { status: "invalid_tax_code" }
  }

  const targetUrl = buildLockedVietQrBusinessUrl(mst)
  if (!targetUrl) {
    return { status: "invalid_tax_code" }
  }

  const fetchFn = options.fetchImpl ?? fetch
  const timeoutMs =
    typeof options.timeoutMs === "number" && Number.isFinite(options.timeoutMs) && options.timeoutMs > 0
      ? options.timeoutMs
      : VIETQR_TAX_LOOKUP_TIMEOUT_MS

  const timeoutSignal = AbortSignal.timeout(timeoutMs)
  const signal = options.signal ? AbortSignal.any([options.signal, timeoutSignal]) : timeoutSignal

  try {
    const res = await fetchFn(targetUrl, {
      method: "GET",
      headers: {
        Accept: "application/json",
      },
      redirect: "error",
      signal,
    })

    if (res.status === 429) {
      await res.body?.cancel().catch(() => {})
      return { status: "rate_limited" }
    }
    if (res.status === 404) {
      await res.body?.cancel().catch(() => {})
      return { status: "not_found" }
    }
    if (res.status === 408 || res.status === 504) {
      await res.body?.cancel().catch(() => {})
      return { status: "timeout" }
    }
    if (!res.ok) {
      await res.body?.cancel().catch(() => {})
      return { status: "unavailable" }
    }

    const declaredLength = parseContentLength(res.headers.get("content-length"))
    if (declaredLength !== null && declaredLength > VIETQR_TAX_LOOKUP_MAX_RESPONSE_BYTES) {
      await res.body?.cancel().catch(() => {})
      return { status: "unavailable" }
    }

    const { text, exceeded } = await readBoundedTextWithLimit(res, VIETQR_TAX_LOOKUP_MAX_RESPONSE_BYTES, signal)
    if (exceeded || !text) {
      return { status: "unavailable" }
    }

    let rawJson: unknown
    try {
      rawJson = JSON.parse(text)
    } catch {
      return { status: "unavailable" }
    }

    const envelopeParsed = UpstreamVietQrBusinessResponseSchema.safeParse(rawJson)
    if (!envelopeParsed.success) {
      return { status: "unavailable" }
    }

    const { code, data } = envelopeParsed.data
    if (code === "52") {
      return { status: "not_found" }
    }
    if (code === "51") {
      return { status: "invalid_tax_code" }
    }
    if (code === "429") {
      return { status: "rate_limited" }
    }
    if (code !== "00") {
      return { status: "unavailable" }
    }

    if (data === null || data === undefined) {
      return { status: "not_found" }
    }

    const dataParsed = UpstreamVietQrBusinessDataSchema.safeParse(data)
    if (!dataParsed.success) {
      return { status: "unavailable" }
    }

    const returnedMst = normalizeVietnameseTaxCode(dataParsed.data.id)
    if (!returnedMst || returnedMst !== mst) {
      return { status: "unavailable" }
    }

    const officialName = sanitizeBusinessText(dataParsed.data.name, 300)
    if (!officialName) {
      return { status: "unavailable" }
    }

    const candidateSnapshot: TaxLookupSnapshot = {
      taxCode: mst,
      officialName,
      internationalName: sanitizeBusinessText(dataParsed.data.internationalName, 300),
      shortName: sanitizeBusinessText(dataParsed.data.shortName, 160),
      address: sanitizeBusinessText(dataParsed.data.address, 500),
      taxStatus: sanitizeBusinessText(dataParsed.data.status, 200),
      provider: "vietqr_business",
      fetchedAtIso: (options.now?.() ?? new Date()).toISOString(),
      ...(options.declaredOrgName?.trim()
        ? { legalNameComparison: compareOrgLegalName(options.declaredOrgName, officialName) }
        : {}),
      ...(options.bankAccountHolderName?.trim()
        ? { bankAccountHolderComparison: compareOrgLegalName(options.bankAccountHolderName, officialName) }
        : {}),
    }

    const validatedSnapshot = TaxLookupSnapshotSchema.safeParse(candidateSnapshot)
    if (!validatedSnapshot.success) {
      return { status: "unavailable" }
    }

    return { status: "found", snapshot: validatedSnapshot.data }
  } catch (error) {
    if (isTimeoutError(error, timeoutSignal)) {
      return { status: "timeout" }
    }
    return { status: "unavailable" }
  }
}
