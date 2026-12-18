import "server-only"

import type { Db } from "@/lib/campaigns"

import { resolveTingeeBankBin, type TingeeLinkMode } from "./banks"
import {
  MAX_TINGEE_PAGE_SIZE,
  MAX_TINGEE_PAGING_WINDOW_MS,
  TingeeApiError,
  type TingeeApiTransactionRecord,
  type TingeeClient,
  type TingeeVaAccountRecord,
} from "./client"
import {
  normalizeAccountToken,
  normalizeTingeeApiTransaction,
  TingeeNormalizeError,
  type NormalizedTingeeTx,
} from "./normalize"
import {
  recordTingeeReconcileAlert,
  recordTingeeTransaction,
  TingeeRpcError,
  type RecordTingeeReconcileAlertInput,
  type TingeeLink,
  type TingeeLinkStatus,
  type TingeeReconcileDbAlertCode,
} from "./rpc"
import { VN_UTC_OFFSET_MS } from "./signature"

/**
 * Daily Tingee reconciliation engine (DOS/Give#29, docs/research/tingee.md §8.6).
 *
 * Sweeps every active `give.tingee_links` row:
 * 1. Validates link merchant/shop IDs fail-closed and checks link health via
 *    `POST /v1/get-va-paging` to flag inactive/locked/missing links or lapsed-plan
 *    API errors for finance/admin staff.
 * 2. Computes a rolling lookback window with a 2-day overlap (default 24h + 2d = 3d,
 *    or explicit backfill `lookbackDays` / `lastReconcileAt` clamped to 30 days)
 *    and slices it into `<= 10-day` windows paged at `MAX_TINGEE_PAGE_SIZE` (100)
 *    until Tingee's `totalCount` is exhausted.
 * 3. Enforces zero-custody refusals (`cashFlowSource === "card"` and non-VND rows
 *    are refused and alerted with zero RPC/ledger writes) and exact merchant/bank/
 *    account binding checks.
 * 4. Skips redundant RPCs for transactions already recorded under `(account, 'tingee', txId)`
 *    and calls `give.record_tingee_transaction(..., p_via = 'reconcile')` atomically
 *    for new or cross-channel rows (`recorded`, `duplicate`, `paired_existing`,
 *    `conflict_for_staff`, `ambiguous_for_staff`).
 * 5. Prevents starvation across invocations via deterministic daily link rotation
 *    and resumable `startFromLinkId` cursors when the shared deadline aborts.
 * 6. Reports truthful completion (`ok`), per-account & per-Vietnam-day discrepancies,
 *    and accurate `auto_reference` match rates with zero PII, secrets, or raw accounts.
 */

export const RECONCILE_DEFAULT_LOOKBACK_MS = 24 * 60 * 60 * 1_000
export const RECONCILE_OVERLAP_MS = 2 * 24 * 60 * 60 * 1_000
export const RECONCILE_AUTO_BACKFILL_MAX_MS = MAX_TINGEE_PAGING_WINDOW_MS
export const RECONCILE_MAX_LOOKBACK_MS = 30 * 24 * 60 * 60 * 1_000
export const RECONCILE_MAX_PAGES_PER_WINDOW = 50
export const RECONCILE_DEFAULT_CONCURRENCY = 4
export const RECONCILE_ALERT_PERSIST_TIMEOUT_MS = 7_000
export const MISSING_IN_TINGEE_EDGE_TOLERANCE_MS = 10 * 60 * 1_000
export const RECONCILE_MAX_PERSISTED_ALERTS_PER_RUN = 100

const ACTIVE_LINK_PAGE_SIZE = 200
const DB_PAGE_SIZE = 500
const DB_IN_BATCH_SIZE = 200
const DAY_MS = 24 * 60 * 60 * 1_000
const GOLDEN_RATIO_CONJUGATE = 0.6180339887498949
const PIVOTED_CURSOR_RE = /^([^\s:]+):([^\s:]+)$/

const ACTIVE_TINGEE_LINK_COLUMNS =
  "id, receiving_account_id, tingee_merchant_id, tingee_shop_id, merchant_account_number_id, bank_bin, account_number, va_account_number, link_mode, notifies_debit, status"

const LAPSED_PLAN_CODE_RE =
  /^(?:402|403|EXPIRED|SUBSCRIPTION|PLAN|QUOTA|PACKAGE|LICENSE|UNPAID|LOCKED|SUSPENDED|FORBIDDEN|PLAN_EXPIRED|SUBSCRIPTION_EXPIRED)$/i

export interface ReconcileWindow {
  startTime: Date
  endTime: Date
}

export type TingeeLinkHealth = "active" | "inactive" | "lock" | "missing" | "unknown" | "error"

export type TingeeReconcileAlertCode =
  | "invalid_link_config"
  | "ambiguous_link"
  | "inactive_link"
  | "lapsed_plan_suspected"
  | "tingee_api_error"
  | "card_payment_refused"
  | "unsupported_cash_flow_source"
  | "non_vnd_refused"
  | "account_mismatch"
  | "normalize_failed"
  | "reconcile_conflict_for_staff"
  | "reconcile_ambiguous_for_staff"
  | "reconcile_page_limit_reached"
  | "reconcile_incomplete_paging"
  | "reconcile_deadline_exceeded"
  | "give_tx_missing_in_tingee"
  | "rpc_error"

export interface TingeeReconcileAlert {
  code: TingeeReconcileAlertCode
  severity: "warning" | "error"
  linkId: string
  receivingAccountId: string
  bankBin: string
  transactionId?: string
  tingeeStatus?: string
  tingeeCode?: string
  httpStatus?: number
  reason?: string
  cashFlowSource?: string | null
  currency?: string | null
  existingBankTransactionId?: string | null
  candidateCount?: number | null
  missingCount?: number
  skippedCount?: number
  day?: string
}

export interface TingeeDailyDiscrepancy {
  /** Vietnam calendar date (UTC+7) in `YYYY-MM-DD`. */
  day: string
  /** Tingee bank-transfer rows in this day that were not in Give's Tingee ledger prior to this run. */
  missingInGiveBeforeRun: number
  /** Give Tingee-sourced rows in this day that did not appear in Tingee's API response. */
  missingInTingee: number
}

export interface TingeeAccountReconcileReport {
  linkId: string
  receivingAccountId: string
  bankBin: string
  linkHealth: TingeeLinkHealth
  windowStart: string
  windowEnd: string
  windowsFetched: number
  truncated: boolean
  incomplete: boolean
  fetchedCount: number
  recordedCount: number
  duplicateCount: number
  pairedExistingCount: number
  conflictCount: number
  ambiguousCount: number
  cardRefusedCount: number
  nonVndRefusedCount: number
  rejectedCount: number
  autoMatchedCount: number
  manualMatchedCount: number
  matchedCount: number
  unmatchedCount: number
  autoMatchRate: number | null
  missingInGiveBeforeRun: number
  missingInTingee: number
  dailyDiscrepancies: TingeeDailyDiscrepancy[]
  error?: string
}

export interface TingeeReconcileSummary {
  ok: boolean
  ranAt: string
  accountsScanned: number
  accountsFailed: number
  accountsSkipped: number
  nextCursor: string | null
  fetchedCount: number
  recordedCount: number
  duplicateCount: number
  pairedExistingCount: number
  conflictCount: number
  ambiguousCount: number
  cardRefusedCount: number
  nonVndRefusedCount: number
  rejectedCount: number
  inactiveLinksDetected: number
  lapsedPlanErrors: number
  missingInGiveBeforeRun: number
  missingInTingee: number
  autoMatchedCount: number
  manualMatchedCount: number
  matchedCount: number
  unmatchedCount: number
  autoMatchRate: number | null
  alertsPersisted: number
  alertsAlreadyDismissed: number
  alertsSuppressedByWebhook: number
  alertsPersistenceFailed: number
  alertsDroppedByCap: number
  accounts: TingeeAccountReconcileReport[]
  alerts: TingeeReconcileAlert[]
}

