import { maskStatementDescription } from "@/lib/statement-checker/privacy-masker"

export type PiiKind = "phone" | "cccd" | "bank_account" | "email" | "sensitive_number"

export const PII_KIND_LABELS: Record<PiiKind, string> = {
  phone: "Số điện thoại",
  cccd: "Số CCCD / CMND",
  bank_account: "Số tài khoản ngân hàng / CMND 9 số",
  email: "Địa chỉ email",
  sensitive_number: "Thông tin định danh / tài khoản cá nhân",
}

const EMAIL_LOCAL_CHAR_RE = /[A-Za-z0-9._%+-]/
const EMAIL_DOMAIN_RE = /^(?:[A-Za-z0-9-]+\.)+[A-Za-z]{2,}/

function hasEmailAddress(text: string): boolean {
  let at = text.indexOf("@")
  while (at !== -1) {
    let localStart = at
    while (localStart > 0 && EMAIL_LOCAL_CHAR_RE.test(text[localStart - 1])) {
      localStart -= 1
    }
    if (localStart < at && EMAIL_DOMAIN_RE.test(text.slice(at + 1, at + 260))) {
      return true
    }
    at = text.indexOf("@", at + 1)
  }
  return false
}
const DATE_RANGE_RE =
  /(?:\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4}|\d{4}[/.-]\d{1,2}[/.-]\d{1,2})\s*[-\u2010-\u2015\u2212]\s*(?:\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4}|\d{4}[/.-]\d{1,2}[/.-]\d{1,2})(?!\d|[/.-]\d)/g
const DATE_BOUNDARY_CHAR_RE = /[\d/.-]/
const TIME_BOUNDARY_CHAR_RE = /[\d:]/
const AMOUNT_BOUNDARY_CHAR_RE = /[\d.,]/
const YEAR_RANGE_BEFORE_BAD_RE = /[\d/.\-\u2010-\u2015\u2212]/
const ASCII_LETTER_RE = /[A-Za-z]/
const ASCII_ALNUM_RE = /[A-Za-z0-9]/
const UNICODE_LETTER_RE = /\p{L}/u
const UNICODE_ALNUM_RE = /[\p{L}0-9]/u
const UNICODE_ALNUM_OR_HYPHEN_RE = /[\p{L}0-9-]/u
const STANDALONE_BEFORE_BAD_RE = /[A-Za-z0-9.,/]/
const CURRENCY_BEFORE_BAD_RE = /[\p{L}0-9.,/+]/u
const MB_UNIT_BEFORE_BAD_RE = /[\p{L}0-9/.\-\u2010-\u2015\u2212]/u
const ANY_DASH_CHAR_RE = /[-\u2010-\u2015\u2212]/
const EMOJI_ZWJ_BEFORE_RE = /^(?:\p{Extended_Pictographic}|\p{Emoji_Modifier}|\ufe0f)$/u
const EMOJI_ZWJ_AFTER_RE = /^\p{Extended_Pictographic}$/u

function isAsciiDigitCode(code: number): boolean {
  return code >= 0x30 && code <= 0x39
}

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

function nextCodePoint(text: string, offset: number): string {
  if (offset >= text.length) return ""
  const code = text.charCodeAt(offset)
  if (code >= 0xd800 && code <= 0xdbff && offset + 1 < text.length) {
    const trail = text.charCodeAt(offset + 1)
    if (trail >= 0xdc00 && trail <= 0xdfff) {
      return text.slice(offset, offset + 2)
    }
  }
  return text[offset]
}

function hasValidAccountOrLandlineBefore(text: string, offset: number): boolean {
  if (offset === 0) return true
  const prev = text[offset - 1]
  if (STANDALONE_BEFORE_BAD_RE.test(prev)) return false
  if (prev === "-" && offset >= 2 && ASCII_ALNUM_RE.test(text[offset - 2])) return false
  return true
}

function hasValidCurrencyAmountBefore(text: string, offset: number): boolean {
  if (offset === 0) return true
  const prev = prevCodePoint(text, offset)
  if (CURRENCY_BEFORE_BAD_RE.test(prev)) return false
  if (prev === "-" && offset >= 2 && UNICODE_ALNUM_RE.test(prevCodePoint(text, offset - 1))) return false
  return true
}

function execAnchoredWithBeforeGuard(
  text: string,
  regex: RegExp,
  allowBefore: (source: string, offset: number) => boolean
): RegExpExecArray | null {
  const re = new RegExp(regex.source, regex.flags)
  let match: RegExpExecArray | null
  while ((match = re.exec(text)) !== null) {
    if (allowBefore(text, match.index)) {
      return match
    }
    re.lastIndex = match.index + 1
  }
  return null
}

// Benign Vietnamese typographic-dash date & year ranges stripped ONLY in the
// typographic-dash scan before converting `[\u2010-\u2015\u2212]` to ASCII `-`,
// while preserving strict calendar/chronological validation and PII-label guards
// so plain ASCII detection has zero regressions and typographic-dash PII cannot bypass.
const TYPO_DAY_MONTH_TO_DATE_RE =
  /(0?[1-9]|[12]\d|3[01])([./-])(0?[1-9]|1[0-2])[ \t]{0,4}[\u2010-\u2015\u2212][ \t]{0,4}(0?[1-9]|[12]\d|3[01])\2(0?[1-9]|1[0-2])\2((?:19|20)?\d{2})(?!\d|[/.\-\u2010-\u2015\u2212]\d)/g
