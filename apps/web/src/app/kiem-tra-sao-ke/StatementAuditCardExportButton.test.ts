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
import { analyzeStatementCsv, makeReferenceCode } from "@/lib/statement-checker/core"

import {
  STATEMENT_AUDIT_CARD_EXPORT_BUTTON_LABEL,
  StatementAuditCardExportButton,
} from "./StatementAuditCardExportButton"

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined
}

const SRC = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..")
const EXTENSIONS = [".ts", ".tsx", "/index.ts", "/index.tsx"]
const SERVICE_CLIENT = join(SRC, "lib", "supabase.ts")
const SERVER_DIR = join(SRC, "server") + sep
const VALID_SHA256 = "a1b2c3d4e5f67890abcdef1234567890a1b2c3d4e5f67890abcdef1234567890"
const VALID_GV = makeReferenceCode("7K2M9Q")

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

function makeSampleResult() {
  const csv = [
    "NGAN HANG TMCP NGOAI THUONG VIET NAM - VIETCOMBANK",
    "Ngày giao dịch,Số bút toán,Phát sinh nợ,Phát sinh có,Số dư,Nội dung giao dịch,Tài khoản đối ứng",
    `01/11/2026,VCB01,0,5.000.000,15.000.000,"${VALID_GV} NGUYEN VAN AN SDT 0912345678",19034567890123`,
    '02/11/2026,VCB02,1.500.000,0,13.500.000,"CHI VAT TU",19039999888877',
  ].join("\n")
  return analyzeStatementCsv(csv, {
    sourceKind: "local_file",
    sourceLabel: "Tệp từ máy của bạn (chỉ xử lý cục bộ)",
    fileName: "rieng-tu-0912345678.csv",
  })
}

function installCanvas2DMock() {
  const drawnTexts: string[] = []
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
    fillText: vi.fn((text: string) => {
      drawnTexts.push(text)
    }),
    measureText: vi.fn((text: string) => ({ width: text.length * 10 })),
  } as unknown as CanvasRenderingContext2D

  const getContextSpy = vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(ctx)
  return { ctx, drawnTexts, getContextSpy }
}

let container: HTMLDivElement
let root: Root

beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  clearToasts()
  window.history.replaceState({}, "", "/kiem-tra-sao-ke")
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

