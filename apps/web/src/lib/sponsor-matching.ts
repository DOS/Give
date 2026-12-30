import type { BadgeTone } from "@/components/ui/Badge"
import type { CampaignStatus, CampaignType, Db, ListedCampaign } from "./campaigns"

/**
 * Public corporate sponsor matching (1:1 matching rounds) for `give` campaigns
 * (DOS/Give#490).
 *
 * Security, privacy & zero-custody money invariants:
 * - Reads strictly via the public RPC `give.list_public_campaign_sponsor_matches`
 *   (granted to `anon`, `authenticated`, `service_role`; fail-closed unless the
 *   campaign is `give` and `give.is_public_status(status)`).
 * - Never mutates or adds sponsor commitments to community raised totals or
 *   ledger balances (`paid_amount`, `other_in_amount`, `remaining_amount`).
 * - Strictly sanitizes external website URLs (`https:` only, public hostname,
 *   no credentials/localhost/IP literals/control chars, max 300 chars) and
 *   sponsor logo URLs (same rules, max 500 chars, rejecting `.svg` / `svg`
 *   paths to prevent SVG XSS).
 */

export const PUBLIC_SPONSOR_MATCH_STATUSES = ["active", "paused", "closed_pending_transfer", "fulfilled"] as const

export type PublicSponsorMatchStatus = (typeof PUBLIC_SPONSOR_MATCH_STATUSES)[number]

const PUBLIC_SPONSOR_MATCH_STATUS_SET: ReadonlySet<string> = new Set(PUBLIC_SPONSOR_MATCH_STATUSES)

export interface PublicCampaignSponsorMatch {
  id: string
  campaign_id: string
  sponsor_name: string
  sponsor_tagline: string | null
  sponsor_website_url: string | null
  sponsor_logo_url: string | null
  ratio_num: number
  ratio_den: number
  match_cap_vnd: number
  starts_at: string
  ends_at: string | null
  status: PublicSponsorMatchStatus
  eligible_community_vnd: number
  matched_commitment_vnd: number
  remaining_cap_vnd: number
  /** `false` only when the raw RPC `remaining_cap_vnd` was null/malformed (while `remaining_cap_vnd` stays fail-closed `0`). */
  remaining_cap_known?: boolean
  verified_amount_vnd: number | null
  eligible_at_fulfillment_vnd: number | null
  fulfilled_at: string | null
  settlement_booked_at: string | null
}

export type SponsorMatchWindowState = "open" | "not_started" | "ended" | "invalid"

export type SponsorMatchClockInput = Date | number | string

export interface SponsorMatchPreview {
  donationVnd: number
  sponsorMatchVnd: number
  totalImpactVnd: number
  cappedByRemaining: boolean
}

export interface SponsorMatchStatusMeta {
  label: string
  tone: BadgeTone
  shortLabel: string
}

export const SPONSOR_WEBSITE_MAX_LENGTH = 300
export const SPONSOR_LOGO_MAX_LENGTH = 500

/** Cache lifetime (seconds) for batched anonymous sponsor-match badges on `/` and `/chien-dich`. */
export const SPONSOR_MATCH_BADGE_REVALIDATE_SECONDS = 180

/** Cache lifetime (seconds) for the public CSR 1:1 showcase snapshot on `/doanh-nghiep`. */
export const SPONSOR_MATCH_SHOWCASE_REVALIDATE_SECONDS = 180

/** Max concurrent anonymous `list_public_campaign_sponsor_matches` RPC calls per batch. */
export const SPONSOR_MATCH_BATCH_CONCURRENCY = 6

/** Hard upper bound on distinct public `give` campaign IDs queried per badge batch. */
export const SPONSOR_MATCH_BATCH_MAX_IDS = 48

/** Bounded scan of recent public `give` campaigns for the `/doanh-nghiep` live CSR showcase. */
export const SPONSOR_MATCH_SHOWCASE_SCAN_LIMIT = 24

/** Max matched campaigns displayed as showcase cards on `/doanh-nghiep`. */
export const SPONSOR_MATCH_SHOWCASE_DISPLAY_LIMIT = 6

export interface PublicSponsorMatchBadge {
  ratioLabel: string
  maxCapVnd: number
  sponsorCount: number
  isActive: boolean
}

