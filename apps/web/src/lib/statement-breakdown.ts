import type { Db } from "./campaigns"
import { DISBURSEMENT_CATEGORIES, isDisbursementCategory, type DisbursementCategory } from "./statement"

/**
 * Public disbursement breakdown & milestone allocation for
 * `/campaigns/[slug]/statement` (DOS/Give#393).
 *
 * Security & money invariants:
 * - Reads strictly from `give.public_statement` and `give.campaign_milestones`
 *   via an anonymous `dbAs()` client — ZERO `dbService()`, ZERO PII
 *   (`counterparty_name`, `counterparty_account_masked`, `donor_name`,
 *   `purpose`, `recipient`, raw bank account numbers, emails, phone numbers).
 * - VND-only (`asset === "VND"`): non-VND rows are skipped and counted in
 *   `excludedNonVndCount` rather than mixed into VND totals.
 * - Exact `MoneyTotals.disbursed_amount` parity:
 *   - Strictly excludes refunds (`is_refund === true`), own-account transfers
 *     (`own_transfer_id` / `own_transfer_label`), and bank-returned transfer
 *     principals (`returned_by`).
 *   - Accounts for non-zero `return_bank_fee` kept by the bank on returned
 *     outgoing transfers once (outgoing leg only, clamped to `[0, amount]`) so
 *     `totalDisbursedVnd` matches `MoneyTotals.disbursed_amount` to the đồng.
 * - Bounded deterministic pagination (`(booked_at DESC, id DESC)`) with
 *   `PGRST103` handling, row deduplication by `id`, and an honest
 *   `isTruncated` lookahead flag when rows exceed `maxRows`.
 */

/** PostgREST returns at most this many rows per request on Supabase. */
export const STATEMENT_BREAKDOWN_PAGE_SIZE = 1000

/** Hard upper bound on outgoing `give.public_statement` rows scanned per request. */
export const STATEMENT_BREAKDOWN_MAX_ROWS = 5000

/** Minimal zero-PII column list read from `give.public_statement`. */
export const STATEMENT_BREAKDOWN_COLUMNS =
  "id, direction, asset, amount, explained, category, is_refund, " +
  "own_transfer_id, own_transfer_label, returned_by, return_bank_fee, milestone_id"

/** Minimal public column list read from `give.campaign_milestones`. */
export const STATEMENT_BREAKDOWN_MILESTONE_COLUMNS = "id, title, target_amount, sort_order"

/** Non-refund disbursement categories in canonical display tie-break order. */
export const SPENDING_CATEGORIES = [
  "beneficiary",
  "goods",
  "services",
  "logistics",
  "bank_fee",
  "other",
] as const satisfies readonly Exclude<DisbursementCategory, "refund">[]

export type SpendingCategory = (typeof SPENDING_CATEGORIES)[number]

export type BreakdownCategoryKey = SpendingCategory | "uncategorized" | "returned_bank_fee" | "unexplained"

export type BreakdownTone = "primary" | "warning" | "neutral"

export interface StatementBreakdownRow {
  id: string
  direction: string
  asset?: string | null
  amount: number | string | null | undefined
  explained?: boolean | null
  category?: string | null
  is_refund?: boolean | null
  own_transfer_id?: string | null
  own_transfer_label?: string | null
  returned_by?: string | null
  return_bank_fee?: number | string | null
  milestone_id?: string | null
}

export interface StatementBreakdownMilestone {
  id: string
  title: string
  target_amount: number | string | null | undefined
  sort_order: number | string | null | undefined
}

export interface CategoryBreakdownItem {
  key: BreakdownCategoryKey
  /** Known `DISBURSEMENT_CATEGORIES` slug when click-to-filter by `?category=` is valid; null otherwise. */
  category: SpendingCategory | null
  label: string
  amountVnd: number
  transactionCount: number
  /** Whole-number percentage (0..100) of `totalDisbursedVnd`; never 100 when `amountVnd < totalDisbursedVnd`. */
  sharePercent: number
  tone: BreakdownTone
}

