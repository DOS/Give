import { sanitizeAmbassadorRef } from "./ambassadors"

/**
 * Pure helpers for the clickjacking-safe `/embed/[slug]` widget and its
 * copy-paste `<iframe>` snippet builder (DOS/Give#335).
 *
 * Client-safe: never imports server-only modules or Supabase clients.
 */

export const EMBED_HEADER = "x-give-embed"

export const EMBED_THEMES = ["light", "dark", "auto"] as const
export type EmbedTheme = (typeof EMBED_THEMES)[number]

export const EMBED_THEME_LABELS: Record<EmbedTheme, string> = {
  light: "Sáng",
  dark: "Tối",
  auto: "Tự động",
}

export const EMBED_HEIGHT_DEFAULT = 280
export const EMBED_HEIGHT_COMPACT = 180

export const EMBED_BADGE_STYLES = ["flat", "plastic"] as const
export type EmbedBadgeStyle = (typeof EMBED_BADGE_STYLES)[number]

export const EMBED_BADGE_STYLE_LABELS: Record<EmbedBadgeStyle, string> = {
  flat: "Phẳng (flat)",
  plastic: "Nổi (plastic)",
}

export const EMBED_BADGE_LANGS = ["vi"] as const
export type EmbedBadgeLang = (typeof EMBED_BADGE_LANGS)[number]

export const EMBED_BADGE_HEIGHT = 20
export const EMBED_BADGE_CACHE_CONTROL = "public, s-maxage=60, stale-while-revalidate=300"
export const EMBED_BADGE_CSP = "default-src 'none'; style-src 'unsafe-inline'"

export interface EmbedBadgeOptions {
  style: EmbedBadgeStyle
  lang: EmbedBadgeLang
}

export interface TransparencyBadgeSvgInput {
  title: string
  progressPercent: number
  showProgressBar: boolean
  style?: EmbedBadgeStyle
  lang?: EmbedBadgeLang
}

