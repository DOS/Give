import { bankByBin, type Bank } from "./banks"
import type { Db } from "./campaigns"
import { buildCsv, csvFilenameSlug, type CsvCell } from "./csv"
import {
  ACCOUNT_KIND_LABELS,
  ACCOUNT_STATUS_LABELS,
  accountNameMatches,
  activeBinding,
  campaignRefs,
  FINANCE_ROLES,
  listAccountsToReview,
  listReviewedAccounts,
  normalizeAccountNumber,
  normalizePersonName,
  reviewOptions,
  type AccountBinding,
  type AccountForReview,
  type AccountKind,
  type AccountStatus,
  type CampaignRef,
  type ReviewOptions,
} from "./receiving-accounts"

/**
 * Admin Receiving-Account Verification & Governance Workbench 2.0
 * (`/admin/accounts` and `GET /admin/accounts/export`, DOS/Give#466).
 *
 * Security & privacy invariants:
 * - Strictly caller-authenticated `dbAs(session.accessToken)` ONLY (ZERO `dbService()`).
 * - Strict `FINANCE_ROLES` (`finance`, `admin`) RBAC checked via
 *   `isAdminAccountsStaffStrict(db)` BEFORE any receiving-account query; throws
 *   on PostgREST/JWT/DB errors so expired JWTs (`PGRST301`/`PGRST303`) cleanly
 *   redirect to login (page) or return `401` (export), and outages fail closed.
 * - CSV export emits governance columns only with UTF-8 BOM, RFC-4180 quoting,
 *   and spreadsheet formula neutralization (`=`, `+`, `-`, `@`, `\t`, `\r`, `\n`).
 * - SECURITY INVARIANT: NEVER exports `verification_code` in CSV.
 */

export const ADMIN_ACCOUNTS_STATUS_FILTERS = [
  "all",
  "pending",
  "ready",
  "blocked",
  "verified",
  "rejected",
  "disabled",
] as const
export type AdminAccountsStatusFilter = (typeof ADMIN_ACCOUNTS_STATUS_FILTERS)[number]

export const ADMIN_ACCOUNTS_KIND_FILTERS = ["all", "transparent_charity", "standard"] as const
export type AdminAccountsKindFilter = (typeof ADMIN_ACCOUNTS_KIND_FILTERS)[number]

export const ADMIN_ACCOUNTS_SORTS = ["oldest", "newest", "status"] as const
export type AdminAccountsSort = (typeof ADMIN_ACCOUNTS_SORTS)[number]

const STATUS_FILTER_SET: ReadonlySet<string> = new Set(ADMIN_ACCOUNTS_STATUS_FILTERS)
const KIND_FILTER_SET: ReadonlySet<string> = new Set(ADMIN_ACCOUNTS_KIND_FILTERS)
const SORT_SET: ReadonlySet<string> = new Set(ADMIN_ACCOUNTS_SORTS)

export const ADMIN_ACCOUNTS_MAX_QUERY_LENGTH = 120
const MS_PER_DAY = 86_400_000

export const ADMIN_ACCOUNTS_STATUS_FILTER_LABELS: Readonly<Record<AdminAccountsStatusFilter, string>> = {
  all: "Tất cả",
  pending: ACCOUNT_STATUS_LABELS.pending,
  ready: "Sẵn sàng xác minh",
  blocked: "Bị chặn xác minh",
  verified: ACCOUNT_STATUS_LABELS.verified,
  rejected: ACCOUNT_STATUS_LABELS.rejected,
  disabled: ACCOUNT_STATUS_LABELS.disabled,
}

export const ADMIN_ACCOUNTS_KIND_FILTER_LABELS: Readonly<Record<AdminAccountsKindFilter, string>> = {
  all: "Tất cả loại tài khoản",
  transparent_charity: ACCOUNT_KIND_LABELS.transparent_charity,
  standard: ACCOUNT_KIND_LABELS.standard,
}

export const ADMIN_ACCOUNTS_SORT_LABELS: Readonly<Record<AdminAccountsSort, string>> = {
  oldest: "Cũ nhất trước (ưu tiên hàng đợi)",
  newest: "Mới nhất trước",
  status: "Theo trạng thái xử lý",
}

