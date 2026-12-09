import { NextResponse, type NextRequest } from "next/server"

import {
  ambassadorHubExportFilename,
  buildAmbassadorLinksCsv,
  filterAndSortAmbassadorLinks,
  parseAmbassadorHubFilters,
} from "@/lib/ambassador-hub"
import { listMyAmbassadorLinks } from "@/lib/ambassadors"
import { siteOrigin } from "@/lib/auth/origin"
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
 * Authenticated Zero-PII CSV export of the signed-in caller's ambassador links
 * and net matched aggregates (`/me/ambassadors/export`, DOS/Give#443).
 *
 * Security, privacy & Decree 93 invariants:
 * - Requires an authenticated session (`getSession()`), returning `401` with
 *   strict private no-store headers without touching the database.
 * - Reads exclusively through caller-scoped `dbAs(session.accessToken)` via
 *   `give.list_my_ambassador_links()` (ZERO `dbService()`, ZERO donor PII).
 * - Maps expired/rejected JWT (`isSessionRejected`) to `401` and any other DB
 *   error to `503` (fails closed; never returns a fake empty `200` CSV).
 * - Emits UTF-8 BOM + RFC-4180 DDE-neutralized CSV via `buildCsv` with strict
 *   public/live URL gating and all private headers on EVERY response.
 */
export async function GET(request: NextRequest) {
  const session = await getSession()
  if (!session) return emptyStatus(401)

  const filters = parseAmbassadorHubFilters({
    status: request.nextUrl.searchParams.get("status") ?? undefined,
    type: request.nextUrl.searchParams.get("type") ?? undefined,
    sort: request.nextUrl.searchParams.get("sort") ?? undefined,
  })

  try {
    const db = dbAs(session.accessToken)
    const links = await listMyAmbassadorLinks(db)
    const filtered = filterAndSortAmbassadorLinks(links, filters)
    const csv = buildAmbassadorLinksCsv(filtered, { origin: siteOrigin() })
    const filename = ambassadorHubExportFilename(filters)

    return new NextResponse(csv, {
      status: 200,
      headers: {
        ...PRIVATE_NO_STORE_HEADERS,
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="${filename}"`,
      },
    })
  } catch (error) {
    if (isSessionRejected(error)) return emptyStatus(401)
    const rawCode = (error as { code?: unknown } | null)?.code
    const code = typeof rawCode === "string" && rawCode.length > 0 ? rawCode : "unknown"
    console.error("my ambassadors export failed", code)
    return emptyStatus(503)
  }
}
