import { NextResponse } from "next/server"

import { siteOrigin } from "@/lib/auth/origin"
import {
  buildCampaignUpdatesRssXml,
  CAMPAIGN_UPDATES_RSS_ERROR_HEADERS,
  CAMPAIGN_UPDATES_RSS_HEADERS,
  isValidCampaignFeedSlug,
} from "@/lib/campaign-updates-feeds"
import { getCampaignBySlug, isPublicCampaignVisible, listViewerCampaignUpdates } from "@/lib/campaigns"
import { dbAs } from "@/lib/supabase"

export const dynamic = "force-dynamic"

function notFoundResponse(includeBody: boolean): NextResponse {
  return new NextResponse(includeBody ? "Not Found" : null, {
    status: 404,
    headers: CAMPAIGN_UPDATES_RSS_ERROR_HEADERS,
  })
}

async function handleCampaignUpdatesRssFeed(
  paramsPromise: Promise<{ slug: string }>,
  includeBody: boolean
): Promise<NextResponse> {
  const { slug: rawSlug } = await paramsPromise
  if (!isValidCampaignFeedSlug(rawSlug)) {
    return notFoundResponse(includeBody)
  }

  try {
    const db = dbAs()
    const campaign = await getCampaignBySlug(db, rawSlug)
    if (!campaign || !isPublicCampaignVisible(campaign)) {
      return notFoundResponse(includeBody)
    }

    const updates = await listViewerCampaignUpdates(db, campaign.id)
    const xml = includeBody
      ? buildCampaignUpdatesRssXml(
          {
            id: campaign.id,
            slug: campaign.slug,
            title: campaign.title,
            summary: campaign.summary,
            type: campaign.type,
          },
          updates,
          siteOrigin()
        )
      : null

    return new NextResponse(xml, {
      status: 200,
      headers: CAMPAIGN_UPDATES_RSS_HEADERS,
    })
  } catch (error) {
    const { code, message } = (error ?? {}) as { code?: string; message?: string }
    console.error("campaign updates rss feed failed", code, message)
    return new NextResponse(includeBody ? "Service Unavailable" : null, {
      status: 503,
      headers: CAMPAIGN_UPDATES_RSS_ERROR_HEADERS,
    })
  }
}

/**
 * Public Per-Campaign Updates RSS 2.0 Syndication Feed
 * (`GET` / `HEAD /chien-dich/[slug]/cap-nhat/feed.xml`, Give v138A, DOS/Give#1803).
 *
 * Security & privacy invariants:
 * - Anonymous `dbAs()` only (zero `dbService()`, zero cookies/session reads).
 * - Strictly validates `[slug]` via `isValidCampaignFeedSlug()` and public
 *   visibility via `isPublicCampaignVisible()`; malformed, unknown, or
 *   non-public slugs return true `404` with `Cache-Control: no-store` and zero
 *   `Set-Cookie`.
 * - Strictly excludes `backers`-only, locked, redacted, unpublished, or
 *   cross-campaign updates via `selectPublicUpdatesForFeed()`.
 * - Decree 13 masking & strict XML 1.0 escaping on every text field.
 * - Fail-closed `503` + `Cache-Control: no-store` on DB/RPC errors.
 */
export async function GET(_request: Request, context: { params: Promise<{ slug: string }> }) {
  return handleCampaignUpdatesRssFeed(context.params, true)
}

export async function HEAD(_request: Request, context: { params: Promise<{ slug: string }> }) {
  return handleCampaignUpdatesRssFeed(context.params, false)
}
