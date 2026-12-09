import { NextRequest } from "next/server"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { ADMIN_ACCOUNTS_CSV_HEADERS } from "@/lib/admin-accounts-workbench"
import { FINANCE_ROLES, type AccountForReview } from "@/lib/receiving-accounts"
import { fakeDb, op, type Call, type Handler } from "@/test/fake-db"

const FINANCE_ID = "11111111-1111-4111-8111-111111111111"
const MOD_ID = "22222222-2222-4222-8222-222222222222"
const ORG_1 = "33333333-3333-4333-8333-333333333333"
const CAMP_1 = "44444444-4444-4444-8444-444444444444"
const ACC_1 = "55555555-5555-4555-8555-555555555555"
const ACC_2 = "66666666-6666-4666-8666-666666666666"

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
    throw new Error("dbService must never be called in /admin/accounts/export")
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

const PENDING_ROW: AccountForReview = {
  id: ACC_1,
  owner_user_id: ORG_1,
  channel: "statement_import",
  bank_bin: "970436",
  account_number: "0011012345678",
  account_name: "=SUM(1,2) NGUYEN DAO",
  account_kind: "transparent_charity",
  public_statement_url: "https://vcbdigibank.vietcombank.com.vn/sao-ke/001",
  verification_status: "pending",
  verification_code: "XM-NEVER-LEAK-9876",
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
    phone: "0909123456",
    verification_status: "verified",
  },
}

const VERIFIED_ROW: AccountForReview = {
  id: ACC_2,
  owner_user_id: ORG_1,
  channel: "statement_import",
  bank_bin: "970422",
  account_number: "888899990001",
  account_name: "NGUYEN THI DAO",
  account_kind: "standard",
  public_statement_url: null,
  verification_status: "verified",
  verification_code: "XM-NEVER-LEAK-1111",
  review_note: "Đã đối chiếu sao kê",
  verified_at: "2026-12-02T09:00:00.000Z",
  created_at: "2026-12-01T08:00:00.000Z",
  updated_at: "2026-12-02T09:00:00.000Z",
  bindings: [{ id: "bind-1", campaign_id: CAMP_1, bound_at: "2026-12-02T10:00:00.000Z", released_at: null }],
  organizer: {
    user_id: ORG_1,
    kind: "individual",
    legal_name: "Nguyễn Thị Đào",
    display_name: "Quỹ Ánh Sáng",
    phone: "0909123456",
    verification_status: "verified",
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
    if (call.target === "receiving_accounts") {
      const eqArgs = op(call, "eq")
      if (eqArgs && eqArgs[0] === "verification_status" && eqArgs[1] === "pending") {
        return { data: [PENDING_ROW] }
      }
      return { data: [VERIFIED_ROW] }
    }
    if (call.target === "campaigns") {
      return {
        data: [{ id: CAMP_1, slug: "ho-tro-y-te", title: "Hỗ trợ y tế", status: "live" }],
      }
    }
    return { data: [] }
  }
})

