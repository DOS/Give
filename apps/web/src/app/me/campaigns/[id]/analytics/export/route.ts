import { NextResponse, type NextRequest } from "next/server"

import {
  AMBASSADOR_LEADERBOARD_MAX_LIMIT,
  listCampaignAmbassadorLeaderboard,
  type AmbassadorLeaderboardRow,
} from "@/lib/ambassadors"
import { getCampaignAnalytics } from "@/lib/analytics"
import {
  analyticsExportFilename,
  buildAnalyticsCsv,
  computeAmbassadorImpact,
  computeGoalPacing,
  parseStrictAnalyticsDays,
} from "@/lib/analytics-insights"
import { getSession } from "@/lib/auth/session"
import { getCampaignById, isPublicStatus } from "@/lib/campaigns"
import { giveErrorCode, type DbErrorLike } from "@/lib/errors"
import { isUuid } from "@/lib/ids"
import { getMoneyTotals, raisedAmount, type MoneyTotals } from "@/lib/statement"
import { dbAs } from "@/lib/supabase"
import { isSessionRejected } from "@/server/contributions"

export const dynamic = "force-dynamic"

const PRIVATE_NO_STORE_HEADERS = {
  "Cache-Control": "private, no-store",
  Vary: "Cookie",
  "Referrer-Policy": "no-referrer",
  "X-Content-Type-Options": "nosniff",
  "X-Robots-Tag": "noindex, nofollow",
}

function emptyStatus(status: number) {
  return new NextResponse(null, { status, headers: PRIVATE_NO_STORE_HEADERS })
}

/**
 * Authenticated, strictly owner-only CSV export of organizer campaign analytics
 * (daily traffic/conversion/VND metrics, referrer breakdown, goal-pacing summary,
 * and opt-in public ambassador attribution; DOS/Give#409).
 *
 * Security invariants:
 * - Requires an authenticated session (`getSession()`), returning 401 with private
 *   no-store headers before touching the database.
 * - Enforces DOS/Give#264 owner-only isolation (`campaign.organizer_id === session.user.id`)
 *   exclusively under `dbAs(session.accessToken)` (zero `dbService()`; co-organizer
 *   editors and non-owners receive 404).
 * - Strictly validates `?days=` against `[7, 30, 90]` (defaulting safely to `30`).
 * - Reads ambassador attribution strictly from opt-in `listCampaignAmbassadorLeaderboard`
 *   (zero donor or non-opted-in ambassador PII) and degrades fail-open on secondary lookups.
 * - Serializes with `buildCsv()` (UTF-8 BOM + RFC-4180 DDE formula neutralization).
 * - Applies `Cache-Control: private, no-store`, `Vary: Cookie`, `Referrer-Policy: no-referrer`,
 *   `X-Content-Type-Options: nosniff`, and `X-Robots-Tag: noindex, nofollow` to EVERY response.
 */
export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await getSession()
  if (!session) return emptyStatus(401)

  const { id } = await params
  if (!isUuid(id)) return emptyStatus(404)

  const days = parseStrictAnalyticsDays(request.nextUrl.searchParams.get("days"))

  try {
    const db = dbAs(session.accessToken)
    const campaign = await getCampaignById(db, id)
    if (!campaign || campaign.organizer_id !== session.user.id) {
      return emptyStatus(404)
    }

    const publicCampaign = isPublicStatus(campaign.status)
    const [analytics, totals, ambassadors] = await Promise.all([
      getCampaignAnalytics(db, campaign.id, days),
      publicCampaign
        ? getMoneyTotals(db, campaign.id).catch((): MoneyTotals | null => null)
        : Promise.resolve<MoneyTotals | null>(null),
      publicCampaign
        ? listCampaignAmbassadorLeaderboard(db, campaign.id, AMBASSADOR_LEADERBOARD_MAX_LIMIT).catch(
            (): AmbassadorLeaderboardRow[] => []
          )
        : Promise.resolve<AmbassadorLeaderboardRow[]>([]),
    ])

    const goalPacing = computeGoalPacing({ campaign, totals, analytics })
    const raisedVnd = totals ? raisedAmount(totals, campaign.type) : null
    const ambassadorImpact = computeAmbassadorImpact(ambassadors, raisedVnd)

    const csv = buildAnalyticsCsv({
      campaign: {
        title: campaign.title,
        slug: campaign.slug,
        type: campaign.type,
      },
      days,
      analytics,
      goalPacing,
      ambassadorImpact,
    })

    const filename = analyticsExportFilename(campaign.slug, days)

    return new NextResponse(csv, {
      status: 200,
      headers: {
        ...PRIVATE_NO_STORE_HEADERS,
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="${filename}"`,
      },
    })
  } catch (error) {
    const dbError = error as DbErrorLike | null
    if (giveErrorCode(dbError) === "GIVE_CAMPAIGN_NOT_FOUND" || dbError?.code === "P0002") {
      return emptyStatus(404)
    }
    if (isSessionRejected(error)) return emptyStatus(401)
    const rawCode = (error as { code?: unknown } | null)?.code
    const code = typeof rawCode === "string" && rawCode.length > 0 ? rawCode : "unknown"
    console.error("analytics export failed", code)
    return emptyStatus(503)
  }
}
