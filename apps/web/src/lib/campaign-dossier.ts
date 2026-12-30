import { describeAccountChange, type PublicAccountChange } from "./account-swaps"
import {
  isPublicStatus,
  STATUS_LABELS,
  TYPE_LABELS,
  VERIFICATION_LABELS,
  type CampaignStatus,
  type CampaignType,
  type Milestone,
  type OrganizerKind,
  type PublicCampaign,
  type PublicOrganizer,
  type VerificationStatus,
} from "./campaigns"
import { formatDate, formatDateTime, progressPercent } from "./format"
import {
  getSponsorMatchWindowState,
  sponsorMatchStatusMeta,
  type PublicCampaignSponsorMatch,
  type PublicSponsorMatchStatus,
  type SponsorMatchStatusMeta,
} from "./sponsor-matching"
import {
  explainedOutAmount,
  raisedAmount,
  remainingAmount,
  statementExportHref,
  statementHref,
  type MoneyTotals,
} from "./statement"
import { computeSharePercent, type CategoryBreakdownItem, type DisbursementBreakdown } from "./statement-breakdown"
import {
  canEditImpactReport,
  disbursedPercent,
  unexplainedTotal,
  type CampaignImpactReport,
  type CampaignTransparencySummary,
  type ImpactHighlight,
  type MilestoneRollup,
} from "./transparency"

/**
 * Pure data model & builder for the A4-printable Decree 93/2021 Campaign
 * Transparency & Closing Dossier at `/chien-dich/[slug]/bao-cao` (DOS/Give#417).
 *
 * Security, privacy & money invariants:
 * - Strictly public, anonymous `dbAs()` inputs ONLY — never accepts or exposes
 *   `organizer_id`, `review_note`, `updated_by`, donor PII, raw bank account
 *   numbers, or raw bank transfer memos.
 * - Strictly gated on `isPublicStatus(campaign.status)` (excludes `draft`,
 *   `in_review`, `changes_requested`, pre-launch `approved`, `suspended`, and
 *   `cancelled`).
 * - VND-only integer math with zero fabricated numbers:
 *   - Matched vs. unmatched incoming breakdown is computed ONLY when
 *     `transparency` summary data is available; otherwise left `null`.
 *   - When `transparency` is present, `matchedIncomingVnd + unmatchedIncomingVnd + otherInVnd === paidVnd`.
 *   - Explicitly surfaces `unexplained_out_count > 0`, `unexplained_inbound_count > 0`,
 *     `isTruncated`, and `excludedNonVndCount` caveats.
 * - Closing impact report content (`summary` and `highlights`) is exposed ONLY
 *   when `impactReport.published_at !== null`.
 */

export const DOSSIER_DECREE_REFERENCE = "Nghị định 93/2021/NĐ-CP"

export const CAMPAIGN_DOSSIER_DISCLAIMER =
  "Hồ sơ này do Give tổng hợp tự động từ sao kê tài khoản nhận của chiến dịch, lịch sử đổi tài khoản đã duyệt, các giải trình chi kèm số lượng chứng từ công khai và báo cáo tổng kết (nếu có) nhằm hỗ trợ minh bạch công khai theo tinh thần Nghị định 93/2021/NĐ-CP. Give không giữ tiền, không phải đơn vị kiểm toán độc lập và hồ sơ này không thay thế báo cáo kiểm toán hay xác nhận pháp lý của cơ quan nhà nước có thẩm quyền. Người tổ chức chiến dịch chịu trách nhiệm trước pháp luật về tính chính xác của nội dung giải trình, chứng từ hóa đơn và báo cáo kết quả; mọi cá nhân, tổ chức có thể đối chiếu từng giao dịch gốc tại sao kê công khai và tệp CSV đi kèm."

export const CAMPAIGN_DOSSIER_FOOTER_NOTE =
  "Give không giữ tiền: toàn bộ tiền ủng hộ chuyển trực tiếp vào tài khoản nhận của chiến dịch và được phản ánh nguyên trạng từ sao kê ngân hàng."

export const DOSSIER_SPONSOR_OPEN_NOTE_PENDING =
  "Cam kết dự kiến, chưa về tài khoản nhận và chưa tính vào tổng thu chi thực nhận."

export const DOSSIER_SPONSOR_OPEN_NOTE_WITH_UNRECONCILED =
  "Cam kết dự kiến hoặc đã ghi nhận chuyển khoản nhưng chưa khớp bút toán sao kê ngân hàng; chưa tính vào phần tài trợ đối ứng đã đối soát."

