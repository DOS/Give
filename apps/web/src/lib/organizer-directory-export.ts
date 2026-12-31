import { PUBLIC_STATUSES, VERIFICATION_LABELS, type CampaignStatus } from "./campaigns"
import { buildCsv, type CsvCell } from "./csv"
import {
  ORGANIZER_DIRECTORY_CAMPAIGN_LIMIT,
  type OrganizerDirectoryEntry,
  type OrganizerDirectorySnapshot,
} from "./organizer-directory"
import { sanitizeOrganizerEmbedDisplayName, sanitizeOrganizerEmbedHandle } from "./organizer-directory-embed"
import { organizerProfileHref } from "./organizer-handle"
import { ORGANIZER_KIND_LABELS } from "./organizer-profile"

/**
 * Pure open-data JSON & CSV builders for `/to-chuc/organizers.json` and
 * `/to-chuc/export` (Give v120C, DOS/Give#1602).
 *
 * Security, privacy, and money invariants:
 * - Zero DB calls, zero `dbService()`, zero cookies, zero AI spend.
 * - Explicitly maps only public aggregate fields from `OrganizerDirectorySnapshot`
 *   (zero `organizer_id`, `user_id`, `legal_name`, `phone`, `email`, or bank numbers).
 * - Defensively re-checks `sanitizeOrganizerEmbedHandle()` and
 *   `sanitizeOrganizerEmbedDisplayName()` so invalid or reserved handles can
 *   never leak into machine-readable exports.
 * - Matches `organizer-directory.ts` money semantics: VND-only sums, floored
 *   explained percentage capped at `99%` whenever `totalUnexplainedOutCount > 0`,
 *   and `null` when `totalDisbursedVnd === 0`.
 * - DDE-safe UTF-8 BOM RFC-4180 CSV via `buildCsv()` from `./csv`.
 */

export const ORGANIZER_DIRECTORY_EXPORT_SCHEMA_VERSION = "1.0"
export const ORGANIZER_DIRECTORY_EXPORT_CACHE_CONTROL = "public, s-maxage=300, stale-while-revalidate=600"
export const ORGANIZER_DIRECTORY_EXPORT_LIMIT = ORGANIZER_DIRECTORY_CAMPAIGN_LIMIT

const VIETNAM_OFFSET_MS = 7 * 60 * 60 * 1000
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/

export interface OrganizerDirectoryJsonSummary {
  organizer_count: number
  verified_organizer_count: number
  organization_count: number
  individual_count: number
  live_organizer_count: number
  total_public_campaign_count: number
  total_live_campaign_count: number
  total_verified_raised_vnd: number
  total_disbursed_vnd: number
  total_explained_out_vnd: number
  total_unexplained_out_count: number
  disbursements_explained_percent: number | null
  total_published_impact_report_count: number
  total_contributors_count: number
  excluded_non_vnd_campaign_count: number
}

export interface OrganizerDirectoryJsonEntry {
  handle: string
  display_name: string
  profile_path: string
  kind: OrganizerDirectoryEntry["kind"]
  verification_status: OrganizerDirectoryEntry["verificationStatus"]
  public_campaign_count: number
  live_campaign_count: number
  completed_campaign_count: number
  give_campaign_count: number
  back_campaign_count: number
  total_verified_raised_vnd: number
  total_disbursed_vnd: number
  total_explained_out_vnd: number
  total_unexplained_out_count: number
  disbursements_explained_percent: number | null
  published_impact_report_count: number
  total_contributors_count: number
  excluded_non_vnd_campaign_count: number
}

export interface OrganizerDirectoryJsonPayload {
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
  scanned_campaign_count: number
  excluded_non_vnd_campaign_count: number
  truncated: boolean
  summary: OrganizerDirectoryJsonSummary
  organizers: OrganizerDirectoryJsonEntry[]
}

export interface BuildOrganizerDirectoryJsonOptions {
  generatedAt?: string | Date
}

function safeNonNegative(value: number): number {
  return Number.isFinite(value) && value > 0 ? value : 0
}

function safeNonNegativeInt(value: number): number {
  return Math.trunc(safeNonNegative(value))
}

function normalizeGeneratedAt(generatedAt?: string | Date): string {
  if (generatedAt instanceof Date && Number.isFinite(generatedAt.getTime())) {
    return generatedAt.toISOString()
  }
  if (typeof generatedAt === "string") {
    const parsed = Date.parse(generatedAt)
    if (Number.isFinite(parsed)) {
      return new Date(parsed).toISOString()
    }
  }
  return new Date().toISOString()
}

/**
 * Resolves the canonical ISO `generated_at` timestamp shared by JSON exports
 * and CSV filename derivation so both formats report the same snapshot time.
 */
export function resolveOrganizerDirectoryGeneratedAt(
  snapshot: Pick<OrganizerDirectorySnapshot, "generatedAt">,
  options: BuildOrganizerDirectoryJsonOptions = {}
): string {
  return normalizeGeneratedAt(options.generatedAt ?? snapshot.generatedAt)
}

