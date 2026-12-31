import { NextResponse } from "next/server"

import { siteOrigin } from "@/lib/auth/origin"
import { buildOpenSearchXml, OPENSEARCH_RESPONSE_HEADERS } from "@/lib/well-known"

export const dynamic = "force-static"

/**
 * OpenSearch 1.1 description document (`GET` / `HEAD /opensearch.xml`,
 * Give v119C, DOS/Give#1590) for browser address-bar campaign search.
 *
 * Invariants:
 * - 100% static/in-memory, zero DB queries, zero `Set-Cookie`, `0 VND` AI spend.
 * - `200 application/opensearchdescription+xml; charset=utf-8`, public CDN cache,
 *   `nosniff`, `X-Robots-Tag: noindex, follow`.
 */
export function GET() {
  return new NextResponse(buildOpenSearchXml(siteOrigin()), {
    status: 200,
    headers: OPENSEARCH_RESPONSE_HEADERS,
  })
}

export function HEAD() {
  return new NextResponse(null, {
    status: 200,
    headers: OPENSEARCH_RESPONSE_HEADERS,
  })
}
