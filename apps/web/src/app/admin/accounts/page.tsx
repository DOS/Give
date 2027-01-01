import type { Metadata } from "next"
import { notFound, redirect } from "next/navigation"

import { buttonClass, ButtonLink } from "@/components/ui/Button"
import { DownloadIcon } from "@/components/ui/icons"
import { InfoTip } from "@/components/ui/InfoTip"
import {
  ADMIN_ACCOUNTS_KIND_FILTER_LABELS,
  ADMIN_ACCOUNTS_SORT_LABELS,
  ADMIN_ACCOUNTS_STATUS_FILTER_LABELS,
  adminAccountsExportFilename,
  adminAccountsExportHref,
  adminAccountsHref,
  fetchAdminAccountsWorkbench,
  filterAndSortAdminAccounts,
  hasActiveAdminAccountsFilters,
  isAdminAccountsStaffStrict,
  parseAdminAccountsFilters,
  type AdminAccountsWorkbenchData,
} from "@/lib/admin-accounts-workbench"
import { requireSession } from "@/lib/auth/session"
import { MODERATION_ROLES } from "@/lib/evidence-moderation"
import { formatVnd } from "@/lib/format"
import { maskPrintableCampaignQuery } from "@/lib/print-query-mask"
import { VERIFICATION_TRANSFER_AMOUNT } from "@/lib/receiving-accounts"
import { dbAs } from "@/lib/supabase"
import { isSessionRejected } from "@/server/contributions"

import { AdminPage } from "../_components/ui"
import { AdminAccountsWorkbench } from "./AdminAccountsWorkbench"
import { PrintAccountsButton } from "./PrintAccountsButton"

const COUNT = new Intl.NumberFormat("vi-VN")

export const metadata: Metadata = {
  title: "Xác minh tài khoản nhận",
  robots: { index: false, follow: false },
}

/**
 * Route-scoped A4 portrait print stylesheet for `/admin/accounts`
 * (DOS/Give#1349). Kept static and local inside `[data-admin-accounts-root]` so
 * `globals.css` stays untouched, unmounts cleanly on navigation, enforces A4
 * portrait margins and dark-on-white ink, hides the `AdminLayout` sidebar,
 * filter controls, verification/reject/disable/reopen forms, and action links
 * in print, keeps repeating `thead`/`tfoot` and multi-page pagination rules
 * intact, and avoids splitting headings or individual account cards across
 * pages.
 */
const ADMIN_ACCOUNTS_A4_PRINT_CSS = [
  "@page { size: A4 portrait; margin: 14mm 12mm 16mm 12mm; }",
  "@media print {",
  "  [data-admin-accounts-root] {",
  "    background: #ffffff !important;",
  "    color: #111318 !important;",
  "    -webkit-print-color-adjust: exact;",
  "    print-color-adjust: exact;",
  "  }",
  "  .container-page:has([data-admin-accounts-root]) {",
  "    display: block !important;",
  "    max-width: none !important;",
  "    padding-inline: 0 !important;",
  "    padding-block: 0 !important;",
  "  }",
  "  .container-page:has([data-admin-accounts-root]) > div:not(:has([data-admin-accounts-root])) {",
  "    display: none !important;",
  "  }",
  "  .container-page:has([data-admin-accounts-root]) > div:has([data-admin-accounts-root]) {",
  "    margin-top: 0 !important;",
  "    width: 100% !important;",
  "  }",
  "  [data-admin-accounts-root] form,",
  '  [data-admin-accounts-root] search[aria-label="Bộ lọc và tìm kiếm tài khoản nhận"],',
  "  [data-admin-accounts-root] [data-advanced-filters],",
  "  [data-admin-accounts-root] [data-account-action],",
  '  [data-admin-accounts-root] a[href^="/admin/ai-screening"],',
  '  [data-admin-accounts-root] a[href="/admin#organizers"],',
  '  [data-admin-accounts-root] section[aria-labelledby="results"] a[href="/admin/accounts"] {',
  "    display: none !important;",
  "  }",
  "  [data-admin-accounts-root] .overflow-x-auto,",
  '  [data-admin-accounts-root] [data-slot="table-container"] {',
  "    overflow: visible !important;",
  "    break-inside: auto !important;",
  "    page-break-inside: auto !important;",
  "  }",
  "  [data-admin-accounts-root] ul,",
  "  [data-admin-accounts-root] table {",
  "    break-inside: auto !important;",
  "    page-break-inside: auto !important;",
  "  }",
  "  [data-admin-accounts-root] table {",
  "    min-width: 0 !important;",
  "    width: 100% !important;",
  "  }",
  "  [data-admin-accounts-root] th,",
  "  [data-admin-accounts-root] td {",
  "    min-width: 0 !important;",
  "    max-width: none !important;",
  "  }",
  "  [data-admin-accounts-root] thead {",
  "    display: table-header-group;",
  "  }",
  "  [data-admin-accounts-root] tfoot {",
  "    display: table-footer-group;",
  "  }",
  "  [data-admin-accounts-root] h1,",
  "  [data-admin-accounts-root] h2,",
  "  [data-admin-accounts-root] h3 {",
  "    break-after: avoid;",
  "    page-break-after: avoid;",
  "  }",
  "  [data-admin-accounts-root] ul > li,",
  "  [data-admin-accounts-root] tr {",
  "    break-inside: avoid;",
  "    page-break-inside: avoid;",
  "  }",
  "}",
].join("\n")

