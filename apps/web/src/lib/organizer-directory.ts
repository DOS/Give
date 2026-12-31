import { unstable_cache } from "next/cache"

import {
  isPublicStatus,
  PUBLIC_STATUSES,
  type CampaignStatus,
  type CampaignType,
  type Db,
  type OrganizerKind,
  type PublicOrganizer,
  type VerificationStatus,
} from "./campaigns"
import { isNavigableOrganizerHandle, organizerProfileHref } from "./organizer-handle"
import { isCompletedCampaignStatus } from "./organizer-scorecard"
import { callReadonlyRpc } from "./rpc-retry"
import { dbAs } from "./supabase"
import { listPublishedImpactReportCampaignIds } from "./transparency"

/**
 * Public Verified Organizers Directory data layer for `/to-chuc` (DOS/Give#405).
 *
 * Security, privacy, and money invariants:
 * - Strictly anonymous `dbAs()` ONLY (zero `dbService()`, zero `getSession()`, zero cookies).
 * - Reads ONLY public data: `give.public_campaigns`, `give.public_campaign_organizers` RPC,
 *   and `listPublishedImpactReportCampaignIds` (`give.campaign_impact_reports` where
 *   `published_at IS NOT NULL`). Zero PII (`organizer_id`, `user_id`, `legal_name`, `phone`,
 *   `email`, or raw receiving account numbers).
 * - Includes ONLY organizers with `isNavigableOrganizerHandle(handle)` and at least one
 *   `isPublicStatus` campaign (never leaks draft, pre-launch `approved`, suspended, or
 *   unlisted organizers).
 * - Matches `organizer-scorecard.ts` (#359) & `platform-stats.ts` (#376) money semantics:
 *   VND-only sums, `max(0, paid_amount - other_in_amount)` per campaign, per-campaign
 *   clamped explained disbursements, floored percentage capped at `99%` whenever
 *   `unexplained_out_count > 0`, and `null` when `totalDisbursedVnd === 0`.
 * - Bounded pagination (`<= 5,000` rows, `PGRST103`-safe), deterministic ordering,
 *   deduplication by campaign `id`, honest `isTruncated` flag, and `unstable_cache` (300s)
 *   ONLY on healthy reads (errors reject so failed empty states are never cached).
 */

/** PostgREST returns at most this many rows per request on Supabase. */
export const ORGANIZER_DIRECTORY_PAGE_SIZE = 1000

/** Hard upper bound on public campaign rows scanned for `/to-chuc`. */
export const ORGANIZER_DIRECTORY_CAMPAIGN_LIMIT = 5000

/** Cache lifetime (seconds) for healthy anonymous directory snapshots. */
export const ORGANIZER_DIRECTORY_REVALIDATE_SECONDS = 300

/** Cards per "Xem thêm" step on `/to-chuc` (matches `/chien-dich`). */
export const ORGANIZER_DIRECTORY_DISPLAY_PAGE_SIZE = 24

/** Deepest "Xem thêm" page on `/to-chuc` (caps one response at 480 cards). */
export const ORGANIZER_DIRECTORY_MAX_PAGE = 20

/** PostgREST / RPC batch size for ID lookups. */
const RPC_IDS_PER_CALL = 100

/** Caps concurrent RPC / impact-report chunk requests to avoid PostgREST spikes. */
const CONCURRENT_CHUNKS = 5

export const ORGANIZER_DIRECTORY_COLUMNS =
  "id, type, status, asset, paid_amount, other_in_amount, disbursed_amount, " +
  "unexplained_out_amount, unexplained_out_count, supporters_count, backers_count"

export type OrganizerDirectoryKindFilter = OrganizerKind | null
export type OrganizerDirectoryActivityFilter = "all" | "live"
export type OrganizerDirectorySort = "transparency" | "raised" | "live" | "campaigns"

export const ORGANIZER_DIRECTORY_KINDS: readonly { value: OrganizerDirectoryKindFilter; label: string }[] = [
  { value: null, label: "Tất cả" },
  { value: "organization", label: "Tổ chức" },
  { value: "individual", label: "Cá nhân" },
]

export const ORGANIZER_DIRECTORY_ACTIVITIES: readonly {
  value: OrganizerDirectoryActivityFilter
  label: string
}[] = [
  { value: "all", label: "Tất cả" },
  { value: "live", label: "Đang gây quỹ" },
]

