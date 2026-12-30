import { isPublicPrelaunch, type CampaignStatus } from "@/lib/campaigns"
import { isUuid } from "@/lib/ids"
import { SLUG_PATTERN } from "@/lib/slug"

/**
 * Pure, isomorphic helpers for zero-login campaign email alerts (DOS/Give#1178)
 * and pre-launch countdown / 1-click invite share kit (DOS/Give#1426).
 * Validation rules mirror `give.campaign_email_subscribers` constraints on DOS.Me.
 */

export const CONFIRM_TTL_HOURS = 48
export const DEFAULT_PRELAUNCH_SHARE_ORIGIN = "https://give.vn"
export const PRELAUNCH_COUNTDOWN_TODAY_LABEL = "Sắp mở trong hôm nay"

const DAY_MS = 86_400_000
const VIETNAM_OFFSET_MS = 7 * 60 * 60 * 1000
const MAX_INVITE_TITLE_LENGTH = 140
const CONTROL_CHARS = /[\u0000-\u001f\u007f-\u009f]/
const CONTROL_CHARS_GLOBAL = /[\u0000-\u001f\u007f-\u009f]+/g
/**
 * Strict bare RFC 5322 addr-spec validators: rejects address-parser specials
 * (`<`, `>`, `,`, `;`, `"`, `(`, `)`, `[`, `]`, `\`) so attackers cannot bypass
 * `(campaign_id, email_hash)` cooldowns or inject `To:` display names.
 */
const LOCAL_PART_REGEX = /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+$/
const DOMAIN_REGEX = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/
/**
 * 32-byte URL-safe base64url tokens are 43 chars; accept 32..96 chars and
 * exclude UUIDs so campaign alert tokens never collide with outbox UUID tokens.
 */
const CAMPAIGN_ALERT_TOKEN_REGEX = /^[A-Za-z0-9_-]{32,96}$/

export const NEUTRAL_SUBSCRIBE_MESSAGE =
  "Nếu email hợp lệ, Give đã gửi liên kết xác nhận vào hộp thư của bạn. Hãy mở liên kết trong 48 giờ để bắt đầu nhận thông báo."

export const INVALID_EMAIL_MESSAGE = "Hãy nhập địa chỉ email hợp lệ (ví dụ: ten@example.com)."
export const RATE_LIMITED_MESSAGE = "Bạn thao tác quá nhanh. Hãy thử lại sau ít phút."
export const NOT_SUBSCRIBABLE_MESSAGE = "Chiến dịch này hiện không mở đăng ký nhận thông báo qua email."
export const SUBSCRIBE_TEMP_ERROR_MESSAGE = "Hệ thống tạm thời chưa ghi nhận được đăng ký. Hãy thử lại sau ít phút."

export function normalizeSubscriberEmail(raw: string): string {
  return raw.trim().toLowerCase()
}

export function isValidSubscriberEmail(raw: string): boolean {
  if (CONTROL_CHARS.test(raw)) return false
  const normalized = normalizeSubscriberEmail(raw)
  if (normalized.length < 3 || normalized.length > 254) return false
  const at = normalized.indexOf("@")
  if (at <= 0 || at !== normalized.lastIndexOf("@")) return false
  const local = normalized.slice(0, at)
  const domain = normalized.slice(at + 1)
  if (local.length > 64 || local.startsWith(".") || local.endsWith(".") || local.includes("..")) {
    return false
  }
  if (!LOCAL_PART_REGEX.test(local)) return false
  if (domain.length > 253 || !DOMAIN_REGEX.test(domain)) return false
  return true
}

export function isCampaignAlertToken(value: unknown): value is string {
  return typeof value === "string" && CAMPAIGN_ALERT_TOKEN_REGEX.test(value) && !isUuid(value)
}

export function isSafeCampaignSlug(value: unknown): value is string {
  return typeof value === "string" && value.length <= 80 && SLUG_PATTERN.test(value)
}

/**
 * Mirrors `give.subscribe_campaign_email`: only public `live` campaigns and
 * opted-in future `prelaunch_public` teasers accept email alert subscriptions.
 */
export function canSubscribeCampaignEmail(
  campaign: { status: CampaignStatus; prelaunch_public?: boolean | null; starts_at?: string | null },
  preview: boolean,
  now: Date = new Date()
): boolean {
  if (preview) return false
  return campaign.status === "live" || isPublicPrelaunch(campaign, now)
}

export function campaignConfirmPath(token: string, slug?: string | null): string {
  const params = new URLSearchParams({ token })
  if (isSafeCampaignSlug(slug)) params.set("slug", slug)
  return `/email/confirm?${params.toString()}`
}

export function campaignUnsubscribePath(token: string): string {
  return `/email/unsubscribe?t=${encodeURIComponent(token)}`
}

export function campaignOneClickUnsubscribePath(token: string): string {
  return `/api/email/unsubscribe?t=${encodeURIComponent(token)}`
}

export interface PrelaunchInviteShareInput {
  campaignTitle: string
  campaignSlug: string
  startsAt?: string | null
  now?: Date | number
  origin?: string | null
}

