import "server-only"

import { createPrivateKey, randomUUID, sign, type KeyObject } from "node:crypto"

export const DEFAULT_DOSCLAW_API_BASE_URL = "https://api.dos.ai"
export const DOSCLAW_DEFAULT_TIMEOUT_MS = 15_000
export const DOSCLAW_BUFFERED_TURN_TIMEOUT_MS = 60_000
export const DOSCLAW_STREAM_TIMEOUT_MS = 90_000
export const DOSCLAW_MAX_SSE_BYTES = 512 * 1024
export const DOSCLAW_MAX_STREAM_SSE_BYTES = 1_048_576
export const DOSCLAW_MAX_EVENTS_BYTES = 1_048_576
export const DOSCLAW_MAX_HISTORY_MESSAGES = 100
export const DOSCLAW_MAX_MESSAGE_BYTES = 32 * 1024
export const DOSCLAW_TOKEN_REFRESH_SKEW_MS = 30_000
export const DOSCLAW_ASSERTION_LIFETIME_SECONDS = 300
export const DOSCLAW_MAX_TOKEN_TTL_SECONDS = 3_600
export const DOSCLAW_MAX_TOKEN_CACHE_ENTRIES = 128
export const DOSCLAW_MIN_SESSION_SECRET_LENGTH = 32
export const DOSCLAW_JWT_CLIENT_ASSERTION_TYPE = "urn:ietf:params:oauth:client-assertion-type:jwt-bearer"

const ES256_RAW_SIGNATURE_BYTES = 64
const MAX_ERROR_BODY_BYTES = 32 * 1024
const P256_CURVES = new Set(["prime256v1", "secp256r1", "P-256"])
const ALLOWED_DOSCLAW_HOST_RE = /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+dos\.ai$/i
const PEM_STRUCTURAL_RE = /^-----BEGIN (?:EC )?PRIVATE KEY-----[\s\S]+-----END (?:EC )?PRIVATE KEY-----$/
const IDEMPOTENCY_KEY_RE = /^[A-Za-z0-9._:-]{1,128}$/
const SESSION_ID_RE = /^ses_[A-Za-z0-9._:-]+$/

export interface DosClawReadinessReport {
  mode: "dosclaw" | "deterministic_fallback"
  ready: boolean
  sessionSecretReady: boolean
  missing: string[]
  invalid: string[]
  zeroAiGatewaySpend: true
}

export interface DosClawConfig {
  baseUrl: string
  appId: string
  keyId: string
  privateKey: KeyObject
  grantId: string
  agentId: string
  subOrg?: string
}

export interface DosClawClientAssertionParams {
  appId: string
  keyId: string
  audience: string
  privateKey: KeyObject | string
  nowMs?: number
  jti?: string
}

export interface DosClawTokenOptions {
  member?: string
  fetchImpl?: typeof fetch
  timeoutMs?: number
  now?: () => number
  randomUUID?: () => string
  bypassCache?: boolean
}

export type DosClawTokenResult =
  | { status: "ok"; accessToken: string; expiresAtMs: number; fromCache: boolean }
  | { status: "timeout" }
  | { status: "error"; httpStatus?: number; errorCode?: string }

export interface DosClawSessionCreateOptions {
  member?: string
  fetchImpl?: typeof fetch
  timeoutMs?: number
  now?: () => number
  randomUUID?: () => string
}

export type DosClawSessionCreateResult =
  | { status: "ok"; sessionId: string }
  | { status: "agent_starting"; retryAfterSeconds?: number; code?: string }
  | { status: "agent_unavailable"; retryAfterSeconds?: number; code?: string }
  | { status: "timeout"; code?: string }
  | { status: "error"; httpStatus?: number; retryAfterSeconds?: number; code?: string }

export type DosClawStreamEvent =
  | { type: "session.status_running"; runId: string }
  | { type: "agent.message_delta"; text: string }
  | { type: "agent.message_snapshot"; text: string }
  | { type: "agent.message"; text: string }
  | { type: "session.status_idle"; runId?: string; stopReason?: string }
  | { type: "session.error"; errorType: string }

export interface DosClawStreamTurnOptions {
  sessionId: string
  text: string
  idempotencyKey?: string
  member?: string
  timeoutMs?: number
  maxSseBytes?: number
  signal?: AbortSignal
  fetchImpl?: typeof fetch
  now?: () => number
  randomUUID?: () => string
  onEvent?: (event: DosClawStreamEvent) => void | Promise<void>
}

export type DosClawStreamTurnResult =
  | { status: "ok"; text?: string; runId?: string; stopReason?: string }
  | { status: "aborted"; runId?: string }
  | { status: "agent_starting"; retryAfterSeconds?: number; code?: string }
  | { status: "agent_unavailable"; retryAfterSeconds?: number; code?: string }
  | { status: "timeout"; runId?: string; code?: string }
  | { status: "error"; httpStatus?: number; retryAfterSeconds?: number; runId?: string; code?: string }

export interface DosClawHistoryMessage {
  id: string
  role: "user" | "assistant"
  text: string
  createdAt?: string
}

export interface DosClawEventsOptions {
  sessionId: string
  member?: string
  timeoutMs?: number
  fetchImpl?: typeof fetch
  now?: () => number
  randomUUID?: () => string
}

export type DosClawEventsResult =
  | { status: "ok"; messages: DosClawHistoryMessage[] }
  | { status: "agent_starting"; retryAfterSeconds?: number; code?: string }
  | { status: "agent_unavailable"; retryAfterSeconds?: number; code?: string }
  | { status: "timeout"; code?: string }
  | { status: "error"; httpStatus?: number; retryAfterSeconds?: number; code?: string }

export interface DosClawInterruptOptions {
  sessionId: string
  runId: string
  member?: string
  timeoutMs?: number
  fetchImpl?: typeof fetch
  now?: () => number
  randomUUID?: () => string
}

export type DosClawInterruptResult =
  | { status: "ok" }
  | { status: "agent_starting"; retryAfterSeconds?: number; code?: string }
  | { status: "agent_unavailable"; retryAfterSeconds?: number; code?: string }
  | { status: "timeout"; code?: string }
  | { status: "error"; httpStatus?: number; retryAfterSeconds?: number; code?: string }

export interface DosClawTurnOptions {
  fetchImpl?: typeof fetch
  timeoutMs?: number
  maxSseBytes?: number
  idempotencyKey?: string
  now?: () => number
  randomUUID?: () => string
}

export type DosClawTurnResult =
  | { status: "ok"; text: string; sessionId: string; runId?: string }
  | { status: "agent_starting"; retryAfterSeconds?: number; sessionId?: string }
  | { status: "agent_unavailable"; retryAfterSeconds?: number; sessionId?: string }
  | { status: "timeout"; sessionId?: string; runId?: string; errorCode?: string }
  | {
      status: "error"
      httpStatus?: number
      errorCode?: string
      retryAfterSeconds?: number
      sessionId?: string
      runId?: string
    }

interface CachedToken {
  accessToken: string
  expiresAtMs: number
}

const tokenCache = new Map<string, CachedToken>()
const inFlightTokenExchanges = new Map<string, Promise<DosClawTokenResult>>()

function hasAsciiControlChars(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i)
    if (code <= 0x1f || code === 0x7f) return true
  }
  return false
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

function isTimeoutError(error: unknown): boolean {
  if (!error || typeof error !== "object") return false
  const err = error as { name?: unknown; message?: unknown }
  if (err.name === "TimeoutError" || err.name === "AbortError") return true
  return typeof err.message === "string" && /timed?\s*out|aborted/i.test(err.message)
}

function normalizePem(rawPem: string): string {
  const trimmed = rawPem.trim()
  if (trimmed.includes("\\n") && !trimmed.includes("\n")) {
    return trimmed.replaceAll("\\n", "\n").trim()
  }
  return trimmed
}

function isValidP256PrivateKey(key: KeyObject): boolean {
  if (key.type !== "private" || key.asymmetricKeyType !== "ec") return false
  const namedCurve = key.asymmetricKeyDetails?.namedCurve
  return namedCurve !== undefined && P256_CURVES.has(namedCurve)
}

