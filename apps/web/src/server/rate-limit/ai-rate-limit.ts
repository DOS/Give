import "server-only"

import { createHmac, randomBytes } from "node:crypto"

import { clientAddress } from "@/server/contributions"

/** SQL-enforced bucket pattern for `give.consume_ai_rate_limit`. */
export const AI_RATE_LIMIT_BUCKET_RE = /^ai:[a-z0-9:_-]{1,120}$/

/** UTC day window (24 hours) for global daily AI spend caps. */
export const AI_DAILY_WINDOW_SECONDS = 86_400

/** Conservative retry hint returned when the durable rate-limit store fails closed. */
export const AI_STORE_UNAVAILABLE_RETRY_AFTER_SECONDS = 60

export const AI_DAILY_CAP_MIN = 1
export const AI_DAILY_CAP_MAX = 100_000

/** Default global daily AI call caps per AI endpoint (env-overridable). */
export const AI_DAILY_CAP_DEFAULTS = {
  imageScan: 150,
  columnMap: 200,
  publicScreening: 300,
  publicChatSessions: 200,
  publicChatMessages: 500,
  campaignPreflight: 300,
  receiptReader: 300,
  updateCoach: 400,
  impactCoach: 200,
} as const

/** Environment variable names overriding each endpoint's global daily AI cap. */
export const AI_DAILY_CAP_ENV_KEYS = {
  imageScan: "GIVE_AI_DAILY_CAP_IMAGE_SCAN",
  columnMap: "GIVE_AI_DAILY_CAP_COLUMN_MAP",
  publicScreening: "GIVE_AI_DAILY_CAP_PUBLIC_SCREENING",
  publicChatSessions: "GIVE_AI_DAILY_CAP_PUBLIC_CHAT_SESSIONS",
  publicChatMessages: "GIVE_AI_DAILY_CAP_PUBLIC_CHAT_MESSAGES",
  campaignPreflight: "GIVE_AI_DAILY_CAP_CAMPAIGN_PREFLIGHT",
  receiptReader: "GIVE_AI_DAILY_CAP_RECEIPT_READER",
  updateCoach: "GIVE_AI_DAILY_CAP_UPDATE_COACH",
  impactCoach: "GIVE_AI_DAILY_CAP_IMPACT_COACH",
} as const

export type AiRateLimitScope = "ok" | "client" | "global" | "store_unavailable"

export type AiRateLimitDecision =
  | {
      allowed: true
      scope: "ok"
      remaining: number
      retryAfterSeconds: 0
    }
  | {
      allowed: false
      scope: "client" | "global" | "store_unavailable"
      remaining: 0
      retryAfterSeconds: number
    }

export interface AiRateLimitStoreRequest {
  clientBucket: string
  clientLimit: number
  clientWindowSeconds: number
  globalBucket?: string | null
  globalLimit?: number | null
  globalWindowSeconds?: number
  dryRun?: boolean
  nowMs?: number
}

export interface AiRateLimitStore {
  consume(req: AiRateLimitStoreRequest): Promise<AiRateLimitDecision>
}

export interface InMemoryAiRateLimitStore extends AiRateLimitStore {
  size(): number
  clear(): void
}

export interface SupabaseRpcClientLike {
  rpc(
    fn: string,
    params?: Record<string, unknown>
  ): PromiseLike<{ data: unknown; error: { code?: string; message?: string } | null }>
}

export interface ConsumeAiRateLimitParams {
  endpoint: string
  clientKey: string
  clientLimit: number
  clientWindowSeconds: number
  globalDailyCap?: number | null
  globalBucket?: string | null
  globalWindowSeconds?: number
  dryRun?: boolean
  /**
   * When `true` (default), missing service-role credentials or RPC failures in
   * deployed environments (`production`/`preview`) fail closed with
   * `scope: "store_unavailable"` instead of falling back to per-instance RAM.
   */
  failClosedOnStoreError?: boolean
  nowMs?: number
  env?: Readonly<Record<string, string | undefined>>
  store?: AiRateLimitStore
}

// Per-process fallback secret for local dev / unit tests when GIVE_RATE_LIMIT_SECRET is unset.
// Rotates on cold start and is never persisted or logged.
const EPHEMERAL_FALLBACK_KEY = randomBytes(32)

const MAX_ENDPOINT_SLUG_CHARS = 40
const DEFAULT_IN_MEMORY_MAX_BUCKETS = 10_000

