import clsx from "clsx"
import type { Metadata } from "next"
import { notFound } from "next/navigation"
import { cache } from "react"

import { Badge } from "@/components/ui/Badge"
import { buttonClass } from "@/components/ui/Button"
import { ShieldIcon } from "@/components/ui/icons"
import { siteOrigin } from "@/lib/auth/origin"
import { isPublicStatus, listPublicCampaigns, loadCachedPublicCategories, type Category } from "@/lib/campaigns"
import {
  buildCategoryEmbedCampaignOutboundUrl,
  buildCategoryOutboundUrl,
  CATEGORY_EMBED_CHECKER_PATH,
  CATEGORY_EMBED_MAX_CAMPAIGNS_COMPACT,
  CATEGORY_EMBED_MAX_CAMPAIGNS_STANDARD,
  clampNonNegativeInt,
  isValidCategorySlug,
  parseCategoryEmbedOptions,
  resolveCategoryEmbedExplainedPercent,
  sanitizeCategoryEmbedTitle,
} from "@/lib/category-embed"
import {
  buildCategoryBenchmarksMap,
  categoryHubHref,
  findActiveCategoryBySlug,
  resolveCategoryBenchmark,
} from "@/lib/category-hubs"
import { formatVnd, progressPercent } from "@/lib/format"
import { sanitizeGiveShareOrigin } from "@/lib/give-share-origin"
import { loadOpenTransparencyLedger } from "@/lib/open-transparency-ledger"
import { listMoneyTotals, raisedAmount, type MoneyTotals } from "@/lib/statement"
import { dbAs } from "@/lib/supabase"

import { filterActiveLiveCampaigns } from "../../../chien-dich/explore-filters"

export const dynamic = "force-dynamic"

const COUNT = new Intl.NumberFormat("vi-VN")
const EXPIRED_FILTER_BUFFER = 6

const loadActiveCategories = cache(async (): Promise<Category[]> => loadCachedPublicCategories())

function formatCount(value: number): string {
  return COUNT.format(clampNonNegativeInt(value))
}

function formatSafeVnd(value: number): string {
  return formatVnd(clampNonNegativeInt(value))
}

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const rawSlug = (await params).slug
  if (!isValidCategorySlug(rawSlug)) {
    return {
      title: "Không tìm thấy",
      robots: { index: false, follow: false },
    }
  }

  let category: Category | null
  try {
    const categories = await loadActiveCategories()
    category = findActiveCategoryBySlug(categories, rawSlug)
  } catch {
    return {
      title: "Thẻ minh bạch danh mục",
      robots: { index: false, follow: false },
    }
  }

  if (!category) {
    return {
      title: "Không tìm thấy",
      robots: { index: false, follow: false },
    }
  }

  const safeCategoryName = sanitizeCategoryEmbedTitle(category.name, "Danh mục gây quỹ")
  return {
    title: `Danh mục ${safeCategoryName} · Minh bạch công khai`,
    description: `Thẻ nhúng số liệu minh bạch công khai và chiến dịch đang gây quỹ thuộc danh mục ${safeCategoryName} trên Give.vn.`,
    alternates: { canonical: categoryHubHref(category.slug) },
    robots: { index: false, follow: false },
  }
}

export interface EmbedCategoryPageProps {
  params: Promise<{ slug: string }>
  searchParams?: Promise<Record<string, string | string[] | undefined>>
}

