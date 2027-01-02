// @vitest-environment happy-dom
import { act, createElement } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { readLaunchDraftSession } from "@/app/tao-chien-dich/launch-draft"
import { clearToasts, getToastsSnapshot } from "@/components/ui/Toast"
import { BUDGET_PLANNER_STORAGE_KEY, createDraftFromPreset, serializeBudgetDraft } from "@/lib/budget-planner"
import * as canvasCards from "@/lib/canvas-cards"
import { OBJECT_URL_REVOKE_DELAY_MS } from "@/lib/client-download"
import { installRadixDomPolyfills } from "@/test-utils/radix-dom"

import { BudgetPlannerClient, buildBudgetLaunchHref, sanitizeBudgetLaunchTitle } from "./BudgetPlannerClient"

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
  clearToasts()
  container = document.createElement("div")
  document.body.append(container)
  root = createRoot(container)
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
  window.localStorage.clear()
  window.sessionStorage.clear()
  clearToasts()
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

    // Exact BigInt boundary: 15.004% rounds to 1500 bps ("15%") while isContingencyHigh is true -> label shows "> 15%"
    const customDraft = createDraftFromPreset("scholarship")
    window.localStorage.setItem(
      BUDGET_PLANNER_STORAGE_KEY,
      serializeBudgetDraft({
        ...customDraft,
        items: [
          {
            id: "d-1",
            category: "direct_aid",
            label: "Chi trực tiếp",
            quantity: 1,
            unitCostVnd: "8499600000",
            notes: "",
          },
          { id: "c-1", category: "contingency", label: "Dự phòng", quantity: 1, unitCostVnd: "1500400000", notes: "" },
        ],
      })
    )
    act(() => root.unmount())
    root = createRoot(container)
    renderPlanner()
    const boundaryTile = container.querySelector("[data-contingency-total]")!
    const boundaryShareText = normalizeText(boundaryTile.lastElementChild?.textContent)
    expect(boundaryShareText).toBe("> 15% tổng dự toán")
    const contingencyRow = container.querySelector('[data-budget-item-row="c-1"]')!
    expect(normalizeText(contingencyRow.textContent)).toContain("> 15% tổng dự toán")
    const breakdownCards = [...container.querySelectorAll("[data-category-breakdown] > div")]
    const contingencyBreakdown = breakdownCards.find((card) => card.textContent?.includes("Dự phòng"))
    expect(normalizeText(contingencyBreakdown?.textContent)).toContain("> 15% · 1 mục")
    expect(container.querySelector('[data-diagnostic="high_contingency"]')).not.toBeNull()
    window.localStorage.clear()
    act(() => root.unmount())
    root = createRoot(container)
    renderPlanner()
    act(() => {
      container.querySelector<HTMLButtonElement>('[data-preset-button="clean_water"]')!.click()
    })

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

  it("bridges type and VND goal via structured URL params and PII-scrubbed title via sessionStorage with Markdown copy (#798 & #819)", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText },
      configurable: true,
    })

    // Pure helper unit assertions: scrubs email, phone, and 9+ digit account/CCCD numbers while preserving years
    const scrubbedTitle = sanitizeBudgetLaunchTitle(
      "Học bổng vùng cao 2026 <b>A</b> lienhe@give.vn 0912 345 678 STK 19036829104567"
    )
    expect(scrubbedTitle).toBe("Học bổng vùng cao 2026 bA/b STK")

    for (const sensitiveToken of ["0011001234567", "001095012345", "12345678091234567"]) {
      expect(sanitizeBudgetLaunchTitle(`Xây cầu ${sensitiveToken}`)).toBe("Xây cầu")
      const href = buildBudgetLaunchHref(
        { campaignType: "charity", campaignTitle: `Xây cầu ${sensitiveToken}` },
        150_000_000n
      )
      const parsed = new URL(href, "https://give.vn")
      expect([...parsed.searchParams.keys()]).toEqual(["kind", "goal"])
      expect(parsed.searchParams.has("title")).toBe(false)
      expect(href).not.toContain(sensitiveToken)
    }

    // Glued bank-account / CCCD tokens without word boundaries are scrubbed completely (DOS/Give#810 & #819)
    expect(sanitizeBudgetLaunchTitle("Xây cầu STK19034567890123")).toBe("Xây cầu STK")
    expect(sanitizeBudgetLaunchTitle("Học bổng CCCD001095012345VND")).toBe("Học bổng CCCD VND")
    const gluedHref = buildBudgetLaunchHref(
      { campaignType: "charity", campaignTitle: "Xây cầu bản Mây STK19034567890123" },
      150_000_000n
    )
    const parsedGlued = new URL(gluedHref, "https://give.vn")
    expect([...parsedGlued.searchParams.keys()]).toEqual(["kind", "goal"])
    expect(parsedGlued.searchParams.has("title")).toBe(false)
    expect(gluedHref).not.toContain("19034567890123")

    const waterHref = buildBudgetLaunchHref(
      { campaignType: "charity", campaignTitle: "Nước sạch điểm trường 2026" },
      275_000_000n
    )
    expect(waterHref).toBe("/tao-chien-dich?kind=charity&goal=275000000")
    expect(waterHref).not.toContain("title=")

    // Out-of-range or zero goal omits goal query param cleanly instead of producing broken values
    const zeroGoalHref = buildBudgetLaunchHref({ campaignType: "creative", campaignTitle: "Sách ảnh" }, 0n)
    expect(zeroGoalHref).toBe("/tao-chien-dich?kind=creative")

    const overflowHref = buildBudgetLaunchHref({ campaignType: "charity", campaignTitle: "" }, 1_000_000_000_000n)
    expect(overflowHref).toBe("/tao-chien-dich?kind=charity")

    const preventAnchorNav = (event: MouseEvent) => event.preventDefault()
    document.addEventListener("click", preventAnchorNav)
    try {
      renderPlanner()

      // Default scholarship preset (150.000.000 ₫, charity) populates structured launch link without ?title=
      const launchCta = container.querySelector<HTMLAnchorElement>("[data-budget-launch-cta]")!
      expect(launchCta).not.toBeNull()
      expect(normalizeText(launchCta.textContent)).toBe("Khởi tạo chiến dịch với dự toán này →")
      const initialUrl = new URL(launchCta.getAttribute("href")!, "https://give.vn")
      expect(initialUrl.pathname).toBe("/tao-chien-dich")
      expect([...initialUrl.searchParams.keys()]).toEqual(["kind", "goal"])
      expect(initialUrl.searchParams.get("kind")).toBe("charity")
      expect(initialUrl.searchParams.get("goal")).toBe("150000000")
      expect(initialUrl.searchParams.has("title")).toBe(false)

      act(() => {
        launchCta.click()
      })
      expect(readLaunchDraftSession()).toMatchObject({
        kind: "charity",
        goalVnd: 150_000_000,
      })
      expect(readLaunchDraftSession()?.title).toContain("Học bổng")

      // Switching to creative_back preset and editing title updates launch href & sessionStorage handoff live
      const creativeBtn = container.querySelector<HTMLButtonElement>('[data-preset-button="creative_back"]')!
      act(() => {
        creativeBtn.click()
      })
      const titleInput = container.querySelector<HTMLInputElement>("#budget-campaign-title")!
      act(() => {
        setInputValue(titleInput, "Ấn phẩm Làng nghề Việt 2026 0987654321")
      })

      const updatedHref = launchCta.getAttribute("href")!
      const updatedUrl = new URL(updatedHref, "https://give.vn")
      expect(updatedUrl.pathname).toBe("/tao-chien-dich")
      expect([...updatedUrl.searchParams.keys()]).toEqual(["kind", "goal"])
      expect(updatedUrl.searchParams.get("kind")).toBe("creative")
      expect(updatedUrl.searchParams.get("goal")).toBe("200000000")
      expect(updatedUrl.searchParams.has("title")).toBe(false)
      expect(updatedHref).not.toContain("title=")
      expect(updatedHref).not.toContain("0987654321")

      act(() => {
        launchCta.click()
      })
      expect(readLaunchDraftSession()).toMatchObject({
        kind: "creative",
        title: "Ấn phẩm Làng nghề Việt 2026",
        goalVnd: 200_000_000,
      })

      // Companion 1-click Markdown budget copy copies GFM budget table with live accessible feedback
      const copyMdBtn = container.querySelector<HTMLButtonElement>("[data-budget-copy-markdown] button")!
      expect(copyMdBtn).not.toBeNull()
      await act(async () => {
        copyMdBtn.click()
      })
      expect(writeText).toHaveBeenCalledTimes(1)
      expect(writeText.mock.calls[0]?.[0]).toContain("## Dự toán minh bạch: Ấn phẩm Làng nghề Việt 2026")
      expect(copyMdBtn.textContent).toContain("Đã chép")

      // Private-browsing fallback: storage throw on launch click does not crash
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

  it("downloads a UTF-8 BOM formula-safe Excel/CSV Blob locally with >=44px tap target and URL cleanup (DOS/Give#1203)", async () => {
    vi.useFakeTimers()
    const fetchSpy = vi.spyOn(globalThis, "fetch")
    let capturedBlob: Blob | null = null
    let capturedDownloadAttr = ""
    const createObjectUrlSpy = vi.spyOn(URL, "createObjectURL").mockImplementation((obj: Blob | MediaSource) => {
      capturedBlob = obj as Blob
      return "blob:https://give.vn/budget-export"
    })
    const revokeObjectUrlSpy = vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {})
    const anchorClickSpy = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (
      this: HTMLAnchorElement
    ) {
      capturedDownloadAttr = this.download
    })

    try {
      renderPlanner()

      const downloadBtn = container.querySelector<HTMLButtonElement>("[data-download-csv]")!
      expect(downloadBtn).not.toBeNull()
      expect(normalizeText(downloadBtn.textContent)).toBe("Tải bảng tính (Excel/CSV)")
      expect(downloadBtn.className.split(/\s+/)).toContain("min-h-11")

      // Inject a spreadsheet formula payload into campaign title before downloading
      const titleInput = container.querySelector<HTMLInputElement>("#budget-campaign-title")!
      act(() => {
        setInputValue(titleInput, '=CMD("calc") Học bổng 2026')
      })

      act(() => {
        downloadBtn.click()
      })

      expect(createObjectUrlSpy).toHaveBeenCalledTimes(1)
      expect(anchorClickSpy).toHaveBeenCalledTimes(1)
      expect(capturedDownloadAttr).toBe("give-du-toan-cmd-calc-hoc-bong-2026.csv")
      expect(capturedBlob).toBeInstanceOf(Blob)
      expect(capturedBlob!.type).toBe("text/csv;charset=utf-8")

      // Verify exact CSV content (UTF-8 BOM, neutralized formula, Vietnamese diacritics, BigInt totals)
      const csvText = await capturedBlob!.text()
      expect(csvText.startsWith("\uFEFF")).toBe(true)
      expect(csvText).toContain('"\'=CMD(""calc"") Học bổng 2026"')
      expect(csvText).toContain("Tổng dự toán (VND),150000000,100%")
      expect(csvText).toContain("TỔNG PHÂN BỔ GIẢI NGÂN,,,150000000,100%,,")

      // Polite live status announcement updated
      const liveText = normalizeText(container.querySelector("[data-budget-live]")?.textContent)
      expect(liveText).toContain("Đã tải bảng tính give-du-toan-cmd-calc-hoc-bong-2026.csv")
      expect(liveText).toContain("150.000.000 ₫")

      // Deferred URL.revokeObjectURL cleanup fires cleanly
      expect(revokeObjectUrlSpy).not.toHaveBeenCalled()
      vi.advanceTimersByTime(OBJECT_URL_REVOKE_DELAY_MS)
      expect(revokeObjectUrlSpy).toHaveBeenCalledWith("blob:https://give.vn/budget-export")

      // 100% browser-local: zero network requests
      expect(fetchSpy).not.toHaveBeenCalled()
    } finally {
      vi.useRealTimers()
    }
  })

  it("announces graceful fallback when URL.createObjectURL is unavailable", () => {
    const originalCreateObjectURL = URL.createObjectURL
    Object.defineProperty(URL, "createObjectURL", {
      value: undefined,
      configurable: true,
      writable: true,
    })
    try {
      renderPlanner()
      const downloadBtn = container.querySelector<HTMLButtonElement>("[data-download-csv]")!
      expect(() => {
        act(() => {
          downloadBtn.click()
        })
      }).not.toThrow()
      expect(normalizeText(container.querySelector("[data-budget-live]")?.textContent)).toContain(
        "không hỗ trợ tải tệp trực tiếp"
      )
    } finally {
      Object.defineProperty(URL, "createObjectURL", {
        value: originalCreateObjectURL,
        configurable: true,
        writable: true,
      })
    }
  })
})

