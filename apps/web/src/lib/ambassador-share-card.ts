import { sanitizeAmbassadorRef } from "./ambassadors"
import { isPublicStatus, TYPE_LABELS, type CampaignStatus, type CampaignType } from "./campaigns"
import { drawQrMatrix, resolveCanvasSansFont, wrapCanvasLines } from "./canvas-cards"
import { containsGluedTwoGroupAccount, stripGluedTwoGroupAccounts } from "./canvas-glued-pii"
import { formatVnd } from "./format"
import { SLUG_PATTERN } from "./slug"
import { encodeQrMatrix, type QrMatrix } from "./viral-sharing"

/**
 * Pure domain logic, zero-custody QR allowlist, Decree 13 PII scrubber,
 * Zalo/Facebook caption builder, and 100% browser-local HTML5 Canvas 2D
 * renderer for the Ambassador 1080x1080 PNG Story Card (Give v123C, #1637).
 *
 * Strict invariants:
 * - Zero `server-only`, Node, Supabase, React, or AI SDK imports; zero network
 *   requests; 0 VND Vercel AI Gateway spend.
 * - Zero Safari < 16.4 regex lookbehinds so older iOS/macOS WebKit parses
 *   and executes cleanly without SyntaxError (and zero lookbehind-bearing
 *   transitive imports).
 * - Zero-custody QR allowlist: encodes strictly
 *   `https://<safe give.vn origin>/chien-dich/[slug]?ref=<code>`. Never encodes
 *   VietQR, bank STK, `tel:`, `mailto:`, or third-party hosts.
 * - Decree 13 zero-PII: card and captions use strictly `display_name`,
 *   `matched_count`, and `matched_total_vnd` (zero phone, email, CCCD, bank
 *   account, or `GV...` codes).
 * - Zero U+2014 em-dashes in any rendered text, caption, or filename.
 */

export const AMBASSADOR_SHARE_CARD_SIZE = 1080 as const
export const AMBASSADOR_SHARE_CARD_EYEBROW = "ĐẠI SỨ LAN TỎA"
export const AMBASSADOR_SHARE_CARD_FALLBACK_NAME = "Đại sứ lan tỏa Give"
export const AMBASSADOR_SHARE_CARD_FALLBACK_TITLE = "Chiến dịch minh bạch trên Give.vn"
export const AMBASSADOR_SHARE_CARD_FOOTER_LINE = "give.vn · 0% phí nền tảng · Give không giữ tiền"
export const AMBASSADOR_SHARE_CARD_DISCLAIMER =
  "Số liệu đối soát công khai, không chứa thông tin cá nhân người ủng hộ (Nghị định 13/2023)."

const CANONICAL_ORIGIN = "https://give.vn"
const GIVE_SUBDOMAIN_SUFFIX = ".give.vn"
const MAX_HOSTNAME_LENGTH = 253
const MAX_DISPLAY_NAME_CHARS = 60
const MAX_CAMPAIGN_TITLE_CHARS = 110
const SUBDOMAIN_LABEL_RE = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/
const COUNT_FMT = new Intl.NumberFormat("vi-VN")

/** Control, zero-width, filler, variation-selector, and bidi override chars (no lookbehinds). */
const CONTROL_AND_INVISIBLE_RE =
  /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f\u00ad\u034f\u061c\u115f\u1160\u17b4\u17b5\u180e\u200b-\u200f\u202a-\u202e\u2060-\u206f\ufeff\ufe00-\ufe0f]/g

/** Combining marks immediately following a digit (lookbehind-free capture). */
const DIGIT_COMBINING_RE = /(\d)[\u0300-\u036f\u20e3]+/g

/** Em-dash / en-dash / horizontal bar normalized to plain ASCII hyphen. */
const DASH_NORMALIZE_RE = /[\u2012-\u2015]/g