export interface SponsorMatchCandidateCampaign {
  id: string
  type: CampaignType
  status: CampaignStatus
}

export interface PublicCsrShowcaseCampaign {
  campaignId: string
  slug: string
  title: string
  campaignStatus: CampaignStatus
  organizerName: string | null
  organizerVerified: boolean
  primaryMatch: PublicCampaignSponsorMatch
  matchCount: number
  totalCapVnd: number
  totalVerifiedMatchedVnd: number
  totalOpenCommitmentVnd: number
}

export interface PublicCsrShowcaseTotals {
  matchedCampaignCount: number
  activeCampaignCount: number
  totalMatchRounds: number
  distinctSponsorCount: number
  totalMatchCapVnd: number
  totalVerifiedMatchedVnd: number
  totalOpenCommitmentVnd: number
  totalEligibleCommunityVnd: number
}

export interface PublicCsrShowcase {
  campaigns: PublicCsrShowcaseCampaign[]
  totals: PublicCsrShowcaseTotals
  isTruncated: boolean
}

export interface PublicSponsorMatchBatchOptions {
  concurrency?: number
  maxIds?: number
  useCache?: boolean
}

export interface PublicCsrShowcaseOptions {
  scanLimit?: number
  displayLimit?: number
  concurrency?: number
  useCache?: boolean
}

const CONTROL_CHAR_RE = /[\u0000-\u001f\u007f]/
const IPV4_LITERAL_RE = /^\d{1,3}(\.\d{1,3}){3}$/
const NUMERIC_OR_HEX_HOST_RE = /^(\d+|0x[\da-f]+)(\.(\d+|0x[\da-f]+))*$/i
const DNS_LABEL_RE = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i
const PUBLIC_TLD_RE = /^(?:[a-z]{2,63}|xn--[a-z0-9-]{2,59})$/i
const BLOCKED_HOST_SUFFIXES = [".localhost", ".local", ".internal", ".home.arpa", ".localdomain"] as const

