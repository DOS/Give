import { NextRequest } from "next/server"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { ADMIN_PAYMENT_REQUESTS_CSV_HEADERS } from "@/lib/admin-payment-requests-workbench"
import { fakeDb, op, type Call, type Handler } from "@/test/fake-db"

const MOD_ID = "11111111-1111-4111-8111-111111111111"
const USER_ID = "22222222-2222-4222-8222-222222222222"
const CAMPAIGN_1 = "33333333-3333-4333-8333-333333333333"
const CAMPAIGN_2 = "44444444-4444-4444-8444-444444444444"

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
    throw new Error("dbService must never be called in /admin/payment-requests/export")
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

beforeEach(() => {
  state.session = {
    user: { id: MOD_ID, email: "mod@dos.me", name: "Kiểm duyệt" },
    accessToken: "mod-jwt",
  }
  state.calls.length = 0
  state.tokens.length = 0
  state.dbServiceCalls = 0
  state.handler = (call) => {
    if (call.target === "rpc:is_admin") return { data: true }
    if (call.target === "public_campaigns") {
      return {
        data: [
          {
            id: CAMPAIGN_1,
            slug: "du-an-tam-dung",
            title: "=SUM(1,2) Dự án tạm dừng",
            outcome_at: "2026-12-01T00:00:00.000Z",
            pledged_amount: 20_000_000,
            paid_amount: 4_000_000,
            refund_owed_amount: 1_500_000,
            backers_count: 18,
            payments_stopped_at: "2026-12-02T00:00:00.000Z",
            payments_stopped_note: "\nĐang kiểm tra, vui lòng chờ",
          },
          {
            id: CAMPAIGN_2,
            slug: "du-an-dang-thu",
            title: "Dự án đang thu",
            outcome_at: "2026-12-05T00:00:00.000Z",
            pledged_amount: 10_000_000,
            paid_amount: 8_000_000,
            refund_owed_amount: 0,
            backers_count: 24,
            payments_stopped_at: null,
            payments_stopped_note: null,
          },
        ],
      }
    }
    return { data: [] }
  }
})

