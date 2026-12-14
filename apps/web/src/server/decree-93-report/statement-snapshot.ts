import "server-only"

import type { Db } from "@/lib/campaigns"
import { buildCsv } from "@/lib/csv"
import {
  listStatementKeyset,
  listStatementPairs,
  STATEMENT_CSV_HEADERS,
  STATEMENT_EXPORT_BATCH_SIZE,
  STATEMENT_EXPORT_MAX_ROWS,
  statementCsvRow,
  type StatementCursor,
  type StatementPair,
  type StatementRow,
} from "@/lib/statement"

/**
 * Strictly anonymous `server-only` public statement CSV snapshot loader for
 * the Decree 93/2021 `.zip` dossier export (DOS/Give#707).
 *
 * Security & reliability invariants:
 * - Guarded by `import "server-only"`.
 * - Uses ONLY the caller-provided anonymous `db` (`dbAs()`) — NEVER calls
 *   `dbService()`, `cookies()`, or `getSession()`.
 * - Mirrors the hardened keyset pagination, cursor-stagnation guard, row
 *   deduplication, and chunked returned-transfer pair enrichment of
 *   `/chien-dich/[slug]/sao-ke/export`.
 * - Propagates unexpected `listStatementKeyset` database errors cleanly so the
 *   calling route fails closed with HTTP 503 instead of emitting a fake empty CSV.
 */

const PAIR_IDS_PER_REQUEST = 100

export interface LoadPublicStatementCsvSnapshotOptions {
  maxRows?: number
  batchSize?: number
}

export interface PublicStatementCsvSnapshot {
  csv: string
  exportedRowCount: number
  maxRows: number
  truncated: boolean
}

function normalizePositiveInt(value: number | undefined, fallback: number, max: number): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return fallback
  const floored = Math.max(1, Math.trunc(value))
  return Math.min(max, floored)
}

/**
 * Loads a bounded, formula-safe UTF-8 BOM CSV snapshot of `give.public_statement`
 * rows for `campaignId` using deterministic `(booked_at DESC, id DESC)` keyset
 * pagination and chunked returned-transfer pair enrichment.
 */
export async function loadPublicStatementCsvSnapshot(
  db: Db,
  campaignId: string,
  options: LoadPublicStatementCsvSnapshotOptions = {}
): Promise<PublicStatementCsvSnapshot> {
  const maxRows = normalizePositiveInt(options.maxRows, STATEMENT_EXPORT_MAX_ROWS, STATEMENT_EXPORT_MAX_ROWS)
  const batchSize = normalizePositiveInt(options.batchSize, STATEMENT_EXPORT_BATCH_SIZE, STATEMENT_EXPORT_BATCH_SIZE)

  const initialBatchLimit = Math.min(batchSize, maxRows)
  const firstBatch = await listStatementKeyset(db, campaignId, "all", null, initialBatchLimit)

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
  let cursor: StatementCursor | null = firstBatch.nextCursor
  let hasMore = firstBatch.hasMore
  const maxBatches = Math.ceil(maxRows / batchSize) + 2
  let batches = 1

  while (hasMore && cursor && rows.length < maxRows && batches < maxBatches) {
    const remaining = maxRows - rows.length
    const batchLimit = Math.min(batchSize, remaining)
    const prevCursor = cursor
    const batch = await listStatementKeyset(db, campaignId, "all", cursor, batchLimit)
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

  const truncated = rows.length > maxRows || hasMore
  const exportedRows = rows.slice(0, maxRows)

  const returnedRows = exportedRows.filter((row) => row.return_of || row.returned_by)
  const pairs = new Map<string, StatementPair>()
  for (let i = 0; i < returnedRows.length; i += PAIR_IDS_PER_REQUEST) {
    const chunk = returnedRows.slice(i, i + PAIR_IDS_PER_REQUEST)
    const chunkPairs = await listStatementPairs(db, campaignId, chunk).catch(() => new Map<string, StatementPair>())
    for (const [id, pair] of chunkPairs) {
      pairs.set(id, pair)
    }
  }

  const csv = buildCsv([
    STATEMENT_CSV_HEADERS,
    ...exportedRows.map((row) => statementCsvRow(row, pairs.get(row.id) ?? null)),
  ])

  return {
    csv,
    exportedRowCount: exportedRows.length,
    maxRows,
    truncated,
  }
}
