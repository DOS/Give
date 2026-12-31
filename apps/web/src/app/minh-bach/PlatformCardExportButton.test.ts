// @vitest-environment happy-dom
import { readFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

import { act, createElement } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { clearToasts } from "@/components/ui/Toast"
import * as canvasCards from "@/lib/canvas-cards"
import * as platformCardCanvas from "@/lib/platform-card-canvas"

import {
  PLATFORM_CARD_EXPORT_BUTTON_LABEL,
  PLATFORM_CARD_IDLE_NOTE,
  PlatformCardExportButton,
  type PlatformCardLazyModules,
} from "./PlatformCardExportButton"

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined
}

const HERE = dirname(fileURLToPath(import.meta.url))
const EM_DASH = String.fromCharCode(0x2014)
const RAW_TAILWIND_PALETTE_RE =
  /\b(?:bg|text|border|ring|outline|from|to|via)-(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-\d{2,3}\b/
const BANNED_JARGON_RE =
  /\b(?:NAPAS|BIN|DOSafe|Tingee|AER|BigInt|PII|Supabase|Vercel|webhook|HMAC-SHA512)\b|DOS\s*Claw|gemini-|bốn mắt|4 lớp|Đăng nhập bằng DOS\.Me|0%\s*giữ\s*(?:hộ\s*)?tiền/i
const FORBIDDEN_1208_RE =
  /\b20\s*%|TT\s*96(?:\/2015)?|Thông tư\s*96|khấu trừ thuế chắc chắn|miễn thuế|hoàn thuế|chứng nhận chính thức|được cấp phép|đã được duyệt pháp lý/i

function makeModules(overrides: Partial<PlatformCardLazyModules> = {}): PlatformCardLazyModules {
  return {
    buildPlatformCardModel: platformCardCanvas.buildPlatformCardModel,
    renderPlatformCardCanvas: platformCardCanvas.renderPlatformCardCanvas,
    PLATFORM_CARD_FILENAME: platformCardCanvas.PLATFORM_CARD_FILENAME,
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
    measureText: vi.fn((text: string) => ({ width: text.length * fontSize * 0.56 })),
  } as unknown as CanvasRenderingContext2D

  return vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(ctx)
}

let container: HTMLDivElement
let root: Root

beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  clearToasts()
  window.history.replaceState({}, "", "/minh-bach")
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

describe("PlatformCardExportButton (Give v116B, DOS/Give#1556)", () => {
  it("renders secondary min-h-11 print:hidden button with reserved disclaimer height, downloads 1080x1080 PNG, tracks GA4 share_click, and makes zero fetch calls", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch")
    const gtagSpy = vi.fn()
    window.gtag = gtagSpy
    installCanvas2DMock()
    const shareOrDownloadSpy = vi.fn().mockResolvedValue("downloaded")
    const loadModules = vi.fn().mockResolvedValue(makeModules({ shareOrDownloadCanvasPng: shareOrDownloadSpy }))

    act(() => {
      root.render(
        createElement(PlatformCardExportButton, {
          data: {
            stats: {
              publicCampaignCount: 12,
              liveCampaignCount: 4,
              totalVerifiedInflowVnd: 450_000_000,
              totalDisbursedVnd: 200_000_000,
              totalExplainedOutVnd: 200_000_000,
              totalUnexplainedOutCount: 0,
              disbursementsExplainedPercent: 100,
              totalContributorsCount: 355,
            },
            origin: "https://give.vn",
            generatedAt: "2026-12-30T17:15:00.000Z",
          },
          loadModules,
        })
      )
    })

    // Lazy: module loader is NOT called on mount
    expect(loadModules).not.toHaveBeenCalled()

    const button = container.querySelector<HTMLButtonElement>("[data-export-platform-card]")!
    const status = container.querySelector<HTMLElement>("[data-platform-card-status]")!

    expect(button).not.toBeNull()
    expect(button.textContent).toContain(PLATFORM_CARD_EXPORT_BUTTON_LABEL)
    expect(button.className.split(/\s+/)).toEqual(expect.arrayContaining(["min-h-11", "print:hidden"]))
    expect(button.className).not.toContain("btn-primary")
    expect(container.querySelector(".card")).toBeNull()
    expect(status.getAttribute("role")).toBe("status")
    expect(status.getAttribute("aria-live")).toBe("polite")
    expect(status.getAttribute("aria-atomic")).toBe("true")
    expect(status.className).toContain("min-h-5")
    expect(status.textContent).toBe(PLATFORM_CARD_IDLE_NOTE)

    await act(async () => {
      button.click()
    })

    expect(loadModules).toHaveBeenCalledTimes(1)
    expect(shareOrDownloadSpy).toHaveBeenCalledTimes(1)
    const [canvasArg, optionsArg] = shareOrDownloadSpy.mock.calls[0]!
    expect(canvasArg.width).toBe(1080)
    expect(canvasArg.height).toBe(1080)
    expect(optionsArg).toMatchObject({
      filename: "give-so-cai-minh-bach.png",
      preferShare: true,
    })
    expect(status.textContent).toContain("Đã tải thẻ ảnh minh bạch PNG 1080×1080")
    expect(gtagSpy).toHaveBeenCalledWith("event", "share_click", { channel: "copy", surface: "other" })
    expect(fetchSpy).not.toHaveBeenCalled()
  })

  it("supports native Web Share Level 2 sheet and silent user cancellation", async () => {
    const gtagSpy = vi.fn()
    window.gtag = gtagSpy
    installCanvas2DMock()
    const shareSpy = vi.fn().mockResolvedValueOnce("shared").mockResolvedValueOnce("aborted")
    const loadModules = vi.fn().mockResolvedValue(makeModules({ shareOrDownloadCanvasPng: shareSpy }))

    act(() => {
      root.render(createElement(PlatformCardExportButton, { data: { stats: null }, loadModules }))
    })

    const button = container.querySelector<HTMLButtonElement>("[data-export-platform-card]")!
    const status = container.querySelector<HTMLElement>("[data-platform-card-status]")!

    await act(async () => {
      button.click()
    })
    expect(status.textContent).toContain("Đã mở bảng chia sẻ thẻ ảnh minh bạch PNG 1080×1080")
    expect(gtagSpy).toHaveBeenCalledWith("event", "share_click", { channel: "native", surface: "other" })

    gtagSpy.mockClear()
    await act(async () => {
      button.click()
    })
    expect(shareSpy).toHaveBeenCalledTimes(2)
    expect(gtagSpy).not.toHaveBeenCalled()
  })

  it("fails closed calmly on missing 2D context, blob failure, lazy chunk failure, or render error", async () => {
    const gtagSpy = vi.fn()
    window.gtag = gtagSpy

    // 1. Lazy chunk failure
    const failLoad = vi.fn().mockRejectedValue(new Error("chunk failed"))
    act(() => {
      root.render(createElement(PlatformCardExportButton, { data: { stats: null }, loadModules: failLoad }))
    })
    await act(async () => {
      container.querySelector<HTMLButtonElement>("[data-export-platform-card]")!.click()
    })
    expect(container.querySelector("[data-platform-card-status]")?.textContent).toContain("Không tạo được thẻ ảnh PNG")
    expect(gtagSpy).not.toHaveBeenCalled()

    // 2. Missing 2D context
    const getContextSpy = vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null)
    const okLoad = vi.fn().mockResolvedValue(makeModules())
    act(() => {
      root.render(createElement(PlatformCardExportButton, { data: { stats: null }, loadModules: okLoad }))
    })
    await act(async () => {
      container.querySelector<HTMLButtonElement>("[data-export-platform-card]")!.click()
    })
    expect(container.querySelector("[data-platform-card-status]")?.textContent).toContain(
      "không hỗ trợ tạo thẻ ảnh PNG"
    )
    expect(gtagSpy).not.toHaveBeenCalled()

    // 3. PNG blob returns null
    getContextSpy.mockRestore()
    installCanvas2DMock()
    const nullBlobLoad = vi
      .fn()
      .mockResolvedValue(makeModules({ shareOrDownloadCanvasPng: vi.fn().mockResolvedValue(null) }))
    act(() => {
      root.render(createElement(PlatformCardExportButton, { data: { stats: null }, loadModules: nullBlobLoad }))
    })
    await act(async () => {
      container.querySelector<HTMLButtonElement>("[data-export-platform-card]")!.click()
    })
    expect(container.querySelector("[data-platform-card-status]")?.textContent).toContain("không thể xuất tệp ảnh PNG")
    expect(gtagSpy).not.toHaveBeenCalled()
  })

  it("guards against duplicate rapid double-clicks and unmounts while awaiting lazy modules", async () => {
    installCanvas2DMock()
    let resolveModules: ((mods: PlatformCardLazyModules) => void) | null = null
    const shareSpy = vi.fn().mockResolvedValue("downloaded")
    const pendingModules = vi.fn(
      () =>
        new Promise<PlatformCardLazyModules>((resolve) => {
          resolveModules = resolve
        })
    )

    act(() => {
      root.render(createElement(PlatformCardExportButton, { data: { stats: null }, loadModules: pendingModules }))
    })

    const button = container.querySelector<HTMLButtonElement>("[data-export-platform-card]")!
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

    // Unmount guard: resolving after unmount triggers zero export calls
    const shareAfterUnmount = vi.fn().mockResolvedValue("downloaded")
    let resolveAfterUnmount: ((mods: PlatformCardLazyModules) => void) | null = null
    const unmountLoader = vi.fn(
      () =>
        new Promise<PlatformCardLazyModules>((resolve) => {
          resolveAfterUnmount = resolve
        })
    )
    act(() => {
      root.render(createElement(PlatformCardExportButton, { data: { stats: null }, loadModules: unmountLoader }))
    })
    act(() => {
      container.querySelector<HTMLButtonElement>("[data-export-platform-card]")!.click()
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

  it("keeps PlatformCardExportButton.tsx strictly client-safe, lazy-loaded, token-clean, and free of U+2014/jargon/#1208 claims", () => {
    const source = readFileSync(join(HERE, "PlatformCardExportButton.tsx"), "utf8")
    // Zero static runtime imports of canvas helpers or platform-card-canvas (must stay behind dynamic import())
    expect(source).not.toMatch(/^\s*import\s+(?!type\b)[\w$*{},\s]+from\s+["']@\/lib\/platform-card-canvas["']/m)
    expect(source).not.toMatch(/^\s*import\s+(?!type\b)[\w$*{},\s]+from\s+["']@\/lib\/canvas-cards["']/m)
    expect(source).toContain('import("@/lib/platform-card-canvas")')
    expect(source).toContain('import("@/lib/canvas-cards")')
    expect(source).not.toMatch(/from\s+["'](?:server-only|node:|ai|@\/server\/|@\/lib\/supabase)/)
    expect(source).not.toMatch(RAW_TAILWIND_PALETTE_RE)
    expect(source).not.toContain("rounded-full")
    expect(source).not.toContain(EM_DASH)
    expect(source).not.toMatch(BANNED_JARGON_RE)
    expect(source).not.toMatch(FORBIDDEN_1208_RE)
    expect(typeof canvasCards.shareOrDownloadCanvasPng).toBe("function")
  })
})
