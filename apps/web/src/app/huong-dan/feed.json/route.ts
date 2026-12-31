import { NextResponse } from "next/server"

import { siteOrigin } from "@/lib/auth/origin"
import { buildGuidesJsonFeedJson, GUIDES_JSON_FEED_HEADERS } from "@/lib/json-feed"

export const dynamic = "force-static"

/**
 * Public Static JSON Feed 1.1 Endpoint for Give's 8 Transparency Guides
 * (`GET` / `HEAD /huong-dan/feed.json`, Give v116D, DOS/Give#1558).
 *
 * Invariants:
 * - 100% static/in-memory (`force-static`), 0 DB queries, `0 VND` AI Gateway spend.
 * - Serves all 8 `PUBLIC_GUIDES` with canonical `/huong-dan/[slug]` URLs.
 * - Returns `200 application/feed+json; charset=utf-8`, public CDN cache
 *   (`max-age=3600, s-maxage=3600, stale-while-revalidate=86400`), `nosniff`,
 *   `X-Robots-Tag: noindex, follow`, and zero `Set-Cookie`.
 */
export function GET() {
  return new NextResponse(buildGuidesJsonFeedJson(siteOrigin()), {
    status: 200,
    headers: GUIDES_JSON_FEED_HEADERS,
  })
}

export function HEAD() {
  return new NextResponse(null, {
    status: 200,
    headers: GUIDES_JSON_FEED_HEADERS,
  })
}