export const ORGANIZER_KIND_LABELS: Record<OrganizerKind, string> = {
  individual: "Cá nhân",
  organization: "Tổ chức",
}

const CLOSING_STATUSES: ReadonlySet<CampaignStatus> = new Set(["closed", "succeeded", "failed"])

export function isDossierEligibleStatus(status: CampaignStatus): boolean {
  return isPublicStatus(status)
}

export function isClosingDossierStatus(status: CampaignStatus): boolean {
  return CLOSING_STATUSES.has(status)
}

export function campaignReportHref(slug: string): string {
  return `/chien-dich/${encodeURIComponent(slug)}/bao-cao`
}

export interface DossierOrganizer {
  displayName: string
  kind: OrganizerKind
  kindLabel: string
  verificationStatus: VerificationStatus
  verificationLabel: string
  isVerified: boolean
  handle: string | null
  profilePath: string | null
}

export interface DossierLedger {
  asset: "VND"
  goalAmountVnd: number
  /** Headline raised amount (donations in for give, pledged for back). */
  raisedAmountVnd: number
  goalProgressPercent: number
  /** Total money that reached the receiving account (matched + unmatched + other_in). */
  paidVnd: number
  /** Donation/contribution pool (`paidVnd - otherInVnd`). */
  donationsInVnd: number
  /** Matched incoming contributions from `campaign_transparency_summary`, or null when unavailable. */
  matchedIncomingVnd: number | null
  /** Unmatched incoming inflows (`donationsInVnd - matchedIncomingVnd`), or null when unavailable. */
  unmatchedIncomingVnd: number | null
  /** Explained non-donation inflows (`other_in_amount`: top-up, bank adjustment, interest). */
  otherInVnd: number
  /** Paired own-account transfers between old and new accounts after an account swap (excluded from totals). */
  ownTransferVnd: number
  /** Total non-refund outgoing disbursements, net of returned transfer principals. */
  disbursedVnd: number
  /** Explained part of `disbursedVnd`. */
  explainedOutVnd: number
  /** Unexplained part of `disbursedVnd`. */
  unexplainedOutVnd: number
  unexplainedOutCount: number
  /** Unexplained incoming count from transparency summary, or null when unavailable. */
  unexplainedInboundCount: number | null
  /** Total unexplained transactions (outbound, plus inbound when transparency summary is available). */
  unexplainedTotalCount: number
  /** Total refunded to supporters/backers. */
  refundedVnd: number
  /** Remaining balance (`max(0, paidVnd - disbursedVnd - refundedVnd)`). */
  remainingVnd: number
  /** Floored share of `paidVnd` that has been disbursed (0..100), or null when `paidVnd === 0`. */
  disbursedSharePercent: number | null
  /** Total public invoice/receipt evidence images across the campaign, or null when unavailable. */
  evidenceCount: number | null
  supportersCount: number
  /** Back-campaign fields. */
  pledgedVnd: number
  backersCount: number
  refundOwedVnd: number
  paymentsStoppedAt: string | null
  paymentsStoppedAtText: string | null
  paymentsStoppedNote: string | null
}

export interface DossierAccountChange {
  id: string
  changedAt: string
  changedAtText: string
  description: string
  publicNote: string | null
}

export interface DossierMilestoneRow {
  milestoneId: string
  title: string
  targetAmountVnd: number
  sortOrder: number
  /** Disbursed VND allocated to this milestone, or null when neither SQL rollups nor breakdown are available. */
  disbursedVnd: number | null
  /** Count of disbursements linked to this milestone, or null when unavailable. */
  disbursementCount: number | null
  /** Public invoice/receipt evidence count linked to this milestone, or null when unavailable. */
  evidenceCount: number | null
  /** Whole-number share (0..100) of total disbursed VND, or null when unavailable. */
  sharePercent: number | null
  /** Floored share of `targetAmountVnd` disbursed, or null when `targetAmountVnd <= 0` or unavailable. */
  targetPercent: number | null
}

export interface DossierImpactReport {
  summary: string
  highlights: ImpactHighlight[]
  publishedAt: string
  publishedAtText: string
  updatedAt: string | null
  updatedAfterPublish: boolean
  updatedAtText: string | null
}

