import { createHmac, timingSafeEqual } from "node:crypto"

/**
 * Tingee HMAC-SHA512 request signing and webhook signature verification
 * (docs/research/tingee.md §§6.1, 6.4).
 *
 * Outbound requests sign `${timestamp}:${bodyString}` with HMAC-SHA512 hex
 * lowercase (`x-client-id`, `x-request-timestamp`, `x-signature`).
 *
 * Inbound webhooks verify `${timestamp}:${rawBody}` in constant time first,
 * falling back once to `${timestamp}:${JSON.stringify(JSON.parse(rawBody))}`
 * when an intermediate proxy reformats JSON whitespace (matching Tingee's
 * official Node.js SDK behavior).
 */

/** Asia/Ho_Chi_Minh is UTC+7 all year (no daylight saving). */
export const VN_UTC_OFFSET_MS = 7 * 60 * 60 * 1000
export const DEFAULT_TINGEE_REPLAY_TOLERANCE_MS = 10 * 60 * 1000

const TINGEE_TS_17_RE = /^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})(\d{3})$/
const TINGEE_TS_14_RE = /^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})$/
const EPOCH_MS_RE = /^\d{13}$/
const EPOCH_SEC_RE = /^\d{10}$/
const ISO_WITH_TZ_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?(?:Z|[+-]\d{2}:\d{2})$/
const SHA512_HEX_RE = /^[0-9a-fA-F]{128}$/

const MIN_VALID_EPOCH_MS = Date.parse("2000-01-01T00:00:00Z")
const MAX_VALID_EPOCH_MS = Date.parse("2100-01-01T00:00:00Z")

function pad2(n: number): string {
  return String(n).padStart(2, "0")
}

function pad3(n: number): string {
  return String(n).padStart(3, "0")
}

/** Formats an instant as `yyyyMMddHHmmssSSS` (17 digits) in UTC+7. */
export function formatTingeeTimestamp(date: Date = new Date()): string {
  const vn = new Date(date.getTime() + VN_UTC_OFFSET_MS)
  const yyyy = String(vn.getUTCFullYear()).padStart(4, "0")
  const mm = pad2(vn.getUTCMonth() + 1)
  const dd = pad2(vn.getUTCDate())
  const hh = pad2(vn.getUTCHours())
  const mi = pad2(vn.getUTCMinutes())
  const ss = pad2(vn.getUTCSeconds())
  const sss = pad3(vn.getUTCMilliseconds())
  return `${yyyy}${mm}${dd}${hh}${mi}${ss}${sss}`
}

/** Formats an instant as `yyyyMMddHHmmss` (14 digits) in UTC+7 for get-paging filters. */
export function formatTingeeDateTimeUtc7(date: Date): string {
  return formatTingeeTimestamp(date).slice(0, 14)
}

function parseUtc7Digits(
  year: string,
  month: string,
  day: string,
  hour: string,
  minute: string,
  second: string,
  ms: string
): Date | null {
  const y = Number(year)
  const mo = Number(month)
  const d = Number(day)
  const h = Number(hour)
  const mi = Number(minute)
  const s = Number(second)
  const milli = Number(ms)
  if (mo < 1 || mo > 12 || d < 1 || d > 31 || h > 23 || mi > 59 || s > 59) {
    return null
  }
  const vnEpochMs = Date.UTC(y, mo - 1, d, h, mi, s, milli)
  const check = new Date(vnEpochMs)
  if (
    check.getUTCFullYear() !== y ||
    check.getUTCMonth() + 1 !== mo ||
    check.getUTCDate() !== d ||
    check.getUTCHours() !== h ||
    check.getUTCMinutes() !== mi ||
    check.getUTCSeconds() !== s ||
    check.getUTCMilliseconds() !== milli
  ) {
    return null
  }
  const utcMs = vnEpochMs - VN_UTC_OFFSET_MS
  if (utcMs < MIN_VALID_EPOCH_MS || utcMs > MAX_VALID_EPOCH_MS) return null
  return new Date(utcMs)
}

/**
 * Parses `x-request-timestamp` in Tingee's 17-digit `yyyyMMddHHmmssSSS` (UTC+7),
 * 14-digit `yyyyMMddHHmmss` (UTC+7), ISO-8601 with explicit offset, or Unix
 * epoch seconds/milliseconds. Returns null on malformed or out-of-calendar dates.
 */
