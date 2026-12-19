import type { Db } from "./campaigns"
import { buildCsv, csvFilenameSlug, type CsvCell } from "./csv"
import {
  countEmailsByStatus,
  listDeadEmails,
  listHeldEmails,
  listRetryingEmails,
  maskEmail,
  OUTBOX_KIND_LABELS,
  OUTBOX_STATUS_LABELS,
  outboxExpiresAt,
  outboxMaxAgeDays,
  THROTTLE_HOLD_PREFIX,
  type OutboxRow,
} from "./email-outbox"
import {
  INBOUND_CHANNEL_LABELS,
  listParkedInbound,
  parkedReasonLabel,
  statementEventRef,
  type ParkedInboundEvent,
} from "./inbound"
import { FINANCE_ROLES } from "./receiving-accounts"
import { accountLabels, isUploadCode } from "./statement-import"

/**
 * Shared pure Operations Health Monitor 2.0 workbench layer for
 * `/admin/emails` (+ `/admin/emails/export`) and
 * `/admin/inbound` (+ `/admin/inbound/export`) (DOS/Give#467).
 *
 * Security & privacy invariants:
 * - Strict RBAC helpers (`isAdminOnlyStrict`, `isFinanceOrAdminStrict`) run
 *   against caller-authenticated `dbAs(session.accessToken)` and throw on
 *   PostgREST/JWT/DB errors so expired JWTs (`PGRST301`/`PGRST303`) cleanly
 *   redirect to login (pages) or return `401` (exports), and outages fail
 *   closed instead of fabricating empty/0 health dashboards.
 * - Email outbox reads use `dbService()` ONLY AFTER `isAdminOnlyStrict` passes.
 * - Recipient email addresses are ALWAYS masked via `maskEmail` (and inline
 *   emails inside `last_error` are also masked) — raw email addresses are
 *   NEVER retained on monitor items, rendered in UI, or serialized in CSV.
 * - Inbound parked events are read strictly via caller-authenticated `dbAs`
 *   (ZERO `dbService()`), carrying zero raw payloads and zero admin audit rows
 *   in the shared export/summary layer.
 * - Both CSV serializers emit UTF-8 BOM, RFC-4180 CRLF quoting, and formula
 *   neutralization covering `=`, `+`, `-`, `@`, `\t`, `\r`, and `\n`.
 */

export const OPS_EXPORT_PRIVATE_HEADERS = {
  "Cache-Control": "private, no-store, max-age=0",
  Pragma: "no-cache",
  Vary: "Cookie",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer",
  "X-Robots-Tag": "noindex, nofollow",
} as const

export const EMAIL_EXPIRING_SOON_HOURS = 24
const EMAIL_EXPIRING_SOON_MS = EMAIL_EXPIRING_SOON_HOURS * 60 * 60 * 1000
const HOUR_MS = 60 * 60 * 1000
const MAX_SEARCH_LENGTH = 120
const SAFE_SLUG_RE = /^[a-z0-9_]{1,64}$/
const INLINE_EMAIL_RE = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi
const STANDARD_FORMULA_TRIGGER = /^[\p{Cc}\p{Cf}\s]*[=+\-@\t\r]/u
const EXTRA_FORMULA_NEWLINE = /^[\p{Cc}\p{Cf}\s]*\n/u

export type OpsHealthStatus = "healthy" | "degraded" | "critical"
export type EmailThrottleStatus = "normal" | "throttled" | "critical"

// ---------------------------------------------------------------------------
// Strict Fail-Closed RBAC Helpers
// ---------------------------------------------------------------------------

/**
 * Strictly verifies `give.is_admin(p_roles => ["admin"])` via caller JWT.
 * Throws on DB/JWT errors so callers fail closed instead of masking outages.
 */
export async function isAdminOnlyStrict(db: Db): Promise<boolean> {
  const { data, error } = await db.rpc("is_admin", { p_roles: ["admin"] })
  if (error) throw error
  return data === true
}

/**
 * Strictly verifies `give.is_admin(p_roles => FINANCE_ROLES)` via caller JWT.
 * Throws on DB/JWT errors so callers fail closed instead of masking outages.
 */
export async function isFinanceOrAdminStrict(db: Db): Promise<boolean> {
  const { data, error } = await db.rpc("is_admin", { p_roles: [...FINANCE_ROLES] })
  if (error) throw error
  return data === true
}

// ---------------------------------------------------------------------------
// Shared Pure Helpers (URL parsing, search normalization, CSV safety, timing)
// ---------------------------------------------------------------------------

function firstParam(value: string | string[] | undefined): string {
  return (Array.isArray(value) ? value[0] : value)?.trim() ?? ""
}

function normalizeSearchQuery(raw: string): string {
  return raw.replace(/\s+/g, " ").trim().slice(0, MAX_SEARCH_LENGTH)
}

function foldVietnamese(input: string): string {
  return input
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[đĐ]/g, "d")
    .toLowerCase()
}

function matchesQuery(fields: readonly (string | null | undefined)[], query: string): boolean {
  if (!query) return true
  const rawNeedle = query.toLowerCase()
  const foldedNeedle = foldVietnamese(query)
  return fields.some((field) => {
    if (!field) return false
    const lower = field.toLowerCase()
    if (lower.includes(rawNeedle)) return true
    return foldVietnamese(field).includes(foldedNeedle)
  })
}

