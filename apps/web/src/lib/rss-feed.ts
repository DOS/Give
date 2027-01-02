/**
 * Pure client-safe RSS 2.0 XML syndication builders for Give.vn
 * (`/chien-dich/feed.xml` & `/huong-dan/feed.xml`, Give v112E, DOS/Give#1517).
 *
 * STRICT INVARIANTS:
 * - Zero database queries, zero network requests, `$0` AI Gateway usage.
 * - Zero imports from `server-only`, `@/server/*`, `node:*`, `@/lib/supabase`,
 *   `ai`, or `@ai-sdk/*`.
 * - Canonical origin sanitized strictly via `sanitizeGiveShareOrigin`.
 * - Strict XML 1.0 character stripping + entity escaping (`& < > " '`).
 * - Every `<title>`, `<description>`, and `<category>` passes through Decree 13
 *   `maskDecree13Text` plus `GV` receipt-code & adversarial PII scrubbing
 *   (zero PII, zero raw bank accounts).
 * - Plain Vietnamese copy with zero internal vendor/fintech jargon.
 */

import { maskDecree13Text } from "@/components/campaign/PrintVerificationHeader"
import { formatVnd } from "@/lib/format"
import { replaceGvCodes, sanitizeGiveShareOrigin } from "@/lib/give-share-origin"
import { detectTextPiiKinds, INVISIBLE_CHARS_RE, replaceBracketedVnMobiles } from "@/lib/pii-guard"
import { PUBLIC_GUIDES, publicGuideHref } from "@/lib/public-guides"
import { SLUG_PATTERN } from "@/lib/slug"

export const RSS_FEED_CONTENT_TYPE = "application/rss+xml; charset=utf-8"
export const RSS_ROBOTS_TAG = "noindex, follow"

export const CAMPAIGNS_RSS_PATH = "/chien-dich/feed.xml"
export const GUIDES_RSS_PATH = "/huong-dan/feed.xml"

export const CAMPAIGNS_RSS_LIMIT = 30

export const CAMPAIGNS_RSS_CACHE_CONTROL = "public, max-age=300, s-maxage=300, stale-while-revalidate=600"
export const GUIDES_RSS_CACHE_CONTROL = "public, max-age=3600, s-maxage=3600, stale-while-revalidate=86400"

export const CAMPAIGNS_RSS_HEADERS = {
  "Content-Type": RSS_FEED_CONTENT_TYPE,
  "Cache-Control": CAMPAIGNS_RSS_CACHE_CONTROL,
  "X-Content-Type-Options": "nosniff",
  "X-Robots-Tag": RSS_ROBOTS_TAG,
} as const

export const GUIDES_RSS_HEADERS = {
  "Content-Type": RSS_FEED_CONTENT_TYPE,
  "Cache-Control": GUIDES_RSS_CACHE_CONTROL,
  "X-Content-Type-Options": "nosniff",
  "X-Robots-Tag": RSS_ROBOTS_TAG,
} as const

export const RSS_ERROR_HEADERS = {
  "Content-Type": "text/plain; charset=utf-8",
  "Cache-Control": "no-store",
  "X-Content-Type-Options": "nosniff",
  "X-Robots-Tag": RSS_ROBOTS_TAG,
} as const

export const CAMPAIGNS_RSS_TITLE = "Chiến dịch thiện nguyện & gây quỹ minh bạch · Give.vn"
export const CAMPAIGNS_RSS_DESCRIPTION =
  "Cập nhật các chiến dịch thiện nguyện và dự án sáng tạo đang gây quỹ trên Give.vn: 0% phí nền tảng, tiền ủng hộ chuyển thẳng vào tài khoản riêng và sao kê công khai."

