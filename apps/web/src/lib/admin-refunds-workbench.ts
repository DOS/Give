import { STATUS_LABELS, type CampaignStatus, type Db } from "./campaigns"
import { buildCsv, type CsvCell } from "./csv"
import { toVietnamLocalInput } from "./format"
import { FINANCE_ROLES } from "./receiving-accounts"
import {
  listCampaignsWithUnexplainedOutgoing,
  UNEXPLAINED_SCAN_LIMIT,
  type CampaignWithUnexplainedOutgoing,
} from "./staff-refunds"

export { UNEXPLAINED_SCAN_LIMIT, type CampaignWithUnexplainedOutgoing }

/**
 * Admin Refund Lifecycle & Unexplained Outgoing Command Center 2.0
 * (`/admin/refunds` and `GET /admin/refunds/export`, DOS/Give#465).
 *
 * Security, privacy & money invariants:
 * - Strictly caller-authenticated `dbAs(session.accessToken)` ONLY (ZERO `dbService()`).
 * - Strict `FINANCE_ROLES` (`finance`, `admin`) RBAC checked via
 *   `isFinanceStaffForRefunds(db)` BEFORE any bank transaction query; throws on
 *   PostgREST/JWT/DB errors so expired JWTs (`PGRST301`/`PGRST303`) cleanly
 *   redirect to login (page) or return `401` (export), and outages fail closed.
 * - Reuses `listCampaignsWithUnexplainedOutgoing(db)` under RLS with explicit
 *   `truncated` awareness at `UNEXPLAINED_SCAN_LIMIT`.
 * - Pure deterministic SLA aging classification, KPI aggregation, filtering,
 *   sorting, URL builders, and UTF-8 BOM + RFC-4180 + DDE-safe CSV serialization.
 */

export const ADMIN_REFUNDS_OVERDUE_DAYS = 7
export const ADMIN_REFUNDS_WARNING_DAYS = 3
export const ADMIN_REFUNDS_MAX_QUERY_LENGTH = 120

const MS_PER_DAY = 86_400_000
const VIETNAM_OFFSET_MS = 7 * 60 * 60 * 1000

export const ADMIN_REFUNDS_AGING_BUCKETS = ["overdue_7d", "warning_3d", "fresh"] as const
export type AdminRefundsAgingBucket = (typeof ADMIN_REFUNDS_AGING_BUCKETS)[number]

export const ADMIN_REFUNDS_AGING_FILTERS = ["all", ...ADMIN_REFUNDS_AGING_BUCKETS] as const
export type AdminRefundsAgingFilter = (typeof ADMIN_REFUNDS_AGING_FILTERS)[number]

export const ADMIN_REFUNDS_STATUS_FILTERS = ["all", "live", "closed", "succeeded", "failed", "other"] as const
export type AdminRefundsStatusFilter = (typeof ADMIN_REFUNDS_STATUS_FILTERS)[number]

export const ADMIN_REFUNDS_SORTS = ["oldest", "amount_desc", "count_desc"] as const
export type AdminRefundsSort = (typeof ADMIN_REFUNDS_SORTS)[number]

const AGING_FILTER_SET: ReadonlySet<string> = new Set(ADMIN_REFUNDS_AGING_FILTERS)
const STATUS_FILTER_SET: ReadonlySet<string> = new Set(ADMIN_REFUNDS_STATUS_FILTERS)
const SORT_SET: ReadonlySet<string> = new Set(ADMIN_REFUNDS_SORTS)
const PRIMARY_STATUS_SET: ReadonlySet<string> = new Set(["live", "closed", "succeeded", "failed"])

export const ADMIN_REFUNDS_AGING_LABELS: Readonly<Record<AdminRefundsAgingFilter, string>> = {
  all: "Tất cả mức chờ",
  overdue_7d: "Quá hạn >= 7 ngày",
  warning_3d: "Chờ 3–6 ngày",
  fresh: "Mới < 3 ngày",
}

export const ADMIN_REFUNDS_AGING_BADGE_LABELS: Readonly<Record<AdminRefundsAgingBucket, string>> = {
  overdue_7d: "Quá hạn >= 7 ngày",
  warning_3d: "Chờ 3–6 ngày",
  fresh: "Mới < 3 ngày",
}

