import {
  approvalBlock,
  campaignsWithPaymentsDue,
  listDecidedSwaps,
  listSwapsToReview,
  SWAP_STATUS_LABELS,
  transactionCounts,
  type SwapForReview,
  type SwapStatus,
} from "./account-swaps"
import { bankByBin, bankLabel } from "./banks"
import type { Db } from "./campaigns"
import { buildCsv, csvFilenameSlug, type CsvCell } from "./csv"
import {
  listOwnTransfers,
  listSwapTransfers,
  pairCandidates,
  sentElsewhere,
  type OwnTransfer,
  type SwapTransfers,
  type TransferLeg,
} from "./own-transfers"
import { FINANCE_ROLES, normalizeAccountNumber, normalizePersonName } from "./receiving-accounts"

/**
 * Admin Account-Swap & Own-Transfer Governance Workbench 2.0
 * (`/admin/account-swaps`, `/admin/account-swaps/export`,
 *  `/admin/own-transfers`, `/admin/own-transfers/export`, DOS/Give#479).
 *
 * Security & privacy invariants:
 * - Strictly caller-authenticated `dbAs(session.accessToken)` ONLY (ZERO `dbService()`).
 * - Strict `FINANCE_ROLES` (`finance`, `admin`) RBAC checked via
 *   `isSwapsFinanceStaffStrict(db)` BEFORE any swap or transfer query; throws
 *   on PostgREST/JWT/DB errors so expired JWTs (`PGRST301`/`PGRST303`) cleanly
 *   redirect to login (pages) or return `401` (exports), and outages fail closed.
 * - CSV exports emit governance columns only with UTF-8 BOM, RFC-4180 quoting,
 *   and spreadsheet formula neutralization covering `=`, `+`, `-`, `@`, `\t`,
 *   `\r`, `\n` as well as leading whitespace, control (`\p{Cc}`), and format
 *   (`\p{Cf}`) characters.
 */

export const SWAPS_EXPORT_PRIVATE_HEADERS = {
  "Cache-Control": "private, no-store, max-age=0",
  Pragma: "no-cache",
  Vary: "Cookie",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer",
  "X-Robots-Tag": "noindex, nofollow",
} as const

export const ADMIN_SWAPS_MAX_QUERY_LENGTH = 120
const MS_PER_DAY = 86_400_000

export type RawSearchParams = Record<string, string | string[] | undefined>

function firstParam(value: string | string[] | undefined): string {
  if (Array.isArray(value)) return value[0] ?? ""
  return value ?? ""
}

function timestampMs(iso: string | null | undefined): number {
  if (!iso) return 0
  const parsed = Date.parse(iso)
  return Number.isFinite(parsed) ? parsed : 0
}

function computeWaitDays(createdAt: string, nowMs: number): number | null {
  const parsed = Date.parse(createdAt)
  if (!Number.isFinite(parsed)) return null
  return Math.max(0, Math.floor((nowMs - parsed) / MS_PER_DAY))
}

const FORMULA_TRIGGER_CHARS = new Set(["=", "+", "-", "@", "\t", "\r", "\n"])
const LEADING_IGNORABLE_CHAR = /[\p{Cc}\p{Cf}\s]/u

/**
 * Neutralizes spreadsheet formula triggers (`=`, `+`, `-`, `@`, `\t`, `\r`,
 * `\n`) even when preceded by whitespace, control (`\p{Cc}`), or invisible
 * format (`\p{Cf}`) characters.
 */
