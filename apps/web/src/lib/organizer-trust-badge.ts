import { isNavigableOrganizerHandle, normalizeOrganizerHandle, organizerProfileHref } from "./organizer-handle"
import { BRACKETED_VN_MOBILE_RE, INVISIBLE_CHARS_RE, detectTextPiiKinds } from "./pii-guard"
import { truncateCodePoints } from "./viral-sharing"

/**
 * Pure, client-safe generator for the "Huy hiệu minh bạch Give.vn" bio, email
 * signature, embeddable HTML backlink, and live `<iframe>` widget kit on
 * `/quan-ly` (Give v105C, DOS/Give#1437; Give v107C, DOS/Give#1459).
 *
 * Security, privacy (Decree 13/2023) & zero-spend invariants:
 * - 100% client-safe & SSR-safe: zero server-only, Node, Supabase, or AI SDK
 *   imports; zero network calls; $0 Vercel AI Gateway spend.
 * - Strict handle validation: accepts only navigable, non-reserved public
 *   profile handles (`/^[a-z0-9]+(-[a-z0-9]+)*$/`, 3-40 chars) that do not
 *   embed raw Decree 13 PII (phones/CCCD/bank accounts, contiguous or grouped).
 *   Returns `null` when missing or invalid.
 * - Strict origin sanitization: allows only `https://give.vn` (canonicalizing
 *   `www.give.vn`) and valid `https://<subdomain>.give.vn` origins without
 *   credentials or custom ports; falls back to `https://give.vn` for HTTP,
 *   localhost, Vercel preview domains, malformed values, or third-party hosts.
 * - Strict HTML escaping: escapes `&`, `"`, `'`, `<`, `>` on every attribute
 *   and text node in the generated `<a>` snippet, always includes
 *   `target="_blank" rel="noopener noreferrer"`, and never emits scripts or
 *   event handlers.
 * - Honest verification copy: never claims "Đã xác minh" unless `isVerified`
 *   is explicitly `true` (and strips spoofed verification claims from unverified
 *   display names).
 */

export const ORGANIZER_TRUST_BADGE_CANONICAL_ORIGIN = "https://give.vn"
export const ORGANIZER_TRUST_BADGE_DISPLAY_NAME_MAX = 80
export const ORGANIZER_TRUST_BADGE_IFRAME_HEIGHT = 240

const SUBDOMAIN_LABEL_RE = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/
const BIDI_CONTROL_RE = /[\u202a-\u202e\u2066-\u2069]/g

