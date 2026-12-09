import {
  categoriesFor,
  DEFAULT_DISCOVERY,
  DISCOVERY_MAX_PAGE,
  DISCOVERY_PAGE_SIZE,
  DISCOVERY_SORTS,
  DISCOVERY_STATUSES,
  type CampaignType,
  type Category,
  type DiscoverySort,
  type DiscoveryStatus,
  type ListedCampaign,
} from "./campaigns"
import {
  computeDisbursementsExplainedPercent,
  OPEN_LEDGER_REVALIDATE_SECONDS,
  UNCATEGORIZED_KEY,
  type OpenTransparencyLedger,
} from "./open-transparency-ledger"
import { SLUG_PATTERN } from "./slug"

/**
 * Public Cause & Category SEO Hubs (`/categories` and `/categories/[slug]`, DOS/Give#442).
 *
 * Security, privacy, and Decree 93 invariants:
 * - Strictly anonymous public reads only (`dbAs()` in callers; zero `dbService()`,
 *   zero cookies/sessions, zero PII, zero `organizer_id` / `review_note`).
 * - Strict slug validation against `SLUG_PATTERN` (`<= 60` chars) and active
 *   `give.categories` rows via `__proto__`-safe `Map` lookups.
 * - Strict allowlist parsing for `?type=`, `?status=`, `?sort=`, `?page=`
 *   (bounded `1..CATEGORY_HUB_MAX_PAGE = 20`, no open redirects).
 * - Honest VND benchmarks derived solely from `loadOpenTransparencyLedger()`:
 *   when `ledger === null`, callers MUST hide the KPI strip cleanly and NEVER
 *   fabricate `0 ₫` totals; when `ledger.isTruncated` is true, callers MUST
 *   disclose the 5,000-campaign cap explicitly.
 */

export const CATEGORY_HUB_REVALIDATE_SECONDS = OPEN_LEDGER_REVALIDATE_SECONDS
export const CATEGORY_HUB_PAGE_SIZE = DISCOVERY_PAGE_SIZE
export const CATEGORY_HUB_MAX_PAGE = DISCOVERY_MAX_PAGE
export const CATEGORY_SLUG_MAX_LENGTH = 60

const SAFE_HASH_RE = /^[a-z0-9-]+$/i
const MAX_JSONLD_ITEMS = 50

export const CATEGORIES_INDEX_TITLE = "Danh mục gây quỹ"
export const CATEGORIES_INDEX_DESCRIPTION =
  "Khám phá các lĩnh vực từ thiện và dự án sáng tạo công khai sao kê minh bạch từng đồng theo Nghị định 93/2021 trên Give."

export const CATEGORY_APPLIES_TO_LABELS: Readonly<Record<Category["applies_to"], string>> = {
  give: "Từ thiện",
  back: "Dự án sáng tạo",
  both: "Từ thiện & Dự án sáng tạo",
}

export const CATEGORY_HUB_TYPES: readonly { value: CampaignType | null; label: string }[] = [
  { value: null, label: "Tất cả" },
  { value: "give", label: "Từ thiện" },
  { value: "back", label: "Dự án sáng tạo" },
]

export interface CategoryHubFilters {
  type: CampaignType | null
  status: DiscoveryStatus
  sort: DiscoverySort
  /** 1-based bounded page index (`1..CATEGORY_HUB_MAX_PAGE`). */
  page: number
}

export const DEFAULT_CATEGORY_HUB_FILTERS: CategoryHubFilters = {
  type: null,
  status: DEFAULT_DISCOVERY.status,
  sort: DEFAULT_DISCOVERY.sort,
  page: 1,
}

export interface CategoryBenchmark {
  campaignCount: number
  liveCampaignCount: number
  verifiedInflowVnd: number
  disbursedVnd: number
  explainedOutVnd: number
  unexplainedOutVnd: number
  unexplainedOutCount: number
  disbursementsExplainedPercent: number | null
  refundedVnd: number
  contributorsCount: number
  publishedImpactReportCount: number
  excludedNonVndCampaignCount: number
}

export interface CategoryHubSummary {
  category: Category
  href: string
  /** `null` when the public ledger is unavailable (never fabricate `0 ₫`). */
  benchmark: CategoryBenchmark | null
}

export interface CategoryHubsOverview {
  categoryCount: number
  publicCampaignCount: number
  liveCampaignCount: number
  verifiedInflowVnd: number
  disbursedVnd: number
  explainedOutVnd: number
  unexplainedOutCount: number
  disbursementsExplainedPercent: number | null
  contributorsCount: number
  publishedImpactReportCount: number
  excludedNonVndCampaignCount: number
  isTruncated: boolean
  limit: number
  generatedAt: string
}

function firstParam(value: string | string[] | undefined): string {
  return (Array.isArray(value) ? value[0] : value) ?? ""
}

