// @vitest-environment happy-dom
import { readFileSync } from "node:fs"
import { resolve } from "node:path"
import { act, createElement } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { clearToasts } from "@/components/ui/Toast"
import * as factCard from "@/lib/about-fact-card"
import * as canvasCards from "@/lib/canvas-cards"
import { containsGvCode } from "@/lib/give-share-origin"
import { detectTextPiiKinds } from "@/lib/pii-guard"
import { installRadixDomPolyfills } from "@/test-utils/radix-dom"

import { AboutPressKitCard } from "./AboutPressKitCard"

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined
}

const RAW_PALETTE_CLASS =
  /\b(?:bg|text|border(?:-[trblxyse])?|ring|outline|divide|fill|stroke|from|via|to)-(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose|white|black)(?:-\d+)?\b/

let container: HTMLDivElement
let root: Root
let restorePolyfills: () => void
let gtag: ReturnType<typeof vi.fn>

beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  restorePolyfills = installRadixDomPolyfills()
  clearToasts()
  window.history.replaceState({}, "", "/gioi-thieu")
  gtag = vi.fn()
  window.gtag = gtag as unknown as typeof window.gtag
  container = document.createElement("div")
  document.body.append(container)
  root = createRoot(container)
  vi.spyOn(canvasCards, "waitForCanvasFonts").mockResolvedValue(undefined)
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
  clearToasts()
  delete window.gtag
  vi.restoreAllMocks()
  restorePolyfills()
})

function mount(realtimeEnabled = false, defaultOpen = false) {
  const pressSheet = factCard.buildAboutPressFactSheet({ origin: "https://give.vn", realtimeEnabled })
  act(() => {
    root.render(createElement(AboutPressKitCard, { pressSheet, realtimeEnabled, defaultOpen }))
  })
  return {
    pressSheet,
    panel: container.querySelector<HTMLDivElement>("[data-about-press-kit]")!,
    exportButton: container.querySelector<HTMLButtonElement>("[data-export-about-fact-card]")!,
    copyButton: container.querySelector<HTMLButtonElement>("[data-about-press-kit-copy-wrap] button")!,
    status: container.querySelector<HTMLElement>("[data-about-press-kit-status]")!,
    details: container.querySelector<HTMLDetailsElement>("details[data-about-press-kit-details]")!,
  }
}

async function click(button: HTMLButtonElement) {
  await act(async () => button.click())
}

