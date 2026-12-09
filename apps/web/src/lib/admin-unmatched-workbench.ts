import { bankByBin, bankLabel } from "./banks"
import type { Db } from "./campaigns"
import { buildCsv, csvFilenameSlug, type CsvCell } from "./csv"
import { toVietnamLocalInput } from "./format"
import { isUuid } from "./ids"
import { FINANCE_ROLES, maskAccountNumber, type CampaignRef } from "./receiving-accounts"
import {
  accountOwnerMismatch,
  listInboundExplanations,
  listManualMatches,
  listReturnedTransfers,
  REFUSAL_REASON_LABELS,
  transactionSourceLabel,
  type InboundExplanation,
  type ManualMatch,
  type RefusalAction,
  type RefusalReason,
  type ReturnedExplanation,
  type ReturnedTransfer,
  type UnattributedTransaction,
  type UnmatchedRow,
} from "./reconciliation"
import { inboundExplanationLabel } from "./statement"

/**
 * Admin Central Financial Reconciliation & Unmatched Clearing Workbench 2.0
 * (`/admin/unmatched` and `GET /admin/unmatched/export`, DOS/Give#455).
 *
 * Security, privacy & money invariants:
 * - Strictly caller-authenticated `dbAs(session.accessToken)` ONLY (ZERO `dbService()`).
 * - Strict `FINANCE_ROLES` (`finance`, `admin`) RBAC checked via `isFinanceStaffStrict(db)`
 *   BEFORE any bank transaction query; throws on PostgREST/JWT/DB errors so expired JWTs
 *   (`PGRST301`/`PGRST303`) cleanly redirect to login (page) or return `401` (export),
 *   and outages fail closed (`error.tsx` / `503`).
 * - Bounded 5,000-row scan with `PGRST103`-safe pagination, `id` deduplication, and exact
 *   1-row lookahead (`5,000` vs `5,001`) `isTruncated` detection.
 * - Strict fail-closed chunked DB/RPC loaders (`IDS_PER_REQUEST = 100`, concurrency `5`)
 *   that THROW on any error — never silently swallowing failures into `0` counts.
 * - Honest VND-only monetary totals with explicit non-VND currency disclosure and
 *   consistent currency-agnostic counts (no `"1 giao dịch · 0 ₫"` contradiction).
 * - Strict PII masking: zero raw counterparty/receiving account numbers, emails, or
 *   phones in summaries, filter options, or CSV exports; masked account fields and
 *   sanitized descriptions only.
 */

export const ADMIN_UNMATCHED_SCAN_PAGE_SIZE = 1_000
export const ADMIN_UNMATCHED_SCAN_LIMIT = 5_000
export const ADMIN_UNMATCHED_PAGE_SIZE = 25
export const ADMIN_UNMATCHED_MAX_PAGE = 500
export const ADMIN_UNMATCHED_MAX_AMOUNT_FILTER = 1_000_000_000_000

const IDS_PER_REQUEST = 100
const CONCURRENT_CHUNKS = 5

export const ADMIN_UNMATCHED_STATUS_FILTERS = [
  "all",
  "unmatched",
  "orphan",
  "returned_explanation",
  "after_close",
  "owner_mismatch",
] as const
export type AdminUnmatchedStatusFilter = (typeof ADMIN_UNMATCHED_STATUS_FILTERS)[number]

export const ADMIN_UNMATCHED_SORTS = ["newest", "oldest", "amount_desc", "amount_asc"] as const
export type AdminUnmatchedSort = (typeof ADMIN_UNMATCHED_SORTS)[number]

export type AdminUnmatchedBucket = "unmatched" | "orphan"

const STATUS_FILTER_SET: ReadonlySet<string> = new Set(ADMIN_UNMATCHED_STATUS_FILTERS)
const SORT_SET: ReadonlySet<string> = new Set(ADMIN_UNMATCHED_SORTS)

export const ADMIN_UNMATCHED_STATUS_LABELS: Readonly<Record<AdminUnmatchedStatusFilter, string>> = {
  all: "Tất cả",
  unmatched: "Chờ khớp (thuộc chiến dịch)",
  orphan: "Ngoài chiến dịch",
  returned_explanation: "Đưa về từ giải trình nhầm",
  after_close: "Tiền vào sau khi đóng",
  owner_mismatch: "Lệch chủ tài khoản",
}

export const ADMIN_UNMATCHED_SORT_LABELS: Readonly<Record<AdminUnmatchedSort, string>> = {
  newest: "Mới nhất",
  oldest: "Cũ nhất",
  amount_desc: "Số tiền lớn nhất (VND)",
  amount_asc: "Số tiền nhỏ nhất (VND)",
}

export interface AdminUnmatchedFilters {
  status: AdminUnmatchedStatusFilter
  bank: string
  account: string
  minAmount: number | null
  maxAmount: number | null
  dateFrom: string
  dateTo: string
  sort: AdminUnmatchedSort
  page: number
}

export const DEFAULT_ADMIN_UNMATCHED_FILTERS: Readonly<AdminUnmatchedFilters> = {
  status: "all",
  bank: "all",
  account: "all",
  minAmount: null,
  maxAmount: null,
  dateFrom: "",
  dateTo: "",
  sort: "newest",
  page: 1,
}

export interface ReceivingAccountMeta {
  id: string
  bankBin: string | null
  bankName: string
  accountNumberMasked: string
  /** Strictly masked label ("Vietcombank · •••• 6789") — zero raw account numbers or owner PII. */
  maskedLabel: string
}

export interface AdminUnmatchedItem {
  id: string
  bucket: AdminUnmatchedBucket
  campaignId: string | null
  campaignTitle: string | null
  campaignSlug: string | null
  receivingAccountId: string
  bankBin: string | null
  bankName: string
  receivingAccountMasked: string
  providerTxId: string
  asset: string
  isVnd: boolean
  amountRaw: number
  /** Non-negative VND amount, or `null` for non-VND transactions. */
  amountVnd: number | null
  bookedAt: string
  bookedDateOnly: boolean
  /** Vietnam local booking date (`YYYY-MM-DD`, UTC+7). */
  bookedDay: string
  source: string
  afterClose: boolean
  ownerMismatch: boolean
  counterpartyAccountMasked: string | null
  descriptionSanitized: string
  returnedExplanation: ReturnedExplanation | null
  refusalReasons: RefusalReason[]
  /** Present for `bucket === "unmatched"` (attributed) items to wire action cards. */
  unmatchedRow: UnmatchedRow | null
  /** Present for `bucket === "orphan"` (unattributed) items to wire `UnattributedList`. */
  unattributedRow: UnattributedTransaction | null
}

export interface NonVndCurrencyBucket {
  count: number
  amount: number
}

