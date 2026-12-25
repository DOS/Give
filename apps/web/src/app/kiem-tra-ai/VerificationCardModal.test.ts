// @vitest-environment happy-dom
/**
 * Interaction tests for `VerificationCardModal` (`/kiem-tra-ai`, DOS/Give#616, #808):
 * Firefox-safe DOM-attached PNG/SVG downloads and 1-tap mobile Web Share Level 2
 * image sharing with silent `AbortError` handling and automatic download fallback.
 */
import { act, createElement } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { SCREENING_DISCLAIMER_VI, type ScreeningReport } from "@/lib/ai-screening/types"
import type { VerificationCardInput } from "@/lib/verification-card"
import { installRadixDomPolyfills } from "@/test-utils/radix-dom"

import { VerificationCardModal } from "./VerificationCardModal"

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined
}

let container: HTMLDivElement
let root: Root
let restorePolyfills: () => void
const originalShareDescriptor = Object.getOwnPropertyDescriptor(navigator, "share")
const originalCanShareDescriptor = Object.getOwnPropertyDescriptor(navigator, "canShare")
const originalGetContext = HTMLCanvasElement.prototype.getContext
const originalToBlob = HTMLCanvasElement.prototype.toBlob

function makeSampleCardInput(): VerificationCardInput {
  const report: ScreeningReport = {
    overallScore: 18,
    riskLevel: "low",
    trustLabelVi: "Tín hiệu minh bạch ổn định",
    summaryVi: "Không phát hiện cờ cảnh báo nghiêm trọng.",
    pillars: {
      phone: { pillar: "phone", labelVi: "Số điện thoại", score: 10, level: "low", checked: true, signals: [] },
      bank_account: {
        pillar: "bank_account",
        labelVi: "Tài khoản nhận tiền",
        score: 15,
        level: "low",
        checked: true,
        signals: [],
      },
      organizer: { pillar: "organizer", labelVi: "Người tổ chức", score: 20, level: "low", checked: true, signals: [] },
      campaign_content: {
        pillar: "campaign_content",
        labelVi: "Nội dung & Nghị định 93",
        score: 20,
        level: "low",
        checked: true,
        signals: [],
      },
    },
    signals: [],
    dosafe: { status: "ok", verdicts: [] },
    ai: { status: "skipped", decree93Gaps: [], recommendedChecksVi: [] },
    disclaimerVi: SCREENING_DISCLAIMER_VI,
    checkedAt: "2026-12-16T08:00:00.000Z",
  }

  return {
    report,
    subjectLabel: "Quỹ Áo Ấm Vùng Cao",
    phoneRawOrMasked: "0912345678",
    accountRawOrMasked: "19034567890123",
    bankName: "Techcombank",
    checkedAtIso: "2026-12-16T08:00:00.000Z",
  }
}

function installMockCanvas2D(blobResult: Blob | null = new Blob(["png"], { type: "image/png" })) {
  const mockCtx = new Proxy(
    {
      measureText: (text: string) => ({ width: text.length * 10 }),
    },
    {
      get(target, prop) {
        if (prop in target) return target[prop as keyof typeof target]
        return () => {}
      },
      set() {
        return true
      },
    }
  )

  HTMLCanvasElement.prototype.getContext = vi.fn(
    () => mockCtx as unknown as CanvasRenderingContext2D
  ) as unknown as HTMLCanvasElement["getContext"]
  HTMLCanvasElement.prototype.toBlob = vi.fn((cb) => cb(blobResult))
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
  restorePolyfills = installRadixDomPolyfills()
  container = document.createElement("div")
  document.body.append(container)
  root = createRoot(container)
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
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
  vi.restoreAllMocks()
  restorePolyfills()
})

