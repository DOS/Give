import Link from "next/link"

import { buttonClass, ButtonLink } from "@/components/ui/Button"
import { Callout } from "@/components/ui/Callout"
import { EmptyState } from "@/components/ui/EmptyState"
import { Field } from "@/components/ui/Field"
import { ChevronDownIcon, CloseIcon } from "@/components/ui/icons"
import { TagLink } from "@/components/ui/Tag"
import {
  ADMIN_EVIDENCE_SCAN_LIMIT,
  adminEvidenceHref,
  countActiveAdminEvidenceFilters,
  DECREE_13_PII_CHECKLIST,
  EVIDENCE_KIND_FILTER_LABELS,
  EVIDENCE_KIND_FILTERS,
  EVIDENCE_STATUS_FILTER_LABELS,
  EVIDENCE_STATUSES,
  hasActiveAdminEvidenceFilters,
  type AdminEvidenceFilters,
  type AdminEvidencePageSlice,
  type AdminEvidenceWorkbenchData,
  type EvidenceModerationStatus,
} from "@/lib/admin-evidence-workbench"

import { AdminSection, ItemList } from "../_components/ui"
import { EvidenceTriageCard } from "./EvidenceTriageCard"

const COUNT = new Intl.NumberFormat("vi-VN")

function statusCount(workbench: AdminEvidenceWorkbenchData, status: EvidenceModerationStatus): number {
  switch (status) {
    case "reported":
      return workbench.summary.reportedEvidenceCount
    case "hidden":
      return workbench.summary.hiddenEvidenceCount
    case "active":
      return workbench.summary.activeEvidenceCount
  }
}

/**
 * Admin Disbursement Evidence & Decree 13/2023 PII Moderation Command Center
 * presentation body (DOS/Give#456).
 */
