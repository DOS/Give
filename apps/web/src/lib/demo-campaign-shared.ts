import {
  DEMO_CAMPAIGN_SLUGS,
  demoCampaignHref,
  LEGACY_DEMO_SLUG_ALIASES,
  resolveDemoCampaignSlug,
  type DemoProjectSlug,
} from "./demo-campaign-slugs"
import { formatVnd } from "./format"
import { formatSponsorMatchRatio, type PublicCampaignSponsorMatch } from "./sponsor-matching"

export {
  DEMO_CAMPAIGN_SLUGS,
  demoCampaignHref,
  LEGACY_DEMO_SLUG_ALIASES,
  resolveDemoCampaignSlug,
  type DemoProjectSlug,
}

/**
 * Data-free shared types, constants, and pure client-safe helpers for the
 * Give.vn sample showcase (`/trai-nghiem/[slug]`, DOS/Give#1168).
 *
 * Strict bundle isolation invariant:
 * - ZERO sample campaign datasets (all 6 datasets live strictly in
 *   `./demo-campaign.ts`, imported only by Server Components and tests).
 * - ZERO database queries and ZERO imports from `@/lib/supabase` or `@/server/*`.
 */

export const DEMO_BANK_ACCOUNT = {
  bankName: "Ngân hàng Minh họa (Demo Bank)",
  accountNumber: "DEMO-93-GIVE-2026",
  accountHolder: "CHIẾN DỊCH MẪU — KHÔNG CHUYỂN TIỀN",
  sampleTransferMemo: "GV-DEMO-204",
  qrStampText: "MÃ MINH HỌA — KHÔNG CHUYỂN TIỀN",
} as const

export const DEMO_DISCLAIMER_TITLE = "Trang trải nghiệm minh họa — Không chuyển tiền"

export const DEMO_DISCLAIMER_BODY =
  "Toàn bộ số liệu, giao dịch sao kê, chứng từ giải ngân, hồ sơ Nghị định 93 và mã QR trên trang này là dữ liệu minh họa nhằm giúp bạn trải nghiệm cơ chế minh bạch của Give.vn trong 60 giây. Vui lòng không chuyển tiền vào bất kỳ thông tin tài khoản nào hiển thị tại đây."

export const DEMO_SAMPLE_BADGE = "Dữ liệu mẫu minh họa"

export const DEMO_SAMPLE_SAFE_NOTICE = "Dữ liệu mẫu minh họa — Không nhận chuyển khoản thật"

export const DEMO_ZERO_CUSTODY_NOTE =
  "Give.vn không thu hộ và không giữ tiền. Trong chiến dịch thật, cả tiền quyên góp cộng đồng và khoản tài trợ đối ứng doanh nghiệp đều đi thẳng vào tài khoản ngân hàng riêng của chiến dịch; cam kết đối ứng chỉ cộng vào sổ cái khi đã đối soát sao kê thực nhận."

export type DemoCampaignType = "give" | "back"

export type DemoStatementCategory = "community_in" | "sponsor_match" | "disbursement"

export type DemoReconciliationStatus = "reconciled" | "needs_review"

export type DemoStatementFilter = "all" | "community_in" | "sponsor_match" | "disbursement" | "needs_review"

export interface DemoStatementRow {
  id: string
  /** Display reference code (`GV-DEMO-001` .. `GV-DEMO-699`). */
  refCode: string
  bookedAt: string
  direction: "in" | "out"
  category: DemoStatementCategory
  reconciliationStatus: DemoReconciliationStatus
  /** Exact integer VND amount (always positive; sign determined by `direction`). */
  amountVnd: number
  counterpartyLabel: string
  /** Bank statement description shown publicly (illustrative only). */
  memo: string
  /** Linked milestone ID for disbursement rows, or `null`. */
  milestoneId: string | null
  /** Public voucher code for disbursement rows, or `null`. */
  voucherCode: string | null
  /** Short Vietnamese audit note explaining match or review state. */
  auditNote: string
  /** True only for client-side simulated rows generated during `/trai-nghiem` walkthrough. */
  isSimulated?: boolean
}

