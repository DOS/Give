import type { CampaignStatus, CampaignType } from "@/lib/campaigns"
import { formatDate, formatVnd } from "@/lib/format"
import { cn } from "@/lib/utils"
import { CheckIcon, ClockIcon } from "@/components/ui/icons"

const HOUR_MS = 3_600_000
const MINUTE_MS = 60_000
const DAY_MS = 86_400_000
const VIETNAM_OFFSET_MS = 7 * HOUR_MS
const URGENT_DAYS_THRESHOLD = 3

const HALTED_STATUSES: ReadonlySet<CampaignStatus> = new Set(["suspended", "cancelled"])
const TERMINAL_STATUSES: ReadonlySet<CampaignStatus> = new Set([
  "settling",
  "succeeded",
  "failed",
  "closed",
  "cancelled",
])

export type MomentumStripPhase = "upcoming" | "active" | "goal_reached" | "stopped" | "ended"

export interface MomentumStripState {
  phase: MomentumStripPhase
  tone: "neutral" | "brand" | "warning"
  isUrgent: boolean
  /** Primary short headline (e.g. "Còn 3 ngày cuối", "Sắp mở sau 2 ngày", "Đã đạt mục tiêu"). */
  headline: string | null
  /** ISO datetime tied to the headline countdown/date (`startsAt` or `endsAt`). */
  headlineDateTime: string | null
  /** Secondary countdown text when `phase === "goal_reached"` and time remains. */
  secondaryCountdown: string | null
  /** Verified ledger goal gap in VND (only positive when `!goalReached && showProgress && active`). */
  goalGapVnd: number | null
  /** Validated `startsAt` ISO string when shown in metadata. */
  startsAt: string | null
  /** Validated `endsAt` ISO string when shown in metadata. */
  endsAt: string | null
  /** Human-readable Vietnam-time metadata line (`Dự kiến mở ngày ...`, `Kết thúc ...`, etc.). */
  metaNote: string | null
  /** Whether the campaign is a charity (`give`) or reward project (`back`). */
  isGive: boolean
}

export interface CampaignMomentumStripProps {
  /** Campaign lifecycle status. */
  status: CampaignStatus
  /** Campaign kind: `give` (ủng hộ) or `back` (cam kết). */
  type: CampaignType
  /** Verified ledger raised/pledged amount in VND (never include unfulfilled sponsor match pledges). */
  raisedAmount: number
  /** Campaign goal amount in VND. */
  goalAmount: number
  /** Campaign start ISO timestamp (used for upcoming countdown). */
  startsAt?: string | null
  /** Campaign end ISO timestamp (used for deadline countdown and end date). */
  endsAt?: string | null
  /** Deterministic server-supplied ISO timestamp to guarantee zero hydration mismatch. */
  nowIso: string
  /** Respects `campaign.display_options?.progress_bar` and requires a verified ledger row. */
  showProgress?: boolean
  /** Respects `campaign.display_options?.time_remaining`. */
  showTimeRemaining?: boolean
  /** True for public pre-launch teaser mode (`publicPrelaunch`). */
  isPrelaunch?: boolean
  /** True when payments are temporarily halted on an otherwise live campaign. */
  paymentsStopped?: boolean
  /** Whether the campaign is currently open to accept money/pledges on this page. */
  isAccepting?: boolean
  /** Optional extra classes on the outer container. */
  className?: string
}

function parseTimestampMs(iso: string | null | undefined): number | null {
  if (typeof iso !== "string") return null
  const trimmed = iso.trim()
  if (!trimmed) return null
  const ms = Date.parse(trimmed)
  return Number.isFinite(ms) ? ms : null
}

function vietnamCalendarDayDiff(targetMs: number, nowMs: number): number {
  const targetDay = Math.floor((targetMs + VIETNAM_OFFSET_MS) / DAY_MS)
  const nowDay = Math.floor((nowMs + VIETNAM_OFFSET_MS) / DAY_MS)
  return targetDay - nowDay
}

