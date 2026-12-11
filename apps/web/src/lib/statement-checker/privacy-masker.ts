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

const PROTECTED_PATTERNS: readonly RegExp[] = [
  // Illustrative demo codes
  /\bGV-DEMO-[A-Z0-9]{2,12}\b/gi,
  // Real Give 9-character Crockford-like codes
  /\bGV[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{7}\b/gi,
  // Dates: DD/MM/YYYY, DD-MM-YYYY, DD.MM.YYYY, YYYY-MM-DD, YYYY/MM/DD
  /(?<![\d/.-])\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4}(?![\d/.-])/g,
  /(?<![\d/.-])\d{4}[/.-]\d{1,2}[/.-]\d{1,2}(?![\d/.-])/g,
  // Times: HH:MM or HH:MM:SS
  /(?<![\d:])\d{1,2}:\d{2}(?::\d{2})?(?![\d:])/g,
  // Thousand-separated VND amounts (e.g., 1.500.000 or 25,000,000; never leading-zero 4-digit phone prefixes)
  /(?<![\d.,])[1-9]\d{0,2}(?:[.,]\d{3})+(?![\d.,])/g,
]

function collectProtectedSpans(input: string): Span[] {
  const spans: Span[] = []
  for (const pattern of PROTECTED_PATTERNS) {
    const regex = new RegExp(pattern.source, pattern.flags)
    for (const match of input.matchAll(regex)) {
      if (match.index === undefined) continue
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
  if (digits.startsWith("84") && digits.length === 11) {
    return `0${digits[2]}****${digits.slice(-3)}`
  }
  if (digits.length === 10 && digits.startsWith("0")) {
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
 * Redacts Vietnamese phone numbers, CCCD/CMND numbers, and standalone long bank
 * account numbers from a transfer description without touching `GV` codes, dates,
 * or formatted VND amounts.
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

  // 1. Explicit CCCD / CMND labeled numbers (9 or 12 digits)
  const labeledCccdRegex = /\b(?:CCCD|CMND)\s*[:#-]?\s*(\d{9}|\d{12})\b/gi
  for (const match of raw.matchAll(labeledCccdRegex)) {
    if (match.index === undefined) continue
    const digits = match[1]
    const digitsOffset = match[0].lastIndexOf(digits)
    const start = match.index + digitsOffset
    addMatch(start, start + digits.length, formatMaskedCccd(digits))
  }

  // 2. Vietnamese mobile phone numbers: +84 / 84 (11 digits) or 03/05/07/08/09 (10 digits),
  // optionally separated by spaces, dots, or hyphens in any grouping (e.g. 090 000 0123, 0900.000.123, +84 900 000 123).
  const intlPhoneRegex = /(?<![A-Za-z0-9])(?:\+84|84)[\s.-]?(?:3|5|7|8|9)(?:[\s.-]?\d){8}(?![A-Za-z0-9])/g
  for (const match of raw.matchAll(intlPhoneRegex)) {
    if (match.index === undefined) continue
    const digits = match[0].replace(/\D/g, "")
    if (digits.length === 11) {
      addMatch(match.index, match.index + match[0].length, formatMaskedPhone(match[0]))
    }
  }

  const domesticPhoneRegex = /(?<![A-Za-z0-9])0(?:3|5|7|8|9)(?:[\s.-]?\d){8}(?![A-Za-z0-9])/g
  for (const match of raw.matchAll(domesticPhoneRegex)) {
    if (match.index === undefined) continue
    const digits = match[0].replace(/\D/g, "")
    if (digits.length === 10) {
      addMatch(match.index, match.index + match[0].length, formatMaskedPhone(match[0]))
    }
  }

  // 3. Standalone 12-digit Vietnamese CCCD starting with 0 (province codes 001..096)
  const standaloneCccdRegex = /(?<![A-Za-z0-9.,/-])0\d{11}(?![A-Za-z0-9.,/-])/g
  for (const match of raw.matchAll(standaloneCccdRegex)) {
    if (match.index === undefined) continue
    addMatch(match.index, match.index + match[0].length, formatMaskedCccd(match[0]))
  }

  // 4. Standalone long bank account numbers (9–16 digits, not attached to letters like FT2611... or dates/amounts)
  const bankAccountRegex = /(?<![A-Za-z0-9.,/-])\d{9,16}(?![A-Za-z0-9.,/-])/g
  for (const match of raw.matchAll(bankAccountRegex)) {
    if (match.index === undefined) continue
    addMatch(match.index, match.index + match[0].length, `****${match[0].slice(-4)}`)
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
