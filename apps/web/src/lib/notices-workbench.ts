import type { Db } from "@/lib/campaigns"
import { buildCsv, csvFilenameSlug, type CsvCell } from "@/lib/csv"
import { formatDateTime } from "@/lib/format"
import { INVISIBLE_CHARS_RE } from "@/lib/pii-guard"
import {
  applyNoticeTopicFilter,
  countFilteredUnreadNotices,
  hasActiveNoticeFilters,
  isNoticeTopicFilter,
  latestUnreadNoticeAt,
  listFilteredNotices,
  NOTICE_INBOX_PAGE_SIZE,
  NOTICE_MAX_PAGE,
  NOTICE_TOPIC_FILTERS,
  NOTICE_TOPIC_LABELS,
  noticeTopicOfKind,
  parseNoticeFilters,
  type NoticeFilters,
  type NoticePageResult,
  type NoticeTopicBucket,
  type NoticeTopicFilter,
} from "@/lib/notice-filters"
import {
  countUnreadNotices,
  describeNotice,
  NOTICE_COLUMNS,
  stoppedNoticeCampaigns,
  type Notice,
  type NoticeRenderOptions,
  type NoticeView,
} from "@/lib/notices"

/**
 * Supporter Notification Command Center & Action Digest 2.0
 * (`/quan-ly/thong-bao` and `GET /quan-ly/thong-bao/export`, DOS/Give#469).
 *
 * Security, privacy, and money invariants:
 * - Strictly caller-authenticated `dbAs(session.accessToken)` ONLY (ZERO `dbService()`).
 * - Every query explicitly filters `.eq("user_id", userId)` under RLS.
 * - `stoppedNoticeCampaigns(db, ...)` is ALWAYS invoked fail-closed BEFORE rendering
 *   views, computing urgent action highlights, matching keyword search, or serializing
 *   CSV rows — a DB error propagates rather than ever showing stale payment CTAs.
 * - Exact `markAllNoticesRead` DB timestamp watermark (`before`) is NEVER corrupted by
 *   keyword (`q`) or time-window (`window`) filtering: whenever `window !== "all"`,
 *   `q !== ""`, or `page > 1`, the watermark is fetched verbatim from PostgREST via
 *   `latestUnreadNoticeAt(db, userId, topic)`.
 * - CSV export emits ONLY user-visible rendered fields (timestamp, read status, topic
 *   label, rendered title, rendered body, action path) with UTF-8 BOM, RFC-4180 quoting,
 *   and formula neutralization (`=`, `+`, `-`, `@`, `\t`, `\r`, `\n`), NEVER raw payload
 *   JSON or tokens.
 */

export const NOTICE_WINDOW_FILTERS = ["all", "7d", "30d", "90d"] as const
export type NoticeWindowFilter = (typeof NOTICE_WINDOW_FILTERS)[number]

export const NOTICE_WINDOW_LABELS: Readonly<Record<NoticeWindowFilter, string>> = {
  all: "Mọi thời gian",
  "7d": "7 ngày qua",
  "30d": "30 ngày qua",
  "90d": "90 ngày qua",
}

export const NOTICE_WINDOW_DAYS: Readonly<Record<Exclude<NoticeWindowFilter, "all">, number>> = {
  "7d": 7,
  "30d": 30,
  "90d": 90,
}

export const NOTICE_TOPIC_BUCKETS: readonly NoticeTopicBucket[] = ["donations", "campaigns", "following", "other"]

/** Maximum characters retained in the `?q=` keyword filter. */
export const NOTICE_MAX_QUERY_LENGTH = 100

/** Bounded DB scan cap for keyword search on `/quan-ly/thong-bao`. */
export const NOTICE_SEARCH_SCAN_CAP = 500

/** Bounded DB scan cap for `/quan-ly/thong-bao/export` (unfiltered output cap). */
export const NOTICE_EXPORT_MAX_ROWS = 1000

/** Hard upper bound on DB rows scanned when keyword filtering `/quan-ly/thong-bao/export`. */
export const NOTICE_EXPORT_KEYWORD_SCAN_CAP = 2000

/** Bounded DB scan cap for unread urgent action highlights. */
export const NOTICE_URGENT_SCAN_CAP = 100

/** Batch size per keyset scan request. */
export const NOTICE_SCAN_BATCH_SIZE = 200

const MS_PER_DAY = 86_400_000
const CONTROL_CHARS = /[\u0000-\u001F\u007F]/g

/**
 * Payment-related notice kinds that require supporter action ONLY while their
 * campaign's payment requests are NOT stopped.
 */
export const URGENT_PAYMENT_NOTICE_KINDS = [
  "payment_due",
  "payment_reminder",
  "payment_account_changed",
  "payment_requests_resumed",
] as const

/**
 * Non-payment notice kinds that require supporter or organizer action regardless
 * of `payments_stopped_at`.
 */
export const URGENT_NON_PAYMENT_NOTICE_KINDS = [
  "survey_ready",
  "explain_spending",
  "refund_owed",
  "moderator_inquiry",
  "account_rejected",
] as const

