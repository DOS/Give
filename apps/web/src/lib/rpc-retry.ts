import type { Db } from "./campaigns"

/**
 * Bounded transient socket-drop retry for allowlisted STABLE read-only public
 * RPCs (DOS/Give#1562).
 *
 * `@supabase/postgrest-js` retries network failures only for GET/HEAD/OPTIONS,
 * while `db.rpc(...)` sends POST by default. Passing `{ get: true }` would turn
 * `null` arguments into the literal string `"null"` and count long id arrays
 * against URL length limits, so these 7 confirmed `provolatile = 's'` public
 * reads retry at the call site instead.
 *
 * Never use this helper for writes, mutations, or non-allowlisted RPCs, and
 * never retry Postgres 4xx/5xx/RLS errors, aborts, or header/URL errors.
 */
export const RETRYABLE_READONLY_RPCS = [
  "discover_campaigns",
  "public_campaign_organizers",
  "public_campaign_statement_freshness",
  "list_campaign_updates_for_viewer",
  "public_organizer",
  "public_organizer_profile",
  "campaign_transparency_summary",
] as const

export type RetryableReadonlyRpcName = (typeof RETRYABLE_READONLY_RPCS)[number]

const RETRYABLE_READONLY_RPC_SET: ReadonlySet<string> = new Set(RETRYABLE_READONLY_RPCS)

const TRANSIENT_SOCKET_CODES: ReadonlySet<string> = new Set([
  "UND_ERR_SOCKET",
  "UND_ERR_CONNECT_TIMEOUT",
  "UND_ERR_BODY_TIMEOUT",
  "ECONNRESET",
  "ECONNREFUSED",
  "EPIPE",
  "ETIMEDOUT",
  "EAI_AGAIN",
  "EHOSTUNREACH",
  "ENETUNREACH",
])

const NON_RETRYABLE_NAMES: ReadonlySet<string> = new Set([
  "AbortError",
  "HeadersOverflowError",
  "RequestAbortedError",
  "TimeoutError",
])

const NON_RETRYABLE_TEXT_PATTERN =
  /\b(ABORT_ERR|AbortError|RequestAbortedError|TimeoutError|UND_ERR_ABORTED|UND_ERR_HEADERS_OVERFLOW|UND_ERR_HEADERS_TIMEOUT|HeadersOverflowError|ERR_INVALID_URL|ERR_INVALID_PROTOCOL|ERR_TLS_\w+|ERR_SSL_\w+|ENOTFOUND|CERT_HAS_EXPIRED|CERT_NOT_YET_VALID|CERT_REVOKED|DEPTH_ZERO_SELF_SIGNED_CERT|SELF_SIGNED_CERT_IN_CHAIN|UNABLE_TO_GET_ISSUER_CERT(?:_LOCALLY)?|UNABLE_TO_VERIFY_LEAF_SIGNATURE)\b|Request was aborted/i

const CAUSED_BY_LINE_PATTERN = /(?:^|\n)Caused by:\s*([^:\n]+):([^\n]*)/i
const TRAILING_ERROR_CODE_PATTERN = /\(([A-Z0-9_]+)\)\s*$/

const TRANSIENT_CODE_TEXT_PATTERN =
  /\b(UND_ERR_SOCKET|UND_ERR_CONNECT_TIMEOUT|UND_ERR_BODY_TIMEOUT|ECONNRESET|ECONNREFUSED|EPIPE|ETIMEDOUT|EAI_AGAIN|EHOSTUNREACH|ENETUNREACH)\b/

const TRANSIENT_MESSAGE_PATTERN = /\bother side closed\b|\bsocket hang up\b/i

const DEFAULT_MAX_RETRIES = 2
const HARD_MAX_RETRIES = 2
const DEFAULT_BASE_DELAY_MS = 150
const DEFAULT_JITTER_MS = 50
export const DEFAULT_MAX_RETRY_ELAPSED_MS = 2_500
const HARD_MAX_RETRY_ELAPSED_MS = 10_000
const MAX_CAUSE_DEPTH = 6

export interface RpcResponse<T = unknown> {
  data: T | null
  error: unknown
  status?: number
}

