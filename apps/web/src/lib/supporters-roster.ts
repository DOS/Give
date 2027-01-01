import type { CampaignType, Db } from "./campaigns"
import { donationStatusLabel, type DonationStatus } from "./contributions"
import { buildCsv, csvFilenameSlug, type CsvCell } from "./csv"
import { formatDateTime } from "./format"
import { fulfillmentLabel, isFulfillmentStatus, type FulfillmentStatus } from "./fulfillment"
import { isUuid } from "./ids"
import { INVISIBLE_CHARS_RE } from "./pii-guard"
import { awaitsPayment, overpaid, pledgeStatusLabel, type PledgeStatus } from "./pledges"
import { escapeRegexPattern } from "./statement"

/**
 * Organizer Campaign Supporters & Pledges Roster + Zero-PII Reconciliation CSV
 * (DOS/Give#433).
 *
 * Security, privacy, and money invariants:
 * - Reads strictly via caller-authenticated `dbAs(session.accessToken)` under
 *   owner RLS (`contributions_read` + `ledger_entries_read`); ZERO `dbService()`.
 * - Explicit zero-PII column list: NEVER selects `guest_email`, `guest_name`,
 *   `shipping_address`, `contributor_user_id`, or `status_token_hash`.
 * - Masks EVERY `is_anonymous === true` row's display name as
 *   `"Người ủng hộ ẩn danh"` and scrubs `public_name` to `null` at the mapping
 *   boundary so neither UI nor CSV can ever leak a stored `public_name`.
 * - Honest net-refund accounting: embeds `refunds:ledger_entries!contribution_id(amount)`
 *   filtered to `refunds.bucket = 'refunded'` and FAILS CLOSED if the `refunds`
 *   embed is missing (`!Array.isArray(row.refunds)` -> throws, matching
 *   `reconciliation.ts:525`).
 * - Linear-time, PostgREST-injection-safe search via `imatch` (`~*`) with
 *   regex-metacharacter escaping and double-quoted PostgREST logic-tree values,
 *   never matching `public_name` on anonymous rows.
 */

export const SUPPORTERS_ROSTER_PAGE_SIZE = 50
export const SUPPORTERS_ROSTER_MAX_PAGE = 10_000
export const SUPPORTERS_EXPORT_MAX_ROWS = 5_000
/** Safely under PostgREST's 1,000-row cap even with +1 lookahead. */
export const SUPPORTERS_EXPORT_BATCH_SIZE = 500
export const SUPPORTERS_QUERY_MAX_LENGTH = 80

export const ANONYMOUS_SUPPORTER_LABEL = "Người ủng hộ ẩn danh"
export const UNNAMED_SUPPORTER_LABEL = "Người ủng hộ"

export const DONATION_ROSTER_STATUSES: readonly DonationStatus[] = ["awaiting_transfer", "received", "expired"]

export const PLEDGE_ROSTER_STATUSES: readonly PledgeStatus[] = [
  "pledged",
  "payment_due",
  "partially_paid",
  "paid",
  "refund_due",
  "refunded",
  "lapsed",
  "cancelled",
]

export type RosterStatus = DonationStatus | PledgeStatus

export const ALL_ROSTER_STATUSES: readonly RosterStatus[] = [...DONATION_ROSTER_STATUSES, ...PLEDGE_ROSTER_STATUSES]

/** Explicit zero-PII column list for `give.contributions`. */
export const SUPPORTERS_ROSTER_COLUMNS =
  "id, kind, reference_code, intended_amount, received_amount, status, public_name, is_anonymous, reward_tier_id, payment_due_at, fulfillment_status, created_at"

const SUPPORTERS_ROSTER_SELECT = `${SUPPORTERS_ROSTER_COLUMNS}, refunds:ledger_entries!contribution_id(amount)`

export type RosterContributionKind = "donation" | "pledge"

export interface SupporterRosterRow {
  id: string
  kind: RosterContributionKind
  reference_code: string
  intended_amount: number
  received_amount: number
  refunded_amount: number
  /** Honest net received: `received_amount - refunded_amount`. */
  net_received: number
  /** Paid pledge overpayment still owed back: `max(0, net_received - intended_amount)`. */
  overpaid_amount: number
  /** Remaining refund owed to backer (`refund_due` net received, or paid overpayment). */
  refund_owed_amount: number
  /** Remaining transfer expected from supporter (`payment_due`/`partially_paid` pledge or unpaid donation). */
  amount_due: number
  is_overpaid: boolean
  is_refund_due: boolean
  needs_refund_attention: boolean
  status: string
  /** Scrubbed to `null` whenever `is_anonymous === true`. */
  public_name: string | null
  is_anonymous: boolean
  /** Always `"Người ủng hộ ẩn danh"` when `is_anonymous === true`. */
  display_name: string
  reward_tier_id: string | null
  payment_due_at: string | null
  fulfillment_status: FulfillmentStatus | null
  created_at: string
}

