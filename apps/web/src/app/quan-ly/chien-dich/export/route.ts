import { NextResponse, type NextRequest } from "next/server"

import { getSession } from "@/lib/auth/session"
import {
  buildMyCampaignsCsv,
  filterAndSortMyCampaigns,
  hasActiveMyCampaignsFilters,
  loadMyCampaignsWorkbench,
  myCampaignsExportFilename,
  parseMyCampaignsFilters,
} from "@/lib/my-campaigns-workbench"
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
 * Authenticated Organizer Campaign Portfolio CSV export
 * (`GET /quan-ly/chien-dich/export`, DOS/Give#477).
 *
 * Security, privacy & money invariants:
 * - Unauthenticated requests receive `401` with all 6 private/noindex headers
 *   without touching the database.
 * - Strictly caller-authenticated `dbAs(session.accessToken)` ONLY (ZERO `dbService()`).
 * - Handles expired/invalid JWTs (`isSessionRejected` / `PGRST301`/`PGRST303`) with `401`.
 * - Fails closed with `503` on database errors, logging only a sanitized `{ code }`.
 * - Preserves `#264` owner-only isolation via `loadOrganizerDashboard` (editor rows never
 *   trigger owner-only queries or include owner-only pending action counts).
 * - Emits UTF-8 BOM + RFC-4180 CRLF + formula-neutralized CSV containing ONLY safe
 *   portfolio columns, with all 6 private/noindex headers on EVERY response (`200`, `401`, `503`).
 */
export async function GET(request: NextRequest) {
  const session = await getSession()
  if (!session) return emptyStatus(401)

  const filters = parseMyCampaignsFilters({
    status: request.nextUrl.searchParams.get("status") ?? undefined,
    type: request.nextUrl.searchParams.get("type") ?? undefined,
    role: request.nextUrl.searchParams.get("role") ?? undefined,
    q: request.nextUrl.searchParams.get("q") ?? undefined,
    sort: request.nextUrl.searchParams.get("sort") ?? undefined,
  })

  try {
    const db = dbAs(session.accessToken)
    const portfolio = await loadMyCampaignsWorkbench(db, session.user.id)
    const visibleItems = filterAndSortMyCampaigns(portfolio.items, filters)
    const csv = buildMyCampaignsCsv(visibleItems)
    const filename = myCampaignsExportFilename(filters)

    return new NextResponse(csv, {
      status: 200,
      headers: {
        ...PRIVATE_NO_STORE_HEADERS,
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="${filename}"`,
        "X-Export-Filtered": hasActiveMyCampaignsFilters(filters) ? "true" : "false",
      },
    })
  } catch (error) {
    if (isSessionRejected(error)) return emptyStatus(401)
    const rawCode = (error as { code?: unknown } | null)?.code
    const code = typeof rawCode === "string" && rawCode.length > 0 ? rawCode : "unknown"
    console.warn("my campaigns export failed", { code })
    return emptyStatus(503)
  }
}
