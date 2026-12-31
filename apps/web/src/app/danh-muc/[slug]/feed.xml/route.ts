import { NextResponse } from "next/server"

import { siteOrigin } from "@/lib/auth/origin"
import {
  isPublicCampaignVisible,
  isPublicStatus,
  listCategories,
  type CampaignStatus,
  type CampaignType,
} from "@/lib/campaigns"
import { isValidCategorySlug } from "@/lib/category-embed"
import {
  buildCategoryRssXml,
  CATEGORY_FEED_LIMIT,
  CATEGORY_RSS_ERROR_HEADERS,
  CATEGORY_RSS_HEADERS,
  type CategoryCampaignFeedInput,
} from "@/lib/category-feeds"
import { findActiveCategoryBySlug } from "@/lib/category-hubs"
import { sanitizeRssText } from "@/lib/rss-feed"
import { SLUG_PATTERN } from "@/lib/slug"
import { dbAs } from "@/lib/supabase"

export const dynamic = "force-dynamic"

const CATEGORY_CAMPAIGN_FEED_COLUMNS =
  "id, slug, type, category_id, title, summary, goal_amount, status, prelaunch_public, starts_at, approved_at, ends_at, payments_stopped_at, created_at, updated_at"

interface CategoryCampaignFeedRow {
  id: string
  slug: string
  type: CampaignType
  category_id: string | null
  title: string
  summary: string | null
  goal_amount: number | null
  status: CampaignStatus
  prelaunch_public: boolean | null
  starts_at: string | null
  approved_at: string | null
  ends_at: string | null
  payments_stopped_at?: string | null
  created_at: string
  updated_at: string
}

function isStarted(startsAt: string | null | undefined, nowMs: number): boolean {
  if (startsAt === null || startsAt === undefined) return true
  const ms = Date.parse(startsAt)
  return !Number.isNaN(ms) && ms <= nowMs
}

function isNotExpired(endsAt: string | null | undefined, nowMs: number): boolean {
  if (endsAt === null || endsAt === undefined) return true
  const ms = Date.parse(endsAt)
  return !Number.isNaN(ms) && ms > nowMs
}

function resolveCampaignPublishedAt(row: CategoryCampaignFeedRow, nowMs: number): string {
  let bestCandidate: string | null = null
  let bestMs = Number.NEGATIVE_INFINITY
  for (const candidate of [row.starts_at, row.approved_at]) {
    if (typeof candidate !== "string" || candidate.trim().length === 0) continue
    const ms = Date.parse(candidate)
    if (!Number.isNaN(ms) && ms <= nowMs && ms > bestMs) {
      bestMs = ms
      bestCandidate = candidate
    }
  }
  return bestCandidate ?? row.created_at
}

function notFoundResponse(includeBody: boolean): NextResponse {
  return new NextResponse(includeBody ? "Not Found" : null, {
    status: 404,
    headers: CATEGORY_RSS_ERROR_HEADERS,
  })
}

