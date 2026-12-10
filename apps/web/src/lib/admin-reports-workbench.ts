import type { Db } from "./campaigns"
import {
  canStopReportedPaymentRequests,
  canSuspendReportedCampaign,
  listCampaignReportQueue,
  MODERATION_NOTE_MAX,
  parseReportsPage,
  REPORT_ACTION_LABELS,
  REPORT_REASON_LABELS,
  REPORT_REASONS,
  REPORT_STATUS_LABELS,
  RESOLVED_REPORTS_LIMIT,
  UNRESOLVED_CAMPAIGNS_PER_PAGE,
  type CampaignReport,
  type CampaignReportActionTaken,
  type CampaignReportQueue,
  type ReportedCampaign,
  type ReportReasonCode,
  type ResolvedCampaignItem,
  type UnresolvedCampaignItem,
} from "./campaign-reports"
import { buildCsv, csvFilenameSlug, type CsvCell } from "./csv"
import { MODERATION_ROLES } from "./evidence-moderation"

/**
 * Admin Trust & Safety Campaign Reports Moderation Workbench 2.0
 * (`/admin/reports` and `GET /admin/reports/export`, DOS/Give#480).
 *
 * Security & privacy invariants:
 * - Strictly caller-authenticated `dbAs(session.accessToken)` ONLY (ZERO `dbService()`).
 * - Strict `MODERATION_ROLES` (`moderator`, `admin`) RBAC checked via
 *   `isReportsModerationStaffStrict(db)` BEFORE any report/campaign query; throws
 *   on PostgREST/JWT/DB errors so expired JWTs (`PGRST301`/`PGRST303`) cleanly
 *   redirect to login (page) or return `401` (export), and DB failures fail closed.
 * - REPORTER ANONYMITY: NEVER reads, displays, or exports reporter user IDs,
 *   emails, or reporter identities in UI or CSV.
 * - CSV exports emit UTF-8 BOM, RFC-4180 CRLF quoting, and formula neutralization
 *   covering `=`, `+`, `-`, `@`, `\t`, `\r`, `\n` (including after leading
 *   whitespace, control, or invisible format characters).
 */

export {
  canStopReportedPaymentRequests,
  canSuspendReportedCampaign,
  MODERATION_NOTE_MAX,
  REPORT_ACTION_LABELS,
  REPORT_REASON_LABELS,
  REPORT_REASONS,
  REPORT_STATUS_LABELS,
  RESOLVED_REPORTS_LIMIT,
  UNRESOLVED_CAMPAIGNS_PER_PAGE,
  type CampaignReport,
  type CampaignReportActionTaken,
  type ReportedCampaign,
  type ReportReasonCode,
  type ResolvedCampaignItem,
  type UnresolvedCampaignItem,
}

/** Maximum unresolved campaigns loaded per workbench scan for KPIs, filtering, sorting, and CSV export. */
export const ADMIN_REPORTS_SCAN_LIMIT = 200

/** Maximum length accepted for the URL `q` search query. */
export const ADMIN_REPORTS_SEARCH_MAX = 120

/** SLA thresholds (hours) for unresolved campaign reports. */
export const ADMIN_REPORTS_WARNING_HOURS = 24
export const ADMIN_REPORTS_URGENT_HOURS = 48

const MS_PER_HOUR = 3_600_000

export const ADMIN_REPORTS_TRIAGE_FILTERS = ["all", "open", "awaiting", "enforcement"] as const
export type AdminReportsTriageFilter = (typeof ADMIN_REPORTS_TRIAGE_FILTERS)[number]

export const ADMIN_REPORTS_REASON_FILTERS = ["all", ...REPORT_REASONS] as const
export type AdminReportsReasonFilter = (typeof ADMIN_REPORTS_REASON_FILTERS)[number]

export const ADMIN_REPORTS_SORTS = ["oldest", "reports_desc", "newest"] as const
export type AdminReportsSort = (typeof ADMIN_REPORTS_SORTS)[number]

