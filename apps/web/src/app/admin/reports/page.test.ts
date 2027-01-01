// @vitest-environment happy-dom
/**
 * Covers the `/admin/reports` Trust & Safety Campaign Reports Moderation
 * Workbench 2.0 RSC (`AdminReportsPage`, DOS/Give#98 + DOS/Give#480) and
 * `AdminLayout` navigation wiring: session & strict RBAC guards (`notFound()`,
 * `PGRST301`/`PGRST303` login redirect, `57014` fail-closed rethrow, zero
 * `dbService()` calls), KPI summary cards, SLA aging badges, URL filters
 * (`triage`, `reason`, `q`, `sort`) composed with `page`, CSV export link with
 * active filters, clear-filters empty state, open-first queue ordering,
 * pagination & stale-page redirect, unresolved live/awaiting/succeeded-back/
 * ended cards, button hierarchy (`DESIGN.md` 6: at most one primary button per
 * card), self-review guard, `StatusHistory`, reporter anonymity, resolved list,
 * and `AdminNav` link visibility by role.
 */
import { createElement } from "react"
import { Window } from "happy-dom"
import { renderToStaticMarkup } from "react-dom/server"
import { beforeEach, describe, expect, it, vi } from "vitest"

import type { CampaignStatusEvent } from "@/components/campaign/StatusHistory"
import { UNRESOLVED_CAMPAIGNS_PER_PAGE, type CampaignReport, type ReportedCampaign } from "@/lib/campaign-reports"
import { STATUS_LABELS } from "@/lib/campaigns"
import { MODERATION_ROLES } from "@/lib/evidence-moderation"
import { formatDateTime } from "@/lib/format"
import { FINANCE_ROLES } from "@/lib/receiving-accounts"
import { fakeDb, op, type Call, type Handler } from "@/test/fake-db"

const STAFF_USER = "11111111-1111-4111-8111-111111111111"
const OTHER_ORG = "22222222-2222-4222-8222-222222222222"
const LIVE_ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"
const BACK_ID = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb"
const CLOSED_ID = "cccccccc-cccc-4ccc-8ccc-cccccccccccc"
const OWN_ID = "dddddddd-dddd-4ddd-8ddd-dddddddddddd"
const RESOLVED_ID = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee"

const state = vi.hoisted(() => ({
  handler: (() => undefined) as Handler,
  calls: [] as Call[],
  dbServiceCalls: 0,
  session: null as { user: { id: string; email: string | null; name: string | null }; accessToken: string } | null,
}))

const notFoundMock = vi.hoisted(() =>
  vi.fn((): never => {
    throw new Error("NEXT_NOT_FOUND")
  })
)

const redirectMock = vi.hoisted(() =>
  vi.fn((url: string): never => {
    throw new Error(`NEXT_REDIRECT:${url}`)
  })
)

const requireSessionMock = vi.hoisted(() =>
  vi.fn(async (_next?: string) => {
    if (!state.session) throw new Error("NEXT_REDIRECT:/auth/login")
    return state.session
  })
)

const dbAsMock = vi.hoisted(() => vi.fn((_token?: string) => fakeDb((call) => state.handler(call), state.calls)))

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }))
vi.mock("next/navigation", () => ({
  notFound: notFoundMock,
  redirect: redirectMock,
  usePathname: () => "/admin/reports",
}))
vi.mock("@/lib/auth/session", () => ({
  requireSession: requireSessionMock,
  getSession: vi.fn(async () => state.session),
}))
vi.mock("@/lib/supabase", () => ({
  dbAs: dbAsMock,
  dbService: () => {
    state.dbServiceCalls += 1
    throw new Error("dbService must never be called in /admin/reports page loader")
  },
}))
vi.mock("./actions", () => ({ moderateCampaignReports: vi.fn(async () => null) }))

const { default: AdminReportsPage, metadata } = await import("./page")
const { default: AdminLayout } = await import("../layout")

function campaignRow(id: string, overrides: Partial<ReportedCampaign> = {}): ReportedCampaign {
  const organizerId = overrides.organizer_id ?? OTHER_ORG
  return {
    id,
    slug: `chien-dich-${id.slice(0, 4)}`,
    type: "give",
    status: "live",
    title: `Chiến dịch ${id.slice(0, 4)}`,
    organizer_id: organizerId,
    review_note: null,
    payments_stopped_at: null,
    payments_stopped_note: null,
    organizer: {
      user_id: organizerId,
      kind: "organization",
      legal_name: "Quỹ Minh Bạch",
      display_name: "Minh Bạch",
      verification_status: "verified",
    },
    ...overrides,
  }
}

function reportRow(id: string, campaignId: string, overrides: Partial<CampaignReport> = {}): CampaignReport {
  return {
    id,
    campaign_id: campaignId,
    reason_code: "fraud_or_impersonation",
    details: "Nghi mạo danh đơn vị thụ hưởng.",
    status: "open",
    action_taken: null,
    resolution_note: null,
    handled_at: null,
    created_at: "2026-11-16T02:00:00.000Z",
    updated_at: "2026-11-16T02:00:00.000Z",
    ...overrides,
  }
}

function parseDoc(html: string) {
  const win = new Window()
  win.document.body.innerHTML = html
  return win.document
}

beforeEach(() => {
  notFoundMock.mockClear()
  redirectMock.mockClear()
  requireSessionMock.mockClear()
  dbAsMock.mockClear()
  state.calls.length = 0
  state.dbServiceCalls = 0
  state.session = {
    user: { id: STAFF_USER, email: "mod@dos.me", name: "Kiểm duyệt viên" },
    accessToken: "mod-access-token",
  }
})

