import {
  isPublicStatus,
  PUBLIC_STATUSES,
  STATUS_LABELS,
  type CampaignStatus,
  type CampaignType,
  type Db,
  type OrganizerKind,
  type PublicOrganizer,
  type VerificationStatus,
} from "./campaigns"
import { buildCsv, csvFilenameSlug, type CsvCell } from "./csv"
import { MODERATION_ROLES } from "./evidence-moderation"
import { isNavigableOrganizerHandle } from "./organizer-handle"
import { FINANCE_ROLES } from "./receiving-accounts"
import { callReadonlyRpc } from "./rpc-retry"

/**
 * Admin Finance Decree 93/2021 Compliance & Financial Risk Radar
 * (`/admin/compliance` and `GET /admin/compliance/export`, DOS/Give#445).
 *
 * Security, privacy & money invariants:
 * - Strictly caller-authenticated `dbAs(session.accessToken)` ONLY (ZERO `dbService()`).
 * - Strict `FINANCE_ROLES` (`finance`, `admin`) RBAC checked via
 *   `isFinanceStaffStrict(db)` BEFORE any campaign/ledger query; throws on
 *   PostgREST/JWT/DB errors so expired JWTs (`PGRST301`/`PGRST303`) cleanly
 *   redirect to login (page) or return `401` (export) and outages fail closed.
 * - Strict fail-closed local chunked helpers (`IDS_PER_REQUEST = 100`,
 *   concurrency `5`) that THROW on ANY error from `public_campaigns`,
 *   `managed_campaigns`, `public_campaign_statement_freshness`,
 *   `campaign_impact_reports`, or `public_campaign_organizers` — NEVER
 *   swallowing RPC errors into empty maps or fabricating `0` risk counts.
 * - Strictly zero-PII: explicit column lists omit `organizer_id`, `review_note`,
 *   `payments_stopped_note`, `legal_name`, `phone`, `email`, raw bank accounts,
 *   and donor details. Only public organizer `display_name`, validated `handle`,
 *   `kind`, `verification_status`, and campaign ledger risk aggregates are read.
 * - Honest VND-only sums: non-VND campaigns are excluded from VND totals
 *   (carrying `null` in `*_vnd` fields) and disclosed separately via
 *   `excludedNonVndCampaignCount`.
 * - Bounded public campaign scan capped at `5,000` rows with `id ASC` ordering,
 *   `PGRST103`-safe paging, and exact 1-row lookahead `isTruncated` detection.
 */

export const ADMIN_COMPLIANCE_SCAN_PAGE_SIZE = 1_000
export const ADMIN_COMPLIANCE_SCAN_LIMIT = 5_000
export const ADMIN_COMPLIANCE_PAGE_SIZE = 50
export const ADMIN_COMPLIANCE_MAX_PAGE = 500
export const STALE_STATEMENT_DAYS = 30

const IDS_PER_REQUEST = 100
const CONCURRENT_CHUNKS = 5
const DAY_MS = 86_400_000

/** Explicit public ledger columns (zero PII). */
export const ADMIN_COMPLIANCE_PUBLIC_COLUMNS =
  "id, type, status, asset, goal_amount, pledged_amount, paid_amount, other_in_amount, " +
  "disbursed_amount, unexplained_out_amount, unexplained_out_count, " +
  "refunded_amount, refund_owed_amount, supporters_count, backers_count"

/** Explicit managed campaign metadata columns (omits `organizer_id`, `review_note`, `payments_stopped_note`). */
export const ADMIN_COMPLIANCE_MANAGED_COLUMNS =
  "id, slug, title, type, status, ends_at, outcome_at, payments_stopped_at, created_at"

export const COMPLIANCE_RISK_CODES = [
  "unexplained_out",
  "refund_owed",
  "payments_stopped",
  "stale_statement",
  "missing_impact_report",
] as const
export type ComplianceRiskCode = (typeof COMPLIANCE_RISK_CODES)[number]

export type ComplianceRiskLevel = "high" | "medium" | "clean"
export type StatementFreshnessStatus = "fresh" | "stale" | "never"

export const COMPLIANCE_RISK_FILTERS = [
  "all",
  "at_risk",
  "unexplained_out",
  "refund_owed",
  "payments_stopped",
  "stale_statement",
  "missing_impact_report",
  "clean",
] as const
export type ComplianceRiskFilter = (typeof COMPLIANCE_RISK_FILTERS)[number]

export const COMPLIANCE_TYPE_FILTERS = ["all", "give", "back"] as const
export type ComplianceTypeFilter = (typeof COMPLIANCE_TYPE_FILTERS)[number]

export const COMPLIANCE_STATUS_FILTERS = ["all", "live", "settling", "succeeded", "failed", "closed"] as const
export type ComplianceStatusFilter = (typeof COMPLIANCE_STATUS_FILTERS)[number]

export const COMPLIANCE_SORTS = ["risk", "unexplained", "refund_owed", "stale", "inflow"] as const
export type ComplianceSort = (typeof COMPLIANCE_SORTS)[number]

