// @vitest-environment happy-dom
import { readFileSync } from "node:fs"
import { resolve } from "node:path"

import { act, createElement } from "react"
import { createRoot, type Root } from "react-dom/client"
import { renderToStaticMarkup } from "react-dom/server"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

vi.mock("next/link", () => ({
  default: ({
    href,
    prefetch: _prefetch,
    children,
    ...rest
  }: {
    href: string
    prefetch?: boolean
    children: unknown
  }) => createElement("a", { href, ...rest }, children as never),
}))

import { readLaunchDraftSession, writeLaunchDraftSession } from "@/app/tao-chien-dich/launch-draft"
import { CROWDFUNDING_CALCULATOR_FAQS } from "@/lib/crowdfunding-calculator"
import { detectTextPiiKinds } from "@/lib/pii-guard"

import { CrowdfundingCalculatorClient } from "./CrowdfundingCalculatorClient"
import CrowdfundingCalculatorErrorPage from "./error"
import CrowdfundingCalculatorLoading from "./loading"
import CrowdfundingCalculatorPage, { metadata } from "./page"

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined
}

const RAW_PALETTE_REGEX =
  /\b(?:bg|text|border(?:-[trblxyse])?|ring|outline|divide|fill|stroke|from|via|to|decoration|accent|caret|shadow|placeholder)-(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-\d{2,3}\b/

let container: HTMLDivElement
let root: Root

beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  window.sessionStorage.clear()
  container = document.createElement("div")
  document.body.append(container)
  root = createRoot(container)
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
  vi.restoreAllMocks()
})

