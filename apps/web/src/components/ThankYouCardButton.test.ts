// @vitest-environment happy-dom
import { readFileSync } from "node:fs"
import { resolve } from "node:path"

import { act, createElement } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { formatVnd } from "@/lib/format"
import { ANONYMOUS_DONOR_CARD_LABEL, type ThankYouCardInput } from "@/lib/viral-sharing"

import { ThankYouCardButton, ThankYouCardErrorBoundary } from "./ThankYouCardButton"

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined
}

let container: HTMLDivElement
let root: Root
let drawnText: string[]
let initialHref: string
const originalShareDescriptor = Object.getOwnPropertyDescriptor(navigator, "share")
const originalCanShareDescriptor = Object.getOwnPropertyDescriptor(navigator, "canShare")

function createMockContext() {
  return {
    fillStyle: "",
    strokeStyle: "",
    lineWidth: 1,
    font: "",
    textAlign: "left",
    textBaseline: "top",
    fillRect: vi.fn(),
    beginPath: vi.fn(),
    moveTo: vi.fn(),
    lineTo: vi.fn(),
    quadraticCurveTo: vi.fn(),
    closePath: vi.fn(),
    fill: vi.fn(),
    stroke: vi.fn(),
    fillText: vi.fn((text: string) => {
      drawnText.push(text)
    }),
    measureText: vi.fn((text: string) => ({ width: text.length * 14 })),
  }
}

function cardFixture(overrides: Partial<ThankYouCardInput> = {}): ThankYouCardInput {
  return {
    kind: "donation",
    referenceCode: "GVABCDEFG",
    amount: 250_000,
    campaignTitle: "Bữa trưa cho em",
    campaignSlug: "bua-trua-cho-em",
    campaignType: "give",
    donorName: "Nguyễn Minh",
    isAnonymous: false,
    createdAt: "2026-11-20T03:00:00.000Z",
    origin: "https://give.vn",
    ...overrides,
  }
}

async function waitForThankYouDialog(): Promise<Element> {
  const start = Date.now()
  while (!document.querySelector('[role="dialog"]')) {
    if (Date.now() - start > 5000) {
      throw new Error("Timed out waiting for lazy ThankYouCardModal chunk")
    }
    await act(async () => {
      await new Promise((resolveFn) => setTimeout(resolveFn, 10))
    })
  }
  return document.querySelector('[role="dialog"]')!
}

beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  initialHref = window.location.href
  drawnText = []
  container = document.createElement("div")
  document.body.append(container)
  root = createRoot(container)
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(
    () => createMockContext() as unknown as CanvasRenderingContext2D
  )
  vi.spyOn(HTMLCanvasElement.prototype, "toBlob").mockImplementation((cb) => {
    cb(new Blob(["png"], { type: "image/png" }))
  })
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
  window.location.href = initialHref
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
  vi.restoreAllMocks()
})

