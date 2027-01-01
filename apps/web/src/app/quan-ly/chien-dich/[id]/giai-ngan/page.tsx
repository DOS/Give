import clsx from "clsx"
import type { Metadata } from "next"
import Link from "next/link"
import { notFound, redirect } from "next/navigation"
import type { ReactNode } from "react"

import { ContactEmailLink, ContactText } from "@/components/ContactText"
import { CopyButton } from "@/components/CopyButton"
import { ActionForm, SubmitButton } from "@/components/forms"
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
  PrinterIcon,
  ShieldIcon,
} from "@/components/ui/icons"
import { InfoTip } from "@/components/ui/InfoTip"
import { PageHeader } from "@/components/ui/PageHeader"
import { RefCode } from "@/components/ui/RefCode"
import { TagLink } from "@/components/ui/Tag"
import { requireSession } from "@/lib/auth/session"
import { campaignReportHref } from "@/lib/campaign-dossier"
import { getCampaignById, isPublicStatus, listMilestones, type Milestone } from "@/lib/campaigns"
import {
  computeDisbursementNextStep,
  sortPendingByUrgency,
  type DisbursementNextStep,
} from "@/lib/disbursement-next-step"
import {
  computeDisbursementHealth,
  countActiveDisbursementFilters,
  DISBURSEMENT_KIND_FILTERS,
  DISBURSEMENT_KIND_LABELS,
  DISBURSEMENT_MISSING_FILTERS,
  DISBURSEMENT_MISSING_LABELS,
  disbursementExportFilename,
  disbursementExportHref,
  disbursementWorkbenchHref,
  filterExplainedDisbursements,
  hasActiveDisbursementFilters,
  listExplainedOutgoingPaginated,
  listReferenceCodesChunked,
  listUnexplainedOutgoingPaginated,
  parseDisbursementWorkbenchFilters,
  type DisbursementHealthSummary,
  type DisbursementWorkbenchFilters,
} from "@/lib/disbursement-workbench"
import { listHiddenEvidence, type EvidenceState } from "@/lib/evidence-moderation"
import { formatDate, formatDateTime, formatVnd } from "@/lib/format"
import { isUuid } from "@/lib/ids"
import { OWN_CONTRIBUTION_SCOPE } from "@/lib/own-contribution"
import {
  categoryLabel,
  DISBURSEMENT_CATEGORIES,
  EVIDENCE_KINDS,
  EXPLAIN_WITHIN_DAYS,
  evidenceUrl,
  EXPLAINED_PAGE_LIMIT,
  explanationOverdue,
  getMoneyTotals,
  listRefundable,
  MAX_EVIDENCE_FILES,
  MAX_EVIDENCE_PER_TRANSACTION,
  refundOptionLabel,
  returnedOutgoingText,
  returnedUnexplainedText,
  statementHref,
  type Disbursement,
  type DisbursementCategory,
  type OutgoingTransaction,
  type RefundableContribution,
} from "@/lib/statement"
import { dbAs } from "@/lib/supabase"
import { isSessionRejected } from "@/server/contributions"

import { MeDetail } from "../../../_components/MePage"
import { fileInputClass } from "../../../_components/Panel"

import { addEvidence, explainDisbursement, linkDisbursementMilestone } from "./actions"
import { DisbursementExplainAssist } from "./DisbursementExplainAssist"
import { LazyEvidenceAiMasker, type DisbursementMilestoneOption } from "./LazyEvidenceAiMasker"
import { PrintDisbursementsButton } from "./PrintDisbursementsButton"

export const metadata: Metadata = { title: "Giải trình khoản chi", robots: { index: false } }

const COUNT = new Intl.NumberFormat("vi-VN")
const CATEGORY_ENTRIES = Object.entries(DISBURSEMENT_CATEGORIES) as [DisbursementCategory, string][]

/**
 * Route-scoped A4 portrait print stylesheet for `/quan-ly/chien-dich/[id]/giai-ngan`
 * (DOS/Give#1299). Kept static and local inside `[data-organizer-disbursements-root]`
 * so `globals.css` stays untouched, unmounts cleanly on navigation, enforces A4
 * portrait margins and dark-on-white ink, hides the `PageHeader` back link and
 * interactive forms in print, lets multi-row disbursement lists paginate across
 * pages, and protects headings, summary strips, and individual items from mid-page splits.
 */
const ORGANIZER_DISBURSEMENTS_A4_PRINT_CSS = [
  "@page { size: A4 portrait; margin: 14mm 12mm 16mm 12mm; }",
  "@media print {",
  "  [data-organizer-disbursements-root] {",
  "    background: #ffffff !important;",
  "    color: #111318 !important;",
  "    -webkit-print-color-adjust: exact;",
  "    print-color-adjust: exact;",
  "  }",
  "  .container-page:has([data-organizer-disbursements-root]) {",
  "    display: block !important;",
  "    max-width: none !important;",
  "    padding-inline: 0 !important;",
  "    padding-block: 0 !important;",
  "  }",
  '  [data-organizer-disbursements-root] > header > p:has(> a[href^="/quan-ly/"]) {',
  "    display: none !important;",
  "  }",
  "  [data-organizer-disbursements-root] [data-disbursements-columns] {",
  "    display: block !important;",
  "  }",
  "  [data-organizer-disbursements-root] form,",
  "  [data-organizer-disbursements-root] [data-done-filters-disclosure] {",
  "    display: none !important;",
  "  }",
  "  [data-organizer-disbursements-root] ol,",
  "  [data-organizer-disbursements-root] ul {",
  "    break-inside: auto !important;",
  "    page-break-inside: auto !important;",
  "  }",
  "  [data-organizer-disbursements-root] h1,",
  "  [data-organizer-disbursements-root] h2,",
  "  [data-organizer-disbursements-root] h3 {",
  "    break-after: avoid;",
  "    page-break-after: avoid;",
  "  }",
  "  [data-organizer-disbursements-root] [data-disbursement-next-step],",
  "  [data-organizer-disbursements-root] [data-health-strip],",
  "  [data-organizer-disbursements-root] [data-pending-item],",
  "  [data-organizer-disbursements-root] [data-returned-item],",
  "  [data-organizer-disbursements-root] [data-explained-item] {",
  "    break-inside: avoid;",
  "    page-break-inside: avoid;",
  "  }",
  "}",
].join("\n")

/**
 * The organizer's Disbursement Workbench (DOS/Give#407): Decree 93/2021 health
 * strip, unexplained outgoing queue, bank-returned separation (#194/#195),
 * URL-driven Smart Gap Filters, and owner-only audit CSV export.
 *
 * Security invariant (#264): strictly owner-only (`campaign.organizer_id ===
 * session.user.id`), reading exclusively through `dbAs(session.accessToken)`.
 * Co-organizer editors receive `404`.
 */