const RISK_FILTER_SET: ReadonlySet<string> = new Set(COMPLIANCE_RISK_FILTERS)
const TYPE_FILTER_SET: ReadonlySet<string> = new Set(COMPLIANCE_TYPE_FILTERS)
const STATUS_FILTER_SET: ReadonlySet<string> = new Set(COMPLIANCE_STATUS_FILTERS)
const SORT_SET: ReadonlySet<string> = new Set(COMPLIANCE_SORTS)

export const COMPLIANCE_RISK_LABELS: Readonly<Record<ComplianceRiskCode, string>> = {
  unexplained_out: "Tiền ra chưa giải trình",
  refund_owed: "Còn nợ hoàn tiền",
  payments_stopped: "Tạm dừng thanh toán",
  stale_statement: "Sao kê >30 ngày / chưa tải",
  missing_impact_report: "Thiếu báo cáo tổng kết",
}

export const COMPLIANCE_RISK_FILTER_LABELS: Readonly<Record<ComplianceRiskFilter, string>> = {
  all: "Tất cả",
  at_risk: "Có cảnh báo",
  unexplained_out: "Tiền ra chưa giải trình",
  refund_owed: "Còn nợ hoàn tiền",
  payments_stopped: "Tạm dừng thanh toán",
  stale_statement: "Sao kê quá hạn / chưa tải",
  missing_impact_report: "Thiếu báo cáo tổng kết",
  clean: "Đạt chuẩn",
}

export const COMPLIANCE_RISK_LEVEL_LABELS: Readonly<Record<ComplianceRiskLevel, string>> = {
  high: "Rủi ro cao",
  medium: "Cần bổ sung",
  clean: "Đạt chuẩn",
}

export const COMPLIANCE_TYPE_LABELS: Readonly<Record<ComplianceTypeFilter, string>> = {
  all: "Tất cả loại",
  give: "Từ thiện (Give)",
  back: "Dự án sáng tạo (Back)",
}

export const COMPLIANCE_STATUS_LABELS: Readonly<Record<ComplianceStatusFilter, string>> = {
  all: "Tất cả trạng thái",
  live: STATUS_LABELS.live,
  settling: STATUS_LABELS.settling,
  succeeded: STATUS_LABELS.succeeded,
  failed: STATUS_LABELS.failed,
  closed: STATUS_LABELS.closed,
}

export const COMPLIANCE_SORT_LABELS: Readonly<Record<ComplianceSort, string>> = {
  risk: "Mức rủi ro cao nhất",
  unexplained: "Tiền ra chưa giải trình lớn nhất",
  refund_owed: "Hoàn tiền còn nợ lớn nhất",
  stale: "Sao kê cũ nhất / chưa tải trước",
  inflow: "Tiền vào xác minh lớn nhất",
}

export const STATEMENT_FRESHNESS_LABELS: Readonly<Record<StatementFreshnessStatus, string>> = {
  fresh: "Trong hạn 30 ngày",
  stale: "Quá hạn >30 ngày",
  never: "Chưa tải sao kê",
}

const RISK_WEIGHTS: Readonly<Record<ComplianceRiskCode, number>> = {
  unexplained_out: 40,
  refund_owed: 35,
  payments_stopped: 30,
  stale_statement: 15,
  missing_impact_report: 15,
}

export interface AdminComplianceFilters {
  risk: ComplianceRiskFilter
  type: ComplianceTypeFilter
  status: ComplianceStatusFilter
  sort: ComplianceSort
  page: number
}

export const DEFAULT_ADMIN_COMPLIANCE_FILTERS: Readonly<AdminComplianceFilters> = {
  risk: "all",
  type: "all",
  status: "all",
  sort: "risk",
  page: 1,
}

export interface PublicCampaignComplianceRow {
  id: string
  type: CampaignType
  status: CampaignStatus
  asset?: string | null
  goal_amount?: number | string | null
  pledged_amount?: number | string | null
  paid_amount?: number | string | null
  other_in_amount?: number | string | null
  disbursed_amount?: number | string | null
  unexplained_out_amount?: number | string | null
  unexplained_out_count?: number | string | null
  refunded_amount?: number | string | null
  refund_owed_amount?: number | string | null
  supporters_count?: number | string | null
  backers_count?: number | string | null
}

export interface ManagedCampaignComplianceRow {
  id: string
  slug: string
  title: string
  type: CampaignType
  status: CampaignStatus
  ends_at: string | null
  outcome_at: string | null
  payments_stopped_at: string | null
  created_at: string | null
}

export interface AdminComplianceItem {
  id: string
  slug: string
  title: string
  type: CampaignType
  status: CampaignStatus
  asset: string
  isVnd: boolean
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
  hasUnexplainedOut: boolean
  hasRefundOwed: boolean
  supportersCount: number
  backersCount: number
  contributorsCount: number
  lastStatementAt: string | null
  statementAgeDays: number | null
  statementFreshness: StatementFreshnessStatus
  hasImpactReport: boolean
  paymentsStoppedAt: string | null
  endsAt: string | null
  outcomeAt: string | null
  createdAt: string | null
  risks: ComplianceRiskCode[]
  riskLevel: ComplianceRiskLevel
  riskScore: number
  exposureVnd: number
  campaignPath: string
  statementPath: string
  unexplainedStatementPath: string
  reportPath: string
  refundAdminPath: string
}

