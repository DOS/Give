import { Window } from "happy-dom"
import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it } from "vitest"

import { getDemoCampaignBySlug, SAMPLE_CAMPAIGNS, type DemoCampaignDataset } from "@/lib/demo-campaign"
import { SAMPLE_CAMPAIGN_CARDS } from "@/lib/demo-campaign-cards"

import { SampleCampaignCard, sampleCoverTransitionName, splitSampleTitle } from "./SampleCampaignCard"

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

describe("SampleCampaignCard v40 Wave 1B polish & sample title guard (DOS/Give#751)", () => {
  it("preserves '(Dự án mẫu)' in every sample title and uses diacritic-safe hover styling + hover elevation fallback", () => {
    for (const dataset of SAMPLE_CAMPAIGNS) {
      const html = renderToStaticMarkup(createElement(SampleCampaignCard, { dataset }))
      const win = new Window()
      win.document.body.innerHTML = html
      const article = win.document.querySelector("article")!
      const titleLink = article.querySelector("h2 a, h3 a")!

      expect(titleLink.textContent).toContain("(Dự án mẫu)")
      expect(titleLink.className).toContain("group-hover:text-primary")
      expect(titleLink.className).not.toContain("group-hover:underline")
      expect(titleLink.className).toContain("focus-visible:after:outline-solid")
      expect(titleLink.className).toContain("focus-visible:after:outline-2")
      expect(article.className).toContain("hover:shadow-[var(--shadow-card-hover,0_8px_24px_-6px_rgb(15_23_42/0.08))]")
      expect(article.className).toContain("hover:border-[var(--border-strong,var(--text-muted))]")
      expect(article.className).toContain("motion-safe:hover:-translate-y-0.5")
      expect(html).toContain("motion-safe:[&amp;_img]:group-hover:scale-[1.02]")
    }
  })

  it("preserves subgrid & stretched Link with track @container/card and sample-cover-* names (DOS/Give#759)", () => {
    const seenNames = new Set<string>()
    for (const dataset of SAMPLE_CAMPAIGNS) {
      const html = renderToStaticMarkup(createElement(SampleCampaignCard, { dataset }))
      const win = new Window()
      win.document.body.innerHTML = html
      const article = win.document.querySelector("article")!

      expect(article.className.split(/\s+/)).toContain("grid-rows-subgrid")
      expect(article.className.split(/\s+/)).not.toContain("@container/card")
      expect(article.children).toHaveLength(5)

      const headerTrack = article.children[1]
      const headingEl = headerTrack.querySelector("h3")!
      const stretchedLink = headingEl.querySelector("a")!
      for (const ancestor of [headerTrack, headingEl, stretchedLink]) {
        const tokens = ancestor.className.split(/\s+/)
        expect(tokens).not.toContain("@container/card")
        expect(tokens).not.toContain("relative")
      }
      expect(stretchedLink.className.split(/\s+/)).toEqual(
        expect.arrayContaining(["block", "after:absolute", "after:inset-0", "after:z-[1]"])
      )
      for (const trackIndex of [2, 3, 4]) {
        expect(article.children[trackIndex].className.split(/\s+/)).toContain("@container/card")
      }
      for (const el of [article, ...article.querySelectorAll("*")]) {
        const tokens = el.className.split(/\s+/)
        if (tokens.includes("@container/card")) {
          expect(tokens.some((t) => t.includes("/card:"))).toBe(false)
        }
      }
      expect(html).not.toMatch(/\b(?:p|px|py|pt|pr|pb|pl|gap)-\d+\.5\b/)

      const transitionName = article.getAttribute("data-cover-transition")
      expect(transitionName).toBe(sampleCoverTransitionName(dataset.overview.slug))
      expect(transitionName).toMatch(/^sample-cover-[a-z0-9-]+$/)
      expect(seenNames.has(transitionName!)).toBe(false)
      seenNames.add(transitionName!)
    }

    const optedOutHtml = renderToStaticMarkup(
      createElement(SampleCampaignCard, { dataset: SAMPLE_CAMPAIGNS[0]!, viewTransition: false })
    )
    const win = new Window()
    win.document.body.innerHTML = optedOutHtml
    expect(win.document.querySelector("article")?.getAttribute("data-cover-transition")).toBeNull()
  })
})

describe("SampleCampaignCard unclipped '(Dự án mẫu)' title marker (DOS/Give#1401)", () => {
  it("splits trailing '(Dự án mẫu)' cleanly and preserves edge cases", () => {
    expect(splitSampleTitle("Ánh sáng học đường: Phẫu thuật mắt cho trẻ em vùng sâu (Dự án mẫu)")).toEqual({
      title: "Ánh sáng học đường: Phẫu thuật mắt cho trẻ em vùng sâu",
      sampleMarker: "(Dự án mẫu)",
    })
    expect(splitSampleTitle("  Nước sạch Bản Mây   (Dự án mẫu)  ")).toEqual({
      title: "Nước sạch Bản Mây",
      sampleMarker: "(Dự án mẫu)",
    })
    expect(splitSampleTitle("Chiến dịch không có nhãn mẫu")).toEqual({
      title: "Chiến dịch không có nhãn mẫu",
      sampleMarker: null,
    })
    expect(splitSampleTitle("(Dự án mẫu)")).toEqual({
      title: "(Dự án mẫu)",
      sampleMarker: null,
    })
  })

  it("renders '(Dự án mẫu)' outside the line-clamp-2 element inside the same heading link across all sample cards", () => {
    for (const dataset of SAMPLE_CAMPAIGN_CARDS) {
      const html = renderToStaticMarkup(createElement(SampleCampaignCard, { dataset }))
      const win = new Window()
      win.document.body.innerHTML = html
      const article = win.document.querySelector("article")!
      const titleLink = article.querySelector("h2 a, h3 a")!
      const clampedTitle = titleLink.querySelector("[data-sample-title-text]")!
      const marker = titleLink.querySelector("[data-sample-title-marker]")!

      expect(article.children).toHaveLength(5)
      expect(clampedTitle).not.toBeNull()
      expect(marker).not.toBeNull()

      // Clamped element holds only the project name, never the trailing marker
      expect(clampedTitle.className.split(/\s+/)).toContain("line-clamp-2")
      expect(clampedTitle.textContent).not.toContain("(Dự án mẫu)")

      // Marker renders outside line-clamp-2 (neither it nor any ancestor has line-clamp-*)
      expect(marker.textContent).toBe("(Dự án mẫu)")
      expect(marker.closest('[class*="line-clamp-"]')).toBeNull()
      expect(clampedTitle.contains(marker)).toBe(false)

      // Full accessible link text remains exact with whitespace separation
      expect(titleLink.textContent.replace(/\s+/g, " ").trim()).toBe(dataset.overview.shortTitle)
    }

    // Custom title without trailing marker omits the marker element
    const base = getDemoCampaignBySlug("nuoc-sach-ban-may")
    const noMarkerHtml = renderToStaticMarkup(
      createElement(SampleCampaignCard, {
        dataset: { ...base, overview: { ...base.overview, shortTitle: "Chiến dịch thử nghiệm" } },
      })
    )
    const win = new Window()
    win.document.body.innerHTML = noMarkerHtml
    expect(win.document.querySelector("[data-sample-title-marker]")).toBeNull()
    expect(win.document.querySelector("[data-sample-title-text]")?.textContent).toBe("Chiến dịch thử nghiệm")
  })
})
