import {
  DEFAULT_DISCOVERY,
  discoveryHref,
  type CampaignType,
  type DiscoveryFilters,
  type DiscoveryStatus,
  type ListedCampaign,
} from "@/lib/campaigns"
import { filterSampleCampaigns, normalizeVietnameseSearch, type DemoCampaignDataset } from "@/lib/demo-campaign"
import type { PublicSponsorMatchBadge } from "@/lib/sponsor-matching"

export interface ExploreTrustFilters {
  /** Only campaigns with an active 1:1 corporate sponsor matching round (`match=1`). */
  match: boolean
  /** Only campaigns with automated <60s Tingee bank reconciliation (`realtime=1`). */
  realtime: boolean
}

export type ExploreTrustFilterKey = keyof ExploreTrustFilters

export const DEFAULT_EXPLORE_TRUST_FILTERS: ExploreTrustFilters = {
  match: false,
  realtime: false,
}

export const EXPLORE_TRUST_FILTER_OPTIONS: readonly {
  key: ExploreTrustFilterKey
  param: ExploreTrustFilterKey
  label: string
  removeAriaLabel: string
}[] = [
  {
    key: "match",
    param: "match",
    label: "Đang đối ứng 1:1",
    removeAriaLabel: "Bỏ lọc Đang đối ứng 1:1",
  },
  {
    key: "realtime",
    param: "realtime",
    label: "Đối soát tự động <60 giây",
    removeAriaLabel: "Bỏ lọc Đối soát tự động <60 giây",
  },
] as const

export type ExploreHrefFilters = Partial<DiscoveryFilters> & Partial<ExploreTrustFilters>

function firstSearchParam(value: string | string[] | undefined): string {
  return (Array.isArray(value) ? value[0] : value) ?? ""
}

function parseTruthyFlag(value: string | string[] | undefined): boolean {
  const raw = firstSearchParam(value).trim().toLowerCase()
  return raw === "1" || raw === "true"
}

/**
 * Parses high-trust quick-filter query params (`match=1`, `realtime=1`) on
 * `/chien-dich`. Any unknown or falsey value falls back to `false`.
 */
export function parseExploreTrustFilters(params: Record<string, string | string[] | undefined>): ExploreTrustFilters {
  return {
    match: parseTruthyFlag(params.match),
    realtime: parseTruthyFlag(params.realtime),
  }
}

export function hasActiveTrustFilter(trust: ExploreTrustFilters): boolean {
  return trust.match || trust.realtime
}

export function countActiveTrustFilters(trust: ExploreTrustFilters): number {
  return (trust.match ? 1 : 0) + (trust.realtime ? 1 : 0)
}

/**
 * Builds a `/chien-dich` URL preserving both core `DiscoveryFilters` and
 * Discovery 2.5 trust quick-filters (`match=1`, `realtime=1`), dropping empty
 * and default params so canonical URLs stay clean.
 */
export function exploreDiscoveryHref(filters: ExploreHrefFilters, hash?: string): string {
  const baseHref = discoveryHref({
    type: filters.type,
    category: filters.category,
    q: filters.q,
    status: filters.status,
    sort: filters.sort,
    page: filters.page,
  })
  const extra = new URLSearchParams()
  if (filters.match) extra.set("match", "1")
  if (filters.realtime) extra.set("realtime", "1")
  const extraQuery = extra.toString()
  const withTrust = extraQuery
    ? baseHref.includes("?")
      ? `${baseHref}&${extraQuery}`
      : `${baseHref}?${extraQuery}`
    : baseHref
  return hash ? `${withTrust}#${hash}` : withTrust
}

/**
 * Builds the canonical hidden `<input>` pairs for GET search forms on
 * `/chien-dich` so submitting a search query preserves all active filters
 * (`type`, `category`, `status`, `sort`, `match`, `realtime`) while resetting
 * `page` to 1.
 */
export function buildExploreSearchHiddenInputs(
  filters: Pick<DiscoveryFilters, "type" | "category" | "status" | "sort"> & Partial<ExploreTrustFilters>
): { name: string; value: string }[] {
  const inputs: { name: string; value: string }[] = []
  if (filters.type) inputs.push({ name: "type", value: filters.type })
  if (filters.category) inputs.push({ name: "category", value: filters.category })
  if (filters.status !== DEFAULT_DISCOVERY.status) inputs.push({ name: "status", value: filters.status })
  if (filters.sort !== DEFAULT_DISCOVERY.sort) inputs.push({ name: "sort", value: filters.sort })
  if (filters.match) inputs.push({ name: "match", value: "1" })
  if (filters.realtime) inputs.push({ name: "realtime", value: "1" })
  return inputs
}

