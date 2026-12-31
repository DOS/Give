import type { OrganizerKind } from "./campaigns"
import { EMBED_THEME_LABELS, EMBED_THEMES, escapeHtmlAttr, type EmbedTheme } from "./embed"
import { CANONICAL_GIVE_SHARE_ORIGIN, containsGvCode, sanitizeGiveShareOrigin } from "./give-share-origin"
import { organizerProfileHref } from "./organizer-handle"
import { sanitizeTrustBadgeDisplayName, sanitizeTrustBadgeHandle } from "./organizer-trust-badge"

/**
 * Pure, client-safe helpers for the clickjacking-safe `/embed/to-chuc`
 * Live Embeddable Organizers Directory Widget and its 1-click `<iframe>`
 * snippet builder on `/to-chuc` (Give v116C, DOS/Give#1557).
 *
 * Security, Decree 13/2023 zero-PII & honesty invariants:
 * - 100% browser-local & SSR-safe: zero `server-only`, Node, Supabase, or AI
 *   SDK imports; zero network calls; zero cookies.
 * - Strictly allowlists query parameters (`theme=light|dark|auto`,
 *   `compact=1`, `verified=1`, `kind=organization|individual`).
 * - Normalizes origins via `sanitizeGiveShareOrigin` (canonical
 *   `https://give.vn` or safe `https://<subdomain>.give.vn`).
 * - Validates every organizer handle via `sanitizeTrustBadgeHandle` and rejects
 *   any embedded `GV...` code before building `/u/[handle]` outbound links.
 * - Escapes every interpolated `<iframe>` HTML attribute via `escapeHtmlAttr`.
 * - Scrubs Decree 13 PII, `GV...` codes, emails, URLs, and spoofed "Đã xác minh"
 *   claims on unverified organizer display names via `sanitizeTrustBadgeDisplayName`,
 *   failing closed to `ORGANIZER_DIRECTORY_EMBED_FALLBACK_NAME`.
 * - Caps explained disbursement percentages at `<= 99%` whenever any
 *   unexplained outflow exists, is malformed, or contradicts ledger totals.
 */

export { EMBED_THEME_LABELS, EMBED_THEMES, escapeHtmlAttr, type EmbedTheme }

export const ORGANIZER_DIRECTORY_EMBED_CANONICAL_ORIGIN = CANONICAL_GIVE_SHARE_ORIGIN
export const ORGANIZER_DIRECTORY_EMBED_PATH = "/embed/to-chuc"
export const ORGANIZER_DIRECTORY_EMBED_CANONICAL_PATH = "/to-chuc"
export const ORGANIZER_DIRECTORY_EMBED_CHECKER_PATH = "/kiem-tra"

export const ORGANIZER_DIRECTORY_EMBED_HEIGHT_STANDARD = 600
export const ORGANIZER_DIRECTORY_EMBED_HEIGHT_COMPACT = 400

export const ORGANIZER_DIRECTORY_EMBED_LIMIT_STANDARD = 5
export const ORGANIZER_DIRECTORY_EMBED_LIMIT_COMPACT = 3

export const ORGANIZER_DIRECTORY_EMBED_FALLBACK_NAME = "Người tổ chức công khai"

export type OrganizerDirectoryEmbedKind = OrganizerKind | null

export const ORGANIZER_DIRECTORY_EMBED_KIND_OPTIONS: readonly {
  value: OrganizerDirectoryEmbedKind
  label: string
}[] = [
  { value: null, label: "Tất cả" },
  { value: "organization", label: "Tổ chức" },
  { value: "individual", label: "Cá nhân" },
]

export interface OrganizerDirectoryEmbedOptions {
  theme: EmbedTheme
  compact: boolean
  verified: boolean
  kind: OrganizerDirectoryEmbedKind
}

export interface OrganizerEmbedExplainedStats {
  readonly disbursementsExplainedPercent: number | null
  readonly totalDisbursedVnd: number
  readonly totalExplainedOutVnd: number
  readonly totalUnexplainedOutCount: number
}

function firstParam(value: string | string[] | undefined): string {
  return (Array.isArray(value) ? value[0] : value) ?? ""
}

/** Clamps arbitrary numeric metrics to a safe non-negative integer (`0` for negative/NaN/Infinity). */
export function clampNonNegativeInt(value: number): number {
  return Number.isFinite(value) ? Math.max(0, Math.trunc(value)) : 0
}

