import type { Db } from "./campaigns"
import { buildCsv, csvFilenameSlug, type CsvCell } from "./csv"
import {
  listSucceededBackCampaigns,
  paymentRequestsStopped,
  STOP_PUBLIC_NOTE_MAX,
  STOP_REASON_MAX,
  type SucceededBackCampaign,
} from "./payment-requests"

/**
 * Admin Payment Requests & Fraud-Stop Governance Workbench 2.0
 * (`/admin/payment-requests` and `GET /admin/payment-requests/export`, DOS/Give#468).
 *
 * Security & privacy invariants:
 * - Strictly caller-authenticated `dbAs(session.accessToken)` ONLY (ZERO `dbService()`).
 * - Reuses `listSucceededBackCampaigns(db)` and `STOP_PUBLIC_NOTE_MAX` / `STOP_REASON_MAX`
 *   from `@/lib/payment-requests`.
 * - CSV exports emit UTF-8 BOM, RFC-4180 quoting, and DDE formula neutralization
 *   covering `=`, `+`, `-`, `@`, `\t`, `\r`, `\n` (including after leading
 *   whitespace, control, or invisible format characters), with zero internal
 *   audit reasons or user PII.
 */

export { STOP_PUBLIC_NOTE_MAX, STOP_REASON_MAX }

/** Roles allowed to govern payment requests (matches `actions.ts` and `give.set_payment_requests_stopped`). */
export const PAYMENT_REQUESTS_ROLES = ["moderator", "admin"] as const

/**
 * Strict RBAC check for `/admin/payment-requests` and `/admin/payment-requests/export`.
 * Unlike `isStaff(db)` (which swallows errors into `false`), this throws PostgREST/JWT/DB
 * errors so expired JWTs (`PGRST301`/`PGRST303`) cleanly redirect to login / return `401`
 * and DB outages fail closed (`error.tsx` / `503`) instead of masquerading as `404`/`403`.
 */
export async function isPaymentRequestsStaffStrict(db: Db): Promise<boolean> {
  const { data, error } = await db.rpc("is_admin", { p_roles: [...PAYMENT_REQUESTS_ROLES] })
  if (error) throw error
  return data === true
}

/** Default limit matching `listSucceededBackCampaigns(db)` (200 succeeded back campaigns). */
export const ADMIN_PAYMENT_REQUESTS_LIMIT = 200

/** Max length accepted for the URL `q` search query. */
export const ADMIN_PAYMENT_REQUESTS_SEARCH_MAX = 120

export const PAYMENT_REQUEST_STATE_FILTERS = ["all", "active", "stopped", "refund_owed"] as const
export type PaymentRequestStateFilter = (typeof PAYMENT_REQUEST_STATE_FILTERS)[number]

export const PAYMENT_REQUEST_SORTS = [
  "outcome_desc",
  "refund_desc",
  "paid_ratio_asc",
  "pledged_desc",
  "stopped_oldest",
] as const
export type PaymentRequestSort = (typeof PAYMENT_REQUEST_SORTS)[number]

const STATE_FILTER_SET: ReadonlySet<string> = new Set(PAYMENT_REQUEST_STATE_FILTERS)
const SORT_SET: ReadonlySet<string> = new Set(PAYMENT_REQUEST_SORTS)

export const PAYMENT_REQUEST_STATE_LABELS: Readonly<Record<PaymentRequestStateFilter, string>> = {
  all: "Tất cả",
  active: "Đang thu thanh toán",
  stopped: "Đang tạm dừng",
  refund_owed: "Còn nợ hoàn tiền",
}

export const PAYMENT_REQUEST_SORT_LABELS: Readonly<Record<PaymentRequestSort, string>> = {
  outcome_desc: "Đạt mục tiêu mới nhất",
  refund_desc: "Hoàn tiền còn nợ cao nhất",
  paid_ratio_asc: "Tỷ lệ thu thấp nhất trước",
  pledged_desc: "Tổng cam kết cao nhất",
  stopped_oldest: "Tạm dừng lâu nhất trước",
}

export interface AdminPaymentRequestsFilters {
  state: PaymentRequestStateFilter
  q: string
  sort: PaymentRequestSort
}

export const DEFAULT_ADMIN_PAYMENT_REQUESTS_FILTERS: Readonly<AdminPaymentRequestsFilters> = {
  state: "all",
  q: "",
  sort: "outcome_desc",
}

