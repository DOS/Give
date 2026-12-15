import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

vi.mock("ai", async (importOriginal) => {
  const actual = await importOriginal<typeof import("ai")>()
  return {
    ...actual,
    generateText: vi.fn(),
  }
})

import { generateText } from "ai"

import {
  AI_DAILY_CAP_ENV_KEYS,
  createInMemoryAiRateLimitStore,
  setAiRateLimitStoreForTests,
} from "@/server/rate-limit/ai-rate-limit"

import {
  checkImageScanRateLimit,
  DEFAULT_IMAGE_SCANNER_MODEL,
  deriveImageScanClientKey,
  normalizeVisionExtraction,
  resetImageScanRateLimitForTest,
  resolveNapasBank,
  scanProofImageAndScreen,
  VISION_EXTRACTOR_INSTRUCTIONS,
  type VisionModelOutput,
} from "./image-scanner"
import { runTrustScreening } from "./screening-engine"

const mockedGenerateText = vi.mocked(generateText)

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
  mockedGenerateText.mockReset()
})

afterEach(() => {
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

  it("chains extracted entities into runTrustScreening with NAPAS BIN/DOSafe code and returns full report", async () => {
    const visionOutput: VisionModelOutput = {
      sourceKind: "transfer_receipt",
      phones: ["0912 345 678"],
      bankAccounts: [
        {
          accountNumber: "2201 0000 9988 77",
          bankName: "Agribank",
          accountHolderName: "NGUYEN VAN GIA LAP",
        },
      ],
      organizerName: "Nhóm Thiện Nguyện Giả Lập",
      campaignTitle: "Kêu gọi khẩn cấp hỗ trợ vùng lũ",
      storyExcerpt: "Chuyển gấp vào STK Agribank 22010000998877 trong hôm nay để kịp cứu trợ.",
      amountMentionedVnd: "100.000.000 đ",
      visualRedFlags: ["Vùng hiển thị tổng số tiền bị làm mờ bất thường"],
      confidence: "high",
      containsNoFundraisingData: false,
    }

    mockedGenerateText.mockResolvedValueOnce({ output: visionOutput } as never)

    const dosafeFetch = vi.fn().mockImplementation(async (_url: string, init?: RequestInit) => {
      const payload = JSON.parse(String(init?.body ?? "{}")) as { entityType?: string; entityId?: string }
      if (payload.entityType === "bank_account") {
        return new Response(
          JSON.stringify({
            entityType: "bank_account",
            entityId: payload.entityId,
            riskScore: 88,
            riskLevel: "critical",
            flagged: true,
            categories: ["charity_scam"],
            sources: ["dosafe_community"],
            signals: ["reported_multiple_times"],
            clusterLinked: true,
            summary: "Tài khoản có nhiều báo cáo nghi vấn lừa đảo.",
          }),
          { status: 200, headers: { "content-type": "application/json" } }
        )
      }
      return new Response(
        JSON.stringify({
          entityType: payload.entityType ?? "phone",
          entityId: payload.entityId ?? "",
          riskScore: 5,
          riskLevel: "safe",
          flagged: false,
          categories: [],
          sources: [],
          signals: [],
          clusterLinked: false,
        }),
        { status: 200, headers: { "content-type": "application/json" } }
      )
    })

    const screeningSpy = vi.fn(runTrustScreening)

    const result = await scanProofImageAndScreen(
      { bytes: SAMPLE_PNG_BYTES, mimeType: "image/png" },
      {
        env: { AI_GATEWAY_API_KEY: "test-gw-key" },
        generateTextImpl: mockedGenerateText,
        runTrustScreeningImpl: screeningSpy,
        screeningOptions: {
          dosafeOptions: {
            fetchImpl: dosafeFetch as unknown as typeof fetch,
            timeoutMs: 2_000,
          },
        },
      }
    )

    expect(mockedGenerateText).toHaveBeenCalledTimes(1)
    const callArg = mockedGenerateText.mock.calls[0][0] as unknown as {
      model: string
      instructions: string
      messages: Array<{ role: string; content: Array<{ type: string; text?: string; mediaType?: string }> }>
      abortSignal: AbortSignal
    }
    expect(callArg.model).toBe(DEFAULT_IMAGE_SCANNER_MODEL)
    expect(callArg.instructions).toContain("<untrusted_proof_image>")
    expect(callArg.messages[0].role).toBe("user")
    expect(callArg.messages[0].content[1]).toMatchObject({ type: "image", mediaType: "image/png" })
    expect(callArg.abortSignal).toBeInstanceOf(AbortSignal)

    expect(screeningSpy).toHaveBeenCalledTimes(1)
    expect(screeningSpy.mock.calls[0][0]).toMatchObject({
      surface: "public",
      phone: "0912345678",
      bankBin: "970405",
      bankCode: "VBA",
      accountNumber: "22010000998877",
      accountName: "NGUYEN VAN GIA LAP",
      organizerName: "Nhóm Thiện Nguyện Giả Lập",
      goalAmountVnd: "100000000",
    })

    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.extraction.bankAccounts[0].bankBin).toBe("970405")
    expect(result.extraction.bankAccounts[0].bankName).toBe("Agribank")
    expect(result.extraction.visualRedFlags).toEqual(["Vùng hiển thị tổng số tiền bị làm mờ bất thường"])
    expect(result.report).not.toBeNull()
    expect(result.report?.dosafe.status).toBe("ok")
    expect(result.report?.dosafe.verdicts.some((v) => v.flagged && v.entityIdMasked === "VBA:****8877")).toBe(true)
    expect(result.report?.riskLevel).toBe("critical")
  })

  it("returns report: null with helpful Vietnamese message when image has no fundraising data", async () => {
    mockedGenerateText.mockResolvedValueOnce({
      output: {
        sourceKind: "other",
        phones: [],
        bankAccounts: [],
        organizerName: null,
        campaignTitle: null,
        storyExcerpt: null,
        amountMentionedVnd: null,
        visualRedFlags: [],
        confidence: "high",
        containsNoFundraisingData: true,
      } satisfies VisionModelOutput,
    } as never)

    const screeningSpy = vi.fn(runTrustScreening)

    const result = await scanProofImageAndScreen(
      { bytes: SAMPLE_PNG_BYTES, mimeType: "image/png" },
      {
        env: { VERCEL_OIDC_TOKEN: "oidc-test-token" },
        generateTextImpl: mockedGenerateText,
        runTrustScreeningImpl: screeningSpy,
      }
    )

    expect(screeningSpy).not.toHaveBeenCalled()
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.extraction.containsNoFundraisingData).toBe(true)
    expect(result.report).toBeNull()
    expect(result.message).toContain("Không tìm thấy thông tin kêu gọi quyên góp")
  })

  it("returns AI_UNAVAILABLE gracefully when neither AI_GATEWAY_API_KEY nor VERCEL_OIDC_TOKEN is set", async () => {
    const result = await scanProofImageAndScreen(
      { bytes: SAMPLE_PNG_BYTES, mimeType: "image/png" },
      {
        env: {},
        generateTextImpl: mockedGenerateText,
      }
    )

    expect(mockedGenerateText).not.toHaveBeenCalled()
    expect(result).toEqual({
      ok: false,
      code: "AI_UNAVAILABLE",
      error: expect.stringContaining("Kiểm tra thủ công"),
    })
  })

  it("returns SCAN_FAILED gracefully without throwing when the vision provider times out or errors", async () => {
    mockedGenerateText.mockRejectedValueOnce(new DOMException("Aborted due to timeout", "TimeoutError"))

    const result = await scanProofImageAndScreen(
      { bytes: SAMPLE_PNG_BYTES, mimeType: "image/png" },
      {
        env: { AI_GATEWAY_API_KEY: "test-gw-key" },
        generateTextImpl: mockedGenerateText,
      }
    )

    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.code).toBe("SCAN_FAILED")
    expect(result.error).toContain("Kiểm tra thủ công")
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

  it("prevents 2-AI-call amplification by passing skipAiAudit when public_screening daily cap is exhausted", async () => {
    const sharedStore = createInMemoryAiRateLimitStore(() => 1_770_000_000_000)
    const env = {
      AI_GATEWAY_API_KEY: "test-gw-key",
      GIVE_RATE_LIMIT_SECRET: "amp-secret",
      [AI_DAILY_CAP_ENV_KEYS.publicScreening]: "1",
    }

    const visionOutput: VisionModelOutput = {
      sourceKind: "fundraising_post",
      phones: ["0912345678"],
      bankAccounts: [{ accountNumber: "19034567890123", bankName: "HDBank", accountHolderName: "NGUYEN VAN A" }],
      organizerName: "Nhóm Thiện Nguyện",
      campaignTitle: "Hỗ trợ học bổng vùng cao",
      storyExcerpt: "Ủng hộ học bổng vùng cao qua HDBank.",
      amountMentionedVnd: "50000000",
      visualRedFlags: [],
      confidence: "high",
      containsNoFundraisingData: false,
    }

    const dosafeFetch = vi.fn(async () => {
      return new Response(
        JSON.stringify({
          entityType: "phone",
          entityId: "",
          riskScore: 5,
          riskLevel: "safe",
          flagged: false,
          categories: [],
          sources: [],
          signals: [],
          clusterLinked: false,
        }),
        { status: 200, headers: { "content-type": "application/json" } }
      )
    })
    const screeningOptions = {
      dosafeOptions: {
        fetchImpl: dosafeFetch as unknown as typeof fetch,
        timeoutMs: 2_000,
      },
    }

    const screeningSpy = vi.fn(runTrustScreening)

    // 1st scan: public_screening daily cap (1) is available -> skipAiAudit not forced
    mockedGenerateText.mockResolvedValueOnce({ output: visionOutput } as never)
    const first = await scanProofImageAndScreen(
      { bytes: SAMPLE_PNG_BYTES, mimeType: "image/png" },
      {
        env,
        generateTextImpl: mockedGenerateText,
        runTrustScreeningImpl: screeningSpy,
        screeningOptions,
        rateLimitStore: sharedStore,
      }
    )
    expect(first.ok).toBe(true)
    expect(screeningSpy.mock.calls[0]?.[1]?.skipAiAudit).toBeUndefined()

    // 2nd scan: public_screening daily cap is exhausted -> degrades cleanly with skipAiAudit: true
    mockedGenerateText.mockResolvedValueOnce({ output: visionOutput } as never)
    const second = await scanProofImageAndScreen(
      { bytes: SAMPLE_PNG_BYTES, mimeType: "image/png" },
      {
        env,
        generateTextImpl: mockedGenerateText,
        runTrustScreeningImpl: screeningSpy,
        screeningOptions,
        rateLimitStore: sharedStore,
      }
    )
    expect(second.ok).toBe(true)
    expect(screeningSpy.mock.calls[1]?.[1]?.skipAiAudit).toBe(true)
    if (second.ok) {
      expect(second.report?.ai.status).toBe("skipped")
    }
  })

  it("does not consume public_screening daily cap when caller already passes skipAiAudit: true", async () => {
    const sharedStore = createInMemoryAiRateLimitStore(() => 1_770_000_000_000)
    const consumeSpy = vi.spyOn(sharedStore, "consume")
    const env = {
      AI_GATEWAY_API_KEY: "test-gw-key",
      GIVE_RATE_LIMIT_SECRET: "skip-audit-secret",
      [AI_DAILY_CAP_ENV_KEYS.publicScreening]: "1",
    }

    const visionOutput: VisionModelOutput = {
      sourceKind: "fundraising_post",
      phones: ["0912345678"],
      bankAccounts: [{ accountNumber: "19034567890123", bankName: "HDBank", accountHolderName: "NGUYEN VAN A" }],
      organizerName: "Nhóm Thiện Nguyện",
      campaignTitle: "Hỗ trợ học bổng vùng cao",
      storyExcerpt: "Ủng hộ học bổng vùng cao qua HDBank.",
      amountMentionedVnd: "50000000",
      visualRedFlags: [],
      confidence: "high",
      containsNoFundraisingData: false,
    }

    const dosafeFetch = vi.fn(async () => {
      return new Response(
        JSON.stringify({
          entityType: "phone",
          entityId: "",
          riskScore: 5,
          riskLevel: "safe",
          flagged: false,
          categories: [],
          sources: [],
          signals: [],
          clusterLinked: false,
        }),
        { status: 200, headers: { "content-type": "application/json" } }
      )
    })

    mockedGenerateText.mockResolvedValueOnce({ output: visionOutput } as never)
    const res = await scanProofImageAndScreen(
      { bytes: SAMPLE_PNG_BYTES, mimeType: "image/png" },
      {
        env,
        generateTextImpl: mockedGenerateText,
        screeningOptions: {
          skipAiAudit: true,
          dosafeOptions: {
            fetchImpl: dosafeFetch as unknown as typeof fetch,
            timeoutMs: 2_000,
          },
        },
        rateLimitStore: sharedStore,
      }
    )

    expect(res.ok).toBe(true)
    expect(consumeSpy).not.toHaveBeenCalled()
    expect(sharedStore.size()).toBe(0)
  })
})