/** Returns the maximum number of organizers rendered in `/embed/to-chuc`. */
export function organizerDirectoryEmbedLimit(compact: boolean): number {
  return compact ? ORGANIZER_DIRECTORY_EMBED_LIMIT_COMPACT : ORGANIZER_DIRECTORY_EMBED_LIMIT_STANDARD
}

/** Returns the recommended `<iframe>` height in pixels for `/embed/to-chuc`. */
export function organizerDirectoryEmbedHeight(compact: boolean): number {
  return compact ? ORGANIZER_DIRECTORY_EMBED_HEIGHT_COMPACT : ORGANIZER_DIRECTORY_EMBED_HEIGHT_STANDARD
}

/**
 * Parses strictly allowlisted `/embed/to-chuc` query parameters
 * (`theme=light|dark|auto`, `compact=1`, `verified=1`,
 * `kind=organization|individual`). Unknown or malformed inputs safely fall
 * back to defaults so untrusted query strings never reach styles, classes,
 * filters, or outbound URLs.
 */
export function parseOrganizerDirectoryEmbedOptions(
  params: Record<string, string | string[] | undefined> = {}
): OrganizerDirectoryEmbedOptions {
  const rawTheme = firstParam(params.theme).trim().toLowerCase()
  const theme: EmbedTheme = rawTheme === "dark" || rawTheme === "auto" ? rawTheme : "light"
  const compact = firstParam(params.compact).trim() === "1"
  const verified = firstParam(params.verified).trim() === "1"
  const rawKind = firstParam(params.kind).trim().toLowerCase()
  const kind: OrganizerDirectoryEmbedKind = rawKind === "organization" || rawKind === "individual" ? rawKind : null
  return { theme, compact, verified, kind }
}

/**
 * Builds the relative `/embed/to-chuc` path with strictly allowlisted query
 * parameters. Default values (`light`, `compact=false`, `verified=false`,
 * `kind=null`) are omitted for clean URLs.
 */
export function buildOrganizerDirectoryEmbedPath(options: Partial<OrganizerDirectoryEmbedOptions> = {}): string {
  const params = new URLSearchParams()
  if (options.theme === "dark" || options.theme === "auto") {
    params.set("theme", options.theme)
  }
  if (options.compact === true) {
    params.set("compact", "1")
  }
  if (options.verified === true) {
    params.set("verified", "1")
  }
  if (options.kind === "organization" || options.kind === "individual") {
    params.set("kind", options.kind)
  }
  const query = params.toString()
  return `${ORGANIZER_DIRECTORY_EMBED_PATH}${query ? `?${query}` : ""}`
}

/**
 * Builds the canonical absolute embed URL
 * (`https://give.vn/embed/to-chuc?...` or a safe
 * `https://<subdomain>.give.vn/embed/to-chuc?...`).
 */
export function buildOrganizerDirectoryEmbedUrl(
  options: Partial<OrganizerDirectoryEmbedOptions> & { origin?: string | null } = {}
): string {
  const safeOrigin = sanitizeGiveShareOrigin(options.origin)
  return `${safeOrigin}${buildOrganizerDirectoryEmbedPath(options)}`
}

/**
 * Builds the canonical outbound `/to-chuc` directory link preserving
 * allowlisted `kind` and `verified` filters.
 */
export function buildOrganizerDirectoryOutboundUrl(
  options: {
    origin?: string | null
    verified?: boolean
    kind?: OrganizerDirectoryEmbedKind
  } = {}
): string {
  const safeOrigin = sanitizeGiveShareOrigin(options.origin)
  const params = new URLSearchParams()
  if (options.kind === "organization" || options.kind === "individual") {
    params.set("kind", options.kind)
  }
  if (options.verified === true) {
    params.set("verified", "1")
  }
  const query = params.toString()
  return `${safeOrigin}${ORGANIZER_DIRECTORY_EMBED_CANONICAL_PATH}${query ? `?${query}` : ""}`
}

/**
 * Validates and normalizes an organizer handle for public third-party embeds,
 * rejecting reserved, malformed, PII-bearing (`0901234567`, `quy-0901-234-567`),
 * or `GV...` code handles. Returns `null` when unsafe.
 */
export function sanitizeOrganizerEmbedHandle(handle: string | null | undefined): string | null {
  const safeHandle = sanitizeTrustBadgeHandle(handle)
  if (!safeHandle || containsGvCode(safeHandle)) return null
  return safeHandle
}

/**
 * Builds a canonical outbound `/u/[handle]` profile link for an organizer row
 * inside `/embed/to-chuc`. Returns `null` on invalid, reserved, PII-bearing,
 * or `GV...` code handles.
 */
