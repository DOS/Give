import type { Db } from "./campaigns"
import { buildCsv, csvFilenameSlug, type CsvCell } from "./csv"
import { isUuid } from "./ids"
import type { ReceivingAccount } from "./receiving-accounts"
import {
  accountLabel,
  listBatches,
  type AmbiguousReason,
  type Resolution,
  type RowStatus,
  type StatementBatch,
  type StatementRowView,
  type UploadAccount,
} from "./statement-import"

/**
 * Organizer Bank Statement Import Hub 2.0, Batch Row Inspector, and Zero-PII
 * Audit CSV helpers (DOS/Give#431).
 *
 * Security, privacy, and money invariants:
 * - Reads exclusively through the caller-authenticated `dbAs(session.accessToken)`
 *   client under RLS with explicit column lists (zero `*`, zero `dbService()`).
 * - Explicit authorization helper (`canAccessStatementBatch`) enforces
 *   `account.owner_user_id === session.user.id || isStaff(db, FINANCE_ROLES)` so
 *   unauthorized callers receive `404` (never `403` leaking batch existence).
 * - Zero-PII Audit CSV loader selects ONLY `row_no, booked_at, direction, amount,
 *   asset, status, bank_transaction_id, created_at` at the SQL layer — strictly
 *   omitting `description`, `counterparty_name`, `counterparty_account_masked`,
 *   `provider_tx_id`, and `resolution_note`.
 * - Bounded deterministic pagination: 50 rows/page (`PGRST103`-safe) on the
 *   batch inspector UI, and keyset pagination on `row_no` capped at 5,000 rows
 *   with exact 1-row keyset lookahead truncation detection on the CSV export.
 * - Fails closed on database errors (never fabricates zero KPI totals).
 */

export const STATEMENT_HUB_BATCH_LIMIT = 50
export const STATEMENT_BATCH_PAGE_SIZE = 50
export const STATEMENT_BATCH_MAX_PAGE = 1_000
export const STATEMENT_BATCH_SCAN_PAGE_SIZE = 1_000
export const STATEMENT_BATCH_EXPORT_MAX_ROWS = 5_000

export const FRESHNESS_FRESH_DAYS = 7
export const FRESHNESS_AGING_DAYS = 30

// ---------------------------------------------------------------------------
// Hub Filters (/quan-ly/sao-ke)
// ---------------------------------------------------------------------------

export const BATCH_STATE_FILTERS = ["all", "waiting", "imported", "processing"] as const
export type BatchStateFilter = (typeof BATCH_STATE_FILTERS)[number]

export const BATCH_STATE_LABELS: Record<BatchStateFilter, string> = {
  all: "Tất cả",
  waiting: "Chờ nhân viên tài chính",
  imported: "Đã nhập",
  processing: "Đang xử lý",
}

export interface StatementHubFilters {
  account: string | null
  state: BatchStateFilter
}

function firstParam(value: string | string[] | undefined): string {
  return (Array.isArray(value) ? value[0] : value)?.trim() ?? ""
}

function isBatchStateFilter(value: string): value is BatchStateFilter {
  return (BATCH_STATE_FILTERS as readonly string[]).includes(value)
}

/** Validates and normalizes `/quan-ly/sao-ke` query params against strict allowlists. */
export function parseStatementHubFilters(params: Record<string, string | string[] | undefined>): StatementHubFilters {
  const rawAccount = firstParam(params.account)
  const rawState = firstParam(params.state)

  return {
    account: isUuid(rawAccount) ? rawAccount.toLowerCase() : null,
    state: isBatchStateFilter(rawState) ? rawState : "all",
  }
}

export function hasActiveStatementHubFilters(filters: StatementHubFilters): boolean {
  return filters.account !== null || filters.state !== "all"
}

export function countActiveStatementHubFilters(filters: StatementHubFilters): number {
  let count = 0
  if (filters.account !== null) count += 1
  if (filters.state !== "all") count += 1
  return count
}

/** Builds a canonical `/quan-ly/sao-ke` URL, omitting default/empty params cleanly. */
export function statementHubHref(filters: Partial<StatementHubFilters> = {}): string {
  const params = new URLSearchParams()
  if (filters.account && isUuid(filters.account)) {
    params.set("account", filters.account.toLowerCase())
  }
  if (filters.state && isBatchStateFilter(filters.state) && filters.state !== "all") {
    params.set("state", filters.state)
  }
  const query = params.toString()
  return `/quan-ly/sao-ke${query ? `?${query}` : ""}`
}