const XML_ILLEGAL_CONTROL_RE = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f\ufffe\uffff]+/g
const NARROW_GLYPH_RE = /[ilI1.,:;!| '\u00ec\u00ed\u1ec9\u0129\u1ecb]/
const WIDE_GLYPH_RE = /[mwMW@%\u0110]/
const UPPER_GLYPH_RE = /[A-Z\u00C0-\u00DE\u0102\u0110\u0128\u0168\u01A0\u01AF\u1EA0-\u1EFE]/
const DIGIT_RE = /[0-9]/

export interface EmbedOptions {
  theme: EmbedTheme
  compact: boolean
  ref: string | null
}

function firstParam(value: string | string[] | undefined): string {
  return (Array.isArray(value) ? value[0] : value) ?? ""
}

/**
 * Parses allowlisted `/embed/[slug]` query parameters (`theme`, `compact`, `ref`).
 * Unknown or malformed inputs safely fall back to defaults so untrusted query
 * strings can never reach styles, classes, or outbound URLs.
 */
export function parseEmbedOptions(params: Record<string, string | string[] | undefined> = {}): EmbedOptions {
  const rawTheme = firstParam(params.theme)
  const theme: EmbedTheme = rawTheme === "dark" || rawTheme === "auto" ? rawTheme : "light"
  const compact = firstParam(params.compact) === "1"
  const ref = sanitizeAmbassadorRef(params.ref)
  return { theme, compact, ref }
}

/** Escapes special HTML characters for safe interpolation inside HTML attributes. */
export function escapeHtmlAttr(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
}

function safeHttpOrigin(origin: string | undefined): string {
  if (!origin) return ""
  try {
    const parsed = new URL(origin)
    return parsed.protocol === "https:" || parsed.protocol === "http:" ? parsed.origin : ""
  } catch {
    return ""
  }
}

export function buildEmbedPath(
  slug: string,
  options: { theme?: EmbedTheme; compact?: boolean; ref?: string | null } = {}
): string {
  const params = new URLSearchParams()
  if (options.theme && options.theme !== "light") params.set("theme", options.theme)
  if (options.compact) params.set("compact", "1")
  const cleanRef = sanitizeAmbassadorRef(options.ref)
  if (cleanRef) params.set("ref", cleanRef)
  const query = params.toString()
  return `/embed/${encodeURIComponent(slug)}${query ? `?${query}` : ""}`
}

export function buildEmbedUrl(
  slug: string,
  options: { origin?: string; theme?: EmbedTheme; compact?: boolean; ref?: string | null } = {}
): string {
  return `${safeHttpOrigin(options.origin)}${buildEmbedPath(slug, options)}`
}

export function buildCampaignOutboundUrl(slug: string, options: { origin?: string; ref?: string | null } = {}): string {
  const cleanRef = sanitizeAmbassadorRef(options.ref)
  const path = cleanRef
    ? `/chien-dich/${encodeURIComponent(slug)}?ref=${encodeURIComponent(cleanRef)}`
    : `/chien-dich/${encodeURIComponent(slug)}`
  return `${safeHttpOrigin(options.origin)}${path}`
}

export function buildEmbedIframeCode({
  slug,
  title,
  origin,
  theme = "light",
  compact = false,
  ref,
}: {
  slug: string
  title: string
  origin?: string
  theme?: EmbedTheme
  compact?: boolean
  ref?: string | null
}): string {
  const src = buildEmbedUrl(slug, { origin, theme, compact, ref })
  const height = compact ? EMBED_HEIGHT_COMPACT : EMBED_HEIGHT_DEFAULT
  const cleanTitle = title.replace(/\s+/g, " ").trim()
  const iframeTitle = cleanTitle ? `${cleanTitle} · Give` : "Chiến dịch Give"

  return `<iframe src="${escapeHtmlAttr(src)}" title="${escapeHtmlAttr(iframeTitle)}" width="100%" height="${height}" style="border:0;border-radius:6px;overflow:hidden" loading="lazy" referrerpolicy="strict-origin-when-cross-origin"></iframe>`
}

/** Strips illegal XML 1.0 control chars, noncharacters (U+FFFE/U+FFFF), and lone surrogates (lookbehind-free). */
function stripIllegalXmlChars(value: string): string {
  let out = ""
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i)
    if (code >= 0xd800 && code <= 0xdbff) {
      const next = i + 1 < value.length ? value.charCodeAt(i + 1) : 0
      if (next >= 0xdc00 && next <= 0xdfff) {
        out += value[i] + value[i + 1]
        i += 1
      }
      continue
    }
    if (code >= 0xdc00 && code <= 0xdfff) continue
    out += value[i]
  }
  return out.replace(XML_ILLEGAL_CONTROL_RE, "")
}

