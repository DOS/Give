import type { Metadata } from "next"
import { notFound, redirect } from "next/navigation"

import { buttonClass, ButtonLink } from "@/components/ui/Button"
import { DownloadIcon } from "@/components/ui/icons"
import { InfoTip } from "@/components/ui/InfoTip"
import {
  adminAccountSwapsExportFilename,
  adminAccountSwapsExportHref,
  adminAccountSwapsHref,
  fetchAdminAccountSwapsWorkbench,
  filterAndSortAdminAccountSwaps,
  hasActiveAdminAccountSwapsFilters,
  isSwapsFinanceStaffStrict,
  parseAdminAccountSwapsFilters,
  type AdminAccountSwapsWorkbenchData,
} from "@/lib/admin-swaps-workbench"
import { requireSession } from "@/lib/auth/session"
import { dbAs } from "@/lib/supabase"
import { isSessionRejected } from "@/server/contributions"

import { AdminPage } from "../_components/ui"
import { AdminAccountSwapsWorkbench } from "./AdminAccountSwapsWorkbench"

export const metadata: Metadata = {
  title: "Đổi tài khoản nhận",
  robots: { index: false, follow: false },
}

/**
 * Route-scoped A4 portrait print stylesheet for `/admin/account-swaps`
 * (DOS/Give#1349). Kept static and local inside
 * `[data-admin-account-swaps-root]` so `globals.css` stays untouched, unmounts
 * cleanly on navigation, enforces A4 portrait margins and dark-on-white ink,
 * hides the `AdminLayout` sidebar, filter controls, and approve/reject
 * disclosures in print, keeps repeating `thead`/`tfoot` and multi-page
 * pagination rules intact, and avoids splitting headings, KPI cards, or
 * individual swap cards across pages.
 */
const ADMIN_ACCOUNT_SWAPS_A4_PRINT_CSS = [
  "@page { size: A4 portrait; margin: 14mm 12mm 16mm 12mm; }",
  "@media print {",
  "  [data-admin-account-swaps-root] {",
  "    background: #ffffff !important;",
  "    color: #111318 !important;",
  "    -webkit-print-color-adjust: exact;",
  "    print-color-adjust: exact;",
  "  }",
  "  .container-page:has([data-admin-account-swaps-root]) {",
  "    display: block !important;",
  "    max-width: none !important;",
  "    padding-inline: 0 !important;",
  "    padding-block: 0 !important;",
  "  }",
  "  .container-page:has([data-admin-account-swaps-root]) > div:not(:has([data-admin-account-swaps-root])) {",
  "    display: none !important;",
  "  }",
  "  .container-page:has([data-admin-account-swaps-root]) > div:has([data-admin-account-swaps-root]) {",
  "    margin-top: 0 !important;",
  "    width: 100% !important;",
  "  }",
  "  [data-admin-account-swaps-root] form,",
  '  [data-admin-account-swaps-root] section[aria-label="Bộ lọc và tìm kiếm yêu cầu đổi tài khoản"],',
  "  [data-admin-account-swaps-root] [data-swap-action],",
  '  [data-admin-account-swaps-root] section[aria-labelledby="results"] a[href="/admin/account-swaps"] {',
  "    display: none !important;",
  "  }",
  "  [data-admin-account-swaps-root] .overflow-x-auto,",
  '  [data-admin-account-swaps-root] [data-slot="table-container"] {',
  "    overflow: visible !important;",
  "    break-inside: auto !important;",
  "    page-break-inside: auto !important;",
  "  }",
  "  [data-admin-account-swaps-root] ul,",
  "  [data-admin-account-swaps-root] table {",
  "    break-inside: auto !important;",
  "    page-break-inside: auto !important;",
  "  }",
  "  [data-admin-account-swaps-root] table {",
  "    min-width: 0 !important;",
  "    width: 100% !important;",
  "  }",
  "  [data-admin-account-swaps-root] th,",
  "  [data-admin-account-swaps-root] td {",
  "    min-width: 0 !important;",
  "    max-width: none !important;",
  "  }",
  "  [data-admin-account-swaps-root] thead {",
  "    display: table-header-group;",
  "  }",
  "  [data-admin-account-swaps-root] tfoot {",
  "    display: table-footer-group;",
  "  }",
  "  [data-admin-account-swaps-root] h1,",
  "  [data-admin-account-swaps-root] h2,",
  "  [data-admin-account-swaps-root] h3 {",
  "    break-after: avoid;",
  "    page-break-after: avoid;",
  "  }",
  '  [data-admin-account-swaps-root] section[aria-label="Tổng quan đổi tài khoản nhận"] dl > div,',
  "  [data-admin-account-swaps-root] ul > li,",
  "  [data-admin-account-swaps-root] tr {",
  "    break-inside: avoid;",
  "    page-break-inside: avoid;",
  "  }",
  "}",
].join("\n")

