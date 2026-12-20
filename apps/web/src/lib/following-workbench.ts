import {
  isPublicPrelaunch,
  isPublicStatus,
  STATUS_LABELS,
  VERIFICATION_LABELS,
  type CampaignType,
  type Db,
} from "./campaigns"
import { buildCsv, csvFilenameSlug, type CsvCell } from "./csv"
import {
  countFollowingByStatus,
  FOLLOWING_STATUS_LABELS,
  isClosingSoon,
  isFollowedEnded,
  isFollowedPrelaunch,
  isValidCampaignSlug,
  loadFollowingImpactReportIds,
  loadFollowingUpdatesStream,
  matchesFollowingStatus,
  parseFollowingStatusFilter,
  type FollowingUpdatesStreamResult,
} from "./following-feed"
import {
  listMyFollowedCampaigns,
  listMyFollowedOrganizers,
  type FollowedCampaign,
  type FollowedOrganizer,
} from "./follows"
import { formatDate, progressPercent } from "./format"
import { isNavigableOrganizerHandle } from "./organizer-handle"
import { ORGANIZER_KIND_LABELS } from "./organizer-profile"

/**
 * Supporter Followed Organizers & Campaign Watchlist Command Center 2.0
 * (`/quan-ly/theo-doi` and `GET /quan-ly/theo-doi/export`, DOS/Give#478).
 *
 * Security, privacy & money invariants:
 * - Strictly caller-authenticated `dbAs(session.accessToken)` ONLY (ZERO `dbService()`).
 * - Reuses `@/lib/following-feed` and `@/lib/follows` so RLS, backers-only update
 *   redaction, bounded fan-out, and handle-only organizer reads remain enforced.
 * - Never exposes `organizer_id`, `user_id`, `campaign_id` in CSV exports, or
 *   non-public/prelaunch `received_amount` / progress totals.
 * - Enforces `isNavigableOrganizerHandle` everywhere (KPI counts, search, UI, CSV)
 *   so reserved or malformed organizer handles are never linked, matched, or exported.
 * - URL parameters use strict allowlists so `requireSession(returnPath)` and
 *   `/auth/login?return_path=...` remain immune to open redirects.
 */

export const FOLLOWING_WORKBENCH_STATUS_FILTERS = ["all", "live", "closing_soon", "prelaunch", "ended"] as const
export type FollowingWorkbenchStatusFilter = (typeof FOLLOWING_WORKBENCH_STATUS_FILTERS)[number]

export const FOLLOWING_WORKBENCH_STATUS_LABELS: Readonly<Record<FollowingWorkbenchStatusFilter, string>> = {
  all: FOLLOWING_STATUS_LABELS.all,
  live: FOLLOWING_STATUS_LABELS.live,
  closing_soon: "Sắp hết hạn",
  prelaunch: FOLLOWING_STATUS_LABELS.prelaunch,
  ended: FOLLOWING_STATUS_LABELS.ended,
}

export const FOLLOWING_TYPE_FILTERS = ["all", "give", "back"] as const
export type FollowingTypeFilter = (typeof FOLLOWING_TYPE_FILTERS)[number]

export const FOLLOWING_TYPE_LABELS: Readonly<Record<FollowingTypeFilter, string>> = {
  all: "Tất cả",
  give: "Từ thiện",
  back: "Dự án sáng tạo",
}

export const FOLLOWING_SUPPORTED_FILTERS = ["all", "yes"] as const
export type FollowingSupportedFilter = (typeof FOLLOWING_SUPPORTED_FILTERS)[number]

export const FOLLOWING_SUPPORTED_LABELS: Readonly<Record<FollowingSupportedFilter, string>> = {
  all: "Tất cả",
  yes: "Đã ủng hộ",
}

export const FOLLOWING_SORT_OPTIONS = ["recent", "closing_soon", "progress_desc", "raised_desc"] as const
export type FollowingSortOption = (typeof FOLLOWING_SORT_OPTIONS)[number]

