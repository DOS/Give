import { readFileSync } from "node:fs"
import { dirname, resolve } from "node:path"
import { fileURLToPath } from "node:url"

import { describe, expect, it } from "vitest"

import {
  clampNormalizedBox,
  DetectedPiiRiskItemSchema,
  DISBURSEMENT_AI_ALLOWED_MIMES,
  DISBURSEMENT_AI_MAX_BYTES,
  DisbursementAiCheckResponseSchema,
  NormalizedBBoxSchema,
  reconcileReceiptWithTransaction,
  toVietnamCalendarDate,
} from "./disbursement-receipt"

describe("disbursement-receipt (Give v31A Phase 1, DOS/Give#639)", () => {
  it("stays 100% client-safe with zero server/supabase/ai imports", () => {
    const filePath = resolve(dirname(fileURLToPath(import.meta.url)), "disbursement-receipt.ts")
    const source = readFileSync(filePath, "utf8")
      .replace(/\/\*[\s\S]*?\*\//g, "")
      .replace(/\/\/[^\n]*/g, "")
    expect(source).not.toMatch(/["']server-only["']/)
    expect(source).not.toMatch(/@\/server\//)
    expect(source).not.toMatch(/supabase/i)
    expect(source).not.toMatch(/from\s+["']ai["']/)
    expect(DISBURSEMENT_AI_MAX_BYTES).toBe(4 * 1024 * 1024)
    expect(DISBURSEMENT_AI_ALLOWED_MIMES).toEqual(["image/jpeg", "image/png", "image/webp"])
  })

  describe("reconcileReceiptWithTransaction — exact BigInt amount matching", () => {
    it("returns exact_match for identical amounts including formatted VND strings", () => {
      const result = reconcileReceiptWithTransaction({
        txAmountVnd: 15_000_000,
        txBookedAt: "2026-12-10T03:00:00.000Z",
        receiptAmountVnd: "15.000.000 VNĐ",
        receiptDateIso: "2026-12-10",
      })
      expect(result.reconciliation.status).toBe("exact_match")
      expect(result.reconciliation.txAmountVnd).toBe("15000000")
      expect(result.reconciliation.receiptAmountVnd).toBe("15000000")
      expect(result.reconciliation.diffVnd).toBe("0")
      expect(result.reconciliation.absDiffVnd).toBe("0")
    })

    it("preserves exact BigInt precision above Number.MAX_SAFE_INTEGER with zero float rounding", () => {
      const hugeTx = "9007199254740993"
      const hugeReceiptExact = "9007199254740993"
      const hugeReceiptPlusOne = "9007199254740994"

      const exact = reconcileReceiptWithTransaction({
        txAmountVnd: hugeTx,
        txBookedAt: "2026-12-10T03:00:00.000Z",
        receiptAmountVnd: hugeReceiptExact,
        receiptDateIso: "2026-12-10",
      })
      expect(exact.reconciliation.status).toBe("exact_match")
      expect(exact.reconciliation.diffVnd).toBe("0")

      const plusOne = reconcileReceiptWithTransaction({
        txAmountVnd: hugeTx,
        txBookedAt: "2026-12-10T03:00:00.000Z",
        receiptAmountVnd: hugeReceiptPlusOne,
        receiptDateIso: "2026-12-10",
      })
      expect(plusOne.reconciliation.status).toBe("minor_diff")
      expect(plusOne.reconciliation.diffVnd).toBe("1")
      expect(plusOne.reconciliation.absDiffVnd).toBe("1")
    })

    it("classifies minor_diff via <= 50,000 VND absolute rule and exact <= 1% BigInt rule", () => {
      // Absolute rule: 200,000 tx vs 250,000 receipt -> 50,000 diff (25%, but <= 50,000n)
      const byAbsCap = reconcileReceiptWithTransaction({
        txAmountVnd: 200_000,
        txBookedAt: "2026-12-10T03:00:00.000Z",
        receiptAmountVnd: 250_000,
        receiptDateIso: "2026-12-10",
      })
      expect(byAbsCap.reconciliation.status).toBe("minor_diff")
      expect(byAbsCap.reconciliation.diffVnd).toBe("50000")

      // Absolute boundary +1: 200,000 tx vs 250,001 receipt -> > 50,000n and > 1% -> mismatch
      const pastAbsCap = reconcileReceiptWithTransaction({
        txAmountVnd: 200_000,
        txBookedAt: "2026-12-10T03:00:00.000Z",
        receiptAmountVnd: 250_001,
        receiptDateIso: "2026-12-10",
      })
      expect(pastAbsCap.reconciliation.status).toBe("mismatch")

      // 1% exact boundary: 10,000,000 tx vs 9,900,000 receipt -> absDiff = 100,000 (100,000 * 100 === 10,000,000)
      const atOnePercent = reconcileReceiptWithTransaction({
        txAmountVnd: 10_000_000,
        txBookedAt: "2026-12-10T03:00:00.000Z",
        receiptAmountVnd: "9,900,000",
        receiptDateIso: "2026-12-10",
      })
      expect(atOnePercent.reconciliation.status).toBe("minor_diff")
      expect(atOnePercent.reconciliation.diffVnd).toBe("-100000")
      expect(atOnePercent.reconciliation.absDiffVnd).toBe("100000")

      // 1% boundary +1 VND: 10,000,000 tx vs 9,899,999 receipt -> mismatch
      const pastOnePercent = reconcileReceiptWithTransaction({
        txAmountVnd: 10_000_000,
        txBookedAt: "2026-12-10T03:00:00.000Z",
        receiptAmountVnd: "9899999",
        receiptDateIso: "2026-12-10",
      })
      expect(pastOnePercent.reconciliation.status).toBe("mismatch")
      expect(pastOnePercent.reconciliation.absDiffVnd).toBe("100001")
    })

    it("returns missing_amount for null, empty, zero, decimal, or garbage receipt amounts", () => {
      for (const bad of [null, undefined, "", "0", "-50000", "150000.5", "không rõ"]) {
        const res = reconcileReceiptWithTransaction({
          txAmountVnd: 5_000_000,
          txBookedAt: "2026-12-10T03:00:00.000Z",
          receiptAmountVnd: bad,
          receiptDateIso: "2026-12-10",
        })
        expect(res.reconciliation.status).toBe("missing_amount")
        expect(res.reconciliation.diffVnd).toBeNull()
        expect(res.reconciliation.summaryVi).toContain("chứng từ")
      }
    })

    it("skips VND reconciliation cleanly for non-VND transactions (USD/USDC) and distinguishes invalid tx amounts", () => {
      for (const asset of ["USD", "USDC", "usd"]) {
        const res = reconcileReceiptWithTransaction({
          txAmountVnd: 500,
          txAsset: asset,
          txBookedAt: "2026-12-10T03:00:00.000Z",
          receiptAmountVnd: "12.500.000 VNĐ",
          receiptDateIso: "2026-12-10",
        })
        expect(res.reconciliation.status).toBe("missing_amount")
        expect(res.reconciliation.txAmountVnd).toBeNull()
        expect(res.reconciliation.receiptAmountVnd).toBe("12500000")
        expect(res.reconciliation.diffVnd).toBeNull()
        expect(res.reconciliation.absDiffVnd).toBeNull()
        expect(res.reconciliation.summaryVi).toContain(asset.toUpperCase())
      }

      // Invalid / non-positive bank tx amount produces distinct summaryVi from missing receipt amount
      for (const badTx of [0, -100_000, "", "invalid"]) {
        const res = reconcileReceiptWithTransaction({
          txAmountVnd: badTx,
          txAsset: "VND",
          txBookedAt: "2026-12-10T03:00:00.000Z",
          receiptAmountVnd: "5.000.000 VNĐ",
          receiptDateIso: "2026-12-10",
        })
        expect(res.reconciliation.status).toBe("missing_amount")
        expect(res.reconciliation.txAmountVnd).toBeNull()
        expect(res.reconciliation.receiptAmountVnd).toBe("5000000")
        expect(res.reconciliation.summaryVi).toContain("giao dịch ngân hàng")
      }
    })
  })

  describe("reconcileReceiptWithTransaction — Vietnam (+07:00) calendar dates", () => {
    it("handles UTC midnight crossing into Vietnam +07:00 next calendar day", () => {
      // 2026-12-10T17:30:00Z is 2026-12-11 00:30:00+07:00 in Vietnam!
      expect(toVietnamCalendarDate("2026-12-10T17:30:00.000Z")).toBe("2026-12-11")
      expect(toVietnamCalendarDate("2026-12-10T16:59:59.000Z")).toBe("2026-12-10")

      const sameDay = reconcileReceiptWithTransaction({
        txAmountVnd: 1_000_000,
        txBookedAt: "2026-12-10T17:30:00.000Z",
        receiptAmountVnd: 1_000_000,
        receiptDateIso: "2026-12-11",
      })
      expect(sameDay.dateReconciliation.status).toBe("same_day")
      expect(sameDay.dateReconciliation.txDateVn).toBe("2026-12-11")
      expect(sameDay.dateReconciliation.receiptDateVn).toBe("2026-12-11")
      expect(sameDay.dateReconciliation.diffDays).toBe(0)
    })

    it("classifies within_window (±1..7 days) and date_mismatch (> 7 days)", () => {
      const plus7 = reconcileReceiptWithTransaction({
        txAmountVnd: 1_000_000,
        txBookedAt: "2026-12-10T04:00:00.000Z",
        receiptAmountVnd: 1_000_000,
        receiptDateIso: "2026-12-17",
      })
      expect(plus7.dateReconciliation.status).toBe("within_window")
      expect(plus7.dateReconciliation.diffDays).toBe(7)

      const minus7 = reconcileReceiptWithTransaction({
        txAmountVnd: 1_000_000,
        txBookedAt: "2026-12-10T04:00:00.000Z",
        receiptAmountVnd: 1_000_000,
        receiptDateIso: "2026-12-03",
      })
      expect(minus7.dateReconciliation.status).toBe("within_window")
      expect(minus7.dateReconciliation.diffDays).toBe(-7)

      const plus8 = reconcileReceiptWithTransaction({
        txAmountVnd: 1_000_000,
        txBookedAt: "2026-12-10T04:00:00.000Z",
        receiptAmountVnd: 1_000_000,
        receiptDateIso: "2026-12-18",
      })
      expect(plus8.dateReconciliation.status).toBe("date_mismatch")
      expect(plus8.dateReconciliation.diffDays).toBe(8)

      const minus8 = reconcileReceiptWithTransaction({
        txAmountVnd: 1_000_000,
        txBookedAt: "2026-12-10T04:00:00.000Z",
        receiptAmountVnd: 1_000_000,
        receiptDateIso: "2026-12-02",
      })
      expect(minus8.dateReconciliation.status).toBe("date_mismatch")
      expect(minus8.dateReconciliation.diffDays).toBe(-8)
    })

    it("rejects impossible calendar dates, non-ISO formats, and strictly parses Postgres/ISO-8601 timestamptz", () => {
      expect(toVietnamCalendarDate("2026-02-30")).toBeNull()
      expect(toVietnamCalendarDate("2026-02-30 10:00:00Z")).toBeNull()
      expect(toVietnamCalendarDate("2026-13-01")).toBeNull()
      expect(toVietnamCalendarDate("10/12/2026")).toBeNull()
      expect(toVietnamCalendarDate("not-a-date")).toBeNull()
      expect(toVietnamCalendarDate("2026-12-13T25:00:00Z")).toBeNull()
      expect(toVietnamCalendarDate("2026-12-13T10:00:00+25:00")).toBeNull()

      // Strict ISO-8601 & Postgres timestamptz with Z, +00, +07, +07:00
      expect(toVietnamCalendarDate("2026-12-12T18:30:00Z")).toBe("2026-12-13")
      expect(toVietnamCalendarDate("2026-12-12 18:30:00+00")).toBe("2026-12-13")
      expect(toVietnamCalendarDate("2026-12-13T00:00:00+07")).toBe("2026-12-13")
      expect(toVietnamCalendarDate("2026-12-13 00:00:00.123456+07:00")).toBe("2026-12-13")

      const missing = reconcileReceiptWithTransaction({
        txAmountVnd: 1_000_000,
        txBookedAt: "2026-12-10T04:00:00.000Z",
        receiptAmountVnd: 1_000_000,
        receiptDateIso: "2026-02-30",
      })
      expect(missing.dateReconciliation.status).toBe("missing_date")
      expect(missing.dateReconciliation.diffDays).toBeNull()
    })
  })

  describe("clampNormalizedBox & Zod schemas", () => {
    it("clamps partially out-of-bounds boxes cleanly and drops invalid/tiny boxes", () => {
      const clampedLeft = clampNormalizedBox({ x: -0.1, y: 0.2, width: 0.35, height: 0.2 })
      expect(clampedLeft).not.toBeNull()
      expect(clampedLeft!.x).toBe(0)
      expect(clampedLeft!.width).toBeCloseTo(0.25, 10)
      expect(NormalizedBBoxSchema.safeParse(clampedLeft).success).toBe(true)

      const clampedRight = clampNormalizedBox({ x: 0.8, y: 0.85, width: 0.5, height: 0.4 })
      expect(clampedRight).not.toBeNull()
      expect(clampedRight!.x).toBe(0.8)
      expect(clampedRight!.x + clampedRight!.width).toBeLessThanOrEqual(1)
      expect(clampedRight!.y + clampedRight!.height).toBeLessThanOrEqual(1)
      expect(NormalizedBBoxSchema.safeParse(clampedRight).success).toBe(true)

      // Tiny boxes < 0.005 are dropped
      expect(clampNormalizedBox({ x: 0.2, y: 0.2, width: 0.004, height: 0.1 })).toBeNull()
      expect(clampNormalizedBox({ x: 0.2, y: 0.2, width: 0.1, height: 0.002 })).toBeNull()

      // Out-of-bounds / NaN / Infinity / zero / negative sizes dropped
      expect(clampNormalizedBox({ x: 1.2, y: 0.2, width: 0.2, height: 0.2 })).toBeNull()
      expect(clampNormalizedBox({ x: Number.NaN, y: 0.1, width: 0.2, height: 0.2 })).toBeNull()
      expect(clampNormalizedBox({ x: 0.1, y: 0.1, width: Number.POSITIVE_INFINITY, height: 0.2 })).toBeNull()
      expect(clampNormalizedBox({ x: 0.1, y: 0.1, width: -0.1, height: 0.2 })).toBeNull()
      expect(clampNormalizedBox(null)).toBeNull()
    })

    it("rejects overflowing NormalizedBBox and validates DisbursementAiCheckResponse", () => {
      expect(NormalizedBBoxSchema.safeParse({ x: 0.8, y: 0.1, width: 0.3, height: 0.2 }).success).toBe(false)
      expect(NormalizedBBoxSchema.safeParse({ x: 0.1, y: 0.1, width: 0, height: 0.2 }).success).toBe(false)

      const risk = DetectedPiiRiskItemSchema.parse({
        id: "pii-1",
        kind: "cccd_cmnd",
        severity: "high",
        labelVi: "Phát hiện số CCCD trên biên nhận",
        adviceVi: "Nên che kín vùng số CCCD trước khi đăng công khai.",
        approxBox: { x: 0.1, y: 0.2, width: 0.3, height: 0.05 },
      })
      expect(risk.kind).toBe("cccd_cmnd")

      const recon = reconcileReceiptWithTransaction({
        txAmountVnd: 5_000_000,
        txBookedAt: "2026-12-10T04:00:00.000Z",
        receiptAmountVnd: 5_000_000,
        receiptDateIso: "2026-12-10",
      })
      const response = DisbursementAiCheckResponseSchema.safeParse({
        ok: true,
        ...recon,
        piiRisks: [risk],
        suggestedCategory: "goods",
        suggestedEvidenceKind: "invoice",
        suggestedMilestoneId: "11111111-1111-4111-8111-111111111111",
        suggestedPurposeVi: "Mua 100 phần quà nhu yếu phẩm đợt 1",
        suggestedRecipientVi: "Cửa hàng lương thực địa phương",
        summaryVi: "Hóa đơn rõ nét, khớp số tiền giao dịch.",
        confidence: "high",
        disclaimerVi: "Lưu ý tham khảo.",
        checkedAt: "2026-12-10T05:00:00.000Z",
      })
      expect(response.success).toBe(true)

      // Refund is strictly disallowed in suggestedCategory
      const withRefund = DisbursementAiCheckResponseSchema.safeParse({
        ok: true,
        ...recon,
        piiRisks: [],
        suggestedCategory: "refund",
        suggestedEvidenceKind: "receipt",
        suggestedMilestoneId: null,
        suggestedPurposeVi: null,
        suggestedRecipientVi: null,
        summaryVi: "Tóm tắt.",
        confidence: "medium",
        disclaimerVi: "Lưu ý tham khảo.",
        checkedAt: "2026-12-10T05:00:00.000Z",
      })
      expect(withRefund.success).toBe(false)
    })
  })
})