export interface AdminAccountsFilters {
  status: AdminAccountsStatusFilter
  kind: AdminAccountsKindFilter
  q: string
  sort: AdminAccountsSort
}

export const DEFAULT_ADMIN_ACCOUNTS_FILTERS: Readonly<AdminAccountsFilters> = {
  status: "all",
  kind: "all",
  q: "",
  sort: "oldest",
}

export interface AdminAccountWorkbenchItem {
  account: AccountForReview
  bank: Bank | null
  bankShortName: string
  bankFullName: string
  nameMatches: boolean
  holder: AccountBinding | null
  boundCampaign: CampaignRef | null
  options: ReviewOptions
  own: boolean
  isPending: boolean
  isBlockedPending: boolean
  isReadyToVerify: boolean
  pendingWaitDays: number | null
}

export interface AdminAccountsSummary {
  totalCount: number
  pendingCount: number
  readyToVerifyCount: number
  blockedPendingCount: number
  selfOwnedCount: number
  selfOwnedPendingCount: number
  verifiedCount: number
  rejectedCount: number
  disabledCount: number
  oldestPendingWaitDays: number | null
}

export interface AdminAccountsWorkbenchData {
  items: AdminAccountWorkbenchItem[]
  summary: AdminAccountsSummary
}

export type RawSearchParams = Record<string, string | string[] | undefined>

function firstParam(value: string | string[] | undefined): string {
  if (Array.isArray(value)) return value[0] ?? ""
  return value ?? ""
}

/**
 * Parses and allowlist-validates URL searchParams for `/admin/accounts` and
 * `/admin/accounts/export`.
 */
export function parseAdminAccountsFilters(raw: RawSearchParams = {}): AdminAccountsFilters {
  const rawStatus = firstParam(raw.status).trim().toLowerCase()
  const rawKind = firstParam(raw.kind).trim().toLowerCase()
  const rawSort = firstParam(raw.sort).trim().toLowerCase()
  const rawQuery = firstParam(raw.q).trim().slice(0, ADMIN_ACCOUNTS_MAX_QUERY_LENGTH)

  return {
    status: STATUS_FILTER_SET.has(rawStatus) ? (rawStatus as AdminAccountsStatusFilter) : "all",
    kind: KIND_FILTER_SET.has(rawKind) ? (rawKind as AdminAccountsKindFilter) : "all",
    q: rawQuery,
    sort: SORT_SET.has(rawSort) ? (rawSort as AdminAccountsSort) : "oldest",
  }
}

export function hasActiveAdminAccountsFilters(filters: AdminAccountsFilters): boolean {
  return filters.status !== "all" || filters.kind !== "all" || filters.q !== "" || filters.sort !== "oldest"
}

export function countActiveAdminAccountsFilters(filters: AdminAccountsFilters): number {
  let count = 0
  if (filters.status !== "all") count += 1
  if (filters.kind !== "all") count += 1
  if (filters.q !== "") count += 1
  if (filters.sort !== "oldest") count += 1
  return count
}

function buildFilterSearchParams(filters: Partial<AdminAccountsFilters> = {}): URLSearchParams {
  const params = new URLSearchParams()
  const status = filters.status ?? "all"
  const kind = filters.kind ?? "all"
  const q = (filters.q ?? "").trim().slice(0, ADMIN_ACCOUNTS_MAX_QUERY_LENGTH)
  const sort = filters.sort ?? "oldest"

  if (status !== "all") params.set("status", status)
  if (kind !== "all") params.set("kind", kind)
  if (q !== "") params.set("q", q)
  if (sort !== "oldest") params.set("sort", sort)
  return params
}

export function adminAccountsHref(filters: Partial<AdminAccountsFilters> = {}): string {
  const qs = buildFilterSearchParams(filters).toString()
  return qs ? `/admin/accounts?${qs}` : "/admin/accounts"
}

export function adminAccountsExportHref(filters: Partial<AdminAccountsFilters> = {}): string {
  const qs = buildFilterSearchParams(filters).toString()
  return qs ? `/admin/accounts/export?${qs}` : "/admin/accounts/export"
}

