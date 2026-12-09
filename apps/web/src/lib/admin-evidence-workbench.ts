import type { CampaignStatus, Db } from "./campaigns"
import { buildCsv, csvFilenameSlug, type CsvCell } from "./csv"
import { MODERATION_ROLES, type EvidenceReport, type EvidenceState } from "./evidence-moderation"
import { isUuid } from "./ids"
import {
  EVIDENCE_KINDS,
  evidenceCampaignId,
  evidenceUrl,
  isEvidenceKind,
  parseEvidencePath,
  publicEvidenceUrl,
  type EvidenceKind,
} from "./statement"

/**
 * Admin Disbursement Evidence & Personal Data Protection Moderation Command
 * Center (`/admin/evidence` and `GET /admin/evidence/export`, DOS/Give#456).
 *
 * Security, Decree 13/2023 privacy & fail-closed invariants:
 * - Strictly caller-authenticated `dbAs(session.accessToken)` ONLY (ZERO `dbService()`).
 * - Strict `MODERATION_ROLES` (`moderator`, `admin`) RBAC checked via
 *   `isEvidenceModeratorStrict(db)` BEFORE any evidence/report query; throws on
 *   PostgREST/JWT/DB errors so expired JWTs (`PGRST301`/`PGRST303`) cleanly
 *   redirect to login (page) or return `401` (export) and outages fail closed.
 *   Finance-only staff and regular users receive `404` (never `403`).
 * - Strict fail-closed bounded scans (`maxRows = 5,000`, `pageSize = 1,000`)
 *   with `PGRST103`-safe paging and exact 1-row lookahead (`5,000` vs `5,001`)
 *   for `isTruncated` / `X-Give-Truncated`.
 * - Strict fail-closed chunked enrichment (`IDS_PER_REQUEST = 100`, concurrency `5`)
 *   reading ONLY explicit zero-PII columns from `public_disbursement_evidence`,
 *   `disbursement_evidence`, `evidence_reports`, `evidence_moderation`,
 *   `public_statement`, and `campaigns` (never `reporter_id`, `resolved_by`,
 *   `moderated_by`, `organizer_id`, `review_note`, or raw bank counterparty names).
 * - Safe evidence previews strictly validated via `parseEvidencePath` and served
 *   through `/media/evidence` (for reported, hidden, or previously moderated items
 *   readable by moderators under `disbursement_evidence_moderation_read`) or
 *   `/media/public/evidence` (for unreported, unmoderated active public items
 *   absent from `evidence_under_moderation`), never raw storage URLs or
 *   unvalidated paths.
 * - CSV exports emit strictly compliance metadata (ZERO reporter PII, ZERO
 *   raw reporter free-text comments) using `buildCsv(..., { bom: true })` for
 *   UTF-8 BOM + RFC-4180 + DDE neutralization.
 */

export const ADMIN_EVIDENCE_SCAN_PAGE_SIZE = 1_000
export const ADMIN_EVIDENCE_SCAN_LIMIT = 5_000
export const ADMIN_EVIDENCE_PAGE_SIZE = 25
export const ADMIN_EVIDENCE_MAX_PAGE = 500

const IDS_PER_REQUEST = 100
const CONCURRENT_CHUNKS = 5

/** Explicit public evidence columns (zero PII). */
export const ADMIN_EVIDENCE_PUBLIC_COLUMNS = "id, campaign_id, bank_transaction_id, storage_path, kind, created_at"

/** Explicit disbursement_evidence columns under moderation RLS (zero PII). */
export const ADMIN_EVIDENCE_ROW_COLUMNS = "id, bank_transaction_id, storage_path, kind, created_at"

/** Explicit open report columns (omits `reporter_id` and `resolved_by`). */
export const ADMIN_EVIDENCE_REPORT_COLUMNS = "id, evidence_id, reason, created_at"

/** Explicit moderation state columns (omits `moderated_by`). */
export const ADMIN_EVIDENCE_MODERATION_COLUMNS = "evidence_id, hidden, reason, moderated_at"

/** Explicit public statement transaction columns (zero PII, readable by moderators and admins). */
export const ADMIN_EVIDENCE_TRANSACTION_COLUMNS = "id, campaign_id, asset, amount, booked_at, booked_date_only"

/** Explicit campaign reference columns (omits `organizer_id` and `review_note`). */
export const ADMIN_EVIDENCE_CAMPAIGN_COLUMNS = "id, slug, title, status"

export const EVIDENCE_KIND_FILTERS = ["all", "invoice", "receipt", "photo"] as const
export type EvidenceKindFilter = (typeof EVIDENCE_KIND_FILTERS)[number]

export const EVIDENCE_STATUSES = ["reported", "hidden", "active"] as const
export type EvidenceModerationStatus = (typeof EVIDENCE_STATUSES)[number]

export const EVIDENCE_STATUS_FILTERS = ["all", ...EVIDENCE_STATUSES] as const
export type EvidenceStatusFilter = (typeof EVIDENCE_STATUS_FILTERS)[number]

