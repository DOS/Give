/**
 * Pure client-safe per-campaign updates RSS 2.0 & JSON Feed 1.1 syndication
 * builders for Give.vn (`/chien-dich/[slug]/cap-nhat/feed.xml` and
 * `/chien-dich/[slug]/cap-nhat/feed.json`, Give v138A, DOS/Give#1803).
 *
 * STRICT INVARIANTS:
 * - Zero database queries, zero network requests, `0 VND` AI Gateway usage.
 * - Zero imports from `server-only`, `@/server/*`, `node:*`, `@/lib/supabase`,
 *   `ai`, or `@ai-sdk/*`.
 * - Reuses read-only sanitizers, builders, and constants from `@/lib/rss-feed`
 *   and `@/lib/json-feed` without modifying either file.
 * - Strict slug validation (`SLUG_PATTERN`, `<= 80` chars) and update ID
 *   validation (`/^[A-Za-z0-9_-]{1,128}$/`).
 * - Public-only fail-closed filtering: strictly excludes `backers`-only,
 *   locked, redacted (`body === null`), unpublished, or cross-campaign updates.
 * - Canonical origin sanitized strictly via `sanitizeGiveShareOrigin` (inside
 *   `buildRss20Xml` and `buildJsonFeed11`).
 * - Every human-readable field (`title`, `description`, `summary`,
 *   `content_text`, `category`/`tags`) passes through Decree 13
 *   `sanitizeRssText` (zero PII, zero raw bank accounts, zero `GV...` codes).
 * - Plain Vietnamese copy with zero U+2014 em-dashes and zero Safari < 16.4
 *   regex lookbehinds.
 */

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
  type RssFeedItemInput,
} from "@/lib/rss-feed"
import { SLUG_PATTERN } from "@/lib/slug"

export const CAMPAIGN_UPDATES_FEED_SLUG_MAX_LENGTH = 80
export const CAMPAIGN_UPDATES_FEED_LIMIT = CAMPAIGNS_RSS_LIMIT
export const CAMPAIGN_UPDATES_FEED_CACHE_CONTROL = CAMPAIGNS_RSS_CACHE_CONTROL
export const CAMPAIGN_UPDATES_FEED_ROBOTS_TAG = RSS_ROBOTS_TAG

export const CAMPAIGN_UPDATES_RSS_CONTENT_TYPE = RSS_FEED_CONTENT_TYPE
export const CAMPAIGN_UPDATES_JSON_FEED_CONTENT_TYPE = JSON_FEED_CONTENT_TYPE

export const CAMPAIGN_UPDATES_RSS_HEADERS = CAMPAIGNS_RSS_HEADERS
export const CAMPAIGN_UPDATES_JSON_FEED_HEADERS = CAMPAIGNS_JSON_FEED_HEADERS

export const CAMPAIGN_UPDATES_RSS_ERROR_HEADERS = RSS_ERROR_HEADERS
export const CAMPAIGN_UPDATES_JSON_FEED_ERROR_HEADERS = JSON_FEED_ERROR_HEADERS

export const CAMPAIGN_UPDATES_FEED_FALLBACK_TITLE = "Chiến dịch gây quỹ"
export const CAMPAIGN_UPDATES_ITEM_FALLBACK_TITLE = "Cập nhật tiến độ"
export const CAMPAIGN_UPDATES_ITEM_FALLBACK_BODY = "Cập nhật tiến độ chiến dịch công khai trên Give.vn."

const UPDATE_ID_RE = /^[A-Za-z0-9_-]{1,128}$/

export interface CampaignUpdatesFeedMeta {
  readonly id?: string | null
  readonly slug: string
  readonly title: string
  readonly summary?: string | null
  readonly type?: "give" | "back" | null
}

export interface CampaignUpdateFeedItem {
  readonly id: string
  readonly campaign_id?: string | null
  readonly title: string
  readonly body: string | null
  readonly visibility: "public" | "backers"
  readonly published_at: string | null
  readonly created_at?: string | null
  readonly updated_at?: string | null
  readonly locked?: boolean
}

/** Validates a campaign slug before building feed URLs or touching the database. */
export function isValidCampaignFeedSlug(slug: unknown): slug is string {
  return (
    typeof slug === "string" &&
    slug.length > 0 &&
    slug.length <= CAMPAIGN_UPDATES_FEED_SLUG_MAX_LENGTH &&
    SLUG_PATTERN.test(slug)
  )
}

function assertValidCampaignSlug(slug: string): string {
  if (!isValidCampaignFeedSlug(slug)) {
    throw new Error("Invalid campaign slug for updates syndication feed")
  }
  return slug
}

function isValidUpdateId(id: unknown): id is string {
  return typeof id === "string" && UPDATE_ID_RE.test(id)
}

