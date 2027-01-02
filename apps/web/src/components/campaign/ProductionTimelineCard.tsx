import clsx from "clsx"

import { Badge } from "@/components/ui/Badge"
import { CheckIcon, ClockIcon } from "@/components/ui/icons"
import { InfoTip } from "@/components/ui/InfoTip"
import type { CampaignStatus } from "@/lib/campaigns"
import { deliveryMonth, type PublicRewardTier } from "@/lib/pledges"

export type ProductionStageStatus = "completed" | "active" | "upcoming"

export interface ProductionStage {
  id: string
  step: 1 | 2 | 3 | 4
  title: string
  subtitle: string
  status: ProductionStageStatus
  dateLabel: string | null
  detail: string | null
}

const DEFAULT_STAGE_META: readonly {
  id: string
  step: 1 | 2 | 3 | 4
  title: string
  subtitle: string
}[] = [
  {
    id: "prototype",
    step: 1,
    title: "Nguyên mẫu",
    subtitle: "Thiết kế & bản mẫu",
  },
  {
    id: "pilot",
    step: 2,
    title: "Sản xuất thử",
    subtitle: "Duyệt khuôn & bản in thử",
  },
  {
    id: "mass-production",
    step: 3,
    title: "Sản xuất hàng loạt",
    subtitle: "Triển khai theo mốc",
  },
  {
    id: "fulfillment",
    step: 4,
    title: "Đóng gói & Giao hàng",
    subtitle: "Kiểm kê & gửi quà",
  },
] as const

const STAGE_STATUS_LABELS: Readonly<Record<ProductionStageStatus, string>> = {
  completed: "Đã hoàn tất",
  active: "Đang thực hiện",
  upcoming: "Dự kiến",
}

function resolveEarliestDeliveryLabel(tiers: readonly Pick<PublicRewardTier, "estimated_delivery">[]): string | null {
  let earliest: string | null = null
  for (const tier of tiers) {
    if (!tier.estimated_delivery) continue
    if (!earliest || tier.estimated_delivery < earliest) {
      earliest = tier.estimated_delivery
    }
  }
  return earliest ? deliveryMonth(earliest) : null
}

/**
 * Derives a neutral 4-stage Production Timeline (`Nguyên mẫu` -> `Sản xuất thử`
 * -> `Sản xuất hàng loạt` -> `Đóng gói & Giao hàng`) for real `back` campaigns
 * without fabricating unverified production progress from funding status or
 * mapping funding milestones onto production stages (DOS/Give#1809).
 *
 * Returns `[]` for failed, suspended, or cancelled campaigns so ended
 * unfunded projects never display future delivery schedules.
 * Every derived stage stays `"upcoming"` (`"Dự kiến"`) until Give stores
 * explicit organizer-reported production stage state.
 */
export function deriveProductionStages({
  tiers = [],
  campaignStatus,
  deliveryLabelOverride,
}: {
  tiers?: readonly Pick<PublicRewardTier, "estimated_delivery">[]
  campaignStatus?: CampaignStatus
  deliveryLabelOverride?: string | null
}): ProductionStage[] {
  if (campaignStatus === "failed" || campaignStatus === "suspended" || campaignStatus === "cancelled") {
    return []
  }

  const deliveryLabel = deliveryLabelOverride?.trim() || resolveEarliestDeliveryLabel(tiers)

  return DEFAULT_STAGE_META.map((meta) => ({
    ...meta,
    status: "upcoming" as const,
    dateLabel: meta.id === "fulfillment" && deliveryLabel ? `Dự kiến ${deliveryLabel.toLowerCase()}` : null,
    detail: null,
  }))
}

export interface ProductionTimelineCardProps {
  /** Explicit pre-verified stages (used by demo datasets only). */
  stages?: readonly ProductionStage[]
  /** Public reward tiers used to extract earliest estimated fulfillment month. */
  tiers?: readonly Pick<PublicRewardTier, "estimated_delivery">[]
  /** Campaign status (`failed` / `suspended` / `cancelled` hide the timeline). */
  campaignStatus?: CampaignStatus
  /** Optional explicit delivery window label (e.g., "01/2027"). */
  deliveryLabelOverride?: string | null
  /** Heading level for accessibility hierarchy (`h4` for stage titles when `headingLevel === 3`). */
  headingLevel?: 2 | 3
  className?: string
}

