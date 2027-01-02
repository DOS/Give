import { describe, expect, it } from "vitest"

import {
  buildGuideSearchIndex,
  countGuidesByAudienceRole,
  filterPublicGuides,
  formatGuideResultCount,
  GUIDE_AUDIENCE_LABEL_TO_ROLE,
  GUIDE_AUDIENCE_ROLE_LABELS,
  GUIDE_AUDIENCE_ROLES,
  GUIDE_SEARCH_MAX_QUERY_LENGTH,
  getMatchingPublicGuideIds,
  matchesGuideSearch,
  normalizeGuideSearchQuery,
  normalizeGuideSearchText,
  resolveGuideAudienceRole,
} from "@/lib/guides-search"
import { PUBLIC_GUIDES } from "@/lib/public-guides"

describe("guides-search (Give v120D, DOS/Give#1603)", () => {
  it("maps every distinct audienceLabel in PUBLIC_GUIDES explicitly to a role chip", () => {
    const distinctLabels = Array.from(new Set(PUBLIC_GUIDES.map((guide) => guide.audienceLabel)))
    expect(distinctLabels).toHaveLength(8)

    for (const label of distinctLabels) {
      expect(Object.hasOwn(GUIDE_AUDIENCE_LABEL_TO_ROLE, label), `Missing mapping for ${label}`).toBe(true)
      const role = resolveGuideAudienceRole(label)
      expect(role).not.toBe("all")
      expect(GUIDE_AUDIENCE_ROLES).toContain(role)
      expect(GUIDE_AUDIENCE_ROLE_LABELS[role].length).toBeGreaterThan(0)
    }

    // Also resolves NFD-decomposed Vietnamese audience labels cleanly
    expect(resolveGuideAudienceRole("Người tổ chức mới".normalize("NFD"))).toBe("organizer")
    expect(resolveGuideAudienceRole("Sao kê & bảo mật".normalize("NFD"))).toBe("tools")
    expect(resolveGuideAudienceRole("Nhãn chưa biết")).toBe("tools")
  })

  it("counts guides accurately across all 5 role chips (summing to 10)", () => {
    const counts = countGuidesByAudienceRole(PUBLIC_GUIDES)
    expect(counts).toEqual({
      all: 10,
      donor: 3,
      organizer: 3,
      csr: 1,
      tools: 3,
    })
    expect(counts.donor + counts.organizer + counts.csr + counts.tools).toBe(counts.all)
  })

  it("folds Vietnamese diacritics, đ/Đ, punctuation, and case consistently while preserving numeric ratios and decrees", () => {
    expect(normalizeGuideSearchText("Nghị định 93/2021")).toBe("nghi dinh 93/2021")
    expect(normalizeGuideSearchText("Tài trợ đối ứng CSR 1:1")).toBe("tai tro doi ung csr 1:1")
    expect(normalizeGuideSearchText("ĐỌC SAO KÊ & CCCD")).toBe("doc sao ke cccd")
    expect(normalizeGuideSearchText("a/b: c/1 1/")).toBe("a b c 1 1")
    expect(normalizeGuideSearchText("Hướng dẫn".normalize("NFD"))).toBe("huong dan")
  })

  it("clamps overly long queries defensively", () => {
    const overlong = `${"vietqr ".repeat(40)}tail`
    expect(normalizeGuideSearchQuery(overlong).length).toBeLessThanOrEqual(GUIDE_SEARCH_MAX_QUERY_LENGTH)
  })

  it("matches titles, summaries, steps, checklists, and FAQs accent-insensitively with AND token semantics", () => {
    // Title / summary match (unaccented query)
    expect(filterPublicGuides(PUBLIC_GUIDES, { query: "nghi dinh 93" }).map((g) => g.id)).toContain(
      "gay-quy-nghi-dinh-93"
    )
    expect(filterPublicGuides(PUBLIC_GUIDES, { query: "doi ung 1:1" }).map((g) => g.id)).toEqual([
      "tai-tro-doi-ung-csr",
    ])
    expect(filterPublicGuides(PUBLIC_GUIDES, { query: "poster vietqr" }).map((g) => g.id)).toEqual([
      "tao-poster-vietqr",
    ])

    // Step match (<= 25 ky tu appears inside Poster VietQR step)
    expect(filterPublicGuides(PUBLIC_GUIDES, { query: "25 ky tu" }).map((g) => g.id)).toEqual(["tao-poster-vietqr"])

    // Checklist match (hinh anh thuong tam appears in kiem-tra-tu-thien checklistItems)
    expect(filterPublicGuides(PUBLIC_GUIDES, { query: "hinh anh thuong tam" }).map((g) => g.id)).toEqual([
      "kiem-tra-tu-thien",
    ])

    // FAQ match (dieu 22 24 / du phong 15)
    expect(filterPublicGuides(PUBLIC_GUIDES, { query: "du phong 15" }).map((g) => g.id)).toEqual([
      "lap-du-toan-giai-ngan",
    ])

    // Slash/colon numeric boundary matching (93/2021, 13/2023, 1:1)
    expect(filterPublicGuides(PUBLIC_GUIDES, { query: "2023" }).length).toBeGreaterThan(0)
    expect(filterPublicGuides(PUBLIC_GUIDES, { query: "nghi dinh 2021" }).map((g) => g.id)).toContain(
      "gay-quy-nghi-dinh-93"
    )
    expect(filterPublicGuides(PUBLIC_GUIDES, { query: "nghi dinh 13 2023" }).length).toBeGreaterThan(0)
    expect(filterPublicGuides(PUBLIC_GUIDES, { query: "1:1" }).map((g) => g.id)).toEqual(["tai-tro-doi-ung-csr"])

    // Blank / punctuation-only query returns all 10 guides
    expect(filterPublicGuides(PUBLIC_GUIDES, { query: "   !!!  " })).toHaveLength(10)

    // Crowdfunding query matches both creator playbook and backer safety guide
    expect(filterPublicGuides(PUBLIC_GUIDES, { query: "goi von cong dong" }).map((g) => g.id)).toEqual([
      "goi-von-cong-dong",
      "nguoi-ung-ho-goi-von",
    ])

    // Non-matching query returns empty list
    expect(filterPublicGuides(PUBLIC_GUIDES, { query: "tu-khoa-khong-ton-tai-xyz" })).toEqual([])
  })

  it("combines audience role filter and keyword search cleanly", () => {
    const donorOnly = filterPublicGuides(PUBLIC_GUIDES, { role: "donor" }).map((g) => g.id)
    expect(donorOnly).toEqual(["nguoi-ung-ho-goi-von", "kiem-tra-tu-thien", "ung-ho-an-toan"])

    const organizerOnly = filterPublicGuides(PUBLIC_GUIDES, { role: "organizer" }).map((g) => g.id)
    expect(organizerOnly).toEqual(["goi-von-cong-dong", "gay-quy-nghi-dinh-93", "tao-chien-dich-minh-bach"])

    const toolsOnly = filterPublicGuides(PUBLIC_GUIDES, { role: "tools" }).map((g) => g.id)
    expect(toolsOnly).toEqual(["sao-ke-cong-khai", "lap-du-toan-giai-ngan", "tao-poster-vietqr"])

    // Narrowing query inside role
    expect(filterPublicGuides(PUBLIC_GUIDES, { role: "donor", query: "bien nhan" }).map((g) => g.id)).toEqual([
      "ung-ho-an-toan",
    ])
    // Query that exists in another role returns empty inside csr
    expect(filterPublicGuides(PUBLIC_GUIDES, { role: "csr", query: "vietqr" })).toEqual([])
  })

  it("supports precomputed index matching and ID set lookup", () => {
    const indexById = new Map(PUBLIC_GUIDES.map((guide) => [guide.id, buildGuideSearchIndex(guide)]))
    const matched = getMatchingPublicGuideIds(PUBLIC_GUIDES, { query: "sao ke cccd" }, indexById)
    expect(matched.has("sao-ke-cong-khai")).toBe(true)

    const guide = PUBLIC_GUIDES.find((item) => item.id === "sao-ke-cong-khai")!
    expect(matchesGuideSearch(guide, { role: "tools", query: "pdf csv" }, indexById.get(guide.id))).toBe(true)
    expect(matchesGuideSearch(guide, { role: "donor", query: "pdf csv" }, indexById.get(guide.id))).toBe(false)
  })

  it("formats Vietnamese live-region result counts consistently", () => {
    expect(formatGuideResultCount(8, 8)).toBe("Hiển thị 8/8 hướng dẫn")
    expect(formatGuideResultCount(2, 8)).toBe("Hiển thị 2/8 hướng dẫn")
    expect(formatGuideResultCount(0, 8)).toBe("Hiển thị 0/8 hướng dẫn")
  })
})