export interface AdminUnmatchedSummary {
  scannedOpenCount: number
  unmatchedCount: number
  unmatchedVndCount: number
  unmatchedVndAmount: number
  orphanCount: number
  orphanVndCount: number
  orphanVndAmount: number
  totalOpenVndCount: number
  totalOpenVndAmount: number
  returnedExplanationCount: number
  afterCloseCount: number
  ownerMismatchCount: number
  orphanWithRefusalReasonCount: number
  nonVndUnmatchedCount: number
  nonVndOrphanCount: number
  nonVndTotalOpenCount: number
  nonVndAssets: string[]
  nonVndTotalsByAsset: Record<string, NonVndCurrencyBucket>
  recentManualMatchCount: number
  recentManualMatchVndAmount: number
  recentExplainedCount: number
  recentExplainedOpenCount: number
  recentExplainedCorrectedCount: number
  recentExplainedReturnedCount: number
  recentExplainedVndAmount: number
  recentReturnedTransferCount: number
  recentReturnedTransferVndAmount: number
  isTruncated: boolean
  limit: number
}

export interface AdminUnmatchedPageSlice {
  rows: AdminUnmatchedItem[]
  total: number
  page: number
  pageSize: number
  totalPages: number
  isOutOfRange: boolean
}

export interface AdminRecentClearingActivity {
  matches: ManualMatch[]
  explanations: InboundExplanation[]
  returns: ReturnedTransfer[]
}

export interface AdminUnmatchedWorkbenchData {
  items: AdminUnmatchedItem[]
  accountsById: Map<string, ReceivingAccountMeta>
  campaignsById: Map<string, CampaignRef>
  organizersByCampaignId: Map<string, string>
  refusalReasonsByTxId: Map<string, RefusalReason[]>
  refusalCampaignsById: Map<string, CampaignRef>
  isTruncated: boolean
  limit: number
}

export interface FetchAdminUnmatchedOptions {
  pageSize?: number
  maxRows?: number
  /** Export mode omits `counterparty_name` at the query layer. */
  exportMode?: boolean
}

// ---------------------------------------------------------------------------
// Explicit Zero-Raw-PII Column Lists
// ---------------------------------------------------------------------------

/** Explicit columns for UI workbench attributed unmatched transactions (never selects raw account numbers/emails/phones). */
export const ADMIN_UNMATCHED_TX_COLUMNS =
  "id, campaign_id, receiving_account_id, provider_tx_id, asset, amount, booked_at, booked_date_only, " +
  "description, counterparty_name, counterparty_account_masked, source, after_close"

/** Zero-PII columns for export attributed unmatched transactions (omits `counterparty_name`). */
export const ADMIN_UNMATCHED_EXPORT_TX_COLUMNS =
  "id, campaign_id, receiving_account_id, provider_tx_id, asset, amount, booked_at, booked_date_only, " +
  "description, counterparty_account_masked, source, after_close"

/** Explicit columns for UI workbench unattributed/orphan transactions (`campaign_id IS NULL`). */
export const ADMIN_UNATTRIBUTED_TX_COLUMNS =
  "id, receiving_account_id, provider_tx_id, asset, amount, booked_at, booked_date_only, " +
  "description, counterparty_name, counterparty_account_masked, source"

/** Zero-PII columns for export unattributed/orphan transactions (omits `counterparty_name`). */
export const ADMIN_UNATTRIBUTED_EXPORT_TX_COLUMNS =
  "id, receiving_account_id, provider_tx_id, asset, amount, booked_at, booked_date_only, " +
  "description, counterparty_account_masked, source"

const ADMIN_UNMATCHED_EMBEDS =
  "transaction_matches(bank_transaction_id), own_in:own_account_transfers!in_transaction_id(id), " +
  "returned_transfers!bank_transaction_id(bank_transaction_id), " +
  "account:receiving_accounts!receiving_account_id(owner_user_id), " +
  "binding:account_bindings!binding_id(receiving_account_id)"

// ---------------------------------------------------------------------------
// PII Sanitization & Currency Helpers
// ---------------------------------------------------------------------------

const EMAIL_PATTERN = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi
// Matches phone numbers or raw bank account numbers (8+ digits allowing optional leading '+' and single separators).
const LONG_DIGITS_PATTERN = /(?<![A-Z0-9])\+?(?:\d[\s.-]?){7,}\d(?![A-Z0-9])/gi

/**
 * Ensures a counterparty account string never leaks a raw account or phone
 * number. Already-masked strings with fewer than 6 digits pass through; any
 * string containing 6+ digits is masked down to `****<last4>`.
 */
export function sanitizeMaskedAccount(raw: string | null | undefined): string | null {
  if (typeof raw !== "string") return null
  const trimmed = raw.replace(/[\r\n\t]+/g, " ").trim()
  if (!trimmed) return null
  const digits = trimmed.replace(/\D/g, "")
  if (digits.length >= 6) {
    return `****${digits.slice(-4)}`
  }
  return trimmed
}

const DATE_LIKE_PATTERN = /^(?:\d{4}-\d{2}-\d{2}|\d{2}[.-]\d{2}[.-]\d{4})$/

/**
 * Sanitizes bank transfer descriptions for safe reconciliation summaries and
 * CSV exports: strips control characters, redacts email addresses, and masks
 * phone numbers or raw bank account digit runs (8+ digits, excluding calendar
 * dates like `2026-11-16` or `16.11.2026`) down to `****<last4>` while keeping
 * opaque Give codes (`GV...`) and normal text readable.
 */
export function sanitizePiiText(raw: string | null | undefined): string {
  if (typeof raw !== "string") return ""
  const collapsed = raw
    .replace(/[\r\n\t]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
  if (!collapsed) return ""
  return collapsed.replace(EMAIL_PATTERN, "[email]").replace(LONG_DIGITS_PATTERN, (match) => {
    if (DATE_LIKE_PATTERN.test(match)) return match
    const digits = match.replace(/\D/g, "")
    return digits.length >= 8 ? `****${digits.slice(-4)}` : match
  })
}

export function formatReceivingAccountMeta(row: {
  id: string
  bank_bin: string | null
  account_number: string | null
}): ReceivingAccountMeta {
  const bankBin = typeof row.bank_bin === "string" && row.bank_bin.trim() ? row.bank_bin.trim() : null
  const bankName = bankBin ? bankLabel(bankBin) : "Tài khoản nhận"
  const accountNumberMasked = maskAccountNumber(row.account_number)
  const maskedLabel = accountNumberMasked !== "—" ? `${bankName} · ${accountNumberMasked}` : bankName
  return {
    id: row.id,
    bankBin,
    bankName,
    accountNumberMasked,
    maskedLabel,
  }
}

function normalizeAsset(asset: string | null | undefined): string {
  const trimmed = typeof asset === "string" ? asset.trim().toUpperCase() : ""
  return trimmed || "VND"
}

function safeNonNegativeAmount(value: unknown): number {
  const n = typeof value === "number" ? value : typeof value === "string" && value.trim() !== "" ? Number(value) : NaN
  return Number.isFinite(n) && n > 0 ? Math.trunc(n) : 0
}

function safeTimestampMs(iso: string | null | undefined): number {
  if (typeof iso !== "string" || !iso.trim()) return 0
  const ms = Date.parse(iso)
  return Number.isFinite(ms) ? ms : 0
}

function vietnamDayOf(iso: string): string {
  const ms = safeTimestampMs(iso)
  if (ms === 0 && !iso) return ""
  try {
    return toVietnamLocalInput(iso).slice(0, 10)
  } catch {
    return ""
  }
}

function one<T>(value: T | T[] | null | undefined): T | null {
  return (Array.isArray(value) ? value[0] : value) ?? null
}

function chunks<T>(items: readonly T[], size: number): T[][] {
  const out: T[][] = []
  for (let i = 0; i < items.length; i += size) {
    out.push(items.slice(i, i + size))
  }
  return out
}

function normalizePositiveInt(value: number | undefined, fallback: number, max?: number): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return fallback
  const floored = Math.max(1, Math.trunc(value))
  return max !== undefined ? Math.min(max, floored) : floored
}

