import type { Db } from "./campaigns"
import {
  FULFILLMENT_BATCH_MAX,
  FULFILLMENT_STATUSES,
  fulfillmentLabel,
  isFulfillmentStatus,
  listFulfillmentPledges,
  listFulfillmentPledgesKeyset,
  parseFulfillmentFilters,
  shippingLines,
  type FulfillmentCursor,
  type FulfillmentFilters,
  type FulfillmentPledge,
  type FulfillmentStatus,
} from "./fulfillment"
import { sortTiers, type RewardTier } from "./reward-tiers"
import { listCampaignSurveyResponses, type CampaignSurvey, type PledgeSurveyResponse } from "./surveys"

/**
 * Fulfillment Command Center 2.0 & Printable A4 Packing Slips (DOS/Give#420).
 *
 * Security, privacy & money invariants:
 * - Strictly caller-authenticated `dbAs(session.accessToken)` ONLY (zero `dbService()`).
 * - Every pledge query strictly restricts to `kind = 'pledge'` and `status = 'paid'`
 *   — never unpaid, lapsed, or refunded pledges.
 * - `?q=` search matches ONLY `reference_code` and `public_name` (never shipping PII),
 *   and URL builders never serialize shipping addresses or phone numbers.
 * - Printable packing slips are capped per batch (`PACKING_SLIPS_BATCH_MAX`) with
 *   deterministic pagination and explicit truncation reporting when scanning capped sets.
 */

export const SURVEY_FILTER_VALUES = ["answered", "missing"] as const
export type SurveyFilter = (typeof SURVEY_FILTER_VALUES)[number]

export const SURVEY_FILTER_LABELS: Record<SurveyFilter, string> = {
  answered: "Đã trả lời khảo sát",
  missing: "Chưa trả lời khảo sát",
}

/** Maximum character length accepted for `?q=` (reference code or backer display name). */
export const FULFILLMENT_QUERY_MAX = 80

/** Safe per-batch cap for A4 printable packing slips so browsers print reliably. */
export const PACKING_SLIPS_BATCH_MAX = 100

/** Hard cap on scanned paid pledges when evaluating `?q=` or `?survey=` filters. */
export const WORKBENCH_SCAN_MAX_ROWS = 5_000

export interface FulfillmentWorkbenchFilters extends FulfillmentFilters {
  /** Normalized search string for reference code or backer display name, or null. */
  q: string | null
  /** Survey completion filter (`answered` or `missing`), or null. */
  survey: SurveyFilter | null
}

function firstParam(value: string | string[] | undefined): string {
  return (Array.isArray(value) ? value[0] : value) ?? ""
}

/**
 * Sanitizes the `?q=` search query: strips ASCII control characters, collapses
 * whitespace, trims, and caps at `FULFILLMENT_QUERY_MAX`. Returns `null` if empty.
 */
export function sanitizeFulfillmentQuery(raw: string | null | undefined): string | null {
  if (typeof raw !== "string") return null
  const cleaned = raw
    .replace(/[\u0000-\u001f\u007f]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, FULFILLMENT_QUERY_MAX)
    .trim()
  return cleaned.length > 0 ? cleaned : null
}

export function isSurveyFilter(value: unknown): value is SurveyFilter {
  return typeof value === "string" && (SURVEY_FILTER_VALUES as readonly string[]).includes(value)
}

/**
 * Parses URL query parameters for the Fulfillment Command Center and Packing Slips,
 * extending `parseFulfillmentFilters` with `?q=` and `?survey=answered|missing`.
 */
export function parseFulfillmentWorkbenchFilters(
  params: Record<string, string | string[] | undefined>
): FulfillmentWorkbenchFilters {
  const base = parseFulfillmentFilters(params)
  const q = sanitizeFulfillmentQuery(firstParam(params.q))
  const surveyRaw = firstParam(params.survey)
  return {
    ...base,
    q,
    survey: isSurveyFilter(surveyRaw) ? surveyRaw : null,
  }
}

