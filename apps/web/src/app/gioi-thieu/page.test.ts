// @vitest-environment happy-dom
import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

vi.mock("server-only", () => ({}))

import { GIVE_CONTACT_EMAIL, GIVE_CONTACT_HREF } from "@/lib/contact"
import { ALL_LINKABLE_TINGEE_BANK_BINS } from "@/lib/tingee-public-copy"

import AboutPage, { ABOUT_FAQS, generateMetadata } from "./page"

const RAW_PALETTE_REGEX =
  /\b(?:bg|text|border)-(?:white|black|gray|slate|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-/

const BANNED_PLAIN_LANGUAGE_REGEX =
  /\bNAPAS\b|Tingee|DOSafe|DOS\s*Claw|\bESG\b|9 ngân hàng|CSV\/Excel|\.xlsx|PDF\/CSV\/Excel|CSV\/PDF|không giữ hộ tiền/i

const LEGACY_EN_ROUTES = new Set([
  "/about",
  "/terms",
  "/privacy",
  "/contact",
  "/campaigns",
  "/demo",
  "/transparency",
  "/for-organizers",
  "/for-sponsors",
])

function renderAboutPage() {
  const html = renderToStaticMarkup(createElement(AboutPage)).replace(/\u00a0/g, " ")
  const doc = new DOMParser().parseFromString(html, "text/html")
  return { html, doc }
}

beforeEach(() => {
  // CI sets NEXT_PUBLIC_SITE_URL for every job; tests opt in to an origin explicitly.
  vi.stubEnv("NEXT_PUBLIC_SITE_URL", "")
  vi.stubEnv("TINGEE_CLIENT_ID", "")
  vi.stubEnv("TINGEE_SECRET_TOKEN", "")
  vi.stubEnv("TINGEE_ENABLED_BANKS", "")
})

afterEach(() => {
  vi.unstubAllEnvs()
})

describe("AboutPage (/gioi-thieu, DOS/Give#544, UX Wave 6A DOS/Give#1084)", () => {
  it("generates runtime-accurate canonical, OpenGraph, and Twitter card metadata in plain Vietnamese across Tingee states (DOS/Give#886, #1084, Give v109D, DOS/Give#1483)", () => {
    const expectedOgImages = [
      {
        url: "/gioi-thieu/opengraph-image",
        width: 1200,
        height: 630,
        alt: "Giới thiệu Give — Nền tảng gây quỹ minh bạch 0% phí, không giữ tiền · Give",
      },
    ]

    const safeMeta = generateMetadata()
    expect(safeMeta.title).toBe("Giới thiệu Give — Nền tảng gây quỹ minh bạch không giữ tiền")
    expect(safeMeta.description).toContain("không giữ tiền")
    expect(safeMeta.description).toContain("0% phí nền tảng")
    expect(safeMeta.description).toContain("hầu hết ngân hàng Việt Nam")
    expect(safeMeta.description).toContain("file sao kê ngân hàng")
    expect(safeMeta.description).not.toMatch(BANNED_PLAIN_LANGUAGE_REGEX)
    expect(safeMeta.description).not.toContain("dưới 60 giây")
    expect(safeMeta.description).not.toContain("15 ngân hàng")
    expect(safeMeta.description).not.toMatch(/\b5 ngân hàng\b/)
    expect(safeMeta.alternates?.canonical).toBe("/gioi-thieu")
    expect(safeMeta.openGraph).toMatchObject({
      type: "website",
      siteName: "Give",
      locale: "vi_VN",
      title: "Giới thiệu Give — Nền tảng gây quỹ minh bạch không giữ tiền · Give",
      description: safeMeta.description,
      url: "/gioi-thieu",
      images: expectedOgImages,
    })
    expect(safeMeta.twitter).toMatchObject({
      card: "summary_large_image",
      title: "Giới thiệu Give — Nền tảng gây quỹ minh bạch không giữ tiền · Give",
      description: safeMeta.description,
      images: ["/gioi-thieu/opengraph-image"],
    })
    expect(JSON.stringify(safeMeta)).not.toMatch(BANNED_PLAIN_LANGUAGE_REGEX)

    // ACB-only Prod default
    vi.stubEnv("TINGEE_CLIENT_ID", "client_prod")
    vi.stubEnv("TINGEE_SECRET_TOKEN", "secret_prod")
    const acbMeta = generateMetadata()
    expect(acbMeta.description).toContain("dưới 60 giây cho ngân hàng ACB")
    expect(acbMeta.description).not.toContain("15 ngân hàng")
    expect(acbMeta.description).not.toMatch(BANNED_PLAIN_LANGUAGE_REGEX)
    expect(acbMeta.openGraph).toMatchObject({
      images: expectedOgImages,
    })
    expect(acbMeta.twitter).toMatchObject({
      card: "summary_large_image",
      description: acbMeta.description,
      images: ["/gioi-thieu/opengraph-image"],
    })

    // Full 15-bank rollout
    vi.stubEnv("TINGEE_ENABLED_BANKS", ALL_LINKABLE_TINGEE_BANK_BINS.join(","))
    const fullMeta = generateMetadata()
    expect(fullMeta.description).toContain("dưới 60 giây cho 15 ngân hàng")
    expect(fullMeta.description).toContain("hầu hết ngân hàng Việt Nam")
    expect(fullMeta.description).not.toMatch(BANNED_PLAIN_LANGUAGE_REGEX)
    expect(fullMeta.openGraph).toMatchObject({
      images: expectedOgImages,
    })
    expect(fullMeta.twitter).toMatchObject({
      card: "summary_large_image",
      description: fullMeta.description,
      images: ["/gioi-thieu/opengraph-image"],
    })
  })

  it("covers zero-custody, 0% fee, Give & Back modes, 15 realtime banks, plain-Vietnamese bank & CSR copy, Decree 93, DOS Labs Vietnam, and editorial cross-links", () => {
    vi.stubEnv("TINGEE_CLIENT_ID", "client_prod")
    vi.stubEnv("TINGEE_SECRET_TOKEN", "secret_prod")
    vi.stubEnv("TINGEE_ENABLED_BANKS", ALL_LINKABLE_TINGEE_BANK_BINS.join(","))
    const { doc } = renderAboutPage()
    const text = doc.body.textContent ?? ""

    expect(text).toContain("Give không giữ tiền")
    expect(text).toContain("VietQR")
    expect(text).toContain("0% phí nền tảng")
    expect(text).toContain("Give — Từ thiện linh hoạt")
    expect(text).toContain("Back — Dự án sáng tạo")
    expect(text).toContain("chỉ thu khi đạt đủ 100% mục tiêu")
    expect(text).toContain("chỉ phân tích tạm thời, không lưu ảnh trên máy chủ")
    expect(text).toContain("Nghị định 93/2021")
    expect(text).toContain("DOS Labs Vietnam")
    expect(text).toContain("hầu hết ngân hàng Việt Nam")
    expect(text).toContain("file sao kê ngân hàng")
    expect(text).toContain("báo cáo minh bạch cho doanh nghiệp")
    expect(text).toContain("dưới 60 giây cho 15 ngân hàng")
    expect(text).toContain("đối soát chéo chống trùng")
    expect(text).not.toContain("Give chỉ tiếp nhận sao kê ngân hàng")
    expect(text).not.toMatch(/\b5 ngân hàng\b/)
    expect(text).not.toContain("5 mẫu sao kê")
    expect(text).not.toContain("9 ngân hàng phổ biến")

    for (const bank of [
      "MB Bank",
      "Vietcombank",
      "BIDV",
      "ACB",
      "Techcombank",
      "VPBank",
      "TPBank",
      "VietinBank",
      "Sacombank",
      "PGBank",
      "Co-opBank",
      "MBBank",
      "Vietcombank (cá nhân)",
      "OCB",
      "VPBank (cá nhân)",
      "Agribank",
      "VIB",
      "MSB",
      "HDBank",
      "ShinhanBank",
    ]) {
      expect(text).toContain(bank)
    }

    // Required canonical Vietnamese cross-links.
    for (const href of [
      "/trai-nghiem",
      "/minh-bach",
      "/kiem-tra-sao-ke",
      "/kiem-tra",
      "/tao-chien-dich",
      "/nghi-dinh-93",
      "/don-vi-to-chuc",
      "/doanh-nghiep",
      "/dieu-khoan",
      "/bao-mat",
      "/lien-he",
    ]) {
      const link = doc.querySelector(`a[href="${href}"]`)
      expect(link, `Expected link to ${href}`).not.toBeNull()
      expect(link?.className).toContain("min-h-11")
    }

    // Contact email uses centralized lib/contact constant.
    const mailto = doc.querySelector(`a[href="${GIVE_CONTACT_HREF}"]`)
    expect(mailto?.textContent?.trim()).toBe(GIVE_CONTACT_EMAIL)

    // Press & community fact sheet kit mounts cleanly with collapsed <details> preview (Give v116E, DOS/Give#1559).
    const pressKit = doc.querySelector("#dos-labs [data-about-press-kit]")!
    expect(pressKit).not.toBeNull()
    expect(pressKit.className).toContain("print:hidden")
    expect(pressKit.querySelector("details[data-about-press-kit-details]")?.hasAttribute("open")).toBe(false)
    expect(pressKit.querySelector("[data-about-press-kit-preview]")?.textContent).toContain(
      "Không giữ tiền · 0% phí nền tảng"
    )
    expect(pressKit.querySelector("[data-about-press-kit-preview]")?.textContent).toContain("< 60 giây")
    expect(pressKit.querySelector("[data-export-about-fact-card]")?.className).toContain("min-h-11")
    expect(pressKit.querySelector("[data-about-press-kit-copy-wrap] button")?.className).toContain("min-h-11")

    // FAQ accordion renders all curated About FAQs.
    const faqSection = doc.querySelector("#hoi-dap-gioi-thieu")!
    expect(faqSection).not.toBeNull()
    expect(faqSection.querySelectorAll('[data-slot="accordion-trigger"]')).toHaveLength(ABOUT_FAQS.length)
  })

  it("renders truthful Safe Mode, ACB-only (1 bank), and partial copy on /gioi-thieu without jargon (DOS/Give#886, #1084)", () => {
    // Safe Mode: statement-only for most Vietnamese banks; zero <60s or 15-bank claims
    const safe = renderAboutPage()
    const safeText = safe.doc.body.textContent ?? ""
    expect(safeText).toContain("hầu hết ngân hàng Việt Nam")
    expect(safeText).toContain("file sao kê ngân hàng")
    expect(safeText).not.toMatch(BANNED_PLAIN_LANGUAGE_REGEX)
    expect(safeText).not.toContain("dưới 60 giây")
    expect(safeText).not.toContain("15 ngân hàng")
    expect(safe.doc.querySelector("#about-pillar-banks-info")?.textContent).not.toContain("dưới 60 giây")
    expect(safe.doc.querySelector("#about-supported-banks-info")?.textContent).not.toContain("dưới 60 giây")
    expect(safe.doc.querySelector("[data-about-press-kit-preview]")?.textContent).toContain(
      "Không giữ tiền · 0% phí nền tảng"
    )
    expect(safe.doc.querySelector("[data-about-press-kit-preview]")?.textContent).not.toContain("< 60 giây")
    expect(safe.doc.querySelector("[data-about-press-kit-preview]")?.textContent).not.toContain("tự động")

    // ACB-only Prod default
    vi.stubEnv("TINGEE_CLIENT_ID", "client_prod")
    vi.stubEnv("TINGEE_SECRET_TOKEN", "secret_prod")
    const acb = renderAboutPage()
    const acbText = acb.doc.body.textContent ?? ""
    expect(acbText).toContain("dưới 60 giây cho ngân hàng ACB")
    expect(acbText).not.toContain("15 ngân hàng")
    expect(acbText).not.toMatch(BANNED_PLAIN_LANGUAGE_REGEX)
    expect(acbText).not.toMatch(/tài khoản định danh|\bVA\b|ShinhanBank|Co-opBank|PGBank/)

    // Partial rollout (3 banks)
    vi.stubEnv("TINGEE_ENABLED_BANKS", "970416,970423,970432")
    const partial = renderAboutPage()
    const partialText = partial.doc.body.textContent ?? ""
    expect(partialText).toContain("dưới 60 giây cho 3 ngân hàng")
    expect(partialText).not.toContain("15 ngân hàng")
    expect(partialText).not.toMatch(BANNED_PLAIN_LANGUAGE_REGEX)
  })

  it("enforces plain-language guard, DESIGN.md, progressive disclosure InfoTips, canonical links, heading outline, unique IDs, and valid FAQPage JSON-LD", () => {
    vi.stubEnv("TINGEE_CLIENT_ID", "client_prod")
    vi.stubEnv("TINGEE_SECRET_TOKEN", "secret_prod")
    vi.stubEnv("TINGEE_ENABLED_BANKS", ALL_LINKABLE_TINGEE_BANK_BINS.join(","))
    const meta = generateMetadata()
    const { html, doc } = renderAboutPage()

    // Single H1 and sequential heading levels.
    expect(doc.querySelectorAll("h1")).toHaveLength(1)
    const hero = doc.querySelector("section")!
    const heroBadge = Array.from(hero.querySelectorAll("span")).find((el) =>
      el.textContent?.includes("Giới thiệu Give · DOS Labs Vietnam")
    )
    expect(heroBadge).toBeDefined()
    expect(heroBadge!.parentElement?.className.split(/\s+/)).toContain("min-w-0")
    expect(heroBadge!.className.split(/\s+/)).toEqual(
      expect.arrayContaining(["h-auto", "min-h-6", "py-0.5", "leading-snug", "max-w-full", "whitespace-normal"])
    )
    expect(heroBadge!.className.split(/\s+/)).not.toContain("whitespace-nowrap")
    const headingLevels = Array.from(doc.querySelectorAll("h1, h2, h3, h4, h5, h6")).map((el) =>
      Number(el.tagName.slice(1))
    )
    expect(headingLevels[0]).toBe(1)
    for (let i = 1; i < headingLevels.length; i += 1) {
      expect(headingLevels[i] - headingLevels[i - 1]).toBeLessThanOrEqual(1)
    }

    // Unique DOM IDs.
    const ids = Array.from(doc.querySelectorAll("[id]")).map((el) => el.id)
    expect(ids.length).toBeGreaterThan(0)
    expect(new Set(ids).size).toBe(ids.length)

    // Max 1 primary CTA per section.
    for (const section of Array.from(doc.querySelectorAll("section"))) {
      expect(section.querySelectorAll(".btn-primary").length).toBeLessThanOrEqual(1)
    }

    // Zero raw palette classes, zero rounded-full pills, zero nested bordered cards.
    expect(html).not.toMatch(RAW_PALETTE_REGEX)
    expect(html).not.toContain("rounded-full")
    expect(doc.querySelector(".card .card")).toBeNull()

    // Multi-column card grids use CSS subgrid for baseline alignment (DOS/Give#602).
    const pillarItems = Array.from(doc.querySelectorAll("#kien-truc ul > li"))
    expect(pillarItems).toHaveLength(3)
    for (const item of pillarItems) {
      expect(item.className.split(/\s+/)).toEqual(
        expect.arrayContaining(["grid", "row-span-3", "grid-rows-subgrid", "gap-y-0"])
      )
    }
    const modeCards = Array.from(doc.querySelectorAll("#hai-hinh-thuc > div.grid > div"))
    expect(modeCards).toHaveLength(2)
    for (const card of modeCards) {
      expect(card.className.split(/\s+/)).toEqual(
        expect.arrayContaining(["grid", "row-span-4", "grid-rows-subgrid", "gap-y-0"])
      )
    }
    const exploreItems = Array.from(doc.querySelectorAll("#cong-cu-minh-bach ul > li"))
    expect(exploreItems).toHaveLength(6)
    for (const item of exploreItems) {
      expect(item.className.split(/\s+/)).toEqual(
        expect.arrayContaining(["grid", "row-span-4", "grid-rows-subgrid", "gap-y-0"])
      )
    }
    const toolsSection = doc.querySelector("#cong-cu-minh-bach")!
    expect(toolsSection.querySelector('a[href="/kiem-tra-sao-ke"]')).not.toBeNull()
    expect(toolsSection.querySelector('a[href="/kiem-tra"]')).not.toBeNull()
    expect(toolsSection.querySelector('a[href="/tao-chien-dich"]')).not.toBeNull()
    expect(toolsSection.textContent).toContain("không tự ghi đè")
    expect(toolsSection.textContent).toContain("Nghị định 13")

    // Progressive disclosure InfoTips on architecture pillars, mode cards, and tools (DESIGN.md Rule 4).
    for (const tipId of [
      "#about-pillar-direct-info",
      "#about-pillar-fee-info",
      "#about-pillar-banks-info",
      "#about-mode-give-info",
      "#about-mode-back-info",
      "#about-supported-banks-info",
      "#about-tool-ai-checker-info",
      "#about-tool-ai-assistant-info",
    ]) {
      expect(doc.querySelector(tipId)?.getAttribute("data-slot")).toBe("infotip-popover")
    }
    for (const trigger of Array.from(doc.querySelectorAll<HTMLButtonElement>('[data-slot="infotip-trigger"]'))) {
      const label = trigger.getAttribute("aria-label")?.trim() ?? ""
      expect(label.length).toBeGreaterThan(10)
      expect(label).not.toMatch(/^[?i]$/i)
    }

    // Zero banned jargon across rendered HTML, visible body text, metadata, and JSON-LD.
    expect(html).not.toMatch(
      /zero-custody|append-only|all-or-nothing|webhook|HMAC-SHA512|sub-merchant|Master Merchant/i
    )
    for (const copy of [
      doc.body.textContent ?? "",
      String(meta.title ?? ""),
      String(meta.description ?? ""),
      doc.querySelector('script[type="application/ld+json"]')?.textContent ?? "",
    ]) {
      expect(copy).not.toMatch(BANNED_PLAIN_LANGUAGE_REGEX)
      expect(copy).not.toMatch(
        /zero-custody|append-only|all-or-nothing|webhook|HMAC-SHA512|sub-merchant|Master Merchant|\bRAM\b|\bBigInt\b/i
      )
    }

    // Zero legacy English internal links.
    for (const a of Array.from(doc.querySelectorAll("a[href]"))) {
      const href = a.getAttribute("href") ?? ""
      const basePath = href.split("#")[0]
      expect(LEGACY_EN_ROUTES.has(basePath), `Unexpected legacy route ${href}`).toBe(false)
    }

    // Valid FAQPage JSON-LD.
    const scripts = doc.querySelectorAll('script[type="application/ld+json"]')
    expect(scripts).toHaveLength(1)
    const parsed = JSON.parse(scripts[0].textContent ?? "")
    expect(parsed["@context"]).toBe("https://schema.org")
    expect(parsed["@type"]).toBe("FAQPage")
    expect(parsed.mainEntity).toHaveLength(ABOUT_FAQS.length)
    expect(parsed.mainEntity[0].name).toBe(ABOUT_FAQS[0].question)
    expect(parsed.mainEntity[0].acceptedAnswer.text).toContain("dưới 60 giây cho 15 ngân hàng")
    expect(parsed.mainEntity[0].acceptedAnswer.text).not.toContain("Give chỉ tiếp nhận sao kê ngân hàng")
  })
})

describe("AboutPage structured data (Give v114E, DOS/Give#1539)", () => {
  it("emits FAQPage + AboutPage + BreadcrumbList JSON-LD on the canonical origin and omits origin-dependent markup when the origin is unset or invalid", () => {
    const readJsonLd = () => {
      const { doc } = renderAboutPage()
      const scripts = Array.from(doc.querySelectorAll('script[type="application/ld+json"]'))
      return { items: scripts.map((el) => JSON.parse(el.textContent ?? "")) }
    }

    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://www.give.vn")
    const { items } = readJsonLd()
    expect(items.map((item) => item["@type"])).toEqual(["FAQPage", "AboutPage", "BreadcrumbList"])
    expect(items[1]).toMatchObject({
      "@context": "https://schema.org",
      name: generateMetadata().title,
      url: "https://give.vn/gioi-thieu",
      inLanguage: "vi",
      isPartOf: { "@type": "WebSite", name: "Give", url: "https://give.vn" },
      publisher: { "@type": "Organization", name: "Give", url: "https://give.vn" },
    })
    expect(items[1].description).toContain("Give.vn")
    expect(items[1].description).not.toContain("đã ẩn")
    expect(items.at(-1)).toStrictEqual({
      "@context": "https://schema.org",
      "@type": "BreadcrumbList",
      itemListElement: [
        { "@type": "ListItem", position: 1, name: "Trang chủ", item: "https://give.vn/" },
        { "@type": "ListItem", position: 2, name: "Giới thiệu", item: "https://give.vn/gioi-thieu" },
      ],
    })

    for (const badOrigin of ["", "not a url", "javascript:alert(1)"]) {
      vi.stubEnv("NEXT_PUBLIC_SITE_URL", badOrigin)
      expect(
        readJsonLd().items.map((item) => item["@type"]),
        badOrigin
      ).toEqual(["FAQPage"])
    }
  })
})
