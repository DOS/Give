import { NextRequest } from "next/server"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { fakeDb, op, type Call, type Handler } from "@/test/fake-db"

const USER = "11111111-1111-4111-8111-111111111111"
const OTHER_USER = "99999999-9999-4999-8999-999999999999"
const CAMPAIGN = "22222222-2222-4222-8222-222222222222"
const PLEDGE = "55555555-5555-4555-8555-555555555555"
const CODE = "GVBK2345"
const ACCESS_TOKEN = "secret-user-jwt-token"

const state = vi.hoisted(() => ({
  session: null as { user: { id: string; email: null; name: null }; accessToken: string } | null,
  anonHandler: (() => undefined) as Handler,
  userHandler: (() => undefined) as Handler,
  serviceHandler: (() => undefined) as Handler,
  anonCalls: [] as Call[],
  userCalls: [] as Call[],
  serviceCalls: [] as Call[],
}))

vi.mock("@/lib/auth/session", () => ({ getSession: vi.fn(async () => state.session) }))
vi.mock("@/lib/supabase", () => ({
  dbAs: (token?: string) =>
    token
      ? fakeDb((call) => state.userHandler(call), state.userCalls)
      : fakeDb((call) => state.anonHandler(call), state.anonCalls),
  dbService: () => fakeDb((call) => state.serviceHandler(call), state.serviceCalls),
}))

const { GET } = await import("../route")

function ctx(code: string) {
  return { params: Promise.resolve({ code }) }
}

function makeRequest(code: string) {
  return new NextRequest(new URL(`http://localhost/api/pledges/${code}/status`))
}

function pledgeRow(overrides: Record<string, unknown> = {}) {
  return {
    id: PLEDGE,
    campaign_id: CAMPAIGN,
    contributor_user_id: USER,
    reference_code: CODE,
    status: "payment_due",
    intended_amount: 350_000,
    received_amount: 0,
    fulfillment_status: "pending",
    updated_at: "2026-12-18T08:00:00.000Z",
    // Extra PII fields simulating accidental presence — must never be selected or returned.
    shipping_address: { recipient: "Trần Bảo Mật", phone: "0988777666", address: "99 Đường Riêng Tư" },
    public_name: "Nguyễn Minh",
    message: "Private backer note",
    fulfillment_note: "Secret delivery note",
    ...overrides,
  }
}

beforeEach(() => {
  state.session = null
  state.anonHandler = () => undefined
  state.userHandler = () => undefined
  state.serviceHandler = () => undefined
  state.anonCalls.length = 0
  state.userCalls.length = 0
  state.serviceCalls.length = 0
  vi.spyOn(console, "error").mockImplementation(() => {})
})

