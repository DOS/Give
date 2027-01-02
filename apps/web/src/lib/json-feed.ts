/**
 * Pure client-safe JSON Feed 1.1 syndication builders for Give.vn
 * (`/chien-dich/feed.json` & `/huong-dan/feed.json`, Give v116D, DOS/Give#1558).
 *
 * STRICT INVARIANTS:
 * - Zero database queries, zero network requests, `0 VND` AI Gateway usage.
 * - Zero imports from `server-only`, `@/server/*`, `node:*`, `@/lib/supabase`,
 *   `ai`, or `@ai-sdk/*`.
 * - Reuses read-only sanitizers and shared constants from `@/lib/rss-feed`
 *   without modifying `rss-feed.ts`.
 * - Canonical origin sanitized strictly via `sanitizeGiveShareOrigin`.
 * - Every human-readable field (`title`, `description`, `summary`,
 *   `content_text`, `tags`) passes through `sanitizeRssText` (Decree 13
 *   masking, `GV...` receipt-code scrubbing, adversarial PII guards).
 * - Plain Vietnamese copy with zero internal vendor/fintech jargon and
 *   strict `#1208` neutrality.
 */

import { formatVnd } from "@/lib/format"
import { sanitizeGiveShareOrigin } from "@/lib/give-share-origin"
import { INVISIBLE_CHARS_RE } from "@/lib/pii-guard"
import { PUBLIC_GUIDES, publicGuideHref } from "@/lib/public-guides"
import {
  CAMPAIGNS_RSS_CACHE_CONTROL,
  CAMPAIGNS_RSS_DESCRIPTION,
  CAMPAIGNS_RSS_LIMIT,
  CAMPAIGNS_RSS_TITLE,
  GUIDES_FEED_PUBLISHED_AT,
  GUIDES_RSS_CACHE_CONTROL,
  GUIDES_RSS_DESCRIPTION,
  GUIDES_RSS_TITLE,
  RSS_ROBOTS_TAG,
  sanitizeRssText,
  stripIllegalXmlChars,
  type CampaignRssInput,
} from "@/lib/rss-feed"
import { SLUG_PATTERN } from "@/lib/slug"

export const JSON_FEED_VERSION = "https://jsonfeed.org/version/1.1"
export const JSON_FEED_CONTENT_TYPE = "application/feed+json; charset=utf-8"
export const JSON_FEED_ROBOTS_TAG = RSS_ROBOTS_TAG

export const CAMPAIGNS_JSON_FEED_PATH = "/chien-dich/feed.json"
export const GUIDES_JSON_FEED_PATH = "/huong-dan/feed.json"

export const CAMPAIGNS_JSON_FEED_LIMIT = CAMPAIGNS_RSS_LIMIT

export const CAMPAIGNS_JSON_FEED_CACHE_CONTROL = CAMPAIGNS_RSS_CACHE_CONTROL
export const GUIDES_JSON_FEED_CACHE_CONTROL = GUIDES_RSS_CACHE_CONTROL

export const CAMPAIGNS_JSON_FEED_HEADERS = {
  "Content-Type": JSON_FEED_CONTENT_TYPE,
  "Cache-Control": CAMPAIGNS_JSON_FEED_CACHE_CONTROL,
  "X-Content-Type-Options": "nosniff",
  "X-Robots-Tag": JSON_FEED_ROBOTS_TAG,
} as const

export const GUIDES_JSON_FEED_HEADERS = {
  "Content-Type": JSON_FEED_CONTENT_TYPE,
  "Cache-Control": GUIDES_JSON_FEED_CACHE_CONTROL,
  "X-Content-Type-Options": "nosniff",
  "X-Robots-Tag": JSON_FEED_ROBOTS_TAG,
} as const

export const JSON_FEED_ERROR_HEADERS = {
  "Content-Type": "application/json; charset=utf-8",
  "Cache-Control": "no-store",
  "X-Content-Type-Options": "nosniff",
  "X-Robots-Tag": JSON_FEED_ROBOTS_TAG,
} as const

export const CAMPAIGNS_JSON_FEED_TITLE = CAMPAIGNS_RSS_TITLE
export const CAMPAIGNS_JSON_FEED_DESCRIPTION = CAMPAIGNS_RSS_DESCRIPTION

export const GUIDES_JSON_FEED_TITLE = GUIDES_RSS_TITLE
export const GUIDES_JSON_FEED_DESCRIPTION = GUIDES_RSS_DESCRIPTION

