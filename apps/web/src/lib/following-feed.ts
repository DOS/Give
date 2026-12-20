import {
  campaignUpdatePath,
  isPublicPrelaunch,
  isPublicStatus,
  listViewerCampaignUpdates,
  type CampaignStatus,
  type CampaignType,
  type CampaignUpdateVisibility,
  type Db,
} from "./campaigns"
import type { FollowedCampaign } from "./follows"
import { isUuid } from "./ids"
import { SLUG_PATTERN } from "./slug"
import { listPublishedImpactReportCampaignIds } from "./transparency"

/**
 * Following Hub 2.0 data helpers for `/quan-ly/theo-doi` (DOS/Give#408).
 *
 * Security & privacy invariants:
 * - Never calls `dbService()`; every query executes under the caller's own
 *   authenticated `dbAs(session.accessToken)` client.
 * - Updates are fetched exclusively via `listViewerCampaignUpdates`
 *   (`give.list_campaign_updates_for_viewer`), where PostgreSQL redacts
 *   backers-only update bodies (`body: null, locked: true`) for non-supporters.
 *   As defense-in-depth, locked updates ALWAYS get `excerpt: null`.
 * - Updates and closing impact reports are queried ONLY for `isPublicStatus`
 *   campaigns (never `approved` pre-launch teasers, drafts, suspended, or
 *   cancelled campaigns).
 * - Fan-out is strictly bounded to at most 20 public followed campaigns in
 *   parallel chunks of 5 via `Promise.allSettled`, so a failing campaign never
 *   crashes `/quan-ly/theo-doi`.
 * - Excerpts are stripped to plain text (rendered as JSX text, never HTML).
 * - URL status filter uses a strict allowlist so `requireSession` return paths
 *   are immune to open redirects.
 */

export const FOLLOWING_STATUS_FILTERS = ["all", "live", "prelaunch", "ended"] as const
export type FollowingStatusFilter = (typeof FOLLOWING_STATUS_FILTERS)[number]

export const FOLLOWING_STATUS_LABELS: Record<FollowingStatusFilter, string> = {
  all: "Tất cả",
  live: "Đang gây quỹ",
  prelaunch: "Sắp ra mắt",
  ended: "Đã kết thúc",
}

/** Public lifecycle statuses considered "Đã kết thúc" in the status filter tabs. */
const ENDED_PUBLIC_STATUSES: ReadonlySet<CampaignStatus> = new Set(["settling", "succeeded", "failed", "closed"])

/** Hard cap on public followed campaigns queried for the unified updates stream. */
export const FOLLOWING_UPDATES_MAX_CAMPAIGNS = 20

/** Bounded parallelism per batch when fetching viewer updates across followed campaigns. */
export const FOLLOWING_UPDATES_CONCURRENCY = 5

/** Maximum number of newest updates rendered in the unified updates stream. */
export const FOLLOWING_UPDATES_MAX_ITEMS = 15

/** Maximum character length (including trailing ellipsis) for plain-text update excerpts. */
export const FOLLOWING_UPDATES_EXCERPT_MAX_CHARS = 220

/** Upper bound on markdown characters scanned per update to keep stripping O(1)-bounded. */
const MARKDOWN_SCAN_LIMIT = 4_000

/** Live campaigns closing within 7 days display the "Sắp hết hạn" urgency badge. */
export const CLOSING_SOON_DAYS = 7
const CLOSING_SOON_WINDOW_MS = CLOSING_SOON_DAYS * 86_400_000

export interface FollowingFeedUpdate {
  id: string
  campaign_id: string
  campaign_slug: string
  campaign_title: string
  campaign_type: CampaignType
  title: string
  /** Plain-text excerpt, strictly `null` whenever `locked === true`. */
  excerpt: string | null
  visibility: CampaignUpdateVisibility
  locked: boolean
  published_at: string
  created_at: string
  /** Validated deep-link to `/chien-dich/[slug]#cap-nhat-<id>`. */
  href: string
}

