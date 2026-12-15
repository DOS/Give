/**
 * Covers the `/chien-dich` discovery RSC (DESIGN.md 6 and 8, DOS/Give#209):
 * filter-bar URL preservation and page-1 reset, `categoriesFor` narrowing when
 * `type` changes, active `"Đang lọc:"` chips and `"Xoá tất cả"`, pagination at
 * ordinary pages and `DISCOVERY_MAX_PAGE`, and the filtered `EmptyState`.
 */
import { Window } from "happy-dom"
import { renderToStaticMarkup } from "react-dom/server"
import { beforeEach, describe, expect, it, vi } from "vitest"

import {
  DISCOVERY_MAX_PAGE,
  DISCOVERY_PAGE_SIZE,
  discoveryHref,
  type CampaignType,
  type Category,
} from "@/lib/campaigns"
import { fakeDb, op, type Call, type Handler } from "@/test/fake-db"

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
}))

vi.mock("@/lib/supabase", () => ({
  dbAs: () => fakeDb((call) => state.handler(call), state.calls),
}))

const { default: CampaignsPage, metadata } = await import("./page")

function campaignRow(n: number, type: CampaignType = "give") {
  return {
    id: `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`,
    slug: `chien-dich-${n}`,
    type,
    title: `Chiến dịch số ${n}`,
    goal_amount: 100_000_000,
    ends_at: "2999-01-01T00:00:00.000Z",
    status: "live",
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
  const element = await CampaignsPage({ searchParams: Promise.resolve(params) })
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
  state.calls.length = 0
  setupDiscovery()
})

