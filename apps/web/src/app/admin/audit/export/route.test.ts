import { NextRequest } from "next/server"
import { beforeEach, describe, expect, it, vi } from "vitest"

import {
  ADMIN_AUDIT_COLUMNS,
  ADMIN_AUDIT_CSV_HEADERS,
  ADMIN_AUDIT_EXPORT_MAX_ROWS,
  REDACTED_VALUE,
} from "@/lib/admin-audit"
import type { AuditEntry } from "@/lib/statement-import"
import { fakeDb, op, type Call, type Handler } from "@/test/fake-db"

const ADMIN_ID = "11111111-1111-4111-8111-111111111111"
const MOD_ID = "22222222-2222-4222-8222-222222222222"
const ENTITY_ID = "33333333-3333-4333-8333-333333333333"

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
    throw new Error("dbService must never be called in /admin/audit/export")
  },
}))

const { GET, dynamic } = await import("./route")

function expectPrivateHeaders(res: Response) {
  expect(res.headers.get("cache-control")).toBe("private, no-store")
  expect(res.headers.get("vary")).toBe("Cookie")
  expect(res.headers.get("referrer-policy")).toBe("no-referrer")
  expect(res.headers.get("x-content-type-options")).toBe("nosniff")
  expect(res.headers.get("x-robots-tag")).toBe("noindex, nofollow")
}

function makeEntry(overrides: Partial<AuditEntry> & { id: number }): AuditEntry {
  return {
    actor_id: ADMIN_ID,
    action: "bank_transaction.manual_match",
    entity: "bank_transaction",
    entity_id: ENTITY_ID,
    before: { bucket: "unmatched_in", raw_memo: "MBVCB.SECRET.MEMO", account_number: "0123456789" },
    after: {
      bucket: "received",
      amount: 500_000,
      email: "donor@example.vn",
      shipping_address: "123 Lê Lợi, Q1",
      reason: "=SUM(1,2) liên hệ 0912345678",
    },
    created_at: "2026-11-10T04:00:00.000Z",
    ...overrides,
  }
}

beforeEach(() => {
  state.session = {
    user: { id: ADMIN_ID, email: "admin@dos.me", name: "Quản trị" },
    accessToken: "admin-jwt",
  }
  state.calls.length = 0
  state.tokens.length = 0
  state.dbServiceCalls = 0
  state.handler = (call) => {
    if (call.target === "rpc:is_admin") return { data: true }
    if (call.target === "rpc:list_admins") {
      return {
        data: [
          {
            user_id: ADMIN_ID,
            role: "admin",
            created_at: "2026-10-01T00:00:00Z",
            email: "admin@dos.me",
            display_name: "Nguyễn An",
          },
        ],
      }
    }
    if (call.target === "audit_log") return { data: [] }
    return undefined
  }
})

