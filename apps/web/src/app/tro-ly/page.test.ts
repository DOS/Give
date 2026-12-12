// @vitest-environment happy-dom
import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it } from "vitest"

import PublicAssistantPage, { ASSISTANT_PAGE_FAQS, metadata } from "./page"

function renderPublicAssistantPage() {
  const html = renderToStaticMarkup(createElement(PublicAssistantPage)).replace(/\u00a0/g, " ")
  const doc = new DOMParser().parseFromString(html, "text/html")
  return { html, doc }
}

describe("PublicAssistantPage (/tro-ly, DOS/Give#574)", () => {
  it("exports canonical Vietnamese SEO metadata for /tro-ly", () => {
    expect(metadata.title).toContain("Trợ lý AI Give")
    expect(metadata.description).toContain("DOS Claw")
    expect(metadata.description).toContain("Nghị định 93/2021")
    expect(metadata.alternates?.canonical).toBe("/tro-ly")
    expect(metadata.openGraph).toMatchObject({
      type: "website",
      siteName: "Give",
      locale: "vi_VN",
      url: "/tro-ly",
    })
  })

  it("enforces DESIGN.md invariants: single H1, max 1 .btn-primary per section, zero nested .card .card, semantic tokens only, canonical Vietnamese links", () => {
    const { html, doc } = renderPublicAssistantPage()

    // Single H1
    const h1s = doc.querySelectorAll("h1")
    expect(h1s).toHaveLength(1)
    expect(h1s[0].textContent).toContain("Trợ lý AI Give")

    // Max 1 .btn-primary per section across entire page
    const sections = Array.from(doc.querySelectorAll("section"))
    expect(sections.length).toBeGreaterThanOrEqual(5)
    for (const section of sections) {
      expect(section.querySelectorAll(".btn-primary").length).toBeLessThanOrEqual(1)
    }

    // Hero has 1 primary CTA + quiet canonical Vietnamese links with min-h-11
    const hero = sections[0]
    expect(hero.querySelectorAll(".btn-primary")).toHaveLength(1)
    expect(hero.querySelector('a[href="/kiem-tra-ai"]')?.className).toContain("min-h-11")
    expect(hero.querySelector('a[href="/nghi-dinh-93"]')?.className).toContain("min-h-11")
    const heroPosterLink = hero.querySelector('a[href="/tao-poster-qr"]')
    expect(heroPosterLink).not.toBeNull()
    expect(heroPosterLink?.textContent).toContain("Poster VietQR")
    expect(heroPosterLink?.className).toContain("min-h-11")
    expect(heroPosterLink?.className).toContain("link")
    expect(heroPosterLink?.className).not.toContain("btn-primary")

    const bottomSection = sections[sections.length - 1]
    const bottomPosterLink = bottomSection.querySelector('a[href="/tao-poster-qr"]')
    expect(bottomPosterLink).not.toBeNull()
    expect(bottomPosterLink?.textContent).toContain("Poster VietQR")
    expect(bottomPosterLink?.className).toContain("min-h-11")
    expect(bottomPosterLink?.className).toContain("link")
    expect(bottomPosterLink?.className).not.toContain("btn-primary")

    // Interactive chat panel mounted with role="log", polite live region, Decree 13 reminder & calm disclaimer
    expect(doc.querySelector('[data-dosclaw-chat-panel][data-chat-mode="public"]')).not.toBeNull()
    expect(doc.querySelector('[role="log"]')).not.toBeNull()
    expect(doc.querySelector('[aria-live="polite"]')).not.toBeNull()
    expect(doc.querySelector("[data-decree13-reminder]")).not.toBeNull()
    expect(doc.querySelector("[data-assistant-disclaimer]")).not.toBeNull()
    expect(doc.querySelector("[data-assistant-disclaimer]")?.textContent).toContain("không thay thế tư vấn pháp lý")
    expect(doc.querySelector("[data-assistant-disclaimer]")?.textContent).toContain("Nghị định 13/2023")

    // Required canonical Vietnamese links present
    for (const expectedRoute of [
      "/kiem-tra-ai",
      "/nghi-dinh-93",
      "/du-toan",
      "/de-xuat-csr",
      "/tao-poster-qr",
      "/tao-chien-dich",
      "/minh-bach",
      "/bao-mat",
    ]) {
      expect(doc.querySelector(`a[href="${expectedRoute}"]`), `missing ${expectedRoute}`).not.toBeNull()
    }

    // Canonical Vietnamese slugs only (zero legacy English routes)
    const hrefs = Array.from(doc.querySelectorAll("a[href]")).map((el) => el.getAttribute("href") ?? "")
    for (const href of hrefs) {
      expect(href).not.toMatch(
        /^\/(?:campaigns|demo|transparency|for-organizers|create|statement-checker|privacy|contact|assistant|qr-poster|poster-qr|vietqr-poster)\b/
      )
    }

    // FAQ accordion keeps all answers in SSR HTML & emits safe FAQPage JSON-LD
    expect(ASSISTANT_PAGE_FAQS.length).toBeGreaterThanOrEqual(4)
    for (const faq of ASSISTANT_PAGE_FAQS) {
      expect(html).toContain(faq.question)
      expect(html).toContain(faq.answer)
    }
    const jsonLdScript = doc.querySelector('script[type="application/ld+json"]')
    expect(jsonLdScript).not.toBeNull()
    const rawJsonLd = jsonLdScript!.textContent ?? "{}"
    expect(rawJsonLd).not.toContain("</script")
    const jsonLd = JSON.parse(rawJsonLd) as {
      "@type"?: string
      mainEntity?: { name: string; acceptedAnswer?: { text: string } }[]
    }
    expect(jsonLd["@type"]).toBe("FAQPage")
    expect(jsonLd.mainEntity).toHaveLength(ASSISTANT_PAGE_FAQS.length)

    // Strict semantic tokens only: zero raw Tailwind palette classes or raw hex colors in HTML attributes
    expect(html).not.toMatch(
      /\b(?:bg|text|border|ring)-(?:white|black|gray|slate|zinc|neutral|stone|emerald|green|orange|red|blue|amber|yellow|rose|teal|indigo)-/
    )
    expect(html).not.toMatch(/style="[^"]*#[0-9a-fA-F]{3,8}/)

    // Zero nested bordered cards
    expect(doc.querySelectorAll(".card .card")).toHaveLength(0)

    // 3-column core topic cards use 4-track CSS subgrid (DOS/Give#602)
    const topics = Array.from(doc.querySelectorAll("#chu-de-tro-ly-ho-tro ul > li"))
    expect(topics).toHaveLength(3)
    for (const topic of topics) {
      expect(topic.className.split(/\s+/)).toEqual(
        expect.arrayContaining(["grid", "row-span-4", "grid-rows-subgrid", "gap-y-0"])
      )
    }
  })

  it("maintains unique DOM IDs and sequential heading hierarchy without skipped levels", () => {
    const { doc } = renderPublicAssistantPage()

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
