// @vitest-environment happy-dom
import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { GIVE_CONTACT_EMAIL, GIVE_CONTACT_HREF } from "@/lib/contact"

import TermsPage, { metadata } from "./page"

const RAW_PALETTE_REGEX =
  /\b(?:bg|text|border)-(?:white|black|gray|slate|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-/

const LEGACY_EN_ROUTES = new Set(["/about", "/terms", "/privacy", "/contact", "/campaigns", "/demo", "/transparency"])

const FORBIDDEN_JARGON_REGEX =
  /\b(?:AI Gateway|zero-custody|all-or-nothing|BigInt|RAM|PII|PKCE|Blob|localStorage|sessionStorage|NEXT_PUBLIC_GA_MEASUREMENT_ID|anonymize_ip|allow_ad_personalization_signals|NAPAS|DOSafe|HttpOnly|WebP)\b|DOS\s*Claw|bộ hướng dẫn cục bộ tất định|DOS\.Me OAuth 2\.1|OAuth 2\.1|query string|Canvas 2D|window\.print\(\)|Row-Level Security|EXIF\/GPS|POST \/api\/|\[(?:slug|id)\]/i

function renderTermsPage() {
  const html = renderToStaticMarkup(createElement(TermsPage)).replace(/\u00a0/g, " ")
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

describe("TermsPage (/dieu-khoan, DOS/Give#544, #1095)", () => {
  it("exports canonical and OpenGraph metadata in Vietnamese", () => {
    expect(metadata.title).toBe("Điều khoản sử dụng")
    expect(metadata.description).toContain("không giữ tiền")
    expect(metadata.description).toContain("Nghị định 93/2021")
    expect(metadata.alternates?.canonical).toBe("/dieu-khoan")
    expect(metadata.openGraph).toMatchObject({
      type: "website",
      siteName: "Give",
      locale: "vi_VN",
      title: "Điều khoản sử dụng · Give",
      url: "/dieu-khoan",
      images: [
        {
          url: "/opengraph-image",
          width: 1200,
          height: 630,
          alt: "Điều khoản sử dụng · Give",
        },
      ],
    })
    expect(metadata.twitter).toMatchObject({
      card: "summary_large_image",
      images: ["/opengraph-image"],
    })
  })

  it("opens with a scannable 30-second plain-Vietnamese summary card before the 5 legal sections", () => {
    const { doc } = renderTermsPage()
    const summary = doc.querySelector('[data-terms-summary="true"]')
    expect(summary).not.toBeNull()
    expect(summary?.textContent).toContain("Tóm tắt dễ hiểu trong 30 giây")

    const summaryItems = summary?.querySelectorAll("li") ?? []
    expect(summaryItems.length).toBeGreaterThanOrEqual(3)
    expect(summaryItems.length).toBeLessThanOrEqual(4)
    expect(summary?.textContent).toContain("Give không giữ tiền")
    expect(summary?.textContent).toContain("Trách nhiệm của người tổ chức")
    expect(summary?.textContent).toContain("Quyền và lưu ý của người ủng hộ")
    expect(summary?.textContent).toContain("Nghị định 93/2021/NĐ-CP")

    const firstSection = doc.getElementById("vai-tro-phap-ly")!
    expect(summary!.compareDocumentPosition(firstSection) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it("renders effective date, 5 TOC anchor links matching section IDs, and required Vietnamese legal clauses", () => {
    const { doc } = renderTermsPage()
    const text = doc.body.textContent ?? ""

    // Effective date & version stamp.
    expect(text).toContain("Cập nhật lần cuối: 17/12/2026")
    const timeEl = doc.querySelector('time[datetime="2026-12-17"]')
    expect(timeEl?.textContent?.trim()).toBe("17/12/2026")

    // TOC nav with 5 min-h-11 anchor links that resolve to existing section IDs.
    const tocNav = doc.querySelector('nav[aria-label="Mục lục điều khoản"]')!
    expect(tocNav).not.toBeNull()
    const tocLinks = Array.from(tocNav.querySelectorAll('a[href^="#"]'))
    expect(tocLinks).toHaveLength(5)
    for (const link of tocLinks) {
      expect(link.className).toContain("min-h-11")
      const targetId = (link.getAttribute("href") ?? "").slice(1)
      expect(doc.getElementById(targetId), `Missing TOC target #${targetId}`).not.toBeNull()
    }

    // Core legal clauses.
    expect(text).toContain("không phải là tổ chức tín dụng")
    expect(text).toContain("không phải tổ chức cung ứng dịch vụ trung gian thanh toán")
    expect(text).toContain("Nghị định 93/2021/NĐ-CP")
    expect(text).toContain("tài khoản ngân hàng riêng")
    expect(text).toContain("Từ thiện linh hoạt (Give)")
    expect(text).toContain("đạt đủ mục tiêu mới thu tiền (Back)")
    expect(text).toContain("pháp luật nước Cộng hòa Xã hội Chủ nghĩa Việt Nam")

    // Contact email via lib/contact and cross-links.
    const mailto = doc.querySelector(`a[href="${GIVE_CONTACT_HREF}"]`)
    expect(mailto?.textContent?.trim()).toBe(GIVE_CONTACT_EMAIL)
    expect(doc.querySelector('a[href="/bao-mat"]')).not.toBeNull()
    expect(doc.querySelector('a[href="/lien-he#bao-cao-vi-pham"]')).not.toBeNull()
    expect(doc.querySelector('a[href="/nghi-dinh-93"]')).not.toBeNull()
  })

  it("enforces DESIGN.md, canonical links, sequential headings, unique IDs, and valid WebPage JSON-LD", () => {
    const { html, doc } = renderTermsPage()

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

    for (const a of Array.from(doc.querySelectorAll("a[href]"))) {
      const href = a.getAttribute("href") ?? ""
      const basePath = href.split("#")[0]
      expect(LEGACY_EN_ROUTES.has(basePath), `Unexpected legacy route ${href}`).toBe(false)
    }

    // Valid WebPage JSON-LD.
    const scripts = doc.querySelectorAll('script[type="application/ld+json"]')
    expect(scripts).toHaveLength(1)
    const parsed = JSON.parse(scripts[0].textContent ?? "")
    expect(parsed["@context"]).toBe("https://schema.org")
    expect(parsed["@type"]).toBe("WebPage")
    expect(parsed.name).toBe("Điều khoản sử dụng")
    expect(parsed.url).toMatch(/\/dieu-khoan$/)
    expect(parsed.inLanguage).toBe("vi-VN")
    expect(parsed.dateModified).toBe("2026-12-17")
    expect(parsed.version).toBe("1.1")
  })

  it("uses plain Vietnamese legal terminology without raw engineering jargon (DOS/Give#838, #1095)", () => {
    const { doc } = renderTermsPage()
    const text = doc.body.textContent ?? ""

    expect(String(metadata.description ?? "")).not.toMatch(FORBIDDEN_JARGON_REGEX)
    expect(text).not.toMatch(FORBIDDEN_JARGON_REGEX)
  })

  it("emits static route-scoped A4 portrait print CSS, hides TOC/cross-links chrome, and keeps all 5 legal sections & version metadata intact (Give v98D, DOS/Give#1337)", () => {
    const { html, doc } = renderTermsPage()

    const root = doc.querySelector("[data-terms-page-root]")
    expect(root).not.toBeNull()
    const styleEl = root?.querySelector("style[data-terms-page-print-css]")
    expect(styleEl).not.toBeNull()
    const css = styleEl?.textContent ?? ""

    expect(css).toContain("@page { size: A4 portrait; margin: 14mm 12mm 16mm 12mm; }")
    expect(css).toContain("@media print {")
    expect(css).toContain("[data-terms-page-root]")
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

    // Interactive TOC, clause navigation links, and related-links footer carry print:hidden
    expect(doc.querySelector("[data-terms-toc-wrapper]")?.getAttribute("class")).toContain("print:hidden")
    expect(doc.querySelector('[data-terms-clause-link="decree-93"]')?.getAttribute("class")).toContain("print:hidden")
    expect(doc.querySelector('[data-terms-clause-link="transparency"]')?.getAttribute("class")).toContain(
      "print:hidden"
    )
    expect(doc.querySelector('[data-terms-clause-link="abuse-report"]')?.getAttribute("class")).toContain(
      "print:hidden"
    )
    expect(doc.querySelector("[data-terms-related-links]")?.getAttribute("class")).toContain("print:hidden")

    // Summary and all 5 legal clauses stay printable with version & date
    expect(doc.querySelector('[data-terms-summary="true"]')?.getAttribute("class") ?? "").not.toContain("print:hidden")
    expect(doc.querySelectorAll("article > section")).toHaveLength(5)
    expect(root?.textContent).toContain("Phiên bản 1.1")
    expect(root?.textContent).toContain("17/12/2026")
    expect(html).not.toMatch(RAW_PALETTE_REGEX)
  })

  it("renders a single accessible A4 print button in a print:hidden wrapper under the version/date line (Give v130E, DOS/Give#1714)", () => {
    const { doc } = renderTermsPage()

    const printButtons = doc.querySelectorAll("button[data-print-terms-button]")
    expect(printButtons).toHaveLength(1)

    const printWrapper = doc.querySelector("[data-terms-print-action]")
    expect(printWrapper).not.toBeNull()
    expect(printWrapper?.getAttribute("class")).toContain("print:hidden")
    expect(printWrapper?.contains(printButtons[0])).toBe(true)

    const tocWrapper = doc.querySelector("[data-terms-toc-wrapper]")
    expect(tocWrapper?.contains(printButtons[0])).toBe(false)

    const versionTime = doc.querySelector('time[datetime="2026-12-17"]')!
    const summary = doc.querySelector('[data-terms-summary="true"]')!
    expect(versionTime.compareDocumentPosition(printWrapper!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(printWrapper!.compareDocumentPosition(summary) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()

    const button = printButtons[0]
    expect(button.getAttribute("type")).toBe("button")
    expect(button.getAttribute("aria-label")).toBe("In / Lưu PDF điều khoản sử dụng")
    expect(button.getAttribute("aria-label")?.startsWith(button.textContent ?? "")).toBe(true)
    expect(button.textContent).toBe("In / Lưu PDF")
    expect(button.textContent).not.toContain("\u2014")
    expect(button.className).toContain("btn-secondary")
    expect(button.className).toContain("min-h-11")
    expect(button.className).not.toContain("min-h-9")
    expect(button.className).toContain("print:hidden")
    expect(button.className).toContain("[&_svg]:shrink-0")

    const icon = button.querySelector("svg")
    expect(icon?.getAttribute("aria-hidden")).toBe("true")
    expect(icon?.getAttribute("width")).toBe("16")
    expect(icon?.getAttribute("height")).toBe("16")

    expect(doc.body.textContent ?? "").not.toMatch(FORBIDDEN_JARGON_REGEX)
  })
})

describe("TermsPage structured data (Give v114E, DOS/Give#1539)", () => {
  it("emits WebPage + BreadcrumbList JSON-LD on the canonical origin and omits origin-dependent markup when the origin is unset or invalid", () => {
    const readJsonLd = () => {
      const { doc } = renderTermsPage()
      const scripts = Array.from(doc.querySelectorAll('script[type="application/ld+json"]'))
      return { items: scripts.map((el) => JSON.parse(el.textContent ?? "")) }
    }

    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://www.give.vn")
    const { items } = readJsonLd()
    expect(items.map((item) => item["@type"])).toEqual(["WebPage", "BreadcrumbList"])
    expect(items[0].url).toBe("https://give.vn/dieu-khoan")
    expect(items[0].isPartOf.url).toBe("https://give.vn")
    expect(items[0].publisher.url).toBe("https://give.vn")
    expect(items.at(-1)).toStrictEqual({
      "@context": "https://schema.org",
      "@type": "BreadcrumbList",
      itemListElement: [
        { "@type": "ListItem", position: 1, name: "Trang chủ", item: "https://give.vn/" },
        { "@type": "ListItem", position: 2, name: "Điều khoản", item: "https://give.vn/dieu-khoan" },
      ],
    })

    for (const badOrigin of ["", "not a url", "javascript:alert(1)"]) {
      vi.stubEnv("NEXT_PUBLIC_SITE_URL", badOrigin)
      const parsed = readJsonLd().items
      expect(
        parsed.map((item) => item["@type"]),
        badOrigin
      ).toEqual(["WebPage"])
      expect(parsed[0].url, badOrigin).toBe("https://give.vn/dieu-khoan")
    }
  })
})
