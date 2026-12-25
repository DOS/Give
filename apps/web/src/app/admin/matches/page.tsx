import type { Metadata } from "next"
import { notFound, redirect } from "next/navigation"

import { buttonClass, ButtonLink } from "@/components/ui/Button"
import { DownloadIcon } from "@/components/ui/icons"
import { InfoTip } from "@/components/ui/InfoTip"
import {
  adminMatchesExportFilename,
  adminMatchesExportHref,
  adminMatchesHref,
  fetchAdminMatchesWorkbench,
  filterAndSortAdminMatches,
  hasActiveAdminMatchesFilters,
  isMatchesFinanceStaffStrict,
  parseAdminMatchesFilters,
  type AdminMatchesWorkbenchData,
} from "@/lib/admin-matches-workbench"
import { requireSession } from "@/lib/auth/session"
import { dbAs } from "@/lib/supabase"
import { isSessionRejected } from "@/server/contributions"

import { AdminPage } from "../_components/ui"
import { AdminMatchesWorkbench } from "./AdminMatchesWorkbench"

export const metadata: Metadata = {
  title: "Tài trợ đối ứng",
  robots: { index: false, follow: false },
}

/**
 * Route-scoped A4 portrait print stylesheet for `/admin/matches`
 * (DOS/Give#1338). Kept static and local inside `[data-admin-matches-root]` so
 * `globals.css` stays untouched, unmounts cleanly on navigation, enforces A4
 * portrait margins and dark-on-white ink, hides the `AdminLayout` sidebar,
 * create/filter/mutation forms, and action buttons in print, keeps repeating
 * `thead`/`tfoot` and multi-page pagination rules intact, and avoids splitting
 * headings, KPI cards, or individual match cards across pages.
 */
const ADMIN_MATCHES_A4_PRINT_CSS = [
  "@page { size: A4 portrait; margin: 14mm 12mm 16mm 12mm; }",
  "@media print {",
  "  [data-admin-matches-root] {",
  "    background: #ffffff !important;",
  "    color: #111318 !important;",
  "    -webkit-print-color-adjust: exact;",
  "    print-color-adjust: exact;",
  "  }",
  "  .container-page:has([data-admin-matches-root]) {",
  "    display: block !important;",
  "    max-width: none !important;",
  "    padding-inline: 0 !important;",
  "    padding-block: 0 !important;",
  "  }",
  "  .container-page:has([data-admin-matches-root]) > div:not(:has([data-admin-matches-root])) {",
  "    display: none !important;",
  "  }",
  "  .container-page:has([data-admin-matches-root]) > div:has([data-admin-matches-root]) {",
  "    margin-top: 0 !important;",
  "    width: 100% !important;",
  "  }",
  "  [data-admin-matches-root] form,",
  '  [data-admin-matches-root] section[aria-labelledby="create-match"],',
  '  [data-admin-matches-root] section[aria-label="Bộ lọc và tìm kiếm đợt tài trợ đối ứng"],',
  "  [data-admin-matches-root] [data-matches-filters],",
  "  [data-admin-matches-root] [data-match-action] {",
  "    display: none !important;",
  "  }",
  "  [data-admin-matches-root] .overflow-x-auto,",
  '  [data-admin-matches-root] [data-slot="table-container"] {',
  "    overflow: visible !important;",
  "    break-inside: auto !important;",
  "    page-break-inside: auto !important;",
  "  }",
  "  [data-admin-matches-root] ul,",
  "  [data-admin-matches-root] table {",
  "    break-inside: auto !important;",
  "    page-break-inside: auto !important;",
  "  }",
  "  [data-admin-matches-root] table {",
  "    min-width: 0 !important;",
  "    width: 100% !important;",
  "  }",
  "  [data-admin-matches-root] th,",
  "  [data-admin-matches-root] td {",
  "    min-width: 0 !important;",
  "    max-width: none !important;",
  "  }",
  "  [data-admin-matches-root] thead {",
  "    display: table-header-group;",
  "  }",
  "  [data-admin-matches-root] tfoot {",
  "    display: table-footer-group;",
  "  }",
  "  [data-admin-matches-root] h1,",
  "  [data-admin-matches-root] h2,",
  "  [data-admin-matches-root] h3 {",
  "    break-after: avoid;",
  "    page-break-after: avoid;",
  "  }",
  '  [data-admin-matches-root] section[aria-label="Tổng quan tài trợ đối ứng 1:1"] dl > div,',
  "  [data-admin-matches-root] ul > li,",
  "  [data-admin-matches-root] tr {",
  "    break-inside: avoid;",
  "    page-break-inside: avoid;",
  "  }",
  "}",
].join("\n")

