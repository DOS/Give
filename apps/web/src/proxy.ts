import { NextResponse, type NextRequest } from "next/server"

import { cookieName, cookieOptions, REFRESH_TTL_SECONDS, SESSION_ACCESS, SESSION_REFRESH } from "@/lib/auth/cookies"
import { isDeadRefreshToken, loadOidcConfig, refreshTokens, tokenFailureLog } from "@/lib/auth/oidc"
import { appOrigin } from "@/lib/auth/origin"
import { needsRefresh } from "@/lib/auth/token"
import { resolveLegacyMeRedirectPath } from "@/lib/dashboard-routes"
import { demoCampaignHref, resolveDemoCampaignSlug } from "@/lib/demo-campaign-slugs"
import { EMBED_HEADER } from "@/lib/embed"

export { EMBED_HEADER }

const EXACT_EMBED_RE = /^\/embed(?:\/|$)/
const ANY_CASE_EMBED_RE = /^\/embed(?:\/|$)/i
const WILDCARD_DYNAMIC_PREFIX_RE = /^\/(?:chien-dich|danh-muc|u)\//i
const ENCODED_STAR_RE = /%2a/i
const DOUBLE_ENCODED_STAR_RE = /%252a/i

/**
 * Detects wildcard probe segments (`*`, `%2A`/`%2a`, or bounded nested
 * percent-encoded `*`) under dynamic public routes (`/chien-dich/*`,
 * `/danh-muc/*`, `/u/*`) so Edge returns a cached `404` with zero DB cost and
 * `X-Robots-Tag: noindex, nofollow` (DOS/Give#1547).
 */
function isWildcardDynamicPath(pathname: string): boolean {
  if (!WILDCARD_DYNAMIC_PREFIX_RE.test(pathname)) return false
  const rest = pathname.slice(pathname.indexOf("/", 1) + 1)
  for (const segment of rest.split("/")) {
    if (!segment) continue
    if (segment.includes("*") || ENCODED_STAR_RE.test(segment) || DOUBLE_ENCODED_STAR_RE.test(segment)) {
      return true
    }
    let current = segment
    for (let i = 0; i < 3; i += 1) {
      if (!current.includes("%")) break
      let decoded: string
      try {
        decoded = decodeURIComponent(current)
      } catch {
        break
      }
      if (decoded === current) break
      if (decoded.includes("*")) return true
      current = decoded
    }
  }
  return false
}
const EXACT_PUBLIC_OG_IMAGE_RE =
  /^\/(?:opengraph-image|(?:minh-bach|doanh-nghiep|don-vi-to-chuc|trai-nghiem|kiem-tra-sao-ke|nghi-dinh-93|gioi-thieu|kiem-tra|du-toan|de-xuat-csr|tro-ly|tao-poster-qr|tao-chien-dich|chien-dich|danh-muc|to-chuc|huong-dan)\/opengraph-image|huong-dan\/(?:goi-von-cong-dong|nguoi-ung-ho-goi-von|kiem-tra-tu-thien|gay-quy-nghi-dinh-93|sao-ke-cong-khai|tai-tro-doi-ung-csr|ung-ho-an-toan|tao-chien-dich-minh-bach|lap-du-toan-giai-ngan|tao-poster-vietqr)\/opengraph-image|(?:u|chien-dich|danh-muc|trai-nghiem)\/[a-z0-9-]+\/opengraph-image|u\/[a-z0-9-]+\/report\/opengraph-image|chien-dich\/[a-z0-9-]+\/(?:sao-ke|bao-cao|doi-ung|cap-nhat)\/opengraph-image)\/?$/