export interface ReconcileTingeeAccountsOptions {
  client: TingeeClient
  now?: Date
  signal?: AbortSignal
  /** Dedicated abort signal for the post-sweep alert flush (defaults to a fresh 7s timeout independent of `signal`). */
  alertPersistSignal?: AbortSignal
  /** Explicit checkpoint override (for callers/backfills tracking a completion watermark). */
  lastReconcileAt?: Date | null
  /** Explicit lookback window in whole days (1..30) before applying the 2-day overlap clamp. */
  lookbackDays?: number
  /** Inclusive link ID cursor to resume an unfinished batch without rotation. */
  startFromLinkId?: string | null
  /** Deterministically rotate link order daily when not resuming from a cursor (default true). */
  rotateDaily?: boolean
  /** Max active links reconciled concurrently within one run (default 4, clamped 1..10). */
  concurrency?: number
  defaultLookbackMs?: number
  overlapMs?: number
  maxLookbackMs?: number
  maxPagesPerWindow?: number
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

function optIdString(value: unknown): string | null {
  if (typeof value === "string" && value.trim() !== "") return value.trim()
  if (typeof value === "number" && Number.isFinite(value)) return String(value)
  return null
}

function parseStrictPositiveInt(raw: string): number | null {
  const trimmed = raw.trim()
  if (!/^[1-9]\d*$/.test(trimmed)) return null
  const parsed = Number(trimmed)
  return Number.isSafeInteger(parsed) ? parsed : null
}

function parseTingeeLinkRow(raw: unknown): TingeeLink | null {
  if (!isPlainRecord(raw)) return null
  const id = typeof raw.id === "string" ? raw.id.trim() : ""
  const receivingAccountId = typeof raw.receiving_account_id === "string" ? raw.receiving_account_id.trim() : ""
  const bankBin = typeof raw.bank_bin === "string" ? raw.bank_bin.trim() : ""
  const accountNumber = normalizeAccountToken(typeof raw.account_number === "string" ? raw.account_number : null) ?? ""
  const vaAccountNumber =
    normalizeAccountToken(typeof raw.va_account_number === "string" ? raw.va_account_number : null) ?? accountNumber
  const linkMode: TingeeLinkMode | null =
    raw.link_mode === "real_account" || raw.link_mode === "va" ? raw.link_mode : null
  const status: TingeeLinkStatus | null =
    raw.status === "pending" || raw.status === "active" || raw.status === "unlinked" || raw.status === "failed"
      ? raw.status
      : null
  if (!id || !receivingAccountId || !bankBin || !accountNumber || !vaAccountNumber || !linkMode || !status) {
    return null
  }
  return {
    id,
    receivingAccountId,
    tingeeMerchantId: optIdString(raw.tingee_merchant_id),
    tingeeShopId: optIdString(raw.tingee_shop_id),
    merchantAccountNumberId: optIdString(raw.merchant_account_number_id),
    bankBin,
    accountNumber,
    vaAccountNumber,
    linkMode,
    notifiesDebit: raw.notifies_debit === true,
    status,
  }
}

/** Formats an instant as a Vietnam (Asia/Ho_Chi_Minh, UTC+7) `YYYY-MM-DD` calendar day. */
export function vietnamCalendarDay(date: Date): string {
  const vn = new Date(date.getTime() + VN_UTC_OFFSET_MS)
  const y = String(vn.getUTCFullYear()).padStart(4, "0")
  const m = String(vn.getUTCMonth() + 1).padStart(2, "0")
  const d = String(vn.getUTCDate()).padStart(2, "0")
  return `${y}-${m}-${d}`
}

/**
 * Computes the inclusive start of the reconcile lookback window:
 * `max(anchor - overlapMs, now - maxLookbackMs)` where `anchor` is
 * `min(lastReconcileAt, now - defaultLookbackMs)` when `lastReconcileAt` is valid
 * and `<= now`, or `now - defaultLookbackMs` otherwise. This guarantees at least
 * `defaultLookbackMs + overlapMs` (3 days by default) during normal operation while
 * automatically expanding up to `maxLookbackMs` (30 days) after multi-day outages.
 */
export function computeReconcileSince(
  now: Date,
  lastReconcileAt: Date | null,
  options?: {
    defaultLookbackMs?: number
    overlapMs?: number
    maxLookbackMs?: number
  }
): Date {
  const nowMs = now.getTime()
  const defaultLookbackMs = options?.defaultLookbackMs ?? RECONCILE_DEFAULT_LOOKBACK_MS
  const overlapMs = options?.overlapMs ?? RECONCILE_OVERLAP_MS
  const maxLookbackMs = options?.maxLookbackMs ?? RECONCILE_MAX_LOOKBACK_MS

  const defaultAnchorMs = nowMs - defaultLookbackMs
  const lastMs = lastReconcileAt ? lastReconcileAt.getTime() : Number.NaN
  const anchorMs = Number.isFinite(lastMs) && lastMs <= nowMs ? Math.min(lastMs, defaultAnchorMs) : defaultAnchorMs
  const rawSinceMs = anchorMs - overlapMs
  const minAllowedMs = nowMs - maxLookbackMs
  return new Date(Math.min(nowMs, Math.max(rawSinceMs, minAllowedMs)))
}

/**
 * Slices `[since, until]` into contiguous chunks of at most `maxWindowMs`
 * (defaulting to Tingee's 10-day `MAX_TINGEE_PAGING_WINDOW_MS` ceiling).
 */
export function sliceReconcileWindows(
  since: Date,
  until: Date,
  maxWindowMs: number = MAX_TINGEE_PAGING_WINDOW_MS
): ReconcileWindow[] {
  const startMs = since.getTime()
  const endMs = until.getTime()
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs < startMs || maxWindowMs <= 0) {
    return []
  }
  if (startMs === endMs) {
    return [{ startTime: new Date(startMs), endTime: new Date(endMs) }]
  }
  const windows: ReconcileWindow[] = []
  let cursor = startMs
  while (cursor < endMs) {
    const next = Math.min(cursor + maxWindowMs, endMs)
    windows.push({ startTime: new Date(cursor), endTime: new Date(next) })
    cursor = next
  }
  return windows
}

/** Detects Tingee API errors indicative of a lapsed plan, unpaid subscription, or revoked API tier. */
export function isLapsedPlanOrSubscriptionError(error: unknown): boolean {
  if (!(error instanceof TingeeApiError)) return false
  const httpStatus = error.options?.httpStatus
  if (httpStatus === 402 || httpStatus === 403) return true
  const tingeeCode = error.options?.tingeeCode
  if (tingeeCode && LAPSED_PLAN_CODE_RE.test(tingeeCode)) return true
  return false
}

function parseReconcileCursor(raw: string | null | undefined): { pivotLinkId: string | null; linkId: string } | null {
  const trimmed = raw?.trim() ?? ""
  if (trimmed === "") return null
  const pivotedMatch = PIVOTED_CURSOR_RE.exec(trimmed)
  if (pivotedMatch) {
    return { pivotLinkId: pivotedMatch[1], linkId: pivotedMatch[2] }
  }
  return { pivotLinkId: null, linkId: trimmed }
}

interface PivotedLinkSegments {
  segmentA: TingeeLink[]
  segmentB: TingeeLink[]
}

function orderByPivot(sorted: readonly TingeeLink[], pivotLinkId: string): PivotedLinkSegments {
  const segmentA: TingeeLink[] = []
  const segmentB: TingeeLink[] = []
  for (const link of sorted) {
    if (link.id.localeCompare(pivotLinkId) >= 0) {
      segmentA.push(link)
    } else {
      segmentB.push(link)
    }
  }
  return { segmentA, segmentB }
}

/**
 * Orders active links for fair sweeping:
 * - When resuming from a pivoted cursor (`<pivotLinkId>:<resumeLinkId>`), rebuilds
 *   the exact wrap partition (`id >= pivot` then `id < pivot`) independent of whether
 *   active links were added or removed between runs, and slices from `<resumeLinkId>`
 *   so wrapped links are never skipped.
 * - When resuming from a plain `<linkId>` cursor, starts at `id >= cursor` in
 *   ascending order.
 * - Otherwise, rotates the starting index by the Vietnam calendar day so no link at
 *   the end of UUID order can be permanently starved across runs.
 */
export function orderLinksForSweep(
  links: readonly TingeeLink[],
  now: Date,
  options?: { startFromLinkId?: string | null; rotateDaily?: boolean }
): TingeeLink[] {
  if (links.length === 0) return []
  const sorted = [...links].sort((a, b) => a.id.localeCompare(b.id))
  const parsedCursor = parseReconcileCursor(options?.startFromLinkId)
  if (parsedCursor) {
    if (parsedCursor.pivotLinkId) {
      const { segmentA, segmentB } = orderByPivot(sorted, parsedCursor.pivotLinkId)
      if (parsedCursor.linkId.localeCompare(parsedCursor.pivotLinkId) >= 0) {
        return [...segmentA.filter((link) => link.id.localeCompare(parsedCursor.linkId) >= 0), ...segmentB]
      }
      return segmentB.filter((link) => link.id.localeCompare(parsedCursor.linkId) >= 0)
    }
    return sorted.filter((link) => link.id.localeCompare(parsedCursor.linkId) >= 0)
  }
  if (options?.rotateDaily === false || sorted.length <= 1) {
    return sorted
  }
  const vnDayIndex = Math.floor((now.getTime() + VN_UTC_OFFSET_MS) / DAY_MS)
  // Low-discrepancy golden-ratio rotation guarantees that even if a 50s run only finishes
  // K of N links, every link's max revisit gap is O(N/K) instead of N - K days.
  const frac = (((vnDayIndex * GOLDEN_RATIO_CONJUGATE) % 1) + 1) % 1
  const offset =
    sorted.length <= 3
      ? ((vnDayIndex % sorted.length) + sorted.length) % sorted.length
      : Math.floor(frac * sorted.length)
  return offset === 0 ? sorted : [...sorted.slice(offset), ...sorted.slice(0, offset)]
}

