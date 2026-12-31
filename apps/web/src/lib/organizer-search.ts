/**
 * Pure client-safe Vietnamese diacritic-insensitive search helpers for `/to-chuc`
 * (Give v121D, DOS/Give#1615).
 *
 * Strict invariants:
 * - Zero imports from `server-only`, `@/server/*`, `node:*`, `@/lib/supabase`,
 *   `next/cache`, `ai`, or `@ai-sdk/*`.
 * - Zero regex lookbehinds (Safari < 16.4 compatibility).
 * - Exact matching parity with server-side `normalizeOrganizerSearch` +
 *   `filterAndSortOrganizers` in `organizer-directory.ts` (contiguous
 *   diacritic-folded substring on `displayName` or `handle`, or raw lowercase
 *   handle substring after stripping leading `@`), so pressing Enter always
 *   preserves every suggestion shown in the live dropdown.
 * - Zero network calls, zero cookies, zero DB access, zero edits to
 *   `organizer-directory.ts` or `organizer-directory-export.ts`.
 */

export const ORGANIZER_SEARCH_MAX_QUERY_LENGTH = 80
export const ORGANIZER_LIVE_SEARCH_MAX_SUGGESTIONS = 8

export interface OrganizerSearchItem {
  readonly handle: string
  readonly displayName: string
  readonly kind: "organization" | "individual"
  readonly verificationStatus: "verified" | "pending" | "rejected" | "unverified"
  readonly disbursementsExplainedPercent: number | null
}

export interface OrganizerSearchResult<T extends Pick<OrganizerSearchItem, "displayName" | "handle">> {
  readonly query: string
  readonly tokens: readonly string[]
  readonly matches: readonly T[]
  readonly totalCount: number
  readonly suggestions: readonly T[]
  readonly hasMoreSuggestions: boolean
}

export interface OrganizerSearchOptions {
  readonly maxSuggestions?: number
}

/**
 * Folds Vietnamese diacritics (handling both NFC and NFD forms and `đ`/`Đ` -> `d`),
 * lowercases, and normalizes punctuation/whitespace without regex lookbehinds.
 */
export function foldOrganizerSearchText(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[đĐ]/g, "d")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim()
}

/**
 * Mirrors server-side `normalizeOrganizerSearch()` in `organizer-directory.ts`:
 * normalizes NFC, strips leading `@`, keeps Unicode letters/digits/spaces/hyphens,
 * collapses whitespace, caps length at `80` characters, and returns `""` when no
 * letter or digit remains.
 */
export function sanitizeOrganizerSearchInput(rawQuery: string | null | undefined): string {
  if (!rawQuery) return ""
  const cleaned = rawQuery
    .normalize("NFC")
    .replace(/^@+/, "")
    .replace(/[^\p{L}\p{N}\s-]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, ORGANIZER_SEARCH_MAX_QUERY_LENGTH)
    .trim()
  return cleaned.length >= 1 && /[\p{L}\p{N}]/u.test(cleaned) ? cleaned : ""
}

/**
 * Produces the folded, capped query string used for Vietnamese accent-insensitive
 * matching across `displayName` and `handle`.
 */
export function normalizeOrganizerSearchQuery(rawQuery: string | null | undefined): string {
  const sanitized = sanitizeOrganizerSearchInput(rawQuery)
  if (!sanitized) return ""
  return foldOrganizerSearchText(sanitized)
}

export function tokenizeOrganizerSearchQuery(rawQuery: string | null | undefined): string[] {
  const normalized = normalizeOrganizerSearchQuery(rawQuery)
  return normalized ? normalized.split(" ").filter(Boolean) : []
}

interface SearchFields {
  readonly foldedName: string
  readonly foldedHandle: string
  readonly rawHandle: string
}

function getSearchFields(entry: Pick<OrganizerSearchItem, "displayName" | "handle">): SearchFields {
  return {
    foldedName: foldOrganizerSearchText(entry.displayName),
    foldedHandle: foldOrganizerSearchText(entry.handle),
    rawHandle: entry.handle.toLowerCase(),
  }
}

function matchesFields(fields: SearchFields, foldedQuery: string, rawHandleQuery: string): boolean {
  const nameMatch = foldedQuery ? fields.foldedName.includes(foldedQuery) : false
  const handleFoldedMatch = foldedQuery ? fields.foldedHandle.includes(foldedQuery) : false
  const handleRawMatch = rawHandleQuery ? fields.rawHandle.includes(rawHandleQuery) : false
  return nameMatch || handleFoldedMatch || handleRawMatch
}

