import Link from "next/link"

import { Badge } from "@/components/ui/Badge"
import { buttonClass } from "@/components/ui/Button"
import { ChevronDownIcon, SearchIcon } from "@/components/ui/icons"
import { FilterNav, TabNav } from "@/components/ui/Tabs"
import {
  FOLLOWING_MAX_QUERY_LENGTH,
  FOLLOWING_SORT_LABELS,
  FOLLOWING_SORT_OPTIONS,
  FOLLOWING_SUPPORTED_FILTERS,
  FOLLOWING_SUPPORTED_LABELS,
  FOLLOWING_TYPE_FILTERS,
  FOLLOWING_TYPE_LABELS,
  FOLLOWING_WORKBENCH_STATUS_FILTERS,
  FOLLOWING_WORKBENCH_STATUS_LABELS,
  followingWorkbenchHref,
  hasActiveFollowingControls,
  type FollowingWorkbenchFilters,
  type FollowingWorkbenchStatusCounts,
} from "@/lib/following-workbench"

const COUNT = new Intl.NumberFormat("vi-VN")

/**
 * Watchlist Command Center filter, sort & search controls (`/quan-ly/theo-doi`,
 * DOS/Give#478, decluttered in DOS/Give#1076 UX Wave 5D):
 * - Primary status `TabNav` (`Tất cả`, `Đang gây quỹ`, `Sắp hết hạn`, `Sắp ra mắt`, `Đã kết thúc`)
 *   always visible when campaigns are present.
 * - Secondary filters (`Loại chiến dịch`, `Trạng thái ủng hộ`, `Sắp xếp`, zero-JS GET `Tìm kiếm`)
 *   collapsed inside a native `<details>` toggle with an active-filter count badge,
 *   auto-opening whenever any secondary filter, non-default sort, or query is active.
 */