function formatSubDayCountdown(remainingMs: number): string {
  if (remainingMs >= HOUR_MS) {
    const hours = Math.floor(remainingMs / HOUR_MS)
    const minutes = Math.floor((remainingMs % HOUR_MS) / MINUTE_MS)
    return minutes > 0 ? `Còn ${hours} giờ ${minutes} phút` : `Còn ${hours} giờ`
  }
  const minutes = Math.max(1, Math.ceil(remainingMs / MINUTE_MS))
  if (minutes >= 60) return "Còn 1 giờ"
  return `Còn ${minutes} phút`
}

function formatActiveCountdown(endsAtMs: number, nowMs: number): { label: string; isUrgent: boolean } {
  const remainingMs = endsAtMs - nowMs
  if (remainingMs < DAY_MS) {
    return { label: formatSubDayCountdown(remainingMs), isUrgent: true }
  }
  const days = Math.ceil(remainingMs / DAY_MS)
  if (days <= URGENT_DAYS_THRESHOLD) {
    return { label: `Còn ${days} ngày cuối`, isUrgent: true }
  }
  return { label: `Còn ${days} ngày`, isUrgent: false }
}

/**
 * Pure, deterministic state calculator for `CampaignMomentumStrip` (DOS/Give#1636).
 *
 * Uses fixed `UTC+7` (`Asia/Ho_Chi_Minh`, zero DST) integer epoch arithmetic
 * driven strictly by the server-supplied `nowIso` prop so SSR and client output
 * match byte-for-byte without wall-clock drift or external date polyfills.
 */
