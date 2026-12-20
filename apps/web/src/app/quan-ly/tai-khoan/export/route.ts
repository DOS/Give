import { NextResponse, type NextRequest } from "next/server"

import {
  accountsExportFilename,
  buildAccountsAuditCsv,
  fetchAccountsExportData,
  filterAccountWorkbenchItems,
  hasActiveAccountsFilters,
  parseAccountsWorkbenchFilters,
} from "@/lib/accounts-workbench"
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
 * Authenticated Organizer Receiving Accounts Audit CSV export
 * (`GET /quan-ly/tai-khoan/export`, DOS/Give#454).
 *
 * Security, privacy & Decree 93/2021 invariants:
 * - Unauthenticated requests receive `401` with all 6 private/noindex headers
 *   without touching the database.
 * - Strictly caller-authenticated `dbAs(session.accessToken)` ONLY (ZERO
 *   `dbService()`), explicitly scoped to the signed-in organizer's own rows.
 * - Expired/invalid JWTs (`isSessionRejected` / `PGRST301`/`PGRST303`) return
 *   `401`; non-auth DB/RPC errors fail closed with `503` and sanitized error
 *   code logging only (never fabricating an empty CSV).
 * - Masks bank account numbers to the last 4 digits and omits `owner_user_id`,
 *   `organizer_id`, `verification_code`, `review_note`, and raw tokens.
 * - Emits UTF-8 BOM + RFC-4180 DDE-safe CSV via `buildCsv` with all 6 private
 *   headers on EVERY response (`200`, `401`, `503`), plus `X-Export-Filtered`
 *   and exact `X-Give-Truncated`.
 */
export async function GET(request: NextRequest) {
  const session = await getSession()
  if (!session) return emptyStatus(401)

  const filters = parseAccountsWorkbenchFilters({
    status: request.nextUrl.searchParams.get("status") ?? undefined,
    binding: request.nextUrl.searchParams.get("binding") ?? undefined,
    bank: request.nextUrl.searchParams.get("bank") ?? undefined,
  })

  try {
    const db = dbAs(session.accessToken)
    const data = await fetchAccountsExportData(db, session.user.id)
    const filteredItems = filterAccountWorkbenchItems(data.items, filters)
    const csv = buildAccountsAuditCsv(filteredItems)
    const filename = accountsExportFilename(filters)

    return new NextResponse(csv, {
      status: 200,
      headers: {
        ...PRIVATE_NO_STORE_HEADERS,
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="${filename}"`,
        "X-Export-Filtered": hasActiveAccountsFilters(filters) ? "true" : "false",
        "X-Give-Truncated": data.isTruncated ? "true" : "false",
      },
    })
  } catch (error) {
    if (isSessionRejected(error)) return emptyStatus(401)
    const rawCode = (error as { code?: unknown } | null)?.code
    const code = typeof rawCode === "string" && rawCode.length > 0 ? rawCode : "unknown"
    console.error("accounts audit export failed", { code })
    return emptyStatus(503)
  }
}