function buildWorkbenchSearchParams(filters: Partial<FulfillmentWorkbenchFilters> = {}): URLSearchParams {
  const params = new URLSearchParams()
  if (filters.tier) params.set("tier", filters.tier)
  if (filters.status) params.set("status", filters.status)
  const q = sanitizeFulfillmentQuery(filters.q)
  if (q) params.set("q", q)
  if (filters.survey && isSurveyFilter(filters.survey)) params.set("survey", filters.survey)
  if (filters.page && filters.page > 1) params.set("page", String(Math.trunc(filters.page)))
  return params
}

/**
 * Builds a `/quan-ly/chien-dich/[id]/giao-qua` URL preserving active workbench filters
 * and omitting defaults. Identical to `fulfillmentHref` when `q` and `survey` are absent.
 */
export function fulfillmentWorkbenchHref(
  campaignId: string,
  filters: Partial<FulfillmentWorkbenchFilters> = {}
): string {
  const query = buildWorkbenchSearchParams(filters).toString()
  const base = `/quan-ly/chien-dich/${campaignId}/giao-qua`
  return query ? `${base}?${query}` : base
}

/**
 * Builds the owner-only `/quan-ly/chien-dich/[id]/giao-qua/phieu-dong-goi` URL
 * preserving active filters (`tier`, `status`, `q`, `survey`, `page`).
 * Never serializes shipping PII.
 */
export function packingSlipsHref(campaignId: string, filters: Partial<FulfillmentWorkbenchFilters> = {}): string {
  const query = buildWorkbenchSearchParams(filters).toString()
  const base = `/quan-ly/chien-dich/${campaignId}/giao-qua/phieu-dong-goi`
  return query ? `${base}?${query}` : base
}

/** Counts active filters (`tier`, `status`, `q`, and `survey` when published). */
export function countActiveWorkbenchFilters(
  filters: Pick<FulfillmentWorkbenchFilters, "tier" | "status" | "q" | "survey">,
  surveyPublished: boolean
): number {
  let count = 0
  if (filters.tier !== null) count += 1
  if (filters.status !== null) count += 1
  if (filters.q !== null) count += 1
  if (surveyPublished && filters.survey !== null) count += 1
  return count
}

export function hasActiveWorkbenchFilters(
  filters: Pick<FulfillmentWorkbenchFilters, "tier" | "status" | "q" | "survey">,
  surveyPublished: boolean
): boolean {
  return countActiveWorkbenchFilters(filters, surveyPublished) > 0
}

/**
 * Normalizes Vietnamese text (diacritic-insensitive, đ/Đ → d, lowercase) so
 * creators can search by reference code or backer display name with or without accents.
 */
export function normalizeSearchText(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[đĐ]/g, "d")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim()
}

/**
 * Matches a paid pledge against `?q=` using ONLY `reference_code` and `public_name`.
 * Deliberately never searches `shipping_address` or private notes.
 */
export function matchesFulfillmentQuery(
  pledge: Pick<FulfillmentPledge, "reference_code" | "public_name">,
  query: string | null
): boolean {
  if (!query) return true
  const needle = normalizeSearchText(query)
  if (!needle) return true
  if (normalizeSearchText(pledge.reference_code).includes(needle)) return true
  if (pledge.public_name && normalizeSearchText(pledge.public_name).includes(needle)) return true
  return false
}

// ---------------------------------------------------------------------------
// Campaign-wide Fulfillment Health KPIs (true totals across ALL paid pledges)
// ---------------------------------------------------------------------------

export type FulfillmentStatusCounts = Record<FulfillmentStatus | "none", number>

export interface FulfillmentHealthSummary {
  /** Total paid pledges (`kind = 'pledge'` AND `status = 'paid'`) across the entire campaign. */
  totalPaid: number
  counts: FulfillmentStatusCounts
  /** Rounded percentage of paid pledges marked `delivered` (0..100). */
  deliveredPct: number
  /** Count of paid pledges already `shipped` or `delivered`. */
  shippedOrDeliveredCount: number
  /** Whether the campaign has a published backer survey. */
  surveyPublished: boolean
  /** Number of recorded survey responses across the campaign. */
  surveyRespondedCount: number
  /** Paid pledges without a survey response yet (`max(0, totalPaid - surveyRespondedCount)`). */
  surveyMissingCount: number
  /** Rounded survey completion percentage (0..100), or `null` when no survey is published. */
  surveyResponseRatePct: number | null
}

