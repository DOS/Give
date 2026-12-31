import { Window } from "happy-dom"
import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { SiteFooter } from "@/components/layout/SiteFooter"
import type { Category } from "@/lib/campaigns"
import type { OpenTransparencyLedger } from "@/lib/open-transparency-ledger"
import { fakeDb, type Call, type Handler } from "@/test/fake-db"

const state = vi.hoisted(() => ({
  handler: (() => undefined) as Handler,
  calls: [] as Call[],
  dbAsArgs: [] as unknown[][],
  dbServiceCalled: false,
  categoriesCalls: 0,
  ledger: null as OpenTransparencyLedger | null,
  ledgerCalls: 0,
}))

vi.mock("@/lib/supabase", () => ({
  dbAs: (...args: unknown[]) => {
    state.dbAsArgs.push(args)
    return fakeDb((call) => state.handler(call), state.calls)
  },
  dbService: () => {
    state.dbServiceCalled = true
    throw new Error("dbService must never be called from /danh-muc")
  },
}))

vi.mock("@/lib/campaigns", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/campaigns")>()
  return {
    ...actual,
    loadCachedPublicCategories: async () => {
      state.categoriesCalls += 1
      return actual.listCategories(fakeDb((call) => state.handler(call), state.calls) as never)
    },
  }
})

vi.mock("@/lib/open-transparency-ledger", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/open-transparency-ledger")>()
  return {
    ...actual,
    loadOpenTransparencyLedger: async () => {
      state.ledgerCalls += 1
      return state.ledger
    },
  }
})

const pageModule = await import("./page")
const { default: CategoriesIndexPage, metadata } = pageModule

const window = new Window()
const parser = new window.DOMParser()

const SAMPLE_CATEGORIES: Category[] = [
  {
    id: "cat-1",
    slug: "giao-duc",
    name: "Giáo dục",
    description: "Hỗ trợ học bổng và xây dựng điểm trường vùng cao.",
    icon: null,
    color: null,
    applies_to: "give",
    sort_order: 1,
  },
  {
    id: "cat-2",
    slug: "sang-tao",
    name: "Dự án sáng tạo",
    description: "Phát triển sách, phim tài liệu và sản phẩm cộng đồng.",
    icon: null,
    color: null,
    applies_to: "back",
    sort_order: 2,
  },
]

function makeLedger(overrides: Partial<OpenTransparencyLedger> = {}): OpenTransparencyLedger {
  return {
    schemaVersion: "1.0",
    generatedAt: "2026-12-09T01:00:00.000Z",
    limit: 5000,
    isTruncated: false,
    summary: {
      publicCampaignCount: 4,
      liveCampaignCount: 2,
      giveCampaignCount: 3,
      backCampaignCount: 1,
      totalVerifiedInflowVnd: 200_000_000,
      totalDisbursedVnd: 120_000_000,
      totalExplainedOutVnd: 110_000_000,
      totalUnexplainedOutVnd: 10_000_000,
      totalUnexplainedOutCount: 1,
      disbursementsExplainedPercent: 91,
      totalRefundedVnd: 0,
      totalRefundOwedVnd: 0,
      totalSupportersCount: 80,
      totalBackersCount: 20,
      totalContributorsCount: 100,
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
        verifiedInflowVnd: 150_000_000,
        disbursedVnd: 100_000_000,
        explainedOutVnd: 100_000_000,
        unexplainedOutVnd: 0,
        unexplainedOutCount: 0,
        disbursementsExplainedPercent: 100,
        refundedVnd: 0,
        contributorsCount: 80,
        publishedImpactReportCount: 2,
        excludedNonVndCampaignCount: 0,
      },
      {
        key: "sang-tao",
        label: "Dự án sáng tạo",
        campaignCount: 1,
        liveCampaignCount: 1,
        verifiedInflowVnd: 50_000_000,
        disbursedVnd: 20_000_000,
        explainedOutVnd: 10_000_000,
        unexplainedOutVnd: 10_000_000,
        unexplainedOutCount: 1,
        disbursementsExplainedPercent: 50,
        refundedVnd: 0,
        contributorsCount: 20,
        publishedImpactReportCount: 0,
        excludedNonVndCampaignCount: 0,
      },
    ],
    campaigns: [],
    ...overrides,
  }
}

async function renderPage(params: Record<string, string | string[] | undefined> = {}) {
  const element = await CategoriesIndexPage({ searchParams: Promise.resolve(params) })
  const html = renderToStaticMarkup(element).replace(/\u00a0/g, " ")
  const doc = parser.parseFromString(html, "text/html")
  return { html, doc }
}

