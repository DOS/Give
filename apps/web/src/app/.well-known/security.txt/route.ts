import { NextResponse } from "next/server"

import { siteOrigin } from "@/lib/auth/origin"
import { buildSecurityTxt, SECURITY_TXT_RESPONSE_HEADERS } from "@/lib/well-known"

/** Revalidate daily so the RFC 9116 `Expires` field stays fresh without deploys. */
export const revalidate = 86400

/**
 * RFC 9116 vulnerability disclosure discovery (`GET` / `HEAD /.well-known/security.txt`,
 * Give v119C, DOS/Give#1590).
 *
 * Invariants:
 * - Zero DB queries, zero auth/session reads, zero `Set-Cookie`, `0 VND` AI spend.
 * - `200 text/plain; charset=utf-8`, public CDN cache, `nosniff`, `X-Robots-Tag: noindex, follow`.
 */
export function GET() {
  return new NextResponse(buildSecurityTxt(siteOrigin()), {
    status: 200,
    headers: SECURITY_TXT_RESPONSE_HEADERS,
  })
}

export function HEAD() {
  return new NextResponse(null, {
    status: 200,
    headers: SECURITY_TXT_RESPONSE_HEADERS,
  })
}
