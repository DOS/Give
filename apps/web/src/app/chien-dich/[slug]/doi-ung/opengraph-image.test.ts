import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import type { CampaignStatus, PublicCampaign } from "@/lib/campaigns"
import { PUBLIC_COVER_CACHE } from "@/lib/cover-route"
import type { BrandOgCardModel } from "@/lib/og-cards"
import type { PublicCampaignSponsorMatch } from "@/lib/sponsor-matching"
import { fakeDb, type Call, type Handler } from "@/test/fake-db"

const CAMPAIGN_ID = "44444444-4444-4444-8444-444444444444"
const SLUG = "nuoc-sach-vung-cao"
const FORBIDDEN_JARGON = /\b(DOSafe|DOS Claw|NAPAS)\b/i

const state = vi.hoisted(() => ({
  handler: (() => undefined) as Handler,
  calls: [] as Call[],
  dbAsTokens: [] as (string | undefined)[],
  matches: [] as PublicCampaignSponsorMatch[],
  throwOnMatches: false,
  renderedModels: [] as BrandOgCardModel[],
}))

vi.mock("@/lib/supabase", () => ({
  dbAs: (token?: string) => {
    state.dbAsTokens.push(token)
    return fakeDb((call) => state.handler(call), state.calls)
  },
}))

vi.mock("@/lib/sponsor-matching.server", () => ({
  fetchPublicCampaignSponsorMatchesStrict: async () => {
    if (state.throwOnMatches) throw new Error("RPC unavailable")
    return state.matches
  },
}))

vi.mock("@/lib/og-cards", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/og-cards")>()
  return {
    ...actual,
    renderBrandOgCard: async (model: BrandOgCardModel, options?: { cacheable?: boolean }) => {
      state.renderedModels.push(model)
      return actual.renderBrandOgCard(model, options)
    },
  }
})

const {
  default: CampaignSponsorMatchOpenGraphImage,
  alt,
  contentType,
  dynamic,
  size,
} = await import("./opengraph-image")

function campaignFixture(status: CampaignStatus = "live", overrides: Partial<PublicCampaign> = {}): PublicCampaign {
  return {
    id: CAMPAIGN_ID,
    slug: SLUG,
    type: "give",
    funding_model: "flexible",
    category_id: "cat-1",
    title: "Nước sạch vùng cao Hà Giang",
    summary: "Hệ thống lọc nước sạch cho 3 điểm trường.",
    story: null,
    beneficiary_name: null,
    beneficiary_relation: null,
    cover_media_id: null,
    asset: "VND",
    goal_amount: 150_000_000,
    min_contribution: 20_000,
    stretch_goal_amount: null,
    display_options: { progress_bar: true, backers_count: true, time_remaining: true },
    starts_at: null,
    ends_at: "2099-12-31T00:00:00.000Z",
    payment_window_days: 7,
    status,
    submitted_at: "2026-11-10T00:00:00.000Z",
    approved_at: "2026-11-11T00:00:00.000Z",
    outcome_at: null,
    created_at: "2026-11-01T00:00:00.000Z",
    updated_at: "2026-11-11T00:00:00.000Z",
    category: { id: "cat-1", slug: "y-te", name: "Y tế", icon: null, color: null },
    cover: null,
    ...overrides,
  }
}

const SAMPLE_MATCHES: PublicCampaignSponsorMatch[] = [
  {
    id: "match-1",
    campaign_id: CAMPAIGN_ID,
    sponsor_name: "Công ty Xanh Việt",
    sponsor_logo_url: null,
    sponsor_tagline: "Đồng hành nước sạch",
    sponsor_website_url: "https://xanhviet.vn",
    ratio_num: 1,
    ratio_den: 1,
    match_cap_vnd: 50_000_000,
    eligible_community_vnd: 50_000_000,
    matched_commitment_vnd: 50_000_000,
    remaining_cap_vnd: 0,
    status: "fulfilled",
    verified_amount_vnd: 50_000_000,
    eligible_at_fulfillment_vnd: 50_000_000,
    starts_at: "2026-11-12T00:00:00.000Z",
    ends_at: "2026-11-30T00:00:00.000Z",
    fulfilled_at: "2026-12-01T00:00:00.000Z",
    settlement_booked_at: "2026-12-01T09:00:00.000Z",
  },
  {
    id: "match-2",
    campaign_id: CAMPAIGN_ID,
    sponsor_name: "Doanh nghiệp An Bình",
    sponsor_logo_url: null,
    sponsor_tagline: null,
    sponsor_website_url: null,
    ratio_num: 1,
    ratio_den: 1,
    match_cap_vnd: 30_000_000,
    eligible_community_vnd: 12_000_000,
    matched_commitment_vnd: 12_000_000,
    remaining_cap_vnd: 18_000_000,
    status: "active",
    verified_amount_vnd: null,
    eligible_at_fulfillment_vnd: null,
    starts_at: "2026-12-02T00:00:00.000Z",
    ends_at: null,
    fulfilled_at: null,
    settlement_booked_at: null,
  },
]

