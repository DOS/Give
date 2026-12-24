import { siteOrigin } from "./auth/origin"
import { isPublicStatus, type CampaignStatus, type Db } from "./campaigns"
import { donationStatusLabel } from "./contributions"
import { buildCsv, csvFilenameSlug, type CsvCell } from "./csv"
import { formatDateTime } from "./format"
import { pledgeStatusLabel } from "./pledges"
import { SLUG_PATTERN } from "./slug"

/**
 * Personal contribution history filtering, verified summary totals, and
 * formula-safe CSV export for `/quan-ly/dong-gop` (DOS/Give#379).
 *
 * Security invariants:
 * - Reads strictly through the caller-authenticated `dbAs(session.accessToken)`
 *   client under RLS with explicit column selects (zero `*`, zero `dbService()`,
 *   zero shipping addresses, zero guest emails/phones, zero other users' data).
 * - Year bounds are computed in Vietnam time (`Asia/Ho_Chi_Minh`, fixed UTC+07:00)
 *   as exact half-open `[gte, lt)` UTC instants.
 * - CSV cells flow through `buildCsv` (UTF-8 BOM + RFC-4180 + DDE neutralization).
 */

export const MY_CONTRIBUTION_TYPES = ["all", "give", "back"] as const
export type MyContributionTypeFilter = (typeof MY_CONTRIBUTION_TYPES)[number]

export const MY_CONTRIBUTION_STATUSES = ["all", "matched", "pending"] as const
export type MyContributionStatusFilter = (typeof MY_CONTRIBUTION_STATUSES)[number]

export const MY_CONTRIBUTION_YEAR_MIN = 2020
export const MY_CONTRIBUTION_YEAR_MAX = 2100

/** Maximum rows included in one personal CSV export (bounded with `limit + 1` lookahead). */
export const MY_CONTRIBUTION_EXPORT_MAX_ROWS = 5_000
/** Rows fetched per keyset batch during export (safely under PostgREST's 1,000-row cap even with +1 lookahead). */
export const MY_CONTRIBUTION_EXPORT_BATCH_SIZE = 500
/** Maximum rows shown in one `/quan-ly/dong-gop` screen render. */
export const MY_CONTRIBUTION_PAGE_LIMIT = 200

/** Contribution statuses representing confirmed/verified incoming money. */
export const MATCHED_CONTRIBUTION_STATUSES = ["received", "paid"] as const
/** Contribution statuses still awaiting transfer, campaign completion, or remaining payment. */
export const PENDING_CONTRIBUTION_STATUSES = ["awaiting_transfer", "pledged", "payment_due", "partially_paid"] as const

export const MY_CONTRIBUTION_TYPE_LABELS: Record<MyContributionTypeFilter, string> = {
  all: "Tất cả loại",
  give: "Chiến dịch từ thiện",
  back: "Dự án sáng tạo",
}

export const MY_CONTRIBUTION_STATUS_LABELS: Record<MyContributionStatusFilter, string> = {
  all: "Tất cả trạng thái",
  matched: "Đã ghi nhận / Đã thanh toán",
  pending: "Đang chờ chuyển khoản / xử lý",
}

export interface MyContributionFilters {
  type: MyContributionTypeFilter
  status: MyContributionStatusFilter
  year: number | null
}

/** Explicit columns read for personal CSV export (zero `*`, zero shipping/guest PII). */
export const MY_CONTRIBUTION_EXPORT_COLUMNS =
  "id, kind, campaign_id, reference_code, intended_amount, received_amount, status, created_at, " +
  "campaign:campaigns(slug, title, status)"

export interface MyContributionExportRow {
  id: string
  kind: "donation" | "pledge"
  campaign_id: string
  reference_code: string
  intended_amount: number
  received_amount: number
  status: string
  created_at: string
  campaign: { slug: string; title: string; status: CampaignStatus } | null
}

export interface MyContributionCursor {
  created_at: string
  id: string
}

const VIETNAM_OFFSET_MS = 7 * 60 * 60 * 1000

/** Coerces PostgREST numeric/bigint values (which may arrive as strings) into finite non-negative numbers. */
function nonNegativeAmount(value: unknown): number {
  const n = typeof value === "number" ? value : Number(value ?? 0)
  return Number.isFinite(n) && n > 0 ? n : 0
}

function firstParam(value: string | string[] | undefined): string {
  return (Array.isArray(value) ? value[0] : value)?.trim() ?? ""
}

function isValidYear(value: number): boolean {
  return Number.isInteger(value) && value >= MY_CONTRIBUTION_YEAR_MIN && value <= MY_CONTRIBUTION_YEAR_MAX
}

