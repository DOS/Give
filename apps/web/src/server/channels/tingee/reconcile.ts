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
import { recordTingeeTransaction, TingeeRpcError, type TingeeLink, type TingeeLinkStatus } from "./rpc"
import { VN_UTC_OFFSET_MS } from "./signature"

/**
 * Daily Tingee reconciliation engine (DOS/Give#29, docs/research/tingee.md §8.6).
 *
 * Sweeps every active `give.tingee_links` row:
 * 1. Checks link health via `POST /v1/get-va-paging` to flag inactive/locked/missing
 *    links or lapsed-plan API errors for finance/admin staff.
 * 2. Computes a lookback window with a 2-day overlap from the account's last
 *    reconcile checkpoint (or 24h default, clamped to 30 days) and slices it into
 *    `<= 10-day` windows paged at `MAX_TINGEE_PAGE_SIZE` (100) rows per page.
 * 3. Enforces zero-custody refusals (`cashFlowSource === "card"` and non-VND rows
 *    are refused and alerted with zero RPC/ledger writes) and account-binding checks.
 * 4. Calls `give.record_tingee_transaction(..., p_via = 'reconcile')` atomically so
 *    duplicate webhooks, cross-channel statement rows (`paired_existing`), conflicts,
 *    and ambiguous matches never double-count balances.
 * 5. Reports per-account & per-Vietnam-day discrepancies and auto-match rates with
 *    zero PII, zero secrets, and zero raw account numbers in outputs.
 */

export const RECONCILE_DEFAULT_LOOKBACK_MS = 24 * 60 * 60 * 1_000
export const RECONCILE_OVERLAP_MS = 2 * 24 * 60 * 60 * 1_000
export const RECONCILE_MAX_LOOKBACK_MS = 30 * 24 * 60 * 60 * 1_000
export const RECONCILE_MAX_PAGES_PER_WINDOW = 50

const ACTIVE_LINK_PAGE_SIZE = 200
const DB_PAGE_SIZE = 500
const DB_IN_BATCH_SIZE = 200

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
  fetchedCount: number
  recordedCount: number
  duplicateCount: number
  pairedExistingCount: number
  conflictCount: number
  ambiguousCount: number
  cardRefusedCount: number
  nonVndRefusedCount: number
  rejectedCount: number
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
  matchedCount: number
  unmatchedCount: number
  autoMatchRate: number | null
  accounts: TingeeAccountReconcileReport[]
  alerts: TingeeReconcileAlert[]
}

export interface ReconcileTingeeAccountsOptions {
  client: TingeeClient
  now?: Date
  signal?: AbortSignal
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

function parseOptionalInt(raw: string | null | undefined): number | undefined {
  if (!raw) return undefined
  const trimmed = raw.trim()
  if (!/^\d+$/.test(trimmed)) return undefined
  const parsed = Number(trimmed)
  return Number.isSafeInteger(parsed) ? parsed : undefined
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
 * `max(anchor - overlapMs, now - maxLookbackMs)` where `anchor` is the last
 * successful reconcile timestamp (when valid and `<= now`), or `now - defaultLookbackMs`.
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

  const lastMs = lastReconcileAt ? lastReconcileAt.getTime() : Number.NaN
  const anchorMs = Number.isFinite(lastMs) && lastMs <= nowMs ? lastMs : nowMs - defaultLookbackMs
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

async function getLastReconcileAt(db: Db, receivingAccountId: string, signal?: AbortSignal): Promise<Date | null> {
  let query = db
    .from("bank_transaction_sources")
    .select("created_at")
    .eq("receiving_account_id", receivingAccountId)
    .eq("source", "tingee")
    .eq("via", "reconcile")
    .order("created_at", { ascending: false })
    .limit(1)
  if (signal) query = query.abortSignal(signal)
  const { data, error } = await query.maybeSingle()
  if (error) throw new TingeeRpcError("TINGEE_DB_READ_RECONCILE_CHECKPOINT_FAILED", true)
  const createdAt = isPlainRecord(data) && typeof data.created_at === "string" ? data.created_at : null
  if (!createdAt) return null
  const parsed = new Date(createdAt)
  return Number.isFinite(parsed.getTime()) ? parsed : null
}

interface ExistingGiveTingeeSnapshot {
  /** Existing Tingee `source_record_id` -> Vietnam calendar day (`YYYY-MM-DD`). */
  sourceDays: Map<string, string>
  /** Incoming Tingee-sourced `bank_transactions.id` already in Give prior to this run. */
  incomingTxIds: Set<string>
  /** Subset of `incomingTxIds` that already have a `transaction_matches` row. */
  matchedIncomingTxIds: Set<string>
}

async function loadExistingGiveTingeeSnapshot(
  db: Db,
  receivingAccountId: string,
  since: Date,
  until: Date,
  signal?: AbortSignal
): Promise<ExistingGiveTingeeSnapshot> {
  const txRows: Array<{ id: string; direction: string; booked_at: string }> = []
  let offset = 0
  while (true) {
    let query = db
      .from("bank_transactions")
      .select("id, direction, booked_at")
      .eq("receiving_account_id", receivingAccountId)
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
        txRows.push({ id: raw.id, direction: raw.direction, booked_at: raw.booked_at })
      }
    }
    if (batch.length < DB_PAGE_SIZE) break
    offset += batch.length
  }