export function computeMomentumStripState({
  status,
  type,
  raisedAmount,
  goalAmount,
  startsAt,
  endsAt,
  nowIso,
  showProgress = true,
  showTimeRemaining = true,
  isPrelaunch = false,
  paymentsStopped = false,
  isAccepting = true,
}: Omit<CampaignMomentumStripProps, "className">): MomentumStripState | null {
  const nowMs = parseTimestampMs(nowIso)
  if (nowMs === null) return null

  const startsAtMs = parseTimestampMs(startsAt)
  const endsAtMs = parseTimestampMs(endsAt)
  const safeStartsAt = startsAtMs !== null && startsAt ? startsAt.trim() : null
  const safeEndsAt = endsAtMs !== null && endsAt ? endsAt.trim() : null
  const isGive = type === "give"

  const safeGoal = Number.isFinite(goalAmount) && goalAmount > 0 ? Math.floor(goalAmount) : 0
  const safeRaised = Number.isFinite(raisedAmount) && raisedAmount > 0 ? Math.floor(raisedAmount) : 0
  const goalReached = safeGoal > 0 && safeRaised >= safeGoal
  const goalGap = safeGoal > 0 ? Math.max(0, safeGoal - safeRaised) : 0

  // Halted campaigns (suspended / cancelled): neutral, zero urgency, zero gap.
  if (HALTED_STATUSES.has(status)) {
    const headline = status === "cancelled" ? "Đã hủy" : "Đang tạm dừng"
    const metaNote = status === "suspended" && safeEndsAt ? `Kết thúc dự kiến ${formatDate(safeEndsAt)}` : null
    return {
      phase: "ended",
      tone: "neutral",
      isUrgent: false,
      headline,
      headlineDateTime: null,
      secondaryCountdown: null,
      goalGapVnd: null,
      startsAt: null,
      endsAt: status === "suspended" ? safeEndsAt : null,
      metaNote,
      isGive,
    }
  }

  // Ended (terminal status, or deadline passed on a non-prelaunch campaign).
  if (TERMINAL_STATUSES.has(status) || (!isPrelaunch && endsAtMs !== null && endsAtMs <= nowMs)) {
    const showWon = showProgress && status !== "failed" && (status === "succeeded" || goalReached)
    const isSettling = status === "settling"
    if (showWon) {
      const doneNote = isSettling ? "Đang tất toán" : "Đã kết thúc"
      return {
        phase: "ended",
        tone: "brand",
        isUrgent: false,
        headline: "Đã đạt mục tiêu",
        headlineDateTime: null,
        secondaryCountdown: null,
        goalGapVnd: null,
        startsAt: null,
        endsAt: safeEndsAt,
        metaNote: safeEndsAt ? `${doneNote} · Ngày ${formatDate(safeEndsAt)}` : doneNote,
        isGive,
      }
    }

    const headline = isSettling ? "Đang tất toán" : "Đã kết thúc"
    const failedNote = status === "failed" ? "Chưa đạt mục tiêu" : null
    const dateNote = safeEndsAt ? `Ngày ${formatDate(safeEndsAt)}` : null
    const metaParts = [failedNote, dateNote].filter((part): part is string => part !== null)
    return {
      phase: "ended",
      tone: "neutral",
      isUrgent: false,
      headline,
      headlineDateTime: null,
      secondaryCountdown: null,
      goalGapVnd: null,
      startsAt: null,
      endsAt: safeEndsAt,
      metaNote: metaParts.length > 0 ? metaParts.join(" · ") : null,
      isGive,
    }
  }

  // Campaign whose payments are temporarily stopped: calm neutral note before upcoming/active countdowns.
  if (paymentsStopped) {
    return {
      phase: "stopped",
      tone: "neutral",
      isUrgent: false,
      headline: isGive ? "Đã tạm ngưng nhận ủng hộ" : "Đã tạm ngưng nhận cam kết",
      headlineDateTime: null,
      secondaryCountdown: null,
      goalGapVnd: null,
      startsAt: null,
      endsAt: safeEndsAt,
      metaNote: safeEndsAt ? `Kết thúc ${formatDate(safeEndsAt)}` : null,
      isGive,
    }
  }

  // Upcoming (public pre-launch teaser, unpublished preview, or future starts_at on a non-terminal campaign).
  if (isPrelaunch || (startsAtMs !== null && startsAtMs > nowMs)) {
    const hasFutureStart = startsAtMs !== null && startsAtMs > nowMs
    const countdown =
      showTimeRemaining && hasFutureStart
        ? (() => {
            const dayDiff = vietnamCalendarDayDiff(startsAtMs, nowMs)
            return dayDiff <= 0 ? "Sắp mở trong hôm nay" : `Sắp mở sau ${dayDiff} ngày`
          })()
        : null

    const dateParts = [
      safeStartsAt ? `Dự kiến mở ngày ${formatDate(safeStartsAt)}` : null,
      safeEndsAt ? `Kết thúc ${formatDate(safeEndsAt)}` : null,
    ].filter((part): part is string => part !== null)

    if (!countdown && dateParts.length === 0) return null

    return {
      phase: "upcoming",
      tone: countdown ? "brand" : "neutral",
      isUrgent: false,
      headline: countdown,
      headlineDateTime: countdown ? safeStartsAt : null,
      secondaryCountdown: null,
      goalGapVnd: null,
      startsAt: safeStartsAt,
      endsAt: safeEndsAt,
      metaNote: dateParts.length > 0 ? dateParts.join(" · ") : null,
      isGive,
    }
  }

  const countdown =
    showTimeRemaining && endsAtMs !== null && endsAtMs > nowMs ? formatActiveCountdown(endsAtMs, nowMs) : null

  // Active campaign that has already reached its verified goal (hidden when progress_bar is false).
  if (showProgress && goalReached) {
    const acceptingLabel = isAccepting ? (isGive ? "Vẫn đang nhận ủng hộ" : "Vẫn đang nhận cam kết") : null
    const metaParts = [acceptingLabel, safeEndsAt ? `Kết thúc ${formatDate(safeEndsAt)}` : null].filter(
      (part): part is string => part !== null
    )
    return {
      phase: "goal_reached",
      tone: "brand",
      isUrgent: false,
      headline: "Đã đạt mục tiêu",
      headlineDateTime: null,
      secondaryCountdown: countdown ? countdown.label : null,
      goalGapVnd: null,
      startsAt: null,
      endsAt: safeEndsAt,
      metaNote: metaParts.length > 0 ? metaParts.join(" · ") : null,
      isGive,
    }
  }

  // Active campaign still raising toward its goal (or with progress hidden).
  const goalGapVnd = showProgress && safeGoal > 0 && goalGap > 0 ? goalGap : null
  const metaNote = safeEndsAt ? `Kết thúc ${formatDate(safeEndsAt)}` : null

  if (!countdown && goalGapVnd === null && !metaNote) return null

  const isUrgent = Boolean(isAccepting && countdown?.isUrgent)
  return {
    phase: "active",
    tone: isUrgent ? "warning" : "neutral",
    isUrgent,
    headline: countdown ? countdown.label : null,
    headlineDateTime: countdown ? safeEndsAt : null,
    secondaryCountdown: null,
    goalGapVnd,
    startsAt: null,
    endsAt: safeEndsAt,
    metaNote,
    isGive,
  }
}