function parseTimestampMs(iso: string | null | undefined): number {
  if (!iso) return 0
  const ms = Date.parse(iso)
  return Number.isNaN(ms) ? 0 : ms
}

/**
 * Neutralizes spreadsheet formula triggers (`=`, `+`, `-`, `@`, `\t`, `\r`, `\n`),
 * delegating the standard triggers to `buildCsv` without double-prefixing.
 */
function neutralizeOpsCsvCell(value: CsvCell): CsvCell {
  if (typeof value !== "string") return value
  if (STANDARD_FORMULA_TRIGGER.test(value)) return value
  if (EXTRA_FORMULA_NEWLINE.test(value)) return `'${value}`
  return value
}

function buildOpsCsv(rows: readonly (readonly CsvCell[])[]): string {
  return buildCsv(
    rows.map((row) => row.map(neutralizeOpsCsvCell)),
    { bom: true, newline: "\r\n" }
  )
}

/** Masks any raw email addresses that might appear inside provider/SMTP error strings. */
export function maskEmailsInText(text: string | null | undefined): string {
  if (!text) return ""
  return text.replace(INLINE_EMAIL_RE, (match) => maskEmail(match))
}

/** Formats an age duration in hours into concise Vietnamese text (e.g. "2 ngày 4 giờ", "5 giờ", "< 1 giờ"). */
export function formatDurationHoursVi(hours: number | null): string {
  if (hours === null || !Number.isFinite(hours)) return "—"
  const safe = Math.max(0, hours)
  if (safe < 1) return "< 1 giờ"
  const wholeHours = Math.floor(safe)
  if (wholeHours < 24) return `${wholeHours} giờ`
  const days = Math.floor(wholeHours / 24)
  const remHours = wholeHours % 24
  return remHours > 0 ? `${days} ngày ${remHours} giờ` : `${days} ngày`
}

// ===========================================================================
// PART 1: TRANSACTIONAL EMAIL DELIVERABILITY HEALTH MONITOR (`/admin/emails`)
// ===========================================================================

export const EMAIL_QUEUE_BUCKETS = ["held", "dead", "retrying"] as const
export type EmailQueueBucket = (typeof EMAIL_QUEUE_BUCKETS)[number]

export const EMAIL_VIEW_FILTERS = ["all", ...EMAIL_QUEUE_BUCKETS] as const
export type EmailViewFilter = (typeof EMAIL_VIEW_FILTERS)[number]

export const EMAIL_SORT_OPTIONS = ["newest", "oldest", "attempts_desc", "expires_asc"] as const
export type EmailSortOption = (typeof EMAIL_SORT_OPTIONS)[number]

const EMAIL_VIEW_SET: ReadonlySet<string> = new Set(EMAIL_VIEW_FILTERS)
const EMAIL_SORT_SET: ReadonlySet<string> = new Set(EMAIL_SORT_OPTIONS)

export const EMAIL_VIEW_LABELS: Readonly<Record<EmailViewFilter, string>> = {
  all: "Tất cả cần chú ý",
  held: "Đang giữ (SES giới hạn)",
  dead: "Không gửi được",
  retrying: "Đang chờ thử lại",
}

export const EMAIL_BUCKET_LABELS: Readonly<Record<EmailQueueBucket, string>> = {
  held: "Đang giữ (giới hạn SES)",
  dead: "Không gửi được",
  retrying: "Đang chờ thử lại",
}

export const EMAIL_SORT_LABELS: Readonly<Record<EmailSortOption, string>> = {
  newest: "Mới nhất trước",
  oldest: "Cũ nhất trước",
  attempts_desc: "Số lần thử nhiều nhất",
  expires_asc: "Sắp hết hạn nhất",
}

export const ONBOARDING_EMAIL_KINDS = ["give_welcome", "organizer_welcome"] as const
export type OnboardingEmailKind = (typeof ONBOARDING_EMAIL_KINDS)[number]

export const ONBOARDING_EMAIL_LABELS: Readonly<Record<OnboardingEmailKind, string>> = {
  give_welcome: "Chào mừng Give.vn",
  organizer_welcome: "Hướng dẫn Người tổ chức",
}

export interface OnboardingEmailKindStats {
  kind: OnboardingEmailKind
  label: string
  /** Count of `sent` items present in the loaded snapshot (0 for actionable-only queue loads). */
  sent: number
  /** Count of loaded `pending` / `retrying` / `held` / `sending` items. */
  pendingRetrying: number
  /** Subset of `pendingRetrying` held by SES throttle. */
  held: number
  /** Subset of `pendingRetrying` retrying after a failed attempt. */
  retrying: number
  /** Count of loaded `dead` items. */
  dead: number
  /** Total actionable (`pendingRetrying + dead`) items loaded for this kind. */
  actionable: number
  /** Total loaded items (`sent + pendingRetrying + dead`) for this kind. */
  total: number
}

export interface OnboardingEmailSummary {
  giveWelcome: OnboardingEmailKindStats
  organizerWelcome: OnboardingEmailKindStats
  byKind: Readonly<Record<OnboardingEmailKind, OnboardingEmailKindStats>>
  items: readonly OnboardingEmailKindStats[]
  totalSent: number
  totalPendingRetrying: number
  totalDead: number
  totalActionable: number
}

