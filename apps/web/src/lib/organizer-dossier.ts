import { campaignReportHref } from "./campaign-dossier"
import {
  isPublicStatus,
  STATUS_LABELS,
  TYPE_LABELS,
  VERIFICATION_LABELS,
  type CampaignStatus,
  type CampaignType,
  type Db,
  type OrganizerKind,
  type VerificationStatus,
} from "./campaigns"
import { buildCsv, csvFilenameSlug, type CsvCell } from "./csv"
import { getOrganizerFollowerCountByHandle } from "./follows"
import { formatDate, formatDateTime } from "./format"
import {
  computeDisbursementsExplainedPercent,
  formatVietnamIsoDate,
  OPEN_LEDGER_TYPE_LABELS,
} from "./open-transparency-ledger"
import {
  isNavigableOrganizerHandle,
  isReservedOrganizerHandle,
  isValidOrganizerHandleFormat,
  normalizeOrganizerHandle,
  organizerProfileHref,
} from "./organizer-handle"
import { getPublicOrganizerProfile, ORGANIZER_KIND_LABELS, type PublicOrganizerProfile } from "./organizer-profile"
import { computeOrganizerScorecard, type OrganizerScorecard } from "./organizer-scorecard"
import { callReadonlyRpc } from "./rpc-retry"
import { listMoneyTotals, remainingAmount, statementHref, type MoneyTotals } from "./statement"
import { listPublishedImpactReportCampaignIds } from "./transparency"

/**
 * Pure model, strict fail-closed data loader, and RFC-4180 DDE-safe CSV
 * serializer for the Verified Organizer Transparency Portfolio Dossier
 * (`/u/[handle]/report` & `/u/[handle]/ledger.csv`, DOS/Give#441).
 *
 * Security, privacy & money invariants:
 * - Strictly anonymous `dbAs()` ONLY — ZERO `dbService()`, ZERO cookies or
 *   session tokens, ZERO `legal_name`, `phone`, `email`, `user_id`, or raw
 *   bank account numbers.
 * - Strict handle validation (`isValidOrganizerHandleFormat` +
 *   `!isReservedOrganizerHandle` + no whitespace).
 * - Filters `isPublicStatus` strictly so pre-launch `approved`, `draft`,
 *   `in_review`, `changes_requested`, `suspended`, and `cancelled` campaigns
 *   never leak into portfolio totals, report rows, or CSV exports.
 * - Honest VND-only integer math matching `computeOrganizerScorecard`:
 *   `verified_inflow_vnd = Math.max(0, paid_amount - other_in_amount)`,
 *   per-campaign clamped explained outflows, floored percentage capped at `99%`
 *   whenever `unexplained_out_count > 0` (`null` when `0` disbursed), and
 *   `null` in all `*_vnd` CSV columns for non-VND campaigns or missing totals.
 * - Strict fail-closed RPC reads: every DB/RPC helper throws on error (including
 *   local `fetchCampaignStatementFreshnessStrict`, since
 *   `campaigns.ts#listCampaignStatementFreshness` catches and returns an empty
 *   map for discovery cards) so `/u/[handle]/ledger.csv` returns HTTP 503 with
 *   `Cache-Control: no-store` instead of caching degraded snapshots or `0 ₫`.
 * - Bounded pagination up to `ORGANIZER_DOSSIER_CAMPAIGN_LIMIT` (1,000) with
 *   1-row lookahead `isTruncated` disclosure.
 */

export const ORGANIZER_DOSSIER_PAGE_SIZE = 100
export const ORGANIZER_DOSSIER_CAMPAIGN_LIMIT = 1_000
export const ORGANIZER_DOSSIER_CACHE_CONTROL = "public, s-maxage=300, stale-while-revalidate=600"
export const ORGANIZER_DOSSIER_DECREE_REFERENCE = "Nghị định 93/2021/NĐ-CP"

