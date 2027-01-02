// @vitest-environment happy-dom
import { readFileSync } from "node:fs"
import { resolve } from "node:path"

import { act, createElement, type ComponentProps } from "react"
import { createRoot, hydrateRoot, type Root } from "react-dom/client"
import { renderToString } from "react-dom/server"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { EmbedWidgetDisclosure, EmbedWidgetDisclosureErrorBoundary } from "./EmbedWidgetDisclosure"
import { EmbedWidgetPanel } from "./EmbedWidgetPanel"

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined
}

let container: HTMLDivElement
let root: Root
let initialHref: string
let originalClipboardDescriptor: PropertyDescriptor | undefined
let originalBeaconDescriptor: PropertyDescriptor | undefined

function setClipboardWriteText(writeText: (data: string) => Promise<void>) {
  Object.defineProperty(navigator, "clipboard", {
    value: { writeText },
    configurable: true,
    writable: true,
  })
}

function renderDisclosure(props: ComponentProps<typeof EmbedWidgetDisclosure>) {
  act(() => {
    root.render(createElement(EmbedWidgetDisclosure, props))
  })
}

async function openDisclosure(): Promise<void> {
  const summary = container.querySelector<HTMLElement>("summary")!
  await act(async () => {
    summary.click()
  })
  const start = Date.now()
  while (!container.querySelector("textarea")) {
    if (Date.now() - start > 5000) {
      throw new Error("Timed out waiting for lazy EmbedWidgetPanel chunk")
    }
    await act(async () => {
      await new Promise((resolveFn) => setTimeout(resolveFn, 10))
    })
  }
}

beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  initialHref = window.location.href
  originalClipboardDescriptor = Object.getOwnPropertyDescriptor(navigator, "clipboard")
  originalBeaconDescriptor = Object.getOwnPropertyDescriptor(navigator, "sendBeacon")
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
  if (originalBeaconDescriptor) {
    Object.defineProperty(navigator, "sendBeacon", originalBeaconDescriptor)
  } else {
    Reflect.deleteProperty(navigator, "sendBeacon")
  }
  window.location.href = initialHref
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe("EmbedWidgetDisclosure (DOS/Give#335 & #786)", () => {
  it("defers @/lib/embed and snippet controls until the disclosure is expanded", () => {
    const disclosureSrc = readFileSync(resolve(__dirname, "./EmbedWidgetDisclosure.tsx"), "utf8")
    expect(disclosureSrc).toContain('import dynamic from "next/dynamic"')
    expect(disclosureSrc).toContain("ssr: false")
    expect(disclosureSrc).toContain('import("@/components/EmbedWidgetPanel").catch(() => {})')
    expect(disclosureSrc).toContain("<EmbedWidgetDisclosureErrorBoundary>")
    expect(disclosureSrc).not.toContain("@/lib/embed")

    renderDisclosure({
      slug: "xay-truong",
      title: "Xây trường",
      origin: "https://give.vn",
    })
    expect(container.querySelector("summary")?.textContent).toContain("Nhúng vào website / báo chí")
    expect(container.querySelector("textarea")).toBeNull()
    expect(container.querySelector("iframe[data-embed-preview-frame]")).toBeNull()
    expect(container.querySelectorAll('div[role="group"] button')).toHaveLength(0)
  })

  it("renders collapsible disclosure, switches compact/theme modes, escapes title, and copies snippet", async () => {
    const writeTextMock = vi.fn().mockResolvedValue(undefined)
    setClipboardWriteText(writeTextMock)

    const sentBodies: string[] = []
    const sendBeacon = vi.fn((_url: string, data?: BodyInit | null) => {
      if (data instanceof Blob) {
        void data.text().then((text) => sentBodies.push(text))
      }
      return true
    })
    Object.defineProperty(navigator, "sendBeacon", { value: sendBeacon, configurable: true, writable: true })

    renderDisclosure({
      slug: "xay-truong",
      title: 'Xây "trường" & lớp <mới>',
      origin: "https://give.vn",
      campaignId: "33333333-3333-4333-8333-333333333333",
      ambassadorRef: "AB23CD45EF",
    })

    const summary = container.querySelector("summary")!
    expect(summary.textContent).toContain("Nhúng vào website / báo chí")
    expect(container.querySelector("textarea")).toBeNull()

    await openDisclosure()
    vi.useFakeTimers()

    const textarea = container.querySelector("textarea")!
    expect(textarea.value).toBe(
      '<iframe src="https://give.vn/embed/xay-truong?ref=ab23cd45ef" title="Xây &quot;trường&quot; &amp; lớp &lt;mới&gt; · Give" width="100%" height="280" style="border:0;border-radius:6px;overflow:hidden" loading="lazy" referrerpolicy="strict-origin-when-cross-origin"></iframe>'
    )

    const previewFrame = container.querySelector<HTMLIFrameElement>("iframe[data-embed-preview-frame]")!
    expect(previewFrame).not.toBeNull()
    expect(previewFrame.getAttribute("src")).toBe("/embed/xay-truong?ref=ab23cd45ef")
    expect(previewFrame.getAttribute("height")).toBe("280")
    expect(previewFrame.getAttribute("loading")).toBe("lazy")
    expect(previewFrame.getAttribute("referrerpolicy")).toBe("strict-origin-when-cross-origin")
    expect(previewFrame.getAttribute("title")).toBe('Xem trước thẻ nhúng: Xây "trường" & lớp <mới> · Give')
    expect(previewFrame.getAttribute("scrolling")).toBeNull()

    const compactBtn = [...container.querySelectorAll("button")].find((b) => b.textContent?.includes("Thu gọn"))!
    const darkBtn = [...container.querySelectorAll("button")].find((b) => b.textContent === "Tối")!
    act(() => {
      compactBtn.click()
      darkBtn.click()
    })

    expect(textarea.value).toContain(
      'src="https://give.vn/embed/xay-truong?theme=dark&amp;compact=1&amp;ref=ab23cd45ef"'
    )
    expect(textarea.value).toContain('height="180"')
    expect(previewFrame.getAttribute("src")).toBe("/embed/xay-truong?theme=dark&compact=1&ref=ab23cd45ef")
    expect(previewFrame.getAttribute("height")).toBe("180")

    const copyBtn = [...container.querySelectorAll("button")].find((b) => b.textContent?.includes("Sao chép mã nhúng"))!
    await act(async () => {
      copyBtn.click()
    })
    await Promise.resolve()

    expect(writeTextMock).toHaveBeenCalledWith(textarea.value)
    expect(container.querySelector('[aria-live="polite"]')?.textContent).toBe("Đã sao chép mã nhúng")
    expect(sendBeacon).toHaveBeenCalledTimes(1)
    expect(JSON.parse(sentBodies[0])).toEqual({
      campaignId: "33333333-3333-4333-8333-333333333333",
      event: "share_click",
    })

    act(() => {
      vi.advanceTimersByTime(3000)
    })
    expect(container.querySelector('[aria-live="polite"]')?.textContent).toBe("")
  })

  it("handles clipboard errors gracefully and cleans up pending timer on unmount", async () => {
    const writeTextMock = vi.fn().mockRejectedValue(new Error("Blocked"))
    setClipboardWriteText(writeTextMock)

    renderDisclosure({
      slug: "xay-truong",
      title: "Xây trường",
      origin: "https://give.vn",
      ambassadorRef: "bad!!ref",
    })

    await openDisclosure()
    vi.useFakeTimers()

    const textarea = container.querySelector("textarea")!
    expect(textarea.value).toContain('src="https://give.vn/embed/xay-truong"')
    const previewFrame = container.querySelector<HTMLIFrameElement>("iframe[data-embed-preview-frame]")!
    expect(previewFrame.getAttribute("src")).toBe("/embed/xay-truong")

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

  it("ensures size and theme toggle buttons meet >= 44px mobile touch targets (DOS/Give#676)", async () => {
    renderDisclosure({
      slug: "xay-truong",
      title: "Xây trường",
      origin: "https://give.vn",
    })

    await openDisclosure()

    const toggleButtons = [...container.querySelectorAll<HTMLButtonElement>('div[role="group"] button')]
    expect(toggleButtons).toHaveLength(5)
    for (const btn of toggleButtons) {
      expect(btn.className.split(/\s+/)).toEqual(
        expect.arrayContaining(["min-h-11", "sm:min-h-9", "motion-reduce:transition-none"])
      )
    }
  })

  it("prefers active custom host over vercel.app preview alias in iframe snippet (DOS/Give#799)", async () => {
    window.location.href = "https://beta.give.vn/chien-dich/xay-truong"
    renderDisclosure({
      slug: "xay-truong",
      title: "Xây trường",
      origin: "https://give-git-dev-metados.vercel.app",
    })

    await openDisclosure()

    const textarea = container.querySelector("textarea")!
    expect(textarea.value).toContain('src="https://beta.give.vn/embed/xay-truong"')
    expect(textarea.value).not.toContain("vercel.app")
    const previewFrame = container.querySelector<HTMLIFrameElement>("iframe[data-embed-preview-frame]")!
    expect(previewFrame.getAttribute("src")).toBe("/embed/xay-truong")
  })

  it("hydrates EmbedWidgetPanel live preview without hydration mismatch (DOS/Give#903)", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {})
    window.location.href = "https://beta.give.vn/chien-dich/xay-truong"

    const props = {
      slug: "xay-truong",
      title: "Xây trường",
      origin: "https://give-git-dev-metados.vercel.app",
      ambassadorRef: "javascript:alert(1)",
    }
    const host = document.createElement("div")
    host.innerHTML = renderToString(createElement(EmbedWidgetPanel, props))
    document.body.append(host)

    let hydrated: Root | undefined
    await act(async () => {
      hydrated = hydrateRoot(host, createElement(EmbedWidgetPanel, props))
    })

    const previewFrame = host.querySelector<HTMLIFrameElement>("iframe[data-embed-preview-frame]")!
    expect(previewFrame).not.toBeNull()
    expect(previewFrame.getAttribute("src")).toBe("/embed/xay-truong")
    expect(previewFrame.getAttribute("height")).toBe("280")
    expect(host.querySelector("textarea")?.value).toContain('src="https://beta.give.vn/embed/xay-truong"')
    expect(errorSpy).not.toHaveBeenCalled()

    act(() => hydrated?.unmount())
    host.remove()
  })

  it("isolates EmbedWidgetPanel chunk errors in a local error boundary without wiping sibling sidebar content", () => {
    const consoleErrorSpy = vi.spyOn(console, "error").mockImplementation(() => {})
    function ThrowingEmbedChunk(): never {
      throw new Error("ChunkLoadError: Loading embed chunk failed")
    }

    act(() => {
      root.render(
        createElement(
          "div",
          null,
          createElement("p", { "data-campaign-sidebar-sibling": "true" }, "Thông tin ủng hộ chiến dịch"),
          createElement(EmbedWidgetDisclosureErrorBoundary, null, createElement(ThrowingEmbedChunk))
        )
      )
    })

    const alert = container.querySelector("[data-embed-widget-error]")
    expect(alert).not.toBeNull()
    expect(alert?.getAttribute("role")).toBe("alert")
    expect(alert?.textContent).toContain("Công cụ tạm thời chưa tải được — hãy tải lại trang.")
    expect(container.querySelector("[data-campaign-sidebar-sibling]")?.textContent).toBe("Thông tin ủng hộ chiến dịch")
    consoleErrorSpy.mockRestore()
  })

  it("renders dynamic SVG transparency badge preview, style toggle, and copyable Markdown/HTML snippets with CopyButton (Give v138E, DOS/Give#1807)", async () => {
    const writeTextMock = vi.fn().mockResolvedValue(undefined)
    setClipboardWriteText(writeTextMock)

    const panelSrc = readFileSync(resolve(__dirname, "./EmbedWidgetPanel.tsx"), "utf8")
    const rawTailwindRe =
      /\b(?:bg|text|border(?:-[trblxyse])?|ring|outline|divide|fill|stroke|from|via|to|decoration|accent|caret|shadow|placeholder)-(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose|white|black)(?:-\d{2,3})?\b/
    expect(panelSrc).not.toMatch(rawTailwindRe)
    expect(panelSrc).not.toContain("\u2014")
    expect(panelSrc).not.toMatch(/\(\?<[=!]/)

    const sentBodies: string[] = []
    const sendBeacon = vi.fn((_url: string, data?: BodyInit | null) => {
      if (data instanceof Blob) {
        void data.text().then((text) => sentBodies.push(text))
      }
      return true
    })
    Object.defineProperty(navigator, "sendBeacon", { value: sendBeacon, configurable: true, writable: true })

    renderDisclosure({
      slug: "xay-truong",
      title: 'Xây "trường" & lớp <mới>',
      origin: "https://give.vn",
      campaignId: "33333333-3333-4333-8333-333333333333",
      ambassadorRef: "AB23CD45EF",
      showBadge: true,
    })

    await openDisclosure()

    const badgeSection = container.querySelector("[data-embed-badge-section]")!
    expect(badgeSection).not.toBeNull()
    expect(badgeSection.textContent).not.toContain("\u2014")

    const previewImg = badgeSection.querySelector<HTMLImageElement>("img[data-embed-badge-preview]")!
    expect(previewImg).not.toBeNull()
    expect(previewImg.getAttribute("src")).toBe("/embed/xay-truong/badge.svg")
    expect(previewImg.getAttribute("loading")).toBe("lazy")
    expect(previewImg.getAttribute("height")).toBe("20")

    const mdArea = badgeSection.querySelector<HTMLTextAreaElement>("textarea[data-embed-badge-markdown]")!
    const htmlArea = badgeSection.querySelector<HTMLTextAreaElement>("textarea[data-embed-badge-html]")!
    expect(mdArea.value).toBe(
      '[![Xây "trường" & lớp mới - Sao kê minh bạch | Give](https://give.vn/embed/xay-truong/badge.svg)](https://give.vn/chien-dich/xay-truong?ref=ab23cd45ef)'
    )
    expect(htmlArea.value).toBe(
      '<a href="https://give.vn/chien-dich/xay-truong?ref=ab23cd45ef" target="_blank" rel="noopener noreferrer"><img src="https://give.vn/embed/xay-truong/badge.svg" alt="Xây &quot;trường&quot; &amp; lớp &lt;mới&gt; - Sao kê minh bạch | Give" height="20" loading="lazy" /></a>'
    )

    const styleButtons = [...badgeSection.querySelectorAll<HTMLButtonElement>('div[role="radiogroup"] button')]
    expect(styleButtons).toHaveLength(2)
    for (const btn of styleButtons) {
      expect(btn.className.split(/\s+/)).toEqual(
        expect.arrayContaining(["min-h-11", "sm:min-h-9", "motion-reduce:transition-none"])
      )
    }

    const plasticBtn = styleButtons.find((b) => b.textContent?.includes("plastic"))!
    act(() => plasticBtn.click())
    expect(plasticBtn.getAttribute("aria-checked")).toBe("true")
    expect(previewImg.getAttribute("src")).toBe("/embed/xay-truong/badge.svg?style=plastic")
    expect(mdArea.value).toContain("/embed/xay-truong/badge.svg?style=plastic")
    expect(htmlArea.value).toContain("/embed/xay-truong/badge.svg?style=plastic")

    const copyMdBtn = badgeSection.querySelector<HTMLButtonElement>('button[data-share-action="copy_badge_markdown"]')!
    const copyHtmlBtn = badgeSection.querySelector<HTMLButtonElement>('button[data-share-action="copy_badge_html"]')!
    expect(copyMdBtn.className).toContain("min-h-11")
    expect(copyHtmlBtn.className).toContain("min-h-11")

    await act(async () => {
      copyMdBtn.click()
    })
    expect(writeTextMock).toHaveBeenCalledWith(mdArea.value)

    await act(async () => {
      copyHtmlBtn.click()
    })
    expect(writeTextMock).toHaveBeenCalledWith(htmlArea.value)
    expect(sendBeacon).toHaveBeenCalledTimes(2)
  })

  it("hides the SVG transparency badge section by default when showBadge is false (pre-launch/non-VND guard)", async () => {
    renderDisclosure({
      slug: "xay-truong",
      title: "Xây trường",
      origin: "https://give.vn",
    })

    await openDisclosure()
    expect(container.querySelector("[data-embed-badge-section]")).toBeNull()
    expect(container.querySelector("img[data-embed-badge-preview]")).toBeNull()
  })
})
