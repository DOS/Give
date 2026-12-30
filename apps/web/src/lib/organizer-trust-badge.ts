import { isNavigableOrganizerHandle, normalizeOrganizerHandle, organizerProfileHref } from "./organizer-handle"
import { detectTextPiiKinds } from "./pii-guard"
import { scrubProofCardText } from "./transparency-proof-card"

/**
 * Pure, client-safe generator for the "Huy hiệu minh bạch Give.vn" bio, email
 * signature, and embeddable HTML backlink kit on `/quan-ly` (Give v105C —
 * DOS/Give#1437).
 *
 * Security, privacy (Decree 13/2023) & zero-spend invariants:
 * - 100% client-safe & SSR-safe: zero server-only, Node, Supabase, or AI SDK
 *   imports; zero network calls; $0 Vercel AI Gateway spend.
 * - Strict handle validation: accepts only navigable, non-reserved public
 *   profile handles (`/^[a-z0-9]+(-[a-z0-9]+)*$/`, 3–40 chars) that do not
 *   embed raw Decree 13 PII (phones/CCCD/bank accounts). Returns `null` when
 *   missing or invalid.
 * - Strict origin sanitization: allows only `https://give.vn` (canonicalizing
 *   `www.give.vn`) and valid `https://<subdomain>.give.vn` origins without
 *   credentials or custom ports; falls back to `https://give.vn` for HTTP,
 *   localhost, Vercel preview domains, malformed values, or third-party hosts.
 * - Strict HTML escaping: escapes `&`, `"`, `'`, `<`, `>` on every attribute
 *   and text node in the generated `<a>` snippet, always includes
 *   `target="_blank" rel="noopener noreferrer"`, and never emits scripts or
 *   event handlers.
 * - Honest verification copy: never claims "Đã xác minh" unless `isVerified`
 *   is explicitly `true`.
 */

export const ORGANIZER_TRUST_BADGE_CANONICAL_ORIGIN = "https://give.vn"
export const ORGANIZER_TRUST_BADGE_DISPLAY_NAME_MAX = 80

const SUBDOMAIN_LABEL_RE = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/
const BIDI_CONTROL_RE = /[\u202a-\u202e\u2066-\u2069]/g

const CONTIGUOUS_8_TO_20_DIGITS_RE = /(?<![A-Za-z0-9*]|\d\.)\d{8,20}(?![A-Za-z0-9]|\.\d)/g
const PII_LABEL_CORE =
  "(?:số\\s+tài\\s+khoản|so\\s+tai\\s+khoan|tài\\s+khoản|tai\\s+khoan|STK|số\\s*TK|so\\s*TK|TK|ACC|CCCD|CMND|SĐT|SDT|ĐTDĐ|DTDD|ĐT|DT|TEL|PHONE|LH|Liên\\s+hệ|Email|Mail)"
const LABELED_ACCOUNT_20_RE = new RegExp(
  `(?<![\\p{L}0-9])${PII_LABEL_CORE}(?:\\s*[:#.\\-=])?\\s*(?:\\d(?:[\\s.-]?\\d){7,19})(?![A-Za-z0-9]|\\.\\d)`,
  "giu"
)
const LABELED_REDACTED_TOKEN_RE = new RegExp(
  `(?<![\\p{L}0-9])${PII_LABEL_CORE}(?:\\s*[:#.\\-=])?\\s*\\[đã ẩn\\]`,
  "giu"
)
const REDACTION_TOKEN_RE = /\[đã ẩn\]/g
const EMPTY_BRACKETS_RE = /\(\s*[:.,\-–—·|/]*\s*\)|\[\s*[:.,\-–—·|/]*\s*\]/g

export interface OrganizerTrustBadgeInput {
  readonly handle: string | null | undefined
  readonly displayName?: string | null
  readonly isVerified?: boolean
  readonly origin?: string | null
}

