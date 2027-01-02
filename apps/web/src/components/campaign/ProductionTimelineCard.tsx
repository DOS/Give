import clsx from "clsx"

import { Badge } from "@/components/ui/Badge"
import { CheckIcon, ClockIcon } from "@/components/ui/icons"
import { InfoTip } from "@/components/ui/InfoTip"
import type { CampaignStatus, Milestone } from "@/lib/campaigns"
import { deliveryMonth, type PublicRewardTier } from "@/lib/pledges"

export type ProductionStageStatus = "completed" | "active" | "upcoming"

export interface ProductionStage {
  id: "prototype" | "pilot" | "mass-production" | "fulfillment"
  step: 1 | 2 | 3 | 4
  title: string
  subtitle: string
  status: ProductionStageStatus
  dateLabel: string | null
  detail: string | null
}

const DEFAULT_STAGE_META: readonly {
  id: ProductionStage["id"]
  step: ProductionStage["step"]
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
    subtitle: "Duyệt khuôn & màu in",
  },
  {
    id: "mass-production",
    step: 3,
    title: "Sản xuất hàng loạt",
    subtitle: "Chạy xưởng theo mốc",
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

function resolveStageStatuses(
  campaignStatus: CampaignStatus | undefined,
  raisedAmount: number | null | undefined,
  goalAmount: number | null | undefined
): readonly ProductionStageStatus[] {
  if (campaignStatus === "succeeded") {
    return ["completed", "completed", "active", "upcoming"]
  }
  if (
    typeof raisedAmount === "number" &&
    typeof goalAmount === "number" &&
    goalAmount > 0 &&
    raisedAmount >= goalAmount
  ) {
    return ["completed", "active", "upcoming", "upcoming"]
  }
  if (campaignStatus === "live") {
    return ["completed", "active", "upcoming", "upcoming"]
  }
  return ["active", "upcoming", "upcoming", "upcoming"]
}

/**
 * Derives a clean 4-stage Production Timeline (`Nguyên mẫu` -> `Sản xuất thử`
 * -> `Sản xuất hàng loạt` -> `Đóng gói & Giao hàng`) from existing campaign
 * milestones, reward tier estimated delivery dates, and funding progress with
 * zero database schema changes (DOS/Give#1809).
 */
export function deriveProductionStages({
  milestones = [],
  tiers = [],
  campaignStatus,
  raisedAmount,
  goalAmount,
  deliveryLabelOverride,
}: {
  milestones?: readonly Pick<Milestone, "id" | "title" | "description" | "target_amount" | "sort_order">[]
  tiers?: readonly Pick<PublicRewardTier, "estimated_delivery">[]
  campaignStatus?: CampaignStatus
  raisedAmount?: number | null
  goalAmount?: number | null
  deliveryLabelOverride?: string | null
}): ProductionStage[] {
  const sortedMilestones = milestones.toSorted((a, b) => a.sort_order - b.sort_order)
  const statuses = resolveStageStatuses(campaignStatus, raisedAmount, goalAmount)
  const deliveryLabel = deliveryLabelOverride?.trim() || resolveEarliestDeliveryLabel(tiers)

  return DEFAULT_STAGE_META.map((meta, index) => {
    const matchedMilestone = sortedMilestones[index] ?? null
    const detail = matchedMilestone?.title?.trim() || matchedMilestone?.description?.trim() || null
    const dateLabel = meta.id === "fulfillment" && deliveryLabel ? `Dự kiến ${deliveryLabel.toLowerCase()}` : null

    return {
      ...meta,
      status: statuses[index],
      dateLabel,
      detail,
    }
  })
}

export interface ProductionTimelineCardProps {
  /** Pre-derived stages (e.g., for the interactive crowdfunding demo). */
  stages?: readonly ProductionStage[]
  /** Existing campaign milestones to map onto the 4 stages when `stages` is omitted. */
  milestones?: readonly Pick<Milestone, "id" | "title" | "description" | "target_amount" | "sort_order">[]
  /** Public reward tiers used to extract estimated fulfillment month. */
  tiers?: readonly Pick<PublicRewardTier, "estimated_delivery">[]
  /** Campaign status for fallback stage highlighting. */
  campaignStatus?: CampaignStatus
  /** Current committed/raised amount in VND. */
  raisedAmount?: number | null
  /** Campaign goal amount in VND. */
  goalAmount?: number | null
  /** Optional explicit delivery window label (e.g., "01/2027"). */
  deliveryLabelOverride?: string | null
  /** Heading level for accessibility hierarchy. */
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
  milestones = [],
  tiers = [],
  campaignStatus,
  raisedAmount = null,
  goalAmount = null,
  deliveryLabelOverride = null,
  headingLevel = 2,
  className,
}: ProductionTimelineCardProps) {
  const stages =
    explicitStages ??
    deriveProductionStages({
      milestones,
      tiers,
      campaignStatus,
      raisedAmount,
      goalAmount,
      deliveryLabelOverride,
    })

  if (stages.length === 0) return null
  const Heading = headingLevel === 3 ? "h3" : "h2"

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
            Lộ trình gồm 4 giai đoạn chính được tổng hợp từ các mốc dự án và thời gian giao quà dự kiến. Mỗi đợt chi sản
            xuất sẽ được cập nhật kèm chứng từ công khai trên Give.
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

              <h3 className="mt-3 text-sm font-semibold break-words text-fg">{stage.title}</h3>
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
