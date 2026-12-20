import Link from "next/link"

import { Badge } from "@/components/ui/Badge"
import {
  followingWorkbenchHref,
  type FollowingWorkbenchFilters,
  type FollowingWorkbenchSummary,
} from "@/lib/following-workbench"

const COUNT = new Intl.NumberFormat("vi-VN")

/**
 * Supporter Watchlist KPI Summary Strip (`/quan-ly/theo-doi`, DOS/Give#478).
 *
 * Surfaces key watchlist counts at a glance (total followed campaigns, live,
 * closing within 7 days, supported, published closing impact reports, and
 * navigable followed organizers) with one-click filter shortcuts.
 */
export function FollowingSummaryStrip({
  summary,
  filters,
}: {
  summary: FollowingWorkbenchSummary
  filters: Pick<FollowingWorkbenchFilters, "status" | "type" | "supported" | "q" | "sort">
}) {
  return (
    <section aria-labelledby="following-summary-heading" className="min-w-0 space-y-4 card p-4 sm:p-6">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="following-summary-heading" className="text-h3 text-fg">
          Tổng quan danh sách đang theo dõi
        </h2>
        <p className="text-sm text-muted tabular-nums">
          {COUNT.format(summary.totalCampaigns)} chiến dịch · {COUNT.format(summary.totalOrganizers)} người tổ chức
        </p>
      </div>

      <dl className="grid gap-6 border-t border-border pt-4 sm:grid-cols-2 lg:grid-cols-5 [&>*]:min-w-0">
        <div>
          <dt className="text-sm text-muted">Đang gây quỹ</dt>
          <dd className="mt-1 text-h2 font-bold text-primary tabular-nums">{COUNT.format(summary.liveCount)}</dd>
          <dd className="mt-1 text-sm text-muted">
            {summary.liveCount > 0 ? (
              <Link
                href={followingWorkbenchHref({
                  status: "live",
                  type: filters.type,
                  supported: filters.supported,
                  q: filters.q,
                  sort: filters.sort,
                })}
                className="link font-medium"
              >
                Lọc đang gây quỹ
              </Link>
            ) : (
              `Trong ${COUNT.format(summary.totalCampaigns)} chiến dịch theo dõi.`
            )}
          </dd>
        </div>

        <div>
          <dt className="text-sm text-muted">Sắp hết hạn (7 ngày)</dt>
          <dd className="mt-1 flex items-center gap-2 text-h2 font-bold text-fg tabular-nums">
            <span>{COUNT.format(summary.closingSoonCount)}</span>
            {summary.closingSoonCount > 0 && <Badge tone="warning">Ưu tiên</Badge>}
          </dd>
          <dd className="mt-1 text-sm text-muted">
            {summary.closingSoonCount > 0 ? (
              <Link
                href={followingWorkbenchHref({
                  status: "closing_soon",
                  type: filters.type,
                  supported: filters.supported,
                  q: filters.q,
                  sort: "closing_soon",
                })}
                className="link font-medium"
              >
                Xem chiến dịch sắp đóng
              </Link>
            ) : (
              "Không có chiến dịch sắp đóng."
            )}
          </dd>
        </div>

        <div>
          <dt className="text-sm text-muted">Đã ủng hộ</dt>
          <dd className="mt-1 text-h2 font-bold text-fg tabular-nums">{COUNT.format(summary.supportedCount)}</dd>
          <dd className="mt-1 text-sm text-muted">
            {summary.supportedCount > 0 ? (
              <Link
                href={followingWorkbenchHref({
                  status: filters.status,
                  type: filters.type,
                  supported: "yes",
                  q: filters.q,
                  sort: filters.sort,
                })}
                className="link font-medium"
              >
                Lọc chiến dịch đã ủng hộ
              </Link>
            ) : (
              "Chiến dịch bạn đã tham gia ủng hộ."
            )}
          </dd>
        </div>

        <div>
          <dt className="text-sm text-muted">Có báo cáo tổng kết</dt>
          <dd className="mt-1 text-h2 font-bold text-fg tabular-nums">
            {COUNT.format(summary.impactReportReadyCount)}
          </dd>
          <dd className="mt-1 text-sm text-muted">
            {summary.impactReportReadyCount > 0
              ? "Báo cáo tác động công khai đã sẵn sàng."
              : "Chưa có báo cáo tổng kết công khai."}
          </dd>
        </div>

        <div>
          <dt className="text-sm text-muted">Người tổ chức</dt>
          <dd className="mt-1 text-h2 font-bold text-fg tabular-nums">{COUNT.format(summary.totalOrganizers)}</dd>
          <dd className="mt-1 text-sm text-muted">
            {summary.totalOrganizers > 0 ? "Hồ sơ công khai bạn đang theo dõi." : "Chưa theo dõi người tổ chức nào."}
          </dd>
        </div>
      </dl>
    </section>
  )
}