const STORE_UNAVAILABLE_DECISION: AiRateLimitDecision = {
  allowed: false,
  scope: "store_unavailable",
  remaining: 0,
  retryAfterSeconds: AI_STORE_UNAVAILABLE_RETRY_AFTER_SECONDS,
}

function sanitizeEndpointSlug(endpoint: string): string {
  const slug = endpoint
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, MAX_ENDPOINT_SLUG_CHARS)

  if (!slug) {
    throw new Error("Invalid AI rate limit endpoint slug")
  }
  return slug
}

/**
 * Resolves the HMAC secret used to hash rate-limit client keys consistently
 * across serverless instances.
 *
 * Precedence:
 * 1. Explicit `override` (for deterministic tests)
 * 2. `env.GIVE_RATE_LIMIT_SECRET` (required in `VERCEL_ENV === "production"`)
 * 3. `env.SUPABASE_SERVICE_ROLE_KEY` in `VERCEL_ENV === "preview"` so Preview
 *    instances share one key even before `GIVE_RATE_LIMIT_SECRET` is configured
 * 4. Process-local ephemeral key in local dev / unit tests.
 *
 * In `VERCEL_ENV === "production"` without `GIVE_RATE_LIMIT_SECRET` (and no
 * explicit override), logs an error; `consumeAiRateLimit()` also fails closed
 * with `scope: "store_unavailable"` when `failClosedOnStoreError` is true.
 */
export function resolveAiRateLimitHmacSecret(
  env: Readonly<Record<string, string | undefined>> = process.env,
  override?: string
): string | Buffer {
  const explicit = override?.trim()
  if (explicit) return explicit

  const configured = env.GIVE_RATE_LIMIT_SECRET?.trim()
  if (configured) return configured

  if (env.VERCEL_ENV === "preview") {
    const previewFallback = env.SUPABASE_SERVICE_ROLE_KEY?.trim()
    if (previewFallback) return previewFallback
  }

  if (env.VERCEL_ENV === "production") {
    console.error("ai rate limit: GIVE_RATE_LIMIT_SECRET is missing in production")
  }

  return EPHEMERAL_FALLBACK_KEY
}

/**
 * Extracts a normalized client IP string (`x-vercel-forwarded-for` first,
 * falling back to `clientAddress`), returning `"unknown"` when absent.
 */
export function extractAiRateLimitClientIp(headers: Pick<Headers, "get">): string {
  const vercelFirst = headers.get("x-vercel-forwarded-for")?.split(",")[0] ?? null
  const normalizedIp =
    (vercelFirst ? clientAddress({ get: (name) => (name === "x-real-ip" ? vercelFirst : null) }) : null) ??
    clientAddress(headers)
  return normalizedIp ?? "unknown"
}

/**
 * Builds a privacy-preserving, SQL-compliant per-client bucket identifier:
 * `ai:<endpoint>:c:<32-lowercase-hex-hmac>`, guaranteed to match
 * `/^ai:[a-z0-9:_-]{1,120}$/`.
 */
export function buildAiClientRateLimitBucket(
  endpoint: string,
  rawClientKey: string,
  env: Readonly<Record<string, string | undefined>> = process.env
): string {
  const slug = sanitizeEndpointSlug(endpoint)
  const secret = resolveAiRateLimitHmacSecret(env)
  const digest = createHmac("sha256", secret).update(`give:ai-rate-limit:${slug}:${rawClientKey}`).digest("hex")
  const bucket = `ai:${slug}:c:${digest.slice(0, 32)}`
  if (!AI_RATE_LIMIT_BUCKET_RE.test(bucket)) {
    throw new Error(`Constructed client rate limit bucket violates SQL pattern: ${bucket}`)
  }
  return bucket
}

/**
 * Builds a SQL-compliant global daily bucket identifier: `ai:<endpoint>:g:day`.
 */
export function buildAiGlobalDailyBucket(endpoint: string): string {
  const slug = sanitizeEndpointSlug(endpoint)
  const bucket = `ai:${slug}:g:day`
  if (!AI_RATE_LIMIT_BUCKET_RE.test(bucket)) {
    throw new Error(`Constructed global rate limit bucket violates SQL pattern: ${bucket}`)
  }
  return bucket
}

