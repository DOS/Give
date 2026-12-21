import type { Metadata } from "next"
import { notFound, redirect } from "next/navigation"

import { listStatusEventsByCampaign, type CampaignStatusEvent } from "@/components/campaign/StatusHistory"
import { buttonClass } from "@/components/ui/Button"
import { DownloadIcon } from "@/components/ui/icons"
import { InfoTip } from "@/components/ui/InfoTip"
import { TabNav } from "@/components/ui/Tabs"
import {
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
import { dbAs } from "@/lib/supabase"
import { isSessionRejected } from "@/server/contributions"

import { AdminPage } from "../_components/ui"
import { AdminReportsWorkbench } from "./AdminReportsWorkbench"

export const metadata: Metadata = {
  title: "Báo cáo chiến dịch",
  robots: { index: false, follow: false },
}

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

  return (
    <AdminPage
      title="Báo cáo chiến dịch"
      action={
        <a href={exportHref} download={exportFilename} className={buttonClass({ variant: "secondary", size: "sm" })}>
          <DownloadIcon aria-hidden />
          <span>{hasFilters ? "Tải CSV theo bộ lọc" : "Tải CSV báo cáo"}</span>
        </a>
      }
      intro={
        <div className="flex items-start gap-2">
          <p className="min-w-0 flex-1">
            Xem xét báo cáo chiến dịch công khai và chọn một quyết định áp dụng cho toàn bộ báo cáo chưa chốt của chiến
            dịch đó.
          </p>
          <InfoTip
            id="admin-reports-rules-info"
            label="Quy định xử lý báo cáo chiến dịch và nhật ký kiểm toán"
            className="mt-0.5 shrink-0"
          >
            Bạn có thể hỏi người tổ chức (người tổ chức chỉ nhận câu hỏi trong mục Thông báo, không biết ai báo cáo hay
            nội dung gốc người báo cáo viết), bác bỏ nếu không có vi phạm, tạm dừng chiến dịch đang gây quỹ, hoặc tạm
            dừng yêu cầu thanh toán của dự án có quà tặng đã đạt mục tiêu. Mọi quyết định đều ghi vào nhật ký kiểm toán.
          </InfoTip>
        </div>
      }
    >
      <TabNav
        label="Loại báo cáo"
        items={[
          { href: "/admin/reports", label: "Báo cáo chiến dịch", current: true },
          { href: "/admin/reports/comments", label: "Báo cáo bình luận", current: false },
          { href: "/admin/reports/wishes", label: "Báo cáo lời chúc", current: false },
        ]}
      />

      <AdminReportsWorkbench
        workbench={workbench}
        filters={filters}
        pageSlice={pageSlice}
        filteredResolved={filteredResolved}
        selfId={session.user.id}
        statusEventsByCampaign={statusEventsByCampaign}
      />
    </AdminPage>
  )
}
