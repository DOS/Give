// @vitest-environment happy-dom
import { readFileSync } from "node:fs"
import { resolve } from "node:path"
import { act, createElement } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { clearToasts } from "@/components/ui/Toast"
import * as canvasCards from "@/lib/canvas-cards"
import * as clientDownload from "@/lib/client-download"
import { buildPledgeReceiptModel, type PledgeReceiptInput, type PledgeReceiptModel } from "@/lib/pledge-receipt"
import * as pledgeReceiptCanvas from "@/lib/pledge-receipt-card-canvas"
import { installRadixDomPolyfills } from "@/test-utils/radix-dom"

import {
  PLEDGE_RECEIPT_CARD_BUTTON_LABEL,
  PLEDGE_RECEIPT_CARD_HIDE_AMOUNT_LABEL,
  PledgeReceiptCardErrorBoundary,
  PledgeReceiptCardExportButton,
} from "./PledgeReceiptCardExportButton"

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined
}

const RAW_PALETTE_CLASS =
  /\b(?:bg|text|border(?:-[trblxyse])?|ring|outline|divide|fill|stroke|from|via|to)-(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose|white|black)(?:-\d+)?\b/

let container: HTMLDivElement
let root: Root
let restorePolyfills: () => void

function makeReceipt(overrides: Partial<PledgeReceiptInput> = {}): PledgeReceiptModel {
  const model = buildPledgeReceiptModel({
    status: "paid",
    intendedAmount: 350_000,
    receivedAmount: 350_000,
    referenceCode: "GVBK2345",
    createdAt: "2026-11-10T02:15:00.000Z",
    issuedAt: "2026-11-10T03:30:00.000Z",
    backerName: "Nguyễn Minh Bí Mật",
    isAnonymous: false,
    hasRewardTier: true,
    rewardTierTitle: "Bản sớm",
    estimatedDelivery: "2027-03-01",
    balance: { refundedAmount: 0, refundOwedAmount: 0 },
    campaign: {
      title: "Đèn gỗ thủ công",
      slug: "den-go",
      status: "succeeded",
      type: "back",
    },
    organizer: {
      displayName: "Xưởng Đèn Gỗ",
      verified: true,
    },
    origin: "https://give.vn",
    ...overrides,
  })
  if (!model) throw new Error("Expected valid pledge receipt model")
  return model
}

beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  restorePolyfills = installRadixDomPolyfills()
  clearToasts()
  container = document.createElement("div")
  document.body.append(container)
  root = createRoot(container)
  vi.spyOn(canvasCards, "waitForCanvasFonts").mockResolvedValue(undefined)
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
  clearToasts()
  vi.restoreAllMocks()
  restorePolyfills()
})

async function flush() {
  await act(async () => {
    await new Promise((done) => setTimeout(done, 0))
  })
}