/**
 * Clickjacking-safe, chrome-free, strictly read-only Live Category Cause Widget
 * for third-party `<iframe>` embeds (`/embed/danh-muc/[slug]`, Give v114D,
 * DOS/Give#1538).
 *
 * Security, privacy (Decree 13/2023) & honesty invariants:
 * - Strictly anonymous `dbAs()` ONLY (zero `getSession()`, zero `dbService()`,
 *   zero `cookies()`, zero `headers()`, zero `<form>` mutations, zero AI calls).
 * - Covered by existing `proxy.ts` (`/embed/*` anonymous bypass, zero
 *   `Set-Cookie`) and `next.config.ts` (`frame-ancestors *` on `/embed/:path*`).
 * - Applies `data-embed-theme` (`light | dark | auto`) using Give's semantic
 *   tokens (`globals.css`, zero raw Tailwind palette classes).
 * - Returns clean `notFound()` on unknown, inactive, or malformed slugs.
 * - Scrubs campaign/category titles against Decree 13 PII and `GV...` codes.
 * - Strictly excludes non-public / pre-launch (`approved`) / expired campaigns
 *   from live campaign lists and `listMoneyTotals` queries.
 * - Fails honestly: never fabricates `0 ₫` when ledger totals are unavailable,
 *   empty, or all non-VND; caps explained `%` at `<= 99%` whenever unexplained
 *   outflows or ledger deltas exist; surfaces active caveats in both standard
 *   and compact modes.
 */
