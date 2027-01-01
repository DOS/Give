/**
 * Privacy-first in-browser PII masker for Vietnamese bank statements (DOS/Give#528).
 *
 * Automatically redacts:
 * - Vietnamese mobile phone numbers (`03/05/07/08/09xxxxxxxx`, `+84...`) -> `09****123`
 * - 12-digit Vietnamese CCCD citizen IDs (`001203045678`) -> `0012****5678`
 * - Standalone long bank account numbers (9–16 digits) -> `****1234`
 * - Counterparty account columns -> `****1234`
 *
 * Strictly protects `GV...` / `GV-DEMO-...` reference codes, dates/timestamps,
 * and formatted VND amounts (e.g. `1.500.000`, `25,000,000`) from corruption.
 */

interface Span {
  start: number
  end: number
}

const GIVE_CODE_ALPHABET = "23456789ABCDEFGHJKMNPQRSTUVWXYZ"
const LABEL_SEP_PART = "(?:\\s*[:#.-])?\\s*"
const VN_INTL_PHONE_PART = "(?:\\+84|84)[\\s.-]?(?:[35789]|2\\d)(?:[\\s.-]?\\d){8}"
const VN_DOM_PHONE_PART = "0(?:[35789]|2\\d)(?:[\\s.-]?\\d){8}"
const STRICT_VN_PHONE_PART = `${VN_INTL_PHONE_PART}|${VN_DOM_PHONE_PART}`
const ANY_LABELED_PHONE_PART = `${STRICT_VN_PHONE_PART}|\\+?\\d{7,15}`

const UNICODE_LETTER_RE = /\p{L}/u
const UNICODE_ALNUM_OR_HYPHEN_RE = /[\p{L}0-9-]/u
const ASCII_LETTER_RE = /[A-Za-z]/
const ASCII_ALNUM_RE = /[A-Za-z0-9]/
const DATE_BOUNDARY_CHAR_RE = /[\d/.-]/
const TIME_BOUNDARY_CHAR_RE = /[\d:]/
const AMOUNT_BOUNDARY_CHAR_RE = /[\d.,]/
const STANDALONE_DIGIT_BEFORE_BAD_RE = /[A-Za-z0-9.,/]/
const STANDALONE_DIGIT_AFTER_BAD_RE = /[A-Za-z0-9.,/-]/
const DIGIT_RUN_REGEX = /\d+/g

function prevCodePoint(text: string, offset: number): string {
  if (offset <= 0) return ""
  const code = text.charCodeAt(offset - 1)
  if (code >= 0xdc00 && code <= 0xdfff && offset >= 2) {
    const lead = text.charCodeAt(offset - 2)
    if (lead >= 0xd800 && lead <= 0xdbff) {
      return text.slice(offset - 2, offset)
    }
  }
  return text[offset - 1]
}

function prevIsUnicodeLetter(text: string, offset: number): boolean {
  return offset > 0 && UNICODE_LETTER_RE.test(prevCodePoint(text, offset))
}

function prevIsUnicodeAlnumOrHyphen(text: string, offset: number): boolean {
  return offset > 0 && UNICODE_ALNUM_OR_HYPHEN_RE.test(prevCodePoint(text, offset))
}

function prevIsAsciiLetter(text: string, offset: number): boolean {
  return offset > 0 && ASCII_LETTER_RE.test(text[offset - 1])
}

function prevIsAsciiAlnum(text: string, offset: number): boolean {
  return offset > 0 && ASCII_ALNUM_RE.test(text[offset - 1])
}

function isValidStandaloneDigitRunBefore(text: string, offset: number): boolean {
  if (offset === 0) return true
  const prev = text[offset - 1]
  if (STANDALONE_DIGIT_BEFORE_BAD_RE.test(prev)) return false
  if (prev === "-" && offset >= 2 && ASCII_ALNUM_RE.test(text[offset - 2])) return false
  return true
}

function isValidStandaloneDigitRunAfter(text: string, end: number): boolean {
  return end >= text.length || !STANDALONE_DIGIT_AFTER_BAD_RE.test(text[end])
}

