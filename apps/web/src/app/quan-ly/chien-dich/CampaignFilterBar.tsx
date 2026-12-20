import Link from "next/link"

import { buttonClass } from "@/components/ui/Button"
import { SearchIcon } from "@/components/ui/icons"
import { FilterNav } from "@/components/ui/Tabs"
import {
  hasNonDefaultMyCampaignsParams,
  MY_CAMPAIGN_ROLE_FILTER_LABELS,
  MY_CAMPAIGN_ROLE_FILTERS,
  MY_CAMPAIGN_SORT_LABELS,
  MY_CAMPAIGN_SORTS,
  MY_CAMPAIGN_STATUS_FILTER_LABELS,
  MY_CAMPAIGN_STATUS_FILTERS,
  MY_CAMPAIGN_TYPE_FILTER_LABELS,
  MY_CAMPAIGN_TYPE_FILTERS,
  MY_CAMPAIGNS_MAX_QUERY_LENGTH,
  myCampaignsHref,
  type MyCampaignRoleFilter,
  type MyCampaignsFilters,
  type MyCampaignsPortfolioSummary,
  type MyCampaignStatusFilter,
  type MyCampaignTypeFilter,
} from "@/lib/my-campaigns-workbench"

/**
 * Portfolio filter, search & sort bar for `/quan-ly/chien-dich` (DOS/Give#477).
 *
 * Works with zero client JavaScript via clean GET links (`FilterNav`) and a
 * `<form method="GET" action="/quan-ly/chien-dich">` search form.
 */
export function CampaignFilterBar({
  filters,
  summary,
}: {
  filters: MyCampaignsFilters
  summary: MyCampaignsPortfolioSummary
}) {
  const showReset = hasNonDefaultMyCampaignsParams(filters)

  const statusCounts: Record<MyCampaignStatusFilter, number> = {
    all: summary.totalCount,
    needs_action: summary.campaignsNeedingActionCount,
    live: summary.liveCount,
    draft: summary.draftCount,
    pending: summary.pendingCount,
    ended: summary.endedCount,
  }

  const typeCounts: Record<MyCampaignTypeFilter, number> = {
    all: summary.totalCount,
    give: summary.giveCount,
    back: summary.backCount,
  }

  const roleCounts: Record<MyCampaignRoleFilter, number> = {
    all: summary.totalCount,
    owner: summary.ownedCount,
    editor: summary.editorCount,
  }

  const statusItems = MY_CAMPAIGN_STATUS_FILTERS.map((status) => ({
    href: myCampaignsHref({
      status,
      type: filters.type,
      role: filters.role,
      q: filters.q,
      sort: filters.sort,
    }),
    label: MY_CAMPAIGN_STATUS_FILTER_LABELS[status],
    current: filters.status === status,
    count: statusCounts[status] > 0 ? statusCounts[status] : undefined,
  }))

  const typeItems = MY_CAMPAIGN_TYPE_FILTERS.map((type) => ({
    href: myCampaignsHref({
      status: filters.status,
      type,
      role: filters.role,
      q: filters.q,
      sort: filters.sort,
    }),
    label: MY_CAMPAIGN_TYPE_FILTER_LABELS[type],
    current: filters.type === type,
    count: type !== "all" && typeCounts[type] > 0 ? typeCounts[type] : undefined,
  }))

  const roleItems = MY_CAMPAIGN_ROLE_FILTERS.map((role) => ({
    href: myCampaignsHref({
      status: filters.status,
      type: filters.type,
      role,
      q: filters.q,
      sort: filters.sort,
    }),
    label: MY_CAMPAIGN_ROLE_FILTER_LABELS[role],
    current: filters.role === role,
    count: role !== "all" && roleCounts[role] > 0 ? roleCounts[role] : undefined,
  }))

  const sortItems = MY_CAMPAIGN_SORTS.map((sort) => ({
    href: myCampaignsHref({
      status: filters.status,
      type: filters.type,
      role: filters.role,
      q: filters.q,
      sort,
    }),
    label: MY_CAMPAIGN_SORT_LABELS[sort],
    current: filters.sort === sort,
  }))

  return (
    <div className="min-w-0 space-y-3 card p-4 sm:p-5">
      <div className="space-y-1">
        <p className="text-xs font-semibold tracking-wide text-muted uppercase">Trạng thái chiến dịch</p>
        <FilterNav label="Lọc theo trạng thái chiến dịch" items={statusItems} />
      </div>

      <div className="grid gap-3 border-t border-border pt-3 lg:grid-cols-2">
        <div className="min-w-0 space-y-1">
          <p className="text-xs font-semibold tracking-wide text-muted uppercase">Loại chiến dịch</p>
          <FilterNav label="Lọc theo loại chiến dịch" items={typeItems} />
        </div>
        <div className="min-w-0 space-y-1">
          <p className="text-xs font-semibold tracking-wide text-muted uppercase">Vai trò của bạn</p>
          <FilterNav label="Lọc theo vai trò" items={roleItems} />
        </div>
      </div>

      <div className="space-y-1 border-t border-border pt-3">
        <p className="text-xs font-semibold tracking-wide text-muted uppercase">Sắp xếp</p>
        <FilterNav label="Sắp xếp chiến dịch" items={sortItems} />
      </div>

      <form
        key={`${filters.status}:${filters.type}:${filters.role}:${filters.sort}:${filters.q}`}
        method="GET"
        action="/quan-ly/chien-dich"
        role="search"
        aria-label="Tìm kiếm chiến dịch của tôi"
        className="flex flex-col gap-2 border-t border-border pt-3 sm:flex-row sm:items-end"
      >
        {filters.status !== "all" && <input type="hidden" name="status" value={filters.status} />}
        {filters.type !== "all" && <input type="hidden" name="type" value={filters.type} />}
        {filters.role !== "all" && <input type="hidden" name="role" value={filters.role} />}
        {filters.sort !== "newest" && <input type="hidden" name="sort" value={filters.sort} />}

        <div className="min-w-0 flex-1">
          <label htmlFor="campaigns-search-q" className="label">
            Tìm theo tên chiến dịch hoặc đường dẫn (slug)
          </label>
          <input
            id="campaigns-search-q"
            name="q"
            type="search"
            defaultValue={filters.q}
            maxLength={MY_CAMPAIGNS_MAX_QUERY_LENGTH}
            placeholder="Nhập tên chiến dịch hoặc slug…"
            className="field"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2 sm:shrink-0">
          <button type="submit" className={buttonClass({ variant: "secondary" })}>
            <SearchIcon aria-hidden />
            <span>Tìm kiếm</span>
          </button>
          {showReset && (
            <Link href="/quan-ly/chien-dich" className={buttonClass({ variant: "ghost" })}>
              Xóa bộ lọc
            </Link>
          )}
        </div>
      </form>
    </div>
  )
}