function oneOf<T extends string>(value: string, options: readonly { value: T }[]): T | null {
  return options.find((o) => o.value === value)?.value ?? null
}

function parseBoundedPage(value: string): number {
  if (!/^[1-9][0-9]*$/.test(value)) return 1
  return Math.min(Number(value), CATEGORY_HUB_MAX_PAGE)
}

function normalizeOrigin(origin: string): string {
  return origin.replace(/\/+$/, "")
}

/** Validates a category slug against the canonical lowercase slug grammar and length bound. */
export function isValidCategorySlug(slug: unknown): slug is string {
  return (
    typeof slug === "string" && slug.length > 0 && slug.length <= CATEGORY_SLUG_MAX_LENGTH && SLUG_PATTERN.test(slug)
  )
}

/** Parses the optional `?type=` allowlist filter on `/categories`. */
export function parseCategoriesIndexType(params: Record<string, string | string[] | undefined>): CampaignType | null {
  const raw = firstParam(params.type)
  return raw === "give" || raw === "back" ? raw : null
}

/** Builds a canonical `/categories` href, omitting default/empty values. */
export function categoriesIndexHref(type?: CampaignType | null): string {
  if (type === "give" || type === "back") return `/categories?type=${type}`
  return "/categories"
}

/**
 * Strictly parses `/categories/[slug]` query parameters against allowlists.
 * Invalid, unknown, or out-of-range values fall back to safe defaults.
 */
export function parseCategoryHubFilters(params: Record<string, string | string[] | undefined>): CategoryHubFilters {
  const rawType = firstParam(params.type)
  return {
    type: rawType === "give" || rawType === "back" ? rawType : null,
    status: oneOf(firstParam(params.status), DISCOVERY_STATUSES) ?? DEFAULT_CATEGORY_HUB_FILTERS.status,
    sort: oneOf(firstParam(params.sort), DISCOVERY_SORTS) ?? DEFAULT_CATEGORY_HUB_FILTERS.sort,
    page: parseBoundedPage(firstParam(params.page)),
  }
}

/**
 * Single-type categories (`applies_to !== "both"`) ignore `?type=` overrides so
 * a hand-edited mismatched type query cannot trap visitors in an empty state.
 */
export function constrainCategoryHubFilters(
  filters: CategoryHubFilters,
  category: Pick<Category, "applies_to">
): CategoryHubFilters {
  if (category.applies_to !== "both" && filters.type !== null) {
    return { ...filters, type: null }
  }
  return filters
}

/**
 * Builds a canonical `/categories/[slug]` href from allowlisted filter values,
 * omitting defaults (`status=live`, `sort=featured`, `page=1`, `type=null`).
 * Passing an empty object returns the clean reset URL `/categories/<slug>`.
 */
export function categoryHubHref(slug: string, filters: Partial<CategoryHubFilters> = {}, hash?: string): string {
  const basePath = `/categories/${encodeURIComponent(slug)}`
  const params = new URLSearchParams()

  if (filters.type === "give" || filters.type === "back") {
    params.set("type", filters.type)
  }
  if (
    filters.status &&
    filters.status !== DEFAULT_CATEGORY_HUB_FILTERS.status &&
    DISCOVERY_STATUSES.some((s) => s.value === filters.status)
  ) {
    params.set("status", filters.status)
  }
  if (
    filters.sort &&
    filters.sort !== DEFAULT_CATEGORY_HUB_FILTERS.sort &&
    DISCOVERY_SORTS.some((s) => s.value === filters.sort)
  ) {
    params.set("sort", filters.sort)
  }
  if (typeof filters.page === "number" && Number.isInteger(filters.page) && filters.page > 1) {
    params.set("page", String(Math.min(filters.page, CATEGORY_HUB_MAX_PAGE)))
  }

  const query = params.toString()
  const safeHash = typeof hash === "string" && SAFE_HASH_RE.test(hash) ? `#${hash}` : ""
  return `${query ? `${basePath}?${query}` : basePath}${safeHash}`
}

/**
 * Matches a route `slug` strictly against active `give.categories` using a
 * `__proto__`-safe `Map` lookup. Rejects malformed slugs before matching.
 */
export function findActiveCategoryBySlug(categories: readonly Category[], rawSlug: string): Category | null {
  if (!isValidCategorySlug(rawSlug)) return null
  const bySlug = new Map<string, Category>()
  for (const category of categories) {
    if (isValidCategorySlug(category.slug) && !bySlug.has(category.slug)) {
      bySlug.set(category.slug, category)
    }
  }
  return bySlug.get(rawSlug) ?? null
}

