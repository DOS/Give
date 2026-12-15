export const GA_MEASUREMENT_ID_RE = /^G-[A-Z0-9]{6,20}$/

/**
 * Sensitive, account-scoped, staff, and embeddable routes where third-party
 * analytics scripts and pageview events must never run (Decree 13/2023/NĐ-CP):
 * - `/embed`: third-party iframe widgets (`x-give-embed: 1`, zero cookies/trackers)
 * - `/donations`: guest tracking URLs carrying transfer reference codes
 * - `/invites`: co-organizer invitation URLs carrying single-use secret tokens
 * - `/auth`: DOS.Me OAuth 2.1 PKCE login/callback routes
 * - `/admin`: internal moderation & compliance workbenches
 * - `/me`: authenticated donor & organizer dashboards
 */
export const GA_SUPPRESSED_PATH_PREFIXES = ["/embed", "/donations", "/invites", "/auth", "/admin", "/me"] as const

export interface GaEnvironment {
  NEXT_PUBLIC_GA_MEASUREMENT_ID?: string
  VERCEL_ENV?: string
  NODE_ENV?: string
}

export interface GaPageViewPayload {
  page_path: string
  page_location: string
  send_to: string
}

declare global {
  interface Window {
    dataLayer?: unknown[]
    gtag?: (...args: unknown[]) => void
  }
}

/**
 * Trims and strictly validates a Google Analytics 4 Measurement ID (`G-XXXXXXXXXX`).
 * Rejects lowercase characters, non-GA4 prefixes (`UA-`, `GTM-`), or injection strings.
 */
export function parseGaMeasurementId(raw: string | undefined | null): string | null {
  if (typeof raw !== "string") return null
  const trimmed = raw.trim()
  if (!GA_MEASUREMENT_ID_RE.test(trimmed)) return null
  return trimmed
}

/**
 * Returns `true` strictly in Production:
 * - When `VERCEL_ENV` is set/non-empty: only `"production"` activates GA4
 *   (so Vercel Preview / `beta.give.vn` and Development return `false` even though
 *   `NODE_ENV` is `"production"` on Preview builds).
 * - When `VERCEL_ENV` is unset/empty: falls back to `NODE_ENV === "production"`.
 */
export function isGaProductionEnvironment(env: { VERCEL_ENV?: string; NODE_ENV?: string }): boolean {
  const vercelEnv = typeof env.VERCEL_ENV === "string" ? env.VERCEL_ENV.trim() : ""
  if (vercelEnv.length > 0) {
    return vercelEnv.toLowerCase() === "production"
  }
  const nodeEnv = typeof env.NODE_ENV === "string" ? env.NODE_ENV.trim() : ""
  return nodeEnv === "production"
}

/**
 * Resolves the active GA4 Measurement ID only when running in Production
 * and `NEXT_PUBLIC_GA_MEASUREMENT_ID` passes strict format validation.
 */
export function resolveGaMeasurementId(env: GaEnvironment): string | null {
  if (!isGaProductionEnvironment(env)) return null
  return parseGaMeasurementId(env.NEXT_PUBLIC_GA_MEASUREMENT_ID)
}

/**
 * Normalizes a URL pathname by stripping query parameters and hashes,
 * collapsing duplicate slashes, and trimming trailing slashes (preserving `"/"`).
 */
export function normalizeGaPathname(pathname: string | null | undefined): string | null {
  if (typeof pathname !== "string") return null
  const withoutQueryOrHash = pathname.trim().split(/[?#]/, 1)[0]?.trim() ?? ""
  if (!withoutQueryOrHash) return null
  const withLeadingSlash = withoutQueryOrHash.startsWith("/") ? withoutQueryOrHash : `/${withoutQueryOrHash}`
  const collapsed = withLeadingSlash.replace(/\/+/g, "/")
  return collapsed.length > 1 ? collapsed.replace(/\/+$/, "") : collapsed
}

/**
 * Fail-closed check returning `true` when GA4 must be suppressed for the given pathname.
 */
export function isGaSuppressedPathname(pathname: string | null | undefined): boolean {
  const normalized = normalizeGaPathname(pathname)
  if (!normalized) return true
  const lower = normalized.toLowerCase()
  return GA_SUPPRESSED_PATH_PREFIXES.some((prefix) => lower === prefix || lower.startsWith(`${prefix}/`))
}

/**
 * Builds the `googletagmanager.com/gtag/js` script URL for a validated Measurement ID.
 */
export function buildGaScriptSrc(measurementId: string): string | null {
  const validId = parseGaMeasurementId(measurementId)
  if (!validId) return null
  return `https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(validId)}`
}

/**
 * Builds the privacy-hardened inline `gtag` initialization script.
 * Returns `""` if `measurementId` is invalid so unvalidated strings are never interpolated.
 *
 * Sets `send_page_view: false` on initial config so SPA route transitions and initial loads
 * are controlled exclusively via `recordGaPageView` (which strips query strings/hashes and
 * suppresses sensitive routes).
 */
export function buildGaInitScript(measurementId: string): string {
  const validId = parseGaMeasurementId(measurementId)
  if (!validId) return ""
  const idLiteral = JSON.stringify(validId)
  return [
    "window.dataLayer = window.dataLayer || [];",
    "function gtag(){window.dataLayer.push(arguments);}",
    "window.gtag = window.gtag || gtag;",
    'gtag("js", new Date());',
    `gtag("config", ${idLiteral}, { anonymize_ip: true, allow_google_signals: false, allow_ad_personalization_signals: false, send_page_view: false });`,
  ].join("\n")
}

/**
 * Builds a sanitized `page_view` event payload that omits query strings and URL fragments.
 * Returns `null` when the Measurement ID is invalid or the pathname is suppressed.
 */
export function buildGaPageViewPayload(
  measurementId: string,
  pathname: string | null | undefined,
  origin?: string | null
): GaPageViewPayload | null {
  const validId = parseGaMeasurementId(measurementId)
  if (!validId || isGaSuppressedPathname(pathname)) return null
  const cleanPath = normalizeGaPathname(pathname)
  if (!cleanPath) return null
  const cleanOrigin =
    typeof origin === "string" && origin.trim().length > 0
      ? (origin.trim().split(/[?#]/, 1)[0]?.replace(/\/+$/, "") ?? "")
      : ""
  return {
    page_path: cleanPath,
    page_location: cleanOrigin ? `${cleanOrigin}${cleanPath}` : cleanPath,
    send_to: validId,
  }
}

/**
 * Records a privacy-hardened GA4 `page_view` event in the browser when allowed.
 * Never fires on suppressed routes and never sends `window.location.search` or `hash`.
 */
export function recordGaPageView(
  measurementId: string,
  pathname: string | null | undefined,
  origin?: string | null
): boolean {
  const payload = buildGaPageViewPayload(measurementId, pathname, origin)
  if (!payload || typeof window === "undefined") return false
  if (typeof window.gtag === "function") {
    window.gtag("event", "page_view", payload)
    return true
  }
  window.dataLayer = Array.isArray(window.dataLayer) ? window.dataLayer : []
  window.dataLayer.push(["event", "page_view", payload])
  return true
}
