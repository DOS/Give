// @vitest-environment happy-dom
import { act, createElement } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { BUDGET_PLANNER_STORAGE_KEY, createDraftFromPreset, serializeBudgetDraft } from "@/lib/budget-planner"
import { installRadixDomPolyfills } from "@/test-utils/radix-dom"

import { BudgetPlannerClient } from "./BudgetPlannerClient"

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

function renderPlanner() {
  act(() => {
    root.render(createElement(BudgetPlannerClient))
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

describe("BudgetPlannerClient interactive flow (DOS/Give#551)", () => {
  it("switches presets, adds/edits/removes items & milestones, flags warnings, balances to 0 ₫, and never calls fetch", () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch")
    renderPlanner()

    // Default scholarship preset: 150.000.000 ₫, 4 items, 3 milestones, ready status
    expect(normalizeText(container.querySelector("[data-grand-total]")?.textContent)).toBe("150.000.000 ₫")
    expect(container.querySelector('[data-budget-status="ready"]')).not.toBeNull()
    expect(container.querySelectorAll("[data-budget-item-row]")).toHaveLength(4)
    expect(container.querySelectorAll("[data-milestone-row]")).toHaveLength(3)

    // Switch to clean_water preset -> 275.000.000 ₫, 5 items
    const waterBtn = container.querySelector<HTMLButtonElement>('[data-preset-button="clean_water"]')!
    act(() => {
      waterBtn.click()
    })
    expect(waterBtn.getAttribute("aria-pressed")).toBe("true")
    expect(normalizeText(container.querySelector("[data-grand-total]")?.textContent)).toBe("275.000.000 ₫")
    expect(container.querySelectorAll("[data-budget-item-row]")).toHaveLength(5)
    expect(normalizeText(container.querySelector("[data-budget-live]")?.textContent)).toContain("275.000.000 ₫")

    // Persist draft in localStorage
    expect(window.localStorage.getItem(BUDGET_PLANNER_STORAGE_KEY)).toContain("clean_water")

    // Add a new line item -> 6 items, total becomes 276.000.000 ₫ (+1.000.000 ₫ unallocated on fixed milestones)
    const addItemBtn = container.querySelector<HTMLButtonElement>("[data-add-item]")!
    act(() => {
      addItemBtn.click()
    })
    expect(container.querySelectorAll("[data-budget-item-row]")).toHaveLength(6)
    expect(normalizeText(container.querySelector("[data-grand-total]")?.textContent)).toBe("276.000.000 ₫")
    expect(container.querySelector('[data-diagnostic="under_allocated"]')).not.toBeNull()

    // One-tap balance last milestone -> unallocated returns to 0 ₫ and status is ready
    const balanceBtn = container.querySelector<HTMLButtonElement>("[data-balance-last]")!
    act(() => {
      balanceBtn.click()
    })
    expect(container.querySelector('[data-diagnostic="under_allocated"]')).toBeNull()
    expect(container.querySelector('[data-budget-status="ready"]')).not.toBeNull()

    // Raise contingency item cost past 15% -> triggers high_contingency diagnostic
    const contingencyCostInput = container.querySelector<HTMLInputElement>("#budget-item-cost-cw-5")!
    act(() => {
      setInputValue(contingencyCostInput, "100000000")
    })
    expect(container.querySelector('[data-diagnostic="high_contingency"]')).not.toBeNull()

    // Add and then remove a milestone
    const addMilestoneBtn = container.querySelector<HTMLButtonElement>("[data-add-milestone]")!
    act(() => {
      addMilestoneBtn.click()
    })
    expect(container.querySelectorAll("[data-milestone-row]")).toHaveLength(4)

    const removeLastMilestoneBtn = container.querySelectorAll<HTMLButtonElement>("[data-remove-milestone]")[3]!
    act(() => {
      removeLastMilestoneBtn.click()
    })
    expect(container.querySelectorAll("[data-milestone-row]")).toHaveLength(3)

    // Reset draft -> back to clean_water original 275.000.000 ₫ and 5 items
    const resetBtn = container.querySelector<HTMLButtonElement>("[data-reset-budget]")!
    act(() => {
      resetBtn.click()
    })
    expect(normalizeText(container.querySelector("[data-grand-total]")?.textContent)).toBe("275.000.000 ₫")
    expect(container.querySelectorAll("[data-budget-item-row]")).toHaveLength(5)
    expect(container.querySelector('[data-budget-status="ready"]')).not.toBeNull()

    // Strictly browser-local: zero network requests
    expect(fetchSpy).not.toHaveBeenCalled()
  })

  it("hydrates valid state from localStorage and degrades gracefully when storage writes throw", () => {
    const saved = createDraftFromPreset("creative_back")
    window.localStorage.setItem(BUDGET_PLANNER_STORAGE_KEY, serializeBudgetDraft(saved))
    renderPlanner()

    expect(normalizeText(container.querySelector("[data-grand-total]")?.textContent)).toBe("200.000.000 ₫")
    expect(
      container.querySelector<HTMLButtonElement>('[data-preset-button="creative_back"]')?.getAttribute("aria-pressed")
    ).toBe("true")

    // Simulate private-browsing storage exception on write
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("QuotaExceededError")
    })
    const addItemBtn = container.querySelector<HTMLButtonElement>("[data-add-item]")!
    expect(() => {
      act(() => {
        addItemBtn.click()
      })
    }).not.toThrow()
    expect(normalizeText(container.querySelector("[data-grand-total]")?.textContent)).toBe("201.000.000 ₫")
  })

  it("switches export tabs cleanly, updates live export text, and triggers window.print()", () => {
    const printSpy = vi.fn()
    const originalPrint = window.print
    Object.defineProperty(window, "print", { value: printSpy, configurable: true, writable: true })
    try {
      renderPlanner()

      // Edit campaign title and verify both plain-text & markdown previews update with XSS stripped
      const titleInput = container.querySelector<HTMLInputElement>("#budget-campaign-title")!
      expect(container.querySelector('label[for="budget-campaign-title"]')).not.toBeNull()
      act(() => {
        setInputValue(titleInput, "Cầu dân sinh <script>x</script> Lai Châu")
      })

      const plainPreview = container.querySelector<HTMLElement>('[data-export-preview="plain"]')!
      expect(plainPreview.textContent).toContain("Cầu dân sinh")
      expect(plainPreview.textContent).not.toContain("<script")

      // Switch to Markdown export tab
      const mdTab = container.querySelector<HTMLButtonElement>('[data-export-tab="markdown"]')!
      act(() => {
        mdTab.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, button: 0 }))
        mdTab.click()
      })
      expect(mdTab.getAttribute("aria-selected")).toBe("true")

      const mdPreview = container.querySelector<HTMLElement>('[data-export-preview="markdown"]')!
      expect(mdPreview.textContent).toContain("## Dự toán minh bạch: Cầu dân sinh")
      expect(mdPreview.textContent).not.toContain("<script")

      // Trigger print
      const printBtn = container.querySelector<HTMLButtonElement>("[data-print-budget]")!
      act(() => {
        printBtn.click()
      })
      expect(printSpy).toHaveBeenCalledTimes(1)
    } finally {
      Object.defineProperty(window, "print", { value: originalPrint, configurable: true, writable: true })
    }
  })

  it("gives every mobile item and milestone delete button a >= 44x44px touch target (DOS/Give#676)", () => {
    renderPlanner()

    const removeItemButtons = [...container.querySelectorAll<HTMLButtonElement>("[data-remove-item]")]
    expect(removeItemButtons.length).toBeGreaterThan(0)
    for (const btn of removeItemButtons) {
      expect(btn.className.split(/\s+/)).toEqual(expect.arrayContaining(["min-h-11", "min-w-11"]))
    }

    const removeMilestoneButtons = [...container.querySelectorAll<HTMLButtonElement>("[data-remove-milestone]")]
    expect(removeMilestoneButtons.length).toBeGreaterThan(0)
    for (const btn of removeMilestoneButtons) {
      expect(btn.className.split(/\s+/)).toEqual(expect.arrayContaining(["min-h-11", "min-w-11"]))
    }
  })
})
