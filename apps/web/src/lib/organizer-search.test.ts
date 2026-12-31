import { readFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

import { describe, expect, it } from "vitest"

import {
  filterAndSortOrganizers,
  parseOrganizerDirectoryFilters,
  type OrganizerDirectoryEntry,
} from "./organizer-directory"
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

function toDirectoryEntry(item: OrganizerSearchItem): OrganizerDirectoryEntry {
  return {
    ...item,
    publicCampaignCount: 1,
    liveCampaignCount: 1,
    completedCampaignCount: 0,
    giveCampaignCount: 1,
    backCampaignCount: 0,
    totalVerifiedRaisedVnd: 10_000_000,
    totalDisbursedVnd: 5_000_000,
    totalExplainedOutVnd: 5_000_000,
    totalUnexplainedOutCount: 0,
    publishedImpactReportCount: 0,
    totalContributorsCount: 10,
    excludedNonVndCampaignCount: 0,
  }
}

describe("organizer-search (Give v121D, DOS/Give#1615)", () => {
  it("folds Vietnamese diacritics identically for NFC, NFD, and đ/Đ", () => {
    expect(foldOrganizerSearchText("Quỹ Bản Mây")).toBe("quy ban may")
    expect(foldOrganizerSearchText("Quỹ Bản Mây".normalize("NFD"))).toBe("quy ban may")
    expect(foldOrganizerSearchText("Đặng Đà Nẵng")).toBe("dang da nang")
    expect(foldOrganizerSearchText("đường-mới_2026")).toBe("duong moi 2026")
  })

  it("strips leading @, trims whitespace, rejects punctuation-only queries, and caps length at 80 characters", () => {
    expect(sanitizeOrganizerSearchInput("  @@quy-ban-may  ")).toBe("quy-ban-may")
    expect(sanitizeOrganizerSearchInput("@@@")).toBe("")
    expect(sanitizeOrganizerSearchInput("---")).toBe("")
    expect(normalizeOrganizerSearchQuery("   ---   ")).toBe("")

    const longInput = "  @" + "a".repeat(120)
    expect(sanitizeOrganizerSearchInput(longInput)).toHaveLength(ORGANIZER_SEARCH_MAX_QUERY_LENGTH)
    expect(normalizeOrganizerSearchQuery(longInput)).toHaveLength(ORGANIZER_SEARCH_MAX_QUERY_LENGTH)

    // Precomposes NFC before slicing so a combining mark is not split at index 80
    const decomposed = "đ" + "a\u0301".repeat(45)
    expect(sanitizeOrganizerSearchInput(decomposed)).toHaveLength(46)
    expect(tokenizeOrganizerSearchQuery("  Đà   Nẵng  ")).toEqual(["da", "nang"])
  })

  it("matches contiguous Vietnamese substrings in displayName or handle with 100% parity to server filterAndSortOrganizers", () => {
    const serverEntries = SAMPLE_ORGANIZERS.map(toDirectoryEntry)
    const queries = [
      "",
      "   ",
      "@@@",
      "---",
      ".",
      "ban may",
      "ban-may",
      "@quy-ban-may",
      "da nang",
      "Đà Nẵng".normalize("NFD"),
      "dang minh",
      "hoi da nang",
      "MAY QUY",
      "hoi nang",
      "ban cao",
      "khong ton tai",
      "a".repeat(100),
    ]

    for (const q of queries) {
      const serverFilters = parseOrganizerDirectoryFilters({ q })
      const serverHandles = new Set(filterAndSortOrganizers(serverEntries, serverFilters).map((e) => e.handle))
      const clientHandles = new Set(filterOrganizerSearchResults(SAMPLE_ORGANIZERS, q).map((e) => e.handle))
      expect(clientHandles, `query=${JSON.stringify(q)}`).toEqual(serverHandles)
    }

    expect(matchesOrganizerSearch(SAMPLE_ORGANIZERS[0], "ban may")).toBe(true)
    expect(matchesOrganizerSearch(SAMPLE_ORGANIZERS[0], "MAY QUY")).toBe(false)
    expect(matchesOrganizerSearch(SAMPLE_ORGANIZERS[3], "ban cao")).toBe(false)
    expect(matchesOrganizerSearch(SAMPLE_ORGANIZERS[0], "   ")).toBe(true)
  })

  it("ranks exact handle matches ahead of prefix and substring matches", () => {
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

    const punctQuery = searchOrganizers(many, "---")
    expect(punctQuery.query).toBe("")
    expect(punctQuery.suggestions).toEqual([])
    expect(punctQuery.hasMoreSuggestions).toBe(false)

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