describe("VerificationCardModal Firefox-safe download & mobile Web Share (DOS/Give#808)", () => {
  it("downloads PNG via DOM-attached hidden <a> on desktop and falls back cleanly to SVG when Canvas blob fails", async () => {
    setNavigatorShareMock({ share: undefined, canShare: undefined })
    installMockCanvas2D(new Blob(["png"], { type: "image/png" }))

    const createUrlSpy = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:https://give.vn/verify-card")
    const revokeUrlSpy = vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {})
    const clickedAnchors: Array<{ download: string; attached: boolean; display: string }> = []
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
      clickedAnchors.push({
        download: this.download,
        attached: document.body.contains(this),
        display: this.style.display,
      })
    })

    act(() => {
      root.render(
        createElement(VerificationCardModal, {
          open: true,
          onOpenChange: () => {},
          cardInput: makeSampleCardInput(),
        })
      )
    })

    const modal = document.body.querySelector("[data-verification-card-modal]")!
    expect(modal.querySelector("[data-share-card-png]")).toBeNull()
    expect(modal.querySelectorAll(".btn-primary")).toHaveLength(1)

    const downloadBtn = modal.querySelector<HTMLButtonElement>("[data-download-card-png]")!
    expect(downloadBtn.className).toContain("min-h-11")
    expect(downloadBtn.textContent).toContain("Tải ảnh PNG")

    await act(async () => {
      downloadBtn.click()
    })

    expect(createUrlSpy).toHaveBeenCalledTimes(1)
    expect(revokeUrlSpy).not.toHaveBeenCalled()
    expect(clickedAnchors).toEqual([{ download: "give-kiem-tra-an-toan-1x1.png", attached: true, display: "none" }])
    expect(document.body.querySelector("a[download]")).toBeNull()
    expect(modal.querySelector("[data-card-copy-status]")?.textContent).toContain("Đã tải xuống ảnh PNG")

    // Simulate Canvas PNG encoding failure -> falls back to Firefox-safe SVG download
    installMockCanvas2D(null)
    await act(async () => {
      downloadBtn.click()
    })
    expect(clickedAnchors[1]).toEqual({ download: "give-kiem-tra-an-toan-1x1.svg", attached: true, display: "none" })
    expect(modal.querySelector("[data-card-copy-status]")?.textContent).toContain("SVG")
  })

  it("exposes 1-tap 'Chia sẻ / Lưu ảnh' on Web Share Level 2 mobile browsers with AbortError safety and fallback download", async () => {
    installMockCanvas2D(new Blob(["png"], { type: "image/png" }))
    const shareSpy = vi.fn<(data?: ShareData) => Promise<void>>(async () => {})
    const canShareSpy = vi.fn((data?: ShareData) => Boolean(data?.files?.length))
    setNavigatorShareMock({ share: shareSpy, canShare: canShareSpy })

    vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:https://give.vn/verify-fallback")
    vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {})
    const clickedDownloads: string[] = []
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
      clickedDownloads.push(this.download)
    })

    act(() => {
      root.render(
        createElement(VerificationCardModal, {
          open: true,
          onOpenChange: () => {},
          cardInput: makeSampleCardInput(),
        })
      )
    })

    const modal = document.body.querySelector("[data-verification-card-modal]")!
    expect(modal.querySelectorAll(".btn-primary")).toHaveLength(1)

    const shareBtn = modal.querySelector<HTMLButtonElement>("[data-share-card-png]")!
    const downloadBtn = modal.querySelector<HTMLButtonElement>("[data-download-card-png]")!
    expect(shareBtn.textContent).toContain("Chia sẻ / Lưu ảnh")
    expect(shareBtn.className).toContain("btn-primary")
    expect(shareBtn.className).toContain("min-h-11")
    expect(downloadBtn.className).toContain("btn-secondary")
    expect(downloadBtn.className).toContain("min-h-11")

    // 1-tap native file share
    await act(async () => {
      shareBtn.click()
    })
    expect(shareSpy).toHaveBeenCalledTimes(1)
    expect(shareSpy.mock.calls[0]?.[0]?.files?.[0]?.name).toBe("give-kiem-tra-an-toan-1x1.png")
    expect(clickedDownloads).toHaveLength(0)

    // Dismissing native share sheet (AbortError) produces zero fallback download
    shareSpy.mockRejectedValueOnce(new DOMException("User cancelled", "AbortError"))
    await act(async () => {
      shareBtn.click()
    })
    expect(clickedDownloads).toHaveLength(0)

    // Non-abort share error falls back seamlessly to Firefox-safe PNG download
    shareSpy.mockRejectedValueOnce(new DOMException("Expired activation", "NotAllowedError"))
    await act(async () => {
      shareBtn.click()
    })
    expect(clickedDownloads).toEqual(["give-kiem-tra-an-toan-1x1.png"])
  })

  it("renders neutral grey 'Chưa đủ dữ liệu để kết luận' preview and captions for unverified/insufficient reports, never green 'Rủi ro thấp' (DOS/Give#1039)", () => {
    setNavigatorShareMock({ share: undefined, canShare: undefined })

    // makeSampleCardInput() has low riskLevel but zero verified platform signals -> neutral safety rule applies
    act(() => {
      root.render(
        createElement(VerificationCardModal, {
          open: true,
          onOpenChange: () => {},
          cardInput: makeSampleCardInput(),
        })
      )
    })

    const modal = document.body.querySelector("[data-verification-card-modal]")!
    expect(modal.getAttribute("data-card-verdict-tone")).toBe("neutral")

    // Modal header badge wraps cleanly inside min-w-0 containers on narrow phones (DOS/Give#1310)
    const header = modal.querySelector('[data-slot="dialog-header"]')!
    expect(header.className.split(/\s+/)).toContain("min-w-0")
    const modalBadge = Array.from(header.querySelectorAll("span")).find((el) =>
      el.textContent?.includes("Nghị định 13 · Xử lý 100% trên trình duyệt")
    )
    expect(modalBadge).toBeDefined()
    expect(modalBadge!.parentElement?.className.split(/\s+/)).toContain("min-w-0")
    expect(modalBadge!.className.split(/\s+/)).toEqual(
      expect.arrayContaining(["h-auto", "min-h-6", "py-0.5", "leading-snug", "max-w-full", "whitespace-normal"])
    )
    expect(modalBadge!.className.split(/\s+/)).not.toContain("whitespace-nowrap")

    const previewImg = modal.querySelector<HTMLImageElement>("img[data-verification-card-preview]")!
    expect(previewImg.getAttribute("data-card-verdict-tone")).toBe("neutral")
    expect(previewImg.alt).toContain("Chưa đủ dữ liệu để kết luận")
    expect(previewImg.alt).not.toContain("Rủi ro thấp")

    const decodedSvg = decodeURIComponent(previewImg.src.replace(/^data:image\/svg\+xml;charset=utf-8,/, ""))
    expect(decodedSvg).toContain("Chưa đủ dữ liệu để kết luận")
    expect(decodedSvg).not.toContain("Rủi ro thấp")
    expect(decodedSvg).toContain('<rect x="0" y="0" width="1080" height="14" fill="#A3AAB8" />')

    const captionPreview = modal.querySelector("[data-card-caption-preview]")?.textContent ?? ""
    expect(captionPreview).toContain("Chưa đủ dữ liệu để kết luận")
    expect(captionPreview).not.toContain("Rủi ro thấp")
  })
})