describe("AboutPressKitCard (Give v116E, DOS/Give#1559)", () => {
  it("renders a compact print:hidden panel with secondary min-h-11 buttons, collapsed <details>, zero headings in <summary>, InfoTip, and semantic tokens only", () => {
    const { panel, exportButton, copyButton, status, details, pressSheet } = mount(false)

    expect(panel.className).toContain("print:hidden")
    expect(panel.className).toContain("bg-surface")
    expect(panel.className).toContain("rounded-md")

    expect(exportButton.textContent).toBe(factCard.ABOUT_PRESS_KIT_EXPORT_BUTTON_LABEL)
    expect(exportButton.className).toContain("btn-secondary")
    expect(exportButton.className.split(/\s+/)).toEqual(expect.arrayContaining(["min-h-11", "print:hidden"]))
    expect(exportButton.closest("details")).toBeNull()

    expect(copyButton.textContent?.trim()).toBe(factCard.ABOUT_PRESS_KIT_COPY_LABEL)
    expect(copyButton.className).toContain("btn-secondary")
    expect(copyButton.className).toContain("min-h-11")

    expect(status.getAttribute("role")).toBe("status")
    expect(status.getAttribute("aria-live")).toBe("polite")
    expect(status.textContent).toBe("")

    expect(container.querySelector(".btn-primary")).toBeNull()
    expect(container.querySelector(".card .card")).toBeNull()

    expect(details.open).toBe(false)
    const summary = details.querySelector("summary")!
    expect(summary.className).toContain("min-h-11")
    expect(summary.querySelector("h1, h2, h3, h4, h5, h6")).toBeNull()
    expect(summary.querySelector("a, button")).toBeNull()
    expect(summary.querySelector("svg")?.hasAttribute("aria-hidden")).toBe(true)

    const preview = details.querySelector<HTMLPreElement>("[data-about-press-kit-preview]")!
    expect(preview.textContent).toBe(pressSheet)
    expect(preview.textContent?.split("\n")).toHaveLength(5)
    expect(detectTextPiiKinds(preview.textContent ?? "")).toEqual([])
    expect(containsGvCode(preview.textContent ?? "")).toBe(false)

    const infoTrigger = container.querySelector<HTMLButtonElement>('[data-slot="infotip-trigger"]')!
    expect((infoTrigger.getAttribute("aria-label") ?? "").length).toBeGreaterThan(10)

    expect(container.innerHTML).not.toMatch(RAW_PALETTE_CLASS)
    expect(container.innerHTML).not.toContain("rounded-full")
    expect(container.textContent).not.toContain("\u2014")
  })

  it("lazy-loads canvas helpers via dynamic import() with zero static canvas/fact-card imports", () => {
    const source = readFileSync(resolve(__dirname, "./AboutPressKitCard.tsx"), "utf8")
    expect(source).not.toMatch(/^import\s+.*from\s+["']@\/lib\/(?:canvas-cards|about-fact-card)["']/m)
    expect(source).toContain('import("@/lib/canvas-cards")')
    expect(source).toContain('import("@/lib/about-fact-card")')
    expect(source).toContain(`const COPY_TOAST_LABEL = "${factCard.ABOUT_PRESS_KIT_TOAST_LABEL}"`)
  })

  it("copies the exact 5-line Vietnamese intro on 1 click", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText },
      configurable: true,
    })

    const { copyButton, pressSheet } = mount(true, true)
    await click(copyButton)

    expect(writeText).toHaveBeenCalledTimes(1)
    expect(writeText).toHaveBeenCalledWith(pressSheet)
    expect(copyButton.textContent).toContain("Đã chép")
  })

  it.each([true, false])(
    "exports the 1080x1080 PNG card for realtimeEnabled=%s with zero network requests",
    async (flag) => {
      const fetchSpy = vi.spyOn(globalThis, "fetch")
      const render = vi.spyOn(factCard, "renderAboutFactCardCanvas").mockReturnValue(true)
      const share = vi.spyOn(canvasCards, "shareOrDownloadCanvasPng").mockResolvedValue("downloaded")

      const { exportButton, status } = mount(flag)
      await click(exportButton)

      expect(render.mock.calls[0]?.[1]).toEqual(factCard.buildAboutFactCardModel({ realtimeEnabled: flag }))
      expect(share.mock.calls[0]?.[1]).toMatchObject({
        filename: factCard.ABOUT_FACT_CARD_FILENAME,
        preferShare: true,
      })
      expect(status.textContent).toContain("Đã tải thẻ thông tin PNG")
      expect(gtag).toHaveBeenCalledExactlyOnceWith("event", "share_click", { channel: "copy", surface: "other" })
      expect(fetchSpy).not.toHaveBeenCalled()
    }
  )

  it("tracks native share and stays silent when the user cancels", async () => {
    vi.spyOn(factCard, "renderAboutFactCardCanvas").mockReturnValue(true)
    vi.spyOn(canvasCards, "shareOrDownloadCanvasPng").mockResolvedValueOnce("shared").mockResolvedValueOnce("aborted")

    const { exportButton, status } = mount(true)
    await click(exportButton)
    expect(status.textContent).toContain("Đã mở bảng chia sẻ")
    expect(gtag).toHaveBeenCalledExactlyOnceWith("event", "share_click", { channel: "native", surface: "other" })

    await click(exportButton)
    expect(status.textContent).toBe("")
    expect(gtag).toHaveBeenCalledTimes(1)
    expect(exportButton.disabled).toBe(false)
  })

  it("announces fallback and re-enables button on render, encode, or share failures", async () => {
    const render = vi.spyOn(factCard, "renderAboutFactCardCanvas").mockReturnValueOnce(false).mockReturnValue(true)
    const share = vi
      .spyOn(canvasCards, "shareOrDownloadCanvasPng")
      .mockResolvedValueOnce(null)
      .mockRejectedValueOnce(new Error("share failed"))

    const { exportButton, status } = mount(false)
    for (let attempt = 1; attempt <= 3; attempt++) {
      await click(exportButton)
      expect(status.textContent, `attempt ${attempt}`).toContain("Không tạo được thẻ ảnh PNG")
      expect(exportButton.disabled).toBe(false)
    }
    expect(render).toHaveBeenCalledTimes(3)
    expect(share).toHaveBeenCalledTimes(2)
    expect(gtag).not.toHaveBeenCalled()
  })

  it("ignores rapid double-clicks and guards state updates after unmount", async () => {
    let fontsReady = () => {}
    vi.spyOn(canvasCards, "waitForCanvasFonts").mockReturnValue(new Promise<void>((done) => (fontsReady = done)))
    vi.spyOn(factCard, "renderAboutFactCardCanvas").mockReturnValue(true)
    const share = vi.spyOn(canvasCards, "shareOrDownloadCanvasPng").mockResolvedValue("downloaded")

    const { exportButton } = mount(true)
    await act(async () => {
      exportButton.click()
      exportButton.click()
    })
    expect(exportButton.disabled).toBe(true)
    expect(exportButton.getAttribute("aria-busy")).toBe("true")
    await act(async () => fontsReady())
    expect(share).toHaveBeenCalledTimes(1)

    // Unmount mid-flight: no share call or GA4 event should fire after unmount.
    let fontsReadyAfterUnmount = () => {}
    vi.spyOn(canvasCards, "waitForCanvasFonts").mockReturnValue(
      new Promise<void>((done) => (fontsReadyAfterUnmount = done))
    )
    share.mockClear()
    gtag.mockClear()
    await act(async () => exportButton.click())
    act(() => root.unmount())
    await act(async () => fontsReadyAfterUnmount())
    expect(share).not.toHaveBeenCalled()
    expect(gtag).not.toHaveBeenCalled()
  })
})
