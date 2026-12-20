import { NextRequest } from "next/server"
import { beforeEach, describe, expect, it, vi } from "vitest"

import type { CampaignStatus, CampaignType } from "@/lib/campaigns"
import { fakeDb, type Call, type Handler } from "@/test/fake-db"

const OWNER = "11111111-1111-4111-8111-111111111111"
const CO_EDITOR = "99999999-9999-4999-8999-999999999999"
const CAMPAIGN = "22222222-2222-4222-8222-222222222222"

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
  type = "give" as CampaignType,
  status = "live" as CampaignStatus,
  slug = "xay-truong-vung-cao",
  title = "Xây trường vùng cao",
  ends_at = "2027-01-31T00:00:00Z" as string | null,
} = {}) {
  return {
    id: CAMPAIGN,
    organizer_id,
    slug,
    title,
    type,
    funding_model: type === "give" ? "flexible" : "all_or_nothing",
    asset: "VND",
    goal_amount: 100_000_000,
    starts_at: "2026-11-01T00:00:00Z",
    ends_at,
    payments_stopped_at: null,
    status,
  }
}

function makeAnalytics(days = 30) {
  return {
    campaign_id: CAMPAIGN,
    campaign_type: "give",
    days,
    start_date: "2026-11-09",
    end_date: "2026-12-08",
    totals: {
      views: 400,
      share_clicks: 25,
      contributions_count: 10,
      contributions_amount: 12_000_000,
      conversion_rate: 0.025,
    },
    daily: [
      {
        date: "2026-12-07",
        views: 150,
        share_clicks: 10,
        contributions_count: 4,
        contributions_amount: 5_000_000,
      },
      {
        date: "2026-12-08",
        views: 250,
        share_clicks: 15,
        contributions_count: 6,
        contributions_amount: 7_000_000,
      },
    ],
    referrers: [
      { bucket: "facebook.com", views: 250 },
      { bucket: "zalo", views: 100 },
      { bucket: "direct", views: 50 },
    ],
  }
}

function makeTotals() {
  return {
    id: CAMPAIGN,
    type: "give",
    asset: "VND",
    goal_amount: 100_000_000,
    pledged_amount: 0,
    paid_amount: 50_000_000,
    disbursable_amount: 50_000_000,
    disbursed_amount: 0,
    refunded_amount: 0,
    unexplained_out_amount: 0,
    unexplained_out_count: 0,
    supporters_count: 35,
    other_in_amount: 10_000_000, // Honest raised = 40M
    refund_owed_amount: 0,
    backers_count: 0,
    payments_stopped_at: null,
    payments_stopped_note: null,
    own_transfer_amount: 0,
  }
}

