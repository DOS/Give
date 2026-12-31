import { NextResponse, type NextRequest } from "next/server"

import { getCampaignBySlug, isPublicStatus } from "@/lib/campaigns"
import {
  buildCampaignStatementLedgerJson,
  PUBLIC_JSON_CACHE_CONTROL,
  PUBLIC_JSON_NO_STORE_HEADERS,
} from "@/lib/public-json-exports"
import { SLUG_PATTERN } from "@/lib/slug"
import {
  getMoneyTotals,
  listStatementKeyset,
  listStatementPairs,
  parseStatementParams,
  STATEMENT_EXPORT_BATCH_SIZE,
  STATEMENT_EXPORT_MAX_ROWS,
  type StatementPair,
  type StatementRow,
} from "@/lib/statement"
import { dbAs } from "@/lib/supabase"

export const dynamic = "force-dynamic"

const PAIR_IDS_PER_REQUEST = 100

function errorResponse(status: number, errorCode: string, includeBody: boolean) {
  return new NextResponse(includeBody ? JSON.stringify({ error: errorCode }) : null, {
    status,
    headers: PUBLIC_JSON_NO_STORE_HEADERS,
  })
}

/**
 * Public machine-readable JSON ledger of a campaign's `give.public_statement`
 * rows (`GET` / `HEAD /chien-dich/[slug]/sao-ke/ledger.json`, Give v121C, DOS/Give#1614).
 *
 * Security, privacy & money invariants:
 * - Strictly anonymous `dbAs()` ONLY (ZERO `dbService()`, ZERO cookies or `Set-Cookie`).
 * - Enforces `SLUG_PATTERN` (`<= 80`), `isPublicStatus(campaign.status)`, and existing totals.
 * - Zero donor PII, zero bank account numbers (even masked), zero raw transfer memos,
 *   zero evidence URLs, and never echoes raw `?q=` into the CDN-cached JSON response.
 * - Bounded keyset pagination capped at `STATEMENT_EXPORT_MAX_ROWS` with `X-Give-Truncated`.
 * - Fails closed with HTTP `404`/`503` + `Cache-Control: no-store` on invalid, missing,
 *   non-public, or unavailable campaigns (never fabricates `0 ₫` totals).
 */
async function handleRequest(
  request: NextRequest,
  { params }: { params: Promise<{ slug: string }> },
  includeBody: boolean
) {
  const { slug } = await params
  if (typeof slug !== "string" || slug.length === 0 || slug.length > 80 || !SLUG_PATTERN.test(slug)) {
    return errorResponse(404, "campaign_not_found", includeBody)
  }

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
    if (!campaign || !isPublicStatus(campaign.status)) {
      return errorResponse(404, "campaign_not_found", includeBody)
    }

    const initialBatchLimit = Math.min(STATEMENT_EXPORT_BATCH_SIZE, STATEMENT_EXPORT_MAX_ROWS)
    const [totals, firstBatch] = await Promise.all([
      getMoneyTotals(db, campaign.id),
      listStatementKeyset(db, campaign.id, filter, null, initialBatchLimit, searchFilters),
    ])
    if (!totals) {
      return errorResponse(404, "campaign_not_found", includeBody)
    }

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

    const headers = {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": PUBLIC_JSON_CACHE_CONTROL,
      "X-Content-Type-Options": "nosniff",
      "X-Give-Truncated": truncated ? "true" : "false",
      "X-Robots-Tag": "noindex, nofollow",
    }

    if (!includeBody) {
      return new NextResponse(null, { status: 200, headers })
    }

    const returnedRows = exportedRows.filter((row) => row.return_of || row.returned_by)
    const pairs = new Map<string, StatementPair>()
    for (let i = 0; i < returnedRows.length; i += PAIR_IDS_PER_REQUEST) {
      const chunk = returnedRows.slice(i, i + PAIR_IDS_PER_REQUEST)
      const chunkPairs = await listStatementPairs(db, campaign.id, chunk).catch(() => new Map<string, StatementPair>())
      for (const [id, pair] of chunkPairs) pairs.set(id, pair)
    }

    const payload = buildCampaignStatementLedgerJson({
      campaign: {
        slug: campaign.slug,
        title: campaign.title,
        type: campaign.type,
        status: campaign.status,
      },
      totals,
      rows: exportedRows,
      pairs,
      filter,
      filters: searchFilters,
      limit: STATEMENT_EXPORT_MAX_ROWS,
      truncated,
    })

    return new NextResponse(JSON.stringify(payload), { status: 200, headers })
  } catch (error) {
    const { code, message } = (error ?? {}) as { code?: string; message?: string }
    console.error("campaign statement JSON ledger failed", code, message)
    return errorResponse(503, "statement_ledger_unavailable", includeBody)
  }
}

export async function GET(request: NextRequest, context: { params: Promise<{ slug: string }> }) {
  return handleRequest(request, context, true)
}

export async function HEAD(request: NextRequest, context: { params: Promise<{ slug: string }> }) {
  return handleRequest(request, context, false)
}
