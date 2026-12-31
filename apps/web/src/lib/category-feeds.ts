/**
 * Pure client-safe per-cause RSS 2.0 & JSON Feed 1.1 syndication builders for
 * Give.vn (`/danh-muc/[slug]/feed.xml` & `/danh-muc/[slug]/feed.json`,
 * Give v122B, DOS/Give#1626).
 *
 * STRICT INVARIANTS:
 * - Zero database queries, zero network requests, `0 VND` AI Gateway usage.
 * - Zero imports from `server-only`, `@/server/*`, `node:*`, `@/lib/supabase`,
 *   `ai`, `@ai-sdk/*`, or `@/lib/category-hubs` (which pulls server modules).
 * - Reuses read-only sanitizers, builders, and constants from `@/lib/rss-feed`,
 *   `@/lib/json-feed`, and `@/lib/category-embed` without modifying
 *   `rss-feed.ts` or `json-feed.ts`.
 * - Strict slug validation (`isValidCategorySlug` + `SLUG_PATTERN`).
 * - Canonical origin sanitized strictly via `sanitizeGiveShareOrigin` (inside
 *   `buildRss20Xml` and `buildJsonFeed11`).
 * - Every human-readable field (`title`, `description`, `summary`,
 *   `content_text`, `category`/`tags`) passes through Decree 13
 *   `sanitizeRssText` (zero PII, zero raw bank accounts, zero `GV...` codes).
 * - Plain Vietnamese copy with zero internal vendor/fintech jargon and strict
 *   `#1208` neutrality.
 */

import { isValidCategorySlug } from "@/lib/category-embed"
import { formatVnd } from "@/lib/format"
import {
  buildJsonFeed11,
  CAMPAIGNS_JSON_FEED_HEADERS,
  JSON_FEED_CONTENT_TYPE,
  JSON_FEED_ERROR_HEADERS,
  type JsonFeedDocument,
  type JsonFeedItemInput,
} from "@/lib/json-feed"
import {
  buildRss20Xml,
  CAMPAIGNS_RSS_CACHE_CONTROL,
  CAMPAIGNS_RSS_HEADERS,
  CAMPAIGNS_RSS_LIMIT,
  formatRssDate,
  RSS_ERROR_HEADERS,
  RSS_FEED_CONTENT_TYPE,
  RSS_ROBOTS_TAG,
  sanitizeRssText,
  type CampaignRssInput,
  type RssFeedItemInput,
} from "@/lib/rss-feed"
import { SLUG_PATTERN } from "@/lib/slug"

export const CATEGORY_FEED_LIMIT = CAMPAIGNS_RSS_LIMIT
export const CATEGORY_FEED_CACHE_CONTROL = CAMPAIGNS_RSS_CACHE_CONTROL
export const CATEGORY_FEED_ROBOTS_TAG = RSS_ROBOTS_TAG

export const CATEGORY_RSS_CONTENT_TYPE = RSS_FEED_CONTENT_TYPE
export const CATEGORY_JSON_FEED_CONTENT_TYPE = JSON_FEED_CONTENT_TYPE

export const CATEGORY_RSS_HEADERS = CAMPAIGNS_RSS_HEADERS
export const CATEGORY_JSON_FEED_HEADERS = CAMPAIGNS_JSON_FEED_HEADERS

export const CATEGORY_RSS_ERROR_HEADERS = RSS_ERROR_HEADERS
export const CATEGORY_JSON_FEED_ERROR_HEADERS = JSON_FEED_ERROR_HEADERS

export const CATEGORY_FEED_FALLBACK_NAME = "Danh mục gây quỹ"
const CATEGORY_CAMPAIGN_SLUG_MAX_LENGTH = 80
const FALLBACK_ITEM_DESCRIPTION = "Chiến dịch công khai minh bạch sao kê với 0% phí nền tảng trên Give.vn."

export interface CategoryFeedMeta {
  readonly slug: string
  readonly name: string
  readonly description?: string | null
}

export interface CategoryCampaignFeedInput extends CampaignRssInput {
  readonly updatedAt?: Date | string | number | null
}

function assertValidCategorySlug(slug: string): string {
  if (!isValidCategorySlug(slug)) {
    throw new Error("Invalid category slug for syndication feed")
  }
  return slug
}

function isValidCampaignSlug(slug: unknown): slug is string {
  return (
    typeof slug === "string" &&
    slug.length > 0 &&
    slug.length <= CATEGORY_CAMPAIGN_SLUG_MAX_LENGTH &&
    SLUG_PATTERN.test(slug)
  )
}

function sanitizeCategoryName(rawName: string | null | undefined): string {
  return sanitizeRssText(rawName, 80) || CATEGORY_FEED_FALLBACK_NAME
}

/** Returns `/danh-muc/<slug>/feed.xml` for a valid category slug, or `null`. */
export function categoryRssFeedPath(slug: string): string | null {
  if (!isValidCategorySlug(slug)) return null
  return `/danh-muc/${encodeURIComponent(slug)}/feed.xml`
}

/** Returns `/danh-muc/<slug>/feed.json` for a valid category slug, or `null`. */
export function categoryJsonFeedPath(slug: string): string | null {
  if (!isValidCategorySlug(slug)) return null
  return `/danh-muc/${encodeURIComponent(slug)}/feed.json`
}

/** Neutral, Decree-13-safe channel title for a per-cause RSS/JSON feed. */
export function categoryFeedTitle(categoryName: string | null | undefined): string {
  const safeName = sanitizeCategoryName(categoryName)
  return `${safeName} · Chiến dịch minh bạch · Give.vn`
}

