// @vitest-environment happy-dom
/**
 * Covers `/admin/reports/wishes` moderator queue (`AdminWishReportsPage`,
 * DOS/Give#320): noindex metadata, moderator/admin gate, status filtering,
 * anonymous masking, XSS-safe plain-text rendering, and hide/restore/dismiss controls.
 */
import { Window } from "happy-dom"
import { renderToStaticMarkup } from "react-dom/server"
import { beforeEach, describe, expect, it, vi } from "vitest"

import type { ReportedWishRow } from "@/lib/donor-wishes"
import { MODERATION_ROLES } from "@/lib/evidence-moderation"
import { fakeDb, op, type Call, type Handler } from "@/test/fake-db"

const STAFF_USER = "11111111-1111-4111-8111-111111111111"
const CAMPAIGN_ID = "22222222-2222-4222-8222-222222222222"
const CONTRIB_VISIBLE = "33333333-3333-4333-8333-333333333333"
const CONTRIB_HIDDEN = "44444444-4444-4444-8444-444444444444"
const REPORT_OPEN = "55555555-5555-4555-8555-555555555555"
const REPORT_RESOLVED = "66666666-6666-4666-8666-666666666666"

const state = vi.hoisted(() => ({
  handler: (() => undefined) as Handler,
  calls: [] as Call[],
  session: null as { user: { id: string; email: string | null; name: string | null }; accessToken: string } | null,
}))

const notFoundMock = vi.hoisted(() =>
  vi.fn((): never => {
    throw new Error("NEXT_NOT_FOUND")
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
  usePathname: () => "/admin/reports/wishes",
}))
vi.mock("@/lib/auth/session", () => ({
  requireSession: requireSessionMock,
  getSession: vi.fn(async () => state.session),
}))
vi.mock("@/lib/supabase", () => ({ dbAs: dbAsMock }))
vi.mock("./actions", () => ({
  moderateReportedWish: vi.fn(async () => null),
}))

const { default: AdminWishReportsPage, metadata } = await import("./page")

function reportFixture(reportId: string, overrides: Partial<ReportedWishRow> = {}): ReportedWishRow {
  return {
    report_id: reportId,
    contribution_id: CONTRIB_VISIBLE,
    campaign_id: CAMPAIGN_ID,
    campaign_slug: "xay-truong-ban-may",
    campaign_title: "Xây trường Bản Mây",
    donor_display_name: "Nguyễn An",
    is_anonymous: false,
    amount: 500_000,
    message: "Lời chúc chứa mã độc <script>alert(1)</script>",
    message_hidden_at: null,
    message_hidden_role: null,
    message_hide_reason: null,
    reason: "Quảng cáo rác",
    status: "open",
    resolved_by_name: null,
    resolved_at: null,
    created_at: "2026-11-22T08:00:00.000Z",
    total_count: 1,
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
  requireSessionMock.mockClear()
  dbAsMock.mockClear()
  state.calls.length = 0
  state.session = {
    user: { id: STAFF_USER, email: "mod@dos.me", name: "Kiểm duyệt viên" },
    accessToken: "mod-jwt",
  }
})