function parseYear(raw: string): number | null {
  if (!/^\d{4}$/.test(raw)) return null
  const year = Number(raw)
  return isValidYear(year) ? year : null
}

/** Parses and normalizes `/quan-ly/dong-gop` and `/quan-ly/dong-gop/export` URL query params. */
export function parseMyContributionFilters(
  params: Record<string, string | string[] | undefined>
): MyContributionFilters {
  const rawType = firstParam(params.type)
  const rawStatus = firstParam(params.status)
  const rawYear = firstParam(params.year)

  const type: MyContributionTypeFilter = rawType === "give" || rawType === "back" ? rawType : "all"
  const status: MyContributionStatusFilter = rawStatus === "matched" || rawStatus === "pending" ? rawStatus : "all"
  const year = parseYear(rawYear)

  return { type, status, year }
}

export function hasActiveMyContributionFilters(filters: MyContributionFilters): boolean {
  return filters.type !== "all" || filters.status !== "all" || filters.year !== null
}

function buildFilterSearchParams(filters: Partial<MyContributionFilters>): URLSearchParams {
  const params = new URLSearchParams()
  if (filters.type && filters.type !== "all") params.set("type", filters.type)
  if (filters.status && filters.status !== "all") params.set("status", filters.status)
  if (typeof filters.year === "number" && isValidYear(filters.year)) params.set("year", String(filters.year))
  return params
}

/** Builds a `/quan-ly/dong-gop` URL preserving active filters and omitting defaults. */
export function myContributionsHref(filters: Partial<MyContributionFilters> = {}): string {
  const query = buildFilterSearchParams(filters).toString()
  return query ? `/quan-ly/dong-gop?${query}` : "/quan-ly/dong-gop"
}

/** Builds a `/quan-ly/dong-gop/export` URL preserving active filters and omitting defaults. */
export function myContributionsExportHref(filters: Partial<MyContributionFilters> = {}): string {
  const query = buildFilterSearchParams(filters).toString()
  return query ? `/quan-ly/dong-gop/export?${query}` : "/quan-ly/dong-gop/export"
}

/**
 * Safe ASCII `Content-Disposition` filename restricted to `[a-z0-9-]`, e.g.
 * `give-lich-su-ung-ho-2026.csv` or `give-lich-su-ung-ho-2026-give-matched.csv`.
 */
export function myContributionsExportFilename(filters: Partial<MyContributionFilters> = {}): string {
  const parts = ["give-lich-su-ung-ho"]
  if (typeof filters.year === "number" && isValidYear(filters.year)) parts.push(String(filters.year))
  if (filters.type && filters.type !== "all") parts.push(filters.type)
  if (filters.status && filters.status !== "all") parts.push(filters.status)
  return `${csvFilenameSlug(parts.join("-"), "give-lich-su-ung-ho")}.csv`
}

/**
 * Exact half-open `[gte, lt)` UTC ISO bounds for one calendar year in Vietnam time
 * (`Asia/Ho_Chi_Minh`, fixed UTC+07:00 without DST).
 *
 * Example for `2026`:
 * - `gte`: `2025-12-31T17:00:00.000Z` (2026-01-01 00:00:00+07:00)
 * - `lt`:  `2026-12-31T17:00:00.000Z` (2027-01-01 00:00:00+07:00)
 */
export function vnYearBounds(year: number): { gte: string; lt: string } | null {
  if (!isValidYear(year)) return null
  return {
    gte: new Date(Date.UTC(year, 0, 1, -7, 0, 0, 0)).toISOString(),
    lt: new Date(Date.UTC(year + 1, 0, 1, -7, 0, 0, 0)).toISOString(),
  }
}

/** Calendar year of `now` in Vietnam time (`Asia/Ho_Chi_Minh`, UTC+07:00). */
export function vnCurrentYear(now = new Date()): number {
  return new Date(now.getTime() + VIETNAM_OFFSET_MS).getUTCFullYear()
}

/** Descending selectable years for the `/quan-ly/dong-gop` year filter, always including an active valid year. */
export function selectableContributionYears(now = new Date(), selectedYear: number | null = null): number[] {
  const current = Math.min(MY_CONTRIBUTION_YEAR_MAX, Math.max(MY_CONTRIBUTION_YEAR_MIN, vnCurrentYear(now)))
  const floor = Math.min(current, 2025)
  const years = new Set<number>()
  for (let y = current; y >= floor; y -= 1) years.add(y)
  if (selectedYear !== null && isValidYear(selectedYear)) years.add(selectedYear)
  return [...years].sort((a, b) => b - a)
}

