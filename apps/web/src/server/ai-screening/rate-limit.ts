import "server-only"

import { createHmac, randomBytes } from "node:crypto"

import type { ScreeningSurface } from "@/lib/ai-screening/types"
import {
  AI_DAILY_CAP_DEFAULTS,
  AI_DAILY_CAP_ENV_KEYS,
  consumeAiRateLimit,
  extractAiRateLimitClientIp,
  getDefaultInMemoryAiRateLimitStoreBucketCountForTests,
  resetDefaultInMemoryAiRateLimitStoreForTests,
  resolveAiDailyCap,
  type AiRateLimitStore,
} from "@/server/rate-limit/ai-rate-limit"

export const SCREENING_RATE_LIMIT_MAX_BUCKETS = 10_000

export interface ScreeningRateLimitPolicy {
  limit: number
  windowMs: number
}

export const SCREENING_RATE_LIMIT_POLICIES: Readonly<Record<ScreeningSurface, ScreeningRateLimitPolicy>> = {
  public: { limit: 6, windowMs: 15 * 60 * 1000 }, // 6 / 15 min
  organizer: { limit: 10, windowMs: 60 * 60 * 1000 }, // 10 / hour
  admin: { limit: 60, windowMs: 60 * 60 * 1000 }, // 60 / hour
}

const SURFACE_ENDPOINT_SLUGS: Readonly<Record<ScreeningSurface, string>> = {
  public: "public_screening",
  organizer: "organizer_screening",
  admin: "admin_screening",
}

// Fallback secret for local/test runs where GIVE_RATE_LIMIT_SECRET is unset.
// Rotates on cold start and is never persisted or logged.
const EPHEMERAL_FALLBACK_KEY = randomBytes(32)

function resolveSecret(override?: string): string | Buffer {
  const configured = override?.trim() || process.env.GIVE_RATE_LIMIT_SECRET?.trim()
  return configured ? configured : EPHEMERAL_FALLBACK_KEY
}

function hmacKey(surface: ScreeningSurface, rawIdentity: string, secret: string | Buffer): string {
  return createHmac("sha256", secret).update(`give:ai-screening-rate:${surface}:${rawIdentity}`).digest("base64url")
}

/**
 * Derives a privacy-preserving, HMAC-SHA256 rate-limit key for the given
 * screening surface. Uses `userId` when authenticated on `organizer`/`admin`
 * surfaces, or normalized proxy IP headers (`x-vercel-forwarded-for` first)
 * so raw IP addresses are never stored or logged.
 */
export function deriveScreeningRateLimitKey(
  surface: ScreeningSurface,
  options: {
    headers?: Pick<Headers, "get">
    userId?: string | null
    secretOverride?: string
  } = {}
): string {
  const secret = resolveSecret(options.secretOverride)
  if (options.userId?.trim()) {
    return hmacKey(surface, `user:${options.userId.trim()}`, secret)
  }

  const normalizedIp = options.headers ? extractAiRateLimitClientIp(options.headers) : "unknown"
  return hmacKey(surface, `ip:${normalizedIp}`, secret)
}

export interface ScreeningRateLimitCheckOptions {
  nowMs?: number
  env?: Readonly<Record<string, string | undefined>>
  store?: AiRateLimitStore
  includeGlobalCap?: boolean
}

export type ScreeningRateLimitResult =
  | { allowed: true; remaining: number; limit: number }
  | {
      allowed: false
      scope: "client" | "global" | "store_unavailable"
      retryAfterSeconds: number
      limit: number
    }

/**
 * Durable cross-instance rate limit for AI screening surfaces backed by
 * `consumeAiRateLimit`. The anonymous `public` surface enforces both per-IP
 * (6 / 15 min) and global daily caps (`GIVE_AI_DAILY_CAP_PUBLIC_SCREENING`)
 * and fails closed if the durable store is unavailable in deployed environments.
 */
export async function checkScreeningRateLimit(
  surface: ScreeningSurface,
  clientKey: string,
  nowOrOptions?: number | ScreeningRateLimitCheckOptions
): Promise<ScreeningRateLimitResult> {
  const options: ScreeningRateLimitCheckOptions =
    typeof nowOrOptions === "number" ? { nowMs: nowOrOptions } : (nowOrOptions ?? {})
  const env = options.env ?? process.env
  const policy = SCREENING_RATE_LIMIT_POLICIES[surface]
  const windowSeconds = Math.max(1, Math.round(policy.windowMs / 1000))
  const isPublic = surface === "public"

  const globalDailyCap =
    isPublic && options.includeGlobalCap !== false
      ? resolveAiDailyCap(AI_DAILY_CAP_ENV_KEYS.publicScreening, AI_DAILY_CAP_DEFAULTS.publicScreening, env)
      : null

  const decision = await consumeAiRateLimit({
    endpoint: SURFACE_ENDPOINT_SLUGS[surface],
    clientKey,
    clientLimit: policy.limit,
    clientWindowSeconds: windowSeconds,
    globalDailyCap,
    failClosedOnStoreError: isPublic,
    nowMs: options.nowMs,
    env,
    store: options.store,
  })

  if (!decision.allowed) {
    return {
      allowed: false,
      scope: decision.scope,
      retryAfterSeconds: decision.retryAfterSeconds,
      limit: policy.limit,
    }
  }

  return {
    allowed: true,
    remaining: decision.remaining,
    limit: policy.limit,
  }
}

/** Returns the current in-memory fallback bucket count (for tests). */
export function getScreeningRateLimitBucketCountForTest(): number {
  return getDefaultInMemoryAiRateLimitStoreBucketCountForTests()
}

/** Clears the local/test in-memory rate-limit store (for tests). */
export function resetScreeningRateLimitForTest(): void {
  resetDefaultInMemoryAiRateLimitStoreForTests()
}
