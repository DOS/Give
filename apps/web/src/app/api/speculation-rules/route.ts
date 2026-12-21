import { NextResponse } from "next/server"

import {
  buildPublicSpeculationRules,
  SPECULATION_RULES_CACHE_CONTROL,
  SPECULATION_RULES_CONTENT_TYPE,
} from "@/lib/speculation-rules"

export const dynamic = "force-static"

const SPECULATION_RULES_PAYLOAD = JSON.stringify(buildPublicSpeculationRules())

/**
 * External Speculation Rules JSON ruleset (`GET /api/speculation-rules`, DOS/Give#1045).
 *
 * Referenced from public HTML responses via the RFC 8941
 * `Speculation-Rules: "/api/speculation-rules"` HTTP header so Chromium browsers
 * prefetch eligible public routes without embedding literal `/*` wildcards in HTML
 * where Googlebot's HTML parser would scrape and crawl them.
 *
 * Invariants:
 * - Zero database calls, zero auth/session reads, zero `Set-Cookie`.
 * - Strict `application/speculationrules+json; charset=utf-8` MIME type required
 *   by the Speculation Rules HTTP header spec.
 * - `X-Robots-Tag: noindex, nofollow` (plus `/api` disallow in `robots.ts`).
 */
export function GET() {
  return new NextResponse(SPECULATION_RULES_PAYLOAD, {
    status: 200,
    headers: {
      "Content-Type": SPECULATION_RULES_CONTENT_TYPE,
      "Cache-Control": SPECULATION_RULES_CACHE_CONTROL,
      "X-Content-Type-Options": "nosniff",
      "X-Robots-Tag": "noindex, nofollow",
    },
  })
}