export const ADMIN_REFUNDS_STATUS_LABELS: Readonly<Record<AdminRefundsStatusFilter, string>> = {
  all: "Tất cả trạng thái",
  live: "Đang gây quỹ",
  closed: "Đã kết thúc",
  succeeded: "Thành công",
  failed: "Không đạt mục tiêu",
  other: "Trạng thái khác",
}

export const ADMIN_REFUNDS_SORT_LABELS: Readonly<Record<AdminRefundsSort, string>> = {
  oldest: "Chờ lâu nhất trước",
  amount_desc: "Tổng tiền ra lớn nhất",
  count_desc: "Nhiều khoản chờ nhất",
}

export interface AdminRefundsFilters {
  aging: AdminRefundsAgingFilter
  status: AdminRefundsStatusFilter
  q: string
  sort: AdminRefundsSort
}

export const DEFAULT_ADMIN_REFUNDS_FILTERS: Readonly<AdminRefundsFilters> = {
  aging: "all",
  status: "all",
  q: "",
  sort: "oldest",
}

export interface AdminRefundCampaignItem extends CampaignWithUnexplainedOutgoing {
  /** Whole non-negative days elapsed since `oldest_booked_at`. */
  waitDays: number
  /** SLA aging bucket derived from `waitDays`. */
  aging: AdminRefundsAgingBucket
}

export interface AdminRefundsSummary {
  affectedCampaignsCount: number
  totalUnexplainedCount: number
  totalAmountVnd: number
  oldestWaitDays: number
  oldestBookedAt: string | null
  agingCounts: Record<AdminRefundsAgingBucket, number>
  agingTransferCounts: Record<AdminRefundsAgingBucket, number>
  agingAmountVnd: Record<AdminRefundsAgingBucket, number>
  truncated: boolean
  scanLimit: number
}

export interface AdminRefundsWorkbenchData {
  items: AdminRefundCampaignItem[]
  summary: AdminRefundsSummary
  truncated: boolean
  scanLimit: number
}

// ---------------------------------------------------------------------------
// Strict Finance RBAC & RLS Data Loader (ZERO dbService)
// ---------------------------------------------------------------------------

/**
 * Strictly checks `give.is_admin(p_roles => FINANCE_ROLES)` (`finance` or `admin`)
 * without swallowing PostgREST / JWT / DB errors. Expired JWTs (`PGRST301`/`PGRST303`)
 * and DB outages throw so callers respond with login redirect/`401` or `error.tsx`/`503`.
 */
export async function isFinanceStaffForRefunds(db: Db): Promise<boolean> {
  const { data, error } = await db.rpc("is_admin", { p_roles: FINANCE_ROLES })
  if (error) throw error
  return data === true
}

/**
 * Loads unexplained outgoing transfers grouped by campaign via
 * `listCampaignsWithUnexplainedOutgoing(db)` under the caller's RLS token,
 * enriches each campaign with SLA aging metadata, and computes KPI summary metrics.
 */
export async function loadAdminRefundsWorkbench(
  db: Db,
  options: { limit?: number; now?: Date } = {}
): Promise<AdminRefundsWorkbenchData> {
  const scanLimit = options.limit ?? UNEXPLAINED_SCAN_LIMIT
  const now = options.now ?? new Date()
  const { campaigns, truncated } = await listCampaignsWithUnexplainedOutgoing(db, scanLimit)
  const items = enrichRefundCampaigns(campaigns, now)
  const summary = computeAdminRefundsSummary(items, { truncated, scanLimit })
  return { items, summary, truncated, scanLimit }
}

// ---------------------------------------------------------------------------
// SLA Aging & KPI Summary Computation
// ---------------------------------------------------------------------------

function safeTimestampMs(iso: string | null | undefined): number | null {
  if (typeof iso !== "string" || !iso.trim()) return null
  const ms = Date.parse(iso)
  return Number.isFinite(ms) ? ms : null
}

function safeNonNegativeInt(value: unknown): number {
  const n = typeof value === "number" ? value : typeof value === "string" && value.trim() !== "" ? Number(value) : NaN
  return Number.isFinite(n) && n > 0 ? Math.trunc(n) : 0
}

