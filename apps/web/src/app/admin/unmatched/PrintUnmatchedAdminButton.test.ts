// @vitest-environment happy-dom
import { readFileSync } from "node:fs"
import { dirname, resolve } from "node:path"
import { fileURLToPath } from "node:url"

import { act, createElement } from "react"
import { createRoot, type Root } from "react-dom/client"
import { renderToStaticMarkup } from "react-dom/server"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { PrintUnmatchedAdminButton } from "./PrintUnmatchedAdminButton"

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
    Reflect.deleteProperty(window, "print")
  }
  Reflect.deleteProperty(window, "gtag")
  Reflect.deleteProperty(window, "dataLayer")
  window.localStorage.clear()
  window.sessionStorage.clear()
  vi.restoreAllMocks()
})

describe("PrintUnmatchedAdminButton (DOS/Give#1751)", () => {
  it("renders a print:hidden secondary min-h-11 button with PrinterIcon and calls window.print on click", async () => {
    const printSpy = vi.fn()
    Object.defineProperty(window, "print", { value: printSpy, configurable: true, writable: true })

    await act(async () => {
      root.render(createElement(PrintUnmatchedAdminButton))
    })

    const button = container.querySelector<HTMLButtonElement>("button[data-print-unmatched-admin-button]")
    expect(button).not.toBeNull()
    expect(button?.getAttribute("type")).toBe("button")
    expect(button?.getAttribute("aria-label")).toBe("In / Lưu PDF hàng chờ giao dịch chưa khớp")
    expect(button?.getAttribute("aria-label")?.startsWith(button.textContent ?? "")).toBe(true)
    expect(button?.getAttribute("aria-label")).not.toContain("\u2014")
    expect(button?.className).toContain("btn-secondary")
    expect(button?.className).toContain("min-h-11")
    expect(button?.className).not.toContain("min-h-9")
    expect(button?.className).toContain("print:hidden")
    expect(button?.className).toContain("[&_svg]:shrink-0")
    expect(button?.className).not.toMatch(RAW_PALETTE_CLASS)
    expect(button?.textContent).toBe("In / Lưu PDF")
    expect(button?.textContent).not.toContain("\u2014")

    const icon = button?.querySelector("svg")
    expect(icon).not.toBeNull()
    expect(icon?.getAttribute("aria-hidden")).toBe("true")
    expect(icon?.getAttribute("width")).toBe("16")
    expect(icon?.getAttribute("height")).toBe("16")

    await act(async () => {
      button?.click()
    })

    expect(printSpy).toHaveBeenCalledTimes(1)
  })

  it("renders cleanly during SSR with expected attributes and classes", () => {
    const html = renderToStaticMarkup(createElement(PrintUnmatchedAdminButton))
    expect(html).toContain('data-print-unmatched-admin-button=""')
    expect(html).toContain('type="button"')
    expect(html).toContain('aria-label="In / Lưu PDF hàng chờ giao dịch chưa khớp"')
    expect(html).toContain("min-h-11")
    expect(html).toContain("print:hidden")
    expect(html).toContain("[&amp;_svg]:shrink-0")
    expect(html).toContain("In / Lưu PDF")
    expect(html).not.toContain("\u2014")
    expect(html).not.toMatch(RAW_PALETTE_CLASS)
  })

  it("merges custom className cleanly while preserving min-h-11, print:hidden, and [&_svg]:shrink-0", async () => {
    await act(async () => {
      root.render(createElement(PrintUnmatchedAdminButton, { className: "custom-marker" }))
    })

    const button = container.querySelector<HTMLButtonElement>("button[data-print-unmatched-admin-button]")
    expect(button?.className).toContain("custom-marker")
    expect(button?.className).toContain("min-h-11")
    expect(button?.className).not.toContain("min-h-9")
    expect(button?.className).toContain("print:hidden")
    expect(button?.className).toContain("[&_svg]:shrink-0")
  })

  it("does not throw if window.print is unavailable or not a function", async () => {
    for (const invalidValue of [undefined, null, "not-a-fn"]) {
      Object.defineProperty(window, "print", { value: invalidValue, configurable: true, writable: true })

      await act(async () => {
        root.render(createElement(PrintUnmatchedAdminButton))
      })

      // React reports event-handler errors on window instead of rethrowing them,
      // so a rejected click() would never reach the test.
      const onError = vi.fn((event: Event) => event.preventDefault())
      window.addEventListener("error", onError)
      try {
        const button = container.querySelector<HTMLButtonElement>("button[data-print-unmatched-admin-button]")!
        await act(async () => {
          button.click()
        })
        expect(onError).not.toHaveBeenCalled()
      } finally {
        window.removeEventListener("error", onError)
      }
    }
  })

  it("triggers zero analytics, storage, cookie, or network side effects on click", async () => {
    const printSpy = vi.fn()
    const gtagSpy = vi.fn()
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("unexpected network request"))
    const localSetSpy = vi.spyOn(Storage.prototype, "setItem")
    window.gtag = gtagSpy
    Object.defineProperty(window, "print", { value: printSpy, configurable: true, writable: true })

    await act(async () => {
      root.render(createElement(PrintUnmatchedAdminButton))
    })

    const button = container.querySelector<HTMLButtonElement>("button[data-print-unmatched-admin-button]")!
    await act(async () => {
      button.click()
    })

    expect(printSpy).toHaveBeenCalledTimes(1)
    expect(gtagSpy).not.toHaveBeenCalled()
    expect(window.dataLayer).toBeUndefined()
    expect(fetchSpy).not.toHaveBeenCalled()
    expect(localSetSpy).not.toHaveBeenCalled()
    expect(window.localStorage.length).toBe(0)
    expect(window.sessionStorage.length).toBe(0)
    expect(document.cookie).toBe("")
  })

  it("strips ?q= from URL during window.print() and restores on afterprint (DOS/Give#1788)", async () => {
    window.history.replaceState(null, "", "/admin/unmatched?status=unmatched&q=0912345678")
    let urlDuringPrint = ""
    Object.defineProperty(window, "print", {
      value: () => {
        urlDuringPrint = `${window.location.pathname}${window.location.search}`
      },
      configurable: true,
      writable: true,
    })

    await act(async () => {
      root.render(createElement(PrintUnmatchedAdminButton))
    })

    const button = container.querySelector<HTMLButtonElement>("button[data-print-unmatched-admin-button]")!
    await act(async () => {
      button.click()
    })

    expect(urlDuringPrint).toBe("/admin/unmatched?status=unmatched")
    window.dispatchEvent(new Event("afterprint"))
    expect(`${window.location.pathname}${window.location.search}`).toBe(
      "/admin/unmatched?status=unmatched&q=0912345678"
    )
    window.history.replaceState(null, "", "/")
  })

  it("enforces zero raw Tailwind palette classes, zero em-dashes, zero lookbehinds, and zero side-effect imports", () => {
    const dir = dirname(fileURLToPath(import.meta.url))
    const src = readFileSync(resolve(dir, "PrintUnmatchedAdminButton.tsx"), "utf8")
    expect(src).not.toMatch(RAW_PALETTE_CLASS)
    expect(src).not.toContain("\u2014")
    expect(src).not.toMatch(/\(\?<[=!]/)
    expect(src).not.toMatch(/from\s+["']@\/lib\/analytics/)
    expect(src).not.toMatch(/from\s+["']@\/lib\/supabase/)
    expect(src).not.toMatch(/from\s+["']@\/server\//)
    expect(src).not.toContain("localStorage")
    expect(src).not.toContain("sessionStorage")
    expect(src).not.toContain("document.cookie")
    expect(src).not.toContain("fetch(")
  })
})
