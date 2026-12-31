import { existsSync, readFileSync, statSync } from "node:fs"
import { dirname, join, relative, resolve, sep } from "node:path"
import { fileURLToPath } from "node:url"

import ts from "typescript"
import { afterEach, describe, expect, it, vi } from "vitest"

import {
  DECREE_93_PROOF_CARD_DEFAULT_TITLE,
  DECREE_93_PROOF_CARD_DISCLAIMER,
  DECREE_93_PROOF_CARD_FOOTER_URL,
  DECREE_93_PROOF_CARD_SIZE,
  buildDecree93ProofCardFilename,
  buildDecree93ProofCardModel,
  renderDecree93ProofCardCanvas,
  scrubDecree93CardTitle,
  type Decree93ProofCardInput,
} from "./decree-93-card-canvas"
import {
  DECREE_93_CRITERIA,
  evaluateDecree93Checklist,
  evaluateDecree93DateRange,
  type Decree93DateRangeEvaluation,
} from "./decree-93-checklist"
import { containsGvCode } from "./give-share-origin"
import { detectTextPiiKinds } from "./pii-guard"

const SRC = resolve(dirname(fileURLToPath(import.meta.url)), "..")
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
  /khấu\s+trừ\s+thuế|miễn\s+thuế|hoàn\s+thuế|TT\s*96\/2015|20%\s*TNDN|chứng\s+nhận\s+chính\s+thức|được\s+cấp\s+phép|đã\s+được\s+duyệt\s+pháp\s+lý|xác\s+nhận\s+của\s+cơ\s+quan\s+nhà\s+nước/i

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

