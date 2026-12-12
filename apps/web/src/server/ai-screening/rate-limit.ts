import "server-only"

import { createHmac, randomBytes } from "node:crypto"

import type { ScreeningSurface } from "@/lib/ai-screening/types"
import { clientAddress } from "@/server/contributions"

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

// Fallback secret for local/test runs where GIVE_RATE_LIMIT_SECRET is unset.
// Rotates on cold start and is never persisted or logged.
const EPHEMERAL_FALLBACK_KEY = randomBytes(32)

// Sliding-window timestamps (ms) per hashed bucket key. Insertion order tracks
// recency because active keys are deleted and re-inserted on updates.
const buckets = new Map<string, { timestamps: number[]; windowMs: number }>()

function resolveSecret(override?: string): string | Buffer {
  const configured = override?.trim() || process.env.GIVE_RATE_LIMIT_SECRET?.trim()
  return configured ? configured : EPHEMERAL_FALLBACK_KEY
}

function hmacKey(surface: ScreeningSurface, rawIdentity: string, secret: string | Buffer): string {
  return createHmac("sha256", secret).update(`give:ai-screening-rate:${surface}:${rawIdentity}`).digest("base64url")
}

function pruneExpiredBuckets(now: number): void {
  for (const [key, entry] of buckets) {
    const cutoff = now - entry.windowMs
    const latest = entry.timestamps[entry.timestamps.length - 1]
    if (latest === undefined || latest <= cutoff) {
      buckets.delete(key)
    }
  }
}

function ensureCapacity(now: number): void {
  if (buckets.size < SCREENING_RATE_LIMIT_MAX_BUCKETS) return
  pruneExpiredBuckets(now)
  if (buckets.size < SCREENING_RATE_LIMIT_MAX_BUCKETS) return
  const excess = buckets.size - SCREENING_RATE_LIMIT_MAX_BUCKETS + 1
  let removed = 0
  for (const oldestKey of buckets.keys()) {
    buckets.delete(oldestKey)
    removed += 1
    if (removed >= excess) break
  }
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

  const headers = options.headers
  let normalizedIp: string | null = null
  if (headers) {
    const vercelFirst = headers.get("x-vercel-forwarded-for")?.split(",")[0] ?? null
    normalizedIp =
      (vercelFirst ? clientAddress({ get: (name) => (name === "x-real-ip" ? vercelFirst : null) }) : null) ??
      clientAddress(headers)
  }
  return hmacKey(surface, `ip:${normalizedIp ?? "unknown"}`, secret)
}

export type ScreeningRateLimitResult =
  { allowed: true; remaining: number; limit: number } | { allowed: false; retryAfterSeconds: number; limit: number }

/**
 * Sliding-window rate limit for AI screening endpoints, bounded to
 * `SCREENING_RATE_LIMIT_MAX_BUCKETS` (10,000) in process memory.
 */
export function checkScreeningRateLimit(
  surface: ScreeningSurface,
  clientKey: string,
  now = Date.now()
): ScreeningRateLimitResult {
  const policy = SCREENING_RATE_LIMIT_POLICIES[surface]
  const bucketKey = `${surface}:${clientKey}`
  const cutoff = now - policy.windowMs
  const existing = buckets.get(bucketKey)
  const active = existing ? existing.timestamps.filter((timestamp) => timestamp > cutoff) : []

  if (active.length >= policy.limit) {
    buckets.delete(bucketKey)
    buckets.set(bucketKey, { timestamps: active, windowMs: policy.windowMs })
    const oldestActive = active[0]
    const retryAfterSeconds = Math.max(1, Math.ceil((oldestActive + policy.windowMs - now) / 1000))
    return { allowed: false, retryAfterSeconds, limit: policy.limit }
  }

  if (existing) {
    buckets.delete(bucketKey)
  } else {
    ensureCapacity(now)
  }

  active.push(now)
  buckets.set(bucketKey, { timestamps: active, windowMs: policy.windowMs })
  return { allowed: true, remaining: policy.limit - active.length, limit: policy.limit }
}

/** Returns the current in-memory bucket count (for tests). */
export function getScreeningRateLimitBucketCountForTest(): number {
  return buckets.size
}

/** Clears in-memory rate-limit buckets (for tests). */
export function resetScreeningRateLimitForTest(): void {
  buckets.clear()
}
