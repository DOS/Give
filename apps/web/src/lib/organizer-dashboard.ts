import { isPublicStatus, type CampaignStatus, type Db } from "./campaigns"
import type { WorkspaceCampaign } from "./campaign-members"
import { formatVnd, progressPercent } from "./format"
import { canUpdateFulfillment } from "./fulfillment"
import { isCompletedCampaignStatus } from "./organizer-scorecard"
import { listMoneyTotals, raisedAmount, type MoneyTotals } from "./statement"
import { listPublishedImpactReportCampaignIds } from "./transparency"

/**
 * Organizer Action Center data layer for `/quan-ly/chien-dich` (DOS/Give#378).
 *
 * Security & resilience invariants:
 * - Strictly caller-authenticated `dbAs(session.accessToken)` reads only (zero `dbService()`).
 * - Strict `#264` owner-only isolation: co-organizer editors (`role === 'editor'`)
 *   NEVER trigger owner-only financial/fulfillment queries (`bank_transactions`,
 *   `contributions`) and NEVER receive `/disbursements`, `/unmatched`, or
 *   `/fulfillment` action items or counts.
 * - Fail-isolated loaders (`Promise.allSettled`): if any secondary lookup fails,
 *   the affected metric degrades cleanly (`null` / `false`) without crashing
 *   `/quan-ly/chien-dich` or raising false-positive action alerts.
 */

const QUERY_CHUNK_SIZE = 100
const FULFILLMENT_CONCURRENCY = 10

const UNMATCHED_COUNT_EMBEDS =
  "transaction_matches(bank_transaction_id), own_in:own_account_transfers!in_transaction_id(id), " +
  "returned_transfers!bank_transaction_id(bank_transaction_id)"

const UNMATCHED_OPEN_SELECT = `campaign_id, ${UNMATCHED_COUNT_EMBEDS}, inbound_explanations(bank_transaction_id)`
const UNMATCHED_RETURNED_SELECT =
  `campaign_id, ${UNMATCHED_COUNT_EMBEDS}, ` +
  "explanation:inbound_explanations!inner(returned:inbound_explanation_returns!inner(returned_at))"

/**
 * Paid reward pledges that still need creator action before handoff to carrier
 * (`null` unreported, `pending`, `in_progress`, or `issue`; excludes `shipped`
 * and `delivered`, matching `isSurveyFulfillmentLocked` in `lib/surveys.ts`).
 */
export const PENDING_FULFILLMENT_OR_FILTER =
  "fulfillment_status.is.null,fulfillment_status.in.(pending,in_progress,issue)"

export type OrganizerActionKind =
  "unexplained_disbursements" | "unmatched_transfers" | "refund_owed" | "fulfillment" | "impact_report"

export interface OrganizerActionItem {
  kind: OrganizerActionKind
  label: string
  href: string
  tone: "warning" | "primary"
}

export type DashboardCampaignInput = Pick<WorkspaceCampaign, "id" | "type" | "status" | "goal_amount" | "role">

export interface CampaignHealth {
  campaignId: string
  /** Live raised VND (`raisedAmount`), or null when non-public or totals unavailable. */
  raisedAmount: number | null
  /** Whole-number progress percent (0..100, floored), or null when non-public or totals unavailable. */
  progressPercent: number | null
  /** Owner-only: unexplained outgoing disbursement count (0 for editors or when unavailable). */
  unexplainedOutCount: number
  /** Owner-only: refund owed amount in VND (0 for editors or when unavailable). */
  refundOwedAmount: number
  /** Owner-only: unmatched incoming transfer count, or null for editors / non-applicable / unavailable. */
  unmatchedCount: number | null
  /** Owner-only: pending reward fulfillment pledge count on succeeded back campaigns, or null otherwise. */
  pendingFulfillmentCount: number | null
  /**
   * True only when a `closed` or `succeeded` campaign was confirmed (via a successful lookup)
   * to have no published closing impact report.
   */
  missingImpactReport: boolean
  /** Ordered 1-click pending actions for this campaign row. */
  actions: OrganizerActionItem[]
}

export interface OrganizerDashboardSummary {
  campaignsNeedingActionCount: number
  totalActionCount: number
  totalUnexplainedOutCount: number
  totalUnmatchedCount: number
  totalRefundOwedVnd: number
  totalPendingFulfillmentCount: number
  missingImpactReportCount: number
}

export interface OrganizerDashboard {
  byCampaignId: Map<string, CampaignHealth>
  summary: OrganizerDashboardSummary
}

