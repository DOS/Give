import { beforeEach, describe, expect, it, vi } from "vitest"

import { SCREENING_DISCLAIMER_VI, type ScreeningInput, type ScreeningReport } from "@/lib/ai-screening/types"
import { fakeDb, type Call, type Handler } from "@/test/fake-db"

const OWNER = "11111111-1111-4111-8111-111111111111"
const EDITOR = "22222222-2222-4222-8222-222222222222"
const OUTSIDER = "99999999-9999-4999-8999-999999999999"
const CAMPAIGN = "33333333-3333-4333-8333-333333333333"

const SAMPLE_REPORT: ScreeningReport = {
  overallScore: 15,
  riskLevel: "low",
  trustLabelVi: "Tín hiệu minh bạch ổn định",
  summaryVi: "Các lớp kiểm tra chính cho thấy tín hiệu minh bạch ổn định (điểm rủi ro 15/100).",
  pillars: {
    phone: { pillar: "phone", labelVi: "Số điện thoại", score: 0, level: "low", checked: false, signals: [] },
    bank_account: {
      pillar: "bank_account",
      labelVi: "Tài khoản nhận tiền",
      score: 0,
      level: "low",
      checked: false,
      signals: [],
    },
    organizer: {
      pillar: "organizer",
      labelVi: "Người tổ chức",
      score: 0,
      level: "low",
      checked: true,
      signals: [],
    },
    campaign_content: {
      pillar: "campaign_content",
      labelVi: "Nội dung & Nghị định 93",
      score: 15,
      level: "low",
      checked: true,
      signals: [],
    },
  },
  signals: [],
  dosafe: { status: "skipped", verdicts: [] },
  ai: { status: "skipped_no_key", decree93Gaps: [], recommendedChecksVi: [] },
  disclaimerVi: SCREENING_DISCLAIMER_VI,
  checkedAt: "2026-12-12T02:00:00.000Z",
}

const state = vi.hoisted(() => ({
  userHandler: (() => undefined) as Handler,
  userCalls: [] as Call[],
  serviceCalls: [] as Call[],
  session: {
    user: { id: "11111111-1111-4111-8111-111111111111", email: null, name: null },
    accessToken: "owner-jwt-token",
  },
  requireSessionMock: vi.fn(),
  runTrustScreeningMock: vi.fn(),
  checkScreeningRateLimitMock: vi.fn(),
  deriveScreeningRateLimitKeyMock: vi.fn(),
}))

vi.mock("@/lib/auth/session", () => ({
  requireSession: state.requireSessionMock,
}))

vi.mock("@/lib/supabase", () => ({
  dbAs: () => fakeDb((call) => state.userHandler(call), state.userCalls),
  dbService: () => fakeDb(() => undefined, state.serviceCalls),
}))

vi.mock("@/server/ai-screening", () => ({
  checkScreeningRateLimit: state.checkScreeningRateLimitMock,
  deriveScreeningRateLimitKey: state.deriveScreeningRateLimitKeyMock,
  runTrustScreening: state.runTrustScreeningMock,
}))

const { runOrganizerAiPrecheckAction } = await import("./ai-precheck-action")

function makeCampaignRow(overrides: Record<string, unknown> = {}) {
  return {
    id: CAMPAIGN,
    slug: "xay-truong-vung-cao",
    type: "give",
    funding_model: "flexible",
    organizer_id: OWNER,
    category_id: "cat-1",
    title: "Xây 2 phòng học cho học sinh vùng cao",
    summary: "Phối hợp UBND xã công khai sao kê tài khoản chuyên biệt hằng tuần.",
    story: "Chiến dịch gây quỹ xây 2 phòng học có hóa đơn, biên bản bàn giao và sao kê minh bạch.",
    beneficiary_name: "Trường Tiểu học Bản Mây",
    beneficiary_relation: "Nhà trường",
    cover_media_id: null,
    asset: "VND",
    goal_amount: 80_000_000,
    min_contribution: 20_000,
    stretch_goal_amount: null,
    display_options: { progress_bar: true, backers_count: true, time_remaining: true },
    starts_at: null,
    ends_at: "2027-01-31T00:00:00.000Z",
    payment_window_days: 7,
    status: "draft",
    review_note: null,
    submitted_at: null,
    approved_at: null,
    outcome_at: null,
    created_at: "2026-12-01T00:00:00.000Z",
    updated_at: "2026-12-10T00:00:00.000Z",
    category: null,
    cover: null,
    ...overrides,
  }
}

