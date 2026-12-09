import { describe, expect, it } from "vitest"

import type { Category, ListedCampaign } from "./campaigns"
import {
  buildCategoriesIndexBreadcrumbJsonLd,
  buildCategoriesIndexJsonLd,
  buildCategoryBenchmarksMap,
  buildCategoryHubBreadcrumbJsonLd,
  buildCategoryHubJsonLd,
  buildCategoryHubSummaries,
  categoriesIndexHref,
  CATEGORY_HUB_MAX_PAGE,
  categoryHubHref,
  categoryHubMetaDescription,
  computeCategoryHubsOverview,
  constrainCategoryHubFilters,
  DEFAULT_CATEGORY_HUB_FILTERS,
  findActiveCategoryBySlug,
  isValidCategorySlug,
  parseCategoriesIndexType,
  parseCategoryHubFilters,
  resolveCategoryBenchmark,
} from "./category-hubs"
import { safeJsonLd } from "./jsonld"
import { UNCATEGORIZED_KEY, type OpenTransparencyLedger } from "./open-transparency-ledger"

function makeCategory(overrides: Partial<Category> = {}): Category {
  return {
    id: "cat-1",
    slug: "giao-duc",
    name: "Giáo dục",
    description: "Hỗ trợ học bổng, xây trường và thư viện cho học sinh vùng khó khăn.",
    icon: null,
    color: null,
    applies_to: "give",
    sort_order: 1,
    ...overrides,
  }
}

function makeLedger(overrides: Partial<OpenTransparencyLedger> = {}): OpenTransparencyLedger {
  return {
    schemaVersion: "1.0",
    generatedAt: "2026-12-09T01:00:00.000Z",
    limit: 5000,
    isTruncated: false,
    summary: {
      publicCampaignCount: 5,
      liveCampaignCount: 2,
      giveCampaignCount: 4,
      backCampaignCount: 1,
      totalVerifiedInflowVnd: 250_000_000,
      totalDisbursedVnd: 150_000_000,
      totalExplainedOutVnd: 140_000_000,
      totalUnexplainedOutVnd: 10_000_000,
      totalUnexplainedOutCount: 1,
      disbursementsExplainedPercent: 93,
      totalRefundedVnd: 0,
      totalRefundOwedVnd: 0,
      totalSupportersCount: 90,
      totalBackersCount: 15,
      totalContributorsCount: 105,
      publishedImpactReportCount: 2,
      excludedNonVndCampaignCount: 0,
    },
    byType: [],
    byCategory: [
      {
        key: "giao-duc",
        label: "Giáo dục",
        campaignCount: 3,
        liveCampaignCount: 1,
        verifiedInflowVnd: 180_000_000,
        disbursedVnd: 100_000_000,
        explainedOutVnd: 100_000_000,
        unexplainedOutVnd: 0,
        unexplainedOutCount: 0,
        disbursementsExplainedPercent: 100,
        refundedVnd: 0,
        contributorsCount: 75,
        publishedImpactReportCount: 2,
        excludedNonVndCampaignCount: 0,
      },
      {
        key: "sang-tao",
        label: "Sáng tạo",
        campaignCount: 1,
        liveCampaignCount: 1,
        verifiedInflowVnd: 50_000_000,
        disbursedVnd: 50_000_000,
        explainedOutVnd: 40_000_000,
        unexplainedOutVnd: 10_000_000,
        unexplainedOutCount: 1,
        disbursementsExplainedPercent: 80,
        refundedVnd: 0,
        contributorsCount: 15,
        publishedImpactReportCount: 0,
        excludedNonVndCampaignCount: 1,
      },
      {
        key: UNCATEGORIZED_KEY,
        label: "Chưa phân loại",
        campaignCount: 1,
        liveCampaignCount: 0,
        verifiedInflowVnd: 20_000_000,
        disbursedVnd: 0,
        explainedOutVnd: 0,
        unexplainedOutVnd: 0,
        unexplainedOutCount: 0,
        disbursementsExplainedPercent: null,
        refundedVnd: 0,
        contributorsCount: 15,
        publishedImpactReportCount: 0,
        excludedNonVndCampaignCount: 0,
      },
    ],
    campaigns: [],
    ...overrides,
  }
}