describe("GET /admin/audit/export (DOS/Give#421)", () => {
  it("is force-dynamic and returns 401 with all 5 private headers when signed out without touching DB", async () => {
    expect(dynamic).toBe("force-dynamic")
    state.session = null

    const res = await GET(new NextRequest("https://give.vn/admin/audit/export"))
    expect(res.status).toBe(401)
    expectPrivateHeaders(res)
    expect(state.calls).toHaveLength(0)
    expect(state.dbServiceCalls).toBe(0)
  })

  it("returns 404 with private headers for non-admin callers (moderator/finance/user) without querying audit_log", async () => {
    state.session = {
      user: { id: MOD_ID, email: "mod@dos.me", name: "Kiểm duyệt" },
      accessToken: "mod-jwt",
    }
    state.handler = (call) => {
      if (call.target === "rpc:is_admin") return { data: false }
      return undefined
    }

    const res = await GET(new NextRequest("https://give.vn/admin/audit/export"))
    expect(res.status).toBe(404)
    expectPrivateHeaders(res)
    expect(state.tokens).toEqual(["mod-jwt"])
    expect(state.calls.map((c) => c.target)).toEqual(["rpc:is_admin"])
    expect(op(state.calls[0], "args")).toEqual([{ p_roles: ["admin"] }])
    expect(state.dbServiceCalls).toBe(0)
  })

  it("returns 400 with private headers when an admin passes a malformed entity_id without querying audit_log", async () => {
    const res = await GET(new NextRequest("https://give.vn/admin/audit/export?entity_id=not-a-uuid"))
    expect(res.status).toBe(400)
    expectPrivateHeaders(res)
    expect(state.calls.some((c) => c.target === "audit_log")).toBe(false)
    expect(state.dbServiceCalls).toBe(0)
  })

  it("exports UTF-8 BOM, DDE-safe, recursively redacted CSV aligned with filters and strict private headers", async () => {
    state.handler = (call) => {
      if (call.target === "rpc:is_admin") return { data: true }
      if (call.target === "rpc:list_admins") {
        return {
          data: [
            {
              user_id: ADMIN_ID,
              role: "admin",
              created_at: "2026-10-01T00:00:00Z",
              email: "admin@dos.me",
              display_name: "Nguyễn An",
            },
          ],
        }
      }
      if (call.target === "audit_log") {
        return { data: [makeEntry({ id: 99 })] }
      }
      return undefined
    }

    const req = new NextRequest(
      `https://give.vn/admin/audit/export?domain=reconciliation&entity=bank_transaction&entity_id=${ENTITY_ID}&actor=${ADMIN_ID}&from=2026-11-01&to=2026-11-30`
    )
    const res = await GET(req)

    expect(res.status).toBe(200)
    expectPrivateHeaders(res)
    expect(res.headers.get("content-type")).toBe("text/csv; charset=utf-8")
    expect(res.headers.get("content-disposition")).toBe(
      'attachment; filename="give-nhat-ky-kiem-toan-reconciliation-bank-transaction-2026-11-01-2026-11-30.csv"'
    )
    expect(res.headers.get("x-export-truncated")).toBeNull()
    expect(state.dbServiceCalls).toBe(0)

    const auditCall = state.calls.find((c) => c.target === "audit_log")!
    expect(op(auditCall, "select")?.[0]).toBe(ADMIN_AUDIT_COLUMNS)
    expect(auditCall.ops).toContainEqual(["eq", "entity", "bank_transaction"])
    expect(auditCall.ops).toContainEqual(["eq", "entity_id", ENTITY_ID])
    expect(auditCall.ops).toContainEqual(["eq", "actor_id", ADMIN_ID])
    expect(auditCall.ops).toContainEqual(["gte", "created_at", "2026-10-31T17:00:00.000Z"])
    expect(auditCall.ops).toContainEqual(["lt", "created_at", "2026-11-30T17:00:00.000Z"])
    expect(auditCall.ops).toContainEqual(["order", "id", { ascending: false }])

    const bytes = new Uint8Array(await res.arrayBuffer())
    expect([...bytes.slice(0, 3)]).toEqual([0xef, 0xbb, 0xbf])

    const text = new TextDecoder().decode(bytes.slice(3))
    expect(text).toContain(ADMIN_AUDIT_CSV_HEADERS.join(","))
    expect(text).toContain("Nguyễn An (Quản trị viên)")
    expect(text).toContain(REDACTED_VALUE)
    expect(text).not.toContain("admin@dos.me")
    expect(text).not.toContain("donor@example.vn")
    expect(text).not.toContain("MBVCB.SECRET.MEMO")
    expect(text).not.toContain("0123456789")
    expect(text).not.toContain("123 Lê Lợi")
    expect(text).not.toContain("0912345678")
  })

  it("caps export at 5,000 rows via id DESC keyset pagination and sets X-Export-Truncated only when lookahead overflows", async () => {
    const totalRows = ADMIN_AUDIT_EXPORT_MAX_ROWS + 1
    const all = Array.from({ length: totalRows }, (_, i) => makeEntry({ id: totalRows - i }))

    state.handler = (call) => {
      if (call.target === "rpc:is_admin") return { data: true }
      if (call.target === "rpc:list_admins") return { data: [] }
      if (call.target === "audit_log") {
        const ltId = op(call, "lt")?.[1] as number | undefined
        const limit = (op(call, "limit")?.[0] as number | undefined) ?? 500
        const filtered = ltId === undefined ? all : all.filter((r) => r.id < ltId)
        return { data: filtered.slice(0, limit) }
      }
      return undefined
    }

    const res = await GET(new NextRequest("https://give.vn/admin/audit/export"))
    expect(res.status).toBe(200)
    expectPrivateHeaders(res)
    expect(res.headers.get("x-export-truncated")).toBe("true")

    const lines = (await res.text()).replace(/^\uFEFF/, "").split("\r\n")
    // 1 header row + 5,000 data rows
    expect(lines).toHaveLength(ADMIN_AUDIT_EXPORT_MAX_ROWS + 1)
    expect(lines[1]?.startsWith(`${totalRows},`)).toBe(true)
    expect(lines.at(-1)?.startsWith("2,")).toBe(true)
  })

  it("returns 401 on rejected session error and 503 on unexpected DB error with private headers", async () => {
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {})

    state.handler = (call) => {
      if (call.target === "rpc:is_admin") return { data: true }
      if (call.target === "audit_log") return { error: { code: "PGRST301", message: "JWT expired" } }
      return { data: [] }
    }
    const rejected = await GET(new NextRequest("https://give.vn/admin/audit/export"))
    expect(rejected.status).toBe(401)
    expectPrivateHeaders(rejected)

    state.handler = (call) => {
      if (call.target === "rpc:is_admin") return { data: true }
      if (call.target === "audit_log") return { error: { code: "57014", message: "statement timeout" } }
      return { data: [] }
    }
    const failed = await GET(new NextRequest("https://give.vn/admin/audit/export"))
    expect(failed.status).toBe(503)
    expectPrivateHeaders(failed)
    expect(warnSpy).toHaveBeenCalledWith("admin audit export failed", { code: "57014" })
    warnSpy.mockRestore()
  })
})
