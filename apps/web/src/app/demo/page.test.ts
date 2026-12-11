// @vitest-environment happy-dom
import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it } from "vitest"

import { DEMO_BANK_ACCOUNT, DEMO_DISCLAIMER_TITLE } from "@/lib/demo-campaign"

import DemoPage, { metadata } from "./page"

function renderDemoPage() {
  const html = renderToStaticMarkup(createElement(DemoPage)).replace(/\u00a0/g, " ")
  const doc = new DOMParser().parseFromString(html, "text/html")
  return { html, doc }
}

describe("DemoPage (/demo, DOS/Give#520)", () => {
  it("exports Vietnamese metadata with /demo canonical and OpenGraph", () => {
    expect(metadata.title).toContain("Nước sạch Vùng cao Bản Mây")
    expect(metadata.description).toContain("đối ứng CSR 1:1")
    expect(metadata.description).toContain("Nghị định 93/2021")
    expect(metadata.alternates?.canonical).toBe("/demo")
    expect(metadata.openGraph).toMatchObject({
      type: "website",
      siteName: "Give",
      locale: "vi_VN",
      url: "/demo",
    })
  })

  it("renders hero, top & bottom disclaimers, progress snapshot, 4-tab showcase, and bottom conversion links", () => {
    const { html, doc } = renderDemoPage()

    // Single H1
    const h1s = doc.querySelectorAll("h1")
    expect(h1s).toHaveLength(1)
    expect(h1s[0].textContent).toContain("Nước sạch Vùng cao Bản Mây")

    // Hero has strictly 1 primary CTA (#trai-nghiem) and quiet links (/demo/statement-checker, /for-sponsors)
    const sections = [...doc.querySelectorAll("section")]
    const hero = sections[0]
    expect(hero.querySelectorAll(".btn-primary")).toHaveLength(1)
    expect(hero.querySelector('.btn-primary[href="#trai-nghiem"]')?.textContent?.trim()).toBe("Bắt đầu trải nghiệm")
    const heroCheckerLink = hero.querySelector('a[href="/demo/statement-checker"]')
    expect(heroCheckerLink?.textContent?.trim()).toBe("Thử đối soát file sao kê ngân hàng")
    expect(heroCheckerLink?.className).toContain("min-h-11")
    expect(heroCheckerLink?.className).not.toContain("btn-primary")
    expect(hero.querySelector('a[href="/for-sponsors"]')?.textContent?.trim()).toBe("Tài trợ đối ứng CSR")

    // Unmistakable top & bottom demo disclaimers
    const topDisclaimer = doc.querySelector("[data-demo-top-disclaimer]")
    const bottomDisclaimer = doc.querySelector("[data-demo-bottom-disclaimer]")
    expect(topDisclaimer?.textContent).toContain(DEMO_DISCLAIMER_TITLE)
    expect(topDisclaimer?.textContent).toContain("không chuyển tiền")
    expect(bottomDisclaimer?.textContent).toContain(DEMO_DISCLAIMER_TITLE)
    expect(bottomDisclaimer?.textContent).toContain("không chuyển tiền")

    // Progress snapshot displays reconciled VND totals
    const snapshot = doc.querySelector("[data-demo-progress-snapshot]")!
    expect(snapshot).not.toBeNull()
    expect(snapshot.textContent).toContain("180.000.000 ₫")
    expect(snapshot.textContent).toContain("120.000.000 ₫")
    expect(snapshot.textContent).toContain("300.000.000 ₫")
    expect(snapshot.textContent).toContain("210.000.000 ₫")
    expect(snapshot.textContent).toContain("90.000.000 ₫")

    // Interactive 4-tab showcase mounted with fake bank details & stamp
    expect(doc.querySelector("[data-demo-showcase]")).not.toBeNull()
    expect(doc.querySelectorAll('[role="tab"]')).toHaveLength(4)
    expect(html).toContain(DEMO_BANK_ACCOUNT.bankName)
    expect(html).toContain(DEMO_BANK_ACCOUNT.accountNumber)
    expect(html).toContain(DEMO_BANK_ACCOUNT.qrStampText)

    // Bottom conversion strip: 1 primary CTA (/start) + quiet links (/demo/statement-checker, /for-sponsors, /for-organizers)
    const bottomSection = sections[sections.length - 1]
    expect(bottomSection.querySelectorAll(".btn-primary")).toHaveLength(1)
    expect(bottomSection.querySelector('.btn-primary[href="/start"]')?.textContent?.trim()).toBe(
      "Tạo chiến dịch thật miễn phí"
    )
    const bottomCheckerLink = bottomSection.querySelector('a[href="/demo/statement-checker"]')
    expect(bottomCheckerLink?.textContent?.trim()).toBe("Thử đối soát file sao kê ngân hàng")
    expect(bottomCheckerLink?.className).toContain("min-h-11")
    expect(bottomCheckerLink?.className).not.toContain("btn-primary")
    expect(bottomSection.querySelector('a[href="/for-sponsors"]')).not.toBeNull()
    expect(bottomSection.querySelector('a[href="/for-organizers"]')).not.toBeNull()

    // Strict semantic tokens only: zero raw Tailwind palette classes
    expect(html).not.toMatch(/\b(?:bg|text|border)-(?:white|black|gray|slate|zinc|neutral|stone|emerald|green|orange)-/)
    // Zero real EMVCo VietQR or real bank BINs in rendered HTML
    expect(html).not.toMatch(/000201/)
    expect(html).not.toMatch(/\b9704\d{2}\b/)
  })

  it("maintains unique DOM IDs and sequential heading hierarchy without skipped levels", () => {
    const { doc } = renderDemoPage()

    // Zero duplicate HTML IDs
    const ids = Array.from(doc.querySelectorAll("[id]")).map((el) => el.id)
    expect(ids.length).toBeGreaterThan(0)
    expect(new Set(ids).size).toBe(ids.length)

    // Sequential heading outline (h1 -> h2 -> h3 -> h4, never skipping a level)
    const headingLevels = Array.from(doc.querySelectorAll("h1, h2, h3, h4, h5, h6")).map((el) =>
      Number(el.tagName.slice(1))
    )
    expect(headingLevels[0]).toBe(1)
    for (let i = 1; i < headingLevels.length; i += 1) {
      expect(headingLevels[i] - headingLevels[i - 1]).toBeLessThanOrEqual(1)
    }
  })
})
