export const GA_MEASUREMENT_ID_RE = /^G-[A-Z0-9]{6,20}$/

/**
 * Strict short uppercase/alphanumeric bank code format for sample statement clicks
 * (`"MB"`, `"VCB"`, `"BIDV"`, `"TECHCOMBANK"`, etc.). Combined with `isValidGaPublicBankCode`
 * to require at least one uppercase letter and reject 6+ digit numeric sequences so
 * phone numbers, CCCDs, bank account numbers, and VND amounts can never pass.
 */
export const GA_PUBLIC_BANK_CODE_RE = /^[A-Z0-9_-]{2,20}$/

/**
 * Sensitive, account-scoped, staff, and embeddable routes where third-party
 * analytics scripts and pageview events must never run (Decree 13/2023/NĐ-CP):
 * - `/embed`: third-party iframe widgets (`x-give-embed: 1`, zero cookies/trackers)
 * - `/donations`: guest tracking URLs carrying transfer reference codes
 * - `/invites`: co-organizer invitation URLs carrying single-use secret tokens
 * - `/auth`: DOS.Me OAuth 2.1 PKCE login/callback routes
 * - `/admin`: internal moderation & compliance workbenches
 * - `/quan-ly` & legacy `/me`: authenticated donor & organizer dashboards
 */
export const GA_SUPPRESSED_PATH_PREFIXES = [
  "/embed",
  "/donations",
  "/invites",
  "/auth",
  "/admin",
  "/quan-ly",
  "/me",
] as const

export const GA_SHARE_CHANNELS = ["native", "zalo", "facebook", "telegram", "threads", "linkedin", "copy"] as const
export type GaShareChannel = (typeof GA_SHARE_CHANNELS)[number]

export const GA_SHARE_SURFACES = ["campaign", "organizer_profile", "statement_checker", "report", "other"] as const
export type GaShareSurface = (typeof GA_SHARE_SURFACES)[number]

export const GA_REPORT_PRINT_DOC_TYPES = ["decree93_report", "public_statement"] as const
export type GaReportPrintDocType = (typeof GA_REPORT_PRINT_DOC_TYPES)[number]

export const GA_EXPLORE_CAMPAIGN_TYPES = ["all", "charity", "creative"] as const
export type GaExploreCampaignType = (typeof GA_EXPLORE_CAMPAIGN_TYPES)[number]

export const GA_EXPLORE_STATUSES = ["live", "ended", "all"] as const
export type GaExploreStatus = (typeof GA_EXPLORE_STATUSES)[number]

export const GA_EXPLORE_SORTS = ["featured", "ending_soon", "near_goal", "recent_statement", "newest"] as const
export type GaExploreSort = (typeof GA_EXPLORE_SORTS)[number]

export const GA_STATEMENT_FILE_KINDS = ["pdf", "csv", "tsv", "xlsx", "other"] as const
export type GaStatementFileKind = (typeof GA_STATEMENT_FILE_KINDS)[number]

export const GA_STATEMENT_AI_SUMMARY_SOURCES = ["sample", "local_file"] as const
export type GaStatementAiSummarySource = (typeof GA_STATEMENT_AI_SUMMARY_SOURCES)[number]

export const GA_PUBLIC_EVENT_NAMES = [
  "share_click",
  "report_print_click",
  "explore_filter_apply",
  "statement_checker_sample",
  "statement_checker_file",
  "statement_ai_summary_click",
] as const

export interface GaPublicEventMap {
  share_click: {
    channel: GaShareChannel
    surface?: GaShareSurface
  }
  report_print_click: {
    doc_type: GaReportPrintDocType
  }
  explore_filter_apply: {
    campaign_type?: GaExploreCampaignType
    status?: GaExploreStatus
    sort?: GaExploreSort
    has_search_query?: boolean
    has_category?: boolean
  }
  statement_checker_sample: {
    bank_code: string
  }
  statement_checker_file: {
    file_kind: GaStatementFileKind
  }
  statement_ai_summary_click: {
    source: GaStatementAiSummarySource
  }
}

export type GaPublicEventName = keyof GaPublicEventMap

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

function isAllowlistedEnum<T extends string>(value: unknown, allowed: readonly T[]): value is T {
  return typeof value === "string" && (allowed as readonly string[]).includes(value)
}

/**
 * Validates a short uppercase bank identifier (`^[A-Z0-9_-]{2,20}$` containing at least
 * one uppercase ASCII letter and zero 6+ digit runs) so phone numbers, CCCDs, bank account
 * numbers, filenames, URLs, emails, and VND amounts are strictly rejected.
 */
export function isValidGaPublicBankCode(value: unknown): value is string {
  if (typeof value !== "string") return false
  const trimmed = value.trim()
  return GA_PUBLIC_BANK_CODE_RE.test(trimmed) && /[A-Z]/.test(trimmed) && !/\d{6,}/.test(trimmed)
}

/**
 * Sanitizes and validates a public GA4 interaction event against Give's strict
 * Decree 13/2023/NĐ-CP zero-PII allowlist (DOS/Give#769).
 *
 * - Rejects unknown event names and non-plain-object parameter bags.
 * - Reads only explicitly allowlisted keys per event (stripping any extra keys).
 * - Drops invalid optional fields and returns `null` if any required field is missing/invalid
 *   or if an all-optional event carries zero valid allowlisted fields.
 */
