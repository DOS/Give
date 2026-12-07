import { unstable_cache } from "next/cache"

import { isPublicStatus, PUBLIC_STATUSES, type CampaignStatus, type CampaignType, type Db } from "./campaigns"
import { dbAs } from "./supabase"

/**
 * Live platform-wide transparency aggregates for `/transparency` (DOS/Give#376).
 *
 * Security invariants:
 * - Reads strictly from the public `give.public_campaigns` view via anonymous
 *   `dbAs()` only (never `dbService()`, zero PII, zero raw account numbers).
 * - Filters `PUBLIC_STATUSES` in the query and double-checks `isPublicStatus`
 *   in TypeScript so non-public or pre-launch campaigns can never leak.
 * - Bounded pagination up to `PLATFORM_STATS_CAMPAIGN_LIMIT` rows (matching
 *   `sitemap.ts`) with deterministic ordering by `id` and an explicit
 *   `isTruncated` flag when more rows exist beyond the cap.
 * - Matches `#359` (`organizer-scorecard.ts`) and `statement.ts` money semantics:
 *   VND-only sums, `max(0, paid_amount - other_in_amount)` per campaign so
 *   organizer top-ups / interest never inflate verified donation inflow, and
 *   per-campaign clamped explained disbursements with floored percentage
 *   (never `100%` when `unexplained_out_count > 0`; `null` when 0 disbursed).
 */

/** PostgREST returns at most this many rows per request on Supabase. */
export const PLATFORM_STATS_PAGE_SIZE = 1000

/** Hard upper bound on rows scanned for `/transparency` aggregates. */
export const PLATFORM_STATS_CAMPAIGN_LIMIT = 5000

/** Cache lifetime (seconds) for the anonymous platform-wide aggregates on `/transparency`. */
export const PLATFORM_STATS_REVALIDATE_SECONDS = 300

export const PLATFORM_STATS_COLUMNS =
  "id, type, status, asset, paid_amount, other_in_amount, disbursed_amount, " +
  "unexplained_out_amount, unexplained_out_count, supporters_count, backers_count"

export interface PlatformCampaignStatsRow {
  id: string
  type: CampaignType
  status: CampaignStatus
  asset?: string | null
  paid_amount?: number | string | null
  other_in_amount?: number | string | null
  disbursed_amount?: number | string | null
  unexplained_out_amount?: number | string | null
  unexplained_out_count?: number | string | null
  supporters_count?: number | string | null
  backers_count?: number | string | null
}

export interface PlatformStats {
  /** Deduplicated count of public-status campaigns (`live`, `settling`, `succeeded`, `failed`, `closed`). */
  publicCampaignCount: number
  /** Number of currently running (`live`) public campaigns. */
  liveCampaignCount: number
  /** Number of public charity (`give`) campaigns. */
  giveCampaignCount: number
  /** Number of public reward (`back`) campaigns. */
  backCampaignCount: number
  /**
   * Bank-verified donation/contribution inflow across public VND campaigns:
   * SUM(max(0, paid_amount - other_in_amount)) per campaign, excluding organizer
   * top-ups, bank interest/corrections (`other_in_amount`), and uncollected pledges.
   */
  totalVerifiedInflowVnd: number
  /** Total outgoing disbursements across public VND campaigns (net of bank returns, excluding refunds). */
  totalDisbursedVnd: number
  /** Explained portion of `totalDisbursedVnd`, clamped per campaign. */
  totalExplainedOutVnd: number
  /** Count of unexplained outgoing disbursement transactions across public VND campaigns. */
  totalUnexplainedOutCount: number
  /**
   * Whole-number percentage (0..100, floored) of public VND disbursements explained,
   * or `null` when `totalDisbursedVnd === 0` (never misleading `0%` or `NaN`).
   * Never `100` when `totalUnexplainedOutCount > 0` (capped at `99`).
   */
  disbursementsExplainedPercent: number | null
  /** Sum of `supporters_count` across public `give` campaigns. */
  totalSupportersCount: number
  /** Sum of `backers_count` across public `back` campaigns. */
  totalBackersCount: number
  /** Combined `totalSupportersCount + totalBackersCount` across public campaigns. */
  totalContributorsCount: number
  /** Count of public campaigns skipped from VND money totals because `asset` is not VND. */
  excludedNonVndCampaignCount: number
  /** True when the paginated scan hit `maxRows` and at least one additional row exists beyond the cap. */
  isTruncated: boolean
}

export interface ComputePlatformStatsOptions {
  isTruncated?: boolean
}

export interface FetchPlatformStatsOptions {
  pageSize?: number
  maxRows?: number
}

/** bigint sums may arrive as strings from PostgREST; rejects NaN, Infinity, and negatives. */
function safeNonNegative(value: number | string | null | undefined): number {
  const n = typeof value === "number" ? value : typeof value === "string" && value.trim() !== "" ? Number(value) : NaN
  return Number.isFinite(n) && n > 0 ? n : 0
}

function safeNonNegativeInt(value: number | string | null | undefined): number {
  return Math.trunc(safeNonNegative(value))
}

function isVndAsset(asset: string | null | undefined): boolean {
  if (asset == null) return true
  return asset.trim().toUpperCase() === "VND"
}

/**
 * Pure aggregation over rows returned by `give.public_campaigns`.
 * Deduplicates by campaign `id` and filters out non-public statuses defensively.
 */