export function FollowingFilterBar({
  filters,
  statusCounts,
  hasCampaigns,
}: {
  filters: FollowingWorkbenchFilters
  statusCounts: FollowingWorkbenchStatusCounts
  hasCampaigns: boolean
}) {
  const activeControls = hasActiveFollowingControls(filters)
  const secondaryFilterCount =
    (hasCampaigns && filters.type !== "all" ? 1 : 0) +
    (hasCampaigns && filters.supported !== "all" ? 1 : 0) +
    (hasCampaigns && filters.sort !== "recent" ? 1 : 0) +
    (filters.q.length > 0 ? 1 : 0)
  const hasSecondaryFilters = secondaryFilterCount > 0

  const statusItems = FOLLOWING_WORKBENCH_STATUS_FILTERS.map((status) => ({
    href: followingWorkbenchHref({
      status,
      type: filters.type,
      supported: filters.supported,
      q: filters.q,
      sort: filters.sort,
    }),
    label: FOLLOWING_WORKBENCH_STATUS_LABELS[status],
    current: filters.status === status,
    count: statusCounts[status],
  }))

  const typeItems = FOLLOWING_TYPE_FILTERS.map((type) => ({
    href: followingWorkbenchHref({
      status: filters.status,
      type,
      supported: filters.supported,
      q: filters.q,
      sort: filters.sort,
    }),
    label: FOLLOWING_TYPE_LABELS[type],
    current: filters.type === type,
  }))

  const supportedItems = FOLLOWING_SUPPORTED_FILTERS.map((supported) => ({
    href: followingWorkbenchHref({
      status: filters.status,
      type: filters.type,
      supported,
      q: filters.q,
      sort: filters.sort,
    }),
    label: FOLLOWING_SUPPORTED_LABELS[supported],
    current: filters.supported === supported,
  }))

  const sortItems = FOLLOWING_SORT_OPTIONS.map((sort) => ({
    href: followingWorkbenchHref({
      status: filters.status,
      type: filters.type,
      supported: filters.supported,
      q: filters.q,
      sort,
    }),
    label: FOLLOWING_SORT_LABELS[sort],
    current: filters.sort === sort,
  }))

  return (
    <div className="min-w-0 space-y-3">
      {hasCampaigns && <TabNav label="Lọc chiến dịch theo trạng thái" items={statusItems} />}

      <details
        key={hasSecondaryFilters ? "following-filters-open" : "following-filters-closed"}
        open={hasSecondaryFilters}
        data-following-filters-disclosure
        className="group/following-filters min-w-0 card px-4 py-1 sm:px-6"
      >
        <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 rounded text-sm font-semibold text-fg transition-colors duration-150 hover:text-primary motion-reduce:transition-none [&::-webkit-details-marker]:hidden">
          <span className="flex min-w-0 flex-wrap items-center gap-2">
            <span>{hasCampaigns ? "Bộ lọc, sắp xếp & tìm kiếm" : "Tìm kiếm người tổ chức"}</span>
            {secondaryFilterCount > 0 ? (
              <Badge tone="brand" wrap data-active-filter-count={secondaryFilterCount}>
                {`Đang lọc (${COUNT.format(secondaryFilterCount)})`}
              </Badge>
            ) : (
              hasCampaigns && (
                <span className="hidden font-normal text-muted sm:inline">
                  Loại chiến dịch, ủng hộ, sắp xếp, từ khóa
                </span>
              )
            )}
          </span>
          <ChevronDownIcon
            width={16}
            height={16}
            aria-hidden
            className="shrink-0 text-muted transition-transform duration-150 group-open/following-filters:rotate-180 motion-reduce:transition-none"
          />
        </summary>

        <div className="space-y-3 border-t border-border pt-3 pb-4">
          {hasCampaigns && (
            <>
              <div className="grid gap-3 md:grid-cols-2">
                <div className="min-w-0 space-y-1">
                  <p className="text-sm font-medium text-muted">Loại chiến dịch</p>
                  <FilterNav label="Loại chiến dịch" items={typeItems} />
                </div>

                <div className="min-w-0 space-y-1">
                  <p className="text-sm font-medium text-muted">Trạng thái ủng hộ</p>
                  <FilterNav label="Trạng thái ủng hộ" items={supportedItems} />
                </div>
              </div>

              <div className="space-y-1 border-t border-border pt-3">
                <p className="text-sm font-medium text-muted">Sắp xếp chiến dịch</p>
                <FilterNav label="Sắp xếp chiến dịch" items={sortItems} />
              </div>
            </>
          )}

          <search
            role="search"
            aria-label="Tìm kiếm danh sách đang theo dõi"
            className={`block ${hasCampaigns ? "border-t border-border pt-3" : ""}`}
          >
            <form
              key={`${filters.status}:${filters.type}:${filters.supported}:${filters.sort}:${filters.q}`}
              method="GET"
              action="/quan-ly/theo-doi"
              className="flex flex-col gap-2 sm:flex-row sm:items-end"
            >
              {filters.status !== "all" && <input type="hidden" name="status" value={filters.status} />}
              {filters.type !== "all" && <input type="hidden" name="type" value={filters.type} />}
              {filters.supported !== "all" && <input type="hidden" name="supported" value={filters.supported} />}
              {filters.sort !== "recent" && <input type="hidden" name="sort" value={filters.sort} />}

              <div className="min-w-0 flex-1">
                <label htmlFor="following-search-q" className="label">
                  Tìm kiếm chiến dịch và người tổ chức
                </label>
                <input
                  id="following-search-q"
                  name="q"
                  type="search"
                  defaultValue={filters.q}
                  maxLength={FOLLOWING_MAX_QUERY_LENGTH}
                  placeholder="Tên chiến dịch, người tổ chức hoặc @handle…"
                  className="field"
                />
              </div>

              <div className="flex flex-wrap items-center gap-2 sm:shrink-0">
                <button type="submit" className={buttonClass({ variant: "secondary" })}>
                  <SearchIcon aria-hidden />
                  <span>Tìm kiếm</span>
                </button>
                {activeControls && (
                  <Link href="/quan-ly/theo-doi" className={buttonClass({ variant: "ghost" })}>
                    Xóa bộ lọc
                  </Link>
                )}
              </div>
            </form>
          </search>
        </div>
      </details>
    </div>
  )
}