/** All notice kinds eligible for urgent action-required highlights. */
export const URGENT_NOTICE_KINDS = [...URGENT_PAYMENT_NOTICE_KINDS, ...URGENT_NON_PAYMENT_NOTICE_KINDS] as const

export interface NoticeWorkbenchFilters extends NoticeFilters {
  window: NoticeWindowFilter
  q: string
}

export interface NoticeTopicUnreadCounts {
  all: number
  donations: number
  campaigns: number
  following: number
  other: number
}

export interface RenderedNoticeItem {
  notice: Notice
  view: NoticeView
  topic: NoticeTopicBucket
  topicLabel: string
  paymentRequestsStopped: boolean
  isUrgent: boolean
  urgentLabel: string | null
}

export interface NoticeDigestSummary {
  totalUnread: number
  scopeUnread: number
  topicUnread: NoticeTopicUnreadCounts
  urgentUnreadCount: number
  urgentCountOverflow: boolean
  urgentHighlights: RenderedNoticeItem[]
}

export interface NoticeWorkbenchPageData {
  items: RenderedNoticeItem[]
  total: number
  page: number
  totalPages: number
  clamped: boolean
  isSearchTruncated: boolean
  digest: NoticeDigestSummary
  markReadBefore: string | null
}

export interface NoticeExportData {
  items: RenderedNoticeItem[]
  isTruncated: boolean
  isScanCapped: boolean
}

export interface NoticeCursor {
  created_at: string
  id: string
}

export function isNoticeWindowFilter(value: string): value is NoticeWindowFilter {
  return (NOTICE_WINDOW_FILTERS as readonly string[]).includes(value)
}

function firstParam(value: string | string[] | undefined): string {
  return (Array.isArray(value) ? value[0] : value)?.trim() ?? ""
}

/** Trims, strips control & invisible format chars, collapses whitespace, and caps keyword length in code points. */
export function normalizeNoticeQuery(raw: string): string {
  return Array.from(raw.replace(CONTROL_CHARS, " ").replace(INVISIBLE_CHARS_RE, "").trim().replace(/\s+/g, " "))
    .slice(0, NOTICE_MAX_QUERY_LENGTH)
    .join("")
    .trim()
}

/**
 * Parses and allowlists `/quan-ly/thong-bao` and `/quan-ly/thong-bao/export` query parameters
 * (`status`, `topic`, `window`, `q`, `page`), composing cleanly with `parseNoticeFilters`.
 */
export function parseNoticeWorkbenchFilters(
  params: Record<string, string | string[] | undefined>
): NoticeWorkbenchFilters {
  const base = parseNoticeFilters(params)
  const rawWindow = firstParam(params.window)
  const rawQ = Array.isArray(params.q) ? (params.q[0] ?? "") : (params.q ?? "")

  return {
    ...base,
    window: isNoticeWindowFilter(rawWindow) ? rawWindow : "all",
    q: normalizeNoticeQuery(rawQ),
  }
}

export function hasActiveNoticeWorkbenchFilters(
  filters: Pick<NoticeWorkbenchFilters, "status" | "topic" | "window" | "q">
): boolean {
  return hasActiveNoticeFilters(filters) || filters.window !== "all" || normalizeNoticeQuery(filters.q).length > 0
}

function buildWorkbenchSearchParams(filters: Partial<NoticeWorkbenchFilters>, includePage: boolean): URLSearchParams {
  const params = new URLSearchParams()
  if (filters.status === "unread") params.set("status", "unread")
  if (filters.topic && filters.topic !== "all" && isNoticeTopicFilter(filters.topic)) {
    params.set("topic", filters.topic)
  }
  if (filters.window && filters.window !== "all" && isNoticeWindowFilter(filters.window)) {
    params.set("window", filters.window)
  }
  if (typeof filters.q === "string") {
    const cleanQ = normalizeNoticeQuery(filters.q)
    if (cleanQ.length > 0) params.set("q", cleanQ)
  }
  if (includePage && typeof filters.page === "number" && Number.isFinite(filters.page)) {
    const safePage = Math.min(NOTICE_MAX_PAGE, Math.trunc(filters.page))
    if (safePage > 1) params.set("page", String(safePage))
  }
  return params
}

/**
 * Builds a canonical `/quan-ly/thong-bao` URL preserving active filters and omitting defaults.
 * Produces identical URLs to `noticesHref` when `window === "all"` and `q === ""`.
 */
export function noticesWorkbenchHref(filters: Partial<NoticeWorkbenchFilters> = {}): string {
  const query = buildWorkbenchSearchParams(filters, true).toString()
  return query ? `/quan-ly/thong-bao?${query}` : "/quan-ly/thong-bao"
}

/** Builds a `/quan-ly/thong-bao/export` URL carrying active filters (omitting pagination). */
export function noticesExportHref(
  filters: Partial<Pick<NoticeWorkbenchFilters, "status" | "topic" | "window" | "q">> = {}
): string {
  const query = buildWorkbenchSearchParams(filters, false).toString()
  return query ? `/quan-ly/thong-bao/export?${query}` : "/quan-ly/thong-bao/export"
}

