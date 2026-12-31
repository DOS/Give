import { readFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

import { describe, expect, it } from "vitest"

import {
  filterOrganizerSearchResults,
  foldOrganizerSearchText,
  formatOrganizerLiveMatchSummary,
  matchesOrganizerSearch,
  normalizeOrganizerSearchQuery,
  ORGANIZER_LIVE_SEARCH_MAX_SUGGESTIONS,
  ORGANIZER_SEARCH_MAX_QUERY_LENGTH,
  sanitizeOrganizerSearchInput,
  searchOrganizers,
  tokenizeOrganizerSearchQuery,
  type OrganizerSearchItem,
} from "./organizer-search"

const SAMPLE_ORGANIZERS: readonly OrganizerSearchItem[] = [
  {
    handle: "quy-ban-may",
    displayName: "Quỹ Bản Mây",
    kind: "organization",
    verificationStatus: "verified",
    disbursementsExplainedPercent: 100,
  },
  {
    handle: "hoi-da-nang",
    displayName: "Hội Tình Nguyện Đà Nẵng",
    kind: "organization",
    verificationStatus: "verified",
    disbursementsExplainedPercent: 95,
  },
  {
    handle: "minh-anh",
    displayName: "Đặng Minh Anh",
    kind: "individual",
    verificationStatus: "unverified",
    disbursementsExplainedPercent: null,
  },
  {
    handle: "ban-may-hoc-bong",
    displayName: "Học bổng Vùng Cao",
    kind: "organization",
    verificationStatus: "pending",
    disbursementsExplainedPercent: 80,
  },
]

describe("organizer-search (Give v121D, DOS/Give#1615)", () => {
  it("folds Vietnamese diacritics identically for NFC, NFD, and đ/Đ", () => {
    expect(foldOrganizerSearchText("Quỹ Bản Mây")).toBe("quy ban may")
    expect(foldOrganizerSearchText("Quỹ Bản Mây".normalize("NFD"))).toBe("quy ban may")
    expect(foldOrganizerSearchText("Đặng Đà Nẵng")).toBe("dang da nang")
    expect(foldOrganizerSearchText("đường-mới_2026")).toBe("duong moi 2026")
  })

  it("strips leading @, trims whitespace, and strictly caps length at 80 characters", () => {
    expect(sanitizeOrganizerSearchInput("  @@quy-ban-may  ")).toBe("quy-ban-may")
    expect(sanitizeOrganizerSearchInput("@@@")).toBe("")
    expect(normalizeOrganizerSearchQuery("   ---   ")).toBe("")

    const longInput = "  @" + "a".repeat(120)
    expect(sanitizeOrganizerSearchInput(longInput)).toHaveLength(ORGANIZER_SEARCH_MAX_QUERY_LENGTH)
    expect(normalizeOrganizerSearchQuery(longInput)).toHaveLength(ORGANIZER_SEARCH_MAX_QUERY_LENGTH)

    // Precomposes NFC before slicing so a combining mark is not split at index 80
    const decomposed = "đ" + "a\u0301".repeat(45)
    expect(sanitizeOrganizerSearchInput(decomposed)).toHaveLength(46)
    expect(tokenizeOrganizerSearchQuery("  Đà   Nẵng  ")).toEqual(["da", "nang"])
  })

  it("matches tokens across displayName and handle regardless of accents or order", () => {
    expect(matchesOrganizerSearch(SAMPLE_ORGANIZERS[0], "ban may")).toBe(true)
    expect(matchesOrganizerSearch(SAMPLE_ORGANIZERS[0], "MAY QUY")).toBe(true)
    expect(matchesOrganizerSearch(SAMPLE_ORGANIZERS[0], "@quy-ban-may")).toBe(true)
    expect(matchesOrganizerSearch(SAMPLE_ORGANIZERS[1], "da nang")).toBe(true)
    expect(matchesOrganizerSearch(SAMPLE_ORGANIZERS[1], "Đà Nẵng".normalize("NFD"))).toBe(true)
    expect(matchesOrganizerSearch(SAMPLE_ORGANIZERS[2], "dang minh-anh")).toBe(true)
    // Token across displayName ("Vùng Cao") + handle ("ban-may-hoc-bong")
    expect(matchesOrganizerSearch(SAMPLE_ORGANIZERS[3], "ban cao")).toBe(true)
    expect(matchesOrganizerSearch(SAMPLE_ORGANIZERS[0], "khong ton tai")).toBe(false)
    // Blank query matches all
    expect(matchesOrganizerSearch(SAMPLE_ORGANIZERS[0], "   ")).toBe(true)
  })

  it("ranks exact handle matches ahead of prefix and multi-token matches", () => {
    const filtered = filterOrganizerSearchResults(SAMPLE_ORGANIZERS, "ban may")
    expect(filtered.map((item) => item.handle)).toEqual(["ban-may-hoc-bong", "quy-ban-may"])

    const exact = filterOrganizerSearchResults(SAMPLE_ORGANIZERS, "@quy-ban-may")
    expect(exact.map((item) => item.handle)).toEqual(["quy-ban-may"])
  })

  it("caps live suggestions and reports honest result counts", () => {
    const many: OrganizerSearchItem[] = Array.from({ length: 12 }, (_, index) => ({
      handle: `quy-tu-thien-${index + 1}`,
      displayName: `Quỹ từ thiện ${index + 1}`,
      kind: "organization",
      verificationStatus: "verified",
      disbursementsExplainedPercent: 100,
    }))

    const result = searchOrganizers(many, "quy tu thien")
    expect(result.totalCount).toBe(12)
    expect(result.suggestions).toHaveLength(ORGANIZER_LIVE_SEARCH_MAX_SUGGESTIONS)
    expect(result.hasMoreSuggestions).toBe(true)

    const emptyQuery = searchOrganizers(many, "")
    expect(emptyQuery.totalCount).toBe(12)
    expect(emptyQuery.suggestions).toEqual([])
    expect(emptyQuery.hasMoreSuggestions).toBe(false)

    expect(formatOrganizerLiveMatchSummary(0, 0, false)).toBe("Chưa có hồ sơ đã tải để lọc nhanh.")
    expect(formatOrganizerLiveMatchSummary(0, 24, true)).toContain("Nhấn Enter để tìm toàn bộ danh bạ")
    expect(formatOrganizerLiveMatchSummary(0, 5, false)).toBe("Không khớp hồ sơ nào trong 5 hồ sơ đã tải.")
    expect(formatOrganizerLiveMatchSummary(2, 24, true)).toBe(
      "Khớp 2/24 hồ sơ đã tải · Nhấn Enter để tìm toàn bộ danh bạ."
    )
    expect(formatOrganizerLiveMatchSummary(2, 5, false)).toBe("Khớp 2/5 hồ sơ đã tải.")
  })

  it("stays pure client-safe with zero server imports, zero regex lookbehinds, and zero em-dashes", () => {
    const filePath = join(dirname(fileURLToPath(import.meta.url)), "organizer-search.ts")
    const source = readFileSync(filePath, "utf8")
    expect(source).not.toMatch(
      /from\s+["'](?:@\/server\/|@\/lib\/supabase|@\/lib\/organizer-directory|server-only|node:|next\/cache|ai["']|@ai-sdk\/)/
    )
    expect(source).not.toContain("(?<=")
    expect(source).not.toContain("(?<!")
    expect(source).not.toContain("\u2014")
  })
})