const TYPO_DAY_TO_DATE_RE =
  /(0?[1-9]|[12]\d|3[01])[ \t]{0,4}[\u2010-\u2015\u2212][ \t]{0,4}(0?[1-9]|[12]\d|3[01])([./-])(0?[1-9]|1[0-2])\3((?:19|20)?\d{2})(?!\d|[/.\-\u2010-\u2015\u2212]\d)/g
const TYPO_MONTH_YEAR_RANGE_RE =
  /(0?[1-9]|1[0-2])([./-])((?:19|20)\d{2})[ \t]{0,4}[\u2010-\u2015\u2212][ \t]{0,4}(0?[1-9]|1[0-2])\2((?:19|20)\d{2})(?!\d|[/.\-\u2010-\u2015\u2212]\d)/g
const TYPO_DAY_MONTH_NO_YEAR_RANGE_RE =
  /(0?[1-9]|[12]\d|3[01])([./-])(0?[1-9]|1[0-2])[ \t]{0,4}[\u2010-\u2015\u2212][ \t]{0,4}(0?[1-9]|[12]\d|3[01])\2(0?[1-9]|1[0-2])(?!\d|[/.\-\u2010-\u2015\u2212]\d)/g
const TYPO_YEAR_RANGE_RE =
  /((?:19|20)\d{2})[ \t]{0,4}[\u2010-\u2015\u2212][ \t]{0,4}((?:19|20)\d{2})(?!\d|[/.\-\u2010-\u2015\u2212]\d)/g
const UNLABELED_VN_LANDLINE_RE = /(?:\+?84[\s.-]?|0)2\d(?:[\s.-]?\d){8}(?![A-Za-z0-9]|[\s.-]\d)/g
const BRACKETED_VN_LANDLINE_RE = /\((?:\+?84[\s.-]?)?0?2\d{1,2}\)[\s.-]?\d(?:[\s.-]?\d){6,7}(?![A-Za-z0-9]|[\s.-]\d)/g

const INVISIBLE_CHARS_TOKEN_RE =
  /[\u0000-\u0008\u000e-\u001f\u007f-\u009f\u00ad\u034f\u061c\u180e\u200b\u200c\u200e\u200f\u202a-\u202e\u2060-\u2064\u2066-\u2069\ufeff]|\u200d|[\ufe00-\ufe0f]+/gu

function shouldStripInvisibleToken(input: string, match: string, offset: number): boolean {
  if (match === "\u200d") {
    const prev = prevCodePoint(input, offset)
    const next = nextCodePoint(input, offset + 1)
    if (EMOJI_ZWJ_BEFORE_RE.test(prev) && EMOJI_ZWJ_AFTER_RE.test(next)) {
      return false
    }
  } else {
    const firstCode = match.charCodeAt(0)
    if (firstCode >= 0xfe00 && firstCode <= 0xfe0f) {
      const end = offset + match.length
      if (
        offset === 0 ||
        !isAsciiDigitCode(input.charCodeAt(offset - 1)) ||
        (end < input.length && input.charCodeAt(end) === 0x20e3)
      ) {
        return false
      }
    }
  }
  return true
}

function replaceInvisibleChars(
  input: string,
  replaceValue: string | ((substring: string, ...args: unknown[]) => string)
): string {
  const re = new RegExp(INVISIBLE_CHARS_TOKEN_RE.source, INVISIBLE_CHARS_TOKEN_RE.flags)
  return input.replace(re, (match, offset: number) => {
    if (!shouldStripInvisibleToken(input, match, offset)) {
      return match
    }
    if (typeof replaceValue === "function") {
      return replaceValue(match, offset, input)
    }
    return String(replaceValue)
  })
}

function execInvisibleChars(re: RegExp, input: string): RegExpExecArray | null {
  const scan = new RegExp(INVISIBLE_CHARS_TOKEN_RE.source, INVISIBLE_CHARS_TOKEN_RE.flags)
  scan.lastIndex = re.lastIndex
  let match: RegExpExecArray | null
  while ((match = scan.exec(input)) !== null) {
    if (shouldStripInvisibleToken(input, match[0], match.index)) {
      re.lastIndex = scan.lastIndex
      return match
    }
  }
  re.lastIndex = 0
  return null
}

/**
 * Zero-width, bidi and non-whitespace control characters, plus variation
 * selectors after a digit. They are invisible and are deleted (not spaced) so
 * they cannot split a phone or account number. ZWJ is preserved only when
 * joining two emoji components (e.g. `👨‍👩‍👧`, `👩‍❤️‍👨`, `👨🏽‍💻`) so stray ZWJ next
 * to digits (e.g. `0912\u200d🌱345678`) is always stripped.
 *
 * Implements `[Symbol.replace]` and `exec` without lookbehind regex syntax
 * so Safari `< 16.4` parses this module cleanly while keeping all callers
 * identical.
 */
export const INVISIBLE_CHARS_RE: RegExp = (() => {
  const re =
    /[\u0000-\u0008\u000e-\u001f\u007f-\u009f\u00ad\u034f\u061c\u180e\u200b\u200c\u200e\u200f\u202a-\u202e\u2060-\u2064\u2066-\u2069\ufeff]/gu
  Object.defineProperty(re, Symbol.replace, {
    value(str: string, replaceValue: string | ((substring: string, ...args: unknown[]) => string)) {
      return replaceInvisibleChars(String(str), replaceValue)
    },
  })
  Object.defineProperty(re, "exec", {
    value(str: string) {
      return execInvisibleChars(re, String(str))
    },
  })
  return re
})()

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
 * All regexes avoid lookbehind assertions for Safari < 16.4 compatibility and
 * run in strictly linear `O(N)` time on adversarial inputs.
 */