function vnDateStamp(now: Date): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Ho_Chi_Minh",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now)
  const year = parts.find((p) => p.type === "year")?.value ?? "2026"
  const month = parts.find((p) => p.type === "month")?.value ?? "01"
  const day = parts.find((p) => p.type === "day")?.value ?? "01"
  return `${year}-${month}-${day}`
}

/** Builds a safe ASCII CSV download filename reflecting active filter scope and VN date. */
export function noticesExportFilename(
  filters: Partial<Pick<NoticeWorkbenchFilters, "status" | "topic" | "window" | "q">> = {},
  now = new Date()
): string {
  const parts = ["give-thong-bao"]
  if (filters.topic && filters.topic !== "all" && isNoticeTopicFilter(filters.topic)) {
    parts.push(filters.topic)
  }
  if (filters.status === "unread") parts.push("chua-doc")
  if (filters.window && filters.window !== "all" && isNoticeWindowFilter(filters.window)) {
    parts.push(filters.window)
  }
  if (filters.q && normalizeNoticeQuery(filters.q).length > 0) {
    parts.push("tim-kiem")
  }
  parts.push(vnDateStamp(now))
  return `${csvFilenameSlug(parts.join("-"), "give-thong-bao")}.csv`
}

/** Returns the inclusive ISO timestamp lower bound for a time window, or `null` for `"all"`. */
export function noticeWindowCutoffIso(window: NoticeWindowFilter, now = new Date()): string | null {
  if (window === "all") return null
  const days = NOTICE_WINDOW_DAYS[window]
  return new Date(now.getTime() - days * MS_PER_DAY).toISOString()
}

// ---------------------------------------------------------------------------
// Urgent Action-Required Classification & Rendered Search Matching
// ---------------------------------------------------------------------------

function hasReferenceCode(payload: Notice["payload"]): boolean {
  const code = payload?.reference_code
  return typeof code === "string" && code.trim().length > 0
}

/**
 * Returns the Vietnamese urgent action label when a notice requires immediate
 * supporter or organizer action, or `null` if informational or suppressed by
 * `paymentRequestsStopped`.
 */
export function urgentNoticeLabel(
  notice: Pick<Notice, "kind" | "payload">,
  options?: NoticeRenderOptions
): string | null {
  switch (notice.kind) {
    case "payment_due":
    case "payment_reminder":
    case "payment_account_changed":
      return options?.paymentRequestsStopped ? null : "Cần thanh toán"
    case "payment_requests_resumed":
      // Only the backer copy (carrying a pledge reference_code) asks for payment;
      // the creator copy is informational.
      return !options?.paymentRequestsStopped && hasReferenceCode(notice.payload) ? "Cần thanh toán" : null
    case "survey_ready":
      return "Cần điền khảo sát"
    case "explain_spending":
      return "Cần giải trình"
    case "refund_owed":
      return "Cần hoàn tiền"
    case "moderator_inquiry":
      return "Cần phản hồi"
    case "account_rejected":
      return "Cần kiểm tra tài khoản"
    default:
      return null
  }
}

/** True iff the notice is unread AND currently requires user action (never for stopped payment CTAs). */
export function isUrgentUnreadNotice(
  notice: Pick<Notice, "kind" | "read_at" | "payload">,
  options?: NoticeRenderOptions
): boolean {
  if (notice.read_at !== null) return false
  return urgentNoticeLabel(notice, options) !== null
}

/** Renders a notice with topic classification and stopped-campaign-aware urgency metadata. */
export function renderNoticeItem(notice: Notice, stoppedCampaigns: ReadonlySet<string>): RenderedNoticeItem {
  const isStopped = notice.campaign_id !== null && stoppedCampaigns.has(notice.campaign_id)
  const renderOptions: NoticeRenderOptions = { paymentRequestsStopped: isStopped }
  const view = describeNotice(notice, renderOptions)
  const topic = noticeTopicOfKind(notice.kind)
  const label = notice.read_at === null ? urgentNoticeLabel(notice, renderOptions) : null

  return {
    notice,
    view,
    topic,
    topicLabel: NOTICE_TOPIC_LABELS[topic],
    paymentRequestsStopped: isStopped,
    isUrgent: label !== null,
    urgentLabel: label,
  }
}

/** Diacritic-insensitive, lowercase normalization for Vietnamese keyword search. */
export function foldVietnameseSearchText(input: string): string {
  return input
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(INVISIBLE_CHARS_RE, "")
    .replace(/[đĐ]/g, "d")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim()
}

/**
 * Matches a normalized query against ONLY user-visible rendered Vietnamese
 * `title` and `body` (never raw `payload` JSON or internal identifiers).
 * Every whitespace-separated query token must appear in the rendered text.
 */
export function matchesRenderedNoticeQuery(view: Pick<NoticeView, "title" | "body">, query: string): boolean {
  const foldedQuery = foldVietnameseSearchText(query)
  if (!foldedQuery) return true
  const haystack = foldVietnameseSearchText(`${view.title} ${view.body}`)
  const tokens = foldedQuery.split(" ")
  return tokens.every((token) => haystack.includes(token))
}

// ---------------------------------------------------------------------------
// Bounded RLS Queries (strictly caller-authenticated dbAs, ZERO dbService)
// ---------------------------------------------------------------------------

