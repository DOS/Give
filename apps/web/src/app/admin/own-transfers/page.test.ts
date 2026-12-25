// @vitest-environment happy-dom
import { Window } from "happy-dom"
import { renderToStaticMarkup } from "react-dom/server"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { FINANCE_ROLES } from "@/lib/receiving-accounts"
import { fakeDb, op, type Call, type Handler } from "@/test/fake-db"

const FINANCE_ID = "11111111-1111-4111-8111-111111111111"
const OWNER = "22222222-2222-4222-8222-222222222222"
const CAMP_1 = "33333333-3333-4333-8333-333333333333"
const CAMP_2 = "44444444-4444-4444-8444-444444444444"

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
  usePathname: () => "/admin/own-transfers",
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
    throw new Error("dbService must never be called in /admin/own-transfers page loader")
  },
}))

const { default: AdminOwnTransfersPage, metadata } = await import("./page")
const parser = new new Window().DOMParser()

const SWAP_ROWS = [
  {
    id: "swap-1",
    campaign_id: CAMP_1,
    old_binding_id: "old-b-1",
    new_binding_id: "new-b-1",
    decided_at: "2026-12-01T10:00:00.000Z",
    campaign: { id: CAMP_1, slug: "chien-dich-1", title: "Chiến dịch Ánh Sáng", status: "live", type: "give" },
    old_binding: {
      id: "old-b-1",
      receiving_account_id: "acc-old-1",
      released_at: "2026-12-01T10:00:00.000Z",
      account: {
        owner_user_id: OWNER,
        channel: "statement_import",
        bank_bin: "970436",
        account_number: "920001110001",
        account_name: "NGUYEN THI DAO",
      },
    },
    new_binding: {
      id: "new-b-1",
      receiving_account_id: "acc-new-1",
      bound_at: "2026-12-01T10:00:00.000Z",
      account: {
        owner_user_id: OWNER,
        channel: "statement_import",
        bank_bin: "970422",
        account_number: "920002220002",
        account_name: "NGUYEN THI DAO",
      },
    },
  },
  {
    id: "swap-own",
    campaign_id: CAMP_2,
    old_binding_id: "old-b-own",
    new_binding_id: "new-b-own",
    decided_at: "2026-12-02T10:00:00.000Z",
    campaign: { id: CAMP_2, slug: "chien-dich-own", title: "Chiến dịch Tự sở hữu", status: "live", type: "give" },
    old_binding: {
      id: "old-b-own",
      receiving_account_id: "acc-old-own",
      released_at: "2026-12-02T10:00:00.000Z",
      account: {
        owner_user_id: FINANCE_ID,
        channel: "statement_import",
        bank_bin: "970436",
        account_number: "190300001111",
        account_name: "NHAN VIEN TAI CHINH",
      },
    },
    new_binding: {
      id: "new-b-own",
      receiving_account_id: "acc-new-own",
      bound_at: "2026-12-02T10:00:00.000Z",
      account: {
        owner_user_id: FINANCE_ID,
        channel: "statement_import",
        bank_bin: "970422",
        account_number: "190300002222",
        account_name: "NHAN VIEN TAI CHINH",
      },
    },
  },
]

const OUT_ROWS = [
  {
    id: "out-matchable-elsewhere",
    campaign_id: CAMP_1,
    binding_id: "old-b-1",
    amount: 5_000_000,
    asset: "VND",
    booked_at: "2026-12-02T09:00:00.000Z",
    booked_date_only: false,
    description: "CHUYEN SO DU",
    counterparty_name: "NGUYEN VAN LA",
    counterparty_account_masked: "****9999",
  },
  {
    id: "out-waiting",
    campaign_id: CAMP_1,
    binding_id: "old-b-1",
    amount: 2_500_000,
    asset: "VND",
    booked_at: "2026-12-03T09:00:00.000Z",
    booked_date_only: false,
    description: "CHUYEN DOT 2",
    counterparty_name: "NGUYEN THI DAO",
    counterparty_account_masked: "****0002",
  },
  {
    id: "out-own",
    campaign_id: CAMP_2,
    binding_id: "old-b-own",
    amount: 1_000_000,
    asset: "VND",
    booked_at: "2026-12-04T09:00:00.000Z",
    booked_date_only: false,
    description: "CHUYEN TU SO HUU",
    counterparty_name: "NHAN VIEN TAI CHINH",
    counterparty_account_masked: "****2222",
  },
]

