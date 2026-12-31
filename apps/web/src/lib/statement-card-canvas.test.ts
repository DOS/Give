import { readFileSync } from "node:fs"
import { resolve } from "node:path"
import { describe, expect, it, vi } from "vitest"

import { containsGvCode } from "./give-share-origin"
import { detectTextPiiKinds } from "./pii-guard"
import {
  buildStatementCardModel,
  renderStatementCardCanvas,
  STATEMENT_CARD_DISCLAIMER,
  STATEMENT_CARD_EYEBROW,
  STATEMENT_CARD_QR_CAPTION,
  STATEMENT_CARD_QR_EYEBROW,
  STATEMENT_CARD_SIZE,
  type StatementCardInput,
  type StatementCardModel,
} from "./statement-card-canvas"
import { encodeQrMatrix } from "./viral-sharing"

function baseInput(overrides: Partial<StatementCardInput> = {}): StatementCardInput {
  return {
    campaignTitle: "Xây trường Bản Mây",
    slug: "xay-truong-ban-may",
    organizerName: "Quỹ Bản Mây",
    organizerVerified: true,
    organizerKindLabel: "Tổ chức",
    isReconciled: true,
    asset: "VND",
    isNonVndCampaign: false,
    paidVnd: "120000000",
    disbursedVnd: "80000000",
    refundedVnd: "2000000",
    remainingVnd: "38000000",
    explainedOutVnd: "80000000",
    unexplainedOutVnd: "0",
    unexplainedOutCount: 0,
    disbursementsExplainedPercent: 100,
    lastStatementAt: "2026-12-02T09:00:00.000Z",
    generatedAt: "2026-12-31T08:00:00.000Z",
    origin: "https://give.vn",
    ...overrides,
  }
}

/** Every string in the model, so a field added later is screened too. */
function modelTexts(model: StatementCardModel): string[] {
  const { qr: _qr, ...rest } = model
  const walk = (value: unknown): string[] =>
    typeof value === "string"
      ? [value]
      : value && typeof value === "object"
        ? Object.values(value).flatMap((item) => walk(item))
        : []
  return walk(rest)
}

function fakeCanvas() {
  const texts: string[] = []
  const squares: number[] = []
  const noop = () => {}
  const ctx = {
    fillRect: (_x: number, _y: number, w: number, h: number) => {
      if (w === h && w <= 10) squares.push(w)
    },
    beginPath: noop,
    moveTo: noop,
    lineTo: noop,
    quadraticCurveTo: noop,
    closePath: noop,
    fill: noop,
    stroke: noop,
    measureText: (text: string) => ({ width: text.length * 8 }),
    fillText: (text: string) => texts.push(text),
  }
  const canvas = { width: 0, height: 0, getContext: vi.fn(() => ctx) } as unknown as HTMLCanvasElement
  return { canvas, texts, squares }
}

