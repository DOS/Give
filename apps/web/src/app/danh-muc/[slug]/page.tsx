import clsx from "clsx"
import type { Metadata } from "next"
import Link from "next/link"
import { notFound } from "next/navigation"
import { cache } from "react"

import { CampaignCard } from "@/components/CampaignCard"
import { Badge, type BadgeTone } from "@/components/ui/Badge"
import { buttonClass, ButtonLink } from "@/components/ui/Button"
import { Dropdown } from "@/components/ui/Dropdown"
import { EmptyState } from "@/components/ui/EmptyState"
import { CheckIcon, ChevronDownIcon, CloseIcon, SearchIcon, ShieldIcon } from "@/components/ui/icons"
import { InfoTip } from "@/components/ui/InfoTip"
import { FilterNav, SegmentedNav } from "@/components/ui/Tabs"
import { TagLink } from "@/components/ui/Tag"
import { siteOrigin } from "@/lib/auth/origin"
import {
  DISCOVERY_HIGHLIGHT_PILLS,
  DISCOVERY_SORTS,
  DISCOVERY_STATUSES,
  isPublicStatus,
  listCampaignStatementFreshness,
  listPublicCampaigns,
  loadCachedPublicCategories,
  type Category,
  type DiscoverySort,
  type DiscoveryStatus,
} from "@/lib/campaigns"
import { buildCategoryCauseCardModel, buildCategoryCauseShareCaption } from "@/lib/category-cause-card"
import { categoryFeedTitle, categoryJsonFeedPath, categoryRssFeedPath } from "@/lib/category-feeds"
import {
  buildCategoryBenchmarksMap,
  buildCategoryHubBreadcrumbJsonLd,
  buildCategoryHubJsonLd,
  CATEGORIES_INDEX_TITLE,
  CATEGORY_APPLIES_TO_LABELS,
  CATEGORY_HUB_MAX_PAGE,
  CATEGORY_HUB_PAGE_SIZE,
  CATEGORY_HUB_TYPES,
  categoryHubHref,
  categoryHubMetaDescription,
  constrainCategoryHubFilters,
  DEFAULT_CATEGORY_HUB_FILTERS,
  findActiveCategoryBySlug,
  isValidCategorySlug,
  parseCategoryHubFilters,
  resolveCategoryBenchmark,
  type CategoryBenchmark,
} from "@/lib/category-hubs"
import { formatVnd } from "@/lib/format"
import { safeJsonLd } from "@/lib/jsonld"
import { loadOpenTransparencyLedger } from "@/lib/open-transparency-ledger"
import { listMoneyTotals, raisedAmount, type MoneyTotals } from "@/lib/statement"
import { dbAs } from "@/lib/supabase"

import { filterActiveLiveCampaigns } from "../../chien-dich/explore-filters"
import { CategoryEmbedDisclosure } from "./CategoryEmbedDisclosure"
import { CategoryFilterSheet } from "./CategoryFilterSheet"
import { CategoryShareKit } from "./CategoryShareKit"

// RootLayout reads headers()/cookies() for CSP and session chrome, so route-segment ISR is bypassed;
// public transparency ledger benchmarks are cached for 300s at the data layer via unstable_cache.
const COUNT = new Intl.NumberFormat("vi-VN")

const ACTIVE_DROPDOWN_SUMMARY_CLASS = "border-primary bg-primary-soft font-semibold text-primary hover:bg-primary-soft"

/** The id of the n-th card (1-based), so "Xem thêm" can land on the first new one. */
const cardId = (n: number) => `chien-dich-${n}`

const loadActiveCategories = cache(async (): Promise<Category[]> => loadCachedPublicCategories())

function formatCount(value: number): string {
  return COUNT.format(value)
}

function appliesToTone(appliesTo: Category["applies_to"]): BadgeTone {
  if (appliesTo === "give") return "brand"
  if (appliesTo === "back") return "accent"
  return "neutral"
}

function explainedPercentClass(percent: number | null, unexplainedOutCount: number): string {
  if (percent === null) return "text-muted"
  if (percent === 100 && unexplainedOutCount === 0) return "text-primary"
  return "text-warning"
}

