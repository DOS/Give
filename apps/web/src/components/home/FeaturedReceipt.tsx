import Image from "next/image"
import Link from "next/link"

import { TypeBadge } from "@/components/badges"
import { ProgressBar } from "@/components/ProgressBar"
import { Badge } from "@/components/ui/Badge"
import { ButtonLink } from "@/components/ui/Button"
import { CoverPlaceholder } from "@/components/ui/CoverPlaceholder"
import { CheckBadgeIcon, ShieldIcon } from "@/components/ui/icons"
import { MoneyRow } from "@/components/ui/Money"
import type { CardCampaign } from "@/lib/campaigns"
import { publicCoverUrl } from "@/lib/cover-urls"
import { daysLeft, formatVnd, progressPercent } from "@/lib/format"
import { raisedAmount, remainingAmount, statementHref, type MoneyTotals } from "@/lib/statement"

/**
 * The home hero's statement card (DESIGN.md 8): the featured campaign as a
 * receipt of its public statement — real 16:9 campaign photography (or a calm
 * semantic placeholder when no cover exists) paired with verified account tags
 * and tabular ledger figures underneath. The figures are the same ones the
 * campaign page and its statement show. It floats, so it carries the floating
 * shadow.
 */
export function FeaturedReceipt({ campaign, totals }: { campaign: CardCampaign; totals: MoneyTotals | undefined }) {
  const isGive = campaign.type === "give"
  const raised = raisedAmount(totals, campaign.type)
  const percent = progressPercent(raised, campaign.goal_amount)
  const days = daysLeft(campaign.ends_at)
  const people = totals ? (isGive ? totals.supporters_count : totals.backers_count) : 0
  const options = campaign.display_options
  const meta = [
    options.backers_count !== false ? `${people} ${isGive ? "người ủng hộ" : "người đồng hành"}` : null,
    options.time_remaining !== false && days !== null ? (days > 0 ? `Còn ${days} ngày` : "Đã hết hạn") : null,
  ].filter(Boolean)

  return (
    <article data-featured-receipt className="min-w-0 overflow-hidden card shadow-float">
      <div
        data-featured-media
        className="relative aspect-video w-full overflow-hidden border-b border-border bg-surface"
      >
        {campaign.cover?.storage_path ? (
          <Image
            src={publicCoverUrl(campaign.cover.storage_path)}
            alt={campaign.cover.alt || campaign.title}
            fill
            priority
            fetchPriority="high"
            sizes="(min-width: 1024px) 384px, (min-width: 640px) 440px, calc(100vw - 32px)"
            className="object-cover"
          />
        ) : (
          <CoverPlaceholder type={campaign.type} />
        )}
        <div className="pointer-events-none absolute inset-x-3 bottom-3 flex flex-wrap items-center gap-2">
          <TypeBadge type={campaign.type} className="shadow-float" />
          <Badge
            tone="info"
            className="shadow-float"
            icon={<CheckBadgeIcon width={14} height={14} className="shrink-0 text-primary" />}
          >
            {isGive ? "Tài khoản riêng xác minh" : "Cam kết công khai"}
          </Badge>
        </div>
      </div>

      <div className="border-b border-dashed border-border px-4 py-3 sm:px-6 sm:py-4">
        {/* The clamp sits on the link, not the h2: an element's own outline is
            not clipped by its own overflow, so the focus ring stays whole
            (DESIGN.md 6, Focus ring). `w-fit` keeps a one-line title's ring on
            its text. */}
        <h2 className="text-h3 break-words">
          <Link
            href={`/chien-dich/${campaign.slug}`}
            className="line-clamp-2 w-fit max-w-full hover:underline hover:underline-offset-4"
          >
            {campaign.title}
          </Link>
        </h2>
      </div>

      <div className="space-y-3 p-4 text-sm sm:p-6">
        <p className="flex items-center gap-2 text-muted">
          <ShieldIcon width={16} height={16} className="shrink-0 text-primary" />
          <span>{isGive ? "Theo sao kê tài khoản nhận" : "Theo các cam kết đã ghi nhận"}</span>
        </p>
        <dl>
          {isGive ? (
            <>
              <MoneyRow label="Đã nhận" amount={totals?.paid_amount ?? 0} />
              <MoneyRow label="Đã hoàn lại" amount={totals?.refunded_amount ?? 0} />
              <MoneyRow label="Đã chi" amount={totals?.disbursed_amount ?? 0} />
              <MoneyRow label="Còn lại" amount={totals ? remainingAmount(totals) : 0} />
            </>
          ) : (
            <>
              <MoneyRow label="Đã cam kết" amount={raised} />
              <MoneyRow label="Mục tiêu" amount={campaign.goal_amount} />
            </>
          )}
        </dl>
        {isGive && totals && totals.other_in_amount > 0 && (
          <p className="text-muted tabular-nums">
            Trong đó {formatVnd(totals.other_in_amount)} không phải tiền ủng hộ, đã được Give giải trình.
          </p>
        )}
        {options.progress_bar !== false && <ProgressBar percent={percent} />}
        {(options.progress_bar !== false || meta.length > 0) && (
          <p className="flex flex-wrap justify-between gap-x-4 text-muted tabular-nums">
            {options.progress_bar !== false && <span>{percent}% mục tiêu</span>}
            {meta.length > 0 && <span>{meta.join(" · ")}</span>}
          </p>
        )}
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 border-t border-border pt-3">
          <ButtonLink href={`/chien-dich/${campaign.slug}`} variant="secondary" size="sm">
            Xem chiến dịch &amp; sao kê
          </ButtonLink>
          <Link
            href={statementHref(campaign.slug, "all")}
            aria-label={`Xem sao kê của ${campaign.title}`}
            className="inline-flex min-h-11 items-center link"
          >
            Xem sao kê
          </Link>
        </div>
      </div>
    </article>
  )
}
