// @vitest-environment happy-dom
import { Window } from "happy-dom"
import { renderToStaticMarkup } from "react-dom/server"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { fakeDb, op, type Call, type Handler } from "@/test/fake-db"

const MOD_ID = "11111111-1111-4111-8111-111111111111"
const CAMPAIGN_ACTIVE = "22222222-2222-4222-8222-222222222222"
const CAMPAIGN_STOPPED = "33333333-3333-4333-8333-333333333333"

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
    throw new Error("dbService must never be called in /admin/payment-requests page loader")
  },
}))

const { default: AdminPaymentRequestsPage, metadata } = await import("./page")
const parser = new new Window().DOMParser()

async function renderPage(searchParams?: Record<string, string | string[] | undefined>) {
  const el = await AdminPaymentRequestsPage(searchParams ? { searchParams: Promise.resolve(searchParams) } : {})
  const html = renderToStaticMarkup(el)
  return { html, doc: parser.parseFromString(html, "text/html") }
}

beforeEach(() => {
  state.session = {
    user: { id: MOD_ID, email: "mod@dos.me", name: "Kiểm duyệt viên" },
    accessToken: "mod-jwt",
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
          {
            id: CAMPAIGN_STOPPED,
            slug: "du-an-nghi-gian-lan",
            title: "Dự án nghi gian lận",
            outcome_at: "2026-12-01T10:00:00.000Z",
            pledged_amount: 20_000_000,
            paid_amount: 5_000_000,
            refund_owed_amount: 2_000_000,
            backers_count: 30,
            payments_stopped_at: "2026-12-04T08:00:00.000Z",
            payments_stopped_note: "Give đang xác minh hóa đơn.",
          },
          {
            id: CAMPAIGN_ACTIVE,
            slug: "sach-cho-em-vung-cao",
            title: "Sách cho em vùng cao",
            outcome_at: "2026-12-06T10:00:00.000Z",
            pledged_amount: 10_000_000,
            paid_amount: 7_500_000,
            refund_owed_amount: 0,
            backers_count: 20,
            payments_stopped_at: null,
            payments_stopped_note: null,
          },
        ],
      }
    }
    return { data: [] }
  }
})

