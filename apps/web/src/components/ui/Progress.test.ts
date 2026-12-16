// @vitest-environment happy-dom
import { act, createElement } from "react"
import { createRoot, type Root } from "react-dom/client"
import { renderToStaticMarkup } from "react-dom/server"
import { afterEach, beforeEach, describe, expect, it } from "vitest"

import { installRadixDomPolyfills } from "@/test-utils/radix-dom"

import { Progress } from "./Progress"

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

describe("Progress (Radix Progress + DESIGN.md semantic tokens)", () => {
  it("renders accessible ARIA progressbar attributes, fractional valuetext, and Give semantic classes", () => {
    act(() => {
      root.render(createElement(Progress, { value: 37.5, "aria-label": "Tiến độ giải ngân" }))
    })

    const bar = container.querySelector<HTMLElement>('[role="progressbar"]')!
    expect(bar.getAttribute("data-slot")).toBe("progress")
    expect(bar.getAttribute("aria-label")).toBe("Tiến độ giải ngân")
    expect(bar.getAttribute("aria-valuemin")).toBe("0")
    expect(bar.getAttribute("aria-valuemax")).toBe("100")
    expect(bar.getAttribute("aria-valuenow")).toBe("37.5")
    expect(bar.getAttribute("aria-valuetext")).toBe("37.5%")
    expect(bar.className).toContain("h-2")
    expect(bar.className).toContain("bg-border")
    expect(bar.className).toContain("rounded")

    const indicator = bar.querySelector<HTMLElement>('[data-slot="progress-indicator"]')!
    expect(indicator.className).toContain("bg-primary")
    expect(indicator.className).toContain("duration-500")
    expect(indicator.className).toContain("ease-[var(--ease-out-quart)]")
    expect(indicator.className).toContain("motion-safe:transition-[width,transform,opacity]")
    expect(indicator.className).not.toContain("transition-[width]")
    expect(indicator.className).toContain("motion-reduce:transition-none")
    expect(indicator.className).toContain("[print-color-adjust:exact]")
    expect(indicator.style.width).toBe("37.5%")
  })

  it("clamps out-of-range values and handles custom max, sizes, tracks, and tones", () => {
    const under = renderToStaticMarkup(
      createElement(Progress, { value: -10, size: "sm", track: "surface", tone: "warning" })
    )
    expect(under).toContain('aria-valuenow="0"')
    expect(under).toContain('style="width:0%"')
    expect(under).toContain("h-1.5")
    expect(under).toContain("bg-surface")
    expect(under).toContain("bg-warning")

    const over = renderToStaticMarkup(createElement(Progress, { value: 250, max: 200, size: "lg", tone: "danger" }))
    expect(over).toContain('aria-valuemax="200"')
    expect(over).toContain('aria-valuenow="200"')
    expect(over).toContain('aria-valuetext="100%"')
    expect(over).toContain('style="width:100%"')
    expect(over).toContain("h-3")
    expect(over).toContain("bg-danger")

    const partialCustomMax = renderToStaticMarkup(createElement(Progress, { value: 50, max: 200, tone: "accent" }))
    expect(partialCustomMax).toContain('aria-valuetext="25%"')
    expect(partialCustomMax).toContain('style="width:25%"')
    expect(partialCustomMax).toContain("bg-accent")
  })

  it("supports indeterminate state when value is null", () => {
    act(() => {
      root.render(createElement(Progress, { value: null, "aria-label": "Đang tải" }))
    })

    const bar = container.querySelector<HTMLElement>('[role="progressbar"]')!
    expect(bar.getAttribute("data-state")).toBe("indeterminate")
    expect(bar.getAttribute("aria-valuenow")).toBeNull()
  })
})