export const ORGANIZER_DOSSIER_DISCLAIMER =
  "Hồ sơ minh bạch danh mục này do Give tổng hợp tự động từ sổ cái sao kê công khai của từng chiến dịch, mốc cập nhật sao kê và các báo cáo tổng kết đã công bố nhằm hỗ trợ đối chiếu công khai theo tinh thần Nghị định 93/2021/NĐ-CP. Give không giữ tiền, không phải đơn vị kiểm toán độc lập và hồ sơ này không thay thế báo cáo kiểm toán hay xác nhận pháp lý của cơ quan nhà nước có thẩm quyền. Đơn vị / cá nhân tổ chức chịu trách nhiệm trước pháp luật về tính chính xác của nội dung giải trình, chứng từ hóa đơn và báo cáo kết quả; mọi cá nhân, tổ chức có thể đối chiếu độc lập từng chiến dịch qua sao kê công khai và tệp CSV sổ cái đi kèm."

export const ORGANIZER_DOSSIER_FOOTER_NOTE =
  "Give không giữ tiền: toàn bộ tiền ủng hộ chuyển trực tiếp vào tài khoản nhận riêng của từng chiến dịch và được phản ánh nguyên trạng từ sao kê ngân hàng."

const IDS_PER_REQUEST = 100
const CONCURRENT_CHUNKS = 5

export interface ValidatedRawOrganizerHandle {
  normalized: string
  isCanonical: boolean
}

/**
 * Validates a raw URL handle parameter without touching the database.
 * Rejects leading/trailing or internal whitespace, invalid format, and reserved handles.
 */
export function validateRawOrganizerHandle(rawHandle: string): ValidatedRawOrganizerHandle | null {
  if (typeof rawHandle !== "string") return null
  if (rawHandle !== rawHandle.trim() || /\s/.test(rawHandle)) return null
  const normalized = normalizeOrganizerHandle(rawHandle)
  if (!isValidOrganizerHandleFormat(normalized) || isReservedOrganizerHandle(normalized)) return null
  return { normalized, isCanonical: rawHandle === normalized }
}

/** Strict canonical lowercase handle check for CDN-cached endpoints (`/u/[handle]/ledger.csv`). */
export function isCanonicalLedgerOrganizerHandle(rawHandle: string): boolean {
  if (typeof rawHandle !== "string") return false
  if (rawHandle !== rawHandle.trim() || /\s/.test(rawHandle)) return false
  return isNavigableOrganizerHandle(rawHandle)
}

export function organizerReportHref(handle: string): string {
  return `/u/${encodeURIComponent(handle)}/report`
}

export function organizerLedgerCsvHref(handle: string): string {
  return `/u/${encodeURIComponent(handle)}/ledger.csv`
}

export function organizerLedgerCsvFilename(handle: string, generatedAt?: string | Date): string {
  const safeSlug = csvFilenameSlug(handle, "organizer")
  if (generatedAt !== undefined) {
    return `give-organizer-ledger-${safeSlug}-${formatVietnamIsoDate(generatedAt)}.csv`
  }
  return `give-organizer-ledger-${safeSlug}.csv`
}

export interface OrganizerDossierCampaignRow {
  id: string
  slug: string
  type: CampaignType
  title: string
  goal_amount: number
  ends_at: string | null
  status: CampaignStatus
  created_at: string | null
}

interface RawOrganizerCampaignRpcRow {
  id?: unknown
  slug?: unknown
  type?: unknown
  title?: unknown
  goal_amount?: unknown
  ends_at?: unknown
  status?: unknown
  created_at?: unknown
}

export interface OrganizerDossierCampaignEntry {
  id: string
  slug: string
  title: string
  type: CampaignType
  typeLabel: string
  status: CampaignStatus
  statusLabel: string
  asset: string
  isVnd: boolean
  hasTotals: boolean
  goalVnd: number | null
  pledgedVnd: number | null
  paidVnd: number | null
  otherInVnd: number | null
  verifiedInflowVnd: number | null
  disbursedVnd: number | null
  explainedOutVnd: number | null
  unexplainedOutVnd: number | null
  unexplainedOutCount: number
  disbursementsExplainedPercent: number | null
  refundedVnd: number | null
  refundOwedVnd: number | null
  remainingVnd: number | null
  supportersCount: number
  backersCount: number
  contributorsCount: number
  hasImpactReport: boolean
  lastStatementAt: string | null
  lastStatementAtText: string | null
  endsAt: string | null
  endsAtText: string | null
  createdAt: string | null
  createdAtText: string | null
  campaignPath: string
  statementPath: string
  statementUrl: string
  reportPath: string
}

