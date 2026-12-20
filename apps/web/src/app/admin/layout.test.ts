// @vitest-environment happy-dom
/**
 * Covers `AdminLayout` + `AdminNav` + `SectionNav` live pending badges
 * (DOS/Give#380): zero queue queries for non-staff / signed-out visitors,
 * strict role isolation & `dbService()` gating behind `admin === true`,
 * badge aggregation, `99+` visual capping with exact sr-only context, and
 * omission of zero/failed counts.
 */
import { Window } from "happy-dom"
import { renderToStaticMarkup } from "react-dom/server"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { MODERATION_ROLES } from "@/lib/evidence-moderation"
import { FINANCE_ROLES } from "@/lib/receiving-accounts"
import { fakeDb, op, type Call, type Handler } from "@/test/fake-db"

const state = vi.hoisted(() => ({
  pathname: "/admin",
  session: {
    user: { id: "11111111-1111-4111-8111-111111111111", email: "staff@dos.me", name: "Nhân sự" },
    accessToken: "staff-token",
  } as { user: { id: string; email: string; name: string }; accessToken: string } | null,
  dbHandler: (() => undefined) as Handler,
  outboxHandler: (() => undefined) as Handler,
  dbCalls: [] as Call[],
  outboxCalls: [] as Call[],
}))

const getSessionMock = vi.hoisted(() => vi.fn(async () => state.session))
const dbAsMock = vi.hoisted(() => vi.fn((_token?: string) => fakeDb((c) => state.dbHandler(c), state.dbCalls)))
const dbServiceMock = vi.hoisted(() => vi.fn(() => fakeDb((c) => state.outboxHandler(c), state.outboxCalls)))

vi.mock("next/navigation", () => ({
  usePathname: () => state.pathname,
}))
vi.mock("@/lib/auth/session", () => ({
  getSession: getSessionMock,
}))
vi.mock("@/lib/supabase", () => ({
  dbAs: dbAsMock,
  dbService: dbServiceMock,
}))

const { default: AdminLayout } = await import("./layout")

const parser = new new Window().DOMParser()

function setupRoles({
  moderates = false,
  finance = false,
  admin = false,
  counts = {} as Partial<Record<string, number | null>>,
} = {}) {
  state.dbHandler = (call) => {
    if (call.target === "rpc:is_admin") {
      const roles = (op(call, "args")?.[0] as { p_roles: readonly string[] } | undefined)?.p_roles ?? []
      if (roles === MODERATION_ROLES || roles.includes("moderator")) return { data: moderates }
      if (roles === FINANCE_ROLES || roles.includes("finance")) return { data: finance }
      return { data: admin }
    }
    if (call.target === "campaigns") return { count: counts.reviewCampaigns ?? 0 }
    if (call.target === "rpc:campaigns_waiting_for_account") {
      const n = counts.waitingForAccount ?? 0
      return { data: Array.from({ length: n }, (_, i) => ({ campaign_id: `w-${i}` })) }
    }
    if (call.target === "rpc:campaigns_needing_recovery") {
      const n = counts.recoveryCampaigns ?? 0
      return { data: Array.from({ length: n }, (_, i) => ({ campaign_id: `r-${i}` })) }
    }
    if (call.target === "organizers") return { count: counts.pendingOrganizers ?? 0 }
    if (call.target === "campaign_reports") return { count: counts.campaignReports ?? 0 }
    if (call.target === "rpc:list_comment_reports") {
      const n = counts.commentReports ?? 0
      return { data: n > 0 ? [{ id: "c1", total_count: n }] : [] }
    }
    if (call.target === "rpc:list_reported_contribution_messages") {
      const n = counts.wishReports ?? 0
      return { data: n > 0 ? [{ id: "m1", total_count: n }] : [] }
    }
    if (call.target === "evidence_reports") {
      if (counts.evidenceReports === null) return { error: { code: "42501", message: "denied" } }
      return { count: counts.evidenceReports ?? 0 }
    }
    if (call.target === "receiving_accounts") return { count: counts.pendingAccounts ?? 0 }
    if (call.target === "account_swap_requests") return { count: counts.pendingAccountSwaps ?? 0 }
    if (call.target === "statement_import_rows") return { count: counts.ambiguousStatementRows ?? 0 }
    if (call.target === "bank_transactions") {
      if (op(call, "eq")?.[1] === "out") return { count: counts.pendingRefunds ?? 0 }
      const select = String(op(call, "select")?.[0] ?? "")
      if (select.includes("inbound_explanation_returns!inner")) return { count: 0 }
      return { count: counts.unmatchedTransactions ?? 0 }
    }
    if (call.target === "parked_inbound_events") return { count: counts.parkedInboundEvents ?? 0 }
    if (call.target === "campaign_sponsor_matches") return { count: counts.pendingSponsorMatches ?? 0 }
    return undefined
  }
  state.outboxHandler = (call) => {
    if (call.target === "outbox") {
      if (op(call, "eq")?.[1] === "dead") return { count: counts.outboxDead ?? 0 }
      return { count: counts.outboxHeld ?? 0 }
    }
    return undefined
  }
}