/**
 * Checks whether a campaign currently has an active 1:1 sponsor matching round
 * with remaining matching cap (`badge.isActive === true`, as summarized by
 * `summarizeCampaignSponsorMatchBadge`).
 */
export function hasActiveSponsorMatch(
  campaignId: string,
  sponsorMatches: ReadonlyMap<string, Pick<PublicSponsorMatchBadge, "isActive">>
): boolean {
  return sponsorMatches.get(campaignId)?.isActive === true
}

/**
 * Filters already-fetched discovery campaigns in memory against high-trust
 * signals (`sponsorMatches` and `realtimeCampaignIds`) with zero extra DB
 * queries, respecting Safe-Mode (empty `realtimeCampaignIds`) and active
 * matching cap checks (`badge.isActive === true`).
 */
export function filterCampaignsByTrustSignals<T extends { id: string }>(
  campaigns: readonly T[],
  trust: ExploreTrustFilters,
  signals: {
    sponsorMatches: ReadonlyMap<string, Pick<PublicSponsorMatchBadge, "isActive">>
    realtimeCampaignIds: ReadonlySet<string>
  }
): T[] {
  if (!trust.match && !trust.realtime) return [...campaigns]
  return campaigns.filter((campaign) => {
    if (trust.match && !hasActiveSponsorMatch(campaign.id, signals.sponsorMatches)) return false
    if (trust.realtime && !signals.realtimeCampaignIds.has(campaign.id)) return false
    return true
  })
}

/**
 * Detects whether an illustrative 0-DB sample project represents an ended
 * campaign (e.g. `anh-sang-hoc-duong` whose `daysRemainingLabel` is
 * `"Đã kết thúc"`).
 */
export function isEndedSampleCampaign(dataset: DemoCampaignDataset): boolean {
  const normalized = normalizeVietnameseSearch(dataset.overview.daysRemainingLabel)
  return (
    normalized === "da ket thuc" ||
    normalized === "da het han" ||
    normalized.startsWith("da ket thuc ") ||
    normalized.startsWith("da het han ")
  )
}

/**
 * Filters the 0-DB sample showcase on `/chien-dich` while strictly honoring the
 * active `DiscoveryStatus` filter (DOS/Give#760):
 * - `"live"` (`"Đang gây quỹ"`, default): excludes ended sample campaigns such
 *   as `anh-sang-hoc-duong` (`"Đã kết thúc"`).
 * - `"ended"` (`"Đã kết thúc"`): includes ONLY ended sample campaigns.
 * - `"all"` (`"Tất cả"`): includes both live and ended sample campaigns.
 * - `"prelaunch"` (`"Sắp ra mắt"`): returns `[]` (no prelaunch sample dataset).
 */
export function filterExploreSampleCampaigns({
  type = null,
  q = null,
  status = "live",
}: {
  type?: CampaignType | null
  q?: string | null
  status?: DiscoveryStatus
} = {}): DemoCampaignDataset[] {
  if (status === "prelaunch") return []

  const matched = filterSampleCampaigns({ type, q })
  if (status === "all") return matched
  if (status === "ended") return matched.filter((item) => isEndedSampleCampaign(item))
  return matched.filter((item) => !isEndedSampleCampaign(item))
}

/**
 * Defense-in-depth check ensuring a DB campaign row shown under `"Đang gây quỹ"`
 * (`status === "live"`) has not already transitioned to an ended state or passed
 * its `ends_at` deadline.
 */
export function isActiveLiveCampaign(
  campaign: Pick<ListedCampaign, "status" | "ends_at">,
  nowMs: number = Date.now()
): boolean {
  if (campaign.status !== "live") return false
  if (campaign.ends_at === null || campaign.ends_at === undefined) return true
  const endsAtMs = Date.parse(campaign.ends_at)
  return !Number.isNaN(endsAtMs) && endsAtMs > nowMs
}

export function filterActiveLiveCampaigns<T extends Pick<ListedCampaign, "status" | "ends_at">>(
  campaigns: readonly T[],
  status: DiscoveryStatus,
  nowMs: number = Date.now()
): { campaigns: T[]; droppedCount: number } {
  if (status !== "live") return { campaigns: [...campaigns], droppedCount: 0 }
  const active = campaigns.filter((campaign) => isActiveLiveCampaign(campaign, nowMs))
  return { campaigns: active, droppedCount: campaigns.length - active.length }
}
