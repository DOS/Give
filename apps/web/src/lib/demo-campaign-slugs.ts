/**
 * Lightweight, zero-data demo campaign slug catalog & resolver shared between
 * Edge `proxy.ts` (for HTTP 308 permanent redirects from legacy `/trai-nghiem?du-an=`)
 * and `@/lib/demo-campaign` (single source of truth without pulling the demo
 * copy dataset into the proxy bundle, DOS/Give#996).
 */

export const DEMO_CAMPAIGN_SLUGS = [
  "nuoc-sach-ban-may",
  "bua-com-vung-cao",
  "nhip-cau-dan-sinh",
  "anh-sang-hoc-duong",
  "ky-su-dai-viet",
  "lang-gom-cham",
] as const

export type DemoProjectSlug = (typeof DEMO_CAMPAIGN_SLUGS)[number]

export const LEGACY_DEMO_SLUG_ALIASES: Readonly<Record<string, DemoProjectSlug>> = {
  "nuoc-sach-vung-cao-ban-may-demo": "nuoc-sach-ban-may",
}

const DEMO_CAMPAIGN_SLUG_SET: ReadonlySet<string> = new Set(DEMO_CAMPAIGN_SLUGS)

/** Centralized route builder for `/trai-nghiem/[slug]` (DOS/Give#984). */
export function demoCampaignHref(slug: DemoProjectSlug): string {
  return `/trai-nghiem/${encodeURIComponent(slug)}`
}

/**
 * Resolves a raw slug (or legacy alias) strictly to a canonical `DemoProjectSlug`,
 * returning `null` when missing or unknown (used by `proxy.ts` HTTP 308 redirects,
 * `/trai-nghiem` fallback redirector, and `/trai-nghiem/[slug]` 404 checks).
 */
export function resolveDemoCampaignSlug(rawSlug: string | null | undefined): DemoProjectSlug | null {
  const normalized = rawSlug?.trim().toLowerCase() ?? ""
  if (!normalized) return null
  const canonical = Object.hasOwn(LEGACY_DEMO_SLUG_ALIASES, normalized)
    ? LEGACY_DEMO_SLUG_ALIASES[normalized]
    : normalized
  return DEMO_CAMPAIGN_SLUG_SET.has(canonical) ? (canonical as DemoProjectSlug) : null
}
