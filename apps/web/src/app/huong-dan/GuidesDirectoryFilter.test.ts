// @vitest-environment happy-dom
import { readFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

import { act, createElement } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { PUBLIC_GUIDES } from "@/lib/public-guides"

import { GUIDE_TOPIC_CHIPS, GuidesDirectoryFilter } from "./GuidesDirectoryFilter"

const RAW_TAILWIND_PALETTE_REGEX =
  /\b(?:bg|text|border(?:-[trblxyse])?|ring|outline|divide|fill|stroke|from|via|to|decoration|accent|caret|shadow|placeholder)-(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose|white|black)(?:-\d{2,3})?\b/

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined
}

let container: HTMLDivElement
let root: Root

function renderFixture() {
  return createElement(
    GuidesDirectoryFilter,
    null,
    createElement(
      "div",
      { className: "grid gap-6 lg:grid-cols-2" },
      PUBLIC_GUIDES.map((guide) =>
        createElement("article", { key: guide.id, id: guide.id, "data-guide-card": guide.id }, guide.title)
      )
    )
  )
}

function visibleGuideIds(rootEl: ParentNode): string[] {
  return Array.from(rootEl.querySelectorAll<HTMLElement>("[data-guide-card]"))
    .filter((card) => card.getAttribute("data-guide-filtered") !== "true")
    .map((card) => card.getAttribute("data-guide-card") ?? "")
}

function setInputValue(input: HTMLInputElement, value: string) {
  const nativeValueSetter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set
  nativeValueSetter?.call(input, value)
  input.dispatchEvent(new Event("input", { bubbles: true }))
  input.dispatchEvent(new Event("change", { bubbles: true }))
}

beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  container = document.createElement("div")
  document.body.append(container)
  root = createRoot(container)
  window.location.hash = ""
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
  window.location.hash = ""
})

