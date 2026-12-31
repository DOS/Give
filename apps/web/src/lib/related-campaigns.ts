import {
  isPublicCampaignVisible,
  listCampaignOrganizers,
  type CampaignStatus,
  type CampaignType,
  type CardCampaign,
  type Db,
  type ListedCampaign,
  type PublicOrganizer,
} from "./campaigns"
import { callReadonlyRpc } from "./rpc-retry"
import { listMoneyTotals, raisedAmount, type MoneyTotals } from "./statement"
import { dbAs } from "./supabase"

/** Default maximum number of related live campaigns shown on `/chien-dich/[slug]` (DOS/Give#394). */
export const RELATED_CAMPAIGNS_LIMIT = 3

/** Hard upper bound so `.in("id", ids)` stays well below PostgREST's URL batch limit. */
const MAX_RELATED_CAMPAIGNS_LIMIT = 24

/**
 * Only the non-PII card + ranking columns that `anon` may select from
 * `give.campaigns` (no `organizer_id`, `review_note`, `story`, or `summary`).
 */
const RELATED_CARD_COLUMNS =
  "id, slug, type, category_id, title, goal_amount, starts_at, ends_at, status, prelaunch_public, display_options, approved_at, created_at, cover:campaign_media!campaigns_cover_media_fk(storage_path, alt)"

export interface RelatedCampaignSource {
  id: string
  slug: string
  type: CampaignType
  categoryId: string | null
}

export interface RelatedCandidateRow extends CardCampaign {
  category_id: string | null
  approved_at: string | null
  created_at: string
}

export interface RelatedCampaignItem {
  campaign: ListedCampaign
  raised: number
  /** Supporters (give) or backers (back); omitted when money totals are unavailable. */
  people?: number
}

/** Ended or settling public campaign statuses where the campaign no longer accepts new contributions. */
export function isEndedCampaignStatus(status: CampaignStatus): boolean {
  return status === "succeeded" || status === "closed" || status === "failed" || status === "settling"
}

/** Parses an explicit `?preview=1` / `?preview=true` query parameter if present. */
export function parsePreviewQueryParam(params: Record<string, string | string[] | undefined>): boolean {
  const raw = Array.isArray(params.preview) ? params.preview[0] : params.preview
  if (typeof raw !== "string") return false
  const normalized = raw.trim().toLowerCase()
  return normalized === "1" || normalized === "true"
}

/**
 * Whether `/chien-dich/[slug]` may load and render related live campaigns.
 * Strictly suppressed on preview flows (`preview === true`), halted/stopped
 * campaigns (`suspended`, `cancelled`, or `payments_stopped_at` set), and any
 * non-public campaign status.
 */
export function shouldShowRelatedCampaigns(
  campaign: {
    status: CampaignStatus
    prelaunch_public?: boolean | null
    starts_at?: string | null
    payments_stopped_at?: string | null
  },
  preview: boolean,
  now: Date = new Date()
): boolean {
  if (preview) return false
  if (campaign.status === "suspended" || campaign.status === "cancelled") return false
  if (campaign.payments_stopped_at) return false
  return isPublicCampaignVisible(campaign, now)
}

function clampLimit(limit: number): number {
  if (!Number.isFinite(limit)) return 0
  return Math.max(0, Math.min(MAX_RELATED_CAMPAIGNS_LIMIT, Math.trunc(limit)))
}

function parseTimestamp(value: string | null | undefined): number {
  if (!value) return 0
  const parsed = Date.parse(value)
  return Number.isFinite(parsed) ? parsed : 0
}

/** PostgREST may serialize PostgreSQL `bigint` columns as numeric strings. */
function parseGoalAmount(value: unknown): number {
  const n =
    typeof value === "number" ? value : typeof value === "string" && value.trim() !== "" ? Number(value) : Number.NaN
  return Number.isFinite(n) && n > 0 ? n : 0
}

/**
 * A candidate must be `status === "live"` and currently open (neither
 * scheduled in the future nor already past `ends_at`, with valid timestamps
 * whenever present). Mirrors `acceptsDonations` / `acceptsPledges`.
 */
export function isOpenLiveCandidate(
  row: Pick<RelatedCandidateRow, "status" | "starts_at" | "ends_at">,
  now: Date = new Date()
): boolean {
  if (row.status !== "live") return false
  const nowMs = now.getTime()
  if (row.starts_at != null) {
    const startMs = Date.parse(row.starts_at)
    if (!Number.isFinite(startMs) || startMs > nowMs) return false
  }
  if (row.ends_at != null) {
    const endMs = Date.parse(row.ends_at)
    if (!Number.isFinite(endMs) || endMs <= nowMs) return false
  }
  return true
}

function relevanceTier(candidate: Pick<RelatedCandidateRow, "category_id" | "type">, current: RelatedCampaignSource) {
  const sameCategory = Boolean(
    current.categoryId && candidate.category_id && candidate.category_id === current.categoryId
  )
  const sameType = candidate.type === current.type
  if (sameCategory && sameType) return 0
  if (sameCategory) return 1
  if (sameType) return 2
  return 3
}