/** Lookbehind-free Unicode/spaced email matcher. */
const EMAIL_TOKEN_RE = /[^\s@<>()[\]{},;:"'/?#\\]+\s*@\s*(?:[\p{L}\d-]+\.)+[\p{L}]{2,}/gu

/** Lookbehind-free `GV-DEMO-...` (dash/space/underscore) and legacy/modern `GV...` receipt codes. */
const GV_DEMO_TOKEN_RE =
  /(^|[^A-Za-z0-9])(GV[\s_\-\u2010-\u2015\u2212]+DEMO[\s_\-\u2010-\u2015\u2212]+[A-Z0-9]{2,12})(?=$|[^A-Za-z0-9])/gi
const GV_RECEIPT_TOKEN_RE = /(^|[^A-Za-z0-9])(GV[0-9A-Z]{6,10})(?=$|[^A-Za-z0-9])/gi

/** Lookbehind-free labeled bank account / STK / CCCD / CMND / phone / email matcher (with or without diacritics). */
const LABELED_ID_OR_STK_RE =
  /(^|[^\p{L}\d])((?:số\s+tài\s+khoản|so\s+tai\s+khoan|tài\s+khoản|tai\s+khoan|số\s*tk|so\s*tk|sotk|stk|tk|acc|cccd|cmnd|sđt|sdt|đtdđ|dtdd|đt|dt|hotline|zalo|tel|phone)(?:\s+số|\s+so)?(?:\s*[:#.\-=])?\s*(?:\+?\d|\(\+?\d{1,3}\))(?:[\s._\-/\u2022\u00b7()]?\d){6,24})(?=$|[^\p{L}\d])/giu

/** Lookbehind-free bracketed and international phone matchers. */
const BRACKETED_VN_PHONE_TOKEN_RE =
  /(?:[(\[]\s*(?:\+?84[\s.-]*0?|0)(?:[35789]\d{0,2}|2\d{0,2})\s*[)\]][\s.-]*\d(?:[\s._\-/\u2022\u00b7()]?\d){5,8}|\+?84[\s.-]*[(\[]\s*0\s*[)\]][\s.-]*[35789]\d{1,2}[\s.-]*\d(?:[\s._\-/\u2022\u00b7()]?\d){5,8}|0[35789]\d{1,2}[\s.-]*[(\[]\s*\d{2,4}\s*[)\]][\s.-]*\d(?:[\s._\-/\u2022\u00b7()]?\d){2,6})(?=$|[^\p{L}\d])/giu

const GENERIC_INTL_PHONE_TOKEN_RE =
  /(^|[^\p{L}\d])(\+\d{1,3}[\s._\-/\u2022\u00b7()]*(?:\(\d{1,4}\)[\s._\-/\u2022\u00b7()]*)?\d(?:[\s._\-/\u2022\u00b7()]?\d){6,13})(?=$|[^\p{L}\d])/gu

/** Lookbehind-free Vietnamese mobile & landline matcher (including `_`, `•`, `/`, emoji bridges). */
const VN_PHONE_TOKEN_RE =
  /(^|[^\p{L}\d])((?:\+?84|0)(?:[35789]|2\d)(?:[\s._\-/\u2022\u00b7\p{Extended_Pictographic}\p{Emoji_Modifier}\u200d]{0,3}\d){8})(?=$|[^\p{L}\d])/gu

/** Glued letter-adjacent phone & account matchers (e.g. `Lan0912345678`, `VCB19034567890123`, `Lan0912 345 678`). */
const GLUED_VN_PHONE_TOKEN_RE =
  /(^|[^\d])((?:\+?84|0)(?:[35789]|2\d)(?:[\s._\-/\u2022\u00b7\p{Extended_Pictographic}\p{Emoji_Modifier}\u200d]{0,3}\d){8})(?!\d)/gu
const GLUED_GENERIC_INTL_PHONE_TOKEN_RE =
  /(^|[^\d])(\+\d{1,3}[\s._\-/\u2022\u00b7()]*(?:\(\d{1,4}\)[\s._\-/\u2022\u00b7()]*)?\d(?:[\s._\-/\u2022\u00b7()]?\d){6,13})(?!\d)/gu
const GLUED_GROUPED_DIGITS_RE =
  /(^|[^\d])(\d{2,6}(?:[\s._\-/\u2022\u00b7\p{Extended_Pictographic}\p{Emoji_Modifier}\u200d]+\d{2,6}){2,6})(?!\d)/gu
const GLUED_LONG_DIGIT_RUN_RE = /(^|[^\d])(\d{9,})(?!\d)/gu

/** Standalone chronological year ranges (e.g. `2025-2026`), shielded only when not adjacent to digit groups. */
const YEAR_RANGE_SHIELD_RE = /(^|[^\p{L}\d\-./])((?:19|20)\d{2})\s*-\s*((?:19|20)\d{2})(?=$|[^\p{L}\d\-./])/gu
const DIGITS_SEP_BEFORE_RE = /\d[\s._\-/\u2022\u00b7]+$/
const SEP_DIGITS_AFTER_RE = /^[\s._\-/\u2022\u00b7]+\d/

/** Non-digit date, event date range & dot-formatted VND protections (applied ONLY during standalone digit-run scans). */
const EVENT_DATE_RANGE_TOKEN_RE =
  /(^|[^\p{L}\d])(?:\d{1,2}\s*-\s*\d{1,2}[/.]\d{1,2}[/.](?:19|20)\d{2}|\d{1,2}[/.]\d{1,2}\s*-\s*\d{1,2}[/.]\d{1,2}[/.](?:19|20)\d{2})(?=$|[^\p{L}\d])/gu
const DATE_TOKEN_RE =
  /(^|[^\p{L}\d])(?:\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4}|\d{4}[/.-]\d{1,2}[/.-]\d{1,2})(?=$|[^\p{L}\d])/gu
const GROUPED_VND_TOKEN_RE =
  /(^|[^\p{L}\d.,/])[1-9]\d{0,2}(?:\.\d{3})+(?:\s*(?:₫|(?:đồng|vn[dđ]|đ)(?=$|[^\p{L}\d])))?(?=$|[^\p{L}\d])/giu
const UNFORMATTED_VND_SUFFIX_RE =
  /(^|[^\p{L}\d.,/])([1-9]\d{8,11})\s*(?:₫|(?:đồng(?!\s+hành(?=$|[^\p{L}\d]))|vn[dđ]|đ)(?=$|[^\p{L}\d]))/giu
const DONG_HANH_SUFFIX_RE = /^[ \t]*đồng\s+hành(?=$|[^\p{L}\d])/iu

/** Unlabeled grouped CCCD/STK/phone digit sequences (e.g. `001 203 045 678`, `1903 4567 8901 23`, `0912😀345😀678`). */
const GROUPED_SENSITIVE_DIGITS_RE =
  /(^|[^\p{L}\d])(\d{2,6}(?:[\s._\-/\u2022\u00b7\p{Extended_Pictographic}\p{Emoji_Modifier}\u200d]+\d{2,6}){2,6})(?=$|[^\p{L}\d])/gu

/** Unformatted 9+ digit run (no 20-digit ceiling; allows trailing `.`, `,`, `/`). */
const LONG_DIGIT_RUN_RE = /(^|[^\p{L}\d])(\d{9,})(?=$|[^\p{L}\d])/gu

/** Orphaned trailing/standalone PII labels left after strip-mode scrubbing. */
const DANGLING_LABEL_RE =
  /(^|\s)(?:số\s+tài\s+khoản|so\s+tai\s+khoan|tài\s+khoản|tai\s+khoan|số\s*tk|so\s*tk|sotk|stk|cccd|cmnd|email|sđt|sdt|đtdđ|dtdd|hotline|zalo|tel|phone)\s*[:#.\-=]*(?=$|[\s,;.)])/giu

/** Strict DESIGN.md light semantic palette for crisp 1080x1080 Zalo/Facebook PNGs. */
const CARD_COLORS = {
  bg: "#FFFFFF",
  surface: "#F7F8FA",
  border: "#E6E8EC",
  text: "#111318",
  muted: "#5B6270",
  primary: "#047857",
  primarySoft: "#ECFDF5",
  accent: "#C2410C",
  accentSoft: "#FFF7ED",
} as const

export interface AmbassadorShareCardInput {
  readonly campaign_slug: string
  readonly campaign_title: string
  readonly campaign_type: CampaignType
  readonly campaign_status: CampaignStatus
  readonly ref_code: string
  readonly display_name: string
  readonly matched_count: number
  readonly matched_total_vnd: number
  readonly origin?: string | null
}

export interface AmbassadorShareCardCaptions {
  readonly zalo: string
  readonly facebook: string
}

export interface AmbassadorShareCardModel {
  readonly slug: string
  readonly refCode: string
  readonly campaignType: CampaignType
  readonly campaignTypeLabel: string
  readonly campaignStatus: CampaignStatus
  readonly isLive: boolean
  readonly displayName: string
  readonly campaignTitle: string
  readonly matchedCount: number
  readonly matchedTotalVnd: number
  readonly matchedCountText: string
  readonly matchedTotalText: string
  readonly hasMatchedImpact: boolean
  readonly targetPath: string
  readonly targetUrl: string
  readonly shortUrl: string
  readonly filename: string
  readonly eyebrow: string
  readonly heroCaption: string
  readonly statusPill: string
  readonly footerLine: string
  readonly disclaimer: string
  readonly qrMatrix: QrMatrix
  readonly captions: AmbassadorShareCardCaptions
}

function normalizeForPii(raw: string): string {
  return raw
    .normalize("NFKC")
    .replace(DIGIT_COMBINING_RE, "$1")
    .replace(CONTROL_AND_INVISIBLE_RE, "")
    .replace(DASH_NORMALIZE_RE, "-")
    .replace(/\s+/g, " ")
    .trim()
}

function stripInvisibleAndEmDash(raw: string): string {
  return normalizeForPii(raw)
}

function truncateCodePoints(text: string, maxChars: number): string {
  const chars = Array.from(text)
  if (chars.length <= maxChars) return text
  return `${chars
    .slice(0, Math.max(1, maxChars - 1))
    .join("")
    .trimEnd()}…`
}

function containsGvToken(text: string): boolean {
  const demo = new RegExp(GV_DEMO_TOKEN_RE.source, "i")
  const receipt = new RegExp(GV_RECEIPT_TOKEN_RE.source, "i")
  return demo.test(text) || receipt.test(text)
}

function countDigits(value: string): number {
  let count = 0
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i)
    if (code >= 48 && code <= 57) count += 1
  }
  return count
}

function isValidCalendarDate(year: number, month: number, day: number): boolean {
  if (month < 1 || month > 12 || day < 1 || day > 31) return false
  const date = new Date(Date.UTC(year, month - 1, day))
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day
}

function isSafeDateOrRangeCluster(raw: string): boolean {
  const compact = raw.replace(/\s+/g, "")
  const sameMonthRange = /^(\d{1,2})-(\d{1,2})([/.])(\d{1,2})\3((?:19|20)\d{2})$/.exec(compact)
  if (sameMonthRange) {
    const startDay = Number(sameMonthRange[1])
    const endDay = Number(sameMonthRange[2])
    const month = Number(sameMonthRange[4])
    const year = Number(sameMonthRange[5])
    return startDay <= endDay && isValidCalendarDate(year, month, startDay) && isValidCalendarDate(year, month, endDay)
  }
  const crossMonthRange = /^(\d{1,2})([/.])(\d{1,2})-(\d{1,2})\2(\d{1,2})\2((?:19|20)\d{2})$/.exec(compact)
  if (crossMonthRange) {
    const startDay = Number(crossMonthRange[1])
    const startMonth = Number(crossMonthRange[3])
    const endDay = Number(crossMonthRange[4])
    const endMonth = Number(crossMonthRange[5])
    const endYear = Number(crossMonthRange[6])
    if (startMonth < endMonth || (startMonth === endMonth && startDay <= endDay)) {
      return isValidCalendarDate(endYear, startMonth, startDay) && isValidCalendarDate(endYear, endMonth, endDay)
    }
    if (startMonth > endMonth) {
      const startYear = endYear - 1
      if (!isValidCalendarDate(startYear, startMonth, startDay) || !isValidCalendarDate(endYear, endMonth, endDay)) {
        return false
      }
      const spanDays =
        (Date.UTC(endYear, endMonth - 1, endDay) - Date.UTC(startYear, startMonth - 1, startDay)) / 86400000
      return spanDays >= 0 && spanDays <= 92
    }
    return false
  }
  const dmy = /^(\d{1,2})([/.-])(\d{1,2})\2(\d{2}|(?:19|20)\d{2})$/.exec(compact)
  if (dmy) {
    const day = Number(dmy[1])
    const month = Number(dmy[3])
    const yearRaw = dmy[4]
    const year = yearRaw.length === 2 ? 2000 + Number(yearRaw) : Number(yearRaw)
    return isValidCalendarDate(year, month, day)
  }
  const ymd = /^((?:19|20)\d{2})([/.-])(\d{1,2})\2(\d{1,2})$/.exec(compact)
  if (ymd) {
    return isValidCalendarDate(Number(ymd[1]), Number(ymd[3]), Number(ymd[4]))
  }
  const yearRange = /^((?:19|20)\d{2})-((?:19|20)\d{2})$/.exec(compact)
  if (yearRange) return Number(yearRange[1]) <= Number(yearRange[2])
  return false
}

function isExemptDottedVnd(body: string): boolean {
  return /^[1-9]\d{0,2}(?:\.\d{3})+$/.test(body)
}

function isExemptCurrencySuffix(after: string, digits: string): boolean {
  if (DONG_HANH_SUFFIX_RE.test(after)) return false
  return /^[ \t]*(?:₫|(?:đồng|vn[dđ]|đ)(?=$|[^\p{L}\d]))/iu.test(after) && /^[1-9]\d{8,11}$/.test(digits)
}

function hasCohortWordBefore(text: string, digitStartOffset: number): boolean {
  if (digitStartOffset <= 0) return false
  const prev = text[digitStartOffset - 1]
  if (!/^[kKtT]$/.test(prev)) return false
  return digitStartOffset === 1 || !/[\p{L}\d]/u.test(text[digitStartOffset - 2])
}

function isLetterGluedCohortDateOrYearRange(text: string, digitStartOffset: number, body: string): boolean {
  if (!hasCohortWordBefore(text, digitStartOffset)) return false
  const match = /^0\d(?:\s*-\s*|\s+)([\s\S]+)$/.exec(body)
  if (!match) return false
  const rest = match[1].trim()
  const yearRange = /^((?:19|20)\d{2})\s*-\s*((?:19|20)\d{2})$/.exec(rest)
  if (yearRange) return Number(yearRange[1]) <= Number(yearRange[2])
  return isSafeDateOrRangeCluster(rest)
}

function isLetterGluedCohortGroupedPattern(text: string, digitStartOffset: number, body: string): boolean {
  if (!hasCohortWordBefore(text, digitStartOffset)) return false
  // e.g. `K65 2025-2026`, `K65-2025-2026`, `K08 - 2026-2027`
  const cohortYear = /^\d{1,2}(?:\s*-\s*|\s+)((?:19|20)\d{2})\s*-\s*((?:19|20)\d{2})$/.exec(body)
  if (cohortYear && Number(cohortYear[1]) <= Number(cohortYear[2])) return true
  // e.g. `T12/2026 1000` (month/year followed by a short count)
  if (/^(?:0?[1-9]|1[0-2])[/.-](?:19|20)\d{2}\s+\d{1,5}$/.test(body)) return true
  // e.g. `K09 20/12/2026`, `T08 20/12/2026`
  const cohortDate = /^\d{1,2}(?:\s*-\s*|\s+)([\s\S]+)$/.exec(body)
  if (cohortDate && isSafeDateOrRangeCluster(cohortDate[1].trim())) return true
  return false
}

function isStandaloneYearRange(
  text: string,
  full: string,
  lead: string,
  y1: string,
  y2: string,
  offset: number
): boolean {
  if (Number(y1) > Number(y2)) return false
  const before = text.slice(Math.max(0, offset - 8), offset + lead.length)
  if (DIGITS_SEP_BEFORE_RE.test(before)) return false
  const after = text.slice(offset + full.length, offset + full.length + 8)
  if (SEP_DIGITS_AFTER_RE.test(after)) return false
  return true
}

function shieldSafeNumbers(text: string): { text: string; restore: (value: string) => string } {
  const tokens: { placeholder: string; original: string }[] = []
  // Control chars \u0001/\u0002 are unconditionally stripped by CONTROL_AND_INVISIBLE_RE
  // inside normalizeForPii(), so this placeholder can never collide with user text.
  const stash = (original: string) => {
    const placeholder = `\u0001${tokens.length}\u0002`
    tokens.push({ placeholder, original })
    return placeholder
  }

  let shielded = text.replace(new RegExp(EVENT_DATE_RANGE_TOKEN_RE.source, "gu"), (full, lead: string) => {
    const body = full.slice(lead.length)
    return isSafeDateOrRangeCluster(body) ? `${lead}${stash(body)}` : full
  })
  shielded = shielded.replace(new RegExp(DATE_TOKEN_RE.source, "gu"), (full, lead: string) => {
    const body = full.slice(lead.length)
    return isSafeDateOrRangeCluster(body) ? `${lead}${stash(body)}` : full
  })
  const yearSource = shielded
  shielded = yearSource.replace(
    new RegExp(YEAR_RANGE_SHIELD_RE.source, YEAR_RANGE_SHIELD_RE.flags),
    (full, lead: string, y1: string, y2: string, offset: number) => {
      if (!isStandaloneYearRange(yearSource, full, lead, y1, y2, offset)) return full
      const body = full.slice(lead.length)
      return `${lead}${stash(body)}`
    }
  )
  shielded = shielded.replace(new RegExp(GROUPED_VND_TOKEN_RE.source, "giu"), (full, lead: string) => {
    const body = full.slice(lead.length)
    return `${lead}${stash(body)}`
  })

  if (tokens.length === 0) return { text, restore: (value) => value }
  return {
    text: shielded,
    restore: (value) => {
      let restored = value
      for (const token of tokens) {
        restored = restored.replace(token.placeholder, () => token.original)
      }
      return restored
    },
  }
}

function stripSafeNumbers(text: string): string {
  let out = text.replace(new RegExp(EVENT_DATE_RANGE_TOKEN_RE.source, "gu"), (full, lead: string) =>
    isSafeDateOrRangeCluster(full.slice(lead.length)) ? `${lead} ` : full
  )
  out = out.replace(new RegExp(DATE_TOKEN_RE.source, "gu"), (full, lead: string) =>
    isSafeDateOrRangeCluster(full.slice(lead.length)) ? `${lead} ` : full
  )
  const yearSource = out
  out = yearSource.replace(
    new RegExp(YEAR_RANGE_SHIELD_RE.source, YEAR_RANGE_SHIELD_RE.flags),
    (full, lead: string, y1: string, y2: string, offset: number) =>
      isStandaloneYearRange(yearSource, full, lead, y1, y2, offset) ? `${lead} ` : full
  )
  out = out.replace(new RegExp(GROUPED_VND_TOKEN_RE.source, "giu"), "$1 ")
  out = out.replace(new RegExp(UNFORMATTED_VND_SUFFIX_RE.source, "giu"), "$1 ")
  return out
}

/**
 * Lookbehind-free Decree 13 PII detector for short public share-card strings.
 * Catches emails (Unicode/spaced), modern & legacy `GV...` / `GV-DEMO-...`
 * codes, Vietnamese & international phones (bracketed/grouped/emoji/punct-
 * bridged), labeled & unlabeled CCCD/STK, fullwidth digits, and 9+ digit runs.
 */
export function containsAmbassadorCardPii(raw: string): boolean {
  const text = normalizeForPii(raw)
  if (!text) return false

  if (text.includes("@") && new RegExp(EMAIL_TOKEN_RE.source, "u").test(text)) return true
  if (containsGvToken(text)) return true
  if (new RegExp(LABELED_ID_OR_STK_RE.source, "iu").test(text)) return true
  if (new RegExp(BRACKETED_VN_PHONE_TOKEN_RE.source, "iu").test(text)) return true
  if (new RegExp(GENERIC_INTL_PHONE_TOKEN_RE.source, "u").test(text)) return true
  if (new RegExp(GLUED_GENERIC_INTL_PHONE_TOKEN_RE.source, "u").test(text)) return true
  if (containsGluedTwoGroupAccount(text)) return true
  for (const match of text.matchAll(new RegExp(VN_PHONE_TOKEN_RE.source, "gu"))) {
    if (!isSafeDateOrRangeCluster(match[2] ?? "")) return true
  }
  for (const match of text.matchAll(new RegExp(GLUED_VN_PHONE_TOKEN_RE.source, "gu"))) {
    const body = match[2] ?? ""
    const digitStart = (match.index ?? 0) + (match[1] ?? "").length
    if (!isSafeDateOrRangeCluster(body) && !isLetterGluedCohortDateOrYearRange(text, digitStart, body)) {
      return true
    }
  }

  const safeStripped = stripSafeNumbers(text)
  if (new RegExp(LONG_DIGIT_RUN_RE.source, "u").test(safeStripped)) return true
  const gluedLongRe = new RegExp(GLUED_LONG_DIGIT_RUN_RE.source, "gu")
  for (const match of safeStripped.matchAll(gluedLongRe)) {
    const digits = match[2] ?? ""
    const end = (match.index ?? 0) + match[0].length
    const after = safeStripped.slice(end, end + 24)
    if (!isExemptCurrencySuffix(after, digits)) return true
  }

  const groupedRe = new RegExp(GROUPED_SENSITIVE_DIGITS_RE.source, "gu")
  for (const match of safeStripped.matchAll(groupedRe)) {
    const candidate = match[2] ?? ""
    if (!candidate || isSafeDateOrRangeCluster(candidate)) continue
    if (countDigits(candidate) >= 9) return true
  }

  const gluedGroupedRe = new RegExp(GLUED_GROUPED_DIGITS_RE.source, "gu")
  for (const match of safeStripped.matchAll(gluedGroupedRe)) {
    const digitStart = (match.index ?? 0) + (match[1] ?? "").length
    const candidate = match[2] ?? ""
    if (
      !candidate ||
      isSafeDateOrRangeCluster(candidate) ||
      isExemptDottedVnd(candidate) ||
      isLetterGluedCohortGroupedPattern(safeStripped, digitStart, candidate)
    ) {
      continue
    }
    if (countDigits(candidate) >= 9) return true
  }

  return false
}

function scrubPiiTokens(raw: string, fallback: string, maxChars: number, replaceMode: "fallback" | "strip"): string {
  const normalized = normalizeForPii(raw)
  if (!normalized) return fallback

  if (replaceMode === "fallback" && containsAmbassadorCardPii(normalized)) {
    return fallback
  }

  let cleaned = normalized
  const hadPii = containsAmbassadorCardPii(normalized)

  if (hadPii) {
    cleaned = cleaned.replace(new RegExp(EMAIL_TOKEN_RE.source, "gu"), " ")
    cleaned = cleaned.replace(new RegExp(GV_DEMO_TOKEN_RE.source, "gi"), "$1 ")
    cleaned = cleaned.replace(new RegExp(GV_RECEIPT_TOKEN_RE.source, "gi"), "$1 ")
    cleaned = cleaned.replace(new RegExp(LABELED_ID_OR_STK_RE.source, "giu"), "$1 ")
    cleaned = cleaned.replace(new RegExp(BRACKETED_VN_PHONE_TOKEN_RE.source, "giu"), " ")
    cleaned = cleaned.replace(new RegExp(GENERIC_INTL_PHONE_TOKEN_RE.source, "gu"), "$1 ")
    cleaned = cleaned.replace(new RegExp(GLUED_GENERIC_INTL_PHONE_TOKEN_RE.source, "gu"), "$1 ")
    cleaned = cleaned.replace(new RegExp(VN_PHONE_TOKEN_RE.source, "gu"), (full, lead: string, body: string) =>
      isSafeDateOrRangeCluster(body) ? full : `${lead} `
    )
    const gluedPhoneSource = cleaned
    cleaned = gluedPhoneSource.replace(
      new RegExp(GLUED_VN_PHONE_TOKEN_RE.source, "gu"),
      (full, lead: string, body: string, offset: number) =>
        isSafeDateOrRangeCluster(body) ||
        isLetterGluedCohortDateOrYearRange(gluedPhoneSource, offset + lead.length, body)
          ? full
          : `${lead} `
    )

    // Strip two-group glued accounts before shielding currency so `VCB19034567 890.000đ`
    // is removed while safe words survive (`Ủng hộ trẻ em VCB19034567 890123`).
    cleaned = stripGluedTwoGroupAccounts(cleaned)

    // Shield dates, chronological year ranges, and dotted VND amounts before grouped digit scans
    // so cohort+amount/date titles (`K65 50.000.000 đ`, `K65 20/12/2026`, `1.000.000.000 đồng`) stay intact.
    const safeShield = shieldSafeNumbers(cleaned)
    cleaned = safeShield.text

    // Remove unlabeled sensitive grouped digit clusters (preserving dates and dot-formatted VND).
    cleaned = cleaned.replace(
      new RegExp(GROUPED_SENSITIVE_DIGITS_RE.source, "gu"),
      (full, lead: string, body: string) => {
        if (isSafeDateOrRangeCluster(body) || isExemptDottedVnd(body)) return full
        return countDigits(body) >= 9 ? `${lead} ` : full
      }
    )
    const gluedGroupedSource = cleaned
    cleaned = gluedGroupedSource.replace(
      new RegExp(GLUED_GROUPED_DIGITS_RE.source, "gu"),
      (full, lead: string, body: string, offset: number) => {
        if (
          isSafeDateOrRangeCluster(body) ||
          isExemptDottedVnd(body) ||
          isLetterGluedCohortGroupedPattern(gluedGroupedSource, offset + lead.length, body)
        ) {
          return full
        }
        return countDigits(body) >= 9 ? `${lead} ` : full
      }
    )

    cleaned = safeShield.restore(cleaned)

    // Remove raw 9+ digit runs unless explicitly followed by a VND unit (9-12 digits, non-zero leading).
    const scrubLongDigitRun = (full: string, lead: string, digits: string, offset: number) => {
      const after = cleaned.slice(offset + full.length, offset + full.length + 24)
      if (isExemptCurrencySuffix(after, digits)) {
        return full
      }
      return `${lead} `
    }
    cleaned = cleaned.replace(new RegExp(LONG_DIGIT_RUN_RE.source, "gu"), scrubLongDigitRun)
    cleaned = cleaned.replace(new RegExp(GLUED_LONG_DIGIT_RUN_RE.source, "gu"), scrubLongDigitRun)

    cleaned = cleaned.replace(new RegExp(DANGLING_LABEL_RE.source, "giu"), "$1 ")
    cleaned = cleaned.replace(/(?:^|\s)[/|•·]+(?=\s|$)/g, " ")
  }

  cleaned = cleaned
    .replace(/\s+([,.;:!?])/g, "$1")
    .replace(/([,.;:!?/])\s*([,.;:!?/])+/g, "$1")
    .replace(/\s+/g, " ")
    .replace(/^[\s.,;:!?\-/|]+|[\s.,;:!?\-/|]+$/g, "")
    .trim()

  if (!cleaned || containsAmbassadorCardPii(cleaned)) return fallback
  return truncateCodePoints(cleaned, maxChars)
}

/**
 * Sanitizes an origin strictly to `https://give.vn` (canonicalizing
 * `www.give.vn`) or a safe `https://<subdomain>.give.vn` without lookbehinds.
 */
export function sanitizeAmbassadorShareOrigin(origin?: string | null): string {
  if (typeof origin !== "string") return CANONICAL_ORIGIN
  const candidate = origin.trim()
  if (!candidate) return CANONICAL_ORIGIN
  try {
    const parsed = new URL(candidate)
    if (parsed.protocol !== "https:") return CANONICAL_ORIGIN
    if (parsed.username !== "" || parsed.password !== "" || parsed.port !== "") return CANONICAL_ORIGIN
    const host = parsed.hostname.toLowerCase()
    if (host === "www.give.vn" || !host.endsWith(GIVE_SUBDOMAIN_SUFFIX) || host.length > MAX_HOSTNAME_LENGTH) {
      return CANONICAL_ORIGIN
    }
    const sub = host.slice(0, -GIVE_SUBDOMAIN_SUFFIX.length)
    const labels = sub.split(".")
    if (!labels.every((label) => SUBDOMAIN_LABEL_RE.test(label) && !label.startsWith("xn--"))) {
      return CANONICAL_ORIGIN
    }
    if (sub.replace(/\D/g, "").length >= 8) return CANONICAL_ORIGIN
    if (containsGvToken(sub) || containsAmbassadorCardPii(`https://${host}`)) return CANONICAL_ORIGIN
    return `https://${host}`
  } catch {
    return CANONICAL_ORIGIN
  }
}

export function isValidAmbassadorCardSlug(slug: string | null | undefined): slug is string {
  return typeof slug === "string" && slug.length > 0 && slug.length <= 80 && SLUG_PATTERN.test(slug)
}

/**
 * Strict Zero-Custody QR Target Allowlist:
 * Returns `true` ONLY for `https://[safe-sub.]give.vn/chien-dich/[slug]?ref=<code>`
 * with zero extra query params, zero hash fragment (including bare `#`),
 * zero credentials, and zero port.
 */
export function isAllowedAmbassadorQrUrl(url: string): boolean {
  if (typeof url !== "string" || !url.trim() || url.includes("#")) return false
  try {
    const parsed = new URL(url)
    if (parsed.protocol !== "https:") return false
    if (parsed.username !== "" || parsed.password !== "" || parsed.port !== "") return false

    const host = parsed.hostname.toLowerCase()
    const allowedOrigin = host === "give.vn" ? CANONICAL_ORIGIN : sanitizeAmbassadorShareOrigin(parsed.origin)
    if (parsed.origin.toLowerCase() !== allowedOrigin) return false

    const prefix = "/chien-dich/"
    if (!parsed.pathname.startsWith(prefix)) return false
    const slug = parsed.pathname.slice(prefix.length)
    if (!isValidAmbassadorCardSlug(slug)) return false

    const keys = Array.from(parsed.searchParams.keys())
    if (keys.length !== 1 || keys[0] !== "ref") return false
    const ref = parsed.searchParams.get("ref")
    if (!ref || sanitizeAmbassadorRef(ref) !== ref) return false

    return true
  } catch {
    return false
  }
}

function safeNonNegativeInt(value: unknown): number {
  const num = typeof value === "number" ? value : Number(value ?? 0)
  if (!Number.isFinite(num) || num <= 0) return 0
  return Math.min(Math.trunc(num), Number.MAX_SAFE_INTEGER)
}

/** Builds a clean, safe ASCII PNG download filename with zero U+2014 or path traversal. */
export function buildAmbassadorShareCardFilename(slug: string, refCode: string): string {
  const safeSlug =
    slug
      .toLowerCase()
      .replace(/[^a-z0-9-]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 48) || "chien-dich"
  const safeRef =
    refCode
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "")
      .slice(0, 12) || "link"
  return `give-dai-su-${safeSlug}-${safeRef}.png`
}

/**
 * Builds ready-to-paste Zalo and Facebook captions using strictly
 * `displayName`, `campaignTitle`, `matchedCount`, `matchedTotalVnd`, and
 * the allowlisted `?ref=` campaign URL (zero PII, zero `GV...`, zero U+2014).
 *
 * Explicitly differentiates `give` (direct transfer to campaign account) vs
 * `back` (pledge now; transfer only when 100% goal is reached).
 */
export function buildAmbassadorStoryCardCaptions(input: {
  displayName: string
  campaignTitle: string
  campaignType: CampaignType
  isLive: boolean
  matchedCount: number
  matchedTotalVnd: number
  targetUrl: string
}): AmbassadorShareCardCaptions {
  const isBack = input.campaignType === "back"
  const noun = isBack ? "dự án" : "chiến dịch"
  const hasImpact = input.matchedCount > 0 && input.matchedTotalVnd > 0
  const countText = COUNT_FMT.format(input.matchedCount)
  const totalText = formatVnd(input.matchedTotalVnd)

  if (input.isLive) {
    const impactLine = hasImpact
      ? `Qua liên kết của mình đã có ${countText} lượt ${isBack ? "đồng hành" : "ủng hộ"} đối soát (${totalText}).`
      : `Mỗi lượt ${isBack ? "đồng hành" : "ủng hộ"} hoặc chia sẻ đều giúp mục tiêu sớm về đích.`

    const moneyLine = isBack
      ? "Người đồng hành chỉ cần đặt cam kết trước; chỉ chuyển tiền thẳng vào tài khoản riêng của dự án khi đạt 100% mục tiêu. Give không giữ tiền, 0% phí nền tảng."
      : "Tiền ủng hộ đi thẳng vào tài khoản nhận của chiến dịch và có sao kê công khai. Give không giữ tiền, 0% phí nền tảng."

    const zaloMoneyLine = isBack
      ? "Đặt cam kết trước, chỉ chuyển tiền khi đạt 100% mục tiêu trên Give.vn:"
      : "Tiền đi thẳng tới tài khoản nhận, sao kê công khai trên Give.vn:"

    const facebook = [
      `Mình (${input.displayName}) đang kêu gọi bạn bè cùng lan tỏa ${noun} "${input.campaignTitle}" trên Give.vn.`,
      impactLine,
      moneyLine,
      `Xem chi tiết & ${isBack ? "đồng hành" : "chung tay"} tại: ${input.targetUrl}`,
    ].join("\n\n")

    const zaloImpact = hasImpact ? ` Đã có ${countText} lượt đối soát (${totalText}).` : ""
    const zalo = stripInvisibleAndEmDash(
      `${input.displayName} mời mọi người cùng lan tỏa ${noun} "${input.campaignTitle}".${zaloImpact} ${zaloMoneyLine} ${input.targetUrl}`
    )

    return { facebook, zalo }
  }

  const endedImpact = hasImpact
    ? `Cùng nhau, liên kết của mình đã lan tỏa ${countText} lượt đối soát (${totalText}).`
    : `Cảm ơn mọi người đã quan tâm và sẻ chia cùng ${noun}.`

  const facebook = [
    `Cảm ơn mọi người đã cùng mình (${input.displayName}) đồng hành lan tỏa ${noun} "${input.campaignTitle}" trên Give.vn.`,
    endedImpact,
    `Xem tổng hợp & sao kê công khai tại: ${input.targetUrl}`,
  ].join("\n\n")

  const zalo = stripInvisibleAndEmDash(
    `Cảm ơn mọi người đã cùng ${input.displayName} lan tỏa ${noun} "${input.campaignTitle}".${hasImpact ? ` Đã lan tỏa ${countText} lượt đối soát (${totalText}).` : ""} Xem sao kê công khai: ${input.targetUrl}`
  )

  return { facebook, zalo }
}

/**
 * Builds the deterministic view-model for an Ambassador Personal QR &
 * 1080x1080 PNG Story Card. Returns `null` for non-public campaigns, invalid
 * slugs, or malformed `?ref=` codes (fail-closed zero-custody gate).
 */
export function buildAmbassadorShareCardModel(
  input: AmbassadorShareCardInput | null | undefined
): AmbassadorShareCardModel | null {
  if (!input) return null
  if (!isPublicStatus(input.campaign_status)) return null

  const slug = typeof input.campaign_slug === "string" ? input.campaign_slug.trim().toLowerCase() : ""
  if (!isValidAmbassadorCardSlug(slug)) return null

  const refCode = sanitizeAmbassadorRef(input.ref_code)
  if (!refCode) return null

  const safeOrigin = sanitizeAmbassadorShareOrigin(input.origin)
  const targetPath = `/chien-dich/${encodeURIComponent(slug)}?ref=${encodeURIComponent(refCode)}`
  const targetUrl = `${safeOrigin}${targetPath}`

  if (!isAllowedAmbassadorQrUrl(targetUrl)) return null

  const campaignType: CampaignType = input.campaign_type === "back" ? "back" : "give"
  const isLive = input.campaign_status === "live"
  const displayName = scrubPiiTokens(
    input.display_name,
    AMBASSADOR_SHARE_CARD_FALLBACK_NAME,
    MAX_DISPLAY_NAME_CHARS,
    "fallback"
  )
  const campaignTitle = scrubPiiTokens(
    input.campaign_title,
    AMBASSADOR_SHARE_CARD_FALLBACK_TITLE,
    MAX_CAMPAIGN_TITLE_CHARS,
    "strip"
  )

  const matchedCount = safeNonNegativeInt(input.matched_count)
  const matchedTotalVnd = safeNonNegativeInt(input.matched_total_vnd)
  const hasMatchedImpact = matchedCount > 0 && matchedTotalVnd > 0
  const matchedCountText = `${COUNT_FMT.format(matchedCount)} lượt`
  const matchedTotalText = formatVnd(matchedTotalVnd)
  const shortUrl = `${new URL(safeOrigin).host}/chien-dich/${slug}`
  const filename = buildAmbassadorShareCardFilename(slug, refCode)

  const captions = buildAmbassadorStoryCardCaptions({
    displayName,
    campaignTitle,
    campaignType,
    isLive,
    matchedCount,
    matchedTotalVnd,
    targetUrl,
  })

  return {
    slug,
    refCode,
    campaignType,
    campaignTypeLabel: TYPE_LABELS[campaignType],
    campaignStatus: input.campaign_status,
    isLive,
    displayName,
    campaignTitle,
    matchedCount,
    matchedTotalVnd,
    matchedCountText,
    matchedTotalText,
    hasMatchedImpact,
    targetPath,
    targetUrl,
    shortUrl,
    filename,
    eyebrow: AMBASSADOR_SHARE_CARD_EYEBROW,
    heroCaption: isLive ? "Lời kêu gọi đồng hành từ" : "Cảm ơn đã đồng hành lan tỏa cùng",
    statusPill: isLive ? "Đang gây quỹ · Sao kê công khai" : "Đã kết thúc · Xem sao kê công khai",
    footerLine: AMBASSADOR_SHARE_CARD_FOOTER_LINE,
    disclaimer: AMBASSADOR_SHARE_CARD_DISCLAIMER,
    qrMatrix: encodeQrMatrix(targetUrl),
    captions,
  }
}

function fillRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number,
  fill: string,
  stroke?: string,
  lineWidth = 2
) {
  const r = Math.max(0, Math.min(radius, width / 2, height / 2))
  ctx.beginPath()
  ctx.moveTo(x + r, y)
  ctx.lineTo(x + width - r, y)
  ctx.quadraticCurveTo(x + width, y, x + width, y + r)
  ctx.lineTo(x + width, y + height - r)
  ctx.quadraticCurveTo(x + width, y + height, x + width - r, y + height)
  ctx.lineTo(x + r, y + height)
  ctx.quadraticCurveTo(x, y + height, x, y + height - r)
  ctx.lineTo(x, y + r)
  ctx.quadraticCurveTo(x, y, x + r, y)
  ctx.closePath()
  ctx.fillStyle = fill
  ctx.fill()
  if (stroke) {
    ctx.strokeStyle = stroke
    ctx.lineWidth = lineWidth
    ctx.stroke()
  }
}

