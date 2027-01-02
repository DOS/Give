// @vitest-environment happy-dom
import { act, createElement } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { LAUNCH_DRAFT_SESSION_STORAGE_KEY, readLaunchDraftSession } from "@/app/tao-chien-dich/launch-draft"
import * as canvasCards from "@/lib/canvas-cards"
import { DECREE_93_CRITERIA, DECREE_93_STORAGE_KEY } from "@/lib/decree-93-checklist"
import { DECREE_93_SHARE_COPY_LABEL } from "@/lib/decree-93-share-caption"
import { detectTextPiiKinds } from "@/lib/pii-guard"
import { installRadixDomPolyfills } from "@/test-utils/radix-dom"

import { DECREE_93_CARD_EXPORT_BUTTON_LABEL } from "./Decree93CardExportButton"
import {
  buildDecree93LaunchHref,
  Decree93ChecklistClient,
  sanitizeDecree93LaunchTitle,
} from "./Decree93ChecklistClient"

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined
}

let container: HTMLDivElement
let root: Root
let restorePolyfills: () => void

beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  restorePolyfills = installRadixDomPolyfills()
  window.localStorage.clear()
  window.sessionStorage.clear()
  container = document.createElement("div")
  document.body.append(container)
  root = createRoot(container)
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
  window.localStorage.clear()
  window.sessionStorage.clear()
  vi.restoreAllMocks()
  restorePolyfills()
})

function renderChecklist() {
  act(() => {
    root.render(createElement(Decree93ChecklistClient))
  })
}

function normalizeText(value: string | null | undefined): string {
  return (value ?? "")
    .replace(/\u00a0/g, " ")
    .replace(/\s+/g, " ")
    .trim()
}

function setInputValue(input: HTMLInputElement, value: string) {
  const valueSetter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set
  valueSetter?.call(input, value)
  input.dispatchEvent(new Event("input", { bubbles: true }))
}

function setSelectValue(select: HTMLSelectElement, value: string) {
  const valueSetter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")?.set
  valueSetter?.call(select, value)
  select.dispatchEvent(new Event("change", { bubbles: true }))
}