export interface MilestoneAllocationItem {
  milestoneId: string
  title: string
  targetAmountVnd: number
  sortOrder: number
  amountVnd: number
  transactionCount: number
  /** Whole-number percentage (0..100) of `totalDisbursedVnd`. */
  sharePercent: number
  /** Floored percentage of `targetAmountVnd` disbursed, or `null` when `targetAmountVnd <= 0`. */
  targetPercent: number | null
}

export interface DisbursementBreakdown {
  /** Total VND outgoing disbursements matching `MoneyTotals.disbursed_amount` semantics. */
  totalDisbursedVnd: number
  /** Total explained VND disbursements (excluding returned bank fees). */
  explainedVnd: number
  /** Total unexplained VND outgoing disbursements. */
  unexplainedVnd: number
  /** Count of unexplained VND outgoing transactions. */
  unexplainedCount: number
  /** Non-zero bank fees kept by banks on returned outgoing transfers (counted in `disbursed_amount`). */
  returnedBankFeeVnd: number
  /** Count of returned outgoing transfers that incurred a non-zero bank fee. */
  returnedBankFeeCount: number
  /** Count of transactions contributing to `totalDisbursedVnd`. */
  totalTransactionCount: number
  /** Non-zero spending categories, optional fallback/fee rows, and unexplained outgoing. */
  categories: CategoryBreakdownItem[]
  /** All campaign milestones in sort order with their allocated explained disbursements. */
  milestones: MilestoneAllocationItem[]
  /** Disbursed VND not allocated to any campaign milestone (includes explained unlinked, unexplained, and return fees). */
  unassignedMilestoneVnd: number
  /** Count of disbursed transactions not allocated to any campaign milestone. */
  unassignedMilestoneCount: number
  /** Whole-number percentage (0..100) of `totalDisbursedVnd` not assigned to a milestone. */
  unassignedMilestoneSharePercent: number
  /** Outgoing rows skipped from VND math because `asset !== "VND"`. */
  excludedNonVndCount: number
  /** Deduplicated outgoing rows scanned from `give.public_statement`. */
  scannedRowCount: number
  /** Row cap applied during pagination. */
  maxRows: number
  /** True when the paginated scan reached `maxRows` and at least one more outgoing row exists. */
  isTruncated: boolean
}

export interface FetchStatementBreakdownRowsOptions {
  pageSize?: number
  maxRows?: number
}

export interface FetchStatementBreakdownRowsResult {
  rows: StatementBreakdownRow[]
  isTruncated: boolean
  maxRows: number
}

export interface ComputeStatementBreakdownOptions {
  isTruncated?: boolean
  maxRows?: number
}

export interface FetchStatementBreakdownOptions extends FetchStatementBreakdownRowsOptions {
  /** Reuse already-fetched milestones to avoid a duplicate query on the same page. */
  milestones?: readonly StatementBreakdownMilestone[]
}

const SPENDING_CATEGORY_ORDER = new Map<SpendingCategory, number>(
  SPENDING_CATEGORIES.map((category, index) => [category, index])
)

/** bigint sums may arrive as strings from PostgREST; rejects NaN, Infinity, and negatives. */
function safeNonNegativeInt(value: number | string | null | undefined): number {
  const n = typeof value === "number" ? value : typeof value === "string" && value.trim() !== "" ? Number(value) : NaN
  return Number.isFinite(n) && n > 0 ? Math.trunc(n) : 0
}

function safeSortOrder(value: number | string | null | undefined): number {
  const n = typeof value === "number" ? value : typeof value === "string" && value.trim() !== "" ? Number(value) : NaN
  return Number.isFinite(n) ? Math.trunc(n) : 0
}

/** Strict VND-only check: rejects non-VND currencies, empty strings, and missing assets. */
function isVndAsset(asset: string | null | undefined): boolean {
  return typeof asset === "string" && asset.trim().toUpperCase() === "VND"
}

