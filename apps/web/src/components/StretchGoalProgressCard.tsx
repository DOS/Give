import { CheckIcon, SparkIcon } from "@/components/ui/icons"
import { InfoTip } from "@/components/ui/InfoTip"
import { Progress } from "@/components/ui/Progress"
import { formatVnd } from "@/lib/format"
import { cn } from "@/lib/utils"

/** Accessible name for the stretch-goal `<InfoTip>` trigger (DESIGN.md 6: never bare "?" or "i"). */
export const STRETCH_GOAL_INFOTIP_LABEL = "Giải thích về mục tiêu mở rộng của dự án"

/** Concise progressive-disclosure explanation of stretch goals in plain Vietnamese (zero jargon). */
export const STRETCH_GOAL_EXPLANATION =
  "Mục tiêu mở rộng là mốc bổ sung khi dự án đã đạt 100% mục tiêu gốc để nâng cấp chất lượng hoặc thêm quyền lợi cho người đồng hành. Dự án chỉ cần đạt đủ mục tiêu gốc để triển khai — nếu chưa tới mục tiêu mở rộng, dự án vẫn thành công bình thường."

/** Status headline shown once committed pledges reach or surpass `stretchGoalAmount`. */
export const STRETCH_GOAL_REACHED_LABEL = "Đã vượt mục tiêu mở rộng"

export type StretchGoalState =
  | {
      phase: "preview"
      goalAmount: number
      stretchGoalAmount: number
      committedAmount: number
    }
  | {
      phase: "active"
      goalAmount: number
      stretchGoalAmount: number
      committedAmount: number
      percent: number
      remainingAmount: number
    }
  | {
      phase: "reached"
      goalAmount: number
      stretchGoalAmount: number
      committedAmount: number
      percent: 100
      surplusAmount: number
    }

/**
 * Computes the render state for a Give Back campaign's Stretch Goal momentum
 * block (DOS/Give#895). Returns `null` unless both `goalAmount` and
 * `stretchGoalAmount` are positive safe integers with
 * `stretchGoalAmount > goalAmount`.
 */
export function computeStretchGoalState(
  goalAmount: number,
  stretchGoalAmount: number | null | undefined,
  committedAmount: number
): StretchGoalState | null {
  if (
    typeof goalAmount !== "number" ||
    !Number.isSafeInteger(goalAmount) ||
    goalAmount <= 0 ||
    typeof stretchGoalAmount !== "number" ||
    !Number.isSafeInteger(stretchGoalAmount) ||
    stretchGoalAmount <= goalAmount
  ) {
    return null
  }

  const safeCommitted = Number.isFinite(committedAmount) && committedAmount > 0 ? Math.floor(committedAmount) : 0

  if (safeCommitted < goalAmount) {
    return {
      phase: "preview",
      goalAmount,
      stretchGoalAmount,
      committedAmount: safeCommitted,
    }
  }

  if (safeCommitted >= stretchGoalAmount) {
    return {
      phase: "reached",
      goalAmount,
      stretchGoalAmount,
      committedAmount: safeCommitted,
      percent: 100,
      surplusAmount: safeCommitted - stretchGoalAmount,
    }
  }

  const stretchSpan = stretchGoalAmount - goalAmount
  const stretchDelta = safeCommitted - goalAmount
  const percent = Math.min(99, Math.floor((stretchDelta / stretchSpan) * 100))

  return {
    phase: "active",
    goalAmount,
    stretchGoalAmount,
    committedAmount: safeCommitted,
    percent,
    remainingAmount: stretchGoalAmount - safeCommitted,
  }
}

export interface StretchGoalProgressCardProps {
  /** Base campaign goal in VND. */
  goalAmount: number
  /** Optional stretch goal target in VND; renders nothing unless strictly greater than `goalAmount`. */
  stretchGoalAmount: number | null | undefined
  /** Total committed amount in VND for the campaign. */
  committedAmount: number
  /** Optional extra classes on the outer container. */
  className?: string
}

/**
 * Give Back Stretch Goal momentum progress block (DOS/Give#895).
 *
 * Uses Give's semantic tokens only (DESIGN.md v2, borderless 6px soft surface
 * panel so it never nests a bordered card inside the funding box), `tabular-nums`,
 * accessible Radix `Progress` (`role="progressbar"`), and `<InfoTip>` progressive
 * disclosure.
 */