export const ADMIN_REPORTS_SLA_BUCKETS = ["urgent", "warning", "fresh"] as const
export type AdminReportsSlaBucket = (typeof ADMIN_REPORTS_SLA_BUCKETS)[number]

const TRIAGE_FILTER_SET: ReadonlySet<string> = new Set(ADMIN_REPORTS_TRIAGE_FILTERS)
const REASON_FILTER_SET: ReadonlySet<string> = new Set(ADMIN_REPORTS_REASON_FILTERS)
const SORT_SET: ReadonlySet<string> = new Set(ADMIN_REPORTS_SORTS)

export const ADMIN_REPORTS_TRIAGE_LABELS: Readonly<Record<AdminReportsTriageFilter, string>> = {
  all: "Tất cả",
  open: "Có báo cáo mới",
  awaiting: "Chỉ chờ phản hồi",
  enforcement: "Có thể cưỡng chế",
}

export const ADMIN_REPORTS_REASON_FILTER_LABELS: Readonly<Record<AdminReportsReasonFilter, string>> = {
  all: "Tất cả lý do báo cáo",
  ...REPORT_REASON_LABELS,
}

export const ADMIN_REPORTS_SORT_LABELS: Readonly<Record<AdminReportsSort, string>> = {
  oldest: "Ưu tiên báo cáo mới lâu nhất",
  reports_desc: "Nhiều báo cáo nhất trước",
  newest: "Báo cáo mới nhất trước",
}

export const ADMIN_REPORTS_SLA_LABELS: Readonly<Record<AdminReportsSlaBucket, string>> = {
  urgent: "Quá hạn SLA ≥ 48 giờ",
  warning: "Chờ xử lý ≥ 24 giờ",
  fresh: "Mới < 24 giờ",
}

export interface AdminReportsFilters {
  triage: AdminReportsTriageFilter
  reason: AdminReportsReasonFilter
  q: string
  sort: AdminReportsSort
  page: number
}

export const DEFAULT_ADMIN_REPORTS_FILTERS: Readonly<AdminReportsFilters> = {
  triage: "all",
  reason: "all",
  q: "",
  sort: "oldest",
  page: 1,
}

export interface AdminReportUnresolvedItem extends UnresolvedCampaignItem {
  canSuspend: boolean
  canStopPayments: boolean
  isEnforcementEligible: boolean
  isAwaitingOnly: boolean
  earliestReportAt: string | null
  oldestOpenReportAt: string | null
  latestReportAt: string | null
  slaReferenceAt: string | null
  waitHours: number | null
  waitDays: number | null
  slaBucket: AdminReportsSlaBucket
  reasonCodes: ReportReasonCode[]
  latestHandledReport: CampaignReport | null
}

export interface AdminReportResolvedItem extends ResolvedCampaignItem {
  earliestReportAt: string | null
  reasonCodes: ReportReasonCode[]
}

export interface AdminReportsSummary {
  unresolvedCampaignsCount: number
  loadedUnresolvedCampaignsCount: number
  openCampaignsCount: number
  awaitingOnlyCampaignsCount: number
  totalUnresolvedReportsCount: number
  totalOpenReportsCount: number
  totalAwaitingReportsCount: number
  enforcementEligibleCount: number
  urgentSlaCount: number
  oldestOpenReportAt: string | null
  oldestOpenReportAgeHours: number | null
  oldestOpenReportAgeDays: number | null
  recentlyResolvedCampaignsCount: number
  recentlyResolvedReportsCount: number
  isResolvedAtLimit: boolean
}

export interface AdminReportsWorkbenchData {
  unresolved: AdminReportUnresolvedItem[]
  resolved: AdminReportResolvedItem[]
  totalUnresolvedCampaigns: number
  summary: AdminReportsSummary
  limit: number
  isTruncated: boolean
}

export interface AdminReportsPageSlice {
  rows: AdminReportUnresolvedItem[]
  page: number
  pageSize: number
  totalItems: number
  totalPages: number
  isOutOfRange: boolean
}

