import { NextResponse } from "next/server"

import { siteOrigin } from "@/lib/auth/origin"
import { buildLlmsFullTxt, LLMS_TXT_RESPONSE_HEADERS } from "@/lib/llms-txt"

export const dynamic = "force-static"

/**
 * Public `llmstxt.org`-compliant expanded documentation (`GET` / `HEAD /llms-full.txt`,
 * Give v111C, DOS/Give#1504).
 *
 * Invariants:
 * - 100% static/in-memory from canonical registries (`PUBLIC_GUIDES` & FAQ constants),
 *   zero DB queries, `$0` AI Gateway usage.
 * - `200 text/markdown; charset=utf-8`, public CDN cache (`max-age=3600, s-maxage=3600, stale-while-revalidate=86400`),
 *   `X-Content-Type-Options: nosniff`, and zero `Set-Cookie`.
 */
export function GET() {
  return new NextResponse(buildLlmsFullTxt(siteOrigin()), {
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
