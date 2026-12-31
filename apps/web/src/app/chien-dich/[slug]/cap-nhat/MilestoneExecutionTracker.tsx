import clsx from "clsx"
import Link from "next/link"

import { ProgressBar } from "@/components/ProgressBar"
import { Badge, type BadgeTone } from "@/components/ui/Badge"
import { CheckIcon, FlagIcon, LedgerIcon } from "@/components/ui/icons"
import type {
  HubMoneySummary,
  MilestoneExecutionItem,
  MilestoneExecutionState,
  MilestoneRoadmapSummary,
} from "@/lib/campaign-updates-hub"
import { formatVnd } from "@/lib/format"

const COUNT = new Intl.NumberFormat("vi-VN")

const STATE_BADGE: Record<MilestoneExecutionState, { label: string; tone: BadgeTone } | null> = {
  disbursed: { label: "Đã giải ngân", tone: "brand" },
  reached: { label: "Đã đạt mốc", tone: "brand" },
  in_progress: { label: "Mốc kế tiếp", tone: "info" },
  upcoming: { label: "Chưa đạt", tone: "neutral" },
  prelaunch: null,
  unavailable: null,
}

function formatMilestoneTarget(amount: number, isVnd: boolean, asset: string): string {
  return isVnd ? formatVnd(amount) : `${COUNT.format(amount)} ${asset}`
}

export interface MilestoneExecutionTrackerProps {
  milestones: readonly MilestoneExecutionItem[]
  summary: MilestoneRoadmapSummary
  money: HubMoneySummary
  statementPath: string | null
  showProgressBar?: boolean
}

/**
 * Public Milestone Execution Roadmap on `/chien-dich/[slug]/cap-nhat` (DOS/Give#457).
 *
 * Security & honesty invariants:
 * - On pre-launch (`approved`) campaigns, masks all raised/disbursed/progress figures.
 * - When money totals are unavailable or non-VND, hides progress bars cleanly
 *   rather than fabricating `0 ₫` or labeling non-VND amounts as `₫`.
 * - Displays `unlockNote` ONLY when `milestone.reached === true`.
 */
