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
import * as guideCardCanvas from "@/lib/guide-card-canvas"
import type { GuideChecklistCardInput } from "@/lib/guide-card-canvas"
import { PUBLIC_GUIDES } from "@/lib/public-guides"

import { GUIDE_CHECKLIST_CARD_BUTTON_LABEL, GuideChecklistCardExportButton } from "./GuideChecklistCardExportButton"

function pickGuideCardInput(slug: string): GuideChecklistCardInput {
  const guide = PUBLIC_GUIDES.find((item) => item.id === slug)!
  return {
    id: guide.id,
    audienceLabel: guide.audienceLabel,
    title: guide.title,
    estimatedTimeVi: guide.estimatedTimeVi,
    steps: guide.steps.map((step) => ({ title: step.title })),
    checklistItems: guide.checklistItems,
  }
}

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined
}

const SRC = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..", "..")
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
]

const FORBIDDEN_1208_CLAIMS =
  /\b20\s*%|TT\s*96(?:\/2015)?|Thông tư\s*96|khấu trừ thuế chắc chắn|miễn thuế|hoàn thuế|chứng nhận chính thức|được cấp phép|đã được duyệt pháp lý/i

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

  const getContextSpy = vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(ctx)
  return { ctx, getContextSpy }
}

let container: HTMLDivElement
let root: Root

beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  clearToasts()
  window.history.replaceState({}, "", "/huong-dan/kiem-tra-tu-thien")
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