export function adminAccountsExportFilename(filters: Partial<AdminAccountsFilters> = {}): string {
  const parts = ["give-xac-minh-tai-khoan-nhan"]
  if (filters.status && filters.status !== "all") parts.push(filters.status)
  if (filters.kind && filters.kind !== "all") parts.push(filters.kind)
  if (filters.q && filters.q.trim() !== "") parts.push("tim-kiem")
  if (filters.sort && filters.sort !== "oldest") parts.push(filters.sort)
  return `${csvFilenameSlug(parts.join("-"), "give-xac-minh-tai-khoan-nhan")}.csv`
}

// ---------------------------------------------------------------------------
// Strict Finance/Admin RBAC + Workbench Loader (Caller RLS Only)
// ---------------------------------------------------------------------------

/**
 * Strict `FINANCE_ROLES` (`finance`, `admin`) check via caller-authenticated
 * `dbAs(session.accessToken)`. Throws on PostgREST/JWT/DB errors so callers
 * distinguish expired JWTs (`PGRST301`/`PGRST303`) and DB outages from an
 * authenticated non-finance user.
 */
export async function isAdminAccountsStaffStrict(db: Db): Promise<boolean> {
  const { data, error } = await db.rpc("is_admin", { p_roles: [...FINANCE_ROLES] })
  if (error) throw error
  return data === true
}

function computeWaitDays(createdAt: string, nowMs: number): number | null {
  const parsed = Date.parse(createdAt)
  if (!Number.isFinite(parsed)) return null
  return Math.max(0, Math.floor((nowMs - parsed) / MS_PER_DAY))
}

export function buildAdminAccountWorkbenchItem(
  account: AccountForReview,
  refs: ReadonlyMap<string, CampaignRef>,
  selfId: string,
  nowMs: number
): AdminAccountWorkbenchItem {
  const bank = bankByBin(account.bank_bin)
  const organizer = account.organizer
  const nameMatches = accountNameMatches(account.account_name, organizer?.legal_name)
  const holder = activeBinding(account)
  const boundCampaign = holder ? (refs.get(holder.campaign_id) ?? null) : null
  const options = reviewOptions(account, organizer)
  const own = account.owner_user_id === selfId
  const isPending = account.verification_status === "pending"
  const isBlockedPending =
    isPending && (Boolean(options.verifyBlocked) || (account.channel !== "crypto" && !nameMatches))
  const isReadyToVerify = isPending && !isBlockedPending && !own

  return {
    account,
    bank,
    bankShortName: bank?.shortName ?? account.bank_bin ?? "—",
    bankFullName: bank?.name ?? "",
    nameMatches,
    holder,
    boundCampaign,
    options,
    own,
    isPending,
    isBlockedPending,
    isReadyToVerify,
    pendingWaitDays: isPending ? computeWaitDays(account.created_at, nowMs) : null,
  }
}

export function computeAdminAccountsSummary(items: readonly AdminAccountWorkbenchItem[]): AdminAccountsSummary {
  let pendingCount = 0
  let readyToVerifyCount = 0
  let blockedPendingCount = 0
  let selfOwnedCount = 0
  let selfOwnedPendingCount = 0
  let verifiedCount = 0
  let rejectedCount = 0
  let disabledCount = 0
  let oldestPendingWaitDays: number | null = null

  for (const item of items) {
    if (item.own) selfOwnedCount += 1

    switch (item.account.verification_status) {
      case "pending":
        pendingCount += 1
        if (item.own) selfOwnedPendingCount += 1
        if (item.isReadyToVerify) readyToVerifyCount += 1
        if (item.isBlockedPending) blockedPendingCount += 1
        if (item.pendingWaitDays !== null) {
          oldestPendingWaitDays =
            oldestPendingWaitDays === null
              ? item.pendingWaitDays
              : Math.max(oldestPendingWaitDays, item.pendingWaitDays)
        }
        break
      case "verified":
        verifiedCount += 1
        break
      case "rejected":
        rejectedCount += 1
        break
      case "disabled":
        disabledCount += 1
        break
    }
  }

  return {
    totalCount: items.length,
    pendingCount,
    readyToVerifyCount,
    blockedPendingCount,
    selfOwnedCount,
    selfOwnedPendingCount,
    verifiedCount,
    rejectedCount,
    disabledCount,
    oldestPendingWaitDays,
  }
}

