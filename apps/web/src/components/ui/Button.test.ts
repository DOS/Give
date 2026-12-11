// @vitest-environment happy-dom
import { act, createElement, type ComponentProps } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { installRadixDomPolyfills } from "@/test-utils/radix-dom"

import { Button, buttonClass, ButtonLink, buttonVariants, type ButtonSize, type ButtonVariant } from "./Button"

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
  vi.restoreAllMocks()
})

describe("Button (DESIGN.md 6, shadcn/ui cva + Radix Slot)", () => {
  it("computes buttonClass and buttonVariants for all variants, sizes, and full width", () => {
    const variants: ButtonVariant[] = ["primary", "secondary", "ghost", "danger"]
    for (const variant of variants) {
      expect(buttonClass({ variant })).toContain(`btn-${variant}`)
      expect(buttonVariants({ variant })).toContain(`btn-${variant}`)
    }

    const sizeExpectations: Record<ButtonSize, string[]> = {
      sm: ["min-h-9", "px-3", "text-sm"],
      md: ["btn-primary"],
      lg: ["min-h-13", "px-6"],
      icon: ["size-13", "shrink-0", "px-0"],
    }
    for (const [size, expected] of Object.entries(sizeExpectations) as [ButtonSize, string[]][]) {
      const cls = buttonClass({ size })
      for (const token of expected) {
        expect(cls).toContain(token)
      }
    }

    expect(buttonClass({ full: true })).toContain("w-full")
    expect(buttonClass({ full: false })).not.toContain("w-full")
    // cn() merges conflicting spacing classes cleanly.
    const merged = buttonClass({ size: "sm", className: "px-2" })
    expect(merged).toContain("px-2")
    expect(merged).not.toContain("px-3")
  })

  it("renders a native button with default type='button' and forwards clicks and submit type", () => {
    const onClick = vi.fn()
    act(() => {
      root.render(createElement(Button, { variant: "secondary", size: "sm", onClick }, "Hủy"))
    })
    const btn = container.querySelector<HTMLButtonElement>("button")!
    expect(btn.getAttribute("type")).toBe("button")
    expect(btn.getAttribute("data-slot")).toBe("button")
    expect(btn.className).toContain("btn-secondary")
    expect(btn.className).toContain("min-h-9")

    act(() => {
      btn.click()
    })
    expect(onClick).toHaveBeenCalledTimes(1)

    act(() => {
      root.render(createElement(Button, { type: "submit", variant: "danger", full: true }, "Xóa"))
    })
    expect(btn.getAttribute("type")).toBe("submit")
    expect(btn.className).toContain("btn-danger")
    expect(btn.className).toContain("w-full")
  })

  it("renders slotted child element via Radix Slot when asChild is true without injecting type='button' on links", () => {
    act(() => {
      root.render(
        createElement(
          Button,
          { asChild: true, variant: "ghost", size: "lg", className: "extra-cls" },
          createElement("a", { href: "/chien-dich", className: "child-cls" }, "Khám phá")
        )
      )
    })

    expect(container.querySelector("button")).toBeNull()
    const link = container.querySelector<HTMLAnchorElement>("a")!
    expect(link).not.toBeNull()
    expect(link.getAttribute("href")).toBe("/chien-dich")
    expect(link.getAttribute("type")).toBeNull()
    expect(link.getAttribute("data-slot")).toBe("button")
    expect(link.className).toContain("btn-ghost")
    expect(link.className).toContain("min-h-13")
    expect(link.className).toContain("extra-cls")
    expect(link.className).toContain("child-cls")
    expect(link.textContent).toBe("Khám phá")
  })

  it("renders ButtonLink with backward-compatible classes and href", () => {
    act(() => {
      root.render(
        createElement(
          ButtonLink,
          {
            href: "/tao-chien-dich",
            variant: "secondary",
            size: "sm",
            full: true,
            className: "max-sm:w-full",
          } as ComponentProps<typeof ButtonLink>,
          "Tạo chiến dịch"
        )
      )
    })

    const link = container.querySelector<HTMLAnchorElement>("a")!
    expect(link.getAttribute("href")).toBe("/tao-chien-dich")
    expect(link.getAttribute("data-slot")).toBe("button-link")
    expect(link.className).toContain("btn-secondary")
    expect(link.className).toContain("min-h-9")
    expect(link.className).toContain("w-full")
    expect(link.className).toContain("max-sm:w-full")
    expect(link.textContent).toBe("Tạo chiến dịch")
  })
})
