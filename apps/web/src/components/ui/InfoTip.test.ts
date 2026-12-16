// @vitest-environment happy-dom
import { readFileSync } from "node:fs"
import { dirname, resolve } from "node:path"
import { fileURLToPath } from "node:url"

import { act, createElement } from "react"
import { createRoot, type Root } from "react-dom/client"
import { renderToStaticMarkup } from "react-dom/server"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { InfoTip, type InfoTipProps } from "./InfoTip"

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined
}

const RAW_PALETTE_CLASS =
  /\b(?:bg|text|border)-(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose|white|black)(?:-\d+)?\b/

function tip(props: Omit<InfoTipProps, "children">, content: string) {
  return createElement(InfoTip, props as InfoTipProps, content)
}

let container: HTMLDivElement
let root: Root
let originalPopoverDescriptor: PropertyDescriptor | undefined
let originalCss: typeof globalThis.CSS

function setPopoverApiSupport(supported: boolean) {
  if (supported) {
    Object.defineProperty(HTMLElement.prototype, "popover", {
      configurable: true,
      writable: true,
      value: null,
    })
  } else {
    delete (HTMLElement.prototype as unknown as Record<string, unknown>).popover
  }
}

function setAnchorSupport(supported: boolean) {
  Object.defineProperty(globalThis, "CSS", {
    configurable: true,
    writable: true,
    value: {
      supports: vi.fn((prop: string, val?: string) => supported && prop === "position-area" && val === "block-end"),
    },
  })
}

function createToggleEvent(newState: "open" | "closed"): Event {
  const event = new Event("toggle")
  Object.defineProperty(event, "newState", { value: newState })
  Object.defineProperty(event, "oldState", { value: newState === "open" ? "closed" : "open" })
  return event
}

function makeRect(top: number, left: number, width: number, height: number): DOMRect {
  return {
    top,
    bottom: top + height,
    left,
    right: left + width,
    width,
    height,
    x: left,
    y: top,
    toJSON: () => ({}),
  }
}

let originalInnerWidth: number
let originalInnerHeight: number

function setViewport(width: number, height: number) {
  Object.defineProperty(window, "innerWidth", { configurable: true, writable: true, value: width })
  Object.defineProperty(window, "innerHeight", { configurable: true, writable: true, value: height })
}

beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  originalPopoverDescriptor = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "popover")
  originalCss = globalThis.CSS
  originalInnerWidth = window.innerWidth
  originalInnerHeight = window.innerHeight
  container = document.createElement("div")
  document.body.append(container)
  root = createRoot(container)
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
  if (originalPopoverDescriptor) {
    Object.defineProperty(HTMLElement.prototype, "popover", originalPopoverDescriptor)
  } else {
    delete (HTMLElement.prototype as unknown as Record<string, unknown>).popover
  }
  Object.defineProperty(globalThis, "CSS", {
    configurable: true,
    writable: true,
    value: originalCss,
  })
  setViewport(originalInnerWidth, originalInnerHeight)
})