export interface SupportersRosterFilters {
  status: RosterStatus | null
  /** A reward tier UUID, `"none"` for pledges without a reward, or `null` for all. */
  tier: string | null
  q: string | null
  /** 1-based page number of `SUPPORTERS_ROSTER_PAGE_SIZE` rows. */
  page: number
}

export interface SupportersRosterCursor {
  created_at: string
  id: string
}

interface RawSupporterRosterRow {
  id: string
  kind: string
  reference_code: string
  intended_amount: unknown
  received_amount: unknown
  status: string
  public_name: string | null
  is_anonymous: boolean
  reward_tier_id: string | null
  payment_due_at: string | null
  fulfillment_status: string | null
  created_at: string
  refunds?: { amount: unknown }[] | null
}

function toAmount(value: unknown): number {
  if (typeof value !== "number" && (typeof value !== "string" || value.trim() === "")) {
    throw new Error("Invalid money amount")
  }
  const n = Number(value)
  if (!Number.isFinite(n)) throw new Error("Invalid money amount")
  return n
}

function firstParam(value: string | string[] | undefined): string {
  return (Array.isArray(value) ? value[0] : value) ?? ""
}

function parsePage(value: string): number {
  if (!/^[1-9][0-9]*$/.test(value)) return 1
  return Math.min(Number(value), SUPPORTERS_ROSTER_MAX_PAGE)
}

export function statusesForCampaignType(type: CampaignType): readonly RosterStatus[] {
  return type === "back" ? PLEDGE_ROSTER_STATUSES : DONATION_ROSTER_STATUSES
}

export function isRosterStatus(value: unknown, campaignType?: CampaignType): value is RosterStatus {
  if (typeof value !== "string") return false
  const allowed: readonly string[] = campaignType ? statusesForCampaignType(campaignType) : ALL_ROSTER_STATUSES
  return allowed.includes(value)
}

export function rosterStatusLabel(kind: string, status: string): string {
  return kind === "pledge" ? pledgeStatusLabel(status) : donationStatusLabel(status)
}

export function supporterDisplayName(row: { is_anonymous: boolean; public_name: string | null }): string {
  if (row.is_anonymous) return ANONYMOUS_SUPPORTER_LABEL
  const trimmed = row.public_name?.trim()
  return trimmed && trimmed.length > 0 ? trimmed : UNNAMED_SUPPORTER_LABEL
}

/**
 * Strips ASCII control characters, collapses whitespace, and caps length to
 * `SUPPORTERS_QUERY_MAX_LENGTH` code points in strict linear time.
 */
export function normalizeSupportersSearch(value: string | null | undefined): string | null {
  if (!value) return null
  const cleaned = value
    .replace(/[\u0000-\u001f\u007f]+/g, " ")
    .replace(INVISIBLE_CHARS_RE, "")
    .trim()
    .replace(/\s+/g, " ")
  if (!cleaned) return null
  const bounded = Array.from(cleaned).slice(0, SUPPORTERS_QUERY_MAX_LENGTH).join("").trim()
  return bounded || null
}

/**
 * Parses URL search parameters for `/quan-ly/chien-dich/[id]/nguoi-ung-ho` and its CSV
 * export route. Unknown or invalid values safely fall back to defaults.
 */
export function parseSupportersRosterFilters(
  params: Record<string, string | string[] | undefined>,
  campaignType?: CampaignType
): SupportersRosterFilters {
  const rawStatus = firstParam(params.status).trim()
  const rawTier = firstParam(params.tier).trim()
  const status = isRosterStatus(rawStatus, campaignType) ? rawStatus : null
  const tier =
    campaignType === "give" ? null : rawTier === "none" ? "none" : isUuid(rawTier) ? rawTier.toLowerCase() : null
  return {
    status,
    tier,
    q: normalizeSupportersSearch(firstParam(params.q)),
    page: parsePage(firstParam(params.page)),
  }
}

