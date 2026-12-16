// @vitest-environment happy-dom
import { act, createElement, type ComponentProps } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it } from "vitest"

import { installRadixDomPolyfills } from "@/test-utils/radix-dom"

import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "./Tooltip"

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

describe("Tooltip (Radix Tooltip + DESIGN.md tokens)", () => {
  it("renders floating tooltip content with Give semantic tokens and 150ms opacity transition when open", () => {
    act(() => {
      root.render(
        createElement(
          TooltipProvider,
          { delayDuration: 0 } as ComponentProps<typeof TooltipProvider>,
          createElement(
            Tooltip,
            { defaultOpen: true },
            createElement(
              TooltipTrigger,
              { asChild: true },
              createElement("button", { type: "button" }, "Thông tin phí")
            ),
            createElement(TooltipContent, { className: "px-4" }, "Give không thu phí nền tảng.")
          )
        )
      )
    })

    const content = document.body.querySelector<HTMLElement>('[data-slot="tooltip-content"]')!
    expect(content).not.toBeNull()
    expect(content.textContent).toContain("Give không thu phí nền tảng.")
    expect(content.className).toContain("floating-surface")
    expect(content.className).toContain("max-h-[calc(100dvh-6rem)]")
    expect(content.className).toContain("bg-raised")
    expect(content.className).toContain("text-fg")
    expect(content.className).toContain("border-border")
    expect(content.className).toContain("shadow-float")
    expect(content.className).toContain("transition-opacity")
    expect(content.className).toContain("duration-150")
    expect(content.className).toContain("[transition-behavior:allow-discrete]")
    expect(content.className).toContain("motion-reduce:transition-none")
    expect(content.className).toContain("motion-reduce:animate-none")
    expect(content.className).toContain("print:hidden")
    // cn() resolves px-3 vs px-4 cleanly.
    expect(content.className).toContain("px-4")
    expect(content.className).not.toContain("px-3")
    // DESIGN.md 10: no scale/lift animations.
    expect(content.className).not.toContain("scale-")
    expect(content.className).not.toContain("translate-")

    // Accessible role="tooltip" rendered by Radix.
    const tooltipRole = document.body.querySelector('[role="tooltip"]')
    expect(tooltipRole).not.toBeNull()
    expect(tooltipRole?.textContent).toBe("Give không thu phí nền tảng.")
  })

  it("stays unmounted when closed by default and opens on controlled state change", () => {
    const renderControlled = (open: boolean) => {
      act(() => {
        root.render(
          createElement(
            TooltipProvider,
            { delayDuration: 0 } as ComponentProps<typeof TooltipProvider>,
            createElement(
              Tooltip,
              { open },
              createElement(TooltipTrigger, { type: "button" }, "Chi tiết"),
              createElement(TooltipContent, null, "Nội dung hướng dẫn")
            )
          )
        )
      })
    }

    renderControlled(false)
    expect(document.body.querySelector('[data-slot="tooltip-content"]')).toBeNull()

    renderControlled(true)
    const content = document.body.querySelector('[data-slot="tooltip-content"]')
    expect(content).not.toBeNull()
    expect(content?.textContent).toContain("Nội dung hướng dẫn")
  })
})