function parseP256PrivateKey(raw: KeyObject | string): KeyObject | null {
  if (typeof raw !== "string") {
    return isValidP256PrivateKey(raw) ? raw : null
  }
  const normalized = normalizePem(raw)
  if (!normalized) return null
  try {
    const key = createPrivateKey(normalized)
    return isValidP256PrivateKey(key) ? key : null
  } catch {
    return null
  }
}

/**
 * Validates and encodes a single URL path segment (e.g. `agentId`, `sessionId`),
 * rejecting traversal, slashes, query/fragment delimiters, and ASCII control chars.
 */
export function encodeDosClawPathSegment(value: string): string | null {
  const clean = value.trim()
  if (!clean) return null
  if (
    clean.includes("/") ||
    clean.includes("\\") ||
    clean.includes("?") ||
    clean.includes("#") ||
    clean.includes("..") ||
    clean === "." ||
    hasAsciiControlChars(clean)
  ) {
    return null
  }
  return encodeURIComponent(clean)
}

/**
 * Strictly validates the DOS Claw API base URL to prevent SSRF:
 * - Must use `https:`
 * - Hostname must strictly match `*.dos.ai` (e.g. `api.dos.ai`, `beta-api.dos.ai`),
 *   which rejects IP literals, loopback, RFC 1918 private ranges, CGNAT, link-local,
 *   bare hostnames, and lookalike domains
 * - Must have no embedded username/password, query string, fragment, or non-443 port
 * - Must have no path traversal segments
 */
export function resolveDosClawBaseUrl(rawOverride?: string): string | null {
  const raw = rawOverride === undefined ? DEFAULT_DOSCLAW_API_BASE_URL : rawOverride.trim()
  if (!raw || hasAsciiControlChars(raw)) return null
  if (raw.includes("\\") || raw.includes("..") || /%2e%2e/i.test(raw)) return null

  let parsed: URL
  try {
    parsed = new URL(raw)
  } catch {
    return null
  }

  if (parsed.protocol !== "https:") return null
  if (parsed.username || parsed.password) return null
  if (parsed.search || parsed.hash) return null
  if (parsed.port && parsed.port !== "443") return null

  const hostname = parsed.hostname.toLowerCase()
  if (!ALLOWED_DOSCLAW_HOST_RE.test(hostname)) return null

  const normalizedPath = parsed.pathname.replace(/\/+$/, "")
  return `${parsed.origin}${normalizedPath}`
}

/**
 * Parses and validates DOS Claw App Chat configuration from environment variables.
 * Fails closed: returns `null` cleanly if unset, incomplete, or invalid without
 * throwing or logging secrets.
 */
export function parseDosClawConfig(
  env: Readonly<Record<string, string | undefined>> = process.env
): DosClawConfig | null {
  const rawBaseUrl = env.DOSCLAW_API_BASE_URL?.trim()
  const baseUrl = resolveDosClawBaseUrl(rawBaseUrl ? rawBaseUrl : DEFAULT_DOSCLAW_API_BASE_URL)
  if (!baseUrl) return null

  const appId = env.DOSCLAW_APP_ID?.trim() ?? ""
  const keyId = env.DOSCLAW_KEY_ID?.trim() ?? ""
  const privateKeyPem = env.DOSCLAW_PRIVATE_KEY_PEM?.trim() ?? ""
  const grantId = env.DOSCLAW_GRANT_ID?.trim() ?? ""
  const agentId = env.DOSCLAW_AGENT_ID?.trim() ?? ""
  const subOrgRaw = env.DOSCLAW_SUB_ORG?.trim()

  if (!appId || !keyId || !privateKeyPem || !grantId || !agentId) {
    return null
  }
  if (
    hasAsciiControlChars(appId) ||
    hasAsciiControlChars(keyId) ||
    hasAsciiControlChars(grantId) ||
    (subOrgRaw !== undefined && subOrgRaw !== "" && hasAsciiControlChars(subOrgRaw))
  ) {
    return null
  }

  if (!encodeDosClawPathSegment(agentId)) return null

  const privateKey = parseP256PrivateKey(privateKeyPem)
  if (!privateKey) return null

  return {
    baseUrl,
    appId,
    keyId,
    privateKey,
    grantId,
    agentId,
    ...(subOrgRaw ? { subOrg: subOrgRaw } : {}),
  }
}

/**
 * Zero-secret Production cutover readiness diagnostic for DOS Claw (`DOS/DOS.AI#7053`).
 * Inspects all 6 `DOSCLAW_*` environment variables and `GIVE_ASSISTANT_SESSION_SECRET`
 * without ever returning, logging, or echoing any raw environment variable value,
 * private key material, or secret substring.
 */
export function diagnoseDosClawReadiness(
  env: Readonly<Record<string, string | undefined>> = process.env
): DosClawReadinessReport {
  const missing: string[] = []
  const invalid: string[] = []

  const rawBaseUrl = env.DOSCLAW_API_BASE_URL?.trim() ?? ""
  if (!rawBaseUrl) {
    missing.push("DOSCLAW_API_BASE_URL")
  } else if (!resolveDosClawBaseUrl(rawBaseUrl)) {
    invalid.push("DOSCLAW_API_BASE_URL")
  }

  const appId = env.DOSCLAW_APP_ID?.trim() ?? ""
  if (!appId) {
    missing.push("DOSCLAW_APP_ID")
  } else if (hasAsciiControlChars(appId)) {
    invalid.push("DOSCLAW_APP_ID")
  }

  const keyId = env.DOSCLAW_KEY_ID?.trim() ?? ""
  if (!keyId) {
    missing.push("DOSCLAW_KEY_ID")
  } else if (hasAsciiControlChars(keyId)) {
    invalid.push("DOSCLAW_KEY_ID")
  }

  const rawPem = env.DOSCLAW_PRIVATE_KEY_PEM?.trim() ?? ""
  if (!rawPem) {
    missing.push("DOSCLAW_PRIVATE_KEY_PEM")
  } else {
    const normalizedPem = normalizePem(rawPem)
    if (!PEM_STRUCTURAL_RE.test(normalizedPem) || !parseP256PrivateKey(normalizedPem)) {
      invalid.push("DOSCLAW_PRIVATE_KEY_PEM")
    }
  }

  const grantId = env.DOSCLAW_GRANT_ID?.trim() ?? ""
  if (!grantId) {
    missing.push("DOSCLAW_GRANT_ID")
  } else if (hasAsciiControlChars(grantId)) {
    invalid.push("DOSCLAW_GRANT_ID")
  }

  const agentId = env.DOSCLAW_AGENT_ID?.trim() ?? ""
  if (!agentId) {
    missing.push("DOSCLAW_AGENT_ID")
  } else if (!encodeDosClawPathSegment(agentId)) {
    invalid.push("DOSCLAW_AGENT_ID")
  }

  const subOrgRaw = env.DOSCLAW_SUB_ORG?.trim()
  if (subOrgRaw !== undefined && subOrgRaw !== "" && hasAsciiControlChars(subOrgRaw)) {
    invalid.push("DOSCLAW_SUB_ORG")
  }

  const sessionSecret = env.GIVE_ASSISTANT_SESSION_SECRET?.trim() ?? ""
  let sessionSecretReady = false
  if (!sessionSecret) {
    missing.push("GIVE_ASSISTANT_SESSION_SECRET")
  } else if (sessionSecret.length < DOSCLAW_MIN_SESSION_SECRET_LENGTH || hasAsciiControlChars(sessionSecret)) {
    invalid.push("GIVE_ASSISTANT_SESSION_SECRET")
  } else {
    sessionSecretReady = true
  }

  const ready = missing.length === 0 && invalid.length === 0

  return {
    mode: ready ? "dosclaw" : "deterministic_fallback",
    ready,
    sessionSecretReady,
    missing,
    invalid,
    zeroAiGatewaySpend: true,
  }
}

/**
 * Builds an RFC 7523 ES256 client assertion JWT signed with an EC P-256 private
 * key using IEEE P1363 64-byte raw signature encoding.
 */
