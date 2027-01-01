import { INVISIBLE_CHARS_RE, stripUnlabeledCurrencyAmounts } from "./pii-guard"

/**
 * Shared client-safe, lookbehind-free Decree 13 glued-PII scanner helpers for
 * browser-local HTML5 Canvas 2D share/certificate/receipt cards (Give v127A,
 * DOS/Give#1676).
 *
 * Strict invariants:
 * - Zero `server-only`, Node, Supabase, React, or AI SDK imports; zero network
 *   requests; zero browser storage or cookies; 0 VND AI Gateway spend.
 * - Zero Safari `< 16.4` regex lookbehind assertions.
 * - Zero U+2014 em-dashes in comments or code.
 */

/** Combining marks immediately following a digit (lookbehind-free capture). */
const DIGIT_COMBINING_RE = /(\d)[\u0300-\u036f\u20e3]+/g
const UNICODE_DASH_NORMALIZE_RE = /[\u2010-\u2015\u2212]/g

/** Glued letter-adjacent phone & account matchers (e.g. `Lan0912345678`, `VCB19034567890123`, `Lan0912 345 678`). */
const GLUED_VN_PHONE_TOKEN_RE =
  /(^|[^\d])((?:\+?84|0)(?:[35789]|2\d)(?:[\s._\-/\u2022\u00b7\p{Extended_Pictographic}\p{Emoji_Modifier}\u200d]{0,3}\d){8})(?!\d)/gu
const GLUED_GENERIC_INTL_PHONE_TOKEN_RE =
  /(^|[^\d])(\+\d{1,3}[\s._\-/\u2022\u00b7()]*(?:\(\d{1,4}\)[\s._\-/\u2022\u00b7()]*)?\d(?:[\s._\-/\u2022\u00b7()]?\d){6,13})(?!\d)/gu
const GLUED_GROUPED_DIGITS_RE =
  /(^|[^\d])(\d{2,6}(?:[\s._\-/\u2022\u00b7\p{Extended_Pictographic}\p{Emoji_Modifier}\u200d]+\d{2,6}){2,6})(?!\d)/gu
/** Two-group+ letter-glued bank account matcher (e.g. `VCB19034567 890123`, `VCB190 3456 7890123`, `VCB19034567📞890123`). */
const GLUED_SEP_CLASS = "[\\s._\\-/\\u2022\\u00b7\\p{Extended_Pictographic}\\p{Emoji_Modifier}\\u200d]+"
/** Consumes all 2+ contiguous digit groups (up to 16 digits per group) so multi-group tails (`2345`, `7890123`, `901234567`) cannot leak. */
const GLUED_MULTI_GROUP_STRIP_RE = new RegExp(`(\\p{L})(\\d{2,16}(?:${GLUED_SEP_CLASS}\\d{2,16})+)(?!\\d)`, "gu")
const GLUED_GROUP_SPLIT_RE = new RegExp(GLUED_SEP_CLASS, "u")
const GLUED_TWO_GROUP_SPACE_PARTS_RE = /^(\d{1,2}|20\d{2})(?:[ \t]+-[ \t]+|[ \t]+)([1-9]\d{3,11})$/
const GLUED_LABEL_SPLIT_RE = /^(\d{1,2}|20\d{2})(?:[ \t]+-[ \t]+|[ \t]+)([\s\S]+)$/
const GLUED_DATE_OR_YEAR_THEN_AMOUNT_RE =
  /^((?:\d{1,2}[/.-]\d{1,2}[/.-](?:\d{2}|(?:19|20)\d{2})(?:[ \t]*-[ \t]*\d{1,2}[/.-]\d{1,2}[/.-](?:\d{2}|(?:19|20)\d{2}))?|(?:0?[1-9]|1[0-2])[/.-](?:19|20)\d{2}|(?:19|20)\d{2}[ \t]*-[ \t]*(?:19|20)\d{2}))(?:[ \t]+-[ \t]+|[ \t]+)([\s\S]+)$/
const GLUED_YEAR_RANGE_THEN_AMOUNT_RE =
  /^(?:\d{1,2}(?:[ \t]*-[ \t]*|[ \t]+))?((?:19|20)\d{2})[ \t]*-[ \t]*((?:19|20)\d{2})(?:[ \t]+-[ \t]+|[ \t]+)([1-9]\d{0,2}(?:[.,]\d{3})+)$/
