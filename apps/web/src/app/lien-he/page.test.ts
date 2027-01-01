// @vitest-environment happy-dom
import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { GIVE_CONTACT_EMAIL, GIVE_CONTACT_HREF } from "@/lib/contact"

import ContactPage, { CONTACT_FAQS, metadata } from "./page"

const RAW_PALETTE_REGEX =
  /\b(?:bg|text|border)-(?:white|black|gray|slate|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-/

const BANNED_PLAIN_LANGUAGE_REGEX = /\bNAPAS\b|Tingee|DOSafe|DOS\s*Claw|\bESG\b|9 ngân hàng|CSV\/PDF|CSV\/Excel|\.xlsx/i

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

function renderContactPage() {
  const html = renderToStaticMarkup(createElement(ContactPage)).replace(/\u00a0/g, " ")
  const doc = new DOMParser().parseFromString(html, "text/html")
  return { html, doc }
}

beforeEach(() => {
  // CI sets NEXT_PUBLIC_SITE_URL for every job; tests opt in to an origin explicitly.
  vi.stubEnv("NEXT_PUBLIC_SITE_URL", "")
})

afterEach(() => {
  vi.unstubAllEnvs()
})

describe("ContactPage (/lien-he, DOS/Give#544, UX Wave 6A DOS/Give#1084)", () => {
  it("exports canonical and OpenGraph metadata in plain Vietnamese", () => {
    expect(metadata.title).toBe("Liên hệ & Hỗ trợ")
    expect(metadata.description).toContain(GIVE_CONTACT_EMAIL)
    expect(String(metadata.description ?? "")).not.toMatch(BANNED_PLAIN_LANGUAGE_REGEX)
    expect(metadata.alternates?.canonical).toBe("/lien-he")
    expect(metadata.openGraph).toMatchObject({
      type: "website",
      siteName: "Give",
      locale: "vi_VN",
      title: "Liên hệ & Hỗ trợ · Give",
      url: "/lien-he",
      images: [
        {
          url: "/opengraph-image",
          width: 1200,
          height: 630,
          alt: "Liên hệ & Hỗ trợ · Give",
        },
      ],
    })
    expect(metadata.twitter).toMatchObject({
      card: "summary_large_image",
      images: ["/opengraph-image"],
    })
  })

  it("opens with a 3-intent routing strip above channels, renders official contact email, 4 support channels, concise urgent fraud reporting, quick partner routing, and FAQ accordion", () => {
    const { doc } = renderContactPage()
    const text = doc.body.textContent ?? ""

    // Hero has 1 primary mailto CTA using GIVE_CONTACT_HREF and wraps its eyebrow badge on narrow phones (DOS/Give#1324).
    const hero = doc.querySelector("section")!
    expect(hero.querySelectorAll(".btn-primary")).toHaveLength(1)
    const heroBadge = Array.from(hero.querySelectorAll("span")).find((el) =>
      el.textContent?.includes("Liên hệ chính thức · Give.vn")
    )
    expect(heroBadge).toBeDefined()
    expect(heroBadge!.parentElement?.className.split(/\s+/)).toContain("min-w-0")
    expect(heroBadge!.className.split(/\s+/)).toEqual(
      expect.arrayContaining(["h-auto", "min-h-6", "py-0.5", "leading-snug", "max-w-full", "whitespace-normal"])
    )
    expect(heroBadge!.className.split(/\s+/)).not.toContain("whitespace-nowrap")
    const primaryEmailCta = hero.querySelector(`.btn-primary[href="${GIVE_CONTACT_HREF}"]`)
    expect(primaryEmailCta?.textContent).toContain(GIVE_CONTACT_EMAIL)

    // Scannable 3-intent routing strip appears above #kenh-lien-he.
    const intentSection = doc.querySelector("#chon-nhanh-nhu-cau")!
    const channelsSection = doc.querySelector("#kenh-lien-he")!
    expect(intentSection).not.toBeNull()
    expect(channelsSection).not.toBeNull()
    expect(intentSection.compareDocumentPosition(channelsSection) & Node.DOCUMENT_POSITION_FOLLOWING).toBeGreaterThan(0)
    const intentLinks = Array.from(intentSection.querySelectorAll("nav a[href]"))
    expect(intentLinks).toHaveLength(3)
    expect(intentSection.textContent).toContain("Người ủng hộ")
    expect(intentSection.textContent).toContain("Tổ chức gây quỹ")
    expect(intentSection.textContent).toContain("Báo cáo khẩn cấp")
    for (const link of intentLinks) {
      expect(link.className).toContain("min-h-11")
      const targetId = (link.getAttribute("href") ?? "").replace(/^#/, "")
      expect(doc.getElementById(targetId), `Expected anchor target #${targetId}`).not.toBeNull()
    }

    // 4 structured channels in #kenh-lien-he with plain-Vietnamese copy.
    expect(channelsSection.querySelectorAll("ul > li")).toHaveLength(4)
    expect(channelsSection.textContent).toContain("Hỗ trợ người ủng hộ")
    expect(channelsSection.textContent).toContain("Tư vấn Tổ chức & CLB mở chiến dịch")
    expect(channelsSection.textContent).toContain("hầu hết ngân hàng Việt Nam")
    expect(channelsSection.textContent).toContain("báo cáo minh bạch cho doanh nghiệp")
    expect(channelsSection.textContent).not.toContain("9 ngân hàng")
    expect(channelsSection.textContent).not.toContain("5 ngân hàng")
    expect(channelsSection.textContent).toContain("Hợp tác tài trợ đối ứng CSR doanh nghiệp")
    expect(channelsSection.textContent).toContain("Báo chí, Truyền thông")
    expect(channelsSection.querySelector('a[href="/don-vi-to-chuc"]')?.className).toContain("min-h-11")
    expect(channelsSection.querySelector('a[href="/doanh-nghiep"]')?.className).toContain("min-h-11")

    // Urgent abuse / fraud reporting section with concise 3-step ordered list and [BÁO CÁO VI PHẠM] instructions.
    const abuseSection = doc.querySelector("#bao-cao-vi-pham")!
    expect(abuseSection).not.toBeNull()
    expect(abuseSection.textContent).toContain("[BÁO CÁO VI PHẠM]")
    expect(abuseSection.querySelectorAll("ol > li")).toHaveLength(3)
    const abuseMailto = abuseSection.querySelector(`a[href^="${GIVE_CONTACT_HREF}?subject="]`)
    expect(abuseMailto).not.toBeNull()
    expect(abuseMailto?.className).toContain("min-h-11")
    expect(decodeURIComponent(abuseMailto?.getAttribute("href") ?? "")).toContain("[BÁO CÁO VI PHẠM]")

    // Quick-routing section to organizer & sponsor inquiry forms.
    const routingSection = doc.querySelector("#dang-ky-nhanh")!
    expect(routingSection).not.toBeNull()
    expect(routingSection.querySelector('a[href="/don-vi-to-chuc#dang-ky"]')?.className).toContain("min-h-11")
    expect(routingSection.querySelector('a[href="/doanh-nghiep#dang-ky"]')?.className).toContain("min-h-11")

    // Never leaks legacy or foreign contact addresses.
    expect(text).not.toContain("help@dos.me")
    expect(text).not.toContain("support@give.vn")

    // FAQ accordion renders all curated Contact FAQs.
    const faqSection = doc.querySelector("#hoi-dap-lien-he")!
    expect(faqSection).not.toBeNull()
    expect(faqSection.querySelectorAll('[data-slot="accordion-trigger"]')).toHaveLength(CONTACT_FAQS.length)
  })

  it("enforces plain-language guard, DESIGN.md, canonical links, sequential headings, unique IDs, and valid FAQPage JSON-LD", () => {
    const { html, doc } = renderContactPage()

    expect(doc.querySelectorAll("h1")).toHaveLength(1)
    const headingLevels = Array.from(doc.querySelectorAll("h1, h2, h3, h4, h5, h6")).map((el) =>
      Number(el.tagName.slice(1))
    )
    expect(headingLevels[0]).toBe(1)
    for (let i = 1; i < headingLevels.length; i += 1) {
      expect(headingLevels[i] - headingLevels[i - 1]).toBeLessThanOrEqual(1)
    }

    const ids = Array.from(doc.querySelectorAll("[id]")).map((el) => el.id)
    expect(ids.length).toBeGreaterThan(0)
    expect(new Set(ids).size).toBe(ids.length)

    for (const section of Array.from(doc.querySelectorAll("section"))) {
      expect(section.querySelectorAll(".btn-primary").length).toBeLessThanOrEqual(1)
    }

    expect(html).not.toMatch(RAW_PALETTE_REGEX)
    expect(html).not.toContain("rounded-full")
    expect(doc.querySelector(".card .card")).toBeNull()

    // Zero banned jargon across rendered body text, metadata, and JSON-LD.
    for (const copy of [
      doc.body.textContent ?? "",
      String(metadata.title ?? ""),
      String(metadata.description ?? ""),
      doc.querySelector('script[type="application/ld+json"]')?.textContent ?? "",
    ]) {
      expect(copy).not.toMatch(BANNED_PLAIN_LANGUAGE_REGEX)
    }

    for (const a of Array.from(doc.querySelectorAll("a[href]"))) {
      const href = a.getAttribute("href") ?? ""
      if (href.startsWith("mailto:") || href.startsWith("#")) continue
      const basePath = href.split("#")[0]
      expect(LEGACY_EN_ROUTES.has(basePath), `Unexpected legacy route ${href}`).toBe(false)
    }

    // Valid FAQPage JSON-LD.
    const scripts = doc.querySelectorAll('script[type="application/ld+json"]')
    expect(scripts).toHaveLength(1)
    const parsed = JSON.parse(scripts[0].textContent ?? "")
    expect(parsed["@context"]).toBe("https://schema.org")
    expect(parsed["@type"]).toBe("FAQPage")
    expect(parsed.mainEntity).toHaveLength(CONTACT_FAQS.length)
    expect(parsed.mainEntity[0].name).toBe(CONTACT_FAQS[0].question)
  })

  it("emits static route-scoped A4 portrait print CSS, hides quick-jump/CTA/routing chrome, and keeps official email, channels, abuse reporting steps & FAQs crisp (Give v98D, DOS/Give#1337)", () => {
    const { html, doc } = renderContactPage()

    const root = doc.querySelector("[data-contact-page-root]")
    expect(root).not.toBeNull()
    const styleEl = root?.querySelector("style[data-contact-page-print-css]")
    expect(styleEl).not.toBeNull()
    const css = styleEl?.textContent ?? ""

    expect(css).toContain("@page { size: A4 portrait; margin: 14mm 12mm 16mm 12mm; }")
    expect(css).toContain("@media print {")
    expect(css).toContain("[data-contact-page-root]")
    expect(css).toContain("background: #ffffff !important;")
    expect(css).toContain("color: #111827 !important;")
    expect(css).toContain("color-scheme: light;")
    expect(css).toContain("-webkit-print-color-adjust: exact;")
    expect(css).toContain("print-color-adjust: exact;")
    expect(css).toContain("display: table-header-group;")
    expect(css).toContain("display: table-footer-group;")
    expect(css).toContain("break-after: avoid;")
    expect(css).toContain("break-inside: avoid;")
    expect(css).toContain("break-inside: auto !important;")
    expect(css).toContain('[data-contact-page-root] [data-slot="accordion"]')
    expect(css).toContain("overflow: visible !important;")

    // Interactive CTAs, 3-intent jump nav, channel action links, abuse email button, quick-registration cards, and related links carry print:hidden
    expect(doc.querySelector("[data-contact-hero-actions]")?.getAttribute("class")).toContain("print:hidden")
    expect(doc.querySelector("section#chon-nhanh-nhu-cau")?.getAttribute("class")).toContain("print:hidden")
    expect(doc.querySelector("[data-contact-abuse-cta]")?.getAttribute("class")).toContain("print:hidden")
    expect(doc.querySelector("section#dang-ky-nhanh")?.getAttribute("class")).toContain("print:hidden")
    expect(doc.querySelector("[data-contact-related-links]")?.getAttribute("class")).toContain("print:hidden")
    const channelActions = Array.from(doc.querySelectorAll("[data-contact-channel-action]"))
    expect(channelActions).toHaveLength(4)
    for (const action of channelActions) {
      expect(action.getAttribute("class")).toContain("print:hidden")
    }

    // Channels, urgent abuse reporting steps, official email, and FAQs remain printable
    expect(doc.querySelector("section#kenh-lien-he")?.getAttribute("class") ?? "").not.toContain("print:hidden")
    expect(doc.querySelector("section#bao-cao-vi-pham")?.getAttribute("class") ?? "").not.toContain("print:hidden")
    expect(doc.querySelector("section#hoi-dap-lien-he")?.getAttribute("class") ?? "").not.toContain("print:hidden")
    expect(doc.querySelector("section#bao-cao-vi-pham")?.textContent).toContain("[BÁO CÁO VI PHẠM]")
    expect(doc.querySelector("section#kenh-lien-he")?.textContent).toContain(GIVE_CONTACT_EMAIL)
    expect(html).not.toMatch(RAW_PALETTE_REGEX)
  })

  it("mounts 1-tap CopyButton for hi@give.vn in hero actions and abuse callout, plus PrintContactButton in hero actions (Give v130D, DOS/Give#1713)", () => {
    const { html, doc } = renderContactPage()
    const heroActions = doc.querySelector("[data-contact-hero-actions]")
    const abuseCta = doc.querySelector("[data-contact-abuse-cta]")
    expect(heroActions).not.toBeNull()
    expect(abuseCta).not.toBeNull()

    // Both CopyButton instances mount with min-h-11, print:hidden, and accessible sr-only name.
    const findCopyButtons = (root: Element) =>
      Array.from(root.querySelectorAll("button")).filter((btn) =>
        btn.querySelector('[aria-live="polite"]')?.textContent?.includes("Sao chép")
      )

    const heroCopyButtons = findCopyButtons(heroActions!)
    const abuseCopyButtons = findCopyButtons(abuseCta!)
    expect(heroCopyButtons).toHaveLength(1)
    expect(abuseCopyButtons).toHaveLength(1)
    expect(findCopyButtons(doc.body)).toHaveLength(2)

    const copyExpectations = [
      { btn: heroCopyButtons[0], name: "email liên hệ chính thức" },
      { btn: abuseCopyButtons[0], name: "email báo cáo vi phạm" },
    ]
    for (const { btn: copyBtn, name } of copyExpectations) {
      expect(copyBtn.getAttribute("type")).toBe("button")
      expect(copyBtn.className).toContain("btn-secondary")
      expect(copyBtn.className).toContain("min-h-11")
      expect(copyBtn.className).toContain("print:hidden")
      expect(copyBtn.querySelector("svg")?.getAttribute("aria-hidden")).toBe("true")
      const live = copyBtn.querySelector('[aria-live="polite"]')
      expect(live?.textContent).toBe(`Sao chép ${name}`)
      expect(live?.querySelector(".sr-only")?.textContent).toBe(` ${name}`)
    }
    expect(heroCopyButtons[0].querySelector('[aria-live="polite"]')?.textContent).not.toBe(
      abuseCopyButtons[0].querySelector('[aria-live="polite"]')?.textContent
    )

    // PrintContactButton mounts in hero actions with WCAG Label-in-Name and 16px PrinterIcon.
    const printButtons = Array.from(doc.querySelectorAll("button")).filter((btn) =>
      btn.textContent?.includes("In / Lưu PDF")
    )
    expect(printButtons).toHaveLength(1)
    const printBtn = printButtons[0]
    expect(heroActions!.contains(printBtn)).toBe(true)
    expect(printBtn.getAttribute("type")).toBe("button")
    expect(printBtn.className).toContain("btn-secondary")
    expect(printBtn.className).toContain("min-h-11")
    expect(printBtn.className).toContain("print:hidden")
    expect(printBtn.className).toContain("[&_svg]:shrink-0")
    expect(printBtn.getAttribute("aria-label")).toBe("In / Lưu PDF trang liên hệ")
    expect(printBtn.textContent).toBe("In / Lưu PDF")
    const printIcon = printBtn.querySelector("svg")
    expect(printIcon).not.toBeNull()
    expect(printIcon?.getAttribute("width")).toBe("16")
    expect(printIcon?.getAttribute("height")).toBe("16")
    expect(printIcon?.getAttribute("aria-hidden")).toBe("true")

    expect(doc.body.textContent ?? "").not.toContain("\u2014")
    expect(html).not.toMatch(RAW_PALETTE_REGEX)
  })
})

describe("ContactPage structured data (Give v114E, DOS/Give#1539)", () => {
  it("emits FAQPage + ContactPage + BreadcrumbList JSON-LD on the canonical origin and omits origin-dependent markup when the origin is unset or invalid", () => {
    const readJsonLd = () => {
      const { doc } = renderContactPage()
      const scripts = Array.from(doc.querySelectorAll('script[type="application/ld+json"]'))
      return { items: scripts.map((el) => JSON.parse(el.textContent ?? "")) }
    }

    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://www.give.vn")
    const { items } = readJsonLd()
    expect(items.map((item) => item["@type"])).toEqual(["FAQPage", "ContactPage", "BreadcrumbList"])
    expect(items[1]).toMatchObject({
      "@context": "https://schema.org",
      name: metadata.title,
      url: "https://give.vn/lien-he",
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
        { "@type": "ListItem", position: 2, name: "Liên hệ", item: "https://give.vn/lien-he" },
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