export interface DossierSponsorMatch {
  id: string
  sponsorName: string
  sponsorTagline: string | null
  status: PublicSponsorMatchStatus
  statusLabel: string
  statusTone: SponsorMatchStatusMeta["tone"]
  isFulfilled: boolean
  isExhaustedActive: boolean
  isEndedActive?: boolean
  isNotStartedActive?: boolean
  isUnreconciledFulfilled: boolean
  ratioNum: number
  ratioDen: number
  matchCapVnd: number
  eligibleCommunityVnd: number
  matchedCommitmentVnd: number
  remainingCapVnd: number
  verifiedAmountVnd: number | null
  startsAtText: string
  endsAtText: string | null
  transferDateText: string | null
}

/** Shared Decree 93 dossier predicate: true ONLY for bank-reconciled `fulfilled` rounds with a valid verified amount. */
export function isReconciledSettledSponsorMatch(match: DossierSponsorMatch): boolean {
  return (
    match.isFulfilled === true &&
    match.status === "fulfilled" &&
    typeof match.verifiedAmountVnd === "number" &&
    Number.isFinite(match.verifiedAmountVnd) &&
    match.verifiedAmountVnd >= 0 &&
    match.isUnreconciledFulfilled !== true
  )
}

/** Shared Decree 93 dossier predicate: true for `fulfilled` rounds lacking bank-statement reconciliation. */
export function isUnreconciledFulfilledSponsorMatch(match: DossierSponsorMatch): boolean {
  return match.status === "fulfilled" && !isReconciledSettledSponsorMatch(match)
}

/** Shared Decree 93 dossier predicate: true ONLY for `active` rounds explicitly marked cap-exhausted. */
export function isExhaustedActiveSponsorMatch(match: DossierSponsorMatch): boolean {
  return match.status === "active" && match.isExhaustedActive === true
}

/** Shared Decree 93 dossier predicate: true for `active` rounds whose time window has ended (or is invalid). */
export function isEndedActiveSponsorMatch(match: DossierSponsorMatch): boolean {
  return match.status === "active" && !isExhaustedActiveSponsorMatch(match) && match.isEndedActive === true
}

/** Shared Decree 93 dossier predicate: true for `active` rounds scheduled to start in the future. */
export function isNotStartedActiveSponsorMatch(match: DossierSponsorMatch): boolean {
  return match.status === "active" && !isExhaustedActiveSponsorMatch(match) && match.isNotStartedActive === true
}

/** Shared Decree 93 dossier predicate: true ONLY for currently accruing open `active` rounds. */
export function isAccruingOpenSponsorMatch(match: DossierSponsorMatch): boolean {
  return (
    match.status === "active" &&
    !isExhaustedActiveSponsorMatch(match) &&
    !isEndedActiveSponsorMatch(match) &&
    !isNotStartedActiveSponsorMatch(match) &&
    match.remainingCapVnd > 0
  )
}

export interface DossierCaveats {
  isInterim: boolean
  hasUnexplainedOut: boolean
  hasUnexplainedInbound: boolean
  isBreakdownTruncated: boolean
  isBreakdownUnavailable: boolean
  hasExcludedNonVnd: boolean
  excludedNonVndCount: number
  hasAccountChanges: boolean
  hasRefundOwed: boolean
  canOrganizerPublishImpactReport: boolean
}

export interface DossierLinks {
  campaignPath: string
  reportPath: string
  reportUrl: string
  statementPath: string
  statementUrl: string
  unexplainedStatementPath: string
  csvExportPath: string
}

export interface CampaignDossierModel {
  campaignId: string
  slug: string
  title: string
  summary: string | null
  type: CampaignType
  typeLabel: string
  status: CampaignStatus
  statusLabel: string
  documentTitle: string
  documentBadgeLabel: string
  categoryName: string | null
  beneficiaryName: string | null
  beneficiaryRelation: string | null
  startsAtText: string | null
  endsAtText: string | null
  approvedAtText: string | null
  outcomeAtText: string | null
  lastStatementAt: string | null
  lastStatementAtText: string | null
  generatedAtIso: string
  generatedAtText: string
  organizer: DossierOrganizer | null
  ledger: DossierLedger
  sponsorMatches: DossierSponsorMatch[]
  accountChanges: DossierAccountChange[]
  categories: CategoryBreakdownItem[]
  breakdownScannedRows: number | null
  breakdownMaxRows: number | null
  breakdownTotalDisbursedVnd: number | null
  milestones: DossierMilestoneRow[]
  milestoneSource: "breakdown" | "rollup" | "none"
  unassignedMilestoneVnd: number | null
  unassignedMilestoneCount: number | null
  unassignedMilestoneSharePercent: number | null
  impactReport: DossierImpactReport | null
  caveats: DossierCaveats
  links: DossierLinks
  disclaimer: string
  footerNote: string
}

