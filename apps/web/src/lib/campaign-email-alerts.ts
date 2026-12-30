import { isPublicPrelaunch, type CampaignStatus } from "@/lib/campaigns"
import { isUuid } from "@/lib/ids"
import { SLUG_PATTERN } from "@/lib/slug"

/**
 * Pure, isomorphic helpers for zero-login campaign email alerts (DOS/Give#1178).
 * Validation rules mirror `give.campaign_email_subscribers` constraints on DOS.Me.
 */

export const CONFIRM_TTL_HOURS = 48

const CONTROL_CHARS = /[\u0000-\u001f\u007f-\u009f]/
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
