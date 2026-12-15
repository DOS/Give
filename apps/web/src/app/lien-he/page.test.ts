// @vitest-environment happy-dom
import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it } from "vitest"

import { GIVE_CONTACT_EMAIL, GIVE_CONTACT_HREF } from "@/lib/contact"

import ContactPage, { CONTACT_FAQS, metadata } from "./page"

const RAW_PALETTE_REGEX =
  /\b(?:bg|text|border)-(?:white|black|gray|slate|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-/

const LEGACY_EN_ROUTES = new Set([
  "/about",
  "/terms",
  "/privacy",
  "/contact",
  "/campaigns",
  "/demo",
  "/transparency",
  "/for-organizers",
  "/for-sponsors",
])

function renderContactPage() {
  const html = renderToStaticMarkup(createElement(ContactPage)).replace(/\u00a0/g, " ")
  const doc = new DOMParser().parseFromString(html, "text/html")
  return { html, doc }
}

describe("ContactPage (/lien-he, DOS/Give#544)", () => {
  it("exports canonical and OpenGraph metadata in Vietnamese", () => {
    expect(metadata.title).toBe("Liên hệ & Hỗ trợ")
    expect(metadata.description).toContain(GIVE_CONTACT_EMAIL)
    expect(metadata.alternates?.canonical).toBe("/lien-he")
    expect(metadata.openGraph).toMatchObject({
      type: "website",
      siteName: "Give",
      locale: "vi_VN",
      title: "Liên hệ & Hỗ trợ · Give",
      url: "/lien-he",
      images: [
        {
          url: "/opengraph-image",
          width: 1200,
          height: 630,
          alt: "Liên hệ & Hỗ trợ · Give",
        },
      ],
    })
    expect(metadata.twitter).toMatchObject({
      card: "summary_large_image",
      images: ["/opengraph-image"],
    })
  })

  it("renders official contact email, 4 support channels, urgent fraud reporting, quick partner routing, and FAQ accordion", () => {
    const { doc } = renderContactPage()
    const text = doc.body.textContent ?? ""

    // Hero has 1 primary mailto CTA using GIVE_CONTACT_HREF.
    const hero = doc.querySelector("section")!
    expect(hero.querySelectorAll(".btn-primary")).toHaveLength(1)
    const primaryEmailCta = hero.querySelector(`.btn-primary[href="${GIVE_CONTACT_HREF}"]`)
    expect(primaryEmailCta?.textContent).toContain(GIVE_CONTACT_EMAIL)

    // 4 structured channels in #kenh-lien-he.
    const channelsSection = doc.querySelector("#kenh-lien-he")!
    expect(channelsSection).not.toBeNull()
    expect(channelsSection.querySelectorAll("ul > li")).toHaveLength(4)
    expect(channelsSection.textContent).toContain("Hỗ trợ người ủng hộ")
    expect(channelsSection.textContent).toContain("Tư vấn Tổ chức & CLB mở chiến dịch")
    expect(channelsSection.textContent).toContain("9 ngân hàng")
    expect(channelsSection.textContent).not.toContain("5 ngân hàng")
    expect(channelsSection.textContent).toContain("Hợp tác tài trợ đối ứng CSR doanh nghiệp")
    expect(channelsSection.textContent).toContain("Báo chí, Truyền thông")
    expect(channelsSection.querySelector('a[href="/don-vi-to-chuc"]')?.className).toContain("min-h-11")
    expect(channelsSection.querySelector('a[href="/doanh-nghiep"]')?.className).toContain("min-h-11")

    // Urgent abuse / fraud reporting section with [BÁO CÁO VI PHẠM] instructions.
    const abuseSection = doc.querySelector("#bao-cao-vi-pham")!
    expect(abuseSection).not.toBeNull()
    expect(abuseSection.textContent).toContain("[BÁO CÁO VI PHẠM]")
    const abuseMailto = abuseSection.querySelector(`a[href^="${GIVE_CONTACT_HREF}?subject="]`)
    expect(abuseMailto).not.toBeNull()
    expect(abuseMailto?.className).toContain("min-h-11")
    expect(decodeURIComponent(abuseMailto?.getAttribute("href") ?? "")).toContain("[BÁO CÁO VI PHẠM]")

    // Quick-routing section to organizer & sponsor inquiry forms.
    const routingSection = doc.querySelector("#dang-ky-nhanh")!
    expect(routingSection).not.toBeNull()
    expect(routingSection.querySelector('a[href="/don-vi-to-chuc#dang-ky"]')?.className).toContain("min-h-11")
    expect(routingSection.querySelector('a[href="/doanh-nghiep#dang-ky"]')?.className).toContain("min-h-11")

    // Never leaks legacy or foreign contact addresses.
    expect(text).not.toContain("help@dos.me")
    expect(text).not.toContain("support@give.vn")

    // FAQ accordion renders all curated Contact FAQs.
    const faqSection = doc.querySelector("#hoi-dap-lien-he")!
    expect(faqSection).not.toBeNull()
    expect(faqSection.querySelectorAll('[data-slot="accordion-trigger"]')).toHaveLength(CONTACT_FAQS.length)
  })

  it("enforces DESIGN.md, canonical links, sequential headings, unique IDs, and valid FAQPage JSON-LD", () => {
    const { html, doc } = renderContactPage()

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
      if (href.startsWith("mailto:") || href.startsWith("#")) continue
      const basePath = href.split("#")[0]
      expect(LEGACY_EN_ROUTES.has(basePath), `Unexpected legacy route ${href}`).toBe(false)
    }

    // Valid FAQPage JSON-LD.
    const scripts = doc.querySelectorAll('script[type="application/ld+json"]')
    expect(scripts).toHaveLength(1)
    const parsed = JSON.parse(scripts[0].textContent ?? "")
    expect(parsed["@context"]).toBe("https://schema.org")
    expect(parsed["@type"]).toBe("FAQPage")
    expect(parsed.mainEntity).toHaveLength(CONTACT_FAQS.length)
    expect(parsed.mainEntity[0].name).toBe(CONTACT_FAQS[0].question)
  })
})
