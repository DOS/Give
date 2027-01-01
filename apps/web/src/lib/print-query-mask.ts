/**
 * Shared client-safe query-string PII masker for printable organizer views
 * (`/quan-ly/chien-dich`, `/quan-ly/chien-dich/[id]/nguoi-ung-ho`, Give v131A,
 * DOS/Give#1727).
 *
 * Strict invariants:
 * - Zero imports from `server-only`, `@/server/*`, `node:*`, `@/lib/supabase`,
 *   `next/cache`, `ai`, or `@ai-sdk/*`.
 * - Zero storage, cookie, analytics, or network access.
 * - Zero Safari < 16.4 regex lookbehinds and zero U+2014 em-dashes.
 */

import { collectProtectedSpans, maskStatementDescription } from "./statement-checker/privacy-masker"

const EMAIL_LOCAL_CHAR_RE = /[A-Za-z0-9._%+-]/
const EMAIL_DOMAIN_CHAR_RE = /[A-Za-z0-9.-]/
const ASCII_LETTER_RE = /[A-Za-z]/
const DIGIT_RE = /\d/
const COUNTRY_PREFIX_PART = "(?:\\(\\+84\\)|\\(84\\)|\\+84|84)"
const THOUSAND_VND_AMOUNT_RE = /^[1-9]\d{0,2}(?:[.,]\d{3})+$/
// Disjoint character classes and fixed digit counts keep matching linear
// with zero Safari < 16.4 lookbehinds. Covers mobile (03/05/07/08/09 + 8 digits),
// landline (02x + 7-8 digits), parenthesized domestic ((024), (0236), (0912), (091)),
// bare `84`, `+84`, `(+84)`, mixed separator-glued forms (`0912 345.678`),
// prefix-glued forms (including exact `GV`), and trailing-letter forms.
const INTL_PHONE_BODY = `${COUNTRY_PREFIX_PART}[\\s.-]?(?:\\(0\\)[\\s.-]?)?(?:[35789](?:[\\s.-]?\\d){8}|2\\d(?:[\\s.-]?\\d){7,8})`
const DOM_PHONE_BODY = "0(?:[35789](?:[\\s.-]?\\d){8}|2\\d(?:[\\s.-]?\\d){7,8})"
const PAREN_DOM_PHONE_BODY =
  "(?:\\(02\\d\\)[\\s.-]?\\d(?:[\\s.-]?\\d){6,7}|\\(02\\d{2}\\)[\\s.-]?\\d(?:[\\s.-]?\\d){5,6}|\\(0[35789]\\d{2}\\)[\\s.-]?\\d(?:[\\s.-]?\\d){5}|\\(0[35789]\\d\\)[\\s.-]?\\d(?:[\\s.-]?\\d){6})"
