import clsx from "clsx"
import Link from "next/link"

import { formatVnd } from "@/lib/format"
import { statementHref, type DisbursementCategory, type StatementFilter } from "@/lib/statement"
import { computeSharePercent, type BreakdownTone, type DisbursementBreakdown } from "@/lib/statement-breakdown"

const COUNT = new Intl.NumberFormat("vi-VN")

export interface DisbursementBreakdownCardProps {
  slug: string
  breakdown: DisbursementBreakdown
  activeFilter?: StatementFilter
  activeCategory?: DisbursementCategory | null
  activeMilestone?: string | null
  className?: string
}

function formatSharePercent(amountVnd: number, sharePercent: number): string {
  if (amountVnd <= 0) return "0%"
  if (sharePercent === 0) return "<1%"
  return `${sharePercent}%`
}

function barWidthPercent(amountVnd: number, sharePercent: number): number {
  if (amountVnd <= 0) return 0
  return Math.min(100, Math.max(1, sharePercent))
}

function barToneClass(tone: BreakdownTone): string {
  if (tone === "warning") return "bg-warning"
  if (tone === "neutral") return "bg-muted"
  return "bg-primary"
}

/**
 * Editorial disbursement breakdown & milestone allocation card for
 * `/campaigns/[slug]/statement` (DOS/Give#393).
 *
 * Follows DESIGN.md strictly:
 * - Single flat `card` (no nested cards/bordered chips), semantic tokens only
 *   (never palette classes, never `accent` which is reserved for "Dự án sáng tạo").
 * - Tabular numbers on every money amount, transaction count, and percentage.
 * - `>= 44px` (`min-h-11`) click-to-filter link rows into `?filter=out&category=...`,
 *   `?filter=out&milestone=...`, and `?filter=unexplained` with inset keyboard focus rings.
 * - Honest truncation banner when bounded pagination reaches `maxRows`, clean
 *   zero-disbursement state, responsive `min-w-0` wrapping, and print-exact bars.
 */