export const ORGANIZER_DIRECTORY_SORTS: readonly { value: OrganizerDirectorySort; label: string }[] = [
  { value: "transparency", label: "Minh bạch cao nhất" },
  { value: "raised", label: "Tiền đã nhận nhiều nhất" },
  { value: "live", label: "Đang gây quỹ nhiều nhất" },
  { value: "campaigns", label: "Nhiều chiến dịch nhất" },
]

export interface OrganizerDirectoryFilters {
  kind: OrganizerDirectoryKindFilter
  activity: OrganizerDirectoryActivityFilter
  verified: boolean
  q: string | null
  sort: OrganizerDirectorySort
  /** 1-based; page N shows the first N * ORGANIZER_DIRECTORY_DISPLAY_PAGE_SIZE organizers. */
  page: number
}

export const DEFAULT_ORGANIZER_DIRECTORY: OrganizerDirectoryFilters = {
  kind: null,
  activity: "all",
  verified: false,
  q: null,
  sort: "transparency",
  page: 1,
}

export interface OrganizerDirectoryCampaignRow {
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

export interface OrganizerDirectoryEntry {
  handle: string
  displayName: string
  kind: OrganizerKind
  verificationStatus: VerificationStatus
  publicCampaignCount: number
  liveCampaignCount: number
  completedCampaignCount: number
  giveCampaignCount: number
  backCampaignCount: number
  totalVerifiedRaisedVnd: number
  totalDisbursedVnd: number
  totalExplainedOutVnd: number
  totalUnexplainedOutCount: number
  disbursementsExplainedPercent: number | null
  publishedImpactReportCount: number
  totalContributorsCount: number
  excludedNonVndCampaignCount: number
}

export interface OrganizerDirectorySnapshot {
  organizers: OrganizerDirectoryEntry[]
  scannedCampaignCount: number
  excludedNonVndCampaignCount: number
  isTruncated: boolean
  generatedAt?: string
}

export interface ComputeOrganizerDirectoryOptions {
  isTruncated?: boolean
}

export interface FetchOrganizerDirectoryOptions {
  pageSize?: number
  maxRows?: number
}

function firstParam(value: string | string[] | undefined): string {
  return (Array.isArray(value) ? value[0] : value) ?? ""
}

function oneOf<T extends string>(value: string, options: readonly { value: T }[]): T | null {
  return options.find((o) => o.value === value)?.value ?? null
}

function parsePage(value: string): number {
  if (!/^[1-9][0-9]*$/.test(value)) return 1
  return Math.min(Number(value), ORGANIZER_DIRECTORY_MAX_PAGE)
}

/**
 * Normalizes a directory search query (name or `@handle`), preserving Unicode
 * letters, digits, hyphens, and single spaces while stripping leading `@`.
 */
export function normalizeOrganizerSearch(input: string): string | null {
  const cleaned = input
    .normalize("NFC")
    .replace(/^@+/, "")
    .replace(/[^\p{L}\p{N}\s-]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 80)
    .trim()
  return cleaned.length >= 1 && /[\p{L}\p{N}]/u.test(cleaned) ? cleaned : null
}

/**
 * Parses `/to-chuc` URL search parameters. Every invalid or unknown value
 * falls back cleanly to its default.
 */
export function parseOrganizerDirectoryFilters(
  params: Record<string, string | string[] | undefined>
): OrganizerDirectoryFilters {
  const kind = firstParam(params.kind)
  const verifiedRaw = firstParam(params.verified).trim().toLowerCase()
  return {
    kind: kind === "organization" || kind === "individual" ? kind : null,
    activity:
      oneOf(firstParam(params.activity), ORGANIZER_DIRECTORY_ACTIVITIES) ?? DEFAULT_ORGANIZER_DIRECTORY.activity,
    verified: verifiedRaw === "1" || verifiedRaw === "true",
    q: normalizeOrganizerSearch(firstParam(params.q)),
    sort: oneOf(firstParam(params.sort), ORGANIZER_DIRECTORY_SORTS) ?? DEFAULT_ORGANIZER_DIRECTORY.sort,
    page: parsePage(firstParam(params.page)),
  }
}

/** Builds a `/to-chuc` URL for the given filters, dropping empty and default ones. */
export function organizerDirectoryHref(filters: Partial<OrganizerDirectoryFilters>, hash?: string): string {
  const params = new URLSearchParams()
  if (filters.kind) params.set("kind", filters.kind)
  if (filters.activity && filters.activity !== DEFAULT_ORGANIZER_DIRECTORY.activity) {
    params.set("activity", filters.activity)
  }
  if (filters.verified) params.set("verified", "1")
  if (filters.q) params.set("q", filters.q)
  if (filters.sort && filters.sort !== DEFAULT_ORGANIZER_DIRECTORY.sort) params.set("sort", filters.sort)
  if (filters.page && filters.page > 1) params.set("page", String(filters.page))
  const query = params.toString()
  return (query ? `/to-chuc?${query}` : "/to-chuc") + (hash ? `#${hash}` : "")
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

function chunks<T>(items: readonly T[], size: number): T[][] {
  const out: T[][] = []
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size))
  return out
}

