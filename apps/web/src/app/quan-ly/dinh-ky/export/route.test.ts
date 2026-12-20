import { NextRequest } from "next/server"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { MONTHLY_PLANS_CSV_HEADERS, PLAN_CONTRIBUTIONS_MAX_ROWS } from "@/lib/monthly-plans-hub"
import { fakeDb, op, type Call, type Handler } from "@/test/fake-db"

const USER = "11111111-1111-4111-8111-111111111111"
const CAMP_LIVE = "22222222-2222-4222-8222-222222222221"
const CAMP_SUSP = "22222222-2222-4222-8222-222222222222"
const PLAN_ACTIVE = "44444444-4444-4444-8444-444444444441"
const PLAN_ENDED = "44444444-4444-4444-8444-444444444442"

const state = vi.hoisted(() => ({
  session: null as { user: { id: string; email: string | null; name: string | null }; accessToken: string } | null,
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
    throw new Error("dbService must NEVER be called in /quan-ly/dinh-ky/export")
  },
}))

const { GET, dynamic } = await import("./route")

function makeRequest(query = "") {
  return new NextRequest(`https://give.vn/quan-ly/dinh-ky/export${query ? `?${query}` : ""}`)
}

function expectAllPrivateHeaders(res: Response) {
  expect(res.headers.get("cache-control")).toBe("private, no-store, max-age=0")
  expect(res.headers.get("pragma")).toBe("no-cache")
  expect(res.headers.get("vary")).toBe("Cookie")
  expect(res.headers.get("x-content-type-options")).toBe("nosniff")
  expect(res.headers.get("referrer-policy")).toBe("no-referrer")
  expect(res.headers.get("x-robots-tag")).toBe("noindex, nofollow")
}

function makePlan(overrides: Record<string, unknown> = {}) {
  return {
    id: PLAN_ACTIVE,
    campaign_id: CAMP_LIVE,
    amount: 200_000,
    day_of_month: 5,
    status: "active",
    ended_reason: null,
    next_period: "2026-12-01",
    created_at: "2026-10-05T01:00:00.000Z",
    ended_at: null,
    campaign: {
      slug: "bua-trua-cho-em",
      title: "Bữa trưa cho em",
      status: "live",
      ends_at: "2027-06-30T17:00:00.000Z",
    },
    ...overrides,
  }
}

function makeContribution(id: string, overrides: Record<string, unknown> = {}) {
  return {
    id,
    kind: "donation",
    campaign_id: CAMP_LIVE,
    reference_code: "GVPLAN001",
    intended_amount: 200_000,
    received_amount: 200_000,
    status: "received",
    is_anonymous: false,
    created_at: "2026-11-05T01:00:00.000Z",
    plan_id: PLAN_ACTIVE,
    plan_period: "2026-11-01",
    campaign: { slug: "bua-trua-cho-em", title: "Bữa trưa cho em", status: "live" },
    ...overrides,
  }
}

beforeEach(() => {
  state.session = {
    user: { id: USER, email: "donor@example.vn", name: "Minh" },
    accessToken: "donor-jwt",
  }
  state.calls.length = 0
  state.tokens.length = 0
  state.dbServiceCalls = 0
  state.handler = () => ({ data: [] })
})

