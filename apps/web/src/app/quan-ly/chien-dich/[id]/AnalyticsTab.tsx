import clsx from "clsx"
import Link from "next/link"

import { ProgressBar } from "@/components/ProgressBar"
import { Badge } from "@/components/ui/Badge"
import { buttonClass } from "@/components/ui/Button"
import { Callout } from "@/components/ui/Callout"
import { EmptyState } from "@/components/ui/EmptyState"
import { ChevronDownIcon, DownloadIcon, EyeIcon } from "@/components/ui/icons"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/Table"
import { SegmentedNav } from "@/components/ui/Tabs"
import {
  ANALYTICS_PERIODS,
  analyticsTabHref,
  formatAnalyticsDate,
  formatAnalyticsShortDate,
  formatConversionRate,
  formatCount,
  referrerLabel,
  type AnalyticsDailyPoint,
  type AnalyticsPeriod,
  type CampaignAnalytics,
} from "@/lib/analytics"
import { AMBASSADOR_LEADERBOARD_DEFAULT_LIMIT } from "@/lib/ambassadors"
import {
  analyticsExportFilename,
  analyticsExportHref,
  formatSharePercent,
  type AmbassadorImpactSummary,
  type GoalPacingActive,
  type GoalPacingReached,
  type GoalPacingResult,
} from "@/lib/analytics-insights"
import { isPublicStatus, type CampaignStatus, type CampaignType } from "@/lib/campaigns"
import { formatVnd } from "@/lib/format"
import { organizerLaunchKitHref } from "@/lib/organizer-launch-kit"

const VISIBLE_DAILY_ROWS = 14

interface AnalyticsTabProps {
  campaignId: string
  campaignSlug?: string
  campaignType: CampaignType
  campaignStatus: CampaignStatus
  days: AnalyticsPeriod
  analytics: CampaignAnalytics | null
  error: string | null
  goalPacing?: GoalPacingResult | null
  ambassadorImpact?: AmbassadorImpactSummary | null
  ambassadorError?: boolean
}

function isActiveDay(day: AnalyticsDailyPoint): boolean {
  return day.views > 0 || day.share_clicks > 0 || day.contributions_count > 0 || day.contributions_amount > 0
}