beforeEach(() => {
  state.calls.length = 0
  state.dbAsTokens.length = 0
  state.matches = SAMPLE_MATCHES
  state.throwOnMatches = false
  state.renderedModels.length = 0
  state.handler = (call) => (call.target === "campaigns" ? { data: campaignFixture("live") } : undefined)
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe("CampaignSponsorMatchOpenGraphImage (/chien-dich/[slug]/doi-ung/opengraph-image, DOS/Give#1131)", () => {
  it("declares dynamic 1200x630 PNG metadata with plain Vietnamese alt text", () => {
    expect(dynamic).toBe("force-dynamic")
    expect(alt).toContain("Chứng nhận tác động tài trợ đối ứng")
    expect(alt).not.toMatch(FORBIDDEN_JARGON)
    expect(size).toEqual({ width: 1200, height: 630 })
    expect(contentType).toBe("image/png")
  })

  it("renders a cacheable 1200x630 PNG separating settled transfers from pending commitments with zero outbound fetches", async () => {
    const externalFetchUrls: string[] = []
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url
        if (!/^data:/i.test(url)) externalFetchUrls.push(url)
        throw new Error(`Blocked fetch in /doi-ung OG test: ${url}`)
      })
    )

    const response = await CampaignSponsorMatchOpenGraphImage({ params: Promise.resolve({ slug: SLUG }) })
    expect(response.status).toBe(200)
    expect(response.headers.get("content-type")).toContain("image/png")
    expect(response.headers.get("cache-control")).toBe(PUBLIC_COVER_CACHE)
    expect(response.headers.get("x-content-type-options")).toBe("nosniff")
    expect(state.dbAsTokens).toEqual([undefined])

    const bytes = new Uint8Array(await response.arrayBuffer())
    expect(externalFetchUrls).toEqual([])
    expect(bytes.length).toBeGreaterThan(1000)
    expect(Array.from(bytes.slice(0, 8))).toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])

    const model = state.renderedModels[0]
    expect(model?.eyebrow).toContain("1:1")
    expect(model?.headline).toContain("Nước sạch vùng cao Hà Giang")
    expect(model?.stats[0]).toContain("50.000.000")
    expect(model?.stats[1]).toContain("12.000.000")
    expect(model?.stats[2]).toContain("80.000.000")
    expect(model?.footer).toBe(`give.vn/chien-dich/${SLUG}/doi-ung`)
    expect(JSON.stringify(model)).not.toMatch(FORBIDDEN_JARGON)
  })

  it("returns a safe fallback PNG with Cache-Control: no-store for malformed, missing, non-give, zero-match, or errored requests", async () => {
    const badRes = await CampaignSponsorMatchOpenGraphImage({ params: Promise.resolve({ slug: "BAD SLUG" }) })
    expect(badRes.status).toBe(200)
    expect(badRes.headers.get("cache-control")).toBe("no-store")
    expect(state.dbAsTokens).toHaveLength(0)

    state.handler = (call) =>
      call.target === "campaigns" ? { data: campaignFixture("live", { type: "back" }) } : undefined
    const backRes = await CampaignSponsorMatchOpenGraphImage({ params: Promise.resolve({ slug: SLUG }) })
    expect(backRes.status).toBe(200)
    expect(backRes.headers.get("cache-control")).toBe("no-store")

    state.handler = (call) => (call.target === "campaigns" ? { data: campaignFixture("live") } : undefined)
    state.matches = []
    const emptyRes = await CampaignSponsorMatchOpenGraphImage({ params: Promise.resolve({ slug: SLUG }) })
    expect(emptyRes.status).toBe(200)
    expect(emptyRes.headers.get("cache-control")).toBe("no-store")

    state.matches = SAMPLE_MATCHES
    state.throwOnMatches = true
    const errRes = await CampaignSponsorMatchOpenGraphImage({ params: Promise.resolve({ slug: SLUG }) })
    expect(errRes.status).toBe(200)
    expect(errRes.headers.get("cache-control")).toBe("no-store")
    expect(JSON.stringify(state.renderedModels.at(-1))).not.toMatch(FORBIDDEN_JARGON)
  })
})
