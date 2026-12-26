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
 * Route-scoped A4 portrait print stylesheet for `/admin/roles`
 * (DOS/Give#1357). Kept static and local inside `[data-admin-roles-root]` so
 * `globals.css` stays untouched, unmounts cleanly on navigation, enforces A4
 * portrait margins and dark-on-white ink, hides the `AdminLayout` sidebar,
 * grant-role section, filter/search chrome, capability quick-filter tags, and
 * per-member role-change/revoke disclosures in print, repeats `thead`/`tfoot`
 * across multi-page audit tables without trapping tall containers in
 * `break-inside: avoid`, and keeps KPI/capability cards and individual rows
 * intact.
 */
const ADMIN_ROLES_A4_PRINT_CSS = [
  "@page { size: A4 portrait; margin: 14mm 12mm 16mm 12mm; }",
  "@media print {",
  "  [data-admin-roles-root] {",
  "    background: #ffffff !important;",
  "    color: #111827 !important;",
  "    -webkit-print-color-adjust: exact;",
  "    print-color-adjust: exact;",
  "  }",
  "  .container-page:has([data-admin-roles-root]) {",
  "    display: block !important;",
  "    max-width: none !important;",
  "    padding-inline: 0 !important;",
  "    padding-block: 0 !important;",
  "  }",
  "  .container-page:has([data-admin-roles-root]) > div:not(:has([data-admin-roles-root])) {",
  "    display: none !important;",
  "  }",
  "  .container-page:has([data-admin-roles-root]) > div:has([data-admin-roles-root]) {",
  "    margin-top: 0 !important;",
  "    width: 100% !important;",
  "  }",
  "  [data-admin-roles-root] form,",
  '  [data-admin-roles-root] section[aria-labelledby="grant"],',
  '  [data-admin-roles-root] [data-roles-action="grant"],',
  '  [data-admin-roles-root] section[aria-label="Bộ lọc và tìm kiếm phân quyền"],',
  '  [data-admin-roles-root] [data-roles-disclosure="filters"],',
  '  [data-admin-roles-root] section[aria-labelledby="capabilities"] a,',
  "  [data-admin-roles-root] div:has(> [data-staff-action]),",
  "  [data-admin-roles-root] [data-staff-action],",
  '  [data-admin-roles-root] section[aria-labelledby="staff"] a[href="/admin/roles"],',
  '  [data-admin-roles-root] section[aria-labelledby="changes"] a[href="/admin/roles"] {',
  "    display: none !important;",
  "  }",
  "  [data-admin-roles-root] .overflow-x-auto,",
  '  [data-admin-roles-root] [data-slot="table-container"] {',
  "    overflow: visible !important;",
  "    break-inside: auto !important;",
  "    page-break-inside: auto !important;",
  "  }",
  "  [data-admin-roles-root] ul,",
  "  [data-admin-roles-root] table {",
  "    break-inside: auto !important;",
  "    page-break-inside: auto !important;",
  "  }",
  "  [data-admin-roles-root] table {",
  "    min-width: 0 !important;",
  "    width: 100% !important;",
  "  }",
  "  [data-admin-roles-root] th,",
  "  [data-admin-roles-root] td {",
  "    min-width: 0 !important;",
  "    max-width: none !important;",
  "  }",
  "  [data-admin-roles-root] thead {",
  "    display: table-header-group;",
  "  }",
  "  [data-admin-roles-root] tfoot {",
  "    display: table-footer-group;",
  "  }",
  "  [data-admin-roles-root] h1,",
  "  [data-admin-roles-root] h2,",
  "  [data-admin-roles-root] h3 {",
  "    break-after: avoid;",
  "    page-break-after: avoid;",
  "  }",
  "  [data-admin-roles-root] dl > div,",
  "  [data-admin-roles-root] article,",
  "  [data-admin-roles-root] ul > li,",
  "  [data-admin-roles-root] tr {",
  "    break-inside: avoid;",
  "    page-break-inside: avoid;",
  "  }",
  "}",
].join("\n")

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
    <div data-admin-roles-root="" className="min-w-0">
      <style data-admin-roles-print-css="">{ADMIN_ROLES_A4_PRINT_CSS}</style>
      <AdminPage
        title="Phân quyền nhân sự"
        action={
          <>
            <ButtonLink href="/admin/audit" variant="secondary" size="sm" className="print:hidden">
              Nhật ký kiểm toán
            </ButtonLink>
            <a
              href={exportHref}
              download={exportFilename}
              className={buttonClass({ variant: "secondary", size: "sm", className: "print:hidden" })}
            >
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
              className="mt-0.5 shrink-0 print:hidden"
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
    </div>
  )
}
