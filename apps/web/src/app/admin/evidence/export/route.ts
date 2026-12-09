import { NextResponse, type NextRequest } from "next/server"

import {
  adminEvidenceExportFilename,
  buildAdminEvidenceCsv,
  fetchAdminEvidenceWorkbench,
  filterAdminEvidenceItems,
  hasActiveAdminEvidenceFilters,
  isEvidenceModeratorStrict,
  parseAdminEvidenceFilters,
} from "@/lib/admin-evidence-workbench"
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
 * Authenticated, strictly moderator/admin Decree 13 & Decree 93 Disbursement
 * Evidence Moderation CSV export (DOS/Give#456).
 *
 * Security & privacy invariants:
 * - Signed-out callers receive `401` with all 6 strict private/noindex headers
 *   without touching the database.
 * - Strictly caller-authenticated `dbAs(session.accessToken)` ONLY (ZERO `dbService()`).
 * - Enforces `MODERATION_ROLES` (`moderator`, `admin`) via `isEvidenceModeratorStrict`
 *   BEFORE any evidence/report query; non-moderator/non-admin callers (including
 *   finance-only staff and regular users) receive `404` (never `403`).
 * - Expired/invalid JWTs (`isSessionRejected` / `PGRST301`/`PGRST303`) return `401`;
 *   any DB/RPC failure fails closed with `503` (logging only sanitized `{ code }`).
 * - Strictly zero reporter PII columns serialized via UTF-8 BOM + DDE-safe `buildCsv`.
 * - Sets `X-Export-Filtered: true|false` and `X-Give-Truncated: true|false` plus
 *   all 6 strict private/noindex headers on every response (`200`/`401`/`404`/`503`).
 */
export async function GET(request: NextRequest) {
  const session = await getSession()
  if (!session) return emptyStatus(401)

  const filters = parseAdminEvidenceFilters({
    status: request.nextUrl.searchParams.get("status") ?? undefined,
    kind: request.nextUrl.searchParams.get("kind") ?? undefined,
    campaign: request.nextUrl.searchParams.get("campaign") ?? undefined,
  })

  try {
    const db = dbAs(session.accessToken)
    const allowed = await isEvidenceModeratorStrict(db)
    if (!allowed) return emptyStatus(404)

    const workbench = await fetchAdminEvidenceWorkbench(db)
    const filtered = filterAdminEvidenceItems(workbench.items, filters)
    const csv = buildAdminEvidenceCsv(filtered)
    const filename = adminEvidenceExportFilename(filters)

    const headers: Record<string, string> = {
      ...PRIVATE_NO_STORE_HEADERS,
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${filename}"`,
      "X-Export-Filtered": hasActiveAdminEvidenceFilters(filters) ? "true" : "false",
      "X-Give-Truncated": workbench.isTruncated ? "true" : "false",
    }

    return new NextResponse(csv, { status: 200, headers })
  } catch (error) {
    if (isSessionRejected(error)) return emptyStatus(401)
    const rawCode = (error as { code?: unknown } | null)?.code
    const code = typeof rawCode === "string" && rawCode.length > 0 ? rawCode : "unknown"
    console.error("admin evidence export failed", { code })
    return emptyStatus(503)
  }
}
