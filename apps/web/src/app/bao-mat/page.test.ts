// @vitest-environment happy-dom
import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { CONFIRM_TTL_HOURS } from "@/lib/campaign-email-alerts"
import { GIVE_CONTACT_EMAIL, GIVE_CONTACT_HREF } from "@/lib/contact"

import PrivacyPage, { metadata } from "./page"

const RAW_PALETTE_REGEX =
  /\b(?:bg|text|border)-(?:white|black|gray|slate|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-/

const LEGACY_EN_ROUTES = new Set(["/about", "/terms", "/privacy", "/contact", "/campaigns", "/demo", "/transparency"])

const FORBIDDEN_JARGON_REGEX =
  /\b(?:AI Gateway|zero-custody|all-or-nothing|BigInt|RAM|PII|PKCE|Blob|localStorage|sessionStorage|NEXT_PUBLIC_GA_MEASUREMENT_ID|anonymize_ip|allow_ad_personalization_signals|NAPAS|DOSafe|HttpOnly|WebP)\b|DOS\s*Claw|bộ hướng dẫn cục bộ tất định|DOS\.Me OAuth 2\.1|OAuth 2\.1|query string|Canvas 2D|window\.print\(\)|Row-Level Security|EXIF\/GPS|POST \/api\/|\[(?:slug|id)\]/i

function renderPrivacyPage() {
  const html = renderToStaticMarkup(createElement(PrivacyPage)).replace(/\u00a0/g, " ")
  const doc = new DOMParser().parseFromString(html, "text/html")
  return { html, doc }
}

beforeEach(() => {
  // CI sets NEXT_PUBLIC_SITE_URL for every job; tests opt in to an origin explicitly.
  vi.stubEnv("NEXT_PUBLIC_SITE_URL", "")
})

afterEach(() => {
  vi.unstubAllEnvs()
})

describe("PrivacyPage (/bao-mat, DOS/Give#544, #1095)", () => {
  it("exports canonical and OpenGraph metadata in plain Vietnamese", () => {
    expect(metadata.title).toBe("Chính sách bảo mật & Bảo vệ dữ liệu cá nhân")
    expect(metadata.description).toContain("Nghị định 13/2023/NĐ-CP")
    expect(String(metadata.description ?? "")).not.toMatch(FORBIDDEN_JARGON_REGEX)
    expect(metadata.alternates?.canonical).toBe("/bao-mat")
    expect(metadata.openGraph).toMatchObject({
      type: "website",
      siteName: "Give",
      locale: "vi_VN",
      title: "Chính sách bảo mật & Bảo vệ dữ liệu cá nhân · Give",
      url: "/bao-mat",
      images: [
        {
          url: "/opengraph-image",
          width: 1200,
          height: 630,
          alt: "Chính sách bảo mật & Bảo vệ dữ liệu cá nhân · Give",
        },
      ],
    })
    expect(metadata.twitter).toMatchObject({
      card: "summary_large_image",
      images: ["/opengraph-image"],
    })
  })

  it("opens with a scannable 30-second plain-Vietnamese summary before the full Decree 13 clauses", () => {
    const { doc } = renderPrivacyPage()
    const summary = doc.querySelector('[data-privacy-summary="true"]')
    expect(summary).not.toBeNull()
    expect(summary?.textContent).toContain("Tóm tắt dễ hiểu trong 30 giây")

    const summaryItems = summary?.querySelectorAll("li") ?? []
    expect(summaryItems.length).toBeGreaterThanOrEqual(3)
    expect(summaryItems.length).toBeLessThanOrEqual(4)
    expect(summary?.textContent).toContain("Chỉ thu thập thông tin tối thiểu")
    expect(summary?.textContent).toContain("****XXXX")
    expect(summary?.textContent).toContain("ảnh chứng từ có công cụ bôi đen/làm mờ ngay trên trình duyệt")
    expect(summary?.textContent).not.toContain("ảnh chứng từ và báo cáo đều được che")
    expect(summary?.textContent).toContain("0 tải lên máy chủ")
    expect(summary?.textContent).toContain("Điều 9 Nghị định 13/2023/NĐ-CP")

    // Summary sits before TOC and section 1 in DOM order.
    const firstSection = doc.getElementById("toi-thieu-hoa-du-lieu")!
    expect(summary!.compareDocumentPosition(firstSection) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it("preserves full Decree 13/2023 and Decree 93/2021 legal accuracy with native <details> and <InfoTip> progressive disclosure", () => {
    const { doc } = renderPrivacyPage()
    const text = doc.body.textContent ?? ""

    // Effective date & Decree 13 alignment.
    expect(text).toContain("Cập nhật lần cuối: 30/12/2026")
    expect(text).toContain("Phiên bản 1.3")
    expect(text).toContain("Nghị định 13/2023/NĐ-CP")
    expect(text).toContain("tối thiểu hóa dữ liệu")

    // Section 1: Production-only privacy-hardened GA4 disclosure tucked inside <details>.
    const minimizationSection = doc.getElementById("toi-thieu-hoa-du-lieu")
    expect(minimizationSection?.textContent).toContain("Google Analytics 4")
    const analyticsDetails = minimizationSection?.querySelector('details[data-privacy-analytics-details="true"]')
    expect(analyticsDetails).not.toBeNull()
    expect(analyticsDetails?.hasAttribute("open")).toBe(false)
    expect(analyticsDetails?.textContent).toContain("Google Signals")
    for (const suppressedRoute of [
      "/embed/*",
      "/donations/*",
      "/invites/*",
      "/auth/*",
      "/admin/*",
      "/quan-ly/*",
      "/me/*",
    ]) {
      expect(analyticsDetails?.textContent).toContain(suppressedRoute)
    }
    expect(analyticsDetails?.textContent).toContain("Google Analytics Opt-out Browser Add-on")

    // Section 2: Personal data masking, Decree 93 public report guarantees, and deduplicated scanner <details>.
    const maskingSection = doc.getElementById("an-danh-sao-ke")
    expect(maskingSection?.textContent).toContain("****XXXX")
    expect(maskingSection?.textContent).toContain("CCCD")
    expect(maskingSection?.textContent).toContain("ủng hộ ẩn danh")
    expect(maskingSection?.textContent).toContain("ngay trên trình duyệt của thiết bị đang dùng")
    expect(maskingSection?.textContent).toContain("tọa độ vị trí chụp")
    expect(maskingSection?.textContent).toContain("trang báo cáo công khai của từng chiến dịch")
    expect(maskingSection?.textContent).toContain("số tài khoản ngân hàng thô")
    expect(maskingSection?.textContent).toContain("danh tính cá nhân người ủng hộ")
    expect(maskingSection?.textContent).toContain("liên hệ riêng của ban tổ chức")
    expect(maskingSection?.textContent).toContain("tuyệt đối không phải mã QR chuyển khoản hay VietQR thanh toán")
    expect(maskingSection?.textContent).toContain("100% cục bộ trên trình duyệt")
    expect(maskingSection?.textContent).toContain("0 cuộc gọi mạng")
    expect(maskingSection?.textContent).toContain("mã bệnh nhân")
    expect(maskingSection?.textContent).toContain("@give.vn")

    const scannerDetails = maskingSection?.querySelector('details[data-privacy-pii-scanner-details="true"]')
    expect(scannerDetails).not.toBeNull()
    expect(scannerDetails?.hasAttribute("open")).toBe(false)
    expect(scannerDetails?.textContent).toContain("Trợ lý biên tập AI")
    expect(scannerDetails?.textContent).toContain("Trợ lý AI báo cáo tổng kết")
    expect(scannerDetails?.textContent).toContain("đồng tổ chức biên tập viên")
    expect(scannerDetails?.textContent).toContain("không bao giờ tự động đăng công khai")

    // Section 3: Browser-local tools & non-storage AI architecture + <details> + <InfoTip>.
    const localSection = doc.getElementById("xu-ly-cuc-bo")
    expect(localSection?.textContent).toContain("0 tải lên máy chủ")
    expect(localSection?.textContent).toContain("/kiem-tra-sao-ke")
    expect(localSection?.textContent).toContain("/nghi-dinh-93")
    expect(localSection?.textContent).toContain("PDF (gốc kỹ thuật số)")
    expect(localSection?.textContent).toContain("không sử dụng dịch vụ cổng chuyển tiếp AI trung gian của bên thứ ba")
    expect(localSection?.textContent).toContain("(/kiem-tra,")
    expect(localSection?.textContent).not.toContain("/kiem-tra-ai")
    expect(localSection?.textContent).toContain("/tro-ly")
    expect(localSection?.textContent).toContain("không tạo và không lưu trữ tệp PDF báo cáo")
    expect(localSection?.querySelector('[data-slot="infotip"]')).not.toBeNull()

    const aiLocalDetails = localSection?.querySelector('details[data-privacy-ai-local-details="true"]')
    expect(aiLocalDetails).not.toBeNull()
    expect(aiLocalDetails?.hasAttribute("open")).toBe(false)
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
      expect(aiLocalDetails?.textContent).toContain(bank)
    }
    expect(aiLocalDetails?.textContent).toContain("chính xác tuyệt đối đến từng đồng VNĐ")
    expect(aiLocalDetails?.textContent).toContain("áp dụng chủ động, có Hoàn tác, không tự ghi đè")
    expect(aiLocalDetails?.textContent).toContain("tuyệt đối không tự động đăng công khai")

    // Section 4: Safe login & 5-year audit retention in plain Vietnamese + <InfoTip>.
    const authSection = doc.getElementById("xac-thuc-luu-tru")
    expect(authSection?.textContent).toContain("DOS.Me")
    expect(authSection?.textContent).toContain("khóa xác thực chống đánh cắp mã đăng nhập")
    expect(authSection?.textContent).toContain("phân quyền cô lập từng bản ghi dữ liệu")
    expect(authSection?.textContent).toContain("05 năm")
    expect(authSection?.querySelector('[data-slot="infotip"]')).not.toBeNull()

    // Section 5: Data subject rights per Article 9 Decree 13/2023 & contact channel.
    expect(text).toContain("Điều 9 Nghị định 13/2023/NĐ-CP")
    expect(text).toContain("Quyền được biết")
    expect(text).toContain("Quyền yêu cầu xóa dữ liệu")
    expect(text).toContain("Quyền rút lại sự đồng ý")
    expect(text).toContain("72 giờ")

    // TOC nav with 5 min-h-11 anchor links resolving to section IDs.
    const tocNav = doc.querySelector('nav[aria-label="Mục lục chính sách bảo mật"]')!
    expect(tocNav).not.toBeNull()
    const tocLinks = Array.from(tocNav.querySelectorAll('a[href^="#"]'))
    expect(tocLinks).toHaveLength(5)
    for (const link of tocLinks) {
      expect(link.className).toContain("min-h-11")
      const targetId = (link.getAttribute("href") ?? "").slice(1)
      expect(doc.getElementById(targetId), `Missing TOC target #${targetId}`).not.toBeNull()
    }

    // Official email from lib/contact and canonical cross-links.
    const mailto = doc.querySelector(`a[href="${GIVE_CONTACT_HREF}"]`)
    expect(mailto?.textContent?.trim()).toBe(GIVE_CONTACT_EMAIL)
    expect(doc.querySelector('a[href="/kiem-tra-sao-ke"]')?.className).toContain("min-h-11")
    expect(doc.querySelector('a[href="/nghi-dinh-93"]')?.className).toContain("min-h-11")
    expect(doc.querySelector('a[href="/dieu-khoan"]')?.className).toContain("min-h-11")
  })

  it("discloses zero-login campaign email subscribers with the retention the purge job applies (DOS/Give#1475)", () => {
    const { doc } = renderPrivacyPage()
    const itemText = (sectionId: string, item: string) =>
      (
        doc.getElementById(sectionId)?.querySelector(`li[data-privacy-email-subscribers="${item}"]`)?.textContent ?? ""
      ).replace(/\s+/g, " ")

    const collection = itemText("toi-thieu-hoa-du-lieu", "collection")
    expect(collection).toContain("Người đăng ký nhận email thông báo chiến dịch (không cần tài khoản)")
    expect(collection).toContain("địa chỉ email, chiến dịch bạn chọn")
    expect(collection).toContain("sau khi bạn mở liên kết trong hộp thư và bấm xác nhận")
    expect(collection).toContain("hủy nhận bất cứ lúc nào qua liên kết hủy đăng ký trong mỗi email")

    // Mirrors give.purge_expired_campaign_email_subscribers: pending rows go 7 days after the
    // 48-hour link expires, unsubscribed rows after 30 days, confirmed rows are never purged.
    const retention = itemText("xac-thuc-luu-tru", "retention")
    expect(retention).toContain(
      `tự xóa sau 7 ngày kể từ khi liên kết xác nhận (hiệu lực ${CONFIRM_TTL_HOURS} giờ) hết hạn`
    )
    expect(retention).toContain("đã hủy nhận tự xóa sau 30 ngày")
    expect(retention).toContain(
      "Email đã xác nhận được lưu, kể cả sau khi chiến dịch kết thúc, cho đến khi bạn hủy nhận hoặc gửi yêu cầu xóa"
    )
    expect(doc.querySelector('[data-privacy-email-subscribers="retention"] a')?.getAttribute("href")).toBe(
      "#quyen-chu-the-du-lieu"
    )
  })

  it("enforces DESIGN.md, canonical links, sequential headings, unique IDs, and valid WebPage JSON-LD", () => {
    const { html, doc } = renderPrivacyPage()

    expect(doc.querySelectorAll("h1")).toHaveLength(1)
    const headingLevels = Array.from(doc.querySelectorAll("h1, h2, h3, h4, h5, h6")).map((el) =>
      Number(el.tagName.slice(1))
    )
    expect(headingLevels[0]).toBe(1)
    for (let i = 1; i < headingLevels.length; i += 1) {
      expect(headingLevels[i] - headingLevels[i - 1]).toBeLessThanOrEqual(1)
    }

    const ids = Array.from(doc.querySelectorAll("[id]")).map((el) => el.id)
    expect(ids.length).toBeGreaterThan(0)
    expect(new Set(ids).size).toBe(ids.length)

    for (const section of Array.from(doc.querySelectorAll("section"))) {
      expect(section.querySelectorAll(".btn-primary").length).toBeLessThanOrEqual(1)
    }

    for (const trigger of Array.from(doc.querySelectorAll('[data-slot="infotip-trigger"]'))) {
      const label = trigger.getAttribute("aria-label") ?? ""
      expect(label.trim().length).toBeGreaterThan(10)
    }

    expect(html).not.toMatch(RAW_PALETTE_REGEX)
    expect(html).not.toContain("rounded-full")
    expect(doc.querySelector(".card .card")).toBeNull()

    for (const a of Array.from(doc.querySelectorAll("a[href]"))) {
      const href = a.getAttribute("href") ?? ""
      const basePath = href.split("#")[0]
      expect(LEGACY_EN_ROUTES.has(basePath), `Unexpected legacy route ${href}`).toBe(false)
    }

    // Valid WebPage JSON-LD.
    const scripts = doc.querySelectorAll('script[type="application/ld+json"]')
    expect(scripts).toHaveLength(1)
    const parsed = JSON.parse(scripts[0].textContent ?? "")
    expect(parsed["@context"]).toBe("https://schema.org")
    expect(parsed["@type"]).toBe("WebPage")
    expect(parsed.name).toBe("Chính sách bảo mật & Bảo vệ dữ liệu cá nhân")
    expect(parsed.url).toMatch(/\/bao-mat$/)
    expect(parsed.inLanguage).toBe("vi-VN")
    expect(parsed.dateModified).toBe("2026-12-30")
    expect(parsed.version).toBe("1.3")
  })

  it("removes raw internal config, vendor names, and engineering jargon across metadata and visible copy (DOS/Give#838, #1095)", () => {
    const { doc } = renderPrivacyPage()
    const text = doc.body.textContent ?? ""

    expect(String(metadata.description ?? "")).not.toMatch(FORBIDDEN_JARGON_REGEX)
    expect(text).not.toMatch(FORBIDDEN_JARGON_REGEX)
  })

  it("emits static route-scoped A4 portrait print CSS, hides TOC/CTA/related chrome, and preserves all Decree 13 clauses & version metadata (Give v98D, DOS/Give#1337)", () => {
    const { html, doc } = renderPrivacyPage()

    const root = doc.querySelector("[data-privacy-policy-root]")
    expect(root).not.toBeNull()
    const styleEl = root?.querySelector("style[data-privacy-policy-print-css]")
    expect(styleEl).not.toBeNull()
    const css = styleEl?.textContent ?? ""

    expect(css).toContain("@page { size: A4 portrait; margin: 14mm 12mm 16mm 12mm; }")
    expect(css).toContain("@media print {")
    expect(css).toContain("[data-privacy-policy-root]")
    expect(css).toContain("background: #ffffff !important;")
    expect(css).toContain("color: #111827 !important;")
    expect(css).toContain("color-scheme: light;")
    expect(css).toContain("-webkit-print-color-adjust: exact;")
    expect(css).toContain("print-color-adjust: exact;")
    expect(css).toContain("display: table-header-group;")
    expect(css).toContain("display: table-footer-group;")
    expect(css).toContain("break-after: avoid;")
    expect(css).toContain("break-inside: avoid;")
    expect(css).toContain("break-inside: auto !important;")
    expect(css).toContain("@supports selector(::details-content)")
    expect(css).toContain("overflow: visible !important;")
    expect(css).toContain("contain: none !important;")

    // Interactive TOC, local-tool links, email CTA wrapper, and related-links footer carry print:hidden
    expect(doc.querySelector("[data-privacy-toc-wrapper]")?.getAttribute("class")).toContain("print:hidden")
    expect(doc.querySelector("[data-privacy-local-links]")?.getAttribute("class")).toContain("print:hidden")
    expect(doc.querySelector("[data-privacy-rights-cta]")?.getAttribute("class")).toContain("print:hidden")
    expect(doc.querySelector("[data-privacy-related-links]")?.getAttribute("class")).toContain("print:hidden")

    // Legal clauses, policy version, and 30-second summary stay printable (no print:hidden)
    expect(doc.querySelector('[data-privacy-summary="true"]')?.getAttribute("class") ?? "").not.toContain(
      "print:hidden"
    )
    expect(doc.querySelector("article")?.getAttribute("class") ?? "").not.toContain("print:hidden")
    expect(doc.querySelector("article")?.textContent).toContain("Điều 9 Nghị định 13/2023/NĐ-CP")
    expect(root?.textContent).toContain("Phiên bản 1.3")
    expect(html).not.toMatch(RAW_PALETTE_REGEX)
  })

  it("renders a single accessible A4 print button in a print:hidden wrapper under the version/date line (Give v130E, DOS/Give#1714)", () => {
    const { doc } = renderPrivacyPage()

    const printButtons = doc.querySelectorAll("button[data-print-privacy-button]")
    expect(printButtons).toHaveLength(1)

    const printWrapper = doc.querySelector("[data-privacy-print-action]")
    expect(printWrapper).not.toBeNull()
    expect(printWrapper?.getAttribute("class")).toContain("print:hidden")
    expect(printWrapper?.contains(printButtons[0])).toBe(true)

    const tocWrapper = doc.querySelector("[data-privacy-toc-wrapper]")
    expect(tocWrapper?.contains(printButtons[0])).toBe(false)

    const versionTime = doc.querySelector('time[datetime="2026-12-30"]')!
    const summary = doc.querySelector('[data-privacy-summary="true"]')!
    expect(versionTime.compareDocumentPosition(printWrapper!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(printWrapper!.compareDocumentPosition(summary) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()

    const button = printButtons[0]
    expect(button.getAttribute("type")).toBe("button")
    expect(button.getAttribute("aria-label")).toBe("In / Lưu PDF chính sách bảo mật")
    expect(button.getAttribute("aria-label")?.startsWith(button.textContent ?? "")).toBe(true)
    expect(button.textContent).toBe("In / Lưu PDF")
    expect(button.textContent).not.toContain("\u2014")
    expect(button.className).toContain("btn-secondary")
    expect(button.className).toContain("min-h-11")
    expect(button.className).not.toContain("min-h-9")
    expect(button.className).toContain("print:hidden")
    expect(button.className).toContain("[&_svg]:shrink-0")

    const icon = button.querySelector("svg")
    expect(icon?.getAttribute("aria-hidden")).toBe("true")
    expect(icon?.getAttribute("width")).toBe("16")
    expect(icon?.getAttribute("height")).toBe("16")

    expect(doc.body.textContent ?? "").not.toMatch(FORBIDDEN_JARGON_REGEX)
  })
})

describe("PrivacyPage structured data (Give v114E, DOS/Give#1539)", () => {
  it("emits WebPage + BreadcrumbList JSON-LD on the canonical origin and omits origin-dependent markup when the origin is unset or invalid", () => {
    const readJsonLd = () => {
      const { doc } = renderPrivacyPage()
      const scripts = Array.from(doc.querySelectorAll('script[type="application/ld+json"]'))
      return { items: scripts.map((el) => JSON.parse(el.textContent ?? "")) }
    }

    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://www.give.vn")
    const { items } = readJsonLd()
    expect(items.map((item) => item["@type"])).toEqual(["WebPage", "BreadcrumbList"])
    expect(items[0].url).toBe("https://give.vn/bao-mat")
    expect(items[0].isPartOf.url).toBe("https://give.vn")
    expect(items[0].publisher.url).toBe("https://give.vn")
    expect(items.at(-1)).toStrictEqual({
      "@context": "https://schema.org",
      "@type": "BreadcrumbList",
      itemListElement: [
        { "@type": "ListItem", position: 1, name: "Trang chủ", item: "https://give.vn/" },
        { "@type": "ListItem", position: 2, name: "Bảo mật", item: "https://give.vn/bao-mat" },
      ],
    })

    for (const badOrigin of ["", "not a url", "javascript:alert(1)"]) {
      vi.stubEnv("NEXT_PUBLIC_SITE_URL", badOrigin)
      const parsed = readJsonLd().items
      expect(
        parsed.map((item) => item["@type"]),
        badOrigin
      ).toEqual(["WebPage"])
      expect(parsed[0].url, badOrigin).toBe("https://give.vn/bao-mat")
    }
  })
})
