// @vitest-environment happy-dom
/**
 * Covers `/admin/unmatched` RSC (`AdminUnmatchedPage`, DOS/Give#138 & DOS/Give#455):
 * - Strict RBAC (`FINANCE_ROLES` -> `404` before any bank_transactions query)
 * - Expired JWT (`PGRST301`/`PGRST303`) cleanly redirects to `/auth/login?return_path=...`
 * - Fail-closed DB/RPC errors propagate to `error.tsx` (never silently swallowed into `0`)
 * - Preserves `#138` refusal reasons on unattributed transactions (with `PGRST202` graceful
 *   degradation for missing function)
 * - Honest VND-only KPIs + non-VND currency disclosure (never `"1 giao dịch · 0 ₫"`)
 * - Multi-criteria filtering, active chips, clean `"Tất cả"` reset to `/admin/unmatched`
 * - Pagination + out-of-range recovery hiding `<nav>`
 * - Role-gated admin-only `/admin/audit` link (hidden from finance-only staff)
 * - PII masking in rendered descriptions & counterparty accounts
 */
import { Window } from "happy-dom"
import { renderToStaticMarkup } from "react-dom/server"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { ADMIN_UNMATCHED_PAGE_SIZE } from "@/lib/admin-unmatched-workbench"
import { FINANCE_ROLES } from "@/lib/receiving-accounts"
import { fakeDb, op, type Call, type Handler } from "@/test/fake-db"

const FINANCE_USER = "11111111-1111-4111-8111-111111111111"
const TX_MISMATCH = "aaaaaaaa-0000-4000-8000-000000000001"
const TX_PLAIN = "aaaaaaaa-0000-4000-8000-000000000002"
const TX_ATTR_1 = "aaaaaaaa-0000-4000-8000-000000000010"
const ACCOUNT = "bbbbbbbb-0000-4000-8000-000000000001"
const REFUSED_CAMPAIGN = "cccccccc-0000-4000-8000-000000000001"
const CLOSED_CAMPAIGN = "cccccccc-0000-4000-8000-000000000002"
const BINDING = "dddddddd-0000-4000-8000-000000000001"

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
  usePathname: () => "/admin/unmatched",
}))
vi.mock("@/lib/auth/session", () => ({
  requireSession: requireSessionMock,
  getSession: vi.fn(async () => state.session),
}))
vi.mock("@/lib/supabase", () => ({ dbAs: dbAsMock }))
vi.mock("./actions", () => ({
  correctExplanation: vi.fn(async () => null),
  explainTransaction: vi.fn(async () => null),
  linkReturnedTransfer: vi.fn(async () => null),
  returnToUnmatched: vi.fn(async () => null),
}))
vi.mock("@/app/quan-ly/chien-dich/[id]/chua-khop/actions", () => ({ matchTransaction: vi.fn(async () => null) }))

const { default: AdminUnmatchedPage } = await import("./page")

function unattributedRow(id: string, providerTxId: string, extra: Record<string, unknown> = {}) {
  return {
    id,
    receiving_account_id: ACCOUNT,
    provider_tx_id: providerTxId,
    asset: "VND",
    amount: "300000",
    booked_at: "2026-11-16T02:00:00.000Z",
    booked_date_only: false,
    description: "CHUYEN TIEN",
    counterparty_name: "NGUYEN VAN A",
    counterparty_account_masked: "****1234",
    source: "statement_import",
    ...extra,
  }
}

function attributedRow(id: string, providerTxId: string, extra: Record<string, unknown> = {}) {
  return {
    id,
    campaign_id: REFUSED_CAMPAIGN,
    receiving_account_id: ACCOUNT,
    provider_tx_id: providerTxId,
    asset: "VND",
    amount: "500000",
    booked_at: "2026-11-16T04:00:00.000Z",
    booked_date_only: false,
    description: "UNG HO",
    counterparty_name: "LE VAN C",
    counterparty_account_masked: "****4321",
    source: "webhook",
    after_close: false,
    account: { owner_user_id: "99999999-9999-4999-8999-999999999999" },
    binding: { receiving_account_id: ACCOUNT },
    ...extra,
  }
}

const MISMATCH_ROW = {
  bank_transaction_id: TX_MISMATCH,
  action: "bank_transaction.account_owner_mismatch",
  campaign_id: REFUSED_CAMPAIGN,
  binding_id: BINDING,
  created_at: "2026-11-16T02:00:01.000Z",
}

