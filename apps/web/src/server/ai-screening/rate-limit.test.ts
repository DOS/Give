import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import {
  AI_DAILY_CAP_ENV_KEYS,
  createInMemoryAiRateLimitStore,
  setAiRateLimitStoreForTests,
} from "@/server/rate-limit/ai-rate-limit"

import {
  checkScreeningRateLimit,
  deriveScreeningRateLimitKey,
  getScreeningRateLimitBucketCountForTest,
  resetScreeningRateLimitForTest,
  SCREENING_RATE_LIMIT_MAX_BUCKETS,
  SCREENING_RATE_LIMIT_POLICIES,
} from "./rate-limit"

beforeEach(() => {
  setAiRateLimitStoreForTests(null)
  resetScreeningRateLimitForTest()
})

afterEach(() => {
  setAiRateLimitStoreForTests(null)
  resetScreeningRateLimitForTest()
  vi.restoreAllMocks()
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

  it("enforces 6/15min on public, 10/hr on organizer, and 60/hr on admin", async () => {
    const start = 1_700_000_000_000
    const pubKey = deriveScreeningRateLimitKey("public", {
      headers: new Headers({ "x-real-ip": "198.51.100.7" }),
      secretOverride: "s",
    })

    for (let i = 0; i < SCREENING_RATE_LIMIT_POLICIES.public.limit; i += 1) {
      const res = await checkScreeningRateLimit("public", pubKey, start + i * 1000)
      expect(res.allowed).toBe(true)
    }

    const blocked = await checkScreeningRateLimit("public", pubKey, start + 10_000)
    expect(blocked.allowed).toBe(false)
    if (!blocked.allowed) {
      expect(blocked.scope).toBe("client")
      expect(blocked.retryAfterSeconds).toBeGreaterThan(0)
    }

    // After 15 minutes window passes, allowed again
    const allowedAgain = await checkScreeningRateLimit("public", pubKey, start + 15 * 60 * 1000 + 1)
    expect(allowedAgain.allowed).toBe(true)

    // Organizer 10/hr
    const orgKey = deriveScreeningRateLimitKey("organizer", { userId: "user-1", secretOverride: "s" })
    for (let i = 0; i < 10; i += 1) {
      expect((await checkScreeningRateLimit("organizer", orgKey, start + i * 100)).allowed).toBe(true)
    }
    expect((await checkScreeningRateLimit("organizer", orgKey, start + 2000)).allowed).toBe(false)

    // Admin 60/hr
    const adminKey = deriveScreeningRateLimitKey("admin", { userId: "admin-1", secretOverride: "s" })
    for (let i = 0; i < 60; i += 1) {
      expect((await checkScreeningRateLimit("admin", adminKey, start + i * 10)).allowed).toBe(true)
    }
    expect((await checkScreeningRateLimit("admin", adminKey, start + 2000)).allowed).toBe(false)
  })

  it("enforces public global daily cap across distinct IPs and shared cross-instance stores", async () => {
    const sharedStore = createInMemoryAiRateLimitStore(() => 1_770_000_000_000)
    const env = {
      GIVE_RATE_LIMIT_SECRET: "shared-secret",
      [AI_DAILY_CAP_ENV_KEYS.publicScreening]: "2",
    }

    const r1 = await checkScreeningRateLimit("public", "ip-key-1", { env, store: sharedStore })
    const r2 = await checkScreeningRateLimit("public", "ip-key-2", { env, store: sharedStore })
    const r3 = await checkScreeningRateLimit("public", "ip-key-3", { env, store: sharedStore })

    expect(r1.allowed).toBe(true)
    expect(r2.allowed).toBe(true)
    expect(r3.allowed).toBe(false)
    if (!r3.allowed) {
      expect(r3.scope).toBe("global")
      expect(r3.retryAfterSeconds).toBeGreaterThan(0)
    }
  })

  it("fails closed for public screening in VERCEL_ENV=production when durable store is unavailable", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {})
    const res = await checkScreeningRateLimit("public", "ip-key-prod", {
      env: { VERCEL_ENV: "production", GIVE_RATE_LIMIT_SECRET: "prod-hmac-secret" },
    })
    expect(res.allowed).toBe(false)
    if (!res.allowed) {
      expect(res.scope).toBe("store_unavailable")
      expect(res.retryAfterSeconds).toBe(60)
    }
    expect(errorSpy).toHaveBeenCalled()
  })

  it("shares durable rate-limit state across instances for organizer and admin surfaces", async () => {
    const sharedStore = createInMemoryAiRateLimitStore(() => 1_770_000_000_000)
    const env = { GIVE_RATE_LIMIT_SECRET: "shared-screening-secret" }
    const orgKey = deriveScreeningRateLimitKey("organizer", { userId: "org-user-1", env })
    const adminKey = deriveScreeningRateLimitKey("admin", { userId: "admin-user-1", env })

    for (let i = 0; i < SCREENING_RATE_LIMIT_POLICIES.organizer.limit; i += 1) {
      expect((await checkScreeningRateLimit("organizer", orgKey, { env, store: sharedStore })).allowed).toBe(true)
    }
    const orgBlocked = await checkScreeningRateLimit("organizer", orgKey, { env, store: sharedStore })
    expect(orgBlocked.allowed).toBe(false)
    if (!orgBlocked.allowed) {
      expect(orgBlocked.scope).toBe("client")
      expect(orgBlocked.retryAfterSeconds).toBeGreaterThan(0)
    }

    // Admin surface uses its own isolated durable bucket on the same shared store
    const adminRes = await checkScreeningRateLimit("admin", adminKey, { env, store: sharedStore })
    expect(adminRes).toEqual({
      allowed: true,
      remaining: SCREENING_RATE_LIMIT_POLICIES.admin.limit - 1,
      limit: SCREENING_RATE_LIMIT_POLICIES.admin.limit,
    })
  })

  it("caps in-memory buckets at SCREENING_RATE_LIMIT_MAX_BUCKETS", async () => {
    const now = 1_700_000_000_000
    for (let i = 0; i < SCREENING_RATE_LIMIT_MAX_BUCKETS + 25; i += 1) {
      await checkScreeningRateLimit("organizer", `k-${i}`, now + i)
    }
    expect(getScreeningRateLimitBucketCountForTest()).toBeLessThanOrEqual(SCREENING_RATE_LIMIT_MAX_BUCKETS)
  })
})
