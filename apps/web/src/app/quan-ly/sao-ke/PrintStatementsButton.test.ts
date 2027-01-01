// @vitest-environment happy-dom
import { act, createElement } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { PrintStatementsButton } from "./PrintStatementsButton"

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined
}

const RAW_PALETTE_CLASS =
  /\b(?:bg|text|border|outline|ring)-(?:white|black|(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-\d{2,3})\b/

let container: HTMLDivElement
let root: Root
let originalPrintDescriptor: PropertyDescriptor | undefined

beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  originalPrintDescriptor = Object.getOwnPropertyDescriptor(window, "print")
  container = document.createElement("div")
  document.body.appendChild(container)
  root = createRoot(container)
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
  if (originalPrintDescriptor) {
    Object.defineProperty(window, "print", originalPrintDescriptor)
  } else {
    delete (window as unknown as Record<string, unknown>).print
  }
  vi.restoreAllMocks()
})

describe("PrintStatementsButton (DOS/Give#1680)", () => {
  it("renders a print:hidden secondary button with min-h-11 touch target and PrinterIcon, and calls window.print on click", async () => {
    const printSpy = vi.fn()
    Object.defineProperty(window, "print", { value: printSpy, configurable: true })

    await act(async () => {
      root.render(createElement(PrintStatementsButton))
    })

    const button = container.querySelector("button")!
    expect(button).not.toBeNull()
    expect(button.getAttribute("type")).toBe("button")
    expect(button.getAttribute("aria-label")).toBe("In / Lưu PDF sao kê ngân hàng")
    expect(button.getAttribute("aria-label")?.startsWith(button.textContent ?? "")).toBe(true)
    expect(button.getAttribute("aria-label")).not.toContain("\u2014")
    expect(button.className).toContain("btn-secondary")
    expect(button.className).toContain("min-h-11")
    expect(button.className).toContain("print:hidden")
    expect(button.className).toContain("[&_svg]:shrink-0")
    expect(button.textContent).toBe("In / Lưu PDF")
    expect(button.textContent).not.toContain("\u2014")
    expect(button.className).not.toMatch(RAW_PALETTE_CLASS)

    const icon = button.querySelector("svg")
    expect(icon).not.toBeNull()
    expect(icon?.getAttribute("width")).toBe("16")
    expect(icon?.getAttribute("height")).toBe("16")
    expect(icon?.getAttribute("aria-hidden")).toBe("true")

    await act(async () => {
      button.click()
    })

    expect(printSpy).toHaveBeenCalledTimes(1)
  })

  it("does not throw if window.print is unavailable", async () => {
    Object.defineProperty(window, "print", { value: undefined, configurable: true })

    await act(async () => {
      root.render(createElement(PrintStatementsButton))
    })

    // React reports event-handler errors on window instead of rethrowing them,
    // so a rejected click() would never reach the test.
    const onError = vi.fn((event: Event) => event.preventDefault())
    window.addEventListener("error", onError)
    try {
      await act(async () => {
        container.querySelector("button")!.click()
      })
      expect(onError).not.toHaveBeenCalled()
    } finally {
      window.removeEventListener("error", onError)
    }
  })

  it("does not touch storage, analytics globals, or network when clicked", async () => {
    const printSpy = vi.fn()
    Object.defineProperty(window, "print", { value: printSpy, configurable: true })
    const fetchSpy = vi.spyOn(globalThis, "fetch")
    const localSetSpy = vi.spyOn(Storage.prototype, "setItem")
    const gtagSpy = vi.fn()
    ;(window as unknown as Record<string, unknown>).gtag = gtagSpy

    try {
      await act(async () => {
        root.render(createElement(PrintStatementsButton))
      })
      const button = container.querySelector("button")!
      await act(async () => {
        button.click()
      })

      expect(printSpy).toHaveBeenCalledTimes(1)
      expect(fetchSpy).not.toHaveBeenCalled()
      expect(localSetSpy).not.toHaveBeenCalled()
      expect(gtagSpy).not.toHaveBeenCalled()
    } finally {
      delete (window as unknown as Record<string, unknown>).gtag
    }
  })

  it("supports merging an optional className while preserving min-h-11 and print:hidden", async () => {
    await act(async () => {
      root.render(createElement(PrintStatementsButton, { className: "shrink-0" }))
    })

    const button = container.querySelector("button")!
    expect(button.className).toContain("shrink-0")
    expect(button.className).toContain("min-h-11")
    expect(button.className).toContain("print:hidden")
  })
})