const DEMO_PII_LABELS_PART = "CCCD|CMND|ĐTDĐ|DTDD|SĐT|SDT|PHONE|STK|SOTK|SỐ\\s*TK|SO\\s*TK|TK|ACC|ĐT|DT|TEL"
const DEMO_PII_STOP_PART = `(?:${DEMO_PII_LABELS_PART})(?:\\s*[:#.-])?\\s*[+\\d]`
const DEMO_VN_MOBILE_PART = "(?:\\+84|84)[\\s.-]?[35789](?:[\\s.-]?\\d){8}|0[35789](?:[\\s.-]?\\d){8}"
const DEMO_VN_PHONE_LOOKAHEAD_PART = `(?:${STRICT_VN_PHONE_PART})(?![\\p{L}0-9])`
const PROTECTED_GV_DEMO_REGEX = new RegExp(
  `GV-DEMO-(?!${DEMO_PII_STOP_PART}|${DEMO_VN_PHONE_LOOKAHEAD_PART})(?:(?!\\d{6})[A-Z0-9]{1,8}?(?=${DEMO_PII_STOP_PART}|(?:${DEMO_VN_MOBILE_PART})(?![\\p{L}0-9]))|(?![A-Z0-9]*\\d{6})[A-Z0-9]{2,8}(?![\\p{L}0-9]))`,
  "giu"
)

/**
 * Strict standalone PII-free `GV-DEMO-*` pattern: never matches tokens glued to
 * a preceding letter/digit/hyphen, suffixes > 8 chars, suffixes containing 6+
 * consecutive digits, or suffixes embedding PII labels (`STK`, `TK`, `SDT`, `DT`, `CCCD`, ...).
 *
 * Uses a lookbehind-free leading boundary (`(?:^|[^...])`) with the demo code
 * in capture group 1 so Safari < 16.4 parses the module cleanly.
 */
export const STANDALONE_SAFE_GV_DEMO_REGEX = new RegExp(
  `(?:^|[^\\p{L}0-9-])(GV-DEMO-(?![A-Z0-9]*\\d{6})(?![A-Z0-9]{0,8}${DEMO_PII_STOP_PART})[A-Z0-9]{2,8}(?![\\p{L}0-9]))`,
  "giu"
)
const SAFE_GV_DEMO_EXACT_RE = new RegExp(
  `^GV-DEMO-(?![A-Z0-9]*\\d{6})(?![A-Z0-9]{0,8}${DEMO_PII_STOP_PART})[A-Z0-9]{2,8}$`,
  "iu"
)

const LABELED_CCCD_REGEX = new RegExp(`(?:CCCD|CMND)${LABEL_SEP_PART}(\\d{8,16})(?!\\d)`, "giu")
const LABELED_PHONE_STRONG_REGEX = new RegExp(
  `(?:ĐTDĐ|DTDD|SĐT|SDT|PHONE)${LABEL_SEP_PART}(${ANY_LABELED_PHONE_PART})(?!\\d)`,
  "giu"
)
const LABELED_PHONE_SHORT_REGEX = new RegExp(`(?:ĐT|DT|TEL)${LABEL_SEP_PART}(${ANY_LABELED_PHONE_PART})(?!\\d)`, "giu")
const GLUED_LETTER_PHONE_REGEX = new RegExp(`(?:ĐT|DT|TEL)${LABEL_SEP_PART}(${STRICT_VN_PHONE_PART})(?!\\d)`, "giu")
const GLUED_DEMO_LABELED_PHONE_REGEX = new RegExp(
  `GV-DEMO-[A-Z0-9]{0,8}?(?:ĐT|DT|TEL)${LABEL_SEP_PART}(${ANY_LABELED_PHONE_PART})(?!\\d)`,
  "giu"
)
const LABELED_ACCOUNT_STRONG_REGEX = new RegExp(`(?:STK|SỐ\\s*TK|SO\\s*TK)${LABEL_SEP_PART}(\\d{6,20})(?!\\d)`, "giu")
const LABELED_ACCOUNT_SHORT_REGEX = new RegExp(`(?:TK|ACC)${LABEL_SEP_PART}(\\d{6,20})(?!\\d)`, "giu")
const GLUED_LETTER_ACCOUNT_REGEX = new RegExp(`(?:TK|ACC)${LABEL_SEP_PART}(\\d{9,20})(?!\\d)`, "giu")
const GLUED_DEMO_LABELED_ACCOUNT_REGEX = new RegExp(
  `GV-DEMO-[A-Z0-9]{0,8}?(?:TK|ACC)${LABEL_SEP_PART}(\\d{6,20})(?!\\d)`,
  "giu"
)
const GLUED_DEMO_MOBILE_REGEX = new RegExp(`GV-DEMO-[A-Z0-9]{0,8}?(${DEMO_VN_MOBILE_PART})(?![\\p{L}0-9])`, "giu")
const GLUED_DEMO_CCCD_REGEX = /GV-DEMO-(?:[A-Z0-9]{0,7}[A-Z])?(0\d{11})(?![\p{L}0-9])/giu
const GLUED_DEMO_ACCOUNT_REGEX = /GV-DEMO-(?:[A-Z0-9]{0,7}[A-Z])?(\d{9,20})(?![\p{L}0-9])/giu

