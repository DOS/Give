// @vitest-environment happy-dom
import { Window } from "happy-dom"
import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { buildAdminAccountsWorkbench, parseAdminAccountsFilters } from "@/lib/admin-accounts-workbench"
import { FINANCE_ROLES, type AccountForReview } from "@/lib/receiving-accounts"
import { fakeDb, op, type Call, type Handler } from "@/test/fake-db"

import { AccountGovernanceCard } from "./AccountGovernanceCard"
import { AdminAccountsWorkbench } from "./AdminAccountsWorkbench"

const FINANCE_ID = "11111111-1111-4111-8111-111111111111"
const ORG_1 = "22222222-2222-4222-8222-222222222222"
const ORG_2 = "33333333-3333-4333-8333-333333333333"
const CAMP_1 = "44444444-4444-4444-8444-444444444444"
const ACC_READY = "55555555-5555-4555-8555-555555555555"
const ACC_BLOCKED = "66666666-6666-4666-8666-666666666666"
const ACC_OWN = "77777777-7777-4777-8777-777777777777"
const ACC_VERIFIED = "88888888-8888-4888-8888-888888888888"
const ACC_REJECTED = "99999999-9999-4999-8999-999999999999"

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
    throw new Error("dbService must never be called in /admin/accounts page loader")
  },
}))

const { default: AdminAccountsPage, metadata } = await import("./page")
const parser = new new Window().DOMParser()

const PENDING_FIXTURES: AccountForReview[] = [
  {
    id: ACC_READY,
    owner_user_id: ORG_1,
    channel: "statement_import",
    bank_bin: "970436",
    account_number: "0011012345678",
    account_name: "NGUYEN THI DAO",
    account_kind: "transparent_charity",
    public_statement_url: "https://vcbdigibank.vietcombank.com.vn/sao-ke/001",
    verification_status: "pending",
    verification_code: "XM-READY-1234",
    review_note: null,
    verified_at: null,
    created_at: "2026-12-01T10:00:00.000Z",
    updated_at: "2026-12-01T10:00:00.000Z",
    bindings: [],
    organizer: {
      user_id: ORG_1,
      kind: "individual",
      legal_name: "Nguyễn Thị Đào",
      display_name: "Quỹ Ánh Sáng",
      phone: "0909111222",
      verification_status: "verified",
    },
  },
  {
    id: ACC_BLOCKED,
    owner_user_id: ORG_2,
    channel: "statement_import",
    bank_bin: "970418",
    account_number: "123456789012",
    account_name: "TEN KHONG TRUNG",
    account_kind: "standard",
    public_statement_url: null,
    verification_status: "pending",
    verification_code: "XM-BLOCK-5678",
    review_note: null,
    verified_at: null,
    created_at: "2026-12-03T10:00:00.000Z",
    updated_at: "2026-12-03T10:00:00.000Z",
    bindings: [],
    organizer: {
      user_id: ORG_2,
      kind: "individual",
      legal_name: "Trần Văn Bình",
      display_name: "Trần Bình",
      phone: null,
      verification_status: "verified",
    },
  },
  {
    id: ACC_OWN,
    owner_user_id: FINANCE_ID,
    channel: "statement_import",
    bank_bin: "970407",
    account_number: "1903000111222",
    account_name: "NHAN VIEN TAI CHINH",
    account_kind: "standard",
    public_statement_url: null,
    verification_status: "pending",
    verification_code: "XM-OWN-9999",
    review_note: null,
    verified_at: null,
    created_at: "2026-12-04T10:00:00.000Z",
    updated_at: "2026-12-04T10:00:00.000Z",
    bindings: [],
    organizer: {
      user_id: FINANCE_ID,
      kind: "individual",
      legal_name: "Nhân viên Tài chính",
      display_name: "Nhân viên Tài chính",
      phone: null,
      verification_status: "verified",
    },
  },
]