async function renderLayout() {
  const el = await AdminLayout({ children: "Nội dung trang" })
  const html = renderToStaticMarkup(el)
  return { html, doc: parser.parseFromString(html, "text/html") }
}

beforeEach(() => {
  state.pathname = "/admin"
  state.session = {
    user: { id: "11111111-1111-4111-8111-111111111111", email: "staff@dos.me", name: "Nhân sự" },
    accessToken: "staff-token",
  }
  state.dbCalls.length = 0
  state.outboxCalls.length = 0
  getSessionMock.mockClear()
  dbAsMock.mockClear()
  dbServiceMock.mockClear()
})

afterEach(() => {
  vi.restoreAllMocks()
})

describe("AdminLayout navigation & live queue badges (DOS/Give#380)", () => {
  it("renders no nav and runs zero queries when signed out", async () => {
    state.session = null
    const { doc } = await renderLayout()

    expect(doc.querySelector("nav")).toBeNull()
    expect(dbAsMock).not.toHaveBeenCalled()
    expect(dbServiceMock).not.toHaveBeenCalled()
    expect(state.dbCalls).toHaveLength(0)
  })

  it("renders no nav and runs zero queue queries for non-staff callers", async () => {
    setupRoles({ moderates: false, finance: false, admin: false })
    const { doc } = await renderLayout()

    expect(doc.querySelector("nav")).toBeNull()
    expect(state.dbCalls.map((c) => c.target)).toEqual(["rpc:is_admin", "rpc:is_admin"])
    expect(dbServiceMock).not.toHaveBeenCalled()
    expect(state.outboxCalls).toHaveLength(0)
  })

  it("renders aggregated moderation badges, caps > 99 as 99+ with sr-only exact count, omits 0/failed badges, and never calls dbService", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {})
    setupRoles({
      moderates: true,
      finance: false,
      admin: false,
      counts: {
        reviewCampaigns: 2,
        waitingForAccount: 1,
        recoveryCampaigns: 0,
        pendingOrganizers: 3, // /admin total = 6
        campaignReports: 95,
        commentReports: 10,
        wishReports: 5, // /admin/reports total = 110 -> "99+"
        evidenceReports: null, // failed -> omitted
      },
    })

    const { doc } = await renderLayout()

    expect(dbServiceMock).not.toHaveBeenCalled()
    expect(state.outboxCalls).toHaveLength(0)
    expect(errorSpy).toHaveBeenCalledTimes(1)

    // Desktop nav is the second <nav aria-label="Trang quản trị">; mobile TabNav is the first.
    const navs = Array.from(doc.querySelectorAll('nav[aria-label="Trang quản trị"]'))
    expect(navs).toHaveLength(2)

    const [mobileNav, desktopNav] = navs

    // /admin (current) shows badge "6" + sr-only "(6 mục chờ xử lý)"
    const desktopAdminLink = desktopNav!.querySelector('a[href="/admin"]')!
    expect(desktopAdminLink.getAttribute("aria-current")).toBe("page")
    expect(desktopAdminLink.querySelector('[aria-hidden="true"]')?.textContent).toBe("6")
    expect(desktopAdminLink.querySelector(".sr-only")?.textContent).toContain("6 mục chờ xử lý")

    // /admin/reports shows visual "99+" and sr-only exact "110 mục chờ xử lý" in both mobile and desktop navs
    const desktopReportsLink = desktopNav!.querySelector('a[href="/admin/reports"]')!
    expect(desktopReportsLink.querySelector('[aria-hidden="true"]')?.textContent).toBe("99+")
    expect(desktopReportsLink.querySelector(".sr-only")?.textContent).toContain("110 mục chờ xử lý")

    const mobileReportsLink = mobileNav!.querySelector('a[href="/admin/reports"]')!
    expect(mobileReportsLink.querySelector('[aria-hidden="true"]')?.textContent).toBe("(99+)")
    expect(mobileReportsLink.querySelector(".sr-only")?.textContent).toContain("110 mục chờ xử lý")

    // Failed /admin/evidence and badge-less /admin/payment-requests omit badges completely.
    expect(desktopNav!.querySelector('a[href="/admin/evidence"] [aria-hidden="true"]')).toBeNull()
    expect(desktopNav!.querySelector('a[href="/admin/payment-requests"] [aria-hidden="true"]')).toBeNull()
    // AI Screening workbench link is visible for moderators (DOS/Give#556).
    expect(desktopNav!.querySelector('a[href="/admin/ai-screening"]')?.textContent).toBe("Thẩm định AI")
    // Finance and admin links are absent.
    expect(desktopNav!.querySelector('a[href="/admin/accounts"]')).toBeNull()
    expect(desktopNav!.querySelector('a[href="/admin/matches"]')).toBeNull()
    expect(desktopNav!.querySelector('a[href="/admin/compliance"]')).toBeNull()
    expect(desktopNav!.querySelector('a[href="/admin/emails"]')).toBeNull()
    expect(desktopNav!.querySelector('a[href="/admin/audit"]')).toBeNull()
  })

  it("renders finance badges and email outbox badge via dbService only when admin === true", async () => {
    state.pathname = "/admin/emails"
    setupRoles({
      moderates: true,
      finance: true,
      admin: true,
      counts: {
        pendingAccounts: 4,
        pendingAccountSwaps: 0,
        ambiguousStatementRows: 12,
        unmatchedTransactions: 3,
        pendingRefunds: 1,
        parkedInboundEvents: 2,
        pendingSponsorMatches: 3,
        outboxDead: 2,
        outboxHeld: 5, // total = 7
      },
    })

    const { doc } = await renderLayout()

    expect(dbServiceMock).toHaveBeenCalledTimes(1)
    expect(state.outboxCalls.map((c) => c.target)).toEqual(["outbox", "outbox"])

    const desktopNav = doc.querySelectorAll('nav[aria-label="Trang quản trị"]')[1]!
    expect(desktopNav.querySelector('a[href="/admin/accounts"] [aria-hidden="true"]')?.textContent).toBe("4")
    // Zero count omits badge and visually dims the queue link
    const swapsLink = desktopNav.querySelector('a[href="/admin/account-swaps"]')!
    expect(swapsLink.querySelector('[aria-hidden="true"]')).toBeNull()
    expect(swapsLink.getAttribute("data-empty-queue")).toBe("true")
    expect(swapsLink.className).toContain("text-muted")

    // Active queues with count > 0 are highlighted (not dimmed)
    const accountsLink = desktopNav.querySelector('a[href="/admin/accounts"]')!
    expect(accountsLink.getAttribute("data-empty-queue")).toBeNull()
    expect(accountsLink.className).toContain("font-semibold")
    expect(accountsLink.className).toContain("text-fg")

    expect(desktopNav.querySelector('a[href="/admin/statements"] [aria-hidden="true"]')?.textContent).toBe("12")
    expect(desktopNav.querySelector('a[href="/admin/unmatched"] [aria-hidden="true"]')?.textContent).toBe("3")
    expect(desktopNav.querySelector('a[href="/admin/refunds"] [aria-hidden="true"]')?.textContent).toBe("1")
    expect(desktopNav.querySelector('a[href="/admin/inbound"] [aria-hidden="true"]')?.textContent).toBe("2")
    expect(desktopNav.querySelector('a[href="/admin/matches"] [aria-hidden="true"]')?.textContent).toBe("3")
    const complianceLink = desktopNav.querySelector('a[href="/admin/compliance"]')
    expect(complianceLink?.textContent).toBe("Giám sát NĐ 93")
    expect(complianceLink?.querySelector('[aria-hidden="true"]')).toBeNull()
    expect(complianceLink?.getAttribute("data-empty-queue")).toBeNull()
    expect(desktopNav.querySelector('a[href="/admin/emails"] [aria-hidden="true"]')?.textContent).toBe("7")
    expect(desktopNav.querySelector('a[href="/admin/emails"]')?.getAttribute("aria-current")).toBe("page")
    const auditLink = desktopNav.querySelector('a[href="/admin/audit"]')
    expect(auditLink?.textContent).toBe("Nhật ký kiểm toán")
    expect(auditLink?.querySelector('[aria-hidden="true"]')).toBeNull()

    // 3 headed clusters group all 17 links in exact order (DOS/Give#1026)
    const groups = Array.from(desktopNav.querySelectorAll("[data-nav-group]"))
    expect(groups).toHaveLength(3)
    expect(groups.map((g) => g.getAttribute("data-nav-group"))).toEqual(["urgent", "money", "system"])
    expect(groups.map((g) => g.querySelector("p")?.textContent)).toEqual([
      "Cần duyệt ngay",
      "Tài khoản & Dòng tiền",
      "Công cụ & Hệ thống",
    ])
    expect(Array.from(groups[0]!.querySelectorAll("a")).map((a) => a.getAttribute("href"))).toEqual([
      "/admin",
      "/admin/accounts",
      "/admin/reports",
      "/admin/evidence",
      "/admin/refunds",
    ])
    expect(Array.from(groups[1]!.querySelectorAll("a")).map((a) => a.getAttribute("href"))).toEqual([
      "/admin/account-swaps",
      "/admin/own-transfers",
      "/admin/statements",
      "/admin/unmatched",
      "/admin/inbound",
      "/admin/matches",
      "/admin/payment-requests",
    ])
    expect(Array.from(groups[2]!.querySelectorAll("a")).map((a) => a.getAttribute("href"))).toEqual([
      "/admin/ai-screening",
      "/admin/compliance",
      "/admin/emails",
      "/admin/roles",
      "/admin/audit",
    ])
  })

  it("never dims the active current page when count === 0 and omits empty clusters cleanly (DOS/Give#1026)", async () => {
    state.pathname = "/admin"
    setupRoles({
      moderates: true,
      finance: false,
      admin: false,
      counts: {
        reviewCampaigns: 0,
        waitingForAccount: 0,
        recoveryCampaigns: 0,
        pendingOrganizers: 0,
        campaignReports: 0,
        commentReports: 0,
        wishReports: 0,
      },
    })
    const { doc } = await renderLayout()
    const desktopNav = doc.querySelectorAll('nav[aria-label="Trang quản trị"]')[1]!

    // Active /admin has count === 0 -> never dimmed
    const adminLink = desktopNav.querySelector('a[href="/admin"]')!
    expect(adminLink.getAttribute("aria-current")).toBe("page")
    expect(adminLink.getAttribute("data-empty-queue")).toBeNull()
    expect(adminLink.className).toContain("bg-primary-soft")
    expect(adminLink.className).toContain("text-primary")

    // Inactive /admin/reports has count === 0 -> visually dimmed
    const reportsLink = desktopNav.querySelector('a[href="/admin/reports"]')!
    expect(reportsLink.getAttribute("data-empty-queue")).toBe("true")
    expect(reportsLink.className).toContain("text-muted")

    // AdminNav omits clusters with empty links array directly
    const { AdminNav } = await import("./_components/AdminNav")
    const { createElement } = await import("react")
    const partialHtml = renderToStaticMarkup(
      createElement(AdminNav, {
        groups: [
          { id: "urgent", label: "Cần duyệt ngay", links: [] },
          { id: "system", label: "Công cụ & Hệ thống", links: [{ href: "/admin/audit", label: "Nhật ký kiểm toán" }] },
        ],
      })
    )
    const partialDoc = parser.parseFromString(partialHtml, "text/html")
    const partialDesktopNav = partialDoc.querySelectorAll('nav[aria-label="Trang quản trị"]')[1]!
    const partialGroups = Array.from(partialDesktopNav.querySelectorAll("[data-nav-group]"))
    expect(partialGroups).toHaveLength(1)
    expect(partialGroups[0]!.getAttribute("data-nav-group")).toBe("system")
  })

  it("shows /admin/compliance to finance-only staff, hides /admin/audit, and marks active states (DOS/Give#421, #445)", async () => {
    state.pathname = "/admin/compliance"
    setupRoles({ moderates: false, finance: true, admin: false })
    const { doc: financeDoc } = await renderLayout()
    const financeDesktopNav = financeDoc.querySelectorAll('nav[aria-label="Trang quản trị"]')[1]!
    expect(financeDesktopNav.querySelector('a[href="/admin/accounts"]')).not.toBeNull()
    expect(financeDesktopNav.querySelector('a[href="/admin/matches"]')?.textContent).toContain("Tài trợ đối ứng")
    const financeComplianceLink = financeDesktopNav.querySelector('a[href="/admin/compliance"]')
    expect(financeComplianceLink?.textContent).toBe("Giám sát NĐ 93")
    expect(financeComplianceLink?.getAttribute("aria-current")).toBe("page")
    expect(financeDesktopNav.querySelector('a[href="/admin/ai-screening"]')?.textContent).toBe("Thẩm định AI")
    expect(financeDesktopNav.querySelector('a[href="/admin/audit"]')).toBeNull()

    state.pathname = "/admin/ai-screening"
    const { doc: financeAiDoc } = await renderLayout()
    const financeAiDesktopNav = financeAiDoc.querySelectorAll('nav[aria-label="Trang quản trị"]')[1]!
    expect(financeAiDesktopNav.querySelector('a[href="/admin/ai-screening"]')?.getAttribute("aria-current")).toBe(
      "page"
    )

    state.pathname = "/admin/audit"
    setupRoles({ moderates: true, finance: true, admin: true })
    const { doc: adminDoc } = await renderLayout()
    const adminDesktopNav = adminDoc.querySelectorAll('nav[aria-label="Trang quản trị"]')[1]!
    const auditLink = adminDesktopNav.querySelector('a[href="/admin/audit"]')
    expect(auditLink?.textContent).toBe("Nhật ký kiểm toán")
    expect(auditLink?.getAttribute("aria-current")).toBe("page")
  })
})