function statusCompatibleSort(status: DiscoveryStatus, currentSort: DiscoverySort): DiscoverySort {
  if (status !== "live" && (currentSort === "ending_soon" || currentSort === "almost_funded")) {
    return DEFAULT_CATEGORY_HUB_FILTERS.sort
  }
  return currentSort
}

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

const NAME_FROM = {
  lg: "sr-only lg:not-sr-only lg:whitespace-nowrap",
  xl: "sr-only xl:not-sr-only xl:whitespace-nowrap",
} as const

function MenuSummary({
  name,
  value,
  nameFrom = "lg",
}: {
  name: string
  value: string
  nameFrom?: keyof typeof NAME_FROM
}) {
  return (
    <>
      <span className="relative min-w-0 truncate">
        <span className={NAME_FROM[nameFrom]}>{name}: </span>
        {value}
      </span>
      <ChevronDownIcon width={16} height={16} className="shrink-0" />
    </>
  )
}

function CauseBenchmarkStrip({
  categoryName,
  benchmark,
  isTruncated,
  ledgerLimit,
}: {
  categoryName: string
  benchmark: CategoryBenchmark
  isTruncated: boolean
  ledgerLimit: number
}) {
  const explainedPercent = benchmark.disbursementsExplainedPercent
  const explainedClass = explainedPercentClass(explainedPercent, benchmark.unexplainedOutCount)
  const hasUnexplained = benchmark.unexplainedOutCount > 0

  const scopeNotes: string[] = []
  if (isTruncated) {
    scopeNotes.push(`Đang tổng hợp từ ${formatCount(ledgerLimit)} chiến dịch công khai đầu tiên trên hệ thống.`)
  }
  if (benchmark.excludedNonVndCampaignCount > 0) {
    scopeNotes.push(
      `Các tổng tiền chỉ tính bằng VND (${formatCount(benchmark.excludedNonVndCampaignCount)} chiến dịch dùng đơn vị tiền khác không cộng vào tổng VND).`
    )
  }

  return (
    <section
      aria-labelledby="category-benchmark-heading"
      data-category-kpi="live"
      className="mt-12 min-w-0 card p-4 sm:p-6 lg:mt-16"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-3">
          <span className="inline-flex size-10 shrink-0 items-center justify-center rounded bg-primary-soft text-primary">
            <ShieldIcon width={20} height={20} />
          </span>
          <h2 id="category-benchmark-heading" className="min-w-0 text-h3 break-words">
            Minh bạch danh mục · {categoryName}
          </h2>
          <InfoTip
            id="category-benchmark-info"
            label={`Giải thích nguồn số liệu minh bạch của danh mục ${categoryName}`}
            variant="info"
            className="shrink-0"
          >
            <p>
              Số liệu được tổng hợp thực tế từ sao kê ngân hàng công khai của các chiến dịch thuộc danh mục này (theo
              Nghị định 93/2021), đã trừ khoản tự nạp và cam kết chưa thanh toán. Mức 100% chi tiêu đã giải trình chỉ
              hiển thị khi không còn khoản chi nào thiếu chứng từ.
            </p>
          </InfoTip>
        </div>
        <Link href="/minh-bach" className="inline-flex min-h-11 shrink-0 items-center text-sm link">
          Xem sổ cái công khai
        </Link>
      </div>

      <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-3 border-t border-border pt-3 lg:grid-cols-4 lg:gap-6">
        <div className="min-w-0">
          <dt className="text-sm font-medium text-muted">Chiến dịch công khai</dt>
          <dd
            className="mt-1 text-h3 font-bold text-fg tabular-nums sm:text-h2"
            data-category-kpi-metric="public-campaigns"
          >
            {formatCount(benchmark.campaignCount)}
          </dd>
          <dd className="mt-1 text-sm text-muted tabular-nums">
            {benchmark.campaignCount === 0
              ? "Chưa có chiến dịch công khai"
              : benchmark.liveCampaignCount > 0
                ? `${formatCount(benchmark.liveCampaignCount)} đang gây quỹ`
                : "Đã ghi nhận trên sao kê"}
          </dd>
        </div>

        <div className="min-w-0">
          <dt className="text-sm font-medium text-muted">Tiền đã nhận qua sao kê</dt>
          <dd
            className="mt-1 text-h3 font-bold break-words text-fg tabular-nums sm:text-h2"
            data-category-kpi-metric="verified-inflow"
          >
            {formatVnd(benchmark.verifiedInflowVnd)}
          </dd>
          {benchmark.disbursedVnd > 0 && (
            <dd className="mt-1 text-sm text-muted tabular-nums">Đã chi {formatVnd(benchmark.disbursedVnd)}</dd>
          )}
        </div>

        <div className="min-w-0">
          <dt className="text-sm font-medium text-muted">Chi tiêu đã giải trình</dt>
          <dd
            className={clsx("mt-1 text-h3 font-bold tabular-nums sm:text-h2", explainedClass)}
            data-category-kpi-metric="disbursements-explained"
          >
            {explainedPercent !== null ? `${explainedPercent}%` : "—"}
          </dd>
          {explainedPercent === null ? (
            <dd className="mt-1 text-sm text-muted">Chưa phát sinh khoản chi</dd>
          ) : hasUnexplained ? (
            <dd className="mt-1 text-sm font-medium text-warning tabular-nums">
              Còn {formatCount(benchmark.unexplainedOutCount)} khoản chưa giải trình
            </dd>
          ) : (
            <dd className="mt-1 text-sm text-muted tabular-nums">
              Đã giải trình {formatVnd(benchmark.explainedOutVnd)}
            </dd>
          )}
        </div>

        <div className="min-w-0">
          <dt className="text-sm font-medium text-muted">Lượt ủng hộ &amp; đồng hành</dt>
          <dd
            className="mt-1 text-h3 font-bold text-fg tabular-nums sm:text-h2"
            data-category-kpi-metric="contributors"
          >
            {formatCount(benchmark.contributorsCount)}
          </dd>
          {benchmark.publishedImpactReportCount > 0 && (
            <dd className="mt-1 text-sm text-muted tabular-nums">
              {formatCount(benchmark.publishedImpactReportCount)} báo cáo tổng kết
            </dd>
          )}
        </div>
      </dl>

      {scopeNotes.length > 0 && (
        <p className="mt-3 border-t border-border pt-3 text-sm text-muted" data-category-scope-notes>
          {scopeNotes.join(" ")}
        </p>
      )}
    </section>
  )
}

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const rawSlug = (await params).slug
  if (!isValidCategorySlug(rawSlug)) {
    return {
      title: "Không tìm thấy",
      robots: { index: false, follow: false },
    }
  }

  const categories = await loadActiveCategories()
  const category = findActiveCategoryBySlug(categories, rawSlug)
  if (!category) {
    return {
      title: "Không tìm thấy",
      robots: { index: false, follow: false },
    }
  }

  const description = categoryHubMetaDescription(category)
  const canonicalPath = categoryHubHref(category.slug)
  const ogImageUrl = `${canonicalPath}/opengraph-image`
  const rssPath = categoryRssFeedPath(category.slug)
  const jsonFeedPath = categoryJsonFeedPath(category.slug)
  const feedTitle = categoryFeedTitle(category.name)
  return {
    title: category.name,
    description,
    alternates: {
      canonical: canonicalPath,
      ...(rssPath && jsonFeedPath
        ? {
            types: {
              "application/rss+xml": [{ url: rssPath, title: feedTitle }],
              "application/feed+json": [{ url: jsonFeedPath, title: feedTitle }],
            },
          }
        : {}),
    },
    openGraph: {
      type: "website",
      siteName: "Give",
      locale: "vi_VN",
      title: `${category.name} · Give`,
      description,
      url: canonicalPath,
      images: [
        {
          url: ogImageUrl,
          width: 1200,
          height: 630,
          alt: `${category.name} · Give`,
        },
      ],
    },
    twitter: {
      card: "summary_large_image",
      title: `${category.name} · Give`,
      description,
      images: [ogImageUrl],
    },
  }
}