function expectPrivateHeaders(res: Response) {
  expect(res.headers.get("cache-control")).toBe("private, no-store")
  expect(res.headers.get("vary")).toBe("Cookie")
  expect(res.headers.get("referrer-policy")).toBe("no-referrer")
  expect(res.headers.get("x-content-type-options")).toBe("nosniff")
  expect(res.headers.get("x-robots-tag")).toBe("noindex, nofollow")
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

describe("GET /quan-ly/chien-dich/[id]/phan-tich/export (DOS/Give#409)", () => {
  it("returns 401 with private no-store headers when signed out without querying DB", async () => {
    state.session = null
    const req = new NextRequest(`https://give.vn/quan-ly/chien-dich/${CAMPAIGN}/phan-tich/export?days=7`)
    const res = await GET(req, { params: Promise.resolve({ id: CAMPAIGN }) })

    expect(res.status).toBe(401)
    expectPrivateHeaders(res)
    expect(state.calls).toHaveLength(0)
    expect(state.serviceUsed).toBe(false)
  })

  it("returns 404 for non-UUID id without querying DB", async () => {
    const req = new NextRequest("https://give.vn/quan-ly/chien-dich/not-a-uuid/phan-tich/export")
    const res = await GET(req, { params: Promise.resolve({ id: "not-a-uuid" }) })

    expect(res.status).toBe(404)
    expectPrivateHeaders(res)
    expect(state.calls).toHaveLength(0)
  })

  it.each([
    ["missing campaign", () => null],
    ["co-organizer editor / non-owner (DOS/Give#264)", () => makeCampaign({ organizer_id: CO_EDITOR })],
  ])("returns 404 with private headers on %s and never reads analytics or ambassadors", async (_label, getCampaign) => {
    state.handler = (call) => {
      if (call.target === "rpc:managed_campaigns") return { data: getCampaign() }
      return undefined
    }

    const req = new NextRequest(`https://give.vn/quan-ly/chien-dich/${CAMPAIGN}/phan-tich/export?days=30`)
    const res = await GET(req, { params: Promise.resolve({ id: CAMPAIGN }) })

    expect(res.status).toBe(404)
    expectPrivateHeaders(res)
    expect(state.serviceUsed).toBe(false)
    expect(state.tokens).toEqual(["owner-jwt"])
    expect(state.calls.map((c) => c.target)).toEqual(["rpc:managed_campaigns"])
  })

  it("exports UTF-8 BOM formula-safe CSV with honest VND math, strict headers, and sanitized filename", async () => {
    state.handler = (call) => {
      if (call.target === "rpc:managed_campaigns") {
        return {
          data: makeCampaign({
            title: "=SUM(A1:A2)",
            slug: 'Chiến Dịch "Xây Trường"\r\n2026',
          }),
        }
      }
      if (call.target === "rpc:get_campaign_analytics") return { data: makeAnalytics(7) }
      if (call.target === "public_campaigns") return { data: makeTotals() }
      if (call.target === "rpc:campaign_ambassador_leaderboard") {
        return {
          data: [
            { ref_code: "ab12cd34", display_name: "+EvilAmbassador", matched_count: 4, matched_total_vnd: 10_000_000 },
          ],
        }
      }
      return undefined
    }

    const req = new NextRequest(`https://give.vn/quan-ly/chien-dich/${CAMPAIGN}/phan-tich/export?days=7`)
    const res = await GET(req, { params: Promise.resolve({ id: CAMPAIGN }) })

    expect(res.status).toBe(200)
    expectPrivateHeaders(res)
    expect(res.headers.get("content-type")).toBe("text/csv; charset=utf-8")
    expect(res.headers.get("content-disposition")).toBe(
      'attachment; filename="thong-ke-chien-dich-xay-truong-2026-7ngay.csv"'
    )
    expect(state.serviceUsed).toBe(false)
    expect(state.tokens).toEqual(["owner-jwt"])

    const rpcCall = state.calls.find((c) => c.target === "rpc:get_campaign_analytics")
    expect(rpcCall?.ops).toEqual([["args", { p_campaign_id: CAMPAIGN, p_days: 7 }]])

    const bytes = new Uint8Array(await res.arrayBuffer())
    expect([...bytes.slice(0, 3)]).toEqual([0xef, 0xbb, 0xbf])
    const body = new TextDecoder("utf-8", { ignoreBOM: true }).decode(bytes)
    expect(body.startsWith("\uFEFF")).toBe(true)
    // Formula triggers neutralized
    expect(body).toContain("'=SUM(A1:A2)")
    expect(body).toContain("'+EvilAmbassador")
    // Honest raised VND (50M - 10M other_in = 40M, NOT 50M)
    expect(body).toContain("Tổng đã gây quỹ lũy kế (VND),40000000")
    expect(body).toContain("ab12cd34,4,10000000,25")
    // Daily and referrer rows present
    expect(body).toContain("2026-12-07,150,10,4,5000000,2.67")
    expect(body).toContain("Facebook,facebook.com,250,62.5")
  })

  it("validates ?days= strictly against [7, 30, 90] and defaults invalid values to 30", async () => {
    state.handler = (call) => {
      if (call.target === "rpc:managed_campaigns") return { data: makeCampaign({ status: "draft" }) }
      if (call.target === "rpc:get_campaign_analytics") return { data: makeAnalytics(30) }
      return undefined
    }

    const req = new NextRequest(`https://give.vn/quan-ly/chien-dich/${CAMPAIGN}/phan-tich/export?days=365`)
    const res = await GET(req, { params: Promise.resolve({ id: CAMPAIGN }) })

    expect(res.status).toBe(200)
    expect(res.headers.get("content-disposition")).toBe(
      'attachment; filename="thong-ke-xay-truong-vung-cao-30ngay.csv"'
    )
    const rpcCall = state.calls.find((c) => c.target === "rpc:get_campaign_analytics")
    expect(rpcCall?.ops).toEqual([["args", { p_campaign_id: CAMPAIGN, p_days: 30 }]])
    // Draft campaign skips public_campaigns and ambassador leaderboard queries
    expect(state.calls.some((c) => c.target === "public_campaigns")).toBe(false)
    expect(state.calls.some((c) => c.target === "rpc:campaign_ambassador_leaderboard")).toBe(false)
  })

  it("degrades fail-open when ambassador leaderboard or totals lookup fails", async () => {
    state.handler = (call) => {
      if (call.target === "rpc:managed_campaigns") return { data: makeCampaign() }
      if (call.target === "rpc:get_campaign_analytics") return { data: makeAnalytics(30) }
      if (call.target === "public_campaigns") return { error: { code: "57014", message: "timeout" } }
      if (call.target === "rpc:campaign_ambassador_leaderboard") return { error: { code: "57014", message: "timeout" } }
      return undefined
    }

    const req = new NextRequest(`https://give.vn/quan-ly/chien-dich/${CAMPAIGN}/phan-tich/export?days=30`)
    const res = await GET(req, { params: Promise.resolve({ id: CAMPAIGN }) })

    expect(res.status).toBe(200)
    expectPrivateHeaders(res)
    const body = await res.text()
    expect(body).toContain("Chi tiết theo ngày")
    expect(body).not.toContain("Đại sứ lan tỏa (công khai)")
  })

  it("maps GIVE_CAMPAIGN_NOT_FOUND to 404, PGRST301 to 401, and DB errors to 503 with private headers", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {})

    state.handler = (call) => {
      if (call.target === "rpc:managed_campaigns") return { data: makeCampaign() }
      if (call.target === "rpc:get_campaign_analytics") {
        return { error: { code: "P0002", message: "GIVE_CAMPAIGN_NOT_FOUND" } }
      }
      return undefined
    }
    const res404 = await GET(new NextRequest(`https://give.vn/quan-ly/chien-dich/${CAMPAIGN}/phan-tich/export`), {
      params: Promise.resolve({ id: CAMPAIGN }),
    })
    expect(res404.status).toBe(404)
    expectPrivateHeaders(res404)

    state.handler = (call) => {
      if (call.target === "rpc:managed_campaigns") return { error: { code: "PGRST301", message: "JWT expired" } }
      return undefined
    }
    const res401 = await GET(new NextRequest(`https://give.vn/quan-ly/chien-dich/${CAMPAIGN}/phan-tich/export`), {
      params: Promise.resolve({ id: CAMPAIGN }),
    })
    expect(res401.status).toBe(401)
    expectPrivateHeaders(res401)

    state.handler = (call) => {
      if (call.target === "rpc:managed_campaigns") return { data: makeCampaign() }
      if (call.target === "rpc:get_campaign_analytics") {
        return { error: { code: "57014", message: "sensitive@example.com timeout" } }
      }
      return undefined
    }
    const res503 = await GET(new NextRequest(`https://give.vn/quan-ly/chien-dich/${CAMPAIGN}/phan-tich/export`), {
      params: Promise.resolve({ id: CAMPAIGN }),
    })
    expect(res503.status).toBe(503)
    expectPrivateHeaders(res503)
    expect(errorSpy).toHaveBeenCalledWith("analytics export failed", "57014")
    errorSpy.mockRestore()
  })
})