/**
 * Strict RBAC check for `/admin/reports` and `/admin/reports/export`.
 * Unlike `isStaff(db)` (which swallows errors into `false`), this rethrows any
 * PostgREST/JWT/DB error so expired JWTs (`PGRST301`/`PGRST303`) cleanly
 * redirect to login / return `401` and DB outages fail closed (`error.tsx` / `503`).
 */
export async function isReportsModerationStaffStrict(db: Db): Promise<boolean> {
  const { data, error } = await db.rpc("is_admin", { p_roles: [...MODERATION_ROLES] })
  if (error) throw error
  return data === true
}

function timestampMs(iso: string | null | undefined): number | null {
  if (!iso) return null
  const ms = new Date(iso).getTime()
  return Number.isNaN(ms) ? null : ms
}

/** Whole non-negative hours elapsed since `iso`, or `null` if unset/invalid. */
export function computeWaitHours(iso: string | null | undefined, now: Date = new Date()): number | null {
  const targetMs = timestampMs(iso)
  const nowMs = now.getTime()
  if (targetMs === null || Number.isNaN(nowMs)) return null
  return Math.max(0, Math.floor((nowMs - targetMs) / MS_PER_HOUR))
}

/** Classifies report waiting duration into an SLA aging bucket. */
export function classifyReportSlaBucket(waitHours: number | null): AdminReportsSlaBucket {
  if (waitHours === null) return "fresh"
  if (waitHours >= ADMIN_REPORTS_URGENT_HOURS) return "urgent"
  if (waitHours >= ADMIN_REPORTS_WARNING_HOURS) return "warning"
  return "fresh"
}

/** Formats report wait duration in hours/days for concise Vietnamese UI badges & KPIs. */
export function formatReportAge(waitHours: number | null): string {
  if (waitHours === null || !Number.isFinite(waitHours) || waitHours < 0) return "—"
  const hours = Math.floor(waitHours)
  if (hours < 1) return "< 1 giờ"
  if (hours < 24) return `${hours} giờ`
  const days = Math.floor(hours / 24)
  const remHours = hours % 24
  if (days < 7 && remHours > 0) return `${days} ngày ${remHours} giờ`
  return `${days} ngày`
}

function collectReasonCodes(reports: readonly CampaignReport[]): ReportReasonCode[] {
  const seen = new Set<ReportReasonCode>()
  const codes: ReportReasonCode[] = []
  for (const report of reports) {
    if (!seen.has(report.reason_code)) {
      seen.add(report.reason_code)
      codes.push(report.reason_code)
    }
  }
  return codes
}

function findMinTimestamp(reports: readonly CampaignReport[]): string | null {
  let minIso: string | null = null
  let minMs: number | null = null
  for (const report of reports) {
    const ms = timestampMs(report.created_at)
    if (ms === null) continue
    if (minMs === null || ms < minMs) {
      minMs = ms
      minIso = report.created_at
    }
  }
  return minIso ?? reports[0]?.created_at ?? null
}

function findMaxTimestamp(reports: readonly CampaignReport[]): string | null {
  let maxIso: string | null = null
  let maxMs: number | null = null
  for (const report of reports) {
    const ms = timestampMs(report.created_at)
    if (ms === null) continue
    if (maxMs === null || ms > maxMs) {
      maxMs = ms
      maxIso = report.created_at
    }
  }
  return maxIso ?? reports[reports.length - 1]?.created_at ?? null
}

function findLatestHandledReport(reports: readonly CampaignReport[]): CampaignReport | null {
  let latest: CampaignReport | null = null
  let latestMs: number | null = null
  for (const report of reports) {
    if (!report.handled_at && !report.action_taken && !report.resolution_note) continue
    const ms = timestampMs(report.handled_at) ?? timestampMs(report.updated_at) ?? -1
    if (latest === null || latestMs === null || ms > latestMs) {
      latest = report
      latestMs = ms
    }
  }
  return latest
}

