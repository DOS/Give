import type { AmbassadorLeaderboardRow } from "./ambassadors"
import {
  DEFAULT_ANALYTICS_DAYS,
  referrerLabel,
  type AnalyticsDailyPoint,
  type AnalyticsPeriod,
  type AnalyticsTotals,
  type CampaignAnalytics,
} from "./analytics"
import type { CampaignStatus, CampaignType } from "./campaigns"
import { buildCsv, csvFilenameSlug, type CsvCell } from "./csv"
import { progressPercent } from "./format"
import { raisedAmount, type MoneyTotals } from "./statement"

const MS_PER_DAY = 86_400_000

const sharePercentFormat = new Intl.NumberFormat("vi-VN", {
  style: "percent",
  maximumFractionDigits: 1,
})

export type GoalPacingSuppressionReason =
  "non_vnd" | "halted" | "prelaunch" | "ended" | "invalid_goal" | "missing_totals"

export type GoalPacingStatus = "on_track" | "needs_push" | "no_deadline"

export interface GoalPacingReached {
  kind: "reached"
  raisedVnd: number
  goalVnd: number
  remainingVnd: 0
  progressPct: 100
  daysRemaining: number | null
  windowDays: number
  averageContributionVnd: number | null
  dailyRunRateVnd: number | null
}

export interface GoalPacingActive {
  kind: "active"
  pacingStatus: GoalPacingStatus
  raisedVnd: number
  goalVnd: number
  remainingVnd: number
  progressPct: number
  daysRemaining: number | null
  windowDays: number
  averageContributionVnd: number | null
  dailyRunRateVnd: number | null
  requiredDailyVnd: number | null
  dailyGapVnd: number | null
  projectedDaysToGoal: number | null
}

export interface GoalPacingSuppressed {
  kind: "suppressed"
  reason: GoalPacingSuppressionReason
}

export type GoalPacingResult = GoalPacingActive | GoalPacingReached | GoalPacingSuppressed

export interface GoalPacingInput {
  campaign: {
    type: CampaignType
    status: CampaignStatus
    asset?: string | null
    goal_amount: number
    starts_at: string | null
    ends_at: string | null
    payments_stopped_at?: string | null
  }
  totals: MoneyTotals | null
  analytics: Pick<CampaignAnalytics, "days" | "totals"> | null
  now?: Date
}

export interface AmbassadorImpactRow {
  refCode: string
  displayName: string
  matchedCount: number
  matchedTotalVnd: number
  /** Percentage of campaign raised funds (0..100), or null when raised funds <= 0. */
  sharePercent: number | null
}

export interface AmbassadorImpactSummary {
  rows: AmbassadorImpactRow[]
  totalMatchedCount: number
  totalMatchedVnd: number
  /** Combined percentage of campaign raised funds (0..100), or null when raised funds <= 0. */
  totalSharePercent: number | null
}

export interface AnalyticsCsvReferrerRow {
  bucket: string
  views: number
}

export interface AnalyticsCsvInput {
  campaign: {
    title: string
    slug: string
    type: CampaignType
  }
  days: AnalyticsPeriod
  analytics: {
    start_date: string
    end_date: string
    totals: AnalyticsTotals
    daily: readonly AnalyticsDailyPoint[]
    referrers: readonly AnalyticsCsvReferrerRow[]
  }
  goalPacing?: GoalPacingResult | null
  ambassadorImpact?: AmbassadorImpactSummary | null
}

/**
 * Strictly validates `?days=` against `"7" | "30" | "90"`, falling back safely to 30
 * on any missing, empty, fractional, padded, or out-of-range input.
 */
export function parseStrictAnalyticsDays(raw: string | null | undefined): AnalyticsPeriod {
  if (raw === "7") return 7
  if (raw === "30") return 30
  if (raw === "90") return 90
  return DEFAULT_ANALYTICS_DAYS
}