/** Whole non-negative days elapsed since `oldestBookedAt` relative to `now`. */
export function computeWaitAgeDays(oldestBookedAt: string, now: Date = new Date()): number {
  const bookedMs = safeTimestampMs(oldestBookedAt)
  if (bookedMs === null) return 0
  const nowMs = now.getTime()
  if (!Number.isFinite(nowMs)) return 0
  return Math.max(0, Math.floor((nowMs - bookedMs) / MS_PER_DAY))
}

/** Classifies a campaign's wait age into an SLA aging bucket. */
export function classifyAgingBucket(waitDays: number): AdminRefundsAgingBucket {
  if (waitDays >= ADMIN_REFUNDS_OVERDUE_DAYS) return "overdue_7d"
  if (waitDays >= ADMIN_REFUNDS_WARNING_DAYS) return "warning_3d"
  return "fresh"
}

/** Enriches raw campaign rows with deterministic `waitDays` and `aging` bucket. */
export function enrichRefundCampaigns(
  campaigns: readonly CampaignWithUnexplainedOutgoing[],
  now: Date = new Date()
): AdminRefundCampaignItem[] {
  return campaigns.map((campaign) => {
    const waitDays = computeWaitAgeDays(campaign.oldest_booked_at, now)
    return {
      ...campaign,
      count: safeNonNegativeInt(campaign.count),
      amount: safeNonNegativeInt(campaign.amount),
      waitDays,
      aging: classifyAgingBucket(waitDays),
    }
  })
}

/** Computes KPI summary totals and SLA aging bucket counts over the scanned campaigns. */
export function computeAdminRefundsSummary(
  items: readonly AdminRefundCampaignItem[],
  options: { truncated?: boolean; scanLimit?: number } = {}
): AdminRefundsSummary {
  const agingCounts: Record<AdminRefundsAgingBucket, number> = {
    overdue_7d: 0,
    warning_3d: 0,
    fresh: 0,
  }
  const agingTransferCounts: Record<AdminRefundsAgingBucket, number> = {
    overdue_7d: 0,
    warning_3d: 0,
    fresh: 0,
  }
  const agingAmountVnd: Record<AdminRefundsAgingBucket, number> = {
    overdue_7d: 0,
    warning_3d: 0,
    fresh: 0,
  }

  let totalUnexplainedCount = 0
  let totalAmountVnd = 0
  let oldestWaitDays = 0
  let oldestBookedAt: string | null = null
  let oldestTimestampMs: number | null = null

  for (const item of items) {
    totalUnexplainedCount += item.count
    totalAmountVnd += item.amount
    agingCounts[item.aging] += 1
    agingTransferCounts[item.aging] += item.count
    agingAmountVnd[item.aging] += item.amount

    if (item.waitDays > oldestWaitDays) {
      oldestWaitDays = item.waitDays
    }

    const ms = safeTimestampMs(item.oldest_booked_at)
    if (ms !== null && (oldestTimestampMs === null || ms < oldestTimestampMs)) {
      oldestTimestampMs = ms
      oldestBookedAt = item.oldest_booked_at
    }
  }

  return {
    affectedCampaignsCount: items.length,
    totalUnexplainedCount,
    totalAmountVnd,
    oldestWaitDays,
    oldestBookedAt,
    agingCounts,
    agingTransferCounts,
    agingAmountVnd,
    truncated: Boolean(options.truncated),
    scanLimit: options.scanLimit ?? UNEXPLAINED_SCAN_LIMIT,
  }
}

// ---------------------------------------------------------------------------
// URL Search Params Parsing, Validation & Builders
// ---------------------------------------------------------------------------

function firstParam(value: string | string[] | undefined): string {
  return (Array.isArray(value) ? value[0] : value)?.trim() ?? ""
}