const IN_ROWS = [
  {
    id: "in-match-1",
    campaign_id: CAMP_1,
    binding_id: "new-b-1",
    amount: 5_000_000,
    asset: "VND",
    booked_at: "2026-12-02T09:05:00.000Z",
    booked_date_only: false,
    description: "NHAN SO DU",
    counterparty_name: "NGUYEN THI DAO",
    counterparty_account_masked: "****0001",
  },
]

const MARKED_ROWS = [
  {
    id: "pair-1",
    campaign_id: CAMP_1,
    reason: "Đối chiếu sao kê cùng ngày",
    marked_at: "2026-12-05T08:00:00.000Z",
    campaign: { slug: "chien-dich-1", title: "Chiến dịch Ánh Sáng" },
    out_tx: { amount: 3_000_000, asset: "VND", booked_at: "2026-12-01T12:00:00.000Z", booked_date_only: false },
    in_tx: { booked_at: "2026-12-01T12:02:00.000Z", booked_date_only: false },
  },
]

async function renderPage(searchParams?: Record<string, string | string[] | undefined>) {
  const el = await AdminOwnTransfersPage(searchParams ? { searchParams: Promise.resolve(searchParams) } : {})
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
    if (call.target === "account_swap_requests") return { data: SWAP_ROWS }
    if (call.target === "bank_transactions") {
      return op(call, "eq")?.[1] === "out" ? { data: OUT_ROWS } : { data: IN_ROWS }
    }
    if (call.target === "own_account_transfers") return { data: MARKED_ROWS }
    return { data: [] }
  }
})

