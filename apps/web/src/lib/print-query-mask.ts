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
// Disjoint character classes and fixed digit counts keep scanning strictly linear
// with zero Safari < 16.4 lookbehinds. Covers mobile (03/05/07/08/09 + 8 digits),
// landline (02x + 7-8 digits), bare `84`, `+84`, `(+84)`, separator-glued forms,
// prefix-glued forms (including exact `GV`), and trailing-letter forms.
const PRINT_PHONE_BODY = `(?:${COUNTRY_PREFIX_PART}[\\s.-]?(?:[35789](?:[\\s.-]?\\d){8}|2\\d(?:[\\s.-]?\\d){7,8})|0(?:[35789](?:[\\s.-]?\\d){8}|2\\d(?:[\\s.-]?\\d){7,8}))`
const PRINT_GLUED_PHONE_RE = new RegExp(`(^|\\D)(${PRINT_PHONE_BODY})(?=$|\\D)`, "gu")
// Explicit international phones (`+84`, `(+84)`, `(84)`, or `84` followed by
// space/hyphen) override ambiguous VND amount spans such as `+84.912.345.678`
// or `+84 912.345.678`, while bare `84.900.000.000` remains protected.
const EXPLICIT_INTL_PHONE_RE =
  /(?:^|\D)((?:(?:\(\+84\)|\(84\)|\+84)[\s.-]?|84[\s-])(?:[35789](?:[\s.-]?\d){8}|2\d(?:[\s.-]?\d){7,8}))(?=$|\D)/gu

interface Span {
  start: number
  end: number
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
  const digits = raw.replace(/\D/g, "")
  if (digits.startsWith("84") && (digits.length === 11 || digits.length === 12)) {
    return `0${digits[2]}****${digits.slice(-3)}`
  }
  if ((digits.length === 10 || digits.length === 11) && digits.startsWith("0")) {
    return `${digits.slice(0, 2)}****${digits.slice(-3)}`
  }
  return `****${digits.slice(-3)}`
}

function collectExplicitIntlPhoneSpans(input: string): Span[] {
  const spans: Span[] = []
  EXPLICIT_INTL_PHONE_RE.lastIndex = 0
  let match: RegExpExecArray | null
  while ((match = EXPLICIT_INTL_PHONE_RE.exec(input)) !== null) {
    const start = match.index + match[0].length - match[1].length
    spans.push({ start, end: start + match[1].length })
  }
  return spans
}

function spansOverlap(a: Span, b: Span): boolean {
  return a.start < b.end && b.start < a.end
}

function maskGluedPhonesOutsideProtectedSpans(input: string): string {
  const explicitIntlSpans = collectExplicitIntlPhoneSpans(input)
  const protectedSpans = mergeSpans(
    collectProtectedSpans(input).filter((span) => {
      // Guard against GV-prefixed phone numbers (e.g. `GV84912345678`) whose first
      // 9 chars happen to satisfy the Give checksum: real GV codes never continue
      // straight into more digits.
      if (
        span.end - span.start === 9 &&
        /^GV/i.test(input.slice(span.start, span.start + 2)) &&
        span.end < input.length &&
        DIGIT_RE.test(input[span.end])
      ) {
        return false
      }
      // Drop ambiguous VND amount spans that overlap an explicit international
      // phone (`+84.912.345.678`, `+84 912.345.678`, `84 912.345.678`, `(+84) ...`).
      if (
        explicitIntlSpans.length > 0 &&
        THOUSAND_VND_AMOUNT_RE.test(input.slice(span.start, span.end)) &&
        explicitIntlSpans.some((intl) => spansOverlap(span, intl))
      ) {
        return false
      }
      return true
    })
  )

  if (protectedSpans.length === 0) {
    return input.replace(PRINT_GLUED_PHONE_RE, (_full, prefix: string, phone: string) => {
      return `${prefix}${formatMaskedPhone(phone)}`
    })
  }

  let output = ""
  let cursor = 0
  for (const span of protectedSpans) {
    if (span.start > cursor) {
      const gap = input.slice(cursor, span.start)
      output += gap.replace(PRINT_GLUED_PHONE_RE, (_full, prefix: string, phone: string) => {
        return `${prefix}${formatMaskedPhone(phone)}`
      })
    }
    output += input.slice(span.start, span.end)
    cursor = span.end
  }
  if (cursor < input.length) {
    output += input.slice(cursor).replace(PRINT_GLUED_PHONE_RE, (_full, prefix: string, phone: string) => {
      return `${prefix}${formatMaskedPhone(phone)}`
    })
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
  const gluedPhonesMasked = maskGluedPhonesOutsideProtectedSpans(emailsMasked)
  return maskStatementDescription(gluedPhonesMasked).masked
}