function sanitizeQueryParam(raw: string): string {
  const collapsed = raw
    .replace(/[\r\n\t]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
  return collapsed.slice(0, ADMIN_REFUNDS_MAX_QUERY_LENGTH)
}

/**
 * Parses and strictly validates `/admin/refunds` URL search params.
 * Invalid, unknown, or malformed values safely fall back to defaults.
 */
export function parseAdminRefundsFilters(params: Record<string, string | string[] | undefined>): AdminRefundsFilters {
  const rawAging = firstParam(params.aging)
  const rawStatus = firstParam(params.status)
  const rawQ = firstParam(params.q)
  const rawSort = firstParam(params.sort)

  return {
    aging: AGING_FILTER_SET.has(rawAging) ? (rawAging as AdminRefundsAgingFilter) : "all",
    status: STATUS_FILTER_SET.has(rawStatus) ? (rawStatus as AdminRefundsStatusFilter) : "all",
    q: sanitizeQueryParam(rawQ),
    sort: SORT_SET.has(rawSort) ? (rawSort as AdminRefundsSort) : "oldest",
  }
}

export function countActiveAdminRefundsFilters(filters: Pick<AdminRefundsFilters, "aging" | "status" | "q">): number {
  let count = 0
  if (filters.aging !== "all") count += 1
  if (filters.status !== "all") count += 1
  if (filters.q !== "") count += 1
  return count
}

export function hasActiveAdminRefundsFilters(filters: Pick<AdminRefundsFilters, "aging" | "status" | "q">): boolean {
  return countActiveAdminRefundsFilters(filters) > 0
}

function buildSearchParams(filters: Partial<AdminRefundsFilters>): URLSearchParams {
  const params = new URLSearchParams()
  if (filters.aging && AGING_FILTER_SET.has(filters.aging) && filters.aging !== "all") {
    params.set("aging", filters.aging)
  }
  if (filters.status && STATUS_FILTER_SET.has(filters.status) && filters.status !== "all") {
    params.set("status", filters.status)
  }
  if (typeof filters.q === "string") {
    const cleanQ = sanitizeQueryParam(filters.q)
    if (cleanQ) params.set("q", cleanQ)
  }
  if (filters.sort && SORT_SET.has(filters.sort) && filters.sort !== "oldest") {
    params.set("sort", filters.sort)
  }
  return params
}

/** Builds a clean `/admin/refunds` URL omitting default filter/sort values. */
export function adminRefundsHref(filters: Partial<AdminRefundsFilters> = {}): string {
  const qs = buildSearchParams(filters).toString()
  return qs ? `/admin/refunds?${qs}` : "/admin/refunds"
}

/** Builds a clean `/admin/refunds/export` URL preserving active filters and sort. */
export function adminRefundsExportHref(filters: Partial<AdminRefundsFilters> = {}): string {
  const qs = buildSearchParams(filters).toString()
  return qs ? `/admin/refunds/export?${qs}` : "/admin/refunds/export"
}

/** Formats the CSV export filename as `give-admin-refunds-YYYY-MM-DD.csv` in Vietnam time (UTC+7). */
export function adminRefundsExportFilename(now: Date = new Date()): string {
  const ms = now.getTime()
  const safeDate = Number.isFinite(ms) ? new Date(ms + VIETNAM_OFFSET_MS) : new Date(Date.now() + VIETNAM_OFFSET_MS)
  const yyyyMmDd = safeDate.toISOString().slice(0, 10)
  return `give-admin-refunds-${yyyyMmDd}.csv`
}

// ---------------------------------------------------------------------------
// Filtering & Deterministic Sorting
// ---------------------------------------------------------------------------

function normalizeSearchText(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[đĐ]/g, "d")
    .toLowerCase()
}

export function matchesCampaignStatusFilter(status: CampaignStatus | null, filter: AdminRefundsStatusFilter): boolean {
  if (filter === "all") return true
  if (filter === "other") {
    return status === null || !PRIMARY_STATUS_SET.has(status)
  }
  return status === filter
}

function matchesSearchQuery(item: AdminRefundCampaignItem, query: string): boolean {
  if (!query) return true
  const rawLower = query.toLocaleLowerCase("vi")
  const normQuery = normalizeSearchText(query)

  const idLower = item.campaign_id.toLowerCase()
  if (idLower.includes(rawLower) || idLower.includes(normQuery)) return true

  if (item.title) {
    if (item.title.toLocaleLowerCase("vi").includes(rawLower)) return true
    if (normalizeSearchText(item.title).includes(normQuery)) return true
  }

  return false
}

function oldestTimeSortKey(iso: string): number {
  const ms = safeTimestampMs(iso)
  return ms ?? Number.POSITIVE_INFINITY
}