export interface DemoDisbursementProof {
  id: string
  voucherCode: string
  issuedAt: string
  vendorName: string
  summary: string
  amountVnd: number
  evidenceLabel: string
  documentCount: number
  statementRefCode: string
}

export interface DemoDisbursementMilestone {
  id: string
  order: number
  title: string
  statusLabel: string
  budgetVnd: number
  disbursedVnd: number
  shareOfDisbursedPercent: number
  progressPercent: number
  summary: string
  proof: DemoDisbursementProof
}

export interface DemoProductionStage {
  id: string
  step: 1 | 2 | 3 | 4
  title: string
  subtitle: string
  status: "completed" | "active" | "upcoming"
  dateLabel: string | null
  detail: string | null
}

export interface DemoRewardTier {
  id: string
  title: string
  amountVnd: number
  description: string
  backersCount: number
  deliveryLabel: string
  limitedSlots: number | null
  /** True when the demo tier highlights Early Bird pricing/countdown. */
  isEarlyBird?: boolean
  /** Illustrative ISO deadline for Early Bird countdown badge. */
  earlyBirdEndsAt?: string
  /** True when the demo tier bundles multiple items as a combo. */
  isCombo?: boolean
  /** Short list of included items shown in the interactive tier showcase. */
  includesItems?: readonly string[]
}

export interface DemoCampaignOverview {
  slug: DemoProjectSlug
  type: DemoCampaignType
  categoryLabel: string
  title: string
  shortTitle: string
  summary: string
  badgeHighlight: string
  daysRemainingLabel: string
  hasSponsorMatch: boolean
  hasDecree93Dossier: boolean
  organizerName: string
  organizerKindLabel: string
  locationLabel: string
  periodLabel: string
  lastStatementAt: string
  goalVnd: number
  /** Community donations or pledges received directly into the campaign account (matched + needs_review). */
  communityRaisedVnd: number
  /** Community donations/pledges auto-matched via GV-DEMO reference codes. */
  communityMatchedVnd: number
  /** Community transfer received without a valid reference code, publicly flagged for review. */
  communityUnmatchedVnd: number
  /** Corporate 1:1 sponsor match already transferred & verified on the bank statement. */
  sponsorMatchedVnd: number
  /** Total actual money received in the bank account (`communityRaisedVnd + sponsorMatchedVnd`). */
  totalResourcesVnd: number
  /** Total verified outgoing disbursements across milestones. */
  disbursedVnd: number
  /** Transparent remaining balance (`totalResourcesVnd - disbursedVnd`). */
  remainingVnd: number
  /** Public donor/backer count represented in the demo scenario. */
  supportersCount: number
  /** Outbound unexplained count (always 0 in this demo: 100% of disbursements have proofs). */
  unexplainedOutCount: number
  /** Inbound transactions missing a reference code and publicly flagged for review. */
  needsReviewCount: number
  /** Illustrative stretch goal amount in VND (`back` crowdfunding demos). */
  stretchGoalVnd?: number
  /** Total illustrative invoice/receipt proof documents attached to disbursements. */
  evidenceDocumentCount: number
}

export interface DemoDecree93Dossier {
  decreeReference: string
  dossierCode: string
  generatedAt: string
  campaignScope: string
  receivingAccountNote: string
  sponsorSectionTitle: string
  sponsorSectionSummary: string
  remainingBalancePlan: string
  legalDisclaimer: string
}

export interface DemoBankAccountInfo {
  bankName: typeof DEMO_BANK_ACCOUNT.bankName
  accountNumber: typeof DEMO_BANK_ACCOUNT.accountNumber
  accountHolder: typeof DEMO_BANK_ACCOUNT.accountHolder
  sampleTransferMemo: string
  qrStampText: typeof DEMO_BANK_ACCOUNT.qrStampText
}

export interface DemoStoryHighlight {
  label: string
  value: string
}

export interface DemoStorySection {
  id: string
  tocLabel: string
  heading: string
  paragraphs: readonly string[]
  highlights?: readonly DemoStoryHighlight[]
  quote?: {
    text: string
    attribution: string
  }
}