/**
 * Parses a positive integer daily cap override from `env[envKey]`, clamping to
 * `[1, 100000]` and safely falling back to `defaultCap` on invalid values.
 */
export function resolveAiDailyCap(
  envKey: string,
  defaultCap: number,
  env: Readonly<Record<string, string | undefined>> = process.env
): number {
  const safeDefault = Math.min(AI_DAILY_CAP_MAX, Math.max(AI_DAILY_CAP_MIN, Math.trunc(defaultCap)))
  const raw = env[envKey]?.trim()
  if (!raw || !/^\d+$/.test(raw)) return safeDefault

  const parsed = Number(raw)
  if (!Number.isSafeInteger(parsed) || parsed < AI_DAILY_CAP_MIN) return safeDefault
  return Math.min(AI_DAILY_CAP_MAX, Math.max(AI_DAILY_CAP_MIN, parsed))
}

function validateStoreRequest(req: AiRateLimitStoreRequest): {
  hasGlobal: boolean
  globalWindowSeconds: number
} {
  if (!AI_RATE_LIMIT_BUCKET_RE.test(req.clientBucket)) {
    throw new Error(`Invalid client rate limit bucket: ${req.clientBucket}`)
  }
  if (!Number.isInteger(req.clientLimit) || req.clientLimit < 1 || req.clientLimit > AI_DAILY_CAP_MAX) {
    throw new Error(`Invalid client rate limit: ${req.clientLimit}`)
  }
  if (
    !Number.isInteger(req.clientWindowSeconds) ||
    req.clientWindowSeconds < 1 ||
    req.clientWindowSeconds > AI_DAILY_WINDOW_SECONDS
  ) {
    throw new Error(`Invalid client rate limit window: ${req.clientWindowSeconds}`)
  }

  const hasGlobalBucket = req.globalBucket != null
  const hasGlobalLimit = req.globalLimit != null
  if (hasGlobalBucket !== hasGlobalLimit) {
    throw new Error("Global rate limit bucket and limit must both be provided or both omitted")
  }

  const hasGlobal = hasGlobalBucket && hasGlobalLimit
  const globalWindowSeconds = req.globalWindowSeconds ?? AI_DAILY_WINDOW_SECONDS

  if (hasGlobal) {
    if (!AI_RATE_LIMIT_BUCKET_RE.test(req.globalBucket!)) {
      throw new Error(`Invalid global rate limit bucket: ${req.globalBucket}`)
    }
    if (req.globalBucket === req.clientBucket) {
      throw new Error("Client and global rate limit buckets must be distinct")
    }
    if (!Number.isInteger(req.globalLimit) || req.globalLimit! < 1 || req.globalLimit! > AI_DAILY_CAP_MAX) {
      throw new Error(`Invalid global rate limit: ${req.globalLimit}`)
    }
    if (
      !Number.isInteger(globalWindowSeconds) ||
      globalWindowSeconds < 1 ||
      globalWindowSeconds > AI_DAILY_WINDOW_SECONDS
    ) {
      throw new Error(`Invalid global rate limit window: ${globalWindowSeconds}`)
    }
  }

  return { hasGlobal, globalWindowSeconds }
}

interface InMemoryBucketEntry {
  windowStartSec: number
  windowSeconds: number
  count: number
}

/**
 * In-memory rate-limit store matching `give.consume_ai_rate_limit` fixed-window
 * atomic semantics (client-first check without burning global, global check
 * without burning client, read-only `dryRun`) for local dev and unit tests.
 */
