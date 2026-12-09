import { ambassadorLinkPath, sanitizeAmbassadorRef, type MyAmbassadorLink } from "./ambassadors"
import { campaignPosterHref, posterBaseOrigin } from "./campaign-poster"
import { isPublicStatus, STATUS_LABELS, TYPE_LABELS, type CampaignStatus, type CampaignType } from "./campaigns"
import { buildCsv, type CsvCell } from "./csv"
import { buildEmbedIframeCode } from "./embed"
import { formatDate, formatDateTime, formatVnd } from "./format"
import { SLUG_PATTERN } from "./slug"

/**
 * Pure, client-safe domain logic for the Peer-to-Peer Ambassador Hub,
 * Growth Kit (`/me/ambassadors`), Printable A4 Ambassador Impact Certificate
 * (`/me/ambassadors/certificate`), and Zero-PII CSV Export
 * (`/me/ambassadors/export`) (DOS/Give#443).
 *
 * Security, privacy & Decree 93 invariants:
 * - Client-safe: never imports server-only modules or Supabase clients.
 * - Zero donor PII: works strictly with net matched aggregate counts and VND
 *   totals returned by `give.list_my_ambassador_links()` (already net of
 *   refunds in SQL); never handles donor names, emails, or transfer codes.
 * - Strict URL gating:
 *   - Printable A4/A5 poster links (`posterA4Href`, `posterA5Href`) are
 *     emitted ONLY when `campaign_status === "live"` and the slug is valid.
 *   - Public statement verification links, campaign links, share URLs, and
 *     XSS-escaped `<iframe>` embed snippets are emitted ONLY when
 *     `isPublicStatus(campaign_status) && isValidCampaignSlug(campaign_slug)`.
 * - Strict certificate unlock: unlocks ONLY when `totalMatchedVnd > 0` AND
 *   `totalMatchedCount > 0`.
 * - CSV export emits UTF-8 BOM + RFC-4180 DDE-neutralized cells via `buildCsv`.
 */

const COUNT = new Intl.NumberFormat("vi-VN")

export const AMBASSADOR_HUB_STATUS_FILTERS = ["all", "live", "ended", "other"] as const
export type AmbassadorHubStatusFilter = (typeof AMBASSADOR_HUB_STATUS_FILTERS)[number]

export const AMBASSADOR_HUB_STATUS_LABELS: Record<AmbassadorHubStatusFilter, string> = {
  all: "Tất cả",
  live: "Đang gây quỹ",
  ended: "Đã kết thúc",
  other: "Chờ mở / Khác",
}

export const AMBASSADOR_HUB_TYPE_FILTERS = ["all", "give", "back"] as const
export type AmbassadorHubTypeFilter = (typeof AMBASSADOR_HUB_TYPE_FILTERS)[number]

export const AMBASSADOR_HUB_TYPE_LABELS: Record<AmbassadorHubTypeFilter, string> = {
  all: "Tất cả",
  give: "Từ thiện",
  back: "Dự án sáng tạo",
}

export const AMBASSADOR_HUB_SORTS = ["impact", "count", "newest"] as const
export type AmbassadorHubSort = (typeof AMBASSADOR_HUB_SORTS)[number]

export const AMBASSADOR_HUB_SORT_LABELS: Record<AmbassadorHubSort, string> = {
  impact: "Tổng tiền lan tỏa",
  count: "Lượt đã đối soát",
  newest: "Mới tạo nhất",
}

export interface AmbassadorHubFilters {
  status: AmbassadorHubStatusFilter
  type: AmbassadorHubTypeFilter
  sort: AmbassadorHubSort
}

export const DEFAULT_AMBASSADOR_HUB_FILTERS: AmbassadorHubFilters = {
  status: "all",
  type: "all",
  sort: "impact",
}

export const AMBASSADOR_CERTIFICATE_DISCLAIMER =
  "Chứng nhận ghi nhận đóng góp lan tỏa này chỉ tổng hợp các khoản ủng hộ đã được đối soát thực tế (đã trừ hoàn tiền) gắn với liên kết đồng hành (?ref=) trên sổ cái minh bạch Give theo tinh thần công khai Nghị định 93/2021/NĐ-CP. Đây không phải hóa đơn tài chính, hóa đơn giá trị gia tăng (VAT), chứng từ khấu trừ thuế hay xác nhận chuyển tiền cá nhân của đại sứ. Give không giữ tiền và không công bố thông tin cá nhân người ủng hộ."

