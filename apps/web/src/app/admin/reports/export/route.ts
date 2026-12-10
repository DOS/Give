import { NextResponse, type NextRequest } from "next/server"

import {
  adminReportsExportFilename,
  buildAdminReportsCsv,
  fetchAdminReportsWorkbench,
  filterAndSortUnresolvedReports,
  filterResolvedReports,
  hasActiveAdminReportsFilters,
  isReportsModerationStaffStrict,
  parseAdminReportsFilters,
} from "@/lib/admin-reports-workbench"
import { getSession } from "@/lib/auth/session"
import { dbAs } from "@/lib/supabase"
import { isSessionRejected } from "@/server/contributions"

export const dynamic = "force-dynamic"

const PRIVATE_NO_STORE_HEADERS = {
  "Cache-Control": "private, no-store, max-age=0",
  Pragma: "no-cache",
  Vary: "Cookie",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer",
  "X-Robots-Tag": "noindex, nofollow",
} as const

function emptyStatus(status: number) {
  return new NextResponse(null, { status, headers: PRIVATE_NO_STORE_HEADERS })
}

/**
 * Authenticated, strictly moderator/admin-gated Campaign Reports Moderation
 * Governance CSV export (`GET /admin/reports/export`, DOS/Give#480).
 *
 * Security & privacy invariants:
 * - Signed-out callers receive `401` with all 6 strict private/noindex headers
 *   without touching the database.
 * - Strictly caller-authenticated `dbAs(session.accessToken)` ONLY (ZERO `dbService()`).
 * - Non-moderation callers (including finance-only staff and regular users)
 *   receive `403` with all 6 strict private/noindex headers BEFORE any report or
 *   campaign query.
 * - Expired/invalid JWTs (`isSessionRejected` / `PGRST301`/`PGRST303`) on RBAC or
 *   data queries return `401`; unexpected DB failures fail closed with `503`
 *   logging only sanitized `{ code }`.
 * - REPORTER ANONYMITY: emits ONLY campaign/organizer/moderation governance fields
 *   (UTF-8 BOM, RFC-4180 CRLF, formula-safe); ZERO reporter user IDs, emails,
 *   or identities.
 */
export async function GET(request: NextRequest) {
  const session = await getSession()
  if (!session) return emptyStatus(401)

  const sp = request.nextUrl.searchParams
  const filters = parseAdminReportsFilters({
    triage: sp.get("triage") ?? undefined,
    reason: sp.get("reason") ?? undefined,
    q: sp.get("q") ?? undefined,
    sort: sp.get("sort") ?? undefined,
  })

  try {
    const db = dbAs(session.accessToken)
    if (!(await isReportsModerationStaffStrict(db))) return emptyStatus(403)

    const workbench = await fetchAdminReportsWorkbench(db)
    const unresolved = filterAndSortUnresolvedReports(workbench.unresolved, filters)
    const resolved = filters.triage === "all" ? filterResolvedReports(workbench.resolved, filters) : []
    const csv = buildAdminReportsCsv({ unresolved, resolved })
    const filename = adminReportsExportFilename(filters)

    const headers: Record<string, string> = {
      ...PRIVATE_NO_STORE_HEADERS,
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${filename}"`,
      "X-Export-Filtered": hasActiveAdminReportsFilters(filters) ? "true" : "false",
      "X-Give-Truncated": workbench.isTruncated ? "true" : "false",
    }

    return new NextResponse(csv, { status: 200, headers })
  } catch (error) {
    if (isSessionRejected(error)) return emptyStatus(401)
    const rawCode = (error as { code?: unknown } | null)?.code
    const code = typeof rawCode === "string" && rawCode.length > 0 ? rawCode : "unknown"
    console.error("admin reports export failed", { code })
    return emptyStatus(503)
  }
}
