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
import { listMoneyTotals, raisedAmount, type MoneyTotals } from "./statement"
import { dbAs } from "./supabase"

/** Maximum number of related live campaigns shown on `/campaigns/[slug]` (DOS/Give#394). */
export const RELATED_CAMPAIGNS_LIMIT = 3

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
 * Whether `/campaigns/[slug]` may load and render related live campaigns.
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

function parseTimestamp(value: string | null | undefined): number {
  if (!value) return 0
  const parsed = Date.parse(value)
  return Number.isFinite(parsed) ? parsed : 0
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
 * - Strictly keeps `status === "live"` only (excludes `approved` pre-launch,
 *   drafts, in-review, ended, suspended, and cancelled campaigns).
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
  limit = RELATED_CAMPAIGNS_LIMIT
): RelatedCampaignItem[] {
  const maxItems = Math.max(0, Math.trunc(limit))
  if (maxItems === 0 || candidates.length === 0) return []

  const eligible = candidates.filter(
    (row) => row.status === "live" && row.id !== current.id && row.slug !== current.slug
  )
  if (eligible.length === 0) return []

  const ranked = [...eligible].sort((a, b) => {
    const tierDiff = relevanceTier(a, current) - relevanceTier(b, current)
    if (tierDiff !== 0) return tierDiff

    const raisedA = raisedAmount(totals.get(a.id), a.type)
    const raisedB = raisedAmount(totals.get(b.id), b.type)
    const hasGoalA = Number.isFinite(a.goal_amount) && a.goal_amount > 0
    const hasGoalB = Number.isFinite(b.goal_amount) && b.goal_amount > 0
    const progressA = hasGoalA ? raisedA / a.goal_amount : 0
    const progressB = hasGoalB ? raisedB / b.goal_amount : 0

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
        goal_amount: row.goal_amount,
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
    const { data, error } = await db.rpc("discover_campaigns", {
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

/**
 * Loads up to `limit` related `live` public campaigns for `/campaigns/[slug]`.
 *
 * Security & resilience invariants:
 * - Strictly creates an anonymous `dbAs()` client internally (NEVER accepts a
 *   user JWT / authenticated client and NEVER uses `dbService()`).
 * - Filters strictly to `status = 'live'` in both `discover_campaigns` and the
 *   `campaigns` table read, plus in-memory defense-in-depth filtering.
 * - Strictly fail-open: any DB or enrichment failure logs and degrades cleanly
 *   (or returns `[]`) so the primary campaign page never crashes.
 */
export async function loadRelatedLiveCampaigns(
  current: RelatedCampaignSource,
  limit = RELATED_CAMPAIGNS_LIMIT
): Promise<RelatedCampaignItem[]> {
  const maxItems = Math.max(0, Math.trunc(limit))
  if (maxItems === 0) return []

  try {
    // Strictly anonymous client ONLY: never leak an organizer's private/draft/in-review rows.
    const anon = dbAs()
    const perBucketLimit = Math.max(maxItems + 3, 6)
    const candidateIds = new Set<string>()
    const addIds = (ids: readonly string[]) => {
      for (const id of ids) candidateIds.add(id)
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
        const [sameCategoryAny, sameTypeAny, anyLive] = await Promise.all([
          discoverLiveBucket(anon, { type: null, categoryId: current.categoryId, limit: perBucketLimit }, current.id),
          discoverLiveBucket(anon, { type: current.type, categoryId: null, limit: perBucketLimit }, current.id),
          discoverLiveBucket(anon, { type: null, categoryId: null, limit: perBucketLimit }, current.id),
        ])
        addIds(sameCategoryAny)
        addIds(sameTypeAny)
        addIds(anyLive)
      }
    } else {
      const [sameTypeAny, anyLive] = await Promise.all([
        discoverLiveBucket(anon, { type: current.type, categoryId: null, limit: perBucketLimit }, current.id),
        discoverLiveBucket(anon, { type: null, categoryId: null, limit: perBucketLimit }, current.id),
      ])
      addIds(sameTypeAny)
      addIds(anyLive)
    }

    if (candidateIds.size === 0) return []

    const ids = [...candidateIds]
    const { data, error } = await anon.from("campaigns").select(RELATED_CARD_COLUMNS).in("id", ids).eq("status", "live")

    if (error) {
      console.error("related campaigns: campaigns lookup failed", error)
      return []
    }
    if (!Array.isArray(data)) return []

    const liveRows = (data as unknown as RelatedCandidateRow[]).filter(
      (row) => row && row.status === "live" && row.id !== current.id && row.slug !== current.slug
    )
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

    return selectRelatedLiveCampaigns(liveRows, current, totals, organizers, maxItems)
  } catch (error: unknown) {
    console.error("related campaigns: unexpected loader error", error)
    return []
  }
}
