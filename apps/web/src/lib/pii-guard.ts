import { maskStatementDescription } from "@/lib/statement-checker/privacy-masker"

export type PiiKind = "phone" | "cccd" | "bank_account" | "email" | "sensitive_number"

export const PII_KIND_LABELS: Record<PiiKind, string> = {
  phone: "Số điện thoại",
  cccd: "Số CCCD / CMND",
  bank_account: "Số tài khoản ngân hàng / CMND 9 số",
  email: "Địa chỉ email",
  sensitive_number: "Thông tin định danh / tài khoản cá nhân",
}

const EMAIL_REGEX = /(?<![A-Za-z0-9._%+-])[A-Za-z0-9._%+-]+@(?:[A-Za-z0-9-]+\.)+[A-Za-z]{2,}/g
const DATE_RANGE_RE =
  /(?<![\d/.-])(?:\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4}|\d{4}[/.-]\d{1,2}[/.-]\d{1,2})\s*[-\u2010-\u2015\u2212]\s*(?:\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4}|\d{4}[/.-]\d{1,2}[/.-]\d{1,2})(?!\d|[/.-]\d)/g
// Benign Vietnamese typographic-dash date & year ranges stripped ONLY in the
// typographic-dash scan before converting `[\u2010-\u2015\u2212]` to ASCII `-`,
// while preserving strict calendar/chronological validation and PII-label guards
// so plain ASCII detection has zero regressions and typographic-dash PII cannot bypass.
const TYPO_DAY_MONTH_TO_DATE_RE =
  /(?<![\d/.-])(0?[1-9]|[12]\d|3[01])([./-])(0?[1-9]|1[0-2])[ \t]{0,4}[\u2010-\u2015\u2212][ \t]{0,4}(0?[1-9]|[12]\d|3[01])\2(0?[1-9]|1[0-2])\2((?:19|20)?\d{2})(?!\d|[/.\-\u2010-\u2015\u2212]\d)/g
const TYPO_DAY_TO_DATE_RE =
  /(?<![\d/.-])(0?[1-9]|[12]\d|3[01])[ \t]{0,4}[\u2010-\u2015\u2212][ \t]{0,4}(0?[1-9]|[12]\d|3[01])([./-])(0?[1-9]|1[0-2])\3((?:19|20)?\d{2})(?!\d|[/.\-\u2010-\u2015\u2212]\d)/g
const TYPO_MONTH_YEAR_RANGE_RE =
  /(?<![\d/.-])(0?[1-9]|1[0-2])([./-])((?:19|20)\d{2})[ \t]{0,4}[\u2010-\u2015\u2212][ \t]{0,4}(0?[1-9]|1[0-2])\2((?:19|20)\d{2})(?!\d|[/.\-\u2010-\u2015\u2212]\d)/g
const TYPO_DAY_MONTH_NO_YEAR_RANGE_RE =
  /(?<![\d/.-])(0?[1-9]|[12]\d|3[01])([./-])(0?[1-9]|1[0-2])[ \t]{0,4}[\u2010-\u2015\u2212][ \t]{0,4}(0?[1-9]|[12]\d|3[01])\2(0?[1-9]|1[0-2])(?!\d|[/.\-\u2010-\u2015\u2212]\d)/g
const TYPO_YEAR_RANGE_RE =
  /(?<![\d/.\-\u2010-\u2015\u2212])((?:19|20)\d{2})[ \t]{0,4}[\u2010-\u2015\u2212][ \t]{0,4}((?:19|20)\d{2})(?!\d|[/.\-\u2010-\u2015\u2212]\d)/g
const UNLABELED_VN_LANDLINE_RE =
  /(?<![A-Za-z0-9.,/])(?<![A-Za-z0-9]-)(?:\+?84[\s.-]?|0)2\d(?:[\s.-]?\d){8}(?![A-Za-z0-9]|[\s.-]\d)/g
const BRACKETED_VN_LANDLINE_RE = /\((?:\+?84[\s.-]?)?0?2\d{1,2}\)[\s.-]?\d(?:[\s.-]?\d){6,7}(?![A-Za-z0-9]|[\s.-]\d)/g
/**
 * Zero-width, bidi and non-whitespace control characters, plus variation
 * selectors after a digit. They are invisible and are deleted (not spaced) so
 * they cannot split a phone or account number. ZWJ is preserved only when
 * joining two emoji components (e.g. `👨‍👩‍👧`, `👩‍❤️‍👨`, `👨🏽‍💻`) so stray ZWJ next
 * to digits (e.g. `0912\u200d🌱345678`) is always stripped.
 */