export interface OrganizerDossierTotals {
  giveCampaignCount: number
  backCampaignCount: number
  totalPaidVnd: number
  totalOtherInVnd: number
  totalVerifiedInflowVnd: number
  totalDisbursedVnd: number
  totalExplainedOutVnd: number
  totalUnexplainedOutVnd: number
  totalUnexplainedOutCount: number
  campaignsWithUnexplainedOutCount: number
  totalRefundedVnd: number
  totalRefundOwedVnd: number
  totalRemainingVnd: number
  totalSupportersCount: number
  totalBackersCount: number
  totalContributorsCount: number
  missingTotalsCampaignCount: number
}

export interface OrganizerDossierLinks {
  profilePath: string
  profileUrl: string
  reportPath: string
  reportUrl: string
  ledgerCsvPath: string
  ledgerCsvUrl: string
}

export interface OrganizerDossierCaveats {
  isTruncated: boolean
  hasUnexplainedOut: boolean
  hasExcludedNonVnd: boolean
  excludedNonVndCount: number
  hasRefundOwed: boolean
  hasMissingTotals: boolean
}

export interface OrganizerDossierModel {
  organizer: {
    handle: string
    displayName: string
    avatarUrl: string | null
    kind: OrganizerKind
    kindLabel: string
    verificationStatus: VerificationStatus
    verificationLabel: string
    isVerified: boolean
    bio: string | null
    createdAt: string
    createdAtText: string
    followerCount: number
  }
  scorecard: OrganizerScorecard
  totals: OrganizerDossierTotals
  campaigns: OrganizerDossierCampaignEntry[]
  latestStatementAt: string | null
  latestStatementAtText: string | null
  generatedAtIso: string
  generatedAtText: string
  limit: number
  isTruncated: boolean
  caveats: OrganizerDossierCaveats
  links: OrganizerDossierLinks
  disclaimer: string
  footerNote: string
}

export interface BuildOrganizerDossierInput {
  profile: PublicOrganizerProfile
  campaigns: readonly OrganizerDossierCampaignRow[]
  totalsByCampaignId: ReadonlyMap<string, MoneyTotals>
  publishedImpactReportIds: ReadonlySet<string>
  statementFreshnessByCampaignId: ReadonlyMap<string, string>
  followerCount: number
  isTruncated?: boolean
  limit?: number
  origin?: string
  now?: Date
}

export interface FetchOrganizerDossierOptions {
  pageSize?: number
  maxCampaigns?: number
  origin?: string
  now?: Date
}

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

function normalizeOrigin(origin: string | undefined): string | null {
  if (!origin) return null
  const trimmed = origin.trim().replace(/\/+$/, "")
  return trimmed.length > 0 ? trimmed : null
}

function validIsoTimestamp(raw: unknown): string | null {
  if (typeof raw !== "string") return null
  const trimmed = raw.trim()
  return trimmed !== "" && !Number.isNaN(Date.parse(trimmed)) ? trimmed : null
}

function chunks<T>(items: readonly T[], size: number): T[][] {
  const out: T[][] = []
  for (let i = 0; i < items.length; i += size) {
    out.push(items.slice(i, i + size))
  }
  return out
}

/**
 * Pure, deterministic builder for the Organizer Transparency Portfolio Dossier.
 * Guarantees exact numerical parity with `computeOrganizerScorecard`.
 */
