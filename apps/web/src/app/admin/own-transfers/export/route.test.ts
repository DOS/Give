import { NextRequest } from "next/server"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { ADMIN_OWN_TRANSFERS_CSV_HEADERS } from "@/lib/admin-swaps-workbench"
import { FINANCE_ROLES } from "@/lib/receiving-accounts"
import { fakeDb, op, type Call, type Handler } from "@/test/fake-db"

const FINANCE_ID = "11111111-1111-4111-8111-111111111111"
const MOD_ID = "22222222-2222-4222-8222-222222222222"
const OWNER = "33333333-3333-4333-8333-333333333333"
const CAMP_1 = "44444444-4444-4444-8444-444444444444"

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
    throw new Error("dbService must never be called in /admin/own-transfers/export")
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

const SWAP_ROWS = [
  {
    id: "swap-1",
    campaign_id: CAMP_1,
    old_binding_id: "old-b-1",
    new_binding_id: "new-b-1",
    decided_at: "2026-12-01T10:00:00.000Z",
    campaign: { id: CAMP_1, slug: "quy-anh-sang", title: "Quỹ Ánh Sáng", status: "live", type: "give" },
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
]

const OUT_ROWS = [
  {
    id: "out-1",
    campaign_id: CAMP_1,
    binding_id: "old-b-1",
    amount: 5_000_000,
    asset: "VND",
    booked_at: "2026-12-02T09:00:00.000Z",
    booked_date_only: false,
    description: "=HYPERLINK() chuyển số dư",
    counterparty_name: "NGUYEN THI DAO",
    counterparty_account_masked: "****0002",
  },
  {
    id: "out-2",
    campaign_id: CAMP_1,
    binding_id: "old-b-1",
    amount: 1_200_000,
    asset: "VND",
    booked_at: "2026-12-03T09:00:00.000Z",
    booked_date_only: false,
    description: "\nChuyển ngoài tài khoản mới",
    counterparty_name: "@CONG TY ABC",
    counterparty_account_masked: "****9999",
  },
]

const IN_ROWS = [
  {
    id: "in-1",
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
    if (call.target === "account_swap_requests") return { data: SWAP_ROWS }
    if (call.target === "bank_transactions") {
      return op(call, "eq")?.[1] === "out" ? { data: OUT_ROWS } : { data: IN_ROWS }
    }
    if (call.target === "own_account_transfers") return { data: [] }
    return { data: [] }
  }
})

describe("GET /admin/own-transfers/export (DOS/Give#479)", () => {
  it("is force-dynamic and returns 401 with all 6 private headers when signed out without touching DB", async () => {
    expect(dynamic).toBe("force-dynamic")
    state.session = null

    const res = await GET(new NextRequest("https://give.vn/admin/own-transfers/export"))
    expect(res.status).toBe(401)
    expectPrivateHeaders(res)
    expect(state.calls).toHaveLength(0)
    expect(state.dbServiceCalls).toBe(0)
  })

  it("returns 403 with all 6 private headers for non-FINANCE_ROLES callers BEFORE querying swaps or transactions", async () => {
    state.session = { user: { id: MOD_ID, email: "mod@dos.me", name: "Kiểm duyệt" }, accessToken: "mod-jwt" }
    state.handler = (call) => (call.target === "rpc:is_admin" ? { data: false } : undefined)

    const res = await GET(new NextRequest("https://give.vn/admin/own-transfers/export"))
    expect(res.status).toBe(403)
    expectPrivateHeaders(res)
    expect(state.tokens).toEqual(["mod-jwt"])
    expect(state.calls.map((c) => c.target)).toEqual(["rpc:is_admin"])
    expect(op(state.calls[0], "args")).toEqual([{ p_roles: [...FINANCE_ROLES] }])
    expect(state.dbServiceCalls).toBe(0)
  })

  it("exports UTF-8 BOM, formula-safe CSV with all 6 private headers and honors active filters", async () => {
    const unfiltered = await GET(new NextRequest("https://give.vn/admin/own-transfers/export"))
    expect(unfiltered.status).toBe(200)
    expectPrivateHeaders(unfiltered)
    expect(unfiltered.headers.get("content-type")).toBe("text/csv; charset=utf-8")
    expect(unfiltered.headers.get("content-disposition")).toBe(
      'attachment; filename="give-chuyen-sang-tai-khoan-moi.csv"'
    )
    expect(unfiltered.headers.get("x-export-filtered")).toBe("false")
    expect(state.dbServiceCalls).toBe(0)

    const bytes = new Uint8Array(await unfiltered.arrayBuffer())
    expect([...bytes.slice(0, 3)]).toEqual([0xef, 0xbb, 0xbf])
    const text = new TextDecoder().decode(bytes.slice(3))

    expect(text).toContain(ADMIN_OWN_TRANSFERS_CSV_HEADERS.join(","))
    expect(text).toContain("'=HYPERLINK() chuyển số dư")
    expect(text).toContain("'@CONG TY ABC")
    expect(text).toContain('"\'\nChuyển ngoài tài khoản mới"')

    const filtered = await GET(new NextRequest("https://give.vn/admin/own-transfers/export?state=elsewhere"))
    expect(filtered.status).toBe(200)
    expectPrivateHeaders(filtered)
    expect(filtered.headers.get("x-export-filtered")).toBe("true")
    expect(filtered.headers.get("content-disposition")).toBe(
      'attachment; filename="give-chuyen-sang-tai-khoan-moi-elsewhere.csv"'
    )
    const filteredText = new TextDecoder().decode((await filtered.arrayBuffer()).slice(3))
    expect(filteredText).toContain("out-2")
    expect(filteredText).not.toContain("out-1")
  })

  it("returns 401 on expired JWT (PGRST301/PGRST303) and 503 + sanitized { code } on DB errors", async () => {
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {})

    state.handler = (call) =>
      call.target === "rpc:is_admin" ? { error: { code: "PGRST301", message: "JWT expired" } } : undefined
    const rejectedRbac = await GET(new NextRequest("https://give.vn/admin/own-transfers/export"))
    expect(rejectedRbac.status).toBe(401)
    expectPrivateHeaders(rejectedRbac)

    state.handler = (call) => {
      if (call.target === "rpc:is_admin") return { data: true }
      if (call.target === "account_swap_requests") return { error: { code: "PGRST303", message: "JWT expired" } }
      return { data: [] }
    }
    const rejectedData = await GET(new NextRequest("https://give.vn/admin/own-transfers/export"))
    expect(rejectedData.status).toBe(401)
    expectPrivateHeaders(rejectedData)

    state.handler = (call) => {
      if (call.target === "rpc:is_admin") return { data: true }
      if (call.target === "account_swap_requests") {
        return { error: { code: "57014", message: "timeout secret=finance-jwt" } }
      }
      return { data: [] }
    }
    const dbFailure = await GET(new NextRequest("https://give.vn/admin/own-transfers/export"))
    expect(dbFailure.status).toBe(503)
    expectPrivateHeaders(dbFailure)
    expect(errSpy).toHaveBeenCalledWith("admin own transfers export failed", { code: "57014" })

    errSpy.mockRestore()
  })
})
