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

const LIVE_CAMPAIGN_FEED_COLUMNS =
  "id, slug, type, title, summary, goal_amount, status, prelaunch_public, starts_at, approved_at, ends_at, payments_stopped_at, created_at, updated_at"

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

function resolveCampaignPublishedAt(row: LiveCampaignRssRow, nowMs: number): string {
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

async function handleCampaignsFeed(includeBody: boolean): Promise<NextResponse> {
  try {
    const now = new Date()
    const nowMs = now.getTime()
    const nowIso = now.toISOString()

    const db = dbAs()
    // Campaigns go live at `max(starts_at, approved_at)`: scheduled campaigns
    // open at `starts_at`, while immediate-on-approval (`starts_at IS NULL`) and
    // late-approved (`starts_at < approved_at`) campaigns go live at `approved_at`.
    // Running two capped queries (top 30 by `starts_at`, top 30 by `approved_at`)
    // and merging in TS guarantees no launch path can starve another out of the 30 latest.
    const [datedRes, approvedRes] = await Promise.all([
      db
        .from("campaigns")
        .select(LIVE_CAMPAIGN_FEED_COLUMNS)
        .eq("status", "live")
        .is("payments_stopped_at", null)
        .not("starts_at", "is", null)
        .lte("starts_at", nowIso)
        .or(`ends_at.is.null,ends_at.gt.${nowIso}`)
        .order("starts_at", { ascending: false })
        .order("id", { ascending: true })
        .limit(CAMPAIGNS_RSS_LIMIT),
      db
        .from("campaigns")
        .select(LIVE_CAMPAIGN_FEED_COLUMNS)
        .eq("status", "live")
        .is("payments_stopped_at", null)
        .or(`ends_at.is.null,ends_at.gt.${nowIso}`)
        .or(`starts_at.is.null,starts_at.lte.${nowIso}`)
        .order("approved_at", { ascending: false, nullsFirst: false })
        .order("created_at", { ascending: false })
        .order("id", { ascending: true })
        .limit(CAMPAIGNS_RSS_LIMIT),
    ])

    if (datedRes.error) throw datedRes.error
    if (approvedRes.error) throw approvedRes.error

    const combinedRows = [
      ...((datedRes.data ?? []) as LiveCampaignRssRow[]),
      ...((approvedRes.data ?? []) as LiveCampaignRssRow[]),
    ]

    const seenSlugs = new Set<string>()
    const candidates: Array<{
      id: string
      publishedMs: number
      updatedMs: number
      item: CampaignRssInput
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
      // Strictly double-check live public visibility and payment-stop flag in TS (never leak
      // draft, in_review, changes_requested, pre-launch approved, suspended, cancelled, or stopped).
      if (row.status !== "live") continue
      if (row.payments_stopped_at != null) continue
      if (!isPublicStatus(row.status) || !isPublicCampaignVisible(row, now)) continue
      if (!isStarted(row.starts_at, nowMs)) continue
      if (!isNotExpired(row.ends_at, nowMs)) continue
      if (seenSlugs.has(row.slug)) continue
      if (!sanitizeRssText(row.title, 240)) continue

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
        },
      })
    }

    candidates.sort((a, b) => b.publishedMs - a.publishedMs || a.id.localeCompare(b.id))
    const selected = candidates.slice(0, CAMPAIGNS_RSS_LIMIT)

    let latestBuildMs: number | null = null
    for (const entry of selected) {
      const candidateMs = Math.max(entry.updatedMs, entry.publishedMs)
      if (candidateMs > 0 && (latestBuildMs === null || candidateMs > latestBuildMs)) {
        latestBuildMs = candidateMs
      }
    }

    const xml = includeBody
      ? buildCampaignsRssXml(
          selected.map((entry) => entry.item),
          siteOrigin(),
          latestBuildMs !== null ? new Date(latestBuildMs) : null
        )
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
 * - Queries at most 30 latest active public `live` campaigns across both
 *   scheduled (`starts_at`) and immediate-on-approval (`starts_at IS NULL`,
 *   dated by `approved_at`) launch paths, filtering expired `ends_at` in SQL
 *   and double-checking in TS via `isPublicStatus` & `isPublicCampaignVisible`.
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
