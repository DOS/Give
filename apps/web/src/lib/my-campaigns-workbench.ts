import { campaignReportHref, isDossierEligibleStatus } from "./campaign-dossier"
import { canDuplicateCampaign } from "./campaign-faqs"
import { listMyWorkspaceCampaigns, type CampaignMemberRole, type WorkspaceCampaign } from "./campaign-members"
import {
  isPublicCampaignVisible,
  isPublicStatus,
  STATUS_LABELS,
  TYPE_LABELS,
  type CampaignStatus,
  type CampaignType,
  type Db,
} from "./campaigns"
import { buildCsv, csvFilenameSlug, type CsvCell } from "./csv"
import {
  dashboardSummaryParts,
  loadOrganizerDashboard,
  type CampaignHealth,
  type OrganizerDashboard,
} from "./organizer-dashboard"
import { SLUG_PATTERN } from "./slug"

/**
 * Organizer Campaign Portfolio Command Center 2.0 data layer
 * (`/quan-ly/chien-dich` and `GET /quan-ly/chien-dich/export`, DOS/Give#477).
 *
 * Security, privacy & money invariants:
 * - Strictly caller-authenticated `dbAs(session.accessToken)` reads ONLY
 *   (ZERO `dbService()`).
 * - Preserves strict `#264` owner-only isolation via `loadOrganizerDashboard`:
 *   co-organizer editors (`role === 'editor'`) never trigger owner-only
 *   financial/fulfillment queries and never see owner-only action counts.
 * - Keyword search (`q`) matches ONLY campaign `title` and `slug` (never
 *   `review_note`, `organizer_id`, or internal metadata).
 * - Public dossier links (`/chien-dich/[slug]/bao-cao`) are strictly gated on
 *   `isDossierEligibleStatus(status)` (`isPublicStatus`) and `SLUG_PATTERN`
 *   (<= 80 chars), never linking to 404 routes for drafts or pre-launch pages.
 * - CSV export emits UTF-8 BOM + RFC-4180 CRLF + formula-neutralized cells
 *   (`=`, `+`, `-`, `@`, `\t`, `\r`, `\n`, including leading whitespace,
 *   control chars `\p{Cc}`, and invisible format chars `\p{Cf}`) with safe
 *   portfolio columns ONLY (never `review_note`, `organizer_id`, or secrets).
 */

export const MY_CAMPAIGN_STATUS_FILTERS = ["all", "needs_action", "live", "draft", "pending", "ended"] as const
export type MyCampaignStatusFilter = (typeof MY_CAMPAIGN_STATUS_FILTERS)[number]

export const MY_CAMPAIGN_STATUS_FILTER_LABELS: Readonly<Record<MyCampaignStatusFilter, string>> = {
  all: "Tất cả",
  needs_action: "Cần xử lý",
  live: "Đang gây quỹ",
  draft: "Bản nháp",
  pending: "Chờ duyệt & cần sửa",
  ended: "Đã kết thúc",
}

export const MY_CAMPAIGN_TYPE_FILTERS = ["all", "give", "back"] as const
export type MyCampaignTypeFilter = (typeof MY_CAMPAIGN_TYPE_FILTERS)[number]

export const MY_CAMPAIGN_TYPE_FILTER_LABELS: Readonly<Record<MyCampaignTypeFilter, string>> = {
  all: "Tất cả loại",
  give: TYPE_LABELS.give,
  back: "Dự án sáng tạo",
}

export const MY_CAMPAIGN_ROLE_FILTERS = ["all", "owner", "editor"] as const
export type MyCampaignRoleFilter = (typeof MY_CAMPAIGN_ROLE_FILTERS)[number]

export const MY_CAMPAIGN_ROLE_FILTER_LABELS: Readonly<Record<MyCampaignRoleFilter, string>> = {
  all: "Tất cả vai trò",
  owner: "Chủ chiến dịch",
  editor: "Đồng tổ chức",
}

export const MY_CAMPAIGN_SORTS = ["newest", "needs_action", "raised_desc", "progress_desc"] as const
export type MyCampaignSort = (typeof MY_CAMPAIGN_SORTS)[number]

export const MY_CAMPAIGN_SORT_LABELS: Readonly<Record<MyCampaignSort, string>> = {
  newest: "Mới nhất",
  needs_action: "Cần xử lý trước",
  raised_desc: "Gây quỹ nhiều nhất",
  progress_desc: "Tiến độ cao nhất",
}

