import { existsSync, readFileSync, statSync } from "node:fs"
import { dirname, join, relative, resolve, sep } from "node:path"
import { fileURLToPath } from "node:url"

import ts from "typescript"
import { afterEach, describe, expect, it, vi } from "vitest"

import { containsGvCode } from "@/lib/give-share-origin"
import { detectTextPiiKinds } from "@/lib/pii-guard"

import {
  buildStatementAuditCardFilename,
  buildStatementAuditCardModel,
  renderStatementAuditCardCanvas,
  STATEMENT_AUDIT_CARD_FOOTER_URL,
  STATEMENT_AUDIT_CARD_SIZE,
  type StatementAuditCardModel,
} from "./audit-card-canvas"
import { analyzeStatementCsv, makeReferenceCode } from "./core"
import type { BalanceStatus, DetectionMethod, StatementCheckResult } from "./types"

const SRC = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..")
const EXTENSIONS = [".ts", ".tsx", "/index.ts", "/index.tsx"]
const SERVICE_CLIENT = join(SRC, "lib", "supabase.ts")
const SERVER_DIR = join(SRC, "server") + sep

const FORBIDDEN_1208_TAX_CLAIMS =
  /\b20\s*%|TT\s*96(?:\/2015)?|Thông tư\s*96|96\/2015|thuế\s*TNDN|\bCIT\b|khấu trừ(?:\s+thuế)?|giảm\s*thuế|miễn\s*thuế|tiết kiệm\s*thuế|ưu\s*đãi\s*thuế|chứng\s+nhận\s+chính\s+thức|được\s+cấp\s+phép|đã\s+được\s+duyệt\s+pháp\s+lý/iu

const FORBIDDEN_ACCUSATORY_WORDS =
  /lừa\s*đảo|giả\s*mạo|gian\s*lận|cắt\s*ghép|ăn\s*chặn|bị\s*chỉnh\s*sửa\s*thủ\s*công|tố\s*cáo|phạm\s*tội|chiếm\s*đoạt/iu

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
  { label: "internal tech jargon", pattern: /(?<![\p{L}\p{N}_])(?:BigInt|RAM|PII)(?![\p{L}\p{N}_])/iu },
  {
    label: "engineering jargon",
    pattern:
      /zero-PII|Web\s*Crypto|UTF-8\s*BOM|64\s*ký\s*tự\s*hex|byte\s*gốc|digital\s*PDF|zero-custody|append-only|all-or-nothing/iu,
  },
]

const VALID_SHA256 = "a1b2c3d4e5f67890abcdef1234567890a1b2c3d4e5f67890abcdef1234567890"
const VALID_GV_1 = makeReferenceCode("7K2M9Q")
const VALID_GV_2 = makeReferenceCode("4P8N3R")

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
  const sf = ts.createSourceFile(fileName, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS)
  const results: { line: number; text: string }[] = []

  function visit(node: ts.Node) {
    if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) return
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

function collectModelStrings(model: StatementAuditCardModel): string[] {
  return [
    model.eyebrow,
    model.sourceBadgeText,
    model.bankLabel,
    model.title,
    model.countsLine,
    model.balanceSectionLabel,
    model.balanceHeadline,
    model.balanceDetail,
    ...model.metrics.flatMap((m) => [m.label, m.valueText, m.subText]),
    model.sha256Label,
    ...(model.sha256Short ? [model.sha256Short] : []),
    ...model.caveatLines,
    model.footerUrl,
    model.footerLine,
    model.footerSubline,
  ]
}

function assertCleanCardText(text: string, context: string) {
  expect(detectTextPiiKinds(text), `${context}: PII in "${text}"`).toEqual([])
  expect(containsGvCode(text), `${context}: GV code in "${text}"`).toBe(false)
  expect(text, `${context}: em-dash in "${text}"`).not.toContain("\u2014")
  expect(text, `${context}: #1208 violation in "${text}"`).not.toMatch(FORBIDDEN_1208_TAX_CLAIMS)
  expect(text, `${context}: accusatory wording in "${text}"`).not.toMatch(FORBIDDEN_ACCUSATORY_WORDS)
  for (const rule of BANNED_JARGON_RULES) {
    expect(text, `${context}: jargon (${rule.label}) in "${text}"`).not.toMatch(rule.pattern)
  }
}

