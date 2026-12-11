import Link from "next/link"

import { TypeBadge } from "@/components/badges"
import { ProgressBar } from "@/components/ProgressBar"
import { Badge } from "@/components/ui/Badge"
import { ButtonLink } from "@/components/ui/Button"
import { ShieldIcon } from "@/components/ui/icons"
import { MoneyRow } from "@/components/ui/Money"
import {
  DEMO_CAMPAIGN,
  DEMO_SAMPLE_BADGE,
  DEMO_SAMPLE_SAFE_NOTICE,
  demoCampaignHref,
  type DemoCampaignDataset,
} from "@/lib/demo-campaign"
import { progressPercent } from "@/lib/format"

/**
 * Sample Hero Receipt Card rendered on the right 4 columns of `/` when the
 * database has 0 live campaigns (DOS/Give#536).
 *
 * Visually mirrors `FeaturedReceipt.tsx` so the hero layout stays balanced and
 * immediately demonstrates Give's public statement model while remaining
 * unmistakably labeled as illustrative sample data with zero real payment risk.
 */
export function SampleFeaturedReceipt({ dataset = DEMO_CAMPAIGN }: { dataset?: DemoCampaignDataset }) {
  const { overview } = dataset
  const href = demoCampaignHref(overview.slug)
  const percent = progressPercent(overview.totalResourcesVnd, overview.goalVnd)

  return (
    <article data-sample-featured-receipt className="min-w-0 card shadow-float">
      <div className="border-b border-dashed border-border p-4 sm:p-6">
        <div className="flex flex-wrap items-center gap-2">
          <TypeBadge type={overview.type} />
          <Badge tone="warning">{DEMO_SAMPLE_BADGE}</Badge>
        </div>
        <h2 className="mt-3 text-h3 break-words">
          <Link href={href} className="line-clamp-2 w-fit max-w-full hover:underline hover:underline-offset-4">
            {overview.shortTitle}
          </Link>
        </h2>
      </div>

      <div className="space-y-3 p-4 text-sm sm:p-6">
        <p className="flex items-center gap-2 text-muted">
          <ShieldIcon width={16} height={16} className="shrink-0 text-primary" />
          <span>Sao kê minh họa · Đối ứng CSR 1:1</span>
        </p>
        <dl>
          <MoneyRow label="Cộng đồng góp" amount={overview.communityRaisedVnd} />
          <MoneyRow label="Đối ứng CSR 1:1" amount={overview.sponsorMatchedVnd} />
          <MoneyRow label="Đã giải ngân" amount={overview.disbursedVnd} />
          <MoneyRow label="Tồn quỹ minh bạch" amount={overview.remainingVnd} />
        </dl>
        <ProgressBar percent={percent} label={`Tiến độ chiến dịch mẫu ${overview.shortTitle}: ${percent}%`} />
        <p className="flex flex-wrap justify-between gap-x-4 text-muted tabular-nums">
          <span>{percent}% mục tiêu</span>
          <span>
            {overview.supportersCount} người ủng hộ · {overview.daysRemainingLabel}
          </span>
        </p>
        <p className="rounded bg-warning-soft px-3 py-2 text-sm text-fg">{DEMO_SAMPLE_SAFE_NOTICE}</p>
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 border-t border-border pt-3">
          <ButtonLink href={href} variant="secondary" size="sm">
            Xem trải nghiệm mẫu
          </ButtonLink>
          <Link
            href={`${href}#trai-nghiem`}
            aria-label={`Xem sao kê mẫu của ${overview.shortTitle}`}
            className="inline-flex min-h-11 items-center link"
          >
            Xem sao kê mẫu
          </Link>
        </div>
      </div>
    </article>
  )
}