describe("CrowdfundingCalculatorPage (/du-toan-goi-von, Give v139C, DOS/Give#1810)", () => {
  it("exports canonical Vietnamese metadata with OpenGraph & Twitter cards", () => {
    expect(metadata.title).toContain("Dự toán gọi vốn")
    expect(metadata.description).toContain("MOQ")
    expect(metadata.description).toContain("0% phí")
    expect(metadata.alternates).toStrictEqual({ canonical: "/du-toan-goi-von" })
    expect(metadata.openGraph).toMatchObject({
      type: "website",
      siteName: "Give",
      locale: "vi_VN",
      url: "/du-toan-goi-von",
    })
    expect(metadata.twitter).toMatchObject({
      card: "summary_large_image",
    })
  })

  it("renders valid SEO JSON-LD (WebApplication + HowTo + BreadcrumbList + FAQPage), single H1, sequential headings, semantic tokens, and zero U+2014 em-dashes", async () => {
    const html = renderToStaticMarkup(await CrowdfundingCalculatorPage()).replace(/\u00a0/g, " ")
    const doc = new DOMParser().parseFromString(html, "text/html")

    // Single H1 & sequential heading hierarchy
    const h1s = doc.querySelectorAll("h1")
    expect(h1s).toHaveLength(1)
    const levels = Array.from(doc.querySelectorAll("h1, h2, h3, h4, h5, h6")).map((el) => Number(el.tagName.slice(1)))
    expect(levels[0]).toBe(1)
    for (let i = 1; i < levels.length; i += 1) {
      expect(levels[i] - levels[i - 1]).toBeLessThanOrEqual(1)
    }

    // Unique DOM IDs
    const ids = Array.from(doc.querySelectorAll("[id]")).map((el) => el.id)
    expect(new Set(ids).size).toBe(ids.length)

    // Strictly <= 1 .btn-primary per section
    for (const section of doc.querySelectorAll("section")) {
      expect(section.querySelectorAll(".btn-primary").length).toBeLessThanOrEqual(1)
    }

    // JSON-LD scripts
    const scripts = Array.from(doc.querySelectorAll('script[type="application/ld+json"]'))
    expect(scripts).toHaveLength(4)
    const parsed = scripts.map((s) => {
      const raw = s.textContent ?? "{}"
      expect(detectTextPiiKinds(raw)).toEqual([])
      return JSON.parse(raw) as Record<string, unknown>
    })
    expect(parsed.some((n) => n["@type"] === "WebApplication" && n.url === "https://give.vn/du-toan-goi-von")).toBe(
      true
    )
    expect(parsed.some((n) => n["@type"] === "HowTo")).toBe(true)
    expect(parsed.some((n) => n["@type"] === "BreadcrumbList")).toBe(true)
    expect(parsed.some((n) => n["@type"] === "FAQPage")).toBe(true)

    // FAQ answers kept in SSR HTML via forceMount
    for (const faq of CROWDFUNDING_CALCULATOR_FAQS) {
      expect(html).toContain(faq.question)
      expect(html).toContain(faq.answer)
    }

    // Design & copy invariants
    expect(html).not.toMatch(RAW_PALETTE_REGEX)
    expect(html).not.toContain("rounded-full")
    expect(doc.querySelectorAll(".card .card")).toHaveLength(0)
    expect(doc.body.textContent ?? "").not.toContain("\u2014")
    expect(doc.body.textContent ?? "").toContain("không phải tư vấn thuế")

    // Bare CWE-598 handoff link (zero query params!)
    const cta = doc.querySelector("[data-cf-launch-cta]")
    expect(cta?.getAttribute("href")).toBe("/tao-chien-dich")
    expect(doc.querySelector("[data-cf-vertical-banner]")).toBeNull()
  })

  it("preloads matching vertical defaults from ?vertical= and fails closed to standard defaults on invalid/XSS query params (Give v142D, DOS/Give#1851)", async () => {
    // 1. sach-truyen -> art-book preset (MOQ 300, unit 85.000, avg pledge 350.000)
    const booksHtml = renderToStaticMarkup(
      await CrowdfundingCalculatorPage({
        searchParams: Promise.resolve({ vertical: "sach-truyen" }),
      })
    ).replace(/\u00a0/g, " ")
    const booksDoc = new DOMParser().parseFromString(booksHtml, "text/html")
    expect(booksDoc.querySelector("[data-crowdfunding-calculator]")?.getAttribute("data-cf-initial-vertical")).toBe(
      "sach-truyen"
    )
    expect(booksDoc.querySelector('[data-crowdfunding-preset="art-book"]')?.getAttribute("aria-pressed")).toBe("true")
    expect(booksDoc.querySelector<HTMLInputElement>("#cf-moq")?.getAttribute("value")).toBe("300")
    expect(booksDoc.querySelector<HTMLInputElement>("#cf-unit-cost")?.getAttribute("value")).toBe("85.000")
    expect(booksDoc.querySelector<HTMLInputElement>("#cf-readiness-avg-pledge")?.getAttribute("value")).toBe("350.000")
    expect(booksDoc.querySelector("[data-cf-vertical-banner]")?.textContent).toContain("Sách, Truyện tranh")
    expect(booksHtml).not.toContain("\u2014")
    expect(booksHtml).not.toMatch(RAW_PALETTE_REGEX)

    // 2. san-pham-sang-tao -> handmade-craft preset (MOQ 200, unit 160.000, avg pledge 450.000)
    const craftHtml = renderToStaticMarkup(
      await CrowdfundingCalculatorPage({
        searchParams: Promise.resolve({ vertical: "san-pham-sang-tao" }),
      })
    ).replace(/\u00a0/g, " ")
    const craftDoc = new DOMParser().parseFromString(craftHtml, "text/html")
    expect(craftDoc.querySelector('[data-crowdfunding-preset="handmade-craft"]')?.getAttribute("aria-pressed")).toBe(
      "true"
    )
    expect(craftDoc.querySelector<HTMLInputElement>("#cf-moq")?.getAttribute("value")).toBe("200")
    expect(craftDoc.querySelector<HTMLInputElement>("#cf-unit-cost")?.getAttribute("value")).toBe("160.000")
    expect(craftDoc.querySelector<HTMLInputElement>("#cf-readiness-avg-pledge")?.getAttribute("value")).toBe("450.000")

    // 3. indie-game -> board-game preset (MOQ 500, unit 120.000, avg pledge 500.000)
    const indieHtml = renderToStaticMarkup(
      await CrowdfundingCalculatorPage({
        searchParams: Promise.resolve({ vertical: "indie-game" }),
      })
    ).replace(/\u00a0/g, " ")
    const indieDoc = new DOMParser().parseFromString(indieHtml, "text/html")
    expect(indieDoc.querySelector('[data-crowdfunding-preset="board-game"]')?.getAttribute("aria-pressed")).toBe("true")
    expect(indieDoc.querySelector("[data-cf-min-goal]")?.textContent).toBe("125.631.000 ₫")
    expect(indieDoc.querySelector("[data-cf-vertical-banner]")?.textContent).toContain("Indie Game & Board Game")

    // 4. Invalid / XSS / prototype key -> fails closed to standard defaults with zero vertical banner
    for (const bad of ["<script>alert(1)</script>", "__proto__", "unknown-vertical", ""]) {
      const badHtml = renderToStaticMarkup(
        await CrowdfundingCalculatorPage({
          searchParams: Promise.resolve({ vertical: bad }),
        })
      ).replace(/\u00a0/g, " ")
      const badDoc = new DOMParser().parseFromString(badHtml, "text/html")
      expect(
        badDoc.querySelector("[data-crowdfunding-calculator]")?.getAttribute("data-cf-initial-vertical")
      ).toBeNull()
      expect(badDoc.querySelector("[data-cf-vertical-banner]")).toBeNull()
      expect(badDoc.querySelector('[data-crowdfunding-preset="board-game"]')?.getAttribute("aria-pressed")).toBe("true")
      expect(badDoc.querySelector("[data-cf-min-goal]")?.textContent).toBe("125.631.000 ₫")
    }

    // 5. Readiness panel vertical syncs & switching presets clears banner + resets unedited vertical avg pledge
    act(() => {
      root.render(createElement(CrowdfundingCalculatorClient, { initialVertical: "sach-truyen" }))
    })
    expect(container.querySelector("[data-cf-vertical-banner]")).not.toBeNull()
    expect(container.querySelector<HTMLInputElement>("#cf-moq")?.value).toBe("300")
    expect(container.querySelector<HTMLInputElement>("#cf-readiness-avg-pledge")?.value).toBe("350.000")
    expect(container.querySelector<HTMLInputElement>('input[name="cfTeaserVertical"]:checked')?.value).toBe(
      "books_comics"
    )

    // Clicking another preset ("board-game") clears the vertical banner and resets unedited avg pledge back to 500.000
    act(() => {
      container.querySelector<HTMLButtonElement>('[data-crowdfunding-preset="board-game"]')?.click()
    })
    expect(container.querySelector("[data-cf-vertical-banner]")).toBeNull()
    expect(container.querySelector<HTMLInputElement>("#cf-moq")?.value).toBe("500")
    expect(container.querySelector<HTMLInputElement>("#cf-readiness-avg-pledge")?.value).toBe("500.000")

    // 6. Clicking "Khôi phục mặc định" after san-pham-sang-tao clears the vertical banner and restores defaults
    act(() => {
      root.render(createElement(CrowdfundingCalculatorClient, { key: "craft", initialVertical: "san-pham-sang-tao" }))
    })
    expect(container.querySelector("[data-cf-vertical-banner]")).not.toBeNull()
    expect(container.querySelector<HTMLInputElement>('input[name="cfTeaserVertical"]:checked')?.value).toBe(
      "creative_product"
    )
    const resetBtn = Array.from(container.querySelectorAll<HTMLButtonElement>("button")).find((btn) =>
      btn.textContent?.includes("Khôi phục mặc định")
    )
    act(() => {
      resetBtn?.click()
    })
    expect(container.querySelector("[data-cf-vertical-banner]")).toBeNull()
    expect(container.querySelector<HTMLInputElement>("#cf-moq")?.value).toBe("500")
    expect(container.querySelector<HTMLInputElement>("#cf-readiness-avg-pledge")?.value).toBe("500.000")
  })

  it("switches presets, recalculates live, handles CSV export, and preserves existing sessionStorage drafts on handoff", () => {
    const createObjectUrl = vi.fn(() => "blob:test-csv")
    const revokeObjectUrl = vi.fn()
    Object.defineProperty(URL, "createObjectURL", { value: createObjectUrl, configurable: true })
    Object.defineProperty(URL, "revokeObjectURL", { value: revokeObjectUrl, configurable: true })
    const anchorClick = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {})

    act(() => {
      root.render(createElement(CrowdfundingCalculatorClient))
    })

    const initialGoal = container.querySelector("[data-cf-min-goal]")?.textContent?.replace(/\u00a0/g, " ")
    expect(initialGoal).toBe("125.631.000 ₫")
    expect(container.querySelectorAll("[data-cf-tier]")).toHaveLength(5)

    // Switch preset to art-book
    const artBookBtn = container.querySelector<HTMLButtonElement>('[data-crowdfunding-preset="art-book"]')
    expect(artBookBtn).not.toBeNull()
    act(() => {
      artBookBtn?.click()
    })
    const artBookGoal = container.querySelector("[data-cf-min-goal]")?.textContent?.replace(/\u00a0/g, " ")
    expect(artBookGoal).not.toBe(initialGoal)

    // Switch shipping preset radio to custom / ghn
    const ghnRadio = container.querySelector<HTMLInputElement>('input[name="shippingPresetId"][value="ghn"]')
    expect(ghnRadio).not.toBeNull()
    act(() => {
      ghnRadio?.click()
    })
    expect(container.querySelector<HTMLInputElement>("#cf-ship-inner")?.value).toBe("24.000")

    // Trigger CSV export
    const exportBtn = container.querySelector<HTMLButtonElement>("[data-cf-export-csv]")
    act(() => {
      exportBtn?.click()
    })
    expect(createObjectUrl).toHaveBeenCalledTimes(1)
    expect(anchorClick).toHaveBeenCalledTimes(1)
    anchorClick.mockRestore()

    // Launch handoff writes non-PII creative goal when empty
    const launchCta = container.querySelector<HTMLAnchorElement>("[data-cf-launch-cta]")
    expect(launchCta?.getAttribute("href")).toBe("/tao-chien-dich")
    launchCta?.addEventListener("click", (e) => e.preventDefault())
    act(() => {
      launchCta?.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }))
    })
    expect(readLaunchDraftSession()).toMatchObject({
      kind: "creative",
      campaignType: "back",
      title: "",
    })
    expect(readLaunchDraftSession()?.goalVnd).toBeGreaterThan(0)

    // Existing draft is NEVER overwritten on subsequent handoff
    window.sessionStorage.clear()
    writeLaunchDraftSession({ kind: "charity", title: "Bản nháp cũ", goalVnd: 10_000_000 })
    act(() => {
      launchCta?.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }))
    })
    expect(readLaunchDraftSession()).toMatchObject({
      kind: "charity",
      title: "Bản nháp cũ",
      goalVnd: 10_000_000,
    })

    // Every <fieldset> has <legend> as its first direct child and hintIds are wired
    for (const fieldset of container.querySelectorAll("fieldset")) {
      expect(fieldset.firstElementChild?.tagName).toBe("LEGEND")
    }
    expect(container.querySelector("#cf-inner-share")?.getAttribute("aria-describedby")).toContain(
      "cf-inner-share-hint"
    )
    expect(container.querySelector("#cf-tax-pct")?.getAttribute("aria-describedby")).toContain("cf-tax-pct-hint")

    // Invalid field error blocks CSV export and focuses invalid input
    const moqInput = container.querySelector<HTMLInputElement>("#cf-moq")!
    act(() => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set
      setter?.call(moqInput, "abc")
      moqInput.dispatchEvent(new Event("input", { bubbles: true }))
    })
    act(() => {
      moqInput.focus()
      moqInput.blur()
    })
    act(() => {
      exportBtn?.click()
    })
    expect(createObjectUrl).toHaveBeenCalledTimes(1)
    expect(container.querySelector('[role="alert"]')?.textContent).toContain("số nguyên không âm")
  })

  it("prevents launch handoff navigation and shows an alert when staging fails (unavailable or invalid), while preserving navigation for staged and preserved", () => {
    act(() => {
      root.render(createElement(CrowdfundingCalculatorClient))
    })

    const launchCta = container.querySelector<HTMLAnchorElement>("[data-cf-launch-cta]")!

    // 1. "staged" preserves navigation (listen on document bubbling so we observe after React's root listener)
    let seenDefaultPrevented = true
    const captureDefaultPrevented = (e: Event) => {
      seenDefaultPrevented = e.defaultPrevented
      e.preventDefault()
    }
    document.addEventListener("click", captureDefaultPrevented)
    try {
      act(() => {
        launchCta.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }))
      })
      expect(seenDefaultPrevented).toBe(false)
      expect(container.querySelector('[role="status"]')?.textContent).toContain("Đã chuyển mục tiêu dự toán")

      // 2. "preserved" preserves navigation (defaultPrevented === false)
      seenDefaultPrevented = true
      act(() => {
        launchCta.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }))
      })
      expect(seenDefaultPrevented).toBe(false)
      expect(container.querySelector('[role="status"]')?.textContent).toContain("Đã giữ nguyên bản nháp")
    } finally {
      document.removeEventListener("click", captureDefaultPrevented)
    }

    // 3. "unavailable" prevents navigation and displays role="alert"
    window.sessionStorage.clear()
    const setItemSpy = vi.spyOn(window.sessionStorage, "setItem").mockImplementation(() => {
      throw new Error("QuotaExceededError")
    })
    const unavailableEvent = new MouseEvent("click", { bubbles: true, cancelable: true })
    act(() => {
      launchCta.dispatchEvent(unavailableEvent)
    })
    setItemSpy.mockRestore()
    expect(unavailableEvent.defaultPrevented).toBe(true)
    const unavailableAlert = container.querySelector('[role="alert"]')
    expect(unavailableAlert?.textContent).toContain("sessionStorage")
    expect(unavailableAlert?.textContent).not.toContain("\u2014")

    // 4. "invalid" (minimumGoalVnd === 0) prevents navigation and displays role="alert"
    const setNumeric = (selector: string, val: string) => {
      const el = container.querySelector<HTMLInputElement>(selector)!
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set
      act(() => {
        setter?.call(el, val)
        el.dispatchEvent(new Event("input", { bubbles: true }))
      })
      act(() => {
        el.focus()
        el.blur()
      })
    }
    setNumeric("#cf-moq", "0")
    setNumeric("#cf-fixed-cost", "0")
    const invalidEvent = new MouseEvent("click", { bubbles: true, cancelable: true })
    act(() => {
      launchCta.dispatchEvent(invalidEvent)
    })
    expect(invalidEvent.defaultPrevented).toBe(true)
    const invalidAlert = container.querySelector('[role="alert"]')
    expect(invalidAlert?.textContent).toContain("lớn hơn 0")
    expect(invalidAlert?.textContent).not.toContain("\u2014")

    // 5. Loading a preset clears error alert state back to status
    act(() => {
      container.querySelector<HTMLButtonElement>('[data-crowdfunding-preset="art-book"]')?.click()
    })
    expect(container.querySelector('[role="alert"]')).toBeNull()
    expect(container.querySelector('[role="status"]')?.textContent).toContain("Đã nạp mẫu")
  })

  it("renders pure Server Component loading.tsx shimmer skeleton", () => {
    const src = readFileSync(resolve(__dirname, "loading.tsx"), "utf8")
    expect(src).not.toMatch(/["']use client["']/)

    const html = renderToStaticMarkup(createElement(CrowdfundingCalculatorLoading))
    expect(html).toContain('aria-busy="true"')
    expect(html).toContain('data-slot="skeleton"')
    expect(html).toContain("container-page")
    expect(html).toContain("sm:grid-cols-2")
    expect(html).toContain("sm:col-span-2")
    expect(html).not.toContain("sm:grid-cols-3")
    expect(html).not.toMatch(RAW_PALETTE_REGEX)
    expect(html).not.toContain("rounded-full")
  })

  it("renders fail-closed error.tsx boundary without leaking error details", () => {
    const src = readFileSync(resolve(__dirname, "error.tsx"), "utf8")
    expect(src).toMatch(/^\s*["']use client["']/)
    expect(src).not.toMatch(/error\.message|error\.stack|error\.digest/)

    const retry = vi.fn()
    const secretError = Object.assign(new Error("SECRET_INTERNAL_ERROR_1810"), {
      digest: "SECRET_DIGEST",
      stack: "SECRET_STACK",
    })
    act(() => {
      root.render(createElement(CrowdfundingCalculatorErrorPage, { error: secretError, retry }))
    })
    expect(container.querySelector("h1")?.textContent).toBe("Không tải được công cụ dự toán gọi vốn cộng đồng")
    expect(container.textContent).not.toContain("SECRET_INTERNAL_ERROR_1810")
    expect(container.textContent).not.toContain("SECRET_DIGEST")
    expect(container.textContent).not.toContain("SECRET_STACK")

    act(() => {
      container.querySelector<HTMLButtonElement>('button[type="button"]')?.click()
    })
    expect(retry).toHaveBeenCalledTimes(1)
  })

  it("renders Launch Readiness Simulator, updates live on slider/override changes, and syncs back to calculator goal", () => {
    act(() => {
      root.render(createElement(CrowdfundingCalculatorClient))
    })

    const panel = container.querySelector("[data-cf-readiness-simulator]")
    expect(panel).not.toBeNull()
    expect(container.querySelector("[data-cf-readiness-label]")?.textContent).toBe("Chưa đủ đà")
    expect(container.querySelector("[data-cf-readiness-needed]")?.textContent?.replace(/\u00a0/g, " ")).toBe(
      "252 người"
    )
    expect(container.querySelector("[data-cf-readiness-estimated]")?.textContent?.replace(/\u00a0/g, " ")).toBe(
      "40 người"
    )
    expect(container.querySelector("[data-cf-readiness-gap]")?.textContent?.replace(/\u00a0/g, " ")).toBe("212 người")
    expect(container.querySelector("[data-cf-readiness-coverage]")?.textContent).toContain("15%")
    expect(panel?.textContent).toContain("30-40 ngày")
    expect(panel?.textContent).toContain("KHÔNG phải dự báo xác suất thành công")
    expect(panel?.textContent).toContain("chưa phải tiền mặt đã tất toán")
    expect(panel?.textContent).not.toContain("\u2014")

    // Override goal to 10.000.000 and move slider to 5.0% -> 100 backers * 500k = 50M = 500% (Đủ đà ngày đầu)
    const setInputValue = (selector: string, val: string) => {
      const el = container.querySelector<HTMLInputElement>(selector)!
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set
      act(() => {
        setter?.call(el, val)
        el.dispatchEvent(new Event("input", { bubbles: true }))
      })
    }

    // Regression: mid-edit keystroke (e.g. single backspace from synced "125.631.000") must be preserved
    const goalInput = container.querySelector<HTMLInputElement>("#cf-readiness-goal")!
    setInputValue("#cf-readiness-goal", "125.631.00")
    expect(goalInput.value).toBe("125.631.00")
    expect(container.querySelector("[data-cf-readiness-sync]")).not.toBeNull()
    act(() => {
      goalInput.focus()
      goalInput.blur()
    })
    expect(container.querySelector('[role="alert"]')?.textContent).toContain("mục tiêu mô phỏng")

    // Clicking sync clears invalid draft and restores synced goal
    act(() => {
      container.querySelector<HTMLButtonElement>("[data-cf-readiness-sync]")?.click()
    })
    expect(container.querySelector('[role="alert"]')).toBeNull()
    expect(goalInput.value).toBe("125.631.000")

    setInputValue("#cf-readiness-goal", "10000000")
    expect(container.querySelector("[data-cf-readiness-sync]")).not.toBeNull()
    setInputValue("#cf-readiness-conversion", "5")
    expect(container.querySelector("[data-cf-readiness-rate-display]")?.textContent).toBe("5,0%")
    expect(container.querySelector("[data-cf-readiness-label]")?.textContent).toBe("Đủ đà ngày đầu")
    expect(container.querySelector("[data-cf-readiness-coverage]")?.textContent).toContain("thanh hiển thị tối đa 100%")
    expect(
      container
        .querySelector('[aria-label="Tỷ lệ bao phủ mục tiêu gọi vốn từ danh sách chờ"]')
        ?.getAttribute("aria-valuetext")
    ).toBe("500%")
    expect(container.querySelector("[data-cf-readiness-gap]")?.textContent?.replace(/\u00a0/g, " ")).toBe("0 người")

    // Clicking sync restores calculator minimumGoalVnd (125.631.000)
    act(() => {
      container.querySelector<HTMLButtonElement>("[data-cf-readiness-sync]")?.click()
    })
    expect(container.querySelector("[data-cf-readiness-sync]")).toBeNull()
    expect(container.querySelector<HTMLInputElement>("#cf-readiness-goal")?.value).toBe("125.631.000")
    expect(container.querySelector("[data-cf-readiness-label]")?.textContent).toBe("Cần mở rộng danh sách chờ")

    // KPI totals use whitespace-nowrap & tabular-nums so VND figures never wrap mid-token
    for (const sel of ["[data-cf-min-goal]", "[data-cf-breakeven]", "[data-cf-savings]"]) {
      const el = container.querySelector(sel)
      expect(el?.className).toContain("whitespace-nowrap")
      expect(el?.className).toContain("tabular-nums")
    }
  })

  it("renders interactive 8-point Launch Readiness Checklist & Pre-Launch Share Card with PII guard, caption copy, and lazy PNG canvas import (Give v142B, DOS/Give#1849)", async () => {
    const panelSource = readFileSync(resolve(__dirname, "CrowdfundingReadinessPanel.tsx"), "utf8")
    expect(panelSource).toContain('import("@/lib/crowdfunding-readiness-card-canvas")')
    expect(panelSource).not.toMatch(/^\s*import\s+[^t].*crowdfunding-readiness-card-canvas/m)
    expect(panelSource).not.toMatch(/\(\?<[!=]/)
    expect(panelSource).not.toMatch(RAW_PALETTE_REGEX)
    expect(panelSource).not.toContain("rounded-full")

    const writeTextMock = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText: writeTextMock },
      configurable: true,
    })

    act(() => {
      root.render(createElement(CrowdfundingCalculatorClient))
    })

    // Initial 8-point checklist: 2/8 (duration 35d + cost buffers passed; waitlist 15% < 30%)
    const checklistPanel = container.querySelector("[data-cf-readiness-checklist]")
    expect(checklistPanel).not.toBeNull()
    expect(container.querySelectorAll("[data-cf-check-item]")).toHaveLength(8)
    expect(container.querySelector("[data-cf-checklist-score]")?.textContent).toBe("2/8 điểm")
    expect(container.querySelector("[data-cf-checklist-verdict]")?.textContent).toBe("Nên gom danh sách chờ thêm")

    // Next-step CTA links
    expect(container.querySelector('[data-cf-next-step="create_creative"]')?.getAttribute("href")).toBe(
      "/tao-chien-dich?kind=creative"
    )
    expect(container.querySelector('[data-cf-next-step="creator_hub"]')?.getAttribute("href")).toBe("/nha-sang-tao")
    expect(container.querySelector('[data-cf-next-step="crowdfunding_guide"]')?.getAttribute("href")).toBe(
      "/huong-dan/goi-von-cong-dong"
    )

    // Switch planned duration to 60 days -> drops out of 30-40 sweet spot (score 1/8)
    act(() => {
      container.querySelector<HTMLButtonElement>('[data-cf-duration-option="60"]')?.click()
    })
    expect(container.querySelector("[data-cf-checklist-score]")?.textContent).toBe("1/8 điểm")
    expect(
      container.querySelector('[data-cf-check-item="campaign_duration"]')?.getAttribute("data-cf-check-passed")
    ).toBe("false")

    // Switch back to 30 days -> inside sweet spot (score 2/8)
    act(() => {
      container.querySelector<HTMLButtonElement>('[data-cf-duration-option="30"]')?.click()
    })
    expect(container.querySelector("[data-cf-checklist-score]")?.textContent).toBe("2/8 điểm")

    // Check all 5 creator self-check boxes -> score 7/8, still capped at warning until waitlist >= 30%
    for (const key of [
      "reward_tiers",
      "production_milestones",
      "public_ledger_plan",
      "visual_prototype",
      "bank_and_decree13",
    ]) {
      act(() => {
        container.querySelector<HTMLButtonElement>(`[data-cf-self-check="${key}"]`)?.click()
      })
    }
    expect(container.querySelector("[data-cf-checklist-score]")?.textContent).toBe("7/8 điểm")
    expect(container.querySelector("[data-cf-checklist-verdict]")?.textContent).toBe("Cần bổ sung vài điểm")

    // Raise simulator conversion slider to 5.0% -> waitlist coverage >= 30% -> 8/8 "Sẵn sàng mở quỹ"
    const conversionSlider = container.querySelector<HTMLInputElement>("#cf-readiness-conversion")!
    const sliderSetter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set
    act(() => {
      sliderSetter?.call(conversionSlider, "5")
      conversionSlider.dispatchEvent(new Event("input", { bubbles: true }))
    })
    expect(container.querySelector("[data-cf-checklist-score]")?.textContent).toBe("8/8 điểm")
    expect(container.querySelector("[data-cf-checklist-verdict]")?.textContent).toBe("Sẵn sàng mở quỹ")

    // Decree 13 PII guard on Pre-Launch Teaser title input
    const titleInput = container.querySelector<HTMLInputElement>("#cf-teaser-title")!
    const inputSetter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set
    act(() => {
      inputSetter?.call(titleInput, "Board game LH 0912345678")
      titleInput.dispatchEvent(new Event("input", { bubbles: true }))
    })
    const piiWarning = container.querySelector("[data-cf-teaser-pii-warning]")
    expect(piiWarning).not.toBeNull()
    expect(piiWarning?.textContent).toContain("Số điện thoại")
    // Live preview & caption fail closed without leaking the phone number
    expect(container.querySelector("[data-cf-teaser-preview-title]")?.textContent).not.toContain("0912345678")
    expect(container.querySelector("[data-cf-teaser-caption-preview]")?.textContent).not.toContain("0912345678")

    // Enter clean title + tagline and copy caption
    act(() => {
      inputSetter?.call(titleInput, "Cờ Chiến Thuật Đại Việt")
      titleInput.dispatchEvent(new Event("input", { bubbles: true }))
    })
    expect(container.querySelector("[data-cf-teaser-pii-warning]")).toBeNull()
    expect(container.querySelector("[data-cf-teaser-preview-title]")?.textContent).toBe("Cờ Chiến Thuật Đại Việt")

    const copyBtn = container.querySelector<HTMLButtonElement>("[data-cf-copy-teaser-caption]")!
    await act(async () => {
      copyBtn.click()
      await Promise.resolve()
    })
    expect(writeTextMock).toHaveBeenCalledTimes(1)
    const copiedText = writeTextMock.mock.calls[0]?.[0] as string
    expect(copiedText).toContain("Cờ Chiến Thuật Đại Việt")
    expect(copiedText).toContain("125.631.000 ₫")
    expect(copiedText).toContain("https://give.vn")
    expect(copiedText).not.toContain("\u2014")
    expect(detectTextPiiKinds(copiedText)).toEqual([])
    expect(container.querySelector("[data-cf-teaser-copy-status]")?.textContent).toContain("Đã sao chép")

    // Editing a calculator input (MOQ) must NOT silently flip the teaser vertical away from Indie Game
    const moqInput = container.querySelector<HTMLInputElement>("#cf-moq")!
    act(() => {
      inputSetter?.call(moqInput, "600")
      moqInput.dispatchEvent(new Event("input", { bubbles: true }))
    })
    expect(container.querySelector<HTMLInputElement>('input[name="cfTeaserVertical"]:checked')?.value).toBe(
      "indie_game"
    )

    // Behavioral PNG export tests: downloaded, shared, null blob failure, and invalid-input blocking
    const pngBtn = container.querySelector<HTMLButtonElement>("[data-cf-export-teaser-png]")!
    const canvasCards = await import("@/lib/canvas-cards")
    const teaserCanvas = await import("@/lib/crowdfunding-readiness-card-canvas")
    vi.spyOn(canvasCards, "waitForCanvasFonts").mockResolvedValue(undefined)
    const renderSpy = vi.spyOn(teaserCanvas, "renderPreLaunchTeaserCardCanvas").mockReturnValue(true)
    const shareSpy = vi.spyOn(canvasCards, "shareOrDownloadCanvasPng").mockResolvedValue("downloaded")

    await act(async () => {
      pngBtn.click()
      await Promise.resolve()
      await Promise.resolve()
    })
    expect(renderSpy).toHaveBeenCalledTimes(1)
    expect(shareSpy).toHaveBeenCalledTimes(1)
    expect(container.querySelector("[data-cf-teaser-png-status]")?.textContent).toContain("Đã tải thẻ ảnh Sắp ra mắt")
    expect(pngBtn.disabled).toBe(false)

    // Shared outcome
    shareSpy.mockResolvedValueOnce("shared")
    await act(async () => {
      pngBtn.click()
      await Promise.resolve()
      await Promise.resolve()
    })
    expect(container.querySelector("[data-cf-teaser-png-status]")?.textContent).toContain("Đã mở bảng chia sẻ")
    expect(pngBtn.disabled).toBe(false)

    // Null blob failure resets busy state and announces fallback message
    shareSpy.mockResolvedValueOnce(null)
    await act(async () => {
      pngBtn.click()
      await Promise.resolve()
      await Promise.resolve()
    })
    expect(container.querySelector("[data-cf-teaser-png-status]")?.textContent).toContain("Không xuất được tệp PNG")
    expect(pngBtn.disabled).toBe(false)

    // Invalid calculator input blocks PNG export & caption copy
    act(() => {
      inputSetter?.call(moqInput, "abc")
      moqInput.dispatchEvent(new Event("input", { bubbles: true }))
    })
    act(() => {
      moqInput.focus()
      moqInput.blur()
    })
    await act(async () => {
      pngBtn.click()
      await Promise.resolve()
    })
    expect(shareSpy).toHaveBeenCalledTimes(3)
    expect(container.querySelector('[role="alert"]')?.textContent).toContain("số nguyên không âm")
  })

  it("renders interactive Reward Tier Ladder & Stretch Goal Margin Designer with live margin warnings, 3-5 tier & 2-3 stretch goal editing, CSV export, and CWE-598 sessionStorage handoff (Give v142C, DOS/Give#1850)", () => {
    const panelSource = readFileSync(resolve(__dirname, "CrowdfundingTierPlannerPanel.tsx"), "utf8")
    expect(panelSource).not.toMatch(/\(\?<[!=]/)
    expect(panelSource).not.toMatch(RAW_PALETTE_REGEX)
    expect(panelSource).not.toContain("rounded-full")
    expect(panelSource).not.toContain("\u2014")

    const createObjectUrl = vi.fn(() => "blob:tier-planner-csv")
    const revokeObjectUrl = vi.fn()
    Object.defineProperty(URL, "createObjectURL", { value: createObjectUrl, configurable: true })
    Object.defineProperty(URL, "revokeObjectURL", { value: revokeObjectUrl, configurable: true })
    const anchorClick = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {})

    act(() => {
      root.render(createElement(CrowdfundingCalculatorClient))
    })

    const planner = container.querySelector("[data-cf-tier-planner]")
    expect(planner).not.toBeNull()
    expect(container.querySelectorAll("[data-cf-tp-tier-row]")).toHaveLength(4)
    expect(container.querySelectorAll("[data-cf-tp-sg-row]")).toHaveLength(3)

    // KPI totals use whitespace-nowrap & tabular-nums
    for (const sel of ["[data-cf-tp-avg-pledge]", "[data-cf-tp-revenue]", "[data-cf-tp-net-profit]"]) {
      const el = container.querySelector(sel)
      expect(el?.className).toContain("whitespace-nowrap")
      expect(el?.className).toContain("tabular-nums")
    }

    // Switching parent calculator preset to art-book auto-syncs tier planner vertical to books_comics
    act(() => {
      container.querySelector<HTMLButtonElement>('[data-crowdfunding-preset="art-book"]')?.click()
    })
    expect(container.querySelector('[data-cf-tp-vertical="books_comics"]')?.getAttribute("aria-pressed")).toBe("true")
    expect(container.querySelector<HTMLInputElement>("#cf-tp-tier-tier-early-bird-name")?.value).toContain("bìa mềm")

    // Switch back to board-game parent preset -> syncs back to indie_game
    act(() => {
      container.querySelector<HTMLButtonElement>('[data-crowdfunding-preset="board-game"]')?.click()
    })
    expect(container.querySelector('[data-cf-tp-vertical="indie_game"]')?.getAttribute("aria-pressed")).toBe("true")

    // Switch vertical preset manually to Sách & Truyện tranh
    act(() => {
      container.querySelector<HTMLButtonElement>('[data-cf-tp-vertical="books_comics"]')?.click()
    })
    expect(container.querySelector('[data-cf-tp-vertical="books_comics"]')?.getAttribute("aria-pressed")).toBe("true")
    expect(container.querySelector("[data-cf-tp-status]")?.textContent).toContain("Sách & Truyện tranh")

    // Add a 5th tier -> add button becomes disabled; remove down to 3 -> remove buttons become disabled
    const addTierBtn = container.querySelector<HTMLButtonElement>("[data-cf-tp-add-tier]")!
    act(() => {
      addTierBtn.click()
    })
    expect(container.querySelectorAll("[data-cf-tp-tier-row]")).toHaveLength(5)
    expect(addTierBtn.disabled).toBe(true)

    act(() => {
      container.querySelector<HTMLButtonElement>('[data-cf-tp-remove-tier="tier-early-bird"]')?.click()
    })
    act(() => {
      container.querySelector<HTMLButtonElement>('[data-cf-tp-remove-tier="tier-standard"]')?.click()
    })
    expect(container.querySelectorAll("[data-cf-tp-tier-row]")).toHaveLength(3)
    const remainingRemoveBtns = Array.from(container.querySelectorAll<HTMLButtonElement>("[data-cf-tp-remove-tier]"))
    expect(remainingRemoveBtns.every((btn) => btn.disabled)).toBe(true)

    // Remove a stretch goal down to 2 and re-add to 3
    act(() => {
      container.querySelector<HTMLButtonElement>('[data-cf-tp-remove-sg="sg-200"]')?.click()
    })
    expect(container.querySelectorAll("[data-cf-tp-sg-row]")).toHaveLength(2)
    expect(
      Array.from(container.querySelectorAll<HTMLButtonElement>("[data-cf-tp-remove-sg]")).every((btn) => btn.disabled)
    ).toBe(true)
    act(() => {
      container.querySelector<HTMLButtonElement>("[data-cf-tp-add-sg]")?.click()
    })
    expect(container.querySelectorAll("[data-cf-tp-sg-row]")).toHaveLength(3)

    // Reset back to Indie Game & Board Game preset
    act(() => {
      container.querySelector<HTMLButtonElement>('[data-cf-tp-vertical="indie_game"]')?.click()
    })
    expect(container.querySelectorAll("[data-cf-tp-tier-row]")).toHaveLength(4)

    const setInputValue = (selector: string, val: string) => {
      const el = container.querySelector<HTMLInputElement>(selector)!
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set
      act(() => {
        setter?.call(el, val)
        el.dispatchEvent(new Event("input", { bubbles: true }))
      })
    }

    // Trigger negative tier margin warning (price 100.000 < COGS 135.000 + ship 28.000)
    setInputValue("#cf-tp-tier-tier-early-bird-priceVnd", "100000")
    expect(container.querySelector("[data-cf-tp-negative-alert]")).not.toBeNull()
    expect(
      container.querySelector('[data-cf-tp-tier-row="tier-early-bird"]')?.getAttribute("data-cf-tp-tier-health")
    ).toBe("negative")

    // Restore healthy price and trigger Stretch Goal margin erosion alert (500.000/SP upgrade cost at 150%)
    setInputValue("#cf-tp-tier-tier-early-bird-priceVnd", "390000")
    expect(container.querySelector("[data-cf-tp-negative-alert]")).toBeNull()

    setInputValue("#cf-tp-sg-sg-150-addedCostPerUnitVnd", "500000")
    expect(container.querySelector("[data-cf-tp-stretch-danger-alert]")).not.toBeNull()
    expect(container.querySelector('[data-cf-tp-sg-row="sg-150"]')?.getAttribute("data-cf-tp-sg-status")).toBe("danger")
    expect(container.querySelector('[data-cf-tp-sg-warning="sg-150"]')?.textContent).toContain("tối đa")

    // Restore healthy stretch goal cost
    setInputValue("#cf-tp-sg-sg-150-addedCostPerUnitVnd", "32000")
    expect(container.querySelector("[data-cf-tp-stretch-danger-alert]")).toBeNull()

    // Decree 13 PII guard on tier name blocks PII from handoff preview
    setInputValue("#cf-tp-tier-tier-early-bird-name", "Early Bird LH 0912345678")
    expect(container.querySelector("[data-cf-tp-pii-warning]")).not.toBeNull()
    expect(container.querySelector("[data-cf-tp-handoff-story-preview]")?.textContent).not.toContain("0912345678")

    // Export CSV
    const exportCsvBtn = container.querySelector<HTMLButtonElement>("[data-cf-tp-export-csv]")!
    act(() => {
      exportCsvBtn.click()
    })
    expect(createObjectUrl).toHaveBeenCalledTimes(1)
    expect(anchorClick).toHaveBeenCalledTimes(1)
    anchorClick.mockRestore()

    // CWE-598-safe sessionStorage handoff into /tao-chien-dich?kind=creative (zero tier titles/money in URL!)
    const handoffCta = container.querySelector<HTMLAnchorElement>("[data-cf-tp-handoff-cta]")!
    expect(handoffCta.getAttribute("href")).toBe("/tao-chien-dich?kind=creative")
    handoffCta.addEventListener("click", (e) => e.preventDefault())
    act(() => {
      handoffCta.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }))
    })
    const staged = readLaunchDraftSession()
    expect(staged).not.toBeNull()
    expect(staged?.kind).toBe("creative")
    expect(staged?.goalVnd).toBe(125_631_000)
    expect(staged?.summary).toContain("Indie Game & Board Game")
    expect(staged?.story).toContain("Cơ cấu bậc quà ủng hộ dự kiến")
    expect(staged?.story).toContain("Các mốc mở rộng (Stretch Goals)")
    expect(staged?.story).not.toContain("0912345678")
    expect(staged?.story).not.toContain("135.000") // Private COGS never leaked into public story

    // When an unrelated user draft exists in sessionStorage, handoff pauses with explicit overwrite confirmation
    window.sessionStorage.clear()
    writeLaunchDraftSession({ kind: "charity", title: "Bản nháp cũ", goalVnd: 10_000_000 })
    const preservedEvt = new MouseEvent("click", { bubbles: true, cancelable: true })
    act(() => {
      handoffCta.dispatchEvent(preservedEvt)
    })
    expect(preservedEvt.defaultPrevented).toBe(true)
    expect(container.querySelector("[data-cf-tp-overwrite-prompt]")).not.toBeNull()
    expect(container.querySelector("[data-cf-tp-keep-existing]")?.getAttribute("href")).toBe("/tao-chien-dich")
    expect(readLaunchDraftSession()?.title).toBe("Bản nháp cũ")

    // Clicking explicit overwrite updates sessionStorage with the planner draft
    const overwriteBtn = container.querySelector<HTMLAnchorElement>("[data-cf-tp-overwrite-confirm]")!
    overwriteBtn.addEventListener("click", (e) => e.preventDefault())
    act(() => {
      overwriteBtn.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }))
    })
    expect(readLaunchDraftSession()?.kind).toBe("creative")
    expect(readLaunchDraftSession()?.story).toContain("Cơ cấu bậc quà ủng hộ dự kiến")

    // Unblurred invalid draft string blocks CSV export synchronously
    setInputValue("#cf-tp-tier-tier-early-bird-priceVnd", "not-a-number")
    act(() => {
      exportCsvBtn.click()
    })
    expect(createObjectUrl).toHaveBeenCalledTimes(1)
    expect(container.querySelector("[data-cf-tp-status]")?.getAttribute("role")).toBe("alert")
  })

  it("preserves numeric drafts on blur when adding a tier or removing/re-adding a stretch goal as the very first interaction after mount", () => {
    act(() => {
      root.render(createElement(CrowdfundingCalculatorClient))
    })

    // First interaction: click "+ Thêm bậc quà" before any other edit
    const addTierBtn = container.querySelector<HTMLButtonElement>("[data-cf-tp-add-tier]")!
    act(() => {
      addTierBtn.click()
    })
    expect(container.querySelector("[data-cf-tp-status]")?.textContent).toContain("Đã thêm bậc quà")

    const newPrice = container.querySelector<HTMLInputElement>("#cf-tp-tier-tier-custom-5-priceVnd")!
    const newCogs = container.querySelector<HTMLInputElement>("#cf-tp-tier-tier-custom-5-unitCogsVnd")!
    const newBackers = container.querySelector<HTMLInputElement>("#cf-tp-tier-tier-custom-5-estimatedBackers")!
    const initialPrice = newPrice.value
    const initialCogs = newCogs.value
    const initialBackers = newBackers.value
    expect(initialPrice).not.toBe("0")
    expect(initialCogs).not.toBe("0")
    expect(initialBackers).not.toBe("0")

    // Focusing and blurring without typing must NOT zero out any newly added tier inputs
    for (const input of [newPrice, newCogs, newBackers]) {
      act(() => {
        input.focus()
        input.blur()
      })
    }
    expect(newPrice.value).toBe(initialPrice)
    expect(newCogs.value).toBe(initialCogs)
    expect(newBackers.value).toBe(initialBackers)

    // Fresh mount: remove then re-add a stretch goal as the very first interaction and verify blur preserves cost
    act(() => root.unmount())
    root = createRoot(container)
    act(() => {
      root.render(createElement(CrowdfundingCalculatorClient))
    })

    act(() => {
      container.querySelector<HTMLButtonElement>('[data-cf-tp-remove-sg="sg-200"]')?.click()
    })
    act(() => {
      container.querySelector<HTMLButtonElement>("[data-cf-tp-add-sg]")?.click()
    })
    expect(container.querySelector("[data-cf-tp-status]")?.textContent).toContain("Đã thêm mốc mở rộng")

    const newSgCost = container.querySelector<HTMLInputElement>("#cf-tp-sg-sg-custom-3-addedCostPerUnitVnd")!
    const initialSgCost = newSgCost.value
    expect(initialSgCost).not.toBe("0")
    act(() => {
      newSgCost.focus()
      newSgCost.blur()
    })
    expect(newSgCost.value).toBe(initialSgCost)
  })
})
