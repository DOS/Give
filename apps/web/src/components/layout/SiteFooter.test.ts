import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it } from "vitest"

import { SiteFooter } from "./SiteFooter"

const html = renderToStaticMarkup(createElement(SiteFooter))

const LINK_ROW_RE = 'class="relative flex min-h-11 w-fit items-center sm:min-h-9"'
const LINK_CLASS_RE = 'class="[^"]*min-h-11[^"]*sm:min-h-7[^"]*"'

describe("SiteFooter", () => {
  it("links Give's contact address under the brand line with >= 44px mobile touch targets (DOS/Give#205, #676)", () => {
    const row = html.match(/<p class="([^"]*)"><a href="mailto:hi@give\.vn" class="([^"]*)">([^<]*)<\/a><\/p>/)
    expect(row).not.toBeNull()
    expect(row?.[3]).toBe("Liên hệ: hi@give.vn")
    // >= 44px touch target on mobile, returning to 28px box in 36px row from sm: (DESIGN.md 6, Focus ring; 7).
    expect(row?.[1].split(" ")).toEqual(expect.arrayContaining(["mt-1", "relative", "min-h-11", "sm:min-h-9", "w-fit"]))
    expect(row?.[2].split(" ")).toEqual(
      expect.arrayContaining(["min-h-11", "sm:min-h-7", "text-muted", "before:absolute"])
    )
    expect(html.indexOf("Give không giữ tiền.")).toBeLessThan(html.indexOf("mailto:hi@give.vn"))
  })

  it("ensures every footer link has a >= 44px mobile touch target without bloating desktop height (DOS/Give#676)", () => {
    const linkMatches = [...html.matchAll(/<a [^>]*class="([^"]*)"[^>]*>/g)]
    expect(linkMatches.length).toBeGreaterThanOrEqual(20)
    for (const match of linkMatches) {
      const classes = match[1].split(/\s+/)
      expect(classes).toContain("min-h-11")
      expect(classes).toContain("sm:min-h-7")
    }
  })

  it("keeps the sitemap links in the same rows", () => {
    expect(html).toMatch(
      new RegExp(`<li ${LINK_ROW_RE}><a ${LINK_CLASS_RE} href="\\/chien-dich">Khám phá chiến dịch<\\/a><\\/li>`)
    )
  })

  it("links /minh-bach under the Minh bạch column (DOS/Give#376)", () => {
    const minhBachNav = html.match(/<nav aria-label="Minh bạch"[^>]*>([\s\S]*?)<\/nav>/)
    expect(minhBachNav).not.toBeNull()
    expect(minhBachNav?.[1]).toMatch(
      new RegExp(
        `<li ${LINK_ROW_RE}><a ${LINK_CLASS_RE} href="\\/minh-bach">Cam kết minh bạch &amp; sổ cái<\\/a><\\/li>`
      )
    )
  })

  it("links /don-vi-to-chuc and /doanh-nghiep cleanly inside the existing 4-column footer (DOS/Give#513)", () => {
    // Strictly 3 <nav> columns plus the brand column = 4-column footer (DESIGN.md 7).
    expect(html.match(/<nav\b/g)).toHaveLength(3)

    const gayQuyNav = html.match(/<nav aria-label="Gây quỹ"[^>]*>([\s\S]*?)<\/nav>/)
    expect(gayQuyNav).not.toBeNull()
    expect(gayQuyNav?.[1]).toMatch(
      new RegExp(`<li ${LINK_ROW_RE}><a ${LINK_CLASS_RE} href="\\/nha-sang-tao">Nhà sáng tạo tiên phong<\\/a><\\/li>`)
    )
    expect(gayQuyNav?.[1]).toMatch(
      new RegExp(
        `<li ${LINK_ROW_RE}><a ${LINK_CLASS_RE} href="\\/don-vi-to-chuc">Dành cho tổ chức gây quỹ<\\/a><\\/li>`
      )
    )

    const minhBachNav = html.match(/<nav aria-label="Minh bạch"[^>]*>([\s\S]*?)<\/nav>/)
    expect(minhBachNav).not.toBeNull()
    expect(minhBachNav?.[1]).toMatch(
      new RegExp(`<li ${LINK_ROW_RE}><a ${LINK_CLASS_RE} href="\\/doanh-nghiep">Tài trợ đối ứng CSR<\\/a><\\/li>`)
    )
  })

  it("links /trai-nghiem under the Minh bạch column while keeping exact 3 <nav> columns (DOS/Give#521)", () => {
    // Strictly 3 <nav> columns plus the brand column = 4-column footer (DESIGN.md 7).
    expect(html.match(/<nav\b/g)).toHaveLength(3)

    const minhBachNav = html.match(/<nav aria-label="Minh bạch"[^>]*>([\s\S]*?)<\/nav>/)
    expect(minhBachNav).not.toBeNull()
    expect(minhBachNav?.[1]).toMatch(
      new RegExp(
        `<li ${LINK_ROW_RE}><a ${LINK_CLASS_RE} href="\\/trai-nghiem">Trải nghiệm thử \\(Demo 60s\\)<\\/a><\\/li>`
      )
    )
  })

  it("links /nghi-dinh-93 under Minh bạch and exposes canonical Trust & Legal links while preserving exact 3 <nav> elements (DOS/Give#545)", () => {
    // Strictly 3 <nav> columns plus the brand column = 4-column footer (DESIGN.md 7).
    expect(html.match(/<nav\b/g)).toHaveLength(3)

    const minhBachNav = html.match(/<nav aria-label="Minh bạch"[^>]*>([\s\S]*?)<\/nav>/)
    expect(minhBachNav).not.toBeNull()
    expect(minhBachNav?.[1]).toMatch(
      new RegExp(`<li ${LINK_ROW_RE}><a ${LINK_CLASS_RE} href="\\/nghi-dinh-93">Kiểm tra Nghị định 93<\\/a><\\/li>`)
    )

    for (const [href, label] of [
      ["/gioi-thieu", "Giới thiệu"],
      ["/dieu-khoan", "Điều khoản"],
      ["/bao-mat", "Bảo mật"],
      ["/lien-he", "Liên hệ"],
    ]) {
      const escapedHref = href.replaceAll("/", "\\/")
      expect(html).toMatch(
        new RegExp(
          `<li class="relative flex min-h-11 w-fit items-center"><a ${LINK_CLASS_RE} href="${escapedHref}">${label}<\\/a><\\/li>`
        )
      )
    }

    // Zero legacy English URLs in footer links.
    for (const legacyHref of ["/about", "/terms", "/privacy", "/contact", "/decree-93", "/nd-93"]) {
      expect(html).not.toContain(`href="${legacyHref}"`)
    }
  })

  it("links /kiem-tra with plain Vietnamese anti-scam copy under Minh bạch while strictly preserving 3 <nav> elements (DOS/Give#558, #1383)", () => {
    // Strictly 3 <nav> columns plus the brand column = 4-column footer (DESIGN.md 7).
    expect(html.match(/<nav\b/g)).toHaveLength(3)

    const minhBachNav = html.match(/<nav aria-label="Minh bạch"[^>]*>([\s\S]*?)<\/nav>/)
    expect(minhBachNav).not.toBeNull()
    expect(minhBachNav?.[1]).toMatch(
      new RegExp(
        `<li ${LINK_ROW_RE}><a ${LINK_CLASS_RE} href="\\/kiem-tra">Kiểm tra chiến dịch &amp; cảnh báo lừa đảo<\\/a><\\/li>`
      )
    )

    for (const legacyHref of ["/ai-check", "/scam-check", "/check", "/kiem-tra-ai"]) {
      expect(html).not.toContain(`href="${legacyHref}"`)
    }
  })

  it("links /du-toan and /de-xuat-csr under Gây quỹ while strictly preserving 3 <nav> elements (DOS/Give#553)", () => {
    // Strictly 3 <nav> columns plus the brand column = 4-column footer (DESIGN.md 7).
    expect(html.match(/<nav\b/g)).toHaveLength(3)

    const gayQuyNav = html.match(/<nav aria-label="Gây quỹ"[^>]*>([\s\S]*?)<\/nav>/)
    expect(gayQuyNav).not.toBeNull()
    expect(gayQuyNav?.[1]).toMatch(
      new RegExp(`<li ${LINK_ROW_RE}><a ${LINK_CLASS_RE} href="\\/du-toan">Lập dự toán chiến dịch<\\/a><\\/li>`)
    )
    expect(gayQuyNav?.[1]).toMatch(
      new RegExp(`<li ${LINK_ROW_RE}><a ${LINK_CLASS_RE} href="\\/de-xuat-csr">Tạo đề xuất tài trợ CSR<\\/a><\\/li>`)
    )

    for (const legacyHref of ["/budget-planner", "/budget", "/csr-proposal", "/sponsor-proposal"]) {
      expect(html).not.toContain(`href="${legacyHref}"`)
    }
  })

  it("links /tro-ly under Minh bạch while strictly preserving 3 <nav> elements (DOS/Give#577)", () => {
    // Strictly 3 <nav> columns plus the brand column = 4-column footer (DESIGN.md 7).
    expect(html.match(/<nav\b/g)).toHaveLength(3)

    const minhBachNav = html.match(/<nav aria-label="Minh bạch"[^>]*>([\s\S]*?)<\/nav>/)
    expect(minhBachNav).not.toBeNull()
    expect(minhBachNav?.[1]).toMatch(
      new RegExp(`<li ${LINK_ROW_RE}><a ${LINK_CLASS_RE} href="\\/tro-ly">Trợ lý AI Give<\\/a><\\/li>`)
    )

    for (const legacyHref of ["/assistant", "/ai-assistant", "/chat"]) {
      expect(html).not.toContain(`href="${legacyHref}"`)
    }
  })

  it("links /tao-poster-qr under Gây quỹ while strictly preserving 3 <nav> elements (DOS/Give#587)", () => {
    // Strictly 3 <nav> columns plus the brand column = 4-column footer (DESIGN.md 7).
    expect(html.match(/<nav\b/g)).toHaveLength(3)

    const gayQuyNav = html.match(/<nav aria-label="Gây quỹ"[^>]*>([\s\S]*?)<\/nav>/)
    expect(gayQuyNav).not.toBeNull()
    expect(gayQuyNav?.[1]).toMatch(
      new RegExp(`<li ${LINK_ROW_RE}><a ${LINK_CLASS_RE} href="\\/tao-poster-qr">Tạo Poster VietQR<\\/a><\\/li>`)
    )

    for (const legacyHref of ["/qr-poster", "/poster-qr", "/vietqr-poster"]) {
      expect(html).not.toContain(`href="${legacyHref}"`)
    }
  })

  it("links /kiem-tra-sao-ke under Minh bạch while strictly preserving 3 <nav> elements (DOS/Give#821)", () => {
    // Strictly 3 <nav> columns plus the brand column = 4-column footer (DESIGN.md 7).
    expect(html.match(/<nav\b/g)).toHaveLength(3)

    const minhBachNav = html.match(/<nav aria-label="Minh bạch"[^>]*>([\s\S]*?)<\/nav>/)
    expect(minhBachNav).not.toBeNull()
    expect(minhBachNav?.[1]).toMatch(
      new RegExp(`<li ${LINK_ROW_RE}><a ${LINK_CLASS_RE} href="\\/kiem-tra-sao-ke">Kiểm tra sao kê<\\/a><\\/li>`)
    )

    expect(html).not.toContain('href="/demo/statement-checker"')
  })

  it("links /huong-dan under Minh bạch while strictly preserving 3 <nav> elements (DOS/Give#1425)", () => {
    // Strictly 3 <nav> columns plus the brand column = 4-column footer (DESIGN.md 7).
    expect(html.match(/<nav\b/g)).toHaveLength(3)

    const minhBachNav = html.match(/<nav aria-label="Minh bạch"[^>]*>([\s\S]*?)<\/nav>/)
    expect(minhBachNav).not.toBeNull()
    expect(minhBachNav?.[1]).toMatch(
      new RegExp(`<li ${LINK_ROW_RE}><a ${LINK_CLASS_RE} href="\\/huong-dan">Hướng dẫn<\\/a><\\/li>`)
    )

    for (const legacyHref of ["/guides", "/guide", "/help"]) {
      expect(html).not.toContain(`href="${legacyHref}"`)
    }
  })

  it("renders zero vendor jargon (DOSafe, DOS Claw, NAPAS) in SiteFooter (DOS/Give#1119)", () => {
    expect(html).not.toMatch(/DOSafe|DOS\s*Claw|\bNAPAS\b/i)
  })
})
