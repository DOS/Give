"use client"

import { useEffect, useState, type ReactNode } from "react"

import type { CampaignEmailAlertActionState } from "@/app/chien-dich/[slug]/email-alert-actions"
import { CampaignCalendarReminderButton } from "@/components/campaign/CampaignCalendarReminderButton"
import { CampaignEmailAlertBox } from "@/components/campaign/CampaignEmailAlertBox"
import { Badge } from "@/components/ui/Badge"
import { ClockIcon, SparkIcon } from "@/components/ui/icons"
import { Money } from "@/components/ui/Money"
import type { CampaignStatus } from "@/lib/campaigns"
import { formatDate, formatDateTime } from "@/lib/format"
import { deliveryMonth, type PublicRewardTier } from "@/lib/pledges"
import { minAmountLabel } from "@/lib/reward-tiers"
import { cn } from "@/lib/utils"

const MINUTE_MS = 60_000
const HOUR_MS = 3_600_000
const DAY_MS = 86_400_000
const VIETNAM_OFFSET_MS = 7 * HOUR_MS
const DEFAULT_MAX_PREVIEW_TIERS = 3

export interface PrelaunchVipCountdown {
  readonly days: number
  readonly hours: number
  readonly minutes: number
  readonly isToday: boolean
  readonly headline: string
  readonly detail: string
  readonly launchDateText: string
}

/**
 * Pure Vietnam-calendar (`UTC+7`, zero DST) countdown formatter for pre-launch
 * `back` VIP pages (DOS/Give#1812). Seeded by server `nowMs` for zero hydration
 * drift, then refreshed softly every minute on the client.
 */
export function formatPrelaunchVipCountdown(
  startsAt: string | null | undefined,
  nowMs: number
): PrelaunchVipCountdown | null {
  if (typeof startsAt !== "string") return null
  const trimmed = startsAt.trim()
  if (!trimmed) return null
  const startsAtMs = Date.parse(trimmed)
  if (!Number.isFinite(startsAtMs) || !Number.isFinite(nowMs)) return null
  const remainingMs = startsAtMs - nowMs
  if (remainingMs <= 0) return null

  const startsDay = Math.floor((startsAtMs + VIETNAM_OFFSET_MS) / DAY_MS)
  const nowDay = Math.floor((nowMs + VIETNAM_OFFSET_MS) / DAY_MS)
  const dayDiff = Math.max(0, startsDay - nowDay)

  const totalMinutes = Math.max(1, Math.floor(remainingMs / MINUTE_MS))
  const elapsedDays = Math.floor(totalMinutes / (24 * 60))
  const hours = Math.floor((totalMinutes % (24 * 60)) / 60)
  const minutes = totalMinutes % 60
  const isToday = dayDiff === 0
  const headline = isToday ? "Sắp mở trong hôm nay" : `Mở sau ${dayDiff} ngày`
  const subParts = isToday
    ? [hours > 0 ? `${hours} giờ` : null, minutes > 0 || hours === 0 ? `${minutes} phút` : null].filter(Boolean)
    : [
        elapsedDays > 0 ? `${elapsedDays} ngày` : null,
        hours > 0 ? `${hours} giờ` : null,
        minutes > 0 ? `${minutes} phút` : null,
      ].filter(Boolean)
  const detail = subParts.length > 0 ? `Còn ${subParts.join(" ")}` : "Sắp đến giờ mở suất Early Bird"

  return {
    days: dayDiff,
    hours,
    minutes,
    isToday,
    headline,
    detail,
    launchDateText: formatDate(trimmed),
  }
}

/**
 * Prioritizes Early Bird tiers first, then quantity-limited tiers, then creator
 * order (`sort_order`), returning up to `maxCount` read-only preview rows.
 */
export function selectPrelaunchPreviewTiers(
  tiers: readonly PublicRewardTier[],
  maxCount = DEFAULT_MAX_PREVIEW_TIERS
): PublicRewardTier[] {
  if (tiers.length === 0 || maxCount <= 0) return []
  return tiers
    .toSorted((a, b) => {
      const aScore = (a.is_early_bird ? 0 : 2) + (a.quantity_limit !== null ? 0 : 1)
      const bScore = (b.is_early_bird ? 0 : 2) + (b.quantity_limit !== null ? 0 : 1)
      if (aScore !== bScore) return aScore - bScore
      if (a.sort_order !== b.sort_order) return a.sort_order - b.sort_order
      return a.id < b.id ? -1 : a.id > b.id ? 1 : 0
    })
    .slice(0, maxCount)
}

