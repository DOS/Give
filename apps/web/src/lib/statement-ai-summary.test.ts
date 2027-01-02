import { describe, expect, it } from "vitest"

import {
  buildDeterministicStatementAiSummary,
  buildLocalCheckerAiSummaryInput,
  buildPublicCampaignAiSummaryInput,
  findForbiddenStatementSummaryKey,
  LocalCheckerAiSummaryInputSchema,
  PublicCampaignAiSummaryRequestSchema,
  sanitizeStatementAiSummaryInput,
  sanitizeStatementSummaryLabel,
  StatementAiSummaryApiRequestSchema,
} from "./statement-ai-summary"
import { analyzeSampleBank } from "./statement-checker"

describe("statement-ai-summary (zero-PII model & deterministic formatter)", () => {
  it("rejects payloads containing forbidden PII or row-level keys", () => {
    const foundRowKey = findForbiddenStatementSummaryKey({
      mode: "local_checker",
      bankName: "VCB",
      rows: [["01/11/2026", "100000"]],
    })
    expect(foundRowKey).toBe("rows")

    const foundDonorKey = findForbiddenStatementSummaryKey({
      mode: "local_checker",
      nested: { donorName: "Nguyen Van A" },
    })
    expect(foundDonorKey).toBe("donorName")

    const foundSafeKey = findForbiddenStatementSummaryKey({
      mode: "public_campaign",
      slug: "xay-truong-vung-cao",
    })
    expect(foundSafeKey).toBeNull()

    const strictParse = LocalCheckerAiSummaryInputSchema.safeParse({
      mode: "local_checker",
      bankName: "Vietcombank",
      totalRows: 5,
      totalInboundVnd: 10_000_000,
      matchedGvCount: 4,
      matchedGvVnd: 8_500_000,
      unmatchedInboundCount: 0,
      unmatchedInboundVnd: 0,
      outboundCount: 1,
      totalOutboundVnd: 2_000_000,
      balanceStatus: "continuous",
      discrepancyCount: 0,
      piiRedactedItemsCount: 2,
      piiRedactedRowsCount: 1,
      fileName: "sao-ke-0912345678.csv",
    })
    expect(strictParse.success).toBe(false)
  })

  it("validates public_campaign API request strictly by slug and rejects spoofed totals", () => {
    const validReq = PublicCampaignAiSummaryRequestSchema.safeParse({
      mode: "public_campaign",
      slug: "xay-truong-ban-xa-2026",
    })
    expect(validReq.success).toBe(true)

    const invalidReq = PublicCampaignAiSummaryRequestSchema.safeParse({
      mode: "public_campaign",
      slug: "INVALID_SLUG!",
    })
    expect(invalidReq.success).toBe(false)

    // Attempt to spoof paidAmountVnd on the client request must be rejected by .strict()
    const spoofedReq = StatementAiSummaryApiRequestSchema.safeParse({
      mode: "public_campaign",
      slug: "xay-truong-ban-xa-2026",
      paidAmountVnd: 999_999_999,
    })
    expect(spoofedReq.success).toBe(false)
  })

  it("sanitizes labels by masking phone numbers, CCCD, accounts, emails, and stripping XML/control chars", () => {
    const raw = "<script>Vietcombank</script> LH 0912345678 CCCD 079123456789 STK 19034567890123 test@give.vn"
    const clean = sanitizeStatementSummaryLabel(raw, 120)
    expect(clean).not.toContain("<script>")
    expect(clean).not.toContain("0912345678")
    expect(clean).not.toContain("079123456789")
    expect(clean).not.toContain("19034567890123")
    expect(clean).not.toContain("test@give.vn")
    expect(clean).toContain("09****678")
  })

  it("builds zero-PII LocalCheckerAiSummaryInput without leaking rows or descriptions", () => {
    const sample = analyzeSampleBank("vcb")
    const input = buildLocalCheckerAiSummaryInput({
      layout: {
        ...sample.layout,
        bankName: "Vietcombank 0912345678",
      },
      summary: sample.summary,
    })
    const serialized = JSON.stringify(input)
    expect(input.bankName).toBe("Vietcombank 09****678")
    expect(input.totalRows).toBe(sample.summary.totalRows)
    expect(serialized).not.toContain("0912345678")
    expect(serialized).not.toContain("rows")
    expect(serialized).not.toContain("rawDescription")
    expect(serialized).not.toContain("maskedDescription")
  })

  it("formats deterministic Vietnamese summary for public_campaign with breakdown and watchouts", () => {
    const campaignInput = buildPublicCampaignAiSummaryInput({
      campaign: {
        slug: "bep-an-vung-cao",
        title: "Bếp ăn vùng cao 2026 0912345678",
        type: "give",
        goal_amount: 100_000_000,
      },
      totals: {
        campaign_id: "camp-1",
        type: "give",
        asset: "VND",
        goal_amount: 100_000_000,
        paid_amount: 85_000_000,
        pledged_amount: 5_000_000,
        disbursable_amount: 85_000_000,
        disbursed_amount: 40_000_000,
        refunded_amount: 0,
        unexplained_out_amount: 2_000_000,
        unexplained_out_count: 1,
        supporters_count: 128,
        other_in_amount: 500_000,
        refund_owed_amount: 0,
        backers_count: 0,
        payments_stopped_at: null,
        payments_stopped_note: null,
        own_transfer_amount: 0,
      },
      breakdown: {
        totalDisbursedVnd: 40_000_000,
        explainedVnd: 38_000_000,
        unexplainedVnd: 2_000_000,
        unexplainedCount: 1,
        returnedBankFeeVnd: 11_000,
        returnedBankFeeCount: 1,
        totalTransactionCount: 5,
        categories: [
          {
            key: "goods",
            category: "goods",
            label: "Mua hàng hóa & vật tư",
            amountVnd: 38_000_000,
            transactionCount: 4,
            sharePercent: 95,
            tone: "primary",
          },
        ],
        milestones: [
          {
            milestoneId: "ms-1",
            sortOrder: 1,
            title: "Đợt 1: Mua lương thực học kỳ 1",
            targetAmountVnd: 40_000_000,
            amountVnd: 38_000_000,
            transactionCount: 4,
            sharePercent: 95,
            targetPercent: 95,
          },
        ],
        unassignedMilestoneVnd: 0,
        unassignedMilestoneCount: 0,
        unassignedMilestoneSharePercent: 0,
        excludedNonVndCount: 0,
        scannedRowCount: 5,
        isTruncated: false,
        maxRows: 5000,
      },
    })

    const validInput = sanitizeStatementAiSummaryInput(campaignInput)
    const summary = buildDeterministicStatementAiSummary(validInput)

    expect(summary.provider).toBe("deterministic")
    expect(summary.headlineVi).toContain("Bếp ăn vùng cao 2026 09****678")
    expect(summary.headlineVi).not.toContain("0912345678")
    expect(summary.headlineVi).toContain("85.000.000")
    expect(summary.headlineVi).toContain("40.000.000")
    expect(summary.headlineVi).toContain("2.000.000")
    // paid_amount (85M) - other_in_amount (500k) = 84.5M -> Math.floor(84.5M / 100M * 100) = 84%
    expect(summary.inflowOutflowDigestVi).toContain("84% mục tiêu")
    const hasCategory = summary.transparencyHighlightsVi.some((item) => item.includes("Mua hàng hóa & vật tư"))
    const hasMilestone = summary.transparencyHighlightsVi.some((item) => item.includes("Đợt 1: Mua lương thực"))
    expect(hasCategory).toBe(true)
    expect(hasMilestone).toBe(true)
    expect(summary.watchoutsVi.some((item) => item.includes("2.000.000"))).toBe(true)
    expect(summary.watchoutsVi.some((item) => item.includes("500.000"))).toBe(true)
    expect(summary.watchoutsVi.some((item) => item.includes("không phải tiền ủng hộ"))).toBe(true)
    expect(summary.decree93NoteVi).toContain("Nghị định 93/2021/NĐ-CP")
    expect(summary.decree93NoteVi).toContain("Nghị định 13/2023/NĐ-CP")
    expect(summary.shareableSummaryVi).toContain("https://give.vn/chien-dich/bep-an-vung-cao/sao-ke")
  })

  it("uses authoritative MoneyTotals when breakdown is truncated, floors goal percent at 99%, and uses backers_count for back campaigns", () => {
    const backCampaignInput = buildPublicCampaignAiSummaryInput({
      campaign: {
        slug: "du-an-sach-khoa-hoc",
        title: "Dự án sách khoa học",
        type: "back",
        goal_amount: 100_000_000,
      },
      totals: {
        campaign_id: "camp-back-1",
        type: "back",
        asset: "VND",
        goal_amount: 100_000_000,
        paid_amount: 120_000_000,
        pledged_amount: 99_600_000,
        disbursable_amount: 120_000_000,
        disbursed_amount: 90_000_000,
        refunded_amount: 0,
        unexplained_out_amount: 10_000_000,
        unexplained_out_count: 3,
        supporters_count: 0,
        other_in_amount: 0,
        refund_owed_amount: 0,
        backers_count: 245,
        payments_stopped_at: null,
        payments_stopped_note: null,
        own_transfer_amount: 15_000_000,
      },
      breakdown: {
        // Truncated 5,000-row breakdown has smaller partial numbers than authoritative MoneyTotals
        totalDisbursedVnd: 50_000_000,
        explainedVnd: 50_000_000,
        unexplainedVnd: 0,
        unexplainedCount: 0,
        returnedBankFeeVnd: 0,
        returnedBankFeeCount: 0,
        totalTransactionCount: 5000,
        categories: [],
        milestones: [],
        unassignedMilestoneVnd: 0,
        unassignedMilestoneCount: 0,
        unassignedMilestoneSharePercent: 0,
        excludedNonVndCount: 0,
        scannedRowCount: 5000,
        isTruncated: true,
        maxRows: 5000,
      },
    })

    expect(backCampaignInput.supportersCount).toBe(245)
    const summary = buildDeterministicStatementAiSummary(backCampaignInput)

    // Authoritative MoneyTotals (90M disbursed, 10M unexplained across 3 rows, 80M explained) must win over truncated breakdown
    expect(summary.headlineVi).toContain("90.000.000")
    expect(summary.headlineVi).toContain("10.000.000")
    expect(summary.inflowOutflowDigestVi).toContain("245 người ủng hộ")
    // 99.6M / 100M floors to 99%, never rounds up to 100%
    expect(summary.inflowOutflowDigestVi).toContain("99% mục tiêu")
    const highlightsText = summary.transparencyHighlightsVi.join(" ").replace(/\s+/g, " ")
    const watchoutsText = summary.watchoutsVi.join(" ")
    expect(highlightsText).toContain("80.000.000 ₫ / 90.000.000 ₫")
    expect(watchoutsText).toContain("5.000 khoản tiền ra gần nhất")
    expect(watchoutsText).toContain("chuyển từ tài khoản cũ sang tài khoản mới")
  })

  it("formats deterministic Vietnamese summary for local_checker across continuous and discrepancy states", () => {
    const continuousSummary = buildDeterministicStatementAiSummary({
      mode: "local_checker",
      bankName: "MB Bank",
      totalRows: 12,
      totalInboundVnd: 50_000_000,
      matchedGvCount: 9,
      matchedGvVnd: 45_000_000,
      unmatchedInboundCount: 1,
      unmatchedInboundVnd: 5_000_000,
      outboundCount: 2,
      totalOutboundVnd: 15_000_000,
      balanceStatus: "continuous",
      discrepancyCount: 0,
      piiRedactedItemsCount: 4,
      piiRedactedRowsCount: 3,
    })

    expect(continuousSummary.provider).toBe("deterministic")
    expect(continuousSummary.headlineVi).toContain("MB Bank")
    expect(continuousSummary.headlineVi).toContain("khớp số dư liên tục 100%")
    const hasRedacted = continuousSummary.transparencyHighlightsVi.some((item) => item.includes("che 4 thông tin"))
    expect(hasRedacted).toBe(true)
    expect(continuousSummary.watchoutsVi).toHaveLength(2)

    const discrepancySummary = buildDeterministicStatementAiSummary({
      mode: "local_checker",
      bankName: "Techcombank",
      totalRows: 8,
      totalInboundVnd: 20_000_000,
      matchedGvCount: 6,
      matchedGvVnd: 20_000_000,
      unmatchedInboundCount: 0,
      unmatchedInboundVnd: 0,
      outboundCount: 2,
      totalOutboundVnd: 5_000_000,
      balanceStatus: "discrepancy",
      discrepancyCount: 2,
      piiRedactedItemsCount: 0,
      piiRedactedRowsCount: 0,
    })

    expect(discrepancySummary.headlineVi).toContain("2 điểm lệch số dư lũy kế")
    expect(discrepancySummary.watchoutsVi[0]).toContain("2 dòng lệch số dư lũy kế")
    expect(discrepancySummary.shareableSummaryVi).toContain("https://give.vn/kiem-tra-sao-ke")

    const genericSummary = buildDeterministicStatementAiSummary({
      mode: "local_checker",
      bankName: "Chưa xác định ngân hàng",
      totalRows: 2,
      totalInboundVnd: 100_000,
      matchedGvCount: 0,
      matchedGvVnd: 0,
      unmatchedInboundCount: 1,
      unmatchedInboundVnd: 100_000,
      outboundCount: 1,
      totalOutboundVnd: 20_000,
      balanceStatus: "no_balance_column",
      discrepancyCount: 0,
      piiRedactedItemsCount: 0,
      piiRedactedRowsCount: 0,
    })
    expect(genericSummary.headlineVi).toMatch(/^Sao kê \(2 giao dịch\)/)
    expect(genericSummary.headlineVi).not.toMatch(/sacombank|Chưa xác định ngân hàng/i)
    expect(genericSummary.transparencyHighlightsVi[0]).not.toContain("ngân hàng Chưa xác định ngân hàng")
    expect(genericSummary.shareableSummaryVi).toContain("[Give.vn · Tóm tắt kiểm tra sao kê]")
  })
})
