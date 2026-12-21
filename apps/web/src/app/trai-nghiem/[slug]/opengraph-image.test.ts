import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { PUBLIC_COVER_CACHE } from "@/lib/cover-route"
import { DEMO_CAMPAIGN } from "@/lib/demo-campaign"
import type { BrandOgCardModel } from "@/lib/og-cards"

const FORBIDDEN_JARGON = /\b(DOSafe|DOS Claw|NAPAS)\b/i

const state = vi.hoisted(() => ({
  renderedModels: [] as BrandOgCardModel[],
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

const { default: DemoCampaignSlugOpenGraphImage, alt, contentType, size } = await import("./opengraph-image")

beforeEach(() => {
  state.renderedModels.length = 0
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe("DemoCampaignSlugOpenGraphImage (/trai-nghiem/[slug]/opengraph-image, DOS/Give#1131)", () => {
  it("declares standard 1200x630 PNG metadata with plain Vietnamese alt text", () => {
    expect(alt).toContain("dự án mẫu minh bạch")
    expect(alt).not.toMatch(FORBIDDEN_JARGON)
    expect(size).toEqual({ width: 1200, height: 630 })
    expect(contentType).toBe("image/png")
  })

  it("renders a cacheable 1200x630 PNG for known demo slugs with zero outbound fetches and explicit demo disclaimer", async () => {
    const externalFetchUrls: string[] = []
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url
        if (!/^data:/i.test(url)) externalFetchUrls.push(url)
        throw new Error(`Blocked fetch in /trai-nghiem/[slug] OG test: ${url}`)
      })
    )

    const slug = DEMO_CAMPAIGN.overview.slug
    const response = await DemoCampaignSlugOpenGraphImage({ params: Promise.resolve({ slug }) })
    expect(response.status).toBe(200)
    expect(response.headers.get("content-type")).toContain("image/png")
    expect(response.headers.get("cache-control")).toBe(PUBLIC_COVER_CACHE)
    expect(response.headers.get("x-content-type-options")).toBe("nosniff")

    const bytes = new Uint8Array(await response.arrayBuffer())
    expect(externalFetchUrls).toEqual([])
    expect(bytes.length).toBeGreaterThan(1000)
    expect(Array.from(bytes.slice(0, 8))).toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])

    const model = state.renderedModels[0]
    expect(model?.eyebrow).toContain("Dự án mẫu")
    expect(model?.stats[2]).toContain("Không chuyển tiền")
    expect(model?.footer).toBe(`give.vn/trai-nghiem/${slug}`)
    expect(JSON.stringify(model)).not.toMatch(FORBIDDEN_JARGON)
  })

  it("renders a valid fallback PNG with Cache-Control: no-store for unknown or empty slugs", async () => {
    const unknownRes = await DemoCampaignSlugOpenGraphImage({ params: Promise.resolve({ slug: "khong-ton-tai" }) })
    expect(unknownRes.status).toBe(200)
    expect(unknownRes.headers.get("cache-control")).toBe("no-store")
    expect(unknownRes.headers.get("x-content-type-options")).toBe("nosniff")

    const bytes = new Uint8Array(await unknownRes.arrayBuffer())
    expect(Array.from(bytes.slice(0, 8))).toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
    expect(JSON.stringify(state.renderedModels.at(-1))).not.toMatch(FORBIDDEN_JARGON)

    const emptyRes = await DemoCampaignSlugOpenGraphImage({ params: Promise.resolve({ slug: "" }) })
    expect(emptyRes.status).toBe(200)
    expect(emptyRes.headers.get("cache-control")).toBe("no-store")
  })
})
