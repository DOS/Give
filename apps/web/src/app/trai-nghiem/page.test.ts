// @vitest-environment happy-dom
import { renderToStaticMarkup } from "react-dom/server"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

vi.mock("server-only", () => ({}))

import { sampleCoverTransitionName } from "@/components/demo/SampleCampaignCard"
import { DEMO_BANK_ACCOUNT, SAMPLE_CAMPAIGN_SLUGS } from "@/lib/demo-campaign"

const { default: DemoPage, generateMetadata } = await import("./page")

function stubTingeeEnv(config: { configured: boolean; enabledBanks?: string }): void {
  vi.stubEnv("TINGEE_CLIENT_ID", config.configured ? "client-test" : "")
  vi.stubEnv("TINGEE_SECRET_TOKEN", config.configured ? "secret-test" : "")
  vi.stubEnv("TINGEE_ENABLED_BANKS", config.enabledBanks ?? "")
}

beforeEach(() => {
  stubTingeeEnv({ configured: false })
})

afterEach(() => {
  vi.unstubAllEnvs()
})

async function renderDemoPage(params: Record<string, string | string[] | undefined> = {}) {
  const element = await DemoPage({ searchParams: Promise.resolve(params) })
  const html = renderToStaticMarkup(element).replace(/\u00a0/g, " ")
  const doc = new DOMParser().parseFromString(html, "text/html")
  return { html, doc }
}