export type OnboardingEmailSummaryItem = Pick<AdminEmailMonitorItem, "kind" | "status"> & {
  bucket?: EmailQueueBucket
}

function emptyOnboardingKindStats(kind: OnboardingEmailKind): OnboardingEmailKindStats {
  return {
    kind,
    label: ONBOARDING_EMAIL_LABELS[kind],
    sent: 0,
    pendingRetrying: 0,
    held: 0,
    retrying: 0,
    dead: 0,
    actionable: 0,
    total: 0,
  }
}

/**
 * Aggregates deliverability stats for Give.vn's two dedicated onboarding email
 * kinds (`give_welcome` & `organizer_welcome`) strictly from already-fetched
 * `workbench.items` (ZERO extra DB queries; DOS/Give#968).
 */
export function computeOnboardingEmailSummary(items: readonly OnboardingEmailSummaryItem[]): OnboardingEmailSummary {
  const byKind: Record<OnboardingEmailKind, OnboardingEmailKindStats> = {
    give_welcome: emptyOnboardingKindStats("give_welcome"),
    organizer_welcome: emptyOnboardingKindStats("organizer_welcome"),
  }

  for (const item of items) {
    if (item.kind !== "give_welcome" && item.kind !== "organizer_welcome") continue
    const target = byKind[item.kind]

    if (item.status === "sent") {
      target.sent += 1
      target.total += 1
    } else if (item.status === "skipped") {
      continue
    } else if (item.status === "dead" || item.bucket === "dead") {
      target.dead += 1
      target.actionable += 1
      target.total += 1
    } else if (item.bucket === "held") {
      target.held += 1
      target.pendingRetrying += 1
      target.actionable += 1
      target.total += 1
    } else if (item.bucket === "retrying") {
      target.retrying += 1
      target.pendingRetrying += 1
      target.actionable += 1
      target.total += 1
    } else if (item.status === "pending" || item.status === "sending") {
      target.pendingRetrying += 1
      target.actionable += 1
      target.total += 1
    }
  }

  const ordered = [byKind.give_welcome, byKind.organizer_welcome] as const
  return {
    giveWelcome: byKind.give_welcome,
    organizerWelcome: byKind.organizer_welcome,
    byKind,
    items: ordered,
    totalSent: byKind.give_welcome.sent + byKind.organizer_welcome.sent,
    totalPendingRetrying: byKind.give_welcome.pendingRetrying + byKind.organizer_welcome.pendingRetrying,
    totalDead: byKind.give_welcome.dead + byKind.organizer_welcome.dead,
    totalActionable: byKind.give_welcome.actionable + byKind.organizer_welcome.actionable,
  }
}

export interface AdminEmailFilters {
  view: EmailViewFilter
  kind: string
  q: string
  sort: EmailSortOption
}

export const DEFAULT_ADMIN_EMAIL_FILTERS: Readonly<AdminEmailFilters> = {
  view: "all",
  kind: "all",
  q: "",
  sort: "newest",
}

/**
 * Normalized email monitor item. Intentionally omits `recipient_email` so raw
 * recipient email addresses can never leak into UI components or CSV exports.
 */
export interface AdminEmailMonitorItem {
  id: string
  bucket: EmailQueueBucket
  kind: string
  kindLabel: string
  status: string
  statusLabel: string
  maskedRecipient: string
  attempts: number
  maxAttempts: number
  lastError: string | null
  nextAttemptAt: string
  createdAt: string
  updatedAt: string
  deadAt: string | null
  deferredAt: string | null
  expiresAt: string
  hoursUntilExpiry: number
  isExpiringSoon: boolean
  maxAgeDays: number
  isThrottled: boolean
  primaryTimestamp: string
}

export interface AdminEmailHealthSummary {
  sentCount: number
  pendingCount: number
  sendingCount: number
  skippedCount: number
  deadCount: number
  heldCount: number
  retryingCount: number
  healthyPendingCount: number
  totalTrackedCount: number
  terminalAttemptedCount: number
  failureRatePercent: number
  throttleStatus: EmailThrottleStatus
  isThrottled: boolean
  expiringSoonHeldCount: number
  actionableTotal: number
  loadedActionableCount: number
  isTruncated: boolean
  healthStatus: OpsHealthStatus
  statusCounts: Record<string, number>
  kindCounts: Record<string, number>
}

export interface AdminEmailWorkbenchData {
  generatedAt: string
  summary: AdminEmailHealthSummary
  heldTotal: number
  heldLoadedCount: number
  deadTotal: number
  deadLoadedCount: number
  retryingTotal: number
  retryingLoadedCount: number
  items: AdminEmailMonitorItem[]
}

export interface ComputeAdminEmailInput {
  held: { rows: readonly OutboxRow[]; total: number }
  dead: { rows: readonly OutboxRow[]; total: number }
  retrying: { rows: readonly OutboxRow[]; total: number }
  counts: Readonly<Record<string, number>>
  now?: Date
}

/** Masks recipient strictly through `maskEmail` (or falls back to DOS.Me account / em-dash). */
export function formatMaskedEmailRecipient(row: Pick<OutboxRow, "recipient_email" | "recipient_user_id">): string {
  if (row.recipient_email) return maskEmail(row.recipient_email)
  if (row.recipient_user_id) return "Tài khoản DOS.Me"
  return "—"
}

