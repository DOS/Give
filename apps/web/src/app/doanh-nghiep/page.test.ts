// @vitest-environment happy-dom
import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it, vi } from "vitest"

vi.mock("@/app/actions/partner-inquiry", () => ({
  submitPilotInquiry: vi.fn(),
}))

import { SPONSOR_FAQS } from "@/components/partners/PartnerFaqAccordion"

import ForSponsorsPage, { metadata } from "./page"

function renderSponsorsPage() {
  const html = renderToStaticMarkup(createElement(ForSponsorsPage)).replace(/\u00a0/g, " ")
  const doc = new DOMParser().parseFromString(html, "text/html")
  return { html, doc }
}

describe("ForSponsorsPage (/doanh-nghiep, DOS/Give#513)", () => {
  it("exports canonical and OpenGraph metadata in Vietnamese", () => {
    expect(metadata.title).toBe("Tài trợ đối ứng CSR 1:1 cho Doanh nghiệp")
    expect(metadata.description).toContain("đối ứng 1:1")
    expect(metadata.description).toContain("Nghị định 93/2021")
    expect(metadata.alternates?.canonical).toBe("/doanh-nghiep")
    expect(metadata.openGraph).toMatchObject({
      type: "website",
      siteName: "Give",
      locale: "vi_VN",
      title: "Tài trợ đối ứng CSR 1:1 cho Doanh nghiệp · Give",
      url: "/doanh-nghiep",
    })
  })

  it("renders hero, 3-step zero-custody flow, CSR 1:1 simulator, governance guarantees, FAQ accordion, and sponsor inquiry form", () => {
    const { html, doc } = renderSponsorsPage()

    // Single H1 with clear Vietnamese CSR 1:1 positioning.
    const h1s = doc.querySelectorAll("h1")
    expect(h1s).toHaveLength(1)
    expect(h1s[0].textContent).toContain("đối ứng 1:1")

    // Hero region has strictly 1 primary CTA (#dang-ky) and quiet links (/trai-nghiem, /minh-bach) with 44px touch targets.
    const hero = doc.querySelector("section")!
    expect(hero.querySelectorAll(".btn-primary")).toHaveLength(1)
    expect(hero.querySelector('.btn-primary[href="#dang-ky"]')?.textContent?.trim()).toBe("Đăng ký thí điểm 1:1")
    const heroCsrLink = hero.querySelector('a[href="/de-xuat-csr"]')
    expect(heroCsrLink?.textContent?.trim()).toBe("Tạo đề xuất CSR 1:1 (A4)")
    expect(heroCsrLink?.className).toContain("min-h-11")
    expect(heroCsrLink?.className).toContain("link")
    expect(heroCsrLink?.className).not.toContain("btn-primary")
    const heroDemoLink = hero.querySelector('a[href="/trai-nghiem"]')
    expect(heroDemoLink?.textContent?.trim()).toBe("Xem chiến dịch mẫu 60 giây")
    expect(heroDemoLink?.className).toContain("min-h-11")
    expect(heroDemoLink?.className).not.toContain("btn-primary")
    expect(hero.querySelector('a[href="/minh-bach"]')?.textContent?.trim()).toBe("Xem sổ minh bạch trực tiếp")

    // Strictly at most 1 primary CTA per page section across the entire page (DESIGN.md 6).
    for (const section of Array.from(doc.querySelectorAll("section"))) {
      expect(section.querySelectorAll(".btn-primary").length).toBeLessThanOrEqual(1)
    }

    // 3-step zero-custody flow in an ordered list.
    const flowSection = doc.querySelector("#quy-trinh")!
    expect(flowSection).not.toBeNull()
    const steps = Array.from(flowSection.querySelectorAll("ol > li"))
    expect(steps).toHaveLength(3)
    for (const step of steps) {
      expect(step.className.split(/\s+/)).toEqual(
        expect.arrayContaining(["grid", "row-span-3", "grid-rows-subgrid", "gap-y-0"])
      )
    }
    expect(flowSection.textContent).toContain("VietQR")
    expect(flowSection.textContent).toContain("Nghị định 93/2021")

    // Interactive CSR 1:1 Simulator mounted.
    expect(doc.querySelector("[data-sponsor-csr-simulator]")).not.toBeNull()

    // Governance guarantees + quiet links to /to-chuc and /transparency.
    const govSection = doc.querySelector("#quan-tri")!
    expect(govSection).not.toBeNull()
    const govItems = Array.from(govSection.querySelectorAll("ul > li"))
    expect(govItems).toHaveLength(4)
    for (const item of govItems) {
      expect(item.className.split(/\s+/)).toEqual(
        expect.arrayContaining(["grid", "row-span-3", "grid-rows-subgrid", "gap-y-0"])
      )
    }
    expect(govSection.textContent).toContain("Give không giữ tiền 100%")
    expect(govSection.querySelector('a[href="/to-chuc"]')).not.toBeNull()
    expect(govSection.querySelector('a[href="/minh-bach"]')).not.toBeNull()
    const csrProposalLink = govSection.querySelector('a[href="/de-xuat-csr"]')
    expect(csrProposalLink).not.toBeNull()
    expect(csrProposalLink?.textContent).toContain("Tạo đề xuất tài trợ CSR 1:1")
    expect(csrProposalLink?.className).toContain("min-h-11")
    expect(csrProposalLink?.className).toContain("link")
    expect(csrProposalLink?.className).not.toContain("btn-primary")

    // FAQ accordion renders all curated sponsor FAQs.
    const faqSection = doc.querySelector("#hoi-dap-tai-tro")!
    expect(faqSection).not.toBeNull()
    expect(faqSection.querySelectorAll('[data-slot="accordion-trigger"]')).toHaveLength(SPONSOR_FAQS.length)

    // Pilot inquiry form embedded inside #dang-ky with track="sponsor" and 1 primary submit button.
    const inquirySection = doc.querySelector("section#dang-ky")!
    expect(inquirySection).not.toBeNull()
    expect(inquirySection.querySelectorAll(".btn-primary")).toHaveLength(1)
    const trackInput = inquirySection.querySelector<HTMLInputElement>('input[name="track"]')
    expect(trackInput?.value).toBe("sponsor")

    // Uses semantic tokens only (zero raw Tailwind palette classes) and zero leaked engineering jargon.
    expect(html).not.toMatch(/\b(?:bg|text|border)-(?:white|black|gray|slate|zinc|neutral|stone|emerald|green|orange)-/)
    for (const copy of [
      doc.body.textContent ?? "",
      String(metadata.title ?? ""),
      String(metadata.description ?? ""),
      doc.querySelector('script[type="application/ld+json"]')?.textContent ?? "",
    ]) {
      expect(copy).not.toMatch(/zero-custody|append-only|all-or-nothing|\bRAM\b/i)
    }
  })

  it("maintains unique DOM IDs, sequential heading hierarchy, and valid FAQPage JSON-LD", () => {
    const { doc } = renderSponsorsPage()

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

    // FAQPage JSON-LD matches SPONSOR_FAQS.
    const scripts = doc.querySelectorAll('script[type="application/ld+json"]')
    expect(scripts).toHaveLength(1)
    const parsed = JSON.parse(scripts[0].textContent ?? "")
    expect(parsed["@context"]).toBe("https://schema.org")
    expect(parsed["@type"]).toBe("FAQPage")
    expect(parsed.mainEntity).toHaveLength(SPONSOR_FAQS.length)
    expect(parsed.mainEntity[0].name).toBe(SPONSOR_FAQS[0].question)
  })
})
