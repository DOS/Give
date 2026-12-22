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
    <AdminPage
      title="Yêu cầu thanh toán của dự án ủng hộ"
      action={
        <a href={exportHref} download={exportFilename} className={buttonClass({ variant: "secondary", size: "sm" })}>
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
            className="mt-0.5 shrink-0"
          >
            Dự án ủng hộ đạt mục tiêu thì người ủng hộ được yêu cầu chuyển tiền thẳng vào tài khoản của người tạo dự án.
            Khi nghi gian lận, hãy tạm dừng yêu cầu thanh toán: Give ngừng nhắc thanh toán, ẩn thông tin chuyển khoản,
            báo cho người ủng hộ đang chờ thanh toán và người tạo dự án, và trang dự án hiện ghi chú công khai. Lý do
            nội bộ chỉ lưu vào nhật ký kiểm toán. Trong lúc tạm dừng không cam kết nào hết hạn; khi mở lại, hạn thanh
            toán và ngày nhắc của các cam kết đang chờ được lùi thêm đúng thời gian đã tạm dừng. Tiền vẫn chuyển tới
            được ghi nhận như thường. Đổi ghi chú của một lần tạm dừng chỉ đổi trang dự án; thông báo đã gửi giữ ghi chú
            cũ.
          </InfoTip>
        </div>
      }
    >
      <AdminPaymentRequestsWorkbench workbench={workbench} filteredItems={filteredItems} filters={filters} />
    </AdminPage>
  )
}
