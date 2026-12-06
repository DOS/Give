import { Window } from "happy-dom"
import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it } from "vitest"

import type { OrganizerScorecard } from "@/lib/organizer-scorecard"

import { OrganizerTransparencyScorecard } from "./OrganizerTransparencyScorecard"

function scorecardFixture(overrides: Partial<OrganizerScorecard> = {}): OrganizerScorecard {
  return {
    publicCampaignCount: 3,
    liveCampaignCount: 1,
    completedCampaignCount: 2,
    totalVerifiedRaisedVnd: 185_000_000,
    totalDisbursedVnd: 120_000_000,
    totalExplainedOutVnd: 120_000_000,
    totalUnexplainedOutCount: 0,
    disbursementsExplainedPercent: 100,
    publishedImpactReportCount: 2,
    excludedNonVndCampaignCount: 0,
    ...overrides,
  }
}

describe("OrganizerTransparencyScorecard (DOS/Give#359)", () => {
  it("renders all four verified transparency metrics in an accessible definition list with semantic tokens", () => {
    const html = renderToStaticMarkup(
      createElement(OrganizerTransparencyScorecard, { scorecard: scorecardFixture() })
    ).replace(/\u00a0/g, " ")
    const doc = new Window().document
    doc.body.innerHTML = html

    const section = doc.querySelector("section[data-organizer-scorecard]")
    expect(section).not.toBeNull()
    expect(section?.getAttribute("aria-labelledby")).toBe("organizer-scorecard-heading")
    expect(doc.querySelector("#organizer-scorecard-heading")?.textContent).toBe("Hồ sơ minh bạch")

    expect(doc.querySelector('[data-scorecard-metric="verified-raised"]')?.textContent).toBe("185.000.000 ₫")
    expect(doc.querySelector('[data-scorecard-metric="completed-campaigns"]')?.textContent).toBe("2")
    expect(doc.querySelector('[data-scorecard-metric="disbursements-explained"]')?.textContent).toBe("100%")
    expect(doc.querySelector('[data-scorecard-metric="impact-reports"]')?.textContent).toBe("2")

    expect(html).toContain("từ 3 chiến dịch công khai")
    expect(html).toContain("đạt mục tiêu hoặc đã kết thúc")
    expect(html).toContain("Đã giải trình 120.000.000 ₫")
    expect(html).toContain("báo cáo đã công bố")

    // Valid semantic <dl> structure: no <p> inside <dl>.
    expect(doc.querySelector("dl p")).toBeNull()
    expect(doc.querySelectorAll("dl dt")).toHaveLength(4)
  })

  it("renders clean dash fallback when there are zero disbursements — never misleading 0% or NaN", () => {
    const html = renderToStaticMarkup(
      createElement(OrganizerTransparencyScorecard, {
        scorecard: scorecardFixture({
          publicCampaignCount: 1,
          liveCampaignCount: 1,
          completedCampaignCount: 0,
          totalVerifiedRaisedVnd: 40_000_000,
          totalDisbursedVnd: 0,
          totalExplainedOutVnd: 0,
          totalUnexplainedOutCount: 0,
          disbursementsExplainedPercent: null,
          publishedImpactReportCount: 0,
        }),
      })
    ).replace(/\u00a0/g, " ")
    const doc = new Window().document
    doc.body.innerHTML = html

    expect(doc.querySelector('[data-scorecard-metric="disbursements-explained"]')?.textContent).toBe("—")
    expect(html).toContain("Chưa có khoản chi")
    expect(html).toContain("1 chiến dịch đang gây quỹ")
    expect(html).toContain("Chưa công bố báo cáo")
    expect(html).not.toContain("0%")
    expect(html).not.toContain("NaN")
  })

  it("highlights unexplained disbursements in warning tone when explained % is below 100%", () => {
    const html = renderToStaticMarkup(
      createElement(OrganizerTransparencyScorecard, {
        scorecard: scorecardFixture({
          totalDisbursedVnd: 100_000_000,
          totalExplainedOutVnd: 75_000_000,
          totalUnexplainedOutCount: 3,
          disbursementsExplainedPercent: 75,
        }),
      })
    )
    const doc = new Window().document
    doc.body.innerHTML = html

    const explained = doc.querySelector('[data-scorecard-metric="disbursements-explained"]')
    expect(explained?.textContent).toBe("75%")
    expect(explained?.className).toContain("text-warning")
    expect(html).toContain("Còn 3 khoản chưa giải trình")
  })

  it("renders graceful zero state when organizer has no public campaigns yet", () => {
    const html = renderToStaticMarkup(
      createElement(OrganizerTransparencyScorecard, {
        scorecard: scorecardFixture({
          publicCampaignCount: 0,
          liveCampaignCount: 0,
          completedCampaignCount: 0,
          totalVerifiedRaisedVnd: 0,
          totalDisbursedVnd: 0,
          totalExplainedOutVnd: 0,
          totalUnexplainedOutCount: 0,
          disbursementsExplainedPercent: null,
          publishedImpactReportCount: 0,
        }),
      })
    ).replace(/\u00a0/g, " ")
    const doc = new Window().document
    doc.body.innerHTML = html

    expect(html).toContain("Chưa có chiến dịch nào mở gây quỹ")
    expect(doc.querySelector('[data-scorecard-metric="verified-raised"]')?.textContent).toBe("0 ₫")
    expect(doc.querySelector('[data-scorecard-metric="completed-campaigns"]')?.textContent).toBe("0")
    expect(doc.querySelector('[data-scorecard-metric="disbursements-explained"]')?.textContent).toBe("—")
    expect(doc.querySelector('[data-scorecard-metric="impact-reports"]')?.textContent).toBe("0")
    expect(html).not.toContain("0%")
    expect(html).not.toContain("NaN")
  })

  it("shows a VND scope note when non-VND public campaigns were excluded from VND totals", () => {
    const html = renderToStaticMarkup(
      createElement(OrganizerTransparencyScorecard, {
        scorecard: scorecardFixture({ excludedNonVndCampaignCount: 1 }),
      })
    )
    expect(html).toContain("Chỉ tổng hợp số liệu tài chính bằng VND (1 chiến dịch dùng đơn vị tiền khác")
  })
})
