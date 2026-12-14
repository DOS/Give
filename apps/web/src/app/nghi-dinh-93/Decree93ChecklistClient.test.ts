// @vitest-environment happy-dom
import { act, createElement } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { DECREE_93_CRITERIA, DECREE_93_STORAGE_KEY } from "@/lib/decree-93-checklist"
import { installRadixDomPolyfills } from "@/test-utils/radix-dom"

import { Decree93ChecklistClient } from "./Decree93ChecklistClient"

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
  container = document.createElement("div")
  document.body.append(container)
  root = createRoot(container)
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
  window.localStorage.clear()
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

      // Labels are explicitly associated via htmlFor
      expect(container.querySelector('label[for="nd93-organizer-name"]')).not.toBeNull()
      expect(container.querySelector('label[for="nd93-campaign-title"]')).not.toBeNull()
      expect(container.querySelector('label[for="nd93-target-locality"]')).not.toBeNull()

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
})
