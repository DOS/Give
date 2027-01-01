// @vitest-environment happy-dom
/**
 * Covers `/admin/refunds` RSC (`AdminRefundsPage`, DOS/Give#203 & DOS/Give#465):
 * - Preserves `robots: { index: false }` metadata
 * - Preserves `requireSession("/admin/refunds")` + `FINANCE_ROLES` -> `notFound()` gate BEFORE DB reads
 * - Expired JWT (`PGRST301`/`PGRST303`) cleanly redirects to `/auth/login?return_path=...`
 * - DB errors fail closed (propagate to `error.tsx`)
 * - Never calls `dbService()` (strictly caller `dbAs(session.accessToken)`)
 * - Renders KPI summary cards, truncation callout, filter/search/sort controls,
 *   SLA aging badges, drill-down links to `/admin/refunds/[id]`, filtered CSV
 *   export link, and clear-filters empty state
 */
import { Window } from "happy-dom"
import { renderToStaticMarkup } from "react-dom/server"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { FINANCE_ROLES } from "@/lib/receiving-accounts"
import { UNEXPLAINED_SCAN_LIMIT } from "@/lib/staff-refunds"
import { fakeDb, op, type Call, type Handler } from "@/test/fake-db"

const FINANCE_USER = "11111111-1111-4111-8111-111111111111"
const CAMP_OVERDUE = "aaaaaaaa-0000-4000-8000-000000000001"
const CAMP_WARNING = "aaaaaaaa-0000-4000-8000-000000000002"
const CAMP_FRESH = "aaaaaaaa-0000-4000-8000-000000000003"