function computeDisbursementsExplainedPercent(
  disbursedVnd: number,
  explainedOutVnd: number,
  unexplainedOutCount: number
): number | null {
  if (!(disbursedVnd > 0)) return null
  if (explainedOutVnd >= disbursedVnd && unexplainedOutCount === 0) return 100
  const raw = Math.floor((explainedOutVnd * 100) / disbursedVnd)
  return Math.min(99, Math.max(0, raw))
}

function normalizeEntryPercent(entry: OrganizerDirectoryEntry): number | null {
  const disbursed = safeNonNegative(entry.totalDisbursedVnd)
  const explained = Math.min(disbursed, safeNonNegative(entry.totalExplainedOutVnd))
  const unexplainedCount = safeNonNegativeInt(entry.totalUnexplainedOutCount)
  return computeDisbursementsExplainedPercent(disbursed, explained, unexplainedCount)
}

function sanitizeExportOrganizers(organizers: readonly OrganizerDirectoryEntry[]): OrganizerDirectoryEntry[] {
  const result: OrganizerDirectoryEntry[] = []
  for (const entry of organizers) {
    const safeHandle = sanitizeOrganizerEmbedHandle(entry.handle)
    if (!safeHandle) continue
    result.push({
      ...entry,
      handle: safeHandle,
      displayName: sanitizeOrganizerEmbedDisplayName(entry.displayName, {
        isVerified: entry.verificationStatus === "verified",
      }),
    })
  }
  return result
}

/** Formats an ISO timestamp or Date as `YYYY-MM-DD` in Vietnam time (UTC+7). */
export function formatVietnamIsoDate(isoOrDate: string | Date): string {
  const ms = isoOrDate instanceof Date ? isoOrDate.getTime() : Date.parse(isoOrDate)
  const safeMs = Number.isFinite(ms) ? ms : Date.now()
  const formatted = new Date(safeMs + VIETNAM_OFFSET_MS).toISOString().slice(0, 10)
  return ISO_DATE_RE.test(formatted) ? formatted : "1970-01-01"
}

export function organizerDirectoryCsvFilename(generatedAt: string | Date): string {
  return `give-nguoi-to-chuc-${formatVietnamIsoDate(generatedAt)}.csv`
}

export const ORGANIZER_DIRECTORY_CSV_HEADERS: readonly string[] = [
  "Handle",
  "Tên hiển thị",
  "Hồ sơ công khai",
  "Loại",
  "Trạng thái xác minh",
  "Tổng chiến dịch công khai",
  "Chiến dịch đang gây quỹ",
  "Chiến dịch đã hoàn thành",
  "Chiến dịch từ thiện (Give)",
  "Dự án sáng tạo (Back)",
  "Tiền đã nhận qua sao kê (VND)",
  "Tổng đã chi (VND)",
  "Đã giải trình (VND)",
  "Số khoản chưa giải trình",
  "Tỷ lệ giải trình (%)",
  "Báo cáo tổng kết",
  "Lượt ủng hộ / đồng hành",
  "Chiến dịch không phải VND",
]

export function organizerDirectoryCsvRow(entry: OrganizerDirectoryEntry): CsvCell[] {
  const disbursed = safeNonNegative(entry.totalDisbursedVnd)
  const explained = Math.min(disbursed, safeNonNegative(entry.totalExplainedOutVnd))
  const unexplainedCount = safeNonNegativeInt(entry.totalUnexplainedOutCount)
  const explainedPercent = computeDisbursementsExplainedPercent(disbursed, explained, unexplainedCount)

  return [
    entry.handle,
    entry.displayName,
    organizerProfileHref(entry.handle),
    ORGANIZER_KIND_LABELS[entry.kind],
    VERIFICATION_LABELS[entry.verificationStatus],
    safeNonNegativeInt(entry.publicCampaignCount),
    safeNonNegativeInt(entry.liveCampaignCount),
    safeNonNegativeInt(entry.completedCampaignCount),
    safeNonNegativeInt(entry.giveCampaignCount),
    safeNonNegativeInt(entry.backCampaignCount),
    safeNonNegative(entry.totalVerifiedRaisedVnd),
    disbursed,
    explained,
    unexplainedCount,
    explainedPercent,
    safeNonNegativeInt(entry.publishedImpactReportCount),
    safeNonNegativeInt(entry.totalContributorsCount),
    safeNonNegativeInt(entry.excludedNonVndCampaignCount),
  ]
}

/**
 * Serializes the public organizer directory snapshot into a DDE-safe UTF-8 BOM RFC-4180 CSV string.
 * Note: CSV rows carry no timestamp column; pair with
 * `organizerDirectoryCsvFilename(resolveOrganizerDirectoryGeneratedAt(snapshot, options))`
 * so the HTTP filename matches JSON `generated_at`.
 */
export function buildOrganizerDirectoryCsv(snapshot: OrganizerDirectorySnapshot): string {
  const entries = sanitizeExportOrganizers(snapshot.organizers)
  return buildCsv([ORGANIZER_DIRECTORY_CSV_HEADERS, ...entries.map(organizerDirectoryCsvRow)])
}

