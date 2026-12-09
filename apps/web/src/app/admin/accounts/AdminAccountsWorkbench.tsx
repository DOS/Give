import Link from "next/link"

import { buttonClass, ButtonLink } from "@/components/ui/Button"
import { EmptyState } from "@/components/ui/EmptyState"
import { Field } from "@/components/ui/Field"
import { CloseIcon } from "@/components/ui/icons"
import { TagLink } from "@/components/ui/Tag"
import {
  ADMIN_ACCOUNTS_KIND_FILTER_LABELS,
  ADMIN_ACCOUNTS_KIND_FILTERS,
  ADMIN_ACCOUNTS_MAX_QUERY_LENGTH,
  ADMIN_ACCOUNTS_SORT_LABELS,
  ADMIN_ACCOUNTS_SORTS,
  ADMIN_ACCOUNTS_STATUS_FILTER_LABELS,
  ADMIN_ACCOUNTS_STATUS_FILTERS,
  adminAccountsHref,
  countActiveAdminAccountsFilters,
  hasActiveAdminAccountsFilters,
  type AdminAccountsFilters,
  type AdminAccountsStatusFilter,
  type AdminAccountsSummary,
  type AdminAccountsWorkbenchData,
  type AdminAccountWorkbenchItem,
} from "@/lib/admin-accounts-workbench"

import { AdminSection, ItemList } from "../_components/ui"
import { AccountGovernanceCard } from "./AccountGovernanceCard"

const COUNT = new Intl.NumberFormat("vi-VN")

function statusFilterCount(summary: AdminAccountsSummary, status: AdminAccountsStatusFilter): number {
  switch (status) {
    case "all":
      return summary.totalCount
    case "pending":
      return summary.pendingCount
    case "ready":
      return summary.readyToVerifyCount
    case "blocked":
      return summary.blockedPendingCount
    case "verified":
      return summary.verifiedCount
    case "rejected":
      return summary.rejectedCount
    case "disabled":
      return summary.disabledCount
  }
}

/**
 * Admin Receiving-Account Verification & Governance Workbench 2.0 body
 * (`/admin/accounts`, DOS/Give#466).
 */