// ---------------------------------------------------------------------------
// Filter Parsing, Validation & URL Builders
// ---------------------------------------------------------------------------

function firstParam(value: string | string[] | undefined): string {
  return (Array.isArray(value) ? value[0] : value)?.trim() ?? ""
}

function parsePositivePage(raw: string): number {
  if (!/^[1-9][0-9]*$/.test(raw)) return 1
  const parsed = Number(raw)
  if (!Number.isSafeInteger(parsed) || parsed < 1) return 1
  return Math.min(parsed, ADMIN_UNMATCHED_MAX_PAGE)
}

function parseAmountParam(raw: string): number | null {
  if (!raw) return null
  const normalized = raw.replace(/[.,\s_]/g, "")
  if (!/^[0-9]+$/.test(normalized)) return null
  const parsed = Number(normalized)
  if (!Number.isSafeInteger(parsed) || parsed < 0 || parsed > ADMIN_UNMATCHED_MAX_AMOUNT_FILTER) return null
  return parsed
}

function parseIsoDateParam(raw: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(raw)) return ""
  const [y, m, d] = raw.split("-").map(Number)
  const check = new Date(Date.UTC(y, m - 1, d))
  if (
    Number.isNaN(check.getTime()) ||
    check.getUTCFullYear() !== y ||
    check.getUTCMonth() !== m - 1 ||
    check.getUTCDate() !== d
  ) {
    return ""
  }
  return raw
}

/**
 * Parses and strictly allowlists `/admin/unmatched` URL query params.
 * Invalid, malformed, or unknown values safely fall back to defaults.
 */
export function parseAdminUnmatchedFilters(
  params: Record<string, string | string[] | undefined>
): AdminUnmatchedFilters {
  const rawStatus = firstParam(params.status)
  const rawBank = firstParam(params.bank)
  const rawAccount = firstParam(params.account)
  const rawMin = firstParam(params.min_amount)
  const rawMax = firstParam(params.max_amount)
  const rawDateFrom = firstParam(params.date_from)
  const rawDateTo = firstParam(params.date_to)
  const rawSort = firstParam(params.sort)
  const rawPage = firstParam(params.page)

  return {
    status: STATUS_FILTER_SET.has(rawStatus) ? (rawStatus as AdminUnmatchedStatusFilter) : "all",
    bank: rawBank !== "all" && bankByBin(rawBank) ? rawBank : "all",
    account: rawAccount !== "all" && isUuid(rawAccount) ? rawAccount : "all",
    minAmount: parseAmountParam(rawMin),
    maxAmount: parseAmountParam(rawMax),
    dateFrom: parseIsoDateParam(rawDateFrom),
    dateTo: parseIsoDateParam(rawDateTo),
    sort: SORT_SET.has(rawSort) ? (rawSort as AdminUnmatchedSort) : "newest",
    page: parsePositivePage(rawPage),
  }
}

export function countActiveAdminUnmatchedFilters(
  filters: Pick<
    AdminUnmatchedFilters,
    "status" | "bank" | "account" | "minAmount" | "maxAmount" | "dateFrom" | "dateTo"
  >
): number {
  let count = 0
  if (filters.status !== "all") count += 1
  if (filters.bank !== "all") count += 1
  if (filters.account !== "all") count += 1
  if (filters.minAmount !== null) count += 1
  if (filters.maxAmount !== null) count += 1
  if (filters.dateFrom !== "") count += 1
  if (filters.dateTo !== "") count += 1
  return count
}

export function hasActiveAdminUnmatchedFilters(
  filters: Pick<
    AdminUnmatchedFilters,
    "status" | "bank" | "account" | "minAmount" | "maxAmount" | "dateFrom" | "dateTo"
  >
): boolean {
  return countActiveAdminUnmatchedFilters(filters) > 0
}

function buildFilterSearchParams(
  filters: Partial<AdminUnmatchedFilters>,
  { includePage }: { includePage: boolean }
): URLSearchParams {
  const params = new URLSearchParams()
  if (filters.status && STATUS_FILTER_SET.has(filters.status) && filters.status !== "all") {
    params.set("status", filters.status)
  }
  if (filters.bank && filters.bank !== "all" && bankByBin(filters.bank)) {
    params.set("bank", filters.bank)
  }
  if (filters.account && filters.account !== "all" && isUuid(filters.account)) {
    params.set("account", filters.account)
  }
  if (typeof filters.minAmount === "number" && Number.isSafeInteger(filters.minAmount) && filters.minAmount >= 0) {
    params.set("min_amount", String(filters.minAmount))
  }
  if (typeof filters.maxAmount === "number" && Number.isSafeInteger(filters.maxAmount) && filters.maxAmount >= 0) {
    params.set("max_amount", String(filters.maxAmount))
  }
  if (filters.dateFrom && parseIsoDateParam(filters.dateFrom)) {
    params.set("date_from", filters.dateFrom)
  }
  if (filters.dateTo && parseIsoDateParam(filters.dateTo)) {
    params.set("date_to", filters.dateTo)
  }
  if (filters.sort && SORT_SET.has(filters.sort) && filters.sort !== "newest") {
    params.set("sort", filters.sort)
  }
  if (includePage && typeof filters.page === "number" && filters.page > 1) {
    params.set("page", String(Math.min(ADMIN_UNMATCHED_MAX_PAGE, Math.trunc(filters.page))))
  }
  return params
}

/** Builds a canonical `/admin/unmatched` URL omitting default values. Calling with no args returns `"/admin/unmatched"`. */
export function adminUnmatchedHref(filters: Partial<AdminUnmatchedFilters> = {}): string {
  const qs = buildFilterSearchParams(filters, { includePage: true }).toString()
  return qs ? `/admin/unmatched?${qs}` : "/admin/unmatched"
}

/** Builds a `/admin/unmatched/export` URL preserving active filters & sort (never `page`). */
export function adminUnmatchedExportHref(filters: Partial<Omit<AdminUnmatchedFilters, "page">> = {}): string {
  const qs = buildFilterSearchParams(filters, { includePage: false }).toString()
  return qs ? `/admin/unmatched/export?${qs}` : "/admin/unmatched/export"
}

/** Safe ASCII `Content-Disposition` filename restricted to `[a-z0-9-]`. */
export function adminUnmatchedExportFilename(
  filters: Partial<Pick<AdminUnmatchedFilters, "status" | "bank" | "dateFrom" | "dateTo">> = {}
): string {
  const parts = ["give-doi-soat-chua-khop"]
  if (filters.status && filters.status !== "all") parts.push(filters.status)
  if (filters.bank && filters.bank !== "all" && bankByBin(filters.bank)) parts.push(filters.bank)
  if (filters.dateFrom && parseIsoDateParam(filters.dateFrom)) parts.push(filters.dateFrom)
  if (filters.dateTo && parseIsoDateParam(filters.dateTo)) parts.push(filters.dateTo)
  return `${csvFilenameSlug(parts.join("-"), "give-doi-soat-chua-khop")}.csv`
}