function makeLocalResult(overrides?: {
  sourceKind?: StatementCheckResult["sourceKind"]
  discrepancy?: boolean
  noBalance?: boolean
  insufficientRows?: boolean
  bankId?: string
  bankName?: string
  detectionMethod?: DetectionMethod
  fileName?: string
  truncated?: boolean
  skippedInvalidRows?: number
  pdfMeta?: StatementCheckResult["pdfMeta"]
}): StatementCheckResult {
  const csv = overrides?.noBalance
    ? [
        "NGAN HANG TMCP NGOAI THUONG VIET NAM - VIETCOMBANK",
        "Ngày giao dịch,Số bút toán,Phát sinh nợ,Phát sinh có,Nội dung giao dịch,Tài khoản đối ứng",
        `01/11/2026,VCB01,0,5.000.000,"${VALID_GV_1} NGUYEN VAN AN SDT 0912345678 CCCD 001203045678 UNG HO",19034567890123`,
        `02/11/2026,VCB02,1.500.000,0,"CHI VAT TU HOA DON 01",19039999888877`,
      ].join("\n")
    : overrides?.insufficientRows
      ? [
          "NGAN HANG TMCP NGOAI THUONG VIET NAM - VIETCOMBANK",
          "Ngày giao dịch,Số bút toán,Phát sinh nợ,Phát sinh có,Số dư,Nội dung giao dịch,Tài khoản đối ứng",
          `01/11/2026,VCB01,0,5.000.000,15.000.000,"${VALID_GV_1} NGUYEN VAN AN SDT 0912345678",19034567890123`,
        ].join("\n")
      : overrides?.discrepancy
        ? [
            "NGAN HANG TMCP NGOAI THUONG VIET NAM - VIETCOMBANK",
            "Ngày giao dịch,Số bút toán,Phát sinh nợ,Phát sinh có,Số dư,Nội dung giao dịch,Tài khoản đối ứng",
            `01/11/2026,VCB01,0,5.000.000,15.000.000,"${VALID_GV_1} NGUYEN VAN AN SDT 0912345678",19034567890123`,
            `02/11/2026,VCB02,0,2.000.000,19.000.000,"${VALID_GV_2} TRAN THI BINH CCCD 001203045678",19031111222233`,
            `03/11/2026,VCB03,1.000.000,0,18.000.000,"CHI VAT TU",19039999888877`,
          ].join("\n")
        : [
            "NGAN HANG TMCP NGOAI THUONG VIET NAM - VIETCOMBANK",
            "Ngày giao dịch,Số bút toán,Phát sinh nợ,Phát sinh có,Số dư,Nội dung giao dịch,Tài khoản đối ứng",
            `01/11/2026,VCB01,0,5.000.000,15.000.000,"${VALID_GV_1} NGUYEN VAN AN SDT 0912345678 email an@example.vn",19034567890123`,
            `02/11/2026,VCB02,0,2.000.000,17.000.000,"${VALID_GV_2} TRAN THI BINH CCCD 001203045678",19031111222233`,
            `03/11/2026,VCB03,3.000.000,0,14.000.000,"CHI VAT TU HOA DON 01",19039999888877`,
          ].join("\n")

  const base = analyzeStatementCsv(csv, {
    sourceKind: overrides?.sourceKind ?? "local_file",
    sourceLabel: "Tệp từ máy của bạn (chỉ xử lý cục bộ)",
    fileName: overrides?.fileName ?? "sao-ke-nguyen-van-an-19034567890123-0912345678.pdf",
  })

  return {
    ...base,
    layout: {
      ...base.layout,
      ...(overrides?.bankId !== undefined ? { bankId: overrides.bankId } : {}),
      ...(overrides?.bankName !== undefined ? { bankName: overrides.bankName } : {}),
      ...(overrides?.detectionMethod !== undefined ? { detectionMethod: overrides.detectionMethod } : {}),
    },
    summary: {
      ...base.summary,
      ...(overrides?.truncated ? { truncated: true } : {}),
      ...(overrides?.skippedInvalidRows !== undefined ? { skippedInvalidRows: overrides.skippedInvalidRows } : {}),
    },
    ...(overrides?.pdfMeta ? { pdfMeta: overrides.pdfMeta } : {}),
  }
}