function GoalPacingCard({
  campaignId,
  pacing,
  type,
}: {
  campaignId: string
  pacing: GoalPacingActive | GoalPacingReached
  type: CampaignType
}) {
  const isGive = type === "give"
  const badge =
    pacing.kind === "reached"
      ? { tone: "brand" as const, label: "Đã đạt mục tiêu" }
      : pacing.pacingStatus === "on_track"
        ? { tone: "brand" as const, label: "Đúng tiến độ" }
        : pacing.pacingStatus === "needs_push"
          ? { tone: "warning" as const, label: "Cần đẩy mạnh" }
          : { tone: "neutral" as const, label: "Không giới hạn ngày" }

  const windowSuffix = pacing.windowDays > 0 ? ` (${pacing.windowDays} ngày)` : ""

  let takeaway: string
  if (pacing.kind === "reached") {
    takeaway = isGive
      ? "Chiến dịch đã đạt 100% mục tiêu gây quỹ. Mọi khoản ủng hộ tiếp theo vẫn được ghi nhận minh bạch trên sao kê."
      : "Dự án đã đạt 100% mục tiêu cam kết."
  } else if (pacing.pacingStatus === "on_track") {
    const rateText = pacing.dailyRunRateVnd !== null ? `${formatVnd(pacing.dailyRunRateVnd)}/ngày` : "hiện tại"
    const projText =
      pacing.projectedDaysToGoal !== null
        ? ` (dự kiến thêm khoảng ${formatCount(pacing.projectedDaysToGoal)} ngày)`
        : ""
    takeaway = `Với tốc độ ${rateText}, chiến dịch đang đi đúng tiến độ để đạt 100% mục tiêu trước hạn${projText}.`
  } else if (pacing.pacingStatus === "needs_push") {
    const daysText = pacing.daysRemaining !== null ? `${formatCount(pacing.daysRemaining)} ngày` : "thời gian"
    if (pacing.dailyRunRateVnd !== null && pacing.dailyRunRateVnd > 0 && pacing.dailyGapVnd !== null) {
      takeaway = `Cần tăng thêm khoảng ${formatVnd(pacing.dailyGapVnd)}/ngày so với tốc độ ${pacing.windowDays} ngày qua để đạt 100% mục tiêu trong ${daysText} còn lại.`
    } else if (pacing.requiredDailyVnd !== null) {
      const periodText = pacing.windowDays > 0 ? `${pacing.windowDays} ngày qua` : "kỳ đã chọn"
      takeaway = isGive
        ? `Chưa ghi nhận khoản ủng hộ mới trong ${periodText}. Cần trung bình ${formatVnd(pacing.requiredDailyVnd)}/ngày trong ${daysText} còn lại để đạt mục tiêu.`
        : `Chưa ghi nhận lượt cam kết mới trong ${periodText}. Cần trung bình ${formatVnd(pacing.requiredDailyVnd)}/ngày trong ${daysText} còn lại để đạt mục tiêu.`
    } else {
      takeaway = "Cần đẩy mạnh chia sẻ chiến dịch để sớm đạt mục tiêu."
    }
  } else {
    const periodText = pacing.windowDays > 0 ? `${pacing.windowDays} ngày qua` : "kỳ đã chọn"
    takeaway = `Chiến dịch chưa đặt ngày kết thúc nên hệ thống hiển thị tốc độ gây quỹ thực tế trong ${periodText}.`
  }

  return (
    <section
      aria-labelledby="analytics-pacing-heading"
      data-section="goal-pacing"
      data-pacing-status={pacing.kind === "reached" ? "reached" : pacing.pacingStatus}
      className="min-w-0 space-y-4 rounded-md border border-border bg-raised p-4 sm:p-6"
    >
      <div className="flex min-w-0 flex-wrap items-center justify-between gap-3">
        <h3 id="analytics-pacing-heading" className="min-w-0 text-h3 break-words">
          Tiến độ &amp; dự báo mục tiêu
        </h3>
        <Badge tone={badge.tone} wrap>
          {badge.label}
        </Badge>
      </div>

      <div className="space-y-2">
        <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 text-sm tabular-nums">
          <p className="text-muted">
            <span className="font-semibold text-fg">{formatVnd(pacing.raisedVnd)}</span> / {formatVnd(pacing.goalVnd)} (
            {pacing.progressPct}%)
          </p>
          {pacing.daysRemaining !== null && (
            <p className="text-muted" data-pacing-metric="days_remaining">
              Còn <span className="font-semibold text-fg">{formatCount(pacing.daysRemaining)} ngày</span>
            </p>
          )}
        </div>
        <ProgressBar percent={pacing.progressPct} size="md" label="Tiến độ đạt mục tiêu gây quỹ" />
      </div>

      <dl className="grid grid-cols-2 gap-4 border-t border-border pt-4 sm:grid-cols-4">
        <div className="min-w-0">
          <dt className="text-sm text-muted">Trung bình mỗi lượt</dt>
          <dd
            data-pacing-metric="avg_contribution"
            className="mt-1 text-base font-semibold break-words text-fg tabular-nums"
          >
            {pacing.averageContributionVnd !== null ? formatVnd(pacing.averageContributionVnd) : "—"}
          </dd>
        </div>
        <div className="min-w-0">
          <dt className="text-sm text-muted">Tốc độ hiện tại{windowSuffix}</dt>
          <dd
            data-pacing-metric="daily_run_rate"
            className="mt-1 text-base font-semibold break-words text-fg tabular-nums"
          >
            {pacing.dailyRunRateVnd !== null ? `${formatVnd(pacing.dailyRunRateVnd)}/ngày` : "—"}
          </dd>
        </div>
        <div className="min-w-0">
          <dt className="text-sm text-muted">Còn thiếu đến mục tiêu</dt>
          <dd
            data-pacing-metric="remaining_vnd"
            className={clsx(
              "mt-1 text-base font-semibold break-words tabular-nums",
              pacing.kind === "reached" ? "text-primary" : "text-fg"
            )}
          >
            {formatVnd(pacing.remainingVnd)}
          </dd>
        </div>
        <div className="min-w-0">
          <dt className="text-sm text-muted">Cần đạt mỗi ngày</dt>
          <dd
            data-pacing-metric="required_daily_vnd"
            className={clsx(
              "mt-1 text-base font-semibold break-words tabular-nums",
              pacing.kind === "reached"
                ? "text-primary"
                : pacing.pacingStatus === "needs_push"
                  ? "text-warning"
                  : "text-fg"
            )}
          >
            {pacing.kind === "reached"
              ? "Đã hoàn thành"
              : pacing.requiredDailyVnd !== null
                ? `${formatVnd(pacing.requiredDailyVnd)}/ngày`
                : "—"}
          </dd>
        </div>
      </dl>

      <p className="max-w-[68ch] text-sm text-muted">{takeaway}</p>

      {pacing.kind === "active" && pacing.pacingStatus === "needs_push" && (
        <div>
          <Link
            href={organizerLaunchKitHref(campaignId)}
            data-pacing-launch-kit-cta
            className="inline-flex min-h-11 items-center text-sm link"
          >
            Mở bộ công cụ lan tỏa →
          </Link>
        </div>
      )}
    </section>
  )
}

