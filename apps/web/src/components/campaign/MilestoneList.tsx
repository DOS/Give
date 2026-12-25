import clsx from "clsx"
import Link from "next/link"

import { MilestonePushButton } from "@/components/campaign/MilestonePushButton"
import { ProgressBar } from "@/components/ProgressBar"
import { Badge } from "@/components/ui/Badge"
import { CheckIcon, LedgerIcon } from "@/components/ui/icons"
import type { Milestone } from "@/lib/campaigns"
import { formatVnd } from "@/lib/format"
import type { MilestoneRollup } from "@/lib/transparency"
import { MAX_VND_AMOUNT } from "@/lib/vnd-amount"

export type MilestoneStepStatus = "reached" | "active" | "upcoming"

export interface MilestoneStepProgress {
  milestone: Milestone
  status: MilestoneStepStatus
  targetVnd: bigint
  raisedVnd: bigint | null
  remainingVnd: bigint | null
  /** Whole percent 0..100 computed via BigInt floor division (capped at 99 until reached). */
  percent: number
}

const DEFAULT_MILESTONE_PUSH_CAP_VND = 200_000n
const MAX_VND_BIGINT = BigInt(MAX_VND_AMOUNT)

function toNonNegativeBigInt(value: number | bigint | null | undefined): bigint | null {
  if (value === null || value === undefined) return null
  if (typeof value === "bigint") return value < 0n ? 0n : value
  if (!Number.isFinite(value)) return null
  const truncated = Math.trunc(value)
  return truncated <= 0 ? 0n : BigInt(truncated)
}

/**
 * Computes per-milestone progress states strictly in `BigInt` VND arithmetic
 * (DOS/Give#1175).
 *
 * - `reached`: `raisedAmount !== null` and `raisedVnd >= targetVnd` (`percent = 100`, `remainingVnd = 0n`).
 * - `active`: the unreached milestone with the smallest `targetVnd` (tie-breaking by `sort_order`, then display index)
 *   when `raisedAmount !== null`.
 * - `upcoming`: all other unreached milestones (or all milestones when `raisedAmount === null`).
 */
export function computeMilestoneSteps(
  milestones: readonly Milestone[],
  raisedAmount: number | bigint | null
): MilestoneStepProgress[] {
  const raisedVnd = toNonNegativeBigInt(raisedAmount)
  const targets = milestones.map((milestone) => toNonNegativeBigInt(milestone.target_amount) ?? 0n)

  let activeIndex = -1
  if (raisedVnd !== null) {
    for (let i = 0; i < milestones.length; i++) {
      if (raisedVnd >= targets[i]) continue
      if (activeIndex === -1) {
        activeIndex = i
        continue
      }
      const currentTarget = targets[i]
      const bestTarget = targets[activeIndex]
      if (
        currentTarget < bestTarget ||
        (currentTarget === bestTarget && milestones[i].sort_order < milestones[activeIndex].sort_order)
      ) {
        activeIndex = i
      }
    }
  }

  return milestones.map((milestone, index) => {
    const targetVnd = targets[index]
    if (raisedVnd === null) {
      return {
        milestone,
        status: "upcoming",
        targetVnd,
        raisedVnd: null,
        remainingVnd: null,
        percent: 0,
      }
    }

    if (raisedVnd >= targetVnd) {
      return {
        milestone,
        status: "reached",
        targetVnd,
        raisedVnd,
        remainingVnd: 0n,
        percent: 100,
      }
    }

    const remainingVnd = targetVnd - raisedVnd
    const rawPercent = targetVnd > 0n ? Number((raisedVnd * 100n) / targetVnd) : 0
    const percent = Math.max(0, Math.min(99, rawPercent))

    return {
      milestone,
      status: index === activeIndex ? "active" : "upcoming",
      targetVnd,
      raisedVnd,
      remainingVnd,
      percent,
    }
  })
}

