import Link from "next/link"

import { buttonClass, ButtonLink } from "@/components/ui/Button"
import { EmptyState } from "@/components/ui/EmptyState"
import { Field } from "@/components/ui/Field"
import { CloseIcon } from "@/components/ui/icons"
import { TagLink } from "@/components/ui/Tag"
import {
  ADMIN_PAYMENT_REQUESTS_SEARCH_MAX,
  adminPaymentRequestsHref,
  countActiveAdminPaymentRequestsFilters,
  hasActiveAdminPaymentRequestsFilters,
  PAYMENT_REQUEST_SORT_LABELS,
  PAYMENT_REQUEST_SORTS,
  PAYMENT_REQUEST_STATE_LABELS,
  type AdminPaymentRequestItem,
  type AdminPaymentRequestsFilters,
  type AdminPaymentRequestsSummary,
  type AdminPaymentRequestsWorkbenchData,
  type PaymentRequestStateFilter,
} from "@/lib/admin-payment-requests-workbench"

import { AdminSection, ItemList } from "../_components/ui"
import { PaymentRequestCampaignCard } from "./PaymentRequestCampaignCard"
import { PaymentRequestsMetricsSummary } from "./PaymentRequestsMetricsSummary"

const COUNT = new Intl.NumberFormat("vi-VN")

const STATE_PILLS: readonly Exclude<PaymentRequestStateFilter, "all">[] = ["active", "stopped", "refund_owed"]

function statePillCount(
  summary: AdminPaymentRequestsSummary,
  state: Exclude<PaymentRequestStateFilter, "all">
): number {
  switch (state) {
    case "active":
      return summary.activeCount
    case "stopped":
      return summary.stoppedCount
    case "refund_owed":
      return summary.refundOwedCount
  }
}

/**
 * Admin Payment Requests & Fraud-Stop Governance Workbench 2.0 body
 * (`/admin/payment-requests`, DOS/Give#468).
 */
