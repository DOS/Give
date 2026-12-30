import { STATUS_LABELS, type CampaignStatus, type Db } from "./campaigns"
import { buildCsv, csvFilenameSlug, type CsvCell } from "./csv"
import { FINANCE_ROLES, normalizePersonName } from "./receiving-accounts"

/**
 * Admin Corporate Sponsor Matching & Bank Statement Reconciliation Workbench
 * (`/admin/matches`, `/admin/matches/export`, DOS/Give#491).
 *
 * Security & privacy invariants:
 * - Self-contained module (never imports from `sponsor-matching.ts`).
 * - Strictly caller-authenticated `dbAs(session.accessToken)` ONLY (ZERO `dbService()`).
 * - Strict `FINANCE_ROLES` (`finance`, `admin`) RBAC checked via
 *   `isMatchesFinanceStaffStrict(db)` BEFORE any match or bank-transaction read;
 *   throws on PostgREST/JWT/DB errors so expired JWTs (`PGRST301`/`PGRST303`)
 *   cleanly redirect to login (pages) or return `401` (exports), and DB outages
 *   fail closed.
 * - CSV exports emit governance & reconciliation columns only (zero staff/organizer
 *   UUIDs) with UTF-8 BOM, RFC-4180 quoting/CRLF, and DDE formula neutralization
 *   covering `=`, `+`, `-`, `@`, `\t`, `\r`, `\n` as well as leading whitespace,
 *   control (`\p{Cc}`), and invisible format (`\p{Cf}`) characters.
 */

export const MATCHES_EXPORT_PRIVATE_HEADERS = {
  "Cache-Control": "private, no-store, max-age=0",
  Pragma: "no-cache",
  Vary: "Cookie",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer",
  "X-Robots-Tag": "noindex, nofollow",
} as const

export const ADMIN_MATCHES_MAX_QUERY_LENGTH = 120
export const MIN_SPONSOR_MATCH_CAP_VND = 100_000
export const MAX_SPONSOR_MATCH_CAP_VND = 9_999_999_999_999
export const SPONSOR_NAME_MIN = 2
export const SPONSOR_NAME_MAX = 120
export const SPONSOR_TAGLINE_MAX = 160
export const SPONSOR_WEBSITE_URL_MAX = 300
export const SPONSOR_LOGO_URL_MAX = 500
export const SPONSOR_NOTE_MAX = 1_000

export type RawSearchParams = Record<string, string | string[] | undefined>

export const SPONSOR_MATCH_STATUSES = [
  "draft",
  "active",
  "paused",
  "closed_pending_transfer",
  "fulfilled",
  "cancelled",
] as const
export type SponsorMatchStatus = (typeof SPONSOR_MATCH_STATUSES)[number]

export const OPEN_SPONSOR_MATCH_STATUSES: ReadonlySet<SponsorMatchStatus> = new Set([
  "draft",
  "active",
  "paused",
  "closed_pending_transfer",
])

export const COMMITTED_OPEN_SPONSOR_MATCH_STATUSES: ReadonlySet<SponsorMatchStatus> = new Set([
  "active",
  "paused",
  "closed_pending_transfer",
])

export const RECONCILABLE_SPONSOR_MATCH_STATUSES: ReadonlySet<SponsorMatchStatus> = new Set([
  "active",
  "paused",
  "closed_pending_transfer",
])

export const TERMINAL_SPONSOR_MATCH_STATUSES: ReadonlySet<SponsorMatchStatus> = new Set(["fulfilled", "cancelled"])

export const SPONSOR_MATCH_STATUS_LABELS: Readonly<Record<SponsorMatchStatus, string>> = {
  draft: "Bản nháp",
  active: "Đang đối ứng",
  paused: "Tạm dừng",
  closed_pending_transfer: "Chờ chuyển khoản",
  fulfilled: "Đã đối soát sao kê",
  cancelled: "Đã hủy",
}

export const ADMIN_MATCHES_STATUS_FILTERS = [
  "all",
  "active",
  "closed_pending_transfer",
  "paused",
  "draft",
  "fulfilled",
  "cancelled",
] as const
export type AdminMatchesStatusFilter = (typeof ADMIN_MATCHES_STATUS_FILTERS)[number]

export const ADMIN_MATCHES_STATUS_FILTER_LABELS: Readonly<Record<AdminMatchesStatusFilter, string>> = {
  all: "Tất cả",
  active: SPONSOR_MATCH_STATUS_LABELS.active,
  closed_pending_transfer: SPONSOR_MATCH_STATUS_LABELS.closed_pending_transfer,
  paused: SPONSOR_MATCH_STATUS_LABELS.paused,
  draft: SPONSOR_MATCH_STATUS_LABELS.draft,
  fulfilled: SPONSOR_MATCH_STATUS_LABELS.fulfilled,
  cancelled: SPONSOR_MATCH_STATUS_LABELS.cancelled,
}

export const ADMIN_MATCHES_SORTS = ["priority", "newest", "cap_desc", "verified_desc"] as const
export type AdminMatchesSort = (typeof ADMIN_MATCHES_SORTS)[number]

export const ADMIN_MATCHES_SORT_LABELS: Readonly<Record<AdminMatchesSort, string>> = {
  priority: "Ưu tiên xử lý (chờ chuyển khoản trước)",
  newest: "Mới tạo nhất",
  cap_desc: "Hạn mức cam kết cao nhất",
  verified_desc: "Thực nhận đã đối soát cao nhất",
}

const STATUS_FILTER_SET: ReadonlySet<string> = new Set(ADMIN_MATCHES_STATUS_FILTERS)
const SORT_SET: ReadonlySet<string> = new Set(ADMIN_MATCHES_SORTS)
const STATUS_VALUE_SET: ReadonlySet<string> = new Set(SPONSOR_MATCH_STATUSES)

export interface AdminMatchesFilters {
  status: AdminMatchesStatusFilter
  q: string
  sort: AdminMatchesSort
}

export const DEFAULT_ADMIN_MATCHES_FILTERS: Readonly<AdminMatchesFilters> = {
  status: "all",
  q: "",
  sort: "priority",
}

