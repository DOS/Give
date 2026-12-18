import "server-only"

import { isFinanceOrAdminStrict } from "@/lib/admin-ops-health-workbench"
import type { Db } from "@/lib/campaigns"
import { isSessionRejected } from "@/server/contributions"

import { isTingeeConfigured } from "./config"

/**
 * Caller-authenticated M2 Tingee live SLA metrics aggregator (DOS/Give#892).
 *
 * Security, privacy & reliability invariants:
 * - Uses caller-authenticated `dbAs(session.accessToken)` ONLY (ZERO `dbService()`).
 * - Verifies `isFinanceOrAdminStrict(db)` before querying any table and throws
 *   `TingeeSlaAccessError` for unauthorized callers (strictly fail-closed by
 *   default; callers may pass `{ verifiedFinanceOrAdmin: true }` ONLY
 *   immediately after verifying `isFinanceOrAdminStrict(db)` on the same `dbAs`
 *   client to avoid a duplicate RPC round-trip).
 * - Selects explicit, minimal, zero-PII columns ONLY — NEVER selects `*`,
 *   `session_nonce`, `tingee_credentials`, bank account numbers, transfer
 *   descriptions, counterparty fields, or raw payloads.
 * - Always rethrows expired/invalid JWT errors (`PGRST301`/`PGRST303`) so
 *   `/admin/inbound` redirects cleanly to login.
 * - Degrades cleanly on Safe Mode (`!isTingeeConfigured()`), pre-migration
 *   missing tables (`42P01`/`PGRST205`), and unexpected non-auth DB errors
 *   (fail-closed `availability: "error"`, never fabricating healthy numbers).
 * - Every DB read is strictly bounded (`SLA_MAX_*_SCAN`) and batched
 *   (`SLA_IN_BATCH_SIZE`) with explicit `isTruncated` flags.
 */

export const TINGEE_SLA_TARGET_SECONDS = 60
export const TINGEE_SLA_MAX_LINKS_SCAN = 1_000
export const TINGEE_SLA_MAX_TX_SCAN = 2_000
export const TINGEE_SLA_MAX_ALERTS_SCAN = 500
export const TINGEE_SLA_DB_PAGE_SIZE = 500
export const TINGEE_SLA_IN_BATCH_SIZE = 200
export const TINGEE_SLA_BATCH_CONCURRENCY = 4
const TINGEE_SLA_MAX_SOURCE_PAGES_PER_BATCH = 10

const DAY_MS = 24 * 60 * 60 * 1_000
const PRE_MIGRATION_TABLE_CODES = new Set(["42P01", "PGRST205"])
const SAFE_ERROR_CODE_RE = /^[A-Za-z0-9_.-]{1,64}$/

const SLA_LINK_COLUMNS = "id, link_mode, status"
const SLA_ALERT_COLUMNS = "id, severity"
const SLA_TX_COLUMNS = "id, booked_at, booked_date_only, recorded_at, source"
const SLA_SOURCE_COLUMNS = "bank_transaction_id, source, via, created_at"
const SLA_MATCH_COLUMNS = "bank_transaction_id, matched_by, matched_at"

export type TingeeSlaWindowKey = "7d" | "30d"

export type TingeeSlaAvailability = "live" | "safe_mode" | "schema_unavailable" | "error"

export class TingeeSlaAccessError extends Error {
  constructor() {
    super("TINGEE_SLA_FORBIDDEN")
    this.name = "TingeeSlaAccessError"
  }
}

export interface TingeeSlaLinkStatusCounts {
  total: number
  active: number
  pending: number
  failed: number
  paused: number
}

export interface TingeeSlaLinkHealth extends TingeeSlaLinkStatusCounts {
  byMode: {
    realAccount: TingeeSlaLinkStatusCounts
    va: TingeeSlaLinkStatusCounts
  }
  isTruncated: boolean
}

export interface TingeeSlaAlertSummary {
  openCount: number
  errorCount: number
  warningCount: number
  isTruncated: boolean
}

export interface TingeeSlaLatencyMetrics {
  sampleCount: number
  p50Seconds: number | null
  p95Seconds: number | null
  withinSlaCount: number
  withinSlaRate: number | null
  targetSeconds: number
}

