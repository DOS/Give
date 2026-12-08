import { NextResponse } from "next/server"

import {
  buildOpenLedgerCsv,
  loadOpenTransparencyLedgerStrict,
  OPEN_LEDGER_CACHE_CONTROL,
  openLedgerCsvFilename,
} from "@/lib/open-transparency-ledger"

export const dynamic = "force-dynamic"

const ERROR_HEADERS = {
  "Cache-Control": "no-store",
  "X-Content-Type-Options": "nosniff",
  "X-Robots-Tag": "noindex, nofollow",
}

/**
 * Public Open Transparency Ledger CSV Export (`GET /transparency/export`, DOS/Give#429).
 *
 * Security & privacy invariants:
 * - Reads strictly through anonymous `dbAs()` (ZERO `dbService()`).
 * - Excludes non-public, pre-launch, suspended, and cancelled campaigns in SQL & TS.
 * - Zero PII, zero `organizer_id`, zero `review_note`, zero raw bank account numbers.
 * - DDE-safe UTF-8 BOM RFC-4180 CSV via `buildCsv`.
 * - Fails closed with HTTP 503 + `Cache-Control: no-store` on DB errors (never
 *   fabricates `0 ₫` totals).
 * - Public CDN caching (`s-maxage=300, stale-while-revalidate=600`), explicit
 *   `X-Give-Truncated: true|false`, and ZERO `Set-Cookie` headers (bypassed in `proxy.ts`).
 */
export async function GET() {
  try {
    const ledger = await loadOpenTransparencyLedgerStrict()
    const csv = buildOpenLedgerCsv(ledger)
    const filename = openLedgerCsvFilename(ledger.generatedAt)

    return new NextResponse(csv, {
      status: 200,
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="${filename}"`,
        "Cache-Control": OPEN_LEDGER_CACHE_CONTROL,
        "X-Content-Type-Options": "nosniff",
        "X-Give-Truncated": ledger.isTruncated ? "true" : "false",
        "X-Robots-Tag": "noindex, nofollow",
      },
    })
  } catch (error) {
    const { code, message } = (error ?? {}) as { code?: string; message?: string }
    console.error("open transparency CSV export failed", code, message)
    return new NextResponse(null, { status: 503, headers: ERROR_HEADERS })
  }
}
