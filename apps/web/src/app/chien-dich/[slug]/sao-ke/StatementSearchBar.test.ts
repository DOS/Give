// @vitest-environment happy-dom
import { readFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

import { act, createElement, type ComponentProps } from "react"
import { createRoot, hydrateRoot, type Root } from "react-dom/client"
import { renderToStaticMarkup } from "react-dom/server"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { buildStatementSearchHref, buildStatementTimeRangeChips, StatementSearchBar } from "./StatementSearchBar"

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined
}

const RAW_TAILWIND_PALETTE_REGEX =
  /\b(?:bg|text|border(?:-[trblxyse])?|ring|outline|divide|fill|stroke|from|via|to|decoration|accent|caret|shadow|placeholder)-(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose|white|black)(?:-\d{2,3})?\b/

const SLUG = "xay-truong-ban-may"
const MILESTONE_ID = "11111111-1111-4111-8111-111111111111"
const TODAY_GMT7 = "2026-12-31"

let container: HTMLDivElement
let root: Root

function renderSearchBar(props: Partial<ComponentProps<typeof StatementSearchBar>> = {}) {
  act(() => {
    root.render(
      createElement(StatementSearchBar, {
        slug: SLUG,
        filter: "all",
        milestone: null,
        category: null,
        from: null,
        to: null,
        initialQuery: "",
        maxLength: 80,
        todayGmt7: TODAY_GMT7,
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

describe("StatementSearchBar (/chien-dich/[slug]/sao-ke, Give v125C, DOS/Give#1659)", () => {
  it("preserves zero-JS input parity, hides native cancel only when hydrated or non-empty, and omits dead SSR clear button", () => {
    const emptyHtml = renderToStaticMarkup(
      createElement(StatementSearchBar, {
        slug: SLUG,
        filter: "all",
        milestone: null,
        category: null,
        from: null,
        to: null,
        initialQuery: "",
        maxLength: 80,
        todayGmt7: TODAY_GMT7,
      })
    )
    const emptyDoc = new DOMParser().parseFromString(emptyHtml, "text/html")
    // Must NOT nest a <search> landmark inside the parent <form role="search">.
    expect(emptyDoc.querySelector("search")).toBeNull()
    const emptyInput = emptyDoc.querySelector("input#statement-q[name='q']")
    expect(emptyInput?.getAttribute("type")).toBe("search")
    expect(emptyInput?.getAttribute("maxlength")).toBe("80")
    expect(emptyInput?.getAttribute("enterkeyhint")).toBe("search")
    expect(emptyInput?.getAttribute("placeholder")).toBe("Tìm mã ủng hộ GV… hoặc tên của bạn")
    expect(emptyInput?.className).not.toContain("[&::-webkit-search-cancel-button]:hidden")
    expect(emptyDoc.querySelector("[data-statement-search-clear]")).toBeNull()
    const hint = emptyDoc.querySelector("kbd[data-statement-search-shortcut-hint]")
    expect(hint?.textContent).toBe("/")
    expect(hint?.className).toContain("bg-raised")
    expect(emptyDoc.querySelector('label[for="statement-q"]')?.textContent).toContain("Tìm khoản ủng hộ của tôi")
    expect(emptyDoc.querySelector('button[type="submit"].btn-primary')?.textContent?.trim()).toBe("Tìm kiếm")

    const activeHtml = renderToStaticMarkup(
      createElement(StatementSearchBar, {
        slug: SLUG,
        filter: "out",
        milestone: MILESTONE_ID,
        category: "goods",
        from: "2026-12-25",
        to: "2026-12-31",
        initialQuery: "GVA7K3M9P",
        maxLength: 80,
        todayGmt7: TODAY_GMT7,
      })
    )
    const activeDoc = new DOMParser().parseFromString(activeHtml, "text/html")
    const activeInput = activeDoc.querySelector("input#statement-q[name='q']")
    expect(activeInput?.getAttribute("value")).toBe("GVA7K3M9P")
    expect(activeInput?.className).toContain("[&::-webkit-search-cancel-button]:hidden")
    const clearLink = activeDoc.querySelector("a[data-statement-search-clear]")
    expect(clearLink?.getAttribute("href")).toBe(
      `/chien-dich/${SLUG}/sao-ke?filter=out&milestone=${MILESTONE_ID}&category=goods&from=2026-12-25&to=2026-12-31`
    )
    expect(clearLink?.className).toContain("min-h-11")
    expect(clearLink?.className).toContain("min-w-11")
  })

  it("computes deterministic GMT+7 time-range chips across year boundaries, leap years, and invalid dates", () => {
    expect(buildStatementTimeRangeChips("2026-12-31")).toEqual([
      {
        key: "7d",
        label: "7 ngày",
        from: "2026-12-25",
        to: "2026-12-31",
        ariaLabel: "7 ngày gần nhất (từ 25/12/2026 đến 31/12/2026, GMT+7)",
      },
      {
        key: "30d",
        label: "30 ngày",
        from: "2026-12-02",
        to: "2026-12-31",
        ariaLabel: "30 ngày gần nhất (từ 02/12/2026 đến 31/12/2026, GMT+7)",
      },
      {
        key: "ytd",
        label: "Năm nay",
        from: "2026-01-01",
        to: "2026-12-31",
        ariaLabel: "Năm nay (từ 01/01/2026 đến 31/12/2026, GMT+7)",
      },
    ])

    // New Year's Day rollover in GMT+7
    expect(buildStatementTimeRangeChips("2027-01-01").map((c) => [c.key, c.from, c.to])).toEqual([
      ["7d", "2026-12-26", "2027-01-01"],
      ["30d", "2026-12-03", "2027-01-01"],
      ["ytd", "2027-01-01", "2027-01-01"],
    ])

    // Leap year (2028) vs non-leap year (2027) across Feb/Mar
    expect(buildStatementTimeRangeChips("2028-03-01")[0]).toMatchObject({ from: "2028-02-24", to: "2028-03-01" })
    expect(buildStatementTimeRangeChips("2027-03-01")[0]).toMatchObject({ from: "2027-02-23", to: "2027-03-01" })

    // Invalid calendar dates fail safely to empty chip list
    expect(buildStatementTimeRangeChips("2026-02-30")).toEqual([])
    expect(buildStatementTimeRangeChips("not-a-date")).toEqual([])
  })

  it("renders GMT+7 chips preserving filter/category/milestone/q in canonical order and toggles active chip off", () => {
    expect(
      buildStatementSearchHref(SLUG, {
        filter: "out",
        milestone: MILESTONE_ID,
        category: "goods",
        from: "2026-12-25",
        to: "2026-12-31",
        q: "Minh Anh",
      })
    ).toBe(
      `/chien-dich/${SLUG}/sao-ke?filter=out&milestone=${MILESTONE_ID}&category=goods&from=2026-12-25&to=2026-12-31&q=Minh+Anh`
    )
    expect(
      buildStatementSearchHref(SLUG, {
        filter: "all",
        milestone: null,
        category: null,
        from: null,
        to: null,
        q: null,
      })
    ).toBe(`/chien-dich/${SLUG}/sao-ke`)

    renderSearchBar({
      filter: "out",
      milestone: MILESTONE_ID,
      category: "goods",
      from: "2026-12-25",
      to: "2026-12-31",
      initialQuery: "Minh Anh",
      todayGmt7: "2026-12-31",
    })

    const nav = container.querySelector('nav[data-statement-time-chips][aria-label="Khoảng thời gian nhanh (GMT+7)"]')!
    expect(nav).not.toBeNull()
    const chipList = nav.querySelector("ul")!
    expect(chipList.className).toContain("gap-y-4")
    expect(chipList.className).toContain("py-2")

    const items = Array.from(nav.querySelectorAll<HTMLLIElement>("li[data-statement-time-chip]"))
    expect(items.map((el) => el.getAttribute("data-statement-time-chip"))).toEqual(["7d", "30d", "ytd"])

    // Active `7 ngày` chip toggles off `from`/`to` while keeping filter/milestone/category/q
    const chip7d = items[0]!.querySelector<HTMLAnchorElement>("a")!
    expect(chip7d.textContent).toBe("7 ngày")
    expect(chip7d.getAttribute("aria-current")).toBe("page")
    expect(chip7d.getAttribute("aria-label")).toContain("7 ngày")
    expect(chip7d.getAttribute("aria-label")).toContain("GMT+7")
    expect(chip7d.getAttribute("href")).toBe(
      `/chien-dich/${SLUG}/sao-ke?filter=out&milestone=${MILESTONE_ID}&category=goods&q=Minh+Anh`
    )
    expect(chip7d.className).toContain("bg-primary-soft")
    expect(chip7d.className).toContain("text-primary")

    // Inactive `30 ngày` chip applies GMT+7 bounds while keeping filter/milestone/category/q
    const chip30d = items[1]!.querySelector<HTMLAnchorElement>("a")!
    expect(chip30d.textContent).toBe("30 ngày")
    expect(chip30d.getAttribute("aria-current")).toBeNull()
    expect(chip30d.getAttribute("href")).toBe(
      `/chien-dich/${SLUG}/sao-ke?filter=out&milestone=${MILESTONE_ID}&category=goods&from=2026-12-02&to=2026-12-31&q=Minh+Anh`
    )
    expect(chip30d.className).toContain("hit-area")

    // Inactive `Năm nay` chip applies YTD GMT+7 bounds
    const chipYtd = items[2]!.querySelector<HTMLAnchorElement>("a")!
    expect(chipYtd.textContent).toBe("Năm nay")
    expect(chipYtd.getAttribute("aria-current")).toBeNull()
    expect(chipYtd.getAttribute("href")).toBe(
      `/chien-dich/${SLUG}/sao-ke?filter=out&milestone=${MILESTONE_ID}&category=goods&from=2026-01-01&to=2026-12-31&q=Minh+Anh`
    )
  })

  it("deduplicates active time-range chip highlighting on Jan 7 and Jan 30 GMT+7 when ytd equals 7d or 30d", () => {
    // On Jan 7, 7d and ytd share 2027-01-01..2027-01-07 -> highlight ONLY 7d
    renderSearchBar({
      todayGmt7: "2027-01-07",
      from: "2027-01-01",
      to: "2027-01-07",
    })
    const jan7Current = Array.from(
      container.querySelectorAll("li[data-statement-time-chip] a[aria-current='page']")
    ).map((el) => el.closest("li")?.getAttribute("data-statement-time-chip"))
    expect(jan7Current).toEqual(["7d"])

    // On Jan 30, 30d and ytd share 2027-01-01..2027-01-30 -> highlight ONLY 30d
    renderSearchBar({
      todayGmt7: "2027-01-30",
      from: "2027-01-01",
      to: "2027-01-30",
    })
    const jan30Current = Array.from(
      container.querySelectorAll("li[data-statement-time-chip] a[aria-current='page']")
    ).map((el) => el.closest("li")?.getAttribute("data-statement-time-chip"))
    expect(jan30Current).toEqual(["30d"])
  })

  it("supports global '/' focus shortcut while ignoring modals, dropdowns, editable elements, modifiers, and IME", () => {
    renderSearchBar()

    const input = container.querySelector<HTMLInputElement>("input#statement-q")!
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
      expect(container.querySelector("[data-statement-search-shortcut-hint]")).toBeNull()
    } finally {
      unrelatedInput.remove()
      editableDiv.remove()
      openDialog.remove()
    }
  })

  it("handles IME-safe Escape clear and draft clear button without losing focus", () => {
    renderSearchBar()

    const input = container.querySelector<HTMLInputElement>("input#statement-q")!
    act(() => {
      input.focus()
    })
    setInputValue(input, "nguyễn văn a")

    const draftClear = container.querySelector<HTMLButtonElement>("button[data-statement-search-clear]")!
    expect(draftClear).not.toBeNull()
    expect(draftClear.className).toContain("min-h-11")
    expect(draftClear.className).toContain("min-w-11")

    // IME isComposing Escape must NOT clear
    act(() => {
      const composingEsc = new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true })
      Object.defineProperty(composingEsc, "isComposing", { value: true })
      input.dispatchEvent(composingEsc)
    })
    expect(input.value).toBe("nguyễn văn a")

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
    expect(input.value).toBe("nguyễn văn a")

    // Normal Escape clears draft query and preserves focus
    const normalEsc = new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true })
    act(() => {
      input.dispatchEvent(normalEsc)
    })
    expect(normalEsc.defaultPrevented).toBe(true)
    expect(input.value).toBe("")
    expect(document.activeElement).toBe(input)

    // Draft clear button clears query and preserves focus
    setInputValue(input, "GV123456")
    act(() => {
      container.querySelector<HTMLButtonElement>("button[data-statement-search-clear]")!.click()
    })
    expect(input.value).toBe("")
    expect(document.activeElement).toBe(input)
  })

  it("triggers the clear link on Escape when initialQuery is applied, ignores modifier clicks, and preserves post-Escape typing", () => {
    renderSearchBar({
      filter: "out",
      category: "goods",
      from: "2026-12-25",
      to: "2026-12-31",
      initialQuery: "GV123456",
    })

    const input = container.querySelector<HTMLInputElement>("input#statement-q")!
    const clearLink = container.querySelector<HTMLAnchorElement>("a[data-statement-search-clear]")!
    const onClearClick = vi.fn((event: MouseEvent) => event.preventDefault())
    clearLink.addEventListener("click", onClearClick)

    // Modifier click (new tab) must NOT wipe the current tab input.
    act(() => {
      clearLink.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, metaKey: true, button: 0 }))
    })
    expect(input.value).toBe("GV123456")
    onClearClick.mockClear()

    // Plain click (or keyboard Enter on the clear link) clears query and restores focus to input.
    act(() => {
      clearLink.focus()
      clearLink.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, button: 0 }))
    })
    expect(onClearClick).toHaveBeenCalledTimes(1)
    expect(input.value).toBe("")
    expect(document.activeElement).toBe(input)
    onClearClick.mockClear()

    // Restore applied query so we can verify Escape flow and post-Escape typing survival.
    renderSearchBar({
      filter: "out",
      category: "goods",
      from: "2026-12-25",
      to: "2026-12-31",
      initialQuery: "GV999999",
    })
    const escClearLink = container.querySelector<HTMLAnchorElement>("a[data-statement-search-clear]")!
    const onEscClearClick = vi.fn((event: MouseEvent) => event.preventDefault())
    escClearLink.addEventListener("click", onEscClearClick)

    // Non-composing Escape clears input and activates clear link to keep URL in sync.
    act(() => {
      input.focus()
      input.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }))
    })
    expect(onEscClearClick).toHaveBeenCalledTimes(1)
    expect(escClearLink.getAttribute("href")).toBe(
      `/chien-dich/${SLUG}/sao-ke?filter=out&category=goods&from=2026-12-25&to=2026-12-31`
    )
    expect(input.value).toBe("")
    expect(document.activeElement).toBe(input)

    // Typing immediately after Escape must survive the async clear navigation landing with initialQuery="".
    setInputValue(input, "minh")
    expect(input.value).toBe("minh")
    renderSearchBar({
      filter: "out",
      category: "goods",
      from: "2026-12-25",
      to: "2026-12-31",
      initialQuery: "",
    })
    expect(input.value).toBe("minh")
  })

  it("preserves text typed into the SSR input before hydration", () => {
    const ssrHost = document.createElement("div")
    ssrHost.innerHTML = renderToStaticMarkup(
      createElement(StatementSearchBar, {
        slug: SLUG,
        filter: "all",
        milestone: null,
        category: null,
        from: null,
        to: null,
        initialQuery: "",
        maxLength: 80,
        todayGmt7: TODAY_GMT7,
      })
    )
    document.body.append(ssrHost)

    const ssrInput = ssrHost.querySelector<HTMLInputElement>("input#statement-q")!
    ssrInput.value = "học bổng"

    let hydratedRoot: Root | null = null
    try {
      act(() => {
        hydratedRoot = hydrateRoot(
          ssrHost,
          createElement(StatementSearchBar, {
            slug: SLUG,
            filter: "all",
            milestone: null,
            category: null,
            from: null,
            to: null,
            initialQuery: "",
            maxLength: 80,
            todayGmt7: TODAY_GMT7,
          })
        )
      })
      expect(ssrHost.querySelector<HTMLInputElement>("input#statement-q")!.value).toBe("học bổng")
    } finally {
      if (hydratedRoot) {
        act(() => hydratedRoot!.unmount())
      }
      ssrHost.remove()
    }
  })

  it("syncs displayed input value when initialQuery or active filters change", () => {
    renderSearchBar({ initialQuery: "minh", from: "2026-12-25", to: "2026-12-31" })
    const input = container.querySelector<HTMLInputElement>("input#statement-q")!
    expect(input.value).toBe("minh")

    // Dirty draft resets when navigating to new date range filters even with the same initialQuery.
    setInputValue(input, "an")
    expect(input.value).toBe("an")
    renderSearchBar({ initialQuery: "minh", from: "2026-12-02", to: "2026-12-31" })
    expect(input.value).toBe("minh")

    renderSearchBar({ initialQuery: "an", from: "2026-12-02", to: "2026-12-31" })
    expect(input.value).toBe("an")

    renderSearchBar({ initialQuery: "", from: "2026-12-02", to: "2026-12-31" })
    expect(input.value).toBe("")
  })

  it("stays client-safe, zero-PII, semantic-token-only, lookbehind-free, and em-dash-free", () => {
    const filePath = join(dirname(fileURLToPath(import.meta.url)), "StatementSearchBar.tsx")
    const source = readFileSync(filePath, "utf8")
    expect(source).toMatch(/^"use client"/m)
    expect(source).not.toMatch(
      /from\s+["'](?:@\/server\/|@\/lib\/supabase|@\/lib\/campaigns|@\/lib\/statement|@\/lib\/demo-campaign|server-only|node:|next\/cache|zod|ai["']|@ai-sdk\/)/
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
