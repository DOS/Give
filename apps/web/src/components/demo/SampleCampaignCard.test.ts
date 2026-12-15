import { Window } from "happy-dom"
import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it } from "vitest"

import { getDemoCampaignBySlug, SAMPLE_CAMPAIGNS, type DemoCampaignDataset } from "@/lib/demo-campaign"

import { SampleCampaignCard } from "./SampleCampaignCard"

function parseMetaLine(dataset: DemoCampaignDataset): string {
  const html = renderToStaticMarkup(createElement(SampleCampaignCard, { dataset }))
  const win = new Window()
  win.document.body.innerHTML = html
  const article = win.document.querySelector("article")
  if (!article) throw new Error("Expected <article> root in SampleCampaignCard output")
  const metaTrack = article.children[4]
  return metaTrack?.textContent.trim() ?? ""
}

describe("SampleCampaignCard meta line deduplication (DOS/Give#736)", () => {
  it("deduplicates identical daysRemainingLabel and badgeHighlight and skips blank labels", () => {
    const base = getDemoCampaignBySlug("anh-sang-hoc-duong")
    const duplicatedDataset: DemoCampaignDataset = {
      ...base,
      overview: {
        ...base.overview,
        daysRemainingLabel: "  Đã tổng kết NĐ93  ",
        badgeHighlight: "đã tổng kết nđ93",
      },
    }

    expect(parseMetaLine(duplicatedDataset)).toBe("112 người ủng hộ · Đã tổng kết NĐ93")

    const blankBadgeDataset: DemoCampaignDataset = {
      ...base,
      overview: {
        ...base.overview,
        daysRemainingLabel: "Đã kết thúc",
        badgeHighlight: "   ",
      },
    }

    expect(parseMetaLine(blankBadgeDataset)).toBe("112 người ủng hộ · Đã kết thúc")
  })

  it("renders 'Đã tổng kết NĐ93' once on anh-sang-hoc-duong and never repeats meta segments", () => {
    const anhSang = getDemoCampaignBySlug("anh-sang-hoc-duong")
    const anhSangMeta = parseMetaLine(anhSang)
    expect(anhSangMeta).toBe("112 người ủng hộ · Đã kết thúc · Đã tổng kết NĐ93")
    expect(anhSangMeta.match(/Đã tổng kết NĐ93/g)).toHaveLength(1)

    for (const dataset of SAMPLE_CAMPAIGNS) {
      const meta = parseMetaLine(dataset)
      const segments = meta.split(" · ").map((s) => s.trim().toLocaleLowerCase("vi-VN"))
      expect(new Set(segments).size, dataset.overview.slug).toBe(segments.length)
    }
  })
})