export function buildDosClawClientAssertionJwt(params: DosClawClientAssertionParams): string {
  const appId = params.appId.trim()
  const keyId = params.keyId.trim()
  const audience = params.audience.trim()
  if (!appId || !keyId || !audience) {
    throw new Error("DOS Claw client assertion requires non-empty appId, keyId, and audience")
  }
  if (hasAsciiControlChars(appId) || hasAsciiControlChars(keyId) || hasAsciiControlChars(audience)) {
    throw new Error("DOS Claw client assertion claims must not contain control characters")
  }

  const privateKey = parseP256PrivateKey(params.privateKey)
  if (!privateKey) {
    throw new Error("DOS Claw client assertion requires a valid EC P-256 private key")
  }

  const nowSeconds = Math.floor((params.nowMs ?? Date.now()) / 1000)
  const header = Buffer.from(JSON.stringify({ alg: "ES256", typ: "JWT", kid: keyId }), "utf8").toString("base64url")
  const payload = Buffer.from(
    JSON.stringify({
      iss: appId,
      sub: appId,
      aud: audience,
      iat: nowSeconds,
      exp: nowSeconds + DOSCLAW_ASSERTION_LIFETIME_SECONDS,
      jti: params.jti ?? randomUUID(),
    }),
    "utf8"
  ).toString("base64url")

  const signingInput = `${header}.${payload}`
  const signature = sign("sha256", Buffer.from(signingInput, "utf8"), {
    key: privateKey,
    dsaEncoding: "ieee-p1363",
  })

  if (signature.length !== ES256_RAW_SIGNATURE_BYTES) {
    throw new Error("DOS Claw ES256 signature must be 64 bytes (IEEE P1363)")
  }

  return `${signingInput}.${signature.toString("base64url")}`
}

function normalizeOptionalMember(rawMember?: string): { valid: true; value?: string } | { valid: false } {
  if (rawMember === undefined) return { valid: true }
  const trimmed = rawMember.trim()
  if (!trimmed) return { valid: true }
  if (hasAsciiControlChars(trimmed) || trimmed.length > 256) return { valid: false }
  return { valid: true, value: trimmed }
}

function tokenCacheKey(
  config: Pick<DosClawConfig, "baseUrl" | "appId" | "grantId" | "subOrg">,
  member?: string
): string {
  return JSON.stringify([config.baseUrl, config.appId, config.grantId, config.subOrg ?? null, member ?? null])
}

function storeCachedToken(key: string, entry: CachedToken, nowMs: number): void {
  for (const [k, v] of tokenCache) {
    if (nowMs >= v.expiresAtMs - DOSCLAW_TOKEN_REFRESH_SKEW_MS) {
      tokenCache.delete(k)
    }
  }
  if (tokenCache.has(key)) {
    tokenCache.delete(key)
  } else {
    while (tokenCache.size >= DOSCLAW_MAX_TOKEN_CACHE_ENTRIES) {
      const oldestKey = tokenCache.keys().next().value
      if (oldestKey === undefined) break
      tokenCache.delete(oldestKey)
    }
  }
  tokenCache.set(key, entry)
}

function invalidateCachedToken(
  config: Pick<DosClawConfig, "baseUrl" | "appId" | "grantId" | "subOrg">,
  member?: string
): void {
  tokenCache.delete(tokenCacheKey(config, member))
}

/** Clears the in-memory DOS Claw OAuth access token cache. */
export function clearDosClawTokenCache(): void {
  tokenCache.clear()
  inFlightTokenExchanges.clear()
}

export function parseRetryAfterSeconds(headers: Headers, nowMs: number = Date.now()): number | undefined {
  const raw = headers.get("retry-after")?.trim()
  if (!raw) return undefined
  if (/^\d+(?:\.\d+)?$/.test(raw)) {
    const secs = Number(raw)
    if (Number.isFinite(secs) && secs >= 0) {
      return Math.ceil(secs)
    }
  }
  const parsedDateMs = Date.parse(raw)
  if (Number.isFinite(parsedDateMs)) {
    return Math.max(0, Math.ceil((parsedDateMs - nowMs) / 1000))
  }
  return undefined
}

async function readBoundedText(response: Response, maxBytes: number): Promise<string> {
  if (!response.body) return ""
  const reader = response.body.getReader()
  const chunks: Uint8Array[] = []
  let total = 0
  let completed = false
  try {
    while (true) {
      const { value, done } = await reader.read()
      if (done) {
        completed = true
        break
      }
      const remaining = maxBytes - total
      if (remaining <= 0) break
      if (value.byteLength > remaining) {
        chunks.push(value.subarray(0, remaining))
        total += remaining
        break
      }
      chunks.push(value)
      total += value.byteLength
    }
  } finally {
    if (!completed) {
      await reader.cancel().catch(() => {})
    }
    reader.releaseLock()
  }
  if (total === 0) return ""
  return Buffer.concat(chunks, total).toString("utf8")
}

async function extractGatewayErrorCode(response: Response): Promise<string | undefined> {
  try {
    const text = await readBoundedText(response, MAX_ERROR_BODY_BYTES)
    if (!text) return undefined
    const parsed: unknown = JSON.parse(text)
    if (!isRecord(parsed)) return undefined
    if (isRecord(parsed.error)) {
      if (typeof parsed.error.type === "string" && parsed.error.type.trim()) {
        return parsed.error.type.trim().slice(0, 128)
      }
      if (typeof parsed.error.code === "string" && parsed.error.code.trim()) {
        return parsed.error.code.trim().slice(0, 128)
      }
    }
    if (typeof parsed.error === "string" && parsed.error.trim()) {
      return parsed.error.trim().slice(0, 128)
    }
  } catch {
    // Non-JSON or truncated error body; ignore safely without leaking payloads.
  }
  return undefined
}

/**
 * Exchanges an RFC 7523 ES256 client assertion for a short-lived DOS Claw App
 * Chat access token via `POST <baseUrl>/v1/apps/oauth/token`, caching valid
 * tokens in memory with a 30-second refresh skew.
 */
export async function exchangeDosClawToken(
  config: DosClawConfig,
  options: DosClawTokenOptions = {}
): Promise<DosClawTokenResult> {
  const baseUrl = resolveDosClawBaseUrl(config.baseUrl)
  if (!baseUrl) {
    return { status: "error", errorCode: "invalid_base_url" }
  }

  const memberCheck = normalizeOptionalMember(options.member)
  if (!memberCheck.valid) {
    return { status: "error", errorCode: "invalid_member" }
  }
  const member = memberCheck.value

  const now = options.now ?? Date.now
  const currentMs = now()
  const cacheKey = tokenCacheKey({ ...config, baseUrl }, member)

  if (!options.bypassCache) {
    const cached = tokenCache.get(cacheKey)
    if (cached) {
      if (currentMs < cached.expiresAtMs - DOSCLAW_TOKEN_REFRESH_SKEW_MS) {
        tokenCache.delete(cacheKey)
        tokenCache.set(cacheKey, cached)
        return {
          status: "ok",
          accessToken: cached.accessToken,
          expiresAtMs: cached.expiresAtMs,
          fromCache: true,
        }
      }
      tokenCache.delete(cacheKey)
    }

    const inFlight = inFlightTokenExchanges.get(cacheKey)
    if (inFlight) {
      return inFlight
    }
  }

  const fetchImpl = options.fetchImpl ?? fetch
  const timeoutMs = options.timeoutMs ?? DOSCLAW_DEFAULT_TIMEOUT_MS
  const nextUuid = options.randomUUID ?? randomUUID
  const tokenEndpointUrl = `${baseUrl}/v1/apps/oauth/token`

  const exchangePromise = (async (): Promise<DosClawTokenResult> => {
    try {
      const requestedAtMs = now()
      const assertion = buildDosClawClientAssertionJwt({
        appId: config.appId,
        keyId: config.keyId,
        audience: tokenEndpointUrl,
        privateKey: config.privateKey,
        nowMs: requestedAtMs,
        jti: nextUuid(),
      })

      const form = new URLSearchParams()
      form.set("grant_type", "client_credentials")
      form.set("client_assertion_type", DOSCLAW_JWT_CLIENT_ASSERTION_TYPE)
      form.set("client_assertion", assertion)
      form.set("grant_id", config.grantId)
      if (config.subOrg) {
        form.set("sub_org", config.subOrg)
      }
      if (member) {
        form.set("member", member)
      }

      const response = await fetchImpl(tokenEndpointUrl, {
        method: "POST",
        headers: {
          "Content-Type": "application/x-www-form-urlencoded",
          Accept: "application/json",
        },
        body: form.toString(),
        redirect: "error",
        signal: AbortSignal.timeout(Math.max(1, timeoutMs)),
      })

      if (!response.ok) {
        const errorCode = await extractGatewayErrorCode(response)
        return { status: "error", httpStatus: response.status, errorCode }
      }

      const bodyText = await readBoundedText(response, MAX_ERROR_BODY_BYTES)
      let payload: unknown
      try {
        payload = JSON.parse(bodyText)
      } catch {
        return { status: "error", httpStatus: response.status, errorCode: "invalid_token_json" }
      }

      if (!isRecord(payload) || typeof payload.access_token !== "string" || !payload.access_token.trim()) {
        return { status: "error", httpStatus: response.status, errorCode: "missing_access_token" }
      }

      const expiresInRaw = payload.expires_in
      const rawTtlSec =
        typeof expiresInRaw === "number" && Number.isFinite(expiresInRaw) && expiresInRaw > 0 ? expiresInRaw : 300
      const ttlSec = Math.min(rawTtlSec, DOSCLAW_MAX_TOKEN_TTL_SECONDS)
      const expiresAtMs = requestedAtMs + ttlSec * 1000
      const accessToken = payload.access_token.trim()

      storeCachedToken(cacheKey, { accessToken, expiresAtMs }, now())
      return {
        status: "ok",
        accessToken,
        expiresAtMs,
        fromCache: false,
      }
    } catch (error) {
      if (isTimeoutError(error)) {
        return { status: "timeout" }
      }
      return { status: "error", errorCode: "token_exchange_failed" }
    }
  })()

  if (!options.bypassCache) {
    inFlightTokenExchanges.set(cacheKey, exchangePromise)
    void exchangePromise.finally(() => {
      if (inFlightTokenExchanges.get(cacheKey) === exchangePromise) {
        inFlightTokenExchanges.delete(cacheKey)
      }
    })
  }

  return exchangePromise
}