/** Human-readable Vietnamese description of the active filter scope (for print header & status bar). */
export function filterScopeDescription(filters: MyContributionFilters): string {
  const parts: string[] = []
  if (filters.type !== "all") parts.push(MY_CONTRIBUTION_TYPE_LABELS[filters.type])
  if (filters.status !== "all") parts.push(MY_CONTRIBUTION_STATUS_LABELS[filters.status])
  if (filters.year !== null) parts.push(`Năm ${filters.year}`)
  return parts.length > 0 ? parts.join(" · ") : "Toàn bộ lịch sử"
}

/**
 * True ONLY for rows representing confirmed/verified incoming contributions
 * (`donation` with status `received`, or `pledge` with status `paid`).
 * Cancelled, unmatched, pending, expired, lapsed, and refunded rows are NEVER counted as paid.
 */
export function isVerifiedContribution(row: { kind: string; status: string }): boolean {
  return (row.kind === "donation" && row.status === "received") || (row.kind === "pledge" && row.status === "paid")
}

/**
 * Verified paid amount (in VND) for one contribution row.
 * Returns `0` for any non-verified row (pending, cancelled, expired, lapsed, refund_due, refunded).
 * For a `paid` pledge with a known net balance, refunds are subtracted so totals never overstate net paid.
 */
export function verifiedContributionAmount(
  row: { kind: string; status: string; received_amount: number | string },
  balance?: { received_amount: number | string; refunded_amount: number | string } | null
): number {
  if (!isVerifiedContribution(row)) return 0
  if (row.kind === "pledge" && balance) {
    return Math.max(0, nonNegativeAmount(balance.received_amount) - nonNegativeAmount(balance.refunded_amount))
  }
  return nonNegativeAmount(row.received_amount)
}

export interface MyContributionsSummary {
  totalCount: number
  verifiedCount: number
  verifiedTotalVnd: number
}

/** Aggregates row count, verified count, and verified total VND across the currently visible contribution rows. */
export function summarizeMyContributions(
  rows: readonly { id: string; kind: string; status: string; received_amount: number | string }[],
  balances?: ReadonlyMap<string, { received_amount: number | string; refunded_amount: number | string }>
): MyContributionsSummary {
  let verifiedCount = 0
  let verifiedTotalVnd = 0
  for (const row of rows) {
    if (isVerifiedContribution(row)) {
      verifiedCount += 1
      verifiedTotalVnd += verifiedContributionAmount(row, balances?.get(row.id) ?? null)
    }
  }
  return {
    totalCount: rows.length,
    verifiedCount,
    verifiedTotalVnd,
  }
}

/** Human-readable Vietnamese status label for either a donation or a pledge. */
export function contributionStatusLabel(row: { kind: string; status: string }): string {
  return row.kind === "pledge" ? pledgeStatusLabel(row.status) : donationStatusLabel(row.status)
}

/**
 * Public statement path (or absolute URL when a valid `http(s)` origin is supplied)
 * for a contribution whose campaign is publicly viewable and has a valid slug.
 * When a non-empty `referenceCode` is provided, appends `?q=<encoded>` so the
 * visitor lands directly on their row in the public statement.
 * Returns `""` for missing, non-public (draft/approved/suspended/cancelled), or malformed slugs.
 */
export function publicCampaignStatementLink(
  campaign: { slug: string; status: CampaignStatus } | null | undefined,
  origin?: string,
  referenceCode?: string | null
): string {
  if (!campaign || !isPublicStatus(campaign.status) || !SLUG_PATTERN.test(campaign.slug)) return ""
  const trimmedCode = typeof referenceCode === "string" ? referenceCode.trim() : ""
  const query = trimmedCode ? `?q=${encodeURIComponent(trimmedCode)}` : ""
  const path = `/chien-dich/${campaign.slug}/sao-ke${query}`
  const safeOrigin = origin ? siteOrigin(origin) : undefined
  return safeOrigin ? `${safeOrigin}${path}` : path
}

export const MY_CONTRIBUTIONS_CSV_HEADERS = [
  "Thời gian (VN)",
  "Chiến dịch",
  "Loại",
  "Mã đối chiếu",
  "Số tiền dự định / cam kết (VND)",
  "Số tiền đã khớp (VND)",
  "Trạng thái",
  "Sao kê công khai",
] as const

export interface MyContributionCsvOptions {
  origin?: string
  balances?: ReadonlyMap<string, { received_amount: number | string; refunded_amount: number | string }>
}

