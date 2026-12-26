// @vitest-environment happy-dom
/**
 * Covers `/admin/ai-screening` Admin 4-Layer AI & DOSafe Screening Workbench
 * (`AdminAiScreeningPage` + `AiScreeningWorkbench`, DOS/Give#556):
 * - `robots: { index: false, follow: false }`, `requireSession`, strict RBAC
 *   via `getCachedAdminRoles` (`moderates || finance`, else `notFound()`),
 *   and ZERO `dbService()` calls.
 * - Role-scoped queue loading (pending campaigns, pending receiving accounts,
 *   open campaign reports without `reporter_id`), PII masking (`****XXXX`),
 *   deep-link query params (`?campaignId=`, `?accountId=`, `?phone=`, `?tab=`),
 *   accessible tabs & disclaimer, DESIGN.md single primary button invariant,
 *   and interactive 1-click inline 4-pillar screening report rendering.
 */
import { act, createElement } from "react"
import { Window } from "happy-dom"
import { createRoot } from "react-dom/client"
import { renderToStaticMarkup } from "react-dom/server"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import {
  DOSAFE_ORGANIZATION_VERDICT_NOTE_VI,
  SCREENING_DISCLAIMER_VI,
  type ScreeningReport,
} from "@/lib/ai-screening/types"
import { MODERATION_ROLES } from "@/lib/evidence-moderation"
import { FINANCE_ROLES } from "@/lib/receiving-accounts"
import { fakeDb, op, type Call, type Handler } from "@/test/fake-db"

import type { AdminScreeningActionResult } from "./types"

const STAFF_ID = "11111111-1111-4111-8111-111111111111"
const ORG_ID = "22222222-2222-4222-8222-222222222222"
const CAMP_PENDING_ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"
const CAMP_REPORTED_ID = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb"
const ACCOUNT_PENDING_ID = "cccccccc-cccc-4ccc-8ccc-cccccccccccc"

const NOT_FOUND = Symbol("notFound")
const REDIRECT = Symbol("redirect")

const SAMPLE_REPORT: ScreeningReport = {
  overallScore: 62,
  riskLevel: "high",
  trustLabelVi: "Có dấu hiệu rủi ro cao",
  summaryVi: "Phát hiện dấu hiệu rủi ro cao cần đối chiếu sao kê và giấy tờ pháp lý.",
  pillars: {
    phone: {
      pillar: "phone",
      labelVi: "Số điện thoại",
      score: 10,
      level: "low",
      checked: true,
      signals: [
        {
          id: "phone-ok",
          pillar: "phone",
          severity: "pass",
          titleVi: "Định dạng số điện thoại Việt Nam hợp lệ",
          detailVi: "Số điện thoại ****4567 hợp lệ.",
          source: "rules",
        },
      ],
    },
    bank_account: {
      pillar: "bank_account",
      labelVi: "Tài khoản nhận tiền",
      score: 62,
      level: "high",
      checked: true,
      signals: [
        {
          id: "bank-reuse",
          pillar: "bank_account",
          severity: "flag",
          titleVi: "Phát hiện tái sử dụng tài khoản",
          detailVi: "Tài khoản cần kiểm tra quy định tài khoản chuyên biệt theo Nghị định 93.",
          source: "give_db",
        },
      ],
    },
    organizer: {
      pillar: "organizer",
      labelVi: "Người tổ chức",
      score: 20,
      level: "low",
      checked: true,
      signals: [],
    },
    campaign_content: {
      pillar: "campaign_content",
      labelVi: "Nội dung & Nghị định 93",
      score: 40,
      level: "medium",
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
        riskScore: 70,
        riskLevel: "high",
        flagged: true,
        categories: ["charity_impersonation"],
        sources: ["dosafe"],
        signals: ["Trùng cụm cảnh báo cộng đồng"],
        clusterLinked: true,
        summary: "Tài khoản xuất hiện trong cảnh báo lừa đảo.",
      },
    ],
  },
  ai: {
    status: "ok",
    model: "gemini-2.5-flash",
    summaryVi: "Cần xác minh lại thông tin bệnh viện thụ hưởng.",
    decree93Gaps: ["Thiếu thời hạn kết thúc tiếp nhận đóng góp rõ ràng."],
    recommendedChecksVi: ["Yêu cầu bổ sung giấy xác nhận của cơ sở y tế."],
  },
  disclaimerVi: SCREENING_DISCLAIMER_VI,
  checkedAt: "2026-12-12T03:00:00.000Z",
}

const state = vi.hoisted(() => ({
  session: {
    user: { id: "11111111-1111-4111-8111-111111111111", email: "staff@dos.me", name: "Nhân sự" },
    accessToken: "staff-jwt",
  } as { user: { id: string; email: string; name: string }; accessToken: string } | null,
  redirectTo: null as string | null,
  handler: (() => undefined) as Handler,
  calls: [] as Call[],
  dbServiceCalls: 0,
}))

vi.mock("next/navigation", () => ({
  notFound: () => {
    throw NOT_FOUND
  },
  redirect: (url: string) => {
    state.redirectTo = url
    throw REDIRECT
  },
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
  dbAs: vi.fn((_token?: string) => fakeDb((call) => state.handler(call), state.calls)),
  dbService: vi.fn(() => {
    state.dbServiceCalls += 1
    throw new Error("dbService must NEVER be called in /admin/ai-screening")
  }),
}))

