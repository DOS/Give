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
    expect(scripts).toHaveLength(1)
    const parsed = JSON.parse(scripts[0].textContent ?? "")
    expect(parsed["@context"]).toBe("https://schema.org")
    expect(parsed["@type"]).toBe("CollectionPage")
    expect(parsed.url).toBe("https://give.vn/to-chuc")
    expect(parsed.mainEntity["@type"]).toBe("ItemList")
    expect(parsed.mainEntity.numberOfItems).toBe(2)
    expect(parsed.mainEntity.itemListElement[0].url).toBe("https://give.vn/u/quy-ban-may")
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

  it("renders empty directory state when no public organizers exist yet", async () => {
    state.snapshot = {
      organizers: [],
      scannedCampaignCount: 0,
      excludedNonVndCampaignCount: 0,
      isTruncated: false,
    }

    const { doc, html } = await renderPage()
    expect(doc.querySelector('[data-organizer-directory="live"]')).toBeTruthy()
    expect(html).toContain("Chưa có người tổ chức công khai nào")
  })

  it("links /to-chuc under the Minh bạch column in SiteFooter", () => {
    const footerHtml = renderToStaticMarkup(createElement(SiteFooter))
    const minhBachNav = footerHtml.match(/<nav aria-label="Minh bạch"[^>]*>([\s\S]*?)<\/nav>/)
    expect(minhBachNav).not.toBeNull()
    expect(minhBachNav?.[1]).toMatch(/href="\/to-chuc"[^>]*>Người tổ chức minh bạch<\/a>/)
  })
})
