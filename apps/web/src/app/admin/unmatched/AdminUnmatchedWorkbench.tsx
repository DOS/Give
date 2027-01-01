import Link from "next/link"

import { UnattributedList } from "@/components/Reconciliation"
import { UnmatchedTransactionCard } from "@/components/UnmatchedTransaction"
import { buttonClass, ButtonLink } from "@/components/ui/Button"
import { Callout } from "@/components/ui/Callout"
import { EmptyState } from "@/components/ui/EmptyState"
import { Field } from "@/components/ui/Field"
import { ChevronDownIcon, CloseIcon } from "@/components/ui/icons"
import { InfoTip } from "@/components/ui/InfoTip"
import { TagLink } from "@/components/ui/Tag"
import {
  ADMIN_UNMATCHED_SORT_LABELS,
  ADMIN_UNMATCHED_SORTS,
  ADMIN_UNMATCHED_STATUS_FILTERS,
  ADMIN_UNMATCHED_STATUS_LABELS,
  adminUnmatchedHref,
  countActiveAdminUnmatchedFilters,
  hasActiveAdminUnmatchedFilters,
  type AdminUnmatchedFilters,
  type AdminUnmatchedItem,
  type AdminUnmatchedPageSlice,
  type AdminUnmatchedStatusFilter,
  type AdminUnmatchedSummary,
  type ReceivingAccountMeta,
} from "@/lib/admin-unmatched-workbench"
import { bankByBin, bankLabel } from "@/lib/banks"
import type { ActionResult } from "@/lib/errors"
import { formatVnd } from "@/lib/format"
import type { CampaignRef } from "@/lib/receiving-accounts"
import {
  ownerMismatchNotice,
  returnCandidatesFor,
  UNATTRIBUTED_CAUSES,
  type MatchCandidate,
  type RefusalReason,
  type ReturnCandidate,
} from "@/lib/reconciliation"

import { AdminSection, ItemList } from "../_components/ui"

const COUNT = new Intl.NumberFormat("vi-VN")

const STATUS_PILL_ORDER: readonly Exclude<AdminUnmatchedStatusFilter, "all">[] = [
  "unmatched",
  "orphan",
  "returned_explanation",
  "after_close",
  "owner_mismatch",
]

type BoundTxAction = (transactionId: string, state: ActionResult, form: FormData) => Promise<ActionResult>

function statusPillCount(summary: AdminUnmatchedSummary, status: Exclude<AdminUnmatchedStatusFilter, "all">): number {
  switch (status) {
    case "unmatched":
      return summary.unmatchedCount
    case "orphan":
      return summary.orphanCount
    case "returned_explanation":
      return summary.returnedExplanationCount
    case "after_close":
      return summary.afterCloseCount
    case "owner_mismatch":
      return summary.ownerMismatchCount
  }
}

/**
 * Multi-criteria filter bar, quick-filter pills, deterministic paginated queue,
 * and out-of-range recovery for `/admin/unmatched` (DOS/Give#455).
 *
 * Preserves all existing manual match, inbound explanation, and returned-transfer
 * mutation forms while adding receiving-account/bank, status/cause, VND amount
 * range, and booked-date range filters with clean `"Tất cả"` reset to
 * `/admin/unmatched`.
 */