export interface AdminPaymentRequestItem extends SucceededBackCampaign {
  /** Whether payment requests are currently fraud-stopped. */
  isStopped: boolean
  /** Whether the campaign still owes refunds (`refund_owed_amount > 0`). */
  hasRefundOwed: boolean
  /** Clamped collection ratio in `[0, 1]` (`paid_amount / pledged_amount`, `0` when `pledged_amount <= 0`). */
  paidRatio: number
  /** Collection progress percentage in `[0, 100]` rounded to 1 decimal place. */
  collectionProgressPercent: number
  /** Outstanding unpaid pledged amount (`Math.max(0, pledged_amount - paid_amount)`). */
  unpaidAmount: number
  /** Whole elapsed days since `payments_stopped_at`, or `null` when not stopped / invalid timestamp. */
  stoppedDurationDays: number | null
}

export interface AdminPaymentRequestsSummary {
  totalCampaigns: number
  activeCount: number
  stoppedCount: number
  refundOwedCount: number
  totalPledgedVnd: number
  totalPaidVnd: number
  totalUnpaidVnd: number
  overallCollectionRatePercent: number
  totalRefundOwedVnd: number
  totalBackersCount: number
}

export interface AdminPaymentRequestsWorkbenchData {
  items: AdminPaymentRequestItem[]
  summary: AdminPaymentRequestsSummary
  limit: number
  isTruncated: boolean
}

const MS_PER_DAY = 86_400_000

function finiteNonNegative(value: number): number {
  return Number.isFinite(value) && value > 0 ? value : 0
}

/** Clamped collection ratio in `[0, 1]`, safely returning `0` when `pledgedAmount <= 0`. */
export function computePaidRatio(paidAmount: number, pledgedAmount: number): number {
  const pledged = finiteNonNegative(pledgedAmount)
  const paid = finiteNonNegative(paidAmount)
  if (pledged <= 0 || paid <= 0) return 0
  return Math.min(1, Math.max(0, paid / pledged))
}

/** Percentage in `[0, 100]` rounded to 1 decimal place (e.g. `66.7`, `100`, `0`). */
export function ratioToPercent(ratio: number): number {
  if (!Number.isFinite(ratio) || ratio <= 0) return 0
  return Math.min(100, Math.max(0, Math.round(ratio * 1000) / 10))
}

/** Formats a collection percentage for Vietnamese UI (e.g. `66,7%`, `100%`, `0%`). */
const PERCENT_FORMAT = new Intl.NumberFormat("vi-VN", {
  minimumFractionDigits: 0,
  maximumFractionDigits: 1,
})

export function formatCollectionPercent(percent: number): string {
  const clamped = Number.isFinite(percent) ? Math.min(100, Math.max(0, percent)) : 0
  return `${PERCENT_FORMAT.format(clamped)}%`
}

/** Whole elapsed days since `paymentsStoppedAt`, never negative; `null` if unset or invalid. */
export function computeStoppedDurationDays(
  paymentsStoppedAt: string | null | undefined,
  now: Date = new Date()
): number | null {
  if (!paymentsStoppedAt) return null
  const stoppedMs = new Date(paymentsStoppedAt).getTime()
  const nowMs = now.getTime()
  if (Number.isNaN(stoppedMs) || Number.isNaN(nowMs)) return null
  return Math.max(0, Math.floor((nowMs - stoppedMs) / MS_PER_DAY))
}

/** Enriches a succeeded back campaign with governance metrics. */
export function enrichPaymentRequestCampaign(
  campaign: SucceededBackCampaign,
  now: Date = new Date()
): AdminPaymentRequestItem {
  const pledged = finiteNonNegative(campaign.pledged_amount)
  const paid = finiteNonNegative(campaign.paid_amount)
  const refundOwed = finiteNonNegative(campaign.refund_owed_amount)
  const backers = finiteNonNegative(campaign.backers_count)
  const paidRatio = computePaidRatio(paid, pledged)
  const isStopped = paymentRequestsStopped(campaign)

  return {
    ...campaign,
    pledged_amount: pledged,
    paid_amount: paid,
    refund_owed_amount: refundOwed,
    backers_count: backers,
    isStopped,
    hasRefundOwed: refundOwed > 0,
    paidRatio,
    collectionProgressPercent: ratioToPercent(paidRatio),
    unpaidAmount: Math.max(0, pledged - paid),
    stoppedDurationDays: isStopped ? computeStoppedDurationDays(campaign.payments_stopped_at, now) : null,
  }
}

