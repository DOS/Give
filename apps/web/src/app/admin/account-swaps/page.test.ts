// @vitest-environment happy-dom
import { Window } from "happy-dom"
import { renderToStaticMarkup } from "react-dom/server"
import { beforeEach, describe, expect, it, vi } from "vitest"

import type { SwapForReview } from "@/lib/account-swaps"
import { FINANCE_ROLES } from "@/lib/receiving-accounts"
import { fakeDb, op, type Call, type Handler } from "@/test/fake-db"

const REVIEWER = "66666666-6666-4666-8666-666666666666"
const OWNER = "11111111-1111-4111-8111-111111111111"
const DUE_CAMPAIGN = "22222222-2222-4222-8222-222222222222"
const PAID_CAMPAIGN = "33333333-3333-4333-8333-333333333333"
const OWN_CAMPAIGN = "44444444-4444-4444-8444-444444444444"

const NOT_FOUND = Symbol("notFound")
const REDIRECT = Symbol("redirect")

const state = vi.hoisted(() => ({
  session: null as { user: { id: string; email: string | null; name: string | null }; accessToken: string } | null,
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
  usePathname: () => "/admin/account-swaps",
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
    throw new Error("dbService must never be called in /admin/account-swaps page loader")
  },
}))

const { default: AdminAccountSwapsPage, metadata } = await import("./page")
const parser = new new Window().DOMParser()

function pendingSwapRow(
  id: string,
  campaignId: string,
  title: string,
  overrides: Partial<SwapForReview> = {}
): SwapForReview {
  return {
    id,
    campaign_id: campaignId,
    old_binding_id: `b-${id}`,
    new_receiving_account_id: `a-new-${id}`,
    new_binding_id: null,
    reason: "Ngân hàng đã đóng tài khoản cũ.",
    status: "pending",
    decided_at: null,
    decision_note: null,
    public_note: null,
    created_at: "2026-11-22T01:00:00Z",
    campaign: {
      id: campaignId,
      slug: `slug-${id}`,
      title,
      status: "succeeded",
      type: "back",
      payments_stopped_at: null,
    },
    new_account: {
      id: `a-new-${id}`,
      owner_user_id: OWNER,
      channel: "statement_import",
      bank_bin: "970422",
      account_number: "920002220002",
      account_name: "NGUYEN THI DAO",
      verification_status: "verified",
      review_note: null,
      organizer: { legal_name: "Nguyễn Thị Đào", display_name: "Đào", verification_status: "verified" },
    },
    old_binding: {
      id: `b-${id}`,
      bound_at: "2026-11-01T00:00:00Z",
      released_at: null,
      account: {
        id: `a-old-${id}`,
        owner_user_id: OWNER,
        channel: "statement_import",
        bank_bin: "970436",
        account_number: "920001110001",
        account_name: "NGUYEN THI DAO",
        verification_status: "disabled",
        review_note: "Khóa do ngân hàng đóng",
      },
    },
    ...overrides,
  }
}

async function renderPage(searchParams?: Record<string, string | string[] | undefined>) {
  const el = await AdminAccountSwapsPage(searchParams ? { searchParams: Promise.resolve(searchParams) } : {})
  const html = renderToStaticMarkup(el)
  return { html, doc: parser.parseFromString(html, "text/html") }
}

beforeEach(() => {
  state.session = {
    user: { id: REVIEWER, email: "finance@dos.me", name: "Tài chính" },
    accessToken: "finance-jwt",
  }
  state.redirectTo = null
  state.calls.length = 0
  state.tokens.length = 0
  state.dbServiceCalls = 0
  state.handler = () => undefined
})