/** Neutral, Decree-13-safe channel description for a per-cause RSS/JSON feed. */
export function categoryFeedDescription(category: Pick<CategoryFeedMeta, "name" | "description">): string {
  const safeDescription = sanitizeRssText(category.description, 420)
  if (safeDescription) return safeDescription
  const safeName = sanitizeCategoryName(category.name)
  return `Cập nhật các chiến dịch thuộc danh mục ${safeName} đang gây quỹ trên Give.vn: 0% phí nền tảng, tiền ủng hộ chuyển thẳng vào tài khoản riêng và sao kê công khai.`
}

function buildItemTypeLabel(type: CampaignRssInput["type"]): string | null {
  if (type === "give") return "Từ thiện"
  if (type === "back") return "Dự án sáng tạo"
  return null
}

function buildItemCategories(safeCategoryName: string, type: CampaignRssInput["type"]): string[] {
  const labels = [safeCategoryName]
  const typeLabel = buildItemTypeLabel(type)
  if (typeLabel && typeLabel !== safeCategoryName) {
    labels.push(typeLabel)
  }
  return labels
}

function buildCategoryCampaignContent(campaign: CategoryCampaignFeedInput): {
  contentText: string
  summary: string
} {
  const parts: string[] = []
  const cleanedSummary = sanitizeRssText(campaign.summary, 420)
  if (cleanedSummary) {
    parts.push(cleanedSummary)
  }

  const typeLabel = buildItemTypeLabel(campaign.type)
  if (typeLabel) {
    parts.push(typeLabel)
  }

  if (typeof campaign.goalAmount === "number" && Number.isFinite(campaign.goalAmount) && campaign.goalAmount > 0) {
    parts.push(`Mục tiêu: ${formatVnd(Math.round(campaign.goalAmount))}`)
  }

  if (parts.length === 0) {
    return { contentText: FALLBACK_ITEM_DESCRIPTION, summary: FALLBACK_ITEM_DESCRIPTION }
  }

  const contentText = parts.join(" · ")
  return {
    contentText,
    summary: cleanedSummary || contentText,
  }
}

/**
 * Builds the `/danh-muc/[slug]/feed.xml` RSS 2.0 document for up to 30 latest
 * public live campaigns belonging to the specified active category.
 */
export function buildCategoryRssXml(
  category: CategoryFeedMeta,
  campaigns: readonly CategoryCampaignFeedInput[],
  origin?: string | null,
  lastBuildDate?: Date | string | number | null
): string {
  const safeSlug = assertValidCategorySlug(category.slug)
  const safeName = sanitizeCategoryName(category.name)
  const seenSlugs = new Set<string>()
  const items: RssFeedItemInput[] = []
  let latestTimestampMs: number | null = null

  for (const campaign of campaigns) {
    if (items.length >= CATEGORY_FEED_LIMIT) break
    if (!isValidCampaignSlug(campaign.slug) || seenSlugs.has(campaign.slug)) continue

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

    const { contentText } = buildCategoryCampaignContent(campaign)

    items.push({
      title,
      linkPath: `/chien-dich/${encodeURIComponent(campaign.slug)}`,
      description: contentText,
      pubDate: campaign.publishedAt ?? null,
      categories: buildItemCategories(safeName, campaign.type),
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
      title: categoryFeedTitle(safeName),
      linkPath: `/danh-muc/${encodeURIComponent(safeSlug)}`,
      selfPath: `/danh-muc/${encodeURIComponent(safeSlug)}/feed.xml`,
      description: categoryFeedDescription({ name: safeName, description: category.description }),
      language: "vi",
      ttlMinutes: 5,
      lastBuildDate: resolvedLastBuildDate,
      items,
    },
    origin
  )
}

/**
 * Builds the `/danh-muc/[slug]/feed.json` JSON Feed 1.1 document object for
 * up to 30 latest public live campaigns belonging to the specified category.
 */
export function buildCategoryJsonFeed(
  category: CategoryFeedMeta,
  campaigns: readonly CategoryCampaignFeedInput[],
  origin?: string | null
): JsonFeedDocument {
  const safeSlug = assertValidCategorySlug(category.slug)
  const safeName = sanitizeCategoryName(category.name)
  const seenSlugs = new Set<string>()
  const items: JsonFeedItemInput[] = []

  for (const campaign of campaigns) {
    if (items.length >= CATEGORY_FEED_LIMIT) break
    if (!isValidCampaignSlug(campaign.slug) || seenSlugs.has(campaign.slug)) continue

    const title = sanitizeRssText(campaign.title, 240)
    if (!title) continue

    seenSlugs.add(campaign.slug)

    const { contentText, summary } = buildCategoryCampaignContent(campaign)

    items.push({
      title,
      linkPath: `/chien-dich/${encodeURIComponent(campaign.slug)}`,
      contentText,
      summary,
      datePublished: campaign.publishedAt ?? null,
      dateModified: campaign.updatedAt ?? null,
      tags: buildItemCategories(safeName, campaign.type),
    })
  }

  return buildJsonFeed11(
    {
      title: categoryFeedTitle(safeName),
      linkPath: `/danh-muc/${encodeURIComponent(safeSlug)}`,
      selfPath: `/danh-muc/${encodeURIComponent(safeSlug)}/feed.json`,
      description: categoryFeedDescription({ name: safeName, description: category.description }),
      language: "vi",
      items,
    },
    origin
  )
}

/** Serializes `/danh-muc/[slug]/feed.json` as formatted UTF-8 JSON with a trailing newline. */
export function buildCategoryJsonFeedJson(
  category: CategoryFeedMeta,
  campaigns: readonly CategoryCampaignFeedInput[],
  origin?: string | null
): string {
  return `${JSON.stringify(buildCategoryJsonFeed(category, campaigns, origin), null, 2)}\n`
}
