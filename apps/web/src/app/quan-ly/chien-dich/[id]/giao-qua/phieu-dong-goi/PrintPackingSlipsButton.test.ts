// @vitest-environment happy-dom
import { act, createElement } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it } from "vitest"

import { PrintPackingSlipsButton } from "./PrintPackingSlipsButton"

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined
}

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
  window.dispatchEvent(new Event("afterprint"))
  window.history.replaceState(null, "", "/")
  act(() => root.unmount())
  container.remove()
  if (originalPrintDescriptor) {
    Object.defineProperty(window, "print", originalPrintDescriptor)
  } else {
    Reflect.deleteProperty(window, "print")
  }
})

describe("PrintPackingSlipsButton (DOS/Give#1788)", () => {
  it("strips ?q= from URL during window.print() and restores on afterprint", async () => {
    window.history.replaceState(
      null,
      "",
      "/quan-ly/chien-dich/abc/giao-qua/phieu-dong-goi?tier=early&q=0912345678&page=1"
    )
    let urlDuringPrint = ""
    Object.defineProperty(window, "print", {
      value: () => {
        urlDuringPrint = `${window.location.pathname}${window.location.search}`
      },
      configurable: true,
      writable: true,
    })

    await act(async () => {
      root.render(createElement(PrintPackingSlipsButton))
    })

    const button = container.querySelector<HTMLButtonElement>("button")!
    await act(async () => {
      button.click()
    })

    expect(urlDuringPrint).toBe("/quan-ly/chien-dich/abc/giao-qua/phieu-dong-goi?tier=early&page=1")
    expect(urlDuringPrint).not.toContain("0912345678")
    window.dispatchEvent(new Event("afterprint"))
    expect(`${window.location.pathname}${window.location.search}`).toBe(
      "/quan-ly/chien-dich/abc/giao-qua/phieu-dong-goi?tier=early&q=0912345678&page=1"
    )
  })
})
