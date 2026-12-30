// @vitest-environment happy-dom
import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it } from "vitest"

import { CSR_PROPOSAL_FAQS } from "@/lib/csr-proposal"
import { DECREE_93_A4_PRINT_CSS } from "@/lib/decree-93-report"
import { detectTextPiiKinds } from "@/lib/pii-guard"
import { PUBLIC_GUIDES } from "@/lib/public-guides"

import CsrProposalPage, { metadata } from "./page"

function renderCsrProposalPage() {
  const html = renderToStaticMarkup(createElement(CsrProposalPage)).replace(/\u00a0/g, " ")
  const doc = new DOMParser().parseFromString(html, "text/html")
  return { html, doc }
}

describe("CsrProposalPage (/de-xuat-csr, DOS/Give#552)", () => {
  it("exports canonical Vietnamese metadata, dedicated OpenGraph image, and Twitter card for /de-xuat-csr (DOS/Give#552, Give v106E, DOS/Give#1450)", () => {
    expect(metadata.title).toContain("CSR 1:1")
    expect(metadata.description).toContain("Nghị định 93/2021")
    expect(metadata.alternates?.canonical).toBe("/de-xuat-csr")
    expect(metadata.openGraph).toMatchObject({
      type: "website",
      siteName: "Give",
      locale: "vi_VN",
      url: "/de-xuat-csr",
      images: [
        {
          url: "/de-xuat-csr/opengraph-image",
          width: 1200,
          height: 630,
          alt: "Tạo đề xuất tài trợ đối ứng CSR 1:1 (1 trang A4) · Give",
        },
      ],
    })
    expect(metadata.twitter).toMatchObject({
      card: "summary_large_image",
      title: "Tạo đề xuất tài trợ đối ứng CSR 1:1 (1 trang A4) · Give",
      images: ["/de-xuat-csr/opengraph-image"],
    })
    expect(JSON.stringify(metadata)).not.toMatch(/20%|TT\s*96\/2015|Thông tư 96|thuế\s*TNDN|\bCIT\b/i)
  })

  it("renders hero, browser-local proposal workspace, FAQPage JSON-LD, and strict DESIGN.md & canonical link invariants", () => {
    const { html, doc } = renderCsrProposalPage()

    // Single H1
    const h1s = doc.querySelectorAll("h1")
    expect(h1s).toHaveLength(1)
    expect(h1s[0].textContent).toContain("CSR 1:1")

    // Max 1 .btn-primary per top-level section region
    const topSections = [...doc.body.children].filter((el) => el.tagName === "SECTION")
    expect(topSections.length).toBeGreaterThanOrEqual(4)
    for (const section of topSections) {
      expect(section.querySelectorAll(".btn-primary").length).toBeLessThanOrEqual(1)
    }

    // Hero region links (primary CTA + focused secondary links; remaining routes live in pillars & bottom strip)
    const hero = topSections[0]
    const heroBadge = Array.from(hero.querySelectorAll("span")).find((el) =>
      el.textContent?.includes("Đề xuất CSR 1:1 · 100% trên trình duyệt")
    )
    expect(heroBadge).toBeDefined()
    expect(heroBadge!.parentElement?.className.split(/\s+/)).toContain("min-w-0")
    expect(heroBadge!.className.split(/\s+/)).toEqual(
      expect.arrayContaining(["h-auto", "min-h-6", "py-0.5", "leading-snug", "max-w-full", "whitespace-normal"])
    )
    expect(heroBadge!.className.split(/\s+/)).not.toContain("whitespace-nowrap")
    expect(hero.querySelectorAll(".btn-primary")).toHaveLength(1)
    expect(hero.querySelector('.btn-primary[href="#soan-de-xuat"]')).not.toBeNull()
    expect(hero.querySelector('a[href="/doanh-nghiep"]')).not.toBeNull()
    const heroAssistantLink = hero.querySelector('a[href="/tro-ly"]')
    expect(heroAssistantLink).not.toBeNull()
    expect(heroAssistantLink?.textContent).toContain("Trợ lý AI Give")
    expect(heroAssistantLink?.className).toContain("min-h-11")
    expect(heroAssistantLink?.className).toContain("link")
    expect(heroAssistantLink?.className).not.toContain("btn-primary")
    expect(doc.querySelectorAll('[data-slot="infotip"]').length).toBeGreaterThanOrEqual(5)
    expect(doc.body.textContent ?? "").toContain("Hiệu quả đối ứng 1:1")
    const pageOwnedSectionsText = [
      hero,
      doc.querySelector("#nguyen-tac-de-xuat-csr"),
      topSections[topSections.length - 1],
    ]
      .filter((el): el is Element => el !== null)
      .flatMap((section) => {
        const parts: string[] = []
        const walk = (node: Node) => {
          if (node.nodeType === 3) {
            const value = node.nodeValue?.trim()
            if (value) parts.push(value)
            return
          }
          for (const child of Array.from(node.childNodes)) walk(child)
        }
        walk(section)
        return parts
      })
      .join(" ")
    expect(pageOwnedSectionsText).not.toMatch(/DOS\s*Claw|\bAER\b/i)

    // Interactive workspace mounted with 3 presets, live A4 preview, zero-custody, privacy, and non-binding notice
    expect(doc.querySelector("[data-csr-proposal-tool]")).not.toBeNull()
    expect(doc.querySelectorAll("[data-sector-preset]")).toHaveLength(3)
    expect(doc.querySelector("[data-a4-proposal-preview]")).not.toBeNull()
    expect(doc.querySelector("[data-preview-zero-custody]")?.textContent).toContain("KHÔNG giữ tiền")
    expect(doc.querySelector("[data-privacy-notice]")?.textContent).toContain("localStorage")
    expect(doc.querySelector("[data-non-binding-disclaimer]")?.textContent).toContain(
      "KHÔNG phải hợp đồng cam kết pháp lý ràng buộc"
    )

    // Give v87D: zero-PII scenario copy button + InfoTip + .txt/.md local download buttons (all secondary, min-h-11)
    const shareWrap = doc.querySelector("[data-csr-share-scenario]")
    expect(shareWrap).not.toBeNull()
    const shareBtn = shareWrap?.querySelector("button")
    expect(shareBtn?.textContent).toContain("Sao chép link kịch bản")
    expect(shareBtn?.className).toContain("btn-secondary")
    expect(shareBtn?.className).toContain("min-h-11")
    expect(shareWrap?.querySelector('[data-slot="infotip"]')).not.toBeNull()

    // Give v105E (DOS/Give#1439): 1-click executive pitch copy button (secondary, min-h-11, print:hidden)
    const execPitchWrap = doc.querySelector("[data-csr-executive-pitch]")
    expect(execPitchWrap).not.toBeNull()
    expect(execPitchWrap?.className).toContain("print:hidden")
    const execPitchBtn = execPitchWrap?.querySelector("button")
    expect(execPitchBtn?.textContent).toContain("Chép tin nhắn gửi Sếp / Ban CSR")
    expect(execPitchBtn?.className).toContain("btn-secondary")
    expect(execPitchBtn?.className).toContain("min-h-11")
    expect(execPitchBtn?.className).toContain("print:hidden")
    expect(execPitchWrap?.querySelector('[data-slot="infotip"]')).not.toBeNull()

    const downloadTxtBtn = doc.querySelector("[data-download-pitch-txt]")
    expect(downloadTxtBtn?.textContent).toContain("Tải file .txt")
    expect(downloadTxtBtn?.className).toContain("btn-secondary")
    expect(downloadTxtBtn?.className).toContain("min-h-11")

    const downloadMdBtn = doc.querySelector("[data-download-dossier-md]")
    expect(downloadMdBtn?.textContent).toContain("Tải file .md")
    expect(downloadMdBtn?.className).toContain("btn-secondary")
    expect(downloadMdBtn?.className).toContain("min-h-11")

    const workspaceSection = doc.querySelector("#soan-de-xuat")
    expect(workspaceSection?.querySelectorAll(".btn-primary")).toHaveLength(1)
    expect(workspaceSection?.querySelector(".btn-primary")?.textContent).toContain("In / Lưu PDF A4")
    expect(html).toContain("Khoản 2 Điều 8")
    expect(html).not.toContain("Điều 7")
    expect(doc.body.textContent ?? "").not.toMatch(/zero-custody/i)
    expect(doc.body.textContent ?? "").not.toContain("≤ 90 ngày NĐ 93")

    // FAQ accordion keeps all answers in SSR HTML and emits valid WebApplication + BreadcrumbList + FAQPage JSON-LD via safeJsonLd
    for (const faq of CSR_PROPOSAL_FAQS) {
      expect(html).toContain(faq.question)
      expect(html).toContain(faq.answer)
    }
    const jsonLdScripts = Array.from(doc.querySelectorAll('script[type="application/ld+json"]'))
    expect(jsonLdScripts).toHaveLength(3)
    const parsedJsonLds = jsonLdScripts.map((script) => {
      const raw = script.textContent ?? "{}"
      expect(detectTextPiiKinds(raw)).toEqual([])
      expect(raw).not.toMatch(/20%|TT\s*96\/2015|Thông tư 96|thuế\s*TNDN|\bCIT\b|DOS\s*Claw|DOSafe|\bNAPAS\b|\bAER\b/i)
      return JSON.parse(raw) as Record<string, unknown>
    })

    const webAppLd = parsedJsonLds.find((item) => item["@type"] === "WebApplication")
    expect(webAppLd).toMatchObject({
      "@context": "https://schema.org",
      "@type": "WebApplication",
      url: "https://give.vn/de-xuat-csr",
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
        { "@type": "ListItem", position: 2, name: "Tạo đề xuất tài trợ CSR 1:1", item: "https://give.vn/de-xuat-csr" },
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
    expect(jsonLd?.mainEntity).toHaveLength(CSR_PROPOSAL_FAQS.length)

    // Bottom conversion strip has strictly 1 .btn-primary (/tao-chien-dich) + canonical links
    const bottomSection = topSections[topSections.length - 1]
    expect(bottomSection.querySelectorAll(".btn-primary")).toHaveLength(1)
    expect(bottomSection.querySelector('.btn-primary[href="/tao-chien-dich"]')).not.toBeNull()
    expect(bottomSection.querySelector('a[href="/doanh-nghiep"]')).not.toBeNull()
    expect(bottomSection.querySelector('a[href="/don-vi-to-chuc"]')).not.toBeNull()
    expect(bottomSection.querySelector('a[href="/nghi-dinh-93"]')).not.toBeNull()
    const bottomBudgetLink = bottomSection.querySelector('a[href="/du-toan"]')
    expect(bottomBudgetLink).not.toBeNull()
    expect(bottomBudgetLink?.className).toContain("min-h-11")
    expect(bottomBudgetLink?.className).toContain("link")
    expect(bottomBudgetLink?.className).not.toContain("btn-primary")
    const bottomAssistantLink = bottomSection.querySelector('a[href="/tro-ly"]')
    expect(bottomAssistantLink).not.toBeNull()
    expect(bottomAssistantLink?.textContent).toContain("Trợ lý AI Give")
    expect(bottomAssistantLink?.className).toContain("min-h-11")
    expect(bottomAssistantLink?.className).toContain("link")
    expect(bottomAssistantLink?.className).not.toContain("btn-primary")
    expect(bottomSection.querySelector('a[href="/minh-bach"]')).not.toBeNull()

    // Only canonical Vietnamese routes (zero legacy English slugs)
    const hrefs = [...doc.querySelectorAll("a[href]")].map((el) => el.getAttribute("href") ?? "")
    for (const href of hrefs) {
      expect(href).not.toMatch(
        /^\/(?:campaigns|demo|transparency|for-sponsors|for-organizers|create|statement-checker|csr-proposal|assistant|ai-assistant|chat)\b/
      )
    }

    // Strict semantic tokens only: zero raw Tailwind palette classes
    expect(html).not.toMatch(
      /\b(?:bg|text|border)-(?:white|black|gray|slate|zinc|neutral|stone|emerald|green|orange|red|blue)-/
    )

    // Zero nested bordered cards
    expect(doc.querySelectorAll(".card .card")).toHaveLength(0)
  })

  it("maintains unique DOM IDs and sequential heading hierarchy without skipped levels", () => {
    const { doc } = renderCsrProposalPage()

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

  it("emits route-scoped A4 @page print CSS on the printable CSR proposal workspace without breaking existing print sections (DOS/Give#1275)", () => {
    const { doc } = renderCsrProposalPage()

    const printStyles = doc.querySelectorAll("style[data-decree93-print-css]")
    expect(printStyles).toHaveLength(1)
    const css = printStyles[0].textContent ?? ""
    expect(css).toContain(DECREE_93_A4_PRINT_CSS)
    expect(css).toContain("@page { size: A4 portrait; margin: 14mm 12mm 16mm 12mm; }")
    expect(css).toContain("display: table-header-group;")
    expect(css).toContain("break-after: avoid;")
    expect(css).toContain(".decree93-report-root h4")

    const workspace = doc.querySelector("#soan-de-xuat")
    expect(workspace?.className.split(/\s+/)).toContain("decree93-report-root")
    expect(workspace?.querySelector("[data-a4-proposal-preview]")).not.toBeNull()
    expect(workspace?.querySelector("[data-non-binding-disclaimer] p.print\\:block")).not.toBeNull()
    expect(workspace?.querySelectorAll("[data-a4-proposal-preview] h4").length).toBeGreaterThanOrEqual(4)

    // Non-printable sections remain hidden in print so PDF stays a clean 1-page A4 sheet
    const topSections = [...doc.body.children].filter((el) => el.tagName === "SECTION")
    expect(topSections[0].className.split(/\s+/)).toContain("print:hidden")
    expect(doc.querySelector("#nguyen-tac-de-xuat-csr")?.className.split(/\s+/)).toContain("print:hidden")
    expect(doc.querySelector("#hoi-dap-de-xuat-csr")?.className.split(/\s+/)).toContain("print:hidden")
    expect(topSections[topSections.length - 1].className.split(/\s+/)).toContain("print:hidden")

    // Contextual SEO deep link to canonical /huong-dan/tai-tro-doi-ung-csr stays print:hidden so A4 prints stay spotless (Give v105B -> v109E, DOS/Give#1484)
    expect(doc.querySelector('a[href="/huong-dan#tai-tro-doi-ung-csr"]')).toBeNull()
    const guideLink = doc.querySelector<HTMLAnchorElement>('a[href="/huong-dan/tai-tro-doi-ung-csr"]')
    expect(guideLink).not.toBeNull()
    expect(guideLink?.textContent?.trim()).toBe("Xem hướng dẫn chi tiết →")
    expect(guideLink?.className).toContain("min-h-11")
    expect(guideLink?.className).toContain("link")
    expect(guideLink?.className).toContain("print:hidden")
    expect(guideLink?.className).not.toContain("btn-primary")
    expect(PUBLIC_GUIDES.some((g) => g.id === "tai-tro-doi-ung-csr")).toBe(true)
  })
})
