import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { SCREENING_DISCLAIMER_VI, type ScreeningInput, type ScreeningReport } from "@/lib/ai-screening/types"
import { fakeDb, op, type Call, type Handler } from "@/test/fake-db"

const STAFF_ID = "11111111-1111-4111-8111-111111111111"
const CAMPAIGN_ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"
const ACCOUNT_ID = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb"
const ORG_ID = "22222222-2222-4222-8222-222222222222"

const REDIRECT = Symbol("redirect")

const SAMPLE_REPORT: ScreeningReport = {
  overallScore: 18,
  riskLevel: "low",
  trustLabelVi: "Tín hiệu minh bạch ổn định",
  summaryVi: "Các lớp kiểm tra chính cho thấy tín hiệu minh bạch ổn định (điểm rủi ro 18/100).",
  pillars: {
    phone: { pillar: "phone", labelVi: "Số điện thoại", score: 10, level: "low", checked: true, signals: [] },
    bank_account: {
      pillar: "bank_account",
      labelVi: "Tài khoản nhận tiền",
      score: 12,
      level: "low",
      checked: true,
      signals: [],
    },
    organizer: { pillar: "organizer", labelVi: "Người tổ chức", score: 15, level: "low", checked: true, signals: [] },
    campaign_content: {
      pillar: "campaign_content",
      labelVi: "Nội dung & Nghị định 93",
      score: 18,
      level: "low",
      checked: true,
      signals: [],
    },
  },
  signals: [],
  dosafe: {
    status: "ok",
    verdicts: [
      {
        entityType: "bank_account",
        entityIdMasked: "VCB:****5678",
        riskScore: 5,
        riskLevel: "safe",
        flagged: false,
        categories: [],
        sources: ["dosafe"],
        signals: [],
        clusterLinked: false,
      },
    ],
  },
  ai: {
    status: "ok",
    model: "gemini-2.5-flash",
    summaryVi: "Chiến dịch có đầy đủ mốc giải ngân và cam kết sao kê.",
    decree93Gaps: [],
    recommendedChecksVi: ["Đối chiếu bản gốc giấy xác nhận của nhà trường."],
  },
  disclaimerVi: SCREENING_DISCLAIMER_VI,
  checkedAt: "2026-12-12T02:00:00.000Z",
}

const state = vi.hoisted(() => ({
  session: {
    user: { id: "11111111-1111-4111-8111-111111111111", email: "mod@dos.me", name: "Kiểm duyệt viên" },
    accessToken: "staff-jwt-token",
  } as { user: { id: string; email: string; name: string }; accessToken: string } | null,
  redirectTo: null as string | null,
  handler: (() => undefined) as Handler,
  calls: [] as Call[],
  tokens: [] as (string | undefined)[],
  dbServiceCalls: 0,
  rateAllowed: true,
  rateRemaining: 59,
  rateLimit: 60,
  rateRetryAfterSeconds: 0,
  lastScreeningInput: null as ScreeningInput | null,
  lastScreeningHasDb: false,
}))

vi.mock("@/lib/auth/session", () => ({
  requireSession: vi.fn(async (nextPath: string) => {
    if (!state.session) {
      state.redirectTo = `/auth/login?return_path=${encodeURIComponent(nextPath)}`
      throw REDIRECT
    }
    return state.session
  }),
}))

vi.mock("@/lib/supabase", () => ({
  dbAs: vi.fn((token?: string) => {
    state.tokens.push(token)
    return fakeDb((call) => state.handler(call), state.calls)
  }),
  dbService: vi.fn(() => {
    state.dbServiceCalls += 1
    throw new Error("dbService must NEVER be called in /admin/ai-screening actions")
  }),
}))

const runTrustScreeningMock = vi.hoisted(() =>
  vi.fn(async (input: ScreeningInput, options?: { db?: unknown }) => {
    state.lastScreeningInput = input
    state.lastScreeningHasDb = Boolean(options?.db)
    return SAMPLE_REPORT
  })
)

const checkScreeningRateLimitMock = vi.hoisted(() =>
  vi.fn(async () => {
    if (!state.rateAllowed) {
      return {
        allowed: false as const,
        scope: "client" as const,
        retryAfterSeconds: state.rateRetryAfterSeconds || 1200,
        limit: state.rateLimit,
      }
    }
    return {
      allowed: true as const,
      remaining: state.rateRemaining,
      limit: state.rateLimit,
    }
  })
)