/**
 * Admin Receiving-Account Verification & Governance Workbench 2.0
 * (`/admin/accounts`, DOS/Give#466).
 *
 * Security & privacy invariants:
 * - Strictly caller-authenticated `dbAs(session.accessToken)` ONLY (ZERO `dbService()`).
 * - Strict `FINANCE_ROLES` (`finance`, `admin`) RBAC checked BEFORE any
 *   receiving-account query (`404` otherwise).
 * - Expired/invalid JWTs (`isSessionRejected` / `PGRST301`/`PGRST303`) cleanly
 *   redirect to `/auth/login?return_path=...`; other DB errors fail closed to
 *   `error.tsx`.
 * - Preserves 100% of four-eyes self-review block and `reviewAccount` server
 *   action workflows.
 */
export default async function AdminAccountsPage({
  searchParams,
}: {
  searchParams?: Promise<Record<string, string | string[] | undefined>>
} = {}) {
  const filters = parseAdminAccountsFilters(searchParams ? await searchParams : {})
  const returnPath = adminAccountsHref(filters)
  const session = await requireSession(returnPath)
  const db = dbAs(session.accessToken)

  let allowed = false
  try {
    allowed = await isAdminAccountsStaffStrict(db)
  } catch (error) {
    if (isSessionRejected(error)) {
      redirect(`/auth/login?return_path=${encodeURIComponent(returnPath)}`)
    }
    throw error
  }
  if (!allowed) notFound()

  let workbench: AdminAccountsWorkbenchData
  let canModerate = false
  try {
    const [loadedWorkbench, moderationCheck] = await Promise.all([
      fetchAdminAccountsWorkbench(db, session.user.id),
      db.rpc("is_admin", { p_roles: [...MODERATION_ROLES] }),
    ])
    if (moderationCheck.error && isSessionRejected(moderationCheck.error)) {
      throw moderationCheck.error
    }
    workbench = loadedWorkbench
    canModerate = !moderationCheck.error && moderationCheck.data === true
  } catch (error) {
    if (isSessionRejected(error)) {
      redirect(`/auth/login?return_path=${encodeURIComponent(returnPath)}`)
    }
    throw error
  }

  const filteredItems = filterAndSortAdminAccounts(workbench.items, filters)
  const hasFilters = hasActiveAdminAccountsFilters(filters)
  const exportHref = adminAccountsExportHref(filters)
  const exportFilename = adminAccountsExportFilename(filters)
  const maskedQ = filters.q ? maskPrintableCampaignQuery(filters.q).trim() : ""
  const printFilterParts = [
    filters.status !== "all" ? `Trạng thái: ${ADMIN_ACCOUNTS_STATUS_FILTER_LABELS[filters.status]}` : null,
    filters.kind !== "all" ? `Loại: ${ADMIN_ACCOUNTS_KIND_FILTER_LABELS[filters.kind]}` : null,
    maskedQ ? `Tìm: “${maskedQ}”` : null,
  ].filter((part): part is string => part !== null)
  const printSortPart = filters.sort !== "oldest" ? `Sắp xếp: ${ADMIN_ACCOUNTS_SORT_LABELS[filters.sort]}` : null
  const printSummaryText = [
    printFilterParts.length > 0
      ? `Đang lọc (${COUNT.format(printFilterParts.length)}): ${printFilterParts.join(" · ")}`
      : null,
    printSortPart,
  ]
    .filter((part): part is string => part !== null)
    .join(" · ")

  return (
    <div data-admin-accounts-root="" className="min-w-0">
      <style data-admin-accounts-print-css="">{ADMIN_ACCOUNTS_A4_PRINT_CSS}</style>
      <AdminPage
        title="Xác minh tài khoản nhận"
        action={
          <>
            <ButtonLink href="/admin/account-swaps" variant="secondary" size="sm" className="min-h-11 print:hidden">
              Đổi tài khoản nhận
            </ButtonLink>
            <PrintAccountsButton />
            <a
              href={exportHref}
              download={exportFilename}
              className={buttonClass({ variant: "secondary", size: "sm", className: "min-h-11 print:hidden" })}
            >
              <DownloadIcon aria-hidden />
              <span>{hasFilters ? "Tải CSV theo bộ lọc" : "Tải CSV quản trị"}</span>
            </a>
          </>
        }
        intro={
          <div className="flex items-start gap-2">
            <p className="min-w-0 flex-1">
              Đối chiếu giao dịch thử {formatVnd(VERIFICATION_TRANSFER_AMOUNT)} từ ngân hàng trước khi xác minh tài
              khoản nhận.
            </p>
            <InfoTip
              id="admin-accounts-rules-info"
              label="Quy định xác minh tài khoản nhận và nhật ký kiểm toán"
              className="mt-0.5 shrink-0 print:hidden"
            >
              Xác minh khi đã thấy, từ một nguồn do ngân hàng phát hành (sao kê trên trang chính thức của ngân hàng,
              hoặc biên lai và sao kê đã đối chiếu với ngân hàng), một giao dịch chuyển đi{" "}
              {formatVnd(VERIFICATION_TRANSFER_AMOUNT)} từ đúng số tài khoản này, nội dung đúng bằng mã xác minh, và tên
              người chuyển trên giao dịch trùng tên pháp lý của người tổ chức đã được xác minh. Tên chủ tài khoản và
              link sao kê là do người tổ chức tự khai, chưa được kiểm chứng. Mọi thao tác được ghi vào nhật ký kiểm
              toán.
            </InfoTip>
          </div>
        }
      >
        {printSummaryText !== "" && (
          <p data-print-active-filters="" className="hidden text-sm break-words text-muted tabular-nums print:block">
            {printSummaryText}
          </p>
        )}
        <AdminAccountsWorkbench
          workbench={workbench}
          filteredItems={filteredItems}
          filters={filters}
          canModerate={canModerate}
        />
      </AdminPage>
    </div>
  )
}
