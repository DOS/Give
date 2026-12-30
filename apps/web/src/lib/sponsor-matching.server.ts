import "server-only"

import { createHash } from "node:crypto"
import { unstable_cache } from "next/cache"

import { isPublicStatus, listPublicCampaigns, type Db } from "./campaigns"
import {
  computePublicCsrShowcase,
  EMPTY_PUBLIC_CSR_SHOWCASE_TOTALS,
  parsePublicSponsorMatchRow,
  SPONSOR_MATCH_BADGE_REVALIDATE_SECONDS,
  SPONSOR_MATCH_BATCH_CONCURRENCY,
  SPONSOR_MATCH_BATCH_MAX_IDS,
  SPONSOR_MATCH_SHOWCASE_DISPLAY_LIMIT,
  SPONSOR_MATCH_SHOWCASE_REVALIDATE_SECONDS,
  SPONSOR_MATCH_SHOWCASE_SCAN_LIMIT,
  summarizeCampaignSponsorMatchBadge,
  type PublicCampaignSponsorMatch,
  type PublicCsrShowcase,
  type PublicCsrShowcaseOptions,
  type PublicSponsorMatchBadge,
  type PublicSponsorMatchBatchOptions,
  type ShowcaseMatchEntry,
  type SponsorMatchCandidateCampaign,
} from "./sponsor-matching"

function extractErrorCode(error: unknown): string {
  if (typeof error === "object" && error !== null && "code" in error) {
    const code = (error as { code?: unknown }).code
    if (typeof code === "string" && code.trim() !== "") return code.trim()
  }
  return "UNKNOWN"
}

function normalizePositiveLimit(raw: number | undefined, fallback: number, max = 100): number {
  if (typeof raw !== "number" || !Number.isFinite(raw)) return fallback
  return Math.min(max, Math.max(1, Math.trunc(raw)))
}

/**
 * Deduplicates campaign IDs while preserving caller display order, then caps to
 * `maxIds` so visible top-of-page cards are never evicted by lexicographic UUID
 * ordering.
 */
function normalizeUniqueIdsPreservingOrder(campaignIds: readonly string[], maxIds: number): string[] {
  const unique: string[] = []
  const seen = new Set<string>()
  for (const raw of campaignIds) {
    if (typeof raw !== "string") continue
    const trimmed = raw.trim()
    if (!trimmed || seen.has(trimmed)) continue
    seen.add(trimmed)
    unique.push(trimmed)
    if (unique.length >= maxIds) break
  }
  return unique
}

function sha256CacheKeyDigest(ids: readonly string[], length = 24): string {
  const canonical = JSON.stringify([...ids].sort())
  return createHash("sha256").update(canonical).digest("hex").slice(0, length)
}

/**
 * Filters candidate campaigns strictly to deduplicated IDs (preserving display
 * order) of public `give` campaigns that are eligible to hold corporate sponsor
 * matches. Reward (`back`) campaigns and non-public/pre-launch (`approved`,
 * `draft`, etc.) campaigns are skipped so callers issue 0 RPC calls for them.
 */
export function filterSponsorMatchCandidateIds(
  campaigns: readonly SponsorMatchCandidateCampaign[],
  maxIds: number = SPONSOR_MATCH_BATCH_MAX_IDS
): string[] {
  const limit = normalizePositiveLimit(maxIds, SPONSOR_MATCH_BATCH_MAX_IDS)
  const eligibleIds: string[] = []
  for (const campaign of campaigns) {
    if (!campaign || campaign.type !== "give" || !isPublicStatus(campaign.status)) continue
    if (typeof campaign.id === "string" && campaign.id.trim() !== "") {
      eligibleIds.push(campaign.id)
    }
  }
  return normalizeUniqueIdsPreservingOrder(eligibleIds, limit)
}

/**
 * Strictly throws on RPC/DB errors when fetching public sponsor matching rounds
 * for a single campaign via anonymous `dbAs()` (`list_public_campaign_sponsor_matches`).
 * Used by cache callbacks (so transient outages are never cached as empty) and
 * by `/chien-dich/[slug]/doi-ung` (so outages propagate to `error.tsx` instead
 * of misreporting 404).
 */
export async function fetchPublicCampaignSponsorMatchesStrict(
  db: Db,
  campaignId: string
): Promise<PublicCampaignSponsorMatch[]> {
  if (typeof campaignId !== "string") return []
  const trimmed = campaignId.trim()
  if (!trimmed) return []
  const { data, error } = await db.rpc("list_public_campaign_sponsor_matches", {
    p_campaign_id: trimmed,
  })
  if (error) {
    throw error
  }
  if (!Array.isArray(data)) return []
  const rows: PublicCampaignSponsorMatch[] = []
  for (const raw of data) {
    const parsed = parsePublicSponsorMatchRow(raw)
    if (parsed) rows.push(parsed)
  }
  return rows
}