export function buildAdminAccountsWorkbench(params: {
  pending: readonly AccountForReview[]
  reviewed: readonly AccountForReview[]
  refs: ReadonlyMap<string, CampaignRef>
  selfId: string
  now?: Date
}): AdminAccountsWorkbenchData {
  const nowMs = (params.now ?? new Date()).getTime()
  const seen = new Set<string>()
  const combined: AccountForReview[] = []

  for (const account of [...params.pending, ...params.reviewed]) {
    if (!seen.has(account.id)) {
      seen.add(account.id)
      combined.push(account)
    }
  }

  const items = combined.map((account) => buildAdminAccountWorkbenchItem(account, params.refs, params.selfId, nowMs))
  const summary = computeAdminAccountsSummary(items)

  return { items, summary }
}

/**
 * Loads receiving-account governance data under caller RLS (`dbAs`).
 * Reuses `listAccountsToReview`, `listReviewedAccounts`, and `campaignRefs`.
 */
export async function fetchAdminAccountsWorkbench(
  db: Db,
  selfId: string,
  options: { now?: Date } = {}
): Promise<AdminAccountsWorkbenchData> {
  const [pending, reviewed] = await Promise.all([listAccountsToReview(db), listReviewedAccounts(db)])
  const campaignIds = [...pending, ...reviewed]
    .map((account) => activeBinding(account)?.campaign_id)
    .filter((id): id is string => Boolean(id))
  const refs = await campaignRefs(db, campaignIds)

  return buildAdminAccountsWorkbench({
    pending,
    reviewed,
    refs,
    selfId,
    now: options.now,
  })
}

// ---------------------------------------------------------------------------
// Filtering & Sorting
// ---------------------------------------------------------------------------

function matchesStatusFilter(item: AdminAccountWorkbenchItem, status: AdminAccountsStatusFilter): boolean {
  switch (status) {
    case "all":
      return true
    case "pending":
      return item.isPending
    case "ready":
      return item.isReadyToVerify
    case "blocked":
      return item.isBlockedPending
    case "verified":
    case "rejected":
    case "disabled":
      return item.account.verification_status === status
  }
}

function matchesKindFilter(accountKind: AccountKind | null, kind: AdminAccountsKindFilter): boolean {
  if (kind === "all") return true
  return accountKind === kind
}

function matchesSearchQuery(item: AdminAccountWorkbenchItem, query: string): boolean {
  const trimmed = query.trim()
  if (trimmed === "") return true

  const rawLower = trimmed.toLowerCase()
  const normalizedText = normalizePersonName(trimmed)
  const normalizedNumber = normalizeAccountNumber(trimmed)

  const { account, bank, boundCampaign, holder } = item
  const organizer = account.organizer

  const rawHaystacks = [
    account.id,
    account.bank_bin,
    bank?.shortName,
    bank?.name,
    account.account_number,
    account.account_name,
    organizer?.display_name,
    organizer?.legal_name,
    boundCampaign?.title,
    boundCampaign?.slug,
    holder?.campaign_id,
  ]

  for (const field of rawHaystacks) {
    if (field && field.toLowerCase().includes(rawLower)) return true
  }

  if (normalizedNumber && account.account_number) {
    if (normalizeAccountNumber(account.account_number).includes(normalizedNumber)) return true
  }

  if (normalizedText) {
    const textHaystacks = [
      bank?.shortName,
      bank?.name,
      account.account_name,
      organizer?.display_name,
      organizer?.legal_name,
      boundCampaign?.title,
    ]
    for (const field of textHaystacks) {
      if (field && normalizePersonName(field).includes(normalizedText)) return true
    }
  }

  return false
}

function statusSortRank(item: AdminAccountWorkbenchItem): number {
  const status: AccountStatus = item.account.verification_status
  if (status === "pending") {
    if (item.isReadyToVerify) return 0
    if (item.isBlockedPending) return 1
    return 2
  }
  if (status === "verified") return 3
  if (status === "rejected") return 4
  return 5
}