export function createInMemoryAiRateLimitStore(
  nowFn: () => number = () => Date.now(),
  maxBuckets = DEFAULT_IN_MEMORY_MAX_BUCKETS
): InMemoryAiRateLimitStore {
  const buckets = new Map<string, InMemoryBucketEntry>()

  function readActiveCount(bucket: string, windowStartSec: number, windowSeconds: number): number {
    const existing = buckets.get(bucket)
    if (!existing) return 0
    if (existing.windowStartSec !== windowStartSec || existing.windowSeconds !== windowSeconds) {
      return 0
    }
    return existing.count
  }

  function pruneExpired(nowSec: number): void {
    for (const [key, entry] of buckets) {
      if (entry.windowStartSec + entry.windowSeconds <= nowSec) {
        buckets.delete(key)
      }
    }
  }

  function ensureCapacity(nowSec: number, incomingKeys: number): void {
    if (buckets.size + incomingKeys <= maxBuckets) return
    pruneExpired(nowSec)
    if (buckets.size + incomingKeys <= maxBuckets) return

    const needed = buckets.size + incomingKeys - maxBuckets
    let removed = 0

    // Evict oldest per-client buckets first so global daily caps stay intact.
    for (const key of buckets.keys()) {
      if (key.includes(":g:")) continue
      buckets.delete(key)
      removed += 1
      if (removed >= needed) return
    }

    for (const key of buckets.keys()) {
      buckets.delete(key)
      removed += 1
      if (removed >= needed) return
    }
  }

  return {
    async consume(req: AiRateLimitStoreRequest): Promise<AiRateLimitDecision> {
      const { hasGlobal, globalWindowSeconds } = validateStoreRequest(req)

      const nowSec = Math.floor((req.nowMs ?? nowFn()) / 1000)
      const clientWindowStart = Math.floor(nowSec / req.clientWindowSeconds) * req.clientWindowSeconds
      const clientRetryAfter = Math.max(1, clientWindowStart + req.clientWindowSeconds - nowSec)
      const clientCount = readActiveCount(req.clientBucket, clientWindowStart, req.clientWindowSeconds)

      // 1. Check client limit FIRST (never burns global budget on client rejection).
      if (clientCount >= req.clientLimit) {
        return {
          allowed: false,
          scope: "client",
          remaining: 0,
          retryAfterSeconds: clientRetryAfter,
        }
      }

      if (hasGlobal) {
        const globalBucket = req.globalBucket!
        const globalLimit = req.globalLimit!
        const globalWindowStart = Math.floor(nowSec / globalWindowSeconds) * globalWindowSeconds
        const globalRetryAfter = Math.max(1, globalWindowStart + globalWindowSeconds - nowSec)
        const globalCount = readActiveCount(globalBucket, globalWindowStart, globalWindowSeconds)

        // 2. Check global daily cap SECOND (never burns client budget on global rejection).
        if (globalCount >= globalLimit) {
          return {
            allowed: false,
            scope: "global",
            remaining: 0,
            retryAfterSeconds: globalRetryAfter,
          }
        }

        if (req.dryRun) {
          return {
            allowed: true,
            scope: "ok",
            remaining: Math.min(Math.max(0, req.clientLimit - clientCount), Math.max(0, globalLimit - globalCount)),
            retryAfterSeconds: 0,
          }
        }

        const incoming = (buckets.has(req.clientBucket) ? 0 : 1) + (buckets.has(globalBucket) ? 0 : 1)
        ensureCapacity(nowSec, incoming)

        const nextClientCount = clientCount + 1
        const nextGlobalCount = globalCount + 1

        buckets.delete(req.clientBucket)
        buckets.set(req.clientBucket, {
          windowStartSec: clientWindowStart,
          windowSeconds: req.clientWindowSeconds,
          count: nextClientCount,
        })

        buckets.delete(globalBucket)
        buckets.set(globalBucket, {
          windowStartSec: globalWindowStart,
          windowSeconds: globalWindowSeconds,
          count: nextGlobalCount,
        })

        return {
          allowed: true,
          scope: "ok",
          remaining: Math.min(
            Math.max(0, req.clientLimit - nextClientCount),
            Math.max(0, globalLimit - nextGlobalCount)
          ),
          retryAfterSeconds: 0,
        }
      }

      if (req.dryRun) {
        return {
          allowed: true,
          scope: "ok",
          remaining: Math.max(0, req.clientLimit - clientCount),
          retryAfterSeconds: 0,
        }
      }

      if (!buckets.has(req.clientBucket)) {
        ensureCapacity(nowSec, 1)
      }

      const nextClientCount = clientCount + 1
      buckets.delete(req.clientBucket)
      buckets.set(req.clientBucket, {
        windowStartSec: clientWindowStart,
        windowSeconds: req.clientWindowSeconds,
        count: nextClientCount,
      })

      return {
        allowed: true,
        scope: "ok",
        remaining: Math.max(0, req.clientLimit - nextClientCount),
        retryAfterSeconds: 0,
      }
    },

    size(): number {
      return buckets.size
    },

    clear(): void {
      buckets.clear()
    },
  }
}