function extractAgentMessageText(payload: Record<string, unknown>): string | null {
  if (Array.isArray(payload.content)) {
    const parts: string[] = []
    for (const block of payload.content) {
      if (isRecord(block) && block.type === "text" && typeof block.text === "string") {
        parts.push(block.text)
      }
    }
    if (parts.length > 0) {
      return parts.join("")
    }
  }
  if (typeof payload.text === "string") {
    return payload.text
  }
  return null
}

function isValidSessionId(candidate: string): boolean {
  const trimmed = candidate.trim()
  if (!SESSION_ID_RE.test(trimmed)) return false
  return encodeDosClawPathSegment(trimmed) !== null
}

function parseSessionId(payload: unknown): string | null {
  if (!isRecord(payload)) return null
  const candidate =
    typeof payload.session_id === "string"
      ? payload.session_id
      : typeof payload.id === "string"
        ? payload.id
        : undefined
  if (!candidate) return null
  const trimmed = candidate.trim()
  if (!isValidSessionId(trimmed)) return null
  return trimmed
}

interface ParsedSseOutcome {
  status: "ok" | "timeout" | "error"
  text?: string
  runId?: string
  errorCode?: string
}

async function readBufferedSseTurn(
  body: ReadableStream<Uint8Array>,
  maxBytes: number,
  signal: AbortSignal
): Promise<ParsedSseOutcome> {
  const reader = body.getReader()
  const decoder = new TextDecoder("utf-8")

  let buffer = ""
  let totalBytes = 0
  let eventName = ""
  let dataLines: string[] = []
  let finalText: string | undefined
  let runId: string | undefined
  let completed = false
  let aborted = false
  let cancelPromise: Promise<void> | null = null

  const onAbort = () => {
    aborted = true
    cancelPromise ??= reader.cancel(signal.reason).catch(() => {})
  }
  if (signal.aborted) {
    onAbort()
  } else {
    signal.addEventListener("abort", onAbort, { once: true })
  }

  const processFrame = (): ParsedSseOutcome | null => {
    const currentEvent = eventName
    const lines = dataLines
    eventName = ""
    dataLines = []

    if (lines.length === 0) return null
    const rawData = lines.join("\n").trim()
    if (!rawData || rawData === "[DONE]") return null

    let parsed: unknown
    try {
      parsed = JSON.parse(rawData)
    } catch {
      return { status: "error", errorCode: "invalid_sse_json", runId }
    }

    if (!isRecord(parsed)) {
      return { status: "error", errorCode: "invalid_sse_payload", runId }
    }

    const bodyType = typeof parsed.type === "string" && parsed.type.trim() ? parsed.type.trim() : undefined
    if (bodyType && currentEvent && bodyType !== currentEvent) {
      return { status: "error", errorCode: "sse_event_mismatch", runId }
    }
    const eventType = bodyType ?? currentEvent
    if (typeof parsed.run_id === "string" && parsed.run_id.trim()) {
      runId = parsed.run_id.trim()
    }

    if (eventType === "agent.message") {
      const extracted = extractAgentMessageText(parsed)
      if (extracted !== null) {
        finalText = extracted
      }
      return null
    }

    if (eventType === "session.error") {
      const nestedError = isRecord(parsed.error) ? parsed.error : undefined
      const errType =
        (nestedError && typeof nestedError.type === "string" && nestedError.type.trim()) ||
        (typeof parsed.error === "string" && parsed.error.trim()) ||
        "agent_error"
      return {
        status: errType === "turn_timeout" ? "timeout" : "error",
        errorCode: errType.slice(0, 128),
        runId,
      }
    }

    return null
  }

  const processLine = (rawLine: string): ParsedSseOutcome | null => {
    const line = rawLine.endsWith("\r") ? rawLine.slice(0, -1) : rawLine
    if (line === "") return processFrame()
    if (line.startsWith(":")) return null
    const colon = line.indexOf(":")
    const field = colon === -1 ? line : line.slice(0, colon)
    let value = colon === -1 ? "" : line.slice(colon + 1)
    if (value.startsWith(" ")) value = value.slice(1)
    if (field === "event") {
      eventName = value.trim()
    } else if (field === "data") {
      dataLines.push(value)
    }
    return null
  }

  try {
    if (aborted) {
      return { status: "timeout", runId }
    }

    while (true) {
      const { value, done } = await reader.read()
      if (aborted) {
        return { status: "timeout", runId }
      }
      if (done) break

      totalBytes += value.byteLength
      if (totalBytes > maxBytes) {
        return { status: "error", errorCode: "stream_too_large", runId }
      }

      buffer += decoder.decode(value, { stream: true })
      let newlineIdx = buffer.indexOf("\n")
      while (newlineIdx !== -1) {
        const line = buffer.slice(0, newlineIdx)
        buffer = buffer.slice(newlineIdx + 1)
        const outcome = processLine(line)
        if (outcome) return outcome
        newlineIdx = buffer.indexOf("\n")
      }
    }

    buffer += decoder.decode()
    if (buffer !== "") {
      for (const line of buffer.split("\n")) {
        const outcome = processLine(line)
        if (outcome) return outcome
      }
    }

    const trailingOutcome = processFrame()
    if (trailingOutcome) return trailingOutcome

    completed = true
    if (finalText !== undefined && finalText.trim() !== "") {
      return { status: "ok", text: finalText, runId }
    }
    return { status: "error", errorCode: "empty_response", runId }
  } catch (error) {
    if (aborted || isTimeoutError(error)) {
      return { status: "timeout", runId }
    }
    return { status: "error", errorCode: "stream_read_error", runId }
  } finally {
    signal.removeEventListener("abort", onAbort)
    if (!completed) {
      cancelPromise ??= reader.cancel().catch(() => {})
      await cancelPromise
    }
    reader.releaseLock()
  }
}