describe("statement-card-canvas (Give v119D, DOS/Give#1591)", () => {
  it("builds the statement card with four separate VND figures and a statement QR", () => {
    const model = buildStatementCardModel(baseInput())!
    expect(model.width).toBe(STATEMENT_CARD_SIZE)
    expect(model.eyebrow).toBe(STATEMENT_CARD_EYEBROW)
    expect(model.metrics.map((m) => [m.label, m.valueText])).toEqual([
      ["ĐÃ NHẬN (VND)", "120.000.000 ₫"],
      ["ĐÃ CHI (VND)", "80.000.000 ₫"],
      ["ĐÃ HOÀN (VND)", "2.000.000 ₫"],
      ["CÒN LẠI (VND)", "38.000.000 ₫"],
    ])
    expect(model.explainedSummary.valueText).toBe("100%")
    expect(model.caveatLines).toEqual([])
    expect(model.canonicalStatementUrl).toBe("https://give.vn/chien-dich/xay-truong-ban-may/sao-ke")
    expect(model.qr).toEqual(encodeQrMatrix(model.canonicalStatementUrl))
    expect(model.qrEyebrow).toBe(STATEMENT_CARD_QR_EYEBROW)
    expect(model.qrEyebrow).toContain("KHÔNG PHẢI VIETQR")
    expect(model.qrCaption).toBe(STATEMENT_CARD_QR_CAPTION)
    expect(model.metaLine).toContain("Sao kê 02/12/2026")
    expect(model.filename).toBe("give-sao-ke-xay-truong-ban-may.png")
  })

  it("keeps exact BigInt amounts above Number.MAX_SAFE_INTEGER and caps the explained share at 99%", () => {
    const model = buildStatementCardModel(
      baseInput({
        paidVnd: "9007199254740995",
        disbursedVnd: "9007199254740993",
        refundedVnd: "1",
        remainingVnd: "1",
        explainedOutVnd: "9007199254740992",
        unexplainedOutVnd: "1",
        unexplainedOutCount: 1,
        disbursementsExplainedPercent: 100,
      })
    )!
    expect(model.metrics.map((m) => m.valueText)).toEqual([
      "9.007.199.254.740.995 ₫",
      "9.007.199.254.740.993 ₫",
      "1 ₫",
      "1 ₫",
    ])
    expect(model.explainedSummary.valueText).toBe("99%")
    expect(model.statusBadgeTone).toBe("warning")
    expect(model.caveatLines.join(" ")).toContain("1 khoản chi chưa giải trình")
  })

  it("never shows VND figures for a non-VND campaign or for missing amounts", () => {
    const nonVnd = buildStatementCardModel(baseInput({ asset: "USDC", isNonVndCampaign: true }))!
    const missing = buildStatementCardModel(
      baseInput({ paidVnd: null, disbursedVnd: undefined, refundedVnd: "12.5", remainingVnd: -5 })
    )!
    for (const model of [nonVnd, missing]) {
      expect(model.metrics.map((m) => m.valueText)).toEqual(["Chưa có", "Chưa có", "Chưa có", "Chưa có"])
      expect(modelTexts(model).join("\n")).not.toContain("₫")
      expect(model.statusBadgeText).toBe("Cần đối chiếu")
    }
    expect(nonVnd.caveatLines.join(" ")).toContain("USDC")
  })

  it("discloses non-VND transactions left out of a VND campaign's totals", () => {
    const model = buildStatementCardModel(baseInput({ excludedNonVndCount: 3 }))!
    expect(model.metrics[0].valueText).toBe("120.000.000 ₫")
    expect(model.caveatLines.join(" ")).toContain("3 giao dịch ngoài VND")
  })

  it("flags an unreconciled ledger", () => {
    const model = buildStatementCardModel(baseInput({ isReconciled: false }))!
    expect(model.statusBadgeTone).toBe("warning")
    expect(model.metrics[3].tone).toBe("warning")
    expect(model.caveatLines.join(" ")).toContain("cần đối chiếu bổ sung")
  })

  it("points every reader to the statement, never to the dossier", () => {
    const variants = [
      baseInput(),
      baseInput({ asset: "USDC", isNonVndCampaign: true }),
      baseInput({ paidVnd: "abc", disbursementsExplainedPercent: null }),
      baseInput({ isReconciled: false, unexplainedOutCount: 2, unexplainedOutVnd: "5000" }),
      // All four caveats at once, under a two-line title: none may be dropped from the image.
      baseInput({
        campaignTitle: "Xây trường và nhà bán trú cho học sinh vùng cao Bản Mây trước mùa mưa năm học mới",
        isReconciled: false,
        unexplainedOutCount: 2,
        refundedVnd: "abc",
        excludedNonVndCount: 3,
      }),
      baseInput({ disbursedVnd: "0", explainedOutVnd: "0", remainingVnd: "118000000" }),
    ]
    for (const input of variants) {
      const model = buildStatementCardModel(input)!
      const { canvas, texts } = fakeCanvas()
      expect(renderStatementCardCanvas(canvas, model)).toBe(true)
      for (const line of model.caveatLines) expect(texts).toContain(line)
      const all = [...modelTexts(model), ...texts].join("\n")
      expect(all).not.toMatch(/hồ sơ|bao-cao|quyết toán/i)
      expect(all).not.toContain("\u2014")
    }
  })

  it("fails closed on unsafe slugs and ignores untrusted origins", () => {
    for (const slug of ["INVALID_SLUG", "quy-0912345678", "ung-ho-gvabc2345"]) {
      expect(buildStatementCardModel(baseInput({ slug }))).toBeNull()
    }
    expect(buildStatementCardModel(baseInput({ origin: "https://evil.example.com" }))?.canonicalStatementUrl).toBe(
      "https://give.vn/chien-dich/xay-truong-ban-may/sao-ke"
    )
  })

  it("removes personal data, GV codes, tax claims, and fake verified badges from free text", () => {
    const pii = buildStatementCardModel(
      baseInput({
        campaignTitle: "Gây quỹ Bản Mây (đã xác minh) \u2014 LH 0912345678 GV234567AB",
        organizerName: "Nguyễn Văn A (Đã xác minh) email@example.com",
        organizerVerified: false,
      })
    )!
    const tax = buildStatementCardModel(
      baseInput({ campaignTitle: "Gây quỹ miễn thuế 20%", organizerName: "Quỹ được cấp phép TT 96" })
    )!
    expect(tax.organizerLabel).toBeNull()
    for (const model of [pii, tax]) {
      for (const text of modelTexts(model)) {
        const cleaned = text.replaceAll(model.canonicalStatementUrl, "").replaceAll(model.shortStatementUrl, "")
        expect(text).not.toContain("\u2014")
        expect(detectTextPiiKinds(cleaned)).toEqual([])
        expect(containsGvCode(cleaned)).toBe(false)
        expect(text).not.toMatch(/miễn thuế|TT 96|được cấp phép|\(đã xác minh\)|0912345678|email@example\.com/i)
      }
    }
    expect(STATEMENT_CARD_DISCLAIMER).toContain("không phải kiểm toán độc lập")
  })

  it("renders all figures at 1080x1080, keeps QR modules readable for 80-char slugs, and reports a missing context", () => {
    const model = buildStatementCardModel(
      baseInput({ slug: `chien-dich-${"a".repeat(69)}`, unexplainedOutCount: 1, unexplainedOutVnd: "1000" })
    )!
    const { canvas, texts, squares } = fakeCanvas()
    expect(renderStatementCardCanvas(canvas, model)).toBe(true)
    expect([canvas.width, canvas.height]).toEqual([1080, 1080])
    for (const metric of model.metrics) expect(texts).toContain(metric.valueText)
    expect(texts).toContain(STATEMENT_CARD_QR_EYEBROW)
    expect(squares.length).toBeGreaterThan(0)
    expect(Math.min(...squares)).toBeGreaterThanOrEqual(3)

    const noContext = { width: 0, height: 0, getContext: () => null } as unknown as HTMLCanvasElement
    expect(renderStatementCardCanvas(noContext, model)).toBe(false)
  })

  it("stays client-safe with no network, server, or React imports", () => {
    const source = readFileSync(resolve(__dirname, "./statement-card-canvas.ts"), "utf8")
    expect(source).not.toMatch(/server-only|from\s+["'](?:node:|@\/server\/|react["']|ai["'])|supabase|\bfetch\(/)
    expect(source).not.toContain("\u2014")
  })
})
