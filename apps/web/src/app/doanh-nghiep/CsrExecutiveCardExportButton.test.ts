// @vitest-environment happy-dom
import { readFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

import { act, createElement } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { clearToasts } from "@/components/ui/Toast"
import * as csrExecutiveCardCanvas from "@/lib/csr-executive-card-canvas"

import {
  CSR_EXECUTIVE_CARD_EXPORT_BUTTON_LABEL,
  CsrExecutiveCardExportButton,
  type CsrExecutiveCardLazyModules,
} from "./CsrExecutiveCardExportButton"

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined
}

const HERE = dirname(fileURLToPath(import.meta.url))
const EM_DASH = String.fromCharCode(0x2014)
const RAW_PALETTE_CLASS =
  /\b(?:bg|text|border(?:-[trblxyse])?|ring|outline|divide|fill|stroke|from|via|to)-(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose|white|black)(?:-\d+)?\b/
const BANNED_JARGON_RE =
  /\b(?:NAPAS|BIN|DOSafe|Tingee|AER|BigInt|PII|Supabase|Vercel|PayOS|webhook|HMAC-SHA512)\b|DOS\s*Claw|gemini-|bốn mắt|4 lớp|Đăng nhập bằng DOS\.Me|0%\s*giữ\s*(?:hộ\s*)?tiền/i
const FORBIDDEN_TAX_CLAIMS_RE =
  /\b20\s*%|TT\s*96(?:\/2015)?|Thông tư\s*96|thuế\s*TNDN|\bCIT\b|khấu\s*trừ\s*thuế|giảm\s*thuế|miễn\s*thuế|ưu\s*đãi\s*thuế/i

function makeModules(overrides: Partial<CsrExecutiveCardLazyModules> = {}): CsrExecutiveCardLazyModules {
  return {
    buildCsrExecutiveCardModel: csrExecutiveCardCanvas.buildCsrExecutiveCardModel,
    renderCsrExecutiveCardCanvas: csrExecutiveCardCanvas.renderCsrExecutiveCardCanvas,
    CSR_EXECUTIVE_CARD_FILENAME: csrExecutiveCardCanvas.CSR_EXECUTIVE_CARD_FILENAME,
    waitForCanvasFonts: vi.fn().mockResolvedValue(undefined),
    shareOrDownloadCanvasPng: vi.fn().mockResolvedValue("downloaded"),
    ...overrides,
  }
}

function installCanvas2DMock() {
  let fontSize = 18
  const ctx = {
    get font() {
      return `${fontSize}px sans-serif`
    },
    set font(value: string) {
      const match = /(\d+(?:\.\d+)?)px/.exec(value)
      if (match) fontSize = Number(match[1])
    },
    fillStyle: "",
    strokeStyle: "",
    lineWidth: 1,
    textAlign: "left",
    textBaseline: "top",
    beginPath: vi.fn(),
    moveTo: vi.fn(),
    lineTo: vi.fn(),
    quadraticCurveTo: vi.fn(),
    closePath: vi.fn(),
    fill: vi.fn(),
    stroke: vi.fn(),
    fillRect: vi.fn(),
    fillText: vi.fn(),
    measureText: vi.fn((text: string) => ({ width: text.length * fontSize * 0.55 })),
  } as unknown as CanvasRenderingContext2D

  return vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(ctx)
}

let container: HTMLDivElement
let root: Root

beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  clearToasts()
  window.history.replaceState({}, "", "/doanh-nghiep")
  container = document.createElement("div")
  document.body.append(container)
  root = createRoot(container)
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
  clearToasts()
  delete window.gtag
  vi.restoreAllMocks()
})