export function classifyBatchState(
  batch: Pick<StatementBatch, "imported_at">,
  waitingCount: number
): Exclude<BatchStateFilter, "all"> {
  if (waitingCount > 0) return "waiting"
  return batch.imported_at ? "imported" : "processing"
}

export function filterStatementBatches(
  batches: readonly StatementBatch[],
  waitingCounts: ReadonlyMap<string, number>,
  filters: StatementHubFilters
): StatementBatch[] {
  return batches.filter((batch) => {
    if (filters.account !== null && batch.receiving_account_id.toLowerCase() !== filters.account) {
      return false
    }
    if (filters.state !== "all") {
      const state = classifyBatchState(batch, waitingCounts.get(batch.id) ?? 0)
      if (state !== filters.state) return false
    }
    return true
  })
}

// ---------------------------------------------------------------------------
// Account Statement Freshness Strip (/quan-ly/sao-ke)
// ---------------------------------------------------------------------------

export type AccountFreshnessStatus = "fresh" | "aging" | "stale" | "never" | "outside_window"

export const ACCOUNT_FRESHNESS_LABELS: Record<AccountFreshnessStatus, string> = {
  fresh: "Mới cập nhật",
  aging: "Cần tải sớm",
  stale: "Quá 30 ngày",
  never: "Chưa tải sao kê",
  outside_window: "Ngoài 50 lần gần nhất",
}

export interface AccountFreshnessItem {
  accountId: string
  label: string
  isOwn: boolean
  batchCount: number
  lastStagedAt: string | null
  lastPeriodTo: string | null
  waitingRowCount: number | null
  daysSinceLastUpload: number | null
  freshness: AccountFreshnessStatus
}

export interface StatementHubFreshnessSummary {
  items: AccountFreshnessItem[]
  verifiedAccountCount: number
  staleOrNeverCount: number
  outsideWindowCount: number
  totalWaitingRows: number
  isWindowCapped: boolean
  windowLimit: number
}

const DAY_MS = 86_400_000

function safeTimestampMs(iso: string | null | undefined): number | null {
  if (!iso) return null
  const ms = Date.parse(iso)
  return Number.isFinite(ms) ? ms : null
}

function classifyFreshness(daysSinceLastUpload: number | null): AccountFreshnessStatus {
  if (daysSinceLastUpload === null) return "never"
  if (daysSinceLastUpload <= FRESHNESS_FRESH_DAYS) return "fresh"
  if (daysSinceLastUpload <= FRESHNESS_AGING_DAYS) return "aging"
  return "stale"
}

/**
 * Computes per-verified-account statement freshness from verified upload accounts,
 * the global recent batch window (independent of `?account=`), and waiting-row counts.
 *
 * When `isWindowCapped` is true (the recent batch window hit `windowLimit`),
 * accounts absent from that window are marked `"outside_window"` with
 * `waitingRowCount: null` instead of falsely claiming `"never"` / `0` rows.
 */
