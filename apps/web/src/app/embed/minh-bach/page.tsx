import clsx from "clsx"
import type { Metadata } from "next"

import { Badge } from "@/components/ui/Badge"
import { buttonClass } from "@/components/ui/Button"
import { ShieldIcon } from "@/components/ui/icons"
import { siteOrigin } from "@/lib/auth/origin"
import { formatVnd } from "@/lib/format"
import { sanitizeGiveShareOrigin } from "@/lib/give-share-origin"
import {
  buildPlatformOutboundUrl,
  parsePlatformEmbedOptions,
  PLATFORM_EMBED_CANONICAL_PATH,
  PLATFORM_EMBED_CHECKER_PATH,
  resolvePlatformEmbedExplainedPercent,
} from "@/lib/platform-embed"
import { loadPlatformStats, PLATFORM_STATS_CAMPAIGN_LIMIT } from "@/lib/platform-stats"

export const dynamic = "force-dynamic"

const COUNT = new Intl.NumberFormat("vi-VN")

function clampNonNegativeInt(value: number): number {
  return Number.isFinite(value) ? Math.max(0, Math.trunc(value)) : 0
}

function formatCount(value: number): string {
  return COUNT.format(clampNonNegativeInt(value))
}

function formatSafeVnd(value: number): string {
  return formatVnd(clampNonNegativeInt(value))
}

export const metadata: Metadata = {
  title: "Bảng minh bạch công khai toàn nền tảng",
  description:
    "Thẻ nhúng số liệu sổ cái công khai toàn nền tảng Give.vn: không giữ tiền hộ, 0% phí nền tảng, mọi khoản thu chi đều có sao kê.",
  alternates: { canonical: PLATFORM_EMBED_CANONICAL_PATH },
  robots: { index: false, follow: false },
}

export interface EmbedPlatformTransparencyPageProps {
  searchParams?: Promise<Record<string, string | string[] | undefined>>
}

/**
 * Clickjacking-safe, chrome-free, strictly read-only Live Platform
 * Transparency Counter Widget for third-party `<iframe>` embeds
 * (`/embed/minh-bach`, Give v113E, DOS/Give#1528).
 *
 * Security, privacy (Decree 13/2023) & honesty invariants:
 * - Uses strictly anonymous `loadPlatformStats()` (`dbAs()` only; zero
 *   `dbService()`, zero `cookies()`, zero `headers()`, zero `<form>` mutations,
 *   zero AI calls).
 * - Covered by existing `proxy.ts` (`/embed/*` anonymous bypass, zero
 *   `Set-Cookie`) and `next.config.ts` (`frame-ancestors *` on `/embed/:path*`).
 * - Applies `data-embed-theme` (`light | dark | auto`) using Give's semantic
 *   tokens (`globals.css`, zero raw Tailwind palette classes).
 * - Fails honestly: shows static zero-custody / `0% phí` charter without
 *   fabricating `0 ₫` when stats are unavailable or empty, caps explained `%`
 *   at `<= 99%` whenever unexplained outflows or ledger deltas exist, and
 *   surfaces every active caveat (unexplained, truncation, non-VND exclusion)
 *   in both default and compact modes.
 */