/** Pure computation of campaign-wide Fulfillment Health KPIs from exact status bucket counts. */
export function computeFulfillmentHealthSummary(
  counts: FulfillmentStatusCounts,
  survey: { published: boolean; respondedCount: number }
): FulfillmentHealthSummary {
  const safe = (n: number) => (Number.isFinite(n) && n > 0 ? Math.trunc(n) : 0)
  const normalized: FulfillmentStatusCounts = {
    none: safe(counts.none),
    pending: safe(counts.pending),
    in_progress: safe(counts.in_progress),
    shipped: safe(counts.shipped),
    delivered: safe(counts.delivered),
    issue: safe(counts.issue),
  }
  const totalPaid =
    normalized.none +
    normalized.pending +
    normalized.in_progress +
    normalized.shipped +
    normalized.delivered +
    normalized.issue

  const deliveredPct = totalPaid > 0 ? Math.min(100, Math.round((normalized.delivered / totalPaid) * 100)) : 0
  const shippedOrDeliveredCount = normalized.shipped + normalized.delivered
  const respondedCount = survey.published ? Math.min(totalPaid, safe(survey.respondedCount)) : 0
  const surveyMissingCount = survey.published ? Math.max(0, totalPaid - respondedCount) : 0
  const surveyResponseRatePct = !survey.published
    ? null
    : totalPaid > 0
      ? Math.min(100, Math.round((respondedCount / totalPaid) * 100))
      : 0

  return {
    totalPaid,
    counts: normalized,
    deliveredPct,
    shippedOrDeliveredCount,
    surveyPublished: survey.published,
    surveyRespondedCount: respondedCount,
    surveyMissingCount,
    surveyResponseRatePct,
  }
}

async function countPaidPledgesForStatus(
  db: Db,
  campaignId: string,
  status: FulfillmentStatus | "none"
): Promise<number> {
  let query = db
    .from("contributions")
    .select("id", { count: "exact", head: true })
    .eq("campaign_id", campaignId)
    .eq("kind", "pledge")
    .eq("status", "paid")
  query = status === "none" ? query.is("fulfillment_status", null) : query.eq("fulfillment_status", status)
  const { count, error } = await query
  if (error) throw error
  return typeof count === "number" && Number.isFinite(count) && count > 0 ? Math.trunc(count) : 0
}

/**
 * Fetches exact campaign-wide paid-pledge counts across all 6 fulfillment status
 * buckets using zero-payload `HEAD` count queries under the caller's token (`dbAs`).
 * Never transfers shipping PII and never truncates at 500 rows.
 */
export async function getFulfillmentStatusCounts(db: Db, campaignId: string): Promise<FulfillmentStatusCounts> {
  const buckets: readonly (FulfillmentStatus | "none")[] = ["none", ...FULFILLMENT_STATUSES]
  const values = await Promise.all(buckets.map((bucket) => countPaidPledgesForStatus(db, campaignId, bucket)))
  return {
    none: values[0] ?? 0,
    pending: values[1] ?? 0,
    in_progress: values[2] ?? 0,
    shipped: values[3] ?? 0,
    delivered: values[4] ?? 0,
    issue: values[5] ?? 0,
  }
}

// ---------------------------------------------------------------------------
// Filtered & paginated workbench pledge loader (supports ?q= and ?survey=)
// ---------------------------------------------------------------------------

export interface FulfillmentWorkbenchResult {
  pledges: FulfillmentPledge[]
  total: number
  totalPages: number
  page: number
  pageSize: number
  surveyResponses: Map<string, PledgeSurveyResponse>
  /** True when `?q=` or `?survey=` hit `WORKBENCH_SCAN_MAX_ROWS` while more DB rows exist. */
  scanTruncated: boolean
  scannedRows: number
}

function isPaidPledgeRuntimeGuard(pledge: FulfillmentPledge): boolean {
  const row = pledge as unknown as Record<string, unknown>
  if ("status" in row && row.status !== undefined && row.status !== "paid") return false
  if ("kind" in row && row.kind !== undefined && row.kind !== "pledge") return false
  return true
}