export default async function EmbedCategoryPage({ params, searchParams }: EmbedCategoryPageProps) {
  const [{ slug: rawSlug }, resolvedSearchParams] = await Promise.all([
    params,
    searchParams ?? Promise.resolve<Record<string, string | string[] | undefined>>({}),
  ])

  if (!isValidCategorySlug(rawSlug)) notFound()

  const categories = await loadActiveCategories()
  const category = findActiveCategoryBySlug(categories, rawSlug)
  if (!category) notFound()

  const options = parseCategoryEmbedOptions(resolvedSearchParams)
  const isCompact = options.variant === "compact"
  const campaignLimit = isCompact ? CATEGORY_EMBED_MAX_CAMPAIGNS_COMPACT : CATEGORY_EMBED_MAX_CAMPAIGNS_STANDARD

  const db = dbAs()
  const discovery = {
    type: null,
    category: category.slug,
    q: null,
    status: "live" as const,
    sort: "featured" as const,
  }
  const initialLimit = campaignLimit + EXPIRED_FILTER_BUFFER
  const [firstPage, ledger] = await Promise.all([
    listPublicCampaigns(db, discovery, categories, initialLimit),
    loadOpenTransparencyLedger(),
  ])

  const loadTotalsFailClosed = async (
    ids: readonly string[]
  ): Promise<{ map: Map<string, MoneyTotals>; failed: boolean }> => {
    if (ids.length === 0) return { map: new Map<string, MoneyTotals>(), failed: false }
    try {
      return { map: await listMoneyTotals(db, ids), failed: false }
    } catch {
      return { map: new Map<string, MoneyTotals>(), failed: true }
    }
  }

  let rawPage = firstPage
  const activeLiveCandidates = filterActiveLiveCampaigns(rawPage.campaigns, "live").campaigns.filter(
    (campaign) => isPublicStatus(campaign.status) && campaign.status === "live"
  )

  const filterVerifiedLive = (
    candidates: readonly (typeof activeLiveCandidates)[number][],
    map: ReadonlyMap<string, MoneyTotals>
  ) =>
    candidates.filter((campaign) => {
      const totals = map.get(campaign.id)
      return totals !== undefined && totals.payments_stopped_at === null
    })

  const firstTotals = await loadTotalsFailClosed(activeLiveCandidates.map((campaign) => campaign.id))
  const totalsFailed = firstTotals.failed
  let totalsMap = firstTotals.map
  // Fail closed when totals cannot be loaded: only render campaigns whose
  // totals row exists with `payments_stopped_at === null`.
  let filteredLiveCampaigns = totalsFailed ? [] : filterVerifiedLive(activeLiveCandidates, totalsMap)
  let topUpFailed = false

  // Match /danh-muc/[slug]/page.tsx: when filtering expired/stopped rows drops
  // us below `campaignLimit` and more rows exist, top up once by the dropped count.
  // Keep already-verified first-page results if the optional top-up fails.
  if (!totalsFailed && filteredLiveCampaigns.length < campaignLimit && rawPage.total > rawPage.campaigns.length) {
    const droppedCount = rawPage.campaigns.length - filteredLiveCampaigns.length
    const topUpLimit = Math.min(rawPage.total, initialLimit + droppedCount)
    if (topUpLimit > rawPage.campaigns.length) {
      try {
        const refetchedPage = await listPublicCampaigns(db, discovery, categories, topUpLimit)
        const refetchedCandidates = filterActiveLiveCampaigns(refetchedPage.campaigns, "live").campaigns.filter(
          (campaign) => isPublicStatus(campaign.status) && campaign.status === "live"
        )
        const refreshed = await loadTotalsFailClosed(refetchedCandidates.map((campaign) => campaign.id))
        if (!refreshed.failed) {
          rawPage = refetchedPage
          totalsMap = refreshed.map
          filteredLiveCampaigns = filterVerifiedLive(refetchedCandidates, refreshed.map)
        } else {
          topUpFailed = true
        }
      } catch {
        topUpFailed = true
        // Optional top-up failed; preserve verified first-page results.
      }
    }
  }

  const activeLiveCampaigns = filteredLiveCampaigns.slice(0, campaignLimit)
  const listIncomplete =
    !totalsFailed && !topUpFailed && filteredLiveCampaigns.length === 0 && rawPage.total > rawPage.campaigns.length

  const canonicalOrigin = sanitizeGiveShareOrigin(siteOrigin())
  const categoryUrl =
    buildCategoryOutboundUrl(category.slug, { origin: canonicalOrigin }) ?? `${canonicalOrigin}/danh-muc`
  const checkerUrl = `${canonicalOrigin}${CATEGORY_EMBED_CHECKER_PATH}`
  const safeCategoryName = sanitizeCategoryEmbedTitle(category.name, "Danh mục gây quỹ")

  const benchmarks = buildCategoryBenchmarksMap(ledger)
  const benchmark = resolveCategoryBenchmark(benchmarks, category.slug)

  const hasLedger = ledger !== null && benchmark !== null
  const safeCampaignCount = hasLedger ? clampNonNegativeInt(benchmark.campaignCount) : 0
  const hasCategoryStats = hasLedger && safeCampaignCount > 0
  const safeVerifiedInflowVnd = hasCategoryStats ? clampNonNegativeInt(benchmark.verifiedInflowVnd) : 0
  const safeDisbursedVnd = hasCategoryStats ? clampNonNegativeInt(benchmark.disbursedVnd) : 0
  const safeContributorsCount = hasCategoryStats ? clampNonNegativeInt(benchmark.contributorsCount) : 0
  const excludedNonVndCount =
    hasCategoryStats &&
    Number.isFinite(benchmark.excludedNonVndCampaignCount) &&
    benchmark.excludedNonVndCampaignCount > 0
      ? Math.ceil(benchmark.excludedNonVndCampaignCount)
      : 0
  const allCampaignsNonVnd =
    hasCategoryStats &&
    excludedNonVndCount >= safeCampaignCount &&
    safeVerifiedInflowVnd === 0 &&
    safeDisbursedVnd === 0

  const stateMode = !hasLedger ? "unavailable" : hasCategoryStats ? "live" : "empty"
  const explainedPercent =
    hasCategoryStats && !allCampaignsNonVnd
      ? resolveCategoryEmbedExplainedPercent({
          disbursementsExplainedPercent: benchmark.disbursementsExplainedPercent,
          totalDisbursedVnd: benchmark.disbursedVnd,
          totalExplainedOutVnd: benchmark.explainedOutVnd,
          totalUnexplainedOutCount: benchmark.unexplainedOutCount,
        })
      : null
  const explainedLabel =
    explainedPercent !== null ? `${explainedPercent}%` : safeDisbursedVnd > 0 ? "Đang đối chiếu" : "Chưa có khoản chi"
  const compactExplainedFallback = safeDisbursedVnd > 0 ? "đang đối chiếu" : "chưa có khoản chi"
  const explainedClass =
    explainedPercent === null
      ? safeDisbursedVnd > 0
        ? "text-warning"
        : "text-muted"
      : explainedPercent === 100
        ? "text-primary"
        : "text-warning"

  const unexplainedCount =
    hasCategoryStats && Number.isFinite(benchmark.unexplainedOutCount) && benchmark.unexplainedOutCount > 0
      ? Math.ceil(benchmark.unexplainedOutCount)
      : 0
  const hasUncertainUnexplained =
    hasCategoryStats && (!Number.isFinite(benchmark.unexplainedOutCount) || benchmark.unexplainedOutCount < 0)
  const hasLedgerUnexplainedDelta =
    hasCategoryStats &&
    !allCampaignsNonVnd &&
    Number.isFinite(benchmark.disbursedVnd) &&
    Number.isFinite(benchmark.explainedOutVnd) &&
    benchmark.disbursedVnd > 0 &&
    benchmark.explainedOutVnd < benchmark.disbursedVnd
  const hasUnexplainedWarning = unexplainedCount > 0 || hasUncertainUnexplained || hasLedgerUnexplainedDelta

  const standardCaveats: string[] = []
  const compactCaveats: string[] = []
  if (hasCategoryStats && ledger) {
    if (unexplainedCount > 0) {
      standardCaveats.push(`Còn ${formatCount(unexplainedCount)} khoản chi chưa giải trình công khai`)
      compactCaveats.push(`Còn ${formatCount(unexplainedCount)} khoản chưa giải trình`)
    } else if (hasUncertainUnexplained || hasLedgerUnexplainedDelta) {
      standardCaveats.push("Có khoản chi chưa giải trình cần đối chiếu trên sổ cái")
      compactCaveats.push("Có khoản chi cần đối chiếu")
    }
    if (ledger.isTruncated) {
      standardCaveats.push(`Mới tổng hợp ${formatCount(ledger.limit)} chiến dịch công khai đầu tiên`)
      compactCaveats.push(`Tối đa ${formatCount(ledger.limit)} chiến dịch`)
    }
    if (excludedNonVndCount > 0) {
      if (allCampaignsNonVnd) {
        standardCaveats.push(
          `${formatCount(excludedNonVndCount)} chiến dịch dùng đơn vị ngoài VND (không cộng vào tổng VND)`
        )
        compactCaveats.push(`${formatCount(excludedNonVndCount)} chiến dịch ngoài VND`)
      } else {
        standardCaveats.push(`Tổng VND chưa gồm ${formatCount(excludedNonVndCount)} chiến dịch ngoài VND`)
        compactCaveats.push(`Chưa gồm ${formatCount(excludedNonVndCount)} chiến dịch ngoài VND`)
      }
    }
  }

  const standardNoteText =
    standardCaveats.length > 0 ? standardCaveats.join(" · ") : "Give.vn không giữ tiền · 0% phí nền tảng"
  const compactCaveatText = compactCaveats.length > 0 ? compactCaveats.join(" · ") : null

  const campaignItems = activeLiveCampaigns
    .map((campaign) => {
      const href = buildCategoryEmbedCampaignOutboundUrl(campaign.slug, { origin: canonicalOrigin })
      if (!href) return null
      const totals = totalsMap.get(campaign.id)
      const isVndTotals = totals !== undefined && totals.asset === "VND"
      const raised = isVndTotals ? clampNonNegativeInt(raisedAmount(totals, campaign.type)) : null
      const goal = clampNonNegativeInt(campaign.goal_amount)
      const showProgress = campaign.display_options?.progress_bar !== false
      const percent = raised !== null && showProgress && goal > 0 ? progressPercent(raised, goal) : null
      return {
        id: campaign.id,
        type: campaign.type,
        href,
        safeTitle: sanitizeCategoryEmbedTitle(campaign.title),
        raised,
        percent,
      }
    })
    .filter((item): item is NonNullable<typeof item> => item !== null)

  return (
    <article
      data-embed-theme={options.theme}
      data-embed-category-widget={stateMode}
      data-embed-category-variant={options.variant}
      className={clsx(
        "@container/card",
        "flex min-h-dvh w-full flex-col overflow-hidden rounded-md border border-border bg-raised text-fg"
      )}
    >
      <div
        className={clsx(
          "flex min-w-0 flex-1 flex-col justify-between",
          isCompact ? "gap-2 p-2.5 @xs/card:p-3" : "gap-2.5 p-3 @xs/card:gap-3 @xs/card:p-4"
        )}
      >
        <div className="flex min-w-0 items-center justify-between gap-2">
          <div className="flex min-w-0 flex-1 items-center gap-2">
            <span
              className={clsx(
                "inline-flex shrink-0 items-center justify-center rounded bg-primary-soft text-primary",
                isCompact ? "size-7" : "size-8 @sm/card:size-9"
              )}
            >
              <ShieldIcon width={isCompact ? 16 : 20} height={isCompact ? 16 : 20} />
            </span>
            <div className="min-w-0 flex-1">
              <div className="flex min-w-0 flex-nowrap items-center gap-1.5">
                <h1 className="min-w-0 truncate text-base font-semibold text-fg @sm/card:text-h3">
                  {safeCategoryName}
                </h1>
                <Badge tone="brand" className="shrink-0">
                  0% phí
                </Badge>
              </div>
              {!isCompact && (
                <p className="hidden truncate text-sm text-muted @xs/card:block">
                  Danh mục sao kê công khai · Give.vn không giữ tiền hộ
                </p>
              )}
            </div>
          </div>
          <span className="shrink-0 text-sm font-bold text-primary">Give.vn</span>
        </div>

        {hasCategoryStats ? (
          isCompact ? (
            <div className="flex flex-col gap-2 border-t border-border pt-2 @sm/card:flex-row @sm/card:items-center @sm/card:justify-between">
              <div className="min-w-0 flex-1">
                {!allCampaignsNonVnd ? (
                  <>
                    <p className="truncate tabular-nums">
                      <span className="text-base font-bold text-fg" data-embed-category-metric="verified-inflow">
                        {formatSafeVnd(safeVerifiedInflowVnd)}
                      </span>{" "}
                      <span className="text-sm text-muted">đã vào tài khoản</span>
                    </p>
                    <p className="truncate text-sm text-muted tabular-nums">
                      <span className="font-semibold text-fg" data-embed-category-metric="public-campaigns">
                        {formatCount(safeCampaignCount)}
                      </span>{" "}
                      chiến dịch ·{" "}
                      {explainedPercent !== null ? (
                        <>
                          giải trình{" "}
                          <span
                            className={clsx("font-semibold", explainedClass)}
                            data-embed-category-metric="disbursements-explained"
                          >
                            {explainedLabel}
                          </span>
                        </>
                      ) : (
                        <span
                          className={clsx("font-semibold", explainedClass)}
                          data-embed-category-metric="disbursements-explained"
                        >
                          {compactExplainedFallback}
                        </span>
                      )}{" "}
                      ·{" "}
                      <span className="font-semibold text-fg" data-embed-category-metric="contributors">
                        {formatCount(safeContributorsCount)}
                      </span>{" "}
                      lượt ủng hộ
                    </p>
                  </>
                ) : (
                  <p className="truncate text-sm text-fg tabular-nums">
                    <span className="font-semibold" data-embed-category-metric="public-campaigns">
                      {formatCount(safeCampaignCount)}
                    </span>{" "}
                    chiến dịch công khai ·{" "}
                    <span className="font-semibold" data-embed-category-metric="contributors">
                      {formatCount(safeContributorsCount)}
                    </span>{" "}
                    lượt ủng hộ
                  </p>
                )}
              </div>

              <a
                href={categoryUrl}
                target="_blank"
                rel="noopener noreferrer"
                data-embed-category-hub-link=""
                className={buttonClass({
                  variant: "primary",
                  size: "sm",
                  className: "min-h-11 w-full shrink-0 whitespace-nowrap @sm/card:w-auto",
                })}
              >
                Khám phá trên Give.vn
                <span className="sr-only"> (mở thẻ mới)</span>
              </a>
            </div>
          ) : (
            <dl
              className={clsx(
                "grid grid-cols-2 gap-x-3 gap-y-2 border-t border-border pt-2.5 @xs/card:gap-x-4 @sm/card:pt-3",
                !allCampaignsNonVnd && "@md/card:grid-cols-4"
              )}
            >
              <div className="min-w-0">
                <dt className="truncate text-sm text-muted">Chiến dịch công khai</dt>
                <dd
                  className="truncate text-base font-bold text-fg tabular-nums"
                  data-embed-category-metric="public-campaigns"
                >
                  {formatCount(safeCampaignCount)}
                </dd>
              </div>

              {!allCampaignsNonVnd && (
                <>
                  <div className="min-w-0">
                    <dt className="truncate text-sm text-muted">Tiền vào đã đối soát</dt>
                    <dd
                      className="truncate text-base font-bold text-fg tabular-nums"
                      data-embed-category-metric="verified-inflow"
                    >
                      {formatSafeVnd(safeVerifiedInflowVnd)}
                    </dd>
                  </div>

                  <div className="min-w-0">
                    <dt className="truncate text-sm text-muted">Chi đã giải trình</dt>
                    <dd
                      className={clsx("truncate text-base font-bold tabular-nums", explainedClass)}
                      data-embed-category-metric="disbursements-explained"
                    >
                      {explainedLabel}
                    </dd>
                  </div>
                </>
              )}

              <div className="min-w-0">
                <dt className="truncate text-sm text-muted">Lượt ủng hộ</dt>
                <dd
                  className="truncate text-base font-bold text-fg tabular-nums"
                  data-embed-category-metric="contributors"
                >
                  {formatCount(safeContributorsCount)}
                </dd>
              </div>
            </dl>
          )
        ) : (
          <div className="flex flex-col gap-2 border-t border-border pt-2 @sm/card:flex-row @sm/card:items-center @sm/card:justify-between">
            <div className="min-w-0 flex-1 space-y-1">
              <p className={clsx("text-sm font-medium text-fg", isCompact && "line-clamp-2")}>
                Give.vn không giữ tiền hộ và thu 0% phí nền tảng. Mỗi chiến dịch dùng tài khoản riêng theo Nghị định
                93/2021.
              </p>
              {!isCompact && (
                <p className="text-sm text-muted" data-embed-category-fallback-note="">
                  {!hasLedger
                    ? "Số liệu tổng hợp tạm thời chưa tải được. Xem danh mục trực tiếp trên Give.vn."
                    : "Số liệu tổng hợp sẽ tự cập nhật từ sao kê khi danh mục có chiến dịch công khai."}
                </p>
              )}
            </div>
            {isCompact && (
              <a
                href={categoryUrl}
                target="_blank"
                rel="noopener noreferrer"
                data-embed-category-hub-link=""
                className={buttonClass({
                  variant: "primary",
                  size: "sm",
                  className: "min-h-11 w-full shrink-0 whitespace-nowrap @sm/card:w-auto",
                })}
              >
                Khám phá trên Give.vn
                <span className="sr-only"> (mở thẻ mới)</span>
              </a>
            )}
          </div>
        )}

        {campaignItems.length > 0 ? (
          <section
            aria-label={`Chiến dịch đang gây quỹ thuộc danh mục ${safeCategoryName}`}
            data-embed-category-campaigns=""
            className="min-w-0 border-t border-border pt-2"
          >
            {!isCompact && <p className="mb-1.5 text-sm font-medium text-muted">Chiến dịch đang gây quỹ</p>}
            <ul className="space-y-1.5">
              {campaignItems.map((item) => (
                <li key={item.id} className="min-w-0">
                  <a
                    href={item.href}
                    target="_blank"
                    rel="noopener noreferrer"
                    data-embed-category-campaign-link=""
                    className="flex min-h-11 items-center justify-between gap-2 rounded bg-surface px-3 py-1.5 text-sm text-fg transition-colors hover:bg-primary-soft hover:text-primary focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary"
                  >
                    <span className="min-w-0 flex-1 truncate font-medium">{item.safeTitle}</span>
                    <span className="shrink-0 text-sm text-muted tabular-nums">
                      {item.raised !== null
                        ? `${formatSafeVnd(item.raised)} ${item.type === "give" ? "đã nhận" : "đã cam kết"}${item.percent !== null ? ` · ${item.percent}%` : ""}`
                        : "Đang gây quỹ"}
                    </span>
                    <span className="sr-only"> (mở thẻ mới)</span>
                  </a>
                </li>
              ))}
            </ul>
          </section>
        ) : totalsFailed || topUpFailed ? (
          <p className="border-t border-border pt-2 text-sm text-muted" data-embed-category-campaigns-unavailable="">
            {isCompact
              ? "Danh sách chiến dịch tạm thời chưa tải được."
              : "Danh sách chiến dịch đang gây quỹ tạm thời chưa tải được. Vui lòng xem trực tiếp trên Give.vn."}
          </p>
        ) : listIncomplete ? (
          <p className="border-t border-border pt-2 text-sm text-muted" data-embed-category-campaigns-incomplete="">
            {isCompact
              ? "Xem danh sách chiến dịch đầy đủ trên Give.vn."
              : "Chưa hiển thị hết các chiến dịch trong danh mục này. Vui lòng xem đầy đủ trên Give.vn."}
          </p>
        ) : (
          !isCompact && (
            <p className="border-t border-border pt-2 text-sm text-muted" data-embed-category-empty-campaigns="">
              Hiện chưa có chiến dịch nào đang mở gây quỹ trong danh mục này.
            </p>
          )
        )}

        {!isCompact && (
          <div className="flex flex-col gap-2 border-t border-border pt-2.5 @sm/card:flex-row @sm/card:items-center @sm/card:justify-between @sm/card:pt-3">
            <p
              data-embed-category-note=""
              className={clsx(
                "min-w-0 flex-1 text-sm break-words",
                hasUnexplainedWarning ? "font-medium text-warning" : "text-muted"
              )}
            >
              {standardNoteText}
            </p>
            <a
              href={categoryUrl}
              target="_blank"
              rel="noopener noreferrer"
              data-embed-category-hub-link=""
              className={buttonClass({
                variant: "primary",
                size: "sm",
                className: "min-h-11 w-full shrink-0 whitespace-nowrap @sm/card:w-auto",
              })}
            >
              Khám phá trên Give.vn
              <span className="sr-only"> (mở thẻ mới)</span>
            </a>
          </div>
        )}

        <footer className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 border-t border-border pt-2 text-sm text-muted">
          <a
            href={checkerUrl}
            target="_blank"
            rel="noopener noreferrer"
            data-embed-category-checker-link=""
            className="hit-area inline-flex items-center font-medium whitespace-nowrap text-muted underline decoration-border transition-colors hover:text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
          >
            Đối chiếu tại give.vn/kiem-tra
            <span className="sr-only"> (mở thẻ mới)</span>
          </a>
          {isCompact ? (
            compactCaveatText ? (
              <span
                data-embed-category-note=""
                className={clsx(
                  "min-w-0 text-sm break-words tabular-nums",
                  hasUnexplainedWarning ? "font-medium text-warning" : "text-muted"
                )}
              >
                {compactCaveatText}
              </span>
            ) : null
          ) : (
            <span className="hidden truncate @sm/card:inline">Sao kê công khai · Không lưu thông tin cá nhân</span>
          )}
        </footer>
      </div>
    </article>
  )
}
