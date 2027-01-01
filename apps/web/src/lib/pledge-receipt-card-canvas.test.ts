import { readFileSync } from "node:fs"
import { resolve } from "node:path"
import { describe, expect, it, vi } from "vitest"

import { TYPE_LABELS } from "@/lib/campaigns"
import { detectTextPiiKinds } from "@/lib/pii-guard"
import {
  DEFAULT_REWARD_RECEIPT_LABEL,
  NO_REWARD_RECEIPT_LABEL,
  NON_TAX_INVOICE_DISCLAIMER,
  VERIFIED_RECEIPT_FOOTER,
} from "@/lib/pledge-receipt"
import {
  buildPledgeReceiptCardModel,
  PLEDGE_RECEIPT_CARD_DEFAULT_CAMPAIGN_TITLE,
  PLEDGE_RECEIPT_CARD_EXACT_NOTE,
  PLEDGE_RECEIPT_CARD_FILENAME_FALLBACK,
  PLEDGE_RECEIPT_CARD_HIDDEN_AMOUNT_TEXT,
  PLEDGE_RECEIPT_CARD_HIDDEN_EXACT_NOTE,
  PLEDGE_RECEIPT_CARD_HIDDEN_OVERPAY_UNAVAILABLE_NOTE,
  PLEDGE_RECEIPT_CARD_HIDDEN_REFUND_NOTE,
  PLEDGE_RECEIPT_CARD_OVERPAY_UNAVAILABLE_NOTE,
  PLEDGE_RECEIPT_CARD_PUBLIC_UNAVAILABLE_NOTE,
  PLEDGE_RECEIPT_CARD_QR_EYEBROW,
  PLEDGE_RECEIPT_CARD_REFUND_NOTE,
  PLEDGE_RECEIPT_CARD_SIZE,
  PLEDGE_RECEIPT_CARD_UNTRUSTED_QR_NOTE,
  renderPledgeReceiptCardCanvas,
  type PledgeReceiptCardInput,
} from "@/lib/pledge-receipt-card-canvas"

function makeInput(overrides: Partial<PledgeReceiptCardInput> = {}): PledgeReceiptCardInput {
  return {
    receivedAmount: 350_000,
    intendedAmount: 350_000,
    refundedAmount: 0,
    refundOwedAmount: 0,
    netContributionAmount: null,
    hasRefundDisclosure: false,
    overpaymentBalanceUnavailable: false,
    campaignTitle: "Đèn gỗ thủ công",
    campaignTypeLabel: TYPE_LABELS.back,
    rewardTierLabel: "Bản sớm",
    estimatedDeliveryLabel: "Tháng 3/2027",
    organizerName: "Xưởng Đèn Gỗ",
    organizerVerified: true,
    createdAtText: "09:15 10/11/2026",
    issuedAtText: "10:30 10/11/2026",
    statementQrUrl: "https://give.vn/chien-dich/den-go/sao-ke",
    disclaimer: NON_TAX_INVOICE_DISCLAIMER,
    footerNote: VERIFIED_RECEIPT_FOOTER,
    ...overrides,
  }
}

function makeMockCanvas() {
  const fillTexts: string[] = []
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
    setLineDash: vi.fn(),
    measureText: vi.fn((text: string) => ({ width: text.length * 10 })),
    fillText: vi.fn((text: string) => {
      fillTexts.push(text)
    }),
  }
  const canvas = {
    width: 0,
    height: 0,
    getContext: vi.fn(() => ctx),
  } as unknown as HTMLCanvasElement
  return { canvas, ctx, fillTexts }
}