/**
 * Urgent deadline countdown & live goal-gap momentum strip for `/chien-dich/[slug]`
 * (DOS/Give#1636).
 *
 * Uses Give's semantic tokens only (DESIGN.md v2, borderless 6px soft surface
 * panel so it never nests a bordered card inside the funding box), `tabular-nums`,
 * deterministic server-supplied `nowIso` (zero hydration mismatch), zero-custody
 * goal-gap math strictly from verified ledger `raisedAmount`, and plain
 * Vietnamese copy with zero em-dashes or PII.
 */
export function CampaignMomentumStrip(props: CampaignMomentumStripProps) {
  const state = computeMomentumStripState(props)
  if (!state) return null

  const surfaceClass =
    state.tone === "warning"
      ? "bg-warning-soft text-fg"
      : state.tone === "brand"
        ? "bg-primary-soft text-fg"
        : "bg-surface text-fg"

  const accentClass = state.tone === "warning" ? "text-warning" : state.tone === "brand" ? "text-primary" : "text-muted"

  const showCheckIcon = state.phase === "goal_reached" || (state.phase === "ended" && state.tone === "brand")
  const icon = showCheckIcon ? (
    <CheckIcon width={16} height={16} className={cn("mt-0.5 shrink-0", accentClass)} />
  ) : (
    <ClockIcon width={16} height={16} className={cn("mt-0.5 shrink-0", accentClass)} />
  )

  const formattedStartsDate = state.startsAt ? formatDate(state.startsAt) : null
  const formattedEndsDate = state.endsAt ? formatDate(state.endsAt) : null
  const endDateParts =
    state.phase !== "upcoming" && formattedEndsDate && state.metaNote?.includes(formattedEndsDate)
      ? state.metaNote.split(formattedEndsDate)
      : null

  return (
    <div
      data-slot="campaign-momentum-strip"
      data-phase={state.phase}
      data-urgent={state.isUrgent ? "true" : undefined}
      className={cn("flex min-w-0 items-start gap-2 rounded-md p-3 text-sm", surfaceClass, props.className)}
    >
      {icon}
      <div className="min-w-0 flex-1 space-y-1">
        {state.headline && (
          <p
            className={cn(
              "leading-snug font-semibold break-words tabular-nums",
              state.tone === "neutral" ? "text-fg" : accentClass
            )}
          >
            {state.headlineDateTime ? <time dateTime={state.headlineDateTime}>{state.headline}</time> : state.headline}
          </p>
        )}
        {state.goalGapVnd !== null && (
          <p data-slot="momentum-goal-gap" className="leading-snug break-words text-fg tabular-nums">
            Còn thiếu <strong className="font-semibold text-fg">{formatVnd(state.goalGapVnd)}</strong> để đạt mục tiêu
          </p>
        )}
        {state.secondaryCountdown && state.endsAt && (
          <p className="leading-snug font-medium break-words text-primary tabular-nums">
            <time dateTime={state.endsAt}>{state.secondaryCountdown}</time>
          </p>
        )}
        {state.metaNote && (
          <p
            data-slot="momentum-meta-note"
            className={cn(
              "leading-snug break-words tabular-nums",
              state.headline || state.goalGapVnd !== null ? "text-muted" : "text-fg"
            )}
          >
            {state.phase === "upcoming" ? (
              <>
                {state.startsAt && formattedStartsDate && (
                  <>
                    Dự kiến mở ngày <time dateTime={state.startsAt}>{formattedStartsDate}</time>
                  </>
                )}
                {state.startsAt && state.endsAt && " · "}
                {state.endsAt && formattedEndsDate && (
                  <>
                    Kết thúc <time dateTime={state.endsAt}>{formattedEndsDate}</time>
                  </>
                )}
              </>
            ) : endDateParts && formattedEndsDate && state.endsAt ? (
              <>
                {endDateParts[0]}
                <time dateTime={state.endsAt}>{formattedEndsDate}</time>
                {endDateParts.slice(1).join(formattedEndsDate)}
              </>
            ) : (
              state.metaNote
            )}
          </p>
        )}
      </div>
    </div>
  )
}