export function computeAccountFreshness({
  accounts,
  batches,
  waitingCounts,
  viewerId,
  isWindowCapped = false,
  windowLimit = STATEMENT_HUB_BATCH_LIMIT,
  now = new Date(),
}: {
  accounts: readonly UploadAccount[]
  batches: readonly StatementBatch[]
  waitingCounts: ReadonlyMap<string, number>
  viewerId: string
  isWindowCapped?: boolean
  windowLimit?: number
  now?: Date
}): StatementHubFreshnessSummary {
  const verifiedAccounts = accounts.filter((account) => account.verification_status === "verified")
  const nowMs = now.getTime()

  const statsByAccount = new Map<
    string,
    {
      batchCount: number
      lastStagedAt: string | null
      lastStagedMs: number | null
      lastPeriodTo: string | null
      lastPeriodToMs: number | null
      waitingRowCount: number
    }
  >()

  for (const batch of batches) {
    const key = batch.receiving_account_id
    const current = statsByAccount.get(key) ?? {
      batchCount: 0,
      lastStagedAt: null,
      lastStagedMs: null,
      lastPeriodTo: null,
      lastPeriodToMs: null,
      waitingRowCount: 0,
    }
    current.batchCount += 1
    current.waitingRowCount += Math.max(0, waitingCounts.get(batch.id) ?? 0)

    const stagedMs = safeTimestampMs(batch.staged_at)
    if (stagedMs !== null && (current.lastStagedMs === null || stagedMs > current.lastStagedMs)) {
      current.lastStagedMs = stagedMs
      current.lastStagedAt = batch.staged_at
    }

    const periodMs = safeTimestampMs(batch.period_to)
    if (periodMs !== null && (current.lastPeriodToMs === null || periodMs > current.lastPeriodToMs)) {
      current.lastPeriodToMs = periodMs
      current.lastPeriodTo = batch.period_to
    }

    statsByAccount.set(key, current)
  }

  let staleOrNeverCount = 0
  let outsideWindowCount = 0
  let totalWaitingRows = 0

  const items: AccountFreshnessItem[] = verifiedAccounts.map((account) => {
    const stats = statsByAccount.get(account.id)
    if (!stats && isWindowCapped) {
      outsideWindowCount += 1
      return {
        accountId: account.id,
        label: accountLabel(account),
        isOwn: account.owner_user_id === viewerId,
        batchCount: 0,
        lastStagedAt: null,
        lastPeriodTo: null,
        waitingRowCount: null,
        daysSinceLastUpload: null,
        freshness: "outside_window",
      }
    }

    const lastStagedMs = stats?.lastStagedMs ?? null
    const daysSinceLastUpload =
      lastStagedMs !== null && Number.isFinite(nowMs) ? Math.max(0, Math.floor((nowMs - lastStagedMs) / DAY_MS)) : null
    const freshness = classifyFreshness(daysSinceLastUpload)
    const waitingRowCount = stats?.waitingRowCount ?? 0

    if (freshness === "stale" || freshness === "never") staleOrNeverCount += 1
    totalWaitingRows += waitingRowCount

    return {
      accountId: account.id,
      label: accountLabel(account),
      isOwn: account.owner_user_id === viewerId,
      batchCount: stats?.batchCount ?? 0,
      lastStagedAt: stats?.lastStagedAt ?? null,
      lastPeriodTo: stats?.lastPeriodTo ?? null,
      waitingRowCount,
      daysSinceLastUpload,
      freshness,
    }
  })

  return {
    items,
    verifiedAccountCount: verifiedAccounts.length,
    staleOrNeverCount,
    outsideWindowCount,
    totalWaitingRows,
    isWindowCapped,
    windowLimit,
  }
}

// ---------------------------------------------------------------------------
// Batch Authorization & Inspector Filters (/quan-ly/sao-ke/[batchId])
// ---------------------------------------------------------------------------

/**
 * Explicit defense-in-depth authorization check for batch detail and export:
 * only the receiving account's owner or finance/admin staff may access a batch.
 * Callers returning `false` must respond with `404` (never `403`).
 */
export function canAccessStatementBatch(
  account: Pick<ReceivingAccount, "owner_user_id"> | null,
  userId: string,
  staff: boolean
): boolean {
  if (staff) return true
  return account !== null && account.owner_user_id === userId
}

export const BATCH_ROW_STATUS_FILTERS = [
  "all",
  "imported",
  "ambiguous",
  "duplicate",
  "not_a_transaction",
  "ready",
] as const
export type BatchRowStatusFilter = (typeof BATCH_ROW_STATUS_FILTERS)[number]

export const BATCH_ROW_DIRECTION_FILTERS = ["all", "in", "out"] as const
export type BatchRowDirectionFilter = (typeof BATCH_ROW_DIRECTION_FILTERS)[number]

export const BATCH_ROW_DIRECTION_LABELS: Record<BatchRowDirectionFilter, string> = {
  all: "Tất cả chiều",
  in: "Tiền vào",
  out: "Tiền ra",
}

export interface BatchInspectorFilters {
  status: BatchRowStatusFilter
  direction: BatchRowDirectionFilter
  page: number
}

function isBatchRowStatusFilter(value: string): value is BatchRowStatusFilter {
  return (BATCH_ROW_STATUS_FILTERS as readonly string[]).includes(value)
}

