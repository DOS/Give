// @vitest-environment happy-dom
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it, vi } from "vitest"

vi.mock("@/app/actions/ai-checker", () => ({
  runPublicAiCheckAction: vi.fn(),
}))

import { KIEM_TRA_FAQ_ITEMS, KIEM_TRA_QUICK_TEST_PRESETS } from "@/lib/ai-screening/checker-presets"
import { detectTextPiiKinds } from "@/lib/pii-guard"
import { PUBLIC_GUIDES } from "@/lib/public-guides"

import { AI_CHECKER_FAQS } from "./checker-shared"
import PublicAiCheckerPage, { metadata } from "./page"

async function renderPublicAiCheckerPage(params?: Record<string, string | string[] | undefined>) {
  const element = await PublicAiCheckerPage(params ? { searchParams: Promise.resolve(params) } : {})
  const html = renderToStaticMarkup(element).replace(/\u00a0/g, " ")
  const doc = new DOMParser().parseFromString(html, "text/html")
  return { html, doc }
}

describe("PublicAiCheckerPage (/kiem-tra, DOS/Give#1034 UX Wave 2C, DOS/Give#1394)", () => {
  it("exports canonical Vietnamese SEO, OpenGraph, and Twitter card metadata for /kiem-tra", () => {
    expect(metadata.title).toContain("Kiểm tra độ tin cậy")
    expect(metadata.description).toContain("Facebook")
    expect(metadata.description).toContain("Threads")
    expect(metadata.description).toContain("TikTok")
    expect(metadata.description).toContain("số điện thoại")
    expect(metadata.description).toContain("tài khoản ngân hàng")
    expect(metadata.description).toContain("ảnh chụp màn hình")
    expect(metadata.description).toContain("thẻ kết quả ẩn danh")
    expect(metadata.alternates?.canonical).toBe("/kiem-tra")
    expect(metadata.openGraph).toMatchObject({
      type: "website",
      siteName: "Give",
      locale: "vi_VN",
      url: "/kiem-tra",
      images: [
        {
          url: "/kiem-tra/opengraph-image",
          width: 1200,
          height: 630,
          alt: "Kiểm tra link kêu gọi thiện nguyện, SĐT, số tài khoản & ảnh chụp trước khi chuyển tiền · Give",
        },
      ],
    })
    expect(metadata.twitter).toMatchObject({
      card: "summary_large_image",
      title: `${String(metadata.title)} · Give`,
      description: metadata.description,
      images: ["/kiem-tra/opengraph-image"],
    })
    expect(JSON.stringify(metadata)).not.toMatch(/DOS\s*Claw|DOSafe|\bNAPAS\d*\b|Tingee|4\s*lớp/i)
  })

  it("renders a clean hero stripped of Decree 93/13 citations, feature badges, and competing links, opening directly to the 1-box smart checker", async () => {
    const { doc } = await renderPublicAiCheckerPage()

    const hero = doc.querySelector("[data-ai-checker-hero]")!
    expect(hero).not.toBeNull()

    const h1s = doc.querySelectorAll("h1")
    expect(h1s).toHaveLength(1)
    expect(h1s[0].textContent?.trim()).toBe("Kiểm tra độ tin cậy trước khi chuyển tiền")
    expect(hero.textContent).toContain("Facebook, Threads, X, TikTok, trang web")
    expect(hero.textContent).toContain("SĐT, số tài khoản, ảnh chụp màn hình")

    // Hero must NOT contain Decree 93/13 legal citations, old feature badges, or competing secondary links
    expect(hero.textContent).not.toMatch(/Nghị định 93|Nghị định 13|DOSafe|AI Vision|4 lớp/i)
    expect(hero.querySelector("[data-ai-checker-highlights]")).toBeNull()
    expect(hero.querySelectorAll("a")).toHaveLength(0)

    // Opens directly into 1 unified smart input + mobile-friendly Chọn ảnh button, with zero 3-tab strip
    const smartInput = doc.querySelector("[data-smart-input]")
    expect(smartInput).not.toBeNull()
    expect(smartInput?.getAttribute("placeholder")).toContain("Facebook, Threads, X, TikTok")
    expect(doc.querySelector("[data-image-scan-pick]")?.textContent).toContain("Chọn ảnh")
    expect(doc.querySelector("[data-checker-tab]")).toBeNull()

    // Bank picker is NOT shown until a bare bank account number is entered
    expect(doc.querySelector("[data-smart-bank-picker]")).toBeNull()

    // Advanced details are tucked inside a closed native <details>
    const advDetails = doc.querySelector<HTMLDetailsElement>("[data-advanced-details]")
    expect(advDetails).not.toBeNull()
    expect(advDetails?.open).toBe(false)
    expect(advDetails?.textContent).toContain("Nhập thêm thông tin chi tiết")

    // Demo chips live BELOW the smart box (not above it)
    const smartBox = doc.querySelector("[data-smart-checker-box]")!
    const demoChips = doc.querySelector("[data-demo-presets]")!
    expect(smartBox).not.toBeNull()
    expect(demoChips).not.toBeNull()
    expect(Boolean(smartBox.compareDocumentPosition(demoChips) & Node.DOCUMENT_POSITION_FOLLOWING)).toBe(true)
    expect(demoChips.textContent).toContain("Thử nhanh với ví dụ")
  })

  it("enforces DESIGN.md invariants: max 1 .btn-primary per section, zero nested .card .card, semantic tokens only, canonical Vietnamese links", async () => {
    const { html, doc } = await renderPublicAiCheckerPage()

    // Max 1 .btn-primary per section across entire page
    const sections = Array.from(doc.querySelectorAll("section"))
    expect(sections.length).toBeGreaterThanOrEqual(4)
    for (const section of sections) {
      expect(section.querySelectorAll(".btn-primary").length).toBeLessThanOrEqual(1)
    }

    const bottomSection = sections[sections.length - 1]
    const bottomAssistantLink = bottomSection.querySelector('a[href="/tro-ly"]')
    expect(bottomAssistantLink).not.toBeNull()
    expect(bottomAssistantLink?.textContent).toContain("Trợ lý AI Give")
    expect(bottomAssistantLink?.className).toContain("min-h-11")
    expect(bottomAssistantLink?.className).toContain("link")
    expect(bottomAssistantLink?.className).not.toContain("btn-primary")

    // Interactive workspace mounted with 3 safe quick-test chips, 2 instant demo chips, share button, honeypot, polite live region, and disclaimer
    expect(doc.querySelector("[data-ai-checker-tool]")).not.toBeNull()
    expect(doc.querySelector("[data-quick-test-presets]")).not.toBeNull()
    for (const preset of KIEM_TRA_QUICK_TEST_PRESETS) {
      expect(doc.querySelector(`[data-quick-test-preset="${preset.id}"]`)).not.toBeNull()
    }
    expect(doc.querySelector("[data-share-checker-tool]")?.textContent).toContain("Chia sẻ công cụ kiểm tra")
    expect(doc.querySelector('[data-demo-preset="transparent_sample"]')).not.toBeNull()
    expect(doc.querySelector('[data-demo-preset="suspicious_sample"]')).not.toBeNull()
    expect(doc.querySelector('input[name="website"]')?.getAttribute("tabindex")).toBe("-1")
    expect(doc.querySelector('[aria-live="polite"]')).not.toBeNull()
    expect(doc.querySelector("[data-legal-disclaimer]")).not.toBeNull()
    expect(doc.querySelector('a[href="/lien-he#bao-cao-vi-pham"]')).not.toBeNull()
    expect(doc.querySelector('a[href="/bao-mat"]')).not.toBeNull()

    // Contextual SEO deep link to canonical /huong-dan/kiem-tra-tu-thien below the hero (Give v105B -> v109E, DOS/Give#1484)
    expect(doc.querySelector('a[href="/huong-dan#kiem-tra-tu-thien"]')).toBeNull()
    const guideLink = doc.querySelector<HTMLAnchorElement>('a[href="/huong-dan/kiem-tra-tu-thien"]')
    expect(guideLink).not.toBeNull()
    expect(guideLink?.textContent?.trim()).toBe("Xem hướng dẫn chi tiết →")
    expect(guideLink?.className).toContain("min-h-11")
    expect(guideLink?.className).toContain("link")
    expect(guideLink?.className).toContain("print:hidden")
    expect(guideLink?.className).not.toContain("btn-primary")
    expect(PUBLIC_GUIDES.some((g) => g.id === "kiem-tra-tu-thien")).toBe(true)

    // Native <details> FAQ accordion keeps all 6 answers in SSR HTML (zero headings inside <summary>) & emits FAQPage + WebApplication JSON-LD
    expect(AI_CHECKER_FAQS).toHaveLength(6)
    expect(KIEM_TRA_FAQ_ITEMS).toHaveLength(6)
    const faqAccordion = doc.querySelector("[data-faq-accordion]")
    expect(faqAccordion).not.toBeNull()
    const faqDetails = Array.from(faqAccordion!.querySelectorAll("details[data-faq-item]"))
    expect(faqDetails).toHaveLength(6)
    for (const detailsEl of faqDetails) {
      const summary = detailsEl.querySelector("summary")
      expect(summary).not.toBeNull()
      expect(summary?.querySelector("h1, h2, h3, h4, h5, h6")).toBeNull()
    }
    for (const faq of KIEM_TRA_FAQ_ITEMS) {
      expect(html).toContain(faq.question)
      expect(html).toContain(faq.answer)
    }
    const imageFaqQuestion = "Thông tin, ảnh chụp bài kêu gọi hoặc biên nhận tải lên /kiem-tra có bị lưu lại không?"
    expect(html).toContain(imageFaqQuestion)
    expect(html).toContain("máy chủ xử lý tạm thời trong phiên yêu cầu")
    expect(html).toContain("tuyệt đối không lưu vào cơ sở dữ liệu, tệp tin hay kho lưu trữ")
    expect(html).toContain("09****678")
    expect(html).toContain("****1234")
    expect(html).toContain("Nghị định 13/2023/NĐ-CP")

    const jsonLdScript = doc.querySelector('script[type="application/ld+json"]')
    expect(jsonLdScript).not.toBeNull()
    expect(detectTextPiiKinds(jsonLdScript!.textContent ?? "")).toEqual([])
    const jsonLd = JSON.parse(jsonLdScript!.textContent ?? "{}") as {
      "@context"?: string
      "@graph"?: Array<{
        "@type"?: string
        "@id"?: string
        url?: string
        operatingSystem?: string
        inLanguage?: string
        isAccessibleForFree?: boolean
        offers?: { "@type": string; price: string; priceCurrency: string }
        publisher?: { "@type": string; name: string; url: string }
        itemListElement?: { "@type": string; position: number; name: string; item: string }[]
        mainEntity?: { name: string; acceptedAnswer?: { text: string } }[]
      }>
    }
    expect(jsonLd["@context"]).toBe("https://schema.org")
    expect(jsonLd["@graph"]).toHaveLength(3)

    const webAppLd = jsonLd["@graph"]?.find((node) => node["@type"] === "WebApplication")
    expect(webAppLd).toBeDefined()
    expect(webAppLd?.url).toBe("https://give.vn/kiem-tra")
    expect(webAppLd?.operatingSystem).toBe("Any")
    expect(webAppLd?.inLanguage).toBe("vi")
    expect(webAppLd?.isAccessibleForFree).toBe(true)
    expect(webAppLd?.offers).toEqual({ "@type": "Offer", price: "0", priceCurrency: "VND" })
    expect(webAppLd?.publisher).toEqual({ "@type": "Organization", name: "Give", url: "https://give.vn" })

    const breadcrumbLd = jsonLd["@graph"]?.find((node) => node["@type"] === "BreadcrumbList")
    expect(breadcrumbLd).toBeDefined()
    expect(breadcrumbLd?.["@id"]).toBe("https://give.vn/kiem-tra#breadcrumb")
    expect(breadcrumbLd?.itemListElement).toEqual([
      { "@type": "ListItem", position: 1, name: "Trang chủ", item: "https://give.vn/" },
      { "@type": "ListItem", position: 2, name: "Kiểm tra bài kêu gọi thiện nguyện", item: "https://give.vn/kiem-tra" },
    ])

    const faqPageLd = jsonLd["@graph"]?.find((node) => node["@type"] === "FAQPage")
    expect(faqPageLd).toBeDefined()
    expect(faqPageLd?.url).toBe("https://give.vn/kiem-tra")
    expect(faqPageLd?.mainEntity).toHaveLength(6)
    const imageFaqLd = faqPageLd?.mainEntity?.find((entry) => entry.name === imageFaqQuestion)
    expect(imageFaqLd).toBeDefined()
    expect(imageFaqLd?.acceptedAnswer?.text).toContain("máy chủ xử lý tạm thời trong phiên yêu cầu")
    expect(imageFaqLd?.acceptedAnswer?.text).toContain("09****678")
    expect(imageFaqLd?.acceptedAnswer?.text).toContain("****1234")
    expect(imageFaqLd?.acceptedAnswer?.text).toContain("Nghị định 13/2023/NĐ-CP")

    const jargonRe =
      /(?<![\p{L}\p{N}_])(?:BigInt|RAM|PII|NAPAS)(?![\p{L}\p{N}_])|zero-PII|Web\s*Crypto|UTF-8\s*BOM|DOSafe|DOS\s*Claw|4\s*lớp/iu
    const ariaAndAltLabels = Array.from(doc.querySelectorAll("[aria-label], [alt], [placeholder], [title]"))
      .flatMap((el) => [
        el.getAttribute("aria-label") ?? "",
        el.getAttribute("alt") ?? "",
        el.getAttribute("placeholder") ?? "",
        el.getAttribute("title") ?? "",
      ])
      .join(" ")
    for (const copy of [
      doc.body.textContent ?? "",
      ariaAndAltLabels,
      String(metadata.title ?? ""),
      String(metadata.description ?? ""),
      jsonLdScript!.textContent ?? "",
    ]) {
      expect(copy).not.toMatch(jargonRe)
    }
    for (const faq of AI_CHECKER_FAQS) {
      expect(faq.question).not.toMatch(jargonRe)
      expect(faq.answer).not.toMatch(jargonRe)
    }

    // Canonical Vietnamese slugs only (zero legacy English routes)
    const hrefs = Array.from(doc.querySelectorAll("a[href]")).map((el) => el.getAttribute("href") ?? "")
    for (const href of hrefs) {
      expect(href).not.toMatch(
        /^\/(?:campaigns|demo|transparency|for-organizers|create|statement-checker|privacy|contact|assistant|ai-assistant|chat)\b/
      )
    }

    // Strict semantic tokens only: zero raw Tailwind palette classes or raw hex colors in HTML attributes
    expect(html).not.toMatch(
      /\b(?:bg|text|border|ring)-(?:white|black|gray|slate|zinc|neutral|stone|emerald|green|orange|red|blue|amber|yellow|rose|teal|indigo)-/
    )
    expect(html).not.toMatch(/style="[^"]*#[0-9a-fA-F]{3,8}/)

    // Zero nested bordered cards
    expect(doc.querySelectorAll(".card .card")).toHaveLength(0)
  })

  it("maintains unique DOM IDs and sequential heading hierarchy without skipped levels", async () => {
    const { doc } = await renderPublicAiCheckerPage()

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

  it("prefills the smart input from sanitized ?q= searchParams capped at 500 chars", async () => {
    const { doc } = await renderPublicAiCheckerPage({ q: "0912345678\u0000\u0007" })
    const textarea = doc.querySelector<HTMLTextAreaElement>("[data-smart-input]")
    expect(textarea?.textContent).toBe("0912345678")

    const longQuery = "a".repeat(700)
    const { doc: cappedDoc } = await renderPublicAiCheckerPage({ q: [longQuery, "ignored"] })
    const cappedTextarea = cappedDoc.querySelector<HTMLTextAreaElement>("[data-smart-input]")
    expect(cappedTextarea?.textContent?.length).toBe(500)
  })

  it("prefills SSR smart input with live platform badge from SSRF-safe ?url= deep links, rejects unsafe schemes/private IPs/path PII, and never auto-submits on GET (Give v102A, DOS/Give#1382)", async () => {
    const { runPublicAiCheckAction } = await import("@/app/actions/ai-checker")
    vi.mocked(runPublicAiCheckAction).mockClear()

    // 1. Valid Facebook URL prefills textarea + immediately renders live Facebook platform pill
    const fbUrl = "https://www.facebook.com/share/p/test"
    const { doc: fbDoc } = await renderPublicAiCheckerPage({ url: fbUrl })
    expect(fbDoc.querySelector<HTMLTextAreaElement>("[data-smart-input]")?.textContent).toBe(fbUrl)
    expect(fbDoc.querySelector('[data-smart-platform-pill="facebook"]')?.textContent).toBe("Facebook")
    expect(fbDoc.querySelector('[data-smart-detection-echo="url"]')?.textContent).toContain("đường dẫn Facebook")

    // 2. Valid Give.vn campaign URL prefills textarea + renders Give.vn badge
    const giveUrl = "https://give.vn/chien-dich/hoc-bong-2026"
    const { doc: giveDoc } = await renderPublicAiCheckerPage({ url: giveUrl })
    expect(giveDoc.querySelector<HTMLTextAreaElement>("[data-smart-input]")?.textContent).toBe(giveUrl)
    expect(giveDoc.querySelector('[data-smart-platform-pill="give"]')?.textContent).toBe("Give.vn")

    // 3. Long valid URL (> 500 chars, <= 2048 chars) is preserved intact without 500-char truncation
    const longFbUrl = `https://www.facebook.com/share/p/${"x".repeat(650)}`
    const { doc: longDoc } = await renderPublicAiCheckerPage({ url: longFbUrl })
    expect(longDoc.querySelector<HTMLTextAreaElement>("[data-smart-input]")?.textContent).toBe(longFbUrl)

    // 4. Strips PII query parameters from ?url=
    const { doc: strippedDoc } = await renderPublicAiCheckerPage({
      url: "https://www.facebook.com/share/p/test?phone=0903814275&stk=19034567891234",
    })
    expect(strippedDoc.querySelector<HTMLTextAreaElement>("[data-smart-input]")?.textContent).toBe(
      "https://www.facebook.com/share/p/test"
    )

    // 5. Rejects/ignores unsafe schemes, private IP literals, oversized URLs, and path-embedded PII
    for (const unsafeUrl of [
      "javascript:alert(1)",
      "data:text/html,<script>alert(1)</script>",
      "http://127.0.0.1/admin",
      "http://169.254.169.254/latest/meta-data/",
      "http://[::1]/secret",
      "http://service.internal/metrics",
      "https://zalo.me/0903814275",
      `https://facebook.com/share/p/${"a".repeat(2050)}`,
    ]) {
      const { doc } = await renderPublicAiCheckerPage({ url: unsafeUrl })
      expect(doc.querySelector<HTMLTextAreaElement>("[data-smart-input]")?.textContent, unsafeUrl).toBe("")
      expect(doc.querySelector("[data-smart-platform-pill]"), unsafeUrl).toBeNull()
    }

    // NEVER auto-submits on GET
    expect(runPublicAiCheckAction).not.toHaveBeenCalled()
  })
})