function AmbassadorImpactSection({
  impact,
  error,
  contributionUnit,
  className,
}: {
  impact: AmbassadorImpactSummary | null
  error: boolean
  contributionUnit: string
  className?: string
}) {
  return (
    <section
      aria-labelledby="analytics-ambassadors-heading"
      data-section="ambassador-impact"
      className={clsx("min-w-0 space-y-4", className)}
    >
      <h3 id="analytics-ambassadors-heading" className="text-h3">
        Đại sứ lan tỏa
      </h3>

      {error || !impact ? (
        <p className="text-sm text-muted">
          Tạm thời không tải được số liệu đại sứ lan tỏa. Số liệu thống kê chính vẫn hiển thị bình thường.
        </p>
      ) : impact.rows.length === 0 ? (
        <p className="text-sm text-muted">Chưa có đại sứ công khai nào ghi nhận {contributionUnit} xác nhận.</p>
      ) : (
        <div className="space-y-4">
          <p className="text-sm text-muted tabular-nums" data-ambassador-summary>
            {impact.rows.length >= AMBASSADOR_LEADERBOARD_DEFAULT_LIMIT
              ? `Tổng từ top ${impact.rows.length} đại sứ công khai:`
              : "Tổng từ đại sứ công khai:"}{" "}
            <span className="font-semibold text-fg">{formatVnd(impact.totalMatchedVnd)}</span> (
            {formatCount(impact.totalMatchedCount)} {contributionUnit}
            {impact.totalSharePercent !== null ? ` · ${formatSharePercent(impact.totalSharePercent)} tổng gây quỹ` : ""}
            )
          </p>
          <ol className="space-y-4">
            {impact.rows.map((row, index) => {
              const barPercent =
                row.sharePercent !== null && row.sharePercent > 0 ? Math.max(1, Math.round(row.sharePercent)) : 0
              return (
                <li key={row.refCode} className="space-y-2">
                  <div className="flex items-baseline justify-between gap-3 text-sm">
                    <span className="min-w-0 font-medium break-words text-fg">
                      <span className="mr-2 text-muted tabular-nums">#{index + 1}</span>
                      {row.displayName}
                    </span>
                    <span className="shrink-0 font-semibold text-primary tabular-nums">
                      {formatVnd(row.matchedTotalVnd)}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 text-sm text-muted tabular-nums">
                    <span>
                      {formatCount(row.matchedCount)} {contributionUnit}
                    </span>
                    <span>
                      {row.sharePercent !== null ? `${formatSharePercent(row.sharePercent)} tổng gây quỹ` : "—"}
                    </span>
                  </div>
                  {row.sharePercent !== null && (
                    <ProgressBar
                      percent={barPercent}
                      size="sm"
                      label={`Tỉ trọng gây quỹ từ đại sứ ${row.displayName}`}
                    />
                  )}
                </li>
              )
            })}
          </ol>
        </div>
      )}

      <p className="border-t border-border pt-4 text-sm text-muted">
        Chỉ hiển thị tối đa {AMBASSADOR_LEADERBOARD_DEFAULT_LIMIT} đại sứ dẫn đầu đồng ý công khai trên bảng xếp hạng;
        số liệu tính lũy kế toàn chiến dịch, không bao gồm thông tin cá nhân người ủng hộ.
      </p>
    </section>
  )
}