export interface DemoCampaignUpdate {
  id: string
  number: number
  publishedAt: string
  authorName: string
  authorRole: string
  title: string
  caption: string
  excerpt: string
  body: readonly string[]
  audience?: "public" | "supporters_only"
}

export interface DemoFaqItem {
  id: string
  question: string
  answer: string
}

export interface DemoCommentReply {
  authorName: string
  authorRole: string
  postedAt: string
  body: string
}

export interface DemoComment {
  id: string
  authorName: string
  badgeLabel?: string
  amountVnd?: number | null
  postedAt: string
  body: string
  reply?: DemoCommentReply
}

export interface DemoDonorSummary {
  id: string
  refCode: string
  name: string
  amountVnd: number
  bookedAt: string
  category: "community_in" | "sponsor_match"
  reconciliationStatus: DemoReconciliationStatus
  memo: string
  isSimulated?: boolean
}

export interface DemoCampaignDataset {
  overview: DemoCampaignOverview
  bankAccount: DemoBankAccountInfo
  /** Fulfilled round(s) and/or active illustrative round for the 1:1 simulator. */
  sponsorMatches: readonly PublicCampaignSponsorMatch[]
  /** Interactive 1:1 simulator round (active, commitment NOT double-counted in ledger totals). */
  simulatorMatch: PublicCampaignSponsorMatch | null
  /** Verified Round 1 corporate match (reconciled on statement), or `null` when none. */
  fulfilledSponsorMatch: PublicCampaignSponsorMatch | null
  /** Creative project reward tiers (`back` projects only; empty array for `give`). */
  rewardTiers: readonly DemoRewardTier[]
  statementRows: readonly DemoStatementRow[]
  milestones: readonly DemoDisbursementMilestone[]
  dossier: DemoDecree93Dossier
  /** Long-form project story sections paired with desktop Sticky TOC navigation. */
  storySections: readonly DemoStorySection[]
  /** Timestamped organizer updates with expandable full prose and modal view. */
  updates: readonly DemoCampaignUpdate[]
  /** Project-specific Vietnamese FAQs rendered inside Radix Accordion. */
  faqs: readonly DemoFaqItem[]
  /** Optional creator risk/fulfillment commitment note (`back` demos). */
  transparentProductionNote?: string
  /** Optional explicit production stages (`back` demos only, matching each project's medium). */
  productionStages?: readonly DemoProductionStage[]
  /** Illustrative community comments/wishes with optional organizer replies. */
  comments: readonly DemoComment[]
}

function toDonorSummary(row: DemoStatementRow): DemoDonorSummary {
  return {
    id: row.id,
    refCode: row.refCode,
    name: row.counterpartyLabel,
    amountVnd: row.amountVnd,
    bookedAt: row.bookedAt,
    category: row.category === "sponsor_match" ? "sponsor_match" : "community_in",
    reconciliationStatus: row.reconciliationStatus,
    memo: row.memo,
    ...(row.isSimulated ? { isSimulated: true } : {}),
  }
}

/**
 * Derives recent inbound donors/supporters directly from a project's reconciled
 * `statementRows` (newest first), keeping right-rail donor summaries 100% consistent
 * with the public statement ledger.
 */
export function getDemoRecentDonors(
  dataset: Pick<DemoCampaignDataset, "statementRows">,
  limit?: number
): DemoDonorSummary[] {
  const inbound = dataset.statementRows
    .filter((row) => row.direction === "in")
    .map(toDonorSummary)
    .sort((a, b) => {
      const timeDiff = Date.parse(b.bookedAt) - Date.parse(a.bookedAt)
      if (timeDiff !== 0) return timeDiff
      return b.refCode.localeCompare(a.refCode)
    })
  return typeof limit === "number" && limit >= 0 ? inbound.slice(0, limit) : inbound
}

/**
 * Derives top inbound donors/supporters directly from a project's reconciled
 * `statementRows` (highest VND amount first, newest tie-break).
 */
