// @vitest-environment happy-dom
import { act, createElement, type ComponentProps } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it } from "vitest"

import { installRadixDomPolyfills } from "@/test-utils/radix-dom"

import { Badge, badgeVariants, type BadgeTone } from "./Badge"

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

describe("Badge (DESIGN.md 4 & 6)", () => {
  it("supports all 6 semantic tones without raw Tailwind palette classes", () => {
    const toneClasses: Record<BadgeTone, string[]> = {
      neutral: ["bg-surface", "text-muted"],
      brand: ["bg-primary-soft", "text-primary"],
      accent: ["bg-accent-soft", "text-accent"],
      info: ["bg-surface", "text-fg"],
      warning: ["bg-warning-soft", "text-warning"],
      danger: ["bg-danger-soft", "text-danger"],
    }

    for (const [tone, expected] of Object.entries(toneClasses) as [BadgeTone, string[]][]) {
      const cls = badgeVariants({ tone })
      for (const token of expected) {
        expect(cls).toContain(token)
      }
      expect(cls).toContain("rounded")
      expect(cls).toContain("font-semibold")
    }
  })

  it("renders sm (24px / 12px) by default, md (28px / 14px), optional icon, and merges className", () => {
    act(() => {
      root.render(createElement(Badge, {} as ComponentProps<typeof Badge>, "Đang gây quỹ"))
    })
    const el = container.querySelector<HTMLSpanElement>("span")!
    expect(el.className).toContain("h-6")
    expect(el.className).toContain("px-2")
    expect(el.className).toContain("text-xs")
    expect(el.className).toContain("bg-surface")
    expect(el.textContent).toBe("Đang gây quỹ")

    act(() => {
      root.render(
        createElement(
          Badge,
          {
            tone: "accent",
            size: "md",
            icon: createElement("svg", { "aria-hidden": "true", "data-test-icon": "" }),
            className: "px-3",
          } as unknown as ComponentProps<typeof Badge>,
          "Dự án sáng tạo"
        )
      )
    })
    const updated = container.querySelector<HTMLSpanElement>("span")!
    expect(updated.className).toContain("h-7")
    expect(updated.className).toContain("text-sm")
    expect(updated.className).toContain("bg-accent-soft")
    expect(updated.className).toContain("text-accent")
    expect(updated.className).toContain("px-3")
    expect(updated.className).not.toContain("px-2.5")
    expect(updated.querySelector("[data-test-icon]")).not.toBeNull()
  })

  it("stays on one fixed-height line by default and grows inside its container with wrap (DOS/Give#1293, #1310)", () => {
    const classesOf = (props: Partial<ComponentProps<typeof Badge>>) => {
      act(() => {
        root.render(createElement(Badge, props as ComponentProps<typeof Badge>, "Khoản 2 Điều 17 NĐ 93/2021"))
      })
      return container.querySelector<HTMLSpanElement>("span")!.className.split(/\s+/)
    }

    const single = classesOf({})
    expect(single).toEqual(expect.arrayContaining(["h-6", "whitespace-nowrap"]))
    expect(single).not.toContain("whitespace-normal")
    expect(single).not.toContain("py-0.5")
    expect(single).not.toContain("leading-snug")

    const small = classesOf({ wrap: true })
    expect(small).toEqual(
      expect.arrayContaining([
        "h-auto",
        "min-h-6",
        "py-0.5",
        "text-xs",
        "leading-snug",
        "max-w-full",
        "whitespace-normal",
      ])
    )
    expect(small).not.toContain("h-6")
    expect(small).not.toContain("whitespace-nowrap")

    const medium = classesOf({ wrap: true, size: "md" })
    expect(medium).toEqual(expect.arrayContaining(["h-auto", "min-h-7", "py-0.75", "max-w-full", "whitespace-normal"]))
    expect(medium).not.toContain("h-7")
    expect(medium).not.toContain("whitespace-nowrap")
    expect(medium).not.toContain("py-0.5")
    expect(medium).not.toContain("leading-snug")
  })
})
