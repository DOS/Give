import { EMBED_THEME_LABELS, EMBED_THEMES, escapeHtmlAttr, type EmbedTheme } from "./embed"
import {
  CANONICAL_GIVE_SHARE_ORIGIN,
  containsGvCode,
  GV_DEMO_CODE_RE,
  GV_RECEIPT_CODE_RE,
  sanitizeGiveShareOrigin,
} from "./give-share-origin"
import { detectTextPiiKinds, INVISIBLE_CHARS_RE, replaceBracketedVnMobiles } from "./pii-guard"
import { SLUG_PATTERN } from "./slug"

/**
 * Pure, client-safe helpers for the clickjacking-safe `/embed/danh-muc/[slug]`
 * Live Category Cause Widget and its copy-paste `<iframe>` snippet builder on
 * `/danh-muc/[slug]` (Give v114D, DOS/Give#1538).
 *
 * Security, Decree 13/2023 zero-PII & honesty invariants:
 * - 100% browser-local & SSR-safe: zero `server-only`, Node, Supabase, or AI
 *   SDK imports; zero network calls; zero cookies.
 * - Strictly validates category slugs via `isValidCategorySlug` (canonical
 *   lowercase slug grammar, `<= 60` chars) before building any path or URL.
 * - Strictly allowlists query parameters (`variant=standard|compact`,
 *   `theme=light|dark|auto`).
 * - Normalizes origins via `sanitizeGiveShareOrigin` (canonical
 *   `https://give.vn` or safe `https://<subdomain>.give.vn`).
 * - Escapes every interpolated `<iframe>` HTML attribute via `escapeHtmlAttr`.
 * - Scrubs Decree 13 PII, `GV...` codes, emails, and URLs from rendered
 *   campaign/category titles and fails closed on residual PII.
 * - Caps explained disbursement percentages at `<= 99%` whenever any
 *   unexplained outflow exists, is malformed, or contradicts ledger totals.
 */

export { EMBED_THEME_LABELS, EMBED_THEMES, escapeHtmlAttr, type EmbedTheme }

export const CATEGORY_EMBED_CANONICAL_ORIGIN = CANONICAL_GIVE_SHARE_ORIGIN
export const CATEGORY_EMBED_BASE_PATH = "/embed/danh-muc"
export const CATEGORY_EMBED_CANONICAL_BASE_PATH = "/danh-muc"
export const CATEGORY_EMBED_CHECKER_PATH = "/kiem-tra"
export const CATEGORY_EMBED_SLUG_MAX_LENGTH = 60
export const CATEGORY_EMBED_CAMPAIGN_SLUG_MAX_LENGTH = 80

export const CATEGORY_EMBED_VARIANTS = ["standard", "compact"] as const
export type CategoryEmbedVariant = (typeof CATEGORY_EMBED_VARIANTS)[number]

export const CATEGORY_EMBED_VARIANT_LABELS: Readonly<Record<CategoryEmbedVariant, string>> = {
  standard: "Tiêu chuẩn",
  compact: "Thu gọn",
}

export const CATEGORY_EMBED_HEIGHT_STANDARD = 560
export const CATEGORY_EMBED_HEIGHT_COMPACT = 360

export const CATEGORY_EMBED_MAX_CAMPAIGNS_STANDARD = 3
export const CATEGORY_EMBED_MAX_CAMPAIGNS_COMPACT = 2

export const CATEGORY_EMBED_TITLE_MAX_CHARS = 90
export const CATEGORY_EMBED_DEFAULT_IFRAME_TITLE = "Danh mục gây quỹ minh bạch · Give.vn"
export const CATEGORY_EMBED_FALLBACK_CAMPAIGN_TITLE = "Chiến dịch gây quỹ công khai"

