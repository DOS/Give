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
 *   `maskDecree13Text` (zero PII, zero raw bank accounts).
 * - Plain Vietnamese copy with zero internal vendor/fintech jargon.
 */

import { maskDecree13Text } from "@/components/campaign/PrintVerificationHeader"
import { formatVnd } from "@/lib/format"
import { sanitizeGiveShareOrigin } from "@/lib/give-share-origin"
import { BRACKETED_VN_MOBILE_RE, INVISIBLE_CHARS_RE } from "@/lib/pii-guard"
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

export const GUIDES_RSS_TITLE = "Hướng dẫn thiện nguyện minh bạch · Give.vn"
export const GUIDES_RSS_DESCRIPTION =
  "8 hướng dẫn thực hành từng bước bằng tiếng Việt dễ hiểu: kiểm tra bài kêu gọi từ thiện, ủng hộ an toàn, gây quỹ chuẩn Nghị định 93/2021, lập dự toán, tạo poster VietQR, sao kê công khai và tài trợ đối ứng CSR 1:1."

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

/**
 * Normalizes and Decree-13-masks text for RSS `<title>`, `<description>`, and
 * `<category>` nodes: strips illegal XML 1.0 and invisible/zero-width chars,
 * collapses whitespace, scrubs accidental emails, Vietnamese phones (including
 * bracketed forms), CMND/CCCD, and raw bank accounts, and caps length cleanly.
 */
export function sanitizeRssText(input: string | null | undefined, maxLength = 600): string {
  if (typeof input !== "string") return ""
  const cleaned = stripIllegalXmlChars(input).replace(INVISIBLE_CHARS_RE, "").replace(/\s+/g, " ").trim()
  if (!cleaned) return ""
  const masked = maskDecree13Text(cleaned)
    .replace(BRACKETED_VN_MOBILE_RE, (match) => {
      const digits = match.replace(/\D/g, "")
      return `••••${digits.slice(-3)}`
    })
    .replace(/\s+/g, " ")
    .trim()
  if (!masked) return ""
  return truncateCodePoints(masked, maxLength)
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
    lines.push(`      <description>${escapeXml(itemDescription)}</description>`)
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

  const metaParts: string[] = []
  if (campaign.type === "give") {
    metaParts.push("Từ thiện")
  } else if (campaign.type === "back") {
    metaParts.push("Dự án sáng tạo")
  }
  if (typeof campaign.goalAmount === "number" && Number.isFinite(campaign.goalAmount) && campaign.goalAmount > 0) {
    metaParts.push(`Mục tiêu: ${formatVnd(Math.round(campaign.goalAmount))}`)
  }

  if (metaParts.length > 0) {
    parts.push(metaParts.join(" · "))
  }

  if (parts.length === 0) {
    parts.push("Chiến dịch công khai minh bạch sao kê với 0% phí nền tảng trên Give.vn.")
  }

  return parts.join(" — ")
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

  const resolvedLastBuildDate =
    formatRssDate(lastBuildDate) ?? (latestTimestampMs !== null ? new Date(latestTimestampMs) : null)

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
 * Builds the 100% static `/huong-dan/feed.xml` RSS 2.0 feed covering all 8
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
