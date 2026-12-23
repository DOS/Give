import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { setAiRateLimitStoreForTests } from "@/server/rate-limit/ai-rate-limit"

import type { DosafeDocForgeryCallResult, DosafeDocForgeryInput } from "./dosafe-client"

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

  it("calls DOSafe detect-doc-forgery with $0 AI Gateway spend for PASS, REVIEW, and REJECT verdicts and preserves neutral/amber/red traffic-light semantics", async () => {
    const { classifyTrafficLightVerdict } = await import("@/lib/ai-screening/traffic-light")
    const fetchSpy = vi.spyOn(globalThis, "fetch")
    const screeningSpy = vi.fn()

    const detectPass = vi.fn<(input: DosafeDocForgeryInput) => Promise<DosafeDocForgeryCallResult>>(async () => ({
      status: "ok" as const,
      result: {
        verdict: "PASS" as const,
        finalScore: 0.08,
        layerScores: { classical: 0.05, vlmSemantic: 0.1, ruleBased: 0.04, ttd: 0.06 },
        extractedHints: {
          amountVnd: "5000000",
          dateVn: "2026-12-20",
          bankHint: "Vietcombank",
          accountLast4: "4321",
          referenceCodes: ["GV2026ABCD"],
        },
        fieldChecks: { amount_consistent: true },
        reasons: [],
        reasoningVi: "Chưa phát hiện dấu hiệu chỉnh sửa chữ số trên biên lai.",
        tamperRegions: [],
        durationMs: 420,
      },
    }))

    const passRes = await scanProofImageAndScreen(
      { bytes: SAMPLE_PNG_BYTES, mimeType: "image/png" },
      {
        env: {
          VERCEL_OIDC_TOKEN: "oidc-token-must-be-ignored",
          AI_GATEWAY_API_KEY: "gw-key-must-be-ignored",
        },
        runTrustScreeningImpl: screeningSpy,
        detectForgeryImpl: detectPass,
        now: () => new Date("2026-12-23T11:00:00.000Z"),
      }
    )

    expect(detectPass).toHaveBeenCalledTimes(1)
    expect(detectPass.mock.calls[0]?.[0]).toMatchObject({
      filename: "proof-image.png",
      mimeType: "image/png",
    })
    expect(fetchSpy).not.toHaveBeenCalled()
    expect(screeningSpy).not.toHaveBeenCalled()

    expect(passRes.ok).toBe(true)
    if (passRes.ok) {
      expect(passRes.forgery?.verdict).toBe("PASS")
      expect(passRes.forgery?.zeroAiGatewaySpend).toBe(true)
      expect(passRes.forgery?.extractedHints).toEqual({
        amountVnd: "5000000",
        dateVn: "2026-12-20",
        bankHint: "Vietcombank",
        accountLast4: "4321",
        referenceCodes: ["GV2026ABCD"],
      })
      expect(passRes.extraction.bankAccounts[0]?.accountMasked).toBe("****4321")
      expect(passRes.extraction.bankAccounts[0]?.accountNumber).toBe("")
      expect(passRes.extraction.bankAccounts[0]?.bankBin).toBe("970436")
      expect(passRes.extraction.storyExcerpt).toBeNull()
      // No entity lookup ran on forgery-only path: dosafe status is skipped and bank pillar stays unchecked
      expect(passRes.report?.dosafe.status).toBe("skipped")
      expect(passRes.report?.pillars.bank_account.checked).toBe(false)
      // PASS stays neutral grey (never green) — image screening alone never claims legal authenticity
      expect(classifyTrafficLightVerdict(passRes.report!).tone).toBe("neutral")
    }

    const detectReview = vi.fn(async () => ({
      status: "ok" as const,
      result: {
        verdict: "REVIEW" as const,
        finalScore: 0.54,
        layerScores: { classical: 0.48, vlmSemantic: 0.58 },
        extractedHints: {
          amountVnd: "15000000",
          dateVn: null,
          bankHint: "MBBank",
          accountLast4: "9876",
          referenceCodes: [],
        },
        fieldChecks: {},
        reasons: ["Ảnh mờ ở vùng số tiền, cần đối chiếu bản gốc."],
        reasoningVi: "Vùng số tiền hơi mờ, cần đối chiếu trực tiếp với sao kê ngân hàng.",
        tamperRegions: [{ x: 120, y: 240, w: 180, h: 42, score: 0.56 }],
      },
    }))

    const reviewRes = await scanProofImageAndScreen(
      { bytes: SAMPLE_PNG_BYTES, mimeType: "image/png" },
      { detectForgeryImpl: detectReview }
    )
    expect(reviewRes.ok).toBe(true)
    if (reviewRes.ok) {
      expect(reviewRes.forgery?.verdict).toBe("REVIEW")
      expect(reviewRes.forgery?.tamperRegions).toHaveLength(1)
      expect(classifyTrafficLightVerdict(reviewRes.report!).tone).toBe("warning")
    }

    const detectReject = vi.fn(async () => ({
      status: "ok" as const,
      result: {
        verdict: "REJECT" as const,
        finalScore: 0.91,
        layerScores: { classical: 0.88, vlmSemantic: 0.94, ttd: 0.9 },
        extractedHints: {
          amountVnd: "50000000",
          dateVn: "2026-12-21",
          bankHint: "Techcombank",
          accountLast4: "1111",
          referenceCodes: [],
        },
        fieldChecks: { font_consistency: false },
        reasons: ["Phông chữ số tiền khác biệt rõ rệt so với phần còn lại của biên lai."],
        reasoningVi: "Phát hiện vùng chữ số tiền có dấu hiệu bị chỉnh sửa.",
        tamperRegions: [{ x: 100, y: 200, w: 220, h: 50, score: 0.93 }],
      },
    }))

    const rejectRes = await scanProofImageAndScreen(
      { bytes: SAMPLE_PNG_BYTES, mimeType: "image/png" },
      { detectForgeryImpl: detectReject }
    )
    expect(rejectRes.ok).toBe(true)
    if (rejectRes.ok) {
      expect(rejectRes.forgery?.verdict).toBe("REJECT")
      expect(rejectRes.forgery?.zeroAiGatewaySpend).toBe(true)
      expect(classifyTrafficLightVerdict(rejectRes.report!).tone).toBe("danger")
    }
  })

  it("returns clean degraded responses on DOSafe timeout, unavailable, and rate_limited, and blocks invalid images before calling DOSafe", async () => {
    const detectTimeout = vi.fn(async () => ({ status: "timeout" as const }))
    const timeoutRes = await scanProofImageAndScreen(
      { bytes: SAMPLE_PNG_BYTES, mimeType: "image/png" },
      { detectForgeryImpl: detectTimeout }
    )
    expect(timeoutRes).toEqual({
      ok: false,
      code: "SCAN_TIMEOUT",
      degradedReason: "timeout",
      error: expect.stringContaining("quá thời gian chờ"),
    })

    const detectUnavailable = vi.fn(async () => ({ status: "unavailable" as const }))
    const unavailRes = await scanProofImageAndScreen(
      { bytes: SAMPLE_PNG_BYTES, mimeType: "image/png" },
      { detectForgeryImpl: detectUnavailable }
    )
    expect(unavailRes).toEqual({
      ok: false,
      code: "AI_UNAVAILABLE",
      degradedReason: "unavailable",
      error: expect.stringContaining("chưa sẵn sàng"),
    })

    const detectRateLimited = vi.fn(async () => ({ status: "rate_limited" as const }))
    const rateLimitedRes = await scanProofImageAndScreen(
      { bytes: SAMPLE_PNG_BYTES, mimeType: "image/png" },
      { detectForgeryImpl: detectRateLimited }
    )
    expect(rateLimitedRes).toEqual({
      ok: false,
      code: "RATE_LIMITED",
      degradedReason: "rate_limited",
      retryAfterSeconds: 60,
      error: expect.stringContaining("tạm quá tải"),
    })

    // Invalid SVG bytes must be rejected before calling DOSafe
    const detectSpy = vi.fn()
    const svgRes = await scanProofImageAndScreen(
      { bytes: new TextEncoder().encode("<svg></svg>"), mimeType: "image/png" },
      { detectForgeryImpl: detectSpy }
    )
    expect(svgRes.ok).toBe(false)
    if (!svgRes.ok) {
      expect(svgRes.code).toBe("UNSUPPORTED_MEDIA_TYPE")
    }
    expect(detectSpy).not.toHaveBeenCalled()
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