function isSpendingCategory(value: string): value is SpendingCategory {
  return isDisbursementCategory(value) && value !== "refund"
}

/**
 * Whole-number share of `part` within `total` (0..100).
 * Never reports `100` when `part < total` so a minor unexplained slice cannot
 * be masked by rounding.
 */
export function computeSharePercent(part: number, total: number): number {
  if (!(total > 0) || !(part > 0)) return 0
  if (part >= total) return 100
  const rounded = Math.round((part * 100) / total)
  return Math.min(99, Math.max(0, rounded))
}

function normalizePositiveInt(value: number | undefined, fallback: number, max?: number): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return fallback
  const floored = Math.max(1, Math.trunc(value))
  return max !== undefined ? Math.min(max, floored) : floored
}

/**
 * Pure aggregation over outgoing `give.public_statement` rows and
 * `give.campaign_milestones` rows.
 */
export function computeStatementBreakdown(
  rows: readonly StatementBreakdownRow[],
  milestones: readonly StatementBreakdownMilestone[] = [],
  options: ComputeStatementBreakdownOptions = {}
): DisbursementBreakdown {
  const seenRowIds = new Set<string>()
  const categoryTotals = new Map<SpendingCategory, { amountVnd: number; count: number }>()
  const milestoneMap = new Map<
    string,
    {
      milestoneId: string
      title: string
      targetAmountVnd: number
      sortOrder: number
      amountVnd: number
      count: number
    }
  >()

  for (const milestone of milestones) {
    if (typeof milestone.id !== "string") continue
    const rawId = milestone.id.trim()
    if (!rawId) continue
    const key = rawId.toLowerCase()
    if (milestoneMap.has(key)) continue
    const title =
      typeof milestone.title === "string" && milestone.title.trim() ? milestone.title.trim() : "Mốc mục tiêu"
    milestoneMap.set(key, {
      milestoneId: rawId,
      title,
      targetAmountVnd: safeNonNegativeInt(milestone.target_amount),
      sortOrder: safeSortOrder(milestone.sort_order),
      amountVnd: 0,
      count: 0,
    })
  }

  let explainedVnd = 0
  let explainedCount = 0
  let unexplainedVnd = 0
  let unexplainedCount = 0
  let uncategorizedVnd = 0
  let uncategorizedCount = 0
  let returnedBankFeeVnd = 0
  let returnedBankFeeCount = 0
  let excludedNonVndCount = 0
  let scannedRowCount = 0

  for (const row of rows) {
    if (typeof row.id !== "string" || !row.id || seenRowIds.has(row.id)) continue
    seenRowIds.add(row.id)

    if (row.direction !== "out") continue
    scannedRowCount += 1

    if (!isVndAsset(row.asset)) {
      excludedNonVndCount += 1
      continue
    }

    // Own-account transfers after an account swap reverse both legs (0 in disbursed_amount).
    if (row.own_transfer_id || row.own_transfer_label) continue

    const amount = safeNonNegativeInt(row.amount)

    // Bank-returned outgoing transfers never count their principal as disbursed
    // (nor toward any category or milestone). Only an explicit bank fee kept by
    // the bank remains in `MoneyTotals.disbursed_amount` (DOS/Give#195).
    if (row.returned_by) {
      const fee = Math.min(amount, safeNonNegativeInt(row.return_bank_fee))
      if (fee > 0) {
        returnedBankFeeVnd += fee
        returnedBankFeeCount += 1
      }
      continue
    }

    // Refunds are reclassified into `refunded_amount`, never `disbursed_amount`.
    if (row.is_refund === true) continue

    if (amount <= 0) continue

    if (row.explained === true) {
      explainedVnd += amount
      explainedCount += 1

      const rawCategory = typeof row.category === "string" ? row.category.trim() : ""
      if (isSpendingCategory(rawCategory)) {
        const current = categoryTotals.get(rawCategory)
        if (current) {
          current.amountVnd += amount
          current.count += 1
        } else {
          categoryTotals.set(rawCategory, { amountVnd: amount, count: 1 })
        }
      } else {
        uncategorizedVnd += amount
        uncategorizedCount += 1
      }

      const rawMilestoneId = typeof row.milestone_id === "string" ? row.milestone_id.trim().toLowerCase() : ""
      const milestoneEntry = rawMilestoneId ? milestoneMap.get(rawMilestoneId) : undefined
      if (milestoneEntry) {
        milestoneEntry.amountVnd += amount
        milestoneEntry.count += 1
      }
    } else {
      unexplainedVnd += amount
      unexplainedCount += 1
    }
  }

  const totalDisbursedVnd = explainedVnd + unexplainedVnd + returnedBankFeeVnd
  const totalTransactionCount = explainedCount + unexplainedCount + returnedBankFeeCount

  const categories: CategoryBreakdownItem[] = [...categoryTotals.entries()]
    .sort(([aKey, aVal], [bKey, bVal]) => {
      if (bVal.amountVnd !== aVal.amountVnd) return bVal.amountVnd - aVal.amountVnd
      return (SPENDING_CATEGORY_ORDER.get(aKey) ?? 99) - (SPENDING_CATEGORY_ORDER.get(bKey) ?? 99)
    })
    .map(([category, stats]) => ({
      key: category,
      category,
      label: DISBURSEMENT_CATEGORIES[category],
      amountVnd: stats.amountVnd,
      transactionCount: stats.count,
      sharePercent: computeSharePercent(stats.amountVnd, totalDisbursedVnd),
      tone: "primary" as const,
    }))

  if (uncategorizedVnd > 0) {
    categories.push({
      key: "uncategorized",
      category: null,
      label: "Chưa phân loại",
      amountVnd: uncategorizedVnd,
      transactionCount: uncategorizedCount,
      sharePercent: computeSharePercent(uncategorizedVnd, totalDisbursedVnd),
      tone: "neutral",
    })
  }

  if (returnedBankFeeVnd > 0) {
    categories.push({
      key: "returned_bank_fee",
      category: null,
      label: "Phí ngân hàng (giao dịch bị trả lại)",
      amountVnd: returnedBankFeeVnd,
      transactionCount: returnedBankFeeCount,
      sharePercent: computeSharePercent(returnedBankFeeVnd, totalDisbursedVnd),
      tone: "neutral",
    })
  }

  if (unexplainedVnd > 0) {
    categories.push({
      key: "unexplained",
      category: null,
      label: "Chưa giải trình",
      amountVnd: unexplainedVnd,
      transactionCount: unexplainedCount,
      sharePercent: computeSharePercent(unexplainedVnd, totalDisbursedVnd),
      tone: "warning",
    })
  }

  const sortedMilestones = [...milestoneMap.values()].sort((a, b) => {
    if (a.sortOrder !== b.sortOrder) return a.sortOrder - b.sortOrder
    if (a.targetAmountVnd !== b.targetAmountVnd) return a.targetAmountVnd - b.targetAmountVnd
    return a.milestoneId.localeCompare(b.milestoneId)
  })

  let allocatedMilestoneVnd = 0
  let allocatedMilestoneCount = 0

  const milestoneItems: MilestoneAllocationItem[] = sortedMilestones.map((item) => {
    allocatedMilestoneVnd += item.amountVnd
    allocatedMilestoneCount += item.count
    return {
      milestoneId: item.milestoneId,
      title: item.title,
      targetAmountVnd: item.targetAmountVnd,
      sortOrder: item.sortOrder,
      amountVnd: item.amountVnd,
      transactionCount: item.count,
      sharePercent: computeSharePercent(item.amountVnd, totalDisbursedVnd),
      targetPercent: item.targetAmountVnd > 0 ? Math.floor((item.amountVnd * 100) / item.targetAmountVnd) : null,
    }
  })

  const unassignedMilestoneVnd = Math.max(0, totalDisbursedVnd - allocatedMilestoneVnd)
  const unassignedMilestoneCount = Math.max(0, totalTransactionCount - allocatedMilestoneCount)

  return {
    totalDisbursedVnd,
    explainedVnd,
    unexplainedVnd,
    unexplainedCount,
    returnedBankFeeVnd,
    returnedBankFeeCount,
    totalTransactionCount,
    categories,
    milestones: milestoneItems,
    unassignedMilestoneVnd,
    unassignedMilestoneCount,
    unassignedMilestoneSharePercent: computeSharePercent(unassignedMilestoneVnd, totalDisbursedVnd),
    excludedNonVndCount,
    scannedRowCount,
    maxRows: normalizePositiveInt(options.maxRows, STATEMENT_BREAKDOWN_MAX_ROWS),
    isTruncated: Boolean(options.isTruncated),
  }
}