describe("GET /admin/payment-requests/export (DOS/Give#468)", () => {
  it("is force-dynamic and returns 401 with all 6 private headers when signed out without touching DB", async () => {
    expect(dynamic).toBe("force-dynamic")
    state.session = null

    const res = await GET(new NextRequest("https://give.vn/admin/payment-requests/export"))
    expect(res.status).toBe(401)
    expectPrivateHeaders(res)
    expect(state.calls).toHaveLength(0)
    expect(state.dbServiceCalls).toBe(0)
  })

  it("returns 403 with all 6 private headers for non-staff callers BEFORE any campaign query", async () => {
    state.session = {
      user: { id: USER_ID, email: "user@dos.me", name: "Người dùng" },
      accessToken: "user-jwt",
    }
    state.handler = (call) => {
      if (call.target === "rpc:is_admin") return { data: false }
      return undefined
    }

    const res = await GET(new NextRequest("https://give.vn/admin/payment-requests/export"))
    expect(res.status).toBe(403)
    expectPrivateHeaders(res)
    expect(state.tokens).toEqual(["user-jwt"])
    expect(state.calls.map((c) => c.target)).toEqual(["rpc:is_admin"])
    expect(op(state.calls[0], "args")).toEqual([{ p_roles: ["moderator", "admin"] }])
    expect(state.dbServiceCalls).toBe(0)
  })

  it("exports UTF-8 BOM, RFC-4180, formula-safe CSV and honors active URL filters", async () => {
    const unfiltered = await GET(new NextRequest("https://give.vn/admin/payment-requests/export"))
    expect(unfiltered.status).toBe(200)
    expectPrivateHeaders(unfiltered)
    expect(unfiltered.headers.get("content-type")).toBe("text/csv; charset=utf-8")
    expect(unfiltered.headers.get("content-disposition")).toBe('attachment; filename="give-yeu-cau-thanh-toan.csv"')
    expect(unfiltered.headers.get("x-export-filtered")).toBe("false")
    expect(unfiltered.headers.get("x-give-truncated")).toBe("false")
    expect(state.dbServiceCalls).toBe(0)

    const bytes = new Uint8Array(await unfiltered.arrayBuffer())
    expect([...bytes.slice(0, 3)]).toEqual([0xef, 0xbb, 0xbf])
    const text = new TextDecoder().decode(bytes.slice(3))
    expect(text).toContain(ADMIN_PAYMENT_REQUESTS_CSV_HEADERS.join(","))
    expect(text).toContain('"\'=SUM(1,2) Dự án tạm dừng"')
    expect(text).toContain('"\'\nĐang kiểm tra, vui lòng chờ"')
    expect(text).toContain("du-an-dang-thu")

    const filtered = await GET(
      new NextRequest("https://give.vn/admin/payment-requests/export?state=stopped&q=ki%E1%BB%83m+tra&sort=refund_desc")
    )
    expect(filtered.status).toBe(200)
    expectPrivateHeaders(filtered)
    expect(filtered.headers.get("x-export-filtered")).toBe("true")
    expect(filtered.headers.get("content-disposition")).toBe(
      'attachment; filename="give-yeu-cau-thanh-toan-stopped-refund-desc-filtered.csv"'
    )
    const filteredText = new TextDecoder().decode(new Uint8Array(await filtered.arrayBuffer()).slice(3))
    expect(filteredText).toContain("du-an-tam-dung")
    expect(filteredText).not.toContain("du-an-dang-thu")
  })

  it("returns 401 on expired JWT (PGRST301/PGRST303) and 503 with sanitized { code } log on unexpected DB error during RBAC or data load", async () => {
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {})

    // Expired JWT on initial RBAC check (PGRST301) -> 401 before touching public_campaigns
    state.handler = (call) => {
      if (call.target === "rpc:is_admin") return { error: { code: "PGRST301", message: "JWT expired" } }
      return undefined
    }
    const rejectedRbac301 = await GET(new NextRequest("https://give.vn/admin/payment-requests/export"))
    expect(rejectedRbac301.status).toBe(401)
    expectPrivateHeaders(rejectedRbac301)
    expect(state.calls.map((c) => c.target)).toEqual(["rpc:is_admin"])

    // Expired JWT on initial RBAC check (PGRST303) -> 401
    state.calls.length = 0
    state.handler = (call) => {
      if (call.target === "rpc:is_admin") return { error: { code: "PGRST303", message: "JWT expired" } }
      return undefined
    }
    const rejectedRbac303 = await GET(new NextRequest("https://give.vn/admin/payment-requests/export"))
    expect(rejectedRbac303.status).toBe(401)
    expectPrivateHeaders(rejectedRbac303)
    expect(state.calls.map((c) => c.target)).toEqual(["rpc:is_admin"])

    // Unexpected DB error on initial RBAC check (57014) -> 503 (never 403) + sanitized { code } log
    state.calls.length = 0
    state.handler = (call) => {
      if (call.target === "rpc:is_admin") return { error: { code: "57014", message: "sensitive postgres detail" } }
      return undefined
    }
    const failedRbac = await GET(new NextRequest("https://give.vn/admin/payment-requests/export"))
    expect(failedRbac.status).toBe(503)
    expectPrivateHeaders(failedRbac)
    expect(state.calls.map((c) => c.target)).toEqual(["rpc:is_admin"])
    expect(errSpy).toHaveBeenCalledWith("admin payment-requests export failed", { code: "57014" })

    // Expired JWT on campaign query -> 401
    errSpy.mockClear()
    state.handler = (call) => {
      if (call.target === "rpc:is_admin") return { data: true }
      if (call.target === "public_campaigns") return { error: { code: "PGRST301", message: "JWT expired" } }
      return { data: [] }
    }
    const rejectedData = await GET(new NextRequest("https://give.vn/admin/payment-requests/export"))
    expect(rejectedData.status).toBe(401)
    expectPrivateHeaders(rejectedData)

    // Unexpected DB error on campaign query -> 503 + sanitized { code } log
    state.handler = (call) => {
      if (call.target === "rpc:is_admin") return { data: true }
      if (call.target === "public_campaigns") return { error: { code: "57014", message: "sensitive postgres detail" } }
      return { data: [] }
    }
    const failedData = await GET(new NextRequest("https://give.vn/admin/payment-requests/export"))
    expect(failedData.status).toBe(503)
    expectPrivateHeaders(failedData)
    expect(errSpy).toHaveBeenCalledWith("admin payment-requests export failed", { code: "57014" })

    errSpy.mockRestore()
  })
})