const TIGHT_DIGIT_BRIDGED_EMOJI_RE = /[\p{Extended_Pictographic}\p{Emoji_Modifier}\ufe0f\u200d]+/gu
const BRIDGE_SEP_RUN_RE = /[ \t.\-\u2010-\u2015\u2212\p{Extended_Pictographic}\p{Emoji_Modifier}\ufe0f\u200d]+/gu
const BRIDGE_EMOJI_CHAR_RE = /[\p{Extended_Pictographic}\p{Emoji_Modifier}\ufe0f\u200d]/u
// One number whose groups are joined by an emoji and single dashes (`0912–🌱–345–678`).
// Spaces and dots without an emoji end the run, so a date elsewhere in the text is not included.
// Leading `(?:^|\D)` anchor keeps matching strictly O(N) on long digit runs without lookbehind.
const EMOJI_DASH_CLUSTER_RE =
  /(?:^|\D)(\d+(?:(?:[-\u2010-\u2015\u2212]|[ \t.\-\u2010-\u2015\u2212]*[\p{Extended_Pictographic}\p{Emoji_Modifier}\ufe0f\u200d][\p{Extended_Pictographic}\p{Emoji_Modifier}\ufe0f\u200d \t.\-\u2010-\u2015\u2212]*)\d+)+)/gu
const TYPOGRAPHIC_DASH_RE = /[\u2010-\u2015\u2212]/g
const YEAR_RANGE_BODY_RE = /(?:19|20)\d{2}[-\u2010-\u2015\u2212](?:19|20)\d{2}(?!\d)(?![-\u2010-\u2015\u2212]\d)/g
const DIGIT_EMOJI_CLUSTER_RE = /(?:^|\D)(\d+(?:[\p{Extended_Pictographic}\p{Emoji_Modifier}\ufe0f\u200d]+\d+)+)/gu

function stripDigitKeycapCombining(input: string): string {
  let keycap = input.indexOf("\u20e3")
  if (keycap === -1) return input
  let out = ""
  let cursor = 0
  while (keycap !== -1) {
    let start = keycap
    while (start > cursor) {
      const code = input.charCodeAt(start - 1)
      if (code >= 0xfe00 && code <= 0xfe0f) {
        start -= 1
      } else {
        break
      }
    }
    if (start > 0 && isAsciiDigitCode(input.charCodeAt(start - 1))) {
      out += input.slice(cursor, start)
      cursor = keycap + 1
    }
    keycap = input.indexOf("\u20e3", keycap + 1)
  }
  return cursor === 0 ? input : out + input.slice(cursor)
}

function splitByYearRanges(cluster: string): string[] {
  const parts: string[] = []
  const re = new RegExp(YEAR_RANGE_BODY_RE.source, YEAR_RANGE_BODY_RE.flags)
  let cursor = 0
  let match: RegExpExecArray | null
  while ((match = re.exec(cluster)) !== null) {
    const start = match.index
    const blockedByDigit = start > 0 && isAsciiDigitCode(cluster.charCodeAt(start - 1))
    const blockedByDigitDash =
      start >= 2 && ANY_DASH_CHAR_RE.test(cluster[start - 1]) && isAsciiDigitCode(cluster.charCodeAt(start - 2))
    if (blockedByDigit || blockedByDigitDash) continue
    parts.push(cluster.slice(cursor, start))
    cursor = start + match[0].length
  }
  parts.push(cluster.slice(cursor))
  return parts
}

/**
 * Replaces Vietnamese mobile numbers with a bracketed prefix, such as
 * `(0912) 345 678`, `(+84) 912 345 678`, `[+84] 912 345 678`, or
 * `(+84) (912) 345 678`, without lookbehind regex syntax (Safari < 16.4 safe).
 * A `0` or `84` is required so a bare bracketed quantity is never treated as a
 * phone, and bare `84...` prefixes preceded by digits, dots, or commas are
 * ignored.
 */
const BRACKETED_OPEN = "[(\\[]"
const BRACKETED_CLOSE = "[)\\]]"
const BRACKETED_VN_MOBILE_TAIL = "[\\s.-]*\\d(?:[\\s.-]?\\d){5,6}(?!\\d)"
const BRACKETED_VN_MOBILE_WITH_BRACKET_RE = new RegExp(
  `(?:${BRACKETED_OPEN}\\s*(?:\\+?84[\\s.-]*0?|0)[35789]\\d{1,2}\\s*${BRACKETED_CLOSE}|${BRACKETED_OPEN}\\s*\\+?84\\s*${BRACKETED_CLOSE}[\\s.-]*(?:${BRACKETED_OPEN}\\s*0?[35789]\\d{1,2}\\s*${BRACKETED_CLOSE}|0?[35789]\\d{1,2})|${BRACKETED_OPEN}\\s*\\+?84\\s*${BRACKETED_CLOSE}[\\s.-]*${BRACKETED_OPEN}\\s*0\\s*${BRACKETED_CLOSE}[\\s.-]*[35789]\\d{1,2})${BRACKETED_VN_MOBILE_TAIL}`,
  "g"
)
const BRACKETED_VN_MOBILE_BARE84_RE = new RegExp(
  `\\+?84[\\s.-]*(?:${BRACKETED_OPEN}\\s*0?[35789]\\d{1,2}\\s*${BRACKETED_CLOSE}|${BRACKETED_OPEN}\\s*0\\s*${BRACKETED_CLOSE}[\\s.-]*[35789]\\d{1,2})${BRACKETED_VN_MOBILE_TAIL}`,
  "g"
)
const BRACKETED_VN_MOBILE_BARE0_RE = new RegExp(
  `${BRACKETED_OPEN}\\s*0\\s*${BRACKETED_CLOSE}[\\s.-]*[35789]\\d{1,2}${BRACKETED_VN_MOBILE_TAIL}`,
  "g"
)

