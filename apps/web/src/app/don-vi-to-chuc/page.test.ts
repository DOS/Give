// @vitest-environment happy-dom
import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

vi.mock("server-only", () => ({}))
vi.mock("@/app/actions/partner-inquiry", () => ({
  submitPilotInquiry: vi.fn(),
}))

import { ORGANIZER_FAQS } from "@/components/partners/PartnerFaqAccordion"
import { ALL_LINKABLE_TINGEE_BANK_BINS } from "@/lib/tingee-public-copy"

import ForOrganizersPage, { generateMetadata } from "./page"

function renderOrganizersPage() {
  const html = renderToStaticMarkup(createElement(ForOrganizersPage)).replace(/\u00a0/g, " ")
  const doc = new DOMParser().parseFromString(html, "text/html")
  return { html, doc }
}

beforeEach(() => {
  // CI sets NEXT_PUBLIC_SITE_URL for every job; tests opt in to an origin explicitly.
  vi.stubEnv("NEXT_PUBLIC_SITE_URL", "")
  vi.stubEnv("TINGEE_CLIENT_ID", "")
  vi.stubEnv("TINGEE_SECRET_TOKEN", "")
  vi.stubEnv("TINGEE_ENABLED_BANKS", "")
})

afterEach(() => {
  vi.unstubAllEnvs()
})

