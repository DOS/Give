import type { CampaignType } from "./campaigns"
import { detectTextPiiKinds } from "./pii-guard"
import { SLUG_PATTERN } from "./slug"
import { maskStatementDescription } from "./statement-checker/privacy-masker"

/**
 * Pure, client-safe builder for Decree 13-compliant 1-click donor invite
 * captions on verified receipt cards (Give v105D, DOS/Give#1438).
 *
 * Privacy & Legal Invariants:
 * - Type-system boundary: accepts ONLY public campaign metadata
 *   (`campaignTitle`, `campaignSlug`, `campaignType`, `origin`). Donor name,
 *   donation VND amount, bank account, and `GV…` receipt code cannot be passed.
 * - Defensively scrubs any accidental PII (phones, landlines, CCCD/CMND,
 *   bank accounts, emails) or `GV…` reference codes from `campaignTitle`, and
 *   verifies `detectTextPiiKinds(caption).length === 0` before returning.
 * - Strictly sanitizes `origin` to `https://give.vn` or `https://*.give.vn`.
 * - Links ONLY to `<safeOrigin>/chien-dich/<valid-slug>` (never `/donations/*`,
 *   `/quan-ly/*`, or query strings).
 */

export const CANONICAL_GIVE_ORIGIN = "https://give.vn"
export const DONOR_CAPTION_TRUST_LINE = "0% phí nền tảng · Sao kê công khai"
export const DONOR_CAPTION_VERIFY_LINE = "Kiểm tra độ tin cậy tại give.vn/kiem-tra"
export const DONOR_CAPTION_COPY_LABEL = "Chép lời mời bạn bè"
export const DONOR_CAPTION_TOAST_LABEL = "lời mời bạn bè"

const MAX_CAPTION_TITLE_CHARS = 120
const GIVE_HOSTNAME_RE = /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)*give\.vn$/
const CONTROL_AND_BIDI_RE = /[\u0000-\u001F\u007F\u200E\u200F\u202A-\u202E\u2066-\u2069]/g

