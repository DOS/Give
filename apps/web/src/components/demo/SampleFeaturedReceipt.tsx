import Link from "next/link"

import { TypeBadge } from "@/components/badges"
import { SAMPLE_FEATURED_RECEIPT_COVER_SIZES, SampleProjectCover } from "@/components/demo/SampleProjectCover"
import { ProgressBar } from "@/components/ProgressBar"
import { Badge } from "@/components/ui/Badge"
import { ButtonLink } from "@/components/ui/Button"
import { CheckBadgeIcon, ShieldIcon } from "@/components/ui/icons"
import { MoneyRow } from "@/components/ui/Money"
import { DEMO_CAMPAIGN, demoCampaignHref, type DemoCampaignDataset } from "@/lib/demo-campaign"
import { progressPercent } from "@/lib/format"

/**
 * Sample Hero Receipt Card rendered on the right 4 columns of `/` when the
 * database has 0 live campaigns (DOS/Give#536, #671 & #760).
 *
 * Visually mirrors `FeaturedReceipt.tsx` with real 16:9 editorial cover
 * photography, verified account badge overlay, and tabular ledger figures while
 * preserving `(Dự án mẫu)` in the project title.
 */
export function SampleFeaturedReceipt({ dataset = DEMO_CAMPAIGN }: { dataset?: DemoCampaignDataset }) {
  const { overview } = dataset
  const href = demoCampaignHref(overview.slug)
  const percent = progressPercent(overview.totalResourcesVnd, overview.goalVnd)

  return (
    <article data-sample-featured-receipt className="min-w-0 overflow-hidden card shadow-float">
      <div data-sample-featured-media className="relative overflow-hidden border-b border-border bg-surface">
        <SampleProjectCover slug={overview.slug} priority sizes={SAMPLE_FEATURED_RECEIPT_COVER_SIZES} />
        <div className="pointer-events-none absolute inset-x-3 bottom-3 flex min-w-0 flex-wrap items-center gap-2">
          <TypeBadge type={overview.type} className="shadow-float" />
          <Badge
            tone="info"
            wrap
            className="shadow-float"
            icon={<CheckBadgeIcon width={14} height={14} className="shrink-0 text-primary" />}
          >
            {overview.type === "give" ? "Tài khoản riêng xác minh" : "Cam kết công khai"}
          </Badge>
        </div>
      </div>

      <div className="border-b border-dashed border-border px-4 py-3 sm:px-6 sm:py-4">
        <h2 className="text-h3 break-words">
          <Link href={href} className="line-clamp-2 w-fit max-w-full hover:underline hover:underline-offset-4">
            {overview.shortTitle}
          </Link>
        </h2>
      </div>

      <div className="space-y-3 p-4 text-sm sm:p-6">
        <p className="flex items-center gap-2 text-muted">
          <ShieldIcon width={16} height={16} className="shrink-0 text-primary" />
          <span>{overview.type === "give" ? "Theo sao kê tài khoản nhận" : "Theo các cam kết đã ghi nhận"}</span>
        </p>
        <dl>
          {overview.type === "give" ? (
            <>
              <MoneyRow label="Đã nhận" amount={overview.totalResourcesVnd} />
              <MoneyRow label="Đã chi" amount={overview.disbursedVnd} />
            </>
          ) : (
            <>
              <MoneyRow label="Đã cam kết" amount={overview.totalResourcesVnd} />
              <MoneyRow label="Mục tiêu" amount={overview.goalVnd} />
            </>
          )}
        </dl>
        <ProgressBar percent={percent} label={`Tiến độ ${overview.shortTitle}: ${percent}%`} />
        <p className="flex flex-wrap justify-between gap-x-4 text-muted tabular-nums">
          <span>{percent}% mục tiêu</span>
          <span>
            {overview.supportersCount} {overview.type === "give" ? "người ủng hộ" : "người đồng hành"} ·{" "}
            {overview.daysRemainingLabel}
          </span>
        </p>
        <div className="border-t border-border pt-3">
          <ButtonLink href={href} variant="secondary" size="sm" full>
            Xem chiến dịch &amp; sao kê →
          </ButtonLink>
        </div>
      </div>
    </article>
  )
}
