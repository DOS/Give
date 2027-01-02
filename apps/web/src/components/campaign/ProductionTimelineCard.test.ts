import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it } from "vitest"

import type { CampaignStatus } from "@/lib/campaigns"

import { deriveProductionStages, ProductionTimelineCard } from "./ProductionTimelineCard"

describe("ProductionTimelineCard (DOS/Give#1809)", () => {
  it("never fabricates completed/active stages on real campaigns and extracts earliest delivery month", () => {
    for (const status of [
      "draft",
      "in_review",
      "changes_requested",
      "approved",
      "live",
      "succeeded",
      "settling",
      "closed",
    ] as CampaignStatus[]) {
      const stages = deriveProductionStages({
        tiers: [{ estimated_delivery: "2027-04-01" }, { estimated_delivery: "2027-02-01" }],
        campaignStatus: status,
      })

      expect(
        stages.map((s) => s.title),
        status
      ).toEqual(["Nguyên mẫu", "Sản xuất thử", "Sản xuất hàng loạt", "Đóng gói & Giao hàng"])
      expect(
        stages.every((s) => s.status === "upcoming"),
        `${status}: all derived stages stay upcoming`
      ).toBe(true)
      expect(stages[3].dateLabel, status).toBe("Dự kiến tháng 2/2027")
    }
  })

  it("hides the timeline for failed, suspended, and cancelled campaigns", () => {
    for (const status of ["failed", "suspended", "cancelled"] as CampaignStatus[]) {
      expect(deriveProductionStages({ campaignStatus: status }), status).toEqual([])
      expect(
        ProductionTimelineCard({ campaignStatus: status, tiers: [{ estimated_delivery: "2027-01-01" }] }),
        status
      ).toBeNull()
    }
  })

  it("uses h4 stage headings when headingLevel is 3 and preserves semantic tokens, zero rounded-full, zero em-dashes", () => {
    const html = renderToStaticMarkup(
      createElement(ProductionTimelineCard, {
        headingLevel: 3,
        stages: [
          {
            id: "prototype",
            step: 1,
            title: "Nguyên mẫu",
            subtitle: "Thiết kế & bản mẫu",
            status: "completed",
            dateLabel: "Hoàn tất 10/2026",
            detail: "Bản mẫu đã xong.",
          },
          {
            id: "mass-production",
            step: 2,
            title: "Sản xuất hàng loạt",
            subtitle: "Triển khai theo mốc",
            status: "active",
            dateLabel: "Đang thực hiện",
            detail: null,
          },
        ],
      })
    )

    expect(html).toContain('<h3 id="production-timeline-heading"')
    expect(html).toContain("<h4 ")
    expect(html).toContain('aria-current="step"')
    expect(html).not.toContain("rounded-full")
    expect(html).not.toContain("\u2014")
    expect(html).not.toMatch(/\b(?:bg|text|border)-(?:white|black|gray|slate|zinc|neutral|stone|emerald|green|orange)-/)
  })
})
