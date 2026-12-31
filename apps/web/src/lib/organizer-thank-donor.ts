import type { CampaignType } from "./campaigns"
import { resolveCanvasSansFont, wrapCanvasLines } from "./canvas-cards"
import { formatVnd } from "./format"
import { CANONICAL_GIVE_SHARE_ORIGIN, sanitizeGiveShareOrigin } from "./give-share-origin"
import { detectTextPiiKinds, stripUnlabeledCurrencyAmounts } from "./pii-guard"
import { SLUG_PATTERN } from "./slug"

/**
 * Pure, client-safe & SSR-safe model, caption, and Canvas 2D renderer for the
 * organizer 1-tap "Cảm ơn người ủng hộ" 1080x1080 PNG card & Zalo/Facebook
 * caption on `/quan-ly/chien-dich/[id]/nguoi-ung-ho` (Give v123D, DOS/Give#1638).
 *
 * Security, Decree 13/2023 zero-PII, and zero-spend invariants:
 * - Zero server-only, Node, Supabase, or AI SDK imports; 0 VND AI Gateway spend.
 * - Lookbehind-free regexes inside this module; loaded lazily behind
 *   `ThankDonorButton`'s `next/dynamic({ ssr: false })` boundary so it stays
 *   out of the initial route JS bundle.
 * - Zero U+2014 em-dashes in rendered PNGs, model copy, or captions.
 * - Type-level exclusion of `GV...` reference codes, bank account numbers,
 *   phones, emails, contributor user IDs, and shipping addresses.
 * - Anonymous donors are unconditionally forced to `"Người ủng hộ ẩn danh"`;
 *   `donorName` is ignored when `isAnonymous === true`.
 * - Optional `hideAmount` toggle removes all VND figures from both the PNG
 *   card and the caption.
 * - Private/draft/invalid/PII-like slugs never leak into share URLs or filenames.
 */

export const ORGANIZER_THANK_DONOR_DIMENSIONS = { width: 1080, height: 1080 } as const
export const ORGANIZER_THANK_DONOR_ANONYMOUS_NAME = "Người ủng hộ ẩn danh"
export const ORGANIZER_THANK_DONOR_FALLBACK_NAME = "Người ủng hộ"
export const ORGANIZER_THANK_DONOR_FALLBACK_CAMPAIGN = "chiến dịch trên Give"
export const ORGANIZER_THANK_DONOR_HEADLINE = "Cảm ơn bạn đã chung tay!"
export const ORGANIZER_THANK_DONOR_SUBHEADLINE = "Ban tổ chức trân trọng cảm ơn sự đồng hành quý báu của bạn."
export const ORGANIZER_THANK_DONOR_HIDDEN_AMOUNT_NOTE = "Số tiền được ẩn để bảo vệ quyền riêng tư"
export const ORGANIZER_THANK_DONOR_PRIVACY_NOTE = "Không chứa mã giao dịch, số tài khoản hay thông tin liên hệ"
export const ORGANIZER_THANK_DONOR_FOOTER_TRUST = "0% phí nền tảng · Sao kê đối chiếu ngân hàng · Give không giữ tiền"
export const ORGANIZER_THANK_DONOR_TRIGGER_LABEL = "Cảm ơn người ủng hộ"
export const ORGANIZER_THANK_DONOR_COPY_LABEL = "Chép lời cảm ơn Zalo / FB"
export const ORGANIZER_THANK_DONOR_TOAST_LABEL = "lời cảm ơn gửi Zalo / Facebook"

const MAX_RAW_INPUT_CHARS = 500
const MAX_DONOR_NAME_CHARS = 60
const MAX_CAMPAIGN_TITLE_CHARS = 110
const MAX_SLUG_LENGTH = 80
const MAX_FILENAME_SLUG_LENGTH = 48
const VIETNAM_OFFSET_MS = 7 * 60 * 60 * 1000

