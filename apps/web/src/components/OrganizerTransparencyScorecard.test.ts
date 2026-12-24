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
    isTruncated: false,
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

    // Plain-Vietnamese InfoTip explains "Tỷ lệ chi đã giải trình" (DOS/Give#1202).
    const infoTrigger = doc.querySelector(
      'button[data-slot="infotip-trigger"][popovertarget="scorecard-disbursements-explained-info"]'
    )
    expect(infoTrigger).not.toBeNull()
    expect(infoTrigger?.getAttribute("aria-label")).toBe("Giải thích Tỷ lệ chi đã giải trình")
    const infoPopover = doc.querySelector('#scorecard-disbursements-explained-info[role="tooltip"]')
    expect(infoPopover).not.toBeNull()
    expect(infoPopover?.textContent).toContain("Tỷ lệ chi đã giải trình")
    expect(infoPopover?.textContent).toContain("chứng từ, hoá đơn hoặc ghi chú công khai trên sao kê")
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

  it("highlights unexplained disbursements in warning tone and renders 0% when disbursements exist with none explained", () => {
    const partialHtml = renderToStaticMarkup(
      createElement(OrganizerTransparencyScorecard, {
        scorecard: scorecardFixture({
          totalDisbursedVnd: 100_000_000,
          totalExplainedOutVnd: 75_000_000,
          totalUnexplainedOutCount: 3,
          disbursementsExplainedPercent: 75,
        }),
      })
    )
    const partialDoc = new Window().document
    partialDoc.body.innerHTML = partialHtml

    const explained = partialDoc.querySelector('[data-scorecard-metric="disbursements-explained"]')
    expect(explained?.textContent).toBe("75%")
    expect(explained?.className).toContain("text-warning")
    expect(partialHtml).toContain("Còn 3 khoản chưa giải trình")

    const zeroExplainedHtml = renderToStaticMarkup(
      createElement(OrganizerTransparencyScorecard, {
        scorecard: scorecardFixture({
          totalDisbursedVnd: 20_000_000,
          totalExplainedOutVnd: 0,
          totalUnexplainedOutCount: 2,
          disbursementsExplainedPercent: 0,
        }),
      })
    )
    const zeroDoc = new Window().document
    zeroDoc.body.innerHTML = zeroExplainedHtml
    expect(zeroDoc.querySelector('[data-scorecard-metric="disbursements-explained"]')?.textContent).toBe("0%")
    expect(zeroExplainedHtml).toContain("Còn 2 khoản chưa giải trình")
  })

  it("renders explained/disbursed ratio when percent < 100 with zero unexplained count, and fallback copy when no live or completed campaigns", () => {
    const html = renderToStaticMarkup(
      createElement(OrganizerTransparencyScorecard, {
        scorecard: scorecardFixture({
          publicCampaignCount: 2,
          liveCampaignCount: 0,
          completedCampaignCount: 0,
          totalDisbursedVnd: 50_000_000,
          totalExplainedOutVnd: 40_000_000,
          totalUnexplainedOutCount: 0,
          disbursementsExplainedPercent: 80,
        }),
      })
    ).replace(/\u00a0/g, " ")

    expect(html).toContain("Đã giải trình 40.000.000 ₫ / 50.000.000 ₫")
    expect(html).toContain("Chưa có chiến dịch hoàn thành")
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

  it("shows accurate VND campaign count and scope notes when non-VND campaigns are excluded or query cap is hit", () => {
    const mixedHtml = renderToStaticMarkup(
      createElement(OrganizerTransparencyScorecard, {
        scorecard: scorecardFixture({
          publicCampaignCount: 3,
          excludedNonVndCampaignCount: 1,
          isTruncated: true,
        }),
      })
    )
    expect(mixedHtml).toContain("từ 2 chiến dịch VND")
    expect(mixedHtml).toContain("Đang tổng hợp từ 100 chiến dịch công khai gần nhất.")
    expect(mixedHtml).toContain("Chỉ tổng hợp số liệu tài chính bằng VND (1 chiến dịch dùng đơn vị tiền khác")

    const onlyNonVndHtml = renderToStaticMarkup(
      createElement(OrganizerTransparencyScorecard, {
        scorecard: scorecardFixture({
          publicCampaignCount: 2,
          excludedNonVndCampaignCount: 2,
          totalVerifiedRaisedVnd: 0,
          totalDisbursedVnd: 0,
          totalExplainedOutVnd: 0,
          disbursementsExplainedPercent: null,
        }),
      })
    )
    expect(onlyNonVndHtml).toContain("Chưa có chiến dịch VND")
    expect(onlyNonVndHtml).not.toContain("Chưa có khoản chi")
  })
})
