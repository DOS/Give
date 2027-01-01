import type { Metadata } from "next"
import { notFound, redirect } from "next/navigation"

import { listStatusEventsByCampaign, type CampaignStatusEvent } from "@/components/campaign/StatusHistory"
import { buttonClass } from "@/components/ui/Button"
import { DownloadIcon } from "@/components/ui/icons"
import { InfoTip } from "@/components/ui/InfoTip"
import { TabNav } from "@/components/ui/Tabs"
import {
  ADMIN_REPORTS_REASON_FILTER_LABELS,
  ADMIN_REPORTS_SORT_LABELS,
  ADMIN_REPORTS_TRIAGE_LABELS,
  adminReportsExportFilename,
  adminReportsExportHref,
  adminReportsHref,
  fetchAdminReportsWorkbench,
  filterAndSortUnresolvedReports,
  filterResolvedReports,
  hasActiveAdminReportsFilters,
  isReportsModerationStaffStrict,
  paginateAdminReports,
  parseAdminReportsFilters,
  type AdminReportsWorkbenchData,
} from "@/lib/admin-reports-workbench"
import { requireSession } from "@/lib/auth/session"
import { maskPrintableCampaignQuery } from "@/lib/print-query-mask"
import { dbAs } from "@/lib/supabase"
import { isSessionRejected } from "@/server/contributions"

import { AdminPage } from "../_components/ui"
import { AdminReportsWorkbench } from "./AdminReportsWorkbench"
import { PrintReportsButton } from "./PrintReportsButton"

const COUNT = new Intl.NumberFormat("vi-VN")

export const metadata: Metadata = {
  title: "Báo cáo chiến dịch",
  robots: { index: false, follow: false },
}

/**
 * Route-scoped A4 portrait print stylesheet for `/admin/reports`
 * (DOS/Give#1360). Kept static and local inside `[data-admin-reports-root]` so
 * `globals.css` stays untouched, unmounts cleanly on navigation, enforces A4
 * portrait margins and dark-on-white ink, hides the `AdminLayout` sidebar,
 * report type tabs, filter/sort controls, pagination, cross-link action
 * buttons, and moderation mutation forms in print, preserves four-eyes warning
 * callouts and status history, keeps repeating `thead`/`tfoot` and multi-page
 * pagination rules intact, and avoids splitting headings, KPI cards, or
 * individual report cards across pages.
 */
const ADMIN_REPORTS_A4_PRINT_CSS = [
  "@page { size: A4 portrait; margin: 14mm 12mm 16mm 12mm; }",
  "@media print {",
  "  [data-admin-reports-root] {",
  "    background: #ffffff !important;",
  "    color: #111318 !important;",
  "    -webkit-print-color-adjust: exact;",
  "    print-color-adjust: exact;",
  "  }",
  "  .container-page:has([data-admin-reports-root]) {",
  "    display: block !important;",
  "    max-width: none !important;",
  "    padding-inline: 0 !important;",
  "    padding-block: 0 !important;",
  "  }",
  "  .container-page:has([data-admin-reports-root]) > div:not(:has([data-admin-reports-root])) {",
  "    display: none !important;",
  "  }",
  "  .container-page:has([data-admin-reports-root]) > div:has([data-admin-reports-root]) {",
  "    margin-top: 0 !important;",
  "    width: 100% !important;",
  "  }",
  "  [data-admin-reports-root] form,",
  "  [data-admin-reports-root] nav,",
  '  [data-admin-reports-root] section[aria-label="Bộ lọc và sắp xếp báo cáo chiến dịch"],',
  "  [data-admin-reports-root] [data-report-action],",
  "  [data-admin-reports-root] div:has(> [data-report-action]),",
  '  [data-admin-reports-root] div:has(> a[href^="/admin/ai-screening"]),',
  '  [data-admin-reports-root] a[href^="/admin/ai-screening"],',
  '  [data-admin-reports-root] a[href^="/chien-dich/"],',
  '  [data-admin-reports-root] section[aria-labelledby="unresolved"] a[href="/admin/reports"],',
  '  [data-admin-reports-root] section[aria-labelledby="resolved"] a[href="/admin/reports"] {',
  "    display: none !important;",
  "  }",
  "  [data-admin-reports-root] .overflow-x-auto,",
  '  [data-admin-reports-root] [data-slot="table-container"] {',
  "    overflow: visible !important;",
  "    break-inside: auto !important;",
  "    page-break-inside: auto !important;",
  "  }",
  "  [data-admin-reports-root] ul,",
  "  [data-admin-reports-root] ol,",
  "  [data-admin-reports-root] table {",
  "    break-inside: auto !important;",
  "    page-break-inside: auto !important;",
  "  }",
  "  [data-admin-reports-root] table {",
  "    min-width: 0 !important;",
  "    width: 100% !important;",
  "  }",
  "  [data-admin-reports-root] th,",
  "  [data-admin-reports-root] td {",
  "    min-width: 0 !important;",
  "    max-width: none !important;",
  "  }",
  "  [data-admin-reports-root] thead {",
  "    display: table-header-group;",
  "  }",
  "  [data-admin-reports-root] tfoot {",
  "    display: table-footer-group;",
  "  }",
  "  [data-admin-reports-root] h1,",
  "  [data-admin-reports-root] h2,",
  "  [data-admin-reports-root] h3 {",
  "    break-after: avoid;",
  "    page-break-after: avoid;",
  "  }",
  '  [data-admin-reports-root] section[aria-label="Tổng quan báo cáo chiến dịch"] dl > div,',
  "  [data-admin-reports-root] ul > li,",
  "  [data-admin-reports-root] ol > li,",
  "  [data-admin-reports-root] tr {",
  "    break-inside: avoid;",
  "    page-break-inside: avoid;",
  "  }",
  "}",
].join("\n")