describe("Decree93ChecklistClient interactive flow (DOS/Give#543)", () => {
  it("renders all 10 criteria, updates live score/tiers/action plan/aria-live, and persists to localStorage without fetch", () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch")
    renderChecklist()

    // Initial state: 0/10 high_risk, 10 action items
    expect(container.querySelectorAll("[data-criterion-row]")).toHaveLength(10)
    expect(normalizeText(container.querySelector("[data-score-value]")?.textContent)).toBe("0/10")
    expect(normalizeText(container.querySelector("[data-score-percentage]")?.textContent)).toBe("(0%)")
    expect(container.querySelector('[data-compliance-tier="high_risk"]')).not.toBeNull()
    expect(container.querySelectorAll("[data-action-item]")).toHaveLength(10)
    expect(container.querySelector("[data-legal-disclaimer]")).not.toBeNull()

    // Toggle first 7 criteria -> transitions from high_risk to partial (7/10, 70%)
    for (const criterion of DECREE_93_CRITERIA.slice(0, 7)) {
      const checkbox = container.querySelector<HTMLButtonElement>(`#nd93-check-${criterion.id}`)!
      act(() => {
        checkbox.click()
      })
    }

    expect(normalizeText(container.querySelector("[data-score-value]")?.textContent)).toBe("7/10")
    expect(normalizeText(container.querySelector("[data-score-percentage]")?.textContent)).toBe("(70%)")
    expect(container.querySelector('[data-compliance-tier="partial"]')).not.toBeNull()
    expect(container.querySelectorAll("[data-action-item]")).toHaveLength(3)
    expect(normalizeText(container.querySelector("[data-checklist-live]")?.textContent)).toContain("7/10")
    expect(normalizeText(container.querySelector('[data-phase-score="before"]')?.textContent)).toContain("3/3")
    expect(normalizeText(container.querySelector('[data-phase-score="during"]')?.textContent)).toContain("3/3")
    expect(normalizeText(container.querySelector('[data-phase-score="after"]')?.textContent)).toContain("1/4")

    // Verify safe browser-local persistence
    const stored = JSON.parse(window.localStorage.getItem(DECREE_93_STORAGE_KEY) ?? "[]") as string[]
    expect(stored).toHaveLength(7)

    // Check all -> 10/10 ready tier, zero missing action items
    const checkAllButton = container.querySelector<HTMLButtonElement>("[data-check-all]")!
    act(() => {
      checkAllButton.click()
    })
    expect(normalizeText(container.querySelector("[data-score-value]")?.textContent)).toBe("10/10")
    expect(container.querySelector('[data-compliance-tier="ready"]')).not.toBeNull()
    expect(container.querySelectorAll("[data-action-item]")).toHaveLength(0)

    // Reset -> back to 0/10 and clears localStorage entry
    const resetButton = container.querySelector<HTMLButtonElement>("[data-reset-checklist]")!
    act(() => {
      resetButton.click()
    })
    expect(normalizeText(container.querySelector("[data-score-value]")?.textContent)).toBe("0/10")
    expect(container.querySelector('[data-compliance-tier="high_risk"]')).not.toBeNull()
    expect(window.localStorage.getItem(DECREE_93_STORAGE_KEY)).toBeNull()

    // Strictly browser-local: zero network requests
    expect(fetchSpy).not.toHaveBeenCalled()
  })

  it("hydrates valid state from localStorage and degrades gracefully when storage throws", () => {
    window.localStorage.setItem(
      DECREE_93_STORAGE_KEY,
      JSON.stringify(["dedicated-bank-account", "public-opening-notice", "invalid-id"])
    )
    renderChecklist()

    expect(normalizeText(container.querySelector("[data-score-value]")?.textContent)).toBe("2/10")
    expect(container.querySelector('[data-criterion-row="dedicated-bank-account"]')?.getAttribute("data-checked")).toBe(
      "true"
    )

    // Simulate private-browsing storage exception on write
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("QuotaExceededError")
    })
    const thirdCheckbox = container.querySelector<HTMLButtonElement>("#nd93-check-commune-committee-notice")!
    expect(() => {
      act(() => {
        thirdCheckbox.click()
      })
    }).not.toThrow()
    expect(normalizeText(container.querySelector("[data-score-value]")?.textContent)).toBe("3/10")
  })

  it("customizes Article 17 & Article 19 templates live, switches tabs, and triggers window.print()", () => {
    const printSpy = vi.fn()
    const originalPrint = window.print
    Object.defineProperty(window, "print", { value: printSpy, configurable: true, writable: true })
    try {
      renderChecklist()

      const organizerInput = container.querySelector<HTMLInputElement>("#nd93-organizer-name")!
      const titleInput = container.querySelector<HTMLInputElement>("#nd93-campaign-title")!
      const localityInput = container.querySelector<HTMLInputElement>("#nd93-target-locality")!

      // Labels are explicitly associated via htmlFor, and end-date label avoids an unconditional 90-day cap (DOS/Give#1252)
      expect(container.querySelector('label[for="nd93-organizer-name"]')).not.toBeNull()
      expect(container.querySelector('label[for="nd93-campaign-title"]')).not.toBeNull()
      expect(container.querySelector('label[for="nd93-target-locality"]')).not.toBeNull()
      expect(normalizeText(container.querySelector('label[for="nd93-end-date"]')?.textContent)).toBe(
        "Ngày kết thúc tiếp nhận"
      )
      expect(container.querySelector('label[for="nd93-end-date"]')?.textContent).not.toContain("≤ 90 ngày")
      expect(container.querySelector("#nd93-end-date-info")?.textContent).toContain("Khoản 2 Điều 8")
      expect(container.querySelector("#nd93-end-date-info")?.textContent).toContain("Ban Vận động cấp tỉnh trở lên")
      expect(container.querySelector("#nd93-start-date-info")?.textContent).toContain("ngày phát động cuộc vận động")
      expect(container.textContent).toContain("Khoản 2 Điều 8")
      expect(container.textContent).not.toContain("Điều 7")

      act(() => {
        setInputValue(organizerInput, "CLB Tình Nguyện Ánh Dương")
        setInputValue(titleInput, "Áo ấm vùng cao 2026")
        setInputValue(localityInput, "Xã Mường Tè, Lai Châu")
      })

      const openingPreview = container.querySelector<HTMLElement>('[data-template-preview="opening"]')!
      expect(openingPreview.textContent).toContain("CLB Tình Nguyện Ánh Dương")
      expect(openingPreview.textContent).toContain("Áo ấm vùng cao 2026")
      expect(openingPreview.textContent).toContain("Xã Mường Tè, Lai Châu")
      expect(openingPreview.textContent).toContain("Điều 17 Nghị định 93/2021/NĐ-CP")

      // Switch to Mẫu 2 tab
      const closingTab = container.querySelector<HTMLButtonElement>('[data-template-tab="closing"]')!
      act(() => {
        closingTab.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, button: 0 }))
        closingTab.click()
      })
      expect(closingTab.getAttribute("aria-selected")).toBe("true")

      const closingPreview = container.querySelector<HTMLElement>('[data-template-preview="closing"]')!
      expect(closingPreview.textContent).toContain("CLB Tình Nguyện Ánh Dương")
      expect(closingPreview.textContent).toContain("Áo ấm vùng cao 2026")
      expect(closingPreview.textContent).toContain("Điều 19 Nghị định 93/2021/NĐ-CP")

      // Print button triggers window.print()
      const printBtn = container.querySelector<HTMLButtonElement>("[data-print-checklist]")!
      act(() => {
        printBtn.click()
      })
      expect(printSpy).toHaveBeenCalledTimes(1)
    } finally {
      Object.defineProperty(window, "print", { value: originalPrint, configurable: true, writable: true })
    }
  })

  it("ensures every checklist row exposes a >= 44px clickable label touch target and focus-within ring (DOS/Give#676)", () => {
    renderChecklist()

    const rows = [...container.querySelectorAll<HTMLElement>("[data-criterion-row]")]
    expect(rows).toHaveLength(10)

    for (const row of rows) {
      const rowClasses = row.className.split(/\s+/)
      expect(rowClasses).toEqual(
        expect.arrayContaining(["relative", "min-h-11", "focus-within:ring-2", "focus-within:ring-primary"])
      )

      const label = row.querySelector("label")!
      expect(label).not.toBeNull()
      const labelClasses = label.className.split(/\s+/)
      expect(labelClasses).toEqual(
        expect.arrayContaining(["min-h-11", "before:absolute", "before:inset-0", "focus-visible:outline-primary"])
      )
    }

    // Clicking the stretched label toggles the associated checkbox cleanly.
    const firstRow = rows[0]!
    const firstLabel = firstRow.querySelector("label")!
    act(() => {
      firstLabel.click()
    })
    expect(firstRow.getAttribute("data-checked")).toBe("true")
    expect(normalizeText(container.querySelector("[data-score-value]")?.textContent)).toBe("1/10")

    // Every criterion row mounts a concise InfoTip popover + native <details> disclosure above the stretched label (DOS/Give#698).
    for (const row of rows) {
      const tipTrigger = row.querySelector<HTMLButtonElement>('[data-slot="infotip-trigger"]')
      const tipPopover = row.querySelector<HTMLDivElement>('[data-slot="infotip-popover"][popover="auto"]')
      const automationDetails = row.querySelector<HTMLDetailsElement>("details[data-criterion-automation]")
      const automationSummary = automationDetails?.querySelector("summary")
      expect(tipTrigger).not.toBeNull()
      expect(tipPopover).not.toBeNull()
      expect((tipTrigger?.getAttribute("aria-label") ?? "").length).toBeGreaterThan(10)
      expect((tipPopover?.textContent ?? "").length).toBeLessThan(320)
      expect(automationDetails).not.toBeNull()
      expect(normalizeText(automationSummary?.textContent)).toBe("Cách Give.vn tự động hóa")
      expect((automationDetails?.textContent ?? "").length).toBeGreaterThan(40)
    }
    const firstTipTrigger = firstRow.querySelector<HTMLButtonElement>('[data-slot="infotip-trigger"]')!
    const firstSummary = firstRow.querySelector<HTMLElement>("details[data-criterion-automation] summary")!
    act(() => {
      firstTipTrigger.click()
      firstSummary.click()
    })
    expect(firstRow.getAttribute("data-checked")).toBe("true")
    expect(normalizeText(container.querySelector("[data-score-value]")?.textContent)).toBe("1/10")
  })

  it("bridges a PII-scrubbed campaign title via sessionStorage with zero ?title= in /tao-chien-dich URLs, fixes dotted-phone calendar-date bypass, and avoids double-sanitization (DOS/Give#809 & #819)", () => {
    // Non-PII titles, multi-year spans, calendar dates, and currency-suffixed VND amounts are preserved cleanly.
    expect(sanitizeDecree93LaunchTitle("Áo ấm vùng cao mùa đông 2026")).toBe("Áo ấm vùng cao mùa đông 2026")
    expect(sanitizeDecree93LaunchTitle("Xây 2 phòng học điểm trường 2026 - 2027")).toBe(
      "Xây 2 phòng học điểm trường 2026 - 2027"
    )
    expect(sanitizeDecree93LaunchTitle("Học bổng giai đoạn 2026 2027 2028")).toBe("Học bổng giai đoạn 2026 2027 2028")
    expect(sanitizeDecree93LaunchTitle("Khẩn cấp từ 15.12.2026 đến 15.02.2027")).toBe(
      "Khẩn cấp từ 15.12.2026 đến 15.02.2027"
    )
    expect(sanitizeDecree93LaunchTitle("Cứu trợ ngày 12/12/2026")).toBe("Cứu trợ ngày 12/12/2026")
    expect(sanitizeDecree93LaunchTitle("Cứu trợ ngày 12.12.2026")).toBe("Cứu trợ ngày 12.12.2026")
    expect(sanitizeDecree93LaunchTitle("Đợt 1 (12.12.2026 - 31.12.2026)")).toBe("Đợt 1 (12.12.2026 - 31.12.2026)")
    expect(sanitizeDecree93LaunchTitle("Quyên góp 100.000.000đ xây cầu")).toBe("Quyên góp 100.000.000đ xây cầu")
    expect(sanitizeDecree93LaunchTitle("Mục tiêu 1.000.000.000 ₫ cho điểm trường")).toBe(
      "Mục tiêu 1.000.000.000 ₫ cho điểm trường"
    )
    expect(sanitizeDecree93LaunchTitle("Xây cầu vùng cao 150.000.000")).toBe("Xây cầu vùng cao 150.000.000")
    expect(sanitizeDecree93LaunchTitle("Xây cầu vùng cao 500 triệu")).toBe("Xây cầu vùng cao 500 triệu")
    expect(sanitizeDecree93LaunchTitle("Gây quỹ 1.500.000.000 xây trường")).toBe("Gây quỹ 1.500.000.000 xây trường")

    // Dotted/dashed/spaced phones whose trailing digits resemble DD.MM.YYYY or grouped VND cannot bypass scrubbing (#819).
    expect(sanitizeDecree93LaunchTitle("Hỗ trợ 09.12.12.2026")).toBe("Hỗ trợ")
    expect(sanitizeDecree93LaunchTitle("Hỗ trợ 09-12-12-2026")).toBe("Hỗ trợ")
    expect(sanitizeDecree93LaunchTitle("Hỗ trợ 09 12.12.2026")).toBe("Hỗ trợ")
    expect(sanitizeDecree93LaunchTitle("Hỗ trợ (028) 12.12.2026")).toBe("Hỗ trợ")
    expect(sanitizeDecree93LaunchTitle("Hỗ trợ 12.12.2026.89")).toBe("Hỗ trợ")
    expect(sanitizeDecree93LaunchTitle("Hỗ trợ 091.1.200.000")).toBe("Hỗ trợ")

    // Labeled 6-8 digit accounts, glued/standalone/grouped 9+ digit bank accounts & CCCDs leave zero digits.
    expect(sanitizeDecree93LaunchTitle("STK 150.000.000")).toBe("STK")
    expect(sanitizeDecree93LaunchTitle("Áo ấm 2026 STK12345678 ACB")).toBe("Áo ấm 2026 STK ACB")
    expect(sanitizeDecree93LaunchTitle("Áo ấm 2026 STK: 1234 5678 ACB")).toBe("Áo ấm 2026 STK ACB")
    expect(sanitizeDecree93LaunchTitle("Áo ấm 2026 STK19034567890123 MB Bank")).toBe("Áo ấm 2026 STK MB Bank")
    expect(sanitizeDecree93LaunchTitle("Cứu trợ lũ lụt 0351000123456 Vietcombank")).toBe("Cứu trợ lũ lụt Vietcombank")
    expect(sanitizeDecree93LaunchTitle("Hỗ trợ viện phí 1903 4567 8901 23")).toBe("Hỗ trợ viện phí")
    expect(sanitizeDecree93LaunchTitle("Hỗ trợ bệnh nhi CCCD079200012345")).toBe("Hỗ trợ bệnh nhi CCCD")
    expect(sanitizeDecree93LaunchTitle("Hỗ trợ bệnh nhi CCCD 079200 012345")).toBe("Hỗ trợ bệnh nhi CCCD")
    expect(sanitizeDecree93LaunchTitle("Cứu trợ STK 0071-00123456 Vietcombank")).toBe("Cứu trợ STK Vietcombank")
    expect(sanitizeDecree93LaunchTitle("Cứu trợ STK 0071-000123456 Vietcombank")).toBe("Cứu trợ STK Vietcombank")
    expect(sanitizeDecree93LaunchTitle("Cứu trợ STK 19034 56789 Techcombank")).toBe("Cứu trợ STK Techcombank")
    expect(sanitizeDecree93LaunchTitle("Cứu trợ STK 2026 4567 8901 ACB")).toBe("Cứu trợ STK ACB")
    expect(sanitizeDecree93LaunchTitle("Áo ấm 2026 0901 234 567")).toBe("Áo ấm 2026")
    expect(sanitizeDecree93LaunchTitle("Áo ấm 2026 (0901234567)")).toBe("Áo ấm 2026")

    // Emails (spaced & punctuation-adjacent), VN phones (including 3-3-2-2 and (+84)), and international phones scrub cleanly.
    expect(sanitizeDecree93LaunchTitle("Áo ấm liên hệ an.nguyen@tochuc.org.vn")).toBe("Áo ấm liên hệ")
    expect(sanitizeDecree93LaunchTitle("Áo ấm vùng cao,an@tochuc.vn")).toBe("Áo ấm vùng cao")
    expect(sanitizeDecree93LaunchTitle("Áo ấm vùng cao—an@tochuc.vn")).toBe("Áo ấm vùng cao")
    expect(sanitizeDecree93LaunchTitle("Bữa cơm vùng cao 0901.234.567")).toBe("Bữa cơm vùng cao")
    expect(sanitizeDecree93LaunchTitle("Bữa cơm vùng cao 0901.200.000")).toBe("Bữa cơm vùng cao")
    expect(sanitizeDecree93LaunchTitle("Bữa cơm vùng cao +84 901.200.000")).toBe("Bữa cơm vùng cao")
    expect(sanitizeDecree93LaunchTitle("Bữa cơm vùng cao 090 123 45 67")).toBe("Bữa cơm vùng cao")
    expect(sanitizeDecree93LaunchTitle("Bữa cơm vùng cao +84 901234567")).toBe("Bữa cơm vùng cao")
    expect(sanitizeDecree93LaunchTitle("Bữa cơm vùng cao +84 901 234 567")).toBe("Bữa cơm vùng cao")
    expect(sanitizeDecree93LaunchTitle("Bữa cơm vùng cao (+84) 912-345-678")).toBe("Bữa cơm vùng cao")
    expect(sanitizeDecree93LaunchTitle("Học bổng vùng cao +1 (415) 555-2671")).toBe("Học bổng vùng cao")
    expect(sanitizeDecree93LaunchTitle("Học bổng vùng cao +44 207 946 0958")).toBe("Học bổng vùng cao")

    // Pure-PII (including dotted phone 09.12.12.2026) or empty titles keep ?kind=charity so Step 1 stays charity.
    const purePiiHref = buildDecree93LaunchHref({
      campaignTitle: "09.12.12.2026 0901234567 an@example.com 19034567890123",
    })
    expect(purePiiHref).toBe("/tao-chien-dich?kind=charity")
    expect(buildDecree93LaunchHref({ campaignTitle: "   " })).toBe("/tao-chien-dich?kind=charity")

    // Newly generated launch URLs carry ONLY ?kind=charity (never ?title= or organizer/bank fields, #819).
    const urlFromUntrusted = buildDecree93LaunchHref({
      campaignTitle: "Áo ấm vùng cao 2026 — STK0351000123456 — 09.12.12.2026 — an@example.com",
      organizerName: "Nguyễn Văn An",
      bankAccountInfo: "19034567890123 — Techcombank — NGUYEN VAN AN",
      bankAccountNote: "19034567890123 Techcombank",
      targetLocality: "Xã Mường Tè, Lai Châu",
    })
    const parsedUrl = new URL(urlFromUntrusted, "https://give.vn")
    expect(parsedUrl.pathname).toBe("/tao-chien-dich")
    expect([...parsedUrl.searchParams.keys()]).toEqual(["kind"])
    expect(parsedUrl.searchParams.get("kind")).toBe("charity")
    expect(parsedUrl.searchParams.has("title")).toBe(false)
    expect(urlFromUntrusted).toBe("/tao-chien-dich?kind=charity")

    const preventAnchorNav = (event: MouseEvent) => event.preventDefault()
    document.addEventListener("click", preventAnchorNav)
    try {
      // Live interactive DOM verification on Decree93ChecklistClient
      renderChecklist()
      const launchCta = container.querySelector<HTMLAnchorElement>("[data-nd93-launch-cta]")!
      const budgetCta = container.querySelector<HTMLAnchorElement>("[data-nd93-budget-cta]")!
      expect(launchCta).not.toBeNull()
      expect(budgetCta?.getAttribute("href")).toBe("/du-toan")
      expect(launchCta.getAttribute("href")).toBe("/tao-chien-dich?kind=charity")

      const organizerInput = container.querySelector<HTMLInputElement>("#nd93-organizer-name")!
      const titleInput = container.querySelector<HTMLInputElement>("#nd93-campaign-title")!
      const bankInput = container.querySelector<HTMLInputElement>("#nd93-bank-account")!

      act(() => {
        setInputValue(organizerInput, "Nguyễn Văn An - 0988777666")
        setInputValue(bankInput, "19034567890123 — Techcombank — NGUYEN VAN AN")
        setInputValue(titleInput, "Áo ấm vùng cao 2026 STK19034567890123 LH 09.12.12.2026 an@tochuc.vn")
      })

      const liveHref = launchCta.getAttribute("href") ?? ""
      const liveParsed = new URL(liveHref, "https://give.vn")
      expect(liveParsed.pathname).toBe("/tao-chien-dich")
      expect([...liveParsed.searchParams.keys()]).toEqual(["kind"])
      expect(liveParsed.searchParams.get("kind")).toBe("charity")
      expect(liveParsed.searchParams.has("title")).toBe(false)
      expect(liveHref).not.toContain("title=")

      act(() => {
        launchCta.click()
      })
      const storedDraft = readLaunchDraftSession()
      expect(storedDraft).not.toBeNull()
      expect(storedDraft?.kind).toBe("charity")
      expect(storedDraft?.title).toBe("Áo ấm vùng cao 2026 STK LH")
      expect(storedDraft?.goalVnd).toBeNull()
      const rawSession = window.sessionStorage.getItem(LAUNCH_DRAFT_SESSION_STORAGE_KEY) ?? ""
      expect(rawSession).not.toContain("Nguyễn Văn An")
      expect(rawSession).not.toContain("0988777666")
      expect(rawSession).not.toContain("19034567890123")
      expect(rawSession).not.toContain("09.12.12.2026")
      expect(rawSession).not.toContain("12.12.2026")
      expect(rawSession).not.toContain("Techcombank")
      expect(rawSession).not.toContain("an@tochuc.vn")

      // Single-pass sanitization: preview copy and sessionStorage handoff match without double-scrubbing (#819).
      expect(sanitizeDecree93LaunchTitle("Áo ấm 1234 [0901234567] 56789")).toBe("Áo ấm 1234 56789")
      expect(sanitizeDecree93LaunchTitle("Áo ấm 1234 56789")).toBe("Áo ấm")
      act(() => {
        setInputValue(titleInput, "Áo ấm 1234 [0901234567] 56789")
      })
      expect(normalizeText(container.querySelector("[data-nd93-launch-bridge]")?.textContent)).toContain(
        "“Áo ấm 1234 56789”"
      )
      expect(launchCta.getAttribute("href")).toBe("/tao-chien-dich?kind=charity")
      act(() => {
        launchCta.click()
      })
      expect(readLaunchDraftSession()?.title).toBe("Áo ấm 1234 56789")

      // Private-browsing fallback: storage exception on click never throws or puts ?title= into href.
      const originalDescriptor = Object.getOwnPropertyDescriptor(window, "sessionStorage")
      Object.defineProperty(window, "sessionStorage", {
        configurable: true,
        get() {
          throw new Error("QuotaExceededError")
        },
      })
      try {
        expect(() => {
          act(() => {
            launchCta.click()
          })
        }).not.toThrow()
        expect(launchCta.getAttribute("href")).toBe("/tao-chien-dich?kind=charity")
      } finally {
        if (originalDescriptor) {
          Object.defineProperty(window, "sessionStorage", originalDescriptor)
        } else {
          Reflect.deleteProperty(window, "sessionStorage")
        }
      }
    } finally {
      document.removeEventListener("click", preventAnchorNav)
    }
  })

  it("renders qualified advisory receiving-window feedback across unknown context, individual vs Article 6 org, launch date, and both Article 8(2) exceptions without blocking (DOS/Give#1217, #1252)", () => {
    renderChecklist()

    const organizerTypeSelect = container.querySelector<HTMLSelectElement>("#nd93-organizer-type")!
    const purposeSelect = container.querySelector<HTMLSelectElement>("#nd93-campaign-purpose")!
    const startInput = container.querySelector<HTMLInputElement>("#nd93-start-date")!
    const endInput = container.querySelector<HTMLInputElement>("#nd93-end-date")!

    // Empty initially: zero premature warnings, contextual Article 6 fields hidden until selected
    expect(container.querySelector("[data-date-range-status]")).toBeNull()
    expect(container.querySelector("#nd93-launch-date")).toBeNull()
    expect(container.querySelector("#nd93-extension-basis")).toBeNull()
    expect(startInput.getAttribute("aria-invalid")).toBeNull()
    expect(endInput.getAttribute("aria-invalid")).toBeNull()

    // Partial valid input: still quiet while waiting for the second date
    act(() => {
      setInputValue(startInput, "01/01/2026")
    })
    expect(container.querySelector("[data-date-range-status]")).toBeNull()

    // Partial typing mid-date (e.g. "15/1") shows no premature error before blur
    act(() => {
      setInputValue(startInput, "15/1")
    })
    expect(container.querySelector("[data-date-range-status]")).toBeNull()
    expect(startInput.getAttribute("aria-invalid")).toBeNull()

    // Blurring an incomplete or impossible calendar date shows gentle DD/MM/YYYY hint and marks only the invalid input
    act(() => {
      startInput.focus()
      startInput.blur()
    })
    expect(container.querySelector('[data-date-range-status="invalid_format"]')).not.toBeNull()
    expect(startInput.getAttribute("aria-invalid")).toBe("true")

    act(() => {
      setInputValue(startInput, "31/02/2026")
    })
    const invalidCallout = container.querySelector<HTMLElement>('[data-date-range-status="invalid_format"]')
    expect(invalidCallout).not.toBeNull()
    expect(normalizeText(invalidCallout?.textContent)).toContain("Nhập theo dạng DD/MM/YYYY, ví dụ 15/12/2026")
    expect(startInput.getAttribute("aria-invalid")).toBe("true")
    expect(endInput.getAttribute("aria-invalid")).toBeNull()
    expect(startInput.getAttribute("aria-describedby")).toContain("nd93-date-range-status")

    // Synthetic 01/01/2027 - 05/04/2027 (95 days) with unspecified organizer/purpose -> neutral advisory, NOT warning or compliance badge
    act(() => {
      setInputValue(startInput, "01/01/2027")
      startInput.focus()
      startInput.blur()
      setInputValue(endInput, "05/04/2027")
    })
    const unspecifiedCallout = container.querySelector<HTMLElement>('[data-date-range-status="advisory_unspecified"]')
    expect(unspecifiedCallout).not.toBeNull()
    expect(unspecifiedCallout?.className).toContain("bg-surface")
    expect(normalizeText(unspecifiedCallout?.textContent)).toContain("95 ngày lịch")
    expect(normalizeText(unspecifiedCallout?.textContent)).toContain("không phải kết luận tuân thủ hay vi phạm")
    expect(normalizeText(unspecifiedCallout?.textContent)).toContain("Ban Vận động cấp tỉnh trở lên")
    expect(normalizeText(unspecifiedCallout?.textContent)).toContain("không tự gia hạn")
    expect(normalizeText(unspecifiedCallout?.textContent)).toContain("Điểm a Khoản 1 Điều 9")
    expect(normalizeText(unspecifiedCallout?.textContent)).toContain("Điều 17 & Mẫu số 01 Phụ lục")
    expect(container.querySelector<HTMLButtonElement>('[data-download-template="opening"]')?.disabled).toBe(false)

    // Individual organizer -> neutral separate Article 17 / Annex Form 01 guidance for disaster relief,
    // Chapter III (Articles 22-24) for serious illness, and out-of-scope notice for other charitable causes
    act(() => {
      setSelectValue(organizerTypeSelect, "individual")
      setSelectValue(purposeSelect, "disaster_relief")
    })
    const individualCallout = container.querySelector<HTMLElement>('[data-date-range-status="advisory_individual"]')
    expect(individualCallout).not.toBeNull()
    expect(individualCallout?.className).toContain("bg-surface")
    expect(normalizeText(individualCallout?.textContent)).toContain("95 ngày lịch")
    expect(normalizeText(individualCallout?.textContent)).toContain("Điều 17 và Mẫu số 01 Phụ lục")
    expect(normalizeText(individualCallout?.textContent)).toContain("không tự động đồng nhất")

    act(() => {
      setSelectValue(purposeSelect, "serious_illness")
    })
    const individualIllnessCallout = container.querySelector<HTMLElement>(
      '[data-date-range-status="advisory_individual"]'
    )
    expect(normalizeText(individualIllnessCallout?.textContent)).toContain("Chương III (Điều 22–24)")
    expect(normalizeText(individualIllnessCallout?.textContent)).toContain("ngoài phạm vi Khoản 2 Điều 8")

    act(() => {
      setSelectValue(purposeSelect, "other_charitable")
    })
    const individualOtherCallout = container.querySelector<HTMLElement>(
      '[data-date-range-status="advisory_individual"]'
    )
    expect(normalizeText(individualOtherCallout?.textContent)).toContain(
      "ngoài phạm vi Khoản 2 Điều 8 và thủ tục cứu trợ thiên tai tại Điều 17"
    )
    expect(normalizeText(individualOtherCallout?.textContent)).toContain(
      "không có nghĩa là không có quy định pháp luật hay cam kết thời hạn áp dụng"
    )

    // Article 6 organization + other charitable purpose -> neutral outside Article 8(2), clarifying law/commitments still apply
    act(() => {
      setSelectValue(organizerTypeSelect, "article_6_organization")
      setSelectValue(purposeSelect, "other_charitable")
    })
    const outsideCallout = container.querySelector<HTMLElement>('[data-date-range-status="advisory_outside_article_8"]')
    expect(outsideCallout).not.toBeNull()
    expect(outsideCallout?.className).toContain("bg-surface")
    expect(normalizeText(outsideCallout?.textContent)).toContain("95 ngày lịch")
    expect(normalizeText(outsideCallout?.textContent)).toContain(
      "không có nghĩa là không có quy định pháp luật hay thời hạn cam kết áp dụng"
    )

    // Article 6 organization + disaster relief -> reveals launchDate & extensionBasis controls
    act(() => {
      setSelectValue(purposeSelect, "disaster_relief")
    })
    const launchInput = container.querySelector<HTMLInputElement>("#nd93-launch-date")!
    const extensionSelect = container.querySelector<HTMLSelectElement>("#nd93-extension-basis")!
    expect(launchInput).not.toBeNull()
    expect(extensionSelect).not.toBeNull()

    // 95 days with no extension basis -> calm advisory warning citing both exceptions & non-self-authorization
    const overCallout = container.querySelector<HTMLElement>('[data-date-range-status="article_8_over_90_days"]')
    expect(overCallout).not.toBeNull()
    expect(normalizeText(overCallout?.textContent)).toContain("95 ngày lịch")
    expect(normalizeText(overCallout?.textContent)).toContain("ngày phát động cuộc vận động")
    expect(normalizeText(overCallout?.textContent)).toContain("cam kết với tổ chức, cá nhân đóng góp")
    expect(normalizeText(overCallout?.textContent)).toContain("Ban Vận động cấp tỉnh trở lên quyết định kéo dài")
    expect(normalizeText(overCallout?.textContent)).toContain("đơn vị vận động không tự quyết định gia hạn")
    expect(normalizeText(overCallout?.textContent)).toContain("Điểm a Khoản 1 Điều 9")
    expect(normalizeText(overCallout?.textContent)).toContain("không phải kết luận vi phạm và không chặn tải biểu mẫu")

    // Selecting either statutory extension pathway switches to neutral/info advisory and updates Mẫu 1 live
    act(() => {
      setSelectValue(extensionSelect, "committee_decision")
    })
    const committeeCallout = container.querySelector<HTMLElement>(
      '[data-date-range-status="article_8_exception_documented"]'
    )
    expect(committeeCallout).not.toBeNull()
    expect(committeeCallout?.className).toContain("bg-surface")
    expect(normalizeText(committeeCallout?.textContent)).toContain("Ban Vận động cấp tỉnh trở lên")
    expect(normalizeText(committeeCallout?.textContent)).toContain("không phải xác nhận hợp lệ về mặt pháp lý")
    expect(container.querySelector('[data-template-preview="opening"]')?.textContent).toContain(
      "quyết định của Ban Vận động cấp tỉnh trở lên"
    )

    act(() => {
      setSelectValue(extensionSelect, "donor_commitment")
    })
    expect(
      normalizeText(container.querySelector('[data-date-range-status="article_8_exception_documented"]')?.textContent)
    ).toContain("cam kết với tổ chức, cá nhân đóng góp")
    expect(container.querySelector('[data-template-preview="opening"]')?.textContent).toContain(
      "theo cam kết với tổ chức, cá nhân đóng góp"
    )

    // Reset extension basis and test 89/90-day boundary + distinct earlier launch date pushing span over 90 days
    act(() => {
      setSelectValue(extensionSelect, "none")
      setInputValue(startInput, "01/01/2026")
      setInputValue(endInput, "30/03/2026")
    })
    const within89Callout = container.querySelector<HTMLElement>('[data-date-range-status="article_8_within_90_days"]')
    expect(within89Callout).not.toBeNull()
    expect(within89Callout?.className).toContain("bg-surface")
    expect(normalizeText(within89Callout?.textContent)).toContain("89 ngày lịch")
    expect(normalizeText(within89Callout?.textContent)).toContain("không phải xác nhận tuân thủ pháp luật")

    act(() => {
      setInputValue(endInput, "31/03/2026")
    })
    expect(
      normalizeText(container.querySelector('[data-date-range-status="article_8_within_90_days"]')?.textContent)
    ).toContain("90 ngày lịch")

    // Earlier campaign launch date (26/12/2025 -> 30/03/2026 = 95 days) triggers over-90 advisory even when receiving window is 89 days
    act(() => {
      setInputValue(endInput, "30/03/2026")
      setInputValue(launchInput, "26/12/2025")
    })
    const launchOverCallout = container.querySelector<HTMLElement>('[data-date-range-status="article_8_over_90_days"]')
    expect(launchOverCallout).not.toBeNull()
    expect(normalizeText(launchOverCallout?.textContent)).toContain("95 ngày lịch")
    expect(normalizeText(launchOverCallout?.textContent)).toContain("89 ngày lịch")

    // Editing a previously blurred valid date mid-keystroke stays quiet until blur
    act(() => {
      setInputValue(launchInput, "")
      setInputValue(startInput, "01/01/202")
    })
    expect(container.querySelector("[data-date-range-status]")).toBeNull()
    expect(startInput.getAttribute("aria-invalid")).toBeNull()

    // Reversed dates -> clear error and aria-invalid on the reversed inputs
    act(() => {
      setInputValue(startInput, "15/02/2027")
      setInputValue(endInput, "15/12/2026")
    })
    const reversedCallout = container.querySelector<HTMLElement>('[data-date-range-status="reversed"]')
    expect(reversedCallout).not.toBeNull()
    expect(normalizeText(reversedCallout?.textContent)).toContain("sớm hơn ngày bắt đầu")
    expect(startInput.getAttribute("aria-invalid")).toBe("true")
    expect(endInput.getAttribute("aria-invalid")).toBe("true")
  })

  it("downloads Mẫu 1 and Mẫu 2 as UTF-8 BOM .txt files locally with polite aria-live feedback and zero network or Web Storage PII writes (DOS/Give#1217)", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch")
    const capturedBlobs: Blob[] = []
    const capturedDownloads: string[] = []
    const createObjectUrlSpy = vi.spyOn(URL, "createObjectURL").mockImplementation((obj: Blob | MediaSource) => {
      capturedBlobs.push(obj as Blob)
      return `blob:mock-${capturedBlobs.length}`
    })
    vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {})
    const anchorClickSpy = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (
      this: HTMLAnchorElement
    ) {
      capturedDownloads.push(this.download)
    })

    renderChecklist()

    const organizerInput = container.querySelector<HTMLInputElement>("#nd93-organizer-name")!
    const titleInput = container.querySelector<HTMLInputElement>("#nd93-campaign-title")!
    const localityInput = container.querySelector<HTMLInputElement>("#nd93-target-locality")!
    const bankInput = container.querySelector<HTMLInputElement>("#nd93-bank-account")!
    const startInput = container.querySelector<HTMLInputElement>("#nd93-start-date")!
    const endInput = container.querySelector<HTMLInputElement>("#nd93-end-date")!

    act(() => {
      setInputValue(organizerInput, "Nguyễn Văn An")
      setInputValue(titleInput, "Cứu trợ bão lũ miền Trung 2026")
      setInputValue(localityInput, "Huyện Lệ Thủy, Quảng Bình")
      setInputValue(bankInput, "0123456789 - MB Bank - NGUYEN VAN AN")
      setInputValue(startInput, "01/01/2027")
      setInputValue(endInput, "05/04/2027")
    })

    const openingDownloadBtn = container.querySelector<HTMLButtonElement>('[data-download-template="opening"]')!
    const closingDownloadBtn = container.querySelector<HTMLButtonElement>('[data-download-template="closing"]')!
    expect(openingDownloadBtn).not.toBeNull()
    expect(closingDownloadBtn).not.toBeNull()
    expect(normalizeText(openingDownloadBtn.textContent)).toBe("Tải file .txt")
    expect(normalizeText(closingDownloadBtn.textContent)).toBe("Tải file .txt")
    expect(openingDownloadBtn.className.split(/\s+/)).toContain("min-h-11")
    expect(closingDownloadBtn.className.split(/\s+/)).toContain("min-h-11")

    // Download Mẫu 1 (Điều 17) — never blocked even for 95-day ranges, includes both statutory exceptions (DOS/Give#1252)
    act(() => {
      openingDownloadBtn.click()
    })
    expect(createObjectUrlSpy).toHaveBeenCalledTimes(1)
    expect(anchorClickSpy).toHaveBeenCalledTimes(1)
    expect(capturedDownloads[0]).toBe("mau-1-thong-bao-dieu-17-nd93.txt")
    expect(capturedBlobs[0]?.type).toBe("text/plain;charset=utf-8")
    const openingBytes = new Uint8Array(await capturedBlobs[0]!.arrayBuffer())
    expect([...openingBytes.slice(0, 3)]).toEqual([0xef, 0xbb, 0xbf])
    const openingText = new TextDecoder("utf-8", { ignoreBOM: true }).decode(openingBytes)
    expect(openingText.startsWith("\uFEFF")).toBe(true)
    expect(openingText).toContain("Điều 17 Nghị định 93/2021/NĐ-CP")
    expect(openingText).toContain("Nguyễn Văn An")
    expect(openingText).toContain("Cứu trợ bão lũ miền Trung 2026")
    expect(openingText).toContain("01/01/2027")
    expect(openingText).toContain("05/04/2027")
    expect(openingText).toContain("Ban Vận động cấp tỉnh trở lên")
    expect(openingText).toContain("Điểm a Khoản 1 Điều 9")
    expect(normalizeText(container.querySelector("[data-checklist-live]")?.textContent)).toContain(
      "mau-1-thong-bao-dieu-17-nd93.txt"
    )
    const firstDownloadSeq = container.querySelector("[data-live-seq]")?.getAttribute("data-live-seq")

    // Repeated download of the same template remounts the live announcement node for screen readers
    act(() => {
      openingDownloadBtn.click()
    })
    expect(createObjectUrlSpy).toHaveBeenCalledTimes(2)
    const secondDownloadSeq = container.querySelector("[data-live-seq]")?.getAttribute("data-live-seq")
    expect(Number(secondDownloadSeq)).toBeGreaterThan(Number(firstDownloadSeq))

    // Switch to Mẫu 2 and download (Điều 19)
    const closingTab = container.querySelector<HTMLButtonElement>('[data-template-tab="closing"]')!
    act(() => {
      closingTab.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, button: 0 }))
      closingTab.click()
    })
    act(() => {
      closingDownloadBtn.click()
    })
    expect(createObjectUrlSpy).toHaveBeenCalledTimes(3)
    expect(anchorClickSpy).toHaveBeenCalledTimes(3)
    expect(capturedDownloads[2]).toBe("mau-2-bao-cao-dieu-19-nd93.txt")
    expect(capturedBlobs[2]?.type).toBe("text/plain;charset=utf-8")
    const closingBytes = new Uint8Array(await capturedBlobs[2]!.arrayBuffer())
    expect([...closingBytes.slice(0, 3)]).toEqual([0xef, 0xbb, 0xbf])
    const closingText = new TextDecoder("utf-8", { ignoreBOM: true }).decode(closingBytes)
    expect(closingText.startsWith("\uFEFF")).toBe(true)
    expect(closingText).toContain("Điều 19 Nghị định 93/2021/NĐ-CP")
    expect(closingText).toContain("Nguyễn Văn An")
    expect(closingText).toContain("Huyện Lệ Thủy, Quảng Bình")
    expect(normalizeText(container.querySelector("[data-checklist-live]")?.textContent)).toContain(
      "mau-2-bao-cao-dieu-19-nd93.txt"
    )

    // Zero network requests & zero templateInput PII persisted in Web Storage
    expect(fetchSpy).not.toHaveBeenCalled()
    expect(window.localStorage.length).toBe(0)
    expect(window.sessionStorage.length).toBe(0)
  })

  it("renders a compact print:hidden borderless 1-click Decree 93 readiness pledge strip that updates live across score tiers and enforces strict Mẫu 1/2 zero-PII isolation (Give v112D, DOS/Give#1516)", async () => {
    const writeTextSpy = vi.fn().mockResolvedValue(undefined)
    const originalClipboard = navigator.clipboard
    const gtagSpy = vi.fn()
    const originalGtag = window.gtag
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText: writeTextSpy },
      configurable: true,
    })
    window.gtag = gtagSpy

    try {
      renderChecklist()

      const strip = container.querySelector<HTMLElement>("[data-nd93-share-pledge]")!
      expect(strip).not.toBeNull()
      // Borderless bg-surface panel, hidden in print, and NOT nested inside .card
      const stripClasses = strip.className.split(/\s+/)
      expect(stripClasses).toEqual(expect.arrayContaining(["bg-surface", "rounded-md", "min-w-0", "print:hidden"]))
      expect(stripClasses).not.toContain("card")
      expect(strip.closest(".card")).toBeNull()

      // InfoTip with descriptive label + native popover
      const tipTrigger = strip.querySelector<HTMLButtonElement>('[data-slot="infotip-trigger"]')!
      const tipPopover = strip.querySelector<HTMLDivElement>('[data-slot="infotip-popover"][popover="auto"]')!
      expect(tipTrigger).not.toBeNull()
      expect(tipPopover).not.toBeNull()
      expect((tipTrigger.getAttribute("aria-label") ?? "").length).toBeGreaterThan(15)

      // Collapsed-by-default <details> with accessible <summary> (zero headings or interactive controls inside <summary>)
      const details = strip.querySelector<HTMLDetailsElement>("[data-nd93-share-pledge-details]")!
      const summary = details.querySelector("summary")!
      const preview = strip.querySelector<HTMLPreElement>("[data-nd93-share-pledge-preview]")!
      expect(details.open).toBe(false)
      expect(details.firstElementChild).toBe(summary)
      expect(summary.className).toContain("focus-visible:outline-primary")
      expect(summary.className).toContain("min-h-11")
      expect(summary.querySelector("h1, h2, h3, h4, h5, h6, button, a, input")).toBeNull()

      // Secondary CopyButton with min-h-11
      const copyBtn = strip.querySelector<HTMLButtonElement>('[data-share-action="decree93-readiness-caption"]')!
      expect(copyBtn).not.toBeNull()
      expect(copyBtn.className.split(/\s+/)).toContain("min-h-11")
      expect(normalizeText(copyBtn.textContent)).toContain(DECREE_93_SHARE_COPY_LABEL)

      // Initial 0/10 tier caption
      expect(preview.textContent).toContain("0/10 tiêu chí")
      expect(preview.textContent).toContain("Trước vận động 0/3 · Trong vận động 0/3 · Giải ngân & Công khai 0/4")
      expect(preview.textContent).toContain("tự rà soát tham khảo theo Nghị định 93/2021/NĐ-CP")
      expect(preview.textContent).toContain("https://give.vn/nghi-dinh-93")
      expect(preview.textContent).toContain("https://give.vn/kiem-tra")

      // Populate Mẫu 1/2 PII fields + dirty campaignTitle -> ONLY scrubbed campaignTitle appears
      const organizerInput = container.querySelector<HTMLInputElement>("#nd93-organizer-name")!
      const titleInput = container.querySelector<HTMLInputElement>("#nd93-campaign-title")!
      const localityInput = container.querySelector<HTMLInputElement>("#nd93-target-locality")!
      const bankInput = container.querySelector<HTMLInputElement>("#nd93-bank-account")!

      act(() => {
        setInputValue(organizerInput, "Nguyễn Văn An - 0988777666")
        setInputValue(localityInput, "Xã Mường Tè, Tỉnh Lai Châu")
        setInputValue(bankInput, "19034567890123 - Techcombank - NGUYEN VAN AN")
        setInputValue(titleInput, "Áo ấm vùng cao 2026 LH 0912 345 678 an@tochuc.vn CCCD 079203001234")
      })

      // Toggle 7 criteria -> partial tier 7/10
      for (const criterion of DECREE_93_CRITERIA.slice(0, 7)) {
        const checkbox = container.querySelector<HTMLButtonElement>(`#nd93-check-${criterion.id}`)!
        act(() => {
          checkbox.click()
        })
      }

      const partialPreview = preview.textContent ?? ""
      expect(partialPreview).toContain('cho "Áo ấm vùng cao 2026"')
      expect(partialPreview).toContain("7/10 tiêu chí")
      expect(partialPreview).toContain("Trước vận động 3/3 · Trong vận động 3/3 · Giải ngân & Công khai 1/4")
      expect(partialPreview).not.toContain("Nguyễn Văn An")
      expect(partialPreview).not.toContain("0988777666")
      expect(partialPreview).not.toContain("Mường Tè")
      expect(partialPreview).not.toContain("19034567890123")
      expect(partialPreview).not.toContain("Techcombank")
      expect(partialPreview).not.toContain("0912")
      expect(partialPreview).not.toContain("an@tochuc.vn")
      expect(partialPreview).not.toContain("079203001234")
      expect(partialPreview).not.toContain("••••")
      expect(detectTextPiiKinds(partialPreview)).toEqual([])

      // Check all -> 10/10 tier, copy button writes live caption & fires allowlisted GA event
      const checkAllButton = container.querySelector<HTMLButtonElement>("[data-check-all]")!
      act(() => {
        checkAllButton.click()
      })
      expect(preview.textContent).toContain("10/10 tiêu chí")
      expect(preview.textContent).toContain("Trước vận động 3/3 · Trong vận động 3/3 · Giải ngân & Công khai 4/4")

      await act(async () => {
        copyBtn.click()
        await Promise.resolve()
      })
      expect(writeTextSpy).toHaveBeenCalledTimes(1)
      const copied = writeTextSpy.mock.calls[0]![0] as string
      expect(copied).toBe(preview.textContent)
      expect(detectTextPiiKinds(copied)).toEqual([])
      expect(gtagSpy).toHaveBeenCalledWith("event", "share_click", {
        channel: "copy",
        surface: "other",
      })
    } finally {
      Object.defineProperty(navigator, "clipboard", { value: originalClipboard, configurable: true })
      window.gtag = originalGtag
    }
  })

  it("mounts Decree93CardExportButton in the sharing strip and exports a 1080x1080 PNG reflecting live score, organizer type, 90-day status, and strict Mẫu 1/2 zero-PII isolation (Give v114B, DOS/Give#1536)", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch")
    const drawnTexts: string[] = []
    const ctx = {
      font: "",
      fillStyle: "",
      strokeStyle: "",
      lineWidth: 1,
      textAlign: "left",
      textBaseline: "top",
      beginPath: vi.fn(),
      moveTo: vi.fn(),
      lineTo: vi.fn(),
      quadraticCurveTo: vi.fn(),
      closePath: vi.fn(),
      fill: vi.fn(),
      stroke: vi.fn(),
      fillRect: vi.fn(),
      fillText: vi.fn((text: string) => {
        drawnTexts.push(text)
      }),
      measureText: vi.fn((text: string) => ({ width: text.length * 10 })),
    } as unknown as CanvasRenderingContext2D
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(ctx)
    vi.spyOn(canvasCards, "waitForCanvasFonts").mockResolvedValue(undefined)
    const shareOrDownloadSpy = vi.spyOn(canvasCards, "shareOrDownloadCanvasPng").mockResolvedValue("downloaded")

    renderChecklist()

    const exportBtn = container.querySelector<HTMLButtonElement>("[data-export-decree93-card]")!
    expect(exportBtn).not.toBeNull()
    expect(normalizeText(exportBtn.textContent)).toContain(DECREE_93_CARD_EXPORT_BUTTON_LABEL)
    expect(exportBtn.className.split(/\s+/)).toEqual(expect.arrayContaining(["min-h-11", "print:hidden"]))
    expect(exportBtn.closest("[data-nd93-share-pledge]")).not.toBeNull()

    const organizerInput = container.querySelector<HTMLInputElement>("#nd93-organizer-name")!
    const titleInput = container.querySelector<HTMLInputElement>("#nd93-campaign-title")!
    const localityInput = container.querySelector<HTMLInputElement>("#nd93-target-locality")!
    const bankInput = container.querySelector<HTMLInputElement>("#nd93-bank-account")!
    const organizerTypeSelect = container.querySelector<HTMLSelectElement>("#nd93-organizer-type")!
    const purposeSelect = container.querySelector<HTMLSelectElement>("#nd93-campaign-purpose")!
    const startInput = container.querySelector<HTMLInputElement>("#nd93-start-date")!
    const endInput = container.querySelector<HTMLInputElement>("#nd93-end-date")!

    act(() => {
      setInputValue(organizerInput, "Nguyễn Văn An - 0988777666")
      setInputValue(localityInput, "Xã Mường Tè, Tỉnh Lai Châu")
      setInputValue(bankInput, "19034567890123 - Techcombank - NGUYEN VAN AN")
      setInputValue(titleInput, "Áo ấm vùng cao 2026 LH 0912 345 678 GVA7K3M9P")
      setSelectValue(organizerTypeSelect, "article_6_organization")
      setSelectValue(purposeSelect, "disaster_relief")
      setInputValue(startInput, "01/01/2026")
      setInputValue(endInput, "31/03/2026")
    })

    for (const criterion of DECREE_93_CRITERIA.slice(0, 7)) {
      const checkbox = container.querySelector<HTMLButtonElement>(`#nd93-check-${criterion.id}`)!
      act(() => {
        checkbox.click()
      })
    }

    await act(async () => {
      exportBtn.click()
      await vi.waitFor(() => {
        expect(shareOrDownloadSpy).toHaveBeenCalledTimes(1)
      })
    })
    const [canvasArg, optionsArg] = shareOrDownloadSpy.mock.calls[0]!
    expect(canvasArg.width).toBe(1080)
    expect(canvasArg.height).toBe(1080)
    expect(optionsArg).toMatchObject({
      filename: "give-nghi-dinh-93-ao-am-vung-cao-2026.png",
      title: "Áo ấm vùng cao 2026",
      preferShare: true,
    })

    const joinedDrawn = drawnTexts.join(" | ")
    expect(joinedDrawn).toContain("7/10 tiêu chí (70%)")
    expect(joinedDrawn).toContain("Tổ chức")
    expect(joinedDrawn).toContain("Thời gian tiếp nhận: 90 ngày (chưa nhập ngày phát động, K2 Đ8)")
    expect(joinedDrawn).toContain("Trước vận động")
    expect(joinedDrawn).toContain("Trong vận động")
    expect(joinedDrawn).toContain("Kết thúc & sao kê")
    expect(joinedDrawn).toContain("give.vn/nghi-dinh-93")
    expect(joinedDrawn).not.toContain("Nguyễn Văn An")
    expect(joinedDrawn).not.toContain("0988777666")
    expect(joinedDrawn).not.toContain("Mường Tè")
    expect(joinedDrawn).not.toContain("19034567890123")
    expect(joinedDrawn).not.toContain("Techcombank")
    expect(joinedDrawn).not.toContain("0912")
    expect(joinedDrawn).not.toContain("GVA7K3M9P")
    expect(detectTextPiiKinds(joinedDrawn)).toEqual([])
    expect(fetchSpy).not.toHaveBeenCalled()
  })
})
