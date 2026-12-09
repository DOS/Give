import { NextResponse } from "next/server"

import {
  buildOrganizerLedgerCsv,
  fetchOrganizerDossierStrict,
  isCanonicalLedgerOrganizerHandle,
  ORGANIZER_DOSSIER_CACHE_CONTROL,
  organizerLedgerCsvFilename,
} from "@/lib/organizer-dossier"
import { dbAs } from "@/lib/supabase"

export const dynamic = "force-dynamic"

const NO_STORE_HEADERS = {
  "Cache-Control": "no-store",
  "X-Content-Type-Options": "nosniff",
  "X-Robots-Tag": "noindex, nofollow",
}

/**
 * Public Organizer Transparency Ledger CSV (`GET /u/[handle]/ledger.csv`, DOS/Give#441).
 *
 * Security & privacy invariants:
 * - Strictly anonymous `dbAs()` ONLY (ZERO `dbService()`, ZERO cookies or session reads).
 * - Requires canonical lowercase handle (`isCanonicalLedgerOrganizerHandle`) matching
 *   `proxy.ts`'s `EXACT_PUBLIC_ORGANIZER_LEDGER_RE`, returning `404` + `no-store` for
 *   mixed-case, whitespace, invalid, reserved, or unknown handles without touching the DB.
 * - Excludes non-public, pre-launch `approved`, `suspended`, and `cancelled` campaigns.
 * - Zero PII (`legal_name`, `phone`, `email`, `user_id`, raw bank account numbers).
 * - DDE-safe UTF-8 BOM RFC-4180 CSV via `buildCsv`.
 * - Fails closed with HTTP `503` + `Cache-Control: no-store` on any DB/RPC error.
 * - Public CDN caching (`s-maxage=300, stale-while-revalidate=600`), explicit
 *   `X-Give-Truncated: true|false`, and ZERO `Set-Cookie` headers (bypassed in `proxy.ts`).
 */
export async function GET(_request: Request, { params }: { params: Promise<{ handle: string }> }) {
  const { handle: rawHandle } = await params
  if (!isCanonicalLedgerOrganizerHandle(rawHandle)) {
    return new NextResponse(null, { status: 404, headers: NO_STORE_HEADERS })
  }

  try {
    const dossier = await fetchOrganizerDossierStrict(dbAs(), rawHandle)
    if (!dossier || dossier.organizer.handle !== rawHandle) {
      return new NextResponse(null, { status: 404, headers: NO_STORE_HEADERS })
    }

    const csv = buildOrganizerLedgerCsv(dossier)
    const filename = organizerLedgerCsvFilename(dossier.organizer.handle, dossier.generatedAtIso)
    const cacheControl = dossier.caveats.hasMissingTotals ? "no-store" : ORGANIZER_DOSSIER_CACHE_CONTROL

    return new NextResponse(csv, {
      status: 200,
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="${filename}"`,
        "Cache-Control": cacheControl,
        "X-Content-Type-Options": "nosniff",
        "X-Give-Truncated": dossier.isTruncated ? "true" : "false",
        "X-Robots-Tag": "noindex, nofollow",
      },
    })
  } catch (error) {
    const { code, message } = (error ?? {}) as { code?: string; message?: string }
    console.error("organizer ledger CSV export failed", code, message)
    return new NextResponse(null, { status: 503, headers: NO_STORE_HEADERS })
  }
}
