import clsx from "clsx"

import { ShieldIcon } from "@/components/ui/icons"
import { InfoTip } from "@/components/ui/InfoTip"
import { formatVnd } from "@/lib/format"
import { ORGANIZER_SCORECARD_CAMPAIGN_LIMIT, type OrganizerScorecard } from "@/lib/organizer-scorecard"

/**
 * 3-Second Organizer Transparency Scorecard for `/u/[handle]` (DOS/Give#359).
 *
 * Summarizes an organizer's verified public track record in a single flat
 * `card` strip (DESIGN.md sections 1, 2.4, 3, 4, 5, 9 — no nested boxes,
 * semantic tokens only, tabular figures, `min-w-0` on every grid cell).
 */
export function OrganizerTransparencyScorecard({
  scorecard,
  className,
}: {
  scorecard: OrganizerScorecard
  className?: string
}) {
  const hasPublicCampaigns = scorecard.publicCampaignCount > 0
  const hasNonVnd = scorecard.excludedNonVndCampaignCount > 0
  const vndCampaignCount = Math.max(0, scorecard.publicCampaignCount - scorecard.excludedNonVndCampaignCount)
  const explainedPercent = scorecard.disbursementsExplainedPercent
  const hasUnexplained = scorecard.totalUnexplainedOutCount > 0

  const subtitle = hasPublicCampaigns
    ? "Tổng hợp tự động từ các chiến dịch công khai và sao kê tài khoản đã ghi nhận."
    : "Chưa có chiến dịch nào mở gây quỹ. Số liệu minh bạch sẽ tự cập nhật từ sao kê khi chiến dịch bắt đầu."

  const raisedHelper = !hasPublicCampaigns
    ? "Chưa có chiến dịch mở gây quỹ"
    : hasNonVnd
      ? vndCampaignCount > 0
        ? `từ ${vndCampaignCount} chiến dịch VND`
        : "Chưa có chiến dịch VND"
      : `từ ${scorecard.publicCampaignCount} chiến dịch công khai`

  const completedHelper =
    scorecard.completedCampaignCount > 0
      ? "đạt mục tiêu hoặc đã kết thúc"
      : scorecard.liveCampaignCount > 0
        ? `${scorecard.liveCampaignCount} chiến dịch đang gây quỹ`
        : "Chưa có chiến dịch hoàn thành"

  const explainedValueClass =
    explainedPercent === null ? "text-muted" : explainedPercent === 100 ? "text-primary" : "text-warning"

  const noDisbursementHelper = hasNonVnd && vndCampaignCount === 0 ? "Chưa có chiến dịch VND" : "Chưa có khoản chi"

  const impactHelper = scorecard.publishedImpactReportCount > 0 ? "báo cáo đã công bố" : "Chưa công bố báo cáo"

  const scopeNotes: string[] = []
  if (scorecard.isTruncated) {
    scopeNotes.push(`Đang tổng hợp từ ${ORGANIZER_SCORECARD_CAMPAIGN_LIMIT} chiến dịch công khai gần nhất.`)
  }
  if (hasNonVnd) {
    scopeNotes.push(
      `Chỉ tổng hợp số liệu tài chính bằng VND (${scorecard.excludedNonVndCampaignCount} chiến dịch dùng đơn vị tiền khác không cộng vào tổng VND).`
    )
  }

  return (
    <section
      aria-labelledby="organizer-scorecard-heading"
      data-organizer-scorecard
      className={clsx("min-w-0 card p-4 sm:p-6", className)}
    >
      <div className="flex items-start gap-3">
        <span className="inline-flex size-10 shrink-0 items-center justify-center rounded bg-primary-soft text-primary">
          <ShieldIcon width={20} height={20} />
        </span>
        <div className="min-w-0">
          <h2 id="organizer-scorecard-heading" className="text-h3">
            Hồ sơ minh bạch
          </h2>
          <p className="mt-1 max-w-[68ch] text-sm text-muted">{subtitle}</p>
        </div>
      </div>

      <dl className="mt-4 grid grid-cols-1 gap-4 border-t border-border pt-4 sm:grid-cols-2 lg:grid-cols-4 lg:gap-6">
        <div className="min-w-0">
          <dt className="text-sm font-medium text-muted">Tổng tiền đã nhận qua sao kê</dt>
          <dd
            className="mt-1 text-h2 font-bold break-words text-fg tabular-nums"
            data-scorecard-metric="verified-raised"
          >
            {formatVnd(scorecard.totalVerifiedRaisedVnd)}
          </dd>
          <dd className="mt-1 text-sm text-muted">{raisedHelper}</dd>
        </div>

        <div className="min-w-0">
          <dt className="text-sm font-medium text-muted">Chiến dịch đã hoàn thành</dt>
          <dd className="mt-1 text-h2 font-bold text-fg tabular-nums" data-scorecard-metric="completed-campaigns">
            {scorecard.completedCampaignCount}
          </dd>
          <dd className="mt-1 text-sm text-muted">{completedHelper}</dd>
        </div>

        <div className="min-w-0">
          <dt className="flex items-center gap-1.5 text-sm font-medium text-muted">
            <span>Tỷ lệ chi đã giải trình</span>
            <InfoTip
              id="scorecard-disbursements-explained-info"
              label="Giải thích Tỷ lệ chi đã giải trình"
              variant="info"
              className="shrink-0"
            >
              <strong className="font-semibold text-fg">Tỷ lệ chi đã giải trình</strong> là phần trăm số tiền đã rút từ
              tài khoản chiến dịch có kèm chứng từ, hoá đơn hoặc ghi chú công khai trên sao kê. Chỉ đạt mức tối đa khi
              không còn khoản chi nào chưa giải trình.
            </InfoTip>
          </dt>
          <dd
            className={clsx("mt-1 text-h2 font-bold tabular-nums", explainedValueClass)}
            data-scorecard-metric="disbursements-explained"
          >
            {explainedPercent !== null ? `${explainedPercent}%` : "—"}
          </dd>
          {explainedPercent === null ? (
            <dd className="mt-1 text-sm text-muted">{noDisbursementHelper}</dd>
          ) : hasUnexplained ? (
            <dd className="mt-1 text-sm font-medium text-warning">
              Còn {scorecard.totalUnexplainedOutCount} khoản chưa giải trình
            </dd>
          ) : explainedPercent < 100 ? (
            <dd className="mt-1 text-sm text-muted tabular-nums">
              Đã giải trình {formatVnd(scorecard.totalExplainedOutVnd)} / {formatVnd(scorecard.totalDisbursedVnd)}
            </dd>
          ) : (
            <dd className="mt-1 text-sm text-muted tabular-nums">
              Đã giải trình {formatVnd(scorecard.totalExplainedOutVnd)}
            </dd>
          )}
        </div>

        <div className="min-w-0">
          <dt className="text-sm font-medium text-muted">Báo cáo tổng kết</dt>
          <dd className="mt-1 text-h2 font-bold text-fg tabular-nums" data-scorecard-metric="impact-reports">
            {scorecard.publishedImpactReportCount}
          </dd>
          <dd className="mt-1 text-sm text-muted">{impactHelper}</dd>
        </div>
      </dl>

      {scopeNotes.length > 0 && (
        <p className="mt-4 border-t border-border pt-3 text-sm text-muted">{scopeNotes.join(" ")}</p>
      )}
    </section>
  )
}
