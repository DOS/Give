import { Window } from "happy-dom"
import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it } from "vitest"

import { SAMPLE_CAMPAIGN_CARDS } from "@/lib/demo-campaign-cards"

import {
  SAMPLE_CARD_COVER_SIZES,
  SAMPLE_FEATURED_RECEIPT_COVER_SIZES,
  SAMPLE_HERO_COVER_SIZES,
  SAMPLE_PROJECT_COVERS,
  SampleProjectCover,
} from "./SampleProjectCover"

describe("SampleProjectCover responsive sizes & asset paths (DOS/Give#671 & #786)", () => {
  it("preserves exact /images/demo/<slug>.jpg paths and non-empty Vietnamese alt copy for all 6 sample projects", () => {
    for (const card of SAMPLE_CAMPAIGN_CARDS) {
      const { slug } = card.overview
      const asset = SAMPLE_PROJECT_COVERS[slug]
      expect(asset.src).toBe(`/images/demo/${slug}.jpg`)
      expect(asset.alt.trim().length).toBeGreaterThan(10)
    }
  })

  it("applies tight gutter-aware card vs hero sizes and supports explicit sizes override", () => {
    const cardDoc = new Window().document
    cardDoc.body.innerHTML = renderToStaticMarkup(createElement(SampleProjectCover, { slug: "nuoc-sach-ban-may" }))
    const cardImg = cardDoc.querySelector("img")!
    expect(cardImg.getAttribute("sizes")).toBe(SAMPLE_CARD_COVER_SIZES)
    expect(cardImg.getAttribute("loading")).toBe("lazy")
    expect(cardImg.getAttribute("fetchpriority")).toBeNull()

    const heroDoc = new Window().document
    heroDoc.body.innerHTML = renderToStaticMarkup(
      createElement(SampleProjectCover, {
        slug: "nuoc-sach-ban-may",
        variant: "hero",
        priority: true,
      })
    )
    const heroImg = heroDoc.querySelector("img")!
    expect(heroImg.getAttribute("sizes")).toBe(SAMPLE_HERO_COVER_SIZES)
    expect(heroImg.getAttribute("fetchpriority")).toBe("high")
    expect(heroImg.getAttribute("loading")).not.toBe("lazy")

    const customDoc = new Window().document
    customDoc.body.innerHTML = renderToStaticMarkup(
      createElement(SampleProjectCover, {
        slug: "bua-com-vung-cao",
        sizes: SAMPLE_FEATURED_RECEIPT_COVER_SIZES,
      })
    )
    expect(customDoc.querySelector("img")?.getAttribute("sizes")).toBe(SAMPLE_FEATURED_RECEIPT_COVER_SIZES)
  })
})
