// @vitest-environment happy-dom
import { readFileSync } from "node:fs"
import { resolve } from "node:path"

import { act, createElement, type ReactNode } from "react"
import { createRoot } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import type { AmbassadorShareCardInput } from "@/lib/ambassador-share-card"

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined
}

const canvasMocks = vi.hoisted(() => ({
  render: vi.fn(() => true),
  waitForFonts: vi.fn(async () => {}),
  shareOrDownload: vi.fn<() => Promise<"shared" | "downloaded" | "aborted" | null>>(async () => "downloaded"),
  canShare: false,
}))

vi.mock("@/components/ui/ModalDialog", () => ({
  ModalDialog: ({ open, title, children }: { open: boolean; title: string; children: ReactNode }) =>
    open
      ? createElement("div", { role: "dialog", "aria-label": title }, createElement("h2", null, title), children)
      : null,
}))

vi.mock("@/lib/ambassador-share-card", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/ambassador-share-card")>()
  return {
    ...actual,
    renderAmbassadorShareCardCanvas: canvasMocks.render,
  }
})

vi.mock("@/lib/canvas-cards", () => ({
  waitForCanvasFonts: canvasMocks.waitForFonts,
  shareOrDownloadCanvasPng: canvasMocks.shareOrDownload,
}))

vi.mock("@/lib/client-download", () => ({
  subscribeCanShareNoop: () => () => {},
  getServerCanShareSnapshot: () => false,
  getCanShareImageFilesSnapshot: () => canvasMocks.canShare,
}))

const { AmbassadorShareCardModal } = await import("@/components/me/AmbassadorShareCardModal")

const SAMPLE_INPUT: AmbassadorShareCardInput = {
  campaign_slug: "xay-truong-ban-may",
  campaign_title: "Xây trường Bản Mây",
  campaign_type: "give",
  campaign_status: "live",
  ref_code: "ab23cd45ef",
  display_name: "CLB Sinh viên Xanh",
  matched_count: 5,
  matched_total_vnd: 2_000_000,
  origin: "https://give.vn",
}

beforeEach(() => {
  vi.clearAllMocks()
  canvasMocks.canShare = false
  canvasMocks.render.mockReturnValue(true)
  canvasMocks.shareOrDownload.mockResolvedValue("downloaded")
})

afterEach(() => {
  document.body.innerHTML = ""
})

describe("AmbassadorShareCardModal (Give v123C, #1637)", () => {
  it("uses semantic tokens only, zero U+2014 em-dashes, and zero lookbehinds", () => {
    const source = readFileSync(resolve(__dirname, "./AmbassadorShareCardModal.tsx"), "utf8")
    expect(source).not.toContain("\u2014")
    expect(source).not.toContain("(?<!")
    expect(source).not.toContain("(?<=")
    expect(source).not.toMatch(
      /\b(?:bg|text|border)-(?:emerald|green|gray|slate|zinc|neutral|red|amber|orange|blue)-\d{2,3}\b/
    )
  })

  it("renders canvas preview, copies Zalo/Facebook captions, and exports PNG cleanly", async () => {
    globalThis.IS_REACT_ACT_ENVIRONMENT = true
    const writeText = vi.fn<(text: string) => Promise<void>>(async () => {})
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText },
      configurable: true,
    })

    const container = document.createElement("div")
    document.body.appendChild(container)
    const root = createRoot(container)
    const ref = { current: null }

    try {
      await act(async () => {
        root.render(
          createElement(AmbassadorShareCardModal, {
            input: SAMPLE_INPUT,
            open: true,
            onClose: vi.fn(),
            returnFocusRef: ref,
          })
        )
      })

      expect(container.querySelector("h2")?.textContent).toBe("QR & Thẻ ảnh chia sẻ đại sứ")
      expect(container.querySelector("canvas")).not.toBeNull()
      expect(container.textContent).toContain("không gắn QR chuyển khoản ngân hàng")
      expect(container.textContent).not.toContain("\u2014")
      expect(canvasMocks.render).toHaveBeenCalled()

      // Copy Zalo caption
      await act(async () => {
        container.querySelector<HTMLButtonElement>('[data-ambassador-copy-caption="zalo"]')!.click()
      })
      expect(writeText).toHaveBeenCalledTimes(1)
      const zaloCaption = writeText.mock.calls[0][0]
      expect(zaloCaption).toContain("https://give.vn/chien-dich/xay-truong-ban-may?ref=ab23cd45ef")
      expect(zaloCaption).toContain("2.000.000")
      expect(zaloCaption).not.toContain("\u2014")
      expect(container.querySelector('[role="status"]')?.textContent).toBe("Đã sao chép caption Zalo.")

      // Download PNG
      await act(async () => {
        container.querySelector<HTMLButtonElement>("[data-ambassador-card-download]")!.click()
      })
      expect(canvasMocks.shareOrDownload).toHaveBeenCalledTimes(1)
      expect(container.querySelector('[role="status"]')?.textContent).toContain("Đã tải thẻ ảnh PNG 1080×1080")
    } finally {
      act(() => root.unmount())
    }
  })

  it("renders a graceful fallback with zero canvas for non-public campaigns or invalid ref codes", async () => {
    globalThis.IS_REACT_ACT_ENVIRONMENT = true
    const container = document.createElement("div")
    document.body.appendChild(container)
    const root = createRoot(container)
    const ref = { current: null }

    try {
      await act(async () => {
        root.render(
          createElement(AmbassadorShareCardModal, {
            input: { ...SAMPLE_INPUT, campaign_status: "suspended" },
            open: true,
            onClose: vi.fn(),
            returnFocusRef: ref,
          })
        )
      })
      expect(container.querySelector("canvas")).toBeNull()
      expect(container.textContent).toContain("chỉ khả dụng cho chiến dịch công khai")
    } finally {
      act(() => root.unmount())
    }
  })

  it("ignores stale async export completion after modal close and reopen", async () => {
    globalThis.IS_REACT_ACT_ENVIRONMENT = true
    let resolveShare: (value: "downloaded") => void = () => {}
    canvasMocks.shareOrDownload.mockImplementationOnce(
      () =>
        new Promise<"downloaded">((resolve) => {
          resolveShare = resolve
        })
    )

    const container = document.createElement("div")
    document.body.appendChild(container)
    const root = createRoot(container)
    const ref = { current: null }

    try {
      await act(async () => {
        root.render(
          createElement(AmbassadorShareCardModal, {
            input: SAMPLE_INPUT,
            open: true,
            onClose: vi.fn(),
            returnFocusRef: ref,
          })
        )
      })

      await act(async () => {
        container.querySelector<HTMLButtonElement>("[data-ambassador-card-download]")!.click()
      })

      // Close modal while export is still pending, then reopen
      await act(async () => {
        root.render(
          createElement(AmbassadorShareCardModal, {
            input: SAMPLE_INPUT,
            open: false,
            onClose: vi.fn(),
            returnFocusRef: ref,
          })
        )
      })
      await act(async () => {
        root.render(
          createElement(AmbassadorShareCardModal, {
            input: SAMPLE_INPUT,
            open: true,
            onClose: vi.fn(),
            returnFocusRef: ref,
          })
        )
      })

      // Resolve stale export from the previous open session
      await act(async () => {
        resolveShare("downloaded")
      })
      expect(container.querySelector('[role="status"]')?.textContent).toBe("")
    } finally {
      act(() => root.unmount())
    }
  })
})