/** Owner-only analytics CSV download URL for the selected period. */
export function analyticsExportHref(campaignId: string, days: AnalyticsPeriod = DEFAULT_ANALYTICS_DAYS): string {
  const safeDays = days === 7 || days === 30 || days === 90 ? days : DEFAULT_ANALYTICS_DAYS
  return `/quan-ly/chien-dich/${encodeURIComponent(campaignId)}/phan-tich/export?days=${safeDays}`
}

/** Sanitized ASCII filename for `Content-Disposition` (strictly `[a-z0-9-]`, ending in `.csv`). */
export function analyticsExportFilename(slug: string, days: AnalyticsPeriod = DEFAULT_ANALYTICS_DAYS): string {
  const safeSlug = csvFilenameSlug(slug, "chien-dich")
  const safeDays = days === 7 || days === 30 || days === 90 ? days : DEFAULT_ANALYTICS_DAYS
  return `thong-ke-${safeSlug}-${safeDays}ngay.csv`
}

/**
 * Formats a 0..100 share percentage for Vietnamese UI. Returns `"—"` when unavailable
 * and `"< 0,1%"` for positive sub-0.1% shares so real attribution never rounds to 0%.
 */
export function formatSharePercent(percent: number | null): string {
  if (percent === null || !Number.isFinite(percent) || percent < 0) return "—"
  if (percent > 0 && percent < 0.1) return "< 0,1%"
  return sharePercentFormat.format(percent / 100)
}

function safeNonNegInt(value: number): number {
  return Number.isFinite(value) ? Math.max(0, Math.round(value)) : 0
}

function roundTo(value: number, decimals: number): number {
  if (!Number.isFinite(value)) return 0
  const factor = 10 ** decimals
  return Math.round(value * factor) / factor
}

function isNonVndAsset(asset: string | null | undefined): boolean {
  if (asset == null) return false
  return asset.trim().toUpperCase() !== "VND"
}

/**
 * Canonical VND raised amount using `raisedAmount(totals, campaign.type)`
 * (excludes `other_in_amount` on `give` campaigns; uses `pledged_amount` on
 * `back` campaigns). Returns `null` when totals are unavailable or when either
 * the campaign or totals asset is non-VND so VND ratios are never divided by
 * non-VND denominators.
 */
export function honestRaisedVnd(
  campaign: { type: CampaignType; asset?: string | null },
  totals: MoneyTotals | null
): number | null {
  if (!totals || isNonVndAsset(campaign.asset) || isNonVndAsset(totals.asset)) return null
  const raw = raisedAmount(totals, campaign.type)
  return Number.isFinite(raw) ? Math.max(0, Math.round(raw)) : 0
}

/**
 * Computes honest VND goal-pacing and velocity metrics for a live campaign.
 *
 * Invariants:
 * - Uses canonical `raisedAmount(totals, campaign.type)` (never inflates `give`
 *   campaigns with `other_in_amount`).
 * - Cleanly suppresses forecasts for non-VND, halted (`suspended`, `cancelled`,
 *   or `payments_stopped_at`), pre-launch (`draft`, `in_review`, `changes_requested`,
 *   `approved`, or future `starts_at`), ended (`settling`, `succeeded`, `failed`,
 *   `closed`, or past `ends_at`), zero/invalid goal, or missing totals.
 * - Guards all divisions against zero/NaN/Infinity (`0` days remaining, `0` window
 *   days, `0` contributions, `0` goal).
 * - Returns an explicit `"reached"` state with `remainingVnd: 0` when `raised >= goal`
 *   so negative remaining VND can never be displayed.
 */