export default async function DisbursementsPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>
  searchParams?: Promise<Record<string, string | string[] | undefined>>
}) {
  const { id } = await params
  const filters = parseDisbursementWorkbenchFilters(searchParams ? await searchParams : {})
  const returnPath = isUuid(id) ? disbursementWorkbenchHref(id, filters) : "/quan-ly/chien-dich"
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

  // A transfer the bank returned is not spending to explain (DOS/Give#194):
  // it is listed apart and never counts as "chưa giải trình".
  let unexplained
  let explained
  let refundable
  let milestones: Milestone[]
  let hiddenEvidence: Map<string, EvidenceState>
  let totals
  try {
    ;[unexplained, explained, refundable, milestones, hiddenEvidence, totals] = await Promise.all([
      listUnexplainedOutgoingPaginated(db, campaign.id),
      listExplainedOutgoingPaginated(db, campaign.id),
      listRefundable(db, campaign.id, session.user),
      listMilestones(db, campaign.id).catch((err) => {
        if (isSessionRejected(err)) throw err
        return [] as Milestone[]
      }),
      listHiddenEvidence(db),
      isPublicStatus(campaign.status)
        ? getMoneyTotals(db, campaign.id)
            .then((row) => (row && typeof row.campaign_id === "string" ? row : null))
            .catch((err) => {
              if (isSessionRejected(err)) throw err
              return null
            })
        : Promise.resolve(null),
    ])
  } catch (error) {
    if (isSessionRejected(error)) redirect(`/auth/login?return_path=${encodeURIComponent(returnPath)}`)
    throw error
  }

  const { pending, returned, isTruncated: pendingTruncated } = unexplained
  const { rows: done, isTruncated: explainedTruncated } = explained
  const hiddenEvidenceIds = new Set(hiddenEvidence.keys())
  const now = new Date()

  const health = computeDisbursementHealth({
    totals,
    pending,
    returnedUnexplained: returned,
    explained: done,
    hiddenEvidenceIds,
    now,
    pendingTruncated,
    explainedTruncated,
  })
  const orderedPending = sortPendingByUrgency(pending, now)
  const campaignIsPublic = isPublicStatus(campaign.status)
  const nextStep = computeDisbursementNextStep({
    campaignId: campaign.id,
    campaignSlug: campaign.slug,
    isPublic: campaignIsPublic,
    health,
    pending: orderedPending,
    explained: done,
    hiddenEvidenceIds,
    filters,
    now,
  })

  const filteredDone = filterExplainedDisbursements(done, filters, hiddenEvidenceIds)
  const visibleDone = filteredDone.slice(0, EXPLAINED_PAGE_LIMIT)
  const hasFilters = hasActiveDisbursementFilters(filters)
  const activeFilterCount = countActiveDisbursementFilters(filters)
  const milestoneById = new Map(milestones.map((m) => [m.id.toLowerCase(), m]))
  const selectedMilestoneTitle = filters.milestone
    ? (milestoneById.get(filters.milestone)?.title ?? "Mốc đã chọn")
    : null

  let refundCodes: Map<string, string>
  try {
    refundCodes = await listReferenceCodesChunked(
      db,
      campaign.id,
      visibleDone.flatMap((tx) =>
        tx.disbursement.refund_contribution_id ? [tx.disbursement.refund_contribution_id] : []
      )
    )
  } catch (error) {
    if (isSessionRejected(error)) redirect(`/auth/login?return_path=${encodeURIComponent(returnPath)}`)
    throw error
  }

  const fullExportHref = disbursementExportHref(campaign.id)
  const fullExportFilename = disbursementExportFilename(campaign)
  const filteredExportHref = disbursementExportHref(campaign.id, filters)
  const filteredExportFilename = disbursementExportFilename(campaign, filters)
  const resetHref = disbursementWorkbenchHref(campaign.id)
  const formKey = [filters.kind ?? "", filters.category ?? "", filters.milestone ?? "", filters.missing ?? ""].join(
    "\0"
  )

  return (
    <MeDetail>
      <div data-organizer-disbursements-root="" className="min-w-0 space-y-12 print:space-y-6">
        <style data-organizer-disbursements-print-css="">{ORGANIZER_DISBURSEMENTS_A4_PRINT_CSS}</style>
        <PageHeader
          back={{ href: `/quan-ly/chien-dich/${campaign.id}`, label: campaign.title }}
          title="Giải trình khoản chi"
          actions={
            <>
              <PrintDisbursementsButton />
              {campaignIsPublic && (
                <Link
                  href={campaignReportHref(campaign.slug)}
                  className={buttonClass({ variant: "secondary", size: "sm", className: "print:hidden" })}
                >
                  <PrinterIcon aria-hidden />
                  <span>Xem / In báo cáo Nghị định 93 (PDF)</span>
                </Link>
              )}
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
              Giải trình từng khoản tiền ra trong {EXPLAIN_WITHIN_DAYS} ngày để giữ sao kê công khai minh bạch.
            </span>
            <InfoTip label="Quy định giải trình khoản chi trong 7 ngày và hiển thị công khai" variant="info">
              Mỗi khoản tiền ra khỏi tài khoản nhận (trừ khoản bị ngân hàng trả lại) cần được giải trình trong{" "}
              {EXPLAIN_WITHIN_DAYS} ngày theo Nghị định 93/2021. Mục đích, loại khoản chi, người nhận và ảnh chứng từ sẽ
              hiện công khai trên sao kê; số khoản chưa giải trình cũng được công khai. Giải trình đã gửi thì không sửa
              được, nhưng có thể thêm chứng từ sau.
            </InfoTip>
          </div>
          {campaignIsPublic && (
            <Link
              href={statementHref(campaign.slug, "all")}
              className="inline-flex min-h-11 items-center link print:hidden"
            >
              Xem sao kê công khai →
            </Link>
          )}
        </PageHeader>

        <DisbursementNextStepCard nextStep={nextStep} />

        <DisbursementHealthStrip
          campaignId={campaign.id}
          health={health}
          filters={filters}
          hasMilestones={milestones.length > 0}
        />

        {/* One 8-column reading column (DESIGN.md 2.2): the explain forms stay within 640px. */}
        <div data-disbursements-columns="" className="lg:grid lg:grid-cols-12 lg:gap-x-6 print:block">
          <div className="min-w-0 space-y-12 lg:col-span-8 print:space-y-6">
            <section aria-labelledby="pending-heading">
              <h2 id="pending-heading" className="mb-6 flex min-w-0 scroll-mt-24 flex-wrap items-center gap-3 text-h2">
                Chưa giải trình
                <Badge tone={orderedPending.length > 0 ? "warning" : "neutral"}>
                  {COUNT.format(orderedPending.length)}
                  {pendingTruncated ? "+" : ""}
                </Badge>
              </h2>
              {orderedPending.length === 0 ? (
                <EmptyState title="Không có khoản chi nào đang chờ giải trình." />
              ) : (
                <ol className="space-y-6">
                  {orderedPending.map((tx, index) => {
                    const overdue = explanationOverdue(tx.booked_at, now)
                    const isCollapsed = orderedPending.length > 1 && index > 0
                    const bookedLabel = tx.booked_date_only ? formatDate(tx.booked_at) : formatDateTime(tx.booked_at)

                    if (isCollapsed) {
                      return (
                        <li key={tx.id} className="min-w-0 card p-4 sm:p-6" data-pending-item={tx.id}>
                          <details className="group/pending-item" data-pending-collapsed="true">
                            <summary className="flex min-h-11 min-w-0 cursor-pointer list-none items-center justify-between gap-3 rounded transition-colors duration-150 hover:text-primary motion-reduce:transition-none [&::-webkit-details-marker]:hidden">
                              <span className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-1 text-sm">
                                <span className="text-muted tabular-nums">{bookedLabel}</span>
                                <span aria-hidden className="text-muted">
                                  ·
                                </span>
                                <span className="font-semibold text-fg tabular-nums">−{formatVnd(tx.amount)}</span>
                                <span aria-hidden className="text-muted">
                                  ·
                                </span>
                                <span className="min-w-0 font-medium break-words text-fg">
                                  {tx.counterparty_name ?? "Không rõ người nhận"}
                                </span>
                                {overdue && (
                                  <Badge tone="danger" wrap>
                                    Quá hạn &gt; {EXPLAIN_WITHIN_DAYS} ngày
                                  </Badge>
                                )}
                              </span>
                              <span className="inline-flex shrink-0 items-center gap-1.5 text-sm font-medium text-muted print:hidden">
                                <span className="hidden group-open/pending-item:hidden sm:inline">Mở giải trình</span>
                                <span className="hidden sm:group-open/pending-item:inline">Thu gọn</span>
                                <ChevronDownIcon
                                  width={16}
                                  height={16}
                                  className="shrink-0 text-muted transition-transform duration-150 group-open/pending-item:rotate-180 motion-reduce:transition-none"
                                />
                              </span>
                            </summary>
                            <div className="mt-4 border-t border-border pt-4">
                              <TransactionHeader tx={tx} />
                              {overdue && (
                                <Callout tone="warning" className="mt-4">
                                  Đã quá {EXPLAIN_WITHIN_DAYS} ngày, hãy giải trình ngay.
                                </Callout>
                              )}
                              <ExplainForm
                                campaignId={campaign.id}
                                tx={tx}
                                refundable={refundable}
                                milestones={milestones}
                              />
                            </div>
                          </details>
                        </li>
                      )
                    }

                    return (
                      <li
                        key={tx.id}
                        className="min-w-0 card p-4 sm:p-6"
                        data-pending-item={tx.id}
                        data-pending-urgent={orderedPending.length > 1 ? "true" : undefined}
                      >
                        {orderedPending.length > 1 && (
                          <div className="mb-3 flex min-w-0 flex-wrap items-center gap-2">
                            <Badge tone={overdue ? "danger" : "warning"} wrap>
                              {overdue ? `Ưu tiên · Quá hạn > ${EXPLAIN_WITHIN_DAYS} ngày` : "Ưu tiên xử lý trước"}
                            </Badge>
                          </div>
                        )}
                        <TransactionHeader tx={tx} />
                        {overdue && (
                          <Callout tone="warning" className="mt-4">
                            Đã quá {EXPLAIN_WITHIN_DAYS} ngày, hãy giải trình ngay.
                          </Callout>
                        )}
                        <ExplainForm campaignId={campaign.id} tx={tx} refundable={refundable} milestones={milestones} />
                      </li>
                    )
                  })}
                </ol>
              )}
            </section>

            {returned.length > 0 && (
              <section aria-labelledby="returned-heading">
                <h2 id="returned-heading" className="mb-6 flex min-w-0 flex-wrap items-center gap-3 text-h2">
                  Bị ngân hàng trả lại
                  <Badge>
                    {COUNT.format(returned.length)}
                    {pendingTruncated ? "+" : ""}
                  </Badge>
                </h2>
                <ol className="space-y-6">
                  {returned.map((tx) => (
                    <li key={tx.id} data-returned-item={tx.id} className="min-w-0 card p-4 sm:p-6">
                      <TransactionHeader tx={tx} />
                      <ReturnedNotice title="Give sẽ xử lý khoản này">
                        <ContactText text={returnedUnexplainedText(tx, tx.returned, tx.linked_at)} />
                      </ReturnedNotice>
                    </li>
                  ))}
                </ol>
              </section>
            )}

            <section aria-labelledby="done-heading">
              <h2 id="done-heading" className="mb-6 flex min-w-0 scroll-mt-24 flex-wrap items-center gap-3 text-h2">
                Đã giải trình
                {hasFilters ? (
                  <Badge tone="brand">
                    {COUNT.format(filteredDone.length)} / {COUNT.format(done.length)}
                    {explainedTruncated ? "+" : ""}
                  </Badge>
                ) : (
                  <Badge>
                    {COUNT.format(done.length)}
                    {explainedTruncated ? "+" : ""}
                  </Badge>
                )}
              </h2>

              {(done.length > 0 || hasFilters) && (
                <details
                  key={hasFilters ? `done-filters-open-${formKey}` : "done-filters-closed"}
                  open={hasFilters}
                  className="group/done-filters mb-6 min-w-0 card p-4 sm:p-6 print:hidden"
                  data-done-filters-disclosure
                >
                  <summary className="flex min-h-11 min-w-0 cursor-pointer list-none items-center justify-between gap-3 rounded text-sm font-semibold text-fg transition-colors duration-150 hover:text-primary motion-reduce:transition-none [&::-webkit-details-marker]:hidden">
                    <span className="flex min-w-0 flex-wrap items-center gap-2">
                      <span>Lọc khoản đã giải trình</span>
                      {activeFilterCount > 0 ? (
                        <Badge tone="brand" wrap>
                          Đang lọc ({COUNT.format(activeFilterCount)})
                        </Badge>
                      ) : (
                        <span className="font-normal text-muted tabular-nums">
                          {COUNT.format(done.length)}
                          {explainedTruncated ? "+" : ""} khoản
                        </span>
                      )}
                    </span>
                    <ChevronDownIcon
                      width={16}
                      height={16}
                      className="shrink-0 text-muted transition-transform duration-150 group-open/done-filters:rotate-180 motion-reduce:transition-none"
                    />
                  </summary>
                  <form
                    key={formKey}
                    action={resetHref}
                    method="get"
                    aria-label="Lọc khoản đã giải trình"
                    className="mt-4 space-y-4 border-t border-border pt-4"
                  >
                    <div className="grid gap-4 sm:grid-cols-2 [&>*]:min-w-0">
                      <div>
                        <label htmlFor="workbench-kind" className="label">
                          Loại giao dịch
                        </label>
                        <select id="workbench-kind" name="kind" className="field" defaultValue={filters.kind ?? ""}>
                          <option value="">Tất cả loại</option>
                          {DISBURSEMENT_KIND_FILTERS.map((value) => (
                            <option key={value} value={value}>
                              {DISBURSEMENT_KIND_LABELS[value]}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label htmlFor="workbench-category" className="label">
                          Danh mục chi
                        </label>
                        <select
                          id="workbench-category"
                          name="category"
                          className="field"
                          defaultValue={filters.category ?? ""}
                        >
                          <option value="">Tất cả danh mục</option>
                          {CATEGORY_ENTRIES.map(([value, label]) => (
                            <option key={value} value={value}>
                              {label}
                            </option>
                          ))}
                        </select>
                      </div>
                      {(milestones.length > 0 || filters.milestone !== null) && (
                        <div>
                          <label htmlFor="workbench-milestone" className="label">
                            Mốc mục tiêu
                          </label>
                          <select
                            id="workbench-milestone"
                            name="milestone"
                            className="field"
                            defaultValue={filters.milestone ?? ""}
                          >
                            <option value="">Tất cả mốc mục tiêu</option>
                            {milestones.map((item) => (
                              <option key={item.id} value={item.id.toLowerCase()}>
                                {item.title}
                              </option>
                            ))}
                            {filters.milestone && !milestoneById.has(filters.milestone) && (
                              <option value={filters.milestone}>Mốc đã chọn</option>
                            )}
                          </select>
                        </div>
                      )}
                      <div>
                        <label htmlFor="workbench-missing" className="label">
                          Khoảng trống hồ sơ
                        </label>
                        <select
                          id="workbench-missing"
                          name="missing"
                          className="field"
                          defaultValue={filters.missing ?? ""}
                        >
                          <option value="">Tất cả trạng thái hồ sơ</option>
                          {DISBURSEMENT_MISSING_FILTERS.map((value) => (
                            <option key={value} value={value}>
                              {DISBURSEMENT_MISSING_LABELS[value]}
                            </option>
                          ))}
                        </select>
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
                          ? `Khớp ${COUNT.format(filteredDone.length)} / ${COUNT.format(done.length)}${explainedTruncated ? "+" : ""} khoản đã giải trình`
                          : `${COUNT.format(done.length)}${explainedTruncated ? "+" : ""} khoản đã giải trình`}
                      </p>
                    </div>
                  </form>
                </details>
              )}

              {activeFilterCount > 0 && (
                <div
                  role="group"
                  className="mb-6 flex flex-wrap items-center gap-2 text-sm print:hidden"
                  aria-label="Bộ lọc đang áp dụng"
                >
                  <span className="text-muted">Đang lọc ({activeFilterCount}):</span>
                  {filters.kind && (
                    <TagLink
                      href={disbursementWorkbenchHref(campaign.id, { ...filters, kind: null })}
                      aria-label={`Bỏ lọc loại ${DISBURSEMENT_KIND_LABELS[filters.kind]}`}
                      className="max-w-full"
                    >
                      <span className="min-w-0 truncate">Loại: {DISBURSEMENT_KIND_LABELS[filters.kind]}</span>
                      <CloseIcon width={16} height={16} className="shrink-0" />
                    </TagLink>
                  )}
                  {filters.category && (
                    <TagLink
                      href={disbursementWorkbenchHref(campaign.id, { ...filters, category: null })}
                      aria-label={`Bỏ lọc danh mục ${DISBURSEMENT_CATEGORIES[filters.category]}`}
                      className="max-w-full"
                    >
                      <span className="min-w-0 truncate">Danh mục: {DISBURSEMENT_CATEGORIES[filters.category]}</span>
                      <CloseIcon width={16} height={16} className="shrink-0" />
                    </TagLink>
                  )}
                  {filters.milestone && selectedMilestoneTitle && (
                    <TagLink
                      href={disbursementWorkbenchHref(campaign.id, { ...filters, milestone: null })}
                      aria-label={`Bỏ lọc mốc ${selectedMilestoneTitle}`}
                      className="max-w-full"
                    >
                      <span className="min-w-0 truncate">Mốc: {selectedMilestoneTitle}</span>
                      <CloseIcon width={16} height={16} className="shrink-0" />
                    </TagLink>
                  )}
                  {filters.missing && (
                    <TagLink
                      href={disbursementWorkbenchHref(campaign.id, { ...filters, missing: null })}
                      aria-label={`Bỏ lọc ${DISBURSEMENT_MISSING_LABELS[filters.missing]}`}
                      className="max-w-full"
                    >
                      <span className="min-w-0 truncate">{DISBURSEMENT_MISSING_LABELS[filters.missing]}</span>
                      <CloseIcon width={16} height={16} className="shrink-0" />
                    </TagLink>
                  )}
                  <a
                    href={filteredExportHref}
                    download={filteredExportFilename}
                    className="inline-flex min-h-11 items-center gap-2 link"
                  >
                    <DownloadIcon width={16} height={16} aria-hidden />
                    <span>Tải CSV đã lọc</span>
                  </a>
                </div>
              )}

              {(() => {
                const printFilterLabels = [
                  filters.kind ? `Loại: ${DISBURSEMENT_KIND_LABELS[filters.kind]}` : null,
                  filters.category ? `Danh mục: ${DISBURSEMENT_CATEGORIES[filters.category]}` : null,
                  filters.milestone && selectedMilestoneTitle ? `Mốc: ${selectedMilestoneTitle}` : null,
                  filters.missing ? DISBURSEMENT_MISSING_LABELS[filters.missing] : null,
                ].filter((label): label is string => label !== null)
                if (activeFilterCount === 0 || printFilterLabels.length === 0) return null
                return (
                  <p data-print-active-filters="" className="mb-4 hidden text-sm text-muted print:block">
                    Đang lọc ({printFilterLabels.length}): {printFilterLabels.join(" · ")}
                  </p>
                )
              })()}

              {filteredDone.length > EXPLAINED_PAGE_LIMIT && (
                <p className="mb-6 text-sm text-muted tabular-nums">
                  Đang hiện {COUNT.format(EXPLAINED_PAGE_LIMIT)} / {COUNT.format(filteredDone.length)}
                  {explainedTruncated ? "+" : ""} khoản gần nhất
                  {hasFilters ? " khớp bộ lọc" : ""}.{" "}
                  {explainedTruncated
                    ? `Tải CSV kiểm toán để xem tối đa ${COUNT.format(health.maxRows)} dòng gần nhất.`
                    : "Tải CSV kiểm toán để xem đầy đủ."}
                </p>
              )}

              {done.length === 0 && !hasFilters ? (
                <EmptyState title="Chưa có khoản chi nào được giải trình." />
              ) : visibleDone.length === 0 ? (
                <EmptyState
                  title="Không có khoản đã giải trình nào khớp bộ lọc hiện tại."
                  action={
                    <ButtonLink href={resetHref} variant="secondary" className="print:hidden">
                      Xóa bộ lọc
                    </ButtonLink>
                  }
                >
                  Hãy bỏ bớt tiêu chí lọc hoặc tải CSV kiểm toán để rà soát toàn bộ giao dịch.
                </EmptyState>
              ) : (
                <ol className="space-y-6">
                  {visibleDone.map((tx) => (
                    <li key={tx.id} data-explained-item={tx.id} className="min-w-0 card p-4 sm:p-6">
                      <TransactionHeader tx={tx} />
                      {tx.returned && (
                        // A transfer a bank sent back (DOS/Give#72), with the fee it kept (DOS/Give#195).
                        <ReturnedNotice
                          tone={tx.disbursement.is_refund ? "danger" : "info"}
                          title={
                            tx.disbursement.is_refund ? "Khoản hoàn tiền bị ngân hàng trả lại" : "Bị ngân hàng trả lại"
                          }
                        >
                          {returnedOutgoingText(tx, tx.disbursement, tx.returned)}
                        </ReturnedNotice>
                      )}
                      <Explanation
                        disbursement={tx.disbursement}
                        refundCode={refundCodes.get(tx.disbursement.refund_contribution_id ?? "")}
                        milestone={
                          tx.disbursement.milestone_id
                            ? milestoneById.get(tx.disbursement.milestone_id.toLowerCase())
                            : undefined
                        }
                        hidden={hiddenEvidence}
                      />
                      {!tx.disbursement.is_refund && milestones.length > 0 && (
                        <ActionForm
                          action={linkDisbursementMilestone.bind(null, campaign.id, tx.id)}
                          className="mt-6 max-w-160 border-t border-border pt-6 print:hidden"
                        >
                          <label htmlFor={`milestone-${tx.id}`} className="label">
                            Mốc mục tiêu gắn với khoản chi
                          </label>
                          <div className="flex flex-col gap-3 sm:flex-row">
                            <select
                              id={`milestone-${tx.id}`}
                              name="milestone_id"
                              className="field sm:flex-1"
                              defaultValue={tx.disbursement.milestone_id ?? ""}
                            >
                              <option value="">Không gắn mốc</option>
                              {milestones.map((m) => (
                                <option key={m.id} value={m.id}>
                                  {m.title} ({formatVnd(m.target_amount)})
                                </option>
                              ))}
                            </select>
                            <SubmitButton className={buttonClass({ variant: "secondary", className: "shrink-0" })}>
                              Lưu mốc
                            </SubmitButton>
                          </div>
                        </ActionForm>
                      )}
                      {/* Hidden images do not count, so a redacted copy can always be uploaded. */}
                      {tx.disbursement.evidence.filter((e) => !hiddenEvidence.has(e.id)).length <
                        MAX_EVIDENCE_PER_TRANSACTION && (
                        <ActionForm
                          action={addEvidence.bind(null, campaign.id, tx.id)}
                          className="mt-6 border-t border-border pt-6 print:hidden"
                          resetOnSuccess
                        >
                          <EvidenceFields
                            idPrefix={`add-${tx.id}`}
                            label="Thêm chứng từ"
                            refund={tx.disbursement.is_refund}
                            campaignId={campaign.id}
                            transactionId={tx.id}
                            txAsset={tx.asset}
                            mode="evidence_only"
                          />
                          <SubmitButton className={buttonClass({ variant: "secondary", className: "mt-4" })}>
                            Tải chứng từ lên
                          </SubmitButton>
                        </ActionForm>
                      )}
                    </li>
                  ))}
                </ol>
              )}
            </section>
          </div>
        </div>
      </div>
    </MeDetail>
  )
}

/**
 * Top "Việc cần làm ngay" Next-Step Priority Card (DOS/Give#1064, UX Wave 4B).
 * Single flat `card` using Give semantic tokens (DESIGN.md 1.2 & 4).
 */
function DisbursementNextStepCard({ nextStep }: { nextStep: DisbursementNextStep }) {
  const iconToneClass =
    nextStep.tone === "danger"
      ? "bg-danger-soft text-danger"
      : nextStep.tone === "warning"
        ? "bg-warning-soft text-warning"
        : "bg-primary-soft text-primary"

  const isInPageAnchor = nextStep.primary.href.startsWith("#")

  return (
    <section
      aria-labelledby="disbursement-next-step-heading"
      data-disbursement-next-step={nextStep.kind}
      className="min-w-0 space-y-4 card p-4 sm:p-6"
    >
      <div className="flex min-w-0 flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 flex-1 items-start gap-3">
          <span
            aria-hidden
            className={`hidden size-10 shrink-0 items-center justify-center rounded sm:flex ${iconToneClass}`}
          >
            {nextStep.tone === "brand" ? (
              <ShieldIcon width={20} height={20} />
            ) : (
              <AlertCircleIcon width={20} height={20} />
            )}
          </span>
          <div className="min-w-0 space-y-1">
            <p className="text-sm font-medium text-muted">Việc cần làm ngay</p>
            <h2 id="disbursement-next-step-heading" className="text-h3 text-balance text-fg tabular-nums">
              {nextStep.title}
            </h2>
            <p className="max-w-[68ch] text-sm text-fg tabular-nums">{nextStep.detail}</p>
            {nextStep.note && <p className="pt-1 text-sm text-muted tabular-nums">{nextStep.note}</p>}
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

      <div className="flex flex-wrap items-center gap-3 pt-1 print:hidden">
        {isInPageAnchor ? (
          <a href={nextStep.primary.href} className={buttonClass({ variant: "primary" })}>
            {nextStep.primary.label}
          </a>
        ) : (
          <ButtonLink href={nextStep.primary.href} variant="primary">
            {nextStep.primary.label}
          </ButtonLink>
        )}
        {nextStep.secondary && (
          <ButtonLink href={nextStep.secondary.href} variant="secondary">
            {nextStep.secondary.label}
          </ButtonLink>
        )}
      </div>
    </section>
  )
}

/**
 * Top Disbursement Health KPI Strip (DOS/Give#407).
 * Single flat `card` without nested bordered boxes (DESIGN.md 1.2 & 2.2),
 * tabular VND figures, and 1-click gap filters.
 */
function DisbursementHealthStrip({
  campaignId,
  health,
  filters,
  hasMilestones,
}: {
  campaignId: string
  health: DisbursementHealthSummary
  filters: DisbursementWorkbenchFilters
  hasMilestones: boolean
}) {
  const missingEvidenceActive = filters.missing === "evidence"
  const missingMilestoneActive = filters.missing === "milestone"
  const missingEvidenceHref = `${disbursementWorkbenchHref(campaignId, {
    ...filters,
    missing: missingEvidenceActive ? null : "evidence",
  })}#done-heading`
  // Turning `missing=milestone` ON clears conflicting filters (a specific milestone,
  // `kind=refund`, or `category=refund`) so the 1-click shortcut never lands on a
  // guaranteed 0-row contradiction.
  const missingMilestoneHref = `${disbursementWorkbenchHref(
    campaignId,
    missingMilestoneActive
      ? { ...filters, missing: null }
      : {
          ...filters,
          milestone: null,
          kind: filters.kind === "refund" ? null : filters.kind,
          category: filters.category === "refund" ? null : filters.category,
          missing: "milestone",
        }
  )}#done-heading`

  const truncationParts: string[] = []
  if (health.pendingTruncated) {
    truncationParts.push(`khoản chưa giải trình (${COUNT.format(health.maxRows)} dòng cũ nhất)`)
  }
  if (health.explainedTruncated) {
    truncationParts.push(
      `khoản đã giải trình / thiếu chứng từ / chưa gắn mốc (${COUNT.format(health.maxRows)} dòng gần nhất)`
    )
  }
  if (health.totalsSource === "computed") {
    truncationParts.push("tổng đã chi tạm tính")
  }

  return (
    <section aria-labelledby="health-strip-heading" data-health-strip className="min-w-0 space-y-4 card p-4 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="health-strip-heading" className="text-h3 text-fg">
          Tình trạng giải ngân &amp; tuân thủ
        </h2>
        <div className="flex items-center gap-1.5 text-sm text-muted">
          <span>Hạn giải trình: {EXPLAIN_WITHIN_DAYS} ngày</span>
          <InfoTip label="Lưu ý tuân thủ hạn giải trình 7 ngày theo Nghị định 93/2021" variant="info">
            Theo Nghị định 93/2021, mỗi khoản tiền ra cần giải trình trong {EXPLAIN_WITHIN_DAYS} ngày kèm hóa đơn hoặc
            biên nhận. Các khoản bị ngân hàng trả lại do Give xử lý riêng và không tính vào khoản chưa giải trình; riêng
            phí ngân hàng giữ lại khi trả tiền (nếu có) vẫn được tính vào tổng đã chi.
          </InfoTip>
        </div>
      </div>

      <dl className="grid gap-6 border-t border-border pt-4 sm:grid-cols-2 lg:grid-cols-3 [&>*]:min-w-0">
        <div data-kpi="remaining">
          <dt className="text-sm text-muted">Còn lại có thể chi</dt>
          <dd className="mt-1 text-h2 font-bold text-fg tabular-nums">
            {health.remainingDisbursableVnd !== null ? formatVnd(health.remainingDisbursableVnd) : "—"}
          </dd>
          <dd className="mt-1 text-sm text-muted">
            {health.remainingDisbursableVnd !== null
              ? "Đã nhận − đã chi − đã hoàn lại"
              : "Chỉ hiển thị khi chiến dịch đang mở hoặc đã kết thúc"}
          </dd>
        </div>

        <div data-kpi="disbursed">
          <dt className="text-sm text-muted">Tổng đã chi</dt>
          <dd className="mt-1 text-h2 font-bold text-fg tabular-nums">
            {formatVnd(health.totalDisbursedVnd)}
            {health.isTruncated && health.totalsSource === "computed" ? "+" : ""}
          </dd>
          <dd className="mt-1 text-sm text-muted tabular-nums">
            {health.totalRefundedVnd > 0
              ? `Đã hoàn riêng ${formatVnd(health.totalRefundedVnd)}`
              : "Không gồm khoản hoàn tiền hoặc tiền ngân hàng trả lại"}
            {health.returnedBankFeeVnd > 0
              ? ` · Gồm ${formatVnd(health.returnedBankFeeVnd)} phí ngân hàng giữ khi trả lại`
              : ""}
          </dd>
        </div>

        <div data-kpi="pending">
          <dt className="text-sm text-muted">Chưa giải trình</dt>
          <dd
            className={clsx(
              "mt-1 text-h2 font-bold tabular-nums",
              health.overdueUnexplainedCount > 0
                ? "text-danger"
                : health.pendingUnexplainedCount > 0
                  ? "text-warning"
                  : "text-fg"
            )}
          >
            {COUNT.format(health.pendingUnexplainedCount)}
            {health.pendingTruncated ? "+" : ""} khoản
          </dd>
          <dd className="mt-1 text-sm text-muted tabular-nums">
            {health.overdueUnexplainedCount > 0 ? (
              <span className="font-semibold text-danger">
                Quá hạn &gt; {EXPLAIN_WITHIN_DAYS} ngày: {COUNT.format(health.overdueUnexplainedCount)}
                {health.pendingTruncated ? "+" : ""} khoản
              </span>
            ) : health.pendingUnexplainedCount > 0 ? (
              `Trong hạn ${EXPLAIN_WITHIN_DAYS} ngày · ${formatVnd(health.pendingUnexplainedAmountVnd)}`
            ) : (
              "Đúng hạn giải trình 7 ngày"
            )}
            {health.returnedUnexplainedCount > 0
              ? ` · Không tính ${COUNT.format(health.returnedUnexplainedCount)} khoản bị trả lại`
              : ""}
          </dd>
        </div>

        <div data-kpi="missing-evidence">
          <dt className="text-sm text-muted">Đã giải trình nhưng thiếu chứng từ</dt>
          <dd
            className={clsx(
              "mt-1 text-h2 font-bold tabular-nums",
              health.explainedMissingEvidenceCount > 0 ? "text-warning" : "text-fg"
            )}
          >
            {COUNT.format(health.explainedMissingEvidenceCount)}
            {health.explainedTruncated ? "+" : ""} khoản
          </dd>
          <dd className="mt-1 text-sm text-muted">
            {health.explainedMissingEvidenceCount > 0 || missingEvidenceActive ? (
              <Link href={missingEvidenceHref} className="inline-flex min-h-11 items-center link print:hidden">
                {missingEvidenceActive ? "Đang lọc thiếu chứng từ (bỏ lọc)" : "Lọc khoản thiếu chứng từ →"}
              </Link>
            ) : (
              "Mọi khoản đã giải trình đều có chứng từ hiển thị"
            )}
          </dd>
        </div>

        <div data-kpi="missing-milestone">
          <dt className="text-sm text-muted">Đã giải trình nhưng chưa gắn mốc</dt>
          <dd className="mt-1 text-h2 font-bold text-fg tabular-nums">
            {hasMilestones
              ? `${COUNT.format(health.explainedMissingMilestoneCount)}${health.explainedTruncated ? "+" : ""} khoản`
              : "—"}
          </dd>
          <dd className="mt-1 text-sm text-muted">
            {hasMilestones && (health.explainedMissingMilestoneCount > 0 || missingMilestoneActive) ? (
              <Link href={missingMilestoneHref} className="inline-flex min-h-11 items-center link print:hidden">
                {missingMilestoneActive ? "Đang lọc chưa gắn mốc (bỏ lọc)" : "Lọc khoản chưa gắn mốc →"}
              </Link>
            ) : !hasMilestones ? (
              "Chiến dịch chưa thiết lập mốc mục tiêu"
            ) : (
              "Mọi khoản chi đều đã gắn mốc mục tiêu"
            )}
          </dd>
        </div>
      </dl>

      {health.isTruncated && (
        <Callout tone="warning" title={`Đang tổng hợp trong giới hạn ${COUNT.format(health.maxRows)} dòng`}>
          <p className="tabular-nums">
            Chiến dịch có hơn {COUNT.format(health.maxRows)} giao dịch tiền ra; các chỉ số đang được giới hạn cho{" "}
            {truncationParts.join(", ")}.
          </p>
        </Callout>
      )}
    </section>
  )
}

/** The marker on a transfer out that a bank sent back, explained or not. */
function ReturnedNotice({
  tone = "info",
  title,
  children,
}: {
  tone?: "info" | "danger"
  title: string
  children: ReactNode
}) {
  return (
    <div data-notice="returned" role="note" className="mt-4">
      <Callout tone={tone} title={title}>
        <p>{children}</p>
      </Callout>
    </div>
  )
}

function TransactionHeader({ tx }: { tx: OutgoingTransaction }) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
      <div className="min-w-0 flex-1 basis-60">
        <p className="text-sm text-muted">
          {tx.booked_date_only ? formatDate(tx.booked_at) : formatDateTime(tx.booked_at)}
        </p>
        <p className="mt-1 font-semibold break-words text-fg">
          {tx.counterparty_name ?? "Không rõ người nhận"}
          {tx.counterparty_account_masked && (
            <span className="ml-2 font-normal text-muted">TK {tx.counterparty_account_masked}</span>
          )}
        </p>
        {tx.description && <p className="mt-1 break-words text-fg">Nội dung: {tx.description}</p>}
      </div>
      <p className="shrink-0 text-h3 font-bold text-fg tabular-nums">−{formatVnd(tx.amount)}</p>
    </div>
  )
}

function ExplainForm({
  campaignId,
  tx,
  refundable,
  milestones,
}: {
  campaignId: string
  tx: OutgoingTransaction
  refundable: RefundableContribution[]
  milestones: readonly Milestone[]
}) {
  const p = `tx-${tx.id}`
  return (
    <ActionForm
      action={explainDisbursement.bind(null, campaignId, tx.id)}
      className="mt-6 space-y-6 border-t border-border pt-6 print:hidden [&>*]:max-w-160"
      confirm="Giải trình sẽ được công khai và không sửa được. Gửi giải trình?"
    >
      <div>
        <label htmlFor={`${p}-purpose`} className="label">
          Mục đích
        </label>
        <textarea
          id={`${p}-purpose`}
          name="purpose"
          className="field"
          rows={2}
          required
          maxLength={1000}
          aria-describedby={`${p}-purpose-hint`}
        />
        <p id={`${p}-purpose-hint`} className="hint">
          Ví dụ: Mua 200 bộ sách giáo khoa lớp 3 cho trường tiểu học A.
        </p>
        <DisbursementExplainAssist idPrefix={p} />
      </div>

      <div>
        <label htmlFor={`${p}-category`} className="label">
          Loại khoản chi
        </label>
        <select
          id={`${p}-category`}
          name="category"
          className="field"
          required
          defaultValue=""
          aria-describedby={`${p}-category-hint`}
        >
          <option value="" disabled>
            Chọn loại
          </option>
          {Object.entries(DISBURSEMENT_CATEGORIES).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
        <p id={`${p}-category-hint`} className="hint">
          Nếu chọn “Hoàn tiền cho người ủng hộ”, hãy mở Tùy chọn bổ sung bên dưới để chọn lượt ủng hộ.
        </p>
      </div>

      <EvidenceFields
        idPrefix={p}
        label="Ảnh chứng từ (hóa đơn, biên nhận, ảnh trao tặng)"
        campaignId={campaignId}
        transactionId={tx.id}
        txAsset={tx.asset}
        milestones={milestones.map((m) => ({ id: m.id, title: m.title }))}
        mode="explain"
      />

      <details className="group/explain-options border-t border-border pt-4" data-explain-options="true">
        <summary className="flex min-h-11 min-w-0 cursor-pointer list-none items-center justify-between gap-3 rounded text-sm font-semibold text-fg transition-colors duration-150 hover:text-primary motion-reduce:transition-none [&::-webkit-details-marker]:hidden">
          <span className="flex min-w-0 flex-wrap items-center gap-2">
            <span>Tùy chọn bổ sung (hoàn tiền, gắn mốc mục tiêu)</span>
            {milestones.length > 0 && (
              <Badge tone="info" wrap>
                {COUNT.format(milestones.length)} mốc
              </Badge>
            )}
            {refundable.length > 0 && (
              <Badge tone="neutral" wrap>
                {COUNT.format(refundable.length)} lượt hoàn tiền
              </Badge>
            )}
          </span>
          <ChevronDownIcon
            width={16}
            height={16}
            className="shrink-0 text-muted transition-transform duration-150 group-open/explain-options:rotate-180 motion-reduce:transition-none"
          />
        </summary>

        <div className="mt-4 space-y-6">
          <div>
            <div className="mb-2 flex flex-wrap items-center gap-1.5">
              <label htmlFor={`${p}-recipient`} className="block text-sm font-medium text-fg">
                Người nhận (công khai)
              </label>
              <InfoTip label="Lưu ý quyền riêng tư khi ghi tên người nhận công khai" variant="help">
                Tên này hiện công khai trên sao kê. Với cá nhân (người bệnh, trẻ em), cân nhắc chỉ ghi vai trò như
                &ldquo;gia đình em A&rdquo;. Khoản hoàn tiền cho người ủng hộ ẩn danh sẽ không hiển thị tên này.
              </InfoTip>
            </div>
            <input
              id={`${p}-recipient`}
              name="recipient"
              className="field"
              maxLength={200}
              aria-describedby={`${p}-recipient-hint`}
            />
            <p id={`${p}-recipient-hint`} className="hint">
              Với cá nhân, cân nhắc ghi vai trò (ví dụ “gia đình em A”) để bảo vệ thông tin riêng tư.
            </p>
          </div>

          {milestones.length > 0 && (
            <div>
              <label htmlFor={`${p}-milestone`} className="label">
                Gắn vào mốc mục tiêu (không bắt buộc)
              </label>
              <select
                id={`${p}-milestone`}
                name="milestone_id"
                className="field"
                defaultValue=""
                aria-describedby={`${p}-milestone-hint`}
              >
                <option value="">Không gắn mốc</option>
                {milestones.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.title} ({formatVnd(m.target_amount)})
                  </option>
                ))}
              </select>
              <p id={`${p}-milestone-hint`} className="hint">
                Giúp người ủng hộ thấy ngay số tiền đã giải ngân và chứng từ cho từng mốc trên trang chiến dịch. Không
                áp dụng cho khoản hoàn tiền.
              </p>
            </div>
          )}

          <div>
            <label htmlFor={`${p}-refund`} className="label">
              Hoàn tiền cho lượt ủng hộ
            </label>
            <select
              id={`${p}-refund`}
              name="refund_contribution_id"
              className="field"
              defaultValue=""
              aria-describedby={`${p}-refund-hint`}
            >
              <option value="">Không phải hoàn tiền</option>
              {refundable.map((x) => (
                <option key={x.id} value={x.id}>
                  {refundOptionLabel(x, formatVnd)}
                </option>
              ))}
            </select>
            <p id={`${p}-refund-hint`} className="hint">
              Chỉ chọn khi loại khoản chi là “Hoàn tiền cho người ủng hộ”. Khoản đó được tính vào “đã hoàn lại” thay vì
              “đã chi”. Lượt ủng hộ của chính bạn ({OWN_CONTRIBUTION_SCOPE}) không có trong danh sách. Nếu khoản chuyển
              này là hoàn tiền cho lượt đó, đừng giải trình ở đây: hãy báo bộ phận tài chính của Give qua email{" "}
              <ContactEmailLink />, họ sẽ ghi nó là hoàn tiền cho lượt của bạn.
            </p>
          </div>
        </div>
      </details>

      <SubmitButton className={buttonClass()}>Gửi giải trình</SubmitButton>
    </ActionForm>
  )
}