const REVIEWED_FIXTURES: AccountForReview[] = [
  {
    id: ACC_VERIFIED,
    owner_user_id: ORG_1,
    channel: "statement_import",
    bank_bin: "970422",
    account_number: "888899990001",
    account_name: "NGUYEN THI DAO",
    account_kind: "transparent_charity",
    public_statement_url: null,
    verification_status: "verified",
    verification_code: "XM-DONE-0001",
    review_note: null,
    verified_at: "2026-12-02T09:00:00.000Z",
    created_at: "2026-12-01T08:00:00.000Z",
    updated_at: "2026-12-02T09:00:00.000Z",
    bindings: [{ id: "bind-1", campaign_id: CAMP_1, bound_at: "2026-12-02T10:00:00.000Z", released_at: null }],
    organizer: {
      user_id: ORG_1,
      kind: "individual",
      legal_name: "Nguyễn Thị Đào",
      display_name: "Quỹ Ánh Sáng",
      phone: null,
      verification_status: "verified",
    },
  },
  {
    id: ACC_REJECTED,
    owner_user_id: ORG_2,
    channel: "statement_import",
    bank_bin: "970415",
    account_number: "105000123456",
    account_name: "TRAN VAN BINH",
    account_kind: "standard",
    public_statement_url: null,
    verification_status: "rejected",
    verification_code: "XM-REJ-0002",
    review_note: "Không thấy giao dịch xác minh",
    verified_at: null,
    created_at: "2026-12-01T07:00:00.000Z",
    updated_at: "2026-12-02T08:00:00.000Z",
    bindings: [],
    organizer: {
      user_id: ORG_2,
      kind: "individual",
      legal_name: "Trần Văn Bình",
      display_name: "Trần Bình",
      phone: null,
      verification_status: "verified",
    },
  },
]

async function renderPage(searchParams?: Record<string, string | string[] | undefined>) {
  const el = await AdminAccountsPage(searchParams ? { searchParams: Promise.resolve(searchParams) } : {})
  const html = renderToStaticMarkup(el)
  return { html, doc: parser.parseFromString(html, "text/html") }
}

beforeEach(() => {
  state.session = {
    user: { id: FINANCE_ID, email: "finance@dos.me", name: "Nhân viên Tài chính" },
    accessToken: "finance-jwt",
  }
  state.redirectTo = null
  state.calls.length = 0
  state.tokens.length = 0
  state.dbServiceCalls = 0
  state.handler = (call) => {
    if (call.target === "rpc:is_admin") return { data: true }
    if (call.target === "receiving_accounts") {
      const eqArgs = op(call, "eq")
      if (eqArgs && eqArgs[0] === "verification_status" && eqArgs[1] === "pending") {
        return { data: PENDING_FIXTURES }
      }
      return { data: REVIEWED_FIXTURES }
    }
    if (call.target === "campaigns") {
      return {
        data: [{ id: CAMP_1, slug: "nuoi-em-vung-cao", title: "Nuôi Em Vùng Cao", status: "live" }],
      }
    }
    return { data: [] }
  }
})

