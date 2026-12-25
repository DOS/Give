import type { Metadata } from "next"
import { notFound, redirect } from "next/navigation"

import { buttonClass, ButtonLink } from "@/components/ui/Button"
import { DownloadIcon } from "@/components/ui/icons"
import { InfoTip } from "@/components/ui/InfoTip"
import {
  adminOwnTransfersExportFilename,
  adminOwnTransfersExportHref,
  adminOwnTransfersHref,
  fetchAdminOwnTransfersWorkbench,
  filterAndSortAdminOwnTransfers,
  filterMarkedOwnTransfers,
  hasActiveAdminOwnTransfersFilters,
  isSwapsFinanceStaffStrict,
  parseAdminOwnTransfersFilters,
  type AdminOwnTransfersWorkbenchData,
} from "@/lib/admin-swaps-workbench"
import { requireSession } from "@/lib/auth/session"
import { OWN_TRANSFER_LABEL } from "@/lib/own-transfers"
import { dbAs } from "@/lib/supabase"
import { isSessionRejected } from "@/server/contributions"

import { AdminPage } from "../_components/ui"
import { AdminOwnTransfersWorkbench } from "./AdminOwnTransfersWorkbench"

export const metadata: Metadata = {
  title: "Chuyển sang tài khoản mới",
  robots: { index: false, follow: false },
}

/**
 * Route-scoped A4 portrait print stylesheet for `/admin/own-transfers`
 * (DOS/Give#1349). Kept static and local inside
 * `[data-admin-own-transfers-root]` so `globals.css` stays untouched, unmounts
 * cleanly on navigation, enforces A4 portrait margins and dark-on-white ink,
 * hides the `AdminLayout` sidebar, filter controls, and pairing disclosures in
 * print, keeps repeating `thead`/`tfoot` and multi-page pagination rules intact
 * (allowing multi-leg swap cards to break cleanly between legs), and avoids
 * splitting headings, KPI cards, individual legs, or table rows across pages.
 */
const ADMIN_OWN_TRANSFERS_A4_PRINT_CSS = [
  "@page { size: A4 portrait; margin: 14mm 12mm 16mm 12mm; }",
  "@media print {",
  "  [data-admin-own-transfers-root] {",
  "    background: #ffffff !important;",
  "    color: #111318 !important;",
  "    -webkit-print-color-adjust: exact;",
  "    print-color-adjust: exact;",
  "  }",
  "  .container-page:has([data-admin-own-transfers-root]) {",
  "    display: block !important;",
  "    max-width: none !important;",
  "    padding-inline: 0 !important;",
  "    padding-block: 0 !important;",
  "  }",
  "  .container-page:has([data-admin-own-transfers-root]) > div:not(:has([data-admin-own-transfers-root])) {",
  "    display: none !important;",
  "  }",
  "  .container-page:has([data-admin-own-transfers-root]) > div:has([data-admin-own-transfers-root]) {",
  "    margin-top: 0 !important;",
  "    width: 100% !important;",
  "  }",
  "  [data-admin-own-transfers-root] form,",
  '  [data-admin-own-transfers-root] section[aria-label="Bộ lọc và tìm kiếm giao dịch chuyển sang tài khoản mới"],',
  "  [data-admin-own-transfers-root] [data-own-transfer-action],",
  '  [data-admin-own-transfers-root] section[aria-labelledby="open"] a[href="/admin/own-transfers"] {',
  "    display: none !important;",
  "  }",
  "  [data-admin-own-transfers-root] .overflow-x-auto,",
  '  [data-admin-own-transfers-root] [data-slot="table-container"] {',
  "    overflow: visible !important;",
  "    break-inside: auto !important;",
  "    page-break-inside: auto !important;",
  "  }",
  "  [data-admin-own-transfers-root] ul,",
  "  [data-admin-own-transfers-root] table {",
  "    break-inside: auto !important;",
  "    page-break-inside: auto !important;",
  "  }",
  "  [data-admin-own-transfers-root] table {",
  "    min-width: 0 !important;",
  "    width: 100% !important;",
  "  }",
  "  [data-admin-own-transfers-root] th,",
  "  [data-admin-own-transfers-root] td {",
  "    min-width: 0 !important;",
  "    max-width: none !important;",
  "  }",
  "  [data-admin-own-transfers-root] thead {",
  "    display: table-header-group;",
  "  }",
  "  [data-admin-own-transfers-root] tfoot {",
  "    display: table-footer-group;",
  "  }",
  "  [data-admin-own-transfers-root] h1,",
  "  [data-admin-own-transfers-root] h2,",
  "  [data-admin-own-transfers-root] h3 {",
  "    break-after: avoid;",
  "    page-break-after: avoid;",
  "  }",
  '  [data-admin-own-transfers-root] section[aria-label="Tổng quan chuyển sang tài khoản mới"] dl > div,',
  "  [data-admin-own-transfers-root] ul > li,",
  "  [data-admin-own-transfers-root] tr {",
  "    break-inside: avoid;",
  "    page-break-inside: avoid;",
  "  }",
  "  [data-admin-own-transfers-root] li:has(> ul) {",
  "    break-inside: auto !important;",
  "    page-break-inside: auto !important;",
  "  }",
  "}",
].join("\n")