function quotePostgrestValue(value: string): string {
  return `"${value.replaceAll("\\", "\\\\").replaceAll('"', '\\"')}"`
}

/**
 * PostgREST `.or(...)` filter matching rows strictly after `cursor` in
 * deterministic `(created_at DESC, id DESC)` order.
 */
export function noticeCursorFilter(cursor: NoticeCursor): string {
  const createdAt = quotePostgrestValue(cursor.created_at)
  const id = quotePostgrestValue(cursor.id)
  return `created_at.lt.${createdAt},and(created_at.eq.${createdAt},id.lt.${id})`
}

function buildWindowedNoticeQuery(
  db: Db,
  userId: string,
  filters: Pick<NoticeWorkbenchFilters, "status" | "topic" | "window">,
  cutoffIso: string | null,
  columns: string,
  options?: { count?: "exact"; head?: boolean }
) {
  let query = options
    ? db.from("notices").select(columns, options).eq("user_id", userId)
    : db.from("notices").select(columns).eq("user_id", userId)
  if (filters.status === "unread") query = query.is("read_at", null)
  if (cutoffIso) query = query.gte("created_at", cutoffIso)
  return applyNoticeTopicFilter(query, filters.topic)
}

function clampPageSize(pageSize: number): number {
  if (!Number.isFinite(pageSize)) return NOTICE_INBOX_PAGE_SIZE
  return Math.max(1, Math.min(100, Math.trunc(pageSize)))
}

function clampRequestedPage(page: number): number {
  if (!Number.isFinite(page)) return 1
  return Math.max(1, Math.min(NOTICE_MAX_PAGE, Math.trunc(page)))
}

function computeTotalPages(total: number, pageSize: number): number {
  if (total <= 0) return 1
  return Math.max(1, Math.min(NOTICE_MAX_PAGE, Math.ceil(total / pageSize)))
}

/**
 * Reads one bounded `PGRST103`-safe page of notices with an optional `created_at >= cutoffIso`
 * window filter. Delegates directly to `listFilteredNotices` when `window === "all"`.
 */
export async function listWindowedNotices(
  db: Db,
  userId: string,
  filters: Pick<NoticeWorkbenchFilters, "status" | "topic" | "window" | "page">,
  options: { pageSize?: number; now?: Date } = {}
): Promise<NoticePageResult> {
  const pageSize = clampPageSize(options.pageSize ?? NOTICE_INBOX_PAGE_SIZE)
  if (filters.window === "all") {
    return listFilteredNotices(db, userId, filters, pageSize)
  }

  const cutoffIso = noticeWindowCutoffIso(filters.window, options.now)
  const requestedPage = clampRequestedPage(filters.page)
  const from = (requestedPage - 1) * pageSize
  const to = from + pageSize - 1

  const { data, error, count } = await buildWindowedNoticeQuery(db, userId, filters, cutoffIso, NOTICE_COLUMNS, {
    count: "exact",
    head: false,
  })
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .range(from, to)

  if (error?.code === "PGRST103") {
    const counted = await buildWindowedNoticeQuery(db, userId, filters, cutoffIso, "id", {
      count: "exact",
      head: true,
    })
    if (counted.error) throw counted.error
    const total = typeof counted.count === "number" && counted.count >= 0 ? counted.count : 0
    if (total === 0) {
      return { notices: [], total: 0, page: 1, totalPages: 1, clamped: requestedPage > 1 }
    }
    const totalPages = computeTotalPages(total, pageSize)
    const clampedPage = Math.min(requestedPage, totalPages)
    const clampedFrom = (clampedPage - 1) * pageSize
    const clampedTo = clampedFrom + pageSize - 1
    const retry = await buildWindowedNoticeQuery(db, userId, filters, cutoffIso, NOTICE_COLUMNS, {
      count: "exact",
      head: false,
    })
      .order("created_at", { ascending: false })
      .order("id", { ascending: false })
      .range(clampedFrom, clampedTo)
    if (retry.error?.code === "PGRST103") {
      return { notices: [], total: 0, page: 1, totalPages: 1, clamped: true }
    }
    if (retry.error) throw retry.error
    const retryRows = (retry.data ?? []) as unknown as Notice[]
    const retryTotal =
      typeof retry.count === "number" && retry.count >= 0
        ? retry.count
        : retryRows.length > 0
          ? clampedFrom + retryRows.length
          : total
    const retryTotalPages = computeTotalPages(retryTotal, pageSize)
    return {
      notices: retryRows,
      total: retryTotal,
      page: Math.min(clampedPage, retryTotalPages),
      totalPages: retryTotalPages,
      clamped: true,
    }
  }
  if (error) throw error

  const rows = (data ?? []) as unknown as Notice[]
  const total = typeof count === "number" && count >= 0 ? count : rows.length > 0 ? from + rows.length : 0
  const totalPages = computeTotalPages(total, pageSize)

  if (rows.length === 0 && total > 0 && requestedPage > totalPages) {
    const clampedPage = totalPages
    const clampedFrom = (clampedPage - 1) * pageSize
    const clampedTo = clampedFrom + pageSize - 1
    const retry = await buildWindowedNoticeQuery(db, userId, filters, cutoffIso, NOTICE_COLUMNS, {
      count: "exact",
      head: false,
    })
      .order("created_at", { ascending: false })
      .order("id", { ascending: false })
      .range(clampedFrom, clampedTo)
    if (retry.error?.code === "PGRST103") {
      return { notices: [], total: 0, page: 1, totalPages: 1, clamped: true }
    }
    if (retry.error) throw retry.error
    const retryRows = (retry.data ?? []) as unknown as Notice[]
    const retryTotal =
      typeof retry.count === "number" && retry.count >= 0
        ? retry.count
        : retryRows.length > 0
          ? clampedFrom + retryRows.length
          : total
    const retryTotalPages = computeTotalPages(retryTotal, pageSize)
    return {
      notices: retryRows,
      total: retryTotal,
      page: Math.min(clampedPage, retryTotalPages),
      totalPages: retryTotalPages,
      clamped: true,
    }
  }

  return {
    notices: rows,
    total,
    page: total === 0 ? 1 : Math.min(requestedPage, totalPages),
    totalPages,
    clamped: total === 0 && requestedPage > 1,
  }
}