describe("AdminAccountSwapsPage (/admin/account-swaps, DOS/Give#92 & #479)", () => {
  it("sets noindex/nofollow metadata and redirects guests preserving active filters without touching DB", async () => {
    expect(metadata.robots).toEqual({ index: false, follow: false })
    state.session = null

    await expect(renderPage({ status: "ready", q: "Vietcombank" })).rejects.toBe(REDIRECT)
    expect(state.redirectTo).toBe(
      `/auth/login?return_path=${encodeURIComponent("/admin/account-swaps?status=ready&q=Vietcombank")}`
    )
    expect(state.calls).toHaveLength(0)
    expect(state.dbServiceCalls).toBe(0)
  })

  it("returns 404 for non-finance/non-admin callers BEFORE querying account_swap_requests", async () => {
    state.handler = (call) => (call.target === "rpc:is_admin" ? { data: false } : undefined)
    await expect(renderPage()).rejects.toBe(NOT_FOUND)
    expect(state.calls.map((c) => c.target)).toEqual(["rpc:is_admin"])
    expect(op(state.calls[0], "args")).toEqual([{ p_roles: [...FINANCE_ROLES] }])
    expect(state.dbServiceCalls).toBe(0)
  })

  it("redirects cleanly to login when JWT is rejected (PGRST301/PGRST303) and rethrows other DB errors", async () => {
    state.handler = (call) =>
      call.target === "rpc:is_admin" ? { error: { code: "PGRST301", message: "JWT expired" } } : undefined
    await expect(renderPage({ status: "blocked" })).rejects.toBe(REDIRECT)
    expect(state.redirectTo).toBe(
      `/auth/login?return_path=${encodeURIComponent("/admin/account-swaps?status=blocked")}`
    )

    state.redirectTo = null
    state.handler = (call) => {
      if (call.target === "rpc:is_admin") return { data: true }
      if (call.target === "account_swap_requests") return { error: { code: "PGRST303", message: "JWT expired" } }
      return { data: [] }
    }
    await expect(renderPage()).rejects.toBe(REDIRECT)
    expect(state.redirectTo).toBe(`/auth/login?return_path=${encodeURIComponent("/admin/account-swaps")}`)

    state.handler = (call) => {
      if (call.target === "rpc:is_admin") return { data: true }
      if (call.target === "account_swap_requests") return { error: { code: "57014", message: "timeout" } }
      return { data: [] }
    }
    await expect(renderPage()).rejects.toMatchObject({ code: "57014" })
  })

  it("enables approval for a succeeded back campaign with payments due, blocks settled one, preserves four-eyes, and renders KPI/cross-links/export", async () => {
    const dueSwap = pendingSwapRow("swap-due", DUE_CAMPAIGN, "Đèn ngủ gỗ còn chờ thanh toán")
    const paidSwap = pendingSwapRow("swap-paid", PAID_CAMPAIGN, "Đèn ngủ gỗ đã thanh toán đủ")
    const ownSwap = pendingSwapRow("swap-own", OWN_CAMPAIGN, "Chiến dịch của nhân viên", {
      new_account: {
        id: "a-new-own",
        owner_user_id: REVIEWER,
        channel: "statement_import",
        bank_bin: "970407",
        account_number: "190399990001",
        account_name: "NHAN VIEN TAI CHINH",
        verification_status: "verified",
        review_note: null,
        organizer: { legal_name: "Nhân viên Tài chính", display_name: "TC", verification_status: "verified" },
      },
      old_binding: {
        id: "b-swap-own",
        bound_at: "2026-11-01T00:00:00Z",
        released_at: null,
        account: {
          id: "a-old-own",
          owner_user_id: REVIEWER,
          channel: "statement_import",
          bank_bin: "970436",
          account_number: "190300001111",
          account_name: "NHAN VIEN TAI CHINH",
          verification_status: "verified",
          review_note: null,
        },
      },
    })

    state.handler = (call) => {
      if (call.target === "rpc:is_admin") return { data: true }
      if (call.target === "account_swap_requests") {
        return op(call, "eq")?.[1] === "pending" ? { data: [dueSwap, paidSwap, ownSwap] } : { data: [] }
      }
      if (call.target === "bank_transactions") return { count: 2 }
      if (call.target === "contributions") {
        return op(call, "eq")?.[1] === DUE_CAMPAIGN ? { data: [{ id: "pledge-1" }] } : { data: [] }
      }
      return undefined
    }

    const { html, doc } = await renderPage()
    expect(state.dbServiceCalls).toBe(0)
    expect(state.tokens).toEqual(["finance-jwt"])

    // Preserved DOS/Give#92 copy & approval gating
    expect(html).toContain("dự án có quà tặng đã đạt mục tiêu nhưng còn cam kết chờ thanh toán")
    expect(html).toContain("Đèn ngủ gỗ còn chờ thanh toán")
    expect(html).toContain("Đèn ngủ gỗ đã thanh toán đủ")
    expect(html).toContain("Duyệt đổi tài khoản")
    expect(html).toContain("không còn cam kết nào đang chờ thanh toán")
    // Only the due swap gets an approve button; settled gets block callout, own gets four-eyes callout.
    expect(html.match(/>Duyệt đổi tài khoản</g)).toHaveLength(1)
    expect(html).toContain("Đây là chiến dịch của bạn; một nhân viên khác cần xử lý.")
    expect(doc.querySelector('textarea[id="approve-note-swap-own"]')).toBeNull()
    expect(doc.querySelector('textarea[id="reject-note-swap-own"]')).toBeNull()

    // Workbench KPI strip, cross-links, filter form, export button
    expect(doc.querySelector('section[aria-label="Tổng quan đổi tài khoản nhận"]')).not.toBeNull()
    expect(doc.querySelector('a[href="/admin/accounts"]')).not.toBeNull()
    expect(doc.querySelector('a[href="/admin/own-transfers"]')).not.toBeNull()
    expect(doc.querySelector('a[href="/admin/account-swaps/export"]')).not.toBeNull()
    expect(doc.querySelector('form[action="/admin/account-swaps"] input[name="q"]')).not.toBeNull()
    expect(doc.querySelector('form[action="/admin/account-swaps"] select[name="sort"]')).not.toBeNull()

    // Give v79C: InfoTip policy disclosure + collapsed named <details> for irreversible approve/reject
    const infoTrigger = doc.querySelector('button[popovertarget="admin-account-swaps-rules-info"]')
    expect(infoTrigger?.getAttribute("aria-label")).toBe("Quy định duyệt đổi tài khoản nhận và nhật ký kiểm toán")
    expect(doc.querySelector("#admin-account-swaps-rules-info")?.textContent).toContain("nhật ký kiểm toán")

    const approveDetails = doc.querySelectorAll('details[data-swap-action="approve"]')
    const rejectDetails = doc.querySelectorAll('details[data-swap-action="reject"]')
    expect(approveDetails).toHaveLength(1)
    expect(rejectDetails).toHaveLength(2)
    expect(approveDetails[0]?.hasAttribute("open")).toBe(false)
    expect(approveDetails[0]?.getAttribute("class")).toContain("group/approve")
    expect(approveDetails[0]?.querySelector("summary svg")?.getAttribute("class")).toContain(
      "motion-reduce:transition-none"
    )
    expect(approveDetails[0]?.querySelector('input[type="hidden"][name="decision"][value="approved"]')).not.toBeNull()
    expect(approveDetails[0]?.querySelector('textarea[id="approve-note-swap-due"][required]')).not.toBeNull()

    for (const details of rejectDetails) {
      expect(details.hasAttribute("open")).toBe(false)
      expect(details.getAttribute("class")).toContain("group/reject")
      expect(details.querySelector("summary svg")?.getAttribute("class")).toContain("motion-reduce:transition-none")
      expect(details.querySelector('input[type="hidden"][name="decision"][value="rejected"]')).not.toBeNull()
    }
  })

  it("propagates active filters to the CSV export link and renders empty filter state with reset link", async () => {
    const dueSwap = pendingSwapRow("swap-due", DUE_CAMPAIGN, "Đèn ngủ gỗ còn chờ thanh toán")
    const paidSwap = pendingSwapRow("swap-paid", PAID_CAMPAIGN, "Đèn ngủ gỗ đã thanh toán đủ")

    state.handler = (call) => {
      if (call.target === "rpc:is_admin") return { data: true }
      if (call.target === "account_swap_requests") {
        return op(call, "eq")?.[1] === "pending" ? { data: [dueSwap, paidSwap] } : { data: [] }
      }
      if (call.target === "bank_transactions") return { count: 2 }
      if (call.target === "contributions") {
        return op(call, "eq")?.[1] === DUE_CAMPAIGN ? { data: [{ id: "pledge-1" }] } : { data: [] }
      }
      return undefined
    }

    const filtered = await renderPage({ status: "ready", q: "chờ thanh toán", sort: "newest" })
    expect(
      filtered.doc.querySelector(
        'a[href="/admin/account-swaps/export?status=ready&q=ch%E1%BB%9D+thanh+to%C3%A1n&sort=newest"]'
      )
    ).not.toBeNull()
    expect(filtered.html).toContain("Đèn ngủ gỗ còn chờ thanh toán")
    expect(filtered.html).not.toContain("Đèn ngủ gỗ đã thanh toán đủ")

    const empty = await renderPage({ q: "khong-ton-tai-123" })
    expect(empty.html).toContain("Không có yêu cầu đổi tài khoản nào khớp bộ lọc hiện tại.")
    expect(empty.doc.querySelector('a[href="/admin/account-swaps"]')).not.toBeNull()
  })

  it("wraps multi-word governance status badges inside min-w-0 flex containers (Give v98E, DOS/Give#1338)", async () => {
    const dueSwap = pendingSwapRow("swap-due", DUE_CAMPAIGN, "Đèn ngủ gỗ còn chờ thanh toán")
    const paidSwap = pendingSwapRow("swap-paid", PAID_CAMPAIGN, "Đèn ngủ gỗ đã thanh toán đủ")
    const ownSwap = pendingSwapRow("swap-own", OWN_CAMPAIGN, "Chiến dịch của tôi", {
      new_account: { ...dueSwap.new_account!, owner_user_id: REVIEWER },
    })

    state.handler = (call) => {
      if (call.target === "rpc:is_admin") return { data: true }
      if (call.target === "account_swap_requests") {
        return op(call, "eq")?.[1] === "pending" ? { data: [dueSwap, paidSwap, ownSwap] } : { data: [] }
      }
      if (call.target === "bank_transactions") return { count: 1 }
      if (call.target === "contributions") {
        return op(call, "eq")?.[1] === DUE_CAMPAIGN ? { data: [{ id: "pledge-1" }] } : { data: [] }
      }
      return undefined
    }

    const { doc } = await renderPage()
    const spans = Array.from(doc.querySelectorAll("span"))
    for (const label of ["Sẵn sàng duyệt", "Bị chặn duyệt", "Kiểm tra bốn mắt", "Chờ tài chính duyệt"]) {
      const badge = spans.find((el) => el.textContent?.trim() === label)
      expect(badge).toBeDefined()
      expect(badge!.className.split(/\s+/)).toEqual(
        expect.arrayContaining(["h-auto", "min-h-6", "py-0.5", "leading-snug", "max-w-full", "whitespace-normal"])
      )
      expect(badge!.className.split(/\s+/)).not.toContain("whitespace-nowrap")
      expect(badge!.parentElement?.className.split(/\s+/)).toContain("min-w-0")
    }
  })

  it("emits static route-scoped A4 @page print CSS, hides interactive chrome, and preserves four-eyes & zero raw palette (Give v99E, DOS/Give#1349)", async () => {
    const RAW_PALETTE_CLASS =
      /\b(?:bg|text|border|outline|ring)-(?:white|black|(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-\d{2,3})\b/

    const dueSwap = pendingSwapRow("swap-due", DUE_CAMPAIGN, "Đèn ngủ gỗ còn chờ thanh toán")
    const ownSwap = pendingSwapRow("swap-own", OWN_CAMPAIGN, "Chiến dịch của nhân viên", {
      new_account: { ...dueSwap.new_account!, owner_user_id: REVIEWER },
    })

    state.handler = (call) => {
      if (call.target === "rpc:is_admin") return { data: true }
      if (call.target === "account_swap_requests") {
        return op(call, "eq")?.[1] === "pending" ? { data: [dueSwap, ownSwap] } : { data: [] }
      }
      if (call.target === "bank_transactions") return { count: 1 }
      if (call.target === "contributions") {
        return op(call, "eq")?.[1] === DUE_CAMPAIGN ? { data: [{ id: "pledge-1" }] } : { data: [] }
      }
      return undefined
    }

    const { html, doc } = await renderPage()
    expect(state.dbServiceCalls).toBe(0)

    const root = doc.querySelector("[data-admin-account-swaps-root]")
    expect(root).not.toBeNull()
    const styleEl = root?.querySelector("style[data-admin-account-swaps-print-css]")
    expect(styleEl).not.toBeNull()
    const css = styleEl?.textContent ?? ""
    expect(css).toContain("@page { size: A4 portrait; margin: 14mm 12mm 16mm 12mm; }")
    expect(css).toContain("@media print {")
    expect(css).toContain("[data-admin-account-swaps-root]")
    expect(css).toContain("background: #ffffff !important;")
    expect(css).toContain("color: #111318 !important;")
    expect(css).toContain("-webkit-print-color-adjust: exact;")
    expect(css).toContain("print-color-adjust: exact;")
    expect(css).toContain(
      ".container-page:has([data-admin-account-swaps-root]) > div:not(:has([data-admin-account-swaps-root]))"
    )
    expect(css).toContain(
      '[data-admin-account-swaps-root] section[aria-label="Bộ lọc và tìm kiếm yêu cầu đổi tài khoản"]'
    )
    expect(css).toContain("[data-admin-account-swaps-root] [data-swap-action]")
    expect(css).toContain('[data-admin-account-swaps-root] section[aria-label="Tổng quan đổi tài khoản nhận"] dl > div')
    expect(css).toContain('[data-admin-account-swaps-root] [data-slot="table-container"]')
    expect(css).toContain("overflow: visible !important;")
    expect(css).toContain("display: table-header-group;")
    expect(css).toContain("display: table-footer-group;")
    expect(css).toContain("break-inside: auto !important;")
    expect(css).toContain("break-after: avoid;")
    expect(css).toContain("break-inside: avoid;")
    expect(css).not.toMatch(/ul\s*\{[^}]*break-inside:\s*avoid/)
    expect(css).not.toMatch(/table\s*\{[^}]*break-inside:\s*avoid/)

    // Interactive header links, CSV export, and InfoTip carry print:hidden
    expect(doc.querySelector('a[href="/admin/accounts"]')?.getAttribute("class")).toContain("print:hidden")
    expect(doc.querySelector('a[href="/admin/own-transfers"]')?.getAttribute("class")).toContain("print:hidden")
    expect(doc.querySelector('a[href^="/admin/account-swaps/export"]')?.getAttribute("class")).toContain("print:hidden")
    expect(
      doc.querySelector('span[data-slot="infotip"]:has(#admin-account-swaps-rules-info)')?.getAttribute("class")
    ).toContain("print:hidden")
    expect(doc.querySelector('section[aria-label="Bộ lọc và tìm kiếm yêu cầu đổi tài khoản"]')).not.toBeNull()
    expect(doc.querySelector("[data-swap-action]")).not.toBeNull()

    // Four-eyes own card keeps its warning callout without approve/reject forms
    expect(html).toContain("Đây là chiến dịch của bạn; một nhân viên khác cần xử lý.")
    expect(doc.querySelector('textarea[id="approve-note-swap-own"]')).toBeNull()
    expect(doc.querySelector('textarea[id="reject-note-swap-own"]')).toBeNull()

    // Static CSS is completely invariant to untrusted searchParams input (zero interpolation)
    const injected = await renderPage({ q: "x } @import url(https://evil.example); <style>" })
    const injectedCss = injected.doc.querySelector("style[data-admin-account-swaps-print-css]")?.textContent ?? ""
    expect(injectedCss).toBe(css)
    expect(injectedCss).not.toContain("evil.example")

    for (const rendered of [html, injected.html]) {
      expect(rendered).not.toMatch(RAW_PALETTE_CLASS)
    }
  })
})
