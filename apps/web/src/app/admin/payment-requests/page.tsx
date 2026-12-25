import type { Metadata } from "next"
import { notFound, redirect } from "next/navigation"

import { buttonClass } from "@/components/ui/Button"
import { DownloadIcon } from "@/components/ui/icons"
import { InfoTip } from "@/components/ui/InfoTip"
import {
  adminPaymentRequestsExportFilename,
  adminPaymentRequestsExportHref,
  adminPaymentRequestsHref,
  fetchAdminPaymentRequestsWorkbench,
  filterAndSortAdminPaymentRequests,
  hasActiveAdminPaymentRequestsFilters,
  isPaymentRequestsStaffStrict,
  parseAdminPaymentRequestsFilters,
  type AdminPaymentRequestsWorkbenchData,
} from "@/lib/admin-payment-requests-workbench"
import { requireSession } from "@/lib/auth/session"
import { dbAs } from "@/lib/supabase"
import { isSessionRejected } from "@/server/contributions"

import { AdminPage } from "../_components/ui"
import { AdminPaymentRequestsWorkbench } from "./AdminPaymentRequestsWorkbench"

export const metadata: Metadata = {
  title: "Yêu cầu thanh toán",
  robots: { index: false, follow: false },
}

/**
 * Route-scoped A4 portrait print stylesheet for `/admin/payment-requests`
 * (DOS/Give#1349). Kept static and local inside
 * `[data-admin-payment-requests-root]` so `globals.css` stays untouched,
 * unmounts cleanly on navigation, enforces A4 portrait margins and
 * dark-on-white ink, hides the `AdminLayout` sidebar, filter controls,
 * stop/resume/edit-note disclosures, and external drill-down buttons in print,
 * keeps repeating `thead`/`tfoot` and multi-page pagination rules intact, and
 * avoids splitting headings, KPI cards, or individual campaign cards across
 * pages.
 */
const ADMIN_PAYMENT_REQUESTS_A4_PRINT_CSS = [
  "@page { size: A4 portrait; margin: 14mm 12mm 16mm 12mm; }",
  "@media print {",
  "  [data-admin-payment-requests-root] {",
  "    background: #ffffff !important;",
  "    color: #111318 !important;",
  "    -webkit-print-color-adjust: exact;",
  "    print-color-adjust: exact;",
  "  }",
  "  .container-page:has([data-admin-payment-requests-root]) {",
  "    display: block !important;",
  "    max-width: none !important;",
  "    padding-inline: 0 !important;",
  "    padding-block: 0 !important;",
  "  }",
  "  .container-page:has([data-admin-payment-requests-root]) > div:not(:has([data-admin-payment-requests-root])) {",
  "    display: none !important;",
  "  }",
  "  .container-page:has([data-admin-payment-requests-root]) > div:has([data-admin-payment-requests-root]) {",
  "    margin-top: 0 !important;",
  "    width: 100% !important;",
  "  }",
  "  [data-admin-payment-requests-root] form,",
  '  [data-admin-payment-requests-root] section[aria-label="Bộ lọc và sắp xếp yêu cầu thanh toán"],',
  "  [data-admin-payment-requests-root] [data-payment-request-action],",
  '  [data-admin-payment-requests-root] a[href^="/chien-dich/"],',
  '  [data-admin-payment-requests-root] a[href^="/admin/refunds/"],',
  '  [data-admin-payment-requests-root] section[aria-labelledby="campaigns"] a[href="/admin/payment-requests"] {',
  "    display: none !important;",
  "  }",
  "  [data-admin-payment-requests-root] .overflow-x-auto,",
  '  [data-admin-payment-requests-root] [data-slot="table-container"] {',
  "    overflow: visible !important;",
  "    break-inside: auto !important;",
  "    page-break-inside: auto !important;",
  "  }",
  "  [data-admin-payment-requests-root] ul,",
  "  [data-admin-payment-requests-root] table {",
  "    break-inside: auto !important;",
  "    page-break-inside: auto !important;",
  "  }",
  "  [data-admin-payment-requests-root] table {",
  "    min-width: 0 !important;",
  "    width: 100% !important;",
  "  }",
  "  [data-admin-payment-requests-root] th,",
  "  [data-admin-payment-requests-root] td {",
  "    min-width: 0 !important;",
  "    max-width: none !important;",
  "  }",
  "  [data-admin-payment-requests-root] thead {",
  "    display: table-header-group;",
  "  }",
  "  [data-admin-payment-requests-root] tfoot {",
  "    display: table-footer-group;",
  "  }",
  "  [data-admin-payment-requests-root] h1,",
  "  [data-admin-payment-requests-root] h2,",
  "  [data-admin-payment-requests-root] h3 {",
  "    break-after: avoid;",
  "    page-break-after: avoid;",
  "  }",
  '  [data-admin-payment-requests-root] section[aria-label="Tổng quan yêu cầu thanh toán"] dl > div,',
  "  [data-admin-payment-requests-root] ul > li,",
  "  [data-admin-payment-requests-root] tr {",
  "    break-inside: avoid;",
  "    page-break-inside: avoid;",
  "  }",
  "}",
].join("\n")