function toEmailMonitorItem(row: OutboxRow, bucket: EmailQueueBucket, nowMs: number): AdminEmailMonitorItem {
  const expiresDate = outboxExpiresAt(row)
  const expiresMs = expiresDate.getTime()
  const hoursUntilExpiry = Number.isFinite(expiresMs) ? Math.round(((expiresMs - nowMs) / HOUR_MS) * 10) / 10 : 0
  const isExpiringSoon = bucket === "held" && Number.isFinite(expiresMs) && expiresMs - nowMs <= EMAIL_EXPIRING_SOON_MS
  const sanitizedError = row.last_error ? maskEmailsInText(row.last_error) : null

  return {
    id: row.id,
    bucket,
    kind: row.kind,
    kindLabel: OUTBOX_KIND_LABELS[row.kind] ?? row.kind,
    status: row.status,
    statusLabel: OUTBOX_STATUS_LABELS[row.status] ?? row.status,
    maskedRecipient: formatMaskedEmailRecipient(row),
    attempts: row.attempts,
    maxAttempts: row.max_attempts,
    lastError: sanitizedError,
    nextAttemptAt: row.next_attempt_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    deadAt: row.dead_at,
    deferredAt: row.deferred_at,
    expiresAt: Number.isFinite(expiresMs) ? expiresDate.toISOString() : row.created_at,
    hoursUntilExpiry,
    isExpiringSoon,
    maxAgeDays: outboxMaxAgeDays(row.kind),
    isThrottled: bucket === "held" || (row.last_error?.startsWith(THROTTLE_HOLD_PREFIX) ?? false),
    primaryTimestamp: row.dead_at ?? row.created_at,
  }
}

/** Pure aggregator computing KPI metrics and normalized actionable items for `/admin/emails`. */
export function computeAdminEmailWorkbench(input: ComputeAdminEmailInput): AdminEmailWorkbenchData {
  const now = input.now ?? new Date()
  const nowMs = now.getTime()

  const seen = new Set<string>()
  const items: AdminEmailMonitorItem[] = []
  const pushRows = (rows: readonly OutboxRow[], bucket: EmailQueueBucket) => {
    for (const row of rows) {
      if (seen.has(row.id)) continue
      seen.add(row.id)
      items.push(toEmailMonitorItem(row, bucket, nowMs))
    }
  }

  pushRows(input.held.rows, "held")
  pushRows(input.dead.rows, "dead")
  pushRows(input.retrying.rows, "retrying")

  const sentCount = Math.max(0, input.counts.sent ?? 0)
  const pendingCount = Math.max(0, input.counts.pending ?? 0)
  const sendingCount = Math.max(0, input.counts.sending ?? 0)
  const skippedCount = Math.max(0, input.counts.skipped ?? 0)
  const deadCount = Math.max(0, input.counts.dead ?? 0, input.dead.total)
  const heldCount = Math.max(0, input.held.total)
  const retryingCount = Math.max(0, input.retrying.total)
  const healthyPendingCount = Math.max(0, pendingCount - heldCount - retryingCount)
  const totalTrackedCount = sentCount + pendingCount + sendingCount + deadCount + skippedCount
  const terminalAttemptedCount = sentCount + deadCount
  const failureRatePercent =
    terminalAttemptedCount > 0 ? Math.round((deadCount / terminalAttemptedCount) * 1000) / 10 : 0

  const expiringSoonHeldCount = items.filter((item) => item.isExpiringSoon).length
  const isThrottled = heldCount > 0
  const throttleStatus: EmailThrottleStatus =
    expiringSoonHeldCount > 0 ? "critical" : isThrottled ? "throttled" : "normal"

  const healthStatus: OpsHealthStatus =
    isThrottled || deadCount > 0 ? "critical" : retryingCount > 0 ? "degraded" : "healthy"

  const kindCounts: Record<string, number> = {}
  for (const item of items) {
    kindCounts[item.kind] = (kindCounts[item.kind] ?? 0) + 1
  }

  const statusCounts: Record<string, number> = {}
  for (const status of Object.keys(OUTBOX_STATUS_LABELS)) {
    statusCounts[status] = Math.max(0, input.counts[status] ?? 0)
  }

  const isTruncated =
    input.held.total > input.held.rows.length ||
    input.dead.total > input.dead.rows.length ||
    input.retrying.total > input.retrying.rows.length

  return {
    generatedAt: now.toISOString(),
    summary: {
      sentCount,
      pendingCount,
      sendingCount,
      skippedCount,
      deadCount,
      heldCount,
      retryingCount,
      healthyPendingCount,
      totalTrackedCount,
      terminalAttemptedCount,
      failureRatePercent,
      throttleStatus,
      isThrottled,
      expiringSoonHeldCount,
      actionableTotal: heldCount + deadCount + retryingCount,
      loadedActionableCount: items.length,
      isTruncated,
      healthStatus,
      statusCounts,
      kindCounts,
    },
    heldTotal: input.held.total,
    heldLoadedCount: input.held.rows.length,
    deadTotal: input.dead.total,
    deadLoadedCount: input.dead.rows.length,
    retryingTotal: input.retrying.total,
    retryingLoadedCount: input.retrying.rows.length,
    items,
  }
}