export function parseTingeeTimestamp(raw: string | null | undefined): Date | null {
  if (!raw) return null
  const trimmed = raw.trim()
  if (trimmed === "") return null

  const m17 = TINGEE_TS_17_RE.exec(trimmed)
  if (m17) {
    return parseUtc7Digits(m17[1], m17[2], m17[3], m17[4], m17[5], m17[6], m17[7])
  }

  const m14 = TINGEE_TS_14_RE.exec(trimmed)
  if (m14) {
    return parseUtc7Digits(m14[1], m14[2], m14[3], m14[4], m14[5], m14[6], "000")
  }

  if (EPOCH_MS_RE.test(trimmed)) {
    const ms = Number(trimmed)
    return ms >= MIN_VALID_EPOCH_MS && ms <= MAX_VALID_EPOCH_MS ? new Date(ms) : null
  }

  if (EPOCH_SEC_RE.test(trimmed)) {
    const ms = Number(trimmed) * 1000
    return ms >= MIN_VALID_EPOCH_MS && ms <= MAX_VALID_EPOCH_MS ? new Date(ms) : null
  }

  if (ISO_WITH_TZ_RE.test(trimmed)) {
    const ms = Date.parse(trimmed)
    return Number.isFinite(ms) && ms >= MIN_VALID_EPOCH_MS && ms <= MAX_VALID_EPOCH_MS ? new Date(ms) : null
  }

  return null
}

/** Computes lowercase hex `HMAC-SHA512(secretToken, "${timestamp}:${bodyString}")`. */
export function computeTingeeSignature(secretToken: string, timestamp: string, bodyString: string): string {
  return createHmac("sha512", secretToken).update(`${timestamp}:${bodyString}`, "utf8").digest("hex")
}

function computeSignatureDigest(secretToken: string, timestamp: string, bodyString: string): Buffer {
  return createHmac("sha512", secretToken).update(`${timestamp}:${bodyString}`, "utf8").digest()
}

/**
 * Constant-time string comparison via keyed HMAC-SHA256 digests so neither
 * character prefix nor length variation leaks timing information.
 */
export function constantTimeStringEqual(actual: string, expected: string, hmacKey: string): boolean {
  const actualBuf = Buffer.from(actual, "utf8")
  const expectedBuf = Buffer.from(expected, "utf8")
  const actualMac = createHmac("sha256", hmacKey).update(actualBuf).digest()
  const expectedMac = createHmac("sha256", hmacKey).update(expectedBuf).digest()
  const macEqual = timingSafeEqual(actualMac, expectedMac)
  return macEqual && actualBuf.byteLength === expectedBuf.byteLength
}

export interface SignTingeeRequestInput {
  secretToken: string
  clientId: string
  body: unknown
  timestamp?: string
  now?: () => Date
}

export interface SignedTingeeRequest {
  bodyString: string
  timestamp: string
  signature: string
  headers: {
    "content-type": "application/json"
    "x-client-id": string
    "x-request-timestamp": string
    "x-signature": string
  }
}

export function signTingeeRequest(input: SignTingeeRequestInput): SignedTingeeRequest {
  const bodyString = typeof input.body === "string" ? input.body : JSON.stringify(input.body ?? {})
  const timestamp = input.timestamp ?? formatTingeeTimestamp(input.now ? input.now() : new Date())
  const signature = computeTingeeSignature(input.secretToken, timestamp, bodyString)
  return {
    bodyString,
    timestamp,
    signature,
    headers: {
      "content-type": "application/json",
      "x-client-id": input.clientId,
      "x-request-timestamp": timestamp,
      "x-signature": signature,
    },
  }
}

export type WebhookSignatureFailureReason =
  | "missing_secret"
  | "client_id_mismatch"
  | "payload_client_id_mismatch"
  | "invalid_timestamp"
  | "timestamp_out_of_range"
  | "invalid_signature_format"
  | "signature_mismatch"

export interface VerifyTingeeWebhookInput {
  rawBody: string
  signatureHeader: string | null | undefined
  timestampHeader: string | null | undefined
  clientIdHeader?: string | null | undefined
  payloadClientId?: unknown
  expectedClientId?: string | null | undefined
  webhookSecret: string
  now?: () => Date
  toleranceMs?: number
}

export interface VerifyTingeeWebhookResult {
  valid: boolean
  reason?: WebhookSignatureFailureReason
  matchedCanonicalFallback?: boolean
}

