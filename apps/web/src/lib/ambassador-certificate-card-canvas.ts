import { drawQrMatrix, resolveCanvasSansFont, wrapCanvasLines } from "./canvas-cards"
import { formatVnd } from "./format"
import { containsGvCode, replaceGvCodes, sanitizeGiveShareOrigin } from "./give-share-origin"
import { detectTextPiiKinds, INVISIBLE_CHARS_RE, stripUnlabeledCurrencyAmounts } from "./pii-guard"
import { SLUG_PATTERN } from "./slug"
import { encodeQrMatrix, type QrMatrix } from "./viral-sharing"

/**
 * Pure view-model builder, strict public-URL QR allowlist, Decree 13 zero-PII
 * scrubber, and 100% browser-local HTML5 Canvas 2D renderer for the
 * Ambassador Impact Certificate 1080x1080 PNG card on
 * `/quan-ly/dai-su/chung-nhan` (Give v125D, DOS/Give#1660).
 *
 * Completely separate from `ambassador-share-card.ts` (which handles personal
 * per-campaign `?ref=` rallying cards).
 *
 * Strict invariants:
 * - Zero `server-only`, Node, Supabase, React, or AI SDK imports; zero network
 *   requests; 0 VND Vercel AI Gateway spend; zero cookies or browser storage.
 * - Zero Safari < 16.4 regex lookbehinds in this module or its runtime imports.
 * - Unlocks STRICTLY when `totalMatchedVnd > 0 && totalMatchedCount > 0`.
 * - Decree 13/2023/ND-CP zero-PII: zero donor names, zero `?ref=` parameters,
 *   zero `/quan-ly/*` URLs, zero `GV...` codes, zero phone/email/CCCD/STK.
 * - Strict public QR allowlist: encodes ONLY the top verified public campaign
 *   `https://[safe-sub.]give.vn/chien-dich/[slug]/sao-ke` with fallback to
 *   `https://[safe-sub.]give.vn/minh-bach` (zero query, hash, port, or punycode).
 * - `#1208` legal/tax neutrality: carries the exact non-tax-receipt and
 *   verified-ledger-only disclaimer.
 * - Zero U+2014 em-dashes in rendered text, comments, or filenames.
 */

export const AMBASSADOR_CERT_CARD_SIZE = 1080 as const
export const AMBASSADOR_CERT_CARD_EYEBROW = "CHỨNG NHẬN ĐẠI SỨ LAN TỎA"
export const AMBASSADOR_CERT_CARD_STATUS_PILL = "Đã đối soát sổ cái Give"
export const AMBASSADOR_CERT_CARD_FALLBACK_NAME = "Đại sứ lan tỏa Give"
export const AMBASSADOR_CERT_CARD_FALLBACK_CAMPAIGN_TITLE = "Chiến dịch minh bạch trên Give.vn"
export const AMBASSADOR_CERT_CARD_FILENAME = "give-chung-nhan-dai-su-lan-toa.png"
export const AMBASSADOR_CERT_CARD_FOOTER_LINE = "give.vn · 0% phí nền tảng · Give không giữ tiền"
export const AMBASSADOR_CERT_CARD_QR_EYEBROW = "MÃ QR ĐỐI CHIẾU (KHÔNG PHẢI VIETQR)"
export const AMBASSADOR_CERT_CARD_PRIVACY_NOTE =
  "Không chứa thông tin cá nhân người ủng hộ hay đường dẫn nội bộ (Nghị định 13/2023)."
export const AMBASSADOR_CERT_CARD_DISCLAIMER =
  "Chứng nhận ghi nhận đóng góp lan tỏa này chỉ tổng hợp các khoản ủng hộ đã được đối soát thực tế (đã trừ hoàn tiền) gắn với liên kết chia sẻ trên sổ cái minh bạch Give theo tinh thần công khai Nghị định 93/2021/NĐ-CP. Đây không phải hóa đơn tài chính, hóa đơn giá trị gia tăng (VAT), chứng từ khấu trừ thuế hay xác nhận chuyển tiền cá nhân của đại sứ. Give không giữ tiền và không công bố thông tin cá nhân người ủng hộ."

const STATEMENT_PATH_PREFIX = "/chien-dich/"
const STATEMENT_PATH_SUFFIX = "/sao-ke"
const TRANSPARENCY_PATH = "/minh-bach"
const MAX_HOLDER_NAME_CHARS = 52
const MAX_CAMPAIGN_TITLE_CHARS = 88
const MAX_META_CHARS = 44
const COUNT_FMT = new Intl.NumberFormat("vi-VN")

/** Em-dash / en-dash / horizontal bar normalized to plain ASCII hyphen. */
const DASH_NORMALIZE_RE = /[\u2012-\u2015]/g

/** Lookbehind-free check for `?ref=` (including percent-encoded) or `/quan-ly` tokens leaking into public card text. */
const INTERNAL_REF_OR_ADMIN_RE =
  /(?:(?:\?|%3f|&|%26)\s*ref\s*(?:=|%3d)|\(\s*(?:\?|%3f)\s*ref\s*(?:=|%3d)?\s*\)|\/quan-ly(?![a-z0-9-]))/i

/** Lookbehind-free check for spoofed positive tax/VAT claims in user-supplied text. */
const SPOOFED_TAX_CLAIM_RE =
  /khấu\s+trừ\s+thuế|khau\s+tru\s+thue|miễn\s+thuế|mien\s+thue|hoàn\s+thuế|hoan\s+thue|giảm\s+thuế|giam\s+thue|hóa\s+đơn\s+tài\s+chính|hoa\s+don\s+tai\s+chinh|hóa\s+đơn\s+đỏ|hoa\s+don\s+do|hóa\s+đơn\s+VAT|hoa\s+don\s+VAT|xuất\s+VAT|xuat\s+VAT|\bGTGT\b|chứng\s+từ\s+thuế|chung\s+tu\s+thue|TT\s*96|96\/2015|\bCIT\b|\bPIT\b|thuế\s+TNDN|thue\s+TNDN|thuế\s+TNCN|thue\s+TNCN/i

/** Combining marks immediately following a digit (lookbehind-free capture). */
const DIGIT_COMBINING_RE = /(\d)[\u0300-\u036f\u20e3]+/g

/** Glued letter-adjacent phone & account matchers (e.g. `Lan0912345678`, `VCB19034567890123`, `Lan0912 345 678`). */
const GLUED_VN_PHONE_TOKEN_RE =
  /(^|[^\d])((?:\+?84|0)(?:[35789]|2\d)(?:[\s._\-/\u2022\u00b7\p{Extended_Pictographic}\p{Emoji_Modifier}\u200d]{0,3}\d){8})(?!\d)/gu
