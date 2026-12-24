import { isPublicStatus, TYPE_LABELS, type CampaignStatus } from "./campaigns"
import { NON_TAX_INVOICE_DISCLAIMER, VERIFIED_RECEIPT_FOOTER } from "./donation-receipt"
import { formatDate, formatDateTime } from "./format"
import {
  contributionStatusLabel,
  isVerifiedContribution,
  listMyContributionsKeyset,
  MY_CONTRIBUTION_EXPORT_BATCH_SIZE,
  MY_CONTRIBUTION_EXPORT_MAX_ROWS,
  MY_CONTRIBUTION_YEAR_MAX,
  MY_CONTRIBUTION_YEAR_MIN,
  publicCampaignStatementLink,
  selectableContributionYears,
  vnCurrentYear,
  vnYearBounds,
  type MyContributionCursor,
  type MyContributionExportRow,
} from "./my-contributions"
import { withoutReplacedPledges } from "./pledges"
import { SLUG_PATTERN } from "./slug"
import type { Db } from "./campaigns"

/**
 * Printable A4 Annual Personal Giving & Impact Dossier (`/quan-ly/dong-gop/bao-cao`,
 * DOS/Give#432).
 *
 * Security, privacy & money invariants:
 * - Reads strictly through caller-authenticated `dbAs(session.accessToken)` under RLS
 *   via `listMyContributionsKeyset` with explicit `MY_CONTRIBUTION_EXPORT_COLUMNS`
 *   (ZERO `dbService()`, ZERO `*`, ZERO `shipping_address`, ZERO `guest_email`,
 *   ZERO `status_token_hash`).
 * - Confirmed-only honest totals: counts ONLY `donation` with `status === "received"`
 *   and `pledge` with `status === "paid"`, summing strictly `received_amount` (never
 *   `intended_amount`), excluding replaced pledges (`withoutReplacedPledges`), and
 *   bounding strictly inside the Vietnam calendar year (`Asia/Ho_Chi_Minh`, UTC+07:00).
 * - Documents the gross-received vs post-payment refund caveat clearly because
 *   service-role `give.pledge_balances` is intentionally not queried here.
 * - Emits public campaign and statement links ONLY when
 *   `isPublicStatus(campaign.status) && SLUG_PATTERN.test(campaign.slug) && slug.length <= 80`.
 * - Bounded keyset scan capped at `ANNUAL_REPORT_MAX_ROWS` (5,000) with explicit
 *   truncation state rendered in both screen and print views.
 * - Uses `Map` for campaign grouping (`__proto__`-safe).
 */

export const ANNUAL_REPORT_MAX_ROWS = MY_CONTRIBUTION_EXPORT_MAX_ROWS
export const ANNUAL_REPORT_BATCH_SIZE = MY_CONTRIBUTION_EXPORT_BATCH_SIZE

export const FALLBACK_CAMPAIGN_TITLE = "Chiến dịch không còn công khai"

export const GROSS_RECEIVED_REFUND_CAVEAT =
  "Số liệu được cộng dồn theo số tiền thực nhận của các khoản đã xác nhận (Đã ghi nhận hoặc Đã thanh toán) trong tài khoản của bạn. Các lượt đang chờ chuyển khoản, đã hủy, quá hạn, đang chờ hoàn hoặc đã hoàn tiền không được tính vào tổng. Riêng với dự án sáng tạo ở trạng thái Đã thanh toán, nếu có khoản hoàn trả phát sinh sau khi thanh toán (như hoàn phần chuyển dư hoặc điều chỉnh hoàn tiền), báo cáo tổng hợp năm chưa tự động trừ phần hoàn đó — vui lòng kiểm tra chi tiết tại trang cam kết và sao kê công khai của dự án."

export { NON_TAX_INVOICE_DISCLAIMER, VERIFIED_RECEIPT_FOOTER, selectableContributionYears, vnCurrentYear, vnYearBounds }

export type AnnualReportCampaignType = "give" | "back"

export interface AnnualReportScanResult {
  rows: MyContributionExportRow[]
  scannedRows: number
  isTruncated: boolean
  maxRows: number
}

