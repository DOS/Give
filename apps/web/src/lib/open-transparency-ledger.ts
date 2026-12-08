import { unstable_cache } from "next/cache"

import {
  isPublicStatus,
  listCategories,
  PUBLIC_STATUSES,
  STATUS_LABELS,
  VERIFICATION_LABELS,
  type CampaignStatus,
  type CampaignType,
  type Category,
  type Db,
  type OrganizerKind,
  type PublicOrganizer,
  type VerificationStatus,
} from "./campaigns"
import { buildCsv, type CsvCell } from "./csv"
import { isNavigableOrganizerHandle, organizerProfileHref } from "./organizer-handle"
import {
  PLATFORM_STATS_CAMPAIGN_LIMIT,
  PLATFORM_STATS_COLUMNS,
  PLATFORM_STATS_PAGE_SIZE,
  PLATFORM_STATS_REVALIDATE_SECONDS,
  type PlatformCampaignStatsRow,
} from "./platform-stats"
import { dbAs } from "./supabase"
import { listPublishedImpactReportCampaignIds } from "./transparency"

/**
 * Public Open Transparency Data Portal & Downloadable Platform Ledger (DOS/Give#429).
 *
 * Security & privacy invariants:
 * - Reads strictly via anonymous `dbAs()` only (ZERO `dbService()`).
 * - Filters `PUBLIC_STATUSES` in SQL and double-checks `isPublicStatus()` in
 *   TypeScript on both `give.public_campaigns` and `give.campaigns` rows so
 *   draft, in-review, pre-launch `approved`, suspended, and cancelled campaigns
 *   can never leak.
 * - Explicit column lists exclude `organizer_id`, `review_note`, donor PII,
 *   private legal names, emails, phone numbers, and raw bank account numbers.
 * - Honest VND math matches `platform-stats.ts`, `organizer-scorecard.ts`, and
 *   `statement.ts`: `verified_inflow_vnd = Math.max(0, paid_amount - other_in_amount)`,
 *   per-campaign clamped explained disbursements, floored percentage capped at `99%`
 *   whenever `unexplained_out_count > 0` and `null` when `disbursed_amount === 0`.
 * - Non-VND campaigns are excluded from VND totals and carry `null` in `*_vnd`
 *   fields so spreadsheet sums never mix currencies.
 * - Bounded pagination up to `OPEN_LEDGER_CAMPAIGN_LIMIT` (5,000) with explicit
 *   `isTruncated` disclosure when more public campaigns exist beyond the cap.
 * - Fails closed on query errors: `fetchOpenTransparencyLedger` and
 *   `loadOpenTransparencyLedgerStrict` throw so API/CSV endpoints return 503
 *   instead of fabricating `0 ₫` totals; `loadOpenTransparencyLedger` returns
 *   `null` for `/transparency` so the page renders an unavailable notice.
 */

export const OPEN_LEDGER_SCHEMA_VERSION = "1.0"
export const OPEN_LEDGER_PAGE_SIZE = PLATFORM_STATS_PAGE_SIZE
export const OPEN_LEDGER_CAMPAIGN_LIMIT = PLATFORM_STATS_CAMPAIGN_LIMIT
export const OPEN_LEDGER_REVALIDATE_SECONDS = PLATFORM_STATS_REVALIDATE_SECONDS
export const OPEN_LEDGER_CACHE_CONTROL = "public, s-maxage=300, stale-while-revalidate=600"

/** PostgREST filters travel in the URL, so id lists go in bounded chunks. */
const IDS_PER_REQUEST = 100
const CONCURRENT_CHUNKS = 5
const IMPACT_REPORT_BATCH_SIZE = IDS_PER_REQUEST * CONCURRENT_CHUNKS
const VIETNAM_OFFSET_MS = 7 * 60 * 60 * 1000
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/

export const OPEN_LEDGER_PUBLIC_CAMPAIGN_COLUMNS = `${PLATFORM_STATS_COLUMNS}, goal_amount, pledged_amount, refunded_amount, refund_owed_amount`

/** Explicitly omits `organizer_id` and `review_note` (public columns only). */
export const OPEN_LEDGER_CAMPAIGN_META_COLUMNS = "id, slug, title, category_id, status, ends_at, created_at"

export const OPEN_LEDGER_TYPE_LABELS: Readonly<Record<CampaignType, string>> = {
  give: "Từ thiện (Give)",
  back: "Dự án sáng tạo (Back)",
}

export const UNCATEGORIZED_KEY = "uncategorized"
export const UNCATEGORIZED_LABEL = "Chưa phân loại"

export interface OpenLedgerPublicCampaignRow extends PlatformCampaignStatsRow {
  goal_amount?: number | string | null
  pledged_amount?: number | string | null
  refunded_amount?: number | string | null
  refund_owed_amount?: number | string | null
}

export interface OpenLedgerCampaignMetaRow {
  id: string
  slug: string
  title: string
  category_id: string | null
  status: CampaignStatus
  ends_at: string | null
  created_at: string | null
}

