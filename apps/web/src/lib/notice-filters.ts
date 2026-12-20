import type { Db } from "@/lib/campaigns"
import { NOTICE_COLUMNS, type Notice } from "@/lib/notices"

/**
 * Smart inbox filtering, exhaustive topic classification, and bounded
 * `PGRST103`-safe pagination for `/quan-ly/thong-bao` (DOS/Give#397).
 *
 * Security invariants:
 * - Every database helper takes the caller-authenticated `dbAs(session.accessToken)`
 *   client and explicitly filters by `.eq("user_id", userId)` under RLS.
 *   Nothing here uses `dbService()`.
 * - Every known `give.notices.kind` maps to a Vietnamese topic bucket, and any
 *   unknown/future kind maps explicitly to `"other"` ("Khác") so no notice is
 *   ever silently dropped from the inbox or from topic filtering.
 */

export const NOTICE_STATUS_FILTERS = ["all", "unread"] as const
export type NoticeStatusFilter = (typeof NOTICE_STATUS_FILTERS)[number]

export const NOTICE_STATUS_LABELS: Record<NoticeStatusFilter, string> = {
  all: "Tất cả",
  unread: "Chưa đọc",
}

export const NOTICE_TOPIC_FILTERS = ["all", "donations", "campaigns", "following", "other"] as const
export type NoticeTopicFilter = (typeof NOTICE_TOPIC_FILTERS)[number]
export type NoticeTopicBucket = Exclude<NoticeTopicFilter, "all">
export type KnownNoticeTopic = Exclude<NoticeTopicBucket, "other">

export const NOTICE_TOPIC_LABELS: Record<NoticeTopicFilter, string> = {
  all: "Tất cả",
  donations: "Ủng hộ & thanh toán",
  campaigns: "Chiến dịch của tôi",
  following: "Đang theo dõi",
  other: "Khác",
}

/**
 * Exhaustive mapping of every `give.notices.kind` defined in `notices_kind_check`
 * and rendered by `describeNotice` (`apps/web/src/lib/notices.ts`).
 *
 * Unknown/future kinds fall back cleanly to `"other"` via `noticeTopicOfKind`.
 */
export const NOTICE_KIND_TOPICS = {
  // Donations, pledges, backer refunds, payment stop/resume, and monthly plans
  payment_due: "donations",
  payment_reminder: "donations",
  payment_account_changed: "donations",
  pledge_cancelled: "donations",
  pledge_lapsed: "donations",
  refund_due: "donations",
  payment_requests_stopped: "donations",
  payment_requests_resumed: "donations",
  plan_reminder: "donations",
  plan_followup: "donations",
  plan_ended: "donations",
  survey_ready: "donations",

  // Organizer campaign operations, disbursement/refund obligations, receiving accounts & moderation
  explain_spending: "campaigns",
  refund_owed: "campaigns",
  account_verified: "campaigns",
  account_rejected: "campaigns",
  moderator_inquiry: "campaigns",

  // Followed campaigns & organizers
  campaign_launched: "following",
  campaign_update_posted: "following",
  organizer_campaign_launched: "following",
  campaign_closing_soon: "following",
} as const satisfies Record<string, KnownNoticeTopic>

export type KnownNoticeKind = keyof typeof NOTICE_KIND_TOPICS

export const KNOWN_NOTICE_KINDS: readonly KnownNoticeKind[] = Object.keys(NOTICE_KIND_TOPICS) as KnownNoticeKind[]

function kindsForTopic(topic: KnownNoticeTopic): readonly KnownNoticeKind[] {
  return KNOWN_NOTICE_KINDS.filter((kind) => NOTICE_KIND_TOPICS[kind] === topic)
}

export const NOTICE_TOPIC_KINDS: Record<KnownNoticeTopic, readonly KnownNoticeKind[]> = {
  donations: kindsForTopic("donations"),
  campaigns: kindsForTopic("campaigns"),
  following: kindsForTopic("following"),
}

/** Number of notices displayed per page on `/quan-ly/thong-bao`. */
export const NOTICE_INBOX_PAGE_SIZE = 20

/** Hard upper bound on page number to prevent unbounded OFFSET scans (500 * 20 = 10,000 notices). */
export const NOTICE_MAX_PAGE = 500