const GLUED_GENERIC_INTL_PHONE_TOKEN_RE =
  /(^|[^\d])(\+\d{1,3}[\s._\-/\u2022\u00b7()]*(?:\(\d{1,4}\)[\s._\-/\u2022\u00b7()]*)?\d(?:[\s._\-/\u2022\u00b7()]?\d){6,13})(?!\d)/gu
const GLUED_GROUPED_DIGITS_RE =
  /(^|[^\d])(\d{2,6}(?:[\s._\-/\u2022\u00b7\p{Extended_Pictographic}\p{Emoji_Modifier}\u200d]+\d{2,6}){2,6})(?!\d)/gu
const GLUED_LONG_DIGIT_RUN_RE = /(^|[^\d])(\d{9,})(?!\d)/gu
const UNICODE_DASH_NORMALIZE_RE = /[\u2010-\u2015\u2212]/g
const DOTTED_VND_RANGE_RE =
  /[1-9]\d{0,2}(?:[.,]\d{3})+\s*-\s*[1-9]\d{0,2}(?:[.,]\d{3})+(?=[ \t]{0,8}(?:₫|(?:đồng(?!\s+hành(?=$|[^\p{L}\d]))|vn[dđ]|đ)(?=$|[^\p{L}\d])))/giu
const DOTTED_VND_AMOUNT_RE = /[1-9]\d{0,2}(?:[.,]\d{3})+(?![\d.,])/g
const CURRENCY_SUFFIX_AFTER_RE = /^[ \t]{0,8}(?:₫|(?:đồng(?!\s+hành(?=$|[^\p{L}\d]))|vn[dđ]|đ)(?=$|[^\p{L}\d]))/iu
const SPACE_GROUPED_VND_RE =
  /[1-9]\d{0,2}(?:[ \t]+\d{3})+(?=[ \t]{0,8}(?:₫|(?:đồng(?!\s+hành(?=$|[^\p{L}\d]))|vn[dđ]|đ)(?=$|[^\p{L}\d])))/giu
const FULL_DATE_RANGE_RE =
  /(^|[^\p{L}\d])(\d{1,2}[/.-]\d{1,2}[/.-](?:\d{2}|(?:19|20)\d{2}))\s*-\s*(\d{1,2}[/.-]\d{1,2}[/.-](?:\d{2}|(?:19|20)\d{2}))(?![\p{L}\d]|[/.-]\d)/gu
const EVENT_DATE_RANGE_TOKEN_RE =
  /(^|[^\p{L}\d])(\d{1,2}\s*-\s*\d{1,2}[/.]\d{1,2}[/.](?:\d{2}|(?:19|20)\d{2})|\d{1,2}[/.]\d{1,2}\s*-\s*\d{1,2}[/.]\d{1,2}[/.](?:\d{2}|(?:19|20)\d{2}))(?![\p{L}\d]|[/.-]\d)/gu
const MONTH_YEAR_RANGE_RE =
  /(^|[^\p{L}\d])((?:0?[1-9]|1[0-2])[/.-](?:19|20)\d{2})\s*-\s*((?:0?[1-9]|1[0-2])[/.-](?:19|20)\d{2})(?![\p{L}\d]|[/.-]\d)/gu
const MONTH_YEAR_BEFORE_CURRENCY_RE =
  /(^|[^\p{L}\d])((?:0?[1-9]|1[0-2])[/.-](?:19|20)\d{2})(?=(?:\s*-\s*|\s+)[1-9]\d{0,2}(?:[., ]\d{3})*[ \t]{0,8}(?:₫|(?:đồng(?!\s+hành(?=$|[^\p{L}\d]))|vn[dđ]|đ)(?=$|[^\p{L}\d])))/giu
const STANDALONE_MONTH_YEAR_RE = /(^|[^\p{L}\d])((?:0?[1-9]|1[0-2])\/(?:19|20)\d{2})(?![\p{L}\d]|[/.-]\d)/gu
const STANDALONE_YEAR_RANGE_RE = /(^|[^\p{L}\d])((?:19|20)\d{2})\s*-\s*((?:19|20)\d{2})(?![\p{L}\d]|[/.-]\d)/gu
const DATE_TOKEN_RE =
  /(^|[^\p{L}\d])(\d{1,2}[/.-]\d{1,2}[/.-](?:\d{2}|(?:19|20)\d{2})|(?:19|20)\d{2}[/.-]\d{1,2}[/.-]\d{1,2})(?![\p{L}\d]|[/.-]\d)/gu

/** Strict DESIGN.md light semantic palette aligned with `canvas-cards.ts`. */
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

/**
 * Strictly Decree 13-safe input accepted by `buildAmbassadorCertificateCardModel`.
 * Donor names, emails, phones, CCCDs, bank account numbers, `ref_code`, and
 * `GV...` codes have no fields here.
 */
export interface AmbassadorCertificateCardInput {
  readonly holderDisplayName: string
  readonly totalMatchedVnd: number
  readonly totalMatchedCount: number
  readonly verifiedCampaignCount: number
  readonly giveMatchedVnd: number
  readonly giveMatchedCount: number
  readonly backMatchedVnd: number
  readonly backMatchedCount: number
  readonly generatedAtText: string
  readonly earliestLinkAtText?: string | null
  /** Top verified public campaign title (rendered only when statement path is valid). */
  readonly topCampaignTitle?: string | null
  /** Top verified public campaign statement path (`/chien-dich/<slug>/sao-ke`). */
  readonly topCampaignStatementPath?: string | null
  readonly origin?: string | null
}

export type AmbassadorCertQrKind = "campaign_statement" | "platform_transparency"

export interface SafeAmbassadorCertQrTarget {
  readonly kind: AmbassadorCertQrKind
  readonly url: string
  readonly shortUrl: string
  readonly slug: string | null
}