export interface OpenLedgerCampaignEntry {
  id: string
  slug: string
  title: string
  type: CampaignType
  status: CampaignStatus
  asset: string
  categorySlug: string | null
  categoryName: string | null
  organizerDisplayName: string | null
  organizerHandle: string | null
  organizerKind: OrganizerKind | null
  organizerVerificationStatus: VerificationStatus | null
  goalVnd: number | null
  pledgedVnd: number | null
  verifiedInflowVnd: number | null
  disbursedVnd: number | null
  explainedOutVnd: number | null
  unexplainedOutVnd: number | null
  unexplainedOutCount: number
  disbursementsExplainedPercent: number | null
  refundedVnd: number | null
  refundOwedVnd: number | null
  supportersCount: number
  backersCount: number
  contributorsCount: number
  hasImpactReport: boolean
  endsAt: string | null
  createdAt: string | null
  campaignPath: string
  statementPath: string
}

export interface OpenLedgerBreakdownRow {
  key: string
  label: string
  campaignCount: number
  liveCampaignCount: number
  verifiedInflowVnd: number
  disbursedVnd: number
  explainedOutVnd: number
  unexplainedOutVnd: number
  unexplainedOutCount: number
  disbursementsExplainedPercent: number | null
  refundedVnd: number
  contributorsCount: number
  publishedImpactReportCount: number
  excludedNonVndCampaignCount: number
}

export interface OpenLedgerSummary {
  publicCampaignCount: number
  liveCampaignCount: number
  giveCampaignCount: number
  backCampaignCount: number
  totalVerifiedInflowVnd: number
  totalDisbursedVnd: number
  totalExplainedOutVnd: number
  totalUnexplainedOutVnd: number
  totalUnexplainedOutCount: number
  disbursementsExplainedPercent: number | null
  totalRefundedVnd: number
  totalRefundOwedVnd: number
  totalSupportersCount: number
  totalBackersCount: number
  totalContributorsCount: number
  publishedImpactReportCount: number
  excludedNonVndCampaignCount: number
}

export interface OpenTransparencyLedger {
  schemaVersion: string
  generatedAt: string
  limit: number
  isTruncated: boolean
  summary: OpenLedgerSummary
  byType: OpenLedgerBreakdownRow[]
  byCategory: OpenLedgerBreakdownRow[]
  campaigns: OpenLedgerCampaignEntry[]
}

export interface ComputeOpenLedgerInput {
  publicRows: readonly OpenLedgerPublicCampaignRow[]
  metaById: ReadonlyMap<string, OpenLedgerCampaignMetaRow>
  categories: readonly Category[]
  organizersById: ReadonlyMap<string, PublicOrganizer>
  publishedImpactReportIds: ReadonlySet<string>
  isTruncated?: boolean
  limit?: number
  generatedAt?: string
}

export interface FetchOpenLedgerOptions {
  pageSize?: number
  maxRows?: number
  now?: Date
}

export interface OpenLedgerJsonPayload {
  schema_version: string
  generated_at: string
  source: "give.public_campaigns"
  currency: "VND"
  methodology: {
    verified_inflow_formula: string
    disbursements_explained_formula: string
    public_statuses: readonly CampaignStatus[]
    zero_custody: true
    pii_included: false
  }
  limit: number
  truncated: boolean
  summary: {
    public_campaign_count: number
    live_campaign_count: number
    give_campaign_count: number
    back_campaign_count: number
    total_verified_inflow_vnd: number
    total_disbursed_vnd: number
    total_explained_out_vnd: number
    total_unexplained_out_vnd: number
    total_unexplained_out_count: number
    disbursements_explained_percent: number | null
    total_refunded_vnd: number
    total_refund_owed_vnd: number
    total_supporters_count: number
    total_backers_count: number
    total_contributors_count: number
    published_impact_report_count: number
    excluded_non_vnd_campaign_count: number
  }
  by_type: Array<{
    type: CampaignType
    label: string
    campaign_count: number
    live_campaign_count: number
    verified_inflow_vnd: number
    disbursed_vnd: number
    explained_out_vnd: number
    unexplained_out_vnd: number
    unexplained_out_count: number
    disbursements_explained_percent: number | null
    refunded_vnd: number
    contributors_count: number
    published_impact_report_count: number
    excluded_non_vnd_campaign_count: number
  }>
  by_category: Array<{
    category_slug: string
    category_name: string
    campaign_count: number
    live_campaign_count: number
    verified_inflow_vnd: number
    disbursed_vnd: number
    explained_out_vnd: number
    unexplained_out_vnd: number
    unexplained_out_count: number
    disbursements_explained_percent: number | null
    refunded_vnd: number
    contributors_count: number
    published_impact_report_count: number
    excluded_non_vnd_campaign_count: number
  }>
  campaigns: Array<{
    id: string
    slug: string
    title: string
    type: CampaignType
    status: CampaignStatus
    asset: string
    category_slug: string | null
    category_name: string | null
    organizer: {
      display_name: string | null
      handle: string | null
      kind: OrganizerKind | null
      verification_status: VerificationStatus | null
    } | null
    goal_vnd: number | null
    pledged_vnd: number | null
    verified_inflow_vnd: number | null
    disbursed_vnd: number | null
    explained_out_vnd: number | null
    unexplained_out_vnd: number | null
    unexplained_out_count: number
    disbursements_explained_percent: number | null
    refunded_vnd: number | null
    refund_owed_vnd: number | null
    supporters_count: number
    backers_count: number
    contributors_count: number
    has_impact_report: boolean
    ends_at: string | null
    created_at: string | null
    campaign_path: string
    statement_path: string
  }>
}

