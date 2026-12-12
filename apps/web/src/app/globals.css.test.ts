import { readFileSync } from "node:fs"

import { describe, expect, it } from "vitest"

describe("globals.css modern-web-guidance Baseline typography & scrollbar stability (DOS/Give#602)", () => {
  const css = readFileSync(new URL("./globals.css", import.meta.url), "utf8")

  it("preserves semantic-only token lock (--color-*: initial) and sticky-safe overflow-x: clip", () => {
    expect(css).toContain("--color-*: initial;")

    const htmlMatch = css.match(/@layer\s+base\s*\{[\s\S]*?html\s*\{([\s\S]*?)\}/)
    expect(htmlMatch).not.toBeNull()
    expect(htmlMatch![1]).toContain("overflow-x: clip;")
    expect(htmlMatch![1]).toContain("scrollbar-gutter: stable;")
    expect(htmlMatch![1]).not.toContain("overflow-x: hidden")

    const bodyMatch = css.match(/@layer\s+base\s*\{[\s\S]*?\bbody\s*\{([\s\S]*?)\}/)
    expect(bodyMatch).not.toBeNull()
    expect(bodyMatch![1]).toContain("overflow-x: clip;")
    expect(bodyMatch![1]).toContain("overflow-wrap: break-word;")
    expect(bodyMatch![1]).not.toContain("overflow-x: hidden")
  })

  it("applies text-wrap: balance across h1-h6 and text-wrap: pretty on p, blockquote", () => {
    const headingsMatch = css.match(/@layer\s+base\s*\{[\s\S]*?h1,\s*h2,\s*h3,\s*h4,\s*h5,\s*h6\s*\{([\s\S]*?)\}/)
    expect(headingsMatch).not.toBeNull()
    expect(headingsMatch![1]).toContain("text-wrap: balance;")

    const copyMatch = css.match(/@layer\s+base\s*\{[\s\S]*?p,\s*blockquote\s*\{([\s\S]*?)\}/)
    expect(copyMatch).not.toBeNull()
    expect(copyMatch![1]).toContain("text-wrap: pretty;")
  })
})