export function verifyTingeeWebhookSignature(input: VerifyTingeeWebhookInput): VerifyTingeeWebhookResult {
  const secret = input.webhookSecret
  if (!secret || secret.trim() === "") {
    return { valid: false, reason: "missing_secret" }
  }

  const expectedClientId = (input.expectedClientId ?? "").trim()
  if (expectedClientId !== "") {
    const headerClientId = (input.clientIdHeader ?? "").trim()
    if (headerClientId === "" || !constantTimeStringEqual(headerClientId, expectedClientId, secret)) {
      return { valid: false, reason: "client_id_mismatch" }
    }
    if (input.payloadClientId !== undefined && input.payloadClientId !== null) {
      if (
        typeof input.payloadClientId !== "string" ||
        !constantTimeStringEqual(input.payloadClientId.trim(), expectedClientId, secret)
      ) {
        return { valid: false, reason: "payload_client_id_mismatch" }
      }
    }
  }

  const trimmedTimestamp = (input.timestampHeader ?? "").trim()
  const parsedTimestamp = parseTingeeTimestamp(trimmedTimestamp)
  if (!parsedTimestamp) {
    return { valid: false, reason: "invalid_timestamp" }
  }

  const toleranceMs = input.toleranceMs ?? DEFAULT_TINGEE_REPLAY_TOLERANCE_MS
  const currentNow = input.now ? input.now() : new Date()
  const skewMs = Math.abs(parsedTimestamp.getTime() - currentNow.getTime())
  if (!Number.isFinite(skewMs) || skewMs > toleranceMs) {
    return { valid: false, reason: "timestamp_out_of_range" }
  }

  const trimmedSig = (input.signatureHeader ?? "").trim()
  if (!SHA512_HEX_RE.test(trimmedSig)) {
    return { valid: false, reason: "invalid_signature_format" }
  }
  const actualDigest = Buffer.from(trimmedSig, "hex")
  if (actualDigest.byteLength !== 64) {
    return { valid: false, reason: "invalid_signature_format" }
  }

  const rawDigest = computeSignatureDigest(secret, trimmedTimestamp, input.rawBody)
  if (timingSafeEqual(actualDigest, rawDigest)) {
    return { valid: true, matchedCanonicalFallback: false }
  }

  // Canonical re-serialized JSON fallback matching Tingee's official SDK when
  // gateways alter whitespace between fields.
  try {
    const parsed: unknown = JSON.parse(input.rawBody)
    if (typeof parsed === "object" && parsed !== null && !Array.isArray(parsed)) {
      const canonical = JSON.stringify(parsed)
      if (canonical !== input.rawBody) {
        const canonicalDigest = computeSignatureDigest(secret, trimmedTimestamp, canonical)
        if (timingSafeEqual(actualDigest, canonicalDigest)) {
          return { valid: true, matchedCanonicalFallback: true }
        }
      }
    }
  } catch {
    // Non-JSON rawBody cannot match canonical JSON fallback.
  }

  return { valid: false, reason: "signature_mismatch" }
}

export const INVALID_SIG_AUDIT_WINDOW_MS = 60_000
export const MAX_INVALID_SIG_AUDITS_PER_IP = 5
export const MAX_INVALID_SIG_AUDITS_GLOBAL = 20
const MAX_INVALID_SIG_TRACKED_IPS = 256

let globalInvalidSigTimestamps: number[] = []
const perIpInvalidSigTimestamps = new Map<string, number[]>()

/**
 * Bounded sliding-window limiter for recording `signature_valid = false` audit
 * rows in `give.inbound_events`. Prevents unauthenticated floods from writing
 * unbounded database rows while preserving Section 8 test 12 audit visibility.
 */
export function consumeInvalidSignatureAuditQuota(clientKey: string, nowMs: number = Date.now()): boolean {
  const cutoff = nowMs - INVALID_SIG_AUDIT_WINDOW_MS
  globalInvalidSigTimestamps = globalInvalidSigTimestamps.filter((ts) => ts > cutoff)
  if (globalInvalidSigTimestamps.length >= MAX_INVALID_SIG_AUDITS_GLOBAL) {
    return false
  }

  const normalizedKey = clientKey.trim() || "unknown"
  const existing = (perIpInvalidSigTimestamps.get(normalizedKey) ?? []).filter((ts) => ts > cutoff)
  if (existing.length >= MAX_INVALID_SIG_AUDITS_PER_IP) {
    perIpInvalidSigTimestamps.set(normalizedKey, existing)
    return false
  }

  if (!perIpInvalidSigTimestamps.has(normalizedKey) && perIpInvalidSigTimestamps.size >= MAX_INVALID_SIG_TRACKED_IPS) {
    for (const [ip, list] of perIpInvalidSigTimestamps) {
      const active = list.filter((ts) => ts > cutoff)
      if (active.length === 0) {
        perIpInvalidSigTimestamps.delete(ip)
      } else {
        perIpInvalidSigTimestamps.set(ip, active)
      }
    }
    if (perIpInvalidSigTimestamps.size >= MAX_INVALID_SIG_TRACKED_IPS) {
      const oldestKey = perIpInvalidSigTimestamps.keys().next().value
      if (typeof oldestKey === "string") {
        perIpInvalidSigTimestamps.delete(oldestKey)
      }
    }
  }

  existing.push(nowMs)
  perIpInvalidSigTimestamps.set(normalizedKey, existing)
  globalInvalidSigTimestamps.push(nowMs)
  return true
}

export function resetInvalidSignatureAuditQuota(): void {
  globalInvalidSigTimestamps = []
  perIpInvalidSigTimestamps.clear()
}