function isBatchRowDirectionFilter(value: string): value is BatchRowDirectionFilter {
  return (BATCH_ROW_DIRECTION_FILTERS as readonly string[]).includes(value)
}

function parsePageParam(raw: string): number {
  if (!/^\d+$/.test(raw)) return 1
  const n = Number(raw)
  if (!Number.isSafeInteger(n) || n < 1) return 1
  return Math.min(n, STATEMENT_BATCH_MAX_PAGE)
}

/** Validates and normalizes `/quan-ly/sao-ke/[batchId]` query params against allowlists. */
export function parseBatchInspectorFilters(
  params: Record<string, string | string[] | undefined>
): BatchInspectorFilters {
  const rawStatus = firstParam(params.status)
  const rawDirection = firstParam(params.direction)
  const rawPage = firstParam(params.page)

  return {
    status: isBatchRowStatusFilter(rawStatus) ? rawStatus : "all",
    direction: isBatchRowDirectionFilter(rawDirection) ? rawDirection : "all",
    page: parsePageParam(rawPage),
  }
}

export function hasActiveBatchRowFilters(filters: Pick<BatchInspectorFilters, "status" | "direction">): boolean {
  return filters.status !== "all" || filters.direction !== "all"
}

export function countActiveBatchRowFilters(filters: Pick<BatchInspectorFilters, "status" | "direction">): number {
  let count = 0
  if (filters.status !== "all") count += 1
  if (filters.direction !== "all") count += 1
  return count
}

function buildBatchFilterQuery(
  filters: Partial<BatchInspectorFilters>,
  { includePage = true }: { includePage?: boolean } = {}
): URLSearchParams {
  const params = new URLSearchParams()
  if (filters.status && isBatchRowStatusFilter(filters.status) && filters.status !== "all") {
    params.set("status", filters.status)
  }
  if (filters.direction && isBatchRowDirectionFilter(filters.direction) && filters.direction !== "all") {
    params.set("direction", filters.direction)
  }
  if (includePage && typeof filters.page === "number" && Number.isSafeInteger(filters.page) && filters.page > 1) {
    params.set("page", String(Math.min(filters.page, STATEMENT_BATCH_MAX_PAGE)))
  }
  return params
}

/** Builds a canonical `/quan-ly/sao-ke/[batchId]` URL, omitting default params cleanly. */
export function batchInspectorHref(batchId: string, filters: Partial<BatchInspectorFilters> = {}): string {
  const query = buildBatchFilterQuery(filters, { includePage: true }).toString()
  return `/quan-ly/sao-ke/${batchId}${query ? `?${query}` : ""}`
}

/** Builds a `/quan-ly/sao-ke/[batchId]/export` URL preserving structured status/direction filters. */
export function batchExportHref(
  batchId: string,
  filters: Partial<Pick<BatchInspectorFilters, "status" | "direction">> = {}
): string {
  const query = buildBatchFilterQuery(filters, { includePage: false }).toString()
  return `/quan-ly/sao-ke/${batchId}/export${query ? `?${query}` : ""}`
}

/** Safe ASCII `Content-Disposition` filename restricted to `[a-z0-9-]`. */
export function batchExportFilename(
  batch: Pick<StatementBatch, "batch_no" | "id">,
  filters: Partial<Pick<BatchInspectorFilters, "status" | "direction">> = {}
): string {
  const batchPart = Number.isSafeInteger(batch.batch_no) && batch.batch_no > 0 ? `lan-${batch.batch_no}` : batch.id
  const parts = ["sao-ke-kiem-toan", batchPart]
  if (filters.status && isBatchRowStatusFilter(filters.status) && filters.status !== "all") {
    parts.push(filters.status.replace(/_/g, "-"))
  }
  if (filters.direction && isBatchRowDirectionFilter(filters.direction) && filters.direction !== "all") {
    parts.push(filters.direction)
  }
  return `${csvFilenameSlug(parts.join("-"), "sao-ke-kiem-toan")}.csv`
}

// ---------------------------------------------------------------------------
// Batch VND In/Out & Outcome KPIs
// ---------------------------------------------------------------------------