/**
 * Bounded `(created_at DESC, id DESC)` keyset scan of the signed-in user's notices
 * matching `status`, `topic`, and `window`, capped at `maxRows` with exact `+1`
 * truncation detection (`PGRST103`-safe, fail-closed on all other errors).
 */
export async function scanFilteredNoticesBounded(
  db: Db,
  userId: string,
  filters: Pick<NoticeWorkbenchFilters, "status" | "topic" | "window">,
  options: { maxRows?: number; batchSize?: number; now?: Date } = {}
): Promise<{ rows: Notice[]; isTruncated: boolean }> {
  const maxRows = Math.max(1, Math.min(NOTICE_EXPORT_MAX_ROWS, Math.trunc(options.maxRows ?? NOTICE_EXPORT_MAX_ROWS)))
  const batchSize = Math.max(
    1,
    Math.min(NOTICE_SCAN_BATCH_SIZE, Math.trunc(options.batchSize ?? NOTICE_SCAN_BATCH_SIZE))
  )
  const cutoffIso = noticeWindowCutoffIso(filters.window, options.now)

  const rows: Notice[] = []
  const seenIds = new Set<string>()
  let cursor: NoticeCursor | null = null
  let hasMore = true
  let overflowed = false
  const maxBatches = Math.ceil(maxRows / batchSize) + 5
  let batches = 0

  while (hasMore && rows.length < maxRows && batches < maxBatches) {
    const remaining = maxRows - rows.length
    const batchLimit = Math.min(batchSize, remaining)
    let query = buildWindowedNoticeQuery(db, userId, filters, cutoffIso, NOTICE_COLUMNS)
    if (cursor) {
      query = query.or(noticeCursorFilter(cursor))
    }
    const { data, error } = await query
      .order("created_at", { ascending: false })
      .order("id", { ascending: false })
      .limit(batchLimit + 1)

    if (error?.code === "PGRST103") {
      hasMore = false
      break
    }
    if (error) throw error

    batches += 1
    const fetched = (data ?? []) as unknown as Notice[]
    hasMore = fetched.length > batchLimit
    const slice = hasMore ? fetched.slice(0, batchLimit) : fetched

    let added = 0
    for (const notice of slice) {
      if (seenIds.has(notice.id)) continue
      seenIds.add(notice.id)
      if (rows.length < maxRows) {
        rows.push(notice)
        added += 1
      } else {
        overflowed = true
      }
    }

    const last = slice.at(-1)
    if (!hasMore || !last || added === 0) {
      break
    }
    const nextCursor: NoticeCursor = { created_at: last.created_at, id: last.id }
    if (cursor && cursor.created_at === nextCursor.created_at && cursor.id === nextCursor.id) {
      break
    }
    cursor = nextCursor
  }

  return {
    rows,
    isTruncated: overflowed || hasMore,
  }
}

/**
 * Counts unread notices per topic bucket in parallel using `countFilteredUnreadNotices`
 * under caller-authenticated RLS. Reuses any already-known exact topic count to avoid
 * redundant count queries.
 */
export async function loadTopicUnreadCounts(
  db: Db,
  userId: string,
  known: Partial<Record<NoticeTopicFilter, number>> = {}
): Promise<NoticeTopicUnreadCounts> {
  const [donations, campaigns, following, other, allRaw] = await Promise.all([
    typeof known.donations === "number"
      ? Promise.resolve(known.donations)
      : countFilteredUnreadNotices(db, userId, "donations"),
    typeof known.campaigns === "number"
      ? Promise.resolve(known.campaigns)
      : countFilteredUnreadNotices(db, userId, "campaigns"),
    typeof known.following === "number"
      ? Promise.resolve(known.following)
      : countFilteredUnreadNotices(db, userId, "following"),
    typeof known.other === "number" ? Promise.resolve(known.other) : countFilteredUnreadNotices(db, userId, "other"),
    typeof known.all === "number" ? Promise.resolve(known.all) : countUnreadNotices(db, userId),
  ])

  const bucketSum = donations + campaigns + following + other
  const all = Math.max(allRaw, bucketSum)
  return { all, donations, campaigns, following, other }
}