export interface OrganizerTrustBadgeKit {
  readonly handle: string
  readonly displayName: string
  readonly isVerified: boolean
  readonly origin: string
  readonly profileUrl: string
  readonly reportUrl: string
  readonly badgeText: string
  readonly socialBio: string
  readonly emailSignature: string
  readonly websiteHtml: string
}

/**
 * Strictly escapes HTML special characters (`&`, `"`, `'`, `<`, `>`) for safe
 * interpolation into HTML attribute values and element text content.
 */
export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
}

/**
 * Sanitizes an origin strictly to `https://give.vn` (canonicalizing
 * `https://www.give.vn`) or `https://<subdomain>.give.vn`. Rejects non-HTTPS,
 * embedded credentials, custom ports, localhost, Vercel preview aliases,
 * malformed strings, and arbitrary third-party hosts.
 */
export function sanitizeTrustBadgeOrigin(origin?: string | null): string {
  if (typeof origin !== "string") return ORGANIZER_TRUST_BADGE_CANONICAL_ORIGIN
  const candidate = origin.trim()
  if (!candidate) return ORGANIZER_TRUST_BADGE_CANONICAL_ORIGIN
  try {
    const parsed = new URL(candidate)
    if (parsed.protocol !== "https:") return ORGANIZER_TRUST_BADGE_CANONICAL_ORIGIN
    if (parsed.username !== "" || parsed.password !== "" || parsed.port !== "") {
      return ORGANIZER_TRUST_BADGE_CANONICAL_ORIGIN
    }
    const host = parsed.hostname.toLowerCase()
    if (host === "give.vn" || host === "www.give.vn") {
      return ORGANIZER_TRUST_BADGE_CANONICAL_ORIGIN
    }
    if (host.endsWith(".give.vn")) {
      const subLabels = host.slice(0, -".give.vn".length).split(".")
      if (subLabels.length > 0 && subLabels.every((label) => SUBDOMAIN_LABEL_RE.test(label))) {
        return `https://${host}`
      }
    }
    return ORGANIZER_TRUST_BADGE_CANONICAL_ORIGIN
  } catch {
    return ORGANIZER_TRUST_BADGE_CANONICAL_ORIGIN
  }
}

/**
 * Validates and normalizes an organizer handle for public backlink snippets.
 * Returns `null` if the handle is unset, reserved, malformed, or embeds raw
 * Decree 13 PII (such as a phone number, CCCD, or bank account sequence).
 */
export function sanitizeTrustBadgeHandle(handle: string | null | undefined): string | null {
  if (typeof handle !== "string") return null
  const normalized = normalizeOrganizerHandle(handle)
  if (!isNavigableOrganizerHandle(normalized)) return null
  const probeUrl = `${ORGANIZER_TRUST_BADGE_CANONICAL_ORIGIN}${organizerProfileHref(normalized)}`
  if (detectTextPiiKinds(normalized).length > 0 || detectTextPiiKinds(probeUrl).length > 0) {
    return null
  }
  return normalized
}

function cleanDanglingPunctuation(raw: string): string {
  return raw
    .replace(EMPTY_BRACKETS_RE, " ")
    .replace(/\s+([,.;:!?])/g, "$1")
    .replace(/\s{2,}/g, " ")
    .replace(/^[\s\-–—·|,:;]+|[\s\-–—·|,:;]+$/g, "")
    .trim()
}

/**
 * Scrubs accidental Decree 13 PII (phones, emails, CCCD/CMND, bank accounts),
 * control/bidi characters, and internal jargon from an organizer display name.
 * Fails closed to `""` if any residual PII is still detected.
 */