/**
 * Pure deterministic selector for related live public campaigns (DOS/Give#394).
 *
 * Invariants:
 * - Strictly keeps open `status === "live"` campaigns only (excludes `approved`
 *   pre-launch, drafts, in-review, ended, expired, future-start, stopped-payment,
 *   suspended, and cancelled campaigns).
 * - Excludes the current campaign by both `id` and `slug`.
 * - Deduplicates by both `id` and `slug`.
 * - Sorts deterministically:
 *   1. Relevance tier: same category + same type -> same category -> same type -> other live
 *   2. Closest to goal (under-goal campaigns before already-funded ones, then highest progress %, then highest raised)
 *   3. Newest (`approved_at`, falling back to `created_at`)
 *   4. Stable `id` tie-breaker
 */
export function selectRelatedLiveCampaigns(
  candidates: readonly RelatedCandidateRow[],
  current: RelatedCampaignSource,
  totals: ReadonlyMap<string, MoneyTotals>,
  organizers: ReadonlyMap<string, PublicOrganizer>,
  limit = RELATED_CAMPAIGNS_LIMIT,
  now: Date = new Date()
): RelatedCampaignItem[] {
  const maxItems = clampLimit(limit)
  if (maxItems === 0 || candidates.length === 0) return []

  const eligible = candidates.filter(
    (row) =>
      isOpenLiveCandidate(row, now) &&
      row.id !== current.id &&
      row.slug !== current.slug &&
      !totals.get(row.id)?.payments_stopped_at
  )
  if (eligible.length === 0) return []

  const ranked = eligible.toSorted((a, b) => {
    const tierDiff = relevanceTier(a, current) - relevanceTier(b, current)
    if (tierDiff !== 0) return tierDiff

    const raisedA = raisedAmount(totals.get(a.id), a.type)
    const raisedB = raisedAmount(totals.get(b.id), b.type)
    const goalA = parseGoalAmount(a.goal_amount)
    const goalB = parseGoalAmount(b.goal_amount)
    const hasGoalA = goalA > 0
    const hasGoalB = goalB > 0
    const progressA = hasGoalA ? raisedA / goalA : 0
    const progressB = hasGoalB ? raisedB / goalB : 0

    // Match give.discover_campaigns (`near_goal`): live campaigns still under their goal come first.
    const underGoalA = hasGoalA && progressA < 1
    const underGoalB = hasGoalB && progressB < 1
    if (underGoalA !== underGoalB) return underGoalA ? -1 : 1

    if (progressB !== progressA) return progressB - progressA
    if (raisedB !== raisedA) return raisedB - raisedA

    const recencyA = parseTimestamp(a.approved_at) || parseTimestamp(a.created_at)
    const recencyB = parseTimestamp(b.approved_at) || parseTimestamp(b.created_at)
    if (recencyB !== recencyA) return recencyB - recencyA

    const createdDiff = parseTimestamp(b.created_at) - parseTimestamp(a.created_at)
    if (createdDiff !== 0) return createdDiff

    return a.id.localeCompare(b.id)
  })

  const seenIds = new Set<string>()
  const seenSlugs = new Set<string>()
  const out: RelatedCampaignItem[] = []

  for (const row of ranked) {
    if (seenIds.has(row.id) || seenSlugs.has(row.slug)) continue
    seenIds.add(row.id)
    seenSlugs.add(row.slug)

    const t = totals.get(row.id)
    out.push({
      campaign: {
        id: row.id,
        slug: row.slug,
        type: row.type,
        title: row.title,
        goal_amount: parseGoalAmount(row.goal_amount),
        starts_at: row.starts_at,
        ends_at: row.ends_at,
        status: row.status,
        prelaunch_public: row.prelaunch_public,
        display_options: row.display_options,
        cover: row.cover,
        organizer: organizers.get(row.id) ?? null,
      },
      raised: raisedAmount(t, row.type),
      people: t ? (row.type === "give" ? t.supporters_count : t.backers_count) : undefined,
    })

    if (out.length >= maxItems) break
  }

  return out
}

async function discoverLiveBucket(
  db: Db,
  params: { type: CampaignType | null; categoryId: string | null; limit: number },
  excludeId: string
): Promise<string[]> {
  try {
    const { data, error } = await callReadonlyRpc(db, "discover_campaigns", {
      p_status: "live",
      p_type: params.type,
      p_category_id: params.categoryId,
      p_search: null,
      p_sort: "near_goal",
      p_limit: params.limit,
    })
    if (error) {
      console.error("related campaigns: discover_campaigns lookup failed", error)
      return []
    }
    if (!Array.isArray(data)) return []
    const ids: string[] = []
    for (const row of data as { campaign_id?: unknown }[]) {
      if (typeof row?.campaign_id === "string" && row.campaign_id.length > 0 && row.campaign_id !== excludeId) {
        ids.push(row.campaign_id)
      }
    }
    return ids
  } catch (error: unknown) {
    console.error("related campaigns: discover_campaigns threw", error)
    return []
  }
}

