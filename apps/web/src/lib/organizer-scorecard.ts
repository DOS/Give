import { isPublicStatus, type CampaignStatus } from "./campaigns"
import type { MoneyTotals } from "./statement"

/**
 * Pure calculation helper for the Organizer Transparency Scorecard on
 * `/u/[handle]` (DOS/Give#359).
 *
 * Operates strictly on public data already fetched via anonymous `dbAs()`:
 * - Public organizer campaigns (`give.list_organizer_public_campaigns`)
 * - Public campaign ledger totals (`give.public_campaigns`)
 * - Published closing impact report IDs (`give.campaign_impact_reports` with
 *   `published_at IS NOT NULL`)
 *
 * Defense-in-depth: any non-public campaign status (including pre-launch
 * `approved`, `draft`, `in_review`, `changes_requested`, `suspended`, and
 * `cancelled`) and any extraneous totals/report IDs are excluded here so
 * private or pre-launch data can never leak into scorecard aggregates.
 */

export const COMPLETED_CAMPAIGN_STATUSES: readonly CampaignStatus[] = ["succeeded", "closed"]

/** Default per-request row cap of `give.list_organizer_public_campaigns`. */
export const ORGANIZER_SCORECARD_CAMPAIGN_LIMIT = 100

export interface ScorecardCampaignInput {
  id: string
  status: CampaignStatus
}

export type ScorecardMoneyTotals = Pick<
  MoneyTotals,
  "paid_amount" | "other_in_amount" | "disbursed_amount" | "unexplained_out_amount" | "unexplained_out_count"
> & {
  asset?: string | null
}

export interface ComputeOrganizerScorecardOptions {
  /** Set true when the underlying campaign query reached its page cap (e.g. 100 rows). */
  campaignLimitReached?: boolean
}

export interface OrganizerScorecard {
  /** Number of deduplicated public-status campaigns (`live`, `settling`, `succeeded`, `failed`, `closed`). */
  publicCampaignCount: number
  /** Number of currently running (`live`) public campaigns. */
  liveCampaignCount: number
  /** Number of completed (`closed`) or goal-reached (`succeeded`) public campaigns. */
  completedCampaignCount: number
  /**
   * Total bank-verified funds raised across public VND campaigns, excluding
   * non-donation inflows (`other_in_amount`) and uncollected pledges.
   */
  totalVerifiedRaisedVnd: number
  /** Total outgoing disbursements (non-refund, net of bank returns) across public VND campaigns. */
  totalDisbursedVnd: number
  /** Explained portion of `totalDisbursedVnd`, clamped per campaign. */
  totalExplainedOutVnd: number
  /** Total count of unexplained outgoing disbursement transactions across public VND campaigns. */
  totalUnexplainedOutCount: number
  /**
   * Whole-number percentage (0..100, floored) of public VND disbursements explained,
   * or `null` when `totalDisbursedVnd === 0` (never misleading `0%` or `NaN`).
   * Capped at 99 whenever any unexplained disbursement remains.
   */
  disbursementsExplainedPercent: number | null
  /** Number of public-status campaigns with a published closing impact report. */
  publishedImpactReportCount: number
  /** Number of public-status campaigns skipped from VND sums because their asset is not VND. */
  excludedNonVndCampaignCount: number
  /** True when the source campaign list hit its query cap and may omit older campaigns. */
  isTruncated: boolean
}

function safeNonNegative(value: number | null | undefined): number {
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : 0
}

function isVndAsset(asset: string | null | undefined): boolean {
  if (asset == null) return true
  return asset.trim().toUpperCase() === "VND"
}

export function isCompletedCampaignStatus(status: CampaignStatus): boolean {
  return COMPLETED_CAMPAIGN_STATUSES.includes(status)
}

/**
 * Computes deterministic public transparency aggregates for an organizer's
 * `/u/[handle]` profile scorecard.
 */