describe("DemoPage (/trai-nghiem, DOS/Give#520, #536 & #761)", () => {
  it("dynamically generates Vietnamese metadata per ?du-an=<slug> while preserving (Dự án mẫu) and safe fallback", async () => {
    const defaultMeta = await generateMetadata()
    expect(defaultMeta.title).toBe("Nước sạch Vùng cao Bản Mây (Dự án mẫu)")
    expect(defaultMeta.description).toContain("đối ứng CSR 1:1")
    expect(defaultMeta.description).toContain("Nghị định 93/2021")
    expect(defaultMeta.alternates?.canonical).toBe("/trai-nghiem")
    expect(defaultMeta.openGraph).toMatchObject({
      type: "website",
      siteName: "Give",
      locale: "vi_VN",
      title: "Nước sạch Vùng cao Bản Mây (Dự án mẫu) · Give",
      url: "/trai-nghiem",
    })

    const muongTeMeta = await generateMetadata({ searchParams: Promise.resolve({ "du-an": "bua-com-vung-cao" }) })
    expect(muongTeMeta.title).toBe("Bữa cơm dinh dưỡng cho 120 em nhỏ Mường Tè (Dự án mẫu)")
    expect(muongTeMeta.alternates?.canonical).toBe("/trai-nghiem?du-an=bua-com-vung-cao")
    expect(muongTeMeta.openGraph).toMatchObject({
      type: "website",
      siteName: "Give",
      locale: "vi_VN",
      title: "Bữa cơm dinh dưỡng cho 120 em nhỏ Mường Tè (Dự án mẫu) · Give",
      url: "/trai-nghiem?du-an=bua-com-vung-cao",
    })

    const fallbackMeta = await generateMetadata({ searchParams: Promise.resolve({ "du-an": "khong-ton-tai" }) })
    expect(fallbackMeta.title).toBe("Nước sạch Vùng cao Bản Mây (Dự án mẫu)")
    expect(fallbackMeta.alternates?.canonical).toBe("/trai-nghiem")
  })

  it("renders default nuoc-sach-ban-may with ScrollRow 6-project switcher, real photo hero cover, above-the-fold sticky funding box, ScrollRow 4-tab showcase, thumb-zone mobile CTA bar, and bottom conversion links", async () => {
    const { html, doc } = await renderDemoPage()

    // 6-project switcher bar wrapped in ScrollRow with solid focus-visible outlines
    const switcher = doc.querySelector("[data-demo-project-switcher]")!
    expect(switcher).not.toBeNull()
    expect(switcher.querySelector("[data-scroll-row]")).not.toBeNull()
    const switcherItems = [...switcher.querySelectorAll("[data-demo-switcher-item]")]
    expect(switcherItems).toHaveLength(6)
    expect(switcherItems.map((el) => el.getAttribute("data-demo-switcher-item"))).toEqual([...SAMPLE_CAMPAIGN_SLUGS])
    expect(switcherItems[0].getAttribute("aria-current")).toBe("page")
    expect(switcherItems[0].className).toContain("focus-visible:outline-solid")

    // Real local editorial photography cover in Hero (LCP priority, shared ViewTransition morph, no cartoon SVG)
    const heroCoverWrap = doc.querySelector('[data-cover-transition="sample-cover-nuoc-sach-ban-may"]')
    expect(heroCoverWrap).not.toBeNull()
    expect(heroCoverWrap?.getAttribute("data-cover-transition")).toBe(sampleCoverTransitionName("nuoc-sach-ban-may"))
    const heroCover = heroCoverWrap?.querySelector('[data-sample-cover="nuoc-sach-ban-may"]')
    expect(heroCover).not.toBeNull()
    expect(heroCover?.querySelector("svg")).toBeNull()
    const heroImg = heroCover?.querySelector("img")
    expect(heroImg).not.toBeNull()
    expect(decodeURIComponent(heroImg?.getAttribute("src") ?? "")).toContain("/images/demo/nuoc-sach-ban-may.jpg")
    expect(heroImg?.getAttribute("fetchpriority")).toBe("high")
    expect(heroImg?.getAttribute("loading")).not.toBe("lazy")

    // Single H1 with clean (Dự án mẫu) suffix
    const h1s = doc.querySelectorAll("h1")
    expect(h1s).toHaveLength(1)
    expect(h1s[0].textContent).toBe("Nước sạch Vùng cao Bản Mây (Dự án mẫu)")

    // Above-the-fold sticky right funding box with progress bar, tabular-nums stats, and 1 primary CTA
    const sections = [...doc.querySelectorAll("section")]
    const hero = sections[0]
    const fundingBox = hero.querySelector("[data-demo-funding-box]")!
    expect(fundingBox).not.toBeNull()
    expect(fundingBox.textContent).toContain("300.000.000 ₫")
    expect(fundingBox.textContent).toContain("100%")
    expect(fundingBox.querySelector('[role="progressbar"]')).not.toBeNull()
    expect(hero.querySelectorAll(".btn-primary")).toHaveLength(1)
    expect(hero.querySelector('.btn-primary[href="#trai-nghiem"]')?.textContent?.trim()).toBe("Ủng hộ thử ngay")
    const heroCheckerLink = hero.querySelector('a[href="/kiem-tra-sao-ke"]')
    expect(heroCheckerLink?.textContent?.trim()).toBe("Thử đối soát file sao kê ngân hàng")
    expect(heroCheckerLink?.className).toContain("min-h-11")
    expect(heroCheckerLink?.className).not.toContain("btn-primary")
    expect(hero.querySelector('a[href="/doanh-nghiep"]')?.textContent?.trim()).toBe("Tài trợ đối ứng CSR")

    // Thumb-zone sticky mobile bottom CTA bar (< 1024px, hidden in print, safe-area inset)
    const mobileBar = doc.querySelector("[data-demo-mobile-cta]")!
    expect(mobileBar).not.toBeNull()
    expect(mobileBar.hasAttribute("data-action-bar")).toBe(true)
    expect(mobileBar.className).toContain("lg:hidden")
    expect(mobileBar.className).toContain("print:hidden")
    expect(mobileBar.className).toContain("pb-[max(0.75rem,env(safe-area-inset-bottom))]")
    expect(mobileBar.className).toContain("bg-bg/95")
    expect(mobileBar.className).toContain("backdrop-blur-md")
    expect(mobileBar.className).toContain("border-t")
    expect(mobileBar.className).toContain("border-border")
    expect(mobileBar.querySelector("[data-demo-mobile-progress-pct]")?.textContent?.trim()).toBe("100%")
    expect(mobileBar.querySelector("[data-demo-mobile-simulate-cta]")?.textContent?.trim()).toBe("Ủng hộ thử ngay")

    // Zero top/bottom yellow disclaimer Callouts and zero redundant "Dữ liệu minh họa" hero badge (DOS/Give#671)
    expect(doc.querySelector("[data-demo-top-disclaimer]")).toBeNull()
    expect(doc.querySelector("[data-demo-bottom-disclaimer]")).toBeNull()
    expect(html).not.toContain("Trải nghiệm 60 giây · Dữ liệu minh họa")
    expect(html).not.toContain("Mẫu minh họa")

    // Progress snapshot displays reconciled VND totals
    const snapshot = doc.querySelector("[data-demo-progress-snapshot]")!
    expect(snapshot).not.toBeNull()
    expect(snapshot.textContent).toContain("180.000.000 ₫")
    expect(snapshot.textContent).toContain("120.000.000 ₫")
    expect(snapshot.textContent).toContain("300.000.000 ₫")
    expect(snapshot.textContent).toContain("210.000.000 ₫")
    expect(snapshot.textContent).toContain("90.000.000 ₫")

    // Interactive 4-tab showcase mounted inside ScrollRow with fake bank details & stamp
    expect(doc.querySelector("[data-demo-showcase]")).not.toBeNull()
    expect(doc.querySelector("[data-demo-showcase] [data-scroll-row] [data-demo-tabs-list]")).not.toBeNull()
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

    expect(doc.querySelector("h1")?.textContent).toBe(
      "Kỳ Sử Đại Việt — Boardgame lịch sử tương tác thời Trần (Dự án mẫu)"
    )
    expect(doc.querySelector('[data-demo-switcher-item="ky-su-dai-viet"]')?.getAttribute("aria-current")).toBe("page")
    const backCoverWrap = doc.querySelector('[data-cover-transition="sample-cover-ky-su-dai-viet"]')
    expect(backCoverWrap?.getAttribute("data-cover-transition")).toBe(sampleCoverTransitionName("ky-su-dai-viet"))
    const backCover = backCoverWrap?.querySelector('[data-sample-cover="ky-su-dai-viet"]')
    expect(backCover?.querySelector("svg")).toBeNull()
    expect(decodeURIComponent(backCover?.querySelector("img")?.getAttribute("src") ?? "")).toContain(
      "/images/demo/ky-su-dai-viet.jpg"
    )
    expect(doc.querySelector("[data-demo-tab-overview-rewards]")).not.toBeNull()
    expect(doc.querySelectorAll("[data-demo-reward-tier]")).toHaveLength(3)
    expect(html).toContain("138.000.000 ₫")
    expect(html).toContain("115%")
    expect(html).toContain("Gói Khởi Hành")
    expect(html).toContain("Gói Hào Khí Đông A")
    expect(html).toContain("Gói Tàng Thư")
    expect(html).toContain("Báo cáo minh bạch dự án")
  })

  it("opens directly to bua-com-vung-cao and nhip-cau-dan-sinh with dynamic funding stats and safely falls back on unknown slug", async () => {
    const muongTe = await renderDemoPage({ "du-an": "bua-com-vung-cao" })
    expect(muongTe.doc.querySelector("h1")?.textContent).toBe("Bữa cơm dinh dưỡng cho 120 em nhỏ Mường Tè (Dự án mẫu)")
    const muongTeFunding = muongTe.doc.querySelector("[data-demo-funding-box]")!
    expect(muongTeFunding.textContent).toContain("125.000.000 ₫")
    expect(muongTeFunding.textContent).toContain("150.000.000 ₫")
    expect(muongTeFunding.textContent).toContain("83%")
    expect(muongTe.doc.querySelector("[data-demo-mobile-progress-pct]")?.textContent?.trim()).toBe("83%")

    const bridge = await renderDemoPage({ "du-an": "nhip-cau-dan-sinh" })
    expect(bridge.doc.querySelector("h1")?.textContent).toContain("Cầu treo dân sinh")
    expect(bridge.html).toContain("315.000.000 ₫")
    expect(bridge.html).toContain("100.000.000 ₫")
    expect(bridge.html).toContain("90%")

    const fallback = await renderDemoPage({ "du-an": "khong-ton-tai" })
    expect(fallback.doc.querySelector("h1")?.textContent).toContain("Nước sạch Vùng cao Bản Mây")
  })

  it("maintains unique DOM IDs and sequential heading hierarchy across give and back projects", async () => {
    for (const slug of ["nuoc-sach-ban-may", "bua-com-vung-cao", "ky-su-dai-viet"]) {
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

  it("renders Safe Mode cleanly when TINGEE_ENABLED_BANKS is unset and reflects live enabled bank scope dynamically without hardcoded counts or leaked BINs (DOS/Give#912 & #923)", async () => {
    // Safe Mode (default from beforeEach) — zero duplicated "sao kê" and zero "<60 giây" promises
    const safeMode = await renderDemoPage()
    const safeScope = safeMode.doc.querySelector("[data-demo-realtime-scope]")!
    expect(safeScope).not.toBeNull()
    expect(safeScope.textContent).toContain("Sao kê công khai · 47 ngân hàng NAPAS")
    expect(safeScope.textContent).toContain(
      "Chiến dịch thật đối soát sao kê CSV/Excel cho 47 ngân hàng NAPAS, không giữ tiền trung gian."
    )
    expect(safeScope.textContent).not.toContain("qua sao kê")
    expect(safeScope.textContent).not.toContain("Đối soát tự động <60 giây")
    expect(safeScope.querySelector('[data-slot="infotip-trigger"]')).not.toBeNull()

    const safeIntro = safeMode.doc.querySelector("#trai-nghiem > p")?.textContent ?? ""
    expect(safeIntro).toContain("mô phỏng đối soát sao kê")
    expect(safeIntro).not.toContain("<60 giây")
    expect(safeMode.doc.querySelector("[data-demo-sim-run]")?.textContent ?? "").not.toContain("<60 giây")
    expect(safeMode.doc.querySelector("[data-demo-sim-realtime-note]")?.textContent ?? "").not.toContain("qua sao kê")
    expect(safeMode.html).not.toContain("<60 giây")
    expect(safeMode.html).not.toMatch(/\b9704\d{2}\b/)

    // Safe Mode on back creative project also omits "<60 giây" and duplicated "qua sao kê"
    const safeBack = await renderDemoPage({ "du-an": "ky-su-dai-viet" })
    const safeBackIntro = safeBack.doc.querySelector("#trai-nghiem > p")?.textContent ?? ""
    expect(safeBackIntro).toContain("mô phỏng đối soát sao kê")
    expect(safeBackIntro).not.toContain("<60 giây")
    expect(safeBack.doc.querySelector("[data-demo-sim-run]")?.textContent ?? "").not.toContain("<60 giây")
    expect(safeBack.doc.querySelector("[data-demo-sim-realtime-note]")?.textContent ?? "").not.toContain("qua sao kê")
    expect(safeBack.html).not.toContain("<60 giây")

    // Single enabled bank (ACB = 970416)
    stubTingeeEnv({ configured: true, enabledBanks: "970416" })
    const singleBank = await renderDemoPage()
    const singleScope = singleBank.doc.querySelector("[data-demo-realtime-scope]")!
    expect(singleScope.textContent).toContain("Đối soát tự động <60 giây · ACB")
    expect(singleScope.textContent).toContain("ngân hàng ACB")
    expect(singleBank.doc.querySelector("#trai-nghiem > p")?.textContent ?? "").toContain("đối soát <60 giây")
    expect(singleBank.doc.querySelector("[data-demo-sim-run]")?.textContent ?? "").toContain("<60 giây")
    expect(singleScope.querySelector('[data-slot="infotip-trigger"]')).not.toBeNull()
    expect(singleBank.html).not.toMatch(/\b9704\d{2}\b/)
    const singleMeta = await generateMetadata()
    expect(singleMeta.description).toContain("ngân hàng ACB")

    // Multi-bank enabled (ACB + Vietcombank = 970416,970436)
    stubTingeeEnv({ configured: true, enabledBanks: "970416,970436" })
    const multiBank = await renderDemoPage()
    const multiScope = multiBank.doc.querySelector("[data-demo-realtime-scope]")!
    expect(multiScope.textContent).toContain("Đối soát tự động <60 giây · 2 ngân hàng")
    expect(multiScope.textContent).toContain("2 ngân hàng")
    expect(multiBank.doc.querySelector("[data-demo-sim-realtime-note]")?.textContent).toContain("2 ngân hàng")
    expect(multiBank.html).not.toMatch(/\b9704\d{2}\b/)
    const multiMeta = await generateMetadata()
    expect(multiMeta.description).toContain("2 ngân hàng")
  })
})
