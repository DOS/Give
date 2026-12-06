/**
 * Pure VND quick-pick preset and live input formatting helpers (DOS/Give#357).
 *
 * Kept dependency-free so client form components never pull validation schemas
 * into the browser bundle. All formatting operates on ASCII digit strings so
 * arbitrary pastes never suffer floating-point precision loss, NaN, or
 * scientific notation, while parsing strictly enforces positive safe integers
 * within the platform's 13-digit VND ceiling (matching `MAX_DONATION` and
 * `PLAN_MAX_AMOUNT`).
 */

/** Standard one-tap VND presets valid for both one-time donations and monthly plans. */
export const VND_AMOUNT_PRESETS = [50_000, 100_000, 200_000, 500_000, 1_000_000] as const

/** `contributions.intended_amount` and VietQR allow at most 13 digits. */
export const MAX_VND_DIGITS = 13
export const MAX_VND_AMOUNT = 9_999_999_999_999

/**
 * Upper bound on retained digits during typing/pasting. Intentionally larger
 * than `MAX_VND_DIGITS` (13) so pasting an oversized number (such as a 16-digit
 * bank account) is never silently truncated into a smaller valid donation;
 * both `parseVndDigits` and server schemas still reject anything > 13 digits.
 */
const MAX_RETAINED_DIGITS = 18

export interface VndAmountBounds {
  min?: number
  max?: number
}

export interface VndInputState {
  /** Clean integer digit string with no separators or leading zeros ("" when empty). */
  rawDigits: string
  /** Display string grouped by thousands with "." ("" when empty). */
  formatted: string
  /** Target caret offset in `formatted`. */
  caret: number
}

function countAsciiDigits(text: string): number {
  let count = 0
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i)
    if (code >= 48 && code <= 57) count++
  }
  return count
}

/**
 * Strips every non-ASCII-digit character and leading zeros from user input or
 * pasted text ("200.000 ₫", "1,000,000 VND", "0050.000", "000").
 */
export function sanitizeVndDigits(input: string): string {
  const digits = input.replace(/[^0-9]/g, "").replace(/^0+/, "")
  return digits.slice(0, MAX_RETAINED_DIGITS)
}

/**
 * Formats an ASCII digit string with Vietnamese dot thousand separators
 * ("200000" -> "200.000"). Never converts through floating-point `Number`.
 */
export function formatVndDigits(input: string): string {
  const clean = sanitizeVndDigits(input)
  if (clean === "") return ""
  return clean.replace(/\B(?=(\d{3})+(?!\d))/g, ".")
}

/** Deterministic Vietnamese chip label ("50.000\u00a0₫") without ICU locale drift. */
export function formatVndPresetLabel(amount: number): string {
  if (!Number.isSafeInteger(amount) || amount <= 0 || amount > MAX_VND_AMOUNT) return ""
  return `${formatVndDigits(String(amount))}\u00a0₫`
}

/**
 * Parses a clean ASCII digit string into an exact positive safe integer VND
 * value within `[min, max]`, or returns `null` when empty, non-canonical, or
 * out of bounds.
 */
export function parseVndDigits(rawDigits: string, bounds: VndAmountBounds = {}): number | null {
  const min = bounds.min ?? 1
  const max = bounds.max ?? MAX_VND_AMOUNT
  if (!Number.isSafeInteger(min) || !Number.isSafeInteger(max) || min < 1 || max < min) return null
  if (rawDigits.length === 0 || rawDigits.length > MAX_VND_DIGITS) return null
  if (!/^[1-9][0-9]*$/.test(rawDigits)) return null
  const value = Number(rawDigits)
  if (!Number.isSafeInteger(value) || value < min || value > max) return null
  return value
}

/** Filters presets to strictly valid positive safe integers within `[min, max]`. */
export function getValidVndPresets(options: VndAmountBounds & { presets?: readonly number[] } = {}): readonly number[] {
  const min = options.min ?? 1
  const max = options.max ?? MAX_VND_AMOUNT
  const presets = options.presets ?? VND_AMOUNT_PRESETS
  if (!Number.isSafeInteger(min) || !Number.isSafeInteger(max) || min < 1 || max < min) return []
  return presets.filter((amount) => Number.isSafeInteger(amount) && amount >= min && amount <= max)
}