/**
 * Admin Own-Transfer Reconciliation Workbench 2.0 (`/admin/own-transfers`,
 * DOS/Give#479).
 *
 * Security & privacy invariants:
 * - Strictly caller-authenticated `dbAs(session.accessToken)` ONLY (ZERO `dbService()`).
 * - Strict `FINANCE_ROLES` (`finance`, `admin`) RBAC checked via
 *   `isSwapsFinanceStaffStrict(db)` BEFORE any swap/transfer query (`notFound()` otherwise).
 * - Expired/invalid JWTs (`PGRST301`/`PGRST303`) cleanly redirect to
 *   `/auth/login?return_path=...`; other DB errors fail closed to `error.tsx`.
 * - Preserves 100% of four-eyes `own` callout, `pairCandidates`, `sentElsewhere`
 *   warning, and `markOwnTransfer` server action workflows.
 */
export default async function AdminOwnTransfersPage({
  searchParams,
}: {
  searchParams?: Promise<Record<string, string | string[] | undefined>>
} = {}) {
  const filters = parseAdminOwnTransfersFilters(searchParams ? await searchParams : {})
  const returnPath = adminOwnTransfersHref(filters)
  const session = await requireSession(returnPath)
  const db = dbAs(session.accessToken)

  let allowed = false
  try {
    allowed = await isSwapsFinanceStaffStrict(db)
  } catch (error) {
    if (isSessionRejected(error)) {
      redirect(`/auth/login?return_path=${encodeURIComponent(returnPath)}`)
    }
    throw error
  }
  if (!allowed) notFound()

  let workbench: AdminOwnTransfersWorkbenchData
  try {
    workbench = await fetchAdminOwnTransfersWorkbench(db, session.user.id)
  } catch (error) {
    if (isSessionRejected(error)) {
      redirect(`/auth/login?return_path=${encodeURIComponent(returnPath)}`)
    }
    throw error
  }

  const filteredItems = filterAndSortAdminOwnTransfers(workbench.items, filters)
  const filteredMarked = filterMarkedOwnTransfers(workbench.marked, filters.q)
  const hasFilters = hasActiveAdminOwnTransfersFilters(filters)
  const exportHref = adminOwnTransfersExportHref(filters)
  const exportFilename = adminOwnTransfersExportFilename(filters)

  return (
    <div data-admin-own-transfers-root="" className="min-w-0">
      <style data-admin-own-transfers-print-css="">{ADMIN_OWN_TRANSFERS_A4_PRINT_CSS}</style>
      <AdminPage
        title="Chuyển sang tài khoản mới"
        action={
          <>
            <ButtonLink href="/admin/accounts" variant="secondary" size="sm" className="print:hidden">
              Xác minh tài khoản nhận
            </ButtonLink>
            <ButtonLink href="/admin/account-swaps" variant="secondary" size="sm" className="print:hidden">
              Đổi tài khoản nhận
            </ButtonLink>
            <a
              href={exportHref}
              download={exportFilename}
              className={buttonClass({ variant: "secondary", size: "sm", className: "print:hidden" })}
            >
              <DownloadIcon aria-hidden />
              <span>{hasFilters ? "Tải CSV theo bộ lọc" : "Tải CSV đối chiếu"}</span>
            </a>
          </>
        }
        intro={
          <div className="flex items-start gap-2">
            <p className="min-w-0 flex-1">
              Đối chiếu sao kê hai tài khoản và đánh dấu cặp giao dịch chuyển số dư sang tài khoản mới để tránh tính
              trùng.
            </p>
            <InfoTip
              id="admin-own-transfers-rules-info"
              label="Quy định đối chiếu chuyển số dư sang tài khoản mới"
              className="mt-0.5 shrink-0 print:hidden"
            >
              Khi người tổ chức chuyển số dư từ tài khoản cũ sang tài khoản mới sau khi đổi tài khoản, cùng một khoản
              tiền bị tính hai lần vào đã nhận và một lần vào đã chi. Đối chiếu sao kê hai tài khoản rồi đánh dấu cặp
              giao dịch: cặp đó không còn tính vào đã nhận hay đã chi, và sao kê công khai ghi “{OWN_TRANSFER_LABEL}”.
              Khoản chi tiêu thật thì để người tổ chức giải trình như thường.
            </InfoTip>
          </div>
        }
      >
        <AdminOwnTransfersWorkbench
          workbench={workbench}
          filteredItems={filteredItems}
          filteredMarked={filteredMarked}
          filters={filters}
        />
      </AdminPage>
    </div>
  )
}
