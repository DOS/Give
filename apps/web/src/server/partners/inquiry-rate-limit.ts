import "server-only"

import { createHmac, randomBytes } from "node:crypto"

import { clientAddress } from "@/server/contributions"

export const PARTNER_INQUIRY_RATE_LIMIT = 5
export const PARTNER_INQUIRY_WINDOW_MS = 15 * 60 * 1000
export const PARTNER_INQUIRY_MAX_BUCKETS = 10_000

// Fallback secret for local/test runs where GIVE_RATE_LIMIT_SECRET is unset.
// Rotates on cold start and is never persisted or logged.
const EPHEMERAL_FALLBACK_KEY = randomBytes(32)

// Sliding-window timestamps (ms) per hashed client key. Insertion order tracks
// recency because active keys are deleted and re-inserted on updates.
const buckets = new Map<string, number[]>()

function resolveSecret(override?: string): string | Buffer {
  const configured = override?.trim() || process.env.GIVE_RATE_LIMIT_SECRET?.trim()
  return configured ? configured : EPHEMERAL_FALLBACK_KEY
}

function hashClientAddress(address: string, secret: string | Buffer): string {
  return createHmac("sha256", secret).update(`give:partner-inquiry-rate:${address}`).digest("base64url")
}

function pruneExpiredBuckets(now: number): void {
  const cutoff = now - PARTNER_INQUIRY_WINDOW_MS
  for (const [key, timestamps] of buckets) {
    const latest = timestamps[timestamps.length - 1]
    if (latest === undefined || latest <= cutoff) {
      buckets.delete(key)
    }
  }
}

function ensureCapacity(now: number): void {
  if (buckets.size < PARTNER_INQUIRY_MAX_BUCKETS) return
  pruneExpiredBuckets(now)
  if (buckets.size < PARTNER_INQUIRY_MAX_BUCKETS) return
  const excess = buckets.size - PARTNER_INQUIRY_MAX_BUCKETS + 1
  let removed = 0
  for (const oldestKey of buckets.keys()) {
    buckets.delete(oldestKey)
    removed += 1
    if (removed >= excess) break
  }
}

/**
 * Derives a privacy-preserving, HMAC-SHA256 rate-limit key from proxy headers.
 * Normalizes IPv4, IPv6 `/64`, and IPv4-mapped IPv6 via `clientAddress`
 * (preferring `x-vercel-forwarded-for` first) so raw IPs are never stored.
 */
export function derivePartnerInquiryClientKey(headers: Pick<Headers, "get">, secretOverride?: string): string {
  const vercelFirst = headers.get("x-vercel-forwarded-for")?.split(",")[0] ?? null
  const normalized =
    (vercelFirst ? clientAddress({ get: (name) => (name === "x-real-ip" ? vercelFirst : null) }) : null) ??
    clientAddress(headers)
  return hashClientAddress(normalized ?? "unknown", resolveSecret(secretOverride))
}

export type PartnerInquiryRateLimitResult =
  { allowed: true; remaining: number } | { allowed: false; retryAfterSeconds: number }

/**
 * Sliding-window IP rate limit: at most 5 inquiries per 15 minutes per client
 * key, bounded to `PARTNER_INQUIRY_MAX_BUCKETS` in process memory.
 */
export function checkPartnerInquiryRateLimit(clientKey: string, now = Date.now()): PartnerInquiryRateLimitResult {
  const cutoff = now - PARTNER_INQUIRY_WINDOW_MS
  const existing = buckets.get(clientKey)
  const active = existing ? existing.filter((timestamp) => timestamp > cutoff) : []

  if (active.length >= PARTNER_INQUIRY_RATE_LIMIT) {
    // Refresh recency while keeping only active timestamps.
    buckets.delete(clientKey)
    buckets.set(clientKey, active)
    const oldestActive = active[0]
    const retryAfterSeconds = Math.max(1, Math.ceil((oldestActive + PARTNER_INQUIRY_WINDOW_MS - now) / 1000))
    return { allowed: false, retryAfterSeconds }
  }

  if (existing) {
    buckets.delete(clientKey)
  } else {
    ensureCapacity(now)
  }

  active.push(now)
  buckets.set(clientKey, active)
  return { allowed: true, remaining: PARTNER_INQUIRY_RATE_LIMIT - active.length }
}

/** Returns the current in-memory bucket count (for tests). */
export function getPartnerInquiryRateLimitBucketCountForTest(): number {
  return buckets.size
}

/** Clears in-memory rate-limit buckets (for tests). */
export function resetPartnerInquiryRateLimitForTest(): void {
  buckets.clear()
}