/** Computes aggregate governance KPIs across all enriched succeeded back campaigns. */
export function computeAdminPaymentRequestsSummary(
  items: readonly AdminPaymentRequestItem[]
): AdminPaymentRequestsSummary {
  let activeCount = 0
  let stoppedCount = 0
  let refundOwedCount = 0
  let totalPledgedVnd = 0
  let totalPaidVnd = 0
  let totalUnpaidVnd = 0
  let totalRefundOwedVnd = 0
  let totalBackersCount = 0

  for (const item of items) {
    if (item.isStopped) stoppedCount += 1
    else activeCount += 1

    if (item.hasRefundOwed) refundOwedCount += 1

    totalPledgedVnd += item.pledged_amount
    totalPaidVnd += item.paid_amount
    totalUnpaidVnd += item.unpaidAmount
    totalRefundOwedVnd += item.refund_owed_amount
    totalBackersCount += item.backers_count
  }

  return {
    totalCampaigns: items.length,
    activeCount,
    stoppedCount,
    refundOwedCount,
    totalPledgedVnd,
    totalPaidVnd,
    totalUnpaidVnd,
    overallCollectionRatePercent: ratioToPercent(computePaidRatio(totalPaidVnd, totalPledgedVnd)),
    totalRefundOwedVnd,
    totalBackersCount,
  }
}

/** Builds the complete workbench model from raw `SucceededBackCampaign` rows. */
export function buildAdminPaymentRequestsWorkbench(
  campaigns: readonly SucceededBackCampaign[],
  options: { limit?: number; now?: Date } = {}
): AdminPaymentRequestsWorkbenchData {
  const limit = options.limit ?? ADMIN_PAYMENT_REQUESTS_LIMIT
  const now = options.now ?? new Date()
  const items = campaigns.map((campaign) => enrichPaymentRequestCampaign(campaign, now))
  const summary = computeAdminPaymentRequestsSummary(items)
  return {
    items,
    summary,
    limit,
    isTruncated: campaigns.length >= limit,
  }
}

/**
 * Loads succeeded back campaigns under caller RLS via `listSucceededBackCampaigns(db)`
 * and enriches them with governance KPIs and per-campaign metrics.
 */
export async function fetchAdminPaymentRequestsWorkbench(
  db: Db,
  options: { limit?: number; now?: Date } = {}
): Promise<AdminPaymentRequestsWorkbenchData> {
  const limit = options.limit ?? ADMIN_PAYMENT_REQUESTS_LIMIT
  const campaigns =
    options.limit !== undefined ? await listSucceededBackCampaigns(db, limit) : await listSucceededBackCampaigns(db)
  return buildAdminPaymentRequestsWorkbench(campaigns, { limit, now: options.now })
}

// ---------------------------------------------------------------------------
// URL searchParams parsing, href building & filtering/sorting
// ---------------------------------------------------------------------------

function firstParam(value: string | string[] | undefined): string {
  if (Array.isArray(value)) return value[0] ?? ""
  return value ?? ""
}

export function parseAdminPaymentRequestsFilters(
  raw: Record<string, string | string[] | undefined> = {}
): AdminPaymentRequestsFilters {
  const rawState = firstParam(raw.state).trim()
  const state: PaymentRequestStateFilter = STATE_FILTER_SET.has(rawState)
    ? (rawState as PaymentRequestStateFilter)
    : "all"

  const q = firstParam(raw.q).trim().slice(0, ADMIN_PAYMENT_REQUESTS_SEARCH_MAX)

  const rawSort = firstParam(raw.sort).trim()
  const sort: PaymentRequestSort = SORT_SET.has(rawSort) ? (rawSort as PaymentRequestSort) : "outcome_desc"

  return { state, q, sort }
}

export function hasActiveAdminPaymentRequestsFilters(filters: AdminPaymentRequestsFilters): boolean {
  return filters.state !== "all" || filters.q.length > 0 || filters.sort !== "outcome_desc"
}

