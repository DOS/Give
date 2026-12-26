import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

vi.mock("server-only", () => ({}))

const mocks = vi.hoisted(() => ({
  headers: vi.fn<() => Promise<Headers>>(),
  dbAs: vi.fn(),
  dbService: vi.fn(),
  getCampaignBySlug: vi.fn(),
  listCampaignOrganizers: vi.fn(),
  listCampaignStatementFreshness: vi.fn(),
  listMilestones: vi.fn(),
  runTrustScreening: vi.fn(),
}))

vi.mock("next/headers", () => ({
  headers: mocks.headers,
}))

vi.mock("@/lib/supabase", () => ({
  dbAs: mocks.dbAs,
  dbService: mocks.dbService,
}))

vi.mock("@/lib/campaigns", () => ({
  getCampaignBySlug: mocks.getCampaignBySlug,
  listCampaignOrganizers: mocks.listCampaignOrganizers,
  listCampaignStatementFreshness: mocks.listCampaignStatementFreshness,
  listMilestones: mocks.listMilestones,
}))

vi.mock("@/server/ai-screening", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/server/ai-screening")>()
  return {
    ...actual,
    runTrustScreening: mocks.runTrustScreening,
  }
})

import { SCREENING_DISCLAIMER_VI, type ScreeningReport } from "@/lib/ai-screening/types"
import { resetScreeningRateLimitForTest, SCREENING_RATE_LIMIT_POLICIES } from "@/server/ai-screening/rate-limit"
import {
  AI_DAILY_CAP_ENV_KEYS,
  createInMemoryAiRateLimitStore,
  setAiRateLimitStoreForTests,
} from "@/server/rate-limit/ai-rate-limit"

import { runPublicAiCheckAction } from "./ai-checker"

function makeStubReport(overrides: Partial<ScreeningReport> = {}): ScreeningReport {
  return {
    overallScore: 12,
    riskLevel: "low",
    trustLabelVi: "Tín hiệu minh bạch ổn định",
    summaryVi: "Các lớp kiểm tra chính cho thấy tín hiệu minh bạch ổn định (điểm rủi ro 12/100).",
    pillars: {
      phone: { pillar: "phone", labelVi: "Số điện thoại", score: 0, level: "low", checked: true, signals: [] },
      bank_account: {
        pillar: "bank_account",
        labelVi: "Tài khoản nhận tiền",
        score: 0,
        level: "low",
        checked: true,
        signals: [],
      },
      organizer: { pillar: "organizer", labelVi: "Người tổ chức", score: 10, level: "low", checked: true, signals: [] },
      campaign_content: {
        pillar: "campaign_content",
        labelVi: "Nội dung & Nghị định 93",
        score: 12,
        level: "low",
        checked: true,
        signals: [],
      },
    },
    signals: [],
    dosafe: { status: "ok", verdicts: [] },
    ai: {
      status: "ok",
      model: "google/gemini-2.5-flash",
      summaryVi: "Hồ sơ rõ ràng về mục tiêu và mốc giải ngân.",
      decree93Gaps: [],
      recommendedChecksVi: ["Đối chiếu sao kê định kỳ trên trang chiến dịch."],
    },
    disclaimerVi: SCREENING_DISCLAIMER_VI,
    checkedAt: "2026-12-12T02:00:00.000Z",
    ...overrides,
  }
}

function makeFormData(entries: Record<string, string>): FormData {
  const form = new FormData()
  for (const [key, value] of Object.entries(entries)) {
    form.set(key, value)
  }
  return form
}

const fakeDb = { __anon: true }

beforeEach(() => {
  setAiRateLimitStoreForTests(null)
  resetScreeningRateLimitForTest()
  mocks.headers.mockReset()
  mocks.headers.mockResolvedValue(new Headers({ "x-vercel-forwarded-for": "203.0.113.88" }))
  mocks.dbAs.mockReset()
  mocks.dbAs.mockReturnValue(fakeDb)
  mocks.dbService.mockReset()
  mocks.getCampaignBySlug.mockReset()
  mocks.listCampaignOrganizers.mockReset()
  mocks.listCampaignStatementFreshness.mockReset()
  mocks.listMilestones.mockReset()
  mocks.runTrustScreening.mockReset()
  mocks.runTrustScreening.mockResolvedValue(makeStubReport())
})