export function computeOrganizerScorecard(
  campaigns: readonly ScorecardCampaignInput[],
  totalsByCampaignId: ReadonlyMap<string, ScorecardMoneyTotals>,
  publishedImpactReportIds: ReadonlySet<string>,
  options: ComputeOrganizerScorecardOptions = {}
): OrganizerScorecard {
  const seenIds = new Set<string>()
  let publicCampaignCount = 0
  let liveCampaignCount = 0
  let completedCampaignCount = 0
  let totalVerifiedRaisedVnd = 0
  let totalDisbursedVnd = 0
  let totalExplainedOutVnd = 0
  let totalUnexplainedOutCount = 0
  let publishedImpactReportCount = 0
  let excludedNonVndCampaignCount = 0

  for (const campaign of campaigns) {
    if (!campaign.id || seenIds.has(campaign.id)) continue
    if (!isPublicStatus(campaign.status)) continue
    seenIds.add(campaign.id)

    publicCampaignCount += 1
    if (campaign.status === "live") liveCampaignCount += 1
    if (isCompletedCampaignStatus(campaign.status)) completedCampaignCount += 1
    if (publishedImpactReportIds.has(campaign.id)) publishedImpactReportCount += 1

    const totals = totalsByCampaignId.get(campaign.id)
    if (!totals) continue

    if (!isVndAsset(totals.asset)) {
      excludedNonVndCampaignCount += 1
      continue
    }

    const paid = safeNonNegative(totals.paid_amount)
    const otherIn = safeNonNegative(totals.other_in_amount)
    const verifiedRaised = Math.max(0, paid - otherIn)
    totalVerifiedRaisedVnd += verifiedRaised

    const disbursed = safeNonNegative(totals.disbursed_amount)
    const unexplainedAmount = safeNonNegative(totals.unexplained_out_amount)
    const unexplainedCount = Math.trunc(safeNonNegative(totals.unexplained_out_count))

    // Matches `explainedOutAmount` in statement.ts (clamped per campaign so an anomaly
    // on one campaign can never bleed into another campaign's explained total).
    const explained = Math.min(disbursed, Math.max(0, disbursed - unexplainedAmount))

    totalDisbursedVnd += disbursed
    totalExplainedOutVnd += explained
    totalUnexplainedOutCount += unexplainedCount
  }

  let disbursementsExplainedPercent: number | null = null
  if (totalDisbursedVnd > 0) {
    if (totalExplainedOutVnd >= totalDisbursedVnd && totalUnexplainedOutCount === 0) {
      disbursementsExplainedPercent = 100
    } else {
      const raw = Math.floor((totalExplainedOutVnd * 100) / totalDisbursedVnd)
      disbursementsExplainedPercent = Math.min(99, Math.max(0, raw))
    }
  }

  return {
    publicCampaignCount,
    liveCampaignCount,
    completedCampaignCount,
    totalVerifiedRaisedVnd,
    totalDisbursedVnd,
    totalExplainedOutVnd,
    totalUnexplainedOutCount,
    disbursementsExplainedPercent,
    publishedImpactReportCount,
    excludedNonVndCampaignCount,
    isTruncated: Boolean(options.campaignLimitReached),
  }
}

/**
 * Formats a concise, zero-PII Vietnamese transparency scorecard summary for
 * sharing an organizer's public `/u/[handle]` profile (`DOS/Give#799`).
 */
export function buildOrganizerProfileShareText(
  scorecard: Pick<OrganizerScorecard, "publicCampaignCount" | "disbursementsExplainedPercent">
): string {
  const count = Math.trunc(safeNonNegative(scorecard.publicCampaignCount))
  if (
    typeof scorecard.disbursementsExplainedPercent === "number" &&
    Number.isFinite(scorecard.disbursementsExplainedPercent)
  ) {
    const pct = Math.min(100, Math.max(0, Math.trunc(scorecard.disbursementsExplainedPercent)))
    return `${count} chiến dịch công khai · ${pct}% giải trình`
  }
  return `${count} chiến dịch công khai · Đối soát sao kê công khai trên Give`
}