describe("CampaignsPage (/chien-dich, DOS/Give#209)", () => {
  it("exports discovery canonical, description, and complete OpenGraph metadata (DOS/Give#232)", () => {
    expect(metadata).toEqual({
      title: "Khám phá chiến dịch",
      description: "Khám phá các chiến dịch từ thiện và dự án sáng tạo minh bạch từng đồng trên Give.",
      alternates: { canonical: "/chien-dich" },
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

  describe("filter bar links and categoriesFor narrowing", () => {
    it("preserves active keep filters, resets page to 1 across type/category/status/sort links, and clears category when switching type", async () => {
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

      const hiddenInputs = Array.from(doc.querySelectorAll('form[role="search"] input[type="hidden"]')).map((i) => [
        i.getAttribute("name"),
        i.getAttribute("value"),
      ])
      expect(hiddenInputs).toEqual([
        ["type", "give"],
        ["category", "y-te"],
        ["status", "ended"],
        ["sort", "ending"],
      ])
      const mobileSearch = doc.querySelector('form[role="search"] input#q')
      expect(mobileSearch?.getAttribute("minlength")).toBe("2")
      expect(mobileSearch?.getAttribute("maxlength")).toBe("80")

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

      // Discovery 2.0 quick-filter pills pair live-only modes with "live" (leaving "ended")
      // and keep "ended" for recently_audited while preserving type/category/q.
      expect(navLinks(doc, "Bộ lọc nổi bật")).toEqual([
        { label: "Sắp hết hạn", href: discoveryHref({ ...keep, status: "live", sort: "ending_soon" }), current: false },
        {
          label: "Sắp đạt mục tiêu",
          href: discoveryHref({ ...keep, status: "live", sort: "almost_funded" }),
          current: false,
        },
        {
          label: "Mới cập nhật sao kê",
          href: discoveryHref({ ...keep, status: "ended", sort: "recently_audited" }),
          current: false,
        },
      ])
    })

    it("narrows category options for back campaigns and lists every category when type is unfiltered", async () => {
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
    })

    it("falls back to 'Mọi danh mục' on unknown or cross-type category slugs without ghost filter strips or unchecked menus (DOS/Give#240)", async () => {
      // Unknown ?category=foo: falls back to null, checks "Mọi danh mục", and omits ghost "Đang lọc:" strip.
      state.calls.length = 0
      const unknown = await renderDiscovery({ category: "foo" })
      const unknownCall = state.calls.find((c) => c.target === "rpc:discover_campaigns")
      expect(op(unknownCall, "args")?.[0]).toMatchObject({ p_type: null, p_category_id: null })
      expect(unknown.html).not.toContain("Đang lọc:")
      expect(unknown.html).not.toContain("Xoá tất cả")
      expect(unknown.doc.querySelector('form[role="search"] input[name="category"]')).toBeNull()
      expect(navLinks(unknown.doc, "Danh mục")).toEqual([
        { label: "Mọi danh mục", href: "/chien-dich", current: true },
        { label: "Y tế", href: "/chien-dich?category=y-te", current: false },
        { label: "Công nghệ", href: "/chien-dich?category=cong-nghe", current: false },
        { label: "Cộng đồng", href: "/chien-dich?category=cong-dong", current: false },
      ])

      // Unknown ?category=foo with active q: shows only the q chip under "Đang lọc:".
      const unknownWithQ = await renderDiscovery({ category: "foo", q: "trường" })
      expect(unknownWithQ.html).toContain("Đang lọc:")
      expect(unknownWithQ.doc.querySelector('a[aria-label^="Bỏ lọc danh mục"]')).toBeNull()
      expect(unknownWithQ.doc.querySelector('a[aria-label="Bỏ tìm “trường”"]')?.getAttribute("href")).toBe(
        "/chien-dich"
      )

      // Cross-type ?type=give&category=cong-nghe ("Công nghệ" applies only to back):
      // drops category so summary does not claim "Danh mục: Công nghệ" while omitting it from the menu.
      state.calls.length = 0
      const crossType = await renderDiscovery({ type: "give", category: "cong-nghe" })
      const crossCall = state.calls.find((c) => c.target === "rpc:discover_campaigns")
      expect(op(crossCall, "args")?.[0]).toMatchObject({ p_type: "give", p_category_id: null })
      expect(crossType.html).not.toContain("Công nghệ")
      expect(crossType.html).not.toContain("Đang lọc:")
      expect(crossType.doc.querySelector('form[role="search"] input[name="category"]')).toBeNull()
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
      // Category only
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

      // Search q only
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

      // Both category and q active: each chip removes only itself, while "Xoá tất cả" clears both and keeps type/status/sort.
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

  describe("pagination and EmptyState", () => {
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

      // At DISCOVERY_MAX_PAGE with no remaining rows, the cap hint is also omitted.
      setupDiscovery({ shown: 2, total: 2 })
      const exact = await renderDiscovery({ page: String(DISCOVERY_MAX_PAGE) })
      expect(exact.html).not.toContain("Chọn thêm bộ lọc để xem các chiến dịch còn lại.")
    })

    it("renders the 6-project sample showcase fallback cleanly (filtered by type or matching query) with real covers and zero warning banners when zero live campaigns exist (DOS/Give#536 & #671)", async () => {
      setupDiscovery({ shown: 0, total: 0 })

      for (const params of [{}, { sort: "newest" }, { category: "khong-ton-tai" }]) {
        const { html, doc } = await renderDiscovery(params)
        expect(doc.querySelector("[data-discovery-sample-showcase]")).toBeTruthy()
        expect(doc.querySelector("[data-discovery-sample-notice]")).toBeNull()
        expect(html).not.toContain("Mẫu minh họa")
        expect(html).not.toContain("Dữ liệu mẫu minh họa")
        const sampleGrid = doc.querySelector("[data-discovery-sample-grid]")
        const sampleCards = Array.from(doc.querySelectorAll("[data-sample-card]"))
        expect(sampleCards).toHaveLength(6)
        expect(sampleCards.every((c) => c.parentElement === sampleGrid)).toBe(true)
        expect(sampleCards.every((c) => c.className.split(/\s+/).includes("grid-rows-subgrid"))).toBe(true)
        expect(sampleCards.every((c) => c.querySelector('a[href^="/trai-nghiem?du-an="]') !== null)).toBe(true)
        expect(sampleCards.every((c) => c.querySelector("h3 a")?.textContent.trim().endsWith("(Dự án mẫu)"))).toBe(true)
        sampleCards.forEach((card, index) => {
          const slug = card.getAttribute("data-sample-card")!
          const img = card.querySelector(`[data-sample-cover="${slug}"] img`)
          expect(img).toBeTruthy()
          expect(decodeURIComponent(img!.getAttribute("src") ?? "")).toContain(`/images/demo/${slug}.jpg`)
          if (index < 3) {
            expect(img!.getAttribute("fetchpriority")).toBe("high")
            expect(img!.getAttribute("loading")).not.toBe("lazy")
          } else {
            expect(img!.getAttribute("loading")).toBe("lazy")
            expect(img!.getAttribute("fetchpriority")).toBeNull()
          }
        })
        expect(html).toContain("6 dự án")
        expect(html).not.toContain("Không có chiến dịch nào khớp bộ lọc")
        expect(html).not.toContain("Đang xem")
        expect(html).not.toContain("Xem thêm")
      }

      // Type filter narrows the 0-DB sample showcase to 4 give or 2 back projects
      const giveOnly = await renderDiscovery({ type: "give" })
      expect(giveOnly.doc.querySelectorAll("[data-sample-card]")).toHaveLength(4)
      expect(giveOnly.html).toContain("4 dự án")

      const backOnly = await renderDiscovery({ type: "back" })
      expect(backOnly.doc.querySelectorAll("[data-sample-card]")).toHaveLength(2)
      expect(backOnly.html).toContain("2 dự án")

      // Search query matching sample titles/summaries shows matching samples with active filter reset link
      const matchingQuery = await renderDiscovery({ q: "boardgame" })
      const matchedCards = Array.from(matchingQuery.doc.querySelectorAll("[data-sample-card]"))
      expect(matchedCards.map((c) => c.getAttribute("data-sample-card"))).toEqual(["ky-su-dai-viet"])
      expect(matchingQuery.doc.querySelector("[data-discovery-sample-notice]")).toBeNull()
      expect(matchingQuery.doc.querySelector('a[aria-label="Bỏ tìm “boardgame”"]')?.getAttribute("href")).toBe(
        "/chien-dich"
      )
    })

    it("renders filtered EmptyState ('Không có chiến dịch nào khớp bộ lọc') with quiet /trai-nghiem link when shown === 0 under non-matching filters", async () => {
      setupDiscovery({ shown: 0, total: 0 })

      for (const params of [
        { q: "không có" },
        { category: "y-te" },
        { status: "ended" },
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

  describe("Discovery 2.0 quick-filter pills and statement freshness (DOS/Give#318)", () => {
    it("marks the active pill current, toggles it back to featured on re-click, and pairs recently_audited with status=all from live/prelaunch", async () => {
      const fromLive = await renderDiscovery({})
      expect(navLinks(fromLive.doc, "Bộ lọc nổi bật")).toEqual([
        { label: "Sắp hết hạn", href: "/chien-dich?sort=ending_soon", current: false },
        { label: "Sắp đạt mục tiêu", href: "/chien-dich?sort=almost_funded", current: false },
        { label: "Mới cập nhật sao kê", href: "/chien-dich?status=all&sort=recently_audited", current: false },
      ])
      expect(state.calls.some((c) => c.target === "rpc:public_campaign_statement_freshness")).toBe(false)

      const activeAlmost = await renderDiscovery({ type: "give", sort: "almost_funded" })
      expect(navLinks(activeAlmost.doc, "Bộ lọc nổi bật")).toEqual([
        { label: "Sắp hết hạn", href: "/chien-dich?type=give&sort=ending_soon", current: false },
        { label: "Sắp đạt mục tiêu", href: "/chien-dich?type=give", current: true },
        {
          label: "Mới cập nhật sao kê",
          href: "/chien-dich?type=give&status=all&sort=recently_audited",
          current: false,
        },
      ])

      const fromPrelaunch = await renderDiscovery({ status: "prelaunch" })
      expect(navLinks(fromPrelaunch.doc, "Bộ lọc nổi bật")).toEqual([
        { label: "Sắp hết hạn", href: "/chien-dich?sort=ending_soon", current: false },
        { label: "Sắp đạt mục tiêu", href: "/chien-dich?sort=almost_funded", current: false },
        { label: "Mới cập nhật sao kê", href: "/chien-dich?status=all&sort=recently_audited", current: false },
      ])

      // Switching from status=all&sort=recently_audited to live-only pills resets status to default live.
      const fromAuditedAll = await renderDiscovery({ status: "all", sort: "recently_audited" })
      expect(navLinks(fromAuditedAll.doc, "Bộ lọc nổi bật")).toEqual([
        { label: "Sắp hết hạn", href: "/chien-dich?sort=ending_soon", current: false },
        { label: "Sắp đạt mục tiêu", href: "/chien-dich?sort=almost_funded", current: false },
        { label: "Mới cập nhật sao kê", href: "/chien-dich?status=all", current: true },
      ])
    })

    it("loads verified statement freshness on recently_audited, skips prelaunch rows, and renders 'Sao kê mới nhất: DD/MM/YYYY'", async () => {
      const id1 = "00000000-0000-4000-8000-000000000001"
      const id2 = "00000000-0000-4000-8000-000000000002"
      const rows = [
        campaignRow(1),
        { ...campaignRow(2), status: "approved", prelaunch_public: true, starts_at: "2099-12-01T00:00:00Z" },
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
      expect(html).toContain("Sao kê mới nhất: 21/11/2026")
    })
  })
})
