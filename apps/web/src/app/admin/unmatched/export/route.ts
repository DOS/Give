import { NextResponse, type NextRequest } from "next/server"

import {
  adminUnmatchedExportFilename,
  buildAdminUnmatchedCsv,
  fetchAdminUnmatchedWorkbench,
  filterAndSortAdminUnmatchedItems,
  hasActiveAdminUnmatchedFilters,
  isFinanceStaffStrict,
  parseAdminUnmatchedFilters,
} from "@/lib/admin-unmatched-workbench"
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
 * Authenticated, strictly finance/admin Unmatched Clearing Reconciliation CSV
 * export (`GET /admin/unmatched/export`, DOS/Give#455).
 *
 * Security, privacy & money invariants:
 * - Signed-out callers receive `401` with all 6 strict private headers without
 *   touching the database.
 * - Strictly caller-authenticated `dbAs(session.accessToken)` ONLY (ZERO `dbService()`).
 * - Enforces `FINANCE_ROLES` (`finance`, `admin`) via `isFinanceStaffStrict`
 *   BEFORE any bank transaction query; non-finance/non-admin callers receive
 *   `404` (never `403`).
 * - Expired/invalid JWTs (`isSessionRejected` / `PGRST301`/`PGRST303`) return
 *   `401`; any DB or RPC failure fails closed with `503` logging only sanitized
 *   `{ code }`.
 * - Strictly zero raw PII: omits `counterparty_name`, masks counterparty and
 *   receiving account numbers, sanitizes emails/phones/account runs out of
 *   descriptions, and serializes via UTF-8 BOM + RFC-4180 + DDE-safe `buildCsv`.
 * - Sets `X-Export-Filtered: true|false` and `X-Give-Truncated: true|false`
 *   plus all 6 strict private no-store headers on every response.
 */
export async function GET(request: NextRequest) {
  const session = await getSession()
  if (!session) return emptyStatus(401)

  const sp = request.nextUrl.searchParams
  const filters = parseAdminUnmatchedFilters({
    status: sp.get("status") ?? undefined,
    bank: sp.get("bank") ?? undefined,
    account: sp.get("account") ?? undefined,
    min_amount: sp.get("min_amount") ?? undefined,
    max_amount: sp.get("max_amount") ?? undefined,
    date_from: sp.get("date_from") ?? undefined,
    date_to: sp.get("date_to") ?? undefined,
    sort: sp.get("sort") ?? undefined,
  })

  try {
    const db = dbAs(session.accessToken)
    const allowed = await isFinanceStaffStrict(db)
    if (!allowed) return emptyStatus(404)

    const workbench = await fetchAdminUnmatchedWorkbench(db, { exportMode: true })
    const filtered = filterAndSortAdminUnmatchedItems(workbench.items, filters)
    const csv = buildAdminUnmatchedCsv(filtered)
    const filename = adminUnmatchedExportFilename(filters)

    const headers: Record<string, string> = {
      ...PRIVATE_NO_STORE_HEADERS,
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${filename}"`,
      "X-Export-Filtered": hasActiveAdminUnmatchedFilters(filters) ? "true" : "false",
      "X-Give-Truncated": workbench.isTruncated ? "true" : "false",
    }

    return new NextResponse(csv, { status: 200, headers })
  } catch (error) {
    if (isSessionRejected(error)) return emptyStatus(401)
    const rawCode = (error as { code?: unknown } | null)?.code
    const code = typeof rawCode === "string" && rawCode.length > 0 ? rawCode : "unknown"
    console.error("admin unmatched export failed", { code })
    return emptyStatus(503)
  }
}
