/**
 * Shared client-safe query-string PII masker for printable organizer and admin
 * views (`DOS/Give#1727`, simplified to a fail-closed rule in `DOS/Give#1773`).
 *
 * Strict invariants:
 * - Zero imports from `server-only`, `@/server/*`, `node:*`, `@/lib/supabase`,
 *   `next/cache`, `ai`, or `@ai-sdk/*`.
 * - Zero storage, cookie, analytics, or network access.
 * - Zero Safari < 16.4 regex lookbehinds and zero U+2014 em-dashes.
 */

const INVISIBLE_FORMAT_CHARS_RE = /[\u00AD\u061C\u180E\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF]/g
const STANDALONE_GIVE_CODE_RE = /^GV[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{7}$/i
const STANDALONE_GV_DEMO_CODE_RE = /^GV-DEMO-(?![A-Z0-9]*\d{6})[A-Z0-9]{2,8}$/i
const UNICODE_DIGIT_RE = /\p{Nd}/gu

export const PRINT_QUERY_REDACTED_LABEL = "(đã ẩn vì có thể chứa thông tin cá nhân)"

function hasAtLeastEightDigits(value: string): boolean {
  let count = 0
  UNICODE_DIGIT_RE.lastIndex = 0
  while (UNICODE_DIGIT_RE.exec(value) !== null) {
    count += 1
    if (count >= 8) return true
  }
  return false
}

/**
 * Fail-closed masker for search keywords rendered on printable summaries,
 * filter chips, and empty-state headings.
 *
 * Normalizes with NFKC and strips invisible/zero-width format characters before
 * checking: exact standalone Give reference codes (`GV...`, `GV-DEMO-...`)
 * pass through verbatim; any query containing `@` or 8+ decimal digits total
 * collapses to `(đã ẩn vì có thể chứa thông tin cá nhân)` so separator,
 * spacing, zero-width, and full-width evasions can never leak PII on paper.
 */
export function maskPrintableCampaignQuery(raw: string): string {
  if (!raw) return ""
  const normalized = raw.normalize("NFKC").replace(INVISIBLE_FORMAT_CHARS_RE, "").trim()
  if (!normalized) return ""

  if (STANDALONE_GIVE_CODE_RE.test(normalized) || STANDALONE_GV_DEMO_CODE_RE.test(normalized)) {
    return normalized
  }

  if (normalized.includes("@") || hasAtLeastEightDigits(normalized)) {
    return PRINT_QUERY_REDACTED_LABEL
  }

  return raw.trim()
}
