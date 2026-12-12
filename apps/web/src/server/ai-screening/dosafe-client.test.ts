import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import {
  buildDosafeAuthHeaders,
  checkDosafeEntity,
  checkDosafeUrl,
  DEFAULT_DOSAFE_API_BASE_URL,
  formatDosafeBankAccountEntityId,
  maskDosafeEntityId,
  resolveDosafeBaseUrl,
} from "./dosafe-client"

const ORIGINAL_ENV = {
  DOSAFE_API_BASE_URL: process.env.DOSAFE_API_BASE_URL,
  DOSAFE_INTERNAL_API_KEY: process.env.DOSAFE_INTERNAL_API_KEY,
  DOSAFE_API_KEY: process.env.DOSAFE_API_KEY,
}

beforeEach(() => {
  delete process.env.DOSAFE_API_BASE_URL
  delete process.env.DOSAFE_INTERNAL_API_KEY
  delete process.env.DOSAFE_API_KEY
})

afterEach(() => {
  for (const [k, v] of Object.entries(ORIGINAL_ENV)) {
    if (v === undefined) delete process.env[k]
    else process.env[k] = v
  }
  vi.restoreAllMocks()
})

describe("dosafe-client", () => {
  it("validates DOSAFE_API_BASE_URL strictly against SSRF hosts", () => {
    expect(resolveDosafeBaseUrl()).toBe(DEFAULT_DOSAFE_API_BASE_URL)
    expect(resolveDosafeBaseUrl("https://api.dos.ai/v1/dosafe/")).toBe("https://api.dos.ai/v1/dosafe")
    expect(resolveDosafeBaseUrl("https://staging-api.dos.ai/v1/dosafe")).toBe("https://staging-api.dos.ai/v1/dosafe")
    expect(resolveDosafeBaseUrl("https://dos.ai/v1/dosafe")).toBe("https://dos.ai/v1/dosafe")

    // SSRF / protocol / credential / lookalike host rejections
    expect(resolveDosafeBaseUrl("http://api.dos.ai/v1/dosafe")).toBeNull()
    expect(resolveDosafeBaseUrl("https://evil-dos.ai/v1/dosafe")).toBeNull()
    expect(resolveDosafeBaseUrl("https://dos.ai.evil.com/v1/dosafe")).toBeNull()
    expect(resolveDosafeBaseUrl("https://169.254.169.254/latest/meta-data")).toBeNull()
    expect(resolveDosafeBaseUrl("https://user:pass@api.dos.ai/v1/dosafe")).toBeNull()
    expect(resolveDosafeBaseUrl("https://api.dos.ai:8443/v1/dosafe")).toBeNull()
    expect(resolveDosafeBaseUrl("https://api.dos.ai/v1/dosafe?foo=bar")).toBeNull()
  })

  it("prioritizes Bearer internal key -> X-Api-Key -> hashed web fallback headers", () => {
    process.env.DOSAFE_INTERNAL_API_KEY = "int-secret-1"
    process.env.DOSAFE_API_KEY = "dsk_partner_1"
    expect(buildDosafeAuthHeaders("1.2.3.4")).toEqual({ Authorization: "Bearer int-secret-1" })

    delete process.env.DOSAFE_INTERNAL_API_KEY
    expect(buildDosafeAuthHeaders("1.2.3.4")).toEqual({ "X-Api-Key": "dsk_partner_1" })

    delete process.env.DOSAFE_API_KEY
    const fallback = buildDosafeAuthHeaders("1.2.3.4")
    expect(fallback["X-Client-Type"]).toBe("web")
    expect(fallback["X-Client-ID"]).toMatch(/^[a-f0-9]{32}$/)
    expect(fallback["X-Client-ID"]).not.toContain("1.2.3.4")
  })

  it("formats bank accounts and masks entity IDs for Decree 13/2023 safety", () => {
    expect(formatDosafeBankAccountEntityId("0011 0123 45678", undefined, "970436")).toBe("VCB:0011012345678")
    expect(formatDosafeBankAccountEntityId("1234-5678-90", "mb", undefined)).toBe("MB:1234567890")
    expect(formatDosafeBankAccountEntityId("9988776655")).toBe("9988776655")

    expect(maskDosafeEntityId("phone", "+84901234567")).toBe("****4567")
    expect(maskDosafeEntityId("bank_account", "VCB:0011012345678")).toBe("VCB:****5678")
    expect(maskDosafeEntityId("bank_account", "0011012345678")).toBe("****5678")
    expect(maskDosafeEntityId("email", "alice@example.com")).toBe("a***@example.com")
    expect(maskDosafeEntityId("url", "https://example.com/scam?token=secret")).toBe("example.com/scam")
  })

  it("sends POST /check with Bearer auth and returns a masked verdict", async () => {
    process.env.DOSAFE_INTERNAL_API_KEY = "internal-key"
    const mockFetch = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(
        JSON.stringify({
          entityType: "phone",
          entityId: "+84901234567",
          riskScore: 88,
          riskLevel: "high",
          flagged: true,
          signals: ["db_flagged_scam"],
          riskSignals: ["db_flagged_scam", "db_source_checkscam_vn"],
          categories: ["scam"],
          sources: ["checkscam_vn"],
          clusterLinked: true,
          summary: "Số điện thoại bị báo cáo lừa đảo.",
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      )
    )

    const result = await checkDosafeEntity("phone", "+84901234567", {
      skipWebSearch: true,
      fetchImpl: mockFetch,
    })

    expect(mockFetch).toHaveBeenCalledTimes(1)
    const [url, init] = mockFetch.mock.calls[0]
    expect(url).toBe("https://api.dos.ai/v1/dosafe/check")
    expect(init?.method).toBe("POST")
    expect((init?.headers as Record<string, string>).Authorization).toBe("Bearer internal-key")
    expect(JSON.parse(String(init?.body))).toEqual({
      entityType: "phone",
      entityId: "+84901234567",
      skipWebSearch: true,
    })

    expect(result.status).toBe("ok")
    if (result.status === "ok") {
      expect(result.verdict.entityIdMasked).toBe("****4567")
      expect(result.verdict.riskScore).toBe(88)
      expect(result.verdict.riskLevel).toBe("high")
      expect(result.verdict.flagged).toBe(true)
      expect(result.verdict.signals).toEqual(["db_flagged_scam", "db_source_checkscam_vn"])
      expect(result.verdict.clusterLinked).toBe(true)
    }
  })

  it("sends POST /url-check with X-Api-Key and handles 429, timeout, SSRF, and malformed JSON fail-open", async () => {
    process.env.DOSAFE_API_KEY = "dsk_live"

    // 200 OK
    const okFetch = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(
        JSON.stringify({
          entityType: "url",
          riskScore: 95,
          riskLevel: "critical",
          flagged: true,
          signals: ["db_flagged_phishing"],
          categories: ["phishing"],
          sources: ["phishing_database"],
        }),
        { status: 200 }
      )
    )
    const okRes = await checkDosafeUrl("https://evil.example/phish?key=123", { fetchImpl: okFetch })
    expect(okRes.status).toBe("ok")
    if (okRes.status === "ok") {
      expect(okRes.verdict.entityIdMasked).toBe("evil.example/phish")
      expect(okRes.verdict.riskLevel).toBe("critical")
    }
    expect((okFetch.mock.calls[0][1]?.headers as Record<string, string>)["X-Api-Key"]).toBe("dsk_live")

    // Non-HTTP URL skipped
    expect((await checkDosafeUrl("javascript:alert(1)", { fetchImpl: okFetch })).status).toBe("skipped")

    // 429 rate limited
    const rateLimitedFetch = vi.fn<typeof fetch>().mockResolvedValue(new Response("Too Many Requests", { status: 429 }))
    expect((await checkDosafeEntity("phone", "+84901234567", { fetchImpl: rateLimitedFetch })).status).toBe(
      "rate_limited"
    )

    // Timeout / network throw
    const timeoutFetch = vi.fn<typeof fetch>().mockRejectedValue(new DOMException("Timed out", "TimeoutError"))
    expect((await checkDosafeEntity("phone", "+84901234567", { fetchImpl: timeoutFetch })).status).toBe("unavailable")

    // Malformed JSON payload (fails Zod)
    const badJsonFetch = vi
      .fn<typeof fetch>()
      .mockResolvedValue(new Response(JSON.stringify({ riskScore: "not-a-number" }), { status: 200 }))
    expect((await checkDosafeEntity("phone", "+84901234567", { fetchImpl: badJsonFetch })).status).toBe("unavailable")

    // SSRF rejected before fetch is ever called
    const neverCalled = vi.fn<typeof fetch>()
    const ssrfRes = await checkDosafeEntity("phone", "+84901234567", {
      baseUrlOverride: "https://evil.com/v1/dosafe",
      fetchImpl: neverCalled,
    })
    expect(ssrfRes.status).toBe("unavailable")
    expect(neverCalled).not.toHaveBeenCalled()
  })

  it("rejects loopback, private, metadata, IPv6, bare single-label, and credentialed URLs without calling fetch", async () => {
    const neverCalled = vi.fn<typeof fetch>()
    const disallowedUrls = [
      "http://localhost:8080",
      "http://localhost./admin",
      "https://api.localhost/v1",
      "http://printer.local/status",
      "http://service.internal/secret",
      "http://metadata/computeMetadata/v1/",
      "http://127.0.0.1",
      "http://127.0.0.2:3000/path",
      "http://169.254.169.254/latest/meta-data",
      "http://10.0.0.1",
      "http://192.168.1.1/login",
      "http://172.16.0.5/internal",
      "http://172.31.255.254/",
      "http://100.64.0.1/",
      "http://100.127.255.1/",
      "http://0.0.0.0/",
      "http://[::1]",
      "http://[::ffff:127.0.0.1]/",
      "https://user:pass@example.com",
      "https://token@example.com/path",
    ]

    for (const url of disallowedUrls) {
      const res = await checkDosafeUrl(url, { fetchImpl: neverCalled })
      expect(res, `Expected ${url} to be skipped`).toEqual({ status: "skipped" })
    }
    expect(neverCalled).not.toHaveBeenCalled()
  })
})