/**
 * Loads one page of paid pledges for either `/fulfillment` (pageSize = 500) or
 * `/fulfillment/packing-slips` (pageSize = 100) using exclusively caller-token `dbAs`.
 *
 * - Fast path (no `?q=` and no active `?survey=`): reuses `listFulfillmentPledges`
 *   directly in a single query whenever `pageSize` divides `FULFILLMENT_BATCH_MAX`
 *   evenly (e.g. 500 or 100), preserving exact PostgreSQL counts and zero extra round-trips.
 * - Scan path (`?q=` or `?survey=answered|missing`): streams deterministic keyset
 *   batches via `listFulfillmentPledgesKeyset` up to `scanMaxRows`, matches `q` on
 *   `reference_code`/`public_name`, intersects with `listCampaignSurveyResponses` when
 *   needed, and slices the requested page while reporting `scanTruncated` honestly.
 */
export async function listFulfillmentWorkbenchPledges(
  db: Db,
  campaignId: string,
  options: {
    filters: FulfillmentWorkbenchFilters
    surveyPublished: boolean
    pageSize?: number
    scanMaxRows?: number
  }
): Promise<FulfillmentWorkbenchResult> {
  const normalizedPageSize = Number.isFinite(options.pageSize) ? Math.trunc(options.pageSize!) : FULFILLMENT_BATCH_MAX
  const pageSize = Math.max(1, Math.min(FULFILLMENT_BATCH_MAX, normalizedPageSize))
  const normalizedScanMax = Number.isFinite(options.scanMaxRows)
    ? Math.trunc(options.scanMaxRows!)
    : WORKBENCH_SCAN_MAX_ROWS
  const scanMaxRows = Math.max(pageSize, normalizedScanMax)

  const page = Math.max(1, Math.trunc(options.filters.page))
  const effectiveSurvey: SurveyFilter | null = options.surveyPublished ? options.filters.survey : null
  const needsScan = options.filters.q !== null || effectiveSurvey !== null

  if (!needsScan && FULFILLMENT_BATCH_MAX % pageSize === 0) {
    const globalStart = (page - 1) * pageSize
    const dbPage = Math.floor(globalStart / FULFILLMENT_BATCH_MAX) + 1
    const localOffset = globalStart % FULFILLMENT_BATCH_MAX

    const fetched = await listFulfillmentPledges(db, campaignId, {
      tier: options.filters.tier,
      status: options.filters.status,
      page: dbPage,
    })
    const safeFetched = fetched.pledges.filter(isPaidPledgeRuntimeGuard)
    const pledges =
      pageSize === FULFILLMENT_BATCH_MAX ? safeFetched : safeFetched.slice(localOffset, localOffset + pageSize)
    const surveyResponses =
      options.surveyPublished && pledges.length > 0
        ? await listCampaignSurveyResponses(
            db,
            campaignId,
            pledges.map((p) => p.id)
          )
        : new Map<string, PledgeSurveyResponse>()

    return {
      pledges,
      total: fetched.total,
      totalPages: Math.max(1, Math.ceil(fetched.total / pageSize)),
      page,
      pageSize,
      surveyResponses,
      scanTruncated: false,
      scannedRows: safeFetched.length,
    }
  }

  // Deterministic keyset scan bounded by `scanMaxRows`.
  const scanned: FulfillmentPledge[] = []
  const seenIds = new Set<string>()
  let cursor: FulfillmentCursor | null = null
  let hasMore = true
  const maxBatches = Math.ceil(scanMaxRows / FULFILLMENT_BATCH_MAX) + 5
  let batches = 0

  while (hasMore && scanned.length < scanMaxRows && batches < maxBatches) {
    const remaining = scanMaxRows - scanned.length
    const batchLimit = Math.min(FULFILLMENT_BATCH_MAX, remaining)
    const prevCursor = cursor
    const batch = await listFulfillmentPledgesKeyset(
      db,
      campaignId,
      { tier: options.filters.tier, status: options.filters.status },
      cursor,
      batchLimit
    )
    batches += 1
    let unseenRaw = 0
    for (const item of batch.pledges) {
      if (!seenIds.has(item.id)) {
        seenIds.add(item.id)
        unseenRaw += 1
        if (isPaidPledgeRuntimeGuard(item)) {
          scanned.push(item)
        }
      }
    }
    hasMore = batch.hasMore
    cursor = batch.nextCursor
    if (
      unseenRaw === 0 ||
      (cursor && prevCursor && cursor.created_at === prevCursor.created_at && cursor.id === prevCursor.id)
    ) {
      break
    }
  }

  const scanTruncated = hasMore
  const queryMatched = options.filters.q
    ? scanned.filter((p) => matchesFulfillmentQuery(p, options.filters.q))
    : scanned

  let matched = queryMatched
  let allResponses: Map<string, PledgeSurveyResponse> | null = null

  if (effectiveSurvey !== null && queryMatched.length > 0) {
    allResponses = await listCampaignSurveyResponses(
      db,
      campaignId,
      queryMatched.map((p) => p.id)
    )
    matched = queryMatched.filter((p) =>
      effectiveSurvey === "answered" ? allResponses!.has(p.id) : !allResponses!.has(p.id)
    )
  }

  const total = matched.length
  const totalPages = Math.max(1, Math.ceil(total / pageSize))
  const start = (page - 1) * pageSize
  const pagePledges = matched.slice(start, start + pageSize)

  let surveyResponses = new Map<string, PledgeSurveyResponse>()
  if (options.surveyPublished && pagePledges.length > 0) {
    if (allResponses) {
      for (const pledge of pagePledges) {
        const resp = allResponses.get(pledge.id)
        if (resp) surveyResponses.set(pledge.id, resp)
      }
    } else {
      surveyResponses = await listCampaignSurveyResponses(
        db,
        campaignId,
        pagePledges.map((p) => p.id)
      )
    }
  }

  return {
    pledges: pagePledges,
    total,
    totalPages,
    page,
    pageSize,
    surveyResponses,
    scanTruncated,
    scannedRows: scanned.length,
  }
}

