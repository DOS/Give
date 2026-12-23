"use client"

import Link from "next/link"
import { useState, type FormEvent } from "react"

import { buttonClass } from "@/components/ui/Button"
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/Dialog"
import { CheckIcon, SearchIcon } from "@/components/ui/icons"
import {
  recordGaPublicEvent,
  type GaExploreCampaignType,
  type GaExploreSort,
  type GaExploreStatus,
  type GaPublicEventMap,
} from "@/lib/analytics/ga4"
import {
  DEFAULT_DISCOVERY,
  DISCOVERY_SORTS,
  DISCOVERY_STATUSES,
  discoveryHref,
  type Category,
  type DiscoveryFilters,
} from "@/lib/campaigns"
import { cn } from "@/lib/utils"

import type { ExploreTrustFilters } from "./explore-filters"

const DEFAULT_TRUST_FILTERS: ExploreTrustFilters = {
  match: false,
  realtime: false,
}

const TRUST_FILTER_OPTIONS = [
  { key: "match", label: "Đang đối ứng 1:1" },
  { key: "realtime", label: "Đối soát tự động <60 giây" },
] as const

function sheetDiscoveryHref(filters: Partial<DiscoveryFilters> & Partial<ExploreTrustFilters>): string {
  const baseHref = discoveryHref({
    type: filters.type,
    category: filters.category,
    q: filters.q,
    status: filters.status,
    sort: filters.sort,
    page: filters.page,
  })
  const extra = new URLSearchParams()
  if (filters.match) extra.set("match", "1")
  if (filters.realtime) extra.set("realtime", "1")
  const extraQuery = extra.toString()
  if (!extraQuery) return baseHref
  return baseHref.includes("?") ? `${baseHref}&${extraQuery}` : `${baseHref}?${extraQuery}`
}

const TRIGGER_BASE_CLASS =
  "inline-flex min-h-11 shrink-0 cursor-pointer items-center gap-2 rounded border px-3 text-sm font-semibold transition-colors duration-150 motion-reduce:transition-none"

const TRIGGER_IDLE_CLASS = "border-border bg-raised text-fg hover:bg-surface"
const TRIGGER_ACTIVE_CLASS = "border-primary bg-primary-soft text-primary hover:bg-primary-soft"

const SHEET_OVERLAY_CLASS = "max-md:items-end max-md:p-0"
const SHEET_CONTENT_CLASS =
  "max-md:max-h-[88dvh] max-md:max-w-none max-md:rounded-t-md max-md:rounded-b-none max-md:border-x-0 max-md:border-b-0 max-md:pb-[max(1rem,env(safe-area-inset-bottom))]"

const STATUS_OPTION_BASE_CLASS =
  "flex min-h-11 items-center justify-between gap-2 rounded border px-3 text-sm transition-colors duration-150 focus-visible:-outline-offset-2 motion-reduce:transition-none"

const LIST_OPTION_BASE_CLASS =
  "flex min-h-11 items-center gap-3 rounded px-2 text-sm transition-colors duration-150 focus-visible:-outline-offset-4 motion-reduce:transition-none"

function SlidersIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      width={18}
      height={18}
      fill="none"
      stroke="currentColor"
      strokeWidth={1.5}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
      className="shrink-0"
    >
      <path d="M4 6h16M4 12h16M4 18h16" />
      <circle cx="9" cy="6" r="2" fill="currentColor" />
      <circle cx="15" cy="12" r="2" fill="currentColor" />
      <circle cx="10" cy="18" r="2" fill="currentColor" />
    </svg>
  )
}

export interface ExploreFilterSheetProps {
  filters: DiscoveryFilters
  trustFilters?: ExploreTrustFilters
  categories: readonly Category[]
  activeCategoryName: string | null
  statusLabel: string
  sortLabel: string
  countText: string
  defaultOpen?: boolean
}

/**
 * Maps internal discovery filters to a strictly allowlisted, zero-PII GA4
 * `explore_filter_apply` payload (NEVER transmitting raw `q` search terms or
 * category names/slugs, DOS/Give#769).
 */
export function buildExploreFilterGaPayload(next: {
  type: DiscoveryFilters["type"]
  category: string | null
  q: string | null
  status: DiscoveryFilters["status"]
  sort: DiscoveryFilters["sort"]
}): GaPublicEventMap["explore_filter_apply"] {
  const campaignType: GaExploreCampaignType =
    next.type === "give" ? "charity" : next.type === "back" ? "creative" : "all"

  const status: GaExploreStatus | undefined =
    next.status === "live" || next.status === "ended" || next.status === "all" ? next.status : undefined

  let sort: GaExploreSort | undefined
  switch (next.sort) {
    case "featured":
    case "newest":
    case "near_goal":
    case "ending_soon":
      sort = next.sort
      break
    case "ending":
      sort = "ending_soon"
      break
    case "almost_funded":
      sort = "near_goal"
      break
    case "recently_audited":
      sort = "recent_statement"
      break
  }

  return {
    campaign_type: campaignType,
    ...(status ? { status } : {}),
    ...(sort ? { sort } : {}),
    has_search_query: Boolean((next.q ?? "").trim()),
    has_category: Boolean((next.category ?? "").trim()),
  }
}

