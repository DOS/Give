import { siteOrigin } from "./auth/origin"
import { isPublicStatus, STATUS_LABELS, type CampaignStatus, type Db } from "./campaigns"
import { buildCsv, csvFilenameSlug, type CsvCell } from "./csv"
import { formatDateTime } from "./format"
import { fulfillmentLabel, isFulfillmentStatus, type FulfillmentStatus } from "./fulfillment"
import { paymentRequestsStopped } from "./payment-requests"
import { awaitsPayment, deliveryMonth, paymentWindowClosed, pledgeStatusLabel } from "./pledges"
import { SLUG_PATTERN } from "./slug"
import {
  canBackerSubmitSurvey,
  listOpenSurveysForCampaigns,
  listRespondedContributionIds,
  type CampaignSurvey,
} from "./surveys"

/**
 * Backer Reward Fulfillment Command Center & Backing Portfolio Hub
 * (`/quan-ly/ung-ho` & `/quan-ly/ung-ho/export`, DOS/Give#453).
 *
 * Security, privacy, and money invariants:
 * - Reads strictly via caller-authenticated `dbAs(session.accessToken)` under
 *   RLS with explicit `.eq("contributor_user_id", userId)` and `.eq("kind", "pledge")`
 *   using explicit zero-PII column lists ONLY (ZERO `dbService()`, ZERO `*`,
 *   ZERO `shipping_address`, `guest_email`, `guest_name`, `status_token_hash`,
 *   `organizer_id`, `review_note`).
 * - Fails closed on all non-`PGRST103` DB errors (never swallows query failures
 *   into fake `0 ₫` totals or empty CSVs).
 * - Confirmed backed VND sums strictly `received_amount` where `status === "paid"`
 *   for VND campaigns (`kind = 'pledge'` rows in `give.contributions` use `"paid"`
 *   as their confirmed/verified status, matching `isVerifiedContribution` and
 *   `isPledgeReceiptEligible`). Any non-VND paid pledges are excluded from the
 *   VND sum and disclosed explicitly.
 * - Deterministic `(created_at DESC, id DESC)` keyset scan capped at 5,000
 *   visible pledges with `limit + 1` lookahead (`PGRST103`-safe, exact 5,000 vs
 *   5,001 truncation detection, replaced cancelled-pledge deduplication).
 * - Public campaign & statement links are strictly gated on `isPublicStatus`
 *   and `SLUG_PATTERN`.
 * - VietQR payment CTAs are strictly suppressed when `payments_stopped_at` is
 *   set on the campaign (DOS/Give#89/#93) or when the payment window is closed.
 * - CSV export flows through `buildCsv(..., { bom: true })` (UTF-8 BOM +
 *   RFC-4180 + DDE formula neutralization).
 */

export const BACKER_PLEDGE_STATUS_FILTERS = ["all", "pledged", "awaiting_payment", "paid", "refund", "closed"] as const
export type BackerPledgeStatusFilter = (typeof BACKER_PLEDGE_STATUS_FILTERS)[number]

export const BACKER_PLEDGE_STATUS_FILTER_LABELS: Record<BackerPledgeStatusFilter, string> = {
  all: "Tất cả",
  pledged: "Đang cam kết",
  awaiting_payment: "Chờ thanh toán",
  paid: "Đã thanh toán",
  refund: "Hoàn tiền",
  closed: "Đã hủy / Quá hạn",
}

export const BACKER_FULFILLMENT_FILTERS = [
  "all",
  "unreported",
  "pending",
  "in_progress",
  "shipped",
  "delivered",
  "issue",
] as const
export type BackerFulfillmentFilter = (typeof BACKER_FULFILLMENT_FILTERS)[number]

export const BACKER_FULFILLMENT_FILTER_LABELS: Record<BackerFulfillmentFilter, string> = {
  all: "Tất cả giao quà",
  unreported: "Chưa cập nhật",
  pending: "Chờ chuẩn bị",
  in_progress: "Đang chuẩn bị",
  shipped: "Đã gửi đi",
  delivered: "Đã giao",
  issue: "Có vấn đề",
}

export const BACKER_SURVEY_FILTERS = ["all", "pending", "submitted"] as const
export type BackerSurveyFilter = (typeof BACKER_SURVEY_FILTERS)[number]

export const BACKER_SURVEY_FILTER_LABELS: Record<BackerSurveyFilter, string> = {
  all: "Tất cả khảo sát",
  pending: "Cần trả lời khảo sát",
  submitted: "Đã trả lời khảo sát",
}

export type BackerSurveyStatus = "pending" | "submitted" | "none"

export const BACKER_SURVEY_STATUS_LABELS: Record<BackerSurveyStatus, string> = {
  pending: "Cần trả lời khảo sát",
  submitted: "Đã trả lời khảo sát",
  none: "Không yêu cầu",
}

