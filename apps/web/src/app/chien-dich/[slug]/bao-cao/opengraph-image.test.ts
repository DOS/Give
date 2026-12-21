import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import type { CampaignStatus, PublicCampaign } from "@/lib/campaigns"
import { PUBLIC_COVER_CACHE } from "@/lib/cover-route"
import type { BrandOgCardModel } from "@/lib/og-cards"
import { fakeDb, type Call, type Handler } from "@/test/fake-db"

const CAMPAIGN_ID = "55555555-5555-4555-8555-555555555555"
const SLUG = "cau-treo-nam-pam"
const FORBIDDEN_JARGON = /\b(DOSafe|DOS Claw|NAPAS)\b/i

const state = vi.hoisted(() => ({
  handler: (() => undefined) as Handler,
  calls: [] as Call[],
  dbAsTokens: [] as (string | undefined)[],
  renderedModels: [] as BrandOgCardModel[],
}))

vi.mock("@/lib/supabase", () => ({
  dbAs: (token?: string) => {
    state.dbAsTokens.push(token)
    return fakeDb((call) => state.handler(call), state.calls)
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

const { default: CampaignReportOpenGraphImage, alt, contentType, dynamic, size } = await import("./opengraph-image")

function campaignFixture(status: CampaignStatus = "closed", overrides: Partial<PublicCampaign> = {}): PublicCampaign {
  return {
    id: CAMPAIGN_ID,
    slug: SLUG,
    type: "give",
    funding_model: "flexible",
    category_id: "cat-1",
    title: "Cầu treo dân sinh Nậm Păm",
    summary: "Xây cầu đi học an toàn cho 180 học sinh.",
    story: null,
    beneficiary_name: null,
    beneficiary_relation: null,
    cover_media_id: null,
    asset: "VND",
    goal_amount: 200_000_000,
    min_contribution: 20_000,
    stretch_goal_amount: null,
    display_options: { progress_bar: true, backers_count: true, time_remaining: true },
    starts_at: null,
    ends_at: "2026-12-01T00:00:00.000Z",
    payment_window_days: 7,
    status,
    submitted_at: "2026-10-10T00:00:00.000Z",
    approved_at: "2026-10-11T00:00:00.000Z",
    outcome_at: "2026-12-01T00:00:00.000Z",
    created_at: "2026-10-01T00:00:00.000Z",
    updated_at: "2026-12-01T00:00:00.000Z",
    category: { id: "cat-1", slug: "cong-dong", name: "Cộng đồng", icon: null, color: null },
    cover: null,
    ...overrides,
  }
}

beforeEach(() => {
  state.calls.length = 0
  state.dbAsTokens.length = 0
  state.renderedModels.length = 0
  state.handler = (call) => {
    if (call.target === "campaigns") return { data: campaignFixture("closed") }
    if (call.target === "public_campaigns") {
      return {
        data: {
          id: CAMPAIGN_ID,
          type: "give",
          asset: "VND",
          goal_amount: 200_000_000,
          pledged_amount: 0,
          paid_amount: 210_000_000,
          disbursable_amount: 210_000_000,
          disbursed_amount: 210_000_000,
          refunded_amount: 0,
          unexplained_out_amount: 0,
          unexplained_out_count: 0,
          supporters_count: 185,
          other_in_amount: 0,
          refund_owed_amount: 0,
          backers_count: 0,
          payments_stopped_at: null,
          payments_stopped_note: null,
          own_transfer_amount: 0,
        },
      }
    }
    if (call.target === "rpc:public_organizer") {
      return { data: [{ display_name: "Quỹ Nhịp Cầu", kind: "organization", verification_status: "verified" }] }
    }
    return undefined
  }
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe("CampaignReportOpenGraphImage (/chien-dich/[slug]/bao-cao/opengraph-image, DOS/Give#1131)", () => {
  it("declares dynamic 1200x630 PNG metadata with plain Vietnamese alt text", () => {
    expect(dynamic).toBe("force-dynamic")
    expect(alt).toContain("Nghị định 93/2021")
    expect(alt).not.toMatch(FORBIDDEN_JARGON)
    expect(size).toEqual({ width: 1200, height: 630 })
    expect(contentType).toBe("image/png")
  })

  it("renders a cacheable 1200x630 PNG for closing dossiers with 100% explained ratio and zero outbound fetches", async () => {
    const externalFetchUrls: string[] = []
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url
        if (!/^data:/i.test(url)) externalFetchUrls.push(url)
        throw new Error(`Blocked fetch in /bao-cao OG test: ${url}`)
      })
    )

    const response = await CampaignReportOpenGraphImage({ params: Promise.resolve({ slug: SLUG }) })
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
    expect(model?.eyebrow).toContain("Hồ sơ quyết toán")
    expect(model?.stats[2]).toBe("Giải trình 100%")
    expect(model?.footer).toBe(`give.vn/chien-dich/${SLUG}/bao-cao`)
    expect(JSON.stringify(model)).not.toMatch(FORBIDDEN_JARGON)
  })

  it("caps explained percentage at 99% whenever any unexplained outflow exists", async () => {
    const base = state.handler
    state.handler = (call) => {
      if (call.target === "public_campaigns") {
        return {
          data: {
            id: CAMPAIGN_ID,
            type: "give",
            asset: "VND",
            goal_amount: 200_000_000,
            pledged_amount: 0,
            paid_amount: 200_000_000,
            disbursable_amount: 200_000_000,
            disbursed_amount: 200_000_000,
            refunded_amount: 0,
            unexplained_out_amount: 100_000,
            unexplained_out_count: 1,
            supporters_count: 100,
            other_in_amount: 0,
            refund_owed_amount: 0,
            backers_count: 0,
            payments_stopped_at: null,
            payments_stopped_note: null,
            own_transfer_amount: 0,
          },
        }
      }
      return base(call)
    }

    const response = await CampaignReportOpenGraphImage({ params: Promise.resolve({ slug: SLUG }) })
    expect(response.status).toBe(200)
    expect(state.renderedModels[0]?.stats[2]).toBe("Giải trình 99%")
  })

  it("uses Cache-Control: no-store without fake 0 ₫ stats when totals lookup fails and keeps 80-char slug footer clean", async () => {
    const base = state.handler
    state.handler = (call) =>
      call.target === "public_campaigns" ? { error: { code: "XX000", message: "transient" } } : base(call)

    const failedRes = await CampaignReportOpenGraphImage({ params: Promise.resolve({ slug: SLUG }) })
    expect(failedRes.status).toBe(200)
    expect(failedRes.headers.get("cache-control")).toBe("no-store")
    expect(state.renderedModels[0]?.stats.join(" ")).not.toContain("0 ₫")

    const longSlug = "b".repeat(80)
    state.handler = (call) =>
      call.target === "campaigns" ? { data: campaignFixture("closed", { slug: longSlug }) } : base(call)

    const longRes = await CampaignReportOpenGraphImage({ params: Promise.resolve({ slug: longSlug }) })
    expect(longRes.status).toBe(200)
    expect(state.renderedModels.at(-1)?.footer).toBe("give.vn · Hồ sơ Nghị định 93")
    expect((state.renderedModels.at(-1)?.footer ?? "").length).toBeLessThanOrEqual(48)
  })

  it("returns a safe fallback PNG with Cache-Control: no-store for invalid, missing, or non-public slugs", async () => {
    const badRes = await CampaignReportOpenGraphImage({ params: Promise.resolve({ slug: "../secret" }) })
    expect(badRes.status).toBe(200)
    expect(badRes.headers.get("cache-control")).toBe("no-store")
    expect(state.dbAsTokens).toHaveLength(0)

    state.handler = (call) => (call.target === "campaigns" ? { data: null } : undefined)
    const missingRes = await CampaignReportOpenGraphImage({ params: Promise.resolve({ slug: "khong-ton-tai" }) })
    expect(missingRes.status).toBe(200)
    expect(missingRes.headers.get("cache-control")).toBe("no-store")

    state.handler = (call) =>
      call.target === "campaigns" ? { data: campaignFixture("in_review", { title: "Nội bộ chưa duyệt" }) } : undefined
    const privateRes = await CampaignReportOpenGraphImage({ params: Promise.resolve({ slug: SLUG }) })
    expect(privateRes.status).toBe(200)
    expect(privateRes.headers.get("cache-control")).toBe("no-store")
    expect(JSON.stringify(state.renderedModels.at(-1))).not.toContain("Nội bộ chưa duyệt")
    expect(JSON.stringify(state.renderedModels.at(-1))).not.toMatch(FORBIDDEN_JARGON)
  })
})