export interface ComputeOrganizerDashboardSignals {
  /** `null` when `listMoneyTotals` failed (degrades progress & disbursement metrics cleanly). */
  totalsByCampaignId: ReadonlyMap<string, MoneyTotals> | null
  /** `null` when `listPublishedImpactReportCampaignIds` failed (prevents false "missing report" alerts). */
  publishedImpactReportIds: ReadonlySet<string> | null
  /** `null` when the unmatched transfer lookup failed (or was skipped). */
  unmatchedCountsByCampaignId: ReadonlyMap<string, number> | null
  /** Per-campaign map of succeeded `back` pending fulfillment counts (`null` or missing key = unavailable). */
  pendingFulfillmentByCampaignId: ReadonlyMap<string, number> | null
}

function safeNonNegativeInt(value: number | null | undefined): number {
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? Math.trunc(value) : 0
}

function safeNonNegativeAmount(value: number | null | undefined): number {
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : 0
}

function isVndAsset(asset: string | null | undefined): boolean {
  if (asset == null) return true
  return asset.trim().toUpperCase() === "VND"
}

function logDashboardLoaderFailure(loader: string, reason: unknown): void {
  const detail =
    reason && typeof reason === "object"
      ? {
          code: "code" in reason ? (reason as { code?: unknown }).code : undefined,
          message: "message" in reason ? (reason as { message?: unknown }).message : undefined,
        }
      : String(reason)
  console.warn(`organizer-dashboard: ${loader} failed`, detail)
}

function isUnmatchedEligible(campaign: Pick<DashboardCampaignInput, "role" | "status">): boolean {
  // Draft campaigns never have attributed bank transactions; editors never see money reconciliation (#264).
  return campaign.role === "owner" && campaign.status !== "draft"
}

function isFulfillmentEligible(campaign: Pick<DashboardCampaignInput, "role" | "type" | "status">): boolean {
  return campaign.role === "owner" && canUpdateFulfillment(campaign)
}

function needsImpactReportCheck(status: CampaignStatus): boolean {
  return isCompletedCampaignStatus(status)
}

/**
 * Pure computation of per-campaign health and workspace-wide pending action
 * summary for `/quan-ly/chien-dich`. Enforces `#264` owner-only isolation in depth
 * even if a caller accidentally supplies extra map entries for an editor row.
 */
