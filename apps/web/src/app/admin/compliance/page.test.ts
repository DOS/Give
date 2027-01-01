// @vitest-environment happy-dom
import { Window } from "happy-dom"
import { renderToStaticMarkup } from "react-dom/server"
import { beforeEach, describe, expect, it, vi } from "vitest"

import {
  ADMIN_COMPLIANCE_MANAGED_COLUMNS,
  ADMIN_COMPLIANCE_PUBLIC_COLUMNS,
  type ManagedCampaignComplianceRow,
  type PublicCampaignComplianceRow,
} from "@/lib/admin-compliance"
import { MODERATION_ROLES } from "@/lib/evidence-moderation"
import { FINANCE_ROLES } from "@/lib/receiving-accounts"
import { fakeDb, op, type Call, type Handler } from "@/test/fake-db"

const FINANCE_ID = "11111111-1111-4111-8111-111111111111"
const CAMPAIGN_ID_1 = "22222222-2222-4222-8222-222222222222"
const CAMPAIGN_ID_2 = "33333333-3333-4333-8333-333333333333"

const NOT_FOUND = Symbol("notFound")
const REDIRECT = Symbol("redirect")

const state = vi.hoisted(() => ({
  session: null as { user: { id: string; email: string; name: string }; accessToken: string } | null,
  redirectTo: null as string | null,
  handler: (() => undefined) as Handler,
  calls: [] as Call[],
  tokens: [] as (string | undefined)[],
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
  dbAs: (token?: string) => {
    state.tokens.push(token)
    return fakeDb((call) => state.handler(call), state.calls)
  },
  dbService: () => {
    state.dbServiceCalls += 1
    throw new Error("dbService must never be called in /admin/compliance")
  },
}))

const { default: AdminCompliancePage, metadata } = await import("./page")
const parser = new new Window().DOMParser()

function makePublicRow(overrides: Partial<PublicCampaignComplianceRow> & { id: string }): PublicCampaignComplianceRow {
  return {
    type: "give",
    status: "live",
    asset: "VND",
    goal_amount: 50_000_000,
    pledged_amount: 0,
    paid_amount: 30_000_000,
    other_in_amount: 0,
    disbursed_amount: 10_000_000,
    unexplained_out_amount: 4_000_000,
    unexplained_out_count: 2,
    refunded_amount: 0,
    refund_owed_amount: 0,
    supporters_count: 15,
    backers_count: 0,
    ...overrides,
  }
}

function makeManagedRow(
  overrides: Partial<ManagedCampaignComplianceRow> & { id: string }
): ManagedCampaignComplianceRow {
  return {
    slug: `chien-dich-${overrides.id.slice(0, 8)}`,
    title: "Hỗ trợ đồng bào miền Trung",
    type: "give",
    status: "live",
    ends_at: "2026-12-31T16:59:59.000Z",
    outcome_at: null,
    payments_stopped_at: null,
    created_at: "2026-10-01T00:00:00.000Z",
    ...overrides,
  }
}

async function renderPage(searchParams?: Record<string, string | string[] | undefined>) {
  const el = await AdminCompliancePage(searchParams ? { searchParams: Promise.resolve(searchParams) } : {})
  const html = renderToStaticMarkup(el)
  return { html, doc: parser.parseFromString(html, "text/html") }
}

beforeEach(() => {
  state.session = {
    user: { id: FINANCE_ID, email: "finance@dos.me", name: "Tài chính" },
    accessToken: "finance-jwt",
  }
  state.redirectTo = null
  state.calls.length = 0
  state.tokens.length = 0
  state.dbServiceCalls = 0
  state.handler = (call) => {
    if (call.target === "rpc:is_admin") return { data: true }
    if (call.target === "public_campaigns") {
      return {
        data: [
          makePublicRow({ id: CAMPAIGN_ID_1 }),
          makePublicRow({
            id: CAMPAIGN_ID_2,
            type: "back",
            status: "succeeded",
            asset: "USDT",
            refund_owed_amount: 250,
            unexplained_out_amount: 0,
            unexplained_out_count: 0,
          }),
        ],
      }
    }
    if (call.target === "rpc:managed_campaigns") {
      return {
        data: [
          makeManagedRow({ id: CAMPAIGN_ID_1, slug: "ho-tro-mien-trung", title: "Hỗ trợ miền Trung" }),
          makeManagedRow({
            id: CAMPAIGN_ID_2,
            slug: "du-an-usdt",
            title: "Dự án quốc tế",
            type: "back",
            status: "succeeded",
            payments_stopped_at: "2026-12-01T00:00:00.000Z",
          }),
        ],
      }
    }
    if (call.target === "rpc:public_campaign_statement_freshness") {
      return { data: [{ campaign_id: CAMPAIGN_ID_1, last_statement_at: "2026-10-01T00:00:00.000Z" }] }
    }
    if (call.target === "campaign_impact_reports") return { data: [] }
    if (call.target === "rpc:public_campaign_organizers") {
      return {
        data: [
          {
            campaign_id: CAMPAIGN_ID_1,
            display_name: "Quỹ Minh Bạch",
            kind: "organization",
            verification_status: "verified",
            handle: "quy-minh-bach",
          },
          {
            campaign_id: CAMPAIGN_ID_2,
            display_name: "Nhóm Dự Án",
            kind: "individual",
            verification_status: "verified",
            handle: "admin", // reserved -> must not render /u/admin
          },
        ],
      }
    }
    return undefined
  }
})