export function buildOrganizerDossier(input: BuildOrganizerDossierInput): OrganizerDossierModel {
  const {
    profile,
    campaigns: rawCampaigns,
    totalsByCampaignId,
    publishedImpactReportIds,
    statementFreshnessByCampaignId,
    followerCount,
    isTruncated = false,
    limit = ORGANIZER_DOSSIER_CAMPAIGN_LIMIT,
    now = new Date(),
  } = input

  const origin = normalizeOrigin(input.origin)
  const generatedAtIso = now.toISOString()
  const generatedAtText = formatDateTime(generatedAtIso)

  // Strictly filter to deduplicated public-status campaigns (defense-in-depth).
  const seenIds = new Set<string>()
  const publicCampaigns: OrganizerDossierCampaignRow[] = []
  for (const row of rawCampaigns) {
    if (!row || typeof row.id !== "string" || !row.id || seenIds.has(row.id)) continue
    if (!isPublicStatus(row.status)) continue
    if (typeof row.slug !== "string" || !row.slug.trim()) continue
    seenIds.add(row.id)
    publicCampaigns.push(row)
  }

  // Compute canonical scorecard via shared `computeOrganizerScorecard` for 100% parity.
  const scorecard = computeOrganizerScorecard(publicCampaigns, totalsByCampaignId, publishedImpactReportIds, {
    campaignLimitReached: isTruncated,
  })

  let giveCampaignCount = 0
  let backCampaignCount = 0
  let totalPaidVnd = 0
  let totalOtherInVnd = 0
  let totalVerifiedInflowVnd = 0
  let totalDisbursedVnd = 0
  let totalExplainedOutVnd = 0
  let totalUnexplainedOutVnd = 0
  let totalUnexplainedOutCount = 0
  let campaignsWithUnexplainedOutCount = 0
  let totalRefundedVnd = 0
  let totalRefundOwedVnd = 0
  let totalRemainingVnd = 0
  let totalSupportersCount = 0
  let totalBackersCount = 0
  let missingTotalsCampaignCount = 0
  let latestStatementMs = -1
  let latestStatementAt: string | null = null

  const entries: OrganizerDossierCampaignEntry[] = []

  for (const campaign of publicCampaigns) {
    const type: CampaignType = campaign.type === "back" ? "back" : "give"
    if (type === "back") backCampaignCount += 1
    else giveCampaignCount += 1

    const totals = totalsByCampaignId.get(campaign.id)
    const hasTotals = totals !== undefined
    if (!hasTotals) missingTotalsCampaignCount += 1

    const asset = hasTotals ? normalizeAsset(totals.asset) : "VND"
    const isVnd = hasTotals && isVndAsset(asset)
    const hasImpactReport = publishedImpactReportIds.has(campaign.id)
    const lastStatementAt = validIsoTimestamp(statementFreshnessByCampaignId.get(campaign.id) ?? null)

    if (lastStatementAt) {
      const ms = Date.parse(lastStatementAt)
      if (Number.isFinite(ms) && ms > latestStatementMs) {
        latestStatementMs = ms
        latestStatementAt = lastStatementAt
      }
    }

    let goalVnd: number | null = null
    let pledgedVnd: number | null = null
    let paidVnd: number | null = null
    let otherInVnd: number | null = null
    let verifiedInflowVnd: number | null = null
    let disbursedVnd: number | null = null
    let explainedOutVnd: number | null = null
    let unexplainedOutVnd: number | null = null
    let unexplainedOutCount = 0
    let disbursementsExplainedPercent: number | null = null
    let refundedVnd: number | null = null
    let refundOwedVnd: number | null = null
    let remainingVnd: number | null = null
    let supportersCount = 0
    let backersCount = 0

    if (totals) {
      supportersCount = type === "give" ? safeNonNegativeInt(totals.supporters_count) : 0
      backersCount = type === "back" ? safeNonNegativeInt(totals.backers_count) : 0
      totalSupportersCount += supportersCount
      totalBackersCount += backersCount

      const paid = safeNonNegative(totals.paid_amount)
      const otherIn = safeNonNegative(totals.other_in_amount)
      const verifiedInflow = Math.max(0, paid - otherIn)
      const disbursed = safeNonNegative(totals.disbursed_amount)
      const rawUnexplainedAmount = safeNonNegative(totals.unexplained_out_amount)
      const unexplainedCount = safeNonNegativeInt(totals.unexplained_out_count)
      const explainedOut = Math.min(disbursed, Math.max(0, disbursed - rawUnexplainedAmount))
      const clampedUnexplainedAmount = Math.min(disbursed, rawUnexplainedAmount)
      const refunded = safeNonNegative(totals.refunded_amount)
      const refundOwed = safeNonNegative(totals.refund_owed_amount)
      const remaining = remainingAmount({
        ...totals,
        paid_amount: paid,
        disbursed_amount: disbursed,
        refunded_amount: refunded,
      })
      const goal = safeNonNegative(totals.goal_amount || campaign.goal_amount)
      const pledged = safeNonNegative(totals.pledged_amount)

      unexplainedOutCount = unexplainedCount
      disbursementsExplainedPercent = computeDisbursementsExplainedPercent(disbursed, explainedOut, unexplainedCount)

      if (isVnd) {
        goalVnd = goal
        pledgedVnd = pledged
        paidVnd = paid
        otherInVnd = otherIn
        verifiedInflowVnd = verifiedInflow
        disbursedVnd = disbursed
        explainedOutVnd = explainedOut
        unexplainedOutVnd = clampedUnexplainedAmount
        refundedVnd = refunded
        refundOwedVnd = refundOwed
        remainingVnd = remaining

        totalPaidVnd += paid
        totalOtherInVnd += otherIn
        totalVerifiedInflowVnd += verifiedInflow
        totalDisbursedVnd += disbursed
        totalExplainedOutVnd += explainedOut
        totalUnexplainedOutVnd += clampedUnexplainedAmount
        totalUnexplainedOutCount += unexplainedCount
        if (unexplainedCount > 0 || clampedUnexplainedAmount > 0) {
          campaignsWithUnexplainedOutCount += 1
        }
        totalRefundedVnd += refunded
        totalRefundOwedVnd += refundOwed
        totalRemainingVnd += remaining
      }
    }

    const encodedSlug = encodeURIComponent(campaign.slug)
    const campaignPath = `/chien-dich/${encodedSlug}`
    const statementPath = statementHref(campaign.slug, "all")
    const reportPath = campaignReportHref(campaign.slug)
    const endsAt = validIsoTimestamp(campaign.ends_at)
    const createdAt = validIsoTimestamp(campaign.created_at)

    entries.push({
      id: campaign.id,
      slug: campaign.slug,
      title: campaign.title,
      type,
      typeLabel: TYPE_LABELS[type],
      status: campaign.status,
      statusLabel: STATUS_LABELS[campaign.status],
      asset,
      isVnd,
      hasTotals,
      goalVnd,
      pledgedVnd,
      paidVnd,
      otherInVnd,
      verifiedInflowVnd,
      disbursedVnd,
      explainedOutVnd,
      unexplainedOutVnd,
      unexplainedOutCount,
      disbursementsExplainedPercent,
      refundedVnd,
      refundOwedVnd,
      remainingVnd,
      supportersCount,
      backersCount,
      contributorsCount: supportersCount + backersCount,
      hasImpactReport,
      lastStatementAt,
      lastStatementAtText: lastStatementAt ? formatDate(lastStatementAt) : null,
      endsAt,
      endsAtText: endsAt ? formatDate(endsAt) : null,
      createdAt,
      createdAtText: createdAt ? formatDate(createdAt) : null,
      campaignPath,
      statementPath,
      statementUrl: origin ? `${origin}${statementPath}` : statementPath,
      reportPath,
    })
  }

  // Deterministic ordering: highest verified VND inflow first, then newest created_at, then id ASC.
  entries.sort((a, b) => {
    const aVnd = a.verifiedInflowVnd ?? -1
    const bVnd = b.verifiedInflowVnd ?? -1
    if (bVnd !== aVnd) return bVnd - aVnd
    const aTime = a.createdAt ? Date.parse(a.createdAt) : -1
    const bTime = b.createdAt ? Date.parse(b.createdAt) : -1
    if (bTime !== aTime) return bTime - aTime
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0
  })

  const profilePath = organizerProfileHref(profile.handle)
  const reportPath = organizerReportHref(profile.handle)
  const ledgerCsvPath = organizerLedgerCsvHref(profile.handle)

  return {
    organizer: {
      handle: profile.handle,
      displayName: profile.display_name,
      avatarUrl: profile.avatar_url,
      kind: profile.kind,
      kindLabel: ORGANIZER_KIND_LABELS[profile.kind],
      verificationStatus: profile.verification_status,
      verificationLabel: VERIFICATION_LABELS[profile.verification_status],
      isVerified: profile.verification_status === "verified",
      bio: profile.bio?.trim() ? profile.bio.trim() : null,
      createdAt: profile.created_at,
      createdAtText: formatDate(profile.created_at),
      followerCount: safeNonNegativeInt(followerCount),
    },
    scorecard,
    totals: {
      giveCampaignCount,
      backCampaignCount,
      totalPaidVnd,
      totalOtherInVnd,
      totalVerifiedInflowVnd,
      totalDisbursedVnd,
      totalExplainedOutVnd,
      totalUnexplainedOutVnd,
      totalUnexplainedOutCount,
      campaignsWithUnexplainedOutCount,
      totalRefundedVnd,
      totalRefundOwedVnd,
      totalRemainingVnd,
      totalSupportersCount,
      totalBackersCount,
      totalContributorsCount: totalSupportersCount + totalBackersCount,
      missingTotalsCampaignCount,
    },
    campaigns: entries,
    latestStatementAt,
    latestStatementAtText: latestStatementAt ? formatDateTime(latestStatementAt) : null,
    generatedAtIso,
    generatedAtText,
    limit,
    isTruncated: Boolean(isTruncated),
    caveats: {
      isTruncated: Boolean(isTruncated),
      hasUnexplainedOut: totalUnexplainedOutCount > 0 || totalUnexplainedOutVnd > 0,
      hasExcludedNonVnd: scorecard.excludedNonVndCampaignCount > 0,
      excludedNonVndCount: scorecard.excludedNonVndCampaignCount,
      hasRefundOwed: totalRefundOwedVnd > 0,
      hasMissingTotals: missingTotalsCampaignCount > 0,
    },
    links: {
      profilePath,
      profileUrl: origin ? `${origin}${profilePath}` : profilePath,
      reportPath,
      reportUrl: origin ? `${origin}${reportPath}` : reportPath,
      ledgerCsvPath,
      ledgerCsvUrl: origin ? `${origin}${ledgerCsvPath}` : ledgerCsvPath,
    },
    disclaimer: ORGANIZER_DOSSIER_DISCLAIMER,
    footerNote: ORGANIZER_DOSSIER_FOOTER_NOTE,
  }
}

