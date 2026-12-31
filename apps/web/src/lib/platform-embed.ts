import { EMBED_THEME_LABELS, EMBED_THEMES, escapeHtmlAttr, type EmbedTheme } from "./embed"
import { CANONICAL_GIVE_SHARE_ORIGIN, sanitizeGiveShareOrigin } from "./give-share-origin"

/**
 * Pure, client-safe helpers for the clickjacking-safe `/embed/minh-bach`
 * Live Platform Transparency Counter Widget and its copy-paste `<iframe>`
 * snippet builder on `/minh-bach` (Give v113E, DOS/Give#1528).
 *
 * Security, Decree 13/2023 zero-PII & honesty invariants:
 * - 100% browser-local & SSR-safe: zero `server-only`, Node, Supabase, or AI
 *   SDK imports; zero network calls; zero cookies.
 * - Strictly allowlists query parameters (`theme=light|dark|auto`, `compact=1`).
 * - Normalizes origins via `sanitizeGiveShareOrigin` (canonical
 *   `https://give.vn` or safe `https://<subdomain>.give.vn`).
 * - Escapes every interpolated `<iframe>` HTML attribute via `escapeHtmlAttr`.
 * - Caps explained disbursement percentages at `<= 99%` whenever any
 *   unexplained outflow exists, is malformed, or contradicts ledger totals.
 */

export { EMBED_THEME_LABELS, EMBED_THEMES, escapeHtmlAttr, type EmbedTheme }

export const PLATFORM_EMBED_CANONICAL_ORIGIN = CANONICAL_GIVE_SHARE_ORIGIN
export const PLATFORM_EMBED_PATH = "/embed/minh-bach"
export const PLATFORM_EMBED_CANONICAL_PATH = "/minh-bach"
export const PLATFORM_EMBED_CHECKER_PATH = "/kiem-tra"

export const PLATFORM_EMBED_HEIGHT_DEFAULT = 300
export const PLATFORM_EMBED_HEIGHT_COMPACT = 200

export const PLATFORM_EMBED_DEFAULT_TITLE = "Bảng minh bạch công khai toàn nền tảng · Give.vn"

export interface PlatformEmbedOptions {
  theme: EmbedTheme
  compact: boolean
}

export interface PlatformEmbedExplainedStats {
  readonly disbursementsExplainedPercent: number | null
  readonly totalDisbursedVnd: number
  readonly totalExplainedOutVnd: number
  readonly totalUnexplainedOutCount: number
}

function firstParam(value: string | string[] | undefined): string {
  return (Array.isArray(value) ? value[0] : value) ?? ""
}

/**
 * Parses strictly allowlisted `/embed/minh-bach` query parameters
 * (`theme=light|dark|auto`, `compact=1`). Unknown or malformed inputs fall
 * back safely to defaults so untrusted query strings never reach styles,
 * classes, or outbound URLs.
 */
export function parsePlatformEmbedOptions(
  params: Record<string, string | string[] | undefined> = {}
): PlatformEmbedOptions {
  const rawTheme = firstParam(params.theme).trim().toLowerCase()
  const theme: EmbedTheme = rawTheme === "dark" || rawTheme === "auto" ? rawTheme : "light"
  const compact = firstParam(params.compact).trim() === "1"
  return { theme, compact }
}

/**
 * Builds the relative `/embed/minh-bach` path with strictly allowlisted query
 * parameters (`theme=dark|auto`, `compact=1`). Default values (`light`,
 * `compact=false`) are omitted for clean URLs.
 */
export function buildPlatformEmbedPath(options: { theme?: EmbedTheme; compact?: boolean } = {}): string {
  const params = new URLSearchParams()
  if (options.theme === "dark" || options.theme === "auto") {
    params.set("theme", options.theme)
  }
  if (options.compact === true) {
    params.set("compact", "1")
  }
  const query = params.toString()
  return `${PLATFORM_EMBED_PATH}${query ? `?${query}` : ""}`
}