describe("PledgeReceiptCardExportButton (Give v125B, DOS/Give#1658)", () => {
  it("lazy-loads canvas modules strictly on click, has zero raw palette classes, zero em-dashes, zero lookbehinds, and no storage", () => {
    const source = readFileSync(resolve(__dirname, "./PledgeReceiptCardExportButton.tsx"), "utf8")
    expect(source).toMatch(/^"use client"/m)
    expect(source).not.toMatch(
      /^import\s+(?!type\b).*from\s+["']@\/lib\/(?:canvas-cards|pledge-receipt-card-canvas)["']/m
    )
    expect(source).toContain('import("@/lib/canvas-cards")')
    expect(source).toContain('import("@/lib/pledge-receipt-card-canvas")')
    expect(source).not.toMatch(/onMouseEnter|onFocus/)
    expect(source).not.toMatch(RAW_PALETTE_CLASS)
    expect(source).not.toContain("\u2014")
    expect(source).not.toMatch(/\(\?<[!=]/)
    expect(source).not.toMatch(/localStorage|sessionStorage|document\.cookie/)
  })

  it("renders a secondary min-h-11 print:hidden trigger button with zero modal mounted before click", () => {
    act(() => {
      root.render(
        createElement(PledgeReceiptCardExportButton, {
          receipt: makeReceipt(),
          qrUrl: "https://give.vn/chien-dich/den-go/sao-ke",
        })
      )
    })

    const btn = container.querySelector<HTMLButtonElement>("[data-export-pledge-receipt-card]")!
    expect(btn).not.toBeNull()
    expect(btn.textContent).toContain(PLEDGE_RECEIPT_CARD_BUTTON_LABEL)
    expect(btn.className).toContain("btn-secondary")
    expect(btn.className).toContain("min-h-11")
    expect(btn.className).toContain("print:hidden")
    expect(document.body.querySelector('[role="dialog"]')).toBeNull()
  })

  it("opens modal with zero PII / zero GV... code, toggles hideAmount in-memory, exports detached PNG, and resets toggle on close", async () => {
    const renderSpy = vi.spyOn(pledgeReceiptCanvas, "renderPledgeReceiptCardCanvas").mockReturnValue(true)
    const blob = new Blob(["png"], { type: "image/png" })
    vi.spyOn(canvasCards, "canvasToPngBlob").mockResolvedValue(blob)
    const shareSpy = vi.spyOn(clientDownload, "shareOrDownloadFile").mockResolvedValue("downloaded")

    act(() => {
      root.render(
        createElement(PledgeReceiptCardExportButton, {
          receipt: makeReceipt({
            intendedAmount: 350_000,
            receivedAmount: 500_000,
            balance: { refundedAmount: 100_000, refundOwedAmount: 50_000 },
          }),
          qrUrl: "https://give.vn/chien-dich/den-go/sao-ke",
        })
      )
    })

    const trigger = container.querySelector<HTMLButtonElement>("[data-export-pledge-receipt-card]")!
    await act(async () => trigger.click())
    await flush()

    const dialog = document.body.querySelector<HTMLElement>('[role="dialog"]')!
    expect(dialog).not.toBeNull()
    expect(dialog.textContent).toContain(PLEDGE_RECEIPT_CARD_HIDE_AMOUNT_LABEL)
    expect(dialog.textContent).toContain("Bản sớm")
    expect(dialog.textContent).not.toContain("Nguyễn Minh Bí Mật")
    expect(dialog.textContent).not.toContain("GVBK2345")
    expect(dialog.querySelector("[data-pledge-receipt-card-amount-preview]")?.textContent).toBe("500.000 ₫")
    expect(dialog.querySelector("[data-pledge-receipt-hide-amount-note]")).toBeNull()
    const previewCanvas = dialog.querySelector<HTMLCanvasElement>("[data-pledge-receipt-card-canvas]")!
    expect(previewCanvas.getAttribute("role")).toBe("img")
    expect(renderSpy).toHaveBeenCalled()

    // Toggle hideAmount ON
    const checkbox = dialog.querySelector<HTMLButtonElement>('[data-slot="checkbox"]')!
    await act(async () => checkbox.click())
    await flush()

    expect(dialog.querySelector("[data-pledge-receipt-card-amount-preview]")?.textContent).toBe("Đã ẩn số tiền")
    const hideNote = dialog.querySelector("[data-pledge-receipt-hide-amount-note]")!
    expect(hideNote).not.toBeNull()
    expect(hideNote.className).toContain("text-sm")

    // Export PNG uses a detached offscreen canvas (never the preview DOM canvas)
    const callsBeforeExport = renderSpy.mock.calls.length
    const downloadBtn = dialog.querySelector<HTMLButtonElement>("[data-pledge-receipt-card-download]")!
    await act(async () => downloadBtn.click())
    await flush()

    expect(renderSpy.mock.calls.length).toBeGreaterThan(callsBeforeExport)
    const exportCall = renderSpy.mock.calls[renderSpy.mock.calls.length - 1]!
    expect(exportCall[0]).not.toBe(previewCanvas)
    expect(exportCall[1].hideAmount).toBe(true)
    expect(exportCall[1].amountText).toBeNull()

    expect(shareSpy).toHaveBeenCalledTimes(1)
    expect(shareSpy.mock.calls[0]?.[0]).toBe(blob)
    expect(shareSpy.mock.calls[0]?.[1]).toMatchObject({
      filename: "give-bien-nhan-dong-hanh-den-go.png",
      preferShare: false,
    })
    expect(dialog.querySelector("[data-pledge-receipt-card-status]")?.textContent).toContain("Đã tải ảnh biên nhận PNG")

    // Close and reopen -> hideAmount resets back to false
    const closeBtn = dialog.querySelector<HTMLButtonElement>('[aria-label="Đóng"]')!
    await act(async () => closeBtn.click())
    await flush()
    await act(async () => trigger.click())
    await flush()

    const reopened = document.body.querySelector<HTMLElement>('[role="dialog"]')!
    expect(reopened.querySelector("[data-pledge-receipt-card-amount-preview]")?.textContent).toBe("500.000 ₫")
    expect(reopened.querySelector("[data-pledge-receipt-hide-amount-note]")).toBeNull()
  })

  it("cancels an in-flight export if the modal is closed before PNG encoding resolves", async () => {
    vi.spyOn(pledgeReceiptCanvas, "renderPledgeReceiptCardCanvas").mockReturnValue(true)
    let resolveBlob: (b: Blob | null) => void = () => {}
    vi.spyOn(canvasCards, "canvasToPngBlob").mockReturnValue(new Promise((done) => (resolveBlob = done)))
    const shareSpy = vi.spyOn(clientDownload, "shareOrDownloadFile").mockResolvedValue("downloaded")

    act(() => {
      root.render(
        createElement(PledgeReceiptCardExportButton, {
          receipt: makeReceipt(),
          qrUrl: "https://give.vn/chien-dich/den-go/sao-ke",
        })
      )
    })

    const trigger = container.querySelector<HTMLButtonElement>("[data-export-pledge-receipt-card]")!
    await act(async () => trigger.click())
    await flush()

    const dialog = document.body.querySelector<HTMLElement>('[role="dialog"]')!
    const downloadBtn = dialog.querySelector<HTMLButtonElement>("[data-pledge-receipt-card-download]")!
    await act(async () => downloadBtn.click())

    // Close modal while canvasToPngBlob is still pending
    const closeBtn = dialog.querySelector<HTMLButtonElement>('[aria-label="Đóng"]')!
    await act(async () => closeBtn.click())
    await act(async () => resolveBlob(new Blob(["png"], { type: "image/png" })))
    await flush()

    expect(shareSpy).not.toHaveBeenCalled()
  })

  it("renders calm fallback alert when local PledgeReceiptCardErrorBoundary catches an error", () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {})
    const Explode = () => {
      throw new Error("Modal crash")
    }

    act(() => {
      root.render(createElement(PledgeReceiptCardErrorBoundary, null, createElement(Explode)))
    })

    const alert = container.querySelector<HTMLElement>("[data-pledge-receipt-card-error]")!
    expect(alert).not.toBeNull()
    expect(alert.getAttribute("role")).toBe("alert")
    expect(alert.textContent).toContain("in hoặc lưu PDF")
    errorSpy.mockRestore()
  })
})