/** Maximum visible pledge rows scanned in one hub render or CSV export. */
export const BACKER_PLEDGES_MAX_ROWS = 5_000
/** Rows fetched per keyset batch (safely under PostgREST's 1,000-row cap even with +1 lookahead). */
export const BACKER_PLEDGES_BATCH_SIZE = 500
/** Pledges rendered per page on `/quan-ly/ung-ho`. */
export const BACKER_PLEDGES_PAGE_SIZE = 25
/** Upper bound on `?page=` query param to prevent integer overflow. */
export const MAX_BACKER_PLEDGES_PAGE = 10_000

const REWARD_TIERS_CHUNK_SIZE = 100
const REWARD_TIERS_CONCURRENCY = 5

/**
 * Explicit zero-PII column list for the caller's own pledges in `give.contributions`.
 * Deliberately omits `shipping_address`, `guest_email`, `guest_name`,
 * `status_token_hash`, `organizer_id`, `review_note`, `public_name`, and `message`.
 */
export const BACKER_PLEDGE_COLUMNS =
  "id, kind, campaign_id, reference_code, intended_amount, received_amount, status, " +
  "is_anonymous, payment_due_at, refund_due_at, fulfillment_status, fulfillment_note, " +
  "fulfillment_updated_at, reward_tier_id, created_at, " +
  "campaign:campaigns(slug, title, status, type, asset, ends_at, payments_stopped_at)"

/** Explicit public/non-PII columns read from `give.reward_tiers` for reward badges & delivery ETA. */
export const REWARD_TIER_SUMMARY_COLUMNS = "id, title, estimated_delivery, requires_shipping"

export interface BackerPledgeCampaign {
  slug: string
  title: string
  status: CampaignStatus
  type: string
  asset: string | null
  ends_at: string | null
  payments_stopped_at: string | null
}

export interface BackerPledgeRow {
  id: string
  kind: "pledge" | string
  campaign_id: string
  reference_code: string
  intended_amount: number
  received_amount: number
  status: string
  is_anonymous: boolean
  payment_due_at: string | null
  refund_due_at: string | null
  fulfillment_status: FulfillmentStatus | null
  fulfillment_note: string | null
  fulfillment_updated_at: string | null
  reward_tier_id: string | null
  created_at: string
  campaign: BackerPledgeCampaign | null
}

export interface BackerRewardTierInfo {
  id: string
  title: string
  estimated_delivery: string | null
  requires_shipping: boolean
}

export interface BackerPledgeCursor {
  created_at: string
  id: string
}

export interface BackerPledgesFilters {
  status: BackerPledgeStatusFilter
  fulfillment: BackerFulfillmentFilter
  survey: BackerSurveyFilter
  page: number
}

export interface BackerPledgeItem {
  pledge: BackerPledgeRow
  tier: BackerRewardTierInfo | null
  campaignTitle: string
  /** Public campaign path gated strictly on `isPublicStatus` + `SLUG_PATTERN`. */
  campaignHref: string | null
  /** Public campaign statement path gated strictly on `isPublicStatus` + `SLUG_PATTERN`. */
  statementHref: string | null
  /**
   * Confirmed-pledge public statement deep-link (`/chien-dich/[slug]/sao-ke?q=<reference_code>`),
   * populated strictly when `pledge.status === "paid"`, the campaign is public, and
   * `reference_code` is non-empty. Always `null` for unpaid or non-public pledges.
   */
  statementVerifyHref: string | null
  /** Private pledge detail / VietQR payment page path (`/quan-ly/ung-ho/[code]`). */
  detailHref: string
  /** Direct anchor to the backer survey section when a survey applies (`/quan-ly/ung-ho/[code]#khao-sat`). */
  surveyHref: string | null
  openSurveyTitle: string | null
  surveyStatus: BackerSurveyStatus
  isPaymentsStopped: boolean
  isPaymentWindowClosed: boolean
  /** True only when awaiting payment, before deadline, and payment requests are not stopped. */
  canPayNow: boolean
  /** True strictly when `status === "paid"` (`kind = 'pledge'`). */
  isConfirmedPaid: boolean
  /** Confirmed paid VND amount (`received_amount` strictly for paid VND pledges; 0 otherwise). */
  confirmedVnd: number
  /** Normalized asset code (defaults to `"VND"`). */
  asset: string
  isVnd: boolean
  /** Normalized delivery bucket for paid pledges (`null` for non-paid pledges or no-reward pledges with no status). */
  fulfillmentBucket: Exclude<BackerFulfillmentFilter, "all"> | null
}