describe("StatementAuditCardExportButton (Give v115C, DOS/Give#1548)", () => {
  it("renders secondary min-h-11 print:hidden button with polite status region, downloads 1080x1080 PNG without PII/GV, tracks GA4 share_click, and makes zero fetch calls", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch")
    const gtagSpy = vi.fn()
    window.gtag = gtagSpy
    const { drawnTexts } = installCanvas2DMock()
    vi.spyOn(canvasCards, "waitForCanvasFonts").mockResolvedValue(undefined)
    const shareOrDownloadSpy = vi.spyOn(canvasCards, "shareOrDownloadCanvasPng").mockResolvedValue("downloaded")

    const result = makeSampleResult()

    act(() => {
      root.render(createElement(StatementAuditCardExportButton, { result, sha256Hex: VALID_SHA256 }))
    })

    const button = container.querySelector<HTMLButtonElement>("[data-export-statement-audit-card]")!
    const status = container.querySelector<HTMLElement>("[data-statement-audit-card-status]")!

    expect(button).not.toBeNull()
    expect(button.textContent).toContain(STATEMENT_AUDIT_CARD_EXPORT_BUTTON_LABEL)
    expect(button.className.split(/\s+/)).toEqual(expect.arrayContaining(["min-h-11", "print:hidden"]))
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
      filename: "give-bao-cao-sao-ke-vietcombank.png",
      preferShare: true,
    })

    const joined = drawnTexts.join(" ")
    expect(joined).toContain("5.000.000 ₫")
    expect(joined).toContain("1.500.000 ₫")
    expect(joined).toContain("a1b2c3d4e5f6")
    expect(joined).not.toContain(VALID_SHA256)
    expect(joined).not.toContain("0912345678")
    expect(joined).not.toContain("NGUYEN VAN AN")
    expect(joined).not.toContain(VALID_GV)
    expect(joined).not.toContain("rieng-tu")
    expect(joined).not.toContain("\u2014")

    expect(status.textContent).toContain("Đã tải thẻ ảnh báo cáo sao kê PNG 1080×1080")
    expect(gtagSpy).toHaveBeenCalledWith("event", "share_click", { channel: "copy", surface: "statement_checker" })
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

    const result = makeSampleResult()

    act(() => {
      root.render(createElement(StatementAuditCardExportButton, { result, sha256Hex: VALID_SHA256 }))
    })

    const button = container.querySelector<HTMLButtonElement>("[data-export-statement-audit-card]")!
    const status = container.querySelector<HTMLElement>("[data-statement-audit-card-status]")!

    await act(async () => {
      button.click()
    })
    expect(status.textContent).toContain("Đã mở bảng chia sẻ thẻ ảnh báo cáo sao kê PNG 1080×1080")
    expect(gtagSpy).toHaveBeenCalledWith("event", "share_click", { channel: "native", surface: "statement_checker" })

    gtagSpy.mockClear()
    await act(async () => {
      button.click()
    })
    expect(shareSpy).toHaveBeenCalledTimes(2)
    expect(gtagSpy).not.toHaveBeenCalled()
  })

  it("announces calm fallback messages without throwing when 2D canvas context or PNG encoding fails", async () => {
    const gtagSpy = vi.fn()
    window.gtag = gtagSpy
    vi.spyOn(canvasCards, "waitForCanvasFonts").mockResolvedValue(undefined)
    const getContextSpy = vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null)

    const result = makeSampleResult()

    act(() => {
      root.render(createElement(StatementAuditCardExportButton, { result }))
    })

    const button = container.querySelector<HTMLButtonElement>("[data-export-statement-audit-card]")!
    const status = container.querySelector<HTMLElement>("[data-statement-audit-card-status]")!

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

    const result = makeSampleResult()

    act(() => {
      root.render(createElement(StatementAuditCardExportButton, { result }))
    })

    const button = container.querySelector<HTMLButtonElement>("[data-export-statement-audit-card]")!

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

  it("disables export when totalRows is zero/NaN and skips download/telemetry if unmounted during font loading", async () => {
    const base = makeSampleResult()
    const malformed = {
      ...base,
      summary: { ...base.summary, totalRows: 0 },
    }
    act(() => {
      root.render(createElement(StatementAuditCardExportButton, { result: malformed }))
    })
    expect(container.querySelector<HTMLButtonElement>("[data-export-statement-audit-card]")!.disabled).toBe(true)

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
      root.render(createElement(StatementAuditCardExportButton, { result: base }))
    })
    const button = container.querySelector<HTMLButtonElement>("[data-export-statement-audit-card]")!
    await act(async () => {
      button.click()
    })
    act(() => {
      root.unmount()
    })
    await act(async () => {
      resolveFonts?.()
    })
    expect(shareSpy).not.toHaveBeenCalled()
    expect(gtagSpy).not.toHaveBeenCalled()
    // Re-create root cleanly for afterEach unmount
    root = createRoot(container)
  })

  it("keeps StatementAuditCardExportButton.tsx strictly client-safe with zero server imports, zero banned jargon, zero em-dashes, and zero raw Tailwind palette classes", () => {
    const entry = join(SRC, "app", "kiem-tra-sao-ke", "StatementAuditCardExportButton.tsx")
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

    for (const str of extractVisibleStrings(source, "StatementAuditCardExportButton.tsx")) {
      expect(str.text, `line ${str.line}: em-dash`).not.toContain("\u2014")
      for (const rule of BANNED_JARGON_RULES) {
        expect(str.text, `line ${str.line} (${rule.label})`).not.toMatch(rule.pattern)
      }
    }
  })
})