function handlerWith(extra: Handler, { isAdmin = false }: { isAdmin?: boolean } = {}): Handler {
  return (call) => {
    const answer = extra(call)
    if (answer) return answer
    if (call.target === "rpc:is_admin") {
      const roles = (op(call, "args")?.[0] as { p_roles?: readonly string[] } | undefined)?.p_roles
      if (roles?.length === 1 && roles[0] === "admin") return { data: isAdmin }
      return { data: true }
    }
    if (call.target === "bank_transactions" && call.ops.some(([n, col]) => n === "is" && col === "campaign_id")) {
      return { data: [unattributedRow(TX_MISMATCH, "FT-MISMATCH"), unattributedRow(TX_PLAIN, "FT-PLAIN")], count: 2 }
    }
    if (call.target === "receiving_accounts") {
      return { data: [{ id: ACCOUNT, bank_bin: "970436", account_number: "0011012345678" }] }
    }
    return { data: [], count: 0 }
  }
}

function parseDoc(html: string) {
  const win = new Window()
  win.document.body.innerHTML = html
  return win.document
}

function unattributedSection(html: string) {
  const doc = parseDoc(html)
  const section = doc.querySelector('section[aria-labelledby="unattributed"]')
  if (!section) throw new Error("no #unattributed section")
  const rows = [...section.querySelectorAll("li")]
  const row = (providerTxId: string) => rows.find((li) => li.textContent?.includes(providerTxId))
  return { section, row }
}

beforeEach(() => {
  notFoundMock.mockClear()
  redirectMock.mockClear()
  requireSessionMock.mockClear()
  dbAsMock.mockClear()
  state.calls.length = 0
  state.session = {
    user: { id: FINANCE_USER, email: "tai.chinh@give.vn", name: "Tài chính" },
    accessToken: "finance-access-token",
  }
})

describe("AdminUnmatchedPage: RBAC, expired JWT & fail-closed security", () => {
  it("404s a signed-in user without a finance or admin role BEFORE any bank_transactions query", async () => {
    state.handler = (call) => (call.target === "rpc:is_admin" ? { data: false } : { data: [] })
    await expect(AdminUnmatchedPage()).rejects.toThrow("NEXT_NOT_FOUND")
    expect(requireSessionMock).toHaveBeenCalledWith("/admin/unmatched")
    expect(state.calls.map((c) => c.target)).toEqual(["rpc:is_admin"])
    expect(op(state.calls[0], "args")?.[0]).toEqual({ p_roles: FINANCE_ROLES })
  })

  it("redirects to /auth/login?return_path=... on expired JWT (PGRST301/PGRST303) during RBAC or data reads", async () => {
    state.handler = (call) =>
      call.target === "rpc:is_admin" ? { error: { code: "PGRST301", message: "JWT expired" } } : { data: [] }

    await expect(AdminUnmatchedPage({ searchParams: Promise.resolve({ status: "orphan" }) })).rejects.toThrow(
      "NEXT_REDIRECT:/auth/login?return_path=%2Fadmin%2Funmatched%3Fstatus%3Dorphan"
    )

    state.calls.length = 0
    state.handler = handlerWith((call) =>
      call.target === "rpc:bank_transaction_refusal_reasons"
        ? { error: { code: "PGRST303", message: "JWT expired" } }
        : undefined
    )
    await expect(AdminUnmatchedPage()).rejects.toThrow("NEXT_REDIRECT:/auth/login?return_path=%2Fadmin%2Funmatched")
  })

  it("fails closed (throws to error.tsx) on DB/RPC errors instead of silently returning 0 counts", async () => {
    state.handler = handlerWith((call) =>
      call.target === "receiving_accounts" ? { error: { code: "57014", message: "statement timeout" } } : undefined
    )
    await expect(AdminUnmatchedPage()).rejects.toMatchObject({ code: "57014" })

    state.handler = handlerWith((call) =>
      call.target === "returned_transfers" ? { error: { code: "57014", message: "timeout" } } : undefined
    )
    await expect(AdminUnmatchedPage()).rejects.toMatchObject({ code: "57014" })
  })

  it("gates the admin-only /admin/audit link so finance-only staff never see it", async () => {
    state.handler = handlerWith(() => undefined, { isAdmin: false })
    const financeHtml = renderToStaticMarkup(await AdminUnmatchedPage())
    expect(financeHtml).not.toContain('href="/admin/audit"')

    state.handler = handlerWith(() => undefined, { isAdmin: true })
    const adminHtml = renderToStaticMarkup(await AdminUnmatchedPage())
    expect(adminHtml).toContain('href="/admin/audit"')
  })
})

