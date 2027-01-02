// @vitest-environment happy-dom
import { readFileSync } from "node:fs"
import { resolve } from "node:path"

import { act, createElement } from "react"
import { createRoot, type Root } from "react-dom/client"
import { renderToStaticMarkup } from "react-dom/server"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: { href: string; children: unknown }) =>
    createElement("a", { href, ...rest }, children as never),
}))

import { getCampaignStarterTemplate, parseStarterTemplateParam } from "@/lib/campaign-starter-templates"
import {
  buildVerticalCalculatorHref,
  buildVerticalDraftHref,
  FOUNDING_CREATOR_VERTICALS,
} from "@/lib/founding-creator-verticals"
import { installRadixDomPolyfills } from "@/test-utils/radix-dom"

import { mergeLaunchDraftSnapshot, parseLaunchDraftSearchParams } from "../tao-chien-dich/launch-draft"
import FoundingCreatorsErrorPage from "./error"
import { FoundingCreatorPlaybookSwitcher } from "./FoundingCreatorPlaybookSwitcher"
import FoundingCreatorsLoading from "./loading"
import FoundingCreatorsPage, { metadata } from "./page"

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined
}

const RAW_TAILWIND_PALETTE_REGEX =
  /\b(?:bg|text|border(?:-[trblxyse])?|ring|outline|divide|fill|stroke|from|via|to|decoration|accent|caret|shadow|placeholder)-(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-\d{2,3}\b/

const BANNED_JARGON_REGEX = /\b(?:NAPAS|BIN|DOSafe|Tingee|DOS\s*Claw|AER|supabase|vercel|postgres)\b/i

function renderPage() {
  const html = renderToStaticMarkup(createElement(FoundingCreatorsPage)).replace(/\u00a0/g, " ")
  const doc = new DOMParser().parseFromString(html, "text/html")
  return { html, doc }
}

beforeEach(() => {
  vi.stubEnv("NEXT_PUBLIC_SITE_URL", "")
})

afterEach(() => {
  vi.unstubAllEnvs()
})

describe("FoundingCreatorsPage (/nha-sang-tao, Give v140D, DOS/Give#1827)", () => {
  it("exports static Vietnamese canonical and OpenGraph/Twitter metadata", () => {
    expect(metadata.title).toBe("Chương trình Nhà sáng tạo tiên phong (Founding Creators)")
    expect(metadata.description).toContain("5-10 nhà sáng tạo Việt Nam")
    expect(metadata.description).toContain("0%")
    expect(metadata.description).toContain("VietQR")
    expect(metadata.description).not.toContain("\u2014")
    expect(metadata.description).not.toMatch(BANNED_JARGON_REGEX)
    expect(metadata.alternates?.canonical).toBe("/nha-sang-tao")
    expect(metadata.openGraph).toMatchObject({
      type: "website",
      siteName: "Give",
      locale: "vi_VN",
      url: "/nha-sang-tao",
      images: [{ url: "/opengraph-image", width: 1200, height: 630 }],
    })
    expect(metadata.twitter).toMatchObject({
      card: "summary_large_image",
      description: metadata.description,
      images: ["/opengraph-image"],
    })
  })

  it("renders single H1, hero CTAs, 3 target creator groups, honest comparison table, 5-10 free launch-prep package, CSR separation, and FAQ", () => {
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://give.vn")
    const { html, doc } = renderPage()

    // Zero U+2014 em-dashes, zero raw Tailwind palette classes, zero vendor jargon
    expect(html).not.toContain("\u2014")
    expect(html).not.toMatch(RAW_TAILWIND_PALETTE_REGEX)
    expect(doc.body.textContent ?? "").not.toMatch(BANNED_JARGON_REGEX)
    expect(html).not.toContain("rounded-full")

    // Zero nested bordered cards
    expect(doc.querySelectorAll(".card .card")).toHaveLength(0)

    // Single H1 & sequential heading hierarchy
    const h1s = doc.querySelectorAll("h1")
    expect(h1s).toHaveLength(1)
    expect(h1s[0].textContent).toContain("0% phí nền tảng")
    const headingLevels = Array.from(doc.querySelectorAll("h1, h2, h3, h4, h5, h6")).map((el) =>
      Number(el.tagName.slice(1))
    )
    expect(headingLevels[0]).toBe(1)
    for (let i = 1; i < headingLevels.length; i += 1) {
      expect(headingLevels[i] - headingLevels[i - 1]).toBeLessThanOrEqual(1)
    }

    // Strictly <= 1 .btn-primary per <section>
    for (const section of doc.querySelectorAll("section")) {
      expect(section.querySelectorAll(".btn-primary").length).toBeLessThanOrEqual(1)
    }

    // Hero section: strictly 1 primary CTA + required secondary links with min-h-11
    const hero = doc.querySelector("section")!
    expect(hero.querySelectorAll(".btn-primary")).toHaveLength(1)
    expect(hero.querySelector('.btn-primary[href="/tao-chien-dich?kind=creative"]')).not.toBeNull()
    expect(hero.querySelector('a[href="/du-toan-goi-von"]')?.className).toContain("min-h-11")
    expect(hero.querySelector('a[href="/lien-he"]')?.className).toContain("min-h-11")

    // Section 1: Interactive 3-Vertical Starter Playbook Switcher (Give v142D, DOS/Give#1851)
    const switcher = doc.querySelector("[data-founding-playbook-switcher]")
    expect(switcher).not.toBeNull()
    const tabs = Array.from(switcher!.querySelectorAll('[role="tab"]'))
    expect(tabs).toHaveLength(3)
    expect(tabs.map((tab) => tab.textContent?.trim())).toEqual([
      "Indie Game & Board Game",
      "Sách, Truyện tranh & Xuất bản độc lập",
      "Nghệ thuật & Sản phẩm sáng tạo giới hạn",
    ])
    expect(tabs[0].getAttribute("aria-selected")).toBe("true")
    expect(tabs[1].getAttribute("aria-selected")).toBe("false")
    expect(tabs[2].getAttribute("aria-selected")).toBe("false")

    const initialPanel = switcher!.querySelector('[data-vertical-panel="indie-game"]')
    expect(initialPanel).not.toBeNull()
    expect(initialPanel!.getAttribute("data-state")).toBe("active")
    expect(initialPanel!.querySelectorAll("[data-vertical-examples] li")).toHaveLength(3)
    expect(initialPanel!.querySelectorAll("[data-vertical-tier]")).toHaveLength(3)
    expect(initialPanel!.querySelectorAll("[data-vertical-week]")).toHaveLength(4)
    // All 3 verticals stay present in SSR HTML via forceMount (inactive panels hidden)
    expect(switcher!.querySelectorAll("[data-vertical-panel]")).toHaveLength(3)
    expect(switcher!.querySelector('[data-vertical-panel="sach-truyen"]')?.getAttribute("data-state")).toBe("inactive")
    expect(switcher!.querySelector('[data-vertical-panel="san-pham-sang-tao"]')?.getAttribute("data-state")).toBe(
      "inactive"
    )
    expect(switcher!.querySelector('[data-vertical-draft-link="indie-game"]')?.getAttribute("href")).toBe(
      "/tao-chien-dich?kind=creative&template=vn_indie_game_saas"
    )
    expect(switcher!.querySelector('[data-vertical-calculator-link="indie-game"]')?.getAttribute("href")).toBe(
      "/du-toan-goi-von?vertical=indie-game"
    )

    // Ensure every vertical's deep link prefills the matching creative template cleanly on /tao-chien-dich
    for (const vertical of FOUNDING_CREATOR_VERTICALS) {
      const href = buildVerticalDraftHref(vertical.slug)
      const url = new URL(href, "https://give.vn")
      expect(url.searchParams.get("kind")).toBe("creative")
      const templateParam = url.searchParams.get("template") ?? undefined
      const initialTemplateId = parseStarterTemplateParam(templateParam)
      expect(initialTemplateId).toBe(vertical.calculatorDefaults.targetTemplate)
      const expectedStarter = getCampaignStarterTemplate(initialTemplateId!)
      expect(expectedStarter?.type).toBe("back")
      const initialDraft = parseLaunchDraftSearchParams(Object.fromEntries(url.searchParams.entries()))
      const merged = mergeLaunchDraftSnapshot(initialDraft, "", url.search, initialTemplateId)
      expect(merged.kind).toBe("creative")
      expect(merged.starterTemplateId).toBe(initialTemplateId)
      expect(merged.title).toBe(expectedStarter?.title)
      expect(buildVerticalCalculatorHref(vertical.slug)).toBe(`/du-toan-goi-von?vertical=${vertical.slug}`)
    }

    // Honest 3-way Cohort 1 comparison table (Give Back 0% vs International vs Manual Pre-order)
    const comparisonTable = doc.querySelector("[data-founding-comparison] table")
    expect(comparisonTable).not.toBeNull()
    expect(comparisonTable!.getAttribute("data-sticky-header")).toBeNull()
    expect(comparisonTable!.className).not.toContain("border-separate")
    const wrapper = comparisonTable!.closest('[data-slot="table-container"]')
    expect(wrapper?.getAttribute("role")).toBe("region")
    expect(wrapper?.getAttribute("tabindex")).toBe("0")
    expect(wrapper?.getAttribute("aria-labelledby")).toBe("khac-biet-caption")
    expect(comparisonTable!.querySelector("#khac-biet-caption")?.className).toContain("sr-only")

    const headerTexts = Array.from(comparisonTable!.querySelectorAll("thead th")).map((th) => th.textContent?.trim())
    expect(headerTexts).toEqual(["Tiêu chí", "Give Back (0% phí)", "Gọi vốn quốc tế", "Tự gom đơn thủ công"])

    const tableText = comparisonTable!.textContent ?? ""
    expect(tableText).toContain("0% phí nền tảng")
    expect(tableText).toContain("VietQR")
    expect(tableText).toContain("Kickstarter")
    expect(tableText).toContain("25 quốc gia")
    expect(tableText).toContain("100% mục tiêu")
    expect(tableText).toContain("0 đồng phí nền tảng")
    expect(tableText).not.toMatch(/\b(?:5%|8%|10%|3-5%|8-10%)\b/)

    const comparisonNote = doc.querySelector("[data-founding-comparison-note]")
    expect(comparisonNote?.textContent).toContain("không trích dẫn phần trăm phí chưa kiểm chứng")
    expect(comparisonNote?.closest('[data-slot="table-container"]')).toBeNull()

    // Free launch-prep package for 5-10 creators + honest Cohort 1 qualification checklist + zero promised grants
    const supportSection = doc.querySelector("#goi-ho-tro")!
    expect(supportSection.textContent).toContain("5-10 dự án đầu tiên")
    expect(supportSection.textContent).toContain("không lấy cổ phần")
    expect(supportSection.textContent).toContain("không cam kết hay cung cấp khoản tài trợ (grant)")
    expect(supportSection.querySelectorAll("[data-founding-support-package] > li")).toHaveLength(4)
    const qualificationChecklist = supportSection.querySelector("[data-founding-qualification-checklist]")
    expect(qualificationChecklist).not.toBeNull()
    expect(qualificationChecklist!.querySelectorAll("[data-qualification-item]")).toHaveLength(4)

    // Strict separation from charity CSR and #1208 zero-custody neutrality
    const principlesSection = doc.querySelector("#nguyen-tac")!
    expect(principlesSection.textContent).toContain("không áp dụng hồ sơ Nghị định 93/2021")
    expect(principlesSection.textContent).toContain("CSR 1:1")
    expect(principlesSection.textContent).toContain("Không giữ tiền hộ")
    expect(principlesSection.textContent).toContain("tham vấn chuyên gia thuế hoặc pháp lý độc lập")
    expect(principlesSection.querySelector('a[href="/don-vi-to-chuc"]')).not.toBeNull()
    expect(principlesSection.querySelector('a[href="/doanh-nghiep"]')).not.toBeNull()

    // Bottom CTA band has strictly 1 primary CTA
    const bottomSection = doc.querySelector('section[aria-labelledby="san-sang-nha-sang-tao-heading"]')!
    expect(bottomSection.querySelectorAll(".btn-primary")).toHaveLength(1)
    expect(bottomSection.querySelector('.btn-primary[href="/tao-chien-dich?kind=creative"]')).not.toBeNull()
    expect(bottomSection.querySelector('a[href="/du-toan-goi-von"]')?.className).toContain("min-h-11")
    expect(bottomSection.querySelector('a[href="/lien-he"]')?.className).toContain("min-h-11")

    // Every visible link meets >= 44px touch target
    for (const anchor of doc.querySelectorAll("a")) {
      const classes = anchor.className.split(/\s+/)
      const has44pxTarget =
        classes.includes("min-h-11") ||
        classes.includes("min-h-13") ||
        classes.includes("btn-lg") ||
        classes.includes("btn-primary")
      expect(has44pxTarget, `Link missing >=44px target: ${anchor.outerHTML}`).toBe(true)
    }

    // FAQ accordion renders 6 items with answers in SSR HTML (forceMount)
    const faqSection = doc.querySelector("#hoi-dap-nha-sang-tao")!
    expect(faqSection.querySelectorAll('[data-slot="accordion-item"]')).toHaveLength(6)
    expect(faqSection.textContent).toContain("25 quốc gia")
  })

  it("emits WebPage, FAQPage, and BreadcrumbList JSON-LD when canonical origin is set and omits origin-bound graphs when unset", () => {
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://give.vn")
    const { doc } = renderPage()
    const scripts = Array.from(doc.querySelectorAll('script[type="application/ld+json"]')).map((el) =>
      JSON.parse(el.textContent ?? "null")
    )
    expect(scripts).toHaveLength(3)

    const byType = new Map(scripts.map((obj) => [obj["@type"], obj]))
    expect(byType.get("WebPage")).toMatchObject({
      "@context": "https://schema.org",
      "@type": "WebPage",
      url: "https://give.vn/nha-sang-tao",
      inLanguage: "vi",
    })
    expect(byType.get("BreadcrumbList")).toMatchObject({
      "@context": "https://schema.org",
      "@type": "BreadcrumbList",
      itemListElement: [
        { "@type": "ListItem", position: 1, name: "Trang chủ", item: "https://give.vn/" },
        {
          "@type": "ListItem",
          position: 2,
          name: "Chương trình Nhà sáng tạo tiên phong",
          item: "https://give.vn/nha-sang-tao",
        },
      ],
    })
    const faqLd = byType.get("FAQPage")
    expect(faqLd?.mainEntity).toHaveLength(6)

    // Without origin, WebPage and BreadcrumbList omit gracefully while FAQPage remains valid
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "")
    const { doc: noOriginDoc } = renderPage()
    const noOriginScripts = Array.from(noOriginDoc.querySelectorAll('script[type="application/ld+json"]')).map((el) =>
      JSON.parse(el.textContent ?? "null")
    )
    expect(noOriginScripts.map((s) => s["@type"])).toEqual(["FAQPage"])
  })

  it("keeps zero DB calls, zero cookie/header reads, zero AI spend, and zero Safari <16.4 regex lookbehinds", () => {
    for (const fileName of ["page.tsx", "FoundingCreatorPlaybookSwitcher.tsx"]) {
      const src = readFileSync(resolve(__dirname, fileName), "utf8")
      const codeOnly = src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "")
      expect(codeOnly, fileName).not.toMatch(/\bdbAs\b|\bdbService\b|\bcookies\(|\bheaders\(|Set-Cookie|\bfetch\(/)
      expect(src, fileName).not.toMatch(/\(\?<[=!]/)
      expect(src, fileName).not.toContain("\u2014")
    }
  })

  it("switches live between the 3 verticals via click and ArrowRight/ArrowLeft keyboard navigation with matching deep links", async () => {
    globalThis.IS_REACT_ACT_ENVIRONMENT = true
    const restorePolyfills = installRadixDomPolyfills()
    const host = document.createElement("div")
    document.body.append(host)
    const root = createRoot(host)

    try {
      act(() => {
        root.render(createElement(FoundingCreatorPlaybookSwitcher))
      })

      const tabs = Array.from(host.querySelectorAll<HTMLButtonElement>('[role="tab"]'))
      expect(tabs).toHaveLength(3)
      expect(tabs[0].getAttribute("aria-selected")).toBe("true")
      expect(host.querySelector('[data-vertical-draft-link="indie-game"]')?.getAttribute("href")).toBe(
        "/tao-chien-dich?kind=creative&template=vn_indie_game_saas"
      )
      expect(host.querySelector('[data-vertical-calculator-link="indie-game"]')?.getAttribute("href")).toBe(
        "/du-toan-goi-von?vertical=indie-game"
      )

      // Click second tab -> sach-truyen
      act(() => {
        tabs[1].dispatchEvent(new MouseEvent("mousedown", { bubbles: true, button: 0 }))
        tabs[1].click()
      })
      expect(tabs[1].getAttribute("aria-selected")).toBe("true")
      expect(tabs[0].getAttribute("aria-selected")).toBe("false")
      expect(host.querySelector('[data-vertical-panel="sach-truyen"]')?.getAttribute("data-state")).toBe("active")
      expect(host.querySelector('[data-vertical-draft-link="sach-truyen"]')?.getAttribute("href")).toBe(
        "/tao-chien-dich?kind=creative&template=vn_boardgame_book"
      )
      expect(host.querySelector('[data-vertical-calculator-link="sach-truyen"]')?.getAttribute("href")).toBe(
        "/du-toan-goi-von?vertical=sach-truyen"
      )
      expect(host.querySelectorAll(".btn-primary")).toHaveLength(1)

      // Keyboard ArrowRight -> san-pham-sang-tao
      await act(async () => {
        tabs[1].focus()
        tabs[1].dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }))
        await new Promise((done) => setTimeout(done, 0))
      })
      expect(document.activeElement).toBe(tabs[2])
      expect(tabs[2].getAttribute("aria-selected")).toBe("true")
      expect(host.querySelector('[data-vertical-panel="san-pham-sang-tao"]')?.getAttribute("data-state")).toBe("active")
      expect(host.querySelector('[data-vertical-draft-link="san-pham-sang-tao"]')?.getAttribute("href")).toBe(
        "/tao-chien-dich?kind=creative&template=vn_hardware_craft"
      )
      expect(host.querySelector('[data-vertical-calculator-link="san-pham-sang-tao"]')?.getAttribute("href")).toBe(
        "/du-toan-goi-von?vertical=san-pham-sang-tao"
      )

      // Keyboard ArrowLeft -> back to sach-truyen
      await act(async () => {
        tabs[2].dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowLeft", bubbles: true }))
        await new Promise((done) => setTimeout(done, 0))
      })
      expect(document.activeElement).toBe(tabs[1])
      expect(tabs[1].getAttribute("aria-selected")).toBe("true")
      expect(host.querySelector('[data-vertical-panel="sach-truyen"]')?.getAttribute("data-state")).toBe("active")
      expect(host.innerHTML).not.toContain("\u2014")
      expect(host.innerHTML).not.toMatch(RAW_TAILWIND_PALETTE_REGEX)
    } finally {
      act(() => root.unmount())
      host.remove()
      restorePolyfills()
    }
  })
})

