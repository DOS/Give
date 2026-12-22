import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import type { CampaignStatus, PublicCampaign } from "@/lib/campaigns"
import { PUBLIC_COVER_CACHE } from "@/lib/cover-route"
import type { BrandOgCardModel } from "@/lib/og-cards"
import { fakeDb, type Call, type Handler } from "@/test/fake-db"

const CAMPAIGN_ID = "66666666-6666-4666-8666-666666666666"
const SLUG = "xay-truong-ban-may"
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

const { default: CampaignUpdatesOpenGraphImage, alt, contentType, dynamic, size } = await import("./opengraph-image")

function campaignFixture(status: CampaignStatus = "live", overrides: Partial<PublicCampaign> = {}): PublicCampaign {
  return {
    id: CAMPAIGN_ID,
    slug: SLUG,
    type: "give",
    funding_model: "flexible",
    category_id: "cat-1",
    title: "Xây trường Bản Mây",
    summary: "Dựng lớp học kiên cố cho trẻ em vùng cao.",
    story: null,
    beneficiary_name: null,
    beneficiary_relation: null,
    cover_media_id: null,
    asset: "VND",
    goal_amount: 100_000_000,
    min_contribution: 20_000,
    stretch_goal_amount: null,
    display_options: { progress_bar: true, backers_count: true, time_remaining: true },
    starts_at: "2026-10-01T00:00:00.000Z",
    ends_at: "2027-01-31T00:00:00.000Z",
    payment_window_days: 7,
    status,
    prelaunch_public: false,
    submitted_at: "2026-09-25T00:00:00.000Z",
    approved_at: "2026-09-28T00:00:00.000Z",
    outcome_at: null,
    created_at: "2026-09-20T00:00:00.000Z",
    updated_at: "2026-11-01T00:00:00.000Z",
    category: { id: "cat-1", slug: "giao-duc", name: "Giáo dục", icon: null, color: null },
    cover: null,
    ...overrides,
  }
}