/**
 * Reads all active `give.tingee_links` rows using explicit column projection
 * (never selects `*`, never reads `give.tingee_credentials`).
 */
export async function listActiveTingeeLinks(db: Db, signal?: AbortSignal): Promise<TingeeLink[]> {
  const links: TingeeLink[] = []
  let offset = 0
  while (true) {
    let query = db
      .from("tingee_links")
      .select(ACTIVE_TINGEE_LINK_COLUMNS)
      .eq("status", "active")
      .order("id", { ascending: true })
      .range(offset, offset + ACTIVE_LINK_PAGE_SIZE - 1)
    if (signal) query = query.abortSignal(signal)
    const { data, error } = await query
    if (error) {
      throw new TingeeRpcError("TINGEE_DB_READ_ACTIVE_LINKS_FAILED", true)
    }
    const rows = Array.isArray(data) ? data : []
    for (const item of rows) {
      const link = parseTingeeLinkRow(item)
      if (!link) throw new TingeeRpcError("TINGEE_DB_LINK_MALFORMED", true)
      links.push(link)
    }
    if (rows.length < ACTIVE_LINK_PAGE_SIZE) break
    offset += rows.length
  }
  return links
}

interface ExistingGiveTingeeSnapshot {
  /** Existing Tingee `source_record_id` -> metadata in `[since, until]`. */
  sourceRecords: Map<string, { bankTransactionId: string; day: string; bookedAtMs: number; matchesLink: boolean }>
  /** Incoming Tingee-sourced `bank_transactions.id` already in Give prior to this run. */
  incomingTxIds: Set<string>
  /** Subset of `incomingTxIds` matched automatically (`matched_by = 'auto_reference'`). */
  autoMatchedIncomingTxIds: Set<string>
  /** Subset of `incomingTxIds` matched manually (`matched_by = 'manual'`). */
  manualMatchedIncomingTxIds: Set<string>
}

function doesRawBelongToLink(raw: unknown, link: TingeeLink): boolean {
  if (!isPlainRecord(raw)) return true
  // `normalizeTingeeApiTransaction` stores `{ api: {...} }` or `{ api: {...}, webhook: {...} }`.
  const payload = isPlainRecord(raw.api) ? raw.api : isPlainRecord(raw.webhook) ? raw.webhook : raw
  const rawMerchant = optIdString(payload.merchantId)
  if (link.tingeeMerchantId && rawMerchant !== null && rawMerchant !== link.tingeeMerchantId) {
    return false
  }
  const rawVa = normalizeAccountToken(typeof payload.vaAccountNumber === "string" ? payload.vaAccountNumber : null)
  const rawAcct = normalizeAccountToken(typeof payload.accountNumber === "string" ? payload.accountNumber : null)
  if (link.linkMode === "va") {
    if (rawVa !== null && rawVa !== link.vaAccountNumber) return false
    if (rawAcct !== null && rawAcct !== link.accountNumber) return false
    return true
  }
  if (rawAcct !== null && rawAcct !== link.accountNumber) return false
  if (rawVa !== null && rawVa !== link.vaAccountNumber && rawVa !== link.accountNumber) return false
  return true
}

function linkRoutingKey(link: TingeeLink): string {
  const targetAccount = link.linkMode === "va" ? link.vaAccountNumber : link.accountNumber
  return `${link.bankBin}:${targetAccount}`
}

function findAmbiguousLinkIds(links: readonly TingeeLink[]): Set<string> {
  const groups = new Map<string, string[]>()
  for (const link of links) {
    const key = linkRoutingKey(link)
    const ids = groups.get(key)
    if (ids) {
      ids.push(link.id)
    } else {
      groups.set(key, [link.id])
    }
  }
  const ambiguous = new Set<string>()
  for (const ids of groups.values()) {
    if (ids.length > 1) {
      for (const id of ids) ambiguous.add(id)
    }
  }
  return ambiguous
}

async function getLastTingeeActivityAt(db: Db, receivingAccountId: string, signal?: AbortSignal): Promise<Date | null> {
  let query = db
    .from("bank_transaction_sources")
    .select("created_at")
    .eq("receiving_account_id", receivingAccountId)
    .eq("source", "tingee")
    .order("created_at", { ascending: false })
    .limit(1)
  if (signal) query = query.abortSignal(signal)
  const { data, error } = await query.maybeSingle()
  if (error) {
    throw new TingeeRpcError("TINGEE_DB_READ_LAST_ACTIVITY_FAILED", true)
  }
  if (!isPlainRecord(data) || typeof data.created_at !== "string") return null
  const parsed = new Date(data.created_at)
  return Number.isFinite(parsed.getTime()) ? parsed : null
}

async function fetchMatchProvenance(
  db: Db,
  txIds: readonly string[],
  signal?: AbortSignal
): Promise<{ autoIds: Set<string>; manualIds: Set<string> }> {
  const autoIds = new Set<string>()
  const manualIds = new Set<string>()
  for (let i = 0; i < txIds.length; i += DB_IN_BATCH_SIZE) {
    const batchIds = txIds.slice(i, i + DB_IN_BATCH_SIZE)
    let matchQuery = db
      .from("transaction_matches")
      .select("bank_transaction_id, matched_by")
      .in("bank_transaction_id", batchIds)
    if (signal) matchQuery = matchQuery.abortSignal(signal)
    const { data, error } = await matchQuery
    if (error) throw new TingeeRpcError("TINGEE_DB_READ_TX_MATCHES_FAILED", true)
    for (const raw of Array.isArray(data) ? data : []) {
      if (!isPlainRecord(raw) || typeof raw.bank_transaction_id !== "string") continue
      if (raw.matched_by === "manual") {
        manualIds.add(raw.bank_transaction_id)
      } else if (raw.matched_by === "auto_reference") {
        autoIds.add(raw.bank_transaction_id)
      }
    }
  }
  return { autoIds, manualIds }
}

async function loadExistingGiveTingeeSnapshot(
  db: Db,
  link: TingeeLink,
  since: Date,
  until: Date,
  signal?: AbortSignal
): Promise<ExistingGiveTingeeSnapshot> {
  const txRows: Array<{ id: string; direction: string; booked_at: string; raw: unknown }> = []
  let offset = 0
  while (true) {
    let query = db
      .from("bank_transactions")
      .select("id, direction, booked_at, raw")
      .eq("receiving_account_id", link.receivingAccountId)
      .gte("booked_at", since.toISOString())
      .lte("booked_at", until.toISOString())
      .order("booked_at", { ascending: true })
      .order("id", { ascending: true })
      .range(offset, offset + DB_PAGE_SIZE - 1)
    if (signal) query = query.abortSignal(signal)
    const { data, error } = await query
    if (error) throw new TingeeRpcError("TINGEE_DB_READ_BANK_TXS_FAILED", true)
    const batch = Array.isArray(data) ? data : []
    for (const raw of batch) {
      if (
        isPlainRecord(raw) &&
        typeof raw.id === "string" &&
        typeof raw.direction === "string" &&
        typeof raw.booked_at === "string"
      ) {
        txRows.push({ id: raw.id, direction: raw.direction, booked_at: raw.booked_at, raw: raw.raw })
      }
    }
    if (batch.length < DB_PAGE_SIZE) break
    offset += batch.length
  }

  const sourceRecords = new Map<
    string,
    { bankTransactionId: string; day: string; bookedAtMs: number; matchesLink: boolean }
  >()
  const incomingTxIds = new Set<string>()
  if (txRows.length === 0) {
    return {
      sourceRecords,
      incomingTxIds,
      autoMatchedIncomingTxIds: new Set<string>(),
      manualMatchedIncomingTxIds: new Set<string>(),
    }
  }

  const txById = new Map(txRows.map((row) => [row.id, row]))
  const txIds = txRows.map((row) => row.id)

  for (let i = 0; i < txIds.length; i += DB_IN_BATCH_SIZE) {
    const batchIds = txIds.slice(i, i + DB_IN_BATCH_SIZE)
    let srcQuery = db
      .from("bank_transaction_sources")
      .select("bank_transaction_id, source_record_id")
      .eq("receiving_account_id", link.receivingAccountId)
      .eq("source", "tingee")
      .in("bank_transaction_id", batchIds)
    if (signal) srcQuery = srcQuery.abortSignal(signal)
    const { data: srcData, error: srcError } = await srcQuery
    if (srcError) throw new TingeeRpcError("TINGEE_DB_READ_TX_SOURCES_FAILED", true)
    for (const raw of Array.isArray(srcData) ? srcData : []) {
      if (
        isPlainRecord(raw) &&
        typeof raw.bank_transaction_id === "string" &&
        typeof raw.source_record_id === "string"
      ) {
        const tx = txById.get(raw.bank_transaction_id)
        if (!tx) continue
        const booked = new Date(tx.booked_at)
        const bookedAtMs = booked.getTime()
        const day = Number.isFinite(bookedAtMs) ? vietnamCalendarDay(booked) : tx.booked_at.slice(0, 10)
        sourceRecords.set(raw.source_record_id.trim(), {
          bankTransactionId: tx.id,
          day,
          bookedAtMs,
          matchesLink: doesRawBelongToLink(tx.raw, link),
        })
        if (tx.direction === "in") {
          incomingTxIds.add(tx.id)
        }
      }
    }
  }

  const { autoIds, manualIds } =
    incomingTxIds.size > 0
      ? await fetchMatchProvenance(db, [...incomingTxIds], signal)
      : { autoIds: new Set<string>(), manualIds: new Set<string>() }

  return {
    sourceRecords,
    incomingTxIds,
    autoMatchedIncomingTxIds: autoIds,
    manualMatchedIncomingTxIds: manualIds,
  }
}

