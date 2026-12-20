import { NextRequest } from "next/server"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { ANONYMOUS_SUPPORTER_LABEL, SUPPORTERS_CSV_HEADERS, SUPPORTERS_EXPORT_MAX_ROWS } from "@/lib/supporters-roster"
import { fakeDb, op, type Call, type Handler } from "@/test/fake-db"

const OWNER = "11111111-1111-4111-8111-111111111111"
const EDITOR = "99999999-9999-4999-8999-999999999999"
const CAMPAIGN = "22222222-2222-4222-8222-222222222222"
const TIER_1 = "33333333-3333-4333-8333-333333333333"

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
    throw new Error("dbService must not be called in supporters roster export")
  },
}))

const { GET, dynamic } = await import("./route")

const backCampaign = {
  id: CAMPAIGN,
  organizer_id: OWNER,
  slug: "du-an-sach-ban-may",
  title: "Dự án sách Bản Mây",
  type: "back",
  status: "succeeded",
}

const giveCampaign = {
  id: CAMPAIGN,
  organizer_id: OWNER,
  slug: "xay-truong-ban-may",
  title: "Xây trường Bản Mây",
  type: "give",
  status: "live",
}

function makeRequest(id = CAMPAIGN, query = "") {
  const suffix = query ? `?${query}` : ""
  return new NextRequest(`https://give.vn/quan-ly/chien-dich/${encodeURIComponent(id)}/nguoi-ung-ho/export${suffix}`)
}

function expectAllPrivateHeaders(res: Response) {
  expect(res.headers.get("cache-control")).toBe("private, no-store, max-age=0")
  expect(res.headers.get("pragma")).toBe("no-cache")
  expect(res.headers.get("vary")).toBe("Cookie")
  expect(res.headers.get("x-content-type-options")).toBe("nosniff")
  expect(res.headers.get("referrer-policy")).toBe("no-referrer")
  expect(res.headers.get("x-robots-tag")).toBe("noindex, nofollow")
}

function makeContributionRow(id: string, overrides: Record<string, unknown> = {}) {
  return {
    id,
    kind: "pledge",
    reference_code: "GVA7K3M9P",
    intended_amount: 500_000,
    received_amount: 500_000,
    status: "paid",
    public_name: "Nguyễn Minh",
    is_anonymous: false,
    reward_tier_id: TIER_1,
    payment_due_at: "2026-11-20T17:00:00.000Z",
    fulfillment_status: "shipped",
    created_at: "2026-11-10T04:00:00.000Z",
    refunds: [],
    ...overrides,
  }
}

beforeEach(() => {
  state.session = {
    user: { id: OWNER, email: "owner@example.vn", name: "Chủ chiến dịch" },
    accessToken: "owner-jwt",
  }
  state.calls.length = 0
  state.tokens.length = 0
  state.dbServiceCalls = 0
  state.handler = (call) => {
    if (call.target === "rpc:managed_campaigns") return { data: backCampaign }
    return { data: [] }
  }
})