function mapGatewayFailureStatus(
  httpStatus: number,
  errorCode: string | undefined,
  retryAfterSeconds: number | undefined,
  sessionId?: string
): DosClawTurnResult {
  if (httpStatus === 503 && errorCode === "agent_starting") {
    return {
      status: "agent_starting",
      ...(retryAfterSeconds !== undefined ? { retryAfterSeconds } : {}),
      ...(sessionId ? { sessionId } : {}),
    }
  }
  if (httpStatus === 503 && errorCode === "agent_unavailable") {
    return {
      status: "agent_unavailable",
      ...(retryAfterSeconds !== undefined ? { retryAfterSeconds } : {}),
      ...(sessionId ? { sessionId } : {}),
    }
  }
  return {
    status: "error",
    httpStatus,
    ...(errorCode ? { errorCode } : {}),
    ...(retryAfterSeconds !== undefined ? { retryAfterSeconds } : {}),
    ...(sessionId ? { sessionId } : {}),
  }
}

/**
 * Executes a single buffered turn against a DOS Claw Agent over `/v1/apps`:
 * 1. Exchanges/reuses a short-lived ES256-authenticated OAuth token
 * 2. Creates a fresh session (`POST /v1/apps/agents/{agentId}/sessions`)
 * 3. Sends a buffered `user.message` turn (`POST .../messages`, `buffered: true`)
 * 4. Reads bounded SSE frames (<= 512 KiB) and extracts the final authoritative
 *    `agent.message` text without throwing.
 */
export async function invokeDosClawBufferedTurn(
  config: DosClawConfig,
  text: string,
  options: DosClawTurnOptions = {}
): Promise<DosClawTurnResult> {
  const baseUrl = resolveDosClawBaseUrl(config.baseUrl)
  if (!baseUrl) {
    return { status: "error", errorCode: "invalid_base_url" }
  }

  const agentSegment = encodeDosClawPathSegment(config.agentId)
  if (!agentSegment) {
    return { status: "error", errorCode: "invalid_agent_id" }
  }

  const textBytes = Buffer.byteLength(text, "utf8")
  if (textBytes < 1 || textBytes > DOSCLAW_MAX_MESSAGE_BYTES) {
    return { status: "error", errorCode: "invalid_message_length" }
  }

  const nextUuid = options.randomUUID ?? randomUUID
  const idempotencyKey = options.idempotencyKey ?? `give-audit-${nextUuid()}`
  if (!IDEMPOTENCY_KEY_RE.test(idempotencyKey)) {
    return { status: "error", errorCode: "invalid_idempotency_key" }
  }

  const fetchImpl = options.fetchImpl ?? fetch
  const now = options.now ?? Date.now
  const timeoutMs = Math.max(1, options.timeoutMs ?? DOSCLAW_BUFFERED_TURN_TIMEOUT_MS)
  const maxSseBytes = Math.max(1, Math.min(options.maxSseBytes ?? DOSCLAW_MAX_SSE_BYTES, DOSCLAW_MAX_SSE_BYTES))
  const deadlineMs = now() + timeoutMs
  const remainingTimeoutMs = () => deadlineMs - now()

  // 1. Obtain access token
  const tokenTimeout = Math.min(remainingTimeoutMs(), DOSCLAW_DEFAULT_TIMEOUT_MS)
  if (tokenTimeout <= 0) return { status: "timeout" }

  const tokenResult = await exchangeDosClawToken(
    { ...config, baseUrl },
    {
      fetchImpl,
      timeoutMs: tokenTimeout,
      now,
      randomUUID: nextUuid,
    }
  )
  if (tokenResult.status !== "ok") {
    return tokenResult.status === "timeout"
      ? { status: "timeout", errorCode: "token_timeout" }
      : { status: "error", httpStatus: tokenResult.httpStatus, errorCode: tokenResult.errorCode }
  }

  // 2. Create session
  const sessionTimeout = Math.min(remainingTimeoutMs(), DOSCLAW_DEFAULT_TIMEOUT_MS)
  if (sessionTimeout <= 0) return { status: "timeout" }

  let sessionId: string
  try {
    const sessionRes = await fetchImpl(`${baseUrl}/v1/apps/agents/${agentSegment}/sessions`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${tokenResult.accessToken}`,
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify({}),
      redirect: "error",
      signal: AbortSignal.timeout(sessionTimeout),
    })

    if (!sessionRes.ok) {
      if (sessionRes.status === 401) invalidateCachedToken({ ...config, baseUrl })
      const retryAfterSeconds = parseRetryAfterSeconds(sessionRes.headers, now())
      const errorCode = await extractGatewayErrorCode(sessionRes)
      return mapGatewayFailureStatus(sessionRes.status, errorCode, retryAfterSeconds)
    }

    const sessionBodyText = await readBoundedText(sessionRes, MAX_ERROR_BODY_BYTES)
    let sessionPayload: unknown
    try {
      sessionPayload = JSON.parse(sessionBodyText)
    } catch {
      return { status: "error", httpStatus: sessionRes.status, errorCode: "invalid_session_json" }
    }

    const parsedSessionId = parseSessionId(sessionPayload)
    if (!parsedSessionId) {
      return { status: "error", httpStatus: sessionRes.status, errorCode: "invalid_session_id" }
    }
    sessionId = parsedSessionId
  } catch (error) {
    if (isTimeoutError(error)) return { status: "timeout" }
    return { status: "error", errorCode: "session_create_failed" }
  }

  const sessionSegment = encodeDosClawPathSegment(sessionId)
  if (!sessionSegment) {
    return { status: "error", errorCode: "invalid_session_id" }
  }

  // 3. Send buffered message and read SSE turn
  const messageTimeout = remainingTimeoutMs()
  if (messageTimeout <= 0) return { status: "timeout", sessionId }

  const turnSignal = AbortSignal.timeout(messageTimeout)
  try {
    const messageRes = await fetchImpl(
      `${baseUrl}/v1/apps/agents/${agentSegment}/sessions/${sessionSegment}/messages`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${tokenResult.accessToken}`,
          "Content-Type": "application/json",
          Accept: "text/event-stream",
          "Idempotency-Key": idempotencyKey,
        },
        body: JSON.stringify({
          type: "user.message",
          content: [{ type: "text", text }],
          buffered: true,
        }),
        redirect: "error",
        signal: turnSignal,
      }
    )

    if (!messageRes.ok) {
      if (messageRes.status === 401) invalidateCachedToken({ ...config, baseUrl })
      const retryAfterSeconds = parseRetryAfterSeconds(messageRes.headers, now())
      const errorCode = await extractGatewayErrorCode(messageRes)
      return mapGatewayFailureStatus(messageRes.status, errorCode, retryAfterSeconds, sessionId)
    }

    if (!messageRes.body) {
      return { status: "error", errorCode: "empty_stream_body", sessionId }
    }

    const sseOutcome = await readBufferedSseTurn(messageRes.body, maxSseBytes, turnSignal)
    if (sseOutcome.status === "ok" && sseOutcome.text !== undefined) {
      return {
        status: "ok",
        text: sseOutcome.text,
        sessionId,
        ...(sseOutcome.runId ? { runId: sseOutcome.runId } : {}),
      }
    }
    if (sseOutcome.status === "timeout") {
      return {
        status: "timeout",
        sessionId,
        ...(sseOutcome.runId ? { runId: sseOutcome.runId } : {}),
        ...(sseOutcome.errorCode ? { errorCode: sseOutcome.errorCode } : {}),
      }
    }
    return {
      status: "error",
      errorCode: sseOutcome.errorCode ?? "sse_error",
      sessionId,
      ...(sseOutcome.runId ? { runId: sseOutcome.runId } : {}),
    }
  } catch (error) {
    if (isTimeoutError(error)) return { status: "timeout", sessionId }
    return { status: "error", errorCode: "message_request_failed", sessionId }
  }
}

function mapMultiTurnGatewayFailure(
  httpStatus: number,
  code: string | undefined,
  retryAfterSeconds: number | undefined
):
  | { status: "agent_starting"; retryAfterSeconds?: number; code?: string }
  | { status: "agent_unavailable"; retryAfterSeconds?: number; code?: string }
  | { status: "error"; httpStatus?: number; retryAfterSeconds?: number; code?: string } {
  if (httpStatus === 503 && code === "agent_starting") {
    return {
      status: "agent_starting",
      ...(retryAfterSeconds !== undefined ? { retryAfterSeconds } : {}),
      code: "agent_starting",
    }
  }
  if (httpStatus === 503 && code === "agent_unavailable") {
    return {
      status: "agent_unavailable",
      ...(retryAfterSeconds !== undefined ? { retryAfterSeconds } : {}),
      code: "agent_unavailable",
    }
  }
  return {
    status: "error",
    httpStatus,
    ...(retryAfterSeconds !== undefined ? { retryAfterSeconds } : {}),
    ...(code ? { code } : {}),
  }
}

