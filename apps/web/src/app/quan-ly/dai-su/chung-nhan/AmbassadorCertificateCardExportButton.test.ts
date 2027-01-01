// @vitest-environment happy-dom
import { readFileSync } from "node:fs"
import { resolve } from "node:path"
import { act, createElement } from "react"
import { createRoot, type Root } from "react-dom/client"
import { renderToStaticMarkup } from "react-dom/server"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { clearToasts } from "@/components/ui/Toast"
import * as certCanvas from "@/lib/ambassador-certificate-card-canvas"
import * as canvasCards from "@/lib/canvas-cards"
import * as clientDownload from "@/lib/client-download"
import { installRadixDomPolyfills } from "@/test-utils/radix-dom"

import {
  AMBASSADOR_CERT_CARD_BUTTON_LABEL,
  AMBASSADOR_CERT_CARD_MODAL_TITLE,
  AmbassadorCertificateCardErrorBoundary,
  AmbassadorCertificateCardExportButton,
} from "./AmbassadorCertificateCardExportButton"

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined
}

const RAW_PALETTE_CLASS =
  /\b(?:bg|text|border(?:-[trblxyse])?|ring|outline|divide|fill|stroke|from|via|to)-(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose|white|black)(?:-\d+)?\b/

const SAMPLE_INPUT: certCanvas.AmbassadorCertificateCardInput = {
  holderDisplayName: "CLB Sinh viên Xanh",
  totalMatchedVnd: 3_000_000,
  totalMatchedCount: 6,
  verifiedCampaignCount: 2,
  giveMatchedVnd: 2_500_000,
  giveMatchedCount: 5,
  backMatchedVnd: 500_000,
  backMatchedCount: 1,
  generatedAtText: "25/11/2026 10:00",
  earliestLinkAtText: "10/11/2026",
  topCampaignTitle: "Xây trường Bản Mây",
  topCampaignStatementPath: "/chien-dich/xay-truong-ban-may/sao-ke",
  origin: "https://give.vn",
}

let container: HTMLDivElement
let root: Root
let restorePolyfills: () => void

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

