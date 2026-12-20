import type { Db, Milestone } from "./campaigns"
import { buildCsv, csvFilenameSlug, type CsvCell } from "./csv"
import { formatDate, formatDateTime } from "./format"
import { isUuid } from "./ids"
import {
  categoryLabel,
  DISBURSEMENT_CATEGORIES,
  EXPLAIN_WITHIN_DAYS,
  explanationOverdue,
  isDisbursementCategory,
  listReferenceCodes,
  remainingAmount,
  type DisbursementCategory,
  type ExplainedTransaction,
  type MoneyTotals,
  type OutgoingTransaction,
  type ReturnedBack,
  type ReturnedUnexplained,
} from "./statement"

/**
 * Organizer Disbursement Workbench data, Decree 93/2021 health KPIs,
 * URL-driven Smart Gap Filters, and formula-safe audit CSV helpers
 * (DOS/Give#407).
 *
 * Security, privacy, and money invariants:
 * - Reads exclusively through the caller-authenticated `dbAs(session.accessToken)`
 *   client under RLS with explicit column lists (zero `*`, zero `dbService()`).
 * - Preserves DOS/Give#194 (bank-returned transfers stay separated from
 *   unexplained spending and never count as pending/overdue) and DOS/Give#195
 *   (returned transfers count zero principal in `disbursed_amount`/`refunded_amount`,
 *   while any non-zero bank fee kept by the bank counts in `disbursed_amount`).
 * - Audit CSV exports never select or emit raw bank account numbers, bank
 *   account-holder names, raw transfer memos, or donor names/emails/phones
 *   (refunds include only the opaque `GV...` contribution reference code).
 * - Bounded deterministic pagination (`PGRST103`-safe, deduped by `id`, with
 *   exact lookahead truncation detection up to `DISBURSEMENT_WORKBENCH_MAX_ROWS`).
 */

export const DISBURSEMENT_WORKBENCH_MAX_ROWS = 5_000
export const DISBURSEMENT_WORKBENCH_PAGE_SIZE = 500
const REFERENCE_CODE_CHUNK_SIZE = 100

export const DISBURSEMENT_MISSING_FILTERS = ["evidence", "milestone"] as const
export type DisbursementMissingFilter = (typeof DISBURSEMENT_MISSING_FILTERS)[number]

export const DISBURSEMENT_KIND_FILTERS = ["expense", "refund"] as const
export type DisbursementKindFilter = (typeof DISBURSEMENT_KIND_FILTERS)[number]

export const DISBURSEMENT_MISSING_LABELS: Record<DisbursementMissingFilter, string> = {
  evidence: "Thiếu ảnh chứng từ",
  milestone: "Chưa gắn mốc mục tiêu",
}

export const DISBURSEMENT_KIND_LABELS: Record<DisbursementKindFilter, string> = {
  expense: "Khoản chi",
  refund: "Hoàn tiền",
}

export interface DisbursementWorkbenchFilters {
  category: DisbursementCategory | null
  milestone: string | null
  missing: DisbursementMissingFilter | null
  kind: DisbursementKindFilter | null
}

/**
 * Explicit outgoing columns for the organizer UI workbench.
 * Never selects raw bank account numbers (`account_number` / `counterparty_account`).
 */
const WORKBENCH_OUTGOING_COLUMNS =
  "id, campaign_id, amount, asset, booked_at, booked_date_only, description, counterparty_name, counterparty_account_masked"

/**
 * Minimal zero-PII outgoing columns for explained rows in the audit CSV export:
 * omits `counterparty_name` (bank account-holder name) and raw `description` so
 * donor PII or raw transfer memos cannot leak even at the query layer.
 */
const EXPORT_OUTGOING_COLUMNS =
  "id, campaign_id, amount, asset, booked_at, booked_date_only, counterparty_account_masked"

/**
 * Even stricter projection for unexplained outgoing rows in the audit CSV export:
 * also omits `counterparty_account_masked` because an unexplained transfer may be
 * an unclassified refund to a donor (including an anonymous donor).
 */
const EXPORT_UNEXPLAINED_OUTGOING_COLUMNS = "id, campaign_id, amount, asset, booked_at, booked_date_only"

const WORKBENCH_DISBURSEMENT_COLUMNS =
  "purpose, category, recipient, is_refund, refund_contribution_id, milestone_id, explained_at, " +
  "evidence:disbursement_evidence(id, storage_path, kind, created_at)"

const WORKBENCH_RETURNED_EMBED =
  "returned:returned_transfers!original_transaction_id(linked_at, back:bank_transactions!bank_transaction_id(amount, booked_at))"

type ReturnedBackRow = { linked_at: string; back: { amount: unknown; booked_at: string } | null }
type ReturnedEmbed = ReturnedBackRow | ReturnedBackRow[] | null | undefined