function matchesVaRecord(item: TingeeVaAccountRecord, link: TingeeLink): boolean {
  const itemBin = resolveTingeeBankBin(item.bankBin) ?? item.bankBin.trim()
  if (itemBin !== link.bankBin) return false
  if (
    link.merchantAccountNumberId &&
    item.merchantAccountNumberId !== undefined &&
    String(item.merchantAccountNumberId).trim() === link.merchantAccountNumberId
  ) {
    return true
  }
  const itemVa = normalizeAccountToken(item.vaAccountNumber) ?? ""
  const itemAcct = normalizeAccountToken(item.accountNumber) ?? ""
  if (link.linkMode === "va") {
    return itemVa === link.vaAccountNumber && (itemAcct === "" || itemAcct === link.accountNumber)
  }
  return itemAcct === link.accountNumber || itemVa === link.accountNumber
}

async function checkLinkHealth(
  client: TingeeClient,
  link: TingeeLink,
  merchantId: number | undefined,
  shopId: number | undefined,
  signal?: AbortSignal
): Promise<{
  health: TingeeLinkHealth
  rawStatus?: string
  lapsedPlan?: boolean
  apiError?: TingeeApiError
}> {
  try {
    const page = await client.getVaPaging(
      {
        merchantId,
        shopId,
        bankBin: link.bankBin,
        accountNumber: link.accountNumber,
        vaAccountNumber: link.linkMode === "va" ? link.vaAccountNumber : undefined,
        skipCount: 0,
        maxResultCount: MAX_TINGEE_PAGE_SIZE,
      },
      signal
    )
    const matched = page.items.find((item) => matchesVaRecord(item, link))
    if (!matched) {
      return { health: "missing", rawStatus: "missing" }
    }
    const normalized = matched.status.trim().toLowerCase()
    if (normalized === "active") return { health: "active", rawStatus: normalized }
    if (normalized === "inactive") return { health: "inactive", rawStatus: normalized }
    if (normalized === "lock" || normalized === "locked") return { health: "lock", rawStatus: normalized }
    return { health: "unknown", rawStatus: normalized }
  } catch (error) {
    if (error instanceof TingeeApiError) {
      return {
        health: "error",
        lapsedPlan: isLapsedPlanOrSubscriptionError(error),
        apiError: error,
      }
    }
    throw error
  }
}

function doesApiRowMatchLink(apiRow: TingeeApiTransactionRecord, link: TingeeLink): boolean {
  if (link.tingeeMerchantId) {
    const actualMerchant =
      apiRow.merchantId !== undefined && apiRow.merchantId !== null ? String(apiRow.merchantId).trim() : ""
    if (actualMerchant !== link.tingeeMerchantId) {
      return false
    }
  }

  const apiBankBin = resolveTingeeBankBin(apiRow.bankBin ?? apiRow.bank)
  if (!apiBankBin || apiBankBin !== link.bankBin) {
    return false
  }

  const apiVa = normalizeAccountToken(apiRow.vaAccountNumber) ?? ""
  const apiAcct = normalizeAccountToken(apiRow.accountNumber) ?? ""

  if (link.linkMode === "va") {
    if (apiVa !== link.vaAccountNumber) return false
    if (apiAcct !== "" && apiAcct !== link.accountNumber) return false
    return true
  }

  const matchesReal = apiAcct === link.accountNumber || (apiAcct === "" && apiVa === link.accountNumber)
  if (!matchesReal) return false
  if (apiVa !== "" && apiVa !== link.vaAccountNumber && apiVa !== link.accountNumber) return false
  return true
}

function computeRate(matched: number, total: number): number | null {
  if (total <= 0) return null
  return Math.round((matched / total) * 10_000) / 10_000
}

function recordDayDelta(
  map: Map<string, { missingInGiveBeforeRun: number; missingInTingee: number }>,
  day: string,
  field: "missingInGiveBeforeRun" | "missingInTingee"
): void {
  const entry = map.get(day) ?? { missingInGiveBeforeRun: 0, missingInTingee: 0 }
  entry[field] += 1
  map.set(day, entry)
}

