/**
 * Pure VND quick-pick preset and live input formatting helpers (DOS/Give#357).
 *
 * Kept dependency-free so client form components never pull validation schemas
 * into the browser bundle. All formatting operates on ASCII digit strings so
 * arbitrary inputs never suffer floating-point precision loss, NaN, or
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
  /** Editable ASCII digits (may keep leading zeros while user is mid-edit, e.g. deleting "2" from "200.000"). */
  editableDigits: string
  /** Canonical integer digit string with leading zeros stripped ("" when empty or zero-only). */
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

function groupDigitsWithDots(digits: string): string {
  if (digits === "") return ""
  return digits.replace(/\B(?=(\d{3})+(?!\d))/g, ".")
}

/**
 * Validates pasted/dropped VND text against strict whole-number or consistent
 * three-digit grouping formats and returns its raw ASCII digits (preserving
 * leading zeros so partial mid-string pastes like `"0"`, `"000"`, `"050"` do
 * not lose interior/trailing zeros).
 */
function extractValidatedPasteDigits(pasted: string): string | null {
  const trimmed = pasted.trim()
  if (trimmed === "") return null

  const withoutCurrency = trimmed.replace(/[ \u00a0\u202f]*(?:vn[dđ]|₫|đ)$/i, "").trim()
  if (withoutCurrency === "") return null

  const isPlainDigits = /^[0-9]+$/.test(withoutCurrency)
  const isDotGrouped = /^0*[0-9]{1,3}(?:\.[0-9]{3})+$/.test(withoutCurrency)
  const isCommaGrouped = /^0*[0-9]{1,3}(?:,[0-9]{3})+$/.test(withoutCurrency)
  // Restrict space grouping to inline horizontal spaces so multi-line or
  // tab-separated spreadsheet cells ("20\t500", "1\n500") are rejected.
  const isSpaceGrouped = /^0*[0-9]{1,3}(?:[ \u00a0\u202f][0-9]{3})+$/.test(withoutCurrency)

  if (!isPlainDigits && !isDotGrouped && !isCommaGrouped && !isSpaceGrouped) {
    return null
  }

  return withoutCurrency.replace(/[^0-9]/g, "")
}

/**
 * Strips every non-ASCII-digit character and leading zeros from user input
 * ("200.000 ₫", "0050.000", "000").
 */
export function sanitizeVndDigits(input: string): string {
  const digits = input.replace(/[^0-9]/g, "").replace(/^0+/, "")
  return digits.slice(0, MAX_RETAINED_DIGITS)
}

/**
 * Formats an ASCII digit string with Vietnamese dot thousand separators
 * ("200000" -> "200.000"), stripping leading zeros. Never converts through
 * floating-point `Number`.
 */
export function formatVndDigits(input: string): string {
  const clean = sanitizeVndDigits(input)
  return groupDigitsWithDots(clean)
}

/**
 * Strictly parses a pasted VND string aligned with server `parseVnd`'s
 * three-digit grouping rule, plus optional currency suffix (`₫`, `đ`, `VND`,
 * `VNĐ`) and leading zeros.
 *
 * Rejects (`null`) decimals (`"1.5"`, `"1,5"`, `"50.000,00"`, `"50,000.00"`),
 * mixed separators, tab/newline-separated cells (`"20\t500"`, `"1\n500"`),
 * negative numbers (`"-50.000"`), scientific notation (`"1e6"`), and
 * multi-number text (`"50.000 VND - 2026"`) so a paste can never silently
 * inflate (e.g. 100x) or mutate a donation amount.
 *
 * Returns `""` for zero-only pastes (`"0"`, `"000"`), canonical digit strings
 * for valid pastes (capped at 18 digits so oversized pastes remain invalid on
 * server validation), or `null` when malformed.
 */