/**
 * Mobile `< 768px` filter & sort Bottom-Sheet disclosure built on `@/components/ui/Dialog`
 * (DESIGN.md v2 Sections 6 & 8, DOS/Give#760). Keeps the persistent mobile discovery
 * bar compact so zero filter controls clip mid-word at `390px` (and down to `320px`).
 */
export function ExploreFilterSheet({
  filters,
  trustFilters = DEFAULT_TRUST_FILTERS,
  categories,
  activeCategoryName,
  statusLabel,
  sortLabel,
  countText,
  defaultOpen = false,
}: ExploreFilterSheetProps) {
  const [open, setOpen] = useState(defaultOpen)

  const keep = {
    type: filters.type,
    category: filters.category,
    q: filters.q,
    status: filters.status,
    sort: filters.sort,
    match: trustFilters.match,
    realtime: trustFilters.realtime,
  }

  const activeCount =
    (filters.category ? 1 : 0) +
    (filters.q ? 1 : 0) +
    (filters.status !== DEFAULT_DISCOVERY.status ? 1 : 0) +
    (filters.sort !== DEFAULT_DISCOVERY.sort ? 1 : 0) +
    (trustFilters.match ? 1 : 0) +
    (trustFilters.realtime ? 1 : 0)

  const applyFiltersAndClose = (next: {
    type: DiscoveryFilters["type"]
    category: string | null
    q: string | null
    status: DiscoveryFilters["status"]
    sort: DiscoveryFilters["sort"]
  }) => {
    recordGaPublicEvent("explore_filter_apply", buildExploreFilterGaPayload(next))
    setOpen(false)
  }

  const handleSearchSubmit = (event: FormEvent<HTMLFormElement>) => {
    const rawQuery = new FormData(event.currentTarget).get("q")
    const q = typeof rawQuery === "string" ? rawQuery : ""
    applyFiltersAndClose({ ...keep, q })
  }

  const categoryItems = [
    { slug: null as string | null, name: "Mọi danh mục" },
    ...categories.map((c) => ({ slug: c.slug as string | null, name: c.name })),
  ]

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger
        type="button"
        data-explore-filter-trigger
        className={cn(TRIGGER_BASE_CLASS, activeCount > 0 ? TRIGGER_ACTIVE_CLASS : TRIGGER_IDLE_CLASS)}
      >
        <SlidersIcon />
        <span>Bộ lọc</span>
        {activeCount > 0 && <span className="tabular-nums">({activeCount})</span>}
      </DialogTrigger>

      <DialogContent overlayClassName={SHEET_OVERLAY_CLASS} className={SHEET_CONTENT_CLASS}>
        <DialogHeader className="pr-10">
          <DialogTitle className="text-h3">Bộ lọc &amp; sắp xếp</DialogTitle>
          <DialogDescription className="tabular-nums">
            {countText} · {statusLabel} · {sortLabel}
          </DialogDescription>
        </DialogHeader>

        <form action="/chien-dich" method="get" role="search" className="mt-4" onSubmit={handleSearchSubmit}>
          {filters.type && <input type="hidden" name="type" value={filters.type} />}
          {filters.category && <input type="hidden" name="category" value={filters.category} />}
          {filters.status !== DEFAULT_DISCOVERY.status && <input type="hidden" name="status" value={filters.status} />}
          {filters.sort !== DEFAULT_DISCOVERY.sort && <input type="hidden" name="sort" value={filters.sort} />}
          {trustFilters.match && <input type="hidden" name="match" value="1" />}
          {trustFilters.realtime && <input type="hidden" name="realtime" value="1" />}
          <label htmlFor="q" className="label">
            Tìm theo từ khoá
          </label>
          <div className="flex gap-2">
            <div className="relative min-w-0 flex-1">
              <SearchIcon className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-muted" />
              <input
                id="q"
                name="q"
                type="search"
                defaultValue={filters.q ?? ""}
                placeholder="Tìm chiến dịch, dự án"
                className="field pl-10"
                minLength={2}
                maxLength={80}
              />
            </div>
            <button type="submit" className={buttonClass({ variant: "secondary", className: "shrink-0 px-3 text-sm" })}>
              Tìm
            </button>
          </div>
        </form>

        <section aria-labelledby="explore-sheet-trust-heading" className="mt-6">
          <h3 id="explore-sheet-trust-heading" className="text-sm font-semibold text-fg">
            Tín hiệu minh bạch
          </h3>
          <ul className="mt-2 space-y-2">
            {TRUST_FILTER_OPTIONS.map((option) => {
              const active = trustFilters[option.key]
              const nextTrust = { ...trustFilters, [option.key]: !active }
              return (
                <li key={option.key}>
                  <Link
                    href={sheetDiscoveryHref({ ...keep, ...nextTrust })}
                    aria-current={active ? "page" : undefined}
                    onClick={() => applyFiltersAndClose(keep)}
                    className={cn(
                      STATUS_OPTION_BASE_CLASS,
                      active
                        ? "border-primary bg-primary-soft font-semibold text-primary"
                        : "border-border bg-bg text-fg hover:bg-surface"
                    )}
                  >
                    <span>{option.label}</span>
                    {active && <CheckIcon width={16} height={16} className="shrink-0" />}
                  </Link>
                </li>
              )
            })}
          </ul>
        </section>

        <section aria-labelledby="explore-sheet-status-heading" className="mt-6">
          <h3 id="explore-sheet-status-heading" className="text-sm font-semibold text-fg">
            Trạng thái
          </h3>
          <ul className="mt-2 grid grid-cols-2 gap-2">
            {DISCOVERY_STATUSES.map((item) => {
              const current = item.value === filters.status
              return (
                <li key={item.value} className="min-w-0">
                  <Link
                    href={sheetDiscoveryHref({ ...keep, status: item.value })}
                    aria-current={current ? "page" : undefined}
                    onClick={() => applyFiltersAndClose({ ...keep, status: item.value })}
                    className={cn(
                      STATUS_OPTION_BASE_CLASS,
                      current
                        ? "border-primary bg-primary-soft font-semibold text-primary"
                        : "border-border bg-bg text-fg hover:bg-surface"
                    )}
                  >
                    <span className="truncate">{item.label}</span>
                    {current && <CheckIcon width={16} height={16} className="shrink-0" />}
                  </Link>
                </li>
              )
            })}
          </ul>
        </section>

        <section aria-labelledby="explore-sheet-sort-heading" className="mt-6">
          <h3 id="explore-sheet-sort-heading" className="text-sm font-semibold text-fg">
            Sắp xếp
          </h3>
          <ul className="mt-2 space-y-1">
            {DISCOVERY_SORTS.map((item) => {
              const current = item.value === filters.sort
              return (
                <li key={item.value}>
                  <Link
                    href={sheetDiscoveryHref({ ...keep, sort: item.value })}
                    aria-current={current ? "page" : undefined}
                    onClick={() => applyFiltersAndClose({ ...keep, sort: item.value })}
                    className={cn(
                      LIST_OPTION_BASE_CLASS,
                      current ? "bg-primary-soft font-semibold text-primary" : "text-fg hover:bg-surface"
                    )}
                  >
                    <span className="inline-flex size-5 shrink-0 items-center justify-center">
                      {current && <CheckIcon width={16} height={16} />}
                    </span>
                    <span>{item.label}</span>
                  </Link>
                </li>
              )
            })}
          </ul>
        </section>

        <section aria-labelledby="explore-sheet-category-heading" className="mt-6">
          <h3 id="explore-sheet-category-heading" className="text-sm font-semibold text-fg">
            {activeCategoryName ? `Danh mục: ${activeCategoryName}` : "Danh mục"}
          </h3>
          <ul className="mt-2 space-y-1">
            {categoryItems.map((item) => {
              const current = filters.category === item.slug
              return (
                <li key={item.slug ?? "all"}>
                  <Link
                    href={sheetDiscoveryHref({ ...keep, category: item.slug })}
                    aria-current={current ? "page" : undefined}
                    onClick={() => applyFiltersAndClose({ ...keep, category: item.slug })}
                    className={cn(
                      LIST_OPTION_BASE_CLASS,
                      current ? "bg-primary-soft font-semibold text-primary" : "text-fg hover:bg-surface"
                    )}
                  >
                    <span className="inline-flex size-5 shrink-0 items-center justify-center">
                      {current && <CheckIcon width={16} height={16} />}
                    </span>
                    <span>{item.name}</span>
                  </Link>
                </li>
              )
            })}
          </ul>
        </section>

        <DialogFooter className="mt-6 border-t border-border pt-4">
          {activeCount > 0 && (
            <Link
              href={sheetDiscoveryHref({ type: filters.type })}
              onClick={() =>
                applyFiltersAndClose({
                  type: filters.type,
                  category: null,
                  q: null,
                  status: DEFAULT_DISCOVERY.status,
                  sort: DEFAULT_DISCOVERY.sort,
                })
              }
              className={buttonClass({ variant: "secondary", full: true })}
            >
              Đặt lại bộ lọc
            </Link>
          )}
          <DialogClose asChild>
            <button
              type="button"
              className={buttonClass({ variant: activeCount > 0 ? "primary" : "secondary", full: true })}
            >
              Xem {countText}
            </button>
          </DialogClose>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
