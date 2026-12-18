// @vitest-environment happy-dom
import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it } from "vitest"

import { GIVE_CONTACT_EMAIL, GIVE_CONTACT_HREF } from "@/lib/contact"

import AboutPage, { ABOUT_FAQS, metadata } from "./page"

const RAW_PALETTE_REGEX =
  /\b(?:bg|text|border)-(?:white|black|gray|slate|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-/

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

describe("AboutPage (/gioi-thieu, DOS/Give#544)", () => {
  it("exports canonical and OpenGraph metadata in Vietnamese", () => {
    expect(metadata.title).toBe("Giới thiệu Give — Nền tảng gây quỹ minh bạch không giữ tiền")
    expect(metadata.description).toContain("không giữ tiền")
    expect(metadata.description).toContain("0% phí nền tảng")
    expect(metadata.description).toContain("dưới 60 giây cho 15 ngân hàng")
    expect(metadata.description).toContain("47 ngân hàng NAPAS")
    expect(metadata.description).toContain("PDF/CSV/Excel")
    expect(metadata.description).not.toContain("9 ngân hàng Việt Nam")
    expect(metadata.description).not.toMatch(/\b5 ngân hàng\b/)
    expect(metadata.alternates?.canonical).toBe("/gioi-thieu")
    expect(metadata.openGraph).toMatchObject({
      type: "website",
      siteName: "Give",
      locale: "vi_VN",
      title: "Giới thiệu Give — Nền tảng gây quỹ minh bạch không giữ tiền · Give",
      url: "/gioi-thieu",
    })
  })

  it("covers zero-custody, 0% fee, Give & Back modes, 9 banks, Decree 93, DOS Labs Vietnam, and editorial cross-links", () => {
    const { doc } = renderAboutPage()
    const text = doc.body.textContent ?? ""

    expect(text).toContain("Give không giữ tiền")
    expect(text).toContain("không giữ hộ tiền")
    expect(text).toContain("VietQR")
    expect(text).toContain("0% phí nền tảng")
    expect(text).toContain("Give — Từ thiện linh hoạt")
    expect(text).toContain("Back — Dự án sáng tạo (Chỉ thu khi đạt đủ 100% mục tiêu)")
    expect(text).toContain("chỉ thu khi đạt đủ 100% mục tiêu")
    expect(text).toContain("chỉ phân tích tạm thời, không lưu ảnh trên máy chủ")
    expect(text).toContain("Nghị định 93/2021")
    expect(text).toContain("DOS Labs Vietnam")
    expect(text).toContain("47 ngân hàng NAPAS")
    expect(text).toContain("dưới 60 giây cho 15 ngân hàng")
    expect(text).toContain("đối soát chéo chống trùng")
    expect(text).toContain("PDF gốc kỹ thuật số")
    expect(text).toContain("9 mẫu sao kê")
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
      "Vietcombank cá nhân",
      "OCB",
      "VPBank cá nhân",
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
      "/kiem-tra-ai",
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

    // FAQ accordion renders all curated About FAQs.
    const faqSection = doc.querySelector("#hoi-dap-gioi-thieu")!
    expect(faqSection).not.toBeNull()
    expect(faqSection.querySelectorAll('[data-slot="accordion-trigger"]')).toHaveLength(ABOUT_FAQS.length)
  })

  it("enforces DESIGN.md, canonical links, heading outline, unique IDs, and valid FAQPage JSON-LD", () => {
    const { html, doc } = renderAboutPage()

    // Single H1 and sequential heading levels.
    expect(doc.querySelectorAll("h1")).toHaveLength(1)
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
    expect(toolsSection.querySelector('a[href="/kiem-tra-ai"]')).not.toBeNull()
    expect(toolsSection.querySelector('a[href="/tao-chien-dich"]')).not.toBeNull()
    expect(toolsSection.textContent).toContain("Trợ lý AI viết chiến dịch & Kiểm tra Nghị định 93 + DOSafe")
    expect(toolsSection.textContent).toContain("không tự ghi đè")
    expect(toolsSection.textContent).toContain("Nghị định 13")
    for (const tipId of [
      "#about-pillar-napas-info",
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
    expect(html).not.toMatch(
      /zero-custody|append-only|all-or-nothing|webhook|HMAC-SHA512|sub-merchant|Master Merchant/i
    )
    for (const copy of [
      doc.body.textContent ?? "",
      String(metadata.title ?? ""),
      String(metadata.description ?? ""),
      doc.querySelector('script[type="application/ld+json"]')?.textContent ?? "",
    ]) {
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
