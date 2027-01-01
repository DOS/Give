import Link from "next/link"

import type { CampaignStatusEvent } from "@/components/campaign/StatusHistory"
import { buttonClass, ButtonLink } from "@/components/ui/Button"
import { EmptyState } from "@/components/ui/EmptyState"
import { Field } from "@/components/ui/Field"
import { CloseIcon } from "@/components/ui/icons"
import { TagLink } from "@/components/ui/Tag"
import {
  ADMIN_REPORTS_REASON_FILTER_LABELS,
  ADMIN_REPORTS_REASON_FILTERS,
  ADMIN_REPORTS_SEARCH_MAX,
  ADMIN_REPORTS_SORT_LABELS,
  ADMIN_REPORTS_SORTS,
  ADMIN_REPORTS_TRIAGE_LABELS,
  adminReportsHref,
  countActiveAdminReportsFilters,
  hasActiveAdminReportsFilters,
  type AdminReportResolvedItem,
  type AdminReportsFilters,
  type AdminReportsPageSlice,
  type AdminReportsSummary,
  type AdminReportsTriageFilter,
  type AdminReportsWorkbenchData,
} from "@/lib/admin-reports-workbench"

import { AdminSection, ItemList } from "../_components/ui"
import { ResolvedCampaignCard, UnresolvedCampaignCard } from "./CampaignReportCards"
import { ReportsMetricsSummary } from "./ReportsMetricsSummary"

const COUNT = new Intl.NumberFormat("vi-VN")

const TRIAGE_PILLS: readonly Exclude<AdminReportsTriageFilter, "all">[] = ["open", "awaiting", "enforcement"]

function triagePillCount(summary: AdminReportsSummary, triage: Exclude<AdminReportsTriageFilter, "all">): number {
  switch (triage) {
    case "open":
      return summary.openCampaignsCount
    case "awaiting":
      return summary.awaitingOnlyCampaignsCount
    case "enforcement":
      return summary.enforcementEligibleCount
  }
}

/**
 * Admin Trust & Safety Campaign Reports Moderation Workbench 2.0 body
 * (`/admin/reports`, DOS/Give#480).
 */