/**
 * Reads bounded unread notices whose `kind` is eligible for urgent action-required
 * highlights. Fails closed on DB errors so auth/DB failures propagate cleanly.
 */
export async function listUrgentUnreadCandidates(
  db: Db,
  userId: string,
  cap = NOTICE_URGENT_SCAN_CAP
): Promise<{ notices: Notice[]; overflow: boolean }> {
  const safeCap = Math.max(1, Math.min(NOTICE_URGENT_SCAN_CAP, Math.trunc(cap)))
  const { data, error } = await db
    .from("notices")
    .select(NOTICE_COLUMNS)
    .eq("user_id", userId)
    .is("read_at", null)
    .in("kind", [...URGENT_NOTICE_KINDS])
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .limit(safeCap + 1)

  if (error) throw error
  const fetched = (data ?? []) as unknown as Notice[]
  const overflow = fetched.length > safeCap
  return {
    notices: overflow ? fetched.slice(0, safeCap) : fetched,
    overflow,
  }
}

/**
 * Loads the full Notification Command Center page dataset under `dbAs(session.accessToken)`:
 * - Fast DB pagination when `q === ""` (exact `listFilteredNotices` when `window === "all"`).
 * - Bounded scan + stopped-campaign fail-closed check + rendered keyword search when `q !== ""`.
 * - Parallel per-topic unread breakdown + unread urgent action-required highlights.
 * - Exact `markReadBefore` watermark that is NEVER corrupted by `q`, `window`, or `page > 1`.
 */
export async function loadNoticeWorkbenchPage(
  db: Db,
  userId: string,
  filters: NoticeWorkbenchFilters,
  options: { pageSize?: number; now?: Date } = {}
): Promise<NoticeWorkbenchPageData> {
  const pageSize = clampPageSize(options.pageSize ?? NOTICE_INBOX_PAGE_SIZE)
  const now = options.now ?? new Date()
  const searchQuery = normalizeNoticeQuery(filters.q)
  const hasKeyword = searchQuery.length > 0
  const isClassicUnfilteredScope = filters.window === "all" && !hasKeyword

  // 1. Fetch primary notice rows + parallel per-topic unread counts + urgent candidates.
  if (!hasKeyword) {
    const [pageResult, topicCountsBase, urgentCandidatesResult] = await Promise.all([
      listWindowedNotices(db, userId, filters, { pageSize, now }),
      loadTopicUnreadCounts(db, userId),
      listUrgentUnreadCandidates(db, userId),
    ])

    const { notices, total, page, totalPages, clamped } = pageResult
    const visibleUnread = notices.filter((n) => !n.read_at).length

    const topicUnread: NoticeTopicUnreadCounts = { ...topicCountsBase }
    if (filters.status === "unread" && isClassicUnfilteredScope) {
      if (filters.topic === "all") {
        topicUnread.all = Math.max(topicUnread.all, total, visibleUnread)
      } else {
        topicUnread[filters.topic] = Math.max(topicUnread[filters.topic], total, visibleUnread)
        topicUnread.all = Math.max(
          topicUnread.all,
          topicUnread.donations + topicUnread.campaigns + topicUnread.following + topicUnread.other
        )
      }
    }

    const scopeUnread =
      filters.status === "unread" && isClassicUnfilteredScope
        ? Math.max(topicUnread[filters.topic], total, visibleUnread)
        : Math.max(topicUnread[filters.topic], visibleUnread)
    const totalUnread = Math.max(topicUnread.all, scopeUnread, visibleUnread)

    // Combine visible notices + urgent candidates for ONE fail-closed stoppedNoticeCampaigns check.
    // Watermark rule: ONLY reuse notices[0].created_at on page 1 when window === "all" and q === "".
    // Otherwise ALWAYS read the exact DB newest unread timestamp for filters.topic.
    const canReuseFirstRowWatermark = isClassicUnfilteredScope && page === 1 && notices.length > 0
    const [stoppedCampaigns, markReadBefore] = await Promise.all([
      stoppedNoticeCampaigns(db, [...notices, ...urgentCandidatesResult.notices]),
      scopeUnread === 0
        ? Promise.resolve<string | null>(null)
        : canReuseFirstRowWatermark
          ? Promise.resolve(notices[0].created_at)
          : latestUnreadNoticeAt(db, userId, filters.topic),
    ])

    const items = notices.map((notice) => renderNoticeItem(notice, stoppedCampaigns))
    const urgentRendered = urgentCandidatesResult.notices
      .map((notice) => renderNoticeItem(notice, stoppedCampaigns))
      .filter((item) => item.isUrgent)

    return {
      items,
      total,
      page,
      totalPages,
      clamped,
      isSearchTruncated: false,
      digest: {
        totalUnread,
        scopeUnread,
        topicUnread: { ...topicUnread, all: totalUnread },
        urgentUnreadCount: urgentRendered.length,
        urgentCountOverflow: urgentCandidatesResult.overflow,
        urgentHighlights: urgentRendered.slice(0, 3),
      },
      markReadBefore,
    }
  }

  // Keyword search path (`q !== ""`): bounded scan -> fail-closed stopped check -> rendered match -> paginate.
  const [scanned, topicUnread, urgentCandidatesResult] = await Promise.all([
    scanFilteredNoticesBounded(db, userId, filters, { maxRows: NOTICE_SEARCH_SCAN_CAP, now }),
    loadTopicUnreadCounts(db, userId),
    listUrgentUnreadCandidates(db, userId),
  ])

  const scopeUnread = topicUnread[filters.topic]
  const totalUnread = Math.max(topicUnread.all, scopeUnread)

  // Always fetch exact DB watermark via latestUnreadNoticeAt when keyword search is active
  // so keyword filtering NEVER corrupts markAllNoticesRead's `before` timestamp.
  const [stoppedCampaigns, markReadBefore] = await Promise.all([
    stoppedNoticeCampaigns(db, [...scanned.rows, ...urgentCandidatesResult.notices]),
    scopeUnread === 0 ? Promise.resolve<string | null>(null) : latestUnreadNoticeAt(db, userId, filters.topic),
  ])

  const matched = scanned.rows
    .map((notice) => renderNoticeItem(notice, stoppedCampaigns))
    .filter((item) => matchesRenderedNoticeQuery(item.view, searchQuery))

  const matchedUnread = matched.filter((item) => !item.notice.read_at).length
  const effectiveScopeUnread = Math.max(scopeUnread, matchedUnread)
  const effectiveTotalUnread = Math.max(totalUnread, effectiveScopeUnread)

  const total = matched.length
  const totalPages = computeTotalPages(total, pageSize)
  const requestedPage = clampRequestedPage(filters.page)
  const clamped = total === 0 ? requestedPage > 1 : requestedPage > totalPages
  const page = total === 0 ? 1 : Math.min(requestedPage, totalPages)
  const start = (page - 1) * pageSize
  const items = matched.slice(start, start + pageSize)

  const urgentRendered = urgentCandidatesResult.notices
    .map((notice) => renderNoticeItem(notice, stoppedCampaigns))
    .filter((item) => item.isUrgent)

  return {
    items,
    total,
    page,
    totalPages,
    clamped,
    isSearchTruncated: scanned.isTruncated,
    digest: {
      totalUnread: effectiveTotalUnread,
      scopeUnread: effectiveScopeUnread,
      topicUnread: { ...topicUnread, all: effectiveTotalUnread },
      urgentUnreadCount: urgentRendered.length,
      urgentCountOverflow: urgentCandidatesResult.overflow,
      urgentHighlights: urgentRendered.slice(0, 3),
    },
    markReadBefore,
  }
}

