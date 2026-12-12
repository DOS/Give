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

describe("StatementCheckerPage (/kiem-tra-sao-ke, DOS/Give#528)", () => {
  it("exports Vietnamese metadata with /kiem-tra-sao-ke canonical and OpenGraph", () => {
    expect(metadata.title).toContain("Thử đọc & đối soát sao kê ngân hàng trong 5 giây")
    expect(metadata.description).toContain("100% trên trình duyệt")
    expect(metadata.description).toContain("9 ngân hàng VN")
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

  it("renders hero, privacy guarantee callout, preloaded MB Bank checker, and bottom conversion strip", () => {
    const { html, doc } = renderCheckerPage()

    // Single H1
    const h1s = doc.querySelectorAll("h1")
    expect(h1s).toHaveLength(1)
    expect(h1s[0].textContent).toContain("Thử đọc & đối soát sao kê ngân hàng trong 5 giây")

    // Hero region has strictly 1 primary CTA (#kiem-tra-sao-ke) + quiet link (/trai-nghiem)
    const sections = [...doc.querySelectorAll("section")]
    const hero = sections[0]
    expect(hero.querySelectorAll(".btn-primary")).toHaveLength(1)
    expect(hero.querySelector('.btn-primary[href="#kiem-tra-sao-ke"]')?.textContent?.trim()).toBe(
      "Thử ngay với sao kê mẫu"
    )
    expect(hero.querySelector('a[href="/trai-nghiem"]')?.textContent?.trim()).toBe("Xem chiến dịch mẫu 60 giây")
    const heroPosterLink = hero.querySelector('a[href="/tao-poster-qr"]')
    expect(heroPosterLink).not.toBeNull()
    expect(heroPosterLink?.textContent).toContain("Poster VietQR")
    expect(heroPosterLink?.className).toContain("min-h-11")
    expect(heroPosterLink?.className).toContain("link")
    expect(heroPosterLink?.className).not.toContain("btn-primary")

    // Prominent zero-upload privacy guarantee callout
    const privacyCallout = doc.querySelector("[data-privacy-guarantee]")
    expect(privacyCallout?.textContent).toContain("100% xử lý ngay trên trình duyệt")
    expect(privacyCallout?.textContent).toContain("KHÔNG bao giờ được tải lên máy chủ")

    // Interactive workspace preloads MB Bank sample in 0 clicks with PII already masked
    expect(doc.querySelector("[data-statement-checker]")).not.toBeNull()
    expect(doc.querySelector('[data-source-badge="sample"]')?.textContent).toContain("Dữ liệu mẫu minh họa")
    expect(doc.querySelector('[data-detected-bank="mb"]')?.textContent).toContain("MB Bank")
    expect(doc.querySelector('[data-balance-status="continuous"]')?.textContent).toContain("Khớp số dư liên tục")
    expect(html).toContain("9 ngân hàng lớn tại Việt Nam")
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

    // Strict semantic tokens only: zero raw Tailwind palette classes
    expect(html).not.toMatch(
      /\b(?:bg|text|border)-(?:white|black|gray|slate|zinc|neutral|stone|emerald|green|orange|red|blue)-/
    )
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
