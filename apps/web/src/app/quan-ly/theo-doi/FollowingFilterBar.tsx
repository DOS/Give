import Link from "next/link"

import { buttonClass } from "@/components/ui/Button"
import { SearchIcon } from "@/components/ui/icons"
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

/**
 * Watchlist Command Center filter, sort & search controls (`/quan-ly/theo-doi`, DOS/Give#478):
 * - Status tabs (`Tất cả`, `Đang gây quỹ`, `Sắp hết hạn`, `Sắp ra mắt`, `Đã kết thúc`)
 * - Type pills (`Tất cả`, `Từ thiện`, `Dự án sáng tạo`)
 * - Supported filter pills (`Tất cả`, `Đã ủng hộ`)
 * - Sort order pills (`Theo dõi gần nhất`, `Sắp hết hạn`, `Tiến độ cao nhất`, `Số tiền nhận cao nhất`)
 * - Zero-JS GET diacritic-insensitive search form across campaigns & organizers + reset link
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

      <div className="min-w-0 space-y-3 card p-4 sm:p-5">
        {hasCampaigns && (
          <>
            <div className="grid gap-3 md:grid-cols-2">
              <div className="min-w-0 space-y-1">
                <p className="text-xs font-semibold tracking-wide text-muted uppercase">Loại chiến dịch</p>
                <FilterNav label="Loại chiến dịch" items={typeItems} />
              </div>

              <div className="min-w-0 space-y-1">
                <p className="text-xs font-semibold tracking-wide text-muted uppercase">Trạng thái ủng hộ</p>
                <FilterNav label="Trạng thái ủng hộ" items={supportedItems} />
              </div>
            </div>

            <div className="space-y-1 border-t border-border pt-3">
              <p className="text-xs font-semibold tracking-wide text-muted uppercase">Sắp xếp chiến dịch</p>
              <FilterNav label="Sắp xếp chiến dịch" items={sortItems} />
            </div>
          </>
        )}

        <form
          key={`${filters.status}:${filters.type}:${filters.supported}:${filters.sort}:${filters.q}`}
          method="GET"
          action="/quan-ly/theo-doi"
          role="search"
          aria-label="Tìm kiếm danh sách đang theo dõi"
          className={`flex flex-col gap-2 sm:flex-row sm:items-end ${hasCampaigns ? "border-t border-border pt-3" : ""}`}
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
      </div>
    </div>
  )
}
