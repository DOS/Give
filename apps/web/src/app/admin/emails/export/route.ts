import { NextResponse, type NextRequest } from "next/server"

import {
  adminEmailExportFilename,
  buildAdminEmailCsv,
  fetchAdminEmailWorkbench,
  filterAndSortAdminEmailItems,
  hasActiveAdminEmailFilters,
  isAdminOnlyStrict,
  OPS_EXPORT_PRIVATE_HEADERS,
  parseAdminEmailFilters,
} from "@/lib/admin-ops-health-workbench"
import { getSession } from "@/lib/auth/session"
import { dbAs, dbService } from "@/lib/supabase"
import { isSessionRejected } from "@/server/contributions"

export const dynamic = "force-dynamic"

function emptyStatus(status: number) {
  return new NextResponse(null, { status, headers: OPS_EXPORT_PRIVATE_HEADERS })
}

/**
 * Authenticated, strictly admin-only Transactional Email Deliverability Health
 * CSV export (`GET /admin/emails/export`, DOS/Give#467).
 *
 * Security & privacy invariants:
 * - Signed-out callers receive `401` with all 6 strict private/noindex headers
 *   without touching the database or `dbService()`.
 * - Enforces `["admin"]`-only via `isAdminOnlyStrict(dbAs(session.accessToken))`
 *   BEFORE touching `dbService()`; non-admin staff (`finance`, `moderator`) and
 *   regular users receive `403` with all 6 headers and ZERO `dbService()` calls.
 * - Expired/invalid JWTs (`isSessionRejected` / `PGRST301`/`PGRST303`) return
 *   `401`; unexpected DB errors fail closed with `503` (logging only `{ code }`).
 * - Recipient email addresses are STRICTLY masked via `maskEmail` (including
 *   inline emails in `last_error`) — NEVER leaks raw email addresses.
 */
export async function GET(request: NextRequest) {
  const session = await getSession()
  if (!session) return emptyStatus(401)

  const sp = request.nextUrl.searchParams
  const filters = parseAdminEmailFilters({
    view: sp.get("view") ?? undefined,
    kind: sp.get("kind") ?? undefined,
    q: sp.get("q") ?? undefined,
    sort: sp.get("sort") ?? undefined,
  })

  try {
    const allowed = await isAdminOnlyStrict(dbAs(session.accessToken))
    if (!allowed) return emptyStatus(403)

    const workbench = await fetchAdminEmailWorkbench(dbService())
    const filtered = filterAndSortAdminEmailItems(workbench.items, filters)
    const csv = buildAdminEmailCsv(filtered)
    const filename = adminEmailExportFilename(filters)

    const headers: Record<string, string> = {
      ...OPS_EXPORT_PRIVATE_HEADERS,
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${filename}"`,
      "X-Export-Filtered": hasActiveAdminEmailFilters(filters) ? "true" : "false",
      "X-Give-Truncated": workbench.summary.isTruncated ? "true" : "false",
    }

    return new NextResponse(csv, { status: 200, headers })
  } catch (error) {
    if (isSessionRejected(error)) return emptyStatus(401)
    const rawCode = (error as { code?: unknown } | null)?.code
    const code = typeof rawCode === "string" && rawCode.length > 0 ? rawCode : "unknown"
    console.error("admin emails export failed", { code })
    return emptyStatus(503)
  }
}