export interface AdminComplianceSummary {
  scannedCampaignCount: number
  atRiskCampaignCount: number
  highRiskCampaignCount: number
  mediumRiskCampaignCount: number
  cleanCampaignCount: number
  unexplainedCampaignCount: number
  refundOwedCampaignCount: number
  paymentsStoppedCampaignCount: number
  staleStatementCampaignCount: number
  neverImportedStatementCampaignCount: number
  missingImpactReportCampaignCount: number
  totalVerifiedInflowVnd: number
  totalDisbursedVnd: number
  totalUnexplainedOutVnd: number
  totalUnexplainedOutCount: number
  totalRefundOwedVnd: number
  totalExposureVnd: number
  excludedNonVndCampaignCount: number
}

export interface AdminComplianceRadar {
  generatedAt: string
  limit: number
  isTruncated: boolean
  summary: AdminComplianceSummary
  items: AdminComplianceItem[]
}

export interface AdminCompliancePageSlice {
  rows: AdminComplianceItem[]
  total: number
  page: number
  pageSize: number
  totalPages: number
  isOutOfRange: boolean
}

export interface ComputeAdminComplianceInput {
  publicRows: readonly PublicCampaignComplianceRow[]
  managedById: ReadonlyMap<string, ManagedCampaignComplianceRow>
  freshnessById: ReadonlyMap<string, string>
  publishedImpactReportIds: ReadonlySet<string>
  organizersById: ReadonlyMap<string, PublicOrganizer>
  isTruncated?: boolean
  limit?: number
  now?: Date
}

export interface FetchAdminComplianceOptions {
  pageSize?: number
  maxRows?: number
  now?: Date
}

// ---------------------------------------------------------------------------
// Parsing, URL builders, and helpers
// ---------------------------------------------------------------------------

function firstParam(value: string | string[] | undefined): string {
  return (Array.isArray(value) ? value[0] : value)?.trim() ?? ""
}

function parsePositivePage(raw: string): number {
  if (!/^[1-9][0-9]*$/.test(raw)) return 1
  const parsed = Number(raw)
  if (!Number.isSafeInteger(parsed) || parsed < 1) return 1
  return Math.min(parsed, ADMIN_COMPLIANCE_MAX_PAGE)
}

/**
 * Parses and strictly allowlists `/admin/compliance` URL query params.
 * Invalid or unknown values safely fall back to defaults (`all` / `risk` / `1`).
 */
export function parseAdminComplianceFilters(
  params: Record<string, string | string[] | undefined>
): AdminComplianceFilters {
  const rawRisk = firstParam(params.risk)
  const rawType = firstParam(params.type)
  const rawStatus = firstParam(params.status)
  const rawSort = firstParam(params.sort)
  const rawPage = firstParam(params.page)

  return {
    risk: RISK_FILTER_SET.has(rawRisk) ? (rawRisk as ComplianceRiskFilter) : "all",
    type: TYPE_FILTER_SET.has(rawType) ? (rawType as ComplianceTypeFilter) : "all",
    status: STATUS_FILTER_SET.has(rawStatus) ? (rawStatus as ComplianceStatusFilter) : "all",
    sort: SORT_SET.has(rawSort) ? (rawSort as ComplianceSort) : "risk",
    page: parsePositivePage(rawPage),
  }
}

/** True when any narrowing filter (`risk`, `type`, or `status`) is active. */
export function hasActiveAdminComplianceFilters(
  filters: Pick<AdminComplianceFilters, "risk" | "type" | "status">
): boolean {
  return filters.risk !== "all" || filters.type !== "all" || filters.status !== "all"
}

export function countActiveAdminComplianceFilters(
  filters: Pick<AdminComplianceFilters, "risk" | "type" | "status">
): number {
  let count = 0
  if (filters.risk !== "all") count += 1
  if (filters.type !== "all") count += 1
  if (filters.status !== "all") count += 1
  return count
}

export function adminComplianceHref(filters: Partial<AdminComplianceFilters> = {}): string {
  const params = new URLSearchParams()
  if (filters.risk && filters.risk !== "all") params.set("risk", filters.risk)
  if (filters.type && filters.type !== "all") params.set("type", filters.type)
  if (filters.status && filters.status !== "all") params.set("status", filters.status)
  if (filters.sort && filters.sort !== "risk") params.set("sort", filters.sort)
  if (filters.page && filters.page > 1) params.set("page", String(filters.page))
  const qs = params.toString()
  return qs ? `/admin/compliance?${qs}` : "/admin/compliance"
}