export interface FollowingUpdatesStreamResult {
  updates: FollowingFeedUpdate[]
  /** Number of public followed campaigns actually queried (at most 20). */
  scannedCampaignCount: number
  /** Total distinct public followed campaigns eligible before the 20-campaign cap. */
  totalPublicCampaignCount: number
  /** Number of per-campaign fetches that rejected (isolated via Promise.allSettled). */
  failedCampaignCount: number
}

export interface FollowingStatusCounts {
  all: number
  live: number
  prelaunch: number
  ended: number
}

// ---------------------------------------------------------------------------
// URL status filter parsing & safe href building
// ---------------------------------------------------------------------------

function firstParam(value: string | string[] | undefined): string {
  return (Array.isArray(value) ? value[0] : value)?.trim() ?? ""
}

export function isFollowingStatusFilter(value: string): value is FollowingStatusFilter {
  return (FOLLOWING_STATUS_FILTERS as readonly string[]).includes(value)
}

/**
 * Parses `/quan-ly/theo-doi?status=...` against the strict allowlist.
 * Any unknown, missing, or tampered value falls back to `"all"`.
 */
export function parseFollowingStatusFilter(
  params: Record<string, string | string[] | undefined>
): FollowingStatusFilter {
  const raw = firstParam(params.status)
  return isFollowingStatusFilter(raw) ? raw : "all"
}

/**
 * Builds a canonical internal `/quan-ly/theo-doi` URL for a status tab.
 * Guaranteed to return one of the 4 allowlisted paths so it is always safe
 * to pass to `requireSession(...)` and `/auth/login?return_path=...`.
 */
export function followingHref(status: FollowingStatusFilter): string {
  if (status === "all" || !isFollowingStatusFilter(status)) return "/quan-ly/theo-doi"
  return `/quan-ly/theo-doi?status=${status}`
}

// ---------------------------------------------------------------------------
// Campaign classification, filtering & urgency helpers
// ---------------------------------------------------------------------------

export function isValidCampaignSlug(slug: unknown): slug is string {
  return typeof slug === "string" && slug.length > 0 && slug.length <= 80 && SLUG_PATTERN.test(slug)
}

/**
 * Validates both campaign slug (`SLUG_PATTERN`, <=80 chars) and update UUID
 * before returning `/chien-dich/[slug]#cap-nhat-<id>`, or `null` if invalid.
 */
export function safeFollowingUpdateHref(slug: unknown, updateId: unknown): string | null {
  if (!isValidCampaignSlug(slug) || !isUuid(updateId)) return null
  return campaignUpdatePath(slug, updateId)
}

export function isFollowedPrelaunch(
  campaign: Pick<FollowedCampaign, "status" | "prelaunch_public" | "starts_at">,
  now: Date = new Date()
): boolean {
  return isPublicPrelaunch(campaign, now) || campaign.status === "approved"
}

export function isFollowedEnded(campaign: Pick<FollowedCampaign, "status">): boolean {
  return ENDED_PUBLIC_STATUSES.has(campaign.status)
}

export function matchesFollowingStatus(
  campaign: Pick<FollowedCampaign, "status" | "prelaunch_public" | "starts_at">,
  status: FollowingStatusFilter,
  now: Date = new Date()
): boolean {
  switch (status) {
    case "all":
      return true
    case "live":
      return campaign.status === "live"
    case "prelaunch":
      return isFollowedPrelaunch(campaign, now)
    case "ended":
      return isFollowedEnded(campaign)
  }
}

export function filterFollowingCampaigns(
  campaigns: readonly FollowedCampaign[],
  status: FollowingStatusFilter,
  now: Date = new Date()
): FollowedCampaign[] {
  if (status === "all") return [...campaigns]
  return campaigns.filter((campaign) => matchesFollowingStatus(campaign, status, now))
}

export function countFollowingByStatus(
  campaigns: readonly FollowedCampaign[],
  now: Date = new Date()
): FollowingStatusCounts {
  let live = 0
  let prelaunch = 0
  let ended = 0
  for (const campaign of campaigns) {
    if (campaign.status === "live") live += 1
    else if (isFollowedPrelaunch(campaign, now)) prelaunch += 1
    else if (isFollowedEnded(campaign)) ended += 1
  }
  return { all: campaigns.length, live, prelaunch, ended }
}