export const FOLLOWING_SORT_LABELS: Readonly<Record<FollowingSortOption, string>> = {
  recent: "Theo dõi gần nhất",
  closing_soon: "Sắp hết hạn",
  progress_desc: "Tiến độ cao nhất",
  raised_desc: "Số tiền nhận cao nhất",
}

/** Maximum characters retained in the `?q=` keyword filter. */
export const FOLLOWING_MAX_QUERY_LENGTH = 100

/** Maximum followed campaigns loaded per request (matches `list_my_followed_campaigns` cap). */
export const FOLLOWING_WORKBENCH_CAMPAIGN_LIMIT = 100

const CONTROL_CHARS = /[\u0000-\u001F\u007F]/g

const CAMPAIGN_TYPE_DISPLAY_LABELS: Readonly<Record<CampaignType, string>> = {
  give: "Từ thiện",
  back: "Dự án sáng tạo",
}

export interface FollowingWorkbenchFilters {
  status: FollowingWorkbenchStatusFilter
  type: FollowingTypeFilter
  supported: FollowingSupportedFilter
  q: string
  sort: FollowingSortOption
}

export interface FollowingWorkbenchStatusCounts {
  all: number
  live: number
  closing_soon: number
  prelaunch: number
  ended: number
}

export interface FollowingWorkbenchSummary {
  totalCampaigns: number
  liveCount: number
  closingSoonCount: number
  prelaunchCount: number
  endedCount: number
  supportedCount: number
  impactReportReadyCount: number
  totalOrganizers: number
}

export interface FollowingWorkbenchData {
  campaigns: FollowedCampaign[]
  visibleOrganizers: FollowedOrganizer[]
  updatesStream: FollowingUpdatesStreamResult
  impactReportCampaignIds: Set<string>
  summary: FollowingWorkbenchSummary
}

export interface FollowingExportData {
  campaigns: FollowedCampaign[]
  organizers: FollowedOrganizer[]
  totalCampaignsFetched: number
}

// ---------------------------------------------------------------------------
// URL parameter allowlists, parsing & canonical href builders
// ---------------------------------------------------------------------------

function firstParam(value: string | string[] | undefined): string {
  return (Array.isArray(value) ? value[0] : value)?.trim() ?? ""
}

export function isFollowingWorkbenchStatusFilter(value: string): value is FollowingWorkbenchStatusFilter {
  return (FOLLOWING_WORKBENCH_STATUS_FILTERS as readonly string[]).includes(value)
}

export function isFollowingTypeFilter(value: string): value is FollowingTypeFilter {
  return (FOLLOWING_TYPE_FILTERS as readonly string[]).includes(value)
}

export function isFollowingSupportedFilter(value: string): value is FollowingSupportedFilter {
  return (FOLLOWING_SUPPORTED_FILTERS as readonly string[]).includes(value)
}

export function isFollowingSortOption(value: string): value is FollowingSortOption {
  return (FOLLOWING_SORT_OPTIONS as readonly string[]).includes(value)
}

/** Trims, strips control chars, collapses whitespace, and caps keyword length. */
export function normalizeFollowingQuery(raw: string): string {
  return raw.replace(CONTROL_CHARS, " ").trim().replace(/\s+/g, " ").slice(0, FOLLOWING_MAX_QUERY_LENGTH)
}

/**
 * Parses and allowlists `/quan-ly/theo-doi` and `/quan-ly/theo-doi/export` query parameters
 * (`status`, `type`, `supported`, `q`, `sort`), composing cleanly with
 * `parseFollowingStatusFilter`.
 */
export function parseFollowingWorkbenchFilters(
  params: Record<string, string | string[] | undefined>
): FollowingWorkbenchFilters {
  const rawStatus = firstParam(params.status)
  const status: FollowingWorkbenchStatusFilter =
    rawStatus === "closing_soon" ? "closing_soon" : parseFollowingStatusFilter(params)

  const rawType = firstParam(params.type)
  const type: FollowingTypeFilter = isFollowingTypeFilter(rawType) ? rawType : "all"

  const rawSupported = firstParam(params.supported)
  const supported: FollowingSupportedFilter = isFollowingSupportedFilter(rawSupported) ? rawSupported : "all"

  const rawQ = Array.isArray(params.q) ? (params.q[0] ?? "") : (params.q ?? "")
  const q = normalizeFollowingQuery(rawQ)

  const rawSort = firstParam(params.sort)
  const sort: FollowingSortOption = isFollowingSortOption(rawSort) ? rawSort : "recent"

  return { status, type, supported, q, sort }
}

