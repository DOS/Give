/**
 * Pure client-safe Vietnamese diacritic-insensitive search helpers for `/to-chuc`
 * (Give v121D, DOS/Give#1615).
 *
 * Strict invariants:
 * - Zero imports from `server-only`, `@/server/*`, `node:*`, `@/lib/supabase`,
 *   `next/cache`, `ai`, or `@ai-sdk/*`.
 * - Zero regex lookbehinds (Safari < 16.4 compatibility).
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
 * Trims and caps a raw organizer search input to `80` characters while stripping
 * leading `@` characters so `@handle` queries match consistently.
 */
export function sanitizeOrganizerSearchInput(rawQuery: string | null | undefined): string {
  if (!rawQuery) return ""
  return rawQuery.normalize("NFC").trim().replace(/^@+/, "").slice(0, ORGANIZER_SEARCH_MAX_QUERY_LENGTH).trim()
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

function getSearchFields(entry: Pick<OrganizerSearchItem, "displayName" | "handle">) {
  const foldedName = foldOrganizerSearchText(entry.displayName)
  const foldedHandle = foldOrganizerSearchText(entry.handle)
  const rawHandle = entry.handle.trim().toLowerCase()
  return {
    foldedName,
    foldedHandle,
    rawHandle,
    combined: `${foldedName} ${foldedHandle}`.trim(),
  }
}

/**
 * Returns `true` when every query token matches `displayName` or `handle`
 * (diacritic-insensitive, case-insensitive, supporting `@handle` and hyphens).
 */
export function matchesOrganizerSearch(
  entry: Pick<OrganizerSearchItem, "displayName" | "handle">,
  rawQuery: string | null | undefined
): boolean {
  const normalized = normalizeOrganizerSearchQuery(rawQuery)
  if (!normalized) return true

  const tokens = normalized.split(" ").filter(Boolean)
  const { rawHandle, combined } = getSearchFields(entry)
  const sanitizedRawHandle = sanitizeOrganizerSearchInput(rawQuery).toLowerCase()

  if (sanitizedRawHandle && rawHandle.includes(sanitizedRawHandle)) {
    return true
  }

  return tokens.every((token) => combined.includes(token))
}

function rankOrganizerMatch(
  entry: Pick<OrganizerSearchItem, "displayName" | "handle">,
  normalizedQuery: string,
  sanitizedRawHandle: string
): number {
  const { foldedName, foldedHandle, rawHandle } = getSearchFields(entry)
  if (rawHandle === sanitizedRawHandle || foldedHandle === normalizedQuery) return 0
  if (
    foldedName.startsWith(normalizedQuery) ||
    rawHandle.startsWith(sanitizedRawHandle) ||
    foldedHandle.startsWith(normalizedQuery)
  ) {
    return 1
  }
  if (foldedName.includes(normalizedQuery) || foldedHandle.includes(normalizedQuery)) return 2
  return 3
}

/**
 * Filters entries with Vietnamese accent-insensitive token matching across
 * `displayName` + `handle`, ranking exact/prefix matches ahead of multi-token
 * matches while preserving the incoming directory order as tie-breaker.
 */
export function filterOrganizerSearchResults<T extends Pick<OrganizerSearchItem, "displayName" | "handle">>(
  entries: readonly T[],
  rawQuery: string | null | undefined
): T[] {
  const normalized = normalizeOrganizerSearchQuery(rawQuery)
  if (!normalized) return [...entries]

  const sanitizedRawHandle = sanitizeOrganizerSearchInput(rawQuery).toLowerCase()
  const ranked: { entry: T; rank: number; index: number }[] = []

  for (let index = 0; index < entries.length; index += 1) {
    const entry = entries[index]
    if (!matchesOrganizerSearch(entry, rawQuery)) continue
    ranked.push({
      entry,
      rank: rankOrganizerMatch(entry, normalized, sanitizedRawHandle),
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
  const query = normalizeOrganizerSearchQuery(rawQuery)
  const tokens = query ? query.split(" ").filter(Boolean) : []
  const maxSuggestions = Math.max(0, Math.trunc(options.maxSuggestions ?? ORGANIZER_LIVE_SEARCH_MAX_SUGGESTIONS))
  const matches = filterOrganizerSearchResults(entries, rawQuery)
  const suggestions = query ? matches.slice(0, maxSuggestions) : []

  return {
    query,
    tokens,
    matches,
    totalCount: matches.length,
    suggestions,
    hasMoreSuggestions: query.length > 0 && matches.length > suggestions.length,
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
