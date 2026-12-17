import { NextRequest } from "next/server"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { fakeDb, op, type Call, type Handler } from "@/test/fake-db"

const USER = "11111111-1111-4111-8111-111111111111"
const TOKEN = "0123456789abcdef".repeat(4)
// sha256(decode(TOKEN, 'hex')), as Postgres computes it.
const TOKEN_SHA256 = "4884fdaafea47c29fea7159d0daddd9c085d6200e1359e85bb81736af6b7c837"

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

const { GET } = await import("./route")

function ctx(code: string) {
  return { params: Promise.resolve({ code }) }
}

function request(
  code: string,
  options: { token?: string; cookie?: string; queryToken?: string; host?: string } = {}
) {
  const url = new URL(`http://${options.host ?? "localhost"}/api/donations/${code}/status`)
  if (options.queryToken !== undefined) url.searchParams.set("t", options.queryToken)
  const headers: Record<string, string> = {}
  if (options.token !== undefined) headers["x-give-status-token"] = options.token
  if (options.cookie !== undefined) headers.cookie = options.cookie
  return new NextRequest(url, { headers })
}

function guestRow(overrides: Record<string, unknown> = {}) {
  return {
    id: "33333333-3333-4333-8333-333333333333",
    status: "received",
    received_amount: 250000,
    status_token_hash: `\\x${TOKEN_SHA256}`,
    status_token_expires_at: "2999-01-01T00:00:00.000Z",
    guest_name: "Secret Donor",
    guest_email: "secret@example.com",
    public_name: "Minh",
    message: "Private note",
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

describe("GET /api/donations/[code]/status (DOS/Give#29)", () => {
  it("returns minimal non-PII live status with immutable matched_at and security headers for a valid guest token header", async () => {
    state.serviceHandler = (call) => {
      if (call.target === "contributions") return { data: guestRow() }
      if (call.target === "transaction_matches") return { data: { matched_at: "2026-12-17T08:30:00.000Z" } }
      return undefined
    }

    const response = await GET(request("GVABCDEFG", { token: TOKEN }), ctx("GVABCDEFG"))

    expect(response.status).toBe(200)
    expect(response.headers.get("cache-control")).toBe("private, no-store")
    expect(response.headers.get("referrer-policy")).toBe("no-referrer")
    expect(response.headers.get("x-robots-tag")).toBe("noindex, nofollow")
    expect(response.headers.get("x-content-type-options")).toBe("nosniff")

    const body = await response.json()
    expect(body).toEqual({
      status: "received",
      received_amount: 250000,
      confirmed_at: "2026-12-17T08:30:00.000Z",
    })
    const serialized = JSON.stringify(body)
    for (const pii of ["Secret Donor", "secret@example.com", "Minh", "Private note", TOKEN]) {
      expect(serialized).not.toContain(pii)
    }

    const select = String(op(state.serviceCalls[0], "select")?.[0])
    for (const col of ["guest_name", "guest_email", "public_name", "message", "updated_at"]) {
      expect(select).not.toContain(col)
    }
    expect(state.serviceCalls[1]?.target).toBe("transaction_matches")
    expect(op(state.serviceCalls[1], "select")).toEqual(["matched_at"])
    expect(state.anonCalls).toHaveLength(0)
  })

  it("returns confirmed_at as null while status is awaiting_transfer without querying transaction_matches", async () => {
    state.serviceHandler = (call) =>
      call.target === "contributions"
        ? { data: guestRow({ status: "awaiting_transfer", received_amount: 0 }) }
        : undefined

    const response = await GET(request("GVABCDEFG", { token: TOKEN }), ctx("GVABCDEFG"))

    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({
      status: "awaiting_transfer",
      received_amount: 0,
      confirmed_at: null,
    })
    expect(state.serviceCalls.some((c) => c.target === "transaction_matches")).toBe(false)
  })

  it("never accepts a status token passed in the URL query string", async () => {
    state.serviceHandler = () => ({ data: guestRow() })

    const response = await GET(request("GVABCDEFG", { queryToken: TOKEN }), ctx("GVABCDEFG"))

    expect(response.status).toBe(404)
    expect(await response.json()).toEqual({ error: "not_found" })
    expect(state.serviceCalls).toHaveLength(0)
  })

  it.each([
    ["missing auth", {}],
    ["malformed header token", { token: "not-a-valid-hex-token" }],
    ["cookie for another code", { cookie: `give_dn_GVABCDEFH=${TOKEN}` }],
  ])("rejects %s with 404 without querying the database", async (_label, options) => {
    const response = await GET(request("GVABCDEFG", options), ctx("GVABCDEFG"))

    expect(response.status).toBe(404)
    expect(await response.json()).toEqual({ error: "not_found" })
    expect(state.serviceCalls).toHaveLength(0)
    expect(state.userCalls).toHaveLength(0)
    expect(state.anonCalls).toHaveLength(0)
  })

  it("rejects wrong or expired guest token with 404", async () => {
    state.serviceHandler = (call) =>
      call.target === "contributions" ? { data: guestRow({ status_token_hash: `\\x${"0".repeat(64)}` }) } : undefined

    const wrongRes = await GET(request("GVABCDEFG", { token: TOKEN }), ctx("GVABCDEFG"))
    expect(wrongRes.status).toBe(404)

    state.serviceHandler = (call) =>
      call.target === "contributions"
        ? { data: guestRow({ status_token_expires_at: "2000-01-01T00:00:00.000Z" }) }
        : undefined

    const expiredRes = await GET(request("GVABCDEFG", { token: TOKEN }), ctx("GVABCDEFG"))
    expect(expiredRes.status).toBe(404)
  })

  it("rejects malformed donation code with 404 before any lookup", async () => {
    state.session = { user: { id: USER, email: null, name: null }, accessToken: "jwt" }

    const response = await GET(request("GV0OIL123", { token: TOKEN }), ctx("GV0OIL123"))

    expect(response.status).toBe(404)
    expect(state.serviceCalls).toHaveLength(0)
    expect(state.userCalls).toHaveLength(0)
  })

  it("authenticates a guest via httpOnly donation cookie for the matching code", async () => {
    state.serviceHandler = (call) => {
      if (call.target === "contributions") return { data: guestRow() }
      if (call.target === "transaction_matches") return { data: { matched_at: "2026-12-17T08:30:00.000Z" } }
      return undefined
    }

    const response = await GET(request("GVABCDEFG", { cookie: `give_dn_GVABCDEFG=${TOKEN}` }), ctx("GVABCDEFG"))

    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({
      status: "received",
      received_amount: 250000,
      confirmed_at: "2026-12-17T08:30:00.000Z",
    })
  })

  it("reads a signed-in donor's own donation under RLS with zero PII selected", async () => {
    state.session = { user: { id: USER, email: null, name: null }, accessToken: "jwt" }
    state.userHandler = (call) =>
      call.target === "contributions"
        ? {
            data: {
              id: "33333333-3333-4333-8333-333333333333",
              status: "received",
              received_amount: 500000,
            },
          }
        : undefined
    state.serviceHandler = (call) =>
      call.target === "transaction_matches" ? { data: { matched_at: "2026-12-17T09:00:00.000Z" } } : undefined

    const response = await GET(request("GVABCDEFG"), ctx("GVABCDEFG"))

    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({
      status: "received",
      received_amount: 500000,
      confirmed_at: "2026-12-17T09:00:00.000Z",
    })
    expect(op(state.userCalls[0], "select")).toEqual(["id, status, received_amount"])
    expect(state.userCalls[0].ops).toContainEqual(["eq", "reference_code", "GVABCDEFG"])
    expect(state.userCalls[0].ops).toContainEqual(["eq", "contributor_user_id", USER])
    expect(state.serviceCalls).toHaveLength(1)
    expect(state.serviceCalls[0].target).toBe("transaction_matches")
  })

  it("returns 401 when PostgREST rejects the signed-in donor session", async () => {
    state.session = { user: { id: USER, email: null, name: null }, accessToken: "jwt" }
    state.userHandler = () => ({ error: { code: "PGRST301", message: "JWT expired" } })

    const response = await GET(request("GVABCDEFG"), ctx("GVABCDEFG"))

    expect(response.status).toBe(401)
    expect(await response.json()).toEqual({ error: "signed_out" })
  })

  it("returns 503 without leaking database details or raw token when storage fails", async () => {
    state.serviceHandler = () => ({ error: { code: "XX000", message: `boom for ${TOKEN}` } })

    const response = await GET(request("GVABCDEFG", { token: TOKEN }), ctx("GVABCDEFG"))

    expect(response.status).toBe(503)
    const body = await response.json()
    expect(body).toEqual({ error: "unavailable" })
    expect(JSON.stringify(body)).not.toContain(TOKEN)
    expect(console.error).toHaveBeenCalledWith("donation live status failed", "XX000", "boom for [redacted]")
  })
})