export function scrubTrustBadgeDisplayName(displayName?: string | null): string {
  if (typeof displayName !== "string") return ""
  const stripped = displayName.replace(BIDI_CONTROL_RE, "").slice(0, 300)
  const preCleaned = stripped.replace(LABELED_ACCOUNT_20_RE, " [đã ẩn] ")
  let cleaned = scrubProofCardText(preCleaned, ORGANIZER_TRUST_BADGE_DISPLAY_NAME_MAX)
    .replace(CONTIGUOUS_8_TO_20_DIGITS_RE, " [đã ẩn] ")
    .replace(LABELED_REDACTED_TOKEN_RE, " ")
    .replace(REDACTION_TOKEN_RE, " ")

  cleaned = cleanDanglingPunctuation(cleaned)

  if (cleaned && detectTextPiiKinds(cleaned).length > 0) {
    cleaned = cleanDanglingPunctuation(
      cleaned
        .replace(/[^\s@]+@[^\s@]+/g, " [đã ẩn] ")
        .replace(/\d(?:[\s.-]?\d){7,19}/g, " [đã ẩn] ")
        .replace(LABELED_REDACTED_TOKEN_RE, " ")
        .replace(REDACTION_TOKEN_RE, " ")
    )
    if (cleaned && detectTextPiiKinds(cleaned).length > 0) {
      return ""
    }
  }

  return cleaned
}

/**
 * Builds the 3 ready-to-copy Decree-13-zero-PII snippets (`socialBio`,
 * `emailSignature`, `websiteHtml`) for an organizer with a valid public handle,
 * or returns `null` when no safe public handle is available.
 */
export function buildOrganizerTrustBadgeKit(input: OrganizerTrustBadgeInput): OrganizerTrustBadgeKit | null {
  const handle = sanitizeTrustBadgeHandle(input.handle)
  if (!handle) return null

  const origin = sanitizeTrustBadgeOrigin(input.origin)
  const displayName = scrubTrustBadgeDisplayName(input.displayName)
  const isVerified = input.isVerified === true

  const profilePath = organizerProfileHref(handle)
  const profileUrl = `${origin}${profilePath}`
  const reportUrl = `${profileUrl}/report`

  const socialBio = isVerified
    ? `Đã xác minh · Minh bạch 0% phí · Xem sao kê công khai tại ${profileUrl}`
    : `Minh bạch 0% phí · Xem sao kê công khai tại ${profileUrl}`

  const emailSignature = displayName
    ? isVerified
      ? `${displayName} · Đã xác minh trên Give.vn · Hồ sơ thiện nguyện minh bạch 0% phí: ${reportUrl}`
      : `${displayName} · Hồ sơ thiện nguyện minh bạch 0% phí: ${reportUrl}`
    : isVerified
      ? `Đã xác minh trên Give.vn · Hồ sơ thiện nguyện minh bạch 0% phí: ${reportUrl}`
      : `Hồ sơ thiện nguyện minh bạch 0% phí: ${reportUrl}`

  const badgeText = displayName
    ? isVerified
      ? `Huy hiệu minh bạch Give.vn · ${displayName} (Đã xác minh)`
      : `Huy hiệu minh bạch Give.vn · ${displayName}`
    : isVerified
      ? "Huy hiệu minh bạch Give.vn · Đã xác minh"
      : "Huy hiệu minh bạch Give.vn · Minh bạch 0% phí"

  const badgeTitle = displayName
    ? `Xem hồ sơ minh bạch của ${displayName} trên Give.vn`
    : "Xem hồ sơ minh bạch trên Give.vn"

  const websiteHtml =
    `<a href="${escapeHtml(profileUrl)}" target="_blank" rel="noopener noreferrer" ` +
    `title="${escapeHtml(badgeTitle)}" ` +
    `style="display:inline-flex;align-items:center;gap:6px;padding:6px 12px;border:1px solid #047857;border-radius:4px;background:#ECFDF5;color:#047857;font-family:system-ui,-apple-system,sans-serif;font-size:14px;font-weight:600;text-decoration:none">` +
    `${escapeHtml(badgeText)}</a>`

  return {
    handle,
    displayName,
    isVerified,
    origin,
    profileUrl,
    reportUrl,
    badgeText,
    socialBio,
    emailSignature,
    websiteHtml,
  }
}
