import { NextRequest } from "next/server"
import { beforeEach, describe, expect, it, vi } from "vitest"

import type { CampaignStatus, CampaignType } from "@/lib/campaigns"
import { FULFILLMENT_BATCH_MAX, type FulfillmentPledge } from "@/lib/fulfillment"
import type { RewardTier } from "@/lib/reward-tiers"
import { SURVEY_EXPORT_MAX_ROWS } from "@/lib/surveys"
import { fakeDb, op, type Call, type Handler } from "@/test/fake-db"

const OWNER = "11111111-1111-4111-8111-111111111111"
const CO_EDITOR = "99999999-9999-4999-8999-999999999999"
const CAMPAIGN = "22222222-2222-4222-8222-222222222222"
const TIER_1 = "33333333-3333-4333-8333-333333333333"
const PLEDGE_1 = "55555555-5555-4555-8555-555555555555"
const PLEDGE_2 = "66666666-6666-4666-8666-666666666666"
const SURVEY_ID = "77777777-7777-4777-8777-777777777777"

const state = vi.hoisted(() => ({
  session: null as { user: { id: string; email: string; name: string }; accessToken: string } | null,
  handler: (() => undefined) as Handler,
  calls: [] as Call[],
  tokens: [] as (string | undefined)[],
  serviceUsed: false,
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
    state.serviceUsed = true
    return fakeDb(() => undefined)
  },
}))

const { GET } = await import("./route")

function makeCampaign({
  organizer_id = OWNER,
  type = "back" as CampaignType,
  status = "succeeded" as CampaignStatus,
  slug = "den-go-thu-cong",
} = {}) {
  return {
    id: CAMPAIGN,
    organizer_id,
    slug,
    title: "Đèn gỗ thủ công",
    type,
    funding_model: type === "give" ? "flexible" : "all_or_nothing",
    status,
  }
}

function makeTier(id = TIER_1, title = "Bản sớm"): RewardTier {
  return {
    id,
    campaign_id: CAMPAIGN,
    title,
    description: null,
    min_amount: 300_000,
    quantity_limit: null,
    quantity_claimed: 2,
    estimated_delivery: "2027-03-01",
    requires_shipping: true,
    shipping_note: null,
    status: "active",
    sort_order: 1,
    retired_at: null,
    is_early_bird: false,
    available_until: null,
  }
}

function makePledge(overrides: Partial<FulfillmentPledge> & { id: string; reference_code: string }): FulfillmentPledge {
  return {
    public_name: "Nguyễn Minh",
    is_anonymous: false,
    intended_amount: 350_000,
    received_amount: 350_000,
    reward_tier_id: TIER_1,
    shipping_address: {
      recipient: "Nguyễn Minh",
      phone: "0901234567",
      address: "12 Lê Lợi, Q.1, TP.HCM",
    },
    fulfillment_status: "pending",
    fulfillment_note: null,
    fulfillment_updated_at: "2026-11-15T08:30:00Z",
    created_at: "2026-11-10T04:00:00Z",
    ...overrides,
  }
}

function expectPrivateHeaders(res: Response) {
  expect(res.headers.get("cache-control")).toBe("private, no-store")
  expect(res.headers.get("referrer-policy")).toBe("no-referrer")
  expect(res.headers.get("x-robots-tag")).toBe("noindex, nofollow")
  expect(res.headers.get("x-content-type-options")).toBe("nosniff")
}

beforeEach(() => {
  state.session = {
    user: { id: OWNER, email: "owner@example.vn", name: "Owner" },
    accessToken: "owner-jwt",
  }
  state.handler = () => undefined
  state.calls.length = 0
  state.tokens.length = 0
  state.serviceUsed = false
})