export function MilestoneExecutionTracker({
  milestones,
  summary,
  money,
  statementPath,
  showProgressBar = true,
}: MilestoneExecutionTrackerProps) {
  return (
    <section
      id="lo-trinh-moc"
      aria-labelledby="milestone-roadmap-heading"
      className="card p-4 sm:p-6"
      data-milestone-roadmap
    >
      <div className="flex min-w-0 flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <FlagIcon width={20} height={20} className="shrink-0 text-primary" />
            <h2 id="milestone-roadmap-heading" className="text-h2">
              Lộ trình các mốc mục tiêu
            </h2>
            {milestones.length > 0 && (
              <Badge tone="neutral" className="tabular-nums">
                {COUNT.format(milestones.length)} mốc
              </Badge>
            )}
          </div>
          <p className="mt-1 text-sm text-muted">
            Tiến độ mở khóa từng mốc được tính trực tiếp từ tổng thu công khai trên sao kê, không tự đánh dấu thủ công.
          </p>
        </div>

        {money.showMoneyProgress && summary.reachedCount !== null && milestones.length > 0 && (
          <div className="flex min-w-0 flex-wrap items-center gap-2" data-milestone-summary-badges>
            <Badge tone={summary.reachedCount === summary.totalCount ? "brand" : "info"} size="md" wrap>
              Đã đạt {COUNT.format(summary.reachedCount)} / {COUNT.format(summary.totalCount)} mốc
            </Badge>
            {summary.disbursedMilestonesCount !== null && summary.disbursedMilestonesCount > 0 && (
              <Badge tone="brand" size="md" wrap>
                {COUNT.format(summary.disbursedMilestonesCount)} mốc đã giải ngân
              </Badge>
            )}
          </div>
        )}
      </div>

      {money.status === "prelaunch" && milestones.length > 0 && (
        <div role="note" data-milestone-prelaunch-note className="mt-4 rounded-md bg-surface p-3 text-sm text-muted">
          Chiến dịch đang ở giai đoạn sắp ra mắt — tiến độ mở khóa theo số tiền và lịch sử giải ngân từng mốc sẽ hiển
          thị ngay khi mở gây quỹ.
        </div>
      )}

      {money.status === "unavailable" && milestones.length > 0 && (
        <div role="note" data-milestone-unavailable-note className="mt-4 rounded-md bg-surface p-3 text-sm text-muted">
          Chưa tải được tổng thu chi công khai lúc này nên tạm ẩn thanh tiến độ theo từng mốc thay vì hiển thị số liệu
          chưa đầy đủ.
        </div>
      )}

      {money.status === "non_vnd" && milestones.length > 0 && (
        <div role="note" data-milestone-nonvnd-note className="mt-4 rounded-md bg-surface p-3 text-sm text-muted">
          Chiến dịch dùng đơn vị tiền tệ <span className="font-semibold text-fg">{money.asset}</span> (không phải VND),
          nên thanh tiến độ quy đổi VND được ẩn để đảm bảo tính chính xác.
        </div>
      )}

      {milestones.length === 0 ? (
        <p className="mt-4 text-sm text-muted" data-milestone-empty>
          Chiến dịch này chưa thiết lập mốc mục tiêu riêng.
        </p>
      ) : (
        <ol className="mt-6 space-y-4">
          {milestones.map((milestone) => {
            const badge = STATE_BADGE[milestone.executionState]
            const isComplete = milestone.reached

            return (
              <li
                key={milestone.id}
                data-milestone-item={milestone.id}
                data-milestone-state={milestone.executionState}
                className={clsx(
                  "rounded-md border p-4 transition-colors duration-150 motion-reduce:transition-none",
                  isComplete ? "border-primary/40 bg-primary-soft/20" : "border-border bg-bg"
                )}
              >
                <div className="flex items-start gap-3">
                  <span
                    className={clsx(
                      "mt-0.5 inline-flex size-7 shrink-0 items-center justify-center rounded text-xs font-bold tabular-nums",
                      isComplete ? "bg-primary text-primary-fg" : "bg-surface text-muted ring-1 ring-border"
                    )}
                    aria-hidden
                  >
                    {isComplete ? <CheckIcon width={14} height={14} /> : milestone.stepNumber}
                  </span>

                  <div className="min-w-0 flex-1 space-y-2">
                    <div className="flex min-w-0 flex-wrap items-start justify-between gap-2">
                      <div className="flex min-w-0 flex-wrap items-center gap-2">
                        <h3 className="min-w-0 text-base font-semibold break-words text-fg">{milestone.title}</h3>
                        {badge && (
                          <Badge tone={badge.tone} wrap>
                            {badge.label}
                          </Badge>
                        )}
                      </div>
                      <span className="text-sm font-semibold text-fg tabular-nums">
                        {formatMilestoneTarget(milestone.targetAmount, milestone.isVnd, milestone.asset)}
                      </span>
                    </div>

                    {milestone.description && (
                      <p className="text-sm break-words whitespace-pre-line text-muted">{milestone.description}</p>
                    )}

                    {money.showMoneyProgress &&
                      milestone.fundingPercent !== null &&
                      (showProgressBar || milestone.reached || milestone.remainingToUnlockVnd !== null) && (
                        <div className="space-y-1.5 pt-1" data-milestone-progress={milestone.id}>
                          {showProgressBar && (
                            <ProgressBar
                              percent={milestone.fundingPercent}
                              size="sm"
                              label={`Tiến độ mở khóa mốc ${milestone.title}`}
                            />
                          )}
                          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted tabular-nums">
                            {showProgressBar && (
                              <span className="font-medium text-fg">{milestone.fundingPercent}% mục tiêu mốc</span>
                            )}
                            {milestone.reached ? (
                              <span className="text-primary">Đã đạt ngưỡng mở khóa</span>
                            ) : milestone.remainingToUnlockVnd !== null ? (
                              <span>Còn thiếu {formatVnd(milestone.remainingToUnlockVnd)}</span>
                            ) : null}
                          </div>
                        </div>
                      )}

                    {milestone.reached && milestone.unlockNote && (
                      <p
                        data-milestone-unlock-note={milestone.id}
                        className="rounded bg-surface px-3 py-2 text-sm break-words whitespace-pre-line text-fg"
                      >
                        <span className="font-medium">Khi đạt mốc: </span>
                        {milestone.unlockNote}
                      </p>
                    )}

                    {money.showMoneyProgress && milestone.disbursementCount !== null && (
                      <div
                        data-milestone-disbursement={milestone.id}
                        className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded bg-surface px-3 py-2 text-sm text-muted"
                      >
                        {milestone.disbursementCount > 0 && milestone.disbursedVnd !== null ? (
                          <>
                            <span className="font-semibold text-fg tabular-nums">
                              Đã giải ngân {formatVnd(milestone.disbursedVnd)}
                            </span>
                            {milestone.disbursedTargetPercent !== null && (
                              <span className="tabular-nums">({milestone.disbursedTargetPercent}% mốc)</span>
                            )}
                            <span className="tabular-nums">{COUNT.format(milestone.disbursementCount)} khoản chi</span>
                            {milestone.evidenceCount !== null && (
                              <span className="tabular-nums">
                                {COUNT.format(milestone.evidenceCount)} chứng từ công khai
                              </span>
                            )}
                            {statementPath && (
                              <Link
                                href={statementPath}
                                className="inline-flex items-center gap-1 font-medium text-primary hover:underline"
                              >
                                <LedgerIcon width={14} height={14} />
                                <span>Xem sao kê</span>
                              </Link>
                            )}
                          </>
                        ) : (
                          <span>Chưa có khoản chi nào gắn với mốc này.</span>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              </li>
            )
          })}
        </ol>
      )}
    </section>
  )
}