/** Enriches an unresolved campaign report group with SLA, reason, and enforcement metadata. */
export function enrichUnresolvedReportItem(
  item: UnresolvedCampaignItem,
  now: Date = new Date()
): AdminReportUnresolvedItem {
  const canSuspend = item.campaign !== null && canSuspendReportedCampaign(item.campaign)
  const canStopPayments = item.campaign !== null && canStopReportedPaymentRequests(item.campaign)
  const openReports = item.reports.filter((report) => report.status === "open")
  const earliestReportAt = findMinTimestamp(item.reports)
  const oldestOpenReportAt = openReports.length > 0 ? findMinTimestamp(openReports) : null
  const latestReportAt = findMaxTimestamp(item.reports)
  const slaReferenceAt = oldestOpenReportAt ?? earliestReportAt
  const waitHours = computeWaitHours(slaReferenceAt, now)

  return {
    ...item,
    canSuspend,
    canStopPayments,
    isEnforcementEligible: canSuspend || canStopPayments,
    isAwaitingOnly: item.open_count === 0 && item.awaiting_count > 0,
    earliestReportAt,
    oldestOpenReportAt,
    latestReportAt,
    slaReferenceAt,
    waitHours,
    waitDays: waitHours !== null ? Math.floor(waitHours / 24) : null,
    slaBucket: classifyReportSlaBucket(waitHours),
    reasonCodes: collectReasonCodes(item.reports),
    latestHandledReport: findLatestHandledReport(item.reports),
  }
}

/** Enriches a recently resolved campaign report group for search & CSV serialization. */
export function enrichResolvedReportItem(item: ResolvedCampaignItem): AdminReportResolvedItem {
  return {
    ...item,
    earliestReportAt: findMinTimestamp(item.reports),
    reasonCodes: collectReasonCodes(item.reports),
  }
}

/** Computes aggregate Trust & Safety moderation KPIs across unresolved and resolved items. */
export function computeAdminReportsSummary(
  unresolved: readonly AdminReportUnresolvedItem[],
  resolved: readonly AdminReportResolvedItem[],
  totalUnresolvedCampaigns: number,
  now: Date = new Date()
): AdminReportsSummary {
  let openCampaignsCount = 0
  let awaitingOnlyCampaignsCount = 0
  let totalUnresolvedReportsCount = 0
  let totalOpenReportsCount = 0
  let totalAwaitingReportsCount = 0
  let enforcementEligibleCount = 0
  let urgentSlaCount = 0
  let oldestOpenReportAt: string | null = null
  let oldestOpenMs: number | null = null

  for (const item of unresolved) {
    if (item.open_count > 0) openCampaignsCount += 1
    else if (item.isAwaitingOnly) awaitingOnlyCampaignsCount += 1

    totalUnresolvedReportsCount += item.reports.length
    totalOpenReportsCount += item.open_count
    totalAwaitingReportsCount += item.awaiting_count

    if (item.isEnforcementEligible) enforcementEligibleCount += 1
    if (item.slaBucket === "urgent") urgentSlaCount += 1

    const openMs = timestampMs(item.oldestOpenReportAt)
    if (openMs !== null && (oldestOpenMs === null || openMs < oldestOpenMs)) {
      oldestOpenMs = openMs
      oldestOpenReportAt = item.oldestOpenReportAt
    }
  }

  const oldestOpenReportAgeHours = computeWaitHours(oldestOpenReportAt, now)
  const recentlyResolvedReportsCount = resolved.reduce((sum, item) => sum + item.reports.length, 0)

  return {
    unresolvedCampaignsCount: Math.max(totalUnresolvedCampaigns, unresolved.length),
    loadedUnresolvedCampaignsCount: unresolved.length,
    openCampaignsCount,
    awaitingOnlyCampaignsCount,
    totalUnresolvedReportsCount,
    totalOpenReportsCount,
    totalAwaitingReportsCount,
    enforcementEligibleCount,
    urgentSlaCount,
    oldestOpenReportAt,
    oldestOpenReportAgeHours,
    oldestOpenReportAgeDays: oldestOpenReportAgeHours !== null ? Math.floor(oldestOpenReportAgeHours / 24) : null,
    recentlyResolvedCampaignsCount: resolved.length,
    recentlyResolvedReportsCount,
    isResolvedAtLimit: recentlyResolvedReportsCount >= RESOLVED_REPORTS_LIMIT,
  }
}

