import { describe, expect, it } from "vitest"

import type { AmbassadorLeaderboardRow } from "./ambassadors"
import type { CampaignAnalytics } from "./analytics"
import {
  analyticsExportFilename,
  analyticsExportHref,
  buildAnalyticsCsv,
  computeAmbassadorImpact,
  computeGoalPacing,
  formatSharePercent,
  honestRaisedVnd,
  parseStrictAnalyticsDays,
} from "./analytics-insights"
import type { CampaignStatus, CampaignType } from "./campaigns"
import type { MoneyTotals } from "./statement"

const CAMPAIGN_ID = "22222222-2222-4222-8222-222222222222"
const NOW = new Date("2026-12-08T05:00:00Z")

function sampleTotals(overrides: Partial<MoneyTotals> = {}): MoneyTotals {
  return {
    campaign_id: CAMPAIGN_ID,
    type: "give",
    asset: "VND",
    goal_amount: 100_000_000,
    pledged_amount: 0,
    paid_amount: 40_000_000,
    disbursable_amount: 40_000_000,
    disbursed_amount: 0,
    refunded_amount: 0,
    unexplained_out_amount: 0,
    unexplained_out_count: 0,
    supporters_count: 20,
    other_in_amount: 0,
    refund_owed_amount: 0,
    backers_count: 0,
    payments_stopped_at: null,
    payments_stopped_note: null,
    own_transfer_amount: 0,
    ...overrides,
  }
}

function sampleAnalytics(overrides: Partial<CampaignAnalytics> = {}): CampaignAnalytics {
  return {
    campaign_id: CAMPAIGN_ID,
    campaign_type: "give",
    days: 30,
    start_date: "2026-11-09",
    end_date: "2026-12-08",
    totals: {
      views: 1_000,
      share_clicks: 80,
      contributions_count: 20,
      contributions_amount: 30_000_000,
      conversion_rate: 0.02,
    },
    daily: [
      {
        date: "2026-12-07",
        views: 400,
        share_clicks: 30,
        contributions_count: 8,
        contributions_amount: 12_000_000,
      },
      {
        date: "2026-12-08",
        views: 600,
        share_clicks: 50,
        contributions_count: 12,
        contributions_amount: 18_000_000,
      },
    ],
    referrers: [
      { bucket: "facebook.com", views: 600 },
      { bucket: "zalo", views: 250 },
      { bucket: "direct", views: 150 },
    ],
    ...overrides,
  }
}

function sampleCampaign(
  overrides: Partial<{
    type: CampaignType
    status: CampaignStatus
    asset: string | null
    goal_amount: number
    starts_at: string | null
    ends_at: string | null
    payments_stopped_at: string | null
  }> = {}
) {
  return {
    type: "give" as CampaignType,
    status: "live" as CampaignStatus,
    asset: "VND",
    goal_amount: 100_000_000,
    starts_at: "2026-11-01T00:00:00Z",
    ends_at: "2027-01-07T05:00:00Z", // 30 days after NOW
    payments_stopped_at: null,
    ...overrides,
  }
}

describe("parseStrictAnalyticsDays & export URL/filename helpers", () => {
  it("accepts strictly 7, 30, or 90 and defaults safely to 30", () => {
    expect(parseStrictAnalyticsDays("7")).toBe(7)
    expect(parseStrictAnalyticsDays("30")).toBe(30)
    expect(parseStrictAnalyticsDays("90")).toBe(90)
    expect(parseStrictAnalyticsDays(undefined)).toBe(30)
    expect(parseStrictAnalyticsDays(null)).toBe(30)
    expect(parseStrictAnalyticsDays("")).toBe(30)
    expect(parseStrictAnalyticsDays("14")).toBe(30)
    expect(parseStrictAnalyticsDays("07")).toBe(30)
    expect(parseStrictAnalyticsDays("7.0")).toBe(30)
    expect(parseStrictAnalyticsDays(" 7 ")).toBe(30)
    expect(parseStrictAnalyticsDays("-7")).toBe(30)
    expect(parseStrictAnalyticsDays("365")).toBe(30)
  })

  it("builds export href and sanitized ASCII filename", () => {
    expect(analyticsExportHref(CAMPAIGN_ID, 7)).toBe(`/quan-ly/chien-dich/${CAMPAIGN_ID}/phan-tich/export?days=7`)
    expect(analyticsExportFilename("Xây Trường Vùng Cao 2026!", 30)).toBe(
      "thong-ke-xay-truong-vung-cao-2026-30ngay.csv"
    )
    expect(analyticsExportFilename('";\r\nEvil', 90)).toBe("thong-ke-evil-90ngay.csv")
    expect(analyticsExportFilename("!!!", 7)).toBe("thong-ke-chien-dich-7ngay.csv")
  })

  it("formats share percentages with sub-0.1% floor", () => {
    expect(formatSharePercent(null)).toBe("—")
    expect(formatSharePercent(Number.NaN)).toBe("—")
    expect(formatSharePercent(-5)).toBe("—")
    expect(formatSharePercent(0)).toBe("0%")
    expect(formatSharePercent(0.05)).toBe("< 0,1%")
    expect(formatSharePercent(25)).toBe("25%")
    expect(formatSharePercent(12.5)).toBe("12,5%")
  })
})