async function reconcileSingleLink(
  db: Db,
  link: TingeeLink,
  client: TingeeClient,
  now: Date,
  defaultSince: Date,
  options: {
    hasExplicitLookback: boolean
    defaultLookbackMs: number
    overlapMs: number
    maxLookbackMs: number
    maxPagesPerWindow: number
    signal?: AbortSignal
  }
): Promise<{
  report: TingeeAccountReconcileReport
  alerts: TingeeReconcileAlert[]
  inactiveDetected: boolean
  lapsedPlanDetected: boolean
  failed: boolean
  aborted: boolean
}> {
  const alerts: TingeeReconcileAlert[] = []
  let inactiveDetected = false
  let lapsedPlanDetected = false
  let failed = false
  let aborted = false

  let since = defaultSince
  if (!options.hasExplicitLookback) {
    try {
      const lastActivityAt = await getLastTingeeActivityAt(db, link.receivingAccountId, options.signal)
      if (lastActivityAt) {
        // Automatic gap expansion is capped to one 10-day Tingee window so quiet campaigns never trigger
        // multi-window 30-day sweeps every night; explicit `?lookbackDays=1..30` handles longer backfills.
        const autoMaxMs = Math.min(options.maxLookbackMs, RECONCILE_AUTO_BACKFILL_MAX_MS)
        since = computeReconcileSince(now, lastActivityAt, {
          defaultLookbackMs: options.defaultLookbackMs,
          overlapMs: options.overlapMs,
          maxLookbackMs: autoMaxMs,
        })
      }
    } catch {
      if (options.signal?.aborted) {
        const abortReport: TingeeAccountReconcileReport = {
          linkId: link.id,
          receivingAccountId: link.receivingAccountId,
          bankBin: link.bankBin,
          linkHealth: "error",
          windowStart: since.toISOString(),
          windowEnd: now.toISOString(),
          windowsFetched: 0,
          truncated: false,
          incomplete: true,
          fetchedCount: 0,
          recordedCount: 0,
          duplicateCount: 0,
          pairedExistingCount: 0,
          conflictCount: 0,
          ambiguousCount: 0,
          cardRefusedCount: 0,
          nonVndRefusedCount: 0,
          rejectedCount: 0,
          autoMatchedCount: 0,
          manualMatchedCount: 0,
          matchedCount: 0,
          unmatchedCount: 0,
          autoMatchRate: null,
          missingInGiveBeforeRun: 0,
          missingInTingee: 0,
          dailyDiscrepancies: [],
          error: "TINGEE_RECONCILE_DEADLINE_EXCEEDED",
        }
        return { report: abortReport, alerts, inactiveDetected, lapsedPlanDetected, failed: true, aborted: true }
      }
      // Best-effort outage lookback expansion: fall back to the default rolling window if lookup fails.
    }
  }

  const windows = sliceReconcileWindows(since, now, MAX_TINGEE_PAGING_WINDOW_MS)

  const report: TingeeAccountReconcileReport = {
    linkId: link.id,
    receivingAccountId: link.receivingAccountId,
    bankBin: link.bankBin,
    linkHealth: "active",
    windowStart: since.toISOString(),
    windowEnd: now.toISOString(),
    windowsFetched: 0,
    truncated: false,
    incomplete: false,
    fetchedCount: 0,
    recordedCount: 0,
    duplicateCount: 0,
    pairedExistingCount: 0,
    conflictCount: 0,
    ambiguousCount: 0,
    cardRefusedCount: 0,
    nonVndRefusedCount: 0,
    rejectedCount: 0,
    autoMatchedCount: 0,
    manualMatchedCount: 0,
    matchedCount: 0,
    unmatchedCount: 0,
    autoMatchRate: null,
    missingInGiveBeforeRun: 0,
    missingInTingee: 0,
    dailyDiscrepancies: [],
  }

  // Step 0: Fail closed when stored Tingee merchant/shop identifiers cannot be sent to Tingee's API.
  let merchantId: number | undefined
  if (link.tingeeMerchantId !== null) {
    const parsed = parseStrictPositiveInt(link.tingeeMerchantId)
    if (parsed === null) {
      report.linkHealth = "error"
      report.incomplete = true
      report.error = "TINGEE_LINK_INVALID_MERCHANT_ID"
      alerts.push({
        code: "invalid_link_config",
        severity: "error",
        linkId: link.id,
        receivingAccountId: link.receivingAccountId,
        bankBin: link.bankBin,
        reason: "TINGEE_LINK_INVALID_MERCHANT_ID",
      })
      return { report, alerts, inactiveDetected, lapsedPlanDetected, failed: true, aborted: false }
    }
    merchantId = parsed
  }

  let shopId: number | undefined
  if (link.tingeeShopId !== null) {
    const parsed = parseStrictPositiveInt(link.tingeeShopId)
    if (parsed === null) {
      report.linkHealth = "error"
      report.incomplete = true
      report.error = "TINGEE_LINK_INVALID_SHOP_ID"
      alerts.push({
        code: "invalid_link_config",
        severity: "error",
        linkId: link.id,
        receivingAccountId: link.receivingAccountId,
        bankBin: link.bankBin,
        reason: "TINGEE_LINK_INVALID_SHOP_ID",
      })
      return { report, alerts, inactiveDetected, lapsedPlanDetected, failed: true, aborted: false }
    }
    shopId = parsed
  }

  // Step 1: Check link health via Tingee get-va-paging.
  const healthCheck = await checkLinkHealth(client, link, merchantId, shopId, options.signal)
  report.linkHealth = healthCheck.health

  if (options.signal?.aborted) {
    report.incomplete = true
    report.error = "TINGEE_RECONCILE_DEADLINE_EXCEEDED"
    return { report, alerts, inactiveDetected, lapsedPlanDetected, failed: true, aborted: true }
  }

  if (healthCheck.health === "error" && healthCheck.apiError) {
    failed = true
    report.error = healthCheck.apiError.code
    if (healthCheck.lapsedPlan) {
      lapsedPlanDetected = true
      report.incomplete = true
      alerts.push({
        code: "lapsed_plan_suspected",
        severity: "error",
        linkId: link.id,
        receivingAccountId: link.receivingAccountId,
        bankBin: link.bankBin,
        httpStatus: healthCheck.apiError.options?.httpStatus,
        tingeeCode: healthCheck.apiError.options?.tingeeCode,
        reason: healthCheck.apiError.code,
      })
      return { report, alerts, inactiveDetected, lapsedPlanDetected, failed, aborted: false }
    }
    alerts.push({
      code: "tingee_api_error",
      severity: "error",
      linkId: link.id,
      receivingAccountId: link.receivingAccountId,
      bankBin: link.bankBin,
      httpStatus: healthCheck.apiError.options?.httpStatus,
      tingeeCode: healthCheck.apiError.options?.tingeeCode,
      reason: healthCheck.apiError.code,
    })
  } else if (healthCheck.health !== "active") {
    inactiveDetected = true
    alerts.push({
      code: "inactive_link",
      severity: "warning",
      linkId: link.id,
      receivingAccountId: link.receivingAccountId,
      bankBin: link.bankBin,
      tingeeStatus: healthCheck.rawStatus ?? healthCheck.health,
    })
  }

  // Step 2: Snapshot existing Give Tingee-sourced transactions in [since, now] prior to writes.
  let preRun: ExistingGiveTingeeSnapshot
  try {
    preRun = await loadExistingGiveTingeeSnapshot(db, link, since, now, options.signal)
  } catch (error) {
    failed = true
    report.incomplete = true
    if (options.signal?.aborted) {
      report.error = "TINGEE_RECONCILE_DEADLINE_EXCEEDED"
      return { report, alerts, inactiveDetected, lapsedPlanDetected, failed, aborted: true }
    }
    const reason = error instanceof TingeeRpcError ? error.code : "TINGEE_DB_SNAPSHOT_FAILED"
    report.error = reason
    alerts.push({
      code: "rpc_error",
      severity: "error",
      linkId: link.id,
      receivingAccountId: link.receivingAccountId,
      bankBin: link.bankBin,
      reason,
    })
    return { report, alerts, inactiveDetected, lapsedPlanDetected, failed, aborted: false }
  }
  const trackedIncomingTxIds = new Set<string>(preRun.incomingTxIds)
  const autoMatchedIncomingTxIds = new Set<string>(preRun.autoMatchedIncomingTxIds)
  const manualMatchedIncomingTxIds = new Set<string>(preRun.manualMatchedIncomingTxIds)
  const checkedMatchTxIds = new Set<string>(preRun.incomingTxIds)

  // Step 3: Fetch all pages across <= 10-day windows from Tingee Open API until totalCount is exhausted.
  const targetAccount = link.linkMode === "va" ? link.vaAccountNumber : link.accountNumber
  const dedupedRows = new Map<string, TingeeApiTransactionRecord>()
  let txFetchError = false

  for (const window of windows) {
    if (options.signal?.aborted) {
      aborted = true
      failed = true
      report.incomplete = true
      report.error = "TINGEE_RECONCILE_DEADLINE_EXCEEDED"
      break
    }
    let skipCount = 0
    let pagesFetched = 0
    try {
      while (true) {
        const page = await client.getTransactionsPaging(
          {
            merchantId,
            shopIds: shopId !== undefined ? [shopId] : undefined,
            bankBin: link.bankBin,
            vaAccountNumbers: [targetAccount],
            startTime: window.startTime,
            endTime: window.endTime,
            sorting: "transactionDate asc",
            skipCount,
            maxResultCount: MAX_TINGEE_PAGE_SIZE,
          },
          options.signal
        )
        pagesFetched += 1
        if (page.items.length === 0) {
          if (skipCount < page.totalCount) {
            report.incomplete = true
            failed = true
            alerts.push({
              code: "reconcile_incomplete_paging",
              severity: "error",
              linkId: link.id,
              receivingAccountId: link.receivingAccountId,
              bankBin: link.bankBin,
              reason: `EMPTY_PAGE_BEFORE_TOTAL_${skipCount}_OF_${page.totalCount}`,
            })
          }
          break
        }
        for (const item of page.items) {
          const txId = item.transactionId.trim()
          if (txId !== "" && !dedupedRows.has(txId)) {
            dedupedRows.set(txId, item)
          }
        }
        skipCount += page.items.length
        if (skipCount >= page.totalCount) {
          break
        }
        if (pagesFetched >= options.maxPagesPerWindow) {
          report.truncated = true
          alerts.push({
            code: "reconcile_page_limit_reached",
            severity: "warning",
            linkId: link.id,
            receivingAccountId: link.receivingAccountId,
            bankBin: link.bankBin,
          })
          break
        }
      }
      report.windowsFetched += 1
    } catch (error) {
      txFetchError = true
      failed = true
      report.incomplete = true
      if (options.signal?.aborted) {
        aborted = true
        report.error = "TINGEE_RECONCILE_DEADLINE_EXCEEDED"
        break
      }
      if (error instanceof TingeeApiError) {
        report.error = error.code
        if (isLapsedPlanOrSubscriptionError(error)) {
          lapsedPlanDetected = true
          alerts.push({
            code: "lapsed_plan_suspected",
            severity: "error",
            linkId: link.id,
            receivingAccountId: link.receivingAccountId,
            bankBin: link.bankBin,
            httpStatus: error.options?.httpStatus,
            tingeeCode: error.options?.tingeeCode,
            reason: error.code,
          })
          break
        }
        alerts.push({
          code: "tingee_api_error",
          severity: "error",
          linkId: link.id,
          receivingAccountId: link.receivingAccountId,
          bankBin: link.bankBin,
          httpStatus: error.options?.httpStatus,
          tingeeCode: error.options?.tingeeCode,
          reason: error.code,
        })
      } else {
        throw error
      }
    }
  }

  report.fetchedCount = dedupedRows.size
  const dailyMap = new Map<string, { missingInGiveBeforeRun: number; missingInTingee: number }>()
  const seenValidTingeeIds = new Set<string>()

  // Step 4: Validate zero-custody invariants and record atomically via `via: "reconcile"`.
  for (const [txId, apiRow] of dedupedRows) {
    if (options.signal?.aborted) {
      aborted = true
      failed = true
      report.incomplete = true
      report.error = "TINGEE_RECONCILE_DEADLINE_EXCEEDED"
      break
    }

    if (!doesApiRowMatchLink(apiRow, link)) {
      report.rejectedCount += 1
      alerts.push({
        code: "account_mismatch",
        severity: "warning",
        linkId: link.id,
        receivingAccountId: link.receivingAccountId,
        bankBin: link.bankBin,
        transactionId: txId,
      })
      continue
    }

    const cashFlowSource = (apiRow.cashFlowSource ?? "").trim().toLowerCase()
    if (cashFlowSource !== "bank-transfer") {
      if (cashFlowSource === "card") {
        report.cardRefusedCount += 1
        alerts.push({
          code: "card_payment_refused",
          severity: "error",
          linkId: link.id,
          receivingAccountId: link.receivingAccountId,
          bankBin: link.bankBin,
          transactionId: txId,
          cashFlowSource: apiRow.cashFlowSource ?? null,
        })
      } else {
        report.rejectedCount += 1
        alerts.push({
          code: "unsupported_cash_flow_source",
          severity: "error",
          linkId: link.id,
          receivingAccountId: link.receivingAccountId,
          bankBin: link.bankBin,
          transactionId: txId,
          cashFlowSource: apiRow.cashFlowSource ?? null,
        })
      }
      continue
    }

    const currency = (apiRow.currency ?? "").trim().toUpperCase()
    if (currency !== "VND") {
      report.nonVndRefusedCount += 1
      alerts.push({
        code: "non_vnd_refused",
        severity: "error",
        linkId: link.id,
        receivingAccountId: link.receivingAccountId,
        bankBin: link.bankBin,
        transactionId: txId,
        currency: apiRow.currency ?? null,
      })
      continue
    }

    let normalized: NormalizedTingeeTx
    try {
      normalized = normalizeTingeeApiTransaction(apiRow)
    } catch (error) {
      report.rejectedCount += 1
      alerts.push({
        code: "normalize_failed",
        severity: "warning",
        linkId: link.id,
        receivingAccountId: link.receivingAccountId,
        bankBin: link.bankBin,
        transactionId: txId,
        reason: error instanceof TingeeNormalizeError ? error.code : "NORMALIZE_ERROR",
      })
      continue
    }

    seenValidTingeeIds.add(normalized.transactionId)

    // Fast path: `(receiving_account_id, 'tingee', transactionId)` is already in
    // `give.bank_transaction_sources`, where `record_tingee_transaction` returns
    // `duplicate` immediately with zero writes. Skipping redundant RPCs prevents
    // busy accounts from exhausting the 50s cron budget.
    const existingSource = preRun.sourceRecords.get(normalized.transactionId)
    if (existingSource) {
      report.duplicateCount += 1
      if (normalized.direction === "in") {
        trackedIncomingTxIds.add(existingSource.bankTransactionId)
      }
      continue
    }

    try {
      const result = await recordTingeeTransaction(
        db,
        {
          receivingAccountId: link.receivingAccountId,
          transactionId: normalized.transactionId,
          bankReference: normalized.bankReference,
          direction: normalized.direction,
          amount: normalized.amount,
          bookedAt: normalized.bookedAt,
          via: "reconcile",
          description: normalized.description,
          counterpartyName: normalized.counterpartyName,
          counterpartyAccount: normalized.counterpartyAccount,
          balanceAfter: normalized.balanceAfter,
          inboundEventId: null,
          raw: normalized.raw,
          asset: "VND",
        },
        options.signal
      )

      if (normalized.direction === "in" && result.bankTransactionId) {
        trackedIncomingTxIds.add(result.bankTransactionId)
        if (result.outcome === "recorded") {
          checkedMatchTxIds.add(result.bankTransactionId)
          if (result.contributionId !== null) {
            autoMatchedIncomingTxIds.add(result.bankTransactionId)
          }
        }
      }

      switch (result.outcome) {
        case "recorded":
          report.recordedCount += 1
          report.missingInGiveBeforeRun += 1
          recordDayDelta(dailyMap, vietnamCalendarDay(normalized.bookedAt), "missingInGiveBeforeRun")
          break
        case "duplicate":
          report.duplicateCount += 1
          break
        case "paired_existing":
          report.pairedExistingCount += 1
          break
        case "conflict_for_staff":
          report.conflictCount += 1
          alerts.push({
            code: "reconcile_conflict_for_staff",
            severity: "warning",
            linkId: link.id,
            receivingAccountId: link.receivingAccountId,
            bankBin: link.bankBin,
            transactionId: normalized.transactionId,
            existingBankTransactionId: result.existingBankTransactionId,
          })
          break
        case "ambiguous_for_staff":
          report.ambiguousCount += 1
          alerts.push({
            code: "reconcile_ambiguous_for_staff",
            severity: "warning",
            linkId: link.id,
            receivingAccountId: link.receivingAccountId,
            bankBin: link.bankBin,
            transactionId: normalized.transactionId,
            candidateCount: result.candidateCount,
          })
          break
      }
    } catch (error) {
      failed = true
      if (options.signal?.aborted) {
        aborted = true
        report.incomplete = true
        report.error = "TINGEE_RECONCILE_DEADLINE_EXCEEDED"
        break
      }
      alerts.push({
        code: "rpc_error",
        severity: "error",
        linkId: link.id,
        receivingAccountId: link.receivingAccountId,
        bankBin: link.bankBin,
        transactionId: normalized.transactionId,
        reason: error instanceof TingeeRpcError ? error.code : "RPC_ERROR",
      })
    }
  }

  // Step 4b: Query match provenance for any incoming transactions newly paired or
  // concurrently deduplicated during Step 4 so `autoMatchRate` includes them accurately.
  if (!aborted) {
    const uncheckedIncoming = [...trackedIncomingTxIds].filter((id) => !checkedMatchTxIds.has(id))
    if (uncheckedIncoming.length > 0) {
      try {
        const extraMatches = await fetchMatchProvenance(db, uncheckedIncoming, options.signal)
        for (const id of extraMatches.autoIds) autoMatchedIncomingTxIds.add(id)
        for (const id of extraMatches.manualIds) manualMatchedIncomingTxIds.add(id)
      } catch (error) {
        failed = true
        report.incomplete = true
        if (options.signal?.aborted) {
          aborted = true
          report.error = "TINGEE_RECONCILE_DEADLINE_EXCEEDED"
        } else {
          const reason = error instanceof TingeeRpcError ? error.code : "TINGEE_DB_READ_TX_MATCHES_FAILED"
          report.error = report.error ?? reason
          alerts.push({
            code: "rpc_error",
            severity: "error",
            linkId: link.id,
            receivingAccountId: link.receivingAccountId,
            bankBin: link.bankBin,
            reason,
          })
        }
      }
    }
  }

  // Step 5: Detect Give Tingee-sourced rows missing from Tingee's response (only when paging completed cleanly).
  // Exclude rows belonging to a different/historical VA link on the same receiving account and rows within the
  // window-edge clock-skew tolerance band so boundary rounding cannot trigger false positives.
  if (!txFetchError && !report.truncated && !report.incomplete && !aborted) {
    const edgeMinMs = since.getTime() + MISSING_IN_TINGEE_EDGE_TOLERANCE_MS
    const edgeMaxMs = now.getTime() - MISSING_IN_TINGEE_EDGE_TOLERANCE_MS
    for (const [sourceRecordId, info] of preRun.sourceRecords) {
      if (!info.matchesLink) continue
      if (Number.isFinite(info.bookedAtMs) && (info.bookedAtMs < edgeMinMs || info.bookedAtMs > edgeMaxMs)) {
        continue
      }
      if (!seenValidTingeeIds.has(sourceRecordId)) {
        report.missingInTingee += 1
        recordDayDelta(dailyMap, info.day, "missingInTingee")
      }
    }
    if (report.missingInTingee > 0) {
      const missingDays = [...dailyMap.entries()]
        .filter(([, counts]) => counts.missingInTingee > 0)
        .sort(([a], [b]) => a.localeCompare(b))
      for (const [day, counts] of missingDays) {
        alerts.push({
          code: "give_tx_missing_in_tingee",
          severity: "warning",
          linkId: link.id,
          receivingAccountId: link.receivingAccountId,
          bankBin: link.bankBin,
          missingCount: counts.missingInTingee,
          day,
        })
      }
    }
  }

  const allMatchedIncomingTxIds = new Set<string>([...autoMatchedIncomingTxIds, ...manualMatchedIncomingTxIds])
  report.autoMatchedCount = autoMatchedIncomingTxIds.size
  report.manualMatchedCount = manualMatchedIncomingTxIds.size
  report.matchedCount = allMatchedIncomingTxIds.size
  report.unmatchedCount = Math.max(0, trackedIncomingTxIds.size - report.matchedCount)
  report.autoMatchRate = computeRate(report.autoMatchedCount, trackedIncomingTxIds.size)
  report.dailyDiscrepancies = [...dailyMap.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([day, counts]) => ({
      day,
      missingInGiveBeforeRun: counts.missingInGiveBeforeRun,
      missingInTingee: counts.missingInTingee,
    }))

  return { report, alerts, inactiveDetected, lapsedPlanDetected, failed, aborted }
}