/**
 * Admin Trust & Safety Campaign Reports Moderation Workbench 2.0
 * (`/admin/reports`, DOS/Give#98 + DOS/Give#480).
 *
 * Security & privacy invariants:
 * - Strictly caller-authenticated `dbAs(session.accessToken)` ONLY (ZERO `dbService()`).
 * - Strict `MODERATION_ROLES` (`moderator`, `admin`) RBAC checked BEFORE any
 *   report/campaign query (`notFound()` otherwise, including finance-only staff).
 * - Expired/invalid JWTs (`isSessionRejected` / `PGRST301`/`PGRST303`) cleanly
 *   redirect to `/auth/login?return_path=...`; unexpected DB errors fail closed
 *   to `error.tsx` (never fabricating `0` counts).
 * - Preserves reporter anonymity: never queries or renders reporter IDs, emails,
 *   or identities.
 * - Preserves all existing `moderateCampaignReports` forms, four-eyes `own`
 *   guard, `StatusHistory`, and `TabNav` to comments & wishes queues.
 */
export default async function AdminReportsPage({
  searchParams,
}: {
  searchParams?: Promise<Record<string, string | string[] | undefined>>
} = {}) {
  const filters = parseAdminReportsFilters(searchParams ? await searchParams : {})
  const returnPath = adminReportsHref(filters)
  const session = await requireSession(returnPath)
  const db = dbAs(session.accessToken)

  let allowed = false
  try {
    allowed = await isReportsModerationStaffStrict(db)
  } catch (error) {
    if (isSessionRejected(error)) {
      redirect(`/auth/login?return_path=${encodeURIComponent(returnPath)}`)
    }
    throw error
  }
  if (!allowed) notFound()

  let workbench: AdminReportsWorkbenchData
  try {
    workbench = await fetchAdminReportsWorkbench(db)
  } catch (error) {
    if (isSessionRejected(error)) {
      redirect(`/auth/login?return_path=${encodeURIComponent(returnPath)}`)
    }
    throw error
  }

  const filteredUnresolved = filterAndSortUnresolvedReports(workbench.unresolved, filters)
  const pageSlice = paginateAdminReports(filteredUnresolved, filters.page)
  if (pageSlice.isOutOfRange) {
    redirect(adminReportsHref({ ...filters, page: pageSlice.totalPages }))
  }

  const filteredResolved = filterResolvedReports(workbench.resolved, filters)
  const statusEventsByCampaign = await listStatusEventsByCampaign(
    db,
    pageSlice.rows.map((item) => item.campaign_id)
  ).catch(() => new Map<string, CampaignStatusEvent[]>())

  const hasFilters = hasActiveAdminReportsFilters(filters)
  const exportHref = adminReportsExportHref(filters)
  const exportFilename = adminReportsExportFilename(filters)
  const maskedQ = filters.q ? maskPrintableCampaignQuery(filters.q).trim() : ""
  const printFilterParts = [
    filters.triage !== "all" ? `Nhóm: ${ADMIN_REPORTS_TRIAGE_LABELS[filters.triage]}` : null,
    filters.reason !== "all" ? `Lý do: ${ADMIN_REPORTS_REASON_FILTER_LABELS[filters.reason]}` : null,
    maskedQ ? `Từ khóa: “${maskedQ}”` : null,
  ].filter((part): part is string => part !== null)
  const printSortPart = filters.sort !== "oldest" ? `Sắp xếp: ${ADMIN_REPORTS_SORT_LABELS[filters.sort]}` : null
  const printSummaryText = [
    printFilterParts.length > 0
      ? `Đang lọc (${COUNT.format(printFilterParts.length)}): ${printFilterParts.join(" · ")}`
      : null,
    printSortPart,
  ]
    .filter((part): part is string => part !== null)
    .join(" · ")

  return (
    <div data-admin-reports-root="" className="min-w-0">
      <style data-admin-reports-print-css="">{ADMIN_REPORTS_A4_PRINT_CSS}</style>
      <AdminPage
        title="Báo cáo chiến dịch"
        action={
          <>
            <PrintReportsButton />
            <a
              href={exportHref}
              download={exportFilename}
              className={buttonClass({ variant: "secondary", size: "sm", className: "min-h-11 print:hidden" })}
            >
              <DownloadIcon aria-hidden />
              <span>{hasFilters ? "Tải CSV theo bộ lọc" : "Tải CSV báo cáo"}</span>
            </a>
          </>
        }
        intro={
          <div className="flex items-start gap-2">
            <p className="min-w-0 flex-1">
              Xem xét báo cáo chiến dịch công khai và chọn một quyết định áp dụng cho toàn bộ báo cáo chưa chốt của
              chiến dịch đó.
            </p>
            <InfoTip
              id="admin-reports-rules-info"
              label="Quy định xử lý báo cáo chiến dịch và nhật ký kiểm toán"
              className="mt-0.5 shrink-0 print:hidden"
            >
              Bạn có thể hỏi người tổ chức (người tổ chức chỉ nhận câu hỏi trong mục Thông báo, không biết ai báo cáo
              hay nội dung gốc người báo cáo viết), bác bỏ nếu không có vi phạm, tạm dừng chiến dịch đang gây quỹ, hoặc
              tạm dừng yêu cầu thanh toán của dự án có quà tặng đã đạt mục tiêu. Mọi quyết định đều ghi vào nhật ký kiểm
              toán.
            </InfoTip>
          </div>
        }
      >
        <TabNav
          label="Loại báo cáo"
          className="print:hidden"
          items={[
            { href: "/admin/reports", label: "Báo cáo chiến dịch", current: true },
            { href: "/admin/reports/comments", label: "Báo cáo bình luận", current: false },
            { href: "/admin/reports/wishes", label: "Báo cáo lời chúc", current: false },
          ]}
        />

        {printSummaryText !== "" && (
          <p data-print-active-filters="" className="hidden text-sm break-words text-muted tabular-nums print:block">
            {printSummaryText}
          </p>
        )}

        {pageSlice.totalPages > 1 && (
          <p data-admin-reports-print-range="" className="hidden text-sm text-muted tabular-nums print:block">
            Trang {COUNT.format(pageSlice.page)} / {COUNT.format(pageSlice.totalPages)} ·{" "}
            {COUNT.format(pageSlice.totalItems)} chiến dịch chờ xử lý
          </p>
        )}

        <AdminReportsWorkbench
          workbench={workbench}
          filters={filters}
          pageSlice={pageSlice}
          filteredResolved={filteredResolved}
          selfId={session.user.id}
          statusEventsByCampaign={statusEventsByCampaign}
        />
      </AdminPage>
    </div>
  )
}
