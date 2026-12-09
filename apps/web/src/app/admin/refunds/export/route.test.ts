import { NextRequest } from "next/server"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { ADMIN_REFUNDS_CSV_HEADERS, UNEXPLAINED_SCAN_LIMIT } from "@/lib/admin-refunds-workbench"
import { FINANCE_ROLES } from "@/lib/receiving-accounts"
import { fakeDb, op, type Call, type Handler } from "@/test/fake-db"

const FINANCE_ID = "11111111-1111-4111-8111-111111111111"
const MOD_ID = "22222222-2222-4222-8222-222222222222"
const CAMP_1 = "aaaaaaaa-0000-4000-8000-000000000001"
const CAMP_2 = "aaaaaaaa-0000-4000-8000-000000000002"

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
    throw new Error("dbService must never be called in /admin/refunds/export")
  },
}))

const { GET, dynamic } = await import("./route")

function expectAllSixPrivateHeaders(res: Response) {
  expect(res.headers.get("cache-control")).toBe("private, no-store, max-age=0")
  expect(res.headers.get("pragma")).toBe("no-cache")
  expect(res.headers.get("vary")).toBe("Cookie")
  expect(res.headers.get("x-content-type-options")).toBe("nosniff")
  expect(res.headers.get("referrer-policy")).toBe("no-referrer")
  expect(res.headers.get("x-robots-tag")).toBe("noindex, nofollow")
}

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(new Date("2026-12-10T12:00:00.000Z"))
  state.session = {
    user: { id: FINANCE_ID, email: "finance@dos.me", name: "Tài chính" },
    accessToken: "finance-jwt",
  }
  state.calls.length = 0
  state.tokens.length = 0
  state.dbServiceCalls = 0
  state.handler = (call) => {
    if (call.target === "rpc:is_admin") return { data: true }
    if (call.target === "bank_transactions") {
      return {
        data: [
          { campaign_id: CAMP_1, amount: "600000", booked_at: "2026-12-01T08:00:00.000Z", returned: [] },
          { campaign_id: CAMP_2, amount: "200000", booked_at: "2026-12-09T08:00:00.000Z", returned: [] },
        ],
      }
    }
    if (call.target === "rpc:managed_campaigns") {
      return {
        data: [
          { id: CAMP_1, title: "+Quỹ Ánh Sáng", status: "live" },
          { id: CAMP_2, title: "=SUM(A1:A2)", status: "closed" },
        ],
      }
    }
    return { data: [] }
  }
})

afterEach(() => {
  vi.useRealTimers()
})

