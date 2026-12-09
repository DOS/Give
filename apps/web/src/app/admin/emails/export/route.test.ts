import { NextRequest } from "next/server"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { ADMIN_EMAIL_CSV_HEADERS } from "@/lib/admin-ops-health-workbench"
import type { OutboxRow } from "@/lib/email-outbox"
import { fakeDb, op, type Call, type Handler } from "@/test/fake-db"

const ADMIN_ID = "11111111-1111-4111-8111-111111111111"
const FINANCE_ID = "22222222-2222-4222-8222-222222222222"
const MOD_ID = "33333333-3333-4333-8333-333333333333"

const state = vi.hoisted(() => ({
  session: null as { user: { id: string; email: string; name: string }; accessToken: string } | null,
  userHandler: (() => undefined) as Handler,
  serviceHandler: (() => undefined) as Handler,
  userCalls: [] as Call[],
  serviceCalls: [] as Call[],
  tokens: [] as (string | undefined)[],
  dbServiceCalls: 0,
}))

vi.mock("@/lib/auth/session", () => ({
  getSession: vi.fn(async () => state.session),
}))
vi.mock("@/lib/supabase", () => ({
  dbAs: (token?: string) => {
    state.tokens.push(token)
    return fakeDb((call) => state.userHandler(call), state.userCalls)
  },
  dbService: () => {
    state.dbServiceCalls += 1
    return fakeDb((call) => state.serviceHandler(call), state.serviceCalls)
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

function makeRow(overrides: Partial<OutboxRow>): OutboxRow {
  return {
    id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
    kind: "donation_received",
    status: "dead",
    attempts: 7,
    max_attempts: 7,
    last_error: "=CMD|'/C calc'!A0 for leak.inside@bank.vn",
    recipient_email: "vip.raw.email@secret.vn",
    recipient_user_id: null,
    campaign_id: null,
    next_attempt_at: "2026-12-09T13:00:00.000Z",
    created_at: "2026-12-09T08:00:00.000Z",
    updated_at: "2026-12-09T09:00:00.000Z",
    dead_at: "2026-12-09T09:00:00.000Z",
    deferred_at: null,
    ...overrides,
  }
}

beforeEach(() => {
  state.session = {
    user: { id: ADMIN_ID, email: "admin@dos.me", name: "Admin" },
    accessToken: "admin-jwt",
  }
  state.userCalls.length = 0
  state.serviceCalls.length = 0
  state.tokens.length = 0
  state.dbServiceCalls = 0
  state.userHandler = (call) => {
    if (call.target === "rpc:is_admin") return { data: true }
    return undefined
  }
  state.serviceHandler = (call) => {
    if (call.target !== "outbox") return { data: [], count: 0 }
    const selectOpts = op(call, "select")?.[1] as { head?: boolean } | undefined
    const eqStatus = call.ops.find(([name, col]) => name === "eq" && col === "status")?.[2]
    if (selectOpts?.head) return { count: eqStatus === "dead" ? 1 : 0 }
    if (eqStatus === "dead") {
      return {
        data: [
          makeRow({}),
          makeRow({
            id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
            kind: "campaign_approved",
            last_error: "\n+inject",
            recipient_email: "second.user@example.com",
          }),
        ],
        count: 2,
      }
    }
    return { data: [], count: 0 }
  }
})

describe("GET /admin/emails/export (DOS/Give#467)", () => {
  it("is force-dynamic and returns 401 with all 6 private headers when unauthenticated without touching DB", async () => {
    expect(dynamic).toBe("force-dynamic")
    state.session = null

    const res = await GET(new NextRequest("https://give.vn/admin/emails/export"))
    expect(res.status).toBe(401)
    expectPrivateHeaders(res)
    expect(state.userCalls).toHaveLength(0)
    expect(state.dbServiceCalls).toBe(0)
  })

  it("returns 403 with all 6 private headers for finance and moderator staff BEFORE touching dbService()", async () => {
    for (const [id, token] of [
      [FINANCE_ID, "finance-jwt"],
      [MOD_ID, "mod-jwt"],
    ] as const) {
      state.userCalls.length = 0
      state.tokens.length = 0
      state.dbServiceCalls = 0
      state.session = { user: { id, email: "staff@dos.me", name: "Staff" }, accessToken: token }
      state.userHandler = (call) => {
        if (call.target === "rpc:is_admin") return { data: false }
        return undefined
      }

      const res = await GET(new NextRequest("https://give.vn/admin/emails/export"))
      expect(res.status).toBe(403)
      expectPrivateHeaders(res)
      expect(state.tokens).toEqual([token])
      expect(state.userCalls.map((c) => c.target)).toEqual(["rpc:is_admin"])
      expect(op(state.userCalls[0], "args")).toEqual([{ p_roles: ["admin"] }])
      expect(state.dbServiceCalls).toBe(0)
    }
  })

  it("exports UTF-8 BOM, DDE-safe CSV with STRICTLY masked emails (never raw email addresses) and 6 private headers", async () => {
    const res = await GET(new NextRequest("https://give.vn/admin/emails/export"))
    expect(res.status).toBe(200)
    expectPrivateHeaders(res)
    expect(res.headers.get("content-type")).toBe("text/csv; charset=utf-8")
    expect(res.headers.get("content-disposition")).toBe('attachment; filename="give-giam-sat-email.csv"')
    expect(res.headers.get("x-export-filtered")).toBe("false")
    expect(res.headers.get("x-give-truncated")).toBe("false")
    expect(state.dbServiceCalls).toBe(1)

    const bytes = new Uint8Array(await res.arrayBuffer())
    expect([...bytes.slice(0, 3)]).toEqual([0xef, 0xbb, 0xbf])
    const text = new TextDecoder().decode(bytes.slice(3))
    expect(text.split("\r\n")[0]).toBe(ADMIN_EMAIL_CSV_HEADERS.join(","))

    // Strictly masked — ZERO raw emails anywhere
    expect(text).not.toContain("vip.raw.email@secret.vn")
    expect(text).not.toContain("leak.inside@bank.vn")
    expect(text).not.toContain("second.user@example.com")
    expect(text).toContain("v•••@secret.vn")
    expect(text).toContain("l•••@bank.vn")
    expect(text).toContain("s•••@example.com")

    // Formula neutralization verified
    expect(text).toContain("'=CMD|'/C calc'!A0 for l•••@bank.vn")
    expect(text).toContain('"\'\n+inject"')

    // Filtered export sets X-Export-Filtered: true and filter filename
    const filtered = await GET(new NextRequest("https://give.vn/admin/emails/export?view=dead&kind=donation_received"))
    expect(filtered.status).toBe(200)
    expectPrivateHeaders(filtered)
    expect(filtered.headers.get("x-export-filtered")).toBe("true")
    expect(filtered.headers.get("content-disposition")).toBe(
      'attachment; filename="give-giam-sat-email-dead-donation-received.csv"'
    )
  })

  it("returns 401 on expired JWT (PGRST301) and 503 with sanitized { code } log on DB failure", async () => {
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {})

    state.userHandler = (call) => {
      if (call.target === "rpc:is_admin") return { error: { code: "PGRST301", message: "JWT expired" } }
      return undefined
    }
    const expired = await GET(new NextRequest("https://give.vn/admin/emails/export"))
    expect(expired.status).toBe(401)
    expectPrivateHeaders(expired)
    expect(state.dbServiceCalls).toBe(0)

    state.userHandler = (call) => {
      if (call.target === "rpc:is_admin") return { data: true }
      return undefined
    }
    state.serviceHandler = () => ({ error: { code: "57014", message: "sensitive postgres detail" } })
    const failed = await GET(new NextRequest("https://give.vn/admin/emails/export"))
    expect(failed.status).toBe(503)
    expectPrivateHeaders(failed)
    expect(errSpy).toHaveBeenCalledWith("admin emails export failed", { code: "57014" })

    errSpy.mockRestore()
  })
})