function sanitizeCampaignTitle(rawTitle: string | null | undefined): string {
  return sanitizeRssText(rawTitle, 120) || CAMPAIGN_UPDATES_FEED_FALLBACK_TITLE
}

/** Returns `/chien-dich/<slug>/cap-nhat/feed.xml` for a valid campaign slug, or `null`. */
export function campaignUpdatesRssFeedPath(slug: string): string | null {
  if (!isValidCampaignFeedSlug(slug)) return null
  return `/chien-dich/${encodeURIComponent(slug)}/cap-nhat/feed.xml`
}

/** Returns `/chien-dich/<slug>/cap-nhat/feed.json` for a valid campaign slug, or `null`. */
export function campaignUpdatesJsonFeedPath(slug: string): string | null {
  if (!isValidCampaignFeedSlug(slug)) return null
  return `/chien-dich/${encodeURIComponent(slug)}/cap-nhat/feed.json`
}

/** Neutral, Decree-13-safe channel & discovery title for a per-campaign updates feed. */
export function campaignUpdatesFeedTitle(campaignTitle: string | null | undefined): string {
  const safeTitle = sanitizeCampaignTitle(campaignTitle)
  return `Cập nhật: ${safeTitle} · Give.vn`
}

/** Neutral, Decree-13-safe channel description for a per-campaign updates feed. */
export function campaignUpdatesFeedDescription(campaign: Pick<CampaignUpdatesFeedMeta, "title" | "summary">): string {
  const safeTitle = sanitizeCampaignTitle(campaign.title)
  const safeSummary = sanitizeRssText(campaign.summary, 320)
  if (safeSummary) {
    return `Theo dõi nhật ký cập nhật tiến độ công khai của chiến dịch ${safeTitle} trên Give.vn. ${safeSummary}`
  }
  return `Theo dõi nhật ký cập nhật tiến độ công khai của chiến dịch ${safeTitle} trên Give.vn: 0% phí nền tảng, tiền ủng hộ chuyển thẳng vào tài khoản riêng và sao kê công khai.`
}

function buildItemCategories(type: CampaignUpdatesFeedMeta["type"]): string[] {
  const labels = ["Cập nhật tiến độ"]
  if (type === "give") labels.push("Từ thiện")
  else if (type === "back") labels.push("Dự án sáng tạo")
  return labels
}

function buildUpdatePermalinkPath(safeSlug: string, updateId: string): string {
  // Link to the unpaginated campaign page anchor (`/chien-dich/<slug>#cap-nhat-<id>`)
  // instead of `/cap-nhat` (which paginates at 10 updates per page), so all 30
  // feed GUIDs/permalinks resolve reliably without shifting `?page=N` URLs.
  return `/chien-dich/${encodeURIComponent(safeSlug)}#cap-nhat-${encodeURIComponent(updateId)}`
}

/**
 * Strictly filters campaign updates to public, unlocked, published, non-redacted
 * entries scoped to `options.campaignId` (when given), deduplicates by `id`,
 * sorts deterministically newest-first, and caps at 30 items.
 */
export function selectPublicUpdatesForFeed(
  updates: readonly CampaignUpdateFeedItem[],
  options: { campaignId?: string | null; limit?: number } = {}
): CampaignUpdateFeedItem[] {
  const expectedCampaignId =
    typeof options.campaignId === "string" && options.campaignId.trim().length > 0 ? options.campaignId.trim() : null
  const requestedLimit = options.limit ?? CAMPAIGN_UPDATES_FEED_LIMIT
  const safeLimit =
    typeof requestedLimit === "number" && Number.isInteger(requestedLimit) && requestedLimit > 0
      ? Math.min(requestedLimit, CAMPAIGN_UPDATES_FEED_LIMIT)
      : CAMPAIGN_UPDATES_FEED_LIMIT

  const seenIds = new Set<string>()
  const filtered: CampaignUpdateFeedItem[] = []

  for (const row of updates) {
    if (!row || !isValidUpdateId(row.id)) continue
    if (seenIds.has(row.id)) continue
    if (expectedCampaignId !== null && row.campaign_id !== expectedCampaignId) continue
    // Fail closed: strictly public, unlocked, non-redacted (`typeof body === "string"`),
    // and carrying a valid published timestamp.
    if (row.visibility !== "public") continue
    if (row.locked === true) continue
    if (typeof row.body !== "string") continue
    if (typeof row.published_at !== "string" || formatRssDate(row.published_at) === null) continue

    seenIds.add(row.id)
    filtered.push(row)
  }

  filtered.sort((a, b) => {
    const aPub = Date.parse(a.published_at ?? "")
    const bPub = Date.parse(b.published_at ?? "")
    const aPubMs = Number.isNaN(aPub) ? 0 : aPub
    const bPubMs = Number.isNaN(bPub) ? 0 : bPub
    if (bPubMs !== aPubMs) return bPubMs - aPubMs

    const aCreated = Date.parse(a.created_at ?? "")
    const bCreated = Date.parse(b.created_at ?? "")
    const aCreatedMs = Number.isNaN(aCreated) ? 0 : aCreated
    const bCreatedMs = Number.isNaN(bCreated) ? 0 : bCreated
    if (bCreatedMs !== aCreatedMs) return bCreatedMs - aCreatedMs

    if (b.id < a.id) return -1
    if (b.id > a.id) return 1
    return 0
  })

  return filtered.slice(0, safeLimit)
}