export const AMBASSADOR_CERTIFICATE_FOOTER =
  "give.vn · Ghi nhận lan tỏa từ sổ cái đối soát thực tế · Không chứa thông tin cá nhân người ủng hộ"

export const AMBASSADOR_NON_PUBLIC_NOTE =
  "Chiến dịch hiện không ở trạng thái công khai nên liên kết chia sẻ, sao kê công khai và mã nhúng đang được ẩn."

export const AMBASSADOR_NON_LIVE_POSTER_NOTE = "Poster in khổ A4/A5 chỉ khả dụng khi chiến dịch đang gây quỹ."

const ENDED_PUBLIC_STATUSES: ReadonlySet<CampaignStatus> = new Set(["settling", "succeeded", "failed", "closed"])

function firstParam(value: string | string[] | undefined): string {
  return (Array.isArray(value) ? value[0] : value)?.trim().toLowerCase() ?? ""
}

function safeNonNegativeInt(value: unknown): number {
  const n = typeof value === "number" ? value : Number(value ?? 0)
  return Number.isFinite(n) && n > 0 ? Math.trunc(n) : 0
}

/** Validates a campaign slug against Give's database rules (`^[a-z0-9]+(-[a-z0-9]+)*$`, max 80 chars). */
export function isValidCampaignSlug(slug: string | null | undefined): slug is string {
  return typeof slug === "string" && slug.length > 0 && slug.length <= 80 && SLUG_PATTERN.test(slug)
}

/** Groups a campaign lifecycle status into the hub's status filter buckets. */
export function ambassadorStatusBucket(status: CampaignStatus): Exclude<AmbassadorHubStatusFilter, "all"> {
  if (status === "live") return "live"
  if (ENDED_PUBLIC_STATUSES.has(status)) return "ended"
  return "other"
}

/** Fail-open parser for `/me/ambassadors` query parameters (`status`, `type`, `sort`). */
export function parseAmbassadorHubFilters(
  params: Record<string, string | string[] | undefined> = {}
): AmbassadorHubFilters {
  const rawStatus = firstParam(params.status)
  const rawType = firstParam(params.type)
  const rawSort = firstParam(params.sort)

  const status: AmbassadorHubStatusFilter = (AMBASSADOR_HUB_STATUS_FILTERS as readonly string[]).includes(rawStatus)
    ? (rawStatus as AmbassadorHubStatusFilter)
    : DEFAULT_AMBASSADOR_HUB_FILTERS.status

  const type: AmbassadorHubTypeFilter = (AMBASSADOR_HUB_TYPE_FILTERS as readonly string[]).includes(rawType)
    ? (rawType as AmbassadorHubTypeFilter)
    : DEFAULT_AMBASSADOR_HUB_FILTERS.type

  const sort: AmbassadorHubSort = (AMBASSADOR_HUB_SORTS as readonly string[]).includes(rawSort)
    ? (rawSort as AmbassadorHubSort)
    : DEFAULT_AMBASSADOR_HUB_FILTERS.sort

  return { status, type, sort }
}

/** True when any filter or sort differs from the default hub state. */
export function hasActiveAmbassadorHubFilters(filters: AmbassadorHubFilters): boolean {
  return (
    filters.status !== DEFAULT_AMBASSADOR_HUB_FILTERS.status ||
    filters.type !== DEFAULT_AMBASSADOR_HUB_FILTERS.type ||
    filters.sort !== DEFAULT_AMBASSADOR_HUB_FILTERS.sort
  )
}

/** Counts active filter/sort dimensions for the active-filter bar. */
export function countActiveAmbassadorHubFilters(filters: AmbassadorHubFilters): number {
  let count = 0
  if (filters.status !== DEFAULT_AMBASSADOR_HUB_FILTERS.status) count += 1
  if (filters.type !== DEFAULT_AMBASSADOR_HUB_FILTERS.type) count += 1
  if (filters.sort !== DEFAULT_AMBASSADOR_HUB_FILTERS.sort) count += 1
  return count
}