/** Maximum characters retained in the `?q=` campaign search query. */
export const MY_CAMPAIGNS_MAX_QUERY_LENGTH = 100

const CONTROL_CHARS = /[\u0000-\u001F\u007F]/g
const CAMPAIGN_CSV_FORMULA_TRIGGERS = new Set(["=", "+", "-", "@", "\t", "\r", "\n"])
const CAMPAIGN_CSV_LEADING_IGNORABLE = /[\p{Cc}\p{Cf}\s]/u

const PENDING_WORKFLOW_STATUSES: ReadonlySet<CampaignStatus> = new Set(["in_review", "changes_requested", "approved"])
const ENDED_PORTFOLIO_STATUSES: ReadonlySet<CampaignStatus> = new Set([
  "settling",
  "succeeded",
  "failed",
  "closed",
  "suspended",
  "cancelled",
])

export interface MyCampaignsFilters {
  status: MyCampaignStatusFilter
  type: MyCampaignTypeFilter
  role: MyCampaignRoleFilter
  q: string
  sort: MyCampaignSort
}

export interface MyCampaignPortfolioItem {
  campaign: WorkspaceCampaign
  health: CampaignHealth | null
  /** Live raised/pledged VND from `loadOrganizerDashboard`, or `null` when non-public/unavailable. */
  raisedVnd: number | null
  /** Whole-number progress percent (0..100), or `null` when non-public/unavailable. */
  progressPercent: number | null
  /** Number of pending action links for this campaign (respects `#264` owner-only isolation). */
  actionCount: number
  /** True when at least one pending action has `tone === "warning"`. */
  hasWarningActions: boolean
  /** Mirrors `isPublicCampaignVisible(campaign)` (controls public campaign page CTA). */
  isPublicVisible: boolean
  /** Public campaign page href when visible and slug is valid, else `null`. */
  publicHref: string | null
  /** Public Decree 93 dossier href (`/chien-dich/[slug]/bao-cao`) when public-status and slug is valid, else `null`. */
  publicReportHref: string | null
  /** True when caller may duplicate this campaign into a new draft (`canDuplicateCampaign`). */
  canDuplicate: boolean
}

export interface MyCampaignsPortfolioSummary {
  totalCount: number
  ownedCount: number
  editorCount: number
  giveCount: number
  backCount: number
  liveCount: number
  draftCount: number
  pendingCount: number
  changesRequestedCount: number
  /** Combined `draftCount + pendingCount` (draft / in_review / changes_requested / approved). */
  draftAndPendingCount: number
  endedCount: number
  publicCount: number
  /** Number of public campaigns whose live raised VND loaded successfully. */
  raisedAvailableCount: number
  /** Sum of live raised/pledged VND across campaigns with available VND totals. */
  totalRaisedVnd: number
  /** True when `publicCount === 0` or at least one public campaign's raised VND loaded. */
  hasRaisedTotals: boolean
  campaignsNeedingActionCount: number
  totalActionCount: number
  hasWarningActions: boolean
  summaryParts: string[]
}

export interface MyCampaignsWorkbenchData {
  items: MyCampaignPortfolioItem[]
  summary: MyCampaignsPortfolioSummary
  dashboard: OrganizerDashboard
}

// ---------------------------------------------------------------------------
// Filter Parsing, Normalization & Canonical Href Builders
// ---------------------------------------------------------------------------

export function isMyCampaignStatusFilter(value: string): value is MyCampaignStatusFilter {
  return (MY_CAMPAIGN_STATUS_FILTERS as readonly string[]).includes(value)
}

export function isMyCampaignTypeFilter(value: string): value is MyCampaignTypeFilter {
  return (MY_CAMPAIGN_TYPE_FILTERS as readonly string[]).includes(value)
}

export function isMyCampaignRoleFilter(value: string): value is MyCampaignRoleFilter {
  return (MY_CAMPAIGN_ROLE_FILTERS as readonly string[]).includes(value)
}

export function isMyCampaignSort(value: string): value is MyCampaignSort {
  return (MY_CAMPAIGN_SORTS as readonly string[]).includes(value)
}

function firstParam(value: string | string[] | undefined): string {
  return (Array.isArray(value) ? value[0] : value)?.trim() ?? ""
}

