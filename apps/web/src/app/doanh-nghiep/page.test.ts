// @vitest-environment happy-dom
import { act, createElement, Fragment } from "react"
import { createRoot, type Root } from "react-dom/client"
import { renderToStaticMarkup } from "react-dom/server"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { PilotInquiryFormClient } from "@/components/partners/PilotInquiryFormClient"
import { fakeDb, op, type Call, type Handler } from "@/test/fake-db"

import { CsrPilotPrefillLink } from "./CsrPilotPrefillLink"

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined
}

vi.mock("@/app/actions/partner-inquiry", () => ({
  submitPilotInquiry: vi.fn(),
}))

const state = vi.hoisted(() => ({
  handler: (() => undefined) as Handler,
  calls: [] as Call[],
  // "missing" mimics running outside a Next request (the default for these
  // tests); "memo" is a minimal unstable_cache that only stores successes.
  cacheMode: "missing" as "missing" | "memo",
  cacheStore: new Map<string, unknown>(),
}))

vi.mock("next/cache", async (importOriginal) => {
  const actual = await importOriginal<typeof import("next/cache")>()
  return {
    ...actual,
    unstable_cache:
      <T extends (...args: never[]) => Promise<unknown>>(fn: T, keyParts?: string[]) =>
      async (...args: Parameters<T>) => {
        if (state.cacheMode === "missing") throw new Error("Invariant: incrementalCache missing in unstable_cache")
        const key = JSON.stringify(keyParts ?? [])
        if (state.cacheStore.has(key)) return state.cacheStore.get(key)
        const value = await fn(...args)
        state.cacheStore.set(key, value)
        return value
      },
  }
})

vi.mock("@/lib/supabase", () => ({
  dbAs: () => fakeDb((call) => state.handler(call), state.calls),
}))

import { SPONSOR_FAQS } from "@/components/partners/PartnerFaqAccordion"

const { default: ForSponsorsPage, metadata } = await import("./page")

async function renderSponsorsPage() {
  const element = await ForSponsorsPage()
  const html = renderToStaticMarkup(element).replace(/\u00a0/g, " ")
  const doc = new DOMParser().parseFromString(html, "text/html")
  return { html, doc }
}

