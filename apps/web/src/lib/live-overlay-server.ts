import { getCampaignBySlug, isPublicStatus, type Db } from "./campaigns"
import { daysLeft } from "./format"
import {
  buildLiveOverlayPayload,
  isValidLiveOverlaySlug,
  LIVE_OVERLAY_QUERY_LIMIT,
  type LiveOverlayPayload,
  type LiveOverlayStatementRowInput,
} from "./live-overlay"
import {
  formatSponsorMatchRatio,
  isSponsorMatchOpen,
  listPublicCampaignSponsorMatches,
  type PublicCampaignSponsorMatch,
} from "./sponsor-matching"
import { getMoneyTotals, raisedAmount } from "./statement"

/**
 * Minimal, strictly zero-PII column selection on `give.public_statement` for
 * the OBS livestream overlay. Deliberately omits `counterparty_name`,
 * `counterparty_account_masked`, `purpose`, `recipient`, and `description`.
 */
const LIVE_OVERLAY_STATEMENT_COLUMNS =
  "id, direction, asset, amount, booked_at, booked_date_only, matched, " +
  "donor_name, donor_anonymous, in_explanation, own_transfer_label, return_of"

/**
 * Loads the Decree 13 zero-PII `LiveOverlayPayload` for a public-status
 * campaign using strictly anonymous `dbAs()`. Returns `null` for invalid,
 * unknown, private, or pre-launch (`approved`) campaigns.
 */
export async function loadLiveOverlayPayload(
  db: Db,
  slug: string,
  now = new Date()
): Promise<LiveOverlayPayload | null> {
  if (!isValidLiveOverlaySlug(slug)) return null

  const campaign = await getCampaignBySlug(db, slug)
  if (!campaign || !isPublicStatus(campaign.status)) return null

  const isGive = campaign.type === "give"
  const [totals, donationsResult, sponsorMatches] = await Promise.all([
    getMoneyTotals(db, campaign.id),
    db
      .from("public_statement")
      .select(LIVE_OVERLAY_STATEMENT_COLUMNS)
      .eq("campaign_id", campaign.id)
      .eq("direction", "in")
      .eq("matched", true)
      .order("booked_at", { ascending: false })
      .order("id", { ascending: false })
      .limit(LIVE_OVERLAY_QUERY_LIMIT),
    isGive
      ? listPublicCampaignSponsorMatches(db, campaign.id).catch(() => [] as PublicCampaignSponsorMatch[])
      : Promise.resolve([] as PublicCampaignSponsorMatch[]),
  ])

  if (!totals) return null
  if (donationsResult.error) throw donationsResult.error

  const days = daysLeft(campaign.ends_at, now)
  const notStarted =
    campaign.starts_at !== null &&
    !Number.isNaN(Date.parse(campaign.starts_at)) &&
    Date.parse(campaign.starts_at) > now.getTime()
  const expired = days !== null && days <= 0
  const canSupportNow = campaign.status === "live" && !expired && !notStarted && totals.payments_stopped_at == null

  const activeMatch =
    isGive && canSupportNow ? (sponsorMatches.find((match) => isSponsorMatchOpen(match, now)) ?? null) : null

  return buildLiveOverlayPayload({
    slug: campaign.slug,
    title: campaign.title,
    type: campaign.type,
    status: campaign.status,
    asset: totals.asset,
    totalRaisedVnd: raisedAmount(totals, campaign.type),
    goalAmountVnd: campaign.goal_amount,
    donorCount: isGive ? totals.supporters_count : totals.backers_count,
    matchingActive: activeMatch !== null,
    matchingRatioLabel: activeMatch ? formatSponsorMatchRatio(activeMatch.ratio_num, activeMatch.ratio_den) : null,
    updatedAt: now,
    recentDonationRows: (donationsResult.data ?? []) as unknown as LiveOverlayStatementRowInput[],
  })
}
