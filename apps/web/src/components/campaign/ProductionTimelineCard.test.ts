import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it } from "vitest"

import { deriveProductionStages, ProductionTimelineCard } from "./ProductionTimelineCard"

describe("ProductionTimelineCard (DOS/Give#1809)", () => {
  it("derives 4 Vietnam crowdfunding stages with milestone details and earliest delivery month", () => {
    const stages = deriveProductionStages({
      milestones: [
        {
          id: "m1",
          title: "Hoàn thiện bản vẽ 120 lá bài",
          description: null,
          target_amount: 40_000_000,
          sort_order: 1,
        },
        {
          id: "m2",
          title: "In thử mẫu duyệt màu tại xưởng",
          description: null,
          target_amount: 80_000_000,
          sort_order: 2,
        },
      ],
      tiers: [{ estimated_delivery: "2027-04-01" }, { estimated_delivery: "2027-02-01" }],
      campaignStatus: "succeeded",
    })

    expect(stages.map((s) => s.title)).toEqual([
      "Nguyên mẫu",
      "Sản xuất thử",
      "Sản xuất hàng loạt",
      "Đóng gói & Giao hàng",
    ])
    expect(stages.map((s) => s.status)).toEqual(["completed", "completed", "active", "upcoming"])
    expect(stages[0].detail).toBe("Hoàn thiện bản vẽ 120 lá bài")
    expect(stages[1].detail).toBe("In thử mẫu duyệt màu tại xưởng")
    expect(stages[3].dateLabel).toBe("Dự kiến tháng 2/2027")
  })

  it("renders accessible stepper markup with semantic tokens only, zero rounded-full, and zero em-dashes", () => {
    const html = renderToStaticMarkup(
      createElement(ProductionTimelineCard, {
        campaignStatus: "live",
        raisedAmount: 138_000_000,
        goalAmount: 120_000_000,
        tiers: [{ estimated_delivery: "2027-01-01" }],
      })
    )

    expect(html).toContain("Lộ trình sản xuất &amp; giao hàng")
    expect(html).toContain("Nguyên mẫu")
    expect(html).toContain("Sản xuất thử")
    expect(html).toContain("Sản xuất hàng loạt")
    expect(html).toContain("Đóng gói &amp; Giao hàng")
    expect(html).toContain('aria-current="step"')
    expect(html).not.toContain("rounded-full")
    expect(html).not.toContain("\u2014")
    expect(html).not.toMatch(/\b(?:bg|text|border)-(?:white|black|gray|slate|zinc|neutral|stone|emerald|green|orange)-/)
  })
})