describe("AdminUnmatchedPage: refusal reasons of unattributed transactions (DOS/Give#138)", () => {
  it("shows the account-owner reason with a link to the refused campaign, and no reason on a row without one", async () => {
    state.handler = handlerWith((call) => {
      if (call.target === "rpc:bank_transaction_refusal_reasons") return { data: [MISMATCH_ROW] }
      if (
        call.target === "campaigns" &&
        JSON.stringify(op(call, "in")) === JSON.stringify(["id", [REFUSED_CAMPAIGN]])
      ) {
        return { data: [{ id: REFUSED_CAMPAIGN, slug: "quy-bi-tu-choi", title: "Quỹ bị từ chối", status: "live" }] }
      }
      return undefined
    })

    const { row } = unattributedSection(renderToStaticMarkup(await AdminUnmatchedPage()))

    expect(dbAsMock).toHaveBeenCalledWith("finance-access-token")
    const rpc = state.calls.filter((c) => c.target === "rpc:bank_transaction_refusal_reasons")
    expect(rpc).toHaveLength(1)
    const refusalIds = (op(rpc[0], "args")?.[0] as { p_bank_transaction_ids: string[] }).p_bank_transaction_ids
    expect(refusalIds).toHaveLength(2)
    expect(refusalIds).toEqual(expect.arrayContaining([TX_MISMATCH, TX_PLAIN]))

    const mismatch = row("FT-MISMATCH")
    expect(mismatch?.textContent).toContain("Lý do: Tài khoản nhận không thuộc người tổ chức chiến dịch.")
    const link = mismatch?.querySelector('a[href="/chien-dich/quy-bi-tu-choi"]')
    expect(link?.textContent).toBe("Quỹ bị từ chối (mở thẻ mới)")
    expect(link?.querySelector(".sr-only")?.textContent).toBe(" (mở thẻ mới)")
    expect(link?.getAttribute("target")).toBe("_blank")

    const plain = row("FT-PLAIN")
    expect(plain).toBeDefined()
    expect(plain?.textContent).not.toContain("Lý do:")
    expect(plain?.querySelector("a")).toBeNull()
  })

  it("words the after-close reason and names the campaign by id when no campaign ref row exists", async () => {
    state.handler = handlerWith((call) => {
      if (call.target === "rpc:bank_transaction_refusal_reasons") {
        return {
          data: [
            {
              bank_transaction_id: TX_PLAIN,
              action: "bank_transaction.after_close",
              campaign_id: CLOSED_CAMPAIGN,
              binding_id: null,
              created_at: "2026-11-16T02:00:01.000Z",
            },
          ],
        }
      }
      if (call.target === "campaigns") return { data: [] }
      return undefined
    })

    const { row } = unattributedSection(renderToStaticMarkup(await AdminUnmatchedPage()))

    const late = row("FT-PLAIN")
    expect(late?.textContent).toContain("Lý do: Chiến dịch đã đóng khi tiền về.")
    expect(late?.textContent).toContain(CLOSED_CAMPAIGN)
    expect(late?.querySelector("a")).toBeNull()
    expect(row("FT-MISMATCH")?.textContent).not.toContain("Lý do:")
  })

  it("shows the list without any reason or error when the database does not have bank_transaction_refusal_reasons yet (PGRST202)", async () => {
    state.handler = handlerWith((call) =>
      call.target === "rpc:bank_transaction_refusal_reasons"
        ? { error: { code: "PGRST202", message: "Could not find the function" } }
        : undefined
    )
    const consoleWarn = vi.spyOn(console, "warn").mockImplementation(() => {})

    const { section, row } = unattributedSection(renderToStaticMarkup(await AdminUnmatchedPage()))

    expect(row("FT-MISMATCH")).toBeDefined()
    expect(row("FT-PLAIN")).toBeDefined()
    expect(section.textContent).not.toContain("Lý do:")
    expect(consoleWarn).toHaveBeenCalledWith("bank_transaction_refusal_reasons unavailable", "PGRST202")
    consoleWarn.mockRestore()
  })
})

