import { NextResponse, type NextRequest } from "next/server"

import { siteOrigin } from "@/lib/auth/origin"
import { getSession } from "@/lib/auth/session"
import {
  buildMyContributionsCsv,
  listMyContributionsKeyset,
  MY_CONTRIBUTION_EXPORT_BATCH_SIZE,
  MY_CONTRIBUTION_EXPORT_MAX_ROWS,
  myContributionsExportFilename,
  parseMyContributionFilters,
  type MyContributionExportRow,
} from "@/lib/my-contributions"
import { withoutReplacedPledges } from "@/lib/pledges"
import { dbAs } from "@/lib/supabase"
import { isSessionRejected } from "@/server/contributions"

export const dynamic = "force-dynamic"

const PRIVATE_NO_STORE_HEADERS = {
  "Cache-Control": "private, no-store",
  Vary: "Cookie",
  "Referrer-Policy": "no-referrer",
  "X-Content-Type-Options": "nosniff",
  "X-Robots-Tag": "noindex, nofollow",
}

function emptyStatus(status: number) {
  return new NextResponse(null, { status, headers: PRIVATE_NO_STORE_HEADERS })
}

/**
 * Authenticated personal CSV export of the signed-in caller's own contributions
 * (DOS/Give#379).
 *
 * Security invariants:
 * - Requires an authenticated session (`getSession()`), returning 401 with strict
 *   private no-store headers when signed out without touching the database.
 * - Reads exclusively through `dbAs(session.accessToken)` under RLS with
 *   `.eq("contributor_user_id", session.user.id)` and an explicit column list
 *   (zero `dbService()`, zero `*`, zero shipping addresses or other users' PII).
 * - Uses deterministic `(created_at DESC, id DESC)` keyset pagination bounded at
 *   5,000 rows with `limit + 1` lookahead (`X-Export-Truncated: true` when more
 *   rows exist; zero `COUNT(*)`).
 * - Neutralizes CSV formula injection via `buildCsv` (UTF-8 BOM + RFC-4180).
 * - Applies `Cache-Control: private, no-store`, `Vary: Cookie`,
 *   `Referrer-Policy: no-referrer`, `X-Content-Type-Options: nosniff`, and
 *   `X-Robots-Tag: noindex, nofollow` to EVERY response (200 and all errors).
 */
export async function GET(request: NextRequest) {
  const session = await getSession()
  if (!session) return emptyStatus(401)

  const filters = parseMyContributionFilters({
    type: request.nextUrl.searchParams.get("type") ?? undefined,
    status: request.nextUrl.searchParams.get("status") ?? undefined,
    year: request.nextUrl.searchParams.get("year") ?? undefined,
  })

  try {
    const db = dbAs(session.accessToken)
    const initialBatchLimit = Math.min(MY_CONTRIBUTION_EXPORT_BATCH_SIZE, MY_CONTRIBUTION_EXPORT_MAX_ROWS)
    const firstBatch = await listMyContributionsKeyset(db, session.user.id, filters, null, initialBatchLimit)

    const rows: MyContributionExportRow[] = []
    const seenIds = new Set<string>()
    const appendUnique = (items: readonly MyContributionExportRow[]) => {
      for (const item of items) {
        if (!seenIds.has(item.id)) {
          seenIds.add(item.id)
          rows.push(item)
        }
      }
    }

    appendUnique(firstBatch.rows)
    let cursor = firstBatch.nextCursor
    let hasMore = firstBatch.hasMore
    const maxBatches = Math.ceil(MY_CONTRIBUTION_EXPORT_MAX_ROWS / MY_CONTRIBUTION_EXPORT_BATCH_SIZE) + 5
    let batches = 1

    while (hasMore && cursor && rows.length < MY_CONTRIBUTION_EXPORT_MAX_ROWS && batches < maxBatches) {
      const remaining = MY_CONTRIBUTION_EXPORT_MAX_ROWS - rows.length
      const batchLimit = Math.min(MY_CONTRIBUTION_EXPORT_BATCH_SIZE, remaining)
      const prevCursor = cursor
      const batch = await listMyContributionsKeyset(db, session.user.id, filters, cursor, batchLimit)
      batches += 1
      const before = rows.length
      appendUnique(batch.rows)
      hasMore = batch.hasMore
      cursor = batch.nextCursor
      if (
        rows.length === before ||
        (cursor && cursor.created_at === prevCursor.created_at && cursor.id === prevCursor.id)
      ) {
        break
      }
    }

    const truncated = rows.length > MY_CONTRIBUTION_EXPORT_MAX_ROWS || hasMore
    const boundedRows = rows.slice(0, MY_CONTRIBUTION_EXPORT_MAX_ROWS)
    const visibleRows = withoutReplacedPledges(boundedRows)

    const csv = buildMyContributionsCsv(visibleRows, { origin: siteOrigin() })
    const filename = myContributionsExportFilename(filters)

    const headers: Record<string, string> = {
      ...PRIVATE_NO_STORE_HEADERS,
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${filename}"`,
    }
    if (truncated) {
      headers["X-Export-Truncated"] = "true"
    }

    return new NextResponse(csv, { status: 200, headers })
  } catch (error) {
    if (isSessionRejected(error)) return emptyStatus(401)
    const rawCode = (error as { code?: unknown } | null)?.code
    const code = typeof rawCode === "string" && rawCode.length > 0 ? rawCode : "unknown"
    console.error("my contributions export failed", code)
    return emptyStatus(503)
  }
}
