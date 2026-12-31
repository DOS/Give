import "server-only"

import { listPublicAccountChanges, type PublicAccountChange } from "@/lib/account-swaps"
import { siteOrigin } from "@/lib/auth/origin"
import { buildCampaignDossier, type CampaignDossierModel } from "@/lib/campaign-dossier"
import {
  getCampaignBySlug,
  getPublicOrganizer,
  isPublicStatus,
  listMilestones,
  type CampaignType,
  type Db,
  type Milestone,
} from "@/lib/campaigns"
import {
  buildDecree93SummaryExportJson,
  buildDecree93VerificationQrs,
  computeDecree93LedgerBigInt,
  DECREE_93_A4_PRINT_CSS,
  DECREE_93_MAX_SLUG_LENGTH,
  decree93ReportFilename,
  sanitizeDecree93Origin,
  type BigIntLike,
  type Decree93LedgerBigInt,
  type Decree93TotalsInput,
  type Decree93TransparencyInput,
  type Decree93VerificationQrs,
} from "@/lib/decree-93-report"
import { callReadonlyRpc } from "@/lib/rpc-retry"
import { SLUG_PATTERN } from "@/lib/slug"
import { listPublicCampaignSponsorMatches, type PublicCampaignSponsorMatch } from "@/lib/sponsor-matching"
import type { MoneyTotals } from "@/lib/statement"
import { computeStatementBreakdown, fetchStatementBreakdownRows } from "@/lib/statement-breakdown"
import { dbAs } from "@/lib/supabase"
import {
  getCampaignImpactReport,
  type CampaignImpactReport,
  type CampaignTransparencySummary,
  type MilestoneRollup,
} from "@/lib/transparency"

/**
 * Strictly anonymous `server-only` public loader for the Decree 93/2021
 * Campaign Transparency & Closing Dossier at `/chien-dich/[slug]/bao-cao`
 * (DOS/Give#647).
 *
 * Security & privacy invariants:
 * - Guarded by `import "server-only"`.
 * - Uses ONLY anonymous `dbAs()` (called with NO access token) — NEVER
 *   `dbService()`, NEVER `getSession()`, NEVER `cookies()`.
 * - Fails closed (`null`) on invalid `slug` (regex or length > 80) before
 *   creating a DB client or executing any query.
 * - Fails closed (`null`) unless `isPublicStatus(campaign.status)` (ONLY
 *   `live`, `settling`, `succeeded`, `failed`, `closed`) AND `totals !== null`.
 * - Selects ONLY explicit public-safe columns (never `organizer_id`,
 *   `review_note`, `legal_name`, `phone`, `email`, `user_id`, raw account
 *   numbers, donor PII, or `updated_by`).
 * - Strips any unpublished closing impact report (`published_at === null`)
 *   before dossier assembly.
 * - Preserves raw PostgREST `bigint` strings into `computeDecree93LedgerBigInt`
 *   so totals above `Number.MAX_SAFE_INTEGER` never lose precision.
 */

const PUBLIC_TOTALS_COLUMNS =
  "id, type, asset, goal_amount, pledged_amount, paid_amount, disbursable_amount, disbursed_amount, " +
  "refunded_amount, unexplained_out_amount, unexplained_out_count, supporters_count, other_in_amount, " +
  "refund_owed_amount, backers_count, payments_stopped_at, payments_stopped_note, own_transfer_amount"

interface RawTotalsRow extends Decree93TotalsInput {
  id: string
  type: CampaignType
  asset: string
  goal_amount: BigIntLike
  pledged_amount: BigIntLike
  disbursable_amount: BigIntLike
  supporters_count: BigIntLike
  refund_owed_amount: BigIntLike
  backers_count: BigIntLike
  payments_stopped_at: string | null
  payments_stopped_note: string | null
  own_transfer_amount: BigIntLike
}

interface LoadedTransparency {
  summary: CampaignTransparencySummary
  raw: Decree93TransparencyInput
}

export interface LoadPublicDecree93ReportOptions {
  origin?: string
  now?: Date
}

