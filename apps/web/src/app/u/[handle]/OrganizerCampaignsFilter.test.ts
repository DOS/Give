// @vitest-environment happy-dom
import { act, createElement } from "react"
import { createRoot, hydrateRoot, type Root } from "react-dom/client"
import { renderToStaticMarkup, renderToString } from "react-dom/server"
import { afterEach, beforeEach, describe, expect, it } from "vitest"

import {
  OrganizerCampaignsFilter,
  type OrganizerCampaignsSection,
  type OrganizerCampaignsSectionStatus,
} from "./OrganizerCampaignsFilter"

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined
}

function section(
  status: OrganizerCampaignsSectionStatus,
  heading: string,
  titles: string[]
): OrganizerCampaignsSection {
  return {
    status,
    id: `${status}-campaigns`,
    heading,
    items: titles.map((title) => ({ id: title, title, card: createElement("article", null, title) })),
  }
}

const LIVE = section("live", "Đang gây quỹ", ["Xây trường Bản Mây", "Nước sạch Đồng Văn"])
const PRELAUNCH = section("prelaunch", "Sắp ra mắt", [])
const PAST = section("past", "Đã kết thúc", ["Tủ sách vùng cao"])
const ALL = [LIVE, PRELAUNCH, PAST]
const ALL_TITLES = ["Xây trường Bản Mây", "Nước sạch Đồng Văn", "Tủ sách vùng cao"]

let container: HTMLDivElement
let root: Root | undefined

const input = () => container.querySelector<HTMLInputElement>('input[type="search"]')!
const titles = () => [...container.querySelectorAll("article")].map((el) => el.textContent)
const headings = () => [...container.querySelectorAll("section h2")].map((el) => el.textContent)
const status = () => container.querySelector('[role="status"]')!.textContent
const button = (label: string) =>
  [...container.querySelectorAll("button")].find((el) => (el.getAttribute("aria-label") ?? el.textContent) === label)!

function render(sections: readonly OrganizerCampaignsSection[] = ALL) {
  root ??= createRoot(container)
  act(() => root!.render(createElement(OrganizerCampaignsFilter, { sections })))
}

function type(value: string) {
  act(() => {
    Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value")!.set!.call(input(), value)
    input().dispatchEvent(new Event("input", { bubbles: true }))
  })
}

function press(key: string, init: { isComposing?: boolean; keyCode?: number } = {}) {
  const event = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true })
  for (const [name, value] of Object.entries(init)) Object.defineProperty(event, name, { value })
  act(() => void input().dispatchEvent(event))
}

beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  container = document.createElement("div")
  document.body.append(container)
})

afterEach(() => {
  act(() => root?.unmount())
  root = undefined
  container.remove()
})