/** Exact row returned by `give.list_admin_sponsor_matches()`. */
export interface AdminSponsorMatchRow {
  id: string
  campaign_id: string
  campaign_slug: string
  campaign_title: string
  campaign_status: CampaignStatus
  campaign_organizer_id: string
  sponsor_name: string
  sponsor_tagline: string | null
  sponsor_website_url: string | null
  sponsor_logo_url: string | null
  ratio_num: number
  ratio_den: number
  match_cap_vnd: number
  starts_at: string
  ends_at: string | null
  status: SponsorMatchStatus
  eligible_community_vnd: number
  matched_commitment_vnd: number
  remaining_cap_vnd: number | null
  settlement_bank_transaction_id: string | null
  verified_amount_vnd: number | null
  eligible_at_fulfillment_vnd: number | null
  reconciliation_note: string | null
  fulfilled_at: string | null
  settlement_booked_at: string | null
  created_at: string
  updated_at: string
}

/** A `give` campaign selectable in the Create Sponsor Match form. */
export interface AdminMatchCampaignOption {
  id: string
  slug: string
  title: string
  status: CampaignStatus
  organizer_id: string
  hasOpenMatch: boolean
  isSelfOwned: boolean
}

/** An open incoming VND `unmatched_in` bank transaction eligible for sponsor match reconciliation. */
export interface ReconcilableBankTransaction {
  id: string
  campaign_id: string
  provider_tx_id: string
  amount: number
  asset: string
  booked_at: string
  booked_date_only: boolean
  description: string | null
  counterparty_name: string | null
  counterparty_account_masked: string | null
}

export interface AdminSponsorMatchWorkbenchItem {
  match: AdminSponsorMatchRow
  own: boolean
  isOpen: boolean
  isReconcilable: boolean
  isTerminal: boolean
  isExhaustedActive: boolean
  isExpiredActive: boolean
  isReconciledFulfilled: boolean
  isUnreconciledFulfilled: boolean
  accrualPercent: number
  candidateTransactions: ReconcilableBankTransaction[]
}

export interface AdminMatchesSummary {
  totalCount: number
  draftCount: number
  activeCount: number
  exhaustedActiveCount: number
  pausedCount: number
  pendingTransferCount: number
  fulfilledCount: number
  unreconciledFulfilledCount: number
  cancelledCount: number
  openCount: number
  openCommittedCapVnd: number
  openAccruedCommitmentVnd: number
  totalVerifiedVnd: number
  selfOwnedOpenCount: number
}

export interface AdminMatchesWorkbenchData {
  items: AdminSponsorMatchWorkbenchItem[]
  summary: AdminMatchesSummary
  campaignOptions: AdminMatchCampaignOption[]
}

function firstParam(value: string | string[] | undefined): string {
  if (Array.isArray(value)) return value[0] ?? ""
  return value ?? ""
}

function timestampMs(iso: string | null | undefined): number {
  if (!iso) return 0
  const parsed = Date.parse(iso)
  return Number.isFinite(parsed) ? parsed : 0
}

const MAX_SAFE_BIGINT = BigInt(Number.MAX_SAFE_INTEGER)

function clampBigIntToSafeInt(value: bigint): number {
  if (value <= 0n) return 0
  return value > MAX_SAFE_BIGINT ? Number.MAX_SAFE_INTEGER : Number(value)
}

/**
 * Strictly parses a nullable non-negative integer VND value:
 * preserves explicit `0` while returning `null` for `null`, `undefined`,
 * empty/whitespace strings, booleans/objects, non-finite inputs, or negative values.
 */
function toNullableNonNegativeInt(value: unknown): number | null {
  if (value === null || value === undefined) return null
  if (typeof value === "bigint") {
    if (value < 0n) return null
    return value > MAX_SAFE_BIGINT ? Number.MAX_SAFE_INTEGER : Number(value)
  }
  let n: number
  if (typeof value === "number") {
    n = value
  } else if (typeof value === "string") {
    const trimmed = value.trim()
    if (trimmed === "") return null
    n = Number(trimmed)
  } else {
    return null
  }
  if (!Number.isFinite(n) || n < 0) return null
  return Math.min(Number.MAX_SAFE_INTEGER, Math.trunc(n) || 0)
}

function toNonNegativeInt(value: unknown): number {
  return toNullableNonNegativeInt(value) ?? 0
}

function toPositiveInt(value: unknown, fallback: number): number {
  const n = toNullableNonNegativeInt(value)
  return n !== null && n > 0 ? n : fallback
}

/**
 * Returns `true` iff the match is a bank-reconciled `fulfilled` round with an
 * explicit finite non-negative `verified_amount_vnd` (preserving explicit `0 ₫`).
 * `null`, `undefined`, malformed, or negative values fail closed to `false`.
 */
export function isReconciledFulfilledAdminMatch(
  match: Pick<AdminSponsorMatchRow, "status" | "verified_amount_vnd">
): boolean {
  return match.status === "fulfilled" && toNullableNonNegativeInt(match.verified_amount_vnd) !== null
}

/**
 * Returns `true` iff the match has `status === "fulfilled"` without a valid
 * bank-verified settlement amount (`verified_amount_vnd === null` or malformed).
 */
export function isUnreconciledFulfilledAdminMatch(
  match: Pick<AdminSponsorMatchRow, "status" | "verified_amount_vnd">
): boolean {
  return match.status === "fulfilled" && !isReconciledFulfilledAdminMatch(match)
}

/**
 * Returns `true` iff an `active` match has explicitly exhausted its matching cap
 * (finite non-negative `remaining_cap_vnd <= 0`). Null, missing, negative, or
 * non-finite values fail closed to `false` so malformed rows are never falsely
 * marked as exhausted.
 */
export function isExhaustedActiveAdminMatch(
  match: Pick<AdminSponsorMatchRow, "status" | "remaining_cap_vnd">
): boolean {
  if (match.status !== "active") return false
  const remaining = toNullableNonNegativeInt(match.remaining_cap_vnd)
  return remaining !== null && remaining <= 0
}

