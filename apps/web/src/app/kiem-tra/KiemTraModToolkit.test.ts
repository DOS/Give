// @vitest-environment happy-dom
import { act, createElement } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { KiemTraModToolkit } from "./KiemTraModToolkit"

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined
}

let container: HTMLDivElement
let root: Root

beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  container = document.createElement("div")
  document.body.append(container)
  root = createRoot(container)
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
  vi.restoreAllMocks()
})

describe("KiemTraModToolkit (Give v103E, DOS/Give#1415)", () => {
  it("starts collapsed without mounting preview iframe, mounts live preview when expanded, toggles theme/size, and exposes zero javascript: hrefs", () => {
    act(() => {
      root.render(createElement(KiemTraModToolkit))
    })

    const details = container.querySelector<HTMLDetailsElement>("[data-mod-toolkit-disclosure]")
    expect(details).not.toBeNull()
    expect(details?.open).toBe(false)
    expect(details?.querySelector("summary")?.textContent).toContain("Gắn lên website / Dùng nhanh cho Admin nhóm")
    expect(container.querySelector("[data-mod-toolkit-preview-frame]")).toBeNull()

    // Zero javascript: hrefs anywhere in DOM (React 19 clean)
    for (const anchor of Array.from(container.querySelectorAll("a[href]"))) {
      expect(anchor.getAttribute("href")?.toLowerCase()).not.toContain("javascript:")
    }

    // Expand disclosure
    const summary = details!.querySelector("summary")!
    act(() => {
      details!.open = true
      summary.click()
      details!.dispatchEvent(new Event("toggle"))
    })

    const iframe = container.querySelector<HTMLIFrameElement>("[data-mod-toolkit-preview-frame]")
    expect(iframe).not.toBeNull()
    expect(iframe?.getAttribute("src")).toBe("/embed/kiem-tra")
    expect(iframe?.getAttribute("height")).toBe("260")
    expect(iframe?.getAttribute("referrerpolicy")).toBe("no-referrer")

    const iframeCode = container.querySelector<HTMLTextAreaElement>("[data-mod-toolkit-iframe-code]")
    expect(iframeCode?.value).toContain('src="https://give.vn/embed/kiem-tra"')
    expect(iframeCode?.value).toContain('referrerpolicy="no-referrer"')

    // Switch to dark + compact
    act(() => {
      container.querySelector<HTMLButtonElement>('[data-mod-toolkit-theme="dark"]')?.click()
      container.querySelector<HTMLButtonElement>('[data-mod-toolkit-size="compact"]')?.click()
    })

    expect(iframe?.getAttribute("src")).toBe("/embed/kiem-tra?theme=dark&compact=1")
    expect(iframe?.getAttribute("height")).toBe("200")
    expect(iframeCode?.value).toContain('src="https://give.vn/embed/kiem-tra?theme=dark&amp;compact=1"')
    expect(iframeCode?.value).toContain('height="200"')

    // Bookmarklet code contains safe noopener,noreferrer + /kiem-tra?url=
    const bookmarkletField = container.querySelector<HTMLTextAreaElement>("[data-mod-toolkit-bookmarklet-code]")
    expect(bookmarkletField?.value).toContain("javascript:")
    expect(bookmarkletField?.value).toContain("https://give.vn/kiem-tra?url=")
    expect(bookmarkletField?.value).toContain("noopener,noreferrer")
  })

  it("copies iframe snippet and bookmarklet code via 1-click CopyButton", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText },
      configurable: true,
    })

    act(() => {
      root.render(createElement(KiemTraModToolkit))
    })

    const copyButtons = Array.from(container.querySelectorAll<HTMLButtonElement>("button")).filter((btn) =>
      btn.textContent?.includes("Sao chép")
    )
    expect(copyButtons).toHaveLength(2)

    await act(async () => {
      copyButtons[0]?.click()
      await Promise.resolve()
    })
    expect(writeText).toHaveBeenNthCalledWith(
      1,
      expect.stringContaining('<iframe src="https://give.vn/embed/kiem-tra"')
    )

    await act(async () => {
      copyButtons[1]?.click()
      await Promise.resolve()
    })
    expect(writeText).toHaveBeenNthCalledWith(2, expect.stringContaining("https://give.vn/kiem-tra?url="))
  })
})
