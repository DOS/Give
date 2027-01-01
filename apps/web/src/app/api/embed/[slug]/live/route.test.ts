import { NextRequest } from "next/server"
import { beforeEach, describe, expect, it, vi } from "vitest"

import type { CampaignStatus, PublicCampaign } from "@/lib/campaigns"
import { LIVE_OVERLAY_ANONYMOUS_LABEL, LIVE_OVERLAY_CACHE_CONTROL } from "@/lib/live-overlay"
import { fakeDb, type Call, type Handler } from "@/test/fake-db"

const CAMPAIGN_ID = "33333333-3333-4333-8333-333333333333"
const SLUG = "xay-truong-ban-may"

const state = vi.hoisted(() => ({
  anonHandler: (() => undefined) as Handler,
  anonCalls: [] as Call[],
  serviceCalls: 0,
}))

vi.mock("@/lib/supabase", () => ({
  dbAs: (token?: string) => {
    if (token) throw new Error("api/embed/[slug]/live must NEVER pass a user token")
    return fakeDb((call) => state.anonHandler(call), state.anonCalls)
  },
  dbService: () => {
    state.serviceCalls += 1
    throw new Error("api/embed/[slug]/live must NEVER call dbService()")
  },
}))

const { GET, HEAD } = await import("./route")

function campaignFixture(overrides: Partial<PublicCampaign> = {}): PublicCampaign {
  return {
    id: CAMPAIGN_ID,
    slug: SLUG,
    type: "give",
    funding_model: "flexible",
    category_id: "cat-1",
    title: "Xây trường Bản Mây",
    summary: "Cùng dựng lớp học mới.",
    story: "Chi tiết",
    beneficiary_name: null,
    beneficiary_relation: null,
    cover_media_id: null,
    asset: "VND",
    goal_amount: 100_000_000,
    min_contribution: 20_000,
    stretch_goal_amount: null,
    display_options: { progress_bar: true, backers_count: true, time_remaining: true },
    starts_at: "2026-11-01T00:00:00.000Z",
    ends_at: "2099-12-31T00:00:00.000Z",
    payment_window_days: 7,
    status: "live",
    prelaunch_public: false,
    submitted_at: "2026-11-10T00:00:00.000Z",
    approved_at: "2026-11-11T00:00:00.000Z",
    outcome_at: null,
    created_at: "2026-11-01T00:00:00.000Z",
    updated_at: "2026-11-11T00:00:00.000Z",
    category: null,
    cover: null,
    ...overrides,
  }
}

function totalsFixture(overrides: Record<string, unknown> = {}) {
  return {
    id: CAMPAIGN_ID,
    type: "give",
    asset: "VND",
    goal_amount: 100_000_000,
    pledged_amount: 0,
    paid_amount: 45_000_000,
    disbursable_amount: 45_000_000,
    disbursed_amount: 0,
    refunded_amount: 0,
    unexplained_out_amount: 0,
    unexplained_out_count: 0,
    supporters_count: 18,
    other_in_amount: 0,
    refund_owed_amount: 0,
    backers_count: 0,
    payments_stopped_at: null,
    payments_stopped_note: null,
    own_transfer_amount: 0,
    ...overrides,
  }
}

function req(slug: string) {
  return new NextRequest(`https://give.vn/api/embed/${encodeURIComponent(slug)}/live`)
}

beforeEach(() => {
  state.anonCalls.length = 0
  state.serviceCalls = 0
  state.anonHandler = (call) => {
    if (call.target === "campaigns") return { data: campaignFixture() }
    if (call.target === "public_campaigns") return { data: totalsFixture() }
    if (call.target === "public_statement") {
      return {
        data: [
          {
            id: "tx-1",
            direction: "in",
            asset: "VND",
            amount: 500_000,
            booked_at: "2027-01-01T11:55:00.000Z",
            booked_date_only: false,
            matched: true,
            donor_name: "Minh Anh",
            donor_anonymous: false,
            in_explanation: null,
            own_transfer_label: null,
            return_of: null,
          },
          {
            id: "tx-2",
            direction: "in",
            asset: "VND",
            amount: 200_000,
            booked_at: "2027-01-01T11:50:00.000Z",
            booked_date_only: false,
            matched: true,
            donor_name: "0912345678",
            donor_anonymous: false,
            in_explanation: null,
            own_transfer_label: null,
            return_of: null,
          },
        ],
      }
    }
    if (call.target === "rpc:list_public_campaign_sponsor_matches") return { data: [] }
    return undefined
  }
})