const EXACT_PUBLIC_TRANSPARENCY_DATA_RE = /^\/minh-bach\/(?:export|ledger\.json)\/?$/
const EXACT_PUBLIC_ORGANIZER_DIRECTORY_DATA_RE = /^\/to-chuc\/(?:export|organizers\.json)\/?$/
const EXACT_PUBLIC_STATEMENT_EXPORT_RE = /^\/chien-dich\/[a-z0-9-]+\/sao-ke\/(?:export|ledger\.json)\/?$/
const EXACT_PUBLIC_DOSSIER_EXPORT_RE = /^\/chien-dich\/[a-z0-9-]+\/bao-cao\/export\/?$/
const EXACT_PUBLIC_ORGANIZER_LEDGER_RE = /^\/u\/[a-z0-9-]+\/(?:ledger\.csv|dossier\.json)\/?$/
const EXACT_PUBLIC_SPECULATION_RULES_RE = /^\/api\/speculation-rules\/?$/
const EXACT_PUBLIC_EMBED_LIVE_API_RE = /^\/api\/embed\/[a-z0-9-]+\/live\/?$/
const EXACT_PUBLIC_LLMS_TXT_RE = /^\/llms(?:-full)?\.txt\/?$/
const EXACT_PUBLIC_RSS_FEED_RE =
  /^\/(?:(?:chien-dich|huong-dan)|danh-muc\/[a-z0-9-]+|chien-dich\/[a-z0-9-]+\/cap-nhat)\/feed\.xml\/?$/
const EXACT_PUBLIC_JSON_FEED_RE =
  /^\/(?:(?:chien-dich|huong-dan)|danh-muc\/[a-z0-9-]+|chien-dich\/[a-z0-9-]+\/cap-nhat)\/feed\.json\/?$/
const EXACT_PUBLIC_WEB_MANIFEST_RE = /^\/manifest\.webmanifest\/?$/
const EXACT_PUBLIC_BRAND_ICON_RE = /^\/(?:icon(?:-512(?:-maskable)?)?|apple-icon)\/?$/
const EXACT_PUBLIC_SECURITY_TXT_RE = /^\/\.well-known\/security\.txt\/?$/
const EXACT_PUBLIC_OPENSEARCH_RE = /^\/opensearch\.xml\/?$/

/**
 * Keeps the session's access token fresh. When it is missing or about to
 * expire and a refresh token exists, rotate both and hand the new access
 * token to this request too, so server components render signed in. The
 * refresh call gives up after TOKEN_TIMEOUT_MS (set in oidc.ts) and never
 * follows a redirect.
 *
 * Embed widget routes (`/embed`, `/embed/*`) stay strictly anonymous: `proxy()`
 * marks them with a trusted internal `x-give-embed` request header and returns
 * before touching cookies or OIDC refresh, while neutralizing any client-supplied
 * `x-give-embed` to `"0"` on every other route and rejecting mixed-case
 * `/Embed*` paths with 404 + `X-Frame-Options: DENY` (DOS/Give#335).
 */