  const sourceDays = new Map<string, string>()
  const incomingTxIds = new Set<string>()
  const matchedIncomingTxIds = new Set<string>()
  if (txRows.length === 0) {
    return { sourceDays, incomingTxIds, matchedIncomingTxIds }
  }

  const txById = new Map(txRows.map((row) => [row.id, row]))
  const txIds = txRows.map((row) => row.id)

  for (let i = 0; i < txIds.length; i += DB_IN_BATCH_SIZE) {
    const batchIds = txIds.slice(i, i + DB_IN_BATCH_SIZE)
    let srcQuery = db
      .from("bank_transaction_sources")
      .select("bank_transaction_id, source_record_id")
      .eq("receiving_account_id", receivingAccountId)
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
        const day = Number.isFinite(booked.getTime()) ? vietnamCalendarDay(booked) : tx.booked_at.slice(0, 10)
        sourceDays.set(raw.source_record_id.trim(), day)
        if (tx.direction === "in") {
          incomingTxIds.add(tx.id)
        }
      }
    }
  }

  if (incomingTxIds.size > 0) {
    const incomingList = [...incomingTxIds]
    for (let i = 0; i < incomingList.length; i += DB_IN_BATCH_SIZE) {
      const batchIds = incomingList.slice(i, i + DB_IN_BATCH_SIZE)
      let matchQuery = db.from("transaction_matches").select("bank_transaction_id").in("bank_transaction_id", batchIds)
      if (signal) matchQuery = matchQuery.abortSignal(signal)
      const { data: matchData, error: matchError } = await matchQuery
      if (matchError) throw new TingeeRpcError("TINGEE_DB_READ_TX_MATCHES_FAILED", true)
      for (const raw of Array.isArray(matchData) ? matchData : []) {
        if (isPlainRecord(raw) && typeof raw.bank_transaction_id === "string") {
          matchedIncomingTxIds.add(raw.bank_transaction_id)
        }
      }
    }
  }

  return { sourceDays, incomingTxIds, matchedIncomingTxIds }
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
  signal?: AbortSignal
): Promise<{
  health: TingeeLinkHealth
  rawStatus?: string
  lapsedPlan?: boolean
  apiError?: TingeeApiError
}> {
  const merchantId = parseOptionalInt(link.tingeeMerchantId)
  const shopId = parseOptionalInt(link.tingeeShopId)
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
    if (actualMerchant !== "" && actualMerchant !== link.tingeeMerchantId) {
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
  options: {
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
}> {
  const alerts: TingeeReconcileAlert[] = []
  let inactiveDetected = false
  let lapsedPlanDetected = false
  let failed = false

  const lastReconcileAt = await getLastReconcileAt(db, link.receivingAccountId, options.signal)
  const since = computeReconcileSince(now, lastReconcileAt, {
    defaultLookbackMs: options.defaultLookbackMs,
    overlapMs: options.overlapMs,
    maxLookbackMs: options.maxLookbackMs,
  })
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
    fetchedCount: 0,
    recordedCount: 0,
    duplicateCount: 0,
    pairedExistingCount: 0,
    conflictCount: 0,
    ambiguousCount: 0,
    cardRefusedCount: 0,
    nonVndRefusedCount: 0,
    rejectedCount: 0,
    matchedCount: 0,
    unmatchedCount: 0,
    autoMatchRate: null,
    missingInGiveBeforeRun: 0,
    missingInTingee: 0,
    dailyDiscrepancies: [],
  }

  // Step 1: Check link health via Tingee get-va-paging.
  const healthCheck = await checkLinkHealth(client, link, options.signal)
  report.linkHealth = healthCheck.health

  if (healthCheck.health === "error" && healthCheck.apiError) {
    failed = true
    report.error = healthCheck.apiError.code
    if (healthCheck.lapsedPlan) {
      lapsedPlanDetected = true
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
      return { report, alerts, inactiveDetected, lapsedPlanDetected, failed }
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
  const preRun = await loadExistingGiveTingeeSnapshot(db, link.receivingAccountId, since, now, options.signal)
  const trackedIncomingTxIds = new Set<string>(preRun.incomingTxIds)
  const matchedIncomingTxIds = new Set<string>(preRun.matchedIncomingTxIds)

  // Step 3: Fetch all pages across <= 10-day windows from Tingee Open API.
  const merchantId = parseOptionalInt(link.tingeeMerchantId)
  const shopId = parseOptionalInt(link.tingeeShopId)
  const targetAccount = link.linkMode === "va" ? link.vaAccountNumber : link.accountNumber
  const dedupedRows = new Map<string, TingeeApiTransactionRecord>()
  let txFetchError = false

  for (const window of windows) {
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
            skipCount,
            maxResultCount: MAX_TINGEE_PAGE_SIZE,
          },
          options.signal
        )
        pagesFetched += 1
        for (const item of page.items) {
          const txId = item.transactionId.trim()
          if (txId !== "" && !dedupedRows.has(txId)) {
            dedupedRows.set(txId, item)
          }
        }
        skipCount += page.items.length
        if (page.items.length === 0 || skipCount >= page.totalCount || page.items.length < MAX_TINGEE_PAGE_SIZE) {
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
        if (result.contributionId !== null) {
          matchedIncomingTxIds.add(result.bankTransactionId)
        }
      }

      switch (result.outcome) {
        case "recorded":
          report.recordedCount += 1
          if (!preRun.sourceDays.has(normalized.transactionId)) {
            report.missingInGiveBeforeRun += 1
            recordDayDelta(dailyMap, vietnamCalendarDay(normalized.bookedAt), "missingInGiveBeforeRun")
          }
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

  // Step 5: Detect Give Tingee-sourced rows missing from Tingee's response (only when paging completed cleanly).
  if (!txFetchError && !report.truncated) {
    for (const [sourceRecordId, day] of preRun.sourceDays) {
      if (!seenValidTingeeIds.has(sourceRecordId)) {
        report.missingInTingee += 1
        recordDayDelta(dailyMap, day, "missingInTingee")
      }
    }
    if (report.missingInTingee > 0) {
      alerts.push({
        code: "give_tx_missing_in_tingee",
        severity: "warning",
        linkId: link.id,
        receivingAccountId: link.receivingAccountId,
        bankBin: link.bankBin,
        missingCount: report.missingInTingee,
      })
    }
  }

  report.matchedCount = matchedIncomingTxIds.size
  report.unmatchedCount = Math.max(0, trackedIncomingTxIds.size - matchedIncomingTxIds.size)
  report.autoMatchRate = computeRate(report.matchedCount, trackedIncomingTxIds.size)
  report.dailyDiscrepancies = [...dailyMap.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([day, counts]) => ({
      day,
      missingInGiveBeforeRun: counts.missingInGiveBeforeRun,
      missingInTingee: counts.missingInTingee,
    }))

  return { report, alerts, inactiveDetected, lapsedPlanDetected, failed }
}

/**
 * Reconciles every active Tingee link in Give against Tingee Open API v1.
 * Per-account failures are isolated so one broken link never blocks other campaigns.
 */
export async function reconcileTingeeAccounts(
  db: Db,
  options: ReconcileTingeeAccountsOptions
): Promise<TingeeReconcileSummary> {
  const now = options.now ?? new Date()
  const defaultLookbackMs = options.defaultLookbackMs ?? RECONCILE_DEFAULT_LOOKBACK_MS
  const overlapMs = options.overlapMs ?? RECONCILE_OVERLAP_MS
  const maxLookbackMs = options.maxLookbackMs ?? RECONCILE_MAX_LOOKBACK_MS
  const maxPagesPerWindow = options.maxPagesPerWindow ?? RECONCILE_MAX_PAGES_PER_WINDOW

  const links = await listActiveTingeeLinks(db, options.signal)

  const summary: TingeeReconcileSummary = {
    ok: true,
    ranAt: now.toISOString(),
    accountsScanned: links.length,
    accountsFailed: 0,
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
    matchedCount: 0,
    unmatchedCount: 0,
    autoMatchRate: null,
    accounts: [],
    alerts: [],
  }

  for (const link of links) {
    try {
      const outcome = await reconcileSingleLink(db, link, options.client, now, {
        defaultLookbackMs,
        overlapMs,
        maxLookbackMs,
        maxPagesPerWindow,
        signal: options.signal,
      })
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
      summary.matchedCount += r.matchedCount
      summary.unmatchedCount += r.unmatchedCount
    } catch (error) {
      summary.accountsFailed += 1
      const reason = error instanceof TingeeRpcError ? error.code : "ACCOUNT_RECONCILE_FAILED"
      const fallbackSince = computeReconcileSince(now, null, {
        defaultLookbackMs,
        overlapMs,
        maxLookbackMs,
      })
      summary.accounts.push({
        linkId: link.id,
        receivingAccountId: link.receivingAccountId,
        bankBin: link.bankBin,
        linkHealth: "error",
        windowStart: fallbackSince.toISOString(),
        windowEnd: now.toISOString(),
        windowsFetched: 0,
        truncated: false,
        fetchedCount: 0,
        recordedCount: 0,
        duplicateCount: 0,
        pairedExistingCount: 0,
        conflictCount: 0,
        ambiguousCount: 0,
        cardRefusedCount: 0,
        nonVndRefusedCount: 0,
        rejectedCount: 0,
        matchedCount: 0,
        unmatchedCount: 0,
        autoMatchRate: null,
        missingInGiveBeforeRun: 0,
        missingInTingee: 0,
        dailyDiscrepancies: [],
        error: reason,
      })
      summary.alerts.push({
        code: "rpc_error",
        severity: "error",
        linkId: link.id,
        receivingAccountId: link.receivingAccountId,
        bankBin: link.bankBin,
        reason,
      })
    }
  }

  summary.autoMatchRate = computeRate(summary.matchedCount, summary.matchedCount + summary.unmatchedCount)
  return summary
}