const screenCampaignMock = vi.hoisted(() =>
  vi.fn(async (_id: string): Promise<AdminScreeningActionResult> => ({
    ok: true,
    report: SAMPLE_REPORT,
    targetLabel: "Học bổng vùng cao",
    remaining: 59,
    limit: 60,
  }))
)
const screenAccountMock = vi.hoisted(() =>
  vi.fn(async (_id: string): Promise<AdminScreeningActionResult> => ({
    ok: true,
    report: SAMPLE_REPORT,
    targetLabel: "Vietcombank ****5678",
    remaining: 58,
    limit: 60,
  }))
)
const runAdHocMock = vi.hoisted(() =>
  vi.fn(async (_prev: AdminScreeningActionResult | null, _form: FormData): Promise<AdminScreeningActionResult> => ({
    ok: true,
    report: SAMPLE_REPORT,
    targetLabel: "SĐT ****4567",
    remaining: 57,
    limit: 60,
  }))
)

vi.mock("./actions", () => ({
  screenCampaignForAdminAction: screenCampaignMock,
  screenReceivingAccountForAdminAction: screenAccountMock,
  runAdHocAdminScreeningAction: runAdHocMock,
}))

const { default: AdminAiScreeningPage, metadata } = await import("./page")
const { AiScreeningWorkbench } = await import("./AiScreeningWorkbench")
const parser = new new Window().DOMParser()
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

function setupDb({ moderates = false, finance = false, admin = false } = {}) {
  state.handler = (call) => {
    if (call.target === "rpc:is_admin") {
      const roles = (op(call, "args")?.[0] as { p_roles?: readonly string[] } | undefined)?.p_roles ?? []
      if (roles === MODERATION_ROLES || roles.includes("moderator")) return { data: moderates }
      if (roles === FINANCE_ROLES || roles.includes("finance")) return { data: finance }
      return { data: admin }
    }
    if (call.target === "rpc:managed_campaigns") {
      const args = op(call, "args")?.[0] as { p_campaign_id?: string } | undefined
      if (args?.p_campaign_id === CAMP_REPORTED_ID) {
        return {
          data: {
            id: CAMP_REPORTED_ID,
            slug: "chien-dich-bi-bao-cao",
            title: "Chiến dịch bị báo cáo",
          },
        }
      }
      if (op(call, "eq")?.[0] === "status") {
        return {
          data: [
            {
              id: CAMP_PENDING_ID,
              slug: "hoc-bong-vung-cao",
              type: "give",
              status: "in_review",
              title: "Học bổng vùng cao",
              goal_amount: 50_000_000,
              submitted_at: "2026-12-10T08:00:00.000Z",
              organizer: {
                user_id: ORG_ID,
                kind: "organization",
                legal_name: "Quỹ Ánh Sáng",
                display_name: "Ánh Sáng",
                phone: "0909124567",
                verification_status: "verified",
              },
            },
          ],
        }
      }
      return {
        data: [
          {
            id: CAMP_REPORTED_ID,
            slug: "chien-dich-bi-bao-cao",
            title: "Chiến dịch bị báo cáo",
            status: "live",
            organizer: { display_name: "Nhóm Thiện Nguyện" },
          },
        ],
      }
    }
    if (call.target === "campaign_reports") {
      return {
        data: [
          {
            id: "rep-1",
            campaign_id: CAMP_REPORTED_ID,
            reason_code: "fraud_or_impersonation",
            details: "Nghi mạo danh.",
            status: "open",
            action_taken: null,
            resolution_note: null,
            handled_at: null,
            created_at: "2026-12-11T08:00:00.000Z",
            updated_at: "2026-12-11T08:00:00.000Z",
          },
        ],
      }
    }
    if (call.target === "receiving_accounts") {
      if (op(call, "eq")?.[0] === "id") {
        return {
          data: {
            id: ACCOUNT_PENDING_ID,
            bank_bin: "970436",
            account_number: "0011012345678",
          },
        }
      }
      return {
        data: [
          {
            id: ACCOUNT_PENDING_ID,
            owner_user_id: ORG_ID,
            channel: "statement_import",
            bank_bin: "970436",
            account_number: "0011012345678",
            account_name: "QUY ANH SANG",
            account_kind: "transparent_charity",
            public_statement_url: null,
            verification_status: "pending",
            verification_code: "XM1234",
            review_note: null,
            verified_at: null,
            created_at: "2026-12-09T10:00:00.000Z",
            updated_at: "2026-12-09T10:00:00.000Z",
            bindings: [],
            organizer: {
              user_id: ORG_ID,
              kind: "organization",
              legal_name: "Quỹ Ánh Sáng",
              display_name: "Ánh Sáng",
              phone: "0909124567",
              verification_status: "verified",
            },
          },
        ],
      }
    }
    return { data: [] }
  }
}

async function renderPage(searchParams?: Record<string, string | string[] | undefined>) {
  const el = await AdminAiScreeningPage(searchParams ? { searchParams: Promise.resolve(searchParams) } : {})
  const html = renderToStaticMarkup(el)
  return { html, doc: parser.parseFromString(html, "text/html") }
}

beforeEach(() => {
  state.session = {
    user: { id: STAFF_ID, email: "staff@dos.me", name: "Nhân sự" },
    accessToken: "staff-jwt",
  }
  state.redirectTo = null
  state.calls.length = 0
  state.dbServiceCalls = 0
  screenCampaignMock.mockClear()
  screenAccountMock.mockClear()
  runAdHocMock.mockClear()
})