beforeEach(() => {
  state.calls.length = 0
  state.cacheMode = "missing"
  state.cacheStore.clear()
  state.handler = (call) => {
    if (call.target === "rpc:discover_campaigns") return { data: [] }
    return undefined
  }
})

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
      images: [
        {
          url: "/doanh-nghiep/opengraph-image",
          width: 1200,
          height: 630,
          alt: "Tài trợ đối ứng 1:1 minh bạch từng giao dịch · Give",
        },
      ],
    })
    expect(metadata.twitter).toMatchObject({
      card: "summary_large_image",
      title: "Tài trợ đối ứng CSR 1:1 cho Doanh nghiệp · Give",
      description: metadata.description,
      images: ["/doanh-nghiep/opengraph-image"],
    })
    expect(JSON.stringify(metadata)).not.toMatch(
      /\b20\s*%|TT\s*96(?:\/2015)?|Thông tư\s*96|thuế\s*TNDN|\bCIT\b|khấu trừ thuế/i
    )
  })

  it("renders hero, honest empty CSR showcase, 3-step zero-custody flow, CSR 1:1 simulator, governance guarantees, FAQ accordion, and sponsor inquiry form", async () => {
    const { html, doc } = await renderSponsorsPage()

    // Single H1 with clear Vietnamese CSR 1:1 positioning.
    const h1s = doc.querySelectorAll("h1")
    expect(h1s).toHaveLength(1)
    expect(h1s[0].textContent).toContain("đối ứng 1:1")

    // Hero region has strictly 1 primary CTA (#dang-ky) and quiet links (/trai-nghiem, /minh-bach) with 44px touch targets.
    const hero = doc.querySelector("section")!
    const heroBadge = Array.from(hero.querySelectorAll("span")).find((el) =>
      el.textContent?.includes("Dành cho Doanh nghiệp · CSR 1:1")
    )
    expect(heroBadge).toBeDefined()
    expect(heroBadge!.parentElement?.className.split(/\s+/)).toContain("min-w-0")
    expect(heroBadge!.className.split(/\s+/)).toEqual(
      expect.arrayContaining(["h-auto", "min-h-6", "py-0.5", "leading-snug", "max-w-full", "whitespace-normal"])
    )
    expect(heroBadge!.className.split(/\s+/)).not.toContain("whitespace-nowrap")
    expect(hero.querySelectorAll(".btn-primary")).toHaveLength(1)
    expect(hero.querySelector('.btn-primary[href="#dang-ky"]')?.textContent?.trim()).toBe("Đăng ký thí điểm 1:1")
    const heroActions = hero.querySelector("[data-sponsors-hero-actions]")
    expect(heroActions).not.toBeNull()
    const printButtons = doc.querySelectorAll("button[data-print-sponsors-button]")
    expect(printButtons).toHaveLength(1)
    const printButton = heroActions?.querySelector<HTMLButtonElement>("button[data-print-sponsors-button]")
    expect(printButton).not.toBeNull()
    expect(printButton?.getAttribute("type")).toBe("button")
    expect(printButton?.getAttribute("aria-label")).toBe("In / Lưu PDF trang tài trợ đối ứng CSR")
    expect(printButton?.getAttribute("aria-label")?.startsWith(printButton.textContent ?? "")).toBe(true)
    expect(printButton?.textContent).toBe("In / Lưu PDF")
    expect(printButton?.className).toContain("btn-secondary")
    expect(printButton?.className).toContain("min-h-11")
    expect(printButton?.className).toContain("max-sm:w-full")
    expect(printButton?.className).not.toContain("min-h-9")
    expect(printButton?.className).toContain("print:hidden")
    expect(printButton?.className).toContain("[&_svg]:shrink-0")
    expect(printButton?.className).not.toContain("btn-primary")
    const printIcon = printButton?.querySelector("svg")
    expect(printIcon?.getAttribute("aria-hidden")).toBe("true")
    expect(printIcon?.getAttribute("width")).toBe("16")
    expect(printIcon?.getAttribute("height")).toBe("16")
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

    // Honest empty CSR showcase when 0 matched campaigns exist: points to calculator & #dang-ky, never fabricates totals.
    const showcase = doc.querySelector("section#chien-dich-doi-ung")!
    expect(showcase).not.toBeNull()
    expect(showcase.querySelector("[data-csr-showcase-empty]")).not.toBeNull()
    expect(showcase.querySelector("[data-csr-showcase-totals]")).toBeNull()
    expect(showcase.querySelector('[data-slot="infotip-trigger"]')).not.toBeNull()
    expect(showcase.querySelector('a[href="#mo-phong-doi-ung"]')).not.toBeNull()
    expect(showcase.querySelector('a[href="#dang-ky"]')).not.toBeNull()
    expect(showcase.querySelector('a[href="/chien-dich"]')).not.toBeNull()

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
    const csrGuideLink = govSection.querySelector('a[href="/huong-dan/tai-tro-doi-ung-csr"]')
    expect(csrGuideLink).not.toBeNull()
    expect(csrGuideLink?.getAttribute("data-guide-deep-link")).toBe("tai-tro-doi-ung-csr")
    expect(csrGuideLink?.className).toContain("min-h-11")
    expect(csrGuideLink?.className).toContain("link")
    expect(csrGuideLink?.className).toContain("print:hidden")
    expect(csrGuideLink?.className).not.toContain("btn-primary")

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
    const jsonLdCopies = Array.from(doc.querySelectorAll('script[type="application/ld+json"]')).map(
      (script) => script.textContent ?? ""
    )
    for (const copy of [
      doc.body.textContent ?? "",
      String(metadata.title ?? ""),
      String(metadata.description ?? ""),
      ...jsonLdCopies,
    ]) {
      expect(copy).not.toMatch(/zero-custody|append-only|all-or-nothing|\bRAM\b/i)
      expect(copy).not.toMatch(/\b20\s*%|TT\s*96(?:\/2015)?|Thông tư\s*96|\bCIT\b|khấu trừ thuế/i)
    }

    // 1-click Corporate CSR Executive Brief Kit mounted in Hero as a print:hidden borderless bg-surface strip
    const briefStrip = hero.querySelector("[data-csr-executive-brief]")
    expect(briefStrip).not.toBeNull()
    expect(briefStrip?.className).toContain("print:hidden")
    expect(briefStrip?.className).toContain("bg-surface")
    expect(briefStrip?.querySelector(".btn-primary")).toBeNull()
    for (const copy of [briefStrip?.textContent ?? "", ...jsonLdCopies]) {
      expect(copy).not.toMatch(/\b20\s*%|TT\s*96(?:\/2015)?|Thông tư\s*96|thuế\s*TNDN|\bCIT\b|khấu trừ thuế/i)
    }
    const briefCopyBtn = briefStrip?.querySelector("[data-csr-executive-brief-copy-wrap] button")
    expect(briefCopyBtn?.className).toContain("btn-secondary")
    expect(briefCopyBtn?.className).toContain("min-h-11")
    const briefDetails = briefStrip?.querySelector<HTMLDetailsElement>("details[data-csr-executive-brief-details]")
    expect(briefDetails).not.toBeNull()
    expect(briefDetails?.hasAttribute("open")).toBe(false)
    const briefPreview = briefDetails?.querySelector("[data-csr-executive-brief-preview]")?.textContent ?? ""
    expect(briefPreview.split("\n")).toHaveLength(6)
    expect(briefPreview).toContain("0% phí nền tảng")
    expect(briefPreview).toContain("không giữ tiền trung gian")
    expect(briefPreview).toContain("https://give.vn/doanh-nghiep")
    expect(briefPreview).toContain("https://give.vn/de-xuat-csr")
    expect(briefPreview).toContain("5–7 ngày làm việc")
  })

  it("maintains unique DOM IDs, sequential heading hierarchy, and valid BreadcrumbList, WebPage/Service, and FAQPage JSON-LD", async () => {
    const { doc } = await renderSponsorsPage()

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

    // BreadcrumbList + WebPage/Service + FAQPage JSON-LD scripts via safeJsonLd().
    const scripts = Array.from(doc.querySelectorAll('script[type="application/ld+json"]'))
    expect(scripts).toHaveLength(3)
    const parsedSchemas = scripts.map((script) => JSON.parse(script.textContent ?? ""))

    const breadcrumb = parsedSchemas.find((schema) => schema["@type"] === "BreadcrumbList")
    expect(breadcrumb).toBeDefined()
    expect(breadcrumb["@context"]).toBe("https://schema.org")
    expect(breadcrumb.itemListElement).toEqual([
      {
        "@type": "ListItem",
        position: 1,
        name: "Trang chủ",
        item: "https://give.vn/",
      },
      {
        "@type": "ListItem",
        position: 2,
        name: "Tài trợ đối ứng CSR 1:1 cho Doanh nghiệp",
        item: "https://give.vn/doanh-nghiep",
      },
    ])

    const webPage = parsedSchemas.find((schema) => schema["@type"] === "WebPage")
    expect(webPage).toBeDefined()
    expect(webPage["@context"]).toBe("https://schema.org")
    expect(webPage.url).toBe("https://give.vn/doanh-nghiep")
    expect(webPage.inLanguage).toBe("vi")
    expect(webPage.mainEntity?.["@type"]).toBe("Service")
    expect(webPage.mainEntity?.url).toBe("https://give.vn/doanh-nghiep")
    expect(webPage.mainEntity?.provider).toEqual({
      "@type": "Organization",
      name: "Give",
      url: "https://give.vn",
    })

    const faq = parsedSchemas.find((schema) => schema["@type"] === "FAQPage")
    expect(faq).toBeDefined()
    expect(faq["@context"]).toBe("https://schema.org")
    expect(faq.mainEntity).toHaveLength(SPONSOR_FAQS.length)
    expect(faq.mainEntity[0].name).toBe(SPONSOR_FAQS[0].question)
  })

  it("renders live ledger-backed CSR 1:1 showcase totals and campaign cards linking to /chien-dich/[slug] and /chien-dich/[slug]/doi-ung (DOS/Give#901)", async () => {
    const activeId = "10000000-0000-4000-8000-000000000001"
    const fulfilledId = "10000000-0000-4000-8000-000000000002"

    state.handler = (call) => {
      if (call.target === "rpc:discover_campaigns") {
        return {
          data: [
            { campaign_id: activeId, total_count: 2 },
            { campaign_id: fulfilledId, total_count: 2 },
          ],
        }
      }
      if (call.target === "campaigns") {
        return {
          data: [
            {
              id: activeId,
              slug: "nuoc-sach-vung-cao",
              type: "give",
              title: "Nước sạch vùng cao Hà Giang",
              goal_amount: 120_000_000,
              starts_at: "2026-11-01T00:00:00.000Z",
              ends_at: "2999-01-01T00:00:00.000Z",
              status: "live",
              prelaunch_public: false,
              display_options: {},
              cover: null,
            },
            {
              id: fulfilledId,
              slug: "bua-com-cho-em",
              type: "give",
              title: "Bữa cơm cho em vùng biên",
              goal_amount: 80_000_000,
              starts_at: "2026-10-01T00:00:00.000Z",
              ends_at: "2026-11-30T00:00:00.000Z",
              status: "succeeded",
              prelaunch_public: false,
              display_options: {},
              cover: null,
            },
          ],
        }
      }
      if (call.target === "rpc:public_campaign_organizers") {
        return {
          data: [
            {
              campaign_id: activeId,
              display_name: "Quỹ Mùa Xuân",
              kind: "organization",
              verification_status: "verified",
            },
            {
              campaign_id: fulfilledId,
              display_name: "Quỹ Ánh Sáng",
              kind: "organization",
              verification_status: "verified",
            },
          ],
        }
      }
      if (call.target === "rpc:list_public_campaign_sponsor_matches") {
        const arg = (op(call, "args")?.[0] as { p_campaign_id?: string } | undefined)?.p_campaign_id
        if (arg === activeId) {
          return {
            data: [
              {
                id: "m-1",
                campaign_id: activeId,
                sponsor_name: "Công ty Cổ phần Ánh Dương",
                sponsor_tagline: "Đồng hành nước sạch cho học sinh",
                sponsor_website_url: "https://anhduong.vn",
                sponsor_logo_url: null,
                ratio_num: 1,
                ratio_den: 1,
                match_cap_vnd: "50000000",
                starts_at: "2026-11-05T00:00:00.000Z",
                ends_at: "2099-12-31T23:59:59.000Z",
                status: "active",
                eligible_community_vnd: "20000000",
                matched_commitment_vnd: "20000000",
                remaining_cap_vnd: "30000000",
                verified_amount_vnd: null,
                eligible_at_fulfillment_vnd: null,
                fulfilled_at: null,
                settlement_booked_at: null,
              },
            ],
          }
        }
        if (arg === fulfilledId) {
          return {
            data: [
              {
                id: "m-2",
                campaign_id: fulfilledId,
                sponsor_name: "Tập đoàn Sao Mai",
                sponsor_tagline: null,
                sponsor_website_url: null,
                sponsor_logo_url: null,
                ratio_num: 1,
                ratio_den: 1,
                match_cap_vnd: "40000000",
                starts_at: "2026-10-05T00:00:00.000Z",
                ends_at: "2026-11-20T00:00:00.000Z",
                status: "fulfilled",
                eligible_community_vnd: "35000000",
                matched_commitment_vnd: "35000000",
                remaining_cap_vnd: "5000000",
                verified_amount_vnd: "35000000",
                eligible_at_fulfillment_vnd: "35000000",
                fulfilled_at: "2026-11-25T10:00:00.000Z",
                settlement_booked_at: "2026-11-24T08:00:00.000Z",
              },
            ],
          }
        }
      }
      return undefined
    }

    const { html, doc } = await renderSponsorsPage()
    const showcase = doc.querySelector("section#chien-dich-doi-ung")!
    expect(showcase.querySelector("[data-csr-showcase-empty]")).toBeNull()

    const totals = showcase.querySelector("[data-csr-showcase-totals]")!
    expect(totals).not.toBeNull()
    // Amounts only share a 3-column row from xl, so they never break mid-number (DOS/Give#1294).
    const totalsList = totals.querySelector("dl")!
    expect(totalsList.classList.contains("sm:grid-cols-2")).toBe(true)
    expect(totalsList.classList.contains("xl:grid-cols-3")).toBe(true)
    expect(totalsList.querySelectorAll("dd.text-h2.lg\\:text-figure")).toHaveLength(3)
    expect(totals.textContent).toContain("90.000.000 ₫")
    expect(totals.textContent).toContain("35.000.000 ₫")
    expect(totals.textContent).toContain("20.000.000 ₫")
    expect(totals.querySelectorAll(".tabular-nums").length).toBeGreaterThanOrEqual(3)
    expect(showcase.querySelectorAll('[data-slot="infotip-trigger"]')).toHaveLength(2)

    const cards = Array.from(showcase.querySelectorAll("[data-csr-showcase-card]"))
    expect(cards).toHaveLength(2)
    for (const card of cards) {
      expect(card.className.split(/\s+/)).toEqual(
        expect.arrayContaining(["grid", "row-span-4", "grid-rows-subgrid", "gap-y-0"])
      )
    }

    // Card 1 (active) & Card 2 (fulfilled) each link to /chien-dich/[slug] and /chien-dich/[slug]/doi-ung
    expect(cards[0].textContent).toContain("Nước sạch vùng cao Hà Giang")
    expect(cards[0].textContent).toContain("Công ty Cổ phần Ánh Dương")
    expect(cards[0].querySelector('a[href="/chien-dich/nuoc-sach-vung-cao"]')).not.toBeNull()
    expect(cards[0].querySelector('a[href="/chien-dich/nuoc-sach-vung-cao/doi-ung"]')).not.toBeNull()

    expect(cards[1].textContent).toContain("Bữa cơm cho em vùng biên")
    expect(cards[1].textContent).toContain("Tập đoàn Sao Mai")
    expect(cards[1].querySelector('a[href="/chien-dich/bua-com-cho-em"]')).not.toBeNull()
    expect(cards[1].querySelector('a[href="/chien-dich/bua-com-cho-em/doi-ung"]')).not.toBeNull()

    // Hero Executive Brief Kit reflects live public CSR showcase aggregates without extra DB queries (Give v112C, DOS/Give#1515)
    const liveBriefPreview = doc.querySelector("[data-csr-executive-brief-preview]")?.textContent ?? ""
    expect(liveBriefPreview.split("\n")).toHaveLength(6)
    expect(liveBriefPreview).toContain("2 chiến dịch đối ứng 1:1")
    expect(liveBriefPreview).toContain("1 đang mở")
    expect(liveBriefPreview).toContain("2 doanh nghiệp đồng hành")
    expect(liveBriefPreview).toContain("90.000.000 ₫")
    expect(liveBriefPreview).toContain("35.000.000 ₫")
    expect(liveBriefPreview).not.toContain("Nước sạch vùng cao Hà Giang")
    expect(liveBriefPreview).not.toContain("Công ty Cổ phần Ánh Dương")

    // Unique DOM IDs, semantic tokens only, and <= 1 primary CTA per section preserved
    const ids = Array.from(doc.querySelectorAll("[id]")).map((el) => el.id)
    expect(new Set(ids).size).toBe(ids.length)
    expect(html).not.toMatch(/\b(?:bg|text|border)-(?:white|black|gray|slate|zinc|neutral|stone|emerald|green|orange)-/)
    for (const section of Array.from(doc.querySelectorAll("section"))) {
      expect(section.querySelectorAll(".btn-primary").length).toBeLessThanOrEqual(1)
    }
    // Live CSR matches exist -> never queries extra open-give discovery list
    expect(
      state.calls.filter(
        (c) =>
          c.target === "rpc:discover_campaigns" &&
          (op(c, "args")?.[0] as { p_status?: string } | undefined)?.p_status === "live"
      )
    ).toHaveLength(0)
  })

  it("renders exhausted-cap active badge truthfully, selects open active primary in mixed rounds, and guards unreconciled fulfilled rows (DOS/Give#935)", async () => {
    const exhaustedId = "20000000-0000-4000-8000-000000000001"
    const mixedId = "20000000-0000-4000-8000-000000000002"
    const unreconciledFulfilledId = "20000000-0000-4000-8000-000000000003"

    state.handler = (call) => {
      if (call.target === "rpc:discover_campaigns") {
        return {
          data: [
            { campaign_id: exhaustedId, total_count: 3 },
            { campaign_id: mixedId, total_count: 3 },
            { campaign_id: unreconciledFulfilledId, total_count: 3 },
          ],
        }
      }
      if (call.target === "campaigns") {
        return {
          data: [
            {
              id: exhaustedId,
              slug: "kin-han-muc-doi-ung",
              type: "give",
              title: "Chiến dịch đã kín hạn mức 1:1",
              goal_amount: 100_000_000,
              starts_at: "2026-11-10T00:00:00.000Z",
              ends_at: "2999-01-01T00:00:00.000Z",
              status: "live",
              prelaunch_public: false,
              display_options: {},
              cover: null,
            },
            {
              id: mixedId,
              slug: "hai-dot-doi-ung",
              type: "give",
              title: "Chiến dịch có đợt đối ứng thứ hai đang mở",
              goal_amount: 120_000_000,
              starts_at: "2026-11-01T00:00:00.000Z",
              ends_at: "2999-01-01T00:00:00.000Z",
              status: "live",
              prelaunch_public: false,
              display_options: {},
              cover: null,
            },
            {
              id: unreconciledFulfilledId,
              slug: "cho-doi-soat-sao-ke",
              type: "give",
              title: "Chiến dịch hoàn tất chờ khớp sao kê",
              goal_amount: 60_000_000,
              starts_at: "2026-10-01T00:00:00.000Z",
              ends_at: "2026-11-30T00:00:00.000Z",
              status: "succeeded",
              prelaunch_public: false,
              display_options: {},
              cover: null,
            },
          ],
        }
      }
      if (call.target === "rpc:public_campaign_organizers") {
        return { data: [] }
      }
      if (call.target === "rpc:list_public_campaign_sponsor_matches") {
        const arg = (op(call, "args")?.[0] as { p_campaign_id?: string } | undefined)?.p_campaign_id
        if (arg === exhaustedId) {
          return {
            data: [
              {
                id: "m-exhausted-only",
                campaign_id: exhaustedId,
                sponsor_name: "Công ty Trần Hạn Mức",
                sponsor_tagline: null,
                sponsor_website_url: null,
                sponsor_logo_url: null,
                ratio_num: 1,
                ratio_den: 1,
                match_cap_vnd: "50000000",
                starts_at: "2026-11-20T00:00:00.000Z",
                ends_at: "2099-12-31T23:59:59.000Z",
                status: "active",
                eligible_community_vnd: "50000000",
                matched_commitment_vnd: "50000000",
                remaining_cap_vnd: "0",
                verified_amount_vnd: null,
                eligible_at_fulfillment_vnd: null,
                fulfilled_at: null,
                settlement_booked_at: null,
              },
            ],
          }
        }
        if (arg === mixedId) {
          return {
            data: [
              {
                id: "m-mixed-exhausted",
                campaign_id: mixedId,
                sponsor_name: "Công ty Đợt Một Hết Trần",
                sponsor_tagline: null,
                sponsor_website_url: null,
                sponsor_logo_url: null,
                ratio_num: 1,
                ratio_den: 1,
                match_cap_vnd: "40000000",
                starts_at: "2026-11-01T00:00:00.000Z",
                ends_at: "2099-12-31T23:59:59.000Z",
                status: "active",
                eligible_community_vnd: "40000000",
                matched_commitment_vnd: "40000000",
                remaining_cap_vnd: "0",
                verified_amount_vnd: null,
                eligible_at_fulfillment_vnd: null,
                fulfilled_at: null,
                settlement_booked_at: null,
              },
              {
                id: "m-mixed-open",
                campaign_id: mixedId,
                sponsor_name: "Tập đoàn Đợt Hai Đang Mở",
                sponsor_tagline: null,
                sponsor_website_url: null,
                sponsor_logo_url: null,
                ratio_num: 1,
                ratio_den: 1,
                match_cap_vnd: "30000000",
                starts_at: "2026-11-05T00:00:00.000Z",
                ends_at: "2099-12-31T23:59:59.000Z",
                status: "active",
                eligible_community_vnd: "10000000",
                matched_commitment_vnd: "10000000",
                remaining_cap_vnd: "20000000",
                verified_amount_vnd: null,
                eligible_at_fulfillment_vnd: null,
                fulfilled_at: null,
                settlement_booked_at: null,
              },
            ],
          }
        }
        if (arg === unreconciledFulfilledId) {
          return {
            data: [
              {
                id: "m-unreconciled-fulfilled",
                campaign_id: unreconciledFulfilledId,
                sponsor_name: "Quỹ Chờ Đối Soát",
                sponsor_tagline: null,
                sponsor_website_url: null,
                sponsor_logo_url: null,
                ratio_num: 1,
                ratio_den: 1,
                match_cap_vnd: "30000000",
                starts_at: "2026-10-05T00:00:00.000Z",
                ends_at: "2026-11-20T00:00:00.000Z",
                status: "fulfilled",
                eligible_community_vnd: "15000000",
                matched_commitment_vnd: "15000000",
                remaining_cap_vnd: "15000000",
                verified_amount_vnd: null,
                eligible_at_fulfillment_vnd: null,
                fulfilled_at: "2026-11-25T10:00:00.000Z",
                settlement_booked_at: null,
              },
            ],
          }
        }
      }
      return undefined
    }

    const { html, doc } = await renderSponsorsPage()
    const showcase = doc.querySelector("section#chien-dich-doi-ung")!
    const totals = showcase.querySelector("[data-csr-showcase-totals]")!
    expect(totals.textContent).toContain("1 đang mở")

    const cards = Array.from(showcase.querySelectorAll("[data-csr-showcase-card]"))
    expect(cards).toHaveLength(3)

    // Card 0: mixed campaign sorts first and selects the open active round as primaryMatch.
    expect(cards[0].textContent).toContain("Chiến dịch có đợt đối ứng thứ hai đang mở")
    expect(cards[0].textContent).toContain("Tập đoàn Đợt Hai Đang Mở")
    expect(cards[0].textContent).toContain("Đang mở đối ứng")
    expect(cards[0].textContent).toContain("Còn lại 20.000.000 ₫")

    // Card 1: exhausted active campaign renders neutral "Đã chạm trần đối ứng" instead of "Đang mở đối ứng".
    expect(cards[1].textContent).toContain("Chiến dịch đã kín hạn mức 1:1")
    expect(cards[1].textContent).toContain("Công ty Trần Hạn Mức")
    expect(cards[1].textContent).toContain("Đã chạm trần đối ứng")
    expect(cards[1].textContent).toContain("đã chạm trần đối ứng")
    expect(cards[1].textContent).not.toContain("Đang mở đối ứng")
    expect(cards[1].textContent).not.toContain("đang đối ứng")
    const exhaustedStatusBadge = Array.from(cards[1].querySelectorAll("span")).find(
      (el) => el.textContent?.trim() === "Đã chạm trần đối ứng"
    )
    expect(exhaustedStatusBadge).toBeDefined()
    expect(exhaustedStatusBadge?.className).toContain("bg-surface")
    expect(exhaustedStatusBadge?.className).toContain("text-muted")
    expect(exhaustedStatusBadge?.className).not.toContain("bg-primary-soft")

    // Card 2: malformed fulfilled row (verified_amount_vnd === null) never claims bank-verified reconciliation or drops to 0 ₫.
    expect(cards[2].textContent).toContain("Chiến dịch hoàn tất chờ khớp sao kê")
    expect(cards[2].textContent).toContain("15.000.000 ₫")
    expect(cards[2].textContent).toContain("Chờ đối soát")
    expect(cards[2].textContent).toContain("chờ đối soát")
    expect(cards[2].textContent).not.toContain("Đã đối soát")
    expect(cards[2].textContent).not.toContain("đã đối soát")
    const unreconciledBadge = Array.from(cards[2].querySelectorAll("span")).find(
      (el) => el.textContent?.trim() === "Chờ đối soát"
    )
    expect(unreconciledBadge).toBeDefined()
    expect(unreconciledBadge?.className).toContain("bg-warning-soft")
    expect(unreconciledBadge?.className).toContain("text-warning")

    expect(html).not.toMatch(/\b(?:bg|text|border)-(?:white|black|gray|slate|zinc|neutral|stone|emerald|green|orange)-/)
  })

  it("renders neutral/info non-open badges and excludes expired/not-started active rounds from activeCampaignCount on /doanh-nghiep (DOS/Give#1410)", async () => {
    const expiredId = "14101111-1111-4111-8111-111111111111"
    const futureId = "14102222-2222-4222-8222-222222222222"

    vi.useFakeTimers()
    try {
      vi.setSystemTime(new Date("2026-02-05T00:00:00.000Z"))
      state.handler = (call) => {
        if (call.target === "rpc:discover_campaigns") {
          return {
            data: [
              { campaign_id: expiredId, total_count: 2 },
              { campaign_id: futureId, total_count: 2 },
            ],
          }
        }
        if (call.target === "campaigns") {
          return {
            data: [
              {
                id: expiredId,
                slug: "dot-het-han",
                type: "give",
                title: "Chiến dịch đợt đối ứng đã hết hạn",
                goal_amount: 100_000_000,
                starts_at: "2025-12-01T00:00:00.000Z",
                ends_at: "2099-01-01T00:00:00.000Z",
                status: "live",
                prelaunch_public: false,
                display_options: {},
                cover: null,
              },
              {
                id: futureId,
                slug: "dot-sap-mo",
                type: "give",
                title: "Chiến dịch đợt đối ứng sắp mở",
                goal_amount: 100_000_000,
                starts_at: "2025-12-01T00:00:00.000Z",
                ends_at: "2099-01-01T00:00:00.000Z",
                status: "live",
                prelaunch_public: false,
                display_options: {},
                cover: null,
              },
            ],
          }
        }
        if (call.target === "rpc:public_campaign_organizers") return { data: [] }
        if (call.target === "rpc:list_public_campaign_sponsor_matches") {
          const arg = (op(call, "args")?.[0] as { p_campaign_id?: string } | undefined)?.p_campaign_id
          if (arg === expiredId) {
            return {
              data: [
                {
                  id: "m-exp-showcase",
                  campaign_id: expiredId,
                  sponsor_name: "Công ty Hết Thời Gian",
                  sponsor_tagline: null,
                  sponsor_website_url: null,
                  sponsor_logo_url: null,
                  ratio_num: 1,
                  ratio_den: 1,
                  match_cap_vnd: "50000000",
                  starts_at: "2026-01-01T00:00:00.000Z",
                  ends_at: "2026-01-31T23:59:59.000Z",
                  status: "active",
                  eligible_community_vnd: "10000000",
                  matched_commitment_vnd: "10000000",
                  remaining_cap_vnd: "40000000",
                  verified_amount_vnd: null,
                  eligible_at_fulfillment_vnd: null,
                  fulfilled_at: null,
                  settlement_booked_at: null,
                },
              ],
            }
          }
          if (arg === futureId) {
            return {
              data: [
                {
                  id: "m-fut-showcase",
                  campaign_id: futureId,
                  sponsor_name: "Công ty Sắp Mở",
                  sponsor_tagline: null,
                  sponsor_website_url: null,
                  sponsor_logo_url: null,
                  ratio_num: 1,
                  ratio_den: 1,
                  match_cap_vnd: "40000000",
                  starts_at: "2026-03-01T00:00:00.000Z",
                  ends_at: null,
                  status: "active",
                  eligible_community_vnd: "0",
                  matched_commitment_vnd: "0",
                  remaining_cap_vnd: "40000000",
                  verified_amount_vnd: null,
                  eligible_at_fulfillment_vnd: null,
                  fulfilled_at: null,
                  settlement_booked_at: null,
                },
              ],
            }
          }
        }
        return undefined
      }

      const { doc } = await renderSponsorsPage()
      const showcase = doc.querySelector("section#chien-dich-doi-ung")!
      expect(showcase.querySelector("[data-csr-showcase-totals]")?.textContent).toContain("0 đang mở")

      const cards = Array.from(showcase.querySelectorAll("[data-csr-showcase-card]"))
      expect(cards).toHaveLength(2)

      const futureCard = cards.find((c) => c.textContent?.includes("Công ty Sắp Mở"))!
      expect(futureCard.textContent).toContain("Sắp mở đối ứng")
      expect(futureCard.textContent).not.toContain("Đang mở đối ứng")
      expect(futureCard.textContent).not.toContain("Còn lại")

      const expiredCard = cards.find((c) => c.textContent?.includes("Công ty Hết Thời Gian"))!
      expect(expiredCard.textContent).toContain("Đã hết thời gian đối ứng")
      expect(expiredCard.textContent).not.toContain("Đang mở đối ứng")
      expect(expiredCard.textContent).not.toContain("Còn lại")
    } finally {
      vi.useRealTimers()
    }
  })

  it("degrades cleanly to an honest unavailable state on DB error without fabricating numbers (DOS/Give#901)", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {})
    state.handler = (call) => {
      if (call.target === "rpc:discover_campaigns") {
        return { error: { code: "57014", message: "timeout" } }
      }
      return undefined
    }
    try {
      const { doc } = await renderSponsorsPage()
      const showcase = doc.querySelector("section#chien-dich-doi-ung")!
      expect(showcase.querySelector("[data-csr-showcase-totals]")).toBeNull()
      expect(showcase.querySelector("[data-csr-showcase-empty]")?.textContent).toContain(
        "Tạm thời chưa tải được danh sách đợt đối ứng công khai"
      )
      expect(showcase.querySelector('a[href="#mo-phong-doi-ung"]')).not.toBeNull()
      expect(showcase.querySelector('a[href="#dang-ky"]')).not.toBeNull()
      const dbErrorBrief = doc.querySelector("[data-csr-executive-brief-preview]")?.textContent ?? ""
      expect(dbErrorBrief.split("\n")).toHaveLength(6)
      expect(dbErrorBrief).toContain("5–7 ngày làm việc")
      expect(dbErrorBrief).not.toContain("Sổ cái CSR công khai:")
    } finally {
      errorSpy.mockRestore()
    }
  })

  it("showcases up to 3 live open give campaigns with 1-click zero-PII pilot & A4 proposal CTAs when 0 live CSR matches exist (DOS/Give#1053)", async () => {
    const id1 = "30000000-0000-4000-8000-000000000001"
    const id2 = "30000000-0000-4000-8000-000000000002"
    const id3 = "30000000-0000-4000-8000-000000000003"
    const backId = "30000000-0000-4000-8000-000000000004"
    const stoppedId = "30000000-0000-4000-8000-000000000005"
    const expiredId = "30000000-0000-4000-8000-000000000006"

    state.handler = (call) => {
      if (call.target === "rpc:discover_campaigns") {
        const args = op(call, "args")?.[0] as { p_status?: string; p_type?: string; p_limit?: number } | undefined
        if (args?.p_status === "all") {
          return { data: [] }
        }
        if (args?.p_status === "live" && args?.p_type === "give") {
          return {
            data: [
              { campaign_id: stoppedId, total_count: 6 },
              { campaign_id: expiredId, total_count: 6 },
              { campaign_id: id1, total_count: 6 },
              { campaign_id: id2, total_count: 6 },
              { campaign_id: id3, total_count: 6 },
              { campaign_id: backId, total_count: 6 },
            ],
          }
        }
      }
      if (call.target === "campaigns") {
        return {
          data: [
            {
              id: stoppedId,
              slug: "chien-dich-tam-dung-nhan-tien",
              type: "give",
              title: "Chiến dịch đã tạm dừng nhận tiền",
              goal_amount: 100_000_000,
              starts_at: "2026-11-01T00:00:00.000Z",
              ends_at: "2999-01-01T00:00:00.000Z",
              status: "live",
              prelaunch_public: false,
              display_options: { progress_bar: true, backers_count: true, time_remaining: true },
              cover: null,
            },
            {
              id: expiredId,
              slug: "chien-dich-het-han",
              type: "give",
              title: "Chiến dịch đã quá hạn kết thúc",
              goal_amount: 100_000_000,
              starts_at: "2020-01-01T00:00:00.000Z",
              ends_at: "2020-12-31T00:00:00.000Z",
              status: "live",
              prelaunch_public: false,
              display_options: { progress_bar: true, backers_count: true, time_remaining: true },
              cover: null,
            },
            {
              id: id1,
              slug: "hoc-bong-vung-cao",
              type: "give",
              title: "Học bổng vùng cao Tây Bắc",
              goal_amount: 120_000_000,
              starts_at: "2026-11-01T00:00:00.000Z",
              ends_at: "2999-01-01T00:00:00.000Z",
              status: "live",
              prelaunch_public: false,
              display_options: { progress_bar: true, backers_count: true, time_remaining: true },
              cover: null,
            },
            {
              id: id2,
              slug: "nuoc-sach-cho-em",
              type: "give",
              title: "Nước sạch cho điểm trường 0901234567",
              goal_amount: 80_000_000,
              starts_at: "2026-11-01T00:00:00.000Z",
              ends_at: null,
              status: "live",
              prelaunch_public: false,
              display_options: { progress_bar: true, backers_count: true, time_remaining: true },
              cover: null,
            },
            {
              id: id3,
              slug: "bua-an-ban-tru",
              type: "give",
              title: "Bữa ăn bán trú cho em",
              goal_amount: 50_000_000,
              starts_at: "2026-11-01T00:00:00.000Z",
              ends_at: "2999-01-01T00:00:00.000Z",
              status: "live",
              prelaunch_public: false,
              display_options: { progress_bar: true, backers_count: true, time_remaining: true },
              cover: null,
            },
            {
              id: backId,
              slug: "du-an-sach-anh",
              type: "back",
              title: "Dự án sách ảnh sáng tạo",
              goal_amount: 90_000_000,
              starts_at: "2026-11-01T00:00:00.000Z",
              ends_at: "2999-01-01T00:00:00.000Z",
              status: "live",
              prelaunch_public: false,
              display_options: { progress_bar: true, backers_count: true, time_remaining: true },
              cover: null,
            },
          ],
        }
      }
      if (call.target === "public_campaigns") {
        return {
          data: [
            {
              id: stoppedId,
              payments_stopped_at: "2026-12-01T00:00:00.000Z",
            },
          ],
        }
      }
      if (call.target === "rpc:public_campaign_organizers") {
        return {
          data: [
            {
              campaign_id: id1,
              display_name: "Quỹ Khuyến Học Miền Núi",
              kind: "organization",
              verification_status: "verified",
            },
            {
              campaign_id: id2,
              display_name: "Nhóm Nước Sạch",
              kind: "individual",
              verification_status: "unverified",
            },
          ],
        }
      }
      return undefined
    }

    const { html, doc } = await renderSponsorsPage()
    const showcase = doc.querySelector("section#chien-dich-doi-ung")!
    expect(showcase.querySelector("[data-csr-showcase-empty]")).toBeNull()
    expect(showcase.querySelector("[data-csr-showcase-totals]")).toBeNull()

    const cards = Array.from(showcase.querySelectorAll("[data-csr-open-campaign-card]"))
    expect(cards).toHaveLength(3)
    expect(showcase.textContent).not.toContain("Dự án sách ảnh sáng tạo")
    expect(showcase.textContent).not.toContain("Chiến dịch đã tạm dừng nhận tiền")
    expect(showcase.textContent).not.toContain("Chiến dịch đã quá hạn kết thúc")

    // Card 0: zero-PII pilot & A4 proposal URLs with 50% cap (60M), goal (120M), ratio 1:1, clamped days (90)
    const pilot0 = cards[0].querySelector<HTMLAnchorElement>("[data-csr-open-pilot-cta]")!
    const proposal0 = cards[0].querySelector<HTMLAnchorElement>("[data-csr-open-proposal-cta]")!
    expect(pilot0.textContent?.trim()).toBe("Đăng ký đối ứng cho chiến dịch này")
    expect(proposal0.textContent?.trim()).toContain("Tạo đề xuất A4")
    expect(pilot0.getAttribute("href")?.startsWith("/doanh-nghiep?")).toBe(true)
    expect(pilot0.getAttribute("href")?.endsWith("#dang-ky")).toBe(true)
    expect(proposal0.getAttribute("href")?.startsWith("/de-xuat-csr?")).toBe(true)

    const pilot0Params = new URLSearchParams(pilot0.getAttribute("href")!.split("?")[1].split("#")[0])
    expect(pilot0Params.get("cap")).toBe("60000000")
    expect(pilot0Params.get("goal")).toBe("120000000")
    expect(pilot0Params.get("ratio")).toBe("1:1")
    expect(pilot0Params.get("title")).toBe("Học bổng vùng cao Tây Bắc")
    expect(pilot0Params.get("days")).toBe("90")
    expect(pilot0.getAttribute("href")).not.toContain("Quỹ Khuyến Học Miền Núi")

    // Card 1: title containing phone number is scrubbed/dropped from URLs by csr-funnel.ts
    const proposal1 = cards[1].querySelector<HTMLAnchorElement>("[data-csr-open-proposal-cta]")!
    const proposal1Params = new URLSearchParams(proposal1.getAttribute("href")!.split("?")[1])
    expect(proposal1Params.has("title")).toBe(false)
    expect(proposal1Params.get("cap")).toBe("40000000")
    expect(proposal1Params.get("goal")).toBe("80000000")
    expect(proposal1.getAttribute("href")).not.toContain("0901234567")

    // Distinct accessible names across all 3 cards + DESIGN.md invariants
    const pilotLabels = cards.map((card) => card.querySelector("[data-csr-open-pilot-cta]")?.getAttribute("aria-label"))
    expect(new Set(pilotLabels).size).toBe(3)
    const ids = Array.from(doc.querySelectorAll("[id]")).map((el) => el.id)
    expect(new Set(ids).size).toBe(ids.length)
    const headingLevels = Array.from(doc.querySelectorAll("h1, h2, h3, h4, h5, h6")).map((el) =>
      Number(el.tagName.slice(1))
    )
    for (let i = 1; i < headingLevels.length; i += 1) {
      expect(headingLevels[i] - headingLevels[i - 1]).toBeLessThanOrEqual(1)
    }
    for (const section of Array.from(doc.querySelectorAll("section"))) {
      expect(section.querySelectorAll(".btn-primary").length).toBeLessThanOrEqual(1)
    }
    expect(doc.querySelector(".card .card")).toBeNull()
    expect(html).not.toMatch(/\b(?:bg|text|border)-(?:white|black|gray|slate|zinc|neutral|stone|emerald|green|orange)-/)
  })

  it("fails open to the existing honest empty state if the fallback open give campaign query errors (DOS/Give#1053)", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {})
    state.handler = (call) => {
      if (call.target === "rpc:discover_campaigns") {
        const args = op(call, "args")?.[0] as { p_status?: string } | undefined
        if (args?.p_status === "all") return { data: [] }
        if (args?.p_status === "live") return { error: { code: "57014", message: "timeout" } }
      }
      return undefined
    }

    try {
      const { doc } = await renderSponsorsPage()
      const showcase = doc.querySelector("section#chien-dich-doi-ung")!
      expect(showcase.querySelector("[data-csr-open-campaigns-grid]")).toBeNull()
      expect(showcase.querySelector("[data-csr-showcase-empty]")?.textContent).toContain(
        "Chưa có chiến dịch đối ứng 1:1 công khai nào đang mở"
      )
      expect(errorSpy).toHaveBeenCalledWith("doanh-nghiep: open give campaigns lookup failed", { code: "57014" })
    } finally {
      errorSpy.mockRestore()
    }
  })

  it("fails closed on a transient money totals error and never caches unfiltered open give campaigns (DOS/Give#1061)", async () => {
    const liveId = "30000000-0000-4000-8000-000000000011"
    const stoppedId = "30000000-0000-4000-8000-000000000012"
    const campaignRow = (id: string, slug: string, title: string) => ({
      id,
      slug,
      type: "give",
      title,
      goal_amount: 100_000_000,
      starts_at: "2026-11-01T00:00:00.000Z",
      ends_at: "2999-01-01T00:00:00.000Z",
      status: "live",
      prelaunch_public: false,
      display_options: { progress_bar: true, backers_count: true, time_remaining: true },
      cover: null,
    })
    let totalsFail = true
    state.cacheMode = "memo"
    state.handler = (call) => {
      if (call.target === "rpc:discover_campaigns") {
        const args = op(call, "args")?.[0] as { p_status?: string } | undefined
        if (args?.p_status === "all") return { data: [] }
        if (args?.p_status === "live") {
          return {
            data: [
              { campaign_id: stoppedId, total_count: 2 },
              { campaign_id: liveId, total_count: 2 },
            ],
          }
        }
      }
      if (call.target === "campaigns") {
        return {
          data: [
            campaignRow(stoppedId, "chien-dich-tam-dung", "Chiến dịch đã tạm dừng nhận tiền"),
            campaignRow(liveId, "nuoc-sach-ban-mong", "Nước sạch bản Mông"),
          ],
        }
      }
      if (call.target === "public_campaigns") {
        if (totalsFail) return { error: { code: "57014", message: "timeout" } }
        return { data: [{ id: stoppedId, payments_stopped_at: "2026-12-01T00:00:00.000Z" }] }
      }
      return undefined
    }

    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {})
    try {
      const { doc } = await renderSponsorsPage()
      const showcase = doc.querySelector("section#chien-dich-doi-ung")!
      expect(showcase.querySelector("[data-csr-open-campaigns-grid]")).toBeNull()
      expect(showcase.textContent).not.toContain("Chiến dịch đã tạm dừng nhận tiền")
      expect(showcase.querySelector("[data-csr-showcase-empty]")).not.toBeNull()
      expect(errorSpy).toHaveBeenCalledWith("doanh-nghiep: open give campaigns lookup failed", { code: "57014" })
      expect(state.cacheStore.has(JSON.stringify(["give-public-open-give-csr-v1"]))).toBe(false)
    } finally {
      errorSpy.mockRestore()
    }

    // Once totals recover, the next render filters stopped campaigns: no poisoned entry was cached.
    totalsFail = false
    const { doc } = await renderSponsorsPage()
    const cards = Array.from(doc.querySelectorAll("section#chien-dich-doi-ung [data-csr-open-campaign-card]"))
    expect(cards).toHaveLength(1)
    expect(cards[0].textContent).toContain("Nước sạch bản Mông")
    expect(doc.body.textContent).not.toContain("Chiến dịch đã tạm dừng nhận tiền")
    const cached = state.cacheStore.get(JSON.stringify(["give-public-open-give-csr-v1"])) as { id: string }[]
    expect(cached.map((campaign) => campaign.id)).toEqual([liveId])
  })

  it("prefills PilotInquiryFormClient in-place on click without wiping typed contact inputs and works on repeated clicks (DOS/Give#1053)", () => {
    globalThis.IS_REACT_ACT_ENVIRONMENT = true
    const container = document.createElement("div")
    document.body.append(container)
    const root: Root = createRoot(container)
    const replaceStateSpy = vi.spyOn(window.history, "replaceState").mockImplementation(() => {})

    try {
      act(() => {
        root.render(
          createElement(
            Fragment,
            null,
            createElement(
              CsrPilotPrefillLink,
              {
                href: "/doanh-nghiep?cap=60000000&goal=120000000&ratio=1%3A1&title=H%E1%BB%8Dc+b%E1%BB%95ng+T%C3%A2y+B%E1%BA%AFc&days=45#dang-ky",
                scenario: {
                  cap: "60000000",
                  goal: "120000000",
                  ratio: "1:1",
                  title: "Học bổng Tây Bắc",
                  days: 45,
                },
                ariaLabel: "Đăng ký đối ứng cho chiến dịch này: Học bổng Tây Bắc",
              },
              "Đăng ký đối ứng cho chiến dịch này"
            ),
            createElement(
              "section",
              { id: "dang-ky" },
              createElement(PilotInquiryFormClient, {
                track: "sponsor",
                id: "test-sponsor-form",
                action: vi.fn(async () => ({ ok: true, message: "ok", submittedAt: Date.now() })),
                initialSearch: "",
              })
            )
          )
        )
      })

      const contactInput = container.querySelector<HTMLInputElement>('input[name="contactName"]')!
      const scaleSelect = container.querySelector<HTMLSelectElement>('select[name="scale"]')!
      const notesArea = container.querySelector<HTMLTextAreaElement>('textarea[name="notes"]')!
      const ctaLink = container.querySelector<HTMLAnchorElement>("[data-csr-open-pilot-cta]")!

      // Simulate user typing contact info before clicking the campaign card CTA
      act(() => {
        const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set
        setter?.call(contactInput, "Nguyễn Minh An")
        contactInput.dispatchEvent(new Event("input", { bubbles: true }))
      })
      expect(contactInput.value).toBe("Nguyễn Minh An")

      // First click prefills scale + notes in-place while preserving typed contact info
      act(() => {
        ctaLink.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, button: 0 }))
      })
      expect(replaceStateSpy).toHaveBeenCalledTimes(1)
      expect(contactInput.value).toBe("Nguyễn Minh An")
      expect(scaleSelect.value).toBe("50m_200m")
      expect(notesArea.value).toContain("Học bổng Tây Bắc")
      expect(notesArea.value).toContain("60.000.000 ₫")

      // Clear notes and click the exact same card CTA again -> re-prefills cleanly!
      act(() => {
        const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set
        setter?.call(notesArea, "")
        notesArea.dispatchEvent(new Event("input", { bubbles: true }))
      })
      expect(notesArea.value).toBe("")

      act(() => {
        ctaLink.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, button: 0 }))
      })
      expect(notesArea.value).toContain("Học bổng Tây Bắc")
      expect(contactInput.value).toBe("Nguyễn Minh An")
    } finally {
      act(() => root.unmount())
      container.remove()
      replaceStateSpy.mockRestore()
    }
  })

  it("emits static route-scoped A4 portrait print CSS, hides CTA bars/calculator/inquiry form chrome, and keeps CSR facts & FAQs intact (Give v98D, DOS/Give#1337)", async () => {
    const activeId = "40000000-0000-4000-8000-000000000001"
    state.handler = (call) => {
      if (call.target === "rpc:discover_campaigns") return { data: [{ campaign_id: activeId, total_count: 1 }] }
      if (call.target === "campaigns") {
        return {
          data: [
            {
              id: activeId,
              slug: "nuoc-sach-in-a4",
              type: "give",
              title: "Nước sạch vùng cao A4",
              goal_amount: 100_000_000,
              starts_at: "2026-11-01T00:00:00.000Z",
              ends_at: "2999-01-01T00:00:00.000Z",
              status: "live",
              prelaunch_public: false,
              display_options: {},
              cover: null,
            },
          ],
        }
      }
      if (call.target === "rpc:public_campaign_organizers") return { data: [] }
      if (call.target === "rpc:list_public_campaign_sponsor_matches") {
        return {
          data: [
            {
              id: "m-print-1",
              campaign_id: activeId,
              sponsor_name: "Công ty Cổ phần Minh Bạch",
              sponsor_tagline: "Đồng hành nước sạch",
              sponsor_website_url: null,
              sponsor_logo_url: null,
              ratio_num: 1,
              ratio_den: 1,
              match_cap_vnd: "50000000",
              starts_at: "2026-11-05T00:00:00.000Z",
              ends_at: "2099-12-31T23:59:59.000Z",
              status: "active",
              eligible_community_vnd: "20000000",
              matched_commitment_vnd: "20000000",
              remaining_cap_vnd: "30000000",
              verified_amount_vnd: null,
              eligible_at_fulfillment_vnd: null,
              fulfilled_at: null,
              settlement_booked_at: null,
            },
          ],
        }
      }
      return undefined
    }

    const { html, doc } = await renderSponsorsPage()

    const root = doc.querySelector("[data-sponsors-page-root]")
    expect(root).not.toBeNull()
    const styleEl = root?.querySelector("style[data-sponsors-page-print-css]")
    expect(styleEl).not.toBeNull()
    const css = styleEl?.textContent ?? ""

    expect(css).toContain("@page { size: A4 portrait; margin: 14mm 12mm 16mm 12mm; }")
    expect(css).toContain("@media print {")
    expect(css).toContain("[data-sponsors-page-root]")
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
    expect(css).toContain('[data-sponsors-page-root] [data-slot="accordion"]')
    expect(css).toContain("grid-row: auto !important;")
    expect(css).toContain("overflow: visible !important;")
    expect(css).toContain("[data-sponsors-page-root] [data-sponsor-csr-simulator]")

    // Interactive hero CTAs, executive brief strip, calculator section, governance links, card footers, and inquiry form carry print:hidden
    expect(doc.querySelector("[data-sponsors-hero-actions]")?.getAttribute("class")).toContain("print:hidden")
    expect(doc.querySelector("[data-csr-executive-brief]")?.getAttribute("class")).toContain("print:hidden")
    expect(doc.querySelector("[data-sponsors-calculator-section]")?.getAttribute("class")).toContain("print:hidden")
    expect(doc.querySelector("[data-sponsors-governance-links]")?.getAttribute("class")).toContain("print:hidden")
    expect(doc.querySelector("section#dang-ky")?.getAttribute("class")).toContain("print:hidden")
    const cardFooter = doc.querySelector("[data-csr-showcase-card] footer")
    expect(cardFooter?.getAttribute("class")).toContain("print:hidden")

    // Core CSR showcase facts, 3-step flow, governance guarantees, and FAQs remain intact in print
    expect(doc.querySelector("section#chien-dich-doi-ung")?.getAttribute("class") ?? "").not.toContain("print:hidden")
    expect(doc.querySelector("section#quy-trinh")?.getAttribute("class") ?? "").not.toContain("print:hidden")
    expect(doc.querySelector("section#quan-tri")?.getAttribute("class") ?? "").not.toContain("print:hidden")
    expect(doc.querySelector("section#hoi-dap-tai-tro")?.getAttribute("class") ?? "").not.toContain("print:hidden")
    expect(doc.querySelector("[data-csr-showcase-totals]")?.textContent).toContain("50.000.000 ₫")
    expect(html).not.toMatch(/\b(?:bg|text|border)-(?:white|black|gray|slate|zinc|neutral|stone|emerald|green|orange)-/)

    // Empty showcase branch also emits static A4 CSS and hides empty-state jump links in print
    state.handler = (call) => {
      if (call.target === "rpc:discover_campaigns") return { data: [] }
      return undefined
    }
    const emptyRender = await renderSponsorsPage()
    expect(emptyRender.doc.querySelector("[data-csr-empty-links]")?.getAttribute("class")).toContain("print:hidden")
    expect(emptyRender.doc.querySelector("style[data-sponsors-page-print-css]")?.textContent ?? "").toContain(
      "@page { size: A4 portrait; margin: 14mm 12mm 16mm 12mm; }"
    )

    // Open give campaigns fallback branch hides prefill button wrapper, card footers, and explore links in print
    const openId = "40000000-0000-4000-8000-000000000002"
    state.handler = (call) => {
      if (call.target === "rpc:discover_campaigns") {
        const args = op(call, "args")?.[0] as { p_status?: string } | undefined
        if (args?.p_status === "all") return { data: [] }
        if (args?.p_status === "live") return { data: [{ campaign_id: openId, total_count: 1 }] }
      }
      if (call.target === "campaigns") {
        return {
          data: [
            {
              id: openId,
              slug: "hoc-bong-in-a4",
              type: "give",
              title: "Học bổng vùng cao A4",
              goal_amount: 80_000_000,
              starts_at: "2026-11-01T00:00:00.000Z",
              ends_at: "2999-01-01T00:00:00.000Z",
              status: "live",
              prelaunch_public: false,
              display_options: {},
              cover: null,
            },
          ],
        }
      }
      if (call.target === "public_campaigns") return { data: [] }
      if (call.target === "rpc:public_campaign_organizers") return { data: [] }
      return undefined
    }
    const openRender = await renderSponsorsPage()
    expect(openRender.doc.querySelector("[data-csr-open-campaign-card] footer")?.getAttribute("class")).toContain(
      "print:hidden"
    )
    expect(openRender.doc.querySelector("[data-csr-open-pilot-cta]")?.parentElement?.getAttribute("class")).toContain(
      "print:hidden"
    )
    expect(openRender.doc.querySelector("[data-csr-open-campaigns-links]")?.getAttribute("class")).toContain(
      "print:hidden"
    )
  })

  it("hides remaining cap and avoids 'Đã chạm trần đối ứng' when RPC returns null/unknown remaining_cap_vnd (DOS/Give#1424)", async () => {
    const unknownCapId = "40000000-0000-4000-8000-000000000099"
    state.handler = (call) => {
      if (call.target === "rpc:discover_campaigns") return { data: [{ campaign_id: unknownCapId, total_count: 1 }] }
      if (call.target === "campaigns") {
        return {
          data: [
            {
              id: unknownCapId,
              slug: "nuoc-sach-chua-ro-tran",
              type: "give",
              title: "Nước sạch chưa rõ hạn mức còn lại",
              goal_amount: 100_000_000,
              starts_at: "2026-01-01T00:00:00.000Z",
              ends_at: "2999-01-01T00:00:00.000Z",
              status: "live",
              prelaunch_public: false,
              display_options: {},
              cover: null,
            },
          ],
        }
      }
      if (call.target === "rpc:public_campaign_organizers") return { data: [] }
      if (call.target === "rpc:list_public_campaign_sponsor_matches") {
        return {
          data: [
            {
              id: "m-unknown-cap-1",
              campaign_id: unknownCapId,
              sponsor_name: "Quỹ Đối Ứng Minh Bạch",
              sponsor_tagline: "Đồng hành vùng cao",
              sponsor_website_url: null,
              sponsor_logo_url: null,
              ratio_num: 1,
              ratio_den: 1,
              match_cap_vnd: "50000000",
              starts_at: "2026-01-01T00:00:00.000Z",
              ends_at: "2099-12-31T23:59:59.000Z",
              status: "active",
              eligible_community_vnd: "15000000",
              matched_commitment_vnd: "15000000",
              remaining_cap_vnd: null,
              verified_amount_vnd: null,
              eligible_at_fulfillment_vnd: null,
              fulfilled_at: null,
              settlement_booked_at: null,
            },
          ],
        }
      }
      return undefined
    }

    const { doc } = await renderSponsorsPage()
    const card = doc.querySelector("[data-csr-showcase-card]")
    expect(card).not.toBeNull()
    const text = (card?.textContent ?? "").replace(/\u00a0/g, " ")
    expect(text).toContain("Đang mở đối ứng")
    expect(text).toContain("Hạn mức 50.000.000 ₫")
    expect(text).not.toContain("Đã chạm trần đối ứng")
    expect(text).not.toContain("đã chạm trần đối ứng")
    expect(text).not.toContain("Còn lại 0 ₫")
    expect(text).not.toContain("Còn lại")
  })

  it("passes matchedCampaignCount: 0 stats (not null) to CsrExecutiveBriefCard when showcase succeeds with zero campaigns (DOS/Give#1578)", async () => {
    const csrBriefMod = await import("@/lib/csr-executive-brief")
    const spy = vi.spyOn(csrBriefMod, "buildCsrExecutiveBrief")
    state.handler = (call) => {
      if (call.target === "rpc:discover_campaigns") return { data: [] }
      return undefined
    }
    try {
      await renderSponsorsPage()
      expect(spy).toHaveBeenCalledWith(
        expect.objectContaining({
          stats: expect.objectContaining({
            matchedCampaignCount: 0,
            activeCampaignCount: 0,
            distinctSponsorCount: 0,
            totalMatchCapVnd: 0n,
            totalVerifiedMatchedVnd: 0n,
            isTruncated: false,
          }),
        })
      )
    } finally {
      spy.mockRestore()
    }
  })
})
