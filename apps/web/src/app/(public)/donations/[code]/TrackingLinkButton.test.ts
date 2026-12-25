// @vitest-environment happy-dom
import { act, createElement } from "react"
import { createRoot, type Root } from "react-dom/client"
import { renderToStaticMarkup } from "react-dom/server"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { donationTrackingPath } from "@/lib/contributions"

import { TrackingLinkButton } from "./TrackingLinkButton"

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined
}

const TOKEN = "0123456789abcdef".repeat(4)
const PATH = donationTrackingPath("GVABCDEFG", TOKEN)

let container: HTMLDivElement
let root: Root
let initialHref: string

beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  initialHref = window.location.href
  container = document.createElement("div")
  document.body.appendChild(container)
  root = createRoot(container)
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
  window.location.href = initialHref
  vi.restoreAllMocks()
})

describe("TrackingLinkButton (DOS/Give#50)", () => {
  it("copies the full canonical tracking URL and announces the copied state", async () => {
    const writeText = vi.fn(async () => {})
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true })

    await act(async () => {
      root.render(createElement(TrackingLinkButton, { path: PATH, origin: "https://give.dos.me" }))
    })

    const ssrHtml = renderToStaticMarkup(
      createElement(TrackingLinkButton, { path: PATH, origin: "https://give.dos.me" })
    )
    expect(ssrHtml).toContain("print:hidden")

    const button = container.querySelector("button")!
    expect(button.className).toContain("btn-secondary")
    expect(button.className).toContain("print:hidden")
    expect(button.textContent).toContain("Sao chép đường dẫn")
    expect(button.textContent).toContain("theo dõi khoản ủng hộ")

    await act(async () => {
      button.click()
    })

    expect(writeText).toHaveBeenCalledWith(`https://give.dos.me${PATH}`)
    expect(button.textContent).toContain("Đã chép")
  })

  it("falls back to window.location.origin when no canonical site origin is configured", async () => {
    const writeText = vi.fn(async () => {})
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true })

    await act(async () => {
      root.render(createElement(TrackingLinkButton, { path: PATH }))
    })

    await act(async () => {
      container.querySelector("button")!.click()
    })

    expect(writeText).toHaveBeenCalledWith(`${window.location.origin}${PATH}`)
  })

  it("prefers active custom host over a vercel.app preview alias and rejects non-http(s) origins (DOS/Give#785)", async () => {
    const writeText = vi.fn(async () => {})
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true })
    window.location.href = "https://beta.give.vn/donations/GVABCDEFG"

    await act(async () => {
      root.render(createElement(TrackingLinkButton, { path: PATH, origin: "https://give-git-dev-metados.vercel.app" }))
    })

    await act(async () => {
      container.querySelector("button")!.click()
    })
    expect(writeText).toHaveBeenLastCalledWith(`https://beta.give.vn${PATH}`)

    await act(async () => {
      root.render(createElement(TrackingLinkButton, { path: PATH, origin: "https://give.vn" }))
    })

    await act(async () => {
      container.querySelector("button")!.click()
    })
    expect(writeText).toHaveBeenLastCalledWith(`https://give.vn${PATH}`)

    await act(async () => {
      root.render(createElement(TrackingLinkButton, { path: PATH, origin: "javascript:alert(1)" }))
    })

    await act(async () => {
      container.querySelector("button")!.click()
    })
    expect(writeText).toHaveBeenLastCalledWith(`https://beta.give.vn${PATH}`)
  })
})