/**
 * Computes a sensible 1-tap suggested donation amount in whole VND for the
 * active next milestone using `BigInt` math:
 * - Caps large gaps at `200.000 ₫` (standard Give preset), or `minContribution` if higher.
 * - When `remainingVnd` is smaller than the cap, uses `remainingVnd` (or `minContribution` if
 *   `remainingVnd < minContribution` so `VndAmountField` accepts the prefill).
 * - Clamps to `[1, MAX_VND_AMOUNT]` and returns `0` when `remainingVnd <= 0n`.
 */
export function computeSuggestedMilestoneAmount(remainingVnd: bigint, minContribution?: number): number {
  if (remainingVnd <= 0n) return 0
  const minVnd = toNonNegativeBigInt(minContribution) ?? 1n
  const effectiveMin = minVnd > 0n ? minVnd : 1n
  const capped = remainingVnd < DEFAULT_MILESTONE_PUSH_CAP_VND ? remainingVnd : DEFAULT_MILESTONE_PUSH_CAP_VND
  const withMin = capped < effectiveMin ? effectiveMin : capped
  const clamped = withMin > MAX_VND_BIGINT ? MAX_VND_BIGINT : withMin
  return Number(clamped)
}

/**
 * Campaign milestones & Milestone Evidence Timeline on `/chien-dich/[slug]`
 * (DOS/Give#268, #314, #1175).
 *
 * Milestone completion is derived from public money totals (`raisedAmount`)
 * using exact `BigInt` VND arithmetic, never stored as a mutable boolean flag.
 * Renders a visual progress stepper distinguishing reached milestones
 * (`Đã đạt mốc`), the active next milestone (progress bar, remaining VND, and
 * optional 1-tap `"Góp phần chạm mốc này"` CTA on open `give` campaigns), and
 * upcoming milestones. When `rollups` from `give.campaign_transparency_summary`
 * are provided on a public campaign, each milestone also displays its public
 * disbursement evidence badge, linked disbursement total, disbursement count,
 * and public evidence count. On organizer/moderator previews (`raisedAmount === null`),
 * milestones are not marked reached and non-empty `unlock_note` text is shown
 * with a `"Khi đạt mốc:"` prefix for verification.
 */