function drawPill(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  bg: string,
  fg: string,
  sansFont: string,
  fontSize = 22
): number {
  ctx.font = `700 ${fontSize}px ${sansFont}`
  const padX = 20
  const height = 46
  const width = Math.ceil(ctx.measureText(text).width + padX * 2)
  fillRoundedRect(ctx, x, y, width, height, 8, bg)
  ctx.fillStyle = fg
  ctx.textAlign = "left"
  ctx.textBaseline = "middle"
  ctx.fillText(text, x + padX, y + height / 2 + 1)
  return width
}

function drawGiveMark(ctx: CanvasRenderingContext2D, rightEdge: number, y: number, sansFont: string) {
  ctx.font = `700 32px ${sansFont}`
  const labelWidth = ctx.measureText("Give").width
  const markSize = 42
  const gap = 12
  const startX = rightEdge - (markSize + gap + labelWidth)

  fillRoundedRect(ctx, startX, y, markSize, markSize, 8, CARD_COLORS.primary)
  ctx.fillStyle = "#FFFFFF"
  ctx.font = `700 26px ${sansFont}`
  ctx.textAlign = "center"
  ctx.textBaseline = "middle"
  ctx.fillText("G", startX + markSize / 2, y + markSize / 2 + 1)

  ctx.textAlign = "left"
  ctx.fillStyle = CARD_COLORS.text
  ctx.font = `700 32px ${sansFont}`
  ctx.fillText("Give", startX + markSize + gap, y + markSize / 2 + 1)
}