function parseRpcDecisionRow(data: unknown): AiRateLimitDecision | null {
  const row = Array.isArray(data) ? data[0] : data
  if (!row || typeof row !== "object") return null

  const candidate = row as Record<string, unknown>
  const { allowed, scope, remaining, retry_after_seconds } = candidate

  if (
    typeof allowed !== "boolean" ||
    typeof scope !== "string" ||
    typeof remaining !== "number" ||
    !Number.isFinite(remaining) ||
    typeof retry_after_seconds !== "number" ||
    !Number.isFinite(retry_after_seconds)
  ) {
    return null
  }

  if (allowed && scope === "ok") {
    return {
      allowed: true,
      scope: "ok",
      remaining: Math.max(0, Math.trunc(remaining)),
      retryAfterSeconds: 0,
    }
  }

  if (!allowed && (scope === "client" || scope === "global")) {
    return {
      allowed: false,
      scope,
      remaining: 0,
      retryAfterSeconds: Math.max(1, Math.ceil(retry_after_seconds)),
    }
  }

  return null
}

async function defaultSupabaseClientFactory(): Promise<SupabaseRpcClientLike> {
  // Dynamic import avoids breaking unrelated unit test files that partially mock
  // `@/lib/supabase` with only `{ dbAs }` while importing `@/server/ai-screening`.
  const mod = await import("@/lib/supabase")
  if (typeof mod.dbService !== "function") {
    throw new Error("dbService is not available")
  }
  return mod.dbService()
}

/**
 * Durable Supabase-backed AI rate-limit store calling `give.consume_ai_rate_limit`
 * via `dbService().rpc(...)`. Returns `store_unavailable` on any RPC or network error.
 */
export function createSupabaseAiRateLimitStore(options?: {
  clientFactory?: () => Promise<SupabaseRpcClientLike> | SupabaseRpcClientLike
}): AiRateLimitStore {
  const clientFactory = options?.clientFactory ?? defaultSupabaseClientFactory

  return {
    async consume(req: AiRateLimitStoreRequest): Promise<AiRateLimitDecision> {
      const { hasGlobal, globalWindowSeconds } = validateStoreRequest(req)

      try {
        const client = await clientFactory()
        const { data, error } = await client.rpc("consume_ai_rate_limit", {
          p_client_bucket: req.clientBucket,
          p_client_limit: req.clientLimit,
          p_client_window_seconds: req.clientWindowSeconds,
          p_global_bucket: hasGlobal ? req.globalBucket! : null,
          p_global_limit: hasGlobal ? req.globalLimit! : null,
          p_global_window_seconds: globalWindowSeconds,
          p_dry_run: Boolean(req.dryRun),
        })

        if (error) {
          console.error("ai rate limit: rpc failed", {
            code: error.code ?? "unknown",
            dryRun: Boolean(req.dryRun),
          })
          return STORE_UNAVAILABLE_DECISION
        }

        const parsed = parseRpcDecisionRow(data)
        if (!parsed) {
          console.error("ai rate limit: unexpected rpc response shape", {
            dryRun: Boolean(req.dryRun),
          })
          return STORE_UNAVAILABLE_DECISION
        }

        return parsed
      } catch {
        console.error("ai rate limit: rpc threw unexpectedly", {
          dryRun: Boolean(req.dryRun),
        })
        return STORE_UNAVAILABLE_DECISION
      }
    },
  }
}

const defaultInMemoryStore = createInMemoryAiRateLimitStore()
const defaultSupabaseStore = createSupabaseAiRateLimitStore()
let testStoreOverride: AiRateLimitStore | null = null

/** Overrides the active AI rate-limit store in unit tests (pass `null` to restore default). */
export function setAiRateLimitStoreForTests(store: AiRateLimitStore | null): void {
  testStoreOverride = store
}

/** Clears the default local/test in-memory AI rate-limit store. */
export function resetDefaultInMemoryAiRateLimitStoreForTests(): void {
  defaultInMemoryStore.clear()
}

/** Returns the current bucket count in the default local/test in-memory store. */
export function getDefaultInMemoryAiRateLimitStoreBucketCountForTests(): number {
  return defaultInMemoryStore.size()
}

function isDeployedVercelEnv(env: Readonly<Record<string, string | undefined>>): boolean {
  return env.VERCEL_ENV === "production" || env.VERCEL_ENV === "preview"
}

function hasServiceRoleCredentials(env: Readonly<Record<string, string | undefined>>): boolean {
  return Boolean(env.NEXT_PUBLIC_SUPABASE_URL?.trim() && env.SUPABASE_SERVICE_ROLE_KEY?.trim())
}