// ---------------------------------------------------------------------------
// Printable A4 Packing Slips & Shipping Manifest models
// ---------------------------------------------------------------------------

export interface PackingSlipSurveyEntry {
  questionId: string
  label: string
  answer: string
}

export interface PackingSlipItem {
  slipNumber: number
  contributionId: string
  referenceCode: string
  backerName: string
  isAnonymous: boolean
  tierId: string | null
  tierTitle: string
  requiresShipping: boolean
  intendedAmount: number
  receivedAmount: number
  fulfillmentStatus: FulfillmentStatus | null
  fulfillmentStatusLabel: string
  fulfillmentNote: string | null
  shippingAddressLines: string[]
  hasShippingAddress: boolean
  surveyPublished: boolean
  surveyAnswered: boolean
  surveySubmittedAt: string | null
  surveyEntries: PackingSlipSurveyEntry[]
  checklistItems: string[]
}

export interface TierManifestRow {
  tierId: string | null
  tierTitle: string
  count: number
  withAddressCount: number
  surveyAnsweredCount: number
  surveyMissingCount: number
}

export interface PackingSlipsBatch {
  slips: PackingSlipItem[]
  manifest: TierManifestRow[]
  missingAddressCount: number
  missingSurveyCount: number
}

/**
 * Transforms a batch of paid pledges into print-ready A4 Packing Slip items and
 * a Tier Picking Manifest summary.
 */
