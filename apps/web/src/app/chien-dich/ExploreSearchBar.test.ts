// @vitest-environment happy-dom
import { readFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

import { act, createElement, type ComponentProps } from "react"
import { createRoot, hydrateRoot, type Root } from "react-dom/client"
import { renderToStaticMarkup } from "react-dom/server"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { buildExploreTopicChipHref, EXPLORE_SEARCH_TOPIC_CHIPS, ExploreSearchBar } from "./ExploreSearchBar"

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined
}

const RAW_TAILWIND_PALETTE_REGEX =
  /\b(?:bg|text|border(?:-[trblxyse])?|ring|outline|divide|fill|stroke|from|via|to|decoration|accent|caret|shadow|placeholder)-(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose|white|black)(?:-\d{2,3})?\b/

const FULL_HIDDEN_INPUTS = [
  { name: "type", value: "give" },
  { name: "category", value: "y-te" },
  { name: "status", value: "ended" },
  { name: "sort", value: "ending" },
  { name: "match", value: "1" },
  { name: "realtime", value: "1" },
] as const

const FULL_CLEAR_HREF = "/chien-dich?type=give&category=y-te&status=ended&sort=ending&match=1&realtime=1"

let container: HTMLDivElement
let root: Root

function renderSearchBar(props: Partial<ComponentProps<typeof ExploreSearchBar>> = {}) {
  act(() => {
    root.render(
      createElement(ExploreSearchBar, {
        initialQuery: "",
        hiddenInputs: [],
        clearHref: "/chien-dich",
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
  act(() => root.unmount())
  container.remove()
  vi.restoreAllMocks()
})

describe("ExploreSearchBar (/chien-dich, Give v124B, DOS/Give#1648)", () => {
  it("preserves zero-JS GET /chien-dich form parity, data attributes, and hidden inputs", () => {
    const html = renderToStaticMarkup(
      createElement(ExploreSearchBar, {
        initialQuery: "trường học",
        hiddenInputs: FULL_HIDDEN_INPUTS,
        clearHref: FULL_CLEAR_HREF,
      })
    )

    const doc = new DOMParser().parseFromString(html, "text/html")
    const landmark = doc.querySelector("search[data-explore-search]")
    expect(landmark).not.toBeNull()
    expect(landmark?.getAttribute("aria-label")).toBe("Tìm kiếm chiến dịch")

    const form = landmark?.querySelector("form")
    expect(form?.getAttribute("action")).toBe("/chien-dich")
    expect(form?.getAttribute("method")).toBe("get")

    const hiddenPairs = Array.from(form?.querySelectorAll('input[type="hidden"]') ?? []).map((el) => [
      el.getAttribute("name"),
      el.getAttribute("value"),
    ])
    expect(hiddenPairs).toEqual([
      ["type", "give"],
      ["category", "y-te"],
      ["status", "ended"],
      ["sort", "ending"],
      ["match", "1"],
      ["realtime", "1"],
    ])

    const input = form?.querySelector("input#explore-search-q")
    expect(input?.getAttribute("name")).toBe("q")
    expect(input?.getAttribute("type")).toBe("search")
    expect(input?.getAttribute("value")).toBe("trường học")
    expect(input?.getAttribute("minlength")).toBe("2")
    expect(input?.getAttribute("maxlength")).toBe("80")
    expect(input?.className).toContain("min-h-11")
    // Non-empty initialQuery hides native cancel button in SSR so only the clear Link shows (no double-X).
    expect(input?.className).toContain("[&::-webkit-search-cancel-button]:hidden")

    const clearLink = form?.querySelector("a[data-explore-search-clear]")
    expect(clearLink?.getAttribute("href")).toBe(FULL_CLEAR_HREF)
    expect(clearLink?.className).toContain("min-h-11")
    expect(clearLink?.className).toContain("min-w-11")

    expect(form?.querySelector('button[type="submit"]')?.textContent?.trim()).toBe("Tìm")
  })

  it("omits dead JS clear button in SSR when query is empty and shows shortcut hint", () => {
    const html = renderToStaticMarkup(
      createElement(ExploreSearchBar, {
        initialQuery: "",
        hiddenInputs: [],
        clearHref: "/chien-dich",
      })
    )

    const doc = new DOMParser().parseFromString(html, "text/html")
    expect(doc.querySelector("[data-explore-search-clear]")).toBeNull()
    expect(doc.querySelector("kbd[data-explore-search-shortcut-hint]")?.textContent).toBe("/")
    // Empty initialQuery in SSR/no-JS keeps native search cancel button visible.
    expect(doc.querySelector("input#explore-search-q")?.className).not.toContain(
      "[&::-webkit-search-cancel-button]:hidden"
    )
  })

  it("renders all 6 curated Vietnamese topic chips preserving active filters and toggling active chip off", () => {
    expect(EXPLORE_SEARCH_TOPIC_CHIPS.map((c) => c.query)).toEqual([
      "học bổng",
      "nước sạch",
      "y tế",
      "vùng cao",
      "sách",
      "mái ấm",
    ])

    expect(buildExploreTopicChipHref([], "học bổng")).toBe("/chien-dich?q=h%E1%BB%8Dc+b%E1%BB%95ng")
    expect(buildExploreTopicChipHref(FULL_HIDDEN_INPUTS, "nước sạch")).toBe(
      "/chien-dich?type=give&category=y-te&q=n%C6%B0%E1%BB%9Bc+s%E1%BA%A1ch&status=ended&sort=ending&match=1&realtime=1"
    )
    expect(
      buildExploreTopicChipHref(
        [
          { name: "realtime", value: "1" },
          { name: "sort", value: "ending" },
          { name: "page", value: "3" },
          { name: "type", value: "give" },
        ],
        "sách"
      )
    ).toBe("/chien-dich?type=give&q=s%C3%A1ch&sort=ending&realtime=1")

    renderSearchBar({
      initialQuery: "Hoc Bong",
      hiddenInputs: FULL_HIDDEN_INPUTS,
      clearHref: FULL_CLEAR_HREF,
    })

    const nav = container.querySelector('nav[data-explore-topic-chips][aria-label="Gợi ý chủ đề tìm kiếm"]')!
    expect(nav).not.toBeNull()

    const chipItems = Array.from(nav.querySelectorAll<HTMLLIElement>("li[data-explore-topic-chip]"))
    expect(chipItems).toHaveLength(6)

    // Accent-insensitive active match toggles off to clearHref while keeping all filters.
    const scholarshipItem = chipItems[0]!
    const scholarship = scholarshipItem.querySelector<HTMLAnchorElement>("a")!
    expect(scholarshipItem.getAttribute("data-explore-topic-chip")).toBe("học bổng")
    expect(scholarship.getAttribute("aria-current")).toBe("page")
    expect(scholarship.getAttribute("href")).toBe(FULL_CLEAR_HREF)
    expect(scholarship.className).toContain("bg-primary-soft")
    expect(scholarship.className).toContain("text-primary")

    // Inactive chips preserve all active filters and set q to the topic.
    const cleanWaterItem = chipItems[1]!
    const cleanWater = cleanWaterItem.querySelector<HTMLAnchorElement>("a")!
    expect(cleanWaterItem.getAttribute("data-explore-topic-chip")).toBe("nước sạch")
    expect(cleanWater.getAttribute("aria-current")).toBeNull()
    expect(cleanWater.getAttribute("href")).toBe(
      "/chien-dich?type=give&category=y-te&q=n%C6%B0%E1%BB%9Bc+s%E1%BA%A1ch&status=ended&sort=ending&match=1&realtime=1"
    )
    expect(cleanWater.className).toContain("hit-area")
  })

  it("supports global '/' focus shortcut while ignoring modals, editable elements, modifiers, and IME", () => {
    renderSearchBar()

    const input = container.querySelector<HTMLInputElement>("input#explore-search-q")!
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

      // Ignored while role="dialog" or aria-modal="true" is open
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

      // Ignored inside input and contenteditable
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
      expect(container.querySelector("[data-explore-search-shortcut-hint]")).toBeNull()
    } finally {
      unrelatedInput.remove()
      editableDiv.remove()
      openDialog.remove()
    }
  })

  it("handles IME-safe Escape clear and draft clear button without losing focus", () => {
    renderSearchBar()

    const input = container.querySelector<HTMLInputElement>("input#explore-search-q")!
    act(() => {
      input.focus()
    })
    setInputValue(input, "nước sạch")

    const draftClear = container.querySelector<HTMLButtonElement>("button[data-explore-search-clear]")!
    expect(draftClear).not.toBeNull()
    expect(draftClear.className).toContain("min-h-11")
    expect(draftClear.className).toContain("min-w-11")

    // IME isComposing Escape must NOT clear
    act(() => {
      const composingEsc = new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true })
      Object.defineProperty(composingEsc, "isComposing", { value: true })
      input.dispatchEvent(composingEsc)
    })
    expect(input.value).toBe("nước sạch")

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
    expect(input.value).toBe("nước sạch")

    // Normal Escape clears query and preserves focus
    const normalEsc = new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true })
    act(() => {
      input.dispatchEvent(normalEsc)
    })
    expect(normalEsc.defaultPrevented).toBe(true)
    expect(input.value).toBe("")
    expect(document.activeElement).toBe(input)

    // Draft clear button clears query and keeps focus
    setInputValue(input, "mái ấm")
    act(() => {
      container.querySelector<HTMLButtonElement>("button[data-explore-search-clear]")!.click()
    })
    expect(input.value).toBe("")
    expect(document.activeElement).toBe(input)
  })

  it("triggers the clear link on Escape when initialQuery is applied and ignores modifier clicks", () => {
    renderSearchBar({
      initialQuery: "sách",
      hiddenInputs: FULL_HIDDEN_INPUTS,
      clearHref: FULL_CLEAR_HREF,
    })

    const input = container.querySelector<HTMLInputElement>("input#explore-search-q")!
    const clearLink = container.querySelector<HTMLAnchorElement>("a[data-explore-search-clear]")!
    const onClearClick = vi.fn((event: MouseEvent) => event.preventDefault())
    clearLink.addEventListener("click", onClearClick)

    // Modifier click (new tab) must NOT wipe the current tab input.
    act(() => {
      clearLink.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, metaKey: true, button: 0 }))
    })
    expect(input.value).toBe("sách")
    onClearClick.mockClear()

    // Non-composing Escape with applied initialQuery clears input and activates clear link to keep URL in sync.
    act(() => {
      input.focus()
      input.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }))
    })
    expect(onClearClick).toHaveBeenCalledTimes(1)
    expect(clearLink.getAttribute("href")).toBe(FULL_CLEAR_HREF)
    expect(input.value).toBe("")
    expect(document.activeElement).toBe(input)

    // Typing immediately after Escape must survive the async clear navigation landing with initialQuery="".
    setInputValue(input, "y tế")
    expect(input.value).toBe("y tế")
    renderSearchBar({
      initialQuery: "",
      hiddenInputs: FULL_HIDDEN_INPUTS,
      clearHref: FULL_CLEAR_HREF,
    })
    expect(input.value).toBe("y tế")
  })

  it("preserves text typed into the SSR input before hydration", () => {
    const ssrHost = document.createElement("div")
    ssrHost.innerHTML = renderToStaticMarkup(
      createElement(ExploreSearchBar, {
        initialQuery: "",
        hiddenInputs: [],
        clearHref: "/chien-dich",
      })
    )
    document.body.append(ssrHost)

    const ssrInput = ssrHost.querySelector<HTMLInputElement>("input#explore-search-q")!
    ssrInput.value = "nước sạch"

    let hydratedRoot: Root | null = null
    try {
      act(() => {
        hydratedRoot = hydrateRoot(
          ssrHost,
          createElement(ExploreSearchBar, {
            initialQuery: "",
            hiddenInputs: [],
            clearHref: "/chien-dich",
          })
        )
      })
      expect(ssrHost.querySelector<HTMLInputElement>("input#explore-search-q")!.value).toBe("nước sạch")
    } finally {
      if (hydratedRoot) {
        act(() => hydratedRoot!.unmount())
      }
      ssrHost.remove()
    }
  })

  it("syncs displayed input value when initialQuery prop changes", () => {
    renderSearchBar({ initialQuery: "sách", clearHref: "/chien-dich" })
    const input = container.querySelector<HTMLInputElement>("input#explore-search-q")!
    expect(input.value).toBe("sách")

    renderSearchBar({ initialQuery: "y tế", clearHref: "/chien-dich" })
    expect(input.value).toBe("y tế")

    renderSearchBar({ initialQuery: "", clearHref: "/chien-dich" })
    expect(input.value).toBe("")
  })

  it("stays client-safe, zero-PII, semantic-token-only, lookbehind-free, and em-dash-free", () => {
    const filePath = join(dirname(fileURLToPath(import.meta.url)), "ExploreSearchBar.tsx")
    const source = readFileSync(filePath, "utf8")
    expect(source).toMatch(/^"use client"/m)
    expect(source).not.toMatch(
      /from\s+["'](?:@\/server\/|@\/lib\/supabase|@\/lib\/campaigns|@\/lib\/demo-campaign|server-only|node:|next\/cache|ai["']|@ai-sdk\/)/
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
