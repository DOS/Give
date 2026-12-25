// @vitest-environment happy-dom
/**
 * Unit and interaction tests for mobile-first VietQR PNG share/save
 * (`SaveQrButton`, DOS/Give#796): Web Share Level 2 file sharing detection,
 * `AbortError` silent cancel handling, fallback to direct PNG download, and
 * error announcement when SVG/Canvas decoding fails.
 */
import { act, createElement } from "react"
import { createRoot, type Root } from "react-dom/client"
import { renderToStaticMarkup } from "react-dom/server"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { canSharePngFiles, createQrPngFile, isShareAbortError, sanitizePngFilename, SaveQrButton } from "./SaveQrButton"

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined
}

const SAMPLE_SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><rect width="10" height="10" /></svg>'

let container: HTMLDivElement
let root: Root
const originalImage = globalThis.Image
const originalShareDescriptor = Object.getOwnPropertyDescriptor(navigator, "share")
const originalCanShareDescriptor = Object.getOwnPropertyDescriptor(navigator, "canShare")
const originalCreateObjectURL = URL.createObjectURL
const originalRevokeObjectURL = URL.revokeObjectURL
const originalGetContext = HTMLCanvasElement.prototype.getContext
const originalToBlob = HTMLCanvasElement.prototype.toBlob

function installSuccessfulCanvasAndImageMocks() {
  const fillRect = vi.fn()
  const drawImage = vi.fn()
  HTMLCanvasElement.prototype.getContext = vi.fn(() => ({
    fillStyle: "",
    imageSmoothingEnabled: true,
    fillRect,
    drawImage,
  })) as unknown as typeof HTMLCanvasElement.prototype.getContext

  HTMLCanvasElement.prototype.toBlob = vi.fn((callback: BlobCallback) => {
    callback(new Blob([new Uint8Array([137, 80, 78, 71])], { type: "image/png" }))
  })

  class FakeImage {
    onload: (() => void) | null = null
    onerror: (() => void) | null = null
    private currentSrc = ""

    get src() {
      return this.currentSrc
    }

    set src(value: string) {
      this.currentSrc = value
      queueMicrotask(() => this.onload?.())
    }
  }

  globalThis.Image = FakeImage as unknown as typeof Image
  URL.createObjectURL = vi.fn(() => "blob:https://give.dos.me/mock-qr")
  URL.revokeObjectURL = vi.fn()
  return { fillRect, drawImage }
}

function setNavigatorShareMock(opts: {
  share?: (data?: ShareData) => Promise<void>
  canShare?: (data?: ShareData) => boolean
}) {
  Object.defineProperty(navigator, "share", {
    configurable: true,
    writable: true,
    value: opts.share,
  })
  Object.defineProperty(navigator, "canShare", {
    configurable: true,
    writable: true,
    value: opts.canShare,
  })
}

beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  container = document.createElement("div")
  document.body.append(container)
  root = createRoot(container)
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
  globalThis.Image = originalImage
  URL.createObjectURL = originalCreateObjectURL
  URL.revokeObjectURL = originalRevokeObjectURL
  HTMLCanvasElement.prototype.getContext = originalGetContext
  HTMLCanvasElement.prototype.toBlob = originalToBlob
  if (originalShareDescriptor) {
    Object.defineProperty(navigator, "share", originalShareDescriptor)
  } else {
    Reflect.deleteProperty(navigator, "share")
  }
  if (originalCanShareDescriptor) {
    Object.defineProperty(navigator, "canShare", originalCanShareDescriptor)
  } else {
    Reflect.deleteProperty(navigator, "canShare")
  }
})

describe("SaveQrButton pure helpers (DOS/Give#796)", () => {
  it("normalizes PNG filenames, detects file-share capability, and classifies AbortError", () => {
    expect(sanitizePngFilename("give-GVABCDEFG.png")).toBe("give-GVABCDEFG.png")
    expect(sanitizePngFilename(" give-GVABCDEFG ")).toBe("give-GVABCDEFG.png")
    expect(sanitizePngFilename("../secret/qr")).toBe("..-secret-qr.png")
    expect(sanitizePngFilename("   ")).toBe("give-vietqr.png")

    const file = createQrPngFile(new Blob(["png"], { type: "image/png" }), "give-GVABCDEFG.png")
    expect(file.name).toBe("give-GVABCDEFG.png")
    expect(file.type).toBe("image/png")

    expect(canSharePngFiles(undefined)).toBe(false)
    expect(canSharePngFiles({ share: async () => {}, canShare: () => false })).toBe(false)
    expect(
      canSharePngFiles({
        share: async () => {},
        canShare: () => {
          throw new TypeError("Unsupported share payload")
        },
      })
    ).toBe(false)
    expect(
      canSharePngFiles({
        share: async () => {},
        canShare: (data) => Array.isArray(data?.files) && data.files[0]?.type === "image/png",
      })
    ).toBe(true)

    expect(isShareAbortError(new DOMException("The user aborted a request.", "AbortError"))).toBe(true)
    expect(isShareAbortError(Object.assign(new Error("cancelled"), { name: "AbortError" }))).toBe(true)
    expect(isShareAbortError(new DOMException("Not allowed", "NotAllowedError"))).toBe(false)
    expect(isShareAbortError(null)).toBe(false)
  })
})