/**
 * Strict fail-closed pagination over `give.list_organizer_public_campaigns`.
 * Fetches up to `maxCampaigns` rows in `pageSize` chunks (default 100, cap 1,000)
 * plus a 1-row lookahead to determine `isTruncated` accurately, throwing on any error.
 */
async function fetchOrganizerCampaignsPaginatedStrict(
  db: Db,
  handle: string,
  maxCampaigns: number,
  pageSize: number
): Promise<{ rows: OrganizerDossierCampaignRow[]; isTruncated: boolean }> {
  const clampedPageSize = Math.min(Math.max(Math.trunc(pageSize), 1), 100)
  const clampedMax = Math.max(Math.trunc(maxCampaigns), 1)
  const collected: OrganizerDossierCampaignRow[] = []
  let hitCap = false

  for (let offset = 0; offset < clampedMax; offset += clampedPageSize) {
    const batchLimit = Math.min(clampedPageSize, clampedMax - offset)
    const { data, error } = await db.rpc("list_organizer_public_campaigns", {
      p_handle: handle,
      p_limit: batchLimit,
      p_offset: offset,
    })
    if (error) throw error

    const rawPage = (Array.isArray(data) ? data : []) as RawOrganizerCampaignRpcRow[]
    for (const row of rawPage) {
      if (
        !row ||
        typeof row.id !== "string" ||
        !row.id ||
        typeof row.slug !== "string" ||
        !row.slug.trim() ||
        typeof row.title !== "string" ||
        typeof row.status !== "string" ||
        !Object.hasOwn(STATUS_LABELS, row.status)
      ) {
        continue
      }
      collected.push({
        id: row.id,
        slug: row.slug,
        type: row.type === "back" ? "back" : "give",
        title: row.title,
        goal_amount: safeNonNegative(row.goal_amount as number | string | null | undefined),
        ends_at: validIsoTimestamp(row.ends_at),
        status: row.status as CampaignStatus,
        created_at: validIsoTimestamp(row.created_at),
      })
    }

    if (rawPage.length < batchLimit) {
      hitCap = false
      break
    }
    if (offset + rawPage.length >= clampedMax) {
      hitCap = true
      break
    }
  }

  let isTruncated = false
  if (hitCap) {
    const { data: extra, error: extraError } = await db.rpc("list_organizer_public_campaigns", {
      p_handle: handle,
      p_limit: 1,
      p_offset: clampedMax,
    })
    if (extraError) throw extraError
    isTruncated = Array.isArray(extra) && extra.length > 0
  }

  return { rows: collected, isTruncated }
}