const KIND_FILTER_SET: ReadonlySet<string> = new Set(EVIDENCE_KIND_FILTERS)
const STATUS_FILTER_SET: ReadonlySet<string> = new Set(EVIDENCE_STATUS_FILTERS)

export const EVIDENCE_KIND_FILTER_LABELS: Readonly<Record<EvidenceKindFilter, string>> = {
  all: "Tất cả loại chứng từ",
  invoice: EVIDENCE_KINDS.invoice,
  receipt: EVIDENCE_KINDS.receipt,
  photo: EVIDENCE_KINDS.photo,
}

export const EVIDENCE_STATUS_LABELS: Readonly<Record<EvidenceModerationStatus, string>> = {
  reported: "Chờ xem xét",
  hidden: "Đang ẩn",
  active: "Đang công khai",
}

export const EVIDENCE_STATUS_FILTER_LABELS: Readonly<Record<EvidenceStatusFilter, string>> = {
  all: "Tất cả",
  reported: "Chờ xem xét",
  hidden: "Đang ẩn",
  active: "Đang công khai",
}

/** Decree 13/2023/NĐ-CP PII redaction checklist for disbursement evidence moderators. */
export const DECREE_13_PII_CHECKLIST = [
  {
    id: "national-id",
    label: "CCCD / CMND / hộ chiếu",
    detail: "Che số định danh cá nhân, ảnh giấy tờ tùy thân và mã QR trên căn cước.",
  },
  {
    id: "phone-contact",
    label: "Số điện thoại cá nhân",
    detail: "Che số điện thoại, email cá nhân của người thụ hưởng hoặc cá nhân nhận tiền.",
  },
  {
    id: "home-address",
    label: "Địa chỉ nhà riêng",
    detail: "Che số nhà, ngõ/thôn chi tiết có thể định danh nơi cư trú của người thụ hưởng.",
  },
  {
    id: "medical-record",
    label: "Hồ sơ bệnh án",
    detail: "Che giấy ra viện, kết quả xét nghiệm, chẩn đoán y khoa gắn tên hoặc mã bệnh nhân.",
  },
] as const

export interface AdminEvidenceFilters {
  kind: EvidenceKindFilter
  status: EvidenceStatusFilter
  campaign: string | null
  page: number
}

export const DEFAULT_ADMIN_EVIDENCE_FILTERS: Readonly<AdminEvidenceFilters> = {
  kind: "all",
  status: "all",
  campaign: null,
  page: 1,
}

export interface PublicEvidenceRow {
  id: string
  campaign_id?: string | null
  bank_transaction_id?: string | null
  storage_path: string
  kind: EvidenceKind | string
  created_at: string
}

export interface RawEvidenceRow {
  id: string
  bank_transaction_id?: string | null
  storage_path: string
  kind: EvidenceKind | string
  created_at: string
}

export interface OpenEvidenceReportRow {
  id: string
  evidence_id: string
  reason: string | null
  created_at: string
}

export interface EvidenceModerationRow extends EvidenceState {
  evidence_id: string
}

export interface EvidenceTransactionRow {
  id: string
  campaign_id?: string | null
  asset?: string | null
  amount?: number | string | null
  booked_at?: string | null
  booked_date_only?: boolean | null
}

export interface EvidenceCampaignRow {
  id: string
  slug: string
  title: string
  status: CampaignStatus
}

export interface AdminEvidenceCampaignOption {
  id: string
  slug: string
  title: string
  status: CampaignStatus
  evidenceCount: number
  reportedCount: number
  hiddenCount: number
}

export interface AdminEvidenceItem {
  evidenceId: string
  bankTransactionId: string | null
  storagePath: string
  /**
   * Safe validated `/media/evidence/...` (under moderation) or
   * `/media/public/evidence/...` (unreported, unmoderated public) URL,
   * or null when `storagePath` fails validation.
   */
  previewUrl: string | null
  kind: EvidenceKind
  status: EvidenceModerationStatus
  uploadedAt: string
  campaignId: string | null
  campaignSlug: string | null
  campaignTitle: string | null
  campaignStatus: CampaignStatus | null
  statementPath: string | null
  transactionBookedAt: string | null
  transactionBookedDateOnly: boolean
  transactionAsset: string | null
  /** Finite non-negative VND amount when `transactionAsset === "VND"`, else null. */
  transactionAmountVnd: number | null
  /** Open reports, oldest first (ZERO reporter identity fields). */
  reports: EvidenceReport[]
  openReportCount: number
  oldestReportAt: string | null
  isHidden: boolean
  moderatedAt: string | null
  moderationReason: string | null
}

export interface AdminEvidenceSummary {
  totalEvidenceCount: number
  reportedEvidenceCount: number
  openReportsCount: number
  hiddenEvidenceCount: number
  activeEvidenceCount: number
  invoiceCount: number
  receiptCount: number
  photoCount: number
}