async function runWithConcurrency<T, R>(
  items: readonly T[],
  concurrency: number,
  worker: (item: T) => Promise<R>
): Promise<R[]> {
  if (items.length === 0) return []
  const poolSize = Math.min(normalizePositiveLimit(concurrency, SPONSOR_MATCH_BATCH_CONCURRENCY, 12), items.length)
  const results = new Array<R>(items.length)
  let nextIndex = 0
  let failed = false

  async function runWorker(): Promise<void> {
    while (!failed && nextIndex < items.length) {
      const current = nextIndex
      nextIndex += 1
      try {
        results[current] = await worker(items[current])
      } catch (error) {
        failed = true
        throw error
      }
    }
  }

  await Promise.all(Array.from({ length: poolSize }, () => runWorker()))
  return results
}

function isMissingNextCacheContextError(error: unknown): boolean {
  return error instanceof Error && error.message.includes("incrementalCache")
}

/**
 * Strict batched fetcher for anonymous public sponsor-match badges.
 * Throws on any RPC error so `unstable_cache` NEVER caches a transient DB
 * outage as an empty map. Returns a JSON-serializable record for cache safety.
 */
export async function fetchPublicSponsorMatchBadgesStrict(
  db: Db,
  campaignIds: readonly string[],
  options: Pick<PublicSponsorMatchBatchOptions, "concurrency" | "maxIds"> = {}
): Promise<Record<string, PublicSponsorMatchBadge>> {
  const maxIds = normalizePositiveLimit(options.maxIds, SPONSOR_MATCH_BATCH_MAX_IDS)
  const uniqueIds = normalizeUniqueIdsPreservingOrder(campaignIds, maxIds)
  if (uniqueIds.length === 0) return {}

  const concurrency = normalizePositiveLimit(options.concurrency, SPONSOR_MATCH_BATCH_CONCURRENCY, 12)
  const lists = await runWithConcurrency(uniqueIds, concurrency, (id) =>
    fetchPublicCampaignSponsorMatchesStrict(db, id)
  )

  const nowMs = Date.now()
  const record: Record<string, PublicSponsorMatchBadge> = {}
  for (let i = 0; i < uniqueIds.length; i += 1) {
    const badge = summarizeCampaignSponsorMatchBadge(lists[i], nowMs)
    if (badge) {
      record[uniqueIds[i]] = badge
    }
  }
  return record
}

/**
 * Read-only anonymous (`dbAs()`) batched sponsor-match badge lookup for `/` and
 * `/chien-dich` (DOS/Give#901).
 *
 * - Deduplicates IDs (preserving display order before capping to `maxIds`),
 *   runs bounded-concurrency (`cap = 6`) RPCs against
 *   `give.list_public_campaign_sponsor_matches` (zero `dbService()`, zero PII).
 * - Wraps the strict fetcher in Next.js `unstable_cache` (180s TTL) keyed by a
 *   compact SHA-256 digest of the canonically sorted IDs. Transient DB errors
 *   throw out of the cache callback so outages are never cached as empty, then
 *   fail closed here to an empty `Map` (omitting badges cleanly).
 */
export async function listPublicSponsorMatchBadges(
  db: Db,
  campaignIds: readonly string[],
  options: PublicSponsorMatchBatchOptions = {}
): Promise<Map<string, PublicSponsorMatchBadge>> {
  const maxIds = normalizePositiveLimit(options.maxIds, SPONSOR_MATCH_BATCH_MAX_IDS)
  const uniqueIds = normalizeUniqueIdsPreservingOrder(campaignIds, maxIds)
  if (uniqueIds.length === 0) return new Map()

  const concurrency = normalizePositiveLimit(options.concurrency, SPONSOR_MATCH_BATCH_CONCURRENCY, 12)
  const readDirect = () => fetchPublicSponsorMatchBadgesStrict(db, uniqueIds, { concurrency, maxIds })

  try {
    let record: Record<string, PublicSponsorMatchBadge>
    if (options.useCache !== false) {
      const digest = sha256CacheKeyDigest(uniqueIds)
      let callbackInvoked = false
      const cachedLoader = unstable_cache(
        async () => {
          callbackInvoked = true
          return readDirect()
        },
        ["give-public-sponsor-match-badges-v1", digest],
        { revalidate: SPONSOR_MATCH_BADGE_REVALIDATE_SECONDS }
      )
      try {
        record = await cachedLoader()
      } catch (cacheError) {
        // Outside a Next.js request context (e.g. unit tests without mocked next/cache),
        // unstable_cache throws "incrementalCache missing" before invoking the callback.
        if (!callbackInvoked && isMissingNextCacheContextError(cacheError)) {
          record = await readDirect()
        } else {
          throw cacheError
        }
      }
    } else {
      record = await readDirect()
    }

    return new Map(Object.entries(record))
  } catch (error) {
    console.error("sponsor-matching: listPublicSponsorMatchBadges failed", {
      code: extractErrorCode(error),
    })
    return new Map()
  }
}