/**
 * Returns `true` iff an `active` match has passed its `ends_at` window
 * (`now > ends_at`, matching DB `bt.booked_at <= p_ends_at`), signaling finance
 * staff to move it to `closed_pending_transfer`.
 */
export function isExpiredActiveAdminMatch(
  match: Pick<AdminSponsorMatchRow, "status" | "ends_at">,
  now: Date | number | string = Date.now()
): boolean {
  if (match.status !== "active" || !match.ends_at) return false
  const nowMs = typeof now === "number" ? now : now instanceof Date ? now.getTime() : Date.parse(now)
  const endsAtMs = Date.parse(match.ends_at)
  if (!Number.isFinite(nowMs) || !Number.isFinite(endsAtMs)) return false
  return nowMs > endsAtMs
}

/** Canonical Vietnamese status label shared by `/admin/matches` cards and CSV exports. */
export function adminSponsorMatchStatusLabel(
  item: Pick<AdminSponsorMatchWorkbenchItem, "match" | "isExhaustedActive" | "isUnreconciledFulfilled">
): string {
  if (item.isExhaustedActive) return "Đã chạm trần đối ứng"
  if (item.isUnreconciledFulfilled) return "Chờ đối soát"
  return SPONSOR_MATCH_STATUS_LABELS[item.match.status]
}

function hasControlChars(value: string): boolean {
  return /[\p{Cc}]/u.test(value)
}

// ---------------------------------------------------------------------------
// Input validation & Vietnam timestamp parsing (shared by actions & UI)
// ---------------------------------------------------------------------------

/** Validates a sponsor name (2..120 chars, no control characters). */
export function validateSponsorName(raw: string): { ok: true; value: string } | { ok: false; message: string } {
  const value = raw.trim()
  if (value.length < SPONSOR_NAME_MIN || value.length > SPONSOR_NAME_MAX || hasControlChars(value)) {
    return {
      ok: false,
      message: `Tên nhà tài trợ phải từ ${SPONSOR_NAME_MIN} đến ${SPONSOR_NAME_MAX} ký tự và không chứa ký tự điều khiển.`,
    }
  }
  return { ok: true, value }
}

/** Validates an optional sponsor tagline (max 160 chars, no control characters). */
export function validateSponsorTagline(
  raw: string
): { ok: true; value: string | null } | { ok: false; message: string } {
  const value = raw.trim()
  if (value === "") return { ok: true, value: null }
  if (value.length > SPONSOR_TAGLINE_MAX || hasControlChars(value)) {
    return {
      ok: false,
      message: `Khẩu hiệu nhà tài trợ tối đa ${SPONSOR_TAGLINE_MAX} ký tự và không chứa ký tự điều khiển.`,
    }
  }
  return { ok: true, value }
}