function buildFilterSearchParams(filters: Partial<AmbassadorHubFilters> = {}): URLSearchParams {
  const params = new URLSearchParams()
  if (filters.status && filters.status !== DEFAULT_AMBASSADOR_HUB_FILTERS.status) {
    params.set("status", filters.status)
  }
  if (filters.type && filters.type !== DEFAULT_AMBASSADOR_HUB_FILTERS.type) {
    params.set("type", filters.type)
  }
  if (filters.sort && filters.sort !== DEFAULT_AMBASSADOR_HUB_FILTERS.sort) {
    params.set("sort", filters.sort)
  }
  return params
}

/** Canonical `/me/ambassadors` href omitting default filter values. */
export function ambassadorHubHref(filters: Partial<AmbassadorHubFilters> = {}): string {
  const qs = buildFilterSearchParams(filters).toString()
  return qs ? `/me/ambassadors?${qs}` : "/me/ambassadors"
}

/** Canonical `/me/ambassadors/export` href preserving active filters. */
export function ambassadorHubExportHref(filters: Partial<AmbassadorHubFilters> = {}): string {
  const qs = buildFilterSearchParams(filters).toString()
  return qs ? `/me/ambassadors/export?${qs}` : "/me/ambassadors/export"
}

/** Safe ASCII download filename for `/me/ambassadors/export`. */
export function ambassadorHubExportFilename(filters: Partial<AmbassadorHubFilters> = {}): string {
  const parts = ["give", "dai-su-lan-toa"]
  if (filters.status && filters.status !== "all") parts.push(filters.status)
  if (filters.type && filters.type !== "all") parts.push(filters.type)
  return `${parts.join("-")}.csv`
}

function compareCreatedDesc(a: MyAmbassadorLink, b: MyAmbassadorLink): number {
  const ta = Date.parse(a.created_at)
  const tb = Date.parse(b.created_at)
  if (Number.isFinite(ta) && Number.isFinite(tb) && ta !== tb) return tb - ta
  if (a.created_at !== b.created_at) return b.created_at.localeCompare(a.created_at)
  return a.ref_code.localeCompare(b.ref_code)
}

/** Filters and deterministically sorts ambassador links according to hub filters. */
export function filterAndSortAmbassadorLinks(
  links: readonly MyAmbassadorLink[],
  filters: AmbassadorHubFilters = DEFAULT_AMBASSADOR_HUB_FILTERS
): MyAmbassadorLink[] {
  const filtered = links.filter((link) => {
    if (filters.status !== "all" && ambassadorStatusBucket(link.campaign_status) !== filters.status) {
      return false
    }
    if (filters.type !== "all" && link.campaign_type !== filters.type) {
      return false
    }
    return true
  })

  return [...filtered].sort((a, b) => {
    const aVnd = safeNonNegativeInt(a.matched_total_vnd)
    const bVnd = safeNonNegativeInt(b.matched_total_vnd)
    const aCount = safeNonNegativeInt(a.matched_count)
    const bCount = safeNonNegativeInt(b.matched_count)

    if (filters.sort === "count") {
      if (bCount !== aCount) return bCount - aCount
      if (bVnd !== aVnd) return bVnd - aVnd
      return compareCreatedDesc(a, b)
    }
    if (filters.sort === "newest") {
      return compareCreatedDesc(a, b)
    }
    // Default: "impact" (highest net matched VND first)
    if (bVnd !== aVnd) return bVnd - aVnd
    if (bCount !== aCount) return bCount - aCount
    return compareCreatedDesc(a, b)
  })
}

export interface AmbassadorHubSummary {
  totalLinks: number
  liveLinksCount: number
  endedLinksCount: number
  otherLinksCount: number
  giveLinksCount: number
  backLinksCount: number
  leaderboardVisibleCount: number
  activeMatchedLinksCount: number
  totalMatchedCount: number
  totalMatchedVnd: number
  giveMatchedCount: number
  giveMatchedVnd: number
  backMatchedCount: number
  backMatchedVnd: number
  certificateEligible: boolean
}