/** bigint sums may arrive as strings from PostgREST; rejects NaN, Infinity, and negatives. */
function safeNonNegative(value: number | string | null | undefined): number {
  const n = typeof value === "number" ? value : typeof value === "string" && value.trim() !== "" ? Number(value) : NaN
  return Number.isFinite(n) && n > 0 ? n : 0
}

function safeNonNegativeInt(value: number | string | null | undefined): number {
  return Math.trunc(safeNonNegative(value))
}

function normalizeAsset(asset: string | null | undefined): string {
  const trimmed = typeof asset === "string" ? asset.trim().toUpperCase() : ""
  return trimmed || "VND"
}

function isVndAsset(asset: string | null | undefined): boolean {
  return normalizeAsset(asset) === "VND"
}

function chunks<T>(items: readonly T[], size: number): T[][] {
  const out: T[][] = []
  for (let i = 0; i < items.length; i += size) {
    out.push(items.slice(i, i + size))
  }
  return out
}

/**
 * Floored disbursement explanation percentage (0..100):
 * - `null` when `disbursedAmount <= 0` (never misleading `0%` or `NaN`).
 * - `100` only when `explainedOutAmount >= disbursedAmount` AND `unexplainedOutCount === 0`.
 * - Capped at `99` whenever any unexplained disbursement transaction remains.
 */
export function computeDisbursementsExplainedPercent(
  disbursedAmount: number,
  explainedOutAmount: number,
  unexplainedOutCount: number
): number | null {
  if (!(disbursedAmount > 0)) return null
  if (explainedOutAmount >= disbursedAmount && unexplainedOutCount === 0) return 100
  const raw = Math.floor((explainedOutAmount * 100) / disbursedAmount)
  return Math.min(99, Math.max(0, raw))
}

interface BreakdownAccumulator {
  key: string
  label: string
  campaignCount: number
  liveCampaignCount: number
  verifiedInflowVnd: number
  disbursedVnd: number
  explainedOutVnd: number
  unexplainedOutVnd: number
  unexplainedOutCount: number
  refundedVnd: number
  contributorsCount: number
  publishedImpactReportCount: number
  excludedNonVndCampaignCount: number
}

function createAccumulator(key: string, label: string): BreakdownAccumulator {
  return {
    key,
    label,
    campaignCount: 0,
    liveCampaignCount: 0,
    verifiedInflowVnd: 0,
    disbursedVnd: 0,
    explainedOutVnd: 0,
    unexplainedOutVnd: 0,
    unexplainedOutCount: 0,
    refundedVnd: 0,
    contributorsCount: 0,
    publishedImpactReportCount: 0,
    excludedNonVndCampaignCount: 0,
  }
}

function finalizeBreakdown(acc: BreakdownAccumulator): OpenLedgerBreakdownRow {
  return {
    key: acc.key,
    label: acc.label,
    campaignCount: acc.campaignCount,
    liveCampaignCount: acc.liveCampaignCount,
    verifiedInflowVnd: acc.verifiedInflowVnd,
    disbursedVnd: acc.disbursedVnd,
    explainedOutVnd: acc.explainedOutVnd,
    unexplainedOutVnd: acc.unexplainedOutVnd,
    unexplainedOutCount: acc.unexplainedOutCount,
    disbursementsExplainedPercent: computeDisbursementsExplainedPercent(
      acc.disbursedVnd,
      acc.explainedOutVnd,
      acc.unexplainedOutCount
    ),
    refundedVnd: acc.refundedVnd,
    contributorsCount: acc.contributorsCount,
    publishedImpactReportCount: acc.publishedImpactReportCount,
    excludedNonVndCampaignCount: acc.excludedNonVndCampaignCount,
  }
}

/**
 * Pure, deterministic builder for the Open Transparency Data Portal & Ledger.
 * Deduplicates by campaign `id`, re-verifies `isPublicStatus` on both sources,
 * and uses `__proto__`-safe `Map` / `Set` structures throughout.
 */