/**
 * Creates a reusable DOS Claw App Chat session (`POST /v1/apps/agents/{agentId}/sessions`).
 * Validates the returned `session_id` strictly against `^ses_[A-Za-z0-9._:-]+$`
 * and enforces `redirect: "error"`.
 */
export async function createDosClawSession(
  config: DosClawConfig,
  options: DosClawSessionCreateOptions = {}
): Promise<DosClawSessionCreateResult> {
  const baseUrl = resolveDosClawBaseUrl(config.baseUrl)
  if (!baseUrl) {
    return { status: "error", code: "invalid_base_url" }
  }

  const agentSegment = encodeDosClawPathSegment(config.agentId)
  if (!agentSegment) {
    return { status: "error", code: "invalid_agent_id" }
  }

  const memberCheck = normalizeOptionalMember(options.member)
  if (!memberCheck.valid) {
    return { status: "error", code: "invalid_member" }
  }
  const member = memberCheck.value

  const fetchImpl = options.fetchImpl ?? fetch
  const now = options.now ?? Date.now
  const nextUuid = options.randomUUID ?? randomUUID
  const timeoutMs = Math.max(1, options.timeoutMs ?? DOSCLAW_DEFAULT_TIMEOUT_MS)
  const deadlineMs = now() + timeoutMs
  const remainingTimeoutMs = () => deadlineMs - now()

  const tokenTimeout = remainingTimeoutMs()
  if (tokenTimeout <= 0) return { status: "timeout", code: "token_timeout" }

  const tokenResult = await exchangeDosClawToken(
    { ...config, baseUrl },
    {
      member,
      fetchImpl,
      timeoutMs: tokenTimeout,
      now,
      randomUUID: nextUuid,
    }
  )
  if (tokenResult.status !== "ok") {
    return tokenResult.status === "timeout"
      ? { status: "timeout", code: "token_timeout" }
      : { status: "error", httpStatus: tokenResult.httpStatus, code: tokenResult.errorCode }
  }

  const sessionTimeout = remainingTimeoutMs()
  if (sessionTimeout <= 0) return { status: "timeout" }

  try {
    const response = await fetchImpl(`${baseUrl}/v1/apps/agents/${agentSegment}/sessions`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${tokenResult.accessToken}`,
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify({}),
      redirect: "error",
      signal: AbortSignal.timeout(sessionTimeout),
    })

    if (!response.ok) {
      if (response.status === 401) invalidateCachedToken({ ...config, baseUrl }, member)
      const retryAfterSeconds = parseRetryAfterSeconds(response.headers, now())
      const code = await extractGatewayErrorCode(response)
      return mapMultiTurnGatewayFailure(response.status, code, retryAfterSeconds)
    }

    const bodyText = await readBoundedText(response, MAX_ERROR_BODY_BYTES)
    let payload: unknown
    try {
      payload = JSON.parse(bodyText)
    } catch {
      return { status: "error", httpStatus: response.status, code: "invalid_session_json" }
    }

    const sessionId = parseSessionId(payload)
    if (!sessionId) {
      return { status: "error", httpStatus: response.status, code: "invalid_session_id" }
    }

    return { status: "ok", sessionId }
  } catch (error) {
    if (isTimeoutError(error)) return { status: "timeout" }
    return { status: "error", code: "session_create_failed" }
  }
}

async function readStreamingSseTurn(
  body: ReadableStream<Uint8Array>,
  maxBytes: number,
  combinedSignal: AbortSignal,
  callerSignal: AbortSignal | undefined,
  onEvent: ((event: DosClawStreamEvent) => void | Promise<void>) | undefined
): Promise<DosClawStreamTurnResult> {
  const reader = body.getReader()
  const decoder = new TextDecoder("utf-8")

  let buffer = ""
  let totalBytes = 0
  let eventName = ""
  let dataLines: string[] = []
  let finalText: string | undefined
  let runId: string | undefined
  let stopReason: string | undefined
  let completed = false
  let aborted = false
  let cancelPromise: Promise<void> | null = null

  const onAbort = () => {
    aborted = true
    cancelPromise ??= reader.cancel(combinedSignal.reason).catch(() => {})
  }
  if (combinedSignal.aborted) {
    onAbort()
  } else {
    combinedSignal.addEventListener("abort", onAbort, { once: true })
  }

  const abortOutcome = (): DosClawStreamTurnResult => {
    if (callerSignal?.aborted) {
      return { status: "aborted", ...(runId ? { runId } : {}) }
    }
    return { status: "timeout", ...(runId ? { runId } : {}) }
  }

  const emitEvent = async (event: DosClawStreamEvent): Promise<DosClawStreamTurnResult | null> => {
    if (!onEvent) return null
    try {
      await onEvent(event)
      return null
    } catch {
      if (callerSignal?.aborted) {
        return { status: "aborted", ...(runId ? { runId } : {}) }
      }
      return { status: "error", code: "stream_callback_error", ...(runId ? { runId } : {}) }
    }
  }

  const processFrame = async (): Promise<DosClawStreamTurnResult | null> => {
    const currentEvent = eventName
    const lines = dataLines
    eventName = ""
    dataLines = []

    if (lines.length === 0) return null
    const rawData = lines.join("\n").trim()
    if (!rawData || rawData === "[DONE]") return null

    let parsed: unknown
    try {
      parsed = JSON.parse(rawData)
    } catch {
      return { status: "error", code: "invalid_sse_json", ...(runId ? { runId } : {}) }
    }

    if (!isRecord(parsed)) {
      return { status: "error", code: "invalid_sse_payload", ...(runId ? { runId } : {}) }
    }

    const bodyType = typeof parsed.type === "string" && parsed.type.trim() ? parsed.type.trim() : undefined
    if (bodyType && currentEvent && bodyType !== currentEvent) {
      return { status: "error", code: "sse_event_mismatch", ...(runId ? { runId } : {}) }
    }
    const eventType = bodyType ?? currentEvent
    if (typeof parsed.run_id === "string" && parsed.run_id.trim()) {
      runId = parsed.run_id.trim()
    }

    if (eventType === "session.status_running") {
      const currentRunId =
        typeof parsed.run_id === "string" && parsed.run_id.trim() ? parsed.run_id.trim() : (runId ?? "")
      if (currentRunId) {
        runId = currentRunId
        return emitEvent({ type: "session.status_running", runId: currentRunId })
      }
      return null
    }

    if (eventType === "agent.message_delta") {
      const deltaText = typeof parsed.text === "string" ? parsed.text : extractAgentMessageText(parsed)
      if (deltaText !== null && deltaText.length > 0) {
        return emitEvent({ type: "agent.message_delta", text: deltaText })
      }
      return null
    }

    if (eventType === "agent.message_snapshot") {
      const snapshotText = typeof parsed.text === "string" ? parsed.text : extractAgentMessageText(parsed)
      if (snapshotText !== null) {
        return emitEvent({ type: "agent.message_snapshot", text: snapshotText })
      }
      return null
    }

    if (eventType === "agent.message") {
      const extracted = extractAgentMessageText(parsed)
      if (extracted !== null) {
        finalText = extracted
        return emitEvent({ type: "agent.message", text: extracted })
      }
      return null
    }

    if (eventType === "session.status_idle") {
      const nestedReason = isRecord(parsed.stop_reason) ? parsed.stop_reason : undefined
      if (nestedReason && typeof nestedReason.type === "string" && nestedReason.type.trim()) {
        stopReason = nestedReason.type.trim()
      }
      return emitEvent({
        type: "session.status_idle",
        ...(runId ? { runId } : {}),
        ...(stopReason ? { stopReason } : {}),
      })
    }

    if (eventType === "session.error") {
      const nestedError = isRecord(parsed.error) ? parsed.error : undefined
      const errType = (
        (nestedError && typeof nestedError.type === "string" && nestedError.type.trim()) ||
        (typeof parsed.error === "string" && parsed.error.trim()) ||
        "agent_error"
      ).slice(0, 128)
      await emitEvent({ type: "session.error", errorType: errType })
      return {
        status: errType === "turn_timeout" ? "timeout" : "error",
        code: errType,
        ...(runId ? { runId } : {}),
      }
    }

    return null
  }

  const processLine = async (rawLine: string): Promise<DosClawStreamTurnResult | null> => {
    const line = rawLine.endsWith("\r") ? rawLine.slice(0, -1) : rawLine
    if (line === "") return processFrame()
    if (line.startsWith(":")) return null
    const colon = line.indexOf(":")
    const field = colon === -1 ? line : line.slice(0, colon)
    let value = colon === -1 ? "" : line.slice(colon + 1)
    if (value.startsWith(" ")) value = value.slice(1)
    if (field === "event") {
      eventName = value.trim()
    } else if (field === "data") {
      dataLines.push(value)
    }
    return null
  }

  try {
    if (aborted) return abortOutcome()

    while (true) {
      const { value, done } = await reader.read()
      if (aborted) return abortOutcome()
      if (done) break

      totalBytes += value.byteLength
      if (totalBytes > maxBytes) {
        return { status: "error", code: "stream_too_large", ...(runId ? { runId } : {}) }
      }

      buffer += decoder.decode(value, { stream: true })
      let newlineIdx = buffer.indexOf("\n")
      while (newlineIdx !== -1) {
        const line = buffer.slice(0, newlineIdx)
        buffer = buffer.slice(newlineIdx + 1)
        const outcome = await processLine(line)
        if (outcome) return outcome
        if (aborted) return abortOutcome()
        newlineIdx = buffer.indexOf("\n")
      }
    }

    buffer += decoder.decode()
    if (buffer !== "") {
      for (const line of buffer.split("\n")) {
        const outcome = await processLine(line)
        if (outcome) return outcome
      }
    }

    const trailingOutcome = await processFrame()
    if (trailingOutcome) return trailingOutcome

    completed = true
    return {
      status: "ok",
      ...(finalText !== undefined ? { text: finalText } : {}),
      ...(runId ? { runId } : {}),
      ...(stopReason ? { stopReason } : {}),
    }
  } catch (error) {
    if (aborted || callerSignal?.aborted || isTimeoutError(error)) {
      return abortOutcome()
    }
    return { status: "error", code: "stream_read_error", ...(runId ? { runId } : {}) }
  } finally {
    combinedSignal.removeEventListener("abort", onAbort)
    if (!completed) {
      cancelPromise ??= reader.cancel().catch(() => {})
      await cancelPromise
    }
    reader.releaseLock()
  }
}

/**
 * Streams a live multi-turn message against an existing DOS Claw session
 * (`POST /v1/apps/agents/{agentId}/sessions/{sessionId}/messages` in default
 * streaming mode — without `buffered: true`), invoking `onEvent` for each
 * validated SSE frame up to the hard 1 MiB byte cap.
 */
export async function streamDosClawTurn(
  config: DosClawConfig,
  options: DosClawStreamTurnOptions
): Promise<DosClawStreamTurnResult> {
  const baseUrl = resolveDosClawBaseUrl(config.baseUrl)
  if (!baseUrl) {
    return { status: "error", code: "invalid_base_url" }
  }

  const agentSegment = encodeDosClawPathSegment(config.agentId)
  if (!agentSegment) {
    return { status: "error", code: "invalid_agent_id" }
  }

  const trimmedSessionId = options.sessionId.trim()
  if (!isValidSessionId(trimmedSessionId)) {
    return { status: "error", code: "invalid_session_id" }
  }
  const sessionSegment = encodeDosClawPathSegment(trimmedSessionId)
  if (!sessionSegment) {
    return { status: "error", code: "invalid_session_id" }
  }

  const textBytes = Buffer.byteLength(options.text, "utf8")
  if (textBytes < 1 || textBytes > DOSCLAW_MAX_MESSAGE_BYTES) {
    return { status: "error", code: "invalid_message_length" }
  }

  const nextUuid = options.randomUUID ?? randomUUID
  const idempotencyKey = options.idempotencyKey ?? `give-chat-${nextUuid()}`
  if (!IDEMPOTENCY_KEY_RE.test(idempotencyKey)) {
    return { status: "error", code: "invalid_idempotency_key" }
  }

  const memberCheck = normalizeOptionalMember(options.member)
  if (!memberCheck.valid) {
    return { status: "error", code: "invalid_member" }
  }
  const member = memberCheck.value

  if (options.signal?.aborted) {
    return { status: "aborted" }
  }

  const fetchImpl = options.fetchImpl ?? fetch
  const now = options.now ?? Date.now
  const timeoutMs = Math.max(1, options.timeoutMs ?? DOSCLAW_STREAM_TIMEOUT_MS)
  const maxSseBytes = Math.max(
    1,
    Math.min(options.maxSseBytes ?? DOSCLAW_MAX_STREAM_SSE_BYTES, DOSCLAW_MAX_STREAM_SSE_BYTES)
  )
  const deadlineMs = now() + timeoutMs
  const remainingTimeoutMs = () => deadlineMs - now()

  const tokenTimeout = Math.min(remainingTimeoutMs(), DOSCLAW_DEFAULT_TIMEOUT_MS)
  if (tokenTimeout <= 0) return { status: "timeout", code: "token_timeout" }

  const tokenResult = await exchangeDosClawToken(
    { ...config, baseUrl },
    {
      member,
      fetchImpl,
      timeoutMs: tokenTimeout,
      now,
      randomUUID: nextUuid,
    }
  )
  if (tokenResult.status !== "ok") {
    return tokenResult.status === "timeout"
      ? { status: "timeout", code: "token_timeout" }
      : { status: "error", httpStatus: tokenResult.httpStatus, code: tokenResult.errorCode }
  }

  if (options.signal?.aborted) {
    return { status: "aborted" }
  }

  const streamTimeout = remainingTimeoutMs()
  if (streamTimeout <= 0) return { status: "timeout" }

  const timeoutSignal = AbortSignal.timeout(streamTimeout)
  const combinedSignal = options.signal ? AbortSignal.any([timeoutSignal, options.signal]) : timeoutSignal

  try {
    const response = await fetchImpl(`${baseUrl}/v1/apps/agents/${agentSegment}/sessions/${sessionSegment}/messages`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${tokenResult.accessToken}`,
        "Content-Type": "application/json",
        Accept: "text/event-stream",
        "Idempotency-Key": idempotencyKey,
      },
      body: JSON.stringify({
        type: "user.message",
        content: [{ type: "text", text: options.text }],
      }),
      redirect: "error",
      signal: combinedSignal,
    })

    if (!response.ok) {
      if (response.status === 401) invalidateCachedToken({ ...config, baseUrl }, member)
      const retryAfterSeconds = parseRetryAfterSeconds(response.headers, now())
      const code = await extractGatewayErrorCode(response)
      return mapMultiTurnGatewayFailure(response.status, code, retryAfterSeconds)
    }

    if (!response.body) {
      return { status: "error", code: "empty_stream_body" }
    }

    return await readStreamingSseTurn(response.body, maxSseBytes, combinedSignal, options.signal, options.onEvent)
  } catch (error) {
    if (options.signal?.aborted) return { status: "aborted" }
    if (timeoutSignal.aborted || isTimeoutError(error)) return { status: "timeout" }
    return { status: "error", code: "message_request_failed" }
  }
}