export interface AdminEvidenceWorkbenchData {
  generatedAt: string
  limit: number
  isTruncated: boolean
  summary: AdminEvidenceSummary
  campaigns: AdminEvidenceCampaignOption[]
  items: AdminEvidenceItem[]
}

export interface AdminEvidencePageSlice {
  rows: AdminEvidenceItem[]
  total: number
  page: number
  pageSize: number
  totalPages: number
  isOutOfRange: boolean
}

export interface ComputeAdminEvidenceInput {
  evidenceRows: readonly (PublicEvidenceRow | RawEvidenceRow)[]
  openReports: readonly OpenEvidenceReportRow[]
  moderationRows: readonly EvidenceModerationRow[]
  transactionsById: ReadonlyMap<string, EvidenceTransactionRow>
  campaignsById: ReadonlyMap<string, EvidenceCampaignRow>
  isTruncated?: boolean
  limit?: number
  now?: Date
}

export interface FetchAdminEvidenceOptions {
  pageSize?: number
  maxRows?: number
  now?: Date
}

// ---------------------------------------------------------------------------
// Parsing, URL builders, validation & pure helpers
// ---------------------------------------------------------------------------

function firstParam(value: string | string[] | undefined): string {
  return (Array.isArray(value) ? value[0] : value)?.trim() ?? ""
}

function parsePositivePage(raw: string): number {
  if (!/^[1-9][0-9]*$/.test(raw)) return 1
  const parsed = Number(raw)
  if (!Number.isSafeInteger(parsed) || parsed < 1) return 1
  return Math.min(parsed, ADMIN_EVIDENCE_MAX_PAGE)
}

/**
 * Parses and strictly allowlists `/admin/evidence` URL query parameters.
 * Invalid or unknown values safely fall back to defaults (`all` / `null` / `1`).
 */
export function parseAdminEvidenceFilters(params: Record<string, string | string[] | undefined>): AdminEvidenceFilters {
  const rawKind = firstParam(params.kind)
  const rawStatus = firstParam(params.status)
  const rawCampaign = firstParam(params.campaign)
  const rawPage = firstParam(params.page)

  return {
    kind: KIND_FILTER_SET.has(rawKind) ? (rawKind as EvidenceKindFilter) : "all",
    status: STATUS_FILTER_SET.has(rawStatus) ? (rawStatus as EvidenceStatusFilter) : "all",
    campaign: isUuid(rawCampaign) ? rawCampaign.toLowerCase() : null,
    page: parsePositivePage(rawPage),
  }
}

/** True when any narrowing filter (`kind`, `status`, or `campaign`) is active. */
export function hasActiveAdminEvidenceFilters(
  filters: Pick<AdminEvidenceFilters, "kind" | "status" | "campaign">
): boolean {
  return filters.kind !== "all" || filters.status !== "all" || filters.campaign !== null
}

export function countActiveAdminEvidenceFilters(
  filters: Pick<AdminEvidenceFilters, "kind" | "status" | "campaign">
): number {
  let count = 0
  if (filters.status !== "all") count += 1
  if (filters.kind !== "all") count += 1
  if (filters.campaign !== null) count += 1
  return count
}

export function adminEvidenceHref(filters: Partial<AdminEvidenceFilters> = {}): string {
  const params = new URLSearchParams()
  if (filters.status && filters.status !== "all") params.set("status", filters.status)
  if (filters.kind && filters.kind !== "all") params.set("kind", filters.kind)
  if (filters.campaign && isUuid(filters.campaign)) params.set("campaign", filters.campaign.toLowerCase())
  if (filters.page && filters.page > 1) params.set("page", String(filters.page))
  const qs = params.toString()
  return qs ? `/admin/evidence?${qs}` : "/admin/evidence"
}

export function adminEvidenceExportHref(
  filters: Partial<Pick<AdminEvidenceFilters, "kind" | "status" | "campaign">> = {}
): string {
  const params = new URLSearchParams()
  if (filters.status && filters.status !== "all") params.set("status", filters.status)
  if (filters.kind && filters.kind !== "all") params.set("kind", filters.kind)
  if (filters.campaign && isUuid(filters.campaign)) params.set("campaign", filters.campaign.toLowerCase())
  const qs = params.toString()
  return qs ? `/admin/evidence/export?${qs}` : "/admin/evidence/export"
}

export function adminEvidenceExportFilename(
  filters: Partial<Pick<AdminEvidenceFilters, "kind" | "status" | "campaign">> = {}
): string {
  const parts = ["give-kiem-duyet-chung-tu"]
  if (filters.status && filters.status !== "all") parts.push(filters.status)
  if (filters.kind && filters.kind !== "all") parts.push(filters.kind)
  if (filters.campaign && isUuid(filters.campaign)) parts.push(filters.campaign.slice(0, 8))
  return `${csvFilenameSlug(parts.join("-"), "give-kiem-duyet-chung-tu")}.csv`
}

