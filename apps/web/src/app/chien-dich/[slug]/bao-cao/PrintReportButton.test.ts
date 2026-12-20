// @vitest-environment happy-dom
import { act, createElement } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { PrintReportButton } from "./PrintReportButton"

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined
}

let container: HTMLDivElement
let root: Root
let origPrint: Window["print"]

beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  origPrint = window.print
  window.location.href = "https://give.vn/chien-dich/xay-truong-ban-may/bao-cao"
  container = document.createElement("div")
  document.body.append(container)
  root = createRoot(container)
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
  Object.defineProperty(window, "print", { value: origPrint, configurable: true, writable: true })
  window.location.href = "https://give.vn/"
  Reflect.deleteProperty(window, "gtag")
  Reflect.deleteProperty(window, "dataLayer")
  vi.restoreAllMocks()
})

function renderButton() {
  act(() => {
    root.render(createElement(PrintReportButton))
  })
  return container.querySelector<HTMLButtonElement>("button")!
}

describe("PrintReportButton (DOS/Give#769)", () => {
  it("records strictly allowlisted report_print_click before calling window.print() with zero PII", () => {
    const order: string[] = []
    const gtagSpy = vi.fn(() => {
      order.push("gtag")
    })
    const printSpy = vi.fn(() => {
      order.push("print")
    })
    window.gtag = gtagSpy
    Object.defineProperty(window, "print", { value: printSpy, configurable: true, writable: true })

    const button = renderButton()
    expect(button.type).toBe("button")
    expect(button.textContent).toContain("In / Lưu hồ sơ PDF")

    act(() => {
      button.click()
    })

    expect(order).toEqual(["gtag", "print"])
    expect(gtagSpy).toHaveBeenCalledTimes(1)
    expect(gtagSpy).toHaveBeenCalledWith("event", "report_print_click", {
      doc_type: "decree93_report",
    })
    expect(JSON.stringify(gtagSpy.mock.calls)).not.toContain("xay-truong-ban-may")
    expect(printSpy).toHaveBeenCalledTimes(1)
  })

  it("suppresses GA4 event on restricted routes and still invokes window.print() when gtag is missing or throws", () => {
    const printSpy = vi.fn()
    Object.defineProperty(window, "print", { value: printSpy, configurable: true, writable: true })

    const button = renderButton()

    // 1. Missing window.gtag (Preview / Beta / dev)
    Reflect.deleteProperty(window, "gtag")
    act(() => {
      button.click()
    })
    expect(printSpy).toHaveBeenCalledTimes(1)
    expect(window.dataLayer).toBeUndefined()

    // 2. Restricted routes (/embed/*, /admin/*, /me/*, /auth/*)
    const gtagSpy = vi.fn()
    window.gtag = gtagSpy
    for (const restricted of [
      "https://give.vn/embed/chien-dich/xay-truong/bao-cao",
      "https://give.vn/admin/compliance",
      "https://give.vn/quan-ly/chien-dich",
      "https://give.vn/auth/callback",
    ]) {
      window.location.href = restricted
      act(() => {
        button.click()
      })
    }
    expect(gtagSpy).not.toHaveBeenCalled()
    expect(printSpy).toHaveBeenCalledTimes(5)

    // 3. Adblocker throwing inside window.gtag never prevents printing
    window.location.href = "https://give.vn/chien-dich/xay-truong/bao-cao"
    window.gtag = () => {
      throw new Error("Blocked by extension")
    }
    expect(() => {
      act(() => {
        button.click()
      })
    }).not.toThrow()
    expect(printSpy).toHaveBeenCalledTimes(6)
  })
})