const URL_RE = /https?:\/\/[^\s<>"')\]}]+/gi
const EMAIL_RE = /(?<![A-Za-z0-9._%+-])[A-Za-z0-9._%+-]+@(?:[A-Za-z0-9-]+\.)+[A-Za-z]{2,}/g
const MAILTO_EMAIL_RE = /\bmailto:\s*[A-Za-z0-9._%+-]+@(?:[A-Za-z0-9-]+\.)+[A-Za-z]{2,}/gi
const ANGLE_EMAIL_RE = /<\s*[A-Za-z0-9._%+-]+@(?:[A-Za-z0-9-]+\.)+[A-Za-z]{2,}\s*>/gi
const BRACKETED_VN_PHONE_RE = /(?:\(\+?84[\s.-]?0?|\(0)[235789]\d{1,3}\)[\s.-]?\d(?:[\s.-]?\d){5,8}/g
const VN_PHONE_RE =
  /(?<![A-Za-z0-9*]|\d\.)(?:\+?84[\s.-]?|0)(?:[35789][\s.-]?\d(?:[\s.-]?\d){7}|2\d(?:[\s.-]?\d){8})(?![A-Za-z0-9]|\.\d)/g
const GROUPED_ANY_DIGITS_RE = /\d+(?:[\s.-]\d+)+/g
const ANY_8_PLUS_DIGITS_RE = /\d{8,}/g
const HANDLE_8_PLUS_DIGITS_RE = /\d{8,}/
const HANDLE_GROUPED_DIGITS_RE = /(?:^|-)(\d+(?:-\d+)+)(?=-|$)/g

const YEAR_RANGE_RE = /^(?:19|20)\d{2}[\s\u2013-](?:19|20)\d{2}$/
const FORMATTED_DATE_RE = /^(?:\d{1,2}[.-]\d{1,2}[.-](?:19|20)\d{2}|(?:19|20)\d{2}[.-]\d{1,2}[.-]\d{1,2})$/
const FORMATTED_VND_DOTS_RE = /^[1-9]\d{0,2}(?:\.\d{3}){2,}$/
const SPOOFED_VERIFIED_CLAIM_RE = /\(?\s*[đd][ãa]\s+x[áa]c\s+minh\s*\)?/giu
const GV_DEMO_CODE_RE = /(?<![\p{L}0-9])GV-DEMO-[A-Z0-9]{2,12}(?![\p{L}0-9])/giu
const GV_RECEIPT_CODE_RE = /(?<![\p{L}0-9])GV[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{6,10}(?![\p{L}0-9])/giu

function containsGvCode(text: string): boolean {
  return new RegExp(GV_DEMO_CODE_RE.source, "iu").test(text) || new RegExp(GV_RECEIPT_CODE_RE.source, "iu").test(text)
}

const PII_LABEL_CORE =
  "(?:số\\s+tài\\s+khoản|so\\s+tai\\s+khoan|tài\\s+khoản|tai\\s+khoan|STK|số\\s*TK|so\\s*TK|TK|ACC|CCCD|CMND|SĐT|SDT|ĐTDĐ|DTDD|ĐT|DT|TEL|PHONE|Hotline|Zalo|LH|Liên\\s+hệ|Email|Mail|mailto|VCB|Vietcombank|TCB|Techcombank|BIDV|MB\\s*Bank|ACB|VPBank|TPBank|VietinBank|Agribank|Sacombank)"
const LABELED_DIGITS_RE = new RegExp(
  `(?<![\\p{L}0-9])${PII_LABEL_CORE}(?:\\s*[:#.\\-=])?\\s*(?:\\+?\\d(?:[\\s.-]?\\d){7,})(?![A-Za-z0-9]|\\.\\d)`,
  "giu"
)
const LABELED_REDACTED_TOKEN_RE = new RegExp(
  `(?<![\\p{L}0-9])${PII_LABEL_CORE}(?:\\s*[:#.\\-=])?\\s*\\[đã ẩn\\]`,
  "giu"
)
const REDACTION_TOKEN_RE = /\[đã ẩn\]/g
const EMPTY_BRACKETS_RE = /\(\s*[:.,\-\u2013\u2014·|/]*\s*\)|\[\s*[:.,\-\u2013\u2014·|/]*\s*\]/g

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
  readonly embedUrl: string
  readonly badgeText: string
  readonly socialBio: string
  readonly emailSignature: string
  readonly websiteHtml: string
  readonly websiteIframe: string
}

/** Public embed path for the live organizer transparency badge widget. */
export function organizerTrustBadgeEmbedPath(handle: string): string {
  return `/embed/ho-so/${encodeURIComponent(handle)}`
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
        const safeOrigin = `https://${host}`
        // Intentional defense-in-depth parity with `csr-proposal.ts` (DOS/Give#1446):
        // Give.vn does not issue 9+ digit numeric or `GV…` receipt-code subdomains.
        if (/\d{9,}/.test(safeOrigin) || detectTextPiiKinds(safeOrigin).length > 0 || containsGvCode(safeOrigin)) {
          return ORGANIZER_TRUST_BADGE_CANONICAL_ORIGIN
        }
        return safeOrigin
      }
    }
    return ORGANIZER_TRUST_BADGE_CANONICAL_ORIGIN
  } catch {
    return ORGANIZER_TRUST_BADGE_CANONICAL_ORIGIN
  }
}

function hasPiiDigitSequenceInHandle(normalizedHandle: string): boolean {
  if (HANDLE_8_PLUS_DIGITS_RE.test(normalizedHandle)) return true
  const groupedRe = new RegExp(HANDLE_GROUPED_DIGITS_RE.source, HANDLE_GROUPED_DIGITS_RE.flags)
  for (const match of normalizedHandle.matchAll(groupedRe)) {
    const run = match[1]
    if (!run) continue
    if (YEAR_RANGE_RE.test(run) || FORMATTED_DATE_RE.test(run)) continue
    const digitCount = run.replace(/\D/g, "").length
    if (digitCount >= 8) return true
  }
  return false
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
  if (hasPiiDigitSequenceInHandle(normalized)) return null
  const probeUrl = `${ORGANIZER_TRUST_BADGE_CANONICAL_ORIGIN}${organizerProfileHref(normalized)}`
  if (detectTextPiiKinds(normalized).length > 0 || detectTextPiiKinds(probeUrl).length > 0) {
    return null
  }
  return normalized
}

