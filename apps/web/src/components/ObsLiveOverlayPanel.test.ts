// @vitest-environment happy-dom
import { readFileSync } from "node:fs"
import { resolve } from "node:path"

import { act, createElement } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { ObsLiveOverlayPanel } from "./ObsLiveOverlayPanel"

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined
}

const RAW_TAILWIND_PALETTE_REGEX =
  /\b(?:bg|text|border(?:-[trblxyse])?|ring|outline|divide|fill|stroke|from|via|to|decoration|accent|caret|shadow|placeholder)-(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose|white|black)(?:-\d{2,3})?\b/

let container: HTMLDivElement
let root: Root
let initialHref: string

beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  initialHref = window.location.href
  container = document.createElement("div")
  document.body.append(container)
  root = createRoot(container)
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
  window.location.href = initialHref
  vi.restoreAllMocks()
})

describe("ObsLiveOverlayPanel (DOS/Give#1777)", () => {
  it("renders zero raw Tailwind palette classes, zero em-dashes, and zero nested card classes", () => {
    const src = readFileSync(resolve(__dirname, "./ObsLiveOverlayPanel.tsx"), "utf8")
    expect(src).not.toMatch(RAW_TAILWIND_PALETTE_REGEX)
    expect(src).not.toContain("\u2014")
    expect(src).not.toContain("rounded-full")
  })

  it("updates live iframe preview, OBS dimensions, and 1-tap CopyButton URL across controls", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText },
      configurable: true,
    })
    window.location.href = "https://beta.give.vn/quan-ly/chien-dich/id-1"

    act(() => {
      root.render(
        createElement(ObsLiveOverlayPanel, {
          slug: "xay-truong-ban-may",
          title: "Xây trường Bản Mây",
          origin: "https://give-git-dev-metados.vercel.app",
        })
      )
    })

    const frame = container.querySelector<HTMLIFrameElement>("iframe[data-obs-overlay-preview-frame]")!
    const input = container.querySelector<HTMLInputElement>("input[readonly]")!
    expect(frame.getAttribute("src")).toBe("/embed/xay-truong-ban-may/live")
    expect(frame.style.colorScheme).toBe("dark")
    expect(input.value).toBe("https://beta.give.vn/embed/xay-truong-ban-may/live")
    expect(container.textContent).toContain("800×200")
    expect(container.textContent).toContain("1920×1080")

    // Switch layout -> Thẻ thông báo, theme -> Tối, poll -> 15 giây, hide goal.
    const findBtn = (label: string) => [...container.querySelectorAll("button")].find((b) => b.textContent === label)!
    act(() => {
      findBtn("Thẻ thông báo").click()
      findBtn("Tối").click()
      findBtn("15 giây").click()
      container.querySelector<HTMLInputElement>('input[type="checkbox"]')!.click()
    })

    expect(frame.getAttribute("src")).toBe("/embed/xay-truong-ban-may/live?theme=dark&layout=toast&poll=15&goal=0")
    expect(input.value).toBe(
      "https://beta.give.vn/embed/xay-truong-ban-may/live?theme=dark&layout=toast&poll=15&goal=0"
    )
    expect(container.textContent).toContain("440×160")

    const copyBtn = [...container.querySelectorAll("button")].find((b) => b.textContent?.includes("Sao chép link OBS"))!
    expect(copyBtn.querySelector(".sr-only")?.textContent).toContain("đường dẫn overlay OBS livestream")
    await act(async () => {
      copyBtn.click()
    })
    expect(writeText).toHaveBeenCalledWith(input.value)
    expect(container.querySelectorAll(".btn-primary")).toHaveLength(0)
    expect(container.querySelectorAll(".card")).toHaveLength(0)
  })
})