describe("/nha-sang-tao loading.tsx & error.tsx boundaries", () => {
  let container: HTMLDivElement
  let root: Root

  beforeEach(() => {
    globalThis.IS_REACT_ACT_ENVIRONMENT = true
    container = document.createElement("div")
    document.body.append(container)
    root = createRoot(container)
  })

  afterEach(() => {
    act(() => root.unmount())
    container.remove()
  })

  it("renders loading.tsx as a pure Server Component shimmer skeleton", () => {
    const src = readFileSync(resolve(__dirname, "loading.tsx"), "utf8")
    expect(src).not.toMatch(/["']use client["']/)

    const html = renderToStaticMarkup(createElement(FoundingCreatorsLoading))
    const wrapper = document.createElement("div")
    wrapper.innerHTML = html
    const status = wrapper.firstElementChild as HTMLElement | null
    expect(status?.getAttribute("role")).toBe("status")
    expect(status?.getAttribute("aria-busy")).toBe("true")
    expect(status?.getAttribute("aria-live")).toBe("polite")
    expect(wrapper.querySelectorAll('[data-slot="skeleton"]').length).toBeGreaterThanOrEqual(10)
    expect(html).not.toMatch(RAW_TAILWIND_PALETTE_REGEX)
    expect(html).not.toContain("rounded-full")
  })

  it("renders error.tsx fail-closed with zero leaked error details and working retry/reset", () => {
    const src = readFileSync(resolve(__dirname, "error.tsx"), "utf8")
    expect(src).toMatch(/^\s*["']use client["']/)
    expect(src).not.toMatch(/error\.message|error\.stack|error\.digest/)

    const leaked = Object.assign(new Error("SECRET_LEAK_TOKEN"), {
      digest: "SECRET_DIGEST",
      stack: "SECRET_STACK",
    })
    const retry = vi.fn()
    act(() => {
      root.render(createElement(FoundingCreatorsErrorPage, { error: leaked, retry }))
    })
    expect(container.querySelector('[role="alert"]')).not.toBeNull()
    expect(container.querySelector("h1")?.textContent).toBe("Không tải được trang Nhà sáng tạo tiên phong")
    expect(container.textContent).not.toContain("SECRET_LEAK_TOKEN")
    expect(container.textContent).not.toContain("SECRET_DIGEST")
    expect(container.textContent).not.toContain("SECRET_STACK")
    expect(container.innerHTML).not.toMatch(RAW_TAILWIND_PALETTE_REGEX)
    expect(container.querySelector('a[href="/chien-dich"]')).not.toBeNull()
    expect(container.querySelector('a[href="/"]')).not.toBeNull()

    act(() => {
      container.querySelector<HTMLButtonElement>('button[type="button"]')?.click()
    })
    expect(retry).toHaveBeenCalledTimes(1)

    const reset = vi.fn()
    act(() => {
      root.render(createElement(FoundingCreatorsErrorPage, { error: leaked, reset }))
    })
    act(() => {
      container.querySelector<HTMLButtonElement>('button[type="button"]')?.click()
    })
    expect(reset).toHaveBeenCalledTimes(1)
  })
})