/** Applies aging, campaign status, and keyword search filters, then sorts deterministically. */
export function filterAndSortAdminRefunds(
  items: readonly AdminRefundCampaignItem[],
  filters: AdminRefundsFilters
): AdminRefundCampaignItem[] {
  const filtered = items.filter((item) => {
    if (filters.aging !== "all" && item.aging !== filters.aging) return false
    if (!matchesCampaignStatusFilter(item.status, filters.status)) return false
    if (!matchesSearchQuery(item, filters.q)) return false
    return true
  })

  return [...filtered].sort((a, b) => {
    switch (filters.sort) {
      case "amount_desc":
        return (
          b.amount - a.amount ||
          oldestTimeSortKey(a.oldest_booked_at) - oldestTimeSortKey(b.oldest_booked_at) ||
          b.count - a.count ||
          a.campaign_id.localeCompare(b.campaign_id)
        )
      case "count_desc":
        return (
          b.count - a.count ||
          b.amount - a.amount ||
          oldestTimeSortKey(a.oldest_booked_at) - oldestTimeSortKey(b.oldest_booked_at) ||
          a.campaign_id.localeCompare(b.campaign_id)
        )
      case "oldest":
      default:
        return (
          oldestTimeSortKey(a.oldest_booked_at) - oldestTimeSortKey(b.oldest_booked_at) ||
          b.amount - a.amount ||
          b.count - a.count ||
          a.campaign_id.localeCompare(b.campaign_id)
        )
    }
  })
}

// ---------------------------------------------------------------------------
// Safe CSV Serializer (UTF-8 BOM, RFC-4180, Formula Injection Neutralization)
// ---------------------------------------------------------------------------

export const ADMIN_REFUNDS_CSV_HEADERS = [
  "Mã chiến dịch",
  "Tên chiến dịch",
  "Trạng thái chiến dịch",
  "Số khoản chưa giải trình",
  "Tổng tiền ra (VND)",
  "Ngày khoản cũ nhất",
  "Số ngày chờ",
  "Mức độ SLA",
] as const

const CSV_FORMULA_TRIGGERS = new Set(["=", "+", "-", "@", "\t", "\r", "\n"])
const CSV_LEADING_IGNORABLE = /[\p{Cc}\p{Cf}\s]/u

/**
 * Neutralizes CSV formula injection triggers (`=`, `+`, `-`, `@`, `\t`, `\r`, `\n`),
 * including triggers preceded by whitespace, control characters, or invisible format
 * characters, without double-prefixing cells that already start with `'`.
 */
export function neutralizeRefundCsvCell(value: CsvCell): CsvCell {
  if (typeof value !== "string") return value
  for (const ch of value) {
    if (CSV_FORMULA_TRIGGERS.has(ch)) return `'${value}`
    if (CSV_LEADING_IGNORABLE.test(ch)) continue
    return value
  }
  return value
}

function campaignStatusCsvLabel(status: CampaignStatus | null): string {
  if (!status) return "Không rõ"
  return STATUS_LABELS[status] ?? status
}

function oldestBookedDateCsv(iso: string): string {
  const vn = toVietnamLocalInput(iso)
  return vn ? vn.slice(0, 10) : iso
}

/**
 * Serializes filtered admin refund campaigns into a UTF-8 BOM, RFC-4180,
 * formula-injection-safe CSV string with safe Vietnamese headers.
 */
export function buildAdminRefundsCsv(items: readonly AdminRefundCampaignItem[]): string {
  const rows: CsvCell[][] = [
    [...ADMIN_REFUNDS_CSV_HEADERS],
    ...items.map((item) => [
      neutralizeRefundCsvCell(item.campaign_id),
      neutralizeRefundCsvCell(item.title ?? item.campaign_id),
      neutralizeRefundCsvCell(campaignStatusCsvLabel(item.status)),
      item.count,
      item.amount,
      neutralizeRefundCsvCell(oldestBookedDateCsv(item.oldest_booked_at)),
      item.waitDays,
      neutralizeRefundCsvCell(ADMIN_REFUNDS_AGING_BADGE_LABELS[item.aging]),
    ]),
  ]

  return buildCsv(rows, { bom: true, newline: "\r\n" })
}