function parseHistoryEventsPayload(payload: unknown): DosClawHistoryMessage[] | null {
  let rawEvents: unknown[]
  if (Array.isArray(payload)) {
    rawEvents = payload
  } else if (isRecord(payload) && Array.isArray(payload.events)) {
    rawEvents = payload.events
  } else if (isRecord(payload) && Array.isArray(payload.data)) {
    rawEvents = payload.data
  } else {
    return null
  }

  const messages: DosClawHistoryMessage[] = []
  for (let i = 0; i < rawEvents.length; i += 1) {
    const item = rawEvents[i]
    if (!isRecord(item)) continue
    const itemType = typeof item.type === "string" ? item.type.trim() : ""
    if (itemType !== "user.message" && itemType !== "agent.message") continue

    const text = extractAgentMessageText(item)
    if (text === null || text.trim() === "") continue

    const rawId =
      typeof item.id === "string" && item.id.trim()
        ? item.id.trim().slice(0, 128)
        : typeof item.event_id === "string" && item.event_id.trim()
          ? item.event_id.trim().slice(0, 128)
          : `evt_${i + 1}`

    const createdAt =
      typeof item.created_at === "string" && item.created_at.trim()
        ? item.created_at.trim()
        : typeof item.createdAt === "string" && item.createdAt.trim()
          ? item.createdAt.trim()
          : undefined

    messages.push({
      id: rawId,
      role: itemType === "user.message" ? "user" : "assistant",
      text,
      ...(createdAt ? { createdAt } : {}),
    })
  }

  return messages.length > DOSCLAW_MAX_HISTORY_MESSAGES ? messages.slice(-DOSCLAW_MAX_HISTORY_MESSAGES) : messages
}

