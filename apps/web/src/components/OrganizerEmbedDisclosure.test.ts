// @vitest-environment happy-dom
import { act, createElement, type ComponentProps } from "react"
import { createRoot, hydrateRoot, type Root } from "react-dom/client"
import { renderToString } from "react-dom/server"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { OrganizerEmbedDisclosure } from "./OrganizerEmbedDisclosure"

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined
}

let container: HTMLDivElement
let root: Root
let initialHref: string
let originalClipboardDescriptor: PropertyDescriptor | undefined

function setClipboardWriteText(writeText: (data: string) => Promise<void>) {
  Object.defineProperty(navigator, "clipboard", {
    value: { writeText },
    configurable: true,
    writable: true,
  })
}

function renderDisclosure(props: ComponentProps<typeof OrganizerEmbedDisclosure>) {
  act(() => {
    root.render(createElement(OrganizerEmbedDisclosure, props))
  })
}

beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  initialHref = window.location.href
  originalClipboardDescriptor = Object.getOwnPropertyDescriptor(navigator, "clipboard")
  setClipboardWriteText(vi.fn().mockResolvedValue(undefined))
  container = document.createElement("div")
  document.body.append(container)
  root = createRoot(container)
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
  if (originalClipboardDescriptor) {
    Object.defineProperty(navigator, "clipboard", originalClipboardDescriptor)
  } else {
    Reflect.deleteProperty(navigator, "clipboard")
  }
  window.location.href = initialHref
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe("OrganizerEmbedDisclosure (DOS/Give#418)", () => {
  it("renders collapsible disclosure, switches compact/theme modes, escapes display name, and copies snippet", async () => {
    vi.useFakeTimers()
    const writeTextMock = vi.fn().mockResolvedValue(undefined)
    setClipboardWriteText(writeTextMock)

    renderDisclosure({
      handle: "quy-ban-may",
      displayName: 'Quỹ "Bản Mây" & <Trẻ Em>',
      origin: "https://give.vn",
      name: "organizer-utility-tools",
    })

    const details = container.querySelector<HTMLDetailsElement>("details[data-organizer-embed-disclosure]")!
    expect(details).not.toBeNull()
    expect(details.getAttribute("name")).toBe("organizer-utility-tools")
    const summary = details.querySelector("summary")!
    expect(summary.textContent).toContain("Nhúng huy hiệu minh bạch")
    // Live preview iframe stays lazy until disclosure is opened (DOS/Give#903).
    expect(container.querySelector("iframe[data-organizer-embed-preview-frame]")).toBeNull()

    const textarea = container.querySelector("textarea")!
    expect(textarea.value).toBe(
      '<iframe src="https://give.vn/embed/u/quy-ban-may" title="Hồ sơ minh bạch Quỹ &quot;Bản Mây&quot; &amp; &lt;Trẻ Em&gt; · Give" width="100%" height="280" style="border:0;border-radius:6px;overflow:hidden" loading="lazy" referrerpolicy="strict-origin-when-cross-origin"></iframe>'
    )

    act(() => {
      details.open = true
      details.dispatchEvent(new Event("toggle"))
    })

    const previewFrame = container.querySelector<HTMLIFrameElement>("iframe[data-organizer-embed-preview-frame]")!
    expect(previewFrame).not.toBeNull()
    expect(previewFrame.getAttribute("src")).toBe("/embed/u/quy-ban-may")
    expect(previewFrame.getAttribute("height")).toBe("280")
    expect(previewFrame.getAttribute("loading")).toBe("lazy")
    expect(previewFrame.getAttribute("referrerpolicy")).toBe("strict-origin-when-cross-origin")
    expect(previewFrame.getAttribute("title")).toBe('Xem trước huy hiệu minh bạch Quỹ "Bản Mây" & <Trẻ Em> · Give')
    expect(previewFrame.getAttribute("scrolling")).toBeNull()

    const compactBtn = [...container.querySelectorAll("button")].find((b) => b.textContent?.includes("Thu gọn"))!
    const darkBtn = [...container.querySelectorAll("button")].find((b) => b.textContent === "Tối")!
    const autoBtn = [...container.querySelectorAll("button")].find((b) => b.textContent === "Tự động")!

    act(() => {
      compactBtn.click()
      darkBtn.click()
    })

    expect(compactBtn.getAttribute("aria-pressed")).toBe("true")
    expect(darkBtn.getAttribute("aria-pressed")).toBe("true")
    expect(textarea.value).toContain('src="https://give.vn/embed/u/quy-ban-may?theme=dark&amp;compact=1"')
    expect(textarea.value).toContain('height="180"')
    expect(previewFrame.getAttribute("src")).toBe("/embed/u/quy-ban-may?theme=dark&compact=1")
    expect(previewFrame.getAttribute("height")).toBe("180")

    act(() => {
      autoBtn.click()
    })
    expect(autoBtn.getAttribute("aria-pressed")).toBe("true")
    expect(textarea.value).toContain('src="https://give.vn/embed/u/quy-ban-may?theme=auto&amp;compact=1"')
    expect(previewFrame.getAttribute("src")).toBe("/embed/u/quy-ban-may?theme=auto&compact=1")

    act(() => {
      details.open = false
      details.dispatchEvent(new Event("toggle"))
    })
    expect(container.querySelector("iframe[data-organizer-embed-preview-frame]")).toBeNull()

    const copyBtn = [...container.querySelectorAll("button")].find((b) => b.textContent?.includes("Sao chép mã nhúng"))!
    await act(async () => {
      copyBtn.click()
    })
    await Promise.resolve()

    expect(writeTextMock).toHaveBeenCalledWith(textarea.value)
    expect(container.querySelector('[aria-live="polite"]')?.textContent).toBe("Đã sao chép mã nhúng")

    act(() => {
      vi.advanceTimersByTime(3000)
    })
    expect(container.querySelector('[aria-live="polite"]')?.textContent).toBe("")
  })

  it("handles clipboard failure gracefully, falls back to window origin, and clears timer on unmount", async () => {
    vi.useFakeTimers()
    const writeTextMock = vi.fn().mockRejectedValue(new Error("Clipboard denied"))
    setClipboardWriteText(writeTextMock)

    renderDisclosure({
      handle: "quy-ban-may",
      displayName: "Quỹ Bản Mây",
    })

    const textarea = container.querySelector("textarea")!
    expect(textarea.value).toContain("/embed/u/quy-ban-may")

    const copyBtn = [...container.querySelectorAll("button")].find((b) => b.textContent?.includes("Sao chép mã nhúng"))!
    await act(async () => {
      copyBtn.click()
    })
    expect(container.querySelector('[aria-live="polite"]')?.textContent).toContain("Không chép được tự động")
    expect(vi.getTimerCount()).toBe(1)

    act(() => {
      root.unmount()
    })
    expect(vi.getTimerCount()).toBe(0)
  })

  it("ensures summary disclosure and size/theme toggle buttons meet >= 44px mobile touch targets (DOS/Give#676)", () => {
    renderDisclosure({
      handle: "quy-ban-may",
      displayName: "Quỹ Bản Mây",
      origin: "https://give.vn",
    })

    const summary = container.querySelector("summary")!
    expect(summary.className.split(/\s+/)).toEqual(expect.arrayContaining(["min-h-11", "sm:min-h-9"]))

    const toggleButtons = [...container.querySelectorAll<HTMLButtonElement>('div[role="group"] button')]
    expect(toggleButtons).toHaveLength(5)
    for (const btn of toggleButtons) {
      expect(btn.className.split(/\s+/)).toEqual(
        expect.arrayContaining(["min-h-11", "sm:min-h-9", "motion-reduce:transition-none"])
      )
    }
    const copyBtn = [...container.querySelectorAll("button")].find((b) => b.textContent?.includes("Sao chép mã nhúng"))!
    expect(copyBtn.className.split(/\s+/)).toContain("max-sm:min-h-11")
  })

  it("prefers active custom host over vercel.app preview alias without hydration mismatch (DOS/Give#799)", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {})
    window.location.href = "https://beta.give.vn/u/quy-ban-may"

    const props = {
      handle: "quy-ban-may",
      displayName: "Quỹ Bản Mây",
      origin: "https://give-git-dev-metados.vercel.app",
    }
    const host = document.createElement("div")
    host.innerHTML = renderToString(createElement(OrganizerEmbedDisclosure, props))
    document.body.append(host)

    let hydrated: Root | undefined
    await act(async () => {
      hydrated = hydrateRoot(host, createElement(OrganizerEmbedDisclosure, props))
    })

    const textarea = host.querySelector("textarea")!
    expect(textarea.value).toContain('src="https://beta.give.vn/embed/u/quy-ban-may"')
    expect(textarea.value).not.toContain("vercel.app")
    expect(host.querySelector("iframe[data-organizer-embed-preview-frame]")).toBeNull()
    expect(errorSpy).not.toHaveBeenCalled()

    act(() => hydrated?.unmount())
    host.remove()
  })
})