describe("category-hubs helpers (DOS/Give#442)", () => {
  it("validates category slugs strictly and rejects malformed or overly long values", () => {
    expect(isValidCategorySlug("giao-duc")).toBe(true)
    expect(isValidCategorySlug("y-te-2026")).toBe(true)
    expect(isValidCategorySlug("")).toBe(false)
    expect(isValidCategorySlug("Giao-Duc")).toBe(false)
    expect(isValidCategorySlug("giao--duc")).toBe(false)
    expect(isValidCategorySlug("-giao-duc")).toBe(false)
    expect(isValidCategorySlug("giao-duc ")).toBe(false)
    expect(isValidCategorySlug("../admin")).toBe(false)
    expect(isValidCategorySlug("a".repeat(61))).toBe(false)
    expect(isValidCategorySlug(null)).toBe(false)
  })

  it("parses and builds /categories index type links with strict allowlists", () => {
    expect(parseCategoriesIndexType({})).toBeNull()
    expect(parseCategoriesIndexType({ type: "give" })).toBe("give")
    expect(parseCategoriesIndexType({ type: "back" })).toBe("back")
    expect(parseCategoriesIndexType({ type: ["give", "back"] })).toBe("give")
    expect(parseCategoriesIndexType({ type: "admin" })).toBeNull()
    expect(parseCategoriesIndexType({ type: "https://evil.example" })).toBeNull()

    expect(categoriesIndexHref()).toBe("/categories")
    expect(categoriesIndexHref(null)).toBe("/categories")
    expect(categoriesIndexHref("give")).toBe("/categories?type=give")
    expect(categoriesIndexHref("back")).toBe("/categories?type=back")
  })

  it("parses /categories/[slug] filters with strict allowlists and bounded 1..20 pagination", () => {
    expect(parseCategoryHubFilters({})).toStrictEqual(DEFAULT_CATEGORY_HUB_FILTERS)
    expect(
      parseCategoryHubFilters({
        type: "back",
        status: "ended",
        sort: "recently_audited",
        page: "3",
      })
    ).toStrictEqual({
      type: "back",
      status: "ended",
      sort: "recently_audited",
      page: 3,
    })

    // Clamps page to CATEGORY_HUB_MAX_PAGE (20) and rejects invalid/malicious params
    expect(
      parseCategoryHubFilters({
        type: "invalid",
        status: "draft",
        sort: "sql_injection",
        page: "999",
      })
    ).toStrictEqual({
      type: null,
      status: "live",
      sort: "featured",
      page: CATEGORY_HUB_MAX_PAGE,
    })

    expect(parseCategoryHubFilters({ page: "0" }).page).toBe(1)
    expect(parseCategoryHubFilters({ page: "-5" }).page).toBe(1)
    expect(parseCategoryHubFilters({ page: "2.5" }).page).toBe(1)
    expect(parseCategoryHubFilters({ page: "abc" }).page).toBe(1)
  })

  it("constrains type filter on single-type categories and produces clean reset hrefs", () => {
    const filters = { type: "back" as const, status: "ended" as const, sort: "newest" as const, page: 2 }
    expect(constrainCategoryHubFilters(filters, { applies_to: "both" })).toStrictEqual(filters)
    expect(constrainCategoryHubFilters(filters, { applies_to: "give" })).toStrictEqual({
      ...filters,
      type: null,
    })

    // Clean reset link drops all defaults & active filters
    expect(categoryHubHref("giao-duc")).toBe("/categories/giao-duc")
    expect(categoryHubHref("giao-duc", { type: null, status: "live", sort: "featured", page: 1 })).toBe(
      "/categories/giao-duc"
    )
    expect(
      categoryHubHref("giao-duc", { type: "give", status: "all", sort: "recently_audited", page: 25 }, "chien-dich-25")
    ).toBe("/categories/giao-duc?type=give&status=all&sort=recently_audited&page=20#chien-dich-25")

    // Drops unsafe hashes
    expect(categoryHubHref("giao-duc", {}, "javascript:alert(1)")).toBe("/categories/giao-duc")
  })

  it("matches active categories using __proto__-safe Map lookup", () => {
    const categories = [makeCategory(), makeCategory({ id: "cat-2", slug: "y-te", name: "Y tế" })]
    expect(findActiveCategoryBySlug(categories, "giao-duc")?.id).toBe("cat-1")
    expect(findActiveCategoryBySlug(categories, "y-te")?.id).toBe("cat-2")
    expect(findActiveCategoryBySlug(categories, "khong-ton-tai")).toBeNull()
    expect(findActiveCategoryBySlug(categories, "__proto__")).toBeNull()
    expect(findActiveCategoryBySlug(categories, "constructor")).toBeNull()
    expect(findActiveCategoryBySlug(categories, "toString")).toBeNull()
  })

  it("returns null benchmarks and null overview when ledger is unavailable (never fabricates 0 ₫)", () => {
    const categories = [makeCategory(), makeCategory({ id: "cat-2", slug: "y-te", name: "Y tế", sort_order: 2 })]

    expect(buildCategoryBenchmarksMap(null)).toBeNull()
    expect(resolveCategoryBenchmark(null, "giao-duc")).toBeNull()

    const summaries = buildCategoryHubSummaries(categories, null)
    expect(summaries).toHaveLength(2)
    expect(summaries[0].benchmark).toBeNull()
    expect(summaries[1].benchmark).toBeNull()
    expect(computeCategoryHubsOverview(summaries, null)).toBeNull()
  })

  it("maps honest VND benchmarks per active cause, preserves truncation/non-VND metadata, and ignores uncategorized", () => {
    const categories = [
      makeCategory({ id: "cat-2", slug: "sang-tao", name: "Sáng tạo", applies_to: "back", sort_order: 2 }),
      makeCategory({ id: "cat-1", slug: "giao-duc", name: "Giáo dục", applies_to: "give", sort_order: 1 }),
      makeCategory({ id: "cat-3", slug: "moi-truong", name: "Môi trường", applies_to: "both", sort_order: 3 }),
    ]
    const ledger = makeLedger({ isTruncated: true })

    const benchmarks = buildCategoryBenchmarksMap(ledger)
    expect(benchmarks).not.toBeNull()
    expect(benchmarks?.has(UNCATEGORIZED_KEY)).toBe(false)
    expect(benchmarks?.get("giao-duc")?.verifiedInflowVnd).toBe(180_000_000)

    // Active category with zero campaigns in a live ledger gets an honest zero benchmark (explained = null)
    const emptyCause = resolveCategoryBenchmark(benchmarks, "moi-truong")
    expect(emptyCause?.campaignCount).toBe(0)
    expect(emptyCause?.disbursementsExplainedPercent).toBeNull()

    const summaries = buildCategoryHubSummaries(categories, ledger)
    // Sorted by sort_order ASC
    expect(summaries.map((s) => s.category.slug)).toEqual(["giao-duc", "sang-tao", "moi-truong"])

    const overview = computeCategoryHubsOverview(summaries, ledger)
    expect(overview).toMatchObject({
      categoryCount: 3,
      publicCampaignCount: 4,
      liveCampaignCount: 2,
      verifiedInflowVnd: 230_000_000,
      disbursedVnd: 150_000_000,
      explainedOutVnd: 140_000_000,
      unexplainedOutCount: 1,
      disbursementsExplainedPercent: 93,
      contributorsCount: 90,
      publishedImpactReportCount: 2,
      excludedNonVndCampaignCount: 1,
      isTruncated: true,
      limit: 5000,
    })

    // Type filter scopes summaries cleanly
    const backOnly = buildCategoryHubSummaries(categories, ledger, "back")
    expect(backOnly.map((s) => s.category.slug)).toEqual(["sang-tao", "moi-truong"])
  })

  it("formats meta descriptions safely with fallback and 160-character cap", () => {
    expect(categoryHubMetaDescription({ name: "Giáo dục", description: "  Xây trường   vùng cao  " })).toBe(
      "Xây trường vùng cao"
    )
    expect(categoryHubMetaDescription({ name: "Y tế", description: null })).toBe(
      "Khám phá các chiến dịch thuộc danh mục Y tế công khai sao kê minh bạch từng đồng trên Give."
    )
    const longDesc = "a".repeat(200)
    const truncated = categoryHubMetaDescription({ name: "Y tế", description: longDesc })
    expect(truncated.length).toBeLessThanOrEqual(160)
    expect(truncated.endsWith("…")).toBe(true)
  })

  it("builds canonical CollectionPage, ItemList, and BreadcrumbList JSON-LD safe for safeJsonLd", () => {
    const cat = makeCategory({
      slug: "giao-duc",
      name: "Giáo dục </script><script>alert(1)</script>",
      description: "Hỗ trợ trường học",
    })
    const indexJson = buildCategoriesIndexJsonLd({ origin: "https://give.vn/", categories: [cat] })
    expect(indexJson["@type"]).toBe("CollectionPage")
    expect(indexJson.url).toBe("https://give.vn/categories")
    expect(indexJson.mainEntity["@type"]).toBe("ItemList")
    expect(indexJson.mainEntity.itemListElement[0].url).toBe("https://give.vn/categories/giao-duc")

    const indexBreadcrumbs = buildCategoriesIndexBreadcrumbJsonLd("https://give.vn/")
    expect(indexBreadcrumbs["@type"]).toBe("BreadcrumbList")
    expect(indexBreadcrumbs.itemListElement).toHaveLength(2)

    const campaigns = [
      { slug: "xay-truong-ban-may", title: "Xây trường Bản Mây" } as Pick<ListedCampaign, "slug" | "title">,
    ]
    const hubJson = buildCategoryHubJsonLd({ origin: "https://give.vn", category: cat, campaigns })
    expect(hubJson["@type"]).toBe("CollectionPage")
    expect(hubJson.url).toBe("https://give.vn/categories/giao-duc")
    expect(hubJson.mainEntity.numberOfItems).toBe(1)
    expect(hubJson.mainEntity.itemListElement[0].url).toBe("https://give.vn/campaigns/xay-truong-ban-may")

    const hubBreadcrumbs = buildCategoryHubBreadcrumbJsonLd({ origin: "https://give.vn", category: cat })
    expect(hubBreadcrumbs.itemListElement.map((el) => el.item)).toEqual([
      "https://give.vn/",
      "https://give.vn/categories",
      "https://give.vn/categories/giao-duc",
    ])

    // Escapes `</script>` cleanly through safeJsonLd
    const serialized = safeJsonLd(hubJson)
    expect(serialized).not.toContain("</script>")
    expect(serialized).toContain("\\u003c/script>")
  })
})