/** Strict unlock gate for `/me/ambassadors/certificate`: requires BOTH positive VND and positive matched count. */
export function isAmbassadorCertificateEligible(summary: {
  totalMatchedVnd: number
  totalMatchedCount: number
}): boolean {
  return (
    Number.isFinite(summary.totalMatchedVnd) &&
    summary.totalMatchedVnd > 0 &&
    Number.isFinite(summary.totalMatchedCount) &&
    summary.totalMatchedCount > 0
  )
}

/** Aggregates verified KPIs across all of the caller's ambassador links. */
export function summarizeAmbassadorHub(links: readonly MyAmbassadorLink[]): AmbassadorHubSummary {
  let liveLinksCount = 0
  let endedLinksCount = 0
  let otherLinksCount = 0
  let giveLinksCount = 0
  let backLinksCount = 0
  let leaderboardVisibleCount = 0
  let activeMatchedLinksCount = 0
  let totalMatchedCount = 0
  let totalMatchedVnd = 0
  let giveMatchedCount = 0
  let giveMatchedVnd = 0
  let backMatchedCount = 0
  let backMatchedVnd = 0

  for (const link of links) {
    const bucket = ambassadorStatusBucket(link.campaign_status)
    if (bucket === "live") liveLinksCount += 1
    else if (bucket === "ended") endedLinksCount += 1
    else otherLinksCount += 1

    const count = safeNonNegativeInt(link.matched_count)
    const vnd = safeNonNegativeInt(link.matched_total_vnd)

    if (link.campaign_type === "back") {
      backLinksCount += 1
      backMatchedCount += count
      backMatchedVnd += vnd
    } else {
      giveLinksCount += 1
      giveMatchedCount += count
      giveMatchedVnd += vnd
    }

    if (link.show_on_leaderboard) leaderboardVisibleCount += 1
    if (count > 0 && vnd > 0) activeMatchedLinksCount += 1
    totalMatchedCount += count
    totalMatchedVnd += vnd
  }

  return {
    totalLinks: links.length,
    liveLinksCount,
    endedLinksCount,
    otherLinksCount,
    giveLinksCount,
    backLinksCount,
    leaderboardVisibleCount,
    activeMatchedLinksCount,
    totalMatchedCount,
    totalMatchedVnd,
    giveMatchedCount,
    giveMatchedVnd,
    backMatchedCount,
    backMatchedVnd,
    certificateEligible: isAmbassadorCertificateEligible({ totalMatchedVnd, totalMatchedCount }),
  }
}

export interface AmbassadorShareTemplates {
  facebook: string
  zalo: string
}

/**
 * Builds honest, ready-to-paste Vietnamese Facebook & Zalo share templates for
 * a publicly visible campaign with a validated `?ref=` link.
 */
export function buildAmbassadorShareTemplates(input: {
  campaignTitle: string
  campaignType: CampaignType
  campaignStatus: CampaignStatus
  displayName: string
  shareUrl: string
  statementUrl: string
}): AmbassadorShareTemplates {
  const title = input.campaignTitle.replace(/\s+/g, " ").trim()
  const name = input.displayName.replace(/\s+/g, " ").trim()
  const isGive = input.campaignType === "give"
  const isLive = input.campaignStatus === "live"

  if (isLive) {
    const actionLine = isGive
      ? `Mình (${name}) đang đồng hành lan tỏa chiến dịch từ thiện “${title}” trên Give.`
      : `Mình (${name}) đang đồng hành lan tỏa dự án sáng tạo “${title}” trên Give.`
    const transparencyLine = isGive
      ? "Tiền ủng hộ đi thẳng tới tài khoản nhận của chiến dịch và có sao kê công khai đối chiếu theo từng mã ủng hộ."
      : "Mọi khoản cam kết và tiến độ dự án đều được theo dõi minh bạch, kèm sao kê công khai trên Give."

    const facebook = [
      actionLine,
      transparencyLine,
      `Xem chi tiết và chung tay tại đây: ${input.shareUrl}`,
      `Đối chiếu sao kê công khai: ${input.statementUrl}`,
    ].join("\n\n")

    const zalo = `${actionLine} Mọi khoản đều có sao kê công khai trên Give. Xem & chung tay tại: ${input.shareUrl}`
    return { facebook, zalo }
  }

  const endedLine = isGive
    ? `Cảm ơn mọi người đã cùng mình (${name}) lan tỏa chiến dịch từ thiện “${title}” trên Give.`
    : `Cảm ơn mọi người đã cùng mình (${name}) đồng hành lan tỏa dự án “${title}” trên Give.`

  const facebook = [
    endedLine,
    `Xem tổng hợp chiến dịch tại: ${input.shareUrl}`,
    `Theo dõi sao kê công khai & giải ngân tại: ${input.statementUrl}`,
  ].join("\n\n")

  const zalo = `${endedLine} Xem cập nhật và sao kê công khai tại: ${input.statementUrl}`
  return { facebook, zalo }
}