/** True when any narrowing filter (`status`, `type`, `supported`, or `q`) is active. */
export function hasActiveFollowingFilters(
  filters: Pick<FollowingWorkbenchFilters, "status" | "type" | "supported" | "q">
): boolean {
  return filters.status !== "all" || filters.type !== "all" || filters.supported !== "all" || filters.q.length > 0
}

/** True when any campaign-specific filter (`status`, `type`, or `supported`) is active. */
export function hasActiveCampaignOnlyFilters(
  filters: Pick<FollowingWorkbenchFilters, "status" | "type" | "supported">
): boolean {
  return filters.status !== "all" || filters.type !== "all" || filters.supported !== "all"
}

/** True when any filter or non-default sort order is active. */
export function hasActiveFollowingControls(filters: FollowingWorkbenchFilters): boolean {
  return hasActiveFollowingFilters(filters) || filters.sort !== "recent"
}

function buildWorkbenchSearchParams(filters: Partial<FollowingWorkbenchFilters>): URLSearchParams {
  const params = new URLSearchParams()
  if (filters.status && filters.status !== "all" && isFollowingWorkbenchStatusFilter(filters.status)) {
    params.set("status", filters.status)
  }
  if (filters.type && filters.type !== "all" && isFollowingTypeFilter(filters.type)) {
    params.set("type", filters.type)
  }
  if (filters.supported === "yes") {
    params.set("supported", "yes")
  }
  if (typeof filters.q === "string") {
    const cleanQ = normalizeFollowingQuery(filters.q)
    if (cleanQ.length > 0) params.set("q", cleanQ)
  }
  if (filters.sort && filters.sort !== "recent" && isFollowingSortOption(filters.sort)) {
    params.set("sort", filters.sort)
  }
  return params
}

/**
 * Builds a canonical internal `/quan-ly/theo-doi` URL preserving active filters
 * and omitting defaults. Safe for `requireSession(returnPath)` and login redirects.
 */
export function followingWorkbenchHref(filters: Partial<FollowingWorkbenchFilters> = {}): string {
  const query = buildWorkbenchSearchParams(filters).toString()
  return query ? `/quan-ly/theo-doi?${query}` : "/quan-ly/theo-doi"
}

