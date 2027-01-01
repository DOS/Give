// @vitest-environment happy-dom
import { readFileSync } from "node:fs"
import { dirname, resolve } from "node:path"
import { fileURLToPath } from "node:url"

import { Window } from "happy-dom"
import { ViewTransition, createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it, vi } from "vitest"

import nextConfig from "../../../next.config"
import { ReadingProgress } from "./ReadingProgress"

vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: { href: string; children: unknown }) =>
    createElement("a", { href, ...rest }, children as never),
}))

const { SegmentedNav, TabNav, tabIndicatorTransitionName } = await import("@/components/ui/Tabs")

const HERE = dirname(fileURLToPath(import.meta.url))
const GLOBALS_CSS = readFileSync(resolve(HERE, "../../app/globals.css"), "utf8")
const READING_PROGRESS_SRC = readFileSync(resolve(HERE, "ReadingProgress.tsx"), "utf8")
const SITE_HEADER_SRC = readFileSync(resolve(HERE, "SiteHeader.tsx"), "utf8")
const EMBED_PAGE_SRC = readFileSync(resolve(HERE, "../../app/embed/[slug]/(widget)/page.tsx"), "utf8")

describe("ReadingProgress Server Component & pure-CSS hairline (DOS/Give#759)", () => {
  it("renders a decorative 2px print-hidden primary hairline with zero client JS", () => {
    expect(READING_PROGRESS_SRC).not.toMatch(/["']use client["']/)
    expect(SITE_HEADER_SRC).not.toMatch(/["']use client["']/)

    const html = renderToStaticMarkup(createElement(ReadingProgress, { className: "z-10" }))
    const doc = new Window().document
    doc.body.innerHTML = html

    const root = doc.querySelector("[data-reading-progress]")
    expect(root).not.toBeNull()
    expect(root?.getAttribute("aria-hidden")).toBe("true")
    expect(root?.className.split(/\s+/)).toEqual(
      expect.arrayContaining([
        "pointer-events-none",
        "absolute",
        "inset-x-0",
        "bottom-0",
        "h-0.5",
        "overflow-hidden",
        "print:hidden",
        "z-10",
      ])
    )

    const bar = root?.querySelector("[data-reading-progress-bar]")
    expect(bar).not.toBeNull()
    expect(bar?.className.split(/\s+/)).toEqual(
      expect.arrayContaining(["reading-progress-bar", "block", "h-full", "w-full", "origin-left", "bg-primary"])
    )
  })
})

describe("Next.js 16.5 + React 19.3 ViewTransition & scroll-driven CSS guards (DOS/Give#759)", () => {
  it("exports React 19 ViewTransition and keeps next.config.ts schema-valid on Next.js 16.5", () => {
    expect(ViewTransition).toBeDefined()
    expect(nextConfig.experimental?.serverActions).toEqual({ bodySizeLimit: "4.5mb" })
    // Next.js 16.3+ runs App Router ViewTransition natively and rejects removed experimental.viewTransition.
    expect("viewTransition" in (nextConfig.experimental ?? {})).toBe(false)
  })

  it("gates scroll-driven animations behind @supports (animation-timeline: scroll()) and disables motion in reduced-motion & print", () => {
    expect(GLOBALS_CSS).toContain("::view-transition {\n  pointer-events: none;\n}")
    expect(GLOBALS_CSS).toContain("::view-transition-group(.give-cover-morph)")
    expect(GLOBALS_CSS).toContain("::view-transition-group(.give-tab-indicator)")
    expect(GLOBALS_CSS).toContain("animation-duration: var(--duration-base);")
    expect(GLOBALS_CSS).toContain("animation-timing-function: var(--ease-out-quart);")

    // Default fallback when scroll-driven animations are unsupported or timeline is inactive:
    expect(GLOBALS_CSS).toMatch(/\.reading-progress-bar\s*\{[\s\S]*?opacity:\s*0;[\s\S]*?transform:\s*scaleX\(0\);/)

    // Progressive enhancement strictly inside @supports (animation-timeline: scroll()),
    // with `animation` declared BEFORE `animation-timeline: scroll(root)` so shorthand never resets timeline.
    expect(GLOBALS_CSS).toContain("@supports (animation-timeline: scroll())")
    const headerRule = GLOBALS_CSS.match(/\.site-header-scroll\s*\{[^}]*\}/)?.[0] ?? ""
    expect(headerRule).toContain("animation: give-header-scroll linear both;")
    expect(headerRule).toContain("animation-timeline: scroll(root);")
    expect(headerRule).toContain("animation-range: 0px 32px;")
    expect(headerRule.indexOf("animation:")).toBeLessThan(headerRule.indexOf("animation-timeline:"))

    const barRule =
      GLOBALS_CSS.slice(GLOBALS_CSS.indexOf("@supports (animation-timeline: scroll())")).match(
        /\.reading-progress-bar\s*\{[^}]*\}/
      )?.[0] ?? ""
    expect(barRule).toContain("animation: give-reading-progress linear both;")
    expect(barRule).toContain("animation-timeline: scroll(root);")
    expect(barRule.indexOf("animation:")).toBeLessThan(barRule.indexOf("animation-timeline:"))

    // Reduced-motion & print hard disables:
    expect(GLOBALS_CSS).toContain("::view-transition-group(*)")
    expect(GLOBALS_CSS).toContain("::view-transition-old(*)")
    expect(GLOBALS_CSS).toContain("::view-transition-new(*)")
    expect(GLOBALS_CSS).toMatch(/@media \(prefers-reduced-motion: reduce\)[\s\S]*?\[data-reading-progress\]\s*\{/)
    expect(GLOBALS_CSS).toMatch(/@media print[\s\S]*?\[data-reading-progress\]/)
  })

  it("upgrades /embed/[slug] widget root to @container/card with inner 4px-grid responsive padding wrapper", () => {
    expect(EMBED_PAGE_SRC).toContain('"@container/card"')
    expect(EMBED_PAGE_SRC).toContain('"@sm/card:block"')
    expect(EMBED_PAGE_SRC).toContain('"flex min-w-0 flex-1 flex-col justify-between p-3"')
    expect(EMBED_PAGE_SRC).toContain('"@xs/card:p-4"')
    expect(EMBED_PAGE_SRC).not.toMatch(/\b(?:p|px|py|pt|pr|pb|pl|gap)-\d+\.5\b/)
    const articleOpenTag = EMBED_PAGE_SRC.match(/<article[\s\S]*?>/)?.[0] ?? ""
    expect(articleOpenTag).toContain('"@container/card"')
    expect(articleOpenTag).not.toContain("@xs/card:")
  })
})

describe("TabNav & SegmentedNav ViewTransition indicator uniqueness (DOS/Give#759)", () => {
  const items = [
    { href: "/chien-dich/be-an", label: "Câu chuyện", current: true },
    { href: "/chien-dich/be-an/sao-ke", label: "Sao kê", current: false, count: 8 },
  ]

  it("derives deterministic label-scoped ASCII CSS-ident names and never duplicates active indicator transitions", () => {
    const campaignTabsName = tabIndicatorTransitionName("Phần chiến dịch")
    const accountTabsName = tabIndicatorTransitionName("Trang của tôi")
    expect(campaignTabsName).toMatch(/^tab-indicator-phan-chien-dich-[a-z0-9]+$/)
    expect(accountTabsName).toMatch(/^tab-indicator-trang-cua-toi-[a-z0-9]+$/)
    expect(campaignTabsName).not.toBe(accountTabsName)

    const html = renderToStaticMarkup(createElement(TabNav, { label: "Phần chiến dịch", items }))
    const doc = new Window().document
    doc.body.innerHTML = html

    const indicators = [...doc.querySelectorAll("[data-tab-indicator]")]
    expect(indicators).toHaveLength(1)
    expect(indicators[0]?.getAttribute("data-view-transition")).toBe(campaignTabsName)
    expect(indicators[0]?.className).toContain("bg-primary")

    // Even if two items accidentally have current=true, only the first receives a ViewTransition name.
    const doubleCurrentHtml = renderToStaticMarkup(
      createElement(TabNav, {
        label: "Phần chiến dịch",
        items: items.map((item) => ({ ...item, current: true })),
      })
    )
    const doubleDoc = new Window().document
    doubleDoc.body.innerHTML = doubleCurrentHtml
    const namedIndicators = [...doubleDoc.querySelectorAll("[data-tab-indicator][data-view-transition]")]
    expect(namedIndicators).toHaveLength(1)

    // Explicit opt-out omits data-view-transition while keeping the visual active underline.
    const optedOutHtml = renderToStaticMarkup(
      createElement(TabNav, { label: "Phần chiến dịch", items, viewTransition: false })
    )
    const optedOutDoc = new Window().document
    optedOutDoc.body.innerHTML = optedOutHtml
    expect(optedOutDoc.querySelector("[data-tab-indicator]")).not.toBeNull()
    expect(optedOutDoc.querySelector("[data-view-transition]")).toBeNull()

    // SegmentedNav preserves smooth motion-safe transition and Wave 1B focus-visible:outline-solid.
    const segmentedHtml = renderToStaticMarkup(createElement(SegmentedNav, { label: "Hình thức", items }))
    expect(segmentedHtml).toContain("motion-safe:transition-[background-color,color,box-shadow]")
    expect(segmentedHtml).toContain("focus-visible:outline-solid")
  })
})