function isValidGvChecksumCode(candidate: string): boolean {
  if (candidate.length !== 9) return false
  const upper = candidate.toUpperCase()
  if (!upper.startsWith("GV")) return false
  let sum = 0
  for (let i = 0; i < 6; i += 1) {
    const point = GIVE_CODE_ALPHABET.indexOf(upper[i + 2])
    if (point < 0) return false
    sum = (sum + (i + 2) * point) % 31
  }
  return GIVE_CODE_ALPHABET[(31 - sum) % 31] === upper[8]
}

interface ProtectedPatternSpec {
  readonly regex: RegExp
  readonly allowBefore: (text: string, offset: number) => boolean
}

const PROTECTED_PATTERNS: readonly ProtectedPatternSpec[] = [
  // Illustrative standalone demo codes (never glued to preceding tokens/hyphens, stopping before glued PII labels)
  { regex: PROTECTED_GV_DEMO_REGEX, allowBefore: (text, offset) => !prevIsUnicodeAlnumOrHyphen(text, offset) },
  // Real Give 9-character Crockford-like codes (standalone, after digits, or glued before labels/text)
  {
    regex: /GV[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{7}(?!\d)/gi,
    allowBefore: (text, offset) => !prevIsAsciiLetter(text, offset),
  },
  // Dates: DD/MM/YYYY, DD-MM-YYYY, DD.MM.YYYY, YYYY-MM-DD, YYYY/MM/DD
  {
    regex: /\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4}(?![\d/.-])/g,
    allowBefore: (text, offset) => offset === 0 || !DATE_BOUNDARY_CHAR_RE.test(text[offset - 1]),
  },
  {
    regex: /\d{4}[/.-]\d{1,2}[/.-]\d{1,2}(?![\d/.-])/g,
    allowBefore: (text, offset) => offset === 0 || !DATE_BOUNDARY_CHAR_RE.test(text[offset - 1]),
  },
  // Times: HH:MM or HH:MM:SS
  {
    regex: /\d{1,2}:\d{2}(?::\d{2})?(?![\d:])/g,
    allowBefore: (text, offset) => offset === 0 || !TIME_BOUNDARY_CHAR_RE.test(text[offset - 1]),
  },
  // Thousand-separated VND amounts (e.g., 1.500.000 or 25,000,000; never leading-zero 4-digit phone prefixes)
  {
    regex: /[1-9]\d{0,2}(?:[.,]\d{3})+(?![\d.,])/g,
    allowBefore: (text, offset) => offset === 0 || !AMOUNT_BOUNDARY_CHAR_RE.test(text[offset - 1]),
  },
]

export function collectProtectedSpans(input: string): Span[] {
  const spans: Span[] = []
  for (let i = 0; i + 9 <= input.length; i += 1) {
    const c0 = input[i]
    const c1 = input[i + 1]
    if ((c0 === "G" || c0 === "g") && (c1 === "V" || c1 === "v")) {
      if (isValidGvChecksumCode(input.slice(i, i + 9))) {
        spans.push({ start: i, end: i + 9 })
      }
    }
  }
  for (const { regex: pattern, allowBefore } of PROTECTED_PATTERNS) {
    const regex = new RegExp(pattern.source, pattern.flags)
    for (const match of input.matchAll(regex)) {
      if (match.index === undefined) continue
      if (!allowBefore(input, match.index)) continue
      spans.push({ start: match.index, end: match.index + match[0].length })
    }
  }
  return spans
}

function overlaps(span: Span, list: readonly Span[]): boolean {
  return list.some((other) => span.start < other.end && other.start < span.end)
}

interface Replacement {
  start: number
  end: number
  text: string
}

/**
 * Masks counterparty account numbers to `****1234` while preserving clearly
 * marked demo accounts (`DEMO-...`) or already-masked values (`****1234`).
 */
export function maskAccountNumber(raw: string | null | undefined): string | null {
  const trimmed = raw?.trim() ?? ""
  if (!trimmed) return null
  if (trimmed.includes("*")) return trimmed
  if (/^DEMO-/i.test(trimmed)) return trimmed

  const digits = trimmed.replace(/[\s.-]/g, "")
  if (!/^\d+$/.test(digits)) {
    // Non-numeric label (e.g. "N/A") -> leave untouched if short, mask long alnum IDs >= 9 chars
    if (trimmed.length >= 9 && /\d{6,}/.test(trimmed)) {
      return `****${trimmed.slice(-4)}`
    }
    return trimmed
  }

  if (digits.length >= 6) {
    return `****${digits.slice(-4)}`
  }
  if (digits.length >= 4) {
    return `****${digits.slice(-2)}`
  }
  return "****"
}