export function getDemoTopDonors(
  dataset: Pick<DemoCampaignDataset, "statementRows">,
  limit?: number
): DemoDonorSummary[] {
  const inbound = dataset.statementRows
    .filter((row) => row.direction === "in")
    .map(toDonorSummary)
    .sort((a, b) => {
      const amountDiff = b.amountVnd - a.amountVnd
      if (amountDiff !== 0) return amountDiff
      const timeDiff = Date.parse(b.bookedAt) - Date.parse(a.bookedAt)
      if (timeDiff !== 0) return timeDiff
      return b.refCode.localeCompare(a.refCode)
    })
  return typeof limit === "number" && limit >= 0 ? inbound.slice(0, limit) : inbound
}

/**
 * Normalizes Vietnamese text for instant diacritic-insensitive search:
 * strips NFD combining marks and maps `đ`/`Đ` to `d`.
 */
export function normalizeVietnameseSearch(input: string): string {
  return input
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[đĐ]/g, "d")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim()
}

export const DEMO_STATEMENT_FILTERS: readonly {
  value: DemoStatementFilter
  label: string
}[] = [
  { value: "all", label: "Tất cả" },
  { value: "community_in", label: "Tiền ủng hộ" },
  { value: "sponsor_match", label: "Doanh nghiệp tặng thêm" },
  { value: "disbursement", label: "Đã chi" },
  { value: "needs_review", label: "Chờ xác nhận" },
] as const

export function countStatementRowsByFilter(rows: readonly DemoStatementRow[]): Record<DemoStatementFilter, number> {
  let communityIn = 0
  let sponsorMatch = 0
  let disbursement = 0
  let needsReview = 0

  for (const row of rows) {
    if (row.category === "community_in") communityIn += 1
    if (row.category === "sponsor_match") sponsorMatch += 1
    if (row.category === "disbursement") disbursement += 1
    if (row.reconciliationStatus === "needs_review") needsReview += 1
  }

  return {
    all: rows.length,
    community_in: communityIn,
    sponsor_match: sponsorMatch,
    disbursement,
    needs_review: needsReview,
  }
}

export function filterDemoStatementRows(
  rows: readonly DemoStatementRow[],
  filter: DemoStatementFilter,
  query: string
): DemoStatementRow[] {
  const normalizedQuery = normalizeVietnameseSearch(query)
  const isAmountLikeQuery = /^\d[\d.,\s]*(?:₫|d|vnd)?$/.test(normalizedQuery)
  const queryDigits = isAmountLikeQuery ? normalizedQuery.replace(/\D/g, "") : ""

  return rows.filter((row) => {
    if (filter === "community_in" && row.category !== "community_in") return false
    if (filter === "sponsor_match" && row.category !== "sponsor_match") return false
    if (filter === "disbursement" && row.category !== "disbursement") return false
    if (filter === "needs_review" && row.reconciliationStatus !== "needs_review") return false

    if (!normalizedQuery) return true

    if (queryDigits.length > 0 && String(row.amountVnd) === queryDigits) {
      return true
    }

    const haystack = normalizeVietnameseSearch(
      [row.refCode, row.counterpartyLabel, row.memo, row.voucherCode ?? "", row.auditNote].join(" ")
    )
    return haystack.includes(normalizedQuery)
  })
}

/* -------------------------------------------------------------------------- */
/* Client-Only Interactive <60s Auto-Reconcile & CSR 1:1 Simulation Helpers   */
/* -------------------------------------------------------------------------- */

/** Maximum synthetic contributions per `/trai-nghiem` session before requiring reset. */
export const DEMO_MAX_SIMULATED_STEPS = 20

/** Deterministic illustrative <60s reconciliation durations (seconds) for demo steps. */
export const DEMO_SIMULATED_LATENCY_SECONDS = [14, 18, 22, 16, 19] as const

const MAX_SAFE_BIGINT = BigInt(Number.MAX_SAFE_INTEGER)

function toSafeInt(value: bigint): number | null {
  if (value < 0n || value > MAX_SAFE_BIGINT) return null
  return Number(value)
}

