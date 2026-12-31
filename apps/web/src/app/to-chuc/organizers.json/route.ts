import { NextResponse } from "next/server"

import { loadOrganizerDirectory } from "@/lib/organizer-directory"
import {
  buildOrganizerDirectoryJsonPayload,
  ORGANIZER_DIRECTORY_EXPORT_CACHE_CONTROL,
} from "@/lib/organizer-directory-export"

export const dynamic = "force-dynamic"

const ERROR_HEADERS = {
  "Content-Type": "application/json; charset=utf-8",
  "Cache-Control": "no-store",
  "X-Content-Type-Options": "nosniff",
  "X-Robots-Tag": "noindex, nofollow",
}

/**
 * Public Open Organizer Directory JSON Snapshot (`GET` / `HEAD /to-chuc/organizers.json`,
 * Give v120C, DOS/Give#1602).
 *
 * Security & privacy invariants:
 * - Reuses `loadOrganizerDirectory()` (strictly anonymous `dbAs()`, 300s `unstable_cache`).
 * - Zero `dbService()`, zero PII, zero `organizer_id`/`legal_name`/`phone`/`email`, zero `Set-Cookie`.
 * - Fails closed with HTTP `503` + `Cache-Control: no-store` when data is unavailable
 *   (never fabricates `[]` or `0 ₫`).
 * - Public CDN caching (`s-maxage=300, stale-while-revalidate=600`), explicit
 *   `truncated` field + `X-Give-Truncated: true|false`, `X-Content-Type-Options: nosniff`,
 *   and `X-Robots-Tag: noindex, follow`.
 */
async function handleRequest(includeBody: boolean) {
  try {
    const snapshot = await loadOrganizerDirectory()
    if (!snapshot) {
      console.error("organizer directory JSON export failed: unavailable")
      return new NextResponse(includeBody ? JSON.stringify({ error: "organizer_directory_unavailable" }) : null, {
        status: 503,
        headers: ERROR_HEADERS,
      })
    }

    const headers = {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": ORGANIZER_DIRECTORY_EXPORT_CACHE_CONTROL,
      "X-Content-Type-Options": "nosniff",
      "X-Robots-Tag": "noindex, follow",
      "X-Give-Truncated": snapshot.isTruncated ? "true" : "false",
    }

    if (!includeBody) {
      return new NextResponse(null, { status: 200, headers })
    }

    const payload = buildOrganizerDirectoryJsonPayload(snapshot)
    return new NextResponse(JSON.stringify(payload), { status: 200, headers })
  } catch (error) {
    const { code, message } = (error ?? {}) as { code?: string; message?: string }
    console.error("organizer directory JSON export failed", code, message)
    return new NextResponse(includeBody ? JSON.stringify({ error: "organizer_directory_unavailable" }) : null, {
      status: 503,
      headers: ERROR_HEADERS,
    })
  }
}

export async function GET() {
  return handleRequest(true)
}

export async function HEAD() {
  return handleRequest(false)
}