const FORBIDDEN_URL_CHARS = /[\s<>"]/
const FORBIDDEN_HOST_SUFFIXES = [".localhost", ".local", ".internal", ".home.arpa", ".localdomain"] as const
const IPV4_DOTTED_QUAD = /^(?:\d{1,3}\.){3}\d{1,3}$/
const NUMERIC_OR_HEX_LABEL = /^(?:0x[0-9a-f]+|\d+)$/i
const VALID_PUBLIC_TLD = /^(?:[a-z]{2,63}|xn--[a-z0-9-]{2,59})$/
const SVG_PATH_PATTERN = /\.svgz?(?:$|[/?#])|(?:^|\/)svg(?:\/|$)/i

function isForbiddenHost(rawHostname: string): boolean {
  const host = rawHostname.toLowerCase().replace(/\.+$/, "")
  if (!host || !host.includes(".")) return true
  if (host === "localhost" || FORBIDDEN_HOST_SUFFIXES.some((suffix) => host.endsWith(suffix))) return true
  if (host.startsWith("[") || host.includes(":")) return true
  if (IPV4_DOTTED_QUAD.test(host)) return true
  const labels = host.split(".")
  if (labels.some((label) => label.length === 0)) return true
  if (labels.every((label) => NUMERIC_OR_HEX_LABEL.test(label))) return true
  const tld = labels[labels.length - 1] ?? ""
  if (!VALID_PUBLIC_TLD.test(tld)) return true
  return false
}

function hasSvgPath(pathname: string): boolean {
  if (SVG_PATH_PATTERN.test(pathname)) return true
  try {
    const decoded = decodeURIComponent(pathname)
    if (decoded !== pathname && SVG_PATH_PATTERN.test(decoded)) return true
  } catch {
    return true
  }
  return false
}

/**
 * Validates an optional HTTPS URL (website or logo) with SSRF/XSS/credential
 * hardening matching the database constraints:
 * - Enforces `maxLength` (300 for website, 500 for logo).
 * - Rejects control chars, whitespace, `<`, `>`, `"`, non-`https://`, userinfo
 *   (`user:pass@`), explicit ports (including `:443`), single-label/local/internal
 *   hosts, IPv4/numeric/hex/octal/IPv6 literals, and SVG paths when `blockSvg` is set.
 */
export function validateOptionalHttpsUrl(
  raw: string,
  fieldLabel: string,
  options: { maxLength?: number; blockSvg?: boolean } = {}
): { ok: true; value: string | null } | { ok: false; message: string } {
  const maxLength = options.maxLength ?? SPONSOR_WEBSITE_URL_MAX
  const value = raw.trim()
  if (value === "") return { ok: true, value: null }
  if (
    value.length > maxLength ||
    hasControlChars(value) ||
    FORBIDDEN_URL_CHARS.test(value) ||
    !/^https:\/\//i.test(value)
  ) {
    return {
      ok: false,
      message: `${fieldLabel} phải bắt đầu bằng https:// (tối đa ${maxLength} ký tự) và không chứa khoảng trắng hay ký tự đặc biệt.`,
    }
  }
  const authorityMatch = /^https:\/\/([^/?#]+)/i.exec(value)
  if (!authorityMatch || authorityMatch[1].includes("@") || authorityMatch[1].includes(":")) {
    return {
      ok: false,
      message: `${fieldLabel} không được chứa thông tin đăng nhập, cổng kết nối hoặc địa chỉ IP.`,
    }
  }
  let parsed: URL
  try {
    parsed = new URL(value)
  } catch {
    return { ok: false, message: `${fieldLabel} không hợp lệ (chỉ chấp nhận https://).` }
  }
  if (
    parsed.protocol !== "https:" ||
    parsed.username !== "" ||
    parsed.password !== "" ||
    parsed.port !== "" ||
    isForbiddenHost(parsed.hostname)
  ) {
    return {
      ok: false,
      message: `${fieldLabel} phải dùng tên miền công khai hợp lệ qua https:// (không chấp nhận localhost, tên miền nội bộ hay địa chỉ IP).`,
    }
  }
  if (options.blockSvg && hasSvgPath(parsed.pathname)) {
    return {
      ok: false,
      message: `${fieldLabel} không hỗ trợ định dạng SVG. Hãy dùng ảnh PNG, JPEG hoặc WebP qua https://.`,
    }
  }
  return { ok: true, value }
}

function isValidCalendarDate(year: number, month: number, day: number): boolean {
  if (year < 2000 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) return false
  const probe = new Date(Date.UTC(year, month - 1, day))
  return probe.getUTCFullYear() === year && probe.getUTCMonth() === month - 1 && probe.getUTCDate() === day
}

/**
 * Parses a date or datetime string for sponsor match windows:
 * - `YYYY-MM-DD`: interpreted in Asia/Ho_Chi_Minh (+07:00), defaulting to
 *   `00:00:00+07:00` for `start` and `23:59:59+07:00` for `end`.
 * - `YYYY-MM-DDTHH:MM` or `YYYY-MM-DDTHH:MM:SS`: interpreted in Asia/Ho_Chi_Minh (+07:00).
 * - Full ISO-8601 timestamp with `Z` or `[+-]HH:MM`: validated and normalized via `toISOString()`.
 *
 * Rejects impossible calendar dates such as `2026-02-30` or `2026-13-01`.
 */
export function parseVietnamMatchTimestamp(
  raw: string,
  boundary: "start" | "end"
): { ok: true; value: string | null } | { ok: false; message: string } {
  const value = raw.trim()
  if (value === "") return { ok: true, value: null }

  const dateOnly = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value)
  if (dateOnly) {
    const [, y, m, d] = dateOnly
    if (!isValidCalendarDate(Number(y), Number(m), Number(d))) {
      return { ok: false, message: "Ngày không hợp lệ." }
    }
    const suffix = boundary === "start" ? "T00:00:00+07:00" : "T23:59:59+07:00"
    const parsed = new Date(`${value}${suffix}`)
    if (Number.isNaN(parsed.getTime())) return { ok: false, message: "Ngày không hợp lệ." }
    return { ok: true, value: parsed.toISOString() }
  }

  const localDateTime = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?$/.exec(value)
  if (localDateTime) {
    const [, y, m, d, hh, mm, ss = "00"] = localDateTime
    const hour = Number(hh)
    const minute = Number(mm)
    const second = Number(ss)
    if (
      !isValidCalendarDate(Number(y), Number(m), Number(d)) ||
      hour < 0 ||
      hour > 23 ||
      minute < 0 ||
      minute > 59 ||
      second < 0 ||
      second > 59
    ) {
      return { ok: false, message: "Ngày giờ không hợp lệ." }
    }
    const parsed = new Date(`${y}-${m}-${d}T${hh}:${mm}:${ss}+07:00`)
    if (Number.isNaN(parsed.getTime())) return { ok: false, message: "Ngày giờ không hợp lệ." }
    return { ok: true, value: parsed.toISOString() }
  }

  const isoWithTz = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.\d{1,6})?)?(Z|[+-]\d{2}:\d{2})$/.exec(
    value
  )
  if (isoWithTz) {
    const [, y, m, d, hh, mm, ss = "00"] = isoWithTz
    const hour = Number(hh)
    const minute = Number(mm)
    const second = Number(ss)
    if (
      !isValidCalendarDate(Number(y), Number(m), Number(d)) ||
      hour < 0 ||
      hour > 23 ||
      minute < 0 ||
      minute > 59 ||
      second < 0 ||
      second > 59
    ) {
      return { ok: false, message: "Ngày giờ không hợp lệ." }
    }
    const parsed = new Date(value)
    if (Number.isNaN(parsed.getTime())) return { ok: false, message: "Ngày giờ không hợp lệ." }
    return { ok: true, value: parsed.toISOString() }
  }

  return { ok: false, message: "Ngày giờ không hợp lệ. Hãy chọn ngày hoặc nhập theo định dạng YYYY-MM-DD." }
}

// ---------------------------------------------------------------------------
// Strict Finance/Admin RBAC (Caller RLS Only)
// ---------------------------------------------------------------------------

/**
 * Strict `FINANCE_ROLES` (`finance`, `admin`) check via caller-authenticated
 * `dbAs(session.accessToken)`. Rethrows any PostgREST/JWT/DB error instead of
 * swallowing it into `false`, so callers distinguish expired JWTs
 * (`PGRST301`/`PGRST303`) and DB outages from an authenticated non-finance user.
 */
export async function isMatchesFinanceStaffStrict(db: Db): Promise<boolean> {
  const { data, error } = await db.rpc("is_admin", { p_roles: [...FINANCE_ROLES] })
  if (error) throw error
  return data === true
}

// ---------------------------------------------------------------------------
// Filter parsing & URL/filename builders
// ---------------------------------------------------------------------------

export function parseAdminMatchesFilters(raw: RawSearchParams = {}): AdminMatchesFilters {
  const rawStatus = firstParam(raw.status).trim().toLowerCase()
  const rawSort = firstParam(raw.sort).trim().toLowerCase()
  const rawQuery = firstParam(raw.q).trim().slice(0, ADMIN_MATCHES_MAX_QUERY_LENGTH)

  return {
    status: STATUS_FILTER_SET.has(rawStatus) ? (rawStatus as AdminMatchesStatusFilter) : "all",
    q: rawQuery,
    sort: SORT_SET.has(rawSort) ? (rawSort as AdminMatchesSort) : "priority",
  }
}

export function hasActiveAdminMatchesFilters(filters: AdminMatchesFilters): boolean {
  return filters.status !== "all" || filters.q !== "" || filters.sort !== "priority"
}

export function countActiveAdminMatchesFilters(filters: AdminMatchesFilters): number {
  let count = 0
  if (filters.status !== "all") count += 1
  if (filters.q !== "") count += 1
  if (filters.sort !== "priority") count += 1
  return count
}

function buildMatchesSearchParams(filters: Partial<AdminMatchesFilters> = {}): URLSearchParams {
  const params = new URLSearchParams()
  const status = filters.status ?? "all"
  const q = (filters.q ?? "").trim().slice(0, ADMIN_MATCHES_MAX_QUERY_LENGTH)
  const sort = filters.sort ?? "priority"

  if (status !== "all") params.set("status", status)
  if (q !== "") params.set("q", q)
  if (sort !== "priority") params.set("sort", sort)
  return params
}

export function adminMatchesHref(filters: Partial<AdminMatchesFilters> = {}): string {
  const qs = buildMatchesSearchParams(filters).toString()
  return qs ? `/admin/matches?${qs}` : "/admin/matches"
}

export function adminMatchesExportHref(filters: Partial<AdminMatchesFilters> = {}): string {
  const qs = buildMatchesSearchParams(filters).toString()
  return qs ? `/admin/matches/export?${qs}` : "/admin/matches/export"
}

/** Safe ASCII CSV download filename; never interpolates raw search query `q`. */
export function adminMatchesExportFilename(filters: Partial<AdminMatchesFilters> = {}): string {
  const parts = ["give-tai-tro-doi-ung"]
  if (filters.status && filters.status !== "all") parts.push(filters.status)
  if (filters.q && filters.q.trim() !== "") parts.push("tim-kiem")
  if (filters.sort && filters.sort !== "priority") parts.push(filters.sort)
  return `${csvFilenameSlug(parts.join("-"), "give-tai-tro-doi-ung")}.csv`
}

// ---------------------------------------------------------------------------
// Normalization & Caller-RLS Data Loaders
// ---------------------------------------------------------------------------

export function normalizeAdminSponsorMatchRow(raw: Record<string, unknown>): AdminSponsorMatchRow {
  const rawStatus = String(raw.status ?? "draft")
  const status: SponsorMatchStatus = STATUS_VALUE_SET.has(rawStatus) ? (rawStatus as SponsorMatchStatus) : "draft"
  return {
    id: String(raw.id ?? ""),
    campaign_id: String(raw.campaign_id ?? ""),
    campaign_slug: String(raw.campaign_slug ?? ""),
    campaign_title: String(raw.campaign_title ?? ""),
    campaign_status: String(raw.campaign_status ?? "live") as CampaignStatus,
    campaign_organizer_id: String(raw.campaign_organizer_id ?? ""),
    sponsor_name: String(raw.sponsor_name ?? ""),
    sponsor_tagline: typeof raw.sponsor_tagline === "string" && raw.sponsor_tagline ? raw.sponsor_tagline : null,
    sponsor_website_url:
      typeof raw.sponsor_website_url === "string" && raw.sponsor_website_url ? raw.sponsor_website_url : null,
    sponsor_logo_url: typeof raw.sponsor_logo_url === "string" && raw.sponsor_logo_url ? raw.sponsor_logo_url : null,
    ratio_num: toPositiveInt(raw.ratio_num, 1),
    ratio_den: toPositiveInt(raw.ratio_den, 1),
    match_cap_vnd: toNonNegativeInt(raw.match_cap_vnd),
    starts_at: String(raw.starts_at ?? ""),
    ends_at: typeof raw.ends_at === "string" && raw.ends_at ? raw.ends_at : null,
    status,
    eligible_community_vnd: toNonNegativeInt(raw.eligible_community_vnd),
    matched_commitment_vnd: toNonNegativeInt(raw.matched_commitment_vnd),
    remaining_cap_vnd: toNullableNonNegativeInt(raw.remaining_cap_vnd),
    settlement_bank_transaction_id:
      typeof raw.settlement_bank_transaction_id === "string" && raw.settlement_bank_transaction_id
        ? raw.settlement_bank_transaction_id
        : null,
    verified_amount_vnd: toNullableNonNegativeInt(raw.verified_amount_vnd),
    eligible_at_fulfillment_vnd: toNullableNonNegativeInt(raw.eligible_at_fulfillment_vnd),
    reconciliation_note:
      typeof raw.reconciliation_note === "string" && raw.reconciliation_note ? raw.reconciliation_note : null,
    fulfilled_at: typeof raw.fulfilled_at === "string" && raw.fulfilled_at ? raw.fulfilled_at : null,
    settlement_booked_at:
      typeof raw.settlement_booked_at === "string" && raw.settlement_booked_at ? raw.settlement_booked_at : null,
    created_at: String(raw.created_at ?? ""),
    updated_at: String(raw.updated_at ?? ""),
  }
}

/**
 * Calls `give.list_admin_sponsor_matches()` under caller-authenticated `dbAs`.
 * Throws on any DB/JWT/RBAC error.
 */
export async function listAdminSponsorMatches(db: Db): Promise<AdminSponsorMatchRow[]> {
  const { data, error } = await db.rpc("list_admin_sponsor_matches")
  if (error) throw error
  if (!Array.isArray(data)) return []
  return data.map((row) => normalizeAdminSponsorMatchRow(row as Record<string, unknown>))
}

interface RawGiveCampaignRow {
  id: string
  slug: string
  title: string
  status: CampaignStatus
  organizer_id: string
}

/** Loads charity (`give`) campaigns eligible for configuring a sponsor match under caller RLS. */
export async function listEligibleGiveCampaigns(db: Db): Promise<RawGiveCampaignRow[]> {
  const { data, error } = await db
    .from("campaigns")
    .select("id, slug, title, status, organizer_id")
    .eq("type", "give")
    .neq("status", "cancelled")
    .order("updated_at", { ascending: false })
    .limit(200)
  if (error) throw error
  if (!Array.isArray(data)) return []
  return (data as unknown as RawGiveCampaignRow[]).map((row) => ({
    id: String(row.id),
    slug: String(row.slug),
    title: String(row.title),
    status: row.status,
    organizer_id: String(row.organizer_id),
  }))
}

/**
 * Loads open incoming VND `unmatched_in` bank transactions for the given campaign IDs
 * under caller RLS (`dbAs`), excluding any transaction already matched, explained,
 * paired as an own-account transfer, linked as a returned transfer, or already
 * linked to a sponsor match.
 */
export async function listReconcilableBankTransactions(
  db: Db,
  campaignIds: readonly string[],
  excludeTxIds: ReadonlySet<string> = new Set()
): Promise<Map<string, ReconcilableBankTransaction[]>> {
  const grouped = new Map<string, ReconcilableBankTransaction[]>()
  const uniqueCampaignIds = Array.from(new Set(campaignIds.filter(Boolean)))
  if (uniqueCampaignIds.length === 0) return grouped

  const { data, error } = await db
    .from("bank_transactions")
    .select(
      "id, campaign_id, provider_tx_id, amount, asset, booked_at, booked_date_only, description, counterparty_name, counterparty_account_masked, " +
        "transaction_matches(bank_transaction_id), own_in:own_account_transfers!in_transaction_id(id), " +
        "returned_transfers!bank_transaction_id(bank_transaction_id), inbound_explanations(bank_transaction_id)"
    )
    .eq("direction", "in")
    .eq("asset", "VND")
    .in("campaign_id", uniqueCampaignIds)
    .is("transaction_matches", null)
    .is("own_in", null)
    .is("returned_transfers", null)
    .is("inbound_explanations", null)
    .order("booked_at", { ascending: false })
    .order("id", { ascending: false })
    .limit(100)

  if (error) throw error
  if (!Array.isArray(data)) return grouped

  for (const raw of data as unknown as Array<Record<string, unknown>>) {
    const id = String(raw.id ?? "")
    const campaignId = String(raw.campaign_id ?? "")
    if (!id || !campaignId || excludeTxIds.has(id)) continue
    const tx: ReconcilableBankTransaction = {
      id,
      campaign_id: campaignId,
      provider_tx_id: String(raw.provider_tx_id ?? ""),
      amount: toNonNegativeInt(raw.amount),
      asset: String(raw.asset ?? "VND"),
      booked_at: String(raw.booked_at ?? ""),
      booked_date_only: Boolean(raw.booked_date_only),
      description: typeof raw.description === "string" ? raw.description : null,
      counterparty_name: typeof raw.counterparty_name === "string" ? raw.counterparty_name : null,
      counterparty_account_masked:
        typeof raw.counterparty_account_masked === "string" ? raw.counterparty_account_masked : null,
    }
    const list = grouped.get(campaignId)
    if (list) list.push(tx)
    else grouped.set(campaignId, [tx])
  }

  return grouped
}

// ---------------------------------------------------------------------------
// Workbench Assembly, Summary, Filter & Sort
// ---------------------------------------------------------------------------

export function buildAdminSponsorMatchWorkbenchItem(
  match: AdminSponsorMatchRow,
  selfId: string,
  candidateTransactions: readonly ReconcilableBankTransaction[] = [],
  now: Date | number | string = Date.now()
): AdminSponsorMatchWorkbenchItem {
  const own = match.campaign_organizer_id === selfId
  const isOpen = OPEN_SPONSOR_MATCH_STATUSES.has(match.status)
  const isReconcilable = RECONCILABLE_SPONSOR_MATCH_STATUSES.has(match.status)
  const isTerminal = TERMINAL_SPONSOR_MATCH_STATUSES.has(match.status)
  const isExhaustedActive = isExhaustedActiveAdminMatch(match)
  const isExpiredActive = isExpiredActiveAdminMatch(match, now)
  const isReconciledFulfilled = isReconciledFulfilledAdminMatch(match)
  const isUnreconciledFulfilled = isUnreconciledFulfilledAdminMatch(match)
  const accrualPercent =
    match.match_cap_vnd > 0
      ? Math.min(100, Math.floor((Math.max(0, match.matched_commitment_vnd) / match.match_cap_vnd) * 100))
      : 0

  return {
    match,
    own,
    isOpen,
    isReconcilable,
    isTerminal,
    isExhaustedActive,
    isExpiredActive,
    isReconciledFulfilled,
    isUnreconciledFulfilled,
    accrualPercent,
    candidateTransactions: isReconcilable && !own ? [...candidateTransactions] : [],
  }
}

export function computeAdminMatchesSummary(items: readonly AdminSponsorMatchWorkbenchItem[]): AdminMatchesSummary {
  let draftCount = 0
  let activeCount = 0
  let exhaustedActiveCount = 0
  let pausedCount = 0
  let pendingTransferCount = 0
  let fulfilledCount = 0
  let unreconciledFulfilledCount = 0
  let cancelledCount = 0
  let openCommittedCapBig = 0n
  let openAccruedCommitmentBig = 0n
  let totalVerifiedBig = 0n
  let selfOwnedOpenCount = 0

  for (const item of items) {
    const { match, own } = item
    if (item.isOpen && own) selfOwnedOpenCount += 1

    if (COMMITTED_OPEN_SPONSOR_MATCH_STATUSES.has(match.status)) {
      openCommittedCapBig += BigInt(toNonNegativeInt(match.match_cap_vnd))
      openAccruedCommitmentBig += BigInt(toNonNegativeInt(match.matched_commitment_vnd))
    }

    switch (match.status) {
      case "draft":
        draftCount += 1
        break
      case "active":
        activeCount += 1
        if (item.isExhaustedActive) exhaustedActiveCount += 1
        break
      case "paused":
        pausedCount += 1
        break
      case "closed_pending_transfer":
        pendingTransferCount += 1
        break
      case "fulfilled":
        if (item.isReconciledFulfilled) {
          fulfilledCount += 1
          totalVerifiedBig += BigInt(toNullableNonNegativeInt(match.verified_amount_vnd) ?? 0)
        } else {
          unreconciledFulfilledCount += 1
        }
        break
      case "cancelled":
        cancelledCount += 1
        break
    }
  }

  return {
    totalCount: items.length,
    draftCount,
    activeCount,
    exhaustedActiveCount,
    pausedCount,
    pendingTransferCount,
    fulfilledCount,
    unreconciledFulfilledCount,
    cancelledCount,
    openCount: draftCount + activeCount + pausedCount + pendingTransferCount,
    openCommittedCapVnd: clampBigIntToSafeInt(openCommittedCapBig),
    openAccruedCommitmentVnd: clampBigIntToSafeInt(openAccruedCommitmentBig),
    totalVerifiedVnd: clampBigIntToSafeInt(totalVerifiedBig),
    selfOwnedOpenCount,
  }
}

export function buildAdminMatchesWorkbench(params: {
  rows: readonly AdminSponsorMatchRow[]
  campaigns?: readonly RawGiveCampaignRow[]
  candidatesByCampaign?: ReadonlyMap<string, readonly ReconcilableBankTransaction[]>
  selfId: string
  now?: Date | number | string
}): AdminMatchesWorkbenchData {
  const now = params.now ?? Date.now()
  const openCampaignIds = new Set<string>()
  const items: AdminSponsorMatchWorkbenchItem[] = []
  const seen = new Set<string>()

  for (const row of params.rows) {
    if (seen.has(row.id)) continue
    seen.add(row.id)
    if (OPEN_SPONSOR_MATCH_STATUSES.has(row.status)) {
      openCampaignIds.add(row.campaign_id)
    }
    const candidates = params.candidatesByCampaign?.get(row.campaign_id) ?? []
    items.push(buildAdminSponsorMatchWorkbenchItem(row, params.selfId, candidates, now))
  }

  const campaignOptions: AdminMatchCampaignOption[] = (params.campaigns ?? []).map((campaign) => ({
    ...campaign,
    hasOpenMatch: openCampaignIds.has(campaign.id),
    isSelfOwned: campaign.organizer_id === params.selfId,
  }))

  return {
    items,
    summary: computeAdminMatchesSummary(items),
    campaignOptions,
  }
}

/**
 * Loads the full `/admin/matches` workbench under caller RLS (`dbAs`).
 * Fetches `list_admin_sponsor_matches()` and eligible `give` campaigns in parallel,
 * then loads open incoming VND `unmatched_in` bank transactions for reconcilable
 * non-self-owned matches.
 */
export async function fetchAdminMatchesWorkbench(db: Db, selfId: string): Promise<AdminMatchesWorkbenchData> {
  const [rows, campaigns] = await Promise.all([listAdminSponsorMatches(db), listEligibleGiveCampaigns(db)])

  const usedSettlementIds = new Set<string>()
  const reconcilableCampaignIds: string[] = []
  for (const row of rows) {
    if (row.settlement_bank_transaction_id) {
      usedSettlementIds.add(row.settlement_bank_transaction_id)
    }
    if (RECONCILABLE_SPONSOR_MATCH_STATUSES.has(row.status) && row.campaign_organizer_id !== selfId) {
      reconcilableCampaignIds.push(row.campaign_id)
    }
  }

  const candidatesByCampaign = await listReconcilableBankTransactions(db, reconcilableCampaignIds, usedSettlementIds)

  return buildAdminMatchesWorkbench({
    rows,
    campaigns,
    candidatesByCampaign,
    selfId,
  })
}

/**
 * Minimal caller-RLS loader for `/admin/matches/export` (runs ONLY
 * `list_admin_sponsor_matches()`, avoiding extra campaign/transaction queries).
 */
export async function fetchAdminMatchesForExport(db: Db, selfId: string): Promise<AdminMatchesWorkbenchData> {
  const rows = await listAdminSponsorMatches(db)
  return buildAdminMatchesWorkbench({ rows, selfId })
}

function matchesStatusFilter(item: AdminSponsorMatchWorkbenchItem, status: AdminMatchesStatusFilter): boolean {
  if (status === "all") return true
  return item.match.status === status
}

function matchesSearchQuery(item: AdminSponsorMatchWorkbenchItem, query: string): boolean {
  const trimmed = query.trim()
  if (trimmed === "") return true

  const rawLower = trimmed.toLowerCase()
  const normalizedQuery = normalizePersonName(trimmed)
  const { match } = item

  const rawHaystacks = [
    match.id,
    match.campaign_id,
    match.campaign_title,
    match.campaign_slug,
    match.sponsor_name,
    match.sponsor_tagline,
    match.sponsor_website_url,
    match.reconciliation_note,
    match.settlement_bank_transaction_id,
  ]

  for (const field of rawHaystacks) {
    if (field && field.toLowerCase().includes(rawLower)) return true
  }

  if (normalizedQuery) {
    const diacriticHaystacks = [
      match.sponsor_name,
      match.sponsor_tagline,
      match.campaign_title,
      match.campaign_slug,
      match.reconciliation_note,
    ]
    for (const field of diacriticHaystacks) {
      if (field && normalizePersonName(field).includes(normalizedQuery)) return true
    }
  }

  return false
}

function priorityRank(item: AdminSponsorMatchWorkbenchItem): number {
  if (item.isUnreconciledFulfilled) return 1
  if (item.isExhaustedActive || item.isExpiredActive) return 2
  switch (item.match.status) {
    case "closed_pending_transfer":
      return 0
    case "active":
      return 3
    case "paused":
      return 4
    case "draft":
      return 5
    case "fulfilled":
      return 6
    case "cancelled":
      return 7
  }
}

export function filterAndSortAdminMatches(
  items: readonly AdminSponsorMatchWorkbenchItem[],
  filters: AdminMatchesFilters
): AdminSponsorMatchWorkbenchItem[] {
  const filtered = items.filter(
    (item) => matchesStatusFilter(item, filters.status) && matchesSearchQuery(item, filters.q)
  )

  return filtered.toSorted((a, b) => {
    if (filters.sort === "priority") {
      const rankDiff = priorityRank(a) - priorityRank(b)
      if (rankDiff !== 0) return rankDiff
      const updatedDiff =
        timestampMs(b.match.updated_at || b.match.created_at) - timestampMs(a.match.updated_at || a.match.created_at)
      if (updatedDiff !== 0) return updatedDiff
      return a.match.id.localeCompare(b.match.id)
    }

    if (filters.sort === "cap_desc") {
      const capDiff = b.match.match_cap_vnd - a.match.match_cap_vnd
      if (capDiff !== 0) return capDiff
      const createdDiff = timestampMs(b.match.created_at) - timestampMs(a.match.created_at)
      if (createdDiff !== 0) return createdDiff
      return a.match.id.localeCompare(b.match.id)
    }

    if (filters.sort === "verified_desc") {
      const aVerified = a.isReconciledFulfilled ? (toNullableNonNegativeInt(a.match.verified_amount_vnd) ?? -1) : -1
      const bVerified = b.isReconciledFulfilled ? (toNullableNonNegativeInt(b.match.verified_amount_vnd) ?? -1) : -1
      if (bVerified !== aVerified) return bVerified - aVerified
      const aFulfilledAt = a.isReconciledFulfilled ? timestampMs(a.match.fulfilled_at) : 0
      const bFulfilledAt = b.isReconciledFulfilled ? timestampMs(b.match.fulfilled_at) : 0
      if (bFulfilledAt !== aFulfilledAt) return bFulfilledAt - aFulfilledAt
      const accruedDiff = b.match.matched_commitment_vnd - a.match.matched_commitment_vnd
      if (accruedDiff !== 0) return accruedDiff
      return a.match.id.localeCompare(b.match.id)
    }

    // "newest"
    const createdDiff = timestampMs(b.match.created_at) - timestampMs(a.match.created_at)
    if (createdDiff !== 0) return createdDiff
    return a.match.id.localeCompare(b.match.id)
  })
}

// ---------------------------------------------------------------------------
// Formula-Safe CSV Export (Zero Staff/Organizer UUIDs)
// ---------------------------------------------------------------------------

const FORMULA_TRIGGER_CHARS = new Set(["=", "+", "-", "@", "\t", "\r", "\n"])
const LEADING_IGNORABLE_CHAR = /[\p{Cc}\p{Cf}\s]/u

/**
 * Neutralizes spreadsheet formula triggers (`=`, `+`, `-`, `@`, `\t`, `\r`,
 * `\n`) even when preceded by whitespace, control (`\p{Cc}`), or invisible
 * format (`\p{Cf}`) characters.
 */
export function neutralizeMatchesCsvCell(value: string | null | undefined): string {
  if (!value) return ""
  for (const ch of value) {
    if (FORMULA_TRIGGER_CHARS.has(ch)) return `'${value}`
    if (LEADING_IGNORABLE_CHAR.test(ch)) continue
    return value
  }
  return value
}

export const ADMIN_MATCHES_CSV_HEADERS = [
  "Mã đợt tài trợ",
  "Chiến dịch",
  "Slug chiến dịch",
  "Trạng thái chiến dịch",
  "Nhà tài trợ",
  "Khẩu hiệu",
  "Website nhà tài trợ",
  "Tỷ lệ đối ứng",
  "Trạng thái đợt",
  "Hạn mức cam kết (VND)",
  "Cộng đồng đủ điều kiện (VND)",
  "Cam kết đối ứng tích lũy (VND)",
  "Hạn mức còn lại (VND)",
  "Thực nhận đã đối soát (VND)",
  "Cộng đồng tại thời điểm chốt (VND)",
  "Mã giao dịch đối soát",
  "Bắt đầu",
  "Kết thúc",
  "Hoàn tất đối soát lúc",
  "Ngày ghi sổ giao dịch",
  "Ghi chú đối soát",
  "Tạo lúc",
] as const

/**
 * Serializes filtered sponsor matches to an RFC-4180 CRLF UTF-8 BOM CSV with
 * spreadsheet DDE formula neutralization and zero staff/organizer UUIDs.
 */
export function buildAdminMatchesCsv(items: readonly AdminSponsorMatchWorkbenchItem[]): string {
  const rows: CsvCell[][] = [
    [...ADMIN_MATCHES_CSV_HEADERS],
    ...items.map((item): CsvCell[] => {
      const { match } = item
      const remainingCapCell = toNullableNonNegativeInt(match.remaining_cap_vnd)
      const verifiedAmountCell = item.isReconciledFulfilled ? toNullableNonNegativeInt(match.verified_amount_vnd) : null
      return [
        neutralizeMatchesCsvCell(match.id),
        neutralizeMatchesCsvCell(match.campaign_title),
        neutralizeMatchesCsvCell(match.campaign_slug),
        neutralizeMatchesCsvCell(STATUS_LABELS[match.campaign_status] ?? match.campaign_status),
        neutralizeMatchesCsvCell(match.sponsor_name),
        neutralizeMatchesCsvCell(match.sponsor_tagline),
        neutralizeMatchesCsvCell(match.sponsor_website_url),
        `${match.ratio_num}:${match.ratio_den}`,
        neutralizeMatchesCsvCell(adminSponsorMatchStatusLabel(item)),
        match.match_cap_vnd,
        match.eligible_community_vnd,
        match.matched_commitment_vnd,
        remainingCapCell ?? "",
        verifiedAmountCell ?? "",
        match.eligible_at_fulfillment_vnd ?? "",
        neutralizeMatchesCsvCell(match.settlement_bank_transaction_id),
        match.starts_at,
        match.ends_at ?? "",
        match.fulfilled_at ?? "",
        match.settlement_booked_at ?? "",
        neutralizeMatchesCsvCell(match.reconciliation_note),
        match.created_at,
      ]
    }),
  ]

  return buildCsv(rows, { bom: true, newline: "\r\n" })
}