/**
 * Validates `storagePath` against `parseEvidencePath` (`disbursements/<uuid>/<uuid>/<uuid>.webp`)
 * and returns the safe internal preview URL:
 * - `/media/evidence/...` when the item is under moderation (reported, hidden, or
 *   previously moderated, matching `disbursement_evidence_moderation_read` RLS).
 * - `/media/public/evidence/...` when `publicRoute` is true (unreported,
 *   unmoderated active public evidence from `give.public_disbursement_evidence`,
 *   which `moderator`-only staff cannot read via `/media/evidence`).
 * Returns `null` for any unvalidated path, traversal attempt, or external URL.
 */
export function safeEvidencePreviewUrl(
  storagePath: string | null | undefined,
  options: { publicRoute?: boolean } = {}
): string | null {
  if (typeof storagePath !== "string" || !storagePath.startsWith("disbursements/")) return null
  const segments = storagePath.slice("disbursements/".length).split("/")
  const validated = parseEvidencePath(segments)
  if (!validated) return null
  return options.publicRoute ? publicEvidenceUrl(validated) : evidenceUrl(validated)
}

function safeTimestamp(iso: string | null | undefined): string | null {
  if (typeof iso !== "string" || !iso.trim()) return null
  const ms = Date.parse(iso)
  return Number.isFinite(ms) ? iso : null
}

function safeNonNegativeAmount(value: number | string | null | undefined): number | null {
  if (value === null || value === undefined || value === "") return null
  const n = typeof value === "number" ? value : Number(value)
  return Number.isFinite(n) && n >= 0 ? n : null
}

function normalizeAsset(asset: string | null | undefined): string | null {
  const trimmed = typeof asset === "string" ? asset.trim().toUpperCase() : ""
  return trimmed || null
}

function chunks<T>(items: readonly T[], size: number): T[][] {
  const out: T[][] = []
  for (let i = 0; i < items.length; i += size) {
    out.push(items.slice(i, i + size))
  }
  return out
}

function compareStrings(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0
}

function timestampMs(iso: string | null): number {
  if (!iso) return 0
  const ms = Date.parse(iso)
  return Number.isFinite(ms) ? ms : 0
}

function statusPriority(status: EvidenceModerationStatus): number {
  if (status === "reported") return 0
  if (status === "hidden") return 1
  return 2
}

// ---------------------------------------------------------------------------
// Pure Aggregation, Filtering & Pagination
// ---------------------------------------------------------------------------

/**
 * Pure, deterministic aggregator for the Admin Evidence Moderation Command Center.
 *
 * Ordering:
 * 1. `reported` items first, oldest open report ASC (SLA urgency).
 * 2. `hidden` items next, most recently hidden DESC.
 * 3. `active` items last, most recently uploaded DESC.
 * Tie-breaker: `evidenceId ASC`.
 */
