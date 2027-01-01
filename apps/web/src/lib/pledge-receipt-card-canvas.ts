import { TYPE_LABELS } from "./campaigns"
import { drawQrMatrix, resolveCanvasSansFont, wrapCanvasLines } from "./canvas-cards"
import { formatVnd } from "./format"
import { detectTextPiiKinds, INVISIBLE_CHARS_RE, stripUnlabeledCurrencyAmounts } from "./pii-guard"
import {
  DEFAULT_REWARD_RECEIPT_LABEL,
  NON_PUBLIC_STATEMENT_NOTE,
  NON_TAX_INVOICE_DISCLAIMER,
  VERIFIED_PLEDGE_RECEIPT_SUBTITLE,
  VERIFIED_RECEIPT_FOOTER,
  VERIFIED_RECEIPT_STATUS_LABEL,
  VERIFIED_RECEIPT_TITLE,
} from "./pledge-receipt"
import { RECEIPT_CARD_SIZE, sanitizeReceiptQrUrl, type SafeReceiptQrTarget } from "./receipt-card-canvas"
import { encodeQrMatrix, type QrMatrix } from "./viral-sharing"

/**
 * Pure view-model builder and 100% browser-local HTML5 Canvas 2D renderer for
 * the `/quan-ly/ung-ho/[code]` 1080x1080 PNG Verified Pledge Receipt Card
 * (Give v125B, DOS/Give#1658).
 *
 * Strict invariants:
 * - Zero `server-only`, Node, Supabase, React, or AI SDK imports; zero network
 *   requests; 0 VND Vercel AI Gateway spend; zero cookies.
 * - Decree 13/2023/NĐ-CP zero-PII: backer name, shipping address, phone, email,
 *   CCCD, bank account number, transfer narrative, AND `GV...` reference code
 *   are excluded at the type level and scrubbed/screened at runtime.
 * - Download filename uses the validated public campaign slug or a neutral
 *   fallback, never `GV...`.
 * - Optional `hideAmount` toggle (in-memory only) strips ALL VND figures
 *   (received, intended, refunded, refund-owed, net) when enabled.
 * - Verification QR points strictly to `https://give.vn` (or safe
 *   `https://<subdomain>.give.vn`) `/chien-dich/<slug>/sao-ke` with zero query
 *   string or fragment (explicitly NOT VietQR).
 * - `#1208` legal/tax neutrality: always renders exact
 *   `NON_TAX_INVOICE_DISCLAIMER`.
 * - Zero U+2014 em-dashes in rendered text or filenames; zero Safari `< 16.4`
 *   lookbehind regexes.
 */

export { RECEIPT_CARD_SIZE as PLEDGE_RECEIPT_CARD_SIZE }
export const PLEDGE_RECEIPT_CARD_FILENAME_FALLBACK = "give-bien-nhan-dong-hanh.png"
export const PLEDGE_RECEIPT_CARD_DEFAULT_CAMPAIGN_TITLE = "Dự án công khai trên Give.vn"
export const PLEDGE_RECEIPT_CARD_DEFAULT_TYPE_LABEL = TYPE_LABELS.back
export const PLEDGE_RECEIPT_CARD_HIDDEN_AMOUNT_TEXT = "Đã ẩn số tiền"
export const PLEDGE_RECEIPT_CARD_QR_EYEBROW = "MÃ QR XÁC THỰC (KHÔNG PHẢI VIETQR)"
export const PLEDGE_RECEIPT_CARD_QR_CAPTION = "Quét để đối chiếu sao kê công khai"
export const PLEDGE_RECEIPT_CARD_PRIVACY_NOTE = "Ẩn mã cam kết, địa chỉ giao quà, SĐT, email & STK (Nghị định 13)"
export const PLEDGE_RECEIPT_CARD_PUBLIC_UNAVAILABLE_NOTE = NON_PUBLIC_STATEMENT_NOTE
export const PLEDGE_RECEIPT_CARD_UNTRUSTED_QR_NOTE = "Chưa có liên kết sao kê công khai give.vn để tạo mã QR trên ảnh."
export const PLEDGE_RECEIPT_CARD_EXACT_NOTE = "Khoản thanh toán cam kết đã vào tài khoản nhận của dự án."
export const PLEDGE_RECEIPT_CARD_HIDDEN_EXACT_NOTE = "Khoản đồng hành đã được đối soát (đã ẩn số tiền)."
export const PLEDGE_RECEIPT_CARD_REFUND_NOTE = "Khoản chuyển vượt mức cam kết hoặc có điều chỉnh hoàn tiền."
export const PLEDGE_RECEIPT_CARD_HIDDEN_REFUND_NOTE = "Có điều chỉnh hoàn tiền hoặc chênh lệch (đã ẩn số tiền)."
export const PLEDGE_RECEIPT_CARD_OVERPAY_UNAVAILABLE_NOTE =
  "Khoản chuyển vượt cam kết; thông tin hoàn phần thừa chưa tải được."