const deriveScreeningRateLimitKeyMock = vi.hoisted(() => vi.fn((surface: string) => `hashed:${surface}`))

vi.mock("@/server/ai-screening", () => ({
  runTrustScreening: runTrustScreeningMock,
  checkScreeningRateLimit: checkScreeningRateLimitMock,
  deriveScreeningRateLimitKey: deriveScreeningRateLimitKeyMock,
}))

const { screenCampaignForAdminAction, screenReceivingAccountForAdminAction, runAdHocAdminScreeningAction } =
  await import("./actions")

beforeEach(() => {
  state.session = {
    user: { id: STAFF_ID, email: "mod@dos.me", name: "Kiểm duyệt viên" },
    accessToken: "staff-jwt-token",
  }
  state.redirectTo = null
  state.calls.length = 0
  state.tokens.length = 0
  state.dbServiceCalls = 0
  state.rateAllowed = true
  state.rateRemaining = 59
  state.rateLimit = 60
  state.rateRetryAfterSeconds = 0
  state.lastScreeningInput = null
  state.lastScreeningHasDb = false
  state.handler = (call) => {
    if (call.target === "rpc:is_admin") return { data: true }
    return { data: null }
  }
  runTrustScreeningMock.mockClear()
  checkScreeningRateLimitMock.mockClear()
  deriveScreeningRateLimitKeyMock.mockClear()
})

afterEach(() => {
  vi.restoreAllMocks()
})