export function adminComplianceExportHref(
  filters: Partial<Pick<AdminComplianceFilters, "risk" | "type" | "status" | "sort">> = {}
): string {
  const params = new URLSearchParams()
  if (filters.risk && filters.risk !== "all") params.set("risk", filters.risk)
  if (filters.type && filters.type !== "all") params.set("type", filters.type)
  if (filters.status && filters.status !== "all") params.set("status", filters.status)
  if (filters.sort && filters.sort !== "risk") params.set("sort", filters.sort)
  const qs = params.toString()
  return qs ? `/admin/compliance/export?${qs}` : "/admin/compliance/export"
}

export function adminComplianceExportFilename(
  filters: Partial<Pick<AdminComplianceFilters, "risk" | "type" | "status">> = {}
): string {
  const parts = ["give-giam-sat-nd93"]
  if (filters.risk && filters.risk !== "all") parts.push(filters.risk)
  if (filters.type && filters.type !== "all") parts.push(filters.type)
  if (filters.status && filters.status !== "all") parts.push(filters.status)
  return `${csvFilenameSlug(parts.join("-"), "give-giam-sat-nd93")}.csv`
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

function safeTimestamp(iso: string | null | undefined): string | null {
  if (typeof iso !== "string" || !iso.trim()) return null
  const ms = Date.parse(iso)
  return Number.isFinite(ms) ? iso : null
}

function chunks<T>(items: readonly T[], size: number): T[][] {
  const out: T[][] = []
  for (let i = 0; i < items.length; i += size) {
    out.push(items.slice(i, i + size))
  }
  return out
}

function computeDisbursementsExplainedPercent(
  disbursedAmount: number,
  explainedOutAmount: number,
  unexplainedOutCount: number
): number | null {
  if (!(disbursedAmount > 0)) return null
  if (explainedOutAmount >= disbursedAmount && unexplainedOutCount === 0) return 100
  const raw = Math.floor((explainedOutAmount * 100) / disbursedAmount)
  return Math.min(99, Math.max(0, raw))
}

// ---------------------------------------------------------------------------
// Pure Risk Evaluation, Filtering, Sorting & Pagination
// ---------------------------------------------------------------------------

/**
 * Pure, deterministic Decree 93 compliance risk calculator.
 *
 * Risk flag semantics:
 * 1. `unexplained_out`: `unexplainedOutCount > 0 || rawUnexplainedOut > 0`
 * 2. `refund_owed`: `rawRefundOwed > 0`
 * 3. `payments_stopped`: valid `payments_stopped_at` timestamp on the campaign
 * 4. `stale_statement`:
 *    - `live` / `settling` campaigns whose statement was never imported OR is
 *      older than `STALE_STATEMENT_DAYS` (30 days).
 *    - Ended (`closed` / `succeeded` / `failed`) campaigns that never imported
 *      any statement, OR still have open money obligations
 *      (`hasUnexplainedOut || hasRefundOwed`) with a statement older than 30 days.
 *      Cleanly completed historical campaigns whose statements are older than
 *      30 days are NOT falsely flagged as stale.
 * 5. `missing_impact_report`: completed campaigns (`closed` or `succeeded`)
 *    without a published closing impact report.
 */
export function computeAdminComplianceRadar(input: ComputeAdminComplianceInput): AdminComplianceRadar {
  const {
    publicRows,
    managedById,
    freshnessById,
    publishedImpactReportIds,
    organizersById,
    isTruncated = false,
    limit = ADMIN_COMPLIANCE_SCAN_LIMIT,
    now = new Date(),
  } = input

  const nowMs = now.getTime()
  const generatedAt = now.toISOString()
  const seenIds = new Set<string>()
  const items: AdminComplianceItem[] = []

  let atRiskCampaignCount = 0
  let highRiskCampaignCount = 0
  let mediumRiskCampaignCount = 0
  let cleanCampaignCount = 0
  let unexplainedCampaignCount = 0
  let refundOwedCampaignCount = 0
  let paymentsStoppedCampaignCount = 0
  let staleStatementCampaignCount = 0
  let neverImportedStatementCampaignCount = 0
  let missingImpactReportCampaignCount = 0

  let totalVerifiedInflowVnd = 0
  let totalDisbursedVnd = 0
  let totalUnexplainedOutVnd = 0
  let totalUnexplainedOutCount = 0
  let totalRefundOwedVnd = 0
  let totalExposureVnd = 0
  let excludedNonVndCampaignCount = 0

  for (const row of publicRows) {
    if (typeof row.id !== "string" || !row.id || seenIds.has(row.id)) continue
    if (!isPublicStatus(row.status)) continue

    const managed = managedById.get(row.id)
    if (!managed || !isPublicStatus(managed.status)) continue
    if (typeof managed.slug !== "string" || !managed.slug.trim()) continue

    seenIds.add(row.id)

    const type: CampaignType = managed.type === "back" || row.type === "back" ? "back" : "give"
    const status = managed.status
    const asset = normalizeAsset(row.asset)
    const isVnd = asset === "VND"

    const paid = safeNonNegative(row.paid_amount)
    const otherIn = safeNonNegative(row.other_in_amount)
    const verifiedInflow = Math.max(0, paid - otherIn)
    const disbursed = safeNonNegative(row.disbursed_amount)
    const unexplainedOut = safeNonNegative(row.unexplained_out_amount)
    const unexplainedOutCount = safeNonNegativeInt(row.unexplained_out_count)
    const explainedOut = Math.min(disbursed, Math.max(0, disbursed - unexplainedOut))
    const refunded = safeNonNegative(row.refunded_amount)
    const refundOwed = safeNonNegative(row.refund_owed_amount)
    const goal = safeNonNegative(row.goal_amount)
    const pledged = safeNonNegative(row.pledged_amount)
    const explainedPercent = computeDisbursementsExplainedPercent(disbursed, explainedOut, unexplainedOutCount)

    const supportersCount = type === "give" ? safeNonNegativeInt(row.supporters_count) : 0
    const backersCount = type === "back" ? safeNonNegativeInt(row.backers_count) : 0

    const hasUnexplainedOut = unexplainedOutCount > 0 || unexplainedOut > 0
    const hasRefundOwed = refundOwed > 0
    const paymentsStoppedAt = safeTimestamp(managed.payments_stopped_at)
    const hasPaymentsStopped = paymentsStoppedAt !== null

    const lastStatementAt = safeTimestamp(freshnessById.get(row.id))
    const statementAgeDays =
      lastStatementAt !== null && Number.isFinite(nowMs)
        ? Math.max(0, Math.floor((nowMs - Date.parse(lastStatementAt)) / DAY_MS))
        : null
    const statementFreshness: StatementFreshnessStatus =
      statementAgeDays === null ? "never" : statementAgeDays > STALE_STATEMENT_DAYS ? "stale" : "fresh"

    const isActiveLifecycle = status === "live" || status === "settling"
    const hasOpenObligation = hasUnexplainedOut || hasRefundOwed
    const hasStaleStatement =
      statementFreshness === "never" || (statementFreshness === "stale" && (isActiveLifecycle || hasOpenObligation))

    const hasImpactReport = publishedImpactReportIds.has(row.id)
    const isCompletedStatus = status === "closed" || status === "succeeded"
    const hasMissingImpactReport = isCompletedStatus && !hasImpactReport

    const risks: ComplianceRiskCode[] = []
    if (hasUnexplainedOut) risks.push("unexplained_out")
    if (hasRefundOwed) risks.push("refund_owed")
    if (hasPaymentsStopped) risks.push("payments_stopped")
    if (hasStaleStatement) risks.push("stale_statement")
    if (hasMissingImpactReport) risks.push("missing_impact_report")

    let riskScore = 0
    for (const code of risks) {
      riskScore += RISK_WEIGHTS[code]
    }

    const riskLevel: ComplianceRiskLevel =
      hasUnexplainedOut || hasRefundOwed || hasPaymentsStopped ? "high" : risks.length > 0 ? "medium" : "clean"

    const organizer = organizersById.get(row.id) ?? null
    const organizerHandle = organizer && isNavigableOrganizerHandle(organizer.handle) ? organizer.handle : null

    const unexplainedOutVnd = isVnd ? unexplainedOut : null
    const refundOwedVnd = isVnd ? refundOwed : null
    const exposureVnd = isVnd ? unexplainedOut + refundOwed : 0

    const encodedSlug = encodeURIComponent(managed.slug)

    items.push({
      id: row.id,
      slug: managed.slug,
      title: managed.title,
      type,
      status,
      asset,
      isVnd,
      organizerDisplayName: organizer?.display_name ?? null,
      organizerHandle,
      organizerKind: organizer?.kind ?? null,
      organizerVerificationStatus: organizer?.verification_status ?? null,
      goalVnd: isVnd ? goal : null,
      pledgedVnd: isVnd ? pledged : null,
      verifiedInflowVnd: isVnd ? verifiedInflow : null,
      disbursedVnd: isVnd ? disbursed : null,
      explainedOutVnd: isVnd ? explainedOut : null,
      unexplainedOutVnd,
      unexplainedOutCount,
      disbursementsExplainedPercent: explainedPercent,
      refundedVnd: isVnd ? refunded : null,
      refundOwedVnd,
      hasUnexplainedOut,
      hasRefundOwed,
      supportersCount,
      backersCount,
      contributorsCount: supportersCount + backersCount,
      lastStatementAt,
      statementAgeDays,
      statementFreshness,
      hasImpactReport,
      paymentsStoppedAt,
      endsAt: safeTimestamp(managed.ends_at),
      outcomeAt: safeTimestamp(managed.outcome_at),
      createdAt: safeTimestamp(managed.created_at),
      risks,
      riskLevel,
      riskScore,
      exposureVnd,
      campaignPath: `/chien-dich/${encodedSlug}`,
      statementPath: `/chien-dich/${encodedSlug}/sao-ke`,
      unexplainedStatementPath: `/chien-dich/${encodedSlug}/sao-ke?filter=unexplained`,
      reportPath: `/chien-dich/${encodedSlug}/bao-cao`,
      refundAdminPath: `/admin/refunds/${encodeURIComponent(row.id)}`,
    })

    if (risks.length > 0) {
      atRiskCampaignCount += 1
      if (riskLevel === "high") highRiskCampaignCount += 1
      else mediumRiskCampaignCount += 1
    } else {
      cleanCampaignCount += 1
    }

    if (hasUnexplainedOut) unexplainedCampaignCount += 1
    totalUnexplainedOutCount += unexplainedOutCount
    if (hasRefundOwed) refundOwedCampaignCount += 1
    if (hasPaymentsStopped) paymentsStoppedCampaignCount += 1
    if (hasStaleStatement) {
      staleStatementCampaignCount += 1
      if (statementFreshness === "never") neverImportedStatementCampaignCount += 1
    }
    if (hasMissingImpactReport) missingImpactReportCampaignCount += 1

    if (!isVnd) {
      excludedNonVndCampaignCount += 1
      continue
    }

    totalVerifiedInflowVnd += verifiedInflow
    totalDisbursedVnd += disbursed
    totalUnexplainedOutVnd += unexplainedOut
    totalRefundOwedVnd += refundOwed
    totalExposureVnd += exposureVnd
  }

  const sortedItems = sortComplianceItems(items, "risk")

  return {
    generatedAt,
    limit,
    isTruncated: Boolean(isTruncated),
    summary: {
      scannedCampaignCount: sortedItems.length,
      atRiskCampaignCount,
      highRiskCampaignCount,
      mediumRiskCampaignCount,
      cleanCampaignCount,
      unexplainedCampaignCount,
      refundOwedCampaignCount,
      paymentsStoppedCampaignCount,
      staleStatementCampaignCount,
      neverImportedStatementCampaignCount,
      missingImpactReportCampaignCount,
      totalVerifiedInflowVnd,
      totalDisbursedVnd,
      totalUnexplainedOutVnd,
      totalUnexplainedOutCount,
      totalRefundOwedVnd,
      totalExposureVnd,
      excludedNonVndCampaignCount,
    },
    items: sortedItems,
  }
}

function compareIds(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0
}

/** Filters compliance items according to allowlisted `risk`, `type`, and `status`. */
export function filterComplianceItems(
  items: readonly AdminComplianceItem[],
  filters: Pick<AdminComplianceFilters, "risk" | "type" | "status">
): AdminComplianceItem[] {
  return items.filter((item) => {
    if (filters.type !== "all" && item.type !== filters.type) return false
    if (filters.status !== "all" && item.status !== filters.status) return false
    if (filters.risk === "all") return true
    if (filters.risk === "at_risk") return item.risks.length > 0
    if (filters.risk === "clean") return item.risks.length === 0
    return item.risks.includes(filters.risk)
  })
}

/** Deterministically sorts compliance items by the requested order with `id ASC` tie-breaker. */
export function sortComplianceItems(
  items: readonly AdminComplianceItem[],
  sort: ComplianceSort
): AdminComplianceItem[] {
  return items.toSorted((a, b) => {
    if (sort === "unexplained") {
      const aAmt = a.unexplainedOutVnd ?? -1
      const bAmt = b.unexplainedOutVnd ?? -1
      if (bAmt !== aAmt) return bAmt - aAmt
      if (b.unexplainedOutCount !== a.unexplainedOutCount) return b.unexplainedOutCount - a.unexplainedOutCount
      if (b.riskScore !== a.riskScore) return b.riskScore - a.riskScore
      return compareIds(a.id, b.id)
    }

    if (sort === "refund_owed") {
      const aAmt = a.refundOwedVnd ?? -1
      const bAmt = b.refundOwedVnd ?? -1
      if (bAmt !== aAmt) return bAmt - aAmt
      if (Number(b.hasRefundOwed) !== Number(a.hasRefundOwed)) return Number(b.hasRefundOwed) - Number(a.hasRefundOwed)
      if (b.riskScore !== a.riskScore) return b.riskScore - a.riskScore
      return compareIds(a.id, b.id)
    }

    if (sort === "stale") {
      // Never-imported statements rank first, then oldest statement age DESC.
      const aRank = a.statementAgeDays === null ? Number.MAX_SAFE_INTEGER : a.statementAgeDays
      const bRank = b.statementAgeDays === null ? Number.MAX_SAFE_INTEGER : b.statementAgeDays
      if (bRank !== aRank) return bRank - aRank
      if (b.riskScore !== a.riskScore) return b.riskScore - a.riskScore
      return compareIds(a.id, b.id)
    }

    if (sort === "inflow") {
      const aIn = a.verifiedInflowVnd ?? -1
      const bIn = b.verifiedInflowVnd ?? -1
      if (bIn !== aIn) return bIn - aIn
      return compareIds(a.id, b.id)
    }

    // Default: "risk"
    if (b.riskScore !== a.riskScore) return b.riskScore - a.riskScore
    if (b.exposureVnd !== a.exposureVnd) return b.exposureVnd - a.exposureVnd
    if (b.unexplainedOutCount !== a.unexplainedOutCount) return b.unexplainedOutCount - a.unexplainedOutCount
    return compareIds(a.id, b.id)
  })
}

export function applyAdminComplianceFilters(
  items: readonly AdminComplianceItem[],
  filters: Pick<AdminComplianceFilters, "risk" | "type" | "status" | "sort">
): AdminComplianceItem[] {
  return sortComplianceItems(filterComplianceItems(items, filters), filters.sort)
}

/** 50-row/page deterministic pagination with explicit `isOutOfRange` flag. */
export function paginateComplianceItems(
  items: readonly AdminComplianceItem[],
  page: number,
  pageSize = ADMIN_COMPLIANCE_PAGE_SIZE
): AdminCompliancePageSlice {
  const safePageSize = Math.max(1, Math.trunc(pageSize))
  const safePage = Math.max(1, Math.min(ADMIN_COMPLIANCE_MAX_PAGE, Math.trunc(page)))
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
 * Strictly checks `give.is_admin(p_roles => FINANCE_ROLES)` (`finance` or
 * `admin`) without swallowing PostgREST / JWT / DB errors. Unlike `isStaff`,
 * expired JWTs (`PGRST301`/`PGRST303`) and DB outages throw so callers can
 * respond with `401`/login redirect or `503` instead of a misleading `404`.
 */
export async function isFinanceStaffStrict(db: Db): Promise<boolean> {
  const { data, error } = await db.rpc("is_admin", { p_roles: FINANCE_ROLES })
  if (error) throw error
  return data === true
}

/**
 * Strictly checks `give.is_admin(p_roles => MODERATION_ROLES)` (`moderator` or
 * `admin`) without swallowing PostgREST / JWT / DB errors. Used after
 * `isFinanceStaffStrict` to gate moderation-only drill-downs such as
 * `/admin/payment-requests` so `finance`-only staff never receive a `404` link.
 */
export async function isModerationStaffStrict(db: Db): Promise<boolean> {
  const { data, error } = await db.rpc("is_admin", { p_roles: [...MODERATION_ROLES] })
  if (error) throw error
  return data === true
}

/**
 * Fetches all compliance radar inputs under the caller's authenticated `dbAs`
 * client. Fails closed on ANY error from any query or RPC so neither the page
 * nor the export ever fabricates `0` risk counts or strips organizer/freshness
 * signals.
 */
export async function fetchAdminComplianceRadar(
  db: Db,
  options: FetchAdminComplianceOptions = {}
): Promise<AdminComplianceRadar> {
  const pageSize = Math.max(1, Math.trunc(options.pageSize ?? ADMIN_COMPLIANCE_SCAN_PAGE_SIZE))
  const maxRows = Math.max(1, Math.trunc(options.maxRows ?? ADMIN_COMPLIANCE_SCAN_LIMIT))
  const now = options.now ?? new Date()
  const statuses = [...PUBLIC_STATUSES]

  const publicRows: PublicCampaignComplianceRow[] = []
  let hitCap = false

  for (let from = 0; from < maxRows; from += pageSize) {
    const to = Math.min(from + pageSize, maxRows) - 1
    const expected = to - from + 1
    const { data, error } = await db
      .from("public_campaigns")
      .select(ADMIN_COMPLIANCE_PUBLIC_COLUMNS)
      .in("status", statuses)
      .order("id", { ascending: true })
      .range(from, to)

    if (error?.code === "PGRST103") {
      hitCap = false
      break
    }
    if (error) throw error

    const page = (data ?? []) as unknown as PublicCampaignComplianceRow[]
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
    return computeAdminComplianceRadar({
      publicRows: [],
      managedById: new Map(),
      freshnessById: new Map(),
      publishedImpactReportIds: new Set(),
      organizersById: new Map(),
      isTruncated,
      limit: maxRows,
      now,
    })
  }

  const [managedById, freshnessById, publishedImpactReportIds, organizersById] = await Promise.all([
    fetchManagedCampaignsStrict(db, publicIds),
    fetchStatementFreshnessStrict(db, publicIds),
    fetchPublishedImpactReportIdsStrict(db, publicIds),
    fetchPublicCampaignOrganizersStrict(db, publicIds),
  ])

  return computeAdminComplianceRadar({
    publicRows,
    managedById,
    freshnessById,
    publishedImpactReportIds,
    organizersById,
    isTruncated,
    limit: maxRows,
    now,
  })
}

async function fetchManagedCampaignsStrict(
  db: Db,
  campaignIds: readonly string[]
): Promise<Map<string, ManagedCampaignComplianceRow>> {
  const managedById = new Map<string, ManagedCampaignComplianceRow>()
  const uniqueIds = [...new Set(campaignIds)]
  if (uniqueIds.length === 0) return managedById

  for (const batch of chunks(chunks(uniqueIds, IDS_PER_REQUEST), CONCURRENT_CHUNKS)) {
    const pages = await Promise.all(
      batch.map(async (chunk) => {
        const { data, error } = await db
          .rpc("managed_campaigns", {})
          .select(ADMIN_COMPLIANCE_MANAGED_COLUMNS)
          .in("id", chunk)
        if (error) throw error
        return (data ?? []) as unknown as ManagedCampaignComplianceRow[]
      })
    )
    for (const rows of pages) {
      for (const row of rows) {
        if (typeof row.id === "string" && row.id && isPublicStatus(row.status)) {
          managedById.set(row.id, row)
        }
      }
    }
  }

  return managedById
}

/**
 * Strict fail-closed `give.public_campaign_statement_freshness` loader.
 * Unlike `listCampaignStatementFreshness`, this THROWS on any RPC error so
 * freshness failures never fabricate "never imported" alerts.
 */
async function fetchStatementFreshnessStrict(db: Db, campaignIds: readonly string[]): Promise<Map<string, string>> {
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
        return (data ?? []) as { campaign_id?: unknown; last_statement_at?: unknown }[]
      })
    )
    for (const rows of pages) {
      for (const row of rows) {
        if (
          typeof row.campaign_id === "string" &&
          row.campaign_id &&
          typeof row.last_statement_at === "string" &&
          !Number.isNaN(Date.parse(row.last_statement_at))
        ) {
          freshness.set(row.campaign_id, row.last_statement_at)
        }
      }
    }
  }

  return freshness
}

