import clsx from "clsx"
import Link from "next/link"

import { Badge } from "@/components/ui/Badge"
import { buttonClass } from "@/components/ui/Button"
import { SparkIcon } from "@/components/ui/icons"
import { formatDateTime, formatVnd } from "@/lib/format"
import { deliveryMonth, isSoldOut, isTierExpired, type PublicRewardTier } from "@/lib/pledges"
import { pledgeHref, quantityLabel, remainingSlots } from "@/lib/reward-tiers"

/**
 * Finds the single most popular tier ID (highest `quantity_claimed` strictly > 0).
 * Returns `null` when no tier has been claimed yet. Tie-breaks by earliest `sort_order`.
 */
export function findMostPopularTierId(
  tiers: readonly Pick<PublicRewardTier, "id" | "quantity_claimed" | "sort_order">[]
): string | null {
  let bestId: string | null = null
  let bestClaimed = 0
  let bestOrder = Number.POSITIVE_INFINITY

  for (const tier of tiers) {
    if (tier.quantity_claimed <= 0) continue
    if (tier.quantity_claimed > bestClaimed || (tier.quantity_claimed === bestClaimed && tier.sort_order < bestOrder)) {
      bestId = tier.id
      bestClaimed = tier.quantity_claimed
      bestOrder = tier.sort_order
    }
  }

  return bestId
}

export interface RewardTierComparisonMatrixProps {
  tiers: readonly PublicRewardTier[]
  slug: string
  /** Whether the campaign currently accepts pledges. */
  open: boolean
  /** Note displayed when `open` is false. */
  closedNote: string
  /** Override current time in tests. */
  now?: Date
  /** Validated ambassador `?ref=` code to preserve in pledge links. */
  ambassadorRef?: string | null
  /** Heading level for accessibility hierarchy. */
  headingLevel?: 2 | 3
  className?: string
}

function compactSlotsLabel(tier: Pick<PublicRewardTier, "quantity_limit" | "quantity_claimed">): string {
  const left = remainingSlots(tier)
  if (left === null) return "Không giới hạn"
  if (left === 0) return "Hết suất"
  return `Còn ${left}/${tier.quantity_limit}`
}

/**
 * Scannable Reward Tier Comparison Matrix (`So sánh gói quà`, DOS/Give#1809).
 *
 * Follows modern-web-guidance `responsive-table` semantics:
 * - On `md:`+ renders a semantic `<table>` inside a keyboard-focusable
 *   `role="region"` wrapper.
 * - On narrow viewports (`< 768px`, down to `375px`) renders stacked comparison
 *   cards with zero horizontal overflow and `min-h-11` full-width CTAs.
 */
