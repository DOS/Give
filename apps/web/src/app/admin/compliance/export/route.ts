import { NextResponse, type NextRequest } from "next/server"

import {
  adminComplianceExportFilename,
  applyAdminComplianceFilters,
  buildAdminComplianceCsv,
  fetchAdminComplianceRadar,
  hasActiveAdminComplianceFilters,
  isFinanceStaffStrict,
  parseAdminComplianceFilters,
} from "@/lib/admin-compliance"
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
 * Authenticated, strictly finance/admin Decree 93 Compliance Risk CSV export
 * (DOS/Give#445).
 *
 * Security, privacy & money invariants:
 * - Signed-out callers receive `401` with all strict private headers without
 *   touching the database.
 * - Strictly caller-authenticated `dbAs(session.accessToken)` ONLY (ZERO
 *   `dbService()`).
 * - Enforces `FINANCE_ROLES` (`finance`, `admin`) via `isFinanceStaffStrict`
 *   BEFORE any campaign/ledger query; non-finance/non-admin callers (including
 *   moderators and regular users) receive `404` (never `403`).
 * - Expired/invalid JWTs (`isSessionRejected` / `PGRST301`/`PGRST303`) return
 *   `401`; any DB or RPC failure fails closed with `503` (never swallowing RPC
 *   errors or fabricating `0` risk counts).
 * - Strictly zero-PII columns (only public organizer `display_name`/`handle`
 *   and ledger risk aggregates) serialized via UTF-8 BOM + DDE-safe `buildCsv`.
 * - Sets `X-Export-Filtered: true|false` and `X-Give-Truncated: true|false`
 *   plus all strict private no-store headers on every `200` response.
 */
export async function GET(request: NextRequest) {
  const session = await getSession()
  if (!session) return emptyStatus(401)

  const filters = parseAdminComplianceFilters({
    risk: request.nextUrl.searchParams.get("risk") ?? undefined,
    type: request.nextUrl.searchParams.get("type") ?? undefined,
    status: request.nextUrl.searchParams.get("status") ?? undefined,
    sort: request.nextUrl.searchParams.get("sort") ?? undefined,
  })

  try {
    const db = dbAs(session.accessToken)
    const allowed = await isFinanceStaffStrict(db)
    if (!allowed) return emptyStatus(404)

    const radar = await fetchAdminComplianceRadar(db)
    const filtered = applyAdminComplianceFilters(radar.items, filters)
    const csv = buildAdminComplianceCsv(filtered)
    const filename = adminComplianceExportFilename(filters)

    const headers: Record<string, string> = {
      ...PRIVATE_NO_STORE_HEADERS,
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${filename}"`,
      "X-Export-Filtered": hasActiveAdminComplianceFilters(filters) ? "true" : "false",
      "X-Give-Truncated": radar.isTruncated ? "true" : "false",
    }

    return new NextResponse(csv, { status: 200, headers })
  } catch (error) {
    if (isSessionRejected(error)) return emptyStatus(401)
    const rawCode = (error as { code?: unknown } | null)?.code
    const code = typeof rawCode === "string" && rawCode.length > 0 ? rawCode : "unknown"
    console.error("admin compliance export failed", { code })
    return emptyStatus(503)
  }
}
