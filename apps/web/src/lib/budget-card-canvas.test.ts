import { existsSync, readFileSync, statSync } from "node:fs"
import { dirname, join, relative, resolve, sep } from "node:path"
import { fileURLToPath } from "node:url"

import ts from "typescript"
import { afterEach, describe, expect, it, vi } from "vitest"

import {
  BUDGET_PROOF_CARD_DEFAULT_TITLE,
  BUDGET_PROOF_CARD_FOOTER_URL,
  BUDGET_PROOF_CARD_SIZE,
  buildBudgetProofCardFilename,
  buildBudgetProofCardModel,
  renderBudgetProofCardCanvas,
  scrubBudgetCardTitle,
} from "./budget-card-canvas"
import {
  BUDGET_PLANNER_PRESETS,
  createDraftFromPreset,
  evaluateBudgetPlan,
  type BudgetPlanDraft,
} from "./budget-planner"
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
  /khấu\s+trừ\s+thuế|miễn\s+thuế|hoàn\s+thuế|TT\s*96\/2015|20%\s*TNDN|chứng\s+nhận\s+chính\s+thức|được\s+cấp\s+phép|đã\s+được\s+duyệt\s+pháp\s+lý/i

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

function collectModelStrings(model: ReturnType<typeof buildBudgetProofCardModel>): string[] {
  return [
    model.eyebrow,
    model.typeBadge,
    model.campaignTitle,
    model.grandTotalText,
    model.directTotalText,
    model.directShareText,
    model.countsSummaryText,
    model.allocatedShareText,
    model.balanceStatusText,
    model.contingencyShareText,
    model.contingencyPillText,
    model.decree93Note,
    model.footerUrl,
    model.footerLine,
    model.footerSubline,
    ...model.topCategories.flatMap((cat) => [cat.label, cat.totalText, cat.shareText]),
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

describe("budget-card-canvas (Give v113D, DOS/Give#1527)", () => {
  it("computes exact BigInt totals, share bars, counts, and contingency pills across all 4 built-in presets", () => {
    const expectedTotals: Record<
      string,
      { grand: bigint; text: string; items: number; milestones: number; cont: string }
    > = {
      scholarship: { grand: 150_000_000n, text: "150.000.000 ₫", items: 4, milestones: 3, cont: "8%" },
      clean_water: { grand: 275_000_000n, text: "275.000.000 ₫", items: 5, milestones: 3, cont: "9,09%" },
      emergency_relief: { grand: 280_000_000n, text: "280.000.000 ₫", items: 4, milestones: 3, cont: "7,14%" },
      creative_back: { grand: 200_000_000n, text: "200.000.000 ₫", items: 5, milestones: 3, cont: "5%" },
    }

    for (const preset of BUDGET_PLANNER_PRESETS) {
      const draft = createDraftFromPreset(preset.id)
      const model = buildBudgetProofCardModel(draft)
      const expected = expectedTotals[preset.id]!

      expect(model.width).toBe(BUDGET_PROOF_CARD_SIZE)
      expect(model.height).toBe(BUDGET_PROOF_CARD_SIZE)
      expect(model.grandTotalVnd).toBe(expected.grand)
      expect(model.grandTotalText).toBe(expected.text)
      expect(model.itemCount).toBe(expected.items)
      expect(model.milestoneCount).toBe(expected.milestones)
      expect(model.countsSummaryText).toBe(`${expected.items} hạng mục · ${expected.milestones} đợt giải ngân`)
      expect(model.balanceStatusText).toBe("Giải ngân khớp 100%")
      expect(model.balanceTone).toBe("brand")
      expect(model.isContingencyHigh).toBe(false)
      expect(model.contingencyShareText).toBe(expected.cont)
      expect(model.contingencyPillText).toBe(`Dự phòng ${expected.cont} (≤ 15%)`)
      expect(model.contingencyPillTone).toBe("brand")
      expect(model.footerUrl).toBe(BUDGET_PROOF_CARD_FOOTER_URL)
      expect(model.footerLine).toContain(BUDGET_PROOF_CARD_FOOTER_URL)

      // Top categories are sorted descending by exact BigInt total
      expect(model.topCategories.length).toBeGreaterThan(0)
      for (let i = 1; i < model.topCategories.length; i += 1) {
        expect(model.topCategories[i - 1]!.totalVnd >= model.topCategories[i]!.totalVnd).toBe(true)
      }

      // Every string in the model passes Decree 13 zero-PII, zero-GV…, zero-jargon, and #1208 neutrality
      for (const text of collectModelStrings(model)) {
        expect(detectTextPiiKinds(text), `${preset.id}: ${text}`).toEqual([])
        expect(containsGvCode(text), `${preset.id}: ${text}`).toBe(false)
        expect(text, `${preset.id}: ${text}`).not.toMatch(FORBIDDEN_1208_CLAIMS)
        for (const rule of BANNED_JARGON_RULES) {
          expect(text, `${preset.id}: ${rule.label}`).not.toMatch(rule.pattern)
        }
      }
    }
  })

  it("preserves exact BigInt precision on multi-trillion VND budgets and handles high contingency, imbalance, and empty drafts", () => {
    // Huge multi-trillion BigInt test (exceeds Number.MAX_SAFE_INTEGER = 9,007,199,254,740,991)
    const hugeDraft: BudgetPlanDraft = {
      presetId: "clean_water",
      campaignTitle: "Chương trình nước sạch liên tỉnh 2026 - 2027",
      campaignType: "charity",
      items: [
        {
          id: "h-1",
          category: "construction",
          label: "Trạm lọc nước quy mô lớn",
          quantity: 100,
          unitCostVnd: "100000000000000", // 100 trillion each -> 10 quadrillion total
          notes: "",
        },
        {
          id: "h-2",
          category: "contingency",
          label: "Dự phòng",
          quantity: 1,
          unitCostVnd: "2500000000000000", // 2.5 quadrillion -> 20% contingency
          notes: "",
        },
      ],
      milestones: [
        {
          id: "hm-1",
          title: "Đợt 1",
          allocationMode: "percent",
          percent: 60,
          amountVnd: "0",
          plannedPhase: "Quý 1",
          proofType: "red_invoice",
        },
      ],
    }

    const hugeEval = evaluateBudgetPlan(hugeDraft)
    const hugeModel = buildBudgetProofCardModel(hugeDraft, hugeEval)
    // Unit cost capped at MAX_VND_UNIT_AMOUNT = 999_999_999_999_999n for h-2
    expect(hugeModel.grandTotalVnd).toBe(10_000_000_000_000_000n + 999_999_999_999_999n)
    expect(hugeModel.grandTotalText).toBe("10.999.999.999.999.999 ₫")
    expect(hugeModel.balanceTone).toBe("warning")
    expect(hugeModel.balanceStatusText).toBe("Đã phân bổ 60%")
    expect(detectTextPiiKinds(hugeModel.grandTotalText)).toEqual([])

    // High contingency (> 15%) -> neutral warning advisory pill
    const scholarshipDraft = createDraftFromPreset("scholarship")
    const highContDraft: BudgetPlanDraft = {
      ...scholarshipDraft,
      items: scholarshipDraft.items.map((item, idx) => (idx === 3 ? { ...item, unitCostVnd: "62000000" } : item)),
    }
    const highContModel = buildBudgetProofCardModel(highContDraft)
    expect(highContModel.isContingencyHigh).toBe(true)
    expect(highContModel.contingencyShareText).toBe("31%")
    expect(highContModel.contingencyPillTone).toBe("warning")
    expect(highContModel.contingencyPillText).toBe("Dự phòng 31% (> 15%, nên giảm)")

    // Exact BigInt boundary: 15.004% rounds to 1500 bps ("15%") but MUST show warning > 15% pill cleanly
    const boundaryOver15Draft: BudgetPlanDraft = {
      ...scholarshipDraft,
      items: [
        { id: "b-1", category: "direct_aid", label: "Học bổng", quantity: 1, unitCostVnd: "84996000", notes: "" },
        { id: "b-2", category: "contingency", label: "Dự phòng", quantity: 1, unitCostVnd: "15004000", notes: "" },
      ],
      milestones: [
        {
          id: "bm-1",
          title: "Đợt 1",
          allocationMode: "percent",
          percent: 100,
          amountVnd: "0",
          plannedPhase: "Tuần 1",
          proofType: "bank_statement",
        },
      ],
    }
    const boundaryOver15Model = buildBudgetProofCardModel(boundaryOver15Draft)
    expect(boundaryOver15Model.contingencyBps).toBe(1500)
    expect(boundaryOver15Model.contingencyShareText).toBe("> 15%")
    expect(boundaryOver15Model.topCategories.find((cat) => cat.isContingency)?.shareText).toBe("> 15%")
    expect(boundaryOver15Model.isContingencyHigh).toBe(true)
    expect(boundaryOver15Model.contingencyPillTone).toBe("warning")
    expect(boundaryOver15Model.contingencyPillText).toBe("Dự phòng > 15% (nên giảm)")

    // Exact BigInt boundary: 14.996% rounds to 1500 bps ("15%") and stays safely <= 15%
    const boundaryUnder15Draft: BudgetPlanDraft = {
      ...boundaryOver15Draft,
      items: [
        { id: "b-1", category: "direct_aid", label: "Học bổng", quantity: 1, unitCostVnd: "85004000", notes: "" },
        { id: "b-2", category: "contingency", label: "Dự phòng", quantity: 1, unitCostVnd: "14996000", notes: "" },
      ],
    }
    const boundaryUnder15Model = buildBudgetProofCardModel(boundaryUnder15Draft)
    expect(boundaryUnder15Model.contingencyBps).toBe(1500)
    expect(boundaryUnder15Model.contingencyShareText).toBe("15%")
    expect(boundaryUnder15Model.topCategories.find((cat) => cat.isContingency)?.shareText).toBe("15%")
    expect(boundaryUnder15Model.isContingencyHigh).toBe(false)
    expect(boundaryUnder15Model.contingencyPillTone).toBe("brand")
    expect(boundaryUnder15Model.contingencyPillText).toBe("Dự phòng 15% (≤ 15%)")

    // Over-allocated milestones -> clear non-ambiguous wording & danger tone
    const overDraft: BudgetPlanDraft = {
      ...scholarshipDraft,
      milestones: scholarshipDraft.milestones.map((m, idx) => (idx === 0 ? { ...m, percent: 80 } : m)),
    }
    const overModel = buildBudgetProofCardModel(overDraft)
    expect(overModel.balanceTone).toBe("danger")
    expect(overModel.balanceStatusText).toBe("Vượt dự toán (160%)")

    // 1-VND under-allocation & 1-VND over-allocation never render contradictory "100%" pills
    const underOneVndDraft: BudgetPlanDraft = {
      ...scholarshipDraft,
      milestones: [
        {
          id: "u1",
          title: "Đợt 1",
          allocationMode: "amount",
          percent: 100,
          amountVnd: "149999999",
          plannedPhase: "Tuần 1",
          proofType: "red_invoice",
        },
      ],
    }
    const underOneVndModel = buildBudgetProofCardModel(underOneVndDraft)
    expect(underOneVndModel.balanceTone).toBe("warning")
    expect(underOneVndModel.balanceStatusText).toBe("Đã phân bổ 99,99%")

    const overOneVndDraft: BudgetPlanDraft = {
      ...scholarshipDraft,
      milestones: [
        {
          id: "o1",
          title: "Đợt 1",
          allocationMode: "amount",
          percent: 100,
          amountVnd: "150000001",
          plannedPhase: "Tuần 1",
          proofType: "red_invoice",
        },
      ],
    }
    const overOneVndModel = buildBudgetProofCardModel(overOneVndDraft)
    expect(overOneVndModel.balanceTone).toBe("danger")
    expect(overOneVndModel.balanceStatusText).toBe("Vượt dự toán (> 100%)")

    // Empty budget -> safe neutral defaults, zero items/milestones, zero division-by-zero
    const emptyDraft: BudgetPlanDraft = {
      presetId: "scholarship",
      campaignTitle: "",
      campaignType: "charity",
      items: [],
      milestones: [],
    }
    const emptyModel = buildBudgetProofCardModel(emptyDraft)
    expect(emptyModel.campaignTitle).toBe(BUDGET_PROOF_CARD_DEFAULT_TITLE)
    expect(emptyModel.grandTotalVnd).toBe(0n)
    expect(emptyModel.grandTotalText).toBe("0 ₫")
    expect(emptyModel.topCategories).toEqual([])
    expect(emptyModel.balanceTone).toBe("neutral")
    expect(emptyModel.contingencyPillTone).toBe("neutral")
  })

  it("enforces strict Decree 13 zero-PII & zero-GV… scrubbing on titles, filenames, and ignores PII in item/milestone text", () => {
    // Preserves benign Vietnamese titles, dates, year ranges, and VND amounts
    expect(scrubBudgetCardTitle("Học bổng vùng cao 2026 - 2027")).toBe("Học bổng vùng cao 2026 - 2027")
    expect(scrubBudgetCardTitle("Xây cầu 150.000.000 ₫ đợt 15/12/2026")).toBe("Xây cầu 150.000.000 ₫ đợt 15/12/2026")
    expect(scrubBudgetCardTitle("Áo ấm 2026-2027 500 suất")).toBe("Áo ấm 2026-2027 500 suất")

    const dirtySamples: readonly { input: string; forbiddenToken: string }[] = [
      { input: "Học bổng vùng cao 0912 345 678", forbiddenToken: "0912" },
      { input: "Học bổng +84 (0) 912 345 678", forbiddenToken: "912" },
      { input: "Học bổng (028) 38225678", forbiddenToken: "38225678" },
      { input: "Học bổng CCCD 001203045678", forbiddenToken: "001203045678" },
      { input: "Học bổng STK 19034567890123", forbiddenToken: "19034567890123" },
      { input: "Học bổng 190345–6789012", forbiddenToken: "6789012" },
      { input: "Học bổng 0912345🌱678", forbiddenToken: "0912345" },
      { input: "Học bổng lienhe@example.vn", forbiddenToken: "lienhe@example.vn" },
      { input: "Học bổng mã GVA7K3M9P", forbiddenToken: "GVA7K3M9P" },
      { input: "Học bổng mã GV-DEMO-204", forbiddenToken: "GV-DEMO-204" },
      { input: "Học bổng 0792****1234 [đã ẩn]", forbiddenToken: "0792****1234" },
      { input: "Học bổng ****-1234", forbiddenToken: "1234" },
      { input: "Học bổng 0792-****-1234", forbiddenToken: "0792" },
      { input: "Học bổng STK ••••–123456", forbiddenToken: "123456" },
      { input: "Học bổng 0912.****\u22126789", forbiddenToken: "6789" },
      { input: 'Học bổng 0792"****"1234', forbiddenToken: "0792" },
      { input: 'Học bổng [đã "ẩn" SĐT]', forbiddenToken: "đã ẩn" },
      { input: "Học bổng 0912 **** 67890", forbiddenToken: "67890" },
      { input: "Học bổng <script>alert(1)</script> 2026", forbiddenToken: "<script>" },
      { input: "Học bổng qua Tingee NAPAS DOSafe", forbiddenToken: "Tingee" },
    ]

    for (const sample of dirtySamples) {
      const scrubbed = scrubBudgetCardTitle(sample.input)
      expect(scrubbed, sample.input).not.toContain(sample.forbiddenToken)
      expect(detectTextPiiKinds(scrubbed), sample.input).toEqual([])
      expect(containsGvCode(scrubbed), sample.input).toBe(false)
      for (const rule of BANNED_JARGON_RULES) {
        expect(scrubbed, `${sample.input} -> ${rule.label}`).not.toMatch(rule.pattern)
      }
    }

    // PII-only title falls back cleanly to neutral default title & safe dashed filename
    const piiOnlyDraft: BudgetPlanDraft = {
      ...createDraftFromPreset("clean_water"),
      campaignTitle: "0912345678 GVA7K3M9P ketoan@example.vn",
      items: [
        {
          id: "p-1",
          category: "direct_aid",
          label: "Chuyển cho 0987654321 CCCD 001095012345",
          quantity: 1,
          unitCostVnd: "50000000",
          notes: "STK 19036829104567 mã GVA7K3M9P",
        },
      ],
      milestones: [
        {
          id: "pm-1",
          title: "Đợt 1 chuyển ketoan@example.vn",
          allocationMode: "percent",
          percent: 100,
          amountVnd: "50000000",
          plannedPhase: "Gọi 0912345678",
          proofType: "bank_statement",
        },
      ],
    }

    const model = buildBudgetProofCardModel(piiOnlyDraft)
    expect(model.campaignTitle).toBe(BUDGET_PROOF_CARD_DEFAULT_TITLE)
    const serialized = collectModelStrings(model).join(" | ")
    expect(serialized).not.toContain("0912345678")
    expect(serialized).not.toContain("0987654321")
    expect(serialized).not.toContain("001095012345")
    expect(serialized).not.toContain("19036829104567")
    expect(serialized).not.toContain("GVA7K3M9P")
    expect(serialized).not.toContain("ketoan@example.vn")
    expect(detectTextPiiKinds(serialized)).toEqual([])
    expect(containsGvCode(serialized)).toBe(false)

    const filename = buildBudgetProofCardFilename(piiOnlyDraft)
    expect(filename).toBe("give-du-toan-clean-water.png")
    expect(filename).not.toContain("_")
    expect(filename).not.toContain("0912345678")
    expect(filename).not.toContain("gva7k3m9p")

    // Filename post-slug fail-closed checks: punctuation-collapsed phone, GV-DEMO, NFD-collapsed GV, and unvalidated presetId
    const adversarialFilenames = [
      buildBudgetProofCardFilename({ campaignTitle: "Học bổng 0912 & 345 & 678", presetId: "scholarship" }),
      buildBudgetProofCardFilename({ campaignTitle: "Học bổng GV DEMO 204", presetId: "scholarship" }),
      buildBudgetProofCardFilename({ campaignTitle: "Học bổng GṾA7K3M9P", presetId: "scholarship" }),
      buildBudgetProofCardFilename({
        campaignTitle: "0912345678",
        presetId: "0912345678-GVA7K3M9P" as BudgetPlanDraft["presetId"],
      }),
    ]
    expect(adversarialFilenames[0]).toBe("give-du-toan-scholarship.png")
    expect(adversarialFilenames[1]).toBe("give-du-toan-scholarship.png")
    expect(adversarialFilenames[2]).toBe("give-du-toan-scholarship.png")
    expect(adversarialFilenames[3]).toBe("give-du-toan-du-toan.png")
    for (const fn of adversarialFilenames) {
      expect(detectTextPiiKinds(fn), fn).toEqual([])
      expect(containsGvCode(fn), fn).toBe(false)
    }
  })

  it("renders a 1080x1080 canvas using resolved body font, DESIGN.md palette, and degrades safely without 2D context", () => {
    const computedFamily = '"__Be_Vietnam_Pro_test", sans-serif'
    vi.stubGlobal("document", { body: {} })
    vi.stubGlobal(
      "getComputedStyle",
      vi.fn(() => ({ fontFamily: computedFamily }))
    )

    const creativeDraft = createDraftFromPreset("creative_back")
    const model = buildBudgetProofCardModel(creativeDraft)
    const { canvas, fonts, drawnTexts, fillStyles } = mockCanvas()

    expect(renderBudgetProofCardCanvas(canvas, model)).toBe(true)
    expect(canvas.width).toBe(1080)
    expect(canvas.height).toBe(1080)
    expect(fonts.length).toBeGreaterThan(0)
    expect(fonts.every((f) => f.includes(computedFamily))).toBe(true)
    expect(fillStyles).toContain("#C2410C") // creative accent top bar
    expect(drawnTexts.some((t) => t.includes("200.000.000 ₫"))).toBe(true)
    expect(drawnTexts.some((t) => t.includes("5 hạng mục · 3 đợt giải ngân"))).toBe(true)
    expect(drawnTexts.some((t) => t.includes("Dự phòng 5% (≤ 15%)"))).toBe(true)
    expect(drawnTexts.some((t) => t.includes("give.vn/du-toan"))).toBe(true)
    expect(drawnTexts.some((t) => t.includes("Nghị định 93/2021/NĐ-CP"))).toBe(true)

    // Wide glyph metrics (11.5px/char): high-contingency pill with 2 decimals and full #1208 disclaimer never truncate
    const scholarshipBase = createDraftFromPreset("scholarship")
    const wideHighContDraft: BudgetPlanDraft = {
      ...scholarshipBase,
      items: scholarshipBase.items.map((item, idx) => (idx === 3 ? { ...item, unitCostVnd: "62500000" } : item)),
    }
    const wideHighContModel = buildBudgetProofCardModel(wideHighContDraft)
    const wideMock = mockCanvas(11.5)
    expect(renderBudgetProofCardCanvas(wideMock.canvas, wideHighContModel)).toBe(true)
    expect(wideMock.drawnTexts).toContain(wideHighContModel.contingencyPillText)
    const wideJoined = wideMock.drawnTexts.join(" ")
    expect(wideJoined).toContain("không phải chứng nhận pháp lý.")
    expect(wideMock.drawnTexts.some((t) => t.endsWith("…"))).toBe(false)

    // Empty budget renders safely without NaN
    const emptyModel = buildBudgetProofCardModel({
      presetId: "scholarship",
      campaignTitle: "",
      campaignType: "charity",
      items: [],
      milestones: [],
    })
    const emptyMock = mockCanvas()
    expect(renderBudgetProofCardCanvas(emptyMock.canvas, emptyModel)).toBe(true)
    expect(emptyMock.drawnTexts.some((t) => t.includes("Chưa có hạng mục chi nào"))).toBe(true)

    // Missing 2D context returns false cleanly
    const nullCanvas = {
      width: 0,
      height: 0,
      getContext: vi.fn(() => null),
    } as unknown as HTMLCanvasElement
    expect(renderBudgetProofCardCanvas(nullCanvas, model)).toBe(false)
  })

  it("maintains strict client-safe bundle boundary, zero banned jargon, and #1208 neutrality in source", () => {
    const entry = join(SRC, "lib", "budget-card-canvas.ts")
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
    for (const str of extractVisibleStrings(source, "budget-card-canvas.ts")) {
      expect(str.text, `line ${str.line}`).not.toMatch(FORBIDDEN_1208_CLAIMS)
      for (const rule of BANNED_JARGON_RULES) {
        expect(str.text, `line ${str.line} (${rule.label})`).not.toMatch(rule.pattern)
      }
    }
  })
})
