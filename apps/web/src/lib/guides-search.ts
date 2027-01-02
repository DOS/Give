import type { PublicGuide, PublicGuideId } from "@/lib/public-guides"

/**
 * Pure client-safe Vietnamese accent-insensitive search & audience-role filter
 * helpers for `/huong-dan` (Give v120D, DOS/Give#1603).
 *
 * Strict invariants:
 * - Zero imports from `server-only`, `@/server/*`, `node:*`, `@/lib/supabase`,
 *   `ai`, or `@ai-sdk/*`.
 * - Zero network calls, zero cookies, zero DB access, zero edits to `public-guides.ts`.
 */

export const GUIDE_AUDIENCE_ROLES = ["all", "donor", "organizer", "csr", "tools"] as const

export type GuideAudienceRole = (typeof GUIDE_AUDIENCE_ROLES)[number]
export type SpecificGuideAudienceRole = Exclude<GuideAudienceRole, "all">

export const GUIDE_AUDIENCE_ROLE_LABELS: Readonly<Record<GuideAudienceRole, string>> = {
  all: "Tất cả",
  donor: "Người ủng hộ",
  organizer: "Người tổ chức",
  csr: "Doanh nghiệp CSR",
  tools: "Công cụ & Sao kê",
}

/**
 * Maps all 8 `audienceLabel` values used across `PUBLIC_GUIDES` into 4 crisp
 * specific audience role chips (plus `"all"` = `"Tất cả"`).
 */
export const GUIDE_AUDIENCE_LABEL_TO_ROLE: Readonly<Record<string, SpecificGuideAudienceRole>> = {
  "Nhà sáng tạo": "organizer",
  "Người ủng hộ": "donor",
  "Người tổ chức": "organizer",
  "Người tổ chức mới": "organizer",
  "Doanh nghiệp CSR": "csr",
  "Sao kê & bảo mật": "tools",
  "Dự toán & giải ngân": "tools",
  "Poster & VietQR": "tools",
}

export const GUIDE_SEARCH_MAX_QUERY_LENGTH = 120

/**
 * Folds Vietnamese diacritics (including `đ`/`Đ`), lowercases, preserves ratio /
 * decree separators between digits (`1:1`, `93/2021`), and collapses other
 * punctuation/whitespace so queries like `"nghi dinh 93"`, `"sao ke"`,
 * `"vietqr"`, or `"doi ung 1:1"` match consistently regardless of accents.
 */
export function normalizeGuideSearchText(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[đĐ]/g, "d")
    .toLowerCase()
    .replace(/[:/]/g, (match, offset: number, source: string) =>
      /\p{N}/u.test(source[offset - 1] ?? "") && /\p{N}/u.test(source[offset + 1] ?? "") ? match : " "
    )
    .replace(/[^\p{L}\p{N}:/\s]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim()
}

const FOLDED_AUDIENCE_LABEL_TO_ROLE: ReadonlyMap<string, SpecificGuideAudienceRole> = new Map(
  Object.entries(GUIDE_AUDIENCE_LABEL_TO_ROLE).map(([label, role]) => [normalizeGuideSearchText(label), role])
)

export function resolveGuideAudienceRole(audienceLabel: string): SpecificGuideAudienceRole {
  const direct = GUIDE_AUDIENCE_LABEL_TO_ROLE[audienceLabel]
  if (direct) return direct
  const folded = normalizeGuideSearchText(audienceLabel)
  return FOLDED_AUDIENCE_LABEL_TO_ROLE.get(folded) ?? "tools"
}

export function normalizeGuideSearchQuery(rawQuery: string | undefined): string {
  if (!rawQuery) return ""
  return normalizeGuideSearchText(rawQuery.slice(0, GUIDE_SEARCH_MAX_QUERY_LENGTH))
}

function isWordBoundaryChar(char: string | undefined): boolean {
  return char === undefined || char === " " || char === "/" || char === ":"
}

function containsWordPrefix(haystack: string, needle: string): boolean {
  if (!needle) return true
  if (!haystack) return false
  let fromIndex = 0
  while (fromIndex <= haystack.length - needle.length) {
    const matchIndex = haystack.indexOf(needle, fromIndex)
    if (matchIndex === -1) return false
    if (isWordBoundaryChar(matchIndex === 0 ? undefined : haystack[matchIndex - 1])) {
      return true
    }
    fromIndex = matchIndex + 1
  }
  return false
}

function matchesAllTokenPrefixes(haystack: string, tokens: readonly string[]): boolean {
  return tokens.every((token) => containsWordPrefix(haystack, token))
}