describe("computeGoalPacing", () => {
  it("computes honest give raised math excluding other_in_amount and detects needs_push", () => {
    // paid_amount = 50M, other_in_amount = 10M => honest raised = 40M (NOT 50M!)
    // remaining = 60M over 30 days => required = 2M/day
    // window: 30M over 30 days => run rate = 1M/day (< 2M/day => needs_push, gap = 1M/day)
    const result = computeGoalPacing({
      campaign: sampleCampaign(),
      totals: sampleTotals({ paid_amount: 50_000_000, other_in_amount: 10_000_000 }),
      analytics: sampleAnalytics(),
      now: NOW,
    })

    expect(result).toEqual({
      kind: "active",
      pacingStatus: "needs_push",
      raisedVnd: 40_000_000,
      goalVnd: 100_000_000,
      remainingVnd: 60_000_000,
      progressPct: 40,
      daysRemaining: 30,
      windowDays: 30,
      averageContributionVnd: 1_500_000,
      dailyRunRateVnd: 1_000_000,
      requiredDailyVnd: 2_000_000,
      dailyGapVnd: 1_000_000,
      projectedDaysToGoal: 60,
    })
  })

  it("uses pledged_amount for back campaigns and detects on_track", () => {
    // pledged = 70M, goal = 100M => remaining = 30M over 30 days => required = 1M/day
    // window: 60M over 30 days => run rate = 2M/day (>= 1M/day => on_track, projected 15 days)
    const result = computeGoalPacing({
      campaign: sampleCampaign({ type: "back" }),
      totals: sampleTotals({ type: "back", paid_amount: 0, pledged_amount: 70_000_000 }),
      analytics: sampleAnalytics({
        campaign_type: "back",
        totals: {
          views: 500,
          share_clicks: 40,
          contributions_count: 30,
          contributions_amount: 60_000_000,
          conversion_rate: 0.06,
        },
      }),
      now: NOW,
    })

    expect(result).toMatchObject({
      kind: "active",
      pacingStatus: "on_track",
      raisedVnd: 70_000_000,
      remainingVnd: 30_000_000,
      dailyRunRateVnd: 2_000_000,
      requiredDailyVnd: 1_000_000,
      dailyGapVnd: null,
      projectedDaysToGoal: 15,
    })
  })

  it("returns reached state with remainingVnd: 0 when raised >= goal (never negative)", () => {
    const result = computeGoalPacing({
      campaign: sampleCampaign(),
      totals: sampleTotals({ paid_amount: 125_000_000, other_in_amount: 0 }),
      analytics: sampleAnalytics(),
      now: NOW,
    })

    expect(result).toEqual({
      kind: "reached",
      raisedVnd: 125_000_000,
      goalVnd: 100_000_000,
      remainingVnd: 0,
      progressPct: 100,
      daysRemaining: 30,
      windowDays: 30,
      averageContributionVnd: 1_500_000,
      dailyRunRateVnd: 1_000_000,
    })
  })

  it("does NOT falsely report reached when other_in_amount pushed paid_amount above goal", () => {
    const result = computeGoalPacing({
      campaign: sampleCampaign(),
      totals: sampleTotals({ paid_amount: 105_000_000, other_in_amount: 15_000_000 }),
      analytics: sampleAnalytics(),
      now: NOW,
    })

    expect(result.kind).toBe("active")
    if (result.kind === "active") {
      expect(result.raisedVnd).toBe(90_000_000)
      expect(result.remainingVnd).toBe(10_000_000)
    }
  })

  it("handles open-ended live campaign (ends_at: null) cleanly as no_deadline without divide-by-zero", () => {
    const result = computeGoalPacing({
      campaign: sampleCampaign({ ends_at: null }),
      totals: sampleTotals({ paid_amount: 20_000_000 }),
      analytics: sampleAnalytics(),
      now: NOW,
    })

    expect(result).toMatchObject({
      kind: "active",
      pacingStatus: "no_deadline",
      daysRemaining: null,
      requiredDailyVnd: null,
      dailyGapVnd: null,
      projectedDaysToGoal: null,
      dailyRunRateVnd: 1_000_000,
      averageContributionVnd: 1_500_000,
    })
  })

  it("guards divide-by-zero for 0 contributions, 0 window days, and NaN/Infinity values", () => {
    const result = computeGoalPacing({
      campaign: sampleCampaign(),
      totals: sampleTotals({ paid_amount: 10_000_000 }),
      analytics: {
        days: 0,
        totals: {
          views: 0,
          share_clicks: 0,
          contributions_count: 0,
          contributions_amount: Number.NaN,
          conversion_rate: Number.POSITIVE_INFINITY,
        },
      },
      now: NOW,
    })

    expect(result).toMatchObject({
      kind: "active",
      pacingStatus: "needs_push",
      windowDays: 0,
      averageContributionVnd: null,
      dailyRunRateVnd: null,
      requiredDailyVnd: 3_000_000,
      dailyGapVnd: 3_000_000,
      projectedDaysToGoal: null,
    })
  })

  it.each([
    ["non-VND campaign asset", { campaign: sampleCampaign({ asset: "USD" }) }, "non_vnd"],
    ["non-VND totals asset", { totals: sampleTotals({ asset: "USDT" }) }, "non_vnd"],
    ["suspended status", { campaign: sampleCampaign({ status: "suspended" }) }, "halted"],
    ["cancelled status", { campaign: sampleCampaign({ status: "cancelled" }) }, "halted"],
    [
      "payments_stopped_at on campaign",
      { campaign: sampleCampaign({ payments_stopped_at: "2026-12-01T00:00:00Z" }) },
      "halted",
    ],
    [
      "payments_stopped_at on totals",
      { totals: sampleTotals({ payments_stopped_at: "2026-12-01T00:00:00Z" }) },
      "halted",
    ],
    ["draft status", { campaign: sampleCampaign({ status: "draft" }) }, "prelaunch"],
    ["approved status", { campaign: sampleCampaign({ status: "approved" }) }, "prelaunch"],
    ["future starts_at on live", { campaign: sampleCampaign({ starts_at: "2026-12-20T00:00:00Z" }) }, "prelaunch"],
    ["closed status", { campaign: sampleCampaign({ status: "closed" }) }, "ended"],
    ["succeeded status", { campaign: sampleCampaign({ status: "succeeded" }) }, "ended"],
    ["failed status", { campaign: sampleCampaign({ status: "failed" }) }, "ended"],
    ["settling status", { campaign: sampleCampaign({ status: "settling" }) }, "ended"],
    [
      "ends_at in the past (0 days remaining)",
      { campaign: sampleCampaign({ ends_at: "2026-12-08T05:00:00Z" }) },
      "ended",
    ],
    ["0 goal_amount", { campaign: sampleCampaign({ goal_amount: 0 }) }, "invalid_goal"],
    ["NaN goal_amount", { campaign: sampleCampaign({ goal_amount: Number.NaN }) }, "invalid_goal"],
    ["missing totals", { totals: null }, "missing_totals"],
  ])("suppresses pacing cleanly for %s", (_label, overrides, expectedReason) => {
    const result = computeGoalPacing({
      campaign: sampleCampaign(),
      totals: sampleTotals(),
      analytics: sampleAnalytics(),
      now: NOW,
      ...overrides,
    })

    expect(result).toEqual({ kind: "suppressed", reason: expectedReason })
  })
})

