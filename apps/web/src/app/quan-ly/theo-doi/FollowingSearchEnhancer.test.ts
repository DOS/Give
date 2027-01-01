// @vitest-environment happy-dom
import { act, createElement } from "react"
import { createRoot, hydrateRoot, type Root } from "react-dom/client"
import { renderToString } from "react-dom/server"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import {
  FOLLOWING_MAX_QUERY_LENGTH,
  type FollowingWorkbenchFilters,
  type FollowingWorkbenchStatusCounts,
} from "@/lib/following-workbench"

import { FollowingFilterBar } from "./FollowingFilterBar"

vi.mock("next/link", () => ({
  default: ({ href, children, ...props }: { href: string; children?: React.ReactNode }) =>
    createElement("a", { href, ...props }, children),
}))

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined
}

const NO_FILTERS: FollowingWorkbenchFilters = { status: "all", type: "all", supported: "all", sort: "recent", q: "" }
const COUNTS: FollowingWorkbenchStatusCounts = { all: 1, live: 1, closing_soon: 0, prelaunch: 0, ended: 0 }

let container: HTMLDivElement
let root: Root | undefined

const bar = (filters: Partial<FollowingWorkbenchFilters> = {}) =>
  createElement(FollowingFilterBar, {
    filters: { ...NO_FILTERS, ...filters },
    statusCounts: COUNTS,
    hasCampaigns: true,
  })

function render(filters?: Partial<FollowingWorkbenchFilters>) {
  root ??= createRoot(container)
  act(() => root!.render(bar(filters)))
}

const field = () => container.querySelector<HTMLInputElement>("input#following-search-q")!
const disclosure = () => container.querySelector<HTMLDetailsElement>("details[data-following-filters-disclosure]")!

function press(key: string, target: EventTarget = document.body, init: KeyboardEventInit = {}, composing = false) {
  const event = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...init })
  if (composing) Object.defineProperty(event, "isComposing", { value: true })
  act(() => {
    target.dispatchEvent(event)
  })
  return event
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

describe("FollowingSearchEnhancer (/quan-ly/theo-doi, Give v127D, DOS/Give#1679)", () => {
  it("opens the collapsed filter disclosure and focuses search on '/'", () => {
    render()
    expect(disclosure().open).toBe(false)
    // Browsers refuse to focus a field inside a closed <details>; happy-dom does not.
    let openWhenFocused: boolean | undefined
    field().addEventListener("focus", () => (openWhenFocused = disclosure().open))

    const event = press("/")
    expect(event.defaultPrevented).toBe(true)
    expect(openWhenFocused).toBe(true)
    expect(document.activeElement).toBe(field())
  })

  it("focuses search on '/' when the disclosure is already open", () => {
    render({ type: "give" })
    expect(disclosure().open).toBe(true)
    press("/")
    expect(disclosure().open).toBe(true)
    expect(document.activeElement).toBe(field())
  })

  it("types '/' normally inside the search field and other editable elements", () => {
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

  it("clears the field on Escape, keeps focus, and leaves IME Escape alone", () => {
    render({ q: "bếp ấm" })
    const input = field()
    act(() => input.focus())

    expect(press("Escape", input, {}, true).defaultPrevented).toBe(false)
    expect(press("Escape", input, { keyCode: 229 }).defaultPrevented).toBe(false)
    expect(input.value).toBe("bếp ấm")

    expect(press("Escape", input).defaultPrevented).toBe(true)
    expect(input.value).toBe("")
    expect(document.activeElement).toBe(input)
    expect(new FormData(input.form!).get("q")).toBe("")

    // Nothing left to clear: Escape stays available to the browser.
    expect(press("Escape", input).defaultPrevented).toBe(false)
  })

  it("shows the applied query again after navigation and stops listening after unmount", () => {
    render({ q: "bep" })
    press("Escape", field())
    render({ q: "ao am" })
    expect(field().value).toBe("ao am")

    act(() => root!.unmount())
    root = undefined
    expect(press("/").defaultPrevented).toBe(false)
  })

  it("keeps the zero-JS GET form and text typed before hydration", () => {
    container.innerHTML = renderToString(bar({ status: "live" }))
    const input = field()
    expect(input.form?.getAttribute("method")).toBe("GET")
    expect(input.form?.getAttribute("action")).toBe("/quan-ly/theo-doi")
    expect(input.form?.querySelector('input[name="status"]')?.getAttribute("value")).toBe("live")
    expect(input.name).toBe("q")
    expect(input.getAttribute("maxlength")).toBe(String(FOLLOWING_MAX_QUERY_LENGTH))
    expect(container.querySelector(`[id="${input.getAttribute("aria-describedby")}"]`)).not.toBeNull()

    input.value = "áo ấm"
    const onRecoverableError = vi.fn()
    act(() => {
      root = hydrateRoot(container, bar({ status: "live" }), { onRecoverableError })
    })
    expect(onRecoverableError).not.toHaveBeenCalled()
    expect(field()).toBe(input)
    expect(input.value).toBe("áo ấm")
  })

  it("never stores or logs the query", () => {
    const setItem = vi.spyOn(Storage.prototype, "setItem")
    const fetchSpy = vi.spyOn(globalThis, "fetch")
    const cookieBefore = document.cookie
    render({ q: "bep" })
    press("/")
    press("Escape", field())
    expect(setItem).not.toHaveBeenCalled()
    expect(fetchSpy).not.toHaveBeenCalled()
    expect(document.cookie).toBe(cookieBefore)
  })
})