/**
 * Admin Corporate Sponsor Matching & Bank Statement Reconciliation Workbench
 * (`/admin/matches`, DOS/Give#491).
 *
 * Security & privacy invariants:
 * - Strictly caller-authenticated `dbAs(session.accessToken)` ONLY (ZERO `dbService()`).
 * - Strict `FINANCE_ROLES` (`finance`, `admin`) RBAC checked via
 *   `isMatchesFinanceStaffStrict(db)` BEFORE any match or transaction query
 *   (`notFound()` otherwise).
 * - Expired/invalid JWTs (`PGRST301`/`PGRST303`) cleanly redirect to
 *   `/auth/login?return_path=...`; other DB errors fail closed to `error.tsx`.
 * - Four-eyes guard hides write & reconciliation forms when the staff member is
 *   the campaign organizer (`campaign_organizer_id === session.user.id`).
 */
export default async function AdminMatchesPage({
  searchParams,
}: {
  searchParams?: Promise<Record<string, string | string[] | undefined>>
} = {}) {
  const filters = parseAdminMatchesFilters(searchParams ? await searchParams : {})
  const returnPath = adminMatchesHref(filters)
  const session = await requireSession(returnPath)
  const db = dbAs(session.accessToken)

  let allowed = false
  try {
    allowed = await isMatchesFinanceStaffStrict(db)
  } catch (error) {
    if (isSessionRejected(error)) {
      redirect(`/auth/login?return_path=${encodeURIComponent(returnPath)}`)
    }
    throw error
  }
  if (!allowed) notFound()

  let workbench: AdminMatchesWorkbenchData
  try {
    workbench = await fetchAdminMatchesWorkbench(db, session.user.id)
  } catch (error) {
    if (isSessionRejected(error)) {
      redirect(`/auth/login?return_path=${encodeURIComponent(returnPath)}`)
    }
    throw error
  }

  const filteredItems = filterAndSortAdminMatches(workbench.items, filters)
  const hasFilters = hasActiveAdminMatchesFilters(filters)
  const exportHref = adminMatchesExportHref(filters)
  const exportFilename = adminMatchesExportFilename(filters)

  return (
    <div data-admin-matches-root="" className="min-w-0">
      <style data-admin-matches-print-css="">{ADMIN_MATCHES_A4_PRINT_CSS}</style>
      <AdminPage
        title="Tài trợ đối ứng 1:1"
        action={
          <>
            <ButtonLink href="/admin/unmatched" variant="secondary" size="sm" className="print:hidden">
              Giao dịch chưa khớp
            </ButtonLink>
            <a
              href={exportHref}
              download={exportFilename}
              className={buttonClass({ variant: "secondary", size: "sm", className: "print:hidden" })}
            >
              <DownloadIcon aria-hidden />
              <span>{hasFilters ? "Tải CSV theo bộ lọc" : "Tải CSV tài trợ đối ứng"}</span>
            </a>
          </>
        }
        intro={
          <div className="flex items-start gap-2">
            <p className="min-w-0 flex-1">
              Cấu hình đợt tài trợ đối ứng 1:1 từ nhà tài trợ và đối soát số tiền thực nhận trên sao kê ngân hàng.
            </p>
            <InfoTip
              id="admin-matches-rules-info"
              label="Quy định tài trợ đối ứng 1:1, đối soát sao kê và nhật ký kiểm toán"
              className="mt-0.5 shrink-0 print:hidden"
            >
              Cấu hình cam kết tài trợ đối ứng 1:1 từ doanh nghiệp/nhà tài trợ cho chiến dịch từ thiện và đối soát bằng
              giao dịch tiền vào thực tế trên sao kê ngân hàng. Khi còn mở, hệ thống theo dõi hạn mức và số tiền cộng
              đồng đủ điều kiện; chỉ sau khi tài chính đối soát đúng khoản chuyển khoản thực tế trên sao kê, số tiền
              thực nhận mới được xác nhận hoàn tất và ghi vào nhật ký kiểm toán.
            </InfoTip>
          </div>
        }
      >
        <AdminMatchesWorkbench workbench={workbench} filteredItems={filteredItems} filters={filters} />
      </AdminPage>
    </div>
  )
}