function rankFields(fields: SearchFields, foldedQuery: string, rawHandleQuery: string): number {
  if ((rawHandleQuery && fields.rawHandle === rawHandleQuery) || (foldedQuery && fields.foldedHandle === foldedQuery)) {
    return 0
  }
  if (
    (foldedQuery && fields.foldedName.startsWith(foldedQuery)) ||
    (rawHandleQuery && fields.rawHandle.startsWith(rawHandleQuery)) ||
    (foldedQuery && fields.foldedHandle.startsWith(foldedQuery))
  ) {
    return 1
  }
  return 2
}

/**
 * Matches an entry using the exact same contiguous per-field rules as
 * `filterAndSortOrganizers` in `organizer-directory.ts`.
 */
export function matchesOrganizerSearch(
  entry: Pick<OrganizerSearchItem, "displayName" | "handle">,
  rawQuery: string | null | undefined
): boolean {
  const sanitized = sanitizeOrganizerSearchInput(rawQuery)
  if (!sanitized) return true

  const foldedQuery = foldOrganizerSearchText(sanitized)
  const rawHandleQuery = sanitized.toLowerCase().replace(/^@+/, "")
  if (!foldedQuery && !rawHandleQuery) return true

  return matchesFields(getSearchFields(entry), foldedQuery, rawHandleQuery)
}

/**
 * Filters entries with exact server-side matching parity, ranking exact handle
 * and prefix matches ahead of substring matches while preserving directory order
 * as tie-breaker.
 */
export function filterOrganizerSearchResults<T extends Pick<OrganizerSearchItem, "displayName" | "handle">>(
  entries: readonly T[],
  rawQuery: string | null | undefined
): T[] {
  const sanitized = sanitizeOrganizerSearchInput(rawQuery)
  if (!sanitized) return [...entries]

  const foldedQuery = foldOrganizerSearchText(sanitized)
  const rawHandleQuery = sanitized.toLowerCase().replace(/^@+/, "")
  if (!foldedQuery && !rawHandleQuery) return [...entries]

  const ranked: { entry: T; rank: number; index: number }[] = []

  for (let index = 0; index < entries.length; index += 1) {
    const entry = entries[index]
    const fields = getSearchFields(entry)
    if (!matchesFields(fields, foldedQuery, rawHandleQuery)) continue
    ranked.push({
      entry,
      rank: rankFields(fields, foldedQuery, rawHandleQuery),
      index,
    })
  }

  ranked.sort((a, b) => a.rank - b.rank || a.index - b.index)
  return ranked.map((item) => item.entry)
}

export function searchOrganizers<T extends Pick<OrganizerSearchItem, "displayName" | "handle">>(
  entries: readonly T[],
  rawQuery: string | null | undefined,
  options: OrganizerSearchOptions = {}
): OrganizerSearchResult<T> {
  const sanitized = sanitizeOrganizerSearchInput(rawQuery)
  const query = sanitized ? foldOrganizerSearchText(sanitized) : ""
  const tokens = query ? query.split(" ").filter(Boolean) : []
  const maxSuggestions = Math.max(0, Math.trunc(options.maxSuggestions ?? ORGANIZER_LIVE_SEARCH_MAX_SUGGESTIONS))
  const matches = filterOrganizerSearchResults(entries, rawQuery)
  const suggestions = sanitized ? matches.slice(0, maxSuggestions) : []

  return {
    query,
    tokens,
    matches,
    totalCount: matches.length,
    suggestions,
    hasMoreSuggestions: sanitized.length > 0 && matches.length > suggestions.length,
  }
}

export function formatOrganizerLiveMatchSummary(
  matchedCount: number,
  loadedCount: number,
  hasMorePages: boolean
): string {
  if (loadedCount <= 0) {
    return "Chưa có hồ sơ đã tải để lọc nhanh."
  }
  if (matchedCount <= 0) {
    return hasMorePages
      ? `Chưa thấy trong ${loadedCount} hồ sơ đã tải. Nhấn Enter để tìm toàn bộ danh bạ.`
      : `Không khớp hồ sơ nào trong ${loadedCount} hồ sơ đã tải.`
  }
  return hasMorePages
    ? `Khớp ${matchedCount}/${loadedCount} hồ sơ đã tải · Nhấn Enter để tìm toàn bộ danh bạ.`
    : `Khớp ${matchedCount}/${loadedCount} hồ sơ đã tải.`
}