/**
 * Fetches text-only `user.message` and `agent.message` history for a DOS Claw
 * session (`GET /v1/apps/agents/{agentId}/sessions/{sessionId}/events`),
 * bounded to 1 MiB response body and at most 100 messages.
 */
export async function getDosClawSessionEvents(
  config: DosClawConfig,
  options: DosClawEventsOptions
): Promise<DosClawEventsResult> {
  const baseUrl = resolveDosClawBaseUrl(config.baseUrl)
  if (!baseUrl) {
    return { status: "error", code: "invalid_base_url" }
  }

  const agentSegment = encodeDosClawPathSegment(config.agentId)
  if (!agentSegment) {
    return { status: "error", code: "invalid_agent_id" }
  }

  const trimmedSessionId = options.sessionId.trim()
  if (!isValidSessionId(trimmedSessionId)) {
    return { status: "error", code: "invalid_session_id" }
  }
  const sessionSegment = encodeDosClawPathSegment(trimmedSessionId)
  if (!sessionSegment) {
    return { status: "error", code: "invalid_session_id" }
  }

  const memberCheck = normalizeOptionalMember(options.member)
  if (!memberCheck.valid) {
    return { status: "error", code: "invalid_member" }
  }
  const member = memberCheck.value

  const fetchImpl = options.fetchImpl ?? fetch
  const now = options.now ?? Date.now
  const nextUuid = options.randomUUID ?? randomUUID
  const timeoutMs = Math.max(1, options.timeoutMs ?? DOSCLAW_DEFAULT_TIMEOUT_MS)
  const deadlineMs = now() + timeoutMs
  const remainingTimeoutMs = () => deadlineMs - now()

  const tokenTimeout = remainingTimeoutMs()
  if (tokenTimeout <= 0) return { status: "timeout", code: "token_timeout" }

  const tokenResult = await exchangeDosClawToken(
    { ...config, baseUrl },
    {
      member,
      fetchImpl,
      timeoutMs: tokenTimeout,
      now,
      randomUUID: nextUuid,
    }
  )
  if (tokenResult.status !== "ok") {
    return tokenResult.status === "timeout"
      ? { status: "timeout", code: "token_timeout" }
      : { status: "error", httpStatus: tokenResult.httpStatus, code: tokenResult.errorCode }
  }

  const eventsTimeout = remainingTimeoutMs()
  if (eventsTimeout <= 0) return { status: "timeout" }

  try {
    const response = await fetchImpl(`${baseUrl}/v1/apps/agents/${agentSegment}/sessions/${sessionSegment}/events`, {
      method: "GET",
      headers: {
        Authorization: `Bearer ${tokenResult.accessToken}`,
        Accept: "application/json",
      },
      redirect: "error",
      signal: AbortSignal.timeout(eventsTimeout),
    })

    if (!response.ok) {
      if (response.status === 401) invalidateCachedToken({ ...config, baseUrl }, member)
      const retryAfterSeconds = parseRetryAfterSeconds(response.headers, now())
      const code = await extractGatewayErrorCode(response)
      return mapMultiTurnGatewayFailure(response.status, code, retryAfterSeconds)
    }

    const bodyText = await readBoundedText(response, DOSCLAW_MAX_EVENTS_BYTES)
    let payload: unknown
    try {
      payload = JSON.parse(bodyText)
    } catch {
      return { status: "error", httpStatus: response.status, code: "invalid_events_json" }
    }

    const messages = parseHistoryEventsPayload(payload)
    if (messages === null) {
      return { status: "error", httpStatus: response.status, code: "invalid_events_payload" }
    }

    return { status: "ok", messages }
  } catch (error) {
    if (isTimeoutError(error)) return { status: "timeout" }
    return { status: "error", code: "events_request_failed" }
  }
}

/**
 * Requests interruption of an active DOS Claw run
 * (`POST /v1/apps/agents/{agentId}/sessions/{sessionId}/interrupt`).
 */
export async function interruptDosClawRun(
  config: DosClawConfig,
  options: DosClawInterruptOptions
): Promise<DosClawInterruptResult> {
  const baseUrl = resolveDosClawBaseUrl(config.baseUrl)
  if (!baseUrl) {
    return { status: "error", code: "invalid_base_url" }
  }

  const agentSegment = encodeDosClawPathSegment(config.agentId)
  if (!agentSegment) {
    return { status: "error", code: "invalid_agent_id" }
  }

  const trimmedSessionId = options.sessionId.trim()
  if (!isValidSessionId(trimmedSessionId)) {
    return { status: "error", code: "invalid_session_id" }
  }
  const sessionSegment = encodeDosClawPathSegment(trimmedSessionId)
  if (!sessionSegment) {
    return { status: "error", code: "invalid_session_id" }
  }

  const trimmedRunId = options.runId.trim()
  if (!trimmedRunId || trimmedRunId.length > 256 || hasAsciiControlChars(trimmedRunId)) {
    return { status: "error", code: "invalid_run_id" }
  }

  const memberCheck = normalizeOptionalMember(options.member)
  if (!memberCheck.valid) {
    return { status: "error", code: "invalid_member" }
  }
  const member = memberCheck.value

  const fetchImpl = options.fetchImpl ?? fetch
  const now = options.now ?? Date.now
  const nextUuid = options.randomUUID ?? randomUUID
  const timeoutMs = Math.max(1, options.timeoutMs ?? DOSCLAW_DEFAULT_TIMEOUT_MS)
  const deadlineMs = now() + timeoutMs
  const remainingTimeoutMs = () => deadlineMs - now()

  const tokenTimeout = remainingTimeoutMs()
  if (tokenTimeout <= 0) return { status: "timeout", code: "token_timeout" }

  const tokenResult = await exchangeDosClawToken(
    { ...config, baseUrl },
    {
      member,
      fetchImpl,
      timeoutMs: tokenTimeout,
      now,
      randomUUID: nextUuid,
    }
  )
  if (tokenResult.status !== "ok") {
    return tokenResult.status === "timeout"
      ? { status: "timeout", code: "token_timeout" }
      : { status: "error", httpStatus: tokenResult.httpStatus, code: tokenResult.errorCode }
  }

  const interruptTimeout = remainingTimeoutMs()
  if (interruptTimeout <= 0) return { status: "timeout" }

  try {
    const response = await fetchImpl(`${baseUrl}/v1/apps/agents/${agentSegment}/sessions/${sessionSegment}/interrupt`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${tokenResult.accessToken}`,
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify({ run_id: trimmedRunId }),
      redirect: "error",
      signal: AbortSignal.timeout(interruptTimeout),
    })

    if (!response.ok) {
      if (response.status === 401) invalidateCachedToken({ ...config, baseUrl }, member)
      const retryAfterSeconds = parseRetryAfterSeconds(response.headers, now())
      const code = await extractGatewayErrorCode(response)
      return mapMultiTurnGatewayFailure(response.status, code, retryAfterSeconds)
    }

    // Drain or cancel any response body cleanly so keep-alive sockets are reused safely.
    await readBoundedText(response, MAX_ERROR_BODY_BYTES)
    return { status: "ok" }
  } catch (error) {
    if (isTimeoutError(error)) return { status: "timeout" }
    return { status: "error", code: "interrupt_request_failed" }
  }
}