/**
 * Strict fail-closed batch lookup over `give.public_campaign_statement_freshness`.
 * Unlike `campaigns.ts#listCampaignStatementFreshness` (which swallows errors for
 * discovery cards), this helper ALWAYS throws on RPC failure so neither the A4
 * dossier nor the CDN-cached CSV ever omits statement dates silently.
 */
export async function fetchCampaignStatementFreshnessStrict(
  db: Db,
  campaignIds: readonly string[]
): Promise<Map<string, string>> {
  const freshness = new Map<string, string>()
  const uniqueIds = [...new Set(campaignIds)]
  if (uniqueIds.length === 0) return freshness

  for (const batch of chunks(chunks(uniqueIds, IDS_PER_REQUEST), CONCURRENT_CHUNKS)) {
    const pages = await Promise.all(
      batch.map(async (chunk) => {
        const { data, error } = await callReadonlyRpc(db, "public_campaign_statement_freshness", {
          p_campaign_ids: chunk,
        })
        if (error) throw error
        return (Array.isArray(data) ? data : []) as { campaign_id?: unknown; last_statement_at?: unknown }[]
      })
    )
    for (const rows of pages) {
      for (const row of rows) {
        const ts = validIsoTimestamp(row.last_statement_at)
        if (typeof row.campaign_id === "string" && row.campaign_id && ts) {
          freshness.set(row.campaign_id, ts)
        }
      }
    }
  }

  return freshness
}

