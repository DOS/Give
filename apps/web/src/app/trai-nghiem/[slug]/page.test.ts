// @vitest-environment happy-dom
import { renderToStaticMarkup } from "react-dom/server"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

vi.mock("server-only", () => ({}))

const notFoundMock = vi.fn((): never => {
  throw new Error("NEXT_NOT_FOUND")
})
const permanentRedirectMock = vi.fn((url: string): never => {
  throw new Error(`NEXT_PERMANENT_REDIRECT:${url}`)
})

vi.mock("next/navigation", () => ({
  notFound: notFoundMock,
  permanentRedirect: permanentRedirectMock,
}))

import { sampleCoverTransitionName } from "@/components/demo/SampleCampaignCard"
import { buildCreateFromDemoHref } from "@/lib/campaign-starter-templates"
import { DEMO_CAMPAIGN, getDemoTopDonors, SAMPLE_CAMPAIGN_SLUGS } from "@/lib/demo-campaign"

const { default: DemoCampaignSlugPage, generateMetadata, generateStaticParams } = await import("./page")

function stubTingeeEnv(config: { configured: boolean; enabledBanks?: string }): void {
  vi.stubEnv("TINGEE_CLIENT_ID", config.configured ? "client-test" : "")
  vi.stubEnv("TINGEE_SECRET_TOKEN", config.configured ? "secret-test" : "")
  vi.stubEnv("TINGEE_ENABLED_BANKS", config.enabledBanks ?? "")
}

beforeEach(() => {
  stubTingeeEnv({ configured: false })
  notFoundMock.mockClear()
  permanentRedirectMock.mockClear()
})

afterEach(() => {
  vi.unstubAllEnvs()
})

async function renderDemoSlugPage(slug: string) {
  const element = await DemoCampaignSlugPage({ params: Promise.resolve({ slug }) })
  const html = renderToStaticMarkup(element).replace(/\u00a0/g, " ")
  const doc = new DOMParser().parseFromString(html, "text/html")
  return { html, doc }
}