describe("computeAmbassadorImpact", () => {
  const leaderboard: AmbassadorLeaderboardRow[] = [
    { ref_code: "ab12cd34", display_name: "Nguyễn Minh Anh", matched_count: 8, matched_total_vnd: 10_000_000 },
    { ref_code: "ef56gh78", display_name: "Trần Bảo", matched_count: 2, matched_total_vnd: 5_000_000 },
  ]

  it("computes referral share of campaign raised funds", () => {
    const impact = computeAmbassadorImpact(leaderboard, 40_000_000)

    expect(impact).toEqual({
      rows: [
        {
          refCode: "ab12cd34",
          displayName: "Nguyễn Minh Anh",
          matchedCount: 8,
          matchedTotalVnd: 10_000_000,
          sharePercent: 25,
        },
        {
          refCode: "ef56gh78",
          displayName: "Trần Bảo",
          matchedCount: 2,
          matchedTotalVnd: 5_000_000,
          sharePercent: 12.5,
        },
      ],
      totalMatchedCount: 10,
      totalMatchedVnd: 15_000_000,
      totalSharePercent: 37.5,
    })
  })

  it("guards divide-by-zero when raised funds are 0 or null and caps shares at 100%", () => {
    const zeroRaised = computeAmbassadorImpact(leaderboard, 0)
    expect(zeroRaised.rows[0].sharePercent).toBeNull()
    expect(zeroRaised.totalSharePercent).toBeNull()

    const capped = computeAmbassadorImpact(leaderboard, 8_000_000)
    expect(capped.rows[0].sharePercent).toBe(100)
    expect(capped.totalSharePercent).toBe(100)
  })

  it("honestRaisedVnd returns null for non-VND assets or missing totals, and excludes other_in on give", () => {
    expect(honestRaisedVnd({ type: "give", asset: "VND" }, null)).toBeNull()
    expect(honestRaisedVnd({ type: "give", asset: "USD" }, sampleTotals())).toBeNull()
    expect(honestRaisedVnd({ type: "give", asset: "VND" }, sampleTotals({ asset: "USDT" }))).toBeNull()
    expect(
      honestRaisedVnd(
        { type: "give", asset: "VND" },
        sampleTotals({ paid_amount: 50_000_000, other_in_amount: 10_000_000 })
      )
    ).toBe(40_000_000)
    expect(
      honestRaisedVnd({ type: "back", asset: "VND" }, sampleTotals({ type: "back", pledged_amount: 70_000_000 }))
    ).toBe(70_000_000)
  })
})

