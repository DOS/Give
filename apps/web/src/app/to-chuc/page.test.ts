import { Window } from "happy-dom"
import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { SiteFooter } from "@/components/layout/SiteFooter"
import type { OrganizerDirectoryEntry, OrganizerDirectorySnapshot } from "@/lib/organizer-directory"

const state = vi.hoisted(() => ({
  snapshot: null as OrganizerDirectorySnapshot | null,
  loadCalls: 0,
}))

vi.mock("@/lib/organizer-directory", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/organizer-directory")>()
  return {
    ...actual,
    loadOrganizerDirectory: async () => {
      state.loadCalls += 1
      return state.snapshot
    },
  }
})

const pageModule = await import("./page")
const { default: OrganizersPage, metadata } = pageModule

const window = new Window()
const parser = new window.DOMParser()

function makeEntry(overrides: Partial<OrganizerDirectoryEntry> = {}): OrganizerDirectoryEntry {
  return {
    handle: "quy-ban-may",
    displayName: "Quỹ Bản Mây",
    kind: "organization",
    verificationStatus: "verified",
    publicCampaignCount: 3,
    liveCampaignCount: 1,
    completedCampaignCount: 2,
    giveCampaignCount: 3,
    backCampaignCount: 0,
    totalVerifiedRaisedVnd: 150_000_000,
    totalDisbursedVnd: 120_000_000,
    totalExplainedOutVnd: 120_000_000,
    totalUnexplainedOutCount: 0,
    disbursementsExplainedPercent: 100,
    publishedImpactReportCount: 2,
    totalContributorsCount: 85,
    excludedNonVndCampaignCount: 0,
    ...overrides,
  }
}

async function renderPage(params: Record<string, string | string[] | undefined> = {}) {
  const element = await OrganizersPage({ searchParams: Promise.resolve(params) })
  const html = renderToStaticMarkup(element).replace(/\u00a0/g, " ")
  const doc = parser.parseFromString(html, "text/html")
  return { html, doc }
}

beforeEach(() => {
  // CI sets NEXT_PUBLIC_SITE_URL for every job; tests opt in to an origin explicitly.
  vi.stubEnv("NEXT_PUBLIC_SITE_URL", "")
  state.loadCalls = 0
  state.snapshot = null
})

afterEach(() => {
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
})

