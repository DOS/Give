import { NextResponse, type NextRequest } from "next/server"

import { getSession } from "@/lib/auth/session"
import { getCampaignById } from "@/lib/campaigns"
import { buildCsv, csvFilenameSlug } from "@/lib/csv"
import {
  canUpdateFulfillment,
  listFulfillmentPledgesKeyset,
  parseFulfillmentFilters,
  type FulfillmentPledge,
} from "@/lib/fulfillment"
import { isUuid } from "@/lib/ids"
import { listCampaignTiers } from "@/lib/reward-tiers"
import { dbAs } from "@/lib/supabase"
import {
  buildFulfillmentCsvRows,
  getCampaignSurvey,
  listCampaignSurveyResponses,
  SURVEY_EXPORT_BATCH_SIZE,
  SURVEY_EXPORT_MAX_ROWS,
  type PledgeSurveyResponse,
} from "@/lib/surveys"
import { isSessionRejected } from "@/server/contributions"

export const dynamic = "force-dynamic"

const PRIVATE_NO_STORE_HEADERS = {
  "Cache-Control": "private, no-store",
  "Referrer-Policy": "no-referrer",
  "X-Robots-Tag": "noindex, nofollow",
  "X-Content-Type-Options": "nosniff",
}

function emptyStatus(status: number) {
  return new NextResponse(null, { status, headers: PRIVATE_NO_STORE_HEADERS })
}

/**
 * Authenticated, owner-only CSV export of paid backer fulfillment records
 * combined with published survey responses (DOS/Give#339).
 *
 * Security invariants:
 * - Strictly enforces DOS/Give#264 owner-only boundary (`campaign.organizer_id === session.user.id`).
 *   Co-organizer editors and other users receive 404.
 * - Reads exclusively through `dbAs(session.accessToken)` under RLS with explicit
 *   column lists (never `*`, never `user_id`, never `dbService()`).
 * - Uses deterministic `(created_at ASC, id ASC)` keyset pagination with `limit + 1`
 *   lookahead so concurrent status updates never skip rows and `X-Export-Truncated`
 *   is exact.
 * - Neutralizes CSV formula injection via `buildCsv()` (UTF-8 BOM + RFC-4180).
 * - Every response (200 and error statuses) carries `Cache-Control: private, no-store`,
 *   `Referrer-Policy: no-referrer`, `X-Robots-Tag: noindex, nofollow`, and
 *   `X-Content-Type-Options: nosniff` because the export contains backer PII.
 */
export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await getSession()
  if (!session) return emptyStatus(401)

  const { id } = await params
  if (!isUuid(id)) return emptyStatus(404)

  const filters = parseFulfillmentFilters({
    tier: request.nextUrl.searchParams.get("tier") ?? undefined,
    status: request.nextUrl.searchParams.get("status") ?? undefined,
  })

  try {
    const db = dbAs(session.accessToken)
    const campaign = await getCampaignById(db, id)
    if (!campaign || campaign.organizer_id !== session.user.id || campaign.type !== "back") {
      return emptyStatus(404)
    }
    if (!canUpdateFulfillment(campaign)) {
      return emptyStatus(409)
    }

    const initialBatchLimit = Math.min(SURVEY_EXPORT_BATCH_SIZE, SURVEY_EXPORT_MAX_ROWS)
    const [tiers, survey, firstBatch] = await Promise.all([
      listCampaignTiers(db, campaign.id),
      getCampaignSurvey(db, campaign.id),
      listFulfillmentPledgesKeyset(
        db,
        campaign.id,
        { tier: filters.tier, status: filters.status },
        null,
        initialBatchLimit
      ),
    ])

    const pledges: FulfillmentPledge[] = []
    const seenIds = new Set<string>()
    const appendUnique = (items: readonly FulfillmentPledge[]) => {
      for (const item of items) {
        if (!seenIds.has(item.id)) {
          seenIds.add(item.id)
          pledges.push(item)
        }
      }
    }

    appendUnique(firstBatch.pledges)
    let cursor = firstBatch.nextCursor
    let hasMore = firstBatch.hasMore
    const maxBatches = Math.ceil(SURVEY_EXPORT_MAX_ROWS / SURVEY_EXPORT_BATCH_SIZE) + 5
    let batches = 1

    while (hasMore && cursor && pledges.length < SURVEY_EXPORT_MAX_ROWS && batches < maxBatches) {
      const remaining = SURVEY_EXPORT_MAX_ROWS - pledges.length
      const batchLimit = Math.min(SURVEY_EXPORT_BATCH_SIZE, remaining)
      const prevCursor = cursor
      const batch = await listFulfillmentPledgesKeyset(
        db,
        campaign.id,
        { tier: filters.tier, status: filters.status },
        cursor,
        batchLimit
      )
      batches += 1
      const before = pledges.length
      appendUnique(batch.pledges)
      hasMore = batch.hasMore
      cursor = batch.nextCursor
      if (
        pledges.length === before ||
        (cursor && cursor.created_at === prevCursor.created_at && cursor.id === prevCursor.id)
      ) {
        break
      }
    }

    const truncated = pledges.length > SURVEY_EXPORT_MAX_ROWS || hasMore
    const exportedPledges = pledges.slice(0, SURVEY_EXPORT_MAX_ROWS)

    const responsesByContributionId =
      survey?.published_at && exportedPledges.length > 0
        ? await listCampaignSurveyResponses(
            db,
            campaign.id,
            exportedPledges.map((p) => p.id)
          )
        : new Map<string, PledgeSurveyResponse>()

    const tierTitle = new Map(tiers.map((t) => [t.id, t.title]))
    const rows = buildFulfillmentCsvRows({
      pledges: exportedPledges,
      tierTitle,
      survey,
      responsesByContributionId,
    })
    const csv = buildCsv(rows)

    const safeSlug = csvFilenameSlug(campaign.slug, "giao-qua")
    const headers: Record<string, string> = {
      ...PRIVATE_NO_STORE_HEADERS,
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="giao-qua-${safeSlug}.csv"`,
    }
    if (truncated) {
      headers["X-Export-Truncated"] = "true"
    }

    return new NextResponse(csv, { status: 200, headers })
  } catch (error) {
    if (isSessionRejected(error)) return emptyStatus(401)
    const rawCode = (error as { code?: unknown } | null)?.code
    const code = typeof rawCode === "string" && rawCode.length > 0 ? rawCode : "unknown"
    console.error("fulfillment export failed", code)
    return emptyStatus(503)
  }
}