export interface AnnualReportCampaignGroup {
  campaignId: string
  title: string
  type: AnnualReportCampaignType
  typeLabel: string
  isPublic: boolean
  campaignPath: string | null
  statementPath: string | null
  statementUrl: string | null
  confirmedCount: number
  confirmedTotalVnd: number
  sharePercent: number
  firstContributionAt: string
  lastContributionAt: string
}

export interface AnnualReportAppendixEntry {
  id: string
  createdAt: string
  createdAtText: string
  dateText: string
  referenceCode: string
  kind: "donation" | "pledge"
  type: AnnualReportCampaignType
  typeLabel: string
  statusLabel: string
  campaignId: string
  campaignTitle: string
  receivedAmountVnd: number
  isPublicCampaign: boolean
  statementPath: string | null
  statementUrl: string | null
  receiptPath: string | null
  statementVerifyPath: string | null
}

export interface AnnualGivingReportInput {
  year: number
  rows: readonly MyContributionExportRow[]
  isTruncated?: boolean
  maxRows?: number
  scannedRows?: number
  donorName?: string | null
  generatedAt?: Date
  origin?: string
}

export interface AnnualGivingReportModel {
  year: number
  periodLabel: string
  donorDisplayName: string | null
  generatedAtText: string
  totalConfirmedVnd: number
  totalConfirmedCount: number
  uniqueCampaignCount: number
  charityTotalVnd: number
  charityCount: number
  charityCampaignCount: number
  charitySharePercent: number
  backingTotalVnd: number
  backingCount: number
  backingCampaignCount: number
  backingSharePercent: number
  hasRewardBacking: boolean
  campaigns: AnnualReportCampaignGroup[]
  appendix: AnnualReportAppendixEntry[]
  isTruncated: boolean
  maxRows: number
  scannedRows: number
  nonTaxDisclaimer: string
  grossRefundCaveat: string
  footerNote: string
}

function firstParam(value: string | string[] | undefined): string {
  return (Array.isArray(value) ? value[0] : value)?.trim() ?? ""
}

function isValidReportYear(value: number): boolean {
  return Number.isInteger(value) && value >= MY_CONTRIBUTION_YEAR_MIN && value <= MY_CONTRIBUTION_YEAR_MAX
}

function nonNegativeAmount(value: unknown): number {
  const n = typeof value === "number" ? value : Number(value ?? 0)
  return Number.isFinite(n) && n > 0 ? n : 0
}

/**
 * Matches `isDonationCode` (`apps/web/src/server/vietqr/payload.ts`) so receipt
 * and `?q=` verification links are emitted ONLY for codes accepted by
 * `/donations/[code]` and `/quan-ly/ung-ho/[code]` (no 0/O/1/I/L look-alikes).
 */