describe("pledge-receipt-card-canvas (Give v125B, DOS/Give#1658)", () => {
  it("contains zero Safari < 16.4 lookbehind regexes, zero U+2014 em-dashes, and zero server/network imports", () => {
    const source = readFileSync(resolve(__dirname, "./pledge-receipt-card-canvas.ts"), "utf8")
    expect(source).not.toMatch(/\(\?<[!=]/)
    expect(source).not.toContain("\u2014")
    expect(source).not.toMatch(/from\s+["'](?:server-only|react|node:|@supabase)/)
    expect(source).not.toMatch(/fetch\s*\(/)
  })

  it("builds a 1080x1080 Decree 13-safe model with reward tier, verified amount, public QR, and slug filename", () => {
    const model = buildPledgeReceiptCardModel(makeInput())!
    expect(model).not.toBeNull()
    expect(model.width).toBe(PLEDGE_RECEIPT_CARD_SIZE)
    expect(model.height).toBe(PLEDGE_RECEIPT_CARD_SIZE)
    expect(model.hideAmount).toBe(false)
    expect(model.amountText).toBe("350.000 ₫")
    expect(model.amountDisplayText).toBe("350.000 ₫")
    expect(model.heroNote).toBe(PLEDGE_RECEIPT_CARD_EXACT_NOTE)
    expect(model.breakdownLine).toBeNull()
    expect(model.rewardTierLabel).toBe("Bản sớm")
    expect(model.estimatedDeliveryLabel).toBe("Tháng 3/2027")
    expect(model.disclaimer).toBe(NON_TAX_INVOICE_DISCLAIMER)
    expect(model.qrTarget?.url).toBe("https://give.vn/chien-dich/den-go/sao-ke")
    expect(model.qr).not.toBeNull()
    expect(model.filename).toBe("give-bien-nhan-dong-hanh-den-go.png")
    expect(model.filename).not.toMatch(/GV/i)
  })

  it("preserves no-reward backing label cleanly", () => {
    const model = buildPledgeReceiptCardModel(
      makeInput({ rewardTierLabel: NO_REWARD_RECEIPT_LABEL, estimatedDeliveryLabel: null })
    )!
    expect(model.rewardTierLabel).toBe(NO_REWARD_RECEIPT_LABEL)
    expect(model.estimatedDeliveryLabel).toBeNull()
  })

  it("discloses refund, refund-owed, intended amount, and net contribution honestly when overpaid", () => {
    const model = buildPledgeReceiptCardModel(
      makeInput({
        intendedAmount: 350_000,
        receivedAmount: 500_000,
        refundedAmount: 100_000,
        refundOwedAmount: 50_000,
        netContributionAmount: 999_999, // tampered value ignored in favor of exact reconciliation math
        hasRefundDisclosure: true,
      })
    )!
    expect(model.hasRefundDisclosure).toBe(true)
    expect(model.amountText).toBe("500.000 ₫")
    expect(model.intendedAmountText).toBe("350.000 ₫")
    expect(model.refundedAmountText).toBe("100.000 ₫")
    expect(model.refundOwedAmountText).toBe("50.000 ₫")
    expect(model.netContributionAmountText).toBe("350.000 ₫")
    expect(model.heroNote).toContain(PLEDGE_RECEIPT_CARD_REFUND_NOTE)
    expect(model.heroNote).toContain("350.000 ₫")
    expect(model.breakdownLine).toContain("Cam kết: 350.000 ₫")
    expect(model.breakdownLine).toContain("Đã hoàn: 100.000 ₫")
    expect(model.breakdownLine).toContain("Còn phải hoàn: 50.000 ₫")
    expect(model.breakdownLine).toContain("Đóng góp ròng: 350.000 ₫")
  })

  it("discloses overpayment unavailable balance honestly when balance is missing", () => {
    const model = buildPledgeReceiptCardModel(
      makeInput({
        intendedAmount: 350_000,
        receivedAmount: 500_000,
        refundedAmount: 0,
        refundOwedAmount: 0,
        hasRefundDisclosure: false,
        overpaymentBalanceUnavailable: true,
      })
    )!
    expect(model.hasRefundDisclosure).toBe(false)
    expect(model.overpaymentBalanceUnavailable).toBe(true)
    expect(model.heroNote).toBe(PLEDGE_RECEIPT_CARD_OVERPAY_UNAVAILABLE_NOTE)
    expect(model.breakdownLine).toContain("Cam kết: 350.000 ₫")
    expect(model.breakdownLine).toContain("Đã đối soát: 500.000 ₫")
  })

  it("strips ALL VND figures when hideAmount is true (exact, refunded, and unavailable balance)", () => {
    const exactHidden = buildPledgeReceiptCardModel(makeInput(), { hideAmount: true })!
    expect(exactHidden.hideAmount).toBe(true)
    expect(exactHidden.amountText).toBeNull()
    expect(exactHidden.amountDisplayText).toBe(PLEDGE_RECEIPT_CARD_HIDDEN_AMOUNT_TEXT)
    expect(exactHidden.intendedAmountText).toBeNull()
    expect(exactHidden.refundedAmountText).toBeNull()
    expect(exactHidden.refundOwedAmountText).toBeNull()
    expect(exactHidden.netContributionAmountText).toBeNull()
    expect(exactHidden.breakdownLine).toBeNull()
    expect(exactHidden.heroNote).toBe(PLEDGE_RECEIPT_CARD_HIDDEN_EXACT_NOTE)

    const { canvas, fillTexts } = makeMockCanvas()
    expect(renderPledgeReceiptCardCanvas(canvas, exactHidden)).toBe(true)
    const rendered = fillTexts.join(" ")
    expect(rendered).toContain(PLEDGE_RECEIPT_CARD_HIDDEN_AMOUNT_TEXT)
    expect(rendered).not.toContain("350.000")
    expect(rendered).not.toContain("₫")

    const refundHidden = buildPledgeReceiptCardModel(
      makeInput({
        intendedAmount: 350_000,
        receivedAmount: 500_000,
        refundedAmount: 100_000,
        refundOwedAmount: 50_000,
        hasRefundDisclosure: true,
      }),
      { hideAmount: true }
    )!
    expect(refundHidden.heroNote).toBe(PLEDGE_RECEIPT_CARD_HIDDEN_REFUND_NOTE)
    expect(refundHidden.breakdownLine).toBeNull()

    const { canvas: refundCanvas, fillTexts: refundTexts } = makeMockCanvas()
    expect(renderPledgeReceiptCardCanvas(refundCanvas, refundHidden)).toBe(true)
    const refundRendered = refundTexts.join(" ")
    expect(refundRendered).not.toContain("500.000")
    expect(refundRendered).not.toContain("350.000")
    expect(refundRendered).not.toContain("100.000")
    expect(refundRendered).not.toContain("50.000")
    expect(refundRendered).not.toContain("₫")

    const overpayHidden = buildPledgeReceiptCardModel(
      makeInput({ intendedAmount: 350_000, receivedAmount: 500_000, overpaymentBalanceUnavailable: true }),
      { hideAmount: true }
    )!
    expect(overpayHidden.heroNote).toBe(PLEDGE_RECEIPT_CARD_HIDDEN_OVERPAY_UNAVAILABLE_NOTE)
    expect(overpayHidden.breakdownLine).toBeNull()

    // Money-like tokens in creator-typed reward tier titles fall back cleanly when hideAmount is true
    for (const pricedTier of [
      "Gói 350.000đ",
      "Gói 350000",
      "Gói 350 000",
      "Gói 350k",
      "Gói 1k5",
      "Gói 2tr5",
      "Gói 2 tr5",
      "Gói 1tr2",
      "Ủng hộ 1triệu5",
      "Ủng hộ 1 triệu5",
      "Gói 3tỷ2",
      "Ủng hộ 1 triệu",
      "Gói 500 VND",
      "Gói 500₫",
    ]) {
      const m = buildPledgeReceiptCardModel(makeInput({ rewardTierLabel: pricedTier }), { hideAmount: true })!
      expect(m.rewardTierLabel).toBe(DEFAULT_REWARD_RECEIPT_LABEL)
    }
    for (const safeTier of ["Đèn gỗ 3D", "Gói Đồng hành", "Sổ tay 2026", "Áo lớp 12 K65"]) {
      const m = buildPledgeReceiptCardModel(makeInput({ rewardTierLabel: safeTier }), { hideAmount: true })!
      expect(m.rewardTierLabel).toBe(safeTier)
    }
  })

  it("flags inconsistent overpayment and over-refunded balance inputs without overstating net contribution", () => {
    const partialBalance = buildPledgeReceiptCardModel(
      makeInput({
        intendedAmount: 350_000,
        receivedAmount: 500_000,
        refundedAmount: 50_000,
        refundOwedAmount: 0,
        hasRefundDisclosure: true,
      })
    )!
    expect(partialBalance.overpaymentBalanceUnavailable).toBe(true)
    expect(partialBalance.hasRefundDisclosure).toBe(false)
    expect(partialBalance.netContributionAmountText).toBeNull()
    expect(partialBalance.heroNote).toBe(PLEDGE_RECEIPT_CARD_OVERPAY_UNAVAILABLE_NOTE)

    const overRefunded = buildPledgeReceiptCardModel(
      makeInput({
        intendedAmount: 350_000,
        receivedAmount: 500_000,
        refundedAmount: 400_000,
        refundOwedAmount: 200_000,
        hasRefundDisclosure: true,
      })
    )!
    expect(overRefunded.overpaymentBalanceUnavailable).toBe(true)
    expect(overRefunded.hasRefundDisclosure).toBe(false)
    expect(overRefunded.netContributionAmountText).toBeNull()
    expect(overRefunded.heroNote).toBe(PLEDGE_RECEIPT_CARD_OVERPAY_UNAVAILABLE_NOTE)
  })

  it("fails closed on non-positive, fractional, or invalid receivedAmount", () => {
    expect(buildPledgeReceiptCardModel(makeInput({ receivedAmount: 0 }))).toBeNull()
    expect(buildPledgeReceiptCardModel(makeInput({ receivedAmount: -500 }))).toBeNull()
    expect(buildPledgeReceiptCardModel(makeInput({ receivedAmount: 100.5 }))).toBeNull()
    expect(buildPledgeReceiptCardModel(makeInput({ receivedAmount: "abc" }))).toBeNull()
    expect(buildPledgeReceiptCardModel(makeInput({ receivedAmount: null }))).toBeNull()
  })

  it("scrubs PII, address phone/email, bank accounts, GV... codes, and spoofed tax claims from text fields", () => {
    const model = buildPledgeReceiptCardModel(
      makeInput({
        campaignTitle: "Dự án GVBK2345 0912345678 STK 19034567890123",
        rewardTierLabel: "Gói quà email@example.com GVBK2345",
        organizerName: "Xưởng khấu trừ thuế CIT",
        estimatedDeliveryLabel: "0912345678",
        createdAtText: "—",
        issuedAtText: "GVBK2345",
        disclaimer: "Đây là hóa đơn VAT khấu trừ thuế CIT",
        footerNote: "GVBK2345",
      })
    )!

    expect(model.campaignTitle).toBe(PLEDGE_RECEIPT_CARD_DEFAULT_CAMPAIGN_TITLE)
    expect(model.rewardTierLabel).toBe(DEFAULT_REWARD_RECEIPT_LABEL)
    expect(model.organizerLabel).toBeNull()
    expect(model.estimatedDeliveryLabel).toBeNull()
    expect(model.createdAtText).toBeNull()
    expect(model.issuedAtText).toBeNull()
    expect(model.disclaimer).toBe(NON_TAX_INVOICE_DISCLAIMER)
    expect(model.footerNote).toBe(VERIFIED_RECEIPT_FOOTER)
    expect(detectTextPiiKinds(`${model.campaignTitle} ${model.rewardTierLabel} ${model.disclaimer}`)).toEqual([])

    for (const spoof of ["hóa đơn đỏ", "biên lai thuế", "hóa đơn GTGT", "hóa đơn điện tử"]) {
      const m = buildPledgeReceiptCardModel(makeInput({ campaignTitle: `Dự án ${spoof}` }))!
      expect(m.campaignTitle).toBe(PLEDGE_RECEIPT_CARD_DEFAULT_CAMPAIGN_TITLE)
    }

    // Glued letter-adjacent phone & bank account numbers and date-prefixed digit runs must be scrubbed (Give v126A parity)
    for (const glued of [
      "Lan0912345678",
      "VCB19034567890123",
      "Lan0912 345 678",
      "Lan0912 345.678",
      "Lan0912–345–678",
      "VCB1903 4567 8901 23",
      "VCB1903–4567–8901–23",
      "Tel+84912345678",
      "Lan 12.12.2024.1234",
      "Lan 2024-12-05-1234",
      "TK 01/02/2025/0345",
      "0912-01/05/2026",
      "1903 2025-2026",
      "1903 05/2026 1234",
      "Lan09/2026 1000",
      "VCB1903 456.789.012",
      "VCB19034567 890123",
      "VCB190345 678901",
      "1903 - 456.789.012",
    ]) {
      const m = buildPledgeReceiptCardModel(
        makeInput({ campaignTitle: glued, rewardTierLabel: glued, organizerName: glued })
      )!
      expect(m.campaignTitle).toBe(PLEDGE_RECEIPT_CARD_DEFAULT_CAMPAIGN_TITLE)
      expect(m.rewardTierLabel).toBe(DEFAULT_REWARD_RECEIPT_LABEL)
      expect(m.organizerLabel).toBeNull()
    }

    // Safe cohort date/year patterns, >=100M VND amounts, and date/month ranges remain intact
    for (const safeTitle of [
      "Dự án K65 2025-2026",
      "Xưởng T01 01/05/2026",
      "Xây cầu 150.000.000 đ",
      "Xây cầu 150 000 000 đ",
      "Xây cầu 150000000 đ",
      "Mức 100.000.000đ-200.000.000đ",
      "Mức 100.000.000-200.000.000đ",
      "Khối 12 2025-2026",
      "Khóa 65 2025-2026",
      "Trung thu 09/2026 - 500 suất quà",
      "Trung thu 09/2026 - 1000 suất quà",
      "05/2026 1.000 suất",
      "T09/2026 1000 suất",
      "Học bổng 12/2026 100 suất",
      "Quỹ tháng 05/2026 5.000.000đ",
      "Gây quỹ 01/05-30/06/26",
      "01/05/26-30/06/26",
      "Hội chợ 15-20/11/2026",
      "Gây quỹ 01/05-30/06/2026",
      "Gây quỹ 05/10/2026 - 31/12/2026",
      "01/05/2026 - 30/06/2026",
      "T01 01/05/2026 02/05/2026",
      "Học bổng 09/2026 - 05/2027",
      "Gói 1.050.000 - 2.000.000đ",
      "Gói 1.050.000 - 2.000.000",
      "Mức 100.000.000 - 200.000.000",
      "Năm 2026 - 100.000.000",
    ]) {
      const m = buildPledgeReceiptCardModel(makeInput({ campaignTitle: safeTitle }))!
      expect(m.campaignTitle).toBe(safeTitle)
    }
  })

  it("enforces strict public /chien-dich/<slug>/sao-ke QR allowlist with zero ?q=", () => {
    for (const bad of [
      "https://give.vn/chien-dich/den-go/sao-ke?q=GVBK2345",
      "https://give.vn/chien-dich/den-go/sao-ke#section",
      "http://give.vn/chien-dich/den-go/sao-ke",
      "https://evil.com/chien-dich/den-go/sao-ke",
      "https://give-git-dev-metados.vercel.app/chien-dich/den-go/sao-ke",
      "https://give.vn/quan-ly/ung-ho/GVBK2345",
      "https://give.vn/chien-dich/den-go",
      "https://give.vn/chien-dich/../admin/sao-ke",
    ]) {
      const m = buildPledgeReceiptCardModel(makeInput({ statementQrUrl: bad }))!
      expect(m.qrTarget).toBeNull()
      expect(m.qr).toBeNull()
      expect(m.qrUnavailableNote).toBe(PLEDGE_RECEIPT_CARD_UNTRUSTED_QR_NOTE)
      expect(m.filename).toBe(PLEDGE_RECEIPT_CARD_FILENAME_FALLBACK)
    }

    const noQr = buildPledgeReceiptCardModel(makeInput({ statementQrUrl: null }))!
    expect(noQr.qrUnavailableNote).toBe(PLEDGE_RECEIPT_CARD_PUBLIC_UNAVAILABLE_NOTE)
  })

  it("keeps >= 4px per QR module even with an 80-char slug, 2-line title, reward tier, refund disclosure, and timestamps", () => {
    const longSlug = "du-an-den-go-thu-cong-sang-tao-lang-nghe-truyen-thong-viet-nam-nam-2026-dot-mot1"
    expect(longSlug.length).toBe(80)
    const model = buildPledgeReceiptCardModel(
      makeInput({
        campaignTitle:
          "Dự án đèn gỗ thủ công kết hợp làng nghề truyền thống tại miền Trung phát triển bền vững năm 2026",
        rewardTierLabel: "Phiên bản giới hạn khắc tên thủ công trên gỗ tự nhiên kèm hộp quà cao cấp",
        intendedAmount: 350_000,
        receivedAmount: 500_000,
        refundedAmount: 100_000,
        refundOwedAmount: 50_000,
        hasRefundDisclosure: true,
        statementQrUrl: `https://give.vn/chien-dich/${longSlug}/sao-ke`,
      })
    )!
    expect(model.qr).not.toBeNull()
    const { canvas, ctx, fillTexts } = makeMockCanvas()
    expect(renderPledgeReceiptCardCanvas(canvas, model)).toBe(true)

    const qrWhiteBgCall = ctx.fillRect.mock.calls.find(
      (call: number[]) => call[2] === call[3] && call[2] >= 100 && call[2] < 1080
    )
    expect(qrWhiteBgCall).toBeDefined()
    const renderedBoxSize = qrWhiteBgCall![2] as number
    expect(Math.floor(renderedBoxSize / model.qr!.size)).toBeGreaterThanOrEqual(4)

    const joined = fillTexts.join(" ")
    expect(joined).toContain(PLEDGE_RECEIPT_CARD_QR_EYEBROW)
    expect(joined).toContain("không phải hóa đơn tài chính")
    expect(joined).not.toContain("\u2014")
    expect(joined).not.toMatch(/\bGV[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{6,10}\b/)
    expect(joined.replace(/\s+/g, "")).toContain(`give.vn/chien-dich/${longSlug}/sao-ke`)
  })

  it("renders non-public text-only notice when QR is null and returns false without 2D context", () => {
    const model = buildPledgeReceiptCardModel(makeInput({ statementQrUrl: null }))!
    const { canvas, fillTexts } = makeMockCanvas()
    expect(renderPledgeReceiptCardCanvas(canvas, model)).toBe(true)
    expect(fillTexts.join(" ")).toContain(PLEDGE_RECEIPT_CARD_PUBLIC_UNAVAILABLE_NOTE)
    expect(fillTexts.join(" ")).not.toContain(PLEDGE_RECEIPT_CARD_QR_EYEBROW)

    const brokenCanvas = { width: 0, height: 0, getContext: () => null } as unknown as HTMLCanvasElement
    expect(renderPledgeReceiptCardCanvas(brokenCanvas, model)).toBe(false)
  })
})
