import { NextResponse, type NextRequest } from "next/server"

import {
  adminOwnTransfersExportFilename,
  buildAdminOwnTransfersCsv,
  fetchAdminOwnTransfersWorkbench,
  filterAndSortAdminOwnTransfers,
  hasActiveAdminOwnTransfersFilters,
  isSwapsFinanceStaffStrict,
  parseAdminOwnTransfersFilters,
  SWAPS_EXPORT_PRIVATE_HEADERS,
} from "@/lib/admin-swaps-workbench"
import { getSession } from "@/lib/auth/session"
import { dbAs } from "@/lib/supabase"
import { isSessionRejected } from "@/server/contributions"

export const dynamic = "force-dynamic"

function emptyStatus(status: number) {
  return new NextResponse(null, { status, headers: SWAPS_EXPORT_PRIVATE_HEADERS })
}

/**
 * Authenticated, strictly finance/admin Own-Transfer Reconciliation CSV export
 * (`GET /admin/own-transfers/export`, DOS/Give#479).
 *
 * Security & privacy invariants:
 * - Signed-out callers receive `401` with all 6 strict private/noindex headers
 *   without touching the database.
 * - Strictly caller-authenticated `dbAs(session.accessToken)` ONLY (ZERO `dbService()`).
 * - Enforces `FINANCE_ROLES` (`finance`, `admin`) via `isSwapsFinanceStaffStrict(db)`
 *   BEFORE any swap/transfer query; callers outside `FINANCE_ROLES` receive `403`
 *   with all 6 strict private/noindex headers.
 * - Expired/invalid JWTs (`PGRST301`/`PGRST303`) return `401`; DB/RPC errors
 *   fail closed with `503` logging only sanitized `{ code }`.
 * - Serializes reconciliation rows via UTF-8 BOM + RFC-4180 + formula neutralization.
 */
export async function GET(request: NextRequest) {
  const session = await getSession()
  if (!session) return emptyStatus(401)

  const sp = request.nextUrl.searchParams
  const filters = parseAdminOwnTransfersFilters({
    state: sp.get("state") ?? undefined,
    q: sp.get("q") ?? undefined,
    sort: sp.get("sort") ?? undefined,
  })

  try {
    const db = dbAs(session.accessToken)
    const allowed = await isSwapsFinanceStaffStrict(db)
    if (!allowed) return emptyStatus(403)

    const workbench = await fetchAdminOwnTransfersWorkbench(db, session.user.id)
    const filtered = filterAndSortAdminOwnTransfers(workbench.items, filters)
    const csv = buildAdminOwnTransfersCsv(filtered)
    const filename = adminOwnTransfersExportFilename(filters)

    const headers: Record<string, string> = {
      ...SWAPS_EXPORT_PRIVATE_HEADERS,
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${filename}"`,
      "X-Export-Filtered": hasActiveAdminOwnTransfersFilters(filters) ? "true" : "false",
    }

    return new NextResponse(csv, { status: 200, headers })
  } catch (error) {
    if (isSessionRejected(error)) return emptyStatus(401)
    const rawCode = (error as { code?: unknown } | null)?.code
    const code = typeof rawCode === "string" && rawCode.length > 0 ? rawCode : "unknown"
    console.error("admin own transfers export failed", { code })
    return emptyStatus(503)
  }
}
