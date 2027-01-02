// @vitest-environment happy-dom
/**
 * Covers the `/chien-dich` discovery RSC, active-status filtering, consolidated
 * single-row desktop filter bar, and mobile `ExploreFilterSheet` Bottom-Sheet
 * dialog (DESIGN.md v2 Sections 6 & 8, DOS/Give#209 & #760).
 */
import { Window } from "happy-dom"
import { act, createElement } from "react"
import { createRoot } from "react-dom/client"
import { renderToStaticMarkup } from "react-dom/server"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import {
  DEFAULT_DISCOVERY,
  DISCOVERY_MAX_PAGE,
  DISCOVERY_PAGE_SIZE,
  discoveryHref,
  type CampaignStatus,
  type CampaignType,
  type Category,
} from "@/lib/campaigns"
import { fakeDb, op, type Call, type Handler } from "@/test/fake-db"
import { installRadixDomPolyfills } from "@/test-utils/radix-dom"

import { filterActiveLiveCampaigns, filterExploreSampleCampaigns, isEndedSampleCampaign } from "./explore-filters"
import { ExploreFilterSheet } from "./ExploreFilterSheet"

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined
}

vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: { href: string; children: unknown }) =>
    createElement("a", { href, ...rest }, children as never),
}))

const CATEGORIES: Category[] = [
  {
    id: "cat-give",
    slug: "y-te",
    name: "Y tế",
    description: null,
    icon: null,
    color: null,
    applies_to: "give",
    sort_order: 1,
  },
  {
    id: "cat-back",
    slug: "cong-nghe",
    name: "Công nghệ",
    description: null,
    icon: null,
    color: null,
    applies_to: "back",
    sort_order: 2,
  },
  {
    id: "cat-both",
    slug: "cong-dong",
    name: "Cộng đồng",
    description: null,
    icon: null,
    color: null,
    applies_to: "both",
    sort_order: 3,
  },
]

const state = vi.hoisted(() => ({
  handler: (() => undefined) as Handler,
  calls: [] as Call[],
  serviceHandler: (() => undefined) as Handler,
  serviceCalls: [] as Call[],
}))

vi.mock("@/lib/supabase", () => ({
  dbAs: () => fakeDb((call) => state.handler(call), state.calls),
  dbService: () => fakeDb((call) => state.serviceHandler(call), state.serviceCalls),
}))

vi.mock("@/lib/campaigns", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/campaigns")>()
  return {
    ...actual,
    loadCachedPublicCategories: async () => {
      await Promise.resolve()
      return actual.listCategories(fakeDb((call) => state.handler(call), state.calls) as never)
    },
  }
})

import { CampaignsContent } from "./CampaignsContent"
const { default: CampaignsPage, metadata } = await import("./page")

function campaignRow(n: number, type: CampaignType = "give", status: CampaignStatus = "live") {
  return {
    id: `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`,
    slug: `chien-dich-${n}`,
    type,
    title: `Chiến dịch số ${n}`,
    goal_amount: 100_000_000,
    ends_at: "2999-01-01T00:00:00.000Z",
    status,
    display_options: { progress_bar: true, backers_count: true, time_remaining: true },
    cover: null,
  }
}

function totalsRow(id: string, type: CampaignType = "give") {
  return {
    id,
    type,
    asset: "VND",
    goal_amount: 100_000_000,
    pledged_amount: 40_000_000,
    paid_amount: 50_000_000,
    disbursable_amount: 50_000_000,
    disbursed_amount: 0,
    refunded_amount: 0,
    unexplained_out_amount: 0,
    unexplained_out_count: 0,
    supporters_count: 12,
    other_in_amount: 0,
    refund_owed_amount: 0,
    backers_count: 7,
    payments_stopped_at: null,
    payments_stopped_note: null,
    own_transfer_amount: 0,
  }
}

function setupDiscovery({
  shown = 2,
  total = 5,
  freshness = {},
}: {
  shown?: number
  total?: number
  freshness?: Record<string, string>
} = {}) {
  const rows = Array.from({ length: shown }, (_, i) => campaignRow(i + 1))
  state.handler = (call) => {
    if (call.target === "categories") return { data: CATEGORIES }
    if (call.target === "rpc:discover_campaigns") {
      return { data: rows.map((r) => ({ campaign_id: r.id, total_count: total })) }
    }
    if (call.target === "campaigns") return { data: rows }
    if (call.target === "rpc:public_campaign_organizers") {
      return {
        data: rows.map((r) => ({
          campaign_id: r.id,
          display_name: "Quỹ Mùa Xuân",
          kind: "organization",
          verification_status: "verified",
        })),
      }
    }
    if (call.target === "rpc:public_campaign_statement_freshness") {
      return {
        data: rows
          .filter((r) => Boolean(freshness[r.id]))
          .map((r) => ({ campaign_id: r.id, last_statement_at: freshness[r.id] })),
      }
    }
    if (call.target === "public_campaigns") return { data: rows.map((r) => totalsRow(r.id, r.type)) }
    return undefined
  }
}

const parser = new new Window().DOMParser()

async function renderDiscovery(params: Record<string, string | string[] | undefined> = {}) {
  const element = await CampaignsContent({ searchParams: Promise.resolve(params) })
  const html = renderToStaticMarkup(element).replace(/\u00a0/g, " ")
  const doc = parser.parseFromString(html, "text/html")
  return { html, doc }
}

function navLinks(doc: ReturnType<typeof parser.parseFromString>, label: string) {
  const nav = doc.querySelector(`nav[aria-label="${label}"]`)
  expect(nav, `missing nav[aria-label="${label}"]`).toBeTruthy()
  return Array.from(nav!.querySelectorAll("a")).map((a) => ({
    label: a.textContent.trim(),
    href: a.getAttribute("href"),
    current: a.getAttribute("aria-current") === "page",
  }))
}

beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  state.calls.length = 0
  state.serviceCalls.length = 0
  state.serviceHandler = () => undefined
  setupDiscovery()
})

afterEach(() => {
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
})