export interface BuildCampaignDossierInput {
  campaign: PublicCampaign
  totals: MoneyTotals
  organizer: PublicOrganizer | null
  transparency: CampaignTransparencySummary | null
  impactReport: CampaignImpactReport | null
  milestones: readonly Milestone[]
  accountChanges: readonly PublicAccountChange[]
  breakdown: DisbursementBreakdown | null
  sponsorMatches?: readonly PublicCampaignSponsorMatch[]
  origin?: string
  now?: Date
}

/** bigint sums may arrive as strings from PostgREST; rejects NaN, Infinity, and negatives. */
function safeNonNegativeInt(value: number | string | null | undefined): number {
  const n = typeof value === "number" ? value : typeof value === "string" && value.trim() !== "" ? Number(value) : NaN
  return Number.isFinite(n) && n > 0 ? Math.trunc(n) : 0
}

/** Nullable bigint/integer parser preserving explicit `0` while returning `null` for nullish/malformed/negative inputs. */
function safeNullableNonNegativeInt(value: number | string | null | undefined): number | null {
  if (value === null || value === undefined) return null
  const n = typeof value === "number" ? value : typeof value === "string" && value.trim() !== "" ? Number(value) : NaN
  if (!Number.isFinite(n) || n < 0) return null
  // `+ 0` normalizes JavaScript `-0` (e.g. `"-0"`) to `+0`.
  return Math.min(Number.MAX_SAFE_INTEGER, Math.trunc(n) + 0)
}

function safeSortOrder(value: number | string | null | undefined): number {
  const n = typeof value === "number" ? value : typeof value === "string" && value.trim() !== "" ? Number(value) : NaN
  return Number.isFinite(n) ? Math.trunc(n) : 0
}

function safeTrim(value: string | null | undefined): string {
  return typeof value === "string" ? value.trim() : ""
}

function normalizeOrigin(origin: string | undefined): string | null {
  if (!origin) return null
  const trimmed = origin.trim().replace(/\/+$/, "")
  return trimmed.length > 0 ? trimmed : null
}

function buildOrganizer(organizer: PublicOrganizer | null): DossierOrganizer | null {
  if (!organizer) return null
  const displayName = safeTrim(organizer.display_name)
  if (!displayName) return null
  const handle = safeTrim(organizer.handle) || null
  return {
    displayName,
    kind: organizer.kind,
    kindLabel: ORGANIZER_KIND_LABELS[organizer.kind],
    verificationStatus: organizer.verification_status,
    verificationLabel: VERIFICATION_LABELS[organizer.verification_status],
    isVerified: organizer.verification_status === "verified",
    handle,
    profilePath: handle ? `/u/${encodeURIComponent(handle)}` : null,
  }
}

function buildPublishedImpactReport(report: CampaignImpactReport | null): DossierImpactReport | null {
  if (!report || !report.published_at) return null
  const summary = safeTrim(report.summary)
  if (!summary) return null

  const publishedMs = Date.parse(report.published_at)
  const updatedMs = report.updated_at ? Date.parse(report.updated_at) : NaN
  const updatedAfterPublish =
    Number.isFinite(publishedMs) && Number.isFinite(updatedMs) && updatedMs - publishedMs > 60_000

  return {
    summary,
    highlights: Array.isArray(report.highlights) ? report.highlights : [],
    publishedAt: report.published_at,
    publishedAtText: formatDate(report.published_at),
    updatedAt: report.updated_at || null,
    updatedAfterPublish,
    updatedAtText: updatedAfterPublish ? formatDate(report.updated_at) : null,
  }
}

