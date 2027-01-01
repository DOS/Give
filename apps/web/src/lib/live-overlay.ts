import type { CampaignStatus, CampaignType } from "./campaigns"
import { formatDate, progressPercent } from "./format"
import { detectTextPiiKinds, INVISIBLE_CHARS_RE } from "./pii-guard"
import { SLUG_PATTERN } from "./slug"
import type { StatementRow } from "./statement"

/**
 * Pure, client-safe helpers for the transparent OBS / livestream donation
 * ticker overlay (`/embed/[slug]/live`, DOS/Give#1777).
 *
 * Security, privacy (Decree 13), and compatibility invariants:
 * - Zero server-only, database, or cookie imports.
 * - Closed allowlists for every query parameter (`theme`, `layout`, `poll`, `goal`).
 * - Donor display names are sanitized and fall back to `"Nhà hảo tâm ẩn danh"`
 *   whenever anonymous, blank, containing PII patterns (phone, email, CCCD,
 *   bank account), or containing `GV...` reference codes.
 * - Zero Safari `< 16.4` regex lookbehind assertions.
 */

export const LIVE_OVERLAY_THEMES = ["transparent", "light", "dark"] as const
export type LiveOverlayTheme = (typeof LIVE_OVERLAY_THEMES)[number]

export const LIVE_OVERLAY_THEME_LABELS: Record<LiveOverlayTheme, string> = {
  transparent: "Trong suốt (OBS)",
  light: "Sáng",
  dark: "Tối",
}

export const LIVE_OVERLAY_LAYOUTS = ["bar", "toast", "goal"] as const
export type LiveOverlayLayout = (typeof LIVE_OVERLAY_LAYOUTS)[number]

export const LIVE_OVERLAY_LAYOUT_LABELS: Record<LiveOverlayLayout, string> = {
  bar: "Thanh tiến độ",
  toast: "Thẻ thông báo",
  goal: "Mục tiêu gây quỹ",
}

export const LIVE_OVERLAY_POLL_OPTIONS = [15, 30, 60] as const
export type LiveOverlayPollSeconds = (typeof LIVE_OVERLAY_POLL_OPTIONS)[number]

export const LIVE_OVERLAY_DEFAULT_THEME: LiveOverlayTheme = "transparent"
export const LIVE_OVERLAY_DEFAULT_LAYOUT: LiveOverlayLayout = "bar"
export const LIVE_OVERLAY_DEFAULT_POLL: LiveOverlayPollSeconds = 30
export const LIVE_OVERLAY_DEFAULT_SHOW_GOAL = true

export const LIVE_OVERLAY_ANONYMOUS_LABEL = "Nhà hảo tâm ẩn danh"
export const LIVE_OVERLAY_MAX_DONATIONS = 10
export const LIVE_OVERLAY_QUERY_LIMIT = 20
export const LIVE_OVERLAY_CACHE_CONTROL = "public, s-maxage=10, stale-while-revalidate=20"

export const LIVE_OVERLAY_OBS_DIMENSIONS: Record<LiveOverlayLayout, { width: number; height: number }> = {
  bar: { width: 800, height: 200 },
  goal: { width: 480, height: 220 },
  toast: { width: 440, height: 160 },
}

export const LIVE_OVERLAY_CANVAS_DIMENSIONS = { width: 1920, height: 1080 } as const

export interface LiveOverlayOptions {
  theme: LiveOverlayTheme
  layout: LiveOverlayLayout
  poll: LiveOverlayPollSeconds
  showGoal: boolean
}

export interface LiveOverlayDonation {
  id: string
  displayName: string
  amountVnd: number
  bookedAt: string
  bookedDateOnly: boolean
}

export interface LiveOverlayMatchingInfo {
  active: boolean
  ratioLabel: string | null
}

