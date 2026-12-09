import { NextResponse, type NextRequest } from "next/server"

import {
  adminInboundExportFilename,
  buildAdminInboundCsv,
  fetchAdminInboundWorkbench,
  filterAndSortAdminInboundItems,
  hasActiveAdminInboundFilters,
  isFinanceOrAdminStrict,
  OPS_EXPORT_PRIVATE_HEADERS,
  parseAdminInboundFilters,
} from "@/lib/admin-ops-health-workbench"
import { getSession } from "@/lib/auth/session"
import { dbAs } from "@/lib/supabase"
import { isSessionRejected } from "@/server/contributions"

export const dynamic = "force-dynamic"

function emptyStatus(status: number) {
  return new NextResponse(null, { status, headers: OPS_EXPORT_PRIVATE_HEADERS })
}

/**
 * Authenticated, strictly finance/admin Parked Inbound Bank Feeds CSV export
 * (`GET /admin/inbound/export`, DOS/Give#467).
 *
 * Security & privacy invariants:
 * - Signed-out callers receive `401` with all 6 strict private/noindex headers
 *   without touching the database.
 * - Strictly caller-authenticated `dbAs(session.accessToken)` ONLY (ZERO `dbService()`).
 * - Enforces `FINANCE_ROLES` (`finance`, `admin`) via `isFinanceOrAdminStrict`
 *   BEFORE any parked-event query; non-finance/non-admin callers (including
 *   moderator-only staff and regular users) receive `403` with all 6 headers.
 * - Never queries `audit_log` or `listStaff` and never exports raw payloads or
 *   admin-only audit records.
 * - Expired/invalid JWTs (`isSessionRejected` / `PGRST301`/`PGRST303`) return
 *   `401`; unexpected DB errors fail closed with `503` (logging only `{ code }`).
 */
export async function GET(request: NextRequest) {
  const session = await getSession()
  if (!session) return emptyStatus(401)

  const sp = request.nextUrl.searchParams
  const filters = parseAdminInboundFilters({
    channel: sp.get("channel") ?? undefined,
    error: sp.get("error") ?? undefined,
    q: sp.get("q") ?? undefined,
    sort: sp.get("sort") ?? undefined,
  })

  try {
    const db = dbAs(session.accessToken)
    const allowed = await isFinanceOrAdminStrict(db)
    if (!allowed) return emptyStatus(403)

    const workbench = await fetchAdminInboundWorkbench(db)
    const filtered = filterAndSortAdminInboundItems(workbench.items, filters)
    const csv = buildAdminInboundCsv(filtered)
    const filename = adminInboundExportFilename(filters)

    const headers: Record<string, string> = {
      ...OPS_EXPORT_PRIVATE_HEADERS,
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${filename}"`,
      "X-Export-Filtered": hasActiveAdminInboundFilters(filters) ? "true" : "false",
      "X-Give-Truncated": workbench.summary.isTruncated ? "true" : "false",
    }

    return new NextResponse(csv, { status: 200, headers })
  } catch (error) {
    if (isSessionRejected(error)) return emptyStatus(401)
    const rawCode = (error as { code?: unknown } | null)?.code
    const code = typeof rawCode === "string" && rawCode.length > 0 ? rawCode : "unknown"
    console.error("admin inbound export failed", { code })
    return emptyStatus(503)
  }
}