describe("GET /quan-ly/chien-dich/[id]/nguoi-ung-ho/export (DOS/Give#433)", () => {
  it("is force-dynamic and returns 401 with all 5 private headers when unauthenticated without touching DB", async () => {
    expect(dynamic).toBe("force-dynamic")
    state.session = null

    const res = await GET(makeRequest(), { params: Promise.resolve({ id: CAMPAIGN }) })
    expect(res.status).toBe(401)
    expectAllPrivateHeaders(res)
    expect(state.calls).toHaveLength(0)
    expect(state.dbServiceCalls).toBe(0)
  })

  it("returns 404 with all private headers for non-UUID campaign id without touching DB", async () => {
    const res = await GET(makeRequest("not-a-uuid"), { params: Promise.resolve({ id: "not-a-uuid" }) })
    expect(res.status).toBe(404)
    expectAllPrivateHeaders(res)
    expect(state.calls).toHaveLength(0)
    expect(state.dbServiceCalls).toBe(0)
  })

  it("enforces strict #264 owner-only isolation: co-organizer editor and non-owner receive 404 (never 403)", async () => {
    state.session = {
      user: { id: EDITOR, email: "editor@example.vn", name: "Đồng tổ chức" },
      accessToken: "editor-jwt",
    }

    const res = await GET(makeRequest(), { params: Promise.resolve({ id: CAMPAIGN }) })
    expect(res.status).toBe(404)
    expectAllPrivateHeaders(res)
    expect(state.tokens).toEqual(["editor-jwt"])
    expect(state.calls.some((c) => c.target === "contributions")).toBe(false)
    expect(state.calls.some((c) => c.target === "reward_tiers")).toBe(false)
    expect(state.dbServiceCalls).toBe(0)
  })

  it("returns 401 on expired/invalid JWT (PGRST301 / PGRST303) with all private headers", async () => {
    for (const code of ["PGRST301", "PGRST303"]) {
      state.handler = () => ({ error: { code, message: "JWT rejected" } })
      const res = await GET(makeRequest(), { params: Promise.resolve({ id: CAMPAIGN }) })
      expect(res.status).toBe(401)
      expectAllPrivateHeaders(res)
      expect(await res.text()).toBe("")
    }
  })

  it("fails closed with 503 when refunds embed is missing (never emits gross-only money CSV)", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {})
    state.handler = (call) => {
      if (call.target === "rpc:managed_campaigns") return { data: backCampaign }
      if (call.target === "contributions") {
        return { data: [makeContributionRow("c-1", { refunds: undefined })] }
      }
      return { data: [] }
    }

    const res = await GET(makeRequest(), { params: Promise.resolve({ id: CAMPAIGN }) })
    expect(res.status).toBe(503)
    expectAllPrivateHeaders(res)
    expect(await res.text()).toBe("")
    log.mockRestore()
  })

  it("exports zero-PII, DDE-safe, net-refund CSV with anonymous masking and X-Give-Truncated: false", async () => {
    state.handler = (call) => {
      if (call.target === "rpc:managed_campaigns") return { data: backCampaign }
      if (call.target === "reward_tiers") {
        return {
          data: [
            {
              id: TIER_1,
              campaign_id: CAMPAIGN,
              title: "Sách in đặc biệt",
              description: null,
              min_amount: 500_000,
              quantity_limit: 50,
              quantity_claimed: 2,
              estimated_delivery: "2027-03-01",
              requires_shipping: true,
              shipping_note: null,
              status: "active",
              sort_order: 0,
              retired_at: null,
              is_early_bird: false,
              available_until: null,
            },
          ],
        }
      }
      if (call.target === "contributions") {
        return {
          data: [
            makeContributionRow("c-overpaid", {
              reference_code: "GVOVR0001",
              is_anonymous: true,
              public_name: "LEAKED_ANONYMOUS_PUBLIC_NAME",
              intended_amount: 500_000,
              received_amount: 700_000,
              status: "paid",
              refunds: [{ amount: 50_000 }],
            }),
            makeContributionRow("c-refund-due", {
              reference_code: "GVREF0002",
              is_anonymous: false,
              public_name: "=cmd|'/C calc'!A0",
              intended_amount: 500_000,
              received_amount: 200_000,
              status: "refund_due",
              fulfillment_status: null,
              refunds: [],
            }),
          ],
        }
      }
      return { data: [] }
    }

    const res = await GET(makeRequest(CAMPAIGN, `status=paid&tier=${TIER_1}&q=GV`), {
      params: Promise.resolve({ id: CAMPAIGN }),
    })
    expect(res.status).toBe(200)
    expectAllPrivateHeaders(res)
    expect(res.headers.get("content-type")).toBe("text/csv; charset=utf-8")
    expect(res.headers.get("content-disposition")).toBe('attachment; filename="nguoi-ung-ho-du-an-sach-ban-may.csv"')
    expect(res.headers.get("x-give-truncated")).toBe("false")
    expect(state.tokens).toEqual(["owner-jwt"])
    expect(state.dbServiceCalls).toBe(0)

    // Verify SQL query minimization & refund filter
    const contribCall = state.calls.find((c) => c.target === "contributions")
    expect(contribCall).toBeDefined()
    const select = String(op(contribCall, "select")?.[0] ?? "")
    expect(select).not.toContain("*")
    for (const pii of ["guest_email", "guest_name", "shipping_address", "contributor_user_id", "status_token_hash"]) {
      expect(select).not.toContain(pii)
    }
    expect(contribCall!.ops).toContainEqual(["eq", "refunds.bucket", "refunded"])
    expect(contribCall!.ops).toContainEqual(["eq", "status", "paid"])
    expect(contribCall!.ops).toContainEqual(["eq", "reward_tier_id", TIER_1])

    const bytes = new Uint8Array(await res.arrayBuffer())
    expect([...bytes.slice(0, 3)]).toEqual([0xef, 0xbb, 0xbf])
    const body = new TextDecoder("utf-8", { ignoreBOM: true }).decode(bytes)
    const lines = body.slice(1).split("\r\n")
    expect(lines[0]).toBe(SUPPORTERS_CSV_HEADERS.join(","))
    expect(lines).toHaveLength(3)

    // Anonymous name strictly masked; DDE formula neutralized
    expect(body).toContain(ANONYMOUS_SUPPORTER_LABEL)
    expect(body).not.toContain("LEAKED_ANONYMOUS_PUBLIC_NAME")
    expect(body).toContain("'=cmd|'/C calc'!A0")

    // Honest net-refund numbers in emitted rows
    const overpaidLine = lines.find((l) => l.startsWith("GVOVR0001,"))!
    expect(overpaidLine).toContain(`,${ANONYMOUS_SUPPORTER_LABEL},Có,500000,700000,50000,650000,150000,150000,0,`)
    const refundDueLine = lines.find((l) => l.startsWith("GVREF0002,"))!
    expect(refundDueLine).toContain(",500000,200000,0,200000,0,200000,0,")
  })

  it("skips reward_tiers query for give campaigns", async () => {
    state.handler = (call) => {
      if (call.target === "rpc:managed_campaigns") return { data: giveCampaign }
      if (call.target === "contributions") {
        return {
          data: [
            makeContributionRow("d-1", {
              kind: "donation",
              status: "received",
              reward_tier_id: null,
              fulfillment_status: null,
              payment_due_at: null,
            }),
          ],
        }
      }
      return { data: [] }
    }

    const res = await GET(makeRequest(CAMPAIGN, `status=received&tier=${TIER_1}`), {
      params: Promise.resolve({ id: CAMPAIGN }),
    })
    expect(res.status).toBe(200)
    expect(state.calls.some((c) => c.target === "reward_tiers")).toBe(false)
    const contribCall = state.calls.find((c) => c.target === "contributions")
    expect(contribCall?.ops.some(([name, col]) => name === "eq" && col === "reward_tier_id")).toBe(false)
  })

  it("keyset-paginates up to 5,000 rows and sets X-Give-Truncated accurately", async () => {
    const runWithTotal = async (total: number) => {
      const allRows = Array.from({ length: total }, (_, idx) => {
        const ts = new Date(Date.UTC(2026, 10, 20, 0, 0, 0) - idx * 1_000).toISOString()
        const id = `44444444-4444-4444-8444-${String(total - idx).padStart(12, "0")}`
        return makeContributionRow(id, {
          reference_code: `GV${String(idx).padStart(7, "2")}`,
          created_at: ts,
        })
      })

      let offset = 0
      state.calls.length = 0
      state.handler = (call) => {
        if (call.target === "rpc:managed_campaigns") return { data: giveCampaign }
        if (call.target === "contributions") {
          const limit = Number(op(call, "limit")?.[0] ?? 501)
          const slice = allRows.slice(offset, offset + limit)
          // Advance by requested page size (limit - 1) for subsequent cursor batch
          offset += Math.min(limit - 1, slice.length)
          return { data: slice }
        }
        return { data: [] }
      }

      const res = await GET(makeRequest(), { params: Promise.resolve({ id: CAMPAIGN }) })
      const body = new TextDecoder("utf-8", { ignoreBOM: true }).decode(new Uint8Array(await res.arrayBuffer()))
      return { res, lines: body.slice(1).split("\r\n") }
    }

    const exact = await runWithTotal(SUPPORTERS_EXPORT_MAX_ROWS)
    expect(exact.res.status).toBe(200)
    expectAllPrivateHeaders(exact.res)
    expect(exact.res.headers.get("x-give-truncated")).toBe("false")
    expect(exact.lines).toHaveLength(SUPPORTERS_EXPORT_MAX_ROWS + 1)

    const over = await runWithTotal(SUPPORTERS_EXPORT_MAX_ROWS + 1)
    expect(over.res.status).toBe(200)
    expectAllPrivateHeaders(over.res)
    expect(over.res.headers.get("x-give-truncated")).toBe("true")
    expect(over.lines).toHaveLength(SUPPORTERS_EXPORT_MAX_ROWS + 1)
  })
})
