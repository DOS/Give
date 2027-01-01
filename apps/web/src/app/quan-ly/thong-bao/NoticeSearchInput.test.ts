// @vitest-environment happy-dom
import { readFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"
import { act, createElement } from "react"
import { createRoot, hydrateRoot, type Root } from "react-dom/client"
import { renderToString } from "react-dom/server"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import {
  NOTICE_MAX_QUERY_LENGTH,
  type NoticeTopicUnreadCounts,
  type NoticeWorkbenchFilters,
} from "@/lib/notices-workbench"

import { NoticeFilterBar } from "./NoticeFilterBar"

vi.mock("next/link", () => ({
  default: ({ href, children, ...props }: { href: string; children?: React.ReactNode }) =>
    createElement("a", { href, ...props }, children),
}))

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined
}

const NO_FILTERS: NoticeWorkbenchFilters = { status: "all", topic: "all", window: "all", q: "", page: 1 }
const TOPIC_UNREAD: NoticeTopicUnreadCounts = { all: 3, donations: 2, campaigns: 1, following: 0, other: 0 }

let container: HTMLDivElement
let root: Root | undefined

const bar = (filters: Partial<NoticeWorkbenchFilters> = {}) =>
  createElement(NoticeFilterBar, {
    filters: { ...NO_FILTERS, ...filters },
    scopeUnread: 3,
    topicUnread: TOPIC_UNREAD,
  })

function render(filters?: Partial<NoticeWorkbenchFilters>) {
  root ??= createRoot(container)
  act(() => root!.render(bar(filters)))
}

const field = () => container.querySelector<HTMLInputElement>("input#notices-search-q")!
const disclosure = () => container.querySelector<HTMLDetailsElement>("details[data-notice-filters-disclosure]")!
const clearControl = () => container.querySelector<HTMLElement>("[data-notices-search-clear]")

function press(key: string, target: EventTarget = document.body, init: KeyboardEventInit = {}, composing = false) {
  const event = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...init })
  if (composing) Object.defineProperty(event, "isComposing", { value: true })
  act(() => {
    target.dispatchEvent(event)
  })
  return event
}

function setFieldValue(input: HTMLInputElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!
  act(() => {
    setter.call(input, value)
    input.dispatchEvent(new Event("input", { bubbles: true }))
  })
}

beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  container = document.createElement("div")
  document.body.append(container)
})

afterEach(() => {
  act(() => root?.unmount())
  root = undefined
  document.body.replaceChildren()
  vi.restoreAllMocks()
})