/** Trims, strips control chars, collapses whitespace, and caps keyword length. */
export function normalizeMyCampaignsQuery(raw: string): string {
  return raw.replace(CONTROL_CHARS, " ").trim().replace(/\s+/g, " ").slice(0, MY_CAMPAIGNS_MAX_QUERY_LENGTH)
}

/** Parses and allowlists `/quan-ly/chien-dich` and `/quan-ly/chien-dich/export` query parameters. */
export function parseMyCampaignsFilters(params: Record<string, string | string[] | undefined>): MyCampaignsFilters {
  const rawStatus = firstParam(params.status)
  const rawType = firstParam(params.type)
  const rawRole = firstParam(params.role)
  const rawSort = firstParam(params.sort)
  const rawQ = Array.isArray(params.q) ? (params.q[0] ?? "") : (params.q ?? "")

  return {
    status: isMyCampaignStatusFilter(rawStatus) ? rawStatus : "all",
    type: isMyCampaignTypeFilter(rawType) ? rawType : "all",
    role: isMyCampaignRoleFilter(rawRole) ? rawRole : "all",
    q: normalizeMyCampaignsQuery(rawQ),
    sort: isMyCampaignSort(rawSort) ? rawSort : "newest",
  }
}

/** True when any narrowing filter (`status`, `type`, `role`, or `q`) is active. */
export function hasActiveMyCampaignsFilters(
  filters: Pick<MyCampaignsFilters, "status" | "type" | "role" | "q">
): boolean {
  return filters.status !== "all" || filters.type !== "all" || filters.role !== "all" || filters.q.length > 0
}

/** True when any filter or non-default sort option is active in the URL. */
export function hasNonDefaultMyCampaignsParams(filters: MyCampaignsFilters): boolean {
  return hasActiveMyCampaignsFilters(filters) || filters.sort !== "newest"
}

function buildMyCampaignsSearchParams(filters: Partial<MyCampaignsFilters>): URLSearchParams {
  const params = new URLSearchParams()
  if (filters.status && filters.status !== "all" && isMyCampaignStatusFilter(filters.status)) {
    params.set("status", filters.status)
  }
  if (filters.type && filters.type !== "all" && isMyCampaignTypeFilter(filters.type)) {
    params.set("type", filters.type)
  }
  if (filters.role && filters.role !== "all" && isMyCampaignRoleFilter(filters.role)) {
    params.set("role", filters.role)
  }
  if (typeof filters.q === "string") {
    const cleanQ = normalizeMyCampaignsQuery(filters.q)
    if (cleanQ.length > 0) params.set("q", cleanQ)
  }
  if (filters.sort && filters.sort !== "newest" && isMyCampaignSort(filters.sort)) {
    params.set("sort", filters.sort)
  }
  return params
}

/** Builds a canonical `/quan-ly/chien-dich` URL preserving active filters/sort and omitting defaults. */
export function myCampaignsHref(filters: Partial<MyCampaignsFilters> = {}): string {
  const query = buildMyCampaignsSearchParams(filters).toString()
  return query ? `/quan-ly/chien-dich?${query}` : "/quan-ly/chien-dich"
}

/** Builds a canonical `/quan-ly/chien-dich/export` URL carrying active filters/sort. */
export function myCampaignsExportHref(filters: Partial<MyCampaignsFilters> = {}): string {
  const query = buildMyCampaignsSearchParams(filters).toString()
  return query ? `/quan-ly/chien-dich/export?${query}` : "/quan-ly/chien-dich/export"
}

function vnDateStamp(now: Date): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Ho_Chi_Minh",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now)
  const year = parts.find((p) => p.type === "year")?.value ?? "2026"
  const month = parts.find((p) => p.type === "month")?.value ?? "01"
  const day = parts.find((p) => p.type === "day")?.value ?? "01"
  return `${year}-${month}-${day}`
}

/** Builds a safe ASCII CSV download filename reflecting active scope and Vietnam date. */
export function myCampaignsExportFilename(filters: Partial<MyCampaignsFilters> = {}, now = new Date()): string {
  const parts = ["give-chien-dich-cua-toi"]
  if (filters.status && filters.status !== "all" && isMyCampaignStatusFilter(filters.status)) {
    parts.push(filters.status)
  }
  if (filters.type && filters.type !== "all" && isMyCampaignTypeFilter(filters.type)) {
    parts.push(filters.type)
  }
  if (filters.role && filters.role !== "all" && isMyCampaignRoleFilter(filters.role)) {
    parts.push(filters.role)
  }
  if (typeof filters.q === "string" && normalizeMyCampaignsQuery(filters.q).length > 0) {
    parts.push("tim-kiem")
  }
  parts.push(vnDateStamp(now))
  return `${csvFilenameSlug(parts.join("-"), "give-chien-dich-cua-toi")}.csv`
}