describe("InfoTip SSR & design tokens (DOS/Give#696)", () => {
  it("renders native popover toggletip markup with semantic tokens, 44px hit area, and deterministic id", () => {
    const html = renderToStaticMarkup(
      tip(
        {
          id: "fee-info",
          label: "Giải thích về phí nền tảng",
          className: "ml-1",
        },
        "Give không thu phí nền tảng."
      )
    )

    const parsed = document.createElement("div")
    parsed.innerHTML = html

    const wrapper = parsed.querySelector<HTMLElement>('[data-slot="infotip"]')!
    expect(wrapper).not.toBeNull()
    expect(wrapper.className).toContain("ml-1")

    const trigger = wrapper.querySelector<HTMLButtonElement>('[data-slot="infotip-trigger"]')!
    const popover = wrapper.querySelector<HTMLDivElement>('[data-slot="infotip-popover"]')!
    expect(trigger).not.toBeNull()
    expect(popover).not.toBeNull()
    // Popover panel immediately follows trigger in DOM order.
    expect(trigger.nextElementSibling).toBe(popover)

    expect(trigger.getAttribute("type")).toBe("button")
    expect(trigger.getAttribute("popovertarget")).toBe("fee-info")
    expect(trigger.getAttribute("aria-label")).toBe("Giải thích về phí nền tảng")
    expect(trigger.getAttribute("aria-expanded")).toBe("false")
    expect(trigger.hasAttribute("aria-haspopup")).toBe(false)
    expect(trigger.style.getPropertyValue("--infotip-anchor")).toBe("--infotip-fee-info")

    // Compact 20px trigger with 44px invisible touch hit area & DESIGN.md focus/print rules.
    expect(trigger.className).toContain("size-5")
    expect(trigger.className).toContain("before:size-11")
    expect(trigger.className).toContain("focus-visible:outline-primary")
    expect(trigger.className).toContain("print:hidden")

    expect(popover.id).toBe("fee-info")
    expect(popover.getAttribute("popover")).toBe("auto")
    expect(popover.getAttribute("role")).toBe("tooltip")
    expect(popover.textContent).toBe("Give không thu phí nền tảng.")
    expect(popover.style.getPropertyValue("--infotip-anchor")).toBe("--infotip-fee-info")

    // Semantic tokens only, zero raw palette classes, zero rounded-full pills.
    expect(popover.className).toContain("bg-raised")
    expect(popover.className).toContain("text-fg")
    expect(popover.className).toContain("border-border")
    expect(popover.className).toContain("rounded-md")
    expect(popover.className).toContain("shadow-float")
    expect(popover.className).toContain("max-h-[calc(100dvh-6rem)]")
    expect(popover.className).toContain("max-w-[min(20rem,calc(100vw-2rem))]")
    expect(popover.className).toContain("overflow-y-auto")
    expect(popover.className).toContain("overscroll-contain")
    expect(popover.className).toContain("motion-reduce:transition-none")
    expect(popover.className).toContain("print:hidden")
    expect(html).not.toMatch(RAW_PALETTE_CLASS)
    expect(html).not.toContain("rounded-full")
  })

  it("switches icon geometry between info (default) and help variants", () => {
    const infoHtml = renderToStaticMarkup(tip({ label: "Thông tin thêm" }, "Nội dung thông tin."))
    const helpHtml = renderToStaticMarkup(tip({ label: "Cách hoạt động", variant: "help" }, "Nội dung hướng dẫn."))

    expect(infoHtml).toContain('d="M12 16v-4M12 8h.01"')
    expect(helpHtml).toContain('d="M9.5 9.5a2.5 2.5 0 0 1 4.9.8c0 1.7-2.4 2.1-2.4 3.2M12 16.5h.01"')
  })
})

