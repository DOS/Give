import { describe, expect, it } from "vitest"

import { cn } from "./utils"

describe("cn", () => {
  it("joins conditional and array inputs like clsx", () => {
    expect(cn("px-4", false && "hidden", undefined, null, ["py-2", { "font-semibold": true, italic: false }])).toBe(
      "px-4 py-2 font-semibold"
    )
  })

  it("deduplicates standard conflicting Tailwind utilities with last-write-wins", () => {
    expect(cn("px-4 py-2", "px-6")).toBe("py-2 px-6")
    expect(cn("bg-bg text-fg", "bg-surface")).toBe("text-fg bg-surface")
    expect(cn("rounded-sm", "rounded-md")).toBe("rounded-md")
  })

  it("preserves Give custom typography tokens when merged with semantic text-color tokens", () => {
    expect(cn("text-h2 text-fg", "text-muted")).toBe("text-h2 text-muted")
    expect(cn("text-h1 text-fg", "text-primary")).toBe("text-h1 text-primary")
    expect(cn("text-h3 text-muted", "text-danger")).toBe("text-h3 text-danger")
    expect(cn("text-display text-fg", "text-accent")).toBe("text-display text-accent")
    expect(cn("text-figure text-fg", "text-primary")).toBe("text-figure text-primary")
    expect(cn("text-h1-phone sm:text-h1 text-fg", "text-muted")).toBe("text-h1-phone sm:text-h1 text-muted")
    expect(cn("text-display-phone sm:text-display text-fg", "text-primary-fg")).toBe(
      "text-display-phone sm:text-display text-primary-fg"
    )
  })

  it("resolves conflicts between Give custom typography tokens and standard font-size tokens", () => {
    expect(cn("text-figure text-primary", "text-h1")).toBe("text-primary text-h1")
    expect(cn("text-base text-fg", "text-h2")).toBe("text-fg text-h2")
    expect(cn("text-h2 text-muted", "text-sm")).toBe("text-muted text-sm")
    expect(cn("text-display-phone", "text-h1-phone")).toBe("text-h1-phone")
  })

  it("preserves Give semantic text colors when typography changes", () => {
    expect(cn("text-fg text-h3", "text-h2")).toBe("text-fg text-h2")
    expect(cn("text-warning text-base", "text-figure")).toBe("text-warning text-figure")
  })

  it("resolves Give custom shadow-float against other box-shadow utilities without colliding with shadow colors", () => {
    expect(cn("shadow-float", "shadow-none")).toBe("shadow-none")
    expect(cn("shadow-none", "shadow-float")).toBe("shadow-float")
    expect(cn("shadow-float", "shadow-border")).toBe("shadow-float shadow-border")
  })
})