export function buildOrganizerProfileOutboundUrl(
  handle: string | null | undefined,
  options: { origin?: string | null } = {}
): string | null {
  const safeHandle = sanitizeOrganizerEmbedHandle(handle)
  if (!safeHandle) return null
  const safeOrigin = sanitizeGiveShareOrigin(options.origin)
  return `${safeOrigin}${organizerProfileHref(safeHandle)}`
}

/**
 * Scrubs accidental Decree 13 PII, `GV...` codes, emails, URLs, control
 * characters, and spoofed "Đã xác minh" claims (when `isVerified` is not
 * explicitly `true`) from an organizer display name shown in third-party
 * embeds, failing closed to `fallback` if nothing safe remains.
 */
export function sanitizeOrganizerEmbedDisplayName(
  raw: string | null | undefined,
  options: { isVerified?: boolean; fallback?: string } = {}
): string {
  const fallback = options.fallback ?? ORGANIZER_DIRECTORY_EMBED_FALLBACK_NAME
  const scrubbed = sanitizeTrustBadgeDisplayName(raw, options.isVerified === true)
  return scrubbed || fallback
}

/** Builds a concise, accurate Vietnamese iframe title reflecting active filters. */
export function buildOrganizerDirectoryEmbedTitle(
  options: Partial<Pick<OrganizerDirectoryEmbedOptions, "kind" | "verified">> & { title?: string | null } = {}
): string {
  const explicit = options.title
    ? sanitizeOrganizerEmbedDisplayName(options.title, {
        isVerified: options.verified === true,
        fallback: "",
      })
    : ""
  if (explicit) return explicit
  const subject =
    options.kind === "organization" ? "Tổ chức" : options.kind === "individual" ? "Cá nhân" : "Người tổ chức"
  const verifiedPart = options.verified === true ? " đã xác minh" : ""
  return `${subject}${verifiedPart} minh bạch · Give.vn`
}

/**
 * Builds an HTML-escaped, lazy-loaded `<iframe>` snippet pointing to
 * `/embed/to-chuc` with `referrerpolicy="strict-origin-when-cross-origin"`.
 */
export function buildOrganizerDirectoryEmbedIframeCode(
  options: Partial<OrganizerDirectoryEmbedOptions> & {
    origin?: string | null
    title?: string | null
  } = {}
): string {
  const src = buildOrganizerDirectoryEmbedUrl(options)
  const height = organizerDirectoryEmbedHeight(options.compact === true)
  const iframeTitle = buildOrganizerDirectoryEmbedTitle({
    kind: options.kind,
    verified: options.verified,
    title: options.title,
  })

  return `<iframe src="${escapeHtmlAttr(src)}" title="${escapeHtmlAttr(iframeTitle)}" width="100%" height="${height}" style="border:0;border-radius:6px;overflow:hidden" loading="lazy" referrerpolicy="strict-origin-when-cross-origin"></iframe>`
}

/**
 * Resolves the honest disbursement-explained percentage (`0..100`, or `null`
 * when no disbursements exist or figures are malformed) for an organizer row.
 *
 * Guarantees the percentage is strictly capped at `<= 99` whenever
 * `totalUnexplainedOutCount > 0`, `totalUnexplainedOutCount` is malformed, or
 * `totalExplainedOutVnd < totalDisbursedVnd`.
 */
export function resolveOrganizerEmbedExplainedPercent(stats: OrganizerEmbedExplainedStats): number | null {
  const disbursed = stats.totalDisbursedVnd
  const explained = stats.totalExplainedOutVnd
  const unexplainedCount = stats.totalUnexplainedOutCount

  if (
    typeof stats.disbursementsExplainedPercent !== "number" ||
    !Number.isFinite(stats.disbursementsExplainedPercent) ||
    stats.disbursementsExplainedPercent < 0 ||
    stats.disbursementsExplainedPercent > 100 ||
    !Number.isFinite(disbursed) ||
    disbursed <= 0 ||
    !Number.isFinite(explained) ||
    explained < 0
  ) {
    return null
  }

  const clampedExplained = Math.min(disbursed, explained)
  const computedFromLedger = Math.floor((clampedExplained * 100) / disbursed)
  const rawPercent = Math.min(Math.floor(stats.disbursementsExplainedPercent), computedFromLedger)

  const hasUnexplained =
    !Number.isFinite(unexplainedCount) || unexplainedCount < 0 || unexplainedCount > 0 || clampedExplained < disbursed

  return hasUnexplained ? Math.min(99, Math.max(0, rawPercent)) : Math.min(100, Math.max(0, rawPercent))
}