/**
 * Public Cause & Category SEO Hub (`/danh-muc/[slug]`, DOS/Give#442).
 *
 * Strictly anonymous `dbAs()` only:
 * - Validates `slug` strictly against active `give.categories` (returns 404 via `notFound()`).
 * - Displays honest VND transparency benchmarks from `loadOpenTransparencyLedger()`
 *   (hides KPI strip cleanly when `ledger === null`; never fabricates `0 ₫`).
 * - Applies strict allowlisted `?type=`, `?status=`, `?sort=`, `?page=` (`1..20`) filters.
 * - Strictly masks raised/progress/supporter metrics on pre-launch (`approved`) cards.
 * - Emits `BreadcrumbList` + `CollectionPage`/`ItemList` JSON-LD exclusively via `safeJsonLd`.
 */
export default async function CategoryHubPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const [{ slug: rawSlug }, rawParams] = await Promise.all([params, searchParams])
  if (!isValidCategorySlug(rawSlug)) notFound()

  const categories = await loadActiveCategories()
  const category = findActiveCategoryBySlug(categories, rawSlug)
  if (!category) notFound()

  const parsedFilters = parseCategoryHubFilters(rawParams)
  const filters = constrainCategoryHubFilters(parsedFilters, category)
  const db = dbAs()

  const discovery = {
    type: filters.type,
    category: category.slug,
    q: null,
    status: filters.status,
    sort: filters.sort,
  }
  const requestedLimit = filters.page * CATEGORY_HUB_PAGE_SIZE
  const [firstPage, ledger] = await Promise.all([
    listPublicCampaigns(db, discovery, categories, requestedLimit),
    loadOpenTransparencyLedger(),
  ])
  // A campaign keeps `status = 'live'` after `ends_at` until the finalize cron runs, so "Đang gây quỹ"
  // drops those rows here and tops the page up once, with the same counts as `/chien-dich`.
  let rawPage = firstPage
  let activeLive = filterActiveLiveCampaigns(rawPage.campaigns, filters.status)
  if (
    activeLive.droppedCount > 0 &&
    rawPage.campaigns.length >= requestedLimit &&
    rawPage.total > rawPage.campaigns.length
  ) {
    const topUpLimit = Math.min(
      CATEGORY_HUB_MAX_PAGE * CATEGORY_HUB_PAGE_SIZE,
      requestedLimit + activeLive.droppedCount
    )
    if (topUpLimit > requestedLimit) {
      rawPage = await listPublicCampaigns(db, discovery, categories, topUpLimit)
      activeLive = filterActiveLiveCampaigns(rawPage.campaigns, filters.status)
    }
  }
  const campaigns = activeLive.campaigns.slice(0, requestedLimit)
  const total =
    rawPage.campaigns.length >= rawPage.total
      ? activeLive.campaigns.length
      : Math.max(campaigns.length, rawPage.total - activeLive.droppedCount)

  const nonPrelaunchIds = campaigns.filter((c) => isPublicStatus(c.status)).map((c) => c.id)
  const [totals, statementFreshness] =
    nonPrelaunchIds.length > 0
      ? await Promise.all([
          listMoneyTotals(db, nonPrelaunchIds),
          filters.sort === "recently_audited"
            ? listCampaignStatementFreshness(db, nonPrelaunchIds)
            : Promise.resolve(new Map<string, string>()),
        ])
      : [new Map<string, MoneyTotals>(), new Map<string, string>()]

  const benchmarks = buildCategoryBenchmarksMap(ledger)
  const benchmark = resolveCategoryBenchmark(benchmarks, category.slug)

  const statusOption = DISCOVERY_STATUSES.find((s) => s.value === filters.status) ?? DISCOVERY_STATUSES[0]
  const sortOption = DISCOVERY_SORTS.find((s) => s.value === filters.sort) ?? DISCOVERY_SORTS[0]
  const typeOption = filters.type ? (CATEGORY_HUB_TYPES.find((t) => t.value === filters.type) ?? null) : null

  const keep = {
    type: filters.type,
    status: filters.status,
    sort: filters.sort,
  }

  const resetHref = categoryHubHref(category.slug)
  const activeFilterCount =
    (filters.type ? 1 : 0) +
    (filters.status !== DEFAULT_CATEGORY_HUB_FILTERS.status ? 1 : 0) +
    (filters.sort !== DEFAULT_CATEGORY_HUB_FILTERS.sort ? 1 : 0)
  const hasFilter = activeFilterCount > 0

  const shown = campaigns.length
  const more = shown < total && filters.page < CATEGORY_HUB_MAX_PAGE
  const countText = `${formatCount(total)} chiến dịch`

  const typeOptions =
    category.applies_to === "both"
      ? CATEGORY_HUB_TYPES.map((tab) => ({
          href: categoryHubHref(category.slug, { ...keep, type: tab.value }),
          label: tab.label,
          current: filters.type === tab.value,
        }))
      : null
  const statusOptions = DISCOVERY_STATUSES.map((s) => ({
    href: categoryHubHref(category.slug, {
      ...keep,
      status: s.value,
      sort: statusCompatibleSort(s.value, filters.sort),
    }),
    label: s.label,
    current: s.value === filters.status,
  }))
  const sortOptions = DISCOVERY_SORTS.map((s) => ({
    href: categoryHubHref(category.slug, { ...keep, sort: s.value }),
    label: s.label,
    current: s.value === filters.sort,
  }))
  const sheetDescription = [countText, typeOption?.label ?? null, statusOption.label, sortOption.label]
    .filter(Boolean)
    .join(" · ")

  const otherCategories = categories.filter((c) => c.slug !== category.slug && isValidCategorySlug(c.slug)).slice(0, 8)

  const origin = siteOrigin()
  const shareCardModel = buildCategoryCauseCardModel({
    slug: category.slug,
    categoryName: category.name,
    benchmark,
    isTruncated: ledger?.isTruncated ?? false,
    ledgerLimit: ledger?.limit ?? null,
    generatedAt: ledger?.generatedAt ?? null,
    origin,
  })
  const shareCaption = shareCardModel ? buildCategoryCauseShareCaption(shareCardModel) : undefined
  const shareCaveatLines = shareCardModel?.caveatLines ?? []
  const breadcrumbJsonLd = origin ? buildCategoryHubBreadcrumbJsonLd({ origin, category }) : null
  const collectionJsonLd = origin ? buildCategoryHubJsonLd({ origin, category, campaigns }) : null
  const rssPath = categoryRssFeedPath(category.slug)
  const jsonFeedPath = categoryJsonFeedPath(category.slug)

  return (
    <div className="container-page pt-6 pb-16 sm:pt-12 lg:pb-24">
      {breadcrumbJsonLd && (
        <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: safeJsonLd(breadcrumbJsonLd) }} />
      )}
      {collectionJsonLd && (
        <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: safeJsonLd(collectionJsonLd) }} />
      )}

      <nav aria-label="Đường dẫn" className="text-sm text-muted">
        <ol className="flex flex-wrap items-center gap-2">
          <li>
            <Link href="/" className="inline-flex items-center hover:text-fg hover:underline max-sm:min-h-11">
              Trang chủ
            </Link>
          </li>
          <li aria-hidden>/</li>
          <li>
            <Link href="/danh-muc" className="inline-flex items-center hover:text-fg hover:underline max-sm:min-h-11">
              {CATEGORIES_INDEX_TITLE}
            </Link>
          </li>
          <li aria-hidden>/</li>
          <li aria-current="page" className="text-fg">
            {category.name}
          </li>
        </ol>
      </nav>

      <header className="mt-3 sm:mt-4">
        <div className="flex flex-wrap items-center gap-2">
          <Badge tone={appliesToTone(category.applies_to)}>{CATEGORY_APPLIES_TO_LABELS[category.applies_to]}</Badge>
        </div>
        <h1 className="mt-2 text-h1-phone tracking-tight sm:text-h1">{category.name}</h1>
        <p className="mt-2 max-w-[68ch] text-muted">{categoryHubMetaDescription(category)}</p>
      </header>

      <div data-category-filter-bar className="mt-4 border-b border-border pb-4 sm:mt-6 sm:pb-6">
        <div className="flex items-center justify-between gap-3 md:hidden">
          <p className="min-w-0 truncate text-sm text-muted tabular-nums">
            <span className="font-semibold text-fg">{countText}</span>
            {" · "}
            <span>{statusOption.label}</span>
          </p>
          <CategoryFilterSheet
            typeOptions={typeOptions}
            statusOptions={statusOptions}
            sortOptions={sortOptions}
            activeCount={activeFilterCount}
            resetHref={resetHref}
            description={sheetDescription}
            countText={countText}
          />
        </div>

        <div className="hidden min-w-0 items-center gap-2 md:flex lg:gap-3">
          {typeOptions && <SegmentedNav label="Loại chiến dịch" items={typeOptions} />}
          <Dropdown
            title="Trạng thái"
            summaryClassName={clsx(
              "bg-raised",
              filters.status !== DEFAULT_CATEGORY_HUB_FILTERS.status && ACTIVE_DROPDOWN_SUMMARY_CLASS
            )}
            summary={<MenuSummary name="Trạng thái" value={statusOption.label} />}
          >
            <MenuLinks label="Trạng thái" items={statusOptions} />
          </Dropdown>
          <div className="ml-auto flex min-w-0 shrink items-center gap-4 pl-2">
            <p className="hidden shrink-0 text-sm text-muted tabular-nums lg:block">{countText}</p>
            <Dropdown
              title="Sắp xếp"
              className="md:min-w-0 md:shrink"
              panelClassName="md:right-0 md:left-auto"
              summaryClassName={clsx(
                "max-w-full bg-raised",
                filters.sort !== DEFAULT_CATEGORY_HUB_FILTERS.sort && ACTIVE_DROPDOWN_SUMMARY_CLASS
              )}
              summary={<MenuSummary name="Sắp xếp" value={sortOption.label} nameFrom="xl" />}
            >
              <MenuLinks label="Sắp xếp" items={sortOptions} />
            </Dropdown>
          </div>
        </div>

        <FilterNav
          label="Bộ lọc nổi bật"
          className="mt-2"
          items={[
            {
              href: resetHref,
              label: "Tất cả",
              current: !hasFilter,
            },
            ...DISCOVERY_HIGHLIGHT_PILLS.map((pill) => {
              const targetStatus: DiscoveryStatus =
                pill.value === "recently_audited" ? (filters.status === "ended" ? "ended" : "all") : "live"
              return {
                href: categoryHubHref(category.slug, {
                  type: filters.type,
                  status: targetStatus,
                  sort: pill.value,
                }),
                label: pill.label,
                current: filters.sort === pill.value,
              }
            }),
          ]}
        />
        <p className="mt-2 hidden text-sm text-muted tabular-nums md:block lg:hidden">{countText}</p>
      </div>

      {hasFilter && (
        <div className="mt-4 flex flex-wrap items-center gap-x-2 gap-y-4 text-sm" data-active-filters>
          <span className="text-muted">Đang lọc:</span>
          {typeOption && (
            <TagLink
              href={categoryHubHref(category.slug, { ...keep, type: null })}
              aria-label={`Bỏ lọc loại ${typeOption.label}`}
            >
              {typeOption.label}
              <CloseIcon width={16} height={16} />
            </TagLink>
          )}
          {filters.status !== DEFAULT_CATEGORY_HUB_FILTERS.status && (
            <TagLink
              href={categoryHubHref(category.slug, { ...keep, status: DEFAULT_CATEGORY_HUB_FILTERS.status })}
              aria-label={`Bỏ lọc trạng thái ${statusOption.label}`}
            >
              {statusOption.label}
              <CloseIcon width={16} height={16} />
            </TagLink>
          )}
          {filters.sort !== DEFAULT_CATEGORY_HUB_FILTERS.sort && (
            <TagLink
              href={categoryHubHref(category.slug, { ...keep, sort: DEFAULT_CATEGORY_HUB_FILTERS.sort })}
              aria-label={`Bỏ lọc sắp xếp ${sortOption.label}`}
            >
              {sortOption.label}
              <CloseIcon width={16} height={16} />
            </TagLink>
          )}
          <Link href={resetHref} className="inline-flex min-h-11 items-center link">
            Xoá tất cả
          </Link>
        </div>
      )}

      <section className="mt-6" aria-labelledby="results-heading">
        <h2 id="results-heading" className="sr-only">
          Chiến dịch thuộc danh mục {category.name}
        </h2>
        {shown > 0 ? (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 lg:gap-6">
            {campaigns.map((campaign, index) => {
              const isPublic = isPublicStatus(campaign.status)
              const t = isPublic ? totals.get(campaign.id) : undefined
              return (
                <CampaignCard
                  key={campaign.id}
                  id={cardId(index + 1)}
                  className="scroll-mt-24"
                  campaign={campaign}
                  raised={t ? raisedAmount(t, campaign.type) : undefined}
                  people={t ? (campaign.type === "give" ? t.supporters_count : t.backers_count) : undefined}
                  priority={index === 0}
                  lastStatementAt={isPublic ? (statementFreshness.get(campaign.id) ?? null) : null}
                />
              )
            })}
          </div>
        ) : hasFilter ? (
          <EmptyState
            title="Không có chiến dịch nào khớp bộ lọc"
            icon={<SearchIcon width={40} height={40} />}
            action={
              <Link href={resetHref} className={buttonClass({ variant: "secondary" })}>
                Xoá bộ lọc
              </Link>
            }
          >
            Thử đổi trạng thái hoặc thứ tự sắp xếp để xem thêm chiến dịch trong danh mục này.
          </EmptyState>
        ) : (
          <EmptyState
            title="Chưa có chiến dịch nào đang gây quỹ"
            action={<ButtonLink href="/tao-chien-dich">Tạo chiến dịch của bạn</ButtonLink>}
          >
            Chiến dịch thuộc danh mục {category.name} sẽ hiển thị tại đây ngay khi được duyệt.
          </EmptyState>
        )}

        {shown > 0 && (
          <div className="mt-12 flex flex-col items-center gap-3 text-center">
            <p className="text-sm text-muted tabular-nums">
              Đang xem {formatCount(shown)} trên {countText}
            </p>
            {more ? (
              <Link
                href={categoryHubHref(category.slug, { ...keep, page: filters.page + 1 }, cardId(shown + 1))}
                className={buttonClass({ variant: "secondary" })}
              >
                Xem thêm
              </Link>
            ) : (
              shown < total && <p className="text-sm text-muted">Chọn thêm bộ lọc để xem các chiến dịch còn lại.</p>
            )}
          </div>
        )}
      </section>

      {benchmark && ledger && (
        <CauseBenchmarkStrip
          categoryName={category.name}
          benchmark={benchmark}
          isTruncated={ledger.isTruncated}
          ledgerLimit={ledger.limit}
        />
      )}

      <div className="mt-6 min-w-0 rounded-md bg-surface px-4 py-2 sm:px-6 print:hidden" data-category-share-section="">
        <CategoryShareKit
          slug={category.slug}
          categoryName={shareCardModel?.categoryName ?? "Danh mục gây quỹ"}
          benchmark={benchmark}
          isTruncated={ledger?.isTruncated ?? false}
          ledgerLimit={ledger?.limit ?? null}
          generatedAt={ledger?.generatedAt ?? null}
          origin={origin}
          initialCaption={shareCaption}
          initialCaveatLines={shareCaveatLines}
          isGuarded={shareCardModel?.fallbackReason === "guard"}
        />
      </div>

      <div className="mt-3 min-w-0 rounded-md bg-surface px-4 py-2 sm:px-6 print:hidden" data-category-embed-kit="">
        <CategoryEmbedDisclosure slug={category.slug} categoryName={category.name} origin={origin} />
      </div>

      {rssPath && jsonFeedPath && (
        <div
          className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-muted print:hidden"
          data-category-feed-links=""
        >
          <span>Theo dõi cập nhật danh mục {category.name}:</span>
          <a
            href={rssPath}
            rel="alternate"
            type="application/rss+xml"
            aria-label={`Nguồn tin RSS danh mục ${category.name}`}
            data-no-prefetch=""
            className="inline-flex min-h-11 items-center link"
            data-category-feed-link="rss"
          >
            Nguồn tin RSS
          </a>
          <a
            href={jsonFeedPath}
            rel="alternate"
            type="application/feed+json"
            aria-label={`Dữ liệu JSON Feed danh mục ${category.name}`}
            data-no-prefetch=""
            className="inline-flex min-h-11 items-center link"
            data-category-feed-link="json"
          >
            Dữ liệu JSON Feed
          </a>
        </div>
      )}

      {otherCategories.length > 0 && (
        <section
          aria-labelledby="other-categories-heading"
          className="mt-12 border-t border-border pt-8 lg:mt-16 lg:pt-12"
        >
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 id="other-categories-heading" className="text-h3">
              Khám phá các danh mục khác
            </h2>
            <Link href="/danh-muc" className="inline-flex min-h-11 items-center text-sm link">
              Xem tất cả danh mục
            </Link>
          </div>
          <FilterNav
            label="Các danh mục khác"
            className="mt-2"
            items={otherCategories.map((other) => ({
              href: categoryHubHref(other.slug),
              label: other.name,
              current: false,
            }))}
          />
        </section>
      )}
    </div>
  )
}