/** PostgREST bigint/numeric columns may arrive as strings. */
function safeNonNegativeAmount(value: unknown): number {
  const n = typeof value === "number" ? value : typeof value === "string" && value.trim() !== "" ? Number(value) : NaN
  return Number.isFinite(n) && n > 0 ? Math.trunc(n) : 0
}

function isVndAsset(asset: string | null | undefined): boolean {
  return typeof asset === "string" && asset.trim().toUpperCase() === "VND"
}

function normalizePositiveInt(value: number | undefined, fallback: number, max?: number): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return fallback
  const floored = Math.max(1, Math.trunc(value))
  return max !== undefined ? Math.min(max, floored) : floored
}

function firstParam(value: string | string[] | undefined): string {
  return (Array.isArray(value) ? value[0] : value)?.trim() ?? ""
}

function readReturned(
  embed: ReturnedEmbed
): { linked: false; back: null } | { linked: true; linked_at: string; back: ReturnedBack | null } {
  const link = Array.isArray(embed) ? embed[0] : embed
  if (!link) return { linked: false, back: null }
  return {
    linked: true,
    linked_at: link.linked_at,
    back: link.back
      ? { amount: safeNonNegativeAmount(link.back.amount), booked_at: link.back.booked_at, linked_at: link.linked_at }
      : null,
  }
}

// ---------------------------------------------------------------------------
// URL-driven Smart Gap Filters
// ---------------------------------------------------------------------------

/** Validates and normalizes workbench query params strictly against allowlists. */
export function parseDisbursementWorkbenchFilters(
  params: Record<string, string | string[] | undefined>
): DisbursementWorkbenchFilters {
  const rawCategory = firstParam(params.category)
  const rawMilestone = firstParam(params.milestone)
  const rawMissing = firstParam(params.missing)
  const rawKind = firstParam(params.kind)

  return {
    category: isDisbursementCategory(rawCategory) ? rawCategory : null,
    milestone: isUuid(rawMilestone) ? rawMilestone.toLowerCase() : null,
    missing: rawMissing === "evidence" || rawMissing === "milestone" ? rawMissing : null,
    kind: rawKind === "expense" || rawKind === "refund" ? rawKind : null,
  }
}

export function countActiveDisbursementFilters(filters: DisbursementWorkbenchFilters): number {
  let count = 0
  if (filters.kind) count += 1
  if (filters.category) count += 1
  if (filters.milestone) count += 1
  if (filters.missing) count += 1
  return count
}

export function hasActiveDisbursementFilters(filters: DisbursementWorkbenchFilters): boolean {
  return countActiveDisbursementFilters(filters) > 0
}

function buildFilterQuery(filters: Partial<DisbursementWorkbenchFilters>): URLSearchParams {
  const params = new URLSearchParams()
  if (filters.kind === "expense" || filters.kind === "refund") params.set("kind", filters.kind)
  if (filters.category && isDisbursementCategory(filters.category)) params.set("category", filters.category)
  if (filters.milestone && isUuid(filters.milestone)) params.set("milestone", filters.milestone.toLowerCase())
  if (filters.missing === "evidence" || filters.missing === "milestone") params.set("missing", filters.missing)
  return params
}

/** Builds a `/quan-ly/chien-dich/[id]/giai-ngan` URL preserving validated active filters. */
export function disbursementWorkbenchHref(
  campaignId: string,
  filters: Partial<DisbursementWorkbenchFilters> = {}
): string {
  const query = buildFilterQuery(filters).toString()
  return `/quan-ly/chien-dich/${campaignId}/giai-ngan${query ? `?${query}` : ""}`
}

/** Builds a `/quan-ly/chien-dich/[id]/giai-ngan/export` URL preserving validated active filters. */
export function disbursementExportHref(
  campaignId: string,
  filters: Partial<DisbursementWorkbenchFilters> = {}
): string {
  const query = buildFilterQuery(filters).toString()
  return `/quan-ly/chien-dich/${campaignId}/giai-ngan/export${query ? `?${query}` : ""}`
}

/** Safe ASCII `Content-Disposition` filename restricted to `[a-z0-9-]`. */
export function disbursementExportFilename(
  campaign: { slug?: string | null; id: string },
  filters: Partial<DisbursementWorkbenchFilters> = {}
): string {
  const baseSlug = csvFilenameSlug(campaign.slug || campaign.id, "giai-trinh")
  const parts = ["giai-trinh", baseSlug]
  if (filters.kind === "expense" || filters.kind === "refund") parts.push(filters.kind)
  if (filters.category && isDisbursementCategory(filters.category)) parts.push(filters.category)
  if (filters.missing === "evidence" || filters.missing === "milestone") parts.push(`thieu-${filters.missing}`)
  if (filters.milestone && isUuid(filters.milestone)) parts.push("moc")
  return `${csvFilenameSlug(parts.join("-"), "giai-trinh")}.csv`
}

// ---------------------------------------------------------------------------
// Evidence, Milestone & Returned-Transfer Accounting Helpers
// ---------------------------------------------------------------------------