/**
 * Loads `/admin/emails` workbench data via `service` (`dbService()`).
 * Caller MUST verify `isAdminOnlyStrict(dbAs(token))` BEFORE calling this.
 */
export async function fetchAdminEmailWorkbench(service: Db, now = new Date()): Promise<AdminEmailWorkbenchData> {
  const [held, dead, retrying, counts] = await Promise.all([
    listHeldEmails(service),
    listDeadEmails(service),
    listRetryingEmails(service),
    countEmailsByStatus(service),
  ])
  return computeAdminEmailWorkbench({ held, dead, retrying, counts, now })
}

/** Parses and allowlists `/admin/emails` URL parameters. */
export function parseAdminEmailFilters(params: Record<string, string | string[] | undefined>): AdminEmailFilters {
  const rawView = firstParam(params.view)
  const rawKind = firstParam(params.kind)
  const rawQ = normalizeSearchQuery(firstParam(params.q))
  const rawSort = firstParam(params.sort)

  const kind =
    rawKind === "all" || rawKind === ""
      ? "all"
      : Object.hasOwn(OUTBOX_KIND_LABELS, rawKind) || SAFE_SLUG_RE.test(rawKind)
        ? rawKind
        : "all"

  return {
    view: EMAIL_VIEW_SET.has(rawView) ? (rawView as EmailViewFilter) : "all",
    kind,
    q: rawQ,
    sort: EMAIL_SORT_SET.has(rawSort) ? (rawSort as EmailSortOption) : "newest",
  }
}

/** True when any narrowing filter (`view`, `kind`, or `q`) is active. */
export function hasActiveAdminEmailFilters(filters: Pick<AdminEmailFilters, "view" | "kind" | "q">): boolean {
  return filters.view !== "all" || filters.kind !== "all" || filters.q.length > 0
}

/** Number of active narrowing filters (`view`, `kind`, `q`). */
export function countActiveAdminEmailFilters(filters: Pick<AdminEmailFilters, "view" | "kind" | "q">): number {
  let count = 0
  if (filters.view !== "all") count += 1
  if (filters.kind !== "all") count += 1
  if (filters.q.length > 0) count += 1
  return count
}

function buildEmailQueryString(filters: Partial<AdminEmailFilters>): string {
  const sp = new URLSearchParams()
  if (filters.view && filters.view !== "all") sp.set("view", filters.view)
  if (filters.kind && filters.kind !== "all") sp.set("kind", filters.kind)
  if (filters.q) sp.set("q", filters.q)
  if (filters.sort && filters.sort !== "newest") sp.set("sort", filters.sort)
  return sp.toString()
}

export function adminEmailHref(filters: Partial<AdminEmailFilters> = {}): string {
  const qs = buildEmailQueryString(filters)
  return qs ? `/admin/emails?${qs}` : "/admin/emails"
}

export function adminEmailExportHref(filters: Partial<AdminEmailFilters> = {}): string {
  const qs = buildEmailQueryString(filters)
  return qs ? `/admin/emails/export?${qs}` : "/admin/emails/export"
}

export function adminEmailExportFilename(filters: Pick<AdminEmailFilters, "view" | "kind">): string {
  const parts = ["give-giam-sat-email"]
  if (filters.view !== "all") parts.push(csvFilenameSlug(filters.view, "view"))
  if (filters.kind !== "all") parts.push(csvFilenameSlug(filters.kind, "kind"))
  return `${parts.join("-")}.csv`
}

const BUCKET_PRIORITY: Record<EmailQueueBucket, number> = {
  held: 0,
  dead: 1,
  retrying: 2,
}

/** Filters and sorts email monitor items deterministically. */
export function filterAndSortAdminEmailItems(
  items: readonly AdminEmailMonitorItem[],
  filters: AdminEmailFilters
): AdminEmailMonitorItem[] {
  const filtered = items.filter((item) => {
    if (filters.view !== "all" && item.bucket !== filters.view) return false
    if (filters.kind !== "all" && item.kind !== filters.kind) return false
    if (filters.q) {
      return matchesQuery([item.id, item.kind, item.kindLabel, item.lastError, item.maskedRecipient], filters.q)
    }
    return true
  })

  return filtered.toSorted((a, b) => {
    switch (filters.sort) {
      case "oldest": {
        const diff = parseTimestampMs(a.primaryTimestamp) - parseTimestampMs(b.primaryTimestamp)
        if (diff !== 0) return diff
        break
      }
      case "attempts_desc": {
        const diff = b.attempts - a.attempts
        if (diff !== 0) return diff
        const timeDiff = parseTimestampMs(b.primaryTimestamp) - parseTimestampMs(a.primaryTimestamp)
        if (timeDiff !== 0) return timeDiff
        break
      }
      case "expires_asc": {
        const diff = parseTimestampMs(a.expiresAt) - parseTimestampMs(b.expiresAt)
        if (diff !== 0) return diff
        break
      }
      case "newest":
      default: {
        const diff = parseTimestampMs(b.primaryTimestamp) - parseTimestampMs(a.primaryTimestamp)
        if (diff !== 0) return diff
        break
      }
    }
    const bucketDiff = BUCKET_PRIORITY[a.bucket] - BUCKET_PRIORITY[b.bucket]
    if (bucketDiff !== 0) return bucketDiff
    return a.id.localeCompare(b.id)
  })
}

