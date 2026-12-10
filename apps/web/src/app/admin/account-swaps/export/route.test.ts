import { NextRequest } from "next/server"
import { beforeEach, describe, expect, it, vi } from "vitest"

import type { SwapForReview } from "@/lib/account-swaps"
import { ADMIN_ACCOUNT_SWAPS_CSV_HEADERS } from "@/lib/admin-swaps-workbench"
import { FINANCE_ROLES } from "@/lib/receiving-accounts"
import { fakeDb, op, type Call, type Handler } from "@/test/fake-db"

const FINANCE_ID = "11111111-1111-4111-8111-111111111111"
const MOD_ID = "22222222-2222-4222-8222-222222222222"
const OWNER = "33333333-3333-4333-8333-333333333333"
const CAMP_1 = "44444444-4444-4444-8444-444444444444"
const CAMP_2 = "55555555-5555-4555-8555-555555555555"

const state = vi.hoisted(() => ({
  session: null as { user: { id: string; email: string; name: string }; accessToken: string } | null,
  handler: (() => undefined) as Handler,
  calls: [] as Call[],
  tokens: [] as (string | undefined)[],
  dbServiceCalls: 0,
}))

vi.mock("@/lib/auth/session", () => ({
  getSession: vi.fn(async () => state.session),
}))
vi.mock("@/lib/supabase", () => ({
  dbAs: (token?: string) => {
    state.tokens.push(token)
    return fakeDb((call) => state.handler(call), state.calls)
  },
  dbService: () => {
    state.dbServiceCalls += 1
    throw new Error("dbService must never be called in /admin/account-swaps/export")
  },
}))

const { GET, dynamic } = await import("./route")

function expectPrivateHeaders(res: Response) {
  expect(res.headers.get("cache-control")).toBe("private, no-store, max-age=0")
  expect(res.headers.get("pragma")).toBe("no-cache")
  expect(res.headers.get("vary")).toBe("Cookie")
  expect(res.headers.get("x-content-type-options")).toBe("nosniff")
  expect(res.headers.get("referrer-policy")).toBe("no-referrer")
  expect(res.headers.get("x-robots-tag")).toBe("noindex, nofollow")
}

const PENDING_SWAP: SwapForReview = {
  id: "swap-1",
  campaign_id: CAMP_1,
  old_binding_id: "b-old-1",
  new_receiving_account_id: "acc-new-1",
  new_binding_id: null,
  reason: "=SUM(1,2) Ngân hàng đóng tài khoản cũ",
  status: "pending",
  decided_at: null,
  decision_note: null,
  public_note: null,
  created_at: "2026-12-01T10:00:00.000Z",
  campaign: {
    id: CAMP_1,
    slug: "quy-anh-sang",
    title: "Quỹ Ánh Sáng",
    status: "live",
    type: "give",
    payments_stopped_at: null,
  },
  new_account: {
    id: "acc-new-1",
    owner_user_id: OWNER,
    channel: "statement_import",
    bank_bin: "970422",
    account_number: "920002220002",
    account_name: "NGUYEN THI DAO",
    verification_status: "verified",
    review_note: null,
    organizer: { legal_name: "Nguyễn Thị Đào", display_name: "Ánh Sáng", verification_status: "verified" },
  },
  old_binding: {
    id: "b-old-1",
    bound_at: "2026-11-01T00:00:00.000Z",
    released_at: null,
    account: {
      id: "acc-old-1",
      owner_user_id: OWNER,
      channel: "statement_import",
      bank_bin: "970436",
      account_number: "920001110001",
      account_name: "NGUYEN THI DAO",
      verification_status: "verified",
      review_note: null,
    },
  },
}

const APPROVED_SWAP: SwapForReview = {
  ...PENDING_SWAP,
  id: "swap-2",
  campaign_id: CAMP_2,
  old_binding_id: "b-old-2",
  status: "approved",
  decided_at: "2026-12-02T10:00:00.000Z",
  decision_note: "\nĐã kiểm tra thư ngân hàng",
  public_note: "Đổi sang MB Bank",
  campaign: {
    id: CAMP_2,
    slug: "ho-tro-y-te",
    title: "Hỗ trợ Y tế",
    status: "live",
    type: "give",
    payments_stopped_at: null,
  },
}

beforeEach(() => {
  state.session = {
    user: { id: FINANCE_ID, email: "finance@dos.me", name: "Tài chính" },
    accessToken: "finance-jwt",
  }
  state.calls.length = 0
  state.tokens.length = 0
  state.dbServiceCalls = 0
  state.handler = (call) => {
    if (call.target === "rpc:is_admin") return { data: true }
    if (call.target === "account_swap_requests") {
      return op(call, "eq")?.[1] === "pending" ? { data: [PENDING_SWAP] } : { data: [APPROVED_SWAP] }
    }
    if (call.target === "bank_transactions") return { count: 3 }
    return { data: [] }
  }
})

