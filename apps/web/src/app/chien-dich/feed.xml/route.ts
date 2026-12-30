import { NextResponse } from "next/server"

import { siteOrigin } from "@/lib/auth/origin"
import { isPublicCampaignVisible, isPublicStatus, type CampaignStatus, type CampaignType } from "@/lib/campaigns"
import {
  buildCampaignsRssXml,
  CAMPAIGNS_RSS_HEADERS,
  CAMPAIGNS_RSS_LIMIT,
  RSS_ERROR_HEADERS,
  sanitizeRssText,
  type CampaignRssInput,
} from "@/lib/rss-feed"
import { SLUG_PATTERN } from "@/lib/slug"
import { dbAs } from "@/lib/supabase"

export const dynamic = "force-dynamic"

interface LiveCampaignRssRow {
  id: string
  slug: string
  type: CampaignType
  title: string
  summary: string | null
  goal_amount: number | null
  status: CampaignStatus
  prelaunch_public: boolean | null
  starts_at: string | null
  ends_at: string | null
  created_at: string
  updated_at: string
}

function isNotExpired(endsAt: string | null | undefined, nowMs: number): boolean {
  if (endsAt === null || endsAt === undefined) return true
  const ms = Date.parse(endsAt)
  return !Number.isNaN(ms) && ms > nowMs
}

function resolveCampaignPublishedAt(row: LiveCampaignRssRow, nowMs: number): string {
  if (typeof row.starts_at === "string" && row.starts_at.trim().length > 0) {
    const startsAtMs = Date.parse(row.starts_at)
    if (!Number.isNaN(startsAtMs) && startsAtMs <= nowMs) {
      return row.starts_at
    }
  }
  return row.created_at
}

async function handleCampaignsFeed(includeBody: boolean): Promise<NextResponse> {
  try {
    const now = new Date()
    const nowMs = now.getTime()
    const nowIso = now.toISOString()

    const db = dbAs()
    const { data, error } = await db
      .from("campaigns")
      .select(
        "id, slug, type, title, summary, goal_amount, status, prelaunch_public, starts_at, ends_at, created_at, updated_at"
      )
      .eq("status", "live")
      .or(`ends_at.is.null,ends_at.gt.${nowIso}`)
      .order("starts_at", { ascending: false, nullsFirst: false })
      .order("created_at", { ascending: false })
      .order("id", { ascending: true })
      .limit(CAMPAIGNS_RSS_LIMIT)

    if (error) throw error

    const rows = (data ?? []) as LiveCampaignRssRow[]
    const seenSlugs = new Set<string>()
    const items: CampaignRssInput[] = []
    let latestBuildMs: number | null = null

    for (const row of rows) {
      if (items.length >= CAMPAIGNS_RSS_LIMIT) break
      if (
        typeof row.slug !== "string" ||
        row.slug.length === 0 ||
        row.slug.length > 80 ||
        !SLUG_PATTERN.test(row.slug)
      ) {
        continue
      }
      // Strictly double-check live public visibility in TS (never leak draft,
      // in_review, changes_requested, pre-launch approved, suspended, or cancelled).
      if (row.status !== "live") continue
      if (!isPublicStatus(row.status) || !isPublicCampaignVisible(row, now)) continue
      if (!isNotExpired(row.ends_at, nowMs)) continue
      if (seenSlugs.has(row.slug)) continue
      if (!sanitizeRssText(row.title, 240)) continue

      seenSlugs.add(row.slug)
      const publishedAt = resolveCampaignPublishedAt(row, nowMs)
      const updatedMs = Date.parse(row.updated_at || publishedAt)
      const publishedMs = Date.parse(publishedAt)
      const candidateMs =
        !Number.isNaN(updatedMs) && !Number.isNaN(publishedMs)
          ? Math.max(updatedMs, publishedMs)
          : !Number.isNaN(updatedMs)
            ? updatedMs
            : !Number.isNaN(publishedMs)
              ? publishedMs
              : Number.NaN
      if (!Number.isNaN(candidateMs) && (latestBuildMs === null || candidateMs > latestBuildMs)) {
        latestBuildMs = candidateMs
      }

      items.push({
        slug: row.slug,
        title: row.title,
        summary: row.summary,
        type: row.type,
        goalAmount: row.goal_amount,
        publishedAt,
      })
    }

    const xml = includeBody
      ? buildCampaignsRssXml(items, siteOrigin(), latestBuildMs !== null ? new Date(latestBuildMs) : null)
      : null

    return new NextResponse(xml, {
      status: 200,
      headers: CAMPAIGNS_RSS_HEADERS,
    })
  } catch (error) {
    const { code, message } = (error ?? {}) as { code?: string; message?: string }
    console.error("campaigns rss feed failed", code, message)
    return new NextResponse(includeBody ? "Service Unavailable" : null, {
      status: 503,
      headers: RSS_ERROR_HEADERS,
    })
  }
}

/**
 * Public RSS 2.0 Syndication Feed for Live Campaigns
 * (`GET` / `HEAD /chien-dich/feed.xml`, Give v112E, DOS/Give#1517).
 *
 * Security & privacy invariants:
 * - Anonymous `dbAs()` only (zero `dbService()`, zero cookies/session reads).
 * - Queries at most 30 latest active public `live` campaigns (filtering expired
 *   `ends_at` in SQL and double-checking in TS via `isPublicStatus` &
 *   `isPublicCampaignVisible`; never leaks draft/pre-launch/suspended).
 * - Decree 13 masking & strict XML 1.0 escaping on every `<title>` and `<description>`.
 * - Returns `200 application/rss+xml; charset=utf-8`, public CDN cache
 *   (`max-age=300, s-maxage=300, stale-while-revalidate=600`), `nosniff`,
 *   `X-Robots-Tag: noindex, follow`, and zero `Set-Cookie`.
 * - Fails closed with `503` + `Cache-Control: no-store` on DB errors.
 */
export async function GET() {
  return handleCampaignsFeed(true)
}

export async function HEAD() {
  return handleCampaignsFeed(false)
}
