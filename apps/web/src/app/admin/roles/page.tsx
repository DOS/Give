import type { Metadata } from "next"
import { notFound, redirect } from "next/navigation"

import { buttonClass, ButtonLink } from "@/components/ui/Button"
import { DownloadIcon } from "@/components/ui/icons"
import { InfoTip } from "@/components/ui/InfoTip"
import {
  adminRolesExportFilename,
  adminRolesExportHref,
  adminRolesHref,
  fetchAdminRolesWorkbench,
  filterAndSortRoleChanges,
  filterAndSortStaff,
  hasActiveAdminRolesFilters,
  isRolesAdminStrict,
  parseAdminRolesFilters,
  type AdminRolesWorkbenchData,
} from "@/lib/admin-roles-workbench"
import { requireSession } from "@/lib/auth/session"
import { dbAs } from "@/lib/supabase"
import { isSessionRejected } from "@/server/contributions"

import { AdminPage } from "../_components/ui"
import { AdminRolesWorkbench } from "./AdminRolesWorkbench"

export const metadata: Metadata = {
  title: "Phân quyền nhân sự",
  robots: { index: false, follow: false },
}

/**
 * Admin Staff RBAC Directory & Role-Audit Governance Workbench 2.0
 * (`/admin/roles`, DOS/Give#481).
 *
 * Security & privacy invariants:
 * - Strictly caller-authenticated `dbAs(session.accessToken)` ONLY (ZERO `dbService()`).
 * - Strictly `["admin"]`-only RBAC verified via `isRolesAdminStrict(db)` BEFORE
 *   calling `listStaff` or `listRoleChanges`. `finance`, `moderator`, and regular
 *   users receive `notFound()` with ZERO staff/audit queries.
 * - Expired/invalid JWTs (`isSessionRejected` / `PGRST301`/`PGRST303`) cleanly
 *   redirect to `/auth/login?return_path=...`; other DB errors fail closed to
 *   `error.tsx`.
 * - Preserves 100% of `grantRole` (including `confirm_self` self-demotion guard)
 *   and `revokeRole` workflows.
 */
export default async function StaffRolesPage({
  searchParams,
}: {
  searchParams?: Promise<Record<string, string | string[] | undefined>>
} = {}) {
  const filters = parseAdminRolesFilters(searchParams ? await searchParams : {})
  const returnPath = adminRolesHref(filters)
  const session = await requireSession(returnPath)
  const db = dbAs(session.accessToken)

  let allowed = false
  try {
    allowed = await isRolesAdminStrict(db)
  } catch (error) {
    if (isSessionRejected(error)) {
      redirect(`/auth/login?return_path=${encodeURIComponent(returnPath)}`)
    }
    throw error
  }
  if (!allowed) notFound()

  let workbench: AdminRolesWorkbenchData
  try {
    workbench = await fetchAdminRolesWorkbench(db)
  } catch (error) {
    if (isSessionRejected(error)) {
      redirect(`/auth/login?return_path=${encodeURIComponent(returnPath)}`)
    }
    throw error
  }

  const filteredStaff = filterAndSortStaff(workbench.staff, filters)
  const filteredChanges = filterAndSortRoleChanges(workbench.changes, filters, workbench.staff)
  const hasFilters = hasActiveAdminRolesFilters(filters)
  const exportHref = adminRolesExportHref(filters)
  const exportFilename = adminRolesExportFilename(filters)

  return (
    <AdminPage
      title="Phân quyền nhân sự"
      action={
        <>
          <ButtonLink href="/admin/audit" variant="secondary" size="sm">
            Nhật ký kiểm toán
          </ButtonLink>
          <a href={exportHref} download={exportFilename} className={buttonClass({ variant: "secondary", size: "sm" })}>
            <DownloadIcon aria-hidden />
            <span>{hasFilters ? "Tải CSV theo bộ lọc" : "Tải CSV phân quyền"}</span>
          </a>
        </>
      }
      intro={
        <div className="flex items-start gap-2">
          <p className="min-w-0 flex-1">
            Quản lý phân quyền nhân sự và lịch sử thay đổi quyền trên Give; chỉ dành cho quản trị viên.
          </p>
          <InfoTip
            id="admin-roles-governance-info"
            label="Nguyên tắc quản trị phân quyền và dự phòng quản trị viên"
            className="mt-0.5 shrink-0"
          >
            Mỗi lần cấp, đổi hoặc thu quyền đều được ghi vào nhật ký kiểm toán. Cơ sở dữ liệu luôn yêu cầu còn ít nhất
            một quản trị viên, và khuyến nghị duy trì ít nhất hai quản trị viên dự phòng.
          </InfoTip>
        </div>
      }
    >
      <AdminRolesWorkbench
        workbench={workbench}
        filteredStaff={filteredStaff}
        filteredChanges={filteredChanges}
        filters={filters}
        selfUserId={session.user.id}
      />
    </AdminPage>
  )
}
