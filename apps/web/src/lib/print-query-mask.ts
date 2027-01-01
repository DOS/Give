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

import { maskStatementDescription } from "./statement-checker/privacy-masker"

const PRINT_EMAIL_RE = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g
const THOUSAND_VND_AMOUNT_RE = /^[1-9]\d{0,2}(?:[.,]\d{3})+$/
// Disjoint character classes and fixed digit counts keep scanning strictly linear
// with zero Safari < 16.4 lookbehinds. Covers mobile (03/05/07/08/09 + 8 digits),
// landline (02x + 7-8 digits), bare `84`, `+84`, separator-glued forms,
// prefix-glued forms (including exact `GV`), and trailing-letter forms.
const PRINT_PHONE_BODY =
  "(?:(?:\\+84|84)[\\s.-]?(?:[35789](?:[\\s.-]?\\d){8}|2\\d(?:[\\s.-]?\\d){7,8})|0(?:[35789](?:[\\s.-]?\\d){8}|2\\d(?:[\\s.-]?\\d){7,8}))"
const PRINT_GLUED_PHONE_RE = new RegExp(`(^|\\D)(${PRINT_PHONE_BODY})(?=$|\\D)`, "gu")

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

/**
 * Masks emails, Vietnamese phones (including separator-glued, bare `84`, `+84`,
 * trailing-letter, and exact-`GV`-prefixed forms), CCCD/CMND, and bank account
 * numbers for printable query summaries so exported PDFs never expose raw PII.
 *
 * Email redaction runs before phone masking so numeric local-parts such as
 * `0912345678@example.vn` collapse cleanly to `[email đã ẩn]`.
 */
export function maskPrintableCampaignQuery(raw: string): string {
  if (!raw) return ""
  let masked = raw
  const firstAt = masked.indexOf("@")
  if (firstAt !== -1 && masked.indexOf(".", firstAt + 1) !== -1) {
    masked = masked.replace(PRINT_EMAIL_RE, "[email đã ẩn]")
  }
  masked = masked.replace(PRINT_GLUED_PHONE_RE, (full, prefix: string, phone: string) => {
    if (THOUSAND_VND_AMOUNT_RE.test(phone)) return full
    return `${prefix}${formatMaskedPhone(phone)}`
  })
  return maskStatementDescription(masked).masked
}
