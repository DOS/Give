// @vitest-environment happy-dom
import { readFileSync } from "node:fs"
import { resolve } from "node:path"
import { act, createElement } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { clearToasts } from "@/components/ui/Toast"
import * as canvasCards from "@/lib/canvas-cards"
import * as clientDownload from "@/lib/client-download"
import { buildDonationReceiptModel, type DonationReceiptInput, type DonationReceiptModel } from "@/lib/donation-receipt"
import * as receiptCanvas from "@/lib/receipt-card-canvas"
import { installRadixDomPolyfills } from "@/test-utils/radix-dom"

import {
  RECEIPT_CARD_BUTTON_LABEL,
  RECEIPT_CARD_INCLUDE_CODE_LABEL,
  ReceiptCardErrorBoundary,
  ReceiptCardExportButton,
} from "./ReceiptCardExportButton"

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined
}

const RAW_PALETTE_CLASS =
  /\b(?:bg|text|border(?:-[trblxyse])?|ring|outline|divide|fill|stroke|from|via|to)-(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose|white|black)(?:-\d+)?\b/

let container: HTMLDivElement
let root: Root
let restorePolyfills: () => void

function makeReceipt(overrides: Partial<DonationReceiptInput> = {}): DonationReceiptModel {
  const model = buildDonationReceiptModel({
    status: "received",
    receivedAmount: 250_000,
    referenceCode: "GVABCDEFG",
    createdAt: "2026-11-10T02:15:00.000Z",
    issuedAt: "2026-11-10T03:30:00.000Z",
    viewerKind: "donor",
    donorName: "Nguyễn Minh Bí Mật",
    isAnonymous: false,
    campaign: {
      title: "Bữa trưa cho em",
      slug: "nuoi-em",
      status: "live",
      type: "give",
    },
    organizer: {
      displayName: "Quỹ Bữa Trưa",
      verified: true,
    },
    origin: "https://give.vn",
    ...overrides,
  })
  if (!model) throw new Error("Expected valid receipt model")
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

describe("ReceiptCardExportButton (Give v124D, DOS/Give#1650)", () => {
  it("lazy-loads canvas modules strictly on click, has zero raw palette classes, zero em-dashes, and zero lookbehinds", () => {
    const source = readFileSync(resolve(__dirname, "./ReceiptCardExportButton.tsx"), "utf8")
    expect(source).toMatch(/^"use client"/m)
    expect(source).not.toMatch(/^import\s+(?!type\b).*from\s+["']@\/lib\/(?:canvas-cards|receipt-card-canvas)["']/m)
    expect(source).toContain('import("@/lib/canvas-cards")')
    expect(source).toContain('import("@/lib/receipt-card-canvas")')
    expect(source).not.toMatch(/onMouseEnter|onFocus/)
    expect(source).not.toMatch(RAW_PALETTE_CLASS)
    expect(source).not.toContain("\u2014")
    expect(source).not.toMatch(/\(\?<[!=]/)
    expect(source).not.toMatch(/localStorage|sessionStorage|document\.cookie/)
  })

  it("renders a secondary min-h-11 print:hidden trigger button with zero modal mounted before click", () => {
    act(() => {
      root.render(
        createElement(ReceiptCardExportButton, {
          receipt: makeReceipt(),
          qrUrl: "https://give.vn/chien-dich/nuoi-em/sao-ke",
        })
      )
    })

    const btn = container.querySelector<HTMLButtonElement>("[data-export-receipt-card]")!
    expect(btn).not.toBeNull()
    expect(btn.textContent).toContain(RECEIPT_CARD_BUTTON_LABEL)
    expect(btn.className).toContain("btn-secondary")
    expect(btn.className).toContain("min-h-11")
    expect(btn.className).toContain("print:hidden")
    expect(document.body.querySelector('[role="dialog"]')).toBeNull()
  })

  it("opens modal with masked GV... code by default, excludes donor PII, and supports in-memory toggle reset on close", async () => {
    const renderSpy = vi.spyOn(receiptCanvas, "renderReceiptCardCanvas").mockReturnValue(true)
    const blob = new Blob(["png"], { type: "image/png" })
    vi.spyOn(canvasCards, "canvasToPngBlob").mockResolvedValue(blob)
    const shareSpy = vi.spyOn(clientDownload, "shareOrDownloadFile").mockResolvedValue("downloaded")

    act(() => {
      root.render(
        createElement(ReceiptCardExportButton, {
          receipt: makeReceipt(),
          qrUrl: "https://give.vn/chien-dich/nuoi-em/sao-ke",
        })
      )
    })

    const trigger = container.querySelector<HTMLButtonElement>("[data-export-receipt-card]")!
    await act(async () => trigger.click())
    await flush()

    const dialog = document.body.querySelector<HTMLElement>('[role="dialog"]')!
    expect(dialog).not.toBeNull()
    expect(dialog.textContent).toContain(RECEIPT_CARD_INCLUDE_CODE_LABEL)
    expect(dialog.textContent).not.toContain("Nguyễn Minh Bí Mật")
    expect(dialog.querySelector("[data-receipt-card-code-preview]")?.textContent).toBe("GV•••••FG")
    expect(dialog.textContent).not.toContain("GVABCDEFG")
    expect(dialog.querySelector("[data-receipt-code-warning]")).toBeNull()
    expect(dialog.querySelector("[data-receipt-card-canvas]")?.getAttribute("role")).toBe("img")
    expect(renderSpy).toHaveBeenCalled()

    // Toggle in-memory reference code visibility ON
    const checkbox = dialog.querySelector<HTMLButtonElement>('[data-slot="checkbox"]')!
    await act(async () => checkbox.click())
    await flush()

    expect(dialog.querySelector("[data-receipt-card-code-preview]")?.textContent).toBe("GVABCDEFG")
    expect(dialog.querySelector("[data-receipt-code-warning]")).not.toBeNull()

    // Export PNG
    const downloadBtn = dialog.querySelector<HTMLButtonElement>("[data-receipt-card-download]")!
    await act(async () => downloadBtn.click())
    await flush()

    expect(shareSpy).toHaveBeenCalledTimes(1)
    expect(shareSpy.mock.calls[0]?.[0]).toBe(blob)
    expect(shareSpy.mock.calls[0]?.[1]).toMatchObject({
      filename: "give-bien-nhan-nuoi-em.png",
      preferShare: false,
    })
    expect(dialog.querySelector("[data-receipt-card-status]")?.textContent).toContain("Đã tải ảnh biên nhận PNG")

    // Close and reopen -> toggle must reset back to masked (false)
    const closeBtn = dialog.querySelector<HTMLButtonElement>('[aria-label="Đóng"]')!
    await act(async () => closeBtn.click())
    await flush()
    await act(async () => trigger.click())
    await flush()

    const reopened = document.body.querySelector<HTMLElement>('[role="dialog"]')!
    expect(reopened.querySelector("[data-receipt-card-code-preview]")?.textContent).toBe("GV•••••FG")
    expect(reopened.querySelector("[data-receipt-code-warning]")).toBeNull()
  })

  it("cancels an in-flight export if the modal is closed before PNG encoding resolves", async () => {
    vi.spyOn(receiptCanvas, "renderReceiptCardCanvas").mockReturnValue(true)
    let resolveBlob: (b: Blob | null) => void = () => {}
    vi.spyOn(canvasCards, "canvasToPngBlob").mockReturnValue(new Promise((done) => (resolveBlob = done)))
    const shareSpy = vi.spyOn(clientDownload, "shareOrDownloadFile").mockResolvedValue("downloaded")

    act(() => {
      root.render(
        createElement(ReceiptCardExportButton, {
          receipt: makeReceipt(),
          qrUrl: "https://give.vn/chien-dich/nuoi-em/sao-ke",
        })
      )
    })

    const trigger = container.querySelector<HTMLButtonElement>("[data-export-receipt-card]")!
    await act(async () => trigger.click())
    await flush()

    const dialog = document.body.querySelector<HTMLElement>('[role="dialog"]')!
    const checkbox = dialog.querySelector<HTMLButtonElement>('[data-slot="checkbox"]')!
    await act(async () => checkbox.click())
    const downloadBtn = dialog.querySelector<HTMLButtonElement>("[data-receipt-card-download]")!
    await act(async () => downloadBtn.click())

    // Close modal while canvasToPngBlob is still pending
    const closeBtn = dialog.querySelector<HTMLButtonElement>('[aria-label="Đóng"]')!
    await act(async () => closeBtn.click())
    await act(async () => resolveBlob(new Blob(["png"], { type: "image/png" })))
    await flush()

    expect(shareSpy).not.toHaveBeenCalled()
  })

  it("renders calm fallback alert when local ReceiptCardErrorBoundary catches an error", () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {})
    const Explode = () => {
      throw new Error("Modal crash")
    }

    act(() => {
      root.render(createElement(ReceiptCardErrorBoundary, null, createElement(Explode)))
    })

    const alert = container.querySelector<HTMLElement>("[data-receipt-card-error]")!
    expect(alert).not.toBeNull()
    expect(alert.getAttribute("role")).toBe("alert")
    expect(alert.textContent).toContain("in hoặc lưu PDF")
    errorSpy.mockRestore()
  })
})