export interface PrelaunchInviteSharePayload {
  title: string
  /** Plain-Vietnamese Web Share body without trailing URL (avoids duplicate links in OS share sheets). */
  text: string
  url: string
  /** Ready-to-paste Zalo/Facebook clipboard payload combining `text` and `url`. */
  clipboardText: string
}

function isVercelPreviewHost(hostname: string): boolean {
  const host = hostname.toLowerCase()
  return host === "vercel.app" || host.endsWith(".vercel.app")
}

function resolvePrelaunchShareOrigin(origin?: string | null): string {
  if (typeof origin !== "string") return DEFAULT_PRELAUNCH_SHARE_ORIGIN
  const trimmed = origin.trim()
  if (!trimmed || CONTROL_CHARS.test(trimmed)) return DEFAULT_PRELAUNCH_SHARE_ORIGIN
  try {
    const parsed = new URL(trimmed)
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return DEFAULT_PRELAUNCH_SHARE_ORIGIN
    if (parsed.username || parsed.password || parsed.origin === "null") return DEFAULT_PRELAUNCH_SHARE_ORIGIN
    if (isVercelPreviewHost(parsed.hostname)) return DEFAULT_PRELAUNCH_SHARE_ORIGIN
    return parsed.origin
  } catch {
    return DEFAULT_PRELAUNCH_SHARE_ORIGIN
  }
}

function sanitizeInviteTitle(raw: string): string {
  const cleaned = raw.replace(CONTROL_CHARS_GLOBAL, " ").replace(/\s+/g, " ").trim()
  if (!cleaned) return "Chiến dịch trên Give"
  if (cleaned.length <= MAX_INVITE_TITLE_LENGTH) return cleaned
  return `${cleaned.slice(0, MAX_INVITE_TITLE_LENGTH - 1).trimEnd()}…`
}

/**
 * Formats the server-consistent pre-launch countdown badge label for a campaign's
 * `starts_at` timestamp in Vietnam calendar days (`Asia/Ho_Chi_Minh`, UTC+7, no
 * DST — matching `formatDate()` on `/chien-dich/[slug]`, DOS/Give#1426).
 *
 * - Returns `null` when `startsAt` is missing, malformed, or already reached/passed
 *   (`startsAtMs <= nowMs`), or when `now` is not a valid timestamp.
 * - Returns `"Sắp mở trong hôm nay"` when `startsAt` is still in the future on the
 *   same Vietnam calendar day (`dayDiff === 0`).
 * - Returns `"Mở sau ${dayDiff} ngày"` when `startsAt` falls on a future Vietnam
 *   calendar day (`dayDiff >= 1`), including launches `< 24h` away that cross
 *   Vietnam midnight so the badge never contradicts `"Dự kiến mở ngày dd/mm/yyyy"`.
 */
export function formatPrelaunchCountdownLabel(startsAt: string | null | undefined, now?: Date | number): string | null {
  if (typeof startsAt !== "string") return null
  const trimmed = startsAt.trim()
  if (!trimmed) return null
  const startsAtMs = Date.parse(trimmed)
  if (!Number.isFinite(startsAtMs)) return null

  const nowMs =
    now === undefined ? Date.now() : typeof now === "number" ? now : now instanceof Date ? now.getTime() : Number.NaN
  if (!Number.isFinite(nowMs)) return null

  const diffMs = startsAtMs - nowMs
  if (diffMs <= 0) return null

  const startsDay = Math.floor((startsAtMs + VIETNAM_OFFSET_MS) / DAY_MS)
  const nowDay = Math.floor((nowMs + VIETNAM_OFFSET_MS) / DAY_MS)
  const dayDiff = startsDay - nowDay
  if (dayDiff <= 0) return PRELAUNCH_COUNTDOWN_TODAY_LABEL
  return `Mở sau ${dayDiff} ngày`
}

/**
 * Builds a plain-Vietnamese, Decree-13-zero-PII pre-launch invite payload
 * (`{ title, text, url, clipboardText }`) for 1-click Web Share / Zalo &
 * Facebook clipboard sharing on `/chien-dich/[slug]` (DOS/Give#1426).
 */
export function buildPrelaunchInviteSharePayload({
  campaignTitle,
  campaignSlug,
  startsAt,
  now,
  origin,
}: PrelaunchInviteShareInput): PrelaunchInviteSharePayload {
  const safeTitle = sanitizeInviteTitle(campaignTitle)
  const resolvedOrigin = resolvePrelaunchShareOrigin(origin)
  const safeSlug = typeof campaignSlug === "string" ? campaignSlug.trim() : ""
  const url = isSafeCampaignSlug(safeSlug) ? `${resolvedOrigin}/chien-dich/${safeSlug}` : `${resolvedOrigin}/chien-dich`
  const countdown = formatPrelaunchCountdownLabel(startsAt, now)
  const timingClause = countdown ? ` (${countdown.toLowerCase()})` : ""
  const title = `Sắp mở gây quỹ: ${safeTitle} · Give`
  const text = [
    `Chiến dịch "${safeTitle}" sắp mở gây quỹ trên Give${timingClause}.`,
    "Đặt lịch nhận thông báo miễn phí để theo dõi ngay khi mở và xem sao kê công khai (0% phí nền tảng).",
  ].join("\n")
  const clipboardText = `${text}\n${url}`

  return { title, text, url, clipboardText }
}