export interface BackerPledgesSummary {
  totalPledgesCount: number
  activePledgedCount: number
  awaitingPaymentCount: number
  payableNowCount: number
  paidPledgesCount: number
  /** Sum of `received_amount` across strictly `status === "paid"` VND pledges (never `intended_amount`). */
  confirmedBackedVnd: number
  /** Paid pledges whose campaign asset is non-VND (excluded from `confirmedBackedVnd` and disclosed honestly). */
  nonVndPaidCount: number
  nonVndAssets: string[]
  pendingSurveysCount: number
  submittedSurveysCount: number
  unreportedFulfillmentCount: number
  pendingFulfillmentCount: number
  inProgressFulfillmentCount: number
  shippedCount: number
  deliveredCount: number
  issueCount: number
  refundCount: number
  closedCount: number
}

export interface BackerPledgesPageSlice {
  rows: BackerPledgeItem[]
  total: number
  page: number
  pageSize: number
  totalPages: number
  isOutOfRange: boolean
}

export interface BackerPledgesHubData {
  items: BackerPledgeItem[]
  summary: BackerPledgesSummary
  pendingSurveys: BackerPledgeItem[]
  isTruncated: boolean
}

function nonNegativeAmount(value: unknown): number {
  const n = typeof value === "number" ? value : Number(value ?? 0)
  return Number.isFinite(n) && n > 0 ? n : 0
}

function normalizeAsset(value: unknown): string {
  if (typeof value !== "string") return "VND"
  const trimmed = value.trim().toUpperCase()
  return trimmed.length > 0 ? trimmed : "VND"
}

function firstParam(value: string | string[] | undefined): string {
  return (Array.isArray(value) ? value[0] : value)?.trim() ?? ""
}

function parsePageParam(raw: string): number {
  if (!/^[1-9][0-9]*$/.test(raw)) return 1
  const n = Number(raw)
  return Number.isSafeInteger(n) ? Math.min(n, MAX_BACKER_PLEDGES_PAGE) : MAX_BACKER_PLEDGES_PAGE
}

function isStatusFilter(value: string): value is BackerPledgeStatusFilter {
  return (BACKER_PLEDGE_STATUS_FILTERS as readonly string[]).includes(value)
}

function isFulfillmentFilter(value: string): value is BackerFulfillmentFilter {
  return (BACKER_FULFILLMENT_FILTERS as readonly string[]).includes(value)
}

function isSurveyFilter(value: string): value is BackerSurveyFilter {
  return (BACKER_SURVEY_FILTERS as readonly string[]).includes(value)
}

/** Parses and allowlists `/quan-ly/ung-ho` and `/quan-ly/ung-ho/export` query parameters. */
export function parseBackerPledgesFilters(params: Record<string, string | string[] | undefined>): BackerPledgesFilters {
  const rawStatus = firstParam(params.status)
  const rawFulfillment = firstParam(params.fulfillment)
  const rawSurvey = firstParam(params.survey)
  const rawPage = firstParam(params.page)

  return {
    status: isStatusFilter(rawStatus) ? rawStatus : "all",
    fulfillment: isFulfillmentFilter(rawFulfillment) ? rawFulfillment : "all",
    survey: isSurveyFilter(rawSurvey) ? rawSurvey : "all",
    page: parsePageParam(rawPage),
  }
}

export function hasActiveBackerPledgesFilters(
  filters: Pick<BackerPledgesFilters, "status" | "fulfillment" | "survey">
): boolean {
  return filters.status !== "all" || filters.fulfillment !== "all" || filters.survey !== "all"
}

function buildFilterSearchParams(filters: Partial<BackerPledgesFilters>, includePage: boolean): URLSearchParams {
  const params = new URLSearchParams()
  if (filters.status && filters.status !== "all") params.set("status", filters.status)
  if (filters.fulfillment && filters.fulfillment !== "all") params.set("fulfillment", filters.fulfillment)
  if (filters.survey && filters.survey !== "all") params.set("survey", filters.survey)
  if (includePage && typeof filters.page === "number" && filters.page > 1) {
    params.set("page", String(Math.min(MAX_BACKER_PLEDGES_PAGE, Math.trunc(filters.page))))
  }
  return params
}

/** Builds a `/quan-ly/ung-ho` URL omitting defaults so `"Tất cả"` resets cleanly to `/quan-ly/ung-ho`. */
export function backerPledgesHref(filters: Partial<BackerPledgesFilters> = {}): string {
  const query = buildFilterSearchParams(filters, true).toString()
  return query ? `/quan-ly/ung-ho?${query}` : "/quan-ly/ung-ho"
}

/** Builds a `/quan-ly/ung-ho/export` URL preserving active filters (omitting pagination and defaults). */
export function backerPledgesExportHref(
  filters: Partial<Pick<BackerPledgesFilters, "status" | "fulfillment" | "survey">> = {}
): string {
  const query = buildFilterSearchParams(filters, false).toString()
  return query ? `/quan-ly/ung-ho/export?${query}` : "/quan-ly/ung-ho/export"
}