export interface DemoSimulationEntry {
  readonly step: number
  /** Synthetic reference code (`GV-DEMO-901` .. `GV-DEMO-920`). */
  readonly refCode: string
  /** Exact integer VND contribution amount. */
  readonly donationVnd: number
  /** Exact integer VND 1:1 CSR sponsor commitment triggered by this step (0 if none or cap exhausted). */
  readonly sponsorMatchVnd: number
  /** Exact integer VND total combined impact (`donationVnd + sponsorMatchVnd`). */
  readonly totalImpactVnd: number
  /** True when the active 1:1 cap truncated the triggered commitment. */
  readonly cappedByRemaining: boolean
  /** Illustrative <60s reconciliation duration in seconds. */
  readonly reconciledInSeconds: number
  /** Synthetic statement row prepended to the demo statement table. */
  readonly row: DemoStatementRow
}

export interface DemoSimulationState {
  readonly baseDataset: DemoCampaignDataset
  readonly entries: readonly DemoSimulationEntry[]
  readonly overview: DemoCampaignOverview
  readonly simulatorMatch: PublicCampaignSponsorMatch | null
  readonly statementRows: readonly DemoStatementRow[]
}

/** Creates a fresh, immutable simulation state anchored to the static dataset snapshot. */
export function createInitialDemoSimulationState(dataset: DemoCampaignDataset): DemoSimulationState {
  return {
    baseDataset: dataset,
    entries: [],
    overview: dataset.overview,
    simulatorMatch: dataset.simulatorMatch,
    statementRows: dataset.statementRows,
  }
}

/** Resets all client-side simulated rows and totals back to the pristine base dataset. */
export function resetDemoSimulationState(state: DemoSimulationState): DemoSimulationState {
  return createInitialDemoSimulationState(state.baseDataset)
}

/**
 * Pure, 100% client-only simulation step for `/trai-nghiem` (DOS/Give#912).
 *
 * Uses `BigInt` internally for exact integer VND arithmetic and fails closed
 * (returns `state` unchanged) on non-positive, non-integer, overflow, or step-cap
 * inputs. Strictly preserves Give's zero-double-counting rule:
 * - Community donation increases `communityRaisedVnd`, `communityMatchedVnd`,
 *   `totalResourcesVnd`, `remainingVnd`, and `supportersCount`, and prepends a
 *   synthetic `GV-DEMO-9xx` reconciled row to `statementRows`.
 * - Corresponding 1:1 sponsor commitment updates `simulatorMatch`
 *   (`eligible_community_vnd`, `matched_commitment_vnd`, `remaining_cap_vnd`)
 *   WITHOUT double-counting into `overview.sponsorMatchedVnd` or `totalResourcesVnd`.
 */