/** Returns a zero-activity benchmark used ONLY when the live ledger succeeded with 0 campaigns in a cause. */
export function emptyCategoryBenchmark(): CategoryBenchmark {
  return {
    campaignCount: 0,
    liveCampaignCount: 0,
    verifiedInflowVnd: 0,
    disbursedVnd: 0,
    explainedOutVnd: 0,
    unexplainedOutVnd: 0,
    unexplainedOutCount: 0,
    disbursementsExplainedPercent: null,
    refundedVnd: 0,
    contributorsCount: 0,
    publishedImpactReportCount: 0,
    excludedNonVndCampaignCount: 0,
  }
}

/**
 * Indexes `OpenTransparencyLedger.byCategory` into a `__proto__`-safe `Map`
 * keyed by category slug. Returns `null` when `ledger === null` so callers
 * hide KPI strips instead of fabricating `0 ₫` totals.
 */
export function buildCategoryBenchmarksMap(
  ledger: OpenTransparencyLedger | null
): Map<string, CategoryBenchmark> | null {
  if (!ledger) return null
  const map = new Map<string, CategoryBenchmark>()
  for (const row of ledger.byCategory) {
    if (!row || row.key === UNCATEGORIZED_KEY || !isValidCategorySlug(row.key)) continue
    map.set(row.key, {
      campaignCount: row.campaignCount,
      liveCampaignCount: row.liveCampaignCount,
      verifiedInflowVnd: row.verifiedInflowVnd,
      disbursedVnd: row.disbursedVnd,
      explainedOutVnd: row.explainedOutVnd,
      unexplainedOutVnd: row.unexplainedOutVnd,
      unexplainedOutCount: row.unexplainedOutCount,
      disbursementsExplainedPercent: row.disbursementsExplainedPercent,
      refundedVnd: row.refundedVnd,
      contributorsCount: row.contributorsCount,
      publishedImpactReportCount: row.publishedImpactReportCount,
      excludedNonVndCampaignCount: row.excludedNonVndCampaignCount,
    })
  }
  return map
}

/**
 * Resolves a single category's benchmark from a live benchmarks `Map`.
 * Returns `null` when `benchmarks === null` (ledger unavailable).
 */
export function resolveCategoryBenchmark(
  benchmarks: ReadonlyMap<string, CategoryBenchmark> | null,
  slug: string
): CategoryBenchmark | null {
  if (!benchmarks) return null
  if (!isValidCategorySlug(slug)) return null
  return benchmarks.get(slug) ?? emptyCategoryBenchmark()
}

/** Builds ordered cause summaries for `/categories`, preserving `sort_order` ASC. */
export function buildCategoryHubSummaries(
  categories: readonly Category[],
  ledger: OpenTransparencyLedger | null,
  typeFilter: CampaignType | null = null
): CategoryHubSummary[] {
  const scoped = typeFilter ? categoriesFor(categories, typeFilter) : categories
  const benchmarks = buildCategoryBenchmarksMap(ledger)
  const seen = new Set<string>()
  const validCategories: Category[] = []

  for (const category of scoped) {
    if (!isValidCategorySlug(category.slug) || seen.has(category.slug)) continue
    seen.add(category.slug)
    validCategories.push(category)
  }

  validCategories.sort((a, b) => {
    if (a.sort_order !== b.sort_order) return a.sort_order - b.sort_order
    return a.name.localeCompare(b.name, "vi")
  })

  return validCategories.map((category) => ({
    category,
    href: categoryHubHref(category.slug),
    benchmark: resolveCategoryBenchmark(benchmarks, category.slug),
  }))
}

/**
 * Aggregates live VND transparency benchmarks across the displayed categories.
 * Returns `null` when `ledger === null` so `/categories` hides its KPI strip cleanly.
 */
export function computeCategoryHubsOverview(
  summaries: readonly CategoryHubSummary[],
  ledger: OpenTransparencyLedger | null
): CategoryHubsOverview | null {
  if (!ledger || summaries.length === 0) return null

  let publicCampaignCount = 0
  let liveCampaignCount = 0
  let verifiedInflowVnd = 0
  let disbursedVnd = 0
  let explainedOutVnd = 0
  let unexplainedOutCount = 0
  let contributorsCount = 0
  let publishedImpactReportCount = 0
  let excludedNonVndCampaignCount = 0

  for (const summary of summaries) {
    const b = summary.benchmark
    if (!b) continue
    publicCampaignCount += b.campaignCount
    liveCampaignCount += b.liveCampaignCount
    verifiedInflowVnd += b.verifiedInflowVnd
    disbursedVnd += b.disbursedVnd
    explainedOutVnd += b.explainedOutVnd
    unexplainedOutCount += b.unexplainedOutCount
    contributorsCount += b.contributorsCount
    publishedImpactReportCount += b.publishedImpactReportCount
    excludedNonVndCampaignCount += b.excludedNonVndCampaignCount
  }

  return {
    categoryCount: summaries.length,
    publicCampaignCount,
    liveCampaignCount,
    verifiedInflowVnd,
    disbursedVnd,
    explainedOutVnd,
    unexplainedOutCount,
    disbursementsExplainedPercent: computeDisbursementsExplainedPercent(
      disbursedVnd,
      explainedOutVnd,
      unexplainedOutCount
    ),
    contributorsCount,
    publishedImpactReportCount,
    excludedNonVndCampaignCount,
    isTruncated: ledger.isTruncated,
    limit: ledger.limit,
    generatedAt: ledger.generatedAt,
  }
}