function foldSearchText(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[đĐ]/g, "d")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim()
}

function normalizeVerificationStatus(value: unknown): VerificationStatus {
  if (value === "verified" || value === "pending" || value === "rejected" || value === "unverified") {
    return value
  }
  return "unverified"
}

interface MutableOrganizerAccumulator {
  handle: string
  displayName: string
  kind: OrganizerKind
  verificationStatus: VerificationStatus
  publicCampaignCount: number
  liveCampaignCount: number
  completedCampaignCount: number
  giveCampaignCount: number
  backCampaignCount: number
  totalVerifiedRaisedVnd: number
  totalDisbursedVnd: number
  totalExplainedOutVnd: number
  totalUnexplainedOutCount: number
  publishedImpactReportCount: number
  totalContributorsCount: number
  excludedNonVndCampaignCount: number
}

/**
 * Pure aggregation over `give.public_campaigns` rows joined with public
 * organizer metadata and published impact report IDs.
 *
 * - Deduplicates by campaign `id`.
 * - Defensively filters out non-public statuses and non-navigable handles.
 * - Matches `organizer-scorecard.ts` & `platform-stats.ts` money semantics.
 */
export function computeOrganizerDirectory(
  campaigns: readonly OrganizerDirectoryCampaignRow[],
  organizersByCampaignId: ReadonlyMap<string, PublicOrganizer>,
  publishedImpactReportIds: ReadonlySet<string>,
  options: ComputeOrganizerDirectoryOptions = {}
): OrganizerDirectorySnapshot {
  const seenIds = new Set<string>()
  const byHandle = new Map<string, MutableOrganizerAccumulator>()
  let scannedCampaignCount = 0
  let excludedNonVndCampaignCount = 0

  for (const row of campaigns) {
    if (typeof row.id !== "string" || !row.id || seenIds.has(row.id)) continue
    if (!isPublicStatus(row.status)) continue
    seenIds.add(row.id)
    scannedCampaignCount += 1

    const organizer = organizersByCampaignId.get(row.id)
    if (!organizer || !isNavigableOrganizerHandle(organizer.handle)) continue

    let acc = byHandle.get(organizer.handle)
    if (!acc) {
      const displayName =
        typeof organizer.display_name === "string" && organizer.display_name.trim() !== ""
          ? organizer.display_name.trim()
          : organizer.handle
      acc = {
        handle: organizer.handle,
        displayName,
        kind: organizer.kind === "organization" ? "organization" : "individual",
        verificationStatus: normalizeVerificationStatus(organizer.verification_status),
        publicCampaignCount: 0,
        liveCampaignCount: 0,
        completedCampaignCount: 0,
        giveCampaignCount: 0,
        backCampaignCount: 0,
        totalVerifiedRaisedVnd: 0,
        totalDisbursedVnd: 0,
        totalExplainedOutVnd: 0,
        totalUnexplainedOutCount: 0,
        publishedImpactReportCount: 0,
        totalContributorsCount: 0,
        excludedNonVndCampaignCount: 0,
      }
      byHandle.set(organizer.handle, acc)
    }

    acc.publicCampaignCount += 1
    if (row.status === "live") acc.liveCampaignCount += 1
    if (isCompletedCampaignStatus(row.status)) acc.completedCampaignCount += 1
    if (publishedImpactReportIds.has(row.id)) acc.publishedImpactReportCount += 1

    if (row.type === "back") {
      acc.backCampaignCount += 1
      acc.totalContributorsCount += safeNonNegativeInt(row.backers_count)
    } else {
      acc.giveCampaignCount += 1
      acc.totalContributorsCount += safeNonNegativeInt(row.supporters_count)
    }

    if (!isVndAsset(row.asset)) {
      acc.excludedNonVndCampaignCount += 1
      excludedNonVndCampaignCount += 1
      continue
    }

    const paid = safeNonNegative(row.paid_amount)
    const otherIn = safeNonNegative(row.other_in_amount)
    const verifiedRaised = Math.max(0, paid - otherIn)
    acc.totalVerifiedRaisedVnd += verifiedRaised

    const disbursed = safeNonNegative(row.disbursed_amount)
    const unexplainedAmount = safeNonNegative(row.unexplained_out_amount)
    const unexplainedCount = safeNonNegativeInt(row.unexplained_out_count)

    // Matches `explainedOutAmount` in statement.ts, organizer-scorecard.ts, and platform-stats.ts:
    // clamped per campaign so an anomaly on one campaign cannot bleed into others.
    const explained = Math.min(disbursed, Math.max(0, disbursed - unexplainedAmount))

    acc.totalDisbursedVnd += disbursed
    acc.totalExplainedOutVnd += explained
    acc.totalUnexplainedOutCount += unexplainedCount
  }

  const organizers: OrganizerDirectoryEntry[] = []
  for (const acc of byHandle.values()) {
    let disbursementsExplainedPercent: number | null = null
    if (acc.totalDisbursedVnd > 0) {
      if (acc.totalExplainedOutVnd >= acc.totalDisbursedVnd && acc.totalUnexplainedOutCount === 0) {
        disbursementsExplainedPercent = 100
      } else {
        const raw = Math.floor((acc.totalExplainedOutVnd * 100) / acc.totalDisbursedVnd)
        disbursementsExplainedPercent = Math.min(99, Math.max(0, raw))
      }
    }

    organizers.push({
      handle: acc.handle,
      displayName: acc.displayName,
      kind: acc.kind,
      verificationStatus: acc.verificationStatus,
      publicCampaignCount: acc.publicCampaignCount,
      liveCampaignCount: acc.liveCampaignCount,
      completedCampaignCount: acc.completedCampaignCount,
      giveCampaignCount: acc.giveCampaignCount,
      backCampaignCount: acc.backCampaignCount,
      totalVerifiedRaisedVnd: acc.totalVerifiedRaisedVnd,
      totalDisbursedVnd: acc.totalDisbursedVnd,
      totalExplainedOutVnd: acc.totalExplainedOutVnd,
      totalUnexplainedOutCount: acc.totalUnexplainedOutCount,
      disbursementsExplainedPercent,
      publishedImpactReportCount: acc.publishedImpactReportCount,
      totalContributorsCount: acc.totalContributorsCount,
      excludedNonVndCampaignCount: acc.excludedNonVndCampaignCount,
    })
  }

  return {
    organizers: sortOrganizers(organizers, DEFAULT_ORGANIZER_DIRECTORY.sort),
    scannedCampaignCount,
    excludedNonVndCampaignCount,
    isTruncated: Boolean(options.isTruncated),
  }
}

