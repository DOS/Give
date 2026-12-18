import { NextResponse } from "next/server"

import {
  buildOpenLedgerJsonPayload,
  loadOpenLedgerRealtimeCoverage,
  loadOpenTransparencyLedgerStrict,
  OPEN_LEDGER_CACHE_CONTROL,
} from "@/lib/open-transparency-ledger"

export const dynamic = "force-dynamic"

const ERROR_HEADERS = {
  "Content-Type": "application/json; charset=utf-8",
  "Cache-Control": "no-store",
  "X-Content-Type-Options": "nosniff",
  "X-Robots-Tag": "noindex, nofollow",
}

/**
 * Public Open Transparency Ledger JSON Snapshot (`GET /minh-bach/ledger.json`, DOS/Give#429).
 *
 * Security & privacy invariants:
 * - Reads campaign & ledger rows strictly through anonymous `dbAs()`; queries
 *   `listRealtimeCampaignIds` via `dbService()` only after verifying public
 *   `live` campaign IDs and only when Tingee is configured (0 `dbService()`
 *   calls in Safe Mode).
 * - Excludes non-public, pre-launch, suspended, and cancelled campaigns in SQL & TS.
 * - Zero PII, zero `organizer_id`, zero `review_note`, zero raw bank account numbers.
 * - Fails closed with HTTP 503 + `Cache-Control: no-store` on DB errors (never
 *   fabricates `0 ₫` totals).
 * - Public CDN caching (`s-maxage=300, stale-while-revalidate=600`), explicit
 *   `truncated` field + `X-Give-Truncated: true|false` header, and ZERO `Set-Cookie`.
 */
export async function GET() {
  try {
    const ledger = await loadOpenTransparencyLedgerStrict()
    const realtimeCoverage = await loadOpenLedgerRealtimeCoverage(ledger)
    const payload = buildOpenLedgerJsonPayload(ledger, realtimeCoverage)

    return new NextResponse(JSON.stringify(payload), {
      status: 200,
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Cache-Control": OPEN_LEDGER_CACHE_CONTROL,
        "X-Content-Type-Options": "nosniff",
        "X-Give-Truncated": ledger.isTruncated ? "true" : "false",
        "X-Robots-Tag": "noindex, nofollow",
      },
    })
  } catch (error) {
    const { code, message } = (error ?? {}) as { code?: string; message?: string }
    console.error("open transparency JSON ledger failed", code, message)
    return new NextResponse(JSON.stringify({ error: "transparency_ledger_unavailable" }), {
      status: 503,
      headers: ERROR_HEADERS,
    })
  }
}
