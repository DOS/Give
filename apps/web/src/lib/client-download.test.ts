// @vitest-environment happy-dom
/**
 * Unit tests for unified Firefox-safe Blob downloads & Web Share Level 2 image
 * sharing (`client-download.ts`, DOS/Give#808).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import {
  canShareImageFiles,
  createShareableFile,
  getCanShareImageFilesSnapshot,
  getServerCanShareSnapshot,
  isShareAbortError,
  OBJECT_URL_REVOKE_DELAY_MS,
  sanitizeDownloadFilename,
  sanitizePngFilename,
  shareOrDownloadFile,
  triggerBlobDownload,
} from "./client-download"

const originalCreateObjectURL = URL.createObjectURL
const originalRevokeObjectURL = URL.revokeObjectURL
const originalShareDescriptor = Object.getOwnPropertyDescriptor(navigator, "share")
const originalCanShareDescriptor = Object.getOwnPropertyDescriptor(navigator, "canShare")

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
  URL.createObjectURL = vi.fn(() => "blob:https://give.vn/test-export")
  URL.revokeObjectURL = vi.fn()
})

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
  URL.createObjectURL = originalCreateObjectURL
  URL.revokeObjectURL = originalRevokeObjectURL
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

describe("client-download filename & file helpers (DOS/Give#808)", () => {
  it("sanitizes path separators, preserves SVG/PNG extensions, and wraps Blobs into typed Files", () => {
    expect(sanitizeDownloadFilename(" give-poster.svg ")).toBe("give-poster.svg")
    expect(sanitizeDownloadFilename("../unsafe\\path/poster.svg")).toBe("..-unsafe-path-poster.svg")
    expect(sanitizeDownloadFilename("   ", "fallback.svg")).toBe("fallback.svg")

    expect(sanitizePngFilename("give-card")).toBe("give-card.png")
    expect(sanitizePngFilename("give-card.PNG")).toBe("give-card.PNG")
    expect(sanitizePngFilename("  ")).toBe("give-vietqr.png")

    const pngFile = createShareableFile(new Blob(["png"], { type: "image/png" }), "give-chung-tay")
    expect(pngFile.name).toBe("give-chung-tay.png")
    expect(pngFile.type).toBe("image/png")

    const svgFile = createShareableFile(
      new Blob(["<svg/>"], { type: "image/svg+xml;charset=utf-8" }),
      "poster.svg",
      "image/svg+xml"
    )
    expect(svgFile.name).toBe("poster.svg")
    expect(svgFile.type).toBe("image/svg+xml")
  })
})

describe("triggerBlobDownload Firefox DOM attachment & deferred revocation (DOS/Give#808)", () => {
  it("attaches a hidden <a> to document.body during .click(), removes it in finally, and defers URL revocation", () => {
    vi.useFakeTimers()
    let wasAttachedDuringClick = false
    let displayDuringClick = ""
    let downloadAttrDuringClick = ""
    let hrefDuringClick = ""

    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, "click")
    clickSpy.mockImplementation(function (this: HTMLAnchorElement) {
      wasAttachedDuringClick = document.body.contains(this)
      displayDuringClick = this.style.display
      downloadAttrDuringClick = this.download
      hrefDuringClick = this.href
    })

    const blob = new Blob(["png-bytes"], { type: "image/png" })
    triggerBlobDownload(blob, "give-poster-story.png")

    expect(clickSpy).toHaveBeenCalledTimes(1)
    expect(wasAttachedDuringClick).toBe(true)
    expect(displayDuringClick).toBe("none")
    expect(downloadAttrDuringClick).toBe("give-poster-story.png")
    expect(hrefDuringClick).toBe("blob:https://give.vn/test-export")
    expect(document.body.querySelectorAll("a")).toHaveLength(0)

    expect(URL.revokeObjectURL).not.toHaveBeenCalled()
    vi.advanceTimersByTime(OBJECT_URL_REVOKE_DELAY_MS - 1)
    expect(URL.revokeObjectURL).not.toHaveBeenCalled()
    vi.advanceTimersByTime(1)
    expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:https://give.vn/test-export")
  })

  it("removes the temporary <a> and still revokes the Object URL even if .click() throws", () => {
    vi.useFakeTimers()
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {
      throw new Error("Simulated click error")
    })

    const blob = new Blob(["png-bytes"], { type: "image/png" })
    expect(() => triggerBlobDownload(blob, "give-error.png")).toThrow("Simulated click error")

    expect(document.body.querySelectorAll("a")).toHaveLength(0)
    expect(URL.revokeObjectURL).not.toHaveBeenCalled()
    vi.advanceTimersByTime(OBJECT_URL_REVOKE_DELAY_MS)
    expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:https://give.vn/test-export")
  })
})

describe("canShareImageFiles & shareOrDownloadFile Web Share Level 2 flow (DOS/Give#808)", () => {
  it("feature-detects Web Share Level 2 safely and keeps SSR snapshot false", () => {
    expect(getServerCanShareSnapshot()).toBe(false)
    expect(canShareImageFiles(undefined)).toBe(false)

    setNavigatorShareMock({ share: undefined, canShare: undefined })
    expect(canShareImageFiles()).toBe(false)
    expect(getCanShareImageFilesSnapshot()).toBe(false)

    setNavigatorShareMock({
      share: async () => {},
      canShare: () => {
        throw new TypeError("Files unsupported")
      },
    })
    expect(canShareImageFiles()).toBe(false)
    expect(getCanShareImageFilesSnapshot()).toBe(false)

    setNavigatorShareMock({
      share: async () => {},
      canShare: (data) => Array.isArray(data?.files) && data.files[0]?.type === "image/png",
    })
    expect(canShareImageFiles()).toBe(true)
    expect(getCanShareImageFilesSnapshot()).toBe(true)

    expect(isShareAbortError(new DOMException("Cancelled", "AbortError"))).toBe(true)
    expect(isShareAbortError(Object.assign(new Error("Cancelled"), { name: "AbortError" }))).toBe(true)
    expect(isShareAbortError(new DOMException("Denied", "NotAllowedError"))).toBe(false)
    expect(isShareAbortError("AbortError")).toBe(false)
  })

  it("shares PNG file via navigator.share({ files, title, text }) without downloading when supported", async () => {
    const shareSpy = vi.fn<(data?: ShareData) => Promise<void>>(async () => {})
    const canShareSpy = vi.fn((data?: ShareData) => Boolean(data?.files?.length))
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {})

    const blob = new Blob(["png"], { type: "image/png" })
    const outcome = await shareOrDownloadFile(blob, {
      filename: "give-chung-tay-gvabcdefg.png",
      title: "Tôi đã chung tay",
      text: "Chiến dịch minh bạch trên Give.vn",
      nav: { share: shareSpy, canShare: canShareSpy },
    })

    expect(outcome).toBe("shared")
    expect(shareSpy).toHaveBeenCalledTimes(1)
    const payload = shareSpy.mock.calls[0]?.[0]
    expect(payload?.title).toBe("Tôi đã chung tay")
    expect(payload?.text).toBe("Chiến dịch minh bạch trên Give.vn")
    expect(payload?.files).toHaveLength(1)
    expect(payload?.files?.[0]?.name).toBe("give-chung-tay-gvabcdefg.png")
    expect(payload?.files?.[0]?.type).toBe("image/png")
    expect(clickSpy).not.toHaveBeenCalled()
    expect(URL.createObjectURL).not.toHaveBeenCalled()
  })

  it("falls back to files-only ShareData when canShare rejects extra title/text metadata", async () => {
    const shareSpy = vi.fn<(data?: ShareData) => Promise<void>>(async () => {})
    const canShareSpy = vi.fn((data?: ShareData) => Boolean(data?.files?.length) && !data?.title && !data?.text)

    const blob = new Blob(["png"], { type: "image/png" })
    const outcome = await shareOrDownloadFile(blob, {
      filename: "give-poster.png",
      title: "Poster chiến dịch",
      nav: { share: shareSpy, canShare: canShareSpy },
    })

    expect(outcome).toBe("shared")
    expect(shareSpy).toHaveBeenCalledTimes(1)
    expect(shareSpy.mock.calls[0]?.[0]?.title).toBeUndefined()
    expect(shareSpy.mock.calls[0]?.[0]?.files?.[0]?.name).toBe("give-poster.png")
  })

  it("returns 'aborted' silently on AbortError and falls back to Firefox-safe download on other failures or preferShare=false", async () => {
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {})
    const blob = new Blob(["png"], { type: "image/png" })

    // 1. User cancels native OS share sheet -> silent AbortError, zero download
    const abortOutcome = await shareOrDownloadFile(blob, {
      filename: "give-card.png",
      nav: {
        canShare: () => true,
        share: async () => {
          throw new DOMException("User cancelled", "AbortError")
        },
      },
    })
    expect(abortOutcome).toBe("aborted")
    expect(clickSpy).not.toHaveBeenCalled()

    // 2. Non-abort share error (e.g. expired transient activation) -> automatic download fallback
    const fallbackOutcome = await shareOrDownloadFile(blob, {
      filename: "give-card.png",
      nav: {
        canShare: () => true,
        share: async () => {
          throw new DOMException("Activation expired", "NotAllowedError")
        },
      },
    })
    expect(fallbackOutcome).toBe("downloaded")
    expect(clickSpy).toHaveBeenCalledTimes(1)

    // 3. Explicit direct download (`preferShare: false`) -> skips navigator.share even when available
    const shareNeverCalled = vi.fn(async () => {})
    const directOutcome = await shareOrDownloadFile(blob, {
      filename: "give-card-direct.png",
      preferShare: false,
      nav: {
        canShare: () => true,
        share: shareNeverCalled,
      },
    })
    expect(directOutcome).toBe("downloaded")
    expect(shareNeverCalled).not.toHaveBeenCalled()
    expect(clickSpy).toHaveBeenCalledTimes(2)
  })
})
