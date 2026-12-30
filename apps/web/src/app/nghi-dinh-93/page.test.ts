// @vitest-environment happy-dom
import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it } from "vitest"

import { DECREE_93_CRITERIA, DECREE_93_FAQS } from "@/lib/decree-93-checklist"
import { DECREE_93_A4_PRINT_CSS } from "@/lib/decree-93-report"
import { detectTextPiiKinds } from "@/lib/pii-guard"
import { PUBLIC_GUIDES } from "@/lib/public-guides"

import Decree93ChecklistPage, { metadata } from "./page"

const FORBIDDEN_JARGON_REGEX =
  /\b(?:AI Gateway|zero-custody|all-or-nothing|BigInt|RAM|PII|PKCE|Blob|localStorage|sessionStorage|DOSafe|NAPAS\d*|EMVCo|QRIBFTTA)\b|DOS\s*Claw|CRC-16|CCITT-FALSE|Canvas 2D|window\.print\(\)|Row-Level Security|EXIF\/GPS|POST \/api\/|\[(?:slug|id)\]/i

function renderDecree93Page() {
  const html = renderToStaticMarkup(createElement(Decree93ChecklistPage)).replace(/\u00a0/g, " ")
  const doc = new DOMParser().parseFromString(html, "text/html")
  return { html, doc }
}

