import type { Metadata } from "next"
import Link from "next/link"
import { notFound, redirect } from "next/navigation"

import { StatusBadge, TypeBadge } from "@/components/badges"
import { Badge, type BadgeTone } from "@/components/ui/Badge"
import { buttonClass, ButtonLink } from "@/components/ui/Button"
import { Callout } from "@/components/ui/Callout"
import { EmptyState } from "@/components/ui/EmptyState"
import { Field } from "@/components/ui/Field"
import { ChevronDownIcon, CloseIcon, DownloadIcon } from "@/components/ui/icons"
import { InfoTip } from "@/components/ui/InfoTip"
import { TagLink } from "@/components/ui/Tag"
import {
  ADMIN_COMPLIANCE_SCAN_LIMIT,
  adminComplianceExportFilename,
  adminComplianceExportHref,
  adminComplianceHref,
  applyAdminComplianceFilters,
  COMPLIANCE_RISK_FILTER_LABELS,
  COMPLIANCE_RISK_LABELS,
  COMPLIANCE_RISK_LEVEL_LABELS,
  COMPLIANCE_SORT_LABELS,
  COMPLIANCE_SORTS,
  COMPLIANCE_STATUS_FILTERS,
  COMPLIANCE_STATUS_LABELS,
  COMPLIANCE_TYPE_FILTERS,
  COMPLIANCE_TYPE_LABELS,
  countActiveAdminComplianceFilters,
  fetchAdminComplianceRadar,
  hasActiveAdminComplianceFilters,
  isFinanceStaffStrict,
  isModerationStaffStrict,
  paginateComplianceItems,
  parseAdminComplianceFilters,
  STALE_STATEMENT_DAYS,
  type AdminComplianceItem,
  type AdminComplianceRadar,
  type ComplianceRiskCode,
  type ComplianceRiskFilter,
  type ComplianceRiskLevel,
} from "@/lib/admin-compliance"
import { requireSession } from "@/lib/auth/session"
import { formatDate, formatVnd } from "@/lib/format"
import { isNavigableOrganizerHandle, organizerProfileHref } from "@/lib/organizer-handle"
import { dbAs } from "@/lib/supabase"
import { isSessionRejected } from "@/server/contributions"

import { AdminPage, AdminSection, DataTable } from "../_components/ui"
import { PrintComplianceButton } from "./PrintComplianceButton"

export const metadata: Metadata = {
  title: "Giám sát tuân thủ NĐ 93",
  robots: { index: false, follow: false },
}

const COUNT = new Intl.NumberFormat("vi-VN")

/**
 * Route-scoped A4 portrait print stylesheet for `/admin/compliance`
 * (DOS/Give#1327). Kept static and local inside `[data-admin-compliance-root]`
 * so `globals.css` stays untouched, unmounts cleanly on navigation, enforces A4
 * portrait margins and dark-on-white ink, hides the `AdminLayout` sidebar,
 * risk-filter chrome, pagination, and quick-action table column in print,
 * repeats `thead` across multi-page tables without trapping `<table>` or `<ul>`
 * in `break-inside: avoid`, and keeps KPI cards and individual rows intact.
 */