/**
 * Strict anonymous fetcher for `/doanh-nghiep`'s live CSR 1:1 showcase.
 * Scans bounded recent public `give` campaigns via `listPublicCampaigns` and
 * loads their public matches via bounded-concurrency (`cap = 6`) anonymous RPCs.
 * Throws on any DB error so `unstable_cache` never caches transient failures.
 */
export async function fetchPublicCsrShowcaseStrict(
  db: Db,
  options: Pick<PublicCsrShowcaseOptions, "scanLimit" | "displayLimit" | "concurrency"> = {}
): Promise<PublicCsrShowcase> {
  const scanLimit = normalizePositiveLimit(options.scanLimit, SPONSOR_MATCH_SHOWCASE_SCAN_LIMIT, 48)
  const displayLimit = normalizePositiveLimit(options.displayLimit, SPONSOR_MATCH_SHOWCASE_DISPLAY_LIMIT, 24)
  const concurrency = normalizePositiveLimit(options.concurrency, SPONSOR_MATCH_BATCH_CONCURRENCY, 12)

  const page = await listPublicCampaigns(
    db,
    { type: "give", category: null, q: null, status: "all", sort: "newest" },
    [],
    scanLimit
  )
  const eligibleCampaigns = page.campaigns.filter((c) => c.type === "give" && isPublicStatus(c.status))
  const isTruncated = page.total > scanLimit

  if (eligibleCampaigns.length === 0) {
    return {
      campaigns: [],
      totals: { ...EMPTY_PUBLIC_CSR_SHOWCASE_TOTALS },
      isTruncated,
    }
  }

  const matchLists = await runWithConcurrency(eligibleCampaigns, concurrency, (campaign) =>
    fetchPublicCampaignSponsorMatchesStrict(db, campaign.id)
  )

  const entries: ShowcaseMatchEntry[] = eligibleCampaigns.map((campaign, idx) => ({
    campaign,
    matches: matchLists[idx],
  }))

  return computePublicCsrShowcase(entries, { displayLimit, isTruncated, now: Date.now() })
}

/**
 * Anonymous (`dbAs()`), cached (180s), fail-closed loader for `/doanh-nghiep`'s
 * live CSR 1:1 showcase (DOS/Give#901).
 *
 * Accepts a lazy `dbAs` factory (or `Db`) so cache hits and static/missing-env
 * renders never construct an unused client. Transient DB errors throw inside
 * `unstable_cache` (preventing empty-state cache poisoning) and degrade cleanly
 * to `null` here so `/doanh-nghiep` renders its honest ready/empty state.
 */
export async function loadPublicCsrShowcase(
  dbOrFactory: Db | (() => Db),
  options: PublicCsrShowcaseOptions = {}
): Promise<PublicCsrShowcase | null> {
  const resolveDb = () => (typeof dbOrFactory === "function" ? dbOrFactory() : dbOrFactory)
  const hasCustomOptions =
    options.scanLimit !== undefined || options.displayLimit !== undefined || options.concurrency !== undefined
  const readDirect = () => fetchPublicCsrShowcaseStrict(resolveDb(), options)

  try {
    if (options.useCache !== false && !hasCustomOptions) {
      let callbackInvoked = false
      const cachedLoader = unstable_cache(
        async () => {
          callbackInvoked = true
          return readDirect()
        },
        ["give-public-csr-showcase-v1"],
        { revalidate: SPONSOR_MATCH_SHOWCASE_REVALIDATE_SECONDS }
      )
      try {
        return await cachedLoader()
      } catch (cacheError) {
        if (!callbackInvoked && isMissingNextCacheContextError(cacheError)) {
          return await readDirect()
        }
        throw cacheError
      }
    }
    return await readDirect()
  } catch (error) {
    console.error("sponsor-matching: loadPublicCsrShowcase failed", {
      code: extractErrorCode(error),
    })
    return null
  }
}