export interface PublicDecree93ReportData {
  dossier: CampaignDossierModel
  bigIntLedger: Decree93LedgerBigInt
  verificationQrs: Decree93VerificationQrs
  summaryExportJson: string
  exportFilename: string
  printCss: string
}

function toSafeNumber(value: unknown): number {
  if (typeof value === "bigint") {
    if (value <= 0n) return 0
    return value > BigInt(Number.MAX_SAFE_INTEGER) ? Number.MAX_SAFE_INTEGER : Number(value)
  }
  const n = typeof value === "number" ? value : typeof value === "string" && value.trim() !== "" ? Number(value) : NaN
  return Number.isFinite(n) ? n : 0
}

function toMoneyTotals(row: RawTotalsRow): MoneyTotals {
  return {
    campaign_id: row.id,
    type: row.type,
    asset: typeof row.asset === "string" && row.asset.trim() !== "" ? row.asset : "VND",
    goal_amount: toSafeNumber(row.goal_amount),
    pledged_amount: toSafeNumber(row.pledged_amount),
    paid_amount: toSafeNumber(row.paid_amount),
    disbursable_amount: toSafeNumber(row.disbursable_amount),
    disbursed_amount: toSafeNumber(row.disbursed_amount),
    refunded_amount: toSafeNumber(row.refunded_amount),
    unexplained_out_amount: toSafeNumber(row.unexplained_out_amount),
    unexplained_out_count: toSafeNumber(row.unexplained_out_count),
    supporters_count: toSafeNumber(row.supporters_count),
    other_in_amount: toSafeNumber(row.other_in_amount),
    refund_owed_amount: toSafeNumber(row.refund_owed_amount),
    backers_count: toSafeNumber(row.backers_count),
    payments_stopped_at: typeof row.payments_stopped_at === "string" ? row.payments_stopped_at : null,
    payments_stopped_note: typeof row.payments_stopped_note === "string" ? row.payments_stopped_note : null,
    own_transfer_amount: toSafeNumber(row.own_transfer_amount),
  }
}

function parseMilestoneRollups(raw: unknown): MilestoneRollup[] {
  if (!Array.isArray(raw)) return []
  const rollups: MilestoneRollup[] = []
  for (const entry of raw) {
    if (!entry || typeof entry !== "object") continue
    const rec = entry as Record<string, unknown>
    if (typeof rec.milestone_id !== "string" || typeof rec.title !== "string") continue
    rollups.push({
      milestone_id: rec.milestone_id,
      title: rec.title,
      target_amount: toSafeNumber(rec.target_amount),
      sort_order: toSafeNumber(rec.sort_order),
      disbursed_total: toSafeNumber(rec.disbursed_total),
      disbursement_count: toSafeNumber(rec.disbursement_count),
      evidence_count: toSafeNumber(rec.evidence_count),
    })
  }
  return rollups
}

async function loadRawPublicTotals(db: Db, campaignId: string): Promise<RawTotalsRow | null> {
  const { data, error } = await db
    .from("public_campaigns")
    .select(PUBLIC_TOTALS_COLUMNS)
    .eq("id", campaignId)
    .maybeSingle()
  if (error || !data) return null
  return data as unknown as RawTotalsRow
}

async function loadPublicTransparency(db: Db, campaignId: string): Promise<LoadedTransparency | null> {
  const { data, error } = await callReadonlyRpc(db, "campaign_transparency_summary", { p_campaign_id: campaignId })
  if (error) return null
  const row = (Array.isArray(data) ? data[0] : data) as Record<string, unknown> | null | undefined
  if (!row || typeof row.campaign_id !== "string") return null

  const summary: CampaignTransparencySummary = {
    campaign_id: row.campaign_id,
    last_statement_at: typeof row.last_statement_at === "string" ? row.last_statement_at : null,
    matched_incoming_total: toSafeNumber(row.matched_incoming_total),
    disbursable_total: toSafeNumber(row.disbursable_total),
    disbursed_total: toSafeNumber(row.disbursed_total),
    refunded_total: toSafeNumber(row.refunded_total),
    evidence_count: toSafeNumber(row.evidence_count),
    unexplained_inbound_count: toSafeNumber(row.unexplained_inbound_count),
    unexplained_out_count: toSafeNumber(row.unexplained_out_count),
    has_impact_report: row.has_impact_report === true,
    impact_report_published_at:
      typeof row.impact_report_published_at === "string" ? row.impact_report_published_at : null,
    milestone_rollups: parseMilestoneRollups(row.milestone_rollups),
  }

  return {
    summary,
    raw: {
      matched_incoming_total: row.matched_incoming_total as BigIntLike,
    },
  }
}