export interface ReadonlyRpcRetryOptions {
  /** Number of retries after the initial attempt (clamped to 0..2). */
  maxRetries?: number
  /** Base backoff delay in ms; grows linearly per retry attempt. */
  baseDelayMs?: number
  /** Maximum random jitter added per retry attempt in ms. */
  jitterMs?: number
  /** Maximum total elapsed time budget in ms allowed before scheduling another retry (clamped to 0..10000). */
  maxElapsedMs?: number
  /** Injectable sleep for deterministic tests. */
  sleep?: (ms: number) => Promise<void>
  /** Injectable RNG returning [0, 1) for deterministic tests. */
  random?: () => number
  /** Injectable monotonic/wall clock returning ms for deterministic tests. */
  now?: () => number
}

function defaultSleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

function retryDelayMs(attempt: number, baseDelayMs: number, jitterMs: number, random: () => number): number {
  const rawRandom = random()
  const safeRandom = Number.isFinite(rawRandom) ? Math.max(0, Math.min(1, rawRandom)) : 0
  const jitter = jitterMs > 0 ? Math.floor(safeRandom * jitterMs) : 0
  return Math.round(baseDelayMs * (attempt + 1) + jitter)
}

function isFetchFailedMessage(name: string, message: string): boolean {
  const trimmed = message.trim()
  if (name === "TypeError" && /^fetch failed\b/i.test(trimmed)) return true
  if (/^TypeError:\s*fetch failed\b/i.test(trimmed)) return true
  return /^fetch failed$/i.test(trimmed)
}

/**
 * Inspects PostgREST's `Caused by: <name>: <message> (<CODE>)` line in `details`
 * so wrapped fetch errors obey the exact same strict code allowlist as thrown
 * errors (never falling through to bare `TypeError: fetch failed`).
 *
 * When a `Caused by:` line lacks a trailing `(CODE)` token, fail closed unless
 * that line itself explicitly matches a transient socket code or socket-drop
 * message (never retrying arbitrary wrapped permanent errors).
 */
function classifyPostgrestCausedBy(details: string): boolean | null {
  const match = CAUSED_BY_LINE_PATTERN.exec(details)
  if (!match) return null
  const causedName = match[1].trim()
  const causedMessage = match[2]
  if (NON_RETRYABLE_NAMES.has(causedName)) return false
  if (NON_RETRYABLE_TEXT_PATTERN.test(`${causedName}: ${causedMessage}`)) return false
  const codeMatch = TRAILING_ERROR_CODE_PATTERN.exec(causedMessage)
  if (codeMatch) {
    return TRANSIENT_SOCKET_CODES.has(codeMatch[1].toUpperCase())
  }
  return TRANSIENT_CODE_TEXT_PATTERN.test(causedMessage) || TRANSIENT_MESSAGE_PATTERN.test(causedMessage)
}

/**
 * Returns true only for transient transport/socket failures (either thrown
 * directly or wrapped by `@supabase/postgrest-js` into an `{ error }` object
 * with `code: ""`, `message: "TypeError: fetch failed"`, and socket details).
 */
export function isTransientRpcSocketError(error: unknown): boolean {
  if (!error) return false

  if (typeof error === "string") {
    const causedDecision = classifyPostgrestCausedBy(error)
    if (causedDecision !== null) return causedDecision
    if (NON_RETRYABLE_TEXT_PATTERN.test(error)) return false
    return (
      TRANSIENT_CODE_TEXT_PATTERN.test(error) ||
      TRANSIENT_MESSAGE_PATTERN.test(error) ||
      isFetchFailedMessage("", error)
    )
  }

  if (typeof error !== "object") return false

  const seen = new Set<object>()
  let current: unknown = error
  let sawTransientText = false

  for (let depth = 0; depth < MAX_CAUSE_DEPTH && current && typeof current === "object"; depth += 1) {
    if (seen.has(current)) {
      current = undefined
      break
    }
    seen.add(current)

    const rec = current as Record<string, unknown>
    const status = rec.status
    if (typeof status === "number" && status >= 400) return false

    const name = typeof rec.name === "string" ? rec.name : ""
    if (NON_RETRYABLE_NAMES.has(name)) return false

    const rawCode = rec.code
    const code =
      typeof rawCode === "string"
        ? rawCode.trim()
        : typeof rawCode === "number" && Number.isFinite(rawCode)
          ? String(rawCode)
          : ""
    if (code.length > 0) {
      return TRANSIENT_SOCKET_CODES.has(code)
    }

    const message = typeof rec.message === "string" ? rec.message : ""
    const details = typeof rec.details === "string" ? rec.details : ""
    const hint = typeof rec.hint === "string" ? rec.hint : ""

    const causedDecision = classifyPostgrestCausedBy(details)
    if (causedDecision !== null) return causedDecision

    const combined = `${message}\n${details}\n${hint}`

    if (NON_RETRYABLE_TEXT_PATTERN.test(combined)) return false

    if (
      TRANSIENT_CODE_TEXT_PATTERN.test(combined) ||
      TRANSIENT_MESSAGE_PATTERN.test(combined) ||
      isFetchFailedMessage(name, message)
    ) {
      sawTransientText = true
    }

    current = rec.cause
  }

  // If the cause chain exceeded MAX_CAUSE_DEPTH, fail closed instead of retrying an uninspected cause.
  if (current && typeof current === "object" && !seen.has(current)) return false

  return sawTransientText
}

