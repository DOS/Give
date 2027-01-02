// @vitest-environment happy-dom
import { readFileSync } from "node:fs"
import { resolve } from "node:path"
import { act, createElement } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it } from "vitest"

import { detectTextPiiKinds } from "@/lib/pii-guard"
import { installRadixDomPolyfills } from "@/test-utils/radix-dom"

import {
  buildConversionFunnelModel,
  CampaignConversionFunnelCard,
  computeConversionRate,
  formatFunnelRateLabel,
  FUNNEL_EMPTY_LABEL,
  FUNNEL_PAYMENT_NOT_OPEN_LABEL,
} from "./CampaignConversionFunnelCard"

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined
}

const CAMPAIGN_ID = "22222222-2222-4222-8222-222222222222"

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

describe("computeConversionRate", () => {
  it("returns null for zero denominators, missing values, negative numbers, and non-finite inputs", () => {
    expect(computeConversionRate(5, 0)).toBeNull()
    expect(computeConversionRate(0, 0)).toBeNull()
    expect(computeConversionRate(null, 10)).toBeNull()
    expect(computeConversionRate(10, null)).toBeNull()
    expect(computeConversionRate(undefined, 10)).toBeNull()
    expect(computeConversionRate(-1, 10)).toBeNull()
    expect(computeConversionRate(10, -5)).toBeNull()
    expect(computeConversionRate(Number.NaN, 10)).toBeNull()
    expect(computeConversionRate(10, Number.POSITIVE_INFINITY)).toBeNull()
    expect(formatFunnelRateLabel(null)).toBe(FUNNEL_EMPTY_LABEL)
  })

  it("computes clean rounded Vietnamese percentages including zero, tiny, near-100, and exceeded ratios", () => {
    expect(computeConversionRate(0, 20)).toEqual({
      percent: 0,
      barPercent: 0,
      label: "0%",
      exceeded: false,
    })
    expect(computeConversionRate(1, 2000)).toEqual({
      percent: 0.1,
      barPercent: 1,
      label: "< 0,1%",
      exceeded: false,
    })
    expect(computeConversionRate(1, 3)).toEqual({
      percent: 33.3,
      barPercent: 33.3,
      label: "33,3%",
      exceeded: false,
    })
    expect(computeConversionRate(25, 100)).toEqual({
      percent: 25,
      barPercent: 25,
      label: "25%",
      exceeded: false,
    })
    expect(computeConversionRate(1999, 2000)).toEqual({
      percent: 99.9,
      barPercent: 99.9,
      label: "99,9%",
      exceeded: false,
    })
    expect(computeConversionRate(12, 10)).toEqual({
      percent: 100,
      barPercent: 100,
      label: "> 100%",
      exceeded: true,
    })
  })
})

describe("buildConversionFunnelModel", () => {
  it("adapts labels for back vs give campaigns and scales relative bar widths safely", () => {
    const back = buildConversionFunnelModel({
      campaignType: "back",
      audienceCount: 40,
      intentCount: 10,
      verifiedCount: 4,
    })
    expect(back.hasAnyData).toBe(true)
    expect(back.steps.map((s) => s.label)).toEqual(["Người theo dõi", "Lượt cam kết", "Đã thanh toán (chưa hoàn)"])
    expect(back.intentToVerifiedLabel).toBe("Cam kết → Đã thanh toán")
    expect(back.steps.map((s) => s.barPercent)).toEqual([100, 25, 10])
    expect(back.audienceToIntent?.label).toBe("25%")
    expect(back.intentToVerified?.label).toBe("40%")

    const give = buildConversionFunnelModel({
      campaignType: "give",
      audienceCount: 10,
      intentCount: 40,
      verifiedCount: 20,
    })
    expect(give.steps.map((s) => s.label)).toEqual(["Người theo dõi", "Ý định ủng hộ", "Đã xác minh chuyển khoản"])
    expect(give.steps.map((s) => s.barPercent)).toEqual([25, 100, 50])
    expect(give.audienceToIntent?.label).toBe("> 100%")
    expect(give.intentToVerified?.label).toBe("50%")
  })

  it("handles partial unavailable counts honestly without fabricating zeros", () => {
    const model = buildConversionFunnelModel({
      campaignType: "give",
      audienceCount: null,
      intentCount: 12,
      verifiedCount: 3,
    })
    expect(model.hasAnyData).toBe(true)
    expect(model.steps[0].formattedCount).toBe(FUNNEL_EMPTY_LABEL)
    expect(model.audienceToIntent).toBeNull()
    expect(model.intentToVerified?.label).toBe("25%")
  })
})