describe("ForOrganizersPage (/don-vi-to-chuc, DOS/Give#513)", () => {
  it("generates runtime-accurate canonical and OpenGraph metadata in Vietnamese across Tingee states (DOS/Give#886)", () => {
    const safeMeta = generateMetadata()
    expect(safeMeta.title).toBe("Gây quỹ 0% phí nền tảng cho Tổ chức & Nhà vận động")
    expect(safeMeta.description).toContain("0% phí nền tảng")
    expect(safeMeta.description).toContain("VietQR")
    expect(safeMeta.description).toContain("47 ngân hàng Việt Nam")
    expect(safeMeta.description).not.toMatch(/\bNAPAS\b|DOSafe/i)
    expect(safeMeta.description).not.toContain("dưới 60 giây")
    expect(safeMeta.description).not.toContain("15 ngân hàng")
    expect(safeMeta.alternates?.canonical).toBe("/don-vi-to-chuc")
    expect(safeMeta.openGraph).toMatchObject({
      type: "website",
      siteName: "Give",
      locale: "vi_VN",
      title: "Gây quỹ 0% phí nền tảng cho Tổ chức & Nhà vận động · Give",
      url: "/don-vi-to-chuc",
      images: [
        {
          url: "/don-vi-to-chuc/opengraph-image",
          width: 1200,
          height: 630,
          alt: "Gây quỹ 0% phí nền tảng, tiền về thẳng tài khoản · Give",
        },
      ],
    })
    expect(safeMeta.twitter).toMatchObject({
      card: "summary_large_image",
      title: "Gây quỹ 0% phí nền tảng cho Tổ chức & Nhà vận động · Give",
      description: safeMeta.description,
      images: ["/don-vi-to-chuc/opengraph-image"],
    })

    // ACB-only Prod default
    vi.stubEnv("TINGEE_CLIENT_ID", "client_prod")
    vi.stubEnv("TINGEE_SECRET_TOKEN", "secret_prod")
    const acbMeta = generateMetadata()
    expect(acbMeta.description).toContain("dưới 60 giây cho ngân hàng ACB")
    expect(acbMeta.description).not.toContain("15 ngân hàng")
    expect(acbMeta.twitter).toMatchObject({
      card: "summary_large_image",
      description: acbMeta.description,
      images: ["/don-vi-to-chuc/opengraph-image"],
    })

    // Full 15-bank rollout
    vi.stubEnv("TINGEE_ENABLED_BANKS", ALL_LINKABLE_TINGEE_BANK_BINS.join(","))
    const fullMeta = generateMetadata()
    expect(fullMeta.description).toContain("dưới 60 giây cho 15 ngân hàng")
    expect(fullMeta.description).toContain("47 ngân hàng Việt Nam")
    expect(fullMeta.twitter).toMatchObject({
      card: "summary_large_image",
      description: fullMeta.description,
      images: ["/don-vi-to-chuc/opengraph-image"],
    })
  })

  it("renders hero, 3 core pillars, 0% fee comparator, organizer toolkit, FAQ accordion, and organizer inquiry form with full 15-bank rollout", () => {
    vi.stubEnv("TINGEE_CLIENT_ID", "client_prod")
    vi.stubEnv("TINGEE_SECRET_TOKEN", "secret_prod")
    vi.stubEnv("TINGEE_ENABLED_BANKS", ALL_LINKABLE_TINGEE_BANK_BINS.join(","))
    const { html, doc } = renderOrganizersPage()

    // Single H1 with 0% fee & direct-to-bank value proposition.
    const h1s = doc.querySelectorAll("h1")
    expect(h1s).toHaveLength(1)
    expect(h1s[0].textContent).toContain("0% phí nền tảng")

    // Hero region has strictly 1 primary CTA (/tao-chien-dich) and quiet links (/trai-nghiem, #dang-ky) with 44px touch targets.
    const hero = doc.querySelector("section")!
    const heroBadge = Array.from(hero.querySelectorAll("span")).find((el) =>
      el.textContent?.includes("Dành cho Tổ chức & Nhà vận động")
    )
    expect(heroBadge).toBeDefined()
    expect(heroBadge!.parentElement?.className.split(/\s+/)).toContain("min-w-0")
    expect(heroBadge!.className.split(/\s+/)).toEqual(
      expect.arrayContaining(["h-auto", "min-h-6", "py-0.5", "leading-snug", "max-w-full", "whitespace-normal"])
    )
    expect(heroBadge!.className.split(/\s+/)).not.toContain("whitespace-nowrap")
    expect(hero.querySelectorAll(".btn-primary")).toHaveLength(1)
    expect(hero.querySelector('.btn-primary[href="/tao-chien-dich"]')?.textContent?.trim()).toBe(
      "Tạo chiến dịch miễn phí"
    )
    const heroDemoLink = hero.querySelector('a[href="/trai-nghiem"]')
    expect(heroDemoLink?.textContent?.trim()).toBe("Trải nghiệm chiến dịch mẫu 60 giây")
    expect(heroDemoLink?.className).toContain("min-h-11")
    expect(heroDemoLink?.className).not.toContain("btn-primary")
    expect(hero.querySelector('a[href="#dang-ky"]')?.textContent?.trim()).toBe("Đăng ký gói đồng hành xác minh")
    const printButtons = doc.querySelectorAll("button[data-print-organizers-button]")
    expect(printButtons).toHaveLength(1)
    const heroPrintButton = hero.querySelector<HTMLButtonElement>(
      "[data-organizers-hero-actions] button[data-print-organizers-button]"
    )
    expect(heroPrintButton).not.toBeNull()
    expect(heroPrintButton?.getAttribute("type")).toBe("button")
    expect(heroPrintButton?.getAttribute("aria-label")).toBe("In / Lưu PDF trang dành cho tổ chức")
    expect(heroPrintButton?.textContent?.trim()).toBe("In / Lưu PDF")
    expect(heroPrintButton?.className).toContain("btn-secondary")
    expect(heroPrintButton?.className).toContain("min-h-11")
    expect(heroPrintButton?.className).toContain("print:hidden")
    expect(heroPrintButton?.className).toContain("[&_svg]:shrink-0")
    expect(heroPrintButton?.className).toContain("max-sm:w-full")
    expect(heroPrintButton?.className).not.toContain("btn-primary")
    expect(heroPrintButton?.querySelector("svg")?.getAttribute("aria-hidden")).toBe("true")
    expect(heroPrintButton?.querySelector("svg")?.getAttribute("width")).toBe("16")
    expect(heroPrintButton?.querySelector("svg")?.getAttribute("height")).toBe("16")

    // Compact 1-click Organizer Committee Pitch mounted in Hero (Give v108D, DOS/Give#1471).
    const pitchPanel = hero.querySelector("[data-organizer-committee-pitch]")
    expect(pitchPanel).not.toBeNull()
    expect(pitchPanel?.getAttribute("class")).toContain("print:hidden")
    const pitchCopyBtn = pitchPanel?.querySelector<HTMLButtonElement>(
      "[data-organizer-committee-pitch-copy-wrap] button"
    )
    expect(pitchCopyBtn?.textContent?.trim()).toBe("Chép tóm tắt gửi Ban điều hành / CLB")
    expect(pitchCopyBtn?.className).toContain("btn-secondary")
    expect(pitchCopyBtn?.className).toContain("min-h-11")
    const pitchDetails = pitchPanel?.querySelector<HTMLDetailsElement>(
      "details[data-organizer-committee-pitch-details]"
    )
    expect(pitchDetails).not.toBeNull()
    expect(pitchDetails?.hasAttribute("open")).toBe(false)
    expect(
      pitchDetails?.querySelector("summary h1, summary h2, summary h3, summary h4, summary h5, summary h6")
    ).toBeNull()
    const pitchPreview = pitchPanel?.querySelector("[data-organizer-committee-pitch-preview]")?.textContent ?? ""
    expect(pitchPreview.split("\n")).toHaveLength(6)
    expect(pitchPreview).toContain("< 60 giây")
    expect(pitchPreview).toContain("https://give.vn/nghi-dinh-93")
    expect(pitchPreview).toContain("https://give.vn/tao-chien-dich")
    expect(hero.querySelector(".card .card")).toBeNull()

    // Strictly at most 1 primary CTA per page section across the entire page (DESIGN.md 6).
    for (const section of Array.from(doc.querySelectorAll("section"))) {
      expect(section.querySelectorAll(".btn-primary").length).toBeLessThanOrEqual(1)
    }

    // 3 core pillars in a semantic unordered list, reflecting all 9 supported VN banks + quiet checker link.
    const pillarsSection = doc.querySelector("#cam-ket")!
    expect(pillarsSection).not.toBeNull()
    const pillarItems = Array.from(pillarsSection.querySelectorAll("ul > li"))
    expect(pillarItems).toHaveLength(3)
    for (const item of pillarItems) {
      expect(item.className.split(/\s+/)).toEqual(
        expect.arrayContaining(["grid", "row-span-3", "grid-rows-subgrid", "gap-y-0"])
      )
    }
    expect(pillarsSection.textContent).toContain("0% phí nền tảng")
    expect(pillarsSection.textContent).toContain("VietQR")
    expect(pillarsSection.textContent).toContain("Nghị định 93")
    expect(pillarsSection.textContent).toContain("A4/PDF")
    expect(pillarsSection.textContent).toContain("mã QR đối chiếu")
    expect(pillarsSection.textContent).toContain("sổ cái công khai")
    expect(pillarsSection.textContent).toContain("47 ngân hàng Việt Nam")
    expect(pillarsSection.textContent).not.toMatch(/\bNAPAS\b|DOSafe/i)
    expect(pillarsSection.textContent).toContain("dưới 60 giây cho 15 ngân hàng")
    expect(pillarsSection.textContent).toContain("đối soát chéo chống trùng")
    const realtimeBanksInfo = pillarsSection.querySelector("#pillar-realtime-banks-info")
    expect(realtimeBanksInfo?.getAttribute("data-slot")).toBe("infotip-popover")
    for (const bank of [
      "ACB",
      "TPBank",
      "PGBank",
      "Co-opBank",
      "MBBank",
      "BIDV",
      "Vietcombank (cá nhân)",
      "OCB",
      "VPBank (cá nhân)",
      "Sacombank",
      "Agribank",
      "VIB",
      "MSB",
      "HDBank",
      "ShinhanBank",
    ]) {
      expect(realtimeBanksInfo?.textContent).toContain(bank)
    }
    expect(pillarsSection.querySelector("#pillar-decree-93-info")?.getAttribute("data-slot")).toBe("infotip-popover")
    expect(html).not.toMatch(/\b5 ngân hàng\b/)
    expect(html).not.toContain("từ 9 ngân hàng")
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
      expect(pillarsSection.textContent).toContain(bank)
    }
    const checkerLink = pillarsSection.querySelector('a[href="/kiem-tra-sao-ke"]')
    expect(checkerLink).not.toBeNull()
    expect(checkerLink?.textContent).toContain("PDF/CSV/Excel")
    expect(checkerLink?.textContent).toContain("47 ngân hàng Việt Nam")
    expect(checkerLink?.className).toContain("min-h-11")
    expect(checkerLink?.className).not.toContain("btn-primary")
    const decree93Link = pillarsSection.querySelector('a[href="/nghi-dinh-93"]')
    expect(decree93Link).not.toBeNull()
    expect(decree93Link?.textContent).toContain("Tự kiểm tra Nghị định 93")
    expect(decree93Link?.className).toContain("min-h-11")
    expect(decree93Link?.className).not.toContain("btn-primary")
    const aiCheckerLink = pillarsSection.querySelector('a[href="/kiem-tra"]')
    expect(aiCheckerLink).not.toBeNull()
    expect(aiCheckerLink?.textContent).toContain("Kiểm tra rủi ro bằng AI")
    expect(aiCheckerLink?.className).toContain("min-h-11")
    expect(aiCheckerLink?.className).toContain("link")
    expect(aiCheckerLink?.className).not.toContain("btn-primary")
    const budgetPlannerLink = pillarsSection.querySelector('a[href="/du-toan"]')
    expect(budgetPlannerLink).not.toBeNull()
    expect(budgetPlannerLink?.textContent).toContain("Lập dự toán")
    expect(budgetPlannerLink?.className).toContain("min-h-11")
    expect(budgetPlannerLink?.className).toContain("link")
    expect(budgetPlannerLink?.className).not.toContain("btn-primary")
    const csrProposalLink = pillarsSection.querySelector('a[href="/de-xuat-csr"]')
    expect(csrProposalLink).not.toBeNull()
    expect(csrProposalLink?.textContent).toContain("Tạo đề xuất tài trợ CSR 1:1")
    expect(csrProposalLink?.className).toContain("min-h-11")
    expect(csrProposalLink?.className).toContain("link")
    expect(csrProposalLink?.className).not.toContain("btn-primary")
    const launchGuideLink = pillarsSection.querySelector('a[href="/huong-dan/tao-chien-dich-minh-bach"]')
    expect(launchGuideLink).not.toBeNull()
    expect(launchGuideLink?.getAttribute("data-guide-deep-link")).toBe("tao-chien-dich-minh-bach")
    expect(launchGuideLink?.className).toContain("min-h-11")
    expect(launchGuideLink?.className).toContain("link")
    expect(launchGuideLink?.className).toContain("print:hidden")
    expect(launchGuideLink?.className).not.toContain("btn-primary")

    // 4-step organizer launch readiness strip (#lo-trinh, DOS/Give#913).
    const roadmapSection = doc.querySelector("section#lo-trinh[data-organizer-launch-roadmap]")!
    expect(roadmapSection).not.toBeNull()
    expect(roadmapSection.querySelectorAll(".btn-primary")).toHaveLength(0)
    expect(roadmapSection.querySelectorAll(".card")).toHaveLength(0)
    const roadmapItems = Array.from(roadmapSection.querySelectorAll("ol > li[data-roadmap-step]"))
    expect(roadmapItems).toHaveLength(4)
    for (const [idx, item] of roadmapItems.entries()) {
      expect(item.getAttribute("data-roadmap-step")).toBe(String(idx + 1))
      expect(item.className.split(/\s+/)).toEqual(
        expect.arrayContaining(["grid", "row-span-4", "grid-rows-subgrid", "gap-y-0", "bg-surface"])
      )
      const link = item.querySelector("a.link")
      expect(link).not.toBeNull()
      expect(link?.className).toContain("min-h-11")
    }
    expect(roadmapSection.textContent).toContain("Tạo nháp & gửi duyệt")
    expect(roadmapSection.textContent).toContain("Xác minh tài khoản nhận & bật đối soát dưới 60 giây")
    expect(roadmapSection.textContent).toContain("dưới 60 giây cho 15 ngân hàng")
    expect(roadmapSection.textContent).toContain("Lan tỏa qua áp phích QR A4/A5 & thẻ nhúng 2.0")
    expect(roadmapSection.textContent).toContain("Công khai sao kê, Hồ sơ Nghị định 93 & Chứng nhận CSR 1:1")
    const roadmapStep2Info = roadmapSection.querySelector("#roadmap-step-2-info")
    expect(roadmapStep2Info?.getAttribute("data-slot")).toBe("infotip-popover")
    expect(roadmapStep2Info?.textContent).toContain("ACB")
    expect(roadmapStep2Info?.textContent).toContain("ShinhanBank")
    expect(roadmapSection.querySelector('a[href="/tao-chien-dich"]')).not.toBeNull()
    expect(roadmapSection.querySelector('a[href="/kiem-tra-sao-ke"]')).not.toBeNull()
    expect(roadmapSection.querySelector('a[href="/tao-poster-qr"]')).not.toBeNull()
    expect(roadmapSection.querySelector('a[href="/de-xuat-csr"]')).not.toBeNull()

    // Interactive 0% fee comparator mounted with direct launch bridge to /tao-chien-dich + /du-toan.
    const feeCard = doc.querySelector("[data-organizer-fee-comparison]")!
    expect(feeCard).not.toBeNull()
    expect(feeCard.querySelector("[data-fee-launch-cta]")?.getAttribute("href")).toBe(
      "/tao-chien-dich?kind=charity&goal=200000000"
    )
    expect(feeCard.querySelector("[data-fee-budget-cta]")?.getAttribute("href")).toBe("/du-toan")

    // Organizer Toolkit strip with live links (balanced 6 items / 3x2 CSS subgrid, DOS/Give#641 & #809).
    const toolkitSection = doc.querySelector("#bo-cong-cu")!
    expect(toolkitSection).not.toBeNull()
    expect(toolkitSection.querySelectorAll(".btn-primary")).toHaveLength(0)
    const toolkitItems = Array.from(toolkitSection.querySelectorAll("ul > li"))
    expect(toolkitItems).toHaveLength(6)
    for (const item of toolkitItems) {
      expect(item.className.split(/\s+/)).toEqual(
        expect.arrayContaining(["grid", "row-span-4", "grid-rows-subgrid", "gap-y-0"])
      )
    }
    const aiPreflightLink = toolkitSection.querySelector('a[href="/tao-chien-dich"]')
    expect(aiPreflightLink).not.toBeNull()
    expect(aiPreflightLink?.className).toContain("min-h-11")
    expect(aiPreflightLink?.className).toContain("link")
    expect(aiPreflightLink?.className).not.toContain("btn-primary")
    expect(toolkitSection.textContent).toContain("Trợ lý AI tạo chiến dịch & Kiểm tra Nghị định 93 + rủi ro")
    expect(toolkitSection.textContent).not.toMatch(/\bNAPAS\b|DOSafe/i)
    expect(toolkitSection.textContent).toContain("Hoàn tác")
    expect(toolkitSection.textContent).toContain("Nghị định 13/2023")
    expect(toolkitSection.textContent).toContain("đồng tổ chức biên tập viên")
    expect(toolkitSection.textContent).toContain("100% cục bộ trên trình duyệt")
    expect(toolkitSection.textContent).toContain("giữ nguyên số tiền VNĐ")
    expect(toolkitSection.textContent).toContain("Trợ lý biên tập AI")
    expect(toolkitSection.textContent).toContain("báo cáo tổng kết tác động")
    expect(toolkitSection.textContent).toContain("Trợ lý AI báo cáo tổng kết")
    expect(toolkitSection.textContent).toContain("không tự động đăng")
    expect(toolkitSection.textContent).toContain("tóm tắt tri ân")
    expect(toolkitSection.querySelector("#toolkit-ai-preflight-info")?.getAttribute("data-slot")).toBe(
      "infotip-popover"
    )
    const receiptPrivacyLink = toolkitSection.querySelector('a[href="/bao-mat#xu-ly-cuc-bo"]')
    expect(receiptPrivacyLink).not.toBeNull()
    expect(receiptPrivacyLink?.className).toContain("min-h-11")
    expect(receiptPrivacyLink?.className).toContain("link")
    expect(receiptPrivacyLink?.className).not.toContain("btn-primary")
    expect(toolkitSection.textContent).toContain("Trợ lý đọc hóa đơn giải ngân & Che dữ liệu cá nhân Nghị định 13")
    expect(toolkitSection.textContent).toContain("tự động xóa vị trí chụp")
    expect(toolkitSection.querySelector("#toolkit-receipt-privacy-info")?.getAttribute("data-slot")).toBe(
      "infotip-popover"
    )
    expect(toolkitSection.querySelector('a[href="/to-chuc"]')).not.toBeNull()
    expect(toolkitSection.querySelector('a[href="/minh-bach"]')).not.toBeNull()
    expect(toolkitSection.querySelector('a[href="/quan-ly/chien-dich"]')).not.toBeNull()
    expect(toolkitSection.textContent).toContain("Thống kê tổ chức & Hồ sơ Nghị định 93")
    expect(toolkitSection.textContent).toContain("A4/PDF")
    expect(toolkitSection.textContent).toContain("không tạo hay lưu tệp PDF trên máy chủ")
    expect(toolkitSection.textContent).toContain("mã QR đối chiếu")
    expect(toolkitSection.textContent).toContain("sổ cái công khai")
    expect(toolkitSection.querySelector("#toolkit-decree-93-report-info")?.getAttribute("data-slot")).toBe(
      "infotip-popover"
    )
    expect(toolkitSection.querySelector('a[href="/doanh-nghiep"]')).not.toBeNull()

    // Every InfoTip trigger on /don-vi-to-chuc carries a descriptive accessible name (DESIGN.md 6.InfoTip) with zero NAPAS/DOSafe jargon.
    for (const trigger of Array.from(doc.querySelectorAll<HTMLButtonElement>('[data-slot="infotip-trigger"]'))) {
      const label = trigger.getAttribute("aria-label")?.trim() ?? ""
      expect(label.length).toBeGreaterThan(10)
      expect(label).not.toMatch(/^[?i]$/i)
      expect(label).not.toMatch(/\bNAPAS\b|DOSafe/i)
    }

    // Zero raw engineering internals leak anywhere in rendered HTML or JSON-LD (DOS/Give#809).
    for (const forbidden of [
      "BigInt",
      "window.print",
      "POST /api/",
      "/api/campaigns/",
      "/quan-ly/chien-dich/[id]",
      "/chien-dich/[slug]",
      "#updates",
      "#impact-report",
      "Canvas 2D",
      "EXIF/GPS",
      "WebP",
      "AI Gateway",
      "mã QR vector",
      "webhook",
      "HMAC-SHA512",
      "sub-merchant",
      "Master Merchant",
      "Zero-Custody",
      "zero-custody",
    ]) {
      expect(html).not.toContain(forbidden)
    }
    expect(doc.body.textContent ?? "").not.toMatch(/\bPII\b/)
    expect(doc.body.textContent ?? "").not.toMatch(/\bRAM\b/)
    expect(doc.body.textContent ?? "").not.toMatch(/(?<![A-Za-z0-9._%+-])@give\.vn\b/)

    // FAQ accordion renders all curated organizer FAQs.
    const faqSection = doc.querySelector("#hoi-dap-to-chuc")!
    expect(faqSection).not.toBeNull()
    expect(faqSection.querySelectorAll('[data-slot="accordion-trigger"]')).toHaveLength(ORGANIZER_FAQS.length)

    // Pilot inquiry form embedded inside #dang-ky with track="organizer" and 1 primary submit button.
    const inquirySection = doc.querySelector("section#dang-ky")!
    expect(inquirySection).not.toBeNull()
    expect(inquirySection.querySelectorAll(".btn-primary")).toHaveLength(1)
    const trackInput = inquirySection.querySelector<HTMLInputElement>('input[name="track"]')
    expect(trackInput?.value).toBe("organizer")

    // Uses semantic tokens only (zero raw Tailwind palette classes).
    expect(html).not.toMatch(/\b(?:bg|text|border)-(?:white|black|gray|slate|zinc|neutral|stone|emerald|green|orange)-/)
  })

  it("renders truthful Safe Mode, ACB-only (1 bank), and partial copy without overclaiming (DOS/Give#886)", () => {
    // Safe Mode: 0 realtime banks, no #pillar-realtime-banks-info InfoTip, no <60s or 15-bank claims
    const safe = renderOrganizersPage()
    expect(safe.doc.querySelector("#pillar-realtime-banks-info")).toBeNull()
    expect(safe.html).toContain("47 ngân hàng Việt Nam")
    expect(safe.html).not.toContain("dưới 60 giây")
    expect(safe.doc.body.textContent ?? "").not.toContain("< 60 giây")
    expect(safe.html).not.toContain("15 ngân hàng")
    const safePitchPreview = safe.doc.querySelector("[data-organizer-committee-pitch-preview]")?.textContent ?? ""
    expect(safePitchPreview.split("\n")).toHaveLength(6)
    expect(safePitchPreview).toContain("47 ngân hàng Việt Nam")
    expect(safePitchPreview).not.toContain("< 60 giây")
    const safeRoadmap = safe.doc.querySelector("#lo-trinh")!
    expect(safeRoadmap.textContent).toContain("Xác minh tài khoản nhận & đối soát sao kê 47 ngân hàng")
    expect(safeRoadmap.textContent).toContain("47 ngân hàng Việt Nam")
    expect(safeRoadmap.textContent).not.toMatch(/\bNAPAS\b|DOSafe|0%\s*giữ hộ tiền/i)
    expect(safeRoadmap.textContent).not.toContain("dưới 60 giây")
    expect(safeRoadmap.querySelector("#roadmap-step-2-info")?.textContent).toContain("47 ngân hàng tại Việt Nam")

    // ACB-only (Prod default)
    vi.stubEnv("TINGEE_CLIENT_ID", "client_prod")
    vi.stubEnv("TINGEE_SECRET_TOKEN", "secret_prod")
    vi.stubEnv("TINGEE_ENABLED_BANKS", "")
    const acb = renderOrganizersPage()
    expect(acb.html).toContain("dưới 60 giây cho ngân hàng ACB")
    expect(acb.html).not.toContain("15 ngân hàng")
    const acbInfo = acb.doc.querySelector("#pillar-realtime-banks-info")
    expect(acbInfo?.getAttribute("data-slot")).toBe("infotip-popover")
    expect(acbInfo?.textContent).toContain("ACB (liên kết tài khoản thực)")
    expect(acbInfo?.textContent).not.toMatch(/tài khoản định danh|\bVA\b|ShinhanBank|Co-opBank|PGBank/)
    const acbRoadmap = acb.doc.querySelector("#lo-trinh")!
    expect(acbRoadmap.textContent).toContain("ACB liên kết tài khoản thực")
    expect(acbRoadmap.textContent).not.toMatch(/tài khoản định danh|\bVA\b|ShinhanBank|15 ngân hàng/)

    // Partial rollout (2 banks)
    vi.stubEnv("TINGEE_ENABLED_BANKS", "970416,970423")
    const partial = renderOrganizersPage()
    expect(partial.html).toContain("dưới 60 giây cho 2 ngân hàng")
    expect(partial.html).not.toContain("15 ngân hàng")
    expect(partial.doc.querySelector("#lo-trinh")?.textContent).toContain("dưới 60 giây cho 2 ngân hàng")
  })

  it("maintains unique DOM IDs, sequential heading hierarchy, and valid FAQPage JSON-LD", () => {
    vi.stubEnv("TINGEE_CLIENT_ID", "client_prod")
    vi.stubEnv("TINGEE_SECRET_TOKEN", "secret_prod")
    vi.stubEnv("TINGEE_ENABLED_BANKS", ALL_LINKABLE_TINGEE_BANK_BINS.join(","))
    const { doc } = renderOrganizersPage()

    // Zero duplicate HTML id attributes across the entire page.
    const ids = Array.from(doc.querySelectorAll("[id]")).map((el) => el.id)
    expect(ids.length).toBeGreaterThan(0)
    expect(new Set(ids).size).toBe(ids.length)

    // Sequential heading outline (no skipped levels like h1 -> h3 or h2 -> h4).
    const headingLevels = Array.from(doc.querySelectorAll("h1, h2, h3, h4, h5, h6")).map((el) =>
      Number(el.tagName.slice(1))
    )
    expect(headingLevels[0]).toBe(1)
    for (let i = 1; i < headingLevels.length; i += 1) {
      expect(headingLevels[i] - headingLevels[i - 1]).toBeLessThanOrEqual(1)
    }

    // FAQPage JSON-LD matches ORGANIZER_FAQS.
    const scripts = doc.querySelectorAll('script[type="application/ld+json"]')
    expect(scripts).toHaveLength(1)
    const parsed = JSON.parse(scripts[0].textContent ?? "")
    expect(parsed["@context"]).toBe("https://schema.org")
    expect(parsed["@type"]).toBe("FAQPage")
    expect(parsed.mainEntity).toHaveLength(ORGANIZER_FAQS.length)
    expect(parsed.mainEntity[0].name).toBe(ORGANIZER_FAQS[0].question)
    expect(parsed.mainEntity.some((entry: { name: string }) => entry.name.includes("Trợ lý AI tạo chiến dịch"))).toBe(
      true
    )
    expect(parsed.mainEntity.some((entry: { name: string }) => entry.name.includes("tự ghi đè nội dung"))).toBe(true)
    const aiControlEntry = parsed.mainEntity.find((entry: { name: string }) =>
      entry.name.includes("tự ghi đè nội dung")
    ) as { acceptedAnswer?: { text?: string } } | undefined
    expect(aiControlEntry?.acceptedAnswer?.text).toContain("Hoàn tác")
    expect(aiControlEntry?.acceptedAnswer?.text).toContain("Nghị định 13/2023")
    expect(aiControlEntry?.acceptedAnswer?.text).toContain("Trợ lý AI Give")
    expect(aiControlEntry?.acceptedAnswer?.text).not.toMatch(/DOS\s*Claw/i)
    expect(aiControlEntry?.acceptedAnswer?.text).toContain("không tự ghi đè hay tự động đăng")
    expect(
      parsed.mainEntity.some((entry: { name: string }) =>
        entry.name.includes("đối chiếu hóa đơn giải ngân và che CCCD/SĐT")
      )
    ).toBe(true)
    const organizerDecree93Entry = parsed.mainEntity.find((entry: { name: string }) =>
      entry.name.includes("Hồ sơ Nghị định 93")
    ) as { acceptedAnswer?: { text?: string } } | undefined
    expect(organizerDecree93Entry?.acceptedAnswer?.text).toContain("dưới 60 giây cho 15 ngân hàng")
    expect(organizerDecree93Entry?.acceptedAnswer?.text).toContain("47 ngân hàng Việt Nam")
    expect(organizerDecree93Entry?.acceptedAnswer?.text).not.toMatch(/\bNAPAS\b/i)
    expect(organizerDecree93Entry?.acceptedAnswer?.text).toContain("đối soát chéo chống trùng")
    expect(organizerDecree93Entry?.acceptedAnswer?.text).toContain("khổ A4")
    expect(organizerDecree93Entry?.acceptedAnswer?.text).toContain("Nghị định 93/2021/NĐ-CP")
    expect(organizerDecree93Entry?.acceptedAnswer?.text).toContain("tóm tắt tri ân")
  })

  it("emits static route-scoped A4 portrait print CSS with repeating table thead/tfoot, hides CTAs/preset controls/inquiry form, and preserves 0% fee comparison & roadmap facts (Give v98D, DOS/Give#1337)", () => {
    const { html, doc } = renderOrganizersPage()

    const root = doc.querySelector("[data-organizers-page-root]")
    expect(root).not.toBeNull()
    const styleEl = root?.querySelector("style[data-organizers-page-print-css]")
    expect(styleEl).not.toBeNull()
    const css = styleEl?.textContent ?? ""

    expect(css).toContain("@page { size: A4 portrait; margin: 14mm 12mm 16mm 12mm; }")
    expect(css).toContain("@media print {")
    expect(css).toContain("[data-organizers-page-root]")
    expect(css).toContain("background: #ffffff !important;")
    expect(css).toContain("color: #111827 !important;")
    expect(css).toContain("color-scheme: light;")
    expect(css).toContain("-webkit-print-color-adjust: exact;")
    expect(css).toContain("print-color-adjust: exact;")
    expect(css).toContain("display: table-header-group;")
    expect(css).toContain("display: table-footer-group;")
    expect(css).toContain("overflow: visible !important;")
    expect(css).toContain("break-after: avoid;")
    expect(css).toContain("break-inside: avoid;")
    expect(css).toContain("break-inside: auto !important;")
    expect(css).toContain("[data-organizers-page-root] [data-organizer-fee-comparison]")
    expect(css).toContain('[data-organizers-page-root] [data-slot="accordion"]')
    expect(css).toContain("grid-row: auto !important;")
    expect(css).toContain('[data-organizers-page-root] [data-organizer-fee-comparison] [role="group"]')

    // Interactive hero CTAs, print button, committee pitch strip, pillar links, roadmap step links, toolkit links, and inquiry form carry print:hidden
    expect(doc.querySelector("[data-organizers-hero-actions]")?.getAttribute("class")).toContain("print:hidden")
    const printBtns = doc.querySelectorAll("[data-organizers-hero-actions] button[data-print-organizers-button]")
    expect(printBtns).toHaveLength(1)
    expect(printBtns[0].className).toContain("min-h-11")
    expect(printBtns[0].className).toContain("print:hidden")
    expect(html).not.toContain("window.print")
    expect(doc.querySelector("[data-organizer-committee-pitch]")?.getAttribute("class")).toContain("print:hidden")
    expect(doc.querySelector("[data-organizers-pillar-links]")?.getAttribute("class")).toContain("print:hidden")
    expect(doc.querySelector("section#dang-ky")?.getAttribute("class")).toContain("print:hidden")
    for (const stepLink of Array.from(doc.querySelectorAll("#lo-trinh ol > li a.link"))) {
      expect(stepLink.getAttribute("class")).toContain("print:hidden")
    }
    for (const toolkitLink of Array.from(doc.querySelectorAll("#bo-cong-cu ul > li a.link"))) {
      expect(toolkitLink.getAttribute("class")).toContain("print:hidden")
    }

    // Core commitments, 4-step roadmap, 0% fee comparison table, toolkit, and FAQs remain printable
    expect(doc.querySelector("section#cam-ket")?.getAttribute("class") ?? "").not.toContain("print:hidden")
    expect(doc.querySelector("section#lo-trinh")?.getAttribute("class") ?? "").not.toContain("print:hidden")
    expect(doc.querySelector("[data-organizer-fee-comparison] table")).not.toBeNull()
    expect(doc.querySelector("section#bo-cong-cu")?.getAttribute("class") ?? "").not.toContain("print:hidden")
    expect(doc.querySelector("section#hoi-dap-to-chuc")?.getAttribute("class") ?? "").not.toContain("print:hidden")
    expect(html).not.toMatch(/\b(?:bg|text|border)-(?:white|black|gray|slate|zinc|neutral|stone|emerald|green|orange)-/)
  })
})

