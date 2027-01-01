import clsx from "clsx"
import type { Metadata } from "next"
import Link from "next/link"
import { notFound, redirect } from "next/navigation"

import { ManualMatchList, PaidBreakdownCard } from "@/components/Reconciliation"
import { Badge } from "@/components/ui/Badge"
import { buttonClass, ButtonLink } from "@/components/ui/Button"
import { Callout } from "@/components/ui/Callout"
import { EmptyState } from "@/components/ui/EmptyState"
import {
  AlertCircleIcon,
  CheckIcon,
  ChevronDownIcon,
  CloseIcon,
  DownloadIcon,
  ShieldIcon,
  SparkIcon,
} from "@/components/ui/icons"
import { InfoTip } from "@/components/ui/InfoTip"
import { PageHeader } from "@/components/ui/PageHeader"
import { TagLink } from "@/components/ui/Tag"
import { requireSession } from "@/lib/auth/session"
import { getCampaignById, isPublicStatus } from "@/lib/campaigns"
import { formatVnd } from "@/lib/format"
import { isUuid } from "@/lib/ids"
import { OWN_CONTRIBUTION_SCOPE } from "@/lib/own-contribution"
import { maskPrintableCampaignQuery } from "@/lib/print-query-mask"
import { listManualMatches, paidBreakdown } from "@/lib/reconciliation"
import { dbAs } from "@/lib/supabase"
import {
  buildSmartUnmatchedSuggestions,
  redactUnmatchedMemo,
  serializeSmartUnmatchedBatch,
  type SerializedSmartUnmatchedItem,
  type SmartMatchReason,
} from "@/lib/unmatched-assistant"
import { listMatchCandidatesPaginated, MATCH_CANDIDATES_MAX_ROWS } from "@/lib/unmatched-candidates"
import { computeUnmatchedNextStep, type UnmatchedNextStep } from "@/lib/unmatched-next-step"
import {
  computeUnmatchedHealth,
  countActiveUnmatchedFilters,
  filterAndSortUnmatchedItems,
  hasActiveUnmatchedFilters,
  listUnmatchedPaginated,
  parseUnmatchedWorkbenchFilters,
  UNMATCHED_FILTER_LABELS,
  UNMATCHED_FILTERS,
  UNMATCHED_QUERY_MAX_LENGTH,
  UNMATCHED_SORT_LABELS,
  UNMATCHED_SORTS,
  UNMATCHED_UI_PAGE_LIMIT,
  unmatchedExportFilename,
  unmatchedExportHref,
  unmatchedWorkbenchHref,
  type CandidateMatchReason,
  type UnmatchedHealthSummary,
  type UnmatchedWorkbenchFilters,
  type UnmatchedWorkbenchItem,
} from "@/lib/unmatched-workbench"
import { isSessionRejected } from "@/server/contributions"

import { MeDetail } from "../../../_components/MePage"

import { matchTransaction } from "./actions"
import { batchMatchTransactions } from "./batch-actions"
import { PrintUnmatchedButton } from "./PrintUnmatchedButton"
import { SmartReconcileQueue } from "./SmartReconcileQueue"
import { UnmatchedWorkbenchCard } from "./UnmatchedWorkbenchCard"

export const metadata: Metadata = { title: "Giao dịch chưa khớp", robots: { index: false } }

const COUNT = new Intl.NumberFormat("vi-VN")
const UNMATCHED_FILTER_AUTO_OPEN_THRESHOLD = 5

/**
 * Route-scoped A4 portrait print stylesheet for `/quan-ly/chien-dich/[id]/chua-khop`
 * (DOS/Give#1313). Kept static and local inside `[data-unmatched-workbench-root]`
 * so `globals.css` stays untouched, unmounts cleanly on navigation, enforces A4
 * portrait margins and dark-on-white ink, hides the `PageHeader` back link and
 * interactive filter/match forms in print, lets multi-row queues paginate across
 * pages, and protects headings, summary strips, and individual transaction cards
 * from mid-page splits.
 */