function DailyBarChart({
  daily,
  days,
  contributionLabel,
}: {
  daily: readonly AnalyticsDailyPoint[]
  days: AnalyticsPeriod
  contributionLabel: string
}) {
  const maxViews = daily.reduce((max, point) => Math.max(max, point.views), 0)
  const peakDay = maxViews > 0 ? daily.find((point) => point.views === maxViews) : null
  const firstDate = daily[0]?.date
  const midDate = daily.length > 2 ? daily[Math.floor((daily.length - 1) / 2)]?.date : undefined
  const lastDate = daily.length > 1 ? daily[daily.length - 1]?.date : undefined

  const chartSummary = peakDay
    ? `Biểu đồ lượt xem trong ${days} ngày, cao nhất ${formatCount(peakDay.views)} lượt xem vào ngày ${formatAnalyticsDate(peakDay.date)}.`
    : `Biểu đồ lượt xem trong ${days} ngày, chưa có lượt xem nào.`

  const barGapClass = days <= 7 ? "gap-2" : days <= 30 ? "gap-1" : "gap-px"

  return (
    <section aria-labelledby="analytics-trend-heading" className="min-w-0 space-y-4">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h3 id="analytics-trend-heading" className="text-h3">
          Lượt xem theo ngày
        </h3>
        {peakDay && (
          <p className="text-sm text-muted tabular-nums">
            Cao nhất: <span className="font-semibold text-fg">{formatCount(peakDay.views)}</span> (
            {formatAnalyticsShortDate(peakDay.date)})
          </p>
        )}
      </div>

      {daily.length === 0 || maxViews === 0 ? (
        <p className="text-sm text-muted">Chưa có lượt xem nào trong {days} ngày qua.</p>
      ) : (
        <div className="space-y-2">
          <div
            role="img"
            aria-label={chartSummary}
            className={clsx("flex h-40 w-full items-end border-b border-border pt-2", barGapClass)}
          >
            {daily.map((point) => {
              const heightPercent = point.views > 0 ? Math.max(4, Math.round((point.views / maxViews) * 100)) : 0
              const tooltip = `${formatAnalyticsDate(point.date)}: ${formatCount(point.views)} lượt xem · ${formatCount(point.share_clicks)} lượt chia sẻ · ${formatCount(point.contributions_count)} ${contributionLabel.toLowerCase()} (${formatVnd(point.contributions_amount)})`
              return (
                <div key={point.date} title={tooltip} className="flex h-full min-w-0 flex-1 items-end">
                  {point.views > 0 ? (
                    <span className="block w-full rounded-t bg-primary" style={{ height: `${heightPercent}%` }} />
                  ) : (
                    <span className="block h-0.5 w-full bg-border" />
                  )}
                </div>
              )
            })}
          </div>

          {firstDate && (
            <div className="flex items-center justify-between gap-2 text-sm text-muted tabular-nums">
              <span>{formatAnalyticsShortDate(firstDate)}</span>
              {midDate && <span>{formatAnalyticsShortDate(midDate)}</span>}
              {lastDate && <span>{formatAnalyticsShortDate(lastDate)}</span>}
            </div>
          )}
        </div>
      )}
    </section>
  )
}

