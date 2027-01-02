import clsx from "clsx"
import Link from "next/link"

import { CampaignCard } from "@/components/CampaignCard"
import { SampleCampaignCard } from "@/components/demo/SampleCampaignCard"
import { SAMPLE_CARD_COVER_SIZES } from "@/components/demo/SampleProjectCover"
import { buttonClass, ButtonLink } from "@/components/ui/Button"
import { Dropdown } from "@/components/ui/Dropdown"
import { EmptyState } from "@/components/ui/EmptyState"
import {
  CheckIcon,
  ChevronDownIcon,
  ClockIcon,
  CloseIcon,
  HeartIcon,
  SearchIcon,
  ShieldIcon,
  SparkIcon,
} from "@/components/ui/icons"
import { ScrollRow } from "@/components/ui/ScrollRow"
import { SegmentedNav } from "@/components/ui/Tabs"
import { TagLink } from "@/components/ui/Tag"
import { siteOrigin } from "@/lib/auth/origin"
import {
  categoriesFor,
  DEFAULT_DISCOVERY,
  DISCOVERY_MAX_PAGE,
  DISCOVERY_PAGE_SIZE,
  DISCOVERY_SORTS,
  DISCOVERY_STATUSES,
  discoveryHref,
  isDiscoveryHighlightSort,
  listCampaignStatementFreshness,
  listPublicCampaigns,
  loadCachedPublicCategories,
  parseDiscoveryFilters,
  type CampaignType,
  type Db,
  type DiscoveryFilters,
} from "@/lib/campaigns"
import { SPONSOR_MATCH_BATCH_MAX_IDS } from "@/lib/sponsor-matching"
import { filterSponsorMatchCandidateIds, listPublicSponsorMatchBadges } from "@/lib/sponsor-matching.server"
import { safeJsonLd } from "@/lib/jsonld"
import { listMoneyTotals, raisedAmount } from "@/lib/statement"
import { dbAs, dbService } from "@/lib/supabase"
import { isTingeeConfigured } from "@/server/channels/tingee/config"
import { listRealtimeCampaignIds } from "@/server/channels/tingee/public-status"

import {
  buildExploreQuickFilterItems,
  buildExploreSearchHiddenInputs,
  EXPLORE_TRUST_FILTER_OPTIONS,
  exploreDiscoveryHref,
  filterActiveLiveCampaigns,
  filterCampaignsByTrustSignals,
  filterExploreSampleCampaigns,
  hasActiveTrustFilter,
  parseExploreTrustFilters,
  type ExploreQuickFilterKey,
} from "./explore-filters"
import { ExploreFilterSheet } from "./ExploreFilterSheet"
import { ExploreSearchBar } from "./ExploreSearchBar"

const DISCOVERY_TITLE = "Khám phá chiến dịch"
const DISCOVERY_DESCRIPTION = "Khám phá các chiến dịch từ thiện và dự án sáng tạo minh bạch từng đồng trên Give."

const TYPE_TABS: { value: CampaignType | null; label: string }[] = [
  { value: null, label: "Tất cả" },
  { value: "give", label: "Từ thiện" },
  { value: "back", label: "Dự án sáng tạo" },
]

const COUNT = new Intl.NumberFormat("vi-VN")

/** Lets the category button shrink in the filter row from 768px (see MenuSummary). */
const SHRINK = "md:min-w-0 md:shrink"

const ACTIVE_DROPDOWN_SUMMARY_CLASS = "border-primary bg-primary-soft font-semibold text-primary hover:bg-primary-soft"

/** The id of the n-th card (1-based), so "Xem thêm" can land on the first new one. */
const cardId = (n: number) => `chien-dich-${n}`