/**
 * Loads and assembles all strictly public data for `/chien-dich/[slug]/bao-cao`.
 * Returns `null` when the slug is invalid, the campaign is not in a public
 * status, or public ledger totals are unavailable.
 */
export async function loadPublicDecree93ReportData(
  slug: string,
  options: LoadPublicDecree93ReportOptions = {}
): Promise<PublicDecree93ReportData | null> {
  if (typeof slug !== "string" || slug.length === 0 || slug.length > DECREE_93_MAX_SLUG_LENGTH) {
    return null
  }
  if (!SLUG_PATTERN.test(slug)) {
    return null
  }

  // Strictly anonymous client — zero access token, zero service role, zero session/cookies.
  const db = dbAs()

  const campaign = await getCampaignBySlug(db, slug)
  if (!campaign || !isPublicStatus(campaign.status)) {
    return null
  }

  const [
    rawTotals,
    organizer,
    transparencyLoaded,
    impactReport,
    milestones,
    accountChanges,
    breakdownRows,
    sponsorMatches,
  ] = await Promise.all([
    loadRawPublicTotals(db, campaign.id).catch(() => null),
    getPublicOrganizer(db, campaign.id).catch(() => null),
    loadPublicTransparency(db, campaign.id).catch(() => null),
    getCampaignImpactReport(db, campaign.id).catch(() => null as CampaignImpactReport | null),
    listMilestones(db, campaign.id).catch(() => [] as Milestone[]),
    listPublicAccountChanges(db, campaign.id).catch(() => [] as PublicAccountChange[]),
    fetchStatementBreakdownRows(db, campaign.id).catch(() => null),
    campaign.type === "give"
      ? listPublicCampaignSponsorMatches(db, campaign.id).catch(() => [] as PublicCampaignSponsorMatch[])
      : Promise.resolve([] as PublicCampaignSponsorMatch[]),
  ])

  if (!rawTotals) {
    return null
  }

  const totals = toMoneyTotals(rawTotals)
  const publishedImpactReport = impactReport && impactReport.published_at ? impactReport : null
  const breakdown = breakdownRows
    ? computeStatementBreakdown(breakdownRows.rows, milestones, {
        isTruncated: breakdownRows.isTruncated,
        maxRows: breakdownRows.maxRows,
      })
    : null

  const resolvedOrigin = sanitizeDecree93Origin(options.origin ?? siteOrigin())
  const now = options.now ?? new Date()

  const dossier = buildCampaignDossier({
    campaign,
    totals,
    organizer,
    transparency: transparencyLoaded?.summary ?? null,
    impactReport: publishedImpactReport,
    milestones,
    accountChanges,
    breakdown,
    sponsorMatches,
    origin: resolvedOrigin,
    now,
  })

  if (!dossier) {
    return null
  }

  const bigIntLedger = computeDecree93LedgerBigInt({
    totals: rawTotals,
    transparency: transparencyLoaded?.raw ?? null,
    statementBreakdown: breakdown,
  })

  const verificationQrs = buildDecree93VerificationQrs(resolvedOrigin, campaign.slug)
  if (!verificationQrs) {
    return null
  }

  const summaryExportJson = buildDecree93SummaryExportJson(dossier, bigIntLedger, {
    reportUrl: verificationQrs.report.url,
    statementUrl: verificationQrs.statement.url,
  })

  const exportFilename = decree93ReportFilename(campaign.slug, dossier.generatedAtIso)

  return {
    dossier,
    bigIntLedger,
    verificationQrs,
    summaryExportJson,
    exportFilename,
    printCss: DECREE_93_A4_PRINT_CSS,
  }
}