/** Formats one personal contribution row into the CSV columns for `buildCsv`. */
export function myContributionCsvRow(
  row: MyContributionExportRow,
  options?: MyContributionCsvOptions
): [string, string, "give" | "back", string, number, number, string, string] {
  const type: "give" | "back" = row.kind === "pledge" ? "back" : "give"
  const campaignTitle = row.campaign?.title ?? "Chiến dịch không còn công khai"
  const declaredAmount = nonNegativeAmount(row.intended_amount)
  const verifiedAmount = verifiedContributionAmount(row, options?.balances?.get(row.id) ?? null)
  const statementLink = publicCampaignStatementLink(row.campaign, options?.origin)

  return [
    formatDateTime(row.created_at),
    campaignTitle,
    type,
    row.reference_code,
    declaredAmount,
    verifiedAmount,
    contributionStatusLabel(row),
    statementLink,
  ]
}

/** Serializes personal contributions into a UTF-8 BOM, formula-safe RFC-4180 CSV string. */
export function buildMyContributionsCsv(
  rows: readonly MyContributionExportRow[],
  options?: MyContributionCsvOptions
): string {
  const csvRows: (readonly CsvCell[])[] = [
    MY_CONTRIBUTIONS_CSV_HEADERS,
    ...rows.map((row) => myContributionCsvRow(row, options)),
  ]
  return buildCsv(csvRows)
}

function quotePostgrestValue(value: string): string {
  return `"${value.replaceAll("\\", "\\\\").replaceAll('"', '\\"')}"`
}

/**
 * PostgREST `.or(...)` filter matching rows strictly after `cursor` in
 * deterministic `(created_at DESC, id DESC)` order for keyset pagination.
 */
export function myContributionCursorFilter(cursor: MyContributionCursor): string {
  const createdAt = quotePostgrestValue(cursor.created_at)
  const id = quotePostgrestValue(cursor.id)
  return `created_at.lt.${createdAt},and(created_at.eq.${createdAt},id.lt.${id})`
}

interface FilterableQuery<T> {
  eq(column: string, value: string): T
  in(column: string, values: readonly string[]): T
  gte(column: string, value: string): T
  lt(column: string, value: string): T
}

/** Applies validated `type`, `status`, and Vietnam-timezone `year` filters to a `contributions` query. */
export function applyMyContributionFilters<T extends FilterableQuery<T>>(query: T, filters: MyContributionFilters): T {
  let next = query
  if (filters.type === "give") next = next.eq("kind", "donation")
  else if (filters.type === "back") next = next.eq("kind", "pledge")

  if (filters.status === "matched") next = next.in("status", [...MATCHED_CONTRIBUTION_STATUSES])
  else if (filters.status === "pending") next = next.in("status", [...PENDING_CONTRIBUTION_STATUSES])

  if (filters.year !== null) {
    const bounds = vnYearBounds(filters.year)
    if (bounds) {
      next = next.gte("created_at", bounds.gte).lt("created_at", bounds.lt)
    }
  }
  return next
}

function mapExportRows(data: unknown): MyContributionExportRow[] {
  return ((data ?? []) as unknown as MyContributionExportRow[]).map((row) => ({
    ...row,
    intended_amount: nonNegativeAmount(row.intended_amount),
    received_amount: nonNegativeAmount(row.received_amount),
  }))
}

/**
 * Reads one batch of the caller's own contributions strictly after `cursor` in
 * deterministic `(created_at DESC, id DESC)` order using keyset pagination
 * without `COUNT(*)`. Requests `limit + 1` rows so CSV export detects more rows
 * and truncation accurately.
 */
export async function listMyContributionsKeyset(
  db: Db,
  userId: string,
  filters: MyContributionFilters,
  cursor: MyContributionCursor | null = null,
  limit = MY_CONTRIBUTION_EXPORT_BATCH_SIZE
): Promise<{ rows: MyContributionExportRow[]; nextCursor: MyContributionCursor | null; hasMore: boolean }> {
  const normalizedLimit = Number.isFinite(limit) ? Math.trunc(limit) : MY_CONTRIBUTION_EXPORT_BATCH_SIZE
  const safeLimit = Math.max(1, Math.min(MY_CONTRIBUTION_EXPORT_BATCH_SIZE, normalizedLimit))

  let query = applyMyContributionFilters(
    db.from("contributions").select(MY_CONTRIBUTION_EXPORT_COLUMNS).eq("contributor_user_id", userId),
    filters
  )
  if (cursor) {
    query = query.or(myContributionCursorFilter(cursor))
  }

  const { data, error } = await query
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .limit(safeLimit + 1)
  if (error) throw error

  const fetched = mapExportRows(data)
  const hasMore = fetched.length > safeLimit
  const rows = hasMore ? fetched.slice(0, safeLimit) : fetched
  const last = rows.at(-1)
  const nextCursor = hasMore && last ? { created_at: last.created_at, id: last.id } : null
  return { rows, nextCursor, hasMore }
}
