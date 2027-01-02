/**
 * Shared public Speculation Rules definitions served via the
 * `Speculation-Rules: "/api/speculation-rules"` HTTP response header
 * (`GET /api/speculation-rules`, DOS/Give#758 & DOS/Give#1045).
 *
 * Serving rules out-of-band via HTTP header instead of inline
 * `<script type="speculationrules">` keeps rendered HTML free of literal `/*`
 * wildcard strings that Googlebot's HTML parser otherwise scrapes and crawls.
 */
export const SPECULATION_RULES_ENDPOINT = "/api/speculation-rules"

/** RFC 8941 Structured Field String required by the `Speculation-Rules` header spec. */
export const SPECULATION_RULES_HEADER_VALUE = `"${SPECULATION_RULES_ENDPOINT}"`

/** Strict MIME type required by Chromium's external Speculation Rules parser. */
export const SPECULATION_RULES_CONTENT_TYPE = "application/speculationrules+json; charset=utf-8"

export const SPECULATION_RULES_CACHE_CONTROL = "public, max-age=3600, stale-while-revalidate=86400"

/**
 * Public read-only routes eligible for conservative `moderate` document prefetch.
 * Every path outside this allowlist is ignored by default, and
 * `PUBLIC_SPECULATION_EXCLUDED_HREFS` adds defense-in-depth `not` exclusions.
 *
 * Every entry MUST be root-relative (starting with `/`) so WHATWG `URLPattern`
 * resolves identically against the external ruleset URL
 * `https://give.vn/api/speculation-rules` as against any page URL.
 */
export const PUBLIC_SPECULATION_ALLOWLIST = [
  "/",
  "/chien-dich",
  "/chien-dich/*",
  "/danh-muc",
  "/danh-muc/*",
  "/to-chuc",
  "/u/*",
  "/minh-bach",
  "/kiem-tra-sao-ke",
  "/kiem-tra",
  "/trai-nghiem",
  "/trai-nghiem/*",
  "/doanh-nghiep",
  "/don-vi-to-chuc",
  "/nha-sang-tao",
  "/du-toan",
  "/du-toan-goi-von",
  "/de-xuat-csr",
  "/tro-ly",
  "/tao-poster-qr",
  "/nghi-dinh-93",
  "/huong-dan",
  "/huong-dan/*",
  "/gioi-thieu",
  "/dieu-khoan",
  "/bao-mat",
  "/lien-he",
] as const

/**
 * Explicit `not` exclusions for authenticated, mutating, admin, embed, API,
 * single-use token, file export, and action query-string URLs. Both bare paths
 * and `/*` wildcards are listed because `URLPattern` trailing wildcards do not
 * match bare paths on their own.
 */
export const PUBLIC_SPECULATION_EXCLUDED_HREFS = [
  "/admin",
  "/admin/*",
  "/quan-ly",
  "/quan-ly/*",
  "/me",
  "/me/*",
  "/api",
  "/api/*",
  "/auth",
  "/auth/*",
  "/embed",
  "/embed/*",
  "/tao-chien-dich",
  "/tao-chien-dich*",
  "/tao-chien-dich/*",
  "/start",
  "/start/*",
  "/donations",
  "/donations/*",
  "/invites",
  "/invites/*",
  "/plans",
  "/plans/*",
  "/email",
  "/email/*",
  "/media",
  "/media/*",
  "/u/*/ledger.csv",
  "/u/*/ledger.csv/*",
  "/u/*/report",
  "/u/*/report/*",
  "/minh-bach/export",
  "/minh-bach/export/*",
  "/minh-bach/ledger.json",
  "/to-chuc/export",
  "/to-chuc/export/*",
  "/to-chuc/organizers.json",
  "/to-chuc/organizers.json/*",
  "/llms.txt",
  "/llms.txt/*",
  "/llms-full.txt",
  "/llms-full.txt/*",
  "/manifest.webmanifest",
  "/manifest.webmanifest/*",
  "/.well-known/security.txt",
  "/.well-known/security.txt/*",
  "/opensearch.xml",
  "/opensearch.xml/*",
  "/icon",
  "/icon/*",
  "/icon-512",
  "/icon-512/*",
  "/icon-512-maskable",
  "/icon-512-maskable/*",
  "/apple-icon",
  "/apple-icon/*",
  "/chien-dich/feed.xml",
  "/chien-dich/feed.xml/*",
  "/chien-dich/feed.json",
  "/chien-dich/feed.json/*",
  "/huong-dan/feed.xml",
  "/huong-dan/feed.xml/*",
  "/huong-dan/feed.json",
  "/huong-dan/feed.json/*",
  "/danh-muc/*/feed.xml",
  "/danh-muc/*/feed.xml/*",
  "/danh-muc/*/feed.json",
  "/danh-muc/*/feed.json/*",
  "/chien-dich/*/sao-ke/export",
  "/chien-dich/*/sao-ke/export/*",
  "/chien-dich/*/bao-cao",
  "/chien-dich/*/bao-cao/*",
  "/chien-dich/*/dong-hanh",
  "/chien-dich/*/dong-hanh/*",
  "/*/opengraph-image",
  "/*/*/opengraph-image",
  "/*\\?*logout*",
  "/*\\?*action*",
  "/*\\?*token=*",
  "/*\\?*code=*",
  "/*\\?*preview=*",
  "/*\\?*show_hidden*",
] as const

export const PUBLIC_SPECULATION_EXCLUDED_SELECTORS = "[rel~=nofollow], [download], [target=_blank], [data-no-prefetch]"

/**
 * Builds conservative Speculation Rules API document prefetch rules
 * (`eagerness: "moderate"`, never aggressive `prerender` so analytics beacons
 * and dynamic state stay free of unintended side effects).
 */
export function buildPublicSpeculationRules() {
  return {
    prefetch: [
      {
        tag: "give-public-prefetch",
        source: "document" as const,
        eagerness: "moderate" as const,
        where: {
          and: [
            { href_matches: [...PUBLIC_SPECULATION_ALLOWLIST] },
            { not: { href_matches: [...PUBLIC_SPECULATION_EXCLUDED_HREFS] } },
            { not: { selector_matches: PUBLIC_SPECULATION_EXCLUDED_SELECTORS } },
          ],
        },
      },
    ],
  }
}
