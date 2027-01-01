// @vitest-environment happy-dom
import { readFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

import { act, createElement, type ComponentProps } from "react"
import { createRoot, hydrateRoot, type Root } from "react-dom/client"
import { renderToStaticMarkup } from "react-dom/server"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { OrganizerPortfolioSearchInput } from "./OrganizerPortfolioSearchInput"

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined
}

const RAW_TAILWIND_PALETTE_REGEX =
  /\b(?:bg|text|border(?:-[trblxyse])?|ring|outline|divide|fill|stroke|from|via|to|decoration|accent|caret|shadow|placeholder)-(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose|white|black)(?:-\d{2,3})?\b/

let container: HTMLDivElement
let root: Root

function renderSearchInput(props: Partial<ComponentProps<typeof OrganizerPortfolioSearchInput>> = {}) {
  act(() => {
    root.render(
      createElement(
        "form",
        { method: "GET", action: "/quan-ly/chien-dich", role: "search" },
        createElement(OrganizerPortfolioSearchInput, {
          id: "campaigns-search-q",
          initialQuery: "",
          clearQueryHref: "/quan-ly/chien-dich",
          filterKey: "all\0all\0all\0newest",
          maxLength: 100,
          ...props,
        })
      )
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
  act(() => root.unmount())
  container.remove()
  vi.restoreAllMocks()
})

describe("OrganizerPortfolioSearchInput (/quan-ly/chien-dich, Give v126C, DOS/Give#1668)", () => {
  it("preserves zero-JS input parity, hides native cancel only when hydrated or non-empty, and omits dead SSR clear button", () => {
    const emptyHtml = renderToStaticMarkup(
      createElement(OrganizerPortfolioSearchInput, {
        id: "campaigns-search-q",
        initialQuery: "",
        clearQueryHref: "/quan-ly/chien-dich",
        filterKey: "all\0all\0all\0newest",
        maxLength: 100,
      })
    )
    const emptyDoc = new DOMParser().parseFromString(emptyHtml, "text/html")
    expect(emptyDoc.querySelector("search")).toBeNull()
    const emptyInput = emptyDoc.querySelector("input#campaigns-search-q[name='q']")
    expect(emptyInput?.getAttribute("type")).toBe("search")
    expect(emptyInput?.getAttribute("maxlength")).toBe("100")
    expect(emptyInput?.getAttribute("enterkeyhint")).toBe("search")
    expect(emptyInput?.getAttribute("autocomplete")).toBe("off")
    expect(emptyInput?.getAttribute("autocorrect")).toBe("off")
    expect(emptyInput?.getAttribute("autocapitalize")).toBe("none")
    expect(emptyInput?.getAttribute("spellcheck")).toBe("false")
    expect(emptyInput?.getAttribute("placeholder")).toBe("Nhập tên chiến dịch hoặc slug…")
    expect(emptyInput?.className).toContain("min-h-11")
    expect(emptyInput?.className).not.toContain("[&::-webkit-search-cancel-button]:hidden")
    expect(emptyDoc.querySelector("[data-campaigns-search-clear]")).toBeNull()
    const hint = emptyDoc.querySelector("kbd[data-campaigns-search-shortcut-hint]")
    expect(hint?.textContent).toBe("/")
    expect(hint?.className).toContain("bg-raised")
    expect(emptyDoc.querySelector('label[for="campaigns-search-q"]')?.textContent).toContain(
      "Tìm theo tên chiến dịch hoặc đường dẫn (slug)"
    )

    const activeHtml = renderToStaticMarkup(
      createElement(OrganizerPortfolioSearchInput, {
        id: "campaigns-search-q",
        initialQuery: "bep-am",
        clearQueryHref: "/quan-ly/chien-dich?status=live&type=give&role=owner&sort=raised_desc",
        filterKey: "live\0give\0owner\0raised_desc",
        maxLength: 100,
      })
    )
    const activeDoc = new DOMParser().parseFromString(activeHtml, "text/html")
    const activeInput = activeDoc.querySelector("input#campaigns-search-q[name='q']")
    expect(activeInput?.getAttribute("value")).toBe("bep-am")
    expect(activeInput?.className).toContain("[&::-webkit-search-cancel-button]:hidden")
    const clearLink = activeDoc.querySelector("a[data-campaigns-search-clear]")
    expect(clearLink?.getAttribute("href")).toBe(
      "/quan-ly/chien-dich?status=live&type=give&role=owner&sort=raised_desc"
    )
    expect(clearLink?.className).toContain("min-h-11")
    expect(clearLink?.className).toContain("min-w-11")
  })

  it("supports global '/' focus shortcut while ignoring modals, dropdowns, editable elements, closed details, modifiers, and IME", () => {
    renderSearchInput()

    const input = container.querySelector<HTMLInputElement>("input#campaigns-search-q")!
    const unrelatedInput = document.createElement("input")
    const editableDiv = document.createElement("div")
    editableDiv.setAttribute("contenteditable", "true")
    const openDialog = document.createElement("dialog")
    openDialog.setAttribute("open", "")
    document.body.append(unrelatedInput, editableDiv, openDialog)

    try {
      // Ignored while dialog is open
      act(() => {
        window.dispatchEvent(new KeyboardEvent("keydown", { key: "/", bubbles: true, cancelable: true }))
      })
      expect(document.activeElement).not.toBe(input)
      openDialog.remove()

      // Ignored while aria-modal="true" is open
      const ariaModal = document.createElement("div")
      ariaModal.setAttribute("aria-modal", "true")
      document.body.append(ariaModal)
      act(() => {
        window.dispatchEvent(new KeyboardEvent("keydown", { key: "/", bubbles: true, cancelable: true }))
      })
      expect(document.activeElement).not.toBe(input)
      ariaModal.remove()

      // Ignored while <details data-dropdown open> menu is open
      const dropdown = document.createElement("details")
      dropdown.setAttribute("data-dropdown", "")
      dropdown.setAttribute("open", "")
      document.body.append(dropdown)
      act(() => {
        window.dispatchEvent(new KeyboardEvent("keydown", { key: "/", bubbles: true, cancelable: true }))
      })
      expect(document.activeElement).not.toBe(input)
      dropdown.remove()

      // Ignored inside inputs and contenteditable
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
      editableDiv.blur()
      unrelatedInput.blur()

      // Ignored with modifier keys
      for (const modifier of [{ metaKey: true }, { ctrlKey: true }, { altKey: true }]) {
        const modEvent = new KeyboardEvent("keydown", { key: "/", bubbles: true, cancelable: true, ...modifier })
        act(() => {
          window.dispatchEvent(modEvent)
        })
        expect(modEvent.defaultPrevented).toBe(false)
        expect(document.activeElement).not.toBe(input)
      }

      // Ignored during IME composition (isComposing and Safari keyCode === 229)
      const imeEvent = new KeyboardEvent("keydown", { key: "/", bubbles: true, cancelable: true })
      Object.defineProperty(imeEvent, "isComposing", { value: true })
      act(() => {
        window.dispatchEvent(imeEvent)
      })
      expect(imeEvent.defaultPrevented).toBe(false)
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

      // Focuses input from neutral target and hides shortcut hint while focused
      const slashEvent = new KeyboardEvent("keydown", { key: "/", bubbles: true, cancelable: true })
      act(() => {
        window.dispatchEvent(slashEvent)
      })
      expect(slashEvent.defaultPrevented).toBe(true)
      expect(document.activeElement).toBe(input)
      expect(container.querySelector("[data-campaigns-search-shortcut-hint]")).toBeNull()
    } finally {
      unrelatedInput.remove()
      editableDiv.remove()
      openDialog.remove()
    }
  })

  it("ignores '/' shortcut when mounted inside a closed ancestor <details> disclosure", () => {
    const details = document.createElement("details")
    const host = document.createElement("div")
    details.append(host)
    document.body.append(details)
    const nestedRoot = createRoot(host)

    try {
      act(() => {
        nestedRoot.render(
          createElement(OrganizerPortfolioSearchInput, {
            id: "campaigns-search-q-nested",
            initialQuery: "",
            clearQueryHref: "/quan-ly/chien-dich",
            filterKey: "all\0all\0all\0newest",
            maxLength: 100,
          })
        )
      })

      const nestedInput = host.querySelector<HTMLInputElement>("input#campaigns-search-q-nested")!
      const slashClosed = new KeyboardEvent("keydown", { key: "/", bubbles: true, cancelable: true })
      act(() => {
        window.dispatchEvent(slashClosed)
      })
      expect(slashClosed.defaultPrevented).toBe(false)
      expect(document.activeElement).not.toBe(nestedInput)

      details.setAttribute("open", "")
      const slashOpen = new KeyboardEvent("keydown", { key: "/", bubbles: true, cancelable: true })
      act(() => {
        window.dispatchEvent(slashOpen)
      })
      expect(slashOpen.defaultPrevented).toBe(true)
      expect(document.activeElement).toBe(nestedInput)
    } finally {
      act(() => nestedRoot.unmount())
      details.remove()
    }
  })

  it("handles IME-safe Escape clear and draft clear button without losing focus", () => {
    renderSearchInput()

    const input = container.querySelector<HTMLInputElement>("input#campaigns-search-q")!
    act(() => {
      input.focus()
    })
    setInputValue(input, "bếp ấm")

    const draftClear = container.querySelector<HTMLButtonElement>("button[data-campaigns-search-clear]")!
    expect(draftClear).not.toBeNull()
    expect(draftClear.className).toContain("min-h-11")
    expect(draftClear.className).toContain("min-w-11")

    // IME isComposing Escape must NOT clear
    act(() => {
      const composingEsc = new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true })
      Object.defineProperty(composingEsc, "isComposing", { value: true })
      input.dispatchEvent(composingEsc)
    })
    expect(input.value).toBe("bếp ấm")

    // Safari keyCode === 229 Escape must NOT clear
    act(() => {
      const safariEsc = new KeyboardEvent("keydown", {
        key: "Escape",
        keyCode: 229,
        bubbles: true,
        cancelable: true,
      })
      input.dispatchEvent(safariEsc)
    })
    expect(input.value).toBe("bếp ấm")

    // Normal Escape clears draft query and preserves focus
    const normalEsc = new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true })
    act(() => {
      input.dispatchEvent(normalEsc)
    })
    expect(normalEsc.defaultPrevented).toBe(true)
    expect(input.value).toBe("")
    expect(document.activeElement).toBe(input)

    // Draft clear button clears query and preserves focus
    setInputValue(input, "den-long")
    act(() => {
      container.querySelector<HTMLButtonElement>("button[data-campaigns-search-clear]")!.click()
    })
    expect(input.value).toBe("")
    expect(document.activeElement).toBe(input)
  })

  it("triggers clear link on Escape when initialQuery is applied, ignores modifier clicks, and preserves post-Escape typing", () => {
    const clearHref = "/quan-ly/chien-dich?status=live&sort=raised_desc"
    renderSearchInput({
      initialQuery: "bep-am",
      clearQueryHref: clearHref,
      filterKey: "live\0all\0all\0raised_desc",
    })

    const input = container.querySelector<HTMLInputElement>("input#campaigns-search-q")!
    const clearLink = container.querySelector<HTMLAnchorElement>("a[data-campaigns-search-clear]")!
    const onClearClick = vi.fn((event: MouseEvent) => event.preventDefault())
    clearLink.addEventListener("click", onClearClick)

    // Modifier click (new tab) must NOT wipe the current tab input.
    act(() => {
      clearLink.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, metaKey: true, button: 0 }))
    })
    expect(input.value).toBe("bep-am")
    onClearClick.mockClear()

    // Plain click clears query and restores focus to input.
    act(() => {
      clearLink.focus()
      clearLink.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, button: 0 }))
    })
    expect(onClearClick).toHaveBeenCalledTimes(1)
    expect(input.value).toBe("")
    expect(document.activeElement).toBe(input)

    // Re-apply query to verify Escape flow and post-Escape typing survival.
    renderSearchInput({
      initialQuery: "thu-vien",
      clearQueryHref: clearHref,
      filterKey: "live\0all\0all\0raised_desc",
    })
    const escClearLink = container.querySelector<HTMLAnchorElement>("a[data-campaigns-search-clear]")!
    const onEscClearClick = vi.fn((event: MouseEvent) => event.preventDefault())
    escClearLink.addEventListener("click", onEscClearClick)

    act(() => {
      input.focus()
      input.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }))
    })
    expect(onEscClearClick).toHaveBeenCalledTimes(1)
    expect(escClearLink.getAttribute("href")).toBe(clearHref)
    expect(input.value).toBe("")
    expect(document.activeElement).toBe(input)

    // Typing immediately after Escape must survive the async clear navigation landing with initialQuery="".
    setInputValue(input, "hoc")
    expect(input.value).toBe("hoc")
    renderSearchInput({
      initialQuery: "",
      clearQueryHref: clearHref,
      filterKey: "live\0all\0all\0raised_desc",
    })
    expect(input.value).toBe("hoc")
  })

  it("preserves text typed into the SSR input before hydration", () => {
    const ssrHost = document.createElement("div")
    ssrHost.innerHTML = renderToStaticMarkup(
      createElement(OrganizerPortfolioSearchInput, {
        id: "campaigns-search-q",
        initialQuery: "",
        clearQueryHref: "/quan-ly/chien-dich",
        filterKey: "all\0all\0all\0newest",
        maxLength: 100,
      })
    )
    document.body.append(ssrHost)

    const ssrInput = ssrHost.querySelector<HTMLInputElement>("input#campaigns-search-q")!
    ssrInput.value = "học bổng"

    let hydratedRoot: Root | null = null
    try {
      act(() => {
        hydratedRoot = hydrateRoot(
          ssrHost,
          createElement(OrganizerPortfolioSearchInput, {
            id: "campaigns-search-q",
            initialQuery: "",
            clearQueryHref: "/quan-ly/chien-dich",
            filterKey: "all\0all\0all\0newest",
            maxLength: 100,
          })
        )
      })
      expect(ssrHost.querySelector<HTMLInputElement>("input#campaigns-search-q")!.value).toBe("học bổng")
    } finally {
      if (hydratedRoot) {
        act(() => hydratedRoot!.unmount())
      }
      ssrHost.remove()
    }
  })

  it("syncs displayed input value when initialQuery or filterKey changes", () => {
    renderSearchInput({ initialQuery: "bep", filterKey: "live\0all\0all\0newest" })
    const input = container.querySelector<HTMLInputElement>("input#campaigns-search-q")!
    expect(input.value).toBe("bep")

    // Dirty draft resets when switching filters even with the same initialQuery.
    setInputValue(input, "den")
    expect(input.value).toBe("den")
    renderSearchInput({ initialQuery: "bep", filterKey: "draft\0all\0all\0newest" })
    expect(input.value).toBe("bep")

    renderSearchInput({ initialQuery: "sach", filterKey: "draft\0all\0all\0newest" })
    expect(input.value).toBe("sach")

    renderSearchInput({ initialQuery: "", filterKey: "draft\0all\0all\0newest" })
    expect(input.value).toBe("")
  })

  it("stays client-safe, zero-PII, semantic-token-only, lookbehind-free, and em-dash-free", () => {
    const filePath = join(dirname(fileURLToPath(import.meta.url)), "OrganizerPortfolioSearchInput.tsx")
    const source = readFileSync(filePath, "utf8")
    expect(source).toMatch(/^"use client"/m)
    expect(source).not.toMatch(
      /from\s+["'](?:@\/server\/|@\/lib\/supabase|@\/lib\/campaigns|@\/lib\/my-campaigns-workbench|server-only|node:|next\/cache|zod|ai["']|@ai-sdk\/)/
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
