import { Window } from "happy-dom"
import { renderToStaticMarkup } from "react-dom/server"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import type { Category, ListedCampaign } from "@/lib/campaigns"
import type { OpenTransparencyLedger } from "@/lib/open-transparency-ledger"
import type { MoneyTotals } from "@/lib/statement"
import { fakeDb, type Call, type Handler } from "@/test/fake-db"

class NotFoundError extends Error {
  constructor() {
    super("NEXT_NOT_FOUND")
  }
}

const state = vi.hoisted(() => ({
  handler: (() => undefined) as Handler,
  calls: [] as Call[],
  dbAsArgs: [] as unknown[][],
  dbServiceCalled: false,
  categories: [] as Category[],
  campaigns: [] as ListedCampaign[],
  total: 0,
  lastDiscoverFilters: null as Record<string, unknown> | null,
  lastDiscoverLimit: 0,
  totals: new Map<string, MoneyTotals>(),
  totalsRequestedIds: [] as string[],
  freshness: new Map<string, string>(),
  freshnessRequestedIds: [] as string[],
  ledger: null as OpenTransparencyLedger | null,
}))

vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new NotFoundError()
  },
}))

vi.mock("@/lib/supabase", () => ({
  dbAs: (...args: unknown[]) => {
    state.dbAsArgs.push(args)
    return fakeDb((call) => state.handler(call), state.calls)
  },
  dbService: () => {
    state.dbServiceCalled = true
    throw new Error("dbService must never be called from /danh-muc/[slug]")
  },
}))

vi.mock("@/lib/campaigns", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/campaigns")>()
  return {
    ...actual,
    listCategories: async () => state.categories,
    loadCachedPublicCategories: async () => state.categories,
    listPublicCampaigns: async (_db: unknown, filters: Record<string, unknown>, _cats: unknown, limit: number) => {
      state.lastDiscoverFilters = filters
      state.lastDiscoverLimit = limit
      return { campaigns: state.campaigns, total: state.total }
    },
    listCampaignStatementFreshness: async (_db: unknown, ids: readonly string[]) => {
      state.freshnessRequestedIds = [...ids]
      return state.freshness
    },
  }
})

vi.mock("@/lib/statement", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/statement")>()
  return {
    ...actual,
    listMoneyTotals: async (_db: unknown, ids: readonly string[]) => {
      state.totalsRequestedIds = [...ids]
      return state.totals
    },
  }
})

vi.mock("@/lib/open-transparency-ledger", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/open-transparency-ledger")>()
  return {
    ...actual,
    loadOpenTransparencyLedger: async () => state.ledger,
  }
})

const pageModule = await import("./page")
const { default: CategoryHubPage, generateMetadata } = pageModule

const window = new Window()
const parser = new window.DOMParser()

const ACTIVE_CATEGORIES: Category[] = [
  {
    id: "cat-1",
    slug: "giao-duc",
    name: "Giáo dục",
    description: "Hỗ trợ học bổng và xây dựng trường học vùng cao minh bạch từng đồng.",
    icon: null,
    color: null,
    applies_to: "both",
    sort_order: 1,
  },
  {
    id: "cat-2",
    slug: "y-te",
    name: "Y tế",
    description: "Hỗ trợ viện phí và thiết bị y tế khẩn cấp.",
    icon: null,
    color: null,
    applies_to: "give",
    sort_order: 2,
  },
]

function makeCampaign(overrides: Partial<ListedCampaign> = {}): ListedCampaign {
  return {
    id: "camp-live",
    slug: "xay-truong-ban-may",
    type: "give",
    title: "Xây điểm trường Bản Mây",
    goal_amount: 100_000_000,
    starts_at: "2026-10-01T00:00:00Z",
    ends_at: "2027-01-01T00:00:00Z",
    status: "live",
    prelaunch_public: false,
    display_options: { progress_bar: true, backers_count: true, time_remaining: true },
    cover: null,
    organizer: {
      display_name: "Quỹ Bản Mây",
      kind: "organization",
      verification_status: "verified",
      handle: "quy-ban-may",
    },
    ...overrides,
  }
}

