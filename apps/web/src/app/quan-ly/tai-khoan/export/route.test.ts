import { NextRequest } from "next/server"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { ACCOUNTS_AUDIT_CSV_HEADERS, ACCOUNTS_MAX_ROWS } from "@/lib/accounts-workbench"
import { fakeDb, op, type Call, type Handler } from "@/test/fake-db"

const USER = "11111111-1111-4111-8111-111111111111"
const ACC_1 = "44444444-4444-4444-8444-444444444441"
const ACC_2 = "44444444-4444-4444-8444-444444444442"
const CAMP_LIVE = "22222222-2222-4222-8222-222222222221"
const BIND_ACTIVE = "55555555-5555-4555-8555-555555555551"
const SWAP_1 = "66666666-6666-4666-8666-666666666661"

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
    throw new Error("dbService must NEVER be called in /quan-ly/tai-khoan/export")
  },
}))

const { GET, dynamic } = await import("./route")

function makeRequest(query = "") {
  return new NextRequest(`https://give.vn/quan-ly/tai-khoan/export${query ? `?${query}` : ""}`)
}

function expectAllPrivateHeaders(res: Response) {
  expect(res.headers.get("cache-control")).toBe("private, no-store, max-age=0")
  expect(res.headers.get("pragma")).toBe("no-cache")
  expect(res.headers.get("vary")).toBe("Cookie")
  expect(res.headers.get("x-content-type-options")).toBe("nosniff")
  expect(res.headers.get("referrer-policy")).toBe("no-referrer")
  expect(res.headers.get("x-robots-tag")).toBe("noindex, nofollow")
}

const organizer = {
  user_id: USER,
  kind: "individual",
  legal_name: "Nguyễn Thị Đào",
  display_name: "Quỹ Đào",
  verification_status: "verified",
  verified_at: "2026-10-01T00:00:00.000Z",
  created_at: "2026-09-15T00:00:00.000Z",
}

function makeAccount(id: string, overrides: Record<string, unknown> = {}) {
  return {
    id,
    channel: "statement_import",
    bank_bin: "970436",
    account_number: "0011012345678",
    account_name: "NGUYEN THI DAO",
    account_kind: "transparent_charity",
    public_statement_url: "https://thiennguyen.app/user/dao",
    verification_status: "verified",
    verified_at: "2026-10-10T00:00:00.000Z",
    created_at: "2026-10-05T00:00:00.000Z",
    updated_at: "2026-10-10T00:00:00.000Z",
    bindings: [{ id: BIND_ACTIVE, campaign_id: CAMP_LIVE, bound_at: "2026-10-12T00:00:00.000Z", released_at: null }],
    ...overrides,
  }
}

const liveCampaign = {
  id: CAMP_LIVE,
  slug: "bua-trua-cho-em",
  title: "=cmd|'/C calc'!A0",
  type: "give",
  status: "live",
  ends_at: "2027-01-15T00:00:00.000Z",
  outcome_at: null,
  payments_stopped_at: null,
  created_at: "2026-10-01T00:00:00.000Z",
}

const pendingSwap = {
  id: SWAP_1,
  campaign_id: CAMP_LIVE,
  old_binding_id: BIND_ACTIVE,
  new_receiving_account_id: ACC_2,
  new_binding_id: null,
  status: "pending",
  decided_at: null,
  created_at: "2026-11-15T03:00:00.000Z",
}

beforeEach(() => {
  state.session = {
    user: { id: USER, email: "org@example.vn", name: "Đào" },
    accessToken: "organizer-jwt-secret-token",
  }
  state.calls.length = 0
  state.tokens.length = 0
  state.dbServiceCalls = 0
  state.handler = (call) => {
    if (call.target === "organizers") return { data: organizer }
    if (call.target === "receiving_accounts") {
      return {
        data: [
          makeAccount(ACC_1, {
            account_number: "0011012345678",
            account_name: "NGUYEN THI DAO",
          }),
          makeAccount(ACC_2, {
            bank_bin: "970422",
            account_number: "998877665544",
            account_name: "+SUM(1,2)",
            verification_status: "pending",
            verified_at: null,
            bindings: [],
          }),
        ],
      }
    }
    if (call.target === "rpc:managed_campaigns") return { data: [liveCampaign] }
    if (call.target === "account_swap_requests") return { data: [pendingSwap] }
    return { data: [] }
  }
})