/**
 * Deterministically paginates outgoing rows of `give.public_statement` with
 * bounded `.range()` pages, `PGRST103` handling, and a 1-row lookahead at
 * `maxRows` to set `isTruncated` accurately.
 */
export async function fetchStatementBreakdownRows(
  db: Db,
  campaignId: string,
  options: FetchStatementBreakdownRowsOptions = {}
): Promise<FetchStatementBreakdownRowsResult> {
  const pageSize = normalizePositiveInt(options.pageSize, STATEMENT_BREAKDOWN_PAGE_SIZE, STATEMENT_BREAKDOWN_PAGE_SIZE)
  const maxRows = normalizePositiveInt(options.maxRows, STATEMENT_BREAKDOWN_MAX_ROWS)

  const rows: StatementBreakdownRow[] = []
  let hitCap = false

  for (let from = 0; from < maxRows; from += pageSize) {
    const to = Math.min(from + pageSize, maxRows) - 1
    const expected = to - from + 1
    const { data, error } = await db
      .from("public_statement")
      .select(STATEMENT_BREAKDOWN_COLUMNS)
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

    const page = (data ?? []) as unknown as StatementBreakdownRow[]
    rows.push(...page)

    if (page.length < expected) {
      hitCap = false
      break
    }
    if (from + page.length >= maxRows) {
      hitCap = true
      break
    }
  }

  let isTruncated = false
  if (hitCap) {
    const { data, error } = await db
      .from("public_statement")
      .select("id")
      .eq("campaign_id", campaignId)
      .eq("direction", "out")
      .order("booked_at", { ascending: false })
      .order("id", { ascending: false })
      .range(maxRows, maxRows)

    if (error && error.code !== "PGRST103") throw error
    isTruncated = !error && Array.isArray(data) && data.length > 0
  }

  return { rows, isTruncated, maxRows }
}