function buildMilestoneRows(
  milestones: readonly Milestone[],
  rollups: readonly MilestoneRollup[] | undefined,
  breakdown: DisbursementBreakdown | null,
  totalDisbursedVnd: number,
  milestoneSource: "breakdown" | "rollup" | "none"
): DossierMilestoneRow[] {
  const rollupById = new Map<string, MilestoneRollup>()
  for (const r of rollups ?? []) {
    const key = safeTrim(r.milestone_id).toLowerCase()
    if (key) rollupById.set(key, r)
  }

  const breakdownById = new Map<string, DisbursementBreakdown["milestones"][number]>()
  for (const m of breakdown?.milestones ?? []) {
    const key = safeTrim(m.milestoneId).toLowerCase()
    if (key) breakdownById.set(key, m)
  }

  // Merge all known milestones preserving canonical (sort_order, target_amount, id) order.
  const baseById = new Map<string, { milestoneId: string; title: string; targetAmountVnd: number; sortOrder: number }>()

  for (const m of milestones) {
    const id = safeTrim(m.id)
    const key = id.toLowerCase()
    if (!key || baseById.has(key)) continue
    baseById.set(key, {
      milestoneId: id,
      title: safeTrim(m.title) || "Mốc mục tiêu",
      targetAmountVnd: safeNonNegativeInt(m.target_amount),
      sortOrder: safeSortOrder(m.sort_order),
    })
  }
  for (const r of rollups ?? []) {
    const id = safeTrim(r.milestone_id)
    const key = id.toLowerCase()
    if (!key || baseById.has(key)) continue
    baseById.set(key, {
      milestoneId: id,
      title: safeTrim(r.title) || "Mốc mục tiêu",
      targetAmountVnd: safeNonNegativeInt(r.target_amount),
      sortOrder: safeSortOrder(r.sort_order),
    })
  }
  for (const bm of breakdown?.milestones ?? []) {
    const id = safeTrim(bm.milestoneId)
    const key = id.toLowerCase()
    if (!key || baseById.has(key)) continue
    baseById.set(key, {
      milestoneId: id,
      title: safeTrim(bm.title) || "Mốc mục tiêu",
      targetAmountVnd: safeNonNegativeInt(bm.targetAmountVnd),
      sortOrder: safeSortOrder(bm.sortOrder),
    })
  }

  const sorted = [...baseById.values()].sort((a, b) => {
    if (a.sortOrder !== b.sortOrder) return a.sortOrder - b.sortOrder
    if (a.targetAmountVnd !== b.targetAmountVnd) return a.targetAmountVnd - b.targetAmountVnd
    return a.milestoneId.localeCompare(b.milestoneId)
  })

  return sorted.map((base) => {
    const key = base.milestoneId.toLowerCase()
    const rollup = rollupById.get(key)
    const bm = breakdownById.get(key)

    // Never fabricate 0 VND / 0% when both transparency rollups and breakdown failed to load.
    if (milestoneSource === "none") {
      return {
        milestoneId: base.milestoneId,
        title: base.title,
        targetAmountVnd: base.targetAmountVnd,
        sortOrder: base.sortOrder,
        disbursedVnd: null,
        disbursementCount: null,
        evidenceCount: null,
        sharePercent: null,
        targetPercent: null,
      }
    }

    let disbursedVnd = 0
    let disbursementCount = 0
    let sharePercent = 0

    if (milestoneSource === "rollup") {
      if (rollup) {
        disbursedVnd = safeNonNegativeInt(rollup.disbursed_total)
        disbursementCount = safeNonNegativeInt(rollup.disbursement_count)
        sharePercent = computeSharePercent(disbursedVnd, totalDisbursedVnd)
      }
    } else if (bm) {
      disbursedVnd = safeNonNegativeInt(bm.amountVnd)
      disbursementCount = safeNonNegativeInt(bm.transactionCount)
      sharePercent = bm.sharePercent
    }

    const targetPercent = base.targetAmountVnd > 0 ? Math.floor((disbursedVnd * 100) / base.targetAmountVnd) : null

    return {
      milestoneId: base.milestoneId,
      title: base.title,
      targetAmountVnd: base.targetAmountVnd,
      sortOrder: base.sortOrder,
      disbursedVnd,
      disbursementCount,
      evidenceCount: rollup ? safeNonNegativeInt(rollup.evidence_count) : null,
      sharePercent,
      targetPercent,
    }
  })
}

/**
 * Builds the printable Campaign Transparency & Closing Dossier view-model.
 * Returns `null` when the campaign status is not publicly eligible (`!isPublicStatus`).
 */