function DailyRows({ rows, contributionLabel }: { rows: readonly AnalyticsDailyPoint[]; contributionLabel: string }) {
  return (
    <>
      {/* Narrow phones (<640px): stacked 2-line rows so 320px viewports never scroll sideways. */}
      <ol className="divide-y divide-border rounded-md border border-border sm:hidden">
        {rows.map((row) => (
          <li key={row.date} className="space-y-1 bg-raised px-4 py-3">
            <div className="flex items-baseline justify-between gap-3">
              <span className="font-semibold text-fg tabular-nums">{formatAnalyticsDate(row.date)}</span>
              <span className="font-semibold text-primary tabular-nums">
                {row.contributions_amount > 0 ? formatVnd(row.contributions_amount) : "0 ₫"}
              </span>
            </div>
            <p className="text-sm text-muted tabular-nums">
              {formatCount(row.views)} lượt xem · {formatCount(row.share_clicks)} chia sẻ ·{" "}
              {formatCount(row.contributions_count)} {contributionLabel.toLowerCase()}
            </p>
          </li>
        ))}
      </ol>

      {/* Tablet & desktop (>=640px): bank-statement-style tabular breakdown. */}
      <Table
        regionLabel="Bảng chi tiết hiệu quả chiến dịch theo ngày"
        wrapperClassName="hidden rounded-md border border-border sm:block"
        className="border-collapse"
      >
        <TableHeader>
          <TableRow className="hover:bg-surface">
            <TableHead>Ngày</TableHead>
            <TableHead numeric>Lượt xem</TableHead>
            <TableHead numeric>Chia sẻ</TableHead>
            <TableHead numeric>{contributionLabel}</TableHead>
            <TableHead numeric>Số tiền</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody className="bg-raised">
          {rows.map((row) => (
            <TableRow key={row.date}>
              <TableHead scope="row" className="align-top font-medium text-fg tabular-nums">
                {formatAnalyticsDate(row.date)}
              </TableHead>
              <TableCell numeric>{formatCount(row.views)}</TableCell>
              <TableCell numeric>{formatCount(row.share_clicks)}</TableCell>
              <TableCell numeric>{formatCount(row.contributions_count)}</TableCell>
              <TableCell numeric className="font-semibold">
                {formatVnd(row.contributions_amount)}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </>
  )
}

/**
 * Organizer analytics tab on `/quan-ly/chien-dich/[id]?tab=analytics` (DOS/Give#252, #409).
 * Server-rendered from `give.get_campaign_analytics`, `give.public_campaigns`, and
 * opt-in `give.campaign_ambassador_leaderboard`: zero JS required for period switching,
 * goal-pacing forecast, ambassador impact, or CSV download.
 */
export function AnalyticsTab({
  campaignId,
  campaignSlug,
  campaignType,
  campaignStatus,
  days,
  analytics,
  error,
  goalPacing,
  ambassadorImpact,
  ambassadorError = false,
}: AnalyticsTabProps) {
  const isGive = campaignType === "give"
  const halted = campaignStatus === "suspended" || campaignStatus === "cancelled"
  const preLaunch = !isPublicStatus(campaignStatus) && !halted
  const contributionLabel = isGive ? "Lượt ủng hộ" : "Lượt cam kết"
  const contributionUnit = contributionLabel.toLowerCase()
  const amountLabel = isGive ? "Tiền đã nhận" : "Tiền đã cam kết"
  const periodItems = ANALYTICS_PERIODS.map((period) => ({
    href: analyticsTabHref(campaignId, period),
    label: `${period} ngày`,
    current: period === days,
  }))
  const showExport = analytics !== null && !error && !preLaunch
  const exportHref = analyticsExportHref(campaignId, days)
  const exportFilename = analyticsExportFilename(campaignSlug ?? "chien-dich", days)

  const hasActivity =
    analytics !== null &&
    (analytics.totals.views > 0 ||
      analytics.totals.share_clicks > 0 ||
      analytics.totals.contributions_count > 0 ||
      analytics.totals.contributions_amount > 0)

  const showGoalPacing = !error && goalPacing != null && (goalPacing.kind === "active" || goalPacing.kind === "reached")
  const showAmbassadors = isPublicStatus(campaignStatus) && (ambassadorImpact != null || ambassadorError)

  const activeDaysDesc = analytics ? analytics.daily.toReversed().filter(isActiveDay) : []
  const recentActiveDays = activeDaysDesc.slice(0, VISIBLE_DAILY_ROWS)
  const olderActiveDays = activeDaysDesc.slice(VISIBLE_DAILY_ROWS)

  const emptyTitle = preLaunch ? "Chiến dịch chưa có số liệu thống kê" : `Chưa có dữ liệu trong ${days} ngày qua`
  const emptyDescription = preLaunch
    ? "Chiến dịch chưa hiển thị công khai. Lượt xem, nguồn truy cập và tỉ lệ chuyển đổi sẽ xuất hiện khi chiến dịch mở gây quỹ."
    : campaignStatus === "suspended"
      ? "Chiến dịch đang tạm dừng nên không ghi nhận lượt xem mới trong khoảng thời gian này."
      : campaignStatus === "cancelled"
        ? "Chiến dịch đã hủy nên không ghi nhận lượt xem mới trong khoảng thời gian này."
        : `Chưa ghi nhận lượt xem, lượt chia sẻ hay ${contributionUnit} nào trong khoảng thời gian này.`

  return (
    <section aria-labelledby="analytics-heading" className="min-w-0 space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0 space-y-2">
          <h2 id="analytics-heading" className="text-h2">
            Thống kê hiệu quả
          </h2>
          {analytics && analytics.start_date && analytics.end_date ? (
            <p className="text-sm text-muted tabular-nums">
              Từ {formatAnalyticsDate(analytics.start_date)} đến {formatAnalyticsDate(analytics.end_date)} (giờ Việt
              Nam)
            </p>
          ) : (
            <p className="text-sm text-muted">Số liệu theo ngày trong {days} ngày gần nhất (giờ Việt Nam).</p>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <SegmentedNav label="Khoảng thời gian thống kê" items={periodItems} />
          {showExport && (
            <a
              href={exportHref}
              download={exportFilename}
              className={buttonClass({ variant: "secondary", size: "sm" })}
            >
              <DownloadIcon width={20} height={20} aria-hidden />
              <span>Tải CSV</span>
            </a>
          )}
        </div>
      </div>

      {error ? (
        <Callout tone="danger" title="Không tải được số liệu thống kê">
          <p>{error}</p>
        </Callout>
      ) : (
        <>
          {showGoalPacing && <GoalPacingCard campaignId={campaignId} pacing={goalPacing} type={campaignType} />}

          {!analytics || !hasActivity ? (
            <>
              <EmptyState icon={<EyeIcon width={40} height={40} />} title={emptyTitle}>
                {emptyDescription}
              </EmptyState>
              {showAmbassadors && (ambassadorError || (ambassadorImpact && ambassadorImpact.rows.length > 0)) && (
                <AmbassadorImpactSection
                  impact={ambassadorImpact ?? null}
                  error={ambassadorError}
                  contributionUnit={contributionUnit}
                  className="border-t border-border pt-8"
                />
              )}
            </>
          ) : (
            <>
              <div className="space-y-3">
                <dl
                  aria-label="Chỉ số tổng quan"
                  className="grid grid-cols-2 gap-px overflow-hidden rounded-md border border-border bg-border sm:grid-cols-6 lg:grid-cols-5"
                >
                  <div className="min-w-0 bg-raised p-4 sm:col-span-2 lg:col-span-1">
                    <dt className="text-sm text-muted">Lượt xem</dt>
                    <dd data-metric="views" className="mt-1 text-lg font-bold break-words text-fg tabular-nums">
                      {formatCount(analytics.totals.views)}
                    </dd>
                  </div>
                  <div className="min-w-0 bg-raised p-4 sm:col-span-2 lg:col-span-1">
                    <dt className="text-sm text-muted">Lượt chia sẻ</dt>
                    <dd data-metric="share_clicks" className="mt-1 text-lg font-bold break-words text-fg tabular-nums">
                      {formatCount(analytics.totals.share_clicks)}
                    </dd>
                  </div>
                  <div className="min-w-0 bg-raised p-4 sm:col-span-2 lg:col-span-1">
                    <dt className="text-sm text-muted">Tỉ lệ chuyển đổi</dt>
                    <dd
                      data-metric="conversion_rate"
                      className="mt-1 text-lg font-bold break-words text-fg tabular-nums"
                    >
                      {formatConversionRate(analytics.totals.conversion_rate, analytics.totals.views)}
                    </dd>
                  </div>
                  <div className="min-w-0 bg-raised p-4 sm:col-span-3 lg:col-span-1">
                    <dt className="text-sm text-muted">{contributionLabel}</dt>
                    <dd
                      data-metric="contributions_count"
                      className="mt-1 text-lg font-bold break-words text-fg tabular-nums"
                    >
                      {formatCount(analytics.totals.contributions_count)}
                    </dd>
                  </div>
                  <div className="col-span-2 min-w-0 bg-raised p-4 sm:col-span-3 lg:col-span-1">
                    <dt className="text-sm text-muted">{amountLabel}</dt>
                    <dd
                      data-metric="contributions_amount"
                      className="mt-1 text-lg font-bold break-words text-primary tabular-nums"
                    >
                      {formatVnd(analytics.totals.contributions_amount)}
                    </dd>
                  </div>
                </dl>
                <p className="max-w-[68ch] text-sm text-muted">
                  Tỉ lệ chuyển đổi = {contributionUnit} / lượt xem trong {days} ngày qua.{" "}
                  {isGive
                    ? "Số lượt ủng hộ và số tiền được tổng hợp trực tiếp từ sổ cái sao kê."
                    : "Số lượt cam kết và số tiền được tổng hợp trực tiếp từ sổ cái, không tính cam kết đã hủy."}
                </p>
              </div>

              {/* Detail-page 8/4 split (DESIGN.md 2.2): trend & daily breakdown on the left, referrers & ambassadors on the right. */}
              <div className="space-y-12 border-t border-border pt-8 lg:grid lg:grid-cols-12 lg:space-y-0 lg:gap-x-6">
                <div className="min-w-0 space-y-12 lg:col-span-8">
                  <DailyBarChart daily={analytics.daily} days={days} contributionLabel={contributionLabel} />

                  <section aria-labelledby="analytics-daily-heading" className="min-w-0 space-y-4">
                    <h3 id="analytics-daily-heading" className="text-h3">
                      Chi tiết theo ngày
                    </h3>
                    {recentActiveDays.length === 0 ? (
                      <p className="text-sm text-muted">Chưa có hoạt động theo ngày trong khoảng thời gian này.</p>
                    ) : (
                      <div className="space-y-4">
                        <DailyRows rows={recentActiveDays} contributionLabel={contributionLabel} />
                        {olderActiveDays.length > 0 && (
                          <details className="group space-y-4">
                            <summary className="inline-flex min-h-11 cursor-pointer list-none items-center gap-1 link [&::-webkit-details-marker]:hidden">
                              Xem thêm {olderActiveDays.length} ngày trước đó
                              <ChevronDownIcon width={20} height={20} className="group-open:rotate-180" />
                            </summary>
                            <DailyRows rows={olderActiveDays} contributionLabel={contributionLabel} />
                          </details>
                        )}
                      </div>
                    )}
                  </section>
                </div>

                <div className="min-w-0 space-y-8 lg:col-span-4">
                  <aside aria-labelledby="analytics-referrers-heading" className="min-w-0 space-y-6">
                    <h3 id="analytics-referrers-heading" className="text-h3">
                      Nguồn truy cập
                    </h3>
                    {analytics.referrers.length === 0 ? (
                      <p className="text-sm text-muted">Chưa có dữ liệu nguồn truy cập trong khoảng thời gian này.</p>
                    ) : (
                      <ol className="space-y-4">
                        {analytics.referrers.map((row) => {
                          const exactPercent =
                            analytics.totals.views > 0 ? (row.views / analytics.totals.views) * 100 : 0
                          const sharePercent = exactPercent > 0 ? Math.max(1, Math.round(exactPercent)) : 0
                          const shareLabel =
                            exactPercent > 0 && exactPercent < 1 ? "< 1%" : `${Math.round(exactPercent)}%`
                          const label = referrerLabel(row.bucket)
                          return (
                            <li key={row.bucket} className="space-y-2">
                              <div className="flex items-baseline justify-between gap-3 text-sm">
                                <span className="font-medium text-fg">{label}</span>
                                <span className="shrink-0 text-muted tabular-nums">
                                  <span className="font-semibold text-fg">{formatCount(row.views)}</span> ({shareLabel})
                                </span>
                              </div>
                              <ProgressBar percent={sharePercent} size="sm" label={`Tỉ lệ lượt xem từ ${label}`} />
                            </li>
                          )
                        })}
                      </ol>
                    )}

                    <p className="border-t border-border pt-4 text-sm text-muted">
                      Give chỉ ghi nhận tổng lượt xem theo ngày và nhóm nguồn truy cập, không lưu địa chỉ IP hay danh
                      tính người xem.
                    </p>
                  </aside>

                  {showAmbassadors && (
                    <AmbassadorImpactSection
                      impact={ambassadorImpact ?? null}
                      error={ambassadorError}
                      contributionUnit={contributionUnit}
                      className="border-t border-border pt-8"
                    />
                  )}
                </div>
              </div>
            </>
          )}
        </>
      )}
    </section>
  )
}
