// @vitest-environment happy-dom
import { Dialog } from "radix-ui"
import { act, createElement } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it } from "vitest"

import { installRadixDomPolyfills } from "./radix-dom"

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined
}

describe("installRadixDomPolyfills", () => {
  let restorePolyfills: (() => void) | undefined
  let container: HTMLDivElement
  let root: Root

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
    restorePolyfills?.()
  })

  it("provides ResizeObserver, pointer capture, scrollIntoView, and matchMedia", () => {
    const observer = new ResizeObserver(() => {})
    observer.observe(container)
    observer.unobserve(container)
    observer.disconnect()

    expect(container.hasPointerCapture(1)).toBe(false)
    expect(() => container.setPointerCapture(1)).not.toThrow()
    expect(() => container.releasePointerCapture(1)).not.toThrow()
    expect(() => container.scrollIntoView()).not.toThrow()

    const mql = window.matchMedia("(prefers-reduced-motion: reduce)")
    expect(typeof mql.matches).toBe("boolean")
    expect(typeof mql.addEventListener).toBe("function")
    expect(typeof mql.removeEventListener).toBe("function")
  })

  it("restores patched globals when the cleanup callback runs", () => {
    restorePolyfills?.()

    const originalResizeObserver = Object.getOwnPropertyDescriptor(globalThis, "ResizeObserver")
    const originalHasPointerCapture = Object.getOwnPropertyDescriptor(Element.prototype, "hasPointerCapture")

    // Temporarily remove both APIs to verify install + restore round-trip.
    Object.defineProperty(globalThis, "ResizeObserver", { configurable: true, writable: true, value: undefined })
    Object.defineProperty(Element.prototype, "hasPointerCapture", {
      configurable: true,
      writable: true,
      value: undefined,
    })

    const cleanup = installRadixDomPolyfills({ forceMatchMedia: true })
    expect(typeof globalThis.ResizeObserver).toBe("function")
    expect(typeof Element.prototype.hasPointerCapture).toBe("function")
    expect(window.matchMedia("(min-width: 768px)").media).toBe("(min-width: 768px)")

    cleanup()
    expect(globalThis.ResizeObserver).toBeUndefined()
    expect(Element.prototype.hasPointerCapture).toBeUndefined()

    // Restore original happy-dom descriptors so afterEach/other tests remain clean.
    if (originalResizeObserver) {
      Object.defineProperty(globalThis, "ResizeObserver", originalResizeObserver)
    }
    if (originalHasPointerCapture) {
      Object.defineProperty(Element.prototype, "hasPointerCapture", originalHasPointerCapture)
    }
    restorePolyfills = undefined
  })

  it("mounts and opens a Radix UI Dialog cleanly under React 19 + happy-dom", () => {
    act(() => {
      root.render(
        createElement(
          Dialog.Root,
          { defaultOpen: true },
          createElement(
            Dialog.Portal,
            null,
            createElement(
              Dialog.Content,
              null,
              createElement(Dialog.Title, null, "Xác nhận"),
              createElement(Dialog.Description, null, "Kiểm tra Radix Dialog.")
            )
          )
        )
      )
    })

    const dialog = document.body.querySelector('[role="dialog"]')
    expect(dialog).not.toBeNull()
    expect(dialog?.textContent).toContain("Xác nhận")
  })
})