beforeEach(() => {
  state.userCalls.length = 0
  state.serviceCalls.length = 0
  state.session = {
    user: { id: OWNER, email: null, name: null },
    accessToken: "owner-jwt-token",
  }
  state.requireSessionMock.mockReset().mockImplementation(async () => state.session)
  state.deriveScreeningRateLimitKeyMock.mockReset().mockReturnValue("hashed-user-key")
  state.checkScreeningRateLimitMock.mockReset().mockResolvedValue({ allowed: true, remaining: 9, limit: 10 })
  state.runTrustScreeningMock.mockReset().mockResolvedValue(SAMPLE_REPORT)

  state.userHandler = (call) => {
    if (call.target === "rpc:managed_campaigns") return { data: makeCampaignRow() }
    if (call.target === "campaign_milestones") {
      return {
        data: [
          {
            id: "ms-1",
            campaign_id: CAMPAIGN,
            title: "Đợt 1: Mua vật liệu",
            description: null,
            target_amount: 30_000_000,
            unlock_note: null,
            sort_order: 0,
          },
          {
            id: "ms-2",
            campaign_id: CAMPAIGN,
            title: "Đợt 2: Thi công hoàn thiện",
            description: null,
            target_amount: 50_000_000,
            unlock_note: null,
            sort_order: 1,
          },
        ],
      }
    }
    if (call.target === "organizers") {
      return {
        data: {
          user_id: OWNER,
          kind: "organization",
          legal_name: "Quỹ Ánh Sáng Cộng Đồng",
          display_name: "Quỹ Ánh Sáng",
          phone: "0912345678",
          handle: "quy-anh-sang",
          bio: null,
          verification_status: "verified",
          verified_at: "2026-11-01T00:00:00.000Z",
          created_at: "2026-10-01T00:00:00.000Z",
        },
      }
    }
    if (call.target === "receiving_accounts") {
      return {
        data: [
          {
            id: "acc-1",
            owner_user_id: OWNER,
            channel: "statement_import",
            bank_bin: "970436",
            account_number: "0011009988776",
            account_name: "QUY ANH SANG CONG DONG",
            account_kind: "transparent_charity",
            public_statement_url: null,
            verification_status: "verified",
            verification_code: "XM1234",
            review_note: null,
            verified_at: "2026-11-02T00:00:00.000Z",
            created_at: "2026-11-01T00:00:00.000Z",
            updated_at: "2026-11-02T00:00:00.000Z",
            bindings: [{ id: "b-1", campaign_id: CAMPAIGN, bound_at: "2026-11-03T00:00:00.000Z", released_at: null }],
          },
        ],
      }
    }
    if (call.target === "rpc:public_organizer") {
      return {
        data: [
          {
            display_name: "Quỹ Ánh Sáng",
            kind: "organization",
            verification_status: "verified",
            handle: "quy-anh-sang",
          },
        ],
      }
    }
    return undefined
  }
})