function makeTotals(overrides: Partial<MoneyTotals> = {}): MoneyTotals {
  return {
    campaign_id: "camp-live",
    type: "give",
    asset: "VND",
    goal_amount: 100_000_000,
    pledged_amount: 0,
    paid_amount: 75_000_000,
    disbursable_amount: 75_000_000,
    other_in_amount: 0,
    disbursed_amount: 50_000_000,
    unexplained_out_amount: 0,
    unexplained_out_count: 0,
    refunded_amount: 0,
    refund_owed_amount: 0,
    supporters_count: 42,
    backers_count: 0,
    payments_stopped_at: null,
    payments_stopped_note: null,
    own_transfer_amount: 0,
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
      publicCampaignCount: 2,
      liveCampaignCount: 1,
      giveCampaignCount: 2,
      backCampaignCount: 0,
      totalVerifiedInflowVnd: 120_000_000,
      totalDisbursedVnd: 90_000_000,
      totalExplainedOutVnd: 90_000_000,
      totalUnexplainedOutVnd: 0,
      totalUnexplainedOutCount: 0,
      disbursementsExplainedPercent: 100,
      totalRefundedVnd: 0,
      totalRefundOwedVnd: 0,
      totalSupportersCount: 60,
      totalBackersCount: 0,
      totalContributorsCount: 60,
      publishedImpactReportCount: 1,
      excludedNonVndCampaignCount: 0,
    },
    byType: [],
    byCategory: [
      {
        key: "giao-duc",
        label: "Giáo dục",
        campaignCount: 2,
        liveCampaignCount: 1,
        verifiedInflowVnd: 120_000_000,
        disbursedVnd: 90_000_000,
        explainedOutVnd: 90_000_000,
        unexplainedOutVnd: 0,
        unexplainedOutCount: 0,
        disbursementsExplainedPercent: 100,
        refundedVnd: 0,
        contributorsCount: 60,
        publishedImpactReportCount: 1,
        excludedNonVndCampaignCount: 0,
      },
    ],
    campaigns: [],
    ...overrides,
  }
}

async function renderPage(slug: string, params: Record<string, string | string[] | undefined> = {}) {
  const element = await CategoryHubPage({
    params: Promise.resolve({ slug }),
    searchParams: Promise.resolve(params),
  })
  const html = renderToStaticMarkup(element).replace(/\u00a0/g, " ")
  const doc = parser.parseFromString(html, "text/html")
  return { html, doc }
}

beforeEach(() => {
  state.calls.length = 0
  state.dbAsArgs.length = 0
  state.dbServiceCalled = false
  state.categories = ACTIVE_CATEGORIES
  state.campaigns = []
  state.total = 0
  state.lastDiscoverFilters = null
  state.lastDiscoverLimit = 0
  state.totals = new Map()
  state.totalsRequestedIds = []
  state.freshness = new Map()
  state.freshnessRequestedIds = []
  state.ledger = null
})

afterEach(() => {
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
})