export function AdminUnmatchedWorkbench({
  summary,
  filters,
  pageSlice,
  filteredUnmatchedCount,
  filteredOrphanCount,
  accountsById,
  campaignsById,
  organizersByCampaignId,
  candidatesByCampaignId,
  returnCandidates,
  refusalReasonsByTxId,
  refusalCampaignsById,
  viewerId,
  actions,
}: {
  summary: AdminUnmatchedSummary
  filters: AdminUnmatchedFilters
  pageSlice: AdminUnmatchedPageSlice
  filteredUnmatchedCount: number
  filteredOrphanCount: number
  accountsById: ReadonlyMap<string, ReceivingAccountMeta>
  campaignsById: ReadonlyMap<string, CampaignRef>
  organizersByCampaignId: ReadonlyMap<string, string>
  candidatesByCampaignId: ReadonlyMap<string, MatchCandidate[]>
  returnCandidates: readonly ReturnCandidate[]
  refusalReasonsByTxId: Map<string, RefusalReason[]>
  refusalCampaignsById: Map<string, CampaignRef>
  viewerId: string
  actions: {
    matchTransaction: BoundTxAction
    explainTransaction: BoundTxAction
    linkReturnedTransfer: BoundTxAction
  }
}) {
  const hasFilters = hasActiveAdminUnmatchedFilters(filters)
  const activeFilterCount = countActiveAdminUnmatchedFilters(filters)
  const resetHref = adminUnmatchedHref()

  // Distinct bank options present in the scanned receiving accounts (plus active selection).
  const bankBins = new Set<string>()
  for (const account of accountsById.values()) {
    if (account.bankBin && bankByBin(account.bankBin)) {
      bankBins.add(account.bankBin)
    }
  }
  if (filters.bank !== "all" && bankByBin(filters.bank)) {
    bankBins.add(filters.bank)
  }
  const bankOptions = [...bankBins]
    .map((bin) => ({ bin, label: bankLabel(bin) }))
    .sort((a, b) => a.label.localeCompare(b.label, "vi"))

  const accountOptions = [...accountsById.values()].sort((a, b) => a.maskedLabel.localeCompare(b.maskedLabel, "vi"))
  const selectedAccountMeta = filters.account !== "all" ? accountsById.get(filters.account) : undefined

  const showPagination = !pageSlice.isOutOfRange && pageSlice.rows.length > 0 && pageSlice.totalPages > 1
  const prevHref =
    showPagination && pageSlice.page > 1 ? adminUnmatchedHref({ ...filters, page: pageSlice.page - 1 }) : null
  const nextHref =
    showPagination && pageSlice.page < pageSlice.totalPages
      ? adminUnmatchedHref({ ...filters, page: pageSlice.page + 1 })
      : null

  const rangeStart = pageSlice.rows.length > 0 ? (pageSlice.page - 1) * pageSlice.pageSize + 1 : 0
  const rangeEnd = rangeStart > 0 ? rangeStart + pageSlice.rows.length - 1 : 0

  const pageUnmatched = pageSlice.rows.filter(
    (item): item is AdminUnmatchedItem & { unmatchedRow: NonNullable<AdminUnmatchedItem["unmatchedRow"]> } =>
      item.bucket === "unmatched" && item.unmatchedRow !== null
  )
  const pageOrphans = pageSlice.rows.filter(
    (item): item is AdminUnmatchedItem & { unattributedRow: NonNullable<AdminUnmatchedItem["unattributedRow"]> } =>
      item.bucket === "orphan" && item.unattributedRow !== null
  )

  const maskedAccountLabels = new Map<string, string>(
    [...accountsById.values()].map((meta) => [meta.id, meta.maskedLabel])
  )

  const showUnmatchedSection = filters.status !== "orphan"
  const showOrphanSection = filters.status !== "unmatched" && filters.status !== "returned_explanation"

  const formKey = [
    filters.status,
    filters.bank,
    filters.account,
    filters.minAmount ?? "",
    filters.maxAmount ?? "",
    filters.dateFrom,
    filters.dateTo,
    filters.sort,
  ].join("\0")

  return (
    <div className="min-w-0 space-y-10">
      <section aria-label="Bộ lọc đối soát giao dịch chưa khớp" className="min-w-0 space-y-6 print:hidden">
        <div role="group" aria-label="Lọc nhanh theo trạng thái đối soát" className="flex flex-wrap items-center gap-2">
          <TagLink href={resetHref} current={!hasFilters}>
            Tất cả ({COUNT.format(summary.scannedOpenCount)})
          </TagLink>
          {STATUS_PILL_ORDER.map((statusKey) => {
            const count = statusPillCount(summary, statusKey)
            const active = filters.status === statusKey
            const href = adminUnmatchedHref({
              ...filters,
              status: active ? "all" : statusKey,
              page: 1,
            })
            return (
              <TagLink key={statusKey} href={href} current={active}>
                {ADMIN_UNMATCHED_STATUS_LABELS[statusKey]} ({COUNT.format(count)})
              </TagLink>
            )
          })}
        </div>

        <details
          className="group/filters rounded-md border border-border bg-surface p-4 sm:p-6"
          data-unmatched-filters
          open={hasFilters || filters.sort !== "newest" ? true : undefined}
        >
          <summary className="flex min-h-11 cursor-pointer list-none flex-wrap items-center justify-between gap-2 rounded text-base font-semibold text-fg underline-offset-[0.2em] hover:text-primary hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary motion-reduce:transition-none [&::-webkit-details-marker]:hidden">
            <span className="inline-flex items-center gap-2">
              <ChevronDownIcon
                width={20}
                height={20}
                className="shrink-0 -rotate-90 transition-transform duration-150 group-open/filters:rotate-0 motion-reduce:transition-none"
              />
              <span>Bộ lọc nâng cao &amp; sắp xếp</span>
            </span>
            <span className="text-sm font-normal text-muted tabular-nums">
              {pageSlice.total > 0 && !pageSlice.isOutOfRange
                ? `Đang hiện ${COUNT.format(rangeStart)}–${COUNT.format(rangeEnd)} / ${COUNT.format(pageSlice.total)} giao dịch${hasFilters ? " khớp bộ lọc" : ""}`
                : `${COUNT.format(pageSlice.total)} giao dịch${hasFilters ? " khớp bộ lọc" : ""}`}
            </span>
          </summary>

          <form
            key={formKey}
            method="get"
            action="/admin/unmatched"
            className="mt-4 space-y-6 border-t border-border pt-4"
          >
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4 [&>*]:min-w-0">
              <Field htmlFor="unmatched-status" label="Trạng thái / nguyên nhân">
                <select id="unmatched-status" name="status" className="field" defaultValue={filters.status}>
                  {ADMIN_UNMATCHED_STATUS_FILTERS.map((opt) => (
                    <option key={opt} value={opt}>
                      {ADMIN_UNMATCHED_STATUS_LABELS[opt]}
                    </option>
                  ))}
                </select>
              </Field>

              <Field htmlFor="unmatched-bank" label="Ngân hàng">
                <select id="unmatched-bank" name="bank" className="field" defaultValue={filters.bank}>
                  <option value="all">Tất cả ngân hàng</option>
                  {bankOptions.map((opt) => (
                    <option key={opt.bin} value={opt.bin}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </Field>

              <Field htmlFor="unmatched-account" label="Tài khoản nhận">
                <select id="unmatched-account" name="account" className="field" defaultValue={filters.account}>
                  <option value="all">Tất cả tài khoản nhận</option>
                  {accountOptions.map((opt) => (
                    <option key={opt.id} value={opt.id}>
                      {opt.maskedLabel}
                    </option>
                  ))}
                  {filters.account !== "all" && !selectedAccountMeta && (
                    <option value={filters.account}>Tài khoản đang chọn ({filters.account.slice(0, 8)}…)</option>
                  )}
                </select>
              </Field>

              <Field htmlFor="unmatched-sort" label="Sắp xếp">
                <select id="unmatched-sort" name="sort" className="field" defaultValue={filters.sort}>
                  {ADMIN_UNMATCHED_SORTS.map((opt) => (
                    <option key={opt} value={opt}>
                      {ADMIN_UNMATCHED_SORT_LABELS[opt]}
                    </option>
                  ))}
                </select>
              </Field>

              <Field htmlFor="unmatched-min-amount" label="Số tiền từ (VND)">
                <input
                  id="unmatched-min-amount"
                  name="min_amount"
                  type="number"
                  min={0}
                  step={1000}
                  inputMode="numeric"
                  className="field"
                  defaultValue={filters.minAmount ?? ""}
                  placeholder="VD: 100000"
                />
              </Field>

              <Field htmlFor="unmatched-max-amount" label="Số tiền đến (VND)">
                <input
                  id="unmatched-max-amount"
                  name="max_amount"
                  type="number"
                  min={0}
                  step={1000}
                  inputMode="numeric"
                  className="field"
                  defaultValue={filters.maxAmount ?? ""}
                  placeholder="VD: 5000000"
                />
              </Field>

              <Field htmlFor="unmatched-date-from" label="Từ ngày ghi nhận">
                <input
                  id="unmatched-date-from"
                  name="date_from"
                  type="date"
                  className="field"
                  defaultValue={filters.dateFrom}
                />
              </Field>

              <Field htmlFor="unmatched-date-to" label="Đến ngày ghi nhận">
                <input
                  id="unmatched-date-to"
                  name="date_to"
                  type="date"
                  className="field"
                  defaultValue={filters.dateTo}
                />
              </Field>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <button type="submit" className={buttonClass({ variant: "primary", size: "sm" })}>
                Áp dụng bộ lọc
              </button>
              {(hasFilters || filters.sort !== "newest") && (
                <ButtonLink href={resetHref} variant="secondary" size="sm">
                  Xóa bộ lọc
                </ButtonLink>
              )}
            </div>
          </form>
        </details>

        {activeFilterCount > 0 && (
          <div role="group" aria-label="Bộ lọc đang áp dụng" className="flex flex-wrap items-center gap-2 text-sm">
            <span className="text-muted">Đang lọc ({activeFilterCount}):</span>
            {filters.status !== "all" && (
              <TagLink
                href={adminUnmatchedHref({ ...filters, status: "all", page: 1 })}
                aria-label={`Bỏ lọc trạng thái ${ADMIN_UNMATCHED_STATUS_LABELS[filters.status]}`}
              >
                <span>Trạng thái: {ADMIN_UNMATCHED_STATUS_LABELS[filters.status]}</span>
                <CloseIcon width={16} height={16} className="shrink-0" />
              </TagLink>
            )}
            {filters.bank !== "all" && (
              <TagLink
                href={adminUnmatchedHref({ ...filters, bank: "all", page: 1 })}
                aria-label={`Bỏ lọc ngân hàng ${bankLabel(filters.bank)}`}
              >
                <span>Ngân hàng: {bankLabel(filters.bank)}</span>
                <CloseIcon width={16} height={16} className="shrink-0" />
              </TagLink>
            )}
            {filters.account !== "all" && (
              <TagLink
                href={adminUnmatchedHref({ ...filters, account: "all", page: 1 })}
                aria-label="Bỏ lọc tài khoản nhận"
              >
                <span>Tài khoản: {selectedAccountMeta?.maskedLabel ?? filters.account.slice(0, 8)}</span>
                <CloseIcon width={16} height={16} className="shrink-0" />
              </TagLink>
            )}
            {filters.minAmount !== null && (
              <TagLink
                href={adminUnmatchedHref({ ...filters, minAmount: null, page: 1 })}
                aria-label={`Bỏ lọc số tiền tối thiểu ${formatVnd(filters.minAmount)}`}
              >
                <span>Từ: {formatVnd(filters.minAmount)}</span>
                <CloseIcon width={16} height={16} className="shrink-0" />
              </TagLink>
            )}
            {filters.maxAmount !== null && (
              <TagLink
                href={adminUnmatchedHref({ ...filters, maxAmount: null, page: 1 })}
                aria-label={`Bỏ lọc số tiền tối đa ${formatVnd(filters.maxAmount)}`}
              >
                <span>Đến: {formatVnd(filters.maxAmount)}</span>
                <CloseIcon width={16} height={16} className="shrink-0" />
              </TagLink>
            )}
            {filters.dateFrom !== "" && (
              <TagLink
                href={adminUnmatchedHref({ ...filters, dateFrom: "", page: 1 })}
                aria-label={`Bỏ lọc từ ngày ${filters.dateFrom}`}
              >
                <span>Từ ngày: {filters.dateFrom}</span>
                <CloseIcon width={16} height={16} className="shrink-0" />
              </TagLink>
            )}
            {filters.dateTo !== "" && (
              <TagLink
                href={adminUnmatchedHref({ ...filters, dateTo: "", page: 1 })}
                aria-label={`Bỏ lọc đến ngày ${filters.dateTo}`}
              >
                <span>Đến ngày: {filters.dateTo}</span>
                <CloseIcon width={16} height={16} className="shrink-0" />
              </TagLink>
            )}
            <Link href={resetHref} className="inline-flex min-h-11 items-center link">
              Xóa bộ lọc
            </Link>
          </div>
        )}
      </section>

      {pageSlice.isOutOfRange ? (
        <Callout tone="warning" title="Trang không tồn tại">
          <div className="space-y-3 text-sm">
            <p>
              Trang {COUNT.format(pageSlice.page)} vượt quá số trang hiện có ({COUNT.format(pageSlice.totalPages)}{" "}
              trang). Hãy quay về trang đầu hoặc đặt lại bộ lọc.
            </p>
            <div className="flex flex-wrap items-center gap-3">
              <ButtonLink href={adminUnmatchedHref({ ...filters, page: 1 })} variant="secondary" size="sm">
                Quay về trang 1
              </ButtonLink>
              <Link href={resetHref} className="inline-flex min-h-11 items-center link">
                Xem tất cả
              </Link>
            </div>
          </div>
        </Callout>
      ) : (
        <>
          {showUnmatchedSection && (
            <AdminSection
              id="unmatched"
              title="Chờ khớp"
              count={
                hasFilters || pageSlice.totalPages > 1
                  ? `${COUNT.format(pageUnmatched.length)} trang này / ${COUNT.format(filteredUnmatchedCount)}`
                  : filteredUnmatchedCount
              }
            >
              {pageUnmatched.length === 0 ? (
                <EmptyState
                  title={
                    hasFilters
                      ? "Không có giao dịch chờ khớp nào phù hợp bộ lọc."
                      : filteredUnmatchedCount > 0
                        ? "Trang này không có giao dịch chờ khớp (các khoản đang hiển thị ở mục khác)."
                        : "Không có giao dịch nào chờ khớp."
                  }
                >
                  {hasFilters
                    ? "Thử nới lỏng bộ lọc hoặc nhấn Xóa bộ lọc để xem toàn bộ giao dịch."
                    : "Tiền vào không có mã ủng hộ hợp lệ sẽ hiện ở đây để khớp tay hoặc giải trình."}
                </EmptyState>
              ) : (
                <ItemList>
                  {pageUnmatched.map((item) => {
                    const tx = item.unmatchedRow
                    const baseTitle = campaignsById.get(tx.campaign_id)?.title ?? tx.campaign_id
                    const accountSuffix = item.receivingAccountMasked ? ` · ${item.receivingAccountMasked}` : ""
                    const currencySuffix = !item.isVnd ? ` · Ngoại tệ: ${item.asset} (không tính vào tổng VND)` : ""
                    const enrichedTitle = `${baseTitle}${accountSuffix}${currencySuffix}`
                    return (
                      <UnmatchedTransactionCard
                        key={tx.id}
                        tx={tx}
                        candidates={candidatesByCampaignId.get(tx.campaign_id) ?? []}
                        action={actions.matchTransaction.bind(null, tx.id)}
                        explainAction={actions.explainTransaction.bind(null, tx.id)}
                        campaignTitle={enrichedTitle}
                        matchBlocked={ownerMismatchNotice(tx, organizersByCampaignId.get(tx.campaign_id), viewerId)}
                        returnAction={actions.linkReturnedTransfer.bind(null, tx.id)}
                        returnCandidates={returnCandidatesFor(tx, returnCandidates)}
                        returnedExplanation={tx.returned_explanation}
                        showReturnReason
                      />
                    )
                  })}
                </ItemList>
              )}
            </AdminSection>
          )}

          {showOrphanSection && (
            <AdminSection
              id="unattributed"
              title="Tiền vào không thuộc chiến dịch nào"
              count={
                hasFilters || pageSlice.totalPages > 1
                  ? `${COUNT.format(pageOrphans.length)} trang này / ${COUNT.format(filteredOrphanCount)}`
                  : filteredOrphanCount
              }
            >
              <div className="flex max-w-[68ch] items-start gap-2 text-sm text-muted">
                <p className="min-w-0 flex-1">
                  Tiền đã vào tài khoản nhận nhưng chưa gắn với chiến dịch nào; không tính vào tổng chiến dịch.
                </p>
                <InfoTip
                  id="admin-unmatched-orphan-info"
                  label="Nguyên nhân tiền vào không thuộc chiến dịch nào"
                  className="mt-0.5 shrink-0"
                >
                  Lý do có thể là: {UNATTRIBUTED_CAUSES}. Các khoản này không nằm trong tổng của chiến dịch nào và không
                  khớp hay giải trình được ở đây. Khoản chuyển thử để xác minh tài khoản là bình thường; các khoản khác
                  cần quản trị viên kiểm tra tài khoản nhận.
                </InfoTip>
              </div>
              {pageOrphans.length === 0 ? (
                <EmptyState
                  title={
                    hasFilters
                      ? "Không có khoản tiền ngoài chiến dịch nào phù hợp bộ lọc."
                      : filteredOrphanCount > 0
                        ? "Trang này không có khoản ngoài chiến dịch."
                        : "Không có khoản tiền vào nào ngoài chiến dịch."
                  }
                >
                  {hasFilters
                    ? "Thử thay đổi điều kiện lọc hoặc nhấn Xóa bộ lọc."
                    : "Tiền vào tài khoản nhận mà không thuộc chiến dịch nào sẽ hiện ở đây."}
                </EmptyState>
              ) : (
                <UnattributedList
                  transactions={pageOrphans.map((item) => item.unattributedRow)}
                  total={filteredOrphanCount}
                  accounts={maskedAccountLabels}
                  reasons={refusalReasonsByTxId}
                  campaigns={refusalCampaignsById}
                />
              )}
            </AdminSection>
          )}

          {showPagination && (
            <nav
              aria-label="Phân trang đối soát giao dịch chưa khớp"
              className="flex flex-wrap items-center justify-between gap-4 border-t border-border pt-6"
            >
              <p className="text-sm text-muted tabular-nums">
                Trang {COUNT.format(pageSlice.page)} / {COUNT.format(pageSlice.totalPages)} (
                {COUNT.format(pageSlice.total)} giao dịch)
              </p>
              <div className="flex items-center gap-3">
                {prevHref && (
                  <ButtonLink href={prevHref} variant="secondary" size="sm">
                    Trang trước
                  </ButtonLink>
                )}
                {nextHref && (
                  <ButtonLink href={nextHref} variant="secondary" size="sm">
                    Trang sau
                  </ButtonLink>
                )}
              </div>
            </nav>
          )}
        </>
      )}
    </div>
  )
}