export function DisbursementBreakdownCard({
  slug,
  breakdown,
  activeFilter = "all",
  activeCategory = null,
  activeMilestone = null,
  className,
}: DisbursementBreakdownCardProps) {
  const hasDisbursements = breakdown.totalDisbursedVnd > 0
  const hasMilestones = breakdown.milestones.length > 0
  const isDisbursementFilter = activeFilter === "all" || activeFilter === "out"
  const normalizedActiveMilestone = activeMilestone?.trim().toLowerCase() ?? null

  const emptySubtitle = breakdown.isTruncated
    ? `Không có khoản chi VND nào trong ${COUNT.format(breakdown.scannedRowCount)} khoản tiền ra gần nhất.`
    : breakdown.excludedNonVndCount > 0
      ? "Chưa có khoản chi bằng VND nào được ghi nhận trên sao kê của chiến dịch."
      : "Chưa có khoản chi nào được ghi nhận trên sao kê của chiến dịch."

  const overviewSegments = hasDisbursements ? buildOverviewSegments(breakdown) : []

  const overviewAriaLabel = hasDisbursements ? buildOverviewAriaLabel(breakdown) : ""

  return (
    <section
      aria-labelledby="disbursement-breakdown-heading"
      data-disbursement-breakdown
      className={clsx("min-w-0 space-y-4 card p-4 sm:p-6", className)}
    >
      <div className="flex items-start gap-3">
        <span className="inline-flex size-10 shrink-0 items-center justify-center rounded bg-primary-soft text-primary">
          <svg
            viewBox="0 0 24 24"
            width={20}
            height={20}
            fill="none"
            stroke="currentColor"
            strokeWidth={1.5}
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden
            focusable="false"
          >
            <path d="M4 19h16" />
            <path d="M7 15v-4" />
            <path d="M12 15V6" />
            <path d="M17 15v-6" />
          </svg>
        </span>
        <div className="min-w-0">
          <h2 id="disbursement-breakdown-heading" className="text-h3">
            Phân bổ giải ngân
          </h2>
          {hasDisbursements ? (
            <p className="mt-1 max-w-[68ch] text-sm text-muted tabular-nums">
              Tổng {formatVnd(breakdown.totalDisbursedVnd)} qua {COUNT.format(breakdown.totalTransactionCount)} khoản
              chi. <span className="print:hidden">Chọn một mục bên dưới để lọc sao kê.</span>
            </p>
          ) : (
            <p className="mt-1 max-w-[68ch] text-sm text-muted tabular-nums">{emptySubtitle}</p>
          )}
        </div>
      </div>

      {breakdown.isTruncated && (
        <div role="note" data-breakdown-truncated className="rounded-md bg-warning-soft p-3 text-sm text-fg">
          <p className="font-semibold text-warning">Biểu đồ chưa đầy đủ</p>
          <p className="mt-1 tabular-nums">
            Đang tổng hợp từ {COUNT.format(breakdown.scannedRowCount)} khoản tiền ra gần nhất (giới hạn{" "}
            {COUNT.format(breakdown.maxRows)} dòng). Chiến dịch có nhiều giao dịch hơn nên tỷ lệ phân bổ dưới đây chưa
            đại diện cho toàn bộ sao kê.
          </p>
        </div>
      )}

      {!hasDisbursements ? (
        hasMilestones ? (
          <p className="border-t border-border pt-4 text-sm text-muted tabular-nums">
            Chiến dịch có {COUNT.format(breakdown.milestones.length)} mốc mục tiêu. Phân bổ theo mốc sẽ hiển thị khi có
            khoản chi được giải trình.
          </p>
        ) : null
      ) : (
        <>
          {overviewSegments.length > 0 && (
            <div className="border-t border-border pt-4">
              <svg
                role="img"
                aria-label={overviewAriaLabel}
                viewBox="0 0 100 8"
                preserveAspectRatio="none"
                className="block h-2 w-full overflow-hidden rounded bg-border [print-color-adjust:exact]"
              >
                {overviewSegments.map((segment) => (
                  <rect key={segment.key} x={segment.x} y={0} width={segment.width} height={8} fill={segment.fill} />
                ))}
              </svg>
            </div>
          )}

          {breakdown.categories.length > 0 && (
            <div className="min-w-0">
              <p id="breakdown-categories-heading" className="text-sm font-semibold text-fg">
                Theo danh mục chi
              </p>
              <ul aria-labelledby="breakdown-categories-heading" className="mt-2 space-y-1">
                {breakdown.categories.map((item) => {
                  const href =
                    item.category !== null
                      ? statementHref(slug, "out", 1, { category: item.category })
                      : item.key === "unexplained"
                        ? statementHref(slug, "unexplained")
                        : null
                  const isActive =
                    item.category !== null
                      ? isDisbursementFilter && activeCategory === item.category
                      : item.key === "unexplained"
                        ? activeFilter === "unexplained"
                        : false
                  const pctText = formatSharePercent(item.amountVnd, item.sharePercent)
                  const widthPct = barWidthPercent(item.amountVnd, item.sharePercent)

                  const rowContent = (
                    <>
                      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 text-sm">
                        <span
                          className={clsx(
                            "min-w-0 flex-1 font-medium break-words",
                            item.tone === "warning" ? "text-warning" : "text-fg"
                          )}
                        >
                          {item.label}
                        </span>
                        <span className="inline-flex max-w-full flex-wrap items-baseline justify-end gap-x-2 text-right tabular-nums">
                          <span className="font-semibold text-fg">{formatVnd(item.amountVnd)}</span>
                          <span className="text-muted">
                            {pctText} · {COUNT.format(item.transactionCount)} khoản
                          </span>
                        </span>
                      </div>
                      <div
                        aria-hidden="true"
                        className="mt-2 h-2 w-full overflow-hidden rounded bg-border [print-color-adjust:exact]"
                      >
                        <div
                          className={clsx("h-full rounded [print-color-adjust:exact]", barToneClass(item.tone))}
                          style={{ width: `${widthPct}%` }}
                        />
                      </div>
                    </>
                  )

                  if (!href) {
                    return (
                      <li key={item.key} data-breakdown-category={item.key} className="min-w-0">
                        <div className="-mx-2 flex min-h-11 flex-col justify-center rounded px-2 py-2">
                          {rowContent}
                        </div>
                      </li>
                    )
                  }

                  return (
                    <li key={item.key} data-breakdown-category={item.key} className="min-w-0">
                      <Link
                        href={href}
                        aria-current={isActive ? "true" : undefined}
                        className={clsx(
                          "-mx-2 flex min-h-11 flex-col justify-center rounded px-2 py-2 transition-colors duration-150 focus-visible:-outline-offset-2",
                          isActive
                            ? item.tone === "warning"
                              ? "bg-warning-soft"
                              : "bg-primary-soft"
                            : "hover:bg-surface"
                        )}
                      >
                        {rowContent}
                      </Link>
                    </li>
                  )
                })}
              </ul>
            </div>
          )}

          {hasMilestones && (
            <div className="min-w-0 border-t border-border pt-4">
              <p id="breakdown-milestones-heading" className="text-sm font-semibold text-fg">
                Theo mốc mục tiêu
              </p>
              <ul aria-labelledby="breakdown-milestones-heading" className="mt-2 space-y-1">
                {breakdown.milestones.map((item) => {
                  const href = statementHref(slug, "out", 1, { milestone: item.milestoneId })
                  const isActive = isDisbursementFilter && normalizedActiveMilestone === item.milestoneId.toLowerCase()
                  const pctText = formatSharePercent(item.amountVnd, item.sharePercent)
                  const widthPct = barWidthPercent(item.amountVnd, item.sharePercent)

                  return (
                    <li key={item.milestoneId} data-breakdown-milestone={item.milestoneId} className="min-w-0">
                      <Link
                        href={href}
                        aria-current={isActive ? "true" : undefined}
                        className={clsx(
                          "-mx-2 flex min-h-11 flex-col justify-center rounded px-2 py-2 transition-colors duration-150 focus-visible:-outline-offset-2",
                          isActive ? "bg-primary-soft" : "hover:bg-surface"
                        )}
                      >
                        <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 text-sm">
                          <span className="min-w-0 flex-1 font-medium break-words text-fg">{item.title}</span>
                          <span className="inline-flex max-w-full flex-wrap items-baseline justify-end gap-x-2 text-right tabular-nums">
                            <span className="font-semibold text-fg">{formatVnd(item.amountVnd)}</span>
                            <span className="text-muted">{pctText}</span>
                          </span>
                        </div>
                        <p className="mt-1 text-sm text-muted tabular-nums">
                          {item.transactionCount > 0
                            ? `${COUNT.format(item.transactionCount)} khoản chi`
                            : "Chưa có khoản chi gắn mốc này"}
                          {item.targetAmountVnd > 0 && (
                            <>
                              {" · "}Mục tiêu {formatVnd(item.targetAmountVnd)}
                              {item.targetPercent !== null && item.amountVnd > 0
                                ? ` (${formatSharePercent(item.amountVnd, item.targetPercent)})`
                                : ""}
                            </>
                          )}
                        </p>
                        <div
                          aria-hidden="true"
                          className="mt-2 h-2 w-full overflow-hidden rounded bg-border [print-color-adjust:exact]"
                        >
                          <div
                            className="h-full rounded bg-primary [print-color-adjust:exact]"
                            style={{ width: `${widthPct}%` }}
                          />
                        </div>
                      </Link>
                    </li>
                  )
                })}

                {breakdown.unassignedMilestoneVnd > 0 && (
                  <li data-breakdown-milestone="unassigned" className="min-w-0">
                    <div className="-mx-2 flex min-h-11 flex-col justify-center rounded px-2 py-2">
                      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 text-sm">
                        <span className="min-w-0 flex-1 font-medium break-words text-fg">Chưa gắn mốc mục tiêu</span>
                        <span className="inline-flex max-w-full flex-wrap items-baseline justify-end gap-x-2 text-right tabular-nums">
                          <span className="font-semibold text-fg">{formatVnd(breakdown.unassignedMilestoneVnd)}</span>
                          <span className="text-muted">
                            {formatSharePercent(
                              breakdown.unassignedMilestoneVnd,
                              breakdown.unassignedMilestoneSharePercent
                            )}
                          </span>
                        </span>
                      </div>
                      <p className="mt-1 text-sm text-muted tabular-nums">
                        {COUNT.format(breakdown.unassignedMilestoneCount)} khoản chi
                        {breakdown.unexplainedVnd > 0 ? " · gồm cả khoản chi chưa giải trình" : ""}
                      </p>
                      <div
                        aria-hidden="true"
                        className="mt-2 h-2 w-full overflow-hidden rounded bg-border [print-color-adjust:exact]"
                      >
                        <div
                          className="h-full rounded bg-muted [print-color-adjust:exact]"
                          style={{
                            width: `${barWidthPercent(
                              breakdown.unassignedMilestoneVnd,
                              breakdown.unassignedMilestoneSharePercent
                            )}%`,
                          }}
                        />
                      </div>
                    </div>
                  </li>
                )}
              </ul>
            </div>
          )}
        </>
      )}

      {breakdown.excludedNonVndCount > 0 && (
        <p className="border-t border-border pt-3 text-sm text-muted tabular-nums">
          Chỉ tổng hợp khoản chi bằng VND ({COUNT.format(breakdown.excludedNonVndCount)} giao dịch tiền ra dùng đơn vị
          tiền khác không cộng vào biểu đồ VND).
        </p>
      )}
    </section>
  )
}

