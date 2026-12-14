import { readFileSync } from "node:fs"
import { dirname, resolve } from "node:path"
import { fileURLToPath } from "node:url"

import { describe, expect, it } from "vitest"

import {
  buildClosingImpactLedgerSnapshot,
  buildDeterministicClosingImpactCoachFallback,
  CLOSING_IMPACT_AI_DISCLAIMER_VI,
  ClosingImpactAiResponseSchema,
  ClosingImpactCoachSuggestionsSchema,
  ClosingImpactLocalResultSchema,
  ClosingImpactReconciliationSummarySchema,
  computeClosingImpactReconciliation,
  evaluateClosingImpactLocal,
  formatShareableThankYouSummary,
  redactClosingImpactPii,
  scanClosingImpactPii,
  serializeClosingImpactReconciliation,
  type ClosingImpactLedgerSnapshot,
} from "./closing-impact-assistant"
import { formatVndBigInt } from "./decree-93-report"

const CURRENT_DIR = dirname(fileURLToPath(import.meta.url))
const ENGINE_SOURCE = readFileSync(resolve(CURRENT_DIR, "closing-impact-assistant.ts"), "utf8")

function makeCleanSnapshot(overrides: Partial<ClosingImpactLedgerSnapshot> = {}): ClosingImpactLedgerSnapshot {
  return {
    asset: "VND",
    paidVnd: "150000000",
    otherInVnd: "0",
    disbursedVnd: "145000000",
    unexplainedOutVnd: "0",
    unexplainedOutCount: 0,
    refundedVnd: "5000000",
    ...overrides,
  }
}

const STRONG_SUMMARY = [
  "## 1. Tổng hợp tài chính công khai",
  "- Tổng tiếp nhận: 150.000.000 đ; đã giải ngân 145.000.000 đ và hoàn trả 5.000.000 đ, khớp sao kê công khai.",
  "",
  "## 2. Kết quả thực hiện các mốc & minh chứng",
  "- Đã hoàn thành Mốc 1: Trao 120 suất học bổng tại xã Mường Nhé kèm đầy đủ hóa đơn, biên bản bàn giao và chứng từ giải ngân trên trang /bao-cao.",
  "",
  "## 3. Lời tri ân",
  "- Xin chân thành cảm ơn quý nhà hảo tâm và cộng đồng đã tin tưởng, đồng hành cùng chiến dịch suốt thời gian qua.",
].join("\n")

const STRONG_HIGHLIGHTS = [
  { label: "Học sinh nhận học bổng", value: "120 em" },
  { label: "Phòng học được sửa chữa", value: "3 phòng" },
  { label: "Tỷ lệ giải trình chứng từ", value: "100%" },
]