/**
 * Calls one of the allowlisted STABLE read-only public RPCs via POST (keeping
 * `null` arguments and array payloads intact) and retries only transient
 * transport/socket errors with short jittered backoff.
 */
export async function callReadonlyRpc<T = unknown>(
  db: Db,
  fn: RetryableReadonlyRpcName,
  args: Record<string, unknown>,
  options: ReadonlyRpcRetryOptions = {}
): Promise<RpcResponse<T>> {
  const canRetry = RETRYABLE_READONLY_RPC_SET.has(fn)
  const requestedRetries = options.maxRetries ?? DEFAULT_MAX_RETRIES
  const maxRetries =
    canRetry && Number.isFinite(requestedRetries)
      ? Math.max(0, Math.min(HARD_MAX_RETRIES, Math.trunc(requestedRetries)))
      : 0
  const rawBaseDelay = options.baseDelayMs ?? DEFAULT_BASE_DELAY_MS
  const baseDelayMs = Number.isFinite(rawBaseDelay) ? Math.max(0, rawBaseDelay) : DEFAULT_BASE_DELAY_MS
  const rawJitter = options.jitterMs ?? DEFAULT_JITTER_MS
  const jitterMs = Number.isFinite(rawJitter) ? Math.max(0, rawJitter) : DEFAULT_JITTER_MS
  const rawMaxElapsedMs = options.maxElapsedMs ?? DEFAULT_MAX_RETRY_ELAPSED_MS
  const maxElapsedMs = Number.isFinite(rawMaxElapsedMs)
    ? Math.max(0, Math.min(HARD_MAX_RETRY_ELAPSED_MS, rawMaxElapsedMs))
    : DEFAULT_MAX_RETRY_ELAPSED_MS
  const sleep = options.sleep ?? defaultSleep
  const random = options.random ?? Math.random
  const now = options.now ?? Date.now
  const startedAt = now()

  const nextRetryDelayMs = (attempt: number): number | null => {
    if (!(attempt < maxRetries)) return null
    const delayMs = retryDelayMs(attempt, baseDelayMs, jitterMs, random)
    const rawElapsedMs = now() - startedAt
    if (!Number.isFinite(rawElapsedMs)) return null
    const elapsedMs = Math.max(0, rawElapsedMs)
    if (elapsedMs + delayMs >= maxElapsedMs) return null
    return delayMs
  }

  for (let attempt = 0; ; attempt += 1) {
    try {
      const result = (await db.rpc(fn, args)) as RpcResponse<T>
      const isHttpError = typeof result?.status === "number" && result.status >= 400
      if (!isHttpError && result?.error && isTransientRpcSocketError(result.error)) {
        const delayMs = nextRetryDelayMs(attempt)
        if (delayMs !== null) {
          await sleep(delayMs)
          continue
        }
      }
      return result
    } catch (error) {
      if (isTransientRpcSocketError(error)) {
        const delayMs = nextRetryDelayMs(attempt)
        if (delayMs !== null) {
          await sleep(delayMs)
          continue
        }
      }
      throw error
    }
  }
}
