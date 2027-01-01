import { readFileSync } from "node:fs"
import { resolve } from "node:path"
import { describe, expect, it, vi } from "vitest"

import {
  ANNUAL_GIVING_CARD_FALLBACK_NAME,
  ANNUAL_GIVING_CARD_NON_TAX_DISCLAIMER,
  ANNUAL_GIVING_CARD_REFUND_NOTE,
  ANNUAL_GIVING_CARD_SIZE,
  buildAnnualGivingCardFilename,
  buildAnnualGivingCardModel,
  containsAnnualCardPii,
  isAllowedAnnualCardQrUrl,
  renderAnnualGivingCardCanvas,
  sanitizeAnnualCardOrigin,
  scrubAnnualCardDisplayName,
  type AnnualGivingCardInput,
} from "./annual-giving-card-canvas"

const BASE_INPUT: AnnualGivingCardInput = {
  year: 2026,
  donorDisplayName: "Nguyễn Minh Anh",
  totalConfirmedVnd: 1_500_000,
  totalConfirmedCount: 4,
  uniqueCampaignCount: 3,
  charityTotalVnd: 1_200_000,
  charityCount: 2,
  charityCampaignCount: 2,
  backingTotalVnd: 300_000,
  backingCount: 2,
  backingCampaignCount: 1,
  hasRewardBacking: true,
  isTruncated: false,
  scannedRows: 4,
  maxRows: 5000,
  origin: "https://give.vn",
}

function createFakeCanvas() {
  const fillTexts: string[] = []
  const fillRects: Array<{ x: number; y: number; w: number; h: number; fillStyle: string }> = []
  let currentFill = "#000000"
  const ctx = {
    get fillStyle() {
      return currentFill
    },
    set fillStyle(val: string) {
      currentFill = val
    },
    strokeStyle: "",
    lineWidth: 1,
    font: "",
    textAlign: "left" as CanvasTextAlign,
    textBaseline: "alphabetic" as CanvasTextBaseline,
    fillRect: vi.fn((x: number, y: number, w: number, h: number) => {
      fillRects.push({ x, y, w, h, fillStyle: currentFill })
    }),
    fillText: vi.fn((text: string) => {
      fillTexts.push(text)
    }),
    measureText: vi.fn((text: string) => ({ width: text.length * 10 })),
    beginPath: vi.fn(),
    moveTo: vi.fn(),
    lineTo: vi.fn(),
    quadraticCurveTo: vi.fn(),
    closePath: vi.fn(),
    arc: vi.fn(),
    fill: vi.fn(),
    stroke: vi.fn(),
  }
  const canvas = {
    width: 0,
    height: 0,
    getContext: vi.fn(() => ctx),
  } as unknown as HTMLCanvasElement
  return { canvas, ctx, fillTexts, fillRects }
}