/**
 * Fetches an organizer's complete public transparency portfolio dossier for an
 * already-loaded `PublicOrganizerProfile` using the provided anonymous `dbAs()`
 * client. Fails closed on ANY database/RPC error.
 */
export async function fetchOrganizerDossierForProfileStrict(
  db: Db,
  profile: PublicOrganizerProfile,
  options: FetchOrganizerDossierOptions = {}
): Promise<OrganizerDossierModel> {
  const maxCampaigns = Math.max(1, Math.trunc(options.maxCampaigns ?? ORGANIZER_DOSSIER_CAMPAIGN_LIMIT))
  const pageSize = Math.min(100, Math.max(1, Math.trunc(options.pageSize ?? ORGANIZER_DOSSIER_PAGE_SIZE)))

  const [{ rows: allRows, isTruncated }, followerCount] = await Promise.all([
    fetchOrganizerCampaignsPaginatedStrict(db, profile.handle, maxCampaigns, pageSize),
    getOrganizerFollowerCountByHandle(db, profile.handle),
  ])

  // Filter strictly to public-status campaign IDs before querying totals, impact reports, and freshness.
  const seenPublicIds = new Set<string>()
  const publicRows: OrganizerDossierCampaignRow[] = []
  const publicIds: string[] = []
  for (const row of allRows) {
    if (!isPublicStatus(row.status) || seenPublicIds.has(row.id)) continue
    seenPublicIds.add(row.id)
    publicRows.push(row)
    publicIds.push(row.id)
  }

  const [totalsByCampaignId, publishedImpactReportIds, statementFreshnessByCampaignId] =
    publicIds.length > 0
      ? await Promise.all([
          listMoneyTotals(db, publicIds),
          listPublishedImpactReportCampaignIds(db, publicIds),
          fetchCampaignStatementFreshnessStrict(db, publicIds),
        ])
      : [new Map<string, MoneyTotals>(), new Set<string>(), new Map<string, string>()]

  return buildOrganizerDossier({
    profile,
    campaigns: publicRows,
    totalsByCampaignId,
    publishedImpactReportIds,
    statementFreshnessByCampaignId,
    followerCount,
    isTruncated,
    limit: maxCampaigns,
    origin: options.origin,
    now: options.now,
  })
}

