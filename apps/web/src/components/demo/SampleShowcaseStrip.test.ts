// @vitest-environment happy-dom
import { act, createElement } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it } from "vitest"

import { SAMPLE_CAMPAIGN_SLUGS } from "@/lib/demo-campaign"
import { installRadixDomPolyfills } from "@/test-utils/radix-dom"

import { SampleShowcaseStrip } from "./SampleShowcaseStrip"

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined
}

let container: HTMLDivElement
let root: Root
let restorePolyfills: () => void

beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  restorePolyfills = installRadixDomPolyfills()
  container = document.createElement("div")
  document.body.append(container)
  root = createRoot(container)
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
  restorePolyfills()
})

function renderStrip() {
  act(() => {
    root.render(createElement(SampleShowcaseStrip))
  })
}

function selectTab(value: "all" | "give" | "back") {
  const tab = container.querySelector<HTMLButtonElement>(`[data-sample-filter-tab="${value}"]`)!
  act(() => {
    tab.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, button: 0 }))
    tab.click()
  })
}

describe("SampleShowcaseStrip interactive filter tabs (DOS/Give#536 & #671)", () => {
  it("renders all 6 sample projects cleanly with real local photography covers, (Dự án mẫu) titles, zero warning banners/badges, and /trai-nghiem/<slug> links", () => {
    renderStrip()

    expect(container.querySelector("#du-an-mau-heading")?.textContent?.trim()).toBe("Khám phá các chiến dịch trên Give")
    expect(container.querySelector("[data-sample-showcase-notice]")).toBeNull()
    const spotlightLink = container.querySelector(
      '[data-sample-crowdfunding-spotlight] a[href="/trai-nghiem/ky-su-dai-viet"]'
    )
    expect(spotlightLink).not.toBeNull()
    expect(spotlightLink?.className).toContain("min-h-11")
    expect(container.textContent).not.toContain("Mẫu minh họa")
    expect(container.textContent).not.toContain("Dữ liệu mẫu minh họa")

    const tabs = [...container.querySelectorAll<HTMLButtonElement>('[role="tab"]')]
    expect(tabs.map((t) => t.textContent?.trim())).toEqual(["Tất cả (6)", "Từ thiện (4)", "Dự án sáng tạo (2)"])
    expect(tabs[0].getAttribute("aria-selected")).toBe("true")

    const cards = [...container.querySelectorAll("[data-sample-card]")]
    expect(cards).toHaveLength(6)
    expect(cards.map((c) => c.getAttribute("data-sample-card"))).toEqual([...SAMPLE_CAMPAIGN_SLUGS])

    for (const card of cards) {
      const slug = card.getAttribute("data-sample-card")!
      const titleLink = card.querySelector(`a[href="/trai-nghiem/${slug}"]`)
      expect(titleLink).not.toBeNull()
      expect(titleLink?.textContent?.trim().endsWith("(Dự án mẫu)")).toBe(true)

      const coverEl = card.querySelector(`[data-sample-cover="${slug}"]`)
      expect(coverEl).not.toBeNull()
      expect(coverEl?.querySelector("svg")).toBeNull()
      const img = coverEl?.querySelector("img")
      expect(img).not.toBeNull()
      expect(decodeURIComponent(img?.getAttribute("src") ?? "")).toContain(`/images/demo/${slug}.jpg`)
      expect(img?.getAttribute("loading")).toBe("lazy")
      expect(img?.getAttribute("fetchpriority")).toBeNull()

      // DOS/Give#601: direct subgrid child of parent grid with 5 tracks (Cover, Header, ProgressBar, Figures, Meta)
      const parentClasses = card.parentElement?.className.split(/\s+/) ?? []
      expect(parentClasses).toContain("grid")
      const cardClasses = card.className.split(/\s+/)
      expect(cardClasses).toContain("grid")
      expect(cardClasses).toContain("row-span-5")
      expect(cardClasses).toContain("grid-rows-subgrid")
      expect(cardClasses).toContain("gap-y-0")
      expect(card.children).toHaveLength(5)
      expect(card.children[1].className.split(/\s+/)).not.toContain("relative")
      expect(card.children[2].querySelector('[role="progressbar"]')).not.toBeNull()
    }

    // Semantic tokens only: zero raw Tailwind palette classes or rounded-full pills
    const html = container.innerHTML
    expect(html).not.toMatch(/\b(?:bg|text|border)-(?:white|black|gray|slate|zinc|neutral|stone|emerald|green|orange)-/)
    expect(html).not.toContain("rounded-full")
  })

  it("filters between 4 give charity campaigns and 2 back creative projects interactively", () => {
    renderStrip()

    selectTab("give")
    const giveCards = [...container.querySelectorAll("[data-sample-card]")]
    expect(giveCards).toHaveLength(4)
    expect(giveCards.map((c) => c.getAttribute("data-sample-card"))).toEqual([
      "nuoc-sach-ban-may",
      "bua-com-vung-cao",
      "nhip-cau-dan-sinh",
      "anh-sang-hoc-duong",
    ])

    selectTab("back")
    const backCards = [...container.querySelectorAll("[data-sample-card]")]
    expect(backCards).toHaveLength(2)
    expect(backCards.map((c) => c.getAttribute("data-sample-card"))).toEqual(["ky-su-dai-viet", "lang-gom-cham"])

    selectTab("all")
    expect(container.querySelectorAll("[data-sample-card]")).toHaveLength(6)
  })
})
