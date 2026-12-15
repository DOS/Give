// @vitest-environment happy-dom
import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it } from "vitest"

import StatementCheckerPage, { metadata } from "./page"

function renderCheckerPage() {
  const html = renderToStaticMarkup(createElement(StatementCheckerPage)).replace(/\u00a0/g, " ")
  const doc = new DOMParser().parseFromString(html, "text/html")
  return { html, doc }
}

describe("StatementCheckerPage (/kiem-tra-sao-ke, DOS/Give#528, DOS/Give#607, DOS/Give#617, DOS/Give#625)", () => {
  it("exports Vietnamese metadata with /kiem-tra-sao-ke canonical, PDF + CSV/TSV/Excel, 47 NAPAS banks coverage, Decree 13, and OpenGraph", () => {
    expect(metadata.title).toContain("Thử đọc & đối soát sao kê ngân hàng trong 5 giây")
    expect(metadata.description).toContain("PDF (gốc kỹ thuật số)")
    expect(metadata.description).toContain("CSV, TSV và Excel (.xlsx)")
    expect(metadata.description).toContain("100% trên trình duyệt")
    expect(metadata.description).toContain("47 ngân hàng NAPAS")
    expect(metadata.description).toContain("Nghị định 13/2023")
    expect(metadata.description).toContain("0 tải lên máy chủ")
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
    ]) {
      expect(metadata.description).toContain(bank)
    }
    expect(metadata.description).not.toContain("5 ngân hàng")
    expect(metadata.alternates?.canonical).toBe("/kiem-tra-sao-ke")
    expect(metadata.openGraph).toMatchObject({
      type: "website",
      siteName: "Give",
      locale: "vi_VN",
      url: "/kiem-tra-sao-ke",
    })
  })

  it("renders hero, feature badges, privacy guarantee callout, dropzone-first checker, cross-link, FAQ accordion + JSON-LD, and bottom conversion strip", () => {
    const { html, doc } = renderCheckerPage()

    // Single H1
    const h1s = doc.querySelectorAll("h1")
    expect(h1s).toHaveLength(1)
    expect(h1s[0].textContent).toContain("Thử đọc & đối soát sao kê ngân hàng trong 5 giây")

    // Hero region has strictly 1 primary CTA (#kiem-tra-sao-ke) + quiet links + feature highlight badges
    const sections = [...doc.querySelectorAll("section")]
    expect(sections).toHaveLength(4)
    const hero = sections[0]
    expect(hero.querySelectorAll(".btn-primary")).toHaveLength(1)
    expect(hero.querySelector('.btn-primary[href="#kiem-tra-sao-ke"]')?.textContent?.trim()).toBe(
      "Kiểm tra sao kê ngay"
    )
    expect(hero.querySelector('a[href="/trai-nghiem"]')?.textContent?.trim()).toBe("Xem chiến dịch mẫu 60 giây")
    const heroPosterLink = hero.querySelector('a[href="/tao-poster-qr"]')
    expect(heroPosterLink).not.toBeNull()
    expect(heroPosterLink?.textContent).toContain("Poster VietQR")
    expect(heroPosterLink?.className).toContain("min-h-11")
    expect(heroPosterLink?.className).toContain("link")
    expect(heroPosterLink?.className).not.toContain("btn-primary")

    const heroHighlights = hero.querySelector("[data-statement-checker-highlights]")
    expect(heroHighlights).not.toBeNull()
    expect(heroHighlights?.textContent).toContain("PDF gốc kỹ thuật số")
    expect(heroHighlights?.textContent).toContain("47 ngân hàng NAPAS")
    expect(heroHighlights?.textContent).toContain("0 tải lên máy chủ")
    expect(heroHighlights?.textContent).toContain("Nghị định 13")
    expect(heroHighlights?.textContent).toContain("BigInt")

    // Prominent zero-upload privacy guarantee callout (Decree 13/2023 + PDF local processing)
    const privacyCallout = doc.querySelector("[data-privacy-guarantee]")
    expect(privacyCallout?.textContent).toContain("100% xử lý ngay trên trình duyệt")
    expect(privacyCallout?.textContent).toContain("kể cả bộ đọc PDF")
    expect(privacyCallout?.textContent).toContain("KHÔNG bao giờ được tải lên máy chủ")
    expect(privacyCallout?.textContent).toContain("Nghị định 13/2023")

    // Hero social share bar (Zalo, Facebook, Copy Link, Native Share; DOS/Give#731)
    const heroShareBar = hero.querySelector("[data-statement-checker-share]")
    expect(heroShareBar).not.toBeNull()
    expect(heroShareBar?.querySelector('[data-share-action="zalo"]')).not.toBeNull()
    expect(heroShareBar?.querySelector('[data-share-action="facebook"]')).not.toBeNull()
    expect(heroShareBar?.querySelector('[data-share-action="copy"]')).not.toBeNull()

    // Dropzone-first interactive workspace: dropzone precedes sample presets, zero Bước 1/Bước 2
    const checkerWorkspace = doc.querySelector("[data-statement-checker]")!
    expect(checkerWorkspace).not.toBeNull()
    expect(html).not.toContain("Bước 1")
    expect(html).not.toContain("Bước 2")
    const dropzone = doc.querySelector("[data-dropzone]")!
    const sampleStrip = doc.querySelector("[data-sample-strip]")!
    expect(dropzone.compareDocumentPosition(sampleStrip) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(doc.querySelector('[data-source-badge="sample"]')?.textContent).toContain("Dữ liệu mẫu minh họa")
    expect(doc.querySelector('[data-detected-bank="mb"]')?.textContent).toContain("MB Bank")
    expect(doc.querySelector('[data-balance-status="continuous"]')?.textContent).toContain("Khớp số dư liên tục")
    expect(checkerWorkspace.querySelector("[data-statement-result-share]")).not.toBeNull()
    expect(html).toContain("47 ngân hàng NAPAS")
    expect(html).toContain("9 bộ sao kê mẫu")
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
    ]) {
      expect(hero.textContent).toContain(bank)
    }
    expect(html).not.toContain("5 ngân hàng")
    expect(html).not.toContain("5 bộ sao kê mẫu")
    expect(html).toContain("09****123")
    expect(html).toContain("0012****5678")
    expect(html).not.toContain("0900000123")
    expect(html).not.toContain("001200005678")

    // Contextual cross-link banner to /kiem-tra-ai preserved cleanly below <StatementCheckerClient />
    const aiCrosslink = doc.querySelector("[data-ai-image-crosslink]")!
    expect(aiCrosslink).not.toBeNull()
    expect(checkerWorkspace.compareDocumentPosition(aiCrosslink) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(aiCrosslink.textContent).toContain("Chỉ có ảnh chụp bài kêu gọi hoặc biên nhận chuyển khoản?")
    expect(aiCrosslink.textContent).toContain("47 ngân hàng")
    expect(aiCrosslink.textContent).toContain("RAM")
    const aiCrosslinkAnchor = aiCrosslink.querySelector('a[href="/kiem-tra-ai"]')
    expect(aiCrosslinkAnchor).not.toBeNull()
    expect(aiCrosslinkAnchor?.textContent?.trim()).toBe("Quét ảnh tại /kiem-tra-ai →")
    expect(aiCrosslinkAnchor?.className).toContain("btn-secondary")
    expect(aiCrosslinkAnchor?.className).not.toContain("btn-primary")

    // Curated Decree 13 & PDF Verification FAQ Accordion (forceMount) + FAQPage JSON-LD
    const faqSection = doc.querySelector("[data-statement-checker-faq]")!
    expect(faqSection).not.toBeNull()
    expect(aiCrosslink.compareDocumentPosition(faqSection) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(faqSection.querySelectorAll(".btn-primary")).toHaveLength(0)
    const faqTriggers = faqSection.querySelectorAll('[data-slot="accordion-trigger"]')
    expect(faqTriggers).toHaveLength(4)
    expect(faqSection.textContent).toContain("Nghị định 13/2023/NĐ-CP")
    expect(faqSection.textContent).toContain("PDF sao kê gốc kỹ thuật số")
    expect(faqSection.textContent).toContain("JPEG/PNG/WebP")
    expect(faqSection.textContent).toContain("/kiem-tra-ai")
    expect(faqSection.textContent).toContain("mật khẩu")
    expect(faqSection.textContent).toContain("47 ngân hàng NAPAS")
    expect(faqSection.textContent).toContain("BigInt")
    expect(faqSection.textContent).toContain("tổng tối đa 15 dòng")
    expect(faqSection.textContent).toContain("8 KB")

    const jsonLdScripts = doc.querySelectorAll('script[type="application/ld+json"]')
    expect(jsonLdScripts).toHaveLength(1)
    const jsonLd = JSON.parse(jsonLdScripts[0].textContent ?? "{}") as {
      "@context"?: string
      "@type"?: string
      mainEntity?: { "@type"?: string; name: string; acceptedAnswer?: { text: string } }[]
    }
    expect(jsonLd["@context"]).toBe("https://schema.org")
    expect(jsonLd["@type"]).toBe("FAQPage")
    expect(jsonLd.mainEntity).toHaveLength(4)
    const combinedFaqLdText = jsonLd.mainEntity
      ?.map((item) => `${item.name} ${item.acceptedAnswer?.text ?? ""}`)
      .join(" ")
    expect(combinedFaqLdText).toContain("Nghị định 13/2023/NĐ-CP")
    expect(combinedFaqLdText).toContain("JPEG/PNG/WebP")
    expect(combinedFaqLdText).toContain("/kiem-tra-ai")
    expect(combinedFaqLdText).toContain("mật khẩu")
    expect(combinedFaqLdText).toContain("BigInt")
    expect(combinedFaqLdText).toContain("tổng tối đa 15 dòng")
    expect(combinedFaqLdText).toContain("8 KB")

    // Bottom conversion strip has strictly 1 primary CTA (/tao-chien-dich) + quiet links
    const bottomSection = sections[sections.length - 1]
    expect(bottomSection.querySelectorAll(".btn-primary")).toHaveLength(1)
    expect(bottomSection.querySelector('.btn-primary[href="/tao-chien-dich"]')?.textContent?.trim()).toBe(
      "Tạo chiến dịch thật miễn phí"
    )
    expect(bottomSection.querySelector('a[href="/don-vi-to-chuc"]')).not.toBeNull()
    expect(bottomSection.querySelector('a[href="/doanh-nghiep"]')).not.toBeNull()
    const bottomPosterLink = bottomSection.querySelector('a[href="/tao-poster-qr"]')
    expect(bottomPosterLink).not.toBeNull()
    expect(bottomPosterLink?.textContent).toContain("Poster VietQR")
    expect(bottomPosterLink?.className).toContain("min-h-11")
    expect(bottomPosterLink?.className).toContain("link")
    expect(bottomPosterLink?.className).not.toContain("btn-primary")

    // Canonical Vietnamese routes only (no legacy English slugs) & zero nested .card .card
    const hrefs = [...doc.querySelectorAll("a[href]")].map((el) => el.getAttribute("href") ?? "")
    for (const href of hrefs) {
      expect(href).not.toMatch(/^\/(?:qr-poster|poster-qr|vietqr-poster|statement-checker)\b/)
    }
    expect(doc.querySelectorAll(".card .card")).toHaveLength(0)

    // Strict semantic tokens only: zero raw Tailwind palette classes and zero rounded-full pills
    expect(html).not.toMatch(
      /\b(?:bg|text|border)-(?:white|black|gray|slate|zinc|neutral|stone|emerald|green|orange|red|blue)-/
    )
    expect(html).not.toContain("rounded-full")

    // Progressive disclosure via native InfoTip popovers with descriptive aria-labels (DOS/Give#698)
    const infoPopovers = doc.querySelectorAll('[data-slot="infotip-popover"][popover="auto"]')
    const infoTriggers = [...doc.querySelectorAll<HTMLButtonElement>('[data-slot="infotip-trigger"]')]
    expect(infoPopovers.length).toBeGreaterThanOrEqual(5)
    expect(infoTriggers).toHaveLength(infoPopovers.length)
    for (const trigger of infoTriggers) {
      const label = trigger.getAttribute("aria-label")?.trim() ?? ""
      expect(label.length).toBeGreaterThan(10)
      expect(label).not.toMatch(/^[?i]$/i)
    }
    expect(
      hero.querySelector(
        '[data-slot="infotip-trigger"][aria-label="Danh sách 9 ngân hàng Việt Nam hỗ trợ nhận diện tự động"]'
      )
    ).not.toBeNull()
    expect(
      privacyCallout?.querySelector(
        '[data-slot="infotip-trigger"][aria-label="Chi tiết cam kết bảo mật Nghị định 13/2023 và xử lý cục bộ trên trình duyệt"]'
      )
    ).not.toBeNull()
  })

  it("maintains unique DOM IDs and sequential heading hierarchy without skipped levels", () => {
    const { doc } = renderCheckerPage()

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
})
