import type { Metadata } from "next"
import { notFound, redirect } from "next/navigation"

import { buttonClass } from "@/components/ui/Button"
import { DownloadIcon } from "@/components/ui/icons"
import {
  ADMIN_REFUNDS_AGING_LABELS,
  ADMIN_REFUNDS_SORT_LABELS,
  ADMIN_REFUNDS_STATUS_LABELS,
  adminRefundsExportFilename,
  adminRefundsExportHref,
  adminRefundsHref,
  filterAndSortAdminRefunds,
  hasActiveAdminRefundsFilters,
  isFinanceStaffForRefunds,
  loadAdminRefundsWorkbench,
  parseAdminRefundsFilters,
  type AdminRefundsWorkbenchData,
} from "@/lib/admin-refunds-workbench"
import { requireSession } from "@/lib/auth/session"
import { maskPrintableCampaignQuery } from "@/lib/print-query-mask"
import { dbAs } from "@/lib/supabase"
import { isSessionRejected } from "@/server/contributions"

import { AdminPage } from "../_components/ui"

import { AdminRefundsWorkbench } from "./AdminRefundsWorkbench"
import { PrintRefundsAdminButton } from "./PrintRefundsAdminButton"
import { RefundsIntro } from "./RefundsIntro"
import { RefundsMetricsSummary } from "./RefundsMetricsSummary"

const COUNT = new Intl.NumberFormat("vi-VN")

export const metadata: Metadata = {
  title: "Ghi khoản hoàn tiền",
  robots: { index: false, follow: false },
}

/**
 * Route-scoped A4 portrait print stylesheet for `/admin/refunds`
 * (DOS/Give#1338). Kept static and local inside `[data-admin-refunds-root]` so
 * `globals.css` stays untouched, unmounts cleanly on navigation, enforces A4
 * portrait margins and dark-on-white ink, hides the `AdminLayout` sidebar,
 * filter forms, export links, and drill-down action links in print, keeps
 * repeating `thead`/`tfoot` and multi-page pagination rules intact, and avoids
 * splitting headings, KPI cards, or individual campaign cards across pages.
 */
const ADMIN_REFUNDS_A4_PRINT_CSS = [
  "@page { size: A4 portrait; margin: 14mm 12mm 16mm 12mm; }",
  "@media print {",
  "  [data-admin-refunds-root] {",
  "    background: #ffffff !important;",
  "    color: #111318 !important;",
  "    -webkit-print-color-adjust: exact;",
  "    print-color-adjust: exact;",
  "  }",
  "  .container-page:has([data-admin-refunds-root]) {",
  "    display: block !important;",
  "    max-width: none !important;",
  "    padding-inline: 0 !important;",
  "    padding-block: 0 !important;",
  "  }",
  "  .container-page:has([data-admin-refunds-root]) > div:not(:has([data-admin-refunds-root])) {",
  "    display: none !important;",
  "  }",
  "  .container-page:has([data-admin-refunds-root]) > div:has([data-admin-refunds-root]) {",
  "    margin-top: 0 !important;",
  "    width: 100% !important;",
  "  }",
  "  [data-admin-refunds-root] form,",
  '  [data-admin-refunds-root] section[aria-label="Bộ lọc chiến dịch chờ giải trình hoàn tiền"],',
  '  [data-admin-refunds-root] a[href^="/admin/refunds/"] {',
  "    display: none !important;",
  "  }",
  "  [data-admin-refunds-root] .overflow-x-auto,",
  '  [data-admin-refunds-root] [data-slot="table-container"] {',
  "    overflow: visible !important;",
  "    break-inside: auto !important;",
  "    page-break-inside: auto !important;",
  "  }",
  "  [data-admin-refunds-root] ul,",
  "  [data-admin-refunds-root] table {",
  "    break-inside: auto !important;",
  "    page-break-inside: auto !important;",
  "  }",
  "  [data-admin-refunds-root] table {",
  "    min-width: 0 !important;",
  "    width: 100% !important;",
  "  }",
  "  [data-admin-refunds-root] th,",
  "  [data-admin-refunds-root] td {",
  "    min-width: 0 !important;",
  "    max-width: none !important;",
  "  }",
  "  [data-admin-refunds-root] thead {",
  "    display: table-header-group;",
  "  }",
  "  [data-admin-refunds-root] tfoot {",
  "    display: table-footer-group;",
  "  }",
  "  [data-admin-refunds-root] h1,",
  "  [data-admin-refunds-root] h2,",
  "  [data-admin-refunds-root] h3 {",
  "    break-after: avoid;",
  "    page-break-after: avoid;",
  "  }",
  '  [data-admin-refunds-root] section[aria-label="Tổng quan khoản tiền ra chưa giải trình"] dl > div,',
  "  [data-admin-refunds-root] ul > li,",
  "  [data-admin-refunds-root] tr {",
  "    break-inside: avoid;",
  "    page-break-inside: avoid;",
  "  }",
  "}",
].join("\n")