export interface BatchKpiRowSample {
  row_no: number
  direction: "in" | "out"
  amount: number
  asset: string
  status: RowStatus
}

export interface BatchKpiSummary {
  totalRows: number
  inCount: number
  inAmountVnd: number
  outCount: number
  outAmountVnd: number
  netAmountVnd: number
  importedCount: number
  importedInVnd: number
  importedOutVnd: number
  ambiguousCount: number
  ambiguousAmountVnd: number
  duplicateCount: number
  notATransactionCount: number
  readyCount: number
  statusCounts: Record<RowStatus, number>
  isTruncated: boolean
}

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

/** Pure computation of Batch VND In/Out & Outcome KPIs from row samples. */
export function computeBatchKpis(
  rows: readonly BatchKpiRowSample[],
  { isTruncated = false }: { isTruncated?: boolean } = {}
): BatchKpiSummary {
  const statusCounts: Record<RowStatus, number> = {
    imported: 0,
    ambiguous: 0,
    duplicate: 0,
    not_a_transaction: 0,
    ready: 0,
  }

  let inCount = 0
  let inAmountVnd = 0
  let outCount = 0
  let outAmountVnd = 0
  let importedInVnd = 0
  let importedOutVnd = 0
  let ambiguousAmountVnd = 0

  for (const row of rows) {
    const vnd = isVndAsset(row.asset) ? safeNonNegativeAmount(row.amount) : 0
    if (Object.hasOwn(statusCounts, row.status)) {
      statusCounts[row.status] += 1
    }

    if (row.direction === "in") {
      inCount += 1
      inAmountVnd += vnd
      if (row.status === "imported") importedInVnd += vnd
    } else if (row.direction === "out") {
      outCount += 1
      outAmountVnd += vnd
      if (row.status === "imported") importedOutVnd += vnd
    }

    if (row.status === "ambiguous") {
      ambiguousAmountVnd += vnd
    }
  }

  return {
    totalRows: rows.length,
    inCount,
    inAmountVnd,
    outCount,
    outAmountVnd,
    netAmountVnd: inAmountVnd - outAmountVnd,
    importedCount: statusCounts.imported,
    importedInVnd,
    importedOutVnd,
    ambiguousCount: statusCounts.ambiguous,
    ambiguousAmountVnd,
    duplicateCount: statusCounts.duplicate,
    notATransactionCount: statusCounts.not_a_transaction,
    readyCount: statusCounts.ready,
    statusCounts,
    isTruncated,
  }
}

// ---------------------------------------------------------------------------
// Bounded Deterministic Loaders (caller-scoped dbAs only)
// ---------------------------------------------------------------------------

/** Explicit minimal columns for batch KPI aggregation (zero PII). */
const KPI_ROW_COLUMNS = "row_no, direction, amount, asset, status"

/** Explicit UI columns for the 50-row/page inspector table. */
const INSPECTOR_ROW_COLUMNS =
  "id, import_batch_id, row_no, booked_at, booked_date_only, direction, amount, description, counterparty_name, " +
  "counterparty_account_masked, balance_after, provider_tx_id, status, ambiguous_reason, bank_transaction_id, " +
  "duplicate_of_row_id, candidate_row_id, resolution, resolved_at, resolution_note"

/**
 * Strict Zero-PII column projection for `GET /quan-ly/sao-ke/[batchId]/export`.
 * Selects ONLY `row_no, booked_at, direction, amount, asset, status,
 * bank_transaction_id, created_at` — strictly omitting `description`,
 * `counterparty_name`, `counterparty_account_masked`, `provider_tx_id`, and
 * `resolution_note` at the SQL layer.
 */
export const EXPORT_AUDIT_ROW_COLUMNS =
  "row_no, booked_at, direction, amount, asset, status, bank_transaction_id, created_at"

export interface StatementAuditExportRow {
  row_no: number
  booked_at: string
  direction: "in" | "out"
  amount: number
  asset: string
  status: RowStatus
  bank_transaction_id: string | null
  created_at: string
}

export interface BatchRowsPageResult {
  rows: StatementRowView[]
  total: number
  page: number
  pageSize: number
  totalPages: number
  isOutOfRange: boolean
}

