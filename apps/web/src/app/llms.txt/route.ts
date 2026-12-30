import { NextResponse } from "next/server"

import { siteOrigin } from "@/lib/auth/origin"
import { buildLlmsTxt, LLMS_TXT_RESPONSE_HEADERS } from "@/lib/llms-txt"

export const dynamic = "force-static"

/**
 * Public `llmstxt.org`-compliant AI search & LLM index (`GET` / `HEAD /llms.txt`,
 * Give v111C, DOS/Give#1504).
 *
 * Invariants:
 * - 100% static/in-memory, zero DB queries, `$0` AI Gateway usage.
 * - `200 text/markdown; charset=utf-8`, public CDN cache (`max-age=3600, s-maxage=3600, stale-while-revalidate=86400`),
 *   `X-Content-Type-Options: nosniff`, and zero `Set-Cookie`.
 */
export function GET() {
  return new NextResponse(buildLlmsTxt(siteOrigin()), {
    status: 200,
    headers: LLMS_TXT_RESPONSE_HEADERS,
  })
}

export function HEAD() {
  return new NextResponse(null, {
    status: 200,
    headers: LLMS_TXT_RESPONSE_HEADERS,
  })
}