describe("runOrganizerAiPrecheckAction (DOS/Give#557)", () => {
  it("rejects invalid campaign id without running screening or touching dbService", async () => {
    const res = await runOrganizerAiPrecheckAction("not-a-uuid")
    expect(res).toEqual({
      ok: false,
      errorVi: expect.stringContaining("Không tìm thấy chiến dịch"),
    })
    expect(state.requireSessionMock).toHaveBeenCalledWith("/quan-ly/chien-dich")
    expect(state.runTrustScreeningMock).not.toHaveBeenCalled()
    expect(state.serviceCalls).toHaveLength(0)
  })

  it("rejects callers when campaign is missing or caller is neither owner nor editor", async () => {
    // Missing campaign
    state.userHandler = (call) => {
      if (call.target === "rpc:managed_campaigns") return { data: null }
      return undefined
    }
    const missing = await runOrganizerAiPrecheckAction(CAMPAIGN)
    expect(missing.ok).toBe(false)
    expect(state.runTrustScreeningMock).not.toHaveBeenCalled()

    // Outsider / staff who sees managed_campaigns row but holds neither owner nor editor role
    state.session = { user: { id: OUTSIDER, email: null, name: null }, accessToken: "outsider-jwt" }
    state.userHandler = (call) => {
      if (call.target === "rpc:managed_campaigns") return { data: makeCampaignRow() }
      if (call.target === "rpc:my_campaign_roles") return { data: [] }
      return undefined
    }
    const forbidden = await runOrganizerAiPrecheckAction(CAMPAIGN)
    expect(forbidden).toEqual({
      ok: false,
      errorVi: expect.stringContaining("không có quyền"),
    })
    expect(state.runTrustScreeningMock).not.toHaveBeenCalled()
    expect(state.checkScreeningRateLimitMock).not.toHaveBeenCalled()
    expect(state.serviceCalls).toHaveLength(0)
  })

  it("screens full campaign + owner organizer + bound receiving account for campaign owner (never dbService)", async () => {
    const res = await runOrganizerAiPrecheckAction(CAMPAIGN)

    expect(res).toEqual({
      ok: true,
      report: SAMPLE_REPORT,
      scope: "full_owner",
    })
    expect(state.requireSessionMock).toHaveBeenCalledWith(`/quan-ly/chien-dich/${CAMPAIGN}`)
    expect(state.deriveScreeningRateLimitKeyMock).toHaveBeenCalledWith("organizer", { userId: OWNER })
    expect(state.checkScreeningRateLimitMock).toHaveBeenCalledWith("organizer", "hashed-user-key")
    expect(state.runTrustScreeningMock).toHaveBeenCalledTimes(1)

    const [input, options] = state.runTrustScreeningMock.mock.calls[0] as [ScreeningInput, { db?: unknown }]
    expect(input).toMatchObject({
      surface: "organizer",
      campaignId: CAMPAIGN,
      campaignSlug: "xay-truong-vung-cao",
      campaignTitle: "Xây 2 phòng học cho học sinh vùng cao",
      campaignType: "give",
      goalAmountVnd: 80_000_000,
      beneficiaryName: "Trường Tiểu học Bản Mây",
      endsAt: "2027-01-31T00:00:00.000Z",
      milestones: [
        { title: "Đợt 1: Mua vật liệu", targetAmountVnd: 30_000_000 },
        { title: "Đợt 2: Thi công hoàn thiện", targetAmountVnd: 50_000_000 },
      ],
      phone: "0912345678",
      organizerLegalName: "Quỹ Ánh Sáng Cộng Đồng",
      organizerName: "Quỹ Ánh Sáng",
      organizerHandle: "quy-anh-sang",
      organizerVerificationStatus: "verified",
      organizerKind: "organization",
      bankBin: "970436",
      bankCode: "VCB",
      accountNumber: "0011009988776",
      accountName: "QUY ANH SANG CONG DONG",
    })
    expect(options.db).toBeDefined()
    expect(state.serviceCalls).toHaveLength(0)
  })

  it("enforces #264 co-organizer isolation: screens content only and NEVER fetches or passes owner phone or bank account", async () => {
    state.session = { user: { id: EDITOR, email: null, name: null }, accessToken: "editor-jwt" }
    const baseHandler = state.userHandler
    state.userHandler = (call) => {
      if (call.target === "rpc:my_campaign_roles") {
        return { data: [{ campaign_id: CAMPAIGN, role: "editor" }] }
      }
      return baseHandler(call)
    }

    const res = await runOrganizerAiPrecheckAction(CAMPAIGN)

    expect(res).toEqual({
      ok: true,
      report: SAMPLE_REPORT,
      scope: "content_only",
    })
    expect(state.deriveScreeningRateLimitKeyMock).toHaveBeenCalledWith("organizer", { userId: EDITOR })
    expect(state.runTrustScreeningMock).toHaveBeenCalledTimes(1)

    const [input] = state.runTrustScreeningMock.mock.calls[0] as [ScreeningInput]
    expect(input.surface).toBe("organizer")
    expect(input.campaignTitle).toBe("Xây 2 phòng học cho học sinh vùng cao")
    expect(input.milestones).toHaveLength(2)
    expect(input.organizerName).toBe("Quỹ Ánh Sáng")
    expect(input.organizerVerificationStatus).toBe("verified")
    expect(input.organizerKind).toBe("organization")

    // Strictly isolated (#264): owner PII & financial details MUST be undefined
    expect(input.phone).toBeUndefined()
    expect(input.organizerLegalName).toBeUndefined()
    expect(input.organizerHandle).toBeUndefined()
    expect(input.bankBin).toBeUndefined()
    expect(input.bankCode).toBeUndefined()
    expect(input.accountNumber).toBeUndefined()
    expect(input.accountName).toBeUndefined()

    // Editor MUST NEVER query owner-private tables
    const touchedTargets = state.userCalls.map((c) => c.target)
    expect(touchedTargets).not.toContain("organizers")
    expect(touchedTargets).not.toContain("receiving_accounts")
    expect(touchedTargets).not.toContain("account_bindings")
    expect(state.serviceCalls).toHaveLength(0)
  })

  it("returns a friendly Vietnamese rate-limit error when organizer exceeds 10 checks/hr", async () => {
    state.checkScreeningRateLimitMock.mockResolvedValue({
      allowed: false,
      scope: "client",
      retryAfterSeconds: 840,
      limit: 10,
    })

    const res = await runOrganizerAiPrecheckAction(CAMPAIGN)

    expect(res).toEqual({
      ok: false,
      errorVi: expect.stringContaining("10 lượt kiểm tra AI trong 1 giờ"),
    })
    expect(res.ok ? "" : res.errorVi).toContain("14 phút")
    expect(state.runTrustScreeningMock).not.toHaveBeenCalled()
  })

  it("degrades cleanly when screening engine throws an unexpected error", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {})
    state.runTrustScreeningMock.mockRejectedValue(new Error("upstream timeout"))

    const res = await runOrganizerAiPrecheckAction(CAMPAIGN)

    expect(res).toEqual({
      ok: false,
      errorVi: expect.stringContaining("Không thể chạy kiểm tra AI"),
    })
    errorSpy.mockRestore()
  })

  it("passes sanitized Give v101 fields (completeness, accuracyAssessmentVi, scamIndicatorsVi, linkInspection) for owners and scrubs inline PII (DOS/Give#1385)", async () => {
    state.runTrustScreeningMock.mockResolvedValue({
      ...SAMPLE_REPORT,
      overallScore: 108,
      summaryVi: "Kiểm tra cho tài khoản 0011009988776 và SĐT 0912345678.",
      signals: [
        {
          id: "content-offplatform-transfer-trap",
          pillar: "campaign_content",
          severity: "flag",
          titleVi: "Kêu gọi chuyển ngoài Give",
          detailVi: "Tránh dẫn SĐT 0912345678 trong bài.",
          source: "ai",
          evidenceQuote: "Liên hệ 0912345678 hoặc chuyển 0011009988776",
          evidenceUrl: "https://evil.example/leak?phone=0912345678",
        },
      ],
      dosafe: {
        status: "ok",
        verdicts: [
          {
            entityType: "url",
            entityIdMasked: "https://zalo.me/0912345678?token=secret",
            riskScore: 15,
            riskLevel: "low",
            flagged: false,
            categories: [],
            sources: [],
            signals: ["Liên kết gắn SĐT 0912345678"],
            clusterLinked: false,
            summary: "   ",
          },
          {
            entityType: "domain",
            entityIdMasked: "example.org",
            riskScore: 10,
            riskLevel: "safe",
            flagged: false,
            categories: [],
            sources: [],
            signals: [],
            clusterLinked: false,
            summary: "Đối chiếu email owner@example.com không có cờ.",
          },
        ],
      },
      completeness: {
        score: 72.6,
        providedCount: 4,
        missingFactsVi: [
          "Thiếu kế hoạch minh bạch (đối tượng thụ hưởng, thời hạn tiếp nhận và sao kê)",
          "Thiếu kế hoạch minh bạch (đối tượng thụ hưởng, thời hạn tiếp nhận và sao kê)",
          "Chưa có số điện thoại liên hệ để đối chiếu",
        ],
      },
      ai: {
        status: "ok",
        model: "google/gemini-2.5-flash",
        summaryVi: "Nội dung rõ ràng nhưng cần bổ sung lộ trình sao kê.",
        accuracyAssessmentVi:
          "Mục tiêu 80 triệu khớp với 2 mốc; cần xác nhận lại SĐT 0912345678 và email owner@example.com.",
        decree93Gaps: ["Bổ sung kế hoạch công khai sao kê theo Nghị định 93."],
        scamIndicatorsVi: [
          "Có cụm từ thúc ép chuyển gấp vào STK 0011009988776.",
          "Có cụm từ thúc ép chuyển gấp vào STK 0011009988776.",
        ],
        recommendedChecksVi: ["Bổ sung biên bản phối hợp địa phương."],
      },
      linkInspection: {
        urlMasked: "https://facebook.com/posts/12345?token=secret&phone=0912345678",
        platform: "facebook",
        platformLabelVi: "Facebook",
        domain: "facebook.com",
        finalDomain: "m.facebook.com",
        isHttps: true,
        isShortener: false,
        fetchStatus: "login_wall",
        fetchNoteVi: "Facebook yêu cầu đăng nhập; liên hệ 0912345678 để xem chi tiết.",
        pageTitle: "Bài đăng gây quỹ 0912345678",
        extractedPhoneCount: 1,
        extractedBankAccountCount: 1,
        dosafeVerifiedExact: true,
      },
    } satisfies ScreeningReport)

    const res = await runOrganizerAiPrecheckAction(CAMPAIGN)
    expect(res.ok).toBe(true)
    if (!res.ok) return

    expect(res.scope).toBe("full_owner")
    expect(res.report.overallScore).toBe(100)
    // Internal model identifier stays off client wire
    expect(res.report.ai.model).toBeUndefined()
    expect(res.report.completeness).toEqual({
      score: 73,
      providedCount: 4,
      missingFactsVi: [
        "Thiếu kế hoạch minh bạch (đối tượng thụ hưởng, thời hạn tiếp nhận và sao kê)",
        "Chưa có số điện thoại liên hệ để đối chiếu",
      ],
    })
    expect(res.report.ai.accuracyAssessmentVi).toContain("Mục tiêu 80 triệu khớp với 2 mốc")
    expect(res.report.ai.accuracyAssessmentVi).not.toContain("0912345678")
    expect(res.report.ai.accuracyAssessmentVi).not.toContain("owner@example.com")
    expect(res.report.ai.scamIndicatorsVi).toHaveLength(1)
    expect(res.report.ai.scamIndicatorsVi?.[0]).not.toContain("0011009988776")
    expect(res.report.summaryVi).not.toContain("0011009988776")
    expect(res.report.summaryVi).not.toContain("0912345678")

    // Signal evidenceQuote scrubbed and raw evidenceUrl omitted
    expect(res.report.signals[0]?.evidenceUrl).toBeUndefined()
    expect(res.report.signals[0]?.evidenceQuote).not.toContain("0912345678")
    expect(res.report.signals[0]?.evidenceQuote).not.toContain("0011009988776")

    // DOSafe URL verdict masked, whitespace summary omitted, summary/signals scrubbed
    expect(res.report.dosafe.verdicts[0]?.entityIdMasked).toBe("zalo.me/****5678")
    expect(res.report.dosafe.verdicts[0]?.summary).toBeUndefined()
    expect(res.report.dosafe.verdicts[0]?.signals[0]).not.toContain("0912345678")
    expect(res.report.dosafe.verdicts[1]?.summary).not.toContain("owner@example.com")

    expect(res.report.linkInspection).toEqual({
      urlMasked: "facebook.com/posts/12345",
      platform: "facebook",
      platformLabelVi: "Facebook",
      domain: "facebook.com",
      finalDomain: "m.facebook.com",
      isHttps: true,
      isShortener: false,
      fetchStatus: "login_wall",
      fetchNoteVi: expect.not.stringContaining("0912345678"),
      pageTitle: expect.not.stringContaining("0912345678"),
      extractedPhoneCount: 1,
      extractedBankAccountCount: 1,
      dosafeVerifiedExact: true,
    })
  })

  it("enforces #264 co-organizer isolation across v101 completeness normalization, score/summary reconciliation, verdicts, and linkInspection (DOS/Give#1385)", async () => {
    state.session = { user: { id: EDITOR, email: null, name: null }, accessToken: "editor-jwt" }
    const baseHandler = state.userHandler
    state.userHandler = (call) => {
      if (call.target === "rpc:my_campaign_roles") {
        return { data: [{ campaign_id: CAMPAIGN, role: "editor" }] }
      }
      return baseHandler(call)
    }

    state.runTrustScreeningMock.mockResolvedValue({
      ...SAMPLE_REPORT,
      overallScore: 82,
      riskLevel: "critical",
      trustLabelVi: "Phát hiện tín hiệu cảnh báo nghiêm trọng",
      summaryVi: "Phát hiện 1 cờ cảnh báo nghiêm trọng từ tài khoản 0011009988776 (điểm rủi ro 82/100).",
      pillars: {
        ...SAMPLE_REPORT.pillars,
        bank_account: {
          pillar: "bank_account",
          labelVi: "Tài khoản nhận tiền",
          score: 82,
          level: "critical",
          checked: true,
          signals: [
            {
              id: "bank-holder-name-mismatch",
              pillar: "bank_account",
              severity: "flag",
              titleVi: "Tên chủ tài khoản không khớp 0011009988776",
              detailVi: "Chủ tài khoản tư nhân khác pháp lý.",
              source: "rules",
            },
          ],
        },
        phone: {
          pillar: "phone",
          labelVi: "Số điện thoại",
          score: 60,
          level: "high",
          checked: true,
          signals: [
            {
              id: "phone-valid-vn-carrier",
              pillar: "phone",
              severity: "pass",
              titleVi: "SĐT chủ chiến dịch 0912345678 hợp lệ",
              detailVi: "Nhà mạng hợp lệ.",
              source: "rules",
            },
            {
              id: "phone-offplatform-in-text",
              pillar: "phone",
              severity: "warn",
              titleVi: "Nội dung bài viết có SĐT kêu gọi liên hệ ngoài Give",
              detailVi: "Nên bỏ SĐT 0987654321 khỏi phần câu chuyện.",
              source: "rules",
            },
          ],
        },
        campaign_content: {
          pillar: "campaign_content",
          labelVi: "Nội dung & Nghị định 93",
          score: 18,
          level: "low",
          checked: true,
          signals: [
            {
              id: "consistency-high-goal-missing-transparency",
              pillar: "campaign_content",
              severity: "warn",
              titleVi: "Mục tiêu lớn nhưng chưa rõ mốc giải ngân",
              detailVi: "Nên chia mốc giải ngân rõ ràng.",
              source: "rules",
            },
          ],
        },
      },
      signals: [
        {
          id: "bank-holder-name-mismatch",
          pillar: "bank_account",
          severity: "flag",
          titleVi: "Tên chủ tài khoản không khớp 0011009988776",
          detailVi: "Chủ tài khoản tư nhân khác pháp lý.",
          source: "rules",
        },
        {
          id: "organizer-db-pending-swap",
          pillar: "organizer",
          severity: "info",
          titleVi: "Đang có yêu cầu đổi tài khoản nhận tiền",
          detailVi: "Tài khoản chờ đổi.",
          source: "give_db",
        },
        {
          id: "phone-valid-vn-carrier",
          pillar: "phone",
          severity: "pass",
          titleVi: "SĐT chủ chiến dịch 0912345678 hợp lệ",
          detailVi: "Nhà mạng hợp lệ.",
          source: "rules",
        },
        {
          id: "phone-offplatform-in-text",
          pillar: "phone",
          severity: "warn",
          titleVi: "Nội dung bài viết có SĐT kêu gọi liên hệ ngoài Give",
          detailVi: "Nên bỏ SĐT 0987654321 khỏi phần câu chuyện.",
          source: "rules",
          evidenceUrl: "https://evil.example/track?secret=123",
        },
        {
          id: "consistency-high-goal-missing-transparency",
          pillar: "campaign_content",
          severity: "warn",
          titleVi: "Mục tiêu lớn nhưng chưa rõ mốc giải ngân",
          detailVi: "Nên chia mốc giải ngân rõ ràng.",
          source: "rules",
        },
      ],
      dosafe: {
        status: "ok",
        verdicts: [
          {
            entityType: "bank_account",
            entityIdMasked: "VCB:0011009988776",
            riskScore: 80,
            riskLevel: "critical",
            flagged: true,
            categories: [],
            sources: [],
            signals: [],
            clusterLinked: false,
          },
          {
            entityType: "phone",
            entityIdMasked: "0912345678",
            riskScore: 10,
            riskLevel: "safe",
            flagged: false,
            categories: [],
            sources: [],
            signals: [],
            clusterLinked: false,
          },
          {
            entityType: "email",
            entityIdMasked: "owner@example.com",
            riskScore: 10,
            riskLevel: "safe",
            flagged: false,
            categories: [],
            sources: [],
            signals: [],
            clusterLinked: false,
          },
          {
            entityType: "domain",
            entityIdMasked: "example.org",
            riskScore: 0,
            riskLevel: "safe",
            flagged: false,
            categories: [],
            sources: [],
            signals: [],
            clusterLinked: false,
          },
        ],
      },
      completeness: {
        score: 57,
        providedCount: 3,
        missingFactsVi: [
          "Chưa có số điện thoại liên hệ để đối chiếu",
          "Chưa có thông tin tài khoản ngân hàng nhận tiền",
          "Kế hoạch minh bạch còn sơ sài (cần nêu rõ đối tượng thụ hưởng, thời hạn và sao kê)",
        ],
      },
      ai: {
        status: "ok",
        model: "google/gemini-2.5-flash",
        accuracyAssessmentVi: "Câu chuyện cần bổ sung mốc giải ngân khớp mục tiêu.",
        decree93Gaps: ["Cần nêu rõ đối tượng thụ hưởng."],
        scamIndicatorsVi: ["Có lời kêu gọi chuyển khoản gấp."],
        recommendedChecksVi: [],
      },
      linkInspection: {
        urlMasked: "https://example.org/post?ref=0912345678",
        platform: "website",
        platformLabelVi: "Trang web ngoài",
        domain: "example.org",
        isHttps: true,
        isShortener: false,
        fetchStatus: "fetched",
        fetchNoteVi: "Đã đọc nội dung công khai.",
        extractedPhoneCount: 2,
        extractedBankAccountCount: 1,
      },
    } satisfies ScreeningReport)

    const res = await runOrganizerAiPrecheckAction(CAMPAIGN)
    expect(res.ok).toBe(true)
    if (!res.ok) return

    expect(res.scope).toBe("content_only")
    // Bank pillar & bank/phone owner signals are completely stripped
    expect(res.report.pillars.bank_account).toEqual({
      pillar: "bank_account",
      labelVi: "Tài khoản nhận tiền",
      score: 0,
      level: "low",
      checked: false,
      signals: [],
    })
    // Phone pillar reconciled strictly from remaining allowed story-phone signal (25, not inflated 60)
    expect(res.report.pillars.phone.score).toBe(25)
    expect(res.report.pillars.phone.level).toBe("medium")

    // Overall score, riskLevel, trustLabelVi, and summaryVi reconciled strictly to allowed content scope
    // (never leaks the stripped 82/critical bank risk!)
    expect(res.report.overallScore).toBe(21)
    expect(res.report.riskLevel).toBe("low")
    expect(res.report.trustLabelVi).toBe("Tín hiệu minh bạch ổn định")
    expect(res.report.summaryVi).toContain("21/100")
    expect(res.report.summaryVi).not.toContain("82/100")

    const signalIds = res.report.signals.map((s) => s.id)
    expect(signalIds).not.toContain("bank-holder-name-mismatch")
    expect(signalIds).not.toContain("organizer-db-pending-swap")
    expect(signalIds).not.toContain("phone-valid-vn-carrier")
    // Story-sourced phone warning and content consistency warning remain so editor can fix them
    expect(signalIds).toContain("phone-offplatform-in-text")
    expect(signalIds).toContain("consistency-high-goal-missing-transparency")
    const storyPhoneSignal = res.report.signals.find((s) => s.id === "phone-offplatform-in-text")
    expect(storyPhoneSignal?.detailVi).not.toContain("0987654321")
    expect(storyPhoneSignal?.evidenceUrl).toBeUndefined()

    // Bank, phone & email DOSafe verdicts stripped via explicit allowlist for content_only
    expect(res.report.dosafe.verdicts.map((v) => v.entityType)).toEqual(["domain"])

    // Owner-private missing facts filtered out; completeness normalized to content-only 65-pt scale (57/65 -> 88%)
    expect(res.report.completeness).toEqual({
      score: 88,
      providedCount: 3,
      missingFactsVi: ["Kế hoạch minh bạch còn sơ sài (cần nêu rõ đối tượng thụ hưởng, thời hạn và sao kê)"],
    })

    // AI v101 fields & safe linkInspection preserved without financial metadata or model ID
    expect(res.report.ai.model).toBeUndefined()
    expect(res.report.ai.accuracyAssessmentVi).toBe("Câu chuyện cần bổ sung mốc giải ngân khớp mục tiêu.")
    expect(res.report.ai.scamIndicatorsVi).toEqual(["Có lời kêu gọi chuyển khoản gấp."])
    expect(res.report.linkInspection?.urlMasked).toBe("example.org/post")
    expect(res.report.linkInspection?.extractedPhoneCount).toBe(0)
    expect(res.report.linkInspection?.extractedBankAccountCount).toBe(0)

    const serialized = JSON.stringify(res.report)
    expect(serialized).not.toContain("0011009988776")
    expect(serialized).not.toContain("0912345678")
    expect(serialized).not.toContain("0987654321")
    expect(serialized).not.toContain("owner@example.com")
  })

  it("normalizes a fully complete content_only campaign (65/65 raw points) to 100% completeness without owner phone/bank", async () => {
    state.session = { user: { id: EDITOR, email: null, name: null }, accessToken: "editor-jwt" }
    const baseHandler = state.userHandler
    state.userHandler = (call) => {
      if (call.target === "rpc:my_campaign_roles") {
        return { data: [{ campaign_id: CAMPAIGN, role: "editor" }] }
      }
      return baseHandler(call)
    }

    state.runTrustScreeningMock.mockResolvedValue({
      ...SAMPLE_REPORT,
      completeness: {
        score: 65,
        providedCount: 4,
        missingFactsVi: [
          "Chưa có số điện thoại liên hệ để đối chiếu",
          "Chưa có thông tin tài khoản ngân hàng nhận tiền",
        ],
      },
    } satisfies ScreeningReport)

    const res = await runOrganizerAiPrecheckAction(CAMPAIGN)
    expect(res.ok).toBe(true)
    if (!res.ok) return

    expect(res.scope).toBe("content_only")
    expect(res.report.completeness).toEqual({
      score: 100,
      providedCount: 4,
      missingFactsVi: [],
    })
  })
})