describe("GuideChecklistCardExportButton (Give v115E, DOS/Give#1550)", () => {
  it("renders secondary min-h-11 print:hidden button, downloads 1080x1080 PNG, tracks GA4 share_click, and makes zero fetch calls", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch")
    const gtagSpy = vi.fn()
    window.gtag = gtagSpy
    installCanvas2DMock()
    vi.spyOn(canvasCards, "waitForCanvasFonts").mockResolvedValue(undefined)
    const shareOrDownloadSpy = vi.spyOn(canvasCards, "shareOrDownloadCanvasPng").mockResolvedValue("downloaded")

    act(() => {
      root.render(createElement(GuideChecklistCardExportButton, { guide: pickGuideCardInput("kiem-tra-tu-thien") }))
    })

    const button = container.querySelector<HTMLButtonElement>("[data-export-guide-card]")!
    const status = container.querySelector<HTMLElement>("[data-guide-card-status]")!

    expect(button).not.toBeNull()
    expect(button.textContent).toContain(GUIDE_CHECKLIST_CARD_BUTTON_LABEL)
    expect(button.className.split(/\s+/)).toEqual(expect.arrayContaining(["min-h-11", "print:hidden"]))
    expect(button.className).not.toContain("btn-primary")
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
      filename: "give-huong-dan-kiem-tra-tu-thien.png",
      preferShare: true,
    })
    expect(status.textContent).toContain("Đã tải thẻ ảnh tóm tắt hướng dẫn PNG 1080×1080")
    expect(gtagSpy).toHaveBeenCalledWith("event", "share_click", { channel: "copy", surface: "other" })
    expect(fetchSpy).not.toHaveBeenCalled()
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
      root.render(createElement(GuideChecklistCardExportButton, { guide: pickGuideCardInput("sao-ke-cong-khai") }))
    })

    const button = container.querySelector<HTMLButtonElement>("[data-export-guide-card]")!
    const status = container.querySelector<HTMLElement>("[data-guide-card-status]")!

    await act(async () => {
      button.click()
    })
    expect(status.textContent).toContain("Đã mở bảng chia sẻ thẻ ảnh tóm tắt hướng dẫn PNG 1080×1080")
    expect(gtagSpy).toHaveBeenCalledWith("event", "share_click", { channel: "native", surface: "other" })

    gtagSpy.mockClear()
    await act(async () => {
      button.click()
    })
    expect(shareSpy).toHaveBeenCalledTimes(2)
    expect(gtagSpy).not.toHaveBeenCalled()
  })

  it("fails closed calmly for unknown slug, missing 2D context, or PNG encoding failure", async () => {
    const gtagSpy = vi.fn()
    window.gtag = gtagSpy
    vi.spyOn(canvasCards, "waitForCanvasFonts").mockResolvedValue(undefined)

    // Invalid / PII guide fails closed calmly
    act(() => {
      root.render(
        createElement(GuideChecklistCardExportButton, {
          guide: { ...pickGuideCardInput("kiem-tra-tu-thien"), title: "Liên hệ 0912345678" },
        })
      )
    })
    await act(async () => {
      container.querySelector<HTMLButtonElement>("[data-export-guide-card]")!.click()
    })
    expect(container.querySelector("[data-guide-card-status]")?.textContent).toContain(
      "Không tìm thấy nội dung hướng dẫn hợp lệ"
    )
    expect(gtagSpy).not.toHaveBeenCalled()

    // Missing 2D context
    const getContextSpy = vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null)
    act(() => {
      root.render(createElement(GuideChecklistCardExportButton, { guide: pickGuideCardInput("kiem-tra-tu-thien") }))
    })
    await act(async () => {
      container.querySelector<HTMLButtonElement>("[data-export-guide-card]")!.click()
    })
    expect(container.querySelector("[data-guide-card-status]")?.textContent).toContain("không hỗ trợ tạo thẻ ảnh PNG")
    expect(gtagSpy).not.toHaveBeenCalled()

    // PNG blob encoding returns null
    getContextSpy.mockRestore()
    installCanvas2DMock()
    vi.spyOn(canvasCards, "shareOrDownloadCanvasPng").mockResolvedValue(null)
    await act(async () => {
      container.querySelector<HTMLButtonElement>("[data-export-guide-card]")!.click()
    })
    expect(container.querySelector("[data-guide-card-status]")?.textContent).toContain("không thể xuất tệp ảnh PNG")
    expect(gtagSpy).not.toHaveBeenCalled()

    // Rejected export throws into catch branch cleanly
    vi.spyOn(canvasCards, "shareOrDownloadCanvasPng").mockRejectedValue(new Error("boom"))
    await act(async () => {
      container.querySelector<HTMLButtonElement>("[data-export-guide-card]")!.click()
    })
    expect(container.querySelector("[data-guide-card-status]")?.textContent).toContain("Không tạo được thẻ ảnh PNG")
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
      root.render(createElement(GuideChecklistCardExportButton, { guide: pickGuideCardInput("tao-poster-vietqr") }))
    })

    const button = container.querySelector<HTMLButtonElement>("[data-export-guide-card]")!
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

  it("guards against state updates and exports after unmount while awaiting fonts", async () => {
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
      root.render(createElement(GuideChecklistCardExportButton, { guide: pickGuideCardInput("lap-du-toan-giai-ngan") }))
    })

    const button = container.querySelector<HTMLButtonElement>("[data-export-guide-card]")!
    act(() => {
      button.click()
    })
    act(() => {
      root.unmount()
    })
    await act(async () => {
      resolveFonts?.()
    })

    expect(shareSpy).not.toHaveBeenCalled()
    // Re-create root so afterEach cleanup succeeds cleanly
    root = createRoot(container)
  })

  it("keeps GuideChecklistCardExportButton.tsx strictly client-safe with zero server imports, banned jargon, #1208 claims, U+2014, or raw palette classes", () => {
    const entry = join(SRC, "app", "huong-dan", "[slug]", "GuideChecklistCardExportButton.tsx")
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
    expect(source).not.toContain("@/lib/public-guides")
    expect(source).not.toMatch(RAW_TAILWIND_PALETTE_RE)
    expect(source).not.toContain("rounded-full")

    const sf = ts.createSourceFile(
      "GuideChecklistCardExportButton.tsx",
      source,
      ts.ScriptTarget.Latest,
      true,
      ts.ScriptKind.TSX
    )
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
    expect(source).toContain('import("@/lib/guide-card-canvas")')
    expect(source).toContain("onPointerEnter={preloadGuideChecklistCardChunks}")
    expect(source).toContain("onFocus={preloadGuideChecklistCardChunks}")
    expect(source).toContain("onTouchStart={preloadGuideChecklistCardChunks}")
    expect(source).not.toContain("\u2014")
    const docGuardMatches = source.match(/typeof document === "undefined"/g) ?? []
    expect(docGuardMatches.length).toBeGreaterThanOrEqual(2)
    expect(source.lastIndexOf('typeof document === "undefined"')).toBeGreaterThan(
      source.indexOf("await waitForCanvasFonts()")
    )

    for (const str of extractVisibleStrings(source, "GuideChecklistCardExportButton.tsx")) {
      expect(str.text, `line ${str.line}`).not.toContain("\u2014")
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
      vi.doMock("@/lib/guide-card-canvas", () => {
        importAttempts += 1
        return guideCardCanvas
      })
      vi.doMock("@/lib/canvas-cards", () => canvasCards)

      try {
        const { GuideChecklistCardExportButton: FreshButton } = await import("./GuideChecklistCardExportButton")
        act(() => {
          root.render(createElement(FreshButton, { guide: pickGuideCardInput("kiem-tra-tu-thien") }))
        })
        const button = container.querySelector<HTMLButtonElement>("[data-export-guide-card]")!

        await act(async () => {
          trigger(button)
          await Promise.resolve()
        })

        expect(importAttempts).toBe(1)
        expect(button.disabled).toBe(false)
        expect(container.querySelector("[data-guide-card-status]")?.textContent).toBe("")
      } finally {
        vi.doUnmock("@/lib/guide-card-canvas")
        vi.doUnmock("@/lib/canvas-cards")
        vi.resetModules()
      }
    }
  })

  it("shows error status on click when dynamic import fails and resets cached promise so retry succeeds", async () => {
    const gtagSpy = vi.fn()
    window.gtag = gtagSpy
    installCanvas2DMock()
    let importAttempts = 0

    vi.resetModules()
    vi.doMock("@/lib/guide-card-canvas", () => {
      importAttempts += 1
      if (importAttempts === 1) {
        throw new Error("chunk load failed")
      }
      return guideCardCanvas
    })
    vi.doMock("@/lib/canvas-cards", () => ({
      ...canvasCards,
      waitForCanvasFonts: vi.fn().mockResolvedValue(undefined),
      shareOrDownloadCanvasPng: vi.fn().mockResolvedValue("downloaded"),
    }))

    try {
      const { GuideChecklistCardExportButton: FreshButton } = await import("./GuideChecklistCardExportButton")
      act(() => {
        root.render(createElement(FreshButton, { guide: pickGuideCardInput("kiem-tra-tu-thien") }))
      })
      const button = container.querySelector<HTMLButtonElement>("[data-export-guide-card]")!
      const status = container.querySelector<HTMLElement>("[data-guide-card-status]")!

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
      expect(status.textContent).toContain("Đã tải thẻ ảnh tóm tắt hướng dẫn PNG 1080×1080")
      expect(gtagSpy).toHaveBeenCalledWith("event", "share_click", { channel: "copy", surface: "other" })
      expect(button.disabled).toBe(false)
    } finally {
      vi.doUnmock("@/lib/guide-card-canvas")
      vi.doUnmock("@/lib/canvas-cards")
      vi.resetModules()
    }
  })
})
