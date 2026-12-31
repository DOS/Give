import clsx from "clsx"
import type { Metadata } from "next"
import Link from "next/link"

import { Badge, type BadgeTone } from "@/components/ui/Badge"
import { buttonClass, ButtonLink } from "@/components/ui/Button"
import { EmptyState } from "@/components/ui/EmptyState"
import { SearchIcon, ShieldIcon } from "@/components/ui/icons"
import { InfoTip } from "@/components/ui/InfoTip"
import { ScrollRow } from "@/components/ui/ScrollRow"
import { SegmentedNav } from "@/components/ui/Tabs"
import { siteOrigin } from "@/lib/auth/origin"
import { loadCachedPublicCategories, type Category } from "@/lib/campaigns"
import { buildCategoriesIndexCardModel, buildCategoriesIndexShareCaption } from "@/lib/categories-index-share"
import {
  buildCategoriesIndexBreadcrumbJsonLd,
  buildCategoriesIndexJsonLd,
  buildCategoryHubSummaries,
  CATEGORIES_INDEX_DESCRIPTION,
  CATEGORIES_INDEX_TITLE,
  categoriesIndexHref,
  CATEGORY_APPLIES_TO_LABELS,
  CATEGORY_HUB_TYPES,
  computeCategoryHubsOverview,
  parseCategoriesIndexType,
  type CategoryHubsOverview,
  type CategoryHubSummary,
} from "@/lib/category-hubs"
import { formatVnd } from "@/lib/format"
import { safeJsonLd } from "@/lib/jsonld"
import { loadOpenTransparencyLedger } from "@/lib/open-transparency-ledger"

import { CategoriesBenchmarkShareKit } from "./CategoriesBenchmarkShareKit"