export function computeOpenTransparencyLedger(input: ComputeOpenLedgerInput): OpenTransparencyLedger {
  const {
    publicRows,
    metaById,
    categories,
    organizersById,
    publishedImpactReportIds,
    isTruncated = false,
    limit = OPEN_LEDGER_CAMPAIGN_LIMIT,
    generatedAt = new Date().toISOString(),
  } = input

  const categoryById = new Map<string, Category>()
  for (const cat of categories) {
    if (typeof cat.id === "string" && cat.id) {
      categoryById.set(cat.id, cat)
    }
  }

  const seenIds = new Set<string>()
  const campaigns: OpenLedgerCampaignEntry[] = []

  const giveAcc = createAccumulator("give", OPEN_LEDGER_TYPE_LABELS.give)
  const backAcc = createAccumulator("back", OPEN_LEDGER_TYPE_LABELS.back)
  const categoryAccs = new Map<string, BreakdownAccumulator>()

  let publicCampaignCount = 0
  let liveCampaignCount = 0
  let giveCampaignCount = 0
  let backCampaignCount = 0
  let totalVerifiedInflowVnd = 0
  let totalDisbursedVnd = 0
  let totalExplainedOutVnd = 0
  let totalUnexplainedOutVnd = 0
  let totalUnexplainedOutCount = 0
  let totalRefundedVnd = 0
  let totalRefundOwedVnd = 0
  let totalSupportersCount = 0
  let totalBackersCount = 0
  let publishedImpactReportCount = 0
  let excludedNonVndCampaignCount = 0

  for (const row of publicRows) {
    if (typeof row.id !== "string" || !row.id || seenIds.has(row.id)) continue
    if (!isPublicStatus(row.status)) continue

    const meta = metaById.get(row.id)
    if (!meta || !isPublicStatus(meta.status)) continue
    if (typeof meta.slug !== "string" || !meta.slug.trim()) continue

    seenIds.add(row.id)

    const type: CampaignType = row.type === "back" ? "back" : "give"
    const status = meta.status
    const asset = normalizeAsset(row.asset)
    const isVnd = isVndAsset(asset)

    const category = meta.category_id ? (categoryById.get(meta.category_id) ?? null) : null
    const categoryMapKey = category ? `cat:${category.id}` : UNCATEGORIZED_KEY
    const categorySlug = category ? category.slug : null
    const categoryName = category ? category.name : null

    let catAcc = categoryAccs.get(categoryMapKey)
    if (!catAcc) {
      catAcc = createAccumulator(categorySlug ?? UNCATEGORIZED_KEY, categoryName ?? UNCATEGORIZED_LABEL)
      categoryAccs.set(categoryMapKey, catAcc)
    }

    const organizer = organizersById.get(row.id) ?? null
    const hasImpactReport = publishedImpactReportIds.has(row.id)

    const supportersCount = type === "give" ? safeNonNegativeInt(row.supporters_count) : 0
    const backersCount = type === "back" ? safeNonNegativeInt(row.backers_count) : 0
    const contributorsCount = supportersCount + backersCount

    const paid = safeNonNegative(row.paid_amount)
    const otherIn = safeNonNegative(row.other_in_amount)
    const verifiedInflow = Math.max(0, paid - otherIn)
    const disbursed = safeNonNegative(row.disbursed_amount)
    const unexplainedOutAmount = safeNonNegative(row.unexplained_out_amount)
    const unexplainedOutCount = safeNonNegativeInt(row.unexplained_out_count)
    const explainedOut = Math.min(disbursed, Math.max(0, disbursed - unexplainedOutAmount))
    const refunded = safeNonNegative(row.refunded_amount)
    const refundOwed = safeNonNegative(row.refund_owed_amount)
    const goal = safeNonNegative(row.goal_amount)
    const pledged = safeNonNegative(row.pledged_amount)
    const explainedPercent = computeDisbursementsExplainedPercent(disbursed, explainedOut, unexplainedOutCount)

    const encodedSlug = encodeURIComponent(meta.slug)
    campaigns.push({
      id: row.id,
      slug: meta.slug,
      title: meta.title,
      type,
      status,
      asset,
      categorySlug,
      categoryName,
      organizerDisplayName: organizer?.display_name ?? null,
      organizerHandle: organizer?.handle ?? null,
      organizerKind: organizer?.kind ?? null,
      organizerVerificationStatus: organizer?.verification_status ?? null,
      goalVnd: isVnd ? goal : null,
      pledgedVnd: isVnd ? pledged : null,
      verifiedInflowVnd: isVnd ? verifiedInflow : null,
      disbursedVnd: isVnd ? disbursed : null,
      explainedOutVnd: isVnd ? explainedOut : null,
      unexplainedOutVnd: isVnd ? unexplainedOutAmount : null,
      unexplainedOutCount,
      disbursementsExplainedPercent: explainedPercent,
      refundedVnd: isVnd ? refunded : null,
      refundOwedVnd: isVnd ? refundOwed : null,
      supportersCount,
      backersCount,
      contributorsCount,
      hasImpactReport,
      endsAt: meta.ends_at ?? null,
      createdAt: meta.created_at ?? null,
      campaignPath: `/campaigns/${encodedSlug}`,
      statementPath: `/campaigns/${encodedSlug}/statement`,
    })

    const typeAcc = type === "back" ? backAcc : giveAcc
    publicCampaignCount += 1
    typeAcc.campaignCount += 1
    catAcc.campaignCount += 1

    if (status === "live") {
      liveCampaignCount += 1
      typeAcc.liveCampaignCount += 1
      catAcc.liveCampaignCount += 1
    }

    if (type === "back") {
      backCampaignCount += 1
      totalBackersCount += backersCount
    } else {
      giveCampaignCount += 1
      totalSupportersCount += supportersCount
    }
    typeAcc.contributorsCount += contributorsCount
    catAcc.contributorsCount += contributorsCount

    if (hasImpactReport) {
      publishedImpactReportCount += 1
      typeAcc.publishedImpactReportCount += 1
      catAcc.publishedImpactReportCount += 1
    }

    if (!isVnd) {
      excludedNonVndCampaignCount += 1
      typeAcc.excludedNonVndCampaignCount += 1
      catAcc.excludedNonVndCampaignCount += 1
      continue
    }

    totalVerifiedInflowVnd += verifiedInflow
    totalDisbursedVnd += disbursed
    totalExplainedOutVnd += explainedOut
    totalUnexplainedOutVnd += unexplainedOutAmount
    totalUnexplainedOutCount += unexplainedOutCount
    totalRefundedVnd += refunded
    totalRefundOwedVnd += refundOwed

    typeAcc.verifiedInflowVnd += verifiedInflow
    typeAcc.disbursedVnd += disbursed
    typeAcc.explainedOutVnd += explainedOut
    typeAcc.unexplainedOutVnd += unexplainedOutAmount
    typeAcc.unexplainedOutCount += unexplainedOutCount
    typeAcc.refundedVnd += refunded

    catAcc.verifiedInflowVnd += verifiedInflow
    catAcc.disbursedVnd += disbursed
    catAcc.explainedOutVnd += explainedOut
    catAcc.unexplainedOutVnd += unexplainedOutAmount
    catAcc.unexplainedOutCount += unexplainedOutCount
    catAcc.refundedVnd += refunded
  }

  // Deterministic ordering: highest verified VND inflow first, then id ASC.
  campaigns.sort((a, b) => {
    const aVnd = a.verifiedInflowVnd ?? -1
    const bVnd = b.verifiedInflowVnd ?? -1
    if (bVnd !== aVnd) return bVnd - aVnd
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0
  })

  const byCategory = [...categoryAccs.values()].map(finalizeBreakdown).sort((a, b) => {
    if (b.verifiedInflowVnd !== a.verifiedInflowVnd) return b.verifiedInflowVnd - a.verifiedInflowVnd
    if (b.campaignCount !== a.campaignCount) return b.campaignCount - a.campaignCount
    return a.label.localeCompare(b.label, "vi")
  })

  return {
    schemaVersion: OPEN_LEDGER_SCHEMA_VERSION,
    generatedAt,
    limit,
    isTruncated: Boolean(isTruncated),
    summary: {
      publicCampaignCount,
      liveCampaignCount,
      giveCampaignCount,
      backCampaignCount,
      totalVerifiedInflowVnd,
      totalDisbursedVnd,
      totalExplainedOutVnd,
      totalUnexplainedOutVnd,
      totalUnexplainedOutCount,
      disbursementsExplainedPercent: computeDisbursementsExplainedPercent(
        totalDisbursedVnd,
        totalExplainedOutVnd,
        totalUnexplainedOutCount
      ),
      totalRefundedVnd,
      totalRefundOwedVnd,
      totalSupportersCount,
      totalBackersCount,
      totalContributorsCount: totalSupportersCount + totalBackersCount,
      publishedImpactReportCount,
      excludedNonVndCampaignCount,
    },
    byType: [finalizeBreakdown(giveAcc), finalizeBreakdown(backAcc)],
    byCategory,
    campaigns,
  }
}