export function countActiveSupportersFilters(filters: Pick<SupportersRosterFilters, "status" | "tier" | "q">): number {
  let count = 0
  if (filters.status) count += 1
  if (filters.tier) count += 1
  if (normalizeSupportersSearch(filters.q)) count += 1
  return count
}

export function hasActiveSupportersFilters(filters: Pick<SupportersRosterFilters, "status" | "tier" | "q">): boolean {
  return countActiveSupportersFilters(filters) > 0
}

/** Builds a `/quan-ly/chien-dich/[id]/nguoi-ung-ho` URL, omitting empty and default params. */
export function supportersRosterHref(campaignId: string, filters: Partial<SupportersRosterFilters> = {}): string {
  const params = new URLSearchParams()
  if (filters.status) params.set("status", filters.status)
  if (filters.tier) params.set("tier", filters.tier)
  const cleanQ = normalizeSupportersSearch(filters.q)
  if (cleanQ) params.set("q", cleanQ)
  if (filters.page && filters.page > 1) params.set("page", String(filters.page))
  const query = params.toString()
  const base = `/quan-ly/chien-dich/${campaignId}/nguoi-ung-ho`
  return query ? `${base}?${query}` : base
}

/** Builds a `/quan-ly/chien-dich/[id]/nguoi-ung-ho/export` URL preserving active filters. */
export function supportersExportHref(
  campaignId: string,
  filters: Partial<Pick<SupportersRosterFilters, "status" | "tier" | "q">> = {}
): string {
  const params = new URLSearchParams()
  if (filters.status) params.set("status", filters.status)
  if (filters.tier) params.set("tier", filters.tier)
  const cleanQ = normalizeSupportersSearch(filters.q)
  if (cleanQ) params.set("q", cleanQ)
  const query = params.toString()
  const base = `/quan-ly/chien-dich/${campaignId}/nguoi-ung-ho/export`
  return query ? `${base}?${query}` : base
}

export function supportersExportFilename(campaign: { slug: string }): string {
  return `nguoi-ung-ho-${csvFilenameSlug(campaign.slug, "chien-dich")}.csv`
}

function quotePostgrestValue(value: string): string {
  return `"${value.replaceAll("\\", "\\\\").replaceAll('"', '\\"')}"`
}

/**
 * PostgREST `.or(...)` search filter for the supporters roster.
 *
 * Searches ONLY `reference_code` (opaque `GV…` code, normalizing spaces/dots/
 * hyphens for ASCII code lookups like `"gv 7k2m-9qx"`) and `public_name` on
 * explicitly non-anonymous rows (`is_anonymous.is.false`) so anonymous donors
 * can never be discovered by a legacy or stored `public_name`.
 *
 * Uses `imatch` (`~*`) with regex-metacharacter escaping and PostgREST
 * double-quoting so commas, parentheses, quotes, wildcards, and regex
 * operators can never break out of the PostgREST logic-tree AST or trigger
 * ReDoS/wildcard distortion.
 */
export function supportersSearchFilter(rawQuery: string): string | null {
  const clean = normalizeSupportersSearch(rawQuery)
  if (!clean) return null
  const cleanPattern = quotePostgrestValue(escapeRegexPattern(clean))
  const compactCode = /^[A-Za-z0-9\s.-]+$/.test(clean) ? clean.replace(/[\s.-]+/g, "").toUpperCase() : null
  const refPattern =
    compactCode && compactCode.length > 0 ? quotePostgrestValue(escapeRegexPattern(compactCode)) : cleanPattern
  return [`reference_code.imatch.${refPattern}`, `and(is_anonymous.is.false,public_name.imatch.${cleanPattern})`].join(
    ","
  )
}

/**
 * PostgREST `.or(...)` filter matching rows strictly after `cursor` in
 * deterministic `(created_at DESC, id DESC)` order for keyset pagination.
 */
export function supportersCursorFilter(cursor: SupportersRosterCursor): string {
  const createdAt = quotePostgrestValue(cursor.created_at)
  const id = quotePostgrestValue(cursor.id)
  return `created_at.lt.${createdAt},and(created_at.eq.${createdAt},id.lt.${id})`
}

/**
 * Maps a raw `give.contributions` row (with embedded `refunds`) into a
 * zero-PII, honest-net-refund `SupporterRosterRow`.
 *
 * Fails closed if the `refunds` ledger embed is missing (matching
 * `reconciliation.ts:525`) and scrubs `public_name` whenever `is_anonymous`
 * is true.
 */
