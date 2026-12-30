// @vitest-environment happy-dom
import { readFileSync } from "node:fs"
import { resolve } from "node:path"
import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it } from "vitest"

import { detectTextPiiKinds } from "@/lib/pii-guard"

import VietQrPosterStudioPage, { metadata } from "./page"

const FORBIDDEN_JARGON_REGEX = /\b(?:DOSafe|NAPAS\d*|EMVCo|QRIBFTTA)\b|DOS\s*Claw|CRC-16|CCITT-FALSE/i

function renderPosterStudioPage() {
  const html = renderToStaticMarkup(createElement(VietQrPosterStudioPage)).replace(/\u00a0/g, " ")
  const doc = new DOMParser().parseFromString(html, "text/html")
  return { html, doc }
}

describe("VietQrPosterStudioPage (/tao-poster-qr, DOS/Give#586)", () => {
  it("exports canonical Vietnamese metadata with explicit 1200x630 openGraph.images and twitter fields", () => {
    expect(metadata.title).toContain("Poster VietQR")
    expect(metadata.description).toContain("Nghị định 93/2021")
    expect(metadata.description).toContain("Khoản 2 Điều 8")
    expect(metadata.description).toContain("Nghị định 13/2023")
    expect(metadata.description).not.toContain("RAM")
    expect(metadata.description).not.toContain("Điều 7")
    expect(metadata.alternates?.canonical).toBe("/tao-poster-qr")
    expect(metadata.openGraph).toMatchObject({
      type: "website",
      siteName: "Give",
      locale: "vi_VN",
      url: "/tao-poster-qr",
      images: [
        {
          url: "/tao-poster-qr/opengraph-image",
          width: 1200,
          height: 630,
          alt: "Tạo Poster VietQR Minh Bạch · 47 ngân hàng tại Việt Nam · 100% cục bộ trên trình duyệt · Chuẩn Nghị định 93/2021",
        },
      ],
    })
    expect(metadata.twitter).toMatchObject({
      card: "summary_large_image",
      title: `${String(metadata.title)} · Give`,
      description: metadata.description,
      images: ["/tao-poster-qr/opengraph-image"],
    })
    expect(JSON.stringify(metadata)).not.toMatch(FORBIDDEN_JARGON_REGEX)
  })

  it("renders editorial hero, 3 trust pillars, mounted PosterStudioClient, contextual cross-links, and FAQPage JSON-LD", () => {
    const { html, doc } = renderPosterStudioPage()

    // Single H1
    const h1s = doc.querySelectorAll("h1")
    expect(h1s).toHaveLength(1)
    expect(h1s[0].textContent).toContain("Poster VietQR")

    // Max 1 .btn-primary per top-level section region
    const topSections = [...doc.body.children].filter((el) => el.tagName === "SECTION")
    expect(topSections.length).toBeGreaterThanOrEqual(5)
    for (const section of topSections) {
      expect(section.querySelectorAll(".btn-primary").length).toBeLessThanOrEqual(1)
    }

    // Mounted PosterStudioClient with privacy notice, demo warning, 4 presets, and SVG img preview
    expect(doc.querySelector("[data-poster-studio]")).not.toBeNull()
    expect(doc.querySelector("[data-privacy-notice]")).not.toBeNull()
    expect(doc.querySelector("[data-demo-warning]")).not.toBeNull()
    expect(doc.querySelectorAll("[data-poster-preset]")).toHaveLength(4)
    expect(doc.querySelector("[data-poster-preview-img]")?.getAttribute("src")).toMatch(
      /^data:image\/svg\+xml;charset=utf-8,/
    )

    // 3 trust pillars rendered in the pillars section (plain Vietnamese, zero engineering jargon or wrong Article 7)
    const pillarsSection = doc.querySelector("#nguyen-tac-minh-bach-poster")
    expect(pillarsSection).not.toBeNull()
    expect(pillarsSection?.querySelectorAll("ul > li")).toHaveLength(3)
    expect(pillarsSection?.textContent).toContain("Không giữ tiền")
    expect(pillarsSection?.textContent).toContain("Nghị định 93/2021")
    expect(pillarsSection?.textContent).toContain("Khoản 2 Điều 8")
    expect(pillarsSection?.textContent).toContain("thiên tai, dịch bệnh, sự cố")
    expect(pillarsSection?.textContent).toContain("Ban Vận động cấp tỉnh trở lên")
    expect(pillarsSection?.textContent).toContain("Nghị định 13/2023")
    expect(html).toContain("Khoản 2 Điều 8 Nghị định 93/2021/NĐ-CP")
    expect(html).toContain("Điểm a Khoản 1 Điều 9")
    expect(html).not.toContain("Điều 7")
    expect(doc.body.textContent ?? "").not.toMatch(/zero-custody/i)
    expect(doc.body.textContent ?? "").not.toContain("(RAM)")

    // Contextual cross-links at bottom (zero broken / legacy English links)
    const bottomSection = topSections[topSections.length - 1]
    expect(bottomSection.querySelectorAll(".btn-primary")).toHaveLength(1)
    expect(bottomSection.querySelector('.btn-primary[href="/tao-chien-dich"]')).not.toBeNull()
    for (const href of [
      "/tao-chien-dich",
      "/kiem-tra-sao-ke",
      "/nghi-dinh-93",
      "/du-toan",
      "/tro-ly",
      "/huong-dan/tao-poster-vietqr",
    ]) {
      expect(bottomSection.querySelector(`a[href="${href}"]`)).not.toBeNull()
    }
    expect(bottomSection.querySelector('a[href="/tro-ly"]')?.textContent).toContain("Hỏi Trợ lý Give")
    const posterGuideLink = bottomSection.querySelector('a[href="/huong-dan/tao-poster-vietqr"]')
    expect(posterGuideLink?.getAttribute("data-guide-deep-link")).toBe("tao-poster-vietqr")
    expect(posterGuideLink?.className).toContain("min-h-11")
    expect(posterGuideLink?.className).toContain("link")
    expect(posterGuideLink?.className).toContain("print:hidden")
    expect(posterGuideLink?.className).not.toContain("btn-primary")

    // WebApplication + BreadcrumbList + FAQPage JSON-LD via safeJsonLd & visible FAQ content in SSR HTML
    const jsonLdScripts = Array.from(doc.querySelectorAll('script[type="application/ld+json"]'))
    expect(jsonLdScripts).toHaveLength(3)
    const parsedJsonLds = jsonLdScripts.map((script) => {
      const raw = script.textContent ?? "{}"
      expect(detectTextPiiKinds(raw)).toEqual([])
      return JSON.parse(raw) as Record<string, unknown>
    })

    const webAppLd = parsedJsonLds.find((item) => item["@type"] === "WebApplication")
    expect(webAppLd).toMatchObject({
      "@context": "https://schema.org",
      "@type": "WebApplication",
      url: "https://give.vn/tao-poster-qr",
      operatingSystem: "Any",
      inLanguage: "vi",
      isAccessibleForFree: true,
      offers: { "@type": "Offer", price: "0", priceCurrency: "VND" },
      publisher: { "@type": "Organization", name: "Give", url: "https://give.vn" },
    })

    const breadcrumbLd = parsedJsonLds.find((item) => item["@type"] === "BreadcrumbList")
    expect(breadcrumbLd).toMatchObject({
      "@context": "https://schema.org",
      "@type": "BreadcrumbList",
      itemListElement: [
        { "@type": "ListItem", position: 1, name: "Trang chủ", item: "https://give.vn/" },
        {
          "@type": "ListItem",
          position: 2,
          name: "Tạo Poster VietQR minh bạch",
          item: "https://give.vn/tao-poster-qr",
        },
      ],
    })

    const jsonLd = parsedJsonLds.find((item) => item["@type"] === "FAQPage") as
      | {
          "@type"?: string
          mainEntity?: { name: string; acceptedAnswer?: { text: string } }[]
        }
      | undefined
    expect(jsonLd).toBeDefined()
    expect(jsonLd?.["@type"]).toBe("FAQPage")
    expect(jsonLd?.mainEntity?.length).toBeGreaterThanOrEqual(5)
    for (const item of jsonLd?.mainEntity ?? []) {
      expect(html).toContain(item.name)
      expect(html).toContain(item.acceptedAnswer?.text ?? "")
    }

    // Strict semantic tokens, zero rounded-full pills & zero nested .card .card
    const pageSource = readFileSync(resolve(__dirname, "page.tsx"), "utf8")
    expect(pageSource).not.toMatch(
      /\b(?:bg|text|border)-(?:white|black|gray|slate|zinc|neutral|stone|emerald|green|orange|red|blue|amber|yellow)-/
    )
    expect(html).not.toMatch(
      /\b(?:bg|text|border)-(?:white|black|gray|slate|zinc|neutral|stone|emerald|green|orange|red|blue|amber|yellow)-/
    )
    expect(pageSource).not.toContain("rounded-full")
    expect(html).not.toContain("rounded-full")
    expect(doc.querySelectorAll(".card .card")).toHaveLength(0)
  })

  it("declutters Hero and uses accessible InfoTip progressive disclosure across Studio intro and Trust Pillars (DOS/Give#697)", () => {
    const { doc } = renderPosterStudioPage()

    // Hero stays focused: print:hidden, mobile-first compact padding, 1 primary CTA to #studio-poster-qr, zero duplicate cross-links from bottom strip
    const topSections = [...doc.body.children].filter((el) => el.tagName === "SECTION")
    const heroSection = topSections[0]
    expect(heroSection.className.split(/\s+/)).toContain("print:hidden")
    const heroContainer = heroSection.querySelector(".container-page")
    expect(heroContainer?.className.split(/\s+/)).toEqual(expect.arrayContaining(["py-8", "sm:py-12", "lg:py-14"]))
    expect(heroSection.querySelector('.btn-primary[href="#studio-poster-qr"]')).not.toBeNull()
    for (const duplicateHref of ["/kiem-tra-sao-ke", "/nghi-dinh-93", "/tao-chien-dich", "/tro-ly"]) {
      expect(heroSection.querySelector(`a[href="${duplicateHref}"]`)).toBeNull()
    }

    // Hero, Studio intro & 3 Trust Pillars expose InfoTip toggletips with valid popover="auto" targets & descriptive aria-labels
    expect(doc.querySelector('[data-slot="infotip-trigger"][popovertarget="poster-hero-scope-info"]')).not.toBeNull()
    expect(doc.querySelector('[data-slot="infotip-trigger"][popovertarget="poster-studio-intro-info"]')).not.toBeNull()
    const pillarsSection = doc.querySelector("#nguyen-tac-minh-bach-poster")!
    const pillarTriggers = pillarsSection.querySelectorAll('[data-slot="infotip-trigger"]')
    expect(pillarTriggers).toHaveLength(3)

    const allTriggers = Array.from(doc.querySelectorAll<HTMLButtonElement>('[data-slot="infotip-trigger"]'))
    expect(allTriggers.length).toBeGreaterThanOrEqual(15)
    for (const trigger of allTriggers) {
      const targetId = trigger.getAttribute("popovertarget")
      expect(targetId).toBeTruthy()
      const label = (trigger.getAttribute("aria-label") ?? "").trim()
      expect(label.length).toBeGreaterThanOrEqual(8)
      expect(label).not.toMatch(/^[?i]$/i)
      expect(trigger.hasAttribute("aria-haspopup")).toBe(false)

      const popover = doc.getElementById(targetId!)
      expect(popover).not.toBeNull()
      expect(popover?.getAttribute("popover")).toBe("auto")
      expect(popover?.getAttribute("role")).toBe("tooltip")
      expect(popover?.textContent?.trim().length).toBeGreaterThan(0)
    }
  })

  it("maintains unique DOM IDs and sequential heading hierarchy without skipped levels", () => {
    const { doc } = renderPosterStudioPage()

    const ids = Array.from(doc.querySelectorAll("[id]")).map((el) => el.id)
    expect(ids.length).toBeGreaterThan(0)
    expect(new Set(ids).size).toBe(ids.length)

    const headingLevels = Array.from(doc.querySelectorAll("h1, h2, h3, h4, h5, h6")).map((el) =>
      Number(el.tagName.slice(1))
    )
    expect(headingLevels[0]).toBe(1)
    for (let i = 1; i < headingLevels.length; i += 1) {
      expect(headingLevels[i] - headingLevels[i - 1]).toBeLessThanOrEqual(1)
    }
  })

  it("uses plain everyday Vietnamese without vendor/protocol jargon across metadata, page copy, and JSON-LD (DOS/Give#1074)", () => {
    const { doc } = renderPosterStudioPage()
    const text = doc.body.textContent ?? ""
    const jsonLdText = Array.from(doc.querySelectorAll('script[type="application/ld+json"]'))
      .map((s) => s.textContent ?? "")
      .join(" ")

    expect(String(metadata.title ?? "")).not.toMatch(FORBIDDEN_JARGON_REGEX)
    expect(String(metadata.description ?? "")).not.toMatch(FORBIDDEN_JARGON_REGEX)
    expect(text).not.toMatch(FORBIDDEN_JARGON_REGEX)
    expect(jsonLdText).not.toMatch(FORBIDDEN_JARGON_REGEX)
    expect(text).toContain("Mã VietQR chuẩn ngân hàng Việt Nam")
    expect(text).toContain("hỗ trợ 47 ngân hàng tại Việt Nam")
  })

  it("wraps the hero badge cleanly on narrow mobile viewports without horizontal clipping (DOS/Give#1138, #1324)", () => {
    const { doc } = renderPosterStudioPage()
    const heroSection = [...doc.body.children].find((el) => el.tagName === "SECTION")
    const heroBadge = [...(heroSection?.querySelectorAll("span") ?? [])].find((el) =>
      el.textContent?.includes("Mã VietQR chuẩn ngân hàng Việt Nam · 100% trên trình duyệt")
    )
    expect(heroBadge).toBeDefined()
    expect(heroBadge!.parentElement?.className.split(/\s+/)).toContain("min-w-0")
    const badgeClasses = heroBadge!.className.split(/\s+/)
    expect(badgeClasses).toEqual(
      expect.arrayContaining(["h-auto", "min-h-7", "py-0.75", "max-w-full", "whitespace-normal"])
    )
    expect(badgeClasses).not.toContain("h-7")
    expect(badgeClasses).not.toContain("whitespace-nowrap")
  })
})