describe("GET /quan-ly/dinh-ky/export (DOS/Give#444)", () => {
  it("is force-dynamic and returns 401 with all private headers when unauthenticated without touching DB", async () => {
    expect(dynamic).toBe("force-dynamic")
    state.session = null

    const res = await GET(makeRequest())
    expect(res.status).toBe(401)
    expectAllPrivateHeaders(res)
    expect(await res.text()).toBe("")
    expect(state.calls).toHaveLength(0)
    expect(state.dbServiceCalls).toBe(0)
  })

  it("returns 401 with all private headers on expired/invalid JWT (PGRST301 / PGRST303)", async () => {
    for (const code of ["PGRST301", "PGRST303"]) {
      state.handler = () => ({ error: { code, message: "JWT rejected" } })
      const res = await GET(makeRequest())
      expect(res.status).toBe(401)
      expectAllPrivateHeaders(res)
      expect(await res.text()).toBe("")
    }
  })

  it("fails closed with 503 and all private headers on DB error (never fabricates empty CSV)", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {})
    state.handler = () => ({ error: { code: "57014", message: "statement timeout" } })

    const res = await GET(makeRequest())
    expect(res.status).toBe(503)
    expectAllPrivateHeaders(res)
    expect(await res.text()).toBe("")
    expect(spy).toHaveBeenCalledTimes(1)
    spy.mockRestore()
  })

  it("exports UTF-8 BOM, DDE-safe, zero-PII CSV with honest VND totals, gated statement URLs, and X-Give-Truncated: false", async () => {
    state.handler = (call) => {
      if (call.target === "donation_plans") {
        return {
          data: [
            makePlan(),
            makePlan({
              id: PLAN_ENDED,
              campaign_id: CAMP_SUSP,
              status: "ended",
              ended_reason: "donor_cancelled",
              campaign: { slug: "tam-dung", title: "Tạm dừng", status: "suspended", ends_at: null },
            }),
          ],
        }
      }
      if (call.target === "contributions") {
        return {
          data: [
            makeContribution("c-1", {
              reference_code: "GVREC0001",
              status: "received",
              intended_amount: 200_000,
              received_amount: 200_000,
              campaign: { slug: "bua-trua-cho-em", title: "=cmd|'/C calc'!A0", status: "live" },
            }),
            makeContribution("c-2", {
              plan_id: PLAN_ENDED,
              campaign_id: CAMP_SUSP,
              reference_code: "GVAWT0002",
              status: "awaiting_transfer",
              intended_amount: 300_000,
              received_amount: 300_000, // non-received MUST export 0 confirmed VND
              is_anonymous: true,
              campaign: { slug: "tam-dung", title: "Tạm dừng", status: "suspended" },
            }),
          ],
        }
      }
      return { data: [] }
    }

    const res = await GET(makeRequest())
    expect(res.status).toBe(200)
    expectAllPrivateHeaders(res)
    expect(res.headers.get("content-type")).toBe("text/csv; charset=utf-8")
    expect(res.headers.get("content-disposition")).toBe('attachment; filename="give-ung-ho-hang-thang.csv"')
    expect(res.headers.get("x-give-truncated")).toBe("false")
    expect(state.tokens).toEqual(["donor-jwt"])
    expect(state.dbServiceCalls).toBe(0)

    const contribCall = state.calls.find((c) => c.target === "contributions")!
    expect(contribCall.ops).toContainEqual(["eq", "contributor_user_id", USER])
    expect(contribCall.ops).toContainEqual(["not", "plan_id", "is", null])
    const select = String(op(contribCall, "select")?.[0] ?? "")
    expect(select).not.toContain("*")
    for (const pii of ["shipping_address", "guest_email", "guest_name", "status_token_hash"]) {
      expect(select).not.toContain(pii)
    }

    const bytes = new Uint8Array(await res.arrayBuffer())
    expect([...bytes.slice(0, 3)]).toEqual([0xef, 0xbb, 0xbf])
    const body = new TextDecoder("utf-8", { ignoreBOM: true }).decode(bytes)
    const lines = body.slice(1).split("\r\n")
    expect(lines[0]).toBe(MONTHLY_PLANS_CSV_HEADERS.join(","))
    expect(lines).toHaveLength(3)
    expect(body).toContain("'=cmd|'/C calc'!A0")
    expect(lines[1]).toContain(",GVREC0001,200000,200000,Đã nhận,Không,")
    expect(lines[1]).toContain("/chien-dich/bua-trua-cho-em/sao-ke")
    expect(lines[2]).toContain(",GVAWT0002,300000,0,Chờ chuyển khoản,Có,")
    expect(lines[2]).not.toContain("/chien-dich/tam-dung/sao-ke")
  })

  it("filters export by ?status=active and skips contributions scan when no plans match", async () => {
    state.handler = (call) => {
      if (call.target === "donation_plans") return { data: [makePlan({ status: "active" })] }
      return { data: [] }
    }

    const endedRes = await GET(makeRequest("status=ended"))
    expect(endedRes.status).toBe(200)
    expectAllPrivateHeaders(endedRes)
    expect(endedRes.headers.get("content-disposition")).toBe('attachment; filename="give-ung-ho-hang-thang-ended.csv"')
    expect(endedRes.headers.get("x-give-truncated")).toBe("false")
    expect(state.calls.some((c) => c.target === "contributions")).toBe(false)

    state.calls.length = 0
    const activeRes = await GET(makeRequest("status=active"))
    expect(activeRes.status).toBe(200)
    expect(activeRes.headers.get("content-disposition")).toBe(
      'attachment; filename="give-ung-ho-hang-thang-active.csv"'
    )
    const contribCall = state.calls.find((c) => c.target === "contributions")!
    expect(contribCall.ops).toContainEqual(["in", "plan_id", [PLAN_ACTIVE]])
  })

  it("keyset-paginates up to 5,000 rows and sets X-Give-Truncated accurately", async () => {
    const runWithTotal = async (total: number) => {
      const allRows = Array.from({ length: total }, (_, idx) =>
        makeContribution(`33333333-3333-4333-8333-${String(total - idx).padStart(12, "0")}`, {
          reference_code: `GV${String(idx).padStart(7, "2")}`,
          created_at: new Date(Date.UTC(2026, 10, 20, 0, 0, 0) - idx * 1000).toISOString(),
        })
      )
      let offset = 0
      state.calls.length = 0
      state.handler = (call) => {
        if (call.target === "donation_plans") return { data: [makePlan()] }
        if (call.target === "contributions") {
          const limit = Number(op(call, "limit")?.[0] ?? 501)
          const slice = allRows.slice(offset, offset + limit)
          offset += Math.min(limit - 1, slice.length)
          return { data: slice }
        }
        return { data: [] }
      }

      const res = await GET(makeRequest())
      const body = new TextDecoder("utf-8", { ignoreBOM: true }).decode(new Uint8Array(await res.arrayBuffer()))
      return { res, lines: body.slice(1).split("\r\n") }
    }

    const exact = await runWithTotal(PLAN_CONTRIBUTIONS_MAX_ROWS)
    expect(exact.res.status).toBe(200)
    expectAllPrivateHeaders(exact.res)
    expect(exact.res.headers.get("x-give-truncated")).toBe("false")
    expect(exact.lines).toHaveLength(PLAN_CONTRIBUTIONS_MAX_ROWS + 1)

    const over = await runWithTotal(PLAN_CONTRIBUTIONS_MAX_ROWS + 1)
    expect(over.res.status).toBe(200)
    expectAllPrivateHeaders(over.res)
    expect(over.res.headers.get("x-give-truncated")).toBe("true")
    expect(over.lines).toHaveLength(PLAN_CONTRIBUTIONS_MAX_ROWS + 1)
  })
})