export function replaceBracketedVnMobiles(text: string, replacer: string | ((match: string) => string)): string {
  const candidates: { start: number; end: number }[] = []

  const collect = (pattern: RegExp, allowBefore?: (source: string, offset: number) => boolean) => {
    const re = new RegExp(pattern.source, pattern.flags)
    let match: RegExpExecArray | null
    while ((match = re.exec(text)) !== null) {
      if (allowBefore && !allowBefore(text, match.index)) {
        re.lastIndex = match.index + 1
        continue
      }
      candidates.push({ start: match.index, end: match.index + match[0].length })
    }
  }

  // Collect all candidate spans against the immutable original string so pass ordering
  // and overlapping `+84`/`84` retries match the original single-pass regex across every replacer.
  collect(BRACKETED_VN_MOBILE_WITH_BRACKET_RE)
  collect(
    BRACKETED_VN_MOBILE_BARE84_RE,
    (src, offset) => offset === 0 || !AMOUNT_BOUNDARY_CHAR_RE.test(src[offset - 1])
  )
  collect(BRACKETED_VN_MOBILE_BARE0_RE)

  if (candidates.length === 0) return text
  candidates.sort((a, b) => a.start - b.start || b.end - a.end)

  const apply = (match: string) => (typeof replacer === "function" ? replacer(match) : replacer)
  let out = ""
  let cursor = 0
  for (const span of candidates) {
    if (span.start < cursor) continue
    out += text.slice(cursor, span.start) + apply(text.slice(span.start, span.end))
    cursor = span.end
  }
  return out + text.slice(cursor)
}

