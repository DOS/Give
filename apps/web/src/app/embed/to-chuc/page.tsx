import clsx from "clsx"
import type { Metadata } from "next"

import { VerificationBadge } from "@/components/badges"
import { Badge } from "@/components/ui/Badge"
import { buttonClass } from "@/components/ui/Button"
import { CheckBadgeIcon, ShieldIcon } from "@/components/ui/icons"
import { siteOrigin } from "@/lib/auth/origin"
import { formatVnd } from "@/lib/format"
import { sanitizeGiveShareOrigin } from "@/lib/give-share-origin"
import {
  filterAndSortOrganizers,
  loadOrganizerDirectory,
  ORGANIZER_DIRECTORY_CAMPAIGN_LIMIT,
  type OrganizerDirectoryEntry,
} from "@/lib/organizer-directory"
import {
  buildOrganizerDirectoryOutboundUrl,
  buildOrganizerProfileOutboundUrl,
  clampNonNegativeInt,
  ORGANIZER_DIRECTORY_EMBED_CANONICAL_PATH,
  ORGANIZER_DIRECTORY_EMBED_CHECKER_PATH,
  organizerDirectoryEmbedLimit,
  parseOrganizerDirectoryEmbedOptions,
  resolveOrganizerEmbedExplainedPercent,
  sanitizeOrganizerEmbedDisplayName,
  sanitizeOrganizerEmbedHandle,
} from "@/lib/organizer-directory-embed"
import { organizerInitial } from "@/lib/organizer-handle"
import { ORGANIZER_KIND_LABELS } from "@/lib/organizer-profile"

export const dynamic = "force-dynamic"

const COUNT = new Intl.NumberFormat("vi-VN")

function formatCount(value: number): string {
  return COUNT.format(clampNonNegativeInt(value))
}

function formatSafeVnd(value: number): string {
  return formatVnd(clampNonNegativeInt(value))
}

export const metadata: Metadata = {
  title: "Danh bạ người tổ chức minh bạch",
  description:
    "Thẻ nhúng danh sách các tổ chức và cá nhân công khai sao kê minh bạch từng đồng trên Give.vn: không giữ tiền hộ, 0% phí nền tảng.",
  alternates: { canonical: ORGANIZER_DIRECTORY_EMBED_CANONICAL_PATH },
  robots: { index: false, follow: false },
}

export interface EmbedOrganizersDirectoryPageProps {
  searchParams?: Promise<Record<string, string | string[] | undefined>>
}

interface RenderableOrganizerRow {
  entry: OrganizerDirectoryEntry
  safeHandle: string
  href: string
  safeDisplayName: string
  initial: string
  allNonVnd: boolean
  hasDisbursements: boolean
  explainedPercent: number | null
  hasUnexplainedWarning: boolean
}

function toRenderableRow(entry: OrganizerDirectoryEntry, canonicalOrigin: string): RenderableOrganizerRow | null {
  const safeHandle = sanitizeOrganizerEmbedHandle(entry.handle)
  if (!safeHandle) return null
  const href = buildOrganizerProfileOutboundUrl(safeHandle, { origin: canonicalOrigin })
  if (!href) return null

  const isVerified = entry.verificationStatus === "verified"
  const safeDisplayName = sanitizeOrganizerEmbedDisplayName(entry.displayName, { isVerified })
  const initial = organizerInitial(safeDisplayName) || "G"
  const safeCampaignCount = clampNonNegativeInt(entry.publicCampaignCount)
  const safeExcludedNonVnd = clampNonNegativeInt(entry.excludedNonVndCampaignCount)
  const safeRaised = clampNonNegativeInt(entry.totalVerifiedRaisedVnd)
  const safeDisbursed = clampNonNegativeInt(entry.totalDisbursedVnd)
  const hasDisbursements = Number.isFinite(entry.totalDisbursedVnd) && entry.totalDisbursedVnd > 0
  const allNonVnd =
    safeCampaignCount > 0 && safeExcludedNonVnd >= safeCampaignCount && safeRaised === 0 && safeDisbursed === 0

  const explainedPercent = allNonVnd
    ? null
    : resolveOrganizerEmbedExplainedPercent({
        disbursementsExplainedPercent: entry.disbursementsExplainedPercent,
        totalDisbursedVnd: entry.totalDisbursedVnd,
        totalExplainedOutVnd: entry.totalExplainedOutVnd,
        totalUnexplainedOutCount: entry.totalUnexplainedOutCount,
      })

  const hasUncertainUnexplained =
    !allNonVnd && (!Number.isFinite(entry.totalUnexplainedOutCount) || entry.totalUnexplainedOutCount < 0)
  const hasLedgerDelta =
    !allNonVnd &&
    hasDisbursements &&
    Number.isFinite(entry.totalExplainedOutVnd) &&
    entry.totalExplainedOutVnd < entry.totalDisbursedVnd
  const hasUnexplainedWarning =
    !allNonVnd &&
    ((Number.isFinite(entry.totalUnexplainedOutCount) && entry.totalUnexplainedOutCount > 0) ||
      hasUncertainUnexplained ||
      hasLedgerDelta)

  return {
    entry,
    safeHandle,
    href,
    safeDisplayName,
    initial,
    allNonVnd,
    hasDisbursements,
    explainedPercent,
    hasUnexplainedWarning,
  }
}

