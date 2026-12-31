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
  discoverLimits: [] as number[],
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
      state.discoverLimits.push(limit)
      return { campaigns: state.campaigns.slice(0, limit), total: state.total }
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
    ends_at: "2999-01-01T00:00:00Z",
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
  state.discoverLimits = []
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
    expect(validMeta.alternates?.types).toStrictEqual({
      "application/rss+xml": [
        { url: "/danh-muc/giao-duc/feed.xml", title: "Giáo dục · Chiến dịch minh bạch · Give.vn" },
      ],
      "application/feed+json": [
        { url: "/danh-muc/giao-duc/feed.json", title: "Giáo dục · Chiến dịch minh bạch · Give.vn" },
      ],
    })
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
    expect(doc.querySelector("[data-category-filter-bar]")).toBeTruthy()
    expect(doc.querySelector("[data-category-filter-trigger]")).toBeTruthy()
    expect(doc.querySelector('[data-category-kpi="live"]')).toBeTruthy()
    expect(doc.querySelector('[data-category-kpi-metric="verified-inflow"]')?.textContent?.trim()).toBe("120.000.000 ₫")
    expect(doc.querySelector('[data-category-kpi-metric="disbursements-explained"]')?.textContent?.trim()).toBe("100%")

    // Campaign-first ordering (DOS/Give#1075): filter bar -> campaign cards -> condensed benchmark strip
    const filterPos = html.indexOf("data-category-filter-bar")
    const resultsPos = html.indexOf('aria-labelledby="results-heading"')
    const kpiPos = html.indexOf('data-category-kpi="live"')
    expect(filterPos).toBeGreaterThan(-1)
    expect(resultsPos).toBeGreaterThan(filterPos)
    expect(kpiPos).toBeGreaterThan(resultsPos)

    // Technical caveats tucked inside InfoTip with descriptive accessible name
    const kpiSection = doc.querySelector('[data-category-kpi="live"]')!
    const infoTrigger = kpiSection.querySelector('[data-slot="infotip-trigger"]')
    expect(infoTrigger?.getAttribute("aria-label")).toBe("Giải thích nguồn số liệu minh bạch của danh mục Giáo dục")
    const infoPopover = kpiSection.querySelector('[data-slot="infotip-popover"]')
    expect(infoPopover?.textContent).toContain("Nghị định 93/2021")
    expect(infoPopover?.textContent).toContain("tự nạp")
    expect(doc.querySelector(".card .card")).toBeNull()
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

    state.ledger = makeLedger({
      isTruncated: true,
      byCategory: [
        {
          ...makeLedger().byCategory[0],
          excludedNonVndCampaignCount: 2,
        },
      ],
    })
    const truncated = await renderPage("giao-duc")
    const scopeNoteText = truncated.doc.querySelector("[data-category-scope-notes]")?.textContent ?? ""
    expect(scopeNoteText).toContain("5.000 chiến dịch công khai đầu tiên")
    expect(scopeNoteText).toContain("2 chiến dịch dùng đơn vị tiền khác")
    // Scope completeness disclosure stays visibly rendered outside InfoTip popover (and in print)
    expect(truncated.doc.querySelector('[data-slot="infotip-popover"] [data-category-scope-notes]')).toBeNull()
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
    const highlightLabels = [...(highlightNav?.querySelectorAll("a") ?? [])].map((a) => a.textContent?.trim())
    expect(highlightLabels).toEqual(["Tất cả", "Sắp hết hạn", "Sắp đạt mục tiêu", "Mới cập nhật sao kê"])
    const resetPill = [...(highlightNav?.querySelectorAll("a") ?? [])].find((a) => a.textContent?.trim() === "Tất cả")
    expect(resetPill?.getAttribute("href")).toBe("/danh-muc/giao-duc")

    // Mobile CategoryFilterSheet trigger shows active filter count badge (type + status + sort = 3)
    const sheetTrigger = doc.querySelector("[data-category-filter-trigger]")
    expect(sheetTrigger?.className).toContain("min-h-11")
    expect(sheetTrigger?.className).toContain("border-primary")
    expect(doc.querySelector("[data-category-filter-count]")?.textContent?.trim()).toBe("(3)")

    // Active filters bar "Xoá tất cả" and empty state "Xoá bộ lọc" both clear cleanly to /danh-muc/giao-duc
    const activeFiltersBar = doc.querySelector("[data-active-filters]")
    expect(activeFiltersBar?.className).toContain("gap-x-2")
    expect(activeFiltersBar?.className).toContain("gap-y-4")
    const clearAllLink = [...doc.querySelectorAll("[data-active-filters] a")].find(
      (a) => a.textContent?.trim() === "Xoá tất cả"
    )
    expect(clearAllLink?.getAttribute("href")).toBe("/danh-muc/giao-duc")
    expect(html).toContain("Không có chiến dịch nào khớp bộ lọc")
    const clearFilterBtn = [...doc.querySelectorAll("a")].find((a) => a.textContent?.trim() === "Xoá bộ lọc")
    expect(clearFilterBtn?.getAttribute("href")).toBe("/danh-muc/giao-duc")
  })

  describe("expired campaigns still marked live (DOS/Give#840)", () => {
    const EXPIRED = "2026-01-01T00:00:00Z"
    const numbered = (n: number, overrides: Partial<ListedCampaign> = {}) =>
      makeCampaign({ id: `camp-${n}`, slug: `chien-dich-so-${n}`, title: `Chiến dịch số ${n}`, ...overrides })

    it("drops them from 'Đang gây quỹ' cards, count, totals query and JSON-LD", async () => {
      vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://give.vn")
      state.campaigns = [numbered(1, { ends_at: EXPIRED }), numbered(2), numbered(3, { ends_at: null })]
      state.total = 3

      const { html, doc } = await renderPage("giao-duc")

      expect(doc.querySelectorAll("article")).toHaveLength(2)
      expect(html).not.toContain("chien-dich-so-1")
      expect(html).toContain("Đang xem 2 trên 2 chiến dịch")
      expect(state.totalsRequestedIds).toEqual(["camp-2", "camp-3"])
      expect(state.discoverLimits).toEqual([24])
    })

    it("tops the page up once so it stays full and keeps 'Xem thêm' accurate", async () => {
      state.campaigns = Array.from({ length: 30 }, (_, i) => numbered(i + 1, i < 2 ? { ends_at: EXPIRED } : {}))
      state.total = 30

      const { html, doc } = await renderPage("giao-duc")

      expect(state.discoverLimits).toEqual([24, 26])
      expect(doc.querySelectorAll("article")).toHaveLength(24)
      expect(html).toContain("Đang xem 24 trên 28 chiến dịch")
      const more = [...doc.querySelectorAll("a")].find((a) => a.textContent?.trim() === "Xem thêm")
      expect(more?.getAttribute("href")).toBe("/danh-muc/giao-duc?page=2#chien-dich-25")
    })

    it("shows the empty state when every live row has expired, and keeps the rows under 'Tất cả'", async () => {
      state.campaigns = [numbered(1, { ends_at: EXPIRED })]
      state.total = 1

      const live = await renderPage("giao-duc")
      expect(live.doc.querySelectorAll("article")).toHaveLength(0)
      expect(live.html).toContain("Chưa có chiến dịch nào đang gây quỹ")

      const all = await renderPage("giao-duc", { status: "all" })
      expect(all.doc.querySelectorAll("article")).toHaveLength(1)
      expect(all.html).toContain("Đã hết hạn")
    })
  })

  it("gives the breadcrumb links 44px touch targets on phones (DOS/Give#840)", async () => {
    const { doc } = await renderPage("giao-duc")
    const links = [...doc.querySelectorAll('nav[aria-label="Đường dẫn"] a')]
    expect(links.map((a) => a.getAttribute("href"))).toEqual(["/", "/danh-muc"])
    for (const link of links) {
      expect(link.className.split(/\s+/)).toEqual(expect.arrayContaining(["inline-flex", "max-sm:min-h-11"]))
    }
  })

  it("omits 'Loại chiến dịch' filter and ignores ?type= for single-type categories while counting status/sort filters", async () => {
    const { doc } = await renderPage("y-te", { type: "back", status: "ended" })

    expect(state.lastDiscoverFilters?.type).toBeNull()
    expect(doc.querySelector('nav[aria-label="Loại chiến dịch"]')).toBeNull()
    expect(doc.querySelector("[data-category-filter-trigger]")).toBeTruthy()
    expect(doc.querySelector("[data-category-filter-count]")?.textContent?.trim()).toBe("(1)")
  })

  it("resets live-only sorts when switching status away from 'live' in status menu links", async () => {
    const { doc } = await renderPage("giao-duc", { sort: "ending_soon" })
    const statusNav = doc.querySelector('nav[aria-label="Trạng thái"]')
    const endedLink = [...(statusNav?.querySelectorAll("a") ?? [])].find((a) => a.textContent?.trim() === "Đã kết thúc")
    expect(endedLink?.getAttribute("href")).toBe("/danh-muc/giao-duc?status=ended")
  })

  it("mounts the collapsible CategoryEmbedDisclosure kit outside .card even when ledger is unavailable (Give v114D, DOS/Give#1538)", async () => {
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://give.vn")
    state.ledger = null

    const { doc } = await renderPage("giao-duc")
    const kit = doc.querySelector("[data-category-embed-kit]")
    expect(kit).not.toBeNull()
    expect(kit?.className).toContain("print:hidden")
    expect(doc.querySelector(".card [data-category-embed-disclosure]")).toBeNull()

    const details = doc.querySelector("details[data-category-embed-disclosure]")
    expect(details).not.toBeNull()
    expect(details?.querySelector("summary")?.textContent).toContain("Nhúng thẻ danh mục Giáo dục lên website / blog")

    const codeArea = doc.querySelector("textarea[data-category-embed-code]")
    expect(codeArea?.textContent).toContain('src="https://give.vn/embed/danh-muc/giao-duc"')
  })

  it("mounts the collapsible CategoryShareKit outside .card for both live and unavailable benchmarks without fabricating 0 VND (Give v117E, DOS/Give#1571)", async () => {
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://give.vn")
    state.ledger = null

    const unavailable = await renderPage("giao-duc")
    const shareSection = unavailable.doc.querySelector("[data-category-share-section]")
    expect(shareSection).not.toBeNull()
    expect(shareSection?.className).toContain("print:hidden")
    expect(unavailable.doc.querySelector(".card [data-category-share-kit]")).toBeNull()
    const unavailableDetails = unavailable.doc.querySelector("details[data-category-share-kit]")
    expect(unavailableDetails).not.toBeNull()
    expect(unavailableDetails?.hasAttribute("open")).toBe(false)
    const unavailableCaption = unavailable.doc.querySelector("textarea[data-category-share-caption]")?.textContent ?? ""
    expect(unavailableCaption).toContain("https://give.vn/danh-muc/giao-duc")
    expect(unavailableCaption).not.toContain("0 ₫")
    expect(unavailableCaption).not.toMatch(/giải trình[^\n]*0%/i)
    expect(unavailableCaption).toContain("0% phí nền tảng")

    state.ledger = makeLedger({
      isTruncated: true,
      byCategory: [
        {
          ...makeLedger().byCategory[0],
          excludedNonVndCampaignCount: 2,
        },
      ],
    })
    const live = await renderPage("giao-duc")
    const liveCaption = live.doc.querySelector("textarea[data-category-share-caption]")?.textContent ?? ""
    expect(liveCaption).toContain("120.000.000 ₫")
    expect(liveCaption).toContain("100%")
    expect(liveCaption).toContain("5.000 chiến dịch công khai đầu tiên")
    expect(liveCaption).toContain("2 chiến dịch dùng đơn vị ngoài VND")
    const liveCaveats = live.doc.querySelector("[data-category-share-caveats]")?.textContent ?? ""
    expect(liveCaveats).toContain("5.000 chiến dịch công khai đầu tiên")
    expect(liveCaveats).toContain("2 chiến dịch dùng đơn vị ngoài VND")
    expect(live.html).not.toContain("\u2014")
  })

  it("renders quiet RSS and JSON Feed links outside .card with 44px touch targets and print:hidden (Give v122B, DOS/Give#1626)", async () => {
    const { doc } = await renderPage("giao-duc")
    const container = doc.querySelector("[data-category-feed-links]")
    expect(container).not.toBeNull()
    expect(container?.className).toContain("print:hidden")
    expect(doc.querySelector(".card [data-category-feed-links]")).toBeNull()

    const rssLink = container?.querySelector('a[data-category-feed-link="rss"]')
    const jsonLink = container?.querySelector('a[data-category-feed-link="json"]')
    expect(rssLink?.getAttribute("href")).toBe("/danh-muc/giao-duc/feed.xml")
    expect(rssLink?.getAttribute("rel")).toBe("alternate")
    expect(rssLink?.getAttribute("type")).toBe("application/rss+xml")
    expect(rssLink?.getAttribute("aria-label")).toBe("Nguồn tin RSS danh mục Giáo dục")
    expect(rssLink?.hasAttribute("data-no-prefetch")).toBe(true)
    expect(rssLink?.className).toContain("min-h-11")
    expect(jsonLink?.getAttribute("href")).toBe("/danh-muc/giao-duc/feed.json")
    expect(jsonLink?.getAttribute("rel")).toBe("alternate")
    expect(jsonLink?.getAttribute("type")).toBe("application/feed+json")
    expect(jsonLink?.getAttribute("aria-label")).toBe("Dữ liệu JSON Feed danh mục Giáo dục")
    expect(jsonLink?.hasAttribute("data-no-prefetch")).toBe(true)
    expect(jsonLink?.className).toContain("min-h-11")
  })
})