export function computeOrganizerDashboard(
  campaigns: readonly DashboardCampaignInput[],
  signals: ComputeOrganizerDashboardSignals
): OrganizerDashboard {
  const byCampaignId = new Map<string, CampaignHealth>()

  let campaignsNeedingActionCount = 0
  let totalActionCount = 0
  let totalUnexplainedOutCount = 0
  let totalUnmatchedCount = 0
  let totalRefundOwedVnd = 0
  let totalPendingFulfillmentCount = 0
  let missingImpactReportCount = 0

  for (const campaign of campaigns) {
    if (!campaign.id || byCampaignId.has(campaign.id)) continue

    const isOwner = campaign.role === "owner"
    const isPublic = isPublicStatus(campaign.status)
    const totals = isPublic ? (signals.totalsByCampaignId?.get(campaign.id) ?? null) : null
    const vndTotals = totals && isVndAsset(totals.asset) ? totals : null

    const raised = vndTotals ? safeNonNegativeAmount(raisedAmount(vndTotals, campaign.type)) : null
    const percent = raised !== null ? progressPercent(raised, campaign.goal_amount) : null

    // Strict #264 owner-only isolation: editors never receive financial or fulfillment counts/links.
    const unexplainedOutCount = isOwner && totals ? safeNonNegativeInt(totals.unexplained_out_count) : 0
    const refundOwedAmount = isOwner && vndTotals ? safeNonNegativeAmount(vndTotals.refund_owed_amount) : 0

    const rawUnmatched =
      isUnmatchedEligible(campaign) && signals.unmatchedCountsByCampaignId?.has(campaign.id)
        ? safeNonNegativeInt(signals.unmatchedCountsByCampaignId.get(campaign.id))
        : null

    const rawFulfillment =
      isFulfillmentEligible(campaign) && signals.pendingFulfillmentByCampaignId?.has(campaign.id)
        ? safeNonNegativeInt(signals.pendingFulfillmentByCampaignId.get(campaign.id))
        : null

    // Both owners and accepted co-organizer editors may publish closing impact reports (#264 narrative scope).
    // Only flag missing when the lookup actually succeeded (`publishedImpactReportIds !== null`).
    const missingImpactReport =
      needsImpactReportCheck(campaign.status) &&
      signals.publishedImpactReportIds !== null &&
      !signals.publishedImpactReportIds.has(campaign.id)

    const actions: OrganizerActionItem[] = []

    if (isOwner && unexplainedOutCount > 0) {
      actions.push({
        kind: "unexplained_disbursements",
        label: `Giải trình ${unexplainedOutCount} khoản chi`,
        href: `/quan-ly/chien-dich/${campaign.id}/giai-ngan`,
        tone: "warning",
      })
    }

    if (isOwner && rawUnmatched !== null && rawUnmatched > 0) {
      actions.push({
        kind: "unmatched_transfers",
        label: `Khớp ${rawUnmatched} giao dịch`,
        href: `/quan-ly/chien-dich/${campaign.id}/chua-khop`,
        tone: "warning",
      })
    }

    if (isOwner && refundOwedAmount > 0) {
      actions.push({
        kind: "refund_owed",
        label: `Hoàn tiền còn nợ ${formatVnd(refundOwedAmount)}`,
        href: `/quan-ly/chien-dich/${campaign.id}/giai-ngan`,
        tone: "warning",
      })
    }

    if (isOwner && rawFulfillment !== null && rawFulfillment > 0) {
      actions.push({
        kind: "fulfillment",
        label: `Cập nhật giao quà (${rawFulfillment})`,
        href: `/quan-ly/chien-dich/${campaign.id}/giao-qua`,
        tone: "primary",
      })
    }

    if (missingImpactReport) {
      actions.push({
        kind: "impact_report",
        label: "Viết báo cáo tổng kết",
        href: `/quan-ly/chien-dich/${campaign.id}#impact-report`,
        tone: "primary",
      })
    }

    if (actions.length > 0) {
      campaignsNeedingActionCount += 1
      totalActionCount += actions.length
    }
    totalUnexplainedOutCount += unexplainedOutCount
    if (rawUnmatched !== null) totalUnmatchedCount += rawUnmatched
    totalRefundOwedVnd += refundOwedAmount
    if (rawFulfillment !== null) totalPendingFulfillmentCount += rawFulfillment
    if (missingImpactReport) missingImpactReportCount += 1

    byCampaignId.set(campaign.id, {
      campaignId: campaign.id,
      raisedAmount: raised,
      progressPercent: percent,
      unexplainedOutCount,
      refundOwedAmount,
      unmatchedCount: rawUnmatched,
      pendingFulfillmentCount: rawFulfillment,
      missingImpactReport,
      actions,
    })
  }

  return {
    byCampaignId,
    summary: {
      campaignsNeedingActionCount,
      totalActionCount,
      totalUnexplainedOutCount,
      totalUnmatchedCount,
      totalRefundOwedVnd,
      totalPendingFulfillmentCount,
      missingImpactReportCount,
    },
  }
}

/** Concise Vietnamese summary phrases for the Action Center callout on `/quan-ly/chien-dich`. */
export function dashboardSummaryParts(summary: OrganizerDashboardSummary): string[] {
  const parts: string[] = []
  if (summary.totalUnexplainedOutCount > 0) {
    parts.push(`${summary.totalUnexplainedOutCount} khoản chi chưa giải trình`)
  }
  if (summary.totalUnmatchedCount > 0) {
    parts.push(`${summary.totalUnmatchedCount} giao dịch chưa khớp`)
  }
  if (summary.totalRefundOwedVnd > 0) {
    parts.push(`${formatVnd(summary.totalRefundOwedVnd)} hoàn tiền còn nợ`)
  }
  if (summary.totalPendingFulfillmentCount > 0) {
    parts.push(`${summary.totalPendingFulfillmentCount} lượt ủng hộ chờ giao quà`)
  }
  if (summary.missingImpactReportCount > 0) {
    parts.push(`${summary.missingImpactReportCount} báo cáo tổng kết chưa công bố`)
  }
  return parts
}

