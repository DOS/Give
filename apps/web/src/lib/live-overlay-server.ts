import { getCampaignBySlug, isPublicStatus, type Db, type DisplayOptions } from "./campaigns"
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

function isVndAsset(asset: string | null | undefined): boolean {
  return (asset ?? "VND").trim().toUpperCase() === "VND"
}

/**
 * Loads the Decree 13 zero-PII `LiveOverlayPayload` for a public-status VND
 * campaign using strictly anonymous `dbAs()`. Returns `null` for invalid,
 * unknown, private, pre-launch (`approved`), or non-VND campaigns.
 */
export async function loadLiveOverlayPayload(
  db: Db,
  slug: string,
  now = new Date()
): Promise<LiveOverlayPayload | null> {
  if (!isValidLiveOverlaySlug(slug)) return null

  const campaign = await getCampaignBySlug(db, slug)
  if (!campaign || !isPublicStatus(campaign.status) || !isVndAsset(campaign.asset)) return null

  const isGive = campaign.type === "give"
  const [totals, donationsResult, sponsorMatches] = await Promise.all([
    getMoneyTotals(db, campaign.id),
    db
      .from("public_statement")
      .select(LIVE_OVERLAY_STATEMENT_COLUMNS)
      .eq("campaign_id", campaign.id)
      .eq("direction", "in")
      .eq("matched", true)
      .eq("asset", "VND")
      .is("in_explanation", null)
      .is("own_transfer_label", null)
      .is("return_of", null)
      .order("booked_at", { ascending: false })
      .order("id", { ascending: false })
      .limit(LIVE_OVERLAY_QUERY_LIMIT),
    isGive
      ? listPublicCampaignSponsorMatches(db, campaign.id).catch(() => [] as PublicCampaignSponsorMatch[])
      : Promise.resolve([] as PublicCampaignSponsorMatch[]),
  ])

  if (!totals || !isVndAsset(totals.asset)) return null
  if (donationsResult.error) throw donationsResult.error

  const displayOptions: Partial<DisplayOptions> = campaign.display_options ?? {}
  const showProgressBar = displayOptions.progress_bar !== false
  const showBackersCount = displayOptions.backers_count !== false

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
    acceptingDonations: canSupportNow,
    showProgressBar,
    showBackersCount,
    totalRaisedVnd: raisedAmount(totals, campaign.type),
    goalAmountVnd: campaign.goal_amount,
    donorCount: showBackersCount ? (isGive ? totals.supporters_count : totals.backers_count) : null,
    matchingActive: activeMatch !== null,
    matchingRatioLabel: activeMatch ? formatSponsorMatchRatio(activeMatch.ratio_num, activeMatch.ratio_den) : null,
    updatedAt: now,
    recentDonationRows: (donationsResult.data ?? []) as unknown as LiveOverlayStatementRowInput[],
  })
}