/** Counts evidence images that staff have not hidden from the public statement. */
export function visibleEvidenceCount(
  tx: Pick<ExplainedTransaction, "disbursement">,
  hiddenEvidenceIds: ReadonlySet<string>
): number {
  let visible = 0
  for (const item of tx.disbursement.evidence) {
    if (!hiddenEvidenceIds.has(item.id)) visible += 1
  }
  return visible
}

/**
 * True when an explained disbursement (expense or refund) has not been returned
 * by the bank and currently has zero visible (non-hidden) evidence images.
 */
export function isMissingEvidence(
  tx: Pick<ExplainedTransaction, "disbursement" | "returned">,
  hiddenEvidenceIds: ReadonlySet<string>
): boolean {
  if (tx.returned !== null) return false
  return visibleEvidenceCount(tx, hiddenEvidenceIds) === 0
}

/**
 * True when an explained non-refund disbursement has not been returned by the
 * bank and is not linked to any campaign milestone.
 */
export function isMissingMilestone(tx: Pick<ExplainedTransaction, "disbursement" | "returned">): boolean {
  if (tx.returned !== null || tx.disbursement.is_refund) return false
  return !tx.disbursement.milestone_id
}

/** Bank fee kept on a returned outgoing transfer, clamped to `[0, amount]`. */
export function returnedTransferFee(amount: number, returned: Pick<ReturnedBack, "amount"> | null): number {
  if (!returned) return 0
  const gross = safeNonNegativeAmount(amount)
  const back = Math.min(gross, safeNonNegativeAmount(returned.amount))
  return Math.max(0, gross - back)
}

/** Filters explained disbursements conjunctively against the active Smart Gap Filters. */
export function filterExplainedDisbursements(
  rows: readonly ExplainedTransaction[],
  filters: DisbursementWorkbenchFilters,
  hiddenEvidenceIds: ReadonlySet<string>
): ExplainedTransaction[] {
  if (!hasActiveDisbursementFilters(filters)) return [...rows]

  return rows.filter((tx) => {
    if (filters.kind === "expense" && tx.disbursement.is_refund) return false
    if (filters.kind === "refund" && !tx.disbursement.is_refund) return false
    if (filters.category !== null && tx.disbursement.category !== filters.category) return false
    if (filters.milestone !== null) {
      const txMilestone = tx.disbursement.milestone_id?.trim().toLowerCase() ?? null
      if (txMilestone !== filters.milestone) return false
    }
    if (filters.missing === "evidence" && !isMissingEvidence(tx, hiddenEvidenceIds)) return false
    if (filters.missing === "milestone" && !isMissingMilestone(tx)) return false
    return true
  })
}

// ---------------------------------------------------------------------------
// Disbursement Health KPI Computation
// ---------------------------------------------------------------------------

export interface DisbursementHealthSummary {
  /** Authoritative remaining disbursable balance (`paid - disbursed - refunded`), or null when non-public/unavailable. */
  remainingDisbursableVnd: number | null
  /** Total disbursed VND (authoritative ledger figure when available, else computed preserving #194 & #195). */
  totalDisbursedVnd: number
  /** Total refunded VND (authoritative ledger figure when available, else computed excluding returned refunds #195). */
  totalRefundedVnd: number
  /** Bank fees kept on returned outgoing transfers (counted in `totalDisbursedVnd` per #195). */
  returnedBankFeeVnd: number
  /** Pending unexplained outgoing transactions (strictly excluding bank-returned transfers per #194). */
  pendingUnexplainedCount: number
  pendingUnexplainedAmountVnd: number
  /** Pending unexplained transactions strictly older than 7 days (`EXPLAIN_WITHIN_DAYS`, Decree 93/2021). */
  overdueUnexplainedCount: number
  overdueUnexplainedAmountVnd: number
  /** Unexplained outgoing transfers returned by the bank (separated per #194, never counted as pending). */
  returnedUnexplainedCount: number
  /** Explained outgoing transfers returned by the bank. */
  returnedExplainedCount: number
  /** Non-returned explained disbursements with 0 visible (non-hidden) evidence images. */
  explainedMissingEvidenceCount: number
  /** Non-returned, non-refund explained disbursements with no linked milestone. */
  explainedMissingMilestoneCount: number
  /** Total explained rows scanned (before UI display cap). */
  explainedTotalCount: number
  /** Whether the paginated scan hit the 5,000-row cap on either unexplained or explained rows. */
  isTruncated: boolean
  pendingTruncated: boolean
  explainedTruncated: boolean
  maxRows: number
  /** Whether `totalDisbursedVnd` / `remainingDisbursableVnd` came from `give.public_campaigns` or local rows. */
  totalsSource: "ledger" | "computed"
}

export interface ComputeDisbursementHealthInput {
  totals: MoneyTotals | null
  pending: readonly OutgoingTransaction[]
  returnedUnexplained: readonly ReturnedUnexplained[]
  explained: readonly ExplainedTransaction[]
  hiddenEvidenceIds: ReadonlySet<string>
  now?: Date
  pendingTruncated?: boolean
  explainedTruncated?: boolean
  maxRows?: number
}