export interface NoticeFilters {
  status: NoticeStatusFilter
  topic: NoticeTopicFilter
  page: number
}

export interface NoticePageResult {
  notices: Notice[]
  total: number
  page: number
  totalPages: number
  clamped: boolean
}

export function isNoticeTopicFilter(value: string): value is NoticeTopicFilter {
  return (NOTICE_TOPIC_FILTERS as readonly string[]).includes(value)
}

export function isNoticeStatusFilter(value: string): value is NoticeStatusFilter {
  return (NOTICE_STATUS_FILTERS as readonly string[]).includes(value)
}

/**
 * Classifies any `give.notices.kind` into its topic bucket.
 * Always falls back to `"other"` for unknown/future kinds (and prototype keys)
 * so no notice is ever silently dropped.
 */
export function noticeTopicOfKind(kind: string): NoticeTopicBucket {
  if (Object.prototype.hasOwnProperty.call(NOTICE_KIND_TOPICS, kind)) {
    return NOTICE_KIND_TOPICS[kind as KnownNoticeKind]
  }
  return "other"
}

function firstParam(value: string | string[] | undefined): string {
  return (Array.isArray(value) ? value[0] : value)?.trim() ?? ""
}

function parsePage(raw: string): number {
  if (!/^\d+$/.test(raw)) return 1
  const normalized = raw.replace(/^0+/, "")
  if (!normalized) return 1
  if (normalized.length > 9) return NOTICE_MAX_PAGE
  const parsed = Number.parseInt(normalized, 10)
  if (!Number.isSafeInteger(parsed) || parsed < 1) return 1
  return Math.min(parsed, NOTICE_MAX_PAGE)
}

/** Parses and normalizes `/quan-ly/thong-bao` query params (`status`, `topic`, `page`). */
export function parseNoticeFilters(params: Record<string, string | string[] | undefined>): NoticeFilters {
  const rawStatus = firstParam(params.status)
  const rawTopic = firstParam(params.topic)
  const rawPage = firstParam(params.page)

  const status: NoticeStatusFilter = rawStatus === "unread" ? "unread" : "all"
  const topic: NoticeTopicFilter = isNoticeTopicFilter(rawTopic) ? rawTopic : "all"
  const page = parsePage(rawPage)

  return { status, topic, page }
}

export function hasActiveNoticeFilters(filters: Pick<NoticeFilters, "status" | "topic">): boolean {
  return filters.status !== "all" || filters.topic !== "all"
}

/** Builds a canonical `/quan-ly/thong-bao` URL preserving active filters and omitting defaults. */
export function noticesHref(filters: Partial<NoticeFilters> = {}): string {
  const params = new URLSearchParams()
  if (filters.status === "unread") params.set("status", "unread")
  if (filters.topic && filters.topic !== "all" && isNoticeTopicFilter(filters.topic)) {
    params.set("topic", filters.topic)
  }
  if (typeof filters.page === "number" && Number.isFinite(filters.page)) {
    const safePage = Math.min(NOTICE_MAX_PAGE, Math.trunc(filters.page))
    if (safePage > 1) params.set("page", String(safePage))
  }
  const query = params.toString()
  return query ? `/quan-ly/thong-bao?${query}` : "/quan-ly/thong-bao"
}

/**
 * Applies a topic filter onto a PostgREST `notices` query (select or update).
 * - `"all"` applies no `kind` filter, so both known and future kinds match.
 * - `"donations" | "campaigns" | "following"` filters with `.in("kind", ...)`.
 * - `"other"` matches any unknown/future kind via `.not("kind", "in", "(...)")`.
 */
type TopicFilterQuery = {
  in(column: string, values: readonly string[]): unknown
  not(column: string, operator: string, value: string): unknown
}

export function applyNoticeTopicFilter<Q extends TopicFilterQuery>(query: Q, topic: NoticeTopicFilter): Q {
  if (topic === "all") return query
  if (topic === "other") {
    return query.not("kind", "in", `(${KNOWN_NOTICE_KINDS.join(",")})`) as Q
  }
  return query.in("kind", [...NOTICE_TOPIC_KINDS[topic]]) as Q
}