export function AdminEvidenceWorkbench({
  workbench,
  filters,
  pageSlice,
}: {
  workbench: AdminEvidenceWorkbenchData
  filters: AdminEvidenceFilters
  pageSlice: AdminEvidencePageSlice
}) {
  const { summary } = workbench
  const hasFilters = hasActiveAdminEvidenceFilters(filters)
  const activeFilterCount = countActiveAdminEvidenceFilters(filters)
  const resetHref = adminEvidenceHref()

  const selectedCampaign = filters.campaign
    ? (workbench.campaigns.find((c) => c.id === filters.campaign) ?? null)
    : null

  const showPagination = !pageSlice.isOutOfRange && pageSlice.rows.length > 0 && pageSlice.totalPages > 1
  const prevHref =
    showPagination && pageSlice.page > 1 ? adminEvidenceHref({ ...filters, page: pageSlice.page - 1 }) : null
  const nextHref =
    showPagination && pageSlice.page < pageSlice.totalPages
      ? adminEvidenceHref({ ...filters, page: pageSlice.page + 1 })
      : null

  const rangeStart = pageSlice.rows.length > 0 ? (pageSlice.page - 1) * pageSlice.pageSize + 1 : 0
  const rangeEnd = rangeStart > 0 ? rangeStart + pageSlice.rows.length - 1 : 0
  const formKey = [filters.status, filters.kind, filters.campaign ?? ""].join("\0")

  return (
    <div className="space-y-12">
      {workbench.isTruncated && (
        <Callout
          tone="warning"
          title={`Danh sách đã chạm giới hạn quét ${COUNT.format(ADMIN_EVIDENCE_SCAN_LIMIT)} ảnh chứng từ`}
        >
          <p className="text-sm">
            Hệ thống đang quét tối đa {COUNT.format(workbench.limit)} bản ghi ưu tiên ảnh đang bị báo cáo và đang ẩn
            trước. Các chỉ số KPI và tệp CSV phản ánh đúng tập đã quét này.
          </p>
        </Callout>
      )}

      <details className="group/pii-checklist rounded-md bg-surface px-4 py-3" data-evidence-checklist="decree-13">
        <summary className="inline-flex min-h-11 cursor-pointer list-none items-center gap-2 rounded text-base font-semibold text-fg underline-offset-[0.2em] hover:text-primary hover:underline [&::-webkit-details-marker]:hidden">
          <ChevronDownIcon
            width={20}
            height={20}
            className="shrink-0 -rotate-90 transition-transform duration-150 group-open/pii-checklist:rotate-0 motion-reduce:transition-none"
          />
          <span>Danh mục kiểm tra che dữ liệu cá nhân (Nghị định 13/2023/NĐ-CP)</span>
        </summary>
        <ul className="mt-3 grid gap-2 border-t border-border pt-3 text-sm sm:grid-cols-2">
          {DECREE_13_PII_CHECKLIST.map((entry) => (
            <li key={entry.id} className="min-w-0">
              <strong className="font-semibold text-fg">{entry.label}:</strong> {entry.detail}
            </li>
          ))}
        </ul>
      </details>

      <section aria-label="Tổng quan kiểm duyệt ảnh chứng từ" className="min-w-0">
        <dl className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4 [&>*]:min-w-0">
          <div className="card p-4 sm:p-6">
            <dt className="text-sm text-muted">Tổng ảnh trong tập quét</dt>
            <dd className="mt-2 text-figure text-fg tabular-nums">{COUNT.format(summary.totalEvidenceCount)}</dd>
            <p className="mt-2 text-sm text-muted tabular-nums">
              {COUNT.format(summary.invoiceCount)} hóa đơn · {COUNT.format(summary.receiptCount)} biên nhận ·{" "}
              {COUNT.format(summary.photoCount)} ảnh
            </p>
          </div>

          <div className="card p-4 sm:p-6">
            <dt className="text-sm text-muted">Báo cáo đang mở</dt>
            <dd className="mt-2 text-figure text-fg tabular-nums">{COUNT.format(summary.openReportsCount)}</dd>
            <p className="mt-2 text-sm text-muted tabular-nums">
              Trên {COUNT.format(summary.reportedEvidenceCount)} ảnh chờ xem xét
            </p>
          </div>

          <div className="card p-4 sm:p-6">
            <dt className="text-sm text-muted">Đang ẩn (lộ PII / vi phạm)</dt>
            <dd className="mt-2 text-figure text-fg tabular-nums">{COUNT.format(summary.hiddenEvidenceCount)}</dd>
            <p className="mt-2 text-sm text-muted">Đã gỡ khỏi sao kê công khai, chờ bản đã che</p>
          </div>

          <div className="card p-4 sm:p-6">
            <dt className="text-sm text-muted">Đang hiển thị công khai</dt>
            <dd className="mt-2 text-figure text-fg tabular-nums">{COUNT.format(summary.activeEvidenceCount)}</dd>
            <p className="mt-2 text-sm text-muted">Không có báo cáo mở và đang công khai</p>
          </div>
        </dl>
      </section>

      <section aria-label="Bộ lọc kiểm duyệt ảnh chứng từ" className="min-w-0 space-y-6">
        <div
          role="group"
          aria-label="Lọc nhanh theo trạng thái kiểm duyệt"
          className="flex flex-wrap items-center gap-2"
        >
          <TagLink href={resetHref} current={!hasFilters}>
            Tất cả ({COUNT.format(summary.totalEvidenceCount)})
          </TagLink>
          {EVIDENCE_STATUSES.map((statusKey) => {
            const active = filters.status === statusKey
            const href = adminEvidenceHref({
              status: active ? "all" : statusKey,
              kind: filters.kind,
              campaign: filters.campaign,
              page: 1,
            })
            return (
              <TagLink key={statusKey} href={href} current={active}>
                {EVIDENCE_STATUS_FILTER_LABELS[statusKey]} ({COUNT.format(statusCount(workbench, statusKey))})
              </TagLink>
            )
          })}
        </div>

        <form
          key={formKey}
          method="get"
          action="/admin/evidence"
          className="space-y-6 rounded-md bg-surface p-4 sm:p-6"
        >
          {filters.status !== "all" && <input type="hidden" name="status" value={filters.status} />}

          <div className="grid gap-4 sm:grid-cols-2 [&>*]:min-w-0">
            <Field htmlFor="evidence-kind" label="Loại chứng từ">
              <select id="evidence-kind" name="kind" className="field" defaultValue={filters.kind}>
                {EVIDENCE_KIND_FILTERS.map((kindOption) => (
                  <option key={kindOption} value={kindOption}>
                    {EVIDENCE_KIND_FILTER_LABELS[kindOption]}
                  </option>
                ))}
              </select>
            </Field>

            <Field htmlFor="evidence-campaign" label="Chiến dịch">
              <select id="evidence-campaign" name="campaign" className="field" defaultValue={filters.campaign ?? ""}>
                <option value="">Tất cả chiến dịch ({COUNT.format(workbench.campaigns.length)})</option>
                {workbench.campaigns.map((campaign) => (
                  <option key={campaign.id} value={campaign.id}>
                    {campaign.title} ({COUNT.format(campaign.evidenceCount)} ảnh
                    {campaign.reportedCount > 0 ? ` · ${COUNT.format(campaign.reportedCount)} chờ duyệt` : ""})
                  </option>
                ))}
                {filters.campaign && !selectedCampaign && (
                  <option value={filters.campaign}>Chiến dịch đã chọn ({filters.campaign.slice(0, 8)}…)</option>
                )}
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
                href={adminEvidenceHref({
                  status: "all",
                  kind: filters.kind,
                  campaign: filters.campaign,
                  page: 1,
                })}
                aria-label={`Bỏ lọc trạng thái ${EVIDENCE_STATUS_FILTER_LABELS[filters.status]}`}
              >
                <span>Trạng thái: {EVIDENCE_STATUS_FILTER_LABELS[filters.status]}</span>
                <CloseIcon width={16} height={16} className="shrink-0" />
              </TagLink>
            )}
            {filters.kind !== "all" && (
              <TagLink
                href={adminEvidenceHref({
                  status: filters.status,
                  kind: "all",
                  campaign: filters.campaign,
                  page: 1,
                })}
                aria-label={`Bỏ lọc loại ${EVIDENCE_KIND_FILTER_LABELS[filters.kind]}`}
              >
                <span>Loại: {EVIDENCE_KIND_FILTER_LABELS[filters.kind]}</span>
                <CloseIcon width={16} height={16} className="shrink-0" />
              </TagLink>
            )}
            {filters.campaign !== null && (
              <TagLink
                href={adminEvidenceHref({
                  status: filters.status,
                  kind: filters.kind,
                  campaign: null,
                  page: 1,
                })}
                aria-label="Bỏ lọc chiến dịch"
              >
                <span>Chiến dịch: {selectedCampaign?.title ?? filters.campaign.slice(0, 8)}</span>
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
        id="evidence-queue"
        title="Hàng đợi kiểm duyệt ảnh chứng từ"
        count={
          hasFilters
            ? `${COUNT.format(pageSlice.total)} / ${COUNT.format(summary.totalEvidenceCount)}`
            : summary.totalEvidenceCount
        }
        lead={
          pageSlice.rows.length > 0
            ? `Đang hiển thị ảnh ${COUNT.format(rangeStart)}–${COUNT.format(rangeEnd)} trên tổng số ${COUNT.format(pageSlice.total)} ảnh phù hợp.`
            : undefined
        }
      >
        {summary.totalEvidenceCount === 0 ? (
          <EmptyState title="Chưa có ảnh chứng từ nào để kiểm duyệt.">
            Ảnh chứng từ khoản chi công khai hoặc bị người dùng báo cáo lộ thông tin cá nhân sẽ hiển thị tại đây.
          </EmptyState>
        ) : pageSlice.isOutOfRange ? (
          <EmptyState
            title={`Trang ${COUNT.format(pageSlice.page)} không có ảnh chứng từ nào.`}
            action={
              <ButtonLink href={adminEvidenceHref({ ...filters, page: pageSlice.totalPages })} variant="secondary">
                Về trang {COUNT.format(pageSlice.totalPages)}
              </ButtonLink>
            }
          >
            Danh sách hiện có {COUNT.format(pageSlice.totalPages)} trang ({COUNT.format(pageSlice.total)} ảnh chứng từ).
          </EmptyState>
        ) : pageSlice.rows.length === 0 ? (
          <EmptyState
            title="Không có ảnh chứng từ nào khớp bộ lọc hiện tại."
            action={
              <ButtonLink href={resetHref} variant="secondary" size="sm">
                Xóa bộ lọc
              </ButtonLink>
            }
          >
            Thử đổi trạng thái, loại chứng từ hoặc chiến dịch để mở rộng danh sách.
          </EmptyState>
        ) : (
          <div className="space-y-6">
            <ItemList>
              {pageSlice.rows.map((item) => (
                <EvidenceTriageCard key={item.evidenceId} item={item} />
              ))}
            </ItemList>

            {showPagination && (
              <nav
                aria-label="Phân trang kiểm duyệt chứng từ"
                className="flex flex-wrap items-center justify-between gap-4"
              >
                <p className="text-sm text-muted tabular-nums">
                  Trang {COUNT.format(pageSlice.page)} / {COUNT.format(pageSlice.totalPages)} ·{" "}
                  {COUNT.format(pageSlice.total)} ảnh chứng từ
                </p>
                <div className="flex flex-wrap items-center gap-3">
                  {prevHref ? (
                    <ButtonLink href={prevHref} variant="secondary" size="sm">
                      Trang trước
                    </ButtonLink>
                  ) : (
                    <span className="inline-flex h-9 items-center px-3 text-sm font-semibold text-muted">
                      Trang trước
                    </span>
                  )}
                  {nextHref ? (
                    <ButtonLink href={nextHref} variant="secondary" size="sm">
                      Trang sau
                    </ButtonLink>
                  ) : (
                    <span className="inline-flex h-9 items-center px-3 text-sm font-semibold text-muted">
                      Trang sau
                    </span>
                  )}
                </div>
              </nav>
            )}
          </div>
        )}
      </AdminSection>
    </div>
  )
}