/**
 * `refund`: true for evidence of a refund, which stays private (it would name
 * the donor); undefined in the explain form, where the category is not chosen yet.
 */
function EvidenceFields({
  idPrefix,
  label,
  refund,
  campaignId,
  transactionId,
  txAsset,
  milestones,
  mode,
}: {
  idPrefix: string
  label: string
  refund?: boolean
  campaignId: string
  transactionId: string
  txAsset?: string | null
  milestones?: readonly DisbursementMilestoneOption[]
  mode: "explain" | "evidence_only"
}) {
  return (
    <div className="space-y-4">
      <div className="grid gap-6 sm:grid-cols-3 [&>*]:min-w-0">
        <div className="space-y-2 sm:col-span-2">
          <div>
            <div className="mb-2 flex flex-wrap items-center gap-1.5">
              <label htmlFor={`${idPrefix}-evidence`} className="block text-sm font-medium text-fg">
                {label}
              </label>
              <InfoTip label="Quy định hiển thị và bảo vệ thông tin cá nhân trên ảnh chứng từ" variant="info">
                {refund
                  ? "Chứng từ của khoản hoàn tiền không được công khai: chỉ bạn và bộ phận tài chính của Give xem được."
                  : `Ảnh chứng từ được công khai cho mọi người xem. Trước khi tải lên, hãy che kín số CCCD, số điện thoại, địa chỉ, số tài khoản người nhận. Ai cũng có thể báo cáo ảnh lộ thông tin cá nhân, và Give sẽ ẩn ảnh đó.${refund === undefined ? " Riêng chứng từ của khoản hoàn tiền cho người ủng hộ thì không được công khai." : ""}`}
              </InfoTip>
            </div>
            <input
              id={`${idPrefix}-evidence`}
              name="evidence"
              type="file"
              accept="image/jpeg,image/png,image/webp"
              multiple
              aria-describedby={`${idPrefix}-evidence-hint`}
              className={fileInputClass}
            />
            <p id={`${idPrefix}-evidence-hint`} className="hint">
              Tối đa {MAX_EVIDENCE_FILES} ảnh JPEG, PNG hoặc WebP, tổng 4 MB; xóa sẵn vị trí và thông tin thiết bị.
            </p>
            <p className={clsx("mt-1 text-sm", refund ? "text-muted" : "text-warning")}>
              {refund
                ? "Chứng từ hoàn tiền không công khai — chỉ bạn và bộ phận tài chính Give xem được."
                : "Ảnh hiện công khai — hãy che CCCD, SĐT, địa chỉ, số tài khoản trước khi tải."}
            </p>
          </div>
        </div>
        <div>
          <label htmlFor={`${idPrefix}-kind`} className="label">
            Loại chứng từ
          </label>
          <select id={`${idPrefix}-kind`} name="evidence_kind" className="field" defaultValue="receipt">
            {Object.entries(EVIDENCE_KINDS).map(([value, kindLabel]) => (
              <option key={value} value={value}>
                {kindLabel}
              </option>
            ))}
          </select>
        </div>
      </div>
      <LazyEvidenceAiMasker
        idPrefix={idPrefix}
        campaignId={campaignId}
        transactionId={transactionId}
        txAsset={txAsset}
        milestones={milestones}
        mode={mode}
        refund={refund}
      />
    </div>
  )
}

