// @vitest-environment happy-dom
import { readFileSync } from "node:fs"
import { dirname, resolve } from "node:path"
import { fileURLToPath } from "node:url"

import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it } from "vitest"

import { Skeleton, SkeletonList } from "./Skeleton"
import { Textarea } from "./Textarea"

const RAW_PALETTE_CLASS =
  /\b(?:bg|text|border|outline|ring)-(?:white|black|(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-\d{2,3})\b/

describe("Skeleton, Textarea & DESIGN.md v2 motion tokens (DOS/Give#750)", () => {
  it("renders calm editorial Skeleton shimmer with semantic bg-surface and reduced-motion/print safety", () => {
    const html = renderToStaticMarkup(
      createElement(
        "div",
        null,
        createElement(Skeleton, { className: "h-6 w-40" }),
        createElement(SkeletonList, { rows: 2, label: "Đang tải dữ liệu…" })
      )
    )

    const parsed = document.createElement("div")
    parsed.innerHTML = html

    const skeleton = parsed.querySelector<HTMLDivElement>('[data-slot="skeleton"]')!
    expect(skeleton).not.toBeNull()
    expect(skeleton.getAttribute("aria-hidden")).toBe("true")
    expect(skeleton.className).toContain("animate-shimmer")
    expect(skeleton.className).toContain("bg-surface")
    expect(skeleton.className).toContain("rounded")
    expect(skeleton.className).toContain("motion-reduce:animate-none")
    expect(skeleton.className).toContain("print:animate-none")
    expect(skeleton.className).not.toContain("animate-pulse")
    expect(skeleton.className).not.toMatch(RAW_PALETTE_CLASS)

    const list = parsed.querySelector<HTMLDivElement>('[data-slot="skeleton-list"]')!
    expect(list.getAttribute("role")).toBe("status")
    expect(list.querySelector(".sr-only")?.textContent).toBe("Đang tải dữ liệu…")
  })

  it("equips Textarea with progressive [field-sizing:content], bounded dvh max-height, and vertical resize", () => {
    const html = renderToStaticMarkup(createElement(Textarea, { id: "story", placeholder: "Nội dung chiến dịch…" }))

    const parsed = document.createElement("div")
    parsed.innerHTML = html
    const textarea = parsed.querySelector<HTMLTextAreaElement>('textarea[data-slot="textarea"]')!

    expect(textarea).not.toBeNull()
    expect(textarea.className).toContain("[field-sizing:content]")
    expect(textarea.className).toContain("max-h-[min(32rem,60dvh)]")
    expect(textarea.className).toContain("min-h-24")
    expect(textarea.className).toContain("resize-y")
  })

  it("defines DESIGN.md v2 motion tokens, disclosures, underlines, and shimmer in globals.css", () => {
    const cssPath = resolve(dirname(fileURLToPath(import.meta.url)), "../../app/globals.css")
    const css = readFileSync(cssPath, "utf8")

    expect(css).toContain("--ease-out-quart: cubic-bezier(0.25, 1, 0.5, 1);")
    expect(css).toContain("--ease-spring-subtle: linear(")
    expect(css).toContain("--duration-fast: 150ms;")
    expect(css).toContain("--duration-base: 220ms;")
    expect(css).toContain("--shadow-card-hover:")
    expect(css).toContain("scroll-padding-top: 5rem;")
    expect(css).toContain("scroll-behavior: smooth;")
    expect(css).toContain("@supports (interpolate-size: allow-keywords)")
    expect(css).toContain("details:not([data-dropdown])::details-content")
    expect(css).toContain("text-underline-offset: 0.2em;")
    expect(css).toContain("text-decoration-skip-ink: auto;")

    const shimmerMatch = css.match(/@utility\s+animate-shimmer\s*\{([\s\S]*?)\n\}/)
    expect(shimmerMatch).not.toBeNull()
    expect(shimmerMatch![1]).toContain("var(--surface)")
    expect(shimmerMatch![1]).toContain("var(--border)")
    expect(shimmerMatch![1]).toContain("give-shimmer")
    expect(shimmerMatch![1]).not.toMatch(/#[0-9a-fA-F]{3,8}/)

    expect(css).toContain("animation-duration: 0s !important;")
    expect(css).toContain("transition-duration: 0s !important;")
    expect(css).toContain("animation: none !important;")
    expect(css).toContain("transition: none !important;")
  })
})