afterEach(() => {
  vi.restoreAllMocks()
})

describe("AdminAiScreeningPage (/admin/ai-screening, DOS/Give#556)", () => {
  it("sets noindex/nofollow metadata and redirects guests while preserving safe query params", async () => {
    expect(metadata.robots).toEqual({ index: false, follow: false })
    state.session = null

    await expect(renderPage({ campaignId: CAMP_PENDING_ID })).rejects.toBe(REDIRECT)
    expect(state.redirectTo).toBe(
      `/auth/login?return_path=${encodeURIComponent(`/admin/ai-screening?campaignId=${CAMP_PENDING_ID}`)}`
    )
    expect(state.calls).toHaveLength(0)
    expect(state.dbServiceCalls).toBe(0)
  })

  it("returns 404 for non-staff callers before running any queue query and never calls dbService", async () => {
    setupDb({ moderates: false, finance: false, admin: false })
    await expect(renderPage()).rejects.toBe(NOT_FOUND)
    expect(state.calls.map((c) => c.target)).toEqual(["rpc:is_admin", "rpc:is_admin"])
    expect(state.dbServiceCalls).toBe(0)
  })

  it("renders moderator queues (pending campaigns + open reports without reporter_id), masks phone, and displays disclaimer", async () => {
    setupDb({ moderates: true, finance: false, admin: false })
    const { html, doc } = await renderPage()

    expect(state.dbServiceCalls).toBe(0)
    expect(state.calls.some((c) => c.target === "receiving_accounts")).toBe(false)

    // Reporter anonymity check on campaign_reports select columns
    const reportCall = state.calls.find((c) => c.target === "campaign_reports")
    expect(reportCall).toBeTruthy()
    const reportSelect = String(op(reportCall!, "select")?.[0] ?? "")
    expect(reportSelect).not.toContain("reporter_id")
    expect(reportSelect).not.toContain("handled_by")

    expect(html).toContain("Học bổng vùng cao")
    expect(html).toContain("Chiến dịch bị báo cáo")
    expect(html).toContain("****4567")
    expect(html).not.toContain("0909124567")
    expect(html).toContain(SCREENING_DISCLAIMER_VI)

    // Accessible tablist
    const tabs = [...doc.querySelectorAll('[role="tab"]')]
    expect(tabs).toHaveLength(3)
    expect(tabs[0]?.getAttribute("aria-selected")).toBe("true")
    expect(tabs[1]?.getAttribute("aria-selected")).toBe("false")
    expect(tabs[2]?.getAttribute("aria-selected")).toBe("false")
    expect(tabs[2]?.textContent).toContain("Trợ lý DOS Claw")
  })

  it("renders finance-only queue with masked bank account numbers and never queries campaign_reports", async () => {
    setupDb({ moderates: false, finance: true, admin: false })
    const { html } = await renderPage({ accountId: ACCOUNT_PENDING_ID })

    expect(state.dbServiceCalls).toBe(0)
    expect(state.calls.some((c) => c.target === "campaign_reports")).toBe(false)
    expect(html).toContain("Vietcombank")
    expect(html).toContain("****5678")
    expect(html).not.toContain("0011012345678")
    expect(html).toContain("Mục đang chọn thẩm định")
  })

  it("activates lookup tab and prefills phone when ?phone=... is provided, and keeps max 1 primary button per visible tab", async () => {
    setupDb({ moderates: true, finance: true, admin: true })
    const { doc } = await renderPage({ phone: "0909123456" })

    expect(doc.querySelector("#ai-tab-lookup")?.getAttribute("aria-selected")).toBe("true")
    expect(doc.querySelector("#lookup-phone")?.getAttribute("value")).toBe("0909123456")

    const visibleLookupPanel = doc.querySelector('[role="tabpanel"][aria-labelledby="ai-tab-lookup"]')!
    expect(visibleLookupPanel.hasAttribute("hidden")).toBe(false)
    expect(visibleLookupPanel.querySelectorAll(".btn-primary")).toHaveLength(1)
  })

  it("activates assistant tab with linked campaign context when ?tab=assistant&campaignId=... is provided, with zero dbService and zero nested cards", async () => {
    setupDb({ moderates: true, finance: false, admin: false })
    const { html, doc } = await renderPage({ tab: "assistant", campaignId: CAMP_PENDING_ID })

    expect(state.dbServiceCalls).toBe(0)
    expect(doc.querySelector("#ai-tab-assistant")?.getAttribute("aria-selected")).toBe("true")
    const visibleAssistantPanel = doc.querySelector('[role="tabpanel"][aria-labelledby="ai-tab-assistant"]')!
    expect(visibleAssistantPanel.hasAttribute("hidden")).toBe(false)
    expect(visibleAssistantPanel.querySelectorAll(".btn-primary")).toHaveLength(0)
    expect(visibleAssistantPanel.querySelectorAll(".card .card")).toHaveLength(0)
    expect(html).toContain("Học bổng vùng cao")
    expect(html).toContain(
      "Phiên thẩm định nội bộ cho quản trị viên — dữ liệu nhạy cảm được lọc theo Nghị định 13 và giữ ẩn danh người báo cáo."
    )
    expect(html).not.toContain("0909124567")
  })

  it("runs 1-click screening inline and renders 4 pillars, DOSafe verdicts, AI Decree 93 gaps, and human checklist", async () => {
    const container = document.createElement("div")
    document.body.appendChild(container)
    const root = createRoot(container)

    try {
      await act(async () => {
        root.render(
          createElement(AiScreeningWorkbench, {
            canModerate: true,
            canFinance: false,
            initialTab: "queue",
            initialTarget: {
              kind: "campaign",
              id: CAMP_PENDING_ID,
              label: "Học bổng vùng cao",
              slug: "hoc-bong-vung-cao",
            },
            pendingCampaigns: [],
            pendingAccounts: [],
            openReports: [],
            queueLoadWarnings: [],
            screenCampaignAction: screenCampaignMock,
            screenAccountAction: screenAccountMock,
            runAdHocAction: runAdHocMock,
          })
        )
      })

      const trigger = container.querySelector("button.btn-primary") as HTMLButtonElement | null
      expect(trigger).not.toBeNull()
      expect(trigger!.textContent).toContain("Chạy AI + DOSafe thẩm định 4 lớp")

      await act(async () => {
        trigger!.click()
      })

      expect(screenCampaignMock).toHaveBeenCalledWith(CAMP_PENDING_ID)
      const text = container.textContent ?? ""
      expect(text).toContain("62/100")
      expect(text).toContain("Có dấu hiệu rủi ro cao")
      expect(text).toContain("Tài khoản ngân hàng")
      expect(text).toContain("VCB:****5678")
      expect(text).toContain("Có cờ cảnh báo")
      expect(text).toContain("Liên kết cụm lừa đảo")
      expect(text).toContain("AI: đã phân tích")
      expect(text).not.toContain("gemini-2.5-flash")
      expect(text).toContain("Thiếu thời hạn kết thúc tiếp nhận đóng góp rõ ràng.")
      expect(text).toContain("Yêu cầu bổ sung giấy xác nhận của cơ sở y tế.")
    } finally {
      await act(async () => {
        root.unmount()
      })
      container.remove()
    }
  })

  it("renders neutral Vietnamese DOSafe badges (never green safe), localized entity types, org caveat note, and info signal badge (DOS/Give#1009)", async () => {
    const honestReport: ScreeningReport = {
      ...SAMPLE_REPORT,
      overallScore: 15,
      riskLevel: "low",
      trustLabelVi: "Tín hiệu minh bạch ổn định",
      pillars: {
        ...SAMPLE_REPORT.pillars,
        organizer: {
          pillar: "organizer",
          labelVi: "Người tổ chức",
          score: 18,
          level: "low",
          checked: true,
          signals: [
            {
              id: "organizer-kind-organization-unverified",
              pillar: "organizer",
              severity: "info",
              titleVi: "Hồ sơ khai báo tư cách tổ chức — cần đối chiếu MST / giấy phép pháp nhân khi duyệt",
              detailVi: "Người tổ chức tự khai báo là tổ chức nhưng chưa hoàn tất xác minh trên Give.",
              source: "rules",
            },
          ],
        },
      },
      dosafe: {
        status: "ok",
        verdicts: [
          {
            entityType: "organization",
            entityIdMasked: "Công ty TNHH DOS",
            riskScore: 15,
            riskLevel: "safe",
            flagged: false,
            categories: [],
            sources: ["dosafe"],
            signals: [],
            clusterLinked: false,
          },
          {
            entityType: "phone",
            entityIdMasked: "****4567",
            riskScore: 10,
            riskLevel: "low",
            flagged: false,
            categories: [],
            sources: ["dosafe"],
            signals: [],
            clusterLinked: false,
          },
          {
            entityType: "domain",
            entityIdMasked: "quy.example.org",
            riskScore: 45,
            riskLevel: "medium",
            flagged: false,
            categories: [],
            sources: ["dosafe"],
            signals: [],
            clusterLinked: false,
          },
          {
            entityType: "url",
            entityIdMasked: "evil.example/donate",
            riskScore: 65,
            riskLevel: "high",
            flagged: false,
            categories: [],
            sources: ["dosafe"],
            signals: [],
            clusterLinked: false,
          },
          {
            entityType: "telegram",
            entityIdMasked: "@scam_group",
            riskScore: 90,
            riskLevel: "critical",
            flagged: false,
            categories: [],
            sources: ["dosafe"],
            signals: [],
            clusterLinked: false,
          },
          {
            entityType: "email",
            entityIdMasked: "a***@example.com",
            riskScore: 80,
            riskLevel: "safe",
            flagged: true,
            categories: [],
            sources: ["dosafe"],
            signals: [],
            clusterLinked: false,
          },
          {
            entityType: "facebook",
            entityIdMasked: "quy.anh.sang",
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
    }

    const customScreenCampaign = vi.fn(async (): Promise<AdminScreeningActionResult> => ({
      ok: true,
      report: honestReport,
      targetLabel: "Chiến dịch thử nghiệm",
      remaining: 59,
      limit: 60,
    }))

    const container = document.createElement("div")
    document.body.appendChild(container)
    const root = createRoot(container)

    try {
      await act(async () => {
        root.render(
          createElement(AiScreeningWorkbench, {
            canModerate: true,
            canFinance: false,
            initialTab: "queue",
            initialTarget: {
              kind: "campaign",
              id: CAMP_PENDING_ID,
              label: "Chiến dịch thử nghiệm",
              slug: "chien-dich-thu-nghiem",
            },
            pendingCampaigns: [],
            pendingAccounts: [],
            openReports: [],
            queueLoadWarnings: [],
            screenCampaignAction: customScreenCampaign,
            screenAccountAction: screenAccountMock,
            runAdHocAction: runAdHocMock,
          })
        )
      })

      const trigger = container.querySelector("button.btn-primary") as HTMLButtonElement | null
      await act(async () => {
        trigger!.click()
      })

      // Non-flagged organization safe verdict must use neutral tone and honest Vietnamese copy
      const orgRow = container.querySelector('[data-dosafe-verdict="organization"]')!
      expect(orgRow).not.toBeNull()
      expect(orgRow.textContent).toContain("Tên tổ chức (nhập tay)")
      expect(orgRow.textContent).toContain("Chưa thấy cảnh báo")
      expect(orgRow.textContent).toContain(DOSAFE_ORGANIZATION_VERDICT_NOTE_VI)
      expect(orgRow.textContent).not.toMatch(/\bsafe\b/i)
      expect(orgRow.textContent).not.toMatch(/\borganization\b/i)

      const orgBadge = orgRow.querySelector("[data-dosafe-verdict-badge]")!
      expect(orgBadge.className).toContain("bg-surface")
      expect(orgBadge.className).toContain("text-muted")
      expect(orgBadge.className).not.toContain("bg-primary-soft")
      expect(orgBadge.className).not.toContain("text-primary")

      // All other entity types & risk levels localized cleanly
      const phoneRow = container.querySelector('[data-dosafe-verdict="phone"]')!
      expect(phoneRow.textContent).toContain("Số điện thoại")
      expect(phoneRow.textContent).toContain("Rủi ro thấp")
      expect(phoneRow.textContent).not.toContain(DOSAFE_ORGANIZATION_VERDICT_NOTE_VI)
      expect(phoneRow.querySelector("[data-dosafe-verdict-badge]")!.className).toContain("text-muted")

      const domainRow = container.querySelector('[data-dosafe-verdict="domain"]')!
      expect(domainRow.textContent).toContain("Tên miền")
      expect(domainRow.textContent).toContain("Rủi ro trung bình")
      expect(domainRow.querySelector("[data-dosafe-verdict-badge]")!.className).toContain("bg-warning-soft")

      const urlRow = container.querySelector('[data-dosafe-verdict="url"]')!
      expect(urlRow.textContent).toContain("Liên kết")
      expect(urlRow.textContent).toContain("Rủi ro cao")
      expect(urlRow.querySelector("[data-dosafe-verdict-badge]")!.className).toContain("bg-danger-soft")

      const tgRow = container.querySelector('[data-dosafe-verdict="telegram"]')!
      expect(tgRow.textContent).toContain("Telegram")
      expect(tgRow.textContent).toContain("Rủi ro rất cao")
      expect(tgRow.querySelector("[data-dosafe-verdict-badge]")!.className).toContain("bg-danger-soft")

      const emailRow = container.querySelector('[data-dosafe-verdict="email"]')!
      expect(emailRow.textContent).toContain("Email")
      expect(emailRow.textContent).toContain("Có cờ cảnh báo")
      expect(emailRow.querySelector("[data-dosafe-verdict-badge]")!.className).toContain("bg-danger-soft")

      const fbRow = container.querySelector('[data-dosafe-verdict="facebook"]')!
      expect(fbRow.textContent).toContain("Facebook")
      expect(fbRow.textContent).toContain("Chưa thấy cảnh báo")

      // Unverified organization info signal renders with neutral "Thông tin" badge
      expect(container.textContent).toContain("Thông tin")
      expect(container.textContent).toContain(
        "Hồ sơ khai báo tư cách tổ chức — cần đối chiếu MST / giấy phép pháp nhân khi duyệt"
      )

      // Collapsed DOSafe <details> summary counts danger-tone verdicts (flagged OR high/critical/riskScore >= 75)
      // honestReport has 3 danger verdicts: url (high), telegram (critical), email (flagged)
      const dosafeSummary = container.querySelector('details[data-screening-section="dosafe"] > summary')
      expect(dosafeSummary?.textContent).toContain("3 cờ cảnh báo")
    } finally {
      await act(async () => {
        root.unmount()
      })
      container.remove()
    }
  })

  it("renders v80D progressive disclosures: InfoTip policy hints and named <details> groups with reduced-motion guards (DOS/Give#1143)", async () => {
    setupDb({ moderates: true, finance: true, admin: true })
    const { doc } = await renderPage({ phone: "0909123456" })

    // Page header & workbench policy InfoTips
    expect(doc.querySelector("#admin-ai-screening-rules-info")).not.toBeNull()
    expect(doc.querySelector("#ai-screening-disclaimer-info")).not.toBeNull()
    expect(doc.querySelector("#ad-hoc-lookup-rules-info")).not.toBeNull()
    expect(doc.querySelector("#admin-assistant-policy-info")).not.toBeNull()

    // Ad-hoc advanced fields live inside a collapsed named <details> group while keeping all form inputs bound
    const advancedDetails = doc.querySelector('details[data-lookup-section="advanced"]')
    expect(advancedDetails).not.toBeNull()
    expect(advancedDetails?.className).toContain("group/lookup-advanced")
    expect(advancedDetails?.hasAttribute("open")).toBe(false)
    const advancedSummary = advancedDetails?.querySelector("summary")
    expect(advancedSummary).not.toBeNull()
    expect(advancedSummary?.querySelector("h1, h2, h3, h4, h5, h6")).toBeNull()
    expect(advancedSummary?.querySelector("svg")?.getAttribute("class")).toContain("motion-reduce:transition-none")

    // All secondary fields remain inside the ad-hoc <form>
    expect(advancedDetails?.querySelector('input[name="organizerName"]')).not.toBeNull()
    expect(advancedDetails?.querySelector('input[name="organizerHandle"]')).not.toBeNull()
    expect(advancedDetails?.querySelector('input[name="socialUrl"]')).not.toBeNull()
    expect(advancedDetails?.querySelector('input[name="campaignTitle"]')).not.toBeNull()
    expect(advancedDetails?.querySelector('textarea[name="campaignText"]')).not.toBeNull()

    // Unflagged verdict with riskScore >= 75 still increments collapsed DOSafe summary badge
    const highRiskUnflaggedReport: ScreeningReport = {
      ...SAMPLE_REPORT,
      dosafe: {
        status: "ok",
        verdicts: [
          {
            entityType: "phone",
            entityIdMasked: "****9999",
            riskScore: 80,
            riskLevel: "safe",
            flagged: false,
            categories: [],
            sources: ["dosafe"],
            signals: [],
            clusterLinked: false,
          },
        ],
      },
    }
    const screenHighRiskUnflagged = vi.fn(async (): Promise<AdminScreeningActionResult> => ({
      ok: true,
      report: highRiskUnflaggedReport,
      targetLabel: "Học bổng vùng cao",
      remaining: 59,
      limit: 60,
    }))

    // Inline screening report renders 3 named <details> sections collapsed by default
    const container = document.createElement("div")
    document.body.appendChild(container)
    const root = createRoot(container)
    try {
      await act(async () => {
        root.render(
          createElement(AiScreeningWorkbench, {
            canModerate: true,
            canFinance: false,
            initialTab: "queue",
            initialTarget: {
              kind: "campaign",
              id: CAMP_PENDING_ID,
              label: "Học bổng vùng cao",
              slug: "hoc-bong-vung-cao",
            },
            pendingCampaigns: [],
            pendingAccounts: [],
            openReports: [],
            queueLoadWarnings: [],
            screenCampaignAction: screenHighRiskUnflagged,
            screenAccountAction: screenAccountMock,
            runAdHocAction: runAdHocMock,
          })
        )
      })

      const trigger = container.querySelector("button.btn-primary") as HTMLButtonElement | null
      await act(async () => {
        trigger!.click()
      })

      const dosafeSummary = container.querySelector('details[data-screening-section="dosafe"] > summary')
      expect(dosafeSummary?.textContent).toContain("1 cờ cảnh báo")

      // Give v98E (DOS/Give#1338): screening spotlight, verdict, and disclosure badges wrap inside min-w-0 containers
      const wrappedBadges = Array.from(container.querySelectorAll("span")).filter((el) =>
        ["Mục đang chọn thẩm định", "1 cờ cảnh báo"].includes(el.textContent?.trim() ?? "")
      )
      expect(wrappedBadges).toHaveLength(2)
      for (const badge of wrappedBadges) {
        expect(badge.className.split(/\s+/)).toEqual(
          expect.arrayContaining(["h-auto", "min-h-6", "py-0.5", "leading-snug", "max-w-full", "whitespace-normal"])
        )
        expect(badge.className.split(/\s+/)).not.toContain("whitespace-nowrap")
        expect(badge.parentElement?.className.split(/\s+/)).toContain("min-w-0")
      }

      for (const [section, groupClass] of [
        ["pillars", "group/pillars"],
        ["dosafe", "group/dosafe"],
        ["ai-audit", "group/ai-audit"],
      ] as const) {
        const details = container.querySelector<HTMLDetailsElement>(`details[data-screening-section="${section}"]`)
        expect(details).not.toBeNull()
        expect(details?.className).toContain(groupClass)
        expect(details?.open).toBe(false)
        const summary = details?.querySelector("summary")
        expect(summary).not.toBeNull()
        expect(summary?.querySelector("h1, h2, h3, h4, h5, h6")).toBeNull()
        expect(summary?.querySelector("svg")?.getAttribute("class")).toContain("motion-reduce:transition-none")
      }

      // Invalid URL inside collapsed advanced <details> reopens <details> on invalid event
      const advDetails = container.querySelector<HTMLDetailsElement>('details[data-lookup-section="advanced"]')!
      const socialInput = advDetails.querySelector<HTMLInputElement>('input[name="socialUrl"]')!
      expect(advDetails.open).toBe(false)
      act(() => {
        socialInput.dispatchEvent(new Event("invalid", { bubbles: false, cancelable: true }))
      })
      expect(advDetails.open).toBe(true)
    } finally {
      await act(async () => {
        root.unmount()
      })
      container.remove()
    }
  })

  it("emits static route-scoped A4 @page print CSS, hides interactive chrome, and preserves RBAC, zero dbService, and zero raw palette (Give v100B, DOS/Give#1357)", async () => {
    const RAW_PALETTE_CLASS =
      /\b(?:bg|text|border|outline|ring)-(?:white|black|(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-\d{2,3})\b/

    setupDb({ moderates: true, finance: true, admin: false })
    const { html, doc } = await renderPage({ campaignId: CAMP_PENDING_ID })
    expect(state.dbServiceCalls).toBe(0)

    const root = doc.querySelector("[data-admin-ai-screening-root]")
    expect(root).not.toBeNull()
    const styleEl = root?.querySelector("style[data-admin-ai-screening-print-css]")
    expect(styleEl).not.toBeNull()
    const css = styleEl?.textContent ?? ""

    expect(css).toContain("@page { size: A4 portrait; margin: 14mm 12mm 16mm 12mm; }")
    expect(css).toContain("@media print {")
    expect(css).toContain("[data-admin-ai-screening-root]")
    expect(css).toContain("background: #ffffff !important;")
    expect(css).toContain("color: #111827 !important;")
    expect(css).toContain("-webkit-print-color-adjust: exact;")
    expect(css).toContain("print-color-adjust: exact;")
    expect(css).toContain(
      ".container-page:has([data-admin-ai-screening-root]) > div:not(:has([data-admin-ai-screening-root]))"
    )
    expect(css).toContain('[data-admin-ai-screening-root] [role="tablist"]')
    expect(css).toContain('[data-admin-ai-screening-root] [data-slot="infotip"]')
    expect(css).toContain("[data-admin-ai-screening-root] form,")
    expect(css).toContain("[data-admin-ai-screening-root] button,")
    expect(css).toContain('[data-admin-ai-screening-root] [data-slot="table-container"]')
    expect(css).toContain('[data-admin-ai-screening-root] [role="tabpanel"]')
    expect(css).toContain("[data-admin-ai-screening-root] [data-assistant-transcript]")
    expect(css).toContain("[data-admin-ai-screening-root] [data-assistant-quick-prompts]")
    expect(css).toContain("max-height: none !important;")
    expect(css).toContain("overflow: visible !important;")
    expect(css).toContain("display: table-header-group;")
    expect(css).toContain("display: table-footer-group;")
    expect(css).toContain("break-inside: auto !important;")
    expect(css).toContain("break-after: avoid;")
    expect(css).toContain("break-inside: avoid;")
    expect(css).not.toMatch(/ul\s*\{[^}]*break-inside:\s*avoid/)
    expect(css).not.toMatch(/table\s*\{[^}]*break-inside:\s*avoid/)
    expect(css).not.toContain("url(")
    expect(css).not.toContain("@import")

    // Header InfoTip carries print:hidden and interactive tablist/preview link remain intact on screen
    expect(
      doc.querySelector('span[data-slot="infotip"]:has(#admin-ai-screening-rules-info)')?.getAttribute("class")
    ).toContain("print:hidden")
    expect(doc.querySelector('[role="tablist"]')).not.toBeNull()
    const campaignPreviewLink = doc.querySelector('a[href^="/chien-dich/"]')
    expect(campaignPreviewLink?.getAttribute("rel")).toBe("noopener noreferrer")

    // Static CSS is completely invariant to untrusted searchParams input (zero interpolation)
    const injected = await renderPage({ phone: "x } @import url(https://evil.example); <style>", tab: "lookup" })
    const injectedCss = injected.doc.querySelector("style[data-admin-ai-screening-print-css]")?.textContent ?? ""
    expect(injectedCss).toBe(css)
    expect(injectedCss).not.toContain("evil.example")
    expect(state.dbServiceCalls).toBe(0)

    for (const rendered of [html, injected.html]) {
      expect(rendered).not.toMatch(RAW_PALETTE_CLASS)
    }
  })

  it("renders Give v101 Link Inspector, completeness progress bar + missing facts, and AI Auditor 2.0 insights cleanly with wrap badges, non-clickable masked URL, and zero nested cards (Give v102C)", async () => {
    const v101Report: ScreeningReport = {
      ...SAMPLE_REPORT,
      linkInspection: {
        urlMasked: "bit.ly/ung-ho-be-an",
        platform: "facebook",
        platformLabelVi: "Facebook",
        domain: "bit.ly",
        finalDomain: "give-tuthien.xyz",
        isHttps: false,
        isShortener: true,
        fetchStatus: "login_wall",
        fetchNoteVi: "Facebook yêu cầu đăng nhập nên hệ thống chưa thể đọc nội dung chi tiết bài đăng.",
        pageTitle: "Kêu gọi hỗ trợ bé An",
        extractedPhoneCount: 1,
        extractedBankAccountCount: 2,
        dosafeVerifiedExact: true,
      },
      completeness: {
        score: 48,
        providedCount: 3,
        missingFactsVi: ["Chưa có sao kê tài khoản công khai", "Chưa có thời hạn kết thúc tiếp nhận"],
      },
      ai: {
        ...SAMPLE_REPORT.ai,
        accuracyAssessmentVi: "Thông tin còn thiếu xác nhận từ bệnh viện và cơ sở pháp lý.",
        scamIndicatorsVi: [
          "Thúc giục chuyển tiền gấp trong 2 giờ",
          "Sử dụng liên kết rút gọn chuyển hướng sang tên miền lạ",
        ],
      },
    }

    const screenV101 = vi.fn(async (): Promise<AdminScreeningActionResult> => ({
      ok: true,
      report: v101Report,
      targetLabel: "Học bổng vùng cao",
      remaining: 59,
      limit: 60,
    }))

    const container = document.createElement("div")
    document.body.appendChild(container)
    const root = createRoot(container)
    try {
      await act(async () => {
        root.render(
          createElement(AiScreeningWorkbench, {
            canModerate: true,
            canFinance: false,
            initialTab: "queue",
            initialTarget: {
              kind: "campaign",
              id: CAMP_PENDING_ID,
              label: "Học bổng vùng cao",
              slug: "hoc-bong-vung-cao",
            },
            pendingCampaigns: [],
            pendingAccounts: [],
            openReports: [],
            queueLoadWarnings: [],
            screenCampaignAction: screenV101,
            screenAccountAction: screenAccountMock,
            runAdHocAction: runAdHocMock,
          })
        )
      })

      const trigger = container.querySelector("button.btn-primary") as HTMLButtonElement | null
      await act(async () => {
        trigger!.click()
      })

      // 1. Completeness section: accessible progressbar + % + missing facts
      const completenessSection = container.querySelector('[data-screening-section="completeness"]')!
      expect(completenessSection).not.toBeNull()
      expect(completenessSection.querySelector("[data-completeness-score]")?.textContent).toBe("48%")
      const progressBar = completenessSection.querySelector('[role="progressbar"]')!
      expect(progressBar).not.toBeNull()
      expect(progressBar.getAttribute("aria-valuenow")).toBe("48")
      expect(progressBar.getAttribute("aria-label")).toContain("48%")
      const missingFacts = completenessSection.querySelector("[data-completeness-missing-facts]")!
      expect(missingFacts.textContent).toContain("Chưa có sao kê tài khoản công khai")
      expect(missingFacts.textContent).toContain("Chưa có thời hạn kết thúc tiếp nhận")

      // 2. Link Inspector section: platform, fetchStatus, HTTPS, shortener, redirect chain, login-wall note, non-clickable URL
      const linkSection = container.querySelector('[data-screening-section="link-inspection"]')!
      expect(linkSection).not.toBeNull()
      expect(linkSection.querySelector('[data-link-platform="facebook"]')?.textContent).toBe("Facebook")
      expect(linkSection.querySelector('[data-link-fetch-status="login_wall"]')?.textContent).toContain("login wall")
      expect(linkSection.querySelector('[data-link-https="false"]')?.textContent).toBe("Không dùng HTTPS")
      expect(linkSection.querySelector("[data-link-shortener]")?.textContent).toBe("Liên kết rút gọn")
      expect(linkSection.querySelector("[data-link-redirect]")?.textContent).toBe("Chuyển hướng tên miền")
      expect(linkSection.querySelector("[data-link-dosafe-exact]")?.textContent).toBe("DOSafe đã đối chiếu URL")
      expect(linkSection.querySelector("[data-link-url-masked]")?.textContent).toBe("bit.ly/ung-ho-be-an")
      expect(linkSection.querySelector("[data-link-redirect-chain]")?.textContent).toContain(
        "bit.ly → give-tuthien.xyz"
      )
      expect(linkSection.querySelector("[data-link-extracted-counts]")?.textContent).toContain("1 SĐT · 2 STK")
      expect(linkSection.querySelector("[data-link-fetch-note]")?.textContent).toContain("Facebook yêu cầu đăng nhập")
      // Untrusted external links MUST NEVER be rendered as clickable anchors
      expect(linkSection.querySelectorAll("a")).toHaveLength(0)

      // 3. AI Auditor 2.0 section: accuracyAssessmentVi + scamIndicatorsVi + summary count badge
      const aiSection = container.querySelector('details[data-screening-section="ai-audit"]')!
      expect(aiSection).not.toBeNull()
      expect(aiSection.querySelector("[data-ai-scam-indicators-count]")?.textContent).toBe("2 dấu hiệu nghi vấn")
      expect(aiSection.querySelector("[data-ai-accuracy-assessment]")?.textContent).toContain(
        "Thông tin còn thiếu xác nhận từ bệnh viện và cơ sở pháp lý."
      )
      const scamList = aiSection.querySelector("[data-ai-scam-indicators]")!
      expect(scamList.textContent).toContain("Thúc giục chuyển tiền gấp trong 2 giờ")
      expect(scamList.textContent).toContain("Sử dụng liên kết rút gọn chuyển hướng sang tên miền lạ")

      // 4. All new badges wrap inside min-w-0 containers and zero nested .card .card
      for (const selector of [
        "[data-completeness-tier]",
        '[data-link-platform="facebook"]',
        '[data-link-fetch-status="login_wall"]',
        '[data-link-https="false"]',
        "[data-link-shortener]",
        "[data-link-redirect]",
        "[data-link-dosafe-exact]",
        "[data-ai-scam-indicators-count]",
      ]) {
        const badge = container.querySelector(selector)!
        expect(badge, selector).not.toBeNull()
        expect(badge.className.split(/\s+/)).toEqual(
          expect.arrayContaining(["h-auto", "min-h-6", "py-0.5", "leading-snug", "max-w-full", "whitespace-normal"])
        )
        expect(badge.parentElement?.className.split(/\s+/)).toContain("min-w-0")
      }
      expect(container.querySelectorAll(".card .card")).toHaveLength(0)
    } finally {
      await act(async () => {
        root.unmount()
      })
      container.remove()
    }
  })
})