async function handleCategoryRssFeed(
  paramsPromise: Promise<{ slug: string }>,
  includeBody: boolean
): Promise<NextResponse> {
  const { slug: rawSlug } = await paramsPromise
  if (!isValidCategorySlug(rawSlug)) {
    return notFoundResponse(includeBody)
  }

  try {
    const db = dbAs()
    const categories = await listCategories(db)
    const category = findActiveCategoryBySlug(categories, rawSlug)
    if (!category) {
      return notFoundResponse(includeBody)
    }

    const now = new Date()
    const nowMs = now.getTime()
    const nowIso = now.toISOString()

    // Two capped queries (top 30 by `starts_at`, top 30 by `approved_at`) merged
    // in TS guarantee neither scheduled nor immediate-on-approval launches can
    // starve the other out of the 30 latest live campaigns in this category.
    const [datedRes, approvedRes] = await Promise.all([
      db
        .from("campaigns")
        .select(CATEGORY_CAMPAIGN_FEED_COLUMNS)
        .eq("category_id", category.id)
        .eq("status", "live")
        .is("payments_stopped_at", null)
        .not("starts_at", "is", null)
        .lte("starts_at", nowIso)
        .or(`ends_at.is.null,ends_at.gt.${nowIso}`)
        .order("starts_at", { ascending: false })
        .order("id", { ascending: true })
        .limit(CATEGORY_FEED_LIMIT),
      db
        .from("campaigns")
        .select(CATEGORY_CAMPAIGN_FEED_COLUMNS)
        .eq("category_id", category.id)
        .eq("status", "live")
        .is("payments_stopped_at", null)
        .or(`ends_at.is.null,ends_at.gt.${nowIso}`)
        .or(`starts_at.is.null,starts_at.lte.${nowIso}`)
        .order("approved_at", { ascending: false, nullsFirst: false })
        .order("created_at", { ascending: false })
        .order("id", { ascending: true })
        .limit(CATEGORY_FEED_LIMIT),
    ])

    if (datedRes.error) throw datedRes.error
    if (approvedRes.error) throw approvedRes.error

    const combinedRows = [
      ...((datedRes.data ?? []) as CategoryCampaignFeedRow[]),
      ...((approvedRes.data ?? []) as CategoryCampaignFeedRow[]),
    ]

    const seenSlugs = new Set<string>()
    const candidates: Array<{
      id: string
      publishedMs: number
      updatedMs: number
      item: CategoryCampaignFeedInput
    }> = []

    for (const row of combinedRows) {
      if (
        typeof row.slug !== "string" ||
        row.slug.length === 0 ||
        row.slug.length > 80 ||
        !SLUG_PATTERN.test(row.slug)
      ) {
        continue
      }
      if (row.category_id !== category.id) continue
      if (row.status !== "live") continue
      if (row.payments_stopped_at != null) continue
      if (!isPublicStatus(row.status) || !isPublicCampaignVisible(row, now)) continue
      if (!isStarted(row.starts_at, nowMs)) continue
      if (!isNotExpired(row.ends_at, nowMs)) continue
      if (seenSlugs.has(row.slug)) continue
      if (typeof row.title !== "string" || !sanitizeRssText(row.title, 240)) continue

      seenSlugs.add(row.slug)
      const publishedAt = resolveCampaignPublishedAt(row, nowMs)
      const publishedMs = Date.parse(publishedAt)
      const updatedMs = Date.parse(row.updated_at || publishedAt)

      candidates.push({
        id: row.id,
        publishedMs: Number.isNaN(publishedMs) ? 0 : publishedMs,
        updatedMs: Number.isNaN(updatedMs) ? (Number.isNaN(publishedMs) ? 0 : publishedMs) : updatedMs,
        item: {
          slug: row.slug,
          title: row.title,
          summary: row.summary,
          type: row.type,
          goalAmount: row.goal_amount,
          publishedAt,
          updatedAt: row.updated_at || publishedAt,
        },
      })
    }

    candidates.sort((a, b) => b.publishedMs - a.publishedMs || a.id.localeCompare(b.id))
    const selected = candidates.slice(0, CATEGORY_FEED_LIMIT)

    let latestBuildMs: number | null = null
    for (const entry of selected) {
      const candidateMs = Math.max(entry.updatedMs, entry.publishedMs)
      if (candidateMs > 0 && (latestBuildMs === null || candidateMs > latestBuildMs)) {
        latestBuildMs = candidateMs
      }
    }

    const xml = includeBody
      ? buildCategoryRssXml(
          { slug: category.slug, name: category.name, description: category.description },
          selected.map((entry) => entry.item),
          siteOrigin(),
          latestBuildMs !== null ? new Date(latestBuildMs) : null
        )
      : null

    return new NextResponse(xml, {
      status: 200,
      headers: CATEGORY_RSS_HEADERS,
    })
  } catch (error) {
    const { code, message } = (error ?? {}) as { code?: string; message?: string }
    console.error("category rss feed failed", code, message)
    return new NextResponse(includeBody ? "Service Unavailable" : null, {
      status: 503,
      headers: CATEGORY_RSS_ERROR_HEADERS,
    })
  }
}

/**
 * Public Per-Cause RSS 2.0 Syndication Feed
 * (`GET` / `HEAD /danh-muc/[slug]/feed.xml`, Give v122B, DOS/Give#1626).
 *
 * Security & privacy invariants:
 * - Anonymous `dbAs()` only (zero `dbService()`, zero cookies/session reads).
 * - Strictly validates `[slug]` via `isValidCategorySlug()` and active
 *   `give.categories` lookup; unknown/inactive/malformed slugs return true
 *   `404` with `Cache-Control: no-store` and zero `Set-Cookie`.
 * - Two-query merge (limit 30 each) for `status = "live"`,
 *   `payments_stopped_at IS NULL`, `starts_at <= now`, `ends_at > now`,
 *   strictly scoped to `category.id` and double-checked in TS.
 * - Decree 13 masking & strict XML 1.0 escaping on every text field.
 * - Fail-closed `503` + `Cache-Control: no-store` on DB errors.
 */
export async function GET(_request: Request, context: { params: Promise<{ slug: string }> }) {
  return handleCategoryRssFeed(context.params, true)
}

export async function HEAD(_request: Request, context: { params: Promise<{ slug: string }> }) {
  return handleCategoryRssFeed(context.params, false)
}