const DOTTED_VND_RANGE_TAIL_RE = /^[ \t]*-[ \t]*[1-9]\d{0,2}(?:[.,]\d{3})+/
const COHORT_MONTH_YEAR_AMOUNT_RE =
  /^(?:0?[1-9]|1[0-2])[/.-](?:19|20)\d{2}(?:[ \t]+-[ \t]+|[ \t]+)([1-9]\d{0,2}(?:[.,]\d{3})+(?:[ \t]*-[ \t]*[1-9]\d{0,2}(?:[.,]\d{3})+)?)$/
const COHORT_MONTH_YEAR_COUNT_RE =
  /^(?:0?[1-9]|1[0-2])[/.-](?:19|20)\d{2}(?:[ \t]+-[ \t]+|[ \t]+)([1-9]\d{0,2}[.,]\d{3})$/
const VND_PREFIX_BEFORE_RE = /(?:^|[^\p{L}\d])VN[DĐ]$/iu
const DOTTED_VND_EXACT_RE = /^[1-9]\d{0,2}(?:[.,]\d{3})+$/
const DOTTED_VND_RANGE_EXACT_RE = /^[1-9]\d{0,2}(?:[.,]\d{3})+[ \t]*-[ \t]*[1-9]\d{0,2}(?:[.,]\d{3})+$/
const SPACE_GROUPED_VND_EXACT_RE = /^[1-9]\d{0,2}(?:[ \t]+\d{3})+$/
const COUNT_NOUN_AFTER_RE =
  /^[ \t]+(?:suất|phần|cây|quyển|cuốn|bộ|chiếc|cặp|áo|sách|hộp|gói|túi|bình|bếp|lớp|ngôi|nhà|giường|em|bé|cháu|trẻ|học[ \t]+bổng|học[ \t]+sinh|bệnh[ \t]+nhân|thùng|bát|hộ|gia[ \t]+đình|người|bữa)(?=$|[^\p{L}\d])/iu
const TIME_HOUR_AFTER_RE = /^(?:h(?:[0-5]\d)?|:[0-5]\d|[ \t]+giờ)(?=$|[^\p{L}\d])/iu
const GLUED_LONG_DIGIT_RUN_RE = /(^|[^\d])(\d{9,})(?!\d)/gu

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

interface TextSpan {
  readonly start: number
  readonly end: number
}

