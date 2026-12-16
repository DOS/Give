import type { CampaignType, DiscoveryStatus, ListedCampaign } from "@/lib/campaigns"
import { filterSampleCampaigns, normalizeVietnameseSearch, type DemoCampaignDataset } from "@/lib/demo-campaign"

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