/**
 * Loads notices for `GET /quan-ly/thong-bao/export` under `dbAs(session.accessToken)`:
 * - Without `q`: bounded keyset scan capped at `NOTICE_EXPORT_MAX_ROWS` (1,000) with
 *   exact `+1` lookahead, followed by fail-closed `stoppedNoticeCampaigns`.
 * - With `q`: streams bounded keyset batches up to `NOTICE_EXPORT_KEYWORD_SCAN_CAP`
 *   (2,000) DB rows, checking `stoppedNoticeCampaigns` fail-closed per batch before
 *   matching rendered Vietnamese title/body, collecting up to `maxRows` matched rows
 *   and explicitly flagging `isScanCapped` if unscanned DB rows remain.
 */
export async function loadNoticesForExport(
  db: Db,
  userId: string,
  filters: Pick<NoticeWorkbenchFilters, "status" | "topic" | "window" | "q">,
  options: { maxRows?: number; maxScanRows?: number; batchSize?: number; now?: Date } = {}
): Promise<NoticeExportData> {
  const maxRows = Math.max(1, Math.min(NOTICE_EXPORT_MAX_ROWS, Math.trunc(options.maxRows ?? NOTICE_EXPORT_MAX_ROWS)))
  const batchSize = Math.max(
    1,
    Math.min(NOTICE_SCAN_BATCH_SIZE, Math.trunc(options.batchSize ?? NOTICE_SCAN_BATCH_SIZE))
  )

  const searchQuery = normalizeNoticeQuery(filters.q)
  if (!searchQuery) {
    const { rows, isTruncated } = await scanFilteredNoticesBounded(db, userId, filters, {
      maxRows,
      batchSize,
      now: options.now,
    })

    // Fail-closed invariant: any DB error here propagates rather than exporting stale payment CTAs.
    const stoppedCampaigns = await stoppedNoticeCampaigns(db, rows)
    const items = rows.map((notice) => renderNoticeItem(notice, stoppedCampaigns))
    return { items, isTruncated, isScanCapped: isTruncated }
  }

  const maxScanRows = Math.max(
    maxRows,
    Math.min(NOTICE_EXPORT_KEYWORD_SCAN_CAP, Math.trunc(options.maxScanRows ?? NOTICE_EXPORT_KEYWORD_SCAN_CAP))
  )
  const cutoffIso = noticeWindowCutoffIso(filters.window, options.now)

  const matched: RenderedNoticeItem[] = []
  const seenIds = new Set<string>()
  let cursor: NoticeCursor | null = null
  let scanned = 0
  let hasMoreInDb = true
  let matchedOverflow = false
  const maxBatches = Math.ceil(maxScanRows / batchSize) + 5
  let batches = 0

  while (hasMoreInDb && scanned < maxScanRows && !matchedOverflow && batches < maxBatches) {
    const remainingScan = maxScanRows - scanned
    const batchLimit = Math.min(batchSize, remainingScan)
    let query = buildWindowedNoticeQuery(db, userId, filters, cutoffIso, NOTICE_COLUMNS)
    if (cursor) {
      query = query.or(noticeCursorFilter(cursor))
    }
    const { data, error } = await query
      .order("created_at", { ascending: false })
      .order("id", { ascending: false })
      .limit(batchLimit + 1)

    if (error?.code === "PGRST103") {
      hasMoreInDb = false
      break
    }
    if (error) throw error

    batches += 1
    const fetched = (data ?? []) as unknown as Notice[]
    hasMoreInDb = fetched.length > batchLimit
    const slice = hasMoreInDb ? fetched.slice(0, batchLimit) : fetched

    const freshBatch: Notice[] = []
    for (const notice of slice) {
      if (seenIds.has(notice.id)) continue
      seenIds.add(notice.id)
      freshBatch.push(notice)
    }

    if (freshBatch.length === 0) {
      hasMoreInDb = false
      break
    }

    scanned += freshBatch.length
    // Fail-closed per batch before rendering or keyword matching
    const stoppedCampaigns = await stoppedNoticeCampaigns(db, freshBatch)
    for (const notice of freshBatch) {
      const item = renderNoticeItem(notice, stoppedCampaigns)
      if (!matchesRenderedNoticeQuery(item.view, searchQuery)) continue
      if (matched.length < maxRows) {
        matched.push(item)
      } else {
        matchedOverflow = true
        break
      }
    }

    const last = slice.at(-1)
    if (!hasMoreInDb || !last) break
    const nextCursor: NoticeCursor = { created_at: last.created_at, id: last.id }
    if (cursor && cursor.created_at === nextCursor.created_at && cursor.id === nextCursor.id) {
      break
    }
    cursor = nextCursor
  }

  const isScanCapped = hasMoreInDb && scanned >= maxScanRows
  const isTruncated = matchedOverflow || isScanCapped
  return { items: matched, isTruncated, isScanCapped }
}