beforeEach(() => {
  state.calls.length = 0
  state.dbAsTokens.length = 0
  state.renderedModels.length = 0
  state.handler = (call) => {
    if (call.target === "campaigns") return { data: campaignFixture("live") }
    if (call.target === "public_campaigns") {
      return {
        data: {
          id: CAMPAIGN_ID,
          type: "give",
          asset: "VND",
          goal_amount: 100_000_000,
          pledged_amount: 0,
          paid_amount: 65_000_000,
          disbursable_amount: 65_000_000,
          disbursed_amount: 30_000_000,
          refunded_amount: 0,
          unexplained_out_amount: 0,
          unexplained_out_count: 0,
          supporters_count: 55,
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
      return { data: [{ display_name: "Quỹ Bản Mây", kind: "organization", verification_status: "verified" }] }
    }
    if (call.target === "campaign_milestones") {
      return {
        data: [
          {
            id: "m-1",
            campaign_id: CAMPAIGN_ID,
            title: "Mốc 1: Khởi công",
            description: null,
            target_amount: 50_000_000,
            sort_order: 1,
            unlock_note: null,
          },
          {
            id: "m-2",
            campaign_id: CAMPAIGN_ID,
            title: "Mốc 2: Hoàn thiện",
            description: null,
            target_amount: 100_000_000,
            sort_order: 2,
            unlock_note: null,
          },
        ],
      }
    }
    if (call.target === "rpc:list_campaign_updates_for_viewer") {
      return {
        data: [
          {
            id: "u-1",
            title: "Khởi công móng",
            body: "Công khai",
            visibility: "public",
            locked: false,
            published_at: "2026-10-10T00:00:00.000Z",
          },
          {
            id: "u-2",
            title: "Tin riêng người ủng hộ",
            body: null,
            visibility: "backers",
            locked: true,
            published_at: "2026-10-12T00:00:00.000Z",
          },
        ],
      }
    }
    return undefined
  }
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe("CampaignUpdatesOpenGraphImage (/chien-dich/[slug]/cap-nhat/opengraph-image, DOS/Give#1144)", () => {
  it("declares dynamic 1200x630 PNG metadata with plain Vietnamese alt text", () => {
    expect(dynamic).toBe("force-dynamic")
    expect(alt).toContain("Hành trình")
    expect(alt).not.toMatch(FORBIDDEN_JARGON)
    expect(size).toEqual({ width: 1200, height: 630 })
    expect(contentType).toBe("image/png")
  })

  it("renders a cacheable 1200x630 PNG counting only public unlocked updates and zero outbound fetches", async () => {
    const externalFetchUrls: string[] = []
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url
        if (!/^data:/i.test(url)) externalFetchUrls.push(url)
        throw new Error(`Blocked fetch in /cap-nhat OG test: ${url}`)
      })
    )

    const response = await CampaignUpdatesOpenGraphImage({ params: Promise.resolve({ slug: SLUG }) })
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
    expect(model?.headline).toBe("Xây trường Bản Mây")
    expect(model?.stats).toEqual(["Đạt 65% mục tiêu", "2 mốc mục tiêu", "1 cập nhật công khai"])
    expect(model?.footer).toBe(`give.vn/chien-dich/${SLUG}/cap-nhat`)
    expect(JSON.stringify(model)).not.toContain("Tin riêng người ủng hộ")
    expect(JSON.stringify(model)).not.toMatch(FORBIDDEN_JARGON)
  })

  it("uses Cache-Control: no-store when totals lookup fails and keeps 80-char slug footer clean", async () => {
    const base = state.handler
    state.handler = (call) =>
      call.target === "public_campaigns" ? { error: { code: "XX000", message: "transient" } } : base(call)

    const failedRes = await CampaignUpdatesOpenGraphImage({ params: Promise.resolve({ slug: SLUG }) })
    expect(failedRes.status).toBe(200)
    expect(failedRes.headers.get("cache-control")).toBe("no-store")

    const longSlug = "c".repeat(80)
    state.handler = (call) =>
      call.target === "campaigns" ? { data: campaignFixture("live", { slug: longSlug }) } : base(call)

    const longRes = await CampaignUpdatesOpenGraphImage({ params: Promise.resolve({ slug: longSlug }) })
    expect(longRes.status).toBe(200)
    expect(state.renderedModels.at(-1)?.footer).toBe("give.vn · Hành trình & Cập nhật")
    expect((state.renderedModels.at(-1)?.footer ?? "").length).toBeLessThanOrEqual(48)
  })

  it("returns a safe fallback PNG with Cache-Control: no-store for invalid, missing, or non-public slugs", async () => {
    const badRes = await CampaignUpdatesOpenGraphImage({ params: Promise.resolve({ slug: "../secret" }) })
    expect(badRes.status).toBe(200)
    expect(badRes.headers.get("cache-control")).toBe("no-store")
    expect(state.dbAsTokens).toHaveLength(0)

    state.handler = (call) => (call.target === "campaigns" ? { data: null } : undefined)
    const missingRes = await CampaignUpdatesOpenGraphImage({ params: Promise.resolve({ slug: "khong-ton-tai" }) })
    expect(missingRes.status).toBe(200)
    expect(missingRes.headers.get("cache-control")).toBe("no-store")

    state.handler = (call) =>
      call.target === "campaigns" ? { data: campaignFixture("draft", { title: "Bản nháp bí mật" }) } : undefined
    const privateRes = await CampaignUpdatesOpenGraphImage({ params: Promise.resolve({ slug: SLUG }) })
    expect(privateRes.status).toBe(200)
    expect(privateRes.headers.get("cache-control")).toBe("no-store")
    expect(JSON.stringify(state.renderedModels.at(-1))).not.toContain("Bản nháp bí mật")
    expect(JSON.stringify(state.renderedModels.at(-1))).not.toMatch(FORBIDDEN_JARGON)
  })
})