// ---------------------------------------------------------------------------
// Classification, Diacritic-Insensitive Search & Deterministic Sorting
// ---------------------------------------------------------------------------

export function isPendingWorkflowStatus(status: CampaignStatus): boolean {
  return PENDING_WORKFLOW_STATUSES.has(status)
}

export function isEndedPortfolioStatus(status: CampaignStatus): boolean {
  return ENDED_PORTFOLIO_STATUSES.has(status)
}

/** Diacritic-insensitive, lowercase normalization for Vietnamese keyword search. */
export function foldVietnameseSearchText(input: string): string {
  return input
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[đĐ]/g, "d")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim()
}

/**
 * Matches a normalized query against campaign `title` and `slug` ONLY
 * (never `review_note`, `organizer_id`, or private metadata).
 */
export function matchesCampaignSearchQuery(
  campaign: Pick<WorkspaceCampaign, "title" | "slug">,
  query: string
): boolean {
  const foldedQuery = foldVietnameseSearchText(query)
  if (!foldedQuery) return true
  const haystack = foldVietnameseSearchText(`${campaign.title} ${campaign.slug}`)
  const tokens = foldedQuery.split(" ")
  return tokens.every((token) => haystack.includes(token))
}

export function matchesCampaignStatusFilter(
  item: Pick<MyCampaignPortfolioItem, "campaign" | "actionCount">,
  status: MyCampaignStatusFilter
): boolean {
  switch (status) {
    case "all":
      return true
    case "needs_action":
      return item.actionCount > 0
    case "live":
      return item.campaign.status === "live"
    case "draft":
      return item.campaign.status === "draft"
    case "pending":
      return isPendingWorkflowStatus(item.campaign.status)
    case "ended":
      return isEndedPortfolioStatus(item.campaign.status)
  }
}

function createdAtMs(iso: string): number {
  const ms = Date.parse(iso)
  return Number.isFinite(ms) ? ms : 0
}

function compareNewest(a: MyCampaignPortfolioItem, b: MyCampaignPortfolioItem): number {
  const diff = createdAtMs(b.campaign.created_at) - createdAtMs(a.campaign.created_at)
  if (diff !== 0) return diff
  return a.campaign.id.localeCompare(b.campaign.id)
}

/** Filters and deterministically sorts portfolio items according to validated URL filters. */
export function filterAndSortMyCampaigns(
  items: readonly MyCampaignPortfolioItem[],
  filters: MyCampaignsFilters
): MyCampaignPortfolioItem[] {
  const filtered = items.filter((item) => {
    if (!matchesCampaignStatusFilter(item, filters.status)) return false
    if (filters.type !== "all" && item.campaign.type !== filters.type) return false
    if (filters.role !== "all" && item.campaign.role !== filters.role) return false
    if (filters.q && !matchesCampaignSearchQuery(item.campaign, filters.q)) return false
    return true
  })

  return filtered.sort((a, b) => {
    switch (filters.sort) {
      case "needs_action": {
        if (b.actionCount !== a.actionCount) return b.actionCount - a.actionCount
        if (b.hasWarningActions !== a.hasWarningActions) return b.hasWarningActions ? 1 : -1
        return compareNewest(a, b)
      }
      case "raised_desc": {
        const aHas = a.raisedVnd !== null
        const bHas = b.raisedVnd !== null
        if (aHas !== bHas) return bHas ? 1 : -1
        if (aHas && bHas && b.raisedVnd! !== a.raisedVnd!) return b.raisedVnd! - a.raisedVnd!
        return compareNewest(a, b)
      }
      case "progress_desc": {
        const aHas = a.progressPercent !== null
        const bHas = b.progressPercent !== null
        if (aHas !== bHas) return bHas ? 1 : -1
        if (aHas && bHas && b.progressPercent! !== a.progressPercent!) {
          return b.progressPercent! - a.progressPercent!
        }
        const aRaised = a.raisedVnd ?? -1
        const bRaised = b.raisedVnd ?? -1
        if (bRaised !== aRaised) return bRaised - aRaised
        return compareNewest(a, b)
      }
      case "newest":
      default:
        return compareNewest(a, b)
    }
  })
}