/**
 * True when a live campaign has a valid future `ends_at` within 7 days.
 * Returns `false` for non-live statuses, missing/malformed `ends_at`, or
 * already-expired campaigns (`ends_at <= now`).
 */
export function isClosingSoon(campaign: Pick<FollowedCampaign, "status" | "ends_at">, now: Date = new Date()): boolean {
  if (campaign.status !== "live" || typeof campaign.ends_at !== "string") return false
  const endsMs = Date.parse(campaign.ends_at)
  if (Number.isNaN(endsMs)) return false
  const msLeft = endsMs - now.getTime()
  return msLeft > 0 && msLeft <= CLOSING_SOON_WINDOW_MS
}

// ---------------------------------------------------------------------------
// XSS-safe Markdown-to-plain-text excerpt builder
// ---------------------------------------------------------------------------

/**
 * Strips Markdown syntax and raw HTML tags into clean plain text suitable for
 * JSX text rendering (ZERO `dangerouslySetInnerHTML`). Truncates cleanly at a
 * word boundary without splitting Unicode surrogate pairs.
 */
export function plainTextExcerpt(
  markdown: string | null | undefined,
  maxLength: number = FOLLOWING_UPDATES_EXCERPT_MAX_CHARS
): string {
  if (typeof markdown !== "string" || markdown.trim() === "") return ""
  const safeMax = Number.isFinite(maxLength) ? Math.max(1, Math.trunc(maxLength)) : FOLLOWING_UPDATES_EXCERPT_MAX_CHARS

  let text = markdown.slice(0, MARKDOWN_SCAN_LIMIT).replace(/\r\n?/g, "\n")

  // Preserve GFM autolinks before stripping HTML tags.
  text = text.replace(/<(https?:\/\/[^>\s]+|mailto:[^>\s]+)>/gi, "$1")

  // Drop raw script/style blocks (including whitespace before `>` or unclosed tails),
  // HTML comments (closed or unclosed), and single/multi-line HTML-like tags.
  text = text.replace(/<script\b[^>]*>[\s\S]*?<\/script\s*>/gi, " ")
  text = text.replace(/<style\b[^>]*>[\s\S]*?<\/style\s*>/gi, " ")
  text = text.replace(/<(?:script|style)\b[\s\S]*$/gi, " ")
  text = text.replace(/<!--[\s\S]*?-->/g, " ")
  text = text.replace(/<!--[\s\S]*$/g, " ")
  text = text.replace(/<\/?[a-zA-Z][^>]*>/g, " ")

  // Drop fenced code delimiters and reference link definitions.
  text = text.replace(/^[ \t]*(?:`{3,}|~{3,})[^\n]*$/gm, " ")
  text = text.replace(/^[ \t]*\[[^\]\n]+\]:[ \t]+\S+.*$/gm, " ")

  // Drop Markdown images completely (matches Markdown.tsx which strips <img>)
  // and unwrap inline/reference links to their visible label. Uses an O(n)
  // zero-backtracking pattern for one level of balanced parens (e.g. Wikipedia
  // URLs or `javascript:alert(1)`).
  text = text.replace(/!\[[^\]\n]*\]\([^()\n]*(?:\([^()\n]*\)[^()\n]*)*\)/g, " ")
  text = text.replace(/!\[[^\]\n]*\]\[[^\]\n]*\]/g, " ")
  text = text.replace(/\[([^\]\n]+)\]\([^()\n]*(?:\([^()\n]*\)[^()\n]*)*\)/g, "$1")
  text = text.replace(/\[([^\]\n]+)\]\[[^\]\n]*\]/g, "$1")

  // Strip block-level markers: horizontal rules, headings, blockquotes, list bullets.
  text = text.replace(/^[ \t]*([-*_])(?:[ \t]*\1){2,}[ \t]*$/gm, " ")
  text = text.replace(/^[ \t]*#{1,6}[ \t]+/gm, "")
  text = text.replace(/^(?:[ \t]*>[ \t]?)+/gm, "")
  text = text.replace(/^[ \t]*(?:[-*+]|\d+[.)])[ \t]+/gm, "")

  // Unwrap inline code, bold, italic, and strikethrough without mangling snake_case.
  text = text.replace(/`([^`\n]+)`/g, "$1")
  text = text.replace(/\*\*([^*\n]+)\*\*/g, "$1")
  text = text.replace(/~~([^~\n]+)~~/g, "$1")
  text = text.replace(/(^|[^\p{L}\p{N}_])__([^_\n]+)__(?=$|[^\p{L}\p{N}_])/gu, "$1$2")
  text = text.replace(/\*([^*\n]+)\*/g, "$1")
  text = text.replace(/(^|[^\p{L}\p{N}_])_([^_\n]+)_(?=$|[^\p{L}\p{N}_])/gu, "$1$2")

  // Unescape backslash-escaped markdown punctuation and normalize whitespace.
  text = text.replace(/\\([\\`*_{}[\]()#+\-.!~>])/g, "$1")
  text = text.replace(/\s+/g, " ").trim()

  if (!text) return ""

  const chars = Array.from(text)
  if (chars.length <= safeMax) return text
  if (safeMax === 1) return "…"

  const slice = chars.slice(0, safeMax - 1).join("")
  const lastSpace = slice.lastIndexOf(" ")
  const minBreak = Math.floor((safeMax - 1) * 0.6)
  const truncated = (lastSpace >= minBreak ? slice.slice(0, lastSpace) : slice).trimEnd()
  return `${truncated}…`
}

// ---------------------------------------------------------------------------
// Bounded, fail-isolated data loaders (caller-authenticated dbAs only)
// ---------------------------------------------------------------------------

function isJwtRejectedError(error: unknown): boolean {
  const code = (error as { code?: unknown } | null)?.code
  return code === "PGRST301" || code === "PGRST303"
}

function dedupePublicFollowedCampaigns(campaigns: readonly FollowedCampaign[]): FollowedCampaign[] {
  const seen = new Set<string>()
  const publicCampaigns: FollowedCampaign[] = []
  for (const campaign of campaigns) {
    if (!isPublicStatus(campaign.status)) continue
    if (!isUuid(campaign.campaign_id) || !isValidCampaignSlug(campaign.slug)) continue
    if (seen.has(campaign.campaign_id)) continue
    seen.add(campaign.campaign_id)
    publicCampaigns.push(campaign)
  }
  return publicCampaigns
}

function compareUpdatesDesc(a: FollowingFeedUpdate, b: FollowingFeedUpdate): number {
  const msA = Date.parse(a.created_at)
  const msB = Date.parse(b.created_at)
  const validA = !Number.isNaN(msA)
  const validB = !Number.isNaN(msB)
  if (validA && validB && msB !== msA) return msB - msA
  if (validA !== validB) return validB ? 1 : -1
  if (b.created_at !== a.created_at) return b.created_at > a.created_at ? 1 : -1
  if (b.id !== a.id) return b.id > a.id ? 1 : -1
  return 0
}

/**
 * Loads up to 15 newest published updates across the donor's top 20 public
 * followed campaigns in bounded parallel chunks of 5 via `Promise.allSettled`.
 *
 * Uses `listViewerCampaignUpdates` (`give.list_campaign_updates_for_viewer`)
 * under the caller's `dbAs(session.accessToken)` client so backers-only
 * redaction is enforced inside PostgreSQL.
 */
export async function loadFollowingUpdatesStream(
  db: Db,
  followedCampaigns: readonly FollowedCampaign[]
): Promise<FollowingUpdatesStreamResult> {
  const publicCampaigns = dedupePublicFollowedCampaigns(followedCampaigns)
  const totalPublicCampaignCount = publicCampaigns.length
  const targetCampaigns = publicCampaigns.slice(0, FOLLOWING_UPDATES_MAX_CAMPAIGNS)

  if (targetCampaigns.length === 0) {
    return {
      updates: [],
      scannedCampaignCount: 0,
      totalPublicCampaignCount: 0,
      failedCampaignCount: 0,
    }
  }

  const merged: FollowingFeedUpdate[] = []
  const seenUpdateIds = new Set<string>()
  let failedCampaignCount = 0

  for (let i = 0; i < targetCampaigns.length; i += FOLLOWING_UPDATES_CONCURRENCY) {
    const chunk = targetCampaigns.slice(i, i + FOLLOWING_UPDATES_CONCURRENCY)
    const settled = await Promise.allSettled(
      chunk.map(async (campaign) => ({
        campaign,
        updates: await listViewerCampaignUpdates(db, campaign.campaign_id),
      }))
    )

    for (let j = 0; j < settled.length; j += 1) {
      const outcome = settled[j]
      if (outcome.status === "rejected") {
        if (isJwtRejectedError(outcome.reason)) {
          throw outcome.reason
        }
        failedCampaignCount += 1
        console.warn("following-feed: listViewerCampaignUpdates failed", {
          campaignId: chunk[j]?.campaign_id,
          code:
            outcome.reason && typeof outcome.reason === "object" && "code" in outcome.reason
              ? String((outcome.reason as { code?: unknown }).code)
              : undefined,
        })
        continue
      }

      const { campaign, updates } = outcome.value
      for (const update of updates) {
        if (!isUuid(update.id) || seenUpdateIds.has(update.id)) continue
        if (update.campaign_id !== campaign.campaign_id) continue
        if (!update.published_at || Number.isNaN(Date.parse(update.published_at))) continue

        const title = update.title.trim()
        if (!title) continue

        const href = safeFollowingUpdateHref(campaign.slug, update.id)
        if (!href) continue

        const createdAt = !Number.isNaN(Date.parse(update.created_at)) ? update.created_at : update.published_at
        const locked = update.locked === true || (update.visibility === "backers" && update.body === null)
        const excerpt = locked ? null : plainTextExcerpt(update.body, FOLLOWING_UPDATES_EXCERPT_MAX_CHARS) || null

        seenUpdateIds.add(update.id)
        merged.push({
          id: update.id,
          campaign_id: campaign.campaign_id,
          campaign_slug: campaign.slug,
          campaign_title: campaign.title,
          campaign_type: campaign.type,
          title,
          excerpt,
          visibility: update.visibility,
          locked,
          published_at: update.published_at,
          created_at: createdAt,
          href,
        })
      }
    }
  }

  merged.sort(compareUpdatesDesc)
  return {
    updates: merged.slice(0, FOLLOWING_UPDATES_MAX_ITEMS),
    scannedCampaignCount: targetCampaigns.length,
    totalPublicCampaignCount,
    failedCampaignCount,
  }
}

/**
 * Loads the set of public followed campaign IDs that have a published closing
 * impact report via `listPublishedImpactReportCampaignIds`.
 *
 * Strictly skips non-public and pre-launch (`approved`) campaigns and degrades
 * cleanly to an empty set on query error so `/quan-ly/theo-doi` never crashes.
 */
export async function loadFollowingImpactReportIds(
  db: Db,
  followedCampaigns: readonly FollowedCampaign[]
): Promise<Set<string>> {
  const publicIds = dedupePublicFollowedCampaigns(followedCampaigns).map((c) => c.campaign_id)
  if (publicIds.length === 0) return new Set()

  const allowed = new Set(publicIds)
  try {
    const published = await listPublishedImpactReportCampaignIds(db, publicIds)
    const filtered = new Set<string>()
    for (const id of published) {
      if (allowed.has(id)) filtered.add(id)
    }
    return filtered
  } catch (error) {
    if (isJwtRejectedError(error)) throw error
    console.warn("following-feed: listPublishedImpactReportCampaignIds failed", {
      code:
        error && typeof error === "object" && "code" in error ? String((error as { code?: unknown }).code) : undefined,
    })
    return new Set()
  }
}