describe("GET /admin/refunds/export (DOS/Give#465)", () => {
  it("is force-dynamic and returns 401 with all 6 private headers when unauthenticated without touching DB", async () => {
    expect(dynamic).toBe("force-dynamic")
    state.session = null

    const res = await GET(new NextRequest("https://give.vn/admin/refunds/export"))
    expect(res.status).toBe(401)
    expectAllSixPrivateHeaders(res)
    expect(state.calls).toHaveLength(0)
    expect(state.dbServiceCalls).toBe(0)
  })

  it("returns 403 with all 6 private headers for non-finance/non-admin callers BEFORE querying bank_transactions", async () => {
    state.session = {
      user: { id: MOD_ID, email: "mod@dos.me", name: "Kiểm duyệt" },
      accessToken: "mod-jwt",
    }
    state.handler = (call) => (call.target === "rpc:is_admin" ? { data: false } : undefined)

    const res = await GET(new NextRequest("https://give.vn/admin/refunds/export"))
    expect(res.status).toBe(403)
    expectAllSixPrivateHeaders(res)
    expect(state.tokens).toEqual(["mod-jwt"])
    expect(state.calls.map((c) => c.target)).toEqual(["rpc:is_admin"])
    expect(op(state.calls[0], "args")).toEqual([{ p_roles: FINANCE_ROLES }])
    expect(state.dbServiceCalls).toBe(0)
  })

  it("exports UTF-8 BOM, formula-safe CSV with Content-Disposition date filename and omits X-Export-Truncated when not truncated", async () => {
    const res = await GET(new NextRequest("https://give.vn/admin/refunds/export"))
    expect(res.status).toBe(200)
    expectAllSixPrivateHeaders(res)
    expect(res.headers.get("content-type")).toBe("text/csv; charset=utf-8")
    expect(res.headers.get("content-disposition")).toBe('attachment; filename="give-admin-refunds-2026-12-10.csv"')
    expect(res.headers.get("x-export-truncated")).toBeNull()
    expect(state.dbServiceCalls).toBe(0)

    const bytes = new Uint8Array(await res.arrayBuffer())
    expect([...bytes.slice(0, 3)]).toEqual([0xef, 0xbb, 0xbf])
    const text = new TextDecoder().decode(bytes.slice(3))
    const lines = text.split("\r\n")
    expect(lines).toHaveLength(3)
    expect(lines[0]).toBe(ADMIN_REFUNDS_CSV_HEADERS.join(","))
    expect(lines[1]).toContain("'+Quỹ Ánh Sáng")
    expect(lines[2]).toContain("'=SUM(A1:A2)")
  })

  it("applies aging, status, q, and sort query params to exported CSV rows", async () => {
    const res = await GET(
      new NextRequest("https://give.vn/admin/refunds/export?aging=overdue_7d&status=live&q=Anh+Sang&sort=amount_desc")
    )
    expect(res.status).toBe(200)
    expectAllSixPrivateHeaders(res)

    const text = new TextDecoder().decode(new Uint8Array(await res.arrayBuffer()).slice(3))
    const lines = text.split("\r\n")
    expect(lines).toHaveLength(2)
    expect(lines[1]).toContain(CAMP_1)
    expect(text).not.toContain(CAMP_2)
  })

  it("sets X-Export-Truncated: true when scan hits UNEXPLAINED_SCAN_LIMIT", async () => {
    const rows = Array.from({ length: UNEXPLAINED_SCAN_LIMIT }, (_, i) => ({
      campaign_id: CAMP_1,
      amount: "1000",
      booked_at: `2026-12-01T00:00:${String(i % 60).padStart(2, "0")}.000Z`,
      returned: [],
    }))
    state.handler = (call) => {
      if (call.target === "rpc:is_admin") return { data: true }
      if (call.target === "bank_transactions") return { data: rows }
      if (call.target === "rpc:managed_campaigns") {
        return { data: [{ id: CAMP_1, title: "Quỹ Lớn", status: "live" }] }
      }
      return { data: [] }
    }

    const res = await GET(new NextRequest("https://give.vn/admin/refunds/export"))
    expect(res.status).toBe(200)
    expectAllSixPrivateHeaders(res)
    expect(res.headers.get("x-export-truncated")).toBe("true")
  })

  it("returns 401 on expired JWT (PGRST301/PGRST303) and 503 on DB error logging only sanitized { code }", async () => {
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {})

    state.handler = (call) =>
      call.target === "rpc:is_admin" ? { error: { code: "PGRST301", message: "JWT expired" } } : undefined
    const expiredRbac = await GET(new NextRequest("https://give.vn/admin/refunds/export"))
    expect(expiredRbac.status).toBe(401)
    expectAllSixPrivateHeaders(expiredRbac)

    state.handler = (call) => {
      if (call.target === "rpc:is_admin") return { data: true }
      if (call.target === "bank_transactions") return { error: { code: "PGRST303", message: "JWT expired" } }
      return { data: [] }
    }
    const expiredData = await GET(new NextRequest("https://give.vn/admin/refunds/export"))
    expect(expiredData.status).toBe(401)
    expectAllSixPrivateHeaders(expiredData)

    state.handler = (call) => {
      if (call.target === "rpc:is_admin") return { data: true }
      if (call.target === "bank_transactions") {
        return { error: { code: "57014", message: "timeout with sensitive detail" } }
      }
      return { data: [] }
    }
    const failed = await GET(new NextRequest("https://give.vn/admin/refunds/export"))
    expect(failed.status).toBe(503)
    expectAllSixPrivateHeaders(failed)
    expect(errSpy).toHaveBeenCalledWith("admin refunds export failed", { code: "57014" })

    errSpy.mockRestore()
  })
})