describe("NoticeSearchInput (/quan-ly/thong-bao, Give v128B, DOS/Give#1689)", () => {
  it("opens the collapsed filter disclosure and focuses search on '/'", () => {
    render()
    expect(disclosure().open).toBe(false)
    let openWhenFocused: boolean | undefined
    field().addEventListener("focus", () => (openWhenFocused = disclosure().open))

    const event = press("/")
    expect(event.defaultPrevented).toBe(true)
    expect(openWhenFocused).toBe(true)
    expect(document.activeElement).toBe(field())
  })

  it("focuses search on '/' when the disclosure is already open", () => {
    render({ topic: "donations" })
    expect(disclosure().open).toBe(true)
    press("/")
    expect(disclosure().open).toBe(true)
    expect(document.activeElement).toBe(field())
  })

  it("ignores '/' inside the search field and other editable elements", () => {
    render()
    for (const markup of [
      "<input>",
      "<textarea></textarea>",
      "<select></select>",
      '<div contenteditable="true" tabindex="0"></div>',
      '<div contenteditable tabindex="0"></div>',
    ]) {
      const host = document.createElement("div")
      host.innerHTML = markup
      document.body.append(host)
      const target = host.firstElementChild as HTMLElement
      target.focus()
      expect(press("/", target).defaultPrevented, markup).toBe(false)
      expect(disclosure().open, markup).toBe(false)
      host.remove()
    }
    press("/")
    expect(press("/", field()).defaultPrevented).toBe(false)
  })

  it("allows '/' when focused inside contenteditable='false'", () => {
    render()
    const host = document.createElement("div")
    host.innerHTML = '<div contenteditable="false" tabindex="0"></div>'
    document.body.append(host)
    const target = host.firstElementChild as HTMLElement
    target.focus()
    expect(press("/", target).defaultPrevented).toBe(true)
    expect(disclosure().open).toBe(true)
    expect(document.activeElement).toBe(field())
    host.remove()
  })

  it("ignores '/' while a modal or dropdown is open", () => {
    render()
    for (const markup of [
      "<dialog open></dialog>",
      "<details data-dropdown open></details>",
      '<div role="dialog"></div>',
      '<div role="alertdialog"></div>',
      '<div aria-modal="true"></div>',
    ]) {
      const host = document.createElement("div")
      host.innerHTML = markup
      document.body.append(host)
      expect(press("/").defaultPrevented, markup).toBe(false)
      expect(disclosure().open, markup).toBe(false)
      host.remove()
    }
  })

  it("ignores '/' with modifiers, during IME composition, or when already handled", () => {
    render()
    for (const init of [{ metaKey: true }, { ctrlKey: true }, { altKey: true }, { keyCode: 229 }]) {
      expect(press("/", document.body, init).defaultPrevented, JSON.stringify(init)).toBe(false)
    }
    expect(press("/", document.body, {}, true).defaultPrevented).toBe(false)

    const preventFirst = (event: Event) => event.preventDefault()
    document.body.addEventListener("keydown", preventFirst)
    press("/")
    document.body.removeEventListener("keydown", preventFirst)

    expect(disclosure().open).toBe(false)
    expect(document.activeElement).not.toBe(field())
  })

  it("clears the field on Escape, hides the clear control, keeps focus, and leaves IME Escape alone", () => {
    render({ q: "bếp ấm" })
    const input = field()
    act(() => input.focus())
    expect(clearControl()?.tagName).toBe("A")

    expect(press("Escape", input, {}, true).defaultPrevented).toBe(false)
    expect(press("Escape", input, { keyCode: 229 }).defaultPrevented).toBe(false)
    expect(input.value).toBe("bếp ấm")
    expect(clearControl()).not.toBeNull()

    expect(press("Escape", input).defaultPrevented).toBe(true)
    expect(input.value).toBe("")
    expect(clearControl()).toBeNull()
    expect(document.activeElement).toBe(input)
    expect(new FormData(input.form!).get("q")).toBe("")

    // Nothing left to clear: Escape stays available to the browser.
    expect(press("Escape", input).defaultPrevented).toBe(false)
  })

  it("renders hydration-safe clear controls: Link for applied query, post-hydration button for drafts", () => {
    // Applied URL query renders a zero-JS Link preserving active status/topic/window filters
    container.innerHTML = renderToString(bar({ status: "unread", topic: "donations", window: "7d", q: "GV123" }))
    const clearLink = clearControl()
    expect(clearLink?.tagName).toBe("A")
    expect(clearLink?.getAttribute("href")).toBe("/quan-ly/thong-bao?status=unread&topic=donations&window=7d")
    expect(clearLink?.getAttribute("aria-label")).toBe("Xóa từ khóa tìm kiếm")

    // Empty URL query renders no dead SSR button and preserves pre-hydration text
    container.innerHTML = renderToString(bar({ status: "unread" }))
    expect(clearControl()).toBeNull()
    const input = field()
    expect(input.form?.getAttribute("method")).toBe("GET")
    expect(input.form?.getAttribute("action")).toBe("/quan-ly/thong-bao")
    expect(input.form?.querySelector('input[name="status"]')?.getAttribute("value")).toBe("unread")
    expect(input.name).toBe("q")
    expect(input.getAttribute("maxlength")).toBe(String(NOTICE_MAX_QUERY_LENGTH))
    expect(container.querySelector("kbd[data-notices-search-shortcut-hint]")?.textContent).toBe("/")
    expect(container.querySelector(`[id="${input.getAttribute("aria-describedby")}"]`)).not.toBeNull()

    input.value = "khảo sát"
    const onRecoverableError = vi.fn()
    act(() => {
      root = hydrateRoot(container, bar({ status: "unread" }), { onRecoverableError })
    })
    expect(onRecoverableError).not.toHaveBeenCalled()
    expect(field()).toBe(input)
    expect(input.value).toBe("khảo sát")

    const clearBtn = clearControl()
    expect(clearBtn?.tagName).toBe("BUTTON")
    expect(clearBtn?.getAttribute("type")).toBe("button")
    act(() => clearBtn!.click())
    expect(input.value).toBe("")
    expect(clearControl()).toBeNull()
    expect(document.activeElement).toBe(input)
  })

  it("shows draft clear button when typing after hydration and clears on click", () => {
    render()
    expect(clearControl()).toBeNull()
    const input = field()
    setFieldValue(input, "GV999")
    const clearBtn = clearControl()
    expect(clearBtn?.tagName).toBe("BUTTON")
    act(() => clearBtn!.click())
    expect(input.value).toBe("")
    expect(clearControl()).toBeNull()
    expect(document.activeElement).toBe(input)
  })

  it("syncs cleanly when URL query changes and stops listening after unmount", () => {
    render({ q: "GV111" })
    press("Escape", field())
    render({ q: "GV222" })
    expect(field().value).toBe("GV222")
    expect(clearControl()?.tagName).toBe("A")

    act(() => root!.unmount())
    root = undefined
    expect(press("/").defaultPrevented).toBe(false)
  })

  it("never stores or logs the query and passes static hygiene invariants", () => {
    const setItem = vi.spyOn(Storage.prototype, "setItem")
    const fetchSpy = vi.spyOn(globalThis, "fetch")
    const cookieBefore = document.cookie
    render({ q: "GV123" })
    press("/")
    press("Escape", field())
    expect(setItem).not.toHaveBeenCalled()
    expect(fetchSpy).not.toHaveBeenCalled()
    expect(document.cookie).toBe(cookieBefore)

    const sourcePath = join(dirname(fileURLToPath(import.meta.url)), "NoticeSearchInput.tsx")
    const source = readFileSync(sourcePath, "utf8")
    expect(source).not.toContain("\u2014")
    expect(source).not.toMatch(/\(\?<[=!]/)
    expect(source).not.toMatch(/\b(localStorage|sessionStorage|document\.cookie)\b/)
  })
})