function compareTransparencyScore(a: OrganizerDirectoryEntry, b: OrganizerDirectoryEntry): number {
  const aRate = a.disbursementsExplainedPercent ?? -1
  const bRate = b.disbursementsExplainedPercent ?? -1
  return bRate - aRate
}

function compareVerifiedFirst(a: OrganizerDirectoryEntry, b: OrganizerDirectoryEntry): number {
  const aVerified = a.verificationStatus === "verified" ? 1 : 0
  const bVerified = b.verificationStatus === "verified" ? 1 : 0
  return bVerified - aVerified
}

/** Deterministic comparator for `/to-chuc` sort options. */
export function sortOrganizers(
  organizers: readonly OrganizerDirectoryEntry[],
  sort: OrganizerDirectorySort
): OrganizerDirectoryEntry[] {
  return organizers.toSorted((a, b) => {
    switch (sort) {
      case "raised":
        return (
          b.totalVerifiedRaisedVnd - a.totalVerifiedRaisedVnd ||
          compareTransparencyScore(a, b) ||
          b.liveCampaignCount - a.liveCampaignCount ||
          b.publicCampaignCount - a.publicCampaignCount ||
          a.handle.localeCompare(b.handle)
        )
      case "live":
        return (
          b.liveCampaignCount - a.liveCampaignCount ||
          b.totalVerifiedRaisedVnd - a.totalVerifiedRaisedVnd ||
          compareTransparencyScore(a, b) ||
          b.publicCampaignCount - a.publicCampaignCount ||
          a.handle.localeCompare(b.handle)
        )
      case "campaigns":
        return (
          b.publicCampaignCount - a.publicCampaignCount ||
          b.completedCampaignCount - a.completedCampaignCount ||
          b.totalVerifiedRaisedVnd - a.totalVerifiedRaisedVnd ||
          compareTransparencyScore(a, b) ||
          a.handle.localeCompare(b.handle)
        )
      case "transparency":
      default:
        return (
          compareTransparencyScore(a, b) ||
          compareVerifiedFirst(a, b) ||
          b.publishedImpactReportCount - a.publishedImpactReportCount ||
          b.totalVerifiedRaisedVnd - a.totalVerifiedRaisedVnd ||
          b.liveCampaignCount - a.liveCampaignCount ||
          b.publicCampaignCount - a.publicCampaignCount ||
          a.handle.localeCompare(b.handle)
        )
    }
  })
}

