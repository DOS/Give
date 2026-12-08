import { NextResponse, type NextRequest } from "next/server"

import { getSession } from "@/lib/auth/session"
import { getCampaignById } from "@/lib/campaigns"
import { isUuid } from "@/lib/ids"
import { listCampaignTiers } from "@/lib/reward-tiers"
import { dbAs } from "@/lib/supabase"
import {
  buildSupportersRosterCsv,
  listSupportersRosterKeyset,
  parseSupportersRosterFilters,
  SUPPORTERS_EXPORT_BATCH_SIZE,
  SUPPORTERS_EXPORT_MAX_ROWS,
  supportersExportFilename,
  type SupporterRosterRow,
} from "@/lib/supporters-roster"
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
 * Authenticated, strictly owner-only Zero-PII Supporters & Pledges
 * Reconciliation CSV export (DOS/Give#433).
 *
 * Security, privacy, and money invariants:
 * - Unauthenticated requests receive `401` with strict private headers without
 *   touching the database.
 * - Non-UUID campaign ids receive `404` without touching the database.
 * - Enforces DOS/Give#264 owner-only isolation (`campaign.organizer_id ===
 *   session.user.id`) via caller-scoped `dbAs(session.accessToken)` ONLY (ZERO
 *   `dbService()`). Co-organizer editors and non-owners receive `404` (never `403`).
 * - Handles expired/invalid JWTs (`isSessionRejected`) with `401`.
 * - Explicit zero-PII column list; anonymous rows (`is_anonymous === true`)
 *   are ALWAYS masked as `"Người ủng hộ ẩn danh"`.
 * - Honest net-refund accounting: fails closed if `refunds` ledger embed is
 *   missing (returns `503` without emitting partial/gross-only money figures).
 * - Deterministic `(created_at DESC, id DESC)` keyset pagination up to 5,000
 *   rows with `X-Give-Truncated: true|false` and `buildCsv` DDE neutralization.
 */
export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await getSession()
  if (!session) return emptyStatus(401)

  const { id } = await params
  if (!isUuid(id)) return emptyStatus(404)

  try {
    const db = dbAs(session.accessToken)
    const campaign = await getCampaignById(db, id)
    if (!campaign || campaign.organizer_id !== session.user.id) {
      return emptyStatus(404)
    }

    const filters = parseSupportersRosterFilters(
      {
        status: request.nextUrl.searchParams.get("status") ?? undefined,
        tier: request.nextUrl.searchParams.get("tier") ?? undefined,
        q: request.nextUrl.searchParams.get("q") ?? undefined,
      },
      campaign.type
    )

    const initialBatchLimit = Math.min(SUPPORTERS_EXPORT_BATCH_SIZE, SUPPORTERS_EXPORT_MAX_ROWS)
    const [tiers, firstBatch] = await Promise.all([
      campaign.type === "back" ? listCampaignTiers(db, campaign.id) : Promise.resolve([]),
      listSupportersRosterKeyset(db, campaign.id, filters, null, initialBatchLimit),
    ])

    const rows: SupporterRosterRow[] = []
    const seenIds = new Set<string>()
    const appendUnique = (items: readonly SupporterRosterRow[]) => {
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
    const maxBatches = Math.ceil(SUPPORTERS_EXPORT_MAX_ROWS / SUPPORTERS_EXPORT_BATCH_SIZE) + 5
    let batches = 1

    while (hasMore && cursor && rows.length < SUPPORTERS_EXPORT_MAX_ROWS && batches < maxBatches) {
      const remaining = SUPPORTERS_EXPORT_MAX_ROWS - rows.length
      const batchLimit = Math.min(SUPPORTERS_EXPORT_BATCH_SIZE, remaining)
      const prevCursor = cursor
      const batch = await listSupportersRosterKeyset(db, campaign.id, filters, cursor, batchLimit)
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

    const truncated = rows.length > SUPPORTERS_EXPORT_MAX_ROWS || hasMore
    const exportedRows = rows.slice(0, SUPPORTERS_EXPORT_MAX_ROWS)
    const tierTitle = new Map(tiers.map((tier) => [tier.id, tier.title]))
    const csv = buildSupportersRosterCsv(exportedRows, tierTitle)
    const filename = supportersExportFilename(campaign)

    const headers: Record<string, string> = {
      ...PRIVATE_NO_STORE_HEADERS,
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${filename}"`,
      "X-Give-Truncated": truncated ? "true" : "false",
    }

    return new NextResponse(csv, { status: 200, headers })
  } catch (error) {
    if (isSessionRejected(error)) return emptyStatus(401)
    const rawCode = (error as { code?: unknown } | null)?.code
    const code = typeof rawCode === "string" && rawCode.length > 0 ? rawCode : "unknown"
    console.error("supporters roster export failed", code)
    return emptyStatus(503)
  }
}
