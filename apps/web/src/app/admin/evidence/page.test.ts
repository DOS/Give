// @vitest-environment happy-dom
import { Window } from "happy-dom"
import { renderToStaticMarkup } from "react-dom/server"
import { beforeEach, describe, expect, it, vi } from "vitest"

import {
  ADMIN_EVIDENCE_CAMPAIGN_COLUMNS,
  ADMIN_EVIDENCE_MODERATION_COLUMNS,
  ADMIN_EVIDENCE_PUBLIC_COLUMNS,
  ADMIN_EVIDENCE_REPORT_COLUMNS,
  ADMIN_EVIDENCE_SCAN_LIMIT,
  ADMIN_EVIDENCE_TRANSACTION_COLUMNS,
} from "@/lib/admin-evidence-workbench"
import { MODERATION_ROLES } from "@/lib/evidence-moderation"
import { fakeDb, op, type Call, type Handler } from "@/test/fake-db"

const MOD_ID = "11111111-1111-4111-8111-111111111111"
const CAMPAIGN_1 = "22222222-2222-4222-8222-222222222222"
const CAMPAIGN_2 = "33333333-3333-4333-8333-333333333333"
const TX_1 = "44444444-4444-4444-8444-444444444444"
const TX_2 = "55555555-5555-4555-8555-555555555555"
const EV_1 = "66666666-6666-4666-8666-666666666666"
const EV_2 = "77777777-7777-4777-8777-777777777777"
const OBJ_1 = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"
const OBJ_2 = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb"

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
    throw new Error("dbService must never be called in /admin/evidence page loader")
  },
}))

const { default: AdminEvidencePage, metadata } = await import("./page")
const parser = new new Window().DOMParser()

function storagePath(campaignId: string, txId: string, objId: string) {
  return `disbursements/${campaignId}/${txId}/${objId}.webp`
}

async function renderPage(searchParams?: Record<string, string | string[] | undefined>) {
  const el = await AdminEvidencePage(searchParams ? { searchParams: Promise.resolve(searchParams) } : {})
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
    if (call.target === "public_disbursement_evidence") {
      return {
        data: [
          {
            id: EV_1,
            campaign_id: CAMPAIGN_1,
            bank_transaction_id: TX_1,
            storage_path: storagePath(CAMPAIGN_1, TX_1, OBJ_1),
            kind: "invoice",
            created_at: "2026-12-01T10:00:00.000Z",
          },
        ],
      }
    }
    if (call.target === "evidence_reports") {
      return {
        data: [{ id: "rep-1", evidence_id: EV_1, reason: "Lộ số CCCD", created_at: "2026-12-02T09:00:00.000Z" }],
      }
    }
    if (call.target === "evidence_moderation") {
      return {
        data: [
          {
            evidence_id: EV_2,
            hidden: true,
            reason: "Lộ hồ sơ bệnh án",
            moderated_at: "2026-12-03T10:00:00.000Z",
          },
        ],
      }
    }
    if (call.target === "disbursement_evidence") {
      return {
        data: [
          {
            id: EV_2,
            bank_transaction_id: TX_2,
            storage_path: storagePath(CAMPAIGN_2, TX_2, OBJ_2),
            kind: "photo",
            created_at: "2026-12-01T08:00:00.000Z",
          },
        ],
      }
    }
    if (call.target === "public_statement") {
      return {
        data: [
          {
            id: TX_1,
            campaign_id: CAMPAIGN_1,
            asset: "VND",
            amount: 2_500_000,
            booked_at: "2026-11-30T00:00:00.000Z",
            booked_date_only: true,
          },
          {
            id: TX_2,
            campaign_id: CAMPAIGN_2,
            asset: "VND",
            amount: 1_200_000,
            booked_at: "2026-11-29T00:00:00.000Z",
            booked_date_only: true,
          },
        ],
      }
    }
    if (call.target === "campaigns") {
      return {
        data: [
          { id: CAMPAIGN_1, slug: "ho-tro-y-te", title: "Hỗ trợ y tế", status: "live" },
          { id: CAMPAIGN_2, slug: "mai-am-cho-em", title: "Mái ấm cho em", status: "live" },
        ],
      }
    }
    return { data: [] }
  }
})

