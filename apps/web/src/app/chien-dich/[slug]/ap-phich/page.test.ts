import { renderToStaticMarkup } from "react-dom/server"
import { beforeEach, describe, expect, it, vi } from "vitest"

const state = vi.hoisted(() => ({
  campaign: null as Record<string, unknown> | null,
  totals: null as Record<string, unknown> | null,
}))

vi.mock("@/lib/supabase", () => ({ dbAs: () => ({}) }))
vi.mock("@/lib/campaigns", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/campaigns")>()),
  getCampaignBySlug: async () => state.campaign,
  getPublicOrganizer: async () => null,
}))
vi.mock("@/lib/statement", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/statement")>()),
  getMoneyTotals: async () => {
    if (!state.totals) throw new Error("totals unavailable")
    return state.totals
  },
}))

const { default: CampaignPosterPage, generateMetadata } = await import("./page")

const NOT_FOUND = { title: "Không tìm thấy", robots: { index: false, follow: true } }

const liveCampaign = {
  id: "22222222-2222-4222-8222-222222222222",
  slug: "xay-truong-ban-may",
  type: "give",
  title: "Xây trường Bản Mây",
  summary: "Dựng lớp học kiên cố cho trẻ em vùng cao.",
  asset: "VND",
  goal_amount: 100_000_000,
  display_options: { progress_bar: true, backers_count: true, time_remaining: true },
  status: "live",
  starts_at: "2026-01-01T00:00:00Z",
  ends_at: "2999-01-01T00:00:00Z",
  payments_stopped_at: null,
}

const metadataFor = (slug = "xay-truong-ban-may") => generateMetadata({ params: Promise.resolve({ slug }) })

beforeEach(() => {
  state.campaign = liveCampaign
  state.totals = {
    id: liveCampaign.id,
    type: "give",
    asset: "VND",
    goal_amount: 100_000_000,
    paid_amount: 45_000_000,
    pledged_amount: 0,
    supporters_count: 32,
    backers_count: 0,
    payments_stopped_at: null,
  }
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

describe("CampaignPosterPage SSR print guidance & QR invariants (/chien-dich/[slug]/ap-phich, DOS/Give#1097)", () => {
  it.each(["a4", "a5"] as const)(
    "renders plain-Vietnamese print guidance with zero print jargon while preserving %s print CSS and SSR vector QR codes",
    async (size) => {
      const html = renderToStaticMarkup(
        await CampaignPosterPage({
          params: Promise.resolve({ slug: "xay-truong-ban-may" }),
          searchParams: Promise.resolve({ size }),
        })
      )

      expect(html).toContain("Nhấn &quot;In poster&quot; để in giấy A4/A5 hoặc lưu PDF — mã QR luôn sắc nét.")
      expect(html).not.toContain("Ctrl/Cmd + P")
      expect(html).not.toContain("mã QR dạng vector")
      expect(html).toContain(`data-poster-size="${size}"`)
      expect(html).toContain("@page")
      expect(html).toContain('shape-rendering="crispEdges"')
      expect(html).toContain('data-qr-block="primary"')
      expect(html).toContain('data-qr-block="statement"')
      expect(html).not.toMatch(
        /\b(?:bg|text|border)-(?:white|black|gray|slate|zinc|neutral|stone|emerald|green|orange|amber|red)-/
      )
    }
  )
})
