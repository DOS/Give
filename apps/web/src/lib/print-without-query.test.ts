// @vitest-environment happy-dom
import { readFileSync } from "node:fs"
import { dirname, resolve } from "node:path"
import { fileURLToPath } from "node:url"

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { printWithoutQueryParam } from "./print-without-query"

const RAW_PALETTE_CLASS =
  /\b(?:bg|text|border|outline|ring)-(?:white|black|(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-\d{2,3})\b/

let originalPrintDescriptor: PropertyDescriptor | undefined

beforeEach(() => {
  originalPrintDescriptor = Object.getOwnPropertyDescriptor(window, "print")
  window.history.replaceState(null, "", "/")
})

afterEach(() => {
  vi.restoreAllMocks()
  window.dispatchEvent(new Event("afterprint"))
  window.history.replaceState(null, "", "/")
  if (originalPrintDescriptor) {
    Object.defineProperty(window, "print", originalPrintDescriptor)
  } else {
    Reflect.deleteProperty(window, "print")
  }
  Reflect.deleteProperty(window, "gtag")
  Reflect.deleteProperty(window, "dataLayer")
  window.localStorage.clear()
  window.sessionStorage.clear()
})

describe("printWithoutQueryParam (DOS/Give#1788)", () => {
  it("strips ?q= before window.print() while preserving other params, hash, and history.state, then restores on afterprint", () => {
    const savedState = { tab: "accounts", marker: 1 }
    window.history.replaceState(savedState, "", "/admin/accounts?status=pending&q=0912345678&sort=oldest#results")

    let urlDuringPrint = ""
    const printSpy = vi.fn(() => {
      urlDuringPrint = `${window.location.pathname}${window.location.search}${window.location.hash}`
    })
    Object.defineProperty(window, "print", { value: printSpy, configurable: true, writable: true })

    printWithoutQueryParam()

    expect(printSpy).toHaveBeenCalledTimes(1)
    expect(urlDuringPrint).toBe("/admin/accounts?status=pending&sort=oldest#results")
    expect(urlDuringPrint).not.toContain("0912345678")
    expect(`${window.location.pathname}${window.location.search}${window.location.hash}`).toBe(
      "/admin/accounts?status=pending&sort=oldest#results"
    )

    window.dispatchEvent(new Event("afterprint"))

    expect(`${window.location.pathname}${window.location.search}${window.location.hash}`).toBe(
      "/admin/accounts?status=pending&q=0912345678&sort=oldest#results"
    )
    expect(window.history.state).toEqual(savedState)
  })

  it("removes all duplicate q params and leaves empty search clean", () => {
    window.history.replaceState(null, "", "/admin/reports?q=0912345678&q=lan%40example.vn")
    let urlDuringPrint = ""
    Object.defineProperty(window, "print", {
      value: () => {
        urlDuringPrint = `${window.location.pathname}${window.location.search}${window.location.hash}`
      },
      configurable: true,
      writable: true,
    })

    printWithoutQueryParam()
    expect(urlDuringPrint).toBe("/admin/reports")
    window.dispatchEvent(new Event("afterprint"))
    expect(`${window.location.pathname}${window.location.search}${window.location.hash}`).toBe(
      "/admin/reports?q=0912345678&q=lan%40example.vn"
    )
  })

  it("does not touch history or add afterprint listeners when ?q= is absent", () => {
    window.history.replaceState(null, "", "/admin/accounts?status=pending")
    const replaceSpy = vi.spyOn(window.history, "replaceState")
    const addListenerSpy = vi.spyOn(window, "addEventListener")
    const printSpy = vi.fn()
    Object.defineProperty(window, "print", { value: printSpy, configurable: true, writable: true })

    printWithoutQueryParam()

    expect(printSpy).toHaveBeenCalledTimes(1)
    expect(replaceSpy).not.toHaveBeenCalled()
    expect(addListenerSpy).not.toHaveBeenCalledWith("afterprint", expect.any(Function), expect.anything())
  })

  it("does not lose originalHref or leak duplicate listeners on rapid repeated calls before afterprint", () => {
    window.history.replaceState(null, "", "/admin/refunds?aging=overdue&q=0912345678")
    const addListenerSpy = vi.spyOn(window, "addEventListener")
    const printSpy = vi.fn()
    Object.defineProperty(window, "print", { value: printSpy, configurable: true, writable: true })

    printWithoutQueryParam()
    printWithoutQueryParam()

    expect(printSpy).toHaveBeenCalledTimes(2)
    expect(addListenerSpy.mock.calls.filter(([event]) => event === "afterprint")).toHaveLength(1)

    window.dispatchEvent(new Event("afterprint"))
    expect(`${window.location.pathname}${window.location.search}`).toBe("/admin/refunds?aging=overdue&q=0912345678")
  })

  it("does not clobber a new URL if the user navigates before afterprint fires", () => {
    window.history.replaceState(null, "", "/admin/accounts?q=0912345678")
    Object.defineProperty(window, "print", { value: vi.fn(), configurable: true, writable: true })

    printWithoutQueryParam()
    window.history.replaceState(null, "", "/admin/reports?triage=urgent")
    window.dispatchEvent(new Event("afterprint"))

    expect(`${window.location.pathname}${window.location.search}`).toBe("/admin/reports?triage=urgent")
  })

  it("detaches stale listener and strips ?q= on a new page when previous afterprint never fired", () => {
    window.history.replaceState(null, "", "/admin/accounts?q=0912345678")
    let capturedDuringSecondPrint = ""
    Object.defineProperty(window, "print", {
      value: () => {
        capturedDuringSecondPrint = `${window.location.pathname}${window.location.search}`
      },
      configurable: true,
      writable: true,
    })

    printWithoutQueryParam()
    window.history.replaceState(null, "", "/admin/reports?q=0987654321")
    printWithoutQueryParam()

    expect(capturedDuringSecondPrint).toBe("/admin/reports")
    window.dispatchEvent(new Event("afterprint"))
    expect(`${window.location.pathname}${window.location.search}`).toBe("/admin/reports?q=0987654321")
  })

  it("restores URL and detaches listener when window.print() throws synchronously", () => {
    window.history.replaceState(null, "", "/admin/unmatched?status=unmatched&q=0912345678")
    const removeListenerSpy = vi.spyOn(window, "removeEventListener")
    Object.defineProperty(window, "print", {
      value: () => {
        throw new Error("print dialog failed")
      },
      configurable: true,
      writable: true,
    })

    expect(() => printWithoutQueryParam()).toThrow("print dialog failed")
    expect(`${window.location.pathname}${window.location.search}`).toBe(
      "/admin/unmatched?status=unmatched&q=0912345678"
    )
    expect(removeListenerSpy).toHaveBeenCalledWith("afterprint", expect.any(Function))
  })

  it("still calls window.print() safely if history.replaceState throws", () => {
    window.history.replaceState(null, "", "/admin/accounts?q=0912345678")
    vi.spyOn(window.history, "replaceState").mockImplementation(() => {
      throw new Error("SecurityError")
    })
    const printSpy = vi.fn()
    Object.defineProperty(window, "print", { value: printSpy, configurable: true, writable: true })

    expect(() => printWithoutQueryParam()).not.toThrow()
    expect(printSpy).toHaveBeenCalledTimes(1)
  })

  it("keeps source strictly client-safe with zero analytics, storage, cookies, network, lookbehinds, or em-dashes", () => {
    const dir = dirname(fileURLToPath(import.meta.url))
    const src = readFileSync(resolve(dir, "print-without-query.ts"), "utf8")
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
