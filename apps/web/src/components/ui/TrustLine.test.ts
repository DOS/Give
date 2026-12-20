import { Window } from "happy-dom"
import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it, vi } from "vitest"

vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: { href: string; children: unknown }) =>
    createElement("a", { href, ...rest }, children as never),
}))

const { TrustLine, TRUST_LINE_COPY, TRUST_LINE_LEGAL_LABEL } = await import("./TrustLine")

const parser = new new Window().DOMParser()

function render(props?: { showLegalLink?: boolean; className?: string }) {
  const html = renderToStaticMarkup(createElement(TrustLine, props))
  const doc = parser.parseFromString(html, "text/html")
  return { html, doc }
}

describe("TrustLine (DOS/Give#1027)", () => {
  it("renders the canonical plain-Vietnamese trust copy with decorative shield icon and no legal link by default", () => {
    const { html, doc } = render()
    const el = doc.querySelector("[data-trust-line]")
    expect(el).not.toBeNull()
    expect(el?.tagName).toBe("P")
    // Keep icon anchored beside wrapping text on narrow mobile screens (no flex-wrap on outer container).
    expect(el?.className.split(/\s+/)).toEqual(expect.arrayContaining(["flex", "items-start", "gap-2"]))
    expect(el?.className.split(/\s+/)).not.toContain("flex-wrap")
    expect(el?.textContent).toContain(TRUST_LINE_COPY)
    expect(el?.querySelector("svg")?.getAttribute("aria-hidden")).toBe("true")
    expect(el?.querySelector("a")).toBeNull()
    expect(html).not.toContain("Nghị định 93")
    expect(html).not.toMatch(/\b(?:bg|text|border)-(?:white|black|gray|slate|zinc|neutral|stone|emerald|green|orange)-/)
  })

  it("renders one quiet Decree 93 link pointing to /minh-bach with single-line hit-area touch target when showLegalLink is true", () => {
    const { doc } = render({ showLegalLink: true, className: "mt-2" })
    const el = doc.querySelector("[data-trust-line]")
    expect(el?.className.split(/\s+/)).toContain("mt-2")
    const links = el?.querySelectorAll("a")
    expect(links).toHaveLength(1)
    expect(links?.[0].getAttribute("href")).toBe("/minh-bach")
    expect(links?.[0].textContent?.trim()).toBe(TRUST_LINE_LEGAL_LABEL)
    expect(links?.[0].className.split(/\s+/)).toEqual(expect.arrayContaining(["hit-area", "whitespace-nowrap"]))
  })
})
