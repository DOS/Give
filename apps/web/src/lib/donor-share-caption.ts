import type { CampaignType } from "./campaigns"
import {
  BRACKETED_VN_MOBILE_RE,
  INVISIBLE_CHARS_RE,
  detectTextPiiKinds,
  stripUnlabeledCurrencyAmounts,
} from "./pii-guard"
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
 * - Strictly sanitizes `origin` to `https://give.vn` or `https://*.give.vn`
 *   (canonicalizing `https://www.give.vn` to `https://give.vn`).
 * - Links ONLY to `<safeOrigin>/chien-dich/<valid-slug>` (never `/donations/*`,
 *   `/quan-ly/*`, or query strings) and fails closed if the slug embeds a long
 *   digit sequence (`>= 9` digits).
 */

export const CANONICAL_GIVE_ORIGIN = "https://give.vn"
export const DONOR_CAPTION_TRUST_LINE = "0% phí nền tảng · Sao kê công khai"
export const DONOR_CAPTION_VERIFY_LINE = "Kiểm tra độ tin cậy tại give.vn/kiem-tra"
export const DONOR_CAPTION_COPY_LABEL = "Chép lời mời bạn bè"
export const DONOR_CAPTION_TOAST_LABEL = "lời mời bạn bè"

const MAX_RAW_TITLE_INPUT_CHARS = 1000
const MAX_CAPTION_TITLE_CHARS = 120
const GIVE_HOSTNAME_RE = /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)*give\.vn$/
const ZERO_WIDTH_AND_PUA_RE = /[\u0080-\u009F\u00AD\u200B-\u200D\u2060-\u2064\uFEFF\uE000-\uF8FF]/g
const CONTROL_AND_BIDI_RE = /[\u0000-\u001F\u007F\u200E\u200F\u202A-\u202E\u2066-\u2069]/g