/** DESIGN.md light semantic palette for 1080x1080 Zalo/Facebook PNG cards. */
const COLORS = {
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

// Whitespace controls become spaces; zero-width/bidi/non-whitespace controls are DELETED
// so obfuscated tokens like "GV\u200b7K3M9P" or "S\u200bT\u200bK 1234" collapse and get caught.
const WHITESPACE_CONTROL_RE = /[\u0009-\u000D\u0085]/g
const INVISIBLE_DELETE_RE =
  /[\u0000-\u0008\u000E-\u001F\u007F-\u0084\u0086-\u009F\u00AD\u034F\u061C\u180E\u200B-\u200F\u202A-\u202E\u2060-\u2069\uFEFF\uE000-\uF8FF]/g
const EM_DASH_RE = /\u2014/g
const TYPO_DASH_RE = /[\u2010-\u2015\u2212]/g

// Lookbehind-free GV reference code detectors & scrubbers (contiguous + separator-split).
const GV_DEMO_CODE_SRC =
  "(^|[^\\p{L}0-9])GV[-\\u2010-\\u2015\\u2212\\s._]+DEMO[-\\u2010-\\u2015\\u2212\\s._]+[A-Z0-9]{2,12}(?![\\p{L}0-9])"
const GV_RECEIPT_CODE_SRC =
  "(^|[^\\p{L}0-9])GV(?:[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{6,10}|(?=[A-Z0-9]*\\d)[A-Z0-9]{6,10})(?![\\p{L}0-9])"
const GV_SEPARATED_CANDIDATE_RE =
  /(^|[^\p{L}0-9])GV([\s.\-]{1,2})([A-Za-z0-9](?:[\s.\-]?[A-Za-z0-9]){5,11})(?![\p{L}0-9])/giu
const CROCKFORD_BODY_RE = /^[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{6,10}$/

// Lookbehind-free PII scrubbing patterns (email, phones, landlines, CCCD/CMND, bank accounts).
const EMAIL_SCRUB_RE = /(^|[^A-Za-z0-9._%+-])[A-Za-z0-9._%+-]+@(?:[A-Za-z0-9-]+\.)+[A-Za-z]{2,}/g
const LABELED_ACCOUNT_OR_ID_RE =
  /(^|[^\p{L}0-9])(?:số\s+tài\s+khoản|so\s+tai\s+khoan|tài\s+khoản|tai\s+khoan|số\s*tk|so\s*tk|sotk|stk|cccd|cmnd|tk|acc)(?:\s*[:#.\-=/,])?\s*\d(?:[\s.-]{0,3}\d){6,19}(?![A-Za-z0-9])/giu
const LABELED_PHONE_RE =
  /(^|[^\p{L}0-9])(?:số\s+điện\s+thoại|so\s+dien\s+thoai|điện\s+thoại|dien\s+thoai|đtdđ|dtdd|sđt|sdt|đt|dt|tel|phone|hotline|zalo)(?:\s*[:#.\-=/,])?\s*(?:\+?84[\s.-]{0,3}|0)?\d(?:[\s.-]{0,3}\d){6,14}(?![A-Za-z0-9])/giu
const BRACKETED_PHONE_RE =
  /(?:[(\[]\s*(?:\+?84[\s.-]*0?|0)[235789]\d{0,2}\s*[)\]]|[(\[]\s*\+?84\s*[)\]][\s.-]*[(\[]?\s*0?[235789]\d{0,2}\s*[)\]]?)[\s.-]{0,3}\d(?:[\s.-]{0,3}\d){5,8}(?![A-Za-z0-9])/g
// Allows multi-char separators (" - ") and 10- or 11-digit mobile numbers starting with 0[35789].
const VN_MOBILE_OR_LANDLINE_RE =
  /(^|[^A-Za-z0-9.,/])(?:\+?84[\s.-]{0,3}|0)(?:[35789]\d(?:[\s.-]{0,3}\d){7,8}|2\d(?:[\s.-]{0,3}\d){8})(?![A-Za-z0-9]|[\s.-]\d)/g
// Glued-digit variants: catches phones/accounts immediately after a letter, "/", or ","
// (e.g. "Minh0912345678", "VCB19034567890123", "STK/19034567890123", "VCB,19034567890123").
const GLUED_VN_PHONE_RE =
  /(^|[^\d])((?:\+?84[\s.-]{0,3}|0)(?:[35789]\d(?:[\s.-]{0,3}\d){7,8}|2\d(?:[\s.-]{0,3}\d){8}))(?!\d)/g
const GLUED_LONG_ACCOUNT_RE = /(^|[^\d])(\d(?:[\s.-]{0,3}\d){8,19})(?!\d)/g
const GROUPED_OR_CONTIGUOUS_ACCOUNT_RE = /(^|[^A-Za-z0-9.,/])(\d(?:[\s.-]{0,3}\d){7,19})(?![A-Za-z0-9]|[.,/-]\d)/g
const DOTTED_VND_AMOUNT_RE = /^[1-9]\d{0,2}(?:\.\d{3})+$/
const CALENDAR_DATE_DMY_RE = /^(?:0?[1-9]|[12]\d|3[01])[-.](?:0?[1-9]|1[0-2])[-.](?:19|20)\d{2}$/
const CALENDAR_DATE_YMD_RE = /^(?:19|20)\d{2}[-.](?:0?[1-9]|1[0-2])[-.](?:0?[1-9]|[12]\d|3[01])$/
const UNFORMATTED_CURRENCY_SUFFIX_RE = /^[ \t]*(?:₫|(?:đồng|vn[dđ]|đ)(?![\p{L}0-9]))/iu
// Lookbehind-free benign range & PII-prefix guards (keeps school years, dates, and VND ranges intact).
const BENIGN_DATE_RANGE_RE =
  /(^|[^\p{L}0-9/.,])((?:(?:0?[1-9]|[12]\d|3[01])[./-](?:0?[1-9]|1[0-2])[./-](?:19|20)\d{2}|(?:19|20)\d{2}[./-](?:0?[1-9]|1[0-2])[./-](?:0?[1-9]|[12]\d|3[01]))\s*-\s*(?:(?:0?[1-9]|[12]\d|3[01])[./-](?:0?[1-9]|1[0-2])[./-](?:19|20)\d{2}|(?:19|20)\d{2}[./-](?:0?[1-9]|1[0-2])[./-](?:0?[1-9]|[12]\d|3[01])))(?![\p{L}0-9]|[./-]\d)/gu
const BENIGN_YEAR_WITH_DOTTED_NUM_RE =
  /(^|[^\p{L}0-9/.,])((?:19|20)\d{2}(?:\s+-\s+|\s+)[1-9]\d{0,2}(?:\.\d{3})+)(?![\p{L}0-9]|[.,/-]\d)/gu
const BENIGN_YEAR_WITH_COUNT_RE =
  /(^|[^\p{L}0-9/.,])((?:19|20)\d{2}(?:\s+-\s+|\s+)[1-9]\d{2,4})(?=\s+(?:phần|phan|suất|suat|em|học\s+sinh|hoc\s+sinh|trẻ|tre|bé|be|hộ|ho|gia\s+đình|gia\s+dinh|người|nguoi|quyển|quyen|cuốn|cuon|bộ|bo|chiếc|chiec|cây|cay|thùng|thung|túi|tui|gói|goi|bữa|bua|áo|ao|sách|sach|món|mon|lượt|luot|đồng|dong|vn[dđ]|đ)(?![\p{L}0-9]))/giu
const BENIGN_YEAR_RANGE_RE = /(^|[^\p{L}0-9/.,])((?:19|20)\d{2})\s*-\s*((?:19|20)\d{2})(?![\p{L}0-9]|-\d|\.\d)/gu
const BENIGN_DOTTED_VND_RANGE_RE =
  /(^|[^\p{L}0-9/.,])([1-9]\d{0,2}(?:\.\d{3})+\s*-\s*[1-9]\d{0,2}(?:\.\d{3})+)(?![\p{L}0-9]|[.,/-]\d)/gu
const BENIGN_RANGE_PII_PREFIX_RE =
  /(?:^|[^\p{L}0-9])(?:số\s+tài\s+khoản|so\s+tai\s+khoan|tài\s+khoản|tai\s+khoan|số\s*tk|so\s*tk|sotk|stk|tk|acc|cccd|cmnd|số\s+điện\s+thoại|so\s+dien\s+thoai|điện\s+thoại|dien\s+thoai|đtdđ|dtdd|sđt|sdt|đt|dt|tel|phone|hotline|zalo|liên\s+hệ|lh|vcb|vietcombank|tcb|techcombank|bidv|mbbank|mb|acb|vpbank|tpbank|vietinbank|agribank|sacombank)(?:\s*[:#.\-=])?\s*$/iu
const SLUG_BENIGN_YEAR_RANGE_RE = /(^|-)((?:19|20)\d{2})-((?:19|20)\d{2})(?=$|-[a-z]|-\d{1,3}(?:[a-z]|-[a-z]|$))/gi
const SLUG_PII_PREFIX_RE =
  /(?:^|-)(?:so-tai-khoan|tai-khoan|so-tk|tk|acc|dt|tel|phone|hotline|zalo|lien-he|lh|stk|sotk|sdt|dtdd|cccd|cmnd|vcb|vietcombank|tcb|techcombank|bidv|mb-bank|mbbank|mb|acb|vpbank|tpbank|vietinbank|agribank|sacombank)-$/i
const FALLBACK_EMAIL_FRAGMENT_RE = /(^|\s)\S*@\S*/g
const FALLBACK_LONG_DIGITS_RE = /\+?\d(?:[\s.-]{0,3}\d){6,}/g
const EMPTY_BRACKETS_RE = /[([\uFF08]\s*[:.,\-\u2013·|/]*\s*[)\]\uFF09]/g
const ORPHAN_LABEL_RE =
  /(^|[\s\-\u2013,:;|/•·])(?:email|số\s+tài\s+khoản|so\s+tai\s+khoan|tài\s+khoản|tai\s+khoan|số\s*tk|so\s*tk|sotk|stk|cccd|cmnd|đtdđ|dtdd|sđt|sdt|đt|dt|tel|phone|hotline|zalo|liên\s+hệ|lh)(?:\s*[:#.\-=])?\s*$/iu
const LEADING_SEP_RE = /^[\s\-\u2013,:;|/•·]+/u
const TRAILING_SEP_RE = /[\s\-\u2013,:;|/•·]+$/u
const ISO_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})(?:[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}(?::?\d{2})?))?$/i

/**
 * Strictly zero-PII input accepted by `buildOrganizerThankDonorModel`.
 * Reference codes (`GV...`), bank accounts, phones, emails, user IDs, and
 * shipping addresses are excluded at the type level.
 */
export interface OrganizerThankDonorInput {
  readonly campaignTitle: string
  readonly campaignSlug?: string | null
  readonly campaignType: CampaignType
  /** When false/omitted, share URL and filename omit `campaignSlug` so private/draft slugs never leak. */
  readonly campaignIsPublic?: boolean
  /** Ignored unconditionally when `isAnonymous === true`. */
  readonly donorName?: string | null
  readonly isAnonymous: boolean
  /** Confirmed net received VND amount (`received_amount - refunded_amount`). */
  readonly amountVnd: number
  /** Optional ISO timestamp of when the contribution/pledge was created (`DD/MM/YYYY` in `Asia/Ho_Chi_Minh`). */
  readonly dateIso?: string | null
  readonly origin?: string | null
}

export interface OrganizerThankDonorOptions {
  /** When true, strictly omits all VND figures from both the PNG card and caption. */
  readonly hideAmount?: boolean
}

export interface OrganizerThankDonorModel {
  readonly campaignType: CampaignType
  readonly typeBadge: string
  readonly headline: string
  readonly subheadline: string
  readonly donorName: string
  readonly isAnonymous: boolean
  readonly campaignTitle: string
  readonly amountLabel: string
  readonly amountText: string | null
  readonly hideAmount: boolean
  readonly hiddenAmountNote: string
  readonly dateLabel: string
  readonly dateText: string | null
  readonly privacyNote: string
  readonly footerTrustLine: string
  readonly shareUrl: string
  readonly displayUrl: string
  readonly filename: string
  readonly caption: string
}

function stripWithPrefix(input: string, source: string, flags: string): { text: string; changed: boolean } {
  const re = new RegExp(source, flags)
  let changed = false
  const text = input.replace(re, (_full, prefix: string) => {
    changed = true
    return `${prefix} `
  })
  return { text, changed }
}

function stripRegexWithPrefix(input: string, regex: RegExp): { text: string; changed: boolean } {
  return stripWithPrefix(input, regex.source, regex.flags)
}

function isSeparatedGvCodeBody(sep: string, body: string): boolean {
  const compact = body.replace(/[\s.\-]+/g, "").toUpperCase()
  if (compact.length < 6 || compact.length > 10) return false
  if (compact.startsWith("DEMO")) return true
  const hasWhitespace = /\s/.test(body)
  const hasDigit = /\d/.test(compact)
  if (hasDigit) {
    // Reject Vietnamese phrases like "GV lop 5A" where the first whitespace-separated token is letters only.
    if (hasWhitespace) {
      const firstToken = body.trim().split(/[\s.\-]+/)[0] ?? ""
      return /\d/.test(firstToken) || (CROCKFORD_BODY_RE.test(compact) && (body.match(/\d/g)?.length ?? 0) >= 2)
    }
    return true
  }
  // All-letter body: only treat as a code when directly dash/dot-joined (e.g. "GV-ABCDEFGH") and uppercase.
  return !hasWhitespace && sep !== " " && /^[A-Z.\-]+$/.test(body) && CROCKFORD_BODY_RE.test(compact)
}

function stripSeparatedGvCodes(input: string): { text: string; changed: boolean } {
  const re = new RegExp(GV_SEPARATED_CANDIDATE_RE.source, GV_SEPARATED_CANDIDATE_RE.flags)
  let changed = false
  const text = input.replace(re, (full, prefix: string, sep: string, body: string) => {
    if (!isSeparatedGvCodeBody(sep, body)) return full
    changed = true
    return `${prefix} `
  })
  return { text, changed }
}

function isExemptNumericRun(candidate: string, afterText: string, contextBefore: string): boolean {
  if (DOTTED_VND_AMOUNT_RE.test(candidate)) return true
  if (CALENDAR_DATE_DMY_RE.test(candidate) || CALENDAR_DATE_YMD_RE.test(candidate)) return true
  // Preserve unformatted >=100M VND amounts (e.g. "150000000 đ") only when `pii-guard`'s
  // `stripUnlabeledCurrencyAmounts` itself explicitly exempts this exact occurrence.
  if (/^[1-9]\d{8,11}$/.test(candidate)) {
    const suffixMatch = UNFORMATTED_CURRENCY_SUFFIX_RE.exec(afterText)
    if (suffixMatch) {
      const exactWithCurrency = `${candidate}${suffixMatch[0]}`
      const sample = `${contextBefore}${exactWithCurrency}`
      if (!stripUnlabeledCurrencyAmounts(sample).includes(exactWithCurrency)) {
        return true
      }
    }
  }
  return false
}

function shieldBenignRanges(text: string): { text: string; restore: (value: string) => string } {
  const tokens: { placeholder: string; original: string }[] = []
  let output = text

  const shieldByRegex = (regex: RegExp) => {
    output = output.replace(
      new RegExp(regex.source, regex.flags),
      (full, prefix: string, range: string, offset: number) => {
        const before = output.slice(Math.max(0, offset + prefix.length - 48), offset + prefix.length)
        if (BENIGN_RANGE_PII_PREFIX_RE.test(before)) return full
        const placeholder = `GIVEBNGR${tokens.length}X`
        tokens.push({ placeholder, original: range })
        return `${prefix}${placeholder}`
      }
    )
  }

  // Shield calendar date ranges (e.g. "01.06.2026 - 30.06.2026") unless preceded by a PII/bank label.
  shieldByRegex(BENIGN_DATE_RANGE_RE)
  // Shield dotted VND ranges (e.g. "10.000.000 - 50.000.000") unless preceded by a PII/bank label.
  shieldByRegex(BENIGN_DOTTED_VND_RANGE_RE)
  // Shield year + dotted count/amount (e.g. "2026 1.000 phần quà", "2026 - 50.000.000 ₫").
  shieldByRegex(BENIGN_YEAR_WITH_DOTTED_NUM_RE)
  // Shield year + undotted count followed by a Vietnamese unit noun (e.g. "2026 1000 phần quà").
  shieldByRegex(BENIGN_YEAR_WITH_COUNT_RE)

  // Shield chronological year ranges (e.g. "2026-2027") unless preceded by a PII/bank label
  // or immediately continued as a longer grouped number (e.g. "2026-2027-8901").
  output = output.replace(
    new RegExp(BENIGN_YEAR_RANGE_RE.source, BENIGN_YEAR_RANGE_RE.flags),
    (full, prefix: string, y1: string, y2: string, offset: number) => {
      if (Number(y1) > Number(y2)) return full
      const rangeStart = offset + prefix.length
      const before = output.slice(Math.max(0, rangeStart - 48), rangeStart)
      if (BENIGN_RANGE_PII_PREFIX_RE.test(before)) return full
      const range = full.slice(prefix.length)
      const placeholder = `GIVEBNGR${tokens.length}X`
      tokens.push({ placeholder, original: range })
      return `${prefix}${placeholder}`
    }
  )

  if (tokens.length === 0) return { text, restore: (value) => value }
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

function stripBenignSlugYearRanges(slug: string): string {
  return slug.replace(
    new RegExp(SLUG_BENIGN_YEAR_RANGE_RE.source, SLUG_BENIGN_YEAR_RANGE_RE.flags),
    (full, prefix: string, y1: string, y2: string, offset: number) => {
      if (Number(y1) > Number(y2)) return full
      const before = slug.slice(Math.max(0, offset + prefix.length - 24), offset + prefix.length)
      if (SLUG_PII_PREFIX_RE.test(before)) return full
      return `${prefix}x`
    }
  )
}

function stripGroupedAccounts(input: string): { text: string; changed: boolean } {
  const shielded = shieldBenignRanges(input)
  const target = shielded.text
  const re = new RegExp(GROUPED_OR_CONTIGUOUS_ACCOUNT_RE.source, GROUPED_OR_CONTIGUOUS_ACCOUNT_RE.flags)
  let changed = false
  const scrubbed = target.replace(re, (full, prefix: string, candidate: string, offset: number) => {
    const digits = candidate.replace(/\D/g, "")
    if (digits.length < 8) return full
    const startOfCandidate = offset + prefix.length
    const afterText = target.slice(startOfCandidate + candidate.length, startOfCandidate + candidate.length + 16)
    const contextBefore = target.slice(Math.max(0, startOfCandidate - 64), startOfCandidate)
    if (isExemptNumericRun(candidate, afterText, contextBefore)) return full
    changed = true
    return `${prefix} `
  })
  return { text: shielded.restore(scrubbed), changed }
}

function stripGluedPhonesAndAccounts(input: string): { text: string; changed: boolean } {
  const shielded = shieldBenignRanges(input)
  let target = shielded.text
  let changed = false

  // 1. Strip VN phones even when glued to a letter, "/", or "," (e.g. "Minh0912345678").
  target = target.replace(
    new RegExp(GLUED_VN_PHONE_RE.source, GLUED_VN_PHONE_RE.flags),
    (full, prefix: string, candidate: string) => {
      if (CALENDAR_DATE_DMY_RE.test(candidate) || CALENDAR_DATE_YMD_RE.test(candidate)) return full
      changed = true
      return `${prefix} `
    }
  )

  // 2. Strip 9+ digit runs even when glued to a letter, "/", or "," (e.g. "VCB19034567890123", "STK/19034567890123").
  target = target.replace(
    new RegExp(GLUED_LONG_ACCOUNT_RE.source, GLUED_LONG_ACCOUNT_RE.flags),
    (full, prefix: string, candidate: string, offset: number) => {
      if (candidate.replace(/\D/g, "").length < 9) return full
      const startOfCandidate = offset + prefix.length
      const afterText = target.slice(startOfCandidate + candidate.length, startOfCandidate + candidate.length + 16)
      const contextBefore = target.slice(Math.max(0, startOfCandidate - 64), startOfCandidate)
      if (isExemptNumericRun(candidate, afterText, contextBefore)) return full
      changed = true
      return `${prefix} `
    }
  )

  return { text: shielded.restore(target), changed }
}

function hasGluedPhoneOrAccount(text: string): boolean {
  const target = shieldBenignRanges(text).text
  for (const match of target.matchAll(new RegExp(GLUED_VN_PHONE_RE.source, GLUED_VN_PHONE_RE.flags))) {
    const candidate = match[2] ?? ""
    if (!CALENDAR_DATE_DMY_RE.test(candidate) && !CALENDAR_DATE_YMD_RE.test(candidate)) return true
  }
  for (const match of target.matchAll(new RegExp(GLUED_LONG_ACCOUNT_RE.source, GLUED_LONG_ACCOUNT_RE.flags))) {
    const candidate = match[2] ?? ""
    if (candidate.replace(/\D/g, "").length < 9) continue
    const prefix = match[1] ?? ""
    const startOfCandidate = (match.index ?? 0) + prefix.length
    const afterText = target.slice(startOfCandidate + candidate.length, startOfCandidate + candidate.length + 16)
    const contextBefore = target.slice(Math.max(0, startOfCandidate - 64), startOfCandidate)
    if (!isExemptNumericRun(candidate, afterText, contextBefore)) return true
  }
  return false
}

function hasUnsafeGroupedAccount(text: string): boolean {
  const target = shieldBenignRanges(text).text
  const re = new RegExp(GROUPED_OR_CONTIGUOUS_ACCOUNT_RE.source, GROUPED_OR_CONTIGUOUS_ACCOUNT_RE.flags)
  for (const match of target.matchAll(re)) {
    const candidate = match[2] ?? ""
    if (candidate.replace(/\D/g, "").length < 8) continue
    const prefix = match[1] ?? ""
    const startOfCandidate = (match.index ?? 0) + prefix.length
    const afterText = target.slice(startOfCandidate + candidate.length, startOfCandidate + candidate.length + 16)
    const contextBefore = target.slice(Math.max(0, startOfCandidate - 64), startOfCandidate)
    if (!isExemptNumericRun(candidate, afterText, contextBefore)) return true
  }
  return false
}

/** Lookbehind-free check for `GV-DEMO-...` or `GV...` reference codes (contiguous or separator-split). */
export function containsGvCodeSafe(text: string): boolean {
  const normalized = text
    .replace(WHITESPACE_CONTROL_RE, " ")
    .replace(INVISIBLE_DELETE_RE, "")
    .replace(TYPO_DASH_RE, "-")
  if (new RegExp(GV_DEMO_CODE_SRC, "iu").test(normalized)) return true
  if (new RegExp(GV_RECEIPT_CODE_SRC, "iu").test(normalized)) return true
  return stripSeparatedGvCodes(normalized).changed
}

const PLAIN_TWO_DIGIT_ORDINAL_PREFIX_RE = /^[(\[]\s*0[235789]\s*[)\]]$/

function isBenignBracketedOrdinalFollowup(
  match: string,
  offset: number,
  input: string,
  allowOrdinalExemption: boolean
): boolean {
  if (!allowOrdinalExemption) return false
  const before = input.slice(Math.max(0, offset - 48), offset)
  if (BENIGN_RANGE_PII_PREFIX_RE.test(before)) return false
  const closeIdx = Math.max(match.indexOf(")"), match.indexOf("]"))
  if (closeIdx === -1) return false
  const prefix = match.slice(0, closeIdx + 1)
  if (!PLAIN_TWO_DIGIT_ORDINAL_PREFIX_RE.test(prefix)) return false
  const tail = match.slice(closeIdx + 1).trim()
  // Plain 2-digit prefix + fewer than 8 trailing digits (< 10 digits total) is too short for a VN phone.
  if (tail.replace(/\D/g, "").length < 8) return true
  if (CALENDAR_DATE_DMY_RE.test(tail) || CALENDAR_DATE_YMD_RE.test(tail)) return true
  if (DOTTED_VND_AMOUNT_RE.test(tail)) {
    const after = input.slice(offset + match.length, offset + match.length + 24)
    if (/^[ \t]*đồng\s+hành(?=$|[^\p{L}0-9])/iu.test(after)) return false
    return UNFORMATTED_CURRENCY_SUFFIX_RE.test(after)
  }
  const yearRange = /^((?:19|20)\d{2})\s*-\s*((?:19|20)\d{2})$/.exec(tail)
  return Boolean(yearRange && Number(yearRange[1]) <= Number(yearRange[2]))
}

function stripBracketedPhones(input: string, allowOrdinalExemption = true): { text: string; changed: boolean } {
  let changed = false
  const text = input.replace(
    new RegExp(BRACKETED_PHONE_RE.source, BRACKETED_PHONE_RE.flags),
    (full, offset: number) => {
      if (isBenignBracketedOrdinalFollowup(full, offset, input, allowOrdinalExemption)) return full
      changed = true
      return " "
    }
  )
  return { text, changed }
}

function hasUnsafeText(text: string, allowOrdinalExemption = true): boolean {
  if (!text) return false
  if (containsGvCodeSafe(text)) return true
  if (text.includes("\u2014")) return true
  if (detectTextPiiKinds(text).length > 0) return true
  if (new RegExp(EMAIL_SCRUB_RE.source, "i").test(text)) return true
  if (stripBracketedPhones(text, allowOrdinalExemption).changed) return true
  if (new RegExp(VN_MOBILE_OR_LANDLINE_RE.source, "i").test(text)) return true
  if (hasUnsafeGroupedAccount(text)) return true
  if (hasGluedPhoneOrAccount(text)) return true
  return false
}

function stripEmDash(text: string): string {
  return text.replace(EM_DASH_RE, " - ")
}

function truncateCodePoints(text: string, maxChars: number): string {
  const chars = Array.from(text)
  if (chars.length <= maxChars) return text
  return `${chars
    .slice(0, Math.max(1, maxChars - 1))
    .join("")
    .trimEnd()}…`
}

function cleanTextForShare(
  raw: string | null | undefined,
  maxChars: number,
  options: { allowOrdinalExemption?: boolean } = {}
): string {
  const allowOrdinalExemption = options.allowOrdinalExemption ?? true
  if (typeof raw !== "string") return ""
  const bounded = Array.from(raw).slice(0, MAX_RAW_INPUT_CHARS).join("")
  let text = stripEmDash(
    bounded.replace(WHITESPACE_CONTROL_RE, " ").replace(INVISIBLE_DELETE_RE, "").replace(TYPO_DASH_RE, "-")
  )
    .replace(/\u00a0/g, " ")
    .replace(/\s+/g, " ")
    .trim()
  if (!text) return ""

  let redacted = false
  const apply = (result: { text: string; changed: boolean }) => {
    text = result.text
    if (result.changed) redacted = true
  }

  apply(stripWithPrefix(text, GV_DEMO_CODE_SRC, "giu"))
  apply(stripWithPrefix(text, GV_RECEIPT_CODE_SRC, "giu"))
  apply(stripSeparatedGvCodes(text))
  apply(stripRegexWithPrefix(text, EMAIL_SCRUB_RE))
  apply(stripRegexWithPrefix(text, LABELED_ACCOUNT_OR_ID_RE))
  apply(stripRegexWithPrefix(text, LABELED_PHONE_RE))

  apply(stripBracketedPhones(text, allowOrdinalExemption))

  apply(stripRegexWithPrefix(text, VN_MOBILE_OR_LANDLINE_RE))
  apply(stripGroupedAccounts(text))
  apply(stripGluedPhonesAndAccounts(text))

  text = text.replace(/\s+/g, " ").trim()
  if (redacted) {
    let prev = ""
    while (text !== prev) {
      prev = text
      text = text
        .replace(EMPTY_BRACKETS_RE, " ")
        .replace(/\s+/g, " ")
        .replace(LEADING_SEP_RE, "")
        .replace(TRAILING_SEP_RE, "")
        .replace(ORPHAN_LABEL_RE, "$1")
        .replace(TRAILING_SEP_RE, "")
        .trim()
    }
  }

  if (hasUnsafeText(text, allowOrdinalExemption)) {
    text = text
      .replace(FALLBACK_EMAIL_FRAGMENT_RE, "$1")
      .replace(FALLBACK_LONG_DIGITS_RE, " ")
      .replace(EMPTY_BRACKETS_RE, " ")
      .replace(/\s+/g, " ")
      .replace(LEADING_SEP_RE, "")
      .replace(TRAILING_SEP_RE, "")
      .trim()
  }

  if (!text || hasUnsafeText(text, allowOrdinalExemption)) return ""
  const truncated = truncateCodePoints(text, maxChars)
  return hasUnsafeText(truncated, allowOrdinalExemption) ? "" : truncated
}

/**
 * Resolves the safe donor display name for PNG cards and captions.
 * Anonymous donors are unconditionally forced to `"Người ủng hộ ẩn danh"`.
 */
export function resolveThankDonorName(input: Pick<OrganizerThankDonorInput, "isAnonymous" | "donorName">): string {
  if (input.isAnonymous) return ORGANIZER_THANK_DONOR_ANONYMOUS_NAME
  const scrubbed = cleanTextForShare(input.donorName, MAX_DONOR_NAME_CHARS, { allowOrdinalExemption: false })
  return scrubbed || ORGANIZER_THANK_DONOR_FALLBACK_NAME
}

/** Formats a positive integer VND amount with ASCII spaces and zero U+2014 dashes. */
export function formatThankDonorAmount(amountVnd: number, hideAmount = false): string | null {
  if (hideAmount) return null
  if (typeof amountVnd !== "number" || !Number.isFinite(amountVnd) || amountVnd <= 0) return null
  const rounded = Math.round(amountVnd)
  if (!Number.isSafeInteger(rounded) || rounded <= 0) return null
  const formatted = formatVnd(rounded)
    .replace(/\u00a0/g, " ")
    .trim()
  return stripEmDash(formatted)
}

/** Formats an ISO timestamp deterministically as `DD/MM/YYYY` in Vietnam time (`UTC+7`). */
export function formatThankDonorDate(dateIso?: string | null): string | null {
  if (typeof dateIso !== "string") return null
  const trimmed = dateIso.trim()
  if (!trimmed || !ISO_DATE_RE.test(trimmed)) return null
  const parsed = new Date(trimmed)
  if (!Number.isFinite(parsed.getTime())) return null
  const vnTime = new Date(parsed.getTime() + VIETNAM_OFFSET_MS)
  const day = String(vnTime.getUTCDate()).padStart(2, "0")
  const month = String(vnTime.getUTCMonth() + 1).padStart(2, "0")
  const year = String(vnTime.getUTCFullYear())
  return `${day}/${month}/${year}`
}

function resolvePublicCampaignSlug(
  input: Pick<OrganizerThankDonorInput, "campaignSlug" | "campaignIsPublic">
): string | null {
  if (input.campaignIsPublic !== true) return null
  if (typeof input.campaignSlug !== "string") return null
  const slug = input.campaignSlug.trim()
  if (!slug || slug.length > MAX_SLUG_LENGTH) return null
  if (!SLUG_PATTERN.test(slug)) return null
  // Strip benign chronological year ranges before digit count and PII check so slugs like
  // "hoc-bong-2026-2027" and "hoc-bong-2025-2026-7k3mz" stay intact while grouped accounts fail closed.
  const slugForChecks = stripBenignSlugYearRanges(slug)
  if (slugForChecks.replace(/\D/g, "").length >= 9) return null
  if (hasUnsafeText(slugForChecks)) return null
  return slug
}

function safeDisplayUrl(shareUrl: string): string {
  try {
    const parsed = new URL(shareUrl)
    return `${parsed.host}${parsed.pathname === "/" ? "" : parsed.pathname}`
  } catch {
    return "give.vn"
  }
}

function buildSafeFilename(slug: string | null): string {
  const safePart = slug
    ? slug
        .toLowerCase()
        .replace(/[^a-z0-9-]+/g, "-")
        .replace(/^-+|-+$/g, "")
        .slice(0, MAX_FILENAME_SLUG_LENGTH)
        .replace(/-+$/g, "")
    : ""
  return `give-cam-on-${safePart || "chien-dich"}.png`
}

function assembleCaption(params: {
  campaignType: CampaignType
  donorName: string
  isAnonymous: boolean
  campaignTitle: string
  amountText: string | null
  shareUrl: string
}): string {
  const actionVerb = params.campaignType === "back" ? "đồng hành cùng dự án" : "ủng hộ chiến dịch"
  const amountSegment = params.amountText !== null ? ` với số tiền ${params.amountText}` : ""
  const greeting = params.isAnonymous
    ? `Xin chân thành cảm ơn ${ORGANIZER_THANK_DONOR_ANONYMOUS_NAME} đã ${actionVerb} "${params.campaignTitle}"${amountSegment}.`
    : `Xin chân thành cảm ơn ${params.donorName} đã ${actionVerb} "${params.campaignTitle}"${amountSegment}.`

  const body = stripEmDash(
    [
      greeting,
      "Mỗi đóng góp đều được đối chiếu công khai trên sao kê ngân hàng để cộng đồng cùng theo dõi.",
      `${ORGANIZER_THANK_DONOR_FOOTER_TRUST}.`,
    ].join("\n")
  )
  // Validate the dynamic caption body without the already-validated `shareUrl` line
  // so approved slugs like `hoc-bong-2025-2026-7k3mz` are never falsely rejected as `2025-2026-7`.
  if (!hasUnsafeText(body)) {
    return stripEmDash(`${body}\nXem chi tiết: ${params.shareUrl}`)
  }

  // Fail-closed fallback strips dynamic names/titles while keeping privacy & hide-amount intact.
  const safeFallback = [
    `Xin chân thành cảm ơn ${ORGANIZER_THANK_DONOR_FALLBACK_NAME} đã ${actionVerb} trên Give${amountSegment}.`,
    `${ORGANIZER_THANK_DONOR_FOOTER_TRUST}.`,
    `Xem chi tiết: ${CANONICAL_GIVE_SHARE_ORIGIN}`,
  ].join("\n")
  return stripEmDash(safeFallback)
}

/**
 * Builds the validated, Decree 13-safe 1080x1080 PNG card model & Zalo/Facebook
 * caption for an organizer thanking a confirmed supporter.
 */
export function buildOrganizerThankDonorModel(
  input: OrganizerThankDonorInput,
  options: OrganizerThankDonorOptions = {}
): OrganizerThankDonorModel {
  const hideAmount = options.hideAmount === true
  const isAnonymous = input.isAnonymous === true
  const campaignType: CampaignType = input.campaignType === "back" ? "back" : "give"
  const donorName = resolveThankDonorName({ isAnonymous, donorName: input.donorName })
  const scrubbedTitle = cleanTextForShare(input.campaignTitle, MAX_CAMPAIGN_TITLE_CHARS)
  const campaignTitle = scrubbedTitle || ORGANIZER_THANK_DONOR_FALLBACK_CAMPAIGN
  const amountText = formatThankDonorAmount(input.amountVnd, hideAmount)
  const dateText = formatThankDonorDate(input.dateIso)
  const safeOrigin = sanitizeGiveShareOrigin(input.origin)
  const publicSlug = resolvePublicCampaignSlug(input)
  const shareUrl = publicSlug ? `${safeOrigin}/chien-dich/${publicSlug}` : safeOrigin
  const displayUrl = safeDisplayUrl(shareUrl)
  const filename = buildSafeFilename(publicSlug)

  const caption = assembleCaption({
    campaignType,
    donorName,
    isAnonymous,
    campaignTitle,
    amountText,
    shareUrl,
  })

  return {
    campaignType,
    typeBadge: campaignType === "back" ? "Dự án" : "Ủng hộ",
    headline: ORGANIZER_THANK_DONOR_HEADLINE,
    subheadline: ORGANIZER_THANK_DONOR_SUBHEADLINE,
    donorName,
    isAnonymous,
    campaignTitle,
    amountLabel: campaignType === "back" ? "Số tiền đã thanh toán" : "Số tiền đã ghi nhận",
    amountText,
    hideAmount: amountText === null,
    hiddenAmountNote: ORGANIZER_THANK_DONOR_HIDDEN_AMOUNT_NOTE,
    dateLabel: campaignType === "back" ? "Ngày cam kết" : "Ngày đăng ký ủng hộ",
    dateText,
    privacyNote: ORGANIZER_THANK_DONOR_PRIVACY_NOTE,
    footerTrustLine: ORGANIZER_THANK_DONOR_FOOTER_TRUST,
    shareUrl,
    displayUrl,
    filename,
    caption,
  }
}

/** Convenience wrapper returning only the Decree 13-safe Zalo/Facebook thank-you caption. */
export function buildOrganizerThankDonorCaption(
  input: OrganizerThankDonorInput,
  options: OrganizerThankDonorOptions = {}
): string {
  return buildOrganizerThankDonorModel(input, options).caption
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
  bg: string,
  fg: string,
  sansFont: string
) {
  const fontSize = 24
  const height = 48
  const padX = 20
  ctx.font = `700 ${fontSize}px ${sansFont}`
  const width = Math.ceil(ctx.measureText(text).width + padX * 2)
  fillRoundedRect(ctx, x, y, width, height, 8, bg)
  ctx.fillStyle = fg
  ctx.textAlign = "left"
  ctx.textBaseline = "middle"
  ctx.fillText(text, x + padX, y + height / 2 + 1)
}

function drawGiveBrand(ctx: CanvasRenderingContext2D, rightEdge: number, y: number, sansFont: string) {
  ctx.font = `700 34px ${sansFont}`
  const labelWidth = ctx.measureText("Give").width
  const markSize = 44
  const gap = 12
  const startX = rightEdge - (markSize + gap + labelWidth)

  fillRoundedRect(ctx, startX, y, markSize, markSize, 8, COLORS.primary)
  ctx.fillStyle = "#FFFFFF"
  ctx.font = `700 28px ${sansFont}`
  ctx.textAlign = "center"
  ctx.textBaseline = "middle"
  ctx.fillText("G", startX + markSize / 2, y + markSize / 2 + 1)

  ctx.textAlign = "left"
  ctx.fillStyle = COLORS.text
  ctx.font = `700 34px ${sansFont}`
  ctx.fillText("Give", startX + markSize + gap, y + markSize / 2 + 1)
}

/**
 * Renders the 1080x1080 organizer "Cảm ơn người ủng hộ" PNG card onto `canvas`.
 * Strictly zero `GV...` reference codes, zero contact/account PII, zero U+2014
 * em-dashes, and omits every VND digit when `model.amountText === null`.
 *
 * Returns `true` when rendered, or `false` if the browser cannot supply a 2D context.
 */
export function renderOrganizerThankDonorCanvas(canvas: HTMLCanvasElement, model: OrganizerThankDonorModel): boolean {
  const { width, height } = ORGANIZER_THANK_DONOR_DIMENSIONS
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext("2d")
  if (!ctx) return false

  const sansFont = resolveCanvasSansFont()
  const isBack = model.campaignType === "back"
  const barColor = isBack ? COLORS.accent : COLORS.primary
  const badgeBg = isBack ? COLORS.accentSoft : COLORS.primarySoft
  const badgeFg = isBack ? COLORS.accent : COLORS.primary
  const padX = 80
  const contentW = width - padX * 2

  // Base canvas and top accent rule
  ctx.fillStyle = COLORS.bg
  ctx.fillRect(0, 0, width, height)
  ctx.fillStyle = barColor
  ctx.fillRect(0, 0, width, 18)

  // Header: type badge + Give wordmark
  const headerY = 64
  drawBadge(ctx, model.typeBadge, padX, headerY, badgeBg, badgeFg, sansFont)
  drawGiveBrand(ctx, width - padX, headerY + 2, sansFont)

  // Appreciation banner
  let y = 160
  const bannerH = 248
  fillRoundedRect(ctx, padX, y, contentW, bannerH, 12, COLORS.primarySoft)
  ctx.textAlign = "left"
  ctx.textBaseline = "top"

  ctx.font = `700 54px ${sansFont}`
  ctx.fillStyle = COLORS.primary
  const headlineLine = wrapCanvasLines(ctx, model.headline, contentW - 80, 1)[0] ?? model.headline
  ctx.fillText(headlineLine, padX + 40, y + 36)

  ctx.font = `500 26px ${sansFont}`
  ctx.fillStyle = COLORS.muted
  const subLines = wrapCanvasLines(ctx, model.subheadline, contentW - 80, 2)
  subLines.forEach((line, idx) => {
    ctx.fillText(line, padX + 40, y + 110 + idx * 34)
  })

  ctx.font = `700 34px ${sansFont}`
  ctx.fillStyle = COLORS.text
  const donorLine = wrapCanvasLines(ctx, model.donorName, contentW - 80, 1)[0] ?? model.donorName
  ctx.fillText(donorLine, padX + 40, y + 184)
  y += bannerH + 40

  // Campaign title block
  ctx.font = `500 24px ${sansFont}`
  ctx.fillStyle = COLORS.muted
  ctx.fillText("Chiến dịch", padX, y)
  y += 38

  ctx.font = `700 40px ${sansFont}`
  ctx.fillStyle = COLORS.text
  const titleLines = wrapCanvasLines(ctx, model.campaignTitle, contentW, 3)
  for (const line of titleLines) {
    ctx.fillText(line, padX, y)
    y += 52
  }

  // Amount & privacy summary card (never renders GV... reference codes)
  y = Math.max(y + 32, 650)
  const cardH = 240
  fillRoundedRect(ctx, padX, y, contentW, cardH, 12, COLORS.surface, COLORS.border, 2)
  const innerX = padX + 40
  const innerW = contentW - 80

  ctx.textAlign = "left"
  ctx.textBaseline = "top"
  ctx.font = `500 24px ${sansFont}`
  ctx.fillStyle = COLORS.muted
  ctx.fillText(model.amountLabel, innerX, y + 32)

  if (model.amountText !== null) {
    ctx.font = `700 54px ${sansFont}`
    ctx.fillStyle = COLORS.primary
    ctx.fillText(model.amountText, innerX, y + 72, innerW)
  } else {
    ctx.font = `600 28px ${sansFont}`
    ctx.fillStyle = COLORS.text
    const hiddenLines = wrapCanvasLines(ctx, model.hiddenAmountNote, innerW, 2)
    hiddenLines.forEach((line, idx) => {
      ctx.fillText(line, innerX, y + 74 + idx * 36)
    })
  }

  // Divider inside summary card
  const divY = y + 152
  ctx.strokeStyle = COLORS.border
  ctx.lineWidth = 2
  ctx.beginPath()
  ctx.moveTo(innerX, divY)
  ctx.lineTo(innerX + innerW, divY)
  ctx.stroke()

  // Privacy assurance & optional date (strictly zero reference code)
  ctx.font = `500 22px ${sansFont}`
  ctx.fillStyle = COLORS.muted
  ctx.fillText(model.privacyNote, innerX, divY + 32, model.dateText ? innerW - 220 : innerW)

  if (model.dateText) {
    ctx.textAlign = "right"
    ctx.font = `500 20px ${sansFont}`
    ctx.fillStyle = COLORS.muted
    ctx.fillText(model.dateLabel, innerX + innerW, divY + 18)

    ctx.font = `600 26px ${sansFont}`
    ctx.fillStyle = COLORS.text
    ctx.fillText(model.dateText, innerX + innerW, divY + 46)
    ctx.textAlign = "left"
  }

  // Footer transparency rule
  const footerTop = 948
  ctx.strokeStyle = COLORS.border
  ctx.lineWidth = 2
  ctx.beginPath()
  ctx.moveTo(padX, footerTop)
  ctx.lineTo(width - padX, footerTop)
  ctx.stroke()

  ctx.textAlign = "center"
  ctx.textBaseline = "top"
  ctx.font = `600 22px ${sansFont}`
  ctx.fillStyle = COLORS.primary
  const trustLine = wrapCanvasLines(ctx, model.footerTrustLine, contentW, 1)[0] ?? model.footerTrustLine
  ctx.fillText(trustLine, width / 2, footerTop + 26)

  ctx.font = `500 20px ${sansFont}`
  ctx.fillStyle = COLORS.muted
  const urlLine = wrapCanvasLines(ctx, model.displayUrl, contentW, 1)[0] ?? model.displayUrl
  ctx.fillText(urlLine, width / 2, footerTop + 62)
  ctx.textAlign = "left"

  return true
}