describe("AdminReportsPage (DOS/Give#98 + DOS/Give#480)", () => {
  it("sets noindex/nofollow metadata, requires /admin/reports session, and 404s non-moderator staff BEFORE any report query", async () => {
    expect(metadata).toEqual({ title: "Báo cáo chiến dịch", robots: { index: false, follow: false } })

    state.handler = (call) => {
      if (call.target === "rpc:is_admin") return { data: false }
      return undefined
    }
    await expect(AdminReportsPage()).rejects.toThrow("NEXT_NOT_FOUND")
    expect(requireSessionMock).toHaveBeenCalledWith("/admin/reports")
    expect(dbAsMock).toHaveBeenCalledWith("mod-access-token")
    expect(state.calls.map((c) => c.target)).toEqual(["rpc:is_admin"])
    expect(op(state.calls[0], "args")?.[0]).toEqual({ p_roles: [...MODERATION_ROLES] })
    expect(state.dbServiceCalls).toBe(0)
  })

  it("redirects to /auth/login on PGRST301/PGRST303 and rethrows DB errors (57014) on RBAC or data load", async () => {
    // PGRST301 on RBAC check -> login redirect with full return_path
    state.handler = (call) => {
      if (call.target === "rpc:is_admin") return { error: { code: "PGRST301", message: "JWT expired" } }
      return undefined
    }
    await expect(
      AdminReportsPage({ searchParams: Promise.resolve({ triage: "open", q: "vùng cao" }) })
    ).rejects.toThrow(
      `NEXT_REDIRECT:/auth/login?return_path=${encodeURIComponent("/admin/reports?triage=open&q=v%C3%B9ng+cao")}`
    )
    expect(state.calls.map((c) => c.target)).toEqual(["rpc:is_admin"])

    // PGRST303 on RBAC check -> login redirect
    state.calls.length = 0
    state.handler = (call) => {
      if (call.target === "rpc:is_admin") return { error: { code: "PGRST303", message: "JWT expired" } }
      return undefined
    }
    await expect(AdminReportsPage()).rejects.toThrow(
      `NEXT_REDIRECT:/auth/login?return_path=${encodeURIComponent("/admin/reports")}`
    )

    // 57014 on RBAC check -> fail closed (rethrow to error.tsx, never 404)
    state.calls.length = 0
    state.handler = (call) => {
      if (call.target === "rpc:is_admin") return { error: { code: "57014", message: "statement timeout" } }
      return undefined
    }
    await expect(AdminReportsPage()).rejects.toMatchObject({ code: "57014" })

    // PGRST303 on queue data load -> login redirect
    state.handler = (call) => {
      if (call.target === "rpc:is_admin") return { data: true }
      if (call.target === "campaign_reports") return { error: { code: "PGRST303", message: "JWT expired" } }
      return { data: [] }
    }
    await expect(AdminReportsPage({ searchParams: Promise.resolve({ sort: "reports_desc" }) })).rejects.toThrow(
      `NEXT_REDIRECT:/auth/login?return_path=${encodeURIComponent("/admin/reports?sort=reports_desc")}`
    )

    // 57014 on queue data load -> fail closed (rethrow to error.tsx)
    state.handler = (call) => {
      if (call.target === "rpc:is_admin") return { data: true }
      if (call.target === "campaign_reports") return { error: { code: "57014", message: "timeout" } }
      return { data: [] }
    }
    await expect(AdminReportsPage()).rejects.toMatchObject({ code: "57014" })
    expect(state.dbServiceCalls).toBe(0)
  })

  it("renders empty states for both #unresolved and #resolved when the queue is clear", async () => {
    state.handler = (call) => {
      if (call.target === "rpc:is_admin") return { data: true }
      if (call.target === "campaign_reports") return { data: [] }
      return undefined
    }

    const doc = parseDoc(renderToStaticMarkup(await AdminReportsPage()))
    expect(doc.querySelector("h1")?.textContent).toBe("Báo cáo chiến dịch")
    expect(doc.querySelector('a[href="/admin/reports/export"]')).not.toBeNull()
    expect(doc.querySelector('a[href="/admin/reports/comments"]')).not.toBeNull()
    expect(doc.querySelector('a[href="/admin/reports/wishes"]')).not.toBeNull()
    expect(doc.querySelector('section[aria-labelledby="unresolved"]')?.textContent).toContain(
      "Không có báo cáo chiến dịch nào chờ xử lý."
    )
    expect(doc.querySelector('section[aria-labelledby="resolved"]')?.textContent).toContain(
      "Chưa có báo cáo chiến dịch nào được xử lý."
    )
  })

  it("renders KPI summary, SLA badges, open-first ordering, live/closed/own/succeeded-back cards, proper action hierarchy, reporter anonymity, and resolved summaries", async () => {
    const unresolvedRows: CampaignReport[] = [
      // BACK_ID has the earliest created_at (01:00) but is awaiting_organizer only -> sorted after open campaigns!
      reportRow("r-back", BACK_ID, {
        reason_code: "misuse_of_funds",
        details: null,
        status: "awaiting_organizer",
        action_taken: "asked_organizer",
        resolution_note: "Đã hỏi lần 1.",
        handled_at: "2026-11-16T05:00:00.000Z",
        created_at: "2026-11-16T01:00:00.000Z",
      }),
      reportRow("r-live-1", LIVE_ID, {
        status: "awaiting_organizer",
        action_taken: "asked_organizer",
        resolution_note: "Đề nghị gửi giấy xác nhận bệnh viện.",
        handled_at: "2026-11-16T03:00:00.000Z",
        created_at: "2026-11-16T01:30:00.000Z",
      }),
      {
        ...reportRow("r-live-2", LIVE_ID, {
          reason_code: "other",
          details: "Báo cáo mới bổ sung.",
          status: "open",
          created_at: "2026-11-16T02:00:00.000Z",
        }),
        reporter_id: "99999999-9999-4999-8999-999999999999",
        reporter_email: "secret-reporter@example.com",
      } as CampaignReport,
      reportRow("r-closed", CLOSED_ID, {
        reason_code: "false_or_misleading",
        created_at: "2026-11-16T03:00:00.000Z",
      }),
      reportRow("r-own", OWN_ID, {
        reason_code: "prohibited_or_harmful",
        created_at: "2026-11-16T04:00:00.000Z",
      }),
    ]
    const resolvedRows: CampaignReport[] = [
      reportRow("r-done", RESOLVED_ID, {
        status: "dismissed",
        action_taken: "dismissed",
        resolution_note: "Chứng từ đầy đủ, không vi phạm.",
        handled_at: "2026-11-16T06:00:00.000Z",
      }),
    ]
    const campaigns: ReportedCampaign[] = [
      campaignRow(LIVE_ID, { title: "Trường học Vùng Cao", status: "live" }),
      campaignRow(BACK_ID, {
        title: "Đèn bàn thủ công",
        type: "back",
        status: "succeeded",
        payments_stopped_at: "2026-11-16T01:00:00.000Z",
        payments_stopped_note: "Tạm dừng để xác minh.",
      }),
      campaignRow(CLOSED_ID, { title: "Chiến dịch Đã Đóng", status: "closed" }),
      campaignRow(OWN_ID, { title: "Chiến dịch Của Tôi", organizer_id: STAFF_USER }),
      campaignRow(RESOLVED_ID, { title: "Chiến dịch Đã Xử Lý", status: "live" }),
    ]

    state.handler = (call) => {
      if (call.target === "rpc:is_admin") return { data: true }
      if (call.target === "campaign_reports") {
        const eqStatus = call.ops.find(([n, col]) => n === "eq" && col === "status")?.[2] as string | undefined
        if (eqStatus) return { data: unresolvedRows.filter((r) => r.status === eqStatus) }
        const statusFilter = call.ops.find(([n, col]) => n === "in" && col === "status")?.[2] as string[] | undefined
        if (!statusFilter?.includes("open")) return { data: resolvedRows }
        const campaignFilter = call.ops.find(([n, col]) => n === "in" && col === "campaign_id")?.[2] as
          string[] | undefined
        return {
          data: campaignFilter ? unresolvedRows.filter((r) => campaignFilter.includes(r.campaign_id)) : unresolvedRows,
        }
      }
      if (call.target === "rpc:managed_campaigns") return { data: campaigns }
      if (call.target === "campaign_status_events") return { data: [] }
      return undefined
    }

    const html = renderToStaticMarkup(await AdminReportsPage())
    const doc = parseDoc(html)

    // Reporter anonymity in UI
    expect(html).not.toContain("99999999-9999-4999-8999-999999999999")
    expect(html).not.toContain("secret-reporter@example.com")

    // KPI summary cards
    const kpiSection = doc.querySelector('section[aria-label="Tổng quan báo cáo chiến dịch"]')!
    expect(kpiSection).not.toBeNull()
    expect(kpiSection.textContent).toContain("3 có báo cáo mới · 1 chỉ chờ phản hồi")
    expect(kpiSection.textContent).toContain("3 chiến dịch có thể tạm dừng / dừng thanh toán")
    expect(kpiSection.textContent).toContain("1 báo cáo đã chốt")

    // Export link
    const exportLink = doc.querySelector('a[href^="/admin/reports/export"]')!
    expect(exportLink.getAttribute("href")).toBe("/admin/reports/export")

    const cards = [...doc.querySelectorAll('section[aria-labelledby="unresolved"] > ul > li')]
    expect(cards).toHaveLength(4)

    // 1. Live campaign with both open and awaiting reports: ask_organizer + dismiss + suspend; at most 1 primary button.
    const liveCard = cards[0]
    expect(liveCard.textContent).toContain("Trường học Vùng Cao")
    expect(liveCard.textContent).toContain("Quá hạn SLA")
    expect(liveCard.querySelector('a[href="/chien-dich/chien-dich-aaaa"]')?.textContent).toBe(
      "Xem chiến dịch: Trường học Vùng Cao (mở thẻ mới)"
    )
    const liveAiLink = liveCard.querySelector(`a[href="/admin/ai-screening?campaignId=${LIVE_ID}"]`)!
    expect(liveAiLink).not.toBeNull()
    expect(liveAiLink.textContent).toBe("Thẩm định AI: Trường học Vùng Cao")
    expect(liveAiLink.className).toContain("min-h-11")
    expect(liveAiLink.className).not.toContain("btn-primary")
    const liveNote = liveCard.querySelector(`textarea#note-${LIVE_ID}`)!
    const liveHintId = liveNote.getAttribute("aria-describedby")!
    expect(liveHintId).toBe(`note-hint-${LIVE_ID}`)
    expect(liveCard.querySelector(`#${liveHintId}`)?.textContent).toBe(
      "Người tổ chức chỉ nhận câu hỏi của bạn, không biết ai báo cáo hay nội dung người báo cáo viết."
    )
    expect(liveCard.textContent).toContain("1 chờ xem xét · 1 chờ người tổ chức phản hồi")
    expect(liveCard.textContent).toContain("Đề nghị gửi giấy xác nhận bệnh viện.")
    expect(liveCard.querySelector('button[value="ask_organizer"]')?.textContent).toBe("Hỏi người tổ chức")
    expect(liveCard.querySelector('button[value="dismiss"]')?.textContent).toBe("Bác bỏ báo cáo")
    expect(liveCard.querySelector('input[name="action"][value="suspend"]')).not.toBeNull()
    expect(liveCard.querySelector('textarea[name="public_note"]')).toBeNull()
    expect(liveCard.querySelectorAll(".btn-primary")).toHaveLength(1)

    // 2. Closed give campaign (open report): neither suspend nor stop_payment_requests; explains why.
    const closedCard = cards[1]
    expect(closedCard.textContent).toContain("Chiến dịch Đã Đóng")
    expect(closedCard.querySelector('a[href="/chien-dich/chien-dich-cccc"]')?.textContent).toBe(
      "Xem chiến dịch: Chiến dịch Đã Đóng (mở thẻ mới)"
    )
    expect(closedCard.textContent).toContain("Chiến dịch đã kết thúc gây quỹ nên không còn tạm dừng được")
    expect(closedCard.querySelector('input[name="action"][value="suspend"]')).toBeNull()
    expect(closedCard.querySelector('input[name="action"][value="stop_payment_requests"]')).toBeNull()

    // 3. Moderator's own campaign (open report): hides all forms and warns against self-review.
    const ownCard = cards[2]
    expect(ownCard.textContent).toContain("Chiến dịch Của Tôi")
    expect(ownCard.querySelector('a[href="/chien-dich/chien-dich-dddd"]')?.textContent).toBe(
      "Xem chiến dịch: Chiến dịch Của Tôi (mở thẻ mới)"
    )
    expect(ownCard.textContent).toContain("Đây là chiến dịch của bạn; một kiểm duyệt viên khác cần xử lý")
    expect(ownCard.querySelectorAll("form")).toHaveLength(0)

    // 4. Succeeded back campaign with awaiting-only report (open_count === 0) and stopped payments:
    // sorted after open campaigns, hides ask_organizer, shows stop_payment_requests with prefilled public_note.
    const backCard = cards[3]
    expect(backCard.textContent).toContain("Đèn bàn thủ công")
    expect(backCard.querySelector('a[href="/chien-dich/chien-dich-bbbb"]')?.textContent).toBe(
      "Xem chiến dịch: Đèn bàn thủ công (mở thẻ mới)"
    )
    const backAiLink = backCard.querySelector(`a[href="/admin/ai-screening?campaignId=${BACK_ID}"]`)!
    expect(backAiLink).not.toBeNull()
    expect(backAiLink.className).toContain("min-h-11")
    const backNote = backCard.querySelector(`textarea#note-${BACK_ID}`)!
    const backHintId = backNote.getAttribute("aria-describedby")!
    expect(backHintId).toBe(`note-hint-${BACK_ID}`)
    expect(backCard.querySelector(`#${backHintId}`)?.textContent).toBe(
      "Tất cả báo cáo đang mở đều đã được gửi câu hỏi cho người tổ chức."
    )
    expect(backCard.textContent).toContain("(không ghi chi tiết)")
    expect(backCard.querySelector('button[value="ask_organizer"]')).toBeNull()
    expect(backCard.querySelector('button[value="dismiss"]')).not.toBeNull()
    expect(backCard.querySelector('input[name="action"][value="stop_payment_requests"]')).not.toBeNull()
    expect(backCard.querySelector('textarea[name="public_note"]')?.textContent).toBe("Tạm dừng để xác minh.")
    expect(backCard.querySelectorAll(".btn-primary")).toHaveLength(0)

    // Resolved section: read-only summary with decision badge, contextualized campaign link, and moderator note.
    const resolvedSection = doc.querySelector('section[aria-labelledby="resolved"]')!
    expect(resolvedSection.textContent).toContain("Chiến dịch Đã Xử Lý")
    expect(resolvedSection.querySelector('a[href="/chien-dich/chien-dich-eeee"]')?.textContent).toBe(
      "Xem chiến dịch: Chiến dịch Đã Xử Lý (mở thẻ mới)"
    )
    expect(resolvedSection.textContent).toContain("Bác bỏ báo cáo")
    expect(resolvedSection.textContent).toContain("Chứng từ đầy đủ, không vi phạm.")
    expect(resolvedSection.querySelectorAll("form")).toHaveLength(0)

    // Give v98E (DOS/Give#1338): multi-word governance/SLA/status/action badges wrap cleanly inside min-w-0 flex containers
    const allCardSpans = Array.from(doc.querySelectorAll("li span"))
    for (const matcher of [
      (t: string) => t.startsWith("Quá hạn SLA · "),
      (t: string) => t === "Đã tạm dừng thanh toán",
      (t: string) => t === "Bác bỏ báo cáo",
    ]) {
      const badge = allCardSpans.find((el) => matcher(el.textContent?.trim() ?? ""))
      expect(badge).toBeDefined()
      expect(badge!.className.split(/\s+/)).toEqual(
        expect.arrayContaining(["h-auto", "min-h-6", "py-0.5", "leading-snug", "max-w-full", "whitespace-normal"])
      )
      expect(badge!.className.split(/\s+/)).not.toContain("whitespace-nowrap")
      expect(badge!.parentElement?.className.split(/\s+/)).toContain("min-w-0")
    }
  })

  it("filters by triage/reason/q/sort, preserves active filters on CSV export link, and renders clear-filters empty state", async () => {
    const unresolvedRows: CampaignReport[] = [
      reportRow("r-live", LIVE_ID, {
        reason_code: "fraud_or_impersonation",
        details: "Mạo danh tổ chức tại Đắk Lắk.",
        status: "open",
        created_at: "2026-11-16T02:00:00.000Z",
      }),
      reportRow("r-back", BACK_ID, {
        reason_code: "misuse_of_funds",
        details: "Chưa có hóa đơn.",
        status: "awaiting_organizer",
        action_taken: "asked_organizer",
        created_at: "2026-11-16T03:00:00.000Z",
      }),
    ]
    const campaigns: ReportedCampaign[] = [
      campaignRow(LIVE_ID, { title: "Trường học Đắk Lắk", status: "live" }),
      campaignRow(BACK_ID, { title: "Đèn bàn thủ công", type: "back", status: "succeeded" }),
    ]

    state.handler = (call) => {
      if (call.target === "rpc:is_admin") return { data: true }
      if (call.target === "campaign_reports") {
        const eqStatus = call.ops.find(([n, col]) => n === "eq" && col === "status")?.[2] as string | undefined
        if (eqStatus) return { data: unresolvedRows.filter((r) => r.status === eqStatus) }
        const statusFilter = call.ops.find(([n, col]) => n === "in" && col === "status")?.[2] as string[] | undefined
        if (!statusFilter?.includes("open")) return { data: [] }
        return { data: unresolvedRows }
      }
      if (call.target === "rpc:managed_campaigns") return { data: campaigns }
      if (call.target === "campaign_status_events") return { data: [] }
      return undefined
    }

    const filteredHtml = renderToStaticMarkup(
      await AdminReportsPage({
        searchParams: Promise.resolve({
          triage: "open",
          reason: "fraud_or_impersonation",
          q: "dak lak",
          sort: "reports_desc",
        }),
      })
    )
    const filteredDoc = parseDoc(filteredHtml)
    expect(filteredHtml).toContain("Trường học Đắk Lắk")
    expect(filteredHtml).not.toContain("Đèn bàn thủ công")

    const exportLink = filteredDoc.querySelector('a[href^="/admin/reports/export"]')!
    expect(exportLink.getAttribute("href")).toBe(
      "/admin/reports/export?triage=open&reason=fraud_or_impersonation&q=dak+lak&sort=reports_desc"
    )
    expect(exportLink.textContent).toContain("Tải CSV theo bộ lọc")

    const emptyMatchHtml = renderToStaticMarkup(
      await AdminReportsPage({ searchParams: Promise.resolve({ q: "khong-ton-tai" }) })
    )
    const emptyMatchDoc = parseDoc(emptyMatchHtml)
    expect(emptyMatchHtml).toContain("Không có báo cáo chiến dịch nào khớp bộ lọc hiện tại.")
    expect(emptyMatchDoc.querySelector('section[aria-labelledby="unresolved"] a[href="/admin/reports"]')).not.toBeNull()
  })

  it("renders pagination controls across pages and redirects stale out-of-range ?page= links", async () => {
    const total = UNRESOLVED_CAMPAIGNS_PER_PAGE + 3
    const rows = Array.from({ length: total }, (_, i) => {
      const cid = `00000000-0000-4000-8000-${String(i + 1).padStart(12, "0")}`
      return reportRow(`r-${i}`, cid, { created_at: `2026-11-16T00:00:${String(i).padStart(2, "0")}.000Z` })
    })
    state.handler = (call) => {
      if (call.target === "rpc:is_admin") return { data: true }
      if (call.target === "campaign_reports") {
        const eqStatus = call.ops.find(([n, col]) => n === "eq" && col === "status")?.[2] as string | undefined
        if (eqStatus) return { data: rows.filter((r) => r.status === eqStatus) }
        const statusFilter = call.ops.find(([n, col]) => n === "in" && col === "status")?.[2] as string[] | undefined
        if (!statusFilter?.includes("open")) return { data: [] }
        const campaignFilter = call.ops.find(([n, col]) => n === "in" && col === "campaign_id")?.[2] as
          string[] | undefined
        return { data: campaignFilter ? rows.filter((r) => campaignFilter.includes(r.campaign_id)) : rows }
      }
      if (call.target === "rpc:managed_campaigns") return { data: [] }
      if (call.target === "campaign_status_events") return { data: [] }
      return undefined
    }

    const page1Doc = parseDoc(renderToStaticMarkup(await AdminReportsPage()))
    const nav1 = page1Doc.querySelector('nav[aria-label="Phân trang báo cáo chờ xử lý"]')!
    expect(nav1.textContent).toContain(`Trang 1 / 2 (${total} chiến dịch)`)
    expect(nav1.querySelector('a[href="/admin/reports?page=2"]')?.textContent).toContain("Trang sau")
    const range1 = page1Doc.querySelector("p[data-admin-reports-print-range]")
    expect(range1).not.toBeNull()
    expect(range1?.className).toContain("hidden")
    expect(range1?.className).toContain("print:block")
    expect(range1?.className).toContain("tabular-nums")
    expect(range1?.textContent).toBe(`Trang 1 / 2 · ${total} chiến dịch chờ xử lý`)

    const page2Doc = parseDoc(
      renderToStaticMarkup(await AdminReportsPage({ searchParams: Promise.resolve({ page: "2" }) }))
    )
    const nav2 = page2Doc.querySelector('nav[aria-label="Phân trang báo cáo chờ xử lý"]')!
    expect(nav2.textContent).toContain(`Trang 2 / 2 (${total} chiến dịch)`)
    expect(nav2.querySelector('a[href="/admin/reports"]')?.textContent).toContain("Trang trước")
    expect(page2Doc.querySelector("p[data-admin-reports-print-range]")?.textContent).toBe(
      `Trang 2 / 2 · ${total} chiến dịch chờ xử lý`
    )

    await expect(AdminReportsPage({ searchParams: Promise.resolve({ page: "5" }) })).rejects.toThrow(
      "NEXT_REDIRECT:/admin/reports?page=2"
    )
  })

  it("batch-loads campaign_status_events for #unresolved only (never actor_id or #resolved) and renders <StatusHistory> with fallback ID support", async () => {
    const unresolvedRows: CampaignReport[] = [
      reportRow("r-live", LIVE_ID, { created_at: "2026-11-16T01:00:00.000Z" }),
      reportRow("r-closed", CLOSED_ID, { created_at: "2026-11-16T02:00:00.000Z" }),
      reportRow("r-missing", BACK_ID, { created_at: "2026-11-16T03:00:00.000Z" }),
    ]
    const resolvedRows: CampaignReport[] = [
      reportRow("r-done", RESOLVED_ID, {
        status: "dismissed",
        action_taken: "dismissed",
        resolution_note: "Đã kiểm tra.",
        handled_at: "2026-11-16T06:00:00.000Z",
      }),
    ]
    // BACK_ID is intentionally absent from managed_campaigns to exercise fallback campaignTitle = item.campaign_id.
    const campaigns: ReportedCampaign[] = [
      campaignRow(LIVE_ID, { title: "Trường học Vùng Cao", status: "live" }),
      campaignRow(CLOSED_ID, { title: "Chiến dịch Đã Đóng", status: "closed" }),
      campaignRow(RESOLVED_ID, { title: "Chiến dịch Đã Xử Lý", status: "live" }),
    ]
    const statusEvents: CampaignStatusEvent[] = [
      {
        id: 55,
        campaign_id: LIVE_ID,
        from_status: "suspended",
        to_status: "live",
        reason: "Đã đối chiếu giấy xác nhận hợp lệ.\nMở lại gây quỹ.",
        created_at: "2026-11-15T10:00:00.000Z",
      },
      {
        id: 41,
        campaign_id: LIVE_ID,
        from_status: "live",
        to_status: "suspended",
        reason: "Tạm dừng chờ người tổ chức giải trình.",
        created_at: "2026-11-14T08:00:00.000Z",
      },
      {
        id: 33,
        campaign_id: BACK_ID,
        from_status: "in_review",
        to_status: "approved",
        reason: null,
        created_at: "2026-11-12T04:00:00.000Z",
      },
    ]

    state.handler = (call) => {
      if (call.target === "rpc:is_admin") return { data: true }
      if (call.target === "campaign_reports") {
        const eqStatus = call.ops.find(([n, col]) => n === "eq" && col === "status")?.[2] as string | undefined
        if (eqStatus) return { data: unresolvedRows.filter((r) => r.status === eqStatus) }
        const statusFilter = call.ops.find(([n, col]) => n === "in" && col === "status")?.[2] as string[] | undefined
        if (!statusFilter?.includes("open")) return { data: resolvedRows }
        return { data: unresolvedRows }
      }
      if (call.target === "rpc:managed_campaigns") return { data: campaigns }
      if (call.target === "campaign_status_events") {
        const ids = (op(call, "in")?.[1] ?? []) as string[]
        return { data: statusEvents.filter((event) => ids.includes(event.campaign_id)) }
      }
      return undefined
    }

    const html = renderToStaticMarkup(await AdminReportsPage()).replace(/\u00a0/g, " ")
    const doc = parseDoc(html)

    const historyCalls = state.calls.filter((c) => c.target === "campaign_status_events")
    expect(historyCalls).toHaveLength(1)
    const selectCols = String(op(historyCalls[0], "select")?.[0] ?? "")
    expect(selectCols).toBe("id, campaign_id, from_status, to_status, reason, created_at")
    expect(selectCols).not.toContain("actor_id")
    expect(op(historyCalls[0], "in")).toEqual(["campaign_id", [LIVE_ID, CLOSED_ID, BACK_ID]])
    expect(op(historyCalls[0], "order")).toEqual(["id", { ascending: false }])

    const cards = [...doc.querySelectorAll('section[aria-labelledby="unresolved"] > ul > li')]
    expect(cards).toHaveLength(3)

    // 1) LIVE_ID renders <details> with 2 transitions and multiline reason.
    const liveDetails = cards[0]!.querySelector("details")!
    expect(liveDetails).toBeTruthy()
    expect(liveDetails.querySelector("summary")?.textContent).toContain("Lịch sử trạng thái (2): Trường học Vùng Cao")
    expect(liveDetails.querySelector("summary .sr-only")?.textContent).toBe(": Trường học Vùng Cao")
    const liveItems = [...liveDetails.querySelectorAll("ol > li")]
    expect(liveItems).toHaveLength(2)
    expect(liveItems[0]!.textContent).toContain(`${STATUS_LABELS.suspended} → ${STATUS_LABELS.live}`)
    expect(liveItems[0]!.textContent).toContain(formatDateTime("2026-11-15T10:00:00.000Z"))
    const liveReason = liveItems[0]!.querySelector("p")!
    expect(liveReason.className).toContain("whitespace-pre-line")
    expect(liveReason.className).toContain("max-w-[68ch]")
    expect(liveReason.textContent).toBe("Đã đối chiếu giấy xác nhận hợp lệ.\nMở lại gây quỹ.")

    // 2) CLOSED_ID has 0 events -> no <details>.
    expect(cards[1]!.querySelector("details")).toBeNull()

    // 3) Missing campaign metadata falls back to item.campaign_id in sr-only summary context.
    const fallbackDetails = cards[2]!.querySelector("details")!
    expect(fallbackDetails).toBeTruthy()
    expect(fallbackDetails.querySelector("summary .sr-only")?.textContent).toBe(`: ${BACK_ID}`)

    // #resolved never renders <StatusHistory>.
    const resolvedSection = doc.querySelector('section[aria-labelledby="resolved"]')!
    expect(resolvedSection.querySelector("details")).toBeNull()
  })

  it("keeps /admin/reports usable when campaign_status_events fails (.catch(() => new Map()))", async () => {
    const unresolvedRows: CampaignReport[] = [reportRow("r-live", LIVE_ID)]
    const campaigns: ReportedCampaign[] = [campaignRow(LIVE_ID, { title: "Trường học Vùng Cao" })]

    state.handler = (call) => {
      if (call.target === "rpc:is_admin") return { data: true }
      if (call.target === "campaign_reports") {
        const eqStatus = call.ops.find(([n, col]) => n === "eq" && col === "status")?.[2] as string | undefined
        if (eqStatus) return { data: unresolvedRows.filter((r) => r.status === eqStatus) }
        const statusFilter = call.ops.find(([n, col]) => n === "in" && col === "status")?.[2] as string[] | undefined
        if (!statusFilter?.includes("open")) return { data: [] }
        return { data: unresolvedRows }
      }
      if (call.target === "rpc:managed_campaigns") return { data: campaigns }
      if (call.target === "campaign_status_events") {
        return { error: { code: "42501", message: "permission denied" } }
      }
      return undefined
    }

    const doc = parseDoc(renderToStaticMarkup(await AdminReportsPage()))
    const unresolvedSection = doc.querySelector('section[aria-labelledby="unresolved"]')!
    expect(unresolvedSection.textContent).toContain("Trường học Vùng Cao")
    expect(unresolvedSection.querySelector("details:not([data-report-action])")).toBeNull()
    expect(unresolvedSection.querySelector('details[data-report-action="suspend"]')).not.toBeNull()
  })

  it("condenses page intro into InfoTip and collapses destructive suspend/stop-payments actions into named disclosures while preserving 4-eyes own guard (DOS/Give#1129)", async () => {
    const unresolvedRows: CampaignReport[] = [
      reportRow("r-live", LIVE_ID, { status: "open", created_at: "2026-11-16T01:00:00.000Z" }),
      reportRow("r-own", OWN_ID, { status: "open", created_at: "2026-11-16T02:00:00.000Z" }),
      reportRow("r-back", BACK_ID, {
        status: "awaiting_organizer",
        action_taken: "asked_organizer",
        created_at: "2026-11-16T03:00:00.000Z",
      }),
    ]
    const campaigns: ReportedCampaign[] = [
      campaignRow(LIVE_ID, { title: "Trường học Vùng Cao", status: "live" }),
      campaignRow(OWN_ID, { title: "Chiến dịch Của Tôi", organizer_id: STAFF_USER, status: "live" }),
      campaignRow(BACK_ID, {
        title: "Đèn bàn thủ công",
        type: "back",
        status: "succeeded",
        payments_stopped_at: "2026-11-16T01:00:00.000Z",
        payments_stopped_note: "Tạm dừng để xác minh.",
      }),
    ]
    state.handler = (call) => {
      if (call.target === "rpc:is_admin") return { data: true }
      if (call.target === "campaign_reports") {
        const eqStatus = call.ops.find(([n, col]) => n === "eq" && col === "status")?.[2] as string | undefined
        if (eqStatus) return { data: unresolvedRows.filter((r) => r.status === eqStatus) }
        const statusFilter = call.ops.find(([n, col]) => n === "in" && col === "status")?.[2] as string[] | undefined
        if (!statusFilter?.includes("open")) return { data: [] }
        return { data: unresolvedRows }
      }
      if (call.target === "rpc:managed_campaigns") return { data: campaigns }
      if (call.target === "campaign_status_events") return { data: [] }
      return undefined
    }

    const doc = parseDoc(renderToStaticMarkup(await AdminReportsPage()))

    const infoTrigger = doc.querySelector('button[popovertarget="admin-reports-rules-info"]')
    expect(infoTrigger?.getAttribute("aria-label")).toBe("Quy định xử lý báo cáo chiến dịch và nhật ký kiểm toán")
    expect(doc.querySelector("#admin-reports-rules-info")?.textContent).toContain("nhật ký kiểm toán")

    const cards = [...doc.querySelectorAll('section[aria-labelledby="unresolved"] > ul > li')]
    expect(cards).toHaveLength(3)

    // Live campaign: ask_organizer & dismiss outside <details>; suspend inside collapsed group/suspend.
    const liveCard = cards[0]!
    expect(liveCard.querySelector('button[value="ask_organizer"]')?.closest("details")).toBeNull()
    expect(liveCard.querySelector('button[value="dismiss"]')?.closest("details")).toBeNull()
    const suspendDetails = liveCard.querySelector('details[data-report-action="suspend"]')!
    expect(suspendDetails).not.toBeNull()
    expect(suspendDetails.hasAttribute("open")).toBe(false)
    expect(suspendDetails.className).toContain("group/suspend")
    expect(suspendDetails.querySelector("summary")?.textContent).toContain("Tạm dừng chiến dịch: Trường học Vùng Cao")
    expect(suspendDetails.querySelector("summary svg")?.getAttribute("class")).toContain(
      "motion-reduce:transition-none"
    )
    expect(suspendDetails.querySelector('input[name="action"][value="suspend"]')).not.toBeNull()
    expect(suspendDetails.querySelector(`textarea#suspend-reason-${LIVE_ID}`)?.hasAttribute("required")).toBe(true)

    // Own campaign: 4-eyes guard hides all forms and action disclosures.
    const ownCard = cards[1]!
    expect(ownCard.querySelectorAll("form")).toHaveLength(0)
    expect(ownCard.querySelector("details[data-report-action]")).toBeNull()

    // Succeeded back campaign: stop_payment_requests inside collapsed group/stop-payments.
    const backCard = cards[2]!
    expect(backCard.querySelector('button[value="dismiss"]')?.closest("details")).toBeNull()
    const stopDetails = backCard.querySelector('details[data-report-action="stop_payment_requests"]')!
    expect(stopDetails).not.toBeNull()
    expect(stopDetails.hasAttribute("open")).toBe(false)
    expect(stopDetails.className).toContain("group/stop-payments")
    expect(stopDetails.querySelector("summary")?.textContent).toContain(
      "Cập nhật tạm dừng thanh toán: Đèn bàn thủ công"
    )
    expect(stopDetails.querySelector("summary svg")?.getAttribute("class")).toContain("motion-reduce:transition-none")
    expect(stopDetails.querySelector('input[name="action"][value="stop_payment_requests"]')).not.toBeNull()
    expect(stopDetails.querySelector(`textarea#stop-reason-${BACK_ID}`)?.hasAttribute("required")).toBe(true)
    expect(stopDetails.querySelector(`textarea#stop-note-${BACK_ID}`)?.hasAttribute("required")).toBe(true)
  })

  it("emits static route-scoped A4 @page print CSS, hides interactive moderation chrome, and preserves four-eyes & link security with zero raw palette (Give v100E, DOS/Give#1360)", async () => {
    const RAW_PALETTE_CLASS =
      /\b(?:bg|text|border|outline|ring)-(?:white|black|(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-\d{2,3})\b/

    const unresolvedRows: CampaignReport[] = [
      reportRow("r-live", LIVE_ID, { status: "open", created_at: "2026-11-16T01:00:00.000Z" }),
      reportRow("r-own", OWN_ID, { status: "open", created_at: "2026-11-16T02:00:00.000Z" }),
    ]
    const campaigns: ReportedCampaign[] = [
      campaignRow(LIVE_ID, { title: "Trường học Vùng Cao", status: "live" }),
      campaignRow(OWN_ID, { title: "Chiến dịch Của Tôi", organizer_id: STAFF_USER, status: "live" }),
    ]
    state.handler = (call) => {
      if (call.target === "rpc:is_admin") return { data: true }
      if (call.target === "campaign_reports") {
        const eqStatus = call.ops.find(([n, col]) => n === "eq" && col === "status")?.[2] as string | undefined
        if (eqStatus) return { data: unresolvedRows.filter((r) => r.status === eqStatus) }
        const statusFilter = call.ops.find(([n, col]) => n === "in" && col === "status")?.[2] as string[] | undefined
        if (!statusFilter?.includes("open")) return { data: [] }
        return { data: unresolvedRows }
      }
      if (call.target === "rpc:managed_campaigns") return { data: campaigns }
      if (call.target === "campaign_status_events") return { data: [] }
      return undefined
    }

    const html = renderToStaticMarkup(await AdminReportsPage())
    const doc = parseDoc(html)
    expect(state.dbServiceCalls).toBe(0)

    const root = doc.querySelector("[data-admin-reports-root]")
    expect(root).not.toBeNull()
    const styleEl = root?.querySelector("style[data-admin-reports-print-css]")
    expect(styleEl).not.toBeNull()
    const css = styleEl?.textContent ?? ""
    expect(css).toContain("@page { size: A4 portrait; margin: 14mm 12mm 16mm 12mm; }")
    expect(css).toContain("@media print {")
    expect(css).toContain("[data-admin-reports-root]")
    expect(css).toContain("background: #ffffff !important;")
    expect(css).toContain("color: #111318 !important;")
    expect(css).toContain("-webkit-print-color-adjust: exact;")
    expect(css).toContain("print-color-adjust: exact;")
    expect(css).toContain(".container-page:has([data-admin-reports-root]) > div:not(:has([data-admin-reports-root]))")
    expect(css).toContain('[data-admin-reports-root] section[aria-label="Bộ lọc và sắp xếp báo cáo chiến dịch"]')
    expect(css).toContain("[data-admin-reports-root] [data-report-action]")
    expect(css).toContain("[data-admin-reports-root] div:has(> [data-report-action])")
    expect(css).toContain('[data-admin-reports-root] a[href^="/admin/ai-screening"]')
    expect(css).toContain('[data-admin-reports-root] [data-slot="table-container"]')
    expect(css).toContain("overflow: visible !important;")
    expect(css).toContain("display: table-header-group;")
    expect(css).toContain("display: table-footer-group;")
    expect(css).toContain("break-inside: auto !important;")
    expect(css).toContain("break-after: avoid;")
    expect(css).toContain("break-inside: avoid;")
    expect(css).not.toContain("url(")
    expect(css).not.toContain("@import")
    expect(css).not.toMatch(/ul\s*\{[^}]*break-inside:\s*avoid/)
    expect(css).not.toMatch(/table\s*\{[^}]*break-inside:\s*avoid/)

    // Interactive CSV export link, InfoTip, and report type tabs carry print:hidden
    expect(doc.querySelector('a[href^="/admin/reports/export"]')?.getAttribute("class")).toContain("print:hidden")
    expect(
      doc.querySelector('span[data-slot="infotip"]:has(#admin-reports-rules-info)')?.getAttribute("class")
    ).toContain("print:hidden")
    expect(doc.querySelector('nav[aria-label="Loại báo cáo"]')?.getAttribute("class")).toContain("print:hidden")

    // Four-eyes own card keeps warning callout and zero moderation forms
    const ownCard = [...doc.querySelectorAll('section[aria-labelledby="unresolved"] > ul > li')][1]!
    expect(ownCard.textContent).toContain("Đây là chiến dịch của bạn; một kiểm duyệt viên khác cần xử lý")
    expect(ownCard.querySelectorAll("form")).toHaveLength(0)

    // New-tab campaign links preserve rel="noopener noreferrer"
    const blankLinks = Array.from(doc.querySelectorAll('a[target="_blank"]'))
    expect(blankLinks.length).toBeGreaterThan(0)
    for (const link of blankLinks) {
      expect(link.getAttribute("rel")).toBe("noopener noreferrer")
    }

    // Static CSS is completely invariant to untrusted searchParams input (zero interpolation)
    const injectedHtml = renderToStaticMarkup(
      await AdminReportsPage({ searchParams: Promise.resolve({ q: "x } @import url(https://evil.example); <style>" }) })
    )
    const injectedDoc = parseDoc(injectedHtml)
    const injectedCss = injectedDoc.querySelector("style[data-admin-reports-print-css]")?.textContent ?? ""
    expect(injectedCss).toBe(css)
    expect(injectedCss).not.toContain("evil.example")

    for (const rendered of [html, injectedHtml]) {
      expect(rendered).not.toMatch(RAW_PALETTE_CLASS)
    }
  })

  it("surfaces PrintReportsButton beside min-h-11 CSV link and renders PII-safe data-print-active-filters only when filtered (Give v134C, DOS/Give#1764)", async () => {
    const RAW_PALETTE_CLASS =
      /\b(?:bg|text|border|outline|ring)-(?:white|black|(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-\d{2,3})\b/

    const unresolvedRows: CampaignReport[] = [
      reportRow("r-live", LIVE_ID, {
        reason_code: "fraud_or_impersonation",
        details: "Mạo danh tổ chức tại Đắk Lắk.",
        status: "open",
        created_at: "2026-11-16T02:00:00.000Z",
      }),
    ]
    const campaigns: ReportedCampaign[] = [campaignRow(LIVE_ID, { title: "Trường học Đắk Lắk", status: "live" })]
    state.handler = (call) => {
      if (call.target === "rpc:is_admin") return { data: true }
      if (call.target === "campaign_reports") {
        const eqStatus = call.ops.find(([n, col]) => n === "eq" && col === "status")?.[2] as string | undefined
        if (eqStatus) return { data: unresolvedRows.filter((r) => r.status === eqStatus) }
        const statusFilter = call.ops.find(([n, col]) => n === "in" && col === "status")?.[2] as string[] | undefined
        if (!statusFilter?.includes("open")) return { data: [] }
        return { data: unresolvedRows }
      }
      if (call.target === "rpc:managed_campaigns") return { data: campaigns }
      if (call.target === "campaign_status_events") return { data: [] }
      return undefined
    }

    // 1. Unfiltered: PrintReportsButton + min-h-11 CSV link present; data-print-active-filters omitted.
    const unfilteredHtml = renderToStaticMarkup(await AdminReportsPage())
    const unfilteredDoc = parseDoc(unfilteredHtml)
    const printBtn = unfilteredDoc.querySelector("button[data-print-reports-button]")
    expect(printBtn).not.toBeNull()
    expect(printBtn?.getAttribute("type")).toBe("button")
    expect(printBtn?.getAttribute("aria-label")).toBe("In / Lưu PDF bảng báo cáo chiến dịch")
    expect(printBtn?.className).toContain("min-h-11")
    expect(printBtn?.className).toContain("print:hidden")
    const csvLink = unfilteredDoc.querySelector('a[href^="/admin/reports/export"]')
    expect(csvLink).not.toBeNull()
    expect(csvLink?.className).toContain("min-h-11")
    expect(csvLink?.className).toContain("print:hidden")
    expect(unfilteredDoc.querySelector("p[data-print-active-filters]")).toBeNull()
    expect(unfilteredDoc.querySelector("p[data-admin-reports-print-range]")).toBeNull()
    expect(unfilteredHtml).not.toMatch(RAW_PALETTE_CLASS)
    expect(unfilteredHtml).not.toContain("\u2014")

    // 2. Sort-only: omits "Đang lọc (0)" and prints only sort label.
    const sortOnlyDoc = parseDoc(
      renderToStaticMarkup(await AdminReportsPage({ searchParams: Promise.resolve({ sort: "reports_desc" }) }))
    )
    const sortSummary = sortOnlyDoc.querySelector("p[data-print-active-filters]")
    expect(sortSummary).not.toBeNull()
    expect(sortSummary?.className).toContain("hidden")
    expect(sortSummary?.className).toContain("print:block")
    expect(sortSummary?.className).toContain("break-words")
    expect(sortSummary?.className).toContain("tabular-nums")
    expect(sortSummary?.textContent).toBe("Sắp xếp: Nhiều báo cáo nhất trước")
    expect(sortSummary?.textContent).not.toContain("Đang lọc (0)")

    // 3. Combined filters with phone, email, STK, and CCCD in q: fail closed cleanly and keep CSS clean.
    const piiCases = [
      {
        q: "lan.nguyen@example.vn 0912345678",
        mustNotContain: ["lan.nguyen@example.vn", "example.vn", "0912345678", "678"],
        mustContain: ["(đã ẩn vì có thể chứa thông tin cá nhân)"],
      },
      {
        q: "STK 19034567890123",
        mustNotContain: ["19034567890123", "0123"],
        mustContain: ["(đã ẩn vì có thể chứa thông tin cá nhân)"],
      },
      {
        q: "CCCD 079095001234",
        mustNotContain: ["079095001234", "0790", "1234"],
        mustContain: ["(đã ẩn vì có thể chứa thông tin cá nhân)"],
      },
    ]
    for (const pii of piiCases) {
      const piiHtml = renderToStaticMarkup(
        await AdminReportsPage({
          searchParams: Promise.resolve({
            triage: "open",
            reason: "fraud_or_impersonation",
            q: pii.q,
            sort: "newest",
          }),
        })
      )
      const piiDoc = parseDoc(piiHtml)
      const piiSummary = piiDoc.querySelector("p[data-print-active-filters]")
      expect(piiSummary, pii.q).not.toBeNull()
      const text = piiSummary?.textContent ?? ""
      expect(text, pii.q).toContain("Đang lọc (3): ")
      expect(text, pii.q).toContain("Nhóm: Có báo cáo mới")
      expect(text, pii.q).toContain("Lý do: ")
      expect(text, pii.q).toContain("Sắp xếp: Báo cáo mới nhất trước")
      for (const secret of pii.mustNotContain) {
        expect(text, `${pii.q} leaked ${secret}`).not.toContain(secret)
      }
      for (const masked of pii.mustContain) {
        expect(text, `${pii.q} missing ${masked}`).toContain(masked)
      }
      expect(piiDoc.querySelector("style[data-admin-reports-print-css]")?.textContent ?? "").not.toContain(
        "data-print-active-filters"
      )
      expect(piiHtml).not.toMatch(RAW_PALETTE_CLASS)
      expect(piiHtml).not.toContain("\u2014")
    }

    // 4. Empty queue: still surfaces PrintReportsButton & min-h-11 CSV link; unfiltered omits summary,
    //    whitespace-only q omits summary.
    state.handler = (call) => {
      if (call.target === "rpc:is_admin") return { data: true }
      if (call.target === "campaign_reports") return { data: [] }
      return undefined
    }
    const emptyUnfilteredDoc = parseDoc(renderToStaticMarkup(await AdminReportsPage()))
    expect(emptyUnfilteredDoc.querySelector("button[data-print-reports-button]")).not.toBeNull()
    expect(emptyUnfilteredDoc.querySelector('a[href="/admin/reports/export"]')?.className).toContain("min-h-11")
    expect(emptyUnfilteredDoc.querySelector("p[data-print-active-filters]")).toBeNull()

    const emptyWhitespaceDoc = parseDoc(
      renderToStaticMarkup(await AdminReportsPage({ searchParams: Promise.resolve({ q: "   " }) }))
    )
    expect(emptyWhitespaceDoc.querySelector("p[data-print-active-filters]")).toBeNull()

    const emptyFilteredDoc = parseDoc(
      renderToStaticMarkup(
        await AdminReportsPage({ searchParams: Promise.resolve({ triage: "awaiting", q: "0912345678" }) })
      )
    )
    const emptyFilteredSummary = emptyFilteredDoc.querySelector("p[data-print-active-filters]")
    expect(emptyFilteredSummary?.textContent).toBe(
      "Đang lọc (2): Nhóm: Chỉ chờ phản hồi · Từ khóa: “(đã ẩn vì có thể chứa thông tin cá nhân)”"
    )
    expect(emptyFilteredSummary?.textContent).not.toContain("0912345678")
  })
})

describe("AdminLayout navigation link for /admin/reports (DOS/Give#98)", () => {
  it("shows 'Báo cáo' (/admin/reports) for moderators/admins and hides it for finance-only staff", async () => {
    state.handler = (call) => {
      if (call.target === "rpc:is_admin") {
        const roles = (op(call, "args")?.[0] as { p_roles?: readonly string[] } | undefined)?.p_roles
        return { data: roles === MODERATION_ROLES }
      }
      return undefined
    }
    const modHtml = renderToStaticMarkup(await AdminLayout({ children: createElement("div", null, "body") }))
    const modDoc = parseDoc(modHtml)
    const reportLink = modDoc.querySelector('a[href="/admin/reports"]')
    expect(reportLink?.textContent).toContain("Báo cáo")
    expect(reportLink?.getAttribute("aria-current")).toBe("page")

    state.handler = (call) => {
      if (call.target === "rpc:is_admin") {
        const roles = (op(call, "args")?.[0] as { p_roles?: readonly string[] } | undefined)?.p_roles
        return { data: roles === FINANCE_ROLES }
      }
      return undefined
    }
    const finHtml = renderToStaticMarkup(await AdminLayout({ children: createElement("div", null, "body") }))
    const finDoc = parseDoc(finHtml)
    expect(finDoc.querySelector('a[href="/admin/reports"]')).toBeNull()
    expect(finDoc.querySelector('a[href="/admin/accounts"]')).not.toBeNull()
  })
})