/**
 * Strict fail-closed published closing impact report lookup (`100`/request,
 * concurrency `5`), selecting ONLY `campaign_id` where `published_at IS NOT NULL`.
 */
async function fetchPublishedImpactReportIdsStrict(db: Db, campaignIds: readonly string[]): Promise<Set<string>> {
  const published = new Set<string>()
  const uniqueIds = [...new Set(campaignIds)]
  if (uniqueIds.length === 0) return published

  for (const batch of chunks(chunks(uniqueIds, IDS_PER_REQUEST), CONCURRENT_CHUNKS)) {
    const pages = await Promise.all(
      batch.map(async (chunk) => {
        const { data, error } = await db
          .from("campaign_impact_reports")
          .select("campaign_id")
          .in("campaign_id", chunk)
          .not("published_at", "is", null)
        if (error) throw error
        return (data ?? []) as { campaign_id?: unknown }[]
      })
    )
    for (const rows of pages) {
      for (const row of rows) {
        if (typeof row.campaign_id === "string" && row.campaign_id) {
          published.add(row.campaign_id)
        }
      }
    }
  }

  return published
}

/**
 * Strict fail-closed `give.public_campaign_organizers` loader (strictly public
 * `display_name`, `kind`, `verification_status`, `handle` — ZERO PII).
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
        const { data, error } = await callReadonlyRpc(db, "public_campaign_organizers", {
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

// ---------------------------------------------------------------------------
// Zero-PII Decree 93 Risk CSV Serializer
// ---------------------------------------------------------------------------

export const ADMIN_COMPLIANCE_CSV_HEADERS = [
  "campaign_id",
  "slug",
  "title",
  "type",
  "status",
  "asset",
  "risk_level",
  "risk_score",
  "risk_flags",
  "organizer_display_name",
  "organizer_handle",
  "organizer_verification_status",
  "verified_inflow_vnd",
  "disbursed_vnd",
  "unexplained_out_vnd",
  "unexplained_out_count",
  "disbursements_explained_percent",
  "refunded_vnd",
  "refund_owed_vnd",
  "last_statement_at",
  "statement_age_days",
  "statement_freshness",
  "has_impact_report",
  "payments_stopped_at",
  "ends_at",
  "outcome_at",
  "statement_path",
  "report_path",
] as const

/**
 * Serializes compliance risk rows into a UTF-8 BOM, RFC-4180, DDE-safe CSV.
 * Contains strictly zero PII (only public organizer `display_name`/`handle` and
 * ledger risk aggregates).
 */
export function buildAdminComplianceCsv(items: readonly AdminComplianceItem[]): string {
  const rows: CsvCell[][] = [
    [...ADMIN_COMPLIANCE_CSV_HEADERS],
    ...items.map((item): CsvCell[] => [
      item.id,
      item.slug,
      item.title,
      item.type,
      item.status,
      item.asset,
      item.riskLevel,
      item.riskScore,
      item.risks.join(";"),
      item.organizerDisplayName ?? "",
      item.organizerHandle ?? "",
      item.organizerVerificationStatus ?? "",
      item.verifiedInflowVnd,
      item.disbursedVnd,
      item.unexplainedOutVnd,
      item.unexplainedOutCount,
      item.disbursementsExplainedPercent,
      item.refundedVnd,
      item.refundOwedVnd,
      item.lastStatementAt ?? "",
      item.statementAgeDays,
      item.statementFreshness,
      item.hasImpactReport,
      item.paymentsStoppedAt ?? "",
      item.endsAt ?? "",
      item.outcomeAt ?? "",
      item.statementPath,
      item.reportPath,
    ]),
  ]

  return buildCsv(rows, { bom: true, newline: "\r\n" })
}
