// @vitest-environment happy-dom
import { readFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

import { act, createElement, type ComponentProps } from "react"
import { createRoot, type Root } from "react-dom/client"
import { renderToStaticMarkup } from "react-dom/server"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import type { OrganizerSearchItem } from "@/lib/organizer-search"

import { OrganizerLiveSearch } from "./OrganizerLiveSearch"

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined
}

const RAW_TAILWIND_PALETTE_REGEX =
  /\b(?:bg|text|border(?:-[trblxyse])?|ring|outline|divide|fill|stroke|from|via|to|decoration|accent|caret|shadow|placeholder)-(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose|white|black)(?:-\d{2,3})?\b/

const SAMPLE_ITEMS: readonly OrganizerSearchItem[] = [
  {
    handle: "quy-ban-may",
    displayName: "Quỹ Bản Mây",
    kind: "organization",
    verificationStatus: "verified",
    disbursementsExplainedPercent: 100,
  },
  {
    handle: "hoi-da-nang",
    displayName: "Hội Tình Nguyện Đà Nẵng",
    kind: "organization",
    verificationStatus: "verified",
    disbursementsExplainedPercent: 92,
  },
  {
    handle: "minh-anh",
    displayName: "Đặng Minh Anh",
    kind: "individual",
    verificationStatus: "unverified",
    disbursementsExplainedPercent: null,
  },
]

let container: HTMLDivElement
let root: Root

function renderSearch(props: Partial<ComponentProps<typeof OrganizerLiveSearch>> = {}) {
  act(() => {
    root.render(
      createElement(OrganizerLiveSearch, {
        items: SAMPLE_ITEMS,
        directoryAvailable: true,
        hasMorePages: false,
        ...props,
      })
    )
  })
}

function setInputValue(input: HTMLInputElement, value: string) {
  const nativeSetter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value")?.set
  act(() => {
    nativeSetter?.call(input, value)
    input.dispatchEvent(new Event("input", { bubbles: true }))
  })
}

beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  container = document.createElement("div")
  document.body.append(container)
  root = createRoot(container)
})

afterEach(() => {
  vi.useRealTimers()
  act(() => root.unmount())
  container.remove()
  vi.restoreAllMocks()
})

