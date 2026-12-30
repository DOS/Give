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

/** Private-use characters that stand in for text while the Markdown rules run. */
const MASK_CHAR = "\uE000"
const REMOVED_CHAR = "\uE001"
const ESCAPED_BASE = 0xe100
const LINK_DEFINITION = /^[ \t]*\[[^\]]+\]:[ \t]+\S+(?:[ \t]+(?:"[^"]*"|'[^']*'|\([^()]*\)))?[ \t]*$/
/** A blank line, heading or horizontal rule: a link definition may follow it directly. */
const NOT_PARAGRAPH = /^[ \t]*(?:#{1,6}[ \t].*|([-*_])(?:[ \t]*\1){2,}[ \t]*)?$/
const PLACEHOLDER_CHARS = /[\uE000\uE001\uE100-\uE17F]/g

/**
 * Number of asterisks in a run that belong to a PII mask (`****1234`,
 * `09****678`, `090***45`, `N***`, `a***@`) rather than to emphasis. In a longer
 * run the rest is emphasis around the mask, as in `**SĐT ******1234**`.
 * `laterRuns` are the runs that follow in the paragraph and could close this one.
 */
function maskLength(run: number, before: string, after: string, openStars: number, laterRuns: () => number[]): number {
  if (run < 3) return 0
  if (run > 7) return run
  const next = after.charAt(0)
  const afterWord = /[\p{L}\p{N}]$/u.test(before)
  if (next === "@" || (afterWord && /\p{N}/u.test(next))) return run
  const afterInitial = /(?:^|[^\p{L}\p{N}])\p{Lu}$/u.test(before)
  if (run === 4) return afterInitial && openStars === 1 && !/[\p{L}\p{N}]/u.test(next) ? 3 : 4
  if (!afterWord) {
    if (!/^\p{N}{3}/u.test(after)) return 0
    // `***100 phần quà***` is emphasis; `***1234` with nothing to close it is a mask.
    if (run === 3) return laterRuns().includes(3) ? 0 : 3
    return laterRuns()[0] === run - 3 ? 3 : 4
  }
  if (afterInitial) return run === 3 && openStars >= 3 ? 0 : 3
  return run > 4 && !/[\p{L}\p{N}]/u.test(next) && openStars < run ? 4 : 0
}

/**
 * Removes paired `*` emphasis delimiters in one paragraph. A delimiter must hug
 * its content, so `2 * 3 * 4` is left alone, and unpaired asterisks are kept.
 */
function unwrapAsteriskEmphasis(paragraph: string): string {
  const parts = paragraph.split(/(\*+)/)
  const kept = parts.map((part, i) => (i % 2 === 1 ? part.length : 0))
  const masks = parts.map(() => 0)
  const openers: number[] = []
  let openStars = 0

  for (let i = 1; i < parts.length; i += 2) {
    const before = parts[i - 1].slice(-2)
    const after = parts[i + 1]
    const laterRuns = () =>
      kept.slice(i + 1).filter((run, j) => {
        const index = i + 1 + j
        return run > 0 && /\S$/.test(parts[index - 1]) && !/^\p{N}/u.test(parts[index + 1])
      })
    const mask = maskLength(kept[i], before, after, openStars, laterRuns)
    masks[i] = mask
    kept[i] -= mask
    if (kept[i] === 0) continue

    // Next to a mask, the leftover delimiters sit on its outer side.
    const maskOpens = mask > 0 && !/[\p{L}\p{N}]$/u.test(before)
    const opensAfterBracket = /[([{"'“‘«]$/.test(before) && /^[^\s\p{P}\uE001\uE100-\uE17F]/u.test(after)
    const canClose = !maskOpens && !opensAfterBracket && /\S$/.test(before)
    const canOpen = maskOpens || (mask === 0 && /^\S/.test(after))

    while (canClose && kept[i] > 0 && openers.length > 0) {
      const opener = openers[openers.length - 1]
      const paired = Math.min(kept[opener], kept[i])
      kept[opener] -= paired
      kept[i] -= paired
      openStars -= paired
      if (kept[opener] === 0) openers.pop()
    }
    if (canOpen && kept[i] > 0) {
      openers.push(i)
      openStars += kept[i]
    }
  }

  return parts.map((part, i) => (i % 2 === 1 ? MASK_CHAR.repeat(masks[i] + kept[i]) : part)).join("")
}

function stripMarkdown(markdown: string): string {
  let text = markdown.replace(PLACEHOLDER_CHARS, "")

  // Shelter backslash-escaped punctuation: it is literal text, never syntax.
  text = text.replace(/\\([\\`*_{}[\]()#+\-.!~>])/g, (_, char: string) =>
    String.fromCharCode(ESCAPED_BASE + char.charCodeAt(0))
  )

  // Preserve GFM autolinks before stripping HTML tags.
  text = text.replace(/<(https?:\/\/[^>\s]+|mailto:[^>\s]+|[^\s<>@/]+@[^\s<>@/]+)>/gi, "$1")

  // Drop raw script/style blocks (including whitespace before `>` or unclosed tails),
  // HTML comments (closed or unclosed), and single/multi-line HTML-like tags.
  text = text.replace(/<script\b[^>]*>[\s\S]*?<\/script\s*>/gi, " ")
  text = text.replace(/<style\b[^>]*>[\s\S]*?<\/style\s*>/gi, " ")
  text = text.replace(/<(?:script|style)\b[\s\S]*$/gi, " ")
  text = text.replace(/<!--[\s\S]*?-->/g, " ")
  text = text.replace(/<!--[\s\S]*$/g, " ")
  text = text.replace(/<\/?[a-zA-Z][^>]*>/g, REMOVED_CHAR)

  // Drop fenced code delimiters and reference link definitions. A definition
  // holds only a destination and an optional title and cannot interrupt a
  // paragraph, so prose such as `[Cập nhật]: Đã trao 50 phần quà` is kept.
  text = text.replace(/^(?:[ \t\uE001]*>[ \t]?)+/gm, "")
  text = text.replace(/^[ \t]*(?:`{3,}|~{3,})[^\n]*$/gm, " ")
  let canDefine = true
  text = text
    .split("\n")
    .map((line) => {
      if (canDefine && LINK_DEFINITION.test(line)) return ""
      canDefine = NOT_PARAGRAPH.test(line)
      return line
    })
    .join("\n")

  // Drop Markdown images completely (matches Markdown.tsx which strips <img>)
  // and unwrap inline/reference links to their visible label. Labels may hold
  // one level of brackets and URLs one level of balanced parens (e.g. Wikipedia
  // URLs or `javascript:alert(1)`), in O(n) zero-backtracking patterns.
  text = text.replace(
    /!\[(?:[^[\]\n]|\[[^[\]\n]*\])*\](?:\([^()\n]*(?:\([^()\n]*\)[^()\n]*)*\)|\[[^\]\n]*\])/g,
    REMOVED_CHAR
  )
  text = text.replace(/\[((?:[^[\]\n]|\[[^[\]\n]*\])+)\]\([^()\n]*(?:\([^()\n]*\)[^()\n]*)*\)/g, "$1")
  text = text.replace(/\[([^\]\n]+)\]\[[^\]\n]*\]/g, "$1")

  // Strip block-level markers: horizontal rules, list bullets, headings. Bullets
  // go first so a numbered heading (`## 1. Kết quả`) keeps its number,
  // and a year at the start of a wrapped line (`2025. Đến nay`) is not a bullet.
  text = text.replace(/^[ \t]*([-*_])(?:[ \t]*\1){2,}[ \t]*$/gm, "\n")
  text = text.replace(/^[ \t\uE001]*(?:[-*+]|\d{1,3}[.)])[ \t]+/gm, "")
  text = text.replace(/^[ \t\uE001]*#{1,6}[ \t]+/gm, "")

  // Unwrap inline code, bold, italic, and strikethrough without mangling snake_case.
  text = text.replace(/`([^`\n]+)`/g, "$1")
  text = text
    .split(/(\n[ \t]*\n)/)
    .map(unwrapAsteriskEmphasis)
    .join("")
  text = text.replace(/~~([^~\n]+)~~/g, "$1")
  text = text.replace(/(^|[^\p{L}\p{N}_])__([^_\n]+)__(?=$|[^\p{L}\p{N}_])/gu, "$1$2")
  text = text.replace(/(^|[^\p{L}\p{N}_])_([^_\n]+)_(?=$|[^\p{L}\p{N}_])/gu, "$1$2")

  // Restore the sheltered characters and normalize whitespace.
  text = text.replaceAll(MASK_CHAR, "*").replaceAll(REMOVED_CHAR, " ")
  text = text.replace(/[\uE100-\uE17F]/g, (char) => String.fromCharCode(char.charCodeAt(0) - ESCAPED_BASE))
  return text.replace(/\s+/g, " ").trim()
}

/** Cuts plain text at a word boundary, by code point, without leaving half of a bare URL. */
export function truncatePlainText(text: string, maxLength: number): string {
  const chars = Array.from(text)
  if (chars.length <= maxLength) return text
  if (maxLength <= 1) return "…"

  const slice = chars.slice(0, maxLength - 1).join("")
  const lastSpace = slice.lastIndexOf(" ")
  const minBreak = Math.floor((maxLength - 1) * 0.6)
  let truncated = lastSpace >= minBreak ? slice.slice(0, lastSpace) : slice
  // A URL the cut landed inside is dropped whole: half a link is a wrong link.
  if (truncated === slice && !/\s/.test(chars[maxLength - 1])) {
    truncated = truncated.replace(/[([<]?(?:https?:\/\/|www\.)\S*$/i, "")
  }
  truncated = truncated.trimEnd()
  return truncated ? `${truncated}…` : ""
}

/**
 * Strips Markdown syntax and raw HTML tags into clean plain text suitable for
 * JSX text rendering (ZERO `dangerouslySetInnerHTML`). Truncates cleanly at a
 * word boundary without splitting Unicode surrogate pairs or bare URLs.
 *
 * Input is Markdown. Do not run it on its own output: a leading `- ` or a
 * literal `*` that survived the first run would then read as syntax. Use
 * `truncatePlainText` for text that is already plain.
 */
export function plainTextExcerpt(
  markdown: string | null | undefined,
  maxLength: number = FOLLOWING_UPDATES_EXCERPT_MAX_CHARS
): string {
  if (typeof markdown !== "string" || markdown.trim() === "") return ""
  const safeMax = Number.isFinite(maxLength) ? Math.max(1, Math.trunc(maxLength)) : FOLLOWING_UPDATES_EXCERPT_MAX_CHARS

  return truncatePlainText(stripMarkdown(markdown.slice(0, MARKDOWN_SCAN_LIMIT).replace(/\r\n?/g, "\n")), safeMax)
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