export function RewardTierComparisonMatrix({
  tiers,
  slug,
  open,
  closedNote,
  now = new Date(),
  ambassadorRef,
  headingLevel = 2,
  className,
}: RewardTierComparisonMatrixProps) {
  if (tiers.length === 0) return null

  const mostPopularId = findMostPopularTierId(tiers)
  const Heading = headingLevel === 3 ? "h3" : "h2"
  const TierHeading = headingLevel === 3 ? "h4" : "h3"

  return (
    <section
      aria-labelledby="reward-comparison-heading"
      data-reward-comparison-matrix
      className={clsx("min-w-0 card p-4 sm:p-6", className)}
    >
      <div className="flex min-w-0 flex-wrap items-baseline justify-between gap-2">
        <Heading id="reward-comparison-heading" className="text-h3 text-fg">
          So sánh gói quà
        </Heading>
        <p className="text-sm text-muted tabular-nums">{tiers.length} mức đồng hành</p>
      </div>
      {!open && <p className="mt-1 text-sm text-muted">{closedNote}</p>}

      {/* Desktop / tablet semantic comparison table */}
      <div
        tabIndex={0}
        role="region"
        aria-labelledby="reward-comparison-caption"
        className="mt-4 hidden overflow-x-auto rounded-md md:block"
      >
        <table className="w-full border-collapse text-left text-sm">
          <caption id="reward-comparison-caption" className="sr-only">
            Bảng so sánh các gói quà tri ân, mức ủng hộ, suất còn lại, thời gian giao dự kiến và yêu cầu địa chỉ
          </caption>
          <thead>
            <tr className="border-b border-border bg-surface text-xs font-semibold text-muted">
              <th scope="col" className="px-3 py-3">
                Gói quà
              </th>
              <th scope="col" className="px-3 py-3 text-right whitespace-nowrap">
                Mức ủng hộ
              </th>
              <th scope="col" className="px-3 py-3 whitespace-nowrap">
                Suất còn lại
              </th>
              <th scope="col" className="px-3 py-3 whitespace-nowrap">
                Giao dự kiến
              </th>
              <th scope="col" className="px-3 py-3 whitespace-nowrap">
                Giao hàng
              </th>
              <th scope="col" className="px-3 py-3 text-right whitespace-nowrap">
                Chọn gói
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {tiers.map((tier) => {
              const soldOut = isSoldOut(tier)
              const expired = isTierExpired(tier, now)
              const choosable = open && !soldOut && !expired
              const isPopular = tier.id === mostPopularId
              const delivery = deliveryMonth(tier.estimated_delivery) ?? "Chưa công bố"

              return (
                <tr key={tier.id} data-comparison-row={tier.id} className={clsx(!choosable && "bg-surface/60")}>
                  <th scope="row" className="max-w-[240px] px-3 py-3.5 align-top font-semibold text-fg">
                    <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                      {tier.is_early_bird && (
                        <Badge tone="warning" wrap>
                          Early Bird
                        </Badge>
                      )}
                      {isPopular && (
                        <Badge tone="accent" wrap icon={<SparkIcon width={12} height={12} />}>
                          Phổ biến nhất
                        </Badge>
                      )}
                    </div>
                    <p className="mt-1 break-words">{tier.title}</p>
                    {tier.available_until && (
                      <p className="mt-0.5 text-xs font-normal text-muted tabular-nums">
                        {expired
                          ? `Hết hạn ${formatDateTime(tier.available_until)}`
                          : `Đến ${formatDateTime(tier.available_until)}`}
                      </p>
                    )}
                  </th>
                  <td className="px-3 py-3.5 text-right align-top font-bold whitespace-nowrap text-fg tabular-nums">
                    {formatVnd(tier.min_amount)}
                  </td>
                  <td className="px-3 py-3.5 align-top whitespace-nowrap tabular-nums">
                    {expired ? (
                      <Badge tone="danger">Hết hạn ưu đãi</Badge>
                    ) : soldOut ? (
                      <Badge tone="danger">Hết suất</Badge>
                    ) : (
                      <span className="text-fg">{compactSlotsLabel(tier)}</span>
                    )}
                  </td>
                  <td className="px-3 py-3.5 align-top whitespace-nowrap text-muted tabular-nums">{delivery}</td>
                  <td className="px-3 py-3.5 align-top whitespace-nowrap text-muted">
                    {tier.requires_shipping ? "Cần địa chỉ" : "Không cần giao"}
                  </td>
                  <td className="px-3 py-3.5 text-right align-top whitespace-nowrap">
                    {choosable ? (
                      <Link
                        href={pledgeHref(slug, tier.id, ambassadorRef)}
                        className={clsx(
                          buttonClass({ variant: isPopular ? "primary" : "secondary", size: "md" }),
                          "min-h-11"
                        )}
                      >
                        Chọn gói
                      </Link>
                    ) : (
                      <span className="inline-flex min-h-11 items-center text-xs text-muted">
                        {expired ? "Hết hạn" : soldOut ? "Hết suất" : "Đã đóng"}
                      </span>
                    )}
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>

      {/* Mobile stacked comparison cards (375px-safe, zero horizontal overflow) */}
      <ul className="mt-4 space-y-3 md:hidden" aria-label="So sánh gói quà tri ân">
        {tiers.map((tier) => {
          const soldOut = isSoldOut(tier)
          const expired = isTierExpired(tier, now)
          const choosable = open && !soldOut && !expired
          const isPopular = tier.id === mostPopularId
          const delivery = deliveryMonth(tier.estimated_delivery) ?? "Chưa công bố"

          return (
            <li
              key={tier.id}
              data-comparison-card={tier.id}
              className={clsx("min-w-0 rounded-md p-4", isPopular ? "bg-accent-soft" : "bg-surface")}
            >
              <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                {tier.is_early_bird && (
                  <Badge tone="warning" wrap>
                    Early Bird
                  </Badge>
                )}
                {isPopular && (
                  <Badge tone="accent" wrap icon={<SparkIcon width={12} height={12} />}>
                    Phổ biến nhất
                  </Badge>
                )}
                {expired ? (
                  <Badge tone="danger" wrap>
                    Đã hết hạn ưu đãi
                  </Badge>
                ) : (
                  soldOut && (
                    <Badge tone="danger" wrap>
                      Hết suất
                    </Badge>
                  )
                )}
              </div>

              <div className="mt-2 flex min-w-0 flex-wrap items-baseline justify-between gap-2">
                <TierHeading className="min-w-0 font-semibold break-words text-fg">{tier.title}</TierHeading>
                <p className="shrink-0 font-bold text-fg tabular-nums">{formatVnd(tier.min_amount)}</p>
              </div>
              {tier.available_until && (
                <p className="mt-1 text-xs text-muted tabular-nums">
                  {expired
                    ? `Hết hạn ${formatDateTime(tier.available_until)}`
                    : `Ưu đãi đến ${formatDateTime(tier.available_until)}`}
                </p>
              )}

              <dl className="mt-3 grid grid-cols-2 gap-x-3 gap-y-2 text-xs">
                <div>
                  <dt className="text-muted">Suất còn lại</dt>
                  <dd className="mt-0.5 font-medium text-fg tabular-nums">{quantityLabel(tier)}</dd>
                </div>
                <div>
                  <dt className="text-muted">Giao dự kiến</dt>
                  <dd className="mt-0.5 font-medium text-fg tabular-nums">{delivery}</dd>
                </div>
                <div className="col-span-2">
                  <dt className="text-muted">Giao hàng</dt>
                  <dd className="mt-0.5 font-medium text-fg">
                    {tier.requires_shipping ? "Giao tận nơi (cần địa chỉ nhận)" : "Không cần giao hàng"}
                  </dd>
                </div>
              </dl>

              {choosable && (
                <div className="mt-3">
                  <Link
                    href={pledgeHref(slug, tier.id, ambassadorRef)}
                    className={clsx(
                      buttonClass({ variant: isPopular ? "primary" : "secondary", size: "md", full: true }),
                      "min-h-11"
                    )}
                  >
                    Chọn gói này
                  </Link>
                </div>
              )}
            </li>
          )
        })}
      </ul>
    </section>
  )
}
