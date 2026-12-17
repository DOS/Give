// @vitest-environment happy-dom
import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it, vi } from "vitest"

vi.mock("@/app/actions/ai-checker", () => ({
  runPublicAiCheckAction: vi.fn(),
}))

import { AI_CHECKER_FAQS } from "./checker-shared"
import PublicAiCheckerPage, { metadata } from "./page"

function renderPublicAiCheckerPage() {
  const html = renderToStaticMarkup(createElement(PublicAiCheckerPage)).replace(/\u00a0/g, " ")
  const doc = new DOMParser().parseFromString(html, "text/html")
  return { html, doc }
}

describe("PublicAiCheckerPage (/kiem-tra-ai, DOS/Give#555, DOS/Give#617)", () => {
  it("exports canonical Vietnamese SEO metadata for /kiem-tra-ai highlighting screenshot scanning, DOSafe, and shareable cards", () => {
    expect(metadata.title).toContain("AI & DOSafe")
    expect(metadata.title).toContain("quét ảnh")
    expect(metadata.description).toContain("quét ảnh chụp bài kêu gọi Facebook/Zalo")
    expect(metadata.description).toContain("biên nhận chuyển khoản")
    expect(metadata.description).toContain("DOSafe")
    expect(metadata.description).toContain("47 ngân hàng NAPAS")
    expect(metadata.description).toContain("Nghị định 13/2023")
    expect(metadata.description).toContain("thẻ kết quả ẩn danh")
    expect(metadata.alternates?.canonical).toBe("/kiem-tra-ai")
    expect(metadata.openGraph).toMatchObject({
      type: "website",
      siteName: "Give",
      locale: "vi_VN",
      url: "/kiem-tra-ai",
    })
  })

  it("enforces DESIGN.md invariants: single H1, max 1 .btn-primary per section, zero nested .card .card, semantic tokens only, canonical Vietnamese links", () => {
    const { html, doc } = renderPublicAiCheckerPage()

    // Single H1
    const h1s = doc.querySelectorAll("h1")
    expect(h1s).toHaveLength(1)
    expect(h1s[0].textContent).toContain("AI & DOSafe")

    // Max 1 .btn-primary per section across entire page
    const sections = Array.from(doc.querySelectorAll("section"))
    expect(sections.length).toBeGreaterThanOrEqual(4)
    for (const section of sections) {
      expect(section.querySelectorAll(".btn-primary").length).toBeLessThanOrEqual(1)
    }

    // Hero feature highlight badges cover AI Vision, DOSafe, ephemeral non-stored Decree 13 processing, and shareable result cards
    const hero = sections[0]
    const highlights = hero.querySelector("[data-ai-checker-highlights]")
    expect(highlights).not.toBeNull()
    expect(highlights?.textContent).toContain("Quét ảnh bài kêu gọi & biên nhận (AI Vision)")
    expect(highlights?.textContent).toContain("Tra cứu DOSafe (SĐT & 47 ngân hàng)")
    expect(highlights?.textContent).toContain("Ảnh chỉ xử lý tạm thời, không lưu trữ (Nghị định 13)")
    expect(highlights?.textContent).toContain("Thẻ kết quả ẩn danh chia sẻ Zalo / Facebook")

    // Hero has 1 primary CTA + quiet links with min-h-11
    expect(hero.querySelectorAll(".btn-primary")).toHaveLength(1)
    expect(hero.querySelector('a[href="/kiem-tra-sao-ke"]')?.className).toContain("min-h-11")
    expect(hero.querySelector('a[href="/nghi-dinh-93"]')?.className).toContain("min-h-11")
    const heroAssistantLink = hero.querySelector('a[href="/tro-ly"]')
    expect(heroAssistantLink).not.toBeNull()
    expect(heroAssistantLink?.textContent).toContain("Trợ lý AI DOS Claw")
    expect(heroAssistantLink?.className).toContain("min-h-11")
    expect(heroAssistantLink?.className).toContain("link")
    expect(heroAssistantLink?.className).not.toContain("btn-primary")

    const bottomSection = sections[sections.length - 1]
    const bottomAssistantLink = bottomSection.querySelector('a[href="/tro-ly"]')
    expect(bottomAssistantLink).not.toBeNull()
    expect(bottomAssistantLink?.textContent).toContain("Trợ lý AI DOS Claw")
    expect(bottomAssistantLink?.className).toContain("min-h-11")
    expect(bottomAssistantLink?.className).toContain("link")
    expect(bottomAssistantLink?.className).not.toContain("btn-primary")

    // Interactive workspace mounted with 2 synthetic demo presets, honeypot, polite live region, and disclaimer
    expect(doc.querySelector("[data-ai-checker-tool]")).not.toBeNull()
    expect(doc.querySelector('[data-demo-preset="transparent_sample"]')).not.toBeNull()
    expect(doc.querySelector('[data-demo-preset="suspicious_sample"]')).not.toBeNull()
    expect(doc.querySelector('input[name="website"]')?.getAttribute("tabindex")).toBe("-1")
    expect(doc.querySelector('[aria-live="polite"]')).not.toBeNull()
    expect(doc.querySelector("[data-legal-disclaimer]")).not.toBeNull()
    expect(doc.querySelector('a[href="/lien-he#bao-cao-vi-pham"]')).not.toBeNull()
    expect(doc.querySelector('a[href="/bao-mat"]')).not.toBeNull()
    expect(doc.querySelectorAll('[data-slot="infotip"]').length).toBeGreaterThanOrEqual(5)

    // FAQ accordion keeps all answers (including Decree 13 ephemeral non-stored image privacy FAQ) in SSR HTML & emits valid FAQPage JSON-LD
    expect(AI_CHECKER_FAQS).toHaveLength(4)
    for (const faq of AI_CHECKER_FAQS) {
      expect(html).toContain(faq.question)
      expect(html).toContain(faq.answer)
    }
    const imageFaqQuestion = "Ảnh chụp bài kêu gọi hoặc biên nhận tải lên /kiem-tra-ai có bị lưu lại không?"
    expect(html).toContain(imageFaqQuestion)
    expect(html).toContain("máy chủ xử lý tạm thời trong phiên yêu cầu")
    expect(html).toContain("tuyệt đối không lưu vào cơ sở dữ liệu, tệp tin hay kho lưu trữ")
    expect(html).toContain("09****678")
    expect(html).toContain("****1234")
    expect(html).toContain("Nghị định 13/2023/NĐ-CP")

    const jsonLdScript = doc.querySelector('script[type="application/ld+json"]')
    expect(jsonLdScript).not.toBeNull()
    const jsonLd = JSON.parse(jsonLdScript!.textContent ?? "{}") as {
      "@type"?: string
      mainEntity?: { name: string; acceptedAnswer?: { text: string } }[]
    }
    expect(jsonLd["@type"]).toBe("FAQPage")
    expect(jsonLd.mainEntity).toHaveLength(AI_CHECKER_FAQS.length + 1)
    const imageFaqLd = jsonLd.mainEntity?.find((entry) => entry.name === imageFaqQuestion)
    expect(imageFaqLd).toBeDefined()
    expect(imageFaqLd?.acceptedAnswer?.text).toContain("máy chủ xử lý tạm thời trong phiên yêu cầu")
    expect(imageFaqLd?.acceptedAnswer?.text).toContain("09****678")
    expect(imageFaqLd?.acceptedAnswer?.text).toContain("****1234")
    expect(imageFaqLd?.acceptedAnswer?.text).toContain("Nghị định 13/2023/NĐ-CP")

    const jargonRe = /(?<![\p{L}\p{N}_])(?:BigInt|RAM|PII)(?![\p{L}\p{N}_])|zero-PII|Web\s*Crypto|UTF-8\s*BOM/iu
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

  it("maintains unique DOM IDs and sequential heading hierarchy without skipped levels", () => {
    const { doc } = renderPublicAiCheckerPage()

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
})