/** Filters and sorts directory entries in memory using normalized URL filters. */
export function filterAndSortOrganizers(
  organizers: readonly OrganizerDirectoryEntry[],
  filters: Pick<OrganizerDirectoryFilters, "kind" | "activity" | "q" | "sort"> & { verified?: boolean }
): OrganizerDirectoryEntry[] {
  const foldedQuery = filters.q ? foldSearchText(filters.q) : null
  const rawHandleQuery = filters.q ? filters.q.toLowerCase().replace(/^@+/, "") : null

  const filtered = organizers.filter((entry) => {
    if (filters.kind && entry.kind !== filters.kind) return false
    if (filters.activity === "live" && entry.liveCampaignCount <= 0) return false
    if (filters.verified && entry.verificationStatus !== "verified") return false
    if (filters.q) {
      if (!foldedQuery && !rawHandleQuery) return false
      const nameMatch = foldedQuery ? foldSearchText(entry.displayName).includes(foldedQuery) : false
      const handleFoldedMatch = foldedQuery ? foldSearchText(entry.handle).includes(foldedQuery) : false
      const handleRawMatch = rawHandleQuery ? entry.handle.includes(rawHandleQuery) : false
      if (!nameMatch && !handleFoldedMatch && !handleRawMatch) return false
    }
    return true
  })

  return sortOrganizers(filtered, filters.sort)
}

/**
 * Fetches `give.public_campaign_organizers` in bounded chunks of `<= 100` IDs
 * with bounded concurrency and THROWS on RPC error (unlike `listCampaignOrganizers`,
 * which swallows errors for campaign cards) so `unstable_cache` never caches an
 * empty directory caused by a transient RPC failure.
 */