export function countActiveAdminPaymentRequestsFilters(filters: AdminPaymentRequestsFilters): number {
  let count = 0
  if (filters.state !== "all") count += 1
  if (filters.q.length > 0) count += 1
  if (filters.sort !== "outcome_desc") count += 1
  return count
}

function buildQueryParams(filters?: Partial<AdminPaymentRequestsFilters>): URLSearchParams {
  const params = new URLSearchParams()
  const state = filters?.state ?? "all"
  const q = (filters?.q ?? "").trim().slice(0, ADMIN_PAYMENT_REQUESTS_SEARCH_MAX)
  const sort = filters?.sort ?? "outcome_desc"

  if (state !== "all" && STATE_FILTER_SET.has(state)) params.set("state", state)
  if (q.length > 0) params.set("q", q)
  if (sort !== "outcome_desc" && SORT_SET.has(sort)) params.set("sort", sort)
  return params
}

export function adminPaymentRequestsHref(filters?: Partial<AdminPaymentRequestsFilters>): string {
  const qs = buildQueryParams(filters).toString()
  return qs ? `/admin/payment-requests?${qs}` : "/admin/payment-requests"
}

export function adminPaymentRequestsExportHref(filters?: Partial<AdminPaymentRequestsFilters>): string {
  const qs = buildQueryParams(filters).toString()
  return qs ? `/admin/payment-requests/export?${qs}` : "/admin/payment-requests/export"
}

export function adminPaymentRequestsExportFilename(filters?: Partial<AdminPaymentRequestsFilters>): string {
  const parts = ["give-yeu-cau-thanh-toan"]
  if (filters?.state && filters.state !== "all" && STATE_FILTER_SET.has(filters.state)) {
    parts.push(filters.state)
  }
  if (filters?.sort && filters.sort !== "outcome_desc" && SORT_SET.has(filters.sort)) {
    parts.push(filters.sort)
  }
  if (filters?.q && filters.q.trim().length > 0) {
    parts.push("filtered")
  }
  return `${csvFilenameSlug(parts.join("-"), "give-yeu-cau-thanh-toan")}.csv`
}

function foldSearchText(text: string): string {
  return text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[đĐ]/g, "d")
    .toLowerCase()
}

function matchesSearchQuery(item: AdminPaymentRequestItem, rawQuery: string): boolean {
  const query = rawQuery.trim()
  if (!query) return true

  const needle = query.toLowerCase()
  const foldedNeedle = foldSearchText(query)
  const fields = [item.title, item.slug, item.id, item.payments_stopped_note ?? ""]

  return fields.some((field) => {
    if (!field) return false
    return field.toLowerCase().includes(needle) || foldSearchText(field).includes(foldedNeedle)
  })
}

function timestampMs(iso: string | null | undefined): number | null {
  if (!iso) return null
  const ms = new Date(iso).getTime()
  return Number.isNaN(ms) ? null : ms
}

function compareDescNullableTimestamp(a: string | null, b: string | null): number {
  const ams = timestampMs(a)
  const bms = timestampMs(b)
  if (ams === null && bms === null) return 0
  if (ams === null) return 1
  if (bms === null) return -1
  return bms - ams
}

function compareAscNullableTimestamp(a: string | null, b: string | null): number {
  const ams = timestampMs(a)
  const bms = timestampMs(b)
  if (ams === null && bms === null) return 0
  if (ams === null) return 1
  if (bms === null) return -1
  return ams - bms
}