async function fetchBreakdownMilestones(db: Db, campaignId: string): Promise<StatementBreakdownMilestone[]> {
  const { data, error } = await db
    .from("campaign_milestones")
    .select(STATEMENT_BREAKDOWN_MILESTONE_COLUMNS)
    .eq("campaign_id", campaignId)
    .order("sort_order", { ascending: true })
    .order("target_amount", { ascending: true })
    .order("id", { ascending: true })
  if (error) throw error
  return (data ?? []) as unknown as StatementBreakdownMilestone[]
}

/**
 * Fetches outgoing `give.public_statement` rows (bounded) and
 * `give.campaign_milestones` (when not supplied) using the provided anonymous
 * `dbAs()` client, returning the computed breakdown.
 */
export async function fetchStatementBreakdown(
  db: Db,
  campaignId: string,
  options: FetchStatementBreakdownOptions = {}
): Promise<DisbursementBreakdown> {
  const [fetched, milestones] = await Promise.all([
    fetchStatementBreakdownRows(db, campaignId, options),
    options.milestones !== undefined ? Promise.resolve(options.milestones) : fetchBreakdownMilestones(db, campaignId),
  ])
  return computeStatementBreakdown(fetched.rows, milestones, {
    isTruncated: fetched.isTruncated,
    maxRows: fetched.maxRows,
  })
}