/**
 * Clickjacking-safe, chrome-free, strictly read-only Live Embeddable
 * Organizers Directory Widget for third-party `<iframe>` embeds
 * (`/embed/to-chuc`, Give v116C, DOS/Give#1557).
 *
 * Security, privacy (Decree 13/2023) & honesty invariants:
 * - Uses strictly anonymous `loadOrganizerDirectory()` (cached 300s, fail-open,
 *   zero N+1, zero PII) + `filterAndSortOrganizers()`.
 * - Covered by existing `proxy.ts` (`/embed/*` anonymous bypass, zero
 *   `Set-Cookie`) and `next.config.ts` (`frame-ancestors *` on `/embed/:path*`).
 * - Applies `data-embed-theme` (`light | dark | auto`) using Give's semantic
 *   tokens (`globals.css`, zero raw Tailwind palette classes).
 * - Fails honestly: never fabricates `0` organizers or `0 ₫` when the snapshot
 *   is unavailable; caps explained `%` at `<= 99%` whenever unexplained
 *   outflows or ledger deltas exist; scrubs display names against Decree 13
 *   PII and `GV...` codes.
 */
export default async function EmbedOrganizersDirectoryPage({ searchParams }: EmbedOrganizersDirectoryPageProps = {}) {
  const [snapshot, resolvedSearchParams] = await Promise.all([
    loadOrganizerDirectory(),
    searchParams ?? Promise.resolve<Record<string, string | string[] | undefined>>({}),
  ])

  const options = parseOrganizerDirectoryEmbedOptions(resolvedSearchParams)
  const limit = organizerDirectoryEmbedLimit(options.compact)
  const canonicalOrigin = sanitizeGiveShareOrigin(siteOrigin())
  const directoryUrl = buildOrganizerDirectoryOutboundUrl({
    origin: canonicalOrigin,
    verified: options.verified,
    kind: options.kind,
  })
  const checkerUrl = `${canonicalOrigin}${ORGANIZER_DIRECTORY_EMBED_CHECKER_PATH}`

  const matched =
    snapshot !== null
      ? filterAndSortOrganizers(snapshot.organizers, {
          kind: options.kind,
          activity: "all",
          verified: options.verified,
          q: null,
          sort: "transparency",
        })
      : []

  const validRows = matched
    .map((entry) => toRenderableRow(entry, canonicalOrigin))
    .filter((row): row is RenderableOrganizerRow => row !== null)

  const visibleRows = validRows.slice(0, limit)
  const totalMatched = validRows.length
  const stateMode = snapshot === null ? "unavailable" : visibleRows.length > 0 ? "live" : "empty"
  const hasFilter = options.verified || options.kind !== null

  const hasVisibleUnexplained = visibleRows.some((row) => row.hasUnexplainedWarning)
  const caveats: string[] = []
  if (snapshot !== null) {
    if (snapshot.isTruncated) {
      caveats.push(
        options.compact
          ? `Tối đa ${formatCount(ORGANIZER_DIRECTORY_CAMPAIGN_LIMIT)} chiến dịch`
          : `Đang tổng hợp từ ${formatCount(ORGANIZER_DIRECTORY_CAMPAIGN_LIMIT)} chiến dịch công khai đầu tiên`
      )
    }
    if (snapshot.excludedNonVndCampaignCount > 0) {
      caveats.push(
        options.compact
          ? `Chưa gồm ${formatCount(snapshot.excludedNonVndCampaignCount)} chiến dịch ngoài VND`
          : `Tổng VND chưa gồm ${formatCount(snapshot.excludedNonVndCampaignCount)} chiến dịch ngoài VND`
      )
    }
    if (hasVisibleUnexplained) {
      caveats.push(
        options.compact
          ? "Có khoản chi chưa giải trình"
          : "Một số đơn vị còn khoản chi đang đối chiếu hoặc chưa giải trình"
      )
    }
  }

  const filterSummaryParts: string[] = []
  if (options.kind === "organization") filterSummaryParts.push("Tổ chức")
  if (options.kind === "individual") filterSummaryParts.push("Cá nhân")
  if (options.verified) filterSummaryParts.push("Đã xác minh")
  const subtitleText =
    filterSummaryParts.length > 0
      ? `Lọc: ${filterSummaryParts.join(" · ")} · Xếp theo tỷ lệ giải trình`
      : "Xếp hạng theo tỷ lệ chi tiêu đã giải trình · 0% phí nền tảng"

  return (
    <article
      data-embed-theme={options.theme}
      data-embed-organizers-widget={stateMode}
      data-embed-organizers-variant={options.compact ? "compact" : "standard"}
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
                  Người tổ chức minh bạch
                </h1>
                <Badge tone="brand" className="shrink-0">
                  0% phí
                </Badge>
              </div>
              {!options.compact && <p className="hidden truncate text-sm text-muted @xs/card:block">{subtitleText}</p>}
            </div>
          </div>
          <span className="shrink-0 text-sm font-bold text-primary">Give.vn</span>
        </div>

        {snapshot === null ? (
          <div
            data-embed-organizers-unavailable=""
            className="flex flex-1 flex-col justify-center gap-2 border-t border-border py-4"
          >
            <p className="text-sm font-medium text-fg">Tạm thời chưa tải được danh bạ người tổ chức.</p>
            <p className="text-sm text-muted">
              Give.vn không giữ tiền hộ và thu 0% phí nền tảng. Hãy mở danh bạ trực tiếp để xem số liệu mới nhất.
            </p>
          </div>
        ) : visibleRows.length > 0 ? (
          <section
            aria-label="Danh sách người tổ chức minh bạch"
            data-embed-organizers-list=""
            className="min-w-0 flex-1 border-t border-border pt-2"
          >
            <ul className={options.compact ? "space-y-1.5" : "space-y-2"}>
              {visibleRows.map((row) => {
                const { entry, safeHandle, hasDisbursements } = row
                const explainedLabel =
                  row.explainedPercent !== null
                    ? `${row.explainedPercent}%`
                    : row.allNonVnd
                      ? null
                      : hasDisbursements
                        ? "Đang đối chiếu"
                        : "Chưa chi"
                const explainedClass =
                  row.explainedPercent === null
                    ? hasDisbursements && !row.allNonVnd
                      ? "text-warning"
                      : "text-muted"
                    : row.explainedPercent === 100
                      ? "text-primary"
                      : "text-warning"

                return (
                  <li key={safeHandle} className="min-w-0">
                    <a
                      href={row.href}
                      target="_blank"
                      rel="noopener noreferrer"
                      data-embed-organizer-link={safeHandle}
                      className={clsx(
                        "flex min-h-11 items-center justify-between gap-2.5 rounded bg-surface px-3 text-fg transition-colors hover:bg-primary-soft hover:text-primary focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary",
                        options.compact ? "py-1.5" : "py-2"
                      )}
                    >
                      <div className="flex min-w-0 flex-1 items-center gap-2.5">
                        <span
                          aria-hidden
                          className="inline-flex size-8 shrink-0 items-center justify-center rounded bg-raised text-sm font-bold text-muted"
                        >
                          {row.initial}
                        </span>
                        <div className="min-w-0 flex-1">
                          <div className="flex min-w-0 items-center gap-1.5">
                            <span className="min-w-0 truncate text-sm font-semibold">{row.safeDisplayName}</span>
                            {entry.verificationStatus === "verified" && (
                              <>
                                {!options.compact && (
                                  <span className="hidden shrink-0 @sm/card:inline-flex">
                                    <VerificationBadge status={entry.verificationStatus} />
                                  </span>
                                )}
                                <span
                                  className={clsx(
                                    "inline-flex shrink-0 items-center text-primary",
                                    !options.compact && "@sm/card:hidden"
                                  )}
                                >
                                  <CheckBadgeIcon width={16} height={16} aria-hidden />
                                  <span className="sr-only">Đã xác minh</span>
                                </span>
                              </>
                            )}
                          </div>
                          <p className="truncate text-sm text-muted">
                            @{safeHandle}
                            {!options.compact ? ` · ${ORGANIZER_KIND_LABELS[entry.kind]}` : ""}
                            {!options.compact ? ` · ${formatCount(entry.publicCampaignCount)} chiến dịch` : ""}
                          </p>
                        </div>
                      </div>

                      <div className="shrink-0 text-right tabular-nums">
                        <p className="text-sm font-bold text-fg" data-embed-organizer-metric="verified-raised">
                          {row.allNonVnd ? "Ngoài VND" : formatSafeVnd(entry.totalVerifiedRaisedVnd)}
                        </p>
                        {explainedLabel !== null && (
                          <p
                            className={clsx("text-sm font-semibold", explainedClass)}
                            data-embed-organizer-metric="disbursements-explained"
                          >
                            {row.explainedPercent !== null ? `Giải trình ${explainedLabel}` : explainedLabel}
                          </p>
                        )}
                      </div>
                      <span className="sr-only"> (mở thẻ mới)</span>
                    </a>
                  </li>
                )
              })}
            </ul>
          </section>
        ) : (
          <div
            data-embed-organizers-empty=""
            className="flex flex-1 flex-col justify-center gap-2 border-t border-border py-4"
          >
            <p className="text-sm font-medium text-fg">
              {hasFilter ? "Chưa có người tổ chức nào khớp bộ lọc đang chọn." : "Chưa có người tổ chức công khai nào."}
            </p>
            <p className="text-sm text-muted">
              Hồ sơ người tổ chức có chiến dịch công khai trên Give.vn sẽ tự động hiển thị tại đây.
            </p>
          </div>
        )}

        <div className="flex flex-col gap-2 border-t border-border pt-2.5 @sm/card:flex-row @sm/card:items-center @sm/card:justify-between">
          <p
            data-embed-organizers-note=""
            className={clsx(
              "min-w-0 flex-1 text-sm break-words tabular-nums",
              hasVisibleUnexplained ? "font-medium text-warning" : "text-muted"
            )}
          >
            {caveats.length > 0
              ? caveats.join(" · ")
              : snapshot !== null && visibleRows.length > 0
                ? totalMatched > visibleRows.length
                  ? `Hiển thị ${formatCount(visibleRows.length)} / ${formatCount(totalMatched)} người tổ chức`
                  : `${formatCount(totalMatched)} người tổ chức công khai`
                : "Give.vn không giữ tiền · 0% phí nền tảng"}
          </p>
          <a
            href={directoryUrl}
            target="_blank"
            rel="noopener noreferrer"
            data-embed-organizers-directory-link=""
            className={buttonClass({
              variant: "primary",
              size: "sm",
              className: "min-h-11 w-full shrink-0 whitespace-nowrap @sm/card:w-auto",
            })}
          >
            {options.compact ? "Xem tất cả" : "Xem danh bạ trên Give.vn"}
            <span className="sr-only"> (mở thẻ mới)</span>
          </a>
        </div>

        <footer className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 border-t border-border pt-2 text-sm text-muted">
          <a
            href={checkerUrl}
            target="_blank"
            rel="noopener noreferrer"
            data-embed-organizers-checker-link=""
            className="hit-area inline-flex items-center font-medium whitespace-nowrap text-muted underline decoration-border transition-colors hover:text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
          >
            Đối chiếu tại give.vn/kiem-tra
            <span className="sr-only"> (mở thẻ mới)</span>
          </a>
          {!options.compact && (
            <span className="hidden truncate @sm/card:inline">Sao kê công khai · Không lưu thông tin cá nhân</span>
          )}
        </footer>
      </div>
    </article>
  )
}