export function AdminAccountsWorkbench({
  workbench,
  filteredItems,
  filters,
}: {
  workbench: AdminAccountsWorkbenchData
  filteredItems: readonly AdminAccountWorkbenchItem[]
  filters: AdminAccountsFilters
}) {
  const { summary } = workbench
  const hasFilters = hasActiveAdminAccountsFilters(filters)
  const activeFilterCount = countActiveAdminAccountsFilters(filters)
  const resetHref = adminAccountsHref()

  const reviewedTotal = summary.verifiedCount + summary.rejectedCount + summary.disabledCount
  const pendingFiltered = filteredItems.filter((item) => item.isPending)
  const reviewedFiltered = filteredItems.filter((item) => !item.isPending)

  const pendingOnlyFilter = filters.status === "pending" || filters.status === "ready" || filters.status === "blocked"
  const reviewedOnlyFilter =
    filters.status === "verified" || filters.status === "rejected" || filters.status === "disabled"

  const formKey = [filters.status, filters.kind, filters.q, filters.sort].join("\0")

  return (
    <div className="space-y-12">
      <section aria-label="Tổng quan xác minh tài khoản nhận" className="min-w-0">
        <dl className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4 [&>*]:min-w-0">
          <div className="card p-4 sm:p-6">
            <dt className="text-sm text-muted">Chờ xác minh</dt>
            <dd className="mt-2 text-figure text-fg tabular-nums">{COUNT.format(summary.pendingCount)}</dd>
            <p className="mt-2 text-sm text-muted tabular-nums">
              {summary.oldestPendingWaitDays !== null
                ? `Chờ lâu nhất: ${COUNT.format(summary.oldestPendingWaitDays)} ngày`
                : "Chưa có tài khoản chờ"}
            </p>
          </div>

          <div className="card p-4 sm:p-6">
            <dt className="text-sm text-muted">Sẵn sàng xác minh</dt>
            <dd className="mt-2 text-figure text-fg tabular-nums">{COUNT.format(summary.readyToVerifyCount)}</dd>
            <p className="mt-2 text-sm text-muted">Đủ điều kiện kiểm tra &amp; xác minh ngay</p>
          </div>

          <div className="card p-4 sm:p-6">
            <dt className="text-sm text-muted">Bị chặn / kiểm tra bốn mắt</dt>
            <dd className="mt-2 text-figure text-fg tabular-nums">{COUNT.format(summary.blockedPendingCount)}</dd>
            <p className="mt-2 text-sm text-muted tabular-nums">
              {COUNT.format(summary.blockedPendingCount)} bị chặn hồ sơ/tên · {COUNT.format(summary.selfOwnedCount)} tự
              sở hữu
            </p>
          </div>

          <div className="card p-4 sm:p-6">
            <dt className="text-sm text-muted">Đã xử lý gần đây</dt>
            <dd className="mt-2 text-figure text-fg tabular-nums">{COUNT.format(reviewedTotal)}</dd>
            <p className="mt-2 text-sm text-muted tabular-nums">
              {COUNT.format(summary.verifiedCount)} xác minh · {COUNT.format(summary.rejectedCount)} từ chối ·{" "}
              {COUNT.format(summary.disabledCount)} khóa
            </p>
          </div>
        </dl>
      </section>

      <section aria-label="Bộ lọc và tìm kiếm tài khoản nhận" className="min-w-0 space-y-6">
        <div role="group" aria-label="Lọc nhanh theo trạng thái xác minh" className="flex flex-wrap items-center gap-2">
          {ADMIN_ACCOUNTS_STATUS_FILTERS.map((statusKey) => {
            const active = statusKey === "all" ? !hasFilters : filters.status === statusKey
            const href =
              statusKey === "all"
                ? resetHref
                : adminAccountsHref({
                    status: filters.status === statusKey ? "all" : statusKey,
                    kind: filters.kind,
                    q: filters.q,
                    sort: filters.sort,
                  })
            return (
              <TagLink key={statusKey} href={href} current={active}>
                {ADMIN_ACCOUNTS_STATUS_FILTER_LABELS[statusKey]} ({COUNT.format(statusFilterCount(summary, statusKey))})
              </TagLink>
            )
          })}
        </div>

        <form
          key={formKey}
          method="get"
          action="/admin/accounts"
          className="space-y-6 rounded-md bg-surface p-4 sm:p-6"
        >
          {filters.status !== "all" && <input type="hidden" name="status" value={filters.status} />}

          <div className="grid gap-4 sm:grid-cols-3 [&>*]:min-w-0">
            <Field htmlFor="accounts-search" label="Tìm kiếm">
              <input
                id="accounts-search"
                type="search"
                name="q"
                className="field"
                defaultValue={filters.q}
                maxLength={ADMIN_ACCOUNTS_MAX_QUERY_LENGTH}
                placeholder="Ngân hàng, BIN, số TK, tên chủ TK, người tổ chức, chiến dịch…"
              />
            </Field>

            <Field htmlFor="accounts-kind" label="Loại tài khoản">
              <select id="accounts-kind" name="kind" className="field" defaultValue={filters.kind}>
                {ADMIN_ACCOUNTS_KIND_FILTERS.map((kindOption) => (
                  <option key={kindOption} value={kindOption}>
                    {ADMIN_ACCOUNTS_KIND_FILTER_LABELS[kindOption]}
                  </option>
                ))}
              </select>
            </Field>

            <Field htmlFor="accounts-sort" label="Sắp xếp">
              <select id="accounts-sort" name="sort" className="field" defaultValue={filters.sort}>
                {ADMIN_ACCOUNTS_SORTS.map((sortOption) => (
                  <option key={sortOption} value={sortOption}>
                    {ADMIN_ACCOUNTS_SORT_LABELS[sortOption]}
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
                href={adminAccountsHref({
                  status: "all",
                  kind: filters.kind,
                  q: filters.q,
                  sort: filters.sort,
                })}
                aria-label={`Bỏ lọc trạng thái ${ADMIN_ACCOUNTS_STATUS_FILTER_LABELS[filters.status]}`}
              >
                <span>Trạng thái: {ADMIN_ACCOUNTS_STATUS_FILTER_LABELS[filters.status]}</span>
                <CloseIcon width={16} height={16} className="shrink-0" />
              </TagLink>
            )}
            {filters.kind !== "all" && (
              <TagLink
                href={adminAccountsHref({
                  status: filters.status,
                  kind: "all",
                  q: filters.q,
                  sort: filters.sort,
                })}
                aria-label={`Bỏ lọc loại ${ADMIN_ACCOUNTS_KIND_FILTER_LABELS[filters.kind]}`}
              >
                <span>Loại: {ADMIN_ACCOUNTS_KIND_FILTER_LABELS[filters.kind]}</span>
                <CloseIcon width={16} height={16} className="shrink-0" />
              </TagLink>
            )}
            {filters.q !== "" && (
              <TagLink
                href={adminAccountsHref({
                  status: filters.status,
                  kind: filters.kind,
                  q: "",
                  sort: filters.sort,
                })}
                aria-label="Bỏ từ khóa tìm kiếm"
              >
                <span>Tìm: “{filters.q}”</span>
                <CloseIcon width={16} height={16} className="shrink-0" />
              </TagLink>
            )}
            {filters.sort !== "oldest" && (
              <TagLink
                href={adminAccountsHref({
                  status: filters.status,
                  kind: filters.kind,
                  q: filters.q,
                  sort: "oldest",
                })}
                aria-label={`Bỏ sắp xếp ${ADMIN_ACCOUNTS_SORT_LABELS[filters.sort]}`}
              >
                <span>Sắp xếp: {ADMIN_ACCOUNTS_SORT_LABELS[filters.sort]}</span>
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
            title="Không có tài khoản nào khớp bộ lọc hiện tại."
            action={
              <ButtonLink href={resetHref} variant="secondary" size="sm">
                Xóa bộ lọc
              </ButtonLink>
            }
          >
            Thử đổi trạng thái, loại tài khoản hoặc từ khóa tìm kiếm để xem thêm tài khoản nhận.
          </EmptyState>
        </AdminSection>
      ) : (
        <>
          {!reviewedOnlyFilter && (
            <AdminSection
              id="pending"
              title={
                filters.status === "ready"
                  ? "Chờ xác minh · Sẵn sàng"
                  : filters.status === "blocked"
                    ? "Chờ xác minh · Bị chặn"
                    : "Chờ xác minh"
              }
              count={
                hasFilters
                  ? `${COUNT.format(pendingFiltered.length)} / ${COUNT.format(summary.pendingCount)}`
                  : summary.pendingCount
              }
            >
              {pendingFiltered.length === 0 ? (
                <EmptyState title="Không có tài khoản nào chờ xác minh.">
                  Tài khoản người tổ chức khai báo sẽ hiện ở đây cho tới khi được xác minh hoặc từ chối.
                </EmptyState>
              ) : (
                <ItemList>
                  {pendingFiltered.map((item) => (
                    <AccountGovernanceCard key={item.account.id} item={item} />
                  ))}
                </ItemList>
              )}
            </AdminSection>
          )}

          {!pendingOnlyFilter && (
            <AdminSection
              id="reviewed"
              title="Đã xử lý gần đây"
              count={
                hasFilters ? `${COUNT.format(reviewedFiltered.length)} / ${COUNT.format(reviewedTotal)}` : reviewedTotal
              }
            >
              {reviewedFiltered.length === 0 ? (
                <EmptyState title="Chưa có tài khoản nào được xử lý." />
              ) : (
                <ItemList>
                  {reviewedFiltered.map((item) => (
                    <AccountGovernanceCard key={item.account.id} item={item} />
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