describe("AdminEvidencePage (/admin/evidence, DOS/Give#456)", () => {
  it("sets noindex/nofollow metadata and redirects guests preserving active filters without touching DB", async () => {
    expect(metadata.robots).toEqual({ index: false, follow: false })
    state.session = null

    await expect(renderPage({ status: "reported", kind: "invoice" })).rejects.toBe(REDIRECT)
    expect(state.redirectTo).toBe(
      `/auth/login?return_path=${encodeURIComponent("/admin/evidence?status=reported&kind=invoice")}`
    )
    expect(state.calls).toHaveLength(0)
    expect(state.dbServiceCalls).toBe(0)
  })

  it("returns 404 for non-moderator/non-admin callers (including finance-only staff) BEFORE any evidence query", async () => {
    state.handler = (call) => {
      if (call.target === "rpc:is_admin") return { data: false }
      return undefined
    }

    await expect(renderPage()).rejects.toBe(NOT_FOUND)
    expect(state.calls.map((c) => c.target)).toEqual(["rpc:is_admin"])
    expect(op(state.calls[0], "args")).toEqual([{ p_roles: [...MODERATION_ROLES] }])
    expect(state.dbServiceCalls).toBe(0)
  })

  it("redirects cleanly to login when JWT is rejected (PGRST301/PGRST303) during RBAC or data load", async () => {
    state.handler = (call) => {
      if (call.target === "rpc:is_admin") return { error: { code: "PGRST301", message: "JWT expired" } }
      return undefined
    }
    await expect(renderPage({ status: "hidden" })).rejects.toBe(REDIRECT)
    expect(state.redirectTo).toBe(`/auth/login?return_path=${encodeURIComponent("/admin/evidence?status=hidden")}`)

    state.redirectTo = null
    state.handler = (call) => {
      if (call.target === "rpc:is_admin") return { data: true }
      if (call.target === "evidence_reports") return { error: { code: "PGRST303", message: "JWT expired" } }
      return { data: [] }
    }
    await expect(renderPage()).rejects.toBe(REDIRECT)
    expect(state.redirectTo).toBe(`/auth/login?return_path=${encodeURIComponent("/admin/evidence")}`)
  })

  it("fails closed (rethrows to error.tsx) on unexpected DB errors instead of fabricating 0 counts", async () => {
    state.handler = (call) => {
      if (call.target === "rpc:is_admin") return { data: true }
      if (call.target === "evidence_moderation") return { error: { code: "57014", message: "statement timeout" } }
      return { data: [] }
    }

    await expect(renderPage()).rejects.toMatchObject({ code: "57014" })
  })

  it("renders KPI strip, Decree 13 PII checklist, safe /media/evidence previews, moderation actions, export link, and Tất cả reset", async () => {
    const { html, doc } = await renderPage({ status: "reported" })

    expect(state.dbServiceCalls).toBe(0)
    expect(state.tokens).toEqual(["mod-jwt"])

    // Explicit zero-PII column lists verified
    expect(
      op(
        state.calls.find((c) => c.target === "public_disbursement_evidence"),
        "select"
      )?.[0]
    ).toBe(ADMIN_EVIDENCE_PUBLIC_COLUMNS)
    expect(
      op(
        state.calls.find((c) => c.target === "evidence_reports"),
        "select"
      )?.[0]
    ).toBe(ADMIN_EVIDENCE_REPORT_COLUMNS)
    expect(
      op(
        state.calls.find((c) => c.target === "evidence_moderation"),
        "select"
      )?.[0]
    ).toBe(ADMIN_EVIDENCE_MODERATION_COLUMNS)
    expect(
      op(
        state.calls.find((c) => c.target === "public_statement"),
        "select"
      )?.[0]
    ).toBe(ADMIN_EVIDENCE_TRANSACTION_COLUMNS)
    expect(
      op(
        state.calls.find((c) => c.target === "campaigns"),
        "select"
      )?.[0]
    ).toBe(ADMIN_EVIDENCE_CAMPAIGN_COLUMNS)

    // Decree 13 PII checklist guidance present
    expect(html).toContain("CCCD")
    expect(html).toContain("Số điện thoại")
    expect(html).toContain("Địa chỉ nhà")
    expect(html).toContain("Hồ sơ bệnh án")

    // Export link carries active filters
    const exportLink = doc.querySelector('a[href^="/admin/evidence/export"]')!
    expect(exportLink.getAttribute("href")).toBe("/admin/evidence/export?status=reported")

    // "Tất cả" pill resets cleanly back to /admin/evidence
    const statusGroup = doc.querySelector('[aria-label="Lọc nhanh theo trạng thái kiểm duyệt"]')!
    const allPill = statusGroup.querySelector("a")!
    expect(allPill.textContent).toContain("Tất cả (2)")
    expect(allPill.getAttribute("href")).toBe("/admin/evidence")
    expect(allPill.getAttribute("aria-current")).toBeNull()

    // Safe /media/evidence preview URL rendered for EV_1
    const expectedPreview = `/media/evidence/${CAMPAIGN_1}/${TX_1}/${OBJ_1}.webp`
    expect(doc.querySelector(`a[href="${expectedPreview}"]`)).not.toBeNull()
    expect(doc.querySelector(`img[src="${expectedPreview}"]`)).not.toBeNull()

    // Existing hide/unhide moderation form controls preserved
    expect(doc.querySelector(`input#reason-${EV_1}[name="reason"]`)).not.toBeNull()
    expect(doc.querySelector('button[name="decision"][value="hide"]')).not.toBeNull()
    expect(doc.querySelector('button[name="decision"][value="show"]')).not.toBeNull()

    // Hidden card keeps the unhide reason input blank (does not re-log old hide reason) while showing it in Callout
    const hiddenView = await renderPage({ status: "hidden" })
    expect(hiddenView.html).toContain("Lộ hồ sơ bệnh án")
    const hiddenReasonInput = hiddenView.doc.querySelector(`input#reason-${EV_2}[name="reason"]`)!
    expect(hiddenReasonInput).not.toBeNull()
    expect(hiddenReasonInput.getAttribute("value")).toBeNull()
    expect(
      hiddenView.doc.querySelector(`img[src="/media/evidence/${CAMPAIGN_2}/${TX_2}/${OBJ_2}.webp"]`)
    ).not.toBeNull()

    // Unreported, unmoderated active public evidence uses /media/public/evidence/... so moderator-only staff do not 404
    const ACTIVE_EV = "88888888-8888-4888-8888-888888888888"
    const ACTIVE_OBJ = "cccccccc-cccc-4ccc-8ccc-cccccccccccc"
    const baseHandler = state.handler
    state.handler = (call) => {
      if (call.target === "public_disbursement_evidence") {
        return {
          data: [
            {
              id: ACTIVE_EV,
              campaign_id: CAMPAIGN_1,
              bank_transaction_id: TX_1,
              storage_path: storagePath(CAMPAIGN_1, TX_1, ACTIVE_OBJ),
              kind: "receipt",
              created_at: "2026-12-04T10:00:00.000Z",
            },
          ],
        }
      }
      if (call.target === "evidence_reports" || call.target === "evidence_moderation") {
        return { data: [] }
      }
      return baseHandler(call)
    }
    const activeView = await renderPage({ status: "active" })
    const expectedPublicPreview = `/media/public/evidence/${CAMPAIGN_1}/${TX_1}/${ACTIVE_OBJ}.webp`
    expect(activeView.doc.querySelector(`a[href="${expectedPublicPreview}"]`)).not.toBeNull()
    expect(activeView.doc.querySelector(`img[src="${expectedPublicPreview}"]`)).not.toBeNull()
  })

  it("blocks unvalidated storage paths from rendering raw URLs and discloses truncation at 5,000 cap", async () => {
    const rows = Array.from({ length: ADMIN_EVIDENCE_SCAN_LIMIT + 1 }, (_, i) => ({
      id: `00000000-0000-4000-8000-${String(i + 1).padStart(12, "0")}`,
      campaign_id: CAMPAIGN_1,
      bank_transaction_id: TX_1,
      storage_path: i === 0 ? "https://evil.example.com/raw.webp" : storagePath(CAMPAIGN_1, TX_1, OBJ_1),
      kind: "photo",
      created_at: "2026-12-01T10:00:00.000Z",
    }))

    state.handler = (call) => {
      if (call.target === "rpc:is_admin") return { data: true }
      if (call.target === "public_disbursement_evidence") {
        const range = op(call, "range") as [number, number] | undefined
        if (!range) return { data: [] }
        return { data: rows.slice(range[0], range[1] + 1) }
      }
      return { data: [] }
    }

    const { html, doc } = await renderPage()
    expect(html).toContain("5.000")
    expect(doc.querySelector('img[src*="evil.example.com"]')).toBeNull()
    expect(doc.querySelector('a[href*="evil.example.com"]')).toBeNull()
    expect(html).toContain("Không thể xem trước ảnh do đường dẫn chưa hợp lệ")
  })

  it("renders valid multi-page nav and hides pagination nav on out-of-range or empty pages", async () => {
    const rows = Array.from({ length: 30 }, (_, i) => ({
      id: `00000000-0000-4000-8000-${String(i + 1).padStart(12, "0")}`,
      campaign_id: CAMPAIGN_1,
      bank_transaction_id: TX_1,
      storage_path: storagePath(CAMPAIGN_1, TX_1, OBJ_1),
      kind: "invoice",
      created_at: "2026-12-01T10:00:00.000Z",
    }))

    state.handler = (call) => {
      if (call.target === "rpc:is_admin") return { data: true }
      if (call.target === "public_disbursement_evidence") return { data: rows }
      if (call.target === "campaigns") {
        return { data: [{ id: CAMPAIGN_1, slug: "ho-tro-y-te", title: "Hỗ trợ y tế", status: "live" }] }
      }
      return { data: [] }
    }

    // Valid page 1 -> shows nav with exact Trang 1 / 2
    const page1 = await renderPage({ page: "1" })
    const nav1 = page1.doc.querySelector('nav[aria-label="Phân trang kiểm duyệt chứng từ"]')
    expect(nav1).not.toBeNull()
    expect(nav1!.textContent).toContain("Trang 1 / 2")
    expect(nav1!.querySelector('a[href="/admin/evidence?page=2"]')).not.toBeNull()

    // Out-of-range page 99 -> hides <nav>, displays exact totalPages = 2 + return link
    const page99 = await renderPage({ kind: "invoice", page: "99" })
    expect(page99.doc.querySelector('nav[aria-label="Phân trang kiểm duyệt chứng từ"]')).toBeNull()
    expect(page99.html).toContain("Trang 99 không có ảnh chứng từ nào.")
    expect(page99.html).toContain("Danh sách hiện có 2 trang (30 ảnh chứng từ).")
    expect(page99.doc.querySelector('a[href="/admin/evidence?kind=invoice&page=2"]')).not.toBeNull()

    // Filter-empty result -> hides <nav>
    const emptyFilter = await renderPage({ kind: "photo" })
    expect(emptyFilter.doc.querySelector('nav[aria-label="Phân trang kiểm duyệt chứng từ"]')).toBeNull()
    expect(emptyFilter.html).toContain("Không có ảnh chứng từ nào khớp bộ lọc hiện tại.")
  })

  it("condenses intro into InfoTip, collapses Decree 13 checklist, and wraps hide/unhide evidence forms in named disclosures (DOS/Give#1129)", async () => {
    const reportedView = await renderPage({ status: "reported" })

    const infoTrigger = reportedView.doc.querySelector('button[popovertarget="admin-evidence-rules-info"]')
    expect(infoTrigger?.getAttribute("aria-label")).toBe("Quy định kiểm duyệt ảnh chứng từ và bảo vệ dữ liệu cá nhân")
    expect(reportedView.doc.querySelector("#admin-evidence-rules-info")?.textContent).toContain("nhật ký kiểm toán")

    const checklist = reportedView.doc.querySelector('details[data-evidence-checklist="decree-13"]')!
    expect(checklist).not.toBeNull()
    expect(checklist.hasAttribute("open")).toBe(false)
    expect(checklist.className).toContain("group/pii-checklist")
    expect(checklist.querySelector("summary svg")?.getAttribute("class")).toContain("motion-reduce:transition-none")
    expect(checklist.textContent).toContain("CCCD")

    // Reported public evidence: low-risk "Giữ ảnh" directly visible (with hidden empty reason so keep never claims to log a discarded note); destructive "Ẩn ảnh" inside collapsed group/hide-evidence.
    const keepButton = reportedView.doc.querySelector('button[name="decision"][value="show"]')!
    expect(keepButton.closest("details")).toBeNull()
    expect(
      keepButton.closest("form")?.querySelector('input[type="hidden"][name="reason"]')?.getAttribute("value")
    ).toBe("")
    expect(reportedView.doc.querySelector(`input#keep-reason-${EV_1}`)).toBeNull()
    const hideDetails = reportedView.doc.querySelector('details[data-evidence-action="hide"]')!
    expect(hideDetails).not.toBeNull()
    expect(hideDetails.hasAttribute("open")).toBe(false)
    expect(hideDetails.className).toContain("group/hide-evidence")
    expect(hideDetails.querySelector("summary svg")?.getAttribute("class")).toContain("motion-reduce:transition-none")
    expect(hideDetails.querySelector(`input#reason-${EV_1}[name="reason"]`)?.hasAttribute("required")).toBe(true)
    expect(hideDetails.querySelector('button[name="decision"][value="hide"]')).not.toBeNull()

    // Hidden evidence: unhide sits inside collapsed group/show-evidence with blank optional reason input.
    const hiddenView = await renderPage({ status: "hidden" })
    const showDetails = hiddenView.doc.querySelector('details[data-evidence-action="show"]')!
    expect(showDetails).not.toBeNull()
    expect(showDetails.hasAttribute("open")).toBe(false)
    expect(showDetails.className).toContain("group/show-evidence")
    expect(showDetails.querySelector("summary svg")?.getAttribute("class")).toContain("motion-reduce:transition-none")
    const hiddenInput = showDetails.querySelector(`input#reason-${EV_2}[name="reason"]`)!
    expect(hiddenInput).not.toBeNull()
    expect(hiddenInput.hasAttribute("required")).toBe(false)
    expect(hiddenInput.getAttribute("value")).toBeNull()
    expect(showDetails.querySelector('button[name="decision"][value="show"]')).not.toBeNull()
  })

  it("wraps status, evidence kind, and open-report count badges inside min-w-0 flex containers (Give v98E, DOS/Give#1338)", async () => {
    const { doc } = await renderPage({ status: "reported" })
    const spans = Array.from(doc.querySelectorAll("li span"))
    for (const label of ["Chờ xem xét", "1 báo cáo mở"]) {
      const badge = spans.find((el) => el.textContent?.trim() === label)
      expect(badge).toBeDefined()
      expect(badge!.className.split(/\s+/)).toEqual(
        expect.arrayContaining(["h-auto", "min-h-6", "py-0.5", "leading-snug", "max-w-full", "whitespace-normal"])
      )
      expect(badge!.className.split(/\s+/)).not.toContain("whitespace-nowrap")
      expect(badge!.parentElement?.className.split(/\s+/)).toContain("min-w-0")
    }
  })

  it("emits static route-scoped A4 @page print CSS, hides interactive moderation chrome, and preserves RBAC/link security & zero raw palette (Give v100E, DOS/Give#1360)", async () => {
    const RAW_PALETTE_CLASS =
      /\b(?:bg|text|border|outline|ring)-(?:white|black|(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-\d{2,3})\b/

    const { html, doc } = await renderPage({ status: "reported" })
    expect(state.dbServiceCalls).toBe(0)

    const root = doc.querySelector("[data-admin-evidence-root]")
    expect(root).not.toBeNull()
    const styleEl = root?.querySelector("style[data-admin-evidence-print-css]")
    expect(styleEl).not.toBeNull()
    const css = styleEl?.textContent ?? ""
    expect(css).toContain("@page { size: A4 portrait; margin: 14mm 12mm 16mm 12mm; }")
    expect(css).toContain("@media print {")
    expect(css).toContain("[data-admin-evidence-root]")
    expect(css).toContain("background: #ffffff !important;")
    expect(css).toContain("color: #111318 !important;")
    expect(css).toContain("-webkit-print-color-adjust: exact;")
    expect(css).toContain("print-color-adjust: exact;")
    expect(css).toContain(".container-page:has([data-admin-evidence-root]) > div:not(:has([data-admin-evidence-root]))")
    expect(css).toContain('[data-admin-evidence-root] section[aria-label="Bộ lọc kiểm duyệt ảnh chứng từ"]')
    expect(css).toContain("[data-admin-evidence-root] [data-evidence-checklist]")
    expect(css).toContain("[data-admin-evidence-root] [data-evidence-action]")
    expect(css).toContain("[data-admin-evidence-root] div:has(> [data-evidence-action])")
    expect(css).toContain('[data-admin-evidence-root] [data-slot="table-container"]')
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

    // Interactive CSV export link and InfoTip carry print:hidden
    expect(doc.querySelector('a[href^="/admin/evidence/export"]')?.getAttribute("class")).toContain("print:hidden")
    expect(
      doc.querySelector('span[data-slot="infotip"]:has(#admin-evidence-rules-info)')?.getAttribute("class")
    ).toContain("print:hidden")

    // External new-tab evidence/campaign links preserve rel="noopener noreferrer"
    const blankLinks = Array.from(doc.querySelectorAll('a[target="_blank"]'))
    expect(blankLinks.length).toBeGreaterThan(0)
    for (const link of blankLinks) {
      expect(link.getAttribute("rel")).toBe("noopener noreferrer")
    }

    // Static CSS is completely invariant to untrusted searchParams input (zero interpolation)
    const injected = await renderPage({
      status: "x } @import url(https://evil.example); <style>",
      campaign: "https://evil.example/inject",
    })
    const injectedCss = injected.doc.querySelector("style[data-admin-evidence-print-css]")?.textContent ?? ""
    expect(injectedCss).toBe(css)
    expect(injectedCss).not.toContain("evil.example")

    for (const rendered of [html, injected.html]) {
      expect(rendered).not.toMatch(RAW_PALETTE_CLASS)
    }
  })
})