export function buildPackingSlipsBatch(params: {
  pledges: readonly FulfillmentPledge[]
  startIndex: number
  tiers: readonly RewardTier[]
  survey: Pick<CampaignSurvey, "questions" | "published_at"> | null
  responsesByContributionId: ReadonlyMap<string, PledgeSurveyResponse>
}): PackingSlipsBatch {
  const orderedTiers = sortTiers(params.tiers)
  const tierById = new Map(orderedTiers.map((t) => [t.id, t]))
  const publishedSurvey = params.survey && params.survey.published_at !== null ? params.survey : null
  const surveyPublished = publishedSurvey !== null
  const questions = publishedSurvey ? publishedSurvey.questions : []

  const slips: PackingSlipItem[] = []
  const manifestMap = new Map<string, TierManifestRow>()
  let missingAddressCount = 0
  let missingSurveyCount = 0

  const manifestKey = (tierId: string | null) => tierId ?? "__none__"

  for (let i = 0; i < params.pledges.length; i += 1) {
    const pledge = params.pledges[i]
    if (!isPaidPledgeRuntimeGuard(pledge)) continue

    const tier = pledge.reward_tier_id ? (tierById.get(pledge.reward_tier_id) ?? null) : null
    const tierTitle = pledge.reward_tier_id ? (tier?.title ?? "Phần thưởng") : "Không nhận quà"
    const requiresShipping = tier ? tier.requires_shipping : false
    const shippingAddressLines = shippingLines(pledge.shipping_address)
    const hasShippingAddress = shippingAddressLines.length > 0
    const status = isFulfillmentStatus(pledge.fulfillment_status) ? pledge.fulfillment_status : null
    const response = surveyPublished ? (params.responsesByContributionId.get(pledge.id) ?? null) : null
    const surveyAnswered = response !== null

    if (requiresShipping && !hasShippingAddress) {
      missingAddressCount += 1
    }
    if (surveyPublished && !surveyAnswered) {
      missingSurveyCount += 1
    }

    const surveyEntries: PackingSlipSurveyEntry[] = []
    if (response) {
      for (const q of questions) {
        const answer = response.answers[q.id]
        if (typeof answer === "string" && answer.trim().length > 0) {
          surveyEntries.push({ questionId: q.id, label: q.label, answer: answer.trim() })
        }
      }
    }

    const checklistItems: string[] = [
      pledge.reward_tier_id
        ? `Kiểm tra đúng phần thưởng: ${tierTitle}`
        : "Xác nhận lượt ủng hộ không kèm phần thưởng vật lý",
    ]
    if (surveyPublished) {
      checklistItems.push(
        surveyAnswered
          ? "Đối chiếu đầy đủ tùy chọn khảo sát của người ủng hộ"
          : "Kiểm tra bổ sung thông tin khảo sát trước khi đóng gói"
      )
    }
    if (requiresShipping || hasShippingAddress) {
      checklistItems.push(
        "Kiểm tra người nhận, số điện thoại & địa chỉ giao quà",
        "Đóng gói an toàn, dán mã vận đơn & cập nhật trạng thái trên Give"
      )
    } else {
      checklistItems.push("Trao quyền lợi/quà không cần vận chuyển & cập nhật trạng thái trên Give")
    }

    slips.push({
      slipNumber: Math.max(1, Math.trunc(params.startIndex)) + slips.length,
      contributionId: pledge.id,
      referenceCode: pledge.reference_code,
      backerName: pledge.public_name ?? "Người ủng hộ",
      isAnonymous: pledge.is_anonymous,
      tierId: pledge.reward_tier_id,
      tierTitle,
      requiresShipping,
      intendedAmount: pledge.intended_amount,
      receivedAmount: pledge.received_amount,
      fulfillmentStatus: status,
      fulfillmentStatusLabel: fulfillmentLabel(status),
      fulfillmentNote: pledge.fulfillment_note,
      shippingAddressLines,
      hasShippingAddress,
      surveyPublished,
      surveyAnswered,
      surveySubmittedAt: response ? response.updated_at || response.submitted_at : null,
      surveyEntries,
      checklistItems,
    })

    const key = manifestKey(pledge.reward_tier_id)
    const row = manifestMap.get(key) ?? {
      tierId: pledge.reward_tier_id,
      tierTitle,
      count: 0,
      withAddressCount: 0,
      surveyAnsweredCount: 0,
      surveyMissingCount: 0,
    }
    row.count += 1
    if (hasShippingAddress) row.withAddressCount += 1
    if (surveyPublished) {
      if (surveyAnswered) row.surveyAnsweredCount += 1
      else row.surveyMissingCount += 1
    }
    manifestMap.set(key, row)
  }

  // Order manifest rows: known tiers in creator sort order, unknown tier IDs next, no-reward last.
  const manifest: TierManifestRow[] = []
  const consumed = new Set<string>()
  for (const tier of orderedTiers) {
    const key = manifestKey(tier.id)
    const row = manifestMap.get(key)
    if (row) {
      manifest.push(row)
      consumed.add(key)
    }
  }
  for (const [key, row] of manifestMap) {
    if (key !== "__none__" && !consumed.has(key)) {
      manifest.push(row)
      consumed.add(key)
    }
  }
  const noReward = manifestMap.get("__none__")
  if (noReward) manifest.push(noReward)

  return {
    slips,
    manifest,
    missingAddressCount,
    missingSurveyCount,
  }
}
