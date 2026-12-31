// @vitest-environment happy-dom
import { act, createElement } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { PUBLIC_GUIDES } from "@/lib/public-guides"

import { GuidesDirectoryFilter } from "./GuidesDirectoryFilter"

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
  it("renders accessible search input, 5 role chips with >=44px targets, live count, and all 8 cards visible initially", () => {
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
    expect(status?.textContent).toBe("Hiển thị 8/8 hướng dẫn")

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
    expect(visibleGuideIds(container)).toHaveLength(8)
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
    expect(container.querySelector("[data-guides-result-count]")?.textContent).toBe("Hiển thị 1/8 hướng dẫn")

    const clearBtn = container.querySelector<HTMLButtonElement>("[data-guides-search-clear]")
    expect(clearBtn).not.toBeNull()
    expect(clearBtn?.getAttribute("aria-label")).toBe("Xóa từ khóa tìm kiếm")

    act(() => {
      clearBtn?.click()
    })

    expect(input.value).toBe("")
    expect(visibleGuideIds(container)).toHaveLength(8)
    expect(container.querySelector("[data-guides-result-count]")?.textContent).toBe("Hiển thị 8/8 hướng dẫn")
    expect(document.activeElement).toBe(input)

    // Escape clears query when non-empty
    act(() => {
      setInputValue(input, "vietqr")
    })
    expect(visibleGuideIds(container)).toEqual(["ung-ho-an-toan", "tao-chien-dich-minh-bach", "tao-poster-vietqr"])

    // Empty composition guard: Escape during Vietnamese IME composition does not clear query
    act(() => {
      setInputValue(input, "vietqr")
    })
    const composingEsc = new KeyboardEvent("keydown", { key: "Escape", bubbles: true })
    Object.defineProperty(composingEsc, "isComposing", { value: true })
    act(() => {
      input.dispatchEvent(composingEsc)
    })
    expect(input.value).toBe("vietqr")

    act(() => {
      input.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }))
    })
    expect(input.value).toBe("")
    expect(visibleGuideIds(container)).toHaveLength(8)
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
    expect(visibleGuideIds(container)).toEqual(["kiem-tra-tu-thien", "ung-ho-an-toan"])
    expect(container.querySelector("[data-guides-result-count]")?.textContent).toBe("Hiển thị 2/8 hướng dẫn")

    const input = container.querySelector<HTMLInputElement>("[data-guides-search-input]")!
    act(() => {
      setInputValue(input, "poster vietqr")
    })

    expect(visibleGuideIds(container)).toEqual([])
    expect(container.querySelector("[data-guides-result-count]")?.textContent).toBe("Hiển thị 0/8 hướng dẫn")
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
    expect(visibleGuideIds(container)).toHaveLength(8)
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

      expect(visibleGuideIds(container)).toHaveLength(8)
      expect(container.querySelector("[data-guides-result-count]")?.textContent).toBe("Hiển thị 8/8 hướng dẫn")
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

      expect(visibleGuideIds(container)).toHaveLength(8)
      expect(targetCard.getAttribute("data-guide-filtered")).toBeNull()
      expect(scrollSpy).toHaveBeenCalledTimes(2)
    } finally {
      jumpLink.remove()
    }
  })
})