function QuickFilterIcon({ filterKey, active }: { filterKey: ExploreQuickFilterKey; active: boolean }) {
  switch (filterKey) {
    case "crowdfunding":
      return <SparkIcon width={16} height={16} className={clsx("shrink-0", !active && "text-accent")} />
    case "prelaunch":
      return <ClockIcon width={16} height={16} className={clsx("shrink-0", !active && "text-primary")} />
    case "charity":
      return <HeartIcon width={16} height={16} className={clsx("shrink-0", !active && "text-primary")} />
    case "all":
      return active ? <CheckIcon width={16} height={16} className="shrink-0" /> : null
  }
}

/**
 * A menu of links, the current one checked (inside a Dropdown). The items
 * stack with no gap, so the focus ring is drawn inside each, 2px in from its
 * edge (DESIGN.md 6, Focus ring).
 */
function MenuLinks({ label, items }: { label: string; items: { href: string; label: string; current: boolean }[] }) {
  return (
    <nav aria-label={label}>
      <ul>
        {items.map((item) => (
          <li key={item.href}>
            <Link
              href={item.href}
              aria-current={item.current ? "page" : undefined}
              className={clsx(
                "flex min-h-11 items-center gap-3 rounded px-2 text-sm focus-visible:-outline-offset-4",
                item.current ? "bg-primary-soft font-semibold text-primary" : "text-fg hover:bg-surface"
              )}
            >
              <span className="inline-flex size-5 shrink-0 items-center justify-center">
                {item.current && <CheckIcon width={16} height={16} />}
              </span>
              {item.label}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  )
}

/** Where a menu button's name starts to show (literal classes for Tailwind). */
const NAME_FROM = {
  lg: "sr-only lg:not-sr-only lg:whitespace-nowrap",
  xl: "sr-only xl:not-sr-only xl:whitespace-nowrap",
} as const

/**
 * A menu button's text: "Name: value". Below `nameFrom` (1024px for status, or
 * 1280px for category and sort so the longest Discovery 2.0 sort label fits at
 * 1024px) only the value shows (the name is still read out), so the row fits;
 * with no value, just the name.
 * From 768px the row does not scroll, so the category button may shrink and
 * cut its text with an ellipsis when the longest values meet (SHRINK; the
 * category also shows in "Đang lọc"); status and sort always show in full.
 */
function MenuSummary({
  name,
  value,
  nameFrom = "lg",
}: {
  name: string
  value: string | null
  nameFrom?: keyof typeof NAME_FROM
}) {
  return (
    <>
      <span className="relative min-w-0 truncate">
        {value ? (
          <>
            <span className={NAME_FROM[nameFrom]}>{name}: </span>
            {value}
          </>
        ) : (
          name
        )}
      </span>
      <ChevronDownIcon width={16} height={16} className="shrink-0" />
    </>
  )
}

async function loadRealtimeCampaignIds(publicCampaignIds: readonly string[]): Promise<Set<string>> {
  if (publicCampaignIds.length === 0 || !isTingeeConfigured()) return new Set()
  try {
    return await listRealtimeCampaignIds(dbService(), publicCampaignIds)
  } catch (error: unknown) {
    console.error("campaigns page: realtime reconciliation status lookup failed", error)
    return new Set()
  }
}

async function loadDiscoveryData(db: Db, rawFilters: DiscoveryFilters, requestedLimit: number) {
  if (rawFilters.category === null) {
    // With no category filter, listPublicCampaigns never inspects categories, so
    // cached categories and discovery execute in parallel (matching HomePage #774).
    const [categories, rawPage] = await Promise.all([
      loadCachedPublicCategories(),
      listPublicCampaigns(db, rawFilters, [], requestedLimit),
    ])
    const visibleCategories = rawFilters.type ? categoriesFor(categories, rawFilters.type) : categories
    return { categories, visibleCategories, category: null, filters: rawFilters, rawPage }
  }

  const categories = await loadCachedPublicCategories()
  const visibleCategories = rawFilters.type ? categoriesFor(categories, rawFilters.type) : categories
  const category = visibleCategories.find((c) => c.slug === rawFilters.category) ?? null
  const filters = { ...rawFilters, category: category?.slug ?? null }
  const rawPage = await listPublicCampaigns(db, filters, categories, requestedLimit)
  return { categories, visibleCategories, category, filters, rawPage }
}

/**
 * Discovery (DESIGN.md 8): H1 and one line, the filter bar (one row: the
 * type control, the "Danh mục" and "Trạng thái" menus, then the result count
 * and the "Sắp xếp" menu on the right), the active filters, the card grid and
 * "Xem thêm". Every control is a link, so the state lives in the URL
 * (type, category, q, status, sort, page) and the server filters, sorts and
 * pages (lib/campaigns.ts, give.discover_campaigns). Page N shows the first N
 * pages of cards.
 */
export async function CampaignsContent({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const resolvedSearchParams = await searchParams
  const rawFilters = parseDiscoveryFilters(resolvedSearchParams)
  const trustFilters = parseExploreTrustFilters(resolvedSearchParams)
  const hasTrustFilter = hasActiveTrustFilter(trustFilters)
  const db = dbAs()
  // `listPublicCampaigns` fetches cumulative `LIMIT (page * PAGE_SIZE)` from row 1 (no SQL OFFSET).
  // When a full page drops newly-expired `live` rows before cron finalizes them, top up once so page N stays full.
  const requestedLimit = rawFilters.page * DISCOVERY_PAGE_SIZE
  const loaded = await loadDiscoveryData(db, rawFilters, requestedLimit)
  const { categories, visibleCategories, category, filters } = loaded
  let { rawPage } = loaded
  let filteredLive = filterActiveLiveCampaigns(rawPage.campaigns, filters.status)
  if (
    filteredLive.droppedCount > 0 &&
    rawPage.campaigns.length >= requestedLimit &&
    rawPage.total > rawPage.campaigns.length
  ) {
    const topUpLimit = Math.min(DISCOVERY_MAX_PAGE * DISCOVERY_PAGE_SIZE, requestedLimit + filteredLive.droppedCount)
    if (topUpLimit > requestedLimit) {
      rawPage = await listPublicCampaigns(db, filters, categories, topUpLimit)
      filteredLive = filterActiveLiveCampaigns(rawPage.campaigns, filters.status)
    }
  }
  const baseCampaigns = filteredLive.campaigns.slice(0, requestedLimit)
  const baseTotal =
    rawPage.campaigns.length >= rawPage.total
      ? filteredLive.campaigns.length
      : Math.max(baseCampaigns.length, rawPage.total - filteredLive.droppedCount)
  const nonPrelaunchIds = baseCampaigns.filter((c) => c.status !== "approved").map((c) => c.id)
  const sponsorMatchCandidateIds = filterSponsorMatchCandidateIds(baseCampaigns)
  const [totals, statementFreshness, realtimeCampaignIds, sponsorMatches] = await Promise.all([
    listMoneyTotals(db, nonPrelaunchIds),
    filters.sort === "recently_audited"
      ? listCampaignStatementFreshness(db, nonPrelaunchIds)
      : Promise.resolve(new Map<string, string>()),
    loadRealtimeCampaignIds(nonPrelaunchIds),
    listPublicSponsorMatchBadges(db, sponsorMatchCandidateIds),
  ])
  const campaigns = filterCampaignsByTrustSignals(baseCampaigns, trustFilters, {
    sponsorMatches,
    realtimeCampaignIds,
  })
  const total = hasTrustFilter ? campaigns.length : baseTotal
  const status = DISCOVERY_STATUSES.find((s) => s.value === filters.status) ?? DISCOVERY_STATUSES[0]
  const sort = DISCOVERY_SORTS.find((s) => s.value === filters.sort) ?? DISCOVERY_SORTS[0]
  const filtered = Boolean(category || filters.q || hasTrustFilter)
  const hasFilter = Boolean(
    filters.type ||
    category ||
    filters.q ||
    hasTrustFilter ||
    filters.status !== DEFAULT_DISCOVERY.status ||
    isDiscoveryHighlightSort(filters.sort)
  )
  // What every link keeps; a change of filter or order starts again at page 1.
  const keep = {
    type: filters.type,
    category: filters.category,
    q: filters.q,
    status: filters.status,
    sort: filters.sort,
    match: trustFilters.match,
    realtime: trustFilters.realtime,
  }
  const searchHiddenInputs = buildExploreSearchHiddenInputs(keep)
  const quickFilters = buildExploreQuickFilterItems(filters, keep)
  const shown = campaigns.length
  const sponsorCapReached = trustFilters.match && sponsorMatchCandidateIds.length >= SPONSOR_MATCH_BATCH_MAX_IDS
  const hasMoreBaseRows = baseCampaigns.length < baseTotal
  const more = hasTrustFilter
    ? hasMoreBaseRows && filters.page < DISCOVERY_MAX_PAGE && !sponsorCapReached
    : shown < total && filters.page < DISCOVERY_MAX_PAGE
  const hasUnscannedTrustRows = hasTrustFilter && (hasMoreBaseRows || sponsorCapReached)
  const canShowSamples = shown === 0 && !category && !hasTrustFilter && !isDiscoveryHighlightSort(filters.sort)
  const sampleFallback = canShowSamples
    ? filterExploreSampleCampaigns({ type: filters.type, q: filters.q, status: filters.status })
    : []
  const countText =
    sampleFallback.length > 0 ? `${COUNT.format(sampleFallback.length)} dự án` : `${COUNT.format(total)} chiến dịch`

  const origin = siteOrigin()
  const baseUrl = origin ? origin.replace(/\/+$/, "") : ""
  const toAbsoluteUrl = (path: string) => (baseUrl ? `${baseUrl}${path}` : path)

  const breadcrumbItems: { name: string; href: string }[] = [
    { name: "Trang chủ", href: "/" },
    { name: DISCOVERY_TITLE, href: "/chien-dich" },
    ...(filters.type
      ? [
          {
            name: filters.type === "give" ? "Từ thiện" : "Dự án sáng tạo",
            href: discoveryHref({ type: filters.type }),
          },
        ]
      : []),
    ...(category
      ? [
          {
            name: category.name,
            href: discoveryHref({ type: filters.type, category: category.slug }),
          },
        ]
      : []),
  ]
  const breadcrumbJsonLd = {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: breadcrumbItems.map((item, index) => ({
      "@type": "ListItem",
      position: index + 1,
      name: item.name,
      item: toAbsoluteUrl(item.href),
    })),
  }
  const collectionJsonLd = {
    "@context": "https://schema.org",
    "@type": "CollectionPage",
    name: `${DISCOVERY_TITLE} · Give`,
    description: DISCOVERY_DESCRIPTION,
    url: toAbsoluteUrl("/chien-dich"),
    mainEntity: {
      "@type": "ItemList",
      numberOfItems: campaigns.length,
      itemListElement: campaigns.map((campaign, index) => ({
        "@type": "ListItem",
        position: index + 1,
        name: campaign.title,
        url: toAbsoluteUrl(`/chien-dich/${encodeURIComponent(campaign.slug)}`),
      })),
    },
  }

  return (
    <div className="container-page pt-6 sm:pt-12">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: safeJsonLd(breadcrumbJsonLd) }} />
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: safeJsonLd(collectionJsonLd) }} />
      <h1 className="text-h1-phone tracking-tight sm:text-h1">Khám phá chiến dịch</h1>
      <p className="mt-2 max-w-[68ch] text-muted">Ủng hộ một hoàn cảnh, hoặc đồng hành cùng một dự án sáng tạo.</p>

      <nav aria-label="Khám phá nhanh gọi vốn" data-explore-quick-filters className="mt-4">
        <ul className="flex flex-wrap items-center gap-2">
          {quickFilters.map((item) => (
            <li key={item.key}>
              <Link
                href={item.href}
                aria-current={item.active ? "page" : undefined}
                data-quick-filter={item.key}
                data-active={item.active ? "true" : "false"}
                className={clsx(
                  "inline-flex min-h-11 items-center gap-1.5 rounded border px-3 text-sm transition-colors duration-150 motion-reduce:transition-none",
                  item.active
                    ? item.tone === "accent"
                      ? "border-accent bg-accent-soft font-semibold text-accent"
                      : "border-primary bg-primary-soft font-semibold text-primary"
                    : "border-border bg-raised font-medium text-fg hover:bg-surface active:bg-surface"
                )}
              >
                <QuickFilterIcon filterKey={item.key} active={item.active} />
                <span>{item.label}</span>
              </Link>
            </li>
          ))}
        </ul>
      </nav>

      <ExploreSearchBar
        initialQuery={filters.q ?? ""}
        hiddenInputs={searchHiddenInputs}
        clearHref={exploreDiscoveryHref({ ...keep, q: null })}
      />

      <div
        data-explore-filter-bar
        className="mt-4 flex flex-col gap-3 border-b border-border pb-4 sm:mt-5 sm:pb-5 md:flex-row md:items-center md:gap-2 lg:gap-3"
      >
        <SegmentedNav
          label="Loại chiến dịch"
          className="w-fit max-w-full overflow-x-auto"
          items={TYPE_TABS.map((tab) => ({
            href: exploreDiscoveryHref({ ...keep, type: tab.value, category: null }),
            label: tab.label,
            current: filters.type === tab.value,
          }))}
        />

        <div className="flex items-center justify-between gap-3 md:hidden">
          <p className="min-w-0 truncate text-sm text-muted tabular-nums">
            <span className="font-semibold text-fg">{countText}</span>
            {" · "}
            <span>{status.label}</span>
          </p>
          <ExploreFilterSheet
            filters={filters}
            trustFilters={trustFilters}
            categories={visibleCategories}
            activeCategoryName={category?.name ?? null}
            statusLabel={status.label}
            sortLabel={sort.label}
            countText={countText}
          />
        </div>

        <div className="hidden min-w-0 flex-1 items-center gap-2 md:flex lg:gap-3">
          <Dropdown
            title="Danh mục"
            className={SHRINK}
            summaryClassName={clsx("max-w-60 bg-raised md:max-w-full", category && ACTIVE_DROPDOWN_SUMMARY_CLASS)}
            summary={<MenuSummary name="Danh mục" value={category?.name ?? null} nameFrom="xl" />}
          >
            <MenuLinks
              label="Danh mục"
              items={[
                { slug: null, name: "Mọi danh mục" },
                ...visibleCategories.map((c) => ({ slug: c.slug as string | null, name: c.name })),
              ].map((item) => ({
                href: exploreDiscoveryHref({ ...keep, category: item.slug }),
                label: item.name,
                current: filters.category === item.slug,
              }))}
            />
          </Dropdown>
          <Dropdown
            title="Trạng thái"
            summaryClassName={clsx(
              "bg-raised",
              filters.status !== DEFAULT_DISCOVERY.status && ACTIVE_DROPDOWN_SUMMARY_CLASS
            )}
            summary={<MenuSummary name="Trạng thái" value={status.label} />}
          >
            <MenuLinks
              label="Trạng thái"
              items={DISCOVERY_STATUSES.map((s) => ({
                href: exploreDiscoveryHref({ ...keep, status: s.value }),
                label: s.label,
                current: s.value === filters.status,
              }))}
            />
          </Dropdown>
          <div className="ml-auto flex shrink-0 items-center gap-4 pl-2">
            <p className="hidden shrink-0 text-sm text-muted tabular-nums lg:block">{countText}</p>
            <Dropdown
              title="Sắp xếp"
              panelClassName="md:right-0 md:left-auto"
              summaryClassName={clsx(
                "bg-raised",
                filters.sort !== DEFAULT_DISCOVERY.sort && ACTIVE_DROPDOWN_SUMMARY_CLASS
              )}
              summary={<MenuSummary name="Sắp xếp" value={sort.label} nameFrom="xl" />}
            >
              <MenuLinks
                label="Sắp xếp"
                items={DISCOVERY_SORTS.map((s) => ({
                  href: exploreDiscoveryHref({ ...keep, sort: s.value }),
                  label: s.label,
                  current: s.value === filters.sort,
                }))}
              />
            </Dropdown>
          </div>
        </div>
      </div>

      {visibleCategories.length > 0 && (
        <nav aria-label="Chọn nhanh danh mục" data-explore-category-strip className="mt-3">
          <ScrollRow as="ul" ringRoom fadeClassName="" className="gap-2 py-1">
            <li className="shrink-0">
              <Link
                href={exploreDiscoveryHref({ ...keep, category: null })}
                aria-current={filters.category === null ? "page" : undefined}
                className={clsx(
                  "inline-flex min-h-11 shrink-0 items-center rounded border px-3 text-sm whitespace-nowrap transition-colors duration-150 motion-reduce:transition-none",
                  filters.category === null
                    ? "border-primary bg-primary-soft font-semibold text-primary"
                    : "border-border bg-raised font-medium text-fg hover:bg-surface"
                )}
              >
                Mọi danh mục
              </Link>
            </li>
            {visibleCategories.map((item) => {
              const current = filters.category === item.slug
              return (
                <li key={item.slug} className="shrink-0">
                  <Link
                    href={exploreDiscoveryHref({ ...keep, category: item.slug })}
                    aria-current={current ? "page" : undefined}
                    className={clsx(
                      "inline-flex min-h-11 shrink-0 items-center rounded border px-3 text-sm whitespace-nowrap transition-colors duration-150 motion-reduce:transition-none",
                      current
                        ? "border-primary bg-primary-soft font-semibold text-primary"
                        : "border-border bg-raised font-medium text-fg hover:bg-surface"
                    )}
                  >
                    {item.name}
                  </Link>
                </li>
              )
            })}
          </ScrollRow>
        </nav>
      )}

      <div
        data-explore-trust-filters
        role="group"
        aria-label="Bộ lọc tin cậy"
        className="mt-2 flex flex-wrap items-center gap-2"
      >
        {EXPLORE_TRUST_FILTER_OPTIONS.map((option) => {
          const active = trustFilters[option.key]
          const nextTrust = { ...trustFilters, [option.key]: !active }
          return (
            <Link
              key={option.key}
              href={exploreDiscoveryHref({ ...keep, ...nextTrust })}
              aria-current={active ? "page" : undefined}
              data-trust-filter={option.key}
              data-active={active ? "true" : "false"}
              className={clsx(
                "inline-flex min-h-11 items-center gap-1.5 rounded border px-3 text-sm transition-colors duration-150 motion-reduce:transition-none",
                active
                  ? "border-primary bg-primary-soft font-semibold text-primary"
                  : "border-border bg-raised font-medium text-fg hover:bg-surface"
              )}
            >
              {active ? (
                <CheckIcon width={16} height={16} className="shrink-0" />
              ) : option.key === "match" ? (
                <SparkIcon width={16} height={16} className="shrink-0 text-primary" />
              ) : (
                <ShieldIcon width={16} height={16} className="shrink-0 text-primary" />
              )}
              <span>{option.label}</span>
            </Link>
          )
        })}
      </div>

      <p className="mt-3 hidden text-sm text-muted tabular-nums md:block lg:hidden">{countText}</p>

      {filtered && (
        <div className="mt-4 flex flex-wrap items-center gap-2 text-sm">
          <span className="text-muted">Đang lọc:</span>
          {category && (
            <TagLink
              href={exploreDiscoveryHref({ ...keep, category: null })}
              aria-label={`Bỏ lọc danh mục ${category.name}`}
            >
              {category.name}
              <CloseIcon width={16} height={16} />
            </TagLink>
          )}
          {filters.q && (
            <TagLink href={exploreDiscoveryHref({ ...keep, q: null })} aria-label={`Bỏ tìm “${filters.q}”`}>
              “{filters.q}”
              <CloseIcon width={16} height={16} />
            </TagLink>
          )}
          {EXPLORE_TRUST_FILTER_OPTIONS.map((option) =>
            trustFilters[option.key] ? (
              <TagLink
                key={option.key}
                href={exploreDiscoveryHref({ ...keep, [option.key]: false })}
                aria-label={option.removeAriaLabel}
              >
                {option.label}
                <CloseIcon width={16} height={16} />
              </TagLink>
            ) : null
          )}
          <Link
            href={exploreDiscoveryHref({ ...keep, category: null, q: null, match: false, realtime: false })}
            className="inline-flex min-h-11 items-center link"
          >
            Xoá tất cả
          </Link>
        </div>
      )}

      <section className="mt-6" aria-labelledby="results-heading">
        <h2 id="results-heading" className="sr-only">
          Kết quả
        </h2>
        {shown > 0 ? (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 lg:gap-6">
            {campaigns.map((campaign, index) => {
              const t = totals.get(campaign.id)
              return (
                <CampaignCard
                  key={campaign.id}
                  id={cardId(index + 1)}
                  className="scroll-mt-24"
                  campaign={campaign}
                  raised={raisedAmount(t, campaign.type)}
                  people={t ? (campaign.type === "give" ? t.supporters_count : t.backers_count) : undefined}
                  priority={index === 0}
                  lastStatementAt={statementFreshness.get(campaign.id) ?? null}
                  isRealtimeReconciled={realtimeCampaignIds.has(campaign.id)}
                  sponsorMatch={sponsorMatches.get(campaign.id) ?? null}
                />
              )
            })}
          </div>
        ) : sampleFallback.length > 0 ? (
          <div data-discovery-sample-showcase className="space-y-6">
            <div data-discovery-sample-grid className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 lg:gap-6">
              {sampleFallback.map((dataset, index) => (
                <SampleCampaignCard
                  key={dataset.overview.slug}
                  dataset={dataset}
                  priority={index === 0}
                  sizes={SAMPLE_CARD_COVER_SIZES}
                />
              ))}
            </div>
          </div>
        ) : hasTrustFilter && more ? (
          <EmptyState
            title={`Chưa có chiến dịch khớp trong ${COUNT.format(baseCampaigns.length)} chiến dịch đầu`}
            icon={<SearchIcon width={40} height={40} />}
            action={
              <div className="flex flex-col items-center gap-2 sm:flex-row sm:gap-4">
                <Link
                  href={exploreDiscoveryHref({ ...keep, page: filters.page + 1 })}
                  className={buttonClass({ variant: "primary" })}
                >
                  Xem thêm
                </Link>
                <Link href="/chien-dich" className={buttonClass({ variant: "secondary" })}>
                  Xoá bộ lọc
                </Link>
              </div>
            }
          >
            Tải thêm chiến dịch để tiếp tục lọc, hoặc thử từ khoá và danh mục khác.
          </EmptyState>
        ) : hasFilter ? (
          <EmptyState
            title="Không có chiến dịch nào khớp bộ lọc"
            icon={<SearchIcon width={40} height={40} />}
            action={
              <div className="flex flex-col items-center gap-2 sm:flex-row sm:gap-4">
                <Link href="/chien-dich" className={buttonClass({ variant: "secondary" })}>
                  Xoá bộ lọc
                </Link>
                <Link href="/trai-nghiem" className="inline-flex min-h-11 items-center link">
                  Xem trang trải nghiệm →
                </Link>
              </div>
            }
          >
            Thử từ khoá ngắn hơn, chọn danh mục hoặc trạng thái khác.
          </EmptyState>
        ) : (
          <EmptyState
            title="Chưa có chiến dịch nào đang gây quỹ"
            action={<ButtonLink href="/tao-chien-dich">Tạo chiến dịch của bạn</ButtonLink>}
          >
            Chiến dịch hiện ở đây ngay khi được duyệt.
          </EmptyState>
        )}
        {shown > 0 && (
          <div className="mt-12 flex flex-col items-center gap-3 text-center">
            <p className="text-sm text-muted">
              {hasUnscannedTrustRows
                ? `Tìm thấy ${COUNT.format(shown)} chiến dịch trong ${COUNT.format(baseCampaigns.length)} chiến dịch đã tải`
                : `Đang xem ${COUNT.format(shown)} trên ${countText}`}
            </p>
            {more ? (
              <Link
                href={exploreDiscoveryHref({ ...keep, page: filters.page + 1 }, cardId(shown + 1))}
                className={buttonClass({ variant: "secondary" })}
              >
                Xem thêm
              </Link>
            ) : (
              (hasTrustFilter ? hasMoreBaseRows || sponsorCapReached : shown < total) && (
                <p className="text-sm text-muted">Chọn thêm bộ lọc để xem các chiến dịch còn lại.</p>
              )
            )}
          </div>
        )}
      </section>

      <div className="mt-12 space-y-4">
        <aside
          aria-labelledby="explore-creator-strip-heading"
          data-explore-creator-strip
          className="flex flex-col gap-4 rounded-md border border-border bg-surface p-4 sm:px-6 sm:py-5 lg:flex-row lg:items-center lg:justify-between lg:gap-6"
        >
          <div className="flex min-w-0 items-start gap-3">
            <SparkIcon width={20} height={20} className="mt-0.5 shrink-0 text-accent" />
            <div className="min-w-0">
              <h2 id="explore-creator-strip-heading" className="text-base font-semibold text-fg">
                Bạn đang chuẩn bị dự án gọi vốn?
              </h2>
              <p className="mt-1 max-w-[68ch] text-sm text-muted">
                0% phí nền tảng, nhận tiền trực tiếp qua VietQR và công cụ tính điểm hòa vốn miễn phí cho nhà sáng tạo
                Việt.
              </p>
            </div>
          </div>
          <div className="flex shrink-0 flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center sm:gap-3">
            <Link
              href="/nha-sang-tao"
              data-explore-creator-program-link
              className={buttonClass({ variant: "secondary", className: "min-h-11 shrink-0 max-sm:w-full" })}
            >
              Nhà sáng tạo tiên phong
            </Link>
            <Link
              href="/du-toan-goi-von"
              data-explore-creator-calculator-link
              className={buttonClass({ variant: "secondary", className: "min-h-11 shrink-0 max-sm:w-full" })}
            >
              Dự toán gọi vốn
            </Link>
          </div>
        </aside>

        <aside
          aria-labelledby="explore-verify-strip-heading"
          data-explore-verify-strip
          className="flex flex-col gap-3 rounded-md border border-border bg-surface p-4 sm:flex-row sm:items-center sm:justify-between sm:gap-6 sm:px-6 sm:py-5"
        >
          <div className="flex min-w-0 items-start gap-3">
            <ShieldIcon width={20} height={20} className="mt-0.5 shrink-0 text-primary" />
            <div className="min-w-0">
              <h2 id="explore-verify-strip-heading" className="text-base font-semibold text-fg">
                Kiểm tra bài kêu gọi ngoài Give?
              </h2>
              <p className="mt-1 max-w-[68ch] text-sm text-muted">
                Dán liên kết hoặc nội dung bài kêu gọi từ mạng xã hội để rà soát nhanh dấu hiệu rủi ro miễn phí.
              </p>
            </div>
          </div>
          <Link
            href="/kiem-tra"
            data-explore-verify-link
            className={buttonClass({ variant: "secondary", className: "min-h-11 shrink-0 max-sm:w-full" })}
          >
            Kiểm tra ngay
          </Link>
        </aside>
      </div>
    </div>
  )
}