/**
 * Pure computation of the Disbursement Health KPI Strip.
 *
 * Accounting guarantees:
 * - Preserves `#194`: `returnedUnexplained` is tracked separately and NEVER added
 *   to `pendingUnexplainedCount`, `pendingUnexplainedAmountVnd`, or `overdueUnexplainedCount`.
 * - Preserves `#195`: returned transfers (both expenses and refunds) contribute `0`
 *   principal to `disbursed` and `0` to `refunded`, while any non-zero bank fee
 *   kept by the bank is counted in `totalDisbursedVnd`.
 * - Honest counts: gap counts are computed across ALL loaded explained rows (up to
 *   `maxRows`, independent of the UI's 100-row card render cap), with `isTruncated`
 *   signalling when the underlying table exceeds `maxRows`.
 */
export function computeDisbursementHealth({
  totals,
  pending,
  returnedUnexplained,
  explained,
  hiddenEvidenceIds,
  now = new Date(),
  pendingTruncated = false,
  explainedTruncated = false,
  maxRows = DISBURSEMENT_WORKBENCH_MAX_ROWS,
}: ComputeDisbursementHealthInput): DisbursementHealthSummary {
  let pendingUnexplainedAmountVnd = 0
  let overdueUnexplainedCount = 0
  let overdueUnexplainedAmountVnd = 0

  for (const tx of pending) {
    const vnd = isVndAsset(tx.asset) ? safeNonNegativeAmount(tx.amount) : 0
    pendingUnexplainedAmountVnd += vnd
    if (explanationOverdue(tx.booked_at, now)) {
      overdueUnexplainedCount += 1
      overdueUnexplainedAmountVnd += vnd
    }
  }

  let explainedExpenseVnd = 0
  let explainedRefundVnd = 0
  let returnedBankFeeVnd = 0
  let returnedExplainedCount = 0
  let explainedMissingEvidenceCount = 0
  let explainedMissingMilestoneCount = 0

  for (const tx of explained) {
    const vnd = isVndAsset(tx.asset) ? safeNonNegativeAmount(tx.amount) : 0

    if (tx.returned !== null) {
      returnedExplainedCount += 1
      if (isVndAsset(tx.asset)) {
        returnedBankFeeVnd += returnedTransferFee(tx.amount, tx.returned)
      }
      continue
    }

    if (tx.disbursement.is_refund) {
      explainedRefundVnd += vnd
    } else {
      explainedExpenseVnd += vnd
    }

    if (isMissingEvidence(tx, hiddenEvidenceIds)) {
      explainedMissingEvidenceCount += 1
    }
    if (isMissingMilestone(tx)) {
      explainedMissingMilestoneCount += 1
    }
  }

  // Returned unexplained transfers with a known bank fee also retain that fee in disbursed_amount.
  let returnedUnexplainedFeeVnd = 0
  for (const tx of returnedUnexplained) {
    if (tx.returned !== null && isVndAsset(tx.asset)) {
      returnedUnexplainedFeeVnd += returnedTransferFee(tx.amount, tx.returned)
    }
  }
  const totalReturnedBankFeeVnd = returnedBankFeeVnd + returnedUnexplainedFeeVnd

  const hasLedgerTotals = totals !== null && isVndAsset(totals.asset)
  const remainingDisbursableVnd = hasLedgerTotals ? remainingAmount(totals) : null
  // Exact parity with `MoneyTotals.disbursed_amount` (see `explainedOutAmount` in
  // `statement.ts` and `computeStatementBreakdown` in `statement-breakdown.ts`):
  // `disbursed_amount` covers all non-refund, non-own-transfer, non-returned
  // outgoing spending (explained + pending unexplained) plus any bank fees
  // retained on returned outgoing transfers (#194 / #195).
  const totalDisbursedVnd = hasLedgerTotals
    ? safeNonNegativeAmount(totals.disbursed_amount)
    : explainedExpenseVnd + pendingUnexplainedAmountVnd + totalReturnedBankFeeVnd
  const totalRefundedVnd = hasLedgerTotals ? safeNonNegativeAmount(totals.refunded_amount) : explainedRefundVnd

  return {
    remainingDisbursableVnd,
    totalDisbursedVnd,
    totalRefundedVnd,
    returnedBankFeeVnd: totalReturnedBankFeeVnd,
    pendingUnexplainedCount: pending.length,
    pendingUnexplainedAmountVnd,
    overdueUnexplainedCount,
    overdueUnexplainedAmountVnd,
    returnedUnexplainedCount: returnedUnexplained.length,
    returnedExplainedCount,
    explainedMissingEvidenceCount,
    explainedMissingMilestoneCount,
    explainedTotalCount: explained.length,
    isTruncated: pendingTruncated || explainedTruncated,
    pendingTruncated,
    explainedTruncated,
    maxRows: normalizePositiveInt(maxRows, DISBURSEMENT_WORKBENCH_MAX_ROWS),
    totalsSource: hasLedgerTotals ? "ledger" : "computed",
  }
}