describe("AdminAccountsPage (/admin/accounts, DOS/Give#466)", () => {
  it("sets noindex/nofollow metadata and redirects guests preserving active filters without touching DB", async () => {
    expect(metadata.robots).toEqual({ index: false, follow: false })
    state.session = null

    await expect(renderPage({ status: "ready", q: "Vietcombank" })).rejects.toBe(REDIRECT)
    expect(state.redirectTo).toBe(
      `/auth/login?return_path=${encodeURIComponent("/admin/accounts?status=ready&q=Vietcombank")}`
    )
    expect(state.calls).toHaveLength(0)
    expect(state.dbServiceCalls).toBe(0)
  })

  it("returns 404 for non-finance/non-admin callers BEFORE querying receiving_accounts", async () => {
    state.handler = (call) => {
      if (call.target === "rpc:is_admin") return { data: false }
      return undefined
    }

    await expect(renderPage()).rejects.toBe(NOT_FOUND)
    expect(state.calls.map((c) => c.target)).toEqual(["rpc:is_admin"])
    expect(op(state.calls[0], "args")).toEqual([{ p_roles: [...FINANCE_ROLES] }])
    expect(state.dbServiceCalls).toBe(0)
  })

  it("redirects cleanly to login when JWT is rejected (PGRST301/PGRST303) and rethrows other DB errors", async () => {
    state.handler = (call) => {
      if (call.target === "rpc:is_admin") return { error: { code: "PGRST301", message: "JWT expired" } }
      return undefined
    }
    await expect(renderPage({ status: "blocked" })).rejects.toBe(REDIRECT)
    expect(state.redirectTo).toBe(`/auth/login?return_path=${encodeURIComponent("/admin/accounts?status=blocked")}`)

    state.redirectTo = null
    state.handler = (call) => {
      if (call.target === "rpc:is_admin") return { data: true }
      if (call.target === "receiving_accounts") return { error: { code: "PGRST303", message: "JWT expired" } }
      return { data: [] }
    }
    await expect(renderPage()).rejects.toBe(REDIRECT)
    expect(state.redirectTo).toBe(`/auth/login?return_path=${encodeURIComponent("/admin/accounts")}`)

    state.handler = (call) => {
      if (call.target === "rpc:is_admin") return { data: true }
      if (call.target === "receiving_accounts") return { error: { code: "57014", message: "statement timeout" } }
      return { data: [] }
    }
    await expect(renderPage()).rejects.toMatchObject({ code: "57014" })
  })

  it("declutters intro + KPI boxes, collapses advanced filters when <= 5 items, preserves four-eyes & reviewAccount disclosures, and renames AI trigger (DOS/Give#466, #1026)", async () => {
    const { html, doc } = await renderPage()

    expect(state.dbServiceCalls).toBe(0)
    expect(state.tokens).toEqual(["finance-jwt"])

    // Quick cross-link to /admin/account-swaps and CSV export link
    expect(doc.querySelector('a[href="/admin/account-swaps"]')).not.toBeNull()
    expect(doc.querySelector('a[href="/admin/accounts/export"]')).not.toBeNull()

    // Crisp 1-line intro + InfoTip holding detailed verification rule & audit note
    expect(html).toContain("Đối chiếu giao dịch thử")
    const introInfoPopover = doc.querySelector("#admin-accounts-rules-info")
    expect(introInfoPopover).not.toBeNull()
    expect(introInfoPopover?.textContent).toContain("nhật ký kiểm toán")

    // Duplicate 4-box KPI strip removed; status filter chips remain with counts
    expect(doc.querySelector('section[aria-label="Tổng quan xác minh tài khoản nhận"]')).toBeNull()
    expect(doc.querySelector('[aria-label="Lọc nhanh theo trạng thái xác minh"]')?.textContent).toContain("Tất cả (5)")

    // Advanced search/kind/sort form collapsed by default when totalCount <= 5 and no secondary filter is active
    const advancedDetails = doc.querySelector("details[data-advanced-filters]")!
    expect(advancedDetails).not.toBeNull()
    expect(advancedDetails.hasAttribute("open")).toBe(false)
    expect(advancedDetails.querySelector("summary")?.textContent).toContain("Tìm kiếm & lọc nâng cao")
    expect(advancedDetails.querySelector('form[action="/admin/accounts"] input[name="q"]')).not.toBeNull()
    expect(advancedDetails.querySelector('form[action="/admin/accounts"] select[name="kind"]')).not.toBeNull()
    expect(advancedDetails.querySelector('form[action="/admin/accounts"] select[name="sort"]')).not.toBeNull()
    expect(advancedDetails.querySelector('form[action="/admin/accounts"] a[href="/admin/accounts"]')).toBeNull()

    // Raw BIN subtitle removed; clean labels + InfoTip used
    expect(html).not.toContain("BIN 9704")
    expect(html).not.toContain("Tên chủ tài khoản (người tổ chức khai)")
    expect(html).not.toContain("Sao kê công khai (người tổ chức cung cấp")
    expect(html).toContain("Chủ tài khoản")
    expect(html).toContain("Link sao kê")
    expect(html).toContain("vcbdigibank.vietcombank.com.vn")

    // 3-check visual strip for pending accounts
    const checklists = Array.from(doc.querySelectorAll("[data-verification-checklist]"))
    expect(checklists).toHaveLength(3)
    expect(checklists[0]!.textContent).toContain("10.000")
    expect(checklists[0]!.textContent).toContain("XM-READY-1234")
    expect(checklists[0]!.textContent).toContain("Khớp tên")
    expect(checklists[1]!.textContent).toContain("Chưa khớp tên")

    // Four-eyes guard preserved for self-owned account (ACC_OWN)
    expect(html).toContain("Đây là tài khoản của bạn; một nhân viên khác cần xử lý.")
    expect(doc.querySelector(`input[id="sender-${ACC_OWN}"]`)).toBeNull()
    expect(doc.querySelector(`textarea[id="reason-${ACC_OWN}"]`)).toBeNull()

    // Ready-to-verify form collapsed inside <details> with expected_code, sender_name, evidence preserved
    const verifyDetails = doc.querySelector(`details[data-account-action="verify"]`)!
    expect(verifyDetails).not.toBeNull()
    expect(verifyDetails.hasAttribute("open")).toBe(false)
    expect(verifyDetails.querySelector("summary")?.textContent).toContain("Xác minh tài khoản")
    expect(doc.querySelector(`input[id="sender-${ACC_READY}"]`)).not.toBeNull()
    expect(doc.querySelector(`textarea[id="evidence-${ACC_READY}"]`)).not.toBeNull()
    expect(doc.querySelector(`input[name="expected_code"][value="XM-READY-1234"]`)).not.toBeNull()

    // Blocked pending (name mismatch, organizer verified) shows verifyBlocked warning WITHOUT /admin#organizers link, still allows collapsed reject disclosure
    expect(html).toContain("Chưa xác minh được:")
    expect(doc.querySelector('a[href="/admin#organizers"]')).toBeNull()
    expect(doc.querySelector(`input[id="sender-${ACC_BLOCKED}"]`)).toBeNull()
    const rejectDetails = doc.querySelector(`details[data-account-action="rejected"]`)!
    expect(rejectDetails).not.toBeNull()
    expect(rejectDetails.hasAttribute("open")).toBe(false)
    expect(doc.querySelector(`textarea[id="reason-${ACC_BLOCKED}"]`)).not.toBeNull()

    // Verified account shows bound campaign & collapsed disable disclosure; rejected account shows reopen form
    expect(html).toContain("Nuôi Em Vùng Cao")
    const disableDetails = doc.querySelector(`details[data-account-action="disabled"]`)!
    expect(disableDetails).not.toBeNull()
    expect(disableDetails.hasAttribute("open")).toBe(false)
    expect(doc.querySelector(`textarea[id="reason-${ACC_VERIFIED}"]`)).not.toBeNull()
    expect(html).toContain("Mở lại để xác minh")

    // Inline AI screening trigger renamed to "Kiểm tra AI"
    const readyAiLink = doc.querySelector(`a[href="/admin/ai-screening?accountId=${ACC_READY}"]`)!
    expect(readyAiLink).not.toBeNull()
    expect(readyAiLink.textContent).toContain("Kiểm tra AI")
    expect(readyAiLink.textContent).not.toContain("Thẩm định AI / DOSafe")
    expect(readyAiLink.className).toContain("min-h-11")
    expect(readyAiLink.className).not.toContain("btn-primary")
    expect(doc.querySelector(`a[href="/admin/ai-screening?accountId=${ACC_BLOCKED}"]`)).not.toBeNull()
    expect(doc.querySelector(`a[href="/admin/ai-screening?accountId=${ACC_VERIFIED}"]`)).not.toBeNull()
  })

  it("renders 1-click /admin#organizers deep-link when organizer verification blocks account verification, and caps wait badge to pendingWaitDays >= 3 (DOS/Give#1026)", async () => {
    const recentIso = new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString()
    const staleIso = new Date(Date.now() - 5 * 86_400_000).toISOString()

    state.handler = (call) => {
      if (call.target === "rpc:is_admin") return { data: true }
      if (call.target === "receiving_accounts") {
        const eqArgs = op(call, "eq")
        if (eqArgs && eqArgs[0] === "verification_status" && eqArgs[1] === "pending") {
          return {
            data: [
              {
                ...PENDING_FIXTURES[0]!,
                id: ACC_READY,
                created_at: recentIso,
                updated_at: recentIso,
                organizer: {
                  ...PENDING_FIXTURES[0]!.organizer!,
                  verification_status: "unverified",
                },
              },
              {
                ...PENDING_FIXTURES[1]!,
                id: ACC_BLOCKED,
                account_name: "TRAN VAN BINH",
                created_at: staleIso,
                updated_at: staleIso,
              },
            ],
          }
        }
        return { data: [] }
      }
      return { data: [] }
    }

    const { doc, html } = await renderPage()
    const organizerLink = doc.querySelector('a[href="/admin#organizers"]')
    expect(organizerLink).not.toBeNull()
    expect(organizerLink?.textContent).toContain("Mở hồ sơ người tổ chức để duyệt →")
    expect(organizerLink?.className).toContain("min-h-11")

    // Recent (< 3 days) pending card does NOT show wait badge; 5-day card shows "Chờ 5 ngày"
    expect(html).not.toContain("Mới khai báo hôm nay")
    expect(html).not.toContain("Kiểm tra bốn mắt")
    expect(html).not.toContain("Sẵn sàng xác minh</span>")
    expect(html).toContain("Chờ 5 ngày")

    // Finance-only staff (no moderation role) does NOT get a redirect-bouncing /admin#organizers link
    state.handler = (call) => {
      if (call.target === "rpc:is_admin") {
        const roles = (op(call, "args")?.[0] as { p_roles?: readonly string[] } | undefined)?.p_roles ?? []
        return { data: roles.includes("finance") }
      }
      if (call.target === "receiving_accounts") {
        const eqArgs = op(call, "eq")
        if (eqArgs && eqArgs[0] === "verification_status" && eqArgs[1] === "pending") {
          return {
            data: [
              {
                ...PENDING_FIXTURES[0]!,
                id: ACC_READY,
                created_at: recentIso,
                updated_at: recentIso,
                organizer: {
                  ...PENDING_FIXTURES[0]!.organizer!,
                  verification_status: "unverified",
                },
              },
            ],
          }
        }
        return { data: [] }
      }
      return { data: [] }
    }

    const financeOnly = await renderPage()
    expect(financeOnly.doc.querySelector('a[href="/admin#organizers"]')).toBeNull()
    expect(financeOnly.html).toContain("Cần kiểm duyệt viên hoặc quản trị viên duyệt hồ sơ người tổ chức trước.")
  })

  it("auto-opens advanced filters when secondary filters are active or totalCount > 5, and removes duplicate reset button inside form (DOS/Give#1026)", async () => {
    // Active secondary filter opens <details>
    const withQuery = await renderPage({ q: "Vietcombank" })
    expect(withQuery.doc.querySelector("details[data-advanced-filters]")?.hasAttribute("open")).toBe(true)
    expect(withQuery.doc.querySelector('form[action="/admin/accounts"] a[href="/admin/accounts"]')).toBeNull()
    expect(withQuery.doc.querySelector('[aria-label="Bộ lọc đang áp dụng"] a[href="/admin/accounts"]')).not.toBeNull()

    // Status-only filter with <= 5 items keeps <details> collapsed
    const statusOnly = await renderPage({ status: "pending" })
    expect(statusOnly.doc.querySelector("details[data-advanced-filters]")?.hasAttribute("open")).toBe(false)

    // > 5 total accounts auto-opens <details>
    state.handler = (call) => {
      if (call.target === "rpc:is_admin") return { data: true }
      if (call.target === "receiving_accounts") {
        const eqArgs = op(call, "eq")
        if (eqArgs && eqArgs[0] === "verification_status" && eqArgs[1] === "pending") {
          return {
            data: [
              ...PENDING_FIXTURES,
              {
                ...PENDING_FIXTURES[0]!,
                id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
                account_number: "999900001111",
              },
            ],
          }
        }
        return { data: REVIEWED_FIXTURES }
      }
      return { data: [] }
    }
    const overFive = await renderPage()
    expect(overFive.doc.querySelector("details[data-advanced-filters]")?.hasAttribute("open")).toBe(true)
  })

  it("propagates active filters to the CSV export link and shows clear-filters empty state when nothing matches", async () => {
    const filtered = await renderPage({ status: "ready", kind: "transparent_charity", q: "0011012345678" })
    expect(
      filtered.doc.querySelector(
        'a[href="/admin/accounts/export?status=ready&kind=transparent_charity&q=0011012345678"]'
      )
    ).not.toBeNull()
    expect(filtered.html).toContain("0011012345678")
    expect(filtered.html).not.toContain("123456789012")

    const empty = await renderPage({ q: "khong-ton-tai-nao" })
    expect(empty.html).toContain("Không có tài khoản nào khớp bộ lọc hiện tại.")
    expect(empty.doc.querySelector('a[href="/admin/accounts"]')).not.toBeNull()
  })

  it("defaults canModerate to false (fail-closed) in AdminAccountsWorkbench and AccountGovernanceCard when omitted (DOS/Give#1039)", () => {
    const unverifiedOrgAccount: AccountForReview = {
      ...PENDING_FIXTURES[0]!,
      organizer: {
        ...PENDING_FIXTURES[0]!.organizer!,
        verification_status: "unverified",
      },
    }
    const wb = buildAdminAccountsWorkbench({
      pending: [unverifiedOrgAccount],
      reviewed: [],
      refs: new Map(),
      selfId: FINANCE_ID,
    })

    const workbenchHtml = renderToStaticMarkup(
      createElement(AdminAccountsWorkbench, {
        workbench: wb,
        filteredItems: wb.items,
        filters: parseAdminAccountsFilters({}),
      })
    )
    const workbenchDoc = parser.parseFromString(workbenchHtml, "text/html")
    expect(workbenchDoc.querySelector('a[href="/admin#organizers"]')).toBeNull()
    expect(workbenchHtml).toContain("Cần kiểm duyệt viên hoặc quản trị viên duyệt hồ sơ người tổ chức trước.")

    const cardHtml = renderToStaticMarkup(createElement(AccountGovernanceCard, { item: wb.items[0]! }))
    const cardDoc = parser.parseFromString(cardHtml, "text/html")
    expect(cardDoc.querySelector('a[href="/admin#organizers"]')).toBeNull()
    expect(cardHtml).toContain("Cần kiểm duyệt viên hoặc quản trị viên duyệt hồ sơ người tổ chức trước.")
  })

  it("emits static route-scoped A4 @page print CSS, hides interactive chrome, and preserves four-eyes & zero raw palette (Give v99E, DOS/Give#1349)", async () => {
    const RAW_PALETTE_CLASS =
      /\b(?:bg|text|border|outline|ring)-(?:white|black|(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-\d{2,3})\b/

    const { html, doc } = await renderPage()
    expect(state.dbServiceCalls).toBe(0)

    const root = doc.querySelector("[data-admin-accounts-root]")
    expect(root).not.toBeNull()
    const styleEl = root?.querySelector("style[data-admin-accounts-print-css]")
    expect(styleEl).not.toBeNull()
    const css = styleEl?.textContent ?? ""
    expect(css).toContain("@page { size: A4 portrait; margin: 14mm 12mm 16mm 12mm; }")
    expect(css).toContain("@media print {")
    expect(css).toContain("[data-admin-accounts-root]")
    expect(css).toContain("background: #ffffff !important;")
    expect(css).toContain("color: #111318 !important;")
    expect(css).toContain("-webkit-print-color-adjust: exact;")
    expect(css).toContain("print-color-adjust: exact;")
    expect(css).toContain(".container-page:has([data-admin-accounts-root]) > div:not(:has([data-admin-accounts-root]))")
    expect(css).toContain('[data-admin-accounts-root] search[aria-label="Bộ lọc và tìm kiếm tài khoản nhận"]')
    expect(css).toContain("[data-admin-accounts-root] [data-account-action]")
    expect(css).toContain('[data-admin-accounts-root] a[href^="/admin/ai-screening"]')
    expect(css).toContain('[data-admin-accounts-root] [data-slot="table-container"]')
    expect(css).toContain("overflow: visible !important;")
    expect(css).toContain("display: table-header-group;")
    expect(css).toContain("display: table-footer-group;")
    expect(css).toContain("break-inside: auto !important;")
    expect(css).toContain("break-after: avoid;")
    expect(css).toContain("break-inside: avoid;")
    expect(css).not.toMatch(/ul\s*\{[^}]*break-inside:\s*avoid/)
    expect(css).not.toMatch(/table\s*\{[^}]*break-inside:\s*avoid/)

    // Interactive header cross-link, CSV export link, and InfoTip carry print:hidden
    expect(doc.querySelector('a[href="/admin/account-swaps"]')?.getAttribute("class")).toContain("print:hidden")
    expect(doc.querySelector('a[href^="/admin/accounts/export"]')?.getAttribute("class")).toContain("print:hidden")
    expect(
      doc.querySelector('span[data-slot="infotip"]:has(#admin-accounts-rules-info)')?.getAttribute("class")
    ).toContain("print:hidden")
    expect(doc.querySelector('search[aria-label="Bộ lọc và tìm kiếm tài khoản nhận"]')).not.toBeNull()
    expect(doc.querySelector("[data-account-action]")).not.toBeNull()

    // Four-eyes own card keeps its warning callout without verification/reject forms
    expect(html).toContain("Đây là tài khoản của bạn; một nhân viên khác cần xử lý.")
    expect(doc.querySelector(`input[id="sender-${ACC_OWN}"]`)).toBeNull()

    // Static CSS is completely invariant to untrusted searchParams input (zero interpolation)
    const injected = await renderPage({ q: "x } @import url(https://evil.example); <style>" })
    const injectedCss = injected.doc.querySelector("style[data-admin-accounts-print-css]")?.textContent ?? ""
    expect(injectedCss).toBe(css)
    expect(injectedCss).not.toContain("evil.example")

    for (const rendered of [html, injected.html]) {
      expect(rendered).not.toMatch(RAW_PALETTE_CLASS)
    }
  })

  it("mounts PrintAccountsButton beside Tải CSV, aligns sibling action links to min-h-11, and renders PII-masked data-print-active-filters across filtered, sort-only, unfiltered, and empty states (Give v134B, DOS/Give#1763)", async () => {
    const { ADMIN_ACCOUNTS_KIND_FILTER_LABELS, ADMIN_ACCOUNTS_SORT_LABELS, ADMIN_ACCOUNTS_STATUS_FILTER_LABELS } =
      await import("@/lib/admin-accounts-workbench")
    const RAW_PALETTE_CLASS =
      /\b(?:bg|text|border|outline|ring)-(?:white|black|(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-\d{2,3})\b/

    // 1. Filtered populated view (status + kind + q + sort)
    const filtered = await renderPage({
      status: "ready",
      kind: "transparent_charity",
      q: "Vietcombank",
      sort: "newest",
    })
    const printBtn = filtered.doc.querySelector("button[data-print-accounts-button]")
    expect(printBtn).not.toBeNull()
    expect(printBtn?.getAttribute("type")).toBe("button")
    expect(printBtn?.getAttribute("aria-label")).toBe("In / Lưu PDF bảng xác minh tài khoản nhận")
    expect(printBtn?.className).toContain("min-h-11")
    expect(printBtn?.className).toContain("print:hidden")
    expect(printBtn?.textContent).toBe("In / Lưu PDF")
    expect(printBtn?.nextElementSibling?.getAttribute("href")?.startsWith("/admin/accounts/export")).toBe(true)

    const swapsLink = filtered.doc.querySelector('a[href="/admin/account-swaps"]')
    expect(swapsLink?.className).toContain("min-h-11")
    expect(swapsLink?.className).toContain("print:hidden")
    const exportLink = filtered.doc.querySelector('a[href^="/admin/accounts/export"]')
    expect(exportLink?.className).toContain("min-h-11")
    expect(exportLink?.className).toContain("print:hidden")

    const filteredSummary = filtered.doc.querySelector("p[data-print-active-filters]")
    expect(filteredSummary).not.toBeNull()
    expect(filteredSummary?.className.split(/\s+/)).toEqual(
      expect.arrayContaining(["hidden", "text-sm", "break-words", "text-muted", "tabular-nums", "print:block"])
    )
    expect(filteredSummary?.closest(".print\\:hidden")).toBeNull()
    expect(filteredSummary?.closest('search[aria-label="Bộ lọc và tìm kiếm tài khoản nhận"]')).toBeNull()
    expect(filteredSummary?.textContent).toBe(
      `Đang lọc (3): Trạng thái: ${ADMIN_ACCOUNTS_STATUS_FILTER_LABELS.ready} · Loại: ${ADMIN_ACCOUNTS_KIND_FILTER_LABELS.transparent_charity} · Tìm: “Vietcombank” · Sắp xếp: ${ADMIN_ACCOUNTS_SORT_LABELS.newest}`
    )
    const filteredCss = filtered.doc.querySelector("style[data-admin-accounts-print-css]")?.textContent ?? ""
    expect(filteredCss).not.toContain("data-print-active-filters")
    expect(filtered.html).not.toContain("\u2014")
    expect(filtered.html).not.toMatch(RAW_PALETTE_CLASS)

    // 2. PII in query string (phone, email, CCCD, STK) is masked inside data-print-active-filters
    const pii = await renderPage({
      q: "0912345678 nguyen.van.a@example.com 079095001234 STK 1234567890",
    })
    const piiSummaryText = pii.doc.querySelector("p[data-print-active-filters]")?.textContent ?? ""
    expect(piiSummaryText).toContain("Đang lọc (1): Tìm:")
    expect(piiSummaryText).not.toContain("0912345678")
    expect(piiSummaryText).not.toContain("nguyen.van.a@example.com")
    expect(piiSummaryText).not.toContain("079095001234")
    expect(piiSummaryText).not.toContain("1234567890")
    expect(piiSummaryText).toContain("09****678")
    expect(piiSummaryText).toContain("[email đã ẩn]")
    expect(piiSummaryText).toContain("0790****1234")
    expect(piiSummaryText).toContain("****7890")

    // 2b. Overlapping CCCD + phone query string masks both tokens cleanly in summary
    const overlapPii = await renderPage({
      q: "CCCD 001 203 0456 09 12 345 678",
    })
    const overlapPiiSummary = overlapPii.doc.querySelector("p[data-print-active-filters]")?.textContent ?? ""
    expect(overlapPiiSummary).toContain("CCCD 0012****5609 09****678")
    expect(overlapPiiSummary).not.toContain("001 203 0456")
    expect(overlapPiiSummary).not.toContain("09 12 345 678")

    // 3. Sort-only view prints non-default sort order without fabricating Đang lọc (0)
    const sortOnly = await renderPage({ sort: "newest" })
    const sortSummaryText = sortOnly.doc.querySelector("p[data-print-active-filters]")?.textContent ?? ""
    expect(sortSummaryText).toBe(`Sắp xếp: ${ADMIN_ACCOUNTS_SORT_LABELS.newest}`)
    expect(sortSummaryText).not.toContain("Đang lọc (0)")

    // 4. Unfiltered view mounts PrintAccountsButton and omits data-print-active-filters
    const unfiltered = await renderPage()
    expect(unfiltered.doc.querySelector("button[data-print-accounts-button]")).not.toBeNull()
    expect(unfiltered.doc.querySelector("p[data-print-active-filters]")).toBeNull()

    // 5. Whitespace-only q / invalid enum query params fall back cleanly and omit summary
    const invalid = await renderPage({
      status: "bogus",
      kind: "inject",
      sort: "bogus",
      q: "   \t\n  ",
    })
    expect(invalid.doc.querySelector("button[data-print-accounts-button]")).not.toBeNull()
    expect(invalid.doc.querySelector("p[data-print-active-filters]")).toBeNull()

    // 6. Filtered empty result still shows print summary and PrintAccountsButton
    const filteredEmpty = await renderPage({ status: "disabled" })
    expect(filteredEmpty.doc.querySelector("button[data-print-accounts-button]")).not.toBeNull()
    expect(filteredEmpty.doc.querySelector("p[data-print-active-filters]")?.textContent).toBe(
      `Đang lọc (1): Trạng thái: ${ADMIN_ACCOUNTS_STATUS_FILTER_LABELS.disabled}`
    )

    // 7. Completely empty state mounts PrintAccountsButton and omits data-print-active-filters
    state.handler = (call) => (call.target === "rpc:is_admin" ? { data: true } : { data: [] })
    const empty = await renderPage()
    expect(empty.doc.querySelector("button[data-print-accounts-button]")).not.toBeNull()
    expect(empty.doc.querySelector("p[data-print-active-filters]")).toBeNull()
    expect(state.dbServiceCalls).toBe(0)
  })
})
