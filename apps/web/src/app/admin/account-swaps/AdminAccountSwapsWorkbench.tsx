import Link from "next/link"

import { buttonClass, ButtonLink } from "@/components/ui/Button"
import { EmptyState } from "@/components/ui/EmptyState"
import { Field } from "@/components/ui/Field"
import { CloseIcon } from "@/components/ui/icons"
import { TagLink } from "@/components/ui/Tag"
import {
  ADMIN_ACCOUNT_SWAPS_SORT_LABELS,
  ADMIN_ACCOUNT_SWAPS_SORTS,
  ADMIN_ACCOUNT_SWAPS_STATUS_FILTER_LABELS,
  ADMIN_ACCOUNT_SWAPS_STATUS_FILTERS,
  ADMIN_SWAPS_MAX_QUERY_LENGTH,
  adminAccountSwapsHref,
  countActiveAdminAccountSwapsFilters,
  hasActiveAdminAccountSwapsFilters,
  type AdminAccountSwapsFilters,
  type AdminAccountSwapsStatusFilter,
  type AdminAccountSwapsSummary,
  type AdminAccountSwapsWorkbenchData,
  type AdminAccountSwapWorkbenchItem,
} from "@/lib/admin-swaps-workbench"

import { AdminSection, ItemList } from "../_components/ui"
import { SwapGovernanceCard } from "./SwapGovernanceCard"

const COUNT = new Intl.NumberFormat("vi-VN")

function statusFilterCount(summary: AdminAccountSwapsSummary, status: AdminAccountSwapsStatusFilter): number {
  switch (status) {
    case "all":
      return summary.totalCount
    case "pending":
      return summary.pendingCount
    case "ready":
      return summary.readyToApproveCount
    case "blocked":
      return summary.blockedPendingCount
    case "approved":
      return summary.approvedCount
    case "rejected":
      return summary.rejectedCount
    case "cancelled":
      return summary.cancelledCount
  }
}

/**
 * Admin Account-Swap Governance Workbench 2.0 body (`/admin/account-swaps`,
 * DOS/Give#479).
 */