function mockCanvas(pxPerChar = 10) {
  const fonts: string[] = []
  const drawnTexts: string[] = []
  const fillStyles: string[] = []
  let currentFont = ""
  let currentFillStyle = ""
  const ctx = {
    get font() {
      return currentFont
    },
    set font(value: string) {
      currentFont = value
      fonts.push(value)
    },
    get fillStyle() {
      return currentFillStyle
    },
    set fillStyle(value: string) {
      currentFillStyle = value
      fillStyles.push(value)
    },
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
    measureText: vi.fn((text: string) => ({ width: text.length * pxPerChar })),
  } as unknown as CanvasRenderingContext2D

  const canvas = {
    width: 0,
    height: 0,
    getContext: vi.fn(() => ctx),
  } as unknown as HTMLCanvasElement

  return { canvas, ctx, fonts, drawnTexts, fillStyles }
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe("audit-card-canvas (Give v115C, DOS/Give#1548)", () => {
  it("builds exact aggregate-only 1080x1080 model for continuous local statement with validated 12-hex SHA-256 and zero PII / zero GV codes", () => {
    const result = makeLocalResult()
    const model = buildStatementAuditCardModel(result, { sha256Hex: VALID_SHA256.toUpperCase() })

    expect(model.width).toBe(STATEMENT_AUDIT_CARD_SIZE)
    expect(model.height).toBe(STATEMENT_AUDIT_CARD_SIZE)
    expect(model.isSample).toBe(false)
    expect(model.isAiColumnOverride).toBe(false)
    expect(model.sourceBadgeText).toBe("Xử lý 100% cục bộ")
    expect(model.sourceBadgeTone).toBe("brand")
    expect(model.bankLabel).toBe("Vietcombank")
    expect(model.title).toBe("Kiểm tra sao kê Vietcombank")
    expect(model.balanceTone).toBe("brand")
    expect(model.balanceHeadline).toBe("Khớp chuỗi số dư liên tục")
    expect(model.balanceDetail).toContain("2 bước chuyển")
    expect(model.sha256Short).toBe("a1b2c3d4e5f6")
    expect(model.footerUrl).toBe(STATEMENT_AUDIT_CARD_FOOTER_URL)

    expect(model.metrics[0]).toMatchObject({
      label: "TỔNG TIỀN VÀO",
      valueText: "7.000.000 ₫",
      subText: "2 khoản thu",
    })
    expect(model.metrics[1]).toMatchObject({
      label: "TỔNG TIỀN RA",
      valueText: "3.000.000 ₫",
      subText: "1 khoản chi",
    })
    expect(model.metrics[2]).toMatchObject({
      label: "KHỚP MÃ GV",
      valueText: "2 giao dịch",
      subText: "7.000.000 ₫",
      highlight: true,
    })
    expect(model.metrics[3]).toMatchObject({
      label: "CHƯA CÓ MÃ GV",
      valueText: "0 giao dịch",
      subText: "0 ₫",
    })

    const allStrings = collectModelStrings(model)
    for (const text of allStrings) {
      assertCleanCardText(text, "continuous")
    }
    const serialized = allStrings.join(" | ")
    expect(serialized).not.toContain(VALID_SHA256)
    expect(serialized).not.toContain("NGUYEN VAN AN")
    expect(serialized).not.toContain("TRAN THI BINH")
    expect(serialized).not.toContain("0912345678")
    expect(serialized).not.toContain("001203045678")
    expect(serialized).not.toContain("19034567890123")
    expect(serialized).not.toContain("an@example.vn")
    expect(serialized).not.toContain("sao-ke-nguyen-van-an")
    expect(serialized).not.toContain(VALID_GV_1)
    expect(serialized).not.toContain(VALID_GV_2)
    expect(serialized).not.toContain("CHI VAT TU")
  })

  it("uses strictly neutral, non-accusatory wording for discrepancies, no_balance_column, insufficient_rows, and unknown balance status", () => {
    const discrepancyModel = buildStatementAuditCardModel(makeLocalResult({ discrepancy: true }), {
      sha256Hex: VALID_SHA256,
    })
    expect(discrepancyModel.balanceTone).toBe("warning")
    expect(discrepancyModel.balanceHeadline).toBe("Ghi nhận 1 vị trí chênh lệch số dư")
    expect(discrepancyModel.balanceDetail).toContain("Cần đối chiếu thêm với bản sao kê gốc từ ngân hàng")
    for (const text of collectModelStrings(discrepancyModel)) {
      assertCleanCardText(text, "discrepancy")
    }

    const noBalModel = buildStatementAuditCardModel(makeLocalResult({ noBalance: true }))
    expect(noBalModel.balanceTone).toBe("neutral")
    expect(noBalModel.balanceHeadline).toBe("Không có cột số dư sau giao dịch")
    for (const text of collectModelStrings(noBalModel)) {
      assertCleanCardText(text, "no_balance_column")
    }

    const insuffModel = buildStatementAuditCardModel(makeLocalResult({ insufficientRows: true }))
    expect(insuffModel.balanceTone).toBe("neutral")
    expect(insuffModel.balanceHeadline).toBe("Chưa đủ dòng có cột số dư")
    for (const text of collectModelStrings(insuffModel)) {
      assertCleanCardText(text, "insufficient_rows")
    }

    const unknownResult = makeLocalResult()
    const unknownModel = buildStatementAuditCardModel({
      ...unknownResult,
      summary: { ...unknownResult.summary, balanceStatus: "unexpected" as BalanceStatus },
    })
    expect(unknownModel.balanceTone).toBe("neutral")
    expect(unknownModel.balanceHeadline).toBe("Chưa đủ dòng có cột số dư")
  })

  it("discloses sample mode (omitting SHA-256), AI column override, PDF/row truncation, skipped rows, and handles adversarial bank names/hashes fail-closed", () => {
    const sampleModel = buildStatementAuditCardModel(makeLocalResult({ sourceKind: "sample" }), {
      sha256Hex: VALID_SHA256,
    })
    expect(sampleModel.isSample).toBe(true)
    expect(sampleModel.sourceBadgeText).toBe("Dữ liệu mẫu minh họa")
    expect(sampleModel.sourceBadgeTone).toBe("warning")
    expect(sampleModel.sha256Short).toBeNull()
    expect(sampleModel.caveatLines.some((line) => line.includes("Dữ liệu mẫu minh họa"))).toBe(true)

    const aiTruncatedModel = buildStatementAuditCardModel(
      makeLocalResult({
        detectionMethod: "ai-override",
        skippedInvalidRows: 4,
        truncated: true,
        pdfMeta: { totalPages: 220, processedPages: 150, truncatedByPages: true },
      }),
      { sha256Hex: VALID_SHA256 }
    )
    expect(aiTruncatedModel.isAiColumnOverride).toBe(true)
    expect(aiTruncatedModel.sourceBadgeText).toBe("AI hỗ trợ nhận diện cột")
    expect(aiTruncatedModel.caveatLines.some((line) => line.includes("AI hỗ trợ nhận diện cột"))).toBe(true)
    expect(aiTruncatedModel.caveatLines.some((line) => line.includes("150/220 trang PDF đầu tiên"))).toBe(true)
    expect(aiTruncatedModel.caveatLines.some((line) => line.includes("4 dòng không đọc được số tiền"))).toBe(true)
    for (const text of collectModelStrings(aiTruncatedModel)) {
      assertCleanCardText(text, "ai_truncated")
    }

    // Adversarial bank name containing phone, CCCD, email, GV code, em-dash, and jargon
    const adversarialResult = makeLocalResult({
      bankId: "custom",
      bankName: "Bank 0912345678 CCCD 001203045678 an@example.vn GVA7K3M9P — Tingee NAPAS",
    })
    const advModel = buildStatementAuditCardModel(adversarialResult, {
      sha256Hex: "0912345678900000000000000000000000000000000000000000000000000000",
    })
    expect(advModel.sha256Short).toBeNull()
    for (const text of collectModelStrings(advModel)) {
      assertCleanCardText(text, "adversarial")
    }
    expect(advModel.bankLabel).not.toContain("0912345678")
    expect(advModel.bankLabel).not.toContain("001203045678")
    expect(advModel.bankLabel).not.toContain("an@example.vn")
    expect(advModel.bankLabel).not.toContain("GVA7K3M9P")

    // Filename never includes local fileName, underscores, PII, or GV codes
    const safeFilename = buildStatementAuditCardFilename(adversarialResult)
    expect(safeFilename.startsWith("give-bao-cao-sao-ke-")).toBe(true)
    expect(safeFilename.endsWith(".png")).toBe(true)
    expect(safeFilename).not.toContain("_")
    expect(safeFilename).not.toContain("sao-ke-nguyen-van-an")
    expect(safeFilename).not.toContain("0912345678")
    expect(safeFilename).not.toContain("gva7k3m9p")
    assertCleanCardText(safeFilename, "filename")

    const sampleFilename = buildStatementAuditCardFilename(makeLocalResult({ sourceKind: "sample" }))
    expect(sampleFilename).toBe("give-bao-cao-sao-ke-mau-vietcombank.png")

    const genericFilename = buildStatementAuditCardFilename(
      makeLocalResult({ bankId: "generic", bankName: "Sao kê ngân hàng (Chuẩn chung)" })
    )
    expect(genericFilename).toBe("give-bao-cao-sao-ke-ngan-hang.png")
  })

  it("handles NaN/negative/malformed summary numbers safely without leaking invalid values", () => {
    const base = makeLocalResult()
    const malformed: StatementCheckResult = {
      ...base,
      summary: {
        ...base.summary,
        totalRows: Number.NaN,
        matchedGvCount: -5,
        unmatchedInboundCount: Number.POSITIVE_INFINITY,
        outboundCount: -1,
        totalInboundVnd: Number.NaN,
        matchedGvVnd: -100,
        unmatchedInboundVnd: -200,
        totalOutboundVnd: Number.NaN,
        skippedInvalidRows: -3,
      },
    }
    const model = buildStatementAuditCardModel(malformed)
    expect(model.metrics[0].valueText).toBe("0 ₫")
    expect(model.metrics[1].valueText).toBe("0 ₫")
    expect(model.metrics[2].valueText).toBe("0 giao dịch")
    expect(model.metrics[3].valueText).toBe("0 giao dịch")
    expect(collectModelStrings(model).join(" ")).not.toMatch(/NaN|Infinity|(?:^|\s)-\d/)
  })

  it("renders a 1080x1080 canvas with resolved body font, DESIGN.md palette, zero em-dashes, and degrades safely without 2D context", () => {
    const computedFamily = '"__Be_Vietnam_Pro_test", sans-serif'
    vi.stubGlobal("document", { body: {} })
    vi.stubGlobal(
      "getComputedStyle",
      vi.fn(() => ({ fontFamily: computedFamily }))
    )

    const result = makeLocalResult({
      detectionMethod: "ai-override",
      skippedInvalidRows: 2,
      truncated: true,
      pdfMeta: { totalPages: 200, processedPages: 150, truncatedByPages: true },
    })
    const model = buildStatementAuditCardModel(result, { sha256Hex: VALID_SHA256 })
    const { canvas, fonts, drawnTexts, fillStyles } = mockCanvas()

    expect(renderStatementAuditCardCanvas(canvas, model)).toBe(true)
    expect(canvas.width).toBe(1080)
    expect(canvas.height).toBe(1080)
    expect(fonts.length).toBeGreaterThan(0)
    expect(fonts.some((f) => f.includes(computedFamily))).toBe(true)
    expect(fonts.some((f) => f.includes("ui-monospace"))).toBe(true)
    expect(fillStyles).toContain("#047857")
    expect(drawnTexts.some((t) => t.includes("7.000.000 ₫"))).toBe(true)
    expect(drawnTexts.some((t) => t.includes("3.000.000 ₫"))).toBe(true)
    expect(drawnTexts.some((t) => t.includes("a1b2c3d4e5f6"))).toBe(true)
    expect(drawnTexts.some((t) => t.includes("give.vn/kiem-tra-sao-ke"))).toBe(true)
    for (const drawn of drawnTexts) {
      assertCleanCardText(drawn, "canvas_drawn")
    }

    // Discrepancy + sample uses calm warning top bar
    const discrepancyModel = buildStatementAuditCardModel(makeLocalResult({ discrepancy: true }))
    const warnMock = mockCanvas()
    expect(renderStatementAuditCardCanvas(warnMock.canvas, discrepancyModel)).toBe(true)
    expect(warnMock.fillStyles).toContain("#B54708")

    // Worst-case layout: 2-line bank title + SHA-256 + AI override + PDF/row truncation + skipped rows
    // MUST still render the full Decree 13/2023 & #1208 disclaimer without dropping or truncating it.
    const worstCaseResult = makeLocalResult({
      bankId: "custom",
      bankName: "Ngân hàng TMCP Ngoại thương Việt Nam Chi nhánh Trung tâm",
      detectionMethod: "ai-override",
      discrepancy: true,
      skippedInvalidRows: 5,
      truncated: true,
      pdfMeta: { totalPages: 220, processedPages: 150, truncatedByPages: true },
    })
    const worstCaseModel = buildStatementAuditCardModel(worstCaseResult, { sha256Hex: VALID_SHA256 })
    const wideMock = mockCanvas(10.5)
    expect(renderStatementAuditCardCanvas(wideMock.canvas, worstCaseModel)).toBe(true)
    const wideJoined = wideMock.drawnTexts.join(" ")
    expect(wideJoined).toContain("Nghị định 13/2023")
    expect(wideJoined).toContain("không thay thế xác nhận của ngân hàng.")
    for (const drawn of wideMock.drawnTexts) {
      assertCleanCardText(drawn, "worst_case_drawn")
    }

    // Missing 2D context returns false cleanly
    const nullCanvas = {
      width: 0,
      height: 0,
      getContext: vi.fn(() => null),
    } as unknown as HTMLCanvasElement
    expect(renderStatementAuditCardCanvas(nullCanvas, model)).toBe(false)
  })

  it("maintains strict client-safe bundle boundary, zero banned jargon, zero em-dashes, and #1208 neutrality in source", () => {
    const entry = join(SRC, "lib", "statement-checker", "audit-card-canvas.ts")
    const chains = reachable(entry)

    const offendingFiles = [...chains.entries()]
      .filter(([file]) => file === SERVICE_CLIENT || file.startsWith(SERVER_DIR))
      .map(([, chain]) => chain.map((file) => relative(SRC, file)).join(" -> "))
    expect(offendingFiles).toEqual([])

    const offendingPackages = [...chains.keys()].flatMap((file) =>
      runtimeImports(readFileSync(file, "utf8"))
        .filter(
          (specifier) =>
            specifier === "server-only" || specifier.startsWith("node:") || specifier === "ai" || specifier === "react"
        )
        .map((specifier) => `${relative(SRC, file)} -> ${specifier}`)
    )
    expect(offendingPackages).toEqual([])

    const source = readFileSync(entry, "utf8")
    for (const str of extractVisibleStrings(source, "audit-card-canvas.ts")) {
      expect(str.text, `line ${str.line}: em-dash`).not.toContain("\u2014")
      expect(str.text, `line ${str.line}: #1208`).not.toMatch(FORBIDDEN_1208_TAX_CLAIMS)
      expect(str.text, `line ${str.line}: accusatory`).not.toMatch(FORBIDDEN_ACCUSATORY_WORDS)
      for (const rule of BANNED_JARGON_RULES) {
        expect(str.text, `line ${str.line} (${rule.label})`).not.toMatch(rule.pattern)
      }
    }
  })
})