export interface JsonFeedItem {
  readonly id: string
  readonly url: string
  readonly title: string
  readonly content_text: string
  readonly summary?: string
  readonly date_published?: string
  readonly date_modified?: string
  readonly tags?: readonly string[]
}

export interface JsonFeedDocument {
  readonly version: typeof JSON_FEED_VERSION
  readonly title: string
  readonly home_page_url: string
  readonly feed_url: string
  readonly description: string
  readonly language: string
  readonly items: readonly JsonFeedItem[]
}

export interface JsonFeedItemInput {
  readonly title: string
  /** Root-relative canonical path (e.g. `/chien-dich/slug` or `/huong-dan/slug`). */
  readonly linkPath: string
  readonly contentText: string
  readonly summary?: string | null
  readonly datePublished?: Date | string | number | null
  readonly dateModified?: Date | string | number | null
  readonly tags?: readonly string[]
}

export interface JsonFeedChannelInput {
  readonly title: string
  /** Root-relative canonical HTML page path (e.g. `/chien-dich`). */
  readonly linkPath: string
  /** Root-relative canonical JSON Feed self path (e.g. `/chien-dich/feed.json`). */
  readonly selfPath: string
  readonly description: string
  readonly language?: string
  readonly items: readonly JsonFeedItemInput[]
}

export interface CampaignJsonFeedInput extends CampaignRssInput {
  readonly updatedAt?: Date | string | number | null
}

/** Formats a valid timestamp into RFC 3339 UTC ISO-8601 (`YYYY-MM-DDTHH:mm:ss.sssZ`) for JSON Feed 1.1. */
export function formatJsonFeedDate(value: Date | string | number | null | undefined): string | null {
  if (value === null || value === undefined) return null
  if (typeof value === "string" && value.trim().length === 0) return null
  const date = value instanceof Date ? value : new Date(value)
  const ms = date.getTime()
  if (Number.isNaN(ms)) return null
  const year = date.getUTCFullYear()
  if (year < 1970 || year > 9999) return null
  return date.toISOString()
}

function toCanonicalFeedUrl(baseOrigin: string, rootRelativePath: string): string {
  const cleaned = stripIllegalXmlChars(rootRelativePath).replace(INVISIBLE_CHARS_RE, "").trim()
  const normalized = `/${cleaned.replace(/^\/+/, "")}`
  return `${baseOrigin}${normalized}`
}

/**
 * Builds a standards-compliant JSON Feed 1.1 document object with canonical
 * origin sanitization, unique persistent item IDs, RFC 3339 timestamps, and
 * Decree 13 text masking on every human-readable field.
 */
export function buildJsonFeed11(channel: JsonFeedChannelInput, origin?: string | null): JsonFeedDocument {
  const baseOrigin = sanitizeGiveShareOrigin(origin)
  const title = sanitizeRssText(channel.title, 200)
  const description = sanitizeRssText(channel.description, 600)
  const homePageUrl = toCanonicalFeedUrl(baseOrigin, channel.linkPath)
  const feedUrl = toCanonicalFeedUrl(baseOrigin, channel.selfPath)
  const language = sanitizeRssText(channel.language ?? "vi", 16) || "vi"

  const seenIds = new Set<string>()
  const items: JsonFeedItem[] = []

  for (const input of channel.items) {
    const itemTitle = sanitizeRssText(input.title, 240)
    if (!itemTitle) continue

    const itemUrl = toCanonicalFeedUrl(baseOrigin, input.linkPath)
    if (seenIds.has(itemUrl)) continue
    seenIds.add(itemUrl)

    const contentText = sanitizeRssText(input.contentText, 600) || itemTitle
    const summary = sanitizeRssText(input.summary, 320)
    const datePublished = formatJsonFeedDate(input.datePublished)
    const rawDateModified = formatJsonFeedDate(input.dateModified)
    const dateModified =
      rawDateModified && (!datePublished || Date.parse(rawDateModified) >= Date.parse(datePublished))
        ? rawDateModified
        : null

    const tags: string[] = []
    if (input.tags) {
      const seenTags = new Set<string>()
      for (const rawTag of input.tags) {
        const tag = sanitizeRssText(rawTag, 80)
        if (tag && !seenTags.has(tag)) {
          seenTags.add(tag)
          tags.push(tag)
        }
      }
    }

    const item: JsonFeedItem = {
      id: itemUrl,
      url: itemUrl,
      title: itemTitle,
      content_text: contentText,
      ...(summary ? { summary } : {}),
      ...(datePublished ? { date_published: datePublished } : {}),
      ...(dateModified ? { date_modified: dateModified } : {}),
      ...(tags.length > 0 ? { tags } : {}),
    }

    items.push(item)
  }

  return {
    version: JSON_FEED_VERSION,
    title,
    home_page_url: homePageUrl,
    feed_url: feedUrl,
    description,
    language,
    items,
  }
}

