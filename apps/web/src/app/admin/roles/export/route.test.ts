import { NextRequest } from "next/server"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { ADMIN_ROLES_CSV_HEADERS } from "@/lib/admin-roles-workbench"
import type { RoleChange, StaffMember } from "@/lib/staff"
import { fakeDb, op, type Call, type Handler } from "@/test/fake-db"

const ADMIN_ID = "11111111-1111-4111-8111-111111111111"
const FINANCE_ID = "22222222-2222-4222-8222-222222222222"
const MOD_ID = "33333333-3333-4333-8333-333333333333"
const REVOKED_ID = "44444444-4444-4444-8444-444444444444"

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
    throw new Error("dbService must never be called in /admin/roles/export")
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

const STAFF_FIXTURES: StaffMember[] = [
  {
    user_id: ADMIN_ID,
    role: "admin",
    created_at: "2026-10-01T08:00:00.000Z",
    email: "admin@dos.me",
    display_name: "=CMD|'/C calc'!A0 Đặng Ánh",
  },
  {
    user_id: FINANCE_ID,
    role: "finance",
    created_at: "2026-11-05T09:00:00.000Z",
    email: "finance@dos.me",
    display_name: "Nguyễn Thị Thu",
  },
]

const CHANGES_FIXTURES: RoleChange[] = [
  {
    id: 302,
    created_at: "2026-12-06T12:00:00.000Z",
    action: "admin.revoke",
    user_id: REVOKED_ID,
    user_email: "former.mod@dos.me",
    actor_id: ADMIN_ID,
    actor_email: "admin@dos.me",
    before_role: "moderator",
    after_role: null,
    reason: "\n+inject-revoke",
  },
  {
    id: 301,
    created_at: "2026-11-05T09:00:00.000Z",
    action: "admin.grant",
    user_id: FINANCE_ID,
    user_email: "finance@dos.me",
    actor_id: ADMIN_ID,
    actor_email: "admin@dos.me",
    before_role: null,
    after_role: "finance",
    reason: "@SUM(1,2) cấp quyền tài chính",
  },
]

beforeEach(() => {
  state.session = {
    user: { id: ADMIN_ID, email: "admin@dos.me", name: "Admin" },
    accessToken: "admin-jwt",
  }
  state.calls.length = 0
  state.tokens.length = 0
  state.dbServiceCalls = 0
  state.handler = (call) => {
    if (call.target === "rpc:is_admin") return { data: true }
    if (call.target === "rpc:list_admins") return { data: STAFF_FIXTURES }
    if (call.target === "rpc:admin_role_history") return { data: CHANGES_FIXTURES }
    return { data: [] }
  }
})