const PRINT_PHONE_BODY = `(?:${INTL_PHONE_BODY}|${PAREN_DOM_PHONE_BODY}|${DOM_PHONE_BODY})`
const COMPLETE_PHONE_OR_ACCOUNT_PREFIX_RE = new RegExp(`^(?:${PRINT_PHONE_BODY}|\\d{9,11})$`, "u")
const PRINT_GLUED_PHONE_RE = new RegExp(`(^|\\D)(${PRINT_PHONE_BODY})(?=$|\\D)`, "gu")
// When a valid 9-char `GV` code is followed directly by a digit and the digit
// run crossing `span.end` starts with a phone ending at a non-digit, keep the
// `GV` span only if `input.slice(span.end, span.end + 32)` itself starts with
// a complete phone or 12-digit CCCD (e.g. `GV84234580912 345 678`); otherwise
// drop it so checksum-colliding prefixes like `GV84934645678 0987654321` and
// `GVQuang84912345678` mask completely.
const GV_PHONE_SUFFIX_RE = new RegExp(`^${PRINT_PHONE_BODY}(?=$|\\D)`, "u")
const GV_TRAILING_PII_RE = new RegExp(`^(?:${PRINT_PHONE_BODY}|0(?:[\\s.-]?\\d){11})(?=$|\\D)`, "u")
// Explicit international phones (`+84`, `(+84)`, `(84)`, or `84` followed by
// space/hyphen, with optional `(0)` trunk prefix), parenthesized domestic
// phones, and domestic `0...` phones override ambiguous VND or invalid
// dot/dash date spans inside them (e.g. `+84.912.345.678`, `0912 345.678`,
// `0912 34.56.78`, `(0912) 345.678`), intentionally failing closed toward
// privacy on ambiguous 10/11-digit pairs such as `0912 200.000`, while bare
// `84.900.000.000` and valid dates stay protected.
const EXPLICIT_NON_VND_PHONE_RE = new RegExp(
  `(?:^|\\D)((?:(?:\\(\\+84\\)|\\(84\\)|\\+84)[\\s.-]?|84[\\s-])(?:\\(0\\)[\\s.-]?)?(?:[35789](?:[\\s.-]?\\d){8}|2\\d(?:[\\s.-]?\\d){7,8})|${PAREN_DOM_PHONE_BODY}|${DOM_PHONE_BODY})(?=$|\\D)`,
  "gu"
)
const DOT_OR_DASH_DATE_RE = /^(\d{1,2})[.-](\d{1,2})[.-](\d{2,4})$/
// A leading-zero `YYYY-MM-DD` / `YYYY.MM.DD` span cannot be a real calendar
// year; treat it as overridable so phones like `0912-34-56 78` /
// `0912.34.56 78` mask cleanly instead of leaking behind a bogus year match.
const LEADING_ZERO_YEAR_DATE_RE = /^0\d{3}[.-]\d{1,2}[.-]\d{1,2}$/
// Unlabelled 12-digit Vietnamese CCCD (leading 0, contiguous, glued, or
// separator-split like `079 095 001 234` / `079.095.001.234` / `lan079095001234`).
// `VN_CCCD_PROVINCE_RE` is applied only when overriding an embedded VND span;
// `maskGap` mirrors `privacy-masker.ts`'s leading-`0` 12-digit fail-closed rule.
const PRINT_CCCD_RE = /(^|\D)(0(?:[\s.-]?\d){11})(?=$|\D)/gu
const VN_CCCD_PROVINCE_RE = /^0(?:0[1-9]|[1-8]\d|9[0-6])/

interface Span {
  start: number
  end: number
}

interface TextReplacement extends Span {
  kind: "phone" | "cccd"
  text: string
}

function mergeSpans(spans: readonly Span[]): Span[] {
  if (spans.length <= 1) return [...spans]
  const sorted = [...spans].sort((a, b) => a.start - b.start || b.end - a.end)
  const merged: Span[] = [{ start: sorted[0].start, end: sorted[0].end }]
  for (let i = 1; i < sorted.length; i += 1) {
    const cur = sorted[i]
    const last = merged[merged.length - 1]
    if (cur.start <= last.end) {
      if (cur.end > last.end) last.end = cur.end
    } else {
      merged.push({ start: cur.start, end: cur.end })
    }
  }
  return merged
}

/**
 * Linear-time email redactor matching `[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}`
 * without regex backtracking on long malformed inputs.
 */
function maskEmailsLinear(input: string): string {
  if (!input.includes("@")) return input
  let result = ""
  let cursor = 0
  let searchFrom = 0

  while (searchFrom < input.length) {
    const at = input.indexOf("@", searchFrom)
    if (at === -1) break

    let localStart = at
    while (localStart > cursor && EMAIL_LOCAL_CHAR_RE.test(input[localStart - 1])) {
      localStart -= 1
    }

    let domainEnd = at + 1
    while (domainEnd < input.length && EMAIL_DOMAIN_CHAR_RE.test(input[domainEnd])) {
      domainEnd += 1
    }

    let matchEnd = -1
    if (localStart < at && domainEnd > at + 2) {
      // Find the rightmost `.` in the domain followed by at least 2 ASCII letters.
      let dot = domainEnd - 1
      while (dot > at + 1) {
        if (input[dot] === ".") {
          let tldEnd = dot + 1
          while (tldEnd < domainEnd && ASCII_LETTER_RE.test(input[tldEnd])) {
            tldEnd += 1
          }
          if (tldEnd - (dot + 1) >= 2) {
            matchEnd = tldEnd
            break
          }
        }
        dot -= 1
      }
    }

    if (matchEnd !== -1) {
      result += input.slice(cursor, localStart) + "[email đã ẩn]"
      cursor = matchEnd
      searchFrom = matchEnd
    } else {
      searchFrom = at + 1
    }
  }

  return cursor === 0 ? input : result + input.slice(cursor)
}

