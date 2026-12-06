import { NextResponse, type NextRequest } from "next/server"

import { getCampaignBySlug, isPublicStatus } from "@/lib/campaigns"
import { buildCsv, csvFilenameSlug } from "@/lib/csv"
import { SLUG_PATTERN } from "@/lib/slug"
import {
  getMoneyTotals,
  listStatementKeyset,
  listStatementPairs,
  parseStatementParams,
  STATEMENT_CSV_HEADERS,
  STATEMENT_EXPORT_BATCH_SIZE,
  STATEMENT_EXPORT_MAX_ROWS,
  statementCsvRow,
  type StatementPair,
  type StatementRow,
} from "@/lib/statement"
import { dbAs } from "@/lib/supabase"

export const dynamic = "force-dynamic"

const PAIR_IDS_PER_REQUEST = 100

const NO_STORE_HEADERS = {
  "Cache-Control": "no-store",
  "X-Content-Type-Options": "nosniff",
  "X-Robots-Tag": "noindex, nofollow",
}

function emptyStatus(status: number) {
  return new NextResponse(null, { status, headers: NO_STORE_HEADERS })
}

/**
 * Public CSV export of a campaign's `give.public_statement` rows (DOS/Give#336).
 *
 * Security invariants:
 * - Reads strictly through the anonymous `dbAs()` client with explicit column lists.
 * - Requires `isPublicStatus(campaign.status)` (404 for drafts, pre-launch
 *   `approved` teasers, suspended, cancelled, or missing campaigns) and public totals.
 * - Neutralizes CSV formula injection via `buildCsv` and exports only public
 *   statement fields shown on `StatementPage` (zero donor PII, zero private
 *   bank account numbers, and zero evidence URLs).
 */
export async function GET(request: NextRequest, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params
  if (!SLUG_PATTERN.test(slug) || slug.length > 80) return emptyStatus(404)

  const { filter, milestone, category, from, to, q } = parseStatementParams({
    filter: request.nextUrl.searchParams.get("filter") ?? undefined,
    milestone: request.nextUrl.searchParams.get("milestone") ?? undefined,
    category: request.nextUrl.searchParams.get("category") ?? undefined,
    from: request.nextUrl.searchParams.get("from") ?? undefined,
    to: request.nextUrl.searchParams.get("to") ?? undefined,
    q: request.nextUrl.searchParams.get("q") ?? undefined,
  })
  const searchFilters = { milestone, category, from, to, q }

  try {
    const db = dbAs()
    const campaign = await getCampaignBySlug(db, slug)
    if (!campaign || !isPublicStatus(campaign.status)) return emptyStatus(404)

    const initialBatchLimit = Math.min(STATEMENT_EXPORT_BATCH_SIZE, STATEMENT_EXPORT_MAX_ROWS)
    const [totals, firstBatch] = await Promise.all([
      getMoneyTotals(db, campaign.id),
      listStatementKeyset(db, campaign.id, filter, null, initialBatchLimit, searchFilters),
    ])
    if (!totals) return emptyStatus(404)

    const rows: StatementRow[] = []
    const seenIds = new Set<string>()
    const appendUnique = (items: readonly StatementRow[]) => {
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
    const maxBatches = Math.ceil(STATEMENT_EXPORT_MAX_ROWS / STATEMENT_EXPORT_BATCH_SIZE) + 5
    let batches = 1

    while (hasMore && cursor && rows.length < STATEMENT_EXPORT_MAX_ROWS && batches < maxBatches) {
      const remaining = STATEMENT_EXPORT_MAX_ROWS - rows.length
      const batchLimit = Math.min(STATEMENT_EXPORT_BATCH_SIZE, remaining)
      const prevCursor = cursor
      const batch = await listStatementKeyset(db, campaign.id, filter, cursor, batchLimit, searchFilters)
      batches += 1
      const before = rows.length
      appendUnique(batch.rows)
      hasMore = batch.hasMore
      cursor = batch.nextCursor
      if (
        rows.length === before ||
        (cursor && cursor.booked_at === prevCursor.booked_at && cursor.id === prevCursor.id)
      ) {
        break
      }
    }

    const truncated = rows.length > STATEMENT_EXPORT_MAX_ROWS || hasMore
    const exportedRows = rows.slice(0, STATEMENT_EXPORT_MAX_ROWS)

    const returnedRows = exportedRows.filter((row) => row.return_of || row.returned_by)
    const pairs = new Map<string, StatementPair>()
    for (let i = 0; i < returnedRows.length; i += PAIR_IDS_PER_REQUEST) {
      const chunk = returnedRows.slice(i, i + PAIR_IDS_PER_REQUEST)
      const chunkPairs = await listStatementPairs(db, campaign.id, chunk).catch(() => new Map<string, StatementPair>())
      for (const [id, pair] of chunkPairs) pairs.set(id, pair)
    }

    const csv = buildCsv([
      STATEMENT_CSV_HEADERS,
      ...exportedRows.map((row) => statementCsvRow(row, pairs.get(row.id) ?? null)),
    ])

    const safeSlug = csvFilenameSlug(campaign.slug, "sao-ke")
    const headers: Record<string, string> = {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="sao-ke-${safeSlug}.csv"`,
      "Cache-Control": "public, s-maxage=60, stale-while-revalidate=300",
      "X-Content-Type-Options": "nosniff",
      "X-Robots-Tag": "noindex, nofollow",
    }
    if (truncated) {
      headers["X-Statement-Truncated"] = "true"
    }

    return new NextResponse(csv, { status: 200, headers })
  } catch (error) {
    const { code, message } = (error ?? {}) as { code?: string; message?: string }
    console.error("statement export failed", code, message)
    return emptyStatus(503)
  }
}