describe("AdminCompliancePage (/admin/compliance, DOS/Give#445)", () => {
  it("sets noindex/nofollow metadata and redirects guests to login preserving active filters", async () => {
    expect(metadata.robots).toEqual({ index: false, follow: false })
    state.session = null

    await expect(renderPage({ risk: "unexplained_out", type: "give" })).rejects.toBe(REDIRECT)
    expect(state.redirectTo).toBe(
      `/auth/login?return_path=${encodeURIComponent("/admin/compliance?risk=unexplained_out&type=give")}`
    )
    expect(state.calls).toHaveLength(0)
    expect(state.dbServiceCalls).toBe(0)
  })

  it("returns 404 for non-finance/non-admin callers (moderators/users) BEFORE querying any campaign data", async () => {
    state.handler = (call) => {
      if (call.target === "rpc:is_admin") return { data: false }
      return undefined
    }

    await expect(renderPage()).rejects.toBe(NOT_FOUND)
    expect(state.calls.map((c) => c.target)).toEqual(["rpc:is_admin"])
    expect(op(state.calls[0], "args")).toEqual([{ p_roles: FINANCE_ROLES }])
    expect(state.dbServiceCalls).toBe(0)
  })

  it("redirects cleanly to login when JWT is rejected (PGRST301/PGRST303) during RBAC or data fetch", async () => {
    state.handler = (call) => {
      if (call.target === "rpc:is_admin") return { error: { code: "PGRST301", message: "JWT expired" } }
      return undefined
    }
    await expect(renderPage({ risk: "refund_owed" })).rejects.toBe(REDIRECT)
    expect(state.redirectTo).toBe(`/auth/login?return_path=${encodeURIComponent("/admin/compliance?risk=refund_owed")}`)

    state.redirectTo = null
    state.handler = (call) => {
      if (call.target === "rpc:is_admin") return { data: true }
      if (call.target === "rpc:public_campaign_statement_freshness") {
        return { error: { code: "PGRST303", message: "JWT expired" } }
      }
      if (call.target === "public_campaigns") return { data: [makePublicRow({ id: CAMPAIGN_ID_1 })] }
      if (call.target === "rpc:managed_campaigns") return { data: [makeManagedRow({ id: CAMPAIGN_ID_1 })] }
      return { data: [] }
    }
    await expect(renderPage()).rejects.toBe(REDIRECT)
    expect(state.redirectTo).toBe(`/auth/login?return_path=${encodeURIComponent("/admin/compliance")}`)
  })

  it("fails closed (rethrows) on unexpected DB/RPC errors instead of fabricating 0 risk counts", async () => {
    state.handler = (call) => {
      if (call.target === "rpc:is_admin") return { data: true }
      if (call.target === "public_campaigns") return { data: [makePublicRow({ id: CAMPAIGN_ID_1 })] }
      if (call.target === "rpc:managed_campaigns") return { data: [makeManagedRow({ id: CAMPAIGN_ID_1 })] }
      if (call.target === "rpc:public_campaign_statement_freshness") {
        return { error: { code: "57014", message: "statement timeout" } }
      }
      return { data: [] }
    }

    await expect(renderPage()).rejects.toMatchObject({ code: "57014" })
  })

  it("renders KPIs, non-VND notice, 1-click drill-downs, validated organizer links, and filter-clearing Tất cả pill", async () => {
    const { html, doc } = await renderPage({ risk: "at_risk", type: "all", status: "all" })

    expect(state.dbServiceCalls).toBe(0)
    expect(state.tokens).toEqual(["finance-jwt"])

    const publicCall = state.calls.find((c) => c.target === "public_campaigns")!
    expect(op(publicCall, "select")?.[0]).toBe(ADMIN_COMPLIANCE_PUBLIC_COLUMNS)

    const managedCall = state.calls.find((c) => c.target === "rpc:managed_campaigns")!
    expect(op(managedCall, "select")?.[0]).toBe(ADMIN_COMPLIANCE_MANAGED_COLUMNS)

    // Non-VND callout disclosed
    expect(html).toContain("1 chiến dịch không dùng đơn vị VND")

    // Export link carries active filters
    const exportLink = doc.querySelector('a[href^="/admin/compliance/export"]')!
    expect(exportLink.getAttribute("href")).toBe("/admin/compliance/export?risk=at_risk")

    // "Tất cả" pill clears ALL filters back to /admin/compliance
    const riskGroup = doc.querySelector('[aria-label="Lọc nhanh theo loại rủi ro"]')!
    const allPill = riskGroup.querySelector("a")!
    expect(allPill.textContent).toContain("Tất cả (2)")
    expect(allPill.getAttribute("href")).toBe("/admin/compliance")
    expect(allPill.getAttribute("aria-current")).toBeNull()

    // 1-click drill-downs present
    expect(doc.querySelector(`a[href="/admin/refunds/${CAMPAIGN_ID_1}"]`)).not.toBeNull()
    expect(doc.querySelector('a[href="/chien-dich/ho-tro-mien-trung/sao-ke?filter=unexplained"]')).not.toBeNull()
    expect(doc.querySelector('a[href="/chien-dich/ho-tro-mien-trung/bao-cao"]')).not.toBeNull()
    expect(doc.querySelector('a[href="/admin/payment-requests"]')).not.toBeNull()

    // Validated organizer handle linked, reserved handle NOT linked
    expect(doc.querySelector('a[href="/u/quy-minh-bach"]')?.textContent).toBe("Quỹ Minh Bạch")
    expect(doc.querySelector('a[href="/u/admin"]')).toBeNull()
    expect(html).toContain("Nhóm Dự Án")

    // Progressive disclosure: concise intro + InfoTip + named <details> filter drawer
    expect(doc.querySelector('#admin-compliance-rules-info[data-slot="infotip-popover"]')).not.toBeNull()
    const filterDetails = doc.querySelector('details[data-compliance-disclosure="filters"]')!
    expect(filterDetails).not.toBeNull()
    expect(filterDetails.hasAttribute("open")).toBe(false)
    expect(filterDetails.getAttribute("class")).toContain("group/filters")
    expect(filterDetails.querySelector("svg")?.getAttribute("class")).toContain("motion-reduce:transition-none")

    // Secondary filter drawer auto-expands when type/status/sort filter is active
    const filtered = await renderPage({ type: "give", sort: "unexplained" })
    const openFilterDetails = filtered.doc.querySelector('details[data-compliance-disclosure="filters"]')!
    expect(openFilterDetails.hasAttribute("open")).toBe(true)
    expect(openFilterDetails.querySelector("summary")?.textContent).toContain("2")
  })

  it("hides /admin/payment-requests drill-down for finance-only staff while showing it for admin/moderator staff", async () => {
    const baseHandler = state.handler
    state.handler = (call) => {
      if (call.target === "rpc:is_admin") {
        const roles = (op(call, "args")?.[0] as { p_roles?: readonly string[] } | undefined)?.p_roles ?? []
        const isFinanceCheck = roles.includes("finance")
        const isModCheck = roles.includes("moderator")
        if (isFinanceCheck) return { data: true }
        if (isModCheck) return { data: false }
      }
      return baseHandler(call)
    }

    const financeOnly = await renderPage()
    expect(financeOnly.doc.querySelector('a[href="/admin/payment-requests"]')).toBeNull()
    // Finance drill-downs remain intact for finance-only staff
    expect(financeOnly.doc.querySelector(`a[href="/admin/refunds/${CAMPAIGN_ID_1}"]`)).not.toBeNull()
    expect(financeOnly.doc.querySelector('a[href="/chien-dich/du-an-usdt/bao-cao"]')).not.toBeNull()

    const isAdminCalls = state.calls.filter((c) => c.target === "rpc:is_admin")
    expect(isAdminCalls.map((c) => op(c, "args")?.[0])).toEqual([
      { p_roles: FINANCE_ROLES },
      { p_roles: [...MODERATION_ROLES] },
    ])

    // Fail closed if the moderation role RPC returns an unexpected error
    state.handler = (call) => {
      if (call.target === "rpc:is_admin") {
        const roles = (op(call, "args")?.[0] as { p_roles?: readonly string[] } | undefined)?.p_roles ?? []
        if (roles.includes("moderator")) return { error: { code: "57014", message: "timeout" } }
        return { data: true }
      }
      return baseHandler(call)
    }
    await expect(renderPage()).rejects.toMatchObject({ code: "57014" })

    // Expired JWT during moderation role check redirects cleanly to login
    state.redirectTo = null
    state.handler = (call) => {
      if (call.target === "rpc:is_admin") {
        const roles = (op(call, "args")?.[0] as { p_roles?: readonly string[] } | undefined)?.p_roles ?? []
        if (roles.includes("moderator")) return { error: { code: "PGRST303", message: "JWT expired" } }
        return { data: true }
      }
      return baseHandler(call)
    }
    await expect(renderPage({ risk: "payments_stopped" })).rejects.toBe(REDIRECT)
    expect(state.redirectTo).toBe(
      `/auth/login?return_path=${encodeURIComponent("/admin/compliance?risk=payments_stopped")}`
    )
  })

  it("hides pagination nav on out-of-range page, displays exact totalPages, and renders valid multi-page nav", async () => {
    const rows = Array.from({ length: 55 }, (_, i) =>
      makePublicRow({ id: `00000000-0000-4000-8000-${String(i + 1).padStart(12, "0")}` })
    )
    const managed = rows.map((r, i) =>
      makeManagedRow({ id: r.id, slug: `slug-${i + 1}`, title: `Chiến dịch ${i + 1}` })
    )

    state.handler = (call) => {
      if (call.target === "rpc:is_admin") return { data: true }
      if (call.target === "public_campaigns") return { data: rows }
      if (call.target === "rpc:managed_campaigns") return { data: managed }
      return { data: [] }
    }

    // Page 1 shows pagination nav with exact totalPages = 2
    const page1 = await renderPage({ page: "1" })
    const nav1 = page1.doc.querySelector('nav[aria-label="Phân trang giám sát tuân thủ"]')
    expect(nav1).not.toBeNull()
    expect(nav1!.textContent).toContain("Trang 1 / 2")
    expect(nav1!.querySelector('a[href="/admin/compliance?page=2"]')).not.toBeNull()

    // Out-of-range page 99 hides <nav> and shows exact totalPages = 2 + back-to-last-page link
    const page99 = await renderPage({ risk: "unexplained_out", page: "99" })
    expect(page99.doc.querySelector('nav[aria-label="Phân trang giám sát tuân thủ"]')).toBeNull()
    expect(page99.html).toContain("Trang 99 không có chiến dịch nào.")
    expect(page99.html).toContain("Danh sách hiện có 2 trang (55 chiến dịch).")
    expect(page99.doc.querySelector('a[href="/admin/compliance?risk=unexplained_out&page=2"]')).not.toBeNull()
  })

  it("emits static route-scoped A4 @page print CSS, repeating thead, hidden action column, and print:hidden chrome across populated, paginated, and empty states (Give v97E, DOS/Give#1327)", async () => {
    const RAW_PALETTE_CLASS =
      /\b(?:bg|text|border|outline|ring)-(?:white|black|(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-\d{2,3})\b/

    // 1. Populated filtered view
    const { html, doc } = await renderPage({ risk: "at_risk", type: "give" })
    expect(state.dbServiceCalls).toBe(0)

    const root = doc.querySelector("[data-admin-compliance-root]")
    expect(root).not.toBeNull()
    const styleEl = root?.querySelector("style[data-admin-compliance-print-css]")
    expect(styleEl).not.toBeNull()
    const css = styleEl?.textContent ?? ""
    expect(css).toContain("@page { size: A4 portrait; margin: 14mm 12mm 16mm 12mm; }")
    expect(css).toContain("@media print {")
    expect(css).toContain("[data-admin-compliance-root]")
    expect(css).toContain("background: #ffffff !important;")
    expect(css).toContain("color: #111318 !important;")
    expect(css).toContain("-webkit-print-color-adjust: exact;")
    expect(css).toContain("print-color-adjust: exact;")
    expect(css).toContain(
      ".container-page:has([data-admin-compliance-root]) > div:not(:has([data-admin-compliance-root]))"
    )
    expect(css).toContain("[data-admin-compliance-root] table th:last-child,")
    expect(css).toContain("[data-admin-compliance-root] table td:last-child")
    expect(css).toContain('[data-admin-compliance-root] [data-slot="table-container"]')
    expect(css).toContain("overflow: visible !important;")
    expect(css).toContain("display: table-header-group;")
    expect(css).toContain("break-inside: auto !important;")
    expect(css).toContain("break-after: avoid;")
    expect(css).toContain("break-inside: avoid;")
    expect(css).toContain('[data-admin-compliance-root] section[aria-label="Tổng quan rủi ro tuân thủ"] dl > div')
    expect(css).not.toMatch(/ul\s*\{[^}]*break-inside:\s*avoid/)
    expect(css).not.toMatch(/table\s*\{[^}]*break-inside:\s*avoid/)

    // Export, filter section, filter drawer, and active filter chips carry print:hidden
    expect(doc.querySelector('a[href^="/admin/compliance/export"]')?.getAttribute("class")).toContain("print:hidden")
    expect(doc.querySelector('section[aria-label="Bộ lọc giám sát tuân thủ"]')?.getAttribute("class")).toContain(
      "print:hidden"
    )
    expect(doc.querySelector('details[data-compliance-disclosure="filters"]')?.getAttribute("class")).toContain(
      "print:hidden"
    )
    expect(doc.querySelector('[aria-label="Bộ lọc đang áp dụng"]')?.getAttribute("class")).toContain("print:hidden")

    // 2. Multi-page view marks pagination nav print:hidden and renders print-only range indicator
    const rows = Array.from({ length: 55 }, (_, i) =>
      makePublicRow({ id: `00000000-0000-4000-8000-${String(i + 1).padStart(12, "0")}` })
    )
    const managed = rows.map((r, i) =>
      makeManagedRow({ id: r.id, slug: `slug-${i + 1}`, title: `Chiến dịch ${i + 1}` })
    )
    state.handler = (call) => {
      if (call.target === "rpc:is_admin") return { data: true }
      if (call.target === "public_campaigns") return { data: rows }
      if (call.target === "rpc:managed_campaigns") return { data: managed }
      return { data: [] }
    }
    const paginated = await renderPage({ page: "1" })
    expect(
      paginated.doc.querySelector('nav[aria-label="Phân trang giám sát tuân thủ"]')?.getAttribute("class")
    ).toContain("print:hidden")
    const printRange = paginated.doc.querySelector("[data-admin-compliance-print-range]")
    expect(printRange?.getAttribute("class")).toContain("hidden")
    expect(printRange?.getAttribute("class")).toContain("print:block")
    expect(printRange?.textContent).toContain("Trang 1 / 2")

    // Risk-level badge in compliance table wraps inside a min-w-0 container (Give v98E, DOS/Give#1338)
    const riskBadge = doc.querySelector("tbody tr td:nth-child(2) span")
    expect(riskBadge?.className.split(/\s+/)).toEqual(
      expect.arrayContaining(["h-auto", "min-h-6", "py-0.5", "leading-snug", "max-w-full", "whitespace-normal"])
    )
    expect(riskBadge?.className.split(/\s+/)).not.toContain("whitespace-nowrap")
    expect(riskBadge?.parentElement?.className.split(/\s+/)).toContain("min-w-0")

    // 3. Empty state also wraps in [data-admin-compliance-root] and emits static A4 @page CSS
    state.handler = (call) => {
      if (call.target === "rpc:is_admin") return { data: true }
      return { data: [] }
    }
    const empty = await renderPage()
    expect(empty.doc.querySelector("[data-admin-compliance-root]")).not.toBeNull()
    expect(empty.doc.querySelector("style[data-admin-compliance-print-css]")?.textContent ?? "").toContain(
      "@page { size: A4 portrait; margin: 14mm 12mm 16mm 12mm; }"
    )

    for (const rendered of [html, paginated.html, empty.html]) {
      expect(rendered).not.toMatch(RAW_PALETTE_CLASS)
    }
    expect(state.dbServiceCalls).toBe(0)
  })

  it("mounts PrintComplianceButton beside Tải CSV and renders closed-enum zero-PII data-print-active-filters across filtered, unfiltered, and empty states (Give v132C, DOS/Give#1740)", async () => {
    const { COMPLIANCE_RISK_FILTER_LABELS, COMPLIANCE_SORT_LABELS, COMPLIANCE_STATUS_LABELS, COMPLIANCE_TYPE_LABELS } =
      await import("@/lib/admin-compliance")

    // 1. Filtered populated view (risk + type + status + sort)
    const filtered = await renderPage({
      risk: "at_risk",
      type: "give",
      status: "live",
      sort: "unexplained",
    })
    const printBtn = filtered.doc.querySelector("button[data-print-compliance-button]")
    expect(printBtn).not.toBeNull()
    expect(printBtn?.getAttribute("type")).toBe("button")
    expect(printBtn?.getAttribute("aria-label")).toBe("In / Lưu PDF bảng giám sát tuân thủ Nghị định 93")
    expect(printBtn?.className).toContain("min-h-11")
    expect(printBtn?.className).toContain("print:hidden")
    expect(printBtn?.textContent).toBe("In / Lưu PDF")
    expect(printBtn?.nextElementSibling?.getAttribute("href")?.startsWith("/admin/compliance/export")).toBe(true)

    const filteredSummary = filtered.doc.querySelector("p[data-print-active-filters]")
    expect(filteredSummary).not.toBeNull()
    expect(filteredSummary?.className.split(/\s+/)).toEqual(
      expect.arrayContaining(["hidden", "text-sm", "break-words", "text-muted", "tabular-nums", "print:block"])
    )
    expect(filteredSummary?.closest(".print\\:hidden")).toBeNull()
    expect(filteredSummary?.textContent).toBe(
      `Đang lọc (3): Rủi ro: ${COMPLIANCE_RISK_FILTER_LABELS.at_risk} · Loại: ${COMPLIANCE_TYPE_LABELS.give} · Trạng thái: ${COMPLIANCE_STATUS_LABELS.live} · Sắp xếp: ${COMPLIANCE_SORT_LABELS.unexplained}`
    )
    const filteredCss = filtered.doc.querySelector("style[data-admin-compliance-print-css]")?.textContent ?? ""
    expect(filteredCss).not.toContain("data-print-active-filters")
    expect(filtered.html).not.toContain("\u2014")

    // 2. Sort-only view prints non-default sort order without fabricating a filter count
    const sortOnly = await renderPage({ sort: "unexplained" })
    expect(sortOnly.doc.querySelector("p[data-print-active-filters]")?.textContent).toBe(
      `Sắp xếp: ${COMPLIANCE_SORT_LABELS.unexplained}`
    )

    // 3. Unfiltered view mounts PrintComplianceButton and omits data-print-active-filters
    const unfiltered = await renderPage()
    expect(unfiltered.doc.querySelector("button[data-print-compliance-button]")).not.toBeNull()
    expect(unfiltered.doc.querySelector("p[data-print-active-filters]")).toBeNull()

    // 4. Forged/PII query params fall back to defaults and never leak into print summary
    const forged = await renderPage({
      risk: "0912345678",
      type: "nguyen.van.a@example.com",
      status: "inject",
      sort: "bogus",
      q: "0987654321 secret@example.com",
    })
    expect(forged.doc.querySelector("button[data-print-compliance-button]")).not.toBeNull()
    expect(forged.doc.querySelector("p[data-print-active-filters]")).toBeNull()
    expect(forged.html).not.toContain("0912345678")
    expect(forged.html).not.toContain("nguyen.van.a@example.com")
    expect(forged.html).not.toContain("0987654321")
    expect(forged.html).not.toContain("secret@example.com")

    // 5. Filtered empty result still shows closed-enum print summary and PrintComplianceButton
    const filteredEmpty = await renderPage({ risk: "clean" })
    expect(filteredEmpty.doc.querySelector("button[data-print-compliance-button]")).not.toBeNull()
    expect(filteredEmpty.doc.querySelector("p[data-print-active-filters]")?.textContent).toBe(
      `Đang lọc (1): Rủi ro: ${COMPLIANCE_RISK_FILTER_LABELS.clean}`
    )

    // 6. Completely empty state mounts PrintComplianceButton and omits data-print-active-filters
    state.handler = (call) => {
      if (call.target === "rpc:is_admin") return { data: true }
      return { data: [] }
    }
    const empty = await renderPage()
    expect(empty.doc.querySelector("button[data-print-compliance-button]")).not.toBeNull()
    expect(empty.doc.querySelector("p[data-print-active-filters]")).toBeNull()
    expect(state.dbServiceCalls).toBe(0)
  })
})