describe("annual-giving-card-canvas (Give v124C, DOS/Give#1649)", () => {
  it("contains zero Safari < 16.4 lookbehinds, zero U+2014 em-dashes, and zero browser storage APIs", () => {
    const source = readFileSync(resolve(__dirname, "annual-giving-card-canvas.ts"), "utf8")
    expect(source).not.toMatch(/\(\?<[=!]/)
    expect(source).not.toContain("\u2014")
    expect(source).not.toMatch(/\b(?:localStorage|sessionStorage)\b/)
    expect(source).not.toContain("document.cookie")
    expect(source).not.toContain("server-only")
    expect(source).not.toContain("supabase")
    expect(source).not.toContain("ai-sdk")
  })

  it("defaults strictly to Decree 13 zero-PII OFF mode (no amounts, no VND-weighted bars, no real name)", () => {
    const model = buildAnnualGivingCardModel(BASE_INPUT)
    expect(model).not.toBeNull()
    expect(model!.showAmount).toBe(false)
    expect(model!.showDonorName).toBe(false)
    expect(model!.displayNameLabel).toBe(ANNUAL_GIVING_CARD_FALLBACK_NAME)
    expect(model!.totalConfirmedAmountText).toBeNull()
    expect(model!.charityAmountText).toBeNull()
    expect(model!.backingAmountText).toBeNull()
    expect(model!.refundNote).toBeNull()

    // Bar ratios MUST come from counts (2 vs 2 = 50/50), NOT VND (1.2M vs 300k = 80/20).
    expect(model!.charityBarPercent).toBe(50)
    expect(model!.backingBarPercent).toBe(50)

    const serialized = JSON.stringify(model)
    expect(serialized).not.toContain("Nguyễn Minh Anh")
    expect(serialized).not.toContain("1.500.000")
    expect(serialized).not.toContain("1.200.000")
    expect(serialized).not.toContain("300.000")
    expect(serialized).not.toContain("\u2014")
    expect(serialized).not.toMatch(/GV[0-9A-Z]{6,10}/i)
  })

  it("shows exact VND figures, VND-weighted bar proportions, and refund caveat when opted in", () => {
    const model = buildAnnualGivingCardModel(BASE_INPUT, {
      showAmount: true,
      showDonorName: true,
    })
    expect(model).not.toBeNull()
    expect(model!.showAmount).toBe(true)
    expect(model!.showDonorName).toBe(true)
    expect(model!.displayNameLabel).toBe("Nguyễn Minh Anh")
    expect(model!.totalConfirmedAmountText).toContain("1.500.000")
    expect(model!.charityAmountText).toContain("1.200.000")
    expect(model!.backingAmountText).toContain("300.000")
    expect(model!.charityBarPercent).toBe(80)
    expect(model!.backingBarPercent).toBe(20)
    expect(model!.refundNote).toBe(ANNUAL_GIVING_CARD_REFUND_NOTE)
  })

  it("scrubs PII and GV receipt codes from opted-in donor display names (fail-closed)", () => {
    const taintedNames = [
      "donor@example.com",
      "Minh 0912345678",
      "Minh +84 912 345 678",
      "CCCD 001203045678",
      "STK 19034567890123",
      "Lan0912345678",
      "Lan0912 345 678",
      "Lan09 12.34.5678",
      "Lan09 12.04.1978",
      "Lan09 1234-56-78",
      "VCB19034567890123",
      "VCB19034567 890123",
      "VCB190345 678901",
      "Lan+84912345678",
      "STK1903 4567 8901 23",
      "Mã GV923456",
      "Mã GV-923456",
      "Mã GV 923456",
      "GV-DEMO-AB12",
      "   ",
      "\u200b\u202e",
    ]
    for (const raw of taintedNames) {
      expect(containsAnnualCardPii(raw) || raw.replace(/\u200b|\u202e/g, "").trim() === "", raw).toBe(true)
      expect(scrubAnnualCardDisplayName(raw)).toBe(ANNUAL_GIVING_CARD_FALLBACK_NAME)
    }
    expect(scrubAnnualCardDisplayName("Trần Thu Hà")).toBe("Trần Thu Hà")
    expect(scrubAnnualCardDisplayName("CLB K65 2025-2026")).toBe("CLB K65 2025-2026")
    expect(scrubAnnualCardDisplayName("K09 2026-2027")).toBe("K09 2026-2027")
    expect(scrubAnnualCardDisplayName("A".repeat(80)).length).toBeLessThanOrEqual(48)
  })

  it("enforces strict public ${safeOrigin}/minh-bach QR allowlist (never /quan-ly/* or GV...)", () => {
    expect(sanitizeAnnualCardOrigin("https://give.vn")).toBe("https://give.vn")
    expect(sanitizeAnnualCardOrigin("https://www.give.vn")).toBe("https://give.vn")
    expect(sanitizeAnnualCardOrigin("https://beta.give.vn")).toBe("https://beta.give.vn")
    expect(sanitizeAnnualCardOrigin("http://give.vn")).toBe("https://give.vn")
    expect(sanitizeAnnualCardOrigin("https://evil.example")).toBe("https://give.vn")
    expect(sanitizeAnnualCardOrigin("https://user:pass@give.vn")).toBe("https://give.vn")
    expect(sanitizeAnnualCardOrigin("https://give.vn:8443")).toBe("https://give.vn")
    expect(sanitizeAnnualCardOrigin("https://xn--give.give.vn")).toBe("https://give.vn")
    expect(sanitizeAnnualCardOrigin("https://0912345678.give.vn")).toBe("https://give.vn")
    expect(sanitizeAnnualCardOrigin("javascript:alert(1)")).toBe("https://give.vn")

    expect(isAllowedAnnualCardQrUrl("https://give.vn/minh-bach")).toBe(true)
    expect(isAllowedAnnualCardQrUrl("https://beta.give.vn/minh-bach")).toBe(true)
    expect(isAllowedAnnualCardQrUrl("https://give.vn/quan-ly/dong-gop/bao-cao")).toBe(false)
    expect(isAllowedAnnualCardQrUrl("https://give.vn/minh-bach?q=GV923456")).toBe(false)
    expect(isAllowedAnnualCardQrUrl("https://give.vn/minh-bach#")).toBe(false)
    expect(isAllowedAnnualCardQrUrl("https://give.vn/chien-dich/abc/sao-ke")).toBe(false)
    expect(isAllowedAnnualCardQrUrl("http://give.vn/minh-bach")).toBe(false)
    expect(isAllowedAnnualCardQrUrl("https://evil.example/minh-bach")).toBe(false)

    const model = buildAnnualGivingCardModel({ ...BASE_INPUT, origin: "https://evil.example" })
    expect(model!.qrUrl).toBe("https://give.vn/minh-bach")
    expect(model!.shortQrUrl).toBe("give.vn/minh-bach")
  })

  it("includes #1208 non-tax-invoice disclaimer and renders truncation note when truncated", () => {
    const model = buildAnnualGivingCardModel({
      ...BASE_INPUT,
      isTruncated: true,
      scannedRows: 5000,
      maxRows: 5000,
    })
    expect(model).not.toBeNull()
    expect(model!.nonTaxDisclaimer).toBe(ANNUAL_GIVING_CARD_NON_TAX_DISCLAIMER)
    expect(model!.nonTaxDisclaimer.toLowerCase()).toContain("không phải hóa đơn tài chính")
    expect(model!.nonTaxDisclaimer.toLowerCase()).toContain("vat")
    expect(model!.nonTaxDisclaimer.toLowerCase()).toContain("chứng từ khấu trừ thuế")
    expect(model!.truncationNote).toContain("5.000")
  })

  it("fails closed on out-of-range year or zero confirmed contributions", () => {
    expect(buildAnnualGivingCardModel({ ...BASE_INPUT, year: 2019 })).toBeNull()
    expect(buildAnnualGivingCardModel({ ...BASE_INPUT, year: 2101 })).toBeNull()
    expect(buildAnnualGivingCardModel({ ...BASE_INPUT, totalConfirmedCount: 0 })).toBeNull()
    expect(buildAnnualGivingCardFilename(2026)).toBe("give-hanh-trinh-se-chia-2026.png")
    expect(buildAnnualGivingCardFilename(1999)).toBe("give-hanh-trinh-se-chia-nam.png")
  })

  it("renders a 1080x1080 Canvas 2D card with zero GV.../PII leak when defaults are OFF", () => {
    const model = buildAnnualGivingCardModel(BASE_INPUT)!
    const { canvas, fillTexts } = createFakeCanvas()

    expect(renderAnnualGivingCardCanvas(canvas, model)).toBe(true)
    expect(canvas.width).toBe(ANNUAL_GIVING_CARD_SIZE)
    expect(canvas.height).toBe(ANNUAL_GIVING_CARD_SIZE)

    const drawn = fillTexts.join(" | ")
    expect(drawn).toContain("Thẻ hành trình sẻ chia năm 2026")
    expect(drawn).toContain(ANNUAL_GIVING_CARD_FALLBACK_NAME)
    expect(drawn).toContain("give.vn/minh-bach")
    expect(drawn.toLowerCase()).toContain("không phải hóa đơn tài chính")
    expect(drawn).not.toContain("Nguyễn Minh Anh")
    expect(drawn).not.toContain("1.500.000")
    expect(drawn).not.toContain("1.200.000")
    expect(drawn).not.toContain("300.000")
    expect(drawn).not.toMatch(/GV[0-9A-Z]{6,10}/i)
    expect(drawn).not.toContain("\u2014")
  })

  it("clamps extreme dual-category bar ratios to 1..99 so neither non-zero segment disappears", () => {
    const mostlyCharity = buildAnnualGivingCardModel(
      { ...BASE_INPUT, charityTotalVnd: 1_000_000, backingTotalVnd: 1_000, totalConfirmedVnd: 1_001_000 },
      { showAmount: true }
    )!
    expect(mostlyCharity.charityBarPercent).toBe(99)
    expect(mostlyCharity.backingBarPercent).toBe(1)

    const mostlyBacking = buildAnnualGivingCardModel(
      { ...BASE_INPUT, charityTotalVnd: 1_000, backingTotalVnd: 1_000_000, totalConfirmedVnd: 1_001_000 },
      { showAmount: true }
    )!
    expect(mostlyBacking.charityBarPercent).toBe(1)
    expect(mostlyBacking.backingBarPercent).toBe(99)
  })

  it("renders BOTH truncationNote and refundNote when truncated, opted into amount, and hasRewardBacking", () => {
    const model = buildAnnualGivingCardModel(
      {
        ...BASE_INPUT,
        isTruncated: true,
        scannedRows: 5000,
        maxRows: 5000,
        hasRewardBacking: true,
      },
      { showAmount: true, showDonorName: true }
    )!
    expect(model.truncationNote).toContain("5.000")
    expect(model.refundNote).toBe(ANNUAL_GIVING_CARD_REFUND_NOTE)

    const { canvas, fillTexts } = createFakeCanvas()
    expect(renderAnnualGivingCardCanvas(canvas, model)).toBe(true)
    const drawn = fillTexts.join(" | ")
    expect(drawn).toContain("5.000")
    expect(drawn).toContain("Chưa tự trừ hoàn trả")
    expect(drawn).toContain("Nguyễn Minh Anh")
    expect(drawn).toContain("1.500.000")
  })

  it("returns false when canvas context is missing or QR URL fails the allowlist", () => {
    const model = buildAnnualGivingCardModel(BASE_INPUT)!
    const noCtxCanvas = { width: 0, height: 0, getContext: () => null } as unknown as HTMLCanvasElement
    expect(renderAnnualGivingCardCanvas(noCtxCanvas, model)).toBe(false)

    const { canvas } = createFakeCanvas()
    expect(
      renderAnnualGivingCardCanvas(canvas, {
        ...model,
        qrUrl: "https://give.vn/quan-ly/dong-gop/bao-cao",
      })
    ).toBe(false)
  })
})