/** Builds the complete workbench model from a raw `CampaignReportQueue`. */
export function buildAdminReportsWorkbench(
  queue: CampaignReportQueue,
  options: { limit?: number; now?: Date } = {}
): AdminReportsWorkbenchData {
  const limit = options.limit ?? ADMIN_REPORTS_SCAN_LIMIT
  const now = options.now ?? new Date()
  const unresolved = queue.unresolved.map((item) => enrichUnresolvedReportItem(item, now))
  const resolved = queue.resolved.map((item) => enrichResolvedReportItem(item))
  const summary = computeAdminReportsSummary(unresolved, resolved, queue.totalUnresolvedCampaigns, now)

  return {
    unresolved,
    resolved,
    totalUnresolvedCampaigns: queue.totalUnresolvedCampaigns,
    summary,
    limit,
    isTruncated: queue.totalUnresolvedCampaigns > unresolved.length,
  }
}

/**
 * Loads the moderation workbench queue under caller RLS via `listCampaignReportQueue(db)`
 * and computes KPIs and SLA aging metadata.
 */
export async function fetchAdminReportsWorkbench(
  db: Db,
  options: { limit?: number; now?: Date } = {}
): Promise<AdminReportsWorkbenchData> {
  const limit = options.limit ?? ADMIN_REPORTS_SCAN_LIMIT
  const queue = await listCampaignReportQueue(db, 1, limit)
  return buildAdminReportsWorkbench(queue, { limit, now: options.now })
}

// ---------------------------------------------------------------------------
// URL searchParams parsing, href builders, filtering, sorting & pagination
// ---------------------------------------------------------------------------

function firstParam(value: string | string[] | undefined): string {
  if (Array.isArray(value)) return value[0] ?? ""
  return value ?? ""
}

export function parseAdminReportsFilters(raw: Record<string, string | string[] | undefined> = {}): AdminReportsFilters {
  const rawTriage = firstParam(raw.triage).trim()
  const triage: AdminReportsTriageFilter = TRIAGE_FILTER_SET.has(rawTriage)
    ? (rawTriage as AdminReportsTriageFilter)
    : "all"

  const rawReason = firstParam(raw.reason).trim()
  const reason: AdminReportsReasonFilter = REASON_FILTER_SET.has(rawReason)
    ? (rawReason as AdminReportsReasonFilter)
    : "all"

  const q = firstParam(raw.q).trim().slice(0, ADMIN_REPORTS_SEARCH_MAX)

  const rawSort = firstParam(raw.sort).trim()
  const sort: AdminReportsSort = SORT_SET.has(rawSort) ? (rawSort as AdminReportsSort) : "oldest"

  const page = parseReportsPage(raw)

  return { triage, reason, q, sort, page }
}

export function hasActiveAdminReportsFilters(
  filters: Pick<AdminReportsFilters, "triage" | "reason" | "q" | "sort">
): boolean {
  return filters.triage !== "all" || filters.reason !== "all" || filters.q.length > 0 || filters.sort !== "oldest"
}

export function countActiveAdminReportsFilters(
  filters: Pick<AdminReportsFilters, "triage" | "reason" | "q" | "sort">
): number {
  let count = 0
  if (filters.triage !== "all") count += 1
  if (filters.reason !== "all") count += 1
  if (filters.q.length > 0) count += 1
  if (filters.sort !== "oldest") count += 1
  return count
}