describe("CampaignsPage (/chien-dich, DOS/Give#209 & #760)", () => {
  it("exports discovery canonical, description, and complete OpenGraph metadata (DOS/Give#232)", () => {
    expect(metadata).toEqual({
      title: "Khám phá chiến dịch",
      description: "Khám phá các chiến dịch từ thiện và dự án sáng tạo minh bạch từng đồng trên Give.",
      alternates: {
        canonical: "/chien-dich",
        types: {
          "application/rss+xml": [
            {
              url: "/chien-dich/feed.xml",
              title: "Chiến dịch thiện nguyện & gây quỹ minh bạch · Give.vn",
            },
          ],
          "application/feed+json": [
            {
              url: "/chien-dich/feed.json",
              title: "Chiến dịch thiện nguyện & gây quỹ minh bạch · Give.vn",
            },
          ],
        },
      },
      openGraph: {
        type: "website",
        siteName: "Give",
        locale: "vi_VN",
        title: "Khám phá chiến dịch",
        description: "Khám phá các chiến dịch từ thiện và dự án sáng tạo minh bạch từng đồng trên Give.",
        url: "/chien-dich",
        images: [
          {
            url: "/chien-dich/opengraph-image",
            width: 1200,
            height: 630,
            alt: "Khám phá chiến dịch · Give",
          },
        ],
      },
      twitter: {
        card: "summary_large_image",
        title: "Khám phá chiến dịch",
        description: "Khám phá các chiến dịch từ thiện và dự án sáng tạo minh bạch từng đồng trên Give.",
        images: ["/chien-dich/opengraph-image"],
      },
    })
  })

  describe("consolidated single-row filter bar and categoriesFor narrowing", () => {
    it("renders one consolidated filter bar without redundant quick-sort pills, preserves keep filters, and highlights active triggers", async () => {
      const { doc } = await renderDiscovery({
        type: "give",
        category: "y-te",
        q: "trường học",
        status: "ended",
        sort: "ending",
        page: "3",
      })

      const discoverCall = state.calls.find((c) => c.target === "rpc:discover_campaigns")
      expect(op(discoverCall, "args")?.[0]).toEqual({
        p_type: "give",
        p_category_id: "cat-give",
        p_search: "trường học",
        p_status: "ended",
        p_sort: "ending",
        p_limit: 3 * DISCOVERY_PAGE_SIZE,
      })

      // Single consolidated filter bar: zero duplicate second-row "Bộ lọc nổi bật" pills, zero duplicate inline search box.
      expect(doc.querySelector("[data-explore-filter-bar]")).toBeTruthy()
      expect(doc.querySelector('nav[aria-label="Bộ lọc nổi bật"]')).toBeNull()
      expect(doc.querySelectorAll('nav[aria-label="Loại chiến dịch"]')).toHaveLength(1)

      // Mobile "Bộ lọc" trigger highlights active secondary filter count (category + q + status + sort = 4).
      const mobileFilterTrigger = doc.querySelector("[data-explore-filter-trigger]")
      expect(mobileFilterTrigger).toBeTruthy()
      expect(mobileFilterTrigger?.textContent.replace(/\s+/g, " ").trim()).toBe("Bộ lọc(4)")
      expect(mobileFilterTrigger?.className).toContain("border-primary")
      expect(mobileFilterTrigger?.className).toContain("bg-primary-soft")

      // Desktop dropdown triggers highlight non-default selections with semantic primary tokens.
      const summaries = Array.from(doc.querySelectorAll("[data-explore-filter-bar] details > summary"))
      expect(summaries).toHaveLength(3)
      for (const summary of summaries) {
        expect(summary.className).toContain("border-primary")
        expect(summary.className).toContain("bg-primary-soft")
        expect(summary.className).toContain("text-primary")
      }

      const keep = {
        type: "give" as const,
        category: "y-te",
        q: "trường học",
        status: "ended" as const,
        sort: "ending" as const,
      }

      // Type segmented control clears category and resets page to 1 while keeping q, status and sort.
      expect(navLinks(doc, "Loại chiến dịch")).toEqual([
        { label: "Tất cả", href: discoveryHref({ ...keep, type: null, category: null }), current: false },
        { label: "Từ thiện", href: discoveryHref({ ...keep, type: "give", category: null }), current: true },
        { label: "Dự án sáng tạo", href: discoveryHref({ ...keep, type: "back", category: null }), current: false },
      ])

      // Category menu narrows via categoriesFor("give") (excludes back-only "Công nghệ") and resets page to 1.
      expect(navLinks(doc, "Danh mục")).toEqual([
        { label: "Mọi danh mục", href: discoveryHref({ ...keep, category: null }), current: false },
        { label: "Y tế", href: discoveryHref({ ...keep, category: "y-te" }), current: true },
        { label: "Cộng đồng", href: discoveryHref({ ...keep, category: "cong-dong" }), current: false },
      ])

      // Status menu preserves keep and resets page to 1 (default "live" omitted from query string).
      expect(navLinks(doc, "Trạng thái")).toEqual([
        { label: "Đang gây quỹ", href: discoveryHref({ ...keep, status: "live" }), current: false },
        { label: "Sắp ra mắt", href: discoveryHref({ ...keep, status: "prelaunch" }), current: false },
        { label: "Đã kết thúc", href: discoveryHref({ ...keep, status: "ended" }), current: true },
        { label: "Tất cả", href: discoveryHref({ ...keep, status: "all" }), current: false },
      ])

      // Sort menu preserves keep and resets page to 1 (default "featured" omitted from query string).
      expect(navLinks(doc, "Sắp xếp")).toEqual([
        { label: "Nổi bật", href: discoveryHref({ ...keep, sort: "featured" }), current: false },
        { label: "Mới nhất", href: discoveryHref({ ...keep, sort: "newest" }), current: false },
        { label: "Sắp kết thúc", href: discoveryHref({ ...keep, sort: "ending" }), current: true },
        { label: "Gần đạt mục tiêu", href: discoveryHref({ ...keep, sort: "near_goal" }), current: false },
        { label: "Sắp hết hạn", href: discoveryHref({ ...keep, sort: "ending_soon" }), current: false },
        { label: "Sắp đạt mục tiêu", href: discoveryHref({ ...keep, sort: "almost_funded" }), current: false },
        { label: "Mới cập nhật sao kê", href: discoveryHref({ ...keep, sort: "recently_audited" }), current: false },
      ])
    })

    it("narrows category options for back campaigns and keeps idle dropdown triggers neutral when at default", async () => {
      const back = await renderDiscovery({ type: "back" })
      expect(navLinks(back.doc, "Danh mục").map((item) => item.label)).toEqual([
        "Mọi danh mục",
        "Công nghệ",
        "Cộng đồng",
      ])

      const all = await renderDiscovery({})
      expect(navLinks(all.doc, "Danh mục").map((item) => item.label)).toEqual([
        "Mọi danh mục",
        "Y tế",
        "Công nghệ",
        "Cộng đồng",
      ])
      const idleTrigger = all.doc.querySelector("[data-explore-filter-trigger]")
      expect(idleTrigger?.textContent.trim()).toBe("Bộ lọc")
      expect(idleTrigger?.className).not.toContain("bg-primary-soft")
    })

    it("falls back to 'Mọi danh mục' on unknown or cross-type category slugs without ghost filter strips or unchecked menus (DOS/Give#240)", async () => {
      state.calls.length = 0
      const unknown = await renderDiscovery({ category: "foo" })
      const unknownCall = state.calls.find((c) => c.target === "rpc:discover_campaigns")
      expect(op(unknownCall, "args")?.[0]).toMatchObject({ p_type: null, p_category_id: null })
      expect(unknown.html).not.toContain("Đang lọc:")
      expect(unknown.html).not.toContain("Xoá tất cả")
      expect(navLinks(unknown.doc, "Danh mục")).toEqual([
        { label: "Mọi danh mục", href: "/chien-dich", current: true },
        { label: "Y tế", href: "/chien-dich?category=y-te", current: false },
        { label: "Công nghệ", href: "/chien-dich?category=cong-nghe", current: false },
        { label: "Cộng đồng", href: "/chien-dich?category=cong-dong", current: false },
      ])

      const unknownWithQ = await renderDiscovery({ category: "foo", q: "trường" })
      expect(unknownWithQ.html).toContain("Đang lọc:")
      expect(unknownWithQ.doc.querySelector('a[aria-label^="Bỏ lọc danh mục"]')).toBeNull()
      expect(unknownWithQ.doc.querySelector('a[aria-label="Bỏ tìm “trường”"]')?.getAttribute("href")).toBe(
        "/chien-dich"
      )

      state.calls.length = 0
      const crossType = await renderDiscovery({ type: "give", category: "cong-nghe" })
      const crossCall = state.calls.find((c) => c.target === "rpc:discover_campaigns")
      expect(op(crossCall, "args")?.[0]).toMatchObject({ p_type: "give", p_category_id: null })
      expect(crossType.html).not.toContain("Công nghệ")
      expect(crossType.html).not.toContain("Đang lọc:")
      expect(navLinks(crossType.doc, "Danh mục")).toEqual([
        { label: "Mọi danh mục", href: "/chien-dich?type=give", current: true },
        { label: "Y tế", href: "/chien-dich?type=give&category=y-te", current: false },
        { label: "Cộng đồng", href: "/chien-dich?type=give&category=cong-dong", current: false },
      ])
      expect(navLinks(crossType.doc, "Trạng thái")[1]).toEqual({
        label: "Sắp ra mắt",
        href: "/chien-dich?type=give&status=prelaunch",
        current: false,
      })
      expect(navLinks(crossType.doc, "Trạng thái")[2]).toEqual({
        label: "Đã kết thúc",
        href: "/chien-dich?type=give&status=ended",
        current: false,
      })
    })
  })

  describe("ExploreFilterSheet mobile Bottom-Sheet dialog (DOS/Give#760)", () => {
    it("opens via 'Bộ lọc' trigger as a Dialog Bottom Sheet with search, status, sort, and reset", async () => {
      const restorePolyfills = installRadixDomPolyfills()
      const host = document.createElement("div")
      document.body.append(host)
      const root = createRoot(host)
      const preventNav = (event: MouseEvent) => {
        if ((event.target as Element | null)?.closest("a")) event.preventDefault()
      }
      document.addEventListener("click", preventNav)

      try {
        act(() => {
          root.render(
            createElement(ExploreFilterSheet, {
              filters: {
                ...DEFAULT_DISCOVERY,
                type: "give",
                category: "y-te",
                q: "trường học",
                status: "ended",
                sort: "ending",
              },
              categories: CATEGORIES.filter((c) => c.applies_to !== "back"),
              activeCategoryName: "Y tế",
              statusLabel: "Đã kết thúc",
              sortLabel: "Sắp kết thúc",
              countText: "1 dự án",
            })
          )
        })

        const trigger = host.querySelector<HTMLButtonElement>("[data-explore-filter-trigger]")!
        expect(trigger).not.toBeNull()
        expect(document.body.querySelector('[role="dialog"]')).toBeNull()

        act(() => {
          trigger.click()
        })

        const dialog = document.body.querySelector<HTMLElement>('[role="dialog"]')!
        expect(dialog).not.toBeNull()
        expect(dialog.textContent).toContain("Bộ lọc & sắp xếp")
        expect(dialog.textContent).toContain("Danh mục: Y tế")

        const hiddenInputs = Array.from(dialog.querySelectorAll('form[role="search"] input[type="hidden"]')).map(
          (input) => [input.getAttribute("name"), input.getAttribute("value")]
        )
        expect(hiddenInputs).toEqual([
          ["type", "give"],
          ["category", "y-te"],
          ["status", "ended"],
          ["sort", "ending"],
        ])
        const searchInput = dialog.querySelector<HTMLInputElement>('form[role="search"] input#q')
        expect(searchInput?.getAttribute("minlength")).toBe("2")
        expect(searchInput?.getAttribute("maxlength")).toBe("80")
        expect(searchInput?.value).toBe("trường học")

        const resetLink = Array.from(dialog.querySelectorAll("a")).find(
          (a) => a.textContent?.trim() === "Đặt lại bộ lọc"
        )
        expect(resetLink?.getAttribute("href")).toBe("/chien-dich?type=give")

        // Clicking a filter option closes the Bottom Sheet cleanly.
        act(() => {
          resetLink!.click()
        })
        await act(async () => {
          await new Promise((resolve) => setTimeout(resolve, 0))
        })
        expect(document.body.querySelector('[role="dialog"]')).toBeNull()
      } finally {
        document.removeEventListener("click", preventNav)
        act(() => root.unmount())
        host.remove()
        restorePolyfills()
      }
    })
  })

  describe("active filter chips ('Đang lọc:' and 'Xoá tất cả')", () => {
    it("omits 'Đang lọc:' and 'Xoá tất cả' when neither category nor q is active, even with non-default type/status/sort/page", async () => {
      const { html } = await renderDiscovery({
        type: "back",
        status: "ended",
        sort: "newest",
        page: "2",
      })

      expect(html).not.toContain("Đang lọc:")
      expect(html).not.toContain("Xoá tất cả")
    })

    it("renders 'Đang lọc:' and 'Xoá tất cả' when category alone, q alone, or both are active", async () => {
      const catOnly = await renderDiscovery({
        type: "give",
        category: "y-te",
        sort: "newest",
        page: "2",
      })
      expect(catOnly.html).toContain("Đang lọc:")
      expect(catOnly.doc.querySelector('a[aria-label="Bỏ lọc danh mục Y tế"]')?.getAttribute("href")).toBe(
        "/chien-dich?type=give&sort=newest"
      )
      expect(catOnly.doc.querySelector('a[aria-label^="Bỏ tìm"]')).toBeNull()
      const catClearAll = Array.from(catOnly.doc.querySelectorAll("a")).find(
        (a) => a.textContent.trim() === "Xoá tất cả"
      )
      expect(catClearAll?.getAttribute("href")).toBe("/chien-dich?type=give&sort=newest")

      const qOnly = await renderDiscovery({
        q: "bữa trưa",
        status: "all",
        page: "2",
      })
      expect(qOnly.html).toContain("Đang lọc:")
      expect(qOnly.doc.querySelector('a[aria-label="Bỏ tìm “bữa trưa”"]')?.getAttribute("href")).toBe(
        "/chien-dich?status=all"
      )
      expect(qOnly.doc.querySelector('a[aria-label^="Bỏ lọc danh mục"]')).toBeNull()
      const qClearAll = Array.from(qOnly.doc.querySelectorAll("a")).find((a) => a.textContent.trim() === "Xoá tất cả")
      expect(qClearAll?.getAttribute("href")).toBe("/chien-dich?status=all")

      const both = await renderDiscovery({
        type: "give",
        category: "y-te",
        q: "bữa trưa",
        status: "ended",
        sort: "ending",
        page: "2",
      })
      expect(both.doc.querySelector('a[aria-label="Bỏ lọc danh mục Y tế"]')?.getAttribute("href")).toBe(
        discoveryHref({ type: "give", q: "bữa trưa", status: "ended", sort: "ending" })
      )
      expect(both.doc.querySelector('a[aria-label="Bỏ tìm “bữa trưa”"]')?.getAttribute("href")).toBe(
        discoveryHref({ type: "give", category: "y-te", status: "ended", sort: "ending" })
      )
      const bothClearAll = Array.from(both.doc.querySelectorAll("a")).find((a) => a.textContent.trim() === "Xoá tất cả")
      expect(bothClearAll?.getAttribute("href")).toBe(discoveryHref({ type: "give", status: "ended", sort: "ending" }))
    })
  })

  describe("pagination, active-status filtering, and EmptyState", () => {
    it("renders 'Đang xem X trên Y chiến dịch' and 'Xem thêm' pointing to #chien-dich-<shown+1> while shown < total && page < DISCOVERY_MAX_PAGE", async () => {
      setupDiscovery({ shown: 3, total: 128 })
      const { html, doc } = await renderDiscovery({
        type: "give",
        q: "trường",
        status: "all",
        sort: "newest",
        page: "2",
      })

      const firstCard = doc.querySelector("#chien-dich-1")
      const thirdCard = doc.querySelector("#chien-dich-3")
      expect(firstCard?.tagName).toBe("ARTICLE")
      expect(firstCard?.parentElement?.className.split(/\s+/)).toContain("grid")
      expect(firstCard?.className.split(/\s+/)).toContain("scroll-mt-24")
      expect(firstCard?.className.split(/\s+/)).toContain("grid-rows-subgrid")
      expect(thirdCard?.tagName).toBe("ARTICLE")
      expect(html).toContain("Đang xem 3 trên 128 chiến dịch")

      const loadMore = Array.from(doc.querySelectorAll("a")).find((a) => a.textContent.trim() === "Xem thêm")
      expect(loadMore?.getAttribute("href")).toBe(
        discoveryHref({ type: "give", q: "trường", status: "all", sort: "newest", page: 3 }, "chien-dich-4")
      )
      expect(html).not.toContain("Chọn thêm bộ lọc để xem các chiến dịch còn lại.")
      expect(html).not.toContain("Không có chiến dịch nào khớp bộ lọc")
    })

    it("omits both 'Xem thêm' and the max-page hint when all matching campaigns are already shown", async () => {
      setupDiscovery({ shown: 2, total: 2 })
      const { html, doc } = await renderDiscovery({})

      expect(html).toContain("Đang xem 2 trên 2 chiến dịch")
      expect(Array.from(doc.querySelectorAll("a")).find((a) => a.textContent.trim() === "Xem thêm")).toBeUndefined()
      expect(html).not.toContain("Chọn thêm bộ lọc để xem các chiến dịch còn lại.")
    })

    it("shows 'Chọn thêm bộ lọc để xem các chiến dịch còn lại.' without 'Xem thêm' at DISCOVERY_MAX_PAGE when more rows exist", async () => {
      setupDiscovery({ shown: 2, total: 500 })
      const { html, doc } = await renderDiscovery({ page: String(DISCOVERY_MAX_PAGE) })

      expect(html).toContain("Đang xem 2 trên 500 chiến dịch")
      expect(Array.from(doc.querySelectorAll("a")).find((a) => a.textContent.trim() === "Xem thêm")).toBeUndefined()
      expect(html).toContain("Chọn thêm bộ lọc để xem các chiến dịch còn lại.")

      setupDiscovery({ shown: 2, total: 2 })
      const exact = await renderDiscovery({ page: String(DISCOVERY_MAX_PAGE) })
      expect(exact.html).not.toContain("Chọn thêm bộ lọc để xem các chiến dịch còn lại.")
    })

    it("excludes ended sample campaigns under default 'Đang gây quỹ', and includes them only under 'Đã kết thúc' or 'Tất cả' while preserving '(Dự án mẫu)' (DOS/Give#760)", async () => {
      setupDiscovery({ shown: 0, total: 0 })

      // Default "Đang gây quỹ" (status: "live"): strictly 5 active sample projects, excluding ended anh-sang-hoc-duong.
      for (const params of [{}, { sort: "newest" }, { category: "khong-ton-tai" }]) {
        const { html, doc } = await renderDiscovery(params)
        expect(doc.querySelector("[data-discovery-sample-showcase]")).toBeTruthy()
        expect(doc.querySelector("[data-discovery-sample-notice]")).toBeNull()
        expect(html).not.toContain("Mẫu minh họa")
        expect(html).not.toContain("Dữ liệu mẫu minh họa")
        const sampleGrid = doc.querySelector("[data-discovery-sample-grid]")
        const sampleCards = Array.from(doc.querySelectorAll("[data-sample-card]"))
        expect(sampleCards).toHaveLength(5)
        const slugs = sampleCards.map((c) => c.getAttribute("data-sample-card"))
        expect(slugs).not.toContain("anh-sang-hoc-duong")
        expect(slugs).toEqual([
          "nuoc-sach-ban-may",
          "bua-com-vung-cao",
          "nhip-cau-dan-sinh",
          "ky-su-dai-viet",
          "lang-gom-cham",
        ])
        expect(sampleCards.every((c) => c.parentElement === sampleGrid)).toBe(true)
        expect(sampleCards.every((c) => c.className.split(/\s+/).includes("grid-rows-subgrid"))).toBe(true)
        expect(sampleCards.every((c) => c.querySelector('a[href^="/trai-nghiem/"]') !== null)).toBe(true)
        expect(sampleCards.every((c) => c.querySelector("h3 a")?.textContent.trim().endsWith("(Dự án mẫu)"))).toBe(true)
        sampleCards.forEach((card, index) => {
          const slug = card.getAttribute("data-sample-card")!
          const img = card.querySelector(`[data-sample-cover="${slug}"] img`)
          expect(img).toBeTruthy()
          expect(decodeURIComponent(img!.getAttribute("src") ?? "")).toContain(`/images/demo/${slug}.jpg`)
          if (index === 0) {
            expect(img!.getAttribute("fetchpriority")).toBe("high")
            expect(img!.getAttribute("loading")).not.toBe("lazy")
          } else {
            expect(img!.getAttribute("loading")).toBe("lazy")
            expect(img!.getAttribute("fetchpriority")).toBeNull()
          }
        })
        expect(html).toContain("5 dự án")
        expect(html).not.toContain("Không có chiến dịch nào khớp bộ lọc")
      }

      // Type filter under default "Đang gây quỹ": 3 active give projects (excluding ended anh-sang-hoc-duong) and 2 active back projects.
      const giveLive = await renderDiscovery({ type: "give" })
      const giveLiveSlugs = Array.from(giveLive.doc.querySelectorAll("[data-sample-card]")).map((c) =>
        c.getAttribute("data-sample-card")
      )
      expect(giveLiveSlugs).toEqual(["nuoc-sach-ban-may", "bua-com-vung-cao", "nhip-cau-dan-sinh"])
      expect(giveLive.html).toContain("3 dự án")

      const backLive = await renderDiscovery({ type: "back" })
      expect(backLive.doc.querySelectorAll("[data-sample-card]")).toHaveLength(2)
      expect(backLive.html).toContain("2 dự án")

      // "Đã kết thúc" (status: "ended"): shows ONLY ended sample campaign anh-sang-hoc-duong.
      const endedOnly = await renderDiscovery({ status: "ended" })
      const endedCards = Array.from(endedOnly.doc.querySelectorAll("[data-sample-card]"))
      expect(endedCards.map((c) => c.getAttribute("data-sample-card"))).toEqual(["anh-sang-hoc-duong"])
      expect(endedCards[0].querySelector("h3 a")?.textContent.trim()).toContain("(Dự án mẫu)")
      expect(endedOnly.html).toContain("1 dự án")

      // "Tất cả" (status: "all"): shows all 6 sample campaigns (5 live + 1 ended).
      const allStatuses = await renderDiscovery({ status: "all" })
      expect(allStatuses.doc.querySelectorAll("[data-sample-card]")).toHaveLength(6)
      expect(allStatuses.html).toContain("6 dự án")

      // Search query matching sample titles/summaries shows matching live samples with active filter reset link.
      const matchingQuery = await renderDiscovery({ q: "boardgame" })
      const matchedCards = Array.from(matchingQuery.doc.querySelectorAll("[data-sample-card]"))
      expect(matchedCards.map((c) => c.getAttribute("data-sample-card"))).toEqual(["ky-su-dai-viet"])
      expect(matchingQuery.doc.querySelector('a[aria-label="Bỏ tìm “boardgame”"]')?.getAttribute("href")).toBe(
        "/chien-dich"
      )
    })

    it("excludes stale closed or expired DB rows when filtering by 'Đang gây quỹ' (status === 'live', DOS/Give#760)", async () => {
      const liveRow = campaignRow(1, "give")
      const closedRow = campaignRow(2, "give", "closed")
      const expiredRow = { ...campaignRow(3, "back"), ends_at: "2020-01-01T00:00:00.000Z" }
      const malformedRow = { ...campaignRow(4, "give"), ends_at: "not-a-date" }
      const rows = [liveRow, closedRow, expiredRow, malformedRow]

      state.handler = (call) => {
        if (call.target === "categories") return { data: CATEGORIES }
        if (call.target === "rpc:discover_campaigns") {
          return { data: rows.map((r) => ({ campaign_id: r.id, total_count: rows.length })) }
        }
        if (call.target === "campaigns") return { data: rows }
        if (call.target === "rpc:public_campaign_organizers") return { data: [] }
        if (call.target === "public_campaigns") return { data: [totalsRow(liveRow.id, "give")] }
        return undefined
      }

      const { html, doc } = await renderDiscovery({})
      const renderedCards = Array.from(doc.querySelectorAll("article"))
      expect(renderedCards).toHaveLength(1)
      expect(renderedCards[0].textContent).toContain("Chiến dịch số 1")
      expect(html).not.toContain("Chiến dịch số 2")
      expect(html).not.toContain("Chiến dịch số 3")
      expect(html).not.toContain("Chiến dịch số 4")
      expect(html).toContain("Đang xem 1 trên 1 chiến dịch")

      // Open-ended live campaigns (`ends_at: null`) remain active.
      const openEndedRow = { ...campaignRow(5, "give"), ends_at: null }
      expect(filterActiveLiveCampaigns([openEndedRow, malformedRow], "live").campaigns).toEqual([openEndedRow])

      // Unit-level helper verification across live, ended, all, and prelaunch statuses.
      expect(filterExploreSampleCampaigns({ status: "prelaunch" })).toEqual([])
      expect(filterExploreSampleCampaigns({ status: "ended" }).every((d) => isEndedSampleCampaign(d))).toBe(true)
      expect(
        filterActiveLiveCampaigns([liveRow, closedRow, expiredRow], "all", Date.parse("2026-12-16T00:00:00Z")).campaigns
      ).toHaveLength(3)
    })

    it("renders filtered EmptyState ('Không có chiến dịch nào khớp bộ lọc') with quiet /trai-nghiem link when shown === 0 under non-matching filters", async () => {
      setupDiscovery({ shown: 0, total: 0 })

      for (const params of [
        { q: "không có" },
        { category: "y-te" },
        { status: "prelaunch" },
        { status: "ended", type: "back" },
        { sort: "ending_soon" },
        { sort: "almost_funded" },
        { sort: "recently_audited" },
      ]) {
        const { html, doc } = await renderDiscovery(params)

        expect(doc.querySelector("h3")?.textContent.trim()).toBe("Không có chiến dịch nào khớp bộ lọc")
        expect(html).toContain("Thử từ khoá ngắn hơn, chọn danh mục hoặc trạng thái khác.")
        const resetLink = Array.from(doc.querySelectorAll("a")).find((a) => a.textContent.trim() === "Xoá bộ lọc")
        expect(resetLink?.getAttribute("href")).toBe("/chien-dich")
        expect(resetLink?.className).toContain("btn-secondary")
        const demoLink = doc.querySelector('a[href="/trai-nghiem"]')
        expect(demoLink?.textContent.trim()).toBe("Xem trang trải nghiệm →")
        expect(demoLink?.className).toContain("min-h-11")
        expect(html).not.toContain("Chưa có chiến dịch nào đang gây quỹ")
        expect(html).not.toContain("Đang xem")
        expect(html).not.toContain("Xem thêm")
      }
    })
  })

  describe("statement freshness on recently_audited sort (DOS/Give#318)", () => {
    it("loads verified statement freshness on recently_audited, skips prelaunch rows, and keeps card footers clean without redundant 'Sao kê mới nhất:' text (DOS/Give#318 & #1027)", async () => {
      const id1 = "00000000-0000-4000-8000-000000000001"
      const id2 = "00000000-0000-4000-8000-000000000002"
      const rows = [
        campaignRow(1),
        { ...campaignRow(2, "give", "approved"), prelaunch_public: true, starts_at: "2099-12-01T00:00:00Z" },
      ]
      state.handler = (call) => {
        if (call.target === "categories") return { data: CATEGORIES }
        if (call.target === "rpc:discover_campaigns") {
          return { data: rows.map((r) => ({ campaign_id: r.id, total_count: rows.length })) }
        }
        if (call.target === "campaigns") return { data: rows }
        if (call.target === "rpc:public_campaign_organizers") return { data: [] }
        if (call.target === "rpc:public_campaign_statement_freshness") {
          return { data: [{ campaign_id: id1, last_statement_at: "2026-11-21T08:00:00Z" }] }
        }
        if (call.target === "public_campaigns") return { data: [totalsRow(id1, "give")] }
        return undefined
      }

      const { html } = await renderDiscovery({ status: "all", sort: "recently_audited" })

      const freshnessCall = state.calls.find((c) => c.target === "rpc:public_campaign_statement_freshness")
      expect(freshnessCall).toBeTruthy()
      expect(op(freshnessCall, "args")?.[0]).toEqual({ p_campaign_ids: [id1] })
      expect(op(freshnessCall, "args")?.[0]).not.toEqual({ p_campaign_ids: [id1, id2] })
      expect(html).not.toContain("Sao kê mới nhất:")
    })
  })

  describe("parallel discovery loading and single LCP priority card (DOS/Give#777)", () => {
    it("starts discover_campaigns without waiting on categories when category filter is unset and marks only index 0 eager", async () => {
      const rows = [1, 2, 3].map((n) => ({
        ...campaignRow(n),
        cover: { storage_path: `covers/test-${n}.jpg`, alt: "" },
      }))
      state.handler = (call) => {
        if (call.target === "categories") return { data: CATEGORIES }
        if (call.target === "rpc:discover_campaigns") {
          return { data: rows.map((r) => ({ campaign_id: r.id, total_count: rows.length })) }
        }
        if (call.target === "campaigns") return { data: rows }
        if (call.target === "rpc:public_campaign_organizers") return { data: [] }
        if (call.target === "public_campaigns") return { data: rows.map((r) => totalsRow(r.id, r.type)) }
        return undefined
      }

      const { doc } = await renderDiscovery({})

      expect(state.calls[0]?.target).toBe("rpc:discover_campaigns")
      expect(state.calls.some((c) => c.target === "categories")).toBe(true)

      const card1Img = doc.querySelector("#chien-dich-1 img")
      const card2Img = doc.querySelector("#chien-dich-2 img")
      const card3Img = doc.querySelector("#chien-dich-3 img")
      expect(card1Img?.getAttribute("fetchpriority")).toBe("high")
      expect(card1Img?.getAttribute("loading")).not.toBe("lazy")
      expect(card2Img?.getAttribute("loading")).toBe("lazy")
      expect(card2Img?.getAttribute("fetchpriority")).toBeNull()
      expect(card3Img?.getAttribute("loading")).toBe("lazy")
      expect(card3Img?.getAttribute("fetchpriority")).toBeNull()
    })
  })

  describe("realtime (<60s) reconciliation badge on discovery cards (DOS/Give#879)", () => {
    it("shows non-interactive realtime badge only on active Tingee-linked cards and skips dbService in Safe Mode", async () => {
      const rows = [campaignRow(1), campaignRow(2)]
      const acc1 = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"
      const acc2 = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb"

      state.handler = (call) => {
        if (call.target === "categories") return { data: CATEGORIES }
        if (call.target === "rpc:discover_campaigns") {
          return { data: rows.map((r) => ({ campaign_id: r.id, total_count: rows.length })) }
        }
        if (call.target === "campaigns") return { data: rows }
        if (call.target === "rpc:public_campaign_organizers") return { data: [] }
        if (call.target === "public_campaigns") return { data: rows.map((r) => totalsRow(r.id, r.type)) }
        return undefined
      }
      state.serviceHandler = (call) => {
        if (call.target === "account_bindings") {
          return {
            data: [
              { campaign_id: rows[0].id, receiving_account_id: acc1 },
              { campaign_id: rows[1].id, receiving_account_id: acc2 },
            ],
          }
        }
        if (call.target === "tingee_links") {
          return { data: [{ receiving_account_id: acc1, bank_bin: "970416" }] }
        }
        return undefined
      }

      // Safe Mode (default: Tingee env unset) -> zero dbService calls and zero realtime badges on cards
      vi.stubEnv("TINGEE_CLIENT_ID", "")
      vi.stubEnv("TINGEE_SECRET_TOKEN", "")
      const safeResult = await renderDiscovery({})
      expect(state.serviceCalls).toHaveLength(0)
      expect(safeResult.doc.querySelector("[data-realtime-reconcile-badge]")).toBeNull()

      // Tingee configured -> only card 1 shows non-interactive badge; zero PII/account IDs leaked
      vi.stubEnv("TINGEE_CLIENT_ID", "client-test")
      vi.stubEnv("TINGEE_SECRET_TOKEN", "secret-test")
      const liveResult = await renderDiscovery({})
      const card1 = liveResult.doc.querySelector("#chien-dich-1")
      const card2 = liveResult.doc.querySelector("#chien-dich-2")
      expect(card1?.querySelector("[data-realtime-reconcile-badge]")?.textContent).toBe("Đối soát tự động <60 giây")
      expect(card1?.querySelector("button")).toBeNull()
      expect(card2?.querySelector("[data-realtime-reconcile-badge]")).toBeNull()
      expect(liveResult.html).not.toContain(acc1)
      expect(liveResult.html).not.toContain(acc2)
    })

    it("fails closed without crashing when tingee_links returns pre-migration 42P01", async () => {
      vi.stubEnv("TINGEE_CLIENT_ID", "client-test")
      vi.stubEnv("TINGEE_SECRET_TOKEN", "secret-test")
      const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {})
      state.serviceHandler = (call) => {
        if (call.target === "account_bindings") {
          return { data: [{ campaign_id: campaignRow(1).id, receiving_account_id: "acc-1" }] }
        }
        if (call.target === "tingee_links") {
          return { error: { code: "42P01", message: "missing table" } }
        }
        return undefined
      }

      const { html, doc } = await renderDiscovery({})
      expect(html).toContain("Chiến dịch số 1")
      expect(doc.querySelector("[data-realtime-reconcile-badge]")).toBeNull()
      expect(warnSpy).toHaveBeenCalled()
    })
  })

  describe("1:1 Sponsor Match badges on discovery cards (DOS/Give#901)", () => {
    it("uses anonymous dbAs() only, skips back/prelaunch cards, renders alongside RealtimeReconcileBadge, and fails closed on error", async () => {
      const giveRow = campaignRow(1, "give", "live")
      const backRow = campaignRow(2, "back", "live")
      const prelaunchRow = campaignRow(3, "give", "approved")
      const rows = [giveRow, backRow, prelaunchRow]
      const acc1 = "11111111-1111-4111-8111-111111111111"

      const baseHandler: Handler = (call) => {
        if (call.target === "categories") return { data: CATEGORIES }
        if (call.target === "rpc:discover_campaigns") {
          return { data: rows.map((r) => ({ campaign_id: r.id, total_count: rows.length })) }
        }
        if (call.target === "campaigns") return { data: rows }
        if (call.target === "rpc:public_campaign_organizers") return { data: [] }
        if (call.target === "public_campaigns") return { data: rows.map((r) => totalsRow(r.id, r.type)) }
        if (call.target === "rpc:list_public_campaign_sponsor_matches") {
          const arg = (op(call, "args")?.[0] as { p_campaign_id?: string } | undefined)?.p_campaign_id
          if (arg === giveRow.id) {
            return {
              data: [
                {
                  id: "m-disc-1",
                  campaign_id: giveRow.id,
                  sponsor_name: "Công ty Ánh Dương",
                  sponsor_tagline: null,
                  sponsor_website_url: null,
                  sponsor_logo_url: null,
                  ratio_num: 1,
                  ratio_den: 1,
                  match_cap_vnd: "50000000",
                  starts_at: "2026-11-01T00:00:00.000Z",
                  ends_at: null,
                  status: "active",
                  eligible_community_vnd: "15000000",
                  matched_commitment_vnd: "15000000",
                  remaining_cap_vnd: "35000000",
                  verified_amount_vnd: null,
                  eligible_at_fulfillment_vnd: null,
                  fulfilled_at: null,
                  settlement_booked_at: null,
                },
              ],
            }
          }
          return { data: [] }
        }
        return undefined
      }

      state.handler = baseHandler
      state.serviceHandler = (call) => {
        if (call.target === "account_bindings") {
          return { data: [{ campaign_id: giveRow.id, receiving_account_id: acc1 }] }
        }
        if (call.target === "tingee_links") {
          return { data: [{ receiving_account_id: acc1, bank_bin: "970416" }] }
        }
        return undefined
      }

      vi.stubEnv("TINGEE_CLIENT_ID", "client-test")
      vi.stubEnv("TINGEE_SECRET_TOKEN", "secret-test")

      const { doc } = await renderDiscovery({ status: "all" })

      // Strictly queried via anon dbAs() ONLY for public giveRow (backRow & prelaunchRow skipped with 0 RPCs).
      const anonSponsorCalls = state.calls.filter((c) => c.target === "rpc:list_public_campaign_sponsor_matches")
      expect(anonSponsorCalls).toHaveLength(1)
      expect((op(anonSponsorCalls[0], "args")?.[0] as { p_campaign_id?: string })?.p_campaign_id).toBe(giveRow.id)
      expect(state.serviceCalls.some((c) => c.target === "rpc:list_public_campaign_sponsor_matches")).toBe(false)

      const card1 = doc.querySelector("#chien-dich-1")!
      const card2 = doc.querySelector("#chien-dich-2")
      const card3 = doc.querySelector("#chien-dich-3")
      expect(card2).not.toBeNull()
      expect(card3).not.toBeNull()
      expect(card1.children).toHaveLength(5)
      expect(card1.querySelector("[data-card-badges]")?.children).toHaveLength(2)
      expect(card1.querySelector("[data-sponsor-match-badge]")?.textContent).toBe("Đối ứng 1:1")
      expect(card1.querySelector("[data-realtime-reconcile-badge]")).toBeNull()
      expect(card1.querySelector("button")).toBeNull()
      expect(card2?.querySelector("[data-sponsor-match-badge]")).toBeNull()
      expect(card3?.querySelector("[data-sponsor-match-badge]")).toBeNull()

      // Fails closed cleanly on DB error
      const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {})
      try {
        state.handler = (call) => {
          if (call.target === "rpc:list_public_campaign_sponsor_matches") {
            return { error: { code: "57014", message: "timeout" } }
          }
          return baseHandler(call)
        }
        const degraded = await renderDiscovery({ status: "all" })
        expect(degraded.doc.querySelector("#chien-dich-1")?.querySelector("[data-sponsor-match-badge]")).toBeNull()
        expect(degraded.html).toContain("Chiến dịch số 1")
      } finally {
        errorSpy.mockRestore()
      }
    })
  })

  describe("structured JSON-LD (DOS/Give#1144)", () => {
    it("emits BreadcrumbList and CollectionPage/ItemList JSON-LD safely via safeJsonLd", async () => {
      vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://give.vn")
      const row = {
        ...campaignRow(1, "give", "live"),
        slug: "xay-truong-ban-may",
        title: "Xây trường </script> Bản Mây",
      }
      state.handler = (call) => {
        if (call.target === "categories") return { data: [] }
        if (call.target === "rpc:discover_campaigns") return { data: [{ campaign_id: row.id, total_count: 1 }] }
        if (call.target === "campaigns") return { data: [row] }
        if (call.target === "rpc:public_campaign_organizers") return { data: [] }
        if (call.target === "public_campaigns") return { data: [] }
        if (call.target === "rpc:list_public_campaign_sponsor_matches") return { data: [] }
        return undefined
      }

      const { doc, html } = await renderDiscovery({ type: "give" })
      const scripts = Array.from(doc.querySelectorAll('script[type="application/ld+json"]'))
      expect(scripts).toHaveLength(2)
      expect(html).not.toContain("</script> Bản Mây")

      const parsed = scripts.map((s) => JSON.parse(s.textContent ?? "null") as Record<string, unknown>)
      const breadcrumb = parsed.find((item) => item["@type"] === "BreadcrumbList")
      const collection = parsed.find((item) => item["@type"] === "CollectionPage")

      expect(breadcrumb).toEqual({
        "@context": "https://schema.org",
        "@type": "BreadcrumbList",
        itemListElement: [
          { "@type": "ListItem", position: 1, name: "Trang chủ", item: "https://give.vn/" },
          { "@type": "ListItem", position: 2, name: "Khám phá chiến dịch", item: "https://give.vn/chien-dich" },
          { "@type": "ListItem", position: 3, name: "Từ thiện", item: "https://give.vn/chien-dich?type=give" },
        ],
      })
      expect(collection).toEqual({
        "@context": "https://schema.org",
        "@type": "CollectionPage",
        name: "Khám phá chiến dịch · Give",
        description: "Khám phá các chiến dịch từ thiện và dự án sáng tạo minh bạch từng đồng trên Give.",
        url: "https://give.vn/chien-dich",
        mainEntity: {
          "@type": "ItemList",
          numberOfItems: 1,
          itemListElement: [
            {
              "@type": "ListItem",
              position: 1,
              name: "Xây trường </script> Bản Mây",
              url: "https://give.vn/chien-dich/xay-truong-ban-may",
            },
          ],
        },
      })
    })
  })

  describe("Discovery 2.5 inline search, 1-tap category strip & trust quick-filters (DOS/Give#1174)", () => {
    it("renders filter-preserving inline search with clear button, 1-tap category strip, and trust filter chips", async () => {
      const { doc } = await renderDiscovery({
        type: "give",
        category: "y-te",
        q: "trường học",
        status: "ended",
        sort: "ending",
        match: "1",
        realtime: "1",
      })

      const searchLandmark = doc.querySelector("search[data-explore-search]")
      expect(searchLandmark).toBeTruthy()
      const hiddenInputs = Array.from(searchLandmark!.querySelectorAll('form input[type="hidden"]')).map((input) => [
        input.getAttribute("name"),
        input.getAttribute("value"),
      ])
      expect(hiddenInputs).toEqual([
        ["type", "give"],
        ["category", "y-te"],
        ["status", "ended"],
        ["sort", "ending"],
        ["match", "1"],
        ["realtime", "1"],
      ])

      const searchInput = searchLandmark!.querySelector("input#explore-search-q")
      expect(searchInput?.getAttribute("value")).toBe("trường học")
      expect(searchInput?.className).toContain("min-h-11")

      const clearSearchLink = searchLandmark!.querySelector("[data-explore-search-clear]")
      expect(clearSearchLink?.getAttribute("href")).toBe(
        "/chien-dich?type=give&category=y-te&status=ended&sort=ending&match=1&realtime=1"
      )
      expect(clearSearchLink?.className).toContain("min-h-11")

      // 1-tap category strip narrows by type=give and preserves q + status + sort + trust filters.
      expect(navLinks(doc, "Chọn nhanh danh mục")).toEqual([
        {
          label: "Mọi danh mục",
          href: "/chien-dich?type=give&q=tr%C6%B0%E1%BB%9Dng+h%E1%BB%8Dc&status=ended&sort=ending&match=1&realtime=1",
          current: false,
        },
        {
          label: "Y tế",
          href: "/chien-dich?type=give&category=y-te&q=tr%C6%B0%E1%BB%9Dng+h%E1%BB%8Dc&status=ended&sort=ending&match=1&realtime=1",
          current: true,
        },
        {
          label: "Cộng đồng",
          href: "/chien-dich?type=give&category=cong-dong&q=tr%C6%B0%E1%BB%9Dng+h%E1%BB%8Dc&status=ended&sort=ending&match=1&realtime=1",
          current: false,
        },
      ])

      // Mobile filter badge counts category + q + status + sort + match + realtime = 6.
      expect(doc.querySelector("[data-explore-filter-trigger]")?.textContent.replace(/\s+/g, " ").trim()).toBe(
        "Bộ lọc(6)"
      )

      // Removable chips in "Đang lọc:" include both trust filters and "Xoá tất cả" clears category, q, match, realtime.
      expect(doc.querySelector('a[aria-label="Bỏ lọc Đang đối ứng 1:1"]')?.getAttribute("href")).toBe(
        "/chien-dich?type=give&category=y-te&q=tr%C6%B0%E1%BB%9Dng+h%E1%BB%8Dc&status=ended&sort=ending&realtime=1"
      )
      expect(doc.querySelector('a[aria-label="Bỏ lọc Đối soát tự động <60 giây"]')?.getAttribute("href")).toBe(
        "/chien-dich?type=give&category=y-te&q=tr%C6%B0%E1%BB%9Dng+h%E1%BB%8Dc&status=ended&sort=ending&match=1"
      )
      const clearAll = Array.from(doc.querySelectorAll("a")).find((a) => a.textContent.trim() === "Xoá tất cả")
      expect(clearAll?.getAttribute("href")).toBe("/chien-dich?type=give&status=ended&sort=ending")
    })

    it("filters in memory by match=1 (active cap > 0 only) and realtime=1 with 0 extra DB queries and respects Safe Mode", async () => {
      const rowActiveMatchAndRealtime = campaignRow(1, "give", "live")
      const rowExhaustedMatch = campaignRow(2, "give", "live")
      const rowRealtimeOnly = campaignRow(3, "back", "live")
      const rows = [rowActiveMatchAndRealtime, rowExhaustedMatch, rowRealtimeOnly]
      const acc1 = "11111111-1111-4111-8111-111111111111"
      const acc3 = "33333333-3333-4333-8333-333333333333"

      state.handler = (call) => {
        if (call.target === "categories") return { data: CATEGORIES }
        if (call.target === "rpc:discover_campaigns") {
          return { data: rows.map((r) => ({ campaign_id: r.id, total_count: rows.length })) }
        }
        if (call.target === "campaigns") return { data: rows }
        if (call.target === "rpc:public_campaign_organizers") return { data: [] }
        if (call.target === "public_campaigns") return { data: rows.map((r) => totalsRow(r.id, r.type)) }
        if (call.target === "rpc:list_public_campaign_sponsor_matches") {
          const arg = (op(call, "args")?.[0] as { p_campaign_id?: string } | undefined)?.p_campaign_id
          if (arg === rowActiveMatchAndRealtime.id) {
            return {
              data: [
                {
                  id: "m-active",
                  campaign_id: rowActiveMatchAndRealtime.id,
                  sponsor_name: "Công ty Ánh Dương",
                  sponsor_tagline: null,
                  sponsor_website_url: null,
                  sponsor_logo_url: null,
                  ratio_num: 1,
                  ratio_den: 1,
                  match_cap_vnd: "50000000",
                  starts_at: "2026-11-01T00:00:00.000Z",
                  ends_at: null,
                  status: "active",
                  eligible_community_vnd: "10000000",
                  matched_commitment_vnd: "10000000",
                  remaining_cap_vnd: "40000000",
                  verified_amount_vnd: null,
                  eligible_at_fulfillment_vnd: null,
                  fulfilled_at: null,
                  settlement_booked_at: null,
                },
              ],
            }
          }
          if (arg === rowExhaustedMatch.id) {
            return {
              data: [
                {
                  id: "m-exhausted",
                  campaign_id: rowExhaustedMatch.id,
                  sponsor_name: "Công ty Hết Hạn Mức",
                  sponsor_tagline: null,
                  sponsor_website_url: null,
                  sponsor_logo_url: null,
                  ratio_num: 1,
                  ratio_den: 1,
                  match_cap_vnd: "50000000",
                  starts_at: "2026-11-01T00:00:00.000Z",
                  ends_at: null,
                  status: "active",
                  eligible_community_vnd: "50000000",
                  matched_commitment_vnd: "50000000",
                  remaining_cap_vnd: "0",
                  verified_amount_vnd: null,
                  eligible_at_fulfillment_vnd: null,
                  fulfilled_at: null,
                  settlement_booked_at: null,
                },
              ],
            }
          }
          return { data: [] }
        }
        return undefined
      }
      state.serviceHandler = (call) => {
        if (call.target === "account_bindings") {
          return {
            data: [
              { campaign_id: rowActiveMatchAndRealtime.id, receiving_account_id: acc1 },
              { campaign_id: rowRealtimeOnly.id, receiving_account_id: acc3 },
            ],
          }
        }
        if (call.target === "tingee_links") {
          return {
            data: [
              { receiving_account_id: acc1, bank_bin: "970416" },
              { receiving_account_id: acc3, bank_bin: "970416" },
            ],
          }
        }
        return undefined
      }

      vi.stubEnv("TINGEE_CLIENT_ID", "client-test")
      vi.stubEnv("TINGEE_SECRET_TOKEN", "secret-test")

      // Baseline call count without trust filters
      state.calls.length = 0
      state.serviceCalls.length = 0
      await renderDiscovery({})
      const baselineDbCalls = state.calls.length
      const baselineServiceCalls = state.serviceCalls.length

      // match=1 -> ONLY row 1 (excludes exhausted cap row 2 and back row 3) with 0 extra DB queries.
      state.calls.length = 0
      state.serviceCalls.length = 0
      const matchOnly = await renderDiscovery({ match: "1" })
      expect(state.calls.length).toBe(baselineDbCalls)
      expect(state.serviceCalls.length).toBe(baselineServiceCalls)
      const matchCards = Array.from(matchOnly.doc.querySelectorAll("article"))
      expect(matchCards).toHaveLength(1)
      expect(matchCards[0].textContent).toContain("Chiến dịch số 1")
      expect(matchOnly.html).toContain("1 chiến dịch")

      // realtime=1 -> row 1 and row 3 with 0 extra DB queries.
      state.calls.length = 0
      state.serviceCalls.length = 0
      const realtimeOnly = await renderDiscovery({ realtime: "1" })
      expect(state.calls.length).toBe(baselineDbCalls)
      expect(state.serviceCalls.length).toBe(baselineServiceCalls)
      const realtimeCards = Array.from(realtimeOnly.doc.querySelectorAll("article"))
      expect(realtimeCards).toHaveLength(2)
      expect(realtimeCards.map((c) => c.querySelector("h3")?.textContent.trim())).toEqual([
        "Chiến dịch số 1",
        "Chiến dịch số 3",
      ])

      // Combined match=1&realtime=1 -> ONLY row 1.
      const combined = await renderDiscovery({ match: "1", realtime: "1" })
      expect(Array.from(combined.doc.querySelectorAll("article"))).toHaveLength(1)
      expect(combined.doc.querySelector("article")?.textContent).toContain("Chiến dịch số 1")

      // Safe Mode (Tingee env unset) + realtime=1 -> 0 dbService calls, 0 matching cards, no sample fallback.
      vi.stubEnv("TINGEE_CLIENT_ID", "")
      vi.stubEnv("TINGEE_SECRET_TOKEN", "")
      state.serviceCalls.length = 0
      const safeRealtime = await renderDiscovery({ realtime: "1" })
      expect(state.serviceCalls).toHaveLength(0)
      expect(safeRealtime.doc.querySelectorAll("article")).toHaveLength(0)
      expect(safeRealtime.doc.querySelector("[data-discovery-sample-showcase]")).toBeNull()
      expect(safeRealtime.doc.querySelector("h3")?.textContent.trim()).toBe("Không có chiến dịch nào khớp bộ lọc")
    })

    it("avoids pagination dead-end when page 1 has 0 trust matches while more rows exist, shows honest partial count, and stops at 48-ID sponsor cap", async () => {
      const page1Rows = Array.from({ length: DISCOVERY_PAGE_SIZE }, (_, i) => campaignRow(i + 1, "give", "live"))
      const page2Rows = Array.from({ length: DISCOVERY_PAGE_SIZE * 2 }, (_, i) => campaignRow(i + 1, "give", "live"))

      // 1. Page 1 has 0 matches out of 24 loaded (total=60) -> offers "Xem thêm" to reach page 2.
      state.handler = (call) => {
        if (call.target === "categories") return { data: CATEGORIES }
        if (call.target === "rpc:discover_campaigns") {
          return { data: page1Rows.map((r) => ({ campaign_id: r.id, total_count: 60 })) }
        }
        if (call.target === "campaigns") return { data: page1Rows }
        if (call.target === "rpc:public_campaign_organizers") return { data: [] }
        if (call.target === "public_campaigns") return { data: page1Rows.map((r) => totalsRow(r.id, r.type)) }
        if (call.target === "rpc:list_public_campaign_sponsor_matches") return { data: [] }
        return undefined
      }

      const emptyPage1 = await renderDiscovery({ match: "1" })
      expect(emptyPage1.doc.querySelector("h3")?.textContent.trim()).toBe(
        "Chưa có chiến dịch khớp trong 24 chiến dịch đầu"
      )
      const loadMoreEmpty = Array.from(emptyPage1.doc.querySelectorAll("a")).find(
        (a) => a.textContent.trim() === "Xem thêm"
      )
      expect(loadMoreEmpty?.getAttribute("href")).toBe("/chien-dich?page=2&match=1")

      // 2. Page 2 (48 eligible give rows = SPONSOR_MATCH_BATCH_MAX_IDS) with 1 match at rank 25 ->
      //    shows honest partial count and stops offering "Xem thêm" at the 48-ID sponsor cap.
      const matchRowId = page2Rows[24].id
      state.handler = (call) => {
        if (call.target === "categories") return { data: CATEGORIES }
        if (call.target === "rpc:discover_campaigns") {
          return { data: page2Rows.map((r) => ({ campaign_id: r.id, total_count: 60 })) }
        }
        if (call.target === "campaigns") return { data: page2Rows }
        if (call.target === "rpc:public_campaign_organizers") return { data: [] }
        if (call.target === "public_campaigns") return { data: page2Rows.map((r) => totalsRow(r.id, r.type)) }
        if (call.target === "rpc:list_public_campaign_sponsor_matches") {
          const arg = (op(call, "args")?.[0] as { p_campaign_id?: string } | undefined)?.p_campaign_id
          if (arg === matchRowId) {
            return {
              data: [
                {
                  id: "m-p2",
                  campaign_id: matchRowId,
                  sponsor_name: "Công ty Trang Hai",
                  sponsor_tagline: null,
                  sponsor_website_url: null,
                  sponsor_logo_url: null,
                  ratio_num: 1,
                  ratio_den: 1,
                  match_cap_vnd: "50000000",
                  starts_at: "2026-11-01T00:00:00.000Z",
                  ends_at: null,
                  status: "active",
                  eligible_community_vnd: "0",
                  matched_commitment_vnd: "0",
                  remaining_cap_vnd: "50000000",
                  verified_amount_vnd: null,
                  eligible_at_fulfillment_vnd: null,
                  fulfilled_at: null,
                  settlement_booked_at: null,
                },
              ],
            }
          }
          return { data: [] }
        }
        return undefined
      }

      const matchedPage2 = await renderDiscovery({ page: "2", match: "1" })
      expect(matchedPage2.doc.querySelectorAll("article")).toHaveLength(1)
      expect(matchedPage2.html).toContain("Tìm thấy 1 chiến dịch trong 48 chiến dịch đã tải")
      expect(
        Array.from(matchedPage2.doc.querySelectorAll("a")).find((a) => a.textContent.trim() === "Xem thêm")
      ).toBeUndefined()
      expect(matchedPage2.html).toContain("Chọn thêm bộ lọc để xem các chiến dịch còn lại.")
    })
  })

  describe("bottom external-campaign checker strip (Give v104D, DOS/Give#1427)", () => {
    it("renders the compact 'Kiểm tra bài kêu gọi ngoài Give?' strip linking to /kiem-tra with semantic tokens and 0 extra DB queries", async () => {
      const { html, doc } = await renderDiscovery({})

      const strip = doc.querySelector("[data-explore-verify-strip]")
      expect(strip).not.toBeNull()
      expect(strip?.tagName).toBe("ASIDE")
      expect(strip?.querySelector("h2")?.textContent?.trim()).toBe("Kiểm tra bài kêu gọi ngoài Give?")
      const link = strip?.querySelector("[data-explore-verify-link]")
      expect(link).not.toBeNull()
      expect(link?.getAttribute("href")).toBe("/kiem-tra")
      expect(link?.textContent?.trim()).toBe("Kiểm tra ngay")
      expect(link?.className).toContain("min-h-11")
      expect(link?.className).toContain("btn-secondary")
      expect(link?.className).not.toContain("btn-primary")
      expect(strip?.querySelector(".card")).toBeNull()

      // Quiet print:hidden contextual SEO link to /huong-dan/ung-ho-an-toan (Give v109E, DOS/Give#1484)
      // Rendered directly in CampaignsPage outside Suspense so it ships immediately with the route shell (DOS/Give#1547).
      const shellHtml = renderToStaticMarkup(CampaignsPage({ searchParams: Promise.resolve({}) })).replace(
        /\u00a0/g,
        " "
      )
      expect(shellHtml).toContain('aria-label="Đang tải danh sách chiến dịch..."')
      const shellDoc = parser.parseFromString(shellHtml, "text/html")
      const guideLink = shellDoc.querySelector('a[href="/huong-dan/ung-ho-an-toan"]')
      expect(guideLink).not.toBeNull()
      expect(guideLink?.getAttribute("data-guide-deep-link")).toBe("ung-ho-an-toan")
      expect(guideLink?.textContent?.trim()).toBe("Xem hướng dẫn ủng hộ an toàn & tra cứu biên nhận →")
      expect(guideLink?.className).toContain("min-h-11")
      expect(guideLink?.className).toContain("link")
      expect(guideLink?.className).toContain("print:hidden")
      expect(guideLink?.className).not.toContain("btn-primary")
      expect(guideLink?.parentElement?.className).toContain("print:hidden")

      expect(html).not.toMatch(
        /\b(?:bg|text|border)-(?:white|black|gray|slate|zinc|neutral|stone|red|orange|amber|yellow|green|emerald|blue|sky)-/
      )
      expect(html).not.toContain("\u2014")
    })
  })

  describe("Crowdfunding-first quick filters & creator acquisition strip (Give v141E, DOS/Give#1838)", () => {
    it("renders 1-tap Crowdfunding-First quick filter links with active aria-current semantics, min-h-11, and responsive wrapping", async () => {
      const def = await renderDiscovery({})
      const quickNav = def.doc.querySelector("[data-explore-quick-filters]")
      expect(quickNav?.tagName).toBe("NAV")
      expect(quickNav?.getAttribute("aria-label")).toBe("Khám phá nhanh gọi vốn")
      expect(quickNav?.querySelector("ul")?.className).toContain("flex-wrap")

      expect(navLinks(def.doc, "Khám phá nhanh gọi vốn")).toEqual([
        { label: "Dự án sáng tạo", href: "/chien-dich?type=back", current: false },
        { label: "Sắp mở quỹ", href: "/chien-dich?status=prelaunch", current: false },
        { label: "Từ thiện minh bạch", href: "/chien-dich?type=give", current: false },
        { label: "Tất cả", href: "/chien-dich", current: true },
      ])

      const chips = Array.from(quickNav!.querySelectorAll("a"))
      expect(chips).toHaveLength(4)
      for (const chip of chips) {
        expect(chip.className).toContain("min-h-11")
      }
      expect(quickNav?.querySelector('[data-quick-filter="all"]')?.getAttribute("data-active")).toBe("true")
      expect(quickNav?.querySelector('[data-quick-filter="all"]')?.className).toContain("bg-primary-soft")

      // Active "Dự án sáng tạo" uses Give semantic accent tokens, clears category/page, and drops incompatible trust/sort params.
      const backView = await renderDiscovery({
        type: "back",
        category: "cong-nghe",
        q: "boardgame",
        sort: "newest",
        page: "3",
        match: "1",
        realtime: "1",
      })
      expect(navLinks(backView.doc, "Khám phá nhanh gọi vốn")).toEqual([
        { label: "Dự án sáng tạo", href: "/chien-dich?type=back&q=boardgame&sort=newest&realtime=1", current: true },
        { label: "Sắp mở quỹ", href: "/chien-dich?q=boardgame&status=prelaunch&sort=newest", current: false },
        {
          label: "Từ thiện minh bạch",
          href: "/chien-dich?type=give&q=boardgame&sort=newest&match=1&realtime=1",
          current: false,
        },
        { label: "Tất cả", href: "/chien-dich?q=boardgame&sort=newest&match=1&realtime=1", current: false },
      ])
      const activeCreative = backView.doc.querySelector('[data-quick-filter="crowdfunding"]')
      expect(activeCreative?.getAttribute("aria-current")).toBe("page")
      expect(activeCreative?.getAttribute("data-active")).toBe("true")
      expect(activeCreative?.className).toContain("border-accent")
      expect(activeCreative?.className).toContain("bg-accent-soft")
      expect(activeCreative?.className).toContain("text-accent")

      // Active "Sắp mở quỹ" highlights exact prelaunch preset; narrowed `type=back&status=prelaunch` leaves presets unselected.
      const prelaunchView = await renderDiscovery({ status: "prelaunch" })
      expect(navLinks(prelaunchView.doc, "Khám phá nhanh gọi vốn").map((i) => [i.label, i.current])).toEqual([
        ["Dự án sáng tạo", false],
        ["Sắp mở quỹ", true],
        ["Từ thiện minh bạch", false],
        ["Tất cả", false],
      ])
      const narrowedPrelaunch = await renderDiscovery({ type: "back", status: "prelaunch" })
      expect(navLinks(narrowedPrelaunch.doc, "Khám phá nhanh gọi vốn").every((i) => !i.current)).toBe(true)

      // Active "Từ thiện minh bạch" highlights give live state.
      const giveView = await renderDiscovery({ type: "give" })
      expect(navLinks(giveView.doc, "Khám phá nhanh gọi vốn").map((i) => [i.label, i.current])).toEqual([
        ["Dự án sáng tạo", false],
        ["Sắp mở quỹ", false],
        ["Từ thiện minh bạch", true],
        ["Tất cả", false],
      ])

      // Non-live ended status leaves all quick-filter presets unselected so 1-tap switches back cleanly.
      const endedView = await renderDiscovery({ status: "ended" })
      expect(navLinks(endedView.doc, "Khám phá nhanh gọi vốn").every((i) => !i.current)).toBe(true)
    })

    it("renders the calm Creator Acquisition Strip linking /nha-sang-tao and /du-toan-goi-von alongside /kiem-tra with semantic tokens", async () => {
      const { html, doc } = await renderDiscovery({})

      const creatorStrip = doc.querySelector("[data-explore-creator-strip]")
      expect(creatorStrip).not.toBeNull()
      expect(creatorStrip?.tagName).toBe("ASIDE")
      expect(creatorStrip?.getAttribute("aria-labelledby")).toBe("explore-creator-strip-heading")
      const heading = creatorStrip?.querySelector("h2")
      expect(heading?.getAttribute("id")).toBe("explore-creator-strip-heading")
      expect(heading?.textContent?.trim()).toBe("Bạn đang chuẩn bị dự án gọi vốn?")
      expect(creatorStrip?.querySelector(".card")).toBeNull()

      const programLink = creatorStrip?.querySelector("[data-explore-creator-program-link]")
      expect(programLink?.getAttribute("href")).toBe("/nha-sang-tao")
      expect(programLink?.textContent?.trim()).toBe("Nhà sáng tạo tiên phong")
      expect(programLink?.className).toContain("min-h-11")
      expect(programLink?.className).toContain("btn-secondary")
      expect(programLink?.className).not.toContain("btn-primary")

      const calculatorLink = creatorStrip?.querySelector("[data-explore-creator-calculator-link]")
      expect(calculatorLink?.getAttribute("href")).toBe("/du-toan-goi-von")
      expect(calculatorLink?.textContent?.trim()).toBe("Dự toán gọi vốn")
      expect(calculatorLink?.className).toContain("min-h-11")
      expect(calculatorLink?.className).toContain("btn-secondary")
      expect(calculatorLink?.className).not.toContain("btn-primary")

      // Both creator acquisition strip and /kiem-tra safety strip render together.
      expect(doc.querySelector("[data-explore-verify-strip]")).not.toBeNull()

      // Strict Give semantic tokens only, zero raw Tailwind palette classes, zero U+2014 em-dashes.
      expect(html).not.toMatch(
        /\b(?:bg|text|border)-(?:white|black|gray|slate|zinc|neutral|stone|red|orange|amber|yellow|green|emerald|blue|sky)-/
      )
      expect(html).not.toContain("\u2014")
    })
  })
})
