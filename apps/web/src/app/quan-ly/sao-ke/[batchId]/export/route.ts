import { NextResponse, type NextRequest } from "next/server"

import { getSession } from "@/lib/auth/session"
import { isStaff } from "@/lib/campaigns"
import { isUuid } from "@/lib/ids"
import { FINANCE_ROLES, getAccount } from "@/lib/receiving-accounts"
import {
  batchExportFilename,
  buildStatementBatchAuditCsv,
  canAccessStatementBatch,
  hasActiveBatchRowFilters,
  listBatchAuditExportRows,
  parseBatchInspectorFilters,
  STATEMENT_BATCH_EXPORT_MAX_ROWS,
} from "@/lib/statement-batches-workbench"
import { getBatch } from "@/lib/statement-import"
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
 * Authenticated Zero-PII Statement Batch Audit CSV export (DOS/Give#431).
 *
 * Security, privacy, and Decree 93 invariants:
 * - Requires an authenticated session (`getSession()`), returning `401` with
 *   strict private no-store headers without touching the database.
 * - Validates `isUuid(batchId)` before touching the database, returning `404`.
 * - Reads exclusively through caller-scoped `dbAs(session.accessToken)` (ZERO
 *   `dbService()`).
 * - Explicitly verifies `account.owner_user_id === session.user.id` OR
 *   `isStaff(db, FINANCE_ROLES)` before reading any batch rows; unauthorized
 *   callers receive `404` (never `403` leaking batch existence).
 * - Handles expired JWT (`isSessionRejected` / `PGRST301`/`PGRST303`) cleanly
 *   with `401` (never `500`).
 * - Strict zero-PII SQL projection: selects ONLY `row_no, booked_at, direction,
 *   amount, asset, status, bank_transaction_id, created_at` — strictly omitting
 *   raw `description`, `counterparty_name`, `counterparty_account_masked`,
 *   `provider_tx_id`, and `resolution_note`.
 * - Bounded deterministic pagination (`PGRST103`-safe, deduped by `row_no`) up
 *   to 5,000 rows, setting `X-Give-Truncated: true|false` on every `200`
 *   response, plus UTF-8 BOM + RFC-4180 DDE formula neutralization via `buildCsv`.
 */
export async function GET(request: NextRequest, { params }: { params: Promise<{ batchId: string }> }) {
  const session = await getSession()
  if (!session) return emptyStatus(401)

  const { batchId } = await params
  if (!isUuid(batchId)) return emptyStatus(404)

  const filters = parseBatchInspectorFilters({
    status: request.nextUrl.searchParams.get("status") ?? undefined,
    direction: request.nextUrl.searchParams.get("direction") ?? undefined,
  })

  try {
    const db = dbAs(session.accessToken)
    const batch = await getBatch(db, batchId)
    if (!batch) return emptyStatus(404)

    const [account, staff] = await Promise.all([getAccount(db, batch.receiving_account_id), isStaff(db, FINANCE_ROLES)])
    if (!canAccessStatementBatch(account, session.user.id, staff)) {
      return emptyStatus(404)
    }

    const exported = await listBatchAuditExportRows(
      db,
      batch.id,
      { status: filters.status, direction: filters.direction },
      { maxRows: STATEMENT_BATCH_EXPORT_MAX_ROWS }
    )

    const csv = buildStatementBatchAuditCsv(exported.rows)
    const filename = batchExportFilename(batch, filters)

    const headers: Record<string, string> = {
      ...PRIVATE_NO_STORE_HEADERS,
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${filename}"`,
      "X-Give-Truncated": exported.isTruncated ? "true" : "false",
    }
    if (hasActiveBatchRowFilters(filters)) {
      headers["X-Export-Filtered"] = "true"
    }

    return new NextResponse(csv, { status: 200, headers })
  } catch (error) {
    if (isSessionRejected(error)) return emptyStatus(401)
    const rawCode = (error as { code?: unknown } | null)?.code
    const code = typeof rawCode === "string" && rawCode.length > 0 ? rawCode : "unknown"
    console.error("statement batch export failed", code)
    return emptyStatus(503)
  }
}