export function computePlatformStats(
  rows: readonly PlatformCampaignStatsRow[],
  options: ComputePlatformStatsOptions = {}
): PlatformStats {
  const seenIds = new Set<string>()
  let publicCampaignCount = 0
  let liveCampaignCount = 0
  let giveCampaignCount = 0
  let backCampaignCount = 0
  let totalVerifiedInflowVnd = 0
  let totalDisbursedVnd = 0
  let totalExplainedOutVnd = 0
  let totalUnexplainedOutCount = 0
  let totalSupportersCount = 0
  let totalBackersCount = 0
  let excludedNonVndCampaignCount = 0

  for (const row of rows) {
    if (typeof row.id !== "string" || !row.id || seenIds.has(row.id)) continue
    if (!isPublicStatus(row.status)) continue
    seenIds.add(row.id)

    publicCampaignCount += 1
    if (row.status === "live") liveCampaignCount += 1

    if (row.type === "back") {
      backCampaignCount += 1
      totalBackersCount += safeNonNegativeInt(row.backers_count)
    } else {
      giveCampaignCount += 1
      totalSupportersCount += safeNonNegativeInt(row.supporters_count)
    }

    if (!isVndAsset(row.asset)) {
      excludedNonVndCampaignCount += 1
      continue
    }

    const paid = safeNonNegative(row.paid_amount)
    const otherIn = safeNonNegative(row.other_in_amount)
    const verifiedInflow = Math.max(0, paid - otherIn)
    totalVerifiedInflowVnd += verifiedInflow

    const disbursed = safeNonNegative(row.disbursed_amount)
    const unexplainedAmount = safeNonNegative(row.unexplained_out_amount)
    const unexplainedCount = safeNonNegativeInt(row.unexplained_out_count)

    // Matches `explainedOutAmount` in statement.ts and organizer-scorecard.ts:
    // clamped per campaign so an anomaly on one campaign cannot bleed into others.
    const explained = Math.min(disbursed, Math.max(0, disbursed - unexplainedAmount))

    totalDisbursedVnd += disbursed
    totalExplainedOutVnd += explained
    totalUnexplainedOutCount += unexplainedCount
  }

  let disbursementsExplainedPercent: number | null = null
  if (totalDisbursedVnd > 0) {
    if (totalExplainedOutVnd >= totalDisbursedVnd && totalUnexplainedOutCount === 0) {
      disbursementsExplainedPercent = 100
    } else {
      const raw = Math.floor((totalExplainedOutVnd * 100) / totalDisbursedVnd)
      disbursementsExplainedPercent = Math.min(99, Math.max(0, raw))
    }
  }

  return {
    publicCampaignCount,
    liveCampaignCount,
    giveCampaignCount,
    backCampaignCount,
    totalVerifiedInflowVnd,
    totalDisbursedVnd,
    totalExplainedOutVnd,
    totalUnexplainedOutCount,
    disbursementsExplainedPercent,
    totalSupportersCount,
    totalBackersCount,
    totalContributorsCount: totalSupportersCount + totalBackersCount,
    excludedNonVndCampaignCount,
    isTruncated: Boolean(options.isTruncated),
  }
}

/**
 * Paginates `give.public_campaigns` deterministically in bounded `.range()`
 * pages and computes platform-wide transparency stats.
 */
export async function fetchPlatformStats(db: Db, options: FetchPlatformStatsOptions = {}): Promise<PlatformStats> {
  const pageSize = Math.max(1, Math.trunc(options.pageSize ?? PLATFORM_STATS_PAGE_SIZE))
  const maxRows = Math.max(1, Math.trunc(options.maxRows ?? PLATFORM_STATS_CAMPAIGN_LIMIT))
  const statuses = [...PUBLIC_STATUSES]

  const rows: PlatformCampaignStatsRow[] = []
  let hitCap = false

  for (let from = 0; from < maxRows; from += pageSize) {
    const to = Math.min(from + pageSize, maxRows) - 1
    const expected = to - from + 1
    const { data, error } = await db
      .from("public_campaigns")
      .select(PLATFORM_STATS_COLUMNS)
      .in("status", statuses)
      .order("id", { ascending: true })
      .range(from, to)

    if (error?.code === "PGRST103") {
      hitCap = false
      break
    }
    if (error) throw error
    const page = (data ?? []) as unknown as PlatformCampaignStatsRow[]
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
    const { data, error } = await db
      .from("public_campaigns")
      .select("id")
      .in("status", statuses)
      .order("id", { ascending: true })
      .range(maxRows, maxRows)

    if (error && error.code !== "PGRST103") throw error
    isTruncated = !error && Array.isArray(data) && data.length > 0
  }

  return computePlatformStats(rows, { isTruncated })
}

const getCachedPlatformStats = unstable_cache(async () => fetchPlatformStats(dbAs()), ["give-platform-stats-v1"], {
  revalidate: PLATFORM_STATS_REVALIDATE_SECONDS,
})

/**
 * Anonymous, cached (300s), fail-open loader for `/transparency`: returns
 * `null` if env vars are missing or the database query fails so the static
 * transparency charter always renders. Errors are never cached.
 */
export async function loadPlatformStats(options?: FetchPlatformStatsOptions): Promise<PlatformStats | null> {
  try {
    if (options) {
      return await fetchPlatformStats(dbAs(), options)
    }
    try {
      return await getCachedPlatformStats()
    } catch (cacheError) {
      // Outside a Next.js request context (e.g. unit tests without mocked next/cache),
      // unstable_cache throws "incrementalCache missing"; fall back to a direct read.
      if (cacheError instanceof Error && cacheError.message.includes("incrementalCache")) {
        return await fetchPlatformStats(dbAs())
      }
      throw cacheError
    }
  } catch (error) {
    console.warn("platform-stats: failed to load public platform stats", error)
    return null
  }
}