afterEach(() => {
  setAiRateLimitStoreForTests(null)
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
})

describe("runPublicAiCheckAction server action (DOS/Give#555)", () => {
  it("silently returns benign ignored state when honeypot field is filled without touching headers, DB, or engine", async () => {
    const result = await runPublicAiCheckAction(
      null,
      makeFormData({
        mode: "manual",
        phone: "0912345678",
        website: "https://bot-spam.example",
      })
    )

    expect(result.ok).toBe(true)
    expect(result.status).toBe("ignored")
    expect(result.report).toBeUndefined()
    expect(mocks.headers).not.toHaveBeenCalled()
    expect(mocks.dbAs).not.toHaveBeenCalled()
    expect(mocks.runTrustScreening).not.toHaveBeenCalled()
  })

  it("runs synthetic demo presets with skipExternalCalls=true and NEVER consumes rate limit", async () => {
    for (let i = 0; i < SCREENING_RATE_LIMIT_POLICIES.public.limit + 3; i += 1) {
      const presetId = i % 2 === 0 ? "transparent_sample" : "suspicious_sample"
      const result = await runPublicAiCheckAction(null, makeFormData({ presetId }))

      expect(result.ok).toBe(true)
      expect(result.status).toBe("demo")
      expect(result.presetId).toBe(presetId)
      expect(result.report).toBeDefined()
    }

    expect(mocks.headers).not.toHaveBeenCalled()
    expect(mocks.dbAs).not.toHaveBeenCalled()
    expect(mocks.runTrustScreening).toHaveBeenCalledWith(
      expect.objectContaining({
        surface: "public",
        skipExternalCalls: true,
      })
    )
  })

  it("rejects unknown demo preset IDs cleanly without calling engine", async () => {
    const result = await runPublicAiCheckAction(null, makeFormData({ presetId: "unknown_preset" }))

    expect(result.ok).toBe(false)
    expect(result.status).toBe("validation_error")
    expect(mocks.runTrustScreening).not.toHaveBeenCalled()
  })

  it("validates empty manual submissions and invalid fields before consuming rate limit", async () => {
    const emptyManual = await runPublicAiCheckAction(null, makeFormData({ mode: "manual" }))
    expect(emptyManual.ok).toBe(false)
    expect(emptyManual.status).toBe("validation_error")
    expect(emptyManual.message).toContain("Vui lòng nhập ít nhất một thông tin")
    expect(mocks.headers).not.toHaveBeenCalled()

    const invalidManual = await runPublicAiCheckAction(
      null,
      makeFormData({
        mode: "manual",
        bankBin: "999999",
        socialUrl: "javascript:alert(1)",
        goalAmountVnd: "abc-not-money",
      })
    )
    expect(invalidManual.ok).toBe(false)
    expect(invalidManual.status).toBe("validation_error")
    expect(invalidManual.fieldErrors?.bankBin).toBeTruthy()
    expect(invalidManual.fieldErrors?.socialUrl).toBeTruthy()
    expect(invalidManual.fieldErrors?.goalAmountVnd).toBeTruthy()
    expect(mocks.headers).not.toHaveBeenCalled()
    expect(mocks.runTrustScreening).not.toHaveBeenCalled()
  })

  it("rejects non-Give external URLs in campaign mode", async () => {
    const result = await runPublicAiCheckAction(
      null,
      makeFormData({
        mode: "campaign",
        campaignQuery: "https://evil.example/chien-dich/hoc-bong-2026",
      })
    )

    expect(result.ok).toBe(false)
    expect(result.status).toBe("validation_error")
    expect(result.fieldErrors?.campaignQuery).toBeTruthy()
    expect(mocks.dbAs).not.toHaveBeenCalled()
    expect(mocks.runTrustScreening).not.toHaveBeenCalled()
  })

  it("extracts slug from Give URL, enriches ScreeningInput via anon dbAs() public views, and calls runTrustScreening", async () => {
    mocks.getCampaignBySlug.mockResolvedValueOnce({
      id: "camp-123",
      slug: "hoc-bong-vung-cao-2026",
      type: "give",
      title: "Học bổng vùng cao 2026",
      summary: "Hỗ trợ 50 suất học bổng có sao kê công khai",
      story: "Phối hợp UBND xã công khai chứng từ đầy đủ.",
      goal_amount: 50000000,
      beneficiary_name: "Trường Tiểu học Mường Tè",
      ends_at: "2026-12-31T00:00:00.000Z",
      status: "live",
    })
    mocks.listCampaignOrganizers.mockResolvedValueOnce(
      new Map([
        [
          "camp-123",
          {
            display_name: "Quỹ Ánh Dương",
            kind: "organization",
            verification_status: "verified",
            handle: "quy-anh-duong",
          },
        ],
      ])
    )
    mocks.listCampaignStatementFreshness.mockResolvedValueOnce(new Map([["camp-123", "2026-12-10T08:00:00.000Z"]]))
    mocks.listMilestones.mockResolvedValueOnce([
      { id: "m1", title: "Đợt 1: Sách vở", target_amount: 20000000 },
      { id: "m2", title: "Đợt 2: Học bổng", target_amount: 30000000 },
    ])

    const result = await runPublicAiCheckAction(
      null,
      makeFormData({
        mode: "campaign",
        campaignQuery: "https://give.vn/chien-dich/hoc-bong-vung-cao-2026?utm_source=zalo",
      })
    )

    expect(result.ok).toBe(true)
    expect(result.status).toBe("completed")
    expect(mocks.dbAs).toHaveBeenCalledWith()
    expect(mocks.getCampaignBySlug).toHaveBeenCalledWith(fakeDb, "hoc-bong-vung-cao-2026")
    expect(mocks.listCampaignOrganizers).toHaveBeenCalledWith(fakeDb, ["camp-123"])
    expect(mocks.listCampaignStatementFreshness).toHaveBeenCalledWith(fakeDb, ["camp-123"])
    expect(mocks.listMilestones).toHaveBeenCalledWith(fakeDb, "camp-123")

    expect(mocks.runTrustScreening).toHaveBeenCalledWith(
      expect.objectContaining({
        surface: "public",
        campaignId: "camp-123",
        campaignSlug: "hoc-bong-vung-cao-2026",
        campaignTitle: "Học bổng vùng cao 2026",
        organizerName: "Quỹ Ánh Dương",
        organizerNameSource: "database",
        organizerHandle: "quy-anh-duong",
        organizerVerificationStatus: "verified",
        statementFreshness: "2026-12-10T08:00:00.000Z",
        milestones: [
          { title: "Đợt 1: Sách vở", targetAmountVnd: 20000000 },
          { title: "Đợt 2: Học bổng", targetAmountVnd: 30000000 },
        ],
      }),
      { db: fakeDb }
    )
    expect(result.campaign).toMatchObject({
      slug: "hoc-bong-vung-cao-2026",
      organizerName: "Quỹ Ánh Dương",
      organizerVerified: true,
      statementFreshness: "2026-12-10T08:00:00.000Z",
    })
  })

  it("returns not_found when Give campaign slug does not match any public campaign", async () => {
    mocks.getCampaignBySlug.mockResolvedValueOnce(null)

    const result = await runPublicAiCheckAction(
      null,
      makeFormData({
        mode: "campaign",
        campaignQuery: "chien-dich-khong-ton-tai",
      })
    )

    expect(result.ok).toBe(false)
    expect(result.status).toBe("not_found")
    expect(mocks.runTrustScreening).not.toHaveBeenCalled()
  })

  it("maps bankBin to DOSafe bankCode, normalizes VND digits, and runs manual screening", async () => {
    const result = await runPublicAiCheckAction(
      null,
      makeFormData({
        mode: "manual",
        phone: "0912 345 678",
        bankBin: "970436",
        accountNumber: "0011001234567",
        accountName: "NGUYEN VAN AN",
        organizerName: "CLB Ánh Dương",
        organizerNameSource: "user_input",
        socialUrl: "https://facebook.com/clbanhduong",
        campaignTitle: "Hỗ trợ sách giáo khoa",
        campaignStory: "Kêu gọi sách giáo khoa cho học sinh miền núi.",
        goalAmountVnd: "50.000.000",
      })
    )

    expect(result.ok).toBe(true)
    expect(result.status).toBe("completed")
    expect(mocks.runTrustScreening).toHaveBeenCalledWith(
      expect.objectContaining({
        surface: "public",
        phone: "0912 345 678",
        bankBin: "970436",
        bankCode: "VCB",
        accountNumber: "0011001234567",
        accountName: "NGUYEN VAN AN",
        organizerName: "CLB Ánh Dương",
        organizerNameSource: "user_input",
        socialUrl: "https://facebook.com/clbanhduong",
        goalAmountVnd: "50000000",
      }),
      { db: fakeDb }
    )
  })

  it("enforces 6 live checks / 15m per IP and returns friendly Vietnamese retryAfterSeconds while keeping demos working", async () => {
    const limit = SCREENING_RATE_LIMIT_POLICIES.public.limit
    for (let i = 0; i < limit; i += 1) {
      const ok = await runPublicAiCheckAction(null, makeFormData({ mode: "manual", phone: "0912345678" }))
      expect(ok.ok).toBe(true)
      expect(ok.remaining).toBe(limit - i - 1)
    }

    // 7th live check from same IP is blocked
    const blocked = await runPublicAiCheckAction(null, makeFormData({ mode: "manual", phone: "0912345678" }))
    expect(blocked.ok).toBe(false)
    expect(blocked.status).toBe("rate_limited")
    expect(blocked.retryAfterSeconds).toBeGreaterThan(0)
    expect(blocked.message).toContain("6 lượt")
    expect(mocks.runTrustScreening).toHaveBeenCalledTimes(limit)

    // Synthetic demo still works even when IP is rate-limited
    const demo = await runPublicAiCheckAction(null, makeFormData({ presetId: "transparent_sample" }))
    expect(demo.ok).toBe(true)
    expect(demo.status).toBe("demo")

    // Different IP is still allowed
    mocks.headers.mockResolvedValueOnce(new Headers({ "x-vercel-forwarded-for": "198.51.100.77" }))
    const otherIp = await runPublicAiCheckAction(null, makeFormData({ mode: "manual", phone: "0912345678" }))
    expect(otherIp.ok).toBe(true)
  })

  it("handles unexpected engine errors calmly without logging raw PII", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {})
    try {
      mocks.runTrustScreening.mockRejectedValueOnce(new Error("Upstream timeout for 0912345678 / 0011009999888"))

      const result = await runPublicAiCheckAction(
        null,
        makeFormData({
          mode: "manual",
          phone: "0912345678",
          accountNumber: "0011009999888",
        })
      )

      expect(result.ok).toBe(false)
      expect(result.status).toBe("error")
      expect(result.message).toContain("tạm thời gián đoạn")
      expect(result.message).not.toContain("0912345678")
      expect(result.message).not.toContain("0011009999888")

      // Console log must never contain submitted raw PII
      const loggedPayload = JSON.stringify(errorSpy.mock.calls)
      expect(loggedPayload).not.toContain("0912345678")
      expect(loggedPayload).not.toContain("0011009999888")
    } finally {
      errorSpy.mockRestore()
    }
  })

  it("enforces global daily cap across distinct IPs with Vietnamese fallback copy and zero screening calls while demos still work", async () => {
    vi.stubEnv(AI_DAILY_CAP_ENV_KEYS.publicScreening, "2")
    const sharedStore = createInMemoryAiRateLimitStore(() => 1_770_000_000_000)
    setAiRateLimitStoreForTests(sharedStore)

    mocks.headers.mockResolvedValueOnce(new Headers({ "x-vercel-forwarded-for": "203.0.113.10" }))
    expect((await runPublicAiCheckAction(null, makeFormData({ mode: "manual", phone: "0912345678" }))).ok).toBe(true)

    mocks.headers.mockResolvedValueOnce(new Headers({ "x-vercel-forwarded-for": "203.0.113.11" }))
    expect((await runPublicAiCheckAction(null, makeFormData({ mode: "manual", phone: "0912345678" }))).ok).toBe(true)

    mocks.headers.mockResolvedValueOnce(new Headers({ "x-vercel-forwarded-for": "203.0.113.12" }))
    const capped = await runPublicAiCheckAction(null, makeFormData({ mode: "manual", phone: "0912345678" }))
    expect(capped.ok).toBe(false)
    expect(capped.status).toBe("rate_limited")
    expect(capped.retryAfterSeconds).toBeGreaterThan(0)
    expect(capped.message).toContain("hạn mức kiểm tra AI trực tiếp trong ngày")
    expect(mocks.runTrustScreening).toHaveBeenCalledTimes(2)

    // Demos remain available even when global daily cap is reached
    const demo = await runPublicAiCheckAction(null, makeFormData({ presetId: "transparent_sample" }))
    expect(demo.ok).toBe(true)
    expect(demo.status).toBe("demo")
  })

  it("fails closed in VERCEL_ENV=production when durable rate-limit RPC fails and never calls runTrustScreening", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {})
    vi.stubEnv("VERCEL_ENV", "production")
    vi.stubEnv("GIVE_RATE_LIMIT_SECRET", "prod-hmac-secret")
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://example.supabase.co")
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "srv-test-key")
    const rpcSpy = vi.fn().mockResolvedValue({ data: null, error: { code: "57014", message: "timeout" } })
    mocks.dbService.mockReturnValue({ rpc: rpcSpy })

    const res = await runPublicAiCheckAction(null, makeFormData({ mode: "manual", phone: "0912345678" }))
    expect(res.ok).toBe(false)
    expect(res.status).toBe("error")
    expect(res.retryAfterSeconds).toBe(60)
    expect(rpcSpy).toHaveBeenCalledTimes(1)
    expect(mocks.runTrustScreening).not.toHaveBeenCalled()
    expect(errorSpy).toHaveBeenCalled()
  })

  it("supports URL-only external campaign links (Facebook, Threads, X, TikTok, long URLs, scheme-less hosts) without requiring title/story (Give v101D)", async () => {
    const longFacebookUrl = `https://www.facebook.com/groups/tuthienminhbach/permalink/1234567890123456/?${"fbclid=abc1234567890&".repeat(25)}ref=share`
    expect(longFacebookUrl.length).toBeGreaterThan(400)

    const cases: Array<{ raw: string; expected: string }> = [
      { raw: longFacebookUrl, expected: longFacebookUrl },
      {
        raw: "https://www.threads.net/@quyanhduong/post/C9xyz123",
        expected: "https://www.threads.net/@quyanhduong/post/C9xyz123",
      },
      {
        raw: "https://x.com/charity_vn/status/1899999999999999999",
        expected: "https://x.com/charity_vn/status/1899999999999999999",
      },
      { raw: "https://vt.tiktok.com/ZSabc123/", expected: "https://vt.tiktok.com/ZSabc123/" },
      { raw: "facebook.com/quyanhduong", expected: "https://facebook.com/quyanhduong" },
    ]

    for (let i = 0; i < cases.length; i += 1) {
      const item = cases[i]!
      mocks.headers.mockResolvedValueOnce(new Headers({ "x-vercel-forwarded-for": `203.0.113.${20 + i}` }))
      const result = await runPublicAiCheckAction(null, makeFormData({ mode: "manual", socialUrl: item.raw }))
      expect(result.ok).toBe(true)
      expect(result.status).toBe("completed")
      expect(mocks.runTrustScreening).toHaveBeenLastCalledWith(
        expect.objectContaining({
          surface: "public",
          socialUrl: item.expected,
          organizerNameSource: "user_input",
        }),
        { db: fakeDb }
      )
    }

    expect(mocks.dbAs).toHaveBeenCalledWith()
    expect(mocks.dbService).not.toHaveBeenCalled()
  })

  it("rejects private IP literals, internal TLDs, non-default ports, embedded credentials, non-http schemes, and oversized socialUrl before rate limiting (Give v101D)", async () => {
    const badUrls = [
      "http://127.0.0.1/admin",
      "http://localhost/internal",
      "http://metadata.google.internal/computeMetadata/v1/",
      "https://printer.local/status",
      "http://db.corp/secret",
      "https://example.org:8443/donate",
      "https://user:pass@facebook.com/quy",
      "javascript:alert(1)",
      `https://example.org/${"a".repeat(2050)}`,
    ]

    for (const badUrl of badUrls) {
      const result = await runPublicAiCheckAction(null, makeFormData({ mode: "manual", socialUrl: badUrl }))
      expect(result.ok).toBe(false)
      expect(result.status).toBe("validation_error")
      expect(result.fieldErrors?.socialUrl).toBeTruthy()
    }

    expect(mocks.headers).not.toHaveBeenCalled()
    expect(mocks.runTrustScreening).not.toHaveBeenCalled()
  })
})
