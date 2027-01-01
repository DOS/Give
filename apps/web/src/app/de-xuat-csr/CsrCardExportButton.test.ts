// @vitest-environment happy-dom
import { existsSync, readFileSync, statSync } from "node:fs"
import { dirname, join, relative, resolve, sep } from "node:path"
import { fileURLToPath } from "node:url"

import { act, createElement } from "react"
import { createRoot, type Root } from "react-dom/client"
import ts from "typescript"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { clearToasts } from "@/components/ui/Toast"
import * as canvasCards from "@/lib/canvas-cards"
import * as csrCardCanvas from "@/lib/csr-card-canvas"
import type { CsrBriefCardInput } from "@/lib/csr-card-canvas"

import { CSR_CARD_EXPORT_BUTTON_LABEL, CsrCardExportButton } from "./CsrCardExportButton"

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined
}

const SRC = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..")
const EXTENSIONS = [".ts", ".tsx", "/index.ts", "/index.tsx"]
const SERVICE_CLIENT = join(SRC, "lib", "supabase.ts")
const SERVER_DIR = join(SRC, "server") + sep

const BANNED_JARGON_RULES: readonly { label: string; pattern: RegExp }[] = [
  { label: "NAPAS", pattern: /\bNAPAS\b/i },
  { label: "BIN", pattern: /\bBIN\s|\bBIN\b/ },
  { label: "DOSafe", pattern: /DOSafe/i },
  { label: "Tingee", pattern: /Tingee/i },
  { label: "DOS Claw", pattern: /DOS\s*Claw/i },
  { label: "AER", pattern: /\bAER\b/ },
  { label: "bốn mắt", pattern: /bốn mắt/i },
  { label: "4 lớp", pattern: /4 lớp/i },
  { label: "gemini-", pattern: /gemini-/i },
  { label: "Đăng nhập bằng DOS.Me", pattern: /Đăng nhập bằng DOS\.Me/i },
  { label: "0% giữ tiền", pattern: /0%\s*giữ\s*(?:hộ\s*)?tiền/i },
  { label: "zero-custody", pattern: /zero-custody/i },
]

const FORBIDDEN_1208_CLAIMS =
  /20\s*%|TT\s*96\/2015|Thông tư 96|khấu\s+trừ\s+thuế|miễn\s+thuế|hoàn\s+thuế|\bTNDN\b|\bCIT\b|thuế/i

const RAW_TAILWIND_PALETTE_RE =
  /\b(?:bg|text|border|ring|outline|from|to|via)-(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-\d{2,3}\b/

function runtimeImports(source: string): string[] {
  const specifiers: string[] = []
  const statement = /^\s*(import|export)\s+(type\s+)?[\w$*{},\s]*?from\s+["']([^"']+)["']/gm
  for (const match of source.matchAll(statement)) if (!match[2]) specifiers.push(match[3])
  for (const match of source.matchAll(/^\s*import\s+["']([^"']+)["']/gm)) specifiers.push(match[1])
  for (const match of source.matchAll(/\bimport\(\s*["']([^"']+)["']\s*\)/g)) specifiers.push(match[1])
  return specifiers
}

function resolveImport(from: string, specifier: string): string | null {
  let base: string
  if (specifier.startsWith("@/")) base = join(SRC, specifier.slice(2))
  else if (specifier.startsWith(".")) base = resolve(dirname(from), specifier)
  else return null
  for (const extension of ["", ...EXTENSIONS]) {
    const path = base + extension
    if (existsSync(path) && statSync(path).isFile()) return path
  }
  throw new Error(`${relative(SRC, from)}: cannot resolve ${specifier}`)
}

function reachable(entry: string): Map<string, string[]> {
  const chains = new Map<string, string[]>([[entry, [entry]]])
  const queue = [entry]
  while (queue.length > 0) {
    const file = queue.shift()!
    for (const specifier of runtimeImports(readFileSync(file, "utf8"))) {
      const target = resolveImport(file, specifier)
      if (target && !chains.has(target)) {
        chains.set(target, [...chains.get(file)!, target])
        queue.push(target)
      }
    }
  }
  return chains
}

function extractVisibleStrings(source: string, fileName: string): { line: number; text: string }[] {
  const sf = ts.createSourceFile(fileName, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX)
  const results: { line: number; text: string }[] = []

  function visit(node: ts.Node) {
    if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) return
    if (ts.isJsxText(node)) {
      const normalized = node.getText(sf).replace(/\s+/g, " ").trim()
      if (normalized) {
        const { line } = sf.getLineAndCharacterOfPosition(node.getStart(sf))
        results.push({ line: line + 1, text: normalized })
      }
      return
    }
    if (
      ts.isStringLiteral(node) ||
      ts.isNoSubstitutionTemplateLiteral(node) ||
      ts.isTemplateHead(node) ||
      ts.isTemplateMiddle(node) ||
      ts.isTemplateTail(node)
    ) {
      let insideType = false
      let cur: ts.Node | undefined = node.parent
      while (cur) {
        if (ts.isTypeNode(cur)) {
          insideType = true
          break
        }
        cur = cur.parent
      }
      if (!insideType) {
        const normalized = node.text.replace(/\s+/g, " ").trim()
        if (normalized) {
          const { line } = sf.getLineAndCharacterOfPosition(node.getStart(sf))
          results.push({ line: line + 1, text: normalized })
        }
      }
      return
    }
    ts.forEachChild(node, visit)
  }

  visit(sf)
  return results
}

