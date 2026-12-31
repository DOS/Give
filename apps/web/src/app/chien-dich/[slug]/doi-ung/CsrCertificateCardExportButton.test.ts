// @vitest-environment happy-dom
import { readFileSync } from "node:fs"
import { resolve } from "node:path"
import { act, createElement } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { clearToasts } from "@/components/ui/Toast"
import * as canvasCards from "@/lib/canvas-cards"
import * as cardCanvas from "@/lib/csr-certificate-card-canvas"
import { installRadixDomPolyfills } from "@/test-utils/radix-dom"

import { CSR_CERTIFICATE_CARD_BUTTON_LABEL, CsrCertificateCardExportButton } from "./CsrCertificateCardExportButton"

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined
}

const RAW_PALETTE_CLASS =
  /\b(?:bg|text|border(?:-[trblxyse])?|ring|outline|divide|fill|stroke|from|via|to)-(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose|white|black)(?:-\d+)?\b/

let container: HTMLDivElement
let root: Root
let restorePolyfills: () => void
let gtag: ReturnType<typeof vi.fn>

function defaultInput(overrides: Partial<cardCanvas.CsrCertificateCardInput> = {}): cardCanvas.CsrCertificateCardInput {
  return {
    campaignTitle: "Xây trường Bản Mây",
    slug: "xay-truong-ban-may",
    sponsorNames: ["Tập đoàn Mùa Xuân"],
    organizerName: "Quỹ Bản Mây",
    organizerVerified: true,
    sharedRatioLabel: "1:1",
    roundCount: 2,
    settledCount: 1,
    openAccruingCount: 0,
    scheduledCount: 0,
    awaitingTransferCount: 1,
    verifiedSettledVnd: "22000000",
    pendingCommitmentVnd: "18000000",
    totalCapVnd: "65000000",
    origin: "https://give.vn",
    ...overrides,
  }
}

beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  restorePolyfills = installRadixDomPolyfills()
  clearToasts()
  window.history.replaceState({}, "", "/chien-dich/xay-truong-ban-may/doi-ung")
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
  restorePolyfills()
})

function mount(input = defaultInput()) {
  act(() => {
    root.render(createElement(CsrCertificateCardExportButton, { input }))
  })
  return {
    button: container.querySelector<HTMLButtonElement>("[data-export-csr-certificate-card]")!,
    status: container.querySelector<HTMLElement>("[data-csr-certificate-card-status]")!,
  }
}

async function click(button: HTMLButtonElement) {
  await act(async () => button.click())
}