// ---------------------------------------------------------------------------
// Strict RBAC Checks (Caller-Authenticated dbAs ONLY)
// ---------------------------------------------------------------------------

/**
 * Strictly checks `give.is_admin(p_roles => FINANCE_ROLES)` (`finance` or `admin`)
 * without swallowing PostgREST / JWT / DB errors. Expired JWTs (`PGRST301`/`PGRST303`)
 * and DB outages throw so callers respond with login redirect/`401` or `error.tsx`/`503`.
 */
export async function isFinanceStaffStrict(db: Db): Promise<boolean> {
  const { data, error } = await db.rpc("is_admin", { p_roles: FINANCE_ROLES })
  if (error) throw error
  return data === true
}

/**
 * Strictly checks `give.is_admin(p_roles => ["admin"])` without swallowing errors.
 */
export async function isAdminStaffStrict(db: Db): Promise<boolean> {
  const { data, error } = await db.rpc("is_admin", { p_roles: ["admin"] })
  if (error) throw error
  return data === true
}

// ---------------------------------------------------------------------------
// Strict Fail-Closed Bounded Database Loaders (ZERO dbService)
// ---------------------------------------------------------------------------

type ReturnRef = { reason?: string | null; returned_at: string }
type ExplanationEmbed = { kind: string; returned?: ReturnRef | ReturnRef[] | null }

interface AttributedReadRow {
  id: string
  campaign_id: string
  receiving_account_id: string
  provider_tx_id: string
  asset?: string | null
  amount: number | string
  booked_at: string
  booked_date_only?: boolean | null
  description?: string | null
  counterparty_name?: string | null
  counterparty_account_masked?: string | null
  source: string
  after_close?: boolean | null
  transaction_matches?: unknown
  inbound_explanations?: unknown
  explanation?: ExplanationEmbed | ExplanationEmbed[] | null
  own_in?: unknown
  returned_transfers?: unknown
  account?: { owner_user_id: string } | { owner_user_id: string }[] | null
  binding?: { receiving_account_id: string } | { receiving_account_id: string }[] | null
}

interface UnattributedReadRow {
  id: string
  receiving_account_id: string
  provider_tx_id: string
  asset?: string | null
  amount: number | string
  booked_at: string
  booked_date_only?: boolean | null
  description?: string | null
  counterparty_name?: string | null
  counterparty_account_masked?: string | null
  source: string
}