const SLUG_LONG_DIGITS_RE = /\d{9,}/
const GV_DEMO_CODE_RE = /(?<![\p{L}0-9-])GV-DEMO-[A-Z0-9]{2,12}(?![\p{L}0-9])/giu
const GV_RECEIPT_CODE_RE = /(?<![\p{L}0-9])GV[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{6,10}(?![\p{L}0-9])/giu
const EMAIL_RE = /(?<![A-Za-z0-9._%+-])[A-Za-z0-9._%+-]+@(?:[A-Za-z0-9-]+\.)+[A-Za-z]{2,}/g
const UNLABELED_VN_LANDLINE_RE =
  /(?<![A-Za-z0-9.,/])(?<![A-Za-z0-9]-)(?:\+?84[\s.-]?|0)2\d(?:[\s.-]?\d){8}(?![A-Za-z0-9]|[\s.-]\d)/g
const BRACKETED_VN_LANDLINE_RE = /\((?:\+?84[\s.-]?)?0?2\d{1,2}\)[\s.-]?\d(?:[\s.-]?\d){6,7}(?![A-Za-z0-9]|[\s.-]\d)/g
const LABELED_CCCD_RE =
  /(?:(?:số\s+)?(?:CCCD|CMND)(?:\s+số)?)(?:\s*[:#.\-=])?\s*\d(?:[\s.-]?\d){8,11}(?![A-Za-z0-9]|[.,/-]\d)/giu
const GROUPED_CCCD_12_RE = /(?<![A-Za-z0-9])(?<!\d[.,/-])0(?:[\s.-]?\d){11}(?![A-Za-z0-9]|[.,/-]\d)/g
const LABELED_ACCOUNT_RE =
  /(?:số\s+tài\s+khoản|so\s+tai\s+khoan|tài\s+khoản|tai\s+khoan|SOTK|STK|số\s*TK|so\s*TK|(?<!\p{L})(?:TK|ACC))(?:\s*[:#.\-=])?\s*\d(?:[\s.-]?\d){7,19}(?![A-Za-z0-9]|[.,/-]\d)/giu
const LABELED_PHONE_RE =
  /(?:ĐTDĐ|DTDD|SĐT|SDT|PHONE|(?<!\p{L})(?:ĐT|DT|TEL))(?:\s*[:#.\-=])?\s*(?:\+?84[\s.-]?|0)?\d(?:[\s.-]?\d){6,14}(?![A-Za-z0-9])/giu
const STANDALONE_ACCOUNT_RE = /(?<![A-Za-z0-9])(?<!\d[.,/-])\d{9,20}(?![A-Za-z0-9]|[.,/-]\d)/g
const MASKED_TOKEN_RE = /(?:\d{4}\*{4}\d{4}|\d{2}\*{4}\d{3}|(?<!\d)\*{4}\d{2,4}|\*{4})/g
const EMPTY_BRACKETS_RE = /[([\uFF08]\s*[)\]\uFF09]/g
const ORPHAN_PII_LABEL_RE =
  /(?:^|[\s\-–\u2014,:;|/•·])(?:email|số\s+tài\s+khoản|so\s+tai\s+khoan|tài\s+khoản|tai\s+khoan|số\s*TK|so\s*TK|SOTK|STK|CCCD|CMND|ĐTDĐ|DTDD|SĐT|SDT|liên\s+hệ|LH)(?:\s*[:#.\-=])?\s*$/iu
const TRAILING_SEPARATOR_RE = /(?<![\s\-–\u2014,:;|/•·])[\s\-–\u2014,:;|/•·]+$/u
const LEADING_SEPARATOR_RE = /^[\s\-–\u2014,:;|/•·]+/u
const FALLBACK_LONG_DIGITS_RE = /\+?\d(?:[\s.-]?\d){5,}/g
const FALLBACK_EMAIL_FRAGMENT_RE = /(?<!\S)\S*@\S*/g
const UNLABELED_CURRENCY_AMOUNT_RE =
  /(?<![\p{L}0-9.,/+])(?<![\p{L}0-9]-)([1-9]\d{8,11})[ \t]*(?:₫|(?:đồng|vn[dđ]|đ)(?![\p{L}0-9]))/giu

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
 * Temporarily shelters unlabeled unformatted VND currency amounts (e.g.
 * `150000000 đồng`) that `detectTextPiiKinds` explicitly exempts via
 * `stripUnlabeledCurrencyAmounts`, so legitimate campaign funding goals are
 * preserved while labeled or phone-shaped numbers stay scrubbed.
 */
function shelterExemptCurrencyAmounts(text: string): { text: string; restore: (value: string) => string } {
  const tokens: { placeholder: string; original: string }[] = []
  const re = new RegExp(UNLABELED_CURRENCY_AMOUNT_RE.source, UNLABELED_CURRENCY_AMOUNT_RE.flags)
  let output = ""
  let cursor = 0

  for (const match of text.matchAll(re)) {
    if (match.index === undefined) continue
    const start = match.index
    const end = start + match[0].length
    const contextSlice = text.slice(Math.max(0, start - 64), end)
    // Only shelter when `stripUnlabeledCurrencyAmounts` itself exempts this exact occurrence.
    if (stripUnlabeledCurrencyAmounts(contextSlice).includes(match[0])) {
      continue
    }
    const placeholder = `\uE000AMT${tokens.length}\uE001`
    tokens.push({ placeholder, original: match[0] })
    output += text.slice(cursor, start) + placeholder
    cursor = end
  }

  if (tokens.length === 0) {
    return { text, restore: (value) => value }
  }

  output += text.slice(cursor)
  return {
    text: output,
    restore: (value) => {
      let restored = value
      for (const token of tokens) {
        restored = restored.replace(token.placeholder, token.original)
      }
      return restored
    },
  }
}

/**
 * Sanitizes an origin strictly to `https://give.vn` or `https://*.give.vn`.
 * Canonicalizes `https://www.give.vn` to `https://give.vn`. Any non-HTTPS,
 * non-`give.vn`, port-bearing, credential-bearing, preview (`*.vercel.app`),
 * or malformed origin falls back to `https://give.vn`.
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
    if (host === "www.give.vn") return CANONICAL_GIVE_ORIGIN
    const safeOrigin = `https://${host}`
    // Intentional defense-in-depth parity with `csr-proposal.ts` (DOS/Give#1446):
    // Give.vn does not issue 9+ digit numeric subdomains, so reject phone/account-like hosts.
    if (SLUG_LONG_DIGITS_RE.test(safeOrigin) || detectTextPiiKinds(safeOrigin).length > 0) return CANONICAL_GIVE_ORIGIN
    return safeOrigin
  } catch {
    return CANONICAL_GIVE_ORIGIN
  }
}

/**
 * Defensively scrubs any accidental PII (phone numbers, landlines, CCCD/CMND,
 * bank account numbers, email addresses) and `GV…` receipt codes from a public
 * campaign title before placing it into a shareable donor invite caption.
 */
export function scrubCampaignTitleForShare(
  rawTitle: string,
  maxChars = MAX_CAPTION_TITLE_CHARS,
  maxInputChars = MAX_RAW_TITLE_INPUT_CHARS
): string {
  const bounded = rawTitle.slice(0, maxInputChars)
  const normalized = bounded
    .replace(INVISIBLE_CHARS_RE, "")
    .replace(ZERO_WIDTH_AND_PUA_RE, "")
    .replace(CONTROL_AND_BIDI_RE, " ")
    .replace(/\s+/g, " ")
    .trim()
  if (!normalized) return ""

  // Before currency sheltering, which would otherwise keep "(84) 912345678 đ".
  const withoutBracketedMobiles = normalized.replace(
    new RegExp(BRACKETED_VN_MOBILE_RE.source, BRACKETED_VN_MOBILE_RE.flags),
    " "
  )
  const sheltered = shelterExemptCurrencyAmounts(withoutBracketedMobiles)
  let scrubbed = sheltered.text
  let redacted = withoutBracketedMobiles !== normalized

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

  scrubbed = sheltered.restore(scrubbed).replace(/\s+/g, " ").trim()

  if (redacted) {
    let prev = ""
    while (scrubbed !== prev) {
      prev = scrubbed
      scrubbed = scrubbed
        .replace(EMPTY_BRACKETS_RE, " ")
        .replace(/\s+/g, " ")
        .replace(LEADING_SEPARATOR_RE, "")
        .replace(TRAILING_SEPARATOR_RE, "")
        .replace(ORPHAN_PII_LABEL_RE, "")
        .replace(TRAILING_SEPARATOR_RE, "")
        .trim()
    }
  }

  if (detectTextPiiKinds(scrubbed).length > 0) {
    scrubbed = scrubbed
      .replace(FALLBACK_EMAIL_FRAGMENT_RE, " ")
      .replace(FALLBACK_LONG_DIGITS_RE, " ")
      .replace(EMPTY_BRACKETS_RE, " ")
      .replace(/\s+/g, " ")
      .replace(LEADING_SEPARATOR_RE, "")
      .replace(TRAILING_SEPARATOR_RE, "")
      .trim()
  }

  if (!scrubbed || detectTextPiiKinds(scrubbed).length > 0) {
    return ""
  }

  const truncated = truncateCodePoints(scrubbed, maxChars)
  if (detectTextPiiKinds(truncated).length > 0) {
    return ""
  }

  return truncated
}

/**
 * Builds a warm, plain-Vietnamese, Decree 13-safe donor invite caption ready
 * to paste into Zalo or Facebook.
 *
 * Returns `null` when `campaignSlug` is invalid or embeds a long digit sequence
 * (`>= 9` digits), `campaignTitle` is blank, or the assembled caption cannot
 * pass a strict `detectTextPiiKinds(caption) === []` check.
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
  if (slug.length === 0 || slug.length > 80 || !SLUG_PATTERN.test(slug) || SLUG_LONG_DIGITS_RE.test(slug)) {
    return null
  }

  const safeOrigin = sanitizeDonorShareOrigin(origin)
  const campaignUrl = `${safeOrigin}/chien-dich/${slug}`
  const cleanTitle = scrubCampaignTitleForShare(rawTitle)

  const headline =
    campaignType === "back"
      ? cleanTitle
        ? `Mình vừa đồng hành cùng dự án "${cleanTitle}" trên Give, bạn xem và ủng hộ cùng nhé!`
        : "Mình vừa đồng hành cùng một dự án trên Give, bạn xem và ủng hộ cùng nhé!"
      : cleanTitle
        ? `Mình vừa ủng hộ chiến dịch "${cleanTitle}" trên Give, bạn xem và cùng chung tay nhé!`
        : "Mình vừa ủng hộ một chiến dịch trên Give, bạn xem và cùng chung tay nhé!"

  const caption = [headline, campaignUrl, `${DONOR_CAPTION_TRUST_LINE} · ${DONOR_CAPTION_VERIFY_LINE}`].join("\n")

  if (detectTextPiiKinds(caption).length > 0) {
    return null
  }

  return caption
}