const state = vi.hoisted(() => ({
  handler: (() => undefined) as Handler,
  calls: [] as Call[],
  session: null as { user: { id: string; email: string | null; name: string | null }; accessToken: string } | null,
  dbServiceCalls: 0,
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

vi.mock("next/navigation", () => ({
  notFound: notFoundMock,
  redirect: redirectMock,
  usePathname: () => "/admin/refunds",
}))
vi.mock("@/lib/auth/session", () => ({
  requireSession: requireSessionMock,
  getSession: vi.fn(async () => state.session),
}))
vi.mock("@/lib/supabase", () => ({
  dbAs: dbAsMock,
  dbService: () => {
    state.dbServiceCalls += 1
    throw new Error("dbService must never be called in /admin/refunds")
  },
}))

const { default: AdminRefundsPage, metadata } = await import("./page")

function parseDoc(html: string) {
  const win = new Window()
  win.document.body.innerHTML = html
  return win.document
}

function defaultHandler(): Handler {
  return (call) => {
    if (call.target === "rpc:is_admin") return { data: true }
    if (call.target === "bank_transactions") {
      return {
        data: [
          { campaign_id: CAMP_OVERDUE, amount: "600000", booked_at: "2026-12-01T08:00:00.000Z", returned: [] },
          { campaign_id: CAMP_OVERDUE, amount: "400000", booked_at: "2026-12-02T08:00:00.000Z", returned: [] },
          { campaign_id: CAMP_WARNING, amount: "500000", booked_at: "2026-12-06T08:00:00.000Z", returned: [] },
          { campaign_id: CAMP_FRESH, amount: "250000", booked_at: "2026-12-09T08:00:00.000Z", returned: [] },
        ],
      }
    }
    if (call.target === "rpc:managed_campaigns") {
      return {
        data: [
          { id: CAMP_OVERDUE, title: "Quỹ Cứu Trợ Miền Trung", status: "live" },
          { id: CAMP_WARNING, title: "Học bổng Vùng Cao", status: "closed" },
          { id: CAMP_FRESH, title: "Thư Viện Cho Em", status: "succeeded" },
        ],
      }
    }
    return { data: [] }
  }
}

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(new Date("2026-12-10T12:00:00.000Z"))
  notFoundMock.mockClear()
  redirectMock.mockClear()
  requireSessionMock.mockClear()
  dbAsMock.mockClear()
  state.calls.length = 0
  state.dbServiceCalls = 0
  state.session = {
    user: { id: FINANCE_USER, email: "tai.chinh@give.vn", name: "Tài chính" },
    accessToken: "finance-access-token",
  }
  state.handler = defaultHandler()
})

afterEach(() => {
  vi.useRealTimers()
})

describe("AdminRefundsPage: metadata, RBAC & fail-closed security", () => {
  it("sets robots noindex metadata", () => {
    expect(metadata.robots).toEqual({ index: false, follow: false })
  })

  it("404s non-finance/non-admin users BEFORE querying bank_transactions", async () => {
    state.handler = (call) => (call.target === "rpc:is_admin" ? { data: false } : { data: [] })

    await expect(AdminRefundsPage()).rejects.toThrow("NEXT_NOT_FOUND")
    expect(requireSessionMock).toHaveBeenCalledWith("/admin/refunds")
    expect(dbAsMock).toHaveBeenCalledWith("finance-access-token")
    expect(state.calls.map((c) => c.target)).toEqual(["rpc:is_admin"])
    expect(op(state.calls[0], "args")?.[0]).toEqual({ p_roles: FINANCE_ROLES })
    expect(state.dbServiceCalls).toBe(0)
  })

  it("redirects to /auth/login?return_path=... on expired JWT (PGRST301/PGRST303)", async () => {
    state.handler = (call) =>
      call.target === "rpc:is_admin" ? { error: { code: "PGRST301", message: "JWT expired" } } : { data: [] }

    await expect(
      AdminRefundsPage({ searchParams: Promise.resolve({ aging: "overdue_7d", sort: "amount_desc" }) })
    ).rejects.toThrow(
      "NEXT_REDIRECT:/auth/login?return_path=%2Fadmin%2Frefunds%3Faging%3Doverdue_7d%26sort%3Damount_desc"
    )

    state.handler = (call) => {
      if (call.target === "rpc:is_admin") return { data: true }
      if (call.target === "bank_transactions") return { error: { code: "PGRST303", message: "JWT expired" } }
      return { data: [] }
    }
    await expect(AdminRefundsPage()).rejects.toThrow("NEXT_REDIRECT:/auth/login?return_path=%2Fadmin%2Frefunds")
  })

  it("fails closed (throws to error.tsx) on database errors", async () => {
    state.handler = (call) => {
      if (call.target === "rpc:is_admin") return { data: true }
      if (call.target === "bank_transactions") return { error: { code: "57014", message: "statement timeout" } }
      return { data: [] }
    }
    await expect(AdminRefundsPage()).rejects.toMatchObject({ code: "57014" })
  })
})

describe("AdminRefundsPage: Command Center 2.0 UI, filters, badges & export link", () => {
  it("renders KPI summary cards, SLA aging badges, drill-down links, and unfiltered CSV export link", async () => {
    const html = renderToStaticMarkup(await AdminRefundsPage())
    const doc = parseDoc(html)

    expect(state.dbServiceCalls).toBe(0)
    // KPI metrics: 1.750.000 ₫ total exposure, 4 unexplained transfers, 3 affected campaigns, 1 overdue, 9 days oldest
    expect(html).toContain("1.750.000")
    expect(html).toContain("4 khoản đang chờ giải trình")
    expect(html).toContain("1 chiến dịch")
    expect(html).toContain("9 ngày")

    // SLA aging badges
    expect(html).toContain("Quá hạn &gt;= 7 ngày")
    expect(html).toContain("Chờ 3–6 ngày")
    expect(html).toContain("Mới &lt; 3 ngày")

    // Drill-down links to /admin/refunds/[id]
    expect(doc.querySelector(`a[href="/admin/refunds/${CAMP_OVERDUE}"]`)).not.toBeNull()
    expect(doc.querySelector(`a[href="/admin/refunds/${CAMP_WARNING}"]`)).not.toBeNull()
    expect(doc.querySelector(`a[href="/admin/refunds/${CAMP_FRESH}"]`)).not.toBeNull()

    // CSV export button with date-stamped filename
    const exportLink = doc.querySelector('a[href="/admin/refunds/export"]')
    expect(exportLink).not.toBeNull()
    expect(exportLink?.getAttribute("download")).toBe("give-admin-refunds-2026-12-10.csv")

    // Give v79C: InfoTip policy disclosure in RefundsIntro
    const infoTrigger = doc.querySelector('button[popovertarget="admin-refunds-rules-info"]')
    expect(infoTrigger?.getAttribute("aria-label")).toBe("Quy định ghi khoản hoàn tiền và nguyên tắc bốn mắt")
    expect(doc.querySelector("#admin-refunds-rules-info")?.textContent).toContain(
      "Bạn không ghi được khoản hoàn cho lượt ủng hộ của chính mình."
    )
  })

  it("filters campaigns via searchParams and preserves active filters on the CSV export link", async () => {
    const html = renderToStaticMarkup(
      await AdminRefundsPage({
        searchParams: Promise.resolve({ aging: "overdue_7d", status: "live", q: "Miền Trung", sort: "amount_desc" }),
      })
    )
    const doc = parseDoc(html)

    expect(doc.querySelector(`a[href="/admin/refunds/${CAMP_OVERDUE}"]`)).not.toBeNull()
    expect(doc.querySelector(`a[href="/admin/refunds/${CAMP_WARNING}"]`)).toBeNull()
    expect(doc.querySelector(`a[href="/admin/refunds/${CAMP_FRESH}"]`)).toBeNull()

    const exportLink = doc.querySelector('a[href^="/admin/refunds/export?"]')
    expect(exportLink).not.toBeNull()
    expect(exportLink?.getAttribute("href")).toBe(
      "/admin/refunds/export?aging=overdue_7d&status=live&q=Mi%E1%BB%81n+Trung&sort=amount_desc"
    )
    expect(exportLink?.textContent).toContain("Tải CSV theo bộ lọc")
  })

  it("shows clear-filters empty state when active filters match zero campaigns", async () => {
    const html = renderToStaticMarkup(
      await AdminRefundsPage({
        searchParams: Promise.resolve({ status: "failed" }),
      })
    )
    const doc = parseDoc(html)

    expect(html).toContain("Không có chiến dịch nào khớp bộ lọc.")
    const clearLinks = [...doc.querySelectorAll('a[href="/admin/refunds"]')].filter((a) =>
      a.textContent?.includes("Xóa bộ lọc")
    )
    expect(clearLinks.length).toBeGreaterThan(0)
  })

  it("shows default empty state when no campaigns have unexplained outgoing transfers", async () => {
    state.handler = (call) => (call.target === "rpc:is_admin" ? { data: true } : { data: [] })
    const html = renderToStaticMarkup(await AdminRefundsPage())
    expect(html).toContain("Không có khoản tiền ra nào chờ giải trình.")
  })

  it("renders truncation callout when scan hits UNEXPLAINED_SCAN_LIMIT", async () => {
    const limitRows = Array.from({ length: UNEXPLAINED_SCAN_LIMIT }, (_, i) => ({
      campaign_id: CAMP_OVERDUE,
      amount: "1000",
      booked_at: `2026-12-01T00:00:${String(i % 60).padStart(2, "0")}.000Z`,
      returned: [],
    }))
    state.handler = (call) => {
      if (call.target === "rpc:is_admin") return { data: true }
      if (call.target === "bank_transactions") return { data: limitRows }
      if (call.target === "rpc:managed_campaigns") {
        return { data: [{ id: CAMP_OVERDUE, title: "Quỹ Lớn", status: "live" }] }
      }
      return { data: [] }
    }

    const html = renderToStaticMarkup(await AdminRefundsPage())
    expect(html).toContain("Danh sách đã chạm giới hạn quét 1.000 khoản tiền ra chờ lâu nhất")
  })

  it("emits static route-scoped A4 @page print CSS, hides filters/export/drill-down chrome, and wraps SLA aging badges (Give v98E, DOS/Give#1338)", async () => {
    const RAW_PALETTE_CLASS =
      /\b(?:bg|text|border|outline|ring)-(?:white|black|(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-\d{2,3})\b/

    const html = renderToStaticMarkup(await AdminRefundsPage())
    const doc = parseDoc(html)
    expect(state.dbServiceCalls).toBe(0)

    const root = doc.querySelector("[data-admin-refunds-root]")
    expect(root).not.toBeNull()
    const styleEl = root?.querySelector("style[data-admin-refunds-print-css]")
    expect(styleEl).not.toBeNull()
    const css = styleEl?.textContent ?? ""
    expect(css).toContain("@page { size: A4 portrait; margin: 14mm 12mm 16mm 12mm; }")
    expect(css).toContain("@media print {")
    expect(css).toContain("[data-admin-refunds-root]")
    expect(css).toContain("background: #ffffff !important;")
    expect(css).toContain("color: #111318 !important;")
    expect(css).toContain("-webkit-print-color-adjust: exact;")
    expect(css).toContain("print-color-adjust: exact;")
    expect(css).toContain(".container-page:has([data-admin-refunds-root]) > div:not(:has([data-admin-refunds-root]))")
    expect(css).toContain('[data-admin-refunds-root] [data-slot="table-container"]')
    expect(css).toContain("overflow: visible !important;")
    expect(css).toContain("display: table-header-group;")
    expect(css).toContain("display: table-footer-group;")
    expect(css).toContain("break-inside: auto !important;")
    expect(css).toContain("break-after: avoid;")
    expect(css).toContain("break-inside: avoid;")
    expect(css).not.toMatch(/ul\s*\{[^}]*break-inside:\s*avoid/)
    expect(css).not.toMatch(/table\s*\{[^}]*break-inside:\s*avoid/)

    // Interactive export link, filter section, and drill-down action container carry print:hidden
    expect(doc.querySelector('a[href="/admin/refunds/export"]')?.getAttribute("class")).toContain("print:hidden")
    expect(
      doc.querySelector('section[aria-label="Bộ lọc chiến dịch chờ giải trình hoàn tiền"]')?.getAttribute("class")
    ).toContain("print:hidden")
    expect(
      doc.querySelector(`a[href="/admin/refunds/${CAMP_OVERDUE}"]`)?.parentElement?.getAttribute("class")
    ).toContain("print:hidden")

    // SLA aging badges wrap inside min-w-0 headings
    const overdueBadge = Array.from(doc.querySelectorAll("h3 span")).find(
      (el) => el.textContent?.trim() === "Quá hạn >= 7 ngày"
    )
    expect(overdueBadge).toBeDefined()
    expect(overdueBadge!.className.split(/\s+/)).toEqual(
      expect.arrayContaining(["h-auto", "min-h-6", "py-0.5", "leading-snug", "max-w-full", "whitespace-normal"])
    )
    expect(overdueBadge!.className.split(/\s+/)).not.toContain("whitespace-nowrap")
    expect(overdueBadge!.parentElement?.className.split(/\s+/)).toContain("min-w-0")

    // Filtered empty state still emits static A4 print CSS and print:hidden clear-filters link
    const emptyHtml = renderToStaticMarkup(
      await AdminRefundsPage({ searchParams: Promise.resolve({ status: "failed" }) })
    )
    const emptyDoc = parseDoc(emptyHtml)
    expect(emptyDoc.querySelector("style[data-admin-refunds-print-css]")?.textContent ?? "").toContain(
      "@page { size: A4 portrait; margin: 14mm 12mm 16mm 12mm; }"
    )
    expect(
      emptyDoc.querySelector('section[aria-labelledby="campaigns"] a[href="/admin/refunds"]')?.getAttribute("class")
    ).toContain("print:hidden")

    for (const rendered of [html, emptyHtml]) {
      expect(rendered).not.toMatch(RAW_PALETTE_CLASS)
    }
  })

  it("mounts PrintRefundsAdminButton beside Tải CSV and renders PII-masked data-print-active-filters across filtered, unfiltered, and empty states (Give v133D, DOS/Give#1752)", async () => {
    const { ADMIN_REFUNDS_AGING_LABELS, ADMIN_REFUNDS_SORT_LABELS, ADMIN_REFUNDS_STATUS_LABELS } =
      await import("@/lib/admin-refunds-workbench")

    // 1. Filtered populated view (aging + status + q + sort)
    const filteredHtml = renderToStaticMarkup(
      await AdminRefundsPage({
        searchParams: Promise.resolve({
          aging: "overdue_7d",
          status: "live",
          q: "Miền Trung",
          sort: "amount_desc",
        }),
      })
    )
    const filteredDoc = parseDoc(filteredHtml)

    const printBtn = filteredDoc.querySelector("button[data-print-refunds-admin-button]")
    expect(printBtn).not.toBeNull()
    expect(printBtn?.getAttribute("type")).toBe("button")
    expect(printBtn?.getAttribute("aria-label")).toBe("In / Lưu PDF danh sách hoàn tiền")
    expect(printBtn?.className).toContain("min-h-11")
    expect(printBtn?.className).toContain("print:hidden")
    expect(printBtn?.textContent).toBe("In / Lưu PDF")
    expect(printBtn?.nextElementSibling?.getAttribute("href")?.startsWith("/admin/refunds/export")).toBe(true)
    expect(printBtn?.nextElementSibling?.getAttribute("class")).toContain("min-h-11")

    const filteredSummary = filteredDoc.querySelector("p[data-print-active-filters]")
    expect(filteredSummary).not.toBeNull()
    expect(filteredSummary?.className.split(/\s+/)).toEqual(
      expect.arrayContaining(["hidden", "text-sm", "break-words", "text-muted", "tabular-nums", "print:block"])
    )
    expect(filteredSummary?.closest(".print\\:hidden")).toBeNull()
    expect(filteredSummary?.closest('section[aria-label="Bộ lọc chiến dịch chờ giải trình hoàn tiền"]')).toBeNull()
    expect(filteredSummary?.textContent).toBe(
      `Đang lọc (3): Mức chờ: ${ADMIN_REFUNDS_AGING_LABELS.overdue_7d} · Trạng thái: ${ADMIN_REFUNDS_STATUS_LABELS.live} · Từ khóa: “Miền Trung” · Sắp xếp: ${ADMIN_REFUNDS_SORT_LABELS.amount_desc}`
    )
    const filteredCss = filteredDoc.querySelector("style[data-admin-refunds-print-css]")?.textContent ?? ""
    expect(filteredCss).not.toContain("data-print-active-filters")
    expect(filteredHtml).not.toContain("\u2014")

    // 2. PII in query string is masked inside data-print-active-filters
    const piiHtml = renderToStaticMarkup(
      await AdminRefundsPage({
        searchParams: Promise.resolve({
          q: "0912345678 nguyen.van.a@example.com 079095001234 STK 1234567890",
        }),
      })
    )
    const piiDoc = parseDoc(piiHtml)
    const piiSummaryText = piiDoc.querySelector("p[data-print-active-filters]")?.textContent ?? ""
    expect(piiSummaryText).toContain("Đang lọc (1): Từ khóa:")
    expect(piiSummaryText).not.toContain("0912345678")
    expect(piiSummaryText).not.toContain("nguyen.van.a@example.com")
    expect(piiSummaryText).not.toContain("079095001234")
    expect(piiSummaryText).not.toContain("1234567890")
    expect(piiSummaryText).toContain("09****678")
    expect(piiSummaryText).toContain("[email đã ẩn]")
    expect(piiSummaryText).toContain("0790****1234")
    expect(piiSummaryText).toContain("****7890")

    // 2b. Overlapping CCCD + phone query string masks both tokens cleanly in summary
    const overlapPiiHtml = renderToStaticMarkup(
      await AdminRefundsPage({
        searchParams: Promise.resolve({
          q: "CCCD 001 203 0456 09 12 345 678",
        }),
      })
    )
    const overlapPiiSummary = parseDoc(overlapPiiHtml).querySelector("p[data-print-active-filters]")?.textContent ?? ""
    expect(overlapPiiSummary).toContain("CCCD 0012****5609 09****678")
    expect(overlapPiiSummary).not.toContain("001 203 0456")
    expect(overlapPiiSummary).not.toContain("09 12 345 678")

    // 3. Sort-only view prints non-default sort order without fabricating a filter count
    const sortOnlyDoc = parseDoc(
      renderToStaticMarkup(
        await AdminRefundsPage({
          searchParams: Promise.resolve({ sort: "count_desc" }),
        })
      )
    )
    expect(sortOnlyDoc.querySelector("p[data-print-active-filters]")?.textContent).toBe(
      `Sắp xếp: ${ADMIN_REFUNDS_SORT_LABELS.count_desc}`
    )

    // 4. Unfiltered view mounts PrintRefundsAdminButton and omits data-print-active-filters
    const unfilteredDoc = parseDoc(renderToStaticMarkup(await AdminRefundsPage()))
    expect(unfilteredDoc.querySelector("button[data-print-refunds-admin-button]")).not.toBeNull()
    expect(unfilteredDoc.querySelector("p[data-print-active-filters]")).toBeNull()

    // 5. Whitespace-only q / invalid enum query params fall back cleanly and omit summary
    const invalidDoc = parseDoc(
      renderToStaticMarkup(
        await AdminRefundsPage({
          searchParams: Promise.resolve({
            aging: "bogus",
            status: "inject",
            sort: "bogus",
            q: "   \t\n  ",
          }),
        })
      )
    )
    expect(invalidDoc.querySelector("button[data-print-refunds-admin-button]")).not.toBeNull()
    expect(invalidDoc.querySelector("p[data-print-active-filters]")).toBeNull()

    // 6. Filtered empty result still shows print summary and PrintRefundsAdminButton
    const filteredEmptyDoc = parseDoc(
      renderToStaticMarkup(
        await AdminRefundsPage({
          searchParams: Promise.resolve({ status: "failed" }),
        })
      )
    )
    expect(filteredEmptyDoc.querySelector("button[data-print-refunds-admin-button]")).not.toBeNull()
    expect(filteredEmptyDoc.querySelector("p[data-print-active-filters]")?.textContent).toBe(
      `Đang lọc (1): Trạng thái: ${ADMIN_REFUNDS_STATUS_LABELS.failed}`
    )

    // 7. Completely empty state mounts PrintRefundsAdminButton and omits data-print-active-filters
    state.handler = (call) => (call.target === "rpc:is_admin" ? { data: true } : { data: [] })
    const emptyDoc = parseDoc(renderToStaticMarkup(await AdminRefundsPage()))
    expect(emptyDoc.querySelector("button[data-print-refunds-admin-button]")).not.toBeNull()
    expect(emptyDoc.querySelector("p[data-print-active-filters]")).toBeNull()
    expect(state.dbServiceCalls).toBe(0)
  })
})
