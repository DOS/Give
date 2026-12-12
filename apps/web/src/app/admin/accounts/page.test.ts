// @vitest-environment happy-dom
import { Window } from "happy-dom"
import { renderToStaticMarkup } from "react-dom/server"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { FINANCE_ROLES, type AccountForReview } from "@/lib/receiving-accounts"
import { fakeDb, op, type Call, type Handler } from "@/test/fake-db"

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

  it("renders KPI cards, swap cross-link, CSV export link, four-eyes guard, and all reviewAccount forms", async () => {
    const { html, doc } = await renderPage()

    expect(state.dbServiceCalls).toBe(0)
    expect(state.tokens).toEqual(["finance-jwt"])

    // Quick cross-link to /admin/account-swaps and CSV export link
    expect(doc.querySelector('a[href="/admin/account-swaps"]')).not.toBeNull()
    expect(doc.querySelector('a[href="/admin/accounts/export"]')).not.toBeNull()

    // KPI strip & filter controls present
    expect(doc.querySelector('section[aria-label="Tổng quan xác minh tài khoản nhận"]')).not.toBeNull()
    expect(doc.querySelector('form[action="/admin/accounts"] input[name="q"]')).not.toBeNull()
    expect(doc.querySelector('form[action="/admin/accounts"] select[name="kind"]')).not.toBeNull()
    expect(doc.querySelector('form[action="/admin/accounts"] select[name="sort"]')).not.toBeNull()

    // Four-eyes guard preserved for self-owned account (ACC_OWN)
    expect(html).toContain("Đây là tài khoản của bạn; một nhân viên khác cần xử lý.")
    expect(doc.querySelector(`input[id="sender-${ACC_OWN}"]`)).toBeNull()
    expect(doc.querySelector(`textarea[id="reason-${ACC_OWN}"]`)).toBeNull()

    // Ready-to-verify form preserved with expected_code, sender_name, evidence
    expect(doc.querySelector(`input[id="sender-${ACC_READY}"]`)).not.toBeNull()
    expect(doc.querySelector(`textarea[id="evidence-${ACC_READY}"]`)).not.toBeNull()
    expect(doc.querySelector(`input[name="expected_code"][value="XM-READY-1234"]`)).not.toBeNull()

    // Blocked pending shows verifyBlocked warning (no verify form), still allows reject reason form
    expect(html).toContain("Chưa xác minh được:")
    expect(doc.querySelector(`input[id="sender-${ACC_BLOCKED}"]`)).toBeNull()
    expect(doc.querySelector(`textarea[id="reason-${ACC_BLOCKED}"]`)).not.toBeNull()

    // Verified account shows bound campaign & disable form; rejected account shows reopen form
    expect(html).toContain("Nuôi Em Vùng Cao")
    expect(doc.querySelector(`textarea[id="reason-${ACC_VERIFIED}"]`)).not.toBeNull()
    expect(html).toContain("Mở lại để xác minh")

    // Inline AI / DOSafe screening triggers (DOS/Give#556)
    const readyAiLink = doc.querySelector(`a[href="/admin/ai-screening?accountId=${ACC_READY}"]`)!
    expect(readyAiLink).not.toBeNull()
    expect(readyAiLink.textContent).toContain("Thẩm định AI / DOSafe")
    expect(readyAiLink.className).toContain("min-h-11")
    expect(readyAiLink.className).not.toContain("btn-primary")
    expect(doc.querySelector(`a[href="/admin/ai-screening?accountId=${ACC_BLOCKED}"]`)).not.toBeNull()
    expect(doc.querySelector(`a[href="/admin/ai-screening?accountId=${ACC_VERIFIED}"]`)).not.toBeNull()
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
})