export interface AmbassadorCertificateCardModel {
  readonly width: typeof AMBASSADOR_CERT_CARD_SIZE
  readonly height: typeof AMBASSADOR_CERT_CARD_SIZE
  readonly eyebrow: string
  readonly statusPill: string
  readonly holderDisplayName: string
  readonly totalMatchedVnd: number
  readonly totalMatchedCount: number
  readonly verifiedCampaignCount: number
  readonly totalMatchedVndText: string
  readonly totalMatchedCountText: string
  readonly verifiedCampaignCountText: string
  readonly giveMatchedVnd: number
  readonly giveMatchedCount: number
  readonly giveMatchedVndText: string
  readonly giveMatchedCountText: string
  readonly backMatchedVnd: number
  readonly backMatchedCount: number
  readonly backMatchedVndText: string
  readonly backMatchedCountText: string
  readonly giveBarPercent: number
  readonly backBarPercent: number
  readonly generatedAtText: string | null
  readonly earliestLinkAtText: string | null
  readonly topCampaignTitle: string | null
  readonly qrTarget: SafeAmbassadorCertQrTarget
  readonly qrMatrix: QrMatrix
  readonly qrTitle: string
  readonly qrEyebrow: string
  readonly privacyNote: string
  readonly disclaimer: string
  readonly footerLine: string
  readonly filename: string
}

function normalizeText(raw: string): string {
  return raw
    .replace(INVISIBLE_CHARS_RE, "")
    .normalize("NFKC")
    .normalize("NFC")
    .replace(DASH_NORMALIZE_RE, "-")
    .replace(/\s+/g, " ")
    .trim()
}

function truncateCodePoints(text: string, maxChars: number): string {
  const chars = Array.from(text)
  if (chars.length <= maxChars) return text
  return `${chars
    .slice(0, Math.max(1, maxChars - 1))
    .join("")
    .trimEnd()}…`
}

function safeNonNegativeInt(value: unknown): number {
  const num = typeof value === "number" ? value : Number(value ?? 0)
  if (!Number.isFinite(num) || num <= 0) return 0
  return Math.min(Math.trunc(num), Number.MAX_SAFE_INTEGER)
}