// ---------------------------------------------------------------------------
// Bounded Deterministic Paginated Loaders (caller-scoped dbAs only)
// ---------------------------------------------------------------------------

export interface PaginatedFetchOptions {
  pageSize?: number
  maxRows?: number
  /** Omit `counterparty_name` and `description` when loading solely for CSV export. */
  exportMinimal?: boolean
}

export interface PaginatedUnexplainedResult {
  pending: OutgoingTransaction[]
  returned: ReturnedUnexplained[]
  isTruncated: boolean
}

export interface PaginatedExplainedResult {
  rows: ExplainedTransaction[]
  isTruncated: boolean
}

/**
 * Deterministically paginates unexplained outgoing transactions of a campaign
 * (`(booked_at ASC, id ASC)`), `PGRST103`-safe, deduped by `id`, up to `maxRows`
 * with a 1-row lookahead for exact truncation detection.
 *
 * Splits bank-returned transfers (`#194`) into `returned` so they never count
 * as pending or overdue spending.
 */
export async function listUnexplainedOutgoingPaginated(
  db: Db,
  campaignId: string,
  options: PaginatedFetchOptions = {}
): Promise<PaginatedUnexplainedResult> {
  const pageSize = normalizePositiveInt(
    options.pageSize,
    DISBURSEMENT_WORKBENCH_PAGE_SIZE,
    DISBURSEMENT_WORKBENCH_PAGE_SIZE
  )
  const maxRows = normalizePositiveInt(options.maxRows, DISBURSEMENT_WORKBENCH_MAX_ROWS)
  const outgoingCols = options.exportMinimal ? EXPORT_UNEXPLAINED_OUTGOING_COLUMNS : WORKBENCH_OUTGOING_COLUMNS
  const select = `${outgoingCols}, disbursements(bank_transaction_id), own_out:own_account_transfers!out_transaction_id(id), ${WORKBENCH_RETURNED_EMBED}`

  const pending: OutgoingTransaction[] = []
  const returned: ReturnedUnexplained[] = []
  const seenIds = new Set<string>()
  let totalUnique = 0
  let hitCap = false
  let overflowed = false

  type Row = OutgoingTransaction & {
    disbursements?: unknown
    own_out?: unknown
    returned?: ReturnedEmbed
  }

  for (let from = 0; from < maxRows; from += pageSize) {
    const to = Math.min(from + pageSize, maxRows) - 1
    const expected = to - from + 1
    const { data, error } = await db
      .from("bank_transactions")
      .select(select)
      .eq("campaign_id", campaignId)
      .eq("direction", "out")
      .is("disbursements", null)
      .is("own_out", null)
      .order("booked_at", { ascending: true })
      .order("id", { ascending: true })
      .range(from, to)

    if (error?.code === "PGRST103") {
      hitCap = false
      break
    }
    if (error) throw error

    const page = (data ?? []) as unknown as Row[]
    for (const { disbursements: _d, own_out: _o, returned: retEmbed, ...rawTx } of page) {
      if (typeof rawTx.id !== "string" || !rawTx.id || seenIds.has(rawTx.id)) continue
      if (totalUnique >= maxRows) {
        overflowed = true
        break
      }
      seenIds.add(rawTx.id)
      totalUnique += 1
      const tx: OutgoingTransaction = {
        id: rawTx.id,
        campaign_id: rawTx.campaign_id,
        amount: safeNonNegativeAmount(rawTx.amount),
        asset: rawTx.asset,
        booked_at: rawTx.booked_at,
        booked_date_only: Boolean(rawTx.booked_date_only),
        description: rawTx.description ?? null,
        counterparty_name: rawTx.counterparty_name ?? null,
        counterparty_account_masked: rawTx.counterparty_account_masked ?? null,
      }
      const link = readReturned(retEmbed)
      if (link.linked) {
        returned.push({ ...tx, returned: link.back, linked_at: link.linked_at })
      } else {
        pending.push(tx)
      }
    }

    if (overflowed || page.length < expected) {
      hitCap = overflowed
      break
    }
    if (from + page.length >= maxRows) {
      hitCap = true
      break
    }
  }

  let isTruncated = overflowed
  if (hitCap && !isTruncated) {
    const { data, error } = await db
      .from("bank_transactions")
      .select("id, disbursements(bank_transaction_id), own_out:own_account_transfers!out_transaction_id(id)")
      .eq("campaign_id", campaignId)
      .eq("direction", "out")
      .is("disbursements", null)
      .is("own_out", null)
      .order("booked_at", { ascending: true })
      .order("id", { ascending: true })
      .range(maxRows, maxRows)

    if (error && error.code !== "PGRST103") throw error
    isTruncated = !error && Array.isArray(data) && data.length > 0
  }

  return { pending, returned, isTruncated }
}

