// @vitest-environment happy-dom
import { createElement } from "react"
import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { PrintCertificateButton } from "./PrintCertificateButton"

let container: HTMLDivElement
let root: Root

beforeEach(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  container = document.createElement("div")
  document.body.appendChild(container)
  root = createRoot(container)
})

afterEach(() => {
  act(() => {
    root.unmount()
  })
  container.remove()
  vi.restoreAllMocks()
})

describe("PrintCertificateButton (DOS/Give#902)", () => {
  it("triggers window.print() when clicking the print button", () => {
    const printSpy = vi.fn()
    Object.defineProperty(window, "print", { value: printSpy, configurable: true, writable: true })

    act(() => {
      root.render(
        createElement(PrintCertificateButton, {
          serverOrigin: "https://give.vn",
          certificatePath: "/chien-dich/xay-truong/doi-ung",
          statementPath: "/chien-dich/xay-truong/sao-ke",
          reportPath: "/chien-dich/xay-truong/bao-cao",
        })
      )
    })

    const printBtn = Array.from(container.querySelectorAll("button")).find((btn) =>
      btn.textContent?.includes("In / Lưu chứng nhận PDF (A4)")
    )
    expect(printBtn).toBeTruthy()

    act(() => {
      printBtn?.click()
    })
    expect(printSpy).toHaveBeenCalledTimes(1)
  })

  it("copies canonical verification URL resolved via resolveDisplayOrigin and announces status", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText },
      configurable: true,
    })

    act(() => {
      root.render(
        createElement(PrintCertificateButton, {
          serverOrigin: "https://give.vn",
          certificatePath: "/chien-dich/xay-truong/doi-ung",
          statementPath: "/chien-dich/xay-truong/sao-ke",
          reportPath: "/chien-dich/xay-truong/bao-cao",
        })
      )
    })

    const copyBtn = Array.from(container.querySelectorAll("button")).find((btn) =>
      btn.textContent?.includes("Sao chép đường dẫn xác thực")
    )
    expect(copyBtn).toBeTruthy()

    await act(async () => {
      copyBtn?.click()
    })

    expect(writeText).toHaveBeenCalledWith("https://give.vn/chien-dich/xay-truong/doi-ung")
    expect(copyBtn?.getAttribute("data-copy-state")).toBe("copied")
    expect(container.querySelector('[role="status"]')?.textContent).toContain("Đã sao chép đường dẫn xác thực")
  })

  it("links to /sao-ke and /bao-cao and hides the toolbar in print", () => {
    act(() => {
      root.render(
        createElement(PrintCertificateButton, {
          serverOrigin: "https://give.vn",
          certificatePath: "/chien-dich/xay-truong/doi-ung",
          statementPath: "/chien-dich/xay-truong/sao-ke",
          reportPath: "/chien-dich/xay-truong/bao-cao",
        })
      )
    })

    const toolbar = container.querySelector("[data-csr-certificate-toolbar]")
    expect(toolbar?.getAttribute("class")).toContain("print:hidden")
    expect(container.querySelector('a[href="/chien-dich/xay-truong/sao-ke"]')).not.toBeNull()
    expect(container.querySelector('a[href="/chien-dich/xay-truong/bao-cao"]')).not.toBeNull()
  })
})