function buildFilterQueryParams(
  filters?: Partial<AdminReportsFilters>,
  options: { includePage?: boolean } = {}
): URLSearchParams {
  const params = new URLSearchParams()
  const triage = filters?.triage ?? "all"
  const reason = filters?.reason ?? "all"
  const q = (filters?.q ?? "").trim().slice(0, ADMIN_REPORTS_SEARCH_MAX)
  const sort = filters?.sort ?? "oldest"
  const page = filters?.page ?? 1

  if (triage !== "all" && TRIAGE_FILTER_SET.has(triage)) params.set("triage", triage)
  if (reason !== "all" && REASON_FILTER_SET.has(reason)) params.set("reason", reason)
  if (q.length > 0) params.set("q", q)
  if (sort !== "oldest" && SORT_SET.has(sort)) params.set("sort", sort)
  if (options.includePage && Number.isFinite(page) && Math.trunc(page) > 1) {
    params.set("page", String(Math.trunc(page)))
  }
  return params
}

export function adminReportsHref(filters?: Partial<AdminReportsFilters>): string {
  const qs = buildFilterQueryParams(filters, { includePage: true }).toString()
  return qs ? `/admin/reports?${qs}` : "/admin/reports"
}

export function adminReportsExportHref(filters?: Partial<AdminReportsFilters>): string {
  const qs = buildFilterQueryParams(filters, { includePage: false }).toString()
  return qs ? `/admin/reports/export?${qs}` : "/admin/reports/export"
}

export function adminReportsExportFilename(filters?: Partial<AdminReportsFilters>): string {
  const parts = ["give-bao-cao-chien-dich"]
  if (filters?.triage && filters.triage !== "all" && TRIAGE_FILTER_SET.has(filters.triage)) {
    parts.push(filters.triage)
  }
  if (filters?.reason && filters.reason !== "all" && REASON_FILTER_SET.has(filters.reason)) {
    parts.push(filters.reason)
  }
  if (filters?.sort && filters.sort !== "oldest" && SORT_SET.has(filters.sort)) {
    parts.push(filters.sort)
  }
  if (filters?.q && filters.q.trim().length > 0) {
    parts.push("filtered")
  }
  return `${csvFilenameSlug(parts.join("-"), "give-bao-cao-chien-dich")}.csv`
}

function foldSearchText(text: string): string {
  return text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[đĐ]/g, "d")
    .toLowerCase()
}

function matchesSearchFields(fields: readonly (string | null | undefined)[], rawQuery: string): boolean {
  const query = rawQuery.trim()
  if (!query) return true
  const needle = query.toLowerCase()
  const foldedNeedle = foldSearchText(query)
  return fields.some((field) => {
    if (!field) return false
    return field.toLowerCase().includes(needle) || foldSearchText(field).includes(foldedNeedle)
  })
}

function buildSearchableFields(
  campaignId: string,
  campaign: ReportedCampaign | null,
  reports: readonly CampaignReport[]
): (string | null | undefined)[] {
  const fields: (string | null | undefined)[] = [
    campaignId,
    campaign?.title,
    campaign?.slug,
    campaign?.organizer?.display_name,
    campaign?.organizer?.legal_name,
  ]
  for (const report of reports) {
    fields.push(report.reason_code, REPORT_REASON_LABELS[report.reason_code], report.details, report.resolution_note)
  }
  return fields
}

function compareAscNullableTimestamp(a: string | null, b: string | null): number {
  const ams = timestampMs(a)
  const bms = timestampMs(b)
  if (ams === null && bms === null) return 0
  if (ams === null) return 1
  if (bms === null) return -1
  return ams - bms
}

function compareDescNullableTimestamp(a: string | null, b: string | null): number {
  const ams = timestampMs(a)
  const bms = timestampMs(b)
  if (ams === null && bms === null) return 0
  if (ams === null) return 1
  if (bms === null) return -1
  return bms - ams
}

