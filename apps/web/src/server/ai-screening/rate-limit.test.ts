import { beforeEach, describe, expect, it } from "vitest"

import {
  checkScreeningRateLimit,
  deriveScreeningRateLimitKey,
  getScreeningRateLimitBucketCountForTest,
  resetScreeningRateLimitForTest,
  SCREENING_RATE_LIMIT_MAX_BUCKETS,
  SCREENING_RATE_LIMIT_POLICIES,
} from "./rate-limit"

beforeEach(() => {
  resetScreeningRateLimitForTest()
})

describe("ai-screening/rate-limit", () => {
  it("hashes IP and user identities via HMAC-SHA256 without exposing raw IP", () => {
    const key1 = deriveScreeningRateLimitKey("public", {
      headers: new Headers({ "x-vercel-forwarded-for": "203.0.113.42, 10.0.0.1" }),
      secretOverride: "test-secret",
    })
    const key2 = deriveScreeningRateLimitKey("public", {
      headers: new Headers({ "x-vercel-forwarded-for": "203.0.113.42" }),
      secretOverride: "test-secret",
    })
    const keyOtherSurface = deriveScreeningRateLimitKey("organizer", {
      headers: new Headers({ "x-vercel-forwarded-for": "203.0.113.42" }),
      secretOverride: "test-secret",
    })

    expect(key1).toBe(key2)
    expect(key1).not.toBe(keyOtherSurface)
    expect(key1).not.toContain("203.0.113.42")
  })

  it("enforces 6/15min on public, 10/hr on organizer, and 60/hr on admin", () => {
    const start = 1_700_000_000_000
    const pubKey = deriveScreeningRateLimitKey("public", {
      headers: new Headers({ "x-real-ip": "198.51.100.7" }),
      secretOverride: "s",
    })

    for (let i = 0; i < SCREENING_RATE_LIMIT_POLICIES.public.limit; i += 1) {
      const res = checkScreeningRateLimit("public", pubKey, start + i * 1000)
      expect(res.allowed).toBe(true)
    }

    const blocked = checkScreeningRateLimit("public", pubKey, start + 10_000)
    expect(blocked.allowed).toBe(false)
    if (!blocked.allowed) {
      expect(blocked.retryAfterSeconds).toBeGreaterThan(0)
    }

    // After 15 minutes window passes, allowed again
    const allowedAgain = checkScreeningRateLimit("public", pubKey, start + 15 * 60 * 1000 + 1)
    expect(allowedAgain.allowed).toBe(true)

    // Organizer 10/hr
    const orgKey = deriveScreeningRateLimitKey("organizer", { userId: "user-1", secretOverride: "s" })
    for (let i = 0; i < 10; i += 1) {
      expect(checkScreeningRateLimit("organizer", orgKey, start + i * 100).allowed).toBe(true)
    }
    expect(checkScreeningRateLimit("organizer", orgKey, start + 2000).allowed).toBe(false)

    // Admin 60/hr
    const adminKey = deriveScreeningRateLimitKey("admin", { userId: "admin-1", secretOverride: "s" })
    for (let i = 0; i < 60; i += 1) {
      expect(checkScreeningRateLimit("admin", adminKey, start + i * 10).allowed).toBe(true)
    }
    expect(checkScreeningRateLimit("admin", adminKey, start + 2000).allowed).toBe(false)
  })

  it("caps in-memory buckets at SCREENING_RATE_LIMIT_MAX_BUCKETS", () => {
    const now = 1_700_000_000_000
    for (let i = 0; i < SCREENING_RATE_LIMIT_MAX_BUCKETS + 25; i += 1) {
      checkScreeningRateLimit("public", `k-${i}`, now + i)
    }
    expect(getScreeningRateLimitBucketCountForTest()).toBeLessThanOrEqual(SCREENING_RATE_LIMIT_MAX_BUCKETS)
  })
})