describe("InfoTip interactive behavior & progressive fallbacks", () => {
  it("toggles, clamps viewport position, and dismisses via outside click or Escape when Popover API is absent", () => {
    setPopoverApiSupport(false)
    setAnchorSupport(false)

    act(() => {
      root.render(tip({ id: "fallback-tip", label: "Mã đối chiếu" }, "Dùng để đối chiếu sao kê."))
    })

    const trigger = container.querySelector<HTMLButtonElement>('[data-slot="infotip-trigger"]')!
    const popover = container.querySelector<HTMLDivElement>('[data-slot="infotip-popover"]')!

    vi.spyOn(trigger, "getBoundingClientRect").mockReturnValue({
      top: 40,
      bottom: 60,
      left: 100,
      right: 120,
      width: 20,
      height: 20,
      x: 100,
      y: 40,
      toJSON: () => ({}),
    })
    vi.spyOn(popover, "getBoundingClientRect").mockReturnValue({
      top: 0,
      bottom: 80,
      left: 0,
      right: 240,
      width: 240,
      height: 80,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    })

    trigger.focus()
    expect(document.activeElement).toBe(trigger)

    act(() => {
      trigger.click()
    })

    expect(trigger.getAttribute("aria-expanded")).toBe("true")
    expect(popover.getAttribute("data-open")).toBe("true")
    expect(popover.style.position).toBe("fixed")
    expect(popover.style.inset).toBe("auto")
    expect(popover.style.margin).toBe("0px")
    expect(popover.style.top).toBe("66px")
    expect(popover.style.left).toBe("100px")
    // Never steals focus into the popover on open.
    expect(document.activeElement).toBe(trigger)

    // Outside click dismisses and clears inline fallback coordinates.
    act(() => {
      document.body.click()
    })
    expect(trigger.getAttribute("aria-expanded")).toBe("false")
    expect(popover.hasAttribute("data-open")).toBe(false)
    expect(popover.style.top).toBe("")
    expect(popover.style.left).toBe("")

    // Re-open and dismiss with Escape.
    act(() => {
      trigger.click()
    })
    expect(trigger.getAttribute("aria-expanded")).toBe("true")

    act(() => {
      document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }))
    })
    expect(trigger.getAttribute("aria-expanded")).toBe("false")
    expect(document.activeElement).toBe(trigger)
  })

  it("syncs aria-expanded from native toggle events and skips JS fallback when CSS Anchor Positioning works", () => {
    setPopoverApiSupport(true)
    setAnchorSupport(true)

    act(() => {
      root.render(tip({ id: "native-tip", label: "Tiến độ gây quỹ" }, "Tính trên số đã đối chiếu."))
    })

    const trigger = container.querySelector<HTMLButtonElement>('[data-slot="infotip-trigger"]')!
    const popover = container.querySelector<HTMLDivElement>('[data-slot="infotip-popover"]')!

    // Native Popover API handles clicks; click handler does not double-toggle state.
    act(() => {
      trigger.click()
    })
    expect(trigger.getAttribute("aria-expanded")).toBe("false")

    // Native toggle open event syncs aria-expanded without overriding CSS Anchor Positioning.
    act(() => {
      popover.dispatchEvent(createToggleEvent("open"))
    })
    expect(trigger.getAttribute("aria-expanded")).toBe("true")
    expect(popover.style.position).toBe("")
    expect(popover.style.top).toBe("")

    act(() => {
      popover.dispatchEvent(createToggleEvent("closed"))
    })
    expect(trigger.getAttribute("aria-expanded")).toBe("false")
  })

  it("applies JS fallback positioning on native toggle when Anchor Positioning is absent and clears on close", () => {
    setPopoverApiSupport(true)
    setAnchorSupport(false)
    setViewport(375, 600)

    act(() => {
      root.render(tip({ id: "mid-tier-tip", label: "Giải thích tiến độ" }, "Đối chiếu theo sao kê ngân hàng."))
    })

    const trigger = container.querySelector<HTMLButtonElement>('[data-slot="infotip-trigger"]')!
    const popover = container.querySelector<HTMLDivElement>('[data-slot="infotip-popover"]')!

    vi.spyOn(trigger, "getBoundingClientRect").mockReturnValue(makeRect(80, 40, 20, 20))
    vi.spyOn(popover, "getBoundingClientRect").mockReturnValue(makeRect(0, 0, 240, 80))

    act(() => {
      popover.dispatchEvent(createToggleEvent("open"))
    })
    expect(trigger.getAttribute("aria-expanded")).toBe("true")
    expect(popover.style.position).toBe("fixed")
    expect(popover.style.inset).toBe("auto")
    expect(popover.style.margin).toBe("0px")
    expect(popover.style.top).toBe("106px")
    expect(popover.style.left).toBe("40px")

    act(() => {
      popover.dispatchEvent(createToggleEvent("closed"))
    })
    expect(trigger.getAttribute("aria-expanded")).toBe("false")
    expect(popover.style.position).toBe("")
    expect(popover.style.inset).toBe("")
    expect(popover.style.margin).toBe("")
    expect(popover.style.top).toBe("")
    expect(popover.style.left).toBe("")
  })

  it("clamps JS fallback coordinates at right edge, flips above trigger, and bounds off-screen triggers", () => {
    setPopoverApiSupport(true)
    setAnchorSupport(false)
    setViewport(375, 600)

    act(() => {
      root.render(tip({ id: "clamp-tip", label: "Giải thích vị trí" }, "Nội dung xem nhanh."))
    })

    const trigger = container.querySelector<HTMLButtonElement>('[data-slot="infotip-trigger"]')!
    const popover = container.querySelector<HTMLDivElement>('[data-slot="infotip-popover"]')!

    const triggerRectSpy = vi.spyOn(trigger, "getBoundingClientRect")
    vi.spyOn(popover, "getBoundingClientRect").mockReturnValue(makeRect(0, 0, 240, 80))

    // 1. Right-edge clamp (375 - 240 - 12 = 123) + flip above trigger (540 - 80 - 6 = 454).
    triggerRectSpy.mockReturnValue(makeRect(540, 340, 20, 20))
    act(() => {
      popover.dispatchEvent(createToggleEvent("open"))
    })
    expect(popover.style.left).toBe("123px")
    expect(popover.style.top).toBe("454px")

    // 2. Scrolled off top of viewport clamps top to 12px margin.
    triggerRectSpy.mockReturnValue(makeRect(-100, 4, 20, 20))
    act(() => {
      window.dispatchEvent(new Event("scroll"))
    })
    expect(popover.style.left).toBe("12px")
    expect(popover.style.top).toBe("12px")

    // 3. Scrolled off bottom of viewport clamps top to viewportHeight - height - margin (600 - 80 - 12 = 508).
    triggerRectSpy.mockReturnValue(makeRect(720, 50, 20, 20))
    act(() => {
      window.dispatchEvent(new Event("resize"))
    })
    expect(popover.style.left).toBe("50px")
    expect(popover.style.top).toBe("508px")
  })
})