describe("BudgetPlannerClient Decree 13 browser-local PII guard (Give v95D, DOS/Give#1312)", () => {
  it("keeps always-mounted print:hidden polite status region clean across all 4 built-in presets and large VND numbers", () => {
    renderPlanner()

    const statusRegion = container.querySelector<HTMLElement>("[data-budget-pii-status]")!
    expect(statusRegion).not.toBeNull()
    expect(statusRegion.getAttribute("role")).toBe("status")
    expect(statusRegion.getAttribute("aria-live")).toBe("polite")
    expect(statusRegion.className).toContain("print:hidden")
    expect(container.querySelector("#budget-pii-warning")).toBeNull()

    for (const presetId of ["scholarship", "clean_water", "emergency_relief", "creative_back"] as const) {
      const btn = container.querySelector<HTMLButtonElement>(`[data-preset-button="${presetId}"]`)!
      act(() => {
        btn.click()
      })
      expect(container.querySelector("#budget-pii-warning")).toBeNull()
    }

    // Large numeric VND values (9-12 digits) in unit cost & fixed milestone amount must NEVER trigger PII warnings
    const costInput = container.querySelector<HTMLInputElement>('[id^="budget-item-cost-"]')!
    act(() => {
      setInputValue(costInput, "987654321")
    })
    expect(container.querySelector("#budget-pii-warning")).toBeNull()

    const modeSelect = container.querySelector<HTMLSelectElement>('[id^="budget-ms-mode-"]')!
    act(() => {
      const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")?.set
      setter?.call(modeSelect, "amount")
      modeSelect.dispatchEvent(new Event("change", { bubbles: true }))
    })
    const amountInput = container.querySelector<HTMLInputElement>('[id^="budget-ms-val-"]')!
    act(() => {
      setInputValue(amountInput, "190345678901")
    })
    expect(container.querySelector("#budget-pii-warning")).toBeNull()
  })

  it("warns non-blockingly on phone, email, CCCD, and bank account across campaign title, item label/notes, and milestone title/plannedPhase without echoing raw PII or setting aria-invalid", () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch")
    renderPlanner()

    const cases: Array<{
      selector: string
      sample: string
      rawToken: string
      expectedLabel: string
      cleanValue: string
    }> = [
      {
        selector: "#budget-campaign-title",
        sample: "Học bổng vùng cao - liên hệ 0912345678",
        rawToken: "0912345678",
        expectedLabel: "Số điện thoại",
        cleanValue: "Học bổng vùng cao 2026",
      },
      {
        selector: '[id^="budget-item-label-"]',
        sample: "Gửi báo giá qua ketoan@example.vn",
        rawToken: "ketoan@example.vn",
        expectedLabel: "Địa chỉ email",
        cleanValue: "Suất học bổng tiền mặt",
      },
      {
        selector: '[id^="budget-item-notes-"]',
        sample: "Người nhận CCCD 001203045678",
        rawToken: "001203045678",
        expectedLabel: "Số CCCD / CMND",
        cleanValue: "Có hóa đơn đỏ và danh sách ký nhận",
      },
      {
        selector: '[id^="budget-ms-title-"]',
        sample: "Đợt 1 chuyển vào STK 19034567890123",
        rawToken: "19034567890123",
        expectedLabel: "Số tài khoản ngân hàng",
        cleanValue: "Đợt 1: Khởi động trao học bổng",
      },
      {
        selector: '[id^="budget-ms-phase-"]',
        sample: "Tuần 2 - gọi 0987654321 xác nhận",
        rawToken: "0987654321",
        expectedLabel: "Số điện thoại",
        cleanValue: "Tuần 2 sau khi mở vận động",
      },
    ]

    for (const testCase of cases) {
      const input = container.querySelector<HTMLInputElement>(testCase.selector)!
      expect(input).not.toBeNull()

      act(() => {
        setInputValue(input, testCase.sample)
      })

      const warning = container.querySelector<HTMLElement>("#budget-pii-warning")!
      expect(warning).not.toBeNull()
      expect(warning.getAttribute("data-public-pii-warning")).toBe("true")
      expect(warning.textContent).toContain(testCase.expectedLabel)
      expect(warning.textContent).toContain("Nghị định 13/2023/NĐ-CP")
      expect(warning.textContent).not.toContain(testCase.rawToken)
      expect(input.hasAttribute("aria-invalid")).toBe(false)

      // Export & copy controls remain strictly non-blocking
      expect(container.querySelector<HTMLButtonElement>("[data-export-budget-card]")?.disabled).toBe(false)
      expect(container.querySelector<HTMLButtonElement>("[data-download-csv]")?.disabled).toBe(false)
      expect(container.querySelector<HTMLButtonElement>("[data-print-budget]")?.disabled).toBe(false)

      act(() => {
        setInputValue(input, testCase.cleanValue)
      })
      expect(container.querySelector("#budget-pii-warning")).toBeNull()
    }

    // One-tap reset clears active PII warning cleanly
    const titleInput = container.querySelector<HTMLInputElement>("#budget-campaign-title")!
    act(() => {
      setInputValue(titleInput, "Học bổng vùng cao 0912345678")
    })
    expect(container.querySelector("#budget-pii-warning")).not.toBeNull()
    act(() => {
      container.querySelector<HTMLButtonElement>("[data-reset-budget]")!.click()
    })
    expect(container.querySelector("#budget-pii-warning")).toBeNull()

    expect(fetchSpy).not.toHaveBeenCalled()
  })

  it("wraps status, share, milestone proof, and Decree 93 citation badges inside min-w-0 containers (DOS/Give#1348)", () => {
    renderPlanner()

    const statusBadge = container.querySelector("[data-budget-status]")!
    expect(statusBadge).not.toBeNull()
    const allBadges = [
      statusBadge,
      ...Array.from(container.querySelectorAll("[data-budget-items] span.rounded.font-semibold")),
      ...Array.from(container.querySelectorAll("[data-budget-milestones] span.rounded.font-semibold")),
      ...Array.from(container.querySelectorAll("[data-decree93-reminders] span.rounded.font-semibold")),
    ]
    expect(allBadges.length).toBeGreaterThanOrEqual(5)

    for (const badge of allBadges) {
      const classes = badge.className.split(/\s+/)
      expect(classes).toEqual(
        expect.arrayContaining(["h-auto", "min-h-6", "py-0.5", "leading-snug", "max-w-full", "whitespace-normal"])
      )
      expect(classes).not.toContain("whitespace-nowrap")
      expect(badge.parentElement?.className.split(/\s+/)).toContain("min-w-0")
    }
  })

  it("mounts 1-click 1080x1080 PNG Budget Proof Card export button in Quick Export toolbar with Decree 13 scrubbing and zero fetch calls (Give v113D, DOS/Give#1527)", async () => {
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

    renderPlanner()

    const exportBtn = container.querySelector<HTMLButtonElement>("[data-export-budget-card]")!
    expect(exportBtn).not.toBeNull()
    expect(normalizeText(exportBtn.textContent)).toBe("Tải thẻ ảnh PNG (Zalo / FB)")
    expect(exportBtn.className.split(/\s+/)).toEqual(expect.arrayContaining(["min-h-11", "print:hidden"]))

    // Type a title containing phone & GV receipt code -> button stays non-blocking and scrubs before drawing
    const titleInput = container.querySelector<HTMLInputElement>("#budget-campaign-title")!
    act(() => {
      setInputValue(titleInput, "Học bổng vùng cao 2026 liên hệ 0912345678 GVA7K3M9P")
    })
    expect(exportBtn.disabled).toBe(false)

    await act(async () => {
      exportBtn.click()
      await vi.waitFor(() => {
        expect(shareOrDownloadSpy).toHaveBeenCalledTimes(1)
      })
    })
    const [canvasArg, optionsArg] = shareOrDownloadSpy.mock.calls[0]!
    expect(canvasArg.width).toBe(1080)
    expect(canvasArg.height).toBe(1080)
    expect(optionsArg.filename).toBe("give-du-toan-hoc-bong-vung-cao-2026.png")
    expect(optionsArg.filename).not.toContain("0912345678")
    expect(optionsArg.filename).not.toContain("gva7k3m9p")
    expect(drawnTexts.join(" ")).toContain("150.000.000 ₫")
    expect(drawnTexts.join(" ")).toContain("give.vn/du-toan")
    expect(drawnTexts.join(" ")).not.toContain("0912345678")
    expect(drawnTexts.join(" ")).not.toContain("GVA7K3M9P")
    expect(fetchSpy).not.toHaveBeenCalled()
  })

  it("exposes unique accessible names for every CopyButton and keeps Vietnamese toast wording clean (DOS/Give#1753)", async () => {
    const originalClipboard = Object.getOwnPropertyDescriptor(navigator, "clipboard")
    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText },
      configurable: true,
    })

    try {
      renderPlanner()

      const copyButtons = [...container.querySelectorAll<HTMLButtonElement>("button")].filter((btn) =>
        btn.querySelector('span[aria-live="polite"] > span.sr-only')
      )
      expect(copyButtons).toHaveLength(5)

      const srOnlyNames = copyButtons.map((btn) => normalizeText(btn.querySelector("span.sr-only")?.textContent))
      const accessibleNames = copyButtons.map((btn) => normalizeText(btn.textContent))

      expect(new Set(srOnlyNames).size).toBe(srOnlyNames.length)
      expect(new Set(accessibleNames).size).toBe(accessibleNames.length)
      expect(srOnlyNames).toEqual([
        "bản dự toán văn bản thuần (thanh công cụ)",
        "bản dự toán Markdown (thanh công cụ)",
        "bản dự toán văn bản thuần (bản xem trước)",
        "bản dự toán Markdown (bản xem trước)",
        "bảng dự toán Markdown cho Câu chuyện",
      ])

      // Verify toast wording stays clean without UI location qualifier across all 4 disambiguated buttons
      const expectedToasts: Array<[number, string]> = [
        [0, "Đã sao chép bản dự toán văn bản thuần"],
        [1, "Đã sao chép bản dự toán Markdown"],
        [2, "Đã sao chép bản dự toán văn bản thuần"],
        [3, "Đã sao chép bản dự toán Markdown"],
      ]
      for (const [idx, [btnIndex, expectedTitle]] of expectedToasts.entries()) {
        act(() => {
          clearToasts()
        })
        await act(async () => {
          copyButtons[btnIndex]!.click()
          await Promise.resolve()
        })
        expect(writeText).toHaveBeenCalledTimes(idx + 1)
        expect(getToastsSnapshot()).toHaveLength(1)
        expect(getToastsSnapshot().at(-1)?.title).toBe(expectedTitle)
      }
    } finally {
      if (originalClipboard) {
        Object.defineProperty(navigator, "clipboard", originalClipboard)
      } else {
        Reflect.deleteProperty(navigator, "clipboard")
      }
    }
  })
})