describe("closing-impact-assistant client-boundary safety", () => {
  it("contains zero server-only, src/server, supabase, ai, or node:* runtime imports", () => {
    expect(ENGINE_SOURCE).not.toMatch(/["']server-only["']/)
    expect(ENGINE_SOURCE).not.toMatch(/from\s+["']@\/server\//)
    expect(ENGINE_SOURCE).not.toMatch(/from\s+["']@\/lib\/supabase["']/)
    expect(ENGINE_SOURCE).not.toMatch(/from\s+["']ai["']/)
    expect(ENGINE_SOURCE).not.toMatch(/from\s+["']node:/)
  })
})

describe("BigInt closing impact ledger reconciliation", () => {
  it("computes exact BigInt arithmetic well above Number.MAX_SAFE_INTEGER with zero float drift", () => {
    const snapshot = buildClosingImpactLedgerSnapshot({
      asset: "VND",
      paid_amount: "900719925474099300",
      other_in_amount: "100",
      disbursed_amount: "900719925474099199",
      unexplained_out_amount: "0",
      unexplained_out_count: 0,
      refunded_amount: "100",
    })

    const rec = computeClosingImpactReconciliation(snapshot)
    expect(rec.paidVnd).toBe(900719925474099300n)
    expect(rec.otherInVnd).toBe(100n)
    expect(rec.donationsInVnd).toBe(900719925474099200n)
    expect(rec.disbursedVnd).toBe(900719925474099199n)
    expect(rec.refundedVnd).toBe(100n)
    expect(rec.remainingVnd).toBe(1n)
    expect(rec.disbursedVnd + rec.refundedVnd + rec.remainingVnd).toBe(rec.paidVnd)
    expect(rec.isReconciled).toBe(true)
    expect(rec.hasUnexplainedOut).toBe(false)
    expect(rec.disbursementsExplainedPercent).toBe(100)
    expect(rec.formatted.remaining).toBe(formatVndBigInt(1n))

    const serialized = serializeClosingImpactReconciliation(rec)
    expect(ClosingImpactReconciliationSummarySchema.safeParse(serialized).success).toBe(true)
    expect(serialized.paidVnd).toBe("900719925474099300")
    expect(serialized.remainingVnd).toBe("1")
  })

  it("strictly caps disbursementsExplainedPercent at 99 whenever unexplainedOutCount > 0 or unexplainedOutVnd > 0n", () => {
    // Tiny unexplained amount (1 VND out of 10B) even with count=0 -> MUST cap at 99
    const tinyAmountRec = computeClosingImpactReconciliation(
      makeCleanSnapshot({
        paidVnd: "10000000000",
        disbursedVnd: "10000000000",
        refundedVnd: "0",
        unexplainedOutVnd: "1",
        unexplainedOutCount: 0,
      })
    )
    expect(tinyAmountRec.hasUnexplainedOut).toBe(true)
    expect(tinyAmountRec.disbursementsExplainedPercent).toBe(99)

    // Count > 0 even with unexplainedOutVnd = "0" -> MUST cap at 99
    const countOnlyRec = computeClosingImpactReconciliation(
      makeCleanSnapshot({
        paidVnd: "50000000",
        disbursedVnd: "50000000",
        refundedVnd: "0",
        unexplainedOutVnd: "0",
        unexplainedOutCount: 1,
      })
    )
    expect(countOnlyRec.hasUnexplainedOut).toBe(true)
    expect(countOnlyRec.disbursementsExplainedPercent).toBe(99)
  })

  it("guards non-VND assets explicitly and never formats them with đ", () => {
    const usdRec = computeClosingImpactReconciliation(
      makeCleanSnapshot({
        asset: "usd",
        paidVnd: "25000",
        disbursedVnd: "20000",
        refundedVnd: "0",
      })
    )
    expect(usdRec.asset).toBe("USD")
    expect(usdRec.isNonVndCampaign).toBe(true)
    expect(usdRec.formatted.paid).toBe("25.000 USD")
    expect(usdRec.formatted.disbursed).toBe("20.000 USD")
    expect(usdRec.formatted.paid).not.toContain("đ")
    expect(usdRec.formatted.paid).not.toContain("₫")
  })

  it("marks anomalous or malformed snapshots as isReconciled: false", () => {
    const overDisbursed = computeClosingImpactReconciliation(
      makeCleanSnapshot({
        paidVnd: "1000000",
        disbursedVnd: "2000000",
        refundedVnd: "0",
      })
    )
    expect(overDisbursed.isReconciled).toBe(false)

    const malformed = computeClosingImpactReconciliation(
      makeCleanSnapshot({
        paidVnd: "12.5" as unknown as string,
      })
    )
    expect(malformed.isReconciled).toBe(false)
  })
})

describe("Decree 13/2023 PII detector & VND/date/URL/@give.vn-safe auto-masker", () => {
  it("never false-positives on VND amounts, dates, times, URLs, or @give.vn across summary and highlights", () => {
    const summary = [
      "Tổng giải ngân 150.000.000 đ và 500,000 VND vận chuyển ngày 13/12/2026 lúc 14:30.",
      "Sao kê Vietcombank 13.12.2026 tại https://give.vn/chien-dich/xay-truong-0912345678/bao-cao.",
      "Quy mô chương trình 1.000.000.000.000 (chưa VAT). Liên hệ hỗ trợ hi@give.vn.",
    ].join("\n")
    const highlights = [
      { label: "Tổng giải ngân ngày 13/12/2026", value: "150.000.000 đ" },
      { label: "Liên hệ chính thức", value: "support@give.vn" },
      { label: "Báo cáo công khai", value: "https://give.vn/chien-dich/0912345678/bao-cao" },
    ]

    const scan = scanClosingImpactPii({ summary, highlights })
    expect(scan.findings).toEqual([])
    expect(scan.totalMatches).toBe(0)
    expect(scan.hasHighSeverityPii).toBe(false)

    const redacted = redactClosingImpactPii({ summary, highlights })
    expect(redacted.changed).toBe(false)
    expect(redacted.redactedCount).toBe(0)
    expect(redacted.summary).toBe(summary)
    expect(redacted.highlights).toEqual(highlights)
  })

  it("detects and masks PII in summary AND every highlight label/value with exact field targeting and zero raw PII in maskedSamples", () => {
    const rawPhone = "0912 345 678"
    const rawCccd = "079094012345"
    const rawBank = "19036512345678"
    const rawEmail = "nguoidung@gmail.com"
    const rawPatientId = "BN-2026-0091"

    const draft = {
      summary: `Liên hệ ${rawPhone}, CCCD ${rawCccd}, STK Vietcombank: ${rawBank}, email ${rawEmail}, chuyển thẳng vào MoMo cá nhân.`,
      highlights: [
        { label: `Hồ sơ mã bệnh nhân: ${rawPatientId}`, value: "120 em" },
        { label: "Đầu mối liên hệ", value: `+84 987 654 321 (${rawEmail})` },
      ],
    }

    const scan = scanClosingImpactPii(draft)
    expect(scan.hasHighSeverityPii).toBe(true)
    expect(scan.hasOffPlatformSolicitation).toBe(true)
    expect(scan.findings.some((f) => f.field === "summary" && f.kind === "vn_phone")).toBe(true)
    expect(scan.findings.some((f) => f.field === "summary" && f.kind === "cccd_cmnd")).toBe(true)
    expect(scan.findings.some((f) => f.field === "summary" && f.kind === "bank_account")).toBe(true)
    expect(scan.findings.some((f) => f.field === "summary" && f.kind === "off_platform_solicitation")).toBe(true)
    expect(
      scan.findings.some(
        (f) => f.field === "highlight_label" && f.highlightIndex === 0 && f.kind === "beneficiary_sensitive_id"
      )
    ).toBe(true)
    expect(
      scan.findings.some((f) => f.field === "highlight_value" && f.highlightIndex === 1 && f.kind === "vn_phone")
    ).toBe(true)
    expect(
      scan.findings.some((f) => f.field === "highlight_value" && f.highlightIndex === 1 && f.kind === "email")
    ).toBe(true)

    // maskedSamples must NEVER leak raw PII
    const allSamples = scan.findings.flatMap((f) => f.maskedSamples).join(" ")
    expect(allSamples).not.toContain("0912")
    expect(allSamples).not.toContain(rawCccd)
    expect(allSamples).not.toContain("190365")
    expect(allSamples).not.toContain(rawEmail)
    expect(allSamples).not.toContain(rawPatientId)
    expect(allSamples).not.toContain("987")

    const redacted = redactClosingImpactPii(draft)
    expect(redacted.changed).toBe(true)
    expect(redacted.redactedCount).toBeGreaterThanOrEqual(7)
    expect(redacted.summary).toContain("****5678")
    expect(redacted.summary).toContain("[đã che CCCD/CMND]")
    expect(redacted.summary).toContain("[đã che email]")
    expect(redacted.summary).toContain("MoMo") // warning-only, prose intact
    expect(redacted.summary).not.toContain("0912")
    expect(redacted.summary).not.toContain(rawCccd)
    expect(redacted.summary).not.toContain(rawBank)
    expect(redacted.highlights[0].label).toContain("[đã che mã định danh]")
    expect(redacted.highlights[0].label).not.toContain(rawPatientId)
    expect(redacted.highlights[1].value).toContain("****4321")
    expect(redacted.highlights[1].value).toContain("[đã che email]")
    expect(redacted.highlights[1].value).not.toContain("987")
  })
})

describe("0–100 5-check closing transparency readiness scorer", () => {
  it("scores 100/100 (ready) for a clean, reconciled owner report with highlights, milestones, proof, and gratitude", () => {
    const result = evaluateClosingImpactLocal({
      summary: STRONG_SUMMARY,
      highlights: STRONG_HIGHLIGHTS,
      campaignType: "give",
      scope: "owner",
      ledgerSnapshot: makeCleanSnapshot(),
      milestones: [{ title: "Mốc 1: Trao 120 suất học bổng", targetAmountVnd: 145_000_000 }],
    })

    expect(ClosingImpactLocalResultSchema.safeParse(result).success).toBe(true)
    expect(result.score).toBe(100)
    expect(result.tier).toBe("ready")
    expect(result.checks.every((c) => c.status === "pass")).toBe(true)
    expect(result.reconciliation?.disbursementsExplainedPercent).toBe(100)
  })

  it("scores incomplete (< 50) for an empty or minimal draft", () => {
    const result = evaluateClosingImpactLocal({
      summary: "Đã xong.",
      highlights: [],
      campaignType: "give",
      scope: "owner",
      ledgerSnapshot: makeCleanSnapshot({ unexplainedOutCount: 2, unexplainedOutVnd: "10000000" }),
    })

    expect(result.score).toBeLessThan(50)
    expect(result.tier).toBe("incomplete")
  })

  it("caps score at <= 79 when owner has unexplained outgoing disbursements OR high-severity PII", () => {
    const unexplainedRes = evaluateClosingImpactLocal({
      summary: STRONG_SUMMARY,
      highlights: STRONG_HIGHLIGHTS,
      campaignType: "give",
      scope: "owner",
      ledgerSnapshot: makeCleanSnapshot({ unexplainedOutCount: 1, unexplainedOutVnd: "1" }),
    })
    expect(unexplainedRes.score).toBeLessThanOrEqual(79)
    expect(unexplainedRes.tier).toBe("needs_polish")
    expect(unexplainedRes.reconciliation?.disbursementsExplainedPercent).toBe(99)

    const piiInHighlightRes = evaluateClosingImpactLocal({
      summary: STRONG_SUMMARY,
      highlights: [...STRONG_HIGHLIGHTS, { label: "Liên hệ", value: "0912345678" }],
      campaignType: "give",
      scope: "owner",
      ledgerSnapshot: makeCleanSnapshot(),
    })
    expect(piiInHighlightRes.score).toBeLessThanOrEqual(79)
    expect(piiInHighlightRes.tier).toBe("needs_polish")
    const privacyCheck = piiInHighlightRes.checks.find((c) => c.id === "privacy_decree13_cleanliness")
    expect(privacyCheck?.status).toBe("missing")
    expect(privacyCheck?.points).toBe(0)
  })

  it("handles scope=content_only honestly without falsely asserting ledger reconciliation", () => {
    const editorRes = evaluateClosingImpactLocal({
      summary: STRONG_SUMMARY,
      highlights: STRONG_HIGHLIGHTS,
      campaignType: "give",
      scope: "content_only",
      ledgerSnapshot: makeCleanSnapshot(), // Even if passed accidentally, content_only MUST ignore ledger
    })

    expect(editorRes.scope).toBe("content_only")
    expect(editorRes.reconciliation).toBeNull()
    const finCheck = editorRes.checks.find((c) => c.id === "financial_reconciliation")
    expect(finCheck?.status).toBe("warn")
    expect(finCheck?.detailVi).toContain("chủ chiến dịch")
    expect(finCheck?.detailVi).not.toContain("100%")
  })

  it("warns explicitly on non-VND owner campaigns", () => {
    const usdRes = evaluateClosingImpactLocal({
      summary: STRONG_SUMMARY,
      highlights: STRONG_HIGHLIGHTS,
      campaignType: "give",
      scope: "owner",
      ledgerSnapshot: makeCleanSnapshot({ asset: "USD" }),
    })
    const finCheck = usdRes.checks.find((c) => c.id === "financial_reconciliation")
    expect(finCheck?.status).toBe("warn")
    expect(finCheck?.detailVi).toContain("USD")
  })
})

describe("formatShareableThankYouSummary & deterministic fallback coach", () => {
  it("formats PII-safe social thank-you summary with verified BigInt figures for owner and omits money for content_only", () => {
    const ownerShare = formatShareableThankYouSummary({
      campaignTitle: "Xây trường bản Mây gọi 0912345678",
      campaignSlug: "xay-truong-ban-may",
      campaignType: "give",
      origin: "https://give.vn/ignored?x=1",
      highlights: [
        { label: "Học sinh thụ hưởng", value: "120 em" },
        { label: "Liên hệ", value: "test@gmail.com" },
      ],
      milestones: [{ title: "Mốc 1: Bàn giao 3 phòng học" }],
      ledgerSnapshot: makeCleanSnapshot(),
    })

    expect(ownerShare).toContain(formatVndBigInt(150_000_000n))
    expect(ownerShare).toContain(formatVndBigInt(145_000_000n))
    expect(ownerShare).toContain(formatVndBigInt(5_000_000n))
    expect(ownerShare).toContain("100%")
    expect(ownerShare).toContain("https://give.vn/chien-dich/xay-truong-ban-may")
    expect(ownerShare).toContain("https://give.vn/chien-dich/xay-truong-ban-may/bao-cao")
    expect(ownerShare).not.toContain("0912345678")
    expect(ownerShare).not.toContain("test@gmail.com")

    const editorShare = formatShareableThankYouSummary({
      campaignTitle: "Xây trường bản Mây",
      campaignSlug: "xay-truong-ban-may",
      campaignType: "give",
      origin: "javascript:alert(1)",
      highlights: [{ label: "Học sinh thụ hưởng", value: "120 em" }],
      milestones: [{ title: "Mốc 1: Bàn giao 3 phòng học" }],
      ledgerSnapshot: null,
    })

    expect(editorShare).not.toContain("Tổng tiếp nhận:")
    expect(editorShare).toContain("120 em")
    expect(editorShare).toContain("https://give.vn/chien-dich/xay-truong-ban-may")
    expect(editorShare).toContain("https://give.vn/chien-dich/xay-truong-ban-may/bao-cao")
  })

  it("builds deterministic fallback strictly grounded in verified BigInt figures for owner and never invents VND for content_only", () => {
    const ownerCoach = buildDeterministicClosingImpactCoachFallback({
      summary: "Cảm ơn mọi người, gọi 0912345678 nhé.",
      highlights: [],
      campaignType: "give",
      scope: "owner",
      ledgerSnapshot: makeCleanSnapshot(),
      milestones: [{ title: "Mốc 1: Trao quà", targetAmountVnd: 145_000_000 }],
      campaignTitle: "Hỗ trợ học bổng",
      campaignSlug: "ho-tro-hoc-bong",
    })

    expect(ClosingImpactCoachSuggestionsSchema.safeParse(ownerCoach).success).toBe(true)
    expect(ownerCoach.provider).toBe("deterministic")
    expect(ownerCoach.suggestedOutlineVi).toContain(formatVndBigInt(150_000_000n))
    expect(ownerCoach.suggestedOutlineVi).toContain(formatVndBigInt(145_000_000n))
    expect(ownerCoach.suggestedOutlineVi).not.toContain("0912345678")
    expect(ownerCoach.suggestedHighlights.some((h) => h.value === formatVndBigInt(150_000_000n))).toBe(true)

    const editorCoach = buildDeterministicClosingImpactCoachFallback({
      summary: "Báo cáo ngắn.",
      highlights: [],
      campaignType: "give",
      scope: "content_only",
      milestones: [{ title: "Mốc 1: Trao quà" }],
      campaignTitle: "Hỗ trợ học bổng",
      campaignSlug: "ho-tro-hoc-bong",
    })

    expect(ClosingImpactCoachSuggestionsSchema.safeParse(editorCoach).success).toBe(true)
    expect(editorCoach.suggestedOutlineVi).not.toContain("150.000.000")
    expect(editorCoach.suggestedOutlineVi).toContain("Chủ chiến dịch bổ sung")
    expect(
      editorCoach.suggestedHighlights.every(
        (h) => !h.value.includes("đ") && !h.value.includes("₫") && !h.value.includes("VNĐ")
      )
    ).toBe(true)

    const local = evaluateClosingImpactLocal({
      summary: STRONG_SUMMARY,
      highlights: STRONG_HIGHLIGHTS,
      campaignType: "give",
      scope: "owner",
      ledgerSnapshot: makeCleanSnapshot(),
    })
    const sampleResponse = {
      ok: true as const,
      scope: "owner" as const,
      local,
      coach: ownerCoach,
      disclaimerVi: CLOSING_IMPACT_AI_DISCLAIMER_VI,
      checkedAt: "2026-12-14T04:00:00.000Z",
    }
    expect(ClosingImpactAiResponseSchema.safeParse(sampleResponse).success).toBe(true)
  })
})