// ---------------------------------------------------------------------------
// Portfolio Builder & Caller-Authenticated Loader
// ---------------------------------------------------------------------------

function safeNonNegativeAmount(value: number | null | undefined): number {
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : 0
}

function safeNonNegativeInt(value: number | null | undefined): number {
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? Math.trunc(value) : 0
}

function isValidPublicSlug(slug: string): boolean {
  return SLUG_PATTERN.test(slug) && slug.length <= 80
}

/** Pure portfolio model & KPI summary builder over workspace campaigns and organizer dashboard health. */
export function buildMyCampaignsPortfolio(
  campaigns: readonly WorkspaceCampaign[],
  dashboard: OrganizerDashboard,
  now = new Date()
): MyCampaignsWorkbenchData {
  let ownedCount = 0
  let editorCount = 0
  let giveCount = 0
  let backCount = 0
  let liveCount = 0
  let draftCount = 0
  let pendingCount = 0
  let changesRequestedCount = 0
  let endedCount = 0
  let publicCount = 0
  let raisedAvailableCount = 0
  let totalRaisedVnd = 0

  const items: MyCampaignPortfolioItem[] = campaigns.map((campaign) => {
    const health = dashboard.byCampaignId.get(campaign.id) ?? null
    const raisedVnd = health?.raisedAmount != null ? safeNonNegativeAmount(health.raisedAmount) : null
    const progressPercent = health?.progressPercent != null ? safeNonNegativeInt(health.progressPercent) : null
    const actionCount = health?.actions.length ?? 0
    const hasWarningActions = health?.actions.some((action) => action.tone === "warning") ?? false
    const isPublicVisible = isPublicCampaignVisible(campaign, now)
    const validSlug = isValidPublicSlug(campaign.slug)
    const publicHref = isPublicVisible && validSlug ? `/chien-dich/${encodeURIComponent(campaign.slug)}` : null
    const publicReportHref =
      isDossierEligibleStatus(campaign.status) && validSlug ? campaignReportHref(campaign.slug) : null

    if (campaign.role === "owner") ownedCount += 1
    else editorCount += 1

    if (campaign.type === "give") giveCount += 1
    else backCount += 1

    if (campaign.status === "live") liveCount += 1
    else if (campaign.status === "draft") draftCount += 1
    else if (isPendingWorkflowStatus(campaign.status)) {
      pendingCount += 1
      if (campaign.status === "changes_requested") changesRequestedCount += 1
    } else if (isEndedPortfolioStatus(campaign.status)) {
      endedCount += 1
    }

    if (isPublicStatus(campaign.status)) {
      publicCount += 1
      if (raisedVnd !== null) {
        raisedAvailableCount += 1
        totalRaisedVnd += raisedVnd
      }
    }

    return {
      campaign,
      health,
      raisedVnd,
      progressPercent,
      actionCount,
      hasWarningActions,
      isPublicVisible,
      publicHref,
      publicReportHref,
      canDuplicate: canDuplicateCampaign(campaign.role, campaign.status),
    }
  })

  const summaryParts = dashboardSummaryParts(dashboard.summary)
  const hasWarningActions =
    dashboard.summary.totalUnexplainedOutCount > 0 ||
    dashboard.summary.totalUnmatchedCount > 0 ||
    dashboard.summary.totalRefundOwedVnd > 0

  return {
    items,
    summary: {
      totalCount: items.length,
      ownedCount,
      editorCount,
      giveCount,
      backCount,
      liveCount,
      draftCount,
      pendingCount,
      changesRequestedCount,
      draftAndPendingCount: draftCount + pendingCount,
      endedCount,
      publicCount,
      raisedAvailableCount,
      totalRaisedVnd,
      hasRaisedTotals: publicCount === 0 || raisedAvailableCount > 0,
      campaignsNeedingActionCount: dashboard.summary.campaignsNeedingActionCount,
      totalActionCount: dashboard.summary.totalActionCount,
      hasWarningActions,
      summaryParts,
    },
    dashboard,
  }
}