export function neutralizeSwapsCsvCell(value: string | null | undefined): string {
  if (!value) return ""
  for (const ch of value) {
    if (FORMULA_TRIGGER_CHARS.has(ch)) return `'${value}`
    if (LEADING_IGNORABLE_CHAR.test(ch)) continue
    return value
  }
  return value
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
export async function isSwapsFinanceStaffStrict(db: Db): Promise<boolean> {
  const { data, error } = await db.rpc("is_admin", { p_roles: [...FINANCE_ROLES] })
  if (error) throw error
  return data === true
}

// ---------------------------------------------------------------------------
// Account Swaps Workbench (`/admin/account-swaps`)
// ---------------------------------------------------------------------------

export const ADMIN_ACCOUNT_SWAPS_STATUS_FILTERS = [
  "all",
  "pending",
  "ready",
  "blocked",
  "approved",
  "rejected",
  "cancelled",
] as const
export type AdminAccountSwapsStatusFilter = (typeof ADMIN_ACCOUNT_SWAPS_STATUS_FILTERS)[number]

export const ADMIN_ACCOUNT_SWAPS_SORTS = ["oldest", "newest", "status"] as const
export type AdminAccountSwapsSort = (typeof ADMIN_ACCOUNT_SWAPS_SORTS)[number]

const SWAPS_STATUS_FILTER_SET: ReadonlySet<string> = new Set(ADMIN_ACCOUNT_SWAPS_STATUS_FILTERS)
const SWAPS_SORT_SET: ReadonlySet<string> = new Set(ADMIN_ACCOUNT_SWAPS_SORTS)

export const ADMIN_ACCOUNT_SWAPS_STATUS_FILTER_LABELS: Readonly<Record<AdminAccountSwapsStatusFilter, string>> = {
  all: "Tất cả",
  pending: SWAP_STATUS_LABELS.pending,
  ready: "Sẵn sàng duyệt",
  blocked: "Bị chặn duyệt",
  approved: SWAP_STATUS_LABELS.approved,
  rejected: SWAP_STATUS_LABELS.rejected,
  cancelled: SWAP_STATUS_LABELS.cancelled,
}

export const ADMIN_ACCOUNT_SWAPS_SORT_LABELS: Readonly<Record<AdminAccountSwapsSort, string>> = {
  oldest: "Cũ nhất trước (ưu tiên hàng đợi)",
  newest: "Mới nhất trước",
  status: "Theo trạng thái xử lý",
}

export interface AdminAccountSwapsFilters {
  status: AdminAccountSwapsStatusFilter
  q: string
  sort: AdminAccountSwapsSort
}

export const DEFAULT_ADMIN_ACCOUNT_SWAPS_FILTERS: Readonly<AdminAccountSwapsFilters> = {
  status: "all",
  q: "",
  sort: "oldest",
}

export interface AdminAccountSwapWorkbenchItem {
  swap: SwapForReview
  /** Transactions the old binding recorded, for a pending request; null for a decided one. */
  oldTransactions: number | null
  hasPaymentsDue: boolean
  blockReason: string | null
  own: boolean
  isPending: boolean
  isBlockedPending: boolean
  isReadyToApprove: boolean
  pendingWaitDays: number | null
  oldBankLabel: string
  newBankLabel: string
}

export interface AdminAccountSwapsSummary {
  totalCount: number
  pendingCount: number
  readyToApproveCount: number
  blockedPendingCount: number
  selfOwnedCount: number
  selfOwnedPendingCount: number
  oldestPendingWaitDays: number | null
  approvedCount: number
  rejectedCount: number
  cancelledCount: number
  decidedCount: number
}

export interface AdminAccountSwapsWorkbenchData {
  items: AdminAccountSwapWorkbenchItem[]
  summary: AdminAccountSwapsSummary
}

export function parseAdminAccountSwapsFilters(raw: RawSearchParams = {}): AdminAccountSwapsFilters {
  const rawStatus = firstParam(raw.status).trim().toLowerCase()
  const rawSort = firstParam(raw.sort).trim().toLowerCase()
  const rawQuery = firstParam(raw.q).trim().slice(0, ADMIN_SWAPS_MAX_QUERY_LENGTH)

  return {
    status: SWAPS_STATUS_FILTER_SET.has(rawStatus) ? (rawStatus as AdminAccountSwapsStatusFilter) : "all",
    q: rawQuery,
    sort: SWAPS_SORT_SET.has(rawSort) ? (rawSort as AdminAccountSwapsSort) : "oldest",
  }
}

export function hasActiveAdminAccountSwapsFilters(filters: AdminAccountSwapsFilters): boolean {
  return filters.status !== "all" || filters.q !== "" || filters.sort !== "oldest"
}

export function countActiveAdminAccountSwapsFilters(filters: AdminAccountSwapsFilters): number {
  let count = 0
  if (filters.status !== "all") count += 1
  if (filters.q !== "") count += 1
  if (filters.sort !== "oldest") count += 1
  return count
}

function buildAccountSwapsSearchParams(filters: Partial<AdminAccountSwapsFilters> = {}): URLSearchParams {
  const params = new URLSearchParams()
  const status = filters.status ?? "all"
  const q = (filters.q ?? "").trim().slice(0, ADMIN_SWAPS_MAX_QUERY_LENGTH)
  const sort = filters.sort ?? "oldest"

  if (status !== "all") params.set("status", status)
  if (q !== "") params.set("q", q)
  if (sort !== "oldest") params.set("sort", sort)
  return params
}

export function adminAccountSwapsHref(filters: Partial<AdminAccountSwapsFilters> = {}): string {
  const qs = buildAccountSwapsSearchParams(filters).toString()
  return qs ? `/admin/account-swaps?${qs}` : "/admin/account-swaps"
}

export function adminAccountSwapsExportHref(filters: Partial<AdminAccountSwapsFilters> = {}): string {
  const qs = buildAccountSwapsSearchParams(filters).toString()
  return qs ? `/admin/account-swaps/export?${qs}` : "/admin/account-swaps/export"
}

export function adminAccountSwapsExportFilename(filters: Partial<AdminAccountSwapsFilters> = {}): string {
  const parts = ["give-doi-tai-khoan-nhan"]
  if (filters.status && filters.status !== "all") parts.push(filters.status)
  if (filters.q && filters.q.trim() !== "") parts.push("tim-kiem")
  if (filters.sort && filters.sort !== "oldest") parts.push(filters.sort)
  return `${csvFilenameSlug(parts.join("-"), "give-doi-tai-khoan-nhan")}.csv`
}

export function buildAdminAccountSwapWorkbenchItem(
  swap: SwapForReview,
  oldTransactions: number | null,
  hasPaymentsDue: boolean,
  selfId: string,
  nowMs: number
): AdminAccountSwapWorkbenchItem {
  const isPending = swap.status === "pending"
  const own = swap.new_account?.owner_user_id === selfId || swap.old_binding?.account?.owner_user_id === selfId
  const blockReason =
    isPending && oldTransactions !== null ? approvalBlock(swap, oldTransactions, hasPaymentsDue) : null
  const isBlockedPending = isPending && Boolean(blockReason)
  const isReadyToApprove = isPending && !isBlockedPending && !own

  return {
    swap,
    oldTransactions,
    hasPaymentsDue,
    blockReason,
    own,
    isPending,
    isBlockedPending,
    isReadyToApprove,
    pendingWaitDays: isPending ? computeWaitDays(swap.created_at, nowMs) : null,
    oldBankLabel: swap.old_binding?.account ? bankLabel(swap.old_binding.account.bank_bin) : "—",
    newBankLabel: swap.new_account ? bankLabel(swap.new_account.bank_bin) : "—",
  }
}

export function computeAdminAccountSwapsSummary(
  items: readonly AdminAccountSwapWorkbenchItem[]
): AdminAccountSwapsSummary {
  let pendingCount = 0
  let readyToApproveCount = 0
  let blockedPendingCount = 0
  let selfOwnedCount = 0
  let selfOwnedPendingCount = 0
  let oldestPendingWaitDays: number | null = null
  let approvedCount = 0
  let rejectedCount = 0
  let cancelledCount = 0

  for (const item of items) {
    if (item.own) selfOwnedCount += 1

    switch (item.swap.status) {
      case "pending":
        pendingCount += 1
        if (item.own) selfOwnedPendingCount += 1
        if (item.isReadyToApprove) readyToApproveCount += 1
        if (item.isBlockedPending) blockedPendingCount += 1
        if (item.pendingWaitDays !== null) {
          oldestPendingWaitDays =
            oldestPendingWaitDays === null
              ? item.pendingWaitDays
              : Math.max(oldestPendingWaitDays, item.pendingWaitDays)
        }
        break
      case "approved":
        approvedCount += 1
        break
      case "rejected":
        rejectedCount += 1
        break
      case "cancelled":
        cancelledCount += 1
        break
    }
  }

  return {
    totalCount: items.length,
    pendingCount,
    readyToApproveCount,
    blockedPendingCount,
    selfOwnedCount,
    selfOwnedPendingCount,
    oldestPendingWaitDays,
    approvedCount,
    rejectedCount,
    cancelledCount,
    decidedCount: approvedCount + rejectedCount + cancelledCount,
  }
}

export function buildAdminAccountSwapsWorkbench(params: {
  pending: readonly SwapForReview[]
  decided: readonly SwapForReview[]
  transactionCounts: ReadonlyMap<string, number>
  dueCampaigns: ReadonlySet<string>
  selfId: string
  now?: Date
}): AdminAccountSwapsWorkbenchData {
  const nowMs = (params.now ?? new Date()).getTime()
  const seen = new Set<string>()
  const items: AdminAccountSwapWorkbenchItem[] = []

  for (const swap of params.pending) {
    if (seen.has(swap.id)) continue
    seen.add(swap.id)
    const oldTransactions = params.transactionCounts.get(swap.old_binding_id) ?? 0
    const hasPaymentsDue = Boolean(swap.campaign && params.dueCampaigns.has(swap.campaign.id))
    items.push(buildAdminAccountSwapWorkbenchItem(swap, oldTransactions, hasPaymentsDue, params.selfId, nowMs))
  }

  for (const swap of params.decided) {
    if (seen.has(swap.id)) continue
    seen.add(swap.id)
    items.push(buildAdminAccountSwapWorkbenchItem(swap, null, false, params.selfId, nowMs))
  }

  return {
    items,
    summary: computeAdminAccountSwapsSummary(items),
  }
}

/**
 * Loads account-swap governance workbench data under caller RLS (`dbAs`).
 * Reuses `listSwapsToReview`, `listDecidedSwaps`, `transactionCounts`, and
 * `campaignsWithPaymentsDue`.
 */
export async function fetchAdminAccountSwapsWorkbench(
  db: Db,
  selfId: string,
  options: { now?: Date } = {}
): Promise<AdminAccountSwapsWorkbenchData> {
  const [pending, decided] = await Promise.all([listSwapsToReview(db), listDecidedSwaps(db)])
  const succeededBackCampaigns = pending
    .map((s) => s.campaign)
    .filter((c): c is NonNullable<SwapForReview["campaign"]> =>
      Boolean(c && c.type === "back" && c.status === "succeeded")
    )
  const [counts, dueCampaigns] = await Promise.all([
    transactionCounts(
      db,
      pending.map((s) => s.old_binding_id)
    ),
    campaignsWithPaymentsDue(db, succeededBackCampaigns),
  ])

  return buildAdminAccountSwapsWorkbench({
    pending,
    decided,
    transactionCounts: counts,
    dueCampaigns,
    selfId,
    now: options.now,
  })
}

function matchesSwapStatusFilter(item: AdminAccountSwapWorkbenchItem, status: AdminAccountSwapsStatusFilter): boolean {
  switch (status) {
    case "all":
      return true
    case "pending":
      return item.isPending
    case "ready":
      return item.isReadyToApprove
    case "blocked":
      return item.isBlockedPending
    case "approved":
    case "rejected":
    case "cancelled":
      return item.swap.status === status
  }
}

function matchesSwapSearchQuery(item: AdminAccountSwapWorkbenchItem, query: string): boolean {
  const trimmed = query.trim()
  if (trimmed === "") return true

  const rawLower = trimmed.toLowerCase()
  const normalizedText = normalizePersonName(trimmed)
  const normalizedNumber = normalizeAccountNumber(trimmed)

  const { swap } = item
  const oldAcc = swap.old_binding?.account
  const newAcc = swap.new_account
  const oldBank = bankByBin(oldAcc?.bank_bin ?? null)
  const newBank = bankByBin(newAcc?.bank_bin ?? null)
  const organizer = newAcc?.organizer

  const rawHaystacks = [
    swap.id,
    swap.campaign_id,
    swap.campaign?.title,
    swap.campaign?.slug,
    organizer?.display_name,
    organizer?.legal_name,
    oldAcc?.bank_bin,
    oldBank?.shortName,
    oldBank?.name,
    oldAcc?.account_number,
    oldAcc?.account_name,
    newAcc?.bank_bin,
    newBank?.shortName,
    newBank?.name,
    newAcc?.account_number,
    newAcc?.account_name,
    swap.reason,
    swap.decision_note,
    swap.public_note,
  ]

  for (const field of rawHaystacks) {
    if (field && field.toLowerCase().includes(rawLower)) return true
  }

  if (normalizedNumber) {
    for (const num of [oldAcc?.account_number, newAcc?.account_number]) {
      if (num && normalizeAccountNumber(num).includes(normalizedNumber)) return true
    }
  }

  if (normalizedText) {
    const textHaystacks = [
      swap.campaign?.title,
      organizer?.display_name,
      organizer?.legal_name,
      oldBank?.shortName,
      oldBank?.name,
      oldAcc?.account_name,
      newBank?.shortName,
      newBank?.name,
      newAcc?.account_name,
      swap.reason,
      swap.decision_note,
      swap.public_note,
    ]
    for (const field of textHaystacks) {
      if (field && normalizePersonName(field).includes(normalizedText)) return true
    }
  }

  return false
}

function swapStatusSortRank(item: AdminAccountSwapWorkbenchItem): number {
  const status: SwapStatus = item.swap.status
  if (status === "pending") {
    if (item.isReadyToApprove) return 0
    if (item.isBlockedPending) return 1
    return 2
  }
  if (status === "approved") return 3
  if (status === "rejected") return 4
  return 5
}

export function filterAndSortAdminAccountSwaps(
  items: readonly AdminAccountSwapWorkbenchItem[],
  filters: AdminAccountSwapsFilters
): AdminAccountSwapWorkbenchItem[] {
  const filtered = items.filter(
    (item) => matchesSwapStatusFilter(item, filters.status) && matchesSwapSearchQuery(item, filters.q)
  )

  return [...filtered].sort((a, b) => {
    if (filters.sort === "status") {
      const rankDiff = swapStatusSortRank(a) - swapStatusSortRank(b)
      if (rankDiff !== 0) return rankDiff
      if (a.isPending && b.isPending) {
        const createdDiff = timestampMs(a.swap.created_at) - timestampMs(b.swap.created_at)
        if (createdDiff !== 0) return createdDiff
      } else {
        const decidedDiff =
          timestampMs(b.swap.decided_at ?? b.swap.created_at) - timestampMs(a.swap.decided_at ?? a.swap.created_at)
        if (decidedDiff !== 0) return decidedDiff
      }
      return a.swap.id.localeCompare(b.swap.id)
    }

    const aCreated = timestampMs(a.swap.created_at)
    const bCreated = timestampMs(b.swap.created_at)
    if (aCreated !== bCreated) {
      return filters.sort === "newest" ? bCreated - aCreated : aCreated - bCreated
    }
    return a.swap.id.localeCompare(b.swap.id)
  })
}

export const ADMIN_ACCOUNT_SWAPS_CSV_HEADERS = [
  "swap_id",
  "status",
  "readiness",
  "campaign_id",
  "campaign_title",
  "campaign_status",
  "campaign_type",
  "organizer_display_name",
  "organizer_legal_name",
  "old_bank",
  "old_account_number",
  "old_account_name",
  "old_binding_transactions",
  "new_bank",
  "new_account_number",
  "new_account_name",
  "reason",
  "approval_block",
  "self_owned_four_eyes",
  "created_at",
  "pending_wait_days",
  "decided_at",
  "decision_note",
  "public_note",
] as const

function swapReadinessLabel(item: AdminAccountSwapWorkbenchItem): string {
  if (!item.isPending) return item.swap.status
  if (item.own) return "self_owned_four_eyes"
  if (item.isBlockedPending) return "blocked"
  return "ready"
}

export function buildAdminAccountSwapsCsv(items: readonly AdminAccountSwapWorkbenchItem[]): string {
  const rows: CsvCell[][] = [
    [...ADMIN_ACCOUNT_SWAPS_CSV_HEADERS],
    ...items.map((item): CsvCell[] => {
      const { swap } = item
      const oldAcc = swap.old_binding?.account
      const newAcc = swap.new_account
      const organizer = newAcc?.organizer
      return [
        neutralizeSwapsCsvCell(swap.id),
        neutralizeSwapsCsvCell(swap.status),
        neutralizeSwapsCsvCell(swapReadinessLabel(item)),
        neutralizeSwapsCsvCell(swap.campaign_id),
        neutralizeSwapsCsvCell(swap.campaign?.title),
        neutralizeSwapsCsvCell(swap.campaign?.status),
        neutralizeSwapsCsvCell(swap.campaign?.type),
        neutralizeSwapsCsvCell(organizer?.display_name),
        neutralizeSwapsCsvCell(organizer?.legal_name),
        neutralizeSwapsCsvCell(oldAcc ? item.oldBankLabel : ""),
        neutralizeSwapsCsvCell(oldAcc?.account_number),
        neutralizeSwapsCsvCell(oldAcc?.account_name),
        item.oldTransactions === null ? "" : item.oldTransactions,
        neutralizeSwapsCsvCell(newAcc ? item.newBankLabel : ""),
        neutralizeSwapsCsvCell(newAcc?.account_number),
        neutralizeSwapsCsvCell(newAcc?.account_name),
        neutralizeSwapsCsvCell(swap.reason),
        neutralizeSwapsCsvCell(item.blockReason),
        item.own ? "true" : "false",
        neutralizeSwapsCsvCell(swap.created_at),
        item.pendingWaitDays === null ? "" : item.pendingWaitDays,
        neutralizeSwapsCsvCell(swap.decided_at),
        neutralizeSwapsCsvCell(swap.decision_note),
        neutralizeSwapsCsvCell(swap.public_note),
      ]
    }),
  ]

  return buildCsv(rows, { bom: true, newline: "\r\n" })
}

// ---------------------------------------------------------------------------
// Own Transfers Workbench (`/admin/own-transfers`)
// ---------------------------------------------------------------------------

export const ADMIN_OWN_TRANSFERS_STATE_FILTERS = ["all", "matchable", "waiting", "elsewhere"] as const
export type AdminOwnTransfersStateFilter = (typeof ADMIN_OWN_TRANSFERS_STATE_FILTERS)[number]

export const ADMIN_OWN_TRANSFERS_SORTS = ["oldest", "amount_desc", "legs_desc"] as const
export type AdminOwnTransfersSort = (typeof ADMIN_OWN_TRANSFERS_SORTS)[number]

const OWN_STATE_FILTER_SET: ReadonlySet<string> = new Set(ADMIN_OWN_TRANSFERS_STATE_FILTERS)
const OWN_SORT_SET: ReadonlySet<string> = new Set(ADMIN_OWN_TRANSFERS_SORTS)

export const ADMIN_OWN_TRANSFERS_STATE_FILTER_LABELS: Readonly<Record<AdminOwnTransfersStateFilter, string>> = {
  all: "Tất cả",
  matchable: "Có ứng viên đối chiếu",
  waiting: "Chờ sao kê tài khoản mới",
  elsewhere: "Cảnh báo chuyển ngoài TK mới",
}

export const ADMIN_OWN_TRANSFERS_SORT_LABELS: Readonly<Record<AdminOwnTransfersSort, string>> = {
  oldest: "Giao dịch cũ nhất trước",
  amount_desc: "Tổng số tiền mở cao nhất",
  legs_desc: "Nhiều khoản tiền ra nhất",
}

export interface AdminOwnTransfersFilters {
  state: AdminOwnTransfersStateFilter
  q: string
  sort: AdminOwnTransfersSort
}

export const DEFAULT_ADMIN_OWN_TRANSFERS_FILTERS: Readonly<AdminOwnTransfersFilters> = {
  state: "all",
  q: "",
  sort: "oldest",
}

export interface AdminOwnTransferOutLeg {
  out: TransferLeg
  candidates: TransferLeg[]
  isMatchable: boolean
  isWaitingStatement: boolean
  isSentElsewhere: boolean
}

export interface AdminOwnTransferSwapItem {
  swap: SwapTransfers
  own: boolean
  legs: AdminOwnTransferOutLeg[]
  openLegsCount: number
  openExposureVnd: number
  matchableLegsCount: number
  waitingLegsCount: number
  sentElsewhereLegsCount: number
  oldestOutBookedAt: string | null
  oldBankLabel: string
  newBankLabel: string
}

export interface AdminOwnTransfersSummary {
  swapsWithOpenCount: number
  openOutgoingLegsCount: number
  openExposureVnd: number
  matchableLegsCount: number
  waitingLegsCount: number
  sentElsewhereLegsCount: number
  selfOwnedSwapsCount: number
  markedPairsCount: number
  markedTotalVnd: number
}

export interface AdminOwnTransfersWorkbenchData {
  items: AdminOwnTransferSwapItem[]
  marked: OwnTransfer[]
  summary: AdminOwnTransfersSummary
}

export function parseAdminOwnTransfersFilters(raw: RawSearchParams = {}): AdminOwnTransfersFilters {
  const rawState = firstParam(raw.state).trim().toLowerCase()
  const rawSort = firstParam(raw.sort).trim().toLowerCase()
  const rawQuery = firstParam(raw.q).trim().slice(0, ADMIN_SWAPS_MAX_QUERY_LENGTH)

  return {
    state: OWN_STATE_FILTER_SET.has(rawState) ? (rawState as AdminOwnTransfersStateFilter) : "all",
    q: rawQuery,
    sort: OWN_SORT_SET.has(rawSort) ? (rawSort as AdminOwnTransfersSort) : "oldest",
  }
}

export function hasActiveAdminOwnTransfersFilters(filters: AdminOwnTransfersFilters): boolean {
  return filters.state !== "all" || filters.q !== "" || filters.sort !== "oldest"
}

export function countActiveAdminOwnTransfersFilters(filters: AdminOwnTransfersFilters): number {
  let count = 0
  if (filters.state !== "all") count += 1
  if (filters.q !== "") count += 1
  if (filters.sort !== "oldest") count += 1
  return count
}

function buildOwnTransfersSearchParams(filters: Partial<AdminOwnTransfersFilters> = {}): URLSearchParams {
  const params = new URLSearchParams()
  const state = filters.state ?? "all"
  const q = (filters.q ?? "").trim().slice(0, ADMIN_SWAPS_MAX_QUERY_LENGTH)
  const sort = filters.sort ?? "oldest"

  if (state !== "all") params.set("state", state)
  if (q !== "") params.set("q", q)
  if (sort !== "oldest") params.set("sort", sort)
  return params
}

export function adminOwnTransfersHref(filters: Partial<AdminOwnTransfersFilters> = {}): string {
  const qs = buildOwnTransfersSearchParams(filters).toString()
  return qs ? `/admin/own-transfers?${qs}` : "/admin/own-transfers"
}

export function adminOwnTransfersExportHref(filters: Partial<AdminOwnTransfersFilters> = {}): string {
  const qs = buildOwnTransfersSearchParams(filters).toString()
  return qs ? `/admin/own-transfers/export?${qs}` : "/admin/own-transfers/export"
}

export function adminOwnTransfersExportFilename(filters: Partial<AdminOwnTransfersFilters> = {}): string {
  const parts = ["give-chuyen-sang-tai-khoan-moi"]
  if (filters.state && filters.state !== "all") parts.push(filters.state)
  if (filters.q && filters.q.trim() !== "") parts.push("tim-kiem")
  if (filters.sort && filters.sort !== "oldest") parts.push(filters.sort)
  return `${csvFilenameSlug(parts.join("-"), "give-chuyen-sang-tai-khoan-moi")}.csv`
}

function summarizeSwapLegs(
  swap: SwapTransfers,
  own: boolean,
  legs: AdminOwnTransferOutLeg[]
): AdminOwnTransferSwapItem {
  let openExposureVnd = 0
  let matchableLegsCount = 0
  let waitingLegsCount = 0
  let sentElsewhereLegsCount = 0
  let oldestOutBookedAt: string | null = null
  let oldestMs = Number.POSITIVE_INFINITY

  for (const leg of legs) {
    openExposureVnd += leg.out.amount
    if (leg.isMatchable) matchableLegsCount += 1
    if (leg.isWaitingStatement) waitingLegsCount += 1
    if (leg.isSentElsewhere) sentElsewhereLegsCount += 1
    const bookedMs = timestampMs(leg.out.booked_at)
    if (bookedMs > 0 && bookedMs < oldestMs) {
      oldestMs = bookedMs
      oldestOutBookedAt = leg.out.booked_at
    }
  }

  return {
    swap,
    own,
    legs,
    openLegsCount: legs.length,
    openExposureVnd,
    matchableLegsCount,
    waitingLegsCount,
    sentElsewhereLegsCount,
    oldestOutBookedAt: oldestOutBookedAt ?? swap.decided_at,
    oldBankLabel: swap.old_account ? bankLabel(swap.old_account.bank_bin) : "—",
    newBankLabel: swap.new_account ? bankLabel(swap.new_account.bank_bin) : "—",
  }
}

export function buildAdminOwnTransferSwapItem(swap: SwapTransfers, selfId: string): AdminOwnTransferSwapItem {
  const own = swap.new_account?.owner_user_id === selfId || swap.old_account?.owner_user_id === selfId
  const legs: AdminOwnTransferOutLeg[] = swap.outs.map((out) => {
    const candidates = pairCandidates(out, swap.ins)
    const isMatchable = candidates.length > 0
    return {
      out,
      candidates,
      isMatchable,
      isWaitingStatement: !isMatchable,
      isSentElsewhere: sentElsewhere(out.counterparty_account_masked, swap.target_account_numbers),
    }
  })

  return summarizeSwapLegs(swap, own, legs)
}

export function computeAdminOwnTransfersSummary(
  items: readonly AdminOwnTransferSwapItem[],
  marked: readonly OwnTransfer[]
): AdminOwnTransfersSummary {
  let openOutgoingLegsCount = 0
  let openExposureVnd = 0
  let matchableLegsCount = 0
  let waitingLegsCount = 0
  let sentElsewhereLegsCount = 0
  let selfOwnedSwapsCount = 0

  for (const item of items) {
    openOutgoingLegsCount += item.openLegsCount
    openExposureVnd += item.openExposureVnd
    matchableLegsCount += item.matchableLegsCount
    waitingLegsCount += item.waitingLegsCount
    sentElsewhereLegsCount += item.sentElsewhereLegsCount
    if (item.own) selfOwnedSwapsCount += 1
  }

  let markedTotalVnd = 0
  for (const pair of marked) {
    if (pair.out_tx) markedTotalVnd += pair.out_tx.amount
  }

  return {
    swapsWithOpenCount: items.length,
    openOutgoingLegsCount,
    openExposureVnd,
    matchableLegsCount,
    waitingLegsCount,
    sentElsewhereLegsCount,
    selfOwnedSwapsCount,
    markedPairsCount: marked.length,
    markedTotalVnd,
  }
}

export function buildAdminOwnTransfersWorkbench(params: {
  swaps: readonly SwapTransfers[]
  marked: readonly OwnTransfer[]
  selfId: string
}): AdminOwnTransfersWorkbenchData {
  const items = params.swaps.map((swap) => buildAdminOwnTransferSwapItem(swap, params.selfId))
  const summary = computeAdminOwnTransfersSummary(items, params.marked)
  return {
    items,
    marked: [...params.marked],
    summary,
  }
}

/**
 * Loads own-transfer reconciliation workbench data under caller RLS (`dbAs`).
 * Reuses `listSwapTransfers` and `listOwnTransfers`.
 */
export async function fetchAdminOwnTransfersWorkbench(db: Db, selfId: string): Promise<AdminOwnTransfersWorkbenchData> {
  const [swaps, marked] = await Promise.all([listSwapTransfers(db), listOwnTransfers(db)])
  return buildAdminOwnTransfersWorkbench({ swaps, marked, selfId })
}

function matchesLegStateFilter(leg: AdminOwnTransferOutLeg, state: AdminOwnTransfersStateFilter): boolean {
  switch (state) {
    case "all":
      return true
    case "matchable":
      return leg.isMatchable
    case "waiting":
      return leg.isWaitingStatement
    case "elsewhere":
      return leg.isSentElsewhere
  }
}

function matchesOwnSwapHeaderQuery(item: AdminOwnTransferSwapItem, query: string): boolean {
  const rawLower = query.toLowerCase()
  const normalizedText = normalizePersonName(query)
  const normalizedNumber = normalizeAccountNumber(query)

  const { swap } = item
  const oldAcc = swap.old_account
  const newAcc = swap.new_account
  const oldBank = bankByBin(oldAcc?.bank_bin ?? null)
  const newBank = bankByBin(newAcc?.bank_bin ?? null)

  const rawHaystacks = [
    swap.swap_id,
    swap.campaign_id,
    swap.campaign?.title,
    swap.campaign?.slug,
    oldAcc?.bank_bin,
    oldBank?.shortName,
    oldBank?.name,
    oldAcc?.account_number,
    oldAcc?.account_name,
    newAcc?.bank_bin,
    newBank?.shortName,
    newBank?.name,
    newAcc?.account_number,
    newAcc?.account_name,
  ]

  for (const field of rawHaystacks) {
    if (field && field.toLowerCase().includes(rawLower)) return true
  }

  if (normalizedNumber) {
    for (const num of [oldAcc?.account_number, newAcc?.account_number]) {
      if (num && normalizeAccountNumber(num).includes(normalizedNumber)) return true
    }
  }

  if (normalizedText) {
    const textHaystacks = [
      swap.campaign?.title,
      oldBank?.shortName,
      oldBank?.name,
      oldAcc?.account_name,
      newBank?.shortName,
      newBank?.name,
      newAcc?.account_name,
    ]
    for (const field of textHaystacks) {
      if (field && normalizePersonName(field).includes(normalizedText)) return true
    }
  }

  return false
}

function matchesOwnLegQuery(leg: AdminOwnTransferOutLeg, query: string): boolean {
  const rawLower = query.toLowerCase()
  const normalizedText = normalizePersonName(query)
  const normalizedNumber = normalizeAccountNumber(query)
  const { out } = leg

  const rawHaystacks = [
    out.id,
    out.counterparty_name,
    out.counterparty_account_masked,
    out.description,
    String(out.amount),
  ]

  for (const field of rawHaystacks) {
    if (field && field.toLowerCase().includes(rawLower)) return true
  }

  if (normalizedNumber && out.counterparty_account_masked) {
    if (normalizeAccountNumber(out.counterparty_account_masked).includes(normalizedNumber)) return true
  }

  if (normalizedText) {
    for (const field of [out.counterparty_name, out.description]) {
      if (field && normalizePersonName(field).includes(normalizedText)) return true
    }
  }

  return false
}

export function filterAndSortAdminOwnTransfers(
  items: readonly AdminOwnTransferSwapItem[],
  filters: AdminOwnTransfersFilters
): AdminOwnTransferSwapItem[] {
  const trimmedQuery = filters.q.trim()
  const filtered: AdminOwnTransferSwapItem[] = []

  for (const item of items) {
    const stateLegs = item.legs.filter((leg) => matchesLegStateFilter(leg, filters.state))
    if (stateLegs.length === 0) continue

    let matchedLegs = stateLegs
    if (trimmedQuery !== "" && !matchesOwnSwapHeaderQuery(item, trimmedQuery)) {
      matchedLegs = stateLegs.filter((leg) => matchesOwnLegQuery(leg, trimmedQuery))
    }
    if (matchedLegs.length === 0) continue

    filtered.push(matchedLegs.length === item.legs.length ? item : summarizeSwapLegs(item.swap, item.own, matchedLegs))
  }

  return filtered.sort((a, b) => {
    if (filters.sort === "amount_desc") {
      if (b.openExposureVnd !== a.openExposureVnd) return b.openExposureVnd - a.openExposureVnd
      const oldestDiff = timestampMs(a.oldestOutBookedAt) - timestampMs(b.oldestOutBookedAt)
      if (oldestDiff !== 0) return oldestDiff
      return a.swap.swap_id.localeCompare(b.swap.swap_id)
    }

    if (filters.sort === "legs_desc") {
      if (b.openLegsCount !== a.openLegsCount) return b.openLegsCount - a.openLegsCount
      if (b.openExposureVnd !== a.openExposureVnd) return b.openExposureVnd - a.openExposureVnd
      return a.swap.swap_id.localeCompare(b.swap.swap_id)
    }

    const oldestDiff = timestampMs(a.oldestOutBookedAt) - timestampMs(b.oldestOutBookedAt)
    if (oldestDiff !== 0) return oldestDiff
    return a.swap.swap_id.localeCompare(b.swap.swap_id)
  })
}

export function filterMarkedOwnTransfers(pairs: readonly OwnTransfer[], query: string): OwnTransfer[] {
  const trimmed = query.trim()
  if (trimmed === "") return [...pairs]

  const rawLower = trimmed.toLowerCase()
  const normalizedText = normalizePersonName(trimmed)

  return pairs.filter((pair) => {
    const rawHaystacks = [
      pair.id,
      pair.campaign_id,
      pair.campaign?.title,
      pair.campaign?.slug,
      pair.reason,
      pair.out_tx ? String(pair.out_tx.amount) : null,
    ]
    for (const field of rawHaystacks) {
      if (field && field.toLowerCase().includes(rawLower)) return true
    }
    if (normalizedText) {
      for (const field of [pair.campaign?.title, pair.reason]) {
        if (field && normalizePersonName(field).includes(normalizedText)) return true
      }
    }
    return false
  })
}

export const ADMIN_OWN_TRANSFERS_CSV_HEADERS = [
  "swap_id",
  "campaign_id",
  "campaign_title",
  "campaign_status",
  "swap_decided_at",
  "old_bank",
  "old_account_number",
  "new_bank",
  "new_account_number",
  "out_tx_id",
  "out_booked_at",
  "out_amount_vnd",
  "out_asset",
  "out_counterparty_name",
  "out_counterparty_account_masked",
  "out_description",
  "candidate_count",
  "leg_state",
  "sent_elsewhere",
  "self_owned_four_eyes",
] as const

export function buildAdminOwnTransfersCsv(items: readonly AdminOwnTransferSwapItem[]): string {
  const rows: CsvCell[][] = [[...ADMIN_OWN_TRANSFERS_CSV_HEADERS]]

  for (const item of items) {
    const { swap } = item
    for (const leg of item.legs) {
      const { out } = leg
      rows.push([
        neutralizeSwapsCsvCell(swap.swap_id),
        neutralizeSwapsCsvCell(swap.campaign_id),
        neutralizeSwapsCsvCell(swap.campaign?.title),
        neutralizeSwapsCsvCell(swap.campaign?.status),
        neutralizeSwapsCsvCell(swap.decided_at),
        neutralizeSwapsCsvCell(swap.old_account ? item.oldBankLabel : ""),
        neutralizeSwapsCsvCell(swap.old_account?.account_number),
        neutralizeSwapsCsvCell(swap.new_account ? item.newBankLabel : ""),
        neutralizeSwapsCsvCell(swap.new_account?.account_number),
        neutralizeSwapsCsvCell(out.id),
        neutralizeSwapsCsvCell(out.booked_at),
        out.amount,
        neutralizeSwapsCsvCell(out.asset),
        neutralizeSwapsCsvCell(out.counterparty_name),
        neutralizeSwapsCsvCell(out.counterparty_account_masked),
        neutralizeSwapsCsvCell(out.description),
        leg.candidates.length,
        leg.isMatchable ? "matchable" : "waiting",
        leg.isSentElsewhere ? "true" : "false",
        item.own ? "true" : "false",
      ])
    }
  }

  return buildCsv(rows, { bom: true, newline: "\r\n" })
}