describe("ThankYouCardButton (DOS/Give#313, lazy modal DOS/Give#1177)", () => {
  it("lazy-loads ThankYouCardModal via next/dynamic (ssr: false) with .catch() preload guard and zero static canvas/viral imports", () => {
    const src = readFileSync(resolve(__dirname, "ThankYouCardButton.tsx"), "utf8")
    expect(src).toContain('from "next/dynamic"')
    expect(src).toContain("ssr: false")
    expect(src).toContain('import("./ThankYouCardModal")')
    expect(src).toContain('import("./ThankYouCardModal").catch(() => {})')
    expect(src).not.toMatch(/^import\s+\{\s*ThankYouCardModal\b/m)
    expect(src).not.toContain("@/lib/canvas-cards")
    expect(src).not.toMatch(/^import\s+\{[^}]*buildThankYouCardModel[^}]*\}/m)
  })

  it("isolates modal chunk errors in ThankYouCardErrorBoundary with a Vietnamese alert fallback", () => {
    const consoleErrorSpy = vi.spyOn(console, "error").mockImplementation(() => {})
    function ThrowingChild(): null {
      throw new Error("ChunkLoadError")
    }

    try {
      act(() => {
        root.render(createElement(ThankYouCardErrorBoundary, null, createElement(ThrowingChild)))
      })

      const alert = container.querySelector('[role="alert"][data-thank-you-card-error]')
      expect(alert).not.toBeNull()
      expect(alert?.textContent).toContain("tải lại trang")
    } finally {
      consoleErrorSpy.mockRestore()
    }
  })

  it("shows VND amount clearly by default and completely omits it when the privacy toggle is enabled", async () => {
    const createUrl = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:thankyou-url")
    const revokeUrl = vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {})
    const clickedDownloads: Array<{ download: string; attached: boolean; display: string }> = []
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
      clickedDownloads.push({
        download: this.download,
        attached: document.body.contains(this),
        display: this.style.display,
      })
    })

    act(() => {
      root.render(createElement(ThankYouCardButton, { card: cardFixture() }))
    })

    const trigger = container.querySelector<HTMLButtonElement>("button")!
    expect(trigger.textContent).toContain("Tôi đã chung tay")

    act(() => {
      trigger.click()
    })

    const dialog = await waitForThankYouDialog()
    // Portaled into document.body (outside container / role="status")
    expect(container.querySelector('[role="dialog"]')).toBeNull()
    expect(dialog.textContent).toContain("Nguyễn Minh")
    expect(dialog.textContent).toContain("GVABCDEFG")
    expect(dialog.textContent).toContain(formatVnd(250_000))
    expect(drawnText).toContain(formatVnd(250_000))
    expect(drawnText).toContain("Tôi đã chung tay")
    expect(drawnText).toContain("GVABCDEFG")

    // Toggle "Ẩn số tiền trên thẻ"
    const checkbox = dialog.querySelector<HTMLInputElement>('input[type="checkbox"]')!
    expect(checkbox.checked).toBe(false)

    drawnText = []
    act(() => {
      checkbox.click()
    })
    expect(checkbox.checked).toBe(true)
    expect(dialog.textContent).toContain("Đã ẩn theo lựa chọn của bạn")
    expect(dialog.textContent).not.toContain("250.000")
    expect(drawnText.join(" ")).not.toContain("250.000")
    expect(drawnText.join(" ")).not.toContain("250000")

    // Download PNG
    const downloadBtn = [...dialog.querySelectorAll("button")].find((b) => b.textContent?.includes("Tải ảnh PNG"))!
    await act(async () => {
      downloadBtn.click()
    })
    expect(createUrl).toHaveBeenCalledTimes(1)
    expect(revokeUrl).not.toHaveBeenCalled()
    expect(clickedDownloads).toEqual([{ download: "give-chung-tay-gvabcdefg.png", attached: true, display: "none" }])
    expect(document.body.querySelector("a[download]")).toBeNull()
  })

  it("renders anonymous donor label when isAnonymous is true without leaking donorName", async () => {
    act(() => {
      root.render(
        createElement(ThankYouCardButton, {
          card: cardFixture({ donorName: "Tên riêng tư", isAnonymous: true }),
        })
      )
    })

    act(() => {
      container.querySelector<HTMLButtonElement>("button")!.click()
    })

    const dialog = await waitForThankYouDialog()
    // Portaled into document.body (outside container / role="status")
    expect(container.querySelector('[role="dialog"]')).toBeNull()
    expect(dialog.textContent).toContain(ANONYMOUS_DONOR_CARD_LABEL)
    expect(dialog.textContent).not.toContain("Tên riêng tư")
    expect(drawnText).toContain(ANONYMOUS_DONOR_CARD_LABEL)
    expect(drawnText.join(" ")).not.toContain("Tên riêng tư")
  })

  it("prefers active custom host over a vercel.app preview alias on the thank-you canvas URL (DOS/Give#785)", async () => {
    window.location.href = "https://beta.give.vn/donations/GVABCDEFG"

    act(() => {
      root.render(
        createElement(ThankYouCardButton, {
          card: cardFixture({ origin: "https://give-git-dev-metados.vercel.app" }),
        })
      )
    })

    act(() => {
      container.querySelector<HTMLButtonElement>("button")!.click()
    })

    await waitForThankYouDialog()
    expect(drawnText).toContain("Sao kê: beta.give.vn/chien-dich/bua-trua-cho-em/sao-ke")
    expect(drawnText.join(" ")).not.toContain("vercel.app")
  })

  it("supports 1-tap mobile Web Share Level 2 ('Chia sẻ / Lưu ảnh') with AbortError safety and fallback download (DOS/Give#808)", async () => {
    const shareSpy = vi.fn<(data?: ShareData) => Promise<void>>(async () => {})
    const canShareSpy = vi.fn((data?: ShareData) => Boolean(data?.files?.length))
    Object.defineProperty(navigator, "share", { configurable: true, writable: true, value: shareSpy })
    Object.defineProperty(navigator, "canShare", { configurable: true, writable: true, value: canShareSpy })

    vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:thankyou-fallback")
    vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {})
    const clickedDownloads: string[] = []
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
      clickedDownloads.push(this.download)
    })

    act(() => {
      root.render(createElement(ThankYouCardButton, { card: cardFixture() }))
    })

    act(() => {
      container.querySelector<HTMLButtonElement>("button")!.click()
    })

    const dialog = await waitForThankYouDialog()
    expect(dialog.querySelectorAll(".btn-primary")).toHaveLength(1)

    const shareBtn = dialog.querySelector<HTMLButtonElement>("[data-thank-you-share]")!
    const downloadBtn = dialog.querySelector<HTMLButtonElement>("[data-thank-you-download]")!
    expect(shareBtn.textContent).toContain("Chia sẻ / Lưu ảnh")
    expect(shareBtn.className).toContain("btn-primary")
    expect(shareBtn.className).toContain("min-h-11")
    expect(downloadBtn.className).toContain("btn-secondary")
    expect(downloadBtn.className).toContain("min-h-11")

    await act(async () => {
      shareBtn.click()
    })
    expect(shareSpy).toHaveBeenCalledTimes(1)
    expect(shareSpy.mock.calls[0]?.[0]?.files?.[0]?.name).toBe("give-chung-tay-gvabcdefg.png")
    expect(clickedDownloads).toHaveLength(0)

    // AbortError user cancel does not trigger fallback download or error message
    shareSpy.mockRejectedValueOnce(new DOMException("Cancelled", "AbortError"))
    await act(async () => {
      shareBtn.click()
    })
    expect(clickedDownloads).toHaveLength(0)
    expect(dialog.textContent).not.toContain("Không tạo được ảnh PNG")

    // Non-abort share error falls back seamlessly to Firefox-safe PNG download
    shareSpy.mockRejectedValueOnce(new DOMException("Not allowed", "NotAllowedError"))
    await act(async () => {
      shareBtn.click()
    })
    expect(clickedDownloads).toEqual(["give-chung-tay-gvabcdefg.png"])
  })
})