async function fetchOpenLiveRows(
  anon: Db,
  ids: readonly string[],
  current: RelatedCampaignSource,
  now: Date
): Promise<RelatedCandidateRow[]> {
  if (ids.length === 0) return []
  const { data, error } = await anon.from("campaigns").select(RELATED_CARD_COLUMNS).in("id", ids).eq("status", "live")
  if (error) {
    console.error("related campaigns: campaigns lookup failed", error)
    return []
  }
  if (!Array.isArray(data)) return []
  return (data as unknown as RelatedCandidateRow[]).filter(
    (row) => row && isOpenLiveCandidate(row, now) && row.id !== current.id && row.slug !== current.slug
  )
}

/**
 * Loads up to `limit` related open `live` public campaigns for `/chien-dich/[slug]`.
 *
 * Security & resilience invariants:
 * - Strictly creates an anonymous `dbAs()` client internally (NEVER accepts a
 *   user JWT / authenticated client and NEVER uses `dbService()`).
 * - Filters strictly to open `status = 'live'` campaigns in `discover_campaigns`,
 *   the `campaigns` table read, and in-memory defense-in-depth filtering.
 * - Strictly fail-open: any DB or enrichment failure logs and degrades cleanly
 *   (or returns `[]`) so the primary campaign page never crashes.
 */
export async function loadRelatedLiveCampaigns(
  current: RelatedCampaignSource,
  limit = RELATED_CAMPAIGNS_LIMIT,
  now: Date = new Date()
): Promise<RelatedCampaignItem[]> {
  const maxItems = clampLimit(limit)
  if (maxItems === 0) return []

  try {
    // Strictly anonymous client ONLY: never leak an organizer's private/draft/in-review rows.
    const anon = dbAs()
    const perBucketLimit = Math.max(maxItems + 3, 6)
    const otherType: CampaignType = current.type === "give" ? "back" : "give"
    const candidateIds = new Set<string>()
    const fetchedIds = new Set<string>()
    let ranBackfill = false

    const addIds = (ids: readonly string[]) => {
      for (const id of ids) candidateIds.add(id)
    }

    const runBackfill = async () => {
      if (ranBackfill) return
      ranBackfill = true
      const buckets: Promise<string[]>[] = [
        ...(current.categoryId
          ? [
              // Disjoint from Stage 1 (which already queried current.type + current.categoryId).
              discoverLiveBucket(
                anon,
                { type: otherType, categoryId: current.categoryId, limit: perBucketLimit },
                current.id
              ),
            ]
          : []),
        discoverLiveBucket(anon, { type: current.type, categoryId: null, limit: perBucketLimit }, current.id),
        discoverLiveBucket(anon, { type: null, categoryId: null, limit: perBucketLimit }, current.id),
      ]
      const results = await Promise.all(buckets)
      for (const ids of results) addIds(ids)
    }

    if (current.categoryId) {
      addIds(
        await discoverLiveBucket(
          anon,
          { type: current.type, categoryId: current.categoryId, limit: perBucketLimit },
          current.id
        )
      )
      // Keep a spare buffer in case a campaign leaves live status before the card read.
      if (candidateIds.size < maxItems + 2) {
        await runBackfill()
      }
    } else {
      await runBackfill()
    }

    if (candidateIds.size === 0) return []

    const initialIds = [...candidateIds]
    for (const id of initialIds) fetchedIds.add(id)
    const liveRows = await fetchOpenLiveRows(anon, initialIds, current, now)

    // If Stage 1 candidates dropped out (left live / expired / matched slug), backfill now.
    if (current.categoryId && !ranBackfill && liveRows.length < maxItems) {
      await runBackfill()
      const newIds = [...candidateIds].filter((id) => !fetchedIds.has(id))
      for (const id of newIds) fetchedIds.add(id)
      if (newIds.length > 0) {
        liveRows.push(...(await fetchOpenLiveRows(anon, newIds, current, now)))
      }
    }

    if (liveRows.length === 0) return []

    const liveIds = [...new Set(liveRows.map((row) => row.id))]
    const [totals, organizers] = await Promise.all([
      listMoneyTotals(anon, liveIds).catch((totalsError: unknown) => {
        console.error("related campaigns: money totals lookup failed", totalsError)
        return new Map<string, MoneyTotals>()
      }),
      listCampaignOrganizers(anon, liveIds).catch((organizersError: unknown) => {
        console.error("related campaigns: organizers lookup failed", organizersError)
        return new Map<string, PublicOrganizer>()
      }),
    ])

    return selectRelatedLiveCampaigns(liveRows, current, totals, organizers, maxItems, now)
  } catch (error: unknown) {
    console.error("related campaigns: unexpected loader error", error)
    return []
  }
}