describe("CsrCertificateCardExportButton (Give v117C, DOS/Give#1569)", () => {
  it("renders a secondary min-h-11 print:hidden button with aria-live status and semantic tokens only", () => {
    const { button, status } = mount()
    expect(button.textContent).toBe(CSR_CERTIFICATE_CARD_BUTTON_LABEL)
    expect(button.className).toContain("btn-secondary")
    expect(button.className).toContain("min-h-11")
    expect(button.className).toContain("print:hidden")
    expect(container.querySelector(".btn-primary")).toBeNull()
    expect(status.getAttribute("role")).toBe("status")
    expect(status.getAttribute("aria-live")).toBe("polite")
    expect(status.getAttribute("aria-atomic")).toBe("true")
    expect(container.innerHTML).not.toMatch(RAW_PALETTE_CLASS)
    expect(container.textContent).not.toContain("\u2014")
  })

  it("lazy-loads canvas helpers via dynamic import() and guards document before createElement('canvas')", () => {
    const source = readFileSync(resolve(__dirname, "./CsrCertificateCardExportButton.tsx"), "utf8")
    expect(source).toMatch(/^"use client"/m)
    expect(source).not.toMatch(
      /^import\s+(?!type\b).*from\s+["']@\/lib\/(?:canvas-cards|csr-certificate-card-canvas)["']/m
    )
    expect(source).toContain('import("@/lib/canvas-cards")')
    expect(source).toContain('import("@/lib/csr-certificate-card-canvas")')
    expect(source).toContain('typeof document === "undefined"')
    expect(source).not.toContain("\u2014")
  })

  it("exports 1080x1080 PNG on download with zero network requests and records GA4 share_click", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch")
    const render = vi.spyOn(cardCanvas, "renderCsrCertificateCardCanvas").mockReturnValue(true)
    const share = vi.spyOn(canvasCards, "shareOrDownloadCanvasPng").mockResolvedValue("downloaded")

    const { button, status } = mount()
    await click(button)

    expect(render).toHaveBeenCalledTimes(1)
    expect(share.mock.calls[0]?.[1]).toMatchObject({
      filename: "give-chung-nhan-doi-ung-xay-truong-ban-may.png",
      preferShare: true,
    })
    expect(status.textContent).toContain("Đã tải thẻ chứng nhận CSR PNG")
    expect(gtag).toHaveBeenCalledExactlyOnceWith("event", "share_click", { channel: "copy", surface: "report" })
    expect(fetchSpy).not.toHaveBeenCalled()
  })

  it("tracks native share and stays silent when the user cancels", async () => {
    vi.spyOn(cardCanvas, "renderCsrCertificateCardCanvas").mockReturnValue(true)
    vi.spyOn(canvasCards, "shareOrDownloadCanvasPng").mockResolvedValueOnce("shared").mockResolvedValueOnce("aborted")

    const { button, status } = mount()
    await click(button)
    expect(status.textContent).toContain("Đã mở bảng chia sẻ")
    expect(gtag).toHaveBeenCalledExactlyOnceWith("event", "share_click", { channel: "native", surface: "report" })

    await click(button)
    expect(status.textContent).toBe("")
    expect(gtag).toHaveBeenCalledTimes(1)
    expect(button.disabled).toBe(false)
  })

  it("fails closed on contradictory input, render failure, encode failure, and thrown errors", async () => {
    const render = vi
      .spyOn(cardCanvas, "renderCsrCertificateCardCanvas")
      .mockReturnValueOnce(false)
      .mockReturnValue(true)
    const share = vi
      .spyOn(canvasCards, "shareOrDownloadCanvasPng")
      .mockResolvedValueOnce(null)
      .mockRejectedValueOnce(new Error("boom"))

    // 1. Contradictory props: fails closed before canvas render
    const contradictory = mount(defaultInput({ settledCount: 0, verifiedSettledVnd: "5000000" }))
    await click(contradictory.button)
    expect(contradictory.status.textContent).toContain("Không tạo được thẻ chứng nhận PNG")
    expect(render).not.toHaveBeenCalled()
    expect(gtag).not.toHaveBeenCalled()

    // 2. Render returns false, 3. share returns null, 4. share rejects
    const valid = mount()
    for (let i = 0; i < 3; i++) {
      await click(valid.button)
      expect(valid.status.textContent).toContain("Không tạo được thẻ chứng nhận PNG")
      expect(valid.button.disabled).toBe(false)
    }
    expect(render).toHaveBeenCalledTimes(3)
    expect(share).toHaveBeenCalledTimes(2)
    expect(gtag).not.toHaveBeenCalled()
  })

  it("prevents rapid double-clicks via busyRef and ignores completions after unmount", async () => {
    let fontsReady = () => {}
    vi.spyOn(canvasCards, "waitForCanvasFonts").mockReturnValue(new Promise<void>((done) => (fontsReady = done)))
    vi.spyOn(cardCanvas, "renderCsrCertificateCardCanvas").mockReturnValue(true)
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

    let fontsReadyAfterUnmount = () => {}
    vi.spyOn(canvasCards, "waitForCanvasFonts").mockReturnValue(
      new Promise<void>((done) => (fontsReadyAfterUnmount = done))
    )
    share.mockClear()
    gtag.mockClear()
    await act(async () => button.click())
    act(() => root.unmount())
    await act(async () => fontsReadyAfterUnmount())
    expect(share).not.toHaveBeenCalled()
    expect(gtag).not.toHaveBeenCalled()
  })
})