/**
 * Fetches all public ledger sources using the provided anonymous `dbAs()` client.
 * Fails closed: throws on any query error rather than fabricating zero totals.
 */
export async function fetchOpenTransparencyLedger(
  db: Db,
  options: FetchOpenLedgerOptions = {}
): Promise<OpenTransparencyLedger> {
  const pageSize = Math.max(1, Math.trunc(options.pageSize ?? OPEN_LEDGER_PAGE_SIZE))
  const maxRows = Math.max(1, Math.trunc(options.maxRows ?? OPEN_LEDGER_CAMPAIGN_LIMIT))
  const generatedAt = (options.now ?? new Date()).toISOString()
  const statuses = [...PUBLIC_STATUSES]

  const publicRows: OpenLedgerPublicCampaignRow[] = []
  let hitCap = false

  for (let from = 0; from < maxRows; from += pageSize) {
    const to = Math.min(from + pageSize, maxRows) - 1
    const expected = to - from + 1
    const { data, error } = await db
      .from("public_campaigns")
      .select(OPEN_LEDGER_PUBLIC_CAMPAIGN_COLUMNS)
      .in("status", statuses)
      .order("id", { ascending: true })
      .range(from, to)

    if (error?.code === "PGRST103") {
      hitCap = false
      break
    }
    if (error) throw error
    const page = (data ?? []) as unknown as OpenLedgerPublicCampaignRow[]
    publicRows.push(...page)

    if (page.length < expected) {
      hitCap = false
      break
    }
    if (from + page.length >= maxRows) {
      hitCap = true
      break
    }
  }

  let isTruncated = false
  if (hitCap) {
    const { data, error } = await db
      .from("public_campaigns")
      .select("id")
      .in("status", statuses)
      .order("id", { ascending: true })
      .range(maxRows, maxRows)

    if (error && error.code !== "PGRST103") throw error
    isTruncated = !error && Array.isArray(data) && data.length > 0
  }

  const publicIds: string[] = []
  const seenPublicIds = new Set<string>()
  for (const row of publicRows) {
    if (typeof row.id === "string" && row.id && isPublicStatus(row.status) && !seenPublicIds.has(row.id)) {
      seenPublicIds.add(row.id)
      publicIds.push(row.id)
    }
  }

  if (publicIds.length === 0) {
    return computeOpenTransparencyLedger({
      publicRows: [],
      metaById: new Map(),
      categories: [],
      organizersById: new Map(),
      publishedImpactReportIds: new Set(),
      isTruncated,
      limit: maxRows,
      generatedAt,
    })
  }

  const [categories, metaById, organizersById, publishedImpactReportIds] = await Promise.all([
    listCategories(db),
    fetchPublicCampaignMetadata(db, publicIds, statuses),
    fetchPublicCampaignOrganizersStrict(db, publicIds),
    fetchPublishedImpactReportIdsBatched(db, publicIds),
  ])

  return computeOpenTransparencyLedger({
    publicRows,
    metaById,
    categories,
    organizersById,
    publishedImpactReportIds,
    isTruncated,
    limit: maxRows,
    generatedAt,
  })
}