describe("SaveQrButton rendering & mobile file share flow (DOS/Give#796)", () => {
  it("renders direct PNG download in SSR HTML and on desktop browsers without Web Share file support", async () => {
    setNavigatorShareMock({ share: undefined, canShare: undefined })
    const ssrHtml = renderToStaticMarkup(createElement(SaveQrButton, { svg: SAMPLE_SVG, filename: "give-QR.png" }))
    expect(ssrHtml).toContain("print:hidden")
    expect(ssrHtml).toContain("Lưu ảnh QR")
    expect(ssrHtml).not.toContain("Chia sẻ / Lưu vào Ảnh")

    const { fillRect, drawImage } = installSuccessfulCanvasAndImageMocks()
    let wasAttachedDuringClick = false
    let displayDuringClick = ""
    const anchorClickSpy = vi.spyOn(HTMLAnchorElement.prototype, "click")
    anchorClickSpy.mockImplementation(function (this: HTMLAnchorElement) {
      wasAttachedDuringClick = document.body.contains(this)
      displayDuringClick = this.style.display
    })

    try {
      act(() => {
        root.render(createElement(SaveQrButton, { svg: SAMPLE_SVG, filename: "give-QR.png" }))
      })

      expect(container.firstElementChild?.className).toContain("print:hidden")
      expect(container.querySelector("[data-save-qr-share]")).toBeNull()
      const downloadBtn = container.querySelector<HTMLButtonElement>("[data-save-qr-download]")!
      expect(downloadBtn.textContent).toContain("Lưu ảnh QR")
      expect(downloadBtn.className).toContain("min-h-11")

      await act(async () => {
        downloadBtn.click()
        await Promise.resolve()
      })

      expect(fillRect).toHaveBeenCalledWith(0, 0, 720, 720)
      expect(drawImage).toHaveBeenCalled()
      expect(anchorClickSpy).toHaveBeenCalledTimes(1)
      expect(wasAttachedDuringClick).toBe(true)
      expect(displayDuringClick).toBe("none")
      expect(document.body.querySelector("a[download]")).toBeNull()
      expect(URL.revokeObjectURL).not.toHaveBeenCalled()
    } finally {
      anchorClickSpy.mockRestore()
    }
  })

  it("shares PNG file natively via navigator.share({ files }) when supported and ignores AbortError cleanly", async () => {
    installSuccessfulCanvasAndImageMocks()
    const shareSpy = vi.fn<(data?: ShareData) => Promise<void>>(async () => {})
    const canShareSpy = vi.fn((data?: ShareData) => Boolean(data?.files?.length))
    setNavigatorShareMock({ share: shareSpy, canShare: canShareSpy })
    const anchorClickSpy = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {})

    try {
      act(() => {
        root.render(createElement(SaveQrButton, { svg: SAMPLE_SVG, filename: "give-GVABCDEFG.png" }))
      })

      expect(container.firstElementChild?.className).toContain("print:hidden")
      const shareBtn = container.querySelector<HTMLButtonElement>("[data-save-qr-share]")!
      const downloadBtn = container.querySelector<HTMLButtonElement>("[data-save-qr-download]")!
      expect(shareBtn.textContent).toContain("Chia sẻ / Lưu vào Ảnh")
      expect(shareBtn.className).toContain("btn-secondary")
      expect(downloadBtn.textContent).toContain("Lưu ảnh QR")
      expect(downloadBtn.className).toContain("min-h-11")

      await act(async () => {
        shareBtn.click()
        await Promise.resolve()
      })

      expect(shareSpy).toHaveBeenCalledTimes(1)
      const sharedFiles = shareSpy.mock.calls[0][0]?.files
      expect(sharedFiles).toHaveLength(1)
      expect(sharedFiles?.[0].name).toBe("give-GVABCDEFG.png")
      expect(sharedFiles?.[0].type).toBe("image/png")
      expect(anchorClickSpy).not.toHaveBeenCalled()
      expect(container.querySelector('[role="alert"]')).toBeNull()

      // Dismissing the native share sheet (AbortError) produces zero error and zero fallback download
      shareSpy.mockRejectedValueOnce(new DOMException("User cancelled share sheet", "AbortError"))
      await act(async () => {
        shareBtn.click()
        await Promise.resolve()
      })
      expect(anchorClickSpy).not.toHaveBeenCalled()
      expect(container.querySelector('[role="alert"]')).toBeNull()

      // Non-abort share rejection falls back seamlessly to direct PNG download
      shareSpy.mockRejectedValueOnce(new DOMException("Activation expired", "NotAllowedError"))
      await act(async () => {
        shareBtn.click()
        await Promise.resolve()
      })
      expect(anchorClickSpy).toHaveBeenCalledTimes(1)
      expect(container.querySelector('[role="alert"]')).toBeNull()
    } finally {
      anchorClickSpy.mockRestore()
    }
  })

  it("shows an accessible alert message if QR SVG rendering fails", async () => {
    setNavigatorShareMock({ share: undefined, canShare: undefined })
    class BrokenImage {
      onload: (() => void) | null = null
      onerror: (() => void) | null = null
      set src(_value: string) {
        queueMicrotask(() => this.onerror?.())
      }
    }
    globalThis.Image = BrokenImage as unknown as typeof Image

    act(() => {
      root.render(createElement(SaveQrButton, { svg: "<invalid", filename: "give-QR.png" }))
    })

    const downloadBtn = container.querySelector<HTMLButtonElement>("[data-save-qr-download]")!
    await act(async () => {
      downloadBtn.click()
      await Promise.resolve()
    })

    expect(container.querySelector('[role="alert"]')?.textContent).toBe("Không lưu được ảnh. Hãy chụp màn hình mã QR.")
  })
})