const ALERT_TOKEN_CONTROL_RE = /[\u0000-\u001f\u007f]/g

function mapAlertCodeToDbCode(code: TingeeReconcileAlertCode): TingeeReconcileDbAlertCode {
  switch (code) {
    case "reconcile_conflict_for_staff":
    case "reconcile_ambiguous_for_staff":
    case "card_payment_refused":
    case "non_vnd_refused":
    case "unsupported_cash_flow_source":
    case "account_mismatch":
    case "normalize_failed":
    case "inactive_link":
    case "rpc_error":
    case "give_tx_missing_in_tingee":
      return code
    case "lapsed_plan_suspected":
      return "plan_lapsed"
    case "tingee_api_error":
      return "api_error"
    case "reconcile_incomplete_paging":
    case "reconcile_page_limit_reached":
    case "reconcile_deadline_exceeded":
      return "incomplete_paging"
    case "invalid_link_config":
      return "inactive_link"
    case "ambiguous_link":
      return "account_mismatch"
  }
}

/**
 * Converts an in-memory reconcile alert to the exact DB RPC contract for
 * `give.record_tingee_reconcile_alert`, with deterministic `dedupeRef` and
 * strictly safe operational metadata (zero raw payloads, tokens, or PII).
 */
export function toPersistedReconcileAlertInput(
  alert: TingeeReconcileAlert,
  vietnamToday: string
): RecordTingeeReconcileAlertInput {
  const alertCode = mapAlertCodeToDbCode(alert.code)
  const tingeeLinkId = alert.linkId?.trim() || null
  const scopeId = tingeeLinkId ?? alert.receivingAccountId
  const rawTxId = alert.transactionId?.replace(ALERT_TOKEN_CONTROL_RE, "").trim() ?? ""
  const transactionId = rawTxId !== "" ? [...rawTxId].slice(0, 128).join("") : null
  const day = alert.day?.replace(ALERT_TOKEN_CONTROL_RE, "").trim() ?? ""

  const dedupeRef = transactionId
    ? `tx:${transactionId}`
    : alert.code === "reconcile_deadline_exceeded"
      ? `link:${scopeId}:deadline:${vietnamToday}`
      : alertCode === "give_tx_missing_in_tingee" && day !== ""
        ? `link:${scopeId}:day:${day}`
        : `link:${scopeId}:day:${vietnamToday}`

  const details: Record<string, unknown> = {
    bankBin: alert.bankBin,
  }
  if (alert.existingBankTransactionId) details.existingBankTransactionId = alert.existingBankTransactionId
  if (typeof alert.candidateCount === "number") details.candidateCount = alert.candidateCount
  if (alert.cashFlowSource) details.cashFlowSource = alert.cashFlowSource
  if (alert.currency) details.currency = alert.currency
  if (alert.reason) details.reason = alert.reason
  if (typeof alert.missingCount === "number") details.missingCount = alert.missingCount
  if (typeof alert.skippedCount === "number") details.skippedCount = alert.skippedCount
  if (day !== "") details.day = day
  if (typeof alert.httpStatus === "number") details.httpStatus = alert.httpStatus
  if (alert.tingeeStatus) details.tingeeStatus = alert.tingeeStatus
  if (alert.tingeeCode) details.tingeeCode = alert.tingeeCode
  if (alert.code !== alertCode) details.sourceCode = alert.code

  return {
    receivingAccountId: alert.receivingAccountId,
    tingeeLinkId,
    alertCode,
    severity: alert.severity,
    dedupeRef,
    transactionId,
    details,
  }
}