function timestampMs(iso: string | null | undefined): number {
  if (!iso) return 0
  const parsed = Date.parse(iso)
  return Number.isFinite(parsed) ? parsed : 0
}

export function filterAndSortAdminAccounts(
  items: readonly AdminAccountWorkbenchItem[],
  filters: AdminAccountsFilters
): AdminAccountWorkbenchItem[] {
  const filtered = items.filter(
    (item) =>
      matchesStatusFilter(item, filters.status) &&
      matchesKindFilter(item.account.account_kind, filters.kind) &&
      matchesSearchQuery(item, filters.q)
  )

  return [...filtered].sort((a, b) => {
    if (filters.sort === "status") {
      const rankDiff = statusSortRank(a) - statusSortRank(b)
      if (rankDiff !== 0) return rankDiff
      if (a.isPending && b.isPending) {
        const createdDiff = timestampMs(a.account.created_at) - timestampMs(b.account.created_at)
        if (createdDiff !== 0) return createdDiff
      } else {
        const updatedDiff = timestampMs(b.account.updated_at) - timestampMs(a.account.updated_at)
        if (updatedDiff !== 0) return updatedDiff
      }
      return a.account.id.localeCompare(b.account.id)
    }

    const aCreated = timestampMs(a.account.created_at)
    const bCreated = timestampMs(b.account.created_at)
    if (aCreated !== bCreated) {
      return filters.sort === "newest" ? bCreated - aCreated : aCreated - bCreated
    }
    return a.account.id.localeCompare(b.account.id)
  })
}

// ---------------------------------------------------------------------------
// Safe Governance CSV Serializer (Zero verification_code)
// ---------------------------------------------------------------------------

export const ADMIN_ACCOUNTS_CSV_HEADERS = [
  "account_id",
  "bank_name",
  "bank_bin",
  "account_number",
  "account_name",
  "name_matches_legal",
  "account_kind",
  "verification_status",
  "organizer_display_name",
  "organizer_legal_name",
  "organizer_verification_status",
  "bound_campaign",
  "created_at",
  "verified_at",
  "review_note",
] as const

/**
 * Ensures cells beginning with a raw `\n` (in addition to `=`, `+`, `-`, `@`,
 * `\t`, `\r` handled by `buildCsv`) are also neutralized with a leading `'`.
 */
function neutralizeLeadingNewline(value: string | null | undefined): string {
  if (!value) return ""
  if (value.startsWith("\n")) return `'${value}`
  return value
}

/**
 * Serializes finance-authorized receiving-account governance rows to a UTF-8
 * BOM, RFC-4180, formula-neutralized CSV.
 *
 * SECURITY INVARIANT: `verification_code` is NEVER serialized in CSV output.
 */
export function buildAdminAccountsCsv(items: readonly AdminAccountWorkbenchItem[]): string {
  const rows: CsvCell[][] = [
    [...ADMIN_ACCOUNTS_CSV_HEADERS],
    ...items.map((item): CsvCell[] => {
      const { account, bank, boundCampaign, holder } = item
      const organizer = account.organizer
      return [
        neutralizeLeadingNewline(account.id),
        neutralizeLeadingNewline(bank ? `${bank.shortName} - ${bank.name}` : ""),
        neutralizeLeadingNewline(account.bank_bin),
        neutralizeLeadingNewline(account.account_number),
        neutralizeLeadingNewline(account.account_name),
        item.nameMatches ? "true" : "false",
        neutralizeLeadingNewline(account.account_kind),
        neutralizeLeadingNewline(account.verification_status),
        neutralizeLeadingNewline(organizer?.display_name),
        neutralizeLeadingNewline(organizer?.legal_name),
        neutralizeLeadingNewline(organizer?.verification_status),
        neutralizeLeadingNewline(boundCampaign?.title ?? holder?.campaign_id ?? ""),
        neutralizeLeadingNewline(account.created_at),
        neutralizeLeadingNewline(account.verified_at),
        neutralizeLeadingNewline(account.review_note),
      ]
    }),
  ]

  return buildCsv(rows, { bom: true, newline: "\r\n" })
}