export function buildGuideSearchIndex(guide: PublicGuide): string {
  const role = resolveGuideAudienceRole(guide.audienceLabel)
  const parts: string[] = [
    guide.id,
    guide.audienceLabel,
    GUIDE_AUDIENCE_ROLE_LABELS[role],
    guide.shortLabel,
    guide.title,
    guide.summary,
    guide.seoTitle,
    guide.seoDescription,
    guide.estimatedTimeVi,
    guide.checklistSummary,
    ...guide.checklistItems,
    guide.toolAction.label,
    guide.primaryAction.label,
    ...guide.secondaryActions.map((action) => action.label),
  ]

  for (const step of guide.steps) {
    parts.push(step.title, step.summary)
  }

  for (const faq of guide.faqs) {
    parts.push(faq.question, faq.answer)
  }

  return normalizeGuideSearchText(parts.join(" "))
}

export interface GuideSearchOptions {
  readonly query?: string
  readonly role?: GuideAudienceRole
}

/**
 * Single-guide match predicate. Unlike `filterPublicGuides` /
 * `getMatchingPublicGuideIds` (which prefer contiguous phrase matches across
 * the collection when at least one guide contains the exact phrase), this
 * single-guide helper checks phrase match first and falls back to AND
 * word-prefix matching for the given guide alone.
 */
export function matchesGuideSearch(
  guide: PublicGuide,
  options: GuideSearchOptions = {},
  precomputedIndex?: string
): boolean {
  const role = options.role ?? "all"
  if (role !== "all" && resolveGuideAudienceRole(guide.audienceLabel) !== role) {
    return false
  }

  const normalizedQuery = normalizeGuideSearchQuery(options.query)
  if (!normalizedQuery) return true

  const haystack = precomputedIndex ?? buildGuideSearchIndex(guide)
  if (containsWordPrefix(haystack, normalizedQuery)) return true
  return matchesAllTokenPrefixes(haystack, normalizedQuery.split(" "))
}

function resolveMatchingGuides(
  guides: readonly PublicGuide[],
  options: GuideSearchOptions,
  indexById?: ReadonlyMap<PublicGuideId, string>
): PublicGuide[] {
  const role = options.role ?? "all"
  const scoped =
    role === "all" ? [...guides] : guides.filter((guide) => resolveGuideAudienceRole(guide.audienceLabel) === role)

  const normalizedQuery = normalizeGuideSearchQuery(options.query)
  if (!normalizedQuery) return scoped

  const indexed = scoped.map((guide) => ({
    guide,
    haystack: indexById?.get(guide.id) ?? buildGuideSearchIndex(guide),
  }))

  // Prefer contiguous word-prefix phrase matches so Vietnamese two-syllable
  // phrases like "biên nhận" do not spuriously hit guides with unrelated
  // "phổ biến" + "xác nhận" tokens; fall back to AND word-prefix matching for
  // multi-topic queries like "sao ke cccd".
  const tokens = normalizedQuery.split(" ")
  if (tokens.length > 1) {
    const phraseMatches = indexed.filter(({ haystack }) => containsWordPrefix(haystack, normalizedQuery))
    if (phraseMatches.length > 0) {
      return phraseMatches.map(({ guide }) => guide)
    }
  }

  return indexed.filter(({ haystack }) => matchesAllTokenPrefixes(haystack, tokens)).map(({ guide }) => guide)
}

export function filterPublicGuides(
  guides: readonly PublicGuide[],
  options: GuideSearchOptions = {}
): readonly PublicGuide[] {
  return resolveMatchingGuides(guides, options)
}

export function getMatchingPublicGuideIds(
  guides: readonly PublicGuide[],
  options: GuideSearchOptions = {},
  indexById?: ReadonlyMap<PublicGuideId, string>
): Set<PublicGuideId> {
  return new Set(resolveMatchingGuides(guides, options, indexById).map((guide) => guide.id))
}

export function countGuidesByAudienceRole(guides: readonly PublicGuide[]): Record<GuideAudienceRole, number> {
  const counts: Record<GuideAudienceRole, number> = {
    all: guides.length,
    donor: 0,
    organizer: 0,
    csr: 0,
    tools: 0,
  }

  for (const guide of guides) {
    counts[resolveGuideAudienceRole(guide.audienceLabel)] += 1
  }

  return counts
}

export function formatGuideResultCount(matchedCount: number, totalCount: number): string {
  return `Hiển thị ${matchedCount}/${totalCount} hướng dẫn`
}
