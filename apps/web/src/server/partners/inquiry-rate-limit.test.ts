import { beforeEach, describe, expect, it, vi } from "vitest"

vi.mock("server-only", () => ({}))

import {
  checkPartnerInquiryRateLimit,
  derivePartnerInquiryClientKey,
  getPartnerInquiryRateLimitBucketCountForTest,
  PARTNER_INQUIRY_MAX_BUCKETS,
  PARTNER_INQUIRY_RATE_LIMIT,
  PARTNER_INQUIRY_WINDOW_MS,
  resetPartnerInquiryRateLimitForTest,
} from "./inquiry-rate-limit"

beforeEach(() => {
  resetPartnerInquiryRateLimitForTest()
})

describe("partner inquiry rate limiting", () => {
  it("hashes normalized client IP via HMAC-SHA256 without exposing raw IP", () => {
    const keyVercel = derivePartnerInquiryClientKey(
      new Headers({ "x-vercel-forwarded-for": "203.0.113.42, 10.0.0.1" }),
      "test-secret-key"
    )
    const keyRealIp = derivePartnerInquiryClientKey(new Headers({ "x-real-ip": "203.0.113.42" }), "test-secret-key")
    const keyDifferentIp = derivePartnerInquiryClientKey(
      new Headers({ "x-real-ip": "198.51.100.8" }),
      "test-secret-key"
    )
    const keyDifferentSecret = derivePartnerInquiryClientKey(
      new Headers({ "x-real-ip": "203.0.113.42" }),
      "another-secret-key"
    )

    expect(keyVercel).toBe(keyRealIp)
    expect(keyVercel).not.toBe(keyDifferentIp)
    expect(keyVercel).not.toBe(keyDifferentSecret)
    expect(keyVercel).not.toContain("203.0.113.42")
    expect(keyVercel.length).toBeGreaterThan(20)
  })

  it("groups IPv6 addresses by /64 prefix and normalizes IPv4-mapped IPv6", () => {
    const v6a = derivePartnerInquiryClientKey(new Headers({ "x-real-ip": "2001:db8:abcd:1234::1" }), "secret")
    const v6b = derivePartnerInquiryClientKey(new Headers({ "x-real-ip": "2001:db8:abcd:1234:ffff::42" }), "secret")
    const v6Other = derivePartnerInquiryClientKey(new Headers({ "x-real-ip": "2001:db8:abcd:5678::1" }), "secret")
    expect(v6a).toBe(v6b)
    expect(v6a).not.toBe(v6Other)

    const v4 = derivePartnerInquiryClientKey(new Headers({ "x-real-ip": "203.0.113.42" }), "secret")
    const v4Mapped = derivePartnerInquiryClientKey(new Headers({ "x-real-ip": "::ffff:203.0.113.42" }), "secret")
    expect(v4Mapped).toBe(v4)
  })

  it("enforces a sliding window of 5 requests per 15 minutes per client", () => {
    const client = derivePartnerInquiryClientKey(new Headers({ "x-real-ip": "203.0.113.10" }), "secret")
    const t0 = 1_700_000_000_000

    // Spread 5 requests across 4 minutes (at t0, t0+1m, t0+2m, t0+3m, t0+4m).
    for (let i = 0; i < PARTNER_INQUIRY_RATE_LIMIT; i++) {
      const res = checkPartnerInquiryRateLimit(client, t0 + i * 60_000)
      expect(res).toEqual({ allowed: true, remaining: PARTNER_INQUIRY_RATE_LIMIT - 1 - i })
    }

    // 6th request at t0+5m is blocked; retryAfterSeconds reflects oldest slot expiry (t0 + 15m).
    const blocked = checkPartnerInquiryRateLimit(client, t0 + 5 * 60_000)
    expect(blocked.allowed).toBe(false)
    if (!blocked.allowed) {
      expect(blocked.retryAfterSeconds).toBe(10 * 60)
    }

    // Sliding window: as soon as the first request (t0) falls outside 15 minutes, 1 slot opens.
    const reopened = checkPartnerInquiryRateLimit(client, t0 + PARTNER_INQUIRY_WINDOW_MS + 1)
    expect(reopened).toEqual({ allowed: true, remaining: 0 })

    // Immediately requesting again is blocked until the 2nd request (t0 + 1m) expires.
    const blockedAgain = checkPartnerInquiryRateLimit(client, t0 + PARTNER_INQUIRY_WINDOW_MS + 1_000)
    expect(blockedAgain.allowed).toBe(false)
  })

  it("keeps the in-memory bucket map bounded under distributed floods", () => {
    const t0 = 1_700_000_000_000
    for (let i = 0; i < PARTNER_INQUIRY_MAX_BUCKETS + 50; i++) {
      checkPartnerInquiryRateLimit(`flood-key-${i}`, t0)
    }
    expect(getPartnerInquiryRateLimitBucketCountForTest()).toBeLessThanOrEqual(PARTNER_INQUIRY_MAX_BUCKETS)
  })
})