export function buildCampaignDossier(input: BuildCampaignDossierInput): CampaignDossierModel | null {
  const { campaign, totals, organizer, transparency, impactReport, milestones, accountChanges, breakdown } = input

  if (!isDossierEligibleStatus(campaign.status)) return null

  const nowIso = (input.now ?? new Date()).toISOString()
  const origin = normalizeOrigin(input.origin)

  const paidVnd = safeNonNegativeInt(totals.paid_amount)
  const otherInVnd = Math.min(paidVnd, safeNonNegativeInt(totals.other_in_amount))
  const donationsInVnd = Math.max(0, paidVnd - otherInVnd)
  const matchedIncomingVnd =
    transparency !== null ? Math.min(donationsInVnd, safeNonNegativeInt(transparency.matched_incoming_total)) : null
  const unmatchedIncomingVnd = matchedIncomingVnd !== null ? Math.max(0, donationsInVnd - matchedIncomingVnd) : null

  const disbursedVnd = safeNonNegativeInt(totals.disbursed_amount)
  const unexplainedOutVnd = Math.min(disbursedVnd, safeNonNegativeInt(totals.unexplained_out_amount))
  const explainedOutVnd = explainedOutAmount({
    ...totals,
    disbursed_amount: disbursedVnd,
    unexplained_out_amount: unexplainedOutVnd,
  })
  const unexplainedOutCount = safeNonNegativeInt(totals.unexplained_out_count)
  const unexplainedInboundCount =
    transparency !== null ? safeNonNegativeInt(transparency.unexplained_inbound_count) : null
  const unexplainedTotalCount =
    unexplainedInboundCount !== null
      ? unexplainedTotal({
          unexplained_inbound_count: unexplainedInboundCount,
          unexplained_out_count: unexplainedOutCount,
        })
      : unexplainedOutCount

  const refundedVnd = safeNonNegativeInt(totals.refunded_amount)
  const pledgedVnd = safeNonNegativeInt(totals.pledged_amount)
  const remainingVnd = remainingAmount({
    ...totals,
    paid_amount: paidVnd,
    disbursed_amount: disbursedVnd,
    refunded_amount: refundedVnd,
  })
  const ownTransferVnd = safeNonNegativeInt(totals.own_transfer_amount)
  const goalAmountVnd = safeNonNegativeInt(totals.goal_amount)
  const raisedAmountVnd = safeNonNegativeInt(
    raisedAmount(
      { ...totals, paid_amount: paidVnd, other_in_amount: otherInVnd, pledged_amount: pledgedVnd },
      campaign.type
    )
  )
  const goalProgressPercent = progressPercent(raisedAmountVnd, goalAmountVnd)
  const disbursedSharePercent = disbursedPercent({
    disbursable_total: paidVnd,
    disbursed_total: disbursedVnd,
  })

  const ledger: DossierLedger = {
    asset: "VND",
    goalAmountVnd,
    raisedAmountVnd,
    goalProgressPercent,
    paidVnd,
    donationsInVnd,
    matchedIncomingVnd,
    unmatchedIncomingVnd,
    otherInVnd,
    ownTransferVnd,
    disbursedVnd,
    explainedOutVnd,
    unexplainedOutVnd,
    unexplainedOutCount,
    unexplainedInboundCount,
    unexplainedTotalCount,
    refundedVnd,
    remainingVnd,
    disbursedSharePercent,
    evidenceCount: transparency !== null ? safeNonNegativeInt(transparency.evidence_count) : null,
    supportersCount: safeNonNegativeInt(totals.supporters_count),
    pledgedVnd,
    backersCount: safeNonNegativeInt(totals.backers_count),
    refundOwedVnd: safeNonNegativeInt(totals.refund_owed_amount),
    paymentsStoppedAt: totals.payments_stopped_at,
    paymentsStoppedAtText: totals.payments_stopped_at ? formatDate(totals.payments_stopped_at) : null,
    paymentsStoppedNote: totals.payments_stopped_note,
  }

  const mappedSponsorMatches: DossierSponsorMatch[] = (input.sponsorMatches ?? []).map((match) => {
    const matchCapVnd = safeNonNegativeInt(match.match_cap_vnd)
    const matchedCommitmentVnd = Math.min(matchCapVnd, safeNonNegativeInt(match.matched_commitment_vnd))
    const rawRemainingCapVnd =
      match.remaining_cap_known === false ? null : safeNullableNonNegativeInt(match.remaining_cap_vnd)
    const remainingCapVnd =
      rawRemainingCapVnd !== null
        ? Math.min(matchCapVnd, rawRemainingCapVnd)
        : Math.max(0, matchCapVnd - matchedCommitmentVnd)
    const rawVerifiedAmountVnd = safeNullableNonNegativeInt(match.verified_amount_vnd)
    const isFulfilled = match.status === "fulfilled" && rawVerifiedAmountVnd !== null
    const verifiedAmountVnd = isFulfilled ? rawVerifiedAmountVnd : null
    const isUnreconciledFulfilled = match.status === "fulfilled" && !isFulfilled
    const windowState = getSponsorMatchWindowState(match, nowIso)
    const isExhaustedActive = match.status === "active" && rawRemainingCapVnd !== null && rawRemainingCapVnd <= 0
    const isEndedActive =
      match.status === "active" && !isExhaustedActive && (windowState === "ended" || windowState === "invalid")
    const isNotStartedActive = match.status === "active" && !isExhaustedActive && windowState === "not_started"
    const baseStatusMeta = sponsorMatchStatusMeta(match.status)
    const statusLabel = isUnreconciledFulfilled
      ? "Chờ đối soát"
      : isExhaustedActive
        ? "Đã chạm trần đối ứng"
        : isEndedActive
          ? "Đã hết thời gian đối ứng"
          : isNotStartedActive
            ? "Sắp mở đối ứng"
            : baseStatusMeta.label
    const statusTone: SponsorMatchStatusMeta["tone"] = isUnreconciledFulfilled
      ? "warning"
      : isExhaustedActive || isEndedActive
        ? "neutral"
        : isNotStartedActive
          ? "info"
          : baseStatusMeta.tone
    const transferIso = match.settlement_booked_at ?? match.fulfilled_at
    const safeDate = (iso: string | null | undefined) =>
      typeof iso === "string" && Number.isFinite(Date.parse(iso)) ? formatDate(iso) : null
    return {
      id: match.id,
      sponsorName: safeTrim(match.sponsor_name) || "Doanh nghiệp tài trợ",
      sponsorTagline: safeTrim(match.sponsor_tagline) || null,
      status: match.status,
      statusLabel,
      statusTone,
      isFulfilled,
      isExhaustedActive,
      isEndedActive,
      isNotStartedActive,
      isUnreconciledFulfilled,
      ratioNum: match.ratio_num > 0 ? Math.trunc(match.ratio_num) : 1,
      ratioDen: match.ratio_den > 0 ? Math.trunc(match.ratio_den) : 1,
      matchCapVnd,
      eligibleCommunityVnd: safeNonNegativeInt(match.eligible_community_vnd),
      matchedCommitmentVnd,
      remainingCapVnd,
      verifiedAmountVnd,
      startsAtText: safeDate(match.starts_at) ?? "—",
      endsAtText: safeDate(match.ends_at),
      transferDateText: isFulfilled ? safeDate(transferIso) : null,
    }
  })

  const mappedAccountChanges: DossierAccountChange[] = accountChanges.map((change) => ({
    id: change.id,
    changedAt: change.changed_at,
    changedAtText: formatDateTime(change.changed_at),
    description: describeAccountChange(change),
    publicNote: change.public_note?.trim() ? change.public_note.trim() : null,
  }))

  // Prefer SQL rollup figures when breakdown is missing or truncated because SQL rollups scan all rows.
  const useSqlRollup = (breakdown === null || breakdown.isTruncated) && transparency !== null
  const milestoneSource: "breakdown" | "rollup" | "none" = useSqlRollup
    ? "rollup"
    : breakdown !== null
      ? "breakdown"
      : "none"
  const milestoneRows = buildMilestoneRows(
    milestones,
    transparency?.milestone_rollups,
    breakdown,
    disbursedVnd,
    milestoneSource
  )

  let unassignedMilestoneVnd: number | null = null
  let unassignedMilestoneCount: number | null = null
  let unassignedMilestoneSharePercent: number | null = null

  if (milestoneRows.length > 0) {
    if (milestoneSource === "breakdown" && breakdown) {
      unassignedMilestoneVnd = breakdown.unassignedMilestoneVnd
      unassignedMilestoneCount = breakdown.unassignedMilestoneCount
      unassignedMilestoneSharePercent = breakdown.unassignedMilestoneSharePercent
    } else if (milestoneSource === "rollup") {
      const assignedDisbursedVnd = milestoneRows.reduce((sum, row) => sum + (row.disbursedVnd ?? 0), 0)
      unassignedMilestoneVnd = Math.max(0, disbursedVnd - assignedDisbursedVnd)
      unassignedMilestoneCount = null
      unassignedMilestoneSharePercent = computeSharePercent(unassignedMilestoneVnd, disbursedVnd)
    }
  }
  const publishedImpact = buildPublishedImpactReport(impactReport)

  const isInterim = !isClosingDossierStatus(campaign.status)
  const documentTitle = isInterim
    ? "Hồ sơ minh bạch tài chính (đang cập nhật)"
    : "Hồ sơ quyết toán & tổng kết chiến dịch"
  const documentBadgeLabel = isInterim ? "Hồ sơ minh bạch tạm thời" : "Hồ sơ quyết toán công khai"

  const campaignPath = `/chien-dich/${encodeURIComponent(campaign.slug)}`
  const reportPath = campaignReportHref(campaign.slug)
  const statementPath = statementHref(campaign.slug, "all")
  const unexplainedStatementPath = statementHref(campaign.slug, "unexplained")
  const csvExportPath = statementExportHref(campaign.slug, "all")

  const links: DossierLinks = {
    campaignPath,
    reportPath,
    reportUrl: origin ? `${origin}${reportPath}` : reportPath,
    statementPath,
    statementUrl: origin ? `${origin}${statementPath}` : statementPath,
    unexplainedStatementPath,
    csvExportPath,
  }

  const caveats: DossierCaveats = {
    isInterim,
    hasUnexplainedOut: unexplainedOutCount > 0 || unexplainedOutVnd > 0,
    hasUnexplainedInbound: (unexplainedInboundCount ?? 0) > 0,
    isBreakdownTruncated: breakdown?.isTruncated === true,
    isBreakdownUnavailable: breakdown === null,
    hasExcludedNonVnd: (breakdown?.excludedNonVndCount ?? 0) > 0,
    excludedNonVndCount: breakdown?.excludedNonVndCount ?? 0,
    hasAccountChanges: mappedAccountChanges.length > 0,
    hasRefundOwed: campaign.type === "back" && ledger.refundOwedVnd > 0,
    canOrganizerPublishImpactReport: canEditImpactReport(campaign.status),
  }

  return {
    campaignId: campaign.id,
    slug: campaign.slug,
    title: campaign.title,
    summary: campaign.summary?.trim() ? campaign.summary.trim() : null,
    type: campaign.type,
    typeLabel: TYPE_LABELS[campaign.type],
    status: campaign.status,
    statusLabel: STATUS_LABELS[campaign.status],
    documentTitle,
    documentBadgeLabel,
    categoryName: campaign.category?.name ?? null,
    beneficiaryName: campaign.beneficiary_name?.trim() ? campaign.beneficiary_name.trim() : null,
    beneficiaryRelation: campaign.beneficiary_relation?.trim() ? campaign.beneficiary_relation.trim() : null,
    startsAtText: campaign.starts_at ? formatDate(campaign.starts_at) : null,
    endsAtText: campaign.ends_at ? formatDate(campaign.ends_at) : null,
    approvedAtText: campaign.approved_at ? formatDate(campaign.approved_at) : null,
    outcomeAtText: campaign.outcome_at ? formatDate(campaign.outcome_at) : null,
    lastStatementAt: transparency?.last_statement_at ?? null,
    lastStatementAtText: transparency?.last_statement_at ? formatDateTime(transparency.last_statement_at) : null,
    generatedAtIso: nowIso,
    generatedAtText: formatDateTime(nowIso),
    organizer: buildOrganizer(organizer),
    ledger,
    sponsorMatches: mappedSponsorMatches,
    accountChanges: mappedAccountChanges,
    categories: breakdown?.categories ?? [],
    breakdownScannedRows: breakdown ? breakdown.scannedRowCount : null,
    breakdownMaxRows: breakdown ? breakdown.maxRows : null,
    breakdownTotalDisbursedVnd: breakdown ? breakdown.totalDisbursedVnd : null,
    milestones: milestoneRows,
    milestoneSource,
    unassignedMilestoneVnd,
    unassignedMilestoneCount,
    unassignedMilestoneSharePercent,
    impactReport: publishedImpact,
    caveats,
    links,
    disclaimer: CAMPAIGN_DOSSIER_DISCLAIMER,
    footerNote: CAMPAIGN_DOSSIER_FOOTER_NOTE,
  }
}