export const INVISIBLE_CHARS_RE =
  /[\u0000-\u0008\u000e-\u001f\u007f-\u009f\u00ad\u034f\u061c\u180e\u200b\u200c\u200e\u200f\u202a-\u202e\u2060-\u2064\u2066-\u2069\ufeff]|(?<!\p{Extended_Pictographic}|\p{Emoji_Modifier}|\ufe0f)\u200d|\u200d(?!\p{Extended_Pictographic})|(?<=\d)[\ufe00-\ufe0f]+(?![\ufe00-\ufe0f\u20e3])/gu

/**
 * Detection-only normalization:
 * - Strips keycap combining sequences (`\ufe0f?\u20e3`, plus any repeated
 *   variation selectors before `\u20e3`) after digits so keycap phones such as
 *   `0️⃣9️⃣1️⃣2️⃣3️⃣4️⃣5️⃣6️⃣7️⃣8️⃣` are caught without altering rendered UI text.
 * - Normalizes pictographic/emoji separators (and optional surrounding
 *   horizontal spaces, dots, and ASCII or typographic dashes, never newlines) wedged between digits: tight
 *   no-separator emojis (`0912\u200d🌱345678`) collapse to `""`, while
 *   whitespace-padded emojis (`0912 🌱 345 678`) normalize to `" "` (and
 *   `.`/`-`-padded emojis without whitespace preserve `.`/`-`). That catches
 *   spaced-emoji phones and compound spaced-emoji pairs without fusing
 *   unrelated numbers, dates (`08.03.2026 🌸 20.10.2026`), formatted VND pairs
 *   (`50.000.030 🌱 5.000.000`), or multi-line emoji lists across newlines.
 * - `detectTextPiiKinds` runs a union scan across `invisibleStripped`,
 *   `keycapNormalized`, and `emojiBridged` so keycap bullets touching a phone
 *   (`1️⃣0912 345 678`) and adjacent emoji-separated phones
 *   (`0912345678📞0987654321`, `0912345678 📞 0987654321`) never evade
 *   detection by fusing into an unmatched digit run.
 *
 * Because `\d`, the space/dot/dash class, and the emoji class are pairwise disjoint (and
 * `DIGIT_EMOJI_CLUSTER_RE` is anchored with `(?<!\d)`), all regexes run in
 * strictly linear `O(N)` time on adversarial inputs.
 */
const KEYCAP_COMBINING_RE = /(?<=\d)[\ufe00-\ufe0f]*\u20e3/g
const TIGHT_DIGIT_BRIDGED_EMOJI_RE = /(?<=\d)[\p{Extended_Pictographic}\p{Emoji_Modifier}\ufe0f\u200d]+(?=\d)/gu
const DIGIT_BRIDGED_EMOJI_RE =
  /(?<=\d)[ \t.\-\u2010-\u2015\u2212]*[\p{Extended_Pictographic}\p{Emoji_Modifier}\ufe0f\u200d][\p{Extended_Pictographic}\p{Emoji_Modifier}\ufe0f\u200d \t.\-\u2010-\u2015\u2212]*(?=\d)/gu
// One number whose groups are joined by an emoji and single dashes (`0912–🌱–345–678`).
// Spaces and dots without an emoji end the run, so a date elsewhere in the text is not included.
const EMOJI_DASH_CLUSTER_RE =
  /(?<!\d)\d+(?:(?:[-\u2010-\u2015\u2212]|[ \t.\-\u2010-\u2015\u2212]*[\p{Extended_Pictographic}\p{Emoji_Modifier}\ufe0f\u200d][\p{Extended_Pictographic}\p{Emoji_Modifier}\ufe0f\u200d \t.\-\u2010-\u2015\u2212]*)\d+)+/gu
const TYPOGRAPHIC_DASH_RE = /[\u2010-\u2015\u2212]/g
const YEAR_RANGE_RE =
  /(?<!\d)(?<!\d[-\u2010-\u2015\u2212])(?:19|20)\d{2}[-\u2010-\u2015\u2212](?:19|20)\d{2}(?!\d)(?![-\u2010-\u2015\u2212]\d)/
const DIGIT_EMOJI_CLUSTER_RE = /(?<!\d)\d+(?:[\p{Extended_Pictographic}\p{Emoji_Modifier}\ufe0f\u200d]+\d+)+/gu

/**
 * Vietnamese mobile numbers with a bracketed prefix, such as `(0912) 345 678`,
 * `(+84) 912 345 678`, `[+84] 912 345 678`, or `(+84) (912) 345 678`. A `0` or
 * `84` is required so a bare bracketed quantity is never treated as a phone.
 */
