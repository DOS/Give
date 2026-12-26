// @vitest-environment happy-dom
import { Window } from "happy-dom"
import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it } from "vitest"

import type { CampaignAnalytics } from "@/lib/analytics"
import { AnalyticsTab } from "./AnalyticsTab"

const CAMPAIGN = "22222222-2222-4222-8222-222222222222"

function sampleAnalytics(overrides: Partial<CampaignAnalytics> = {}): CampaignAnalytics {
  return {
    campaign_id: CAMPAIGN,
    campaign_type: "give",
    days: 30,
    start_date: "2026-10-24",
    end_date: "2026-11-22",
    totals: {
      views: 250,
      share_clicks: 18,
      contributions_count: 10,
      contributions_amount: 5_500_000,
      conversion_rate: 0.04,
    },
    daily: [
      {
        date: "2026-11-20",
        views: 100,
        share_clicks: 7,
        contributions_count: 4,
        contributions_amount: 2_000_000,
      },
      {
        date: "2026-11-21",
        views: 0,
        share_clicks: 0,
        contributions_count: 0,
        contributions_amount: 0,
      },
      {
        date: "2026-11-22",
        views: 150,
        share_clicks: 11,
        contributions_count: 6,
        contributions_amount: 3_500_000,
      },
    ],
    referrers: [
      { bucket: "facebook.com", views: 150 },
      { bucket: "zalo", views: 60 },
      { bucket: "direct", views: 40 },
    ],
    ...overrides,
  }
}

function renderDoc(html: string) {
  const doc = new Window().document
  doc.body.innerHTML = html
  return doc
}