const UNMATCHED_WORKBENCH_A4_PRINT_CSS = [
  "@page { size: A4 portrait; margin: 14mm 12mm 16mm 12mm; }",
  "@media print {",
  "  [data-unmatched-workbench-root] {",
  "    background: #ffffff !important;",
  "    color: #111318 !important;",
  "    -webkit-print-color-adjust: exact;",
  "    print-color-adjust: exact;",
  "  }",
  "  .container-page:has([data-unmatched-workbench-root]) {",
  "    display: block !important;",
  "    max-width: none !important;",
  "    padding-inline: 0 !important;",
  "    padding-block: 0 !important;",
  "  }",
  '  [data-unmatched-workbench-root] > header > p:has(> a[href^="/quan-ly/"]) {',
  "    display: none !important;",
  "  }",
  "  [data-unmatched-workbench-root] [data-unmatched-columns] {",
  "    display: block !important;",
  "  }",
  "  [data-unmatched-workbench-root] form,",
  "  [data-unmatched-workbench-root] [data-unmatched-filters-disclosure],",
  "  [data-unmatched-workbench-root] [data-manual-fallback-disclosure],",
  "  [data-unmatched-workbench-root] [data-unmatched-tx] details:has(> form),",
  "  [data-unmatched-workbench-root] [data-smart-reconcile-queue] [data-selected-summary],",
  "  [data-unmatched-workbench-root] [data-smart-reconcile-queue] th:first-child,",
  "  [data-unmatched-workbench-root] [data-smart-reconcile-queue] td:first-child,",
  "  [data-unmatched-workbench-root] [data-smart-reconcile-queue] th:last-child,",
  "  [data-unmatched-workbench-root] [data-smart-reconcile-queue] td:last-child,",
  "  [data-unmatched-workbench-root] [data-smart-reconcile-queue] button,",
  "  [data-unmatched-workbench-root] [data-suggestions] button {",
  "    display: none !important;",
  "  }",
  "  [data-unmatched-workbench-root] .overflow-x-auto,",
  '  [data-unmatched-workbench-root] [data-slot="table-container"] {',
  "    overflow: visible !important;",
  "    break-inside: auto !important;",
  "    page-break-inside: auto !important;",
  "  }",
  "  [data-unmatched-workbench-root] [data-smart-reconcile-queue],",
  "  [data-unmatched-workbench-root] ul,",
  "  [data-unmatched-workbench-root] table {",
  "    break-inside: auto !important;",
  "    page-break-inside: auto !important;",
  "  }",
  "  [data-unmatched-workbench-root] table {",
  "    min-width: 0 !important;",
  "    width: 100% !important;",
  "  }",
  "  [data-unmatched-workbench-root] thead {",
  "    display: table-header-group;",
  "  }",
  "  [data-unmatched-workbench-root] tfoot {",
  "    display: table-footer-group;",
  "  }",
  "  [data-unmatched-workbench-root] h1,",
  "  [data-unmatched-workbench-root] h2,",
  "  [data-unmatched-workbench-root] h3 {",
  "    break-after: avoid;",
  "    page-break-after: avoid;",
  "  }",
  "  [data-unmatched-workbench-root] [data-unmatched-next-step],",
  "  [data-unmatched-workbench-root] [data-health-strip],",
  "  [data-unmatched-workbench-root] [data-unmatched-tx],",
  '  [data-unmatched-workbench-root] section[aria-labelledby="manual-matches-heading"] li,',
  "  [data-unmatched-workbench-root] tr {",
  "    break-inside: avoid;",
  "    page-break-inside: avoid;",
  "  }",
  "}",
].join("\n")

function mapSmartReasonToCandidateReason(reason: SmartMatchReason): CandidateMatchReason | null {
  switch (reason) {
    case "exact_code":
      return "exact_code"
    case "checksum_repaired_code":
    case "ocr_code_hint":
      return "code_hint"
    case "exact_amount":
      return "exact_amount"
    case "name_match":
      return "counterparty_name_match"
    case "date_close":
      return "date_close"
    case "date_week":
      return "date_week"
    default:
      return null
  }
}

/**
 * Organizer Unmatched Reconciliation Workbench 2.0 (DOS/Give#419):
 * Reconciliation Health KPI strip, deterministic server-side candidate ranking,
 * URL-driven priority filters/search/sort, and owner-only zero-PII audit CSV export.
 *
 * Security invariant (#264): strictly owner-only (`campaign.organizer_id ===
 * session.user.id`), reading exclusively through `dbAs(session.accessToken)`
 * (ZERO `dbService()`). Co-organizer editors receive `404`.
 */
