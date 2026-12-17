import { beforeEach, describe, expect, it, vi } from "vitest"

const state = vi.hoisted(() => ({
  campaign: null as Record<string, unknown> | null,
  totals: null as Record<string, unknown> | null,
}))

vi.mock("@/lib/supabase", () => ({ dbAs: () => ({}) }))
vi.mock("@/lib/campaigns", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/campaigns")>()),
  getCampaignBySlug: async () => state.campaign,
}))
vi.mock("@/lib/statement", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/statement")>()),
  getMoneyTotals: async () => {
    if (!state.totals) throw new Error("totals unavailable")
    return state.totals
  },
}))

const { generateMetadata } = await import("./page")

const NOT_FOUND = { title: "Không tìm thấy", robots: { index: false, follow: true } }

const liveCampaign = {
  id: "22222222-2222-4222-8222-222222222222",
  slug: "xay-truong-ban-may",
  type: "give",
  title: "Xây trường Bản Mây",
  status: "live",
  starts_at: "2026-01-01T00:00:00Z",
  ends_at: "2999-01-01T00:00:00Z",
  payments_stopped_at: null,
}

const metadataFor = (slug = "xay-truong-ban-may") => generateMetadata({ params: Promise.resolve({ slug }) })

beforeEach(() => {
  state.campaign = liveCampaign
  state.totals = { payments_stopped_at: null }
})

describe("CampaignPosterPage metadata (/chien-dich/[slug]/ap-phich, DOS/Give#840)", () => {
  it("shares the campaign's preview image on Open Graph and Twitter while staying out of search", async () => {
    const metadata = await metadataFor()
    const image = "/chien-dich/xay-truong-ban-may/opengraph-image"

    expect(metadata.robots).toEqual({ index: false, follow: true })
    expect(metadata.alternates?.canonical).toBe("/chien-dich/xay-truong-ban-may/ap-phich")
    expect(metadata.openGraph).toMatchObject({
      title: "Bản in poster: Xây trường Bản Mây",
      url: "/chien-dich/xay-truong-ban-may/ap-phich",
      images: [{ url: image, width: 1200, height: 630, alt: "Xây trường Bản Mây" }],
    })
    expect(metadata.twitter).toMatchObject({
      card: "summary_large_image",
      title: "Bản in poster: Xây trường Bản Mây",
      images: [image],
    })
  })

  it.each([
    ["missing", null],
    ["not public", { ...liveCampaign, status: "draft" }],
    ["expired but still marked live", { ...liveCampaign, ends_at: "2026-02-01T00:00:00Z" }],
    ["stopped", { ...liveCampaign, payments_stopped_at: "2026-11-01T00:00:00Z" }],
  ])("reveals nothing about a campaign that is %s", async (_label, campaign) => {
    state.campaign = campaign
    expect(await metadataFor()).toStrictEqual(NOT_FOUND)
  })

  it("reveals nothing for a malformed slug or when the totals fail to load", async () => {
    expect(await metadataFor("../etc/passwd")).toStrictEqual(NOT_FOUND)
    state.totals = null
    expect(await metadataFor()).toStrictEqual(NOT_FOUND)
  })
})
