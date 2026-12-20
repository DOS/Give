import { safeJsonLd } from "@/lib/jsonld"

/**
 * Public read-only routes eligible for conservative `moderate` document prefetch
 * (DOS/Give#758). Every path outside this allowlist is ignored by default, and
 * `PUBLIC_SPECULATION_EXCLUDED_HREFS` adds defense-in-depth `not` exclusions.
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
  "/kiem-tra-ai",
  "/trai-nghiem",
  "/doanh-nghiep",
  "/don-vi-to-chuc",
  "/du-toan",
  "/de-xuat-csr",
  "/tro-ly",
  "/tao-poster-qr",
  "/nghi-dinh-93",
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

const SERIALIZED_SPECULATION_RULES = safeJsonLd(buildPublicSpeculationRules())

/**
 * Conservative Speculation Rules API document prefetch (`eagerness: "moderate"`,
 * never aggressive `prerender` so analytics beacons and dynamic state stay free
 * of unintended side effects). Mounted in `RootLayout` for normal pages only and
 * omitted on `/embed/*` widgets (DOS/Give#758).
 */
export function SpeculationRules() {
  return <script type="speculationrules" dangerouslySetInnerHTML={{ __html: SERIALIZED_SPECULATION_RULES }} />
}