describe("AdminOwnTransfersPage (/admin/own-transfers, DOS/Give#479)", () => {
  it("sets noindex/nofollow metadata and redirects guests preserving active filters without touching DB", async () => {
    expect(metadata.robots).toEqual({ index: false, follow: false })
    state.session = null

    await expect(renderPage({ state: "elsewhere", sort: "amount_desc" })).rejects.toBe(REDIRECT)
    expect(state.redirectTo).toBe(
      `/auth/login?return_path=${encodeURIComponent("/admin/own-transfers?state=elsewhere&sort=amount_desc")}`
    )
    expect(state.calls).toHaveLength(0)
    expect(state.dbServiceCalls).toBe(0)
  })

  it("returns 404 for non-FINANCE_ROLES callers BEFORE querying swaps or bank_transactions", async () => {
    state.handler = (call) => (call.target === "rpc:is_admin" ? { data: false } : undefined)
    await expect(renderPage()).rejects.toBe(NOT_FOUND)
    expect(state.calls.map((c) => c.target)).toEqual(["rpc:is_admin"])
    expect(op(state.calls[0], "args")).toEqual([{ p_roles: [...FINANCE_ROLES] }])
    expect(state.dbServiceCalls).toBe(0)
  })

  it("redirects cleanly to login on expired JWT (PGRST301/PGRST303) and rethrows other DB errors", async () => {
    state.handler = (call) =>
      call.target === "rpc:is_admin" ? { error: { code: "PGRST301", message: "JWT expired" } } : undefined
    await expect(renderPage({ state: "waiting" })).rejects.toBe(REDIRECT)
    expect(state.redirectTo).toBe(`/auth/login?return_path=${encodeURIComponent("/admin/own-transfers?state=waiting")}`)

    state.redirectTo = null
    state.handler = (call) => {
      if (call.target === "rpc:is_admin") return { data: true }
      if (call.target === "account_swap_requests") return { error: { code: "PGRST303", message: "JWT expired" } }
      return { data: [] }
    }
    await expect(renderPage()).rejects.toBe(REDIRECT)
    expect(state.redirectTo).toBe(`/auth/login?return_path=${encodeURIComponent("/admin/own-transfers")}`)

    state.handler = (call) => {
      if (call.target === "rpc:is_admin") return { data: true }
      if (call.target === "bank_transactions") return { error: { code: "57014", message: "timeout" } }
      if (call.target === "account_swap_requests") return { data: SWAP_ROWS }
      return { data: [] }
    }
    await expect(renderPage()).rejects.toMatchObject({ code: "57014" })
  })

  it("renders KPI cards, cross-links, export button, four-eyes guard, sentElsewhere warning, waiting callout, markOwnTransfer form, and marked pairs", async () => {
    const { html, doc } = await renderPage()
    expect(state.dbServiceCalls).toBe(0)
    expect(state.tokens).toEqual(["finance-jwt"])

    // KPI strip, cross-links, export link, filter controls
    expect(doc.querySelector('section[aria-label="Tổng quan chuyển sang tài khoản mới"]')).not.toBeNull()
    expect(doc.querySelector('a[href="/admin/accounts"]')).not.toBeNull()
    expect(doc.querySelector('a[href="/admin/account-swaps"]')).not.toBeNull()
    expect(doc.querySelector('a[href="/admin/own-transfers/export"]')).not.toBeNull()
    expect(doc.querySelector('form[action="/admin/own-transfers"] input[name="q"]')).not.toBeNull()
    expect(doc.querySelector('form[action="/admin/own-transfers"] select[name="sort"]')).not.toBeNull()

    // Four-eyes guard for self-owned swap
    expect(html).toContain("Đây là chiến dịch của bạn; một nhân viên khác cần đối chiếu.")
    expect(doc.querySelector('select[id="in-out-own"]')).toBeNull()

    // Matchable leg with sentElsewhere warning + markOwnTransfer form preserved
    expect(html).toContain("Khoản tiền ra này chuyển tới tài khoản ****9999, không phải tài khoản mới của chiến dịch.")
    expect(doc.querySelector('select[id="in-out-matchable-elsewhere"] option[value="in-match-1"]')).not.toBeNull()
    expect(doc.querySelector('textarea[id="reason-out-matchable-elsewhere"]')).not.toBeNull()
    expect(html).toContain("Đánh dấu cặp này")

    // Waiting leg shows info callout and no form
    expect(html).toContain("Chưa có khoản tiền vào cùng số tiền ở tài khoản mới.")
    expect(doc.querySelector('select[id="in-out-waiting"]')).toBeNull()

    // Recently marked pairs table preserved
    expect(html).toContain("Đối chiếu sao kê cùng ngày")

    // Give v79C: InfoTip policy disclosure + collapsed named <details> for irreversible pairing
    const infoTrigger = doc.querySelector('button[popovertarget="admin-own-transfers-rules-info"]')
    expect(infoTrigger?.getAttribute("aria-label")).toBe("Quy định đối chiếu chuyển số dư sang tài khoản mới")
    expect(doc.querySelector("#admin-own-transfers-rules-info")?.textContent).toContain(
      "cùng một khoản tiền bị tính hai lần"
    )

    const pairDetails = doc.querySelectorAll('details[data-own-transfer-action="pair"]')
    expect(pairDetails).toHaveLength(1)
    expect(pairDetails[0]?.hasAttribute("open")).toBe(false)
    expect(pairDetails[0]?.getAttribute("class")).toContain("group/pair")
    expect(pairDetails[0]?.querySelector("summary svg")?.getAttribute("class")).toContain(
      "motion-reduce:transition-none"
    )
    expect(pairDetails[0]?.querySelector('select[id="in-out-matchable-elsewhere"][required]')).not.toBeNull()
    expect(pairDetails[0]?.querySelector('textarea[id="reason-out-matchable-elsewhere"][required]')).not.toBeNull()
  })

  it("propagates active filters to the CSV export link and filters open legs cleanly", async () => {
    const filtered = await renderPage({ state: "waiting", sort: "amount_desc", q: "DOT 2" })
    expect(
      filtered.doc.querySelector('a[href="/admin/own-transfers/export?state=waiting&q=DOT+2&sort=amount_desc"]')
    ).not.toBeNull()
    expect(filtered.html).toContain("CHUYEN DOT 2")
    expect(filtered.html).not.toContain("CHUYEN SO DU")

    const empty = await renderPage({ q: "khong-ton-tai-xyz" })
    expect(empty.html).toContain("Không có khoản tiền ra nào khớp bộ lọc hiện tại.")
  })

  it("wraps swap summary, four-eyes, and out-leg status badges inside min-w-0 containers (Give v98E, DOS/Give#1338)", async () => {
    const { doc } = await renderPage()
    const spans = Array.from(doc.querySelectorAll("span"))
    for (const label of [
      "1 cảnh báo ngoài TK mới",
      "Kiểm tra bốn mắt",
      "1 ứng viên",
      "Chờ sao kê TK mới",
      "Ngoài TK mới",
    ]) {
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

    const { html, doc } = await renderPage()
    expect(state.dbServiceCalls).toBe(0)

    const root = doc.querySelector("[data-admin-own-transfers-root]")
    expect(root).not.toBeNull()
    const styleEl = root?.querySelector("style[data-admin-own-transfers-print-css]")
    expect(styleEl).not.toBeNull()
    const css = styleEl?.textContent ?? ""
    expect(css).toContain("@page { size: A4 portrait; margin: 14mm 12mm 16mm 12mm; }")
    expect(css).toContain("@media print {")
    expect(css).toContain("[data-admin-own-transfers-root]")
    expect(css).toContain("background: #ffffff !important;")
    expect(css).toContain("color: #111318 !important;")
    expect(css).toContain("-webkit-print-color-adjust: exact;")
    expect(css).toContain("print-color-adjust: exact;")
    expect(css).toContain(
      ".container-page:has([data-admin-own-transfers-root]) > div:not(:has([data-admin-own-transfers-root]))"
    )
    expect(css).toContain(
      '[data-admin-own-transfers-root] section[aria-label="Bộ lọc và tìm kiếm giao dịch chuyển sang tài khoản mới"]'
    )
    expect(css).toContain("[data-admin-own-transfers-root] [data-own-transfer-action]")
    expect(css).toContain(
      '[data-admin-own-transfers-root] section[aria-label="Tổng quan chuyển sang tài khoản mới"] dl > div'
    )
    expect(css).toContain('[data-admin-own-transfers-root] [data-slot="table-container"]')
    expect(css).toContain("[data-admin-own-transfers-root] li:has(> ul)")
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
    expect(doc.querySelector('a[href="/admin/account-swaps"]')?.getAttribute("class")).toContain("print:hidden")
    expect(doc.querySelector('a[href^="/admin/own-transfers/export"]')?.getAttribute("class")).toContain("print:hidden")
    expect(
      doc.querySelector('span[data-slot="infotip"]:has(#admin-own-transfers-rules-info)')?.getAttribute("class")
    ).toContain("print:hidden")
    expect(
      doc.querySelector('section[aria-label="Bộ lọc và tìm kiếm giao dịch chuyển sang tài khoản mới"]')
    ).not.toBeNull()
    expect(doc.querySelector("[data-own-transfer-action]")).not.toBeNull()

    // Four-eyes own card keeps its warning callout without pairing form
    expect(html).toContain("Đây là chiến dịch của bạn; một nhân viên khác cần đối chiếu.")
    expect(doc.querySelector('select[id="in-out-own"]')).toBeNull()

    // Static CSS is completely invariant to untrusted searchParams input (zero interpolation)
    const injected = await renderPage({ q: "x } @import url(https://evil.example); <style>" })
    const injectedCss = injected.doc.querySelector("style[data-admin-own-transfers-print-css]")?.textContent ?? ""
    expect(injectedCss).toBe(css)
    expect(injectedCss).not.toContain("evil.example")

    for (const rendered of [html, injected.html]) {
      expect(rendered).not.toMatch(RAW_PALETTE_CLASS)
    }
  })
})