describe("CampaignConversionFunnelCard", () => {
  it("renders a populated back campaign funnel with progress bars, zero PII, and footer links", () => {
    act(() => {
      root.render(
        createElement(CampaignConversionFunnelCard, {
          campaignId: CAMPAIGN_ID,
          campaignType: "back",
          campaignStatus: "succeeded",
          audienceCount: 120,
          intentCount: 30,
          verifiedCount: 18,
          showSupportersLink: true,
          showAnalyticsLink: true,
        })
      )
    })

    const card = container.querySelector<HTMLElement>("article[data-conversion-funnel]")!
    expect(card).not.toBeNull()
    expect(card.getAttribute("data-campaign-type")).toBe("back")
    expect(card.querySelector('[data-funnel-count="audience"]')?.textContent).toContain("120")
    expect(card.querySelector('[data-funnel-count="intent"]')?.textContent).toContain("30")
    expect(card.querySelector('[data-funnel-count="verified"]')?.textContent).toContain("18")
    expect(card.querySelector('[data-funnel-rate="audience_to_intent"]')?.textContent).toBe("25%")
    expect(card.querySelector('[data-funnel-rate="intent_to_verified"]')?.textContent).toBe("60%")
    const progressBars = card.querySelectorAll('[data-slot="progress"]')
    expect(progressBars).toHaveLength(3)
    expect(progressBars[0]?.getAttribute("aria-valuenow")).toBe("100")
    expect(progressBars[1]?.getAttribute("aria-valuenow")).toBe("25")
    expect(progressBars[2]?.getAttribute("aria-valuenow")).toBe("15")
    expect(card.querySelector("[data-funnel-empty]")).toBeNull()
    expect(card.textContent).not.toContain("NaN")
    expect(card.textContent).not.toContain("Infinity")
    expect(card.textContent).not.toContain("\u2014")
    expect(detectTextPiiKinds(card.textContent ?? "")).toEqual([])
    expect(card.querySelector(`a[href="/quan-ly/chien-dich/${CAMPAIGN_ID}/nguoi-ung-ho"]`)).not.toBeNull()
    expect(card.querySelector(`a[href="/quan-ly/chien-dich/${CAMPAIGN_ID}?tab=analytics"]`)).not.toBeNull()
  })

  it("renders honest Chưa có dữ liệu empty state when all counts are zero or null", () => {
    act(() => {
      root.render(
        createElement(CampaignConversionFunnelCard, {
          campaignId: CAMPAIGN_ID,
          campaignType: "give",
          campaignStatus: "approved",
          audienceCount: 0,
          intentCount: null,
          verifiedCount: null,
        })
      )
    })

    const card = container.querySelector<HTMLElement>("article[data-conversion-funnel]")!
    expect(card.querySelector("[data-funnel-prelaunch-badge]")?.textContent).toContain("Sắp ra mắt")
    expect(card.querySelector('[data-funnel-count="audience"]')?.textContent).toContain("0")
    expect(card.querySelector('[data-funnel-count="intent"]')?.textContent).toBe(FUNNEL_EMPTY_LABEL)
    expect(card.querySelector('[data-funnel-count="verified"]')?.textContent).toBe(FUNNEL_EMPTY_LABEL)
    expect(card.querySelector('[data-funnel-rate="audience_to_intent"]')?.textContent).toBe(FUNNEL_EMPTY_LABEL)
    expect(card.querySelector('[data-funnel-rate="intent_to_verified"]')?.textContent).toBe(FUNNEL_EMPTY_LABEL)
    expect(card.querySelector("[data-funnel-empty]")?.textContent).toContain("Chưa có dữ liệu chuyển đổi")
    expect(card.textContent).not.toContain("NaN%")
    // Missing steps must pass null to Progress so screen readers do not announce misleading 0%.
    expect(
      card.querySelector('[data-funnel-step="audience"] [data-slot="progress"]')?.getAttribute("aria-valuenow")
    ).toBe("0")
    expect(
      card.querySelector('[data-funnel-step="intent"] [data-slot="progress"]')?.getAttribute("aria-valuenow")
    ).toBeNull()
    expect(
      card.querySelector('[data-funnel-step="verified"] [data-slot="progress"]')?.getAttribute("aria-valuenow")
    ).toBeNull()
  })

  it("renders real 0% conversion when denominator is positive and numerator is zero", () => {
    act(() => {
      root.render(
        createElement(CampaignConversionFunnelCard, {
          campaignId: CAMPAIGN_ID,
          campaignType: "give",
          campaignStatus: "live",
          audienceCount: 20,
          intentCount: 5,
          verifiedCount: 0,
        })
      )
    })

    const card = container.querySelector<HTMLElement>("article[data-conversion-funnel]")!
    expect(card.querySelector('[data-funnel-rate="audience_to_intent"]')?.textContent).toBe("25%")
    expect(card.querySelector('[data-funnel-rate="intent_to_verified"]')?.textContent).toBe("0%")
    expect(card.querySelector("[data-funnel-empty]")).toBeNull()
  })

  it.each(["live", "settling"] as const)(
    "shows Chưa đến bước thanh toán and omits aria-valuenow on %s back campaigns instead of misleading 0%% payment conversion",
    (campaignStatus) => {
      act(() => {
        root.render(
          createElement(CampaignConversionFunnelCard, {
            campaignId: CAMPAIGN_ID,
            campaignType: "back",
            campaignStatus,
            audienceCount: 40,
            intentCount: 10,
            verifiedCount: 0,
          })
        )
      })

      const card = container.querySelector<HTMLElement>("article[data-conversion-funnel]")!
      expect(card.querySelector('[data-funnel-count="audience"]')?.textContent).toContain("40")
      expect(card.querySelector('[data-funnel-count="intent"]')?.textContent).toContain("10")
      expect(card.querySelector('[data-funnel-count="verified"]')?.textContent).toBe(FUNNEL_PAYMENT_NOT_OPEN_LABEL)
      expect(card.querySelector('[data-funnel-rate="audience_to_intent"]')?.textContent).toBe("25%")
      expect(card.querySelector('[data-funnel-rate="intent_to_verified"]')?.textContent).toBe(
        FUNNEL_PAYMENT_NOT_OPEN_LABEL
      )
      expect(card.querySelector('[data-funnel-rate="intent_to_verified"]')?.textContent).not.toBe("0%")
      expect(
        card.querySelector('[data-funnel-step="audience"] [data-slot="progress"]')?.getAttribute("aria-valuenow")
      ).toBe("100")
      expect(
        card.querySelector('[data-funnel-step="intent"] [data-slot="progress"]')?.getAttribute("aria-valuenow")
      ).toBe("25")
      expect(
        card.querySelector('[data-funnel-step="verified"] [data-slot="progress"]')?.getAttribute("aria-valuenow")
      ).toBeNull()
    }
  )

  it("uses semantic tokens only, zero U+2014 em-dashes, and zero Safari <16.4 lookbehind regexes", () => {
    const source = readFileSync(resolve(__dirname, "CampaignConversionFunnelCard.tsx"), "utf8")
    const rawPaletteRe =
      /\b(?:bg|text|border(?:-[trblxyse])?|ring|outline|divide|fill|stroke|from|via|to)-(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-\d{2,3}\b/
    expect(rawPaletteRe.test(source)).toBe(false)
    expect(source).not.toContain("\u2014")
    expect(source).not.toMatch(/\(\?<[=!]/)
  })
})
