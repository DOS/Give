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

  it("equips @utility field with :user-invalid, aria-invalid danger states and motion-reduce parity (DOS/Give#676)", () => {
    const fieldMatch = css.match(/@utility\s+field\s*\{([\s\S]*?)\}/)
    expect(fieldMatch).not.toBeNull()
    const body = fieldMatch![1]

    expect(body).toContain("min-h-11")
    expect(body).toContain("transition-colors")
    expect(body).toContain("duration-150")
    expect(body).toContain("aria-invalid:border-danger")
    expect(body).toContain("aria-invalid:focus:border-danger")
    expect(body).toContain("aria-invalid:focus:ring-danger")
    expect(body).toContain("user-invalid:border-danger")
    expect(body).toContain("user-invalid:focus:border-danger")
    expect(body).toContain("user-invalid:focus:ring-danger")
    expect(body).toContain("motion-reduce:transition-none")
    // Never apply premature :invalid styling (validate-input-after-interaction).
    expect(body).not.toMatch(/(?<![a-z-])invalid:/)
  })
})