async function fetchPublicCampaignOrganizersStrict(
  db: Db,
  campaignIds: readonly string[]
): Promise<Map<string, PublicOrganizer>> {
  const organizers = new Map<string, PublicOrganizer>()
  const uniqueIds = [...new Set(campaignIds)]
  if (uniqueIds.length === 0) return organizers

  for (const batch of chunks(chunks(uniqueIds, RPC_IDS_PER_CALL), CONCURRENT_CHUNKS)) {
    const pages = await Promise.all(
      batch.map(async (chunk) => {
        const { data, error } = await callReadonlyRpc(db, "public_campaign_organizers", {
          p_campaign_ids: chunk,
        })
        if (error) throw error
        return (data ?? []) as (PublicOrganizer & { campaign_id: string })[]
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

/**
 * Fetches published closing impact report campaign IDs in bounded concurrency
 * batches via `listPublishedImpactReportCampaignIds`.
 */
async function fetchPublishedImpactReportIdsBounded(db: Db, campaignIds: readonly string[]): Promise<Set<string>> {
  const ids = new Set<string>()
  const batchSize = RPC_IDS_PER_CALL * CONCURRENT_CHUNKS
  for (const batch of chunks(campaignIds, batchSize)) {
    const batchIds = await listPublishedImpactReportCampaignIds(db, batch)
    for (const id of batchIds) ids.add(id)
  }
  return ids
}

/**
 * Paginates `give.public_campaigns` deterministically in bounded `.range()`
 * pages (`<= 5,000` rows, `PGRST103`-safe), joins public organizer cards via
 * `give.public_campaign_organizers` and published impact report IDs, and builds
 * the public organizer directory snapshot.
 */
export async function fetchOrganizerDirectory(
  db: Db,
  options: FetchOrganizerDirectoryOptions = {}
): Promise<OrganizerDirectorySnapshot> {
  const pageSize = Math.max(1, Math.trunc(options.pageSize ?? ORGANIZER_DIRECTORY_PAGE_SIZE))
  const maxRows = Math.max(1, Math.trunc(options.maxRows ?? ORGANIZER_DIRECTORY_CAMPAIGN_LIMIT))
  const statuses = [...PUBLIC_STATUSES]

  const rows: OrganizerDirectoryCampaignRow[] = []
  let hitCap = false

  for (let from = 0; from < maxRows; from += pageSize) {
    const to = Math.min(from + pageSize, maxRows) - 1
    const expected = to - from + 1
    const { data, error } = await db
      .from("public_campaigns")
      .select(ORGANIZER_DIRECTORY_COLUMNS)
      .in("status", statuses)
      .order("id", { ascending: true })
      .range(from, to)

    if (error?.code === "PGRST103") {
      hitCap = false
      break
    }
    if (error) throw error
    const page = (data ?? []) as unknown as OrganizerDirectoryCampaignRow[]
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

  const publicCampaignIds: string[] = []
  const seenIds = new Set<string>()
  for (const row of rows) {
    if (typeof row.id !== "string" || !row.id || seenIds.has(row.id)) continue
    if (!isPublicStatus(row.status)) continue
    seenIds.add(row.id)
    publicCampaignIds.push(row.id)
  }

  if (publicCampaignIds.length === 0) {
    return {
      ...computeOrganizerDirectory([], new Map(), new Set(), { isTruncated }),
      generatedAt: new Date().toISOString(),
    }
  }

  const [organizersByCampaignId, publishedImpactReportIds] = await Promise.all([
    fetchPublicCampaignOrganizersStrict(db, publicCampaignIds),
    fetchPublishedImpactReportIdsBounded(db, publicCampaignIds),
  ])

  return {
    ...computeOrganizerDirectory(rows, organizersByCampaignId, publishedImpactReportIds, { isTruncated }),
    generatedAt: new Date().toISOString(),
  }
}

const getCachedOrganizerDirectory = unstable_cache(
  async () => fetchOrganizerDirectory(dbAs()),
  ["give-organizer-directory-v2"],
  { revalidate: ORGANIZER_DIRECTORY_REVALIDATE_SECONDS }
)

/**
 * Anonymous, cached (300s), fail-open loader for `/to-chuc`: returns `null`
 * if env vars are missing or any underlying public read fails so errors are
 * never cached as an empty directory.
 */
export async function loadOrganizerDirectory(
  options?: FetchOrganizerDirectoryOptions
): Promise<OrganizerDirectorySnapshot | null> {
  try {
    if (options) {
      return await fetchOrganizerDirectory(dbAs(), options)
    }
    try {
      return await getCachedOrganizerDirectory()
    } catch (cacheError) {
      // Outside a Next.js request context (e.g. unit tests without mocked next/cache),
      // unstable_cache throws "incrementalCache missing"; fall back to a direct read.
      if (cacheError instanceof Error && cacheError.message.includes("incrementalCache")) {
        return await fetchOrganizerDirectory(dbAs())
      }
      throw cacheError
    }
  } catch (error) {
    console.warn("organizer-directory: failed to load public organizer directory", error)
    return null
  }
}

/**
 * Schema.org `CollectionPage` + `ItemList` structured data for `/to-chuc`.
 * Emits only public profile fields (`displayName`, `handle`, `kind`, public URL)
 * and caps the embedded list to the rendered items (at most 50).
 */
export function buildOrganizerDirectoryJsonLd({
  origin,
  organizers,
}: {
  origin: string
  organizers: readonly OrganizerDirectoryEntry[]
}) {
  const baseUrl = origin.replace(/\/+$/, "")
  const pageUrl = `${baseUrl}/to-chuc`
  const items = organizers.slice(0, 50)
  return {
    "@context": "https://schema.org",
    "@type": "CollectionPage",
    name: "Người tổ chức minh bạch · Give",
    description: "Tìm kiếm, lọc và so sánh các tổ chức và cá nhân công khai sao kê minh bạch từng đồng trên Give.",
    url: pageUrl,
    mainEntity: {
      "@type": "ItemList",
      numberOfItems: items.length,
      itemListElement: items.map((organizer, index) => {
        const profileUrl = `${baseUrl}${organizerProfileHref(organizer.handle)}`
        return {
          "@type": "ListItem",
          position: index + 1,
          url: profileUrl,
          item: {
            "@type": organizer.kind === "organization" ? "Organization" : "Person",
            name: organizer.displayName,
            alternateName: `@${organizer.handle}`,
            url: profileUrl,
          },
        }
      }),
    },
  }
}
