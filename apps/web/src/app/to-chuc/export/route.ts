import { NextResponse } from "next/server"

import { loadOrganizerDirectory } from "@/lib/organizer-directory"
import {
  buildOrganizerDirectoryCsv,
  ORGANIZER_DIRECTORY_EXPORT_CACHE_CONTROL,
  organizerDirectoryCsvFilename,
  resolveOrganizerDirectoryGeneratedAt,
} from "@/lib/organizer-directory-export"

export const dynamic = "force-dynamic"

const ERROR_HEADERS = {
  "Cache-Control": "no-store",
  "X-Content-Type-Options": "nosniff",
  "X-Robots-Tag": "noindex, nofollow",
}

/**
 * Public Open Organizer Directory CSV Export (`GET` / `HEAD /to-chuc/export`,
 * Give v120C, DOS/Give#1602).
 *
 * Security & privacy invariants:
 * - Reuses `loadOrganizerDirectory()` (strictly anonymous `dbAs()`, 300s `unstable_cache`).
 * - Zero `dbService()`, zero PII, zero `organizer_id`/`legal_name`/`phone`/`email`, zero `Set-Cookie`.
 * - DDE-safe UTF-8 BOM RFC-4180 CSV via `buildCsv()`.
 * - Fails closed with HTTP `503` + `Cache-Control: no-store` when data is unavailable
 *   (never fabricates empty CSV or `0 ₫`).
 * - Public CDN caching (`s-maxage=300, stale-while-revalidate=600`), explicit
 *   `X-Give-Truncated: true|false`, `X-Content-Type-Options: nosniff`, and
 *   `X-Robots-Tag: noindex, follow`.
 */
async function handleRequest(includeBody: boolean) {
  try {
    const snapshot = await loadOrganizerDirectory()
    if (!snapshot) {
      console.error("organizer directory CSV export failed: unavailable")
      return new NextResponse(null, { status: 503, headers: ERROR_HEADERS })
    }

    const filename = organizerDirectoryCsvFilename(resolveOrganizerDirectoryGeneratedAt(snapshot))
    const headers = {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${filename}"`,
      "Cache-Control": ORGANIZER_DIRECTORY_EXPORT_CACHE_CONTROL,
      "X-Content-Type-Options": "nosniff",
      "X-Robots-Tag": "noindex, follow",
      "X-Give-Truncated": snapshot.isTruncated ? "true" : "false",
    }

    if (!includeBody) {
      return new NextResponse(null, { status: 200, headers })
    }

    const csv = buildOrganizerDirectoryCsv(snapshot)
    return new NextResponse(csv, { status: 200, headers })
  } catch (error) {
    const { code, message } = (error ?? {}) as { code?: string; message?: string }
    console.error("organizer directory CSV export failed", code, message)
    return new NextResponse(null, { status: 503, headers: ERROR_HEADERS })
  }
}

export async function GET() {
  return handleRequest(true)
}

export async function HEAD() {
  return handleRequest(false)
}