function formatMaskedPhone(raw: string): string {
  const digits = raw.replace(/\(0\)/g, "").replace(/\D/g, "")
  if (digits.startsWith("84") && (digits.length === 11 || digits.length === 12)) {
    return `0${digits[2]}****${digits.slice(-3)}`
  }
  if ((digits.length === 10 || digits.length === 11) && digits.startsWith("0")) {
    return `${digits.slice(0, 2)}****${digits.slice(-3)}`
  }
  return `****${digits.slice(-3)}`
}

function isInvalidOrVndOverridableSpan(segment: string): boolean {
  if (THOUSAND_VND_AMOUNT_RE.test(segment)) return true
  if (LEADING_ZERO_YEAR_DATE_RE.test(segment)) return true
  const match = DOT_OR_DASH_DATE_RE.exec(segment)
  if (!match) return false
  const day = Number(match[1])
  const month = Number(match[2])
  return day < 1 || day > 31 || month < 1 || month > 12
}

function isTwoDigitYearDotOrDashDate(segment: string): boolean {
  const match = DOT_OR_DASH_DATE_RE.exec(segment)
  if (!match || match[3].length !== 2) return false
  const day = Number(match[1])
  const month = Number(match[2])
  return day >= 1 && day <= 31 && month >= 1 && month <= 12
}

function formatMaskedCccd(raw: string): string {
  const digits = raw.replace(/\D/g, "")
  return `${digits.slice(0, 4)}****${digits.slice(-4)}`
}

function shouldOverrideSpan(input: string, override: Span, span: Span): boolean {
  if (override.start > span.start || override.end <= span.start) return false
  if (override.end >= span.end) return true
  if (input[override.end] !== ",") return false
  const prefixBeforeSpan = input.slice(override.start, span.start).trim()
  return !COMPLETE_PHONE_OR_ACCOUNT_PREFIX_RE.test(prefixBeforeSpan)
}