describe("OrganizerCampaignsFilter (/u/[handle], DOS/Give#1651)", () => {
  it("server-renders every campaign, and hides the controls from visitors without JavaScript", () => {
    container.innerHTML = renderToStaticMarkup(createElement(OrganizerCampaignsFilter, { sections: ALL }))
    expect(titles()).toEqual(ALL_TITLES)
    expect(headings()).toEqual(["Đang gây quỹ (2)", "Đã kết thúc (1)"])
    expect(container.querySelector("search")!.className).toContain("noscript:hidden")
    expect(status()).toBe("")
  })

  it("shows the controls from three campaigns, not below", () => {
    render([section("live", "Đang gây quỹ", ["A"]), PRELAUNCH, PAST])
    expect(container.querySelector("search")).toBeNull()
    expect(titles()).toEqual(["A", "Tủ sách vùng cao"])

    render()
    expect(container.querySelector("search")).not.toBeNull()
  })

  it.each([
    ["truong ban may", ["Xây trường Bản Mây"]],
    ["  ĐỒNG   văn ", ["Nước sạch Đồng Văn"]],
    ["sach", ["Nước sạch Đồng Văn", "Tủ sách vùng cao"]],
  ])("matches %j ignoring accents, case and spacing", (query, expected) => {
    render()
    type(query)
    expect(titles()).toEqual(expected)
    expect(status()).toBe(`Tìm thấy ${expected.length} trên 3 chiến dịch`)
  })

  it("filters by status, combines it with the search, and offers no filter for an empty status", () => {
    render()
    expect([...container.querySelectorAll("button[aria-pressed]")].map((el) => el.textContent)).toEqual([
      "Tất cả (3)",
      "Đang gây quỹ (2)",
      "Đã kết thúc (1)",
    ])
    act(() => button("Đang gây quỹ (2)").click())
    expect(button("Đang gây quỹ (2)").getAttribute("aria-pressed")).toBe("true")
    expect(button("Tất cả (3)").getAttribute("aria-pressed")).toBe("false")
    expect(titles()).toEqual(["Xây trường Bản Mây", "Nước sạch Đồng Văn"])

    type("sach")
    expect(titles()).toEqual(["Nước sạch Đồng Văn"])
    expect(headings()).toEqual(["Đang gây quỹ (1)"])

    act(() => button("Tất cả (3)").click())
    expect(titles()).toEqual(["Nước sạch Đồng Văn", "Tủ sách vùng cao"])
  })

  it("shows no status filters when every campaign has the same status", () => {
    render([section("live", "Đang gây quỹ", ["A", "B", "C"]), PRELAUNCH, section("past", "Đã kết thúc", [])])
    expect(input()).not.toBeNull()
    expect(container.querySelector("button[aria-pressed]")).toBeNull()
  })

  it("falls back to all campaigns when a refresh empties the selected status", () => {
    render()
    act(() => button("Đã kết thúc (1)").click())
    render([section("live", "Đang gây quỹ", ["A", "B", "C"]), PRELAUNCH, section("past", "Đã kết thúc", [])])
    expect(titles()).toEqual(["A", "B", "C"])
  })

  it("clears the search with Escape, but not while an input method is composing", () => {
    render()
    type("sach")
    press("Escape", { isComposing: true })
    press("Escape", { keyCode: 229 })
    expect(input().value).toBe("sach")
    press("Escape")
    expect(input().value).toBe("")
    expect(titles()).toEqual(ALL_TITLES)
  })

  it("leaves the field on Enter so the phone keyboard closes, but not while composing", () => {
    render()
    act(() => input().focus())
    type("sach")
    press("Enter", { isComposing: true })
    expect(document.activeElement).toBe(input())
    press("Enter")
    expect(document.activeElement).not.toBe(input())
    expect(input().value).toBe("sach")
  })

  it("clears with the button and moves focus back to the field", () => {
    render()
    type("sach")
    act(() => button("Xoá từ khoá tìm kiếm").click())
    expect(input().value).toBe("")
    expect(document.activeElement).toBe(input())
  })

  it("explains an empty result and resets both filters from there", () => {
    render()
    act(() => button("Đã kết thúc (1)").click())
    type("không có")
    expect(titles()).toEqual([])
    expect(container.textContent).toContain("Không có chiến dịch nào phù hợp.")
    act(() => button("Xem tất cả chiến dịch").click())
    expect(titles()).toEqual(ALL_TITLES)
    expect(document.activeElement).toBe(input())
  })

  it("keeps text typed before hydration", () => {
    const element = createElement(OrganizerCampaignsFilter, { sections: ALL })
    container.innerHTML = renderToString(element)
    input().value = "ban may"
    act(() => {
      root = hydrateRoot(container, element)
    })
    expect(input().value).toBe("ban may")
    expect(titles()).toEqual(["Xây trường Bản Mây"])
  })

  it("focuses the search field on '/' and manages the shortcut hint without breaking guards", () => {
    render()
    const hint = () => container.querySelector("[data-organizer-campaigns-shortcut-hint]")
    expect(hint()?.textContent).toBe("/")
    expect(input().getAttribute("aria-describedby")).toBeTruthy()

    const fireWindowSlash = (init: KeyboardEventInit & { keyCode?: number } = {}, target: EventTarget = window) => {
      const event = new KeyboardEvent("keydown", { key: "/", bubbles: true, cancelable: true, ...init })
      if (init.keyCode !== undefined) Object.defineProperty(event, "keyCode", { value: init.keyCode })
      act(() => void target.dispatchEvent(event))
      return event
    }

    // Ignored with modifiers, defaultPrevented, or IME composition
    expect(fireWindowSlash({ ctrlKey: true }).defaultPrevented).toBe(false)
    expect(fireWindowSlash({ metaKey: true }).defaultPrevented).toBe(false)
    expect(fireWindowSlash({ altKey: true }).defaultPrevented).toBe(false)
    expect(fireWindowSlash({ isComposing: true }).defaultPrevented).toBe(false)
    expect(fireWindowSlash({ keyCode: 229 }).defaultPrevented).toBe(false)
    expect(document.activeElement).not.toBe(input())

    // Ignored when focused inside or targeting editable controls
    const outsideInput = document.createElement("input")
    const outsideTextarea = document.createElement("textarea")
    const outsideSelect = document.createElement("select")
    const editableDiv = document.createElement("div")
    editableDiv.setAttribute("contenteditable", "true")
    const nonEditableDiv = document.createElement("div")
    nonEditableDiv.setAttribute("contenteditable", "false")
    document.body.append(outsideInput, outsideTextarea, outsideSelect, editableDiv, nonEditableDiv)

    try {
      for (const el of [outsideInput, outsideTextarea, outsideSelect, editableDiv]) {
        el.focus()
        expect(fireWindowSlash({}, el).defaultPrevented).toBe(false)
        expect(document.activeElement).not.toBe(input())
      }

      // Clear focus from editableDiv so the modal/dropdown cases actually hit hasOpenModal().
      editableDiv.blur()
      expect(document.activeElement).toBe(document.body)

      // Ignored when a modal dialog or open dropdown disclosure is mounted
      const dialog = document.createElement("dialog")
      dialog.setAttribute("open", "")
      document.body.append(dialog)
      try {
        expect(fireWindowSlash().defaultPrevented).toBe(false)
        expect(document.activeElement).not.toBe(input())
      } finally {
        dialog.remove()
      }

      const dropdown = document.createElement("details")
      dropdown.setAttribute("data-dropdown", "")
      dropdown.setAttribute("open", "")
      document.body.append(dropdown)
      try {
        expect(fireWindowSlash().defaultPrevented).toBe(false)
        expect(document.activeElement).not.toBe(input())
      } finally {
        dropdown.remove()
      }

      const ariaDialog = document.createElement("div")
      ariaDialog.setAttribute("role", "dialog")
      document.body.append(ariaDialog)
      try {
        expect(fireWindowSlash().defaultPrevented).toBe(false)
        expect(document.activeElement).not.toBe(input())
      } finally {
        ariaDialog.remove()
      }

      // Works from contenteditable="false" or window when unguarded
      const ev = fireWindowSlash({}, nonEditableDiv)
      expect(ev.defaultPrevented).toBe(true)
      expect(document.activeElement).toBe(input())
      expect(hint()).toBeNull()

      // Stays hidden while non-empty even after blur, then returns when cleared
      type("sach")
      act(() => input().blur())
      expect(hint()).toBeNull()
      act(() => button("Xoá từ khoá tìm kiếm").click())
      act(() => input().blur())
      expect(hint()?.textContent).toBe("/")
    } finally {
      outsideInput.remove()
      outsideTextarea.remove()
      outsideSelect.remove()
      editableDiv.remove()
      nonEditableDiv.remove()
    }
  })

  it("ignores '/' when inside a closed <details>, when fewer than 3 campaigns exist, or after unmount", () => {
    const details = document.createElement("details")
    container.remove()
    details.append(container)
    document.body.append(details)

    try {
      render()
      const ev = new KeyboardEvent("keydown", { key: "/", bubbles: true, cancelable: true })
      act(() => void window.dispatchEvent(ev))
      expect(ev.defaultPrevented).toBe(false)
      expect(document.activeElement).not.toBe(input())

      details.setAttribute("open", "")
      const openEv = new KeyboardEvent("keydown", { key: "/", bubbles: true, cancelable: true })
      act(() => void window.dispatchEvent(openEv))
      expect(openEv.defaultPrevented).toBe(true)
      expect(document.activeElement).toBe(input())

      // Below minimum campaign threshold: shortcut is inactive
      act(() => input().blur())
      render([section("live", "Đang gây quỹ", ["A"]), PRELAUNCH, PAST])
      const minEv = new KeyboardEvent("keydown", { key: "/", bubbles: true, cancelable: true })
      act(() => void window.dispatchEvent(minEv))
      expect(minEv.defaultPrevented).toBe(false)

      // Unmount removes listener
      render()
      act(() => root!.unmount())
      root = undefined
      const afterUnmount = new KeyboardEvent("keydown", { key: "/", bubbles: true, cancelable: true })
      window.dispatchEvent(afterUnmount)
      expect(afterUnmount.defaultPrevented).toBe(false)
    } finally {
      details.remove()
      document.body.append(container)
    }
  })
})
