import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import type { CampaignStatus, PublicCampaign } from "@/lib/campaigns"
import { PUBLIC_COVER_CACHE } from "@/lib/cover-route"
import type { BrandOgCardModel } from "@/lib/og-cards"
import { fakeDb, type Call, type Handler } from "@/test/fake-db"

const CAMPAIGN_ID = "33333333-3333-4333-8333-333333333333"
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

const { default: CampaignStatementOpenGraphImage, alt, contentType, dynamic, size } = await import("./opengraph-image")

function campaignFixture(status: CampaignStatus = "live", overrides: Partial<PublicCampaign> = {}): PublicCampaign {
  return {
    id: CAMPAIGN_ID,
    slug: SLUG,
    type: "give",
    funding_model: "flexible",
    category_id: "cat-1",
    title: "Xây trường Bản Mây — Bữa ăn đủ chất cho trẻ em vùng cao",
    summary: "Cùng dựng lớp học mới.",
    story: null,
    beneficiary_name: null,
    beneficiary_relation: null,
    cover_media_id: null,
    asset: "VND",
    goal_amount: 100_000_000,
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
          disbursed_amount: 25_000_000,
          refunded_amount: 0,
          unexplained_out_amount: 0,
          unexplained_out_count: 0,
          supporters_count: 42,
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
    return undefined
  }
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe("CampaignStatementOpenGraphImage (/chien-dich/[slug]/sao-ke/opengraph-image, DOS/Give#1131)", () => {
  it("declares dynamic 1200x630 PNG metadata with plain Vietnamese alt text", () => {
    expect(dynamic).toBe("force-dynamic")
    expect(alt).toContain("Sao kê công khai")
    expect(alt).not.toMatch(FORBIDDEN_JARGON)
    expect(size).toEqual({ width: 1200, height: 630 })
    expect(contentType).toBe("image/png")
  })

  it("renders a cacheable 1200x630 PNG via anonymous dbAs() with zero outbound fetches and plain Vietnamese copy", async () => {
    const externalFetchUrls: string[] = []
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url
        if (!/^data:/i.test(url)) externalFetchUrls.push(url)
        throw new Error(`Blocked fetch in /sao-ke OG test: ${url}`)
      })
    )

    const response = await CampaignStatementOpenGraphImage({ params: Promise.resolve({ slug: SLUG }) })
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
    expect(model?.eyebrow).toContain("Sao kê công khai")
    expect(model?.headline).toContain("Xây trường Bản Mây")
    expect(model?.footer).toBe(`give.vn/chien-dich/${SLUG}/sao-ke`)
    expect(JSON.stringify(model)).not.toMatch(FORBIDDEN_JARGON)
  })

  it("uses Cache-Control: no-store without fake 0 ₫ stats when totals lookup fails", async () => {
    const base = state.handler
    state.handler = (call) =>
      call.target === "public_campaigns" ? { error: { code: "XX000", message: "transient" } } : base(call)

    const response = await CampaignStatementOpenGraphImage({ params: Promise.resolve({ slug: SLUG }) })
    expect(response.status).toBe(200)
    expect(response.headers.get("cache-control")).toBe("no-store")
    expect(state.renderedModels[0]?.stats.join(" ")).not.toContain("0 ₫")
  })

  it("uses a clean short footer instead of a truncated URL when slug is 80 characters", async () => {
    const longSlug = "a".repeat(80)
    const base = state.handler
    state.handler = (call) =>
      call.target === "campaigns" ? { data: campaignFixture("live", { slug: longSlug }) } : base(call)

    const response = await CampaignStatementOpenGraphImage({ params: Promise.resolve({ slug: longSlug }) })
    expect(response.status).toBe(200)
    expect(state.renderedModels[0]?.footer).toBe("give.vn · Sao kê công khai")
    expect((state.renderedModels[0]?.footer ?? "").length).toBeLessThanOrEqual(48)
  })

  it("renders a safe fallback PNG with no-store for invalid, missing, or non-public slugs without leaking draft titles", async () => {
    const badRes = await CampaignStatementOpenGraphImage({ params: Promise.resolve({ slug: "../etc/passwd" }) })
    expect(badRes.status).toBe(200)
    expect(badRes.headers.get("cache-control")).toBe("no-store")
    expect(state.dbAsTokens).toHaveLength(0)

    state.handler = (call) => (call.target === "campaigns" ? { data: null } : undefined)
    const missingRes = await CampaignStatementOpenGraphImage({ params: Promise.resolve({ slug: "khong-ton-tai" }) })
    expect(missingRes.status).toBe(200)
    expect(missingRes.headers.get("cache-control")).toBe("no-store")

    state.handler = (call) =>
      call.target === "campaigns" ? { data: campaignFixture("draft", { title: "Bản nháp bí mật" }) } : undefined
    const draftRes = await CampaignStatementOpenGraphImage({ params: Promise.resolve({ slug: SLUG }) })
    expect(draftRes.status).toBe(200)
    expect(draftRes.headers.get("cache-control")).toBe("no-store")
    const draftModel = state.renderedModels.at(-1)
    expect(JSON.stringify(draftModel)).not.toContain("Bản nháp bí mật")
    expect(JSON.stringify(draftModel)).not.toMatch(FORBIDDEN_JARGON)
  })
})