function stripControlChars(raw: string): string {
  let out = ""
  for (let i = 0; i < raw.length; i += 1) {
    const code = raw.charCodeAt(i)
    if (code === 0x09 || code === 0x0a || code === 0x0d) {
      out += " "
      continue
    }
    if (code <= 0x1f || code === 0x7f) continue
    out += raw[i]
  }
  return out.replace(/\s+/g, " ").trim()
}

function cleanDanglingPunctuation(raw: string): string {
  return raw
    .replace(EMPTY_BRACKETS_RE, " ")
    .replace(/\s+([,.;:!?])/g, "$1")
    .replace(/\s{2,}/g, " ")
    .replace(/^[\s\-\u2013\u2014·|,:;]+|[\s\-\u2013\u2014·|,:;]+$/g, "")
    .trim()
}

function redactGroupedPiiDigits(text: string): string {
  return text.replace(GROUPED_ANY_DIGITS_RE, (match) => {
    if (YEAR_RANGE_RE.test(match) || FORMATTED_DATE_RE.test(match) || FORMATTED_VND_DOTS_RE.test(match)) {
      return match
    }
    const digits = match.replace(/\D/g, "")
    if (digits.length >= 8) {
      return " [đã ẩn] "
    }
    return match
  })
}

/**
 * Scrubs accidental Decree 13 PII (phones, emails, CCCD/CMND, bank accounts),
 * raw URLs, and control/bidi characters from an organizer display name while
 * preserving legitimate ordinary organizer names (such as "Quỹ Bé BIN").
 * Truncates to `ORGANIZER_TRUST_BADGE_DISPLAY_NAME_MAX` only AFTER all
 * redactions complete, and fails closed to `""` if residual PII is detected.
 */
export function scrubTrustBadgeDisplayName(displayName?: string | null): string {
  if (typeof displayName !== "string") return ""
  let cleaned = stripControlChars(
    displayName.normalize("NFC").replace(BIDI_CONTROL_RE, "").replace(INVISIBLE_CHARS_RE, "").slice(0, 300)
  )
  if (!cleaned) return ""

  if (cleaned.includes("://")) {
    cleaned = cleaned.replace(URL_RE, " ")
  }
  if (cleaned.includes("@")) {
    cleaned = cleaned
      .replace(ANGLE_EMAIL_RE, " [đã ẩn] ")
      .replace(MAILTO_EMAIL_RE, " [đã ẩn] ")
      .replace(EMAIL_RE, " [đã ẩn] ")
  }

  cleaned = cleaned
    .replace(new RegExp(GV_DEMO_CODE_RE.source, GV_DEMO_CODE_RE.flags), " [đã ẩn] ")
    .replace(new RegExp(GV_RECEIPT_CODE_RE.source, GV_RECEIPT_CODE_RE.flags), " [đã ẩn] ")
    .replace(BRACKETED_VN_MOBILE_RE, " [đã ẩn] ")
    .replace(BRACKETED_VN_PHONE_RE, " [đã ẩn] ")
    .replace(LABELED_DIGITS_RE, " [đã ẩn] ")
    .replace(VN_PHONE_RE, " [đã ẩn] ")
  cleaned = redactGroupedPiiDigits(cleaned)
    .replace(ANY_8_PLUS_DIGITS_RE, " [đã ẩn] ")
    .replace(LABELED_REDACTED_TOKEN_RE, " ")
    .replace(REDACTION_TOKEN_RE, " ")

  cleaned = cleanDanglingPunctuation(cleaned)

  if (cleaned && (detectTextPiiKinds(cleaned).length > 0 || containsGvCode(cleaned))) {
    cleaned = cleanDanglingPunctuation(
      cleaned
        .replace(/[^\s@]+@[^\s@]+/g, " [đã ẩn] ")
        .replace(new RegExp(GV_DEMO_CODE_RE.source, GV_DEMO_CODE_RE.flags), " [đã ẩn] ")
        .replace(new RegExp(GV_RECEIPT_CODE_RE.source, GV_RECEIPT_CODE_RE.flags), " [đã ẩn] ")
        .replace(/\d(?:[\s.-]?\d){7,}/g, " [đã ẩn] ")
        .replace(LABELED_REDACTED_TOKEN_RE, " ")
        .replace(REDACTION_TOKEN_RE, " ")
    )
    if (cleaned && (detectTextPiiKinds(cleaned).length > 0 || containsGvCode(cleaned))) {
      return ""
    }
  }

  cleaned = cleanDanglingPunctuation(truncateCodePoints(cleaned, ORGANIZER_TRUST_BADGE_DISPLAY_NAME_MAX))
  if (cleaned && (detectTextPiiKinds(cleaned).length > 0 || containsGvCode(cleaned))) {
    return ""
  }

  return cleaned
}