export function computeGoalPacing(input: GoalPacingInput): GoalPacingResult {
  const { campaign, totals, analytics } = input
  const rawNowMs = (input.now ?? new Date()).getTime()
  const nowMs = Number.isFinite(rawNowMs) ? rawNowMs : Date.now()

  if (isNonVndAsset(campaign.asset) || isNonVndAsset(totals?.asset)) {
    return { kind: "suppressed", reason: "non_vnd" }
  }

  if (
    campaign.status === "suspended" ||
    campaign.status === "cancelled" ||
    Boolean(campaign.payments_stopped_at) ||
    Boolean(totals?.payments_stopped_at)
  ) {
    return { kind: "suppressed", reason: "halted" }
  }

  if (
    campaign.status === "draft" ||
    campaign.status === "in_review" ||
    campaign.status === "changes_requested" ||
    campaign.status === "approved"
  ) {
    return { kind: "suppressed", reason: "prelaunch" }
  }

  if (campaign.starts_at) {
    const startsAtMs = Date.parse(campaign.starts_at)
    if (Number.isFinite(startsAtMs) && startsAtMs > nowMs) {
      return { kind: "suppressed", reason: "prelaunch" }
    }
  }

  if (campaign.status !== "live") {
    return { kind: "suppressed", reason: "ended" }
  }

  let daysRemaining: number | null = null
  if (campaign.ends_at) {
    const endsAtMs = Date.parse(campaign.ends_at)
    if (Number.isFinite(endsAtMs)) {
      const diffMs = endsAtMs - nowMs
      if (diffMs <= 0) {
        return { kind: "suppressed", reason: "ended" }
      }
      daysRemaining = Math.max(1, Math.ceil(diffMs / MS_PER_DAY))
    }
  }

  if (!Number.isFinite(campaign.goal_amount) || campaign.goal_amount <= 0) {
    return { kind: "suppressed", reason: "invalid_goal" }
  }
  const goalVnd = Math.round(campaign.goal_amount)
  if (!(goalVnd > 0)) {
    return { kind: "suppressed", reason: "invalid_goal" }
  }

  if (!totals) {
    return { kind: "suppressed", reason: "missing_totals" }
  }

  const rawRaised = raisedAmount(totals, campaign.type)
  const raisedVnd = Number.isFinite(rawRaised) ? Math.max(0, Math.round(rawRaised)) : 0

  const rawWindowDays = analytics?.days ?? 0
  const windowDays = Number.isFinite(rawWindowDays) && rawWindowDays > 0 ? Math.trunc(rawWindowDays) : 0
  const rawCount = analytics?.totals.contributions_count ?? 0
  const rawAmount = analytics?.totals.contributions_amount ?? 0
  const safeCount = Number.isFinite(rawCount) && rawCount > 0 ? rawCount : 0
  const safeAmount = Number.isFinite(rawAmount) && rawAmount >= 0 ? rawAmount : 0

  const averageContributionVnd = analytics && safeCount > 0 ? Math.round(safeAmount / safeCount) : null
  const dailyRunRateVnd = analytics && windowDays > 0 ? Math.round(safeAmount / windowDays) : null

  if (raisedVnd >= goalVnd) {
    return {
      kind: "reached",
      raisedVnd,
      goalVnd,
      remainingVnd: 0,
      progressPct: 100,
      daysRemaining,
      windowDays,
      averageContributionVnd,
      dailyRunRateVnd,
    }
  }

  const remainingVnd = Math.max(0, goalVnd - raisedVnd)
  const progressPct = progressPercent(raisedVnd, goalVnd)
  const requiredDailyVnd = daysRemaining !== null && daysRemaining > 0 ? Math.ceil(remainingVnd / daysRemaining) : null

  let pacingStatus: GoalPacingStatus = "no_deadline"
  let dailyGapVnd: number | null = null
  let projectedDaysToGoal: number | null = null

  if (requiredDailyVnd !== null) {
    if (dailyRunRateVnd !== null && dailyRunRateVnd > 0) {
      projectedDaysToGoal = Math.ceil(remainingVnd / dailyRunRateVnd)
      if (dailyRunRateVnd >= requiredDailyVnd) {
        pacingStatus = "on_track"
      } else {
        pacingStatus = "needs_push"
        dailyGapVnd = Math.max(0, requiredDailyVnd - dailyRunRateVnd)
      }
    } else {
      pacingStatus = "needs_push"
      dailyGapVnd = requiredDailyVnd
    }
  }

  return {
    kind: "active",
    pacingStatus,
    raisedVnd,
    goalVnd,
    remainingVnd,
    progressPct,
    daysRemaining,
    windowDays,
    averageContributionVnd,
    dailyRunRateVnd,
    requiredDailyVnd,
    dailyGapVnd,
    projectedDaysToGoal,
  }
}

