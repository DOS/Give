import { NextRequest } from "next/server"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { ADMIN_INBOUND_CSV_HEADERS } from "@/lib/admin-ops-health-workbench"
import type { ParkedInboundEvent } from "@/lib/inbound"
import { FINANCE_ROLES } from "@/lib/receiving-accounts"
import { fakeDb, op, type Call, type Handler } from "@/test/fake-db"

const FINANCE_ID = "11111111-1111-4111-8111-111111111111"
const MOD_ID = "22222222-2222-4222-8222-222222222222"
const ACCOUNT_1 = "33333333-3333-4333-8333-333333333333"
const SHA = "ef".repeat(32)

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
    throw new Error("dbService must never be called in /admin/inbound/export")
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

function makeEvent(overrides: Partial<ParkedInboundEvent> = {}): ParkedInboundEvent {
  return {
    id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
    channel: "statement_import",
    dedupe_key: `v1:${ACCOUNT_1}:${SHA}:part1of3:2026-12-01..2026-12-02`,
    received_at: "2026-12-08T01:00:00.000Z",
    attempts: 10,
    last_attempt_at: "2026-12-08T02:00:00.000Z",
    last_error: "=CMD|'/C calc'!A0",
    parked_at: "2026-12-08T02:00:01.000Z",
    ...overrides,
  }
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
    if (call.target === "parked_inbound_events") {
      return {
        data: [
          makeEvent(),
          makeEvent({
            id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
            channel: "payos",
            dedupe_key: "payos:999",
            last_error: "\n+inject",
          }),
        ],
        count: 2,
      }
    }
    if (call.target === "receiving_accounts") {
      return {
        data: [{ id: ACCOUNT_1, bank_bin: "970436", account_number: "0011001234567", account_name: "@EVIL QUY" }],
      }
    }
    return { data: [] }
  }
})

describe("GET /admin/inbound/export (DOS/Give#467)", () => {
  it("is force-dynamic and returns 401 with all 6 private headers when signed out without touching DB", async () => {
    expect(dynamic).toBe("force-dynamic")
    state.session = null

    const res = await GET(new NextRequest("https://give.vn/admin/inbound/export"))
    expect(res.status).toBe(401)
    expectPrivateHeaders(res)
    expect(state.calls).toHaveLength(0)
    expect(state.dbServiceCalls).toBe(0)
  })

  it("returns 403 with all 6 private headers for non-finance/non-admin staff BEFORE any parked query", async () => {
    state.session = {
      user: { id: MOD_ID, email: "mod@dos.me", name: "Kiểm duyệt" },
      accessToken: "mod-jwt",
    }
    state.handler = (call) => {
      if (call.target === "rpc:is_admin") return { data: false }
      return undefined
    }

    const res = await GET(new NextRequest("https://give.vn/admin/inbound/export"))
    expect(res.status).toBe(403)
    expectPrivateHeaders(res)
    expect(state.tokens).toEqual(["mod-jwt"])
    expect(state.calls.map((c) => c.target)).toEqual(["rpc:is_admin"])
    expect(op(state.calls[0], "args")).toEqual([{ p_roles: [...FINANCE_ROLES] }])
    expect(state.dbServiceCalls).toBe(0)
  })

  it("exports UTF-8 BOM, DDE-safe CSV for finance staff without ever reading audit_log, listStaff, or dbService", async () => {
    const res = await GET(new NextRequest("https://give.vn/admin/inbound/export"))
    expect(res.status).toBe(200)
    expectPrivateHeaders(res)
    expect(res.headers.get("content-type")).toBe("text/csv; charset=utf-8")
    expect(res.headers.get("content-disposition")).toBe('attachment; filename="give-su-kien-tien-vao-bi-dung.csv"')
    expect(res.headers.get("x-export-filtered")).toBe("false")
    expect(res.headers.get("x-give-truncated")).toBe("false")
    expect(state.dbServiceCalls).toBe(0)
    expect(state.calls.map((c) => c.target)).toEqual(["rpc:is_admin", "parked_inbound_events", "receiving_accounts"])

    const bytes = new Uint8Array(await res.arrayBuffer())
    expect([...bytes.slice(0, 3)]).toEqual([0xef, 0xbb, 0xbf])
    const text = new TextDecoder().decode(bytes.slice(3))
    expect(text.split("\r\n")[0]).toBe(ADMIN_INBOUND_CSV_HEADERS.join(","))
    expect(text).toContain("'=CMD|'/C calc'!A0")
    expect(text).toContain('"\'\n+inject"')
    expect(text).toContain("****4567")
    expect(text).toContain("1/3")

    // Filtered export sets X-Export-Filtered: true and filter filename
    const filtered = await GET(
      new NextRequest("https://give.vn/admin/inbound/export?channel=statement_import&error=other")
    )
    expect(filtered.status).toBe(200)
    expectPrivateHeaders(filtered)
    expect(filtered.headers.get("x-export-filtered")).toBe("true")
    expect(filtered.headers.get("content-disposition")).toBe(
      'attachment; filename="give-su-kien-tien-vao-bi-dung-statement-import-other.csv"'
    )
  })

  it("returns 401 on expired JWT (PGRST303) and 503 with sanitized { code } log on DB failure", async () => {
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {})

    state.handler = (call) => {
      if (call.target === "rpc:is_admin") return { data: true }
      if (call.target === "parked_inbound_events") return { error: { code: "PGRST303", message: "JWT expired" } }
      return { data: [] }
    }
    const expired = await GET(new NextRequest("https://give.vn/admin/inbound/export"))
    expect(expired.status).toBe(401)
    expectPrivateHeaders(expired)

    state.handler = (call) => {
      if (call.target === "rpc:is_admin") return { data: true }
      if (call.target === "parked_inbound_events") {
        return { error: { code: "57014", message: "sensitive postgres detail" } }
      }
      return { data: [] }
    }
    const failed = await GET(new NextRequest("https://give.vn/admin/inbound/export"))
    expect(failed.status).toBe(503)
    expectPrivateHeaders(failed)
    expect(errSpy).toHaveBeenCalledWith("admin inbound export failed", { code: "57014" })

    errSpy.mockRestore()
  })
})