/**
 * Deterministically paginates explained outgoing transactions of a campaign
 * (`(booked_at DESC, id DESC)`), `PGRST103`-safe, deduped by `id`, up to `maxRows`
 * with a 1-row lookahead for exact truncation detection.
 */
export async function listExplainedOutgoingPaginated(
  db: Db,
  campaignId: string,
  options: PaginatedFetchOptions = {}
): Promise<PaginatedExplainedResult> {
  const pageSize = normalizePositiveInt(
    options.pageSize,
    DISBURSEMENT_WORKBENCH_PAGE_SIZE,
    DISBURSEMENT_WORKBENCH_PAGE_SIZE
  )
  const maxRows = normalizePositiveInt(options.maxRows, DISBURSEMENT_WORKBENCH_MAX_ROWS)
  const outgoingCols = options.exportMinimal ? EXPORT_OUTGOING_COLUMNS : WORKBENCH_OUTGOING_COLUMNS
  const select = `${outgoingCols}, disbursement:disbursements!inner(${WORKBENCH_DISBURSEMENT_COLUMNS}), ${WORKBENCH_RETURNED_EMBED}`

  const rows: ExplainedTransaction[] = []
  const seenIds = new Set<string>()
  let hitCap = false
  let overflowed = false

  type Row = Omit<ExplainedTransaction, "returned"> & { returned?: ReturnedEmbed }

  for (let from = 0; from < maxRows; from += pageSize) {
    const to = Math.min(from + pageSize, maxRows) - 1
    const expected = to - from + 1
    const { data, error } = await db
      .from("bank_transactions")
      .select(select)
      .eq("campaign_id", campaignId)
      .eq("direction", "out")
      .order("booked_at", { ascending: false })
      .order("id", { ascending: false })
      .range(from, to)

    if (error?.code === "PGRST103") {
      hitCap = false
      break
    }
    if (error) throw error

    const page = (data ?? []) as unknown as Row[]
    for (const { returned: retEmbed, ...rawTx } of page) {
      if (typeof rawTx.id !== "string" || !rawTx.id || seenIds.has(rawTx.id)) continue
      if (rows.length >= maxRows) {
        overflowed = true
        break
      }
      seenIds.add(rawTx.id)
      rows.push({
        id: rawTx.id,
        campaign_id: rawTx.campaign_id,
        amount: safeNonNegativeAmount(rawTx.amount),
        asset: rawTx.asset,
        booked_at: rawTx.booked_at,
        booked_date_only: Boolean(rawTx.booked_date_only),
        description: rawTx.description ?? null,
        counterparty_name: rawTx.counterparty_name ?? null,
        counterparty_account_masked: rawTx.counterparty_account_masked ?? null,
        disbursement: {
          ...rawTx.disbursement,
          evidence: Array.isArray(rawTx.disbursement?.evidence) ? rawTx.disbursement.evidence : [],
        },
        returned: readReturned(retEmbed).back,
      })
    }

    if (overflowed || page.length < expected) {
      hitCap = overflowed
      break
    }
    if (from + page.length >= maxRows) {
      hitCap = true
      break
    }
  }

  let isTruncated = overflowed
  if (hitCap && !isTruncated) {
    const { data, error } = await db
      .from("bank_transactions")
      .select("id, disbursement:disbursements!inner(bank_transaction_id)")
      .eq("campaign_id", campaignId)
      .eq("direction", "out")
      .order("booked_at", { ascending: false })
      .order("id", { ascending: false })
      .range(maxRows, maxRows)

    if (error && error.code !== "PGRST103") throw error
    isTruncated = !error && Array.isArray(data) && data.length > 0
  }

  return { rows, isTruncated }
}

/**
 * Fetches opaque `GV...` contribution reference codes in chunks of 100 IDs
 * so large exports never build overlong PostgREST `.in(...)` URLs.
 */
export async function listReferenceCodesChunked(
  db: Db,
  campaignId: string,
  contributionIds: readonly string[]
): Promise<Map<string, string>> {
  const uniqueIds = [...new Set(contributionIds.filter((id) => typeof id === "string" && id.length > 0))]
  const codes = new Map<string, string>()
  for (let i = 0; i < uniqueIds.length; i += REFERENCE_CODE_CHUNK_SIZE) {
    const chunk = uniqueIds.slice(i, i + REFERENCE_CODE_CHUNK_SIZE)
    const part = await listReferenceCodes(db, campaignId, chunk)
    for (const [id, code] of part) codes.set(id, code)
  }
  return codes
}

// ---------------------------------------------------------------------------
// Owner-Only Audit CSV Builder (UTF-8 BOM + RFC-4180 + DDE-safe, Zero PII)
// ---------------------------------------------------------------------------