const SAFE_REFERENCE_CODE_PATTERN = /^GV[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{6,7}$/

function isValidReferenceCode(value: string): boolean {
  return SAFE_REFERENCE_CODE_PATTERN.test(value)
}

function isValidPublicCampaign(
  campaign: { slug: string; status: CampaignStatus } | null | undefined
): campaign is { slug: string; status: CampaignStatus } {
  return (
    Boolean(campaign) &&
    isPublicStatus(campaign!.status) &&
    campaign!.slug.length > 0 &&
    campaign!.slug.length <= 80 &&
    SLUG_PATTERN.test(campaign!.slug)
  )
}

function sharePercent(part: number, total: number): number {
  if (!(part > 0) || !(total > 0)) return 0
  return Math.min(100, Math.round((part / total) * 100))
}

function compareCreatedDesc(a: { created_at: string; id: string }, b: { created_at: string; id: string }): number {
  const ta = Date.parse(a.created_at)
  const tb = Date.parse(b.created_at)
  if (Number.isFinite(ta) && Number.isFinite(tb) && ta !== tb) return tb - ta
  if (a.created_at !== b.created_at) return b.created_at.localeCompare(a.created_at)
  return b.id.localeCompare(a.id)
}

function compareCreatedAsc(a: { created_at: string; id: string }, b: { created_at: string; id: string }): number {
  return -compareCreatedDesc(a, b)
}

/**
 * Parses `?year=YYYY` for `/quan-ly/dong-gop/bao-cao`, defaulting to the current
 * Vietnam calendar year (`Asia/Ho_Chi_Minh`) whenever missing or out of range.
 */
export function parseAnnualReportYear(params: Record<string, string | string[] | undefined>, now = new Date()): number {
  const raw = firstParam(params.year)
  if (/^\d{4}$/.test(raw)) {
    const parsed = Number(raw)
    if (isValidReportYear(parsed)) return parsed
  }
  return Math.min(MY_CONTRIBUTION_YEAR_MAX, Math.max(MY_CONTRIBUTION_YEAR_MIN, vnCurrentYear(now)))
}

/** Builds a canonical `/quan-ly/dong-gop/bao-cao` URL with validated `?year=YYYY`. */
export function annualGivingReportHref(year?: number | null): string {
  if (typeof year === "number" && isValidReportYear(year)) {
    return `/quan-ly/dong-gop/bao-cao?year=${year}`
  }
  return "/quan-ly/dong-gop/bao-cao"
}

/** Human-readable Vietnam-timezone calendar year span. */
export function annualReportPeriodLabel(year: number): string {
  return `01/01/${year} – 31/12/${year} (Giờ Việt Nam, UTC+7)`
}

/**
 * Bounded keyset scan of the caller's own confirmed (`status IN ('received','paid')`)
 * contributions within the given Vietnam calendar year.
 *
 * Uses `listMyContributionsKeyset` with `MY_CONTRIBUTION_EXPORT_COLUMNS` under the
 * caller's RLS JWT (`dbAs(session.accessToken)`), capping at `maxRows` (default 5,000)
 * with exact `isTruncated` lookahead and zero `COUNT(*)`.
 */
export async function fetchAnnualReportRows(
  db: Db,
  userId: string,
  year: number,
  options?: { maxRows?: number; batchSize?: number }
): Promise<AnnualReportScanResult> {
  const maxRows = Math.max(1, Math.min(ANNUAL_REPORT_MAX_ROWS, Math.trunc(options?.maxRows ?? ANNUAL_REPORT_MAX_ROWS)))
  const batchSize = Math.max(
    1,
    Math.min(ANNUAL_REPORT_BATCH_SIZE, Math.trunc(options?.batchSize ?? ANNUAL_REPORT_BATCH_SIZE))
  )

  // Fail closed if the year is outside valid bounds so we never run an unbounded scan.
  if (!vnYearBounds(year)) {
    return { rows: [], scannedRows: 0, isTruncated: false, maxRows }
  }

  const filters = { type: "all" as const, status: "matched" as const, year }
  const collected: MyContributionExportRow[] = []
  const seenIds = new Set<string>()
  let overflowed = false

  const appendBatch = (items: readonly MyContributionExportRow[]): number => {
    let added = 0
    for (const item of items) {
      if (seenIds.has(item.id)) continue
      seenIds.add(item.id)
      added += 1
      if (collected.length < maxRows) {
        collected.push(item)
      } else {
        overflowed = true
      }
    }
    return added
  }

  const firstLimit = Math.min(batchSize, maxRows)
  const firstBatch = await listMyContributionsKeyset(db, userId, filters, null, firstLimit)
  appendBatch(firstBatch.rows)

  let cursor: MyContributionCursor | null = firstBatch.nextCursor
  let hasMore = firstBatch.hasMore
  const maxBatches = Math.ceil(maxRows / batchSize) + 5
  let batches = 1

  while (hasMore && cursor && collected.length < maxRows && batches < maxBatches) {
    const prevCursor = cursor
    const remaining = maxRows - collected.length
    const nextLimit = Math.min(batchSize, remaining)
    const batch = await listMyContributionsKeyset(db, userId, filters, cursor, nextLimit)
    batches += 1
    const added = appendBatch(batch.rows)
    hasMore = batch.hasMore
    cursor = batch.nextCursor
    if (added === 0 || (cursor && cursor.created_at === prevCursor.created_at && cursor.id === prevCursor.id)) {
      break
    }
  }

  return {
    rows: collected,
    scannedRows: collected.length,
    isTruncated: overflowed || hasMore,
    maxRows,
  }
}

interface CampaignAccumulator {
  campaignId: string
  title: string
  type: AnnualReportCampaignType
  isPublic: boolean
  campaignPath: string | null
  statementPath: string | null
  statementUrl: string | null
  confirmedCount: number
  confirmedTotalVnd: number
  firstContributionAt: string
  lastContributionAt: string
}

/**
 * Pure builder for the Annual Personal Giving & Impact Dossier view model.
 *
 * Independently enforces:
 * - Vietnam calendar year `[gte, lt)` bounds (`vnYearBounds(year)`)
 * - Replaced-pledge exclusion (`withoutReplacedPledges`, newest-first)
 * - Confirmed-only filtering (`donation.status === "received"` or `pledge.status === "paid"`)
 * - Honest `received_amount` summation (NEVER `intended_amount`)
 * - `__proto__`-safe `Map` campaign grouping
 * - Strict public statement URL gating (`isPublicStatus && SLUG_PATTERN && slug.length <= 80`)
 * - Chronological (`created_at ASC, id ASC`) confirmed `GV…` appendix ordering
 */
export function buildAnnualGivingReport(input: AnnualGivingReportInput): AnnualGivingReportModel {
  const bounds = vnYearBounds(input.year)
  const startMs = bounds ? Date.parse(bounds.gte) : Number.NaN
  const endMs = bounds ? Date.parse(bounds.lt) : Number.NaN
  const maxRows = Math.max(1, Math.trunc(input.maxRows ?? ANNUAL_REPORT_MAX_ROWS))
  const generatedAt = input.generatedAt ?? new Date()
  const donorNameTrimmed = input.donorName?.trim() ?? ""
  const donorDisplayName = donorNameTrimmed.length > 0 ? donorNameTrimmed : null

  // Deduplicate by row id and sort newest-first so `withoutReplacedPledges` holds
  // even when callers provide unsorted rows.
  const deduped: MyContributionExportRow[] = []
  const seenIds = new Set<string>()
  for (const row of input.rows) {
    if (seenIds.has(row.id)) continue
    seenIds.add(row.id)
    deduped.push(row)
  }
  deduped.sort(compareCreatedDesc)

  const withoutReplaced = withoutReplacedPledges(deduped)

  const verifiedInYear = withoutReplaced.filter((row) => {
    if (!isVerifiedContribution(row)) return false
    if (!Number.isFinite(startMs) || !Number.isFinite(endMs)) return false
    const ts = Date.parse(row.created_at)
    return Number.isFinite(ts) && ts >= startMs && ts < endMs
  })

  // Chronological order (oldest -> newest) for the appendix and deterministic grouping.
  const chronological = verifiedInYear.toSorted(compareCreatedAsc)

  let charityTotalVnd = 0
  let charityCount = 0
  let backingTotalVnd = 0
  let backingCount = 0
  const charityCampaignIds = new Set<string>()
  const backingCampaignIds = new Set<string>()
  const campaignMap = new Map<string, CampaignAccumulator>()
  const appendix: AnnualReportAppendixEntry[] = []

  for (const row of chronological) {
    const amountVnd = nonNegativeAmount(row.received_amount)
    const type: AnnualReportCampaignType = row.kind === "pledge" ? "back" : "give"
    const typeLabel = TYPE_LABELS[type]
    const campaignTitle = row.campaign?.title?.trim() || FALLBACK_CAMPAIGN_TITLE
    const publicCampaign = isValidPublicCampaign(row.campaign)
    const normalizedCode = typeof row.reference_code === "string" ? row.reference_code.trim() : ""
    const validCode = isValidReferenceCode(normalizedCode)
    const campaignPath = publicCampaign ? `/chien-dich/${row.campaign!.slug}` : null
    const statementPath = publicCampaign ? publicCampaignStatementLink(row.campaign) || null : null
    const statementUrl = publicCampaign ? publicCampaignStatementLink(row.campaign, input.origin) || null : null
    const receiptPath = validCode
      ? row.kind === "pledge"
        ? `/quan-ly/ung-ho/${encodeURIComponent(normalizedCode)}`
        : `/donations/${encodeURIComponent(normalizedCode)}`
      : null
    const statementVerifyPath =
      publicCampaign && validCode ? publicCampaignStatementLink(row.campaign, undefined, normalizedCode) || null : null

    if (type === "back") {
      backingTotalVnd += amountVnd
      backingCount += 1
      backingCampaignIds.add(row.campaign_id)
    } else {
      charityTotalVnd += amountVnd
      charityCount += 1
      charityCampaignIds.add(row.campaign_id)
    }

    const existing = campaignMap.get(row.campaign_id)
    if (existing) {
      existing.confirmedCount += 1
      existing.confirmedTotalVnd += amountVnd
      existing.lastContributionAt = row.created_at
      if (existing.title === FALLBACK_CAMPAIGN_TITLE && campaignTitle !== FALLBACK_CAMPAIGN_TITLE) {
        existing.title = campaignTitle
      }
      if (!existing.isPublic && publicCampaign) {
        existing.isPublic = true
        existing.campaignPath = campaignPath
        existing.statementPath = statementPath
        existing.statementUrl = statementUrl
      }
    } else {
      campaignMap.set(row.campaign_id, {
        campaignId: row.campaign_id,
        title: campaignTitle,
        type,
        isPublic: publicCampaign,
        campaignPath,
        statementPath,
        statementUrl,
        confirmedCount: 1,
        confirmedTotalVnd: amountVnd,
        firstContributionAt: row.created_at,
        lastContributionAt: row.created_at,
      })
    }

    appendix.push({
      id: row.id,
      createdAt: row.created_at,
      createdAtText: formatDateTime(row.created_at),
      dateText: formatDate(row.created_at),
      referenceCode: row.reference_code,
      kind: row.kind,
      type,
      typeLabel,
      statusLabel: contributionStatusLabel(row),
      campaignId: row.campaign_id,
      campaignTitle,
      receivedAmountVnd: amountVnd,
      isPublicCampaign: publicCampaign,
      statementPath,
      statementUrl,
      receiptPath,
      statementVerifyPath,
    })
  }

  const totalConfirmedVnd = charityTotalVnd + backingTotalVnd
  const totalConfirmedCount = charityCount + backingCount

  const campaigns: AnnualReportCampaignGroup[] = [...campaignMap.values()]
    .map((group) => ({
      campaignId: group.campaignId,
      title: group.title,
      type: group.type,
      typeLabel: TYPE_LABELS[group.type],
      isPublic: group.isPublic,
      campaignPath: group.campaignPath,
      statementPath: group.statementPath,
      statementUrl: group.statementUrl,
      confirmedCount: group.confirmedCount,
      confirmedTotalVnd: group.confirmedTotalVnd,
      sharePercent: sharePercent(group.confirmedTotalVnd, totalConfirmedVnd),
      firstContributionAt: group.firstContributionAt,
      lastContributionAt: group.lastContributionAt,
    }))
    .sort((a, b) => {
      if (b.confirmedTotalVnd !== a.confirmedTotalVnd) return b.confirmedTotalVnd - a.confirmedTotalVnd
      const lastDiff = Date.parse(b.lastContributionAt) - Date.parse(a.lastContributionAt)
      if (Number.isFinite(lastDiff) && lastDiff !== 0) return lastDiff
      return a.campaignId.localeCompare(b.campaignId)
    })

  return {
    year: input.year,
    periodLabel: annualReportPeriodLabel(input.year),
    donorDisplayName,
    generatedAtText: formatDateTime(generatedAt.toISOString()),
    totalConfirmedVnd,
    totalConfirmedCount,
    uniqueCampaignCount: campaigns.length,
    charityTotalVnd,
    charityCount,
    charityCampaignCount: charityCampaignIds.size,
    charitySharePercent: sharePercent(charityTotalVnd, totalConfirmedVnd),
    backingTotalVnd,
    backingCount,
    backingCampaignCount: backingCampaignIds.size,
    backingSharePercent: sharePercent(backingTotalVnd, totalConfirmedVnd),
    hasRewardBacking: backingCount > 0,
    campaigns,
    appendix,
    isTruncated: Boolean(input.isTruncated),
    maxRows,
    scannedRows: input.scannedRows ?? input.rows.length,
    nonTaxDisclaimer: NON_TAX_INVOICE_DISCLAIMER,
    grossRefundCaveat: GROSS_RECEIVED_REFUND_CAVEAT,
    footerNote: VERIFIED_RECEIPT_FOOTER,
  }
}
