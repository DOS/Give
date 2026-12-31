import { NextResponse } from "next/server"

import { siteOrigin } from "@/lib/auth/origin"
import { isPublicCampaignVisible, isPublicStatus, type CampaignStatus, type CampaignType } from "@/lib/campaigns"
import {
  buildCampaignsJsonFeedJson,
  CAMPAIGNS_JSON_FEED_HEADERS,
  CAMPAIGNS_JSON_FEED_LIMIT,
  JSON_FEED_ERROR_HEADERS,
  type CampaignJsonFeedInput,
} from "@/lib/json-feed"
import { sanitizeRssText } from "@/lib/rss-feed"
import { SLUG_PATTERN } from "@/lib/slug"
import { dbAs } from "@/lib/supabase"

export const dynamic = "force-dynamic"

const LIVE_CAMPAIGN_FEED_COLUMNS =
  "id, slug, type, title, summary, goal_amount, status, prelaunch_public, starts_at, approved_at, ends_at, payments_stopped_at, created_at, updated_at"

interface LiveCampaignFeedRow {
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

function resolveCampaignPublishedAt(row: LiveCampaignFeedRow, nowMs: number): string {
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

async function handleCampaignsJsonFeed(includeBody: boolean): Promise<NextResponse> {
  try {
    const now = new Date()
    const nowMs = now.getTime()
    const nowIso = now.toISOString()

    const db = dbAs()
    // Campaigns go live at `max(starts_at, approved_at)`: scheduled campaigns
    // open at `starts_at`, while immediate-on-approval (`starts_at IS NULL`) and
    // late-approved (`starts_at < approved_at`) campaigns go live at `approved_at`.
    // Two capped queries merged in TS guarantee no launch path can starve another.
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
        .limit(CAMPAIGNS_JSON_FEED_LIMIT),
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
        .limit(CAMPAIGNS_JSON_FEED_LIMIT),
    ])

    if (datedRes.error) throw datedRes.error
    if (approvedRes.error) throw approvedRes.error

    const combinedRows = [
      ...((datedRes.data ?? []) as LiveCampaignFeedRow[]),
      ...((approvedRes.data ?? []) as LiveCampaignFeedRow[]),
    ]

    const seenSlugs = new Set<string>()
    const candidates: Array<{
      id: string
      publishedMs: number
      item: CampaignJsonFeedInput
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
      if (typeof row.title !== "string" || !sanitizeRssText(row.title, 240)) continue

      seenSlugs.add(row.slug)
      const publishedAt = resolveCampaignPublishedAt(row, nowMs)
      const publishedMs = Date.parse(publishedAt)

      candidates.push({
        id: row.id,
        publishedMs: Number.isNaN(publishedMs) ? 0 : publishedMs,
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
    const selected = candidates.slice(0, CAMPAIGNS_JSON_FEED_LIMIT)

    const body = includeBody
      ? buildCampaignsJsonFeedJson(
          selected.map((entry) => entry.item),
          siteOrigin()
        )
      : null

    return new NextResponse(body, {
      status: 200,
      headers: CAMPAIGNS_JSON_FEED_HEADERS,
    })
  } catch (error) {
    const { code, message } = (error ?? {}) as { code?: string; message?: string }
    console.error("campaigns json feed failed", code, message)
    return new NextResponse(includeBody ? JSON.stringify({ error: "Service Unavailable" }) : null, {
      status: 503,
      headers: JSON_FEED_ERROR_HEADERS,
    })
  }
}

/**
 * Public JSON Feed 1.1 Endpoint for Live Campaigns
 * (`GET` / `HEAD /chien-dich/feed.json`, Give v116D, DOS/Give#1558).
 *
 * Security & privacy invariants:
 * - Anonymous `dbAs()` only (zero `dbService()`, zero cookies/session reads).
 * - Queries at most 30 latest active public `live` campaigns across both
 *   scheduled (`starts_at`) and immediate-on-approval (`starts_at IS NULL`,
 *   dated by `approved_at`) launch paths, filtering expired `ends_at` in SQL
 *   and double-checking in TS via `isPublicStatus` & `isPublicCampaignVisible`.
 * - Decree 13 masking & `GV...` receipt-code scrubbing on every text field.
 * - Returns `200 application/feed+json; charset=utf-8`, public CDN cache
 *   (`max-age=300, s-maxage=300, stale-while-revalidate=600`), `nosniff`,
 *   `X-Robots-Tag: noindex, follow`, and zero `Set-Cookie`.
 * - Fails closed with `503` + `Cache-Control: no-store` on DB errors.
 */
export async function GET() {
  return handleCampaignsJsonFeed(true)
}

export async function HEAD() {
  return handleCampaignsJsonFeed(false)
}