function collectModelStrings(model: ReturnType<typeof buildDecree93ProofCardModel>): string[] {
  return [
    model.eyebrow,
    model.organizerTypeLabel,
    model.campaignTitle,
    model.scoreSummaryText,
    model.tierPillText,
    ...(model.receivingWindowPill ? [model.receivingWindowPill.text] : []),
    model.disclaimer,
    model.footerUrl,
    model.footerLine,
    model.footerSubline,
    ...model.phaseBars.flatMap((phase) => [phase.label, phase.articleSummary, phase.progressText]),
  ]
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

describe("decree-93-card-canvas (Give v114B, DOS/Give#1536)", () => {
  it("builds accurate 0/10, 7/10, and 10/10 score summaries, 3-phase bars, organizer types, and receiving-window pills", () => {
    // 0/10 unspecified
    const zeroModel = buildDecree93ProofCardModel({
      evaluation: evaluateDecree93Checklist([]),
      organizerType: "unspecified",
    })
    expect(zeroModel.width).toBe(DECREE_93_PROOF_CARD_SIZE)
    expect(zeroModel.height).toBe(DECREE_93_PROOF_CARD_SIZE)
    expect(zeroModel.score).toBe(0)
    expect(zeroModel.total).toBe(10)
    expect(zeroModel.percentage).toBe(0)
    expect(zeroModel.scoreSummaryText).toBe("0/10 tiêu chí (0%)")
    expect(zeroModel.tier).toBe("high_risk")
    expect(zeroModel.tierPillTone).toBe("neutral")
    expect(zeroModel.organizerTypeLabel).toBe("Cá nhân / Tổ chức")
    expect(zeroModel.campaignTitle).toBe(DECREE_93_PROOF_CARD_DEFAULT_TITLE)
    expect(zeroModel.receivingWindowPill).toBeNull()
    expect(zeroModel.phaseBars.map((p) => p.label)).toEqual(["Trước vận động", "Trong vận động", "Kết thúc & sao kê"])
    expect(zeroModel.phaseBars.map((p) => p.progressText)).toEqual([
      "0/3 tiêu chí · 0%",
      "0/3 tiêu chí · 0%",
      "0/4 tiêu chí · 0%",
    ])

    // 7/10 individual across all campaignPurpose branches (Điều 17, Điều 22–24, other, unspecified)
    const partialEval = evaluateDecree93Checklist(DECREE_93_CRITERIA.slice(0, 7).map((c) => c.id))
    const indivRange = evaluateDecree93DateRange("01/01/2027", "30/01/2027", {
      organizerType: "individual",
      campaignPurpose: "disaster_relief",
    })
    const partialModel = buildDecree93ProofCardModel({
      evaluation: partialEval,
      organizerType: "individual",
      dateRange: indivRange,
      campaignTitle: "Áo ấm vùng cao 2026 - 2027",
    })
    expect(partialModel.scoreSummaryText).toBe("7/10 tiêu chí (70%)")
    expect(partialModel.tier).toBe("partial")
    expect(partialModel.tierPillTone).toBe("warning")
    expect(partialModel.organizerTypeLabel).toBe("Cá nhân")
    expect(partialModel.campaignTitle).toBe("Áo ấm vùng cao 2026 - 2027")
    expect(partialModel.receivingWindowPill).toEqual({
      days: 30,
      text: "Thời gian tiếp nhận: 30 ngày (Cá nhân · Điều 17)",
      tone: "neutral",
    })
    expect(partialModel.phaseBars.map((p) => p.progressText)).toEqual([
      "3/3 tiêu chí · 100%",
      "3/3 tiêu chí · 100%",
      "1/4 tiêu chí · 25%",
    ])

    const indivIllness = evaluateDecree93DateRange("01/01/2027", "30/01/2027", {
      organizerType: "individual",
      campaignPurpose: "serious_illness",
    })
    expect(
      buildDecree93ProofCardModel({ evaluation: partialEval, organizerType: "individual", dateRange: indivIllness })
        .receivingWindowPill
    ).toEqual({
      days: 30,
      text: "Thời gian tiếp nhận: 30 ngày (Cá nhân · Điều 22–24)",
      tone: "neutral",
    })

    const indivOther = evaluateDecree93DateRange("01/01/2027", "30/01/2027", {
      organizerType: "individual",
      campaignPurpose: "other_charitable",
    })
    expect(
      buildDecree93ProofCardModel({ evaluation: partialEval, organizerType: "individual", dateRange: indivOther })
        .receivingWindowPill
    ).toEqual({
      days: 30,
      text: "Thời gian tiếp nhận: 30 ngày (Cá nhân · tham khảo ngoài Điều 8/17)",
      tone: "neutral",
    })

    const indivUnspecified = evaluateDecree93DateRange("01/01/2027", "30/01/2027", {
      organizerType: "individual",
      campaignPurpose: "unspecified",
    })
    expect(
      buildDecree93ProofCardModel({ evaluation: partialEval, organizerType: "individual", dateRange: indivUnspecified })
        .receivingWindowPill
    ).toEqual({
      days: 30,
      text: "Thời gian tiếp nhận: 30 ngày (Cá nhân · tham khảo)",
      tone: "neutral",
    })

    // 10/10 organization + Article 8 within 90 days (with & without launchDate), over 90 days, and documented exception
    const fullEval = evaluateDecree93Checklist(DECREE_93_CRITERIA.map((c) => c.id))
    const within90NoLaunch = evaluateDecree93DateRange("01/01/2026", "31/03/2026", {
      organizerType: "article_6_organization",
      campaignPurpose: "disaster_relief",
    })
    const fullModel = buildDecree93ProofCardModel({
      evaluation: fullEval,
      organizerType: "article_6_organization",
      dateRange: within90NoLaunch,
      campaignTitle: "Cứu trợ bão lũ miền Trung 2026",
    })
    expect(fullModel.scoreSummaryText).toBe("10/10 tiêu chí (100%)")
    expect(fullModel.tier).toBe("ready")
    expect(fullModel.tierPillTone).toBe("brand")
    expect(fullModel.organizerTypeLabel).toBe("Tổ chức")
    expect(fullModel.receivingWindowPill).toEqual({
      days: 90,
      text: "Thời gian tiếp nhận: 90 ngày (chưa nhập ngày phát động, K2 Đ8)",
      tone: "neutral",
    })
    expect(fullModel.footerUrl).toBe(DECREE_93_PROOF_CARD_FOOTER_URL)
    expect(fullModel.disclaimer).toContain(
      "Bảng tự rà soát tham khảo theo Nghị định 93/2021/NĐ-CP, không thay thế xác nhận pháp lý"
    )
    expect(fullModel.disclaimer).not.toContain("\u2014")

    // Earlier launchDate: launch 01/01/2026 -> start 01/02/2026 -> end 31/03/2026 (receiving 59d, from launch 90d)
    const within90FromLaunch = evaluateDecree93DateRange("01/02/2026", "31/03/2026", {
      organizerType: "article_6_organization",
      campaignPurpose: "disaster_relief",
      launchDate: "01/01/2026",
    })
    expect(
      buildDecree93ProofCardModel({
        evaluation: fullEval,
        organizerType: "article_6_organization",
        dateRange: within90FromLaunch,
      }).receivingWindowPill
    ).toEqual({
      days: 90,
      text: "Tính từ ngày phát động: 90 ngày (≤ 90 ngày, Khoản 2 Điều 8)",
      tone: "neutral",
    })

    // Launch after receiving start -> neutral caveat
    const launchAfterStart = evaluateDecree93DateRange("01/01/2026", "01/03/2026", {
      organizerType: "article_6_organization",
      campaignPurpose: "disaster_relief",
      launchDate: "10/01/2026",
    })
    expect(
      buildDecree93ProofCardModel({
        evaluation: fullEval,
        organizerType: "article_6_organization",
        dateRange: launchAfterStart,
      }).receivingWindowPill
    ).toEqual({
      days: 60,
      text: "Thời gian tiếp nhận: 60 ngày (cần rà soát lại ngày phát động)",
      tone: "neutral",
    })

    const over90 = evaluateDecree93DateRange("01/01/2027", "05/04/2027", {
      organizerType: "article_6_organization",
      campaignPurpose: "disaster_relief",
    })
    const over90Model = buildDecree93ProofCardModel({
      evaluation: fullEval,
      organizerType: "article_6_organization",
      dateRange: over90,
    })
    expect(over90Model.receivingWindowPill).toEqual({
      days: 95,
      text: "Thời gian tiếp nhận: 95 ngày (> 90 ngày, xem Khoản 2 Điều 8)",
      tone: "warning",
    })

    // Earlier launchDate pushes 89-day receiving window to 95 days from launch -> must label "Tính từ ngày phát động"
    const over90FromLaunch = evaluateDecree93DateRange("01/01/2026", "30/03/2026", {
      organizerType: "article_6_organization",
      campaignPurpose: "disaster_relief",
      launchDate: "26/12/2025",
    })
    expect(
      buildDecree93ProofCardModel({
        evaluation: fullEval,
        organizerType: "article_6_organization",
        dateRange: over90FromLaunch,
      }).receivingWindowPill
    ).toEqual({
      days: 95,
      text: "Tính từ ngày phát động: 95 ngày (> 90 ngày, xem Khoản 2 Điều 8)",
      tone: "warning",
    })

    const documentedExt = evaluateDecree93DateRange("01/01/2026", "30/03/2026", {
      organizerType: "article_6_organization",
      campaignPurpose: "disaster_relief",
      launchDate: "26/12/2025",
      extensionBasis: "committee_decision",
    })
    expect(
      buildDecree93ProofCardModel({
        evaluation: fullEval,
        organizerType: "article_6_organization",
        dateRange: documentedExt,
      }).receivingWindowPill
    ).toEqual({
      days: 95,
      text: "Tính từ ngày phát động: 95 ngày (nêu căn cứ kéo dài Điều 8)",
      tone: "neutral",
    })

    // Reversed / invalid / empty date ranges omit the receiving-window pill cleanly
    const reversedRange = evaluateDecree93DateRange("15/02/2027", "15/12/2026")
    const invalidRange = evaluateDecree93DateRange("31/02/2026", "15/03/2026")
    expect(
      buildDecree93ProofCardModel({ evaluation: fullEval, dateRange: reversedRange }).receivingWindowPill
    ).toBeNull()
    expect(
      buildDecree93ProofCardModel({ evaluation: fullEval, dateRange: invalidRange }).receivingWindowPill
    ).toBeNull()

    // Adversarial oversized days value in malformed DateRangeEvaluation degrades cleanly to null
    const forgedRange = {
      status: "advisory_unspecified",
      days: 912345678,
      launchToEndDays: null,
      referenceDays: 912345678,
      measuredFromLaunchDate: false,
      launchAfterReceivingStart: false,
      organizerType: "unspecified",
      campaignPurpose: "unspecified",
      extensionBasis: "none",
      tone: "neutral",
    } as Decree93DateRangeEvaluation
    expect(buildDecree93ProofCardModel({ evaluation: fullEval, dateRange: forgedRange }).receivingWindowPill).toBeNull()

    // Every emitted string across all tiers passes Decree 13 zero-PII, zero-GV…, zero-jargon, and #1208 neutrality
    for (const model of [zeroModel, partialModel, fullModel, over90Model]) {
      for (const text of collectModelStrings(model)) {
        expect(detectTextPiiKinds(text), text).toEqual([])
        expect(containsGvCode(text), text).toBe(false)
        expect(text, text).not.toMatch(FORBIDDEN_1208_CLAIMS)
        for (const rule of BANNED_JARGON_RULES) {
          expect(text, `${rule.label}: ${text}`).not.toMatch(rule.pattern)
        }
      }
    }
  })

  it("enforces strict Decree 13 zero-PII & zero-GV… scrubbing on titles, filenames, and ignores extra Mẫu 1/2 PII properties", () => {
    // Preserves benign Vietnamese titles, dates, year ranges, ordinals, and VND amounts
    expect(scrubDecree93CardTitle("Áo ấm vùng cao 2026 - 2027")).toBe("Áo ấm vùng cao 2026 - 2027")
    expect(scrubDecree93CardTitle("Áo ấm 2026 & 2027")).toBe("Áo ấm 2026 & 2027")
    expect(scrubDecree93CardTitle("Trung thu 2026: 1000 phần quà")).toBe("Trung thu 2026: 1000 phần quà")
    expect(scrubDecree93CardTitle("Trung thu 2026: 1.000 phần quà")).toBe("Trung thu 2026: 1.000 phần quà")
    expect(scrubDecree93CardTitle("Cứu trợ đợt 1: 15/12/2026")).toBe("Cứu trợ đợt 1: 15/12/2026")
    expect(scrubDecree93CardTitle("Đợt 2: 100.000.000 ₫")).toBe("Đợt 2: 100.000.000 ₫")
    expect(scrubDecree93CardTitle("Đợt 2: 150000000 đồng")).toBe("Đợt 2: 150000000 đồng")
    expect(scrubDecree93CardTitle("Xây cầu 150000000 đồng cho bà con")).toBe("Xây cầu 150000000 đồng cho bà con")
    expect(scrubDecree93CardTitle("Xây cầu 150.000.000 ₫ đợt 15/12/2026")).toBe("Xây cầu 150.000.000 ₫ đợt 15/12/2026")
    expect(scrubDecree93CardTitle("Bữa cơm vùng cao 2026-2027 500 suất")).toBe("Bữa cơm vùng cao 2026-2027 500 suất")

    const dirtySamples: readonly { input: string; forbiddenToken: string }[] = [
      { input: "Áo ấm vùng cao 0912 345 678", forbiddenToken: "0912" },
      { input: "Áo ấm +84 (0) 912 345 678", forbiddenToken: "912" },
      { input: "Áo ấm (028) 38225678", forbiddenToken: "38225678" },
      { input: "Áo ấm CCCD 001203045678", forbiddenToken: "001203045678" },
      { input: "Áo ấm STK 19034567890123", forbiddenToken: "19034567890123" },
      { input: "Áo ấm 190345–6789012", forbiddenToken: "6789012" },
      { input: "Áo ấm 1903 & 4567 & 8901", forbiddenToken: "4567" },
      { input: "Áo ấm 1903;4567;8901;23", forbiddenToken: "4567" },
      { input: "Áo ấm 0912;345;678", forbiddenToken: "0912" },
      { input: "Áo ấm 0912|345|678", forbiddenToken: "0912" },
      { input: "Áo ấm 0912'345'678", forbiddenToken: "0912" },
      { input: "Áo ấm 0912:345:678", forbiddenToken: "0912" },
      { input: "Áo ấm 0912=345=678", forbiddenToken: "0912" },
      {
        input: "Chương trình hỗ trợ đồng bào vùng cao mùa đông năm nay dành cho các em nhỏ 0912=345=678",
        forbiddenToken: "0912",
      },
      {
        input: "Chương trình hỗ trợ đồng bào vùng cao mùa đông năm nay dành cho các em nhỏ 0912\\345\\678",
        forbiddenToken: "0912",
      },
      { input: "Áo ấm 0912 & 345 & 678", forbiddenToken: "0912" },
      { input: "Áo ấm 09\u030112\u030134\u030156\u030178", forbiddenToken: "09" },
      { input: "Áo ấm 0912345🌱678", forbiddenToken: "0912345" },
      { input: "Áo ấm lienhe@example.vn", forbiddenToken: "lienhe@example.vn" },
      { input: "Áo ấm mã GVA7K3M9P", forbiddenToken: "GVA7K3M9P" },
      { input: "Áo ấm mã GV-DEMO-204", forbiddenToken: "GV-DEMO-204" },
      { input: "Áo ấm G\u1E7EA7K3M9P", forbiddenToken: "A7K3M9P" },
      { input: "Áo ấm GV\u0301A7K3M9P", forbiddenToken: "A7K3M9P" },
      { input: "Áo ấm GV-D\u1EB8MO-204", forbiddenToken: "204" },
      { input: "Áo ấm 0792****1234 [đã ẩn]", forbiddenToken: "0792****1234" },
      { input: "Áo ấm 0912 - **** - 678", forbiddenToken: "0912" },
      { input: "Áo ấm 0912.****.678", forbiddenToken: "0912" },
      { input: "Áo ấm STK 0912-****-1234", forbiddenToken: "1234" },
      { input: 'Áo ấm 0792"****"1234', forbiddenToken: "0792" },
      { input: 'Áo ấm [đã "ẩn" SĐT]', forbiddenToken: "đã ẩn" },
      { input: "Áo ấm 0912 **** 67890", forbiddenToken: "67890" },
      { input: "Áo ấm <script>alert(1)</script> 2026", forbiddenToken: "<script>" },
      { input: "Áo ấm qua Tingee NAPAS DOSafe", forbiddenToken: "Tingee" },
    ]

    for (const sample of dirtySamples) {
      const scrubbed = scrubDecree93CardTitle(sample.input)
      expect(scrubbed, sample.input).not.toContain(sample.forbiddenToken)
      expect(detectTextPiiKinds(scrubbed), sample.input).toEqual([])
      expect(containsGvCode(scrubbed), sample.input).toBe(false)
      for (const rule of BANNED_JARGON_RULES) {
        expect(scrubbed, `${sample.input} -> ${rule.label}`).not.toMatch(rule.pattern)
      }
    }

    // Even if an untrusted runtime object smuggles Mẫu 1/2 PII fields, they are strictly ignored
    const untrustedRuntimeInput = {
      evaluation: evaluateDecree93Checklist(DECREE_93_CRITERIA.slice(0, 5).map((c) => c.id)),
      organizerType: "individual" as const,
      campaignTitle: "0912345678 GVA7K3M9P ketoan@example.vn",
      organizerName: "Nguyễn Văn An - 0988777666",
      targetLocality: "Xã Mường Tè, Tỉnh Lai Châu",
      bankAccountInfo: "19036829104567 - Techcombank - NGUYEN VAN AN",
    } as unknown as Decree93ProofCardInput

    const model = buildDecree93ProofCardModel(untrustedRuntimeInput)
    expect(model.campaignTitle).toBe(DECREE_93_PROOF_CARD_DEFAULT_TITLE)
    const serialized = collectModelStrings(model).join(" | ")
    expect(serialized).not.toContain("Nguyễn Văn An")
    expect(serialized).not.toContain("0988777666")
    expect(serialized).not.toContain("Mường Tè")
    expect(serialized).not.toContain("19036829104567")
    expect(serialized).not.toContain("Techcombank")
    expect(serialized).not.toContain("0912345678")
    expect(serialized).not.toContain("GVA7K3M9P")
    expect(serialized).not.toContain("ketoan@example.vn")
    expect(detectTextPiiKinds(serialized)).toEqual([])
    expect(containsGvCode(serialized)).toBe(false)

    // Filenames: ASCII dashes only, zero underscores, fail-closed post-slug PII & GV… guards
    expect(buildDecree93ProofCardFilename({ campaignTitle: "Áo ấm vùng cao 2026" })).toBe(
      "give-nghi-dinh-93-ao-am-vung-cao-2026.png"
    )
    expect(buildDecree93ProofCardFilename({ campaignTitle: "" })).toBe("give-nghi-dinh-93-tu-ra-soat.png")
    expect(buildDecree93ProofCardFilename(null)).toBe("give-nghi-dinh-93-tu-ra-soat.png")

    const adversarialFilenames = [
      buildDecree93ProofCardFilename({ campaignTitle: "0912345678 GVA7K3M9P" }),
      buildDecree93ProofCardFilename({ campaignTitle: "Áo ấm 0912 & 345 & 678" }),
      buildDecree93ProofCardFilename({ campaignTitle: "Áo ấm 1903 & 4567 & 8901" }),
      buildDecree93ProofCardFilename({ campaignTitle: "Áo ấm 1903;4567;8901;23" }),
      buildDecree93ProofCardFilename({ campaignTitle: "Áo ấm 0912 - **** - 678" }),
      buildDecree93ProofCardFilename({ campaignTitle: "Áo ấm GV DEMO 204" }),
      buildDecree93ProofCardFilename({ campaignTitle: "Áo ấm GṾA7K3M9P" }),
    ]
    for (const fn of adversarialFilenames) {
      expect(fn).not.toMatch(/0912|1903|4567|8901|678|gva7k3m9p|gv-demo/i)
      expect(fn).not.toContain("_")
      expect(detectTextPiiKinds(fn), fn).toEqual([])
      expect(containsGvCode(fn), fn).toBe(false)
    }
    expect(adversarialFilenames[0]).toBe("give-nghi-dinh-93-tu-ra-soat.png")
    expect(adversarialFilenames[5]).toBe("give-nghi-dinh-93-tu-ra-soat.png")
  })

  it("renders a 1080x1080 canvas with resolved body font, DESIGN.md palette, zero truncation on wide glyphs, and degrades cleanly without 2D context", () => {
    const computedFamily = '"__Be_Vietnam_Pro_test", sans-serif'
    vi.stubGlobal("document", { body: {} })
    vi.stubGlobal(
      "getComputedStyle",
      vi.fn(() => ({ fontFamily: computedFamily }))
    )

    const evaluation = evaluateDecree93Checklist(DECREE_93_CRITERIA.slice(0, 8).map((c) => c.id))
    const over90Range = evaluateDecree93DateRange("01/01/2027", "05/04/2027", {
      organizerType: "article_6_organization",
      campaignPurpose: "disaster_relief",
    })
    const model = buildDecree93ProofCardModel({
      evaluation,
      organizerType: "article_6_organization",
      dateRange: over90Range,
      campaignTitle: "Cứu trợ bão lũ miền Trung 2026",
    })

    // Wide glyph metrics (11.5px/char): pills and full #1208 disclaimer never truncate
    const { canvas, fonts, drawnTexts, fillStyles } = mockCanvas(11.5)
    expect(renderDecree93ProofCardCanvas(canvas, model)).toBe(true)
    expect(canvas.width).toBe(1080)
    expect(canvas.height).toBe(1080)
    expect(fonts.length).toBeGreaterThan(0)
    expect(fonts.every((f) => f.includes(computedFamily))).toBe(true)
    expect(fillStyles).toContain("#047857")
    expect(drawnTexts).toContain("Tổ chức")
    expect(drawnTexts).toContain("8/10 tiêu chí (80%)")
    expect(drawnTexts).toContain("Cần bổ sung trước vận động/giải ngân")
    expect(drawnTexts).toContain("Thời gian tiếp nhận: 95 ngày (> 90 ngày, xem Khoản 2 Điều 8)")
    expect(drawnTexts.some((t) => t.includes("Trước vận động"))).toBe(true)
    expect(drawnTexts.some((t) => t.includes("Trong vận động"))).toBe(true)
    expect(drawnTexts.some((t) => t.includes("Kết thúc & sao kê"))).toBe(true)
    expect(drawnTexts.some((t) => t.includes("give.vn/nghi-dinh-93"))).toBe(true)
    const joined = drawnTexts.join(" ")
    expect(joined).toContain("Bảng tự rà soát tham khảo theo Nghị định 93/2021/NĐ-CP, không thay thế xác nhận pháp lý")
    expect(joined).not.toContain("\u2014")
    expect(joined).toContain("hồ sơ và chứng từ.")
    expect(drawnTexts.some((t) => t.endsWith("…"))).toBe(false)

    // Missing 2D context returns false cleanly
    const nullCanvas = {
      width: 0,
      height: 0,
      getContext: vi.fn(() => null),
    } as unknown as HTMLCanvasElement
    expect(renderDecree93ProofCardCanvas(nullCanvas, model)).toBe(false)
  })

  it("maintains strict client-safe bundle boundary, zero banned jargon, and #1208 neutrality in source", () => {
    const entry = join(SRC, "lib", "decree-93-card-canvas.ts")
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
    expect(DECREE_93_PROOF_CARD_DISCLAIMER).toContain(
      "Bảng tự rà soát tham khảo theo Nghị định 93/2021/NĐ-CP, không thay thế xác nhận pháp lý"
    )
    expect(DECREE_93_PROOF_CARD_DISCLAIMER).not.toContain("\u2014")
    for (const str of extractVisibleStrings(source, "decree-93-card-canvas.ts")) {
      expect(str.text, `line ${str.line}`).not.toMatch(FORBIDDEN_1208_CLAIMS)
      for (const rule of BANNED_JARGON_RULES) {
        expect(str.text, `line ${str.line} (${rule.label})`).not.toMatch(rule.pattern)
      }
    }
  })
})