/** Filters and sorts payment request workbench items deterministically without mutating input. */
export function filterAndSortAdminPaymentRequests(
  items: readonly AdminPaymentRequestItem[],
  filters: AdminPaymentRequestsFilters
): AdminPaymentRequestItem[] {
  const filtered = items.filter((item) => {
    if (filters.state === "active" && item.isStopped) return false
    if (filters.state === "stopped" && !item.isStopped) return false
    if (filters.state === "refund_owed" && !item.hasRefundOwed) return false
    return matchesSearchQuery(item, filters.q)
  })

  return [...filtered].sort((a, b) => {
    switch (filters.sort) {
      case "refund_desc": {
        const diff = b.refund_owed_amount - a.refund_owed_amount
        if (diff !== 0) return diff
        const outcomeDiff = compareDescNullableTimestamp(a.outcome_at, b.outcome_at)
        return outcomeDiff !== 0 ? outcomeDiff : a.id.localeCompare(b.id)
      }
      case "paid_ratio_asc": {
        const diff = a.paidRatio - b.paidRatio
        if (diff !== 0) return diff
        const unpaidDiff = b.unpaidAmount - a.unpaidAmount
        if (unpaidDiff !== 0) return unpaidDiff
        const outcomeDiff = compareDescNullableTimestamp(a.outcome_at, b.outcome_at)
        return outcomeDiff !== 0 ? outcomeDiff : a.id.localeCompare(b.id)
      }
      case "pledged_desc": {
        const diff = b.pledged_amount - a.pledged_amount
        if (diff !== 0) return diff
        const outcomeDiff = compareDescNullableTimestamp(a.outcome_at, b.outcome_at)
        return outcomeDiff !== 0 ? outcomeDiff : a.id.localeCompare(b.id)
      }
      case "stopped_oldest": {
        if (a.isStopped !== b.isStopped) return a.isStopped ? -1 : 1
        if (a.isStopped && b.isStopped) {
          const stoppedDiff = compareAscNullableTimestamp(a.payments_stopped_at, b.payments_stopped_at)
          if (stoppedDiff !== 0) return stoppedDiff
        }
        const outcomeDiff = compareDescNullableTimestamp(a.outcome_at, b.outcome_at)
        return outcomeDiff !== 0 ? outcomeDiff : a.id.localeCompare(b.id)
      }
      case "outcome_desc":
      default: {
        const outcomeDiff = compareDescNullableTimestamp(a.outcome_at, b.outcome_at)
        return outcomeDiff !== 0 ? outcomeDiff : a.id.localeCompare(b.id)
      }
    }
  })
}

// ---------------------------------------------------------------------------
// Safe CSV serializer (UTF-8 BOM, RFC-4180, formula neutralization incl. \n)
// ---------------------------------------------------------------------------

export const ADMIN_PAYMENT_REQUESTS_CSV_HEADERS = [
  "campaign_id",
  "campaign_slug",
  "campaign_title",
  "outcome_at",
  "status",
  "pledged_amount_vnd",
  "paid_amount_vnd",
  "unpaid_amount_vnd",
  "collection_progress_percent",
  "refund_owed_amount_vnd",
  "backers_count",
  "payments_stopped_at",
  "stopped_duration_days",
  "payments_stopped_note",
] as const

const CSV_FORMULA_TRIGGERS = new Set(["=", "+", "-", "@", "\t", "\r", "\n"])
const CSV_LEADING_IGNORABLE = /[\p{Cc}\p{Cf}\s]/u

/**
 * Neutralizes spreadsheet formula triggers (`=`, `+`, `-`, `@`, `\t`, `\r`, `\n`),
 * including when preceded by whitespace, control characters, or invisible format
 * characters. Safe to pass into `buildCsv` (prefixing `'` prevents double-prefixing).
 */
export function neutralizePaymentRequestCsvCell(value: CsvCell): CsvCell {
  if (typeof value !== "string" || value.length === 0) return value
  for (const ch of value) {
    if (CSV_FORMULA_TRIGGERS.has(ch)) return `'${value}`
    if (CSV_LEADING_IGNORABLE.test(ch)) continue
    return value
  }
  return value
}

/**
 * Serializes payment-request governance rows into a UTF-8 BOM, RFC-4180,
 * formula-safe CSV string. Emits operational governance data only (zero PII,
 * zero internal audit reasons).
 */
export function buildAdminPaymentRequestsCsv(items: readonly AdminPaymentRequestItem[]): string {
  const rows: CsvCell[][] = [
    [...ADMIN_PAYMENT_REQUESTS_CSV_HEADERS],
    ...items.map((item): CsvCell[] =>
      [
        item.id,
        item.slug,
        item.title,
        item.outcome_at ?? "",
        item.isStopped ? "stopped" : "active",
        item.pledged_amount,
        item.paid_amount,
        item.unpaidAmount,
        item.collectionProgressPercent,
        item.refund_owed_amount,
        item.backers_count,
        item.payments_stopped_at ?? "",
        item.stoppedDurationDays ?? "",
        item.payments_stopped_note ?? "",
      ].map(neutralizePaymentRequestCsvCell)
    ),
  ]

  return buildCsv(rows, { bom: true, newline: "\r\n" })
}