const BIDI_CONTROL_RE = /[\u202a-\u202e\u2066-\u2069]/g
const URL_RE = /https?:\/\/[^\s<>"')\]}]+/gi
const EMAIL_LOCAL_CHAR_RE = /[A-Za-z0-9._%+-]/
const EMAIL_DOMAIN_RE = /^(?:[A-Za-z0-9-]+\.)+[A-Za-z]{2,}/

function redactEmails(text: string, replacement: string): string {
  let at = text.indexOf("@")
  if (at === -1) return text
  const spans: { start: number; end: number }[] = []
  while (at !== -1) {
    let localStart = at
    while (localStart > 0 && EMAIL_LOCAL_CHAR_RE.test(text[localStart - 1])) {
      localStart -= 1
    }
    if (localStart < at) {
      const domainMatch = EMAIL_DOMAIN_RE.exec(text.slice(at + 1))
      if (domainMatch) {
        spans.push({ start: localStart, end: at + 1 + domainMatch[0].length })
        at = text.indexOf("@", at + 1 + domainMatch[0].length)
        continue
      }
    }
    at = text.indexOf("@", at + 1)
  }
  if (spans.length === 0) return text
  let out = ""
  let cursor = 0
  for (const span of spans) {
    out += text.slice(cursor, span.start) + replacement
    cursor = span.end
  }
  return out + text.slice(cursor)
}
const ASCII_DIGIT_RE = /\d/
const UNICODE_ALNUM_RE = /[\p{L}0-9]/u
const MAILTO_EMAIL_RE = /\bmailto:\s*[A-Za-z0-9._%+-]+@(?:[A-Za-z0-9-]+\.)+[A-Za-z]{2,}/gi
const ANGLE_EMAIL_RE = /<\s*[A-Za-z0-9._%+-]+@(?:[A-Za-z0-9-]+\.)+[A-Za-z]{2,}\s*>/gi
const BRACKETED_VN_PHONE_RE = /(?:\(\+?84[\s.-]?0?|\(0)[235789]\d{1,3}\)[\s.-]?\d(?:[\s.-]?\d){5,8}/g
const VN_PHONE_RE = /(?:\+?84[\s.-]?|0)(?:[35789][\s.-]?\d(?:[\s.-]?\d){7}|2\d(?:[\s.-]?\d){8})(?![A-Za-z0-9]|\.\d)/g
const VN_PHONE_BEFORE_BAD_RE = /[A-Za-z0-9*]/
const GROUPED_ANY_DIGITS_RE = /\d+(?:[\s.-]\d+)+/g
const ANY_8_PLUS_DIGITS_RE = /\d{8,}/g

const YEAR_RANGE_RE = /^(?:19|20)\d{2}[\s\u2013-](?:19|20)\d{2}$/
const FORMATTED_DATE_RE = /^(?:\d{1,2}[.-]\d{1,2}[.-](?:19|20)\d{2}|(?:19|20)\d{2}[.-]\d{1,2}[.-]\d{1,2})$/
const FORMATTED_VND_DOTS_RE = /^[1-9]\d{0,2}(?:\.\d{3}){2,}$/

const PII_LABEL_CORE =
  "(?:số\\s+tài\\s+khoản|so\\s+tai\\s+khoan|tài\\s+khoản|tai\\s+khoan|STK|số\\s*TK|so\\s*TK|TK|ACC|CCCD|CMND|SĐT|SDT|ĐTDĐ|DTDD|ĐT|DT|TEL|PHONE|Hotline|Zalo|LH|Liên\\s+hệ|Email|Mail|mailto|VCB|Vietcombank|TCB|Techcombank|BIDV|MB\\s*Bank|ACB|VPBank|TPBank|VietinBank|Agribank|Sacombank)"
const LABELED_DIGITS_RE = new RegExp(
  `${PII_LABEL_CORE}(?:\\s*[:#.\\-=])?\\s*(?:\\+?\\d(?:[\\s.-]?\\d){7,})(?![A-Za-z0-9]|\\.\\d)`,
  "giu"
)
const LABELED_REDACTED_TOKEN_RE = new RegExp(`${PII_LABEL_CORE}(?:\\s*[:#.\\-=])?\\s*\\[đã ẩn\\]`, "giu")

function prevCodePoint(text: string, offset: number): string {
  if (offset <= 0) return ""
  const code = text.charCodeAt(offset - 1)
  if (code >= 0xdc00 && code <= 0xdfff && offset >= 2) {
    const lead = text.charCodeAt(offset - 2)
    if (lead >= 0xd800 && lead <= 0xdbff) {
      return text.slice(offset - 2, offset)
    }
  }
  return text[offset - 1]
}

function replaceWithBeforeGuard(
  text: string,
  regex: RegExp,
  allowBefore: (source: string, offset: number) => boolean,
  replacement: string
): string {
  const re = new RegExp(regex.source, regex.flags)
  let out = ""
  let cursor = 0
  let match: RegExpExecArray | null
  while ((match = re.exec(text)) !== null) {
    const start = match.index
    if (!allowBefore(text, start)) {
      re.lastIndex = start + 1
      continue
    }
    out += text.slice(cursor, start) + replacement
    cursor = start + match[0].length
  }
  return cursor === 0 ? text : out + text.slice(cursor)
}

function allowVnPhoneBefore(text: string, offset: number): boolean {
  if (offset === 0) return true
  const prev = text[offset - 1]
  if (VN_PHONE_BEFORE_BAD_RE.test(prev)) return false
  if (prev === "." && offset >= 2 && ASCII_DIGIT_RE.test(text[offset - 2])) return false
  return true
}

function allowLabeledBefore(text: string, offset: number): boolean {
  return offset === 0 || !UNICODE_ALNUM_RE.test(prevCodePoint(text, offset))
}
const REDACTION_TOKEN_RE = /\[đã ẩn\]/g
const EMPTY_BRACKETS_RE = /\(\s*[:.,\-\u2013·|/]*\s*\)|\[\s*[:.,\-\u2013·|/]*\s*\]/g

export interface CategoryEmbedOptions {
  variant: CategoryEmbedVariant
  theme: EmbedTheme
}

export interface CategoryEmbedExplainedStats {
  readonly disbursementsExplainedPercent: number | null
  readonly totalDisbursedVnd: number
  readonly totalExplainedOutVnd: number
  readonly totalUnexplainedOutCount: number
}

function firstParam(value: string | string[] | undefined): string {
  return (Array.isArray(value) ? value[0] : value) ?? ""
}

function truncateCodePoints(text: string, maxChars: number): string {
  const clean = text.replace(/\s+/g, " ").trim()
  const chars = Array.from(clean)
  if (chars.length <= maxChars) return clean
  return `${chars
    .slice(0, Math.max(1, maxChars - 1))
    .join("")
    .trimEnd()}…`
}

function stripControlChars(raw: string): string {
  let out = ""
  for (let i = 0; i < raw.length; i += 1) {
    const code = raw.charCodeAt(i)
    if (code === 0x09 || code === 0x0a || code === 0x0d) {
      out += " "
      continue
    }
    if (code <= 0x1f || code === 0x7f) continue
    out += raw[i]
  }
  return out.replace(/\s+/g, " ").trim()
}

function cleanDanglingPunctuation(raw: string): string {
  return raw
    .replace(EMPTY_BRACKETS_RE, " ")
    .replace(/\s+([,.;:!?])/g, "$1")
    .replace(/\s{2,}/g, " ")
    .replace(/^[\s\-\u2013·|,:;]+|[\s\-\u2013·|,:;]+$/g, "")
    .trim()
}

function redactGroupedPiiDigits(text: string): string {
  return text.replace(GROUPED_ANY_DIGITS_RE, (match) => {
    if (YEAR_RANGE_RE.test(match) || FORMATTED_DATE_RE.test(match) || FORMATTED_VND_DOTS_RE.test(match)) {
      return match
    }
    const digits = match.replace(/\D/g, "")
    if (digits.length >= 8) {
      return " [đã ẩn] "
    }
    return match
  })
}

/** Validates a category slug against the canonical lowercase slug grammar and length bound. */
export function isValidCategorySlug(slug: unknown): slug is string {
  return (
    typeof slug === "string" &&
    slug.length > 0 &&
    slug.length <= CATEGORY_EMBED_SLUG_MAX_LENGTH &&
    SLUG_PATTERN.test(slug)
  )
}

/** Clamps arbitrary numeric metrics to a safe non-negative integer (`0` for negative/NaN/Infinity). */
export function clampNonNegativeInt(value: number): number {
  return Number.isFinite(value) ? Math.max(0, Math.trunc(value)) : 0
}

/** Returns the recommended `<iframe>` height in pixels for a category embed variant. */
export function categoryEmbedHeight(variant: CategoryEmbedVariant): number {
  return variant === "compact" ? CATEGORY_EMBED_HEIGHT_COMPACT : CATEGORY_EMBED_HEIGHT_STANDARD
}

/**
 * Parses strictly allowlisted `/embed/danh-muc/[slug]` query parameters
 * (`variant=standard|compact`, `theme=light|dark|auto`). Unknown or malformed
 * inputs fall back safely to defaults so untrusted query strings never reach
 * styles, classes, or outbound URLs.
 */
export function parseCategoryEmbedOptions(
  params: Record<string, string | string[] | undefined> = {}
): CategoryEmbedOptions {
  const rawVariant = firstParam(params.variant).trim().toLowerCase()
  const variant: CategoryEmbedVariant = rawVariant === "compact" ? "compact" : "standard"
  const rawTheme = firstParam(params.theme).trim().toLowerCase()
  const theme: EmbedTheme = rawTheme === "dark" || rawTheme === "auto" ? rawTheme : "light"
  return { variant, theme }
}

/**
 * Builds the relative `/embed/danh-muc/[slug]` path with strictly allowlisted
 * query parameters (`variant=compact`, `theme=dark|auto`). Default values
 * (`standard`, `light`) are omitted for clean URLs. Returns `null` if `slug`
 * is invalid.
 */
export function buildCategoryEmbedPath(
  slug: string,
  options: { variant?: CategoryEmbedVariant; theme?: EmbedTheme } = {}
): string | null {
  if (!isValidCategorySlug(slug)) return null
  const params = new URLSearchParams()
  if (options.variant === "compact") {
    params.set("variant", "compact")
  }
  if (options.theme === "dark" || options.theme === "auto") {
    params.set("theme", options.theme)
  }
  const query = params.toString()
  return `${CATEGORY_EMBED_BASE_PATH}/${encodeURIComponent(slug)}${query ? `?${query}` : ""}`
}

/**
 * Builds the canonical absolute embed URL
 * (`https://give.vn/embed/danh-muc/[slug]?...` or a safe
 * `https://<subdomain>.give.vn/embed/danh-muc/[slug]?...`). Returns `null` if
 * `slug` is invalid.
 */
export function buildCategoryEmbedUrl(
  slug: string,
  options: { origin?: string | null; variant?: CategoryEmbedVariant; theme?: EmbedTheme } = {}
): string | null {
  const path = buildCategoryEmbedPath(slug, options)
  if (!path) return null
  const safeOrigin = sanitizeGiveShareOrigin(options.origin)
  return `${safeOrigin}${path}`
}

/**
 * Builds the canonical outbound `/danh-muc/[slug]` hub link for
 * `/embed/danh-muc/[slug]`. Returns `null` if `slug` is invalid.
 */
export function buildCategoryOutboundUrl(slug: string, options: { origin?: string | null } = {}): string | null {
  if (!isValidCategorySlug(slug)) return null
  const safeOrigin = sanitizeGiveShareOrigin(options.origin)
  return `${safeOrigin}${CATEGORY_EMBED_CANONICAL_BASE_PATH}/${encodeURIComponent(slug)}`
}

/**
 * Builds a canonical outbound `/chien-dich/[slug]` campaign link for top live
 * campaign items inside `/embed/danh-muc/[slug]`. Returns `null` on invalid
 * campaign slugs.
 */
export function buildCategoryEmbedCampaignOutboundUrl(
  campaignSlug: string,
  options: { origin?: string | null } = {}
): string | null {
  if (
    typeof campaignSlug !== "string" ||
    campaignSlug.length === 0 ||
    campaignSlug.length > CATEGORY_EMBED_CAMPAIGN_SLUG_MAX_LENGTH ||
    !SLUG_PATTERN.test(campaignSlug)
  ) {
    return null
  }
  const safeOrigin = sanitizeGiveShareOrigin(options.origin)
  return `${safeOrigin}/chien-dich/${encodeURIComponent(campaignSlug)}`
}

/**
 * Scrubs accidental Decree 13 PII (phones, emails, CCCD/CMND, bank accounts),
 * `GV...` codes, raw URLs, and control/bidi characters from a campaign or
 * category title shown in third-party embeds, failing closed to `fallback` if
 * any residual PII remains.
 */
export function sanitizeCategoryEmbedTitle(
  raw: string | null | undefined,
  fallback = CATEGORY_EMBED_FALLBACK_CAMPAIGN_TITLE
): string {
  if (typeof raw !== "string") return fallback
  let cleaned = stripControlChars(
    raw.normalize("NFC").replace(BIDI_CONTROL_RE, "").replace(INVISIBLE_CHARS_RE, "").slice(0, 300)
  )
  if (!cleaned) return fallback

  if (cleaned.includes("://")) {
    cleaned = cleaned.replace(URL_RE, " ")
  }
  if (cleaned.includes("@")) {
    cleaned = cleaned.replace(ANGLE_EMAIL_RE, " [đã ẩn] ").replace(MAILTO_EMAIL_RE, " [đã ẩn] ")
    cleaned = redactEmails(cleaned, " [đã ẩn] ")
  }

  cleaned = cleaned
    .replace(new RegExp(GV_DEMO_CODE_RE.source, GV_DEMO_CODE_RE.flags), " [đã ẩn] ")
    .replace(new RegExp(GV_RECEIPT_CODE_RE.source, GV_RECEIPT_CODE_RE.flags), " [đã ẩn] ")
  cleaned = replaceBracketedVnMobiles(cleaned, " [đã ẩn] ")
  cleaned = cleaned.replace(BRACKETED_VN_PHONE_RE, " [đã ẩn] ")
  cleaned = replaceWithBeforeGuard(cleaned, LABELED_DIGITS_RE, allowLabeledBefore, " [đã ẩn] ")
  cleaned = replaceWithBeforeGuard(cleaned, VN_PHONE_RE, allowVnPhoneBefore, " [đã ẩn] ")
  cleaned = redactGroupedPiiDigits(cleaned).replace(ANY_8_PLUS_DIGITS_RE, " [đã ẩn] ")
  cleaned = replaceWithBeforeGuard(cleaned, LABELED_REDACTED_TOKEN_RE, allowLabeledBefore, " ")
  cleaned = cleaned.replace(REDACTION_TOKEN_RE, " ")

  cleaned = cleanDanglingPunctuation(cleaned)

  if (cleaned && (detectTextPiiKinds(cleaned).length > 0 || containsGvCode(cleaned))) {
    cleaned = cleaned
      .replace(/[^\s@]+@[^\s@]+/g, " [đã ẩn] ")
      .replace(new RegExp(GV_DEMO_CODE_RE.source, GV_DEMO_CODE_RE.flags), " [đã ẩn] ")
      .replace(new RegExp(GV_RECEIPT_CODE_RE.source, GV_RECEIPT_CODE_RE.flags), " [đã ẩn] ")
      .replace(/\d(?:[\s.-]?\d){7,}/g, " [đã ẩn] ")
    cleaned = replaceWithBeforeGuard(cleaned, LABELED_REDACTED_TOKEN_RE, allowLabeledBefore, " ")
    cleaned = cleanDanglingPunctuation(cleaned.replace(REDACTION_TOKEN_RE, " "))
    if (cleaned && (detectTextPiiKinds(cleaned).length > 0 || containsGvCode(cleaned))) {
      return fallback
    }
  }

  cleaned = cleanDanglingPunctuation(truncateCodePoints(cleaned, CATEGORY_EMBED_TITLE_MAX_CHARS))
  if (!cleaned || detectTextPiiKinds(cleaned).length > 0 || containsGvCode(cleaned)) {
    return fallback
  }

  return cleaned
}

/**
 * Builds an HTML-escaped, lazy-loaded `<iframe>` snippet pointing to
 * `/embed/danh-muc/[slug]` with `referrerpolicy="strict-origin-when-cross-origin"`.
 * Returns `null` if `slug` is invalid.
 */
export function buildCategoryEmbedIframeCode(options: {
  slug: string
  categoryName?: string | null
  origin?: string | null
  variant?: CategoryEmbedVariant
  theme?: EmbedTheme
  title?: string | null
}): string | null {
  const variant: CategoryEmbedVariant = options.variant === "compact" ? "compact" : "standard"
  const src = buildCategoryEmbedUrl(options.slug, {
    origin: options.origin,
    variant,
    theme: options.theme,
  })
  if (!src) return null

  const height = categoryEmbedHeight(variant)
  const explicitTitle = options.title ? sanitizeCategoryEmbedTitle(options.title, "") : ""
  const safeCategoryName = options.categoryName ? sanitizeCategoryEmbedTitle(options.categoryName, "") : ""
  const iframeTitle =
    explicitTitle ||
    (safeCategoryName ? `Danh mục ${safeCategoryName} minh bạch · Give.vn` : CATEGORY_EMBED_DEFAULT_IFRAME_TITLE)

  return `<iframe src="${escapeHtmlAttr(src)}" title="${escapeHtmlAttr(iframeTitle)}" width="100%" height="${height}" style="border:0;border-radius:6px;overflow:hidden" loading="lazy" referrerpolicy="strict-origin-when-cross-origin"></iframe>`
}

/**
 * Resolves the honest disbursement-explained percentage (`0..100`, or `null`
 * when no disbursements exist or figures are malformed) for
 * `/embed/danh-muc/[slug]`.
 *
 * Guarantees the percentage is strictly capped at `<= 99` whenever
 * `totalUnexplainedOutCount > 0`, `totalUnexplainedOutCount` is malformed, or
 * `totalExplainedOutVnd < totalDisbursedVnd`.
 */
export function resolveCategoryEmbedExplainedPercent(stats: CategoryEmbedExplainedStats): number | null {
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