/** Escapes special XML characters and strips illegal XML 1.0 characters. */
export function escapeXml(value: string): string {
  return stripIllegalXmlChars(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;")
}

/**
 * Parses strictly allowlisted `/embed/[slug]/badge.svg` query parameters
 * (`style=flat|plastic`, `lang=vi`). Unknown inputs safely fall back to defaults.
 */
export function parseEmbedBadgeOptions(params: Record<string, string | string[] | undefined> = {}): EmbedBadgeOptions {
  const rawStyle = firstParam(params.style)
  const style: EmbedBadgeStyle = rawStyle === "plastic" ? "plastic" : "flat"
  const rawLang = firstParam(params.lang)
  const lang: EmbedBadgeLang = rawLang === "vi" ? "vi" : "vi"
  return { style, lang }
}

/** Builds the relative `/embed/[slug]/badge.svg` path with only non-default allowlisted params. */
export function buildEmbedBadgePath(
  slug: string,
  options: { style?: EmbedBadgeStyle; lang?: EmbedBadgeLang } = {}
): string {
  const params = new URLSearchParams()
  if (options.style === "plastic") params.set("style", "plastic")
  if (options.lang && options.lang !== "vi") params.set("lang", options.lang)
  const query = params.toString()
  return `/embed/${encodeURIComponent(slug)}/badge.svg${query ? `?${query}` : ""}`
}

/** Builds the canonical absolute URL for `/embed/[slug]/badge.svg`. */
export function buildEmbedBadgeUrl(
  slug: string,
  options: { origin?: string; style?: EmbedBadgeStyle; lang?: EmbedBadgeLang } = {}
): string {
  return `${safeHttpOrigin(options.origin)}${buildEmbedBadgePath(slug, options)}`
}

function cleanBadgeTitle(title: string): string {
  return title.replace(XML_ILLEGAL_CONTROL_RE, " ").replace(/\s+/g, " ").trim()
}

function escapeMarkdownAlt(value: string): string {
  return cleanBadgeTitle(value)
    .replace(/[<>]/g, "")
    .replace(/\s+/g, " ")
    .replace(/([\\[\]])/g, "\\$1")
    .trim()
}

function safeMarkdownUrl(url: string): string {
  return url.replace(/\(/g, "%28").replace(/\)/g, "%29")
}

/** Builds the accessible alt text for campaign transparency badge snippets. */
export function buildEmbedBadgeAltText(title: string): string {
  const cleanTitle = cleanBadgeTitle(title)
  return cleanTitle ? `${cleanTitle} - Sao kê minh bạch | Give` : "Sao kê minh bạch | Give"
}

/**
 * Builds a copy-paste Markdown badge snippet linking back to the canonical
 * campaign page (`[![...](.../badge.svg)](.../chien-dich/...)`).
 */
export function buildEmbedBadgeMarkdown({
  slug,
  title,
  origin,
  style = "flat",
  lang = "vi",
  ref,
}: {
  slug: string
  title: string
  origin?: string
  style?: EmbedBadgeStyle
  lang?: EmbedBadgeLang
  ref?: string | null
}): string {
  const badgeUrl = safeMarkdownUrl(buildEmbedBadgeUrl(slug, { origin, style, lang }))
  const campaignUrl = safeMarkdownUrl(buildCampaignOutboundUrl(slug, { origin, ref }))
  const alt = escapeMarkdownAlt(buildEmbedBadgeAltText(title))
  return `[![${alt}](${badgeUrl})](${campaignUrl})`
}

/**
 * Builds a copy-paste HTML badge snippet with strict attribute escaping,
 * `loading="lazy"`, explicit height (zero CLS), and `noopener noreferrer`.
 */
export function buildEmbedBadgeHtml({
  slug,
  title,
  origin,
  style = "flat",
  lang = "vi",
  ref,
}: {
  slug: string
  title: string
  origin?: string
  style?: EmbedBadgeStyle
  lang?: EmbedBadgeLang
  ref?: string | null
}): string {
  const badgeUrl = buildEmbedBadgeUrl(slug, { origin, style, lang })
  const campaignUrl = buildCampaignOutboundUrl(slug, { origin, ref })
  const alt = buildEmbedBadgeAltText(title)
  return `<a href="${escapeHtmlAttr(campaignUrl)}" target="_blank" rel="noopener noreferrer"><img src="${escapeHtmlAttr(badgeUrl)}" alt="${escapeHtmlAttr(alt)}" height="${EMBED_BADGE_HEIGHT}" loading="lazy" /></a>`
}

function estimateSvgTextWidth(text: string): number {
  let width = 0
  for (const ch of text) {
    if (WIDE_GLYPH_RE.test(ch)) {
      width += 9.5
    } else if (NARROW_GLYPH_RE.test(ch)) {
      width += 4.3
    } else if (UPPER_GLYPH_RE.test(ch)) {
      width += 7.8
    } else if (DIGIT_RE.test(ch)) {
      width += 7
    } else {
      width += 6.7
    }
  }
  return Math.ceil(width)
}

function clampPercent(value: number): number {
  if (!Number.isFinite(value) || value <= 0) return 0
  return Math.min(100, Math.floor(value))
}

/**
 * Renders a crisp, CSP-safe, strictly XML-escaped dynamic SVG transparency
 * shield (`style=flat|plastic`, `lang=vi`).
 *
 * When `showProgressBar` is `false`, omits all percentage figures and renders
 * `"Give.vn"` / `"Sao kê minh bạch"` with zero `%` characters anywhere in the
 * SVG markup.
 */
export function renderTransparencyBadgeSvg(input: TransparencyBadgeSvgInput): string {
  const style: EmbedBadgeStyle = input.style === "plastic" ? "plastic" : "flat"
  const showProgressBar = input.showProgressBar === true
  const percent = showProgressBar ? clampPercent(input.progressPercent) : null
  const cleanTitle = cleanBadgeTitle(input.title) || "Chiến dịch Give"

  const leftText = showProgressBar ? "Sao kê minh bạch" : "Give.vn"
  const rightText = percent !== null ? `${percent}%` : "Sao kê minh bạch"
  const accessibleTitle =
    percent !== null ? `${cleanTitle}: ${percent}% - Sao kê minh bạch | Give` : `${cleanTitle}: Sao kê minh bạch | Give`

  const iconWidth = 14
  const iconGap = 4
  const leftPadding = 8
  const rightSegmentPadding = 12

  const leftTextWidth = estimateSvgTextWidth(leftText)
  const rightTextWidth = estimateSvgTextWidth(rightText)
  const leftWidth = leftPadding + iconWidth + iconGap + leftTextWidth + leftPadding
  const rightWidth = rightSegmentPadding + rightTextWidth + rightSegmentPadding
  const totalWidth = leftWidth + rightWidth
  const height = EMBED_BADGE_HEIGHT
  const radius = style === "plastic" ? 4 : 3

  const leftColor = "#111318"
  const rightColor = percent !== null && percent >= 100 ? "#065f46" : "#047857"

  const leftTextX = leftPadding + iconWidth + iconGap + leftTextWidth / 2
  const rightTextX = leftWidth + rightWidth / 2
  const escapedTitle = escapeXml(accessibleTitle)
  const escapedLeft = escapeXml(leftText)
  const escapedRight = escapeXml(rightText)

  const gradientStops =
    style === "plastic"
      ? `<stop offset="0" stop-color="#fff" stop-opacity="0.7"/><stop offset="0.1" stop-color="#aaa" stop-opacity="0.1"/><stop offset="0.9" stop-color="#000" stop-opacity="0.3"/><stop offset="1" stop-color="#000" stop-opacity="0.5"/>`
      : `<stop offset="0" stop-color="#bbb" stop-opacity="0.1"/><stop offset="1" stop-opacity="0.1"/>`

  // Crisp inline shield-check vector icon (12x12 centered vertically in left segment).
  const iconSvg =
    `<g transform="translate(${leftPadding}, 4)" fill="none" stroke="#34d399" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">` +
    `<path d="M6 1L10.5 2.7V6c0 2.6-1.9 4.5-4.5 5.2C3.4 10.5 1.5 8.6 1.5 6V2.7L6 1z"/>` +
    `<path d="M4.1 6l1.3 1.3L8 4.7"/>` +
    `</g>`

  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${totalWidth}" height="${height}" viewBox="0 0 ${totalWidth} ${height}" role="img" aria-label="${escapedTitle}">` +
    `<title>${escapedTitle}</title>` +
    `<linearGradient id="give-badge-s" x2="0" y2="1">${gradientStops}</linearGradient>` +
    `<clipPath id="give-badge-r"><rect width="${totalWidth}" height="${height}" rx="${radius}" fill="#fff"/></clipPath>` +
    `<g clip-path="url(#give-badge-r)">` +
    `<rect width="${leftWidth}" height="${height}" fill="${leftColor}"/>` +
    `<rect x="${leftWidth}" width="${rightWidth}" height="${height}" fill="${rightColor}"/>` +
    `<rect width="${totalWidth}" height="${height}" fill="url(#give-badge-s)"/>` +
    `</g>` +
    iconSvg +
    `<g fill="#fff" text-anchor="middle" font-family="Verdana,Geneva,DejaVu Sans,sans-serif" text-rendering="geometricPrecision" font-size="11">` +
    `<text aria-hidden="true" x="${leftTextX}" y="14.5" fill="#010101" fill-opacity="0.3">${escapedLeft}</text>` +
    `<text x="${leftTextX}" y="13.5">${escapedLeft}</text>` +
    `<text aria-hidden="true" x="${rightTextX}" y="14.5" fill="#010101" fill-opacity="0.3">${escapedRight}</text>` +
    `<text x="${rightTextX}" y="13.5" font-weight="600">${escapedRight}</text>` +
    `</g>` +
    `</svg>`
  )
}