/** Formats a clean SEO meta description for a category hub (capped at 160 chars). */
export function categoryHubMetaDescription(category: Pick<Category, "name" | "description">): string {
  const cleaned = category.description?.trim().replace(/\s+/g, " ")
  if (cleaned) {
    return cleaned.length > 160 ? `${cleaned.slice(0, 159).trimEnd()}…` : cleaned
  }
  return `Khám phá các chiến dịch thuộc danh mục ${category.name} công khai sao kê minh bạch từng đồng trên Give.`
}

/** Schema.org `CollectionPage` + `ItemList` structured data for `/categories`. */
export function buildCategoriesIndexJsonLd({
  origin,
  categories,
}: {
  origin: string
  categories: readonly Category[]
}) {
  const baseUrl = normalizeOrigin(origin)
  const pageUrl = `${baseUrl}/categories`
  const items = categories.filter((c) => isValidCategorySlug(c.slug)).slice(0, MAX_JSONLD_ITEMS)

  return {
    "@context": "https://schema.org",
    "@type": "CollectionPage",
    name: `${CATEGORIES_INDEX_TITLE} · Give`,
    description: CATEGORIES_INDEX_DESCRIPTION,
    url: pageUrl,
    mainEntity: {
      "@type": "ItemList",
      numberOfItems: items.length,
      itemListElement: items.map((category, index) => {
        const categoryUrl = `${baseUrl}${categoryHubHref(category.slug)}`
        const description = category.description?.trim()
        return {
          "@type": "ListItem",
          position: index + 1,
          url: categoryUrl,
          item: {
            "@type": "CollectionPage",
            name: category.name,
            url: categoryUrl,
            ...(description ? { description } : {}),
          },
        }
      }),
    },
  }
}

/** Schema.org `BreadcrumbList` structured data for `/categories`. */
export function buildCategoriesIndexBreadcrumbJsonLd(origin: string) {
  const baseUrl = normalizeOrigin(origin)
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: [
      {
        "@type": "ListItem",
        position: 1,
        name: "Trang chủ",
        item: `${baseUrl}/`,
      },
      {
        "@type": "ListItem",
        position: 2,
        name: CATEGORIES_INDEX_TITLE,
        item: `${baseUrl}/categories`,
      },
    ],
  }
}

/** Schema.org `CollectionPage` + `ItemList` structured data for `/categories/[slug]`. */
export function buildCategoryHubJsonLd({
  origin,
  category,
  campaigns,
}: {
  origin: string
  category: Pick<Category, "slug" | "name" | "description">
  campaigns: readonly Pick<ListedCampaign, "slug" | "title">[]
}) {
  const baseUrl = normalizeOrigin(origin)
  const pageUrl = `${baseUrl}${categoryHubHref(category.slug)}`
  const items = campaigns.slice(0, MAX_JSONLD_ITEMS)

  return {
    "@context": "https://schema.org",
    "@type": "CollectionPage",
    name: `${category.name} · Give`,
    description: categoryHubMetaDescription(category),
    url: pageUrl,
    mainEntity: {
      "@type": "ItemList",
      numberOfItems: items.length,
      itemListElement: items.map((campaign, index) => {
        const campaignUrl = `${baseUrl}/campaigns/${encodeURIComponent(campaign.slug)}`
        return {
          "@type": "ListItem",
          position: index + 1,
          url: campaignUrl,
          name: campaign.title,
        }
      }),
    },
  }
}

/** Schema.org `BreadcrumbList` structured data for `/categories/[slug]`. */
export function buildCategoryHubBreadcrumbJsonLd({
  origin,
  category,
}: {
  origin: string
  category: Pick<Category, "slug" | "name">
}) {
  const baseUrl = normalizeOrigin(origin)
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: [
      {
        "@type": "ListItem",
        position: 1,
        name: "Trang chủ",
        item: `${baseUrl}/`,
      },
      {
        "@type": "ListItem",
        position: 2,
        name: CATEGORIES_INDEX_TITLE,
        item: `${baseUrl}/categories`,
      },
      {
        "@type": "ListItem",
        position: 3,
        name: category.name,
        item: `${baseUrl}${categoryHubHref(category.slug)}`,
      },
    ],
  }
}