describe("OrganizerLiveSearch (/to-chuc, Give v121D, DOS/Give#1615)", () => {
  it("renders a no-JS compatible GET /to-chuc form preserving hidden filter inputs", () => {
    const html = renderToStaticMarkup(
      createElement(OrganizerLiveSearch, {
        initialQuery: "quy",
        kind: "organization",
        activity: "live",
        verified: true,
        sort: "raised",
        items: SAMPLE_ITEMS,
        directoryAvailable: true,
        hasMorePages: true,
      })
    )

    const doc = new DOMParser().parseFromString(html, "text/html")
    const form = doc.querySelector('form[role="search"]')
    expect(form?.getAttribute("action")).toBe("/to-chuc")
    expect(form?.getAttribute("method")).toBe("get")
    expect(form?.getAttribute("aria-label")).toBe("Tìm người tổ chức")
    expect(form?.querySelector('input[type="hidden"][name="kind"]')?.getAttribute("value")).toBe("organization")
    expect(form?.querySelector('input[type="hidden"][name="activity"]')?.getAttribute("value")).toBe("live")
    expect(form?.querySelector('input[type="hidden"][name="verified"]')?.getAttribute("value")).toBe("1")
    expect(form?.querySelector('input[type="hidden"][name="sort"]')?.getAttribute("value")).toBe("raised")

    const input = form?.querySelector('input[name="q"]')
    expect(input?.getAttribute("type")).toBe("search")
    expect(input?.getAttribute("value")).toBe("quy")
    expect(input?.getAttribute("maxlength")).toBe("80")
    expect(form?.querySelector('button[type="submit"]')?.textContent?.trim()).toBe("Tìm")
    expect(form?.querySelector("[data-organizer-search-dropdown]")).toBeNull()
    // Pre-hydration/no-JS keeps native search clear button visible and omits dead JS clear button (DOS/Give#1625).
    expect(input?.className).not.toContain("[&::-webkit-search-cancel-button]:hidden")
    expect(form?.querySelector("[data-organizer-search-clear]")).toBeNull()
  })

  it("filters live suggestions accent-insensitively and updates the debounced polite live region", () => {
    vi.useFakeTimers()
    renderSearch({ hasMorePages: true })

    const input = container.querySelector<HTMLInputElement>("input[data-organizer-search-input]")!
    expect(container.querySelector("[data-organizer-search-dropdown]")).toBeNull()

    setInputValue(input, "da nang")

    const dropdown = container.querySelector("[data-organizer-search-dropdown]")!
    expect(dropdown).not.toBeNull()
    expect(container.querySelector("[data-organizer-search-summary]")?.textContent).toBe(
      "Khớp 1/3 hồ sơ đã tải · Nhấn Enter để tìm toàn bộ danh bạ."
    )
    const suggestions = dropdown.querySelectorAll("[data-organizer-search-suggestion]")
    expect(suggestions).toHaveLength(1)
    expect(suggestions[0]?.getAttribute("href")).toBe("/u/hoi-da-nang")
    expect(suggestions[0]?.textContent).toContain("Hội Tình Nguyện Đà Nẵng")
    expect(suggestions[0]?.textContent).toContain("92%")

    // Debounced live region updates after 180ms
    const liveRegion = container.querySelector("[data-organizer-search-live-region]")!
    expect(liveRegion.textContent).toBe("")
    act(() => {
      vi.advanceTimersByTime(180)
    })
    expect(liveRegion.textContent).toBe("Khớp 1/3 hồ sơ đã tải · Nhấn Enter để tìm toàn bộ danh bạ.")

    // Non-matching query displays honest fallback message with submit button
    setInputValue(input, "khong-ton-tai")
    expect(container.querySelectorAll("[data-organizer-search-suggestion]")).toHaveLength(0)
    expect(container.querySelector("[data-organizer-search-summary]")?.textContent).toBe(
      "Chưa thấy trong 3 hồ sơ đã tải. Nhấn Enter để tìm toàn bộ danh bạ."
    )
    expect(container.querySelector('button[type="submit"][data-organizer-search-submit-all]')).not.toBeNull()
  })

  it("supports the clear button (min-h-11 min-w-11), global '/' focus shortcut, and IME-safe Escape", () => {
    renderSearch()

    const input = container.querySelector<HTMLInputElement>("input[data-organizer-search-input]")!
    const unrelatedInput = document.createElement("input")
    const editableDiv = document.createElement("div")
    editableDiv.setAttribute("contenteditable", "true")
    const openDialog = document.createElement("dialog")
    openDialog.setAttribute("open", "")
    document.body.append(unrelatedInput, editableDiv, openDialog)

    try {
      // Ignored while modal dialog is open
      act(() => {
        window.dispatchEvent(new KeyboardEvent("keydown", { key: "/", bubbles: true, cancelable: true }))
      })
      expect(document.activeElement).not.toBe(input)
      openDialog.remove()

      // Ignored while a details[data-dropdown] menu is open (DOS/Give#1692 regression guard)
      const dropdown = document.createElement("details")
      dropdown.setAttribute("data-dropdown", "")
      dropdown.setAttribute("open", "")
      document.body.append(dropdown)
      try {
        const dropdownSlash = new KeyboardEvent("keydown", { key: "/", bubbles: true, cancelable: true })
        act(() => {
          window.dispatchEvent(dropdownSlash)
        })
        expect(dropdownSlash.defaultPrevented).toBe(false)
        expect(document.activeElement).not.toBe(input)
      } finally {
        dropdown.remove()
      }

      // Not blocked when details[data-dropdown] is closed
      const closedDropdown = document.createElement("details")
      closedDropdown.setAttribute("data-dropdown", "")
      document.body.append(closedDropdown)
      try {
        const closedDropdownSlash = new KeyboardEvent("keydown", { key: "/", bubbles: true, cancelable: true })
        act(() => {
          window.dispatchEvent(closedDropdownSlash)
        })
        expect(closedDropdownSlash.defaultPrevented).toBe(true)
        expect(document.activeElement).toBe(input)
        act(() => {
          input.blur()
        })
      } finally {
        closedDropdown.remove()
      }

      // Ignored while typing inside another input or contenteditable
      unrelatedInput.focus()
      act(() => {
        unrelatedInput.dispatchEvent(new KeyboardEvent("keydown", { key: "/", bubbles: true, cancelable: true }))
      })
      expect(document.activeElement).toBe(unrelatedInput)

      editableDiv.focus()
      act(() => {
        editableDiv.dispatchEvent(new KeyboardEvent("keydown", { key: "/", bubbles: true, cancelable: true }))
      })
      expect(document.activeElement).not.toBe(input)

      // Works from neutral focus target
      editableDiv.blur()
      unrelatedInput.blur()
      const slashEvent = new KeyboardEvent("keydown", { key: "/", bubbles: true, cancelable: true })
      act(() => {
        window.dispatchEvent(slashEvent)
      })
      expect(slashEvent.defaultPrevented).toBe(true)
      expect(document.activeElement).toBe(input)

      // Type and verify clear button size & behavior
      setInputValue(input, "ban may")
      const clearBtn = container.querySelector<HTMLButtonElement>("button[data-organizer-search-clear]")!
      expect(clearBtn).not.toBeNull()
      expect(clearBtn.className).toContain("min-h-11")
      expect(clearBtn.className).toContain("min-w-11")

      act(() => {
        clearBtn.click()
      })
      expect(input.value).toBe("")
      expect(container.querySelector("[data-organizer-search-dropdown]")).toBeNull()
      expect(document.activeElement).toBe(input)

      // IME-composing Escape must NOT clear or close
      setInputValue(input, "quy")
      expect(container.querySelector("[data-organizer-search-dropdown]")).not.toBeNull()
      act(() => {
        const composingEsc = new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true })
        Object.defineProperty(composingEsc, "isComposing", { value: true })
        input.dispatchEvent(composingEsc)
      })
      expect(input.value).toBe("quy")
      expect(container.querySelector("[data-organizer-search-dropdown]")).not.toBeNull()

      // Non-composing Escape closes dropdown and clears query
      act(() => {
        const esc = new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true })
        input.dispatchEvent(esc)
      })
      expect(input.value).toBe("")
      expect(container.querySelector("[data-organizer-search-dropdown]")).toBeNull()
    } finally {
      unrelatedInput.remove()
      editableDiv.remove()
      openDialog.remove()
    }
  })

  it("closes dropdown on outside pointerdown, Tab blur out, punctuation-only input, and unavailable directory", () => {
    renderSearch({ directoryAvailable: true })
    const form = container.querySelector<HTMLFormElement>("form[data-organizer-live-search]")!
    const input = container.querySelector<HTMLInputElement>("input[data-organizer-search-input]")!
    const outsideBtn = document.createElement("button")
    const alertDialog = document.createElement("div")
    alertDialog.setAttribute("role", "alertdialog")
    document.body.append(outsideBtn, alertDialog)

    try {
      // Punctuation-only query never opens dropdown with bogus match count
      setInputValue(input, "---")
      expect(container.querySelector("[data-organizer-search-dropdown]")).toBeNull()
      setInputValue(input, "@@@")
      expect(container.querySelector("[data-organizer-search-dropdown]")).toBeNull()

      // '/' ignored when role="alertdialog" is mounted
      act(() => {
        window.dispatchEvent(new KeyboardEvent("keydown", { key: "/", bubbles: true, cancelable: true }))
      })
      expect(document.activeElement).not.toBe(input)
      alertDialog.remove()

      // Open dropdown with valid query
      setInputValue(input, "minh")
      expect(container.querySelector("[data-organizer-search-dropdown]")).not.toBeNull()

      // Focus moving inside form (to a suggestion link) keeps dropdown open
      const suggestion = container.querySelector<HTMLAnchorElement>("[data-organizer-search-suggestion]")!
      act(() => {
        input.dispatchEvent(new FocusEvent("focusout", { bubbles: true, relatedTarget: suggestion }))
      })
      expect(container.querySelector("[data-organizer-search-dropdown]")).not.toBeNull()

      // Focus Tabbing outside form closes dropdown
      act(() => {
        form.dispatchEvent(new FocusEvent("focusout", { bubbles: true, relatedTarget: outsideBtn }))
      })
      expect(container.querySelector("[data-organizer-search-dropdown]")).toBeNull()

      // Outside pointerdown closes dropdown
      setInputValue(input, "hoi")
      expect(container.querySelector("[data-organizer-search-dropdown]")).not.toBeNull()
      act(() => {
        document.body.dispatchEvent(new Event("pointerdown", { bubbles: true }))
      })
      expect(container.querySelector("[data-organizer-search-dropdown]")).toBeNull()

      // Safari keyCode === 229 fallback guard prevents Escape clear during IME confirmation
      setInputValue(input, "quy")
      act(() => {
        const legacyImeEsc = new KeyboardEvent("keydown", {
          key: "Escape",
          keyCode: 229,
          bubbles: true,
          cancelable: true,
        })
        input.dispatchEvent(legacyImeEsc)
      })
      expect(input.value).toBe("quy")
      expect(container.querySelector("[data-organizer-search-dropdown]")).not.toBeNull()

      renderSearch({ directoryAvailable: false })
      setInputValue(input, "minh")
      expect(container.querySelector("[data-organizer-search-dropdown]")).toBeNull()
    } finally {
      outsideBtn.remove()
      alertDialog.remove()
    }
  })

  it("stays client-safe, semantic-token-only, lookbehind-free, and em-dash-free", () => {
    const filePath = join(dirname(fileURLToPath(import.meta.url)), "OrganizerLiveSearch.tsx")
    const source = readFileSync(filePath, "utf8")
    expect(source).toMatch(/^"use client"/m)
    expect(source).not.toMatch(
      /from\s+["'](?:@\/server\/|@\/lib\/supabase|@\/lib\/organizer-directory|server-only|node:|next\/cache|ai["']|@ai-sdk\/)/
    )
    expect(source).not.toMatch(RAW_TAILWIND_PALETTE_REGEX)
    expect(source).not.toContain("(?<=")
    expect(source).not.toContain("(?<!")
    expect(source).not.toContain("\u2014")
  })
})