/**
 * Builds the canonical absolute embed URL (`https://give.vn/embed/minh-bach?...`
 * or a safe `https://<subdomain>.give.vn/embed/minh-bach?...`).
 */
export function buildPlatformEmbedUrl(
  options: { origin?: string | null; theme?: EmbedTheme; compact?: boolean } = {}
): string {
  const safeOrigin = sanitizeGiveShareOrigin(options.origin)
  return `${safeOrigin}${buildPlatformEmbedPath(options)}`
}

/**
 * Builds the canonical outbound `/minh-bach` ledger link for `/embed/minh-bach`.
 */
export function buildPlatformOutboundUrl(options: { origin?: string | null } = {}): string {
  const safeOrigin = sanitizeGiveShareOrigin(options.origin)
  return `${safeOrigin}${PLATFORM_EMBED_CANONICAL_PATH}`
}

/**
 * Builds an HTML-escaped, lazy-loaded `<iframe>` snippet pointing to
 * `/embed/minh-bach` with `referrerpolicy="strict-origin-when-cross-origin"`.
 */
export function buildPlatformEmbedIframeCode(
  options: {
    origin?: string | null
    theme?: EmbedTheme
    compact?: boolean
    title?: string
  } = {}
): string {
  const src = buildPlatformEmbedUrl(options)
  const height = options.compact === true ? PLATFORM_EMBED_HEIGHT_COMPACT : PLATFORM_EMBED_HEIGHT_DEFAULT
  const cleanedTitle = options.title?.replace(/\s+/g, " ").trim()
  const iframeTitle = cleanedTitle || PLATFORM_EMBED_DEFAULT_TITLE

  return `<iframe src="${escapeHtmlAttr(src)}" title="${escapeHtmlAttr(iframeTitle)}" width="100%" height="${height}" style="border:0;border-radius:6px;overflow:hidden" loading="lazy" referrerpolicy="strict-origin-when-cross-origin"></iframe>`
}

/**
 * Resolves the honest disbursement-explained percentage (`0..100`, or `null`
 * when no disbursements exist or figures are malformed) for `/embed/minh-bach`.
 *
 * Guarantees the percentage is strictly capped at `<= 99` whenever
 * `totalUnexplainedOutCount > 0`, `totalUnexplainedOutCount` is malformed, or
 * `totalExplainedOutVnd < totalDisbursedVnd` (matching `platform-transparency-share.ts`).
 */
export function resolvePlatformEmbedExplainedPercent(stats: PlatformEmbedExplainedStats): number | null {
  const disbursed = stats.totalDisbursedVnd
  const explained = stats.totalExplainedOutVnd
  const unexplainedCount = stats.totalUnexplainedOutCount

  if (
    stats.disbursementsExplainedPercent === null ||
    !Number.isFinite(disbursed) ||
    disbursed <= 0 ||
    !Number.isFinite(explained) ||
    explained < 0
  ) {
    return null
  }

  const clampedExplained = Math.min(disbursed, explained)
  const computedFromLedger = Math.floor((clampedExplained * 100) / disbursed)

  let rawPercent = computedFromLedger
  if (
    typeof stats.disbursementsExplainedPercent === "number" &&
    Number.isFinite(stats.disbursementsExplainedPercent) &&
    stats.disbursementsExplainedPercent >= 0 &&
    stats.disbursementsExplainedPercent <= 100
  ) {
    rawPercent = Math.min(Math.floor(stats.disbursementsExplainedPercent), computedFromLedger)
  }

  const hasUnexplained =
    !Number.isFinite(unexplainedCount) || unexplainedCount < 0 || unexplainedCount > 0 || clampedExplained < disbursed

  return hasUnexplained ? Math.min(99, Math.max(0, rawPercent)) : Math.min(100, Math.max(0, rawPercent))
}