describe("CategoryHubPage (/danh-muc/[slug], DOS/Give#442)", () => {
  it("omits dead route revalidate and generates canonical or safe noindex metadata", async () => {
    expect("revalidate" in pageModule).toBe(false)

    const validMeta = await generateMetadata({ params: Promise.resolve({ slug: "giao-duc" }) })
    expect(validMeta.title).toBe("Giáo dục")
    expect(validMeta.description).toBe("Hỗ trợ học bổng và xây dựng trường học vùng cao minh bạch từng đồng.")
    expect(validMeta.alternates?.canonical).toBe("/danh-muc/giao-duc")
    expect(validMeta.openGraph).toMatchObject({
      type: "website",
      siteName: "Give",
      locale: "vi_VN",
      url: "/danh-muc/giao-duc",
      images: [
        {
          url: "/danh-muc/giao-duc/opengraph-image",
          width: 1200,
          height: 630,
          alt: "Giáo dục · Give",
        },
      ],
    })
    expect(validMeta.twitter).toMatchObject({
      card: "summary_large_image",
      images: ["/danh-muc/giao-duc/opengraph-image"],
    })

    // Unknown/inactive slug returns safe generic metadata without leaking the unknown slug
    const unknownMeta = await generateMetadata({ params: Promise.resolve({ slug: "bi-mat-khong-ton-tai" }) })
    expect(unknownMeta).toStrictEqual({
      title: "Không tìm thấy",
      robots: { index: false, follow: false },
    })
    expect(JSON.stringify(unknownMeta)).not.toContain("bi-mat-khong-ton-tai")

    // Malformed slug does not even query DB
    state.dbAsArgs.length = 0
    const badMeta = await generateMetadata({ params: Promise.resolve({ slug: "../etc/passwd" }) })
    expect(badMeta).toStrictEqual({
      title: "Không tìm thấy",
      robots: { index: false, follow: false },
    })
    expect(state.dbAsArgs).toHaveLength(0)
  })

  it("calls notFound() (404) for unknown, inactive, or malformed slugs", async () => {
    await expect(renderPage("khong-ton-tai")).rejects.toThrow(NotFoundError)
    await expect(renderPage("BAD_SLUG")).rejects.toThrow(NotFoundError)
    await expect(renderPage("__proto__")).rejects.toThrow(NotFoundError)
  })

  it("renders cause KPI strip, campaign cards, BreadcrumbList + CollectionPage JSON-LD, and strictly uses anonymous dbAs()", async () => {
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://give.vn")
    const liveCampaign = makeCampaign({
      cover: { storage_path: "covers/ban-may.jpg", alt: "" },
    })
    const secondCampaign = makeCampaign({
      id: "camp-2",
      slug: "nuoc-sach-vung-cao",
      title: "Nước sạch vùng cao",
      cover: { storage_path: "covers/nuoc-sach.jpg", alt: "" },
    })
    state.campaigns = [liveCampaign, secondCampaign]
    state.total = 2
    state.totals = new Map([["camp-live", makeTotals()]])
    state.ledger = makeLedger()

    const { html, doc } = await renderPage("giao-duc")
    expect(state.dbServiceCalled).toBe(false)
    expect(state.dbAsArgs.every((args) => args.length === 0)).toBe(true)

    expect(doc.querySelector("h1")?.textContent?.trim()).toBe("Giáo dục")
    expect(doc.querySelector('[data-category-kpi="live"]')).toBeTruthy()
    expect(doc.querySelector('[data-category-kpi-metric="verified-inflow"]')?.textContent?.trim()).toBe("120.000.000 ₫")
    expect(doc.querySelector('[data-category-kpi-metric="disbursements-explained"]')?.textContent?.trim()).toBe("100%")
    expect(html).toContain("Xây điểm trường Bản Mây")
    expect(html).toContain("75.000.000 ₫")
    expect(html).toContain("42 người ủng hộ")
    const firstCard = doc.querySelector("#chien-dich-1")
    expect(firstCard?.tagName).toBe("ARTICLE")
    expect(firstCard?.parentElement?.className.split(/\s+/)).toContain("grid")
    expect(firstCard?.className.split(/\s+/)).toContain("scroll-mt-24")
    expect(firstCard?.className.split(/\s+/)).toContain("grid-rows-subgrid")
    const firstCardImg = firstCard?.querySelector("img")
    const secondCardImg = doc.querySelector("#chien-dich-2 img")
    expect(firstCardImg?.getAttribute("fetchpriority")).toBe("high")
    expect(firstCardImg?.getAttribute("loading")).not.toBe("lazy")
    expect(secondCardImg?.getAttribute("loading")).toBe("lazy")
    expect(secondCardImg?.getAttribute("fetchpriority")).toBeNull()

    // BreadcrumbList + CollectionPage/ItemList JSON-LD
    const scripts = doc.querySelectorAll('script[type="application/ld+json"]')
    expect(scripts).toHaveLength(2)
    const parsed = [...scripts].map((s) => JSON.parse(s.textContent ?? ""))
    const breadcrumbs = parsed.find((p) => p["@type"] === "BreadcrumbList")
    expect(breadcrumbs?.itemListElement.map((e: { item: string }) => e.item)).toEqual([
      "https://give.vn/",
      "https://give.vn/danh-muc",
      "https://give.vn/danh-muc/giao-duc",
    ])
    const collection = parsed.find((p) => p["@type"] === "CollectionPage")
    expect(collection?.url).toBe("https://give.vn/danh-muc/giao-duc")
    expect(collection?.mainEntity.itemListElement[0].url).toBe("https://give.vn/chien-dich/xay-truong-ban-may")
  })

  it("hides cause KPI bar cleanly when loadOpenTransparencyLedger returns null and discloses truncation when isTruncated is true", async () => {
    state.ledger = null
    const unavailable = await renderPage("giao-duc")
    expect(unavailable.doc.querySelector("[data-category-kpi]")).toBeNull()
    expect(unavailable.html).not.toContain("0 ₫")

    state.ledger = makeLedger({ isTruncated: true })
    const truncated = await renderPage("giao-duc")
    expect(truncated.doc.querySelector("[data-category-scope-notes]")?.textContent).toContain(
      "5.000 chiến dịch công khai đầu tiên"
    )
  })

  it("strictly masks pre-launch (approved) campaign raised/progress figures and excludes them from totals/freshness queries", async () => {
    const prelaunch = makeCampaign({
      id: "camp-pre",
      slug: "sap-ra-mat",
      title: "Chiến dịch sắp ra mắt",
      status: "approved",
      prelaunch_public: true,
      starts_at: "2027-02-01T00:00:00Z",
      goal_amount: 80_000_000,
    })
    const live = makeCampaign({ id: "camp-live", slug: "dang-chay", title: "Chiến dịch đang chạy" })
    state.campaigns = [prelaunch, live]
    state.total = 2
    state.totals = new Map([
      ["camp-pre", makeTotals({ campaign_id: "camp-pre", paid_amount: 99_999_000, supporters_count: 99 })],
      ["camp-live", makeTotals({ campaign_id: "camp-live", paid_amount: 25_000_000, supporters_count: 10 })],
    ])
    state.freshness = new Map([
      ["camp-pre", "2026-12-08T10:00:00Z"],
      ["camp-live", "2026-12-08T10:00:00Z"],
    ])

    const { html } = await renderPage("giao-duc", { status: "all", sort: "recently_audited" })

    // Pre-launch ID must NEVER be passed to listMoneyTotals or listCampaignStatementFreshness
    expect(state.totalsRequestedIds).toEqual(["camp-live"])
    expect(state.freshnessRequestedIds).toEqual(["camp-live"])
    // Pre-launch raised/supporters must NOT appear anywhere in HTML
    expect(html).not.toContain("99.999.000 ₫")
    expect(html).not.toContain("99 người ủng hộ")
    expect(html).toContain("Sắp ra mắt")
    expect(html).toContain("80.000.000 ₫")
    expect(html).toContain("25.000.000 ₫")
  })

  it("enforces allowlisted filters, bounds pagination to page 20, and ensures 'Tất cả' / 'Xoá tất cả' reset links clear all active filters cleanly", async () => {
    state.campaigns = []
    state.total = 0

    const { doc, html } = await renderPage("giao-duc", {
      type: "give",
      status: "ended",
      sort: "recently_audited",
      page: "99",
    })

    expect(state.lastDiscoverFilters).toStrictEqual({
      type: "give",
      category: "giao-duc",
      q: null,
      status: "ended",
      sort: "recently_audited",
    })
    expect(state.lastDiscoverLimit).toBe(20 * 24)

    // FilterNav "Tất cả" pill clears ALL active filters cleanly back to /danh-muc/giao-duc
    const highlightNav = doc.querySelector('nav[aria-label="Bộ lọc nổi bật"]')
    const resetPill = [...(highlightNav?.querySelectorAll("a") ?? [])].find((a) => a.textContent?.trim() === "Tất cả")
    expect(resetPill?.getAttribute("href")).toBe("/danh-muc/giao-duc")

    // Active filters bar "Xoá tất cả" and empty state "Xoá bộ lọc" both clear cleanly to /danh-muc/giao-duc
    const clearAllLink = [...doc.querySelectorAll("[data-active-filters] a")].find(
      (a) => a.textContent?.trim() === "Xoá tất cả"
    )
    expect(clearAllLink?.getAttribute("href")).toBe("/danh-muc/giao-duc")
    expect(html).toContain("Không có chiến dịch nào khớp bộ lọc")
    const clearFilterBtn = [...doc.querySelectorAll("a")].find((a) => a.textContent?.trim() === "Xoá bộ lọc")
    expect(clearFilterBtn?.getAttribute("href")).toBe("/danh-muc/giao-duc")
  })
})