/** Returns the preset matching `rawDigits` (within bounds), or `null`. */
export function matchVndPreset(
  rawDigits: string,
  presets: readonly number[] = VND_AMOUNT_PRESETS,
  bounds: VndAmountBounds = {}
): number | null {
  const value = parseVndDigits(rawDigits, bounds)
  if (value === null) return null
  return presets.includes(value) ? value : null
}

/** Maps a count of digits before the caret onto the corresponding index in `formatted`. */
export function caretIndexForDigitCount(formatted: string, digitCount: number): number {
  if (digitCount <= 0 || formatted.length === 0) return 0
  let seen = 0
  for (let i = 0; i < formatted.length; i++) {
    const code = formatted.charCodeAt(i)
    if (code >= 48 && code <= 57) {
      seen++
      if (seen === digitCount) return i + 1
    }
  }
  return formatted.length
}

/**
 * Applies a raw input `change` event (typing, pasting, mid-string edits, or
 * mobile-keyboard backspace over a thousand separator) and computes the next
 * clean digits, formatted display text, and caret offset.
 */
export function applyVndInputChange(
  prevFormatted: string,
  nextRaw: string,
  selectionEnd: number | null
): VndInputState {
  let effectiveRaw = nextRaw
  let effectiveSelection = selectionEnd

  // Mobile virtual keyboards often emit an unidentified keydown and only fire
  // onChange when the user taps Backspace right after a "." separator. Without
  // this check, deleting only the dot leaves the same digits and appears stuck.
  if (
    effectiveSelection !== null &&
    effectiveSelection > 0 &&
    nextRaw.length === prevFormatted.length - 1 &&
    prevFormatted[effectiveSelection] === "." &&
    prevFormatted.slice(0, effectiveSelection) + prevFormatted.slice(effectiveSelection + 1) === nextRaw
  ) {
    effectiveRaw = nextRaw.slice(0, effectiveSelection - 1) + nextRaw.slice(effectiveSelection)
    effectiveSelection = effectiveSelection - 1
  }

  const allDigits = effectiveRaw.replace(/[^0-9]/g, "")
  const withoutLeadingZeros = allDigits.replace(/^0+/, "")
  const leadingZeroCount = allDigits.length - withoutLeadingZeros.length
  const rawDigits = withoutLeadingZeros.slice(0, MAX_RETAINED_DIGITS)
  const formatted = formatVndDigits(rawDigits)

  if (effectiveSelection === null) {
    return { rawDigits, formatted, caret: formatted.length }
  }

  const clampedSelection = Math.max(0, Math.min(effectiveSelection, effectiveRaw.length))
  const rawDigitsBeforeCaret = countAsciiDigits(effectiveRaw.slice(0, clampedSelection))
  const effectiveDigitsBeforeCaret = Math.min(rawDigits.length, Math.max(0, rawDigitsBeforeCaret - leadingZeroCount))
  const caret = caretIndexForDigitCount(formatted, effectiveDigitsBeforeCaret)

  return { rawDigits, formatted, caret }
}

/**
 * Handles desktop Backspace or Delete when a collapsed caret sits directly
 * adjacent to a "." thousand separator, deleting the digit on the far side of
 * the dot so keyboard editing never feels stuck. Returns `null` when normal
 * browser editing should proceed.
 */
export function applyVndSeparatorKey(
  formatted: string,
  key: "Backspace" | "Delete",
  selectionStart: number,
  selectionEnd: number
): VndInputState | null {
  if (selectionStart !== selectionEnd) return null

  if (key === "Backspace" && selectionStart >= 2 && formatted[selectionStart - 1] === ".") {
    const nextRaw = formatted.slice(0, selectionStart - 2) + formatted.slice(selectionStart)
    return applyVndInputChange(formatted, nextRaw, selectionStart - 2)
  }

  if (key === "Delete" && selectionStart + 1 < formatted.length && formatted[selectionStart] === ".") {
    const nextRaw = formatted.slice(0, selectionStart) + formatted.slice(selectionStart + 2)
    return applyVndInputChange(formatted, nextRaw, selectionStart)
  }

  return null
}
