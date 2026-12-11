// @vitest-environment happy-dom
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it } from "vitest"

import { DEMO_BANK_ACCOUNT, DEMO_DISCLAIMER_TITLE, SAMPLE_CAMPAIGN_SLUGS } from "@/lib/demo-campaign"

import DemoPage, { metadata } from "./page"

async function renderDemoPage(params: Record<string, string | string[] | undefined> = {}) {
  const element = await DemoPage({ searchParams: Promise.resolve(params) })
  const html = renderToStaticMarkup(element).replace(/\u00a0/g, " ")
  const doc = new DOMParser().parseFromString(html, "text/html")
  return { html, doc }
}

describe("DemoPage (/trai-nghiem, DOS/Give#520 & #536)", () => {
  it("exports Vietnamese metadata with /trai-nghiem canonical and OpenGraph", () => {
    expect(metadata.title).toContain("Nước sạch Vùng cao Bản Mây")
    expect(metadata.description).toContain("đối ứng CSR 1:1")
    expect(metadata.description).toContain("Nghị định 93/2021")
    expect(metadata.alternates?.canonical).toBe("/trai-nghiem")
    expect(metadata.openGraph).toMatchObject({
      type: "website",
      siteName: "Give",
      locale: "vi_VN",
      url: "/trai-nghiem",
    })
  })

  it("renders default nuoc-sach-ban-may with 6-project switcher, hero cover, top & bottom disclaimers, progress snapshot, 4-tab showcase, and bottom conversion links", async () => {
    const { html, doc } = await renderDemoPage()

    // 6-project switcher bar
    const switcher = doc.querySelector("[data-demo-project-switcher]")!
    expect(switcher).not.toBeNull()
    const switcherItems = [...switcher.querySelectorAll("[data-demo-switcher-item]")]
    expect(switcherItems).toHaveLength(6)
    expect(switcherItems.map((el) => el.getAttribute("data-demo-switcher-item"))).toEqual([...SAMPLE_CAMPAIGN_SLUGS])
    expect(switcherItems[0].getAttribute("aria-current")).toBe("page")

    // Local SVG cover artwork in Hero
    expect(doc.querySelector('[data-sample-cover="nuoc-sach-ban-may"] svg[aria-hidden="true"]')).not.toBeNull()

    // Single H1
    const h1s = doc.querySelectorAll("h1")
    expect(h1s).toHaveLength(1)
    expect(h1s[0].textContent).toContain("Nước sạch Vùng cao Bản Mây")

    // Hero has strictly 1 primary CTA (#trai-nghiem) and quiet links (/kiem-tra-sao-ke, /doanh-nghiep)
    const sections = [...doc.querySelectorAll("section")]
    const hero = sections[0]
    expect(hero.querySelectorAll(".btn-primary")).toHaveLength(1)
    expect(hero.querySelector('.btn-primary[href="#trai-nghiem"]')?.textContent?.trim()).toBe("Bắt đầu trải nghiệm")
    const heroCheckerLink = hero.querySelector('a[href="/kiem-tra-sao-ke"]')
    expect(heroCheckerLink?.textContent?.trim()).toBe("Thử đối soát file sao kê ngân hàng")
    expect(heroCheckerLink?.className).toContain("min-h-11")
    expect(heroCheckerLink?.className).not.toContain("btn-primary")
    expect(hero.querySelector('a[href="/doanh-nghiep"]')?.textContent?.trim()).toBe("Tài trợ đối ứng CSR")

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

    // Bottom conversion strip: 1 primary CTA (/tao-chien-dich) + quiet links
    const bottomSection = sections[sections.length - 1]
    expect(bottomSection.querySelectorAll(".btn-primary")).toHaveLength(1)
    expect(bottomSection.querySelector('.btn-primary[href="/tao-chien-dich"]')?.textContent?.trim()).toBe(
      "Tạo chiến dịch thật miễn phí"
    )
    const bottomCheckerLink = bottomSection.querySelector('a[href="/kiem-tra-sao-ke"]')
    expect(bottomCheckerLink?.textContent?.trim()).toBe("Thử đối soát file sao kê ngân hàng")
    expect(bottomCheckerLink?.className).toContain("min-h-11")
    expect(bottomCheckerLink?.className).not.toContain("btn-primary")
    expect(bottomSection.querySelector('a[href="/doanh-nghiep"]')).not.toBeNull()
    expect(bottomSection.querySelector('a[href="/don-vi-to-chuc"]')).not.toBeNull()

    // Strict semantic tokens only: zero raw Tailwind palette classes or rounded-full pills
    expect(html).not.toMatch(/\b(?:bg|text|border)-(?:white|black|gray|slate|zinc|neutral|stone|emerald|green|orange)-/)
    expect(html).not.toContain("rounded-full")
    // Zero real EMVCo VietQR or real bank BINs in rendered HTML
    expect(html).not.toMatch(/000201/)
    expect(html).not.toMatch(/\b9704\d{2}\b/)
  })

  it("opens directly to a selected back creative project via ?du-an=ky-su-dai-viet with 3 reward tiers", async () => {
    const { html, doc } = await renderDemoPage({ "du-an": "ky-su-dai-viet" })

    expect(doc.querySelector("h1")?.textContent).toContain("Kỳ Sử Đại Việt")
    expect(doc.querySelector('[data-demo-switcher-item="ky-su-dai-viet"]')?.getAttribute("aria-current")).toBe("page")
    expect(doc.querySelector('[data-sample-cover="ky-su-dai-viet"] svg[aria-hidden="true"]')).not.toBeNull()
    expect(doc.querySelector("[data-demo-tab-overview-rewards]")).not.toBeNull()
    expect(doc.querySelectorAll("[data-demo-reward-tier]")).toHaveLength(3)
    expect(html).toContain("138.000.000 ₫")
    expect(html).toContain("115%")
    expect(html).toContain("Gói Khởi Hành")
    expect(html).toContain("Gói Hào Khí Đông A")
    expect(html).toContain("Gói Tàng Thư")
    expect(html).toContain("Báo cáo minh bạch dự án")
  })

  it("opens directly to a selected give project via ?du-an=nhip-cau-dan-sinh and safely falls back on unknown slug", async () => {
    const bridge = await renderDemoPage({ "du-an": "nhip-cau-dan-sinh" })
    expect(bridge.doc.querySelector("h1")?.textContent).toContain("Cầu treo dân sinh")
    expect(bridge.html).toContain("315.000.000 ₫")
    expect(bridge.html).toContain("100.000.000 ₫")
    expect(bridge.html).toContain("90%")

    const fallback = await renderDemoPage({ "du-an": "khong-ton-tai" })
    expect(fallback.doc.querySelector("h1")?.textContent).toContain("Nước sạch Vùng cao Bản Mây")
  })

  it("maintains unique DOM IDs and sequential heading hierarchy across give and back projects", async () => {
    for (const slug of ["nuoc-sach-ban-may", "ky-su-dai-viet"]) {
      const { doc } = await renderDemoPage({ "du-an": slug })

      const ids = Array.from(doc.querySelectorAll("[id]")).map((el) => el.id)
      expect(ids.length, slug).toBeGreaterThan(0)
      expect(new Set(ids).size, slug).toBe(ids.length)

      const headingLevels = Array.from(doc.querySelectorAll("h1, h2, h3, h4, h5, h6")).map((el) =>
        Number(el.tagName.slice(1))
      )
      expect(headingLevels[0], slug).toBe(1)
      for (let i = 1; i < headingLevels.length; i += 1) {
        expect(headingLevels[i] - headingLevels[i - 1], `${slug}:h-idx-${i}`).toBeLessThanOrEqual(1)
      }
    }
  })
})