function isUnitTestEnv(env: Readonly<Record<string, string | undefined>>): boolean {
  return Boolean(env.VITEST || env.NODE_ENV === "test")
}

/**
 * Atomically checks and consumes an AI rate-limit slot (both per-client and
 * optional global daily cap) against the durable cross-instance store.
 *
 * Fail-closed guarantee:
 * - In Vercel `production` / `preview`, missing `SUPABASE_SERVICE_ROLE_KEY` or
 *   RPC errors fail closed (`scope: "store_unavailable"`, `retryAfterSeconds: 60`)
 *   when `failClosedOnStoreError` is true (default).
 * - In local dev / unit tests (where `VERCEL_ENV` is unset), falls back cleanly
 *   to the bounded in-memory store unless a custom/test store is injected.
 */
export async function consumeAiRateLimit(params: ConsumeAiRateLimitParams): Promise<AiRateLimitDecision> {
  const env = params.env ?? process.env
  const failClosedOnStoreError = params.failClosedOnStoreError ?? true

  if (env.VERCEL_ENV === "production" && !env.GIVE_RATE_LIMIT_SECRET?.trim()) {
    console.error("ai rate limit: GIVE_RATE_LIMIT_SECRET is missing in production", {
      endpoint: sanitizeEndpointSlug(params.endpoint),
    })
    if (failClosedOnStoreError) {
      return STORE_UNAVAILABLE_DECISION
    }
  }

  const clientBucket = buildAiClientRateLimitBucket(params.endpoint, params.clientKey, env)
  const hasGlobalCap = typeof params.globalDailyCap === "number" && params.globalDailyCap > 0
  const globalBucket = hasGlobalCap ? (params.globalBucket ?? buildAiGlobalDailyBucket(params.endpoint)) : null

  const storeRequest: AiRateLimitStoreRequest = {
    clientBucket,
    clientLimit: params.clientLimit,
    clientWindowSeconds: params.clientWindowSeconds,
    globalBucket,
    globalLimit: hasGlobalCap ? params.globalDailyCap! : null,
    globalWindowSeconds: params.globalWindowSeconds ?? AI_DAILY_WINDOW_SECONDS,
    dryRun: params.dryRun,
    nowMs: params.nowMs,
  }

  const deployed = isDeployedVercelEnv(env)
  let activeStore: AiRateLimitStore

  if (params.store) {
    activeStore = params.store
  } else if (testStoreOverride) {
    activeStore = testStoreOverride
  } else if (deployed) {
    if (!hasServiceRoleCredentials(env)) {
      console.error("ai rate limit: missing service-role credentials in deployed environment", {
        vercelEnv: env.VERCEL_ENV,
        endpoint: sanitizeEndpointSlug(params.endpoint),
      })
      if (failClosedOnStoreError) {
        return STORE_UNAVAILABLE_DECISION
      }
      activeStore = defaultInMemoryStore
    } else {
      activeStore = defaultSupabaseStore
    }
  } else if (hasServiceRoleCredentials(env) && !isUnitTestEnv(env)) {
    activeStore = defaultSupabaseStore
  } else {
    activeStore = defaultInMemoryStore
  }

  try {
    const decision = await activeStore.consume(storeRequest)
    if (!decision.allowed && decision.scope === "store_unavailable") {
      if (failClosedOnStoreError && (deployed || activeStore !== defaultSupabaseStore)) {
        return decision
      }
      if (!failClosedOnStoreError || !deployed) {
        return defaultInMemoryStore.consume(storeRequest)
      }
    }
    return decision
  } catch {
    console.error("ai rate limit: store execution threw", {
      endpoint: sanitizeEndpointSlug(params.endpoint),
      deployed,
    })
    if (failClosedOnStoreError) {
      return STORE_UNAVAILABLE_DECISION
    }
    return defaultInMemoryStore.consume(storeRequest)
  }
}

/**
 * Read-only pre-check (`p_dry_run = true`) that reports whether a request would
 * pass both per-client and global caps without incrementing counters.
 */
export async function checkAiRateLimitDryRun(
  params: Omit<ConsumeAiRateLimitParams, "dryRun">
): Promise<AiRateLimitDecision> {
  return consumeAiRateLimit({ ...params, dryRun: true })
}