/** Filters and sorts unresolved campaign report items deterministically without mutating input. */
export function filterAndSortUnresolvedReports(
  items: readonly AdminReportUnresolvedItem[],
  filters: Pick<AdminReportsFilters, "triage" | "reason" | "q" | "sort">
): AdminReportUnresolvedItem[] {
  const filtered = items.filter((item) => {
    if (filters.triage === "open" && item.open_count <= 0) return false
    if (filters.triage === "awaiting" && !item.isAwaitingOnly) return false
    if (filters.triage === "enforcement" && !item.isEnforcementEligible) return false
    if (filters.reason !== "all" && !item.reasonCodes.includes(filters.reason)) return false
    return matchesSearchFields(buildSearchableFields(item.campaign_id, item.campaign, item.reports), filters.q)
  })

  return [...filtered].sort((a, b) => {
    switch (filters.sort) {
      case "reports_desc": {
        const countDiff = b.reports.length - a.reports.length
        if (countDiff !== 0) return countDiff
        const openDiff = b.open_count - a.open_count
        if (openDiff !== 0) return openDiff
        const oldestDiff = compareAscNullableTimestamp(a.slaReferenceAt, b.slaReferenceAt)
        return oldestDiff !== 0 ? oldestDiff : a.campaign_id.localeCompare(b.campaign_id)
      }
      case "newest": {
        const newestDiff = compareDescNullableTimestamp(a.latestReportAt, b.latestReportAt)
        if (newestDiff !== 0) return newestDiff
        const openDiff = b.open_count - a.open_count
        return openDiff !== 0 ? openDiff : a.campaign_id.localeCompare(b.campaign_id)
      }
      case "oldest":
      default: {
        const aHasOpen = a.open_count > 0
        const bHasOpen = b.open_count > 0
        if (aHasOpen !== bHasOpen) return aHasOpen ? -1 : 1
        const slaDiff = compareAscNullableTimestamp(a.slaReferenceAt, b.slaReferenceAt)
        if (slaDiff !== 0) return slaDiff
        const earliestDiff = compareAscNullableTimestamp(a.earliestReportAt, b.earliestReportAt)
        return earliestDiff !== 0 ? earliestDiff : a.campaign_id.localeCompare(b.campaign_id)
      }
    }
  })
}

/** Filters recently resolved campaign report items by reason and search query (never reporter PII). */
export function filterResolvedReports(
  items: readonly AdminReportResolvedItem[],
  filters: Pick<AdminReportsFilters, "reason" | "q">
): AdminReportResolvedItem[] {
  if (filters.reason === "all" && filters.q.trim().length === 0) return [...items]
  return items.filter((item) => {
    if (filters.reason !== "all" && !item.reasonCodes.includes(filters.reason)) return false
    return matchesSearchFields(buildSearchableFields(item.campaign_id, item.campaign, item.reports), filters.q)
  })
}

/** Slices filtered unresolved campaign report items into a 1-based page window. */
export function paginateAdminReports(
  items: readonly AdminReportUnresolvedItem[],
  requestedPage: number,
  pageSize = UNRESOLVED_CAMPAIGNS_PER_PAGE
): AdminReportsPageSlice {
  const safePageSize = Math.max(1, Math.trunc(pageSize))
  const safeRequestedPage = Number.isFinite(requestedPage) ? Math.max(1, Math.trunc(requestedPage)) : 1
  const totalItems = items.length
  const totalPages = Math.max(1, Math.ceil(totalItems / safePageSize))
  const isOutOfRange = safeRequestedPage > totalPages
  const page = Math.min(safeRequestedPage, totalPages)
  const start = (page - 1) * safePageSize

  return {
    rows: items.slice(start, start + safePageSize),
    page,
    pageSize: safePageSize,
    totalItems,
    totalPages,
    isOutOfRange,
  }
}

// ---------------------------------------------------------------------------
// Safe CSV serializer (UTF-8 BOM, RFC-4180 CRLF, formula neutralization, ZERO reporter PII)
// ---------------------------------------------------------------------------

