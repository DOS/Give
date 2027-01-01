import { drawQrMatrix, resolveCanvasSansFont, wrapCanvasLines } from "./canvas-cards"
import { containsGluedTwoGroupAccount } from "./canvas-glued-pii"
import { formatVnd } from "./format"
import { encodeQrMatrix, type QrMatrix } from "./viral-sharing"

/**
 * Pure domain logic, strict public-URL QR allowlist, Decree 13 zero-PII
 * scrubber, and 100% browser-local HTML5 Canvas 2D renderer for the
 * "Thẻ hành trình sẻ chia năm YYYY" 1080x1080 PNG card on
 * `/quan-ly/dong-gop/bao-cao` (Give v124C, DOS/Give#1649).
 *
 * Security, privacy & legal invariants:
 * - Pure client-side module (zero server, Node, database, React, or AI SDK
 *   imports); zero network requests; 0 VND Vercel AI Gateway spend.
 * - Zero Safari < 16.4 regex lookbehinds in this module or its runtime
 *   imports.
 * - Decree 13 zero-PII by default: `showAmount` and `showDonorName` default to
 *   `false`. When `showAmount === false`, NO VND amounts AND NO VND-weighted
 *   bar widths are computed or rendered into the model or canvas.
 * - Zero `GV...` reference codes, phone numbers, emails, CCCD, or bank account
 *   numbers ever appear on the card, filename, or QR URL.
 * - Strict public QR allowlist: encodes ONLY `https://[safe-sub.]give.vn/minh-bach`
 *   (never `/quan-ly/*`, never `?q=`, never `#hash`, never `GV...`).
 * - `#1208` legal/tax neutrality: carries an explicit non-tax-invoice
 *   disclaimer. Zero U+2014 em-dashes anywhere in copy, comments, or filenames.
 */

export const ANNUAL_GIVING_CARD_SIZE = 1080 as const
export const ANNUAL_GIVING_CARD_MIN_YEAR = 2020
export const ANNUAL_GIVING_CARD_MAX_YEAR = 2100
export const ANNUAL_GIVING_CARD_EYEBROW = "HÀNH TRÌNH SẺ CHIA"
export const ANNUAL_GIVING_CARD_FALLBACK_NAME = "Người ủng hộ Give"
export const ANNUAL_GIVING_CARD_HIDDEN_AMOUNT_HEADING = "Số tiền được ẩn (bảo vệ riêng tư)"
export const ANNUAL_GIVING_CARD_FOOTER_LINE = "give.vn · 0% phí nền tảng · Give không giữ tiền"
export const ANNUAL_GIVING_CARD_NON_TAX_DISCLAIMER =
  "Không phải hóa đơn tài chính, hóa đơn VAT hay chứng từ khấu trừ thuế. Mã QR chỉ mở trang minh bạch công khai (NĐ 13/2023)."
export const ANNUAL_GIVING_CARD_REFUND_NOTE = "Lưu ý: Chưa tự trừ hoàn trả sau thanh toán (nếu có)."

const CANONICAL_ORIGIN = "https://give.vn"
const GIVE_SUBDOMAIN_SUFFIX = ".give.vn"
const MAX_HOSTNAME_LENGTH = 253
const MAX_DISPLAY_NAME_CHARS = 48
const SUBDOMAIN_LABEL_RE = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/
const COUNT_FMT = new Intl.NumberFormat("vi-VN")

/** Control, zero-width, filler, variation-selector, and bidi override chars (no lookbehinds). */
const CONTROL_AND_INVISIBLE_RE =
  /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f\u00ad\u034f\u061c\u115f\u1160\u17b4\u17b5\u180e\u200b-\u200f\u202a-\u202e\u2060-\u206f\ufeff\ufe00-\ufe0f]/g

/** Combining marks immediately following a digit (lookbehind-free capture). */
const DIGIT_COMBINING_RE = /(\d)[\u0300-\u036f\u20e3]+/g

/** Em-dash / en-dash / horizontal bar normalized to plain ASCII hyphen. */
const DASH_NORMALIZE_RE = /[\u2012-\u2015]/g