export function AdminAccountSwapsWorkbench({
  workbench,
  filteredItems,
  filters,
}: {
  workbench: AdminAccountSwapsWorkbenchData
  filteredItems: readonly AdminAccountSwapWorkbenchItem[]
  filters: AdminAccountSwapsFilters
}) {
  const { summary } = workbench
  const hasFilters = hasActiveAdminAccountSwapsFilters(filters)
  const activeFilterCount = countActiveAdminAccountSwapsFilters(filters)
  const resetHref = adminAccountSwapsHref()

  const pendingFiltered = filteredItems.filter((item) => item.isPending)
  const decidedFiltered = filteredItems.filter((item) => !item.isPending)

  const pendingOnlyFilter = filters.status === "pending" || filters.status === "ready" || filters.status === "blocked"
  const decidedOnlyFilter =
    filters.status === "approved" || filters.status === "rejected" || filters.status === "cancelled"

  const formKey = [filters.status, filters.q, filters.sort].join("\0")

  return (
    <div className="space-y-12">
      <section aria-label="Tổng quan đổi tài khoản nhận" className="min-w-0">
        <dl className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4 [&>*]:min-w-0">
          <div className="card p-4 sm:p-6">
            <dt className="text-sm text-muted">Chờ tài chính duyệt</dt>
            <dd className="mt-2 text-figure text-fg tabular-nums">{COUNT.format(summary.pendingCount)}</dd>
            <p className="mt-2 text-sm text-muted tabular-nums">
              {summary.oldestPendingWaitDays !== null
                ? `Chờ lâu nhất: ${COUNT.format(summary.oldestPendingWaitDays)} ngày`
                : "Chưa có yêu cầu chờ"}
            </p>
          </div>

          <div className="card p-4 sm:p-6">
            <dt className="text-sm text-muted">Sẵn sàng duyệt</dt>
            <dd className="mt-2 text-figure text-fg tabular-nums">{COUNT.format(summary.readyToApproveCount)}</dd>
            <p className="mt-2 text-sm text-muted">Đủ điều kiện kiểm tra &amp; duyệt ngay</p>
          </div>

          <div className="card p-4 sm:p-6">
            <dt className="text-sm text-muted">Bị chặn / kiểm tra bốn mắt</dt>
            <dd className="mt-2 text-figure text-fg tabular-nums">{COUNT.format(summary.blockedPendingCount)}</dd>
            <p className="mt-2 text-sm text-muted tabular-nums">
              {COUNT.format(summary.blockedPendingCount)} bị chặn điều kiện ·{" "}
              {COUNT.format(summary.selfOwnedPendingCount)} tự sở hữu
            </p>
          </div>

          <div className="card p-4 sm:p-6">
            <dt className="text-sm text-muted">Đã xử lý gần đây</dt>
            <dd className="mt-2 text-figure text-fg tabular-nums">{COUNT.format(summary.decidedCount)}</dd>
            <p className="mt-2 text-sm text-muted tabular-nums">
              {COUNT.format(summary.approvedCount)} duyệt · {COUNT.format(summary.rejectedCount)} từ chối ·{" "}
              {COUNT.format(summary.cancelledCount)} rút
            </p>
          </div>
        </dl>
      </section>

      <section aria-label="Bộ lọc và tìm kiếm yêu cầu đổi tài khoản" className="min-w-0 space-y-6 print:hidden">
        <div
          role="group"
          aria-label="Lọc nhanh theo trạng thái đổi tài khoản"
          className="flex flex-wrap items-center gap-2"
        >
          {ADMIN_ACCOUNT_SWAPS_STATUS_FILTERS.map((statusKey) => {
            const active = statusKey === "all" ? !hasFilters : filters.status === statusKey
            const href =
              statusKey === "all"
                ? resetHref
                : adminAccountSwapsHref({
                    status: filters.status === statusKey ? "all" : statusKey,
                    q: filters.q,
                    sort: filters.sort,
                  })
            return (
              <TagLink key={statusKey} href={href} current={active}>
                {ADMIN_ACCOUNT_SWAPS_STATUS_FILTER_LABELS[statusKey]} (
                {COUNT.format(statusFilterCount(summary, statusKey))})
              </TagLink>
            )
          })}
        </div>

        <form
          key={formKey}
          method="get"
          action="/admin/account-swaps"
          className="space-y-6 rounded-md bg-surface p-4 sm:p-6"
        >
          {filters.status !== "all" && <input type="hidden" name="status" value={filters.status} />}

          <div className="grid gap-4 sm:grid-cols-2 [&>*]:min-w-0">
            <Field htmlFor="swaps-search" label="Tìm kiếm">
              <input
                id="swaps-search"
                type="search"
                name="q"
                className="field"
                defaultValue={filters.q}
                maxLength={ADMIN_SWAPS_MAX_QUERY_LENGTH}
                placeholder="Chiến dịch, người tổ chức, ngân hàng, số TK cũ/mới, lý do…"
              />
            </Field>

            <Field htmlFor="swaps-sort" label="Sắp xếp">
              <select id="swaps-sort" name="sort" className="field" defaultValue={filters.sort}>
                {ADMIN_ACCOUNT_SWAPS_SORTS.map((sortOption) => (
                  <option key={sortOption} value={sortOption}>
                    {ADMIN_ACCOUNT_SWAPS_SORT_LABELS[sortOption]}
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
            {filters.status !== "all" && (
              <TagLink
                href={adminAccountSwapsHref({ status: "all", q: filters.q, sort: filters.sort })}
                aria-label={`Bỏ lọc trạng thái ${ADMIN_ACCOUNT_SWAPS_STATUS_FILTER_LABELS[filters.status]}`}
              >
                <span>Trạng thái: {ADMIN_ACCOUNT_SWAPS_STATUS_FILTER_LABELS[filters.status]}</span>
                <CloseIcon width={16} height={16} className="shrink-0" />
              </TagLink>
            )}
            {filters.q !== "" && (
              <TagLink
                href={adminAccountSwapsHref({ status: filters.status, q: "", sort: filters.sort })}
                aria-label="Bỏ từ khóa tìm kiếm"
              >
                <span>Tìm: “{filters.q}”</span>
                <CloseIcon width={16} height={16} className="shrink-0" />
              </TagLink>
            )}
            {filters.sort !== "oldest" && (
              <TagLink
                href={adminAccountSwapsHref({ status: filters.status, q: filters.q, sort: "oldest" })}
                aria-label={`Bỏ sắp xếp ${ADMIN_ACCOUNT_SWAPS_SORT_LABELS[filters.sort]}`}
              >
                <span>Sắp xếp: {ADMIN_ACCOUNT_SWAPS_SORT_LABELS[filters.sort]}</span>
                <CloseIcon width={16} height={16} className="shrink-0" />
              </TagLink>
            )}
            <Link href={resetHref} className="inline-flex min-h-11 items-center link">
              Xóa bộ lọc
            </Link>
          </div>
        )}
      </section>

      {hasFilters && filteredItems.length === 0 ? (
        <AdminSection id="results" title="Kết quả lọc" count={`0 / ${COUNT.format(summary.totalCount)}`}>
          <EmptyState
            title="Không có yêu cầu đổi tài khoản nào khớp bộ lọc hiện tại."
            action={
              <ButtonLink href={resetHref} variant="secondary" size="sm">
                Xóa bộ lọc
              </ButtonLink>
            }
          >
            Thử đổi trạng thái hoặc từ khóa tìm kiếm để xem thêm yêu cầu đổi tài khoản.
          </EmptyState>
        </AdminSection>
      ) : (
        <>
          {!decidedOnlyFilter && (
            <AdminSection
              id="pending"
              title={
                filters.status === "ready"
                  ? "Chờ duyệt · Sẵn sàng"
                  : filters.status === "blocked"
                    ? "Chờ duyệt · Bị chặn"
                    : "Chờ duyệt"
              }
              count={
                hasFilters
                  ? `${COUNT.format(pendingFiltered.length)} / ${COUNT.format(summary.pendingCount)}`
                  : summary.pendingCount
              }
            >
              {pendingFiltered.length === 0 ? (
                <EmptyState title="Không có yêu cầu nào chờ duyệt.">
                  Yêu cầu đổi tài khoản của người tổ chức sẽ hiện ở đây.
                </EmptyState>
              ) : (
                <ItemList>
                  {pendingFiltered.map((item) => (
                    <SwapGovernanceCard key={item.swap.id} item={item} />
                  ))}
                </ItemList>
              )}
            </AdminSection>
          )}

          {!pendingOnlyFilter && (
            <AdminSection
              id="decided"
              title="Đã xử lý gần đây"
              count={
                hasFilters
                  ? `${COUNT.format(decidedFiltered.length)} / ${COUNT.format(summary.decidedCount)}`
                  : summary.decidedCount
              }
            >
              {decidedFiltered.length === 0 ? (
                <EmptyState title="Chưa có yêu cầu nào được xử lý." />
              ) : (
                <ItemList>
                  {decidedFiltered.map((item) => (
                    <SwapGovernanceCard key={item.swap.id} item={item} />
                  ))}
                </ItemList>
              )}
            </AdminSection>
          )}
        </>
      )}
    </div>
  )
}