function alertPriorityRank(input: RecordTingeeReconcileAlertInput): number {
  const severityRank = input.severity === "error" ? 0 : 2
  const scopeRank = input.transactionId === null || input.transactionId === undefined ? 0 : 1
  return severityRank + scopeRank
}

async function persistReconcileAlerts(
  db: Db,
  alerts: readonly TingeeReconcileAlert[],
  now: Date,
  persistSignal?: AbortSignal
): Promise<{
  alertsPersisted: number
  alertsAlreadyDismissed: number
  alertsSuppressedByWebhook: number
  alertsPersistenceFailed: number
  alertsDroppedByCap: number
}> {
  if (alerts.length === 0) {
    return {
      alertsPersisted: 0,
      alertsAlreadyDismissed: 0,
      alertsSuppressedByWebhook: 0,
      alertsPersistenceFailed: 0,
      alertsDroppedByCap: 0,
    }
  }

  const vietnamToday = vietnamCalendarDay(now)
  const deduped = new Map<string, RecordTingeeReconcileAlertInput>()
  for (const alert of alerts) {
    const input = toPersistedReconcileAlertInput(alert, vietnamToday)
    const key = `${input.receivingAccountId}\0${input.alertCode}\0${input.dedupeRef}`
    const existing = deduped.get(key)
    if (existing) {
      existing.severity = existing.severity === "error" || input.severity === "error" ? "error" : "warning"
      existing.details = { ...(existing.details ?? {}), ...(input.details ?? {}) }
      existing.tingeeLinkId = existing.tingeeLinkId ?? input.tingeeLinkId
      existing.transactionId = existing.transactionId ?? input.transactionId
    } else {
      deduped.set(key, input)
    }
  }

  // Prioritize `error` over `warning`, and link/day-scoped alerts (e.g.
  // `incomplete_paging`, `inactive_link`, `plan_lapsed`, `give_tx_missing_in_tingee`)
  // ahead of per-transaction alerts so systemic alerts are never evicted by the cap.
  const prioritized = Array.from(deduped.values()).sort((a, b) => alertPriorityRank(a) - alertPriorityRank(b))
  const toPersist = prioritized.slice(0, RECONCILE_MAX_PERSISTED_ALERTS_PER_RUN)
  const alertsDroppedByCap = Math.max(0, prioritized.length - toPersist.length)

  // Always run alert persistence under its own bounded budget (default 7s),
  // decoupled from the sweep deadline `options.signal`, so alerts from finished
  // links and `reconcile_deadline_exceeded` are still persisted when the sweep aborts.
  const effectiveSignal = persistSignal ?? AbortSignal.timeout(RECONCILE_ALERT_PERSIST_TIMEOUT_MS)

  let alertsPersisted = 0
  let alertsAlreadyDismissed = 0
  let alertsSuppressedByWebhook = 0
  let alertsPersistenceFailed = 0

  for (let i = 0; i < toPersist.length; i += 1) {
    if (effectiveSignal.aborted) {
      alertsPersistenceFailed += toPersist.length - i
      break
    }
    try {
      const result = await recordTingeeReconcileAlert(db, toPersist[i], effectiveSignal)
      if (result.outcome === "unavailable") {
        // Pre-migration deploy (`give.record_tingee_reconcile_alert` absent): skip remaining writes cleanly.
        break
      }
      if (result.outcome === "inserted" || result.outcome === "updated") {
        alertsPersisted += 1
      } else if (result.outcome === "already_dismissed") {
        alertsAlreadyDismissed += 1
      } else if (result.outcome === "suppressed_by_parked_webhook") {
        alertsSuppressedByWebhook += 1
      }
    } catch {
      if (effectiveSignal.aborted) {
        alertsPersistenceFailed += toPersist.length - i
        break
      }
      alertsPersistenceFailed += 1
    }
  }

  return {
    alertsPersisted,
    alertsAlreadyDismissed,
    alertsSuppressedByWebhook,
    alertsPersistenceFailed,
    alertsDroppedByCap,
  }
}

/**
 * Reconciles every active Tingee link in Give against Tingee Open API v1.
 * Per-account failures are isolated so one broken link never blocks other campaigns;
 * if the shared abort signal fires, unfinished links are skipped cleanly with a
 * resumable `nextCursor` and `ok: false`.
 */
