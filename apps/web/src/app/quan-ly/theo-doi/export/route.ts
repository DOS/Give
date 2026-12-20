import { NextResponse, type NextRequest } from "next/server"

import { getSession } from "@/lib/auth/session"
import {
  buildFollowingWatchlistCsv,
  followingExportFilename,
  hasActiveFollowingFilters,
  loadFollowingExportData,
  parseFollowingWorkbenchFilters,
} from "@/lib/following-workbench"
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
 * Authenticated personal Followed Watchlist CSV export
 * (`GET /quan-ly/theo-doi/export`, DOS/Give#478).
 *
 * Security, privacy & money invariants:
 * - Unauthenticated requests receive `401` with all 6 private/noindex headers
 *   without touching the database.
 * - Strictly caller-authenticated `dbAs(session.accessToken)` ONLY (ZERO `dbService()`).
 * - Handles expired/invalid JWTs (`isSessionRejected` / `PGRST301`/`PGRST303`) with `401`.
 * - Fails closed with `503` on database errors, logging only a sanitized error code.
 * - Emits UTF-8 BOM + RFC-4180 CRLF formula-neutralized CSV containing ONLY safe
 *   public-facing watchlist fields (never `campaign_id`, `organizer_id`, `user_id`,
 *   private paths, reserved organizer handles, or non-public/prelaunch raised totals),
 *   with all 6 private headers on EVERY response (`200`, `401`, `503`).
 */
export async function GET(request: NextRequest) {
  const session = await getSession()
  if (!session) return emptyStatus(401)

  const filters = parseFollowingWorkbenchFilters({
    status: request.nextUrl.searchParams.get("status") ?? undefined,
    type: request.nextUrl.searchParams.get("type") ?? undefined,
    supported: request.nextUrl.searchParams.get("supported") ?? undefined,
    q: request.nextUrl.searchParams.get("q") ?? undefined,
    sort: request.nextUrl.searchParams.get("sort") ?? undefined,
  })

  try {
    const db = dbAs(session.accessToken)
    const now = new Date()
    const { campaigns, organizers } = await loadFollowingExportData(db, filters, { now })
    const csv = buildFollowingWatchlistCsv(campaigns, organizers, now)
    const filename = followingExportFilename(filters, now)

    return new NextResponse(csv, {
      status: 200,
      headers: {
        ...PRIVATE_NO_STORE_HEADERS,
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="${filename}"`,
        "X-Export-Filtered": hasActiveFollowingFilters(filters) ? "true" : "false",
      },
    })
  } catch (error) {
    if (isSessionRejected(error)) return emptyStatus(401)
    const rawCode = (error as { code?: unknown } | null)?.code
    const code = typeof rawCode === "string" && rawCode.length > 0 ? rawCode : "unknown"
    console.warn("following export failed", { code })
    return emptyStatus(503)
  }
}