/** Lookbehind-free email matcher. */
const EMAIL_TOKEN_RE = /[^\s@<>()[\]{},;:"'/?#\\]+\s*@\s*(?:[\p{L}\d-]+\.)+[\p{L}]{2,}/gu

/** Lookbehind-free `GV-DEMO-...` and `GV...` receipt code matchers. */
const GV_DEMO_TOKEN_RE =
  /(^|[^A-Za-z0-9])(GV[\s_\-\u2010-\u2015\u2212]+DEMO[\s_\-\u2010-\u2015\u2212]+[A-Z0-9]{2,12})(?=$|[^A-Za-z0-9])/gi
const GV_RECEIPT_TOKEN_RE = /(^|[^A-Za-z0-9])(GV[\s_\-\u2010-\u2015\u2212]?[0-9A-Z]{6,10})(?=$|[^A-Za-z0-9])/gi

/** Lookbehind-free labeled bank account / STK / CCCD / CMND / phone matcher. */
const LABELED_ID_OR_STK_RE =
  /(^|[^\p{L}\d])((?:số\s+tài\s+khoản|so\s+tai\s+khoan|tài\s+khoản|tai\s+khoan|số\s*tk|so\s*tk|sotk|stk|tk|acc|cccd|cmnd|sđt|sdt|đtdđ|dtdd|đt|dt|hotline|zalo|tel|phone)(?:\s+số|\s+so)?(?:\s*[:#.\-=])?\s*(?:\+?\d|\(\+?\d{1,3}\))(?:[\s._\-/\u2022\u00b7()]?\d){6,24})(?=$|[^\p{L}\d])/giu

/** Lookbehind-free bracketed and international phone matchers. */
const BRACKETED_VN_PHONE_TOKEN_RE =
  /(?:[(\[]\s*(?:\+?84[\s.-]*0?|0)(?:[35789]\d{0,2}|2\d{0,2})\s*[)\]][\s.-]*\d(?:[\s._\-/\u2022\u00b7()]?\d){5,8}|\+?84[\s.-]*[(\[]\s*0\s*[)\]][\s.-]*[35789]\d{1,2}[\s.-]*\d(?:[\s._\-/\u2022\u00b7()]?\d){5,8}|0[35789]\d{1,2}[\s.-]*[(\[]\s*\d{2,4}\s*[)\]][\s.-]*\d(?:[\s._\-/\u2022\u00b7()]?\d){2,6})(?=$|[^\p{L}\d])/giu

const GENERIC_INTL_PHONE_TOKEN_RE =
  /(^|[^\p{L}\d])(\+\d{1,3}[\s._\-/\u2022\u00b7()]*(?:\(\d{1,4}\)[\s._\-/\u2022\u00b7()]*)?\d(?:[\s._\-/\u2022\u00b7()]?\d){6,13})(?=$|[^\p{L}\d])/gu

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

/** Unlabeled grouped CCCD/STK/phone digit sequences. */
const GROUPED_SENSITIVE_DIGITS_RE =
  /(^|[^\p{L}\d])(\d{2,6}(?:[\s._\-/\u2022\u00b7\p{Extended_Pictographic}\p{Emoji_Modifier}\u200d]+\d{2,6}){2,6})(?=$|[^\p{L}\d])/gu

const LONG_DIGIT_RUN_RE = /(^|[^\p{L}\d])(\d{9,})(?=$|[^\p{L}\d])/gu

/** Strict DESIGN.md light semantic palette matching `apps/web/src/app/globals.css`. */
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

export interface AnnualGivingCardInput {
  readonly year: number
  readonly donorDisplayName?: string | null
  readonly totalConfirmedVnd: number
  readonly totalConfirmedCount: number
  readonly uniqueCampaignCount: number
  readonly charityTotalVnd: number
  readonly charityCount: number
  readonly charityCampaignCount: number
  readonly backingTotalVnd: number
  readonly backingCount: number
  readonly backingCampaignCount: number
  readonly hasRewardBacking: boolean
  readonly isTruncated: boolean
  readonly scannedRows: number
  readonly maxRows: number
  readonly origin?: string | null
}

export interface AnnualGivingCardPrivacyOptions {
  /** Decree 13 default: strictly `false` (in-memory only). */
  readonly showAmount?: boolean
  /** Decree 13 default: strictly `false` (in-memory only). */
  readonly showDonorName?: boolean
}

export interface AnnualGivingCardModel {
  readonly year: number
  readonly periodLabel: string
  readonly eyebrow: string
  readonly showAmount: boolean
  readonly showDonorName: boolean
  readonly displayNameLabel: string
  readonly totalConfirmedCount: number
  readonly totalConfirmedCountText: string
  readonly uniqueCampaignCount: number
  readonly uniqueCampaignCountText: string
  readonly charityCount: number
  readonly charityCampaignCount: number
  readonly charityCountSummary: string
  readonly backingCount: number
  readonly backingCampaignCount: number
  readonly backingCountSummary: string
  /** Strictly `null` when `showAmount === false` so hidden amounts never enter the rendered card. */
  readonly totalConfirmedAmountText: string | null
  /** Strictly `null` when `showAmount === false`. */
  readonly charityAmountText: string | null
  /** Strictly `null` when `showAmount === false`. */
  readonly backingAmountText: string | null
  /** Bar proportions derived from VND ONLY when `showAmount === true`, otherwise from counts. */
  readonly charityBarPercent: number
  readonly backingBarPercent: number
  readonly hasRewardBacking: boolean
  readonly isTruncated: boolean
  readonly truncationNote: string | null
  readonly refundNote: string | null
  readonly qrUrl: string
  readonly shortQrUrl: string
  readonly qrMatrix: QrMatrix
  readonly filename: string
  readonly footerLine: string
  readonly nonTaxDisclaimer: string
}

function normalizeText(raw: string): string {
  return raw
    .normalize("NFKC")
    .replace(DIGIT_COMBINING_RE, "$1")
    .replace(CONTROL_AND_INVISIBLE_RE, "")
    .replace(DASH_NORMALIZE_RE, "-")
    .replace(/\s+/g, " ")
    .trim()
}

function countDigits(value: string): number {
  let count = 0
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i)
    if (code >= 48 && code <= 57) count += 1
  }
  return count
}

function containsGvToken(text: string): boolean {
  return new RegExp(GV_DEMO_TOKEN_RE.source, "i").test(text) || new RegExp(GV_RECEIPT_TOKEN_RE.source, "i").test(text)
}

function truncateCodePoints(text: string, maxChars: number): string {
  const chars = Array.from(text)
  if (chars.length <= maxChars) return text
  return `${chars
    .slice(0, Math.max(1, maxChars - 1))
    .join("")
    .trimEnd()}…`
}

function isValidCalendarDate(year: number, month: number, day: number): boolean {
  if (month < 1 || month > 12 || day < 1 || day > 31) return false
  const date = new Date(Date.UTC(year, month - 1, day))
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day
}

function isSafeDateOrRangeCluster(raw: string): boolean {
  const compact = raw.replace(/\s+/g, "")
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

/**
 * Lookbehind-free Decree 13 PII detector for donor display names and hostnames.
 * Flags emails, `GV...` / `GV-DEMO-...` codes, Vietnamese/international phone
 * numbers, labeled CCCD/STK, grouped 9+ digit sequences, and 9+ raw digits.
 */
export function containsAnnualCardPii(raw: string): boolean {
  const text = normalizeText(raw)
  if (!text) return false

  if (text.includes("@") && new RegExp(EMAIL_TOKEN_RE.source, "u").test(text)) return true
  if (containsGvToken(text)) return true
  if (new RegExp(LABELED_ID_OR_STK_RE.source, "iu").test(text)) return true
  if (new RegExp(BRACKETED_VN_PHONE_TOKEN_RE.source, "iu").test(text)) return true
  if (new RegExp(GENERIC_INTL_PHONE_TOKEN_RE.source, "u").test(text)) return true
  if (new RegExp(GLUED_GENERIC_INTL_PHONE_TOKEN_RE.source, "u").test(text)) return true
  if (new RegExp(VN_PHONE_TOKEN_RE.source, "u").test(text)) return true
  for (const match of text.matchAll(new RegExp(GLUED_VN_PHONE_TOKEN_RE.source, "gu"))) {
    const digitStart = (match.index ?? 0) + (match[1] ?? "").length
    if (!isLetterGluedCohortDateOrYearRange(text, digitStart, match[2] ?? "")) return true
  }
  if (new RegExp(LONG_DIGIT_RUN_RE.source, "u").test(text)) return true
  if (new RegExp(GLUED_LONG_DIGIT_RUN_RE.source, "u").test(text)) return true
  if (containsGluedTwoGroupAccount(text)) return true

  const groupedRe = new RegExp(GROUPED_SENSITIVE_DIGITS_RE.source, "gu")
  for (const match of text.matchAll(groupedRe)) {
    const candidate = match[2] ?? ""
    if (countDigits(candidate) >= 9) return true
  }

  const gluedGroupedRe = new RegExp(GLUED_GROUPED_DIGITS_RE.source, "gu")
  for (const match of text.matchAll(gluedGroupedRe)) {
    const digitStart = (match.index ?? 0) + (match[1] ?? "").length
    const candidate = match[2] ?? ""
    if (!candidate || isLetterGluedCohortGroupedPattern(text, digitStart, candidate)) continue
    if (countDigits(candidate) >= 9) return true
  }

  return false
}

/**
 * Returns a scrubbed donor display name when opted in, or fails closed to
 * `ANNUAL_GIVING_CARD_FALLBACK_NAME` if empty or containing any PII / `GV...`.
 */
export function scrubAnnualCardDisplayName(raw?: string | null): string {
  if (typeof raw !== "string") return ANNUAL_GIVING_CARD_FALLBACK_NAME
  const cleaned = normalizeText(raw)
  if (!cleaned || containsAnnualCardPii(cleaned)) return ANNUAL_GIVING_CARD_FALLBACK_NAME
  return truncateCodePoints(cleaned, MAX_DISPLAY_NAME_CHARS)
}

/**
 * Sanitizes an origin strictly to `https://give.vn` (canonicalizing
 * `www.give.vn`) or a safe `https://<subdomain>.give.vn` without lookbehinds.
 */
export function sanitizeAnnualCardOrigin(origin?: string | null): string {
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
    if (containsGvToken(sub) || containsAnnualCardPii(`https://${host}`)) return CANONICAL_ORIGIN
    return `https://${host}`
  } catch {
    return CANONICAL_ORIGIN
  }
}

/**
 * Strict Public-Only QR Allowlist for the Annual Giving Journey Card:
 * Returns `true` ONLY for `https://[safe-sub.]give.vn/minh-bach` with zero
 * query parameters, zero hash fragments (including bare `#`), zero credentials,
 * and zero ports.
 */
export function isAllowedAnnualCardQrUrl(url: string): boolean {
  if (typeof url !== "string" || !url.trim() || url.includes("#") || url.includes("?")) return false
  try {
    const parsed = new URL(url)
    if (parsed.protocol !== "https:") return false
    if (parsed.username !== "" || parsed.password !== "" || parsed.port !== "") return false
    const host = parsed.hostname.toLowerCase()
    const allowedOrigin = host === "give.vn" ? CANONICAL_ORIGIN : sanitizeAnnualCardOrigin(parsed.origin)
    if (parsed.origin.toLowerCase() !== allowedOrigin) return false
    return parsed.pathname === "/minh-bach" && parsed.search === "" && parsed.hash === ""
  } catch {
    return false
  }
}

function safeNonNegativeInt(value: unknown): number {
  const num = typeof value === "number" ? value : Number(value ?? 0)
  if (!Number.isFinite(num) || num <= 0) return 0
  return Math.min(Math.trunc(num), Number.MAX_SAFE_INTEGER)
}

function sharePercent(part: number, total: number): number {
  if (!(part > 0) || !(total > 0)) return 0
  return Math.min(100, Math.round((part / total) * 100))
}

/** Clean ASCII PNG filename with zero PII and zero U+2014 em-dashes. */
export function buildAnnualGivingCardFilename(year: number): string {
  const safeYear =
    Number.isInteger(year) && year >= ANNUAL_GIVING_CARD_MIN_YEAR && year <= ANNUAL_GIVING_CARD_MAX_YEAR ? year : "nam"
  return `give-hanh-trinh-se-chia-${safeYear}.png`
}

/**
 * Pure builder for the "Thẻ hành trình sẻ chia năm YYYY" view model.
 *
 * Returns `null` when `year` is out of range or `totalConfirmedCount <= 0`.
 * Strictly keeps both `showAmount` and `showDonorName` OFF unless explicitly
 * passed as `true`.
 */
export function buildAnnualGivingCardModel(
  input: AnnualGivingCardInput,
  options?: AnnualGivingCardPrivacyOptions
): AnnualGivingCardModel | null {
  if (
    !Number.isInteger(input.year) ||
    input.year < ANNUAL_GIVING_CARD_MIN_YEAR ||
    input.year > ANNUAL_GIVING_CARD_MAX_YEAR
  ) {
    return null
  }

  const totalConfirmedCount = safeNonNegativeInt(input.totalConfirmedCount)
  if (totalConfirmedCount <= 0) return null

  const showAmount = options?.showAmount === true
  const showDonorName = options?.showDonorName === true

  const uniqueCampaignCount = Math.max(1, safeNonNegativeInt(input.uniqueCampaignCount))
  const charityCount = safeNonNegativeInt(input.charityCount)
  const charityCampaignCount = safeNonNegativeInt(input.charityCampaignCount)
  const backingCount = safeNonNegativeInt(input.backingCount)
  const backingCampaignCount = safeNonNegativeInt(input.backingCampaignCount)
  const totalConfirmedVnd = safeNonNegativeInt(input.totalConfirmedVnd)
  const charityTotalVnd = safeNonNegativeInt(input.charityTotalVnd)
  const backingTotalVnd = safeNonNegativeInt(input.backingTotalVnd)

  const scannedRows = safeNonNegativeInt(input.scannedRows)
  const maxRows = Math.max(1, safeNonNegativeInt(input.maxRows))
  const isTruncated = input.isTruncated === true
  const hasRewardBacking = input.hasRewardBacking === true || backingCount > 0

  const safeOrigin = sanitizeAnnualCardOrigin(input.origin)
  const qrUrl = `${safeOrigin}/minh-bach`
  if (!isAllowedAnnualCardQrUrl(qrUrl)) return null

  let qrHost = "give.vn"
  try {
    qrHost = new URL(qrUrl).host
  } catch {
    qrHost = "give.vn"
  }

  // When `showAmount` is OFF, bar proportions come from counts ONLY so hidden VND
  // totals cannot be inferred from the stacked bar width. Clamp non-zero dual
  // splits to 1..99 so extreme ratios never erase a visible category.
  const barCharityBasis = showAmount ? charityTotalVnd : charityCount
  const barBackingBasis = showAmount ? backingTotalVnd : backingCount
  const barTotalBasis = barCharityBasis + barBackingBasis
  let charityBarPercent = 0
  let backingBarPercent = 0
  if (barCharityBasis > 0 && barBackingBasis > 0) {
    charityBarPercent = Math.min(99, Math.max(1, sharePercent(barCharityBasis, barTotalBasis)))
    backingBarPercent = 100 - charityBarPercent
  } else if (barCharityBasis > 0) {
    charityBarPercent = 100
  } else if (barBackingBasis > 0) {
    backingBarPercent = 100
  }

  return {
    year: input.year,
    periodLabel: `01/01/${input.year} - 31/12/${input.year} (Giờ VN)`,
    eyebrow: ANNUAL_GIVING_CARD_EYEBROW,
    showAmount,
    showDonorName,
    displayNameLabel: showDonorName
      ? scrubAnnualCardDisplayName(input.donorDisplayName)
      : ANNUAL_GIVING_CARD_FALLBACK_NAME,
    totalConfirmedCount,
    totalConfirmedCountText: `${COUNT_FMT.format(totalConfirmedCount)} lượt`,
    uniqueCampaignCount,
    uniqueCampaignCountText: `${COUNT_FMT.format(uniqueCampaignCount)} chiến dịch / dự án`,
    charityCount,
    charityCampaignCount,
    charityCountSummary: `${COUNT_FMT.format(charityCount)} lượt · ${COUNT_FMT.format(charityCampaignCount)} chiến dịch`,
    backingCount,
    backingCampaignCount,
    backingCountSummary: `${COUNT_FMT.format(backingCount)} lượt · ${COUNT_FMT.format(backingCampaignCount)} dự án`,
    totalConfirmedAmountText: showAmount ? formatVnd(totalConfirmedVnd) : null,
    charityAmountText: showAmount ? formatVnd(charityTotalVnd) : null,
    backingAmountText: showAmount ? formatVnd(backingTotalVnd) : null,
    charityBarPercent,
    backingBarPercent,
    hasRewardBacking,
    isTruncated,
    truncationNote: isTruncated
      ? `Tạm tính từ ${COUNT_FMT.format(scannedRows)} lượt gần nhất (chạm giới hạn ${COUNT_FMT.format(maxRows)} dòng).`
      : null,
    refundNote: showAmount && hasRewardBacking ? ANNUAL_GIVING_CARD_REFUND_NOTE : null,
    qrUrl,
    shortQrUrl: `${qrHost}/minh-bach`,
    qrMatrix: encodeQrMatrix(qrUrl),
    filename: buildAnnualGivingCardFilename(input.year),
    footerLine: ANNUAL_GIVING_CARD_FOOTER_LINE,
    nonTaxDisclaimer: ANNUAL_GIVING_CARD_NON_TAX_DISCLAIMER,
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
  fontSize = 21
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
  const markSize = 40
  const gap = 10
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
    primaryText: string
    secondaryText: string | null
    sansFont: string
  }
) {
  ctx.fillStyle = opts.dotColor
  ctx.beginPath()
  ctx.arc(opts.x + 7, opts.y + 13, 7, 0, Math.PI * 2)
  ctx.fill()

  ctx.textAlign = "left"
  ctx.textBaseline = "top"
  ctx.font = `600 21px ${opts.sansFont}`
  ctx.fillStyle = CARD_COLORS.text
  ctx.fillText(opts.label, opts.x + 24, opts.y, opts.width - 24)

  ctx.font = `700 28px ${opts.sansFont}`
  ctx.fillStyle = opts.secondaryText ? opts.dotColor : CARD_COLORS.text
  ctx.fillText(opts.primaryText, opts.x + 24, opts.y + 30, opts.width - 24)

  if (opts.secondaryText) {
    ctx.font = `500 19px ${opts.sansFont}`
    ctx.fillStyle = CARD_COLORS.muted
    ctx.fillText(opts.secondaryText, opts.x + 24, opts.y + 66, opts.width - 24)
  }
}

/**
 * Renders the 1080x1080 "Thẻ hành trình sẻ chia năm YYYY" PNG card onto
 * `canvas`. Returns `false` if no 2D context is available or the QR URL fails
 * the strict public-only allowlist.
 */
export function renderAnnualGivingCardCanvas(canvas: HTMLCanvasElement, model: AnnualGivingCardModel): boolean {
  if (!isAllowedAnnualCardQrUrl(model.qrUrl)) return false
  const size = ANNUAL_GIVING_CARD_SIZE
  canvas.width = size
  canvas.height = size
  const ctx = canvas.getContext("2d")
  if (!ctx) return false

  const sansFont = resolveCanvasSansFont()
  const padX = 68
  const contentW = size - padX * 2

  // Background + top semantic brand rule
  ctx.fillStyle = CARD_COLORS.bg
  ctx.fillRect(0, 0, size, size)
  ctx.fillStyle = CARD_COLORS.primary
  ctx.fillRect(0, 0, size, 16)

  // Header row: eyebrow pill + year pill + Give mark
  const headerY = 52
  const eyebrowW = drawPill(ctx, model.eyebrow, padX, headerY, CARD_COLORS.primarySoft, CARD_COLORS.primary, sansFont)
  drawPill(ctx, `NĂM ${model.year}`, padX + eyebrowW + 14, headerY, CARD_COLORS.surface, CARD_COLORS.muted, sansFont)
  drawGiveMark(ctx, size - padX, headerY + 2, sansFont)

  // Hero banner
  const heroY = 124
  const heroH = 168
  fillRoundedRect(ctx, padX, heroY, contentW, heroH, 12, CARD_COLORS.primarySoft)

  ctx.textAlign = "left"
  ctx.textBaseline = "top"
  ctx.font = `500 22px ${sansFont}`
  ctx.fillStyle = CARD_COLORS.muted
  ctx.fillText(`Thẻ hành trình sẻ chia năm ${model.year}`, padX + 36, heroY + 26, contentW - 72)

  ctx.font = `700 44px ${sansFont}`
  ctx.fillStyle = CARD_COLORS.text
  const nameLine = wrapCanvasLines(ctx, model.displayNameLabel, contentW - 72, 1)[0] ?? model.displayNameLabel
  ctx.fillText(nameLine, padX + 36, heroY + 62, contentW - 72)

  ctx.font = `600 21px ${sansFont}`
  ctx.fillStyle = CARD_COLORS.primary
  const periodLine = `${model.periodLabel} · Chỉ tính khoản đã đối soát`
  ctx.fillText(periodLine, padX + 36, heroY + 120, contentW - 72)

  // Two-column main area
  const bodyY = 324
  const bodyH = 562
  const gap = 28
  const leftW = 560
  const rightW = contentW - leftW - gap
  const rightX = padX + leftW + gap

  // Left summary card
  fillRoundedRect(ctx, padX, bodyY, leftW, bodyH, 12, CARD_COLORS.surface, CARD_COLORS.border, 2)
  const lx = padX + 34
  const lw = leftW - 68

  ctx.textAlign = "left"
  ctx.textBaseline = "top"

  if (model.totalConfirmedAmountText !== null) {
    ctx.font = `500 22px ${sansFont}`
    ctx.fillStyle = CARD_COLORS.muted
    ctx.fillText("Tổng đóng góp đã đối soát", lx, bodyY + 32, lw)

    ctx.font = `700 50px ${sansFont}`
    ctx.fillStyle = CARD_COLORS.primary
    ctx.fillText(model.totalConfirmedAmountText, lx, bodyY + 68, lw)

    ctx.font = `600 22px ${sansFont}`
    ctx.fillStyle = CARD_COLORS.text
    ctx.fillText(`${model.totalConfirmedCountText} · ${model.uniqueCampaignCountText}`, lx, bodyY + 134, lw)
  } else {
    ctx.font = `500 21px ${sansFont}`
    ctx.fillStyle = CARD_COLORS.muted
    ctx.fillText(ANNUAL_GIVING_CARD_HIDDEN_AMOUNT_HEADING, lx, bodyY + 32, lw)

    ctx.font = `700 54px ${sansFont}`
    ctx.fillStyle = CARD_COLORS.primary
    ctx.fillText(model.totalConfirmedCountText, lx, bodyY + 66, lw)

    ctx.font = `600 23px ${sansFont}`
    ctx.fillStyle = CARD_COLORS.text
    ctx.fillText(`đã đối soát · ${model.uniqueCampaignCountText}`, lx, bodyY + 134, lw)
  }

  // Divider inside left card
  const divY = bodyY + 188
  ctx.strokeStyle = CARD_COLORS.border
  ctx.lineWidth = 2
  ctx.beginPath()
  ctx.moveTo(lx, divY)
  ctx.lineTo(lx + lw, divY)
  ctx.stroke()

  // Split breakdown: Charity (Give) & Reward Backing (Back)
  drawSplitRow(ctx, {
    x: lx,
    y: divY + 26,
    width: lw,
    dotColor: CARD_COLORS.primary,
    label: "Chiến dịch từ thiện (Give)",
    primaryText: model.charityAmountText ?? model.charityCountSummary,
    secondaryText: model.charityAmountText ? model.charityCountSummary : null,
    sansFont,
  })

  drawSplitRow(ctx, {
    x: lx,
    y: divY + (model.charityAmountText ? 128 : 112),
    width: lw,
    dotColor: CARD_COLORS.accent,
    label: "Dự án sáng tạo (Back)",
    primaryText: model.backingAmountText ?? model.backingCountSummary,
    secondaryText: model.backingAmountText ? model.backingCountSummary : null,
    sansFont,
  })

  // Horizontal stacked proportion bar (count-based when amount hidden!)
  const hasBothNotes = Boolean(model.truncationNote && model.refundNote)
  const barY = divY + 236
  const barH = 14
  fillRoundedRect(ctx, lx, barY, lw, barH, 6, CARD_COLORS.border)
  if (model.charityBarPercent > 0 && model.backingBarPercent > 0) {
    const charityBarW = Math.min(lw - 10, Math.max(10, Math.round((lw * model.charityBarPercent) / 100)))
    const backingBarW = lw - charityBarW
    fillRoundedRect(ctx, lx, barY, charityBarW, barH, 6, CARD_COLORS.primary)
    fillRoundedRect(ctx, lx + charityBarW, barY, backingBarW, barH, 6, CARD_COLORS.accent)
  } else if (model.charityBarPercent > 0) {
    fillRoundedRect(ctx, lx, barY, lw, barH, 6, CARD_COLORS.primary)
  } else if (model.backingBarPercent > 0) {
    fillRoundedRect(ctx, lx, barY, lw, barH, 6, CARD_COLORS.accent)
  }

  // Trust / caveat strip at bottom of left card (shows BOTH caveats when applicable)
  const noteH = hasBothNotes ? 86 : 60
  const noteY = bodyY + bodyH - (hasBothNotes ? 102 : 86)
  if (model.truncationNote && model.refundNote) {
    fillRoundedRect(ctx, lx, noteY, lw, noteH, 8, CARD_COLORS.warningSoft, CARD_COLORS.warning, 1.5)
    ctx.font = `600 16px ${sansFont}`
    ctx.fillStyle = CARD_COLORS.warning
    const truncLine = wrapCanvasLines(ctx, model.truncationNote, lw - 24, 2)
    let ty = noteY + 10
    for (const line of truncLine) {
      ctx.fillText(line, lx + 12, ty)
      ty += 20
    }
    ctx.font = `500 15px ${sansFont}`
    ctx.fillStyle = CARD_COLORS.muted
    const refundLine = wrapCanvasLines(ctx, model.refundNote, lw - 24, 1)[0] ?? model.refundNote
    ctx.fillText(refundLine, lx + 12, Math.min(ty + 4, noteY + noteH - 22))
  } else if (model.truncationNote) {
    fillRoundedRect(ctx, lx, noteY, lw, noteH, 8, CARD_COLORS.warningSoft, CARD_COLORS.warning, 1.5)
    ctx.font = `600 17px ${sansFont}`
    ctx.fillStyle = CARD_COLORS.warning
    const noteLines = wrapCanvasLines(ctx, model.truncationNote, lw - 24, 2)
    noteLines.forEach((line, idx) => {
      ctx.fillText(line, lx + 12, noteY + (noteLines.length === 1 ? 21 : 10 + idx * 21))
    })
  } else if (model.refundNote) {
    fillRoundedRect(ctx, lx, noteY, lw, noteH, 8, CARD_COLORS.bg, CARD_COLORS.border, 1.5)
    ctx.font = `500 17px ${sansFont}`
    ctx.fillStyle = CARD_COLORS.muted
    const noteLines = wrapCanvasLines(ctx, model.refundNote, lw - 24, 2)
    noteLines.forEach((line, idx) => {
      ctx.fillText(line, lx + 12, noteY + (noteLines.length === 1 ? 21 : 10 + idx * 21))
    })
  } else {
    ctx.font = `600 19px ${sansFont}`
    ctx.fillStyle = CARD_COLORS.primary
    ctx.fillText("✓", lx, noteY + 18)
    ctx.fillStyle = CARD_COLORS.text
    ctx.fillText("Không lộ mã đối chiếu hay thông tin cá nhân", lx + 26, noteY + 18, lw - 26)
  }

  // Right QR card (strictly public `${safeOrigin}/minh-bach`)
  fillRoundedRect(ctx, rightX, bodyY, rightW, bodyH, 12, CARD_COLORS.bg, CARD_COLORS.border, 2)
  const qrBoxSize = 276
  const qrX = Math.floor(rightX + (rightW - qrBoxSize) / 2)
  const qrY = bodyY + 46

  fillRoundedRect(ctx, qrX - 10, qrY - 10, qrBoxSize + 20, qrBoxSize + 20, 8, "#FFFFFF", CARD_COLORS.border, 2)
  drawQrMatrix(ctx, model.qrMatrix, qrX, qrY, qrBoxSize)

  const qrCenterX = rightX + rightW / 2
  ctx.textAlign = "center"
  ctx.textBaseline = "top"
  ctx.font = `700 24px ${sansFont}`
  ctx.fillStyle = CARD_COLORS.text
  ctx.fillText("Quét để xem minh bạch", qrCenterX, qrY + qrBoxSize + 36, rightW - 36)

  ctx.font = `600 20px ${sansFont}`
  ctx.fillStyle = CARD_COLORS.primary
  const urlLine = wrapCanvasLines(ctx, model.shortQrUrl, rightW - 36, 1)[0] ?? model.shortQrUrl
  ctx.fillText(urlLine, qrCenterX, qrY + qrBoxSize + 74, rightW - 36)

  ctx.font = `400 18px ${sansFont}`
  ctx.fillStyle = CARD_COLORS.muted
  ctx.fillText("Chỉ mở sổ cái công khai", qrCenterX, qrY + qrBoxSize + 122, rightW - 36)
  ctx.fillText("Không phải mã chuyển tiền", qrCenterX, qrY + qrBoxSize + 148, rightW - 36)

  // Footer with non-tax-invoice disclaimer (#1208) and Decree 13 note
  const footerY = 924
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
  const disclaimerLines = wrapCanvasLines(ctx, model.nonTaxDisclaimer, contentW, 2)
  disclaimerLines.forEach((line, idx) => {
    ctx.fillText(line, size / 2, footerY + 56 + idx * 24)
  })
  ctx.textAlign = "left"

  return true
}