export interface TingeeSlaSourceCoverage {
  tingeeOnly: number
  statementOnly: number
  crossPaired: number
  other: number
  tingeeViaWebhook: number
  tingeeViaReconcile: number
}

export interface TingeeSlaWindowMetrics {
  windowDays: 7 | 30
  since: string
  until: string
  incomingCount: number
  tingeeIncomingCount: number
  matchedCount: number
  autoMatchedCount: number
  manualMatchedCount: number
  unmatchedCount: number
  autoMatchRate: number | null
  autoShareOfMatchedRate: number | null
  latency: TingeeSlaLatencyMetrics
  sourceCoverage: TingeeSlaSourceCoverage
  isTruncated: boolean
}

export interface TingeeSlaMetrics {
  availability: TingeeSlaAvailability
  generatedAt: string
  missingTables: string[]
  errorCode: string | null
  links: TingeeSlaLinkHealth
  alerts: TingeeSlaAlertSummary
  windows: Record<TingeeSlaWindowKey, TingeeSlaWindowMetrics>
}

export interface FetchTingeeSlaMetricsOptions {
  /** Override current timestamp (defaults to `new Date()`). */
  now?: Date
  /** Override Tingee configuration check (defaults to `isTingeeConfigured`). */
  isConfigured?: () => boolean
  /**
   * Caller-verified RBAC attestation (defaults to `false`, strictly fail-closed).
   * Pass `true` ONLY immediately after the caller has verified
   * `await isFinanceOrAdminStrict(db)` on the exact same `dbAs(session.accessToken)`
   * client to avoid a duplicate RPC round-trip.
   */
  verifiedFinanceOrAdmin?: boolean
  /** Override bounded scan limits for unit testing. */
  maxLinksScan?: number
  maxTxScan?: number
  maxAlertsScan?: number
  dbPageSize?: number
  inBatchSize?: number
  /** Bounded per-table ID-chunk concurrency (clamped to `1..TINGEE_SLA_BATCH_CONCURRENCY`). */
  batchConcurrency?: number
}

export interface RawSlaLinkRow {
  id: string
  link_mode: string
  status: string
}

export interface RawSlaAlertRow {
  id: string
  severity: string
}

export interface RawSlaBankTxRow {
  id: string
  booked_at: string
  booked_date_only: boolean
  recorded_at: string | null
  source: string | null
}

export interface RawSlaSourceRow {
  bank_transaction_id: string
  source: string
  via: string | null
  created_at: string | null
}