/**
 * Computes opt-in ambassador referral attribution shares against honest
 * campaign raised funds. Strictly zero-PII: consumes only `AmbassadorLeaderboardRow`.
 */
export function computeAmbassadorImpact(
  leaderboard: readonly AmbassadorLeaderboardRow[],
  campaignRaisedVnd: number | null
): AmbassadorImpactSummary {
  const validRaised =
    campaignRaisedVnd !== null && Number.isFinite(campaignRaisedVnd) && campaignRaisedVnd > 0 ? campaignRaisedVnd : null

  const rows: AmbassadorImpactRow[] = []
  let totalMatchedCount = 0
  let totalMatchedVnd = 0

  for (const item of leaderboard) {
    if (!Number.isFinite(item.matched_count) || !Number.isFinite(item.matched_total_vnd)) continue
    const matchedCount = Math.round(item.matched_count)
    const matchedTotalVnd = Math.round(item.matched_total_vnd)
    if (matchedCount <= 0 || matchedTotalVnd <= 0) continue

    const sharePercent = validRaised ? Math.min(100, (matchedTotalVnd / validRaised) * 100) : null
    rows.push({
      refCode: item.ref_code,
      displayName: item.display_name,
      matchedCount,
      matchedTotalVnd,
      sharePercent,
    })
    totalMatchedCount += matchedCount
    totalMatchedVnd += matchedTotalVnd
  }

  const totalSharePercent =
    validRaised && totalMatchedVnd > 0 ? Math.min(100, (totalMatchedVnd / validRaised) * 100) : null

  return {
    rows,
    totalMatchedCount,
    totalMatchedVnd,
    totalSharePercent,
  }
}

/**
 * Serializes organizer campaign analytics (summary, daily traffic/conversion/VND
 * breakdown, referrer breakdown, and optional opt-in ambassador impact) into a
 * UTF-8 BOM, RFC-4180, DDE-safe CSV string via `buildCsv`.
 */
