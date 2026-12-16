// @vitest-environment happy-dom
import { act, createElement } from "react"
import { createRoot, type Root } from "react-dom/client"
import { renderToStaticMarkup } from "react-dom/server"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { installRadixDomPolyfills } from "@/test-utils/radix-dom"

vi.mock("next/navigation", () => ({ usePathname: () => "/chien-dich/be-an" }))
vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: { href: string; children: unknown }) =>
    createElement("a", { href, ...rest }, children as never),
}))

const { ClientTabs, ClientTabsContent, ClientTabsList, ClientTabsTrigger } = await import("./ClientTabs")
const { SectionNav, SegmentedNav, TabNav } = await import("./Tabs")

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
    expect(list.className).toContain("overscroll-x-contain")
    expect(list.parentElement?.className).toContain("relative")
    expect(list.parentElement?.className).toContain("border-b")
    expect(list.parentElement?.className).toContain("border-border")

    const tabs = [...container.querySelectorAll<HTMLButtonElement>('[role="tab"]')]
    expect(tabs).toHaveLength(3)
    expect(tabs[0].getAttribute("aria-selected")).toBe("true")
    expect(tabs[0].getAttribute("data-state")).toBe("active")
    expect(tabs[0].className).toContain("h-11")
    expect(tabs[0].className).toContain("outline-none")
    expect(tabs[0].className).toContain("focus:outline-none")
    expect(tabs[0].className).toContain("focus-visible:outline-solid")
    expect(tabs[0].className).toContain("focus-visible:outline-2")
    expect(tabs[0].className).toContain("focus-visible:-outline-offset-2")
    expect(tabs[0].className).toContain("data-[state=active]:after:bg-primary")

    const activePanel = container.querySelector<HTMLElement>('[role="tabpanel"][data-state="active"]')!
    expect(activePanel.textContent).toBe("Nội dung câu chuyện")
    expect(activePanel.className).toContain("outline-none")
    expect(activePanel.className).toContain("focus:outline-none")
    expect(activePanel.className).toContain("focus-visible:outline-solid")
    expect(activePanel.className).toContain("focus-visible:outline-2")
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

  it("toggles left/right horizontal edge-fade overlays when overflowing on narrow mobile viewports (DOS/Give#751)", () => {
    renderTabs("story")
    const list = container.querySelector<HTMLElement>('[role="tablist"]')!
    const leftFade = container.querySelector<HTMLElement>('[data-tabs-fade="left"]')!
    const rightFade = container.querySelector<HTMLElement>('[data-tabs-fade="right"]')!
    expect(leftFade).not.toBeNull()
    expect(rightFade).not.toBeNull()

    let scrollLeft = 0
    Object.defineProperties(list, {
      clientWidth: { configurable: true, get: () => 358 },
      scrollWidth: { configurable: true, get: () => 520 },
      scrollLeft: {
        configurable: true,
        get: () => scrollLeft,
        set: (val: number) => {
          scrollLeft = val
        },
      },
    })

    act(() => {
      list.dispatchEvent(new Event("scroll"))
    })
    expect(leftFade.className).toContain("opacity-0")
    expect(rightFade.className).toContain("opacity-100")

    act(() => {
      list.scrollLeft = 80
      list.dispatchEvent(new Event("scroll"))
    })
    expect(leftFade.className).toContain("opacity-100")
    expect(rightFade.className).toContain("opacity-100")

    act(() => {
      list.scrollLeft = 162
      list.dispatchEvent(new Event("scroll"))
    })
    expect(leftFade.className).toContain("opacity-100")
    expect(rightFade.className).toContain("opacity-0")
  })
})

describe("Tabs (TabNav, SectionNav, SegmentedNav) focus-visible ring contract (DOS/Give#751)", () => {
  const sampleItems = [
    { href: "/chien-dich/be-an", label: "Câu chuyện", current: true },
    { href: "/chien-dich/be-an/sao-ke", label: "Sao kê", current: false, count: 12 },
  ]

  it("pairs focus-visible:outline-solid with focus-visible:outline-2 on TabNav, SectionNav, and SegmentedNav", () => {
    for (const Comp of [TabNav, SectionNav, SegmentedNav]) {
      const html = renderToStaticMarkup(createElement(Comp, { label: "Điều hướng", items: sampleItems }))
      const host = document.createElement("div")
      host.innerHTML = html
      const links = [...host.querySelectorAll("a")]
      expect(links.length).toBeGreaterThanOrEqual(2)
      for (const link of links) {
        expect(link.className.split(/\s+/)).toEqual(
          expect.arrayContaining([
            "outline-none",
            "focus:outline-none",
            "focus-visible:outline-solid",
            "focus-visible:outline-2",
          ])
        )
      }
    }
  })
})