beforeEach(() => {
  state.calls.length = 0
  state.dbAsArgs.length = 0
  state.dbServiceCalled = false
  state.categoriesCalls = 0
  state.ledger = null
  state.ledgerCalls = 0
  state.handler = (call) => {
    if (call.target === "categories") return { data: SAMPLE_CATEGORIES }
    return undefined
  }
})

afterEach(() => {
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
})

describe("CategoriesIndexPage (/danh-muc, DOS/Give#442)", () => {
  it("omits dead route revalidate and exports canonical/OpenGraph metadata", () => {
    expect("revalidate" in pageModule).toBe(false)
    expect(metadata.title).toBe("Danh mục gây quỹ")
    expect(metadata.alternates?.canonical).toBe("/danh-muc")
    expect(metadata.openGraph).toMatchObject({
      type: "website",
      siteName: "Give",
      locale: "vi_VN",
      url: "/danh-muc",
      images: [
        {
          url: "/danh-muc/opengraph-image",
          width: 1200,
          height: 630,
          alt: "Danh mục gây quỹ · Give",
        },
      ],
    })
    expect(metadata.twitter).toMatchObject({
      card: "summary_large_image",
      images: ["/danh-muc/opengraph-image"],
    })
  })

  it("uses loadCachedPublicCategories() without dbService() and renders causes, benchmarks, and JSON-LD", async () => {
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://give.vn")
    state.ledger = makeLedger()

    const { html, doc } = await renderPage()
    expect(state.categoriesCalls).toBe(1)
    expect(state.dbAsArgs).toEqual([])
    expect(state.dbServiceCalled).toBe(false)
    expect(state.ledgerCalls).toBe(1)

    expect(doc.querySelector("h1")?.textContent?.trim()).toBe("Danh mục gây quỹ")
    expect(doc.querySelector('[data-category-hubs-kpi="live"]')).toBeTruthy()
    expect(doc.querySelector('[data-categories-metric="verified-inflow"]')?.textContent?.trim()).toBe("200.000.000 ₫")
    expect(doc.querySelector('[data-categories-metric="disbursements-explained"]')?.textContent?.trim()).toBe("91%")

    const cards = doc.querySelectorAll("[data-category-card]")
    expect(cards).toHaveLength(2)
    expect(cards[0]?.getAttribute("data-category-card")).toBe("giao-duc")

    // Content-first ordering (DOS/Give#1075): category grid renders BEFORE the condensed benchmark strip
    const listSection = doc.querySelector('section[aria-labelledby="categories-list-heading"]')!
    const kpiSection = doc.querySelector('[data-category-hubs-kpi="live"]')!
    expect(listSection).toBeTruthy()
    expect(kpiSection).toBeTruthy()
    expect(html.indexOf('aria-labelledby="categories-list-heading"')).toBeLessThan(
      html.indexOf('data-category-hubs-kpi="live"')
    )

    // Technical caveats tucked inside InfoTip with descriptive accessible name
    const infoTrigger = kpiSection.querySelector('[data-slot="infotip-trigger"]')
    expect(infoTrigger?.getAttribute("aria-label")).toBe("Giải thích nguồn số liệu và phạm vi thống kê theo lĩnh vực")
    const infoPopover = kpiSection.querySelector('[data-slot="infotip-popover"]')
    expect(infoPopover?.textContent).toContain("Nghị định 93/2021")
    expect(infoPopover?.textContent).toContain("tự nạp")

    // 3-track CSS subgrid directly inside parent grid (zero intermediate wrapper <div>, DOS/Give#602)
    const grid = cards[0]?.parentElement
    expect(grid?.className.split(/\s+/)).toEqual(expect.arrayContaining(["grid", "sm:grid-cols-2", "lg:grid-cols-3"]))
    expect(grid?.children).toHaveLength(2)
    for (const card of Array.from(cards)) {
      expect(card.tagName).toBe("ARTICLE")
      expect(card.parentElement).toBe(grid)
      expect(card.className.split(/\s+/)).toEqual(
        expect.arrayContaining([
          "grid",
          "row-span-3",
          "grid-rows-subgrid",
          "gap-y-0",
          "hover:shadow-card-hover",
          "motion-reduce:transition-none",
        ])
      )
      expect(card.children).toHaveLength(3)
    }

    // Zero nested cards
    expect(doc.querySelector(".card .card")).toBeNull()

    expect(cards[0]?.querySelector('a[href="/danh-muc/giao-duc"]')?.textContent?.trim()).toBe("Giáo dục")
    expect(cards[0]?.querySelector('[data-category-metric="verified-inflow"]')?.textContent?.trim()).toBe(
      "150.000.000 ₫"
    )
    expect(cards[0]?.querySelector('[data-category-metric="disbursements-explained"]')?.textContent?.trim()).toBe(
      "100%"
    )
    expect(html).toContain("Hỗ trợ học bổng và xây dựng điểm trường vùng cao.")
    expect(html).toContain("Còn 1 khoản chi chưa giải trình")

    // Cross-cause benchmark PNG share kit mounts right below benchmark strip (DOS/Give#1604)
    const shareSection = doc.querySelector("[data-categories-index-share-section]")
    expect(shareSection).not.toBeNull()
    expect(shareSection?.className).toContain("print:hidden")
    expect(html.indexOf('data-category-hubs-kpi="live"')).toBeLessThan(
      html.indexOf('data-categories-index-share-section=""')
    )
    const shareCaption = doc.querySelector("textarea[data-categories-index-share-caption]")?.textContent ?? ""
    expect(shareCaption).toContain("200.000.000 ₫")
    expect(shareCaption).toContain("91%")
    expect(shareCaption).toContain("https://give.vn/danh-muc")

    const scripts = doc.querySelectorAll('script[type="application/ld+json"]')
    expect(scripts).toHaveLength(2)
    const parsed = [...scripts].map((s) => JSON.parse(s.textContent ?? ""))
    expect(parsed.find((p) => p["@type"] === "BreadcrumbList")?.itemListElement).toHaveLength(2)
    const collection = parsed.find((p) => p["@type"] === "CollectionPage")
    expect(collection?.url).toBe("https://give.vn/danh-muc")
    expect(collection?.mainEntity["@type"]).toBe("ItemList")
    expect(collection?.mainEntity.numberOfItems).toBe(2)
  })

  it("hides KPI strip and omits VND totals when loadOpenTransparencyLedger returns null (never fabricates 0 ₫)", async () => {
    state.ledger = null

    const { html, doc } = await renderPage()
    expect(doc.querySelector("[data-category-hubs-kpi]")).toBeNull()
    expect(doc.querySelector("[data-category-metric]")).toBeNull()
    expect(html).not.toContain("0 ₫")
    const cards = doc.querySelectorAll("[data-category-card]")
    expect(cards).toHaveLength(2)
    for (const card of Array.from(cards)) {
      expect(card.className.split(/\s+/)).toEqual(
        expect.arrayContaining(["grid", "row-span-3", "grid-rows-subgrid", "gap-y-0"])
      )
      expect(card.lastElementChild?.className.split(/\s+/)).toContain("row-start-3")
    }
  })

  it("discloses truncation visibly outside InfoTip when ledger.isTruncated is true", async () => {
    state.ledger = makeLedger({ isTruncated: true })

    const { doc } = await renderPage()
    const note = doc.querySelector("[data-category-hubs-scope-notes]")?.textContent ?? ""
    expect(note).toContain("5.000 chiến dịch công khai đầu tiên")
    expect(doc.querySelector('[data-slot="infotip-popover"] [data-category-hubs-scope-notes]')).toBeNull()
    expect(doc.querySelector("[data-categories-index-share-caveats]")?.textContent).toContain(
      "5.000 chiến dịch công khai đầu tiên"
    )
  })

  it("filters causes by ?type= and keeps 'Tất cả' reset pill pointing cleanly to /danh-muc", async () => {
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://give.vn")
    state.ledger = makeLedger()

    const { doc } = await renderPage({ type: "give" })
    const cards = doc.querySelectorAll("[data-category-card]")
    expect(cards).toHaveLength(1)
    expect(cards[0]?.getAttribute("data-category-card")).toBe("giao-duc")

    const resetTab = [...doc.querySelectorAll("nav a")].find((a) => a.textContent?.trim() === "Tất cả")
    expect(resetTab?.getAttribute("href")).toBe("/danh-muc")

    const shareCaption = doc.querySelector("textarea[data-categories-index-share-caption]")?.textContent ?? ""
    expect(shareCaption).toContain("https://give.vn/danh-muc?type=give")
  })

  it("links /danh-muc under the Gây quỹ column in SiteFooter", () => {
    const footerHtml = renderToStaticMarkup(createElement(SiteFooter))
    const gayQuyNav = footerHtml.match(/<nav aria-label="Gây quỹ"[^>]*>([\s\S]*?)<\/nav>/)
    expect(gayQuyNav).not.toBeNull()
    expect(gayQuyNav?.[1]).toMatch(/href="\/danh-muc"[^>]*>Danh mục gây quỹ<\/a>/)
  })
})