describe("Decree93ChecklistPage (/nghi-dinh-93, DOS/Give#543)", () => {
  it("exports canonical Vietnamese metadata, dedicated OpenGraph image, and Twitter card for /nghi-dinh-93 (DOS/Give#543, Give v106E, DOS/Give#1450)", () => {
    expect(metadata.title).toContain("Nghị định 93/2021")
    expect(metadata.description).toContain("Nghị định 93/2021/NĐ-CP")
    expect(metadata.alternates?.canonical).toBe("/nghi-dinh-93")
    expect(metadata.openGraph).toMatchObject({
      type: "website",
      siteName: "Give",
      locale: "vi_VN",
      url: "/nghi-dinh-93",
      images: [
        {
          url: "/nghi-dinh-93/opengraph-image",
          width: 1200,
          height: 630,
          alt: "Tự kiểm tra tuân thủ Nghị định 93/2021/NĐ-CP & Biểu mẫu công khai · Give",
        },
      ],
    })
    expect(metadata.twitter).toMatchObject({
      card: "summary_large_image",
      title: "Tự kiểm tra tuân thủ Nghị định 93/2021/NĐ-CP & Biểu mẫu công khai · Give",
      images: ["/nghi-dinh-93/opengraph-image"],
    })
  })

  it("lets every legal citation badge wrap so none is cut off on phones (DOS/Give#1293)", () => {
    const { doc } = renderDecree93Page()
    const badgesWith = (text: string) =>
      [...doc.querySelectorAll("span.font-semibold.rounded")].filter((el) => el.textContent === text)

    // Each citation shows in its checklist row and again in the action plan while unchecked.
    for (const { articleRef } of DECREE_93_CRITERIA) {
      expect(badgesWith(articleRef).length).toBeGreaterThanOrEqual(2)
    }

    expect(badgesWith("Nghị định 93/2021/NĐ-CP · 100% trên trình duyệt")).toHaveLength(1)

    const badges = [
      ...DECREE_93_CRITERIA.flatMap(({ articleRef }) => badgesWith(articleRef)),
      ...badgesWith("Nghị định 93/2021/NĐ-CP · 100% trên trình duyệt"),
      ...doc.querySelectorAll("#huong-dan-thuc-hanh li span.font-semibold.rounded"),
    ]
    expect(doc.querySelectorAll("#huong-dan-thuc-hanh li span.font-semibold.rounded")).toHaveLength(3)
    for (const badge of badges) {
      expect(badge.classList.contains("whitespace-normal")).toBe(true)
      expect(badge.classList.contains("max-w-full")).toBe(true)
      expect(badge.classList.contains("whitespace-nowrap")).toBe(false)
    }
  })

  it("renders editorial hero, interactive checklist workspace, FAQ accordion + JSON-LD, and canonical Vietnamese links", () => {
    const { html, doc } = renderDecree93Page()

    // Single H1
    const h1s = doc.querySelectorAll("h1")
    expect(h1s).toHaveLength(1)
    expect(h1s[0].textContent).toContain("Nghị định 93/2021")

    // Hero region: mobile-first compact spacing + strictly 1 .btn-primary -> /tao-chien-dich + focused quiet links -> /kiem-tra-sao-ke, /du-toan
    const sections = [...doc.querySelectorAll("section")]
    const hero = sections[0]
    const heroContainer = hero.querySelector(".container-page")
    expect(heroContainer?.className.split(/\s+/)).toEqual(expect.arrayContaining(["py-8", "sm:py-12", "lg:py-14"]))
    expect(hero.querySelectorAll(".btn-primary")).toHaveLength(1)
    expect(hero.querySelector('.btn-primary[href="/tao-chien-dich"]')).not.toBeNull()
    const heroCheckerLink = hero.querySelector('a[href="/kiem-tra-sao-ke"]')
    expect(heroCheckerLink).not.toBeNull()
    expect(heroCheckerLink?.textContent).toContain("PDF/CSV/Excel")
    expect(heroCheckerLink?.textContent).toContain("47 ngân hàng")
    expect(html).not.toContain("5 ngân hàng")
    expect(html).not.toContain("9 ngân hàng")
    const heroBudgetLink = hero.querySelector('a[href="/du-toan"]')
    expect(heroBudgetLink).not.toBeNull()
    expect(heroBudgetLink?.textContent).toContain("Lập dự toán chiến dịch")
    expect(heroBudgetLink?.className).toContain("min-h-11")
    expect(heroBudgetLink?.className).toContain("link")
    expect(heroBudgetLink?.className).not.toContain("btn-primary")
    expect(hero.querySelectorAll("a[href]").length).toBeLessThanOrEqual(3)

    // Interactive workspace mounted with all 10 criteria, templates, and legal disclaimer
    expect(doc.querySelector("[data-decree93-tool]")).not.toBeNull()
    expect(doc.querySelectorAll("[data-criterion-row]")).toHaveLength(10)
    expect(doc.querySelector('[data-template-preview="opening"]')?.textContent).toContain("Điều 17")
    expect(doc.querySelector('[data-template-preview="closing"]')?.textContent).toContain("Điều 19")
    expect(doc.querySelector("[data-legal-disclaimer]")?.textContent).toContain("KHÔNG phải tư vấn pháp lý chính thức")

    // FAQ accordion keeps all answers in SSR HTML (forceMount + print:block) & emits valid WebApplication + BreadcrumbList + FAQPage JSON-LD
    for (const faq of DECREE_93_FAQS) {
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
      url: "https://give.vn/nghi-dinh-93",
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
          name: "Tự kiểm tra Nghị định 93/2021",
          item: "https://give.vn/nghi-dinh-93",
        },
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
    expect(jsonLd?.mainEntity).toHaveLength(DECREE_93_FAQS.length)
    expect(
      jsonLd?.mainEntity?.some((entry) => entry.name.includes("không làm lộ CCCD, số điện thoại người thụ hưởng"))
    ).toBe(true)

    // Bottom conversion strip has strictly 1 .btn-primary (/tao-chien-dich) + canonical links
    const bottomSection = sections[sections.length - 1]
    expect(bottomSection.querySelectorAll(".btn-primary")).toHaveLength(1)
    expect(bottomSection.querySelector('.btn-primary[href="/tao-chien-dich"]')).not.toBeNull()
    expect(bottomSection.textContent).toContain("thang điểm sẵn sàng Nghị định 93 theo thời gian thực")
    expect(bottomSection.textContent).toContain("kiểm tra độ tin cậy tự động")
    expect(bottomSection.textContent).toContain("Trợ lý AI")
    expect(bottomSection.textContent).toContain("mốc giải ngân")
    expect(bottomSection.textContent).toContain("trang báo cáo công khai của từng chiến dịch")
    expect(bottomSection.textContent).toContain("A4/PDF")
    expect(bottomSection.textContent).toContain("mã QR đối chiếu")
    expect(bottomSection.textContent).toContain("sổ cái sao kê công khai")
    expect(bottomSection.textContent).toContain("trang quản lý chiến dịch")
    expect(bottomSection.textContent).toContain("che ẩn dữ liệu cá nhân 1 chạm cục bộ theo Nghị định 13/2023")
    expect(bottomSection.textContent).toContain("Công khai")
    expect(bottomSection.textContent).toContain("báo cáo tổng kết tác động")
    expect(bottomSection.textContent).toContain("tóm tắt tri ân")
    expect(bottomSection.textContent).toContain("chính xác đến từng đồng")
    const bottomPreviewLink = bottomSection.querySelector('a[href="/trai-nghiem"]')
    expect(bottomPreviewLink).not.toBeNull()
    expect(bottomPreviewLink?.textContent).toContain("Báo cáo A4/PDF")
    expect(bottomPreviewLink?.className).toContain("min-h-11")
    expect(bottomPreviewLink?.className).toContain("link")
    expect(bottomPreviewLink?.className).not.toContain("btn-primary")
    expect(bottomSection.querySelector('a[href="/kiem-tra-sao-ke"]')).not.toBeNull()
    const bottomAiLink = bottomSection.querySelector('a[href="/kiem-tra"]')
    expect(bottomAiLink).not.toBeNull()
    expect(bottomAiLink?.textContent).toContain("Kiểm tra độ tin cậy chiến dịch")
    expect(bottomAiLink?.className).toContain("min-h-11")
    expect(bottomAiLink?.className).toContain("link")
    expect(bottomAiLink?.className).not.toContain("btn-primary")
    const bottomBudgetLink = bottomSection.querySelector('a[href="/du-toan"]')
    expect(bottomBudgetLink).not.toBeNull()
    expect(bottomBudgetLink?.textContent).toContain("Lập dự toán chiến dịch")
    expect(bottomBudgetLink?.className).toContain("min-h-11")
    expect(bottomBudgetLink?.className).toContain("link")
    expect(bottomBudgetLink?.className).not.toContain("btn-primary")
    const bottomCsrLink = bottomSection.querySelector('a[href="/de-xuat-csr"]')
    expect(bottomCsrLink).not.toBeNull()
    expect(bottomCsrLink?.textContent).toContain("Tạo đề xuất tài trợ CSR 1:1")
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
    expect(bottomSection.querySelector('a[href="/minh-bach"]')).not.toBeNull()
    expect(bottomSection.querySelector('a[href="/don-vi-to-chuc"]')).not.toBeNull()

    // Only canonical Vietnamese routes (no legacy English slugs)
    const hrefs = [...doc.querySelectorAll("a[href]")].map((el) => el.getAttribute("href") ?? "")
    for (const href of hrefs) {
      expect(href).not.toMatch(
        /^\/(?:campaigns|demo|transparency|for-organizers|create|statement-checker|assistant|ai-assistant|chat|qr-poster|poster-qr|vietqr-poster)\b/
      )
    }

    // Strict semantic tokens only: zero raw Tailwind palette classes and zero rounded-full pills
    expect(html).not.toMatch(
      /\b(?:bg|text|border)-(?:white|black|gray|slate|zinc|neutral|stone|emerald|green|orange|red|blue)-/
    )
    expect(html).not.toContain("rounded-full")

    // Zero nested bordered cards
    expect(doc.querySelectorAll(".card .card")).toHaveLength(0)

    // 3-column practical pillars use 4-track CSS subgrid (DOS/Give#602)
    const pillars = Array.from(doc.querySelectorAll("#huong-dan-thuc-hanh ul > li"))
    expect(pillars).toHaveLength(3)
    for (const pillar of pillars) {
      expect(pillar.className.split(/\s+/)).toEqual(
        expect.arrayContaining(["grid", "row-span-4", "grid-rows-subgrid", "gap-y-0"])
      )
    }
    // Pillar 1 qualifies the 90-day reference under Article 8(2), both exceptions, Article 9(1)(a), and separate individual route (DOS/Give#795, #1252)
    expect(pillars[0].textContent).toContain("Điều 8, 9 & Điều 17")
    expect(pillars[0].textContent).toContain("Khoản 2 Điều 8")
    expect(pillars[0].textContent).toContain("ngày phát động cuộc vận động")
    expect(pillars[0].textContent).toContain("thiên tai, dịch bệnh, sự cố")
    expect(pillars[0].textContent).toContain("Ban Vận động cấp tỉnh trở lên")
    expect(pillars[0].textContent).toContain("không tự quyết định gia hạn")
    expect(pillars[0].textContent).toContain("Điểm a Khoản 1 Điều 9")
    expect(pillars[0].textContent).toContain("Mẫu số 01 Phụ lục")
    expect(pillars[0].textContent).toContain("bệnh hiểm nghèo")
    expect(pillars[0].querySelector("details > summary")).not.toBeNull()
    expect(html).not.toContain("Điều 7")

    // Pillar 3 highlights Decree 13/2023 redaction, opt-in AI receipt reconciliation, and browser-local A4/PDF report + live QR (DOS/Give#641, #649, #838)
    expect(pillars[2].textContent).toContain("Nghị định 13/2023")
    expect(pillars[2].textContent).toContain("CCCD/SĐT")
    expect(pillars[2].textContent).toContain("AI đối chiếu hóa đơn")
    expect(pillars[2].textContent).toContain("trang báo cáo minh bạch của từng chiến dịch")
    expect(pillars[2].textContent).toContain("A4")
    expect(pillars[2].textContent).toContain("mã QR đối chiếu")
    expect(pillars[2].textContent).toContain("trang sao kê công khai")
    expect(pillars[2].textContent).toContain("không tạo hay lưu tệp PDF trên máy chủ")
    expect(pillars[2].textContent).toContain("trang quản lý chiến dịch")
    expect(pillars[2].textContent).toContain("mã bệnh nhân")
    expect(pillars[2].textContent).toContain("giữ nguyên số tiền VNĐ")
    expect(pillars[2].textContent).toContain("mục báo cáo tổng kết tác động")
    expect(pillars[2].textContent).toContain("báo cáo tổng kết tác động")
    expect(pillars[2].textContent).toContain("tóm tắt tri ân")
    expect(pillars[2].textContent).toContain("chính xác đến từng đồng VNĐ")

    // Progressive disclosure via native InfoTip popovers and native <details> disclosures (DOS/Give#698)
    const infoPopovers = doc.querySelectorAll('[data-slot="infotip-popover"][popover="auto"]')
    const infoTriggers = [...doc.querySelectorAll<HTMLButtonElement>('[data-slot="infotip-trigger"]')]
    expect(infoPopovers.length).toBeGreaterThanOrEqual(13)
    expect(infoTriggers).toHaveLength(infoPopovers.length)
    for (const trigger of infoTriggers) {
      const label = trigger.getAttribute("aria-label")?.trim() ?? ""
      expect(label.length).toBeGreaterThan(10)
      expect(label).not.toMatch(/^[?i]$/i)
    }
    expect(pillars[2].querySelector("details > summary")).not.toBeNull()
    expect(bottomSection.querySelector("details > summary")).not.toBeNull()
    expect(doc.querySelector('[data-slot="infotip-trigger"][popovertarget="nd93-workspace-info"]')).not.toBeNull()
    expect(doc.querySelector('[data-legal-disclaimer] [data-slot="infotip-popover"][popover="auto"]')).not.toBeNull()
  })

  it("maintains unique DOM IDs and sequential heading hierarchy without skipped levels", () => {
    const { doc } = renderDecree93Page()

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

  it("uses plain Vietnamese without vendor/protocol or raw engineering jargon (DOS/Give#838, DOS/Give#1074)", () => {
    const { doc } = renderDecree93Page()
    const text = doc.body.textContent ?? ""
    const jsonLdText = Array.from(doc.querySelectorAll('script[type="application/ld+json"]'))
      .map((s) => s.textContent ?? "")
      .join(" ")

    expect(String(metadata.title ?? "")).not.toMatch(FORBIDDEN_JARGON_REGEX)
    expect(String(metadata.description ?? "")).not.toMatch(FORBIDDEN_JARGON_REGEX)
    expect(text).not.toMatch(FORBIDDEN_JARGON_REGEX)
    expect(jsonLdText).not.toMatch(FORBIDDEN_JARGON_REGEX)
  })

  it("emits route-scoped A4 @page print CSS across printable Decree 93 sections while preserving Mẫu 1/2 print:block and FAQ disclosures (DOS/Give#1275)", () => {
    const { doc } = renderDecree93Page()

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
    expect(doc.querySelector("#bang-tu-ra-soat")?.className.split(/\s+/)).toContain("decree93-report-root")
    expect(doc.querySelector("#huong-dan-thuc-hanh")?.className.split(/\s+/)).toContain("decree93-report-root")
    expect(doc.querySelector("#hoi-dap-nghi-dinh-93")?.className.split(/\s+/)).toContain("decree93-report-root")
    expect(sections[sections.length - 1].className.split(/\s+/)).toContain("print:hidden")

    // Existing print behaviors stay intact: both Mẫu 1 (Điều 17) & Mẫu 2 (Điều 19) keep print:block, FAQ keeps forceMount
    expect(doc.querySelector('[data-template-panel="opening"]')?.className.split(/\s+/)).toContain("print:block")
    expect(doc.querySelector('[data-template-panel="closing"]')?.className.split(/\s+/)).toContain("print:block")
    expect(doc.querySelectorAll("#hoi-dap-nghi-dinh-93 [data-force-mount]").length).toBe(DECREE_93_FAQS.length)

    // Contextual SEO deep link to canonical /huong-dan/gay-quy-nghi-dinh-93 stays print:hidden so A4 prints stay spotless (Give v105B -> v109E, DOS/Give#1484)
    expect(doc.querySelector('a[href="/huong-dan#gay-quy-nghi-dinh-93"]')).toBeNull()
    const guideLink = doc.querySelector<HTMLAnchorElement>('a[href="/huong-dan/gay-quy-nghi-dinh-93"]')
    expect(guideLink).not.toBeNull()
    expect(guideLink?.textContent?.trim()).toBe("Xem hướng dẫn chi tiết →")
    expect(guideLink?.className).toContain("min-h-11")
    expect(guideLink?.className).toContain("link")
    expect(guideLink?.className).toContain("print:hidden")
    expect(guideLink?.className).not.toContain("btn-primary")
    expect(PUBLIC_GUIDES.some((g) => g.id === "gay-quy-nghi-dinh-93")).toBe(true)
  })
})