export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl
  if (ANY_CASE_EMBED_RE.test(pathname) && !EXACT_EMBED_RE.test(pathname)) {
    return new NextResponse("Not Found", {
      status: 404,
      headers: {
        "X-Content-Type-Options": "nosniff",
        "X-Frame-Options": "DENY",
        "Content-Security-Policy": "frame-ancestors 'none'",
        "X-Robots-Tag": "noindex, nofollow",
      },
    })
  }
  if (EXACT_EMBED_RE.test(pathname)) {
    const embedHeaders = new Headers(request.headers)
    embedHeaders.set(EMBED_HEADER, "1")
    return NextResponse.next({ request: { headers: embedHeaders } })
  }

  // Fast Edge 404 for literal or encoded wildcard segments under dynamic public
  // routes (`/chien-dich/*`, `/danh-muc/*`, `/u/*`) with zero DB cost and no
  // Set-Cookie headers (DOS/Give#1547).
  if (isWildcardDynamicPath(pathname)) {
    return new NextResponse("Not Found", {
      status: 404,
      headers: {
        "X-Content-Type-Options": "nosniff",
        "X-Robots-Tag": "noindex, nofollow",
        "Content-Type": "text/plain; charset=utf-8",
        "Cache-Control": "public, max-age=300",
      },
    })
  }

  const hadSpoofedEmbed = request.headers.has(EMBED_HEADER)
  if (hadSpoofedEmbed) request.headers.set(EMBED_HEADER, "0")

  // Legacy `/trai-nghiem?du-an=<slug-or-alias>` URLs receive an Edge HTTP 308
  // permanent redirect before OIDC cookie refresh so crawlers and browsers
  // consolidate cleanly to `/trai-nghiem/<canonical-slug>` with zero Set-Cookie
  // (DOS/Give#996). Bare `/trai-nghiem` and unknown `?du-an=` fall through to
  // `/trai-nghiem/page.tsx`.
  if (pathname === "/trai-nghiem" || pathname === "/trai-nghiem/") {
    const canonicalDemoSlug = resolveDemoCampaignSlug(request.nextUrl.searchParams.get("du-an"))
    if (canonicalDemoSlug) {
      return NextResponse.redirect(new URL(demoCampaignHref(canonicalDemoSlug), request.url), 308)
    }
  }

  // Legacy `/me` and `/me/*` organizer & supporter dashboard URLs receive an
  // Edge HTTP 308 permanent redirect before OIDC cookie refresh so bookmarks,
  // email links, and external return URLs (e.g. `?tingee=returned`) consolidate
  // cleanly to canonical Vietnamese `/quan-ly/*` paths with zero Set-Cookie
  // (DOS/Give#1006). Strictly limited to GET/HEAD and closed allowlisted route
  // mappings; POST/other methods and `/api/me/*` pass through untouched.
  if (request.method === "GET" || request.method === "HEAD") {
    const canonicalMePath = resolveLegacyMeRedirectPath(pathname)
    if (canonicalMePath) {
      const target = new URL(canonicalMePath, request.url)
      target.search = request.nextUrl.search
      return NextResponse.redirect(target, 308)
    }

    // Legacy & alias Vietnamese campaign-checker URLs (`/kiem-tra-ai`,
    // `/kiem-tra-chien-dich`) redirect permanently to canonical `/kiem-tra`
    // with query preservation and zero Set-Cookie before OIDC refresh
    // (DOS/Give#1367, DOS/Give#1394).
    if (
      pathname === "/kiem-tra-ai" ||
      pathname === "/kiem-tra-ai/" ||
      pathname === "/kiem-tra-chien-dich" ||
      pathname === "/kiem-tra-chien-dich/"
    ) {
      const target = new URL("/kiem-tra", request.url)
      target.search = request.nextUrl.search
      return NextResponse.redirect(target, 308)
    }
  }

  // Public Open Graph cards, open transparency data exports, organizer public
  // ledger CSV exports, the Speculation Rules JSON ruleset, AI search
  // `/llms.txt` + `/llms-full.txt` Markdown endpoints, public RSS 2.0 & JSON
  // Feed 1.1 feeds, and static web app manifest + brand icons ignore the session
  // so CDN-cached responses never trigger token refresh or carry Set-Cookie
  // headers (DOS/Give#396, DOS/Give#429, DOS/Give#441, DOS/Give#1045,
  // DOS/Give#1504, DOS/Give#1517, DOS/Give#1525, DOS/Give#1558, DOS/Give#1563,
  // DOS/Give#1626, DOS/Give#1803).
  if (
    EXACT_PUBLIC_OG_IMAGE_RE.test(pathname) ||
    EXACT_PUBLIC_TRANSPARENCY_DATA_RE.test(pathname) ||
    EXACT_PUBLIC_ORGANIZER_DIRECTORY_DATA_RE.test(pathname) ||
    EXACT_PUBLIC_STATEMENT_EXPORT_RE.test(pathname) ||
    EXACT_PUBLIC_DOSSIER_EXPORT_RE.test(pathname) ||
    EXACT_PUBLIC_ORGANIZER_LEDGER_RE.test(pathname) ||
    EXACT_PUBLIC_SPECULATION_RULES_RE.test(pathname) ||
    EXACT_PUBLIC_EMBED_LIVE_API_RE.test(pathname) ||
    EXACT_PUBLIC_LLMS_TXT_RE.test(pathname) ||
    EXACT_PUBLIC_RSS_FEED_RE.test(pathname) ||
    EXACT_PUBLIC_JSON_FEED_RE.test(pathname) ||
    EXACT_PUBLIC_WEB_MANIFEST_RE.test(pathname) ||
    EXACT_PUBLIC_BRAND_ICON_RE.test(pathname) ||
    EXACT_PUBLIC_SECURITY_TXT_RE.test(pathname) ||
    EXACT_PUBLIC_OPENSEARCH_RE.test(pathname)
  ) {
    return hadSpoofedEmbed
      ? NextResponse.next({ request: { headers: new Headers(request.headers) } })
      : NextResponse.next()
  }

  const { hostname } = request.nextUrl
  const accessName = cookieName(SESSION_ACCESS, hostname)
  const refreshName = cookieName(SESSION_REFRESH, hostname)
  const access = request.cookies.get(accessName)?.value
  const refresh = request.cookies.get(refreshName)?.value

  if (!refresh || !needsRefresh(access)) {
    return hadSpoofedEmbed
      ? NextResponse.next({ request: { headers: new Headers(request.headers) } })
      : NextResponse.next()
  }

  try {
    const tokens = await refreshTokens(loadOidcConfig(appOrigin(request.nextUrl.origin)), refresh)
    request.cookies.set(accessName, tokens.access_token)
    const response = NextResponse.next({ request })
    response.cookies.set(accessName, tokens.access_token, cookieOptions(hostname, tokens.expires_in))
    if (tokens.refresh_token) {
      response.cookies.set(refreshName, tokens.refresh_token, cookieOptions(hostname, REFRESH_TTL_SECONDS))
    }
    return response
  } catch (error) {
    // Only a refresh token the issuer rejected ends the session. Anything
    // else (a wrong client secret, a timeout, a 5xx, a network error) keeps
    // the cookies so the next request can try again, and is logged so a
    // config mistake fails loudly instead of signing everyone out.
    if (!isDeadRefreshToken(error)) {
      console.warn("auth.refresh.failed", tokenFailureLog(error))
      return hadSpoofedEmbed
        ? NextResponse.next({ request: { headers: new Headers(request.headers) } })
        : NextResponse.next()
    }
    request.cookies.delete(accessName)
    const response = NextResponse.next({ request })
    response.cookies.set(accessName, "", cookieOptions(hostname, 0))
    response.cookies.set(refreshName, "", cookieOptions(hostname, 0))
    return response
  }
}