describe("GET /admin/roles/export (DOS/Give#481)", () => {
  it("is force-dynamic and returns 401 with all 6 private headers when signed out without touching DB", async () => {
    expect(dynamic).toBe("force-dynamic")
    state.session = null

    const res = await GET(new NextRequest("https://give.vn/admin/roles/export"))
    expect(res.status).toBe(401)
    expectPrivateHeaders(res)
    expect(state.calls).toHaveLength(0)
    expect(state.dbServiceCalls).toBe(0)
  })

  it("returns 403 with all 6 private headers for finance and moderator staff BEFORE calling list_admins/admin_role_history", async () => {
    for (const [id, token] of [
      [FINANCE_ID, "finance-jwt"],
      [MOD_ID, "mod-jwt"],
    ] as const) {
      state.calls.length = 0
      state.tokens.length = 0
      state.dbServiceCalls = 0
      state.session = { user: { id, email: "staff@dos.me", name: "Staff" }, accessToken: token }
      state.handler = (call) => {
        if (call.target === "rpc:is_admin") return { data: false }
        return undefined
      }

      const res = await GET(new NextRequest("https://give.vn/admin/roles/export"))
      expect(res.status).toBe(403)
      expectPrivateHeaders(res)
      expect(state.tokens).toEqual([token])
      expect(state.calls.map((c) => c.target)).toEqual(["rpc:is_admin"])
      expect(op(state.calls[0], "args")).toEqual([{ p_roles: ["admin"] }])
      expect(state.dbServiceCalls).toBe(0)
    }
  })

  it("exports UTF-8 BOM, RFC-4180 CRLF, formula-safe governance CSV with all 6 private headers and honors filters", async () => {
    const unfiltered = await GET(new NextRequest("https://give.vn/admin/roles/export"))
    expect(unfiltered.status).toBe(200)
    expectPrivateHeaders(unfiltered)
    expect(unfiltered.headers.get("content-type")).toBe("text/csv; charset=utf-8")
    expect(unfiltered.headers.get("content-disposition")).toBe('attachment; filename="give-phan-quyen-nhan-su.csv"')
    expect(unfiltered.headers.get("x-export-filtered")).toBe("false")
    expect(state.dbServiceCalls).toBe(0)
    expect(state.calls.map((c) => c.target)).toEqual(["rpc:is_admin", "rpc:list_admins", "rpc:admin_role_history"])

    const bytes = new Uint8Array(await unfiltered.arrayBuffer())
    expect([...bytes.slice(0, 3)]).toEqual([0xef, 0xbb, 0xbf])
    const text = new TextDecoder().decode(bytes.slice(3))
    expect(text.split("\r\n")[0]).toBe(ADMIN_ROLES_CSV_HEADERS.join(","))

    // Both staff directory and role-change governance records exported
    expect(text).toContain(`staff,${ADMIN_ID}`)
    expect(text).toContain(`role_change,${REVOKED_ID}`)

    // Formula neutralization verified
    expect(text).toContain("'=CMD|'/C calc'!A0 Đặng Ánh")
    expect(text).toContain('"\'\n+inject-revoke"')
    expect(text).toContain(`"'@SUM(1,2) cấp quyền tài chính"`)

    // Filtered export applies filters and sets X-Export-Filtered: true
    const filtered = await GET(
      new NextRequest("https://give.vn/admin/roles/export?role=finance&action=grant&q=finance@dos.me")
    )
    expect(filtered.status).toBe(200)
    expectPrivateHeaders(filtered)
    expect(filtered.headers.get("x-export-filtered")).toBe("true")
    expect(filtered.headers.get("content-disposition")).toBe(
      'attachment; filename="give-phan-quyen-nhan-su-finance-grant-tim-kiem.csv"'
    )
    const filteredText = new TextDecoder().decode((await filtered.arrayBuffer()).slice(3))
    expect(filteredText).toContain(`staff,${FINANCE_ID}`)
    expect(filteredText).toContain(`role_change,${FINANCE_ID}`)
    expect(filteredText).not.toContain(`staff,${ADMIN_ID}`)
    expect(filteredText).not.toContain(`role_change,${REVOKED_ID}`)
  })

  it("returns 401 on expired JWT (PGRST301/PGRST303) and 503 with sanitized { code } log on DB errors", async () => {
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {})

    // PGRST301 on is_admin -> 401
    state.handler = (call) => {
      if (call.target === "rpc:is_admin") return { error: { code: "PGRST301", message: "JWT expired" } }
      return undefined
    }
    const rejectedRbac = await GET(new NextRequest("https://give.vn/admin/roles/export"))
    expect(rejectedRbac.status).toBe(401)
    expectPrivateHeaders(rejectedRbac)
    expect(state.calls.map((c) => c.target)).toEqual(["rpc:is_admin"])

    // PGRST303 on list_admins -> 401
    state.calls.length = 0
    state.handler = (call) => {
      if (call.target === "rpc:is_admin") return { data: true }
      if (call.target === "rpc:list_admins") return { error: { code: "PGRST303", message: "JWT expired" } }
      return { data: [] }
    }
    const rejectedData = await GET(new NextRequest("https://give.vn/admin/roles/export"))
    expect(rejectedData.status).toBe(401)
    expectPrivateHeaders(rejectedData)

    // 57014 on admin_role_history -> 503 with sanitized { code } log
    state.handler = (call) => {
      if (call.target === "rpc:is_admin") return { data: true }
      if (call.target === "rpc:list_admins") return { data: STAFF_FIXTURES }
      if (call.target === "rpc:admin_role_history") {
        return { error: { code: "57014", message: "timeout secret=admin-jwt" } }
      }
      return { data: [] }
    }
    const dbFailure = await GET(new NextRequest("https://give.vn/admin/roles/export"))
    expect(dbFailure.status).toBe(503)
    expectPrivateHeaders(dbFailure)
    expect(errSpy).toHaveBeenCalledWith("admin roles export failed", { code: "57014" })

    errSpy.mockRestore()
  })
})