export const ADMIN_EMAIL_CSV_HEADERS = [
  "outbox_id",
  "queue_bucket",
  "kind",
  "kind_label",
  "status",
  "masked_recipient",
  "attempts",
  "max_attempts",
  "last_error",
  "next_attempt_at",
  "expires_at",
  "expiring_soon_24h",
  "created_at",
  "dead_at",
] as const

/**
 * Serializes email monitor items into a UTF-8 BOM, RFC-4180, DDE-safe CSV.
 * STRICTLY masks every recipient email (and inline error emails) — NEVER emits
 * raw recipient email addresses.
 */
export function buildAdminEmailCsv(items: readonly AdminEmailMonitorItem[]): string {
  const rows: CsvCell[][] = [
    [...ADMIN_EMAIL_CSV_HEADERS],
    ...items.map((item): CsvCell[] => {
      // Defense-in-depth: re-mask any email-shaped value even if caller constructed an item manually.
      const safeRecipient = item.maskedRecipient.includes("@")
        ? item.maskedRecipient.includes("•••@")
          ? item.maskedRecipient
          : maskEmail(item.maskedRecipient)
        : item.maskedRecipient
      return [
        item.id,
        item.bucket,
        item.kind,
        item.kindLabel,
        item.status,
        safeRecipient,
        item.attempts,
        item.maxAttempts,
        maskEmailsInText(item.lastError),
        item.nextAttemptAt,
        item.expiresAt,
        item.isExpiringSoon ? "true" : "false",
        item.createdAt,
        item.deadAt ?? "",
      ]
    }),
  ]
  return buildOpsCsv(rows)
}

// ===========================================================================
// PART 2: INBOUND BANK FEEDS HEALTH MONITOR (`/admin/inbound`)
// ===========================================================================

export const INBOUND_ERROR_CATEGORIES = [
  "timeout",
  "processing_failure",
  "part_waiting",
  "payload_invalid",
  "account_or_permission",
  "other",
] as const
export type InboundErrorCategory = (typeof INBOUND_ERROR_CATEGORIES)[number]
export type InboundErrorFilter = "all" | InboundErrorCategory

export const INBOUND_SORT_OPTIONS = ["oldest", "newest", "attempts_desc"] as const
export type InboundSortOption = (typeof INBOUND_SORT_OPTIONS)[number]

export type InboundAgeSeverity = "fresh" | "warning" | "critical"

const INBOUND_ERROR_SET: ReadonlySet<string> = new Set(["all", ...INBOUND_ERROR_CATEGORIES])
const INBOUND_SORT_SET: ReadonlySet<string> = new Set(INBOUND_SORT_OPTIONS)

export const INBOUND_ERROR_CATEGORY_LABELS: Readonly<Record<InboundErrorCategory, string>> = {
  timeout: "Quá thời gian xử lý",
  processing_failure: "Lỗi xử lý / gián đoạn máy chủ",
  part_waiting: "Chờ phần sao kê trước",
  payload_invalid: "Dữ liệu sự kiện không hợp lệ",
  account_or_permission: "Lỗi tài khoản / phân quyền",
  other: "Lỗi khác",
}

export const INBOUND_SORT_LABELS: Readonly<Record<InboundSortOption, string>> = {
  oldest: "Dừng lâu nhất trước",
  newest: "Mới dừng trước",
  attempts_desc: "Số lần thử nhiều nhất",
}

/** Classifies a parked inbound event error code into a triage category. */
export function classifyInboundError(code: string | null): InboundErrorCategory {
  if (!code) return "other"
  if (code === "processing_timeout") return "timeout"
  if (code === "processing_failed" || code.startsWith("processing_unfinished")) return "processing_failure"
  if (code === "STATEMENT_PART_WAITING") return "part_waiting"
  if (code === "STATEMENT_PAYLOAD_INVALID") return "payload_invalid"
  if (
    code === "GIVE_NOT_ALLOWED" ||
    code === "GIVE_ACCOUNT_NOT_FOUND" ||
    isUploadCode(code) ||
    code.startsWith("GIVE_")
  ) {
    return "account_or_permission"
  }
  return "other"
}

export interface AdminInboundFilters {
  channel: string
  error: InboundErrorFilter
  q: string
  sort: InboundSortOption
}

export const DEFAULT_ADMIN_INBOUND_FILTERS: Readonly<AdminInboundFilters> = {
  channel: "all",
  error: "all",
  q: "",
  sort: "oldest",
}

export interface AdminInboundMonitorItem {
  id: string
  channel: string
  channelLabel: string
  accountId: string | null
  accountLabel: string | null
  part: { number: number; count: number } | null
  receivedAt: string
  attempts: number
  lastAttemptAt: string | null
  lastError: string | null
  errorCategory: InboundErrorCategory
  errorCategoryLabel: string
  reasonLabel: string
  parkedAt: string
  parkedAgeHours: number
  ageSeverity: InboundAgeSeverity
}