export default async function EmbedPlatformTransparencyPage({ searchParams }: EmbedPlatformTransparencyPageProps = {}) {
  const [stats, resolvedSearchParams] = await Promise.all([
    loadPlatformStats(),
    searchParams ?? Promise.resolve<Record<string, string | string[] | undefined>>({}),
  ])

  const options = parsePlatformEmbedOptions(resolvedSearchParams)
  const canonicalOrigin = sanitizeGiveShareOrigin(siteOrigin())
  const ledgerUrl = buildPlatformOutboundUrl({ origin: canonicalOrigin })
  const checkerUrl = `${canonicalOrigin}${PLATFORM_EMBED_CHECKER_PATH}`

  const safePublicCampaignCount = stats !== null ? clampNonNegativeInt(stats.publicCampaignCount) : 0
  const hasPublicStats = stats !== null && safePublicCampaignCount > 0
  const safeVerifiedInflowVnd = hasPublicStats ? clampNonNegativeInt(stats.totalVerifiedInflowVnd) : 0
  const safeContributorsCount = hasPublicStats ? clampNonNegativeInt(stats.totalContributorsCount) : 0
  const safeDisbursedVnd = hasPublicStats ? clampNonNegativeInt(stats.totalDisbursedVnd) : 0
  const allCampaignsNonVnd =
    hasPublicStats &&
    Number.isFinite(stats.excludedNonVndCampaignCount) &&
    stats.excludedNonVndCampaignCount >= safePublicCampaignCount &&
    safeVerifiedInflowVnd === 0 &&
    safeDisbursedVnd === 0

  const stateMode = stats === null ? "unavailable" : hasPublicStats ? "live" : "empty"
  const explainedPercent = hasPublicStats && !allCampaignsNonVnd ? resolvePlatformEmbedExplainedPercent(stats) : null
  const explainedLabel = explainedPercent !== null ? `${explainedPercent}%` : "Chưa có khoản chi"
  const explainedClass =
    explainedPercent === null ? "text-muted" : explainedPercent === 100 ? "text-primary" : "text-warning"

  const campaignCountText = hasPublicStats
    ? `${formatCount(safePublicCampaignCount)}${stats.isTruncated ? "+" : ""}`
    : ""

  const unexplainedCount =
    hasPublicStats && Number.isFinite(stats.totalUnexplainedOutCount) && stats.totalUnexplainedOutCount > 0
      ? Math.ceil(stats.totalUnexplainedOutCount)
      : 0
  const hasUncertainUnexplained =
    hasPublicStats && (!Number.isFinite(stats.totalUnexplainedOutCount) || stats.totalUnexplainedOutCount < 0)
  const hasLedgerUnexplainedDelta =
    hasPublicStats &&
    !allCampaignsNonVnd &&
    Number.isFinite(stats.totalDisbursedVnd) &&
    Number.isFinite(stats.totalExplainedOutVnd) &&
    stats.totalDisbursedVnd > 0 &&
    stats.totalExplainedOutVnd < stats.totalDisbursedVnd
  const hasUnexplainedWarning = unexplainedCount > 0 || hasUncertainUnexplained || hasLedgerUnexplainedDelta

  const excludedNonVndCount =
    hasPublicStats && Number.isFinite(stats.excludedNonVndCampaignCount) && stats.excludedNonVndCampaignCount > 0
      ? Math.ceil(stats.excludedNonVndCampaignCount)
      : 0

  const defaultCaveats: string[] = []
  const compactCaveats: string[] = []
  if (hasPublicStats) {
    if (unexplainedCount > 0) {
      defaultCaveats.push(`Còn ${formatCount(unexplainedCount)} khoản chi chưa giải trình công khai`)
      compactCaveats.push(`Còn ${formatCount(unexplainedCount)} khoản chưa giải trình`)
    } else if (hasUncertainUnexplained || hasLedgerUnexplainedDelta) {
      defaultCaveats.push("Có khoản chi chưa giải trình cần đối chiếu trên sổ cái")
      compactCaveats.push("Có khoản chi cần đối chiếu")
    }
    if (stats.isTruncated) {
      defaultCaveats.push(`Mới tổng hợp ${formatCount(PLATFORM_STATS_CAMPAIGN_LIMIT)} chiến dịch công khai đầu tiên`)
      compactCaveats.push(`Tối đa ${formatCount(PLATFORM_STATS_CAMPAIGN_LIMIT)} chiến dịch`)
    }
    if (excludedNonVndCount > 0) {
      if (allCampaignsNonVnd) {
        defaultCaveats.push(
          `${formatCount(excludedNonVndCount)} chiến dịch dùng đơn vị ngoài VND (không cộng vào tổng VND)`
        )
        compactCaveats.push(`${formatCount(excludedNonVndCount)} chiến dịch ngoài VND`)
      } else {
        defaultCaveats.push(`Tổng VND chưa gồm ${formatCount(excludedNonVndCount)} chiến dịch ngoài VND`)
        compactCaveats.push(`Chưa gồm ${formatCount(excludedNonVndCount)} chiến dịch ngoài VND`)
      }
    }
  }

  const defaultNoteText =
    defaultCaveats.length > 0 ? defaultCaveats.join(" · ") : "Give.vn không giữ tiền · 0% phí nền tảng"
  const compactCaveatText = compactCaveats.length > 0 ? compactCaveats.join(" · ") : null

  return (
    <article
      data-embed-theme={options.theme}
      data-embed-platform-counter={stateMode}
      className={clsx(
        "@container/card",
        "flex min-h-dvh w-full flex-col overflow-hidden rounded-md border border-border bg-raised text-fg"
      )}
    >
      <div
        className={clsx(
          "flex min-w-0 flex-1 flex-col justify-between",
          options.compact ? "gap-2 p-2.5 @xs/card:p-3" : "gap-2.5 p-3 @xs/card:gap-3 @xs/card:p-4"
        )}
      >
        <div className="flex min-w-0 items-center justify-between gap-2">
          <div className="flex min-w-0 flex-1 items-center gap-2">
            <span
              className={clsx(
                "inline-flex shrink-0 items-center justify-center rounded bg-primary-soft text-primary",
                options.compact ? "size-7" : "size-8 @sm/card:size-9"
              )}
            >
              <ShieldIcon width={options.compact ? 16 : 20} height={options.compact ? 16 : 20} />
            </span>
            <div className="min-w-0 flex-1">
              <div className="flex min-w-0 flex-nowrap items-center gap-1.5">
                <h1 className="min-w-0 truncate text-base font-semibold text-fg @sm/card:text-h3">
                  Sổ cái công khai toàn nền tảng
                </h1>
                <Badge tone="brand" className="shrink-0">
                  0% phí
                </Badge>
              </div>
              {!options.compact && (
                <p className="hidden truncate text-sm text-muted @xs/card:block">
                  Give.vn không giữ tiền · Mọi khoản vào và ra đều có sao kê
                </p>
              )}
            </div>
          </div>
          <span className="shrink-0 text-sm font-bold text-primary">Give.vn</span>
        </div>

        {hasPublicStats ? (
          options.compact ? (
            <div className="flex flex-col gap-2 border-t border-border pt-2 @sm/card:flex-row @sm/card:items-center @sm/card:justify-between">
              <div className="min-w-0 flex-1">
                {!allCampaignsNonVnd ? (
                  <>
                    <p className="truncate tabular-nums">
                      <span className="text-base font-bold text-fg" data-embed-metric="verified-inflow">
                        {formatSafeVnd(safeVerifiedInflowVnd)}
                      </span>{" "}
                      <span className="text-sm text-muted">đã vào tài khoản</span>
                    </p>
                    <p className="truncate text-sm text-muted tabular-nums">
                      <span className="font-semibold text-fg" data-embed-metric="public-campaigns">
                        {campaignCountText}
                      </span>{" "}
                      chiến dịch ·{" "}
                      {explainedPercent !== null ? (
                        <>
                          giải trình{" "}
                          <span
                            className={clsx("font-semibold", explainedClass)}
                            data-embed-metric="disbursements-explained"
                          >
                            {explainedLabel}
                          </span>
                        </>
                      ) : (
                        <span
                          className={clsx("font-semibold", explainedClass)}
                          data-embed-metric="disbursements-explained"
                        >
                          chưa có khoản chi
                        </span>
                      )}{" "}
                      ·{" "}
                      <span className="font-semibold text-fg" data-embed-metric="contributors">
                        {formatCount(safeContributorsCount)}
                      </span>{" "}
                      lượt ủng hộ
                    </p>
                  </>
                ) : (
                  <p className="truncate text-sm text-fg tabular-nums">
                    <span className="font-semibold" data-embed-metric="public-campaigns">
                      {campaignCountText}
                    </span>{" "}
                    chiến dịch công khai ·{" "}
                    <span className="font-semibold" data-embed-metric="contributors">
                      {formatCount(safeContributorsCount)}
                    </span>{" "}
                    lượt ủng hộ
                  </p>
                )}
              </div>

              <a
                href={ledgerUrl}
                target="_blank"
                rel="noopener noreferrer"
                data-embed-platform-ledger-link
                className={buttonClass({
                  variant: "primary",
                  size: "sm",
                  className: "min-h-11 w-full shrink-0 whitespace-nowrap @sm/card:w-auto",
                })}
              >
                Xem sổ cái
                <span className="sr-only"> (mở thẻ mới)</span>
              </a>
            </div>
          ) : (
            <>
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
                    data-embed-metric="public-campaigns"
                  >
                    {campaignCountText}
                  </dd>
                </div>

                {!allCampaignsNonVnd && (
                  <>
                    <div className="min-w-0">
                      <dt className="truncate text-sm text-muted">Tiền vào đã đối soát</dt>
                      <dd
                        className="truncate text-base font-bold text-fg tabular-nums"
                        data-embed-metric="verified-inflow"
                      >
                        {formatSafeVnd(safeVerifiedInflowVnd)}
                      </dd>
                    </div>

                    <div className="min-w-0">
                      <dt className="truncate text-sm text-muted">Chi đã giải trình</dt>
                      <dd
                        className={clsx("truncate text-base font-bold tabular-nums", explainedClass)}
                        data-embed-metric="disbursements-explained"
                      >
                        {explainedLabel}
                      </dd>
                    </div>
                  </>
                )}

                <div className="min-w-0">
                  <dt className="truncate text-sm text-muted">Lượt ủng hộ</dt>
                  <dd className="truncate text-base font-bold text-fg tabular-nums" data-embed-metric="contributors">
                    {formatCount(safeContributorsCount)}
                  </dd>
                </div>
              </dl>

              <div className="flex flex-col gap-2 border-t border-border pt-2.5 @sm/card:flex-row @sm/card:items-center @sm/card:justify-between @sm/card:pt-3">
                <p
                  data-embed-platform-note
                  className={clsx(
                    "min-w-0 flex-1 text-sm break-words",
                    hasUnexplainedWarning ? "font-medium text-warning" : "text-muted"
                  )}
                >
                  {defaultNoteText}
                </p>
                <a
                  href={ledgerUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  data-embed-platform-ledger-link
                  className={buttonClass({
                    variant: "primary",
                    size: "sm",
                    className: "min-h-11 w-full shrink-0 whitespace-nowrap @sm/card:w-auto",
                  })}
                >
                  Xem sổ cái công khai
                  <span className="sr-only"> (mở thẻ mới)</span>
                </a>
              </div>
            </>
          )
        ) : (
          <div className="flex flex-col gap-2.5 border-t border-border pt-2.5 @sm/card:flex-row @sm/card:items-center @sm/card:justify-between @sm/card:gap-3 @sm/card:pt-3">
            <div className="min-w-0 flex-1 space-y-1">
              <p className={clsx("text-sm font-medium text-fg", options.compact && "line-clamp-2")}>
                Give.vn không giữ tiền hộ và thu 0% phí nền tảng. Mỗi chiến dịch dùng một tài khoản ngân hàng riêng theo
                Nghị định 93/2021.
              </p>
              {!options.compact && (
                <p className="text-sm text-muted" data-embed-platform-fallback-note>
                  {stats === null
                    ? "Số liệu trực tiếp tạm thời chưa tải được. Xem sổ cái công khai mới nhất trực tiếp trên Give.vn."
                    : "Số liệu toàn nền tảng sẽ tự cập nhật từ sao kê ngay khi chiến dịch công khai đầu tiên nhận đóng góp."}
                </p>
              )}
            </div>
            <a
              href={ledgerUrl}
              target="_blank"
              rel="noopener noreferrer"
              data-embed-platform-ledger-link
              className={buttonClass({
                variant: "primary",
                size: "sm",
                className: "min-h-11 w-full shrink-0 whitespace-nowrap @sm/card:w-auto",
              })}
            >
              {options.compact ? "Xem sổ cái" : "Xem sổ cái công khai"}
              <span className="sr-only"> (mở thẻ mới)</span>
            </a>
          </div>
        )}

        <footer className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 border-t border-border pt-2 text-sm text-muted">
          <a
            href={checkerUrl}
            target="_blank"
            rel="noopener noreferrer"
            data-embed-platform-checker-link
            className="hit-area inline-flex items-center font-medium whitespace-nowrap text-muted underline decoration-border transition-colors hover:text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
          >
            Đối chiếu tại give.vn/kiem-tra
            <span className="sr-only"> (mở thẻ mới)</span>
          </a>
          {options.compact ? (
            compactCaveatText ? (
              <span
                data-embed-platform-note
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