async function countUnmatchedForSingleCampaign(db: Db, campaignId: string): Promise<number> {
  const [open, returned] = await Promise.all([
    db
      .from("bank_transactions")
      .select(UNMATCHED_OPEN_SELECT, { count: "exact", head: true })
      .eq("direction", "in")
      .eq("campaign_id", campaignId)
      .is("transaction_matches", null)
      .is("own_in", null)
      .is("returned_transfers", null)
      .is("inbound_explanations", null),
    db
      .from("bank_transactions")
      .select(UNMATCHED_RETURNED_SELECT, { count: "exact", head: true })
      .eq("direction", "in")
      .eq("campaign_id", campaignId)
      .is("transaction_matches", null)
      .is("own_in", null)
      .is("returned_transfers", null),
  ])
  if (open.error) throw open.error
  if (returned.error) throw returned.error
  return safeNonNegativeInt(open.count) + safeNonNegativeInt(returned.count)
}

/**
 * Counts unmatched incoming transactions per owned campaign using the exact same
 * two disjoint PostgREST filters as `listUnmatched` in `lib/reconciliation.ts`:
 * 1) never explained (`inbound_explanations IS NULL`), and
 * 2) explanation returned to unmatched (`inbound_explanation_returns` inner join).
 *
 * Uses batched `.in("campaign_id", chunk)` reads (2 queries per 100 campaigns),
 * automatically falling back to exact `head: true` per-campaign counts if a batch
 * exceeds PostgREST's row limit so totals are never silently truncated.
 */
async function countUnmatchedByCampaign(db: Db, campaignIds: readonly string[]): Promise<Map<string, number>> {
  const unique = [...new Set(campaignIds)]
  const counts = new Map<string, number>()
  if (unique.length === 0) return counts

  const chunks: string[][] = []
  for (let i = 0; i < unique.length; i += QUERY_CHUNK_SIZE) {
    chunks.push(unique.slice(i, i + QUERY_CHUNK_SIZE))
  }

  const chunkResults = await Promise.allSettled(
    chunks.map(async (chunk) => {
      const chunkSet = new Set(chunk)
      const [open, returned] = await Promise.all([
        db
          .from("bank_transactions")
          .select(UNMATCHED_OPEN_SELECT, { count: "exact" })
          .eq("direction", "in")
          .in("campaign_id", chunk)
          .is("transaction_matches", null)
          .is("own_in", null)
          .is("returned_transfers", null)
          .is("inbound_explanations", null),
        db
          .from("bank_transactions")
          .select(UNMATCHED_RETURNED_SELECT, { count: "exact" })
          .eq("direction", "in")
          .in("campaign_id", chunk)
          .is("transaction_matches", null)
          .is("own_in", null)
          .is("returned_transfers", null),
      ])

      if (open.error) throw open.error
      if (returned.error) throw returned.error

      const openRows = (open.data ?? []) as { campaign_id?: unknown }[]
      const returnedRows = (returned.data ?? []) as { campaign_id?: unknown }[]
      const truncated =
        (typeof open.count === "number" && open.count > openRows.length) ||
        (typeof returned.count === "number" && returned.count > returnedRows.length)

      const chunkCounts = new Map<string, number>()

      if (truncated) {
        for (let i = 0; i < chunk.length; i += FULFILLMENT_CONCURRENCY) {
          const batch = chunk.slice(i, i + FULFILLMENT_CONCURRENCY)
          const settled = await Promise.allSettled(
            batch.map(async (id) => [id, await countUnmatchedForSingleCampaign(db, id)] as const)
          )
          for (const result of settled) {
            if (result.status === "fulfilled") {
              chunkCounts.set(result.value[0], result.value[1])
            } else {
              logDashboardLoaderFailure("unmatched_single_campaign_count", result.reason)
            }
          }
        }
        return chunkCounts
      }

      for (const id of chunk) chunkCounts.set(id, 0)
      for (const row of openRows) {
        if (typeof row.campaign_id === "string" && chunkSet.has(row.campaign_id)) {
          chunkCounts.set(row.campaign_id, (chunkCounts.get(row.campaign_id) ?? 0) + 1)
        }
      }
      for (const row of returnedRows) {
        if (typeof row.campaign_id === "string" && chunkSet.has(row.campaign_id)) {
          chunkCounts.set(row.campaign_id, (chunkCounts.get(row.campaign_id) ?? 0) + 1)
        }
      }
      return chunkCounts
    })
  )

  for (const result of chunkResults) {
    if (result.status === "fulfilled") {
      for (const [id, count] of result.value) {
        counts.set(id, count)
      }
    } else {
      logDashboardLoaderFailure("unmatched_chunk_count", result.reason)
    }
  }

  return counts
}

