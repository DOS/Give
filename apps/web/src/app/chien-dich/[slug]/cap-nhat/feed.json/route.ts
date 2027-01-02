import { NextResponse } from "next/server"

import { siteOrigin } from "@/lib/auth/origin"
import {
  buildCampaignUpdatesJsonFeedJson,
  CAMPAIGN_UPDATES_JSON_FEED_ERROR_HEADERS,
  CAMPAIGN_UPDATES_JSON_FEED_HEADERS,
  isValidCampaignFeedSlug,
} from "@/lib/campaign-updates-feeds"
import { getCampaignBySlug, isPublicCampaignVisible, listViewerCampaignUpdates } from "@/lib/campaigns"
import { dbAs } from "@/lib/supabase"

export const dynamic = "force-dynamic"

function notFoundResponse(includeBody: boolean): NextResponse {
  return new NextResponse(includeBody ? JSON.stringify({ error: "Not Found" }) : null, {
    status: 404,
    headers: CAMPAIGN_UPDATES_JSON_FEED_ERROR_HEADERS,
  })
}

async function handleCampaignUpdatesJsonFeed(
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
    const body = includeBody
      ? buildCampaignUpdatesJsonFeedJson(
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

    return new NextResponse(body, {
      status: 200,
      headers: CAMPAIGN_UPDATES_JSON_FEED_HEADERS,
    })
  } catch (error) {
    const { code, message } = (error ?? {}) as { code?: string; message?: string }
    console.error("campaign updates json feed failed", code, message)
    return new NextResponse(includeBody ? JSON.stringify({ error: "Service Unavailable" }) : null, {
      status: 503,
      headers: CAMPAIGN_UPDATES_JSON_FEED_ERROR_HEADERS,
    })
  }
}

/**
 * Public Per-Campaign Updates JSON Feed 1.1 Endpoint
 * (`GET` / `HEAD /chien-dich/[slug]/cap-nhat/feed.json`, Give v138A, DOS/Give#1803).
 *
 * Security & privacy invariants:
 * - Anonymous `dbAs()` only (zero `dbService()`, zero cookies/session reads).
 * - Strictly validates `[slug]` via `isValidCampaignFeedSlug()` and public
 *   visibility via `isPublicCampaignVisible()`; malformed, unknown, or
 *   non-public slugs return true `404` with `Cache-Control: no-store` and zero
 *   `Set-Cookie`.
 * - Strictly excludes `backers`-only, locked, redacted, unpublished, or
 *   cross-campaign updates via `selectPublicUpdatesForFeed()`.
 * - Decree 13 masking & `GV...` receipt-code scrubbing on every text field.
 * - Fail-closed `503` + `Cache-Control: no-store` on DB/RPC errors.
 */
export async function GET(_request: Request, context: { params: Promise<{ slug: string }> }) {
  return handleCampaignUpdatesJsonFeed(context.params, true)
}

export async function HEAD(_request: Request, context: { params: Promise<{ slug: string }> }) {
  return handleCampaignUpdatesJsonFeed(context.params, false)
}
