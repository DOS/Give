import { Badge, type BadgeSize } from "@/components/ui/Badge"
import { ClockIcon } from "@/components/ui/icons"
import { InfoTip } from "@/components/ui/InfoTip"
import { cn } from "@/lib/utils"

/** Plain Vietnamese label shown when a campaign's bound bank account has an active Tingee realtime link (DOS/Give#879). */
export const REALTIME_RECONCILE_LABEL = "Đối soát tự động <60 giây"

/** Accessible name for the `<InfoTip>` trigger (DESIGN.md Section 6: never bare "?" or "i"). */
export const REALTIME_RECONCILE_INFOTIP_LABEL = "Giải thích về đối soát tự động dưới 60 giây"

/** Concise progressive-disclosure explanation shown inside `<InfoTip>` on campaign detail and statement pages. */
export const REALTIME_RECONCILE_EXPLANATION =
  "Khoản ủng hộ chuyển đúng mã đối chiếu được xác nhận và công khai tự động trong vòng 60 giây, tiền vẫn đi thẳng vào tài khoản ngân hàng của chiến dịch."

export interface RealtimeReconcileBadgeProps {
  /**
   * Renders an interactive `<InfoTip>` toggletip beside the badge.
   * Keep `false` (default) inside clickable card links (`CampaignCard`) so no
   * nested interactive controls sit inside or overlap a card link.
   */
  showInfoTip?: boolean
  size?: BadgeSize
  className?: string
}

/**
 * Trust badge indicating active Tingee realtime (<60s) automatic reconciliation
 * (DOS/Give#879). Styled strictly with Give's semantic tokens via `<Badge>`
 * (DESIGN.md 4 & 6) and `<InfoTip>` progressive disclosure (DESIGN.md Rule 4).
 */
export function RealtimeReconcileBadge({ showInfoTip = false, size = "sm", className }: RealtimeReconcileBadgeProps) {
  const badge = (
    <Badge
      tone="brand"
      size={size}
      wrap
      icon={<ClockIcon width={16} height={16} className="shrink-0" />}
      data-realtime-reconcile-badge
      className={showInfoTip ? undefined : className}
    >
      {REALTIME_RECONCILE_LABEL}
    </Badge>
  )

  if (!showInfoTip) return badge

  return (
    <span
      data-realtime-reconcile-group
      className={cn("inline-flex max-w-full min-w-0 flex-wrap items-center gap-1", className)}
    >
      {badge}
      <InfoTip label={REALTIME_RECONCILE_INFOTIP_LABEL}>{REALTIME_RECONCILE_EXPLANATION}</InfoTip>
    </span>
  )
}
