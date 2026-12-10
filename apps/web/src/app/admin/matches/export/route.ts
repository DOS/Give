import { NextResponse, type NextRequest } from "next/server"

import {
  adminMatchesExportFilename,
  buildAdminMatchesCsv,
  fetchAdminMatchesForExport,
  filterAndSortAdminMatches,
  hasActiveAdminMatchesFilters,
  isMatchesFinanceStaffStrict,
  MATCHES_EXPORT_PRIVATE_HEADERS,
  parseAdminMatchesFilters,
} from "@/lib/admin-matches-workbench"
import { getSession } from "@/lib/auth/session"
import { dbAs } from "@/lib/supabase"
import { isSessionRejected } from "@/server/contributions"

export const dynamic = "force-dynamic"

function emptyStatus(status: number) {
  return new NextResponse(null, { status, headers: MATCHES_EXPORT_PRIVATE_HEADERS })
}

/**
 * Authenticated, strictly finance/admin Corporate Sponsor Matching CSV export
 * (`GET /admin/matches/export`, DOS/Give#491).
 *
 * Security & privacy invariants:
 * - Signed-out callers receive `401` with all 6 strict private/noindex headers
 *   without touching the database.
 * - Strictly caller-authenticated `dbAs(session.accessToken)` ONLY (ZERO `dbService()`).
 * - Enforces `FINANCE_ROLES` (`finance`, `admin`) via `isMatchesFinanceStaffStrict(db)`
 *   BEFORE any match query; callers outside `FINANCE_ROLES` receive `403` with
 *   all 6 strict private/noindex headers.
 * - Expired/invalid JWTs (`PGRST301`/`PGRST303`) return `401`; DB/RPC errors
 *   fail closed with `503` logging only sanitized `{ code }`.
 * - Serializes governance & reconciliation fields via UTF-8 BOM + RFC-4180 CRLF
 *   + DDE formula neutralization with zero staff/organizer UUIDs.
 */
export async function GET(request: NextRequest) {
  const session = await getSession()
  if (!session) return emptyStatus(401)

  const sp = request.nextUrl.searchParams
  const filters = parseAdminMatchesFilters({
    status: sp.get("status") ?? undefined,
    q: sp.get("q") ?? undefined,
    sort: sp.get("sort") ?? undefined,
  })

  try {
    const db = dbAs(session.accessToken)
    const allowed = await isMatchesFinanceStaffStrict(db)
    if (!allowed) return emptyStatus(403)

    const workbench = await fetchAdminMatchesForExport(db, session.user.id)
    const filtered = filterAndSortAdminMatches(workbench.items, filters)
    const csv = buildAdminMatchesCsv(filtered)
    const filename = adminMatchesExportFilename(filters)

    const headers: Record<string, string> = {
      ...MATCHES_EXPORT_PRIVATE_HEADERS,
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${filename}"`,
      "X-Export-Filtered": hasActiveAdminMatchesFilters(filters) ? "true" : "false",
    }

    return new NextResponse(csv, { status: 200, headers })
  } catch (error) {
    if (isSessionRejected(error)) return emptyStatus(401)
    const rawCode = (error as { code?: unknown } | null)?.code
    const code = typeof rawCode === "string" && rawCode.length > 0 ? rawCode : "unknown"
    console.error("admin matches export failed", { code })
    return emptyStatus(503)
  }
}
