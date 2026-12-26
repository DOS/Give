import { Badge } from "@/components/ui/Badge"
import { ClockIcon } from "@/components/ui/icons"
import { TagLink } from "@/components/ui/Tag"
import {
  followingWorkbenchHref,
  type FollowingWorkbenchFilters,
  type FollowingWorkbenchSummary,
} from "@/lib/following-workbench"

const COUNT = new Intl.NumberFormat("vi-VN")

/**
 * Compact Supporter Watchlist Quick-Glance Strip (`/quan-ly/theo-doi`,
 * DOS/Give#478, decluttered in DOS/Give#1076 UX Wave 5D).
 *
 * Surfaces key watchlist counts in a single scannable header line paired with
 * 1-click filter pills (`Đang gây quỹ`, `Sắp hết hạn`, `Đã ủng hộ`).
 */
export function FollowingSummaryStrip({
  summary,
  filters,
}: {
  summary: FollowingWorkbenchSummary
  filters: Pick<FollowingWorkbenchFilters, "status" | "type" | "supported" | "q" | "sort">
}) {
  const isLiveActive = filters.status === "live"
  const isClosingSoonActive = filters.status === "closing_soon"
  const isSupportedActive = filters.supported === "yes"

  return (
    <section
      aria-labelledby="following-summary-heading"
      data-following-summary-strip
      className="min-w-0 space-y-3 card p-4"
    >
      <div className="flex min-w-0 flex-wrap items-center justify-between gap-x-3 gap-y-2">
        <h2 id="following-summary-heading" className="text-sm font-semibold text-fg">
          Tổng quan theo dõi
        </h2>
        <div className="flex min-w-0 flex-wrap items-center gap-2 text-sm text-muted tabular-nums">
          <span>
            {COUNT.format(summary.totalCampaigns)} chiến dịch · {COUNT.format(summary.totalOrganizers)} người tổ chức
          </span>
          {summary.impactReportReadyCount > 0 && (
            <Badge tone="brand" wrap>{`Có báo cáo tổng kết (${COUNT.format(summary.impactReportReadyCount)})`}</Badge>
          )}
        </div>
      </div>

      {summary.totalCampaigns > 0 && (
        <nav
          aria-label="Lọc nhanh danh sách đang theo dõi"
          className="flex flex-wrap items-center gap-x-2 gap-y-4 border-t border-border pt-3"
        >
          <TagLink
            href={followingWorkbenchHref({
              status: isLiveActive ? "all" : "live",
              type: filters.type,
              supported: filters.supported,
              q: filters.q,
              sort: filters.sort,
            })}
            current={isLiveActive}
          >
            <span>Đang gây quỹ</span>
            <span className="tabular-nums">{`(${COUNT.format(summary.liveCount)})`}</span>
          </TagLink>

          <TagLink
            href={followingWorkbenchHref({
              status: isClosingSoonActive ? "all" : "closing_soon",
              type: filters.type,
              supported: filters.supported,
              q: filters.q,
              sort: filters.sort,
            })}
            current={isClosingSoonActive}
          >
            {summary.closingSoonCount > 0 && (
              <ClockIcon
                width={16}
                height={16}
                aria-hidden
                className={isClosingSoonActive ? "text-primary" : "text-warning"}
              />
            )}
            <span>
              Sắp hết hạn<span className="sr-only"> (7 ngày)</span>
            </span>
            <span className="tabular-nums">{`(${COUNT.format(summary.closingSoonCount)})`}</span>
          </TagLink>

          <TagLink
            href={followingWorkbenchHref({
              status: filters.status,
              type: filters.type,
              supported: isSupportedActive ? "all" : "yes",
              q: filters.q,
              sort: filters.sort,
            })}
            current={isSupportedActive}
          >
            <span>Đã ủng hộ</span>
            <span className="tabular-nums">{`(${COUNT.format(summary.supportedCount)})`}</span>
          </TagLink>
        </nav>
      )}
    </section>
  )
}
