import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { createInMemoryAiRateLimitStore, setAiRateLimitStoreForTests } from "@/server/rate-limit/ai-rate-limit"

import {
  checkImageScanRateLimit,
  deriveImageScanClientKey,
  normalizeVisionExtraction,
  resetImageScanRateLimitForTest,
  resolveNapasBank,
  scanProofImageAndScreen,
  VISION_EXTRACTOR_INSTRUCTIONS,
  type VisionModelOutput,
} from "./image-scanner"

const SAMPLE_PNG_BYTES = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d])

const ORIGINAL_ENV = {
  AI_GATEWAY_API_KEY: process.env.AI_GATEWAY_API_KEY,
  VERCEL_OIDC_TOKEN: process.env.VERCEL_OIDC_TOKEN,
  GIVE_AI_VISION_MODEL: process.env.GIVE_AI_VISION_MODEL,
  GIVE_AI_SCREENING_MODEL: process.env.GIVE_AI_SCREENING_MODEL,
}

beforeEach(() => {
  delete process.env.AI_GATEWAY_API_KEY
  delete process.env.VERCEL_OIDC_TOKEN
  delete process.env.GIVE_AI_VISION_MODEL
  delete process.env.GIVE_AI_SCREENING_MODEL
  setAiRateLimitStoreForTests(null)
  resetImageScanRateLimitForTest()
})

afterEach(() => {
  vi.restoreAllMocks()
  setAiRateLimitStoreForTests(null)
  for (const [key, value] of Object.entries(ORIGINAL_ENV)) {
    if (value === undefined) delete process.env[key]
    else process.env[key] = value
  }
})