export function buildAnalyticsCsv(input: AnalyticsCsvInput): string {
  const { campaign, days, analytics, goalPacing, ambassadorImpact } = input
  const isGive = campaign.type === "give"
  const contributionLabel = isGive ? "Lượt ủng hộ" : "Lượt cam kết"
  const amountLabel = isGive ? "Tiền đã nhận" : "Tiền đã cam kết"

  const totalViews = safeNonNegInt(analytics.totals.views)
  const totalShares = safeNonNegInt(analytics.totals.share_clicks)
  const totalContributions = safeNonNegInt(analytics.totals.contributions_count)
  const totalAmount = safeNonNegInt(analytics.totals.contributions_amount)
  const conversionPct: CsvCell =
    totalViews > 0 && Number.isFinite(analytics.totals.conversion_rate) && analytics.totals.conversion_rate >= 0
      ? roundTo(analytics.totals.conversion_rate * 100, 2)
      : ""

  const avgContribution: CsvCell = totalContributions > 0 ? Math.round(totalAmount / totalContributions) : ""
  const dailyRunRate: CsvCell = days > 0 ? Math.round(totalAmount / days) : ""

  const rows: CsvCell[][] = [
    ["Báo cáo thống kê chiến dịch"],
    ["Chiến dịch", campaign.title],
    ["Đường dẫn", campaign.slug],
    ["Loại chiến dịch", isGive ? "Từ thiện" : "Dự án"],
    ["Khoảng thời gian", `${days} ngày`],
    ["Từ ngày", analytics.start_date],
    ["Đến ngày", analytics.end_date],
    ["Tổng lượt xem", totalViews],
    ["Tổng lượt chia sẻ", totalShares],
    [contributionLabel, totalContributions],
    [`${amountLabel} (VND)`, totalAmount],
    ["Tỉ lệ chuyển đổi (%)", conversionPct],
    ["Trung bình mỗi lượt (VND)", avgContribution],
    ["Tốc độ gây quỹ trung bình/ngày (VND)", dailyRunRate],
  ]

  if (goalPacing && goalPacing.kind === "active") {
    rows.push(
      ["Tổng đã gây quỹ lũy kế (VND)", goalPacing.raisedVnd],
      ["Mục tiêu chiến dịch (VND)", goalPacing.goalVnd],
      ["Còn thiếu đến mục tiêu (VND)", goalPacing.remainingVnd],
      ["Số ngày còn lại", goalPacing.daysRemaining ?? ""],
      ["Tốc độ cần đạt/ngày (VND)", goalPacing.requiredDailyVnd ?? ""],
      [
        "Dự báo tiến độ",
        goalPacing.pacingStatus === "on_track"
          ? "Đúng tiến độ"
          : goalPacing.pacingStatus === "needs_push"
            ? "Cần đẩy mạnh"
            : "Không giới hạn ngày",
      ]
    )
  } else if (goalPacing && goalPacing.kind === "reached") {
    rows.push(
      ["Tổng đã gây quỹ lũy kế (VND)", goalPacing.raisedVnd],
      ["Mục tiêu chiến dịch (VND)", goalPacing.goalVnd],
      ["Còn thiếu đến mục tiêu (VND)", 0],
      ["Dự báo tiến độ", "Đã đạt mục tiêu"]
    )
  }

  rows.push(
    [],
    ["Chi tiết theo ngày"],
    ["Ngày", "Lượt xem", "Lượt chia sẻ", contributionLabel, `${amountLabel} (VND)`, "Tỉ lệ chuyển đổi (%)"]
  )

  for (const day of analytics.daily) {
    const views = safeNonNegInt(day.views)
    const shares = safeNonNegInt(day.share_clicks)
    const count = safeNonNegInt(day.contributions_count)
    const amount = safeNonNegInt(day.contributions_amount)
    const dailyConversion: CsvCell = views > 0 ? roundTo((count / views) * 100, 2) : ""
    rows.push([day.date, views, shares, count, amount, dailyConversion])
  }

  rows.push([], ["Nguồn truy cập"], ["Tên nguồn", "Nhóm nguồn", "Lượt xem", "Tỉ lệ lượt xem (%)"])

  for (const ref of analytics.referrers) {
    const views = safeNonNegInt(ref.views)
    const sharePct: CsvCell = totalViews > 0 ? roundTo((views / totalViews) * 100, 1) : ""
    rows.push([referrerLabel(ref.bucket), ref.bucket, views, sharePct])
  }

  if (ambassadorImpact && ambassadorImpact.rows.length > 0) {
    rows.push(
      [],
      ["Đại sứ lan tỏa (công khai)"],
      [
        "Tên hiển thị",
        "Mã giới thiệu",
        `${contributionLabel} xác nhận`,
        "Số tiền xác nhận (VND)",
        "Tỉ trọng tổng gây quỹ (%)",
      ]
    )
    for (const amb of ambassadorImpact.rows) {
      rows.push([
        amb.displayName,
        amb.refCode,
        amb.matchedCount,
        amb.matchedTotalVnd,
        amb.sharePercent !== null ? roundTo(amb.sharePercent, 1) : "",
      ])
    }
  }

  return buildCsv(rows)
}