function isPrecededByAccountLabel(text: string, valueStart: number): boolean {
  let end = valueStart
  while (end > 0 && /\s/.test(text[end - 1])) end -= 1
  if (end > 0 && /[:#.-]/.test(text[end - 1])) {
    end -= 1
    while (end > 0 && /\s/.test(text[end - 1])) end -= 1
  }
  return /(?:STK|TK|ACC)$/iu.test(text.slice(Math.max(0, end - 8), end))
}

function isPrecededByCccdLabel(text: string, valueStart: number): boolean {
  let end = valueStart
  while (end > 0 && /\s/.test(text[end - 1])) end -= 1
  if (end > 0 && /[:#.-]/.test(text[end - 1])) {
    end -= 1
    while (end > 0 && /\s/.test(text[end - 1])) end -= 1
  }
  return /(?:CCCD|CMND)$/iu.test(text.slice(Math.max(0, end - 8), end))
}

function collectProvinceCccdSpans(segment: string, offset: number): Span[] {
  const spans: Span[] = []
  PRINT_CCCD_RE.lastIndex = 0
  let match: RegExpExecArray | null
  while ((match = PRINT_CCCD_RE.exec(segment)) !== null) {
    const digits = match[2].replace(/\D/g, "")
    if (digits.length === 12 && VN_CCCD_PROVINCE_RE.test(digits)) {
      const start = offset + match.index + match[1].length
      spans.push({ start, end: start + match[2].length })
    }
  }
  return spans
}

function collectOverridePhoneAndCccdSpans(
  input: string,
  nonVndProtectedSpans: readonly Span[],
  twoDigitDateSpans: readonly Span[]
): { phoneOverrides: Span[]; allOverrides: Span[] } {
  const phoneSpans: Span[] = []
  const cccdSpans: Span[] = []
  let cursor = 0
  let dateIdx = 0
  const scanSegment = (segment: string, offset: number) => {
    const segmentCccdSpans = collectProvinceCccdSpans(segment, offset)
    cccdSpans.push(...segmentCccdSpans)
    let cccdIdx = 0
    EXPLICIT_NON_VND_PHONE_RE.lastIndex = 0
    let match: RegExpExecArray | null
    while ((match = EXPLICIT_NON_VND_PHONE_RE.exec(segment)) !== null) {
      const start = offset + match.index + match[0].length - match[1].length
      const end = start + match[1].length
      while (dateIdx < twoDigitDateSpans.length && twoDigitDateSpans[dateIdx].end <= start) {
        dateIdx += 1
      }
      if (dateIdx < twoDigitDateSpans.length && twoDigitDateSpans[dateIdx].start <= start) {
        // Rewind to `date.end` (strictly past `match.index`) whenever a bogus
        // phone match starts at or inside a valid 2-digit-year date span so
        // it cannot swallow a real phone starting right after the date (e.g.
        // `01.02.03 0912 01.02.03`, `02-03-04 05-06-07 0912 345 678`).
        EXPLICIT_NON_VND_PHONE_RE.lastIndex = twoDigitDateSpans[dateIdx].end - offset
        continue
      }
      // If a bogus phone match starts strictly before a 2-digit-year date and
      // extends strictly past it (e.g. `024 03.04.56 09 12 345 678`), discard
      // it and rewind to `date.end` whenever trailing PII starts right after
      // the date so the real phone/CCCD is scanned cleanly.
      let checkIdx = dateIdx
      let rewindTo = -1
      while (checkIdx < twoDigitDateSpans.length && twoDigitDateSpans[checkIdx].start < end) {
        const date = twoDigitDateSpans[checkIdx]
        if (
          start < date.start &&
          end > date.end &&
          GV_TRAILING_PII_RE.test(input.slice(date.end, date.end + 32).trimStart()) &&
          !GV_TRAILING_PII_RE.test(input.slice(end, end + 32).trimStart())
        ) {
          rewindTo = date.end - offset
          break
        }
        checkIdx += 1
      }
      if (rewindTo !== -1) {
        EXPLICIT_NON_VND_PHONE_RE.lastIndex = rewindTo
        continue
      }
      // If a bogus phone match starts strictly inside a 12-digit province-valid
      // CCCD and crosses past its end (e.g. `001 203 091 234 0912 345 678`),
      // discard it and rewind to `cccd.end` when trailing PII follows.
      while (cccdIdx < segmentCccdSpans.length && segmentCccdSpans[cccdIdx].end <= start) {
        cccdIdx += 1
      }
      if (
        cccdIdx < segmentCccdSpans.length &&
        segmentCccdSpans[cccdIdx].start < start &&
        end > segmentCccdSpans[cccdIdx].end &&
        GV_TRAILING_PII_RE.test(
          input.slice(segmentCccdSpans[cccdIdx].end, segmentCccdSpans[cccdIdx].end + 32).trimStart()
        ) &&
        !GV_TRAILING_PII_RE.test(input.slice(end, end + 32).trimStart())
      ) {
        EXPLICIT_NON_VND_PHONE_RE.lastIndex = segmentCccdSpans[cccdIdx].end - offset
        continue
      }
      phoneSpans.push({ start, end })
    }
  }
  for (const span of nonVndProtectedSpans) {
    if (span.start > cursor) {
      scanSegment(input.slice(cursor, span.start), cursor)
    }
    cursor = span.end
  }
  if (cursor < input.length) {
    scanSegment(input.slice(cursor), cursor)
  }
  return {
    phoneOverrides: mergeSpans(phoneSpans),
    allOverrides: mergeSpans([...phoneSpans, ...cccdSpans]),
  }
}

function maskGap(gap: string): string {
  // Scan both phone and CCCD patterns against the original unmasked gap so a
  // masked phone tail (`09****012`) can never combine with trailing digits to
  // create a false CCCD match.
  const replacements: TextReplacement[] = []
  let match: RegExpExecArray | null

  const gapCccdSpans = collectProvinceCccdSpans(gap, 0)
  let phoneScanCccdIdx = 0
  PRINT_GLUED_PHONE_RE.lastIndex = 0
  while ((match = PRINT_GLUED_PHONE_RE.exec(gap)) !== null) {
    const start = match.index + match[1].length
    const end = start + match[2].length
    while (phoneScanCccdIdx < gapCccdSpans.length && gapCccdSpans[phoneScanCccdIdx].end <= start) {
      phoneScanCccdIdx += 1
    }
    if (
      phoneScanCccdIdx < gapCccdSpans.length &&
      gapCccdSpans[phoneScanCccdIdx].start < start &&
      end > gapCccdSpans[phoneScanCccdIdx].end &&
      GV_TRAILING_PII_RE.test(
        gap.slice(gapCccdSpans[phoneScanCccdIdx].end, gapCccdSpans[phoneScanCccdIdx].end + 32).trimStart()
      ) &&
      !GV_TRAILING_PII_RE.test(gap.slice(end, end + 32).trimStart())
    ) {
      // Discard a bogus phone starting strictly inside a 12-digit province-valid
      // CCCD and crossing past its end (e.g. `001 203 091 234 0912 345 678`),
      // then rewind to `cccd.end` so the real phone is scanned cleanly.
      PRINT_GLUED_PHONE_RE.lastIndex = gapCccdSpans[phoneScanCccdIdx].end
      continue
    }
    replacements.push({ start, end, kind: "phone", text: formatMaskedPhone(match[2]) })
  }

  const phoneReplacements = replacements.filter((rep) => rep.kind === "phone")
  let cccdScanPhoneIdx = 0
  PRINT_CCCD_RE.lastIndex = 0
  while ((match = PRINT_CCCD_RE.exec(gap)) !== null) {
    const start = match.index + match[1].length
    const end = start + match[2].length
    while (cccdScanPhoneIdx < phoneReplacements.length && phoneReplacements[cccdScanPhoneIdx].end <= start) {
      cccdScanPhoneIdx += 1
    }
    if (
      cccdScanPhoneIdx < phoneReplacements.length &&
      phoneReplacements[cccdScanPhoneIdx].start <= start &&
      end > phoneReplacements[cccdScanPhoneIdx].end
    ) {
      // Discard a bogus CCCD starting at or inside a phone and crossing past
      // its end, then rewind to `phone.end` (strictly past `match.index`) so a
      // real CCCD right after the phone (e.g. `0912 045 678 079 095 001 234`
      // or `0912 345 678 07 9095 001 234`) is scanned cleanly from its start.
      PRINT_CCCD_RE.lastIndex = phoneReplacements[cccdScanPhoneIdx].end
      continue
    }
    const text = isPrecededByAccountLabel(gap, start)
      ? `****${match[2].replace(/\D/g, "").slice(-4)}`
      : formatMaskedCccd(match[2])
    replacements.push({ start, end, kind: "cccd", text })
  }

  if (replacements.length === 0) return gap
  // Guard overlapping CCCD/account matches against leaking hidden phone digits:
  // - Never emit a CCCD/account tail drawn from digits beyond a domestic
  //   phone's already-visible 2-digit prefix (e.g. `0101 0912 34 56 78` and
  //   `010126 0912 34 56 78` drop the bogus CCCD match; `STK 0071 0912 34 56 78`,
  //   `CMND 0101 0912 34 56 78`, and `001 203 045 091 2 345 678` mask only the
  //   non-overlapping prefix without a tail).
  // - When overlap is limited to a domestic phone's visible 2-digit prefix
  //   (e.g. `CCCD 001 203 0456 09 12 345 678`, `001 203 0456 09 12 345 678`,
  //   `STK 001 203 0456 09 12 345 678`), both masks are kept intact.
  // O(P + C) two-pointer sweep keeps runtime linear since both phone and CCCD
  // matches are non-overlapping and sorted by start/end.
  const droppedCccd = new Set<TextReplacement>()
  if (phoneReplacements.length > 0) {
    const cccdReplacements = replacements.filter((rep) => rep.kind === "cccd")
    let phoneIdx = 0
    for (const cccd of cccdReplacements) {
      while (phoneIdx < phoneReplacements.length && phoneReplacements[phoneIdx].end <= cccd.start) {
        phoneIdx += 1
      }
      let j = phoneIdx
      let firstOverlappingPhone: TextReplacement | null = null
      while (j < phoneReplacements.length && phoneReplacements[j].start < cccd.end) {
        if (phoneReplacements[j].start > cccd.start && phoneReplacements[j].end > cccd.end) {
          firstOverlappingPhone = phoneReplacements[j]
          break
        }
        j += 1
      }
      if (firstOverlappingPhone) {
        const accountLabelled = isPrecededByAccountLabel(gap, cccd.start)
        const cccdLabelled = isPrecededByCccdLabel(gap, cccd.start)
        const prefixDigits = gap.slice(cccd.start, firstOverlappingPhone.start).replace(/\D/g, "")
        const overlapDigits = gap.slice(firstOverlappingPhone.start, cccd.end).replace(/\D/g, "")
        const phoneRawPrefix = gap.slice(firstOverlappingPhone.start, firstOverlappingPhone.start + 2)
        const phoneStartsWithDomesticZero = phoneRawPrefix.startsWith("0") || phoneRawPrefix.startsWith("(0")
        if (!phoneStartsWithDomesticZero || overlapDigits.length > 2) {
          if (!accountLabelled && !cccdLabelled && prefixDigits.length <= 6) {
            droppedCccd.add(cccd)
          } else {
            cccd.text = !accountLabelled && prefixDigits.length >= 8 ? `${prefixDigits.slice(0, 4)}****` : "****"
          }
        }
      }
    }
  }
  const filteredReplacements =
    droppedCccd.size === 0 ? replacements : replacements.filter((rep) => !droppedCccd.has(rep))
  // Prefer phone over CCCD on equal start so `0912345678 50,000,000` is not
  // swallowed as a 12-digit CCCD (`0912345678 50`).
  filteredReplacements.sort(
    (a, b) => a.start - b.start || (a.kind === b.kind ? b.end - a.end : a.kind === "phone" ? -1 : 1)
  )

  let result = ""
  let cursor = 0
  let lastEmittedKind: TextReplacement["kind"] | null = null
  for (const rep of filteredReplacements) {
    if (rep.start < cursor) {
      // Never emit a CCCD/account mask that starts inside an already-emitted
      // phone (prevents `0912 045 678 500000` -> `09****678 0456****0000` and
      // `024 03.04.56 12 0912 345 678` -> spurious middle CCCD token).
      if (rep.end <= cursor || (rep.kind === "cccd" && lastEmittedKind === "phone")) {
        continue
      }
      result += " " + rep.text
      cursor = rep.end
      lastEmittedKind = rep.kind
      continue
    }
    result += gap.slice(cursor, rep.start) + rep.text
    cursor = rep.end
    lastEmittedKind = rep.kind
  }
  return result + gap.slice(cursor)
}

function maskPhonesAndCccdsOutsideProtectedSpans(input: string): string {
  const candidateSpans = collectProtectedSpans(input).filter((span) => {
    // Guard against GV-prefixed phone numbers (e.g. `GV84912345678`,
    // `GV84934645678 0987654321`, `GVQuang84912345678`) whose first 9 chars
    // happen to satisfy the Give checksum: check from the start of the digit
    // run crossing `span.end`, and keep the GV span only when `span.end`
    // itself starts with a complete phone or 12-digit CCCD (e.g.
    // `GV84234580912 345 678`).
    if (
      span.end - span.start === 9 &&
      /^GV/i.test(input.slice(span.start, span.start + 2)) &&
      span.end < input.length &&
      DIGIT_RE.test(input[span.end])
    ) {
      let runStart = span.end
      while (runStart > span.start + 2 && DIGIT_RE.test(input[runStart - 1])) {
        runStart -= 1
      }
      if (
        GV_PHONE_SUFFIX_RE.test(input.slice(runStart, runStart + 32)) &&
        !GV_TRAILING_PII_RE.test(input.slice(span.end, span.end + 32))
      ) {
        return false
      }
    }
    return true
  })

  const rawTwoDigitDateSpans: Span[] = []
  const nonVndProtectedSpans = mergeSpans(
    candidateSpans.filter((span) => {
      const segment = input.slice(span.start, span.end)
      if (isTwoDigitYearDotOrDashDate(segment)) {
        rawTwoDigitDateSpans.push(span)
        return false
      }
      return !isInvalidOrVndOverridableSpan(segment)
    })
  )
  const twoDigitDateSpans = mergeSpans(rawTwoDigitDateSpans)
  const { phoneOverrides, allOverrides } = collectOverridePhoneAndCccdSpans(
    input,
    nonVndProtectedSpans,
    twoDigitDateSpans
  )

  const sortedCandidates = [...candidateSpans].sort((a, b) => a.start - b.start || b.end - a.end)
  let overrideIdx = 0
  let phoneOverrideIdx = 0
  const protectedSpans = mergeSpans(
    sortedCandidates.filter((span) => {
      // Drop ambiguous VND amount or invalid dot/dash date spans starting at
      // or after a phone or valid 12-digit CCCD override (`+84.912.345.678`,
      // `+84.912.345.678,200`, `0912 345.678`, `0912 345.678,200`,
      // `0912 34.56.78`, `(0912) 345.678`, `079.195.001.234`), and drop valid
      // 2-digit-year `DD.MM.YY` / `DD-MM-YY` dates when a phone match starting
      // earlier fully contains them (`0912 03.04.56`, `0987 01-02-03`,
      // `0912 01.02.99`, `(0912) 12.05.78`), while keeping 4-digit-year dates
      // and standalone 2-digit-year dates strictly protected. Single-pointer
      // sweep avoids O(N^2) scans on long inputs.
      const segment = input.slice(span.start, span.end)
      if (phoneOverrides.length > 0 && isTwoDigitYearDotOrDashDate(segment)) {
        while (phoneOverrideIdx < phoneOverrides.length && phoneOverrides[phoneOverrideIdx].end <= span.start) {
          phoneOverrideIdx += 1
        }
        if (
          phoneOverrideIdx < phoneOverrides.length &&
          phoneOverrides[phoneOverrideIdx].start < span.start &&
          shouldOverrideSpan(input, phoneOverrides[phoneOverrideIdx], span)
        ) {
          return false
        }
      } else if (allOverrides.length > 0 && isInvalidOrVndOverridableSpan(segment)) {
        while (overrideIdx < allOverrides.length && allOverrides[overrideIdx].end <= span.start) {
          overrideIdx += 1
        }
        if (overrideIdx < allOverrides.length && shouldOverrideSpan(input, allOverrides[overrideIdx], span)) {
          return false
        }
      }
      return true
    })
  )

  if (protectedSpans.length === 0) {
    return maskGap(input)
  }

  let output = ""
  let cursor = 0
  for (const span of protectedSpans) {
    if (span.start > cursor) {
      output += maskGap(input.slice(cursor, span.start))
    }
    output += input.slice(span.start, span.end)
    cursor = span.end
  }
  if (cursor < input.length) {
    output += maskGap(input.slice(cursor))
  }
  return output
}

/**
 * Masks emails, Vietnamese phones (including separator-glued, bare `84`, `+84`,
 * trailing-letter, and exact-`GV`-prefixed forms), CCCD/CMND, and bank account
 * numbers for printable query summaries so exported PDFs never expose raw PII.
 *
 * Email redaction runs before phone masking so numeric local-parts such as
 * `0912345678@example.vn` collapse cleanly to `[email đã ẩn]`.
 *
 * Glued-phone masking skips protected GV codes, dates, times, and formatted
 * VND amounts so tokens like `GV8423456 0912 345 678`, `03-09-2026 12:30`, and
 * `84.500.000 200.000` are never corrupted.
 */
export function maskPrintableCampaignQuery(raw: string): string {
  if (!raw) return ""
  const emailsMasked = maskEmailsLinear(raw)
  const phonesAndCccdsMasked = maskPhonesAndCccdsOutsideProtectedSpans(emailsMasked)
  return maskStatementDescription(phonesAndCccdsMasked).masked
}
