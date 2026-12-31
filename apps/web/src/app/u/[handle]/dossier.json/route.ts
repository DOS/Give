import { NextResponse } from "next/server"

import { fetchOrganizerDossierStrict, isCanonicalLedgerOrganizerHandle } from "@/lib/organizer-dossier"
import {
  buildOrganizerDossierJson,
  PUBLIC_JSON_CACHE_CONTROL,
  PUBLIC_JSON_NO_STORE_HEADERS,
} from "@/lib/public-json-exports"
import { dbAs } from "@/lib/supabase"

export const dynamic = "force-dynamic"

function errorResponse(status: number, errorCode: string, includeBody: boolean) {
  return new NextResponse(includeBody ? JSON.stringify({ error: errorCode }) : null, {
    status,
    headers: PUBLIC_JSON_NO_STORE_HEADERS,
  })
}

/**
 * Public machine-readable Organizer Transparency Dossier JSON
 * (`GET` / `HEAD /u/[handle]/dossier.json`, Give v121C, DOS/Give#1614).
 *
 * Security, privacy & money invariants:
 * - Strictly anonymous `dbAs()` ONLY (ZERO `dbService()`, ZERO cookies or `Set-Cookie`).
 * - Requires canonical lowercase handle (`isCanonicalLedgerOrganizerHandle`), returning
 *   `404` + `no-store` for mixed-case, whitespace, invalid, reserved, or unknown handles
 *   without touching the database.
 * - Zero organizer/donor PII (`legal_name`, `phone`, `email`, `user_id`, bank numbers).
 * - Uses exact `BigInt` VND arithmetic with `<= 99%` cap when unexplained outflows exist.
 * - Fails closed with HTTP `503` + `Cache-Control: no-store` on any DB/RPC error.
 * - Uses `s-maxage=300, stale-while-revalidate=600` (or `no-store` when `hasMissingTotals`),
 *   `X-Give-Truncated: true|false`, `X-Content-Type-Options: nosniff`, and
 *   `X-Robots-Tag: noindex, nofollow`.
 */
async function handleRequest(
  _request: Request,
  { params }: { params: Promise<{ handle: string }> },
  includeBody: boolean
) {
  const { handle: rawHandle } = await params
  if (!isCanonicalLedgerOrganizerHandle(rawHandle)) {
    return errorResponse(404, "organizer_not_found", includeBody)
  }

  try {
    const dossier = await fetchOrganizerDossierStrict(dbAs(), rawHandle)
    if (!dossier || dossier.organizer.handle !== rawHandle) {
      return errorResponse(404, "organizer_not_found", includeBody)
    }

    const cacheControl = dossier.caveats.hasMissingTotals ? "no-store" : PUBLIC_JSON_CACHE_CONTROL
    const headers = {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": cacheControl,
      "X-Content-Type-Options": "nosniff",
      "X-Give-Truncated": dossier.isTruncated ? "true" : "false",
      "X-Robots-Tag": "noindex, nofollow",
    }

    if (!includeBody) {
      return new NextResponse(null, { status: 200, headers })
    }

    const payload = buildOrganizerDossierJson(dossier)
    return new NextResponse(JSON.stringify(payload), { status: 200, headers })
  } catch (error) {
    const { code, message } = (error ?? {}) as { code?: string; message?: string }
    console.error("organizer dossier JSON export failed", code, message)
    return errorResponse(503, "organizer_dossier_unavailable", includeBody)
  }
}

export async function GET(request: Request, context: { params: Promise<{ handle: string }> }) {
  return handleRequest(request, context, true)
}

export async function HEAD(request: Request, context: { params: Promise<{ handle: string }> }) {
  return handleRequest(request, context, false)
}