/**
 * Admin Refund Lifecycle & Unexplained Outgoing Command Center 2.0
 * (`/admin/refunds`, DOS/Give#203 & DOS/Give#465).
 *
 * Security, privacy & money invariants:
 * - Strictly caller-authenticated `dbAs(session.accessToken)` ONLY (ZERO `dbService()`).
 * - Strictly gated on `FINANCE_ROLES` (`finance`, `admin`) via
 *   `isFinanceStaffForRefunds(db)` BEFORE any bank transaction query; non-finance
 *   callers receive `404` (`notFound()`), expired JWTs (`PGRST301`/`PGRST303`)
 *   cleanly redirect to `/auth/login?return_path=...`, and DB errors fail closed
 *   to `error.tsx`.
 */
export default async function AdminRefundsPage({
  searchParams,
}: {
  searchParams?: Promise<Record<string, string | string[] | undefined>>
} = {}) {
  const filters = parseAdminRefundsFilters(searchParams ? await searchParams : {})
  const returnPath = adminRefundsHref(filters)
  const session = await requireSession(returnPath)
  const db = dbAs(session.accessToken)

  let allowed = false
  try {
    allowed = await isFinanceStaffForRefunds(db)
  } catch (error) {
    if (isSessionRejected(error)) {
      redirect(`/auth/login?return_path=${encodeURIComponent(returnPath)}`)
    }
    throw error
  }
  if (!allowed) notFound()

  let workbench: AdminRefundsWorkbenchData
  try {
    workbench = await loadAdminRefundsWorkbench(db)
  } catch (error) {
    if (isSessionRejected(error)) {
      redirect(`/auth/login?return_path=${encodeURIComponent(returnPath)}`)
    }
    throw error
  }

  const filteredItems = filterAndSortAdminRefunds(workbench.items, filters)
  const hasFilters = hasActiveAdminRefundsFilters(filters)
  const exportHref = adminRefundsExportHref(filters)
  const exportFilename = adminRefundsExportFilename()
  const maskedQ = filters.q ? maskPrintableCampaignQuery(filters.q).trim() : ""
  const printFilterParts = [
    filters.aging !== "all" ? `Mức chờ: ${ADMIN_REFUNDS_AGING_LABELS[filters.aging]}` : null,
    filters.status !== "all" ? `Trạng thái: ${ADMIN_REFUNDS_STATUS_LABELS[filters.status]}` : null,
    maskedQ ? `Từ khóa: “${maskedQ}”` : null,
  ].filter((part): part is string => part !== null)
  const printSortPart = filters.sort !== "oldest" ? `Sắp xếp: ${ADMIN_REFUNDS_SORT_LABELS[filters.sort]}` : null
  const printSummaryText = [
    printFilterParts.length > 0
      ? `Đang lọc (${COUNT.format(printFilterParts.length)}): ${printFilterParts.join(" · ")}`
      : null,
    printSortPart,
  ]
    .filter((part): part is string => part !== null)
    .join(" · ")

  return (
    <div data-admin-refunds-root="" className="min-w-0">
      <style data-admin-refunds-print-css="">{ADMIN_REFUNDS_A4_PRINT_CSS}</style>
      <AdminPage
        title="Ghi khoản hoàn tiền"
        action={
          <>
            <PrintRefundsAdminButton />
            <a
              href={exportHref}
              download={exportFilename}
              className={buttonClass({ variant: "secondary", size: "sm", className: "min-h-11 print:hidden" })}
            >
              <DownloadIcon aria-hidden />
              <span>{hasFilters ? "Tải CSV theo bộ lọc" : "Tải CSV hoàn tiền"}</span>
            </a>
          </>
        }
        intro={<RefundsIntro />}
      >
        <RefundsMetricsSummary summary={workbench.summary} />
        {printSummaryText !== "" && (
          <p data-print-active-filters="" className="hidden text-sm break-words text-muted tabular-nums print:block">
            {printSummaryText}
          </p>
        )}
        <AdminRefundsWorkbench items={filteredItems} summary={workbench.summary} filters={filters} />
      </AdminPage>
    </div>
  )
}