/**
 * Admin Payment Requests & Fraud-Stop Governance Workbench 2.0
 * (`/admin/payment-requests`, DOS/Give#468).
 *
 * Moderators stop the payment requests of a back campaign that reached its
 * goal when fraud is suspected, and resume them once it is cleared
 * (DOS/Give#89). The list is public data (`give.public_campaigns`) read under
 * caller RLS (`dbAs(session.accessToken)`) only; the database function checks
 * the role again and refuses the moderator's own campaign.
 */
export default async function AdminPaymentRequestsPage({
  searchParams,
}: {
  searchParams?: Promise<Record<string, string | string[] | undefined>>
} = {}) {
  const filters = parseAdminPaymentRequestsFilters(searchParams ? await searchParams : {})
  const returnPath = adminPaymentRequestsHref(filters)
  const session = await requireSession(returnPath)
  const db = dbAs(session.accessToken)

  let allowed = false
  try {
    allowed = await isPaymentRequestsStaffStrict(db)
  } catch (error) {
    if (isSessionRejected(error)) {
      redirect(`/auth/login?return_path=${encodeURIComponent(returnPath)}`)
    }
    throw error
  }
  if (!allowed) notFound()

  let workbench: AdminPaymentRequestsWorkbenchData
  try {
    workbench = await fetchAdminPaymentRequestsWorkbench(db)
  } catch (error) {
    if (isSessionRejected(error)) {
      redirect(`/auth/login?return_path=${encodeURIComponent(returnPath)}`)
    }
    throw error
  }

  const filteredItems = filterAndSortAdminPaymentRequests(workbench.items, filters)
  const hasFilters = hasActiveAdminPaymentRequestsFilters(filters)
  const exportHref = adminPaymentRequestsExportHref(filters)
  const exportFilename = adminPaymentRequestsExportFilename(filters)

  return (
    <div data-admin-payment-requests-root="" className="min-w-0">
      <style data-admin-payment-requests-print-css="">{ADMIN_PAYMENT_REQUESTS_A4_PRINT_CSS}</style>
      <AdminPage
        title="Yêu cầu thanh toán của dự án ủng hộ"
        action={
          <a
            href={exportHref}
            download={exportFilename}
            className={buttonClass({ variant: "secondary", size: "sm", className: "print:hidden" })}
          >
            <DownloadIcon aria-hidden />
            <span>{hasFilters ? "Tải CSV theo bộ lọc" : "Tải CSV yêu cầu thanh toán"}</span>
          </a>
        }
        intro={
          <div className="flex items-start gap-2">
            <p className="min-w-0 flex-1">
              Tạm dừng yêu cầu thanh toán khi nghi gian lận ở dự án ủng hộ đã đạt mục tiêu, hoặc mở lại khi đã xác minh
              xong.
            </p>
            <InfoTip
              id="admin-payment-requests-rules-info"
              label="Quy định tạm dừng và mở lại yêu cầu thanh toán"
              className="mt-0.5 shrink-0 print:hidden"
            >
              Dự án ủng hộ đạt mục tiêu thì người ủng hộ được yêu cầu chuyển tiền thẳng vào tài khoản của người tạo dự
              án. Khi nghi gian lận, hãy tạm dừng yêu cầu thanh toán: Give ngừng nhắc thanh toán, ẩn thông tin chuyển
              khoản, báo cho người ủng hộ đang chờ thanh toán và người tạo dự án, và trang dự án hiện ghi chú công khai.
              Lý do nội bộ chỉ lưu vào nhật ký kiểm toán. Trong lúc tạm dừng không cam kết nào hết hạn; khi mở lại, hạn
              thanh toán và ngày nhắc của các cam kết đang chờ được lùi thêm đúng thời gian đã tạm dừng. Tiền vẫn chuyển
              tới được ghi nhận như thường. Đổi ghi chú của một lần tạm dừng chỉ đổi trang dự án; thông báo đã gửi giữ
              ghi chú cũ.
            </InfoTip>
          </div>
        }
      >
        <AdminPaymentRequestsWorkbench workbench={workbench} filteredItems={filteredItems} filters={filters} />
      </AdminPage>
    </div>
  )
}