describe("CsrExecutiveCardExportButton (Give v117B, DOS/Give#1568)", () => {
  it("lazily renders and downloads a 1080x1080 PNG with GA4 share_click and zero fetch calls", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch")
    const gtagSpy = vi.fn()
    window.gtag = gtagSpy
    installCanvas2DMock()
    const shareOrDownloadSpy = vi.fn().mockResolvedValue("downloaded")
    const loadModules = vi.fn().mockResolvedValue(makeModules({ shareOrDownloadCanvasPng: shareOrDownloadSpy }))

    act(() => {
      root.render(
        createElement(CsrExecutiveCardExportButton, {
          origin: "https://give.vn",
          stats: {
            matchedCampaignCount: 3,
            activeCampaignCount: 2,
            distinctSponsorCount: 2,
            totalMatchCapVnd: 120_000_000,
            totalVerifiedMatchedVnd: 40_000_000,
          },
          loadModules,
        })
      )
    })

    expect(loadModules).not.toHaveBeenCalled()

    const button = container.querySelector<HTMLButtonElement>("[data-export-csr-executive-card]")!
    const status = container.querySelector<HTMLElement>("[data-csr-executive-card-status]")!

    expect(button).not.toBeNull()
    expect(button.textContent).toContain(CSR_EXECUTIVE_CARD_EXPORT_BUTTON_LABEL)
    expect(button.className.split(/\s+/)).toEqual(expect.arrayContaining(["btn-secondary", "min-h-11", "print:hidden"]))
    expect(button.className).not.toContain("btn-primary")
    expect(container.querySelector(".card")).toBeNull()
    expect(status.getAttribute("role")).toBe("status")
    expect(status.getAttribute("aria-live")).toBe("polite")
    expect(status.getAttribute("aria-atomic")).toBe("true")

    await act(async () => {
      button.click()
    })

    expect(loadModules).toHaveBeenCalledTimes(1)
    expect(shareOrDownloadSpy).toHaveBeenCalledTimes(1)
    const [canvasArg, optionsArg] = shareOrDownloadSpy.mock.calls[0]!
    expect(canvasArg.width).toBe(1080)
    expect(canvasArg.height).toBe(1080)
    expect(optionsArg).toMatchObject({
      filename: "give-de-xuat-doi-ung-csr.png",
      preferShare: true,
    })
    expect(status.textContent).toContain("Đã tải thẻ ảnh CSR 1080×1080")
    expect(gtagSpy).toHaveBeenCalledWith("event", "share_click", { channel: "copy", surface: "other" })
    expect(fetchSpy).not.toHaveBeenCalled()
  })

  it("supports native Web Share Level 2 and ignores user abort silently", async () => {
    const gtagSpy = vi.fn()
    window.gtag = gtagSpy
    installCanvas2DMock()
    const shareSpy = vi.fn().mockResolvedValueOnce("shared").mockResolvedValueOnce("aborted")
    const loadModules = vi.fn().mockResolvedValue(makeModules({ shareOrDownloadCanvasPng: shareSpy }))

    act(() => {
      root.render(createElement(CsrExecutiveCardExportButton, { stats: null, loadModules }))
    })

    const button = container.querySelector<HTMLButtonElement>("[data-export-csr-executive-card]")!
    const status = container.querySelector<HTMLElement>("[data-csr-executive-card-status]")!

    await act(async () => {
      button.click()
    })
    expect(status.textContent).toContain("Đã mở bảng chia sẻ thẻ ảnh CSR 1080×1080")
    expect(gtagSpy).toHaveBeenCalledWith("event", "share_click", { channel: "native", surface: "other" })

    gtagSpy.mockClear()
    await act(async () => {
      button.click()
    })
    expect(shareSpy).toHaveBeenCalledTimes(2)
    expect(gtagSpy).not.toHaveBeenCalled()
  })

  it("handles chunk failure, missing 2D context, and blob encoding failure calmly", async () => {
    const gtagSpy = vi.fn()
    window.gtag = gtagSpy

    // 1. Lazy chunk failure
    act(() => {
      root.render(
        createElement(CsrExecutiveCardExportButton, {
          stats: null,
          loadModules: vi.fn().mockRejectedValue(new Error("chunk failed")),
        })
      )
    })
    await act(async () => {
      container.querySelector<HTMLButtonElement>("[data-export-csr-executive-card]")!.click()
    })
    expect(container.querySelector("[data-csr-executive-card-status]")?.textContent).toContain(
      "Không tạo được thẻ ảnh PNG"
    )
    expect(gtagSpy).not.toHaveBeenCalled()

    // 2. Missing 2D context
    const getContextSpy = vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null)
    act(() => {
      root.render(
        createElement(CsrExecutiveCardExportButton, {
          stats: null,
          loadModules: vi.fn().mockResolvedValue(makeModules()),
        })
      )
    })
    await act(async () => {
      container.querySelector<HTMLButtonElement>("[data-export-csr-executive-card]")!.click()
    })
    expect(container.querySelector("[data-csr-executive-card-status]")?.textContent).toContain(
      "không hỗ trợ tạo thẻ ảnh PNG"
    )
    expect(gtagSpy).not.toHaveBeenCalled()

    // 3. Blob returns null
    getContextSpy.mockRestore()
    installCanvas2DMock()
    act(() => {
      root.render(
        createElement(CsrExecutiveCardExportButton, {
          stats: null,
          loadModules: vi
            .fn()
            .mockResolvedValue(makeModules({ shareOrDownloadCanvasPng: vi.fn().mockResolvedValue(null) })),
        })
      )
    })
    await act(async () => {
      container.querySelector<HTMLButtonElement>("[data-export-csr-executive-card]")!.click()
    })
    expect(container.querySelector("[data-csr-executive-card-status]")?.textContent).toContain(
      "không thể xuất tệp ảnh PNG"
    )
    expect(gtagSpy).not.toHaveBeenCalled()
  })

  it("guards against rapid double-clicks and unmounts while awaiting lazy modules", async () => {
    installCanvas2DMock()
    let resolveModules: ((mods: CsrExecutiveCardLazyModules) => void) | null = null
    const shareSpy = vi.fn().mockResolvedValue("downloaded")
    const pendingModules = vi.fn(
      () =>
        new Promise<CsrExecutiveCardLazyModules>((resolve) => {
          resolveModules = resolve
        })
    )

    act(() => {
      root.render(createElement(CsrExecutiveCardExportButton, { stats: null, loadModules: pendingModules }))
    })

    const button = container.querySelector<HTMLButtonElement>("[data-export-csr-executive-card]")!
    await act(async () => {
      button.click()
      button.click()
    })
    expect(pendingModules).toHaveBeenCalledTimes(1)
    expect(button.disabled).toBe(true)
    expect(button.getAttribute("aria-busy")).toBe("true")

    await act(async () => {
      resolveModules?.(makeModules({ shareOrDownloadCanvasPng: shareSpy }))
    })
    expect(shareSpy).toHaveBeenCalledTimes(1)
    expect(button.disabled).toBe(false)

    // Unmount guard
    const shareAfterUnmount = vi.fn().mockResolvedValue("downloaded")
    let resolveAfterUnmount: ((mods: CsrExecutiveCardLazyModules) => void) | null = null
    const unmountLoader = vi.fn(
      () =>
        new Promise<CsrExecutiveCardLazyModules>((resolve) => {
          resolveAfterUnmount = resolve
        })
    )
    act(() => {
      root.render(createElement(CsrExecutiveCardExportButton, { stats: null, loadModules: unmountLoader }))
    })
    act(() => {
      container.querySelector<HTMLButtonElement>("[data-export-csr-executive-card]")!.click()
    })
    act(() => {
      root.unmount()
    })
    await act(async () => {
      resolveAfterUnmount?.(makeModules({ shareOrDownloadCanvasPng: shareAfterUnmount }))
    })
    expect(shareAfterUnmount).not.toHaveBeenCalled()
    root = createRoot(container)
  })

  it("keeps strict client boundary, document guard, lazy import(), semantic tokens, and zero U+2014/jargon/#1208 claims", () => {
    const source = readFileSync(join(HERE, "CsrExecutiveCardExportButton.tsx"), "utf8")
    expect(source.trimStart().startsWith('"use client"')).toBe(true)
    expect(source).toContain('typeof document === "undefined"')
    expect(source).not.toMatch(/^\s*import\s+(?!type\b)[\w$*{},\s]+from\s+["']@\/lib\/csr-executive-card-canvas["']/m)
    expect(source).not.toMatch(/^\s*import\s+(?!type\b)[\w$*{},\s]+from\s+["']@\/lib\/canvas-cards["']/m)
    expect(source).toContain('import("@/lib/csr-executive-card-canvas")')
    expect(source).toContain('import("@/lib/canvas-cards")')
    expect(source).not.toMatch(/from\s+["'](?:server-only|node:|ai|@\/server\/|@\/lib\/supabase)/)
    expect(source).not.toMatch(RAW_PALETTE_CLASS)
    expect(source).not.toContain(EM_DASH)
    expect(source).not.toMatch(BANNED_JARGON_RE)
    expect(source).not.toMatch(FORBIDDEN_TAX_CLAIMS_RE)
  })
})