export interface LiveOverlayPayload {
  slug: string
  title: string
  type: CampaignType
  status: CampaignStatus
  asset: string
  acceptingDonations: boolean
  showProgressBar: boolean
  showBackersCount: boolean
  totalRaisedVnd: number
  goalAmountVnd: number
  progressPercent: number
  /** Null when the organizer turned off supporter count visibility (`display_options.backers_count === false`). */
  donorCount: number | null
  matching: LiveOverlayMatchingInfo
  updatedAt: string
  recentDonations: LiveOverlayDonation[]
}

export type LiveOverlayStatementRowInput = Pick<
  StatementRow,
  | "id"
  | "direction"
  | "asset"
  | "amount"
  | "booked_at"
  | "booked_date_only"
  | "matched"
  | "donor_name"
  | "donor_anonymous"
  | "in_explanation"
  | "own_transfer_label"
  | "return_of"
>

const MAX_TITLE_LENGTH = 120
const MAX_DONOR_NAME_LENGTH = 40
const MAX_SLUG_LENGTH = 80
// Matches Give payment reference codes (e.g. GV7K3M9PQ, GV-DEMO-1234, GV DEMO 1234,
// GV_DEMO_1234, GV1234, GV-A-1) including ASCII-glued forms, with zero lookbehind assertions.
// Leaves plain Vietnamese teacher names like "GV Hương Lan" or "GV-Hoa" untouched.
const GV_REFERENCE_CODE_RE =
  /GV[-\s_]+DEMO[-\s_]+[A-Z0-9]{2,12}(?![A-Za-z0-9])|GV[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{7}(?![A-Za-z0-9])|GV(?=[A-Z0-9]*\d)[A-Z0-9]{4,}(?![A-Za-z0-9])|GV-[A-Z0-9-]*\d[A-Z0-9-]*(?![A-Za-z0-9])/i
const CONTROL_CHARS_RE = /[\u0000-\u001f\u007f-\u009f]+/g

function firstParam(value: string | string[] | undefined): string {
  return (Array.isArray(value) ? value[0] : value) ?? ""
}

function safeHttpOrigin(origin: string | undefined): string {
  if (!origin) return ""
  try {
    const parsed = new URL(origin)
    return parsed.protocol === "https:" || parsed.protocol === "http:" ? parsed.origin : ""
  } catch {
    return ""
  }
}

/** Validates a campaign slug for `/embed/[slug]/live` and `/api/embed/[slug]/live`. */
export function isValidLiveOverlaySlug(slug: unknown): slug is string {
  return typeof slug === "string" && slug.length > 0 && slug.length <= MAX_SLUG_LENGTH && SLUG_PATTERN.test(slug)
}

/**
 * Parses strictly allowlisted `/embed/[slug]/live` query parameters:
 * - `theme=transparent|light|dark` (default `transparent`)
 * - `layout=bar|toast|goal` (default `bar`)
 * - `poll=15|30|60` (default `30`, strictly clamped to allowlist)
 * - `goal=1|0` (default `1`)
 */
export function parseLiveOverlayOptions(
  params: Record<string, string | string[] | undefined> = {}
): LiveOverlayOptions {
  const rawTheme = firstParam(params.theme)
  const theme: LiveOverlayTheme = (LIVE_OVERLAY_THEMES as readonly string[]).includes(rawTheme)
    ? (rawTheme as LiveOverlayTheme)
    : LIVE_OVERLAY_DEFAULT_THEME

  const rawLayout = firstParam(params.layout)
  const layout: LiveOverlayLayout = (LIVE_OVERLAY_LAYOUTS as readonly string[]).includes(rawLayout)
    ? (rawLayout as LiveOverlayLayout)
    : LIVE_OVERLAY_DEFAULT_LAYOUT

  const rawPoll = firstParam(params.poll)
  const poll: LiveOverlayPollSeconds =
    rawPoll === "15" ? 15 : rawPoll === "60" ? 60 : rawPoll === "30" ? 30 : LIVE_OVERLAY_DEFAULT_POLL

  const rawGoal = firstParam(params.goal)
  const showGoal = rawGoal === "0" ? false : LIVE_OVERLAY_DEFAULT_SHOW_GOAL

  return { theme, layout, poll, showGoal }
}

/** Scrubs control/invisible chars and collapses whitespace for livestream titles. */
export function sanitizeOverlayTitle(raw: string | null | undefined): string {
  if (typeof raw !== "string") return "Chiến dịch Give"
  const cleaned = raw
    .replace(INVISIBLE_CHARS_RE, "")
    .replace(CONTROL_CHARS_RE, " ")
    .replace(/[<>]/g, "")
    .replace(/\s+/g, " ")
    .trim()
  if (!cleaned) return "Chiến dịch Give"
  const chars = Array.from(cleaned)
  return chars.length > MAX_TITLE_LENGTH
    ? `${chars
        .slice(0, MAX_TITLE_LENGTH - 1)
        .join("")
        .trim()}…`
    : cleaned
}

/**
 * Decree 13 safe donor display name sanitizer for livestream overlays.
 * Always returns `"Nhà hảo tâm ẩn danh"` when anonymous, empty, containing any
 * PII pattern (phone, email, CCCD, bank account), or containing a `GV...` code.
 */
export function sanitizePublicDonorName(rawName: string | null | undefined, anonymous: boolean | null): string {
  if (anonymous === true || typeof rawName !== "string") return LIVE_OVERLAY_ANONYMOUS_LABEL
  const cleaned = rawName
    .replace(INVISIBLE_CHARS_RE, "")
    .replace(CONTROL_CHARS_RE, " ")
    .replace(/[<>]/g, "")
    .replace(/\s+/g, " ")
    .trim()
  if (!cleaned) return LIVE_OVERLAY_ANONYMOUS_LABEL
  const checkText = cleaned.normalize("NFKC").replace(INVISIBLE_CHARS_RE, "")
  const widthFolded = cleaned
    .replace(/[\uFF01-\uFF5E\u3000]|\p{Nd}/gu, (ch) => ch.normalize("NFKC"))
    .replace(INVISIBLE_CHARS_RE, "")
  const numberFolded = cleaned
    .replace(/[\uFF01-\uFF5E\u3000]|[\p{Nd}\p{No}]/gu, (ch) => ch.normalize("NFKC"))
    .replace(INVISIBLE_CHARS_RE, "")
  if (!checkText.trim()) return LIVE_OVERLAY_ANONYMOUS_LABEL
  if (
    [cleaned, checkText, widthFolded, numberFolded].some(
      (candidate) => GV_REFERENCE_CODE_RE.test(candidate) || detectTextPiiKinds(candidate).length > 0
    )
  ) {
    return LIVE_OVERLAY_ANONYMOUS_LABEL
  }

  const chars = Array.from(cleaned)
  if (chars.length > MAX_DONOR_NAME_LENGTH) {
    return `${chars
      .slice(0, MAX_DONOR_NAME_LENGTH - 1)
      .join("")
      .trim()}…`
  }
  return cleaned
}

function safeNonNegativeInt(value: unknown): number {
  const n = typeof value === "number" ? value : Number(value ?? 0)
  if (!Number.isFinite(n) || n <= 0) return 0
  return Math.min(Number.MAX_SAFE_INTEGER, Math.trunc(n))
}

/**
 * Filters public statement rows to verified incoming VND donations only and
 * maps each to a strict Decree 13 zero-PII overlay item.
 */
export function buildLiveOverlayDonations(
  rows: readonly LiveOverlayStatementRowInput[],
  limit = LIVE_OVERLAY_MAX_DONATIONS
): LiveOverlayDonation[] {
  const cap = Math.max(0, Math.min(LIVE_OVERLAY_MAX_DONATIONS, Math.trunc(limit)))
  if (cap === 0) return []

  const seenIds = new Set<string>()
  const result: LiveOverlayDonation[] = []

  for (const row of rows) {
    if (!row || typeof row.id !== "string" || !row.id || seenIds.has(row.id)) continue
    if (row.direction !== "in" || row.matched !== true) continue
    if (row.own_transfer_label || row.return_of || row.in_explanation) continue
    const asset = typeof row.asset === "string" ? row.asset.trim().toUpperCase() : "VND"
    if (asset !== "VND") continue
    const amountVnd = safeNonNegativeInt(row.amount)
    if (amountVnd <= 0) continue
    if (typeof row.booked_at !== "string" || Number.isNaN(Date.parse(row.booked_at))) continue

    seenIds.add(row.id)
    result.push({
      id: row.id,
      displayName: sanitizePublicDonorName(row.donor_name, row.donor_anonymous),
      amountVnd,
      bookedAt: row.booked_at,
      bookedDateOnly: Boolean(row.booked_date_only),
    })

    if (result.length >= cap) break
  }

  return result
}

/**
 * Builds the strict allowlisted Decree 13 zero-PII `LiveOverlayPayload` DTO
 * returned by `/api/embed/[slug]/live` and hydrated into `/embed/[slug]/live`.
 */
export function buildLiveOverlayPayload(input: {
  slug: string
  title: string
  type: CampaignType
  status: CampaignStatus
  asset: string
  acceptingDonations?: boolean
  showProgressBar?: boolean
  showBackersCount?: boolean
  totalRaisedVnd: number
  goalAmountVnd: number
  donorCount: number | null
  matchingActive?: boolean
  matchingRatioLabel?: string | null
  updatedAt?: string | Date
  recentDonationRows?: readonly LiveOverlayStatementRowInput[]
}): LiveOverlayPayload {
  const totalRaisedVnd = safeNonNegativeInt(input.totalRaisedVnd)
  const goalAmountVnd = safeNonNegativeInt(input.goalAmountVnd)
  const showProgressBar = input.showProgressBar !== false
  const showBackersCount = input.showBackersCount !== false
  const donorCount = showBackersCount && input.donorCount !== null ? safeNonNegativeInt(input.donorCount) : null
  const acceptingDonations = input.acceptingDonations ?? input.status === "live"
  const asset = typeof input.asset === "string" && input.asset.trim() ? input.asset.trim().toUpperCase() : "VND"
  const matchingActive = Boolean(input.matchingActive && input.matchingRatioLabel)
  const updatedAtDate =
    input.updatedAt instanceof Date && !Number.isNaN(input.updatedAt.getTime())
      ? input.updatedAt
      : typeof input.updatedAt === "string" && !Number.isNaN(Date.parse(input.updatedAt))
        ? new Date(input.updatedAt)
        : new Date()

  return {
    slug: input.slug,
    title: sanitizeOverlayTitle(input.title),
    type: input.type === "back" ? "back" : "give",
    status: input.status,
    asset,
    acceptingDonations,
    showProgressBar,
    showBackersCount,
    totalRaisedVnd,
    goalAmountVnd,
    progressPercent: progressPercent(totalRaisedVnd, goalAmountVnd),
    donorCount,
    matching: {
      active: matchingActive,
      ratioLabel: matchingActive ? (input.matchingRatioLabel ?? null) : null,
    },
    updatedAt: updatedAtDate.toISOString(),
    recentDonations: buildLiveOverlayDonations(input.recentDonationRows ?? []),
  }
}

/** Builds the relative `/embed/[slug]/live` URL path with only non-default allowlisted params. */
export function buildLiveOverlayPath(slug: string, options: Partial<LiveOverlayOptions> = {}): string {
  const params = new URLSearchParams()
  const theme =
    options.theme && (LIVE_OVERLAY_THEMES as readonly string[]).includes(options.theme)
      ? options.theme
      : LIVE_OVERLAY_DEFAULT_THEME
  const layout =
    options.layout && (LIVE_OVERLAY_LAYOUTS as readonly string[]).includes(options.layout)
      ? options.layout
      : LIVE_OVERLAY_DEFAULT_LAYOUT
  const poll =
    options.poll === 15 || options.poll === 60 || options.poll === 30 ? options.poll : LIVE_OVERLAY_DEFAULT_POLL
  const showGoal = options.showGoal ?? LIVE_OVERLAY_DEFAULT_SHOW_GOAL

  if (theme !== LIVE_OVERLAY_DEFAULT_THEME) params.set("theme", theme)
  if (layout !== LIVE_OVERLAY_DEFAULT_LAYOUT) params.set("layout", layout)
  if (poll !== LIVE_OVERLAY_DEFAULT_POLL) params.set("poll", String(poll))
  if (!showGoal) params.set("goal", "0")

  const query = params.toString()
  return `/embed/${encodeURIComponent(slug)}/live${query ? `?${query}` : ""}`
}

/** Builds the canonical absolute OBS Browser Source URL for `/embed/[slug]/live`. */
export function buildLiveOverlayUrl(
  slug: string,
  options: Partial<LiveOverlayOptions> & { origin?: string } = {}
): string {
  return `${safeHttpOrigin(options.origin)}${buildLiveOverlayPath(slug, options)}`
}

/** Builds the relative polling endpoint path `/api/embed/[slug]/live`. */
export function buildLiveOverlayApiPath(slug: string): string {
  return `/api/embed/${encodeURIComponent(slug)}/live`
}

/** Validates an untrusted JSON payload received from `/api/embed/[slug]/live`. */
export function isValidLiveOverlayPayload(value: unknown): value is LiveOverlayPayload {
  if (!value || typeof value !== "object") return false
  const record = value as Record<string, unknown>
  if (typeof record.slug !== "string" || !isValidLiveOverlaySlug(record.slug)) return false
  if (typeof record.title !== "string") return false
  if (record.type !== "give" && record.type !== "back") return false
  if (typeof record.status !== "string") return false
  if (record.asset !== "VND") return false
  if (typeof record.acceptingDonations !== "boolean") return false
  if (typeof record.showProgressBar !== "boolean") return false
  if (typeof record.showBackersCount !== "boolean") return false
  if (typeof record.totalRaisedVnd !== "number" || !Number.isFinite(record.totalRaisedVnd) || record.totalRaisedVnd < 0)
    return false
  if (typeof record.goalAmountVnd !== "number" || !Number.isFinite(record.goalAmountVnd) || record.goalAmountVnd < 0)
    return false
  if (
    typeof record.progressPercent !== "number" ||
    !Number.isFinite(record.progressPercent) ||
    record.progressPercent < 0 ||
    record.progressPercent > 100
  )
    return false
  if (
    record.donorCount !== null &&
    (typeof record.donorCount !== "number" || !Number.isFinite(record.donorCount) || record.donorCount < 0)
  )
    return false
  if (typeof record.updatedAt !== "string") return false
  if (!record.matching || typeof record.matching !== "object") return false
  const matching = record.matching as Record<string, unknown>
  if (typeof matching.active !== "boolean") return false
  if (matching.ratioLabel !== null && typeof matching.ratioLabel !== "string") return false
  if (!Array.isArray(record.recentDonations)) return false
  return record.recentDonations.every((item) => {
    if (!item || typeof item !== "object") return false
    const d = item as Record<string, unknown>
    return (
      typeof d.id === "string" &&
      typeof d.displayName === "string" &&
      typeof d.amountVnd === "number" &&
      Number.isFinite(d.amountVnd) &&
      d.amountVnd > 0 &&
      typeof d.bookedAt === "string" &&
      typeof d.bookedDateOnly === "boolean"
    )
  })
}

/** Formats a donation timestamp as a concise Vietnamese relative label. */
export function formatDonationRelativeTime(iso: string, bookedDateOnly: boolean, now = new Date()): string {
  if (bookedDateOnly) return formatDate(iso)
  const ts = Date.parse(iso)
  if (Number.isNaN(ts)) return ""
  const diffSeconds = Math.floor((now.getTime() - ts) / 1000)
  if (diffSeconds < 60) return "Vừa xong"
  const diffMinutes = Math.floor(diffSeconds / 60)
  if (diffMinutes < 60) return `${diffMinutes} phút trước`
  const diffHours = Math.floor(diffMinutes / 60)
  if (diffHours < 24) return `${diffHours} giờ trước`
  if (diffHours < 48) return "Hôm qua"
  return formatDate(iso)
}