export function parseVndPaste(pasted: string): string | null {
  const digits = extractValidatedPasteDigits(pasted)
  if (digits === null) return null
  return sanitizeVndDigits(digits)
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
 * Applies a raw input `change` event (typing, mid-string edits, or
 * mobile-keyboard backspace/forward-delete over a thousand separator) and
 * computes the next editable digits, canonical digits, formatted display text,
 * and caret offset.
 *
 * Leading zeros are preserved in `editableDigits` / `formatted` during active
 * typing so deleting the first digit of a preset (e.g. `2|00.000` -> `|00.000`)
 * lets the donor type `3` to get `300.000` instead of wiping all zeros.
 * `rawDigits` always strips leading zeros for submission and preset matching,
 * and callers normalize `editableDigits` on blur.
 */
export function applyVndInputChange(
  prevFormatted: string,
  nextRaw: string,
  selectionEnd: number | null,
  inputType?: string | null
): VndInputState {
  let effectiveRaw = nextRaw
  let effectiveSelection = selectionEnd

  // Mobile virtual keyboards often emit an unidentified keydown and only fire
  // onChange when the user deletes a "." separator. Only run this heuristic
  // for delete inputs (or unknown inputType), never for insert* operations.
  const canApplySeparatorDeleteHeuristic =
    !inputType || inputType === "deleteContentBackward" || inputType === "deleteContentForward"
  if (
    canApplySeparatorDeleteHeuristic &&
    effectiveSelection !== null &&
    nextRaw.length === prevFormatted.length - 1 &&
    prevFormatted[effectiveSelection] === "." &&
    prevFormatted.slice(0, effectiveSelection) + prevFormatted.slice(effectiveSelection + 1) === nextRaw
  ) {
    if (inputType === "deleteContentForward" && effectiveSelection < nextRaw.length) {
      effectiveRaw = nextRaw.slice(0, effectiveSelection) + nextRaw.slice(effectiveSelection + 1)
    } else if (effectiveSelection > 0) {
      effectiveRaw = nextRaw.slice(0, effectiveSelection - 1) + nextRaw.slice(effectiveSelection)
      effectiveSelection = effectiveSelection - 1
    }
  }

  const allDigits = effectiveRaw.replace(/[^0-9]/g, "")
  const withoutLeadingZeros = allDigits.replace(/^0+/, "")
  const leadingZeros = allDigits.slice(0, allDigits.length - withoutLeadingZeros.length)
  // Retain up to MAX_RETAINED_DIGITS significant digits, plus leading zeros while mid-edit (bounded).
  const retainedSignificant = withoutLeadingZeros.slice(0, MAX_RETAINED_DIGITS)
  const retainedLeadingZeros = leadingZeros.slice(0, Math.max(0, MAX_RETAINED_DIGITS - retainedSignificant.length))
  const editableDigits = retainedLeadingZeros + retainedSignificant
  const rawDigits = retainedSignificant
  const formatted = groupDigitsWithDots(editableDigits)

  if (effectiveSelection === null) {
    return { editableDigits, rawDigits, formatted, caret: formatted.length }
  }

  const clampedSelection = Math.max(0, Math.min(effectiveSelection, effectiveRaw.length))
  const digitsBeforeCaret = Math.min(editableDigits.length, countAsciiDigits(effectiveRaw.slice(0, clampedSelection)))
  const caret = caretIndexForDigitCount(formatted, digitsBeforeCaret)

  return { editableDigits, rawDigits, formatted, caret }
}

/**
 * Applies a validated paste or drop into `[selectionStart, selectionEnd]` of
 * the current formatted value. Returns `null` when the pasted text is malformed
 * (e.g. decimals like `"50.000,00"` or `"1,5"`, negatives, tab/newline cells,
 * or non-VND text).
 *
 * Partial pastes preserve leading zeros inside the pasted snippet (such as
 * `"0"`, `"000"`, or `"050"`) before splicing and normalize leading zeros once
 * on the merged result without triggering the mobile separator-deletion
 * heuristic.
 */
export function applyVndPaste(
  currentFormatted: string,
  pastedText: string,
  selectionStart: number,
  selectionEnd: number
): VndInputState | null {
  const snippetDigits = extractValidatedPasteDigits(pastedText)
  if (snippetDigits === null) return null

  const isFullReplace =
    currentFormatted.length === 0 || (selectionStart === 0 && selectionEnd === currentFormatted.length)

  if (isFullReplace) {
    const rawDigits = sanitizeVndDigits(snippetDigits)
    const formatted = groupDigitsWithDots(rawDigits)
    return { editableDigits: rawDigits, rawDigits, formatted, caret: formatted.length }
  }

  const clampedStart = Math.max(0, Math.min(selectionStart, currentFormatted.length))
  const clampedEnd = Math.max(clampedStart, Math.min(selectionEnd, currentFormatted.length))
  const merged = currentFormatted.slice(0, clampedStart) + snippetDigits + currentFormatted.slice(clampedEnd)
  const nextCaretRaw = clampedStart + snippetDigits.length

  const allDigits = merged.replace(/[^0-9]/g, "")
  const withoutLeadingZeros = allDigits.replace(/^0+/, "")
  const leadingZeroCount = allDigits.length - withoutLeadingZeros.length
  const rawDigits = withoutLeadingZeros.slice(0, MAX_RETAINED_DIGITS)
  const formatted = groupDigitsWithDots(rawDigits)
  const digitsBeforeCaretRaw = countAsciiDigits(merged.slice(0, nextCaretRaw))
  const effectiveDigitsBeforeCaret = Math.min(rawDigits.length, Math.max(0, digitsBeforeCaretRaw - leadingZeroCount))

  return {
    editableDigits: rawDigits,
    rawDigits,
    formatted,
    caret: caretIndexForDigitCount(formatted, effectiveDigitsBeforeCaret),
  }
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