export const PLEDGE_RECEIPT_CARD_HIDDEN_OVERPAY_UNAVAILABLE_NOTE =
  "Khoản chuyển vượt cam kết; thông tin hoàn phần thừa chưa tải được (đã ẩn số tiền)."
export const PLEDGE_RECEIPT_CARD_DELTA_NOTE = "Số tiền đã đối soát có chênh lệch so với mức cam kết ban đầu."
export const PLEDGE_RECEIPT_CARD_HIDDEN_DELTA_NOTE =
  "Số tiền đã đối soát có chênh lệch so với mức cam kết (đã ẩn số tiền)."

const ALLOWED_TYPE_LABELS = new Set<string>(Object.values(TYPE_LABELS))

// Lookbehind-free GV code detection and stripping (Safari < 16.4 safe).
const GV_DEMO_CODE_SCAN_RE =
  /(?:^|[^\p{L}0-9])(GV[-\u2010-\u2015\u2212]DEMO[-\u2010-\u2015\u2212][A-Z0-9]{2,12})(?![\p{L}0-9])/iu
const GV_RECEIPT_CODE_SCAN_RE = /(?:^|[^\p{L}0-9])(GV[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{6,10})(?![\p{L}0-9])/iu
const GV_DEMO_CODE_STRIP_RE =
  /(^|[^\p{L}0-9])GV[-\u2010-\u2015\u2212]DEMO[-\u2010-\u2015\u2212][A-Z0-9]{2,12}(?![\p{L}0-9])/giu
const GV_RECEIPT_CODE_STRIP_RE = /(^|[^\p{L}0-9])GV[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{6,10}(?![\p{L}0-9])/giu

// Simple non-lookbehind check for positive legal/tax claim spoofing in user text.
const SPOOFED_TAX_CLAIM_RE =
  /khấu\s+trừ\s+thuế|khau\s+tru\s+thue|miễn\s+thuế|mien\s+thue|hoàn\s+thuế|hoan\s+thue|giảm\s+thuế|giam\s+thue|hóa\s+đơn\s+VAT|hoa\s+don\s+VAT|hóa\s+đơn\s+đỏ|hoa\s+don\s+do|hóa\s+đơn\s+GTGT|hoa\s+don\s+GTGT|hóa\s+đơn\s+điện\s+tử|hoa\s+don\s+dien\s+tu|biên\s+lai\s+thuế|bien\s+lai\s+thue|chứng\s+từ\s+thuế|chung\s+tu\s+thue|TT\s*96|96\/2015|\bCIT\b|thuế\s+TNDN|thue\s+TNDN/i

// Lookbehind-free detection of money-like tokens in creator-typed reward tier titles
// so `hideAmount: true` never leaks an implied pledge price (Safari < 16.4 safe).
// Allows trailing digits after glued units (`2tr5`, `1k5`, `1triệu5`) and spaced
// long units (`2 tr5`, `1 triệu5`), while keeping spaced `k` strict so cohort
// labels like `Áo lớp 12 K65` stay intact.
const REWARD_TIER_MONEY_RE =
  /(?:₫|(?:^|[^\p{L}0-9])VN[DĐ](?![\p{L}0-9])|\d+\s*đồng(?![\p{L}0-9])|\d{1,3}(?:[., ]\d{3})+(?!\d)|\d{5,}|\d+(?:[.,]\d+)?(?:(?:k|nghìn|nghin|ngàn|ngan|triệu|trieu|tỷ|ty|tr)\d*|\s+(?:(?:nghìn|nghin|ngàn|ngan|triệu|trieu|tỷ|ty|tr)\d*|k))(?![\p{L}0-9])|\d+\s*đ(?![\p{L}0-9]))/iu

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

/** DESIGN.md semantic light palette aligned with `canvas-cards.ts`. */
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
  warning: "#B54708",
  warningSoft: "#FFFAEB",
} as const

/**
 * Strictly Decree 13-safe input accepted by `buildPledgeReceiptCardModel`.
 * Backer name, shipping address, phone, email, CCCD, bank account number,
 * transfer memo, and `GV...` reference code have NO fields here.
 */
export interface PledgeReceiptCardInput {
  readonly receivedAmount: number | string | null | undefined
  readonly intendedAmount?: number | string | null
  readonly refundedAmount?: number | string | null
  readonly refundOwedAmount?: number | string | null
  readonly netContributionAmount?: number | string | null
  readonly hasRefundDisclosure?: boolean
  readonly overpaymentBalanceUnavailable?: boolean
  readonly campaignTitle: string
  readonly campaignTypeLabel?: string | null
  readonly rewardTierLabel?: string | null
  readonly estimatedDeliveryLabel?: string | null
  readonly organizerName?: string | null
  readonly organizerVerified?: boolean
  readonly createdAtText?: string | null
  readonly issuedAtText?: string | null
  /** Public campaign statement URL only (`https://*.give.vn/chien-dich/<slug>/sao-ke`, no query). */
  readonly statementQrUrl?: string | null
  readonly disclaimer?: string | null
  readonly footerNote?: string | null
}

export interface PledgeReceiptCardOptions {
  /**
   * Optional in-memory toggle to hide all VND figures on the exported PNG.
   * Defaults to `false` (shows verified received amount and any refund/delta).
   */
  readonly hideAmount?: boolean
}

export interface PledgeReceiptCardModel {
  readonly width: typeof RECEIPT_CARD_SIZE
  readonly height: typeof RECEIPT_CARD_SIZE
  readonly title: string
  readonly subtitle: string
  readonly statusLabel: string
  readonly hideAmount: boolean
  /** Formatted VND received amount, or strictly `null` when `hideAmount` is true. */
  readonly amountText: string | null
  /** Display string for the hero figure (`amountText` or `PLEDGE_RECEIPT_CARD_HIDDEN_AMOUNT_TEXT`). */
  readonly amountDisplayText: string
  readonly intendedAmountText: string | null
  readonly refundedAmountText: string | null
  readonly refundOwedAmountText: string | null
  readonly netContributionAmountText: string | null
  readonly hasRefundDisclosure: boolean
  readonly overpaymentBalanceUnavailable: boolean
  readonly hasAmountDelta: boolean
  readonly heroNote: string
  /** Concise single/two-line breakdown when refund or delta exists and amounts are visible; `null` when hidden. */
  readonly breakdownLine: string | null
  readonly campaignTitle: string
  readonly campaignTypeLabel: string
  readonly rewardTierLabel: string
  readonly estimatedDeliveryLabel: string | null
  readonly organizerLabel: string | null
  readonly createdAtText: string | null
  readonly issuedAtText: string | null
  readonly qrTarget: SafeReceiptQrTarget | null
  readonly qr: QrMatrix | null
  readonly qrUnavailableNote: string
  readonly qrEyebrow: string
  readonly qrCaption: string
  readonly privacyNote: string
  readonly disclaimer: string
  readonly footerNote: string
  readonly filename: string
}

function normalizeText(raw: string): string {
  return raw
    .replace(INVISIBLE_CHARS_RE, "")
    .normalize("NFKC")
    .normalize("NFC")
    .replace(/\s*\u2014\s*/g, " - ")
    .replace(/\s+/g, " ")
    .trim()
}

function containsGvCodeSafe(text: string): boolean {
  return GV_DEMO_CODE_SCAN_RE.test(text) || GV_RECEIPT_CODE_SCAN_RE.test(text)
}

function stripGvCodesSafe(text: string): string {
  return text.replace(GV_DEMO_CODE_STRIP_RE, "$1").replace(GV_RECEIPT_CODE_STRIP_RE, "$1").replace(/\s+/g, " ").trim()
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
  if (containsGvCodeSafe(text)) return false
  if (detectTextPiiKinds(text).length > 0) return false
  if (containsGluedPhoneOrAccount(text)) return false
  if (SPOOFED_TAX_CLAIM_RE.test(text)) return false
  return true
}

function sanitizeCampaignTitle(rawTitle: string | null | undefined): string {
  if (typeof rawTitle !== "string") return PLEDGE_RECEIPT_CARD_DEFAULT_CAMPAIGN_TITLE
  const cleaned = stripGvCodesSafe(normalizeText(rawTitle))
  if (!cleaned || cleaned === "-" || !isSafeDisplayText(cleaned)) return PLEDGE_RECEIPT_CARD_DEFAULT_CAMPAIGN_TITLE
  return cleaned
}

function sanitizeRewardTierLabel(rawLabel: string | null | undefined, hideAmount = false): string {
  if (typeof rawLabel !== "string") return DEFAULT_REWARD_RECEIPT_LABEL
  const cleaned = stripGvCodesSafe(normalizeText(rawLabel))
  if (!cleaned || cleaned === "-" || !isSafeDisplayText(cleaned)) return DEFAULT_REWARD_RECEIPT_LABEL
  if (hideAmount && REWARD_TIER_MONEY_RE.test(cleaned)) return DEFAULT_REWARD_RECEIPT_LABEL
  return cleaned
}

function sanitizeOrganizerName(rawName: string | null | undefined): string | null {
  if (typeof rawName !== "string") return null
  const cleaned = stripGvCodesSafe(normalizeText(rawName))
  if (!cleaned || cleaned === "-" || !isSafeDisplayText(cleaned)) return null
  return cleaned
}

function sanitizeMetadataText(raw: string | null | undefined): string | null {
  if (typeof raw !== "string") return null
  const cleaned = normalizeText(raw)
  if (!cleaned || cleaned === "-") return null
  if (!isSafeDisplayText(cleaned)) return null
  return cleaned
}

function sanitizeDisclaimer(raw: string | null | undefined): string {
  const fallback = normalizeText(NON_TAX_INVOICE_DISCLAIMER)
  if (typeof raw !== "string") return fallback
  const cleaned = normalizeText(raw)
  return cleaned === fallback ? cleaned : fallback
}

function sanitizeFooterNote(raw: string | null | undefined): string {
  const fallback = normalizeText(VERIFIED_RECEIPT_FOOTER)
  if (typeof raw !== "string") return fallback
  const cleaned = normalizeText(raw)
  if (!cleaned || !isSafeDisplayText(cleaned)) return fallback
  return cleaned
}

function parsePositiveVndAmount(value: number | string | null | undefined): number | null {
  if (typeof value === "number") {
    return Number.isSafeInteger(value) && value > 0 ? value : null
  }
  if (typeof value === "string") {
    const trimmed = value.trim()
    if (!/^\d+$/.test(trimmed)) return null
    const parsed = Number(trimmed)
    return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : null
  }
  return null
}

function parseNonNegativeVndAmount(value: number | string | null | undefined): number | null {
  if (typeof value === "number") {
    return Number.isSafeInteger(value) && value >= 0 ? value : null
  }
  if (typeof value === "string") {
    const trimmed = value.trim()
    if (!/^\d+$/.test(trimmed)) return null
    const parsed = Number(trimmed)
    return Number.isSafeInteger(parsed) && parsed >= 0 ? parsed : null
  }
  return null
}

function formatCardVnd(amount: number): string {
  return formatVnd(amount).replace(/\u00a0/g, " ")
}

/**
 * Builds the `1080x1080` verified pledge receipt PNG view-model, or returns
 * `null` (fail-closed) when `receivedAmount` is not a positive safe VND integer.
 */
export function buildPledgeReceiptCardModel(
  input: PledgeReceiptCardInput,
  options: PledgeReceiptCardOptions = {}
): PledgeReceiptCardModel | null {
  const receivedAmount = parsePositiveVndAmount(input.receivedAmount)
  if (receivedAmount === null) return null

  const hideAmount = options.hideAmount === true
  const intendedAmount = parsePositiveVndAmount(input.intendedAmount)
  const rawRefunded = parseNonNegativeVndAmount(input.refundedAmount)
  const rawRefundOwed = parseNonNegativeVndAmount(input.refundOwedAmount)
  const suppliedRefundTotal = (rawRefunded ?? 0) + (rawRefundOwed ?? 0)
  const isOverRefunded = suppliedRefundTotal > receivedAmount
  const isIncompleteOverpaymentBalance =
    intendedAmount !== null && receivedAmount > intendedAmount && suppliedRefundTotal < receivedAmount - intendedAmount
  const isBalanceInconsistent = isOverRefunded || isIncompleteOverpaymentBalance

  const refundedAmount = !isBalanceInconsistent && rawRefunded !== null && rawRefunded > 0 ? rawRefunded : null
  const refundOwedAmount = !isBalanceInconsistent && rawRefundOwed !== null && rawRefundOwed > 0 ? rawRefundOwed : null

  const hasRefundDisclosure =
    !isBalanceInconsistent &&
    (input.hasRefundDisclosure === true || refundedAmount !== null || refundOwedAmount !== null)

  let netContributionAmount: number | null = null
  if (hasRefundDisclosure) {
    if (refundedAmount !== null || refundOwedAmount !== null) {
      const computed = receivedAmount - (refundedAmount ?? 0) - (refundOwedAmount ?? 0)
      if (Number.isSafeInteger(computed) && computed >= 0) {
        netContributionAmount = computed
      }
    } else {
      const suppliedNet = parseNonNegativeVndAmount(input.netContributionAmount)
      const maxNet = intendedAmount !== null && receivedAmount > intendedAmount ? intendedAmount : receivedAmount
      if (suppliedNet !== null && suppliedNet <= maxNet) {
        netContributionAmount = suppliedNet
      }
    }
  }

  const overpaymentBalanceUnavailable =
    isBalanceInconsistent ||
    (!hasRefundDisclosure &&
      (input.overpaymentBalanceUnavailable === true || (intendedAmount !== null && receivedAmount > intendedAmount)))

  const hasAmountDelta = intendedAmount !== null && intendedAmount !== receivedAmount

  const amountText = hideAmount ? null : formatCardVnd(receivedAmount)
  const amountDisplayText = amountText ?? PLEDGE_RECEIPT_CARD_HIDDEN_AMOUNT_TEXT
  const intendedAmountText = !hideAmount && intendedAmount !== null ? formatCardVnd(intendedAmount) : null
  const refundedAmountText = !hideAmount && refundedAmount !== null ? formatCardVnd(refundedAmount) : null
  const refundOwedAmountText = !hideAmount && refundOwedAmount !== null ? formatCardVnd(refundOwedAmount) : null
  const netContributionAmountText =
    !hideAmount && netContributionAmount !== null ? formatCardVnd(netContributionAmount) : null

  let heroNote: string
  if (hasRefundDisclosure) {
    heroNote = hideAmount
      ? PLEDGE_RECEIPT_CARD_HIDDEN_REFUND_NOTE
      : netContributionAmountText !== null
        ? `${PLEDGE_RECEIPT_CARD_REFUND_NOTE} Đóng góp ròng: ${netContributionAmountText}.`
        : PLEDGE_RECEIPT_CARD_REFUND_NOTE
  } else if (overpaymentBalanceUnavailable) {
    heroNote = hideAmount
      ? PLEDGE_RECEIPT_CARD_HIDDEN_OVERPAY_UNAVAILABLE_NOTE
      : PLEDGE_RECEIPT_CARD_OVERPAY_UNAVAILABLE_NOTE
  } else if (hasAmountDelta) {
    heroNote = hideAmount ? PLEDGE_RECEIPT_CARD_HIDDEN_DELTA_NOTE : PLEDGE_RECEIPT_CARD_DELTA_NOTE
  } else {
    heroNote = hideAmount ? PLEDGE_RECEIPT_CARD_HIDDEN_EXACT_NOTE : PLEDGE_RECEIPT_CARD_EXACT_NOTE
  }

  let breakdownLine: string | null = null
  if (!hideAmount && (hasRefundDisclosure || overpaymentBalanceUnavailable || hasAmountDelta)) {
    const parts: string[] = []
    if (intendedAmountText !== null) parts.push(`Cam kết: ${intendedAmountText}`)
    if (refundedAmountText !== null) parts.push(`Đã hoàn: ${refundedAmountText}`)
    if (refundOwedAmountText !== null) parts.push(`Còn phải hoàn: ${refundOwedAmountText}`)
    if (hasRefundDisclosure && netContributionAmountText !== null) {
      parts.push(`Đóng góp ròng: ${netContributionAmountText}`)
    } else if (overpaymentBalanceUnavailable || hasAmountDelta) {
      parts.push(`Đã đối soát: ${formatCardVnd(receivedAmount)}`)
    }
    if (parts.length > 0) {
      breakdownLine = parts.join(" · ")
    }
  }

  const campaignTitle = sanitizeCampaignTitle(input.campaignTitle)
  const campaignTypeLabel =
    typeof input.campaignTypeLabel === "string" && ALLOWED_TYPE_LABELS.has(input.campaignTypeLabel.trim())
      ? input.campaignTypeLabel.trim()
      : PLEDGE_RECEIPT_CARD_DEFAULT_TYPE_LABEL

  const rewardTierLabel = sanitizeRewardTierLabel(input.rewardTierLabel, hideAmount)
  const estimatedDeliveryLabel = sanitizeMetadataText(input.estimatedDeliveryLabel)

  const organizerName = sanitizeOrganizerName(input.organizerName)
  const organizerLabel = organizerName
    ? `${organizerName}${input.organizerVerified === true ? " · Đã xác minh" : ""}`
    : null

  const createdAtText = sanitizeMetadataText(input.createdAtText)
  const issuedAtText = sanitizeMetadataText(input.issuedAtText)
  const qrTarget = sanitizeReceiptQrUrl(input.statementQrUrl)
  const qr = qrTarget ? encodeQrMatrix(qrTarget.url) : null
  const hasRawQrUrl = typeof input.statementQrUrl === "string" && input.statementQrUrl.trim().length > 0
  const qrUnavailableNote = hasRawQrUrl
    ? PLEDGE_RECEIPT_CARD_UNTRUSTED_QR_NOTE
    : PLEDGE_RECEIPT_CARD_PUBLIC_UNAVAILABLE_NOTE

  const disclaimer = sanitizeDisclaimer(input.disclaimer)
  const footerNote = sanitizeFooterNote(input.footerNote)
  const filename = qrTarget ? `give-bien-nhan-dong-hanh-${qrTarget.slug}.png` : PLEDGE_RECEIPT_CARD_FILENAME_FALLBACK

  return {
    width: RECEIPT_CARD_SIZE,
    height: RECEIPT_CARD_SIZE,
    title: normalizeText(VERIFIED_RECEIPT_TITLE),
    subtitle: normalizeText(VERIFIED_PLEDGE_RECEIPT_SUBTITLE),
    statusLabel: normalizeText(VERIFIED_RECEIPT_STATUS_LABEL),
    hideAmount,
    amountText,
    amountDisplayText,
    intendedAmountText,
    refundedAmountText,
    refundOwedAmountText,
    netContributionAmountText,
    hasRefundDisclosure,
    overpaymentBalanceUnavailable,
    hasAmountDelta,
    heroNote,
    breakdownLine,
    campaignTitle,
    campaignTypeLabel,
    rewardTierLabel,
    estimatedDeliveryLabel,
    organizerLabel,
    createdAtText,
    issuedAtText,
    qrTarget,
    qr,
    qrUnavailableNote,
    qrEyebrow: PLEDGE_RECEIPT_CARD_QR_EYEBROW,
    qrCaption: PLEDGE_RECEIPT_CARD_QR_CAPTION,
    privacyNote: PLEDGE_RECEIPT_CARD_PRIVACY_NOTE,
    disclaimer,
    footerNote,
    filename,
  }
}

/** Splits a URL cleanly across up to `maxLines` lines at `/` or `-` (or char boundary), zero lookbehinds. */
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
        const last = lines[maxLines - 1]!
        let chars = Array.from(last)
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

function drawBadge(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  options: { bg: string; fg: string; fontSize?: number; height?: number; padX?: number; sansFont: string }
): number {
  const fontSize = options.fontSize ?? 22
  const height = options.height ?? 44
  const padX = options.padX ?? 18
  ctx.font = `700 ${fontSize}px ${options.sansFont}`
  const width = Math.ceil(ctx.measureText(text).width + padX * 2)
  fillRoundedRect(ctx, x, y, width, height, 6, options.bg)
  ctx.fillStyle = options.fg
  ctx.textAlign = "left"
  ctx.textBaseline = "middle"
  ctx.fillText(text, x + padX, y + height / 2 + 1)
  return width
}

function drawGiveBrand(ctx: CanvasRenderingContext2D, rightEdge: number, y: number, sansFont: string) {
  ctx.font = `700 32px ${sansFont}`
  const labelWidth = ctx.measureText("Give").width
  const markSize = 42
  const gap = 12
  const startX = rightEdge - (markSize + gap + labelWidth)

  fillRoundedRect(ctx, startX, y, markSize, markSize, 6, CARD_COLORS.primary)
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
 * Renders the `1080x1080` verified pledge receipt PNG card onto `canvas`.
 * Returns `false` if the browser cannot supply a 2D rendering context.
 */
export function renderPledgeReceiptCardCanvas(canvas: HTMLCanvasElement, model: PledgeReceiptCardModel): boolean {
  canvas.width = RECEIPT_CARD_SIZE
  canvas.height = RECEIPT_CARD_SIZE
  const ctx = canvas.getContext("2d")
  if (!ctx) return false

  const sansFont = resolveCanvasSansFont()
  const size = RECEIPT_CARD_SIZE
  const padX = 64
  const contentW = size - padX * 2

  // Background and top brand stripe
  ctx.fillStyle = CARD_COLORS.bg
  ctx.fillRect(0, 0, size, size)
  ctx.fillStyle = CARD_COLORS.primary
  ctx.fillRect(0, 0, size, 14)

  // Header row: status badge + type badge + Give wordmark
  const headerY = 30
  const statusW = drawBadge(ctx, model.statusLabel.toUpperCase(), padX, headerY, {
    bg: CARD_COLORS.primarySoft,
    fg: CARD_COLORS.primary,
    fontSize: 20,
    height: 40,
    sansFont,
  })
  const isBack = model.campaignTypeLabel === TYPE_LABELS.back
  drawBadge(ctx, model.campaignTypeLabel, padX + statusW + 12, headerY, {
    bg: isBack ? CARD_COLORS.accentSoft : CARD_COLORS.surface,
    fg: isBack ? CARD_COLORS.accent : CARD_COLORS.muted,
    fontSize: 20,
    height: 40,
    sansFont,
  })
  drawGiveBrand(ctx, size - padX, headerY - 1, sansFont)

  // Title & subtitle
  let cursorY = 82
  ctx.textAlign = "left"
  ctx.textBaseline = "top"
  ctx.font = `700 34px ${sansFont}`
  ctx.fillStyle = CARD_COLORS.text
  ctx.fillText(model.title, padX, cursorY)
  cursorY += 40

  ctx.font = `500 18px ${sansFont}`
  ctx.fillStyle = CARD_COLORS.muted
  const subtitleLine = wrapCanvasLines(ctx, model.subtitle, contentW, 1)[0] ?? model.subtitle
  ctx.fillText(subtitleLine, padX, cursorY)
  cursorY += 32

  // Hero verified amount card (discloses refund/delta honestly or hides all figures)
  const hasAttentionHero = model.hasRefundDisclosure || model.overpaymentBalanceUnavailable || model.hasAmountDelta
  ctx.font = `500 17px ${sansFont}`
  const heroNoteLines = wrapCanvasLines(ctx, model.heroNote, contentW - 56, 2)
  const heroH = 92 + heroNoteLines.length * 22 + 12
  const heroBg = hasAttentionHero ? CARD_COLORS.warningSoft : CARD_COLORS.primarySoft
  const heroAmountColor = model.hideAmount
    ? CARD_COLORS.text
    : hasAttentionHero
      ? CARD_COLORS.warning
      : CARD_COLORS.primary

  fillRoundedRect(ctx, padX, cursorY, contentW, heroH, 8, heroBg, CARD_COLORS.border, 2)
  ctx.font = `500 18px ${sansFont}`
  ctx.fillStyle = CARD_COLORS.muted
  ctx.fillText("Số tiền đã đối soát", padX + 28, cursorY + 14)

  ctx.font = `700 ${model.hideAmount ? 36 : 44}px ${sansFont}`
  ctx.fillStyle = heroAmountColor
  ctx.fillText(model.amountDisplayText, padX + 28, cursorY + (model.hideAmount ? 44 : 40), contentW - 56)

  ctx.font = `500 17px ${sansFont}`
  ctx.fillStyle = CARD_COLORS.text
  heroNoteLines.forEach((line, idx) => {
    ctx.fillText(line, padX + 28, cursorY + 92 + idx * 22, contentW - 56)
  })
  cursorY += heroH + 14

  // Details card (zero PII, zero GV... code)
  const detailsX = padX
  const detailsW = contentW
  const detailsInnerX = detailsX + 28
  const detailsInnerW = detailsW - 56
  const detailsTop = cursorY

  ctx.font = `700 24px ${sansFont}`
  const campaignLines = wrapCanvasLines(ctx, model.campaignTitle, detailsInnerW, 2)

  ctx.font = `600 20px ${sansFont}`
  const rewardLineText = model.estimatedDeliveryLabel
    ? `${model.rewardTierLabel} · Dự kiến giao ${model.estimatedDeliveryLabel}`
    : model.rewardTierLabel
  const rewardLines = wrapCanvasLines(ctx, rewardLineText, detailsInnerW, 2)

  let breakdownLines: string[] = []
  if (model.breakdownLine) {
    ctx.font = `600 17px ${sansFont}`
    breakdownLines = wrapCanvasLines(ctx, model.breakdownLine, detailsInnerW, 2)
  }

  let detailsH = 14 + 22 + campaignLines.length * 28 + 4
  if (model.organizerLabel) detailsH += 24
  detailsH += 10 + 2 + 10 + 22 + rewardLines.length * 25
  if (breakdownLines.length > 0) detailsH += 8 + breakdownLines.length * 22
  if (model.createdAtText || model.issuedAtText) detailsH += 8 + 22
  detailsH += 14

  fillRoundedRect(ctx, detailsX, detailsTop, detailsW, detailsH, 8, CARD_COLORS.surface, CARD_COLORS.border, 2)

  let rowY = detailsTop + 14
  ctx.font = `500 17px ${sansFont}`
  ctx.fillStyle = CARD_COLORS.muted
  ctx.fillText("Dự án", detailsInnerX, rowY)
  rowY += 22

  ctx.font = `700 24px ${sansFont}`
  ctx.fillStyle = CARD_COLORS.text
  for (const line of campaignLines) {
    ctx.fillText(line, detailsInnerX, rowY)
    rowY += 28
  }

  if (model.organizerLabel) {
    rowY += 2
    ctx.font = `500 17px ${sansFont}`
    ctx.fillStyle = CARD_COLORS.muted
    const orgLine = wrapCanvasLines(ctx, `Người tạo dự án: ${model.organizerLabel}`, detailsInnerW, 1)[0] ?? ""
    ctx.fillText(orgLine, detailsInnerX, rowY)
    rowY += 22
  }

  rowY += 10
  ctx.strokeStyle = CARD_COLORS.border
  ctx.lineWidth = 2
  ctx.beginPath()
  ctx.moveTo(detailsInnerX, rowY)
  ctx.lineTo(detailsInnerX + detailsInnerW, rowY)
  ctx.stroke()
  rowY += 10

  // Reward tier name (non-PII)
  ctx.font = `500 17px ${sansFont}`
  ctx.fillStyle = CARD_COLORS.muted
  ctx.fillText("Phần quà", detailsInnerX, rowY)
  rowY += 22

  ctx.font = `600 20px ${sansFont}`
  ctx.fillStyle = CARD_COLORS.text
  for (const line of rewardLines) {
    ctx.fillText(line, detailsInnerX, rowY)
    rowY += 25
  }

  if (breakdownLines.length > 0) {
    rowY += 8
    ctx.font = `600 17px ${sansFont}`
    ctx.fillStyle = hasAttentionHero ? CARD_COLORS.warning : CARD_COLORS.muted
    for (const line of breakdownLines) {
      ctx.fillText(line, detailsInnerX, rowY)
      rowY += 22
    }
  }

  if (model.createdAtText || model.issuedAtText) {
    rowY += 8
    const timeParts: string[] = []
    if (model.createdAtText) timeParts.push(`Cam kết lúc: ${model.createdAtText}`)
    if (model.issuedAtText) timeParts.push(`Xuất: ${model.issuedAtText}`)
    ctx.font = `500 16px ${sansFont}`
    ctx.fillStyle = CARD_COLORS.muted
    const timeLine = wrapCanvasLines(ctx, `${timeParts.join(" · ")} (GMT+7)`, detailsInnerW, 1)[0] ?? ""
    ctx.fillText(timeLine, detailsInnerX, rowY)
  }

  cursorY = detailsTop + detailsH + 14

  // Verification QR strip (or text-only notice) sized to keep >= 4px/module on long 80-char slugs.
  const footerReserveH = 136
  const qrAreaH = Math.max(200, size - footerReserveH - cursorY - 14)
  fillRoundedRect(ctx, padX, cursorY, contentW, qrAreaH, 8, CARD_COLORS.bg, CARD_COLORS.border, 2)

  if (model.qr && model.qrTarget) {
    const minRecommendedBox = model.qr.size * 4
    const qrBoxSize = Math.min(Math.max(minRecommendedBox, 212), Math.max(160, qrAreaH - 36))
    const qrX = padX + 24
    const qrY = Math.floor(cursorY + (qrAreaH - qrBoxSize) / 2)
    fillRoundedRect(ctx, qrX - 8, qrY - 8, qrBoxSize + 16, qrBoxSize + 16, 6, "#FFFFFF", CARD_COLORS.border, 2)
    drawQrMatrix(ctx, model.qr, qrX, qrY, qrBoxSize)

    const textX = qrX + qrBoxSize + 36
    const textW = padX + contentW - 24 - textX
    let textY = qrY + Math.max(10, Math.floor((qrBoxSize - 168) / 2))

    ctx.textAlign = "left"
    ctx.textBaseline = "top"
    ctx.font = `700 18px ${sansFont}`
    ctx.fillStyle = CARD_COLORS.primary
    ctx.fillText(model.qrEyebrow, textX, textY, textW)
    textY += 32

    ctx.font = `700 24px ${sansFont}`
    ctx.fillStyle = CARD_COLORS.text
    const qrTitleLines = wrapCanvasLines(ctx, model.qrCaption, textW, 2)
    for (const line of qrTitleLines) {
      ctx.fillText(line, textX, textY)
      textY += 32
    }

    textY += 4
    ctx.font = `600 18px ${sansFont}`
    ctx.fillStyle = CARD_COLORS.primary
    const shortUrlLines = wrapUrlLines(ctx, model.qrTarget.shortUrl, textW, 2)
    for (const line of shortUrlLines) {
      ctx.fillText(line, textX, textY)
      textY += 24
    }

    textY += 8
    ctx.font = `400 16px ${sansFont}`
    ctx.fillStyle = CARD_COLORS.muted
    const privLines = wrapCanvasLines(ctx, model.privacyNote, textW, 2)
    for (const line of privLines) {
      ctx.fillText(line, textX, textY)
      textY += 22
    }
  } else {
    ctx.textAlign = "left"
    ctx.textBaseline = "middle"
    ctx.font = `600 20px ${sansFont}`
    ctx.fillStyle = CARD_COLORS.muted
    const noteLines = wrapCanvasLines(ctx, model.qrUnavailableNote, contentW - 56, 2)
    const startY = cursorY + qrAreaH / 2 - ((noteLines.length - 1) * 28) / 2
    noteLines.forEach((line, idx) => {
      ctx.fillText(line, padX + 28, startY + idx * 28)
    })
  }

  // Disclaimer & footer (#1208 legal/tax neutrality)
  const footerTop = size - footerReserveH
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
  const disclaimerText = `Lưu ý minh bạch: ${model.disclaimer}`
  const disclaimerLines = wrapCanvasLines(ctx, disclaimerText, contentW, 4)
  let dY = footerTop + 12
  for (const line of disclaimerLines) {
    ctx.fillText(line, padX, dY)
    dY += 20
  }

  ctx.textAlign = "center"
  ctx.textBaseline = "bottom"
  ctx.font = `600 17px ${sansFont}`
  ctx.fillStyle = CARD_COLORS.primary
  const footerLine = wrapCanvasLines(ctx, model.footerNote, contentW, 1)[0] ?? model.footerNote
  ctx.fillText(footerLine, size / 2, size - 14)
  ctx.textAlign = "left"

  return true
}