export const BRACKETED_VN_MOBILE_RE =
  /(?:[(\[]\s*(?:\+?84[\s.-]*0?|0)[35789]\d{1,2}\s*[)\]]|[(\[]\s*\+?84\s*[)\]][\s.-]*(?:[(\[]\s*0?[35789]\d{1,2}\s*[)\]]|0?[35789]\d{1,2})|(?<![\d.,])\+?84[\s.-]*[(\[]\s*0?[35789]\d{1,2}\s*[)\]]|(?:(?:[(\[]\s*\+?84\s*[)\]]|(?<![\d.,])\+?84)[\s.-]*)?[(\[]\s*0\s*[)\]][\s.-]*[35789]\d{1,2})[\s.-]*\d(?:[\s.-]?\d){5,6}(?!\d)/g
const CCCD_12_MASK_RE = /\d{4}\*{4}\d{4}/g
const LABELED_CCCD_SHORT_MASK_RE = /(?:CCCD|CMND)(?:\s*[:#.-])?\s*\d{2}\*{4}\d{3}(?!\d)/gi
const PHONE_MASK_RE = /(?:\d{2}\*{4}\d{3}|(?<!\d)\*{4}\d{3})(?!\d)/g
const ACCOUNT_MASK_RE = /(?<!\d)\*{4}\d{4}(?!\d)/g

// Protected non-PII patterns stripped before supplementary detector-local checks
// (trailing sentence punctuation and space/dot/hyphen-grouped CCCD/accounts).
const PROTECTED_NON_PII_PATTERNS: readonly RegExp[] = [
  /(?<![\p{L}0-9-])GV-DEMO-[A-Z0-9]{2,8}(?![\p{L}0-9])/giu,
  /(?<![A-Za-z])GV[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{7}(?!\d)/gi,
  /(?<![\d/.-])\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4}(?![\d/.-])/g,
  /(?<![\d/.-])\d{4}[/.-]\d{1,2}[/.-]\d{1,2}(?![\d/.-])/g,
  /(?<![\d:])\d{1,2}:\d{2}(?::\d{2})?(?![\d:])/g,
  /(?<![\d.,])[1-9]\d{0,2}(?:[.,]\d{3})+(?![\d.,])/g,
]

const LABELED_CCCD_EXTENDED_RE =
  /(?:(?:số\s+)?(?:CCCD|CMND)(?:\s+số)?)(?:\s*[:#.-])?\s*(\d(?:[\s.-]?\d){8,11})(?![A-Za-z0-9]|[.,/-]\d)/giu
const GROUPED_OR_PUNCT_CCCD_12_RE = /(?<![A-Za-z0-9.,/])(?<![A-Za-z0-9]-)0(?:[\s.-]?\d){11}(?![A-Za-z0-9]|[.,/-]\d)/g
const LABELED_ACCOUNT_EXTENDED_RE =
  /(?:số\s+tài\s+khoản|tài\s+khoản|STK|số\s*TK|so\s*TK|(?<!\p{L})(?:TK|ACC))(?:\s*[:#.-])?\s*(\d(?:[\s.-]?\d){7,19})(?![A-Za-z0-9]|[.,/-]\d)/giu
const STANDALONE_ACCOUNT_PUNCT_RE = /(?<![A-Za-z0-9.,/])(?<![A-Za-z0-9]-)\d{9,16}(?![A-Za-z0-9]|[.,/-]\d)/g

// Unformatted >=100M VND amounts (9–12 digits starting with 1-9, never leading 0,
// capped at 12 digits so 13+ digit bank accounts like 14-digit Techcombank accounts
// are never treated as amounts) immediately followed by a Vietnamese currency suffix
// (word-boundary guarded so e.g. "địa chỉ" is not matched).
const UNLABELED_CURRENCY_AMOUNT_RE =
  /(?<![\p{L}0-9.,/+])(?<![\p{L}0-9]-)([1-9]\d{8,11})[ \t]*(?:₫|(?:đồng|vn[dđ]|đ)(?![\p{L}0-9]))/giu
const PII_LABEL_PREFIX_RE =
  /(?:(?<!\p{L})(?:số\s{1,4}tài\s{1,4}khoản|so\s{1,4}tai\s{1,4}khoan|tài\s{1,4}khoản|tai\s{1,4}khoan|số\s{0,4}TK|so\s{0,4}TK|SOTK|STK|TK|ACC|CCCD|CMND|ĐTDĐ|DTDD|SĐT|SDT|ĐT|DT|TEL|PHONE)(?:\s{1,4}(?:số|so))?)(?:\s{0,4}[:#.\-\u2010-\u2015\u2212=])?\s{0,4}(?:\d{1,6}[\s.\-\u2010-\u2015\u2212]{1,2}){0,4}$/iu
const UNAMBIGUOUS_PII_LABEL_WITH_QUALIFIER_RE =
  /(?<!\p{L})(?:số\s{1,4}tài\s{1,4}khoản|so\s{1,4}tai\s{1,4}khoan|số\s{0,4}TK|so\s{0,4}TK|SOTK|STK|CCCD|CMND)[^\d.;\n]{0,32}$/iu
const BANK_EXPLICIT_QUALIFIED_PREFIX_RE =
  /(?<![\p{L}0-9])(?:(?:tài\s{1,4}khoản|tai\s{1,4}khoan|TK|ACC)(?:\s{0,4}[:#.\-\u2010-\u2015\u2212=]\s{0,4}|\s{1,4})(?:ngân\s{1,4}hàng|ngan\s{1,4}hang)|(?:(?:tài\s{1,4}khoản|tai\s{1,4}khoan|TK|ACC)(?:\s{0,4}[:#.\-\u2010-\u2015\u2212=]\s{0,4}|\s{1,4}))?(?:(?:ngân\s{1,4}hàng|ngan\s{1,4}hang)\s{1,4})?(?:VCB|Vietcombank|TCB|Techcombank|BIDV|MB\s{0,2}Bank|ACB|VP\s{0,2}Bank|TP\s{0,2}Bank|Vietin\s{0,2}Bank|CTG|Sacombank|STB|Agribank|OCB|VIB|MSB|HD\s{0,2}Bank|SHB|Shinhan(?:\s{0,2}Bank)?|Eximbank|SeA\s{0,2}Bank|LP\s{0,2}Bank|Nam\s{0,2}A\s{0,2}Bank|ABBANK|Bac\s{0,2}A\s{0,2}Bank|PVcom\s{0,2}Bank|Viet\s{0,2}Bank|Kienlong\s{0,2}Bank|BV\s{0,2}Bank|NCB|PG\s{0,2}Bank|Co-opBank|Woori|HSBC)|(?:(?:tài\s{1,4}khoản|tai\s{1,4}khoan|TK|ACC)(?:\s{0,4}[:#.\-\u2010-\u2015\u2212=]\s{0,4}|\s{1,4})|(?:ngân\s{1,4}hàng|ngan\s{1,4}hang)\s{1,4})MB)[\s,:#.\-\u2010-\u2015\u2212=]{1,4}$/iu
const BARE_MB_PREFIX_RE = /(?<![\p{L}0-9])MB[\s,:#.\-\u2010-\u2015\u2212=]{1,4}$/iu
const MB_UNIT_QUANTITY_BEFORE_RE =
  /(?<![\p{L}0-9/.\-\u2010-\u2015\u2212])((?:0(?!\d)|[1-9]\d{0,5})(?:[.,]\d{1,3})?(?:[^\S\r\n]{0,2}[-\u2010-\u2015\u2212][^\S\r\n]{0,2}(?:0(?!\d)|[1-9]\d{0,5})(?:[.,]\d{1,3})?)?)[^\S\r\n]{1,4}$/u
const MB_ORDINAL_WORD_BEFORE_RE =
  /(?:^|[^\p{L}])(?:đợt|dot|lần|lan|kỳ|ky|tháng|thang|quý|quy|năm|nam|ngày|ngay|phần|phan|mục|muc|bước|buoc|số|so)[^\S\r\n]{1,4}$/iu
const LEADING_ZERO_GROUP_PREFIX_RE = /(?:^|[^\p{L}0-9/:])0\d{2,5}[\s.\-\u2010-\u2015\u2212]{1,2}$/u
const VN_INTL_PHONE_PREFIX_RE = /(?:^|[^\p{L}0-9])(?:\+?84)\s*[)\]]?[\s.\-\u2010-\u2015\u2212]{1,4}$/u
const RANGE_LEADING_DIGIT_GROUP_PREFIX_RE =
  /(?:^|[^\p{L}0-9/:])(?:0\d{1,5}|\+?84)(?:[\s.\-\u2010-\u2015\u2212]{1,4}\d{1,6}){0,3}[\s.\-\u2010-\u2015\u2212]{1,4}$/u
const RANGE_PII_CONTACT_PREFIX_RE =
  /(?<![\p{L}0-9])(?:sđt|sdt|đtdđ|dtdd|đt|dt|tel|phone|acc|hotline|zalo|liên\s{1,4}hệ|lien\s{1,4}he|lh|số\s{1,4}điện\s{1,4}thoại|so\s{1,4}dien\s{1,4}thoai|điện\s{1,4}thoại|dien\s{1,4}thoai)[\s,:#.\-\u2010-\u2015\u2212=]{1,4}$/iu
const VN_INTL_PHONE_DIGITS_RE = /^84(?:[35789]\d{8}|2\d{9})$/
// Multiples of 1,000,000 VND (6 trailing zeros) keep realistic 11-digit mobile
// numbers ending in 4–5 zeros (e.g. `84912340000`, `84912300000`) and landlines
// like `842438120000` flagged while exempting round multi-billion VND amounts
// (`84900000000 đ`, `84912000000 đ`, `842000000000 VND`).
const ROUND_VND_TRAILING_ZEROS = "000000"

/**
 * Returns `true` when an unformatted 11–12 digit `84...` run looks like an
 * internationalized Vietnamese phone number rather than a round multi-billion
 * VND amount (multiple of 1,000,000 VND, e.g. `84900000000` = 84.9B VND,
 * `842000000000` = 842B VND).
 *
 * Only used in currency-amount exemption contexts; standalone or `+84`/labeled
 * numbers are still flagged as phone PII regardless of trailing zeros.
 */
export function isLikelyVnIntlPhoneDigits(digits: string): boolean {
  if (!VN_INTL_PHONE_DIGITS_RE.test(digits)) return false
  return !digits.endsWith(ROUND_VND_TRAILING_ZEROS)
}

function isMegabyteUnitBeforeBareMb(beforeMb: string): boolean {
  const qtyMatch = MB_UNIT_QUANTITY_BEFORE_RE.exec(beforeMb)
  if (!qtyMatch) return false
  const beforeQty = beforeMb.slice(0, qtyMatch.index)
  return !MB_ORDINAL_WORD_BEFORE_RE.test(beforeQty)
}

function hasBankQualifiedAccountPrefix(prefix: string): boolean {
  if (BANK_EXPLICIT_QUALIFIED_PREFIX_RE.test(prefix)) {
    return true
  }
  const bareMbMatch = BARE_MB_PREFIX_RE.exec(prefix)
  if (!bareMbMatch) {
    return false
  }
  const beforeMb = prefix.slice(0, bareMbMatch.index)
  return !isMegabyteUnitBeforeBareMb(beforeMb)
}

/**
 * Strips unlabeled unformatted `>=100M` VND currency amounts (e.g. `150000000 đ`,
 * `150000000VND`, `200000000 đồng`, `120000000₫`) so they do not trigger false-positive
 * `bank_account` warnings, while strictly preserving leading-zero IDs/phones,
 * international `84...` phone numbers (except round trailing-zero VND amounts),
 * 13+ digit bank accounts, and any number preceded by a PII label (including
 * bank-qualified or grouped prefixes).
 */
export function stripUnlabeledCurrencyAmounts(text: string): string {
  const re = new RegExp(UNLABELED_CURRENCY_AMOUNT_RE.source, UNLABELED_CURRENCY_AMOUNT_RE.flags)
  return text.replace(re, (full, digits: string, offset: number) => {
    if (isLikelyVnIntlPhoneDigits(digits)) {
      return full
    }
    const prefix = text.slice(Math.max(0, offset - 64), offset)
    if (
      LEADING_ZERO_GROUP_PREFIX_RE.test(prefix) ||
      VN_INTL_PHONE_PREFIX_RE.test(prefix) ||
      PII_LABEL_PREFIX_RE.test(prefix) ||
      UNAMBIGUOUS_PII_LABEL_WITH_QUALIFIER_RE.test(prefix) ||
      hasBankQualifiedAccountPrefix(prefix)
    ) {
      return full
    }
    return " "
  })
}

function countMatches(text: string, regex: RegExp): number {
  const re = new RegExp(regex.source, regex.flags)
  let count = 0
  while (re.exec(text) !== null) {
    count += 1
  }
  return count
}

function stripProtectedNonPii(text: string): string {
  let cleaned = text
  for (const pattern of PROTECTED_NON_PII_PATTERNS) {
    cleaned = cleaned.replace(new RegExp(pattern.source, pattern.flags), " ")
  }
  return cleaned
}

function bridgeDigitEmojis(text: string): string {
  return text.replace(DIGIT_BRIDGED_EMOJI_RE, (sep) => {
    if (/[ \t]/.test(sep)) return " "
    if (sep.includes(".")) return "."
    if (/[-\u2010-\u2015\u2212]/.test(sep)) return "-"
    return ""
  })
}

function isValidCalendarDay(day: number, month: number, year = 2024): boolean {
  if (month < 1 || month > 12 || day < 1 || day > 31) return false
  const date = new Date(Date.UTC(year, month - 1, day))
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day
}

function hasDisqualifyingRangePrefix(text: string, offset: number, allowBareAccountWord = false): boolean {
  const prefix = text.slice(Math.max(0, offset - 64), offset)
  if (
    RANGE_LEADING_DIGIT_GROUP_PREFIX_RE.test(prefix) ||
    VN_INTL_PHONE_PREFIX_RE.test(prefix) ||
    UNAMBIGUOUS_PII_LABEL_WITH_QUALIFIER_RE.test(prefix) ||
    hasBankQualifiedAccountPrefix(prefix) ||
    RANGE_PII_CONTACT_PREFIX_RE.test(prefix)
  ) {
    return true
  }
  return !allowBareAccountWord && PII_LABEL_PREFIX_RE.test(prefix)
}

function prepareTypographicDashScan(text: string): string {
  // Strip unlabeled currency amounts before replacing typographic dashes so tight
  // currency ranges like `150000000 đ–200000000 đ` or `Quỹ–150000000 đ` remain exempt.
  let prepared = stripUnlabeledCurrencyAmounts(text)

  prepared = prepared.replace(
    new RegExp(TYPO_DAY_MONTH_TO_DATE_RE.source, TYPO_DAY_MONTH_TO_DATE_RE.flags),
    (full, d1Str: string, _sep: string, m1Str: string, d2Str: string, m2Str: string, yStr: string, offset: number) => {
      const hasFourDigitYear = yStr.length === 4
      if (hasDisqualifyingRangePrefix(prepared, offset, hasFourDigitYear)) return full
      const d1 = Number(d1Str)
      const m1 = Number(m1Str)
      const d2 = Number(d2Str)
      const m2 = Number(m2Str)
      const year = hasFourDigitYear ? Number(yStr) : 2000 + Number(yStr)
      const crossesNewYear = hasFourDigitYear && m1 > m2
      const startYear = crossesNewYear ? year - 1 : year
      if (
        !isValidCalendarDay(d1, m1, startYear) ||
        !isValidCalendarDay(d2, m2, year) ||
        (!crossesNewYear && !(m1 < m2 || (m1 === m2 && d1 < d2)))
      ) {
        return full
      }
      return " "
    }
  )

  prepared = prepared.replace(
    new RegExp(TYPO_DAY_TO_DATE_RE.source, TYPO_DAY_TO_DATE_RE.flags),
    (full, d1Str: string, d2Str: string, _sep: string, mStr: string, yStr: string, offset: number) => {
      const hasFourDigitYear = yStr.length === 4
      if (hasDisqualifyingRangePrefix(prepared, offset, hasFourDigitYear)) return full
      const d1 = Number(d1Str)
      const d2 = Number(d2Str)
      const m = Number(mStr)
      const year = hasFourDigitYear ? Number(yStr) : 2000 + Number(yStr)
      if (d1 >= d2 || !isValidCalendarDay(d1, m, year) || !isValidCalendarDay(d2, m, year)) {
        return full
      }
      return " "
    }
  )

  prepared = prepared.replace(
    new RegExp(TYPO_MONTH_YEAR_RANGE_RE.source, TYPO_MONTH_YEAR_RANGE_RE.flags),
    (full, m1Str: string, _sep: string, y1Str: string, m2Str: string, y2Str: string, offset: number) => {
      if (hasDisqualifyingRangePrefix(prepared, offset, true)) return full
      const m1 = Number(m1Str)
      const y1 = Number(y1Str)
      const m2 = Number(m2Str)
      const y2 = Number(y2Str)
      if (!(y1 < y2 || (y1 === y2 && m1 < m2))) {
        return full
      }
      return " "
    }
  )

  prepared = prepared.replace(
    new RegExp(TYPO_DAY_MONTH_NO_YEAR_RANGE_RE.source, TYPO_DAY_MONTH_NO_YEAR_RANGE_RE.flags),
    (full, d1Str: string, _sep: string, m1Str: string, d2Str: string, m2Str: string, offset: number) => {
      if (hasDisqualifyingRangePrefix(prepared, offset)) return full
      const d1 = Number(d1Str)
      const m1 = Number(m1Str)
      const d2 = Number(d2Str)
      const m2 = Number(m2Str)
      if (!isValidCalendarDay(d1, m1) || !isValidCalendarDay(d2, m2) || !(m1 < m2 || (m1 === m2 && d1 < d2))) {
        return full
      }
      return " "
    }
  )

  // Standalone chronological year ranges (e.g. `Sao kê tài khoản 2025–2026`, `Sao kê TK 2025–2026`)
  // remain exempt while unambiguous account/PII prefixes (`STK`, `Số tài khoản`, `VCB`) still flag.
  prepared = prepared.replace(
    new RegExp(TYPO_YEAR_RANGE_RE.source, TYPO_YEAR_RANGE_RE.flags),
    (full, y1Str: string, y2Str: string, offset: number) => {
      if (Number(y1Str) >= Number(y2Str)) return full
      if (hasDisqualifyingRangePrefix(prepared, offset, true)) return full
      return " "
    }
  )

  return prepared
}

function scanNormalizedTextPiiKinds(text: string): Set<PiiKind> {
  const kinds = new Set<PiiKind>()
  // Before the currency exemption: "(+84) 912345678 đồng hành" is a phone, not an amount.
  const withoutBracketedMobiles = text.replace(
    new RegExp(BRACKETED_VN_MOBILE_RE.source, BRACKETED_VN_MOBILE_RE.flags),
    () => {
      kinds.add("phone")
      return " "
    }
  )
  let prepared = stripUnlabeledCurrencyAmounts(withoutBracketedMobiles)
  prepared = prepared.replace(new RegExp(DATE_RANGE_RE.source, DATE_RANGE_RE.flags), " ")
  const landlineRe = new RegExp(UNLABELED_VN_LANDLINE_RE.source, UNLABELED_VN_LANDLINE_RE.flags)
  prepared = prepared.replace(landlineRe, () => {
    kinds.add("phone")
    return " "
  })
  const bracketedLandlineRe = new RegExp(BRACKETED_VN_LANDLINE_RE.source, BRACKETED_VN_LANDLINE_RE.flags)
  prepared = prepared.replace(bracketedLandlineRe, () => {
    kinds.add("phone")
    return " "
  })
  const maskResult = maskStatementDescription(prepared)

  if (maskResult.redactions > 0) {
    const cccd12Delta = countMatches(maskResult.masked, CCCD_12_MASK_RE) - countMatches(prepared, CCCD_12_MASK_RE)
    const labeledCccdShortDelta =
      countMatches(maskResult.masked, LABELED_CCCD_SHORT_MASK_RE) - countMatches(prepared, LABELED_CCCD_SHORT_MASK_RE)
    const rawPhoneDelta = countMatches(maskResult.masked, PHONE_MASK_RE) - countMatches(prepared, PHONE_MASK_RE)
    const phoneDelta = Math.max(0, rawPhoneDelta - Math.max(0, labeledCccdShortDelta))
    const accountDelta = countMatches(maskResult.masked, ACCOUNT_MASK_RE) - countMatches(prepared, ACCOUNT_MASK_RE)

    if (phoneDelta > 0) kinds.add("phone")
    if (cccd12Delta > 0 || labeledCccdShortDelta > 0) kinds.add("cccd")
    if (accountDelta > 0) kinds.add("bank_account")
    if (kinds.size === 0) kinds.add("sensitive_number")
  }

  // Supplementary checks on unmasked residual text for trailing punctuation (e.g. "19034567890123.")
  // and space/dot/hyphen-grouped CCCD or labeled account numbers (e.g. "0012 0304 5678", "STK 1903 4567 8901 23").
  let residual = stripProtectedNonPii(maskResult.masked)
  const labeledCccdRe = new RegExp(LABELED_CCCD_EXTENDED_RE.source, LABELED_CCCD_EXTENDED_RE.flags)
  residual = residual.replace(labeledCccdRe, (full, digitsGroup: string) => {
    const digits = digitsGroup.replace(/\D/g, "")
    if (digits.length >= 9 && digits.length <= 12) {
      kinds.add("cccd")
      return " "
    }
    return full
  })

  const groupedCccdRe = new RegExp(GROUPED_OR_PUNCT_CCCD_12_RE.source, GROUPED_OR_PUNCT_CCCD_12_RE.flags)
  residual = residual.replace(groupedCccdRe, (full) => {
    const digits = full.replace(/\D/g, "")
    if (digits.length === 12) {
      kinds.add("cccd")
      return " "
    }
    return full
  })

  const labeledAccountRe = new RegExp(LABELED_ACCOUNT_EXTENDED_RE.source, LABELED_ACCOUNT_EXTENDED_RE.flags)
  residual = residual.replace(labeledAccountRe, (full, digitsGroup: string) => {
    const digits = digitsGroup.replace(/\D/g, "")
    if (digits.length >= 8 && digits.length <= 20) {
      kinds.add("bank_account")
      return " "
    }
    return full
  })

  if (countMatches(residual, STANDALONE_ACCOUNT_PUNCT_RE) > 0) {
    kinds.add("bank_account")
  }

  if (text.includes("@") && countMatches(text, EMAIL_REGEX) > 0) {
    kinds.add("email")
  }

  return kinds
}

/**
 * Pure browser-local Decree 13/2023 PII detector shared across public wishes,
 * comments, campaign updates, FAQ, impact reports, organizer bios, and
 * disbursement explanations (DOS/Give#1260).
 *
 * Reuses `maskStatementDescription` (read-only) so `GV...` reference codes,
 * dates, times, formatted VND amounts, unlabeled unformatted `>=100M` VND
 * currency amounts, and already-masked tokens (`****1234`) never trigger false
 * positives, adds email detection, and supplements with detector-local checks
 * for sentence-punctuated or grouped CCCD/account numbers.
 *
 * Runs a union scan on both the invisible-stripped text and the emoji-bridged
 * text so single emoji-split numbers (`0912\u200d🌱345678`) are caught without
 * fusing two emoji-separated adjacent phone numbers (`0912345678📞0987654321`)
 * into a 20-digit run that could evade detection.
 */
export function detectTextPiiKinds(raw: string): PiiKind[] {
  const invisibleStripped = raw.replace(INVISIBLE_CHARS_RE, "").trim()
  if (!invisibleStripped) return []

  const kinds = scanNormalizedTextPiiKinds(invisibleStripped)
  const keycapNormalized = invisibleStripped.replace(KEYCAP_COMBINING_RE, "").trim()
  if (keycapNormalized && keycapNormalized !== invisibleStripped) {
    for (const kind of scanNormalizedTextPiiKinds(keycapNormalized)) {
      kinds.add(kind)
    }
  }

  const bridgeBase = keycapNormalized || invisibleStripped
  if (new RegExp(TYPOGRAPHIC_DASH_RE.source).test(bridgeBase)) {
    const preparedDashText = prepareTypographicDashScan(bridgeBase)
    const typographicDashNormalized = preparedDashText.replace(TYPOGRAPHIC_DASH_RE, "-")
    if (typographicDashNormalized !== preparedDashText) {
      for (const kind of scanNormalizedTextPiiKinds(typographicDashNormalized)) {
        kinds.add(kind)
      }
    }
  }

  const emojiBridged = bridgeDigitEmojis(bridgeBase).trim()
  if (emojiBridged && emojiBridged !== bridgeBase) {
    for (const kind of scanNormalizedTextPiiKinds(emojiBridged)) {
      kinds.add(kind)
    }
    // The pass above handles non-emoji typographic-dash numbers; this loop specifically
    // covers mixed emoji + typographic-dash clusters (e.g. `0912–🌱–345–678`) where
    // emojis and typographic dashes alternate within the same number.
    for (const [cluster] of bridgeBase.matchAll(EMOJI_DASH_CLUSTER_RE)) {
      if (bridgeDigitEmojis(cluster) === cluster) continue
      // A year range is never part of a phone. Scan the text on each side of it separately, so it neither
      // hides a phone (`2025–2026 🌱 0912–🌱–345–678`, `2025–2026 🌱 0912–345–678`) nor joins unrelated numbers into one.
      for (const part of cluster.split(YEAR_RANGE_RE)) {
        const bridgedPart = bridgeDigitEmojis(part)
        const normalized = bridgedPart.replace(TYPOGRAPHIC_DASH_RE, "-")
        if (normalized === bridgedPart) continue
        if (bridgedPart === part && new RegExp(DATE_RANGE_RE.source).test(normalized)) {
          const withoutDates = normalized.replace(new RegExp(DATE_RANGE_RE.source, DATE_RANGE_RE.flags), " ")
          if (!/\d/.test(withoutDates)) continue
        }
        for (const kind of scanNormalizedTextPiiKinds(normalized)) {
          kinds.add(kind)
        }
      }
    }
    // Compound tight emoji-split + emoji-separated adjacent numbers (e.g.
    // "0912🌱345678📞0987🌱654321") collapse into a 17+ digit cluster exceeding
    // standalone 16-digit ceilings; flag fail-closed.
    const clusterRe = new RegExp(DIGIT_EMOJI_CLUSTER_RE.source, DIGIT_EMOJI_CLUSTER_RE.flags)
    for (const match of bridgeBase.matchAll(clusterRe)) {
      const collapsedDigits = match[0].replace(TIGHT_DIGIT_BRIDGED_EMOJI_RE, "")
      if (collapsedDigits.length >= 17) {
        kinds.add("sensitive_number")
        break
      }
    }
  }

  return Array.from(kinds)
}

export function formatPiiKindLabels(kinds: readonly PiiKind[]): string {
  return kinds.map((kind) => PII_KIND_LABELS[kind]).join(", ")
}