export function computeAdminEvidenceWorkbench(input: ComputeAdminEvidenceInput): AdminEvidenceWorkbenchData {
  const {
    evidenceRows,
    openReports,
    moderationRows,
    transactionsById,
    campaignsById,
    isTruncated = false,
    limit = ADMIN_EVIDENCE_SCAN_LIMIT,
    now = new Date(),
  } = input

  const generatedAt = now.toISOString()

  const reportsByEvidence = new Map<string, EvidenceReport[]>()
  for (const report of openReports) {
    if (typeof report.id !== "string" || !report.id || typeof report.evidence_id !== "string" || !report.evidence_id) {
      continue
    }
    const list = reportsByEvidence.get(report.evidence_id) ?? []
    list.push({
      id: report.id,
      reason: typeof report.reason === "string" && report.reason.trim() ? report.reason : null,
      created_at: report.created_at,
    })
    reportsByEvidence.set(report.evidence_id, list)
  }
  for (const list of reportsByEvidence.values()) {
    list.sort((a, b) => {
      const diff = timestampMs(a.created_at) - timestampMs(b.created_at)
      return diff !== 0 ? diff : compareStrings(a.id, b.id)
    })
  }

  const stateByEvidence = new Map<string, EvidenceState>()
  for (const mod of moderationRows) {
    if (typeof mod.evidence_id !== "string" || !mod.evidence_id) continue
    stateByEvidence.set(mod.evidence_id, {
      hidden: Boolean(mod.hidden),
      reason: typeof mod.reason === "string" && mod.reason.trim() ? mod.reason : null,
      moderated_at: mod.moderated_at,
    })
  }

  const seenEvidenceIds = new Set<string>()
  const rawItems: AdminEvidenceItem[] = []

  for (const row of evidenceRows) {
    if (typeof row.id !== "string" || !row.id || seenEvidenceIds.has(row.id)) continue
    if (typeof row.storage_path !== "string" || !row.storage_path.trim()) continue
    if (!isEvidenceKind(row.kind)) continue

    seenEvidenceIds.add(row.id)

    const reports = reportsByEvidence.get(row.id) ?? []
    const state = stateByEvidence.get(row.id) ?? null
    const underModeration = reports.length > 0 || state !== null
    const isHidden = state?.hidden === true
    const status: EvidenceModerationStatus = reports.length > 0 ? "reported" : isHidden ? "hidden" : "active"

    const txId = typeof row.bank_transaction_id === "string" && row.bank_transaction_id ? row.bank_transaction_id : null
    const tx = txId ? (transactionsById.get(txId) ?? null) : null

    const rowCampaignId =
      "campaign_id" in row && typeof row.campaign_id === "string" && row.campaign_id ? row.campaign_id : null
    const rawCampaignId = rowCampaignId ?? tx?.campaign_id ?? evidenceCampaignId(row.storage_path)
    const campaignId = rawCampaignId && isUuid(rawCampaignId) ? rawCampaignId.toLowerCase() : null
    const campaign = campaignId
      ? (campaignsById.get(campaignId) ?? campaignsById.get(rawCampaignId ?? "") ?? null)
      : null
    const campaignSlug = campaign && typeof campaign.slug === "string" && campaign.slug.trim() ? campaign.slug : null

    const txAsset = normalizeAsset(tx?.asset)
    const rawTxAmount = safeNonNegativeAmount(tx?.amount)
    const txAmountVnd = txAsset === "VND" ? rawTxAmount : null

    rawItems.push({
      evidenceId: row.id,
      bankTransactionId: txId,
      storagePath: row.storage_path,
      previewUrl: safeEvidencePreviewUrl(row.storage_path, { publicRoute: !underModeration }),
      kind: row.kind,
      status,
      uploadedAt: row.created_at,
      campaignId,
      campaignSlug,
      campaignTitle: campaign?.title ?? null,
      campaignStatus: campaign?.status ?? null,
      statementPath: campaignSlug ? `/campaigns/${encodeURIComponent(campaignSlug)}/statement` : null,
      transactionBookedAt: safeTimestamp(tx?.booked_at),
      transactionBookedDateOnly: Boolean(tx?.booked_date_only),
      transactionAsset: txAsset,
      transactionAmountVnd: txAmountVnd,
      reports,
      openReportCount: reports.length,
      oldestReportAt: reports[0]?.created_at ?? null,
      isHidden,
      moderatedAt: safeTimestamp(state?.moderated_at),
      moderationReason: state?.reason ?? null,
    })
  }

  rawItems.sort((a, b) => {
    const prioDiff = statusPriority(a.status) - statusPriority(b.status)
    if (prioDiff !== 0) return prioDiff

    if (a.status === "reported") {
      const oldestDiff = timestampMs(a.oldestReportAt) - timestampMs(b.oldestReportAt)
      if (oldestDiff !== 0) return oldestDiff
      return compareStrings(a.evidenceId, b.evidenceId)
    }

    if (a.status === "hidden") {
      const modDiff = timestampMs(b.moderatedAt) - timestampMs(a.moderatedAt)
      if (modDiff !== 0) return modDiff
      return compareStrings(a.evidenceId, b.evidenceId)
    }

    const uploadDiff = timestampMs(b.uploadedAt) - timestampMs(a.uploadedAt)
    if (uploadDiff !== 0) return uploadDiff
    return compareStrings(a.evidenceId, b.evidenceId)
  })

  const boundedLimit = Math.max(1, Math.trunc(limit))
  const unionTruncated = rawItems.length > boundedLimit
  const items = unionTruncated ? rawItems.slice(0, boundedLimit) : rawItems

  let reportedEvidenceCount = 0
  let openReportsCount = 0
  let hiddenEvidenceCount = 0
  let activeEvidenceCount = 0
  let invoiceCount = 0
  let receiptCount = 0
  let photoCount = 0

  const campaignOptionsMap = new Map<string, AdminEvidenceCampaignOption>()

  for (const item of items) {
    if (item.status === "reported") reportedEvidenceCount += 1
    else if (item.status === "hidden") hiddenEvidenceCount += 1
    else activeEvidenceCount += 1

    openReportsCount += item.openReportCount

    if (item.kind === "invoice") invoiceCount += 1
    else if (item.kind === "receipt") receiptCount += 1
    else photoCount += 1

    if (item.campaignId && item.campaignSlug && item.campaignTitle && item.campaignStatus) {
      const existing = campaignOptionsMap.get(item.campaignId)
      if (existing) {
        existing.evidenceCount += 1
        if (item.status === "reported") existing.reportedCount += 1
        if (item.status === "hidden") existing.hiddenCount += 1
      } else {
        campaignOptionsMap.set(item.campaignId, {
          id: item.campaignId,
          slug: item.campaignSlug,
          title: item.campaignTitle,
          status: item.campaignStatus,
          evidenceCount: 1,
          reportedCount: item.status === "reported" ? 1 : 0,
          hiddenCount: item.status === "hidden" ? 1 : 0,
        })
      }
    }
  }

  const campaigns = [...campaignOptionsMap.values()].sort((a, b) => {
    if (b.reportedCount !== a.reportedCount) return b.reportedCount - a.reportedCount
    if (b.hiddenCount !== a.hiddenCount) return b.hiddenCount - a.hiddenCount
    const titleDiff = a.title.localeCompare(b.title, "vi")
    return titleDiff !== 0 ? titleDiff : compareStrings(a.id, b.id)
  })

  return {
    generatedAt,
    limit: boundedLimit,
    isTruncated: Boolean(isTruncated) || unionTruncated,
    summary: {
      totalEvidenceCount: items.length,
      reportedEvidenceCount,
      openReportsCount,
      hiddenEvidenceCount,
      activeEvidenceCount,
      invoiceCount,
      receiptCount,
      photoCount,
    },
    campaigns,
    items,
  }
}

