// @vitest-environment happy-dom
import { act, createElement } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it } from "vitest"

import { installRadixDomPolyfills } from "@/test-utils/radix-dom"

import { ClientTabs, ClientTabsContent, ClientTabsList, ClientTabsTrigger } from "./ClientTabs"

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined
}

let container: HTMLDivElement
let root: Root
let restorePolyfills: () => void

beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  restorePolyfills = installRadixDomPolyfills()
  container = document.createElement("div")
  document.body.append(container)
  root = createRoot(container)
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
  restorePolyfills()
})

function renderTabs(defaultValue = "story") {
  act(() => {
    root.render(
      createElement(
        ClientTabs,
        { defaultValue },
        createElement(
          ClientTabsList,
          { "aria-label": "Mục chiến dịch" },
          createElement(ClientTabsTrigger, { value: "story" }, "Câu chuyện"),
          createElement(ClientTabsTrigger, { value: "statement" }, "Sao kê"),
          createElement(ClientTabsTrigger, { value: "supporters" }, "Người ủng hộ")
        ),
        createElement(ClientTabsContent, { value: "story" }, "Nội dung câu chuyện"),
        createElement(ClientTabsContent, { value: "statement" }, "Bảng sao kê"),
        createElement(ClientTabsContent, { value: "supporters" }, "Danh sách ủng hộ")
      )
    )
  })
}

describe("ClientTabs (Radix Tabs + DESIGN.md 6 Tabs)", () => {
  it("renders DESIGN.md tab dimensions, inside focus ring, 1px baseline, and active underline", () => {
    renderTabs("story")

    const list = container.querySelector<HTMLElement>('[role="tablist"]')!
    expect(list.getAttribute("aria-label")).toBe("Mục chiến dịch")
    expect(list.parentElement?.className).toContain("border-b")
    expect(list.parentElement?.className).toContain("border-border")

    const tabs = [...container.querySelectorAll<HTMLButtonElement>('[role="tab"]')]
    expect(tabs).toHaveLength(3)
    expect(tabs[0].getAttribute("aria-selected")).toBe("true")
    expect(tabs[0].getAttribute("data-state")).toBe("active")
    expect(tabs[0].className).toContain("h-11")
    expect(tabs[0].className).toContain("focus-visible:-outline-offset-2")
    expect(tabs[0].className).toContain("data-[state=active]:after:bg-primary")

    const activePanel = container.querySelector<HTMLElement>('[role="tabpanel"][data-state="active"]')!
    expect(activePanel.textContent).toBe("Nội dung câu chuyện")
  })

  it("switches active tab and panel on pointer click and ArrowRight/ArrowLeft keyboard navigation", async () => {
    renderTabs("story")

    const tabs = [...container.querySelectorAll<HTMLButtonElement>('[role="tab"]')]

    // Pointer activation via mouseDown + click (Radix Tabs activates on mouseDown).
    act(() => {
      tabs[1].dispatchEvent(new MouseEvent("mousedown", { bubbles: true, button: 0 }))
      tabs[1].click()
    })

    expect(tabs[1].getAttribute("aria-selected")).toBe("true")
    expect(tabs[0].getAttribute("aria-selected")).toBe("false")
    expect(container.querySelector('[role="tabpanel"][data-state="active"]')?.textContent).toBe("Bảng sao kê")

    // Keyboard ArrowRight moves focus (via Radix RovingFocusGroup macrotask) and activates the next tab.
    await act(async () => {
      tabs[1].focus()
      tabs[1].dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }))
      await new Promise((resolve) => setTimeout(resolve, 0))
    })

    expect(document.activeElement).toBe(tabs[2])
    expect(tabs[2].getAttribute("aria-selected")).toBe("true")
    expect(container.querySelector('[role="tabpanel"][data-state="active"]')?.textContent).toBe("Danh sách ủng hộ")

    // Keyboard ArrowLeft moves focus back to the previous tab.
    await act(async () => {
      tabs[2].dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowLeft", bubbles: true }))
      await new Promise((resolve) => setTimeout(resolve, 0))
    })

    expect(document.activeElement).toBe(tabs[1])
    expect(tabs[1].getAttribute("aria-selected")).toBe("true")
  })
})