export interface AdminInboundHealthSummary {
  parkedTotal: number
  loadedCount: number
  isTruncated: boolean
  oldestParkedAt: string | null
  oldestParkedAgeHours: number | null
  overdue24hCount: number
  channelCounts: Record<string, number>
  errorCategoryCounts: Record<InboundErrorCategory, number>
  healthStatus: OpsHealthStatus
}

export interface AdminInboundWorkbenchData {
  generatedAt: string
  summary: AdminInboundHealthSummary
  items: AdminInboundMonitorItem[]
}

export interface ComputeAdminInboundInput {
  events: readonly ParkedInboundEvent[]
  total: number
  accountLabelsById: ReadonlyMap<string, string>
  now?: Date
}

function inboundAgeSeverity(ageHours: number): InboundAgeSeverity {
  if (ageHours >= 24) return "critical"
  if (ageHours >= 6) return "warning"
  return "fresh"
}

/** Pure aggregator computing KPI metrics and normalized triage items for `/admin/inbound`. */
export function computeAdminInboundWorkbench(input: ComputeAdminInboundInput): AdminInboundWorkbenchData {
  const now = input.now ?? new Date()
  const nowMs = now.getTime()

  const channelCounts: Record<string, number> = {}
  for (const ch of Object.keys(INBOUND_CHANNEL_LABELS)) {
    channelCounts[ch] = 0
  }
  const errorCategoryCounts: Record<InboundErrorCategory, number> = {
    timeout: 0,
    processing_failure: 0,
    part_waiting: 0,
    payload_invalid: 0,
    account_or_permission: 0,
    other: 0,
  }

  let oldestParkedAt: string | null = null
  let oldestParkedMs = Number.POSITIVE_INFINITY
  let overdue24hCount = 0

  const items: AdminInboundMonitorItem[] = input.events.map((event) => {
    const ref = event.channel === "statement_import" ? statementEventRef(event.dedupe_key) : null
    const accountLabel = ref ? (input.accountLabelsById.get(ref.accountId) ?? "Tài khoản không còn xem được") : null
    const errorCategory = classifyInboundError(event.last_error)
    const parkedMs = parseTimestampMs(event.parked_at)
    const parkedAgeHours = parkedMs > 0 ? Math.max(0, Math.round(((nowMs - parkedMs) / HOUR_MS) * 10) / 10) : 0
    const ageSeverity = inboundAgeSeverity(parkedAgeHours)

    if (parkedMs > 0 && parkedMs < oldestParkedMs) {
      oldestParkedMs = parkedMs
      oldestParkedAt = event.parked_at
    }
    if (parkedAgeHours >= 24) overdue24hCount += 1

    channelCounts[event.channel] = (channelCounts[event.channel] ?? 0) + 1
    errorCategoryCounts[errorCategory] += 1

    return {
      id: event.id,
      channel: event.channel,
      channelLabel: INBOUND_CHANNEL_LABELS[event.channel] ?? event.channel,
      accountId: ref?.accountId ?? null,
      accountLabel,
      part: ref?.part ?? null,
      receivedAt: event.received_at,
      attempts: event.attempts,
      lastAttemptAt: event.last_attempt_at,
      lastError: event.last_error,
      errorCategory,
      errorCategoryLabel: INBOUND_ERROR_CATEGORY_LABELS[errorCategory],
      reasonLabel: parkedReasonLabel(event.last_error),
      parkedAt: event.parked_at,
      parkedAgeHours,
      ageSeverity,
    }
  })

  const parkedTotal = Math.max(input.total, items.length)
  const oldestParkedAgeHours =
    oldestParkedAt !== null ? Math.max(0, Math.round(((nowMs - oldestParkedMs) / HOUR_MS) * 10) / 10) : null
  const healthStatus: OpsHealthStatus =
    overdue24hCount > 0 || parkedTotal >= 10 ? "critical" : parkedTotal > 0 ? "degraded" : "healthy"

  return {
    generatedAt: now.toISOString(),
    summary: {
      parkedTotal,
      loadedCount: items.length,
      isTruncated: parkedTotal > items.length,
      oldestParkedAt,
      oldestParkedAgeHours,
      overdue24hCount,
      channelCounts,
      errorCategoryCounts,
      healthStatus,
    },
    items,
  }
}

/**
 * Loads `/admin/inbound` parked-event workbench strictly with caller-authenticated
 * `dbAs(session.accessToken)` (ZERO `dbService()`). Does NOT read `audit_log` or
 * `listStaff` — callers gate those separately on `isAdmin`.
 */
export async function fetchAdminInboundWorkbench(db: Db, now = new Date()): Promise<AdminInboundWorkbenchData> {
  const { events, total } = await listParkedInbound(db)
  const accountIds = events.flatMap((event) => {
    if (event.channel !== "statement_import") return []
    const ref = statementEventRef(event.dedupe_key)
    return ref ? [ref.accountId] : []
  })
  const labels = await accountLabels(db, accountIds)
  return computeAdminInboundWorkbench({ events, total, accountLabelsById: labels, now })
}