const EMPTY_DASHBOARD: OrganizerDashboard = {
  byCampaignId: new Map(),
  summary: {
    campaignsNeedingActionCount: 0,
    totalActionCount: 0,
    totalUnexplainedOutCount: 0,
    totalUnmatchedCount: 0,
    totalRefundOwedVnd: 0,
    totalPendingFulfillmentCount: 0,
    missingImpactReportCount: 0,
  },
}

/**
 * Loads the signed-in user's campaign portfolio and live organizer health using
 * strictly caller-authenticated `dbAs(session.accessToken)`.
 */
export async function loadMyCampaignsWorkbench(
  db: Db,
  userId: string,
  now = new Date()
): Promise<MyCampaignsWorkbenchData> {
  const campaigns = await listMyWorkspaceCampaigns(db, userId)
  if (campaigns.length === 0) {
    return buildMyCampaignsPortfolio([], EMPTY_DASHBOARD, now)
  }
  const dashboard = await loadOrganizerDashboard(db, campaigns)
  return buildMyCampaignsPortfolio(campaigns, dashboard, now)
}

// ---------------------------------------------------------------------------
// Safe CSV Serializer (UTF-8 BOM, RFC-4180 CRLF, DDE Formula Neutralization)
// ---------------------------------------------------------------------------

/**
 * Safe portfolio CSV columns ONLY:
 * campaign ID, title, slug, type, status, role, goal VND, raised VND,
 * progress %, action count, created_at.
 * Never exports `review_note`, `organizer_id`, story/summary text, or bank/secret data.
 */
export const MY_CAMPAIGNS_CSV_HEADERS = [
  "Mã chiến dịch",
  "Tên chiến dịch",
  "Slug",
  "Loại chiến dịch",
  "Trạng thái",
  "Vai trò",
  "Mục tiêu (VND)",
  "Đã gây quỹ (VND)",
  "Tiến độ (%)",
  "Số việc cần làm",
  "Ngày tạo",
] as const

const ROLE_CSV_LABELS: Readonly<Record<CampaignMemberRole, string>> = {
  owner: "Chủ chiến dịch",
  editor: "Đồng tổ chức",
}

const TYPE_CSV_LABELS: Readonly<Record<CampaignType, string>> = {
  give: TYPE_LABELS.give,
  back: "Dự án sáng tạo",
}

/**
 * Neutralizes spreadsheet formula triggers (`=`, `+`, `-`, `@`, `\t`, `\r`, `\n`),
 * including values prefixed with whitespace, control chars (`\p{Cc}`), or invisible
 * Unicode format chars (`\p{Cf}`).
 */
export function neutralizeCampaignCsvCell(value: string): string {
  for (const ch of value) {
    if (CAMPAIGN_CSV_FORMULA_TRIGGERS.has(ch)) return `'${value}`
    if (CAMPAIGN_CSV_LEADING_IGNORABLE.test(ch)) continue
    return value
  }
  return value
}

/** Formats one portfolio item into a safe, formula-neutralized CSV row. */
export function myCampaignCsvRow(item: MyCampaignPortfolioItem): readonly CsvCell[] {
  const { campaign } = item
  return [
    neutralizeCampaignCsvCell(campaign.id),
    neutralizeCampaignCsvCell(campaign.title),
    neutralizeCampaignCsvCell(campaign.slug),
    neutralizeCampaignCsvCell(TYPE_CSV_LABELS[campaign.type] ?? campaign.type),
    neutralizeCampaignCsvCell(STATUS_LABELS[campaign.status] ?? campaign.status),
    neutralizeCampaignCsvCell(ROLE_CSV_LABELS[campaign.role] ?? campaign.role),
    safeNonNegativeAmount(campaign.goal_amount),
    item.raisedVnd !== null ? safeNonNegativeAmount(item.raisedVnd) : "",
    item.progressPercent !== null ? safeNonNegativeInt(item.progressPercent) : "",
    safeNonNegativeInt(item.actionCount),
    neutralizeCampaignCsvCell(campaign.created_at),
  ]
}

/** Serializes portfolio items into a UTF-8 BOM, RFC-4180 CRLF, formula-safe CSV string. */
export function buildMyCampaignsCsv(items: readonly MyCampaignPortfolioItem[]): string {
  const rows: (readonly CsvCell[])[] = [MY_CAMPAIGNS_CSV_HEADERS, ...items.map(myCampaignCsvRow)]
  return buildCsv(rows, { bom: true, newline: "\r\n" })
}
