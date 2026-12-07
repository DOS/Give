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
 *   Note: because this route strictly forbids `dbService()`, `give.pledge_balances`
 *   (service-role only) is not queried here; refunded/refund_due pledges still
 *   export `0`, while paid pledges export their matched `received_amount`.
 * - Uses deterministic `(created_at DESC, id DESC)` keyset pagination bounded at
 *   5,000 visible rows (streaming replaced-pledge filtering in newest-first order)
 *   with `limit + 1` lookahead (`X-Export-Truncated: true` whenever any additional
 *   visible or unfetched rows exist; zero `COUNT(*)`).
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

    const visibleRows: MyContributionExportRow[] = []
    const seenIds = new Set<string>()
    const seenPledgeCampaigns = new Set<string>()
    let overflowed = false

    const appendBatch = (items: readonly MyContributionExportRow[]): number => {
      let rawAdded = 0
      for (const item of items) {
        if (seenIds.has(item.id)) continue
        seenIds.add(item.id)
        rawAdded += 1

        // Same newest-first semantics as `withoutReplacedPledges`: skip older
        // cancelled pledges superseded by a newer pledge on the same campaign.
        if (item.kind === "pledge") {
          const replaced = item.status === "cancelled" && seenPledgeCampaigns.has(item.campaign_id)
          seenPledgeCampaigns.add(item.campaign_id)
          if (replaced) continue
        }

        if (visibleRows.length < MY_CONTRIBUTION_EXPORT_MAX_ROWS) {
          visibleRows.push(item)
        } else {
          overflowed = true
        }
      }
      return rawAdded
    }

    appendBatch(firstBatch.rows)
    let cursor = firstBatch.nextCursor
    let hasMore = firstBatch.hasMore
    const maxBatches = Math.ceil(MY_CONTRIBUTION_EXPORT_MAX_ROWS / MY_CONTRIBUTION_EXPORT_BATCH_SIZE) + 5
    let batches = 1

    while (hasMore && cursor && visibleRows.length < MY_CONTRIBUTION_EXPORT_MAX_ROWS && batches < maxBatches) {
      const prevCursor = cursor
      const batch = await listMyContributionsKeyset(
        db,
        session.user.id,
        filters,
        cursor,
        MY_CONTRIBUTION_EXPORT_BATCH_SIZE
      )
      batches += 1
      const rawAdded = appendBatch(batch.rows)
      hasMore = batch.hasMore
      cursor = batch.nextCursor
      if (rawAdded === 0 || (cursor && cursor.created_at === prevCursor.created_at && cursor.id === prevCursor.id)) {
        break
      }
    }

    const truncated = overflowed || hasMore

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