export function StretchGoalProgressCard({
  goalAmount,
  stretchGoalAmount,
  committedAmount,
  className,
}: StretchGoalProgressCardProps) {
  const state = computeStretchGoalState(goalAmount, stretchGoalAmount, committedAmount)
  if (!state) return null

  const formattedTarget = formatVnd(state.stretchGoalAmount)

  if (state.phase === "preview") {
    return (
      <div
        data-stretch-goal-card
        data-stretch-goal-state="preview"
        className={cn("flex min-w-0 items-start gap-2 rounded-md bg-surface p-3 text-sm text-muted", className)}
      >
        <SparkIcon width={16} height={16} className="mt-0.5 shrink-0 text-accent" />
        <p className="min-w-0 flex-1 leading-snug">
          Mục tiêu mở rộng: <strong className="font-semibold text-fg tabular-nums">{formattedTarget}</strong> — mở khóa
          sau khi đạt 100% mục tiêu gốc
        </p>
        <InfoTip label={STRETCH_GOAL_INFOTIP_LABEL} className="shrink-0">
          {STRETCH_GOAL_EXPLANATION}
        </InfoTip>
      </div>
    )
  }

  if (state.phase === "active") {
    return (
      <div
        data-stretch-goal-card
        data-stretch-goal-state="active"
        className={cn("min-w-0 rounded-md bg-accent-soft p-4 text-sm text-fg", className)}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex min-w-0 flex-wrap items-center gap-1">
            <span className="inline-flex items-center gap-1 font-semibold text-accent">
              <SparkIcon width={16} height={16} className="shrink-0" />
              Mục tiêu mở rộng
            </span>
            <InfoTip label={STRETCH_GOAL_INFOTIP_LABEL}>{STRETCH_GOAL_EXPLANATION}</InfoTip>
          </div>
          <span data-stretch-goal-percent className="font-bold text-accent tabular-nums">
            {state.percent}%
          </span>
        </div>
        <p className="mt-2 font-semibold text-fg tabular-nums">Tiến tới {formattedTarget}</p>
        <Progress
          value={state.percent}
          max={100}
          size="md"
          tone="accent"
          track="border"
          aria-label={`Tiến độ mục tiêu mở rộng ${formattedTarget}`}
          className="mt-3"
        />
        <p data-stretch-goal-remaining className="mt-2 text-sm text-muted tabular-nums">
          Còn <strong className="font-semibold text-fg">{formatVnd(state.remainingAmount)}</strong> để mở khóa mục tiêu
          mở rộng
        </p>
      </div>
    )
  }

  return (
    <div
      data-stretch-goal-card
      data-stretch-goal-state="reached"
      className={cn("min-w-0 rounded-md bg-primary-soft p-4 text-sm text-fg", className)}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 flex-wrap items-center gap-1">
          <span className="inline-flex items-center gap-1 font-semibold text-primary">
            <CheckIcon width={16} height={16} className="shrink-0" />
            {STRETCH_GOAL_REACHED_LABEL}
          </span>
          <InfoTip label={STRETCH_GOAL_INFOTIP_LABEL}>{STRETCH_GOAL_EXPLANATION}</InfoTip>
        </div>
        <span data-stretch-goal-percent className="font-bold text-primary tabular-nums">
          100%
        </span>
      </div>
      <p className="mt-2 font-semibold text-fg tabular-nums">Mục tiêu mở rộng: {formattedTarget}</p>
      <Progress
        value={100}
        max={100}
        size="md"
        tone="primary"
        track="border"
        aria-label={`Tiến độ mục tiêu mở rộng ${formattedTarget}`}
        className="mt-3"
      />
      <p data-stretch-goal-status className="mt-2 text-sm text-muted tabular-nums">
        {state.surplusAmount > 0 ? (
          <>
            Đã vượt thêm <strong className="font-semibold text-primary">{formatVnd(state.surplusAmount)}</strong> so với
            mốc mở rộng.
          </>
        ) : (
          "Dự án đã đạt trọn vẹn mốc mục tiêu mở rộng."
        )}
      </p>
    </div>
  )
}
