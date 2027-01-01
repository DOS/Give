// @vitest-environment happy-dom
import { act, createElement } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { PrintStatementButton } from "./PrintStatementButton"

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined
}

let container: HTMLDivElement
let root: Root

beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  container = document.createElement("div")
  document.body.appendChild(container)
  root = createRoot(container)
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
  vi.restoreAllMocks()
})

describe("PrintStatementButton (DOS/Give#336, #768)", () => {
  it("renders a print:hidden secondary sm button with 'In / Lưu PDF A4' label and calls window.print on click", async () => {
    const printSpy = vi.fn()
    Object.defineProperty(window, "print", { value: printSpy, configurable: true })

    await act(async () => {
      root.render(createElement(PrintStatementButton))
    })

    const button = container.querySelector("button")!
    expect(button).not.toBeNull()
    expect(button.getAttribute("type")).toBe("button")
    expect(button.getAttribute("aria-label")).toBe("In / Lưu PDF A4 — sao kê công khai")
    expect(button.getAttribute("aria-label")?.startsWith(button.textContent ?? "")).toBe(true)
    expect(button.className).toContain("btn-secondary")
    expect(button.className).toContain("min-h-9")
    expect(button.className).toContain("print:hidden")
    expect(button.textContent).toBe("In / Lưu PDF A4")

    await act(async () => {
      button.click()
    })

    expect(printSpy).toHaveBeenCalledTimes(1)
  })

  it("does not throw if window.print is unavailable in the browser environment", async () => {
    Object.defineProperty(window, "print", { value: undefined, configurable: true })

    await act(async () => {
      root.render(createElement(PrintStatementButton))
    })

    const button = container.querySelector("button")!
    await expect(
      act(async () => {
        button.click()
      })
    ).resolves.not.toThrow()
  })

  it("closes an enclosing details[data-dropdown] menu before printing when rendered as a menuItem (DOS/Give#1052)", async () => {
    const printSpy = vi.fn()
    Object.defineProperty(window, "print", { value: printSpy, configurable: true })

    await act(async () => {
      root.render(
        createElement(
          "details",
          { "data-dropdown": "", open: true },
          createElement("summary", null, "Xuất & in sao kê"),
          createElement(PrintStatementButton, { menuItem: true })
        )
      )
    })

    const details = container.querySelector("details")!
    const button = container.querySelector("button")!
    expect(details.open).toBe(true)
    expect(button.className).toContain("min-h-11")
    expect(button.className).toContain("focus-visible:-outline-offset-4")
    expect(button.className).not.toContain("btn-secondary")

    await act(async () => {
      button.click()
    })

    expect(details.open).toBe(false)
    expect(printSpy).toHaveBeenCalledTimes(1)
  })

  it("strips ?q= from URL during window.print() and restores on afterprint (DOS/Give#1788)", async () => {
    window.history.replaceState(null, "", "/chien-dich/nuoc-sach/sao-ke?filter=out&q=0912345678")
    let urlDuringPrint = ""
    Object.defineProperty(window, "print", {
      value: () => {
        urlDuringPrint = `${window.location.pathname}${window.location.search}`
      },
      configurable: true,
      writable: true,
    })

    await act(async () => {
      root.render(createElement(PrintStatementButton))
    })

    const button = container.querySelector("button")!
    await act(async () => {
      button.click()
    })

    expect(urlDuringPrint).toBe("/chien-dich/nuoc-sach/sao-ke?filter=out")
    window.dispatchEvent(new Event("afterprint"))
    expect(`${window.location.pathname}${window.location.search}`).toBe(
      "/chien-dich/nuoc-sach/sao-ke?filter=out&q=0912345678"
    )
    window.history.replaceState(null, "", "/")
  })
})
