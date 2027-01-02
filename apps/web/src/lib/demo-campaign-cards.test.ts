import { readFileSync, statSync } from "node:fs"
import { resolve } from "node:path"

import { describe, expect, it } from "vitest"

import {
  demoCampaignHref as fullDemoCampaignHref,
  filterSampleCampaigns as fullFilterSampleCampaigns,
  SAMPLE_CAMPAIGNS,
} from "@/lib/demo-campaign"
import {
  demoCampaignHref,
  filterSampleCampaignCards,
  SAMPLE_CAMPAIGN_CARDS,
  type DemoCampaignCardDataset,
  type DemoCampaignCardOverview,
} from "@/lib/demo-campaign-cards"

const CARD_OVERVIEW_KEYS: readonly (keyof DemoCampaignCardOverview)[] = [
  "slug",
  "type",
  "shortTitle",
  "organizerName",
  "badgeHighlight",
  "daysRemainingLabel",
  "hasSponsorMatch",
  "goalVnd",
  "totalResourcesVnd",
  "supportersCount",
]

describe("demo-campaign-cards parity & homepage client bundle isolation (DOS/Give#776)", () => {
  it("keeps SAMPLE_CAMPAIGN_CARDS 100% field-for-field identical to SAMPLE_CAMPAIGNS", () => {
    // Structural assignability guard: full DemoCampaignDataset satisfies DemoCampaignCardDataset
    const assignable: readonly DemoCampaignCardDataset[] = SAMPLE_CAMPAIGNS
    expect(assignable).toHaveLength(SAMPLE_CAMPAIGN_CARDS.length)

    expect(SAMPLE_CAMPAIGN_CARDS).toHaveLength(SAMPLE_CAMPAIGNS.length)

    for (let i = 0; i < SAMPLE_CAMPAIGNS.length; i += 1) {
      const card = SAMPLE_CAMPAIGN_CARDS[i]!
      const full = SAMPLE_CAMPAIGNS[i]!
      expect(Object.keys(card.overview).sort()).toEqual([...CARD_OVERVIEW_KEYS].sort())

      for (const key of CARD_OVERVIEW_KEYS) {
        expect(card.overview[key], `${full.overview.slug}.${key}`).toBe(full.overview[key])
      }
      expect(demoCampaignHref(card.overview.slug)).toBe(fullDemoCampaignHref(full.overview.slug))
    }

    for (const type of [undefined, "all", "give", "back"] as const) {
      const cardSlugs = filterSampleCampaignCards({ type }).map((c) => c.overview.slug)
      const fullSlugs = fullFilterSampleCampaigns({ type }).map((c) => c.overview.slug)
      expect(cardSlugs).toEqual(fullSlugs)
    }

    // Never ship hardcoded "Còn N ngày" countdown copy or U+2014 em-dashes in card titles (DOS/Give#1137, #1848)
    for (const card of SAMPLE_CAMPAIGN_CARDS) {
      expect(card.overview.daysRemainingLabel, card.overview.slug).not.toMatch(/còn\s+\d+\s+ngày/i)
      expect(card.overview.shortTitle, `${card.overview.slug}:shortTitle`).not.toContain("\u2014")
    }
  })

  it("keeps SampleShowcaseStrip and SampleCampaignCard free of demo-campaign.ts imports and under 5 KB", () => {
    const webSrc = resolve(__dirname, "..")
    const cardsPath = resolve(webSrc, "lib/demo-campaign-cards.ts")
    const stripPath = resolve(webSrc, "components/demo/SampleShowcaseStrip.tsx")
    const cardComponentPath = resolve(webSrc, "components/demo/SampleCampaignCard.tsx")

    expect(statSync(cardsPath).size).toBeLessThan(5 * 1024)

    for (const filePath of [cardsPath, stripPath, cardComponentPath]) {
      const src = readFileSync(filePath, "utf8")
      expect(src).not.toMatch(/from\s+["'](?:@\/lib\/|\.\.?\/)demo-campaign(?:\.ts)?["']/)
    }
  })

  it("configures Be_Vietnam_Pro in layout.tsx with preload: false and metric-adjusted swap", () => {
    const layoutPath = resolve(__dirname, "../app/layout.tsx")
    const layoutSrc = readFileSync(layoutPath, "utf8")

    expect(layoutSrc.match(/Be_Vietnam_Pro\s*\(/g)).toHaveLength(1)
    expect(layoutSrc).toContain("preload: false")
    expect(layoutSrc).toContain('display: "swap"')
    expect(layoutSrc).toContain('subsets: ["latin", "vietnamese"]')
    expect(layoutSrc).toContain('weight: ["400", "500", "600", "700"]')
  })
})