/** Safe ASCII CSV filename restricted to `[a-z0-9-]`. */
export function backerPledgesExportFilename(
  filters: Partial<Pick<BackerPledgesFilters, "status" | "fulfillment" | "survey">> = {}
): string {
  const parts = ["give-cam-ket-cua-toi"]
  if (filters.status && filters.status !== "all") parts.push(filters.status)
  if (filters.fulfillment && filters.fulfillment !== "all") parts.push(`giao-qua-${filters.fulfillment}`)
  if (filters.survey && filters.survey !== "all") parts.push(`khao-sat-${filters.survey}`)
  return `${csvFilenameSlug(parts.join("-"), "give-cam-ket-cua-toi")}.csv`
}

/** Public campaign page path gated strictly on `isPublicStatus` + `SLUG_PATTERN`. */
export function publicPledgeCampaignHref(
  campaign: { slug: string; status: CampaignStatus } | null | undefined
): string | null {
  if (!campaign || !isPublicStatus(campaign.status) || !SLUG_PATTERN.test(campaign.slug)) return null
  return `/chien-dich/${campaign.slug}`
}

/**
 * Public campaign statement path (or absolute URL when valid origin is provided)
 * gated strictly on `isPublicStatus` + `SLUG_PATTERN`.
 * When a non-empty `referenceCode` is provided, appends `?q=<encoded>` so the
 * visitor lands directly on their row in the public statement.
 */
export function publicPledgeStatementLink(
  campaign: { slug: string; status: CampaignStatus } | null | undefined,
  origin?: string,
  referenceCode?: string | null
): string | null {
  const base = publicPledgeCampaignHref(campaign)
  if (!base) return null
  const trimmedCode = typeof referenceCode === "string" ? referenceCode.trim() : ""
  const query = trimmedCode ? `?q=${encodeURIComponent(trimmedCode)}` : ""
  const path = `${base}/sao-ke${query}`
  const safeOrigin = origin ? siteOrigin(origin) : undefined
  return safeOrigin ? `${safeOrigin}${path}` : path
}

/** True strictly for confirmed/verified paid pledges (`status === "paid"`). */
export function isConfirmedPaidPledge(pledge: { status: string }): boolean {
  return pledge.status === "paid"
}

function quotePostgrestValue(value: string): string {
  return `"${value.replaceAll("\\", "\\\\").replaceAll('"', '\\"')}"`
}

/**
 * PostgREST `.or(...)` filter matching rows strictly after `cursor` in
 * deterministic `(created_at DESC, id DESC)` order for keyset pagination.
 */
export function backerPledgeCursorFilter(cursor: BackerPledgeCursor): string {
  const createdAt = quotePostgrestValue(cursor.created_at)
  const id = quotePostgrestValue(cursor.id)
  return `created_at.lt.${createdAt},and(created_at.eq.${createdAt},id.lt.${id})`
}

function mapCampaign(raw: unknown): BackerPledgeCampaign | null {
  const value = Array.isArray(raw) ? raw[0] : raw
  if (!value || typeof value !== "object") return null
  const row = value as Record<string, unknown>
  if (typeof row.slug !== "string" || typeof row.title !== "string" || typeof row.status !== "string") return null
  return {
    slug: row.slug,
    title: row.title,
    status: row.status as CampaignStatus,
    type: typeof row.type === "string" ? row.type : "back",
    asset: typeof row.asset === "string" ? row.asset : null,
    ends_at: typeof row.ends_at === "string" ? row.ends_at : null,
    payments_stopped_at: typeof row.payments_stopped_at === "string" ? row.payments_stopped_at : null,
  }
}

function mapBackerPledges(data: unknown): BackerPledgeRow[] {
  if (!Array.isArray(data)) return []
  return data.map((raw) => {
    const row = raw as Record<string, unknown>
    return {
      id: String(row.id),
      kind: typeof row.kind === "string" ? row.kind : "pledge",
      campaign_id: String(row.campaign_id),
      reference_code: typeof row.reference_code === "string" ? row.reference_code : "",
      intended_amount: nonNegativeAmount(row.intended_amount),
      received_amount: nonNegativeAmount(row.received_amount),
      status: typeof row.status === "string" ? row.status : "",
      is_anonymous: row.is_anonymous !== false,
      payment_due_at: typeof row.payment_due_at === "string" ? row.payment_due_at : null,
      refund_due_at: typeof row.refund_due_at === "string" ? row.refund_due_at : null,
      fulfillment_status: isFulfillmentStatus(row.fulfillment_status) ? row.fulfillment_status : null,
      fulfillment_note: typeof row.fulfillment_note === "string" ? row.fulfillment_note : null,
      fulfillment_updated_at: typeof row.fulfillment_updated_at === "string" ? row.fulfillment_updated_at : null,
      reward_tier_id: typeof row.reward_tier_id === "string" ? row.reward_tier_id : null,
      created_at: typeof row.created_at === "string" ? row.created_at : "",
      campaign: mapCampaign(row.campaign),
    }
  })
}