export function MilestoneList({
  milestones,
  raisedAmount,
  preview = raisedAmount === null,
  canDonate = false,
  minContribution,
  rollups,
  statementUrl,
}: {
  milestones: readonly Milestone[]
  raisedAmount: number | bigint | null
  preview?: boolean
  canDonate?: boolean
  minContribution?: number
  rollups?: readonly MilestoneRollup[]
  statementUrl?: string
}) {
  if (milestones.length === 0) return null

  const steps = computeMilestoneSteps(milestones, raisedAmount)
  const rollupById = rollups ? new Map(rollups.map((r) => [r.milestone_id, r])) : null

  return (
    <ol className="mt-6" aria-label="Tiến độ các mốc mục tiêu">
      {steps.map((step, index) => {
        const { milestone, status, targetVnd, remainingVnd, percent } = step
        const reached = status === "reached"
        const active = status === "active"
        const isLast = index === steps.length - 1
        const nextStatus = isLast ? null : steps[index + 1].status
        const connectorFilled = reached && (nextStatus === "reached" || nextStatus === "active")
        const description = milestone.description?.trim() || null
        const unlockNote = milestone.unlock_note?.trim() || null
        const rollup = !preview && rollupById ? rollupById.get(milestone.id) : undefined
        const proofCount = rollup && rollup.evidence_count > 0 ? rollup.evidence_count : 0
        const suggestedAmount =
          active && canDonate && !preview && remainingVnd !== null
            ? computeSuggestedMilestoneAmount(remainingVnd, minContribution)
            : 0

        return (
          <li
            key={milestone.id}
            data-milestone-step={milestone.id}
            data-milestone-status={status}
            aria-current={active ? "step" : undefined}
            className="flex gap-3 sm:gap-4"
          >
            <div className="flex shrink-0 flex-col items-center" aria-hidden="true">
              <span
                data-milestone-indicator={status}
                className={clsx(
                  "mt-0.5 inline-flex size-7 shrink-0 items-center justify-center rounded-full",
                  reached && "bg-primary text-primary-fg",
                  active && "border-2 border-primary bg-primary-soft",
                  !reached && !active && "border-2 border-border bg-bg"
                )}
              >
                {reached ? (
                  <CheckIcon width={14} height={14} />
                ) : active ? (
                  <span className="size-2.5 rounded-full bg-primary" />
                ) : (
                  <span className="size-2 rounded-full bg-border" />
                )}
              </span>
              {!isLast && <span className={clsx("mt-1 w-0.5 flex-1", connectorFilled ? "bg-primary" : "bg-border")} />}
            </div>

            <div
              className={clsx(
                "min-w-0 flex-1",
                active
                  ? clsx("rounded-md border border-primary/30 bg-surface p-4", !isLast && "mb-6")
                  : !isLast && clsx("mb-6 pb-6", nextStatus !== "active" && "border-b border-border")
              )}
            >
              <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
                <div className="flex min-w-0 flex-wrap items-center gap-2">
                  <h3 className="font-semibold break-words text-fg">{milestone.title}</h3>
                  {reached && (
                    <Badge tone="brand" wrap icon={<CheckIcon width={12} height={12} />}>
                      Đã đạt mốc
                    </Badge>
                  )}
                  {active && (
                    <Badge tone="info" wrap>
                      Mốc tiếp theo
                    </Badge>
                  )}
                  {proofCount > 0 && (
                    <Badge
                      tone="info"
                      wrap
                      icon={<LedgerIcon width={12} height={12} />}
                      data-milestone-proof-badge={milestone.id}
                    >
                      {proofCount} chứng từ công khai
                    </Badge>
                  )}
                </div>
                <span className="font-semibold text-fg tabular-nums">{formatVnd(targetVnd)}</span>
              </div>

              {active && remainingVnd !== null && remainingVnd > 0n && (
                <div data-milestone-progress={milestone.id} className="mt-3 space-y-2">
                  <ProgressBar percent={percent} size="sm" label={`Tiến độ mốc ${milestone.title}: ${percent}%`} />
                  <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 text-sm tabular-nums">
                    <span className="font-medium text-fg">
                      Còn thiếu <span className="font-semibold text-primary">{formatVnd(remainingVnd)}</span> để chạm
                      mốc này
                    </span>
                    <span className="text-muted">{percent}%</span>
                  </div>
                  {suggestedAmount > 0 && (
                    <div className="pt-1">
                      <MilestonePushButton amountVnd={suggestedAmount} milestoneTitle={milestone.title} />
                    </div>
                  )}
                </div>
              )}

              {description && <p className="mt-1.5 break-words whitespace-pre-line text-muted">{description}</p>}
              {reached && unlockNote && (
                <p className="mt-2 text-sm break-words whitespace-pre-line text-fg">{unlockNote}</p>
              )}
              {!reached && preview && unlockNote && (
                <p className="mt-2 text-sm break-words whitespace-pre-line text-muted">
                  <span className="font-medium text-fg">Khi đạt mốc:</span> {unlockNote}
                </p>
              )}

              {rollup && (
                <div
                  data-milestone-evidence={milestone.id}
                  className={clsx(
                    "mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 rounded px-3 py-2 text-sm text-muted",
                    active ? "bg-bg" : "bg-surface"
                  )}
                >
                  {rollup.disbursement_count > 0 ? (
                    <>
                      <span className="font-semibold text-fg tabular-nums">
                        Đã giải ngân {formatVnd(rollup.disbursed_total)}
                      </span>
                      <span className="tabular-nums">{rollup.disbursement_count} khoản chi</span>
                      <span className="tabular-nums">{rollup.evidence_count} chứng từ công khai</span>
                      {statementUrl && (
                        <Link
                          href={statementUrl}
                          className="inline-flex min-h-11 items-center font-medium text-primary hover:underline sm:min-h-0"
                        >
                          Xem sao kê →
                        </Link>
                      )}
                    </>
                  ) : (
                    <span>Chưa có khoản chi gắn mốc này</span>
                  )}
                </div>
              )}
            </div>
          </li>
        )
      })}
    </ol>
  )
}