export function AdminReportsWorkbench({
  workbench,
  filters,
  pageSlice,
  filteredResolved,
  selfId,
  statusEventsByCampaign,
}: {
  workbench: AdminReportsWorkbenchData
  filters: AdminReportsFilters
  pageSlice: AdminReportsPageSlice
  filteredResolved: readonly AdminReportResolvedItem[]
  selfId: string
  statusEventsByCampaign: ReadonlyMap<string, CampaignStatusEvent[]>
}) {
  const { summary } = workbench
  const hasFilters = hasActiveAdminReportsFilters(filters)
  const activeFilterCount = countActiveAdminReportsFilters(filters)
  const hasResolvedFilters = filters.reason !== "all" || filters.q.length > 0
  const resetHref = adminReportsHref()
  const formKey = [filters.triage, filters.reason, filters.q, filters.sort].join("\0")

  const unresolvedBadgeCount = hasFilters
    ? `${COUNT.format(pageSlice.totalItems)} / ${COUNT.format(summary.unresolvedCampaignsCount)}`
    : summary.unresolvedCampaignsCount

  const resolvedBadgeCount = hasResolvedFilters
    ? `${COUNT.format(filteredResolved.length)} / ${COUNT.format(workbench.resolved.length)}`
    : !summary.isResolvedAtLimit
      ? workbench.resolved.length
      : `${workbench.resolved.length} chiến dịch gần nhất`

  return (
    <div className="space-y-12">
      <ReportsMetricsSummary summary={summary} isTruncated={workbench.isTruncated} limit={workbench.limit} />

      <section aria-label="Bộ lọc và sắp xếp báo cáo chiến dịch" className="min-w-0 space-y-6 print:hidden">
        <div role="group" aria-label="Lọc nhanh theo nhóm xử lý báo cáo" className="flex flex-wrap items-center gap-2">
          <TagLink href={resetHref} current={!hasFilters}>
            Tất cả ({COUNT.format(summary.loadedUnresolvedCampaignsCount)})
          </TagLink>
          {TRIAGE_PILLS.map((triageKey) => {
            const active = filters.triage === triageKey
            const href = adminReportsHref({
              triage: active ? "all" : triageKey,
              reason: filters.reason,
              q: filters.q,
              sort: filters.sort,
              page: 1,
            })
            return (
              <TagLink key={triageKey} href={href} current={active}>
                {ADMIN_REPORTS_TRIAGE_LABELS[triageKey]} ({COUNT.format(triagePillCount(summary, triageKey))})
              </TagLink>
            )
          })}
        </div>

        <form key={formKey} method="get" action="/admin/reports" className="space-y-6 rounded-md bg-surface p-4 sm:p-6">
          {filters.triage !== "all" && <input type="hidden" name="triage" value={filters.triage} />}

          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 [&>*]:min-w-0">
            <Field htmlFor="reports-search" label="Tìm kiếm">
              <input
                id="reports-search"
                type="search"
                name="q"
                className="field"
                defaultValue={filters.q}
                maxLength={ADMIN_REPORTS_SEARCH_MAX}
                placeholder="Tìm theo tên chiến dịch, slug, người tổ chức, lý do hoặc chi tiết..."
              />
            </Field>

            <Field htmlFor="reports-reason" label="Lý do báo cáo">
              <select id="reports-reason" name="reason" className="field" defaultValue={filters.reason}>
                {ADMIN_REPORTS_REASON_FILTERS.map((reasonOption) => (
                  <option key={reasonOption} value={reasonOption}>
                    {ADMIN_REPORTS_REASON_FILTER_LABELS[reasonOption]}
                  </option>
                ))}
              </select>
            </Field>

            <Field htmlFor="reports-sort" label="Sắp xếp theo">
              <select id="reports-sort" name="sort" className="field" defaultValue={filters.sort}>
                {ADMIN_REPORTS_SORTS.map((sortOption) => (
                  <option key={sortOption} value={sortOption}>
                    {ADMIN_REPORTS_SORT_LABELS[sortOption]}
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
            {filters.triage !== "all" && (
              <TagLink
                href={adminReportsHref({
                  triage: "all",
                  reason: filters.reason,
                  q: filters.q,
                  sort: filters.sort,
                  page: 1,
                })}
                aria-label={`Bỏ lọc nhóm ${ADMIN_REPORTS_TRIAGE_LABELS[filters.triage]}`}
              >
                <span>Nhóm: {ADMIN_REPORTS_TRIAGE_LABELS[filters.triage]}</span>
                <CloseIcon width={16} height={16} className="shrink-0" />
              </TagLink>
            )}
            {filters.reason !== "all" && (
              <TagLink
                href={adminReportsHref({
                  triage: filters.triage,
                  reason: "all",
                  q: filters.q,
                  sort: filters.sort,
                  page: 1,
                })}
                aria-label={`Bỏ lọc lý do ${ADMIN_REPORTS_REASON_FILTER_LABELS[filters.reason]}`}
              >
                <span>Lý do: {ADMIN_REPORTS_REASON_FILTER_LABELS[filters.reason]}</span>
                <CloseIcon width={16} height={16} className="shrink-0" />
              </TagLink>
            )}
            {filters.q.length > 0 && (
              <TagLink
                href={adminReportsHref({
                  triage: filters.triage,
                  reason: filters.reason,
                  q: "",
                  sort: filters.sort,
                  page: 1,
                })}
                aria-label="Bỏ từ khóa tìm kiếm"
              >
                <span>Từ khóa: {filters.q}</span>
                <CloseIcon width={16} height={16} className="shrink-0" />
              </TagLink>
            )}
            {filters.sort !== "oldest" && (
              <TagLink
                href={adminReportsHref({
                  triage: filters.triage,
                  reason: filters.reason,
                  q: filters.q,
                  sort: "oldest",
                  page: 1,
                })}
                aria-label={`Đặt lại sắp xếp ${ADMIN_REPORTS_SORT_LABELS[filters.sort]}`}
              >
                <span>Sắp xếp: {ADMIN_REPORTS_SORT_LABELS[filters.sort]}</span>
                <CloseIcon width={16} height={16} className="shrink-0" />
              </TagLink>
            )}
            <Link href={resetHref} className="inline-flex min-h-11 items-center link">
              Xóa bộ lọc
            </Link>
          </div>
        )}
      </section>

      <AdminSection id="unresolved" title="Chờ xử lý" count={unresolvedBadgeCount}>
        {summary.loadedUnresolvedCampaignsCount === 0 ? (
          <EmptyState title="Không có báo cáo chiến dịch nào chờ xử lý.">
            Chiến dịch bị người xem báo cáo sẽ hiện ở đây, ưu tiên các báo cáo mới gửi sớm nhất ở trên cùng.
          </EmptyState>
        ) : pageSlice.rows.length === 0 ? (
          <EmptyState
            title="Không có báo cáo chiến dịch nào khớp bộ lọc hiện tại."
            action={
              <ButtonLink href={resetHref} variant="secondary" size="sm">
                Xóa bộ lọc
              </ButtonLink>
            }
          >
            Thử đổi nhóm xử lý, lý do báo cáo, từ khóa tìm kiếm hoặc xóa bộ lọc để xem toàn bộ hàng đợi chờ xử lý.
          </EmptyState>
        ) : (
          <>
            <ItemList>
              {pageSlice.rows.map((item) => (
                <UnresolvedCampaignCard
                  key={item.campaign_id}
                  item={item}
                  selfId={selfId}
                  statusEvents={statusEventsByCampaign.get(item.campaign_id) ?? []}
                />
              ))}
            </ItemList>
            {pageSlice.totalPages > 1 && (
              <nav
                aria-label="Phân trang báo cáo chờ xử lý"
                className="flex flex-wrap items-center justify-between gap-4"
              >
                <p className="text-sm text-muted">
                  Trang {pageSlice.page} / {pageSlice.totalPages} ({pageSlice.totalItems} chiến dịch)
                </p>
                <div className="flex flex-wrap gap-2">
                  {pageSlice.page > 1 && (
                    <ButtonLink href={adminReportsHref({ ...filters, page: pageSlice.page - 1 })} variant="secondary">
                      Trang trước
                    </ButtonLink>
                  )}
                  {pageSlice.page < pageSlice.totalPages && (
                    <ButtonLink href={adminReportsHref({ ...filters, page: pageSlice.page + 1 })} variant="secondary">
                      Trang sau
                    </ButtonLink>
                  )}
                </div>
              </nav>
            )}
          </>
        )}
      </AdminSection>

      <AdminSection id="resolved" title="Đã xử lý gần đây" count={resolvedBadgeCount}>
        {workbench.resolved.length === 0 ? (
          <EmptyState title="Chưa có báo cáo chiến dịch nào được xử lý." />
        ) : filteredResolved.length === 0 ? (
          <EmptyState
            title="Không có báo cáo đã xử lý nào khớp bộ lọc hiện tại."
            action={
              <ButtonLink href={resetHref} variant="secondary" size="sm">
                Xóa bộ lọc
              </ButtonLink>
            }
          />
        ) : (
          <ItemList>
            {filteredResolved.map((item) => (
              <ResolvedCampaignCard key={item.campaign_id} item={item} />
            ))}
          </ItemList>
        )}
      </AdminSection>
    </div>
  )
}