function Explanation({
  disbursement,
  refundCode,
  milestone,
  hidden,
}: {
  disbursement: Disbursement
  refundCode: string | undefined
  milestone?: Milestone
  /** Evidence staff hid from the public statement, by evidence id. */
  hidden: Map<string, EvidenceState>
}) {
  const category = categoryLabel(disbursement.category)
  const evidence = disbursement.evidence
  const trimmedRefundCode = refundCode?.trim() ?? ""
  return (
    <div className="mt-6 space-y-3 border-t border-border pt-6">
      <p className="max-w-[68ch] break-words text-fg">{disbursement.purpose}</p>
      <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted">
        {disbursement.is_refund && (
          <span className="inline-flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
            <Badge tone="info" wrap>
              Hoàn tiền
            </Badge>
            {trimmedRefundCode.length > 0 && (
              <span className="inline-flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
                <span className="min-w-0">
                  cho lượt <RefCode>{trimmedRefundCode}</RefCode>
                </span>
                <CopyButton
                  value={trimmedRefundCode}
                  name={`mã hoàn tiền ${trimmedRefundCode}`}
                  className="min-h-11 px-3 text-sm print:hidden"
                />
              </span>
            )}
          </span>
        )}
        {milestone && (
          <Badge tone="brand" wrap>
            Mốc: {milestone.title}
          </Badge>
        )}
        {category && <span>{category}</span>}
        {disbursement.recipient && <span className="break-words">Người nhận: {disbursement.recipient}</span>}
        <span>Giải trình lúc {formatDateTime(disbursement.explained_at)}</span>
      </div>
      {evidence.length > 0 ? (
        <ul className="flex flex-col gap-1">
          {evidence.map((e) => (
            <li key={e.id} className="flex flex-wrap items-center gap-x-2">
              <a
                href={evidenceUrl(e.storage_path)}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-11 items-center link"
              >
                {EVIDENCE_KINDS[e.kind] ?? e.kind} ({formatDate(e.created_at)})
              </a>
              {hidden.has(e.id) && (
                <span className="min-w-0 rounded-md bg-danger-soft px-2 py-1 text-sm break-words text-fg">
                  Give đã ẩn khỏi sao kê
                  {hidden.get(e.id)?.reason ? `: ${hidden.get(e.id)?.reason}` : ""}. Hãy tải lên bản đã che thông tin cá
                  nhân.
                </span>
              )}
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm font-medium text-warning">Chưa có ảnh chứng từ.</p>
      )}
    </div>
  )
}
