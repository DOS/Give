// @vitest-environment happy-dom
import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it, vi } from "vitest"

import { ImageDropzoneScanner } from "./ImageDropzoneScanner"

function assertWrappedSmBadge(el: Element | undefined | null) {
  expect(el).toBeDefined()
  expect(el).not.toBeNull()
  const classes = el!.className.split(/\s+/)
  expect(classes).toEqual(
    expect.arrayContaining(["h-auto", "min-h-6", "py-0.5", "leading-snug", "max-w-full", "whitespace-normal"])
  )
  expect(classes).not.toContain("whitespace-nowrap")
}

describe("ImageDropzoneScanner mobile Badge wrap + min-w-0 (DOS/Give#1348)", () => {
  it("wraps the multi-word auto-scan badge inside a min-w-0 flex header", () => {
    const html = renderToStaticMarkup(
      createElement(ImageDropzoneScanner, {
        active: false,
        onScanComplete: vi.fn(),
        onSwitchToManual: vi.fn(),
      })
    )
    const host = document.createElement("div")
    host.innerHTML = html

    const badge = Array.from(host.querySelectorAll("span")).find((el) => el.textContent?.trim() === "Tự động quét ngay")
    assertWrappedSmBadge(badge)
    expect(badge!.parentElement?.className.split(/\s+/)).toEqual(
      expect.arrayContaining(["flex", "min-w-0", "flex-wrap"])
    )
  })
})
