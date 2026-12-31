// @vitest-environment happy-dom
import { act, createElement } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { clearToasts } from "@/components/ui/Toast"
import * as canvasCards from "@/lib/canvas-cards"
import * as pitchCard from "@/lib/organizer-pitch-card-canvas"

import {
  ORGANIZER_PITCH_CARD_EXPORT_BUTTON_LABEL,
  OrganizerPitchCardExportButton,
} from "./OrganizerPitchCardExportButton"

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined
}

let container: HTMLDivElement
let root: Root
let gtag: ReturnType<typeof vi.fn>

beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  clearToasts()
  window.history.replaceState({}, "", "/don-vi-to-chuc")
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
})

function mount(realtimeEnabled = true) {
  act(() => root.render(createElement(OrganizerPitchCardExportButton, { realtimeEnabled })))
  return {
    button: container.querySelector<HTMLButtonElement>("[data-export-organizer-pitch-card]")!,
    status: container.querySelector<HTMLElement>("[data-organizer-pitch-card-status]")!,
  }
}

async function click(button: HTMLButtonElement) {
  await act(async () => button.click())
}

describe("OrganizerPitchCardExportButton (Give v115D, DOS/Give#1549)", () => {
  it("renders a secondary, 44px, print-hidden button with a polite status region", () => {
    const { button, status } = mount()
    expect(button.textContent).toBe(ORGANIZER_PITCH_CARD_EXPORT_BUTTON_LABEL)
    expect(button.className).toContain("btn-secondary")
    expect(button.className.split(/\s+/)).toEqual(expect.arrayContaining(["min-h-11", "print:hidden"]))
    expect(status.getAttribute("role")).toBe("status")
    expect(status.getAttribute("aria-live")).toBe("polite")
    expect(status.textContent).toBe("")
  })

  it.each([true, false])("downloads the card for realtimeEnabled=%s with no network request", async (flag) => {
    const fetchSpy = vi.spyOn(globalThis, "fetch")
    const render = vi.spyOn(pitchCard, "renderOrganizerPitchCardCanvas").mockReturnValue(true)
    const share = vi.spyOn(canvasCards, "shareOrDownloadCanvasPng").mockResolvedValue("downloaded")
    const { button, status } = mount(flag)
    await click(button)

    expect(render.mock.calls[0]?.[1]).toEqual(pitchCard.buildOrganizerPitchCardModel({ realtimeEnabled: flag }))
    expect(share.mock.calls[0]?.[1]).toMatchObject({
      filename: pitchCard.ORGANIZER_PITCH_CARD_FILENAME,
      preferShare: true,
    })
    expect(status.textContent).toContain("Đã tải thẻ ảnh")
    expect(gtag).toHaveBeenCalledExactlyOnceWith("event", "share_click", { channel: "copy", surface: "other" })
    expect(fetchSpy).not.toHaveBeenCalled()
  })

  it("tracks a native share, and stays silent when the user cancels it", async () => {
    vi.spyOn(pitchCard, "renderOrganizerPitchCardCanvas").mockReturnValue(true)
    vi.spyOn(canvasCards, "shareOrDownloadCanvasPng").mockResolvedValueOnce("shared").mockResolvedValueOnce("aborted")
    const { button, status } = mount()
    await click(button)
    expect(status.textContent).toContain("Đã mở bảng chia sẻ")
    expect(gtag).toHaveBeenCalledExactlyOnceWith("event", "share_click", { channel: "native", surface: "other" })

    await click(button)
    expect(status.textContent).toBe("")
    expect(gtag).toHaveBeenCalledTimes(1)
    expect(button.disabled).toBe(false)
  })

  it("announces a fallback and re-enables the button when the card cannot be drawn, encoded or shared", async () => {
    const render = vi
      .spyOn(pitchCard, "renderOrganizerPitchCardCanvas")
      .mockReturnValueOnce(false)
      .mockReturnValue(true)
    const share = vi
      .spyOn(canvasCards, "shareOrDownloadCanvasPng")
      .mockResolvedValueOnce(null)
      .mockRejectedValueOnce(new Error("share failed"))
    const { button, status } = mount()
    for (let attempt = 1; attempt <= 3; attempt++) {
      await click(button)
      expect(status.textContent, `attempt ${attempt}`).toContain("Không tạo được thẻ ảnh PNG")
      expect(button.disabled).toBe(false)
    }
    expect(render).toHaveBeenCalledTimes(3)
    expect(share).toHaveBeenCalledTimes(2)
    expect(gtag).not.toHaveBeenCalled()
  })

  it("ignores a second click while an export is running", async () => {
    let fontsReady = () => {}
    vi.spyOn(canvasCards, "waitForCanvasFonts").mockReturnValue(new Promise<void>((done) => (fontsReady = done)))
    vi.spyOn(pitchCard, "renderOrganizerPitchCardCanvas").mockReturnValue(true)
    const share = vi.spyOn(canvasCards, "shareOrDownloadCanvasPng").mockResolvedValue("downloaded")
    const { button } = mount()
    await act(async () => {
      button.click()
      button.click()
    })
    expect(button.disabled).toBe(true)
    expect(button.getAttribute("aria-busy")).toBe("true")
    await act(async () => fontsReady())
    expect(share).toHaveBeenCalledTimes(1)
  })

  it("announces an unsupported status without throwing when document is undefined", async () => {
    const fonts = vi.spyOn(canvasCards, "waitForCanvasFonts")
    const { button, status } = mount()
    const propsKey = Object.keys(button).find((key) => key.startsWith("__reactProps$"))
    expect(propsKey).toBeDefined()
    const onClick = (button as unknown as Record<string, { onClick?: () => void }>)[propsKey!]?.onClick
    expect(onClick).toBeTypeOf("function")

    const originalDoc = globalThis.document
    Object.defineProperty(globalThis, "document", { value: undefined, configurable: true, writable: true })
    try {
      await act(async () => {
        onClick!()
      })
    } finally {
      Object.defineProperty(globalThis, "document", { value: originalDoc, configurable: true, writable: true })
    }

    expect(status.textContent).toBe("Trình duyệt hiện tại không hỗ trợ tạo thẻ ảnh PNG.")
    expect(fonts).not.toHaveBeenCalled()
    expect(button.disabled).toBe(false)
  })
})