function toStatementRowView(raw: StatementRowView): StatementRowView {
  return {
    ...raw,
    row_no: Number(raw.row_no),
    amount: safeNonNegativeAmount(raw.amount),
    balance_after: raw.balance_after === null ? null : Number(raw.balance_after),
    status: raw.status as RowStatus,
    ambiguous_reason: raw.ambiguous_reason as AmbiguousReason | null,
    resolution: raw.resolution as Resolution | null,
  }
}

export interface HubBatchesResult {
  /** Global recent batch window (always independent of `?account=`). */
  recentBatches: StatementBatch[]
  /** Merged batches for table rendering (includes account-scoped history when filtered). */
  batches: StatementBatch[]
  /** True when `recentBatches` hit `windowLimit`, so older batches may exist outside the window. */
  isWindowCapped: boolean
  windowLimit: number
}

/**
 * Loads recent batches for `/quan-ly/sao-ke` (caller-scoped `dbAs`), keeping the
 * global `recentBatches` window independent of `?account=` so account freshness
 * stays stable while still loading full account history when filtered.
 */
export async function listHubBatches(
  db: Db,
  { limit = STATEMENT_HUB_BATCH_LIMIT, accountId = null }: { limit?: number; accountId?: string | null } = {}
): Promise<HubBatchesResult> {
  const cap = normalizePositiveInt(limit, STATEMENT_HUB_BATCH_LIMIT, 200)
  if (!accountId || !isUuid(accountId)) {
    const recentBatches = await listBatches(db, cap)
    return {
      recentBatches,
      batches: recentBatches,
      isWindowCapped: recentBatches.length >= cap,
      windowLimit: cap,
    }
  }

  const columns =
    "id, batch_no, receiving_account_id, parser, period_from, period_to, row_count, staged_at, imported_at"
  const [recentBatches, accountRes] = await Promise.all([
    listBatches(db, cap),
    db
      .from("statement_import_batches")
      .select(columns)
      .eq("receiving_account_id", accountId)
      .order("batch_no", { ascending: false })
      .limit(cap),
  ])
  if (accountRes.error) throw accountRes.error

  const merged = new Map<string, StatementBatch>()
  for (const batch of [...recentBatches, ...((accountRes.data ?? []) as StatementBatch[])]) {
    if (!merged.has(batch.id)) merged.set(batch.id, batch)
  }
  return {
    recentBatches,
    batches: [...merged.values()].sort((a, b) => b.batch_no - a.batch_no),
    isWindowCapped: recentBatches.length >= cap,
    windowLimit: cap,
  }
}

/**
 * Loads lightweight KPI samples across the entire batch (`PGRST103`-safe,
 * deduped by `row_no`, bounded at 5,000 rows). Fails closed on DB errors.
 */