describe("AdminPaymentRequestsPage (/admin/payment-requests, DOS/Give#468)", () => {
  it("sets noindex metadata and redirects guests without touching DB", async () => {
    expect(metadata.robots).toEqual({ index: false, follow: false })
    state.session = null

    await expect(renderPage()).rejects.toBe(REDIRECT)
    expect(state.redirectTo).toBe(`/auth/login?return_path=${encodeURIComponent("/admin/payment-requests")}`)
    expect(state.calls).toHaveLength(0)
    expect(state.dbServiceCalls).toBe(0)

    state.redirectTo = null
    await expect(renderPage({ state: "stopped", q: "gian lận" })).rejects.toBe(REDIRECT)
    expect(state.redirectTo).toBe(
      `/auth/login?return_path=${encodeURIComponent("/admin/payment-requests?state=stopped&q=gian+l%E1%BA%ADn")}`
    )
  })

  it("returns notFound for non-staff callers BEFORE querying public_campaigns", async () => {
    state.handler = (call) => {
      if (call.target === "rpc:is_admin") return { data: false }
      return undefined
    }

    await expect(renderPage()).rejects.toBe(NOT_FOUND)
    expect(state.calls.map((c) => c.target)).toEqual(["rpc:is_admin"])
    expect(op(state.calls[0], "args")).toEqual([{ p_roles: ["moderator", "admin"] }])
    expect(state.dbServiceCalls).toBe(0)
  })

  it("redirects to login on expired JWT (PGRST301/PGRST303) and rethrows unexpected DB errors on RBAC or data queries", async () => {
    // Expired JWT during initial RBAC check (PGRST301) -> redirects to login before touching campaigns
    state.handler = (call) => {
      if (call.target === "rpc:is_admin") return { error: { code: "PGRST301", message: "JWT expired" } }
      return undefined
    }
    await expect(renderPage({ state: "stopped" })).rejects.toBe(REDIRECT)
    expect(state.redirectTo).toBe(
      `/auth/login?return_path=${encodeURIComponent("/admin/payment-requests?state=stopped")}`
    )
    expect(state.calls.map((c) => c.target)).toEqual(["rpc:is_admin"])

    // Expired JWT during initial RBAC check (PGRST303) -> redirects to login
    state.calls.length = 0
    state.redirectTo = null
    state.handler = (call) => {
      if (call.target === "rpc:is_admin") return { error: { code: "PGRST303", message: "JWT expired" } }
      return undefined
    }
    await expect(renderPage()).rejects.toBe(REDIRECT)
    expect(state.redirectTo).toBe(`/auth/login?return_path=${encodeURIComponent("/admin/payment-requests")}`)
    expect(state.calls.map((c) => c.target)).toEqual(["rpc:is_admin"])

    // Unexpected DB error during initial RBAC check (57014) -> fails closed to error.tsx (never 404)
    state.calls.length = 0
    state.handler = (call) => {
      if (call.target === "rpc:is_admin") return { error: { code: "57014", message: "statement timeout" } }
      return undefined
    }
    await expect(renderPage()).rejects.toMatchObject({ code: "57014" })
    expect(state.calls.map((c) => c.target)).toEqual(["rpc:is_admin"])

    // Expired JWT during data load (PGRST303) -> redirects to login
    state.redirectTo = null
    state.handler = (call) => {
      if (call.target === "rpc:is_admin") return { data: true }
      if (call.target === "public_campaigns") return { error: { code: "PGRST303", message: "JWT expired" } }
      return { data: [] }
    }
    await expect(renderPage({ state: "refund_owed" })).rejects.toBe(REDIRECT)
    expect(state.redirectTo).toBe(
      `/auth/login?return_path=${encodeURIComponent("/admin/payment-requests?state=refund_owed")}`
    )

    // Unexpected DB error during data load (57014) -> fails closed to error.tsx
    state.handler = (call) => {
      if (call.target === "rpc:is_admin") return { data: true }
      if (call.target === "public_campaigns") return { error: { code: "57014", message: "timeout" } }
      return { data: [] }
    }
    await expect(renderPage()).rejects.toMatchObject({ code: "57014" })
  })

  it("renders KPI summary, filters, progress bars, quick links, export href, and all stop/edit/resume forms", async () => {
    const { html, doc } = await renderPage()

    expect(state.dbServiceCalls).toBe(0)
    expect(state.tokens).toEqual(["mod-jwt"])

    // Vietnamese guidance copy preserved
    expect(html).toContain("Khi nghi gian lận, hãy tạm dừng yêu cầu thanh toán")
    expect(html).toContain("Đổi ghi chú của một lần tạm dừng chỉ đổi trang dự án")

    // KPI summary cards rendered
    const kpiSection = doc.querySelector('section[aria-label="Tổng quan yêu cầu thanh toán"]')!
    expect(kpiSection).not.toBeNull()
    expect(kpiSection.textContent).toContain("1 đang thu · 1 đang tạm dừng")
    expect(kpiSection.textContent).toContain("41,7%")
    expect(kpiSection.textContent).toContain("1 dự án có hoàn tiền còn nợ")

    // Export link points to /admin/payment-requests/export
    const exportLink = doc.querySelector('a[href^="/admin/payment-requests/export"]')!
    expect(exportLink.getAttribute("href")).toBe("/admin/payment-requests/export")

    // Quick links for active campaign (no refund_owed -> no /admin/refunds link)
    expect(doc.querySelector('a[href="/chien-dich/sach-cho-em-vung-cao"]')).not.toBeNull()
    expect(doc.querySelector('a[href="/chien-dich/sach-cho-em-vung-cao/bao-cao"]')).not.toBeNull()
    expect(doc.querySelector(`a[href="/admin/refunds/${CAMPAIGN_ACTIVE}"]`)).toBeNull()

    // Quick links for stopped campaign WITH refund_owed > 0 -> includes /admin/refunds link
    expect(doc.querySelector('a[href="/chien-dich/du-an-nghi-gian-lan"]')).not.toBeNull()
    expect(doc.querySelector('a[href="/chien-dich/du-an-nghi-gian-lan/bao-cao"]')).not.toBeNull()
    expect(doc.querySelector(`a[href="/admin/refunds/${CAMPAIGN_STOPPED}"]`)).not.toBeNull()

    // Per-campaign progress bars
    const progressBars = [...doc.querySelectorAll('[role="progressbar"]')]
    expect(progressBars.some((el) => el.getAttribute("aria-valuenow") === "75")).toBe(true)
    expect(progressBars.some((el) => el.getAttribute("aria-valuenow") === "25")).toBe(true)

    // Existing stop, edit public_note while stopped, and resume workflows preserved
    expect(doc.querySelector(`textarea#stop-reason-${CAMPAIGN_ACTIVE}[name="reason"]`)).not.toBeNull()
    expect(doc.querySelector(`textarea#stop-note-${CAMPAIGN_ACTIVE}[name="public_note"]`)).not.toBeNull()
    expect(doc.querySelector(`textarea#resume-reason-${CAMPAIGN_STOPPED}[name="reason"]`)).not.toBeNull()
    expect(doc.querySelector(`textarea#stop-reason-${CAMPAIGN_STOPPED}[name="reason"]`)).not.toBeNull()
    const stoppedNoteTextarea = doc.querySelector(`textarea#stop-note-${CAMPAIGN_STOPPED}[name="public_note"]`)!
    expect(stoppedNoteTextarea.textContent).toBe("Give đang xác minh hóa đơn.")
    expect(html).toContain("Mở lại yêu cầu thanh toán")
    expect(html).toContain("Đổi ghi chú công khai")
    expect(html).toContain("Tạm dừng yêu cầu thanh toán")

    // Give v79C: InfoTip policy disclosure + collapsed named <details> for stop/resume/edit_note
    const infoTrigger = doc.querySelector('button[popovertarget="admin-payment-requests-rules-info"]')
    expect(infoTrigger?.getAttribute("aria-label")).toBe("Quy định tạm dừng và mở lại yêu cầu thanh toán")
    expect(doc.querySelector("#admin-payment-requests-rules-info")?.textContent).toContain("nhật ký kiểm toán")

    const stopDetails = doc.querySelector('details[data-payment-request-action="stop"]')
    expect(stopDetails).not.toBeNull()
    expect(stopDetails?.hasAttribute("open")).toBe(false)
    expect(stopDetails?.getAttribute("class")).toContain("group/stop")
    expect(stopDetails?.querySelector("summary svg")?.getAttribute("class")).toContain("motion-reduce:transition-none")
    expect(stopDetails?.querySelector('input[type="hidden"][name="action"][value="stop"]')).not.toBeNull()

    const resumeDetails = doc.querySelector('details[data-payment-request-action="resume"]')
    expect(resumeDetails).not.toBeNull()
    expect(resumeDetails?.hasAttribute("open")).toBe(false)
    expect(resumeDetails?.getAttribute("class")).toContain("group/resume")
    expect(resumeDetails?.querySelector("summary svg")?.getAttribute("class")).toContain(
      "motion-reduce:transition-none"
    )
    expect(resumeDetails?.querySelector('input[type="hidden"][name="action"][value="resume"]')).not.toBeNull()

    const editNoteDetails = doc.querySelector('details[data-payment-request-action="edit_note"]')
    expect(editNoteDetails).not.toBeNull()
    expect(editNoteDetails?.hasAttribute("open")).toBe(false)
    expect(editNoteDetails?.getAttribute("class")).toContain("group/edit-note")
    expect(editNoteDetails?.querySelector("summary svg")?.getAttribute("class")).toContain(
      "motion-reduce:transition-none"
    )
    expect(editNoteDetails?.querySelector('input[type="hidden"][name="action"][value="stop"]')).not.toBeNull()
  })

  it("preserves active filters on export link and renders clear-filters empty state when nothing matches", async () => {
    const filtered = await renderPage({ state: "stopped", q: "hóa đơn", sort: "stopped_oldest" })
    const exportLink = filtered.doc.querySelector('a[href^="/admin/payment-requests/export"]')!
    expect(exportLink.getAttribute("href")).toBe(
      "/admin/payment-requests/export?state=stopped&q=h%C3%B3a+%C4%91%C6%A1n&sort=stopped_oldest"
    )
    expect(filtered.html).toContain("Dự án nghi gian lận")
    expect(filtered.html).not.toContain("Sách cho em vùng cao")

    const emptyMatch = await renderPage({ state: "active", q: "khong-ton-tai" })
    expect(emptyMatch.html).toContain("Không có dự án nào khớp bộ lọc hiện tại.")
    expect(emptyMatch.doc.querySelector('a[href="/admin/payment-requests"]')).not.toBeNull()
  })

  it("renders initial empty state when no succeeded back campaigns exist", async () => {
    state.handler = (call) => {
      if (call.target === "rpc:is_admin") return { data: true }
      return { data: [] }
    }

    const { html } = await renderPage()
    expect(html).toContain("Chưa có dự án ủng hộ nào đạt mục tiêu.")
  })

  it("wraps payment status, stopped duration, and refund-owed badges inside min-w-0 headings (Give v98E, DOS/Give#1338)", async () => {
    const { doc } = await renderPage()
    const spans = Array.from(doc.querySelectorAll("h3 span"))
    for (const label of ["Đã tạm dừng", "Đang thu thanh toán", "Còn nợ hoàn tiền"]) {
      const badge = spans.find((el) => el.textContent?.trim() === label)
      expect(badge).toBeDefined()
      expect(badge!.className.split(/\s+/)).toEqual(
        expect.arrayContaining(["h-auto", "min-h-6", "py-0.5", "leading-snug", "max-w-full", "whitespace-normal"])
      )
      expect(badge!.className.split(/\s+/)).not.toContain("whitespace-nowrap")
      expect(badge!.parentElement?.className.split(/\s+/)).toContain("min-w-0")
    }
  })

  it("emits static route-scoped A4 @page print CSS, hides interactive chrome, and preserves RBAC & zero raw palette (Give v99E, DOS/Give#1349)", async () => {
    const RAW_PALETTE_CLASS =
      /\b(?:bg|text|border|outline|ring)-(?:white|black|(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-\d{2,3})\b/

    const { html, doc } = await renderPage()
    expect(state.dbServiceCalls).toBe(0)

    const root = doc.querySelector("[data-admin-payment-requests-root]")
    expect(root).not.toBeNull()
    const styleEl = root?.querySelector("style[data-admin-payment-requests-print-css]")
    expect(styleEl).not.toBeNull()
    const css = styleEl?.textContent ?? ""
    expect(css).toContain("@page { size: A4 portrait; margin: 14mm 12mm 16mm 12mm; }")
    expect(css).toContain("@media print {")
    expect(css).toContain("[data-admin-payment-requests-root]")
    expect(css).toContain("background: #ffffff !important;")
    expect(css).toContain("color: #111318 !important;")
    expect(css).toContain("-webkit-print-color-adjust: exact;")
    expect(css).toContain("print-color-adjust: exact;")
    expect(css).toContain(
      ".container-page:has([data-admin-payment-requests-root]) > div:not(:has([data-admin-payment-requests-root]))"
    )
    expect(css).toContain(
      '[data-admin-payment-requests-root] section[aria-label="Bộ lọc và sắp xếp yêu cầu thanh toán"]'
    )
    expect(css).toContain("[data-admin-payment-requests-root] [data-payment-request-action]")
    expect(css).toContain('[data-admin-payment-requests-root] a[href^="/chien-dich/"]')
    expect(css).toContain('[data-admin-payment-requests-root] a[href^="/admin/refunds/"]')
    expect(css).toContain(
      '[data-admin-payment-requests-root] section[aria-label="Tổng quan yêu cầu thanh toán"] dl > div'
    )
    expect(css).toContain('[data-admin-payment-requests-root] [data-slot="table-container"]')
    expect(css).toContain("overflow: visible !important;")
    expect(css).toContain("display: table-header-group;")
    expect(css).toContain("display: table-footer-group;")
    expect(css).toContain("break-inside: auto !important;")
    expect(css).toContain("break-after: avoid;")
    expect(css).toContain("break-inside: avoid;")
    expect(css).not.toMatch(/ul\s*\{[^}]*break-inside:\s*avoid/)
    expect(css).not.toMatch(/table\s*\{[^}]*break-inside:\s*avoid/)

    // Interactive CSV export and InfoTip carry print:hidden
    expect(doc.querySelector('a[href^="/admin/payment-requests/export"]')?.getAttribute("class")).toContain(
      "print:hidden"
    )
    expect(
      doc.querySelector('span[data-slot="infotip"]:has(#admin-payment-requests-rules-info)')?.getAttribute("class")
    ).toContain("print:hidden")
    expect(doc.querySelector('section[aria-label="Bộ lọc và sắp xếp yêu cầu thanh toán"]')).not.toBeNull()
    expect(doc.querySelector("[data-payment-request-action]")).not.toBeNull()

    // Static CSS is completely invariant to untrusted searchParams input (zero interpolation)
    const injected = await renderPage({ q: "x } @import url(https://evil.example); <style>" })
    const injectedCss = injected.doc.querySelector("style[data-admin-payment-requests-print-css]")?.textContent ?? ""
    expect(injectedCss).toBe(css)
    expect(injectedCss).not.toContain("evil.example")

    for (const rendered of [html, injected.html]) {
      expect(rendered).not.toMatch(RAW_PALETTE_CLASS)
    }
  })
})