// ---------------------------------------------------------------------------
// Safe CSV Serializer (UTF-8 BOM, RFC-4180 quoting, formula neutralization)
// ---------------------------------------------------------------------------

/**
 * User-visible rendered CSV columns ONLY.
 * Never exports raw internal `payload` JSON, database UUIDs, user IDs, or tokens.
 */
export const NOTICES_CSV_HEADERS = [
  "Thời gian (VN)",
  "Trạng thái",
  "Chủ đề",
  "Tiêu đề",
  "Nội dung",
  "Đường dẫn thao tác",
] as const

const NOTICE_CSV_FORMULA_TRIGGERS = new Set(["=", "+", "-", "@", "\t", "\r", "\n"])
const NOTICE_CSV_LEADING_IGNORABLE = /[\p{Cc}\p{Cf}\s]/u

/**
 * Neutralizes spreadsheet formula triggers (`=`, `+`, `-`, `@`, `\t`, `\r`, `\n`),
 * including values prefixed with whitespace, control chars, or invisible Unicode format chars.
 */
export function neutralizeNoticeCsvCell(value: string): string {
  for (const ch of value) {
    if (NOTICE_CSV_FORMULA_TRIGGERS.has(ch)) return `'${value}`
    if (NOTICE_CSV_LEADING_IGNORABLE.test(ch)) continue
    return value
  }
  return value
}

/** Formats one rendered notice into a user-visible, formula-safe CSV row. */
export function noticeCsvRow(item: RenderedNoticeItem): readonly CsvCell[] {
  return [
    neutralizeNoticeCsvCell(formatDateTime(item.notice.created_at)),
    neutralizeNoticeCsvCell(item.notice.read_at ? "Đã đọc" : "Chưa đọc"),
    neutralizeNoticeCsvCell(item.topicLabel),
    neutralizeNoticeCsvCell(item.view.title),
    neutralizeNoticeCsvCell(item.view.body),
    neutralizeNoticeCsvCell(item.view.href ?? ""),
  ]
}

/**
 * Serializes rendered notices into a UTF-8 BOM, RFC-4180, formula-neutralized CSV string.
 * Contains ONLY user-visible rendered fields (never raw metadata JSON or tokens).
 */
export function buildNoticesCsv(items: readonly RenderedNoticeItem[]): string {
  const rows: (readonly CsvCell[])[] = [NOTICES_CSV_HEADERS, ...items.map(noticeCsvRow)]
  return buildCsv(rows, { bom: true, newline: "\r\n" })
}

export { NOTICE_TOPIC_FILTERS, NOTICE_TOPIC_LABELS }