describe("GET /admin/account-swaps/export (DOS/Give#479)", () => {
  it("is force-dynamic and returns 401 with all 6 private headers when signed out without touching DB", async () => {
    expect(dynamic).toBe("force-dynamic")
    state.session = null

    const res = await GET(new NextRequest("https://give.vn/admin/account-swaps/export"))
    expect(res.status).toBe(401)
    expectPrivateHeaders(res)
    expect(state.calls).toHaveLength(0)
    expect(state.dbServiceCalls).toBe(0)
  })

  it("returns 403 with all 6 private headers for non-FINANCE_ROLES callers BEFORE querying swaps", async () => {
    state.session = { user: { id: MOD_ID, email: "mod@dos.me", name: "Kiểm duyệt" }, accessToken: "mod-jwt" }
    state.handler = (call) => (call.target === "rpc:is_admin" ? { data: false } : undefined)

    const res = await GET(new NextRequest("https://give.vn/admin/account-swaps/export"))
    expect(res.status).toBe(403)
    expectPrivateHeaders(res)
    expect(state.tokens).toEqual(["mod-jwt"])
    expect(state.calls.map((c) => c.target)).toEqual(["rpc:is_admin"])
    expect(op(state.calls[0], "args")).toEqual([{ p_roles: [...FINANCE_ROLES] }])
    expect(state.dbServiceCalls).toBe(0)
  })

  it("exports UTF-8 BOM, formula-safe CSV with all 6 private headers and honors active filters", async () => {
    const unfiltered = await GET(new NextRequest("https://give.vn/admin/account-swaps/export"))
    expect(unfiltered.status).toBe(200)
    expectPrivateHeaders(unfiltered)
    expect(unfiltered.headers.get("content-type")).toBe("text/csv; charset=utf-8")
    expect(unfiltered.headers.get("content-disposition")).toBe('attachment; filename="give-doi-tai-khoan-nhan.csv"')
    expect(unfiltered.headers.get("x-export-filtered")).toBe("false")
    expect(state.dbServiceCalls).toBe(0)

    const bytes = new Uint8Array(await unfiltered.arrayBuffer())
    expect([...bytes.slice(0, 3)]).toEqual([0xef, 0xbb, 0xbf])
    const text = new TextDecoder().decode(bytes.slice(3))

    expect(text).toContain(ADMIN_ACCOUNT_SWAPS_CSV_HEADERS.join(","))
    expect(text).toContain('"\'=SUM(1,2) Ngân hàng đóng tài khoản cũ"')
    expect(text).toContain('"\'\nĐã kiểm tra thư ngân hàng"')
    expect(text).toContain("Quỹ Ánh Sáng")
    expect(text).toContain("Hỗ trợ Y tế")

    const filtered = await GET(new NextRequest("https://give.vn/admin/account-swaps/export?status=approved&q=y+te"))
    expect(filtered.status).toBe(200)
    expectPrivateHeaders(filtered)
    expect(filtered.headers.get("x-export-filtered")).toBe("true")
    expect(filtered.headers.get("content-disposition")).toBe(
      'attachment; filename="give-doi-tai-khoan-nhan-approved-tim-kiem.csv"'
    )
    const filteredText = new TextDecoder().decode((await filtered.arrayBuffer()).slice(3))
    expect(filteredText).toContain("swap-2")
    expect(filteredText).not.toContain("swap-1")
  })

  it("returns 401 on expired JWT (PGRST301/PGRST303) and 503 + sanitized { code } on DB errors", async () => {
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {})

    state.handler = (call) =>
      call.target === "rpc:is_admin" ? { error: { code: "PGRST301", message: "JWT expired" } } : undefined
    const rejectedRbac = await GET(new NextRequest("https://give.vn/admin/account-swaps/export"))
    expect(rejectedRbac.status).toBe(401)
    expectPrivateHeaders(rejectedRbac)

    state.handler = (call) => {
      if (call.target === "rpc:is_admin") return { data: true }
      if (call.target === "account_swap_requests") return { error: { code: "PGRST303", message: "JWT expired" } }
      return { data: [] }
    }
    const rejectedData = await GET(new NextRequest("https://give.vn/admin/account-swaps/export"))
    expect(rejectedData.status).toBe(401)
    expectPrivateHeaders(rejectedData)

    state.handler = (call) => {
      if (call.target === "rpc:is_admin") return { data: true }
      if (call.target === "account_swap_requests") {
        return { error: { code: "57014", message: "timeout secret=finance-jwt" } }
      }
      return { data: [] }
    }
    const dbFailure = await GET(new NextRequest("https://give.vn/admin/account-swaps/export"))
    expect(dbFailure.status).toBe(503)
    expectPrivateHeaders(dbFailure)
    expect(errSpy).toHaveBeenCalledWith("admin account swaps export failed", { code: "57014" })

    errSpy.mockRestore()
  })
})