const MAX_SPOOF_STRIP_PASSES = 5
const SPOOFED_VERIFIED_CLAIM_CHECK_RE = new RegExp(SPOOFED_VERIFIED_CLAIM_RE.source, "iu")

/**
 * Removing a spoofed claim can join digits that were apart ("0912 đã xác minh
 * 345 678"), so PII is checked again and the name fails closed. Bounded by
 * `MAX_SPOOF_STRIP_PASSES` so crafted input can never oscillate or spin CPU.
 */
function stripSpoofedVerifiedClaims(name: string): string {
  let out = name
  let passes = 0
  let stabilized = false
  while (passes < MAX_SPOOF_STRIP_PASSES) {
    const previous = out
    // Scrubbing can in turn remove digits and rebuild a claim, so both repeat
    // until stable. The full scrubber also catches grouped digits.
    out = scrubTrustBadgeDisplayName(cleanDanglingPunctuation(out.replace(SPOOFED_VERIFIED_CLAIM_RE, " ")))
    passes += 1
    if (out === previous) {
      stabilized = true
      break
    }
  }
  if (!stabilized) return ""
  if (out && (SPOOFED_VERIFIED_CLAIM_CHECK_RE.test(out) || detectTextPiiKinds(out).length > 0 || containsGvCode(out))) {
    return ""
  }
  return out
}

/**
 * Scrubs Decree 13 PII from an organizer display name and removes any spoofed
 * "Đã xác minh" claims when `isVerified` is not explicitly `true`.
 */
export function sanitizeTrustBadgeDisplayName(displayName?: string | null, isVerified = false): string {
  const scrubbed = scrubTrustBadgeDisplayName(displayName)
  return isVerified ? scrubbed : stripSpoofedVerifiedClaims(scrubbed)
}

/**
 * Builds the 4 ready-to-copy Decree-13-zero-PII snippets (`socialBio`,
 * `emailSignature`, `websiteHtml`, `websiteIframe`) for an organizer with a
 * valid public handle, or returns `null` when no safe public handle is
 * available.
 */
export function buildOrganizerTrustBadgeKit(input: OrganizerTrustBadgeInput): OrganizerTrustBadgeKit | null {
  const handle = sanitizeTrustBadgeHandle(input.handle)
  if (!handle) return null

  const origin = sanitizeTrustBadgeOrigin(input.origin)
  const isVerified = input.isVerified === true
  const displayName = sanitizeTrustBadgeDisplayName(input.displayName, isVerified)

  const profilePath = organizerProfileHref(handle)
  const profileUrl = `${origin}${profilePath}`
  const reportUrl = `${profileUrl}/report`
  const embedUrl = `${origin}${organizerTrustBadgeEmbedPath(handle)}`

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

  const iframeTitle = displayName ? `Huy hiệu minh bạch Give.vn · ${displayName}` : "Huy hiệu minh bạch Give.vn"

  // Include `allow-scripts` so Next.js streaming suspense boundaries and
  // `error.tsx` retry hydrate cleanly, while strictly omitting
  // `allow-same-origin`, `allow-forms`, and `allow-top-navigation` so the
  // embedded widget stays isolated in an opaque origin.
  const websiteIframe =
    `<iframe src="${escapeHtml(embedUrl)}" title="${escapeHtml(iframeTitle)}" ` +
    `width="100%" height="${ORGANIZER_TRUST_BADGE_IFRAME_HEIGHT}" ` +
    `style="border:0;border-radius:6px" loading="lazy" referrerpolicy="no-referrer" ` +
    `sandbox="allow-scripts allow-popups allow-popups-to-escape-sandbox"></iframe>`

  return {
    handle,
    displayName,
    isVerified,
    origin,
    profileUrl,
    reportUrl,
    embedUrl,
    badgeText,
    socialBio,
    emailSignature,
    websiteHtml,
    websiteIframe,
  }
}