export interface CampaignPrelaunchVipPanelProps {
  slug: string
  title: string
  status: CampaignStatus
  goalAmount: number
  startsAt?: string | null
  endsAt?: string | null
  /** Server-supplied epoch ms to prevent SSR/hydration drift. */
  nowMs: number
  origin?: string
  showTimeRemaining?: boolean
  ambassadorDisplayName?: string | null
  /** Read-only active tiers fetched via anonymous `public_reward_tiers` (empty when unavailable pre-launch). */
  tiers?: readonly PublicRewardTier[]
  /** When true, mounts the 1-tap `CampaignCalendarReminderButton` directly inside the VIP panel. */
  showCalendarReminder?: boolean
  /** Existing #1178 no-login campaign email alert server action (zero new DB tables). */
  emailAlertAction?:
    ((state: CampaignEmailAlertActionState, formData: FormData) => Promise<CampaignEmailAlertActionState>) | null
  /** Optional Follow + Share actions slot rendered cleanly below the primary VIP waitlist CTA. */
  secondaryActions?: ReactNode
  /** Optional stretch goal card rendered cleanly inside the VIP panel. */
  stretchGoalCard?: ReactNode
  className?: string
}

/**
 * Kickstarter-style Pre-Launch VIP Panel for `approved` public `back` campaigns
 * (DOS/Give#1812, Give v139E).
 *
 * - Live Vietnam-calendar countdown to `starts_at` (server-seeded, 60s refresh)
 * - Primary CTA `"Đặt gạch nhận thông báo mở suất Early Bird"` reusing `#1178`
 *   no-login double opt-in email notifications (RFC 8058 1-tap unsubscribe)
 * - Read-only Early Bird / limited reward tier preview (ZERO pledge CTAs)
 * - 1-tap `CampaignCalendarReminderButton` (.ics)
 * - Semantic tokens only, zero U+2014 em-dashes, zero DB changes, zero PII.
 */
