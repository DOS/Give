import type { Metadata } from "next"
import { notFound, redirect } from "next/navigation"

import { buttonClass, ButtonLink } from "@/components/ui/Button"
import { DownloadIcon } from "@/components/ui/icons"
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
    <AdminPage
      title="Tài trợ đối ứng 1:1"
      action={
        <>
          <ButtonLink href="/admin/unmatched" variant="secondary" size="sm">
            Giao dịch chưa khớp
          </ButtonLink>
          <a href={exportHref} download={exportFilename} className={buttonClass({ variant: "secondary", size: "sm" })}>
            <DownloadIcon aria-hidden />
            <span>{hasFilters ? "Tải CSV theo bộ lọc" : "Tải CSV tài trợ đối ứng"}</span>
          </a>
        </>
      }
      intro={
        <p>
          Cấu hình cam kết tài trợ đối ứng 1:1 từ doanh nghiệp/nhà tài trợ cho chiến dịch từ thiện và đối soát bằng giao
          dịch tiền vào thực tế trên sao kê ngân hàng. Khi còn mở, hệ thống theo dõi hạn mức và số tiền cộng đồng đủ
          điều kiện; chỉ sau khi tài chính đối soát đúng khoản chuyển khoản thực tế trên sao kê, số tiền thực nhận mới
          được xác nhận hoàn tất và ghi vào nhật ký kiểm toán.
        </p>
      }
    >
      <AdminMatchesWorkbench workbench={workbench} filteredItems={filteredItems} filters={filters} />
    </AdminPage>
  )
}