export function sanitizeGaPublicEventPayload<E extends GaPublicEventName>(
  event: E,
  params: GaPublicEventMap[E]
): GaPublicEventMap[E] | null {
  if (!isAllowlistedEnum(event, GA_PUBLIC_EVENT_NAMES)) return null
  if (typeof params !== "object" || params === null || Array.isArray(params)) return null

  const record = params as Record<string, unknown>

  switch (event) {
    case "share_click": {
      const channel = Object.hasOwn(record, "channel") ? record.channel : undefined
      if (!isAllowlistedEnum(channel, GA_SHARE_CHANNELS)) return null
      const surface = Object.hasOwn(record, "surface") ? record.surface : undefined
      const clean: GaPublicEventMap["share_click"] = { channel }
      if (isAllowlistedEnum(surface, GA_SHARE_SURFACES)) {
        clean.surface = surface
      }
      return clean as GaPublicEventMap[E]
    }

    case "report_print_click": {
      const docType = Object.hasOwn(record, "doc_type") ? record.doc_type : undefined
      if (!isAllowlistedEnum(docType, GA_REPORT_PRINT_DOC_TYPES)) return null
      const clean: GaPublicEventMap["report_print_click"] = { doc_type: docType }
      return clean as GaPublicEventMap[E]
    }

    case "explore_filter_apply": {
      const clean: GaPublicEventMap["explore_filter_apply"] = {}
      const campaignType = Object.hasOwn(record, "campaign_type") ? record.campaign_type : undefined
      if (isAllowlistedEnum(campaignType, GA_EXPLORE_CAMPAIGN_TYPES)) {
        clean.campaign_type = campaignType
      }
      const status = Object.hasOwn(record, "status") ? record.status : undefined
      if (isAllowlistedEnum(status, GA_EXPLORE_STATUSES)) {
        clean.status = status
      }
      const sort = Object.hasOwn(record, "sort") ? record.sort : undefined
      if (isAllowlistedEnum(sort, GA_EXPLORE_SORTS)) {
        clean.sort = sort
      }
      const hasSearchQuery = Object.hasOwn(record, "has_search_query") ? record.has_search_query : undefined
      if (typeof hasSearchQuery === "boolean") {
        clean.has_search_query = hasSearchQuery
      }
      const hasCategory = Object.hasOwn(record, "has_category") ? record.has_category : undefined
      if (typeof hasCategory === "boolean") {
        clean.has_category = hasCategory
      }
      if (Object.keys(clean).length === 0) return null
      return clean as GaPublicEventMap[E]
    }

    case "statement_checker_sample": {
      const bankCode = Object.hasOwn(record, "bank_code") ? record.bank_code : undefined
      if (!isValidGaPublicBankCode(bankCode)) return null
      const clean: GaPublicEventMap["statement_checker_sample"] = { bank_code: bankCode.trim() }
      return clean as GaPublicEventMap[E]
    }

    case "statement_checker_file": {
      const fileKind = Object.hasOwn(record, "file_kind") ? record.file_kind : undefined
      if (!isAllowlistedEnum(fileKind, GA_STATEMENT_FILE_KINDS)) return null
      const clean: GaPublicEventMap["statement_checker_file"] = { file_kind: fileKind }
      return clean as GaPublicEventMap[E]
    }

    case "statement_ai_summary_click": {
      const source = Object.hasOwn(record, "source") ? record.source : undefined
      if (!isAllowlistedEnum(source, GA_STATEMENT_AI_SUMMARY_SOURCES)) return null
      const clean: GaPublicEventMap["statement_ai_summary_click"] = { source }
      return clean as GaPublicEventMap[E]
    }

    default:
      return null
  }
}

/**
 * Dispatches a strictly allowlisted, zero-PII public interaction event to GA4 (DOS/Give#769).
 *
 * Fail-closed Decree 13/2023/NĐ-CP runtime guardrails:
 * - No-ops on SSR (`typeof window === "undefined"`).
 * - No-ops when `window.gtag` is not a function (local dev, Vercel Preview / `beta.give.vn`,
 *   or when GA4 scripts are not mounted).
 * - No-ops on all restricted/suppressed routes (`/embed/*`, `/donations/*`, `/invites/*`,
 *   `/auth/*`, `/admin/*`, `/quan-ly/*`, `/me/*`).
 * - Strips unknown keys and rejects non-allowlisted values via `sanitizeGaPublicEventPayload`.
 * - Wraps `window.gtag` in `try/catch` so adblockers or script errors never break client UI.
 */
export function recordGaPublicEvent<E extends GaPublicEventName>(event: E, params: GaPublicEventMap[E]): boolean {
  if (typeof window === "undefined") return false
  if (typeof window.gtag !== "function") return false

  let pathname: string | undefined
  try {
    pathname = window.location?.pathname
  } catch {
    return false
  }
  if (isGaSuppressedPathname(pathname)) return false

  const payload = sanitizeGaPublicEventPayload(event, params)
  if (!payload) return false

  try {
    window.gtag("event", event, payload)
    return true
  } catch {
    return false
  }
}