export interface AmbassadorKitItem {
  link: MyAmbassadorLink
  matchedCount: number
  matchedTotalVnd: number
  cleanRefCode: string | null
  isPublicCampaign: boolean
  isLiveCampaign: boolean
  campaignPath: string | null
  sharePath: string | null
  shareUrl: string | null
  statementPath: string | null
  statementUrl: string | null
  posterA4Href: string | null
  posterA5Href: string | null
  posterA4Url: string | null
  embedCode: string | null
  templates: AmbassadorShareTemplates | null
  createdAtText: string
}

/**
 * Builds the Growth Kit view-model for a single ambassador link with strict
 * public/live URL gating and XSS-escaped embed snippet generation.
 */
export function buildAmbassadorKitItem(link: MyAmbassadorLink, origin?: string): AmbassadorKitItem {
  const baseOrigin = posterBaseOrigin(origin)
  const cleanRefCode = sanitizeAmbassadorRef(link.ref_code)
  const validSlug = isValidCampaignSlug(link.campaign_slug)
  const isPublicCampaign = isPublicStatus(link.campaign_status) && validSlug
  const isLiveCampaign = link.campaign_status === "live" && validSlug

  const campaignPath = isPublicCampaign ? `/campaigns/${encodeURIComponent(link.campaign_slug)}` : null
  const sharePath = isPublicCampaign && cleanRefCode ? ambassadorLinkPath(link.campaign_slug, cleanRefCode) : null
  const shareUrl = sharePath ? `${baseOrigin}${sharePath}` : null

  const statementPath = isPublicCampaign ? `/campaigns/${encodeURIComponent(link.campaign_slug)}/statement` : null
  const statementUrl = statementPath ? `${baseOrigin}${statementPath}` : null

  const posterA4Href =
    isLiveCampaign && cleanRefCode
      ? campaignPosterHref(link.campaign_slug, { refCode: cleanRefCode, size: "a4" })
      : null
  const posterA5Href =
    isLiveCampaign && cleanRefCode
      ? campaignPosterHref(link.campaign_slug, { refCode: cleanRefCode, size: "a5" })
      : null
  const posterA4Url = posterA4Href ? `${baseOrigin}${posterA4Href}` : null

  const embedCode =
    isPublicCampaign && cleanRefCode
      ? buildEmbedIframeCode({
          slug: link.campaign_slug,
          title: link.campaign_title,
          origin: baseOrigin,
          ref: cleanRefCode,
        })
      : null

  const templates =
    shareUrl && statementUrl
      ? buildAmbassadorShareTemplates({
          campaignTitle: link.campaign_title,
          campaignType: link.campaign_type,
          campaignStatus: link.campaign_status,
          displayName: link.display_name,
          shareUrl,
          statementUrl,
        })
      : null

  const createdAtText =
    link.created_at && !Number.isNaN(Date.parse(link.created_at)) ? formatDate(link.created_at) : "—"

  return {
    link,
    matchedCount: safeNonNegativeInt(link.matched_count),
    matchedTotalVnd: safeNonNegativeInt(link.matched_total_vnd),
    cleanRefCode,
    isPublicCampaign,
    isLiveCampaign,
    campaignPath,
    sharePath,
    shareUrl,
    statementPath,
    statementUrl,
    posterA4Href,
    posterA5Href,
    posterA4Url,
    embedCode,
    templates,
    createdAtText,
  }
}

