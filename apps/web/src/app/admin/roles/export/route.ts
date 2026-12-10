import { NextResponse, type NextRequest } from "next/server"

import {
  ADMIN_ROLES_PRIVATE_HEADERS,
  adminRolesExportFilename,
  buildAdminRolesCsv,
  fetchAdminRolesWorkbench,
  filterAndSortRoleChanges,
  filterAndSortStaff,
  hasActiveAdminRolesFilters,
  isRolesAdminStrict,
  parseAdminRolesFilters,
} from "@/lib/admin-roles-workbench"
import { getSession } from "@/lib/auth/session"
import { dbAs } from "@/lib/supabase"
import { isSessionRejected } from "@/server/contributions"

export const dynamic = "force-dynamic"

function emptyStatus(status: number) {
  return new NextResponse(null, { status, headers: ADMIN_ROLES_PRIVATE_HEADERS })
}

/**
 * Authenticated, strictly `["admin"]`-only Staff RBAC Directory & Role-Audit
 * Governance CSV export (`GET /admin/roles/export`, DOS/Give#481).
 *
 * Security & privacy invariants:
 * - Signed-out callers receive `401` with all 6 strict private/noindex headers
 *   without touching the database.
 * - Strictly caller-authenticated `dbAs(session.accessToken)` ONLY (ZERO `dbService()`).
 * - Enforces `["admin"]`-only via `isRolesAdminStrict(db)` BEFORE calling
 *   `listStaff` or `listRoleChanges`; `finance`, `moderator`, and regular users
 *   receive `403` with all 6 headers and ZERO staff/audit queries.
 * - Expired/invalid JWTs (`isSessionRejected` / `PGRST301`/`PGRST303`) return
 *   `401`; unexpected DB errors fail closed with `503` logging only sanitized `{ code }`.
 * - Serializes UTF-8 BOM, RFC-4180 CRLF, formula-neutralized governance rows.
 */
export async function GET(request: NextRequest) {
  const session = await getSession()
  if (!session) return emptyStatus(401)

  const sp = request.nextUrl.searchParams
  const filters = parseAdminRolesFilters({
    role: sp.get("role") ?? undefined,
    action: sp.get("action") ?? undefined,
    q: sp.get("q") ?? undefined,
    sort: sp.get("sort") ?? undefined,
  })

  try {
    const db = dbAs(session.accessToken)
    const allowed = await isRolesAdminStrict(db)
    if (!allowed) return emptyStatus(403)

    const workbench = await fetchAdminRolesWorkbench(db)
    const filteredStaff = filterAndSortStaff(workbench.staff, filters)
    const filteredChanges = filterAndSortRoleChanges(workbench.changes, filters, workbench.staff)
    const csv = buildAdminRolesCsv({
      staff: filteredStaff,
      changes: filteredChanges,
      allStaff: workbench.staff,
    })
    const filename = adminRolesExportFilename(filters)

    const headers: Record<string, string> = {
      ...ADMIN_ROLES_PRIVATE_HEADERS,
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${filename}"`,
      "X-Export-Filtered": hasActiveAdminRolesFilters(filters) ? "true" : "false",
    }

    return new NextResponse(csv, { status: 200, headers })
  } catch (error) {
    if (isSessionRejected(error)) return emptyStatus(401)
    const rawCode = (error as { code?: unknown } | null)?.code
    const code = typeof rawCode === "string" && rawCode.length > 0 ? rawCode : "unknown"
    console.error("admin roles export failed", { code })
    return emptyStatus(503)
  }
}