export const GUIDES_RSS_TITLE = "Hướng dẫn gọi vốn cộng đồng & từ thiện minh bạch · Give.vn"
export const GUIDES_RSS_DESCRIPTION = `${PUBLIC_GUIDES.length} hướng dẫn thực hành từng bước bằng tiếng Việt dễ hiểu: cẩm nang gọi vốn cộng đồng 30 ngày cho nhà sáng tạo, hướng dẫn ủng hộ gọi vốn an toàn, kiểm tra bài kêu gọi từ thiện, ủng hộ an toàn, gây quỹ chuẩn Nghị định 93/2021, lập dự toán, tạo poster VietQR, sao kê công khai và tài trợ đối ứng CSR 1:1.`

/** Deterministic publication timestamp for the static `/huong-dan/feed.xml` bundle. */
export const GUIDES_FEED_PUBLISHED_AT = "2026-12-30T00:00:00.000Z"

/**
 * XML 1.0 illegal control characters (`#x0-#x8`, `#xB`, `#xC`, `#xE-#x1F`, `#x7F`),
 * Unicode noncharacters `#xFFFE`/`#xFFFF`, and unpaired UTF-16 surrogates.
 */
const ILLEGAL_XML_CHARS_RE =
  /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\ufffe\uffff]|[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/g

const XML_ENTITY_MAP: Readonly<Record<string, string>> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&apos;",
}