export function AdminPaymentRequestsWorkbench({
  workbench,
  filteredItems,
  filters,
}: {
  workbench: AdminPaymentRequestsWorkbenchData
  filteredItems: readonly AdminPaymentRequestItem[]
  filters: AdminPaymentRequestsFilters
}) {
  const { summary } = workbench
  const hasFilters = hasActiveAdminPaymentRequestsFilters(filters)
  const activeFilterCount = countActiveAdminPaymentRequestsFilters(filters)
  const resetHref = adminPaymentRequestsHref()
  const formKey = [filters.state, filters.q, filters.sort].join("\0")

  return (
    <div className="space-y-12">
      <PaymentRequestsMetricsSummary summary={summary} isTruncated={workbench.isTruncated} limit={workbench.limit} />

      <section aria-label="Bộ lọc và sắp xếp yêu cầu thanh toán" className="min-w-0 space-y-6">
        <div
          role="group"
          aria-label="Lọc nhanh theo trạng thái yêu cầu thanh toán"
          className="flex flex-wrap items-center gap-2"
        >
          <TagLink href={resetHref} current={!hasFilters}>
            Tất cả ({COUNT.format(summary.totalCampaigns)})
          </TagLink>
          {STATE_PILLS.map((stateKey) => {
            const active = filters.state === stateKey
            const href = adminPaymentRequestsHref({
              state: active ? "all" : stateKey,
              q: filters.q,
              sort: filters.sort,
            })
            return (
              <TagLink key={stateKey} href={href} current={active}>
                {PAYMENT_REQUEST_STATE_LABELS[stateKey]} ({COUNT.format(statePillCount(summary, stateKey))})
              </TagLink>
            )
          })}
        </div>

        <form
          key={formKey}
          method="get"
          action="/admin/payment-requests"
          className="space-y-6 rounded-md bg-surface p-4 sm:p-6"
        >
          {filters.state !== "all" && <input type="hidden" name="state" value={filters.state} />}

          <div className="grid gap-4 sm:grid-cols-2 [&>*]:min-w-0">
            <Field htmlFor="pr-search" label="Tìm dự án">
              <input
                id="pr-search"
                type="search"
                name="q"
                className="field"
                defaultValue={filters.q}
                maxLength={ADMIN_PAYMENT_REQUESTS_SEARCH_MAX}
                placeholder="Tìm theo tên dự án, slug, mã dự án hoặc ghi chú tạm dừng..."
              />
            </Field>

            <Field htmlFor="pr-sort" label="Sắp xếp theo">
              <select id="pr-sort" name="sort" className="field" defaultValue={filters.sort}>
                {PAYMENT_REQUEST_SORTS.map((sortOption) => (
                  <option key={sortOption} value={sortOption}>
                    {PAYMENT_REQUEST_SORT_LABELS[sortOption]}
                  </option>
                ))}
              </select>
            </Field>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <button type="submit" className={buttonClass({ variant: "primary", size: "sm" })}>
              Áp dụng bộ lọc
            </button>
            {hasFilters && (
              <ButtonLink href={resetHref} variant="secondary" size="sm">
                Xóa bộ lọc
              </ButtonLink>
            )}
          </div>
        </form>

        {activeFilterCount > 0 && (
          <div role="group" aria-label="Bộ lọc đang áp dụng" className="flex flex-wrap items-center gap-2 text-sm">
            <span className="text-muted">Đang lọc ({activeFilterCount}):</span>
            {filters.state !== "all" && (
              <TagLink
                href={adminPaymentRequestsHref({ state: "all", q: filters.q, sort: filters.sort })}
                aria-label={`Bỏ lọc trạng thái ${PAYMENT_REQUEST_STATE_LABELS[filters.state]}`}
              >
                <span>Trạng thái: {PAYMENT_REQUEST_STATE_LABELS[filters.state]}</span>
                <CloseIcon width={16} height={16} className="shrink-0" />
              </TagLink>
            )}
            {filters.q.length > 0 && (
              <TagLink
                href={adminPaymentRequestsHref({ state: filters.state, q: "", sort: filters.sort })}
                aria-label="Bỏ từ khóa tìm kiếm"
              >
                <span>Từ khóa: {filters.q}</span>
                <CloseIcon width={16} height={16} className="shrink-0" />
              </TagLink>
            )}
            {filters.sort !== "outcome_desc" && (
              <TagLink
                href={adminPaymentRequestsHref({ state: filters.state, q: filters.q, sort: "outcome_desc" })}
                aria-label={`Đặt lại sắp xếp ${PAYMENT_REQUEST_SORT_LABELS[filters.sort]}`}
              >
                <span>Sắp xếp: {PAYMENT_REQUEST_SORT_LABELS[filters.sort]}</span>
                <CloseIcon width={16} height={16} className="shrink-0" />
              </TagLink>
            )}
            <Link href={resetHref} className="inline-flex min-h-11 items-center link">
              Xóa bộ lọc
            </Link>
          </div>
        )}
      </section>

      <AdminSection
        id="campaigns"
        title="Dự án đã đạt mục tiêu"
        count={
          hasFilters
            ? `${COUNT.format(filteredItems.length)} / ${COUNT.format(summary.totalCampaigns)}`
            : summary.totalCampaigns
        }
      >
        {summary.totalCampaigns === 0 ? (
          <EmptyState title="Chưa có dự án ủng hộ nào đạt mục tiêu.">
            Dự án đạt mục tiêu sẽ hiện ở đây để tạm dừng yêu cầu thanh toán khi cần.
          </EmptyState>
        ) : filteredItems.length === 0 ? (
          <EmptyState
            title="Không có dự án nào khớp bộ lọc hiện tại."
            action={
              <ButtonLink href={resetHref} variant="secondary" size="sm">
                Xóa bộ lọc
              </ButtonLink>
            }
          >
            Thử đổi trạng thái, xóa từ khóa tìm kiếm hoặc đặt lại bộ lọc để xem toàn bộ danh sách dự án đã đạt mục tiêu.
          </EmptyState>
        ) : (
          <ItemList>
            {filteredItems.map((item) => (
              <PaymentRequestCampaignCard key={item.id} item={item} />
            ))}
          </ItemList>
        )}
      </AdminSection>
    </div>
  )
}
