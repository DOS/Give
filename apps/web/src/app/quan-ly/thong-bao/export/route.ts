import { NextResponse, type NextRequest } from "next/server"

import { getSession } from "@/lib/auth/session"
import {
  buildNoticesCsv,
  hasActiveNoticeWorkbenchFilters,
  loadNoticesForExport,
  noticesExportFilename,
  parseNoticeWorkbenchFilters,
} from "@/lib/notices-workbench"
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
 * Authenticated personal Notification History CSV export
 * (`GET /quan-ly/thong-bao/export`, DOS/Give#469).
 *
 * Security, privacy & money invariants:
 * - Unauthenticated requests receive `401` with all 6 private/noindex headers
 *   without touching the database.
 * - Strictly caller-authenticated `dbAs(session.accessToken)` ONLY (ZERO `dbService()`),
 *   explicitly scoped with `.eq("user_id", session.user.id)` under RLS.
 * - Enforces `stoppedNoticeCampaigns` fail-closed before rendering notice titles,
 *   bodies, or links into CSV (never exporting stale payment CTAs).
 * - Handles expired/invalid JWTs (`isSessionRejected` / `PGRST301`/`PGRST303`) with `401`.
 * - Fails closed with `503` on database errors, logging only a sanitized error code.
 * - Bounded `(created_at DESC, id DESC)` scan capped at 1,000 rows with exact `+1`
 *   truncation detection emitting `X-Export-Truncated: true|false` and
 *   `X-Export-Filtered: true|false`.
 * - Emits UTF-8 BOM + RFC-4180 formula-neutralized CSV containing ONLY user-visible
 *   rendered fields (never raw internal payload JSON or tokens), with all 6 private
 *   headers on EVERY response (`200`, `401`, `503`).
 */
export async function GET(request: NextRequest) {
  const session = await getSession()
  if (!session) return emptyStatus(401)

  const filters = parseNoticeWorkbenchFilters({
    status: request.nextUrl.searchParams.get("status") ?? undefined,
    topic: request.nextUrl.searchParams.get("topic") ?? undefined,
    window: request.nextUrl.searchParams.get("window") ?? undefined,
    q: request.nextUrl.searchParams.get("q") ?? undefined,
  })

  try {
    const db = dbAs(session.accessToken)
    const { items, isTruncated, isScanCapped } = await loadNoticesForExport(db, session.user.id, filters)
    const csv = buildNoticesCsv(items)
    const filename = noticesExportFilename(filters)

    return new NextResponse(csv, {
      status: 200,
      headers: {
        ...PRIVATE_NO_STORE_HEADERS,
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="${filename}"`,
        "X-Export-Filtered": hasActiveNoticeWorkbenchFilters(filters) ? "true" : "false",
        "X-Export-Truncated": isTruncated ? "true" : "false",
        ...(isScanCapped ? { "X-Export-Scan-Capped": "true" } : {}),
      },
    })
  } catch (error) {
    if (isSessionRejected(error)) return emptyStatus(401)
    const rawCode = (error as { code?: unknown } | null)?.code
    const code = typeof rawCode === "string" && rawCode.length > 0 ? rawCode : "unknown"
    console.warn("notices export failed", { code })
    return emptyStatus(503)
  }
}