const ADMIN_COMPLIANCE_A4_PRINT_CSS = [
  "@page { size: A4 portrait; margin: 14mm 12mm 16mm 12mm; }",
  "@media print {",
  "  [data-admin-compliance-root] {",
  "    background: #ffffff !important;",
  "    color: #111318 !important;",
  "    -webkit-print-color-adjust: exact;",
  "    print-color-adjust: exact;",
  "  }",
  "  .container-page:has([data-admin-compliance-root]) {",
  "    display: block !important;",
  "    max-width: none !important;",
  "    padding-inline: 0 !important;",
  "    padding-block: 0 !important;",
  "  }",
  "  .container-page:has([data-admin-compliance-root]) > div:not(:has([data-admin-compliance-root])) {",
  "    display: none !important;",
  "  }",
  "  .container-page:has([data-admin-compliance-root]) > div:has([data-admin-compliance-root]) {",
  "    margin-top: 0 !important;",
  "    width: 100% !important;",
  "  }",
  "  [data-admin-compliance-root] form,",
  "  [data-admin-compliance-root] nav,",
  '  [data-admin-compliance-root] [data-compliance-disclosure="filters"],',
  '  [data-admin-compliance-root] [aria-label="Lọc nhanh theo loại rủi ro"],',
  '  [data-admin-compliance-root] [aria-label="Bộ lọc đang áp dụng"],',
  "  [data-admin-compliance-root] table th:last-child,",
  "  [data-admin-compliance-root] table td:last-child {",
  "    display: none !important;",
  "  }",
  "  [data-admin-compliance-root] .overflow-x-auto,",
  '  [data-admin-compliance-root] [data-slot="table-container"] {',
  "    overflow: visible !important;",
  "    break-inside: auto !important;",
  "    page-break-inside: auto !important;",
  "  }",
  "  [data-admin-compliance-root] ul,",
  "  [data-admin-compliance-root] table {",
  "    break-inside: auto !important;",
  "    page-break-inside: auto !important;",
  "  }",
  "  [data-admin-compliance-root] table {",
  "    min-width: 0 !important;",
  "    width: 100% !important;",
  "  }",
  "  [data-admin-compliance-root] th,",
  "  [data-admin-compliance-root] td {",
  "    min-width: 0 !important;",
  "  }",
  "  [data-admin-compliance-root] thead {",
  "    display: table-header-group;",
  "  }",
  "  [data-admin-compliance-root] tfoot {",
  "    display: table-footer-group;",
  "  }",
  "  [data-admin-compliance-root] h1,",
  "  [data-admin-compliance-root] h2,",
  "  [data-admin-compliance-root] h3 {",
  "    break-after: avoid;",
  "    page-break-after: avoid;",
  "  }",
  '  [data-admin-compliance-root] section[aria-label="Tổng quan rủi ro tuân thủ"] dl > div,',
  "  [data-admin-compliance-root] tr {",
  "    break-inside: avoid;",
  "    page-break-inside: avoid;",
  "  }",
  "}",
].join("\n")

const RISK_LEVEL_TONES: Record<ComplianceRiskLevel, BadgeTone> = {
  high: "danger",
  medium: "warning",
  clean: "brand",
}

const RISK_PILL_ORDER: readonly Exclude<ComplianceRiskFilter, "all">[] = [
  "at_risk",
  "unexplained_out",
  "refund_owed",
  "payments_stopped",
  "stale_statement",
  "missing_impact_report",
  "clean",
]

function riskPillCount(radar: AdminComplianceRadar, filter: Exclude<ComplianceRiskFilter, "all">): number {
  const { summary } = radar
  switch (filter) {
    case "at_risk":
      return summary.atRiskCampaignCount
    case "unexplained_out":
      return summary.unexplainedCampaignCount
    case "refund_owed":
      return summary.refundOwedCampaignCount
    case "payments_stopped":
      return summary.paymentsStoppedCampaignCount
    case "stale_statement":
      return summary.staleStatementCampaignCount
    case "missing_impact_report":
      return summary.missingImpactReportCampaignCount
    case "clean":
      return summary.cleanCampaignCount
  }
}

function riskFlagDetail(item: AdminComplianceItem, code: ComplianceRiskCode): string {
  switch (code) {
    case "unexplained_out":
      return item.unexplainedOutCount > 0
        ? `${COMPLIANCE_RISK_LABELS.unexplained_out} (${COUNT.format(item.unexplainedOutCount)} GD)`
        : COMPLIANCE_RISK_LABELS.unexplained_out
    case "refund_owed":
      return item.refundOwedVnd !== null
        ? `${COMPLIANCE_RISK_LABELS.refund_owed} (${formatVnd(item.refundOwedVnd)})`
        : `${COMPLIANCE_RISK_LABELS.refund_owed} (${item.asset})`
    case "payments_stopped":
      return item.paymentsStoppedAt
        ? `${COMPLIANCE_RISK_LABELS.payments_stopped} (${formatDate(item.paymentsStoppedAt)})`
        : COMPLIANCE_RISK_LABELS.payments_stopped
    case "stale_statement":
      return item.statementFreshness === "never"
        ? "Chưa tải sao kê ngân hàng"
        : `Sao kê quá hạn ${COUNT.format(item.statementAgeDays ?? 0)} ngày`
    case "missing_impact_report":
      return COMPLIANCE_RISK_LABELS.missing_impact_report
  }
}