export const DISBURSEMENT_AUDIT_CSV_HEADERS = [
  "Mã giao dịch",
  "Thời gian giao dịch (ISO)",
  "Thời gian hiển thị",
  "Trạng thái xử lý",
  "Phân loại",
  "Số tiền gốc (VND)",
  "Số tiền hoàn về ngân hàng (VND)",
  "Phí ngân hàng giữ lại (VND)",
  "Số tiền tính vào tổng đã chi (VND)",
  "Số tiền tính vào tổng đã hoàn (VND)",
  "Danh mục chi",
  "Người nhận công khai",
  "TK đối tác (đã che)",
  "Mục đích giải trình",
  "Mốc mục tiêu",
  "Mã lượt ủng hộ hoàn tiền",
  "Số chứng từ hiển thị",
  "Số chứng từ bị ẩn",
  "Thời gian giải trình (ISO)",
  "Cảnh báo tuân thủ",
] as const

export interface BuildDisbursementAuditCsvInput {
  pending: readonly OutgoingTransaction[]
  returnedUnexplained: readonly ReturnedUnexplained[]
  explained: readonly ExplainedTransaction[]
  milestones: readonly Pick<Milestone, "id" | "title">[]
  refundCodes: ReadonlyMap<string, string>
  hiddenEvidenceIds: ReadonlySet<string>
  now?: Date
  maxRows?: number
}

export interface BuildDisbursementAuditCsvResult {
  csv: string
  rowCount: number
  truncated: boolean
}

function displayedBookedTime(tx: Pick<OutgoingTransaction, "booked_at" | "booked_date_only">): string {
  return tx.booked_date_only ? formatDate(tx.booked_at) : formatDateTime(tx.booked_at)
}

function pendingCsvRow(tx: OutgoingTransaction, now: Date): CsvCell[] {
  const overdue = explanationOverdue(tx.booked_at, now)
  const isVnd = isVndAsset(tx.asset)
  const amount = safeNonNegativeAmount(tx.amount)
  const alerts: string[] = [
    overdue
      ? `Quá hạn giải trình ${EXPLAIN_WITHIN_DAYS} ngày (Nghị định 93/2021)`
      : `Cần giải trình trong ${EXPLAIN_WITHIN_DAYS} ngày`,
  ]
  if (!isVnd) alerts.push(`Giao dịch không phải VND (${tx.asset || "không rõ"})`)

  return [
    tx.id,
    tx.booked_at,
    displayedBookedTime(tx),
    overdue ? `Chưa giải trình (quá hạn > ${EXPLAIN_WITHIN_DAYS} ngày)` : "Chưa giải trình",
    "Chưa giải trình",
    isVnd ? amount : "",
    isVnd ? 0 : "",
    isVnd ? 0 : "",
    isVnd ? amount : "",
    isVnd ? 0 : "",
    "",
    "",
    // Privacy defense-in-depth: never emit counterparty_account_masked on
    // unexplained rows (an unexplained transfer could be an unclassified refund
    // to an anonymous donor — mirrors `give.public_statement`).
    "",
    "",
    "",
    "",
    0,
    0,
    "",
    alerts.join("; "),
  ]
}

function returnedUnexplainedCsvRow(tx: ReturnedUnexplained): CsvCell[] {
  const isVnd = isVndAsset(tx.asset)
  const amount = safeNonNegativeAmount(tx.amount)
  const returnedBackVnd = tx.returned ? Math.min(amount, safeNonNegativeAmount(tx.returned.amount)) : 0
  const feeVnd = returnedTransferFee(amount, tx.returned)
  const alerts = ["Give đang xử lý giao dịch bị ngân hàng trả lại"]
  if (!isVnd) alerts.push(`Giao dịch không phải VND (${tx.asset || "không rõ"})`)

  return [
    tx.id,
    tx.booked_at,
    displayedBookedTime(tx),
    "Bị ngân hàng trả lại (chưa giải trình)",
    "Bị ngân hàng trả lại",
    isVnd ? amount : "",
    isVnd ? returnedBackVnd : "",
    isVnd ? feeVnd : "",
    isVnd ? feeVnd : "",
    isVnd ? 0 : "",
    "",
    "",
    // Privacy defense-in-depth: withhold counterparty_account_masked until explained.
    "",
    "",
    "",
    "",
    0,
    0,
    "",
    alerts.join("; "),
  ]
}