/**
 * Fetches an organizer's complete public transparency portfolio dossier using
 * the provided anonymous `dbAs()` client.
 *
 * - Returns `null` for invalid, reserved, whitespace, or unknown handles (404).
 * - Fails closed: throws on ANY database/RPC error (profile, campaigns,
 *   follower count, money totals, impact reports, or statement freshness) so
 *   callers never cache degraded snapshots or fabricate `0 ₫`.
 */
export async function fetchOrganizerDossierStrict(
  db: Db,
  rawHandle: string,
  options: FetchOrganizerDossierOptions = {}
): Promise<OrganizerDossierModel | null> {
  const validated = validateRawOrganizerHandle(rawHandle)
  if (!validated) return null

  const profile = await getPublicOrganizerProfile(db, validated.normalized)
  if (!profile) return null

  return fetchOrganizerDossierForProfileStrict(db, profile, options)
}

export const ORGANIZER_LEDGER_CSV_HEADERS: readonly string[] = [
  "Mã chiến dịch",
  "Đường dẫn",
  "Tên chiến dịch",
  "Hình thức",
  "Trạng thái",
  "Đơn vị tiền",
  "Mục tiêu (VND)",
  "Cam kết (VND)",
  "Tiền ủng hộ đã vào tài khoản (VND)",
  "Khoản vào không phải ủng hộ (VND)",
  "Tổng tiền vào (VND)",
  "Tổng đã giải ngân (VND)",
  "Đã giải trình (VND)",
  "Chưa giải trình (VND)",
  "Số khoản chưa giải trình",
  "Tỷ lệ giải trình (%)",
  "Đã hoàn trả (VND)",
  "Còn cần hoàn trả (VND)",
  "Số dư còn lại (VND)",
  "Lượt ủng hộ / đồng hành",
  "Báo cáo tổng kết",
  "Sao kê cập nhật gần nhất (ISO)",
  "Ngày kết thúc (ISO)",
  "Ngày tạo (ISO)",
  "Trang chiến dịch",
  "Trang sao kê",
  "Hồ sơ quyết toán",
]

export function organizerLedgerCsvRow(entry: OrganizerDossierCampaignEntry): CsvCell[] {
  return [
    entry.id,
    entry.slug,
    entry.title,
    OPEN_LEDGER_TYPE_LABELS[entry.type],
    entry.statusLabel,
    entry.asset,
    entry.goalVnd,
    entry.pledgedVnd,
    entry.verifiedInflowVnd,
    entry.otherInVnd,
    entry.paidVnd,
    entry.disbursedVnd,
    entry.explainedOutVnd,
    entry.unexplainedOutVnd,
    entry.unexplainedOutCount,
    entry.disbursementsExplainedPercent,
    entry.refundedVnd,
    entry.refundOwedVnd,
    entry.remainingVnd,
    entry.contributorsCount,
    entry.hasImpactReport ? "Có" : "Chưa",
    entry.lastStatementAt ?? "",
    entry.endsAt ?? "",
    entry.createdAt ?? "",
    entry.campaignPath,
    entry.statementPath,
    entry.reportPath,
  ]
}

/** Serializes an organizer's public ledger into a DDE-safe UTF-8 BOM RFC-4180 CSV string. */
export function buildOrganizerLedgerCsv(dossier: OrganizerDossierModel): string {
  return buildCsv([ORGANIZER_LEDGER_CSV_HEADERS, ...dossier.campaigns.map(organizerLedgerCsvRow)])
}