describe("Admin AI Screening Server Actions (/admin/ai-screening/actions.ts)", () => {
  it("redirects anonymous callers via requireSession without touching DB or screening engine", async () => {
    state.session = null
    await expect(screenCampaignForAdminAction(CAMPAIGN_ID)).rejects.toBe(REDIRECT)
    expect(state.redirectTo).toBe(`/auth/login?return_path=${encodeURIComponent("/admin/ai-screening")}`)
    expect(state.calls).toHaveLength(0)
    expect(state.dbServiceCalls).toBe(0)
    expect(runTrustScreeningMock).not.toHaveBeenCalled()
  })

  it("denies non-staff callers strictly via is_admin([moderator, finance, admin]) with zero dbService calls", async () => {
    state.handler = (call) => {
      if (call.target === "rpc:is_admin") return { data: false }
      return { data: null }
    }

    const res = await screenCampaignForAdminAction(CAMPAIGN_ID)
    expect(res.ok).toBe(false)
    if (!res.ok) expect(res.error).toContain("không có quyền")
    expect(state.calls.map((c) => c.target)).toEqual(["rpc:is_admin"])
    expect(op(state.calls[0], "args")).toEqual([{ p_roles: ["moderator", "finance", "admin"] }])
    expect(state.dbServiceCalls).toBe(0)
    expect(runTrustScreeningMock).not.toHaveBeenCalled()
  })

  it("screens a full campaign via dbAs(session.accessToken) including bound account, milestones, and statement freshness", async () => {
    const consoleErrorSpy = vi.spyOn(console, "error").mockImplementation(() => {})
    state.handler = (call) => {
      if (call.target === "rpc:is_admin") return { data: true }
      if (call.target === "rpc:managed_campaigns") {
        return {
          data: {
            id: CAMPAIGN_ID,
            slug: "hoc-bong-vung-cao",
            type: "give",
            status: "in_review",
            organizer_id: ORG_ID,
            title: "Học bổng vùng cao 2026",
            summary: "Tóm tắt hỗ trợ 50 học sinh.",
            story: "Câu chuyện đầy đủ có xác nhận UBND xã.",
            beneficiary_name: "50 học sinh Tiểu học Bản Mây",
            goal_amount: 50_000_000,
            ends_at: "2026-12-31T00:00:00.000Z",
            organizer: {
              user_id: ORG_ID,
              kind: "organization",
              legal_name: "Quỹ Ánh Sáng",
              display_name: "Quỹ Ánh Sáng",
              phone: "0909123456",
              handle: "quy-anh-sang",
              verification_status: "verified",
            },
          },
        }
      }
      if (call.target === "account_bindings") {
        return { data: [{ id: "bind-1", receiving_account_id: ACCOUNT_ID }] }
      }
      if (call.target === "receiving_accounts") {
        return {
          data: {
            id: ACCOUNT_ID,
            owner_user_id: ORG_ID,
            bank_bin: "970436",
            account_number: "0011012345678",
            account_name: "QUY ANH SANG",
            account_kind: "transparent_charity",
            public_statement_url: "https://vcbdigibank.vietcombank.com.vn/sao-ke/001",
            verification_status: "verified",
          },
        }
      }
      if (call.target === "campaign_milestones") {
        return {
          data: [
            {
              id: "m-1",
              campaign_id: CAMPAIGN_ID,
              title: "Đợt 1 mua sách vở",
              description: null,
              target_amount: 20_000_000,
              unlock_note: null,
              sort_order: 1,
            },
          ],
        }
      }
      if (call.target === "rpc:public_campaign_statement_freshness") {
        return { data: [{ campaign_id: CAMPAIGN_ID, last_statement_at: "2026-12-10T00:00:00.000Z" }] }
      }
      return { data: null }
    }

    const res = await screenCampaignForAdminAction(CAMPAIGN_ID)
    expect(res.ok).toBe(true)
    if (res.ok) {
      expect(res.targetLabel).toBe("Học bổng vùng cao 2026")
      expect(res.report.overallScore).toBe(18)
      expect(res.remaining).toBe(59)
      expect(res.limit).toBe(60)
    }

    expect(state.tokens).toEqual(["staff-jwt-token"])
    expect(state.dbServiceCalls).toBe(0)
    expect(state.lastScreeningHasDb).toBe(true)
    expect(state.lastScreeningInput).toMatchObject({
      surface: "admin",
      phone: "0909123456",
      bankBin: "970436",
      bankCode: "VCB",
      accountNumber: "0011012345678",
      accountName: "QUY ANH SANG",
      organizerName: "Quỹ Ánh Sáng",
      organizerLegalName: "Quỹ Ánh Sáng",
      organizerNameSource: "database",
      organizerHandle: "quy-anh-sang",
      organizerVerificationStatus: "verified",
      organizerKind: "organization",
      campaignId: CAMPAIGN_ID,
      campaignSlug: "hoc-bong-vung-cao",
      campaignTitle: "Học bổng vùng cao 2026",
      goalAmountVnd: "50000000",
      milestones: [{ title: "Đợt 1 mua sách vở", targetAmountVnd: "20000000" }],
      statementFreshness: "2026-12-10T00:00:00.000Z",
    })
    expect(deriveScreeningRateLimitKeyMock).toHaveBeenCalledWith("admin", { userId: STAFF_ID })
    expect(consoleErrorSpy).not.toHaveBeenCalled()
  })

  it("degrades cleanly when a moderator lacks finance RLS access to receiving_accounts", async () => {
    state.handler = (call) => {
      if (call.target === "rpc:is_admin") return { data: true }
      if (call.target === "rpc:managed_campaigns") {
        return {
          data: {
            id: CAMPAIGN_ID,
            slug: "chien-dich-mod",
            type: "give",
            status: "in_review",
            organizer_id: ORG_ID,
            title: "Chiến dịch kiểm duyệt",
            summary: "Tóm tắt",
            story: "Nội dung",
            beneficiary_name: "Người thụ hưởng",
            goal_amount: 10_000_000,
            ends_at: null,
            organizer: null,
          },
        }
      }
      if (call.target === "account_bindings") return { error: { code: "42501", message: "permission denied" } }
      if (call.target === "campaign_milestones") return { data: [] }
      if (call.target === "rpc:public_campaign_statement_freshness") return { data: [] }
      return { data: null }
    }

    const res = await screenCampaignForAdminAction(CAMPAIGN_ID)
    expect(res.ok).toBe(true)
    expect(state.lastScreeningInput?.accountNumber).toBeUndefined()
    expect(state.lastScreeningInput?.campaignTitle).toBe("Chiến dịch kiểm duyệt")
  })

  it("rejects invalid UUIDs before consuming a rate-limit slot", async () => {
    const campRes = await screenCampaignForAdminAction("not-a-uuid")
    expect(campRes.ok).toBe(false)
    const accRes = await screenReceivingAccountForAdminAction("not-a-uuid")
    expect(accRes.ok).toBe(false)
    expect(checkScreeningRateLimitMock).not.toHaveBeenCalled()
    expect(runTrustScreeningMock).not.toHaveBeenCalled()
  })

  it("screens a receiving account via dbAs and returns masked account label (never raw account number)", async () => {
    state.handler = (call) => {
      if (call.target === "rpc:is_admin") return { data: true }
      if (call.target === "receiving_accounts") {
        return {
          data: {
            id: ACCOUNT_ID,
            owner_user_id: ORG_ID,
            bank_bin: "970436",
            account_number: "0011012345678",
            account_name: "NGUYEN THI DAO",
            account_kind: "transparent_charity",
            public_statement_url: "https://vcbdigibank.vietcombank.com.vn/sao-ke/001",
            verification_status: "pending",
            bindings: [{ id: "b-1", campaign_id: CAMPAIGN_ID, released_at: null }],
            organizer: {
              user_id: ORG_ID,
              kind: "individual",
              legal_name: "Nguyễn Thị Đào",
              display_name: "Ánh Sáng",
              phone: "0909111222",
              handle: "anh-sang",
              verification_status: "verified",
            },
          },
        }
      }
      return { data: null }
    }

    const res = await screenReceivingAccountForAdminAction(ACCOUNT_ID)
    expect(res.ok).toBe(true)
    if (res.ok) {
      expect(res.targetLabel).toBe("Vietcombank ****5678")
      expect(res.targetLabel).not.toContain("0011012345678")
    }
    expect(state.dbServiceCalls).toBe(0)
    expect(state.lastScreeningInput).toMatchObject({
      surface: "admin",
      bankBin: "970436",
      bankCode: "VCB",
      accountNumber: "0011012345678",
      accountName: "NGUYEN THI DAO",
      organizerLegalName: "Nguyễn Thị Đào",
      organizerNameSource: "database",
      campaignId: CAMPAIGN_ID,
    })
  })

  it("validates ad-hoc form inputs, blocks empty/unsafe inputs, and masks phone/account in response label", async () => {
    const emptyForm = new FormData()
    const emptyRes = await runAdHocAdminScreeningAction(null, emptyForm)
    expect(emptyRes.ok).toBe(false)
    expect(checkScreeningRateLimitMock).not.toHaveBeenCalled()

    const xssForm = new FormData()
    xssForm.set("socialUrl", "javascript:alert(1)")
    const xssRes = await runAdHocAdminScreeningAction(null, xssForm)
    expect(xssRes.ok).toBe(false)
    expect(checkScreeningRateLimitMock).not.toHaveBeenCalled()

    const validForm = new FormData()
    validForm.set("phone", "0909 888 4567")
    validForm.set("bankBin", "970422")
    validForm.set("accountNumber", "0909-111-9012")
    validForm.set("accountName", "NGUYEN VAN A")
    validForm.set("organizerHandle", "@quy-tu-thien")
    validForm.set("campaignText", "Kêu gọi ủng hộ trường học vùng cao minh bạch sao kê.")

    const okRes = await runAdHocAdminScreeningAction(null, validForm)
    expect(okRes.ok).toBe(true)
    if (okRes.ok) {
      expect(okRes.targetLabel).toContain("****4567")
      expect(okRes.targetLabel).toContain("****9012")
      expect(okRes.targetLabel).not.toContain("0909 888 4567")
      expect(okRes.targetLabel).not.toContain("09091119012")
    }
    expect(state.lastScreeningInput).toMatchObject({
      surface: "admin",
      phone: "0909 888 4567",
      bankBin: "970422",
      bankCode: "MB",
      accountNumber: "09091119012",
      organizerNameSource: "user_input",
      organizerHandle: "quy-tu-thien",
    })
  })

  it("enforces the 60 checks/hr admin rate limit with a clear Vietnamese message", async () => {
    state.rateAllowed = false
    state.rateRetryAfterSeconds = 900

    const res = await screenCampaignForAdminAction(CAMPAIGN_ID)
    expect(res.ok).toBe(false)
    if (!res.ok) {
      expect(res.error).toContain("60")
      expect(res.retryAfterSeconds).toBe(900)
    }
    expect(runTrustScreeningMock).not.toHaveBeenCalled()
  })

  it("preserves v101 linkInspection, completeness, accuracyAssessmentVi, and scamIndicatorsVi and uses a Decree-13-safe domain label on URL-only ad-hoc screening (Give v102C)", async () => {
    const v101Report: ScreeningReport = {
      ...SAMPLE_REPORT,
      linkInspection: {
        urlMasked: "charity-check.example/post/42",
        platform: "website",
        platformLabelVi: "Trang web",
        domain: "charity-check.example",
        finalDomain: "redirect-target.example",
        isHttps: true,
        isShortener: false,
        fetchStatus: "fetched",
        fetchNoteVi: "Đã đọc nội dung công khai từ trang đích.",
        extractedPhoneCount: 1,
        extractedBankAccountCount: 2,
        dosafeVerifiedExact: true,
      },
      completeness: {
        score: 70,
        providedCount: 4,
        missingFactsVi: ["Thiếu tài liệu xác nhận từ chính quyền địa phương"],
      },
      ai: {
        ...SAMPLE_REPORT.ai,
        accuracyAssessmentVi: "Thông tin tương đối rõ ràng nhưng cần đối chiếu thêm sao kê.",
        scamIndicatorsVi: ["Trang đích liệt kê hai số tài khoản nhận tiền khác nhau"],
      },
    }
    runTrustScreeningMock.mockResolvedValueOnce(v101Report)

    const urlOnlyForm = new FormData()
    urlOnlyForm.set("socialUrl", "https://charity-check.example/post/42?token=secret_query_token")

    const res = await runAdHocAdminScreeningAction(null, urlOnlyForm)
    expect(res.ok).toBe(true)
    if (res.ok) {
      expect(res.targetLabel).toBe("Liên kết (charity-check.example)")
      expect(res.targetLabel).not.toContain("secret_query_token")
      expect(res.report.linkInspection).toEqual(v101Report.linkInspection)
      expect(res.report.completeness).toEqual(v101Report.completeness)
      expect(res.report.ai.accuracyAssessmentVi).toBe(v101Report.ai.accuracyAssessmentVi)
      expect(res.report.ai.scamIndicatorsVi).toEqual(v101Report.ai.scamIndicatorsVi)
    }
    expect(state.dbServiceCalls).toBe(0)
  })

  it("retries public_campaign_statement_freshness on transient socket drops (DOS/Give#1589)", async () => {
    vi.useFakeTimers()
    try {
      let freshnessAttempts = 0
      const socketErr = {
        code: "",
        message: "TypeError: fetch failed",
        details: "TypeError: fetch failed\n\nCaused by: SocketError: other side closed (UND_ERR_SOCKET)",
        hint: "",
      }
      state.handler = (call) => {
        if (call.target === "rpc:is_admin") return { data: true }
        if (call.target === "rpc:managed_campaigns") {
          return {
            data: {
              id: CAMPAIGN_ID,
              slug: "xay-truong",
              type: "give",
              status: "live",
              organizer_id: ORG_ID,
              title: "Xây trường",
              summary: "Tóm tắt",
              story: "Câu chuyện",
              beneficiary_name: null,
              goal_amount: 100_000_000,
              ends_at: null,
              organizer: null,
            },
          }
        }
        if (call.target === "rpc:public_campaign_statement_freshness") {
          freshnessAttempts += 1
          if (freshnessAttempts === 1) return { data: null, error: socketErr }
          return { data: [{ campaign_id: CAMPAIGN_ID, last_statement_at: "2026-12-10T00:00:00.000Z" }] }
        }
        return { data: [] }
      }

      const pending = screenCampaignForAdminAction(CAMPAIGN_ID)
      await vi.runAllTimersAsync()
      const res = await pending

      expect(res.ok).toBe(true)
      expect(freshnessAttempts).toBe(2)
      expect(state.lastScreeningInput?.statementFreshness).toBe("2026-12-10T00:00:00.000Z")
    } finally {
      vi.useRealTimers()
    }
  })
})