export async function loadBatchKpiSummary(
  db: Db,
  batchId: string,
  options: { pageSize?: number; maxRows?: number } = {}
): Promise<BatchKpiSummary> {
  const pageSize = normalizePositiveInt(
    options.pageSize,
    STATEMENT_BATCH_SCAN_PAGE_SIZE,
    STATEMENT_BATCH_SCAN_PAGE_SIZE
  )
  const maxRows = normalizePositiveInt(options.maxRows, STATEMENT_BATCH_EXPORT_MAX_ROWS)

  const samples: BatchKpiRowSample[] = []
  const seenRowNos = new Set<number>()
  let hitCap = false
  let overflowed = false

  for (let from = 0; from < maxRows; from += pageSize) {
    const to = Math.min(from + pageSize, maxRows) - 1
    const expected = to - from + 1
    const { data, error } = await db
      .from("statement_import_rows")
      .select(KPI_ROW_COLUMNS)
      .eq("import_batch_id", batchId)
      .order("row_no", { ascending: true })
      .range(from, to)

    if (error?.code === "PGRST103") {
      hitCap = false
      break
    }
    if (error) throw error

    const page = (data ?? []) as unknown as BatchKpiRowSample[]
    for (const row of page) {
      const rowNo = Number(row.row_no)
      if (!Number.isSafeInteger(rowNo) || seenRowNos.has(rowNo)) continue
      if (samples.length >= maxRows) {
        overflowed = true
        break
      }
      seenRowNos.add(rowNo)
      samples.push({
        row_no: rowNo,
        direction: row.direction,
        amount: safeNonNegativeAmount(row.amount),
        asset: typeof row.asset === "string" && row.asset.trim() !== "" ? row.asset : "VND",
        status: row.status,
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
      .from("statement_import_rows")
      .select("row_no")
      .eq("import_batch_id", batchId)
      .order("row_no", { ascending: true })
      .range(maxRows, maxRows)

    if (error && error.code !== "PGRST103") throw error
    isTruncated = !error && Array.isArray(data) && data.length > 0
  }

  return computeBatchKpis(samples, { isTruncated })
}

/**
 * Loads one 50-row page of `/quan-ly/sao-ke/[batchId]` rows with server-side
 * `status` / `direction` filtering and graceful `PGRST103` handling when a
 * requested `?page=` falls past the end of the result set.
 */
export async function listBatchRowsPage(
  db: Db,
  batchId: string,
  filters: BatchInspectorFilters,
  { pageSize = STATEMENT_BATCH_PAGE_SIZE }: { pageSize?: number } = {}
): Promise<BatchRowsPageResult> {
  const safePageSize = normalizePositiveInt(pageSize, STATEMENT_BATCH_PAGE_SIZE, 200)
  const page = Math.max(1, Math.min(Math.trunc(filters.page), STATEMENT_BATCH_MAX_PAGE))
  const from = (page - 1) * safePageSize
  const to = from + safePageSize - 1

  let dataQuery = db
    .from("statement_import_rows")
    .select(INSPECTOR_ROW_COLUMNS, { count: "exact" })
    .eq("import_batch_id", batchId)
  if (filters.status !== "all") dataQuery = dataQuery.eq("status", filters.status)
  if (filters.direction !== "all") dataQuery = dataQuery.eq("direction", filters.direction)

  const { data, error, count } = await dataQuery.order("row_no", { ascending: true }).range(from, to)

  if (error?.code === "PGRST103") {
    let countQuery = db
      .from("statement_import_rows")
      .select("id", { count: "exact", head: true })
      .eq("import_batch_id", batchId)
    if (filters.status !== "all") countQuery = countQuery.eq("status", filters.status)
    if (filters.direction !== "all") countQuery = countQuery.eq("direction", filters.direction)
    const countRes = await countQuery
    if (countRes.error) throw countRes.error
    const total = countRes.count ?? 0
    const totalPages = total === 0 ? 1 : Math.ceil(total / safePageSize)
    return {
      rows: [],
      total,
      page,
      pageSize: safePageSize,
      totalPages,
      isOutOfRange: page > 1 && total > 0,
    }
  }
  if (error) throw error

  const rows = ((data ?? []) as unknown as StatementRowView[]).map(toStatementRowView)
  const total = count ?? rows.length
  const totalPages = total === 0 ? 1 : Math.ceil(total / safePageSize)
  const isOutOfRange = page > 1 && rows.length === 0 && total > 0

  return {
    rows,
    total,
    page,
    pageSize: safePageSize,
    totalPages,
    isOutOfRange,
  }
}

// ---------------------------------------------------------------------------
// Zero-PII Audit CSV Loader & Serializer
// ---------------------------------------------------------------------------

export const STATEMENT_BATCH_AUDIT_CSV_HEADERS = [
  "row_number",
  "booked_at",
  "direction",
  "amount",
  "currency",
  "status",
  "bank_transaction_id",
  "created_at",
] as const

export interface PaginatedAuditExportResult {
  rows: StatementAuditExportRow[]
  isTruncated: boolean
}

/**
 * Deterministically keyset-paginates zero-PII audit rows of one batch on the
 * unique, immutable, strictly ascending `row_no` column (`gt("row_no", lastRowNo)`),
 * up to `maxRows` (default 5,000) with a 1-row keyset lookahead so `isTruncated`
 * is exact (`true` iff > `maxRows` rows match). Using keyset pagination avoids
 * offset drift if a row's status changes mid-export and avoids `PGRST103`.
 */
export async function listBatchAuditExportRows(
  db: Db,
  batchId: string,
  filters: Pick<BatchInspectorFilters, "status" | "direction"> = { status: "all", direction: "all" },
  options: { pageSize?: number; maxRows?: number } = {}
): Promise<PaginatedAuditExportResult> {
  const pageSize = normalizePositiveInt(
    options.pageSize,
    STATEMENT_BATCH_SCAN_PAGE_SIZE,
    STATEMENT_BATCH_SCAN_PAGE_SIZE
  )
  const maxRows = normalizePositiveInt(options.maxRows, STATEMENT_BATCH_EXPORT_MAX_ROWS)

  const rows: StatementAuditExportRow[] = []
  const seenRowNos = new Set<number>()
  let lastRowNo: number | null = null
  let hitCap = false
  let overflowed = false

  while (rows.length < maxRows) {
    const remaining = maxRows - rows.length
    const fetchSize = Math.min(pageSize, remaining)

    let pageQuery = db.from("statement_import_rows").select(EXPORT_AUDIT_ROW_COLUMNS).eq("import_batch_id", batchId)
    if (filters.status !== "all") pageQuery = pageQuery.eq("status", filters.status)
    if (filters.direction !== "all") pageQuery = pageQuery.eq("direction", filters.direction)
    if (lastRowNo !== null) pageQuery = pageQuery.gt("row_no", lastRowNo)

    const { data, error } = await pageQuery.order("row_no", { ascending: true }).limit(fetchSize)
    if (error) throw error

    const page = (data ?? []) as unknown as StatementAuditExportRow[]
    if (page.length === 0) {
      hitCap = false
      break
    }

    let pageMaxRowNo: number | null = null
    for (const raw of page) {
      const rowNo = Number(raw.row_no)
      if (!Number.isSafeInteger(rowNo)) continue
      if (pageMaxRowNo === null || rowNo > pageMaxRowNo) {
        pageMaxRowNo = rowNo
      }
      if (seenRowNos.has(rowNo)) continue
      if (rows.length >= maxRows) {
        overflowed = true
        break
      }
      seenRowNos.add(rowNo)
      rows.push({
        row_no: rowNo,
        booked_at: typeof raw.booked_at === "string" ? raw.booked_at : "",
        direction: raw.direction === "out" ? "out" : "in",
        amount: safeNonNegativeAmount(raw.amount),
        asset: typeof raw.asset === "string" && raw.asset.trim() !== "" ? raw.asset.trim().toUpperCase() : "VND",
        status: raw.status,
        bank_transaction_id: typeof raw.bank_transaction_id === "string" ? raw.bank_transaction_id : null,
        created_at: typeof raw.created_at === "string" ? raw.created_at : "",
      })
    }

    if (pageMaxRowNo === null || (lastRowNo !== null && pageMaxRowNo <= lastRowNo)) {
      hitCap = rows.length >= maxRows
      break
    }
    lastRowNo = pageMaxRowNo

    if (overflowed) {
      hitCap = true
      break
    }
    if (page.length < fetchSize) {
      hitCap = false
      break
    }
    if (rows.length >= maxRows) {
      hitCap = true
      break
    }
  }

  let isTruncated = overflowed
  if (hitCap && !isTruncated && lastRowNo !== null) {
    let lookaheadQuery = db
      .from("statement_import_rows")
      .select("row_no")
      .eq("import_batch_id", batchId)
      .gt("row_no", lastRowNo)
    if (filters.status !== "all") lookaheadQuery = lookaheadQuery.eq("status", filters.status)
    if (filters.direction !== "all") lookaheadQuery = lookaheadQuery.eq("direction", filters.direction)

    const { data, error } = await lookaheadQuery.order("row_no", { ascending: true }).limit(1)
    if (error) throw error
    isTruncated = Array.isArray(data) && data.length > 0
  }

  return { rows, isTruncated }
}

/** Serializes zero-PII audit rows into a UTF-8 BOM, RFC-4180, DDE-safe CSV string. */
export function buildStatementBatchAuditCsv(rows: readonly StatementAuditExportRow[]): string {
  const csvRows: CsvCell[][] = [
    [...STATEMENT_BATCH_AUDIT_CSV_HEADERS],
    ...rows.map((row): CsvCell[] => [
      row.row_no,
      row.booked_at,
      row.direction,
      safeNonNegativeAmount(row.amount),
      row.asset || "VND",
      row.status,
      row.bank_transaction_id ?? "",
      row.created_at,
    ]),
  ]
  return buildCsv(csvRows)
}