describe("GET / HEAD /api/embed/[slug]/live (DOS/Give#1777)", () => {
  it("returns cached Decree 13 zero-PII JSON with 0 Set-Cookie and noindex", async () => {
    const res = await GET(req(SLUG), { params: Promise.resolve({ slug: SLUG }) })
    expect(res.status).toBe(200)
    expect(res.headers.get("cache-control")).toBe(LIVE_OVERLAY_CACHE_CONTROL)
    expect(res.headers.get("x-robots-tag")).toBe("noindex, nofollow")
    expect(res.headers.get("x-content-type-options")).toBe("nosniff")
    expect(res.headers.get("set-cookie")).toBeNull()
    expect(state.serviceCalls).toBe(0)

    const statementCall = state.anonCalls.find((c) => c.target === "public_statement")
    const selectOp = statementCall?.ops.find((op) => op[0] === "select")
    const columns = String(selectOp?.[1] ?? "")
    expect(columns).not.toMatch(/counterparty_name|counterparty_account|purpose|recipient|description|email|phone/)
    expect(statementCall?.ops).toEqual(
      expect.arrayContaining([
        ["eq", "asset", "VND"],
        ["is", "in_explanation", null],
        ["is", "own_transfer_label", null],
        ["is", "return_of", null],
      ])
    )

    const body = await res.json()
    expect(body.slug).toBe(SLUG)
    expect(body.totalRaisedVnd).toBe(45_000_000)
    expect(body.goalAmountVnd).toBe(100_000_000)
    expect(body.progressPercent).toBe(45)
    expect(body.donorCount).toBe(18)
    expect(body.recentDonations).toEqual([
      {
        id: "tx-1",
        displayName: "Minh Anh",
        amountVnd: 500_000,
        bookedAt: "2027-01-01T11:55:00.000Z",
        bookedDateOnly: false,
      },
      {
        id: "tx-2",
        displayName: LIVE_OVERLAY_ANONYMOUS_LABEL,
        amountVnd: 200_000,
        bookedAt: "2027-01-01T11:50:00.000Z",
        bookedDateOnly: false,
      },
    ])
    expect(JSON.stringify(body)).not.toContain("0912345678")
  })

  it("supports HEAD without body and matching cache headers", async () => {
    const res = await HEAD(req(SLUG), { params: Promise.resolve({ slug: SLUG }) })
    expect(res.status).toBe(200)
    expect(res.headers.get("cache-control")).toBe(LIVE_OVERLAY_CACHE_CONTROL)
    expect(res.headers.get("set-cookie")).toBeNull()
    expect(await res.text()).toBe("")
  })

  it.each<CampaignStatus>(["draft", "in_review", "changes_requested", "approved", "suspended", "cancelled"])(
    "returns 404 with no-store for non-public campaign status %s",
    async (status) => {
      state.anonHandler = () => ({ data: campaignFixture({ status, prelaunch_public: true }) })
      const res = await GET(req(SLUG), { params: Promise.resolve({ slug: SLUG }) })
      expect(res.status).toBe(404)
      expect(res.headers.get("cache-control")).toBe("no-store")
      expect(res.headers.get("x-robots-tag")).toBe("noindex, nofollow")
      expect(res.headers.get("set-cookie")).toBeNull()
    }
  )

  it("returns 404 for invalid/XSS slugs without querying DB", async () => {
    const res = await GET(req('bad"><script>'), { params: Promise.resolve({ slug: 'bad"><script>' }) })
    expect(res.status).toBe(404)
    expect(res.headers.get("cache-control")).toBe("no-store")
    expect(state.anonCalls).toEqual([])
  })

  it("returns 404 for non-VND campaigns and hides donorCount when backers_count is false", async () => {
    state.anonHandler = (call) => {
      if (call.target === "campaigns") return { data: campaignFixture({ asset: "USD" as unknown as "VND" }) }
      return undefined
    }
    const usdRes = await GET(req(SLUG), { params: Promise.resolve({ slug: SLUG }) })
    expect(usdRes.status).toBe(404)

    state.anonHandler = (call) => {
      if (call.target === "campaigns") {
        return {
          data: campaignFixture({
            display_options: { progress_bar: false, backers_count: false, time_remaining: true },
          }),
        }
      }
      if (call.target === "public_campaigns") return { data: totalsFixture() }
      if (call.target === "public_statement") return { data: [] }
      if (call.target === "rpc:list_public_campaign_sponsor_matches") return { data: [] }
      return undefined
    }
    const hiddenRes = await GET(req(SLUG), { params: Promise.resolve({ slug: SLUG }) })
    expect(hiddenRes.status).toBe(200)
    const body = await hiddenRes.json()
    expect(body.showProgressBar).toBe(false)
    expect(body.showBackersCount).toBe(false)
    expect(body.donorCount).toBeNull()
  })

  it("fails closed with 503 and no raw error message on DB failure", async () => {
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {})
    state.anonHandler = () => {
      throw new Error("SECRET_DB_STACK")
    }
    const res = await GET(req(SLUG), { params: Promise.resolve({ slug: SLUG }) })
    expect(res.status).toBe(503)
    expect(res.headers.get("cache-control")).toBe("no-store")
    expect(await res.text()).not.toContain("SECRET_DB_STACK")
    errSpy.mockRestore()
  })
})
