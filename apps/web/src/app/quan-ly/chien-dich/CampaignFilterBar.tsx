import Link from "next/link"

import { Badge } from "@/components/ui/Badge"
import { buttonClass } from "@/components/ui/Button"
import { ChevronDownIcon } from "@/components/ui/icons"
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

import { OrganizerPortfolioSearchInput } from "./OrganizerPortfolioSearchInput"

const COUNT = new Intl.NumberFormat("vi-VN")

/**
 * Portfolio filter, search & sort bar for `/quan-ly/chien-dich` (DOS/Give#477,
 * decluttered in Give v126C, DOS/Give#1668 following `FollowingFilterBar`):
 * - Primary status `FilterNav` and progressive-enhancement search form stay
 *   visible for instant filtering and `/` keyboard focus.
 * - Secondary filters (`Loại chiến dịch`, `Vai trò của bạn`, `Sắp xếp`) collapse
 *   inside a native `<details>` disclosure with an active-filter count badge,
 *   auto-opening whenever any secondary filter or non-default sort is active.
 * - Works with zero client JavaScript via clean GET links and a
 *   `<form method="GET" action="/quan-ly/chien-dich">` search form.
 */
export function CampaignFilterBar({
  filters,
  summary,
}: {
  filters: MyCampaignsFilters
  summary: MyCampaignsPortfolioSummary
}) {
  const showReset = hasNonDefaultMyCampaignsParams(filters)
  const secondaryFilterCount =
    (filters.type !== "all" ? 1 : 0) + (filters.role !== "all" ? 1 : 0) + (filters.sort !== "newest" ? 1 : 0)
  const hasSecondaryFilters = secondaryFilterCount > 0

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

  const clearQueryHref = myCampaignsHref({
    status: filters.status,
    type: filters.type,
    role: filters.role,
    sort: filters.sort,
  })
  const searchFilterKey = [filters.status, filters.type, filters.role, filters.sort].join("\0")

  return (
    <div className="min-w-0 space-y-3 card p-4 sm:p-5">
      <div className="space-y-1">
        <p className="text-sm font-medium text-muted">Trạng thái chiến dịch</p>
        <FilterNav label="Lọc theo trạng thái chiến dịch" items={statusItems} />
      </div>

      <form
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

        <OrganizerPortfolioSearchInput
          id="campaigns-search-q"
          initialQuery={filters.q}
          clearQueryHref={clearQueryHref}
          filterKey={searchFilterKey}
          maxLength={MY_CAMPAIGNS_MAX_QUERY_LENGTH}
        />

        <div className="flex flex-wrap items-center gap-2 sm:shrink-0">
          <button type="submit" className={buttonClass({ variant: "secondary", className: "min-h-11" })}>
            <span>Tìm kiếm</span>
          </button>
          {showReset && (
            <Link href="/quan-ly/chien-dich" className={buttonClass({ variant: "ghost", className: "min-h-11" })}>
              Xóa bộ lọc
            </Link>
          )}
        </div>
      </form>

      <details
        key={hasSecondaryFilters ? "campaigns-filters-open" : "campaigns-filters-closed"}
        open={hasSecondaryFilters}
        data-campaigns-filters-disclosure
        className="group/campaigns-filters min-w-0 border-t border-border pt-1"
      >
        <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 rounded text-sm font-semibold text-fg transition-colors duration-150 hover:text-primary motion-reduce:transition-none [&::-webkit-details-marker]:hidden">
          <span className="flex min-w-0 flex-wrap items-center gap-2">
            <span>Lọc nâng cao &amp; sắp xếp</span>
            {secondaryFilterCount > 0 ? (
              <Badge tone="brand" wrap data-active-filter-count={secondaryFilterCount}>
                {`Đang lọc (${COUNT.format(secondaryFilterCount)})`}
              </Badge>
            ) : (
              <span className="hidden font-normal text-muted sm:inline">Loại chiến dịch, vai trò, sắp xếp</span>
            )}
          </span>
          <ChevronDownIcon
            width={16}
            height={16}
            aria-hidden
            className="shrink-0 text-muted transition-transform duration-150 group-open/campaigns-filters:rotate-180 motion-reduce:transition-none"
          />
        </summary>

        <div className="space-y-3 border-t border-border pt-3 pb-1">
          <div className="grid gap-3 lg:grid-cols-2">
            <div className="min-w-0 space-y-1">
              <p className="text-sm font-medium text-muted">Loại chiến dịch</p>
              <FilterNav label="Lọc theo loại chiến dịch" items={typeItems} />
            </div>
            <div className="min-w-0 space-y-1">
              <p className="text-sm font-medium text-muted">Vai trò của bạn</p>
              <FilterNav label="Lọc theo vai trò" items={roleItems} />
            </div>
          </div>

          <div className="space-y-1 border-t border-border pt-3">
            <p className="text-sm font-medium text-muted">Sắp xếp</p>
            <FilterNav label="Sắp xếp chiến dịch" items={sortItems} />
          </div>
        </div>
      </details>
    </div>
  )
}