describe("DemoCampaignSlugPage (/trai-nghiem/[slug], DOS/Give#984)", () => {
  it("keeps the deadline date on one line in its own full-width row on every sample (DOS/Give#1294)", async () => {
    for (const slug of SAMPLE_CAMPAIGN_SLUGS) {
      const { doc } = await renderDemoSlugPage(slug)
      const deadline = doc.querySelector("[data-demo-deadline]")!
      expect(deadline.textContent, slug).toMatch(/^(Đến \d{2}\/\d{2}\/\d{4}|Đã kết thúc)$/)
      expect(deadline.classList.contains("whitespace-nowrap"), slug).toBe(true)
      expect(deadline.parentElement!.classList.contains("col-span-2"), slug).toBe(true)
      expect(deadline.closest("dl")!.classList.contains("grid-cols-2"), slug).toBe(true)
    }
  })

  it("gives the right rail's extra height to the cover row, not the header row, on every sample (DOS/Give#1619)", async () => {
    for (const slug of SAMPLE_CAMPAIGN_SLUGS) {
      const { doc } = await renderDemoSlugPage(slug)
      const cover = doc.querySelector(`[data-cover-transition="${sampleCoverTransitionName(slug)}"]`)!
      const heroGrid = cover.parentElement!
      expect(heroGrid.classList.contains("grid-page"), slug).toBe(true)
      expect(heroGrid.classList.contains("lg:grid-rows-[auto_1fr]"), slug).toBe(true)
      expect(cover.classList.contains("lg:row-start-2"), slug).toBe(true)
      expect(heroGrid.querySelector(":scope > .lg\\:row-span-2.lg\\:row-start-1"), slug).not.toBeNull()
    }
  })

  it("exports generateStaticParams for all 6 canonical sample campaign slugs", () => {
    expect(generateStaticParams()).toEqual(SAMPLE_CAMPAIGN_SLUGS.map((slug) => ({ slug })))
  })

  it("generates clean canonical, 1200x630 OpenGraph, and Twitter card metadata per slug and returns noindex 404 metadata for unknown slugs (Give v110D, DOS/Give#1494, DOS/Give#1502)", async () => {
    const defaultMeta = await generateMetadata({ params: Promise.resolve({ slug: "nuoc-sach-ban-may" }) })
    expect(defaultMeta.title).toBe("Nước sạch Vùng cao Bản Mây (Dự án mẫu)")
    expect(defaultMeta.description).toContain("đối ứng 1:1")
    expect(defaultMeta.description).not.toContain("CSR 1:1")
    expect(defaultMeta.description).toContain("Nghị định 93/2021")
    expect(defaultMeta.alternates?.canonical).toBe("/trai-nghiem/nuoc-sach-ban-may")
    expect(defaultMeta.openGraph).toMatchObject({
      type: "website",
      siteName: "Give",
      locale: "vi_VN",
      title: "Nước sạch Vùng cao Bản Mây (Dự án mẫu) · Give",
      description: defaultMeta.description,
      url: "/trai-nghiem/nuoc-sach-ban-may",
      images: [
        {
          url: "/trai-nghiem/nuoc-sach-ban-may/opengraph-image",
          width: 1200,
          height: 630,
          alt: "Nước sạch Vùng cao Bản Mây (Dự án mẫu)",
        },
      ],
    })
    expect(defaultMeta.twitter).toStrictEqual({
      card: "summary_large_image",
      title: "Nước sạch Vùng cao Bản Mây (Dự án mẫu) · Give",
      description: defaultMeta.description,
      images: ["/trai-nghiem/nuoc-sach-ban-may/opengraph-image"],
    })

    const muongTeMeta = await generateMetadata({ params: Promise.resolve({ slug: "bua-com-vung-cao" }) })
    expect(muongTeMeta.title).toBe("Bữa cơm dinh dưỡng cho 120 em nhỏ Mường Tè (Dự án mẫu)")
    expect(muongTeMeta.alternates?.canonical).toBe("/trai-nghiem/bua-com-vung-cao")
    expect(muongTeMeta.openGraph).toMatchObject({
      url: "/trai-nghiem/bua-com-vung-cao",
      title: "Bữa cơm dinh dưỡng cho 120 em nhỏ Mường Tè (Dự án mẫu) · Give",
      description: muongTeMeta.description,
      images: [
        {
          url: "/trai-nghiem/bua-com-vung-cao/opengraph-image",
          width: 1200,
          height: 630,
          alt: "Bữa cơm dinh dưỡng cho 120 em nhỏ Mường Tè (Dự án mẫu)",
        },
      ],
    })
    expect(muongTeMeta.twitter).toStrictEqual({
      card: "summary_large_image",
      title: "Bữa cơm dinh dưỡng cho 120 em nhỏ Mường Tè (Dự án mẫu) · Give",
      description: muongTeMeta.description,
      images: ["/trai-nghiem/bua-com-vung-cao/opengraph-image"],
    })

    const unknownMeta = await generateMetadata({ params: Promise.resolve({ slug: "khong-ton-tai" }) })
    expect(unknownMeta).toEqual({
      title: "Không tìm thấy",
      robots: { index: false, follow: false },
    })
  })

  it("calls notFound() for unknown slugs and permanentRedirect() for legacy slug aliases", async () => {
    await expect(DemoCampaignSlugPage({ params: Promise.resolve({ slug: "khong-ton-tai" }) })).rejects.toThrow(
      "NEXT_NOT_FOUND"
    )
    expect(notFoundMock).toHaveBeenCalledTimes(1)

    await expect(
      DemoCampaignSlugPage({ params: Promise.resolve({ slug: "nuoc-sach-vung-cao-ban-may-demo" }) })
    ).rejects.toThrow("NEXT_PERMANENT_REDIRECT:/trai-nghiem/nuoc-sach-ban-may")
    expect(permanentRedirectMock).toHaveBeenCalledWith("/trai-nghiem/nuoc-sach-ban-may")

    permanentRedirectMock.mockClear()
    await expect(DemoCampaignSlugPage({ params: Promise.resolve({ slug: "Nuoc-Sach-Ban-May" }) })).rejects.toThrow(
      "NEXT_PERMANENT_REDIRECT:/trai-nghiem/nuoc-sach-ban-may"
    )
    expect(permanentRedirectMock).toHaveBeenCalledWith("/trai-nghiem/nuoc-sach-ban-may")
  })

  it("renders nuoc-sach-ban-may with clean slug switcher, Story + Sticky TOC default tab, right-rail Recent/Top Donors card, 4 clean tabs, zero duplicate Row 3 grid, and strict design/safety invariants", async () => {
    const { html, doc } = await renderDemoSlugPage("nuoc-sach-ban-may")

    // 6-project switcher links use clean /trai-nghiem/<slug> URLs
    const switcher = doc.querySelector("[data-demo-project-switcher]")!
    expect(switcher).not.toBeNull()
    expect(switcher.querySelector("[data-scroll-row]")).not.toBeNull()
    const switcherItems = [...switcher.querySelectorAll<HTMLAnchorElement>("[data-demo-switcher-item]")]
    expect(switcherItems).toHaveLength(6)
    expect(switcherItems.map((el) => el.getAttribute("href"))).toEqual(
      SAMPLE_CAMPAIGN_SLUGS.map((slug) => `/trai-nghiem/${slug}`)
    )
    expect(switcherItems[0].getAttribute("aria-current")).toBe("page")

    // Real local editorial photography cover in Hero (LCP priority, shared ViewTransition morph)
    const heroCoverWrap = doc.querySelector('[data-cover-transition="sample-cover-nuoc-sach-ban-may"]')
    expect(heroCoverWrap?.getAttribute("data-cover-transition")).toBe(sampleCoverTransitionName("nuoc-sach-ban-may"))
    const heroImg = heroCoverWrap?.querySelector("img")
    expect(heroImg?.getAttribute("fetchpriority")).toBe("high")

    // Duplicate Row 3 4-tile snapshot grid & jargon removed (DOS/Give#1032)
    expect(doc.querySelector("[data-demo-progress-snapshot]")).toBeNull()
    expect(html).not.toContain("Tổng quan tiến độ &amp; dòng tiền")
    expect(html).not.toContain("100% trên trình duyệt không tải lên máy chủ")
    expect(html).not.toContain("47 ngân hàng NAPAS")

    // Single H1 with (Dự án mẫu)
    const h1s = doc.querySelectorAll("h1")
    expect(h1s).toHaveLength(1)
    expect(h1s[0].textContent).toBe("Nước sạch Vùng cao Bản Mây (Dự án mẫu)")

    // Right rail: Funding Box + sibling Recent/Top Donors card (zero nested .card .card)
    const sections = [...doc.querySelectorAll("section")]
    const hero = sections[0]
    expect(hero.querySelectorAll(".btn-primary")).toHaveLength(1)
    expect(hero.querySelector(".card .card")).toBeNull()

    const fundingBox = hero.querySelector("[data-demo-funding-box]")!
    expect(fundingBox.textContent).toContain("300.000.000 ₫")
    expect(fundingBox.textContent).toContain("100%")
    expect(fundingBox.textContent).toContain("Không giữ tiền · 0% phí")
    expect(fundingBox.textContent).not.toContain("0% giữ hộ tiền")
    expect(fundingBox.textContent).not.toContain("CSR 1:1")

    const donorsCard = hero.querySelector("[data-demo-donors-card]")!
    expect(donorsCard).not.toBeNull()
    const expectedTopDonor = getDemoTopDonors(DEMO_CAMPAIGN, 1)[0]
    expect(donorsCard.querySelector("[data-demo-top-donor-highlight]")?.textContent).toContain(expectedTopDonor.name)
    expect(donorsCard.querySelectorAll("[data-demo-recent-donors-list] > li")).toHaveLength(3)
    expect(donorsCard.querySelector("[data-demo-donors-view-all]")?.textContent?.trim()).toBe("Xem tất cả")
    expect(donorsCard.querySelector("[data-demo-donors-open-top]")?.textContent?.trim()).toBe("Top ủng hộ")

    // 4 clean consolidated tabs with default active tab = Câu chuyện (Story + Sticky TOC)
    const tabs = [...doc.querySelectorAll('[role="tab"]')]
    expect(tabs).toHaveLength(4)
    expect(tabs[0].textContent?.trim()).toBe("Câu chuyện")
    expect(tabs[0].getAttribute("aria-selected")).toBe("true")
    expect(tabs[1].textContent?.trim()).toBe("Ủng hộ thử")
    expect(tabs[2].textContent?.trim()).toBe("Thu chi")
    expect(tabs[3].textContent?.trim()).toBe("Báo cáo")
    expect(doc.querySelector("#demo-interactive-heading")?.textContent?.trim()).toBe("Minh bạch dự án")

    // Story panel & desktop Sticky TOC rendered immediately on default tab
    const storyPanel = doc.querySelector("[data-demo-story-panel]")!
    expect(storyPanel).not.toBeNull()
    const stickyToc = storyPanel.querySelector("[data-demo-story-toc]")!
    expect(stickyToc).not.toBeNull()
    expect(stickyToc.className).toContain("lg:sticky")
    expect(stickyToc.querySelectorAll("[data-demo-toc-link]")).toHaveLength(DEMO_CAMPAIGN.storySections.length)
    expect(storyPanel.querySelectorAll("[data-demo-story-section]")).toHaveLength(DEMO_CAMPAIGN.storySections.length)

    // Thumb-zone mobile CTA bar
    const mobileBar = doc.querySelector("[data-demo-mobile-cta]")!
    expect(mobileBar).not.toBeNull()
    expect(mobileBar.hasAttribute("data-action-bar")).toBe(true)

    // Strict semantic tokens, zero rounded-full, zero real bank BINs or EMVCo payloads
    expect(html).not.toMatch(/\b(?:bg|text|border)-(?:white|black|gray|slate|zinc|neutral|stone|emerald|green|orange)-/)
    expect(html).not.toContain("rounded-full")
    expect(html).not.toMatch(/000201/)
    expect(html).not.toMatch(/\b9704\d{2}\b/)
  })

  it("renders all 6 slugs cleanly with unique DOM IDs, sequential headings, and distinct Back/Give tabs", async () => {
    for (const slug of SAMPLE_CAMPAIGN_SLUGS) {
      const { html, doc } = await renderDemoSlugPage(slug)

      expect(doc.querySelector(`[data-demo-switcher-item="${slug}"]`)?.getAttribute("aria-current"), slug).toBe("page")
      expect(doc.querySelector("[data-demo-story-panel]"), slug).not.toBeNull()
      expect(doc.querySelector("[data-demo-donors-card]"), slug).not.toBeNull()
      expect(doc.querySelector(".card .card"), slug).toBeNull()

      const expectedCreateHref = buildCreateFromDemoHref(slug)
      const heroCreateLink = doc.querySelector<HTMLAnchorElement>("[data-demo-create-similar-cta]")
      const bottomCreateLink = doc.querySelector<HTMLAnchorElement>("[data-demo-bottom-create-cta]")
      const shareCaptionBtn = doc.querySelector<HTMLButtonElement>('[data-share-action="campaign-caption"]')
      expect(shareCaptionBtn, slug).not.toBeNull()
      expect(shareCaptionBtn?.textContent?.trim(), slug).toBe("Chép lời mời Zalo / FB")
      expect(shareCaptionBtn?.className, slug).toContain("btn-secondary")
      expect(shareCaptionBtn?.className, slug).not.toContain("btn-primary")
      expect(shareCaptionBtn?.className, slug).toContain("min-h-11")
      expect(shareCaptionBtn?.className, slug).toContain("print:hidden")
      expect(heroCreateLink?.textContent?.trim(), slug).toBe("Tạo chiến dịch giống mẫu này")
      expect(heroCreateLink?.getAttribute("href"), slug).toBe(expectedCreateHref)
      expect(heroCreateLink?.className, slug).toContain("min-h-11")
      expect(bottomCreateLink?.textContent?.trim(), slug).toBe("Tạo chiến dịch giống mẫu này")
      expect(bottomCreateLink?.getAttribute("href"), slug).toBe(expectedCreateHref)

      const tabs = [...doc.querySelectorAll('[role="tab"]')]
      expect(tabs, slug).toHaveLength(4)
      expect(
        tabs.map((t) => t.textContent?.trim()),
        slug
      ).toEqual(["Câu chuyện", "Ủng hộ thử", "Thu chi", "Báo cáo"])
      expect(doc.querySelector("[data-demo-progress-snapshot]"), slug).toBeNull()
      expect(html, slug).not.toContain("47 ngân hàng NAPAS")
      expect(html, slug).not.toContain("100% trên trình duyệt không tải lên máy chủ")
      expect(html, slug).not.toContain("0% giữ hộ tiền")
      expect(html, slug).not.toContain("Embed Widget 2.0")
      expect(doc.querySelector("[data-demo-funding-box]")?.textContent, slug).not.toContain("CSR 1:1")
      expect(doc.querySelector('section[aria-labelledby="demo-next-steps-heading"]')?.textContent, slug).not.toContain(
        "CSR 1:1"
      )

      const ids = Array.from(doc.querySelectorAll("[id]")).map((el) => el.id)
      expect(ids.length, slug).toBeGreaterThan(0)
      expect(new Set(ids).size, slug).toBe(ids.length)

      const headingLevels = Array.from(doc.querySelectorAll("h1, h2, h3, h4, h5, h6")).map((el) =>
        Number(el.tagName.slice(1))
      )
      expect(headingLevels[0], slug).toBe(1)
      for (let i = 1; i < headingLevels.length; i += 1) {
        expect(headingLevels[i] - headingLevels[i - 1], `${slug}:h-idx-${i}`).toBeLessThanOrEqual(1)
      }

      expect(html, slug).not.toMatch(
        /\b(?:bg|text|border)-(?:white|black|gray|slate|zinc|neutral|stone|emerald|green|orange)-/
      )
      expect(html, slug).not.toContain("rounded-full")
      expect(html, slug).not.toMatch(/000201/)
      expect(html, slug).not.toMatch(/\b9704\d{2}\b/)
    }
  })

  it("enforces Safe Mode when TINGEE_ENABLED_BANKS is unset and reflects enabled bank scope dynamically", async () => {
    // Safe Mode (default) — zero "<60 giây" promises and zero "47 ngân hàng NAPAS" jargon
    const safeMode = await renderDemoSlugPage("nuoc-sach-ban-may")
    const safeScope = safeMode.doc.querySelector("[data-demo-realtime-scope]")!
    expect(safeScope.className.split(/\s+/)).toContain("min-w-0")
    const safeScopeBadge = Array.from(safeScope.querySelectorAll("span")).find((el) =>
      el.textContent?.includes("Sao kê công khai · Ngân hàng Việt Nam")
    )
    expect(safeScopeBadge).toBeDefined()
    expect(safeScopeBadge!.className.split(/\s+/)).toEqual(
      expect.arrayContaining(["h-auto", "min-h-6", "py-0.5", "leading-snug", "max-w-full", "whitespace-normal"])
    )
    expect(safeScopeBadge!.className.split(/\s+/)).not.toContain("whitespace-nowrap")
    const organizerBadge = Array.from(safeMode.doc.querySelectorAll("header span")).find((el) =>
      el.textContent?.includes(DEMO_CAMPAIGN.overview.organizerKindLabel)
    )
    expect(organizerBadge).toBeDefined()
    expect(organizerBadge!.parentElement?.className.split(/\s+/)).toContain("min-w-0")
    expect(organizerBadge!.className.split(/\s+/)).toEqual(
      expect.arrayContaining(["h-auto", "min-h-6", "py-0.5", "leading-snug", "max-w-full", "whitespace-normal"])
    )
    expect(organizerBadge!.className.split(/\s+/)).not.toContain("whitespace-nowrap")
    expect(safeScope.textContent).toContain("Sao kê công khai · Ngân hàng Việt Nam")
    expect(safeScope.textContent).not.toContain("Đối soát tự động <60 giây")
    expect(safeScope.textContent).not.toContain("47 ngân hàng NAPAS")
    expect(safeMode.html).not.toContain("<60 giây")
    expect(safeMode.html).not.toMatch(/\b9704\d{2}\b/)

    // Single enabled bank (ACB = 970416) — concise pill "Tự cập nhật <60 giây", bank list tucked in InfoTip
    stubTingeeEnv({ configured: true, enabledBanks: "970416" })
    const singleBank = await renderDemoSlugPage("nuoc-sach-ban-may")
    const singleScope = singleBank.doc.querySelector("[data-demo-realtime-scope]")!
    expect(singleScope.textContent).toContain("Tự cập nhật <60 giây")
    expect(singleBank.html).not.toMatch(/\b9704\d{2}\b/)
    const singleMeta = await generateMetadata({ params: Promise.resolve({ slug: "nuoc-sach-ban-may" }) })
    expect(singleMeta.description).toContain("ngân hàng ACB")

    // Multi-bank enabled (ACB + Vietcombank = 970416,970436)
    stubTingeeEnv({ configured: true, enabledBanks: "970416,970436" })
    const multiBank = await renderDemoSlugPage("nuoc-sach-ban-may")
    const multiScope = multiBank.doc.querySelector("[data-demo-realtime-scope]")!
    expect(multiScope.textContent).toContain("Tự cập nhật <60 giây")
    expect(multiBank.html).not.toMatch(/\b9704\d{2}\b/)
    const multiMeta = await generateMetadata({ params: Promise.resolve({ slug: "nuoc-sach-ban-may" }) })
    expect(multiMeta.description).toContain("2 ngân hàng")
  })

  it("emits safeJsonLd-escaped WebPage/Project and BreadcrumbList JSON-LD with zero bank BIN or donor PII (DOS/Give#1153)", async () => {
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://give.vn")
    const { doc } = await renderDemoSlugPage("nuoc-sach-ban-may")
    const scripts = [...doc.querySelectorAll('script[type="application/ld+json"]')]
    expect(scripts).toHaveLength(2)

    const payloads = scripts.map((s) => JSON.parse(s.textContent ?? "null") as Record<string, unknown>)
    const webPage = payloads.find((p) => p["@type"] === "WebPage")
    const breadcrumb = payloads.find((p) => p["@type"] === "BreadcrumbList")

    expect(webPage).toMatchObject({
      "@context": "https://schema.org",
      "@type": "WebPage",
      name: DEMO_CAMPAIGN.overview.title,
      url: "https://give.vn/trai-nghiem/nuoc-sach-ban-may",
      image: "https://give.vn/trai-nghiem/nuoc-sach-ban-may/opengraph-image",
      inLanguage: "vi",
      mainEntity: {
        "@type": "Project",
        name: DEMO_CAMPAIGN.overview.title,
        url: "https://give.vn/trai-nghiem/nuoc-sach-ban-may",
      },
    })
    expect(breadcrumb).toMatchObject({
      "@context": "https://schema.org",
      "@type": "BreadcrumbList",
      itemListElement: [
        { "@type": "ListItem", position: 1, name: "Trang chủ", item: "https://give.vn/" },
        {
          "@type": "ListItem",
          position: 2,
          name: DEMO_CAMPAIGN.overview.title,
          item: "https://give.vn/trai-nghiem/nuoc-sach-ban-may",
        },
      ],
    })

    const rawJsonLd = scripts.map((s) => s.textContent ?? "").join("\n")
    expect(rawJsonLd).not.toContain("<script")
    expect(rawJsonLd).not.toMatch(/\b9704\d{2}\b/)
    expect(rawJsonLd).not.toContain("000201")
  })

  it("exposes a read-only Creator Press Kit preview on back sample campaigns and hides it on give samples (Give v142F, DOS/Give#1853)", async () => {
    for (const backSlug of ["ky-su-dai-viet", "lang-gom-cham"] as const) {
      const { doc } = await renderDemoSlugPage(backSlug)
      const pressKit = doc.querySelector<HTMLElement>("[data-crowdfunding-press-kit]")
      expect(pressKit, backSlug).not.toBeNull()
      expect(pressKit?.getAttribute("data-press-kit-variant"), backSlug).toBe("demo")
      expect(pressKit?.querySelector("[data-press-kit-demo-badge]"), backSlug).not.toBeNull()
      expect(pressKit?.querySelector("details[data-crowdfunding-press-kit-disclosure]"), backSlug).not.toBeNull()
      expect(pressKit?.textContent, backSlug).toContain("Bộ Press Kit & Kênh cộng đồng VN")
      expect(pressKit?.textContent, backSlug).toContain("0 đồng AI")
      expect(pressKit?.textContent, backSlug).not.toContain("\u2014")
    }

    for (const giveSlug of [
      "nuoc-sach-ban-may",
      "bua-com-vung-cao",
      "nhip-cau-dan-sinh",
      "anh-sang-hoc-duong",
    ] as const) {
      const { doc } = await renderDemoSlugPage(giveSlug)
      expect(doc.querySelector("[data-crowdfunding-press-kit]"), giveSlug).toBeNull()
    }
  })

  it("renders subtle backer safety guide link on back sample campaigns only and omits it on give charity samples (Give v142E, DOS/Give#1852)", async () => {
    for (const backSlug of ["ky-su-dai-viet", "lang-gom-cham"] as const) {
      const { doc } = await renderDemoSlugPage(backSlug)
      const guideLink = doc.querySelector<HTMLAnchorElement>("[data-backer-safety-guide-link]")
      expect(guideLink, backSlug).not.toBeNull()
      expect(guideLink?.getAttribute("href"), backSlug).toBe("/huong-dan/nguoi-ung-ho-goi-von")
      expect(guideLink?.textContent?.trim(), backSlug).toBe("Cách gọi vốn cộng đồng hoạt động an toàn?")
      expect(guideLink?.className, backSlug).toContain("min-h-11")
      expect(guideLink?.className, backSlug).toContain("print:hidden")
    }

    for (const giveSlug of [
      "nuoc-sach-ban-may",
      "bua-com-vung-cao",
      "nhip-cau-dan-sinh",
      "anh-sang-hoc-duong",
    ] as const) {
      const { doc } = await renderDemoSlugPage(giveSlug)
      expect(doc.querySelector("[data-backer-safety-guide-link]"), giveSlug).toBeNull()
    }
  })
})