export function CampaignPrelaunchVipPanel({
  slug,
  title,
  status,
  goalAmount,
  startsAt,
  endsAt,
  nowMs,
  origin,
  showTimeRemaining = true,
  ambassadorDisplayName,
  tiers = [],
  showCalendarReminder = false,
  emailAlertAction,
  secondaryActions,
  stretchGoalCard,
  className,
}: CampaignPrelaunchVipPanelProps) {
  const [clientNowMs, setClientNowMs] = useState<number | null>(null)
  const liveNowMs = clientNowMs !== null && clientNowMs > nowMs ? clientNowMs : nowMs

  useEffect(() => {
    if (!showTimeRemaining || !startsAt) return
    const startsAtMs = Date.parse(startsAt)
    if (!Number.isFinite(startsAtMs) || startsAtMs <= nowMs) return
    const timer = window.setInterval(() => {
      setClientNowMs(Date.now())
    }, MINUTE_MS)
    return () => window.clearInterval(timer)
  }, [showTimeRemaining, startsAt, nowMs])

  const countdown = showTimeRemaining ? formatPrelaunchVipCountdown(startsAt, liveNowMs) : null
  const previewTiers = selectPrelaunchPreviewTiers(tiers)
  const hiddenTierCount = Math.max(0, tiers.length - previewTiers.length)
  const safeEndsAt = endsAt && Number.isFinite(Date.parse(endsAt)) ? endsAt : null
  const safeStartsAt = startsAt && Number.isFinite(Date.parse(startsAt)) ? startsAt : null

  return (
    <div data-slot="campaign-prelaunch-vip-panel" className={cn("min-w-0", className)}>
      <div className="flex flex-wrap items-center gap-2">
        <Badge tone="info">Sắp ra mắt · Early Bird VIP</Badge>
      </div>

      {ambassadorDisplayName && (
        <p className="mt-3 rounded-md bg-primary-soft px-3 py-2 text-sm text-fg">
          Bạn đang xem dự án qua lời kêu gọi của <span className="font-semibold">{ambassadorDisplayName}</span>.
        </p>
      )}

      <p className="mt-3 text-sm text-muted">Mục tiêu gây quỹ</p>
      <p className="mt-1">
        <Money amount={goalAmount} size="xl" />
      </p>

      {countdown && safeStartsAt ? (
        <div
          data-slot="prelaunch-vip-countdown"
          className="mt-3 flex min-w-0 items-start gap-2 rounded-md bg-primary-soft p-3 text-sm text-fg"
        >
          <ClockIcon width={16} height={16} className="mt-0.5 shrink-0 text-primary" aria-hidden />
          <div className="min-w-0 flex-1 space-y-0.5">
            <p className="font-semibold text-primary tabular-nums">
              <time dateTime={safeStartsAt}>{countdown.headline}</time>
            </p>
            <p className="text-xs font-medium text-fg tabular-nums">{countdown.detail}</p>
            <p className="text-xs text-muted tabular-nums">
              Dự kiến mở ngày <time dateTime={safeStartsAt}>{countdown.launchDateText}</time>
              {safeEndsAt ? (
                <>
                  {" · "}Kết thúc <time dateTime={safeEndsAt}>{formatDate(safeEndsAt)}</time>
                </>
              ) : null}
            </p>
          </div>
        </div>
      ) : (
        safeStartsAt && (
          <div className="mt-3 flex min-w-0 items-start gap-2 rounded-md bg-surface p-3 text-sm text-fg">
            <ClockIcon width={16} height={16} className="mt-0.5 shrink-0 text-muted" aria-hidden />
            <p className="min-w-0 text-xs text-muted tabular-nums">
              Dự kiến mở ngày <time dateTime={safeStartsAt}>{formatDate(safeStartsAt)}</time>
              {safeEndsAt ? (
                <>
                  {" · "}Kết thúc <time dateTime={safeEndsAt}>{formatDate(safeEndsAt)}</time>
                </>
              ) : null}
            </p>
          </div>
        )
      )}

      {showCalendarReminder && (
        <CampaignCalendarReminderButton
          slug={slug}
          title={title}
          type="back"
          status={status}
          kind="launch"
          startsAt={startsAt}
          endsAt={endsAt}
          prelaunchPublic
          className="mt-2"
        />
      )}

      {stretchGoalCard}

      {emailAlertAction ? (
        <CampaignEmailAlertBox
          variant="prelaunch"
          action={emailAlertAction}
          startsAt={startsAt}
          nowMs={nowMs}
          campaignTitle={title}
          campaignSlug={slug}
          origin={origin}
          heading="Đặt gạch nhận suất Early Bird"
          description="Để lại email (không cần tài khoản) để nhận thông báo ngay khi dự án mở cam kết. Hủy nhận 1 chạm bất cứ lúc nào."
          submitLabel="Đặt gạch nhận thông báo mở suất Early Bird"
          submitVariant="primary"
          hideCountdownBadge
          hideInviteShare
        />
      ) : (
        <p className="mt-3 text-sm text-muted">
          Dự án đã được duyệt và sắp mở nhận cam kết. Theo dõi để nhận thông báo ngay khi mở suất Early Bird.
        </p>
      )}

      {previewTiers.length > 0 && (
        <section
          data-slot="prelaunch-vip-tiers"
          aria-labelledby="prelaunch-vip-tiers-heading"
          className="mt-5 border-t border-border pt-4"
        >
          <div className="flex items-center gap-1.5">
            <SparkIcon width={16} height={16} className="shrink-0 text-warning" aria-hidden />
            <h2 id="prelaunch-vip-tiers-heading" className="text-sm font-semibold text-fg">
              Xem trước các suất Early Bird &amp; giới hạn
            </h2>
          </div>
          <p className="mt-1 text-xs text-muted">Chỉ xem trước, chưa mở nhận cam kết cho tới ngày ra mắt.</p>
          <ul className="mt-3 space-y-2.5">
            {previewTiers.map((tier) => {
              const delivery = deliveryMonth(tier.estimated_delivery)
              return (
                <li
                  key={tier.id}
                  data-slot="prelaunch-vip-tier-item"
                  className="min-w-0 rounded-md bg-surface p-3 text-sm"
                >
                  <div className="flex flex-wrap items-center justify-between gap-1.5">
                    <span className="font-bold text-fg tabular-nums">{minAmountLabel(tier.min_amount)}</span>
                    {tier.is_early_bird ? (
                      <Badge tone="warning" size="sm" wrap>
                        Ưu đãi Early Bird
                      </Badge>
                    ) : tier.quantity_limit !== null ? (
                      <Badge tone="info" size="sm" wrap>
                        Số lượng có hạn
                      </Badge>
                    ) : null}
                  </div>
                  <p className="mt-1 font-semibold break-words text-fg">{tier.title}</p>
                  <p className="mt-1 text-xs text-muted tabular-nums">
                    {[
                      tier.quantity_limit !== null ? `Giới hạn ${tier.quantity_limit} suất` : "Không giới hạn số suất",
                      delivery ? `Giao dự kiến ${delivery.toLowerCase()}` : null,
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </p>
                  {tier.available_until && (
                    <p className="mt-0.5 text-xs font-medium text-warning tabular-nums">
                      Ưu đãi đến {formatDateTime(tier.available_until)}
                    </p>
                  )}
                </li>
              )
            })}
          </ul>
          {hiddenTierCount > 0 && (
            <p className="mt-2 text-xs text-muted tabular-nums">
              Và {hiddenTierCount} mức quà khác sẽ mở khi dự án ra mắt.
            </p>
          )}
        </section>
      )}

      {secondaryActions && <div className="mt-4 space-y-3">{secondaryActions}</div>}
    </div>
  )
}