function explainedCsvRow(
  tx: ExplainedTransaction,
  milestoneById: ReadonlyMap<string, string>,
  refundCodes: ReadonlyMap<string, string>,
  hiddenEvidenceIds: ReadonlySet<string>
): CsvCell[] {
  const isVnd = isVndAsset(tx.asset)
  const amount = safeNonNegativeAmount(tx.amount)
  const isRefund = tx.disbursement.is_refund
  const isReturned = tx.returned !== null
  const returnedBackVnd = tx.returned ? Math.min(amount, safeNonNegativeAmount(tx.returned.amount)) : 0
  const feeVnd = returnedTransferFee(amount, tx.returned)

  // Preserves DOS/Give#72 & DOS/Give#195 accounting semantics:
  // - Returned transfers (expense or refund) count 0 principal in disbursed/refunded,
  //   while any bank fee kept counts in `disbursed_amount`.
  // - Non-returned refunds count in `refunded_amount`, 0 in `disbursed_amount`.
  // - Non-returned expenses count in `disbursed_amount`, 0 in `refunded_amount`.
  const countedDisbursedVnd = isReturned ? feeVnd : isRefund ? 0 : amount
  const countedRefundedVnd = isReturned ? 0 : isRefund ? amount : 0

  const statusLabel = isReturned ? "Bị ngân hàng trả lại" : "Đã giải trình"
  const kindLabel = isReturned
    ? isRefund
      ? "Hoàn tiền (bị trả lại)"
      : "Khoản chi (bị trả lại)"
    : isRefund
      ? "Hoàn tiền"
      : "Khoản chi"

  const visibleCount = visibleEvidenceCount(tx, hiddenEvidenceIds)
  const hiddenCount = Math.max(0, tx.disbursement.evidence.length - visibleCount)

  // Privacy invariant: NEVER export recipient or masked counterparty account on refunds
  // (only the opaque GV... contribution reference code is emitted).
  const publicRecipient = isRefund ? "" : (tx.disbursement.recipient ?? "")
  const maskedAccount = isRefund ? "" : (tx.counterparty_account_masked ?? "")
  const milestoneTitle =
    !isRefund && tx.disbursement.milestone_id
      ? (milestoneById.get(tx.disbursement.milestone_id.toLowerCase()) ?? "")
      : ""
  const refundCode =
    isRefund && tx.disbursement.refund_contribution_id
      ? (refundCodes.get(tx.disbursement.refund_contribution_id) ?? "")
      : ""

  const alerts: string[] = []
  if (isReturned && isRefund) {
    alerts.push("Hoàn tiền chưa đến người ủng hộ; cần chuyển hoàn lại đủ số tiền gốc")
  } else if (!isReturned) {
    if (visibleCount === 0) alerts.push("Thiếu ảnh chứng từ")
    if (milestoneById.size > 0 && !isRefund && !tx.disbursement.milestone_id) {
      alerts.push("Chưa gắn mốc mục tiêu")
    }
  }
  if (!isVnd) alerts.push(`Giao dịch không phải VND (${tx.asset || "không rõ"})`)

  return [
    tx.id,
    tx.booked_at,
    displayedBookedTime(tx),
    statusLabel,
    kindLabel,
    isVnd ? amount : "",
    isVnd ? returnedBackVnd : "",
    isVnd ? feeVnd : "",
    isVnd ? countedDisbursedVnd : "",
    isVnd ? countedRefundedVnd : "",
    categoryLabel(tx.disbursement.category) ?? "",
    publicRecipient,
    maskedAccount,
    tx.disbursement.purpose,
    milestoneTitle,
    refundCode,
    visibleCount,
    hiddenCount,
    tx.disbursement.explained_at,
    alerts.join("; "),
  ]
}

/**
 * Builds the UTF-8 BOM + RFC-4180 formula-safe disbursement audit CSV.
 * Deduplicates rows by transaction `id` and enforces the `maxRows` cap.
 */
export function buildDisbursementAuditCsv({
  pending,
  returnedUnexplained,
  explained,
  milestones,
  refundCodes,
  hiddenEvidenceIds,
  now = new Date(),
  maxRows = DISBURSEMENT_WORKBENCH_MAX_ROWS,
}: BuildDisbursementAuditCsvInput): BuildDisbursementAuditCsvResult {
  const cap = normalizePositiveInt(maxRows, DISBURSEMENT_WORKBENCH_MAX_ROWS)
  const milestoneById = new Map<string, string>()
  for (const m of milestones) {
    if (typeof m.id === "string" && m.id.trim()) {
      milestoneById.set(m.id.trim().toLowerCase(), m.title)
    }
  }

  const seenIds = new Set<string>()
  const dataRows: CsvCell[][] = []
  let truncated = false

  const tryPush = (id: string, build: () => CsvCell[]) => {
    if (!id || seenIds.has(id)) return
    seenIds.add(id)
    if (dataRows.length >= cap) {
      truncated = true
      return
    }
    dataRows.push(build())
  }

  for (const tx of pending) tryPush(tx.id, () => pendingCsvRow(tx, now))
  for (const tx of returnedUnexplained) tryPush(tx.id, () => returnedUnexplainedCsvRow(tx))
  for (const tx of explained) {
    tryPush(tx.id, () => explainedCsvRow(tx, milestoneById, refundCodes, hiddenEvidenceIds))
  }

  return {
    csv: buildCsv([DISBURSEMENT_AUDIT_CSV_HEADERS, ...dataRows]),
    rowCount: dataRows.length,
    truncated,
  }
}

export { DISBURSEMENT_CATEGORIES }