export function mapSupporterRosterRow(raw: RawSupporterRosterRow): SupporterRosterRow {
  if (!Array.isArray(raw.refunds)) {
    throw new Error("Supporters roster query did not return ledger refunds")
  }
  const kind: RosterContributionKind = raw.kind === "pledge" ? "pledge" : "donation"
  const intended_amount = toAmount(raw.intended_amount)
  const received_amount = toAmount(raw.received_amount)
  const refunded_amount = raw.refunds.reduce((sum, r) => sum + toAmount(r.amount), 0)
  const net_received = received_amount - refunded_amount

  const overpaid_amount =
    kind === "pledge" ? overpaid({ status: raw.status, intended_amount, received_amount: net_received }) : 0
  const is_overpaid = overpaid_amount > 0
  const is_refund_due = kind === "pledge" && raw.status === "refund_due"
  const refund_owed_amount = is_refund_due ? Math.max(0, net_received) : overpaid_amount
  const amount_due =
    kind === "pledge" && awaitsPayment(raw.status)
      ? Math.max(0, intended_amount - net_received)
      : kind === "donation" && raw.status === "awaiting_transfer" && refunded_amount === 0
        ? Math.max(0, intended_amount - received_amount)
        : 0

  const is_anonymous = raw.is_anonymous === true
  const safePublicName = is_anonymous ? null : (raw.public_name ?? null)
  const display_name = supporterDisplayName({ is_anonymous, public_name: safePublicName })

  return {
    id: raw.id,
    kind,
    reference_code: raw.reference_code,
    intended_amount,
    received_amount,
    refunded_amount,
    net_received,
    overpaid_amount,
    refund_owed_amount,
    amount_due,
    is_overpaid,
    is_refund_due,
    needs_refund_attention: is_overpaid || is_refund_due,
    status: raw.status,
    public_name: safePublicName,
    is_anonymous,
    display_name,
    reward_tier_id: raw.reward_tier_id ?? null,
    payment_due_at: raw.payment_due_at ?? null,
    fulfillment_status: isFulfillmentStatus(raw.fulfillment_status) ? raw.fulfillment_status : null,
    created_at: raw.created_at,
  }
}

function buildRosterQuery(
  db: Db,
  campaignId: string,
  filters: Pick<SupportersRosterFilters, "status" | "tier" | "q">,
  columns: string,
  options?: { count?: "exact"; head?: boolean },
  includeRefunds = true
) {
  let query = options
    ? db.from("contributions").select(columns, options).eq("campaign_id", campaignId)
    : db.from("contributions").select(columns).eq("campaign_id", campaignId)
  if (includeRefunds) {
    query = query.eq("refunds.bucket", "refunded")
  }
  if (filters.status && isRosterStatus(filters.status)) {
    query = query.eq("status", filters.status)
  }
  if (filters.tier === "none") {
    query = query.is("reward_tier_id", null)
  } else if (filters.tier && isUuid(filters.tier)) {
    query = query.eq("reward_tier_id", filters.tier.toLowerCase())
  }
  if (filters.q) {
    const searchOr = supportersSearchFilter(filters.q)
    if (searchOr) query = query.or(searchOr)
  }
  return query
}

/**
 * One bounded 50-row page of a campaign's supporters & pledges roster in
 * deterministic `(created_at DESC, id DESC)` order, read under owner RLS via
 * `dbAs(session.accessToken)`. Handles `PGRST103` (requested page past end)
 * cleanly by returning an empty page with the real total count.
 */
export async function listSupportersRoster(
  db: Db,
  campaignId: string,
  filters: Pick<SupportersRosterFilters, "status" | "tier" | "q"> & { page?: number }
): Promise<{ rows: SupporterRosterRow[]; total: number }> {
  const page = Math.max(1, Math.min(SUPPORTERS_ROSTER_MAX_PAGE, Math.trunc(filters.page ?? 1)))
  const from = (page - 1) * SUPPORTERS_ROSTER_PAGE_SIZE
  const to = from + SUPPORTERS_ROSTER_PAGE_SIZE - 1

  const { data, error, count } = await buildRosterQuery(
    db,
    campaignId,
    filters,
    SUPPORTERS_ROSTER_SELECT,
    { count: "exact", head: false },
    true
  )
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .range(from, to)

  if (error?.code === "PGRST103") {
    const counted = await buildRosterQuery(db, campaignId, filters, "id", { count: "exact", head: true }, false)
    if (counted.error) throw counted.error
    return { rows: [], total: counted.count ?? 0 }
  }
  if (error) throw error

  const rows = ((data ?? []) as unknown as RawSupporterRosterRow[]).map(mapSupporterRosterRow)
  return { rows, total: count ?? (rows.length > 0 ? from + rows.length : 0) }
}

