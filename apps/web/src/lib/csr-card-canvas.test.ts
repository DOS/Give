import { existsSync, readFileSync, statSync } from "node:fs"
import { dirname, join, relative, resolve, sep } from "node:path"
import { fileURLToPath } from "node:url"

import ts from "typescript"
import { afterEach, describe, expect, it, vi } from "vitest"

import {
  CSR_BRIEF_CARD_DISCLAIMER,
  CSR_BRIEF_CARD_FOOTER_URL,
  CSR_BRIEF_CARD_SIZE,
  CSR_BRIEF_CARD_TRUST_LINE,
  buildCsrBriefCardFilename,
  buildCsrBriefCardModel,
  renderCsrBriefCardCanvas,
  scrubCsrCardText,
  type CsrBriefCardInput,
} from "./csr-card-canvas"
import { CSR_RATIO_OPTIONS, CSR_SECTOR_PRESETS, type CsrProposalInput } from "./csr-proposal"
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
  { label: "zero-custody", pattern: /zero-custody/i },
]

const FORBIDDEN_1208_CLAIMS =
  /20\s*%|TT\s*96\/2015|Thông tư 96|khấu\s+trừ\s+thuế|miễn\s+thuế|hoàn\s+thuế|\bTNDN\b|\bCIT\b|thuế|chứng\s+nhận\s+chính\s+thức|được\s+cấp\s+phép|đã\s+được\s+duyệt\s+pháp\s+lý/i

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

