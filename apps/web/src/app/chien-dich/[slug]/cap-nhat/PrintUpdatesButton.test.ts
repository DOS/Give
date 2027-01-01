// @vitest-environment happy-dom
import { readFileSync } from "node:fs"
import { dirname, resolve } from "node:path"
import { fileURLToPath } from "node:url"

import { act, createElement } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { PrintUpdatesButton } from "./PrintUpdatesButton"

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined
}

let container: HTMLDivElement
let root: Root
let origPrint: Window["print"]

beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  origPrint = window.print
  container = document.createElement("div")
  document.body.appendChild(container)
  root = createRoot(container)
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
  Object.defineProperty(window, "print", { value: origPrint, configurable: true, writable: true })
  Reflect.deleteProperty(window, "gtag")
  Reflect.deleteProperty(window, "dataLayer")
  window.localStorage.clear()
  window.sessionStorage.clear()
  vi.restoreAllMocks()
})

describe("PrintUpdatesButton (DOS/Give#1678)", () => {
  it("renders a print:hidden secondary min-h-11 button with PrinterIcon and calls window.print on click", async () => {
    const printSpy = vi.fn()
    Object.defineProperty(window, "print", { value: printSpy, configurable: true, writable: true })

    await act(async () => {
      root.render(createElement(PrintUpdatesButton))
    })

    const button = container.querySelector<HTMLButtonElement>("button[data-print-updates-button]")
    expect(button).not.toBeNull()
    expect(button?.getAttribute("type")).toBe("button")
    expect(button?.getAttribute("aria-label")).toBe("In / Lưu PDF nhật ký cập nhật chiến dịch")
    expect(button?.getAttribute("aria-label")?.startsWith(button.textContent ?? "")).toBe(true)
    expect(button?.getAttribute("aria-label")).not.toContain("\u2014")
    expect(button?.className).toContain("btn-secondary")
    expect(button?.className).toContain("min-h-11")
    expect(button?.className).toContain("print:hidden")
    expect(button?.textContent).toBe("In / Lưu PDF")
    expect(button?.textContent).not.toContain("\u2014")

    const icon = button?.querySelector("svg")
    expect(icon).not.toBeNull()
    expect(icon?.getAttribute("aria-hidden")).toBe("true")

    await act(async () => {
      button?.click()
    })

    expect(printSpy).toHaveBeenCalledTimes(1)
  })

  it("merges custom className cleanly", async () => {
    await act(async () => {
      root.render(createElement(PrintUpdatesButton, { className: "custom-marker" }))
    })

    const button = container.querySelector<HTMLButtonElement>("button[data-print-updates-button]")
    expect(button?.className).toContain("custom-marker")
    expect(button?.className).toContain("min-h-11")
    expect(button?.className).toContain("print:hidden")
  })

  it("does not throw if window.print is unavailable or not a function", async () => {
    for (const invalidValue of [undefined, null, "not-a-fn"]) {
      Object.defineProperty(window, "print", { value: invalidValue, configurable: true, writable: true })

      await act(async () => {
        root.render(createElement(PrintUpdatesButton))
      })

      const button = container.querySelector<HTMLButtonElement>("button[data-print-updates-button]")!
      await expect(
        act(async () => {
          button.click()
        })
      ).resolves.not.toThrow()
    }
  })

  it("triggers zero analytics, storage, cookie, or network side effects on click", async () => {
    const printSpy = vi.fn()
    const gtagSpy = vi.fn()
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("unexpected network request"))
    window.gtag = gtagSpy
    Object.defineProperty(window, "print", { value: printSpy, configurable: true, writable: true })

    await act(async () => {
      root.render(createElement(PrintUpdatesButton))
    })

    const button = container.querySelector<HTMLButtonElement>("button[data-print-updates-button]")!
    await act(async () => {
      button.click()
    })

    expect(printSpy).toHaveBeenCalledTimes(1)
    expect(gtagSpy).not.toHaveBeenCalled()
    expect(window.dataLayer).toBeUndefined()
    expect(fetchSpy).not.toHaveBeenCalled()
    expect(window.localStorage.length).toBe(0)
    expect(window.sessionStorage.length).toBe(0)
    expect(document.cookie).toBe("")
  })

  it("enforces zero raw Tailwind palette classes, zero em-dashes, and zero side-effect imports", () => {
    const dir = dirname(fileURLToPath(import.meta.url))
    const src = readFileSync(resolve(dir, "PrintUpdatesButton.tsx"), "utf8")
    expect(src).not.toMatch(
      /\b(?:bg|text|border)-(?:white|black|gray|slate|zinc|neutral|stone|emerald|green|orange|amber|red)-/
    )
    expect(src).not.toContain("\u2014")
    expect(src).not.toMatch(/from\s+["']@\/lib\/analytics/)
    expect(src).not.toMatch(/from\s+["']@\/lib\/supabase/)
    expect(src).not.toMatch(/from\s+["']@\/server\//)
    expect(src).not.toContain("localStorage")
    expect(src).not.toContain("sessionStorage")
    expect(src).not.toContain("document.cookie")
    expect(src).not.toContain("fetch(")
  })
})