/** Builds a `/quan-ly/theo-doi/export` URL carrying active filters and sort order. */
export function followingExportHref(filters: Partial<FollowingWorkbenchFilters> = {}): string {
  const query = buildWorkbenchSearchParams(filters).toString()
  return query ? `/quan-ly/theo-doi/export?${query}` : "/quan-ly/theo-doi/export"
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

/** Builds a safe ASCII CSV download filename reflecting active scope and VN date. */
export function followingExportFilename(
  filters: Partial<FollowingWorkbenchFilters> = {},
  now: Date = new Date()
): string {
  const parts = ["give-dang-theo-doi"]
  if (filters.status && filters.status !== "all" && isFollowingWorkbenchStatusFilter(filters.status)) {
    parts.push(filters.status.replaceAll("_", "-"))
  }
  if (filters.type && filters.type !== "all" && isFollowingTypeFilter(filters.type)) {
    parts.push(filters.type)
  }
  if (filters.supported === "yes") {
    parts.push("da-ung-ho")
  }
  if (typeof filters.q === "string" && normalizeFollowingQuery(filters.q).length > 0) {
    parts.push("tim-kiem")
  }
  parts.push(vnDateStamp(now))
  return `${csvFilenameSlug(parts.join("-"), "give-dang-theo-doi")}.csv`
}

// ---------------------------------------------------------------------------
// Diacritic-insensitive search, KPI summary, filtering & sorting
// ---------------------------------------------------------------------------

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

function matchesSearchTokens(haystackRaw: string, query: string): boolean {
  const foldedQuery = foldVietnameseSearchText(query)
  if (!foldedQuery) return true
  const haystack = foldVietnameseSearchText(haystackRaw)
  const tokens = foldedQuery.split(" ")
  return tokens.every((token) => haystack.includes(token))
}

export function matchesFollowingWorkbenchStatus(
  campaign: Pick<FollowedCampaign, "status" | "prelaunch_public" | "starts_at" | "ends_at">,
  status: FollowingWorkbenchStatusFilter,
  now: Date = new Date()
): boolean {
  if (status === "closing_soon") {
    return isClosingSoon(campaign, now)
  }
  return matchesFollowingStatus(campaign, status, now)
}

/**
 * Matches a keyword query against campaign title, organizer display name, and
 * navigable organizer handle (never reserved/invalid handles).
 */
export function matchesFollowedCampaignQuery(
  campaign: Pick<FollowedCampaign, "title" | "organizer_display_name" | "organizer_handle">,
  query: string
): boolean {
  const safeHandle = isNavigableOrganizerHandle(campaign.organizer_handle) ? campaign.organizer_handle : null
  const parts = [campaign.title]
  if (campaign.organizer_display_name) parts.push(campaign.organizer_display_name)
  if (safeHandle) parts.push(safeHandle, `@${safeHandle}`)
  return matchesSearchTokens(parts.join(" "), query)
}

/**
 * Matches a keyword query against a navigable organizer's display name and handle.
 */
export function matchesFollowedOrganizerQuery(
  organizer: Pick<FollowedOrganizer, "display_name" | "handle">,
  query: string
): boolean {
  if (!isNavigableOrganizerHandle(organizer.handle)) return false
  return matchesSearchTokens(`${organizer.display_name} ${organizer.handle} @${organizer.handle}`, query)
}

/** Counts followed campaigns across all 5 status tabs (`all`, `live`, `closing_soon`, `prelaunch`, `ended`). */
export function countFollowingWorkbenchByStatus(
  campaigns: readonly FollowedCampaign[],
  now: Date = new Date()
): FollowingWorkbenchStatusCounts {
  const base = countFollowingByStatus(campaigns, now)
  let closingSoon = 0
  for (const campaign of campaigns) {
    if (isClosingSoon(campaign, now)) closingSoon += 1
  }
  return {
    all: base.all,
    live: base.live,
    closing_soon: closingSoon,
    prelaunch: base.prelaunch,
    ended: base.ended,
  }
}

/**
 * Computes the Watchlist Command Center KPI summary across all followed
 * campaigns and navigable followed organizers.
 */
export function computeFollowingSummary(
  campaigns: readonly FollowedCampaign[],
  organizers: readonly FollowedOrganizer[],
  impactReportCampaignIds: ReadonlySet<string> = new Set(),
  now: Date = new Date()
): FollowingWorkbenchSummary {
  const counts = countFollowingWorkbenchByStatus(campaigns, now)
  let supportedCount = 0
  let impactReportReadyCount = 0

  for (const campaign of campaigns) {
    if (campaign.has_supported) supportedCount += 1
    if (isPublicStatus(campaign.status) && impactReportCampaignIds.has(campaign.campaign_id)) {
      impactReportReadyCount += 1
    }
  }

  let totalOrganizers = 0
  for (const organizer of organizers) {
    if (isNavigableOrganizerHandle(organizer.handle)) totalOrganizers += 1
  }

  return {
    totalCampaigns: counts.all,
    liveCount: counts.live,
    closingSoonCount: counts.closing_soon,
    prelaunchCount: counts.prelaunch,
    endedCount: counts.ended,
    supportedCount,
    impactReportReadyCount,
    totalOrganizers,
  }
}

function parseTimestampMs(iso: string | null | undefined): number | null {
  if (typeof iso !== "string" || iso.trim() === "") return null
  const ms = Date.parse(iso)
  return Number.isNaN(ms) ? null : ms
}

function compareFollowedAtDesc(a: FollowedCampaign, b: FollowedCampaign): number {
  const msA = parseTimestampMs(a.followed_at)
  const msB = parseTimestampMs(b.followed_at)
  if (msA !== null && msB !== null && msB !== msA) return msB - msA
  if (msA !== null && msB === null) return -1
  if (msA === null && msB !== null) return 1
  if (a.campaign_id !== b.campaign_id) return a.campaign_id < b.campaign_id ? -1 : 1
  return 0
}

function compareClosingSoon(a: FollowedCampaign, b: FollowedCampaign, nowMs: number): number {
  const aEnds = a.status === "live" ? parseTimestampMs(a.ends_at) : null
  const bEnds = b.status === "live" ? parseTimestampMs(b.ends_at) : null
  const aFutureLive = aEnds !== null && aEnds > nowMs
  const bFutureLive = bEnds !== null && bEnds > nowMs

  if (aFutureLive && bFutureLive && aEnds !== bEnds) return aEnds - bEnds
  if (aFutureLive !== bFutureLive) return aFutureLive ? -1 : 1

  const aLive = a.status === "live"
  const bLive = b.status === "live"
  if (aLive !== bLive) return aLive ? -1 : 1

  return compareFollowedAtDesc(a, b)
}

function compareProgressDesc(a: FollowedCampaign, b: FollowedCampaign): number {
  const aPublic = isPublicStatus(a.status)
  const bPublic = isPublicStatus(b.status)
  if (aPublic !== bPublic) return aPublic ? -1 : 1
  if (!aPublic && !bPublic) return compareFollowedAtDesc(a, b)

  const pctA = progressPercent(a.received_amount, a.goal_amount)
  const pctB = progressPercent(b.received_amount, b.goal_amount)
  if (pctB !== pctA) return pctB - pctA

  const ratioA = a.goal_amount > 0 ? a.received_amount / a.goal_amount : 0
  const ratioB = b.goal_amount > 0 ? b.received_amount / b.goal_amount : 0
  if (ratioB !== ratioA) return ratioB - ratioA

  if (b.received_amount !== a.received_amount) return b.received_amount - a.received_amount
  return compareFollowedAtDesc(a, b)
}

function compareRaisedDesc(a: FollowedCampaign, b: FollowedCampaign): number {
  const aPublic = isPublicStatus(a.status)
  const bPublic = isPublicStatus(b.status)
  if (aPublic !== bPublic) return aPublic ? -1 : 1
  if (!aPublic && !bPublic) return compareFollowedAtDesc(a, b)

  if (b.received_amount !== a.received_amount) return b.received_amount - a.received_amount
  return compareFollowedAtDesc(a, b)
}

/** Filters followed campaigns by status, type, supported, and query, then sorts deterministically. */
export function filterAndSortFollowedCampaigns(
  campaigns: readonly FollowedCampaign[],
  filters: FollowingWorkbenchFilters,
  now: Date = new Date()
): FollowedCampaign[] {
  const filtered = campaigns.filter((campaign) => {
    if (!matchesFollowingWorkbenchStatus(campaign, filters.status, now)) return false
    if (filters.type !== "all" && campaign.type !== filters.type) return false
    if (filters.supported === "yes" && !campaign.has_supported) return false
    if (filters.q && !matchesFollowedCampaignQuery(campaign, filters.q)) return false
    return true
  })

  const nowMs = now.getTime()
  const sorted = [...filtered]
  switch (filters.sort) {
    case "closing_soon":
      sorted.sort((a, b) => compareClosingSoon(a, b, nowMs))
      break
    case "progress_desc":
      sorted.sort(compareProgressDesc)
      break
    case "raised_desc":
      sorted.sort(compareRaisedDesc)
      break
    case "recent":
      sorted.sort(compareFollowedAtDesc)
      break
  }
  return sorted
}

/** Filters followed organizers to strictly navigable handles matching the keyword query. */
export function filterFollowedOrganizers(organizers: readonly FollowedOrganizer[], query: string): FollowedOrganizer[] {
  return organizers.filter(
    (organizer) => isNavigableOrganizerHandle(organizer.handle) && matchesFollowedOrganizerQuery(organizer, query)
  )
}

// ---------------------------------------------------------------------------
// Caller-authenticated data loaders (dbAs ONLY, ZERO dbService)
// ---------------------------------------------------------------------------

const EMPTY_UPDATES_STREAM: FollowingUpdatesStreamResult = {
  updates: [],
  scannedCampaignCount: 0,
  totalPublicCampaignCount: 0,
  failedCampaignCount: 0,
}

/**
 * Loads all data required for `/quan-ly/theo-doi` under the caller's `dbAs` client.
 * Skips secondary updates and impact-report queries when the user follows
 * neither campaigns nor navigable organizers.
 */
export async function loadFollowingWorkbenchData(
  db: Db,
  options: { now?: Date } = {}
): Promise<FollowingWorkbenchData> {
  const now = options.now ?? new Date()
  const [campaigns, organizers] = await Promise.all([
    listMyFollowedCampaigns(db, FOLLOWING_WORKBENCH_CAMPAIGN_LIMIT, 0),
    listMyFollowedOrganizers(db),
  ])

  const visibleOrganizers = organizers.filter((o) => isNavigableOrganizerHandle(o.handle))
  if (campaigns.length === 0 && visibleOrganizers.length === 0) {
    return {
      campaigns,
      visibleOrganizers,
      updatesStream: EMPTY_UPDATES_STREAM,
      impactReportCampaignIds: new Set(),
      summary: computeFollowingSummary(campaigns, visibleOrganizers, new Set(), now),
    }
  }

  const [updatesStream, impactReportCampaignIds] = await Promise.all([
    loadFollowingUpdatesStream(db, campaigns),
    loadFollowingImpactReportIds(db, campaigns),
  ])

  return {
    campaigns,
    visibleOrganizers,
    updatesStream,
    impactReportCampaignIds,
    summary: computeFollowingSummary(campaigns, visibleOrganizers, impactReportCampaignIds, now),
  }
}

/**
 * Loads filtered watchlist rows for `GET /quan-ly/theo-doi/export` under `dbAs`.
 * Organizers are included when no campaign-only filter (`status`, `type`, `supported`)
 * narrows the export exclusively to campaigns.
 */
export async function loadFollowingExportData(
  db: Db,
  filters: FollowingWorkbenchFilters,
  options: { now?: Date } = {}
): Promise<FollowingExportData> {
  const now = options.now ?? new Date()
  const [allCampaigns, allOrganizers] = await Promise.all([
    listMyFollowedCampaigns(db, FOLLOWING_WORKBENCH_CAMPAIGN_LIMIT, 0),
    listMyFollowedOrganizers(db),
  ])

  const campaigns = filterAndSortFollowedCampaigns(allCampaigns, filters, now)
  const organizers = hasActiveCampaignOnlyFilters(filters) ? [] : filterFollowedOrganizers(allOrganizers, filters.q)

  return {
    campaigns,
    organizers,
    totalCampaignsFetched: allCampaigns.length,
  }
}

// ---------------------------------------------------------------------------
// Safe CSV Serializer (UTF-8 BOM, RFC-4180 CRLF, formula neutralization)
// ---------------------------------------------------------------------------

/**
 * Public-facing watchlist CSV columns ONLY.
 * Never exports `campaign_id`, `organizer_id`, `user_id`, private paths, or
 * hidden financial totals for non-public/prelaunch campaigns.
 */
export const FOLLOWING_CSV_HEADERS = [
  "Loại mục",
  "Tên chiến dịch / Người tổ chức",
  "Slug / Handle",
  "Phân loại",
  "Trạng thái",
  "Đã ủng hộ",
  "Đã nhận (VND)",
  "Mục tiêu (VND)",
  "Tiến độ (%)",
  "Ngày kết thúc",
  "Theo dõi từ",
] as const

const FOLLOWING_CSV_FORMULA_TRIGGERS = new Set(["=", "+", "-", "@", "\t", "\r", "\n"])
const FOLLOWING_CSV_LEADING_IGNORABLE = /[\p{Cc}\p{Cf}\s]/u

/**
 * Neutralizes spreadsheet formula triggers (`=`, `+`, `-`, `@`, `\t`, `\r`, `\n`),
 * including values prefixed with whitespace, control characters (`\p{Cc}`), or
 * invisible Unicode format characters (`\p{Cf}`).
 */
export function neutralizeFollowingCsvCell(value: string): string {
  for (const ch of value) {
    if (FOLLOWING_CSV_FORMULA_TRIGGERS.has(ch)) return `'${value}`
    if (FOLLOWING_CSV_LEADING_IGNORABLE.test(ch)) continue
    return value
  }
  return value
}

function safeFormattedDate(iso: string | null | undefined): string {
  if (typeof iso !== "string" || iso.trim() === "" || Number.isNaN(Date.parse(iso))) return ""
  return formatDate(iso)
}

function campaignCsvRow(campaign: FollowedCampaign, now: Date): readonly CsvCell[] {
  const publicLiveOrEnded = isPublicStatus(campaign.status)
  const publicPrelaunch = isPublicPrelaunch(campaign, now)
  const prelaunch = isFollowedPrelaunch(campaign, now)
  const statusLabel = publicPrelaunch ? "Sắp ra mắt" : STATUS_LABELS[campaign.status]

  const raisedVnd: CsvCell = publicLiveOrEnded ? campaign.received_amount : ""
  const goalVnd: CsvCell = publicLiveOrEnded || prelaunch ? campaign.goal_amount : ""
  const progressPct: CsvCell = publicLiveOrEnded ? progressPercent(campaign.received_amount, campaign.goal_amount) : ""
  const endsAt: CsvCell = publicLiveOrEnded || prelaunch ? safeFormattedDate(campaign.ends_at) : ""

  return [
    "Chiến dịch",
    neutralizeFollowingCsvCell(campaign.title),
    neutralizeFollowingCsvCell(campaign.slug),
    CAMPAIGN_TYPE_DISPLAY_LABELS[campaign.type],
    neutralizeFollowingCsvCell(statusLabel),
    campaign.has_supported ? "Đã ủng hộ" : "Chưa ủng hộ",
    raisedVnd,
    goalVnd,
    progressPct,
    neutralizeFollowingCsvCell(endsAt),
    neutralizeFollowingCsvCell(safeFormattedDate(campaign.followed_at)),
  ]
}

function organizerCsvRow(organizer: FollowedOrganizer): readonly CsvCell[] {
  return [
    "Người tổ chức",
    neutralizeFollowingCsvCell(organizer.display_name),
    neutralizeFollowingCsvCell(organizer.handle),
    ORGANIZER_KIND_LABELS[organizer.kind],
    neutralizeFollowingCsvCell(VERIFICATION_LABELS[organizer.verification_status]),
    "",
    "",
    "",
    "",
    "",
    neutralizeFollowingCsvCell(safeFormattedDate(organizer.followed_at)),
  ]
}

/**
 * Serializes followed campaigns and navigable followed organizers into a
 * UTF-8 BOM, RFC-4180 CRLF, formula-neutralized CSV string containing ONLY
 * safe public-facing watchlist fields.
 */
export function buildFollowingWatchlistCsv(
  campaigns: readonly FollowedCampaign[],
  organizers: readonly FollowedOrganizer[],
  now: Date = new Date()
): string {
  const rows: (readonly CsvCell[])[] = [FOLLOWING_CSV_HEADERS]

  for (const campaign of campaigns) {
    if (!isValidCampaignSlug(campaign.slug)) continue
    rows.push(campaignCsvRow(campaign, now))
  }

  for (const organizer of organizers) {
    if (!isNavigableOrganizerHandle(organizer.handle)) continue
    rows.push(organizerCsvRow(organizer))
  }

  return buildCsv(rows, { bom: true, newline: "\r\n" })
}

export { isClosingSoon, isFollowedEnded, isFollowedPrelaunch }