async function fetchPublicCampaignMetadata(
  db: Db,
  campaignIds: readonly string[],
  statuses: CampaignStatus[]
): Promise<Map<string, OpenLedgerCampaignMetaRow>> {
  const metaById = new Map<string, OpenLedgerCampaignMetaRow>()
  const idChunks = chunks(campaignIds, IDS_PER_REQUEST)

  for (const batch of chunks(idChunks, CONCURRENT_CHUNKS)) {
    const results = await Promise.all(
      batch.map(async (chunk) => {
        const { data, error } = await db
          .from("campaigns")
          .select(OPEN_LEDGER_CAMPAIGN_META_COLUMNS)
          .in("id", chunk)
          .in("status", statuses)
        if (error) throw error
        return (data ?? []) as unknown as OpenLedgerCampaignMetaRow[]
      })
    )
    for (const rows of results) {
      for (const row of rows) {
        if (typeof row.id === "string" && row.id && isPublicStatus(row.status)) {
          metaById.set(row.id, row)
        }
      }
    }
  }
  return metaById
}

/**
 * Fetches `give.public_campaign_organizers` in bounded chunks (`<= 100` IDs,
 * concurrency `5`) and THROWS on any RPC error — unlike `listCampaignOrganizers`,
 * which swallows errors for campaign cards — so a transient RPC failure never
 * strips organizer metadata and poisons `unstable_cache` / CDN caches.
 */
async function fetchPublicCampaignOrganizersStrict(
  db: Db,
  campaignIds: readonly string[]
): Promise<Map<string, PublicOrganizer>> {
  const organizers = new Map<string, PublicOrganizer>()
  const uniqueIds = [...new Set(campaignIds)]
  if (uniqueIds.length === 0) return organizers

  for (const batch of chunks(chunks(uniqueIds, IDS_PER_REQUEST), CONCURRENT_CHUNKS)) {
    const pages = await Promise.all(
      batch.map(async (chunk) => {
        const { data, error } = await db.rpc("public_campaign_organizers", {
          p_campaign_ids: chunk,
        })
        if (error) throw error
        return (data ?? []) as (PublicOrganizer & { campaign_id?: unknown })[]
      })
    )
    for (const rows of pages) {
      for (const row of rows) {
        if (typeof row.campaign_id !== "string" || !row.campaign_id) continue
        organizers.set(row.campaign_id, {
          display_name: row.display_name,
          kind: row.kind,
          verification_status: row.verification_status,
          handle: row.handle ?? null,
        })
      }
    }
  }
  return organizers
}

async function fetchPublishedImpactReportIdsBatched(db: Db, campaignIds: readonly string[]): Promise<Set<string>> {
  const combined = new Set<string>()
  for (const batch of chunks(campaignIds, IMPACT_REPORT_BATCH_SIZE)) {
    const batchSet = await listPublishedImpactReportCampaignIds(db, batch)
    for (const id of batchSet) combined.add(id)
  }
  return combined
}

function isPlaceholderSupabaseClient(db: Db): boolean {
  const client = db as unknown as { supabaseUrl?: unknown; supabaseKey?: unknown }
  if (typeof client.supabaseKey === "string" && client.supabaseKey === "ci-placeholder") {
    return true
  }
  if (typeof client.supabaseUrl === "string") {
    try {
      const { hostname } = new URL(client.supabaseUrl)
      if (hostname === "example.supabase.co" || hostname === "example.com" || hostname.endsWith(".example")) {
        return true
      }
    } catch {
      return false
    }
  }
  return false
}

function anonymousDb(): Db {
  const db = dbAs()
  if (isPlaceholderSupabaseClient(db)) {
    throw new Error("Supabase placeholder configuration cannot be contacted")
  }
  return db
}