const CCCD_12_MASK_RE = /\d{4}\*{4}\d{4}/g
const LABELED_CCCD_SHORT_MASK_RE = /(?:CCCD|CMND)(?:\s*[:#.-])?\s*\d{2}\*{4}\d{3}(?!\d)/gi
const PHONE_MASK_RE = /(?:\d{2}\*{4}\d{3}|\*{4}\d{3})(?!\d)/g
const ACCOUNT_MASK_RE = /\*{4}\d{4}(?!\d)/g

interface GuardedPatternSpec {
  readonly regex: RegExp
  readonly allowBefore: (text: string, offset: number) => boolean
}

// Protected non-PII patterns stripped before supplementary detector-local checks
// (trailing sentence punctuation and space/dot/hyphen-grouped CCCD/accounts).
const PROTECTED_NON_PII_PATTERNS: readonly GuardedPatternSpec[] = [
  {
    regex: /GV-DEMO-[A-Z0-9]{2,8}(?![\p{L}0-9])/giu,
    allowBefore: (text, offset) => offset === 0 || !UNICODE_ALNUM_OR_HYPHEN_RE.test(prevCodePoint(text, offset)),
  },
  {
    regex: /GV[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{7}(?!\d)/gi,
    allowBefore: (text, offset) => offset === 0 || !ASCII_LETTER_RE.test(text[offset - 1]),
  },
  {
    regex: /\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4}(?![\d/.-])/g,
    allowBefore: (text, offset) => offset === 0 || !DATE_BOUNDARY_CHAR_RE.test(text[offset - 1]),
  },
  {
    regex: /\d{4}[/.-]\d{1,2}[/.-]\d{1,2}(?![\d/.-])/g,
    allowBefore: (text, offset) => offset === 0 || !DATE_BOUNDARY_CHAR_RE.test(text[offset - 1]),
  },
  {
    regex: /\d{1,2}:\d{2}(?::\d{2})?(?![\d:])/g,
    allowBefore: (text, offset) => offset === 0 || !TIME_BOUNDARY_CHAR_RE.test(text[offset - 1]),
  },
  {
    regex: /[1-9]\d{0,2}(?:[.,]\d{3})+(?![\d.,])/g,
    allowBefore: (text, offset) => offset === 0 || !AMOUNT_BOUNDARY_CHAR_RE.test(text[offset - 1]),
  },
]

const LABELED_CCCD_EXTENDED_RE =
  /(?:(?:số\s+)?(?:CCCD|CMND)(?:\s+số)?)(?:\s*[:#.-])?\s*(\d(?:[\s.-]?\d){8,11})(?![A-Za-z0-9]|[.,/-]\d)/giu
const GROUPED_OR_PUNCT_CCCD_12_RE = /0(?:[\s.-]?\d){11}(?![A-Za-z0-9]|[.,/-]\d)/g
const LABELED_ACCOUNT_STRONG_EXTENDED_RE =
  /(?:số\s+tài\s+khoản|tài\s+khoản|STK|số\s*TK|so\s*TK)(?:\s*[:#.-])?\s*(\d(?:[\s.-]?\d){7,19})(?![A-Za-z0-9]|[.,/-]\d)/giu
const LABELED_ACCOUNT_SHORT_EXTENDED_RE =
  /(?:TK|ACC)(?:\s*[:#.-])?\s*(\d(?:[\s.-]?\d){7,19})(?![A-Za-z0-9]|[.,/-]\d)/giu
const DIGIT_RUN_RE = /\d+/g
const STANDALONE_ACCOUNT_AFTER_BAD_RE = /[A-Za-z0-9]/
const STANDALONE_ACCOUNT_PUNCT_AFTER_RE = /^[.,/-]\d/
const CURRENCY_SUFFIX_RE = /[ \t]{0,15}(?:₫|(?:đồng|vn[dđ]|đ)(?![\p{L}0-9]))/iuy
const PII_LABEL_PREFIX_RE =
  /(?:số\s{1,4}tài\s{1,4}khoản|so\s{1,4}tai\s{1,4}khoan|tài\s{1,4}khoản|tai\s{1,4}khoan|số\s{0,4}TK|so\s{0,4}TK|SOTK|STK|TK|ACC|CCCD|CMND|ĐTDĐ|DTDD|SĐT|SDT|ĐT|DT|TEL|PHONE)(?:\s{1,4}(?:số|so))?(?:\s{0,4}[:#.\-\u2010-\u2015\u2212=])?\s{0,4}(?:\d{1,6}[\s.\-\u2010-\u2015\u2212]{1,2}){0,4}$/giu
const UNAMBIGUOUS_PII_LABEL_WITH_QUALIFIER_RE =
  /(?:số\s{1,4}tài\s{1,4}khoản|so\s{1,4}tai\s{1,4}khoan|số\s{0,4}TK|so\s{0,4}TK|SOTK|STK|CCCD|CMND)[^\d.;\n]{0,32}$/giu
const BANK_EXPLICIT_QUALIFIED_PREFIX_RE =
  /(?:(?:tài\s{1,4}khoản|tai\s{1,4}khoan|TK|ACC)(?:\s{0,4}[:#.\-\u2010-\u2015\u2212=]\s{0,4}|\s{1,4})(?:ngân\s{1,4}hàng|ngan\s{1,4}hang)|(?:(?:tài\s{1,4}khoản|tai\s{1,4}khoan|TK|ACC)(?:\s{0,4}[:#.\-\u2010-\u2015\u2212=]\s{0,4}|\s{1,4}))?(?:(?:ngân\s{1,4}hàng|ngan\s{1,4}hang)\s{1,4})?(?:VCB|Vietcombank|TCB|Techcombank|BIDV|MB\s{0,2}Bank|ACB|VP\s{0,2}Bank|TP\s{0,2}Bank|Vietin\s{0,2}Bank|CTG|Sacombank|STB|Agribank|OCB|VIB|MSB|HD\s{0,2}Bank|SHB|Shinhan(?:\s{0,2}Bank)?|Eximbank|SeA\s{0,2}Bank|LP\s{0,2}Bank|Nam\s{0,2}A\s{0,2}Bank|ABBANK|Bac\s{0,2}A\s{0,2}Bank|PVcom\s{0,2}Bank|Viet\s{0,2}Bank|Kienlong\s{0,2}Bank|BV\s{0,2}Bank|NCB|PG\s{0,2}Bank|Co-opBank|Woori|HSBC)|(?:(?:tài\s{1,4}khoản|tai\s{1,4}khoan|TK|ACC)(?:\s{0,4}[:#.\-\u2010-\u2015\u2212=]\s{0,4}|\s{1,4})|(?:ngân\s{1,4}hàng|ngan\s{1,4}hang)\s{1,4})MB)[\s,:#.\-\u2010-\u2015\u2212=]{1,4}$/giu
const BARE_MB_PREFIX_RE = /MB[\s,:#.\-\u2010-\u2015\u2212=]{1,4}$/giu
const MB_UNIT_QUANTITY_BEFORE_RE =
  /((?:0(?!\d)|[1-9]\d{0,5})(?:[.,]\d{1,3})?(?:[^\S\r\n]{0,2}[-\u2010-\u2015\u2212][^\S\r\n]{0,2}(?:0(?!\d)|[1-9]\d{0,5})(?:[.,]\d{1,3})?)?)[^\S\r\n]{1,4}$/gu
const MB_ORDINAL_WORD_BEFORE_RE =
  /(?:^|[^\p{L}])(?:đợt|dot|lần|lan|kỳ|ky|tháng|thang|quý|quy|năm|nam|ngày|ngay|phần|phan|mục|muc|bước|buoc|số|so)[^\S\r\n]{1,4}$/iu
const LEADING_ZERO_GROUP_PREFIX_RE = /(?:^|[^\p{L}0-9/:])0\d{2,5}[\s.\-\u2010-\u2015\u2212]{1,2}$/u
const VN_INTL_PHONE_PREFIX_RE = /(?:^|[^\p{L}0-9])(?:\+?84)\s*[)\]]?[\s.\-\u2010-\u2015\u2212]{1,4}$/u
const RANGE_LEADING_DIGIT_GROUP_PREFIX_RE =
  /(?:^|[^\p{L}0-9/:])(?:0\d{1,5}|\+?84)(?:[\s.\-\u2010-\u2015\u2212]{1,4}\d{1,6}){0,3}[\s.\-\u2010-\u2015\u2212]{1,4}$/u
const RANGE_PII_CONTACT_PREFIX_RE =
  /(?:sđt|sdt|đtdđ|dtdd|đt|dt|tel|phone|acc|hotline|zalo|liên\s{1,4}hệ|lien\s{1,4}he|lh|số\s{1,4}điện\s{1,4}thoại|so\s{1,4}dien\s{1,4}thoai|điện\s{1,4}thoại|dien\s{1,4}thoai)[\s,:#.\-\u2010-\u2015\u2212=]{1,4}$/giu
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
  const qtyMatch = execAnchoredWithBeforeGuard(
    beforeMb,
    MB_UNIT_QUANTITY_BEFORE_RE,
    (src, offset) => offset === 0 || !MB_UNIT_BEFORE_BAD_RE.test(prevCodePoint(src, offset))
  )
  if (!qtyMatch) return false
  const beforeQty = beforeMb.slice(0, qtyMatch.index)
  return !MB_ORDINAL_WORD_BEFORE_RE.test(beforeQty)
}

function hasBankQualifiedAccountPrefix(prefix: string): boolean {
  if (
    execAnchoredWithBeforeGuard(
      prefix,
      BANK_EXPLICIT_QUALIFIED_PREFIX_RE,
      (src, offset) => offset === 0 || !UNICODE_ALNUM_RE.test(prevCodePoint(src, offset))
    )
  ) {
    return true
  }
  const bareMbMatch = execAnchoredWithBeforeGuard(
    prefix,
    BARE_MB_PREFIX_RE,
    (src, offset) => offset === 0 || !UNICODE_ALNUM_RE.test(prevCodePoint(src, offset))
  )
  if (!bareMbMatch) {
    return false
  }
  const beforeMb = prefix.slice(0, bareMbMatch.index)
  return !isMegabyteUnitBeforeBareMb(beforeMb)
}

function hasPiiLabelPrefix(prefix: string): boolean {
  return Boolean(
    execAnchoredWithBeforeGuard(
      prefix,
      PII_LABEL_PREFIX_RE,
      (src, offset) => offset === 0 || !UNICODE_LETTER_RE.test(prevCodePoint(src, offset))
    )
  )
}

function hasUnambiguousPiiLabelPrefix(prefix: string): boolean {
  return Boolean(
    execAnchoredWithBeforeGuard(
      prefix,
      UNAMBIGUOUS_PII_LABEL_WITH_QUALIFIER_RE,
      (src, offset) => offset === 0 || !UNICODE_LETTER_RE.test(prevCodePoint(src, offset))
    )
  )
}

function hasRangePiiContactPrefix(prefix: string): boolean {
  return Boolean(
    execAnchoredWithBeforeGuard(
      prefix,
      RANGE_PII_CONTACT_PREFIX_RE,
      (src, offset) => offset === 0 || !UNICODE_ALNUM_RE.test(prevCodePoint(src, offset))
    )
  )
}

/**
 * Strips unlabeled unformatted `>=100M` VND currency amounts (e.g. `150000000 đ`,
 * `150000000VND`, `200000000 đồng`, `120000000₫`) so they do not trigger false-positive
 * `bank_account` warnings, while strictly preserving leading-zero IDs/phones,
 * international `84...` phone numbers (except round trailing-zero VND amounts),
 * 13+ digit bank accounts, and any number preceded by a PII label (including
 * bank-qualified or grouped prefixes).
 *
 * Scans maximal digit runs in a single O(N) pass so long digit strings never backtrack.
 */
export function stripUnlabeledCurrencyAmounts(text: string): string {
  const re = new RegExp(DIGIT_RUN_RE.source, DIGIT_RUN_RE.flags)
  let out = ""
  let cursor = 0
  let match: RegExpExecArray | null
  while ((match = re.exec(text)) !== null) {
    const digits = match[0]
    const start = match.index
    const end = start + digits.length
    if (digits.length < 9 || digits.length > 12 || digits[0] === "0") continue
    if (!hasValidCurrencyAmountBefore(text, start)) continue
    CURRENCY_SUFFIX_RE.lastIndex = end
    const suffixMatch = CURRENCY_SUFFIX_RE.exec(text)
    if (!suffixMatch || suffixMatch[0].length > 16) continue
    if (isLikelyVnIntlPhoneDigits(digits)) continue
    const prefix = text.slice(Math.max(0, start - 64), start)
    if (
      LEADING_ZERO_GROUP_PREFIX_RE.test(prefix) ||
      VN_INTL_PHONE_PREFIX_RE.test(prefix) ||
      hasPiiLabelPrefix(prefix) ||
      hasUnambiguousPiiLabelPrefix(prefix) ||
      hasBankQualifiedAccountPrefix(prefix)
    ) {
      continue
    }
    out += text.slice(cursor, start) + " "
    cursor = end + suffixMatch[0].length
  }
  return cursor === 0 ? text : out + text.slice(cursor)
}

function countMatches(
  text: string,
  regex: RegExp,
  allowMatch: (source: string, match: RegExpExecArray) => boolean = () => true
): number {
  const re = new RegExp(regex.source, regex.flags)
  let count = 0
  let match: RegExpExecArray | null
  while ((match = re.exec(text)) !== null) {
    if (allowMatch(text, match)) {
      count += 1
    }
  }
  return count
}

function stripProtectedNonPii(text: string): string {
  let cleaned = text
  for (const { regex, allowBefore } of PROTECTED_NON_PII_PATTERNS) {
    const source = cleaned
    cleaned = source.replace(new RegExp(regex.source, regex.flags), (match, offset: number) =>
      allowBefore(source, offset) ? " " : match
    )
  }
  return cleaned
}

function bridgeDigitEmojis(text: string): string {
  return text.replace(new RegExp(BRIDGE_SEP_RUN_RE.source, BRIDGE_SEP_RUN_RE.flags), (sep, offset: number) => {
    const end = offset + sep.length
    if (
      offset === 0 ||
      end >= text.length ||
      !isAsciiDigitCode(text.charCodeAt(offset - 1)) ||
      !isAsciiDigitCode(text.charCodeAt(end)) ||
      !BRIDGE_EMOJI_CHAR_RE.test(sep)
    ) {
      return sep
    }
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
    hasUnambiguousPiiLabelPrefix(prefix) ||
    hasBankQualifiedAccountPrefix(prefix) ||
    hasRangePiiContactPrefix(prefix)
  ) {
    return true
  }
  return !allowBareAccountWord && hasPiiLabelPrefix(prefix)
}

function prepareTypographicDashScan(text: string): string {
  // Strip unlabeled currency amounts before replacing typographic dashes so tight
  // currency ranges like `150000000 đ–200000000 đ` or `Quỹ–150000000 đ` remain exempt.
  let prepared = stripUnlabeledCurrencyAmounts(text)

  const dayMonthSource = prepared
  prepared = dayMonthSource.replace(
    new RegExp(TYPO_DAY_MONTH_TO_DATE_RE.source, TYPO_DAY_MONTH_TO_DATE_RE.flags),
    (full, d1Str: string, _sep: string, m1Str: string, d2Str: string, m2Str: string, yStr: string, offset: number) => {
      if (offset > 0 && DATE_BOUNDARY_CHAR_RE.test(dayMonthSource[offset - 1])) return full
      const hasFourDigitYear = yStr.length === 4
      if (hasDisqualifyingRangePrefix(dayMonthSource, offset, hasFourDigitYear)) return full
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

  const dayToDateSource = prepared
  prepared = dayToDateSource.replace(
    new RegExp(TYPO_DAY_TO_DATE_RE.source, TYPO_DAY_TO_DATE_RE.flags),
    (full, d1Str: string, d2Str: string, _sep: string, mStr: string, yStr: string, offset: number) => {
      if (offset > 0 && DATE_BOUNDARY_CHAR_RE.test(dayToDateSource[offset - 1])) return full
      const hasFourDigitYear = yStr.length === 4
      if (hasDisqualifyingRangePrefix(dayToDateSource, offset, hasFourDigitYear)) return full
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

  const monthYearSource = prepared
  prepared = monthYearSource.replace(
    new RegExp(TYPO_MONTH_YEAR_RANGE_RE.source, TYPO_MONTH_YEAR_RANGE_RE.flags),
    (full, m1Str: string, _sep: string, y1Str: string, m2Str: string, y2Str: string, offset: number) => {
      if (offset > 0 && DATE_BOUNDARY_CHAR_RE.test(monthYearSource[offset - 1])) return full
      if (hasDisqualifyingRangePrefix(monthYearSource, offset, true)) return full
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

  const dayMonthNoYearSource = prepared
  prepared = dayMonthNoYearSource.replace(
    new RegExp(TYPO_DAY_MONTH_NO_YEAR_RANGE_RE.source, TYPO_DAY_MONTH_NO_YEAR_RANGE_RE.flags),
    (full, d1Str: string, _sep: string, m1Str: string, d2Str: string, m2Str: string, offset: number) => {
      if (offset > 0 && DATE_BOUNDARY_CHAR_RE.test(dayMonthNoYearSource[offset - 1])) return full
      if (hasDisqualifyingRangePrefix(dayMonthNoYearSource, offset)) return full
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
  const yearRangeSource = prepared
  prepared = yearRangeSource.replace(
    new RegExp(TYPO_YEAR_RANGE_RE.source, TYPO_YEAR_RANGE_RE.flags),
    (full, y1Str: string, y2Str: string, offset: number) => {
      if (offset > 0 && YEAR_RANGE_BEFORE_BAD_RE.test(yearRangeSource[offset - 1])) return full
      if (Number(y1Str) >= Number(y2Str)) return full
      if (hasDisqualifyingRangePrefix(yearRangeSource, offset, true)) return full
      return " "
    }
  )

  return prepared
}

function scanNormalizedTextPiiKinds(text: string): Set<PiiKind> {
  const kinds = new Set<PiiKind>()
  // Before the currency exemption: "(+84) 912345678 đồng hành" is a phone, not an amount.
  const withoutBracketedMobiles = replaceBracketedVnMobiles(text, () => {
    kinds.add("phone")
    return " "
  })
  let prepared = stripUnlabeledCurrencyAmounts(withoutBracketedMobiles)
  const dateRangeSource = prepared
  prepared = dateRangeSource.replace(new RegExp(DATE_RANGE_RE.source, DATE_RANGE_RE.flags), (full, offset: number) =>
    offset === 0 || !DATE_BOUNDARY_CHAR_RE.test(dateRangeSource[offset - 1]) ? " " : full
  )
  // Rewind to `start + 1` on guard rejection so `+84` landlines glued after letters (e.g. `Zalo+84 24 3825 1234`)
  // retry at `84` where the preceding `+` is allowed.
  const landlineRe = new RegExp(UNLABELED_VN_LANDLINE_RE.source, UNLABELED_VN_LANDLINE_RE.flags)
  let landlineOut = ""
  let landlineCursor = 0
  let landlineMatch: RegExpExecArray | null
  while ((landlineMatch = landlineRe.exec(prepared)) !== null) {
    const start = landlineMatch.index
    if (!hasValidAccountOrLandlineBefore(prepared, start)) {
      landlineRe.lastIndex = start + 1
      continue
    }
    kinds.add("phone")
    landlineOut += prepared.slice(landlineCursor, start) + " "
    landlineCursor = start + landlineMatch[0].length
  }
  if (landlineCursor > 0) {
    prepared = landlineOut + prepared.slice(landlineCursor)
  }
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
    const allowPhoneMask = (src: string, match: RegExpExecArray) =>
      !match[0].startsWith("*") || match.index === 0 || !isAsciiDigitCode(src.charCodeAt(match.index - 1))
    const allowAccountMask = (src: string, match: RegExpExecArray) =>
      match.index === 0 || !isAsciiDigitCode(src.charCodeAt(match.index - 1))
    const rawPhoneDelta =
      countMatches(maskResult.masked, PHONE_MASK_RE, allowPhoneMask) -
      countMatches(prepared, PHONE_MASK_RE, allowPhoneMask)
    const phoneDelta = Math.max(0, rawPhoneDelta - Math.max(0, labeledCccdShortDelta))
    const accountDelta =
      countMatches(maskResult.masked, ACCOUNT_MASK_RE, allowAccountMask) -
      countMatches(prepared, ACCOUNT_MASK_RE, allowAccountMask)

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

  // Rewind to `match.index + 1` on guard rejection so valid CCCDs starting inside a rejected span
  // (e.g. `20260912 0012 0304 5678`, `HD0123 0012 0304 5678`) are never skipped.
  const groupedCccdRe = new RegExp(GROUPED_OR_PUNCT_CCCD_12_RE.source, GROUPED_OR_PUNCT_CCCD_12_RE.flags)
  let groupedOut = ""
  let groupedCursor = 0
  let groupedMatch: RegExpExecArray | null
  while ((groupedMatch = groupedCccdRe.exec(residual)) !== null) {
    const start = groupedMatch.index
    if (!hasValidAccountOrLandlineBefore(residual, start)) {
      groupedCccdRe.lastIndex = start + 1
      continue
    }
    const digits = groupedMatch[0].replace(/\D/g, "")
    if (digits.length !== 12) {
      groupedCccdRe.lastIndex = start + 1
      continue
    }
    kinds.add("cccd")
    groupedOut += residual.slice(groupedCursor, start) + " "
    groupedCursor = start + groupedMatch[0].length
  }
  if (groupedCursor > 0) {
    residual = groupedOut + residual.slice(groupedCursor)
  }

  const labeledAccountStrongRe = new RegExp(
    LABELED_ACCOUNT_STRONG_EXTENDED_RE.source,
    LABELED_ACCOUNT_STRONG_EXTENDED_RE.flags
  )
  residual = residual.replace(labeledAccountStrongRe, (full, digitsGroup: string) => {
    const digits = digitsGroup.replace(/\D/g, "")
    if (digits.length >= 8 && digits.length <= 20) {
      kinds.add("bank_account")
      return " "
    }
    return full
  })

  const labeledAccountShortSource = residual
  residual = labeledAccountShortSource.replace(
    new RegExp(LABELED_ACCOUNT_SHORT_EXTENDED_RE.source, LABELED_ACCOUNT_SHORT_EXTENDED_RE.flags),
    (full, digitsGroup: string, offset: number) => {
      if (offset > 0 && UNICODE_LETTER_RE.test(prevCodePoint(labeledAccountShortSource, offset))) {
        return full
      }
      const digits = digitsGroup.replace(/\D/g, "")
      if (digits.length >= 8 && digits.length <= 20) {
        kinds.add("bank_account")
        return " "
      }
      return full
    }
  )

  const digitRunRe = new RegExp(DIGIT_RUN_RE.source, DIGIT_RUN_RE.flags)
  let digitMatch: RegExpExecArray | null
  while ((digitMatch = digitRunRe.exec(residual)) !== null) {
    const digits = digitMatch[0]
    const start = digitMatch.index
    const end = start + digits.length
    if (digits.length < 9 || digits.length > 16) continue
    if (!hasValidAccountOrLandlineBefore(residual, start)) continue
    if (
      end < residual.length &&
      (STANDALONE_ACCOUNT_AFTER_BAD_RE.test(residual[end]) ||
        STANDALONE_ACCOUNT_PUNCT_AFTER_RE.test(residual.slice(end, end + 2)))
    ) {
      continue
    }
    kinds.add("bank_account")
    break
  }

  if (text.includes("@") && hasEmailAddress(text)) {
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
  const keycapNormalized = stripDigitKeycapCombining(invisibleStripped).trim()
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
    for (const match of bridgeBase.matchAll(EMOJI_DASH_CLUSTER_RE)) {
      const cluster = match[1]
      if (!cluster || bridgeDigitEmojis(cluster) === cluster) continue
      // A year range is never part of a phone. Scan the text on each side of it separately, so it neither
      // hides a phone (`2025–2026 🌱 0912–🌱–345–678`, `2025–2026 🌱 0912–345–678`) nor joins unrelated numbers into one.
      for (const part of splitByYearRanges(cluster)) {
        const bridgedPart = bridgeDigitEmojis(part)
        const normalized = bridgedPart.replace(TYPOGRAPHIC_DASH_RE, "-")
        if (normalized === bridgedPart) continue
        if (bridgedPart === part && new RegExp(DATE_RANGE_RE.source).test(normalized)) {
          const dateSrc = normalized
          const withoutDates = dateSrc.replace(
            new RegExp(DATE_RANGE_RE.source, DATE_RANGE_RE.flags),
            (full, offset: number) => (offset === 0 || !DATE_BOUNDARY_CHAR_RE.test(dateSrc[offset - 1]) ? " " : full)
          )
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
      const cluster = match[1]
      if (!cluster) continue
      const collapsedDigits = cluster.replace(
        new RegExp(TIGHT_DIGIT_BRIDGED_EMOJI_RE.source, TIGHT_DIGIT_BRIDGED_EMOJI_RE.flags),
        (sep, offset: number) => {
          const end = offset + sep.length
          return offset > 0 &&
            end < cluster.length &&
            isAsciiDigitCode(cluster.charCodeAt(offset - 1)) &&
            isAsciiDigitCode(cluster.charCodeAt(end))
            ? ""
            : sep
        }
      )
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