/**
 * Reads one keyset-paginated batch of the backer's own pledges strictly after
 * `cursor` in deterministic `(created_at DESC, id DESC)` order with `limit + 1`
 * lookahead (`PGRST103`-safe, fail-closed on all other errors).
 */
export async function listBackerPledgesKeyset(
  db: Db,
  userId: string,
  cursor: BackerPledgeCursor | null = null,
  limit = BACKER_PLEDGES_BATCH_SIZE
): Promise<{ rows: BackerPledgeRow[]; nextCursor: BackerPledgeCursor | null; hasMore: boolean }> {
  const normalizedLimit = Number.isFinite(limit) ? Math.trunc(limit) : BACKER_PLEDGES_BATCH_SIZE
  const safeLimit = Math.max(1, Math.min(BACKER_PLEDGES_BATCH_SIZE, normalizedLimit))

  let query = db
    .from("contributions")
    .select(BACKER_PLEDGE_COLUMNS)
    .eq("contributor_user_id", userId)
    .eq("kind", "pledge")

  if (cursor) {
    query = query.or(backerPledgeCursorFilter(cursor))
  }

  const { data, error } = await query
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .limit(safeLimit + 1)

  if (error?.code === "PGRST103") {
    return { rows: [], nextCursor: null, hasMore: false }
  }
  if (error) throw error

  const fetched = mapBackerPledges(data)
  const hasMore = fetched.length > safeLimit
  const rows = hasMore ? fetched.slice(0, safeLimit) : fetched
  const last = rows.at(-1)
  const nextCursor = hasMore && last ? { created_at: last.created_at, id: last.id } : null
  return { rows, nextCursor, hasMore }
}

/**
 * Bounded `(created_at DESC, id DESC)` keyset scan of the caller's own pledges
 * up to `maxRows` (default 5,000 visible rows), streaming `withoutReplacedPledges`
 * deduplication (skipping older `cancelled` pledges superseded by a newer pledge
 * on the same campaign) with exact `5,000` vs `5,001` truncation detection.
 */
export async function scanBackerPledgesBounded(
  db: Db,
  userId: string,
  options: { maxRows?: number; batchSize?: number } = {}
): Promise<{ rows: BackerPledgeRow[]; isTruncated: boolean }> {
  const maxRows = Math.max(1, Math.min(BACKER_PLEDGES_MAX_ROWS, Math.trunc(options.maxRows ?? BACKER_PLEDGES_MAX_ROWS)))
  const batchSize = Math.max(
    1,
    Math.min(BACKER_PLEDGES_BATCH_SIZE, Math.trunc(options.batchSize ?? BACKER_PLEDGES_BATCH_SIZE))
  )

  const visibleRows: BackerPledgeRow[] = []
  const seenIds = new Set<string>()
  const seenCampaigns = new Set<string>()
  let overflowed = false

  const appendBatch = (items: readonly BackerPledgeRow[]): number => {
    let rawAdded = 0
    for (const item of items) {
      if (seenIds.has(item.id)) continue
      seenIds.add(item.id)
      rawAdded += 1

      // Mirror `withoutReplacedPledges` in newest-first order: hide older
      // cancelled pledges superseded by a newer pledge on the same campaign.
      const replaced = item.status === "cancelled" && seenCampaigns.has(item.campaign_id)
      seenCampaigns.add(item.campaign_id)
      if (replaced) continue

      if (visibleRows.length < maxRows) {
        visibleRows.push(item)
      } else {
        overflowed = true
      }
    }
    return rawAdded
  }

  const initialLimit = Math.min(batchSize, maxRows)
  const firstBatch = await listBackerPledgesKeyset(db, userId, null, initialLimit)
  appendBatch(firstBatch.rows)

  let cursor = firstBatch.nextCursor
  let hasMore = firstBatch.hasMore
  const maxBatches = Math.ceil(maxRows / batchSize) + 5
  let batches = 1

  while (hasMore && cursor && visibleRows.length < maxRows && batches < maxBatches) {
    const remaining = maxRows - visibleRows.length
    const nextLimit = Math.min(batchSize, remaining)
    const prevCursor = cursor
    const batch = await listBackerPledgesKeyset(db, userId, cursor, nextLimit)
    batches += 1
    const rawAdded = appendBatch(batch.rows)
    hasMore = batch.hasMore
    cursor = batch.nextCursor
    if (rawAdded === 0 || (cursor && cursor.created_at === prevCursor.created_at && cursor.id === prevCursor.id)) {
      break
    }
  }

  return {
    rows: visibleRows,
    isTruncated: overflowed || hasMore,
  }
}

/**
 * Loads non-PII reward tier summaries (`title`, `estimated_delivery`, `requires_shipping`)
 * for a set of tier IDs under the caller's token in chunks with bounded concurrency (`<= 5`).
 * Fails closed on any DB error.
 */
