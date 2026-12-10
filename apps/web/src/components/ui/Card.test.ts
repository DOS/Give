// @vitest-environment happy-dom
import { act, createElement } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it } from "vitest"

import { installRadixDomPolyfills } from "@/test-utils/radix-dom"

import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "./Card"
import { Skeleton, SkeletonList } from "./Skeleton"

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

describe("Card (DESIGN.md 2.4 & 5)", () => {
  it("preserves legacy Card({ className, children }) compatibility and merges padding overrides", () => {
    act(() => {
      root.render(createElement(Card, { className: "p-8" }, "Nội dung thẻ"))
    })

    const card = container.querySelector<HTMLDivElement>('[data-slot="card"]')!
    expect(card.className).toContain("card")
    expect(card.className).toContain("p-8")
    expect(card.className).not.toContain("p-4")
    expect(card.textContent).toBe("Nội dung thẻ")
  })

  it("composes CardHeader, CardTitle, CardDescription, CardContent, and CardFooter cleanly", () => {
    act(() => {
      root.render(
        createElement(
          Card,
          null,
          createElement(
            CardHeader,
            null,
            createElement(CardTitle, { as: "h2" }, "Sao kê minh bạch"),
            createElement(CardDescription, null, "Cập nhật tự động từ ngân hàng.")
          ),
          createElement(CardContent, null, createElement("p", null, "Tổng thu: 125.000.000 ₫")),
          createElement(CardFooter, null, createElement("a", { href: "/statement" }, "Xem sao kê"))
        )
      )
    })

    const card = container.querySelector('[data-slot="card"]')!
    expect(card.className).toContain("card")
    expect(card.className).toContain("p-4")
    expect(card.className).toContain("sm:p-6")

    const title = card.querySelector("h2[data-slot='card-title']")!
    expect(title).not.toBeNull()
    expect(title.className).toContain("text-h3")
    expect(title.className).toContain("text-fg")
    expect(title.textContent).toBe("Sao kê minh bạch")

    const desc = card.querySelector("p[data-slot='card-description']")!
    expect(desc.className).toContain("text-sm")
    expect(desc.className).toContain("text-muted")

    const content = card.querySelector('[data-slot="card-content"]')!
    expect(content.className).toContain("min-w-0")

    const footer = card.querySelector('[data-slot="card-footer"]')!
    expect(footer.className).toContain("mt-4")
    expect(footer.textContent).toBe("Xem sao kê")
  })

  it("defaults CardTitle to <h3>", () => {
    act(() => {
      root.render(createElement(Card, null, createElement(CardTitle, null, "Tiêu đề mặc định")))
    })
    expect(container.querySelector("h3[data-slot='card-title']")?.textContent).toBe("Tiêu đề mặc định")
  })
})

describe("Skeleton & SkeletonList", () => {
  it("renders aria-hidden Skeleton with reduced-motion safety and accessible SkeletonList status", () => {
    act(() => {
      root.render(
        createElement(
          "div",
          null,
          createElement(Skeleton, { className: "h-6 w-24" }),
          createElement(SkeletonList, { rows: 2, label: "Đang tải danh sách…" })
        )
      )
    })

    const single = container.querySelector<HTMLDivElement>('[data-slot="skeleton"]')!
    expect(single.getAttribute("aria-hidden")).toBe("true")
    expect(single.className).toContain("bg-surface")
    expect(single.className).toContain("motion-reduce:animate-none")
    expect(single.className).toContain("h-6")

    const list = container.querySelector<HTMLDivElement>('[data-slot="skeleton-list"]')!
    expect(list.getAttribute("role")).toBe("status")
    expect(list.querySelector(".sr-only")?.textContent).toBe("Đang tải danh sách…")
    expect(list.querySelectorAll(":scope > div")).toHaveLength(2)
  })
})