/**
 * Renders the crisp 1080x1080 Ambassador Story Card & Personal QR onto `canvas`
 * using browser Canvas 2D (0 network requests, 0 VND AI spend).
 * Returns `false` if the 2D canvas context is unavailable.
 */
export function renderAmbassadorShareCardCanvas(canvas: HTMLCanvasElement, model: AmbassadorShareCardModel): boolean {
  const size = AMBASSADOR_SHARE_CARD_SIZE
  canvas.width = size
  canvas.height = size
  const ctx = canvas.getContext("2d")
  if (!ctx) return false

  const sansFont = resolveCanvasSansFont()
  const isGive = model.campaignType === "give"
  const themeColor = isGive ? CARD_COLORS.primary : CARD_COLORS.accent
  const themeSoft = isGive ? CARD_COLORS.primarySoft : CARD_COLORS.accentSoft
  const padX = 68
  const contentW = size - padX * 2

  // Background + top semantic bar
  ctx.fillStyle = CARD_COLORS.bg
  ctx.fillRect(0, 0, size, size)
  ctx.fillStyle = themeColor
  ctx.fillRect(0, 0, size, 16)

  // Header row: eyebrow pill + campaign type pill + Give mark
  const headerY = 54
  const eyebrowW = drawPill(ctx, model.eyebrow, padX, headerY, themeSoft, themeColor, sansFont, 21)
  drawPill(
    ctx,
    model.campaignTypeLabel,
    padX + eyebrowW + 14,
    headerY,
    CARD_COLORS.surface,
    CARD_COLORS.muted,
    sansFont,
    21
  )
  drawGiveMark(ctx, size - padX, headerY + 2, sansFont)

  // Ambassador hero banner
  const heroY = 128
  const heroH = 166
  fillRoundedRect(ctx, padX, heroY, contentW, heroH, 12, themeSoft)

  ctx.textAlign = "left"
  ctx.textBaseline = "top"
  ctx.font = `500 24px ${sansFont}`
  ctx.fillStyle = CARD_COLORS.muted
  ctx.fillText(model.heroCaption, padX + 36, heroY + 28)

  ctx.font = `700 44px ${sansFont}`
  ctx.fillStyle = CARD_COLORS.text
  const nameLine = wrapCanvasLines(ctx, model.displayName, contentW - 72, 1)[0] ?? model.displayName
  ctx.fillText(nameLine, padX + 36, heroY + 64)

  ctx.font = `600 21px ${sansFont}`
  ctx.fillStyle = themeColor
  ctx.fillText(model.statusPill, padX + 36, heroY + 122)

  // Campaign title block
  let titleY = 322
  ctx.font = `500 22px ${sansFont}`
  ctx.fillStyle = CARD_COLORS.muted
  ctx.fillText(isGive ? "Chiến dịch" : "Dự án", padX, titleY)
  titleY += 32

  ctx.font = `700 38px ${sansFont}`
  ctx.fillStyle = CARD_COLORS.text
  const titleLines = wrapCanvasLines(ctx, model.campaignTitle, contentW, 2)
  for (const line of titleLines) {
    ctx.fillText(line, padX, titleY)
    titleY += 50
  }

  // Main split area: Impact + Trust (left) | Personal Campaign QR (right)
  const bodyY = Math.max(titleY + 20, 480)
  const bodyH = 434
  const gap = 28
  const leftW = 508
  const rightW = contentW - leftW - gap
  const rightX = padX + leftW + gap

  // Left card: verified matched impact (or honest rallying prompt) + non-custody points
  fillRoundedRect(ctx, padX, bodyY, leftW, bodyH, 12, CARD_COLORS.surface, CARD_COLORS.border, 2)
  const lx = padX + 32
  const lw = leftW - 64

  if (model.hasMatchedImpact) {
    ctx.textAlign = "left"
    ctx.textBaseline = "top"
    ctx.font = `500 22px ${sansFont}`
    ctx.fillStyle = CARD_COLORS.muted
    ctx.fillText("Tổng đã lan tỏa (đối soát)", lx, bodyY + 34)

    ctx.font = `700 46px ${sansFont}`
    ctx.fillStyle = CARD_COLORS.primary
    ctx.fillText(model.matchedTotalText, lx, bodyY + 68, lw)

    ctx.font = `500 22px ${sansFont}`
    ctx.fillStyle = CARD_COLORS.muted
    ctx.fillText(isGive ? "Lượt ủng hộ đã đối soát" : "Lượt đồng hành đã đối soát", lx, bodyY + 138)

    ctx.font = `700 34px ${sansFont}`
    ctx.fillStyle = CARD_COLORS.text
    ctx.fillText(model.matchedCountText, lx, bodyY + 170, lw)
  } else {
    ctx.textAlign = "left"
    ctx.textBaseline = "top"
    ctx.font = `700 34px ${sansFont}`
    ctx.fillStyle = CARD_COLORS.text
    const rallyLines = wrapCanvasLines(
      ctx,
      model.isLive
        ? `Mỗi lượt chia sẻ đều đưa ${isGive ? "chiến dịch" : "dự án"} gần hơn tới mục tiêu.`
        : "Cảm ơn bạn đã chung tay lan tỏa minh bạch.",
      lw,
      3
    )
    let ry = bodyY + 36
    for (const line of rallyLines) {
      ctx.fillText(line, lx, ry)
      ry += 44
    }
    ctx.font = `500 21px ${sansFont}`
    ctx.fillStyle = CARD_COLORS.primary
    ctx.fillText(model.isLive ? "Quét mã QR để xem & ủng hộ" : "Quét mã QR để xem sao kê", lx, bodyY + 180)
  }

  // Divider inside left card
  const divY = bodyY + 236
  ctx.strokeStyle = CARD_COLORS.border
  ctx.lineWidth = 2
  ctx.beginPath()
  ctx.moveTo(lx, divY)
  ctx.lineTo(lx + lw, divY)
  ctx.stroke()

  // Trust bullets (zero-custody, give vs back payment model, and Decree 13)
  const bullets = [
    isGive ? "Tiền đi thẳng tới tài khoản chiến dịch" : "Chỉ chuyển tiền khi đạt 100% mục tiêu",
    "Sao kê ngân hàng đối chiếu công khai",
    "Không lộ thông tin người ủng hộ",
  ]
  ctx.font = `500 21px ${sansFont}`
  let by = divY + 26
  for (const item of bullets) {
    ctx.fillStyle = CARD_COLORS.primary
    ctx.fillText("✓", lx, by)
    ctx.fillStyle = CARD_COLORS.text
    const line = wrapCanvasLines(ctx, item, lw - 32, 1)[0] ?? item
    ctx.fillText(line, lx + 28, by)
    by += 44
  }

  // Right card: personal campaign QR (strictly /chien-dich/[slug]?ref=<code>)
  fillRoundedRect(ctx, rightX, bodyY, rightW, bodyH, 12, CARD_COLORS.bg, CARD_COLORS.border, 2)
  const qrBoxSize = 304
  const qrX = Math.floor(rightX + (rightW - qrBoxSize) / 2)
  const qrY = bodyY + 28

  fillRoundedRect(ctx, qrX - 8, qrY - 8, qrBoxSize + 16, qrBoxSize + 16, 8, "#FFFFFF", CARD_COLORS.border, 2)
  drawQrMatrix(ctx, model.qrMatrix, qrX, qrY, qrBoxSize)

  ctx.textAlign = "center"
  ctx.textBaseline = "top"
  ctx.font = `700 23px ${sansFont}`
  ctx.fillStyle = CARD_COLORS.text
  ctx.fillText(model.isLive ? "Quét để xem & ủng hộ" : "Quét để xem sao kê", rightX + rightW / 2, qrY + qrBoxSize + 24)

  ctx.font = `500 18px ${sansFont}`
  ctx.fillStyle = CARD_COLORS.muted
  const shortLine = wrapCanvasLines(ctx, model.shortUrl, rightW - 36, 1)[0] ?? model.shortUrl
  ctx.fillText(shortLine, rightX + rightW / 2, qrY + qrBoxSize + 60)

  // Footer (2-line safe disclaimer so Decree 13 note never clips on fallback fonts)
  const footerY = 942
  ctx.strokeStyle = CARD_COLORS.border
  ctx.lineWidth = 2
  ctx.beginPath()
  ctx.moveTo(padX, footerY)
  ctx.lineTo(size - padX, footerY)
  ctx.stroke()

  ctx.textAlign = "center"
  ctx.textBaseline = "top"
  ctx.font = `600 22px ${sansFont}`
  ctx.fillStyle = CARD_COLORS.primary
  ctx.fillText(model.footerLine, size / 2, footerY + 20, contentW)

  ctx.font = `400 17px ${sansFont}`
  ctx.fillStyle = CARD_COLORS.muted
  const disclaimerLines = wrapCanvasLines(ctx, model.disclaimer, contentW, 2)
  disclaimerLines.forEach((line, index) => {
    ctx.fillText(line, size / 2, footerY + 56 + index * 24)
  })
  ctx.textAlign = "left"

  return true
}