describe("GET /api/pledges/[code]/status (DOS/Give#894)", () => {
  it("returns 401 with Cache-Control: no-store, private when unauthenticated without touching the database", async () => {
    const response = await GET(makeRequest(CODE), ctx(CODE))

    expect(response.status).toBe(401)
    expect(response.headers.get("cache-control")).toBe("no-store, private")
    expect(response.headers.get("referrer-policy")).toBe("no-referrer")
    expect(response.headers.get("x-robots-tag")).toBe("noindex, nofollow")
    expect(response.headers.get("x-content-type-options")).toBe("nosniff")
    expect(await response.json()).toEqual({ error: "unauthorized" })
    expect(state.userCalls).toHaveLength(0)
    expect(state.anonCalls).toHaveLength(0)
    expect(state.serviceCalls).toHaveLength(0)
  })

  it.each(["GV0OIL123", "invalid", "GVBK23", "gvbk2345", "GVBK2345;DROP"])(
    "rejects malformed pledge code %s with 404 before querying the database",
    async (badCode) => {
      state.session = { user: { id: USER, email: null, name: null }, accessToken: ACCESS_TOKEN }

      const response = await GET(makeRequest(badCode), ctx(badCode))

      expect(response.status).toBe(404)
      expect(response.headers.get("cache-control")).toBe("no-store, private")
      expect(await response.json()).toEqual({ error: "not_found" })
      expect(state.userCalls).toHaveLength(0)
      expect(state.serviceCalls).toHaveLength(0)
    }
  )

  it("returns 404 when pledge is missing or belongs to another user (never leaks existence or uses dbService)", async () => {
    state.session = { user: { id: USER, email: null, name: null }, accessToken: ACCESS_TOKEN }

    // Missing pledge
    state.userHandler = (call) => (call.target === "contributions" ? { data: null } : undefined)
    const missingRes = await GET(makeRequest(CODE), ctx(CODE))
    expect(missingRes.status).toBe(404)
    expect(await missingRes.json()).toEqual({ error: "not_found" })
    expect(state.serviceCalls).toHaveLength(0)

    // Defense-in-depth: even if RLS returned another user's row (e.g. organizer/admin), reject with 404.
    state.userHandler = (call) =>
      call.target === "contributions" ? { data: pledgeRow({ contributor_user_id: OTHER_USER }) } : undefined
    const wrongOwnerRes = await GET(makeRequest(CODE), ctx(CODE))
    expect(wrongOwnerRes.status).toBe(404)
    expect(await wrongOwnerRes.json()).toEqual({ error: "not_found" })
    expect(state.serviceCalls).toHaveLength(0)
  })

  it("returns minimal non-PII payment_due status via caller-authenticated dbAs with ZERO dbService calls", async () => {
    state.session = { user: { id: USER, email: null, name: null }, accessToken: ACCESS_TOKEN }
    state.userHandler = (call) => (call.target === "contributions" ? { data: pledgeRow() } : undefined)

    const response = await GET(makeRequest(CODE), ctx(CODE))

    expect(response.status).toBe(200)
    expect(response.headers.get("cache-control")).toBe("no-store, private")

    const body = await response.json()
    expect(body).toEqual({
      status: "payment_due",
      referenceCode: CODE,
      paidAmountVnd: 0,
      pledgedAmountVnd: 350_000,
      lastUpdatedAt: "2026-12-18T08:00:00.000Z",
      surveyEligible: false,
    })
    expect(body).not.toHaveProperty("paidAt")

    // Zero PII serialized or selected.
    const serialized = JSON.stringify(body)
    for (const pii of [
      "Trần Bảo Mật",
      "0988777666",
      "Nguyễn Minh",
      "Private backer note",
      "Secret delivery note",
      USER,
    ]) {
      expect(serialized).not.toContain(pii)
    }

    expect(state.userCalls).toHaveLength(1)
    expect(state.userCalls[0].target).toBe("contributions")
    const select = String(op(state.userCalls[0], "select")?.[0] ?? "")
    expect(select).not.toContain("*")
    for (const col of ["shipping_address", "public_name", "message", "guest_name", "guest_email", "fulfillment_note"]) {
      expect(select).not.toContain(col)
    }
    expect(state.userCalls[0].ops).toContainEqual(["eq", "reference_code", CODE])
    expect(state.userCalls[0].ops).toContainEqual(["eq", "kind", "pledge"])
    expect(state.userCalls[0].ops).toContainEqual(["eq", "contributor_user_id", USER])
    expect(state.serviceCalls).toHaveLength(0)
    expect(state.anonCalls).toHaveLength(0)
  })

  it("returns lastUpdatedAt=null when updated_at is null or blank", async () => {
    state.session = { user: { id: USER, email: null, name: null }, accessToken: ACCESS_TOKEN }
    state.userHandler = (call) =>
      call.target === "contributions" ? { data: pledgeRow({ updated_at: null }) } : undefined

    const response = await GET(makeRequest(CODE), ctx(CODE))
    expect(response.status).toBe(200)
    const body = await response.json()
    expect(body.lastUpdatedAt).toBeNull()
    expect(body).not.toHaveProperty("paidAt")
  })

  it("transitions to paid with lastUpdatedAt and surveyEligible=true when campaign is succeeded back with open published survey", async () => {
    state.session = { user: { id: USER, email: null, name: null }, accessToken: ACCESS_TOKEN }
    state.userHandler = (call) => {
      if (call.target === "contributions") {
        return {
          data: pledgeRow({
            status: "paid",
            intended_amount: "350000",
            received_amount: "350000",
            updated_at: "2026-12-18T09:15:00.000Z",
          }),
        }
      }
      if (call.target === "campaigns") {
        return { data: { type: "back", status: "succeeded" } }
      }
      if (call.target === "campaign_surveys") {
        return { data: { published_at: "2026-12-18T07:00:00.000Z", closed_at: null } }
      }
      return undefined
    }

    const response = await GET(makeRequest(CODE), ctx(CODE))

    expect(response.status).toBe(200)
    const body = await response.json()
    expect(body).toEqual({
      status: "paid",
      referenceCode: CODE,
      paidAmountVnd: 350_000,
      pledgedAmountVnd: 350_000,
      lastUpdatedAt: "2026-12-18T09:15:00.000Z",
      surveyEligible: true,
    })
    expect(body).not.toHaveProperty("paidAt")
    expect(state.serviceCalls).toHaveLength(0)
    expect(state.anonCalls).toHaveLength(0)
    const surveyCall = state.userCalls.find((c) => c.target === "campaign_surveys")
    expect(op(surveyCall, "select")).toEqual(["published_at, closed_at"])
  })

  it("sets surveyEligible=false when survey is closed, fulfillment is shipped, or secondary survey lookup fails", async () => {
    state.session = { user: { id: USER, email: null, name: null }, accessToken: ACCESS_TOKEN }

    // 1. Shipped fulfillment skips survey queries altogether.
    state.userHandler = (call) =>
      call.target === "contributions"
        ? { data: pledgeRow({ status: "paid", received_amount: 350_000, fulfillment_status: "shipped" }) }
        : undefined
    const shippedRes = await GET(makeRequest(CODE), ctx(CODE))
    expect(shippedRes.status).toBe(200)
    expect((await shippedRes.json()).surveyEligible).toBe(false)
    expect(state.userCalls.some((c) => c.target === "campaign_surveys")).toBe(false)

    // 2. Closed survey returns surveyEligible=false.
    state.userCalls.length = 0
    state.userHandler = (call) => {
      if (call.target === "contributions") {
        return { data: pledgeRow({ status: "paid", received_amount: 350_000 }) }
      }
      if (call.target === "campaigns") return { data: { type: "back", status: "succeeded" } }
      if (call.target === "campaign_surveys") {
        return { data: { published_at: "2026-12-18T07:00:00.000Z", closed_at: "2026-12-18T08:00:00.000Z" } }
      }
      return undefined
    }
    const closedRes = await GET(makeRequest(CODE), ctx(CODE))
    expect(closedRes.status).toBe(200)
    expect((await closedRes.json()).surveyEligible).toBe(false)

    // 3. Transient survey lookup error still returns paid status cleanly (fail closed on surveyEligible).
    state.userHandler = (call) => {
      if (call.target === "contributions") {
        return { data: pledgeRow({ status: "paid", received_amount: 350_000 }) }
      }
      if (call.target === "campaigns") return { data: { type: "back", status: "succeeded" } }
      if (call.target === "campaign_surveys") return { error: { code: "57014", message: "timeout" } }
      return undefined
    }
    const degradedRes = await GET(makeRequest(CODE), ctx(CODE))
    expect(degradedRes.status).toBe(200)
    expect(await degradedRes.json()).toMatchObject({
      status: "paid",
      paidAmountVnd: 350_000,
      surveyEligible: false,
    })
  })

  it("returns 401 when PostgREST rejects the caller JWT", async () => {
    state.session = { user: { id: USER, email: null, name: null }, accessToken: ACCESS_TOKEN }
    state.userHandler = () => ({ error: { code: "PGRST301", message: "JWT expired" } })

    const response = await GET(makeRequest(CODE), ctx(CODE))

    expect(response.status).toBe(401)
    expect(response.headers.get("cache-control")).toBe("no-store, private")
    expect(await response.json()).toEqual({ error: "signed_out" })
  })

  it("returns 503 without leaking database details or session token when storage fails", async () => {
    state.session = { user: { id: USER, email: null, name: null }, accessToken: ACCESS_TOKEN }
    state.userHandler = () => ({ error: { code: "XX000", message: `boom for ${ACCESS_TOKEN}` } })

    const response = await GET(makeRequest(CODE), ctx(CODE))

    expect(response.status).toBe(503)
    expect(response.headers.get("cache-control")).toBe("no-store, private")
    const body = await response.json()
    expect(body).toEqual({ error: "unavailable" })
    expect(JSON.stringify(body)).not.toContain(ACCESS_TOKEN)
    expect(console.error).toHaveBeenCalledWith("pledge live status failed", "XX000", "boom for [redacted]")
  })
})
