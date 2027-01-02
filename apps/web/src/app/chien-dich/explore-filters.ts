import {
  DEFAULT_DISCOVERY,
  discoveryHref,
  isDiscoveryHighlightSort,
  type CampaignType,
  type DiscoveryFilters,
  type DiscoverySort,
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

export type ExploreQuickFilterKey = "crowdfunding" | "prelaunch" | "charity" | "all"

export interface ExploreQuickFilterOption {
  readonly key: ExploreQuickFilterKey
  readonly label: string
  readonly type: CampaignType | null
  readonly status: DiscoveryStatus
  readonly tone: "accent" | "primary"
}

export interface ExploreQuickFilterItem extends ExploreQuickFilterOption {
  readonly href: string
  readonly active: boolean
}

/**
 * Crowdfunding-first 1-tap quick filters shown at the top of `/chien-dich`
 * (Give v141E, DOS/Give#1838), reusing existing `discoveryHref` query params
 * with zero DB changes.
 */
export const EXPLORE_QUICK_FILTER_OPTIONS: readonly ExploreQuickFilterOption[] = [
  {
    key: "crowdfunding",
    label: "Dự án sáng tạo",
    type: "back",
    status: "live",
    tone: "accent",
  },
  {
    key: "prelaunch",
    label: "Sắp mở quỹ",
    type: null,
    status: "prelaunch",
    tone: "primary",
  },
  {
    key: "charity",
    label: "Từ thiện minh bạch",
    type: "give",
    status: "live",
    tone: "primary",
  },
  {
    key: "all",
    label: "Tất cả",
    type: null,
    status: "live",
    tone: "primary",
  },
] as const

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
 * Resolves which Crowdfunding-First quick filter chip is active for the
 * current discovery state. Matches each chip's exact `(type, status)` preset
 * so `aria-current="page"` is set on at most one chip and never falsely marks
 * a broader preset when narrowed (e.g. `type=back&status=prelaunch`) or when
 * browsing `ended`/`all` statuses.
 */
export function resolveActiveExploreQuickFilter(
  current: Pick<DiscoveryFilters, "type" | "status">
): ExploreQuickFilterKey | null {
  if (current.status === "prelaunch") return current.type === null ? "prelaunch" : null
  if (current.status !== "live") return null
  if (current.type === "back") return "crowdfunding"
  if (current.type === "give") return "charity"
  return "all"
}

function quickFilterCompatibleSort(
  targetStatus: DiscoveryStatus,
  currentSort: DiscoverySort | undefined
): DiscoverySort | undefined {
  if (targetStatus === "prelaunch" && currentSort && isDiscoveryHighlightSort(currentSort)) {
    return DEFAULT_DISCOVERY.sort
  }
  return currentSort
}

/**
 * Builds the 1-tap Crowdfunding-First quick filter links for `/chien-dich`.
 * Switching quick filters resets `category` and `page` (preventing cross-type
 * ghost categories and stale deep pagination) and drops incompatible trust
 * flags or live-only highlight sorts so 1-tap navigation never lands on a
 * guaranteed 0-result dead-end (`match=1` is give-only; `match=1`,
 * `realtime=1`, and highlight sorts cannot match `prelaunch` rows).
 */
export function buildExploreQuickFilterItems(
  current: Pick<DiscoveryFilters, "type" | "status">,
  keep: ExploreHrefFilters
): ExploreQuickFilterItem[] {
  const activeKey = resolveActiveExploreQuickFilter(current)
  return EXPLORE_QUICK_FILTER_OPTIONS.map((option) => ({
    ...option,
    href: exploreDiscoveryHref({
      ...keep,
      type: option.type,
      status: option.status,
      category: null,
      sort: quickFilterCompatibleSort(option.status, keep.sort),
      match: option.type === "back" || option.status === "prelaunch" ? false : keep.match,
      realtime: option.status === "prelaunch" ? false : keep.realtime,
      page: 1,
    }),
    active: activeKey === option.key,
  }))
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