describe("AdminUnmatchedPage: Workbench 2.0 KPIs, currency honesty, filters, pagination & PII masking", () => {
  it("discloses non-VND currency honestly without '1 giao dịch · 0 ₫' contradiction and masks PII in descriptions", async () => {
    state.handler = (call) => {
      if (call.target === "rpc:is_admin") {
        const roles = (op(call, "args")?.[0] as { p_roles?: readonly string[] } | undefined)?.p_roles
        if (roles?.length === 1 && roles[0] === "admin") return { data: false }
        return { data: true }
      }
      if (call.target === "bank_transactions") {
        const isOrphan = call.ops.some(([n, col]) => n === "is" && col === "campaign_id")
        if (isOrphan) return { data: [] }
        const isNeverExplained = call.ops.some(([n, col]) => n === "is" && col === "inbound_explanations")
        if (!isNeverExplained) return { data: [] }
        return {
          data: [
            attributedRow(TX_ATTR_1, "FT-USD-1", {
              asset: "USD",
              amount: "150",
              description: "DONOR 0912345678 donor@example.com TK 0011012345678",
              counterparty_account_masked: "0011012345678",
            }),
          ],
        }
      }
      if (call.target === "receiving_accounts") {
        return { data: [{ id: ACCOUNT, bank_bin: "970436", account_number: "0011012345678" }] }
      }
      if (call.target === "campaigns") {
        return { data: [{ id: REFUSED_CAMPAIGN, slug: "quy-usd", title: "Quỹ USD", status: "live" }] }
      }
      if (call.target === "rpc:managed_campaigns") {
        return { data: [{ id: REFUSED_CAMPAIGN, organizer_id: "99999999-9999-4999-8999-999999999999" }] }
      }
      return { data: [] }
    }

    const html = renderToStaticMarkup(await AdminUnmatchedPage())
    expect(html).toContain("Có giao dịch không phải tiền tệ VND")
    expect(html).toContain("Chỉ có ngoại tệ")
    expect(html).toContain("1 GD USD (150 USD)")
    // Raw PII never rendered
    expect(html).not.toContain("0912345678")
    expect(html).not.toContain("donor@example.com")
    expect(html).not.toContain("0011012345678")
    expect(html).toContain("****5678")
    expect(html).toContain("[email]")
    // Existing mutation forms preserved
    expect(html).toContain("Khớp")
    expect(html).toContain("Không phải tiền ủng hộ? Giải trình khoản này")
  })

  it("renders clean 'Tất cả' reset to /admin/unmatched, filtered export href, pagination nav, and out-of-range guard", async () => {
    const manyOrphans = Array.from({ length: ADMIN_UNMATCHED_PAGE_SIZE + 5 }, (_, i) =>
      unattributedRow(`aaaaaaaa-0000-4000-8000-${String(i + 1).padStart(12, "0")}`, `FT-PAGE-${i + 1}`)
    )

    state.handler = handlerWith((call) => {
      if (call.target === "bank_transactions" && call.ops.some(([n, col]) => n === "is" && col === "campaign_id")) {
        return { data: manyOrphans }
      }
      return undefined
    })

    // Page 1 with filter: has clean Tất cả reset to /admin/unmatched, filtered export href, and pagination <nav>
    const page1Html = renderToStaticMarkup(
      await AdminUnmatchedPage({ searchParams: Promise.resolve({ status: "orphan", bank: "970436" }) })
    )
    const doc1 = parseDoc(page1Html)
    expect(doc1.querySelector('a[href="/admin/unmatched"]')?.textContent).toContain("Tất cả")
    expect(doc1.querySelector('a[href="/admin/unmatched/export?status=orphan&bank=970436"]')).not.toBeNull()
    const nav1 = doc1.querySelector('nav[aria-label="Phân trang đối soát giao dịch chưa khớp"]')
    expect(nav1).not.toBeNull()
    expect(nav1?.textContent).toContain("Trang 1 / 2")

    // Out-of-range page=9: hides <nav> and renders out-of-range recovery callout
    const outOfRangeHtml = renderToStaticMarkup(
      await AdminUnmatchedPage({ searchParams: Promise.resolve({ status: "orphan", page: "9" }) })
    )
    const docOor = parseDoc(outOfRangeHtml)
    expect(docOor.querySelector('nav[aria-label="Phân trang đối soát giao dịch chưa khớp"]')).toBeNull()
    expect(outOfRangeHtml).toContain("Trang không tồn tại")
    expect(docOor.querySelector('a[href="/admin/unmatched?status=orphan"]')).not.toBeNull()
  })

  it("uses InfoTip intro disclosures and named collapsible filter drawer (v80B)", async () => {
    state.handler = handlerWith(() => undefined)

    const defaultHtml = renderToStaticMarkup(await AdminUnmatchedPage())
    const defaultDoc = parseDoc(defaultHtml)

    const rulesInfo = defaultDoc.querySelector("#admin-unmatched-rules-info")
    expect(rulesInfo).not.toBeNull()
    expect(rulesInfo?.textContent).toContain("nhật ký kiểm toán")

    const orphanInfo = defaultDoc.querySelector("#admin-unmatched-orphan-info")
    expect(orphanInfo).not.toBeNull()

    const defaultFilters = defaultDoc.querySelector("details[data-unmatched-filters]")
    expect(defaultFilters).not.toBeNull()
    expect(defaultFilters?.hasAttribute("open")).toBe(false)
    expect(defaultFilters?.getAttribute("class")).toContain("group/filters")
    expect(defaultFilters?.querySelector("summary svg")?.getAttribute("class")).toContain(
      "motion-reduce:transition-none"
    )

    const activeHtml = renderToStaticMarkup(
      await AdminUnmatchedPage({ searchParams: Promise.resolve({ status: "orphan", bank: "970436" }) })
    )
    const activeDoc = parseDoc(activeHtml)
    const activeFilters = activeDoc.querySelector("details[data-unmatched-filters]")
    expect(activeFilters?.hasAttribute("open")).toBe(true)
  })

  it("emits static route-scoped A4 @page print CSS, hides interactive chrome, and preserves RBAC, four-eyes & zero raw palette (Give v99E, DOS/Give#1349)", async () => {
    const RAW_PALETTE_CLASS =
      /\b(?:bg|text|border|outline|ring)-(?:white|black|(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-\d{2,3})\b/

    state.handler = handlerWith(
      (call) => {
        if (call.target === "bank_transactions") {
          const isOrphan = call.ops.some(([n, col]) => n === "is" && col === "campaign_id")
          if (isOrphan) return { data: [unattributedRow(TX_PLAIN, "FT-PLAIN")] }
          const isNeverExplained = call.ops.some(([n, col]) => n === "is" && col === "inbound_explanations")
          if (isNeverExplained) {
            return {
              data: [
                attributedRow(TX_ATTR_1, "FT-OWN-MISMATCH", {
                  account: { owner_user_id: FINANCE_USER },
                }),
              ],
            }
          }
        }
        if (call.target === "campaigns") {
          return { data: [{ id: REFUSED_CAMPAIGN, slug: "quy-doi-soat", title: "Quỹ Đối Soát", status: "live" }] }
        }
        if (call.target === "rpc:managed_campaigns") {
          return { data: [{ id: REFUSED_CAMPAIGN, organizer_id: "99999999-9999-4999-8999-999999999999" }] }
        }
        return undefined
      },
      { isAdmin: true }
    )

    const html = renderToStaticMarkup(await AdminUnmatchedPage())
    const doc = parseDoc(html)

    const root = doc.querySelector("[data-admin-unmatched-root]")
    expect(root).not.toBeNull()
    const styleEl = root?.querySelector("style[data-admin-unmatched-print-css]")
    expect(styleEl).not.toBeNull()
    const css = styleEl?.textContent ?? ""
    expect(css).toContain("@page { size: A4 portrait; margin: 14mm 12mm 16mm 12mm; }")
    expect(css).toContain("@media print {")
    expect(css).toContain("[data-admin-unmatched-root]")
    expect(css).toContain("background: #ffffff !important;")
    expect(css).toContain("color: #111318 !important;")
    expect(css).toContain("-webkit-print-color-adjust: exact;")
    expect(css).toContain("print-color-adjust: exact;")
    expect(css).toContain(
      ".container-page:has([data-admin-unmatched-root]) > div:not(:has([data-admin-unmatched-root]))"
    )
    expect(css).toContain('[data-admin-unmatched-root] section[aria-label="Bộ lọc đối soát giao dịch chưa khớp"]')
    expect(css).toContain("[data-admin-unmatched-root] [data-unmatched-filters]")
    expect(css).toContain('[data-admin-unmatched-root] a[href^="/admin/unmatched"]')
    expect(css).toContain(
      '[data-admin-unmatched-root] section[aria-label="Tổng quan đối soát tiền chưa khớp"] dl > div'
    )
    expect(css).toContain('[data-admin-unmatched-root] [data-slot="table-container"]')
    expect(css).toContain("overflow: visible !important;")
    expect(css).toContain("display: table-header-group;")
    expect(css).toContain("display: table-footer-group;")
    expect(css).toContain("break-inside: auto !important;")
    expect(css).toContain("break-after: avoid;")
    expect(css).toContain("break-inside: avoid;")
    expect(css).not.toMatch(/ul\s*\{[^}]*break-inside:\s*avoid/)
    expect(css).not.toMatch(/table\s*\{[^}]*break-inside:\s*avoid/)

    // Interactive header links, CSV export, and InfoTip carry print:hidden
    expect(doc.querySelector('a[href^="/admin/unmatched/export"]')?.getAttribute("class")).toContain("print:hidden")
    expect(doc.querySelector('a[href="/admin/audit"]')?.getAttribute("class")).toContain("print:hidden")
    expect(
      doc.querySelector('span[data-slot="infotip"]:has(#admin-unmatched-rules-info)')?.getAttribute("class")
    ).toContain("print:hidden")
    expect(doc.querySelector('section[aria-label="Bộ lọc đối soát giao dịch chưa khớp"]')).not.toBeNull()
    expect(doc.querySelector("details[data-unmatched-filters]")).not.toBeNull()
    expect(doc.querySelector('section[aria-label="Tổng quan đối soát tiền chưa khớp"]')).not.toBeNull()

    // Owner-mismatch / four-eyes guard stays intact: renders warning callout and omits manual-match select
    expect(html).toContain("Tài khoản nhận khoản tiền này không thuộc về người tổ chức của chiến dịch")
    expect(doc.querySelector(`select[id="contribution-${TX_ATTR_1}"]`)).toBeNull()

    // Static CSS is completely invariant to untrusted searchParams input (zero interpolation)
    const injectedHtml = renderToStaticMarkup(
      await AdminUnmatchedPage({
        searchParams: Promise.resolve({
          status: "orphan",
          bank: "x } @import url(https://evil.example); <style>",
        }),
      })
    )
    const injectedDoc = parseDoc(injectedHtml)
    const injectedCss = injectedDoc.querySelector("style[data-admin-unmatched-print-css]")?.textContent ?? ""
    expect(injectedCss).toBe(css)
    expect(injectedCss).not.toContain("evil.example")

    for (const rendered of [html, injectedHtml]) {
      expect(rendered).not.toMatch(RAW_PALETTE_CLASS)
    }
  })

  it("mounts PrintUnmatchedAdminButton beside Tải CSV and renders zero-PII data-print-active-filters across filtered, sort-only, forged, unfiltered, and empty states (Give v133C, DOS/Give#1751)", async () => {
    const RAW_PALETTE_CLASS =
      /\b(?:bg|text|border|outline|ring)-(?:white|black|(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-\d{2,3})\b/
    const UNKNOWN_ACCOUNT = "bbbbbbbb-9999-4999-8999-999999999999"

    state.handler = handlerWith(() => undefined, { isAdmin: false })

    // 1. Filtered populated view (all 7 filter fields + non-default sort)
    const filteredHtml = renderToStaticMarkup(
      await AdminUnmatchedPage({
        searchParams: Promise.resolve({
          status: "orphan",
          bank: "970436",
          account: ACCOUNT,
          min_amount: "100000",
          max_amount: "500000",
          date_from: "2026-11-01",
          date_to: "2026-11-30",
          sort: "amount_desc",
        }),
      })
    )
    const filteredDoc = parseDoc(filteredHtml)

    const printBtn = filteredDoc.querySelector("header button[data-print-unmatched-admin-button]")
    const csvLink = filteredDoc.querySelector('header a[href^="/admin/unmatched/export"]')
    expect(printBtn).not.toBeNull()
    expect(csvLink).not.toBeNull()
    expect(printBtn?.parentElement).toBe(csvLink?.parentElement)
    expect(printBtn?.nextElementSibling).toBe(csvLink)
    expect(csvLink?.getAttribute("class")).toContain("min-h-11")
    expect(printBtn?.getAttribute("type")).toBe("button")
    expect(printBtn?.getAttribute("aria-label")).toBe("In / Lưu PDF hàng chờ giao dịch chưa khớp")
    expect(printBtn?.textContent).toBe("In / Lưu PDF")
    expect((printBtn?.getAttribute("class") ?? "").split(/\s+/)).toEqual(
      expect.arrayContaining(["btn-secondary", "min-h-11", "print:hidden", "[&_svg]:shrink-0"])
    )
    expect(printBtn?.querySelector("svg")?.getAttribute("aria-hidden")).toBe("true")

    const summaryEl = filteredDoc.querySelector("p[data-print-active-filters]")
    expect(summaryEl).not.toBeNull()
    expect((summaryEl?.getAttribute("class") ?? "").split(/\s+/)).toEqual(
      expect.arrayContaining(["hidden", "text-sm", "break-words", "text-muted", "tabular-nums", "print:block"])
    )
    expect(summaryEl?.closest(".print\\:hidden")).toBeNull()
    expect(summaryEl?.closest('section[aria-label="Bộ lọc đối soát giao dịch chưa khớp"]')).toBeNull()
    expect(filteredDoc.querySelector("style[data-admin-unmatched-print-css]")?.textContent ?? "").not.toContain(
      "data-print-active-filters"
    )
    const summaryText = summaryEl?.textContent ?? ""
    expect(summaryText).toContain("Đang lọc (7):")
    expect(summaryText).toContain("Trạng thái: Ngoài chiến dịch")
    expect(summaryText).toContain("Ngân hàng: Vietcombank")
    expect(summaryText).toContain("Tài khoản: Vietcombank · •••• 5678")
    expect(summaryText).toContain("Từ: 100.000")
    expect(summaryText).toContain("Đến: 500.000")
    expect(summaryText).toContain("Từ ngày: 2026-11-01")
    expect(summaryText).toContain("Đến ngày: 2026-11-30")
    expect(summaryText).toContain("Sắp xếp: Số tiền lớn nhất (VND)")
    expect(summaryText).not.toContain("0011012345678")
    expect(summaryText).not.toContain("\u2014")
    expect(filteredHtml).not.toContain("0011012345678")

    // 2. Unknown account UUID renders 8-char prefix only (never full UUID)
    const unknownAccHtml = renderToStaticMarkup(
      await AdminUnmatchedPage({ searchParams: Promise.resolve({ account: UNKNOWN_ACCOUNT }) })
    )
    const unknownAccSummary = parseDoc(unknownAccHtml).querySelector("p[data-print-active-filters]")?.textContent ?? ""
    expect(unknownAccSummary).toContain(`Đang lọc (1): Tài khoản: ${UNKNOWN_ACCOUNT.slice(0, 8)}`)
    expect(unknownAccSummary).not.toContain(UNKNOWN_ACCOUNT)

    // 3. Sort-only view prints non-default sort order without fabricating a filter count
    const sortOnlyHtml = renderToStaticMarkup(
      await AdminUnmatchedPage({ searchParams: Promise.resolve({ sort: "amount_asc" }) })
    )
    const sortOnlySummary = parseDoc(sortOnlyHtml).querySelector("p[data-print-active-filters]")?.textContent ?? ""
    expect(sortOnlySummary).toBe("Sắp xếp: Số tiền nhỏ nhất (VND)")

    // 4. Forged/PII query params (including ignored q) fall back to defaults and never leak PII
    const forgedHtml = renderToStaticMarkup(
      await AdminUnmatchedPage({
        searchParams: Promise.resolve({
          status: "0912345678",
          bank: "bogus",
          account: "0011012345678",
          min_amount: "not-a-number",
          max_amount: "-100",
          date_from: "2026-02-31",
          date_to: "bad-date",
          sort: "bogus",
          q: "0987654321 secret@example.com",
        }),
      })
    )
    const forgedDoc = parseDoc(forgedHtml)
    expect(forgedDoc.querySelector("header button[data-print-unmatched-admin-button]")).not.toBeNull()
    expect(forgedDoc.querySelector("p[data-print-active-filters]")).toBeNull()
    expect(forgedHtml).not.toContain("0912345678")
    expect(forgedHtml).not.toContain("0987654321")
    expect(forgedHtml).not.toContain("secret@example.com")
    expect(forgedHtml).not.toContain("0011012345678")

    // 5. Unfiltered view (including admin staff) mounts PrintUnmatchedAdminButton and omits data-print-active-filters
    state.handler = handlerWith(() => undefined, { isAdmin: true })
    const unfilteredHtml = renderToStaticMarkup(await AdminUnmatchedPage())
    const unfilteredDoc = parseDoc(unfilteredHtml)
    expect(unfilteredDoc.querySelector("header button[data-print-unmatched-admin-button]")).not.toBeNull()
    expect(unfilteredDoc.querySelector('header a[href="/admin/audit"]')).not.toBeNull()
    expect(unfilteredDoc.querySelector('header a[href="/admin/audit"]')?.getAttribute("class")).toContain("min-h-11")
    expect(unfilteredDoc.querySelector("p[data-print-active-filters]")).toBeNull()

    // 6. Empty queue: filtered keeps summary; unfiltered omits summary
    state.handler = handlerWith((call) => {
      if (call.target === "bank_transactions") return { data: [], count: 0 }
      return undefined
    })
    const emptyFilteredHtml = renderToStaticMarkup(
      await AdminUnmatchedPage({ searchParams: Promise.resolve({ status: "orphan" }) })
    )
    const emptyFilteredDoc = parseDoc(emptyFilteredHtml)
    expect(emptyFilteredDoc.querySelector("header button[data-print-unmatched-admin-button]")).not.toBeNull()
    expect(emptyFilteredDoc.querySelector("p[data-print-active-filters]")?.textContent).toBe(
      "Đang lọc (1): Trạng thái: Ngoài chiến dịch"
    )

    const emptyUnfilteredHtml = renderToStaticMarkup(await AdminUnmatchedPage())
    const emptyUnfilteredDoc = parseDoc(emptyUnfilteredHtml)
    expect(emptyUnfilteredDoc.querySelector("header button[data-print-unmatched-admin-button]")).not.toBeNull()
    expect(emptyUnfilteredDoc.querySelector("p[data-print-active-filters]")).toBeNull()
    expect(emptyUnfilteredDoc.querySelector("p[data-admin-unmatched-print-range]")).toBeNull()

    // 7. Multi-page queue emits print-only page range without leaking into data-print-active-filters when unfiltered
    const manyOrphans = Array.from({ length: ADMIN_UNMATCHED_PAGE_SIZE + 5 }, (_, i) =>
      unattributedRow(`aaaaaaaa-0000-4000-8000-${String(i + 1).padStart(12, "0")}`, `FT-PRINT-${i + 1}`)
    )
    state.handler = handlerWith((call) => {
      if (call.target === "bank_transactions" && call.ops.some(([n, col]) => n === "is" && col === "campaign_id")) {
        return { data: manyOrphans }
      }
      return undefined
    })
    const multiPageHtml = renderToStaticMarkup(
      await AdminUnmatchedPage({ searchParams: Promise.resolve({ page: "2" }) })
    )
    const multiPageDoc = parseDoc(multiPageHtml)
    expect(multiPageDoc.querySelector("p[data-print-active-filters]")).toBeNull()
    const printRangeEl = multiPageDoc.querySelector("p[data-admin-unmatched-print-range]")
    expect(printRangeEl).not.toBeNull()
    expect((printRangeEl?.getAttribute("class") ?? "").split(/\s+/)).toEqual(
      expect.arrayContaining(["hidden", "text-sm", "text-muted", "tabular-nums", "print:block"])
    )
    expect(printRangeEl?.textContent).toBe("Trang 2 / 2 · 30 giao dịch")

    // Out-of-range page hides print range indicator
    const oorHtml = renderToStaticMarkup(await AdminUnmatchedPage({ searchParams: Promise.resolve({ page: "9" }) }))
    expect(parseDoc(oorHtml).querySelector("p[data-admin-unmatched-print-range]")).toBeNull()

    for (const rendered of [
      filteredHtml,
      unknownAccHtml,
      sortOnlyHtml,
      forgedHtml,
      unfilteredHtml,
      emptyFilteredHtml,
      emptyUnfilteredHtml,
      multiPageHtml,
      oorHtml,
    ]) {
      expect(rendered).not.toMatch(RAW_PALETTE_CLASS)
    }
  })
})