export interface AmbassadorCertificateRow {
  campaignId: string
  campaignTitle: string
  campaignType: CampaignType
  campaignTypeLabel: string
  campaignStatus: CampaignStatus
  campaignStatusLabel: string
  displayName: string
  refCode: string
  matchedCount: number
  matchedTotalVnd: number
  sharePercent: number
  isPublicCampaign: boolean
  campaignPath: string | null
  statementPath: string | null
  statementUrl: string | null
  createdAtText: string
}

export interface AmbassadorCertificateModel {
  eligible: boolean
  holderDisplayName: string
  distinctAmbassadorNames: string[]
  generatedAtIso: string
  generatedAtText: string
  earliestLinkAtText: string | null
  summary: AmbassadorHubSummary
  verifiedRows: AmbassadorCertificateRow[]
  disclaimer: string
  footerNote: string
}

function sharePercent(part: number, total: number): number {
  if (!(part > 0) || !(total > 0)) return 0
  return Math.min(100, Math.round((part / total) * 100))
}

/**
 * Builds the Printable A4 Ambassador Impact Certificate view-model.
 * Strictly unlocks ONLY when `totalMatchedVnd > 0 && totalMatchedCount > 0`.
 * Verified rows include only campaigns with positive matched count and VND,
 * with public statement verification links strictly gated on `isPublicStatus`
 * and `SLUG_PATTERN`.
 */
export function buildAmbassadorCertificateModel(input: {
  links: readonly MyAmbassadorLink[]
  holderFallbackName?: string | null
  generatedAt?: Date
  origin?: string
}): AmbassadorCertificateModel {
  const generatedAt = input.generatedAt ?? new Date()
  const baseOrigin = posterBaseOrigin(input.origin)
  const summary = summarizeAmbassadorHub(input.links)

  const verifiedSorted = filterAndSortAmbassadorLinks(
    input.links.filter(
      (link) => safeNonNegativeInt(link.matched_count) > 0 && safeNonNegativeInt(link.matched_total_vnd) > 0
    ),
    { status: "all", type: "all", sort: "impact" }
  )

  const distinctNames: string[] = []
  const seenNames = new Set<string>()
  for (const link of verifiedSorted) {
    const trimmed = link.display_name.trim()
    if (trimmed && !seenNames.has(trimmed)) {
      seenNames.add(trimmed)
      distinctNames.push(trimmed)
    }
  }

  const fallbackName = input.holderFallbackName?.trim() ?? ""
  const holderDisplayName = distinctNames[0] || fallbackName || "Đại sứ lan tỏa Give"

  let earliestMs = Number.POSITIVE_INFINITY
  let earliestIso: string | null = null
  for (const link of verifiedSorted) {
    const ts = Date.parse(link.created_at)
    if (Number.isFinite(ts) && ts < earliestMs) {
      earliestMs = ts
      earliestIso = link.created_at
    }
  }

  const verifiedRows: AmbassadorCertificateRow[] = verifiedSorted.map((link) => {
    const validSlug = isValidCampaignSlug(link.campaign_slug)
    const isPublicCampaign = isPublicStatus(link.campaign_status) && validSlug
    const matchedCount = safeNonNegativeInt(link.matched_count)
    const matchedTotalVnd = safeNonNegativeInt(link.matched_total_vnd)
    const campaignPath = isPublicCampaign ? `/campaigns/${encodeURIComponent(link.campaign_slug)}` : null
    const statementPath = isPublicCampaign ? `/campaigns/${encodeURIComponent(link.campaign_slug)}/statement` : null
    const statementUrl = statementPath ? `${baseOrigin}${statementPath}` : null

    return {
      campaignId: link.campaign_id,
      campaignTitle: link.campaign_title,
      campaignType: link.campaign_type,
      campaignTypeLabel: TYPE_LABELS[link.campaign_type] ?? TYPE_LABELS.give,
      campaignStatus: link.campaign_status,
      campaignStatusLabel: STATUS_LABELS[link.campaign_status] ?? link.campaign_status,
      displayName: link.display_name,
      refCode: link.ref_code,
      matchedCount,
      matchedTotalVnd,
      sharePercent: sharePercent(matchedTotalVnd, summary.totalMatchedVnd),
      isPublicCampaign,
      campaignPath,
      statementPath,
      statementUrl,
      createdAtText: link.created_at && !Number.isNaN(Date.parse(link.created_at)) ? formatDate(link.created_at) : "—",
    }
  })

  return {
    eligible: summary.certificateEligible,
    holderDisplayName,
    distinctAmbassadorNames: distinctNames,
    generatedAtIso: generatedAt.toISOString(),
    generatedAtText: formatDateTime(generatedAt.toISOString()),
    earliestLinkAtText: earliestIso ? formatDate(earliestIso) : null,
    summary,
    verifiedRows,
    disclaimer: AMBASSADOR_CERTIFICATE_DISCLAIMER,
    footerNote: AMBASSADOR_CERTIFICATE_FOOTER,
  }
}

