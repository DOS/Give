// @vitest-environment happy-dom
import { act, createElement } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { LAUNCH_DRAFT_SESSION_STORAGE_KEY, readLaunchDraftSession } from "@/app/tao-chien-dich/launch-draft"
import { DECREE_93_CRITERIA, DECREE_93_STORAGE_KEY } from "@/lib/decree-93-checklist"
import { installRadixDomPolyfills } from "@/test-utils/radix-dom"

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

      // Labels are explicitly associated via htmlFor, and end-date label qualifies the 90-day scope
      expect(container.querySelector('label[for="nd93-organizer-name"]')).not.toBeNull()
      expect(container.querySelector('label[for="nd93-campaign-title"]')).not.toBeNull()
      expect(container.querySelector('label[for="nd93-target-locality"]')).not.toBeNull()
      expect(container.querySelector('label[for="nd93-end-date"]')?.textContent).toContain("thiên tai")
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

    // Pure-PII (including dotted phone 09.12.12.2026) or empty titles degrade cleanly to bare /tao-chien-dich.
    const purePiiHref = buildDecree93LaunchHref({
      campaignTitle: "09.12.12.2026 0901234567 an@example.com 19034567890123",
    })
    expect(purePiiHref).toBe("/tao-chien-dich")
    expect(buildDecree93LaunchHref({ campaignTitle: "   " })).toBe("/tao-chien-dich")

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
      expect(launchCta.getAttribute("href")).toBe("/tao-chien-dich")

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

  it("renders live 90-day Decree 93 receiving-window feedback for invalid, within-limit, over-limit, and reversed dates (DOS/Give#1217)", () => {
    renderChecklist()

    const startInput = container.querySelector<HTMLInputElement>("#nd93-start-date")!
    const endInput = container.querySelector<HTMLInputElement>("#nd93-end-date")!

    // Empty initially: zero premature warnings
    expect(container.querySelector("[data-date-range-status]")).toBeNull()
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
    expect(startInput.getAttribute("aria-describedby")).toBe("nd93-date-range-status")

    // Exactly 90 inclusive days -> positive confirmation within 90-day window
    act(() => {
      setInputValue(startInput, "01/01/2026")
      startInput.focus()
      startInput.blur()
      setInputValue(endInput, "31/03/2026")
    })
    const withinCallout = container.querySelector<HTMLElement>('[data-date-range-status="within_90_days"]')
    expect(withinCallout).not.toBeNull()
    expect(normalizeText(withinCallout?.textContent)).toContain("90 ngày")
    expect(normalizeText(withinCallout?.textContent)).toContain("Khoản 2 Điều 8")
    expect(startInput.getAttribute("aria-invalid")).toBeNull()
    expect(endInput.getAttribute("aria-invalid")).toBeNull()

    // Editing a previously blurred valid date mid-keystroke (e.g. backspacing a digit) stays quiet until blur
    act(() => {
      setInputValue(startInput, "01/01/202")
    })
    expect(container.querySelector("[data-date-range-status]")).toBeNull()
    expect(startInput.getAttribute("aria-invalid")).toBeNull()
    act(() => {
      setInputValue(startInput, "01/01/2026")
    })

    // 91 inclusive days -> calm warning citing Khoản 2 Điều 8 and clarifying non-disaster causes are uncapped
    act(() => {
      setInputValue(endInput, "01/04/2026")
    })
    const overCallout = container.querySelector<HTMLElement>('[data-date-range-status="over_90_days"]')
    expect(overCallout).not.toBeNull()
    expect(normalizeText(overCallout?.textContent)).toContain("91 ngày")
    expect(normalizeText(overCallout?.textContent)).toContain("Khoản 2 Điều 8")
    expect(normalizeText(overCallout?.textContent)).toContain("bệnh hiểm nghèo")
    expect(normalizeText(overCallout?.textContent)).toContain("không bị áp trần 90 ngày")

    // Reversed dates -> clear warning and aria-invalid on both date inputs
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
      setInputValue(startInput, "01/11/2026")
      setInputValue(endInput, "20/12/2026")
    })

    const openingDownloadBtn = container.querySelector<HTMLButtonElement>('[data-download-template="opening"]')!
    const closingDownloadBtn = container.querySelector<HTMLButtonElement>('[data-download-template="closing"]')!
    expect(openingDownloadBtn).not.toBeNull()
    expect(closingDownloadBtn).not.toBeNull()
    expect(normalizeText(openingDownloadBtn.textContent)).toBe("Tải file .txt")
    expect(normalizeText(closingDownloadBtn.textContent)).toBe("Tải file .txt")
    expect(openingDownloadBtn.className.split(/\s+/)).toContain("min-h-11")
    expect(closingDownloadBtn.className.split(/\s+/)).toContain("min-h-11")

    // Download Mẫu 1 (Điều 17)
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
    expect(openingText).toContain("01/11/2026")
    expect(openingText).toContain("20/12/2026")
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
})