async function countPendingFulfillmentForCampaign(db: Db, campaignId: string): Promise<number> {
  const { count, error } = await db
    .from("contributions")
    .select("id", { count: "exact", head: true })
    .eq("campaign_id", campaignId)
    .eq("kind", "pledge")
    .eq("status", "paid")
    .not("reward_tier_id", "is", null)
    .or(PENDING_FULFILLMENT_OR_FILTER)
  if (error) throw error
  return safeNonNegativeInt(count)
}

/**
 * Counts paid reward pledges awaiting fulfillment per owned `succeeded` `back`
 * campaign using zero-payload `head: true` exact counts, fail-isolated per campaign.
 */
async function countPendingFulfillmentByCampaign(db: Db, campaignIds: readonly string[]): Promise<Map<string, number>> {
  const unique = [...new Set(campaignIds)]
  const counts = new Map<string, number>()
  if (unique.length === 0) return counts

  for (let i = 0; i < unique.length; i += FULFILLMENT_CONCURRENCY) {
    const batch = unique.slice(i, i + FULFILLMENT_CONCURRENCY)
    const settled = await Promise.allSettled(
      batch.map(async (id) => [id, await countPendingFulfillmentForCampaign(db, id)] as const)
    )
    for (const result of settled) {
      if (result.status === "fulfilled") {
        counts.set(result.value[0], result.value[1])
      } else {
        logDashboardLoaderFailure("pending_fulfillment_count", result.reason)
      }
    }
  }

  return counts
}

/**
 * Loads live campaign health and pending organizer action counts for `/quan-ly/chien-dich`
 * using the caller's authenticated `dbAs(session.accessToken)` client.
 *
 * Every secondary loader is fail-isolated via `Promise.allSettled`: if any single
 * lookup fails, all other metrics still render and `/quan-ly/chien-dich` never crashes.
 */
export async function loadOrganizerDashboard(
  db: Db,
  campaigns: readonly DashboardCampaignInput[]
): Promise<OrganizerDashboard> {
  if (campaigns.length === 0) {
    return computeOrganizerDashboard([], {
      totalsByCampaignId: null,
      publishedImpactReportIds: null,
      unmatchedCountsByCampaignId: null,
      pendingFulfillmentByCampaignId: null,
    })
  }

  const publicIds = [...new Set(campaigns.filter((c) => isPublicStatus(c.status)).map((c) => c.id))]
  const completedIds = [...new Set(campaigns.filter((c) => needsImpactReportCheck(c.status)).map((c) => c.id))]
  const unmatchedOwnerIds = [...new Set(campaigns.filter((c) => isUnmatchedEligible(c)).map((c) => c.id))]
  const fulfillmentOwnerIds = [...new Set(campaigns.filter((c) => isFulfillmentEligible(c)).map((c) => c.id))]

  const [totalsResult, impactResult, unmatchedResult, fulfillmentResult] = await Promise.allSettled([
    publicIds.length > 0 ? listMoneyTotals(db, publicIds) : Promise.resolve(new Map<string, MoneyTotals>()),
    completedIds.length > 0
      ? listPublishedImpactReportCampaignIds(db, completedIds)
      : Promise.resolve(new Set<string>()),
    unmatchedOwnerIds.length > 0
      ? countUnmatchedByCampaign(db, unmatchedOwnerIds)
      : Promise.resolve(new Map<string, number>()),
    fulfillmentOwnerIds.length > 0
      ? countPendingFulfillmentByCampaign(db, fulfillmentOwnerIds)
      : Promise.resolve(new Map<string, number>()),
  ])

  if (totalsResult.status === "rejected") {
    logDashboardLoaderFailure("listMoneyTotals", totalsResult.reason)
  }
  if (impactResult.status === "rejected") {
    logDashboardLoaderFailure("listPublishedImpactReportCampaignIds", impactResult.reason)
  }
  if (unmatchedResult.status === "rejected") {
    logDashboardLoaderFailure("countUnmatchedByCampaign", unmatchedResult.reason)
  }
  if (fulfillmentResult.status === "rejected") {
    logDashboardLoaderFailure("countPendingFulfillmentByCampaign", fulfillmentResult.reason)
  }

  return computeOrganizerDashboard(campaigns, {
    totalsByCampaignId: totalsResult.status === "fulfilled" ? totalsResult.value : null,
    publishedImpactReportIds: impactResult.status === "fulfilled" ? impactResult.value : null,
    unmatchedCountsByCampaignId: unmatchedResult.status === "fulfilled" ? unmatchedResult.value : null,
    pendingFulfillmentByCampaignId: fulfillmentResult.status === "fulfilled" ? fulfillmentResult.value : null,
  })
}