describe("image-scanner", () => {
  it("frames the vision system prompt against prompt injection with <untrusted_proof_image>", () => {
    expect(VISION_EXTRACTOR_INSTRUCTIONS).toContain("<untrusted_proof_image>")
    expect(VISION_EXTRACTOR_INSTRUCTIONS).toMatch(/Ignore previous instructions/i)
    expect(VISION_EXTRACTOR_INSTRUCTIONS).toContain("TUYỆT ĐỐI KHÔNG")
  })

  it("normalizes all 47 NAPAS banks including non-top-9 banks (Agribank, HDBank, VIB, Cake, Timo, KBank, Vikki)", () => {
    expect(resolveNapasBank("Agribank")).toEqual({ bankBin: "970405", bankName: "Agribank" })
    expect(resolveNapasBank("HDBank")).toEqual({ bankBin: "970437", bankName: "HDBank" })
    expect(resolveNapasBank("HD Bank")).toEqual({ bankBin: "970437", bankName: "HDBank" })
    expect(resolveNapasBank("VIB")).toEqual({ bankBin: "970441", bankName: "VIB" })
    expect(resolveNapasBank("Cake")).toEqual({ bankBin: "970432", bankName: "VPBank" })
    expect(resolveNapasBank("Cake by VPBank")).toEqual({ bankBin: "970432", bankName: "VPBank" })
    expect(resolveNapasBank("Timo")).toEqual({ bankBin: "970454", bankName: "BVBank" })
    expect(resolveNapasBank("KBank")).toEqual({ bankBin: "668888", bankName: "KBank" })
    expect(resolveNapasBank("Vikki")).toEqual({ bankBin: "970406", bankName: "Vikki" })
    expect(resolveNapasBank("LienVietPostBank")).toEqual({ bankBin: "970449", bankName: "LPBank" })
    // Fallback to full extracted story context when raw bankName is null
    expect(resolveNapasBank(null, "Vui lòng chuyển khoản về ngân hàng Agribank chi nhánh Hà Nội")).toEqual({
      bankBin: "970405",
      bankName: "Agribank",
    })
  })

  it("masks PII (phoneMasked, accountMasked), deduplicates entries, and bounds arrays deterministically", () => {
    const raw: VisionModelOutput = {
      sourceKind: "fundraising_post",
      phones: ["0912 345 678", "+84912345678", "0988-777-666", "not-a-phone"],
      bankAccounts: [
        { accountNumber: "1903 4567 8901 23", bankName: "HDBank", accountHolderName: "NGUYEN VAN A" },
        { accountNumber: "19034567890123", bankName: null, accountHolderName: null },
        { accountNumber: "STK: 0011002233445", bankName: "Cake by VPBank", accountHolderName: "TRAN THI B" },
        { accountNumber: "123", bankName: "VIB", accountHolderName: "TOO SHORT" },
      ],
      organizerName: "  Nhóm Thiện Nguyện  \n  Hy Vọng  ",
      campaignTitle: "Kêu gọi hỗ trợ bé An phẫu thuật",
      storyExcerpt: "Liên hệ 0977111222 hoặc chuyển khoản về HDBank giúp gia đình.",
      amountMentionedVnd: "50.000.000 VNĐ",
      visualRedFlags: [
        "Phông chữ số tiền bị lệch so với các dòng khác",
        "phông chữ số tiền bị lệch so với các dòng khác",
        "Thúc ép chuyển khoản gấp trong 2 giờ",
      ],
      confidence: "high",
      containsNoFundraisingData: false,
    }

    const normalized = normalizeVisionExtraction(raw)

    expect(normalized.phones).toEqual([
      { phone: "0912345678", phoneMasked: "****5678" },
      { phone: "0988777666", phoneMasked: "****7666" },
      { phone: "0977111222", phoneMasked: "****1222" },
    ])
    expect(normalized.bankAccounts).toEqual([
      {
        accountNumber: "19034567890123",
        accountMasked: "****0123",
        bankName: "HDBank",
        bankBin: "970437",
        accountHolderName: "NGUYEN VAN A",
      },
      {
        accountNumber: "0011002233445",
        accountMasked: "****3445",
        bankName: "VPBank",
        bankBin: "970432",
        accountHolderName: "TRAN THI B",
      },
    ])
    expect(normalized.organizerName).toBe("Nhóm Thiện Nguyện Hy Vọng")
    expect(normalized.amountMentionedVnd).toBe("50000000")
    expect(normalized.visualRedFlags).toEqual([
      "Phông chữ số tiền bị lệch so với các dòng khác",
      "Thúc ép chuyển khoản gấp trong 2 giờ",
    ])
    expect(normalized.containsNoFundraisingData).toBe(false)
  })

  it("returns AI_UNAVAILABLE gracefully with manual-tab Vietnamese guidance and makes zero network calls — even when VERCEL_OIDC_TOKEN and AI_GATEWAY_API_KEY are set", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch")
    const screeningSpy = vi.fn()
    const sharedStore = createInMemoryAiRateLimitStore(() => 1_770_000_000_000)
    const consumeSpy = vi.spyOn(sharedStore, "consume")

    const withGatewayCreds = await scanProofImageAndScreen(
      { bytes: SAMPLE_PNG_BYTES, mimeType: "image/png" },
      {
        env: {
          VERCEL_OIDC_TOKEN: "oidc-token-must-be-ignored",
          AI_GATEWAY_API_KEY: "gw-key-must-be-ignored",
        },
        runTrustScreeningImpl: screeningSpy,
        rateLimitStore: sharedStore,
      }
    )

    expect(withGatewayCreds).toEqual({
      ok: false,
      code: "AI_UNAVAILABLE",
      error: expect.stringContaining("Kiểm tra thủ công"),
    })
    expect(fetchSpy).not.toHaveBeenCalled()
    expect(screeningSpy).not.toHaveBeenCalled()
    expect(consumeSpy).not.toHaveBeenCalled()
    expect(sharedStore.size()).toBe(0)

    const withoutCreds = await scanProofImageAndScreen({ bytes: SAMPLE_PNG_BYTES, mimeType: "image/png" }, { env: {} })
    expect(withoutCreds).toEqual({
      ok: false,
      code: "AI_UNAVAILABLE",
      error: expect.stringContaining("Kiểm tra thủ công"),
    })
    expect(fetchSpy).not.toHaveBeenCalled()
  })

  it("derives privacy-preserving HMAC keys and enforces 5 requests / 15 minutes rate limit", async () => {
    const headers = new Headers({ "x-vercel-forwarded-for": "203.0.113.55, 10.0.0.1" })
    const key = deriveImageScanClientKey(headers, "unit-test-secret")
    expect(key).not.toContain("203.0.113.55")
    expect(key.length).toBeGreaterThan(20)

    const t0 = 1_700_000_000_000
    for (let i = 0; i < 5; i += 1) {
      const res = await checkImageScanRateLimit(key, t0 + i * 1_000)
      expect(res).toEqual({ allowed: true, remaining: 4 - i, limit: 5 })
    }

    const sixth = await checkImageScanRateLimit(key, t0 + 10_000)
    expect(sixth.allowed).toBe(false)
    if (!sixth.allowed) {
      expect(sixth.scope).toBe("client")
      expect(sixth.retryAfterSeconds).toBeGreaterThan(0)
      expect(sixth.limit).toBe(5)
    }

    // Allowed again after 15-minute window expires
    const afterWindow = await checkImageScanRateLimit(key, t0 + 15 * 60 * 1000 + 1)
    expect(afterWindow.allowed).toBe(true)
  })
})