/**
 * Reads one keyset-paginated batch strictly after `cursor` in deterministic
 * `(created_at DESC, id DESC)` order with `limit + 1` lookahead so CSV export
 * detects truncation accurately without `COUNT(*)`.
 */
export async function listSupportersRosterKeyset(
  db: Db,
  campaignId: string,
  filters: Pick<SupportersRosterFilters, "status" | "tier" | "q">,
  cursor: SupportersRosterCursor | null = null,
  limit = SUPPORTERS_EXPORT_BATCH_SIZE
): Promise<{ rows: SupporterRosterRow[]; nextCursor: SupportersRosterCursor | null; hasMore: boolean }> {
  const normalizedLimit = Number.isFinite(limit) ? Math.trunc(limit) : SUPPORTERS_EXPORT_BATCH_SIZE
  const safeLimit = Math.max(1, Math.min(SUPPORTERS_EXPORT_BATCH_SIZE, normalizedLimit))

  let query = buildRosterQuery(db, campaignId, filters, SUPPORTERS_ROSTER_SELECT, undefined, true)
  if (cursor) {
    query = query.or(supportersCursorFilter(cursor))
  }
  const { data, error } = await query
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .limit(safeLimit + 1)

  if (error) throw error

  const fetched = ((data ?? []) as unknown as RawSupporterRosterRow[]).map(mapSupporterRosterRow)
  const hasMore = fetched.length > safeLimit
  const rows = hasMore ? fetched.slice(0, safeLimit) : fetched
  const last = rows.at(-1)
  const nextCursor = hasMore && last ? { created_at: last.created_at, id: last.id } : null
  return { rows, nextCursor, hasMore }
}

export const SUPPORTERS_CSV_HEADERS = [
  "Mã tham chiếu",
  "Loại",
  "Trạng thái",
  "Người ủng hộ",
  "Ẩn danh",
  "Số tiền cam kết / dự kiến (VND)",
  "Đã nhận (VND)",
  "Đã hoàn (VND)",
  "Thực nhận sau hoàn (VND)",
  "Chuyển thừa cần hoàn (VND)",
  "Còn phải hoàn (VND)",
  "Còn cần thanh toán (VND)",
  "Phần thưởng",
  "Tình trạng giao quà",
  "Hạn thanh toán (ISO)",
  "Thời gian tạo (ISO)",
  "Thời gian tạo hiển thị",
] as const

export function supporterCsvRow(row: SupporterRosterRow, tierTitle: ReadonlyMap<string, string>): readonly CsvCell[] {
  const safeName = row.is_anonymous ? ANONYMOUS_SUPPORTER_LABEL : row.display_name
  const tierLabel =
    row.kind === "pledge"
      ? row.reward_tier_id
        ? (tierTitle.get(row.reward_tier_id) ?? "Phần thưởng")
        : "Không nhận quà"
      : ""
  const deliveryLabel = row.kind === "pledge" && row.status === "paid" ? fulfillmentLabel(row.fulfillment_status) : ""

  return [
    row.reference_code,
    row.kind === "pledge" ? "Cam kết dự án" : "Ủng hộ trực tiếp",
    rosterStatusLabel(row.kind, row.status),
    safeName,
    row.is_anonymous ? "Có" : "Không",
    row.intended_amount,
    row.received_amount,
    row.refunded_amount,
    row.net_received,
    row.overpaid_amount,
    row.refund_owed_amount,
    row.amount_due,
    tierLabel,
    deliveryLabel,
    row.payment_due_at ?? "",
    row.created_at,
    formatDateTime(row.created_at),
  ]
}

/** Builds a UTF-8 BOM, RFC-4180, DDE-safe zero-PII reconciliation CSV string. */
export function buildSupportersRosterCsv(
  rows: readonly SupporterRosterRow[],
  tierTitle: ReadonlyMap<string, string>
): string {
  return buildCsv([SUPPORTERS_CSV_HEADERS, ...rows.map((row) => supporterCsvRow(row, tierTitle))])
}
