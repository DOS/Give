import { NextResponse, type NextRequest } from "next/server"

import { isValidLiveOverlaySlug, LIVE_OVERLAY_CACHE_CONTROL } from "@/lib/live-overlay"
import { loadLiveOverlayPayload } from "@/lib/live-overlay-server"
import { dbAs } from "@/lib/supabase"

export const dynamic = "force-dynamic"

const NO_STORE_HEADERS = {
  "Content-Type": "application/json; charset=utf-8",
  "Cache-Control": "no-store",
  "X-Content-Type-Options": "nosniff",
  "X-Robots-Tag": "noindex, nofollow",
} as const

function errorResponse(status: number, errorCode: string, includeBody: boolean) {
  return new NextResponse(includeBody ? JSON.stringify({ error: errorCode }) : null, {
    status,
    headers: NO_STORE_HEADERS,
  })
}

/**
 * Lightweight read-only JSON endpoint powering the OBS livestream donation
 * ticker overlay (`GET` / `HEAD /api/embed/[slug]/live`, DOS/Give#1777).
 *
 * Security & caching invariants:
 * - Strictly anonymous `dbAs()` ONLY (zero `dbService()`, zero `getSession()`,
 *   zero cookie reads, zero `Set-Cookie`).
 * - `404` on invalid, unknown, private, unlisted, or pre-launch campaigns.
 * - Strict `Cache-Control: public, s-maxage=10, stale-while-revalidate=20`
 *   so high-viewer livestreams never hammer Supabase.
 * - Decree 13 zero-PII DTO (masked/safe public display names only).
 */
async function handleRequest(
  _request: NextRequest,
  { params }: { params: Promise<{ slug: string }> },
  includeBody: boolean
) {
  const { slug } = await params
  if (!isValidLiveOverlaySlug(slug)) {
    return errorResponse(404, "campaign_not_found", includeBody)
  }

  try {
    const payload = await loadLiveOverlayPayload(dbAs(), slug)
    if (!payload) {
      return errorResponse(404, "campaign_not_found", includeBody)
    }

    const headers = {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": LIVE_OVERLAY_CACHE_CONTROL,
      "X-Content-Type-Options": "nosniff",
      "X-Robots-Tag": "noindex, nofollow",
    }

    return new NextResponse(includeBody ? JSON.stringify(payload) : null, {
      status: 200,
      headers,
    })
  } catch (error) {
    const { code, message } = (error ?? {}) as { code?: string; message?: string }
    console.error("embed live overlay API failed", code, message)
    return errorResponse(503, "live_overlay_unavailable", includeBody)
  }
}

export async function GET(request: NextRequest, context: { params: Promise<{ slug: string }> }) {
  return handleRequest(request, context, true)
}

export async function HEAD(request: NextRequest, context: { params: Promise<{ slug: string }> }) {
  return handleRequest(request, context, false)
}