/**
 * Crowdfunding Pro Production Timeline card (`Lộ trình sản xuất & giao hàng`,
 * DOS/Give#1809). Responsive horizontal 4-step grid on `sm:`+ and vertical
 * compact stepper on `375px` mobile. Semantic tokens only, zero `rounded-full`.
 */
export function ProductionTimelineCard({
  stages: explicitStages,
  tiers = [],
  campaignStatus,
  deliveryLabelOverride = null,
  headingLevel = 2,
  className,
}: ProductionTimelineCardProps) {
  const stages =
    explicitStages ??
    deriveProductionStages({
      tiers,
      campaignStatus,
      deliveryLabelOverride,
    })

  if (stages.length === 0) return null
  const Heading = headingLevel === 3 ? "h3" : "h2"
  const StageHeading = headingLevel === 3 ? "h4" : "h3"

  return (
    <section
      aria-labelledby="production-timeline-heading"
      data-production-timeline
      className={clsx("min-w-0 card p-4 sm:p-6", className)}
    >
      <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 flex-wrap items-center gap-1.5">
          <Heading id="production-timeline-heading" className="text-h3 text-fg">
            Lộ trình sản xuất &amp; giao hàng
          </Heading>
          <InfoTip label="Giải thích lộ trình sản xuất và giao hàng của dự án">
            Lộ trình gồm 4 giai đoạn dự kiến tham khảo cho dự án sáng tạo và thời gian giao quà dự kiến. Người tổ chức
            sẽ cập nhật tiến độ thực tế và chứng từ sản xuất tại mục Cập nhật và Sao kê.
          </InfoTip>
        </div>
        <Badge tone="accent" icon={<ClockIcon width={12} height={12} />}>
          4 giai đoạn
        </Badge>
      </div>

      <ol aria-label="Lộ trình sản xuất & giao hàng" className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-4 lg:gap-4">
        {stages.map((stage) => {
          const isCompleted = stage.status === "completed"
          const isActive = stage.status === "active"
          return (
            <li
              key={stage.id}
              data-production-stage={stage.id}
              data-production-stage-status={stage.status}
              aria-current={isActive ? "step" : undefined}
              className={clsx(
                "flex min-w-0 flex-col rounded-md p-3.5 sm:p-4",
                isActive ? "bg-accent-soft" : isCompleted ? "bg-primary-soft" : "bg-surface"
              )}
            >
              <div className="flex min-w-0 items-center justify-between gap-2">
                <span
                  aria-hidden="true"
                  className={clsx(
                    "inline-flex size-7 shrink-0 items-center justify-center rounded-md text-xs font-bold tabular-nums",
                    isCompleted && "bg-primary text-primary-fg",
                    isActive && "bg-accent text-primary-fg",
                    !isCompleted && !isActive && "bg-border text-muted"
                  )}
                >
                  {isCompleted ? <CheckIcon width={14} height={14} /> : stage.step}
                </span>
                <Badge tone={isCompleted ? "brand" : isActive ? "accent" : "neutral"} wrap>
                  {STAGE_STATUS_LABELS[stage.status]}
                </Badge>
              </div>

              <StageHeading className="mt-3 text-sm font-semibold break-words text-fg">{stage.title}</StageHeading>
              <p className="mt-0.5 text-xs text-muted">{stage.subtitle}</p>

              {stage.detail && (
                <p className="mt-2 line-clamp-2 text-xs break-words text-fg" title={stage.detail}>
                  {stage.detail}
                </p>
              )}

              {stage.dateLabel && (
                <p className="mt-auto pt-2 text-xs font-semibold text-accent tabular-nums">{stage.dateLabel}</p>
              )}
            </li>
          )
        })}
      </ol>
    </section>
  )
}