function buildFilteredNoticeQuery(
  db: Db,
  userId: string,
  filters: Pick<NoticeFilters, "status" | "topic">,
  columns: string,
  options?: { count?: "exact"; head?: boolean }
) {
  let query = options
    ? db.from("notices").select(columns, options).eq("user_id", userId)
    : db.from("notices").select(columns).eq("user_id", userId)
  if (filters.status === "unread") query = query.is("read_at", null)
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
 * Reads one bounded page of the signed-in user's notices under RLS (`dbAs`),
 * newest first with deterministic `(created_at DESC, id DESC)` ordering.
 *
 * Out-of-range pages (including PostgREST `PGRST103`) are recovered cleanly via
 * a head count and at most one clamped re-fetch to the last valid page; other
 * database/auth errors propagate to the error boundary.
 */
export async function listFilteredNotices(
  db: Db,
  userId: string,
  filters: NoticeFilters,
  pageSize = NOTICE_INBOX_PAGE_SIZE
): Promise<NoticePageResult> {
  const safePageSize = clampPageSize(pageSize)
  const requestedPage = clampRequestedPage(filters.page)
  const from = (requestedPage - 1) * safePageSize
  const to = from + safePageSize - 1

  const { data, error, count } = await buildFilteredNoticeQuery(db, userId, filters, NOTICE_COLUMNS, {
    count: "exact",
    head: false,
  })
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .range(from, to)

  if (error?.code === "PGRST103") {
    const counted = await buildFilteredNoticeQuery(db, userId, filters, "id", {
      count: "exact",
      head: true,
    })
    if (counted.error) throw counted.error
    const total = typeof counted.count === "number" && counted.count >= 0 ? counted.count : 0
    if (total === 0) {
      return { notices: [], total: 0, page: 1, totalPages: 1, clamped: requestedPage > 1 }
    }
    const totalPages = computeTotalPages(total, safePageSize)
    const clampedPage = Math.min(requestedPage, totalPages)
    const clampedFrom = (clampedPage - 1) * safePageSize
    const clampedTo = clampedFrom + safePageSize - 1
    const retry = await buildFilteredNoticeQuery(db, userId, filters, NOTICE_COLUMNS, {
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
    const retryTotalPages = computeTotalPages(retryTotal, safePageSize)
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
  const totalPages = computeTotalPages(total, safePageSize)

  if (rows.length === 0 && total > 0 && requestedPage > totalPages) {
    const clampedPage = totalPages
    const clampedFrom = (clampedPage - 1) * safePageSize
    const clampedTo = clampedFrom + safePageSize - 1
    const retry = await buildFilteredNoticeQuery(db, userId, filters, NOTICE_COLUMNS, {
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
    const retryTotalPages = computeTotalPages(retryTotal, safePageSize)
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
 * Counts unread notices of the user within a topic scope. Returns 0 on error,
 * matching `countUnreadNotices`.
 */
export async function countFilteredUnreadNotices(db: Db, userId: string, topic: NoticeTopicFilter): Promise<number> {
  try {
    const { count, error } = await buildFilteredNoticeQuery(db, userId, { status: "unread", topic }, "id", {
      count: "exact",
      head: true,
    })
    if (error) return 0
    return typeof count === "number" && count >= 0 ? count : 0
  } catch {
    return 0
  }
}

/**
 * Exact `created_at` watermark of the newest unread notice in `topic` scope,
 * returned verbatim from PostgREST (preserving microseconds) so mark-all-read
 * on page 2+ never swallows notices arriving after render. Returns `null` when
 * none exists or on error (never fabricates a client timestamp).
 */
export async function latestUnreadNoticeAt(db: Db, userId: string, topic: NoticeTopicFilter): Promise<string | null> {
  try {
    const { data, error } = await buildFilteredNoticeQuery(db, userId, { status: "unread", topic }, "created_at")
      .order("created_at", { ascending: false })
      .order("id", { ascending: false })
      .limit(1)
    if (error) return null
    const row = Array.isArray(data) ? (data[0] as { created_at?: unknown } | undefined) : undefined
    return typeof row?.created_at === "string" && row.created_at.length > 0 ? row.created_at : null
  } catch {
    return null
  }
}