export async function listRewardTiersByIds(
  db: Db,
  tierIds: readonly string[]
): Promise<Map<string, BackerRewardTierInfo>> {
  const uniqueIds = [...new Set(tierIds.filter((id) => typeof id === "string" && id.length > 0))]
  const byId = new Map<string, BackerRewardTierInfo>()
  if (uniqueIds.length === 0) return byId

  const chunks: string[][] = []
  for (let i = 0; i < uniqueIds.length; i += REWARD_TIERS_CHUNK_SIZE) {
    chunks.push(uniqueIds.slice(i, i + REWARD_TIERS_CHUNK_SIZE))
  }

  for (let i = 0; i < chunks.length; i += REWARD_TIERS_CONCURRENCY) {
    const window = chunks.slice(i, i + REWARD_TIERS_CONCURRENCY)
    const results = await Promise.all(
      window.map((chunk) => db.from("reward_tiers").select(REWARD_TIER_SUMMARY_COLUMNS).in("id", chunk))
    )
    for (const { data, error } of results) {
      if (error) throw error
      for (const raw of (data ?? []) as unknown as Record<string, unknown>[]) {
        if (typeof raw.id !== "string") continue
        byId.set(raw.id, {
          id: raw.id,
          title: typeof raw.title === "string" ? raw.title : "",
          estimated_delivery: typeof raw.estimated_delivery === "string" ? raw.estimated_delivery : null,
          requires_shipping: Boolean(raw.requires_shipping),
        })
      }
    }
  }

  return byId
}

/** Enriches scanned pledges with tier metadata, survey status, public-link gates, and honest money flags. */
export function buildBackerPledgeItems(params: {
  pledges: readonly BackerPledgeRow[]
  tiersById: ReadonlyMap<string, BackerRewardTierInfo>
  openSurveysByCampaignId: ReadonlyMap<string, CampaignSurvey>
  respondedContributionIds: ReadonlySet<string>
  now?: Date
}): BackerPledgeItem[] {
  const now = params.now ?? new Date()
  return params.pledges.map((pledge) => {
    const tier = pledge.reward_tier_id ? (params.tiersById.get(pledge.reward_tier_id) ?? null) : null
    const campaign = pledge.campaign
    const campaignTitle = campaign?.title ?? "Dự án không còn công khai"
    const campaignHref = publicPledgeCampaignHref(campaign)
    const statementHref = publicPledgeStatementLink(campaign)
    const detailHref = `/quan-ly/ung-ho/${encodeURIComponent(pledge.reference_code)}`
    const openSurvey = params.openSurveysByCampaignId.get(pledge.campaign_id) ?? null

    const canSubmitSurvey = canBackerSubmitSurvey({
      pledgeStatus: pledge.status,
      fulfillmentStatus: pledge.fulfillment_status,
      campaignType: campaign?.type ?? "back",
      campaignStatus: campaign?.status ?? "",
      survey: openSurvey,
    })

    const hasResponded = pledge.status === "paid" && params.respondedContributionIds.has(pledge.id)
    const surveyStatus: BackerSurveyStatus = hasResponded ? "submitted" : canSubmitSurvey ? "pending" : "none"
    const surveyHref = surveyStatus === "pending" || surveyStatus === "submitted" ? `${detailHref}#khao-sat` : null

    const isPaymentsStopped = paymentRequestsStopped(campaign)
    const isWindowClosed = paymentWindowClosed(pledge, now)
    const canPayNow = awaitsPayment(pledge.status) && !isWindowClosed && !isPaymentsStopped

    const asset = normalizeAsset(campaign?.asset)
    const isVnd = asset === "VND"
    const isConfirmedPaid = isConfirmedPaidPledge(pledge)
    const confirmedVnd = isConfirmedPaid && isVnd ? nonNegativeAmount(pledge.received_amount) : 0
    const trimmedRefCode = pledge.reference_code.trim()
    const statementVerifyHref =
      isConfirmedPaid && trimmedRefCode.length > 0
        ? publicPledgeStatementLink(campaign, undefined, trimmedRefCode)
        : null

    let fulfillmentBucket: Exclude<BackerFulfillmentFilter, "all"> | null = null
    if (isConfirmedPaid) {
      if (isFulfillmentStatus(pledge.fulfillment_status)) {
        fulfillmentBucket = pledge.fulfillment_status
      } else if (pledge.reward_tier_id !== null) {
        fulfillmentBucket = "unreported"
      }
    }

    return {
      pledge,
      tier,
      campaignTitle,
      campaignHref,
      statementHref,
      statementVerifyHref,
      detailHref,
      surveyHref,
      openSurveyTitle: openSurvey?.title ?? null,
      surveyStatus,
      isPaymentsStopped,
      isPaymentWindowClosed: isWindowClosed,
      canPayNow,
      isConfirmedPaid,
      confirmedVnd,
      asset,
      isVnd,
      fulfillmentBucket,
    }
  })
}