/** Filters evidence items by allowlisted `status`, `kind`, and `campaign`. */
export function filterAdminEvidenceItems(
  items: readonly AdminEvidenceItem[],
  filters: Pick<AdminEvidenceFilters, "kind" | "status" | "campaign">
): AdminEvidenceItem[] {
  return items.filter((item) => {
    if (filters.status !== "all" && item.status !== filters.status) return false
    if (filters.kind !== "all" && item.kind !== filters.kind) return false
    if (filters.campaign !== null && item.campaignId !== filters.campaign) return false
    return true
  })
}

/** Deterministic pagination with explicit `isOutOfRange` and exact `totalPages`. */
export function paginateAdminEvidenceItems(
  items: readonly AdminEvidenceItem[],
  page: number,
  pageSize = ADMIN_EVIDENCE_PAGE_SIZE
): AdminEvidencePageSlice {
  const safePageSize = Math.max(1, Math.trunc(pageSize))
  const safePage = Math.max(1, Math.min(ADMIN_EVIDENCE_MAX_PAGE, Math.trunc(page)))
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

// ---------------------------------------------------------------------------
// Strict Fail-Closed Caller-Authenticated Database Loaders (ZERO dbService)
// ---------------------------------------------------------------------------

/**
 * Strictly checks `give.is_admin(p_roles => MODERATION_ROLES)` (`moderator` or
 * `admin`) without swallowing PostgREST / JWT / DB errors. Expired JWTs
 * (`PGRST301`/`PGRST303`) and DB outages throw so callers respond with
 * `401`/login redirect or `503` instead of a misleading `404`.
 */
export async function isEvidenceModeratorStrict(db: Db): Promise<boolean> {
  const { data, error } = await db.rpc("is_admin", { p_roles: [...MODERATION_ROLES] })
  if (error) throw error
  return data === true
}

interface BoundedScanResult<T> {
  rows: T[]
  isTruncated: boolean
}

/**
 * Performs a bounded scan capped at `maxRows` with `PGRST103`-safe paging and
 * exact 1-row lookahead (`maxRows` vs `maxRows + 1`). Fails closed on ANY
 * non-`PGRST103` error.
 */
async function scanBoundedRows<T>(
  fetchRange: (from: number, to: number) => Promise<{ data: unknown; error: { code?: string } | null }>,
  fetchLookahead: (index: number) => Promise<{ data: unknown; error: { code?: string } | null }>,
  pageSize: number,
  maxRows: number
): Promise<BoundedScanResult<T>> {
  const rows: T[] = []
  let hitCap = false

  for (let from = 0; from < maxRows; from += pageSize) {
    const to = Math.min(from + pageSize, maxRows) - 1
    const expected = to - from + 1
    const { data, error } = await fetchRange(from, to)

    if (error?.code === "PGRST103") {
      hitCap = false
      break
    }
    if (error) throw error

    const page = (data ?? []) as T[]
    rows.push(...page)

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
    const { data, error } = await fetchLookahead(maxRows)
    if (error && error.code !== "PGRST103") throw error
    isTruncated = !error && Array.isArray(data) && data.length > 0
  }

  return { rows, isTruncated }
}

async function fetchPublicModerationStatesStrict(
  db: Db,
  evidenceIds: readonly string[]
): Promise<EvidenceModerationRow[]> {
  const uniqueIds = [...new Set(evidenceIds)]
  if (uniqueIds.length === 0) return []
  const result: EvidenceModerationRow[] = []

  for (const batch of chunks(chunks(uniqueIds, IDS_PER_REQUEST), CONCURRENT_CHUNKS)) {
    const pages = await Promise.all(
      batch.map(async (chunk) => {
        const { data, error } = await db
          .from("evidence_moderation")
          .select(ADMIN_EVIDENCE_MODERATION_COLUMNS)
          .in("evidence_id", chunk)
        if (error) throw error
        return (data ?? []) as unknown as EvidenceModerationRow[]
      })
    )
    for (const rows of pages) result.push(...rows)
  }

  return result
}

async function fetchMissingEvidenceRowsStrict(db: Db, ids: readonly string[]): Promise<RawEvidenceRow[]> {
  const uniqueIds = [...new Set(ids)]
  if (uniqueIds.length === 0) return []
  const result: RawEvidenceRow[] = []

  for (const batch of chunks(chunks(uniqueIds, IDS_PER_REQUEST), CONCURRENT_CHUNKS)) {
    const pages = await Promise.all(
      batch.map(async (chunk) => {
        const { data, error } = await db
          .from("disbursement_evidence")
          .select(ADMIN_EVIDENCE_ROW_COLUMNS)
          .in("id", chunk)
        if (error) throw error
        return (data ?? []) as unknown as RawEvidenceRow[]
      })
    )
    for (const rows of pages) result.push(...rows)
  }

  return result
}

async function fetchStatementTransactionsStrict(
  db: Db,
  transactionIds: readonly string[]
): Promise<Map<string, EvidenceTransactionRow>> {
  const byId = new Map<string, EvidenceTransactionRow>()
  const uniqueIds = [...new Set(transactionIds)]
  if (uniqueIds.length === 0) return byId

  for (const batch of chunks(chunks(uniqueIds, IDS_PER_REQUEST), CONCURRENT_CHUNKS)) {
    const pages = await Promise.all(
      batch.map(async (chunk) => {
        const { data, error } = await db
          .from("public_statement")
          .select(ADMIN_EVIDENCE_TRANSACTION_COLUMNS)
          .in("id", chunk)
        if (error) throw error
        return (data ?? []) as unknown as EvidenceTransactionRow[]
      })
    )
    for (const rows of pages) {
      for (const row of rows) {
        if (typeof row.id === "string" && row.id) byId.set(row.id, row)
      }
    }
  }

  return byId
}

async function fetchCampaignRefsStrict(
  db: Db,
  campaignIds: readonly string[]
): Promise<Map<string, EvidenceCampaignRow>> {
  const byId = new Map<string, EvidenceCampaignRow>()
  const uniqueIds = [...new Set(campaignIds)]
  if (uniqueIds.length === 0) return byId

  for (const batch of chunks(chunks(uniqueIds, IDS_PER_REQUEST), CONCURRENT_CHUNKS)) {
    const pages = await Promise.all(
      batch.map(async (chunk) => {
        const { data, error } = await db.from("campaigns").select(ADMIN_EVIDENCE_CAMPAIGN_COLUMNS).in("id", chunk)
        if (error) throw error
        return (data ?? []) as unknown as EvidenceCampaignRow[]
      })
    )
    for (const rows of pages) {
      for (const row of rows) {
        if (typeof row.id === "string" && row.id) {
          byId.set(row.id.toLowerCase(), row)
        }
      }
    }
  }

  return byId
}

/**
 * Fetches all evidence moderation workbench data under the caller's
 * authenticated `dbAs` client. Fails closed on ANY error from any table/view
 * so neither the page nor the CSV export ever fabricates `0` counts or strips
 * open reports / hidden states.
 */
export async function fetchAdminEvidenceWorkbench(
  db: Db,
  options: FetchAdminEvidenceOptions = {}
): Promise<AdminEvidenceWorkbenchData> {
  const pageSize = Math.max(1, Math.trunc(options.pageSize ?? ADMIN_EVIDENCE_SCAN_PAGE_SIZE))
  const maxRows = Math.max(1, Math.trunc(options.maxRows ?? ADMIN_EVIDENCE_SCAN_LIMIT))
  const now = options.now ?? new Date()

  const [publicScan, reportScan, hiddenScan] = await Promise.all([
    scanBoundedRows<PublicEvidenceRow>(
      async (from, to) =>
        db
          .from("public_disbursement_evidence")
          .select(ADMIN_EVIDENCE_PUBLIC_COLUMNS)
          .order("created_at", { ascending: false })
          .order("id", { ascending: true })
          .range(from, to),
      async (idx) =>
        db
          .from("public_disbursement_evidence")
          .select("id")
          .order("created_at", { ascending: false })
          .order("id", { ascending: true })
          .range(idx, idx),
      pageSize,
      maxRows
    ),
    scanBoundedRows<OpenEvidenceReportRow>(
      async (from, to) =>
        db
          .from("evidence_reports")
          .select(ADMIN_EVIDENCE_REPORT_COLUMNS)
          .is("resolution", null)
          .order("created_at", { ascending: true })
          .order("id", { ascending: true })
          .range(from, to),
      async (idx) =>
        db
          .from("evidence_reports")
          .select("id")
          .is("resolution", null)
          .order("created_at", { ascending: true })
          .order("id", { ascending: true })
          .range(idx, idx),
      pageSize,
      maxRows
    ),
    // Filter strictly on `hidden = true` (uses partial index `evidence_moderation_hidden_idx`)
    // so historical `hidden = false` rows can never crowd active hidden items out of the 5,000-row scan.
    scanBoundedRows<EvidenceModerationRow>(
      async (from, to) =>
        db
          .from("evidence_moderation")
          .select(ADMIN_EVIDENCE_MODERATION_COLUMNS)
          .eq("hidden", true)
          .order("moderated_at", { ascending: false })
          .order("evidence_id", { ascending: true })
          .range(from, to),
      async (idx) =>
        db
          .from("evidence_moderation")
          .select("evidence_id")
          .eq("hidden", true)
          .order("moderated_at", { ascending: false })
          .order("evidence_id", { ascending: true })
          .range(idx, idx),
      pageSize,
      maxRows
    ),
  ])

  const publicById = new Map<string, PublicEvidenceRow>()
  for (const row of publicScan.rows) {
    if (typeof row.id === "string" && row.id && !publicById.has(row.id)) {
      publicById.set(row.id, row)
    }
  }

  const missingEvidenceIds: string[] = []
  const seenMissing = new Set<string>()
  for (const report of reportScan.rows) {
    if (report.evidence_id && !publicById.has(report.evidence_id) && !seenMissing.has(report.evidence_id)) {
      seenMissing.add(report.evidence_id)
      missingEvidenceIds.push(report.evidence_id)
    }
  }
  for (const mod of hiddenScan.rows) {
    if (mod.hidden && mod.evidence_id && !publicById.has(mod.evidence_id) && !seenMissing.has(mod.evidence_id)) {
      seenMissing.add(mod.evidence_id)
      missingEvidenceIds.push(mod.evidence_id)
    }
  }

  const [missingEvidenceRows, publicModerationRows] = await Promise.all([
    fetchMissingEvidenceRowsStrict(db, missingEvidenceIds),
    fetchPublicModerationStatesStrict(db, [...publicById.keys()]),
  ])
  const allEvidenceRows: (PublicEvidenceRow | RawEvidenceRow)[] = [...publicScan.rows, ...missingEvidenceRows]
  const moderationRows: EvidenceModerationRow[] = [...publicModerationRows, ...hiddenScan.rows]

  const transactionIds: string[] = []
  const initialCampaignIds: string[] = []
  for (const row of allEvidenceRows) {
    if (typeof row.bank_transaction_id === "string" && row.bank_transaction_id) {
      transactionIds.push(row.bank_transaction_id)
    }
    const rowCampaignId = "campaign_id" in row && typeof row.campaign_id === "string" ? row.campaign_id : null
    const derivedCampaignId = rowCampaignId ?? evidenceCampaignId(row.storage_path)
    if (derivedCampaignId && isUuid(derivedCampaignId)) {
      initialCampaignIds.push(derivedCampaignId.toLowerCase())
    }
  }

  const [transactionsById, campaignsById] = await Promise.all([
    fetchStatementTransactionsStrict(db, transactionIds),
    fetchCampaignRefsStrict(db, initialCampaignIds),
  ])

  // Fetch any campaign ID discovered via public_statement that wasn't in the storage path / public view.
  const extraCampaignIds: string[] = []
  for (const tx of transactionsById.values()) {
    if (typeof tx.campaign_id === "string" && isUuid(tx.campaign_id)) {
      const normalized = tx.campaign_id.toLowerCase()
      if (!campaignsById.has(normalized)) extraCampaignIds.push(normalized)
    }
  }
  if (extraCampaignIds.length > 0) {
    const extraCampaigns = await fetchCampaignRefsStrict(db, extraCampaignIds)
    for (const [id, ref] of extraCampaigns) campaignsById.set(id, ref)
  }

  return computeAdminEvidenceWorkbench({
    evidenceRows: allEvidenceRows,
    openReports: reportScan.rows,
    moderationRows,
    transactionsById,
    campaignsById,
    isTruncated: publicScan.isTruncated || reportScan.isTruncated || hiddenScan.isTruncated,
    limit: maxRows,
    now,
  })
}

// ---------------------------------------------------------------------------
// Zero-PII Decree 13/2023 & Decree 93/2021 Compliance CSV Serializer
// ---------------------------------------------------------------------------

export const ADMIN_EVIDENCE_CSV_HEADERS = [
  "evidence_id",
  "kind",
  "campaign_slug",
  "campaign_title",
  "transaction_booked_at",
  "transaction_amount_vnd",
  "open_report_count",
  "moderation_status",
  "hidden_at",
  "moderation_reason",
] as const

/**
 * Serializes evidence moderation metadata into a UTF-8 BOM, RFC-4180, DDE-safe
 * CSV. Emits strictly compliance metadata — ZERO reporter IDs, ZERO reporter
 * emails, ZERO raw unredacted personal details or reporter free-text comments.
 */
export function buildAdminEvidenceCsv(items: readonly AdminEvidenceItem[]): string {
  const rows: CsvCell[][] = [
    [...ADMIN_EVIDENCE_CSV_HEADERS],
    ...items.map((item): CsvCell[] => [
      item.evidenceId,
      item.kind,
      item.campaignSlug ?? "",
      item.campaignTitle ?? "",
      item.transactionBookedAt ?? "",
      item.transactionAmountVnd,
      item.openReportCount,
      item.status,
      item.isHidden ? (item.moderatedAt ?? "") : "",
      item.moderationReason ?? "",
    ]),
  ]

  return buildCsv(rows, { bom: true, newline: "\r\n" })
}