export const ADMIN_REPORTS_CSV_HEADERS = [
  "section",
  "campaign_id",
  "campaign_slug",
  "campaign_title",
  "campaign_status",
  "open_reports_count",
  "awaiting_organizer_reports_count",
  "resolved_reports_count",
  "reason_labels",
  "earliest_report_at",
  "wait_hours",
  "organizer_display_name",
  "organizer_legal_name",
  "latest_action_taken",
  "latest_handled_at",
  "latest_resolution_note",
] as const

const CSV_FORMULA_TRIGGERS = new Set(["=", "+", "-", "@", "\t", "\r", "\n"])
const CSV_LEADING_IGNORABLE = /[\p{Cc}\p{Cf}\s]/u

/**
 * Neutralizes spreadsheet formula triggers (`=`, `+`, `-`, `@`, `\t`, `\r`, `\n`),
 * including when preceded by whitespace, control characters, or invisible format
 * characters. Safe to pass into `buildCsv` (prefixing `'` prevents double-prefixing).
 */
export function neutralizeReportCsvCell(value: CsvCell): CsvCell {
  if (typeof value !== "string" || value.length === 0) return value
  for (const ch of value) {
    if (CSV_FORMULA_TRIGGERS.has(ch)) return `'${value}`
    if (CSV_LEADING_IGNORABLE.test(ch)) continue
    return value
  }
  return value
}

function formatReasonLabels(reasonCodes: readonly ReportReasonCode[]): string {
  return reasonCodes.map((code) => REPORT_REASON_LABELS[code] ?? code).join("; ")
}

function formatActionLabel(action: CampaignReportActionTaken | null | undefined): string {
  if (!action) return ""
  return REPORT_ACTION_LABELS[action] ?? action
}

/**
 * Serializes campaign reports moderation governance rows (unresolved + resolved)
 * into a UTF-8 BOM, RFC-4180 CRLF, formula-safe CSV string.
 *
 * PRIVACY INVARIANT: Emits ONLY campaign/organizer/moderation governance fields —
 * NEVER emits reporter user IDs, emails, or reporter identities.
 */
export function buildAdminReportsCsv({
  unresolved,
  resolved,
}: {
  unresolved: readonly AdminReportUnresolvedItem[]
  resolved: readonly AdminReportResolvedItem[]
}): string {
  const unresolvedRows: CsvCell[][] = unresolved.map((item) =>
    [
      "unresolved",
      item.campaign_id,
      item.campaign?.slug ?? "",
      item.campaign?.title ?? "",
      item.campaign?.status ?? "",
      item.open_count,
      item.awaiting_count,
      0,
      formatReasonLabels(item.reasonCodes),
      item.earliestReportAt ?? "",
      item.waitHours ?? "",
      item.campaign?.organizer?.display_name ?? "",
      item.campaign?.organizer?.legal_name ?? "",
      formatActionLabel(item.latestHandledReport?.action_taken),
      item.latestHandledReport?.handled_at ?? "",
      item.latestHandledReport?.resolution_note ?? "",
    ].map(neutralizeReportCsvCell)
  )

  const resolvedRows: CsvCell[][] = resolved.map((item) =>
    [
      "resolved",
      item.campaign_id,
      item.campaign?.slug ?? "",
      item.campaign?.title ?? "",
      item.campaign?.status ?? "",
      0,
      0,
      item.reports.length,
      formatReasonLabels(item.reasonCodes),
      item.earliestReportAt ?? "",
      "",
      item.campaign?.organizer?.display_name ?? "",
      item.campaign?.organizer?.legal_name ?? "",
      formatActionLabel(item.latest.action_taken),
      item.latest.handled_at ?? "",
      item.latest.resolution_note ?? "",
    ].map(neutralizeReportCsvCell)
  )

  return buildCsv([[...ADMIN_REPORTS_CSV_HEADERS], ...unresolvedRows, ...resolvedRows], {
    bom: true,
    newline: "\r\n",
  })
}