function formatCleanVnd(amount: number): string {
  return formatVnd(amount).replace(/\u00a0/g, " ")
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
  const sameMonthRange = /^(\d{1,2})-(\d{1,2})([/.])(\d{1,2})\3(\d{2}|(?:19|20)\d{2})$/.exec(compact)
  if (sameMonthRange) {
    const startDay = Number(sameMonthRange[1])
    const endDay = Number(sameMonthRange[2])
    const month = Number(sameMonthRange[4])
    const yearRaw = sameMonthRange[5]!
    const year = yearRaw.length === 2 ? 2000 + Number(yearRaw) : Number(yearRaw)
    return startDay <= endDay && isValidCalendarDate(year, month, startDay) && isValidCalendarDate(year, month, endDay)
  }
  const crossMonthRange = /^(\d{1,2})([/.])(\d{1,2})-(\d{1,2})\2(\d{1,2})\2(\d{2}|(?:19|20)\d{2})$/.exec(compact)
  if (crossMonthRange) {
    const startDay = Number(crossMonthRange[1])
    const startMonth = Number(crossMonthRange[3])
    const endDay = Number(crossMonthRange[4])
    const endMonth = Number(crossMonthRange[5])
    const yearRaw = crossMonthRange[6]!
    const endYear = yearRaw.length === 2 ? 2000 + Number(yearRaw) : Number(yearRaw)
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
  const cohortYear = /^\d{1,2}(?:\s*-\s*|\s+)((?:19|20)\d{2})\s*-\s*((?:19|20)\d{2})$/.exec(body)
  if (cohortYear && Number(cohortYear[1]) <= Number(cohortYear[2])) return true
  if (/^(?:0?[1-9]|1[0-2])[/.-](?:19|20)\d{2}\s+\d{1,5}$/.test(body)) return true
  const cohortDate = /^\d{1,2}(?:\s*-\s*|\s+)([\s\S]+)$/.exec(body)
  if (cohortDate && isSafeDateOrRangeCluster(cohortDate[1].trim())) return true
  return false
}

function parseCalendarDateMs(raw: string): number | null {
  const compact = raw.replace(/\s+/g, "")
  const dmy = /^(\d{1,2})([/.-])(\d{1,2})\2(\d{2}|(?:19|20)\d{2})$/.exec(compact)
  if (dmy) {
    const day = Number(dmy[1])
    const month = Number(dmy[3])
    const yearRaw = dmy[4]
    const year = yearRaw.length === 2 ? 2000 + Number(yearRaw) : Number(yearRaw)
    return isValidCalendarDate(year, month, day) ? Date.UTC(year, month - 1, day) : null
  }
  const ymd = /^((?:19|20)\d{2})([/.-])(\d{1,2})\2(\d{1,2})$/.exec(compact)
  if (ymd) {
    const year = Number(ymd[1])
    const month = Number(ymd[3])
    const day = Number(ymd[4])
    return isValidCalendarDate(year, month, day) ? Date.UTC(year, month - 1, day) : null
  }
  return null
}

function parseMonthYearIndex(raw: string): number | null {
  const match = /^(0?[1-9]|1[0-2])[/.-]((?:19|20)\d{2})$/.exec(raw.trim())
  if (!match) return null
  return Number(match[2]) * 12 + Number(match[1])
}

function hasDigitSepBefore(text: string, tokenStart: number): boolean {
  return tokenStart >= 2 && /\d[/.-]$/.test(text.slice(tokenStart - 2, tokenStart))
}

function hasSafeAmountBefore(source: string, offset: number): boolean {
  if (offset === 0) return true
  const prev = source[offset - 1]!
  if (prev === "-") {
    return offset === 1 || !/\d/.test(source[offset - 2]!)
  }
  return !/[\p{L}\d/.]/u.test(prev)
}

function stripSafeDatesForGluedScan(text: string): string {
  // 1. Strip strictly-bounded valid full date ranges (`05/10/2026 - 31/12/2026`).
  let out = text
  const fullRangeSource = out
  out = fullRangeSource.replace(
    new RegExp(FULL_DATE_RANGE_RE.source, "gu"),
    (full, lead: string, d1: string, d2: string, offset: number) => {
      if (hasDigitSepBefore(fullRangeSource, offset + lead.length)) return full
      const ms1 = parseCalendarDateMs(d1)
      const ms2 = parseCalendarDateMs(d2)
      return ms1 !== null && ms2 !== null && ms1 <= ms2 ? `${lead} ` : full
    }
  )
  // 2. Strip strictly-bounded short event date ranges (`15-20/11/2026`, `01/05-30/06/2026`, `28/12-03/01/2027`).
  const eventRangeSource = out
  out = eventRangeSource.replace(
    new RegExp(EVENT_DATE_RANGE_TOKEN_RE.source, "gu"),
    (full, lead: string, body: string, offset: number) => {
      if (hasDigitSepBefore(eventRangeSource, offset + lead.length)) return full
      return isSafeDateOrRangeCluster(body) ? `${lead} ` : full
    }
  )
  // 3. Strip strictly-bounded valid month-year ranges (`09/2026 - 05/2027`).
  const monthRangeSource = out
  out = monthRangeSource.replace(
    new RegExp(MONTH_YEAR_RANGE_RE.source, "gu"),
    (full, lead: string, m1: string, m2: string, offset: number) => {
      if (hasDigitSepBefore(monthRangeSource, offset + lead.length)) return full
      const idx1 = parseMonthYearIndex(m1)
      const idx2 = parseMonthYearIndex(m2)
      return idx1 !== null && idx2 !== null && idx1 <= idx2 ? `${lead} ` : full
    }
  )
  // 4. Strip strictly-bounded single valid calendar dates (`25/11/2026`, `2026-12-31`).
  const dateSource = out
  out = dateSource.replace(
    new RegExp(DATE_TOKEN_RE.source, "gu"),
    (full, lead: string, body: string, offset: number) => {
      if (hasDigitSepBefore(dateSource, offset + lead.length)) return full
      return parseCalendarDateMs(body) !== null ? `${lead} ` : full
    }
  )
  // 5. Strip `MM/YYYY` only when directly followed by a currency-suffixed VND amount (`05/2026 5.000.000đ`).
  const monthCurrencySource = out
  out = monthCurrencySource.replace(
    new RegExp(MONTH_YEAR_BEFORE_CURRENCY_RE.source, "giu"),
    (full, lead: string, _body: string, offset: number) =>
      hasDigitSepBefore(monthCurrencySource, offset + lead.length) ? full : `${lead} `
  )
  return out
}

function stripSafeAmountsForGluedScan(text: string): string {
  // 1. Reuse pii-guard's >=100M unlabeled currency stripper (keeps 0.../84... phones & 13+ digit accounts).
  let out = stripUnlabeledCurrencyAmounts(text)
  // 2. Strip tight dotted VND ranges with a trailing currency suffix (e.g. `100.000.000-200.000.000đ`).
  const vndRangeSource = out
  out = vndRangeSource.replace(new RegExp(DOTTED_VND_RANGE_RE.source, "giu"), (full, offset: number) =>
    hasSafeAmountBefore(vndRangeSource, offset) ? " " : full
  )
  // 3. Strip standalone formatted VND amounts (e.g. `150.000.000 đ`, `100.000.000đ-200.000.000đ`),
  //    keeping mixed-separator accounts like `VCB1903 456.789.012` intact when no currency suffix follows.
  const vndSource = out
  out = vndSource.replace(new RegExp(DOTTED_VND_AMOUNT_RE.source, "g"), (full, offset: number) => {
    if (!hasSafeAmountBefore(vndSource, offset)) return full
    const hasCurrencySuffix = CURRENCY_SUFFIX_AFTER_RE.test(vndSource.slice(offset + full.length))
    if (!hasCurrencySuffix) {
      const before = vndSource.slice(Math.max(0, offset - 8), offset)
      if (/\d{3,}[\s._\-/\u2022\u00b7]+$/.test(before)) return full
    }
    return " "
  })
  // 4. Strip space-grouped VND amounts with an explicit currency suffix (e.g. `150 000 000 đ`).
  const spaceVndSource = out
  out = spaceVndSource.replace(new RegExp(SPACE_GROUPED_VND_RE.source, "giu"), (full, offset: number) =>
    hasSafeAmountBefore(spaceVndSource, offset) ? " " : full
  )
  return out
}

function stripStandaloneYearRanges(text: string): string {
  // Preserve `Khối 12 2025-2026` / `Khóa 65 2025-2026` and `Trung thu 09/2026 - 500 suất quà`
  // while keeping split account runs like `1903 2025-2026` and `1903 05/2026 1234` caught.
  let out = text.replace(
    new RegExp(STANDALONE_YEAR_RANGE_RE.source, "gu"),
    (full, lead: string, y1: string, y2: string, offset: number) => {
      if (Number(y1) > Number(y2)) return full
      const tokenStart = offset + lead.length
      if (hasDigitSepBefore(text, tokenStart)) return full
      const before = text.slice(Math.max(0, tokenStart - 8), tokenStart)
      if (/\d{3,}[\s._\-/\u2022\u00b7]+$/.test(before)) return full
      return `${lead} `
    }
  )
  const monthSource = out
  out = monthSource.replace(
    new RegExp(STANDALONE_MONTH_YEAR_RE.source, "gu"),
    (full, lead: string, _body: string, offset: number) => {
      const tokenStart = offset + lead.length
      if (hasDigitSepBefore(monthSource, tokenStart)) return full
      const before = monthSource.slice(Math.max(0, tokenStart - 8), tokenStart)
      if (/\d{3,}[\s._\-/\u2022\u00b7]+$/.test(before)) return full
      return `${lead} `
    }
  )
  return out
}

function isSafeMonthYearCountPhoneCandidate(text: string, digitStart: number, body: string): boolean {
  const validBoundary =
    digitStart === 0 || !/[\p{L}\d]/u.test(text[digitStart - 1]!) || hasCohortWordBefore(text, digitStart)
  if (!validBoundary) return false
  return /^(?:0[1-9]|1[0-2])\/(?:19|20)\d{2}(?:\s*-\s*|\s+)[1-9](?:\d{3}|\.\d{3})$/.test(body)
}

function containsGluedPhoneOrAccount(raw: string): boolean {
  const normalized = raw.replace(DIGIT_COMBINING_RE, "$1").replace(UNICODE_DASH_NORMALIZE_RE, "-")
  if (new RegExp(GLUED_GENERIC_INTL_PHONE_TOKEN_RE.source, "u").test(normalized)) return true
  const dateStripped = stripSafeDatesForGluedScan(normalized)
  // Run phone scan BEFORE stripping dotted VND amounts so `Lan0912 345.678` is caught.
  for (const match of dateStripped.matchAll(new RegExp(GLUED_VN_PHONE_TOKEN_RE.source, "gu"))) {
    const digitStart = (match.index ?? 0) + (match[1] ?? "").length
    const body = match[2] ?? ""
    if (
      !isLetterGluedCohortDateOrYearRange(dateStripped, digitStart, body) &&
      !isSafeMonthYearCountPhoneCandidate(dateStripped, digitStart, body)
    ) {
      return true
    }
  }
  const safeText = stripSafeAmountsForGluedScan(dateStripped)
  if (new RegExp(GLUED_LONG_DIGIT_RUN_RE.source, "u").test(safeText)) return true
  const groupedScanText = stripStandaloneYearRanges(safeText)
  for (const match of groupedScanText.matchAll(new RegExp(GLUED_GROUPED_DIGITS_RE.source, "gu"))) {
    const digitStart = (match.index ?? 0) + (match[1] ?? "").length
    const candidate = match[2] ?? ""
    if (!candidate || isLetterGluedCohortGroupedPattern(groupedScanText, digitStart, candidate)) continue
    if (countDigits(candidate) >= 9) return true
  }
  return false
}

function isSafeDisplayText(text: string): boolean {
  if (!text || text.includes("\u2014")) return false
  if (containsGvCode(text)) return false
  if (INTERNAL_REF_OR_ADMIN_RE.test(text)) return false
  if (detectTextPiiKinds(text).length > 0) return false
  if (containsGluedPhoneOrAccount(text)) return false
  if (SPOOFED_TAX_CLAIM_RE.test(text)) return false
  return true
}

function scrubHolderName(raw: string | null | undefined): string {
  if (typeof raw !== "string") return AMBASSADOR_CERT_CARD_FALLBACK_NAME
  const cleaned = normalizeText(raw)
  if (!cleaned || !isSafeDisplayText(cleaned)) return AMBASSADOR_CERT_CARD_FALLBACK_NAME
  return truncateCodePoints(cleaned, MAX_HOLDER_NAME_CHARS)
}

function scrubCampaignTitle(raw: string | null | undefined): string {
  if (typeof raw !== "string") return AMBASSADOR_CERT_CARD_FALLBACK_CAMPAIGN_TITLE
  const cleaned = replaceGvCodes(normalizeText(raw), "")
    .replace(/\s+/g, " ")
    .replace(/^[\s.,;:!?\-/|]+|[\s.,;:!?\-/|]+$/g, "")
    .trim()
  if (!cleaned || !isSafeDisplayText(cleaned)) return AMBASSADOR_CERT_CARD_FALLBACK_CAMPAIGN_TITLE
  return truncateCodePoints(cleaned, MAX_CAMPAIGN_TITLE_CHARS)
}

function scrubMetadataText(raw: string | null | undefined): string | null {
  if (typeof raw !== "string") return null
  const cleaned = normalizeText(raw)
  if (!cleaned || !isSafeDisplayText(cleaned)) return null
  return truncateCodePoints(cleaned, MAX_META_CHARS)
}

function isValidPublicSlug(slug: string): boolean {
  return slug.length > 0 && slug.length <= 80 && SLUG_PATTERN.test(slug) && !containsGvCode(slug)
}

/**
 * Strict Public-Only QR Allowlist for Ambassador Impact Certificate PNG cards:
 * Returns `true` ONLY for:
 * - `https://[safe-sub.]give.vn/minh-bach`
 * - `https://[safe-sub.]give.vn/chien-dich/[valid-slug]/sao-ke`
 * with zero query params (no `?ref=`), zero hash fragments (including bare `#`),
 * zero credentials, zero port, zero punycode, and zero `/quan-ly/*` paths.
 */
export function isAllowedAmbassadorCertQrUrl(url: string): boolean {
  if (typeof url !== "string" || !url.trim() || url.includes("?") || url.includes("#") || url.includes("\\")) {
    return false
  }
  try {
    const parsed = new URL(url)
    if (parsed.protocol !== "https:") return false
    if (url !== parsed.href) return false
    if (parsed.username !== "" || parsed.password !== "" || parsed.port !== "") return false
    if (parsed.search !== "" || parsed.hash !== "") return false

    const rawHost = parsed.hostname.toLowerCase()
    const allowedOrigin = rawHost === "give.vn" ? "https://give.vn" : sanitizeGiveShareOrigin(parsed.origin)
    if (parsed.origin.toLowerCase() !== allowedOrigin) return false

    if (parsed.pathname === TRANSPARENCY_PATH) return true
    if (parsed.pathname.startsWith(STATEMENT_PATH_PREFIX) && parsed.pathname.endsWith(STATEMENT_PATH_SUFFIX)) {
      const slug = parsed.pathname.slice(STATEMENT_PATH_PREFIX.length, -STATEMENT_PATH_SUFFIX.length)
      return isValidPublicSlug(slug) && detectTextPiiKinds(slug).length === 0
    }
    return false
  } catch {
    return false
  }
}

/**
 * Resolves the certificate QR target strictly to the top verified public
 * campaign statement (`/chien-dich/[slug]/sao-ke`), or fails closed to
 * `${safeOrigin}/minh-bach`.
 */
export function resolveAmbassadorCertQrTarget(
  statementPath: string | null | undefined,
  origin?: string | null
): SafeAmbassadorCertQrTarget {
  const safeOrigin = sanitizeGiveShareOrigin(origin)
  let host = "give.vn"
  try {
    host = new URL(safeOrigin).host
  } catch {
    host = "give.vn"
  }

  if (typeof statementPath === "string") {
    const trimmed = statementPath.trim()
    if (
      trimmed.startsWith(STATEMENT_PATH_PREFIX) &&
      trimmed.endsWith(STATEMENT_PATH_SUFFIX) &&
      !trimmed.includes("?") &&
      !trimmed.includes("#") &&
      !trimmed.includes("\\")
    ) {
      const slug = trimmed.slice(STATEMENT_PATH_PREFIX.length, -STATEMENT_PATH_SUFFIX.length)
      if (isValidPublicSlug(slug) && detectTextPiiKinds(slug).length === 0) {
        const candidateUrl = `${safeOrigin}${STATEMENT_PATH_PREFIX}${slug}${STATEMENT_PATH_SUFFIX}`
        if (isAllowedAmbassadorCertQrUrl(candidateUrl)) {
          return {
            kind: "campaign_statement",
            url: candidateUrl,
            shortUrl: `${host}${STATEMENT_PATH_PREFIX}${slug}${STATEMENT_PATH_SUFFIX}`,
            slug,
          }
        }
      }
    }
  }

  const fallbackUrl = `${safeOrigin}${TRANSPARENCY_PATH}`
  return {
    kind: "platform_transparency",
    url: fallbackUrl,
    shortUrl: `${host}${TRANSPARENCY_PATH}`,
    slug: null,
  }
}

function computeSplitBarPercents(giveVnd: number, backVnd: number): { giveBarPercent: number; backBarPercent: number } {
  const total = giveVnd + backVnd
  if (total <= 0) return { giveBarPercent: 0, backBarPercent: 0 }
  if (giveVnd > 0 && backVnd > 0) {
    const giveBarPercent = Math.min(99, Math.max(1, Math.round((giveVnd / total) * 100)))
    return { giveBarPercent, backBarPercent: 100 - giveBarPercent }
  }
  return giveVnd > 0 ? { giveBarPercent: 100, backBarPercent: 0 } : { giveBarPercent: 0, backBarPercent: 100 }
}

/**
 * Builds the `1080x1080` Ambassador Impact Certificate PNG view-model.
 * Fails closed (returns `null`) unless BOTH `totalMatchedVnd > 0` AND
 * `totalMatchedCount > 0`.
 */
export function buildAmbassadorCertificateCardModel(
  input: AmbassadorCertificateCardInput | null | undefined
): AmbassadorCertificateCardModel | null {
  if (!input) return null

  const totalMatchedVnd = safeNonNegativeInt(input.totalMatchedVnd)
  const totalMatchedCount = safeNonNegativeInt(input.totalMatchedCount)
  if (totalMatchedVnd <= 0 || totalMatchedCount <= 0) return null

  const verifiedCampaignCount = Math.max(1, safeNonNegativeInt(input.verifiedCampaignCount))
  const giveMatchedVnd = safeNonNegativeInt(input.giveMatchedVnd)
  const giveMatchedCount = safeNonNegativeInt(input.giveMatchedCount)
  const backMatchedVnd = safeNonNegativeInt(input.backMatchedVnd)
  const backMatchedCount = safeNonNegativeInt(input.backMatchedCount)

  const qrTarget = resolveAmbassadorCertQrTarget(input.topCampaignStatementPath, input.origin)
  if (!isAllowedAmbassadorCertQrUrl(qrTarget.url)) return null

  const holderDisplayName = scrubHolderName(input.holderDisplayName)
  const topCampaignTitle = qrTarget.kind === "campaign_statement" ? scrubCampaignTitle(input.topCampaignTitle) : null
  const generatedAtText = scrubMetadataText(input.generatedAtText)
  const earliestLinkAtText = scrubMetadataText(input.earliestLinkAtText)
  const { giveBarPercent, backBarPercent } = computeSplitBarPercents(giveMatchedVnd, backMatchedVnd)

  return {
    width: AMBASSADOR_CERT_CARD_SIZE,
    height: AMBASSADOR_CERT_CARD_SIZE,
    eyebrow: AMBASSADOR_CERT_CARD_EYEBROW,
    statusPill: AMBASSADOR_CERT_CARD_STATUS_PILL,
    holderDisplayName,
    totalMatchedVnd,
    totalMatchedCount,
    verifiedCampaignCount,
    totalMatchedVndText: formatCleanVnd(totalMatchedVnd),
    totalMatchedCountText: `${COUNT_FMT.format(totalMatchedCount)} lượt đối soát`,
    verifiedCampaignCountText: `${COUNT_FMT.format(verifiedCampaignCount)} chiến dịch`,
    giveMatchedVnd,
    giveMatchedCount,
    giveMatchedVndText: formatCleanVnd(giveMatchedVnd),
    giveMatchedCountText: `${COUNT_FMT.format(giveMatchedCount)} lượt đã đối soát`,
    backMatchedVnd,
    backMatchedCount,
    backMatchedVndText: formatCleanVnd(backMatchedVnd),
    backMatchedCountText: `${COUNT_FMT.format(backMatchedCount)} lượt đã đối soát`,
    giveBarPercent,
    backBarPercent,
    generatedAtText,
    earliestLinkAtText,
    topCampaignTitle,
    qrTarget,
    qrMatrix: encodeQrMatrix(qrTarget.url),
    qrTitle: qrTarget.kind === "campaign_statement" ? "Sao kê chiến dịch tiêu biểu" : "Trang minh bạch Give.vn",
    qrEyebrow: AMBASSADOR_CERT_CARD_QR_EYEBROW,
    privacyNote: AMBASSADOR_CERT_CARD_PRIVACY_NOTE,
    disclaimer: AMBASSADOR_CERT_CARD_DISCLAIMER,
    footerLine: AMBASSADOR_CERT_CARD_FOOTER_LINE,
    filename: AMBASSADOR_CERT_CARD_FILENAME,
  }
}

/** Splits a URL across up to `maxLines` lines at `/` or `-` (zero lookbehinds). */
function wrapUrlLines(ctx: CanvasRenderingContext2D, url: string, maxWidth: number, maxLines: number): string[] {
  if (maxLines <= 0 || !url) return []
  if (ctx.measureText(url).width <= maxWidth) return [url]

  const tokens: string[] = []
  let start = 0
  for (let i = 0; i < url.length; i++) {
    const ch = url[i]
    if (ch === "/" || ch === "-") {
      tokens.push(url.slice(start, i + 1))
      start = i + 1
    }
  }
  if (start < url.length) tokens.push(url.slice(start))

  const lines: string[] = []
  let current = ""

  for (const token of tokens) {
    const candidate = `${current}${token}`
    if (ctx.measureText(candidate).width <= maxWidth) {
      current = candidate
      continue
    }
    if (current) {
      lines.push(current)
      current = ""
      if (lines.length === maxLines) {
        let chars = Array.from(lines[maxLines - 1]!)
        while (chars.length > 1 && ctx.measureText(`${chars.join("")}…`).width > maxWidth) {
          chars = chars.slice(0, -1)
        }
        lines[maxLines - 1] = `${chars.join("")}…`
        return lines
      }
    }
    if (ctx.measureText(token).width <= maxWidth) {
      current = token
    } else {
      for (const ch of Array.from(token)) {
        const next = `${current}${ch}`
        if (ctx.measureText(next).width <= maxWidth) {
          current = next
        } else {
          if (current) lines.push(current)
          if (lines.length === maxLines) {
            let chars = Array.from(lines[maxLines - 1]!)
            while (chars.length > 1 && ctx.measureText(`${chars.join("")}…`).width > maxWidth) {
              chars = chars.slice(0, -1)
            }
            lines[maxLines - 1] = `${chars.join("")}…`
            return lines
          }
          current = ch
        }
      }
    }
  }
  if (current) lines.push(current)
  return lines.slice(0, maxLines)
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
  fontSize = 20
): number {
  ctx.font = `700 ${fontSize}px ${sansFont}`
  const padX = 18
  const height = 44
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
  const labelW = ctx.measureText("Give").width
  const markSize = 42
  const gap = 12
  const startX = rightEdge - (markSize + gap + labelW)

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

function drawSplitRow(
  ctx: CanvasRenderingContext2D,
  opts: {
    x: number
    y: number
    width: number
    dotColor: string
    label: string
    amountText: string
    countText: string
    sansFont: string
  }
) {
  ctx.fillStyle = opts.dotColor
  ctx.beginPath()
  ctx.arc(opts.x + 7, opts.y + 13, 7, 0, Math.PI * 2)
  ctx.fill()

  ctx.textAlign = "left"
  ctx.textBaseline = "top"
  ctx.font = `600 20px ${opts.sansFont}`
  ctx.fillStyle = CARD_COLORS.text
  ctx.fillText(opts.label, opts.x + 24, opts.y, opts.width - 24)

  ctx.font = `700 28px ${opts.sansFont}`
  ctx.fillStyle = opts.dotColor
  ctx.fillText(opts.amountText, opts.x + 24, opts.y + 28, opts.width - 24)

  ctx.font = `500 18px ${opts.sansFont}`
  ctx.fillStyle = CARD_COLORS.muted
  ctx.fillText(opts.countText, opts.x + 24, opts.y + 62, opts.width - 24)
}

/**
 * Renders the crisp `1080x1080` Ambassador Impact Certificate PNG onto `canvas`
 * using browser Canvas 2D (0 network requests, 0 VND AI Gateway spend).
 * Returns `false` if the QR URL fails the public-only allowlist or the 2D
 * canvas context is unavailable.
 */
export function renderAmbassadorCertificateCardCanvas(
  canvas: HTMLCanvasElement,
  model: AmbassadorCertificateCardModel
): boolean {
  if (!isAllowedAmbassadorCertQrUrl(model.qrTarget.url)) return false

  const size = AMBASSADOR_CERT_CARD_SIZE
  canvas.width = size
  canvas.height = size
  const ctx = canvas.getContext("2d")
  if (!ctx) return false

  const sansFont = resolveCanvasSansFont()
  const padX = 64
  const contentW = size - padX * 2

  // Background + top semantic brand stripe
  ctx.fillStyle = CARD_COLORS.bg
  ctx.fillRect(0, 0, size, size)
  ctx.fillStyle = CARD_COLORS.primary
  ctx.fillRect(0, 0, size, 16)

  // Header row: eyebrow pill + verified ledger pill + Give brand mark
  const headerY = 44
  const eyebrowW = drawPill(ctx, model.eyebrow, padX, headerY, CARD_COLORS.primarySoft, CARD_COLORS.primary, sansFont)
  drawPill(ctx, model.statusPill, padX + eyebrowW + 12, headerY, CARD_COLORS.surface, CARD_COLORS.muted, sansFont, 19)
  drawGiveMark(ctx, size - padX, headerY + 1, sansFont)

  // Hero banner: ambassador display name + verified date metadata
  const heroY = 112
  const heroH = 168
  fillRoundedRect(ctx, padX, heroY, contentW, heroH, 12, CARD_COLORS.primarySoft, CARD_COLORS.border, 2)

  ctx.textAlign = "left"
  ctx.textBaseline = "top"
  ctx.font = `500 20px ${sansFont}`
  ctx.fillStyle = CARD_COLORS.muted
  ctx.fillText("Ghi nhận đóng góp lan tỏa cộng đồng", padX + 32, heroY + 24, contentW - 64)

  ctx.font = `700 44px ${sansFont}`
  ctx.fillStyle = CARD_COLORS.text
  const nameLine = wrapCanvasLines(ctx, model.holderDisplayName, contentW - 64, 1)[0] ?? model.holderDisplayName
  ctx.fillText(nameLine, padX + 32, heroY + 58, contentW - 64)

  const metaParts: string[] = ["Chỉ tính số liệu ròng sau hoàn tiền"]
  if (model.earliestLinkAtText) metaParts.push(`Đồng hành từ ${model.earliestLinkAtText}`)
  if (model.generatedAtText) metaParts.push(`Xuất bản ${model.generatedAtText}`)
  ctx.font = `600 18px ${sansFont}`
  ctx.fillStyle = CARD_COLORS.primary
  const metaLine = wrapCanvasLines(ctx, metaParts.join(" · "), contentW - 64, 1)[0] ?? metaParts[0]!
  ctx.fillText(metaLine, padX + 32, heroY + 120, contentW - 64)

  // Two-column main area: Cumulative net impact (left) + Public Verification QR (right)
  const bodyY = 304
  const bodyH = 556
  const gap = 28
  const leftW = 556
  const rightW = contentW - leftW - gap
  const rightX = padX + leftW + gap

  // Left card: verified cumulative net impact & Charity / Give Back split
  fillRoundedRect(ctx, padX, bodyY, leftW, bodyH, 12, CARD_COLORS.surface, CARD_COLORS.border, 2)
  const lx = padX + 32
  const lw = leftW - 64

  ctx.textAlign = "left"
  ctx.textBaseline = "top"
  ctx.font = `500 20px ${sansFont}`
  ctx.fillStyle = CARD_COLORS.muted
  ctx.fillText("Tổng đã lan tỏa (ròng sau hoàn tiền)", lx, bodyY + 28, lw)

  ctx.font = `700 50px ${sansFont}`
  ctx.fillStyle = CARD_COLORS.primary
  ctx.fillText(model.totalMatchedVndText, lx, bodyY + 60, lw)

  ctx.font = `600 22px ${sansFont}`
  ctx.fillStyle = CARD_COLORS.text
  ctx.fillText(`${model.totalMatchedCountText} · ${model.verifiedCampaignCountText}`, lx, bodyY + 124, lw)

  // Divider inside left card
  const divY = bodyY + 172
  ctx.strokeStyle = CARD_COLORS.border
  ctx.lineWidth = 2
  ctx.beginPath()
  ctx.moveTo(lx, divY)
  ctx.lineTo(lx + lw, divY)
  ctx.stroke()

  ctx.font = `700 19px ${sansFont}`
  ctx.fillStyle = CARD_COLORS.muted
  ctx.fillText("Cơ cấu tác động đã đối soát", lx, divY + 20, lw)

  // Charity (Give) split row
  drawSplitRow(ctx, {
    x: lx,
    y: divY + 58,
    width: lw,
    dotColor: CARD_COLORS.primary,
    label: "Chiến dịch từ thiện",
    amountText: model.giveMatchedVndText,
    countText: model.giveMatchedCountText,
    sansFont,
  })

  // Give Back (Back) split row
  drawSplitRow(ctx, {
    x: lx,
    y: divY + 162,
    width: lw,
    dotColor: CARD_COLORS.accent,
    label: "Dự án sáng tạo",
    amountText: model.backMatchedVndText,
    countText: model.backMatchedCountText,
    sansFont,
  })

  // Horizontal stacked proportion bar (clipped cleanly inside the rounded track)
  const barY = divY + 268
  const barH = 16
  fillRoundedRect(ctx, lx, barY, lw, barH, 6, CARD_COLORS.border)
  if (model.giveBarPercent > 0 && model.backBarPercent > 0) {
    const giveW = Math.min(lw - 10, Math.max(10, Math.round((lw * model.giveBarPercent) / 100)))
    const backW = lw - giveW
    ctx.save()
    const r = 6
    ctx.beginPath()
    ctx.moveTo(lx + r, barY)
    ctx.lineTo(lx + lw - r, barY)
    ctx.quadraticCurveTo(lx + lw, barY, lx + lw, barY + r)
    ctx.lineTo(lx + lw, barY + barH - r)
    ctx.quadraticCurveTo(lx + lw, barY + barH, lx + lw - r, barY + barH)
    ctx.lineTo(lx + r, barY + barH)
    ctx.quadraticCurveTo(lx, barY + barH, lx, barY + barH - r)
    ctx.lineTo(lx, barY + r)
    ctx.quadraticCurveTo(lx, barY, lx + r, barY)
    ctx.closePath()
    ctx.clip()
    ctx.fillStyle = CARD_COLORS.primary
    ctx.fillRect(lx, barY, giveW, barH)
    ctx.fillStyle = CARD_COLORS.accent
    ctx.fillRect(lx + giveW, barY, backW, barH)
    ctx.restore()
  } else if (model.giveBarPercent > 0) {
    fillRoundedRect(ctx, lx, barY, lw, barH, 6, CARD_COLORS.primary)
  } else if (model.backBarPercent > 0) {
    fillRoundedRect(ctx, lx, barY, lw, barH, 6, CARD_COLORS.accent)
  }

  // Verified ledger assurance line
  ctx.font = `600 18px ${sansFont}`
  ctx.fillStyle = CARD_COLORS.primary
  ctx.fillText("✓", lx, barY + 34)
  ctx.fillStyle = CARD_COLORS.text
  ctx.fillText("Chỉ tính khoản đã khớp sao kê ngân hàng", lx + 24, barY + 34, lw - 24)
  ctx.font = `500 17px ${sansFont}`
  ctx.fillStyle = CARD_COLORS.muted
  ctx.fillText("Không tính lượt chờ chuyển khoản hoặc đã hủy", lx + 24, barY + 62, lw - 24)

  // Right card: public verification QR only (top campaign /sao-ke or /minh-bach fallback)
  fillRoundedRect(ctx, rightX, bodyY, rightW, bodyH, 12, CARD_COLORS.bg, CARD_COLORS.border, 2)
  const qrBoxSize = 264
  const qrX = Math.floor(rightX + (rightW - qrBoxSize) / 2)
  const qrY = bodyY + 34

  fillRoundedRect(ctx, qrX - 10, qrY - 10, qrBoxSize + 20, qrBoxSize + 20, 8, "#FFFFFF", CARD_COLORS.border, 2)
  drawQrMatrix(ctx, model.qrMatrix, qrX, qrY, qrBoxSize)

  const qrCenterX = rightX + rightW / 2
  const qrInnerW = rightW - 36
  let qrCursorY = qrY + qrBoxSize + 28

  ctx.textAlign = "center"
  ctx.textBaseline = "top"
  ctx.font = `700 15px ${sansFont}`
  ctx.fillStyle = CARD_COLORS.primary
  ctx.fillText(model.qrEyebrow, qrCenterX, qrCursorY, qrInnerW)
  qrCursorY += 26

  ctx.font = `700 22px ${sansFont}`
  ctx.fillStyle = CARD_COLORS.text
  ctx.fillText(model.qrTitle, qrCenterX, qrCursorY, qrInnerW)
  qrCursorY += 32

  if (model.topCampaignTitle) {
    ctx.font = `500 17px ${sansFont}`
    ctx.fillStyle = CARD_COLORS.muted
    const campLine = wrapCanvasLines(ctx, model.topCampaignTitle, qrInnerW, 1)[0] ?? model.topCampaignTitle
    ctx.fillText(campLine, qrCenterX, qrCursorY, qrInnerW)
    qrCursorY += 28
  }

  ctx.font = `600 17px ${sansFont}`
  ctx.fillStyle = CARD_COLORS.primary
  const urlLines = wrapUrlLines(ctx, model.qrTarget.shortUrl, qrInnerW, 2)
  for (const line of urlLines) {
    ctx.fillText(line, qrCenterX, qrCursorY, qrInnerW)
    qrCursorY += 23
  }

  ctx.font = `400 15px ${sansFont}`
  ctx.fillStyle = CARD_COLORS.muted
  const privacyLines = wrapCanvasLines(ctx, model.privacyNote, qrInnerW, 3)
  let pY = Math.max(qrCursorY + 12, bodyY + bodyH - 72)
  for (const line of privacyLines) {
    ctx.fillText(line, qrCenterX, pY, qrInnerW)
    pY += 20
  }

  // Footer with exact #1208 non-tax-receipt disclaimer & brand line
  const footerTop = 884
  ctx.setLineDash([8, 6])
  ctx.strokeStyle = CARD_COLORS.border
  ctx.lineWidth = 2
  ctx.beginPath()
  ctx.moveTo(padX, footerTop)
  ctx.lineTo(size - padX, footerTop)
  ctx.stroke()
  ctx.setLineDash([])

  ctx.textAlign = "left"
  ctx.textBaseline = "top"
  ctx.font = `400 15px ${sansFont}`
  ctx.fillStyle = CARD_COLORS.muted
  const disclaimerLines = wrapCanvasLines(ctx, `Lưu ý pháp lý: ${model.disclaimer}`, contentW, 6)
  let dY = footerTop + 12
  for (const line of disclaimerLines) {
    ctx.fillText(line, padX, dY)
    dY += 20
  }

  ctx.textAlign = "center"
  ctx.textBaseline = "bottom"
  ctx.font = `600 20px ${sansFont}`
  ctx.fillStyle = CARD_COLORS.primary
  ctx.fillText(model.footerLine, size / 2, size - 18, contentW)
  ctx.textAlign = "left"

  return true
}
