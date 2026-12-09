import { NextResponse, type NextRequest } from "next/server"

import {
  adminRefundsExportFilename,
  buildAdminRefundsCsv,
  filterAndSortAdminRefunds,
  isFinanceStaffForRefunds,
  loadAdminRefundsWorkbench,
  parseAdminRefundsFilters,
} from "@/lib/admin-refunds-workbench"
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
 * Authenticated, strictly finance/admin Unexplained Outgoing & Refund Command
 * Center CSV export (`GET /admin/refunds/export`, DOS/Give#465).
 *
 * Security & privacy invariants:
 * - Signed-out callers receive `401` with all 6 strict private/noindex headers
 *   without touching the database.
 * - Strictly caller-authenticated `dbAs(session.accessToken)` ONLY (ZERO `dbService()`).
 * - Enforces `FINANCE_ROLES` (`finance`, `admin`) via `isFinanceStaffForRefunds(db)`
 *   BEFORE any bank transaction query; non-finance/non-admin callers receive `403`.
 * - Expired/invalid JWTs (`PGRST301`/`PGRST303`) return `401`; DB/RPC failures
 *   fail closed with `503` logging only sanitized `{ code }`.
 * - Serializes with UTF-8 BOM, RFC-4180 escaping, and CSV formula injection
 *   neutralization (`=`, `+`, `-`, `@`, `\t`, `\r`, `\n`).
 * - Sets `X-Export-Truncated: true` when the scan hit `UNEXPLAINED_SCAN_LIMIT`.
 */
export async function GET(request: NextRequest) {
  const session = await getSession()
  if (!session) return emptyStatus(401)

  const sp = request.nextUrl.searchParams
  const filters = parseAdminRefundsFilters({
    aging: sp.get("aging") ?? undefined,
    status: sp.get("status") ?? undefined,
    q: sp.get("q") ?? undefined,
    sort: sp.get("sort") ?? undefined,
  })

  try {
    const db = dbAs(session.accessToken)
    const allowed = await isFinanceStaffForRefunds(db)
    if (!allowed) return emptyStatus(403)

    const workbench = await loadAdminRefundsWorkbench(db)
    const filtered = filterAndSortAdminRefunds(workbench.items, filters)
    const csv = buildAdminRefundsCsv(filtered)
    const filename = adminRefundsExportFilename()

    const headers: Record<string, string> = {
      ...PRIVATE_NO_STORE_HEADERS,
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${filename}"`,
    }
    if (workbench.truncated) {
      headers["X-Export-Truncated"] = "true"
    }

    return new NextResponse(csv, { status: 200, headers })
  } catch (error) {
    if (isSessionRejected(error)) return emptyStatus(401)
    const rawCode = (error as { code?: unknown } | null)?.code
    const code = typeof rawCode === "string" && rawCode.length > 0 ? rawCode : "unknown"
    console.error("admin refunds export failed", { code })
    return emptyStatus(503)
  }
}
