// @vitest-environment happy-dom
import { act, createElement } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { installRadixDomPolyfills } from "@/test-utils/radix-dom"

import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectSeparator,
  SelectTrigger,
  SelectValue,
} from "./Select"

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

describe("Select (Radix Select + DESIGN.md tokens)", () => {
  it("renders a 44px semantic trigger with placeholder and stays closed by default", () => {
    act(() => {
      root.render(
        createElement(
          Select,
          null,
          createElement(
            SelectTrigger,
            { id: "campaign-category", "aria-label": "Danh mục" },
            createElement(SelectValue, { placeholder: "Chọn danh mục" })
          ),
          createElement(
            SelectContent,
            null,
            createElement(SelectItem, { value: "education" }, "Giáo dục"),
            createElement(SelectItem, { value: "health" }, "Y tế")
          )
        )
      )
    })

    const trigger = container.querySelector<HTMLButtonElement>('[data-slot="select-trigger"]')!
    expect(trigger).not.toBeNull()
    expect(trigger.getAttribute("role")).toBe("combobox")
    expect(trigger.getAttribute("aria-expanded")).toBe("false")
    expect(trigger.textContent).toContain("Chọn danh mục")
    expect(trigger.className).toContain("min-h-11")
    expect(trigger.className).toContain("bg-surface")
    expect(trigger.className).toContain("border-border")
    expect(trigger.className).toContain("focus:ring-primary")
    expect(trigger.className).toContain("aria-invalid:border-danger")
    expect(document.body.querySelector('[data-slot="select-content"]')).toBeNull()
  })

  it("renders floating listbox with Give semantic tokens, opacity-only motion, and selects an option", () => {
    const onValueChange = vi.fn()

    act(() => {
      root.render(
        createElement(
          Select,
          { defaultOpen: true, defaultValue: "education", onValueChange },
          createElement(
            SelectTrigger,
            { "aria-label": "Danh mục" },
            createElement(SelectValue, { placeholder: "Chọn danh mục" })
          ),
          createElement(
            SelectContent,
            null,
            createElement(
              SelectGroup,
              null,
              createElement(SelectLabel, null, "Từ thiện"),
              createElement(SelectItem, { value: "education" }, "Giáo dục"),
              createElement(SelectItem, { value: "health" }, "Y tế")
            ),
            createElement(SelectSeparator),
            createElement(SelectItem, { value: "creative" }, "Sáng tạo")
          )
        )
      )
    })

    const content = document.body.querySelector<HTMLElement>('[data-slot="select-content"]')!
    expect(content).not.toBeNull()
    expect(content.className).toContain("floating-surface")
    expect(content.className).toContain("max-h-[calc(100dvh-6rem)]")
    expect(content.className).toContain("bg-raised")
    expect(content.className).toContain("border-border")
    expect(content.className).toContain("shadow-float")
    expect(content.className).toContain("rounded-md")
    expect(content.className).toContain("transition-opacity")
    expect(content.className).toContain("duration-150")
    expect(content.className).toContain("[transition-behavior:allow-discrete]")
    expect(content.className).toContain("motion-reduce:transition-none")
    expect(content.className).toContain("motion-reduce:animate-none")
    // DESIGN.md 10: no scale/lift animations.
    expect(content.className).not.toContain("scale-")
    expect(content.className).not.toContain("translate-")

    const label = content.querySelector('[data-slot="select-label"]')
    expect(label?.textContent).toBe("Từ thiện")
    expect(content.querySelector('[data-slot="select-separator"]')).not.toBeNull()

    const items = Array.from(content.querySelectorAll<HTMLElement>('[data-slot="select-item"]'))
    expect(items).toHaveLength(3)
    expect(items[0].getAttribute("data-state")).toBe("checked")
    expect(items[0].className).toContain("data-[state=checked]:bg-primary-soft")
    expect(items[0].className).toContain("data-[state=checked]:text-primary")
    expect(items[0].querySelector("svg")).not.toBeNull()

    // Select a different option via pointer up / click.
    act(() => {
      items[1].dispatchEvent(new PointerEvent("pointerup", { bubbles: true }))
      items[1].click()
    })

    expect(onValueChange).toHaveBeenCalledWith("health")
  })
})