const XML_ESCAPE_RE = /[&<>"']/g

const BRACKETED_VN_LANDLINE_RE = /\((?:\+?84[\s.-]?)?0?2\d{1,2}\)[\s.-]*\d(?:[\s.-]?\d){6,7}(?![A-Za-z0-9]|[\s.-]\d)/g
const GROUPED_CCCD_12_RE = /(?<![A-Za-z0-9.,/])(?<![A-Za-z0-9]-)0(?:[\s.-]?\d){11}(?![A-Za-z0-9]|[.,/-]\d)/g
const LABELED_CCCD_CMND_RE =
  /((?:số\s+)?(?:CCCD|CMND)(?:\s+số)?(?:\s*[:#.-])?\s*)(\d(?:[\s.-]?\d){8,11})(?![A-Za-z0-9]|[.,/-]\d)/giu
const LABELED_ACCOUNT_RE =
  /((?:số\s+tài\s+khoản|tài\s+khoản|STK|số\s*TK|so\s*TK|(?<!\p{L})(?:TK|ACC))(?:\s*[:#.-])?\s*)(\d(?:[\s.-]?\d){5,19})(?![A-Za-z0-9]|[.,/-]\d)/giu
const KEYCAP_COMBINING_RE = /(?<=\d)[\ufe00-\ufe0f]*\u20e3/g
const DIGIT_DASH_RUN_RE = /(?<!\d)\d+(?:[\s.\-\u2010-\u2015\u2212]+\d+)+/g
const DASH_NEEDS_NORMALIZE_RE = /[\u2010-\u2015\u2212]|\d[ \t]+-[ \t]*\d|\d[ \t]*-[ \t]+\d/
const ANY_DASH_WITH_SPACES_RE = /[ \t]*[-\u2010-\u2015\u2212][ \t]*/g
const YEAR_RANGE_OR_TYPO_DASH_RE =
  /(?<![\d/.\-\u2010-\u2015\u2212])(?:19|20)\d{2}\s*[\u2010-\u2015\u2212]\s*(?:19|20)\d{2}(?![\d/.\-\u2010-\u2015\u2212])|[\u2010-\u2015\u2212]/g
const PROTECTED_DATE_OR_RANGE_RE =
  /(?<![\d/.-])(?:\d{1,2}[/.-]\d{1,2}(?:[/.-]\d{4})?\s*[-\u2010-\u2015\u2212]\s*\d{1,2}[/.-]\d{1,2}[/.-]\d{4}|\d{4}[/.-]\d{1,2}[/.-]\d{1,2}\s*[-\u2010-\u2015\u2212]\s*\d{4}[/.-]\d{1,2}[/.-]\d{1,2}|\d{1,2}[/.-]\d{1,2}[/.-]\d{4}|\d{4}[/.-]\d{1,2}[/.-]\d{1,2})(?![\d/.-])/g
const VND_GROUPED_FRAGMENT_RE = /^[1-9]\d{0,2}(?:\.\d{3})+$/
const YEAR_RANGE_FRAGMENT_RE = /^(?:19|20)\d{2}\s*[-\u2010-\u2015\u2212]\s*(?:19|20)\d{2}$/
const DIGIT_BRIDGED_EMOJI_RE =
  /(?<=\d)[ \t.\-\u2010-\u2015\u2212]*[\p{Extended_Pictographic}\p{Emoji_Modifier}\ufe0f\u200d][\p{Extended_Pictographic}\p{Emoji_Modifier}\ufe0f\u200d \t.\-\u2010-\u2015\u2212]*(?=\d)/gu

export interface RssFeedItemInput {
  readonly title: string
  /** Root-relative canonical path (e.g. `/chien-dich/slug` or `/huong-dan/slug`). */
  readonly linkPath: string
  readonly description: string
  readonly pubDate?: Date | string | number | null
  readonly categories?: readonly string[]
}

export interface RssFeedChannelInput {
  readonly title: string
  /** Root-relative canonical HTML page path (e.g. `/chien-dich`). */
  readonly linkPath: string
  /** Root-relative canonical RSS self path (e.g. `/chien-dich/feed.xml`). */
  readonly selfPath: string
  readonly description: string
  readonly language?: string
  readonly ttlMinutes?: number
  readonly lastBuildDate?: Date | string | number | null
  readonly items: readonly RssFeedItemInput[]
}

export interface CampaignRssInput {
  readonly slug: string
  readonly title: string
  readonly summary?: string | null
  readonly type?: "give" | "back" | null
  readonly goalAmount?: number | null
  readonly publishedAt?: Date | string | number | null
}

/** Strips characters forbidden in XML 1.0 documents (control chars, noncharacters, lone surrogates). */
export function stripIllegalXmlChars(input: string): string {
  if (typeof input !== "string" || input.length === 0) return ""
  return input.replace(ILLEGAL_XML_CHARS_RE, "")
}

/** Escapes `& < > " '` and strips illegal XML 1.0 characters for safe element text and attribute values. */
export function escapeXml(input: string): string {
  return stripIllegalXmlChars(input).replace(XML_ESCAPE_RE, (ch) => XML_ENTITY_MAP[ch] ?? ch)
}

function truncateCodePoints(text: string, maxLength: number): string {
  if (maxLength <= 0) return ""
  const chars = Array.from(text)
  if (chars.length <= maxLength) return text
  if (maxLength === 1) return "…"
  return `${chars
    .slice(0, maxLength - 1)
    .join("")
    .trimEnd()}…`
}

function isValidDayMonth(day: number, month: number): boolean {
  return day >= 1 && day <= 31 && month >= 1 && month <= 12
}

function isValidYear(year: number): boolean {
  return year >= 1900 && year <= 2999
}

function isValidSingleDate(part: string): boolean {
  const dmy = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(part)
  if (dmy) return isValidDayMonth(Number(dmy[1]), Number(dmy[2])) && isValidYear(Number(dmy[3]))
  const ymd = /^(\d{4})[/.-](\d{1,2})[/.-](\d{1,2})$/.exec(part)
  if (ymd) return isValidYear(Number(ymd[1])) && isValidDayMonth(Number(ymd[3]), Number(ymd[2]))
  return false
}

function isValidDateOrRangeToken(token: string): boolean {
  const trimmed = token.trim()
  if (isValidSingleDate(trimmed)) return true
  const range =
    /^(\d{1,2})[/.-](\d{1,2})(?:[/.-](\d{4}))?\s*[-\u2010-\u2015\u2212]\s*(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(
      trimmed
    )
  if (range) {
    const startYearOk = range[3] === undefined || isValidYear(Number(range[3]))
    return (
      isValidDayMonth(Number(range[1]), Number(range[2])) &&
      startYearOk &&
      isValidDayMonth(Number(range[4]), Number(range[5])) &&
      isValidYear(Number(range[6]))
    )
  }
  const isoRange =
    /^(\d{4})[/.-](\d{1,2})[/.-](\d{1,2})\s*[-\u2010-\u2015\u2212]\s*(\d{4})[/.-](\d{1,2})[/.-](\d{1,2})$/.exec(trimmed)
  if (isoRange) {
    return (
      isValidYear(Number(isoRange[1])) &&
      isValidDayMonth(Number(isoRange[3]), Number(isoRange[2])) &&
      isValidYear(Number(isoRange[4])) &&
      isValidDayMonth(Number(isoRange[6]), Number(isoRange[5]))
    )
  }
  return false
}

function encodeAlphaIndex(index: number): string {
  let n = index
  let out = ""
  do {
    out = String.fromCharCode(65 + (n % 26)) + out
    n = Math.floor(n / 26) - 1
  } while (n >= 0)
  return out
}

function stashProtectedDates(text: string): { text: string; tokens: readonly [string, string][] } {
  let sentinel = "GIVEDATETOK"
  while (text.includes(sentinel)) sentinel += "X"
  const tokens: [string, string][] = []
  const replaced = text.replace(PROTECTED_DATE_OR_RANGE_RE, (match) => {
    if (!isValidDateOrRangeToken(match)) return match
    const placeholder = `${sentinel}_${encodeAlphaIndex(tokens.length)}_END`
    tokens.push([placeholder, match])
    return placeholder
  })
  return { text: replaced, tokens }
}

function restoreProtectedDates(text: string, tokens: readonly [string, string][]): string {
  let out = text
  for (const [placeholder, original] of tokens) {
    out = out.replace(placeholder, original)
  }
  return out
}

function isProtectedNonPiiNumber(fragment: string): boolean {
  const trimmed = fragment.trim()
  return YEAR_RANGE_FRAGMENT_RE.test(trimmed) || VND_GROUPED_FRAGMENT_RE.test(trimmed)
}

function normalizePiiDashes(text: string): string {
  return text.replace(DIGIT_DASH_RUN_RE, (run) => {
    if (!DASH_NEEDS_NORMALIZE_RE.test(run)) return run
    if (YEAR_RANGE_FRAGMENT_RE.test(run.trim())) return run
    if (run.replace(/\D/g, "").length < 9) return run
    return run.replace(ANY_DASH_WITH_SPACES_RE, "-")
  })
}

function normalizePass2Dashes(text: string): string {
  const normalizedTypo = text.replace(YEAR_RANGE_OR_TYPO_DASH_RE, (match) =>
    YEAR_RANGE_FRAGMENT_RE.test(match.trim()) ? match : "-"
  )
  return normalizedTypo.replace(DIGIT_DASH_RUN_RE, (run) =>
    YEAR_RANGE_FRAGMENT_RE.test(run.trim()) ? run : run.replace(ANY_DASH_WITH_SPACES_RE, "-")
  )
}

function applyDecree13Masks(text: string): string {
  const normalized = normalizePiiDashes(text)
  return replaceBracketedVnMobiles(replaceGvCodes(maskDecree13Text(normalized), "[đã ẩn mã]"), (match) => {
    const digits = match.replace(/\D/g, "")
    return `••••${digits.slice(-3)}`
  })
    .replace(BRACKETED_VN_LANDLINE_RE, (match) => {
      const digits = match.replace(/\D/g, "")
      return `••••${digits.slice(-3)}`
    })
    .replace(GROUPED_CCCD_12_RE, (match) => {
      const digits = match.replace(/\D/g, "")
      return `••••${digits.slice(-4)}`
    })
    .replace(LABELED_CCCD_CMND_RE, (_full, prefix: string, num: string) => {
      const digits = num.replace(/\D/g, "")
      return `${prefix}••••${digits.slice(-4)}`
    })
    .replace(LABELED_ACCOUNT_RE, (full, prefix: string, num: string) => {
      if (VND_GROUPED_FRAGMENT_RE.test(num)) return full
      const digits = num.replace(/\D/g, "")
      if (digits.length < 8 && !/^\d{6,7}$/.test(num)) return full
      return `${prefix}••••${digits.slice(-4)}`
    })
}

/**
 * Normalizes and Decree-13-masks text for RSS `<title>`, `<description>`, and
 * `<category>` nodes: strips illegal XML 1.0 and invisible/zero-width chars,
 * applies NFKC (normalizing fullwidth digits), collapses whitespace, stashes
 * valid dates/date ranges behind digit-free placeholders, scrubs accidental
 * emails, Vietnamese mobile/landline phones (including bracketed, spaced-hyphen,
 * typographic-dash, and emoji/keycap-obfuscated forms), CMND/CCCD, raw or
 * dot-grouped bank accounts, and `GV` receipt codes, and restores valid dates
 * while preserving dot-grouped VND amounts (`125.000.000 ₫`) and year ranges.
 */
export function sanitizeRssText(input: string | null | undefined, maxLength = 600): string {
  if (typeof input !== "string") return ""
  const cleaned = stripIllegalXmlChars(input)
    .replace(INVISIBLE_CHARS_RE, "")
    .normalize("NFKC")
    .replace(/\s+/g, " ")
    .trim()
  if (!cleaned) return ""

  const stashed = stashProtectedDates(cleaned)
  let masked = applyDecree13Masks(stashed.text).replace(/\s+/g, " ").trim()

  // Defense-in-depth second pass for adversarial obfuscation (keycap emojis,
  // emoji-bridged digits, or typographic dashes inside bracketed phones /
  // labeled accounts) caught by `detectTextPiiKinds`. Dates are already stashed
  // and `YEAR_RANGE_FRAGMENT_RE` is preserved.
  if (detectTextPiiKinds(masked).length > 0) {
    const deobfuscated = normalizePass2Dashes(
      masked.replace(KEYCAP_COMBINING_RE, "").replace(DIGIT_BRIDGED_EMOJI_RE, " ")
    )
    masked = applyDecree13Masks(deobfuscated).replace(/\s+/g, " ").trim()
  }

  // Final fail-closed guard if any exotic digit pattern still triggers PII detection.
  if (detectTextPiiKinds(masked).length > 0) {
    masked = masked
      .replace(/\d(?:[\s.-]?\d){6,}/g, (match) => (isProtectedNonPiiNumber(match) ? match : "[đã ẩn theo NĐ 13]"))
      .replace(/\s+/g, " ")
      .trim()
  }

  if (detectTextPiiKinds(masked).length > 0) {
    return ""
  }

  const restored = restoreProtectedDates(masked, stashed.tokens).replace(/\s+/g, " ").trim()
  if (!restored) return ""
  return truncateCodePoints(restored, maxLength)
}

/** Formats a valid timestamp into RFC 822 (`Day, DD Mon YYYY HH:MM:SS GMT`) for RSS 2.0 `pubDate`/`lastBuildDate`. */
export function formatRssDate(value: Date | string | number | null | undefined): string | null {
  if (value === null || value === undefined) return null
  if (typeof value === "string" && value.trim().length === 0) return null
  const date = value instanceof Date ? value : new Date(value)
  const ms = date.getTime()
  if (Number.isNaN(ms)) return null
  const year = date.getUTCFullYear()
  if (year < 1970 || year > 9999) return null
  return date.toUTCString()
}

function toCanonicalFeedUrl(baseOrigin: string, rootRelativePath: string): string {
  const cleaned = stripIllegalXmlChars(rootRelativePath).replace(INVISIBLE_CHARS_RE, "").trim()
  const normalized = `/${cleaned.replace(/^\/+/, "")}`
  return `${baseOrigin}${normalized}`
}

/**
 * Renders a standards-compliant RSS 2.0 XML document with `atom:link rel="self"`,
 * strict entity escaping, RFC 822 timestamps, canonical origin sanitization, and
 * Decree 13 text masking on every human-readable field.
 */
export function buildRss20Xml(channel: RssFeedChannelInput, origin?: string | null): string {
  const baseOrigin = sanitizeGiveShareOrigin(origin)
  const channelTitle = sanitizeRssText(channel.title, 200)
  const channelDescription = sanitizeRssText(channel.description, 600)
  const channelLink = toCanonicalFeedUrl(baseOrigin, channel.linkPath)
  const selfLink = toCanonicalFeedUrl(baseOrigin, channel.selfPath)
  const language = sanitizeRssText(channel.language ?? "vi", 16) || "vi"
  const lastBuildDate = formatRssDate(channel.lastBuildDate)
  const ttl =
    typeof channel.ttlMinutes === "number" && Number.isInteger(channel.ttlMinutes) && channel.ttlMinutes > 0
      ? channel.ttlMinutes
      : null

  const lines: string[] = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">',
    "  <channel>",
    `    <title>${escapeXml(channelTitle)}</title>`,
    `    <link>${escapeXml(channelLink)}</link>`,
    `    <description>${escapeXml(channelDescription)}</description>`,
    `    <language>${escapeXml(language)}</language>`,
    `    <atom:link href="${escapeXml(selfLink)}" rel="self" type="application/rss+xml" />`,
  ]

  if (lastBuildDate) {
    lines.push(`    <lastBuildDate>${escapeXml(lastBuildDate)}</lastBuildDate>`)
  }
  if (ttl !== null) {
    lines.push(`    <ttl>${ttl}</ttl>`)
  }

  for (const item of channel.items) {
    const itemTitle = sanitizeRssText(item.title, 240)
    if (!itemTitle) continue
    const itemDescription = sanitizeRssText(item.description, 600)
    const itemLink = toCanonicalFeedUrl(baseOrigin, item.linkPath)
    const itemPubDate = formatRssDate(item.pubDate)

    lines.push("    <item>")
    lines.push(`      <title>${escapeXml(itemTitle)}</title>`)
    lines.push(`      <link>${escapeXml(itemLink)}</link>`)
    lines.push(`      <guid isPermaLink="true">${escapeXml(itemLink)}</guid>`)
    // RSS readers commonly decode `<description>` and render it as HTML;
    // HTML-escaping before XML-escaping neutralizes organizer-typed markup.
    lines.push(`      <description>${escapeXml(escapeXml(itemDescription))}</description>`)
    if (itemPubDate) {
      lines.push(`      <pubDate>${escapeXml(itemPubDate)}</pubDate>`)
    }
    if (item.categories) {
      for (const rawCategory of item.categories) {
        const category = sanitizeRssText(rawCategory, 80)
        if (category) {
          lines.push(`      <category>${escapeXml(category)}</category>`)
        }
      }
    }
    lines.push("    </item>")
  }

  lines.push("  </channel>")
  lines.push("</rss>")
  lines.push("")

  return lines.join("\n")
}

function buildCampaignItemDescription(campaign: CampaignRssInput): string {
  const parts: string[] = []
  const summary = sanitizeRssText(campaign.summary, 420)
  if (summary) {
    parts.push(summary)
  }

  if (campaign.type === "give") {
    parts.push("Từ thiện")
  } else if (campaign.type === "back") {
    parts.push("Dự án sáng tạo")
  }
  if (typeof campaign.goalAmount === "number" && Number.isFinite(campaign.goalAmount) && campaign.goalAmount > 0) {
    parts.push(`Mục tiêu: ${formatVnd(Math.round(campaign.goalAmount))}`)
  }

  if (parts.length === 0) {
    parts.push("Chiến dịch công khai minh bạch sao kê với 0% phí nền tảng trên Give.vn.")
  }

  return parts.join(" · ")
}

/**
 * Builds the `/chien-dich/feed.xml` RSS 2.0 feed for up to 30 latest public
 * live campaigns. Validates slugs, deduplicates entries, masks every title &
 * description via Decree 13 `maskDecree13Text`, and enforces strict XML escaping.
 */
export function buildCampaignsRssXml(
  campaigns: readonly CampaignRssInput[],
  origin?: string | null,
  lastBuildDate?: Date | string | number | null
): string {
  const seenSlugs = new Set<string>()
  const items: RssFeedItemInput[] = []
  let latestTimestampMs: number | null = null

  for (const campaign of campaigns) {
    if (items.length >= CAMPAIGNS_RSS_LIMIT) break
    if (
      typeof campaign.slug !== "string" ||
      campaign.slug.length === 0 ||
      campaign.slug.length > 80 ||
      !SLUG_PATTERN.test(campaign.slug)
    ) {
      continue
    }
    if (seenSlugs.has(campaign.slug)) continue

    const title = sanitizeRssText(campaign.title, 240)
    if (!title) continue

    seenSlugs.add(campaign.slug)

    const pubDate = formatRssDate(campaign.publishedAt)
    if (pubDate) {
      const ms = Date.parse(pubDate)
      if (!Number.isNaN(ms) && (latestTimestampMs === null || ms > latestTimestampMs)) {
        latestTimestampMs = ms
      }
    }

    const categories: string[] = []
    if (campaign.type === "give") categories.push("Từ thiện")
    else if (campaign.type === "back") categories.push("Dự án sáng tạo")

    items.push({
      title,
      linkPath: `/chien-dich/${encodeURIComponent(campaign.slug)}`,
      description: buildCampaignItemDescription(campaign),
      pubDate: campaign.publishedAt ?? null,
      categories,
    })
  }

  let resolvedLastBuildDate: Date | null = null
  if (items.length > 0) {
    const formattedExplicit = formatRssDate(lastBuildDate)
    const explicitMs = formattedExplicit ? Date.parse(formattedExplicit) : Number.NaN
    if (!Number.isNaN(explicitMs) && latestTimestampMs !== null) {
      resolvedLastBuildDate = new Date(Math.max(explicitMs, latestTimestampMs))
    } else if (!Number.isNaN(explicitMs)) {
      resolvedLastBuildDate = new Date(explicitMs)
    } else if (latestTimestampMs !== null) {
      resolvedLastBuildDate = new Date(latestTimestampMs)
    }
  }

  return buildRss20Xml(
    {
      title: CAMPAIGNS_RSS_TITLE,
      linkPath: "/chien-dich",
      selfPath: CAMPAIGNS_RSS_PATH,
      description: CAMPAIGNS_RSS_DESCRIPTION,
      language: "vi",
      ttlMinutes: 5,
      lastBuildDate: resolvedLastBuildDate,
      items,
    },
    origin
  )
}

/**
 * Builds the 100% static `/huong-dan/feed.xml` RSS 2.0 feed covering all 10
 * canonical `PUBLIC_GUIDES` with `/huong-dan/[slug]` links and Decree 13 safety.
 */
export function buildGuidesRssXml(origin?: string | null): string {
  const items: RssFeedItemInput[] = PUBLIC_GUIDES.map((guide) => ({
    title: guide.title,
    linkPath: publicGuideHref(guide.id),
    description: `${guide.summary} (${guide.steps.length} bước · ${guide.estimatedTimeVi})`,
    pubDate: GUIDES_FEED_PUBLISHED_AT,
    categories: [guide.audienceLabel],
  }))

  return buildRss20Xml(
    {
      title: GUIDES_RSS_TITLE,
      linkPath: "/huong-dan",
      selfPath: GUIDES_RSS_PATH,
      description: GUIDES_RSS_DESCRIPTION,
      language: "vi",
      ttlMinutes: 60,
      lastBuildDate: GUIDES_FEED_PUBLISHED_AT,
      items,
    },
    origin
  )
}