const GV_DEMO_CODE_RE = /(?<![\p{L}0-9-])GV-DEMO-[A-Z0-9]{2,12}(?![\p{L}0-9])/giu
const GV_RECEIPT_CODE_RE = /(?<![\p{L}0-9])GV[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{6,10}(?![\p{L}0-9])/giu
const EMAIL_RE = /(?<![A-Za-z0-9._%+-])[A-Za-z0-9._%+-]+@(?:[A-Za-z0-9-]+\.)+[A-Za-z]{2,}/g
const UNLABELED_VN_LANDLINE_RE =
  /(?<![A-Za-z0-9.,/])(?<![A-Za-z0-9]-)(?:\+?84[\s.-]?|0)2\d(?:[\s.-]?\d){8}(?![A-Za-z0-9]|[\s.-]\d)/g
const BRACKETED_VN_LANDLINE_RE = /\((?:\+?84[\s.-]?)?0?2\d{1,2}\)[\s.-]?\d(?:[\s.-]?\d){6,7}(?![A-Za-z0-9]|[\s.-]\d)/g
const LABELED_CCCD_RE =
  /(?:(?:số\s+)?(?:CCCD|CMND)(?:\s+số)?)(?:\s*[:#.-])?\s*\d(?:[\s.-]?\d){8,11}(?![A-Za-z0-9]|[.,/-]\d)/giu
const GROUPED_CCCD_12_RE = /(?<![A-Za-z0-9.,/])(?<![A-Za-z0-9]-)0(?:[\s.-]?\d){11}(?![A-Za-z0-9]|[.,/-]\d)/g
const LABELED_ACCOUNT_RE =
  /(?:số\s+tài\s+khoản|tài\s+khoản|STK|số\s*TK|so\s*TK|(?<!\p{L})(?:TK|ACC))(?:\s*[:#.-])?\s*\d(?:[\s.-]?\d){7,19}(?![A-Za-z0-9]|[.,/-]\d)/giu
const LABELED_PHONE_RE =
  /(?:ĐTDĐ|DTDD|SĐT|SDT|PHONE|(?<!\p{L})(?:ĐT|DT|TEL))(?:\s*[:#.-])?\s*(?:\+?84[\s.-]?|0)?\d(?:[\s.-]?\d){6,14}(?![A-Za-z0-9])/giu
const STANDALONE_ACCOUNT_RE = /(?<![A-Za-z0-9.,/])(?<![A-Za-z0-9]-)\d{9,16}(?![A-Za-z0-9]|[.,/-]\d)/g
const MASKED_TOKEN_RE = /(?:\d{4}\*{4}\d{4}|\d{2}\*{4}\d{3}|(?<!\d)\*{4}\d{2,4}|\*{4})/g
const ORPHAN_PII_LABEL_RE =
  /(?:^|[\s\-–—,:;|/•·])(?:email|số\s+tài\s+khoản|tài\s+khoản|số\s*TK|so\s*TK|STK|CCCD|CMND|ĐTDĐ|DTDD|SĐT|SDT|liên\s+hệ|LH)(?:\s*[:#.-])?\s*$/iu
const TRAILING_SEPARATOR_RE = /[\s\-–—,:;|/•·]+$/u
const LEADING_SEPARATOR_RE = /^[\s\-–—,:;|/•·]+/u
const FALLBACK_LONG_DIGITS_RE = /\+?\d(?:[\s.-]?\d){5,}/g
const FALLBACK_EMAIL_FRAGMENT_RE = /\S*@\S*/g

/**
 * Strictly public campaign metadata accepted by `buildDonorShareCaption`.
 * Donor name, VND amount, bank account, and `GV…` receipt code are omitted
 * at the type level so they can never be passed into the share caption.
 */
export interface DonorShareCaptionInput {
  campaignTitle: string
  campaignSlug: string
  campaignType?: CampaignType
  origin?: string | null
}

function truncateCodePoints(text: string, maxChars: number): string {
  const chars = Array.from(text)
  if (chars.length <= maxChars) return text
  return `${chars
    .slice(0, Math.max(1, maxChars - 1))
    .join("")
    .trimEnd()}…`
}

/**
 * Sanitizes an origin strictly to `https://give.vn` or `https://*.give.vn`.
 * Any non-HTTPS, non-`give.vn`, port-bearing, credential-bearing, preview
 * (`*.vercel.app`), or malformed origin falls back to `https://give.vn`.
 */
export function sanitizeDonorShareOrigin(origin?: string | null): string {
  if (typeof origin !== "string") return CANONICAL_GIVE_ORIGIN
  const trimmed = origin.trim()
  if (!trimmed) return CANONICAL_GIVE_ORIGIN
  try {
    const parsed = new URL(trimmed)
    if (parsed.protocol !== "https:") return CANONICAL_GIVE_ORIGIN
    if (parsed.port !== "" || parsed.username !== "" || parsed.password !== "") return CANONICAL_GIVE_ORIGIN
    const host = parsed.hostname.toLowerCase()
    if (!GIVE_HOSTNAME_RE.test(host)) return CANONICAL_GIVE_ORIGIN
    return `https://${host}`
  } catch {
    return CANONICAL_GIVE_ORIGIN
  }
}

/**
 * Defensively scrubs any accidental PII (phone numbers, landlines, CCCD/CMND,
 * bank account numbers, email addresses) and `GV…` receipt codes from a public
 * campaign title before placing it into a shareable donor invite caption.
 */
export function scrubCampaignTitleForShare(rawTitle: string): string {
  const normalized = rawTitle.replace(CONTROL_AND_BIDI_RE, " ").replace(/\s+/g, " ").trim()
  if (!normalized) return ""

  let scrubbed = normalized
  let redacted = false

  const strip = (pattern: RegExp) => {
    const next = scrubbed.replace(new RegExp(pattern.source, pattern.flags), " ")
    if (next !== scrubbed) {
      redacted = true
      scrubbed = next
    }
  }

  strip(GV_DEMO_CODE_RE)
  strip(GV_RECEIPT_CODE_RE)
  strip(EMAIL_RE)
  strip(UNLABELED_VN_LANDLINE_RE)
  strip(BRACKETED_VN_LANDLINE_RE)
  strip(LABELED_PHONE_RE)
  strip(LABELED_CCCD_RE)
  strip(LABELED_ACCOUNT_RE)

  const maskResult = maskStatementDescription(scrubbed)
  if (maskResult.redactions > 0) {
    redacted = true
    scrubbed = maskResult.masked.replace(MASKED_TOKEN_RE, " ")
  }

  strip(GROUPED_CCCD_12_RE)
  strip(STANDALONE_ACCOUNT_RE)

  scrubbed = scrubbed.replace(/\s+/g, " ").trim()

  if (redacted) {
    scrubbed = scrubbed.replace(LEADING_SEPARATOR_RE, "").replace(TRAILING_SEPARATOR_RE, "").trim()
    let prev = ""
    while (scrubbed !== prev) {
      prev = scrubbed
      scrubbed = scrubbed.replace(ORPHAN_PII_LABEL_RE, "").replace(TRAILING_SEPARATOR_RE, "").trim()
    }
  }

  if (detectTextPiiKinds(scrubbed).length > 0) {
    scrubbed = scrubbed
      .replace(FALLBACK_EMAIL_FRAGMENT_RE, " ")
      .replace(FALLBACK_LONG_DIGITS_RE, " ")
      .replace(/\s+/g, " ")
      .replace(LEADING_SEPARATOR_RE, "")
      .replace(TRAILING_SEPARATOR_RE, "")
      .trim()
  }

  if (!scrubbed || detectTextPiiKinds(scrubbed).length > 0) {
    return ""
  }

  return truncateCodePoints(scrubbed, MAX_CAPTION_TITLE_CHARS)
}

/**
 * Builds a warm, plain-Vietnamese, Decree 13-safe donor invite caption ready
 * to paste into Zalo or Facebook.
 *
 * Returns `null` when `campaignSlug` is invalid, `campaignTitle` is blank, or
 * the assembled caption cannot pass a strict `detectTextPiiKinds(caption) === []`
 * check.
 */
export function buildDonorShareCaption({
  campaignTitle,
  campaignSlug,
  campaignType = "give",
  origin,
}: DonorShareCaptionInput): string | null {
  const rawTitle = typeof campaignTitle === "string" ? campaignTitle.trim() : ""
  if (!rawTitle) return null

  const slug = typeof campaignSlug === "string" ? campaignSlug.trim() : ""
  if (slug.length === 0 || slug.length > 80 || !SLUG_PATTERN.test(slug)) return null

  const safeOrigin = sanitizeDonorShareOrigin(origin)
  const campaignUrl = `${safeOrigin}/chien-dich/${slug}`
  const cleanTitle = scrubCampaignTitleForShare(rawTitle)

  const headline =
    campaignType === "back"
      ? cleanTitle
        ? `Mình vừa đồng hành cùng dự án "${cleanTitle}" trên Give — bạn xem và ủng hộ cùng nhé!`
        : "Mình vừa đồng hành cùng một dự án trên Give — bạn xem và ủng hộ cùng nhé!"
      : cleanTitle
        ? `Mình vừa ủng hộ chiến dịch "${cleanTitle}" trên Give — bạn xem và cùng chung tay nhé!`
        : "Mình vừa ủng hộ một chiến dịch trên Give — bạn xem và cùng chung tay nhé!"

  const caption = [headline, campaignUrl, `${DONOR_CAPTION_TRUST_LINE} · ${DONOR_CAPTION_VERIFY_LINE}`].join("\n")

  if (detectTextPiiKinds(caption).length > 0) {
    return null
  }

  return caption
}
