// @vitest-environment happy-dom
import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { afterEach, describe, expect, it, vi } from "vitest"

import { detectTextPiiKinds } from "@/lib/pii-guard"
import { PUBLIC_GUIDES } from "@/lib/public-guides"

import StatementCheckerPage, { metadata } from "./page"

const ENGINEERING_JARGON_REGEX =
  /(?<![\p{L}\p{N}_])(?:BigInt|RAM|PII)(?![\p{L}\p{N}_])|Web\s*Crypto|64\s*ký\s*tự\s*hex|byte\s*gốc|digital\s*PDF|zero-custody|append-only|all-or-nothing/iu

function renderCheckerPage() {
  const html = renderToStaticMarkup(createElement(StatementCheckerPage)).replace(/\u00a0/g, " ")
  const doc = new DOMParser().parseFromString(html, "text/html")
  return { html, doc }
}

afterEach(() => {
  vi.unstubAllEnvs()
})

describe("StatementCheckerPage (/kiem-tra-sao-ke, DOS/Give#528, DOS/Give#607, DOS/Give#617, DOS/Give#625, DOS/Give#755)", () => {
  it("exports Vietnamese metadata with /kiem-tra-sao-ke canonical, PDF + CSV/TSV/Excel, 47 Vietnamese banks coverage, Decree 13, and OpenGraph", () => {
    expect(metadata.title).toContain("Thử đọc & đối soát sao kê ngân hàng trong 5 giây")
    expect(metadata.description).toContain("PDF (gốc kỹ thuật số)")
    expect(metadata.description).toContain("CSV, TSV và Excel (.xlsx)")
    expect(metadata.description).toContain("100% trên trình duyệt")
    expect(metadata.description).toContain("47 ngân hàng Việt Nam")
    expect(metadata.description).not.toMatch(/\bNAPAS\b|DOSafe/i)
    expect(metadata.description).toContain("Nghị định 13/2023")
    expect(metadata.description).toContain("0 tải lên máy chủ")
    expect(metadata.description).toContain("SHA-256")
    expect(metadata.description).toContain("tải CSV đã ẩn thông tin cá nhân")
    expect(metadata.description).toContain("in biên bản A4")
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
      images: [
        {
          url: "/kiem-tra-sao-ke/opengraph-image",
          width: 1200,
          height: 630,
          alt: "Thử đọc & đối soát sao kê PDF, CSV, Excel 47 ngân hàng Việt Nam · Give",
        },
      ],
    })
    expect(metadata.twitter).toMatchObject({
      card: "summary_large_image",
      title: "Thử đọc & đối soát sao kê ngân hàng trong 5 giây · Give",
      images: ["/kiem-tra-sao-ke/opengraph-image"],
    })
  })

  it("renders compact above-the-fold header, dashed dropzone + 9 bank quick-chips, single result share bar, secondary links below workspace, FAQ accordion + JSON-LD, and bottom conversion strip", () => {
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://give.vn")
    const { html, doc } = renderCheckerPage()

    // Single H1 inside the above-the-fold workspace section
    const h1s = doc.querySelectorAll("h1")
    expect(h1s).toHaveLength(1)
    expect(h1s[0].textContent).toContain("Thử đọc & đối soát sao kê ngân hàng trong 5 giây")

    // 3 clean top-level sections: #kiem-tra-sao-ke workspace, FAQ accordion, bottom conversion strip
    // (plus 1 print-only VerificationQrCard <section> inside [data-statement-print-report])
    const topLevelSections = [...doc.body.children].filter((el) => el.tagName === "SECTION")
    expect(topLevelSections).toHaveLength(3)
    const workspaceSection = topLevelSections[0]
    expect(workspaceSection.id).toBe("kiem-tra-sao-ke")

    // Strictly 1 primary CTA in the workspace section ("Chọn tệp từ máy" inside the dropzone)
    const workspacePrimaryCtas = workspaceSection.querySelectorAll(".btn-primary")
    expect(workspacePrimaryCtas).toHaveLength(1)
    expect(workspacePrimaryCtas[0].textContent?.trim()).toBe("Chọn tệp từ máy")
    expect(doc.querySelector('a[href="#kiem-tra-sao-ke"]')).toBeNull()
    expect(doc.querySelector("[data-statement-checker-highlights]")).toBeNull()

    // Compact Decree 13 eyebrow badge + 1 consolidated InfoTip covering 0-upload privacy, formats, and 9 dedicated templates
    const privacyGuarantee = workspaceSection.querySelector("[data-privacy-guarantee]")!
    expect(privacyGuarantee).not.toBeNull()
    expect(privacyGuarantee.className.split(/\s+/)).toContain("min-w-0")
    const privacyBadge = [...privacyGuarantee.querySelectorAll("span")].find((el) =>
      el.textContent?.includes("47 ngân hàng Việt Nam · 100% trên trình duyệt · NĐ13")
    )
    expect(privacyBadge).toBeDefined()
    expect(privacyBadge!.className.split(/\s+/)).toEqual(
      expect.arrayContaining(["h-auto", "min-h-7", "py-0.75", "max-w-full", "whitespace-normal"])
    )
    expect(privacyBadge!.className.split(/\s+/)).not.toContain("h-7")
    expect(privacyBadge!.className.split(/\s+/)).not.toContain("whitespace-nowrap")
    expect(privacyGuarantee.textContent).toContain("47 ngân hàng Việt Nam · 100% trên trình duyệt · NĐ13")
    expect(privacyGuarantee.textContent).not.toMatch(/\bNAPAS\b/i)
    expect(privacyGuarantee.textContent).toContain("100% xử lý ngay trên trình duyệt của bạn (kể cả bộ đọc PDF)")
    expect(privacyGuarantee.textContent).toContain("KHÔNG bao giờ được tải lên máy chủ")
    expect(privacyGuarantee.textContent).toContain("Nghị định 13/2023/NĐ-CP")
    expect(privacyGuarantee.textContent).toContain("PDF gốc kỹ thuật số (≤ 15 MB · 150 trang)")
    expect(privacyGuarantee.textContent).toContain("tính toán chính xác tuyệt đối đến từng đồng")
    expect(privacyGuarantee.textContent).toContain("tải CSV đã ẩn thông tin cá nhân")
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
      expect(privacyGuarantee.textContent).toContain(bank)
    }

    // Zero premature social share bar before the dropzone; single contextual share bar placed below results
    expect(doc.querySelector("[data-statement-checker-share]")).toBeNull()
    expect(doc.querySelectorAll("[data-share-buttons]")).toHaveLength(1)

    // Eliminate redundant stacked boxed headings before the dropzone
    expect(html).not.toContain("Trình đọc & đối soát sao kê trên trình duyệt")
    expect(html).not.toContain("Kiểm tra sao kê ngân hàng tự động")
    expect(html).not.toContain("Kiểm tra tệp sao kê từ máy bạn")
    expect(html).not.toContain("Bước 1")
    expect(html).not.toContain("Bước 2")

    // Tactile dashed dropzone precedes the 9-bank quick-chip ScrollRow with zero outer .card wrapper
    const checkerWorkspace = doc.querySelector("[data-statement-checker]")!
    expect(checkerWorkspace).not.toBeNull()
    const inputContainer = checkerWorkspace.querySelector("[data-statement-input-card]")!
    expect(inputContainer.className).not.toContain("card")
    const dropzone = checkerWorkspace.querySelector("[data-dropzone]")!
    expect(dropzone.className).toContain("border-dashed")
    const sampleStrip = checkerWorkspace.querySelector("[data-sample-strip]")!
    expect(dropzone.compareDocumentPosition(sampleStrip) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(sampleStrip.querySelector("[data-scroll-row]")).not.toBeNull()

    // Preloaded MB Bank reconciliation KPIs & Decree 13 PII masking
    expect(doc.querySelector('[data-source-badge="sample"]')?.textContent).toContain("Dữ liệu mẫu minh họa")
    expect(doc.querySelector('[data-detected-bank="mb"]')?.textContent).toContain("MB Bank")
    expect(doc.querySelector('[data-balance-status="continuous"]')?.textContent).toContain("Khớp số dư liên tục")
    expect(html).not.toContain("5 ngân hàng")
    expect(html).not.toContain("5 bộ sao kê mẫu")
    expect(html).toContain("09****123")
    expect(html).toContain("0012****5678")
    expect(html).not.toContain("0900000123")
    expect(html).not.toContain("001200005678")

    // Contextual share bar sits cleanly AFTER the statement ledger table (never inside KPI card)
    const kpiCard = checkerWorkspace.querySelector("[data-statement-kpi-card]")!
    const ledgerCard = checkerWorkspace.querySelector("[data-statement-ledger-card]")!
    const resultShareBar = checkerWorkspace.querySelector("[data-statement-result-share]")!
    expect(kpiCard.querySelector("[data-statement-result-share]")).toBeNull()
    expect(ledgerCard.compareDocumentPosition(resultShareBar) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(resultShareBar.querySelector('[data-share-action="zalo"]')).not.toBeNull()
    expect(resultShareBar.querySelector('[data-share-action="facebook"]')).not.toBeNull()
    expect(resultShareBar.querySelector('[data-share-action="copy"]')).not.toBeNull()

    // Decree 13 CSV export & A4 print actions + hidden print:block A4 report (DOS/Give#797)
    const csvExportBtn = kpiCard.querySelector("[data-export-redacted-csv]")!
    const printReportBtn = kpiCard.querySelector("[data-print-reconciliation-report]")!
    expect(csvExportBtn).not.toBeNull()
    expect(csvExportBtn.textContent).toContain("Tải CSV đã ẩn thông tin cá nhân")
    expect(csvExportBtn.className).toContain("btn-secondary")
    expect(csvExportBtn.className).not.toContain("btn-primary")
    expect(printReportBtn).not.toBeNull()
    expect(printReportBtn.textContent).toContain("In biên bản A4 / PDF")
    expect(printReportBtn.className).toContain("btn-secondary")
    expect(printReportBtn.className).not.toContain("btn-primary")
    const zeroMemoToggle = kpiCard.querySelector("[data-zero-memo-csv-toggle]")!
    expect(zeroMemoToggle).not.toBeNull()
    expect(zeroMemoToggle.getAttribute("role")).toBe("checkbox")
    expect(zeroMemoToggle.getAttribute("aria-checked")).toBe("false")
    expect(zeroMemoToggle.className).not.toContain("btn-primary")
    expect(kpiCard.querySelector("[data-zero-memo-csv-label]")?.textContent).toContain(
      "Ẩn toàn bộ lời nhắn tự do (giữ ngày, loại GD, số tiền, số dư, TK đã che & mã GV)"
    )
    const zeroMemoDescId = zeroMemoToggle.getAttribute("aria-describedby") ?? ""
    expect(zeroMemoDescId.length).toBeGreaterThan(0)
    expect(doc.getElementById(zeroMemoDescId)?.getAttribute("role")).toBe("tooltip")
    expect(checkerWorkspace.querySelector("[data-file-sha256-row]")).toBeNull()

    expect(inputContainer.className).toContain("print:hidden")
    expect(kpiCard.className).toContain("print:hidden")
    expect(checkerWorkspace.querySelector('[role="search"]')?.className).toContain("print:hidden")
    expect(ledgerCard.className).toContain("print:hidden")
    expect(resultShareBar.className).toContain("print:hidden")

    const printCss = doc.querySelector("style[data-decree93-print-css]")!
    expect(printCss).not.toBeNull()
    expect(printCss.textContent).toContain("@page { size: A4 portrait;")
    expect(printCss.textContent).toContain(".decree93-report-root .decree93-keep-together")

    const printReport = checkerWorkspace.querySelector("[data-statement-print-report]")!
    expect(printReport).not.toBeNull()
    expect(printReport.className).toContain("decree93-report-root")
    expect(printReport.className).toContain("hidden")
    expect(printReport.className).toContain("print:block")
    expect(resultShareBar.compareDocumentPosition(printReport) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(printReport.querySelector("[data-print-bank]")?.textContent).toContain("MB Bank (BIN 970422)")
    expect(printReport.querySelector("[data-print-timestamp]")?.textContent).toContain(
      "Theo thời điểm in trên trình duyệt"
    )
    const qrCard = printReport.querySelector("section[data-verification-qr-card]")!
    expect(qrCard).not.toBeNull()
    expect(qrCard.querySelector('[data-verification-qr="report"]')).toBeNull()
    expect(qrCard.querySelector('[data-verification-qr="statement"]')?.textContent).toContain(
      "Công cụ kiểm tra sao kê độc lập (give.vn/kiem-tra-sao-ke)"
    )
    expect(qrCard.querySelector('[data-verification-qr-url="statement"]')?.textContent).toBe(
      "https://give.vn/kiem-tra-sao-ke"
    )
    expect(qrCard.textContent).toContain(
      "bộ dữ liệu mẫu minh họa dựng sẵn trên Give.vn (không có tệp gốc cục bộ hay mã băm SHA-256)"
    )
    expect(qrCard.querySelector("[data-verification-qr-non-payment]")?.textContent).not.toContain("SHA-256")
    expect(qrCard.querySelector("[data-verification-qr-timestamp]")?.textContent).not.toContain("(+07:00)")

    // Collapsible 9-bank export guide rendered as <aside> inside #kiem-tra-sao-ke with zero self-link (DOS/Give#1215)
    const exportGuide = workspaceSection.querySelector("aside[data-bank-export-guide]")!
    expect(exportGuide).not.toBeNull()
    expect(exportGuide.className).toContain("print:hidden")
    expect(checkerWorkspace.compareDocumentPosition(exportGuide) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    const exportGuideDetails = exportGuide.querySelector<HTMLDetailsElement>(
      "details[data-bank-export-guide-disclosure]"
    )
    expect(exportGuideDetails).not.toBeNull()
    expect(exportGuideDetails?.open).toBe(false)
    expect(exportGuide.querySelectorAll(".btn-primary")).toHaveLength(0)
    expect(exportGuide.querySelector('a[href="/kiem-tra-sao-ke"]')).toBeNull()
    expect(exportGuide.textContent).not.toMatch(/\bNAPAS\b|DOSafe/i)
    const exportGuideBankButtons = Array.from(exportGuide.querySelectorAll<HTMLButtonElement>("button[data-bank-bin]"))
    expect(exportGuideBankButtons).toHaveLength(9)
    for (const button of exportGuideBankButtons) {
      expect(button.className).toContain("min-h-11")
    }

    // Contextual cross-link banner to /kiem-tra and secondary links placed below <StatementCheckerClient />
    const aiCrosslink = doc.querySelector("[data-ai-image-crosslink]")!
    expect(aiCrosslink).not.toBeNull()
    expect(checkerWorkspace.compareDocumentPosition(aiCrosslink) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(aiCrosslink.textContent).toContain("Chỉ có ảnh chụp bài kêu gọi hoặc biên nhận chuyển khoản?")
    expect(aiCrosslink.textContent).toContain("trợ lý phân tích ảnh AI")
    expect(aiCrosslink.textContent).toContain("47 ngân hàng Việt Nam")
    expect(aiCrosslink.textContent).not.toMatch(/\bNAPAS\b|DOSafe/i)
    expect(aiCrosslink.textContent).toContain("chỉ phân tích tạm thời, không lưu ảnh trên máy chủ")
    const aiCrosslinkAnchor = aiCrosslink.querySelector('a[href="/kiem-tra"]')
    expect(aiCrosslinkAnchor).not.toBeNull()
    expect(aiCrosslinkAnchor?.textContent?.trim()).toBe("Quét ảnh tại /kiem-tra →")
    expect(aiCrosslinkAnchor?.className).toContain("btn-secondary")
    expect(aiCrosslinkAnchor?.className).not.toContain("btn-primary")

    const secondaryLinksNav = doc.querySelector("[data-checker-secondary-links]")!
    expect(secondaryLinksNav).not.toBeNull()
    expect(checkerWorkspace.compareDocumentPosition(secondaryLinksNav) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(secondaryLinksNav.querySelector('a[href="/trai-nghiem"]')?.textContent?.trim()).toBe(
      "Xem chiến dịch mẫu 60 giây"
    )
    const workspacePosterLink = secondaryLinksNav.querySelector('a[href="/tao-poster-qr"]')
    expect(workspacePosterLink).not.toBeNull()
    expect(workspacePosterLink?.textContent).toContain("Poster VietQR")
    expect(workspacePosterLink?.className).toContain("min-h-11")
    expect(workspacePosterLink?.className).toContain("link")
    expect(workspacePosterLink?.className).not.toContain("btn-primary")

    expect(secondaryLinksNav.querySelector('a[href="/huong-dan#sao-ke-cong-khai"]')).toBeNull()
    const guideLink = secondaryLinksNav.querySelector<HTMLAnchorElement>('a[href="/huong-dan/sao-ke-cong-khai"]')
    expect(guideLink).not.toBeNull()
    expect(guideLink?.textContent?.trim()).toBe("Xem hướng dẫn chi tiết →")
    expect(guideLink?.className).toContain("min-h-11")
    expect(guideLink?.className).toContain("link")
    expect(guideLink?.className).toContain("print:hidden")
    expect(guideLink?.className).not.toContain("btn-primary")
    expect(PUBLIC_GUIDES.some((g) => g.id === "sao-ke-cong-khai")).toBe(true)

    // Curated Decree 13 & PDF Verification FAQ Accordion (forceMount) + FAQPage JSON-LD
    const faqSection = doc.querySelector("[data-statement-checker-faq]")!
    expect(faqSection).not.toBeNull()
    expect(secondaryLinksNav.compareDocumentPosition(faqSection) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(faqSection.querySelectorAll(".btn-primary")).toHaveLength(0)
    const faqTriggers = faqSection.querySelectorAll('[data-slot="accordion-trigger"]')
    expect(faqTriggers).toHaveLength(4)
    expect(faqSection.textContent).toContain("Nghị định 13/2023/NĐ-CP")
    expect(faqSection.textContent).toContain("PDF sao kê gốc kỹ thuật số")
    expect(faqSection.textContent).toContain("JPEG/PNG/WebP")
    expect(faqSection.textContent).toContain("công cụ /kiem-tra để quét")
    expect(faqSection.textContent).toContain("mật khẩu")
    expect(faqSection.textContent).toContain("47 ngân hàng tại Việt Nam")
    expect(faqSection.textContent).not.toMatch(/\bNAPAS\b|DOSafe/i)
    expect(faqSection.textContent).toContain("ngay trên trình duyệt của bạn")
    expect(faqSection.textContent).toContain("chỉ phân tích tạm thời, không lưu ảnh trên máy chủ")
    expect(faqSection.textContent).toContain("chính xác tuyệt đối đến từng đồng")
    expect(faqSection.textContent).toContain("tổng tối đa 15 dòng")
    expect(faqSection.textContent).toContain("8 KB")

    const jsonLdScripts = Array.from(doc.querySelectorAll('script[type="application/ld+json"]'))
    expect(jsonLdScripts).toHaveLength(3)
    const parsedJsonLds = jsonLdScripts.map((script) => {
      const raw = script.textContent ?? "{}"
      expect(detectTextPiiKinds(raw)).toEqual([])
      return JSON.parse(raw) as Record<string, unknown>
    })

    const webAppLd = parsedJsonLds.find((item) => item["@type"] === "WebApplication")
    expect(webAppLd).toMatchObject({
      "@context": "https://schema.org",
      "@type": "WebApplication",
      url: "https://give.vn/kiem-tra-sao-ke",
      operatingSystem: "Any",
      inLanguage: "vi",
      isAccessibleForFree: true,
      offers: { "@type": "Offer", price: "0", priceCurrency: "VND" },
      publisher: { "@type": "Organization", name: "Give", url: "https://give.vn" },
    })

    const breadcrumbLd = parsedJsonLds.find((item) => item["@type"] === "BreadcrumbList")
    expect(breadcrumbLd).toMatchObject({
      "@context": "https://schema.org",
      "@type": "BreadcrumbList",
      itemListElement: [
        { "@type": "ListItem", position: 1, name: "Trang chủ", item: "https://give.vn/" },
        {
          "@type": "ListItem",
          position: 2,
          name: "Kiểm tra sao kê ngân hàng",
          item: "https://give.vn/kiem-tra-sao-ke",
        },
      ],
    })

    const jsonLd = parsedJsonLds.find((item) => item["@type"] === "FAQPage") as
      | {
          "@context"?: string
          "@type"?: string
          mainEntity?: { "@type"?: string; name: string; acceptedAnswer?: { text: string } }[]
        }
      | undefined
    expect(jsonLd).toBeDefined()
    expect(jsonLd?.["@context"]).toBe("https://schema.org")
    expect(jsonLd?.["@type"]).toBe("FAQPage")
    expect(jsonLd?.mainEntity).toHaveLength(4)
    const combinedFaqLdText = jsonLd?.mainEntity
      ?.map((item) => `${item.name} ${item.acceptedAnswer?.text ?? ""}`)
      .join(" ")
    expect(combinedFaqLdText).toContain("Nghị định 13/2023/NĐ-CP")
    expect(combinedFaqLdText).toContain("JPEG/PNG/WebP")
    expect(combinedFaqLdText).toContain("công cụ /kiem-tra để quét")
    expect(combinedFaqLdText).toContain("mật khẩu")
    expect(combinedFaqLdText).toContain("ngay trên trình duyệt của bạn")
    expect(combinedFaqLdText).toContain("chỉ phân tích tạm thời, không lưu ảnh trên máy chủ")
    expect(combinedFaqLdText).toContain("chính xác tuyệt đối đến từng đồng")
    expect(combinedFaqLdText).toContain("tổng tối đa 15 dòng")
    expect(combinedFaqLdText).toContain("8 KB")

    // Bottom conversion strip has strictly 1 primary CTA (/tao-chien-dich) + quiet links
    const bottomSection = topLevelSections[topLevelSections.length - 1]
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

    // Consolidated InfoTip popovers (7 focused triggers on load including Decree 13 CSV/A4 export rule, Zero-Memo CSV mode, and StatementAuditShareKit)
    const infoPopovers = doc.querySelectorAll('[data-slot="infotip-popover"][popover="auto"]')
    const infoTriggers = [...doc.querySelectorAll<HTMLButtonElement>('[data-slot="infotip-trigger"]')]
    expect(infoPopovers).toHaveLength(7)
    expect(infoTriggers).toHaveLength(infoPopovers.length)
    for (const trigger of infoTriggers) {
      const label = trigger.getAttribute("aria-label")?.trim() ?? ""
      expect(label.length).toBeGreaterThan(10)
      expect(label).not.toMatch(/^[?i]$/i)
    }
    expect(
      privacyGuarantee.querySelector(
        '[data-slot="infotip-trigger"][aria-label="Cam kết bảo mật 0 tải lên máy chủ theo Nghị định 13/2023 và định dạng sao kê hỗ trợ"]'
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

  it("eliminates BigInt, RAM, PII, Web Crypto, and hex/byte engineering jargon across rendered UI, accessible labels, metadata, and FAQ JSON-LD (DOS/Give#828)", () => {
    const { doc } = renderCheckerPage()

    const bodyTextParts: string[] = []
    const collectTextNodes = (node: Node) => {
      if (node.nodeType === 3) {
        const value = node.nodeValue?.trim()
        if (value) bodyTextParts.push(value)
        return
      }
      for (const child of Array.from(node.childNodes)) {
        collectTextNodes(child)
      }
    }
    collectTextNodes(doc.body)

    const accessibleLabels = Array.from(doc.querySelectorAll("[aria-label], [placeholder], [title], [alt]"))
      .flatMap((el) => [
        el.getAttribute("aria-label") ?? "",
        el.getAttribute("placeholder") ?? "",
        el.getAttribute("title") ?? "",
        el.getAttribute("alt") ?? "",
      ])
      .filter(Boolean)
      .join(" ")

    for (const surface of [
      bodyTextParts.join(" "),
      accessibleLabels,
      String(metadata.title ?? ""),
      String(metadata.description ?? ""),
      JSON.stringify(metadata.openGraph ?? {}),
      ...Array.from(doc.querySelectorAll('script[type="application/ld+json"]')).map((s) => s.textContent ?? ""),
    ]) {
      expect(surface).not.toMatch(ENGINEERING_JARGON_REGEX)
    }
  })
})