export interface RawSlaMatchRow {
  bank_transaction_id: string
  matched_by: string
  matched_at: string | null
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

function extractErrorCode(error: unknown): string | null {
  if (!isPlainRecord(error)) return null
  if (typeof error.code !== "string") return null
  const trimmed = error.code.trim()
  return trimmed !== "" ? trimmed : null
}

function sanitizeErrorCode(error: unknown): string {
  const code = extractErrorCode(error)
  if (code && SAFE_ERROR_CODE_RE.test(code)) return code
  return "DB_ERROR"
}

function isMissingRelationError(error: unknown): boolean {
  const code = extractErrorCode(error)
  return code !== null && PRE_MIGRATION_TABLE_CODES.has(code)
}

function clampPositiveInt(raw: number | undefined, fallback: number): number {
  if (typeof raw !== "number" || !Number.isFinite(raw)) return fallback
  return Math.max(1, Math.floor(raw))
}

function emptyLinkStatusCounts(): TingeeSlaLinkStatusCounts {
  return { total: 0, active: 0, pending: 0, failed: 0, paused: 0 }
}

function emptyLinkHealth(): TingeeSlaLinkHealth {
  return {
    ...emptyLinkStatusCounts(),
    byMode: {
      realAccount: emptyLinkStatusCounts(),
      va: emptyLinkStatusCounts(),
    },
    isTruncated: false,
  }
}

function emptyAlertSummary(): TingeeSlaAlertSummary {
  return { openCount: 0, errorCount: 0, warningCount: 0, isTruncated: false }
}

function emptyWindowMetrics(windowDays: 7 | 30, now: Date): TingeeSlaWindowMetrics {
  const since = new Date(now.getTime() - windowDays * DAY_MS)
  return {
    windowDays,
    since: since.toISOString(),
    until: now.toISOString(),
    incomingCount: 0,
    tingeeIncomingCount: 0,
    matchedCount: 0,
    autoMatchedCount: 0,
    manualMatchedCount: 0,
    unmatchedCount: 0,
    autoMatchRate: null,
    autoShareOfMatchedRate: null,
    latency: {
      sampleCount: 0,
      p50Seconds: null,
      p95Seconds: null,
      withinSlaCount: 0,
      withinSlaRate: null,
      targetSeconds: TINGEE_SLA_TARGET_SECONDS,
    },
    sourceCoverage: {
      tingeeOnly: 0,
      statementOnly: 0,
      crossPaired: 0,
      other: 0,
      tingeeViaWebhook: 0,
      tingeeViaReconcile: 0,
    },
    isTruncated: false,
  }
}

/** Creates an empty, zero-PII SLA metrics snapshot for Safe Mode or degraded states. */
export function createEmptyTingeeSlaMetrics(
  availability: TingeeSlaAvailability,
  now: Date = new Date(),
  options: { missingTables?: string[]; errorCode?: string | null } = {}
): TingeeSlaMetrics {
  return {
    availability,
    generatedAt: now.toISOString(),
    missingTables: [...(options.missingTables ?? [])],
    errorCode: options.errorCode ?? null,
    links: emptyLinkHealth(),
    alerts: emptyAlertSummary(),
    windows: {
      "7d": emptyWindowMetrics(7, now),
      "30d": emptyWindowMetrics(30, now),
    },
  }
}

/** Computes a bounded `[0, 1]` rate rounded to 4 decimals (`0.9525` = `95.25%`), or `null` when `total <= 0`. */
export function computeSlaRate(numerator: number, total: number): number | null {
  if (total <= 0 || !Number.isFinite(numerator) || !Number.isFinite(total)) return null
  const clamped = Math.max(0, Math.min(numerator, total))
  return Math.round((clamped / total) * 10_000) / 10_000
}

/**
 * Computes linear-interpolated percentile (R-7 / Excel `PERCENTILE.INC`) over
 * finite numeric samples, rounded to 1 decimal place. Returns `null` when empty.
 */
export function computePercentileSeconds(samples: readonly number[], percentile: number): number | null {
  const valid = samples.filter((v) => typeof v === "number" && Number.isFinite(v) && v >= 0).sort((a, b) => a - b)
  if (valid.length === 0) return null
  const clampedP = Math.max(0, Math.min(1, percentile))
  const idx = clampedP * (valid.length - 1)
  const lo = Math.floor(idx)
  const hi = Math.ceil(idx)
  const value = lo === hi ? valid[lo] : valid[lo] + (valid[hi] - valid[lo]) * (idx - lo)
  return Math.round(value * 10) / 10
}

function recordLinkStatus(bucket: TingeeSlaLinkStatusCounts, status: string): void {
  bucket.total += 1
  if (status === "active") {
    bucket.active += 1
  } else if (status === "pending") {
    bucket.pending += 1
  } else if (status === "failed") {
    bucket.failed += 1
  } else if (status === "unlinked" || status === "paused") {
    bucket.paused += 1
  }
}

/** Aggregates link status & mode (`real_account` vs `va`) counts from bounded `give.tingee_links` rows. */
export function aggregateLinkHealth(rows: readonly RawSlaLinkRow[], isTruncated: boolean): TingeeSlaLinkHealth {
  const health = emptyLinkHealth()
  health.isTruncated = isTruncated
  for (const row of rows) {
    recordLinkStatus(health, row.status)
    if (row.link_mode === "va") {
      recordLinkStatus(health.byMode.va, row.status)
    } else if (row.link_mode === "real_account") {
      recordLinkStatus(health.byMode.realAccount, row.status)
    }
  }
  return health
}

function aggregateWindow(
  windowDays: 7 | 30,
  now: Date,
  txRows: readonly RawSlaBankTxRow[],
  sourcesByTx: ReadonlyMap<string, { sources: Set<string>; tingeeVias: Set<string> }>,
  matchesByTx: ReadonlyMap<string, { matchedBy: "auto_reference" | "manual"; matchedAtMs: number | null }>,
  isTruncated: boolean
): TingeeSlaWindowMetrics {
  const sinceMs = now.getTime() - windowDays * DAY_MS
  const metrics = emptyWindowMetrics(windowDays, now)
  metrics.isTruncated = isTruncated

  const latencySamples: number[] = []

  for (const tx of txRows) {
    const bookedMs = Date.parse(tx.booked_at)
    if (!Number.isFinite(bookedMs) || bookedMs < sinceMs) continue

    metrics.incomingCount += 1

    const srcInfo = sourcesByTx.get(tx.id)
    const hasTingee = srcInfo?.sources.has("tingee") === true
    const hasStatement = srcInfo?.sources.has("statement_import") === true || tx.source === "statement_import"

    if (hasTingee) {
      metrics.tingeeIncomingCount += 1
      if (srcInfo?.tingeeVias.has("webhook")) {
        metrics.sourceCoverage.tingeeViaWebhook += 1
      } else if (srcInfo?.tingeeVias.has("reconcile")) {
        metrics.sourceCoverage.tingeeViaReconcile += 1
      }
    }

    if (hasTingee && hasStatement) {
      metrics.sourceCoverage.crossPaired += 1
    } else if (hasTingee) {
      metrics.sourceCoverage.tingeeOnly += 1
    } else if (hasStatement) {
      metrics.sourceCoverage.statementOnly += 1
    } else {
      metrics.sourceCoverage.other += 1
    }

    const match = matchesByTx.get(tx.id)
    if (match) {
      metrics.matchedCount += 1
      if (match.matchedBy === "auto_reference") {
        metrics.autoMatchedCount += 1

        // Measure confirmation latency for Tingee-originated auto-matches with
        // full timestamp precision (skip date-only rows and legacy statement-first rows).
        if (hasTingee && !tx.booked_date_only && tx.source !== "statement_import") {
          const confirmedMs = match.matchedAtMs ?? (tx.recorded_at ? Date.parse(tx.recorded_at) : Number.NaN)
          if (Number.isFinite(confirmedMs)) {
            const deltaSeconds = Math.max(0, (confirmedMs - bookedMs) / 1_000)
            latencySamples.push(deltaSeconds)
          }
        }
      } else {
        metrics.manualMatchedCount += 1
      }
    }
  }

  metrics.unmatchedCount = Math.max(0, metrics.incomingCount - metrics.matchedCount)
  metrics.autoMatchRate = computeSlaRate(metrics.autoMatchedCount, metrics.incomingCount)
  metrics.autoShareOfMatchedRate = computeSlaRate(metrics.autoMatchedCount, metrics.matchedCount)

  if (latencySamples.length > 0) {
    const withinSlaCount = latencySamples.filter((s) => s <= TINGEE_SLA_TARGET_SECONDS).length
    metrics.latency = {
      sampleCount: latencySamples.length,
      p50Seconds: computePercentileSeconds(latencySamples, 0.5),
      p95Seconds: computePercentileSeconds(latencySamples, 0.95),
      withinSlaCount,
      withinSlaRate: computeSlaRate(withinSlaCount, latencySamples.length),
      targetSeconds: TINGEE_SLA_TARGET_SECONDS,
    }
  }

  return metrics
}

/**
 * Pure aggregator for unit testing and server composition.
 */
export function aggregateTingeeSlaMetrics(input: {
  now: Date
  links: readonly RawSlaLinkRow[]
  linksTruncated: boolean
  alerts: readonly RawSlaAlertRow[]
  alertsOpenCount: number
  alertsTruncated: boolean
  transactions: readonly RawSlaBankTxRow[]
  transactionsTruncated: boolean
  sources: readonly RawSlaSourceRow[]
  matches: readonly RawSlaMatchRow[]
  missingTables?: readonly string[]
}): TingeeSlaMetrics {
  const sourcesByTx = new Map<string, { sources: Set<string>; tingeeVias: Set<string> }>()
  for (const row of input.sources) {
    let entry = sourcesByTx.get(row.bank_transaction_id)
    if (!entry) {
      entry = { sources: new Set<string>(), tingeeVias: new Set<string>() }
      sourcesByTx.set(row.bank_transaction_id, entry)
    }
    entry.sources.add(row.source)
    if (row.source === "tingee" && row.via) {
      entry.tingeeVias.add(row.via)
    }
  }

  const matchesByTx = new Map<string, { matchedBy: "auto_reference" | "manual"; matchedAtMs: number | null }>()
  for (const row of input.matches) {
    if (row.matched_by !== "auto_reference" && row.matched_by !== "manual") continue
    const parsedMatchedAt = row.matched_at ? Date.parse(row.matched_at) : Number.NaN
    const matchedAtMs = Number.isFinite(parsedMatchedAt) ? parsedMatchedAt : null
    if (!matchesByTx.has(row.bank_transaction_id)) {
      matchesByTx.set(row.bank_transaction_id, { matchedBy: row.matched_by, matchedAtMs })
    }
  }

  const since7dMs = input.now.getTime() - 7 * DAY_MS
  let oldestRetainedMs = Number.POSITIVE_INFINITY
  for (const tx of input.transactions) {
    const bookedMs = Date.parse(tx.booked_at)
    if (Number.isFinite(bookedMs) && bookedMs < oldestRetainedMs) {
      oldestRetainedMs = bookedMs
    }
  }
  const truncated7d = input.transactionsTruncated && oldestRetainedMs >= since7dMs

  let errorCount = 0
  let warningCount = 0
  for (const alert of input.alerts) {
    if (alert.severity === "error") {
      errorCount += 1
    } else if (alert.severity === "warning") {
      warningCount += 1
    }
  }

  const missingTables = [...new Set(input.missingTables ?? [])]
  const availability: TingeeSlaAvailability = missingTables.length > 0 ? "schema_unavailable" : "live"

  return {
    availability,
    generatedAt: input.now.toISOString(),
    missingTables,
    errorCode: null,
    links: aggregateLinkHealth(input.links, input.linksTruncated),
    alerts: {
      openCount: Math.max(input.alertsOpenCount, input.alerts.length),
      errorCount,
      warningCount,
      isTruncated: input.alertsTruncated,
    },
    windows: {
      "7d": aggregateWindow(7, input.now, input.transactions, sourcesByTx, matchesByTx, truncated7d),
      "30d": aggregateWindow(30, input.now, input.transactions, sourcesByTx, matchesByTx, input.transactionsTruncated),
    },
  }
}

function parseLinkRows(data: unknown): RawSlaLinkRow[] {
  if (!Array.isArray(data)) return []
  const rows: RawSlaLinkRow[] = []
  for (const raw of data) {
    if (!isPlainRecord(raw)) continue
    const id = typeof raw.id === "string" ? raw.id.trim() : ""
    const linkMode = typeof raw.link_mode === "string" ? raw.link_mode.trim() : ""
    const status = typeof raw.status === "string" ? raw.status.trim() : ""
    if (!id || !status) continue
    rows.push({ id, link_mode: linkMode, status })
  }
  return rows
}

function parseAlertRows(data: unknown): RawSlaAlertRow[] {
  if (!Array.isArray(data)) return []
  const rows: RawSlaAlertRow[] = []
  for (const raw of data) {
    if (!isPlainRecord(raw)) continue
    const id = typeof raw.id === "string" ? raw.id.trim() : ""
    const severity = typeof raw.severity === "string" ? raw.severity.trim() : ""
    if (!id) continue
    rows.push({ id, severity })
  }
  return rows
}

function parseBankTxRows(data: unknown): RawSlaBankTxRow[] {
  if (!Array.isArray(data)) return []
  const rows: RawSlaBankTxRow[] = []
  for (const raw of data) {
    if (!isPlainRecord(raw)) continue
    const id = typeof raw.id === "string" ? raw.id.trim() : ""
    const bookedAt = typeof raw.booked_at === "string" ? raw.booked_at.trim() : ""
    if (!id || !bookedAt) continue
    rows.push({
      id,
      booked_at: bookedAt,
      booked_date_only: raw.booked_date_only === true,
      recorded_at: typeof raw.recorded_at === "string" ? raw.recorded_at.trim() : null,
      source: typeof raw.source === "string" ? raw.source.trim() : null,
    })
  }
  return rows
}

function parseSourceRows(data: unknown): RawSlaSourceRow[] {
  if (!Array.isArray(data)) return []
  const rows: RawSlaSourceRow[] = []
  for (const raw of data) {
    if (!isPlainRecord(raw)) continue
    const txId = typeof raw.bank_transaction_id === "string" ? raw.bank_transaction_id.trim() : ""
    const source = typeof raw.source === "string" ? raw.source.trim() : ""
    if (!txId || !source) continue
    rows.push({
      bank_transaction_id: txId,
      source,
      via: typeof raw.via === "string" ? raw.via.trim() : null,
      created_at: typeof raw.created_at === "string" ? raw.created_at.trim() : null,
    })
  }
  return rows
}

function parseMatchRows(data: unknown): RawSlaMatchRow[] {
  if (!Array.isArray(data)) return []
  const rows: RawSlaMatchRow[] = []
  for (const raw of data) {
    if (!isPlainRecord(raw)) continue
    const txId = typeof raw.bank_transaction_id === "string" ? raw.bank_transaction_id.trim() : ""
    const matchedBy = typeof raw.matched_by === "string" ? raw.matched_by.trim() : ""
    if (!txId || !matchedBy) continue
    rows.push({
      bank_transaction_id: txId,
      matched_by: matchedBy,
      matched_at: typeof raw.matched_at === "string" ? raw.matched_at.trim() : null,
    })
  }
  return rows
}

type QueryOutcome<T> =
  { kind: "ok"; data: T; count: number | null } | { kind: "missing"; table: string } | { kind: "error"; code: string }

function classifyQueryError(table: string, error: unknown): QueryOutcome<never> {
  if (isSessionRejected(error)) {
    throw error
  }
  if (isMissingRelationError(error)) {
    return { kind: "missing", table }
  }
  const code = sanitizeErrorCode(error)
  console.error(`tingee sla-metrics: ${table} query failed (${code})`)
  return { kind: "error", code }
}

async function queryTingeeLinks(db: Db, limit: number, dbPageSize: number): Promise<QueryOutcome<RawSlaLinkRow[]>> {
  const targetRows = limit + 1
  const collected: RawSlaLinkRow[] = []
  let offset = 0

  while (collected.length < targetRows) {
    const pageSize = Math.min(dbPageSize, targetRows - collected.length)
    const { data, error } = await db
      .from("tingee_links")
      .select(SLA_LINK_COLUMNS)
      .order("id", { ascending: true })
      .range(offset, offset + pageSize - 1)
    if (error) return classifyQueryError("tingee_links", error)
    const rawCount = Array.isArray(data) ? data.length : 0
    collected.push(...parseLinkRows(data))
    if (rawCount < pageSize) break
    offset += rawCount
  }

  return { kind: "ok", data: collected, count: null }
}

async function queryOpenAlerts(db: Db, limit: number): Promise<QueryOutcome<RawSlaAlertRow[]>> {
  const { data, error, count } = await db
    .from("tingee_reconcile_alerts")
    .select(SLA_ALERT_COLUMNS, { count: "exact" })
    .is("dismissed_at", null)
    .order("last_seen_at", { ascending: false })
    .order("id", { ascending: false })
    .limit(limit + 1)
  if (error) return classifyQueryError("tingee_reconcile_alerts", error)
  return { kind: "ok", data: parseAlertRows(data), count: typeof count === "number" ? count : null }
}

async function queryRecentIncomingTransactions(
  db: Db,
  sinceIso: string,
  limit: number,
  dbPageSize: number
): Promise<QueryOutcome<RawSlaBankTxRow[]>> {
  const targetRows = limit + 1
  const collected: RawSlaBankTxRow[] = []
  let offset = 0

  while (collected.length < targetRows) {
    const pageSize = Math.min(dbPageSize, targetRows - collected.length)
    const { data, error } = await db
      .from("bank_transactions")
      .select(SLA_TX_COLUMNS)
      .eq("direction", "in")
      .gte("booked_at", sinceIso)
      .order("booked_at", { ascending: false })
      .order("id", { ascending: false })
      .range(offset, offset + pageSize - 1)
    if (error) return classifyQueryError("bank_transactions", error)
    const rawCount = Array.isArray(data) ? data.length : 0
    collected.push(...parseBankTxRows(data))
    if (rawCount < pageSize) break
    offset += rawCount
  }

  return { kind: "ok", data: collected, count: null }
}

function chunkIds(ids: readonly string[], batchSize: number): string[][] {
  const chunks: string[][] = []
  for (let i = 0; i < ids.length; i += batchSize) {
    chunks.push(ids.slice(i, i + batchSize))
  }
  return chunks
}

/**
 * Runs ID-chunk queries with bounded concurrency while preserving exact batch-index
 * ordering, fail-closed error precedence, short-circuiting of queued batches, and
 * guaranteed rethrow of `isSessionRejected` (`PGRST301`/`PGRST303`) errors.
 */
async function runBoundedBatches<T>(
  batches: readonly string[][],
  concurrency: number,
  worker: (batch: string[]) => Promise<QueryOutcome<T[]>>
): Promise<QueryOutcome<T[]>> {
  if (batches.length === 0) {
    return { kind: "ok", data: [], count: null }
  }

  const workerCount = Math.min(Math.max(1, concurrency), batches.length)
  const outcomes: Array<QueryOutcome<T[]> | undefined> = new Array(batches.length)
  let nextIndex = 0
  let stop = false
  let hasThrown = false
  let firstThrown: unknown = null

  const runWorker = async (): Promise<void> => {
    while (!stop) {
      const idx = nextIndex
      if (idx >= batches.length) return
      nextIndex += 1
      try {
        const outcome = await worker(batches[idx])
        outcomes[idx] = outcome
        if (outcome.kind !== "ok") {
          stop = true
        }
      } catch (error) {
        stop = true
        if (!hasThrown || (isSessionRejected(error) && !isSessionRejected(firstThrown))) {
          firstThrown = error
          hasThrown = true
        }
        return
      }
    }
  }

  await Promise.all(Array.from({ length: workerCount }, () => runWorker()))

  if (hasThrown) {
    throw firstThrown
  }

  let firstMissing: QueryOutcome<T[]> | null = null
  for (let idx = 0; idx < outcomes.length; idx += 1) {
    const outcome = outcomes[idx]
    if (!outcome) continue
    if (outcome.kind === "error") return outcome
    if (outcome.kind === "missing" && firstMissing === null) firstMissing = outcome
  }
  if (firstMissing !== null) return firstMissing

  const allRows: T[] = []
  for (let idx = 0; idx < outcomes.length; idx += 1) {
    const outcome = outcomes[idx]
    if (outcome?.kind === "ok") {
      allRows.push(...outcome.data)
    }
  }
  return { kind: "ok", data: allRows, count: null }
}

async function queryTransactionSourcesBatched(
  db: Db,
  txIds: readonly string[],
  batchSize: number,
  dbPageSize: number,
  concurrency: number
): Promise<QueryOutcome<RawSlaSourceRow[]>> {
  const batches = chunkIds(txIds, batchSize)
  return runBoundedBatches(batches, concurrency, async (batch) => {
    const rows: RawSlaSourceRow[] = []
    let offset = 0
    for (let page = 0; page < TINGEE_SLA_MAX_SOURCE_PAGES_PER_BATCH; page += 1) {
      const { data, error } = await db
        .from("bank_transaction_sources")
        .select(SLA_SOURCE_COLUMNS)
        .in("bank_transaction_id", batch)
        .order("id", { ascending: true })
        .range(offset, offset + dbPageSize - 1)
      if (error) return classifyQueryError("bank_transaction_sources", error)
      const rawCount = Array.isArray(data) ? data.length : 0
      rows.push(...parseSourceRows(data))
      if (rawCount < dbPageSize) break
      offset += rawCount
    }
    return { kind: "ok", data: rows, count: null }
  })
}

async function queryTransactionMatchesBatched(
  db: Db,
  txIds: readonly string[],
  batchSize: number,
  concurrency: number
): Promise<QueryOutcome<RawSlaMatchRow[]>> {
  const batches = chunkIds(txIds, batchSize)
  return runBoundedBatches(batches, concurrency, async (batch) => {
    const { data, error } = await db
      .from("transaction_matches")
      .select(SLA_MATCH_COLUMNS)
      .in("bank_transaction_id", batch)
    if (error) return classifyQueryError("transaction_matches", error)
    return { kind: "ok", data: parseMatchRows(data), count: null }
  })
}

/**
 * Fetches bounded, zero-PII M2 Tingee SLA health metrics via caller-authenticated
 * `dbAs(session.accessToken)`. Verifies `isFinanceOrAdminStrict(db)` by default
 * (fail-closed) unless `options.verifiedFinanceOrAdmin === true`.
 */
export async function fetchTingeeSlaMetrics(
  db: Db,
  options: FetchTingeeSlaMetricsOptions = {}
): Promise<TingeeSlaMetrics> {
  const now = options.now ?? new Date()
  if (options.verifiedFinanceOrAdmin !== true) {
    const allowed = await isFinanceOrAdminStrict(db)
    if (!allowed) {
      throw new TingeeSlaAccessError()
    }
  }

  const checkConfigured = options.isConfigured ?? isTingeeConfigured
  if (!checkConfigured()) {
    return createEmptyTingeeSlaMetrics("safe_mode", now)
  }

  const maxLinksScan = clampPositiveInt(options.maxLinksScan, TINGEE_SLA_MAX_LINKS_SCAN)
  const maxTxScan = clampPositiveInt(options.maxTxScan, TINGEE_SLA_MAX_TX_SCAN)
  const maxAlertsScan = clampPositiveInt(options.maxAlertsScan, TINGEE_SLA_MAX_ALERTS_SCAN)
  const dbPageSize = Math.min(clampPositiveInt(options.dbPageSize, TINGEE_SLA_DB_PAGE_SIZE), 1_000)
  const inBatchSize = Math.min(clampPositiveInt(options.inBatchSize, TINGEE_SLA_IN_BATCH_SIZE), dbPageSize)
  const batchConcurrency = Math.min(
    clampPositiveInt(options.batchConcurrency, TINGEE_SLA_BATCH_CONCURRENCY),
    TINGEE_SLA_BATCH_CONCURRENCY
  )

  const since30dIso = new Date(now.getTime() - 30 * DAY_MS).toISOString()

  const [linksRes, alertsRes, txRes] = await Promise.all([
    queryTingeeLinks(db, maxLinksScan, dbPageSize),
    queryOpenAlerts(db, maxAlertsScan),
    queryRecentIncomingTransactions(db, since30dIso, maxTxScan, dbPageSize),
  ])

  const missingTables: string[] = []
  let firstErrorCode: string | null = null

  for (const res of [linksRes, alertsRes, txRes]) {
    if (res.kind === "missing") missingTables.push(res.table)
    if (res.kind === "error" && firstErrorCode === null) firstErrorCode = res.code
  }

  if (firstErrorCode !== null) {
    return createEmptyTingeeSlaMetrics("error", now, { errorCode: firstErrorCode })
  }

  const rawLinks = linksRes.kind === "ok" ? linksRes.data : []
  const linksTruncated = rawLinks.length > maxLinksScan
  const links = linksTruncated ? rawLinks.slice(0, maxLinksScan) : rawLinks

  const rawAlerts = alertsRes.kind === "ok" ? alertsRes.data : []
  const alertsCount = alertsRes.kind === "ok" ? alertsRes.count : null
  const alertsTruncated = rawAlerts.length > maxAlertsScan || (alertsCount !== null && alertsCount > maxAlertsScan)
  const alerts = rawAlerts.length > maxAlertsScan ? rawAlerts.slice(0, maxAlertsScan) : rawAlerts
  const alertsOpenCount = alertsCount ?? alerts.length

  const rawTxs = txRes.kind === "ok" ? txRes.data : []
  const transactionsTruncated = rawTxs.length > maxTxScan
  const transactions = transactionsTruncated ? rawTxs.slice(0, maxTxScan) : rawTxs

  let sources: RawSlaSourceRow[] = []
  let matches: RawSlaMatchRow[] = []

  if (transactions.length > 0) {
    const txIds = transactions.map((tx) => tx.id)
    const [sourcesRes, matchesRes] = await Promise.all([
      queryTransactionSourcesBatched(db, txIds, inBatchSize, dbPageSize, batchConcurrency),
      queryTransactionMatchesBatched(db, txIds, inBatchSize, batchConcurrency),
    ])

    for (const res of [sourcesRes, matchesRes]) {
      if (res.kind === "missing") missingTables.push(res.table)
      if (res.kind === "error" && firstErrorCode === null) firstErrorCode = res.code
    }

    if (firstErrorCode !== null) {
      return createEmptyTingeeSlaMetrics("error", now, { errorCode: firstErrorCode })
    }

    sources = sourcesRes.kind === "ok" ? sourcesRes.data : []
    matches = matchesRes.kind === "ok" ? matchesRes.data : []
  }

  return aggregateTingeeSlaMetrics({
    now,
    links,
    linksTruncated,
    alerts,
    alertsOpenCount,
    alertsTruncated,
    transactions,
    transactionsTruncated,
    sources,
    matches,
    missingTables,
  })
}