/** Serializes the public organizer directory snapshot into the schema 1.0 JSON payload. */
export function buildOrganizerDirectoryJsonPayload(
  snapshot: OrganizerDirectorySnapshot,
  options: BuildOrganizerDirectoryJsonOptions = {}
): OrganizerDirectoryJsonPayload {
  const entries = sanitizeExportOrganizers(snapshot.organizers)
  const excludedNonVndCampaignCount = safeNonNegativeInt(snapshot.excludedNonVndCampaignCount)

  let verifiedOrganizerCount = 0
  let organizationCount = 0
  let individualCount = 0
  let liveOrganizerCount = 0
  let totalPublicCampaignCount = 0
  let totalLiveCampaignCount = 0
  let totalVerifiedRaisedVnd = 0
  let totalDisbursedVnd = 0
  let totalExplainedOutVnd = 0
  let totalUnexplainedOutCount = 0
  let totalPublishedImpactReportCount = 0
  let totalContributorsCount = 0

  const organizers: OrganizerDirectoryJsonEntry[] = entries.map((entry) => {
    const publicCampaignCount = safeNonNegativeInt(entry.publicCampaignCount)
    const liveCampaignCount = safeNonNegativeInt(entry.liveCampaignCount)
    const completedCampaignCount = safeNonNegativeInt(entry.completedCampaignCount)
    const giveCampaignCount = safeNonNegativeInt(entry.giveCampaignCount)
    const backCampaignCount = safeNonNegativeInt(entry.backCampaignCount)
    const verifiedRaised = safeNonNegative(entry.totalVerifiedRaisedVnd)
    const disbursed = safeNonNegative(entry.totalDisbursedVnd)
    const explained = Math.min(disbursed, safeNonNegative(entry.totalExplainedOutVnd))
    const unexplainedCount = safeNonNegativeInt(entry.totalUnexplainedOutCount)
    const publishedImpactReportCount = safeNonNegativeInt(entry.publishedImpactReportCount)
    const totalContributors = safeNonNegativeInt(entry.totalContributorsCount)
    const entryExcludedNonVnd = safeNonNegativeInt(entry.excludedNonVndCampaignCount)
    const explainedPercent = normalizeEntryPercent(entry)

    if (entry.verificationStatus === "verified") verifiedOrganizerCount += 1
    if (entry.kind === "organization") {
      organizationCount += 1
    } else {
      individualCount += 1
    }
    if (liveCampaignCount > 0) liveOrganizerCount += 1

    totalPublicCampaignCount += publicCampaignCount
    totalLiveCampaignCount += liveCampaignCount
    totalVerifiedRaisedVnd += verifiedRaised
    totalDisbursedVnd += disbursed
    totalExplainedOutVnd += explained
    totalUnexplainedOutCount += unexplainedCount
    totalPublishedImpactReportCount += publishedImpactReportCount
    totalContributorsCount += totalContributors

    return {
      handle: entry.handle,
      display_name: entry.displayName,
      profile_path: organizerProfileHref(entry.handle),
      kind: entry.kind,
      verification_status: entry.verificationStatus,
      public_campaign_count: publicCampaignCount,
      live_campaign_count: liveCampaignCount,
      completed_campaign_count: completedCampaignCount,
      give_campaign_count: giveCampaignCount,
      back_campaign_count: backCampaignCount,
      total_verified_raised_vnd: verifiedRaised,
      total_disbursed_vnd: disbursed,
      total_explained_out_vnd: explained,
      total_unexplained_out_count: unexplainedCount,
      disbursements_explained_percent: explainedPercent,
      published_impact_report_count: publishedImpactReportCount,
      total_contributors_count: totalContributors,
      excluded_non_vnd_campaign_count: entryExcludedNonVnd,
    }
  })

  return {
    schema_version: ORGANIZER_DIRECTORY_EXPORT_SCHEMA_VERSION,
    generated_at: resolveOrganizerDirectoryGeneratedAt(snapshot, options),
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
    limit: ORGANIZER_DIRECTORY_EXPORT_LIMIT,
    scanned_campaign_count: safeNonNegativeInt(snapshot.scannedCampaignCount),
    excluded_non_vnd_campaign_count: excludedNonVndCampaignCount,
    truncated: Boolean(snapshot.isTruncated),
    summary: {
      organizer_count: organizers.length,
      verified_organizer_count: verifiedOrganizerCount,
      organization_count: organizationCount,
      individual_count: individualCount,
      live_organizer_count: liveOrganizerCount,
      total_public_campaign_count: totalPublicCampaignCount,
      total_live_campaign_count: totalLiveCampaignCount,
      total_verified_raised_vnd: totalVerifiedRaisedVnd,
      total_disbursed_vnd: totalDisbursedVnd,
      total_explained_out_vnd: totalExplainedOutVnd,
      total_unexplained_out_count: totalUnexplainedOutCount,
      disbursements_explained_percent: computeDisbursementsExplainedPercent(
        totalDisbursedVnd,
        totalExplainedOutVnd,
        totalUnexplainedOutCount
      ),
      total_published_impact_report_count: totalPublishedImpactReportCount,
      total_contributors_count: totalContributorsCount,
      excluded_non_vnd_campaign_count: excludedNonVndCampaignCount,
    },
    organizers,
  }
}