const getCachedOpenTransparencyLedger = unstable_cache(
  async () => fetchOpenTransparencyLedger(anonymousDb()),
  ["give-open-transparency-ledger-v1"],
  { revalidate: OPEN_LEDGER_REVALIDATE_SECONDS }
)

/**
 * Anonymous, cached (300s), fail-closed loader for `/transparency/export` and
 * `/transparency/ledger.json`: throws on DB or configuration error so callers
 * return HTTP 503 with `no-store` instead of fabricating `0 ₫` totals.
 */
export async function loadOpenTransparencyLedgerStrict(
  options?: FetchOpenLedgerOptions
): Promise<OpenTransparencyLedger> {
  if (options) {
    return fetchOpenTransparencyLedger(anonymousDb(), options)
  }
  try {
    return await getCachedOpenTransparencyLedger()
  } catch (cacheError) {
    // Outside a Next.js request context (e.g. unit tests without mocked next/cache),
    // unstable_cache throws "incrementalCache missing"; fall back to a direct read.
    if (cacheError instanceof Error && cacheError.message.includes("incrementalCache")) {
      return fetchOpenTransparencyLedger(anonymousDb())
    }
    throw cacheError
  }
}

/**
 * Anonymous, cached (300s), fail-open loader for `/transparency` page UI:
 * returns `null` on DB error so the page renders an unavailable state without
 * fabricating `0 ₫` numbers and keeps the static transparency charter intact.
 */
export async function loadOpenTransparencyLedger(
  options?: FetchOpenLedgerOptions
): Promise<OpenTransparencyLedger | null> {
  try {
    return await loadOpenTransparencyLedgerStrict(options)
  } catch (error) {
    console.warn("open-transparency-ledger: failed to load public ledger", error)
    return null
  }
}

/** Formats an ISO timestamp or Date as `YYYY-MM-DD` in Vietnam time (UTC+7). */
export function formatVietnamIsoDate(isoOrDate: string | Date): string {
  const ms = isoOrDate instanceof Date ? isoOrDate.getTime() : Date.parse(isoOrDate)
  const safeMs = Number.isFinite(ms) ? ms : Date.now()
  const formatted = new Date(safeMs + VIETNAM_OFFSET_MS).toISOString().slice(0, 10)
  return ISO_DATE_RE.test(formatted) ? formatted : "1970-01-01"
}

export function openLedgerCsvFilename(generatedAt: string | Date): string {
  return `give-transparency-ledger-${formatVietnamIsoDate(generatedAt)}.csv`
}

export const OPEN_LEDGER_CSV_HEADERS: readonly string[] = [
  "Mã chiến dịch",
  "Đường dẫn",
  "Tên chiến dịch",
  "Hình thức",
  "Trạng thái",
  "Danh mục",
  "Người tổ chức",
  "Hồ sơ công khai",
  "Xác minh tổ chức",
  "Đơn vị tiền",
  "Mục tiêu (VND)",
  "Cam kết (VND)",
  "Tiền ủng hộ đã vào tài khoản (VND)",
  "Tổng đã chi (VND)",
  "Đã giải trình (VND)",
  "Chưa giải trình (VND)",
  "Số khoản chưa giải trình",
  "Tỷ lệ giải trình (%)",
  "Đã hoàn trả (VND)",
  "Còn cần hoàn trả (VND)",
  "Lượt ủng hộ / đồng hành",
  "Báo cáo tổng kết",
  "Ngày kết thúc",
  "Ngày tạo",
  "Trang sao kê",
]

export function openLedgerCsvRow(entry: OpenLedgerCampaignEntry): CsvCell[] {
  return [
    entry.id,
    entry.slug,
    entry.title,
    OPEN_LEDGER_TYPE_LABELS[entry.type],
    STATUS_LABELS[entry.status],
    entry.categoryName ?? UNCATEGORIZED_LABEL,
    entry.organizerDisplayName ?? "",
    isNavigableOrganizerHandle(entry.organizerHandle) ? organizerProfileHref(entry.organizerHandle) : "",
    entry.organizerVerificationStatus ? VERIFICATION_LABELS[entry.organizerVerificationStatus] : "",
    entry.asset,
    entry.goalVnd,
    entry.pledgedVnd,
    entry.verifiedInflowVnd,
    entry.disbursedVnd,
    entry.explainedOutVnd,
    entry.unexplainedOutVnd,
    entry.unexplainedOutCount,
    entry.disbursementsExplainedPercent,
    entry.refundedVnd,
    entry.refundOwedVnd,
    entry.contributorsCount,
    entry.hasImpactReport ? "Có" : "Chưa",
    entry.endsAt ?? "",
    entry.createdAt ?? "",
    entry.statementPath,
  ]
}

/** Serializes the open ledger into a DDE-safe UTF-8 BOM RFC-4180 CSV string. */
export function buildOpenLedgerCsv(ledger: OpenTransparencyLedger): string {
  return buildCsv([OPEN_LEDGER_CSV_HEADERS, ...ledger.campaigns.map(openLedgerCsvRow)])
}

