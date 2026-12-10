// @vitest-environment happy-dom
import { act, createElement } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it } from "vitest"

import { installRadixDomPolyfills } from "@/test-utils/radix-dom"

import { Callout, calloutVariants, type CalloutTone } from "./Callout"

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

describe("Callout (DESIGN.md 4 & 5)", () => {
  it("maps all 5 semantic tones with text-fg body and semantic background tokens", () => {
    const toneBg: Record<CalloutTone, string> = {
      neutral: "bg-surface",
      info: "bg-surface",
      success: "bg-primary-soft",
      warning: "bg-warning-soft",
      danger: "bg-danger-soft",
    }

    for (const [tone, bg] of Object.entries(toneBg) as [CalloutTone, string][]) {
      const cls = calloutVariants({ tone })
      expect(cls).toContain(bg)
      expect(cls).toContain("text-fg")
      expect(cls).toContain("rounded-md")
    }
  })

  it("renders title, children, decorative tone icon, optional role, and supports hiding icon", () => {
    act(() => {
      root.render(
        createElement(
          Callout,
          { tone: "warning", title: "Cần chú ý", role: "alert", className: "p-6" },
          createElement("p", null, "Sao kê chưa được cập nhật.")
        )
      )
    })

    const box = container.querySelector<HTMLDivElement>('[data-slot="callout"]')!
    expect(box.getAttribute("role")).toBe("alert")
    expect(box.className).toContain("bg-warning-soft")
    expect(box.className).toContain("p-6")
    expect(box.className).not.toContain("p-4")
    expect(box.textContent).toContain("Cần chú ý")
    expect(box.textContent).toContain("Sao kê chưa được cập nhật.")

    const svg = box.querySelector("svg")!
    expect(svg).not.toBeNull()
    expect(svg.getAttribute("aria-hidden")).toBe("true")
    expect(svg.parentElement?.className).toContain("text-warning")

    act(() => {
      root.render(createElement(Callout, { tone: "success", icon: false, role: "status" }, "Đã lưu thay đổi."))
    })

    const statusBox = container.querySelector<HTMLDivElement>('[data-slot="callout"]')!
    expect(statusBox.getAttribute("role")).toBe("status")
    expect(statusBox.className).toContain("bg-primary-soft")
    expect(statusBox.querySelector("svg")).toBeNull()
    expect(statusBox.textContent).toBe("Đã lưu thay đổi.")
  })
})