export async function reconcileTingeeAccounts(
  db: Db,
  options: ReconcileTingeeAccountsOptions
): Promise<TingeeReconcileSummary> {
  const now = options.now ?? new Date()
  const maxLookbackMs = options.maxLookbackMs ?? RECONCILE_MAX_LOOKBACK_MS
  const overlapMs = options.overlapMs ?? RECONCILE_OVERLAP_MS
  const defaultLookbackMs =
    options.lookbackDays !== undefined
      ? Math.min(Math.max(1, Math.floor(options.lookbackDays)), 30) * DAY_MS
      : (options.defaultLookbackMs ?? RECONCILE_DEFAULT_LOOKBACK_MS)
  const maxPagesPerWindow = options.maxPagesPerWindow ?? RECONCILE_MAX_PAGES_PER_WINDOW
  const concurrency = Math.min(Math.max(1, Math.floor(options.concurrency ?? RECONCILE_DEFAULT_CONCURRENCY)), 10)

  const hasExplicitLookback = options.lookbackDays !== undefined || options.lastReconcileAt != null
  const since = computeReconcileSince(now, options.lastReconcileAt ?? null, {
    defaultLookbackMs,
    overlapMs,
    maxLookbackMs,
  })

  const activeLinks = await listActiveTingeeLinks(db, options.signal)
  const ambiguousLinkIds = findAmbiguousLinkIds(activeLinks)
  const parsedInputCursor = parseReconcileCursor(options.startFromLinkId)
  const orderedLinks = orderLinksForSweep(activeLinks, now, {
    startFromLinkId: options.startFromLinkId,
    rotateDaily: options.rotateDaily,
  })
  const activePivotLinkId = parsedInputCursor
    ? parsedInputCursor.pivotLinkId
    : options.rotateDaily === false
      ? null
      : (orderedLinks[0]?.id ?? null)
  const formatCursor = (linkId: string) => (activePivotLinkId ? `${activePivotLinkId}:${linkId}` : linkId)

  const summary: TingeeReconcileSummary = {
    ok: true,
    ranAt: now.toISOString(),
    accountsScanned: 0,
    accountsFailed: 0,
    accountsSkipped: 0,
    nextCursor: null,
    fetchedCount: 0,
    recordedCount: 0,
    duplicateCount: 0,
    pairedExistingCount: 0,
    conflictCount: 0,
    ambiguousCount: 0,
    cardRefusedCount: 0,
    nonVndRefusedCount: 0,
    rejectedCount: 0,
    inactiveLinksDetected: 0,
    lapsedPlanErrors: 0,
    missingInGiveBeforeRun: 0,
    missingInTingee: 0,
    autoMatchedCount: 0,
    manualMatchedCount: 0,
    matchedCount: 0,
    unmatchedCount: 0,
    autoMatchRate: null,
    alertsPersisted: 0,
    alertsAlreadyDismissed: 0,
    alertsSuppressedByWebhook: 0,
    alertsPersistenceFailed: 0,
    alertsDroppedByCap: 0,
    accounts: [],
    alerts: [],
  }

  type SlotOutcome = {
    report: TingeeAccountReconcileReport
    alerts: TingeeReconcileAlert[]
    inactiveDetected: boolean
    lapsedPlanDetected: boolean
    failed: boolean
    aborted: boolean
  }

  const slotOutcomes: Array<SlotOutcome | undefined> = new Array(orderedLinks.length)
  let nextIndex = 0
  const workerCount = Math.min(concurrency, orderedLinks.length)

  const runWorker = async () => {
    while (true) {
      if (options.signal?.aborted) break
      const idx = nextIndex
      if (idx >= orderedLinks.length) break
      nextIndex += 1
      const link = orderedLinks[idx]
      // Mirror the webhook invariant (rpc.ts / processor.ts): refuse to record when multiple active
      // links share the same `(bankBin, va/account)` so one transfer can never be double-counted.
      if (ambiguousLinkIds.has(link.id)) {
        slotOutcomes[idx] = {
          report: {
            linkId: link.id,
            receivingAccountId: link.receivingAccountId,
            bankBin: link.bankBin,
            linkHealth: "error",
            windowStart: since.toISOString(),
            windowEnd: now.toISOString(),
            windowsFetched: 0,
            truncated: false,
            incomplete: true,
            fetchedCount: 0,
            recordedCount: 0,
            duplicateCount: 0,
            pairedExistingCount: 0,
            conflictCount: 0,
            ambiguousCount: 0,
            cardRefusedCount: 0,
            nonVndRefusedCount: 0,
            rejectedCount: 0,
            autoMatchedCount: 0,
            manualMatchedCount: 0,
            matchedCount: 0,
            unmatchedCount: 0,
            autoMatchRate: null,
            missingInGiveBeforeRun: 0,
            missingInTingee: 0,
            dailyDiscrepancies: [],
            error: "TINGEE_AMBIGUOUS_LINK",
          },
          alerts: [
            {
              code: "ambiguous_link",
              severity: "error",
              linkId: link.id,
              receivingAccountId: link.receivingAccountId,
              bankBin: link.bankBin,
              reason: "TINGEE_AMBIGUOUS_LINK",
            },
          ],
          inactiveDetected: false,
          lapsedPlanDetected: false,
          failed: true,
          aborted: false,
        }
        continue
      }
      try {
        slotOutcomes[idx] = await reconcileSingleLink(db, link, options.client, now, since, {
          hasExplicitLookback,
          defaultLookbackMs,
          overlapMs,
          maxLookbackMs,
          maxPagesPerWindow,
          signal: options.signal,
        })
      } catch (error) {
        const isAbort = options.signal?.aborted === true
        const reason = isAbort
          ? "TINGEE_RECONCILE_DEADLINE_EXCEEDED"
          : error instanceof TingeeRpcError
            ? error.code
            : "ACCOUNT_RECONCILE_FAILED"
        slotOutcomes[idx] = {
          report: {
            linkId: link.id,
            receivingAccountId: link.receivingAccountId,
            bankBin: link.bankBin,
            linkHealth: "error",
            windowStart: since.toISOString(),
            windowEnd: now.toISOString(),
            windowsFetched: 0,
            truncated: false,
            incomplete: true,
            fetchedCount: 0,
            recordedCount: 0,
            duplicateCount: 0,
            pairedExistingCount: 0,
            conflictCount: 0,
            ambiguousCount: 0,
            cardRefusedCount: 0,
            nonVndRefusedCount: 0,
            rejectedCount: 0,
            autoMatchedCount: 0,
            manualMatchedCount: 0,
            matchedCount: 0,
            unmatchedCount: 0,
            autoMatchRate: null,
            missingInGiveBeforeRun: 0,
            missingInTingee: 0,
            dailyDiscrepancies: [],
            error: reason,
          },
          alerts: isAbort
            ? []
            : [
                {
                  code: "rpc_error",
                  severity: "error",
                  linkId: link.id,
                  receivingAccountId: link.receivingAccountId,
                  bankBin: link.bankBin,
                  reason,
                },
              ],
          inactiveDetected: false,
          lapsedPlanDetected: false,
          failed: true,
          aborted: isAbort,
        }
      }
    }
  }

  if (workerCount > 0) {
    await Promise.all(Array.from({ length: workerCount }, () => runWorker()))
  }

  let firstUnfinishedIdx: number | null = null
  let abortedCount = 0

  for (let i = 0; i < orderedLinks.length; i += 1) {
    const outcome = slotOutcomes[i]
    if (!outcome) {
      summary.accountsSkipped += 1
      if (firstUnfinishedIdx === null) firstUnfinishedIdx = i
      continue
    }
    summary.accountsScanned += 1
    const r = outcome.report
    summary.accounts.push(r)
    summary.alerts.push(...outcome.alerts)
    if (outcome.failed) summary.accountsFailed += 1
    if (outcome.inactiveDetected) summary.inactiveLinksDetected += 1
    if (outcome.lapsedPlanDetected) summary.lapsedPlanErrors += 1
    summary.fetchedCount += r.fetchedCount
    summary.recordedCount += r.recordedCount
    summary.duplicateCount += r.duplicateCount
    summary.pairedExistingCount += r.pairedExistingCount
    summary.conflictCount += r.conflictCount
    summary.ambiguousCount += r.ambiguousCount
    summary.cardRefusedCount += r.cardRefusedCount
    summary.nonVndRefusedCount += r.nonVndRefusedCount
    summary.rejectedCount += r.rejectedCount
    summary.missingInGiveBeforeRun += r.missingInGiveBeforeRun
    summary.missingInTingee += r.missingInTingee
    summary.autoMatchedCount += r.autoMatchedCount
    summary.manualMatchedCount += r.manualMatchedCount
    summary.matchedCount += r.matchedCount
    summary.unmatchedCount += r.unmatchedCount

    if (outcome.aborted) {
      abortedCount += 1
      if (firstUnfinishedIdx === null) firstUnfinishedIdx = i
    }
  }

  if (firstUnfinishedIdx !== null) {
    const resumeLink = orderedLinks[firstUnfinishedIdx]
    // Anchor deadline alerts to the sweep's daily pivot link (carried across
    // continuation hops via `nextCursor = <pivotId>:<resumeId>`) so every hop
    // persists a durable alert on `/admin/inbound` (even if the continuation
    // fails or times out) while upserting one single row per sweep day instead
    // of duplicating rows across resume links.
    const anchorLink =
      (activePivotLinkId ? activeLinks.find((link) => link.id === activePivotLinkId) : undefined) ?? resumeLink
    summary.nextCursor = formatCursor(resumeLink.id)
    summary.alerts.push({
      code: "reconcile_deadline_exceeded",
      severity: "error",
      linkId: anchorLink.id,
      receivingAccountId: anchorLink.receivingAccountId,
      bankBin: anchorLink.bankBin,
      skippedCount: summary.accountsSkipped + abortedCount,
      reason: `resume_link:${resumeLink.id}`,
    })
  }

  summary.autoMatchRate = computeRate(summary.autoMatchedCount, summary.matchedCount + summary.unmatchedCount)
  summary.ok =
    summary.accountsFailed === 0 &&
    summary.accountsSkipped === 0 &&
    summary.accounts.every((account) => !account.truncated && !account.incomplete)

  const persistence = await persistReconcileAlerts(db, summary.alerts, now, options.alertPersistSignal)
  summary.alertsPersisted = persistence.alertsPersisted
  summary.alertsAlreadyDismissed = persistence.alertsAlreadyDismissed
  summary.alertsSuppressedByWebhook = persistence.alertsSuppressedByWebhook
  summary.alertsPersistenceFailed = persistence.alertsPersistenceFailed
  summary.alertsDroppedByCap = persistence.alertsDroppedByCap

  return summary
}