/** Serializes the open ledger into the public machine-readable JSON snapshot. */
export function buildOpenLedgerJsonPayload(ledger: OpenTransparencyLedger): OpenLedgerJsonPayload {
  return {
    schema_version: ledger.schemaVersion,
    generated_at: ledger.generatedAt,
    source: "give.public_campaigns",
    currency: "VND",
    methodology: {
      verified_inflow_formula: "max(0, paid_amount - other_in_amount)",
      disbursements_explained_formula:
        "floor(explained_out_vnd * 100 / disbursed_vnd), capped at 99 when unexplained_out_count > 0, null when disbursed_vnd = 0",
      public_statuses: [...PUBLIC_STATUSES],
      zero_custody: true,
      pii_included: false,
    },
    limit: ledger.limit,
    truncated: ledger.isTruncated,
    summary: {
      public_campaign_count: ledger.summary.publicCampaignCount,
      live_campaign_count: ledger.summary.liveCampaignCount,
      give_campaign_count: ledger.summary.giveCampaignCount,
      back_campaign_count: ledger.summary.backCampaignCount,
      total_verified_inflow_vnd: ledger.summary.totalVerifiedInflowVnd,
      total_disbursed_vnd: ledger.summary.totalDisbursedVnd,
      total_explained_out_vnd: ledger.summary.totalExplainedOutVnd,
      total_unexplained_out_vnd: ledger.summary.totalUnexplainedOutVnd,
      total_unexplained_out_count: ledger.summary.totalUnexplainedOutCount,
      disbursements_explained_percent: ledger.summary.disbursementsExplainedPercent,
      total_refunded_vnd: ledger.summary.totalRefundedVnd,
      total_refund_owed_vnd: ledger.summary.totalRefundOwedVnd,
      total_supporters_count: ledger.summary.totalSupportersCount,
      total_backers_count: ledger.summary.totalBackersCount,
      total_contributors_count: ledger.summary.totalContributorsCount,
      published_impact_report_count: ledger.summary.publishedImpactReportCount,
      excluded_non_vnd_campaign_count: ledger.summary.excludedNonVndCampaignCount,
    },
    by_type: ledger.byType.map((row) => ({
      type: row.key === "back" ? "back" : "give",
      label: row.label,
      campaign_count: row.campaignCount,
      live_campaign_count: row.liveCampaignCount,
      verified_inflow_vnd: row.verifiedInflowVnd,
      disbursed_vnd: row.disbursedVnd,
      explained_out_vnd: row.explainedOutVnd,
      unexplained_out_vnd: row.unexplainedOutVnd,
      unexplained_out_count: row.unexplainedOutCount,
      disbursements_explained_percent: row.disbursementsExplainedPercent,
      refunded_vnd: row.refundedVnd,
      contributors_count: row.contributorsCount,
      published_impact_report_count: row.publishedImpactReportCount,
      excluded_non_vnd_campaign_count: row.excludedNonVndCampaignCount,
    })),
    by_category: ledger.byCategory.map((row) => ({
      category_slug: row.key,
      category_name: row.label,
      campaign_count: row.campaignCount,
      live_campaign_count: row.liveCampaignCount,
      verified_inflow_vnd: row.verifiedInflowVnd,
      disbursed_vnd: row.disbursedVnd,
      explained_out_vnd: row.explainedOutVnd,
      unexplained_out_vnd: row.unexplainedOutVnd,
      unexplained_out_count: row.unexplainedOutCount,
      disbursements_explained_percent: row.disbursementsExplainedPercent,
      refunded_vnd: row.refundedVnd,
      contributors_count: row.contributorsCount,
      published_impact_report_count: row.publishedImpactReportCount,
      excluded_non_vnd_campaign_count: row.excludedNonVndCampaignCount,
    })),
    campaigns: ledger.campaigns.map((c) => ({
      id: c.id,
      slug: c.slug,
      title: c.title,
      type: c.type,
      status: c.status,
      asset: c.asset,
      category_slug: c.categorySlug,
      category_name: c.categoryName,
      organizer:
        c.organizerDisplayName || c.organizerHandle || c.organizerKind || c.organizerVerificationStatus
          ? {
              display_name: c.organizerDisplayName,
              handle: c.organizerHandle,
              kind: c.organizerKind,
              verification_status: c.organizerVerificationStatus,
            }
          : null,
      goal_vnd: c.goalVnd,
      pledged_vnd: c.pledgedVnd,
      verified_inflow_vnd: c.verifiedInflowVnd,
      disbursed_vnd: c.disbursedVnd,
      explained_out_vnd: c.explainedOutVnd,
      unexplained_out_vnd: c.unexplainedOutVnd,
      unexplained_out_count: c.unexplainedOutCount,
      disbursements_explained_percent: c.disbursementsExplainedPercent,
      refunded_vnd: c.refundedVnd,
      refund_owed_vnd: c.refundOwedVnd,
      supporters_count: c.supportersCount,
      backers_count: c.backersCount,
      contributors_count: c.contributorsCount,
      has_impact_report: c.hasImpactReport,
      ends_at: c.endsAt,
      created_at: c.createdAt,
      campaign_path: c.campaignPath,
      statement_path: c.statementPath,
    })),
  }
}