const SVG_PATH_RE = /\.svgz?(?:$|[/?#;.]|\s)/i
const SVG_SEGMENT_RE = /(?:^|\/)svg(?:\/|$)/i
const SVG_QUERY_OR_TRANSFORM_RE =
  /(?:^|[&/?,])(?:format|fm|type|ext|f)=svg(?:$|[&/?+,])|(?:^|\/)f_svg(?:\/|,|$)|image\/svg/i

/** Safely parses a bigint/numeric field from PostgREST into a finite non-negative integer. */
function safeNonNegativeInt(value: unknown): number {
  if (typeof value === "bigint") {
    if (value <= BigInt(0)) return 0
    return value > BigInt(Number.MAX_SAFE_INTEGER) ? Number.MAX_SAFE_INTEGER : Number(value)
  }
  const n =
    typeof value === "number" ? value : typeof value === "string" && value.trim() !== "" ? Number(value.trim()) : NaN
  if (!Number.isFinite(n) || n <= 0) return 0
  return Math.min(Number.MAX_SAFE_INTEGER, Math.trunc(n))
}

function safePositiveInt(value: unknown, fallback: number): number {
  const n = safeNonNegativeInt(value)
  return n > 0 ? n : fallback
}

function safeNullableNonNegativeInt(value: unknown): number | null {
  if (value === null || value === undefined || value === "") return null
  if (typeof value === "bigint") {
    if (value < BigInt(0)) return null
    return value > BigInt(Number.MAX_SAFE_INTEGER) ? Number.MAX_SAFE_INTEGER : Number(value)
  }
  const n =
    typeof value === "number" ? value : typeof value === "string" && value.trim() !== "" ? Number(value.trim()) : NaN
  if (!Number.isFinite(n) || n < 0) return null
  // `+ 0` normalizes JavaScript `-0` (e.g. `"-0"`) to `+0`.
  return Math.min(Number.MAX_SAFE_INTEGER, Math.trunc(n) + 0)
}

function safeRequiredString(value: unknown): string | null {
  if (typeof value !== "string") return null
  const trimmed = value.trim()
  return trimmed.length > 0 ? trimmed : null
}

function safeOptionalString(value: unknown): string | null {
  if (typeof value !== "string") return null
  const trimmed = value.trim()
  return trimmed.length > 0 ? trimmed : null
}

export function isPublicSponsorMatchStatus(value: unknown): value is PublicSponsorMatchStatus {
  return typeof value === "string" && PUBLIC_SPONSOR_MATCH_STATUS_SET.has(value)
}

function parseStrictHttpsUrl(url: string | null | undefined, maxLength: number): URL | null {
  if (typeof url !== "string") return null
  if (CONTROL_CHAR_RE.test(url)) return null
  const trimmed = url.trim()
  if (trimmed.length === 0 || trimmed.length > maxLength) return null
  if (/\s/.test(trimmed)) return null

  let parsed: URL
  try {
    parsed = new URL(trimmed)
  } catch {
    return null
  }

  if (parsed.protocol !== "https:") return null
  if (parsed.username !== "" || parsed.password !== "") return null
  if (parsed.port !== "") return null

  const normalized = parsed.toString()
  if (normalized.length > maxLength || CONTROL_CHAR_RE.test(normalized)) return null

  const host = parsed.hostname.toLowerCase().replace(/\.$/, "")
  if (!host || host.length > 253) return null
  if (host === "localhost" || BLOCKED_HOST_SUFFIXES.some((suffix) => host.endsWith(suffix))) return null
  // Reject IPv6 brackets / colons, IPv4 dotted-quad, and integer/hex/octal IP host forms.
  if (host.startsWith("[") || host.includes(":") || IPV4_LITERAL_RE.test(host) || NUMERIC_OR_HEX_HOST_RE.test(host)) {
    return null
  }

  const labels = host.split(".")
  if (labels.length < 2) return null
  for (const label of labels) {
    if (!DNS_LABEL_RE.test(label)) return null
  }
  const tld = labels[labels.length - 1]
  if (!tld || !PUBLIC_TLD_RE.test(tld)) return null

  return parsed
}

/**
 * Validates and normalizes a corporate sponsor website URL.
 * Strictly `https:` only, public DNS hostname (rejects `localhost`, IP literals,
 * userinfo/credentials, non-default ports, control characters, `javascript:`, `data:`),
 * max 300 characters.
 */
export function sanitizeSponsorExternalUrl(url: string | null | undefined): string | null {
  const parsed = parseStrictHttpsUrl(url, SPONSOR_WEBSITE_MAX_LENGTH)
  return parsed ? parsed.toString() : null
}

function safeDecodeURIComponent(value: string): string {
  try {
    return decodeURIComponent(value)
  } catch {
    return value
  }
}

/**
 * Validates and normalizes a corporate sponsor logo URL.
 * Enforces the same strict `https:` hostname rules up to 500 chars, and
 * rejects `.svg` / `svg` paths or SVG format transforms to prevent SVG XSS.
 */
export function sanitizeSponsorLogoUrl(url: string | null | undefined): string | null {
  const parsed = parseStrictHttpsUrl(url, SPONSOR_LOGO_MAX_LENGTH)
  if (!parsed) return null

  const rawPath = parsed.pathname
  const decodedPath = safeDecodeURIComponent(rawPath)
  const rawSearch = parsed.search
  const decodedSearch = safeDecodeURIComponent(rawSearch)

  for (const pathCandidate of [rawPath, decodedPath]) {
    if (
      SVG_PATH_RE.test(pathCandidate) ||
      SVG_SEGMENT_RE.test(pathCandidate) ||
      SVG_QUERY_OR_TRANSFORM_RE.test(pathCandidate)
    ) {
      return null
    }
  }
  for (const searchCandidate of [rawSearch, decodedSearch]) {
    if (SVG_QUERY_OR_TRANSFORM_RE.test(searchCandidate) || SVG_PATH_RE.test(searchCandidate)) {
      return null
    }
  }

  return parsed.toString()
}

/**
 * Extracts 1–2 uppercase Unicode initials from a sponsor's display name for
 * safe monogram fallback badges (never splits UTF-16 surrogate pairs).
 */
export function sponsorMonogram(name: string): string {
  const cleaned = typeof name === "string" ? name.trim() : ""
  if (!cleaned) return "DN"

  const tokens = cleaned
    .split(/\s+/)
    .map((token) => token.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, ""))
    .filter((token) => token.length > 0)

  if (tokens.length === 0) {
    const first = Array.from(cleaned)[0]
    return first ? first.toLocaleUpperCase("vi-VN") : "DN"
  }

  const firstChar = Array.from(tokens[0])[0]
  if (tokens.length === 1) {
    return firstChar ? firstChar.toLocaleUpperCase("vi-VN") : "DN"
  }

  const lastChar = Array.from(tokens[tokens.length - 1])[0]
  return `${firstChar ?? ""}${lastChar ?? ""}`.toLocaleUpperCase("vi-VN") || "DN"
}

export function formatSponsorMatchRatio(ratioNum: number, ratioDen: number): string {
  const num = safePositiveInt(ratioNum, 1)
  const den = safePositiveInt(ratioDen, 1)
  return `${num}:${den}`
}

/**
 * Clear Vietnamese status labels and semantic badge tones for public sponsor
 * matching rounds.
 */
export function sponsorMatchStatusMeta(status: PublicSponsorMatchStatus): SponsorMatchStatusMeta {
  switch (status) {
    case "active":
      return {
        label: "Đang tài trợ đối ứng 1:1",
        shortLabel: "Đang mở đối ứng",
        tone: "brand",
      }
    case "paused":
      return {
        label: "Tạm dừng nhận đối ứng",
        shortLabel: "Tạm dừng",
        tone: "warning",
      }
    case "closed_pending_transfer":
      return {
        label: "Đã chốt đợt · chờ doanh nghiệp chuyển khoản",
        shortLabel: "Chờ chuyển khoản",
        tone: "info",
      }
    case "fulfilled":
      return {
        label: "Đã đối soát sao kê",
        shortLabel: "Đã đối soát",
        tone: "brand",
      }
  }
}

/**
 * Computes an interactive preview of a donor's contribution + corporate sponsor
 * matching commitment using exact integer floor arithmetic.
 *
 * - Clamps negative, NaN, and non-finite inputs to `0`.
 * - Caps `sponsorMatchVnd` strictly at `Math.max(0, remainingCapVnd)`.
 */
export function computeSponsorMatchPreview(
  donationVnd: number,
  remainingCapVnd: number,
  ratioNum = 1,
  ratioDen = 1
): SponsorMatchPreview {
  const safeDonation = safeNonNegativeInt(donationVnd)
  const safeRemaining = safeNonNegativeInt(remainingCapVnd)
  const validRatio =
    Number.isFinite(ratioNum) && Number.isFinite(ratioDen) && Math.trunc(ratioNum) > 0 && Math.trunc(ratioDen) > 0

  if (safeDonation === 0 || !validRatio) {
    return {
      donationVnd: safeDonation,
      sponsorMatchVnd: 0,
      totalImpactVnd: safeDonation,
      cappedByRemaining: false,
    }
  }

  const num = BigInt(Math.trunc(ratioNum))
  const den = BigInt(Math.trunc(ratioDen))
  const rawMatchBig = (BigInt(safeDonation) * num) / den
  const remainingBig = BigInt(safeRemaining)
  const cappedByRemaining = rawMatchBig > remainingBig
  const sponsorMatchBig = cappedByRemaining ? remainingBig : rawMatchBig
  const sponsorMatchVnd =
    sponsorMatchBig > BigInt(Number.MAX_SAFE_INTEGER) ? Number.MAX_SAFE_INTEGER : Number(sponsorMatchBig)
  const totalImpactBig = BigInt(safeDonation) + sponsorMatchBig
  const totalImpactVnd =
    totalImpactBig > BigInt(Number.MAX_SAFE_INTEGER) ? Number.MAX_SAFE_INTEGER : Number(totalImpactBig)

  return {
    donationVnd: safeDonation,
    sponsorMatchVnd,
    totalImpactVnd,
    cappedByRemaining,
  }
}

/**
 * Normalizes a raw row from `give.list_public_campaign_sponsor_matches` into a
 * type-safe `PublicCampaignSponsorMatch`, or `null` if malformed.
 */
export function parsePublicSponsorMatchRow(raw: unknown): PublicCampaignSponsorMatch | null {
  if (!raw || typeof raw !== "object") return null
  const row = raw as Record<string, unknown>

  const id = safeRequiredString(row.id)
  const campaignId = safeRequiredString(row.campaign_id)
  const sponsorName = safeRequiredString(row.sponsor_name)
  const startsAt = safeRequiredString(row.starts_at)
  if (!id || !campaignId || !sponsorName || !startsAt || !isPublicSponsorMatchStatus(row.status)) {
    return null
  }

  const matchCapVnd = safeNonNegativeInt(row.match_cap_vnd)
  const matchedCommitmentVnd = Math.min(matchCapVnd, safeNonNegativeInt(row.matched_commitment_vnd))
  const rawRemainingCapVnd = safeNullableNonNegativeInt(row.remaining_cap_vnd)
  // Fail closed to `0` for donor flows whenever the RPC omits or corrupts `remaining_cap_vnd`,
  // while signaling `remaining_cap_known: false` so dossier views do not falsely label it exhausted.
  const remainingCapVnd = Math.min(matchCapVnd, rawRemainingCapVnd ?? 0)

  return {
    id,
    campaign_id: campaignId,
    sponsor_name: sponsorName,
    sponsor_tagline: safeOptionalString(row.sponsor_tagline),
    sponsor_website_url: sanitizeSponsorExternalUrl(safeOptionalString(row.sponsor_website_url)),
    sponsor_logo_url: sanitizeSponsorLogoUrl(safeOptionalString(row.sponsor_logo_url)),
    ratio_num: safePositiveInt(row.ratio_num, 1),
    ratio_den: safePositiveInt(row.ratio_den, 1),
    match_cap_vnd: matchCapVnd,
    starts_at: startsAt,
    ends_at: safeOptionalString(row.ends_at),
    status: row.status,
    eligible_community_vnd: safeNonNegativeInt(row.eligible_community_vnd),
    matched_commitment_vnd: matchedCommitmentVnd,
    remaining_cap_vnd: remainingCapVnd,
    ...(rawRemainingCapVnd === null ? { remaining_cap_known: false } : {}),
    verified_amount_vnd: safeNullableNonNegativeInt(row.verified_amount_vnd),
    eligible_at_fulfillment_vnd: safeNullableNonNegativeInt(row.eligible_at_fulfillment_vnd),
    fulfilled_at: safeOptionalString(row.fulfilled_at),
    settlement_booked_at: safeOptionalString(row.settlement_booked_at),
  }
}

function resolveClockMs(now?: SponsorMatchClockInput): number {
  if (now === undefined) return Date.now()
  if (typeof now === "number") return Number.isFinite(now) ? now : Number.NaN
  if (now instanceof Date) {
    const ms = now.getTime()
    return Number.isFinite(ms) ? ms : Number.NaN
  }
  const parsed = Date.parse(now)
  return Number.isFinite(parsed) ? parsed : Number.NaN
}

/**
 * Evaluates a sponsor matching round's time window against `now`, matching the
 * DB eligibility rule in `give.sponsor_match_eligible_vnd`:
 * `bt.booked_at >= p_starts_at AND (p_ends_at IS NULL OR bt.booked_at <= p_ends_at)`.
 *
 * - Fails closed to `"invalid"` when `now`, `starts_at`, or a non-null
 *   `ends_at` cannot be parsed as a finite timestamp (or when `ends_at < starts_at`).
 * - Returns `"not_started"` when `now < starts_at`.
 * - Returns `"ended"` when `ends_at !== null && now > ends_at`.
 * - Returns `"open"` when `now >= starts_at && (ends_at === null || now <= ends_at)`
 *   (notably `now === starts_at` and `now === ends_at` are still `"open"`).
 */
export function getSponsorMatchWindowState(
  match: Pick<PublicCampaignSponsorMatch, "starts_at" | "ends_at">,
  now?: SponsorMatchClockInput
): SponsorMatchWindowState {
  const nowMs = resolveClockMs(now)
  if (!Number.isFinite(nowMs)) return "invalid"

  const startsAtMs =
    typeof match.starts_at === "string" && match.starts_at.trim() !== "" ? Date.parse(match.starts_at) : Number.NaN
  if (!Number.isFinite(startsAtMs)) return "invalid"

  let endsAtMs: number | null = null
  if (match.ends_at !== null && match.ends_at !== undefined) {
    if (typeof match.ends_at !== "string" || match.ends_at.trim() === "") return "invalid"
    const parsedEnd = Date.parse(match.ends_at)
    if (!Number.isFinite(parsedEnd)) return "invalid"
    endsAtMs = parsedEnd
  }

  if (endsAtMs !== null && endsAtMs < startsAtMs) return "invalid"
  if (nowMs < startsAtMs) return "not_started"
  if (endsAtMs !== null && nowMs > endsAtMs) return "ended"
  return "open"
}

/**
 * Returns `true` iff a sponsor matching round is currently accepting eligible
 * community donations: `status === "active"`, `remaining_cap_vnd > 0`, and
 * `now` falls inside `[starts_at, ends_at]` (inclusive of both endpoints;
 * unbounded when `ends_at === null`).
 */
export function isSponsorMatchOpen(
  match: Pick<PublicCampaignSponsorMatch, "status" | "remaining_cap_vnd" | "starts_at" | "ends_at">,
  now?: SponsorMatchClockInput
): boolean {
  return (
    match.status === "active" &&
    typeof match.remaining_cap_vnd === "number" &&
    Number.isFinite(match.remaining_cap_vnd) &&
    match.remaining_cap_vnd > 0 &&
    getSponsorMatchWindowState(match, now) === "open"
  )
}

/**
 * Display priority for public sponsor matching rounds (lower is higher priority).
 * Open `active` rounds (`isSponsorMatchOpen(match, now)`) strictly outrank
 * scheduled (`not_started`), expired/invalid-window, and cap-exhausted `active`
 * rounds, preserving `paused > closed_pending_transfer > fulfilled` ordering.
 */
function matchDisplayPriority(match: PublicCampaignSponsorMatch, nowMs: number): number {
  if (match.status === "active") {
    if (isSponsorMatchOpen(match, nowMs)) return 0
    if (
      typeof match.remaining_cap_vnd === "number" &&
      Number.isFinite(match.remaining_cap_vnd) &&
      match.remaining_cap_vnd > 0 &&
      getSponsorMatchWindowState(match, nowMs) === "not_started"
    ) {
      return 1
    }
    return 2
  }
  switch (match.status) {
    case "paused":
      return 3
    case "closed_pending_transfer":
      return 4
    case "fulfilled":
      return 5
  }
}

/**
 * Selects the primary card match (preferring open active > scheduled active >
 * expired/exhausted active > paused > closed_pending_transfer > fulfilled,
 * preserving RPC order within the same priority tier) and returns any remaining
 * rounds separately.
 */
export function partitionSponsorMatches(
  matches: readonly PublicCampaignSponsorMatch[],
  now?: SponsorMatchClockInput
): {
  primary: PublicCampaignSponsorMatch | null
  others: PublicCampaignSponsorMatch[]
} {
  if (matches.length === 0) return { primary: null, others: [] }

  const clockMs = resolveClockMs(now)
  let bestIndex = 0
  let bestPriority = matchDisplayPriority(matches[0], clockMs)
  for (let i = 1; i < matches.length; i += 1) {
    const p = matchDisplayPriority(matches[i], clockMs)
    if (p < bestPriority) {
      bestPriority = p
      bestIndex = i
    }
  }

  return {
    primary: matches[bestIndex],
    others: matches.filter((_, idx) => idx !== bestIndex),
  }
}

/**
 * Fetches public sponsor matching rounds for a campaign via
 * `give.list_public_campaign_sponsor_matches`. Degrades cleanly to `[]` if the
 * RPC errors so public campaign and dossier pages never crash.
 */
export async function listPublicCampaignSponsorMatches(
  db: Db,
  campaignId: string
): Promise<PublicCampaignSponsorMatch[]> {
  if (!campaignId || !campaignId.trim()) return []
  const { data, error } = await db.rpc("list_public_campaign_sponsor_matches", {
    p_campaign_id: campaignId,
  })
  if (error) {
    console.error("sponsor-matching: list_public_campaign_sponsor_matches failed", {
      code: typeof error.code === "string" ? error.code : "UNKNOWN",
    })
    return []
  }
  if (!Array.isArray(data)) return []
  const rows: PublicCampaignSponsorMatch[] = []
  for (const raw of data) {
    const parsed = parsePublicSponsorMatchRow(raw)
    if (parsed) rows.push(parsed)
  }
  return rows
}

const PUBLIC_CAMPAIGN_STATUS_SET: ReadonlySet<CampaignStatus> = new Set([
  "live",
  "settling",
  "succeeded",
  "failed",
  "closed",
])

function normalizePositiveLimit(raw: number | undefined, fallback: number, max = 100): number {
  if (typeof raw !== "number" || !Number.isFinite(raw)) return fallback
  return Math.min(max, Math.max(1, Math.trunc(raw)))
}

/**
 * Summarizes public sponsor matching rounds for a single campaign into a compact
 * discovery badge payload (`ratioLabel`, `maxCapVnd`, `sponsorCount`, `isActive`),
 * or `null` when the campaign has no public sponsor matches.
 */
export function summarizeCampaignSponsorMatchBadge(
  matches: readonly PublicCampaignSponsorMatch[],
  now?: SponsorMatchClockInput
): PublicSponsorMatchBadge | null {
  const clockMs = resolveClockMs(now)
  const { primary } = partitionSponsorMatches(matches, clockMs)
  if (!primary) return null

  const activeMatches = matches.filter((m) => isSponsorMatchOpen(m, clockMs))
  const isActive = activeMatches.length > 0
  const ratioSource = activeMatches[0] ?? primary
  const capSource = isActive ? activeMatches : matches
  let maxCapVnd = 0
  for (const match of capSource) {
    if (match.match_cap_vnd > maxCapVnd) maxCapVnd = match.match_cap_vnd
  }

  const distinctSponsors = new Set<string>()
  for (const match of matches) {
    const key = match.sponsor_name.trim().toLocaleLowerCase("vi-VN")
    if (key) distinctSponsors.add(key)
  }

  return {
    ratioLabel: formatSponsorMatchRatio(ratioSource.ratio_num, ratioSource.ratio_den),
    maxCapVnd,
    sponsorCount: Math.max(1, distinctSponsors.size),
    isActive,
  }
}

export interface ShowcaseMatchEntry {
  campaign: Pick<ListedCampaign, "id" | "slug" | "title" | "type" | "status" | "organizer">
  matches: readonly PublicCampaignSponsorMatch[]
}

export const EMPTY_PUBLIC_CSR_SHOWCASE_TOTALS: PublicCsrShowcaseTotals = {
  matchedCampaignCount: 0,
  activeCampaignCount: 0,
  totalMatchRounds: 0,
  distinctSponsorCount: 0,
  totalMatchCapVnd: 0,
  totalVerifiedMatchedVnd: 0,
  totalOpenCommitmentVnd: 0,
  totalEligibleCommunityVnd: 0,
}

function parseTimestampMs(iso: string | null | undefined): number {
  if (!iso) return 0
  const parsed = Date.parse(iso)
  return Number.isFinite(parsed) ? parsed : 0
}

/**
 * Pure aggregation for `/doanh-nghiep`'s live CSR 1:1 showcase.
 * Strictly separates verified bank-reconciled transfers
 * (`status === "fulfilled" && verified_amount_vnd !== null`) from open
 * community-triggered commitments (`active` / `paused` /
 * `closed_pending_transfer`, plus any malformed `fulfilled` row lacking a
 * reconciled `verified_amount_vnd`), never fabricates totals, and prioritizes
 * active campaigns first.
 */
export function computePublicCsrShowcase(
  entries: readonly ShowcaseMatchEntry[],
  options: { displayLimit?: number; isTruncated?: boolean; now?: SponsorMatchClockInput } = {}
): PublicCsrShowcase {
  const clockMs = resolveClockMs(options.now)
  const displayLimit = normalizePositiveLimit(options.displayLimit, SPONSOR_MATCH_SHOWCASE_DISPLAY_LIMIT, 24)
  const seenCampaignIds = new Set<string>()
  const distinctSponsors = new Set<string>()
  const matchedCampaigns: PublicCsrShowcaseCampaign[] = []

  let activeCampaignCount = 0
  let totalMatchRounds = 0
  let totalMatchCapBig = BigInt(0)
  let totalVerifiedMatchedBig = BigInt(0)
  let totalOpenCommitmentBig = BigInt(0)
  let totalEligibleCommunityBig = BigInt(0)

  for (const entry of entries) {
    const campaign = entry.campaign
    if (!campaign || campaign.type !== "give" || !PUBLIC_CAMPAIGN_STATUS_SET.has(campaign.status)) continue
    if (!campaign.id || seenCampaignIds.has(campaign.id)) continue
    seenCampaignIds.add(campaign.id)

    const { primary } = partitionSponsorMatches(entry.matches, clockMs)
    if (!primary) continue

    let campaignCapBig = BigInt(0)
    let campaignVerifiedBig = BigInt(0)
    let campaignOpenCommitmentBig = BigInt(0)
    let hasActive = false

    for (const match of entry.matches) {
      totalMatchRounds += 1
      const capBig = BigInt(safeNonNegativeInt(match.match_cap_vnd))
      campaignCapBig += capBig
      totalMatchCapBig += capBig

      const sponsorKey = match.sponsor_name.trim().toLocaleLowerCase("vi-VN")
      if (sponsorKey) distinctSponsors.add(sponsorKey)

      if (isSponsorMatchOpen(match, clockMs)) {
        hasActive = true
      }

      if (match.status === "fulfilled" && match.verified_amount_vnd !== null) {
        const verifiedBig = BigInt(safeNonNegativeInt(match.verified_amount_vnd))
        const eligibleBig = BigInt(
          safeNonNegativeInt(match.eligible_at_fulfillment_vnd ?? match.eligible_community_vnd)
        )
        campaignVerifiedBig += verifiedBig
        totalVerifiedMatchedBig += verifiedBig
        totalEligibleCommunityBig += eligibleBig
      } else {
        const commitmentBig = BigInt(safeNonNegativeInt(match.matched_commitment_vnd))
        const eligibleBig = BigInt(safeNonNegativeInt(match.eligible_community_vnd))
        campaignOpenCommitmentBig += commitmentBig
        totalOpenCommitmentBig += commitmentBig
        totalEligibleCommunityBig += eligibleBig
      }
    }

    if (hasActive) activeCampaignCount += 1

    matchedCampaigns.push({
      campaignId: campaign.id,
      slug: campaign.slug,
      title: campaign.title,
      campaignStatus: campaign.status,
      organizerName: campaign.organizer?.display_name ?? null,
      organizerVerified: campaign.organizer?.verification_status === "verified",
      primaryMatch: primary,
      matchCount: entry.matches.length,
      totalCapVnd: safeNonNegativeInt(campaignCapBig),
      totalVerifiedMatchedVnd: safeNonNegativeInt(campaignVerifiedBig),
      totalOpenCommitmentVnd: safeNonNegativeInt(campaignOpenCommitmentBig),
    })
  }

  matchedCampaigns.sort((a, b) => {
    const priorityDiff = matchDisplayPriority(a.primaryMatch, clockMs) - matchDisplayPriority(b.primaryMatch, clockMs)
    if (priorityDiff !== 0) return priorityDiff
    const timeA = parseTimestampMs(a.primaryMatch.fulfilled_at ?? a.primaryMatch.starts_at)
    const timeB = parseTimestampMs(b.primaryMatch.fulfilled_at ?? b.primaryMatch.starts_at)
    if (timeB !== timeA) return timeB - timeA
    return a.campaignId.localeCompare(b.campaignId)
  })

  if (matchedCampaigns.length === 0) {
    return {
      campaigns: [],
      totals: { ...EMPTY_PUBLIC_CSR_SHOWCASE_TOTALS },
      isTruncated: Boolean(options.isTruncated),
    }
  }

  return {
    campaigns: matchedCampaigns.slice(0, displayLimit),
    totals: {
      matchedCampaignCount: matchedCampaigns.length,
      activeCampaignCount,
      totalMatchRounds,
      distinctSponsorCount: distinctSponsors.size,
      totalMatchCapVnd: safeNonNegativeInt(totalMatchCapBig),
      totalVerifiedMatchedVnd: safeNonNegativeInt(totalVerifiedMatchedBig),
      totalOpenCommitmentVnd: safeNonNegativeInt(totalOpenCommitmentBig),
      totalEligibleCommunityVnd: safeNonNegativeInt(totalEligibleCommunityBig),
    },
    isTruncated: Boolean(options.isTruncated),
  }
}
