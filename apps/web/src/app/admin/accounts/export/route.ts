import { NextResponse, type NextRequest } from "next/server"

import {
  adminAccountsExportFilename,
  buildAdminAccountsCsv,
  fetchAdminAccountsWorkbench,
  filterAndSortAdminAccounts,
  hasActiveAdminAccountsFilters,
  isAdminAccountsStaffStrict,
  parseAdminAccountsFilters,
} from "@/lib/admin-accounts-workbench"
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
 * Authenticated, strictly finance/admin Receiving-Account Governance CSV export
 * (`GET /admin/accounts/export`, DOS/Give#466).
 *
 * Security & privacy invariants:
 * - Unauthenticated callers receive `401` with all 6 strict private/noindex
 *   headers without touching the database.
 * - Strictly caller-authenticated `dbAs(session.accessToken)` ONLY (ZERO
 *   `dbService()`).
 * - Enforces `FINANCE_ROLES` (`finance`, `admin`) via
 *   `isAdminAccountsStaffStrict(db)` BEFORE any receiving-account query;
 *   authenticated callers outside `FINANCE_ROLES` receive `403` with all 6
 *   private/noindex headers.
 * - Expired/invalid JWTs (`isSessionRejected` / `PGRST301`/`PGRST303`) return
 *   `401`; any DB/RPC failure fails closed with `503` logging only sanitized
 *   `{ code }`.
 * - Serializes governance fields only via UTF-8 BOM + RFC-4180 + formula
 *   neutralization, and NEVER exports `verification_code`.
 */
export async function GET(request: NextRequest) {
  const session = await getSession()
  if (!session) return emptyStatus(401)

  const sp = request.nextUrl.searchParams
  const filters = parseAdminAccountsFilters({
    status: sp.get("status") ?? undefined,
    kind: sp.get("kind") ?? undefined,
    q: sp.get("q") ?? undefined,
    sort: sp.get("sort") ?? undefined,
  })

  try {
    const db = dbAs(session.accessToken)
    const allowed = await isAdminAccountsStaffStrict(db)
    if (!allowed) return emptyStatus(403)

    const workbench = await fetchAdminAccountsWorkbench(db, session.user.id)
    const filtered = filterAndSortAdminAccounts(workbench.items, filters)
    const csv = buildAdminAccountsCsv(filtered)
    const filename = adminAccountsExportFilename(filters)

    const headers: Record<string, string> = {
      ...PRIVATE_NO_STORE_HEADERS,
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${filename}"`,
      "X-Export-Filtered": hasActiveAdminAccountsFilters(filters) ? "true" : "false",
    }

    return new NextResponse(csv, { status: 200, headers })
  } catch (error) {
    if (isSessionRejected(error)) return emptyStatus(401)
    const rawCode = (error as { code?: unknown } | null)?.code
    const code = typeof rawCode === "string" && rawCode.length > 0 ? rawCode : "unknown"
    console.error("admin accounts export failed", { code })
    return emptyStatus(503)
  }
}