interface OverviewSegment {
  key: string
  x: number
  width: number
  fill: string
}

function buildOverviewSegments(breakdown: DisbursementBreakdown): OverviewSegment[] {
  const total = breakdown.totalDisbursedVnd
  if (!(total > 0)) return []

  const raw: { key: string; amount: number; fill: string }[] = []
  if (breakdown.explainedVnd > 0) {
    raw.push({ key: "explained", amount: breakdown.explainedVnd, fill: "var(--primary)" })
  }
  if (breakdown.returnedBankFeeVnd > 0) {
    raw.push({ key: "returned_bank_fee", amount: breakdown.returnedBankFeeVnd, fill: "var(--text-muted)" })
  }
  if (breakdown.unexplainedVnd > 0) {
    raw.push({ key: "unexplained", amount: breakdown.unexplainedVnd, fill: "var(--warning)" })
  }
  if (raw.length === 0) return []

  const widths = raw.map((item) => Math.max(1, (item.amount / total) * 100))
  const widthSum = widths.reduce((sum, w) => sum + w, 0)
  if (widthSum > 100) {
    const excess = widthSum - 100
    let maxIdx = 0
    for (let i = 1; i < widths.length; i += 1) {
      if (widths[i] > widths[maxIdx]) maxIdx = i
    }
    widths[maxIdx] = Math.max(1, widths[maxIdx] - excess)
  }

  let cursor = 0
  return raw.map((item, idx) => {
    const isLast = idx === raw.length - 1
    const width = isLast ? Math.max(1, 100 - cursor) : widths[idx]
    const segment: OverviewSegment = { key: item.key, x: cursor, width, fill: item.fill }
    cursor += width
    return segment
  })
}

function buildOverviewAriaLabel(breakdown: DisbursementBreakdown): string {
  const total = breakdown.totalDisbursedVnd
  const parts: string[] = []
  if (breakdown.explainedVnd > 0) {
    const pct = formatSharePercent(breakdown.explainedVnd, computeSharePercent(breakdown.explainedVnd, total))
    parts.push(`${pct} đã giải trình (${formatVnd(breakdown.explainedVnd)})`)
  }
  if (breakdown.returnedBankFeeVnd > 0) {
    const pct = formatSharePercent(
      breakdown.returnedBankFeeVnd,
      computeSharePercent(breakdown.returnedBankFeeVnd, total)
    )
    parts.push(`${pct} phí ngân hàng giao dịch bị trả lại (${formatVnd(breakdown.returnedBankFeeVnd)})`)
  }
  if (breakdown.unexplainedVnd > 0) {
    const pct = formatSharePercent(breakdown.unexplainedVnd, computeSharePercent(breakdown.unexplainedVnd, total))
    parts.push(`${pct} chưa giải trình (${formatVnd(breakdown.unexplainedVnd)})`)
  }
  return `Biểu đồ tổng quan phân bổ giải ngân: ${parts.join(", ")}.`
}