function installCanvas2DMock() {
  const ctx = {
    font: "",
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
    measureText: vi.fn((text: string) => ({ width: text.length * 10 })),
  } as unknown as CanvasRenderingContext2D

  const getContextSpy = vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(ctx)
  return { ctx, getContextSpy }
}

const SAMPLE_INPUT: CsrBriefCardInput = {
  sectorId: "giao-duc",
  campaignTitle: "Tiếp sức đến trường & Học bổng học sinh vùng cao 2026",
  organizerName: "Quỹ Giáo dục Vùng cao",
  sponsorCompanyName: "Công ty Cổ phần Xanh Việt",
  targetLocality: "Các điểm trường xã vùng cao tỉnh Lào Cai & Lai Châu",
  impactSummary: "Trao 200 suất học bổng cho học sinh vùng cao.",
  communityTargetVnd: 100_000_000n,
  maxSponsorMatchVnd: 100_000_000n,
  ratioId: "1:1",
  avgDonorGiftVnd: 200_000n,
  durationDays: 30,
}

let container: HTMLDivElement
let root: Root

beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  clearToasts()
  window.history.replaceState({}, "", "/de-xuat-csr")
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

describe("CsrCardExportButton (Give v114C, DOS/Give#1537)", () => {
  it("renders secondary min-h-11 print:hidden button with polite status region, exports 1080x1080 PNG, tracks GA4 share_click, and makes zero fetch/storage calls", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch")
    const storageSetSpy = vi.spyOn(Storage.prototype, "setItem")
    const gtagSpy = vi.fn()
    window.gtag = gtagSpy
    const { ctx } = installCanvas2DMock()
    vi.spyOn(canvasCards, "waitForCanvasFonts").mockResolvedValue(undefined)
    const shareOrDownloadSpy = vi.spyOn(canvasCards, "shareOrDownloadCanvasPng").mockResolvedValue("downloaded")

    act(() => {
      root.render(createElement(CsrCardExportButton, { input: SAMPLE_INPUT }))
    })

    const button = container.querySelector<HTMLButtonElement>("[data-export-csr-card]")!
    const status = container.querySelector<HTMLElement>("[data-csr-card-status]")!

    expect(button).not.toBeNull()
    expect(button.textContent).toContain(CSR_CARD_EXPORT_BUTTON_LABEL)
    expect(button.className.split(/\s+/)).toEqual(expect.arrayContaining(["btn-secondary", "min-h-11", "print:hidden"]))
    expect(status.getAttribute("role")).toBe("status")
    expect(status.getAttribute("aria-live")).toBe("polite")
    expect(status.getAttribute("aria-atomic")).toBe("true")

    await act(async () => {
      button.click()
    })

    expect(shareOrDownloadSpy).toHaveBeenCalledTimes(1)
    const [canvasArg, optionsArg] = shareOrDownloadSpy.mock.calls[0]!
    expect(canvasArg.width).toBe(1080)
    expect(canvasArg.height).toBe(1080)
    expect(optionsArg).toMatchObject({
      filename: "give-csr-tiep-suc-den-truong-hoc-bong-hoc-sinh-vung-cao-2026.png",
      preferShare: true,
    })
    expect(
      (ctx.fillText as ReturnType<typeof vi.fn>).mock.calls.some((call) => String(call[0]).includes("200.000.000 ₫"))
    ).toBe(true)
    expect(status.textContent).toContain("Đã tải thẻ ảnh đề xuất CSR PNG 1080×1080")
    expect(gtagSpy).toHaveBeenCalledWith("event", "share_click", { channel: "copy", surface: "other" })
    expect(fetchSpy).not.toHaveBeenCalled()
    expect(storageSetSpy).not.toHaveBeenCalled()
  })

  it("supports mobile Web Share Level 2 native share sheet and silent user cancellation", async () => {
    const gtagSpy = vi.fn()
    window.gtag = gtagSpy
    installCanvas2DMock()
    vi.spyOn(canvasCards, "waitForCanvasFonts").mockResolvedValue(undefined)
    const shareSpy = vi
      .spyOn(canvasCards, "shareOrDownloadCanvasPng")
      .mockResolvedValueOnce("shared")
      .mockResolvedValueOnce("aborted")

    act(() => {
      root.render(createElement(CsrCardExportButton, { input: SAMPLE_INPUT }))
    })

    const button = container.querySelector<HTMLButtonElement>("[data-export-csr-card]")!
    const status = container.querySelector<HTMLElement>("[data-csr-card-status]")!

    await act(async () => {
      button.click()
    })
    expect(status.textContent).toContain("Đã mở bảng chia sẻ thẻ ảnh đề xuất CSR PNG 1080×1080")
    expect(gtagSpy).toHaveBeenCalledWith("event", "share_click", { channel: "native", surface: "other" })

    gtagSpy.mockClear()
    await act(async () => {
      button.click()
    })
    expect(shareSpy).toHaveBeenCalledTimes(2)
    expect(gtagSpy).not.toHaveBeenCalled()
  })

  it("announces a calm fallback message without throwing when 2D canvas context or PNG encoding is unavailable", async () => {
    const gtagSpy = vi.fn()
    window.gtag = gtagSpy
    vi.spyOn(canvasCards, "waitForCanvasFonts").mockResolvedValue(undefined)
    const getContextSpy = vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null)

    act(() => {
      root.render(createElement(CsrCardExportButton, { input: SAMPLE_INPUT }))
    })

    const button = container.querySelector<HTMLButtonElement>("[data-export-csr-card]")!
    const status = container.querySelector<HTMLElement>("[data-csr-card-status]")!

    await act(async () => {
      button.click()
    })

    expect(status.textContent).toContain("không hỗ trợ tạo thẻ ảnh PNG")
    expect(gtagSpy).not.toHaveBeenCalled()

    getContextSpy.mockRestore()
    installCanvas2DMock()
    vi.spyOn(canvasCards, "shareOrDownloadCanvasPng").mockResolvedValue(null)

    await act(async () => {
      button.click()
    })
    expect(status.textContent).toContain("không thể xuất tệp ảnh PNG")
    expect(gtagSpy).not.toHaveBeenCalled()
  })

  it("prevents duplicate concurrent exports during rapid double-clicks", async () => {
    installCanvas2DMock()
    let resolveFonts: (() => void) | null = null
    vi.spyOn(canvasCards, "waitForCanvasFonts").mockImplementation(
      () =>
        new Promise<void>((resolve) => {
          resolveFonts = resolve
        })
    )
    const shareSpy = vi.spyOn(canvasCards, "shareOrDownloadCanvasPng").mockResolvedValue("downloaded")

    act(() => {
      root.render(createElement(CsrCardExportButton, { input: SAMPLE_INPUT }))
    })

    const button = container.querySelector<HTMLButtonElement>("[data-export-csr-card]")!

    await act(async () => {
      button.click()
      button.click()
    })
    expect(button.disabled).toBe(true)
    expect(button.getAttribute("aria-busy")).toBe("true")

    await act(async () => {
      resolveFonts?.()
    })

    expect(shareSpy).toHaveBeenCalledTimes(1)
    expect(button.disabled).toBe(false)
  })

  it("does not emit GA4 events or throw if unmounted while async export is pending", async () => {
    const gtagSpy = vi.fn()
    window.gtag = gtagSpy
    installCanvas2DMock()
    let resolveFonts: (() => void) | null = null
    vi.spyOn(canvasCards, "waitForCanvasFonts").mockImplementation(
      () =>
        new Promise<void>((resolve) => {
          resolveFonts = resolve
        })
    )
    const shareSpy = vi.spyOn(canvasCards, "shareOrDownloadCanvasPng").mockResolvedValue("downloaded")

    act(() => {
      root.render(createElement(CsrCardExportButton, { input: SAMPLE_INPUT }))
    })

    const button = container.querySelector<HTMLButtonElement>("[data-export-csr-card]")!
    await act(async () => {
      button.click()
    })

    act(() => {
      root.unmount()
    })

    await act(async () => {
      resolveFonts?.()
      await Promise.resolve()
    })

    expect(shareSpy).not.toHaveBeenCalled()
    expect(gtagSpy).not.toHaveBeenCalled()
    root = createRoot(container)
  })

  it("keeps CsrCardExportButton.tsx strictly client-safe with zero server imports, zero banned jargon, #1208 neutrality, and zero raw Tailwind palette classes", () => {
    const entry = join(SRC, "app", "de-xuat-csr", "CsrCardExportButton.tsx")
    const chains = reachable(entry)

    const offendingFiles = [...chains.entries()]
      .filter(([file]) => file === SERVICE_CLIENT || file.startsWith(SERVER_DIR))
      .map(([, chain]) => chain.map((file) => relative(SRC, file)).join(" -> "))
    expect(offendingFiles).toEqual([])

    const offendingPackages = [...chains.keys()].flatMap((file) =>
      runtimeImports(readFileSync(file, "utf8"))
        .filter((specifier) => specifier === "server-only" || specifier.startsWith("node:") || specifier === "ai")
        .map((specifier) => `${relative(SRC, file)} -> ${specifier}`)
    )
    expect(offendingPackages).toEqual([])

    const source = readFileSync(entry, "utf8")
    expect(source).not.toMatch(RAW_TAILWIND_PALETTE_RE)

    const sf = ts.createSourceFile("CsrCardExportButton.tsx", source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX)
    const staticValueCanvasImports: string[] = []
    ts.forEachChild(sf, (node) => {
      if (
        (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) &&
        node.moduleSpecifier &&
        ts.isStringLiteral(node.moduleSpecifier)
      ) {
        const spec = node.moduleSpecifier.text
        if (spec === "@/lib/canvas-cards" || spec.endsWith("-card-canvas")) {
          if (ts.isExportDeclaration(node)) {
            if (!node.isTypeOnly) staticValueCanvasImports.push(spec)
          } else if (node.importClause) {
            const hasValueDefaultOrNs =
              !node.importClause.isTypeOnly &&
              Boolean(
                node.importClause.name ||
                (node.importClause.namedBindings && ts.isNamespaceImport(node.importClause.namedBindings))
              )
            const hasValueNamed =
              !node.importClause.isTypeOnly &&
              Boolean(
                node.importClause.namedBindings &&
                ts.isNamedImports(node.importClause.namedBindings) &&
                node.importClause.namedBindings.elements.some((el) => !el.isTypeOnly)
              )
            if (
              hasValueDefaultOrNs ||
              hasValueNamed ||
              (!node.importClause.isTypeOnly && !node.importClause.name && !node.importClause.namedBindings)
            ) {
              staticValueCanvasImports.push(spec)
            }
          } else {
            staticValueCanvasImports.push(spec)
          }
        }
      }
    })
    expect(staticValueCanvasImports).toEqual([])
    expect(source).toContain('import("@/lib/canvas-cards")')
    expect(source).toContain('import("@/lib/csr-card-canvas")')
    expect(source).toContain("onPointerEnter={preloadCsrCardChunks}")
    expect(source).toContain("onFocus={preloadCsrCardChunks}")
    expect(source).toContain("onTouchStart={preloadCsrCardChunks}")
    expect(source).not.toContain("\u2014")
    const docGuardMatches = source.match(/typeof document === "undefined"/g) ?? []
    expect(docGuardMatches.length).toBeGreaterThanOrEqual(2)
    expect(source.lastIndexOf('typeof document === "undefined"')).toBeGreaterThan(
      source.indexOf("await waitForCanvasFonts()")
    )

    for (const str of extractVisibleStrings(source, "CsrCardExportButton.tsx")) {
      expect(str.text, `line ${str.line}`).not.toMatch(FORBIDDEN_1208_CLAIMS)
      for (const rule of BANNED_JARGON_RULES) {
        expect(str.text, `line ${str.line} (${rule.label})`).not.toMatch(rule.pattern)
      }
    }
  })

  it("preloads card renderer cleanly on pointerover, focus, and touchstart without throwing", async () => {
    const triggers = [
      (btn: HTMLButtonElement) => btn.dispatchEvent(new MouseEvent("pointerover", { bubbles: true })),
      (btn: HTMLButtonElement) => btn.focus(),
      (btn: HTMLButtonElement) => btn.dispatchEvent(new Event("touchstart", { bubbles: true })),
    ]

    for (const trigger of triggers) {
      let importAttempts = 0
      vi.resetModules()
      vi.doMock("@/lib/csr-card-canvas", () => {
        importAttempts += 1
        return csrCardCanvas
      })
      vi.doMock("@/lib/canvas-cards", () => canvasCards)

      try {
        const { CsrCardExportButton: FreshButton } = await import("./CsrCardExportButton")
        act(() => {
          root.render(createElement(FreshButton, { input: SAMPLE_INPUT }))
        })
        const button = container.querySelector<HTMLButtonElement>("[data-export-csr-card]")!

        await act(async () => {
          trigger(button)
          await Promise.resolve()
        })

        expect(importAttempts).toBe(1)
        expect(button.disabled).toBe(false)
        expect(container.querySelector("[data-csr-card-status]")?.textContent).toBe("")
      } finally {
        vi.doUnmock("@/lib/csr-card-canvas")
        vi.doUnmock("@/lib/canvas-cards")
        vi.resetModules()
      }
    }
  })

  it("shows error message on failed dynamic import and resets cached promise so retry succeeds", async () => {
    const gtagSpy = vi.fn()
    window.gtag = gtagSpy
    installCanvas2DMock()
    let importAttempts = 0

    vi.resetModules()
    vi.doMock("@/lib/csr-card-canvas", () => {
      importAttempts += 1
      if (importAttempts === 1) {
        throw new Error("chunk load failed")
      }
      return csrCardCanvas
    })
    vi.doMock("@/lib/canvas-cards", () => ({
      ...canvasCards,
      waitForCanvasFonts: vi.fn().mockResolvedValue(undefined),
      shareOrDownloadCanvasPng: vi.fn().mockResolvedValue("downloaded"),
    }))

    try {
      const { CsrCardExportButton: FreshButton } = await import("./CsrCardExportButton")
      act(() => {
        root.render(createElement(FreshButton, { input: SAMPLE_INPUT }))
      })

      const button = container.querySelector<HTMLButtonElement>("[data-export-csr-card]")!
      const status = container.querySelector<HTMLElement>("[data-csr-card-status]")!

      // Preload failure must not throw or surface an error before user clicks
      await act(async () => {
        button.focus()
        await Promise.resolve()
      })
      expect(importAttempts).toBe(1)
      expect(status.textContent).toBe("")

      // Retry via click succeeds because the failed preload reset the cached promise
      await act(async () => {
        button.click()
      })
      expect(importAttempts).toBe(2)
      expect(status.textContent).toContain("Đã tải thẻ ảnh đề xuất CSR PNG 1080×1080")
      expect(gtagSpy).toHaveBeenCalledWith("event", "share_click", { channel: "copy", surface: "other" })
      expect(button.disabled).toBe(false)
    } finally {
      vi.doUnmock("@/lib/csr-card-canvas")
      vi.doUnmock("@/lib/canvas-cards")
      vi.resetModules()
    }
  })

  it("shows error status on click when dynamic import rejects, then succeeds on retry click", async () => {
    const gtagSpy = vi.fn()
    window.gtag = gtagSpy
    installCanvas2DMock()
    let importAttempts = 0

    vi.resetModules()
    vi.doMock("@/lib/csr-card-canvas", () => {
      importAttempts += 1
      if (importAttempts === 1) {
        throw new Error("offline chunk error")
      }
      return csrCardCanvas
    })
    vi.doMock("@/lib/canvas-cards", () => ({
      ...canvasCards,
      waitForCanvasFonts: vi.fn().mockResolvedValue(undefined),
      shareOrDownloadCanvasPng: vi.fn().mockResolvedValue("downloaded"),
    }))

    try {
      const { CsrCardExportButton: FreshButton } = await import("./CsrCardExportButton")
      act(() => {
        root.render(createElement(FreshButton, { input: SAMPLE_INPUT }))
      })

      const button = container.querySelector<HTMLButtonElement>("[data-export-csr-card]")!
      const status = container.querySelector<HTMLElement>("[data-csr-card-status]")!

      await act(async () => {
        button.click()
      })
      expect(importAttempts).toBe(1)
      expect(status.textContent).toContain("Không tạo được thẻ ảnh PNG lúc này")
      expect(button.disabled).toBe(false)
      expect(gtagSpy).not.toHaveBeenCalled()

      await act(async () => {
        button.click()
      })
      expect(importAttempts).toBe(2)
      expect(status.textContent).toContain("Đã tải thẻ ảnh đề xuất CSR PNG 1080×1080")
      expect(gtagSpy).toHaveBeenCalledWith("event", "share_click", { channel: "copy", surface: "other" })
      expect(button.disabled).toBe(false)
    } finally {
      vi.doUnmock("@/lib/csr-card-canvas")
      vi.doUnmock("@/lib/canvas-cards")
      vi.resetModules()
    }
  })
})