describe("AmbassadorCertificateCardExportButton (Give v125D, DOS/Give#1660)", () => {
  it("uses semantic tokens only, lazy dynamic imports with .catch(() => {}), detached canvas, zero em-dashes, zero lookbehinds, and zero storage APIs", () => {
    const source = readFileSync(resolve(__dirname, "./AmbassadorCertificateCardExportButton.tsx"), "utf8")
    expect(source).toMatch(/^"use client"/m)
    expect(source).not.toMatch(
      /^import\s+(?!type\b).*from\s+["']@\/lib\/(?:canvas-cards|ambassador-certificate-card-canvas)["']/m
    )
    expect(source).toContain('import("@/lib/canvas-cards")')
    expect(source).toContain('import("@/lib/ambassador-certificate-card-canvas")')
    expect(source).toContain(".catch(() => {})")
    expect(source).toContain('document.createElement("canvas")')
    expect(source).not.toMatch(RAW_PALETTE_CLASS)
    expect(source).not.toContain("\u2014")
    expect(source).not.toContain("(?<=")
    expect(source).not.toContain("(?<!")
    expect(source).not.toMatch(/\b(?:localStorage|sessionStorage)\b/)
    expect(source).not.toContain("document.cookie")
  })

  it("renders a secondary min-h-11 print:hidden trigger button with no modal or canvas mounted before click", () => {
    const html = renderToStaticMarkup(createElement(AmbassadorCertificateCardExportButton, { input: SAMPLE_INPUT }))
    const doc = new DOMParser().parseFromString(html, "text/html")

    const btn = doc.querySelector<HTMLButtonElement>("[data-export-ambassador-cert-card]")
    expect(btn).not.toBeNull()
    expect(btn!.textContent).toContain(AMBASSADOR_CERT_CARD_BUTTON_LABEL)
    expect(btn!.className).toContain("btn-secondary")
    expect(btn!.className).toContain("min-h-11")
    expect(btn!.className).toContain("print:hidden")
    expect(doc.querySelector('[role="dialog"]')).toBeNull()
    expect(doc.querySelector("canvas")).toBeNull()
  })

  it("opens preview modal showing public statement QR and disclaimer, then exports via detached offscreen canvas", async () => {
    const renderSpy = vi.spyOn(certCanvas, "renderAmbassadorCertificateCardCanvas").mockReturnValue(true)
    const blob = new Blob(["png"], { type: "image/png" })
    vi.spyOn(canvasCards, "canvasToPngBlob").mockResolvedValue(blob)
    const shareSpy = vi.spyOn(clientDownload, "shareOrDownloadFile").mockResolvedValue("downloaded")

    act(() => {
      root.render(createElement(AmbassadorCertificateCardExportButton, { input: SAMPLE_INPUT }))
    })

    const trigger = container.querySelector<HTMLButtonElement>("[data-export-ambassador-cert-card]")!
    await act(async () => trigger.click())
    await flush()

    const dialog = document.body.querySelector<HTMLElement>('[role="dialog"]')!
    expect(dialog).not.toBeNull()
    expect(dialog.textContent).toContain(AMBASSADOR_CERT_CARD_MODAL_TITLE)
    expect(dialog.querySelector("[data-ambassador-cert-card-qr-summary]")?.textContent).toContain(
      "give.vn/chien-dich/xay-truong-ban-may/sao-ke"
    )
    const disclaimer = dialog.querySelector("[data-ambassador-cert-card-disclaimer]")!
    expect(disclaimer.textContent).toContain("không phải hóa đơn tài chính")
    expect(disclaimer.className).toContain("text-sm")
    expect(dialog.textContent).not.toContain("?ref=")
    expect(dialog.textContent).not.toContain("/quan-ly/")

    const previewCanvas = dialog.querySelector<HTMLCanvasElement>("[data-ambassador-cert-card-canvas]")!
    expect(previewCanvas).not.toBeNull()
    expect(previewCanvas.getAttribute("role")).toBe("img")

    renderSpy.mockClear()
    const downloadBtn = dialog.querySelector<HTMLButtonElement>("[data-ambassador-cert-card-download]")!
    await act(async () => downloadBtn.click())
    await flush()

    // Export MUST render to a detached offscreen canvas, never the preview canvas ref.
    expect(renderSpy).toHaveBeenCalledTimes(1)
    expect(renderSpy.mock.calls[0]?.[0]).not.toBe(previewCanvas)
    expect(shareSpy).toHaveBeenCalledTimes(1)
    expect(shareSpy.mock.calls[0]?.[0]).toBe(blob)
    expect(shareSpy.mock.calls[0]?.[1]).toMatchObject({
      filename: "give-chung-nhan-dai-su-lan-toa.png",
      preferShare: false,
    })
    expect(dialog.querySelector("[data-ambassador-cert-card-status]")?.textContent).toContain(
      "give-chung-nhan-dai-su-lan-toa.png"
    )
  })

  it("cancels an in-flight export if the modal is closed before PNG encoding resolves", async () => {
    vi.spyOn(certCanvas, "renderAmbassadorCertificateCardCanvas").mockReturnValue(true)
    let resolveBlob: (b: Blob | null) => void = () => {}
    vi.spyOn(canvasCards, "canvasToPngBlob").mockReturnValue(new Promise((done) => (resolveBlob = done)))
    const shareSpy = vi.spyOn(clientDownload, "shareOrDownloadFile").mockResolvedValue("downloaded")

    act(() => {
      root.render(createElement(AmbassadorCertificateCardExportButton, { input: SAMPLE_INPUT }))
    })

    const trigger = container.querySelector<HTMLButtonElement>("[data-export-ambassador-cert-card]")!
    await act(async () => trigger.click())
    await flush()

    const dialog = document.body.querySelector<HTMLElement>('[role="dialog"]')!
    const downloadBtn = dialog.querySelector<HTMLButtonElement>("[data-ambassador-cert-card-download]")!
    await act(async () => downloadBtn.click())

    // Close modal while PNG blob encoding is pending
    const closeBtn = dialog.querySelector<HTMLButtonElement>('[aria-label="Đóng"]')!
    await act(async () => closeBtn.click())
    await act(async () => resolveBlob(new Blob(["png"], { type: "image/png" })))
    await flush()

    expect(shareSpy).not.toHaveBeenCalled()
  })

  it("renders a role=alert fallback inside AmbassadorCertificateCardErrorBoundary", () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {})
    const Explode = () => {
      throw new Error("chunk failed")
    }
    try {
      act(() => {
        root.render(createElement(AmbassadorCertificateCardErrorBoundary, null, createElement(Explode)))
      })
      const alert = container.querySelector<HTMLElement>("[data-ambassador-cert-card-error]")!
      expect(alert).not.toBeNull()
      expect(alert.getAttribute("role")).toBe("alert")
      expect(alert.textContent).toContain("A4")
    } finally {
      errorSpy.mockRestore()
    }
  })
})
