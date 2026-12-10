// @vitest-environment happy-dom
import { act, createElement } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { installRadixDomPolyfills } from "@/test-utils/radix-dom"

import { Checkbox } from "./Checkbox"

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

describe("Checkbox (Radix Checkbox + DESIGN.md tokens)", () => {
  it("renders unchecked by default with 44px touch target hit area and toggles to checked with primary fill", () => {
    const onCheckedChange = vi.fn()

    act(() => {
      root.render(
        createElement(Checkbox, {
          id: "accept-terms",
          "aria-label": "Đồng ý điều khoản",
          onCheckedChange,
        })
      )
    })

    const checkbox = container.querySelector<HTMLButtonElement>('[data-slot="checkbox"]')!
    expect(checkbox).not.toBeNull()
    expect(checkbox.getAttribute("role")).toBe("checkbox")
    expect(checkbox.getAttribute("aria-checked")).toBe("false")
    expect(checkbox.getAttribute("data-state")).toBe("unchecked")
    expect(checkbox.className).toContain("before:size-11")
    expect(checkbox.className).toContain("border-border")
    expect(checkbox.className).toContain("bg-surface")
    expect(checkbox.className).toContain("data-[state=checked]:bg-primary")
    expect(checkbox.className).toContain("data-[state=checked]:text-primary-fg")
    expect(checkbox.querySelector('[data-slot="checkbox-indicator"]')).toBeNull()

    act(() => {
      checkbox.click()
    })

    expect(onCheckedChange).toHaveBeenCalledWith(true)
    expect(checkbox.getAttribute("aria-checked")).toBe("true")
    expect(checkbox.getAttribute("data-state")).toBe("checked")
    const indicator = checkbox.querySelector('[data-slot="checkbox-indicator"]')
    expect(indicator).not.toBeNull()
    expect(indicator?.querySelector("svg")).not.toBeNull()
  })

  it("respects disabled and aria-invalid states", () => {
    const onCheckedChange = vi.fn()

    act(() => {
      root.render(
        createElement(Checkbox, {
          disabled: true,
          "aria-invalid": true,
          "aria-label": "Xác nhận",
          onCheckedChange,
        })
      )
    })

    const checkbox = container.querySelector<HTMLButtonElement>('[data-slot="checkbox"]')!
    expect(checkbox.disabled).toBe(true)
    expect(checkbox.getAttribute("aria-invalid")).toBe("true")
    expect(checkbox.className).toContain("aria-invalid:border-danger")
    expect(checkbox.className).toContain("disabled:opacity-60")

    act(() => {
      checkbox.click()
    })
    expect(onCheckedChange).not.toHaveBeenCalled()
  })
})