describe("GET /quan-ly/tai-khoan/export (DOS/Give#454)", () => {
  it("is force-dynamic and returns 401 with all 6 private headers when unauthenticated without touching DB", async () => {
    expect(dynamic).toBe("force-dynamic")
    state.session = null

    const res = await GET(makeRequest())
    expect(res.status).toBe(401)
    expectAllPrivateHeaders(res)
    expect(await res.text()).toBe("")
    expect(state.calls).toHaveLength(0)
    expect(state.dbServiceCalls).toBe(0)
  })

  it("returns 401 with all 6 private headers on expired/invalid JWT (PGRST301 / PGRST303)", async () => {
    for (const code of ["PGRST301", "PGRST303"]) {
      state.handler = () => ({ error: { code, message: "JWT rejected" } })
      const res = await GET(makeRequest())
      expect(res.status).toBe(401)
      expectAllPrivateHeaders(res)
      expect(await res.text()).toBe("")
    }
  })

  it("fails closed with 503, sanitized error code log only, and all 6 private headers on DB error", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {})
    state.handler = (call) => {
      if (call.target === "receiving_accounts") {
        return { error: { code: "57014", message: "sensitive internal query detail" } }
      }
      if (call.target === "organizers") return { data: organizer }
      return { data: [] }
    }

    const res = await GET(makeRequest())
    expect(res.status).toBe(503)
    expectAllPrivateHeaders(res)
    expect(await res.text()).toBe("")
    expect(spy).toHaveBeenCalledWith("accounts audit export failed", { code: "57014" })
    spy.mockRestore()
  })

  it("exports UTF-8 BOM, masked account numbers, DDE-safe CSV, zero sensitive leaks, and exact headers", async () => {
    const res = await GET(makeRequest())
    expect(res.status).toBe(200)
    expectAllPrivateHeaders(res)
    expect(res.headers.get("content-type")).toBe("text/csv; charset=utf-8")
    expect(res.headers.get("content-disposition")).toBe('attachment; filename="give-tai-khoan-nhan-tien.csv"')
    expect(res.headers.get("x-export-filtered")).toBe("false")
    expect(res.headers.get("x-give-truncated")).toBe("false")
    expect(state.tokens).toEqual(["organizer-jwt-secret-token"])
    expect(state.dbServiceCalls).toBe(0)

    // Verify strict caller scoping & zero wildcard/secret columns
    const accCall = state.calls.find((c) => c.target === "receiving_accounts")!
    expect(accCall.ops).toContainEqual(["eq", "owner_user_id", USER])
    const accSelect = String(op(accCall, "select")?.[0] ?? "")
    for (const forbidden of ["*", "owner_user_id", "verification_code", "review_note", "organizer_id"]) {
      expect(accSelect).not.toContain(forbidden)
    }

    const bytes = new Uint8Array(await res.arrayBuffer())
    expect([...bytes.slice(0, 3)]).toEqual([0xef, 0xbb, 0xbf])
    const body = new TextDecoder("utf-8", { ignoreBOM: true }).decode(bytes)
    const lines = body.slice(1).split("\r\n")
    expect(lines[0]).toBe(ACCOUNTS_AUDIT_CSV_HEADERS.join(","))
    expect(lines).toHaveLength(3)

    // Masked account numbers only; never raw numbers, tokens, or user IDs
    expect(body).toContain("•••• 5678")
    expect(body).toContain("•••• 5544")
    expect(body).not.toContain("0011012345678")
    expect(body).not.toContain("998877665544")
    expect(body).not.toContain("organizer-jwt-secret-token")
    expect(body).not.toContain(USER)

    // DDE neutralization on both campaign title and account name
    expect(body).toContain("'=cmd|'/C calc'!A0")
    expect(body).toContain("'+SUM(1,2)")
  })

  it("applies allowlisted filters and sets X-Export-Filtered: true and filter-suffixed filename", async () => {
    const res = await GET(makeRequest("status=pending&bank=970422&ignored=evil"))
    expect(res.status).toBe(200)
    expectAllPrivateHeaders(res)
    expect(res.headers.get("x-export-filtered")).toBe("true")
    expect(res.headers.get("x-give-truncated")).toBe("false")
    expect(res.headers.get("content-disposition")).toBe(
      'attachment; filename="give-tai-khoan-nhan-tien-pending-mbbank.csv"'
    )

    const body = new TextDecoder("utf-8", { ignoreBOM: true }).decode(new Uint8Array(await res.arrayBuffer()))
    const lines = body.slice(1).split("\r\n")
    expect(lines).toHaveLength(2)
    expect(body).toContain("•••• 5544")
    expect(body).not.toContain("•••• 5678")
  })

  it("sets X-Give-Truncated accurately at exact ACCOUNTS_MAX_ROWS boundary", async () => {
    const runWithCount = async (count: number) => {
      state.handler = (call) => {
        if (call.target === "organizers") return { data: organizer }
        if (call.target === "receiving_accounts") {
          return {
            data: Array.from({ length: count }, (_, idx) =>
              makeAccount(`44444444-4444-4444-8444-${String(idx).padStart(12, "0")}`, { bindings: [] })
            ),
          }
        }
        if (call.target === "rpc:managed_campaigns") return { data: [] }
        return { data: [] }
      }
      const res = await GET(makeRequest())
      const body = new TextDecoder("utf-8", { ignoreBOM: true }).decode(new Uint8Array(await res.arrayBuffer()))
      return { res, lines: body.slice(1).split("\r\n") }
    }

    const exact = await runWithCount(ACCOUNTS_MAX_ROWS)
    expect(exact.res.status).toBe(200)
    expectAllPrivateHeaders(exact.res)
    expect(exact.res.headers.get("x-give-truncated")).toBe("false")
    expect(exact.lines).toHaveLength(ACCOUNTS_MAX_ROWS + 1)

    const over = await runWithCount(ACCOUNTS_MAX_ROWS + 1)
    expect(over.res.status).toBe(200)
    expectAllPrivateHeaders(over.res)
    expect(over.res.headers.get("x-give-truncated")).toBe("true")
    expect(over.lines).toHaveLength(ACCOUNTS_MAX_ROWS + 1)
  })
})
