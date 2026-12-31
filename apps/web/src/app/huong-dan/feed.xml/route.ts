import { NextResponse } from "next/server"

import { siteOrigin } from "@/lib/auth/origin"
import { buildGuidesRssXml, GUIDES_RSS_HEADERS } from "@/lib/rss-feed"

export const dynamic = "force-static"

/**
 * Public Static RSS 2.0 Syndication Feed for Give's 8 Transparency Guides
 * (`GET` / `HEAD /huong-dan/feed.xml`, Give v112E, DOS/Give#1517).
 *
 * Invariants:
 * - 100% static/in-memory (`force-static`), 0 DB queries, `$0` AI Gateway spend.
 * - Serves all 8 `PUBLIC_GUIDES` with canonical `/huong-dan/[slug]` URLs.
 * - Returns `200 application/rss+xml; charset=utf-8`, public CDN cache
 *   (`max-age=3600, s-maxage=3600, stale-while-revalidate=86400`), `nosniff`,
 *   `X-Robots-Tag: noindex, follow`, and zero `Set-Cookie`.
 */
export function GET() {
  return new NextResponse(buildGuidesRssXml(siteOrigin()), {
    status: 200,
    headers: GUIDES_RSS_HEADERS,
  })
}

export function HEAD() {
  return new NextResponse(null, {
    status: 200,
    headers: GUIDES_RSS_HEADERS,
  })
}