describe("GuidesDirectoryFilter (/huong-dan, Give v120D, DOS/Give#1603)", () => {
  it("renders accessible search input, 5 role chips with >=44px targets, live count, and all 10 cards visible initially", () => {
    act(() => {
      root.render(renderFixture())
    })

    const searchRegion = container.querySelector('[role="search"][aria-label="Tìm kiếm hướng dẫn"]')
    expect(searchRegion).not.toBeNull()

    const input = container.querySelector<HTMLInputElement>("[data-guides-search-input]")
    expect(input).not.toBeNull()
    expect(input?.getAttribute("type")).toBe("search")
    expect(input?.className).toContain("min-h-11")
    const label = container.querySelector(`label[for="${input?.id}"]`)
    expect(label?.textContent).toBe("Tìm nhanh hướng dẫn")

    const status = container.querySelector("[data-guides-result-count]")
    expect(status?.getAttribute("role")).toBe("status")
    expect(status?.getAttribute("aria-live")).toBe("polite")
    expect(status?.textContent).toBe("Hiển thị 10/10 hướng dẫn")

    const chips = Array.from(container.querySelectorAll<HTMLButtonElement>("[data-guide-role-chip]"))
    expect(chips.map((c) => c.getAttribute("data-guide-role-chip"))).toEqual([
      "all",
      "donor",
      "organizer",
      "csr",
      "tools",
    ])
    for (const chip of chips) {
      expect(chip.className).toContain("min-h-11")
    }
    expect(chips[0].getAttribute("aria-pressed")).toBe("true")
    expect(visibleGuideIds(container)).toHaveLength(10)
    expect(container.querySelector("[data-guides-empty-state]")).toBeNull()
  })

  it("filters cards instantaneously with accent-insensitive Vietnamese search and clears via clear button or Escape", () => {
    act(() => {
      root.render(renderFixture())
    })

    const input = container.querySelector<HTMLInputElement>("[data-guides-search-input]")!
    act(() => {
      setInputValue(input, "doi ung 1:1")
    })

    expect(visibleGuideIds(container)).toEqual(["tai-tro-doi-ung-csr"])
    expect(container.querySelector("[data-guides-result-count]")?.textContent).toBe("Hiển thị 1/10 hướng dẫn")

    const clearBtn = container.querySelector<HTMLButtonElement>("[data-guides-search-clear]")
    expect(clearBtn).not.toBeNull()
    expect(clearBtn?.getAttribute("aria-label")).toBe("Xóa từ khóa tìm kiếm")

    act(() => {
      clearBtn?.click()
    })

    expect(input.value).toBe("")
    expect(visibleGuideIds(container)).toHaveLength(10)
    expect(container.querySelector("[data-guides-result-count]")?.textContent).toBe("Hiển thị 10/10 hướng dẫn")
    expect(document.activeElement).toBe(input)

    // Escape clears query when non-empty
    act(() => {
      setInputValue(input, "vietqr")
    })
    expect(visibleGuideIds(container)).toEqual([
      "goi-von-cong-dong",
      "nguoi-ung-ho-goi-von",
      "ung-ho-an-toan",
      "tao-chien-dich-minh-bach",
      "tao-poster-vietqr",
    ])

    // Empty composition guard: Escape during Vietnamese IME composition does not clear query
    act(() => {
      setInputValue(input, "vietqr")
    })
    const composingEsc = new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true })
    Object.defineProperty(composingEsc, "isComposing", { value: true })
    act(() => {
      input.dispatchEvent(composingEsc)
    })
    expect(input.value).toBe("vietqr")

    // Safari WebKit bug 165004 guard: Escape with keyCode === 229 does not clear query
    const safariEsc = new KeyboardEvent("keydown", {
      key: "Escape",
      keyCode: 229,
      bubbles: true,
      cancelable: true,
    })
    act(() => {
      input.dispatchEvent(safariEsc)
    })
    expect(input.value).toBe("vietqr")

    // Already-prevented Escape event does not clear query
    const preventedEsc = new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true })
    preventedEsc.preventDefault()
    act(() => {
      input.dispatchEvent(preventedEsc)
    })
    expect(input.value).toBe("vietqr")

    const normalEsc = new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true })
    act(() => {
      input.dispatchEvent(normalEsc)
    })
    expect(normalEsc.defaultPrevented).toBe(true)
    expect(input.value).toBe("")
    expect(visibleGuideIds(container)).toHaveLength(10)
  })

  it("filters by role chip, shows empty state when no match exists, and resets everything in 1 click", () => {
    act(() => {
      root.render(renderFixture())
    })

    const donorChip = container.querySelector<HTMLButtonElement>('[data-guide-role-chip="donor"]')!
    act(() => {
      donorChip.click()
    })

    expect(donorChip.getAttribute("aria-pressed")).toBe("true")
    expect(visibleGuideIds(container)).toEqual(["nguoi-ung-ho-goi-von", "kiem-tra-tu-thien", "ung-ho-an-toan"])
    expect(container.querySelector("[data-guides-result-count]")?.textContent).toBe("Hiển thị 3/10 hướng dẫn")

    const input = container.querySelector<HTMLInputElement>("[data-guides-search-input]")!
    act(() => {
      setInputValue(input, "poster vietqr")
    })

    expect(visibleGuideIds(container)).toEqual([])
    expect(container.querySelector("[data-guides-result-count]")?.textContent).toBe("Hiển thị 0/10 hướng dẫn")
    const gridWrapper = container.querySelector<HTMLElement>("[data-guides-grid-wrapper]")
    expect(gridWrapper?.getAttribute("data-guides-empty")).toBe("true")
    expect(gridWrapper?.hasAttribute("hidden")).toBe(false)
    expect(gridWrapper?.className).toContain("not-print:hidden")

    const emptyState = container.querySelector("[data-guides-empty-state]")
    expect(emptyState).not.toBeNull()
    expect(emptyState?.className).toContain("print:hidden")
    expect(container.querySelector("[data-guides-filter-reset-inline]")).not.toBeNull()
    expect(emptyState?.textContent).toContain("Không tìm thấy hướng dẫn phù hợp")

    const resetBtn = container.querySelector<HTMLButtonElement>("[data-guides-empty-reset]")!
    act(() => {
      resetBtn.click()
    })

    expect(input.value).toBe("")
    expect(
      container.querySelector<HTMLButtonElement>('[data-guide-role-chip="all"]')?.getAttribute("aria-pressed")
    ).toBe("true")
    expect(visibleGuideIds(container)).toHaveLength(10)
    expect(container.querySelector("[data-guides-empty-state]")).toBeNull()
    expect(container.querySelector("[data-guides-grid-wrapper]")?.getAttribute("data-guides-empty")).toBeNull()
    expect(container.querySelector("[data-guides-grid-wrapper]")?.className).not.toContain("not-print:hidden")
    expect(document.activeElement).toBe(input)
  })

  it("resets active filters and scrolls to target card on hashchange/click only when target is filtered out", () => {
    const jumpLink = document.createElement("a")
    jumpLink.href = "#sao-ke-cong-khai"
    document.body.append(jumpLink)

    try {
      act(() => {
        root.render(renderFixture())
      })

      const targetCard = container.querySelector<HTMLElement>("#sao-ke-cong-khai")!
      const scrollSpy = vi.fn(function (this: HTMLElement) {
        expect(this.getAttribute("data-guide-filtered")).toBeNull()
        expect(this.getAttribute("aria-hidden")).toBeNull()
      })
      targetCard.scrollIntoView = scrollSpy

      const csrChip = container.querySelector<HTMLButtonElement>('[data-guide-role-chip="csr"]')!
      const csrCard = container.querySelector<HTMLElement>("#tai-tro-doi-ung-csr")!
      const csrScrollSpy = vi.fn()
      csrCard.scrollIntoView = csrScrollSpy

      act(() => {
        csrChip.click()
      })
      expect(targetCard.getAttribute("data-guide-filtered")).toBe("true")
      expect(targetCard.getAttribute("aria-hidden")).toBe("true")

      // 0) hashchange to an ALREADY visible card keeps active filter and does not override scroll
      act(() => {
        window.location.hash = "#tai-tro-doi-ung-csr"
        window.dispatchEvent(new HashChangeEvent("hashchange"))
      })
      expect(csrChip.getAttribute("aria-pressed")).toBe("true")
      expect(csrScrollSpy).not.toHaveBeenCalled()

      // 1) New hashchange while target is filtered out -> unhides and scrolls after unhiding
      act(() => {
        window.location.hash = "#sao-ke-cong-khai"
        window.dispatchEvent(new HashChangeEvent("hashchange"))
      })

      expect(visibleGuideIds(container)).toHaveLength(10)
      expect(container.querySelector("[data-guides-result-count]")?.textContent).toBe("Hiển thị 10/10 hướng dẫn")
      expect(scrollSpy).toHaveBeenCalledTimes(1)
      expect(scrollSpy).toHaveBeenCalledWith({ block: "start" })

      // 2) Same hash already in URL while target is filtered out -> delegated click unhides and scrolls
      act(() => {
        csrChip.click()
      })
      expect(targetCard.getAttribute("data-guide-filtered")).toBe("true")

      act(() => {
        jumpLink.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, button: 0 }))
      })

      expect(visibleGuideIds(container)).toHaveLength(10)
      expect(targetCard.getAttribute("data-guide-filtered")).toBeNull()
      expect(scrollSpy).toHaveBeenCalledTimes(2)
    } finally {
      jumpLink.remove()
    }
  })

  it("supports global '/' focus shortcut while ignoring modals, dropdowns, editable elements, modifiers, and IME", () => {
    act(() => {
      root.render(renderFixture())
    })

    const input = container.querySelector<HTMLInputElement>("[data-guides-search-input]")!
    const describedBy = input.getAttribute("aria-describedby")
    expect(describedBy).toBeTruthy()
    expect(container.querySelector(`#${CSS.escape(describedBy!)}`)?.textContent).toContain("gạch chéo")

    const hint = container.querySelector("kbd[data-guides-search-shortcut-hint]")
    expect(hint?.textContent).toBe("/")
    expect(hint?.className).toContain("bg-raised")

    const unrelatedInput = document.createElement("input")
    const unrelatedTextarea = document.createElement("textarea")
    const unrelatedSelect = document.createElement("select")
    const editableDiv = document.createElement("div")
    editableDiv.setAttribute("contenteditable", "true")
    const nonEditableDiv = document.createElement("div")
    nonEditableDiv.setAttribute("contenteditable", "false")
    nonEditableDiv.tabIndex = 0
    const openDialog = document.createElement("dialog")
    openDialog.setAttribute("open", "")
    document.body.append(unrelatedInput, unrelatedTextarea, unrelatedSelect, editableDiv, nonEditableDiv, openDialog)

    try {
      // Ignored while native <dialog open> is open
      act(() => {
        window.dispatchEvent(new KeyboardEvent("keydown", { key: "/", bubbles: true, cancelable: true }))
      })
      expect(document.activeElement).not.toBe(input)
      openDialog.remove()

      // Ignored while role="dialog" / aria-modal="true" is open
      const ariaModal = document.createElement("div")
      ariaModal.setAttribute("aria-modal", "true")
      document.body.append(ariaModal)
      act(() => {
        window.dispatchEvent(new KeyboardEvent("keydown", { key: "/", bubbles: true, cancelable: true }))
      })
      expect(document.activeElement).not.toBe(input)
      ariaModal.remove()

      // Ignored while a <details data-dropdown open> menu is open
      const dropdown = document.createElement("details")
      dropdown.setAttribute("data-dropdown", "")
      dropdown.setAttribute("open", "")
      document.body.append(dropdown)
      act(() => {
        window.dispatchEvent(new KeyboardEvent("keydown", { key: "/", bubbles: true, cancelable: true }))
      })
      expect(document.activeElement).not.toBe(input)
      dropdown.remove()

      // Ignored inside input, textarea, select, and contenteditable
      for (const el of [unrelatedInput, unrelatedTextarea, unrelatedSelect, editableDiv]) {
        el.focus()
        act(() => {
          el.dispatchEvent(new KeyboardEvent("keydown", { key: "/", bubbles: true, cancelable: true }))
        })
        expect(document.activeElement).not.toBe(input)
      }

      // Ignored with modifier keys
      nonEditableDiv.focus()
      for (const modifier of [{ metaKey: true }, { ctrlKey: true }, { altKey: true }]) {
        const modEvent = new KeyboardEvent("keydown", { key: "/", bubbles: true, cancelable: true, ...modifier })
        act(() => {
          window.dispatchEvent(modEvent)
        })
        expect(modEvent.defaultPrevented).toBe(false)
        expect(document.activeElement).not.toBe(input)
      }

      // Ignored when defaultPrevented is already true
      const preventedSlash = new KeyboardEvent("keydown", { key: "/", bubbles: true, cancelable: true })
      preventedSlash.preventDefault()
      act(() => {
        window.dispatchEvent(preventedSlash)
      })
      expect(document.activeElement).not.toBe(input)

      // Ignored during IME composition (isComposing and Safari keyCode === 229)
      const imeSlash = new KeyboardEvent("keydown", { key: "/", bubbles: true, cancelable: true })
      Object.defineProperty(imeSlash, "isComposing", { value: true })
      act(() => {
        window.dispatchEvent(imeSlash)
      })
      expect(imeSlash.defaultPrevented).toBe(false)
      expect(document.activeElement).not.toBe(input)

      const safariImeSlash = new KeyboardEvent("keydown", {
        key: "/",
        keyCode: 229,
        bubbles: true,
        cancelable: true,
      })
      act(() => {
        window.dispatchEvent(safariImeSlash)
      })
      expect(safariImeSlash.defaultPrevented).toBe(false)
      expect(document.activeElement).not.toBe(input)

      // Focuses input from contenteditable="false" / neutral target and hides shortcut hint while focused
      const slashEvent = new KeyboardEvent("keydown", { key: "/", bubbles: true, cancelable: true })
      act(() => {
        nonEditableDiv.dispatchEvent(slashEvent)
      })
      expect(slashEvent.defaultPrevented).toBe(true)
      expect(document.activeElement).toBe(input)
      expect(container.querySelector("kbd[data-guides-search-shortcut-hint]")).toBeNull()

      // Shortcut hint reappears after blur when query is empty
      act(() => {
        input.blur()
      })
      expect(container.querySelector("kbd[data-guides-search-shortcut-hint]")).not.toBeNull()
    } finally {
      unrelatedInput.remove()
      unrelatedTextarea.remove()
      unrelatedSelect.remove()
      editableDiv.remove()
      nonEditableDiv.remove()
      openDialog.remove()
    }
  })

  it("renders 5 one-tap Vietnamese topic chips with >=44px targets and wrap gap, toggling and filtering cleanly", () => {
    expect(GUIDE_TOPIC_CHIPS.map((c) => c.label)).toEqual([
      "Gọi vốn cộng đồng",
      "Nghị định 93",
      "Sao kê",
      "VietQR",
      "CSR",
    ])

    act(() => {
      root.render(renderFixture())
    })

    const roleGroup = container.querySelector('[role="group"][aria-label="Lọc hướng dẫn theo đối tượng"]')!
    expect(roleGroup.className).toContain("gap-y-2.5")

    const topicGroup = container.querySelector(
      '[data-guides-topic-chips][role="group"][aria-label="Lọc nhanh theo chủ đề"]'
    )!
    expect(topicGroup).not.toBeNull()
    expect(topicGroup.className).toContain("flex-wrap")
    expect(topicGroup.className).toContain("gap-y-2.5")

    const topicButtons = Array.from(topicGroup.querySelectorAll<HTMLButtonElement>("button[data-guide-topic-chip]"))
    expect(topicButtons.map((btn) => btn.getAttribute("data-guide-topic-chip"))).toEqual([
      "Gọi vốn cộng đồng",
      "Nghị định 93",
      "Sao kê ngân hàng",
      "VietQR",
      "CSR",
    ])
    expect(topicButtons.map((btn) => btn.textContent)).toEqual([
      "Gọi vốn cộng đồng",
      "Nghị định 93",
      "Sao kê",
      "VietQR",
      "CSR",
    ])
    for (const btn of topicButtons) {
      expect(btn.className).toContain("min-h-11")
      expect(btn.getAttribute("aria-pressed")).toBe("false")
    }

    const input = container.querySelector<HTMLInputElement>("[data-guides-search-input]")!
    const status = container.querySelector("[data-guides-result-count]")!

    // Clicking a topic chip resets an incompatible role filter so one-tap results are never unexpectedly empty
    const donorChip = container.querySelector<HTMLButtonElement>('[data-guide-role-chip="donor"]')!
    act(() => {
      donorChip.click()
    })
    expect(donorChip.getAttribute("aria-pressed")).toBe("true")

    const csrTopic = topicGroup.querySelector<HTMLButtonElement>('[data-guide-topic-chip="CSR"]')!
    act(() => {
      csrTopic.click()
    })
    expect(
      container.querySelector<HTMLButtonElement>('[data-guide-role-chip="all"]')?.getAttribute("aria-pressed")
    ).toBe("true")
    expect(csrTopic.getAttribute("aria-pressed")).toBe("true")
    expect(input.value).toBe("CSR")
    expect(visibleGuideIds(container)).toEqual(["tai-tro-doi-ung-csr"])
    expect(status.textContent).toBe("Hiển thị 1/10 hướng dẫn")

    // Clicking the active topic chip toggles it off and restores all 10 guides
    act(() => {
      csrTopic.click()
    })
    expect(csrTopic.getAttribute("aria-pressed")).toBe("false")
    expect(input.value).toBe("")
    expect(visibleGuideIds(container)).toHaveLength(10)
    expect(status.textContent).toBe("Hiển thị 10/10 hướng dẫn")

    // Clicking Gọi vốn cộng đồng yields goi-von-cong-dong & nguoi-ung-ho-goi-von
    const crowdfundingChip = topicGroup.querySelector<HTMLButtonElement>('[data-guide-topic-chip="Gọi vốn cộng đồng"]')!
    act(() => {
      crowdfundingChip.click()
    })
    expect(crowdfundingChip.getAttribute("aria-pressed")).toBe("true")
    expect(visibleGuideIds(container)).toEqual(["goi-von-cong-dong", "nguoi-ung-ho-goi-von"])
    expect(status.textContent).toBe("Hiển thị 2/10 hướng dẫn")

    // Clicking Nghị định 93, Sao kê, and VietQR each yields matching subsets
    const decreeChip = topicGroup.querySelector<HTMLButtonElement>('[data-guide-topic-chip="Nghị định 93"]')!
    act(() => {
      decreeChip.click()
    })
    expect(decreeChip.getAttribute("aria-pressed")).toBe("true")
    expect(visibleGuideIds(container)).toContain("gay-quy-nghi-dinh-93")
    expect(visibleGuideIds(container).length).toBeGreaterThan(0)
    expect(visibleGuideIds(container).length).toBeLessThan(10)

    const statementChip = topicGroup.querySelector<HTMLButtonElement>('[data-guide-topic-chip="Sao kê ngân hàng"]')!
    act(() => {
      statementChip.click()
    })
    expect(statementChip.getAttribute("aria-pressed")).toBe("true")
    expect(decreeChip.getAttribute("aria-pressed")).toBe("false")
    expect(visibleGuideIds(container)).toEqual(["sao-ke-cong-khai", "lap-du-toan-giai-ngan"])
    expect(status.textContent).toBe("Hiển thị 2/10 hướng dẫn")

    const vietqrChip = topicGroup.querySelector<HTMLButtonElement>('[data-guide-topic-chip="VietQR"]')!
    act(() => {
      vietqrChip.click()
    })
    expect(vietqrChip.getAttribute("aria-pressed")).toBe("true")
    expect(visibleGuideIds(container)).toEqual([
      "goi-von-cong-dong",
      "nguoi-ung-ho-goi-von",
      "ung-ho-an-toan",
      "tao-chien-dich-minh-bach",
      "tao-poster-vietqr",
    ])

    // Accent-insensitive manual input highlights the matching topic chip
    act(() => {
      setInputValue(input, "nghi dinh 93")
    })
    expect(decreeChip.getAttribute("aria-pressed")).toBe("true")
    expect(vietqrChip.getAttribute("aria-pressed")).toBe("false")
  })

  it("stays client-safe, zero-PII, semantic-token-only, lookbehind-free, and em-dash-free", () => {
    const filePath = join(dirname(fileURLToPath(import.meta.url)), "GuidesDirectoryFilter.tsx")
    const source = readFileSync(filePath, "utf8")
    expect(source).toMatch(/^"use client"/m)
    expect(source).not.toMatch(
      /from\s+["'](?:@\/server\/|@\/lib\/supabase|@\/lib\/campaigns|server-only|node:|next\/cache|ai["']|@ai-sdk\/)/
    )
    const sourceWithoutComments = source.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, "")
    expect(sourceWithoutComments).not.toMatch(
      /\b(?:localStorage|sessionStorage|document\.cookie|gtag|fetch\s*\(|console\.)/
    )
    expect(source).not.toMatch(RAW_TAILWIND_PALETTE_REGEX)
    expect(source).not.toContain("(?<=")
    expect(source).not.toContain("(?<!")
    expect(source).not.toContain("\u2014")
  })
})