function normalizeForGluedScan(raw: string): string {
  return raw.replace(INVISIBLE_CHARS_RE, "").replace(DIGIT_COMBINING_RE, "$1").replace(UNICODE_DASH_NORMALIZE_RE, "-")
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

/** Validates single dates and short event date ranges against the real Gregorian calendar. */
export function isSafeDateOrRangeCluster(raw: string): boolean {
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
    const yearRaw = dmy[4]!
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
  const prev = text[digitStartOffset - 1]!
  if (!/^[kKtT]$/.test(prev)) return false
  return digitStartOffset === 1 || !/[\p{L}\d]/u.test(text[digitStartOffset - 2]!)
}

/** Allows cohort-prefixed dates/year ranges such as `K01 2025-2026` or `T01 01/05/2026`. */
export function isLetterGluedCohortDateOrYearRange(text: string, digitStartOffset: number, body: string): boolean {
  if (!hasCohortWordBefore(text, digitStartOffset)) return false
  const match = /^0\d(?:\s*-\s*|\s+)([\s\S]+)$/.exec(body)
  if (!match) return false
  const rest = match[1]!.trim()
  const yearRange = /^((?:19|20)\d{2})\s*-\s*((?:19|20)\d{2})$/.exec(rest)
  if (yearRange) return Number(yearRange[1]) <= Number(yearRange[2])
  return isSafeDateOrRangeCluster(rest)
}

/** Allows cohort-prefixed grouped date/year sequences such as `K65 2025-2026` or `T09/2026 1000`. */
export function isLetterGluedCohortGroupedPattern(text: string, digitStartOffset: number, body: string): boolean {
  if (!hasCohortWordBefore(text, digitStartOffset)) return false
  const cohortYear = /^\d{1,2}(?:\s*-\s*|\s+)((?:19|20)\d{2})\s*-\s*((?:19|20)\d{2})$/.exec(body)
  if (cohortYear && Number(cohortYear[1]) <= Number(cohortYear[2])) return true
  if (/^(?:0?[1-9]|1[0-2])[/.-](?:19|20)\d{2}\s+\d{1,5}$/.test(body)) return true
  const cohortDate = /^\d{1,2}(?:\s*-\s*|\s+)([\s\S]+)$/.exec(body)
  if (cohortDate && isSafeDateOrRangeCluster(cohortDate[1]!.trim())) return true
  return false
}

function parseCalendarDateMs(raw: string): number | null {
  const compact = raw.replace(/\s+/g, "")
  const dmy = /^(\d{1,2})([/.-])(\d{1,2})\2(\d{2}|(?:19|20)\d{2})$/.exec(compact)
  if (dmy) {
    const day = Number(dmy[1])
    const month = Number(dmy[3])
    const yearRaw = dmy[4]!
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
  if (VND_PREFIX_BEFORE_RE.test(source.slice(Math.max(0, offset - 4), offset))) return true
  return !/[\p{L}\d/.]/u.test(prev)
}

function isStandaloneYearDashPrefix(source: string, offset: number): boolean {
  const window = source.slice(Math.max(0, offset - 20), offset)
  // Restrict to modern campaign years `20xx` (standalone or glued to a label like `Tết2026 - `) so BIN/bank prefix `1903 - 456.789.012` stays caught.
  if (!/(?:^|[^\d/.-])20\d{2}[ \t]*-[ \t]*$/u.test(window)) return false
  return !/\d[\s._\-/\u2022\u00b7]+20\d{2}[ \t]*-[ \t]*$/u.test(window)
}

function isStandaloneYearRangePrefix(source: string, offset: number): boolean {
  const window = source.slice(Math.max(0, offset - 20), offset)
  // Allow `20xx` (standalone or glued to a label like `Tết2026`) with optional dash or spaces before currency-suffixed ranges.
  if (!/(?:^|[^\d/.-])20\d{2}(?:[ \t]*-[ \t]*|[ \t]+)$/u.test(window)) return false
  return !/\d[\s._\-/\u2022\u00b7]+20\d{2}(?:[ \t]*-[ \t]*|[ \t]+)$/u.test(window)
}

function isStandaloneMonthYearPrefix(source: string, offset: number): boolean {
  const window = source.slice(Math.max(0, offset - 20), offset)
  if (!/(?:^|[^\d/.-])(?:0?[1-9]|1[0-2])[/.-]20\d{2}(?:[ \t]*-[ \t]*|[ \t]+)$/u.test(window)) return false
  return !/\d[\s._\-/\u2022\u00b7]+(?:0?[1-9]|1[0-2])[/.-]20\d{2}(?:[ \t]*-[ \t]*|[ \t]+)$/u.test(window)
}

function mergeDashJoinedSpans(source: string, spans: readonly TextSpan[]): TextSpan[] {
  if (spans.length <= 1) return [...spans]
  const sorted = [...spans].sort((a, b) => a.start - b.start || a.end - b.end)
  const merged: TextSpan[] = [sorted[0]!]
  for (let i = 1; i < sorted.length; i++) {
    const prev = merged[merged.length - 1]!
    const curr = sorted[i]!
    if (curr.start <= prev.end || /^[ \t]*-[ \t]*$/.test(source.slice(prev.end, curr.start))) {
      merged[merged.length - 1] = { start: prev.start, end: Math.max(prev.end, curr.end) }
    } else {
      merged.push(curr)
    }
  }
  return merged
}

/**
 * Finds safe dotted VND amount and amount-range spans so:
 * - Mid-amount phone fragments inside `Gói 1.050.000 - 2.000.000đ` are skipped.
 * - Dotted VND amounts without trailing suffix are allowed immediately after a
 *   complete safe dotted amount (`100.000.000 - 200.000.000`) or standalone
 *   `20XX - ` (`2026 - 100.000.000`), while `VCB1903 456.789.012` and
 *   `1903 - 456.789.012` stay flagged.
 */
function findSafeDottedAmountSpans(source: string): TextSpan[] {
  const rawSpans: TextSpan[] = []
  for (const match of source.matchAll(new RegExp(DOTTED_VND_RANGE_RE.source, "giu"))) {
    const start = match.index ?? 0
    if (!hasSafeAmountBefore(source, start)) continue
    const before = source.slice(Math.max(0, start - 8), start)
    if (/\d{3,}[\s._\-/\u2022\u00b7]+$/.test(before) && !isStandaloneYearRangePrefix(source, start)) continue
    rawSpans.push({ start, end: start + match[0].length })
  }

  let lastSafeDottedEnd = -1
  for (const match of source.matchAll(new RegExp(DOTTED_VND_AMOUNT_RE.source, "g"))) {
    const start = match.index ?? 0
    const end = start + match[0].length
    if (!hasSafeAmountBefore(source, start)) continue
    const hasCurrencySuffix = CURRENCY_SUFFIX_AFTER_RE.test(source.slice(end))
    if (!hasCurrencySuffix) {
      const before = source.slice(Math.max(0, start - 8), start)
      if (/\d{3,}[\s._\-/\u2022\u00b7]+$/.test(before)) {
        const afterSafeDotted = lastSafeDottedEnd >= 0 && /^[ \t]*-[ \t]*$/.test(source.slice(lastSafeDottedEnd, start))
        const afterYearWithCountNoun =
          (isStandaloneYearRangePrefix(source, start) || isStandaloneMonthYearPrefix(source, start)) &&
          countDigits(match[0]) <= 6 &&
          COUNT_NOUN_AFTER_RE.test(source.slice(end))
        if (!afterSafeDotted && !isStandaloneYearDashPrefix(source, start) && !afterYearWithCountNoun) continue
      }
    }
    rawSpans.push({ start, end })
    lastSafeDottedEnd = end
  }

  return mergeDashJoinedSpans(source, rawSpans)
}

function isInsideSpan(spans: readonly TextSpan[], start: number, end: number): boolean {
  return spans.some((span) => start >= span.start && end <= span.end)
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
  // 2. Replace safe dotted VND ranges and amounts (including valid post-amount and post-`20XX - ` forms).
  const vndSource = out
  const safeSpans = findSafeDottedAmountSpans(vndSource)
  if (safeSpans.length > 0) {
    let cursor = 0
    let rebuilt = ""
    for (const span of safeSpans) {
      rebuilt += vndSource.slice(cursor, span.start) + " "
      cursor = span.end
    }
    rebuilt += vndSource.slice(cursor)
    out = rebuilt
  }
  // 3. Strip space-grouped VND amounts with an explicit currency suffix (e.g. `150 000 000 đ`).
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

function isSafeTwoGroupGluedCandidate(text: string, digitStart: number, digitEnd: number, body: string): boolean {
  // Allow standalone `20XX - 50000` / `20XX 5000` campaign year + short count (e.g. `Tết2026 - 50000 suất quà`).
  if (/^20\d{2}(?:\s+-\s+|\s+)[1-9]\d{0,4}$/.test(body)) return true
  // Allow 6-digit counts after glued year (e.g. `Tết2026 - 100000 suất quà`) only when followed by a count noun.
  if (/^20\d{2}(?:\s+-\s+|\s+)[1-9]\d{5}$/.test(body) && COUNT_NOUN_AFTER_RE.test(text.slice(digitEnd))) {
    return true
  }
  // Allow explicit standalone `VND` prefix before an unformatted range (`VND500000 - 1000000`).
  const prefixWindow = text.slice(Math.max(0, digitStart - 4), digitStart)
  if (VND_PREFIX_BEFORE_RE.test(prefixWindow) && /^[1-9]\d{2,7}\s*-\s*[1-9]\d{2,7}$/.test(body)) {
    return true
  }
  // Allow short label (1-2 digits or `20XX`) + space + non-zero unformatted amount directly followed by a VND unit
  // (e.g. `K65 5000000đ`, `Covid19 5000000đ`, `Quỹ2026 500000đ`), keeping `VCB19034567 890123đ` flagged.
  if (GLUED_TWO_GROUP_SPACE_PARTS_RE.test(body) && CURRENCY_SUFFIX_AFTER_RE.test(text.slice(digitEnd))) {
    return true
  }
  return false
}

function isSafeOrderedFullDateRange(raw: string): boolean {
  const match =
    /^(\d{1,2}[/.-]\d{1,2}[/.-](?:\d{2}|(?:19|20)\d{2}))[ \t]*-[ \t]*(\d{1,2}[/.-]\d{1,2}[/.-](?:\d{2}|(?:19|20)\d{2}))$/.exec(
      raw.trim()
    )
  if (!match) return false
  const ms1 = parseCalendarDateMs(match[1]!)
  const ms2 = parseCalendarDateMs(match[2]!)
  return ms1 !== null && ms2 !== null && ms1 <= ms2
}

function hasCurrencyOrRangeCurrencySuffix(text: string, digitEnd: number): boolean {
  const after = text.slice(digitEnd)
  if (CURRENCY_SUFFIX_AFTER_RE.test(after)) return true
  const rangeTail = DOTTED_VND_RANGE_TAIL_RE.exec(after)
  return rangeTail !== null && CURRENCY_SUFFIX_AFTER_RE.test(after.slice(rangeTail[0].length))
}

function isSafeGluedLabelRemainder(text: string, digitStart: number, digitEnd: number, candidate: string): boolean {
  const yearRangeThenAmount = GLUED_YEAR_RANGE_THEN_AMOUNT_RE.exec(candidate)
  if (yearRangeThenAmount) {
    const y1 = Number(yearRangeThenAmount[1])
    const y2 = Number(yearRangeThenAmount[2])
    if (y1 <= y2 && hasCurrencyOrRangeCurrencySuffix(text, digitEnd)) return true
  }
  const match = GLUED_LABEL_SPLIT_RE.exec(candidate)
  if (!match) return false
  const label = match[1]!
  const rest = match[2]!.trim()
  if (isSafeDateOrRangeCluster(rest) || isSafeOrderedFullDateRange(rest)) return true
  const hasCurrencySuffix = CURRENCY_SUFFIX_AFTER_RE.test(text.slice(digitEnd))
  const isCohort = hasCohortWordBefore(text, digitStart)
  const isSafeAmountRest = (value: string) => {
    if (DOTTED_VND_EXACT_RE.test(value)) {
      if (hasCurrencyOrRangeCurrencySuffix(text, digitEnd)) return true
      if (label.length <= 2 && isCohort) return true
      return countDigits(value) <= 6 && COUNT_NOUN_AFTER_RE.test(text.slice(digitEnd))
    }
    if (DOTTED_VND_RANGE_EXACT_RE.test(value) || SPACE_GROUPED_VND_EXACT_RE.test(value)) {
      return hasCurrencySuffix
    }
    if (/^[1-9]\d{0,5}$/.test(value)) {
      return COUNT_NOUN_AFTER_RE.test(text.slice(digitEnd))
    }
    return false
  }
  if (isSafeAmountRest(rest)) return true
  const dateThenAmount = GLUED_DATE_OR_YEAR_THEN_AMOUNT_RE.exec(rest)
  if (dateThenAmount) {
    const prefix = dateThenAmount[1]!.trim()
    const tail = dateThenAmount[2]!.trim()
    const validPrefix =
      isSafeDateOrRangeCluster(prefix) ||
      isSafeOrderedFullDateRange(prefix) ||
      /^(?:0?[1-9]|1[0-2])[/.-](?:19|20)\d{2}$/.test(prefix)
    if (validPrefix && isSafeAmountRest(tail)) {
      return true
    }
    if (
      (isSafeDateOrRangeCluster(prefix) || isSafeOrderedFullDateRange(prefix)) &&
      /^(?:[01]?\d|2[0-3])$/.test(tail) &&
      TIME_HOUR_AFTER_RE.test(text.slice(digitEnd))
    ) {
      return true
    }
  }
  return false
}

function isSafeVndPrefixedDottedAmount(text: string, digitStart: number, digitEnd: number, candidate: string): boolean {
  const prefixWindow = text.slice(Math.max(0, digitStart - 4), digitStart)
  if (!VND_PREFIX_BEFORE_RE.test(prefixWindow)) return false
  if (DOTTED_VND_EXACT_RE.test(candidate)) return true
  return DOTTED_VND_RANGE_EXACT_RE.test(candidate) && CURRENCY_SUFFIX_AFTER_RE.test(text.slice(digitEnd))
}

function isSafeCohortFollowedByAmountOrDate(
  text: string,
  digitStart: number,
  digitEnd: number,
  candidate: string
): boolean {
  if (isLetterGluedCohortGroupedPattern(text, digitStart, candidate)) return true
  if (!hasCohortWordBefore(text, digitStart)) return false
  const cohortDottedAmount = /^(\d{1,2})[ \t]+([1-9]\d{0,2}(?:[.,]\d{3})+)$/.exec(candidate)
  if (cohortDottedAmount && hasCurrencyOrRangeCurrencySuffix(text, digitEnd)) {
    return true
  }
  const cohortMonthYearAmount = COHORT_MONTH_YEAR_AMOUNT_RE.exec(candidate)
  if (cohortMonthYearAmount && hasCurrencyOrRangeCurrencySuffix(text, digitEnd)) {
    return true
  }
  const cohortMonthYearCount = COHORT_MONTH_YEAR_COUNT_RE.exec(candidate)
  if (cohortMonthYearCount && COUNT_NOUN_AFTER_RE.test(text.slice(digitEnd))) {
    return true
  }
  return false
}

function isSafeGluedMultiGroupCandidate(
  text: string,
  digitStart: number,
  digitEnd: number,
  candidate: string
): boolean {
  const groupCount = candidate.split(GLUED_GROUP_SPLIT_RE).length
  if (groupCount === 2) {
    return isSafeTwoGroupGluedCandidate(text, digitStart, digitEnd, candidate)
  }
  return (
    isSafeDateOrRangeCluster(candidate) ||
    isSafeCohortFollowedByAmountOrDate(text, digitStart, digitEnd, candidate) ||
    isSafeGluedLabelRemainder(text, digitStart, digitEnd, candidate) ||
    isSafeVndPrefixedDottedAmount(text, digitStart, digitEnd, candidate)
  )
}

/**
 * Detects 2+ group letter-glued bank accounts (e.g. `VCB19034567 890123`,
 * `VCB190345 678901`, `VCB19 0345678`, `VCB190 3456 7890123`, `VCB19034567📞890123`)
 * where total digits >= 9, while preserving safe year/count, `VND`-prefixed ranges,
 * dates/cohorts, and short label + currency-suffixed amounts (`K65 5000000đ`,
 * `Tết2026 50.000.000đ`, `Covid19 50.000.000đ`, `Quỹ2026 50.000.000 đ`).
 */
export function containsGluedTwoGroupAccount(raw: string): boolean {
  const normalized = normalizeForGluedScan(raw)
  for (const match of normalized.matchAll(new RegExp(GLUED_MULTI_GROUP_STRIP_RE.source, "gu"))) {
    const lead = match[1] ?? ""
    const candidate = match[2] ?? ""
    const digitStart = (match.index ?? 0) + lead.length
    const digitEnd = digitStart + candidate.length
    if (countDigits(candidate) >= 9 && !isSafeGluedMultiGroupCandidate(normalized, digitStart, digitEnd, candidate)) {
      return true
    }
  }
  return false
}

/**
 * Strips letter-glued bank accounts (consuming 2+ contiguous digit groups so
 * 3-group tails like `VCB190345 678901 2345` or `VCB190 3456 7890123` cannot
 * leak) while keeping the leading letter and preserving safe cohort/date/year/
 * currency patterns.
 */
export function stripGluedTwoGroupAccounts(raw: string): string {
  const normalized = normalizeForGluedScan(raw)
  return normalized.replace(
    new RegExp(GLUED_MULTI_GROUP_STRIP_RE.source, "gu"),
    (full, lead: string, candidate: string, offset: number) => {
      if (countDigits(candidate) < 9) return full
      const digitStart = offset + lead.length
      const digitEnd = digitStart + candidate.length
      if (isSafeGluedMultiGroupCandidate(normalized, digitStart, digitEnd, candidate)) {
        return full
      }
      return `${lead} `
    }
  )
}

/**
 * Detects letter-glued phones, long digit runs, two-group letter-glued bank
 * accounts, and 3+ group sensitive digit sequences while preserving safe dates,
 * cohort labels, and formatted VND amounts/ranges.
 */
export function containsGluedPhoneOrAccount(raw: string): boolean {
  const normalized = normalizeForGluedScan(raw)
  if (new RegExp(GLUED_GENERIC_INTL_PHONE_TOKEN_RE.source, "u").test(normalized)) return true
  const dateStripped = stripSafeDatesForGluedScan(normalized)
  const safeDottedSpans = findSafeDottedAmountSpans(dateStripped)
  // Run phone scan BEFORE stripping dotted VND amounts so `Lan0912 345.678` is caught,
  // while skipping matches fully enclosed in a safe dotted VND amount/range span.
  for (const match of dateStripped.matchAll(new RegExp(GLUED_VN_PHONE_TOKEN_RE.source, "gu"))) {
    const digitStart = (match.index ?? 0) + (match[1] ?? "").length
    const body = match[2] ?? ""
    const digitEnd = digitStart + body.length
    if (isInsideSpan(safeDottedSpans, digitStart, digitEnd)) continue
    if (
      !isLetterGluedCohortDateOrYearRange(dateStripped, digitStart, body) &&
      !isSafeMonthYearCountPhoneCandidate(dateStripped, digitStart, body)
    ) {
      return true
    }
  }
  // Check two-group glued accounts BEFORE stripping dotted VND amounts so
  // `VCB19034567 890.000đ` and `VCB190345 678.901đ` stay caught.
  if (containsGluedTwoGroupAccount(dateStripped)) return true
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