/**
 * Admin Account-Swap Governance Workbench 2.0 (`/admin/account-swaps`,
 * DOS/Give#479).
 *
 * Security & privacy invariants:
 * - Strictly caller-authenticated `dbAs(session.accessToken)` ONLY (ZERO `dbService()`).
 * - Strict `FINANCE_ROLES` (`finance`, `admin`) RBAC checked via
 *   `isSwapsFinanceStaffStrict(db)` BEFORE any swap query (`notFound()` otherwise).
 * - Expired/invalid JWTs (`PGRST301`/`PGRST303`) cleanly redirect to
 *   `/auth/login?return_path=...`; other DB errors fail closed to `error.tsx`.
 * - Preserves 100% of four-eyes `own` callout, `approvalBlock` warning, and
 *   `decideAccountSwap` approve/reject workflows.
 */
export default async function AdminAccountSwapsPage({
  searchParams,
}: {
  searchParams?: Promise<Record<string, string | string[] | undefined>>
} = {}) {
  const filters = parseAdminAccountSwapsFilters(searchParams ? await searchParams : {})
  const returnPath = adminAccountSwapsHref(filters)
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

  let workbench: AdminAccountSwapsWorkbenchData
  try {
    workbench = await fetchAdminAccountSwapsWorkbench(db, session.user.id)
  } catch (error) {
    if (isSessionRejected(error)) {
      redirect(`/auth/login?return_path=${encodeURIComponent(returnPath)}`)
    }
    throw error
  }

  const filteredItems = filterAndSortAdminAccountSwaps(workbench.items, filters)
  const hasFilters = hasActiveAdminAccountSwapsFilters(filters)
  const exportHref = adminAccountSwapsExportHref(filters)
  const exportFilename = adminAccountSwapsExportFilename(filters)

  return (
    <div data-admin-account-swaps-root="" className="min-w-0">
      <style data-admin-account-swaps-print-css="">{ADMIN_ACCOUNT_SWAPS_A4_PRINT_CSS}</style>
      <AdminPage
        title="Đổi tài khoản nhận"
        action={
          <>
            <ButtonLink href="/admin/accounts" variant="secondary" size="sm" className="print:hidden">
              Xác minh tài khoản nhận
            </ButtonLink>
            <ButtonLink href="/admin/own-transfers" variant="secondary" size="sm" className="print:hidden">
              Chuyển sang tài khoản mới
            </ButtonLink>
            <a
              href={exportHref}
              download={exportFilename}
              className={buttonClass({ variant: "secondary", size: "sm", className: "print:hidden" })}
            >
              <DownloadIcon aria-hidden />
              <span>{hasFilters ? "Tải CSV theo bộ lọc" : "Tải CSV đổi tài khoản"}</span>
            </a>
          </>
        }
        intro={
          <div className="flex items-start gap-2">
            <p className="min-w-0 flex-1">
              Duyệt đề nghị thay tài khoản nhận không còn dùng được bằng một tài khoản khác đã xác minh của cùng người
              tổ chức.
            </p>
            <InfoTip
              id="admin-account-swaps-rules-info"
              label="Quy định duyệt đổi tài khoản nhận và nhật ký kiểm toán"
              className="mt-0.5 shrink-0 print:hidden"
            >
              Người tổ chức của chiến dịch từ thiện hoặc dự án có quà tặng đang gây quỹ, đang tạm dừng, cần chỉnh sửa mà
              tài khoản đã nhận giao dịch, hoặc dự án có quà tặng đã đạt mục tiêu nhưng còn cam kết chờ thanh toán, đề
              nghị thay tài khoản nhận không còn dùng được bằng một tài khoản khác đã xác minh, đứng tên họ. Chỉ duyệt
              khi có căn cứ rằng tài khoản cũ không dùng được nữa (thư hoặc thông báo của ngân hàng, kết quả kiểm tra
              gian lận). Khi duyệt, tài khoản cũ ngừng nhận cho chiến dịch và bị khóa, tài khoản mới bắt đầu nhận ngay;
              tiền đã vào tài khoản cũ trước lúc đó vẫn thuộc chiến dịch. Với dự án có quà tặng đã đạt mục tiêu, người
              ủng hộ đang chờ thanh toán sẽ được thông báo thông tin tài khoản mới. Trang chiến dịch và sao kê công khai
              ngày đổi. Mọi thao tác được ghi vào nhật ký kiểm toán.
            </InfoTip>
          </div>
        }
      >
        <AdminAccountSwapsWorkbench workbench={workbench} filteredItems={filteredItems} filters={filters} />
      </AdminPage>
    </div>
  )
}