/** Computes honest KPI aggregates across the backer's scanned pledge portfolio. */
export function summarizeBackerPledges(items: readonly BackerPledgeItem[]): BackerPledgesSummary {
  let activePledgedCount = 0
  let awaitingPaymentCount = 0
  let payableNowCount = 0
  let paidPledgesCount = 0
  let confirmedBackedVnd = 0
  let nonVndPaidCount = 0
  const nonVndAssetSet = new Set<string>()
  let pendingSurveysCount = 0
  let submittedSurveysCount = 0
  let unreportedFulfillmentCount = 0
  let pendingFulfillmentCount = 0
  let inProgressFulfillmentCount = 0
  let shippedCount = 0
  let deliveredCount = 0
  let issueCount = 0
  let refundCount = 0
  let closedCount = 0

  for (const item of items) {
    const status = item.pledge.status
    if (status === "pledged") {
      activePledgedCount += 1
    } else if (status === "payment_due" || status === "partially_paid") {
      awaitingPaymentCount += 1
      if (item.canPayNow) payableNowCount += 1
    } else if (status === "paid") {
      paidPledgesCount += 1
      if (item.isVnd) {
        confirmedBackedVnd += item.confirmedVnd
      } else {
        nonVndPaidCount += 1
        nonVndAssetSet.add(item.asset)
      }
    } else if (status === "refund_due" || status === "refunded") {
      refundCount += 1
    } else if (status === "cancelled" || status === "lapsed") {
      closedCount += 1
    }

    if (item.surveyStatus === "pending") pendingSurveysCount += 1
    else if (item.surveyStatus === "submitted") submittedSurveysCount += 1

    switch (item.fulfillmentBucket) {
      case "unreported":
        unreportedFulfillmentCount += 1
        break
      case "pending":
        pendingFulfillmentCount += 1
        break
      case "in_progress":
        inProgressFulfillmentCount += 1
        break
      case "shipped":
        shippedCount += 1
        break
      case "delivered":
        deliveredCount += 1
        break
      case "issue":
        issueCount += 1
        break
      case null:
        break
    }
  }

  return {
    totalPledgesCount: items.length,
    activePledgedCount,
    awaitingPaymentCount,
    payableNowCount,
    paidPledgesCount,
    confirmedBackedVnd,
    nonVndPaidCount,
    nonVndAssets: [...nonVndAssetSet].sort(),
    pendingSurveysCount,
    submittedSurveysCount,
    unreportedFulfillmentCount,
    pendingFulfillmentCount,
    inProgressFulfillmentCount,
    shippedCount,
    deliveredCount,
    issueCount,
    refundCount,
    closedCount,
  }
}

/** Filters enriched backer pledges by validated `status`, `fulfillment`, and `survey` filters. */
export function filterBackerPledges(
  items: readonly BackerPledgeItem[],
  filters: Pick<BackerPledgesFilters, "status" | "fulfillment" | "survey">
): BackerPledgeItem[] {
  return items.filter((item) => {
    const status = item.pledge.status
    if (filters.status === "pledged" && status !== "pledged") return false
    if (filters.status === "awaiting_payment" && status !== "payment_due" && status !== "partially_paid") return false
    if (filters.status === "paid" && status !== "paid") return false
    if (filters.status === "refund" && status !== "refund_due" && status !== "refunded") return false
    if (filters.status === "closed" && status !== "cancelled" && status !== "lapsed") return false

    if (filters.fulfillment !== "all" && item.fulfillmentBucket !== filters.fulfillment) return false
    if (filters.survey !== "all" && item.surveyStatus !== filters.survey) return false

    return true
  })
}

/** Deterministic pagination slice with explicit `isOutOfRange` guard (`page > 1 && total > 0`). */
export function paginateBackerPledges(
  items: readonly BackerPledgeItem[],
  page: number,
  pageSize = BACKER_PLEDGES_PAGE_SIZE
): BackerPledgesPageSlice {
  const safePageSize = Math.max(1, Math.trunc(pageSize))
  const safePage = Math.max(1, Math.min(MAX_BACKER_PLEDGES_PAGE, Math.trunc(page || 1)))
  const total = items.length
  const totalPages = total === 0 ? 1 : Math.ceil(total / safePageSize)
  const start = (safePage - 1) * safePageSize
  const rows = items.slice(start, start + safePageSize)
  const isOutOfRange = safePage > 1 && rows.length === 0 && total > 0

  return {
    rows,
    total,
    page: safePage,
    pageSize: safePageSize,
    totalPages,
    isOutOfRange,
  }
}