describe("GET /admin/accounts/export (DOS/Give#466)", () => {
  it("is force-dynamic and returns 401 with all 6 private headers when signed out without touching DB", async () => {
    expect(dynamic).toBe("force-dynamic")
    state.session = null

    const res = await GET(new NextRequest("https://give.vn/admin/accounts/export"))
    expect(res.status).toBe(401)
    expectPrivateHeaders(res)
    expect(state.calls).toHaveLength(0)
    expect(state.dbServiceCalls).toBe(0)
  })

  it("returns 403 with all 6 private headers for authenticated callers outside FINANCE_ROLES BEFORE querying accounts", async () => {
    state.session = {
      user: { id: MOD_ID, email: "mod@dos.me", name: "Kiểm duyệt" },
      accessToken: "mod-jwt",
    }
    state.handler = (call) => {
      if (call.target === "rpc:is_admin") return { data: false }
      return undefined
    }

    const res = await GET(new NextRequest("https://give.vn/admin/accounts/export"))
    expect(res.status).toBe(403)
    expectPrivateHeaders(res)
    expect(state.tokens).toEqual(["mod-jwt"])
    expect(state.calls.map((c) => c.target)).toEqual(["rpc:is_admin"])
    expect(op(state.calls[0], "args")).toEqual([{ p_roles: [...FINANCE_ROLES] }])
    expect(state.dbServiceCalls).toBe(0)
  })

  it("exports UTF-8 BOM, formula-safe CSV with all 6 private headers and NEVER leaks verification_code", async () => {
    const unfiltered = await GET(new NextRequest("https://give.vn/admin/accounts/export"))
    expect(unfiltered.status).toBe(200)
    expectPrivateHeaders(unfiltered)
    expect(unfiltered.headers.get("content-type")).toBe("text/csv; charset=utf-8")
    expect(unfiltered.headers.get("content-disposition")).toBe(
      'attachment; filename="give-xac-minh-tai-khoan-nhan.csv"'
    )
    expect(unfiltered.headers.get("x-export-filtered")).toBe("false")
    expect(state.dbServiceCalls).toBe(0)

    const bytes = new Uint8Array(await unfiltered.arrayBuffer())
    expect([...bytes.slice(0, 3)]).toEqual([0xef, 0xbb, 0xbf])
    const text = new TextDecoder().decode(bytes.slice(3))

    expect(text).toContain(ADMIN_ACCOUNTS_CSV_HEADERS.join(","))
    expect(text).toContain('"\'=SUM(1,2) NGUYEN DAO"')
    expect(text).toContain("Hỗ trợ y tế")

    // SECURITY INVARIANT: verification_code and phone must never appear in exported CSV
    expect(text).not.toContain("XM-NEVER-LEAK-9876")
    expect(text).not.toContain("XM-NEVER-LEAK-1111")
    expect(text).not.toContain("0909123456")

    // Filtered export applies filters and sets X-Export-Filtered: true
    const filtered = await GET(
      new NextRequest("https://give.vn/admin/accounts/export?status=verified&kind=standard&q=888899990001")
    )
    expect(filtered.status).toBe(200)
    expectPrivateHeaders(filtered)
    expect(filtered.headers.get("x-export-filtered")).toBe("true")
    expect(filtered.headers.get("content-disposition")).toBe(
      'attachment; filename="give-xac-minh-tai-khoan-nhan-verified-standard-tim-kiem.csv"'
    )
    const filteredText = new TextDecoder().decode((await filtered.arrayBuffer()).slice(3))
    expect(filteredText).toContain(ACC_2)
    expect(filteredText).not.toContain(ACC_1)
  })

  it("returns 401 on expired JWT (PGRST301/PGRST303) and fails closed with 503 + sanitized { code } on DB errors", async () => {
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {})

    state.handler = (call) => {
      if (call.target === "rpc:is_admin") return { error: { code: "PGRST301", message: "JWT expired" } }
      return undefined
    }
    const rejectedRbac = await GET(new NextRequest("https://give.vn/admin/accounts/export"))
    expect(rejectedRbac.status).toBe(401)
    expectPrivateHeaders(rejectedRbac)

    state.handler = (call) => {
      if (call.target === "rpc:is_admin") return { data: true }
      if (call.target === "receiving_accounts") return { error: { code: "PGRST303", message: "JWT expired" } }
      return { data: [] }
    }
    const rejectedData = await GET(new NextRequest("https://give.vn/admin/accounts/export"))
    expect(rejectedData.status).toBe(401)
    expectPrivateHeaders(rejectedData)

    state.handler = (call) => {
      if (call.target === "rpc:is_admin") return { data: true }
      if (call.target === "receiving_accounts") {
        return { error: { code: "57014", message: "timeout secret=finance-jwt" } }
      }
      return { data: [] }
    }
    const dbFailure = await GET(new NextRequest("https://give.vn/admin/accounts/export"))
    expect(dbFailure.status).toBe(503)
    expectPrivateHeaders(dbFailure)
    expect(errSpy).toHaveBeenCalledWith("admin accounts export failed", { code: "57014" })

    errSpy.mockRestore()
  })
})
