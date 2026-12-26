import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import {
  buildDosafeAuthHeaders,
  checkDosafeEntity,
  checkDosafeUrl,
  DEFAULT_DOSAFE_API_BASE_URL,
  detectDosafeDocForgery,
  formatDosafeBankAccountEntityId,
  maskDosafeEntityId,
  resolveDosafeBaseUrl,
} from "./dosafe-client"

const JPEG_BYTES = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01])
const PNG_BYTES = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d])
const WEBP_BYTES = new Uint8Array([
  0x52, 0x49, 0x46, 0x46, 0x24, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50, 0x56, 0x50, 0x38, 0x20,
])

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
    expect(maskDosafeEntityId("url", "https://zalo.me/0903814275?ref=abc")).toBe("zalo.me/****4275")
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

  it("uploads JPEG/PNG/WebP via multipart FormData `file` to POST /detect-doc-forgery with Bearer auth", async () => {
    process.env.DOSAFE_INTERNAL_API_KEY = "doc-secret"
    const mockFetch = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(
        JSON.stringify({
          verdict: "PASS",
          final_score: 0.09,
          layer_scores: { classical: 0.1, vlm_semantic: 0.08 },
          extracted_fields: {
            id_number: "079090012345",
            amount: "2.500.000 VNĐ",
            receiving_account: "19034567890123",
          },
          reasons: ["Ảnh đồng nhất, chưa thấy dấu hiệu chỉnh sửa."],
          reasoning_vi: "Biên lai nguyên vẹn cho số tiền 2.500.000 VNĐ.",
          tamper_regions: [],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      )
    )

    const res = await detectDosafeDocForgery(
      { bytes: JPEG_BYTES, filename: "../../hacked receipt.jpg", mimeType: "image/jpeg" },
      { fetchImpl: mockFetch, clientIdSeed: "user-1" }
    )

    expect(mockFetch).toHaveBeenCalledTimes(1)
    const [url, init] = mockFetch.mock.calls[0]
    expect(url).toBe("https://api.dos.ai/v1/dosafe/detect-doc-forgery")
    expect(init?.method).toBe("POST")
    const headers = init?.headers as Record<string, string>
    expect(headers.Authorization).toBe("Bearer doc-secret")
    expect(headers.Accept).toBe("application/json")
    expect(headers["Content-Type"]).toBeUndefined()

    expect(init?.body).toBeInstanceOf(FormData)
    const sentFile = (init?.body as FormData).get("file")
    expect(sentFile).toBeInstanceOf(File)
    expect((sentFile as File).name).toBe("hacked-receipt.jpg")
    expect((sentFile as File).type).toBe("image/jpeg")

    expect(res.status).toBe("ok")
    if (res.status === "ok") {
      expect(res.result.verdict).toBe("PASS")
      expect(res.result.extractedHints.amountVnd).toBe("2500000")
      expect(res.result.extractedHints.accountLast4).toBe("0123")
      expect(JSON.stringify(res.result)).not.toContain("079090012345")
      expect(JSON.stringify(res.result)).not.toContain("19034567890123")
    }
  })

  it("accepts PNG and WebP magic bytes and returns REVIEW/REJECT verdicts", async () => {
    const mockFetch = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ verdict: "REVIEW", final_score: 0.52, reasons: ["Kiểm tra lại góc ảnh"] }), {
          status: 200,
        })
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            verdict: "REJECT",
            final_score: 0.94,
            tamper_regions: [{ x: 10, y: 20, w: 100, h: 40, score: 0.91 }],
          }),
          { status: 200 }
        )
      )

    const pngRes = await detectDosafeDocForgery(
      { bytes: PNG_BYTES, filename: "voucher.png", mimeType: "image/png" },
      { fetchImpl: mockFetch }
    )
    expect(pngRes.status).toBe("ok")
    if (pngRes.status === "ok") expect(pngRes.result.verdict).toBe("REVIEW")

    const webpRes = await detectDosafeDocForgery(
      { bytes: WEBP_BYTES, filename: "voucher.webp", mimeType: "image/webp" },
      { fetchImpl: mockFetch }
    )
    expect(webpRes.status).toBe("ok")
    if (webpRes.status === "ok") {
      expect(webpRes.result.verdict).toBe("REJECT")
      expect(webpRes.result.tamperRegions).toHaveLength(1)
    }
  })

  it("skips empty, oversized (>10 MB), and spoofed non-image bytes without calling fetch", async () => {
    const neverCalled = vi.fn<typeof fetch>()

    expect(
      await detectDosafeDocForgery(
        { bytes: new Uint8Array(0), filename: "empty.jpg", mimeType: "image/jpeg" },
        { fetchImpl: neverCalled }
      )
    ).toEqual({ status: "skipped" })

    const oversized = new Uint8Array(10 * 1024 * 1024 + 1)
    oversized.set(JPEG_BYTES, 0)
    expect(
      await detectDosafeDocForgery(
        { bytes: oversized, filename: "huge.jpg", mimeType: "image/jpeg" },
        { fetchImpl: neverCalled }
      )
    ).toEqual({ status: "skipped" })

    const svgSpoof = new TextEncoder().encode("<svg xmlns='http://www.w3.org/2000/svg'></svg>")
    expect(
      await detectDosafeDocForgery(
        { bytes: svgSpoof, filename: "spoof.jpg", mimeType: "image/jpeg" },
        { fetchImpl: neverCalled }
      )
    ).toEqual({ status: "skipped" })

    expect(neverCalled).not.toHaveBeenCalled()
  })

  it("degrades gracefully on 429, 5xx, timeout, malformed JSON, and SSRF baseUrl override", async () => {
    const rateLimitedFetch = vi.fn<typeof fetch>().mockResolvedValue(new Response("Too Many Requests", { status: 429 }))
    expect(
      await detectDosafeDocForgery(
        { bytes: JPEG_BYTES, filename: "r.jpg", mimeType: "image/jpeg" },
        { fetchImpl: rateLimitedFetch }
      )
    ).toEqual({ status: "rate_limited" })

    const serverErrFetch = vi.fn<typeof fetch>().mockResolvedValue(new Response("Error", { status: 502 }))
    expect(
      await detectDosafeDocForgery(
        { bytes: JPEG_BYTES, filename: "r.jpg", mimeType: "image/jpeg" },
        { fetchImpl: serverErrFetch }
      )
    ).toEqual({ status: "unavailable" })

    const timeoutFetch = vi.fn<typeof fetch>().mockRejectedValue(new DOMException("Timed out", "TimeoutError"))
    expect(
      await detectDosafeDocForgery(
        { bytes: JPEG_BYTES, filename: "r.jpg", mimeType: "image/jpeg" },
        { fetchImpl: timeoutFetch }
      )
    ).toEqual({ status: "timeout" })

    const gatewayTimeoutFetch = vi
      .fn<typeof fetch>()
      .mockResolvedValue(new Response("Gateway Timeout", { status: 504 }))
    expect(
      await detectDosafeDocForgery(
        { bytes: JPEG_BYTES, filename: "r.jpg", mimeType: "image/jpeg" },
        { fetchImpl: gatewayTimeoutFetch }
      )
    ).toEqual({ status: "timeout" })

    const callerAbortController = new AbortController()
    callerAbortController.abort()
    const callerAbortFetch = vi.fn<typeof fetch>().mockRejectedValue(new DOMException("Aborted", "AbortError"))
    expect(
      await detectDosafeDocForgery(
        { bytes: JPEG_BYTES, filename: "r.jpg", mimeType: "image/jpeg" },
        { fetchImpl: callerAbortFetch, signal: callerAbortController.signal }
      )
    ).toEqual({ status: "unavailable" })

    const badJsonFetch = vi
      .fn<typeof fetch>()
      .mockResolvedValue(new Response(JSON.stringify({ verdict: "BOGUS", final_score: 99 }), { status: 200 }))
    expect(
      await detectDosafeDocForgery(
        { bytes: JPEG_BYTES, filename: "r.jpg", mimeType: "image/jpeg" },
        { fetchImpl: badJsonFetch }
      )
    ).toEqual({ status: "unavailable" })

    const neverCalled = vi.fn<typeof fetch>()
    expect(
      await detectDosafeDocForgery(
        { bytes: JPEG_BYTES, filename: "r.jpg", mimeType: "image/jpeg" },
        { baseUrlOverride: "https://evil.example/v1/dosafe", fetchImpl: neverCalled }
      )
    ).toEqual({ status: "unavailable" })
    expect(neverCalled).not.toHaveBeenCalled()
  })
})