describe("globals.css InfoTip CSS Anchor Positioning & print guards", () => {
  it("gates Anchor Positioning and pre-Popover fallback strictly behind @supports rules", () => {
    const cssPath = resolve(dirname(fileURLToPath(import.meta.url)), "../../app/globals.css")
    const css = readFileSync(cssPath, "utf8")

    const supportsBlock = css.match(/@supports \(position-area: block-end\) \{[\s\S]*?\n\}/)?.[0]
    expect(supportsBlock).toBeDefined()
    expect(supportsBlock).toContain("anchor-name: var(--infotip-anchor);")
    expect(supportsBlock).toContain("position-anchor: var(--infotip-anchor);")
    expect(supportsBlock).toContain("inset: auto;")
    expect(supportsBlock).toContain("margin: 0;")
    expect(supportsBlock).toContain("position-area: block-end span-inline-end;")
    expect(supportsBlock).toMatch(/position-try-fallbacks:\s*flip-block,\s*flip-inline,\s*flip-block flip-inline;/)

    // Ensure `.infotip-popover` outside `@supports` does NOT unconditionally set `inset: auto` or `margin: 0`.
    const withoutSupports = css.replace(/@supports \(position-area: block-end\) \{[\s\S]*?\n\}/, "")
    const basePopoverBlock = withoutSupports.match(/\.infotip-popover \{[\s\S]*?\}/)?.[0]
    expect(basePopoverBlock).toBeDefined()
    expect(basePopoverBlock).not.toContain("inset: auto")
    expect(basePopoverBlock).not.toContain("margin: 0")
    expect(basePopoverBlock).toContain("transition-property: opacity, translate, display, overlay;")
    expect(basePopoverBlock).toContain("transition-behavior: allow-discrete;")

    // Ensure `[data-open="true"]` fallback is gated inside `@supports not selector(:popover-open)`.
    const fallbackSupportsBlock = css.match(/@supports not selector\(:popover-open\) \{[\s\S]*?\n\}/)?.[0]
    expect(fallbackSupportsBlock).toBeDefined()
    expect(fallbackSupportsBlock).toContain('.infotip-popover[data-open="true"]')
    expect(fallbackSupportsBlock).toContain("display: block;")
    expect(fallbackSupportsBlock).toContain("opacity: 1;")

    const withoutFallbackSupports = css.replace(/@supports not selector\(:popover-open\) \{[\s\S]*?\n\}/, "")
    expect(withoutFallbackSupports).not.toContain('.infotip-popover[data-open="true"]')

    // Print hides both trigger and popover; reduced-motion disables transition.
    expect(css).toContain(".infotip-trigger,\n  .infotip-popover,")
    expect(css).toMatch(
      /@media \(prefers-reduced-motion: reduce\) \{\s*\.infotip-popover \{\s*transition: none;\s*\}\s*\}/
    )
  })
})