/**
 * Builds the `/chien-dich/[slug]/cap-nhat/feed.xml` RSS 2.0 document for up to
 * 30 latest public, unlocked published updates of a publicly visible campaign.
 */
export function buildCampaignUpdatesRssXml(
  campaign: CampaignUpdatesFeedMeta,
  updates: readonly CampaignUpdateFeedItem[],
  origin?: string | null,
  lastBuildDate?: Date | string | number | null
): string {
  const safeSlug = assertValidCampaignSlug(campaign.slug)
  const selected = selectPublicUpdatesForFeed(updates, {
    campaignId: campaign.id,
    limit: CAMPAIGN_UPDATES_FEED_LIMIT,
  })
  const categories = buildItemCategories(campaign.type)

  let latestTimestampMs: number | null = null
  const items: RssFeedItemInput[] = selected.map((update) => {
    const formattedPub = formatRssDate(update.published_at)
    if (formattedPub) {
      const ms = Date.parse(formattedPub)
      if (!Number.isNaN(ms) && (latestTimestampMs === null || ms > latestTimestampMs)) {
        latestTimestampMs = ms
      }
    }

    const title = sanitizeRssText(update.title, 240) || CAMPAIGN_UPDATES_ITEM_FALLBACK_TITLE
    const description = sanitizeRssText(update.body, 600) || CAMPAIGN_UPDATES_ITEM_FALLBACK_BODY

    return {
      title,
      linkPath: buildUpdatePermalinkPath(safeSlug, update.id),
      description,
      pubDate: update.published_at,
      categories,
    }
  })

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
      title: campaignUpdatesFeedTitle(campaign.title),
      linkPath: `/chien-dich/${encodeURIComponent(safeSlug)}/cap-nhat`,
      selfPath: `/chien-dich/${encodeURIComponent(safeSlug)}/cap-nhat/feed.xml`,
      description: campaignUpdatesFeedDescription(campaign),
      language: "vi",
      ttlMinutes: 5,
      lastBuildDate: resolvedLastBuildDate,
      items,
    },
    origin
  )
}

/**
 * Builds the `/chien-dich/[slug]/cap-nhat/feed.json` JSON Feed 1.1 document
 * object for up to 30 latest public, unlocked published updates of a publicly
 * visible campaign.
 */
export function buildCampaignUpdatesJsonFeed(
  campaign: CampaignUpdatesFeedMeta,
  updates: readonly CampaignUpdateFeedItem[],
  origin?: string | null
): JsonFeedDocument {
  const safeSlug = assertValidCampaignSlug(campaign.slug)
  const selected = selectPublicUpdatesForFeed(updates, {
    campaignId: campaign.id,
    limit: CAMPAIGN_UPDATES_FEED_LIMIT,
  })
  const tags = buildItemCategories(campaign.type)

  const items: JsonFeedItemInput[] = selected.map((update) => {
    const title = sanitizeRssText(update.title, 240) || CAMPAIGN_UPDATES_ITEM_FALLBACK_TITLE
    const contentText = sanitizeRssText(update.body, 600) || CAMPAIGN_UPDATES_ITEM_FALLBACK_BODY
    const summary = sanitizeRssText(update.body, 280)

    return {
      title,
      linkPath: buildUpdatePermalinkPath(safeSlug, update.id),
      contentText,
      ...(summary ? { summary } : {}),
      datePublished: update.published_at,
      dateModified: update.updated_at ?? update.published_at,
      tags,
    }
  })

  return buildJsonFeed11(
    {
      title: campaignUpdatesFeedTitle(campaign.title),
      linkPath: `/chien-dich/${encodeURIComponent(safeSlug)}/cap-nhat`,
      selfPath: `/chien-dich/${encodeURIComponent(safeSlug)}/cap-nhat/feed.json`,
      description: campaignUpdatesFeedDescription(campaign),
      language: "vi",
      items,
    },
    origin
  )
}

/** Serializes `/chien-dich/[slug]/cap-nhat/feed.json` as formatted UTF-8 JSON with a trailing newline. */
export function buildCampaignUpdatesJsonFeedJson(
  campaign: CampaignUpdatesFeedMeta,
  updates: readonly CampaignUpdateFeedItem[],
  origin?: string | null
): string {
  return `${JSON.stringify(buildCampaignUpdatesJsonFeed(campaign, updates, origin), null, 2)}\n`
}