function formatMaskedPhone(raw: string): string {
  const digits = raw.replace(/\D/g, "")
  if (digits.startsWith("84") && (digits.length === 11 || digits.length === 12)) {
    return `0${digits[2]}****${digits.slice(-3)}`
  }
  if ((digits.length === 10 || digits.length === 11) && digits.startsWith("0")) {
    return `${digits.slice(0, 2)}****${digits.slice(-3)}`
  }
  return `****${digits.slice(-3)}`
}

function formatMaskedCccd(digits: string): string {
  if (digits.length >= 12) {
    return `${digits.slice(0, 4)}****${digits.slice(-4)}`
  }
  return `${digits.slice(0, 2)}****${digits.slice(-3)}`
}

export interface MaskResult {
  masked: string
  redactions: number
}

/**
 * Redacts Vietnamese phone numbers, CCCD/CMND numbers, and bank account numbers
 * (both standalone and glued to Vietnamese bank labels like `SDT0912345678`,
 * `STK19034567890123`, `TK1903456789`, `CCCD001203045678`) from a transfer
 * description without touching `GV` codes, dates, or formatted VND amounts.
 */
export function maskStatementDescription(raw: string): MaskResult {
  if (!raw) return { masked: "", redactions: 0 }

  const protectedSpans = collectProtectedSpans(raw)
  const claimedSpans: Span[] = [...protectedSpans]
  const replacements: Replacement[] = []

  const addMatch = (start: number, end: number, replacement: string) => {
    const span = { start, end }
    if (overlaps(span, claimedSpans)) return
    claimedSpans.push(span)
    replacements.push({ start, end, text: replacement })
  }

  // 1a. Explicit CCCD / CMND labeled numbers (spaced or glued, O(N)-safe separator)
  for (const match of raw.matchAll(LABELED_CCCD_REGEX)) {
    if (match.index === undefined) continue
    const digits = match[1]
    const end = match.index + match[0].length
    addMatch(end - digits.length, end, formatMaskedCccd(digits))
  }

  // 1b. Explicit phone labels (spaced or glued, mobile + 02x landlines, plus glued <letter>(ĐT|DT|TEL)<VN phone>)
  for (const { regex: phoneRegex, allowBefore } of [
    { regex: LABELED_PHONE_STRONG_REGEX, allowBefore: () => true },
    { regex: LABELED_PHONE_SHORT_REGEX, allowBefore: (idx: number) => !prevIsUnicodeLetter(raw, idx) },
    { regex: GLUED_LETTER_PHONE_REGEX, allowBefore: (idx: number) => prevIsUnicodeLetter(raw, idx) },
    { regex: GLUED_DEMO_LABELED_PHONE_REGEX, allowBefore: () => true },
  ]) {
    for (const match of raw.matchAll(phoneRegex)) {
      if (match.index === undefined || !allowBefore(match.index)) continue
      const value = match[1]
      const end = match.index + match[0].length
      addMatch(end - value.length, end, formatMaskedPhone(value))
    }
  }

  // 1c. Explicit bank account labels (spaced or glued, plus glued <letter>(TK|ACC)<9-20 digits>)
  for (const { regex: accountRegex, allowBefore } of [
    { regex: LABELED_ACCOUNT_STRONG_REGEX, allowBefore: () => true },
    { regex: LABELED_ACCOUNT_SHORT_REGEX, allowBefore: (idx: number) => !prevIsUnicodeLetter(raw, idx) },
    { regex: GLUED_LETTER_ACCOUNT_REGEX, allowBefore: (idx: number) => prevIsUnicodeLetter(raw, idx) },
    { regex: GLUED_DEMO_LABELED_ACCOUNT_REGEX, allowBefore: () => true },
  ]) {
    for (const match of raw.matchAll(accountRegex)) {
      if (match.index === undefined || !allowBefore(match.index)) continue
      const digits = match[1]
      const end = match.index + match[0].length
      addMatch(end - digits.length, end, `****${digits.slice(-4)}`)
    }
  }

  // 2. Vietnamese mobile phone numbers: +84 / 84 (11 digits) or 03/05/07/08/09 (10 digits),
  // optionally separated by spaces, dots, or hyphens in any grouping (e.g. 090 000 0123, 0900.000.123, +84 900 000 123).
  // Rewind to `match.index + 1` on guard rejection so valid phones starting inside a rejected span (e.g. `CK 20260912 098 765 4321`) are never skipped.
  const intlPhoneRegex = /(?:\+84|84)[\s.-]?(?:3|5|7|8|9)(?:[\s.-]?\d){8}(?![A-Za-z0-9])/g
  let phoneMatch: RegExpExecArray | null
  while ((phoneMatch = intlPhoneRegex.exec(raw)) !== null) {
    if (prevIsAsciiAlnum(raw, phoneMatch.index)) {
      intlPhoneRegex.lastIndex = phoneMatch.index + 1
      continue
    }
    const digits = phoneMatch[0].replace(/\D/g, "")
    if (digits.length === 11) {
      addMatch(phoneMatch.index, phoneMatch.index + phoneMatch[0].length, formatMaskedPhone(phoneMatch[0]))
    }
  }

  const domesticPhoneRegex = /0(?:3|5|7|8|9)(?:[\s.-]?\d){8}(?![A-Za-z0-9])/g
  while ((phoneMatch = domesticPhoneRegex.exec(raw)) !== null) {
    if (prevIsAsciiAlnum(raw, phoneMatch.index)) {
      domesticPhoneRegex.lastIndex = phoneMatch.index + 1
      continue
    }
    const digits = phoneMatch[0].replace(/\D/g, "")
    if (digits.length === 10) {
      addMatch(phoneMatch.index, phoneMatch.index + phoneMatch[0].length, formatMaskedPhone(phoneMatch[0]))
    }
  }

  for (const match of raw.matchAll(GLUED_DEMO_MOBILE_REGEX)) {
    if (match.index === undefined) continue
    const phone = match[1]
    const digits = phone.replace(/\D/g, "")
    if (digits.length === 10 || digits.length === 11) {
      const end = match.index + match[0].length
      addMatch(end - phone.length, end, formatMaskedPhone(phone))
    }
  }

  // 3 & 4. Standalone 12-digit Vietnamese CCCD starting with 0 (province codes 001..096)
  // and standalone long bank account numbers (9-16 digits, not attached to letters like FT2611... or dates/amounts),
  // scanned in a single O(N) digit-run pass.
  for (const match of raw.matchAll(DIGIT_RUN_REGEX)) {
    if (match.index === undefined) continue
    const digits = match[0]
    const start = match.index
    const end = start + digits.length
    if (!isValidStandaloneDigitRunBefore(raw, start) || !isValidStandaloneDigitRunAfter(raw, end)) continue
    if (digits.length === 12 && digits[0] === "0") {
      addMatch(start, end, formatMaskedCccd(digits))
    } else if (digits.length >= 9 && digits.length <= 16) {
      addMatch(start, end, `****${digits.slice(-4)}`)
    }
  }

  // Glued CCCDs and long digit payloads after GV-DEMO-
  for (const match of raw.matchAll(GLUED_DEMO_CCCD_REGEX)) {
    if (match.index === undefined) continue
    const digits = match[1]
    const end = match.index + match[0].length
    addMatch(end - digits.length, end, formatMaskedCccd(digits))
  }
  for (const match of raw.matchAll(GLUED_DEMO_ACCOUNT_REGEX)) {
    if (match.index === undefined) continue
    const digits = match[1]
    const end = match.index + match[0].length
    addMatch(end - digits.length, end, `****${digits.slice(-4)}`)
  }

  if (replacements.length === 0) {
    return { masked: raw, redactions: 0 }
  }

  replacements.sort((a, b) => a.start - b.start)

  let result = ""
  let cursor = 0
  for (const rep of replacements) {
    result += raw.slice(cursor, rep.start) + rep.text
    cursor = rep.end
  }
  result += raw.slice(cursor)

  return {
    masked: result,
    redactions: replacements.length,
  }
}

/**
 * Returns `true` only when `candidate` is a clean standalone `GV-DEMO-*` code
 * (2–8 ASCII alphanumeric suffix chars, `< 6` consecutive digits, zero embedded
 * PII labels, and zero redactions under `maskStatementDescription`).
 */
export function isSafeStandaloneGvDemoCode(candidate: string): boolean {
  const trimmed = candidate.trim()
  if (!SAFE_GV_DEMO_EXACT_RE.test(trimmed)) return false
  return maskStatementDescription(trimmed).redactions === 0
}