export default async function UnmatchedPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>
  searchParams?: Promise<Record<string, string | string[] | undefined>>
}) {
  const { id } = await params
  const filters = parseUnmatchedWorkbenchFilters(searchParams ? await searchParams : {})
  const returnPath = isUuid(id) ? unmatchedWorkbenchHref(id, filters) : "/quan-ly/chien-dich"
  const session = await requireSession(returnPath)
  if (!isUuid(id)) notFound()

  const db = dbAs(session.accessToken)
  let campaign
  try {
    campaign = await getCampaignById(db, id)
  } catch (error) {
    if (isSessionRejected(error)) redirect(`/auth/login?return_path=${encodeURIComponent(returnPath)}`)
    throw error
  }
  if (!campaign || campaign.organizer_id !== session.user.id) notFound()

  let unmatchedResult
  let breakdown
  let matches
  let candidateResult
  try {
    ;[unmatchedResult, breakdown, matches, candidateResult] = await Promise.all([
      listUnmatchedPaginated(db, campaign.id),
      paidBreakdown(db, campaign.id),
      listManualMatches(db, { campaignId: campaign.id }),
      listMatchCandidatesPaginated(db, campaign.id, session.user),
    ])
  } catch (error) {
    if (isSessionRejected(error)) redirect(`/auth/login?return_path=${encodeURIComponent(returnPath)}`)
    throw error
  }

  const { transactions: unmatched, isTruncated } = unmatchedResult
  const { candidates, truncated: candidatesTruncated } = candidateResult
  const smartResult = buildSmartUnmatchedSuggestions(unmatched, candidates, {
    organizerId: campaign.organizer_id,
    viewerId: session.user.id,
  })
  const smartBatch = serializeSmartUnmatchedBatch(smartResult)
  const smartByTxId = new Map<string, SerializedSmartUnmatchedItem>(
    smartBatch.items.map((smartItem) => [smartItem.transactionId, smartItem])
  )
  const batchEligibleItems = smartBatch.items.filter(
    (smartItem) => smartItem.batchEligible && smartItem.matchBlocked === null
  )

  const items: UnmatchedWorkbenchItem[] = smartResult.items.map((smartItem) => ({
    tx: smartItem.tx,
    matchBlocked: smartItem.matchBlocked,
    topConfidence: smartItem.topConfidence,
    suggestions: smartItem.suggestions.map((suggestion) => ({
      candidate: suggestion.candidate,
      score: suggestion.score,
      confidence: suggestion.confidence,
      reasons: suggestion.reasons
        .map(mapSmartReasonToCandidateReason)
        .filter((reason): reason is CandidateMatchReason => reason !== null),
      exactAmount: suggestion.exactAmount,
      timeDiffMs: suggestion.timeDiffMs,
    })),
  }))

  const health = computeUnmatchedHealth({
    items,
    breakdown,
    isTruncated,
  })
  const campaignIsPublic = isPublicStatus(campaign.status)
  const blockedReturnedCount = items.filter(
    (item) => item.tx.returned_explanation !== null && item.matchBlocked !== null
  ).length
  const nextStep = computeUnmatchedNextStep({
    campaignId: campaign.id,
    campaignSlug: campaign.slug,
    isPublic: campaignIsPublic,
    health,
    batchEligibleCount: batchEligibleItems.length,
    batchEligibleAmountVnd: smartResult.summary.batchEligibleAmountVnd,
    collisionCount: smartBatch.summary.collisionCount,
    splitClusterCount: smartBatch.summary.splitClusterCount,
    blockedReturnedCount,
    filters,
  })

  const filteredItems = filterAndSortUnmatchedItems(items, filters)
  const visibleItems = filteredItems.slice(0, UNMATCHED_UI_PAGE_LIMIT)
  const hasFilters = hasActiveUnmatchedFilters(filters)
  const maskedQuery = filters.q !== "" ? maskPrintableCampaignQuery(filters.q).trim() : ""
  const activeFilterCount = countActiveUnmatchedFilters(filters)
  const filterDisclosureOpen = hasFilters || items.length > UNMATCHED_FILTER_AUTO_OPEN_THRESHOLD

  const fullExportHref = unmatchedExportHref(campaign.id)
  const fullExportFilename = unmatchedExportFilename(campaign)
  const filteredExportHref = unmatchedExportHref(campaign.id, filters)
  const filteredExportFilename = unmatchedExportFilename(campaign, filters)
  const resetHref = unmatchedWorkbenchHref(campaign.id)
  const formKey = [filters.filter, filters.q, filters.sort].join("\0")

  return (
    <MeDetail>
      <div data-unmatched-workbench-root="" className="min-w-0 space-y-12 print:space-y-6">
        <style data-unmatched-workbench-print-css="">{UNMATCHED_WORKBENCH_A4_PRINT_CSS}</style>
        <PageHeader
          back={{ href: `/quan-ly/chien-dich/${campaign.id}`, label: campaign.title }}
          title="Giao dịch chưa khớp"
          actions={
            <>
              <PrintUnmatchedButton />
              <a
                href={fullExportHref}
                download={fullExportFilename}
                className={buttonClass({ variant: "secondary", size: "sm", className: "print:hidden" })}
              >
                <DownloadIcon aria-hidden />
                <span>Tải CSV kiểm toán</span>
              </a>
            </>
          }
        >
          <div className="flex flex-wrap items-center gap-1.5">
            <span>
              Tiền đã vào tài khoản nhận nhưng thiếu mã ủng hộ hợp lệ — đối soát thủ công để gắn đúng lượt ủng hộ.
            </span>
            <InfoTip variant="help" label="Giải thích cách đối soát thủ công và bảo toàn tổng thu">
              Nếu bạn biết khoản này của lượt ủng hộ nào (người ủng hộ báo lại, hoặc đúng tên và số tiền), hãy khớp tay.
              Khớp tay chỉ chuyển khoản tiền từ &quot;chưa khớp&quot; sang &quot;đã khớp&quot;: tổng đã thanh toán không
              đổi. Mọi lần khớp tay được ghi vào nhật ký kiểm toán. Không ai khớp tay tiền vào lượt ủng hộ của chính
              mình ({OWN_CONTRIBUTION_SCOPE}), nên các lượt đó không có trong danh sách: khoản tiền cho lượt ủng hộ của
              bạn tự khớp khi nội dung chuyển khoản có đúng mã ủng hộ; nếu không, nhân viên tài chính của Give sẽ khớp
              giúp.
            </InfoTip>
          </div>
        </PageHeader>

        <UnmatchedNextStepCard nextStep={nextStep} />

        <UnmatchedHealthStrip campaignId={campaign.id} health={health} filters={filters} />

        {/* One 8-column reading column (DESIGN.md 2.2). */}
        <div data-unmatched-columns="" className="lg:grid lg:grid-cols-12 lg:gap-x-6">
          <div className="min-w-0 space-y-12 lg:col-span-8 print:space-y-6">
            {breakdown && (
              <div data-paid-breakdown-disclosure="true" className="space-y-3">
                <div className="flex flex-wrap items-center gap-2 text-sm text-muted tabular-nums">
                  <span className="font-medium text-fg">Tổng tiền đã vào: {formatVnd(breakdown.paid)}</span>
                  <span aria-hidden>·</span>
                  <span>Đã khớp {formatVnd(breakdown.received)}</span>
                  <span aria-hidden>·</span>
                  <span>Chưa khớp {formatVnd(breakdown.unmatched)}</span>
                  {breakdown.other !== 0 && (
                    <>
                      <span aria-hidden>·</span>
                      <span>Khác {formatVnd(breakdown.other)}</span>
                    </>
                  )}
                  <InfoTip variant="info" label="Giải thích cơ cấu tiền đã vào tài khoản khi khớp thủ công">
                    Tổng tiền đã vào tài khoản không đổi khi bạn khớp tay: mỗi lần khớp chỉ chuyển số tiền từ &quot;Chưa
                    khớp&quot; sang &quot;Đã khớp với lượt ủng hộ&quot;. Mọi thao tác đều ghi vào nhật ký kiểm toán.
                  </InfoTip>
                </div>
                <details className="group/paid-breakdown min-w-0">
                  <summary className="inline-flex min-h-11 cursor-pointer list-none items-center gap-2 rounded text-sm font-medium text-fg transition-colors duration-150 hover:text-primary motion-reduce:transition-none [&::-webkit-details-marker]:hidden">
                    <ChevronDownIcon
                      width={16}
                      height={16}
                      className="shrink-0 -rotate-90 text-muted transition-transform duration-150 group-open/paid-breakdown:rotate-0 motion-reduce:transition-none"
                    />
                    <span>Xem chi tiết cơ cấu tiền đã vào tài khoản</span>
                  </summary>
                  <div className="mt-3">
                    <PaidBreakdownCard breakdown={breakdown} />
                  </div>
                </details>
              </div>
            )}

            {candidatesTruncated && (
              <Callout
                tone="warning"
                data-candidates-truncated="true"
                title={`Đang đối chiếu với ${COUNT.format(MATCH_CANDIDATES_MAX_ROWS)} lượt ủng hộ mới nhất`}
              >
                <p className="tabular-nums">
                  Chiến dịch có hơn {COUNT.format(MATCH_CANDIDATES_MAX_ROWS)} lượt ủng hộ đang mở. Danh sách gợi ý thông
                  minh và ô chọn chỉ tải tối đa {COUNT.format(MATCH_CANDIDATES_MAX_ROWS)} lượt mới nhất; với các lượt cũ
                  hơn, bạn vẫn có thể nhập trực tiếp mã GV vào biểu mẫu thủ công bên dưới.
                </p>
              </Callout>
            )}

            <SmartReconcileQueue
              campaignId={campaign.id}
              items={batchEligibleItems}
              batchCollisionCount={smartBatch.summary.collisionCount}
              splitClusterCount={smartBatch.summary.splitClusterCount}
              action={batchMatchTransactions.bind(null, campaign.id)}
            />

            <section aria-labelledby="unmatched-heading">
              <h2
                id="unmatched-heading"
                className="mb-6 flex min-w-0 scroll-mt-24 flex-wrap items-center gap-3 text-h2"
              >
                Chờ khớp
                {hasFilters ? (
                  <Badge tone="brand">
                    {COUNT.format(filteredItems.length)} / {COUNT.format(items.length)}
                    {isTruncated ? "+" : ""}
                  </Badge>
                ) : (
                  <Badge tone={items.length > 0 ? "warning" : "neutral"}>
                    {COUNT.format(items.length)}
                    {isTruncated ? "+" : ""}
                  </Badge>
                )}
              </h2>

              {(items.length > 0 || hasFilters) && (
                <details
                  key={filterDisclosureOpen ? `unmatched-filters-open-${formKey}` : "unmatched-filters-closed"}
                  open={filterDisclosureOpen}
                  className="group/unmatched-filters mb-6 min-w-0 card p-4 sm:p-6 print:hidden"
                  data-unmatched-filters-disclosure="true"
                >
                  <summary className="flex min-h-11 min-w-0 cursor-pointer list-none items-center justify-between gap-3 rounded text-sm font-semibold text-fg transition-colors duration-150 hover:text-primary motion-reduce:transition-none [&::-webkit-details-marker]:hidden">
                    <span className="flex min-w-0 flex-wrap items-center gap-2">
                      <ChevronDownIcon
                        width={16}
                        height={16}
                        className="shrink-0 -rotate-90 text-muted transition-transform duration-150 group-open/unmatched-filters:rotate-0 motion-reduce:transition-none"
                      />
                      <span>Lọc và tìm giao dịch chưa khớp</span>
                      {activeFilterCount > 0 ? (
                        <Badge tone="brand" wrap>
                          Đang lọc ({COUNT.format(activeFilterCount)})
                        </Badge>
                      ) : (
                        <span className="font-normal text-muted tabular-nums">
                          {COUNT.format(items.length)}
                          {isTruncated ? "+" : ""} giao dịch
                        </span>
                      )}
                    </span>
                  </summary>
                  <form
                    key={formKey}
                    action={resetHref}
                    method="get"
                    aria-label="Lọc và tìm giao dịch chưa khớp"
                    className="mt-4 space-y-4 border-t border-border pt-4"
                  >
                    <div className="grid gap-4 sm:grid-cols-2 [&>*]:min-w-0">
                      <div>
                        <label htmlFor="unmatched-filter" className="label">
                          Nhóm ưu tiên
                        </label>
                        <select id="unmatched-filter" name="filter" className="field" defaultValue={filters.filter}>
                          {UNMATCHED_FILTERS.map((value) => (
                            <option key={value} value={value}>
                              {UNMATCHED_FILTER_LABELS[value]}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label htmlFor="unmatched-sort" className="label">
                          Sắp xếp
                        </label>
                        <select id="unmatched-sort" name="sort" className="field" defaultValue={filters.sort}>
                          {UNMATCHED_SORTS.map((value) => (
                            <option key={value} value={value}>
                              {UNMATCHED_SORT_LABELS[value]}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div className="sm:col-span-2">
                        <label htmlFor="unmatched-search" className="label">
                          Tìm giao dịch
                        </label>
                        <input
                          id="unmatched-search"
                          name="q"
                          type="search"
                          className="field"
                          maxLength={UNMATCHED_QUERY_MAX_LENGTH}
                          defaultValue={filters.q}
                          placeholder="Tìm theo tên người chuyển, nội dung, mã giao dịch, mã GV… hoặc số tiền"
                        />
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div className="flex flex-wrap items-center gap-4">
                        <button type="submit" className={buttonClass({ variant: "secondary", size: "sm" })}>
                          Áp dụng bộ lọc
                        </button>
                        {hasFilters && (
                          <Link href={resetHref} className="inline-flex min-h-11 items-center text-sm link">
                            Xóa bộ lọc
                          </Link>
                        )}
                      </div>
                      <p className="text-sm text-muted tabular-nums">
                        {hasFilters
                          ? `Khớp ${COUNT.format(filteredItems.length)} / ${COUNT.format(items.length)}${isTruncated ? "+" : ""} giao dịch`
                          : `${COUNT.format(items.length)}${isTruncated ? "+" : ""} giao dịch chờ khớp`}
                      </p>
                    </div>
                  </form>
                </details>
              )}

              {activeFilterCount > 0 && (
                <div
                  role="group"
                  className="mb-6 flex flex-wrap items-center gap-x-2 gap-y-4 text-sm print:hidden"
                  aria-label="Bộ lọc đang áp dụng"
                >
                  <span className="text-muted">Đang lọc ({activeFilterCount}):</span>
                  {filters.filter !== "all" && (
                    <TagLink
                      href={unmatchedWorkbenchHref(campaign.id, { ...filters, filter: "all" })}
                      aria-label={`Bỏ lọc ${UNMATCHED_FILTER_LABELS[filters.filter]}`}
                      className="max-w-full"
                    >
                      <span className="min-w-0 truncate">Nhóm: {UNMATCHED_FILTER_LABELS[filters.filter]}</span>
                      <CloseIcon width={16} height={16} className="shrink-0" />
                    </TagLink>
                  )}
                  {filters.q !== "" && (
                    <TagLink
                      href={unmatchedWorkbenchHref(campaign.id, { ...filters, q: "" })}
                      aria-label={`Bỏ tìm kiếm ${maskedQuery}`}
                      className="max-w-full"
                    >
                      <span className="min-w-0 truncate">Từ khóa: {maskedQuery}</span>
                      <CloseIcon width={16} height={16} className="shrink-0" />
                    </TagLink>
                  )}
                  {filters.sort !== "newest" && (
                    <TagLink
                      href={unmatchedWorkbenchHref(campaign.id, { ...filters, sort: "newest" })}
                      aria-label={`Bỏ sắp xếp ${UNMATCHED_SORT_LABELS[filters.sort]}`}
                      className="max-w-full"
                    >
                      <span className="min-w-0 truncate">Sắp xếp: {UNMATCHED_SORT_LABELS[filters.sort]}</span>
                      <CloseIcon width={16} height={16} className="shrink-0" />
                    </TagLink>
                  )}
                  {filters.filter !== "all" && (
                    <a
                      href={filteredExportHref}
                      download={filteredExportFilename}
                      className="inline-flex min-h-11 items-center gap-2 link"
                    >
                      <DownloadIcon width={16} height={16} aria-hidden />
                      <span>Tải CSV nhóm này</span>
                    </a>
                  )}
                </div>
              )}

              {activeFilterCount > 0 && (
                <p
                  data-print-active-filters=""
                  className="mb-4 hidden text-sm break-words text-muted tabular-nums print:block"
                >
                  Đang lọc ({COUNT.format(activeFilterCount)}):{" "}
                  {[
                    filters.filter !== "all" ? `Nhóm: ${UNMATCHED_FILTER_LABELS[filters.filter]}` : null,
                    filters.q !== "" ? `Từ khóa: ${maskedQuery}` : null,
                    filters.sort !== "newest" ? `Sắp xếp: ${UNMATCHED_SORT_LABELS[filters.sort]}` : null,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </p>
              )}

              {filteredItems.length > UNMATCHED_UI_PAGE_LIMIT && (
                <p className="mb-6 text-sm text-muted tabular-nums">
                  Đang hiện {COUNT.format(UNMATCHED_UI_PAGE_LIMIT)} / {COUNT.format(filteredItems.length)}
                  {isTruncated ? "+" : ""} giao dịch
                  {hasFilters ? " khớp bộ lọc" : ""}.{" "}
                  {isTruncated
                    ? `Tải CSV kiểm toán để xem tối đa ${COUNT.format(health.maxRows)} dòng gần nhất.`
                    : "Tải CSV kiểm toán để xem đầy đủ."}
                </p>
              )}

              {items.length === 0 && !hasFilters ? (
                <EmptyState title="Không có giao dịch nào chờ khớp." />
              ) : visibleItems.length === 0 ? (
                <EmptyState
                  title="Không có giao dịch chưa khớp nào khớp bộ lọc hiện tại."
                  action={
                    <ButtonLink href={resetHref} variant="secondary" className="print:hidden">
                      Xóa bộ lọc
                    </ButtonLink>
                  }
                >
                  Hãy bỏ bớt tiêu chí lọc hoặc đổi từ khóa tìm kiếm để xem toàn bộ danh sách chờ khớp.
                </EmptyState>
              ) : (
                <ul className="space-y-4">
                  {visibleItems.map((item) => {
                    const smartItem: SerializedSmartUnmatchedItem = smartByTxId.get(item.tx.id) ?? {
                      transactionId: item.tx.id,
                      txAmountVndStr: Number.isSafeInteger(item.tx.amount) ? String(item.tx.amount) : null,
                      matchBlocked: item.matchBlocked,
                      redactedMemo: redactUnmatchedMemo(item.tx.description),
                      suggestions: [],
                      topSuggestion: null,
                      topConfidence: null,
                      candidateCollision: null,
                      batchEligible: false,
                    }
                    const sanitizedTx = {
                      ...item.tx,
                      description: smartItem.redactedMemo.maskedDescription || null,
                    }

                    return (
                      <UnmatchedWorkbenchCard
                        key={item.tx.id}
                        campaignId={campaign.id}
                        tx={sanitizedTx}
                        candidates={candidates}
                        smartItem={smartItem}
                        action={matchTransaction.bind(null, item.tx.id)}
                        matchBlocked={item.matchBlocked}
                        returnedExplanation={item.tx.returned_explanation}
                      />
                    )
                  })}
                </ul>
              )}
            </section>

            <ManualMatchList matches={matches} />
          </div>
        </div>
      </div>
    </MeDetail>
  )
}

/**
 * Top "Việc cần làm ngay" Next-Step Priority Card (DOS/Give#1073, UX Wave 5A).
 * Single flat `card` using Give semantic tokens (DESIGN.md 1.2 & 4).
 */
function UnmatchedNextStepCard({ nextStep }: { nextStep: UnmatchedNextStep }) {
  const iconToneClass = nextStep.tone === "warning" ? "bg-warning-soft text-warning" : "bg-primary-soft text-primary"
  const primaryIsAnchor = nextStep.primary.href.startsWith("#")
  const secondaryIsAnchor = nextStep.secondary?.href.startsWith("#") ?? false

  return (
    <section
      aria-labelledby="unmatched-next-step-heading"
      data-unmatched-next-step={nextStep.kind}
      className="min-w-0 space-y-4 card p-4 sm:p-6"
    >
      <div className="flex min-w-0 flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 flex-1 items-start gap-3">
          <span
            aria-hidden
            className={`hidden size-10 shrink-0 items-center justify-center rounded sm:flex ${iconToneClass}`}
          >
            {nextStep.kind === "batch_ready" ? (
              <SparkIcon width={20} height={20} />
            ) : nextStep.kind === "all_clear" ? (
              <ShieldIcon width={20} height={20} />
            ) : (
              <AlertCircleIcon width={20} height={20} />
            )}
          </span>
          <div className="min-w-0 space-y-1">
            <p className="text-sm font-medium text-muted">Việc cần làm ngay</p>
            <h2 id="unmatched-next-step-heading" className="text-h3 text-balance text-fg tabular-nums">
              {nextStep.title}
            </h2>
            <p className="max-w-[68ch] text-sm text-fg tabular-nums">{nextStep.detail}</p>
            {nextStep.note && <p className="max-w-[68ch] pt-1 text-sm text-muted tabular-nums">{nextStep.note}</p>}
          </div>
        </div>
        <Badge
          tone={nextStep.tone}
          wrap
          icon={
            nextStep.tone === "brand" ? (
              <CheckIcon width={14} height={14} />
            ) : (
              <AlertCircleIcon width={14} height={14} />
            )
          }
        >
          {nextStep.badgeLabel}
        </Badge>
      </div>

      <div data-unmatched-next-step-actions="" className="flex flex-wrap items-center gap-3 pt-1 print:hidden">
        {primaryIsAnchor ? (
          <a href={nextStep.primary.href} className={buttonClass({ variant: "primary" })}>
            {nextStep.primary.label}
          </a>
        ) : (
          <ButtonLink href={nextStep.primary.href} variant="primary">
            {nextStep.primary.label}
          </ButtonLink>
        )}
        {nextStep.secondary &&
          (secondaryIsAnchor ? (
            <a href={nextStep.secondary.href} className={buttonClass({ variant: "secondary" })}>
              {nextStep.secondary.label}
            </a>
          ) : (
            <ButtonLink href={nextStep.secondary.href} variant="secondary">
              {nextStep.secondary.label}
            </ButtonLink>
          ))}
      </div>
    </section>
  )
}

/**
 * Top Reconciliation Health KPI Strip (DOS/Give#419).
 * Single flat `card` without nested bordered boxes (DESIGN.md 1.2 & 2.2),
 * tabular VND figures, and 1-click priority filter shortcuts.
 */
function UnmatchedHealthStrip({
  campaignId,
  health,
  filters,
}: {
  campaignId: string
  health: UnmatchedHealthSummary
  filters: UnmatchedWorkbenchFilters
}) {
  const suggestedActive = filters.filter === "suggested"
  const afterCloseActive = filters.filter === "after_close"
  const returnedActive = filters.filter === "returned"

  const filterHref = (target: UnmatchedWorkbenchFilters["filter"]) =>
    `${unmatchedWorkbenchHref(campaignId, {
      ...filters,
      filter: filters.filter === target ? "all" : target,
    })}#unmatched-heading`

  return (
    <section
      aria-labelledby="reconciliation-health-heading"
      data-health-strip
      className="min-w-0 space-y-4 card p-4 sm:p-6"
    >
      <h2 id="reconciliation-health-heading" className="text-h3 text-fg">
        Tình trạng đối soát tiền vào
      </h2>

      <dl className="grid gap-6 border-t border-border pt-4 sm:grid-cols-2 lg:grid-cols-4 [&>*]:min-w-0">
        <div data-kpi="unmatched-total">
          <dt className="text-sm text-muted">Đang chờ khớp</dt>
          <dd
            className={clsx(
              "mt-1 text-h2 font-bold tabular-nums",
              health.unmatchedCount > 0 ? "text-warning" : "text-fg"
            )}
          >
            {COUNT.format(health.unmatchedCount)}
            {health.isTruncated ? "+" : ""} khoản
          </dd>
          <dd className="mt-1 text-sm text-muted tabular-nums">
            {formatVnd(health.unmatchedAmountVnd)}
            {health.isTruncated && health.totalsSource === "computed" ? "+" : ""}
            {health.blockedCount > 0 ? ` · ${COUNT.format(health.blockedCount)} khoản bị chặn khớp` : ""}
          </dd>
        </div>

        <div data-kpi="suggested-ready">
          <dt className="text-sm text-muted">Có gợi ý khớp cao</dt>
          <dd
            className={clsx(
              "mt-1 text-h2 font-bold tabular-nums",
              health.suggestedReadyCount > 0 ? "text-primary" : "text-fg"
            )}
          >
            {COUNT.format(health.suggestedReadyCount)}
            {health.isTruncated ? "+" : ""} khoản
          </dd>
          <dd className="mt-1 text-sm text-muted tabular-nums">
            {health.suggestedReadyCount > 0 || suggestedActive ? (
              <>
                <Link href={filterHref("suggested")} className="inline-flex min-h-11 items-center link print:hidden">
                  {suggestedActive
                    ? "Đang lọc gợi ý cao (bỏ lọc)"
                    : `Lọc ${formatVnd(health.suggestedReadyAmountVnd)} →`}
                </Link>
                <span className="hidden print:inline">{formatVnd(health.suggestedReadyAmountVnd)}</span>
              </>
            ) : (
              "Chưa có giao dịch trùng tín hiệu cao"
            )}
          </dd>
        </div>

        <div data-kpi="after-close">
          <dt className="text-sm text-muted">Tiền vào sau khi đóng</dt>
          <dd
            className={clsx(
              "mt-1 text-h2 font-bold tabular-nums",
              health.afterCloseCount > 0 ? "text-warning" : "text-fg"
            )}
          >
            {COUNT.format(health.afterCloseCount)}
            {health.isTruncated ? "+" : ""} khoản
          </dd>
          <dd className="mt-1 text-sm text-muted tabular-nums">
            {health.afterCloseCount > 0 || afterCloseActive ? (
              <>
                <Link href={filterHref("after_close")} className="inline-flex min-h-11 items-center link print:hidden">
                  {afterCloseActive
                    ? "Đang lọc tiền vào muộn (bỏ lọc)"
                    : `Lọc ${formatVnd(health.afterCloseAmountVnd)} →`}
                </Link>
                <span className="hidden print:inline">{formatVnd(health.afterCloseAmountVnd)}</span>
              </>
            ) : (
              "Không có khoản chuyển sau khi đóng"
            )}
          </dd>
        </div>

        <div data-kpi="returned-explanations">
          <dt className="text-sm text-muted">Giải trình bị đưa về</dt>
          <dd
            className={clsx(
              "mt-1 text-h2 font-bold tabular-nums",
              health.returnedCount > 0 ? "text-warning" : "text-fg"
            )}
          >
            {COUNT.format(health.returnedCount)}
            {health.isTruncated ? "+" : ""} khoản
          </dd>
          <dd className="mt-1 text-sm text-muted tabular-nums">
            {health.returnedCount > 0 || returnedActive ? (
              <>
                <Link href={filterHref("returned")} className="inline-flex min-h-11 items-center link print:hidden">
                  {returnedActive
                    ? "Đang lọc khoản bị đưa về (bỏ lọc)"
                    : `Lọc ${formatVnd(health.returnedAmountVnd)} →`}
                </Link>
                <span className="hidden print:inline">{formatVnd(health.returnedAmountVnd)}</span>
              </>
            ) : (
              "Không có giải trình nào cần khớp lại"
            )}
          </dd>
        </div>
      </dl>

      {health.isTruncated && (
        <Callout tone="warning" title={`Đang tổng hợp trong giới hạn ${COUNT.format(health.maxRows)} giao dịch`}>
          <p className="tabular-nums">
            Chiến dịch có hơn {COUNT.format(health.maxRows)} giao dịch chưa khớp; các chỉ số và danh sách hiển thị đang
            tính trên {COUNT.format(health.maxRows)} giao dịch mới nhất.
          </p>
        </Callout>
      )}
    </section>
  )
}