describe("buildAnalyticsCsv", () => {
  it("serializes UTF-8 BOM, daily metrics, referrers, pacing, ambassadors, and neutralizes DDE formulas", () => {
    const goalPacing = computeGoalPacing({
      campaign: sampleCampaign(),
      totals: sampleTotals(),
      analytics: sampleAnalytics(),
      now: NOW,
    })
    const ambassadorImpact = computeAmbassadorImpact(
      [{ ref_code: "ab12cd34", display_name: "@Admin=SUM(A1)", matched_count: 3, matched_total_vnd: 4_000_000 }],
      40_000_000
    )

    const csv = buildAnalyticsCsv({
      campaign: { title: '=HYPERLINK("https://evil.example","Click")', slug: "test-campaign", type: "give" },
      days: 30,
      analytics: {
        ...sampleAnalytics(),
        referrers: [
          { bucket: "facebook.com", views: 600 },
          { bucket: "=cmd|' /C calc'!A0", views: 250 },
          { bucket: "+evil.example", views: 100 },
          { bucket: "  -attacker.example", views: 50 },
        ],
      },
      goalPacing,
      ambassadorImpact,
    })

    expect(csv.startsWith("\uFEFF")).toBe(true)
    expect(csv).toContain("\r\n")
    // DDE formula neutralization on title, arbitrary referrers, and ambassador display name
    expect(csv).toContain(`"'=HYPERLINK(""https://evil.example"",""Click"")"`)
    expect(csv).toContain("'=cmd|' /C calc'!A0")
    expect(csv).toContain("'+evil.example")
    expect(csv).toContain("'  -attacker.example")
    expect(csv).toContain("'@Admin=SUM(A1)")
    // Daily breakdown & pacing & ambassador sections present
    expect(csv).toContain("Chi tiết theo ngày")
    expect(csv).toContain("2026-12-07,400,30,8,12000000,2")
    expect(csv).toContain("Nguồn truy cập")
    expect(csv).toContain("Facebook,facebook.com,600,60")
    expect(csv).toContain("Đại sứ lan tỏa (công khai)")
    expect(csv).toContain("ab12cd34,3,4000000,10")

    // Empty-denominator referrer share emits empty cell "" uniformly (not 0)
    const zeroViewsCsv = buildAnalyticsCsv({
      campaign: { title: "Zero Views", slug: "zero-views", type: "give" },
      days: 7,
      analytics: {
        ...sampleAnalytics(),
        totals: { views: 0, share_clicks: 0, contributions_count: 0, contributions_amount: 0, conversion_rate: 0 },
        daily: [],
        referrers: [{ bucket: "direct", views: 5 }],
      },
    })
    expect(zeroViewsCsv.endsWith("Truy cập trực tiếp,direct,5,")).toBe(true)
  })
})