describe("OrganizersPage (/to-chuc, DOS/Give#405)", () => {
  it("omits dead route revalidate and exports canonical/OpenGraph metadata", () => {
    expect("revalidate" in pageModule).toBe(false)
    expect(metadata.title).toBe("Người tổ chức minh bạch")
    expect(metadata.alternates?.canonical).toBe("/to-chuc")
    expect(metadata.openGraph).toMatchObject({
      type: "website",
      siteName: "Give",
      locale: "vi_VN",
      url: "/to-chuc",
      images: [
        {
          url: "/to-chuc/opengraph-image",
          width: 1200,
          height: 630,
          alt: "Người tổ chức minh bạch · Give",
        },
      ],
    })
    expect(metadata.twitter).toMatchObject({
      card: "summary_large_image",
      images: ["/to-chuc/opengraph-image"],
    })
  })

  it("renders organizer cards with monogram avatars, verified badges, VND metrics, filter bar, and CollectionPage/ItemList JSON-LD", async () => {
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://give.vn")
    state.snapshot = {
      organizers: [
        makeEntry(),
        makeEntry({
          handle: "minh-anh",
          displayName: "Minh Anh",
          kind: "individual",
          publicCampaignCount: 1,
          liveCampaignCount: 0,
          completedCampaignCount: 1,
          totalVerifiedRaisedVnd: 25_000_000,
          totalDisbursedVnd: 20_000_000,
          totalExplainedOutVnd: 18_000_000,
          totalUnexplainedOutCount: 1,
          disbursementsExplainedPercent: 90,
          publishedImpactReportCount: 0,
        }),
      ],
      scannedCampaignCount: 4,
      excludedNonVndCampaignCount: 0,
      isTruncated: false,
    }

    const { html, doc } = await renderPage()
    expect(state.loadCalls).toBe(1)

    expect(doc.querySelector("h1")?.textContent?.trim()).toBe("Người tổ chức minh bạch")
    expect(doc.querySelector('form[role="search"]')?.getAttribute("aria-label")).toBe("Tìm người tổ chức")
    expect(doc.querySelector('[data-organizer-directory="live"]')).toBeTruthy()
    expect(doc.querySelector("[data-organizer-filter-bar]")).toBeTruthy()
    expect(doc.querySelector("[data-organizer-filter-trigger]")).toBeTruthy()

    // InfoTip explains "Chi tiêu đã giải trình" with a descriptive accessible name (DOS/Give#1065)
    const infoTrigger = doc.querySelector('[data-slot="infotip-trigger"]')
    expect(infoTrigger?.getAttribute("aria-label")).toBe("Giải thích chỉ số Chi tiêu đã giải trình")
    const infoPopover = doc.querySelector('[data-slot="infotip-popover"]')
    expect(infoPopover?.textContent).toContain("Chi tiêu đã giải trình")
    expect(infoPopover?.textContent).toContain("chứng từ")

    // 1-tap "Đã xác minh" quick filter toggle points to ?verified=1 with 44px touch targets
    const verifiedToggles = Array.from(doc.querySelectorAll("[data-verified-filter-toggle]"))
    expect(verifiedToggles.length).toBeGreaterThanOrEqual(1)
    for (const toggle of verifiedToggles) {
      expect(toggle.getAttribute("href")).toBe("/to-chuc?verified=1")
      expect(toggle.getAttribute("data-active")).toBe("false")
      expect(toggle.className).toContain("min-h-11")
    }

    const cards = doc.querySelectorAll("[data-organizer-card]")
    expect(cards).toHaveLength(2)
    expect(cards[0]?.getAttribute("data-organizer-card")).toBe("quy-ban-may")
    expect(cards[0]?.id).toBe("nguoi-to-chuc-1")
    expect(cards[1]?.id).toBe("nguoi-to-chuc-2")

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
          "scroll-mt-24",
          "hover:shadow-card-hover",
          "motion-reduce:transition-none",
        ])
      )
      expect(card.children).toHaveLength(3)
    }

    // Calm bottom organizer/CSR conversion bridge with max 1 .btn-primary (DOS/Give#821)
    const bridge = doc.querySelector("section[data-organizer-directory-bridge]")
    expect(bridge).not.toBeNull()
    expect(bridge?.getAttribute("aria-labelledby")).toBe("to-chuc-cta-heading")
    expect(bridge?.querySelectorAll(".btn-primary")).toHaveLength(1)
    expect(bridge?.querySelector('.btn-primary[href="/tao-chien-dich"]')?.textContent).toContain("Tạo chiến dịch")
    const orgGuideLink = bridge?.querySelector('a[href="/don-vi-to-chuc"]')
    expect(orgGuideLink).not.toBeNull()
    expect(orgGuideLink?.className).toContain("min-h-11")
    expect(orgGuideLink?.className).toContain("link")
    expect(orgGuideLink?.className).not.toContain("btn-primary")
    const csrLink = bridge?.querySelector('a[href="/doanh-nghiep"]')
    expect(csrLink).not.toBeNull()
    expect(csrLink?.className).toContain("min-h-11")
    expect(csrLink?.className).toContain("link")
    expect(csrLink?.className).not.toContain("btn-primary")
    expect(doc.querySelector(".card .card")).toBeNull()
    for (const section of Array.from(doc.querySelectorAll("section"))) {
      expect(section.querySelectorAll(".btn-primary").length).toBeLessThanOrEqual(1)
    }

    expect(cards[0]?.querySelector('a[href="/u/quy-ban-may"]')?.textContent?.trim()).toBe("Quỹ Bản Mây")
    expect(cards[0]?.querySelector('[data-organizer-metric="verified-raised"]')?.textContent?.trim()).toBe(
      "150.000.000 ₫"
    )
    expect(cards[0]?.querySelector('[data-organizer-metric="disbursements-explained"]')?.textContent?.trim()).toBe(
      "100%"
    )
    // Monogram avatar tile (zero <img> tags for avatars)
    expect(cards[0]?.querySelector("img")).toBeNull()
    expect(html).toContain("3 chiến dịch · 1 đang gây quỹ · 2 báo cáo tổng kết")
    expect(html).toContain("Còn 1 khoản chi chưa giải trình")

    // CollectionPage + ItemList JSON-LD
    const scripts = doc.querySelectorAll('script[type="application/ld+json"]')
    expect(scripts).toHaveLength(2)
    const parsed = JSON.parse(scripts[0].textContent ?? "")
    expect(parsed["@context"]).toBe("https://schema.org")
    expect(parsed["@type"]).toBe("CollectionPage")
    expect(parsed.url).toBe("https://give.vn/to-chuc")
    expect(parsed.mainEntity["@type"]).toBe("ItemList")
    expect(parsed.mainEntity.numberOfItems).toBe(2)
    expect(parsed.mainEntity.itemListElement[0].url).toBe("https://give.vn/u/quy-ban-may")

    // BreadcrumbList JSON-LD (Give v114E, DOS/Give#1539)
    expect(JSON.parse(scripts[1].textContent ?? "")).toStrictEqual({
      "@context": "https://schema.org",
      "@type": "BreadcrumbList",
      itemListElement: [
        { "@type": "ListItem", position: 1, name: "Trang chủ", item: "https://give.vn/" },
        { "@type": "ListItem", position: 2, name: "Người tổ chức minh bạch", item: "https://give.vn/to-chuc" },
      ],
    })

    // Canonicalizes www/untrusted origins for CollectionPage + BreadcrumbList alike (Give v115A, DOS/Give#1546)
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://www.give.vn")
    const canonicalRender = await renderPage()
    const canonicalScripts = canonicalRender.doc.querySelectorAll('script[type="application/ld+json"]')
    expect(canonicalScripts).toHaveLength(2)
    expect(JSON.parse(canonicalScripts[0].textContent ?? "").url).toBe("https://give.vn/to-chuc")
    expect(JSON.parse(canonicalScripts[1].textContent ?? "").itemListElement[1].item).toBe("https://give.vn/to-chuc")

    // Omits both JSON-LD blocks on invalid origin
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "javascript:alert(1)")
    const invalidRender = await renderPage()
    expect(invalidRender.doc.querySelectorAll('script[type="application/ld+json"]')).toHaveLength(0)
  })

  it("applies search (?q=), kind, activity, and sort filters and shows active filter chips", async () => {
    state.snapshot = {
      organizers: [
        makeEntry({ handle: "quy-ban-may", displayName: "Quỹ Bản Mây", kind: "organization", liveCampaignCount: 1 }),
        makeEntry({ handle: "minh-anh", displayName: "Minh Anh", kind: "individual", liveCampaignCount: 0 }),
      ],
      scannedCampaignCount: 4,
      excludedNonVndCampaignCount: 0,
      isTruncated: false,
    }

    const { html, doc } = await renderPage({ kind: "organization", activity: "live", q: "ban may", sort: "raised" })
    const cards = doc.querySelectorAll("[data-organizer-card]")
    expect(cards).toHaveLength(1)
    expect(cards[0]?.getAttribute("data-organizer-card")).toBe("quy-ban-may")
    expect(html).toContain("Đang lọc:")
    expect(html).toContain("Xoá tất cả")

    // Non-matching filter renders empty filter state with reset button
    const empty = await renderPage({ q: "khong-ton-tai" })
    expect(empty.doc.querySelectorAll("[data-organizer-card]")).toHaveLength(0)
    expect(empty.html).toContain("Không có người tổ chức nào khớp bộ lọc")
    expect(empty.html).toContain("Xoá bộ lọc")
  })

  it("renders honest truncation & non-VND scope notes and '—' when disbursementsExplainedPercent is null", async () => {
    state.snapshot = {
      organizers: [
        makeEntry({
          handle: "new-org",
          displayName: "New Org",
          totalDisbursedVnd: 0,
          totalExplainedOutVnd: 0,
          disbursementsExplainedPercent: null,
        }),
      ],
      scannedCampaignCount: 5000,
      excludedNonVndCampaignCount: 2,
      isTruncated: true,
    }

    const { doc, html } = await renderPage()
    expect(doc.querySelector('[data-organizer-metric="disbursements-explained"]')?.textContent?.trim()).toBe("—")
    expect(html).not.toContain("NaN")
    const note = doc.querySelector("[data-directory-scope-notes]")?.textContent ?? ""
    expect(note).toContain("5.000 chiến dịch công khai đầu tiên")
    expect(note).toContain("2 chiến dịch dùng đơn vị tiền khác")
  })

  it("fails open cleanly when loadOrganizerDirectory returns null", async () => {
    state.snapshot = null

    const { doc, html } = await renderPage()
    expect(doc.querySelector('[data-organizer-directory="unavailable"]')).toBeTruthy()
    expect(html).toContain("Tạm thời chưa tải được danh bạ")
    expect(doc.querySelectorAll('script[type="application/ld+json"]')).toHaveLength(0)
  })

  it("applies ?verified=1 filter, persists it across search/sort/pagination links, and toggles cleanly (DOS/Give#1065)", async () => {
    const manyVerified = Array.from({ length: 25 }, (_, i) =>
      makeEntry({
        handle: `verified-org-${i + 1}`,
        displayName: `Tổ chức xác minh ${i + 1}`,
        verificationStatus: "verified",
      })
    )
    state.snapshot = {
      organizers: [
        ...manyVerified,
        makeEntry({
          handle: "unverified-org",
          displayName: "Chưa xác minh",
          verificationStatus: "unverified",
        }),
      ],
      scannedCampaignCount: 26,
      excludedNonVndCampaignCount: 0,
      isTruncated: false,
    }

    const { html, doc } = await renderPage({ verified: "1", sort: "raised" })
    const cards = doc.querySelectorAll("[data-organizer-card]")
    expect(cards).toHaveLength(24)
    expect(html).not.toContain("unverified-org")
    expect(html).toContain("Đang lọc:")

    // Active verified toggles link back to URL without verified=1 while keeping sort=raised
    const toggles = Array.from(doc.querySelectorAll("[data-verified-filter-toggle]"))
    expect(toggles.length).toBeGreaterThanOrEqual(1)
    for (const toggle of toggles) {
      expect(toggle.getAttribute("data-active")).toBe("true")
      expect(toggle.getAttribute("aria-current")).toBe("page")
      expect(toggle.getAttribute("href")).toBe("/to-chuc?sort=raised")
    }

    // Search form carries hidden verified=1 input so submitting search retains the filter
    const hiddenVerified = doc.querySelector('form[role="search"] input[type="hidden"][name="verified"]')
    expect(hiddenVerified?.getAttribute("value")).toBe("1")

    // Active chip can clear verified=1 cleanly
    const clearVerifiedChip = doc.querySelector('a[aria-label="Bỏ lọc Đã xác minh"]')
    expect(clearVerifiedChip?.getAttribute("href")).toBe("/to-chuc?sort=raised")

    // Sort links and "Xem thêm" pagination link preserve verified=1
    const loadMoreLink = Array.from(doc.querySelectorAll("a")).find((a) => a.textContent?.trim() === "Xem thêm")
    expect(loadMoreLink?.getAttribute("href")).toBe("/to-chuc?verified=1&sort=raised&page=2#nguoi-to-chuc-25")
  })

  it("renders empty directory state with 'Xem chiến dịch mẫu 60 giây' fallback CTA when no public organizers exist yet", async () => {
    state.snapshot = {
      organizers: [],
      scannedCampaignCount: 0,
      excludedNonVndCampaignCount: 0,
      isTruncated: false,
    }

    const { doc, html } = await renderPage()
    expect(doc.querySelector('[data-organizer-directory="live"]')).toBeTruthy()
    expect(html).toContain("Chưa có người tổ chức công khai nào")
    const demoLink = doc.querySelector('[data-organizer-directory="live"] a[href="/trai-nghiem"]')
    expect(demoLink?.textContent?.trim()).toBe("Xem chiến dịch mẫu 60 giây")
    const exploreLink = doc.querySelector('[data-organizer-directory="live"] a[href="/chien-dich"]')
    expect(exploreLink?.textContent?.trim()).toBe("Khám phá chiến dịch")
    for (const section of Array.from(doc.querySelectorAll("section"))) {
      expect(section.querySelectorAll(".btn-primary").length).toBeLessThanOrEqual(1)
    }
  })

  it("mounts default-collapsed OrganizerDirectoryEmbedDisclosure without eager preview iframe (Give v116C, DOS/Give#1557)", async () => {
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://give.vn")
    state.snapshot = {
      organizers: [makeEntry()],
      scannedCampaignCount: 3,
      excludedNonVndCampaignCount: 0,
      isTruncated: false,
    }

    const { doc } = await renderPage()
    const kit = doc.querySelector("[data-organizer-directory-embed-kit]")
    expect(kit).not.toBeNull()
    expect(kit?.className).toContain("print:hidden")

    const details = kit?.querySelector("details[data-organizer-directory-embed-disclosure]")
    expect(details).not.toBeNull()
    expect(details?.hasAttribute("open")).toBe(false)
    expect(details?.querySelector("iframe")).toBeNull()
    expect(details?.querySelector("textarea[data-organizer-embed-code]")?.textContent).toContain(
      "https://give.vn/embed/to-chuc"
    )

    // Compact print:hidden min-h-11 download links beside OrganizerDirectoryEmbedDisclosure (Give v120C, DOS/Give#1602)
    const downloads = kit?.querySelector("[data-organizer-directory-downloads]")
    expect(downloads).not.toBeNull()
    expect(downloads?.className).toContain("print:hidden")

    const csvLink = downloads?.querySelector('a[data-organizer-directory-download="csv"]')
    expect(csvLink?.getAttribute("href")).toBe("/to-chuc/export")
    expect(csvLink?.hasAttribute("download")).toBe(true)
    expect(csvLink?.hasAttribute("data-no-prefetch")).toBe(true)
    expect(csvLink?.className).toContain("min-h-11")
    expect(csvLink?.textContent?.trim()).toBe("Tải CSV danh bạ")

    const jsonLink = downloads?.querySelector('a[data-organizer-directory-download="json"]')
    expect(jsonLink?.getAttribute("href")).toBe("/to-chuc/organizers.json")
    expect(jsonLink?.getAttribute("target")).toBe("_blank")
    expect(jsonLink?.getAttribute("rel")).toBe("noopener noreferrer")
    expect(jsonLink?.hasAttribute("data-no-prefetch")).toBe(true)
    expect(jsonLink?.className).toContain("min-h-11")
    expect(jsonLink?.textContent?.trim()).toBe("JSON mở")

    // 1-click 1080x1080 PNG Organizer Directory Benchmark Card export & caption copy (Give v122E, DOS/Give#1627)
    const cardExport = downloads?.querySelector("[data-organizer-directory-card-export]")
    expect(cardExport).not.toBeNull()
    expect(cardExport?.className).toContain("print:hidden")
    const pngBtn = cardExport?.querySelector("button[data-export-organizer-directory-card]")
    expect(pngBtn?.className).toContain("min-h-11")
    expect(pngBtn?.className).toContain("print:hidden")
    expect(pngBtn?.textContent).toContain("Tải thẻ ảnh PNG")
    const captionBtn = cardExport?.querySelector('button[data-share-action="organizer-directory-caption"]')
    expect(captionBtn?.className).toContain("min-h-11")
    expect(captionBtn?.className).toContain("print:hidden")
    expect(state.loadCalls).toBe(1)
  })

  it("links /to-chuc under the Minh bạch column in SiteFooter", () => {
    const footerHtml = renderToStaticMarkup(createElement(SiteFooter))
    const minhBachNav = footerHtml.match(/<nav aria-label="Minh bạch"[^>]*>([\s\S]*?)<\/nav>/)
    expect(minhBachNav).not.toBeNull()
    expect(minhBachNav?.[1]).toMatch(/href="\/to-chuc"[^>]*>Người tổ chức minh bạch<\/a>/)
  })

  it("mounts OrganizerLiveSearch with no-JS GET fallback, hidden filters, and zero extra directory loads (Give v121D, DOS/Give#1615)", async () => {
    state.snapshot = {
      organizers: [
        makeEntry({ handle: "quy-ban-may", displayName: "Quỹ Bản Mây" }),
        makeEntry({ handle: "hoi-da-nang", displayName: "Hội Đà Nẵng" }),
      ],
      scannedCampaignCount: 2,
      excludedNonVndCampaignCount: 0,
      isTruncated: false,
    }

    const { doc } = await renderPage({ kind: "organization", q: "ban may", sort: "raised" })
    expect(state.loadCalls).toBe(1)

    const form = doc.querySelector("form[data-organizer-live-search]")
    expect(form).not.toBeNull()
    expect(form?.getAttribute("action")).toBe("/to-chuc")
    expect(form?.getAttribute("method")).toBe("get")
    expect(form?.getAttribute("role")).toBe("search")
    expect(form?.querySelector('input[type="hidden"][name="kind"]')?.getAttribute("value")).toBe("organization")
    expect(form?.querySelector('input[type="hidden"][name="sort"]')?.getAttribute("value")).toBe("raised")

    const input = form?.querySelector("input[data-organizer-search-input]")
    expect(input?.getAttribute("name")).toBe("q")
    expect(input?.getAttribute("type")).toBe("search")
    expect(input?.getAttribute("value")).toBe("ban may")
    expect(input?.getAttribute("maxlength")).toBe("80")
    // Pre-hydration/no-JS keeps the native search clear button visible and omits the JS-only clear button (DOS/Give#1625).
    expect(input?.className).not.toContain("[&::-webkit-search-cancel-button]:hidden")
    expect(form?.querySelector("[data-organizer-search-clear]")).toBeNull()
    expect(form?.querySelector("[data-organizer-search-dropdown]")).toBeNull()
  })
})
