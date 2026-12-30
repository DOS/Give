// @vitest-environment happy-dom
import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it } from "vitest"

import { BUDGET_PLANNER_FAQS, BUDGET_PLANNER_PRESETS } from "@/lib/budget-planner"
import { DECREE_93_A4_PRINT_CSS } from "@/lib/decree-93-report"
import { detectTextPiiKinds } from "@/lib/pii-guard"

import BudgetPlannerPage, { metadata } from "./page"

const FORBIDDEN_JARGON_REGEX = /\b(?:DOSafe|NAPAS\d*|EMVCo|QRIBFTTA)\b|DOS\s*Claw|CRC-16|CCITT-FALSE/i

function renderBudgetPlannerPage() {
  const html = renderToStaticMarkup(createElement(BudgetPlannerPage)).replace(/\u00a0/g, " ")
  const doc = new DOMParser().parseFromString(html, "text/html")
  return { html, doc }
}

describe("BudgetPlannerPage (/du-toan, DOS/Give#551)", () => {
  it("exports canonical Vietnamese metadata, dedicated OpenGraph image, and Twitter card for /du-toan (DOS/Give#551, Give v107E, DOS/Give#1461)", () => {
    expect(metadata.title).toContain("Lập dự toán")
    expect(metadata.description).toContain("VND")
    expect(metadata.alternates?.canonical).toBe("/du-toan")
    expect(metadata.openGraph).toMatchObject({
      type: "website",
      siteName: "Give",
      locale: "vi_VN",
      url: "/du-toan",
      images: [
        {
          url: "/du-toan/opengraph-image",
          width: 1200,
          height: 630,
          alt: "Lập dự toán & Lộ trình giải ngân chiến dịch minh bạch · Give",
        },
      ],
    })
    expect(metadata.twitter).toMatchObject({
      card: "summary_large_image",
      title: "Lập dự toán & Lộ trình giải ngân chiến dịch minh bạch · Give",
      images: ["/du-toan/opengraph-image"],
    })
  })

  it("renders editorial hero, interactive planner workspace, FAQ accordion + JSON-LD, and canonical Vietnamese links", () => {
    const { html, doc } = renderBudgetPlannerPage()

    // Single H1
    const h1s = doc.querySelectorAll("h1")
    expect(h1s).toHaveLength(1)
    expect(h1s[0].textContent).toContain("Lập dự toán")

    // Strictly <= 1 .btn-primary per section; Hero & Bottom each have 1 -> /tao-chien-dich
    const sections = [...doc.querySelectorAll("section")]
    expect(sections.length).toBeGreaterThanOrEqual(4)
    for (const section of sections) {
      expect(section.querySelectorAll(".btn-primary").length).toBeLessThanOrEqual(1)
    }

    const hero = sections[0]
    const heroContainer = hero.querySelector(".container-page")
    expect(heroContainer?.className.split(/\s+/)).toEqual(expect.arrayContaining(["py-8", "sm:py-12", "lg:py-14"]))
    const heroBadge = Array.from(hero.querySelectorAll("span")).find((el) =>
      el.textContent?.includes("Dự toán minh bạch · 100% trên trình duyệt")
    )
    expect(heroBadge).toBeDefined()
    expect(heroBadge!.parentElement?.className.split(/\s+/)).toContain("min-w-0")
    expect(heroBadge!.className.split(/\s+/)).toEqual(
      expect.arrayContaining(["h-auto", "min-h-6", "py-0.5", "leading-snug", "max-w-full", "whitespace-normal"])
    )
    expect(heroBadge!.className.split(/\s+/)).not.toContain("whitespace-nowrap")
    expect(hero.querySelectorAll(".btn-primary")).toHaveLength(1)
    expect(hero.querySelector('.btn-primary[href="/tao-chien-dich"]')).not.toBeNull()
    expect(hero.querySelector('a[href="/nghi-dinh-93"]')).not.toBeNull()
    expect(hero.querySelector('a[href="/minh-bach"]')).not.toBeNull()
    expect(hero.querySelectorAll("a[href]").length).toBeLessThanOrEqual(3)

    const bottomSection = sections[sections.length - 1]
    expect(bottomSection.querySelectorAll(".btn-primary")).toHaveLength(1)
    expect(bottomSection.querySelector('.btn-primary[href="/tao-chien-dich"]')).not.toBeNull()
    expect(bottomSection.textContent).toContain("thang điểm sẵn sàng Nghị định 93 theo thời gian thực")
    expect(bottomSection.textContent).toContain("kiểm tra độ tin cậy tự động")
    expect(bottomSection.textContent).toContain("Trợ lý AI")
    expect(bottomSection.textContent).toContain("mốc giải ngân")
    expect(bottomSection.querySelector('a[href="/nghi-dinh-93"]')).not.toBeNull()
    expect(bottomSection.querySelector('a[href="/minh-bach"]')).not.toBeNull()
    const bottomAiLink = bottomSection.querySelector('a[href="/kiem-tra"]')
    expect(bottomAiLink).not.toBeNull()
    expect(bottomAiLink?.textContent).toContain("Kiểm tra độ tin cậy chiến dịch")
    const bottomCsrLink = bottomSection.querySelector('a[href="/de-xuat-csr"]')
    expect(bottomCsrLink).not.toBeNull()
    expect(bottomCsrLink?.className).toContain("min-h-11")
    expect(bottomCsrLink?.className).toContain("link")
    expect(bottomCsrLink?.className).not.toContain("btn-primary")
    const bottomAssistantLink = bottomSection.querySelector('a[href="/tro-ly"]')
    expect(bottomAssistantLink).not.toBeNull()
    expect(bottomAssistantLink?.textContent).toContain("Hỏi Trợ lý Give")
    expect(bottomAssistantLink?.className).toContain("min-h-11")
    expect(bottomAssistantLink?.className).toContain("link")
    expect(bottomAssistantLink?.className).not.toContain("btn-primary")
    const bottomPosterLink = bottomSection.querySelector('a[href="/tao-poster-qr"]')
    expect(bottomPosterLink).not.toBeNull()
    expect(bottomPosterLink?.textContent).toContain("Poster VietQR")
    expect(bottomPosterLink?.className).toContain("min-h-11")
    expect(bottomPosterLink?.className).toContain("link")
    expect(bottomPosterLink?.className).not.toContain("btn-primary")
    const bottomGuideLink = bottomSection.querySelector('a[href="/huong-dan/lap-du-toan-giai-ngan"]')
    expect(bottomGuideLink).not.toBeNull()
    expect(bottomGuideLink?.getAttribute("data-guide-deep-link")).toBe("lap-du-toan-giai-ngan")
    expect(bottomGuideLink?.className).toContain("min-h-11")
    expect(bottomGuideLink?.className).toContain("link")
    expect(bottomGuideLink?.className).toContain("print:hidden")
    expect(bottomGuideLink?.className).not.toContain("btn-primary")

    // Interactive workspace mounted with 4 presets, summary, export previews, and privacy notice
    expect(doc.querySelector("[data-budget-planner]")).not.toBeNull()
    expect(doc.querySelectorAll("[data-preset-button]")).toHaveLength(BUDGET_PLANNER_PRESETS.length)
    expect(doc.querySelector("[data-budget-summary]")).not.toBeNull()
    expect(doc.querySelector("[data-grand-total]")?.textContent).toContain("150.000.000 ₫")
    expect(doc.querySelector('[data-export-preview="plain"]')?.textContent).toContain("DỰ TOÁN MINH BẠCH")
    expect(doc.querySelector('[data-export-preview="markdown"]')?.textContent).toContain("## Dự toán minh bạch")
    expect(doc.querySelector("[data-decree93-reminders]")).not.toBeNull()
    expect(doc.querySelector("[data-privacy-notice]")).not.toBeNull()

    // FAQ accordion keeps all answers in SSR HTML (forceMount) & emits valid WebApplication + BreadcrumbList + FAQPage JSON-LD
    for (const faq of BUDGET_PLANNER_FAQS) {
      expect(html).toContain(faq.question)
      expect(html).toContain(faq.answer)
    }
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
      url: "https://give.vn/du-toan",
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
        { "@type": "ListItem", position: 2, name: "Lập dự toán chiến dịch", item: "https://give.vn/du-toan" },
      ],
    })

    const jsonLd = parsedJsonLds.find((item) => item["@type"] === "FAQPage") as
      | {
          "@type"?: string
          mainEntity?: { name: string }[]
        }
      | undefined
    expect(jsonLd).toBeDefined()
    expect(jsonLd?.["@type"]).toBe("FAQPage")
    expect(jsonLd?.mainEntity).toHaveLength(BUDGET_PLANNER_FAQS.length)

    // Canonical Vietnamese links only (never legacy English slugs)
    const hrefs = [...doc.querySelectorAll("a[href]")].map((el) => el.getAttribute("href") ?? "")
    for (const href of hrefs) {
      expect(href).not.toMatch(
        /^\/(?:campaigns|demo|transparency|for-organizers|create|statement-checker|budget|ai-check|decree-93|assistant|ai-assistant|chat|qr-poster|poster-qr|vietqr-poster)\b/
      )
    }

    // Strict semantic tokens only: zero raw Tailwind palette classes and zero rounded-full pills
    expect(html).not.toMatch(
      /\b(?:bg|text|border)-(?:white|black|gray|slate|zinc|neutral|stone|emerald|green|orange|red|blue|amber|yellow)-/
    )
    expect(html).not.toContain("rounded-full")

    // Zero nested bordered cards
    expect(doc.querySelectorAll(".card .card")).toHaveLength(0)

    // Progressive disclosure via native InfoTip popovers with descriptive aria-labels (DOS/Give#698)
    const infoPopovers = doc.querySelectorAll('[data-slot="infotip-popover"][popover="auto"]')
    const infoTriggers = [...doc.querySelectorAll<HTMLButtonElement>('[data-slot="infotip-trigger"]')]
    expect(infoPopovers.length).toBeGreaterThanOrEqual(7)
    expect(infoTriggers).toHaveLength(infoPopovers.length)
    for (const trigger of infoTriggers) {
      const label = trigger.getAttribute("aria-label")?.trim() ?? ""
      expect(label.length).toBeGreaterThan(10)
      expect(label).not.toMatch(/^[?i]$/i)
    }
    expect(doc.querySelector('[data-slot="infotip-trigger"][popovertarget="du-toan-workspace-info"]')).not.toBeNull()
    expect(doc.querySelector('[data-privacy-notice] [data-slot="infotip-popover"][popover="auto"]')).not.toBeNull()
  })

  it("maintains unique DOM IDs and sequential heading hierarchy without skipped levels", () => {
    const { doc } = renderBudgetPlannerPage()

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

  it("uses plain everyday Vietnamese without vendor/protocol jargon (DOS/Give#1074)", () => {
    const { doc } = renderBudgetPlannerPage()
    const text = doc.body.textContent ?? ""
    const jsonLdText = Array.from(doc.querySelectorAll('script[type="application/ld+json"]'))
      .map((s) => s.textContent ?? "")
      .join(" ")

    expect(String(metadata.title ?? "")).not.toMatch(FORBIDDEN_JARGON_REGEX)
    expect(String(metadata.description ?? "")).not.toMatch(FORBIDDEN_JARGON_REGEX)
    expect(text).not.toMatch(FORBIDDEN_JARGON_REGEX)
    expect(jsonLdText).not.toMatch(FORBIDDEN_JARGON_REGEX)
    expect(doc.querySelector('#nguyen-tac-du-toan-minh-bach a[href="/kiem-tra"]')?.textContent).toContain(
      "Kiểm tra độ tin cậy chiến dịch"
    )
  })

  it("emits route-scoped A4 @page print CSS across printable budget sections while preserving print:block summary and FAQ disclosures (DOS/Give#1275)", () => {
    const { doc } = renderBudgetPlannerPage()

    const printStyles = doc.querySelectorAll("style[data-decree93-print-css]")
    expect(printStyles).toHaveLength(1)
    const css = printStyles[0].textContent ?? ""
    expect(css).toBe(DECREE_93_A4_PRINT_CSS)
    expect(css).toContain("@page { size: A4 portrait; margin: 14mm 12mm 16mm 12mm; }")
    expect(css).toContain("display: table-header-group;")
    expect(css).toContain("break-after: avoid;")
    expect(css).toContain(".decree93-report-root .overflow-x-auto")

    const sections = [...doc.querySelectorAll("section")]
    expect(sections[0].className.split(/\s+/)).toContain("decree93-report-root")
    expect(doc.querySelector("#cong-cu-lap-du-toan")?.className.split(/\s+/)).toContain("decree93-report-root")
    expect(doc.querySelector("#nguyen-tac-du-toan-minh-bach")?.className.split(/\s+/)).toContain("decree93-report-root")
    expect(doc.querySelector("#hoi-dap-du-toan")?.className.split(/\s+/)).toContain("decree93-report-root")
    expect(sections[sections.length - 1].className.split(/\s+/)).toContain("print:hidden")

    // Existing print behaviors stay intact: plain-text budget prints, markdown stays print:hidden, FAQ keeps forceMount
    expect(doc.querySelector('[data-export-panel="plain"]')?.className.split(/\s+/)).toContain("print:block")
    expect(doc.querySelector('[data-export-panel="markdown"]')?.className.split(/\s+/)).toContain("print:hidden")
    expect(doc.querySelectorAll("#hoi-dap-du-toan [data-force-mount]").length).toBe(BUDGET_PLANNER_FAQS.length)
  })
})