async function paginateAttributedBranch(
  db: Db,
  {
    explanationEmbed,
    neverExplained,
    columns,
    pageSize,
    maxRows,
    includeReturnReason,
  }: {
    explanationEmbed: string
    neverExplained: boolean
    columns: string
    pageSize: number
    maxRows: number
    includeReturnReason: boolean
  }
): Promise<{ rows: UnmatchedRow[]; isTruncated: boolean }> {
  const select = `${columns}, ${ADMIN_UNMATCHED_EMBEDS}, ${explanationEmbed}`
  const rows: UnmatchedRow[] = []
  const seenIds = new Set<string>()
  let hitCap = false
  let overflowed = false

  for (let from = 0; from < maxRows; from += pageSize) {
    const to = Math.min(from + pageSize, maxRows) - 1
    const expected = to - from + 1
    let query = db
      .from("bank_transactions")
      .select(select)
      .eq("direction", "in")
      .not("campaign_id", "is", null)
      .is("transaction_matches", null)
      .is("own_in", null)
      .is("returned_transfers", null)
    if (neverExplained) query = query.is("inbound_explanations", null)
    const { data, error } = await query
      .order("booked_at", { ascending: false })
      .order("id", { ascending: false })
      .range(from, to)

    if (error?.code === "PGRST103") {
      hitCap = false
      break
    }
    if (error) throw error

    const page = (data ?? []) as unknown as AttributedReadRow[]
    for (const raw of page) {
      if (typeof raw.id !== "string" || !raw.id || seenIds.has(raw.id)) continue
      if (rows.length >= maxRows) {
        overflowed = true
        break
      }
      seenIds.add(raw.id)
      const exp = one(raw.explanation)
      const ret = one(exp?.returned)
      rows.push({
        id: raw.id,
        campaign_id: raw.campaign_id,
        receiving_account_id: raw.receiving_account_id,
        provider_tx_id: raw.provider_tx_id,
        asset: normalizeAsset(raw.asset),
        amount: safeNonNegativeAmount(raw.amount),
        booked_at: raw.booked_at,
        booked_date_only: Boolean(raw.booked_date_only),
        description: sanitizePiiText(raw.description) || null,
        counterparty_name: raw.counterparty_name ?? null,
        counterparty_account_masked: sanitizeMaskedAccount(raw.counterparty_account_masked),
        source: raw.source,
        after_close: Boolean(raw.after_close),
        account_owner_id: one(raw.account)?.owner_user_id ?? null,
        binding_account_id: one(raw.binding)?.receiving_account_id ?? null,
        returned_explanation:
          exp && ret
            ? {
                kind: exp.kind,
                reason: includeReturnReason && typeof ret.reason === "string" ? ret.reason : "",
                returned_at: ret.returned_at,
              }
            : null,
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
    let probe = db
      .from("bank_transactions")
      .select(`id, ${ADMIN_UNMATCHED_EMBEDS}, ${explanationEmbed}`)
      .eq("direction", "in")
      .not("campaign_id", "is", null)
      .is("transaction_matches", null)
      .is("own_in", null)
      .is("returned_transfers", null)
    if (neverExplained) probe = probe.is("inbound_explanations", null)
    const { data, error } = await probe
      .order("booked_at", { ascending: false })
      .order("id", { ascending: false })
      .range(maxRows, maxRows)

    if (error && error.code !== "PGRST103") throw error
    isTruncated = !error && Array.isArray(data) && data.length > 0
  }

  return { rows, isTruncated }
}

async function fetchAttributedUnmatchedStrict(
  db: Db,
  { pageSize, maxRows, exportMode }: { pageSize: number; maxRows: number; exportMode: boolean }
): Promise<{ rows: UnmatchedRow[]; isTruncated: boolean }> {
  const columns = exportMode ? ADMIN_UNMATCHED_EXPORT_TX_COLUMNS : ADMIN_UNMATCHED_TX_COLUMNS
  const returnFields = exportMode ? "returned_at" : "reason, returned_at"

  const [open, returned] = await Promise.all([
    paginateAttributedBranch(db, {
      explanationEmbed: "inbound_explanations(bank_transaction_id)",
      neverExplained: true,
      columns,
      pageSize,
      maxRows,
      includeReturnReason: !exportMode,
    }),
    paginateAttributedBranch(db, {
      explanationEmbed: `explanation:inbound_explanations!inner(kind, returned:inbound_explanation_returns!inner(${returnFields}))`,
      neverExplained: false,
      columns,
      pageSize,
      maxRows,
      includeReturnReason: !exportMode,
    }),
  ])

  const deduped = new Map<string, UnmatchedRow>()
  for (const row of open.rows) deduped.set(row.id, row)
  for (const row of returned.rows) deduped.set(row.id, row)

  const merged = [...deduped.values()].sort(
    (a, b) => safeTimestampMs(b.booked_at) - safeTimestampMs(a.booked_at) || b.id.localeCompare(a.id)
  )

  const isTruncated = open.isTruncated || returned.isTruncated || merged.length > maxRows
  return {
    rows: merged.slice(0, maxRows),
    isTruncated,
  }
}

async function fetchUnattributedStrict(
  db: Db,
  { pageSize, maxRows, exportMode }: { pageSize: number; maxRows: number; exportMode: boolean }
): Promise<{ rows: (UnattributedTransaction & { asset: string })[]; isTruncated: boolean }> {
  const columns = exportMode ? ADMIN_UNATTRIBUTED_EXPORT_TX_COLUMNS : ADMIN_UNATTRIBUTED_TX_COLUMNS
  const rows: (UnattributedTransaction & { asset: string })[] = []
  const seenIds = new Set<string>()
  let hitCap = false
  let overflowed = false

  for (let from = 0; from < maxRows; from += pageSize) {
    const to = Math.min(from + pageSize, maxRows) - 1
    const expected = to - from + 1
    const { data, error } = await db
      .from("bank_transactions")
      .select(columns)
      .eq("direction", "in")
      .is("campaign_id", null)
      .order("booked_at", { ascending: false })
      .order("id", { ascending: false })
      .range(from, to)

    if (error?.code === "PGRST103") {
      hitCap = false
      break
    }
    if (error) throw error

    const page = (data ?? []) as unknown as UnattributedReadRow[]
    for (const raw of page) {
      if (typeof raw.id !== "string" || !raw.id || seenIds.has(raw.id)) continue
      if (rows.length >= maxRows) {
        overflowed = true
        break
      }
      seenIds.add(raw.id)
      rows.push({
        id: raw.id,
        receiving_account_id: raw.receiving_account_id,
        provider_tx_id: raw.provider_tx_id,
        asset: normalizeAsset(raw.asset),
        amount: safeNonNegativeAmount(raw.amount),
        booked_at: raw.booked_at,
        booked_date_only: Boolean(raw.booked_date_only),
        description: sanitizePiiText(raw.description) || null,
        counterparty_name: raw.counterparty_name ?? null,
        counterparty_account_masked: sanitizeMaskedAccount(raw.counterparty_account_masked),
        source: raw.source,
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
      .select("id")
      .eq("direction", "in")
      .is("campaign_id", null)
      .order("booked_at", { ascending: false })
      .order("id", { ascending: false })
      .range(maxRows, maxRows)

    if (error && error.code !== "PGRST103") throw error
    isTruncated = !error && Array.isArray(data) && data.length > 0
  }

  return { rows, isTruncated }
}

async function fetchReceivingAccountsMetaStrict(
  db: Db,
  accountIds: readonly string[]
): Promise<Map<string, ReceivingAccountMeta>> {
  const uniqueIds = [...new Set(accountIds.filter((id) => typeof id === "string" && id.length > 0))]
  const map = new Map<string, ReceivingAccountMeta>()
  if (uniqueIds.length === 0) return map

  for (const batch of chunks(chunks(uniqueIds, IDS_PER_REQUEST), CONCURRENT_CHUNKS)) {
    const pages = await Promise.all(
      batch.map(async (chunk) => {
        const { data, error } = await db
          .from("receiving_accounts")
          .select("id, bank_bin, account_number")
          .in("id", chunk)
        if (error) throw error
        return (data ?? []) as { id: string; bank_bin: string | null; account_number: string | null }[]
      })
    )
    for (const rows of pages) {
      for (const row of rows) {
        if (typeof row.id === "string" && row.id) {
          map.set(row.id, formatReceivingAccountMeta(row))
        }
      }
    }
  }

  return map
}

export async function fetchCampaignRefsStrict(
  db: Db,
  campaignIds: readonly string[]
): Promise<Map<string, CampaignRef>> {
  const uniqueIds = [...new Set(campaignIds.filter((id) => typeof id === "string" && id.length > 0))]
  const map = new Map<string, CampaignRef>()
  if (uniqueIds.length === 0) return map

  for (const batch of chunks(chunks(uniqueIds, IDS_PER_REQUEST), CONCURRENT_CHUNKS)) {
    const pages = await Promise.all(
      batch.map(async (chunk) => {
        const { data, error } = await db.from("campaigns").select("id, slug, title, status").in("id", chunk)
        if (error) throw error
        return (data ?? []) as CampaignRef[]
      })
    )
    for (const rows of pages) {
      for (const row of rows) {
        if (typeof row.id === "string" && row.id) {
          map.set(row.id, row)
        }
      }
    }
  }

  return map
}

export async function fetchCampaignOrganizersStrict(
  db: Db,
  campaignIds: readonly string[]
): Promise<Map<string, string>> {
  const uniqueIds = [...new Set(campaignIds.filter((id) => typeof id === "string" && id.length > 0))]
  const map = new Map<string, string>()
  if (uniqueIds.length === 0) return map

  for (const batch of chunks(chunks(uniqueIds, IDS_PER_REQUEST), CONCURRENT_CHUNKS)) {
    const pages = await Promise.all(
      batch.map(async (chunk) => {
        const { data, error } = await db.rpc("managed_campaigns", {}).select("id, organizer_id").in("id", chunk)
        if (error) throw error
        return (data ?? []) as { id: string; organizer_id: string }[]
      })
    )
    for (const rows of pages) {
      for (const row of rows) {
        if (typeof row.id === "string" && row.id && typeof row.organizer_id === "string" && row.organizer_id) {
          map.set(row.id, row.organizer_id)
        }
      }
    }
  }

  return map
}

/**
 * Chunked fail-closed `give.bank_transaction_refusal_reasons` loader.
 * Tolerates ONLY missing-function codes (`PGRST202` / `42883`, logging a server
 * warning) for migration rollout safety; throws on EVERY other error (including
 * expired JWT `PGRST301`/`PGRST303` and DB outages).
 */
export async function fetchRefusalReasonsStrict(
  db: Db,
  transactionIds: readonly string[]
): Promise<Map<string, RefusalReason[]>> {
  const uniqueIds = [...new Set(transactionIds.filter((id) => typeof id === "string" && id.length > 0))]
  const reasons = new Map<string, RefusalReason[]>()
  if (uniqueIds.length === 0) return reasons

  let warnedUnavailable = false
  for (const batch of chunks(chunks(uniqueIds, IDS_PER_REQUEST), CONCURRENT_CHUNKS)) {
    const pages = await Promise.all(
      batch.map(async (chunk) => {
        const { data, error } = await db.rpc("bank_transaction_refusal_reasons", {
          p_bank_transaction_ids: chunk,
        })
        if (error?.code === "PGRST202" || error?.code === "42883") {
          if (!warnedUnavailable) {
            warnedUnavailable = true
            console.warn("bank_transaction_refusal_reasons unavailable", error.code)
          }
          return [] as (Omit<RefusalReason, "action"> & { bank_transaction_id: string; action: string })[]
        }
        if (error) throw error
        return (data ?? []) as (Omit<RefusalReason, "action"> & { bank_transaction_id: string; action: string })[]
      })
    )
    for (const rows of pages) {
      for (const row of rows) {
        if (!Object.hasOwn(REFUSAL_REASON_LABELS, row.action)) continue
        const list = reasons.get(row.bank_transaction_id) ?? []
        list.push({
          action: row.action as RefusalAction,
          campaign_id: row.campaign_id,
          binding_id: row.binding_id,
          created_at: row.created_at,
        })
        reasons.set(row.bank_transaction_id, list)
      }
    }
  }

  return reasons
}

/**
 * Loads the bounded open reconciliation queue (attributed unmatched + orphan
 * unattributed) plus supporting receiving-account metadata, campaign refs,
 * organizers, and refusal reasons strictly under `dbAs(session.accessToken)`.
 * Fails closed on any DB or RPC error.
 */
export async function fetchAdminUnmatchedWorkbench(
  db: Db,
  options: FetchAdminUnmatchedOptions = {}
): Promise<AdminUnmatchedWorkbenchData> {
  const pageSize = normalizePositiveInt(
    options.pageSize,
    ADMIN_UNMATCHED_SCAN_PAGE_SIZE,
    ADMIN_UNMATCHED_SCAN_PAGE_SIZE
  )
  const maxRows = normalizePositiveInt(options.maxRows, ADMIN_UNMATCHED_SCAN_LIMIT)
  const exportMode = Boolean(options.exportMode)

  const [attributed, unattributed] = await Promise.all([
    fetchAttributedUnmatchedStrict(db, { pageSize, maxRows, exportMode }),
    fetchUnattributedStrict(db, { pageSize, maxRows, exportMode }),
  ])

  const combinedTruncated =
    attributed.isTruncated || unattributed.isTruncated || attributed.rows.length + unattributed.rows.length > maxRows

  // Combine and bound to `maxRows` newest-first so downstream lookups never exceed the cap.
  type TaggedEntry =
    | { kind: "unmatched"; bookedAt: string; id: string; row: UnmatchedRow }
    | { kind: "orphan"; bookedAt: string; id: string; row: UnattributedTransaction & { asset: string } }

  const combined: TaggedEntry[] = [
    ...attributed.rows.map((row): TaggedEntry => ({ kind: "unmatched", bookedAt: row.booked_at, id: row.id, row })),
    ...unattributed.rows.map((row): TaggedEntry => ({ kind: "orphan", bookedAt: row.booked_at, id: row.id, row })),
  ]
    .sort((a, b) => safeTimestampMs(b.bookedAt) - safeTimestampMs(a.bookedAt) || b.id.localeCompare(a.id))
    .slice(0, maxRows)

  const boundedAttributed = combined
    .filter((e): e is Extract<TaggedEntry, { kind: "unmatched" }> => e.kind === "unmatched")
    .map((e) => e.row)
  const boundedOrphan = combined
    .filter((e): e is Extract<TaggedEntry, { kind: "orphan" }> => e.kind === "orphan")
    .map((e) => e.row)

  const attributedCampaignIds = [...new Set(boundedAttributed.map((tx) => tx.campaign_id))]
  const allAccountIds = [
    ...new Set([
      ...boundedAttributed.map((tx) => tx.receiving_account_id),
      ...boundedOrphan.map((tx) => tx.receiving_account_id),
    ]),
  ]

  const [accountsById, campaignsById, organizersByCampaignId, refusalReasonsByTxId] = await Promise.all([
    fetchReceivingAccountsMetaStrict(db, allAccountIds),
    fetchCampaignRefsStrict(db, attributedCampaignIds),
    fetchCampaignOrganizersStrict(db, attributedCampaignIds),
    fetchRefusalReasonsStrict(
      db,
      boundedOrphan.map((tx) => tx.id)
    ),
  ])

  const refusedCampaignIds = [
    ...new Set(
      [...refusalReasonsByTxId.values()]
        .flat()
        .map((r) => r.campaign_id)
        .filter((id): id is string => typeof id === "string" && id.length > 0 && !campaignsById.has(id))
    ),
  ]
  const extraRefusalCampaigns = await fetchCampaignRefsStrict(db, refusedCampaignIds)
  const refusalCampaignsById = new Map<string, CampaignRef>([...campaignsById, ...extraRefusalCampaigns])

  const items = buildAdminUnmatchedItems({
    attributed: boundedAttributed,
    orphan: boundedOrphan,
    accountsById,
    campaignsById,
    organizersByCampaignId,
    refusalReasonsByTxId,
  })

  return {
    items,
    accountsById,
    campaignsById,
    organizersByCampaignId,
    refusalReasonsByTxId,
    refusalCampaignsById,
    isTruncated: combinedTruncated,
    limit: maxRows,
  }
}

/**
 * Loads recent manual matches, inbound explanations, and returned transfers
 * strictly fail-closed under `dbAs(session.accessToken)`.
 */
export async function fetchAdminRecentClearingActivity(db: Db): Promise<AdminRecentClearingActivity> {
  const [matches, explanations, returns] = await Promise.all([
    listManualMatches(db),
    listInboundExplanations(db),
    listReturnedTransfers(db),
  ])
  return { matches, explanations, returns }
}

// ---------------------------------------------------------------------------
// Pure Item Building, Summary, Filtering, Sorting & Pagination
// ---------------------------------------------------------------------------

export function buildAdminUnmatchedItems({
  attributed,
  orphan,
  accountsById,
  campaignsById,
  organizersByCampaignId,
  refusalReasonsByTxId,
}: {
  attributed: readonly UnmatchedRow[]
  orphan: readonly (UnattributedTransaction & { asset?: string | null })[]
  accountsById: ReadonlyMap<string, ReceivingAccountMeta>
  campaignsById: ReadonlyMap<string, CampaignRef>
  organizersByCampaignId: ReadonlyMap<string, string>
  refusalReasonsByTxId: ReadonlyMap<string, RefusalReason[]>
}): AdminUnmatchedItem[] {
  const items: AdminUnmatchedItem[] = []

  for (const tx of attributed) {
    const asset = normalizeAsset(tx.asset)
    const isVnd = asset === "VND"
    const amountRaw = safeNonNegativeAmount(tx.amount)
    const account = accountsById.get(tx.receiving_account_id)
    const campaign = campaignsById.get(tx.campaign_id)
    const organizerId = organizersByCampaignId.get(tx.campaign_id)
    const ownerMismatch = accountOwnerMismatch(tx, organizerId)

    items.push({
      id: tx.id,
      bucket: "unmatched",
      campaignId: tx.campaign_id,
      campaignTitle: campaign?.title ?? null,
      campaignSlug: campaign?.slug ?? null,
      receivingAccountId: tx.receiving_account_id,
      bankBin: account?.bankBin ?? null,
      bankName: account?.bankName ?? "Tài khoản nhận",
      receivingAccountMasked: account?.maskedLabel ?? "Tài khoản nhận",
      providerTxId: tx.provider_tx_id,
      asset,
      isVnd,
      amountRaw,
      amountVnd: isVnd ? amountRaw : null,
      bookedAt: tx.booked_at,
      bookedDateOnly: Boolean(tx.booked_date_only),
      bookedDay: vietnamDayOf(tx.booked_at),
      source: tx.source,
      afterClose: Boolean(tx.after_close),
      ownerMismatch,
      counterpartyAccountMasked: sanitizeMaskedAccount(tx.counterparty_account_masked),
      descriptionSanitized: sanitizePiiText(tx.description),
      returnedExplanation: tx.returned_explanation,
      refusalReasons: [],
      unmatchedRow: {
        ...tx,
        description: sanitizePiiText(tx.description) || null,
        counterparty_account_masked: sanitizeMaskedAccount(tx.counterparty_account_masked),
      },
      unattributedRow: null,
    })
  }

  for (const tx of orphan) {
    const asset = normalizeAsset(tx.asset)
    const isVnd = asset === "VND"
    const amountRaw = safeNonNegativeAmount(tx.amount)
    const account = accountsById.get(tx.receiving_account_id)
    const reasons = refusalReasonsByTxId.get(tx.id) ?? []
    const afterClose = reasons.some((r) => r.action === "bank_transaction.after_close")
    const ownerMismatch = reasons.some((r) => r.action === "bank_transaction.account_owner_mismatch")

    items.push({
      id: tx.id,
      bucket: "orphan",
      campaignId: null,
      campaignTitle: null,
      campaignSlug: null,
      receivingAccountId: tx.receiving_account_id,
      bankBin: account?.bankBin ?? null,
      bankName: account?.bankName ?? "Tài khoản nhận",
      receivingAccountMasked: account?.maskedLabel ?? "Tài khoản nhận",
      providerTxId: tx.provider_tx_id,
      asset,
      isVnd,
      amountRaw,
      amountVnd: isVnd ? amountRaw : null,
      bookedAt: tx.booked_at,
      bookedDateOnly: Boolean(tx.booked_date_only),
      bookedDay: vietnamDayOf(tx.booked_at),
      source: tx.source,
      afterClose,
      ownerMismatch,
      counterpartyAccountMasked: sanitizeMaskedAccount(tx.counterparty_account_masked),
      descriptionSanitized: sanitizePiiText(tx.description),
      returnedExplanation: null,
      refusalReasons: reasons,
      unmatchedRow: null,
      unattributedRow: {
        id: tx.id,
        receiving_account_id: tx.receiving_account_id,
        provider_tx_id: tx.provider_tx_id,
        amount: amountRaw,
        booked_at: tx.booked_at,
        booked_date_only: Boolean(tx.booked_date_only),
        description: sanitizePiiText(tx.description) || null,
        counterparty_name: tx.counterparty_name,
        counterparty_account_masked: sanitizeMaskedAccount(tx.counterparty_account_masked),
        source: tx.source,
      },
    })
  }

  return items.sort((a, b) => safeTimestampMs(b.bookedAt) - safeTimestampMs(a.bookedAt) || b.id.localeCompare(a.id))
}

/**
 * Computes honest VND-only monetary totals and consistent currency-agnostic
 * counts for the Admin Unmatched KPI strip. Non-VND transactions are strictly
 * excluded from VND totals and explicitly tallied in `nonVndTotalsByAsset`.
 */
export function computeAdminUnmatchedSummary(
  items: readonly AdminUnmatchedItem[],
  activity: AdminRecentClearingActivity = { matches: [], explanations: [], returns: [] },
  { isTruncated = false, limit = ADMIN_UNMATCHED_SCAN_LIMIT }: { isTruncated?: boolean; limit?: number } = {}
): AdminUnmatchedSummary {
  let unmatchedCount = 0
  let unmatchedVndCount = 0
  let unmatchedVndAmount = 0
  let orphanCount = 0
  let orphanVndCount = 0
  let orphanVndAmount = 0
  let returnedExplanationCount = 0
  let afterCloseCount = 0
  let ownerMismatchCount = 0
  let orphanWithRefusalReasonCount = 0
  let nonVndUnmatchedCount = 0
  let nonVndOrphanCount = 0
  const nonVndTotalsByAsset: Record<string, NonVndCurrencyBucket> = {}

  for (const item of items) {
    if (item.bucket === "unmatched") {
      unmatchedCount += 1
      if (item.isVnd && item.amountVnd !== null) {
        unmatchedVndCount += 1
        unmatchedVndAmount += item.amountVnd
      } else {
        nonVndUnmatchedCount += 1
      }
      if (item.returnedExplanation !== null) returnedExplanationCount += 1
    } else {
      orphanCount += 1
      if (item.isVnd && item.amountVnd !== null) {
        orphanVndCount += 1
        orphanVndAmount += item.amountVnd
      } else {
        nonVndOrphanCount += 1
      }
      if (item.refusalReasons.length > 0) orphanWithRefusalReasonCount += 1
    }

    if (item.afterClose) afterCloseCount += 1
    if (item.ownerMismatch) ownerMismatchCount += 1

    if (!item.isVnd) {
      const existing = nonVndTotalsByAsset[item.asset] ?? { count: 0, amount: 0 }
      existing.count += 1
      existing.amount += item.amountRaw
      nonVndTotalsByAsset[item.asset] = existing
    }
  }

  let recentManualMatchVndAmount = 0
  for (const m of activity.matches) {
    recentManualMatchVndAmount += safeNonNegativeAmount(m.tx.amount)
  }

  let recentExplainedOpenCount = 0
  let recentExplainedCorrectedCount = 0
  let recentExplainedReturnedCount = 0
  let recentExplainedVndAmount = 0
  for (const e of activity.explanations) {
    if (e.correction) {
      recentExplainedCorrectedCount += 1
    } else if (e.returned) {
      recentExplainedReturnedCount += 1
    } else {
      recentExplainedOpenCount += 1
      recentExplainedVndAmount += safeNonNegativeAmount(e.tx.amount)
    }
  }

  let recentReturnedTransferVndAmount = 0
  for (const r of activity.returns) {
    recentReturnedTransferVndAmount += safeNonNegativeAmount(r.tx.amount)
  }

  const nonVndAssets = Object.keys(nonVndTotalsByAsset).sort()

  return {
    scannedOpenCount: items.length,
    unmatchedCount,
    unmatchedVndCount,
    unmatchedVndAmount,
    orphanCount,
    orphanVndCount,
    orphanVndAmount,
    totalOpenVndCount: unmatchedVndCount + orphanVndCount,
    totalOpenVndAmount: unmatchedVndAmount + orphanVndAmount,
    returnedExplanationCount,
    afterCloseCount,
    ownerMismatchCount,
    orphanWithRefusalReasonCount,
    nonVndUnmatchedCount,
    nonVndOrphanCount,
    nonVndTotalOpenCount: nonVndUnmatchedCount + nonVndOrphanCount,
    nonVndAssets,
    nonVndTotalsByAsset,
    recentManualMatchCount: activity.matches.length,
    recentManualMatchVndAmount,
    recentExplainedCount: activity.explanations.length,
    recentExplainedOpenCount,
    recentExplainedCorrectedCount,
    recentExplainedReturnedCount,
    recentExplainedVndAmount,
    recentReturnedTransferCount: activity.returns.length,
    recentReturnedTransferVndAmount,
    isTruncated: Boolean(isTruncated),
    limit: normalizePositiveInt(limit, ADMIN_UNMATCHED_SCAN_LIMIT),
  }
}

export function matchesStatusFilter(item: AdminUnmatchedItem, status: AdminUnmatchedStatusFilter): boolean {
  switch (status) {
    case "all":
      return true
    case "unmatched":
      return item.bucket === "unmatched"
    case "orphan":
      return item.bucket === "orphan"
    case "returned_explanation":
      return item.bucket === "unmatched" && item.returnedExplanation !== null
    case "after_close":
      return item.afterClose
    case "owner_mismatch":
      return item.ownerMismatch
  }
}

/** Filters and deterministically sorts open clearing items according to validated criteria. */
export function filterAndSortAdminUnmatchedItems(
  items: readonly AdminUnmatchedItem[],
  filters: Pick<
    AdminUnmatchedFilters,
    "status" | "bank" | "account" | "minAmount" | "maxAmount" | "dateFrom" | "dateTo" | "sort"
  >
): AdminUnmatchedItem[] {
  const filtered = items.filter((item) => {
    if (!matchesStatusFilter(item, filters.status)) return false
    if (filters.bank !== "all" && item.bankBin !== filters.bank) return false
    if (filters.account !== "all" && item.receivingAccountId !== filters.account) return false

    if (filters.minAmount !== null || filters.maxAmount !== null) {
      // VND amount filters never guess exchange rates for non-VND rows.
      if (!item.isVnd || item.amountVnd === null) return false
      if (filters.minAmount !== null && item.amountVnd < filters.minAmount) return false
      if (filters.maxAmount !== null && item.amountVnd > filters.maxAmount) return false
    }

    if (filters.dateFrom && (!item.bookedDay || item.bookedDay < filters.dateFrom)) return false
    if (filters.dateTo && (!item.bookedDay || item.bookedDay > filters.dateTo)) return false

    return true
  })

  return filtered.sort((a, b) => {
    const aTime = safeTimestampMs(a.bookedAt)
    const bTime = safeTimestampMs(b.bookedAt)

    if (filters.sort === "oldest") {
      return aTime - bTime || a.id.localeCompare(b.id)
    }
    if (filters.sort === "amount_desc") {
      // Sort VND rows strictly by VND amount DESC; place non-VND rows after VND rows.
      const aVnd = a.amountVnd ?? -1
      const bVnd = b.amountVnd ?? -1
      if (bVnd !== aVnd) return bVnd - aVnd
      return bTime - aTime || b.id.localeCompare(a.id)
    }
    if (filters.sort === "amount_asc") {
      // Sort VND rows strictly by VND amount ASC; place non-VND rows after VND rows.
      const aVnd = a.amountVnd ?? Number.MAX_SAFE_INTEGER
      const bVnd = b.amountVnd ?? Number.MAX_SAFE_INTEGER
      if (aVnd !== bVnd) return aVnd - bVnd
      return bTime - aTime || b.id.localeCompare(a.id)
    }
    // Default: "newest"
    return bTime - aTime || b.id.localeCompare(a.id)
  })
}

/** Deterministic pagination with explicit `totalPages` and `isOutOfRange` guard. */
export function paginateAdminUnmatchedItems(
  items: readonly AdminUnmatchedItem[],
  page: number,
  pageSize = ADMIN_UNMATCHED_PAGE_SIZE
): AdminUnmatchedPageSlice {
  const safePageSize = Math.max(1, Math.trunc(pageSize))
  const safePage = Math.max(1, Math.min(ADMIN_UNMATCHED_MAX_PAGE, Math.trunc(page)))
  const total = items.length
  const totalPages = total === 0 ? 1 : Math.ceil(total / safePageSize)
  const start = (safePage - 1) * safePageSize
  const rows = items.slice(start, start + safePageSize)
  const isOutOfRange = safePage > 1 && rows.length === 0 && total > 0

  return {
    rows,
    total,
    page: safePage,
    pageSize: safePageSize,
    totalPages,
    isOutOfRange,
  }
}

// ---------------------------------------------------------------------------
// Private Zero-Raw-PII, UTF-8 BOM + RFC-4180 + DDE-Safe CSV Builder
// ---------------------------------------------------------------------------

export const ADMIN_UNMATCHED_CSV_HEADERS = [
  "transaction_id",
  "provider_tx_id",
  "queue_bucket",
  "reconciliation_status",
  "campaign_id",
  "campaign_title",
  "receiving_account_id",
  "bank_name",
  "receiving_account_masked",
  "booked_at",
  "booked_day_vn",
  "booked_date_only",
  "asset",
  "amount_vnd",
  "amount_non_vnd",
  "source",
  "after_close",
  "owner_mismatch",
  "refusal_reasons",
  "counterparty_account_masked",
  "description_sanitized",
  "returned_explanation_kind",
  "returned_explanation_at",
] as const

export function reconciliationStatusLabel(item: AdminUnmatchedItem): string {
  if (item.bucket === "orphan") {
    if (item.ownerMismatch) return "Ngoài chiến dịch (lệch chủ tài khoản)"
    if (item.afterClose) return "Ngoài chiến dịch (sau khi chiến dịch đóng)"
    return "Ngoài chiến dịch"
  }
  if (item.ownerMismatch) return "Chặn khớp (lệch chủ tài khoản)"
  if (item.returnedExplanation) return "Đưa về từ giải trình nhầm"
  if (item.afterClose) return "Chờ khớp (vào sau khi đóng)"
  return "Chờ khớp"
}

/**
 * Serializes reconciliation clearing rows into a UTF-8 BOM, RFC-4180, DDE-safe
 * CSV via `buildCsv`. Strictly omits raw counterparty/receiving account numbers,
 * raw counterparty names, emails, phones, and private admin notes/reasons.
 */
export function buildAdminUnmatchedCsv(items: readonly AdminUnmatchedItem[]): string {
  const rows: CsvCell[][] = [
    [...ADMIN_UNMATCHED_CSV_HEADERS],
    ...items.map((item): CsvCell[] => [
      item.id,
      item.providerTxId,
      item.bucket,
      reconciliationStatusLabel(item),
      item.campaignId ?? "",
      item.campaignTitle ?? "",
      item.receivingAccountId,
      item.bankName,
      item.receivingAccountMasked,
      item.bookedAt,
      item.bookedDay,
      item.bookedDateOnly,
      item.asset,
      item.isVnd ? item.amountVnd : "",
      item.isVnd ? "" : item.amountRaw,
      transactionSourceLabel(item.source),
      item.afterClose,
      item.ownerMismatch,
      item.refusalReasons.map((r) => REFUSAL_REASON_LABELS[r.action]).join("; "),
      item.counterpartyAccountMasked ?? "",
      item.descriptionSanitized,
      item.returnedExplanation ? inboundExplanationLabel(item.returnedExplanation.kind) : "",
      item.returnedExplanation?.returned_at ?? "",
    ]),
  ]

  return buildCsv(rows, { bom: true, newline: "\r\n" })
}