describe("ForOrganizersPage structured data (Give v114E, DOS/Give#1539)", () => {
  it("emits FAQPage + WebPage + BreadcrumbList JSON-LD on the canonical origin and omits origin-dependent markup when the origin is unset or invalid", () => {
    const readJsonLd = () => {
      const { doc } = renderOrganizersPage()
      const scripts = Array.from(doc.querySelectorAll('script[type="application/ld+json"]'))
      return { items: scripts.map((el) => JSON.parse(el.textContent ?? "")) }
    }

    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://www.give.vn")
    const { items } = readJsonLd()
    expect(items.map((item) => item["@type"])).toEqual(["FAQPage", "WebPage", "BreadcrumbList"])
    expect(items[1]).toMatchObject({
      "@context": "https://schema.org",
      name: generateMetadata().title,
      url: "https://give.vn/don-vi-to-chuc",
      inLanguage: "vi",
      isPartOf: { "@type": "WebSite", name: "Give", url: "https://give.vn" },
      publisher: { "@type": "Organization", name: "Give", url: "https://give.vn" },
    })
    expect(items[1].description).toContain("Give.vn")
    expect(items[1].description).not.toContain("đã ẩn")
    expect(items.at(-1)).toStrictEqual({
      "@context": "https://schema.org",
      "@type": "BreadcrumbList",
      itemListElement: [
        { "@type": "ListItem", position: 1, name: "Trang chủ", item: "https://give.vn/" },
        { "@type": "ListItem", position: 2, name: "Dành cho tổ chức gây quỹ", item: "https://give.vn/don-vi-to-chuc" },
      ],
    })

    for (const badOrigin of ["", "not a url", "javascript:alert(1)"]) {
      vi.stubEnv("NEXT_PUBLIC_SITE_URL", badOrigin)
      expect(
        readJsonLd().items.map((item) => item["@type"]),
        badOrigin
      ).toEqual(["FAQPage"])
    }
  })
})