export const AMBASSADOR_CSV_HEADERS: readonly string[] = [
  "Chiến dịch",
  "Loại",
  "Trạng thái",
  "Tên hiển thị đại sứ",
  "Mã liên kết (?ref)",
  "Hiển thị bảng xếp hạng",
  "Lượt đã đối soát",
  "Tổng đã lan tỏa (VND)",
  "Liên kết chia sẻ",
  "Liên kết sao kê công khai",
  "Liên kết poster A4",
  "Ngày tạo (VN)",
]

/**
 * Serializes the caller's ambassador links into a zero-PII, UTF-8 BOM,
 * RFC-4180 DDE-neutralized CSV via `buildCsv`.
 * Strictly gates public/statement URLs on `isPublicStatus && SLUG_PATTERN`,
 * and poster URLs on `campaign_status === "live" && SLUG_PATTERN`.
 */
export function buildAmbassadorLinksCsv(links: readonly MyAmbassadorLink[], options: { origin?: string } = {}): string {
  const rows: CsvCell[][] = [AMBASSADOR_CSV_HEADERS.slice()]

  for (const link of links) {
    const kit = buildAmbassadorKitItem(link, options.origin)
    const createdText =
      link.created_at && !Number.isNaN(Date.parse(link.created_at)) ? formatDateTime(link.created_at) : ""

    rows.push([
      link.campaign_title,
      TYPE_LABELS[link.campaign_type] ?? link.campaign_type,
      STATUS_LABELS[link.campaign_status] ?? link.campaign_status,
      link.display_name,
      kit.cleanRefCode ?? link.ref_code,
      link.show_on_leaderboard ? "Có" : "Không",
      kit.matchedCount,
      kit.matchedTotalVnd,
      kit.shareUrl ?? "",
      kit.statementUrl ?? "",
      kit.posterA4Url ?? "",
      createdText,
    ])
  }

  return buildCsv(rows, { bom: true })
}

/** Concise Vietnamese description of active hub filters (for summaries and screen readers). */
export function ambassadorHubFilterScopeLabel(filters: AmbassadorHubFilters): string {
  const parts: string[] = []
  if (filters.status !== "all") parts.push(AMBASSADOR_HUB_STATUS_LABELS[filters.status])
  if (filters.type !== "all") parts.push(AMBASSADOR_HUB_TYPE_LABELS[filters.type])
  if (parts.length === 0) return "Tất cả liên kết đồng hành"
  return parts.join(" · ")
}

/** Formats a share ratio honestly (`<1%` for small positive shares). */
export function formatAmbassadorSharePercent(amountVnd: number, percent: number): string {
  if (amountVnd <= 0) return "0%"
  if (percent === 0) return "<1%"
  return `${percent}%`
}

export function formatAmbassadorCount(value: number): string {
  return COUNT.format(safeNonNegativeInt(value))
}

export function formatAmbassadorVnd(value: number): string {
  return formatVnd(safeNonNegativeInt(value))
}