function buildCampaignItemContent(campaign: CampaignJsonFeedInput): { contentText: string; summary: string } {
  const parts: string[] = []
  const cleanedSummary = sanitizeRssText(campaign.summary, 420)
  if (cleanedSummary) {
    parts.push(cleanedSummary)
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
    const fallback = "Chiến dịch công khai minh bạch sao kê với 0% phí nền tảng trên Give.vn."
    return { contentText: fallback, summary: fallback }
  }

  const contentText = parts.join(" · ")
  return {
    contentText,
    summary: cleanedSummary || contentText,
  }
}

/**
 * Builds the `/chien-dich/feed.json` JSON Feed 1.1 document object for up to
 * 30 latest public live campaigns. Validates slugs, deduplicates entries, and
 * scrubs Decree 13 PII and `GV...` receipt codes from every text field.
 */
export function buildCampaignsJsonFeed(
  campaigns: readonly CampaignJsonFeedInput[],
  origin?: string | null
): JsonFeedDocument {
  const seenSlugs = new Set<string>()
  const items: JsonFeedItemInput[] = []

  for (const campaign of campaigns) {
    if (items.length >= CAMPAIGNS_JSON_FEED_LIMIT) break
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

    const { contentText, summary } = buildCampaignItemContent(campaign)
    const tags: string[] = []
    if (campaign.type === "give") tags.push("Từ thiện")
    else if (campaign.type === "back") tags.push("Dự án sáng tạo")

    items.push({
      title,
      linkPath: `/chien-dich/${encodeURIComponent(campaign.slug)}`,
      contentText,
      summary,
      datePublished: campaign.publishedAt ?? null,
      dateModified: campaign.updatedAt ?? null,
      tags,
    })
  }

  return buildJsonFeed11(
    {
      title: CAMPAIGNS_JSON_FEED_TITLE,
      linkPath: "/chien-dich",
      selfPath: CAMPAIGNS_JSON_FEED_PATH,
      description: CAMPAIGNS_JSON_FEED_DESCRIPTION,
      language: "vi",
      items,
    },
    origin
  )
}

/** Serializes `/chien-dich/feed.json` as formatted UTF-8 JSON with a trailing newline. */
export function buildCampaignsJsonFeedJson(
  campaigns: readonly CampaignJsonFeedInput[],
  origin?: string | null
): string {
  return `${JSON.stringify(buildCampaignsJsonFeed(campaigns, origin), null, 2)}\n`
}

/**
 * Builds the 100% static `/huong-dan/feed.json` JSON Feed 1.1 document object
 * covering all 10 canonical `PUBLIC_GUIDES` with `/huong-dan/[slug]` links.
 */
export function buildGuidesJsonFeed(origin?: string | null): JsonFeedDocument {
  const items: JsonFeedItemInput[] = PUBLIC_GUIDES.map((guide) => ({
    title: guide.title,
    linkPath: publicGuideHref(guide.id),
    contentText: `${guide.summary} (${guide.steps.length} bước · ${guide.estimatedTimeVi})`,
    summary: guide.summary,
    datePublished: GUIDES_FEED_PUBLISHED_AT,
    dateModified: GUIDES_FEED_PUBLISHED_AT,
    tags: [guide.audienceLabel],
  }))

  return buildJsonFeed11(
    {
      title: GUIDES_JSON_FEED_TITLE,
      linkPath: "/huong-dan",
      selfPath: GUIDES_JSON_FEED_PATH,
      description: GUIDES_JSON_FEED_DESCRIPTION,
      language: "vi",
      items,
    },
    origin
  )
}

/** Serializes `/huong-dan/feed.json` as formatted UTF-8 JSON with a trailing newline. */
export function buildGuidesJsonFeedJson(origin?: string | null): string {
  return `${JSON.stringify(buildGuidesJsonFeed(origin), null, 2)}\n`
}
