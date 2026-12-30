// @vitest-environment happy-dom
import { act, createElement } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { ShareButtons } from "@/components/ShareButtons"
import { installRadixDomPolyfills } from "@/test-utils/radix-dom"

import { CampaignShareSheet } from "./CampaignShareSheet"
import { LazyTransparencyProofCardButton, TransparencyProofCardErrorBoundary } from "./LazyTransparencyProofCardButton"
import { TransparencyProofCardModal } from "./TransparencyProofCardModal"

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined
}

let container: HTMLDivElement
let root: Root
let restorePolyfills: () => void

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
  restorePolyfills()
  vi.restoreAllMocks()
})

describe("TransparencyProofCardModal & ErrorBoundary (Give v103D — DOS/Give#1414)", () => {
  it("renders live SVG preview, toggles 1:1 vs 9:16 cleanly, shows sample badge, and exports SVG locally", () => {
    const createObjectUrlSpy = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:give-proof-card-test")
    const revokeObjectUrlSpy = vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {})
    const anchorClickSpy = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {})

    act(() => {
      root.render(
        createElement(TransparencyProofCardModal, {
          open: true,
          onOpenChange: vi.fn(),
          data: {
            slug: "nuoc-sach-ban-may",
            title: "Nước sạch Vùng cao Bản Mây (Dự án mẫu)",
            organizerName: "Quỹ Nước Sạch Bản Mây",
            organizerVerified: true,
            raisedVnd: 300_000_000,
            goalVnd: 300_000_000,
            isSample: true,
            origin: "https://give.vn",
          },
        })
      )
    })

    const modal = document.body.querySelector("[data-transparency-proof-card-modal]")!
    expect(modal).not.toBeNull()
    expect(modal.querySelector("[data-proof-card-sample-badge]")?.textContent?.trim()).toBe("Dự án mẫu")
    expect(modal.textContent).toContain("Quét để xem sao kê công khai — không phải mã chuyển tiền")
    expect(modal.textContent).toContain("give.vn/kiem-tra")

    // Default 1:1 preview uses isolated data:image/svg+xml <img>
    const previewImg = modal.querySelector<HTMLImageElement>("[data-proof-card-preview]")!
    expect(previewImg).not.toBeNull()
    expect(previewImg.getAttribute("data-proof-card-preview-format")).toBe("square")
    expect(previewImg.getAttribute("src")).toMatch(/^data:image\/svg\+xml;charset=utf-8,/)

    const decodedSquare = decodeURIComponent(previewImg.getAttribute("src")!.split(",")[1]!)
    expect(decodedSquare).toContain('width="1080" height="1080"')
    expect(decodedSquare).toContain("give.vn/trai-nghiem/nuoc-sach-ban-may")

    // Toggle to 9:16 Story format
    const storyBtn = modal.querySelector<HTMLButtonElement>('[data-proof-card-format="story"]')!
    act(() => {
      storyBtn.click()
    })

    expect(storyBtn.getAttribute("aria-pressed")).toBe("true")
    expect(previewImg.getAttribute("data-proof-card-preview-format")).toBe("story")
    const decodedStory = decodeURIComponent(previewImg.getAttribute("src")!.split(",")[1]!)
    expect(decodedStory).toContain('width="1080" height="1920"')

    // Download SVG locally
    const downloadSvgBtn = modal.querySelector<HTMLButtonElement>("[data-proof-card-download-svg]")!
    act(() => {
      downloadSvgBtn.click()
    })
    expect(createObjectUrlSpy).toHaveBeenCalledTimes(1)
    expect(anchorClickSpy).toHaveBeenCalledTimes(1)
    expect(modal.querySelector("[data-proof-card-status]")?.textContent).toContain("SVG")

    // Zero raw Tailwind palette classes & zero nested .card
    expect(modal.querySelector(".card")).toBeNull()
    expect(modal.innerHTML).not.toMatch(
      /\b(?:bg|text|border)-(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-\d{2,3}\b/
    )

    revokeObjectUrlSpy.mockRestore()
  })

  it("recovers gracefully via local chunk-error boundary without leaking error.message or error.stack", () => {
    const consoleErrorSpy = vi.spyOn(console, "error").mockImplementation(() => {})
    const ThrowingChild = (): never => {
      throw new Error("ChunkLoadError: secret-chunk-stack-trace-123")
    }
    const onReset = vi.fn()

    act(() => {
      root.render(createElement(TransparencyProofCardErrorBoundary, { onReset }, createElement(ThrowingChild)))
    })

    const alert = container.querySelector('[role="alert"][data-transparency-proof-card-error]')!
    expect(alert).not.toBeNull()
    expect(alert.textContent).toContain("Không tải được hộp thoại thẻ minh bạch")
    expect(alert.textContent).not.toContain("ChunkLoadError")
    expect(alert.textContent).not.toContain("secret-chunk-stack-trace-123")

    const retryBtn = alert.querySelector<HTMLButtonElement>("button")!
    act(() => {
      retryBtn.click()
    })
    expect(onReset).toHaveBeenCalledTimes(1)
    consoleErrorSpy.mockRestore()
  })

  it("wires optional proofCard into ShareButtons and derives proofCard cleanly inside CampaignShareSheet", () => {
    act(() => {
      root.render(
        createElement(ShareButtons, {
          path: "/chien-dich/xay-truong",
          title: "Xây trường Bản Mây",
          origin: "https://give.vn",
          proofCard: {
            slug: "xay-truong",
            title: "Xây trường Bản Mây",
            raisedVnd: 45_000_000,
            goalVnd: 100_000_000,
          },
        })
      )
    })

    const shareTrigger = container.querySelector<HTMLButtonElement>("[data-transparency-proof-card-trigger]")
    expect(shareTrigger).not.toBeNull()
    expect(shareTrigger?.textContent?.trim()).toBe("Thẻ minh bạch")

    act(() => {
      root.render(
        createElement(CampaignShareSheet, {
          slug: "xay-truong",
          title: "Xây trường Bản Mây",
          path: "/chien-dich/xay-truong",
          origin: "https://give.vn",
          posterData: {
            campaignId: "11111111-1111-4111-8111-111111111111",
            slug: "xay-truong",
            path: "/chien-dich/xay-truong",
            origin: "https://give.vn",
            type: "give",
            typeBadge: "Từ thiện",
            title: "Xây trường Bản Mây",
            organizerName: "Quỹ Bản Mây",
            organizerVerified: true,
            raisedLabel: "Đã nhận",
            raisedText: "45.000.000 ₫",
            goalText: "Mục tiêu 100.000.000 ₫",
            percent: 45,
            showProgressBar: true,
            raisedVnd: 45_000_000,
            goalVnd: 100_000_000,
            supportersCount: 25,
            verifiedStatementBadge: "Sao kê đối chiếu ngân hàng",
            vietQr: null,
          },
        })
      )
    })

    const openSheetBtn = container.querySelector<HTMLButtonElement>("[data-campaign-share-trigger]")!
    act(() => {
      openSheetBtn.click()
    })
    const sheet = document.body.querySelector("[data-campaign-share-sheet]")!
    expect(sheet.querySelector("[data-transparency-proof-card-trigger]")?.textContent?.trim()).toBe(
      "Thẻ minh bạch (PNG / SVG)"
    )
  })

  it("recovers cleanly when the first dynamic chunk import rejects and a retry succeeds", async () => {
    const consoleErrorSpy = vi.spyOn(console, "error").mockImplementation(() => {})
    let attempts = 0
    const loadModal = vi.fn(() => {
      attempts += 1
      if (attempts === 1) {
        return Promise.reject(new Error("ChunkLoadError: simulated offline failure"))
      }
      return Promise.resolve(TransparencyProofCardModal)
    })

    act(() => {
      root.render(
        createElement(LazyTransparencyProofCardButton, {
          data: {
            slug: "nuoc-sach-ban-may",
            title: "Nước sạch Bản Mây",
            raisedVnd: 100_000_000,
            goalVnd: 100_000_000,
            isSample: true,
          },
          loadModal,
        })
      )
    })

    // First click triggers failed chunk load
    const trigger = container.querySelector<HTMLButtonElement>("[data-transparency-proof-card-trigger]")!
    await act(async () => {
      trigger.click()
      await new Promise((resolve) => setTimeout(resolve, 25))
    })

    expect(loadModal).toHaveBeenCalledTimes(1)
    const retryBtn = container.querySelector<HTMLButtonElement>("[data-transparency-proof-card-retry]")
    expect(retryBtn).not.toBeNull()

    // Clicking "Thử lại" creates a fresh dynamic loader and opens the modal cleanly
    await act(async () => {
      retryBtn!.click()
      await new Promise((resolve) => setTimeout(resolve, 25))
    })

    expect(loadModal).toHaveBeenCalledTimes(2)
    expect(document.body.querySelector("[data-transparency-proof-card-modal]")).not.toBeNull()
    consoleErrorSpy.mockRestore()
  })
})