function collectModelStrings(model: ReturnType<typeof buildCsrBriefCardModel>): string[] {
  return [
    model.eyebrow,
    model.sectorBadge,
    model.ratioLabel,
    model.ratioBadgeText,
    model.campaignTitle,
    model.sponsorCompanyName ?? "",
    model.organizerName ?? "",
    model.targetLocality ?? "",
    model.impactSummary ?? "",
    model.contextLine ?? "",
    model.communityTargetText,
    model.maxSponsorMatchText,
    model.actualMatchedText,
    model.totalProjectedImpactText,
    model.communityRowLabel,
    model.sponsorRowLabel,
    model.totalRowLabel,
    model.capStatusText,
    model.effectiveMultiplierLabel,
    model.singleDonorLine,
    model.durationText,
    model.estimatedDonorsText,
    model.avgDonorGiftText,
    model.trustLine,
    model.disclaimerLine,
    model.footerUrl,
    model.footerLine,
    model.footerSubline,
  ].filter(Boolean)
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

describe("csr-card-canvas (Give v114C, DOS/Give#1537)", () => {
  it("computes exact BigInt matching math, shares, duration, supporters, and #1208-neutral copy across all 3 CSR sector presets and 3 ratios", () => {
    const expectedPresetTotals: Record<string, { comm: bigint; match: bigint; total: bigint; days: number }> = {
      "giao-duc": { comm: 100_000_000n, match: 100_000_000n, total: 200_000_000n, days: 30 },
      "nuoc-sach-moi-truong": { comm: 150_000_000n, match: 150_000_000n, total: 300_000_000n, days: 45 },
      "y-te-cuu-tro": { comm: 200_000_000n, match: 200_000_000n, total: 400_000_000n, days: 30 },
    }

    for (const preset of CSR_SECTOR_PRESETS) {
      const model = buildCsrBriefCardModel({ sectorId: preset.id })
      const expected = expectedPresetTotals[preset.id]!

      expect(model.width).toBe(CSR_BRIEF_CARD_SIZE)
      expect(model.height).toBe(CSR_BRIEF_CARD_SIZE)
      expect(model.ratioLabel).toBe("1:1")
      expect(model.ratioBadgeText).toBe("Đối ứng 1:1")
      expect(model.communityTargetVnd).toBe(expected.comm)
      expect(model.actualMatchedVnd).toBe(expected.match)
      expect(model.totalProjectedImpactVnd).toBe(expected.total)
      expect(model.communitySharePercent).toBe(50)
      expect(model.sponsorSharePercent).toBe(50)
      expect(model.durationDays).toBe(expected.days)
      expect(model.durationText).toBe(`${expected.days} ngày vận động`)
      expect(model.communityRowLabel).toBe("Cộng đồng góp")
      expect(model.sponsorRowLabel).toBe("Doanh nghiệp đối ứng (1:1)")
      expect(model.totalRowLabel).toBe("Tổng tác động dự kiến")
      expect(model.trustLine).toBe(CSR_BRIEF_CARD_TRUST_LINE)
      expect(model.disclaimerLine).toBe(CSR_BRIEF_CARD_DISCLAIMER)
      expect(model.disclaimerLine).toContain("Số liệu minh họa dự kiến · Không phải cam kết tài trợ ràng buộc")
      expect(model.footerUrl).toBe(CSR_BRIEF_CARD_FOOTER_URL)
      expect(model.footerLine).toContain(CSR_BRIEF_CARD_FOOTER_URL)

      for (const text of collectModelStrings(model)) {
        expect(detectTextPiiKinds(text), `${preset.id}: ${text}`).toEqual([])
        expect(containsGvCode(text), `${preset.id}: ${text}`).toBe(false)
        expect(text, `${preset.id}: ${text}`).not.toMatch(FORBIDDEN_1208_CLAIMS)
        for (const rule of BANNED_JARGON_RULES) {
          expect(text, `${preset.id}: ${rule.label}`).not.toMatch(rule.pattern)
        }
      }
    }

    // All 3 ratio presets (1:1, 1:2, 2:1) compute exact BigInt math and ratio badges
    for (const ratio of CSR_RATIO_OPTIONS) {
      const model = buildCsrBriefCardModel({
        sectorId: "giao-duc",
        ratioId: ratio.id,
        communityTargetVnd: 100_000_000n,
        maxSponsorMatchVnd: 300_000_000n,
      })
      expect(model.ratioLabel).toBe(ratio.id)
      expect(model.ratioBadgeText).toBe(`Đối ứng ${ratio.id}`)
      expect(model.sponsorRowLabel).toBe(`Doanh nghiệp đối ứng (${ratio.id})`)
      const expectedMatch = (100_000_000n * ratio.ratioNum) / ratio.ratioDen
      expect(model.actualMatchedVnd).toBe(expectedMatch)
      expect(model.totalProjectedImpactVnd).toBe(100_000_000n + expectedMatch)
    }
  })

  it("preserves exact BigInt precision on multi-trillion VND budgets, cap clamping, and zero-VND edge cases", () => {
    // Exceeds Number.MAX_SAFE_INTEGER (9,007,199,254,740,991) without any precision loss
    const hugeModel = buildCsrBriefCardModel({
      sectorId: "nuoc-sach-moi-truong",
      ratioId: "2:1",
      communityTargetVnd: 10_000_000_000_000_001n,
      maxSponsorMatchVnd: 15_000_000_000_000_003n,
      avgDonorGiftVnd: 500_000n,
      durationDays: 60,
    })

    expect(hugeModel.communityTargetVnd).toBe(10_000_000_000_000_001n)
    expect(hugeModel.communityTargetText).toBe("10.000.000.000.000.001 ₫")
    // 2:1 uncapped = 20_000_000_000_000_002n -> clamped to 15_000_000_000_000_003n
    expect(hugeModel.cappedByMatchCap).toBe(true)
    expect(hugeModel.actualMatchedVnd).toBe(15_000_000_000_000_003n)
    expect(hugeModel.actualMatchedText).toBe("15.000.000.000.000.003 ₫")
    expect(hugeModel.totalProjectedImpactVnd).toBe(25_000_000_000_000_004n)
    expect(hugeModel.totalProjectedImpactText).toBe("25.000.000.000.000.004 ₫")
    expect(hugeModel.communitySharePercent).toBe(40)
    expect(hugeModel.sponsorSharePercent).toBe(60)
    expect(hugeModel.capStatusText).toBe("Khóa trần tối đa 15.000.000.000.000.003 ₫")

    // Zero budget -> safe 0 ₫ display, 0%/0% shares, honest singleDonorLine, no NaN or division-by-zero
    const zeroModel = buildCsrBriefCardModel({
      sectorId: "giao-duc",
      communityTargetVnd: 0n,
      maxSponsorMatchVnd: 0n,
      durationDays: 1, // clamped to min 7
    })
    expect(zeroModel.communityTargetVnd).toBe(0n)
    expect(zeroModel.actualMatchedVnd).toBe(0n)
    expect(zeroModel.totalProjectedImpactVnd).toBe(0n)
    expect(zeroModel.totalProjectedImpactText).toBe("0 ₫")
    expect(zeroModel.communitySharePercent).toBe(0)
    expect(zeroModel.sponsorSharePercent).toBe(0)
    expect(zeroModel.durationDays).toBe(7)
    expect(zeroModel.estimatedDonors).toBe(0n)
    expect(zeroModel.singleDonorLine).toBe("Chưa đặt trần đối ứng")

    // Positive cap with zero community target never shows contradictory "200.000 -> 400.000" arrow
    const zeroCommunityModel = buildCsrBriefCardModel({
      sectorId: "giao-duc",
      communityTargetVnd: 0n,
      maxSponsorMatchVnd: 100_000_000n,
    })
    expect(zeroCommunityModel.singleDonorLine).toBe("Chưa đặt mục tiêu cộng đồng")

    // Positive community with zero cap never shows tautological "200.000 -> 200.000" arrow
    const zeroCapModel = buildCsrBriefCardModel({
      sectorId: "giao-duc",
      communityTargetVnd: 100_000_000n,
      maxSponsorMatchVnd: 0n,
    })
    expect(zeroCapModel.singleDonorLine).toBe("Chưa đặt trần đối ứng")

    // Tiny avg gift under 1:2 where sponsorMatchVnd === 0n never shows tautological "1 -> 1" arrow
    const tinyGiftModel = buildCsrBriefCardModel({
      sectorId: "giao-duc",
      ratioId: "1:2",
      communityTargetVnd: 100_000_000n,
      maxSponsorMatchVnd: 100_000_000n,
      avgDonorGiftVnd: 1n,
    })
    expect(tinyGiftModel.singleDonorLine).toBe("Chưa phát sinh đối ứng")
  })

  it("enforces strict Decree 13 zero-PII & zero-GV… isolation across all 5 free-text fields, ignores contact PII at runtime, and sanitizes .png filenames fail-closed", () => {
    // Preserves benign Vietnamese titles, dates, year ranges, and VND amounts
    expect(scrubCsrCardText("Học bổng vùng cao 2026 - 2027")).toBe("Học bổng vùng cao 2026 - 2027")
    expect(scrubCsrCardText("Quỹ nước sạch 150.000.000 ₫ đợt 15/12/2026")).toBe(
      "Quỹ nước sạch 150.000.000 ₫ đợt 15/12/2026"
    )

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
      { input: "Học bổng mã GV DEMO 204", forbiddenToken: "GV DEMO 204" },
      { input: "Học bổng mã GṾA7K3M9P", forbiddenToken: "GṾA7K3M9P" },
      { input: "Học bổng 0792****1234 [đã ẩn]", forbiddenToken: "0792****1234" },
      { input: "Học bổng 0912 - **** - 67890", forbiddenToken: "0912" },
      { input: "Học bổng 0912.****.12", forbiddenToken: "0912" },
      { input: "Học bổng STK 0912–••••–123456", forbiddenToken: "123456" },
      { input: 'Học bổng 0792"****"1234', forbiddenToken: "0792" },
      { input: 'Học bổng [đã "ẩn" SĐT]', forbiddenToken: "đã ẩn" },
      { input: "Học bổng <script>alert(1)</script> 2026", forbiddenToken: "<script>" },
      { input: "Học bổng qua Tingee NAPAS DOSafe", forbiddenToken: "Tingee" },
    ]

    for (const sample of dirtySamples) {
      const scrubbed = scrubCsrCardText(sample.input)
      expect(scrubbed, sample.input).not.toContain(sample.forbiddenToken)
      expect(detectTextPiiKinds(scrubbed), sample.input).toEqual([])
      expect(containsGvCode(scrubbed), sample.input).toBe(false)
      for (const rule of BANNED_JARGON_RULES) {
        expect(scrubbed, `${sample.input} -> ${rule.label}`).not.toMatch(rule.pattern)
      }
    }

    // Even if a caller forces a full CsrProposalInput containing contactName/contactEmail/contactPhone
    // plus accidental PII in all 5 free-text fields, ZERO PII or GV… code reaches the card model or canvas
    const widerDirtyInput: CsrProposalInput = {
      sectorId: "y-te-cuu-tro",
      campaignTitle: "Quỹ bệnh nhi 2026 - gọi 0912345678 mã GVA7K3M9P",
      organizerName: "Quỹ Ánh Dương - anhduong@example.vn",
      sponsorCompanyName: "Công ty Xanh Việt - STK 19034567890123",
      targetLocality: "Miền Trung - CCCD 001203045678",
      impactSummary: "Hỗ trợ 40 bệnh nhi, liên hệ GV-DEMO-204 hoặc 0987654321",
      communityTargetVnd: 200_000_000n,
      maxSponsorMatchVnd: 200_000_000n,
      ratioId: "1:1",
      durationDays: 30,
      contactName: "Nguyễn Minh Anh Bí Mật",
      contactEmail: "secret.contact@corp.vn",
      contactPhone: "0909888777",
    }

    const model = buildCsrBriefCardModel(widerDirtyInput as CsrBriefCardInput)
    expect(model.campaignTitle).toContain("Quỹ bệnh nhi 2026")
    expect(model.organizerName).toContain("Quỹ Ánh Dương")
    expect(model.sponsorCompanyName).toContain("Công ty Xanh Việt")
    expect(model.targetLocality).toContain("Miền Trung")
    expect(model.impactSummary).toContain("Hỗ trợ 40 bệnh nhi")

    const { canvas, drawnTexts } = mockCanvas()
    expect(renderCsrBriefCardCanvas(canvas, model)).toBe(true)

    const serializedAll = [...collectModelStrings(model), ...drawnTexts].join(" | ")
    for (const leaked of [
      "0912345678",
      "GVA7K3M9P",
      "anhduong@example.vn",
      "19034567890123",
      "001203045678",
      "GV-DEMO-204",
      "0987654321",
      "Nguyễn Minh Anh Bí Mật",
      "secret.contact@corp.vn",
      "0909888777",
    ]) {
      expect(serializedAll, `must not leak ${leaked}`).not.toContain(leaked)
    }
    expect(detectTextPiiKinds(serializedAll)).toEqual([])
    expect(containsGvCode(serializedAll)).toBe(false)

    // PII-only free-text inputs degrade fail-closed to safe preset title and null optional fields
    const piiOnlyModel = buildCsrBriefCardModel({
      sectorId: "giao-duc",
      campaignTitle: "0912345678 GVA7K3M9P ceo@corp.vn",
      organizerName: "0987654321",
      sponsorCompanyName: "ceo@corp.vn",
      targetLocality: "CCCD 001203045678",
      impactSummary: "STK 19034567890123",
    })
    expect(piiOnlyModel.campaignTitle).toBe(CSR_SECTOR_PRESETS[0].defaultCampaignTitle)
    expect(piiOnlyModel.organizerName).toBeNull()
    expect(piiOnlyModel.sponsorCompanyName).toBeNull()
    expect(piiOnlyModel.targetLocality).toBeNull()
    expect(piiOnlyModel.impactSummary).toBeNull()
    expect(piiOnlyModel.contextLine).toBeNull()

    // Cross-field contextLine never bridges digits across organizer/sponsor + locality
    const bridgedContextModel = buildCsrBriefCardModel({
      sectorId: "giao-duc",
      organizerName: "Quỹ 0912",
      targetLocality: "345 678",
    })
    expect(bridgedContextModel.contextLine).toBe("Đơn vị: Quỹ 0912 · Địa bàn: 345 678")
    expect(detectTextPiiKinds(bridgedContextModel.contextLine ?? "")).toEqual([])
    expect(detectTextPiiKinds((bridgedContextModel.contextLine ?? "").replace(/\s*·\s*/g, " "))).toEqual([])

    // Adversarial .png filename checks: fail-closed ASCII dashed filenames, zero underscores/PII/GV…
    const adversarialFilenames = [
      buildCsrBriefCardFilename({ campaignTitle: "0912345678 GVA7K3M9P", sectorId: "nuoc-sach-moi-truong" }),
      buildCsrBriefCardFilename({ campaignTitle: "Học bổng 0912 & 345 & 678", sectorId: "giao-duc" }),
      buildCsrBriefCardFilename({ campaignTitle: "Học bổng 1903 & 4567 & 8901 & 23", sectorId: "giao-duc" }),
      buildCsrBriefCardFilename({ campaignTitle: "Học bổng GV DEMO 204", sectorId: "giao-duc" }),
      buildCsrBriefCardFilename({ campaignTitle: "Học bổng GṾA7K3M9P", sectorId: "giao-duc" }),
      buildCsrBriefCardFilename({ campaignTitle: "Học bổng GV & DEMO & 204", sectorId: "giao-duc" }),
      buildCsrBriefCardFilename({
        campaignTitle: "0912345678",
        sectorId: "0912345678-GVA7K3M9P" as CsrBriefCardInput["sectorId"],
      }),
    ]
    expect(adversarialFilenames[0]).toBe("give-csr-nuoc-sach-moi-truong.png")
    expect(adversarialFilenames[1]).toBe("give-csr-giao-duc.png")
    expect(adversarialFilenames[2]).toBe("give-csr-giao-duc.png")
    expect(adversarialFilenames[3]).toBe("give-csr-hoc-bong.png")
    expect(adversarialFilenames[4]).toBe("give-csr-hoc-bong.png")
    expect(adversarialFilenames[5]).toBe("give-csr-giao-duc.png")
    expect(adversarialFilenames[6]).toBe("give-csr-de-xuat-csr.png")
    for (const fn of adversarialFilenames) {
      expect(fn).not.toContain("_")
      expect(detectTextPiiKinds(fn), fn).toEqual([])
      expect(containsGvCode(fn), fn).toBe(false)
    }
  })

  it("renders a 1080x1080 canvas with resolved body font, DESIGN.md palette, full disclaimer without truncation, and degrades safely without 2D context", () => {
    const computedFamily = '"__Be_Vietnam_Pro_test", sans-serif'
    vi.stubGlobal("document", { body: {} })
    vi.stubGlobal(
      "getComputedStyle",
      vi.fn(() => ({ fontFamily: computedFamily }))
    )

    const model = buildCsrBriefCardModel({
      sectorId: "giao-duc",
      ratioId: "1:1",
      sponsorCompanyName: "Công ty Cổ phần Xanh Việt",
      organizerName: "Quỹ Giáo dục Vùng cao",
      communityTargetVnd: 100_000_000n,
      maxSponsorMatchVnd: 100_000_000n,
      durationDays: 30,
    })

    const { canvas, fonts, drawnTexts, fillStyles } = mockCanvas(11.5)
    expect(renderCsrBriefCardCanvas(canvas, model)).toBe(true)
    expect(canvas.width).toBe(1080)
    expect(canvas.height).toBe(1080)
    expect(fonts.length).toBeGreaterThan(0)
    expect(fonts.every((f) => f.includes(computedFamily))).toBe(true)
    expect(fillStyles).toContain("#047857") // DESIGN.md primary trust green
    expect(fillStyles).toContain("#ECFDF5") // DESIGN.md primary-soft

    const joined = drawnTexts.join(" ")
    expect(joined).toContain("Đối ứng 1:1")
    expect(joined).toContain("Cộng đồng góp")
    expect(joined).toContain("Doanh nghiệp đối ứng (1:1)")
    expect(joined).toContain("100.000.000 ₫")
    expect(joined).toContain("200.000.000 ₫")
    expect(joined).toContain("30 ngày vận động")
    expect(joined).toContain("~500 lượt ủng hộ")
    expect(joined).toContain("Give không thu hộ, không giữ tiền")
    expect(joined).toContain("Số liệu minh họa dự kiến · Không phải cam kết tài trợ ràng buộc.")
    expect(joined).toContain("give.vn/de-xuat-csr")
    expect(joined).not.toMatch(FORBIDDEN_1208_CLAIMS)

    // Missing 2D context returns false cleanly
    const nullCanvas = {
      width: 0,
      height: 0,
      getContext: vi.fn(() => null),
    } as unknown as HTMLCanvasElement
    expect(renderCsrBriefCardCanvas(nullCanvas, model)).toBe(false)
  })

  it("maintains strict client-safe bundle boundary, zero banned jargon, and #1208 neutrality in source", () => {
    const entry = join(SRC, "lib", "csr-card-canvas.ts")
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
    for (const str of extractVisibleStrings(source, "csr-card-canvas.ts")) {
      expect(str.text, `line ${str.line}`).not.toMatch(FORBIDDEN_1208_CLAIMS)
      for (const rule of BANNED_JARGON_RULES) {
        expect(str.text, `line ${str.line} (${rule.label})`).not.toMatch(rule.pattern)
      }
    }
  })
})