/**
 * Finance/Admin Decree 93/2021 Financial Risk Radar (`/admin/compliance`,
 * DOS/Give#445).
 *
 * Strictly caller-authenticated `dbAs(session.accessToken)` ONLY (ZERO
 * `dbService()`), strictly gated on `FINANCE_ROLES` (`404` otherwise, before
 * any campaign/ledger read), fail-closed on DB/RPC errors, zero-PII, honest
 * VND-only totals, and 50-row/page `PGRST103`-safe pagination.
 */
export default async function AdminCompliancePage({
  searchParams,
}: {
  searchParams?: Promise<Record<string, string | string[] | undefined>>
} = {}) {
  const filters = parseAdminComplianceFilters(searchParams ? await searchParams : {})
  const returnPath = adminComplianceHref(filters)
  const session = await requireSession(returnPath)
  const db = dbAs(session.accessToken)

  let allowed = false
  try {
    allowed = await isFinanceStaffStrict(db)
  } catch (error) {
    if (isSessionRejected(error)) {
      redirect(`/auth/login?return_path=${encodeURIComponent(returnPath)}`)
    }
    throw error
  }
  if (!allowed) notFound()

  let radar: AdminComplianceRadar
  let canManagePaymentRequests = false
  try {
    ;[radar, canManagePaymentRequests] = await Promise.all([fetchAdminComplianceRadar(db), isModerationStaffStrict(db)])
  } catch (error) {
    if (isSessionRejected(error)) {
      redirect(`/auth/login?return_path=${encodeURIComponent(returnPath)}`)
    }
    throw error
  }

  const filteredItems = applyAdminComplianceFilters(radar.items, filters)
  const pageSlice = paginateComplianceItems(filteredItems, filters.page)
  const hasFilters = hasActiveAdminComplianceFilters(filters)
  const activeFilterCount = countActiveAdminComplianceFilters(filters)
  const resetHref = adminComplianceHref()
  const exportHref = adminComplianceExportHref(filters)
  const exportFilename = adminComplianceExportFilename(filters)

  const showPagination = !pageSlice.isOutOfRange && pageSlice.rows.length > 0 && pageSlice.totalPages > 1
  const prevHref =
    showPagination && pageSlice.page > 1 ? adminComplianceHref({ ...filters, page: pageSlice.page - 1 }) : null
  const nextHref =
    showPagination && pageSlice.page < pageSlice.totalPages
      ? adminComplianceHref({ ...filters, page: pageSlice.page + 1 })
      : null

  const rangeStart = pageSlice.rows.length > 0 ? (pageSlice.page - 1) * pageSlice.pageSize + 1 : 0
  const rangeEnd = rangeStart > 0 ? rangeStart + pageSlice.rows.length - 1 : 0
  const { summary } = radar
  const formKey = [filters.risk, filters.type, filters.status, filters.sort].join("\0")
  const secondaryFilterCount = [filters.type !== "all", filters.status !== "all", filters.sort !== "risk"].filter(
    Boolean
  ).length
  const hasSecondaryFilters = secondaryFilterCount > 0
  const printFilterParts = [
    filters.risk !== "all" ? `Rủi ro: ${COMPLIANCE_RISK_FILTER_LABELS[filters.risk]}` : null,
    filters.type !== "all" ? `Loại: ${COMPLIANCE_TYPE_LABELS[filters.type]}` : null,
    filters.status !== "all" ? `Trạng thái: ${COMPLIANCE_STATUS_LABELS[filters.status]}` : null,
  ].filter((part): part is string => part !== null)
  const printSortPart = filters.sort !== "risk" ? `Sắp xếp: ${COMPLIANCE_SORT_LABELS[filters.sort]}` : null
  const printSummaryText = [
    activeFilterCount > 0 ? `Đang lọc (${COUNT.format(activeFilterCount)}): ${printFilterParts.join(" · ")}` : null,
    printSortPart,
  ]
    .filter((part): part is string => part !== null)
    .join(" · ")

  return (
    <div data-admin-compliance-root="" className="min-w-0 space-y-12 print:space-y-6">
      <style data-admin-compliance-print-css="">{ADMIN_COMPLIANCE_A4_PRINT_CSS}</style>
      <AdminPage
        title="Giám sát tuân thủ Nghị định 93"
        action={
          <>
            <PrintComplianceButton />
            <a
              href={exportHref}
              download={exportFilename}
              className={buttonClass({ variant: "secondary", size: "sm", className: "min-h-11 print:hidden" })}
            >
              <DownloadIcon aria-hidden />
              <span>{hasFilters ? "Tải CSV theo bộ lọc" : "Tải CSV rủi ro"}</span>
            </a>
          </>
        }
        intro={
          <div className="flex items-start gap-2">
            <p className="min-w-0 flex-1">
              Ra-đa phát hiện sớm 5 nhóm rủi ro tài chính và minh bạch theo tinh thần Nghị định 93/2021/NĐ-CP.
            </p>
            <InfoTip
              id="admin-compliance-rules-info"
              label="Quy định giám sát tuân thủ Nghị định 93 và tệp CSV không chứa dữ liệu cá nhân"
              className="mt-0.5 shrink-0"
            >
              Hệ thống rà soát 5 nhóm rủi ro: khoản chi chưa giải trình, hoàn tiền còn nợ trên dự án, yêu cầu thanh toán
              bị tạm dừng, sao kê quá hạn trên {STALE_STATEMENT_DAYS} ngày hoặc chưa tải, và chiến dịch đã kết thúc chưa
              đăng báo cáo tổng kết. Tệp CSV xuất ra hoàn toàn không chứa dữ liệu cá nhân (zero-PII).
            </InfoTip>
          </div>
        }
      >
        {radar.isTruncated && (
          <Callout
            tone="warning"
            title={`Danh sách đã chạm giới hạn quét ${COUNT.format(ADMIN_COMPLIANCE_SCAN_LIMIT)} chiến dịch công khai`}
          >
            <p className="text-sm">
              Hệ thống đang quét tối đa {COUNT.format(radar.limit)} chiến dịch công khai đầu tiên theo mã định danh. Các
              tổng số KPI và tệp CSV phản ánh đúng tập đã quét này.
            </p>
          </Callout>
        )}

        {summary.excludedNonVndCampaignCount > 0 && (
          <Callout tone="info">
            <p className="text-sm">
              Có {COUNT.format(summary.excludedNonVndCampaignCount)} chiến dịch không dùng đơn vị VND được loại khỏi các
              tổng tiền VND để tránh cộng gộp khác tiền tệ; các chiến dịch này vẫn hiển thị và gắn cờ rủi ro trong bảng
              bên dưới.
            </p>
          </Callout>
        )}

        <section aria-label="Tổng quan rủi ro tuân thủ" className="min-w-0">
          <dl className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4 [&>*]:min-w-0">
            <div className="card p-4 sm:p-6">
              <dt className="text-sm text-muted">Chiến dịch cần chú ý</dt>
              <dd className="mt-2 text-figure text-fg tabular-nums">
                {COUNT.format(summary.atRiskCampaignCount)}
                <span className="text-base font-normal text-muted">
                  {" "}
                  / {COUNT.format(summary.scannedCampaignCount)}
                </span>
              </dd>
              <p className="mt-2 text-sm text-muted tabular-nums">
                {COUNT.format(summary.highRiskCampaignCount)} rủi ro cao ·{" "}
                {COUNT.format(summary.mediumRiskCampaignCount)} cần bổ sung
              </p>
            </div>

            <div className="card p-4 sm:p-6">
              <dt className="text-sm text-muted">Tiền ra chưa giải trình (VND)</dt>
              <dd className="mt-2 text-figure text-fg tabular-nums">{formatVnd(summary.totalUnexplainedOutVnd)}</dd>
              <p className="mt-2 text-sm text-muted tabular-nums">
                {COUNT.format(summary.unexplainedCampaignCount)} chiến dịch ·{" "}
                {COUNT.format(summary.totalUnexplainedOutCount)} giao dịch
              </p>
            </div>

            <div className="card p-4 sm:p-6">
              <dt className="text-sm text-muted">Hoàn tiền còn nợ (VND)</dt>
              <dd className="mt-2 text-figure text-fg tabular-nums">{formatVnd(summary.totalRefundOwedVnd)}</dd>
              <p className="mt-2 text-sm text-muted tabular-nums">
                {COUNT.format(summary.refundOwedCampaignCount)} chiến dịch ·{" "}
                {COUNT.format(summary.paymentsStoppedCampaignCount)} tạm dừng thanh toán
              </p>
            </div>

            <div className="card p-4 sm:p-6">
              <dt className="text-sm text-muted">Sao kê quá hạn &amp; báo cáo</dt>
              <dd className="mt-2 text-figure text-fg tabular-nums">
                {COUNT.format(summary.staleStatementCampaignCount)}
              </dd>
              <p className="mt-2 text-sm text-muted tabular-nums">
                Sao kê &gt;{STALE_STATEMENT_DAYS} ngày / chưa tải (
                {COUNT.format(summary.neverImportedStatementCampaignCount)} chưa tải) ·{" "}
                {COUNT.format(summary.missingImpactReportCampaignCount)} thiếu báo cáo tổng kết
              </p>
            </div>
          </dl>
        </section>

        <section aria-label="Bộ lọc giám sát tuân thủ" className="min-w-0 space-y-6 print:hidden">
          <div role="group" aria-label="Lọc nhanh theo loại rủi ro" className="flex flex-wrap items-center gap-2">
            <TagLink href={resetHref} current={!hasFilters}>
              Tất cả ({COUNT.format(summary.scannedCampaignCount)})
            </TagLink>
            {RISK_PILL_ORDER.map((riskKey) => {
              const count = riskPillCount(radar, riskKey)
              const active = filters.risk === riskKey
              const href = adminComplianceHref({
                risk: active ? "all" : riskKey,
                type: filters.type,
                status: filters.status,
                sort: filters.sort,
                page: 1,
              })
              return (
                <TagLink key={riskKey} href={href} current={active}>
                  {COMPLIANCE_RISK_FILTER_LABELS[riskKey]} ({COUNT.format(count)})
                </TagLink>
              )
            })}
          </div>

          <details
            open={hasSecondaryFilters || undefined}
            className="group/filters rounded-md border border-border bg-surface p-4 sm:p-6 print:hidden"
            data-compliance-disclosure="filters"
          >
            <summary className="inline-flex min-h-11 cursor-pointer list-none items-center gap-2 rounded text-base font-semibold text-fg underline-offset-[0.2em] hover:text-primary hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary [&::-webkit-details-marker]:hidden">
              <ChevronDownIcon
                width={20}
                height={20}
                className="shrink-0 -rotate-90 transition-transform duration-150 group-open/filters:rotate-0 motion-reduce:transition-none"
              />
              <span>Bộ lọc nâng cao &amp; sắp xếp</span>
              {secondaryFilterCount > 0 && (
                <Badge tone="brand" className="tabular-nums">
                  {COUNT.format(secondaryFilterCount)}
                </Badge>
              )}
            </summary>

            <form
              key={formKey}
              method="get"
              action="/admin/compliance"
              className="mt-4 space-y-6 border-t border-border pt-4"
            >
              {filters.risk !== "all" && <input type="hidden" name="risk" value={filters.risk} />}

              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 [&>*]:min-w-0">
                <Field htmlFor="compliance-type" label="Loại chiến dịch">
                  <select id="compliance-type" name="type" className="field" defaultValue={filters.type}>
                    {COMPLIANCE_TYPE_FILTERS.map((typeOption) => (
                      <option key={typeOption} value={typeOption}>
                        {COMPLIANCE_TYPE_LABELS[typeOption]}
                      </option>
                    ))}
                  </select>
                </Field>

                <Field htmlFor="compliance-status" label="Trạng thái">
                  <select id="compliance-status" name="status" className="field" defaultValue={filters.status}>
                    {COMPLIANCE_STATUS_FILTERS.map((statusOption) => (
                      <option key={statusOption} value={statusOption}>
                        {COMPLIANCE_STATUS_LABELS[statusOption]}
                      </option>
                    ))}
                  </select>
                </Field>

                <Field htmlFor="compliance-sort" label="Sắp xếp">
                  <select id="compliance-sort" name="sort" className="field" defaultValue={filters.sort}>
                    {COMPLIANCE_SORTS.map((sortOption) => (
                      <option key={sortOption} value={sortOption}>
                        {COMPLIANCE_SORT_LABELS[sortOption]}
                      </option>
                    ))}
                  </select>
                </Field>
              </div>

              <div className="flex flex-wrap items-center gap-3">
                <button type="submit" className={buttonClass({ variant: "primary", size: "sm" })}>
                  Áp dụng bộ lọc
                </button>
                {(hasFilters || filters.sort !== "risk") && (
                  <ButtonLink href={resetHref} variant="secondary" size="sm">
                    Xóa bộ lọc
                  </ButtonLink>
                )}
              </div>
            </form>
          </details>

          {activeFilterCount > 0 && (
            <div
              role="group"
              aria-label="Bộ lọc đang áp dụng"
              className="flex flex-wrap items-center gap-2 text-sm print:hidden"
            >
              <span className="text-muted">Đang lọc ({activeFilterCount}):</span>
              {filters.risk !== "all" && (
                <TagLink
                  href={adminComplianceHref({
                    risk: "all",
                    type: filters.type,
                    status: filters.status,
                    sort: filters.sort,
                    page: 1,
                  })}
                  aria-label={`Bỏ lọc rủi ro ${COMPLIANCE_RISK_FILTER_LABELS[filters.risk]}`}
                >
                  <span>Rủi ro: {COMPLIANCE_RISK_FILTER_LABELS[filters.risk]}</span>
                  <CloseIcon width={16} height={16} className="shrink-0" />
                </TagLink>
              )}
              {filters.type !== "all" && (
                <TagLink
                  href={adminComplianceHref({
                    risk: filters.risk,
                    type: "all",
                    status: filters.status,
                    sort: filters.sort,
                    page: 1,
                  })}
                  aria-label={`Bỏ lọc loại ${COMPLIANCE_TYPE_LABELS[filters.type]}`}
                >
                  <span>Loại: {COMPLIANCE_TYPE_LABELS[filters.type]}</span>
                  <CloseIcon width={16} height={16} className="shrink-0" />
                </TagLink>
              )}
              {filters.status !== "all" && (
                <TagLink
                  href={adminComplianceHref({
                    risk: filters.risk,
                    type: filters.type,
                    status: "all",
                    sort: filters.sort,
                    page: 1,
                  })}
                  aria-label={`Bỏ lọc trạng thái ${COMPLIANCE_STATUS_LABELS[filters.status]}`}
                >
                  <span>Trạng thái: {COMPLIANCE_STATUS_LABELS[filters.status]}</span>
                  <CloseIcon width={16} height={16} className="shrink-0" />
                </TagLink>
              )}
              <Link href={resetHref} className="inline-flex min-h-11 items-center link">
                Xóa bộ lọc
              </Link>
            </div>
          )}
        </section>

        {printSummaryText !== "" && (
          <p data-print-active-filters="" className="hidden text-sm break-words text-muted tabular-nums print:block">
            {printSummaryText}
          </p>
        )}

        <AdminSection
          id="campaigns"
          title="Danh sách chiến dịch giám sát"
          count={
            hasFilters
              ? `${COUNT.format(pageSlice.total)} / ${COUNT.format(summary.scannedCampaignCount)}`
              : summary.scannedCampaignCount
          }
          lead={
            pageSlice.rows.length > 0
              ? `Đang hiển thị chiến dịch ${COUNT.format(rangeStart)}–${COUNT.format(rangeEnd)} trên tổng số ${COUNT.format(pageSlice.total)} chiến dịch phù hợp.`
              : undefined
          }
        >
          {summary.scannedCampaignCount === 0 ? (
            <EmptyState title="Chưa có chiến dịch công khai nào để giám sát.">
              Khi có chiến dịch đang gây quỹ hoặc đã kết thúc, bảng ra-đa tuân thủ sẽ tự động tổng hợp tại đây.
            </EmptyState>
          ) : pageSlice.isOutOfRange ? (
            <EmptyState
              title={`Trang ${COUNT.format(pageSlice.page)} không có chiến dịch nào.`}
              action={
                <ButtonLink
                  href={adminComplianceHref({ ...filters, page: pageSlice.totalPages })}
                  variant="secondary"
                  className="print:hidden"
                >
                  Về trang {COUNT.format(pageSlice.totalPages)}
                </ButtonLink>
              }
            >
              Danh sách hiện có {COUNT.format(pageSlice.totalPages)} trang ({COUNT.format(pageSlice.total)} chiến dịch).
            </EmptyState>
          ) : pageSlice.rows.length === 0 ? (
            <EmptyState
              title="Không có chiến dịch nào khớp bộ lọc hiện tại."
              action={
                <ButtonLink href={resetHref} variant="secondary" size="sm" className="print:hidden">
                  Xóa bộ lọc
                </ButtonLink>
              }
            >
              Thử đổi nhóm rủi ro, loại chiến dịch hoặc trạng thái để mở rộng danh sách.
            </EmptyState>
          ) : (
            <div className="space-y-6">
              <DataTable
                label="Bảng giám sát rủi ro tuân thủ Nghị định 93"
                head={[
                  "Chiến dịch & tổ chức",
                  "Cảnh báo NĐ 93",
                  "Thu / Chi chưa giải trình",
                  "Hoàn tiền & sao kê",
                  "Thao tác nhanh",
                ]}
              >
                {pageSlice.rows.map((item) => (
                  <tr key={item.id}>
                    <td className="min-w-56 px-4 py-3">
                      <div className="space-y-2">
                        <Link
                          href={item.campaignPath}
                          className="font-semibold break-words text-fg hover:text-primary hover:underline"
                        >
                          {item.title}
                        </Link>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <TypeBadge type={item.type} />
                          <StatusBadge status={item.status} />
                        </div>
                        <p className="text-sm break-words text-muted">
                          {item.organizerDisplayName ? (
                            isNavigableOrganizerHandle(item.organizerHandle) ? (
                              <Link href={organizerProfileHref(item.organizerHandle)} className="link">
                                {item.organizerDisplayName}
                              </Link>
                            ) : (
                              item.organizerDisplayName
                            )
                          ) : (
                            "Chưa rõ người tổ chức"
                          )}
                        </p>
                      </div>
                    </td>

                    <td className="min-w-52 px-4 py-3">
                      <div className="min-w-0 space-y-2">
                        <Badge tone={RISK_LEVEL_TONES[item.riskLevel]} wrap>
                          {COMPLIANCE_RISK_LEVEL_LABELS[item.riskLevel]}
                        </Badge>
                        {item.risks.length > 0 ? (
                          <ul className="space-y-1 text-sm text-fg">
                            {item.risks.map((code) => (
                              <li key={code}>• {riskFlagDetail(item, code)}</li>
                            ))}
                          </ul>
                        ) : (
                          <p className="text-sm text-muted">Không có cảnh báo tuân thủ</p>
                        )}
                      </div>
                    </td>

                    <td className="min-w-48 px-4 py-3 tabular-nums">
                      {item.isVnd ? (
                        <div className="space-y-1">
                          <p className="text-fg">Thu: {formatVnd(item.verifiedInflowVnd ?? 0)}</p>
                          <p className={item.hasUnexplainedOut ? "font-semibold text-danger" : "text-muted"}>
                            Chưa giải trình: {formatVnd(item.unexplainedOutVnd ?? 0)}
                            {item.unexplainedOutCount > 0 ? ` (${COUNT.format(item.unexplainedOutCount)} GD)` : ""}
                          </p>
                          {item.disbursementsExplainedPercent !== null && (
                            <p className="text-muted">Giải trình chi: {item.disbursementsExplainedPercent}%</p>
                          )}
                        </div>
                      ) : (
                        <div className="space-y-1">
                          <p className="text-muted">Ngoài VND ({item.asset})</p>
                          {item.unexplainedOutCount > 0 && (
                            <p className="font-semibold text-danger">
                              {COUNT.format(item.unexplainedOutCount)} GD chưa giải trình
                            </p>
                          )}
                        </div>
                      )}
                    </td>

                    <td className="min-w-48 px-4 py-3 tabular-nums">
                      <div className="space-y-1">
                        {item.hasRefundOwed ? (
                          <p className="font-semibold text-danger">
                            Nợ hoàn: {item.refundOwedVnd !== null ? formatVnd(item.refundOwedVnd) : `(${item.asset})`}
                          </p>
                        ) : (
                          <p className="text-muted">Không nợ hoàn tiền</p>
                        )}
                        <p
                          className={item.risks.includes("stale_statement") ? "font-medium text-warning" : "text-muted"}
                        >
                          {item.lastStatementAt
                            ? `Sao kê: ${formatDate(item.lastStatementAt)} (${COUNT.format(item.statementAgeDays ?? 0)} ngày)`
                            : "Chưa tải sao kê"}
                        </p>
                        {(item.status === "closed" || item.status === "succeeded") && (
                          <p className={item.hasImpactReport ? "text-muted" : "font-medium text-warning"}>
                            {item.hasImpactReport ? "Đã đăng báo cáo tổng kết" : "Chưa có báo cáo tổng kết"}
                          </p>
                        )}
                      </div>
                    </td>

                    <td className="px-4 py-3 whitespace-nowrap">
                      <div className="flex flex-col items-start gap-1.5">
                        {(item.hasUnexplainedOut || item.hasRefundOwed) && (
                          <Link href={item.refundAdminPath} className="link">
                            Xử lý hoàn / giải trình
                          </Link>
                        )}
                        {item.hasUnexplainedOut ? (
                          <Link href={item.unexplainedStatementPath} className="link">
                            Sao kê chưa giải trình
                          </Link>
                        ) : (
                          <Link href={item.statementPath} className="link">
                            Xem sao kê
                          </Link>
                        )}
                        <Link href={item.reportPath} className="link">
                          Hồ sơ NĐ 93
                        </Link>
                        {item.paymentsStoppedAt && canManagePaymentRequests && (
                          <Link href="/admin/payment-requests" className="link">
                            Yêu cầu thanh toán
                          </Link>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </DataTable>

              {showPagination && (
                <>
                  <nav
                    aria-label="Phân trang giám sát tuân thủ"
                    className="flex flex-wrap items-center justify-between gap-4 print:hidden"
                  >
                    <p className="text-sm text-muted tabular-nums">
                      Trang {COUNT.format(pageSlice.page)} / {COUNT.format(pageSlice.totalPages)} ·{" "}
                      {COUNT.format(pageSlice.total)} chiến dịch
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
                  <p
                    data-admin-compliance-print-range=""
                    className="hidden text-sm text-muted tabular-nums print:block"
                  >
                    Trang {COUNT.format(pageSlice.page)} / {COUNT.format(pageSlice.totalPages)} ·{" "}
                    {COUNT.format(pageSlice.total)} chiến dịch
                  </p>
                </>
              )}
            </div>
          )}
        </AdminSection>
      </AdminPage>
    </div>
  )
}
