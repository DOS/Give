// @vitest-environment happy-dom
import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it } from "vitest"

import { GIVE_CONTACT_EMAIL, GIVE_CONTACT_HREF } from "@/lib/contact"

import PrivacyPage, { metadata } from "./page"

const RAW_PALETTE_REGEX =
  /\b(?:bg|text|border)-(?:white|black|gray|slate|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-/

const LEGACY_EN_ROUTES = new Set(["/about", "/terms", "/privacy", "/contact", "/campaigns", "/demo", "/transparency"])

const FORBIDDEN_JARGON_REGEX =
  /\b(?:AI Gateway|zero-custody|all-or-nothing|BigInt|RAM|PII|PKCE|Blob|localStorage|sessionStorage)\b|Canvas 2D|window\.print\(\)|Row-Level Security|EXIF\/GPS|POST \/api\/|\[(?:slug|id)\]/i

function renderPrivacyPage() {
  const html = renderToStaticMarkup(createElement(PrivacyPage)).replace(/\u00a0/g, " ")
  const doc = new DOMParser().parseFromString(html, "text/html")
  return { html, doc }
}

describe("PrivacyPage (/bao-mat, DOS/Give#544)", () => {
  it("exports canonical and OpenGraph metadata in Vietnamese", () => {
    expect(metadata.title).toBe("Chính sách bảo mật & Bảo vệ dữ liệu cá nhân")
    expect(metadata.description).toContain("Nghị định 13/2023/NĐ-CP")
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

  it("covers Decree 13/2023/NĐ-CP, personal data masking, browser-local tools, truthful DOSafe + DOS Claw AI architecture, DOS.Me OAuth 2.1, and Article 9 rights", () => {
    const { doc } = renderPrivacyPage()
    const text = doc.body.textContent ?? ""

    // Effective date & Decree 13 alignment.
    expect(text).toContain("Cập nhật lần cuối: 17/12/2026")
    expect(text).toContain("Nghị định 13/2023/NĐ-CP")
    expect(text).toContain("tối thiểu hóa dữ liệu")

    // Production-only, privacy-hardened Google Analytics 4 disclosure (DOS/Give#744).
    const minimizationSection = doc.getElementById("toi-thieu-hoa-du-lieu")
    expect(minimizationSection?.textContent).toContain("Google Analytics 4")
    expect(minimizationSection?.textContent).toContain("NEXT_PUBLIC_GA_MEASUREMENT_ID")
    expect(minimizationSection?.textContent).toContain("anonymize_ip")
    expect(minimizationSection?.textContent).toContain("Google Signals")
    expect(minimizationSection?.textContent).toContain("allow_ad_personalization_signals: false")
    expect(minimizationSection?.textContent).toContain("query string")
    for (const suppressedRoute of [
      "/embed/*",
      "/donations/*",
      "/invites/*",
      "/auth/*",
      "/admin/*",
      "/quan-ly/*",
      "/me/*",
    ]) {
      expect(minimizationSection?.textContent).toContain(suppressedRoute)
    }
    expect(minimizationSection?.textContent).toContain("Google Analytics Opt-out Browser Add-on")

    // Personal data masking & anonymous donation guarantee.
    expect(text).toContain("ẩn danh dữ liệu cá nhân nhạy cảm trên sao kê")
    expect(text).toContain("****XXXX")
    expect(text).toContain("CCCD")
    expect(text).toContain("ủng hộ ẩn danh")

    // Decree 13 disbursement evidence browser-local redaction & opt-in ephemeral AI check (DOS/Give#641, #838).
    const maskingSection = doc.getElementById("an-danh-sao-ke")
    expect(maskingSection?.textContent).toContain("ngay trên trình duyệt của thiết bị đang dùng")
    expect(maskingSection?.textContent).toContain("tọa độ vị trí chụp")
    expect(maskingSection?.textContent).toContain("WebP")
    // Decree 93 public A4/PDF transparency report zero-personal-data & public-URL-only QR guarantees (DOS/Give#649)
    expect(maskingSection?.textContent).toContain("trang báo cáo công khai của từng chiến dịch")
    expect(maskingSection?.textContent).toContain("số tài khoản ngân hàng thô")
    expect(maskingSection?.textContent).toContain("danh tính cá nhân người ủng hộ")
    expect(maskingSection?.textContent).toContain("liên hệ riêng của ban tổ chức")
    expect(maskingSection?.textContent).toContain("Mã QR vector")
    expect(maskingSection?.textContent).toContain("tuyệt đối không phải mã QR chuyển khoản hay VietQR thanh toán")
    // Campaign update browser-local Decree 13 guard & opt-in AI editorial coach (DOS/Give#657, #838)
    expect(maskingSection?.textContent).toContain("mục bản tin cập nhật trong trang quản lý chiến dịch")
    expect(maskingSection?.textContent).toContain("100% cục bộ trên trình duyệt")
    expect(maskingSection?.textContent).toContain("0 cuộc gọi mạng")
    expect(maskingSection?.textContent).toContain("mã bệnh nhân")
    expect(maskingSection?.textContent).toContain("giữ nguyên các con số tiền VNĐ")
    expect(maskingSection?.textContent).toContain("Trợ lý biên tập AI")
    expect(maskingSection?.textContent).toContain("DOS Claw")
    expect(maskingSection?.textContent).toContain("bộ hướng dẫn cục bộ tất định")
    expect(maskingSection?.textContent).toContain("đồng tổ chức biên tập viên")
    expect(maskingSection?.textContent).toContain("tuyệt đối không đọc tài khoản ngân hàng hay số điện thoại cá nhân")
    expect(maskingSection?.textContent).toContain("không lưu trữ trong cơ sở dữ liệu/bộ nhớ tệp")
    expect(maskingSection?.textContent).toContain("không ghi nhật ký dữ liệu cá nhân")
    // Closing Impact Report browser-local Decree 13 guard & opt-in AI Coach (DOS/Give#665, #838)
    expect(maskingSection?.textContent).toContain("mục báo cáo tổng kết tác động trong trang quản lý chiến dịch")
    expect(maskingSection?.textContent).toContain("báo cáo tổng kết tác động")
    expect(maskingSection?.textContent).toContain("ngày tháng")
    expect(maskingSection?.textContent).toContain("@give.vn")
    expect(maskingSection?.textContent).toContain("Trợ lý AI báo cáo tổng kết")
    expect(maskingSection?.textContent).toContain("không bao giờ tự động đăng công khai")

    const localSection = doc.getElementById("xu-ly-cuc-bo")
    expect(localSection?.textContent).toContain("DOSafe")
    expect(localSection?.textContent).toContain("DOS Claw")
    expect(localSection?.textContent).toContain("bộ hướng dẫn cục bộ tất định")
    expect(localSection?.textContent).toContain("không sử dụng dịch vụ cổng chuyển tiếp AI trung gian của bên thứ ba")
    expect(localSection?.textContent).toContain("/kiem-tra-ai")
    expect(localSection?.textContent).toContain("/tro-ly")
    expect(localSection?.textContent).toContain("trang báo cáo công khai của từng chiến dịch")
    expect(localSection?.textContent).toContain("hộp thoại in của trình duyệt")
    expect(localSection?.textContent).toContain("tệp JSON tóm tắt")
    expect(localSection?.textContent).toContain("không tạo và không lưu trữ tệp PDF báo cáo")
    expect(localSection?.textContent).toContain("chỉ chứa đường dẫn đối chiếu công khai trên Give.vn")
    expect(localSection?.textContent).toContain("không chứa mã QR chuyển khoản / VietQR thanh toán")
    expect(localSection?.textContent).toContain("số tài khoản ngân hàng thô")
    expect(localSection?.textContent).toContain("danh tính cá nhân người ủng hộ")
    expect(localSection?.textContent).toContain(
      "Công cụ che thông tin cá nhân trên ảnh chứng từ giải ngân (100% cục bộ trên trình duyệt)"
    )
    expect(localSection?.textContent).toContain("tọa độ vị trí chụp")
    expect(localSection?.textContent).toContain("WebP")
    expect(localSection?.textContent).toContain("Ngoại lệ tùy chọn — AI đọc hóa đơn & đối chiếu khoản chi giải ngân")
    expect(localSection?.textContent).toContain("chủ động bấm")
    expect(localSection?.textContent).toContain("bộ nhớ tạm thời của máy chủ")
    expect(localSection?.textContent).toContain("không lưu ảnh gốc")
    expect(localSection?.textContent).toContain("không ghi nhật ký dữ liệu cá nhân")
    expect(localSection?.textContent).toContain("chính xác tuyệt đối đến từng đồng VNĐ")
    expect(localSection?.textContent).toContain("Nghị định 13/2023")
    expect(localSection?.textContent).toContain("áp dụng chủ động, có Hoàn tác, không tự ghi đè")
    // Campaign update browser-local guard & opt-in AI editorial coach in #xu-ly-cuc-bo (DOS/Give#657, #838)
    expect(localSection?.textContent).toContain("mục bản tin cập nhật trong trang quản lý chiến dịch")
    expect(localSection?.textContent).toContain("0 cuộc gọi mạng")
    expect(localSection?.textContent).toContain("mã bệnh nhân")
    expect(localSection?.textContent).toContain("giữ nguyên các con số tiền VNĐ")
    expect(localSection?.textContent).toContain("Ngoại lệ tùy chọn — Trợ lý biên tập AI cho bản tin cập nhật")
    expect(localSection?.textContent).toContain("chủ chiến dịch hoặc đồng tổ chức biên tập viên chủ động bấm")
    expect(localSection?.textContent).toContain("chỉ đọc nội dung và các mốc của chiến dịch")
    expect(localSection?.textContent).toContain("tuyệt đối không đọc tài khoản ngân hàng hay số điện thoại cá nhân")
    expect(localSection?.textContent).toContain("không lưu trữ trong cơ sở dữ liệu/bộ nhớ tệp")
    expect(localSection?.textContent).toContain("không ghi nhật ký dữ liệu cá nhân")
    // Closing Impact Report browser-local Decree 13 guard & opt-in AI Coach in #xu-ly-cuc-bo (DOS/Give#665, #838)
    expect(localSection?.textContent).toContain("mục báo cáo tổng kết tác động trong trang quản lý chiến dịch")
    expect(localSection?.textContent).toContain("báo cáo tổng kết tác động")
    expect(localSection?.textContent).toContain("tóm tắt tri ân")
    expect(localSection?.textContent).toContain("ngày tháng")
    expect(localSection?.textContent).toContain("@give.vn")
    expect(localSection?.textContent).toContain("Ngoại lệ tùy chọn — Trợ lý AI báo cáo tổng kết tác động")
    expect(localSection?.textContent).toContain("không lưu trữ bản nháp trong cơ sở dữ liệu/bộ nhớ tệp")
    expect(localSection?.textContent).toContain("tuyệt đối không tự động đăng công khai")

    // Zero-upload local browser tools commitment.
    expect(text).toContain("0 tải lên máy chủ")
    expect(text).toContain("/kiem-tra-sao-ke")
    expect(text).toContain("/nghi-dinh-93")
    expect(text).toContain("PDF (gốc kỹ thuật số)")
    expect(text).toContain("47 ngân hàng NAPAS")
    expect(text).not.toContain("5 ngân hàng")
    expect(text).not.toContain("nhận diện 9 ngân hàng")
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
      expect(text).toContain(bank)
    }

    // DOS.Me OAuth 2.1 & audit retention in plain Vietnamese.
    expect(text).toContain("DOS.Me")
    expect(text).toContain("OAuth 2.1")
    expect(text).toContain("khóa xác thực chống đánh cắp mã đăng nhập")
    expect(text).toContain("phân quyền cô lập từng bản ghi dữ liệu")

    // Data subject rights per Article 9 Decree 13/2023 & contact channel.
    expect(text).toContain("Điều 9 Nghị định 13/2023/NĐ-CP")
    expect(text).toContain("Quyền được biết")
    expect(text).toContain("Quyền yêu cầu xóa dữ liệu")
    expect(text).toContain("Quyền rút lại sự đồng ý")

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
    expect(parsed.dateModified).toBe("2026-12-17")
    expect(parsed.version).toBe("1.1")
  })

  it("removes obsolete AI Gateway claims, raw engineering jargon, and raw route bracket templates (DOS/Give#838)", () => {
    const { doc } = renderPrivacyPage()
    const text = doc.body.textContent ?? ""

    expect(String(metadata.description ?? "")).not.toMatch(FORBIDDEN_JARGON_REGEX)
    expect(text).not.toMatch(FORBIDDEN_JARGON_REGEX)
  })
})