/**
 * Loads the complete Backer Reward Fulfillment Command Center dataset under
 * `dbAs(session.accessToken)` (ZERO `dbService()`). All DB queries fail closed.
 */
export async function loadBackerPledgesHub(db: Db, userId: string, now = new Date()): Promise<BackerPledgesHubData> {
  const { rows: pledges, isTruncated } = await scanBackerPledgesBounded(db, userId)
  if (pledges.length === 0) {
    return {
      items: [],
      summary: summarizeBackerPledges([]),
      pendingSurveys: [],
      isTruncated,
    }
  }

  const tierIds = pledges.map((p) => p.reward_tier_id).filter((id): id is string => id !== null)
  const paidSucceededPledges = pledges.filter((p) => p.status === "paid" && p.campaign?.status === "succeeded")
  const surveyCampaignIds = paidSucceededPledges.map((p) => p.campaign_id)
  const surveyContributionIds = paidSucceededPledges.map((p) => p.id)

  const [tiersById, openSurveysByCampaignId, respondedContributionIds] = await Promise.all([
    listRewardTiersByIds(db, tierIds),
    listOpenSurveysForCampaigns(db, surveyCampaignIds),
    listRespondedContributionIds(db, surveyContributionIds),
  ])

  const items = buildBackerPledgeItems({
    pledges,
    tiersById,
    openSurveysByCampaignId,
    respondedContributionIds,
    now,
  })
  const summary = summarizeBackerPledges(items)
  const pendingSurveys = items.filter((item) => item.surveyStatus === "pending")

  return {
    items,
    summary,
    pendingSurveys,
    isTruncated,
  }
}

export const BACKER_PLEDGES_CSV_HEADERS = [
  "Mã cam kết",
  "Dự án",
  "Trạng thái dự án",
  "Phần quà",
  "Dự kiến giao quà",
  "Số tiền cam kết (VND)",
  "Số tiền đã thanh toán (VND)",
  "Đơn vị tiền tệ",
  "Trạng thái cam kết",
  "Hạn thanh toán (VN)",
  "Tình trạng giao quà",
  "Ghi chú giao quà",
  "Cập nhật giao quà (VN)",
  "Trạng thái khảo sát",
  "Ẩn danh",
  "Thời gian cam kết (VN)",
  "Trang dự án công khai",
  "Sao kê công khai",
] as const

export interface BackerPledgesCsvOptions {
  origin?: string
}

/** Formats one enriched backer pledge into a zero-PII CSV row. */
export function backerPledgeCsvRow(item: BackerPledgeItem, options?: BackerPledgesCsvOptions): readonly CsvCell[] {
  const { pledge, tier } = item
  const campaign = pledge.campaign
  const campaignStatusText = campaign ? (STATUS_LABELS[campaign.status] ?? campaign.status) : "Không còn công khai"
  const tierLabel = pledge.reward_tier_id ? tier?.title || "Phần quà của dự án" : "Không nhận quà"
  const etaLabel = tier?.estimated_delivery ? (deliveryMonth(tier.estimated_delivery) ?? "") : ""
  const fulfillmentText =
    pledge.status === "paid"
      ? pledge.reward_tier_id || pledge.fulfillment_status
        ? fulfillmentLabel(pledge.fulfillment_status)
        : "Không nhận quà"
      : ""
  const safeOrigin = options?.origin ? siteOrigin(options.origin) : undefined
  const campaignUrl = item.campaignHref ? (safeOrigin ? `${safeOrigin}${item.campaignHref}` : item.campaignHref) : ""
  const statementUrl = publicPledgeStatementLink(campaign, options?.origin) ?? ""

  return [
    pledge.reference_code,
    item.campaignTitle,
    campaignStatusText,
    tierLabel,
    etaLabel,
    nonNegativeAmount(pledge.intended_amount),
    item.confirmedVnd,
    item.asset,
    pledgeStatusLabel(pledge.status),
    pledge.payment_due_at ? formatDateTime(pledge.payment_due_at) : "",
    fulfillmentText,
    pledge.status === "paid" && pledge.fulfillment_note ? pledge.fulfillment_note : "",
    pledge.status === "paid" && pledge.fulfillment_updated_at ? formatDateTime(pledge.fulfillment_updated_at) : "",
    BACKER_SURVEY_STATUS_LABELS[item.surveyStatus],
    pledge.is_anonymous ? "Có" : "Không",
    formatDateTime(pledge.created_at),
    campaignUrl,
    statementUrl,
  ]
}

/** Builds a UTF-8 BOM, RFC-4180, DDE-safe zero-PII backer pledges CSV string. */
export function buildBackerPledgesCsv(items: readonly BackerPledgeItem[], options?: BackerPledgesCsvOptions): string {
  return buildCsv([BACKER_PLEDGES_CSV_HEADERS, ...items.map((item) => backerPledgeCsvRow(item, options))], {
    bom: true,
  })
}