export function simulateDemoContribution(state: DemoSimulationState, rawDonationVnd: number): DemoSimulationState {
  if (!Number.isSafeInteger(rawDonationVnd) || rawDonationVnd <= 0) return state
  if (state.entries.length >= DEMO_MAX_SIMULATED_STEPS) return state
  const donationVnd = rawDonationVnd

  const amountBig = BigInt(donationVnd)
  const step = state.entries.length + 1
  const refCode = `GV-DEMO-${900 + step}`
  const reconciledInSeconds = DEMO_SIMULATED_LATENCY_SECONDS[(step - 1) % DEMO_SIMULATED_LATENCY_SECONDS.length]

  const baseTimestampMs = Date.parse(state.baseDataset.overview.lastStatementAt)
  const bookedAt = Number.isFinite(baseTimestampMs)
    ? new Date(baseTimestampMs + step * 42_000).toISOString()
    : state.baseDataset.overview.lastStatementAt

  const nextCommunityRaised = toSafeInt(BigInt(state.overview.communityRaisedVnd) + amountBig)
  const nextCommunityMatched = toSafeInt(BigInt(state.overview.communityMatchedVnd) + amountBig)
  const nextTotalResources = toSafeInt(BigInt(state.overview.totalResourcesVnd) + amountBig)
  const nextRemaining = toSafeInt(BigInt(state.overview.remainingVnd) + amountBig)
  if (
    nextCommunityRaised === null ||
    nextCommunityMatched === null ||
    nextTotalResources === null ||
    nextRemaining === null
  ) {
    return state
  }

  let sponsorMatchVnd = 0
  let cappedByRemaining = false
  let nextSimulatorMatch: PublicCampaignSponsorMatch | null = state.simulatorMatch

  if (state.simulatorMatch) {
    const ratioNum =
      Number.isSafeInteger(state.simulatorMatch.ratio_num) && state.simulatorMatch.ratio_num > 0
        ? BigInt(state.simulatorMatch.ratio_num)
        : 1n
    const ratioDen =
      Number.isSafeInteger(state.simulatorMatch.ratio_den) && state.simulatorMatch.ratio_den > 0
        ? BigInt(state.simulatorMatch.ratio_den)
        : 1n
    const remainingCapBig =
      Number.isSafeInteger(state.simulatorMatch.remaining_cap_vnd) && state.simulatorMatch.remaining_cap_vnd > 0
        ? BigInt(state.simulatorMatch.remaining_cap_vnd)
        : 0n

    const rawMatchBig = (amountBig * ratioNum) / ratioDen
    cappedByRemaining = rawMatchBig > remainingCapBig
    const sponsorMatchBig = cappedByRemaining ? remainingCapBig : rawMatchBig

    const safeMatch = toSafeInt(sponsorMatchBig)
    const nextEligible = toSafeInt(BigInt(state.simulatorMatch.eligible_community_vnd) + amountBig)
    const nextMatched = toSafeInt(BigInt(state.simulatorMatch.matched_commitment_vnd) + sponsorMatchBig)
    const nextRemainingCap = toSafeInt(remainingCapBig - sponsorMatchBig)
    if (safeMatch === null || nextEligible === null || nextMatched === null || nextRemainingCap === null) {
      return state
    }

    sponsorMatchVnd = safeMatch
    nextSimulatorMatch = {
      ...state.simulatorMatch,
      eligible_community_vnd: nextEligible,
      matched_commitment_vnd: nextMatched,
      remaining_cap_vnd: nextRemainingCap,
    }
  }

  const totalImpactVnd = toSafeInt(amountBig + BigInt(sponsorMatchVnd))
  if (totalImpactVnd === null) return state

  const ratioLabel = state.simulatorMatch
    ? formatSponsorMatchRatio(state.simulatorMatch.ratio_num, state.simulatorMatch.ratio_den)
    : "1:1"

  const auditNote =
    sponsorMatchVnd > 0
      ? `${DEMO_SAMPLE_BADGE}: Khớp tự động sau ${reconciledInSeconds} giây qua mã ${refCode} và kích hoạt cam kết đối ứng ${ratioLabel} trị giá +${formatVnd(sponsorMatchVnd)} (chỉ cộng vào sổ cái khi doanh nghiệp chuyển khoản thực nhận).`
      : `${DEMO_SAMPLE_BADGE}: Khớp tự động sau ${reconciledInSeconds} giây qua mã ${refCode} vào sao kê công khai (không phát sinh chuyển khoản thật).`

  const row: DemoStatementRow = {
    id: `demo-sim-${state.baseDataset.overview.slug}-${step}`,
    refCode,
    bookedAt,
    direction: "in",
    category: "community_in",
    reconciliationStatus: "reconciled",
    amountVnd: donationVnd,
    counterpartyLabel: `Người ủng hộ mô phỏng #${step} (${DEMO_SAMPLE_BADGE})`,
    memo: `${refCode} MO PHONG DOI SOAT TU DONG DUOI 60 GIAY`,
    milestoneId: null,
    voucherCode: null,
    auditNote,
    isSimulated: true,
  }

  const entry: DemoSimulationEntry = {
    step,
    refCode,
    donationVnd,
    sponsorMatchVnd,
    totalImpactVnd,
    cappedByRemaining,
    reconciledInSeconds,
    row,
  }

  return {
    baseDataset: state.baseDataset,
    entries: [entry, ...state.entries],
    overview: {
      ...state.overview,
      communityRaisedVnd: nextCommunityRaised,
      communityMatchedVnd: nextCommunityMatched,
      totalResourcesVnd: nextTotalResources,
      remainingVnd: nextRemaining,
      supportersCount: state.overview.supportersCount + 1,
      lastStatementAt: bookedAt,
    },
    simulatorMatch: nextSimulatorMatch,
    statementRows: [row, ...state.statementRows],
  }
}