export const config = {
  // Public covers, Open Graph cards, statement CSV exports, open transparency data
  // exports, crawlers, and anonymous analytics ignore the session, so they must never
  // trigger token refresh or carry rotated session cookies.
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|robots\\.txt(?:\\?|$)|sitemap\\.xml(?:\\?|$)|manifest\\.webmanifest/?(?:\\?|$)|\\.well-known/security\\.txt/?(?:\\?|$)|opensearch\\.xml/?(?:\\?|$)|(?:icon(?:-512(?:-maskable)?)?|apple-icon)/?(?:\\?|$)|llms(?:-full)?\\.txt/?(?:\\?|$)|(?:(?:chien-dich|huong-dan)|danh-muc/[a-z0-9-]+|chien-dich/[a-z0-9-]+/cap-nhat)/feed\\.(?:xml|json)/?(?:\\?|$)|api/speculation-rules/?(?:\\?|$)|api/embed/[a-z0-9-]+/live/?(?:\\?|$)|api/cron|api/webhooks/|api/analytics/|auth/|media/public/|chien-dich/[a-z0-9-]+/sao-ke/(?:export|ledger\\.json)/?(?:\\?|$)|chien-dich/[a-z0-9-]+/bao-cao/export/?(?:\\?|$)|minh-bach/(?:export|ledger\\.json)/?(?:\\?|$)|to-chuc/(?:export|organizers\\.json)/?(?:\\?|$)|u/[a-z0-9-]+/(?:ledger\\.csv|dossier\\.json)/?(?:\\?|$)|(?:opengraph-image|(?:minh-bach|doanh-nghiep|don-vi-to-chuc|trai-nghiem|kiem-tra-sao-ke|nghi-dinh-93|gioi-thieu|kiem-tra|du-toan|de-xuat-csr|tro-ly|tao-poster-qr|tao-chien-dich|chien-dich|danh-muc|to-chuc|huong-dan)/opengraph-image|huong-dan/(?:goi-von-cong-dong|nguoi-ung-ho-goi-von|kiem-tra-tu-thien|gay-quy-nghi-dinh-93|sao-ke-cong-khai|tai-tro-doi-ung-csr|ung-ho-an-toan|tao-chien-dich-minh-bach|lap-du-toan-giai-ngan|tao-poster-vietqr)/opengraph-image|(?:u|chien-dich|danh-muc|trai-nghiem)/[a-z0-9-]+/opengraph-image|u/[a-z0-9-]+/report/opengraph-image|chien-dich/[a-z0-9-]+/(?:sao-ke|bao-cao|doi-ung|cap-nhat)/opengraph-image)/?(?:\\?|$)).*)",
  ],
}