describe("GET /quan-ly/chien-dich/[id]/giao-qua/export (DOS/Give#339)", () => {
  it("returns 401 with private no-store headers when signed out without querying DB", async () => {
    state.session = null
    const req = new NextRequest(`https://give.vn/quan-ly/chien-dich/${CAMPAIGN}/giao-qua/export`)
    const res = await GET(req, { params: Promise.resolve({ id: CAMPAIGN }) })

    expect(res.status).toBe(401)
    expectPrivateHeaders(res)
    expect(state.calls).toHaveLength(0)
    expect(state.serviceUsed).toBe(false)
  })

  it("returns 404 for non-UUID id without querying DB", async () => {
    const req = new NextRequest("https://give.vn/quan-ly/chien-dich/not-a-uuid/giao-qua/export")
    const res = await GET(req, { params: Promise.resolve({ id: "not-a-uuid" }) })

    expect(res.status).toBe(404)
    expectPrivateHeaders(res)
    expect(state.calls).toHaveLength(0)
  })

  it.each([
    ["missing campaign", () => null],
    ["co-organizer editor / non-owner (DOS/Give#264)", () => makeCampaign({ organizer_id: CO_EDITOR })],
    ["give campaign", () => makeCampaign({ type: "give", status: "closed" })],
  ])("returns 404 with private headers on %s", async (_label, getCampaign) => {
    state.handler = (call) => {
      if (call.target === "rpc:managed_campaigns") return { data: getCampaign() }
      return undefined
    }

    const req = new NextRequest(`https://give.vn/quan-ly/chien-dich/${CAMPAIGN}/giao-qua/export`)
    const res = await GET(req, { params: Promise.resolve({ id: CAMPAIGN }) })

    expect(res.status).toBe(404)
    expectPrivateHeaders(res)
    expect(state.serviceUsed).toBe(false)
    expect(state.tokens).toEqual(["owner-jwt"])
  })

  it("returns 409 for a non-succeeded back campaign", async () => {
    state.handler = (call) => {
      if (call.target === "rpc:managed_campaigns") return { data: makeCampaign({ status: "live" }) }
      return undefined
    }

    const req = new NextRequest(`https://give.vn/quan-ly/chien-dich/${CAMPAIGN}/giao-qua/export`)
    const res = await GET(req, { params: Promise.resolve({ id: CAMPAIGN }) })

    expect(res.status).toBe(409)
    expectPrivateHeaders(res)
    expect(state.calls.map((c) => c.target)).toEqual(["rpc:managed_campaigns"])
  })

  it("exports UTF-8 BOM formula-safe CSV with survey answers, explicit non-user_id selects, and private headers", async () => {
    state.handler = (call) => {
      if (call.target === "rpc:managed_campaigns") return { data: makeCampaign() }
      if (call.target === "reward_tiers") return { data: [makeTier()] }
      if (call.target === "campaign_surveys") {
        return {
          data: {
            id: SURVEY_ID,
            campaign_id: CAMPAIGN,
            title: "Khảo sát kích cỡ",
            intro: null,
            questions: [
              { id: "size", label: "Kích cỡ áo", type: "choice", required: true, options: ["S", "M", "L"] },
              { id: "note", label: "Ghi chú khắc tên", type: "text", required: false },
            ],
            published_at: "2026-11-12T00:00:00Z",
            closed_at: null,
            created_at: "2026-11-11T00:00:00Z",
            updated_at: "2026-11-12T00:00:00Z",
          },
        }
      }
      if (call.target === "contributions") {
        return {
          count: 2,
          data: [
            makePledge({
              id: PLEDGE_1,
              reference_code: "GVBK0001",
              public_name: "=SUM(A1:A2)",
              shipping_address: {
                recipient: "@Admin",
                phone: "+84901234567",
                address: "12 Lê Lợi, Q.1",
              },
            }),
            makePledge({
              id: PLEDGE_2,
              reference_code: "GVBK0002",
              public_name: "Lê Lan",
              reward_tier_id: null,
              shipping_address: null,
              fulfillment_status: null,
            }),
          ],
        }
      }
      if (call.target === "pledge_survey_responses") {
        return {
          data: [
            {
              id: "resp-1",
              survey_id: SURVEY_ID,
              campaign_id: CAMPAIGN,
              contribution_id: PLEDGE_1,
              answers: { size: "L", note: '=HYPERLINK("https://evil.example")' },
              submitted_at: "2026-11-13T03:00:00Z",
              updated_at: "2026-11-13T03:00:00Z",
            },
          ],
        }
      }
      return undefined
    }

    const req = new NextRequest(
      `https://give.vn/quan-ly/chien-dich/${CAMPAIGN}/giao-qua/export?tier=${TIER_1}&status=pending`
    )
    const res = await GET(req, { params: Promise.resolve({ id: CAMPAIGN }) })

    expect(res.status).toBe(200)
    expectPrivateHeaders(res)
    expect(res.headers.get("content-type")).toBe("text/csv; charset=utf-8")
    expect(res.headers.get("content-disposition")).toBe('attachment; filename="giao-qua-den-go-thu-cong.csv"')
    expect(res.headers.get("x-export-truncated")).toBeNull()
    expect(state.serviceUsed).toBe(false)

    // Verify filters forwarded to contributions query.
    const contribCall = state.calls.find((c) => c.target === "contributions")
    expect(contribCall?.ops).toContainEqual(["eq", "reward_tier_id", TIER_1])
    expect(contribCall?.ops).toContainEqual(["eq", "fulfillment_status", "pending"])

    // Verify explicit column select on pledge_survey_responses NEVER requests `*` or `user_id`.
    const respCall = state.calls.find((c) => c.target === "pledge_survey_responses")
    const selectArg = String(op(respCall, "select")?.[0] ?? "")
    expect(selectArg).not.toContain("*")
    expect(selectArg).not.toContain("user_id")

    const bytes = new Uint8Array(await res.arrayBuffer())
    expect([...bytes.slice(0, 3)]).toEqual([0xef, 0xbb, 0xbf])
    const body = new TextDecoder("utf-8", { ignoreBOM: true }).decode(bytes)
    expect(body.startsWith("\uFEFF")).toBe(true)
    expect(body).toContain("Mã cam kết")
    expect(body).toContain("Trạng thái khảo sát")
    expect(body).toContain("Kích cỡ áo")
    expect(body).toContain("Ghi chú khắc tên")
    // Formula triggers neutralized with leading single quote.
    expect(body).toContain("'=SUM(A1:A2)")
    expect(body).toContain("'@Admin")
    expect(body).toContain("'+84901234567")
    expect(body).toContain(`"'=HYPERLINK(""https://evil.example"")"`)
    expect(body).toContain("Đã trả lời")
    expect(body).toContain("Chưa trả lời")
  })

  it("omits survey columns and skips pledge_survey_responses query when survey is absent or draft", async () => {
    state.handler = (call) => {
      if (call.target === "rpc:managed_campaigns") return { data: makeCampaign() }
      if (call.target === "reward_tiers") return { data: [] }
      if (call.target === "campaign_surveys") return { data: null }
      if (call.target === "contributions") {
        return { count: 1, data: [makePledge({ id: PLEDGE_1, reference_code: "GVBK0001" })] }
      }
      return undefined
    }

    const req = new NextRequest(`https://give.vn/quan-ly/chien-dich/${CAMPAIGN}/giao-qua/export`)
    const res = await GET(req, { params: Promise.resolve({ id: CAMPAIGN }) })

    expect(res.status).toBe(200)
    expect(state.calls.some((c) => c.target === "pledge_survey_responses")).toBe(false)
    const body = await res.text()
    expect(body).not.toContain("Trạng thái khảo sát")
  })

  it("paginates via keyset cursor and sets X-Export-Truncated when rows exceed SURVEY_EXPORT_MAX_ROWS", async () => {
    const batchSize = FULFILLMENT_BATCH_MAX
    let batchNum = 0
    state.handler = (call) => {
      if (call.target === "rpc:managed_campaigns") return { data: makeCampaign() }
      if (call.target === "reward_tiers") return { data: [] }
      if (call.target === "campaign_surveys") return { data: null }
      if (call.target === "contributions") {
        batchNum += 1
        // Return batchSize + 1 rows on every batch so lookahead detects hasMore through max rows.
        const rows = Array.from({ length: batchSize + 1 }, (_, i) => {
          const seq = (batchNum - 1) * batchSize + i + 1
          return makePledge({
            id: `00000000-0000-4000-8000-${String(seq).padStart(12, "0")}`,
            reference_code: `GVBK${String(seq).padStart(4, "0")}`,
            created_at: `2026-11-10T04:${String(Math.floor(seq / 60)).padStart(2, "0")}:${String(seq % 60).padStart(2, "0")}Z`,
          })
        })
        return { data: rows }
      }
      return undefined
    }

    const req = new NextRequest(`https://give.vn/quan-ly/chien-dich/${CAMPAIGN}/giao-qua/export`)
    const res = await GET(req, { params: Promise.resolve({ id: CAMPAIGN }) })
    expect(res.status).toBe(200)
    expect(res.headers.get("x-export-truncated")).toBe("true")
    const contribCalls = state.calls.filter((c) => c.target === "contributions")
    expect(contribCalls).toHaveLength(SURVEY_EXPORT_MAX_ROWS / batchSize)
    // Second batch must use keyset `.or(...)` cursor filter instead of offset `.range(...)`.
    expect(op(contribCalls[0], "or")).toBeUndefined()
    expect(String(op(contribCalls[1], "or")?.[0] ?? "")).toContain("created_at.gt.")
    expect(op(contribCalls[0], "range")).toBeUndefined()
  })

  it("maps expired JWT (PGRST301) to 401 and unexpected DB errors to 503 with private headers", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {})
    state.handler = (call) => {
      if (call.target === "rpc:managed_campaigns") {
        return { error: { code: "PGRST301", message: "JWT expired" } }
      }
      return undefined
    }

    const req1 = new NextRequest(`https://give.vn/quan-ly/chien-dich/${CAMPAIGN}/giao-qua/export`)
    const res1 = await GET(req1, { params: Promise.resolve({ id: CAMPAIGN }) })
    expect(res1.status).toBe(401)
    expectPrivateHeaders(res1)

    state.handler = (call) => {
      if (call.target === "rpc:managed_campaigns") {
        return { error: { code: "57014", message: "sensitive@example.com timeout" } }
      }
      return undefined
    }
    const req2 = new NextRequest(`https://give.vn/quan-ly/chien-dich/${CAMPAIGN}/giao-qua/export`)
    const res2 = await GET(req2, { params: Promise.resolve({ id: CAMPAIGN }) })
    expect(res2.status).toBe(503)
    expectPrivateHeaders(res2)
    expect(errorSpy).toHaveBeenCalledWith("fulfillment export failed", "57014")
    errorSpy.mockRestore()
  })
})