/** Parses and allowlists `/admin/inbound` URL parameters. */
export function parseAdminInboundFilters(params: Record<string, string | string[] | undefined>): AdminInboundFilters {
  const rawChannel = firstParam(params.channel)
  const rawError = firstParam(params.error)
  const rawQ = normalizeSearchQuery(firstParam(params.q))
  const rawSort = firstParam(params.sort)

  const channel =
    rawChannel === "all" || rawChannel === ""
      ? "all"
      : Object.hasOwn(INBOUND_CHANNEL_LABELS, rawChannel) || SAFE_SLUG_RE.test(rawChannel)
        ? rawChannel
        : "all"

  return {
    channel,
    error: INBOUND_ERROR_SET.has(rawError) ? (rawError as InboundErrorFilter) : "all",
    q: rawQ,
    sort: INBOUND_SORT_SET.has(rawSort) ? (rawSort as InboundSortOption) : "oldest",
  }
}

/** True when any narrowing filter (`channel`, `error`, or `q`) is active. */
export function hasActiveAdminInboundFilters(filters: Pick<AdminInboundFilters, "channel" | "error" | "q">): boolean {
  return filters.channel !== "all" || filters.error !== "all" || filters.q.length > 0
}

/** Number of active narrowing filters (`channel`, `error`, `q`). */
export function countActiveAdminInboundFilters(filters: Pick<AdminInboundFilters, "channel" | "error" | "q">): number {
  let count = 0
  if (filters.channel !== "all") count += 1
  if (filters.error !== "all") count += 1
  if (filters.q.length > 0) count += 1
  return count
}

function buildInboundQueryString(filters: Partial<AdminInboundFilters>): string {
  const sp = new URLSearchParams()
  if (filters.channel && filters.channel !== "all") sp.set("channel", filters.channel)
  if (filters.error && filters.error !== "all") sp.set("error", filters.error)
  if (filters.q) sp.set("q", filters.q)
  if (filters.sort && filters.sort !== "oldest") sp.set("sort", filters.sort)
  return sp.toString()
}

export function adminInboundHref(filters: Partial<AdminInboundFilters> = {}): string {
  const qs = buildInboundQueryString(filters)
  return qs ? `/admin/inbound?${qs}` : "/admin/inbound"
}

export function adminInboundExportHref(filters: Partial<AdminInboundFilters> = {}): string {
  const qs = buildInboundQueryString(filters)
  return qs ? `/admin/inbound/export?${qs}` : "/admin/inbound/export"
}

export function adminInboundExportFilename(filters: Pick<AdminInboundFilters, "channel" | "error">): string {
  const parts = ["give-su-kien-tien-vao-bi-dung"]
  if (filters.channel !== "all") parts.push(csvFilenameSlug(filters.channel, "kenh"))
  if (filters.error !== "all") parts.push(csvFilenameSlug(filters.error, "loi"))
  return `${parts.join("-")}.csv`
}

/** Filters and sorts parked inbound events deterministically. */
export function filterAndSortAdminInboundItems(
  items: readonly AdminInboundMonitorItem[],
  filters: AdminInboundFilters
): AdminInboundMonitorItem[] {
  const filtered = items.filter((item) => {
    if (filters.channel !== "all" && item.channel !== filters.channel) return false
    if (filters.error !== "all" && item.errorCategory !== filters.error) return false
    if (filters.q) {
      return matchesQuery(
        [
          item.id,
          item.channel,
          item.channelLabel,
          item.accountLabel,
          item.lastError,
          item.reasonLabel,
          item.errorCategoryLabel,
        ],
        filters.q
      )
    }
    return true
  })

  return filtered.toSorted((a, b) => {
    switch (filters.sort) {
      case "newest": {
        const diff = parseTimestampMs(b.parkedAt) - parseTimestampMs(a.parkedAt)
        if (diff !== 0) return diff
        break
      }
      case "attempts_desc": {
        const diff = b.attempts - a.attempts
        if (diff !== 0) return diff
        const ageDiff = parseTimestampMs(a.parkedAt) - parseTimestampMs(b.parkedAt)
        if (ageDiff !== 0) return ageDiff
        break
      }
      case "oldest":
      default: {
        const diff = parseTimestampMs(a.parkedAt) - parseTimestampMs(b.parkedAt)
        if (diff !== 0) return diff
        break
      }
    }
    return a.id.localeCompare(b.id)
  })
}

export const ADMIN_INBOUND_CSV_HEADERS = [
  "event_id",
  "channel",
  "channel_label",
  "account_label",
  "statement_part",
  "error_category",
  "last_error",
  "reason_label",
  "attempts",
  "received_at",
  "last_attempt_at",
  "parked_at",
  "parked_age_hours",
] as const

/**
 * Serializes parked inbound events into a UTF-8 BOM, RFC-4180, DDE-safe CSV.
 * Contains zero raw bank payloads and zero admin audit-log / staff data.
 */
export function buildAdminInboundCsv(items: readonly AdminInboundMonitorItem[]): string {
  const rows: CsvCell[][] = [
    [...ADMIN_INBOUND_CSV_HEADERS],
    ...items.map((item): CsvCell[] => [
      item.id,
      item.channel,
      item.channelLabel,
      item.accountLabel ?? "",
      item.part ? `${item.part.number}/${item.part.count}` : "",
      item.errorCategory,
      item.lastError ?? "",
      item.reasonLabel,
      item.attempts,
      item.receivedAt,
      item.lastAttemptAt ?? "",
      item.parkedAt,
      item.parkedAgeHours,
    ]),
  ]
  return buildOpsCsv(rows)
}