describe("AdminWishReportsPage (DOS/Give#320)", () => {
  it("sets noindex metadata, requires session, and 404s non-moderator staff", async () => {
    expect(metadata).toEqual({ title: "Báo cáo lời chúc", robots: { index: false } })

    state.handler = (call) => (call.target === "rpc:is_admin" ? { data: false } : undefined)
    await expect(AdminWishReportsPage()).rejects.toThrow("NEXT_NOT_FOUND")
    expect(requireSessionMock).toHaveBeenCalledWith("/admin/reports/wishes")
    expect(dbAsMock).toHaveBeenCalledWith("mod-jwt")
    expect(op(state.calls[0], "args")?.[0]).toEqual({ p_roles: MODERATION_ROLES })
  })

  it("renders open wish reports with plain-text escaping, anonymous masking, and clear moderation buttons", async () => {
    state.handler = (call) => {
      if (call.target === "rpc:is_admin") return { data: true }
      if (call.target === "rpc:list_reported_contribution_messages") {
        return {
          data: [
            reportFixture(REPORT_OPEN),
            reportFixture(REPORT_RESOLVED, {
              contribution_id: CONTRIB_HIDDEN,
              donor_display_name: "Tên Bị Che",
              is_anonymous: true,
              message_hidden_at: "2026-11-22T08:30:00.000Z",
              message_hidden_role: "owner",
              message_hide_reason: "Chủ chiến dịch tạm ẩn",
              total_count: 2,
            }),
          ],
        }
      }
      return undefined
    }

    const html = renderToStaticMarkup(await AdminWishReportsPage({ searchParams: Promise.resolve({ status: "open" }) }))
    const doc = parseDoc(html)

    expect(doc.querySelector("h1")?.textContent).toBe("Báo cáo lời chúc")
    // Zero XSS script tags rendered inside the wish reports list; literal text escaped
    expect(doc.querySelector('section[aria-labelledby="wish-reports"]')?.querySelectorAll("script")).toHaveLength(0)
    expect(html).not.toContain("<script>alert(1)</script>")
    expect(doc.body.textContent).toContain("<script>alert(1)</script>")
    // Anonymous donor name is masked even if raw display_name were present
    expect(doc.body.textContent).toContain("Người ủng hộ ẩn danh")
    expect(doc.body.textContent).not.toContain("Tên Bị Che")
    // Navigation tabs include campaigns, comments, and wishes
    expect(html).toContain("/admin/reports/comments")
    expect(html).toContain("/admin/reports/wishes")
    // Open actions include hide, dismiss_reports, and restore warning for already-hidden wish
    expect(doc.body.textContent).toContain("Ẩn lời chúc & chốt báo cáo")
    expect(doc.body.textContent).toContain("Xác nhận ẩn & chốt báo cáo")
    expect(doc.body.textContent).toContain(
      "Bấm “Xác nhận ẩn & chốt báo cáo” để nâng thành quyết định kiểm duyệt và đóng báo cáo"
    )
    expect(doc.body.textContent).toContain("Bác bỏ báo cáo")
    expect(doc.body.textContent).toContain("Khôi phục lời chúc (giữ báo cáo mở)")
    expect(doc.body.textContent).not.toContain("trên tổng số")
  })

  it("shows clear Vietnamese truncation note when totalCount exceeds returned reports (DOS/Give#331)", async () => {
    state.handler = (call) => {
      if (call.target === "rpc:is_admin") return { data: true }
      if (call.target === "rpc:list_reported_contribution_messages") {
        return {
          data: [reportFixture(REPORT_OPEN, { total_count: 75 }), reportFixture(REPORT_RESOLVED, { total_count: 75 })],
        }
      }
      return undefined
    }

    const openHtml = renderToStaticMarkup(
      await AdminWishReportsPage({ searchParams: Promise.resolve({ status: "open" }) })
    )
    expect(openHtml).toContain("Đang hiển thị 2 báo cáo sớm nhất trên tổng số 75 báo cáo.")

    state.handler = (call) => {
      if (call.target === "rpc:is_admin") return { data: true }
      if (call.target === "rpc:list_reported_contribution_messages") {
        return {
          data: [reportFixture(REPORT_RESOLVED, { status: "resolved", total_count: 60 })],
        }
      }
      return undefined
    }

    const resolvedHtml = renderToStaticMarkup(
      await AdminWishReportsPage({ searchParams: Promise.resolve({ status: "resolved" }) })
    )
    expect(resolvedHtml).toContain("Đang hiển thị 1 báo cáo mới nhất trên tổng số 60 báo cáo.")
  })

  it("renders empty state cleanly and passes resolved filter to RPC", async () => {
    state.handler = (call) => {
      if (call.target === "rpc:is_admin") return { data: true }
      if (call.target === "rpc:list_reported_contribution_messages") return { data: [] }
      return undefined
    }

    const html = renderToStaticMarkup(
      await AdminWishReportsPage({ searchParams: Promise.resolve({ status: "resolved" }) })
    )
    expect(op(state.calls[1], "args")?.[0]).toEqual({ p_status: "resolved", p_limit: 50 })
    expect(html).toContain("Không có báo cáo lời chúc nào khớp bộ lọc.")
  })

  it("condenses intro into InfoTip and collapses destructive hide/toggle wish actions into named disclosures (DOS/Give#1129)", async () => {
    state.handler = (call) => {
      if (call.target === "rpc:is_admin") return { data: true }
      if (call.target === "rpc:list_reported_contribution_messages") {
        return {
          data: [
            reportFixture(REPORT_OPEN, { total_count: 2 }),
            reportFixture(REPORT_RESOLVED, {
              contribution_id: CONTRIB_HIDDEN,
              status: "resolved",
              message_hidden_at: "2026-11-22T08:30:00.000Z",
              message_hidden_role: "moderator",
              resolved_by_name: "Mod A",
              resolved_at: "2026-11-22T09:00:00.000Z",
              total_count: 2,
            }),
          ],
        }
      }
      return undefined
    }

    const doc = parseDoc(
      renderToStaticMarkup(await AdminWishReportsPage({ searchParams: Promise.resolve({ status: "open" }) }))
    )

    const infoTrigger = doc.querySelector('button[popovertarget="admin-wish-reports-rules-info"]')
    expect(infoTrigger?.getAttribute("aria-label")).toBe("Quy định kiểm duyệt lời chúc và sao kê")
    expect(doc.querySelector("#admin-wish-reports-rules-info")?.textContent).toContain(
      "số tiền ủng hộ trên sao kê không thay đổi"
    )

    const cards = [...doc.querySelectorAll('section[aria-labelledby="wish-reports"] > ul > li')]
    expect(cards).toHaveLength(2)

    // Open wish report: dismiss_reports outside <details>; destructive hide inside collapsed group/hide-wish.
    const openCard = cards[0]!
    expect(openCard.querySelector('button[name="action"][value="dismiss_reports"]')?.closest("details")).toBeNull()
    const hideDetails = openCard.querySelector('details[data-wish-report-action="hide"]')!
    expect(hideDetails).not.toBeNull()
    expect(hideDetails.hasAttribute("open")).toBe(false)
    expect(hideDetails.className).toContain("group/hide-wish")
    expect(hideDetails.querySelector("summary svg")?.getAttribute("class")).toContain("motion-reduce:transition-none")
    expect(hideDetails.querySelector('button[name="action"][value="hide"]')).not.toBeNull()

    // Resolved hidden wish: restore inside collapsed group/toggle-wish with hidden action input.
    const resolvedCard = cards[1]!
    const toggleDetails = resolvedCard.querySelector('details[data-wish-report-action="restore"]')!
    expect(toggleDetails).not.toBeNull()
    expect(toggleDetails.hasAttribute("open")).toBe(false)
    expect(toggleDetails.className).toContain("group/toggle-wish")
    expect(toggleDetails.querySelector("summary svg")?.getAttribute("class")).toContain("motion-reduce:transition-none")
    expect(toggleDetails.querySelector('input[name="action"][value="restore"]')).not.toBeNull()

    // Give v98E (DOS/Give#1338): wish report & hidden-role badges wrap inside min-w-0 flex containers
    const resolvedSpans = Array.from(resolvedCard.querySelectorAll("span"))
    const hiddenRoleBadge = resolvedSpans.find((el) => el.textContent?.trim().startsWith("Đã ẩn · "))
    expect(hiddenRoleBadge).toBeDefined()
    expect(hiddenRoleBadge!.className.split(/\s+/)).toEqual(
      expect.arrayContaining(["h-auto", "min-h-6", "py-0.5", "leading-snug", "max-w-full", "whitespace-normal"])
    )
    expect(hiddenRoleBadge!.className.split(/\s+/)).not.toContain("whitespace-nowrap")
    expect(hiddenRoleBadge!.parentElement?.className.split(/\s+/)).toContain("min-w-0")
  })

  it("emits static route-scoped A4 @page print CSS, suppresses moderation chrome with print:hidden, and preserves RBAC/link security & zero raw palette (Give v100E, DOS/Give#1360)", async () => {
    const RAW_PALETTE_CLASS =
      /\b(?:bg|text|border|outline|ring)-(?:white|black|(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-\d{2,3})\b/

    state.handler = (call) => {
      if (call.target === "rpc:is_admin") return { data: true }
      if (call.target === "rpc:list_reported_contribution_messages") {
        return {
          data: [
            reportFixture(REPORT_OPEN, { total_count: 2 }),
            reportFixture(REPORT_RESOLVED, {
              contribution_id: CONTRIB_HIDDEN,
              status: "resolved",
              message_hidden_at: "2026-11-22T08:30:00.000Z",
              message_hidden_role: "moderator",
              resolved_by_name: "Mod A",
              resolved_at: "2026-11-22T09:00:00.000Z",
              total_count: 2,
            }),
          ],
        }
      }
      return undefined
    }

    const html = renderToStaticMarkup(await AdminWishReportsPage({ searchParams: Promise.resolve({ status: "open" }) }))
    const doc = parseDoc(html)

    const root = doc.querySelector("[data-admin-wish-reports-root]")
    expect(root).not.toBeNull()
    const styleEl = root?.querySelector("style[data-admin-wish-reports-print-css]")
    expect(styleEl).not.toBeNull()
    const css = styleEl?.textContent ?? ""
    expect(css).toContain("@page { size: A4 portrait; margin: 14mm 12mm 16mm 12mm; }")
    expect(css).toContain("@media print {")
    expect(css).toContain("[data-admin-wish-reports-root]")
    expect(css).toContain("background: #ffffff !important;")
    expect(css).toContain("color: #111318 !important;")
    expect(css).toContain("-webkit-print-color-adjust: exact;")
    expect(css).toContain("print-color-adjust: exact;")
    expect(css).toContain(
      ".container-page:has([data-admin-wish-reports-root]) > div:not(:has([data-admin-wish-reports-root]))"
    )
    expect(css).toContain("[data-admin-wish-reports-root] form,")
    expect(css).toContain("[data-admin-wish-reports-root] nav,")
    expect(css).toContain("[data-admin-wish-reports-root] [data-wish-report-action]")
    expect(css).toContain('[data-admin-wish-reports-root] [data-slot="table-container"]')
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

    // Interactive InfoTip, tabs, filters, campaign links, and moderation form wrappers carry print:hidden
    expect(
      doc.querySelector('span[data-slot="infotip"]:has(#admin-wish-reports-rules-info)')?.getAttribute("class")
    ).toContain("print:hidden")
    expect(doc.querySelector('nav[aria-label="Loại báo cáo"]')?.getAttribute("class")).toContain("print:hidden")
    expect(doc.querySelector('nav[aria-label="Lọc trạng thái báo cáo lời chúc"]')?.getAttribute("class")).toContain(
      "print:hidden"
    )

    const blankLinks = Array.from(doc.querySelectorAll('a[target="_blank"]'))
    expect(blankLinks.length).toBeGreaterThan(0)
    for (const link of blankLinks) {
      expect(link.getAttribute("rel")).toBe("noopener noreferrer")
      expect(link.getAttribute("class")).toContain("print:hidden")
    }
    for (const form of Array.from(doc.querySelectorAll("form"))) {
      expect(form.closest(".print\\:hidden")).not.toBeNull()
    }

    // Static CSS is invariant to untrusted searchParams input (zero interpolation)
    const injectedHtml = renderToStaticMarkup(
      await AdminWishReportsPage({
        searchParams: Promise.resolve({ status: "x } @import url(https://evil.example); <style>" }),
      })
    )
    const injectedCss =
      parseDoc(injectedHtml).querySelector("style[data-admin-wish-reports-print-css]")?.textContent ?? ""
    expect(injectedCss).toBe(css)
    expect(injectedCss).not.toContain("evil.example")

    for (const rendered of [html, injectedHtml]) {
      expect(rendered).not.toMatch(RAW_PALETTE_CLASS)
    }
  })
})
