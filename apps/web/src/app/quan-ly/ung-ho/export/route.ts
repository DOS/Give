import { NextResponse, type NextRequest } from "next/server"

import { siteOrigin } from "@/lib/auth/origin"
import { getSession } from "@/lib/auth/session"
import {
  backerPledgesExportFilename,
  buildBackerPledgesCsv,
  filterBackerPledges,
  hasActiveBackerPledgesFilters,
  loadBackerPledgesHub,
  parseBackerPledgesFilters,
} from "@/lib/backer-pledges-hub"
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
 * Authenticated personal Zero-PII Backer Pledge Portfolio CSV export
 * (`GET /quan-ly/ung-ho/export`, DOS/Give#453).
 *
 * Security, privacy, and money invariants:
 * - Unauthenticated requests receive `401` with all 6 private/noindex headers
 *   without touching the database.
 * - Reads strictly via caller-authenticated `dbAs(session.accessToken)` under
 *   RLS with explicit `.eq("contributor_user_id", session.user.id)` and
 *   `.eq("kind", "pledge")` using explicit zero-PII column lists ONLY (ZERO
 *   `dbService()`).
 * - Handles expired/invalid JWTs (`isSessionRejected` / `PGRST301`/`PGRST303`)
 *   with `401`.
 * - Fails closed with `503` on database errors, logging only a sanitized error
 *   code (never fabricating an empty CSV).
 * - Bounded `(created_at DESC, id DESC)` keyset scan capped at 5,000 visible
 *   rows (`PGRST103`-safe, exact 5,000 vs 5,001 truncation detection) emitting
 *   `X-Export-Filtered: true|false` and `X-Give-Truncated: true|false`.
 * - Emits UTF-8 BOM + RFC-4180 DDE-safe CSV via `buildCsv(..., { bom: true })`
 *   with strict public campaign/statement link gating and all 6 private/noindex
 *   headers on EVERY response (`200`, `401`, `503`).
 */
export async function GET(request: NextRequest) {
  const session = await getSession()
  if (!session) return emptyStatus(401)

  const filters = parseBackerPledgesFilters({
    status: request.nextUrl.searchParams.get("status") ?? undefined,
    fulfillment: request.nextUrl.searchParams.get("fulfillment") ?? undefined,
    survey: request.nextUrl.searchParams.get("survey") ?? undefined,
  })

  try {
    const db = dbAs(session.accessToken)
    const hub = await loadBackerPledgesHub(db, session.user.id)
    const filtered = filterBackerPledges(hub.items, filters)
    const csv = buildBackerPledgesCsv(filtered, { origin: siteOrigin() })
    const filename = backerPledgesExportFilename(filters)

    const headers: Record<string, string> = {
      ...PRIVATE_NO_STORE_HEADERS,
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${filename}"`,
      "X-Export-Filtered": hasActiveBackerPledgesFilters(filters) ? "true" : "false",
      "X-Give-Truncated": hub.isTruncated ? "true" : "false",
    }

    return new NextResponse(csv, { status: 200, headers })
  } catch (error) {
    if (isSessionRejected(error)) return emptyStatus(401)
    const rawCode = (error as { code?: unknown } | null)?.code
    const code = typeof rawCode === "string" && rawCode.length > 0 ? rawCode : "unknown"
    console.error("backer pledges export failed", code)
    return emptyStatus(503)
  }
}