describe("AnalyticsTab (DOS/Give#252)", () => {
  it("renders KPI summary, period switcher, daily chart/table, and referrer breakdown for a give campaign", () => {
    const html = renderToStaticMarkup(
      createElement(AnalyticsTab, {
        campaignId: CAMPAIGN,
        campaignType: "give",
        campaignStatus: "live",
        days: 30,
        analytics: sampleAnalytics(),
        error: null,
      })
    )
    const doc = renderDoc(html)

    // Period switcher links with aria-current on active period
    const periodLinks = [...doc.querySelectorAll('nav[aria-label="Khoảng thời gian thống kê"] a')]
    expect(periodLinks.map((a) => a.textContent)).toEqual(["7 ngày", "30 ngày", "90 ngày"])
    expect(periodLinks[0].getAttribute("href")).toBe(`/quan-ly/chien-dich/${CAMPAIGN}?tab=analytics&days=7`)
    expect(periodLinks[1].getAttribute("aria-current")).toBe("page")
    expect(periodLinks[2].getAttribute("href")).toBe(`/quan-ly/chien-dich/${CAMPAIGN}?tab=analytics&days=90`)

    // KPI figures
    expect(doc.querySelector('[data-metric="views"]')?.textContent).toBe("250")
    expect(doc.querySelector('[data-metric="share_clicks"]')?.textContent).toBe("18")
    expect(doc.querySelector('[data-metric="conversion_rate"]')?.textContent).toBe("4%")
    expect(doc.querySelector('[data-metric="contributions_count"]')?.textContent).toBe("10")
    expect(doc.querySelector('[data-metric="contributions_amount"]')?.textContent).toContain("5.500.000")

    // Daily trend bar chart & active daily rows (zero day omitted from active table, newest first)
    const chart = doc.querySelector('[role="img"]')
    expect(chart?.getAttribute("aria-label")).toContain("150 lượt xem")
    expect(chart?.getAttribute("aria-label")).toContain("22/11/2026")
    const tableContainer = doc.querySelector('[data-slot="table-container"]')!
    expect(tableContainer).not.toBeNull()
    expect(tableContainer.getAttribute("role")).toBe("region")
    expect(tableContainer.getAttribute("tabindex")).toBe("0")
    expect(tableContainer.getAttribute("aria-label")).toBe("Bảng chi tiết hiệu quả chiến dịch theo ngày")
    expect(tableContainer.className).toContain("hidden")
    expect(tableContainer.className).toContain("sm:block")
    const numericHeaders = [...tableContainer.querySelectorAll("thead th.tabular-nums.text-right")]
    expect(numericHeaders).toHaveLength(4)

    const tableRows = [...doc.querySelectorAll("tbody tr")]
    expect(tableRows).toHaveLength(2)
    expect(tableRows[0].textContent).toContain("22/11/2026")
    expect(tableRows[1].textContent).toContain("20/11/2026")

    // Referrers
    const referrerSection = doc.querySelector('aside[aria-labelledby="analytics-referrers-heading"]')
    expect(referrerSection?.textContent).toContain("Facebook")
    expect(referrerSection?.textContent).toContain("150 (60%)")
    expect(referrerSection?.textContent).toContain("Zalo")
    expect(referrerSection?.textContent).toContain("Truy cập trực tiếp")
    expect(referrerSection?.textContent).toContain("không lưu địa chỉ IP")
  })

  it("uses pledge terminology for back campaigns", () => {
    const html = renderToStaticMarkup(
      createElement(AnalyticsTab, {
        campaignId: CAMPAIGN,
        campaignType: "back",
        campaignStatus: "live",
        days: 7,
        analytics: sampleAnalytics({ campaign_type: "back", days: 7 }),
        error: null,
      })
    )
    expect(html).toContain("Lượt cam kết")
    expect(html).toContain("Tiền đã cam kết")
    expect(html).not.toContain("Tiền đã nhận")
  })

  it("renders distinct empty states for non-public vs public campaigns with no activity", () => {
    const zeroAnalytics = sampleAnalytics({
      totals: {
        views: 0,
        share_clicks: 0,
        contributions_count: 0,
        contributions_amount: 0,
        conversion_rate: 0,
      },
      daily: [],
      referrers: [],
    })

    const draftHtml = renderToStaticMarkup(
      createElement(AnalyticsTab, {
        campaignId: CAMPAIGN,
        campaignType: "give",
        campaignStatus: "draft",
        days: 30,
        analytics: zeroAnalytics,
        error: null,
      })
    )
    expect(draftHtml).toContain("Chiến dịch chưa có số liệu thống kê")
    expect(draftHtml).toContain("chưa hiển thị công khai")

    const liveEmptyHtml = renderToStaticMarkup(
      createElement(AnalyticsTab, {
        campaignId: CAMPAIGN,
        campaignType: "give",
        campaignStatus: "live",
        days: 7,
        analytics: zeroAnalytics,
        error: null,
      })
    )
    expect(liveEmptyHtml).toContain("Chưa có dữ liệu trong 7 ngày qua")

    const suspendedHtml = renderToStaticMarkup(
      createElement(AnalyticsTab, {
        campaignId: CAMPAIGN,
        campaignType: "give",
        campaignStatus: "suspended",
        days: 30,
        analytics: zeroAnalytics,
        error: null,
      })
    )
    expect(suspendedHtml).toContain("Chưa có dữ liệu trong 30 ngày qua")
    expect(suspendedHtml).toContain("Chiến dịch đang tạm dừng")
    expect(suspendedHtml).not.toContain("khi chiến dịch mở gây quỹ")

    const cancelledHtml = renderToStaticMarkup(
      createElement(AnalyticsTab, {
        campaignId: CAMPAIGN,
        campaignType: "give",
        campaignStatus: "cancelled",
        days: 30,
        analytics: zeroAnalytics,
        error: null,
      })
    )
    expect(cancelledHtml).toContain("Chiến dịch đã hủy")
    expect(cancelledHtml).not.toContain("khi chiến dịch mở gây quỹ")
  })

  it("renders a danger Callout when analytics failed to load", () => {
    const html = renderToStaticMarkup(
      createElement(AnalyticsTab, {
        campaignId: CAMPAIGN,
        campaignType: "give",
        campaignStatus: "live",
        days: 30,
        analytics: null,
        error: "Có lỗi xảy ra. Hãy thử lại sau.",
      })
    )
    expect(html).toContain("Không tải được số liệu thống kê")
    expect(html).toContain("Có lỗi xảy ra. Hãy thử lại sau.")
  })

  it("renders CSV download button, Goal-Pacing card (on-track, needs-push, reached, suppressed), and Ambassador Impact panel (DOS/Give#409)", () => {
    const activeHtml = renderToStaticMarkup(
      createElement(AnalyticsTab, {
        campaignId: CAMPAIGN,
        campaignSlug: "xay-truong-vung-cao",
        campaignType: "give",
        campaignStatus: "live",
        days: 30,
        analytics: sampleAnalytics(),
        error: null,
        goalPacing: {
          kind: "active",
          pacingStatus: "needs_push",
          raisedVnd: 40_000_000,
          goalVnd: 100_000_000,
          remainingVnd: 60_000_000,
          progressPct: 40,
          daysRemaining: 30,
          windowDays: 30,
          averageContributionVnd: 550_000,
          dailyRunRateVnd: 1_000_000,
          requiredDailyVnd: 2_000_000,
          dailyGapVnd: 1_000_000,
          projectedDaysToGoal: 60,
        },
        ambassadorImpact: {
          rows: [
            {
              refCode: "ab12cd34",
              displayName: "Nguyễn Minh Anh",
              matchedCount: 8,
              matchedTotalVnd: 10_000_000,
              sharePercent: 25,
            },
          ],
          totalMatchedCount: 8,
          totalMatchedVnd: 10_000_000,
          totalSharePercent: 25,
        },
      })
    )
    const doc = renderDoc(activeHtml)

    // CSV export button links to owner-only export endpoint with sanitized filename
    const exportLink = doc.querySelector(`a[href="/quan-ly/chien-dich/${CAMPAIGN}/phan-tich/export?days=30"]`)
    expect(exportLink?.textContent).toContain("Tải CSV")
    expect(exportLink?.getAttribute("download")).toBe("thong-ke-xay-truong-vung-cao-30ngay.csv")

    // Goal-pacing card
    const pacingSection = doc.querySelector('[data-section="goal-pacing"]')
    expect(pacingSection?.getAttribute("data-pacing-status")).toBe("needs_push")
    expect(pacingSection?.textContent).toContain("Cần đẩy mạnh")
    expect(doc.querySelector('[data-pacing-metric="avg_contribution"]')?.textContent).toContain("550.000")
    expect(doc.querySelector('[data-pacing-metric="daily_run_rate"]')?.textContent).toContain("1.000.000")
    expect(doc.querySelector('[data-pacing-metric="remaining_vnd"]')?.textContent).toContain("60.000.000")
    expect(doc.querySelector('[data-pacing-metric="required_daily_vnd"]')?.textContent).toContain("2.000.000")
    const pacingLaunchCta = doc.querySelector("[data-pacing-launch-kit-cta]")
    expect(pacingLaunchCta).not.toBeNull()
    expect(pacingLaunchCta?.textContent).toBe("Mở bộ công cụ lan tỏa →")
    expect(pacingLaunchCta?.getAttribute("href")).toBe(`/quan-ly/chien-dich/${CAMPAIGN}#lan-toa`)
    expect(pacingLaunchCta?.className).toContain("min-h-11")

    // Ambassador Referral Impact panel
    const ambSection = doc.querySelector('[data-section="ambassador-impact"]')
    expect(ambSection?.textContent).toContain("Nguyễn Minh Anh")
    expect(ambSection?.textContent).toContain("10.000.000")
    expect(ambSection?.textContent).toContain("25% tổng gây quỹ")
    expect(ambSection?.textContent).toContain("không bao gồm thông tin cá nhân người ủng hộ")

    // Goal-already-reached state shows "Đã đạt mục tiêu" with 0 ₫ remaining (never negative)
    const reachedHtml = renderToStaticMarkup(
      createElement(AnalyticsTab, {
        campaignId: CAMPAIGN,
        campaignType: "give",
        campaignStatus: "live",
        days: 30,
        analytics: sampleAnalytics(),
        error: null,
        goalPacing: {
          kind: "reached",
          raisedVnd: 120_000_000,
          goalVnd: 100_000_000,
          remainingVnd: 0,
          progressPct: 100,
          daysRemaining: 10,
          windowDays: 30,
          averageContributionVnd: 550_000,
          dailyRunRateVnd: 4_000_000,
        },
      })
    )
    const reachedDoc = renderDoc(reachedHtml)
    expect(reachedDoc.querySelector('[data-section="goal-pacing"]')?.getAttribute("data-pacing-status")).toBe("reached")
    expect(reachedDoc.querySelector('[data-section="goal-pacing"]')?.textContent).toContain("Đã đạt mục tiêu")
    expect(reachedDoc.querySelector('[data-pacing-metric="remaining_vnd"]')?.textContent).toContain("0")
    expect(reachedDoc.querySelector('[data-pacing-metric="remaining_vnd"]')?.textContent).not.toContain("-")
    expect(reachedDoc.querySelector("[data-pacing-launch-kit-cta]")).toBeNull()

    // On-track pacing omits the needs-push launch kit CTA
    const onTrackHtml = renderToStaticMarkup(
      createElement(AnalyticsTab, {
        campaignId: CAMPAIGN,
        campaignType: "give",
        campaignStatus: "live",
        days: 30,
        analytics: sampleAnalytics(),
        error: null,
        goalPacing: {
          kind: "active",
          pacingStatus: "on_track",
          raisedVnd: 80_000_000,
          goalVnd: 100_000_000,
          remainingVnd: 20_000_000,
          progressPct: 80,
          daysRemaining: 30,
          windowDays: 30,
          averageContributionVnd: 800_000,
          dailyRunRateVnd: 2_500_000,
          requiredDailyVnd: 666_667,
          dailyGapVnd: 0,
          projectedDaysToGoal: 8,
        },
      })
    )
    const onTrackDoc = renderDoc(onTrackHtml)
    expect(onTrackDoc.querySelector('[data-section="goal-pacing"]')?.getAttribute("data-pacing-status")).toBe(
      "on_track"
    )
    expect(onTrackDoc.querySelector("[data-pacing-launch-kit-cta]")).toBeNull()

    // Suppressed pacing omits Goal-Pacing card; ambassador error degrades fail-open cleanly
    const suppressedHtml = renderToStaticMarkup(
      createElement(AnalyticsTab, {
        campaignId: CAMPAIGN,
        campaignType: "give",
        campaignStatus: "closed",
        days: 30,
        analytics: sampleAnalytics(),
        error: null,
        goalPacing: { kind: "suppressed", reason: "ended" },
        ambassadorImpact: null,
        ambassadorError: true,
      })
    )
    const suppressedDoc = renderDoc(suppressedHtml)
    expect(suppressedDoc.querySelector('[data-section="goal-pacing"]')).toBeNull()
    expect(suppressedDoc.querySelector('[data-section="ambassador-impact"]')?.textContent).toContain(
      "Tạm thời không tải được số liệu đại sứ lan tỏa"
    )

    // Ambassador error state stays visible even when analytics has zero activity in the selected window
    const zeroActivityAmbErrorHtml = renderToStaticMarkup(
      createElement(AnalyticsTab, {
        campaignId: CAMPAIGN,
        campaignType: "back",
        campaignStatus: "live",
        days: 7,
        analytics: sampleAnalytics({
          campaign_type: "back",
          days: 7,
          totals: { views: 0, share_clicks: 0, contributions_count: 0, contributions_amount: 0, conversion_rate: 0 },
          daily: [],
          referrers: [],
        }),
        error: null,
        goalPacing: {
          kind: "active",
          pacingStatus: "needs_push",
          raisedVnd: 10_000_000,
          goalVnd: 50_000_000,
          remainingVnd: 40_000_000,
          progressPct: 20,
          daysRemaining: 10,
          windowDays: 7,
          averageContributionVnd: null,
          dailyRunRateVnd: 0,
          requiredDailyVnd: 4_000_000,
          dailyGapVnd: 4_000_000,
          projectedDaysToGoal: null,
        },
        ambassadorImpact: null,
        ambassadorError: true,
      })
    )
    const zeroDoc = renderDoc(zeroActivityAmbErrorHtml)
    expect(zeroDoc.querySelector('[data-section="ambassador-impact"]')?.textContent).toContain(
      "Tạm thời không tải được số liệu đại sứ lan tỏa"
    )
    // Back campaign uses pledge terminology ("lượt cam kết mới"), never "nguồn thu mới"
    expect(zeroDoc.querySelector('[data-section="goal-pacing"]')?.textContent).toContain("lượt cam kết mới")
    expect(zeroDoc.querySelector('[data-section="goal-pacing"]')?.textContent).not.toContain("nguồn thu mới")

    // Goal-pacing status badge wraps cleanly inside a min-w-0 flex-wrap header (DOS/Give#1358)
    const pacingBadge = Array.from(
      zeroDoc.querySelectorAll('[data-section="goal-pacing"] span.rounded.font-semibold')
    ).find((el) => el.textContent?.trim() === "Cần đẩy mạnh")
    expect(pacingBadge).toBeDefined()
    expect(pacingBadge!.className.split(/\s+/)).toEqual(
      expect.arrayContaining(["h-auto", "min-h-6", "py-0.5", "leading-snug", "max-w-full", "whitespace-normal"])
    )
    expect(pacingBadge!.className.split(/\s+/)).not.toContain("whitespace-nowrap")
    expect(pacingBadge!.parentElement?.className.split(/\s+/)).toEqual(
      expect.arrayContaining(["flex", "min-w-0", "flex-wrap"])
    )
  })
})