// RootLayout reads headers()/cookies() for CSP and session chrome, so route-segment ISR is bypassed;
// expensive public ledger aggregates are cached for 300s at the data layer via unstable_cache.
export const metadata: Metadata = {
  title: CATEGORIES_INDEX_TITLE,
  description: CATEGORIES_INDEX_DESCRIPTION,
  alternates: { canonical: "/danh-muc" },
  openGraph: {
    type: "website",
    siteName: "Give",
    locale: "vi_VN",
    title: `${CATEGORIES_INDEX_TITLE} · Give`,
    description: CATEGORIES_INDEX_DESCRIPTION,
    url: "/danh-muc",
    images: [
      {
        url: "/danh-muc/opengraph-image",
        width: 1200,
        height: 630,
        alt: `${CATEGORIES_INDEX_TITLE} · Give`,
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: `${CATEGORIES_INDEX_TITLE} · Give`,
    description: CATEGORIES_INDEX_DESCRIPTION,
    images: ["/danh-muc/opengraph-image"],
  },
}

const COUNT = new Intl.NumberFormat("vi-VN")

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

function CategoriesBenchmarkStrip({ overview }: { overview: CategoryHubsOverview }) {
  const explainedPercent = overview.disbursementsExplainedPercent
  const explainedClass = explainedPercentClass(explainedPercent, overview.unexplainedOutCount)
  const hasUnexplained = overview.unexplainedOutCount > 0

  const scopeNotes: string[] = []
  if (overview.isTruncated) {
    scopeNotes.push(`Đang tổng hợp từ ${formatCount(overview.limit)} chiến dịch công khai đầu tiên trên hệ thống.`)
  }
  if (overview.excludedNonVndCampaignCount > 0) {
    scopeNotes.push(
      `Các tổng tiền chỉ tính bằng VND (${formatCount(overview.excludedNonVndCampaignCount)} chiến dịch dùng đơn vị tiền khác không cộng vào tổng VND).`
    )
  }

  return (
    <section
      aria-labelledby="categories-benchmark-heading"
      data-category-hubs-kpi="live"
      className="mt-12 min-w-0 card p-4 sm:p-6 lg:mt-16"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-3">
          <span className="inline-flex size-10 shrink-0 items-center justify-center rounded bg-primary-soft text-primary">
            <ShieldIcon width={20} height={20} />
          </span>
          <h2 id="categories-benchmark-heading" className="min-w-0 text-h3 break-words">
            Chỉ số minh bạch theo lĩnh vực
          </h2>
          <InfoTip
            id="categories-benchmark-info"
            label="Giải thích nguồn số liệu và phạm vi thống kê theo lĩnh vực"
            variant="info"
            className="shrink-0"
          >
            <p>
              Số liệu được tổng hợp tự động từ sao kê ngân hàng công khai của các chiến dịch (theo Nghị định 93/2021),
              đã trừ khoản tự nạp và cam kết chưa thanh toán. Mức 100% chi tiêu đã giải trình chỉ hiển thị khi không còn
              khoản chi nào thiếu chứng từ.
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
            data-categories-metric="public-campaigns"
          >
            {formatCount(overview.publicCampaignCount)}
          </dd>
          <dd className="mt-1 text-sm text-muted tabular-nums">
            {formatCount(overview.liveCampaignCount)} đang gây quỹ · {formatCount(overview.categoryCount)} danh mục
          </dd>
        </div>

        <div className="min-w-0">
          <dt className="text-sm font-medium text-muted">Tiền đã nhận qua sao kê</dt>
          <dd
            className="mt-1 text-h3 font-bold break-words text-fg tabular-nums sm:text-h2"
            data-categories-metric="verified-inflow"
          >
            {formatVnd(overview.verifiedInflowVnd)}
          </dd>
          {overview.disbursedVnd > 0 && (
            <dd className="mt-1 text-sm text-muted tabular-nums">Đã chi {formatVnd(overview.disbursedVnd)}</dd>
          )}
        </div>

        <div className="min-w-0">
          <dt className="text-sm font-medium text-muted">Chi tiêu đã giải trình</dt>
          <dd
            className={clsx("mt-1 text-h3 font-bold tabular-nums sm:text-h2", explainedClass)}
            data-categories-metric="disbursements-explained"
          >
            {explainedPercent !== null ? `${explainedPercent}%` : "—"}
          </dd>
          {explainedPercent === null ? (
            <dd className="mt-1 text-sm text-muted">Chưa phát sinh khoản chi</dd>
          ) : hasUnexplained ? (
            <dd className="mt-1 text-sm font-medium text-warning tabular-nums">
              Còn {formatCount(overview.unexplainedOutCount)} khoản chưa giải trình
            </dd>
          ) : (
            <dd className="mt-1 text-sm text-muted tabular-nums">
              Đã giải trình {formatVnd(overview.explainedOutVnd)}
            </dd>
          )}
        </div>

        <div className="min-w-0">
          <dt className="text-sm font-medium text-muted">Lượt ủng hộ &amp; đồng hành</dt>
          <dd className="mt-1 text-h3 font-bold text-fg tabular-nums sm:text-h2" data-categories-metric="contributors">
            {formatCount(overview.contributorsCount)}
          </dd>
          {overview.publishedImpactReportCount > 0 && (
            <dd className="mt-1 text-sm text-muted tabular-nums">
              {formatCount(overview.publishedImpactReportCount)} báo cáo tổng kết
            </dd>
          )}
        </div>
      </dl>

      {scopeNotes.length > 0 && (
        <p className="mt-3 border-t border-border pt-3 text-sm text-muted" data-category-hubs-scope-notes>
          {scopeNotes.join(" ")}
        </p>
      )}
    </section>
  )
}

function CategoryHubCard({ summary }: { summary: CategoryHubSummary }) {
  const { category, href, benchmark } = summary
  const description = category.description?.trim() || null
  const explainedPercent = benchmark?.disbursementsExplainedPercent ?? null
  const explainedClass = benchmark
    ? explainedPercentClass(explainedPercent, benchmark.unexplainedOutCount)
    : "text-muted"

  const metaParts: string[] = []
  if (benchmark) {
    if (benchmark.campaignCount === 0) {
      metaParts.push("Chưa có chiến dịch công khai")
    } else {
      metaParts.push(`${formatCount(benchmark.campaignCount)} chiến dịch`)
      if (benchmark.liveCampaignCount > 0) {
        metaParts.push(`${formatCount(benchmark.liveCampaignCount)} đang gây quỹ`)
      }
      if (benchmark.publishedImpactReportCount > 0) {
        metaParts.push(`${formatCount(benchmark.publishedImpactReportCount)} báo cáo tổng kết`)
      }
    }
  }

  return (
    <article
      data-ring-box
      data-category-card={category.slug}
      className="group relative row-span-3 grid min-w-0 grid-rows-subgrid gap-y-0 card p-4 transition-[border-color,box-shadow] duration-150 hover:border-muted hover:shadow-card-hover motion-reduce:transition-none sm:p-6"
    >
      <div className="min-w-0 pb-4">
        <div className="flex flex-wrap items-center gap-2">
          <Badge tone={appliesToTone(category.applies_to)}>{CATEGORY_APPLIES_TO_LABELS[category.applies_to]}</Badge>
        </div>

        <h3 className="mt-3 line-clamp-2 text-h3 break-words">
          <Link
            href={href}
            className="group-hover:underline group-hover:underline-offset-4 after:absolute after:inset-0 after:rounded-md after:content-[''] focus-visible:outline-none focus-visible:after:outline-2 focus-visible:after:-outline-offset-2 focus-visible:after:outline-primary"
          >
            {category.name}
          </Link>
        </h3>

        {description && <p className="mt-2 line-clamp-2 text-sm text-muted">{description}</p>}
      </div>

      {benchmark ? (
        <>
          <dl className="grid grid-cols-2 content-start gap-4 border-t border-border py-4">
            <div className="min-w-0">
              <dt className="text-sm text-muted">Tiền đã nhận qua sao kê</dt>
              <dd
                className="mt-1 text-base font-bold break-words text-fg tabular-nums"
                data-category-metric="verified-inflow"
              >
                {formatVnd(benchmark.verifiedInflowVnd)}
              </dd>
            </div>
            <div className="min-w-0">
              <dt className="text-sm text-muted">Chi tiêu đã giải trình</dt>
              <dd
                className={clsx("mt-1 text-base font-bold tabular-nums", explainedClass)}
                data-category-metric="disbursements-explained"
              >
                {explainedPercent !== null ? `${explainedPercent}%` : "—"}
              </dd>
            </div>
          </dl>

          <div className="row-start-3 border-t border-border pt-3">
            <p className="text-sm text-muted tabular-nums">{metaParts.join(" · ")}</p>
            {benchmark.unexplainedOutCount > 0 && (
              <p className="mt-1 text-sm font-medium text-warning tabular-nums">
                Còn {formatCount(benchmark.unexplainedOutCount)} khoản chi chưa giải trình
              </p>
            )}
          </div>
        </>
      ) : (
        <div className="row-start-3 border-t border-border pt-3">
          <p className="text-sm font-medium text-primary">Xem chiến dịch trong danh mục</p>
        </div>
      )}
    </article>
  )
}

/**
 * Public Cause & Category SEO Hub Index (`/danh-muc`, DOS/Give#442).
 *
 * Strictly anonymous `dbAs()` only (zero cookies, zero session reads, zero `dbService()`).
 * Reuses `loadOpenTransparencyLedger()` for honest VND benchmarks: when `null`,
 * hides the KPI strip and omits fabricated `0 ₫` totals cleanly.
 */
export default async function CategoriesIndexPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const [rawParams, categories, ledger] = await Promise.all([
    searchParams,
    loadCachedPublicCategories(),
    loadOpenTransparencyLedger(),
  ])

  const typeFilter = parseCategoriesIndexType(rawParams)
  const summaries = buildCategoryHubSummaries(categories, ledger, typeFilter)
  const overview = computeCategoryHubsOverview(summaries, ledger)

  const origin = siteOrigin()
  const shareCardModel =
    summaries.length > 0
      ? buildCategoriesIndexCardModel({
          overview,
          summaries,
          typeFilter,
          origin,
        })
      : null
  const shareCaption = shareCardModel ? buildCategoriesIndexShareCaption(shareCardModel) : undefined
  const shareCaveatLines = shareCardModel?.caveatLines ?? []
  const collectionJsonLd = origin
    ? buildCategoriesIndexJsonLd({
        origin,
        categories: summaries.map((s) => s.category),
      })
    : null
  const breadcrumbJsonLd = origin ? buildCategoriesIndexBreadcrumbJsonLd(origin) : null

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
          <li aria-current="page" className="text-fg">
            {CATEGORIES_INDEX_TITLE}
          </li>
        </ol>
      </nav>

      <h1 className="mt-3 text-h1-phone tracking-tight sm:mt-4 sm:text-h1">{CATEGORIES_INDEX_TITLE}</h1>
      <p className="mt-2 max-w-[68ch] text-muted">
        Chọn lĩnh vực bạn quan tâm để theo dõi chiến dịch và số liệu sao kê công khai trên Give.
      </p>

      <div className="mt-4 border-b border-border pb-4 sm:mt-6 sm:pb-6">
        <ScrollRow
          ringRoom
          coverClassName="md:hidden"
          wrapClassName="-my-1"
          className="items-center gap-2 py-1 md:overflow-visible lg:gap-3"
        >
          <SegmentedNav
            label="Lọc danh mục theo hình thức"
            items={CATEGORY_HUB_TYPES.map((tab) => ({
              href: categoriesIndexHref(tab.value),
              label: tab.label,
              current: typeFilter === tab.value,
            }))}
          />
          <p className="ml-auto hidden shrink-0 pl-2 text-sm text-muted tabular-nums lg:block">
            {formatCount(summaries.length)} danh mục
          </p>
        </ScrollRow>
        <p className="mt-2 text-sm text-muted tabular-nums lg:hidden">{formatCount(summaries.length)} danh mục</p>
      </div>

      <section className="mt-6" aria-labelledby="categories-list-heading">
        <h2 id="categories-list-heading" className="sr-only">
          Danh sách danh mục gây quỹ
        </h2>
        {summaries.length > 0 ? (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 lg:gap-6">
            {summaries.map((summary) => (
              <CategoryHubCard key={summary.category.slug} summary={summary} />
            ))}
          </div>
        ) : typeFilter ? (
          <EmptyState
            title="Không có danh mục nào khớp bộ lọc"
            icon={<SearchIcon width={40} height={40} />}
            action={
              <Link href="/danh-muc" className={buttonClass({ variant: "secondary" })}>
                Xem tất cả danh mục
              </Link>
            }
          >
            Thử chọn hình thức gây quỹ khác hoặc xem toàn bộ danh mục công khai.
          </EmptyState>
        ) : (
          <EmptyState
            title="Chưa có danh mục gây quỹ nào"
            action={
              <ButtonLink href="/chien-dich" variant="secondary">
                Khám phá chiến dịch
              </ButtonLink>
            }
          >
            Các danh mục gây quỹ sẽ hiển thị tại đây ngay khi được kích hoạt.
          </EmptyState>
        )}
      </section>

      {overview && <CategoriesBenchmarkStrip overview={overview} />}

      {shareCardModel && (
        <div
          className="mt-6 min-w-0 rounded-md bg-surface px-4 py-2 sm:px-6 print:hidden"
          data-categories-index-share-section=""
        >
          <CategoriesBenchmarkShareKit
            overview={overview}
            summaries={summaries}
            typeFilter={typeFilter}
            origin={origin}
            initialCaption={shareCaption}
            initialCaveatLines={shareCaveatLines}
            isGuarded={shareCardModel.fallbackReason === "guard"}
          />
        </div>
      )}
    </div>
  )
}
