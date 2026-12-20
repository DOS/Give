import { describe, expect, it } from "vitest"

import { DISBURSEMENT_AI_DISCLAIMER_VI, DisbursementAiCheckResponseSchema } from "./disbursement-receipt"
import {
  DOSAFE_DOC_FORGERY_DISCLAIMER_VI,
  evaluateReceiptValidity,
  parseDosafeDocForgeryResponse,
  parseReceiptDateToVietnamYmd,
  ReceiptValidityReportSchema,
  referenceCodeMatches,
  scrubDosafeDocForgeryText,
  VerifyReceiptResponseSchema,
} from "./dosafe-doc-forgery"

const FIXED_NOW_MS = Date.parse("2026-12-20T04:00:00.000Z") // 2026-12-20 11:00 +07:00

describe("scrubDosafeDocForgeryText", () => {
  it("redacts CCCD, CMND, VN phone numbers, full bank accounts, emails, and XML tags", () => {
    const raw =
      "<script>alert(1)</script> CCCD: 079 090 012 345, SĐT +84 912 345 678 và 0987 654 321, STK 19034567890123, email user.test@example.com, CMND 123456789"
    const scrubbed = scrubDosafeDocForgeryText(raw)

    expect(scrubbed).not.toContain("<script>")
    expect(scrubbed).not.toContain("079 090 012 345")
    expect(scrubbed).not.toContain("079090012345")
    expect(scrubbed).not.toContain("912 345 678")
    expect(scrubbed).not.toContain("0987 654 321")
    expect(scrubbed).not.toContain("19034567890123")
    expect(scrubbed).not.toContain("user.test@example.com")
    expect(scrubbed).not.toContain("123456789")
    expect(scrubbed).toContain("[id-redacted]")
    expect(scrubbed).toContain("[email-redacted]")
    expect(scrubbed).toContain("****0123")
  })

  it("preserves genuine formatted VND currency amounts while masking unformatted account runs", () => {
    const raw = "Số tiền 15.000.000 VNĐ (500.000 ₫) chuyển tới 19034567890123 thành công."
    const scrubbed = scrubDosafeDocForgeryText(raw)

    expect(scrubbed).toContain("15.000.000 VNĐ")
    expect(scrubbed).toContain("500.000 ₫")
    expect(scrubbed).not.toContain("19034567890123")
    expect(scrubbed).toContain("****0123")
  })
})

describe("parseReceiptDateToVietnamYmd", () => {
  it("parses ISO dates, Vietnamese DD/MM/YYYY dates, and UTC rollover to +07:00", () => {
    expect(parseReceiptDateToVietnamYmd("2026-12-20")).toBe("2026-12-20")
    expect(parseReceiptDateToVietnamYmd("20/12/2026")).toBe("2026-12-20")
    expect(parseReceiptDateToVietnamYmd("20-12-2026 14:30:05")).toBe("2026-12-20")
    // 2026-12-19 18:30Z = 2026-12-20 01:30 +07:00
    expect(parseReceiptDateToVietnamYmd("2026-12-19T18:30:00Z")).toBe("2026-12-20")
    expect(parseReceiptDateToVietnamYmd("2026-02-30")).toBeNull()
    expect(parseReceiptDateToVietnamYmd("32/12/2026")).toBeNull()
    expect(parseReceiptDateToVietnamYmd("not-a-date")).toBeNull()
  })
})

describe("parseDosafeDocForgeryResponse", () => {
  it("validates a full REJECT payload, scrubs PII, and strips raw extracted_fields", () => {
    const parsed = parseDosafeDocForgeryResponse({
      verdict: "REJECT",
      final_score: 0.91234,
      layer_scores: {
        classical: 0.42,
        vlm_semantic: 0.95,
        rule_based: 0.8,
        ttd: 0.87,
      },
      extracted_fields: {
        id_number: "079090012345",
        full_name: "NGUYEN VAN A",
        phone: "0912345678",
        amount: "15.000.000 VNĐ",
        transaction_date: "19/12/2026 09:15:00",
        receiving_bank: "Vietcombank",
        receiving_account: "0011001234567",
        transfer_content: "Ung ho GV2026ABCD cam on",
      },
      field_checks: {
        amount_format_ok: true,
        font_consistency: false,
        non_boolean_ignored: "raw-text",
      },
      reasons: [
        "[VLM] verdict=FAKE (conf=0.95): Phát hiện chỉnh sửa vùng số tiền 15.000.000 VNĐ trên ảnh của 079090012345",
        "[TTD] 2 vùng nghi vấn sửa chữ số",
      ],
      tamper_regions: [
        { x: 100, y: 200, w: 120, h: 40, score: 0.94 },
        { x: 10, y: 20, width: 50, height: 30 },
        { x: -5, y: 0, w: 10, h: 10 }, // invalid negative coordinate dropped
      ],
      model: "dosafe-doc-forgery-v2",
      duration_ms: 1420.6,
    })

    expect(parsed).not.toBeNull()
    expect(parsed!.verdict).toBe("REJECT")
    expect(parsed!.finalScore).toBe(0.9123)
    expect(parsed!.layerScores).toEqual({
      classical: 0.42,
      vlmSemantic: 0.95,
      ruleBased: 0.8,
      ttd: 0.87,
    })
    expect(parsed!.extractedHints).toEqual({
      amountVnd: "15000000",
      dateVn: "2026-12-19",
      bankHint: "Vietcombank",
      accountLast4: "4567",
      referenceCodes: ["GV2026ABCD"],
    })
    expect(parsed!.fieldChecks).toEqual({
      amount_format_ok: true,
      font_consistency: false,
    })
    expect(parsed!.tamperRegions).toHaveLength(2)
    expect(parsed!.tamperRegions[1]).toEqual({ x: 10, y: 20, w: 50, h: 30 })
    expect(parsed!.durationMs).toBe(1421)

    // Ensure raw PII never leaks anywhere in serialized result
    const serialized = JSON.stringify(parsed)
    expect(serialized).not.toContain("079090012345")
    expect(serialized).not.toContain("NGUYEN VAN A")
    expect(serialized).not.toContain("0912345678")
    expect(serialized).not.toContain("0011001234567")
    expect(parsed!.reasoningVi).toContain("15.000.000 VNĐ")
    expect(parsed!.reasoningVi).toContain("[id-redacted]")
  })

  it("prefers explicit reasoning_vi over VLM prefix line", () => {
    const parsed = parseDosafeDocForgeryResponse({
      verdict: "PASS",
      final_score: 0.08,
      reasoning_vi: "Biên lai nguyên vẹn, phông chữ đồng nhất.",
      reasons: ["[VLM] verdict=AUTHENTIC (conf=0.92): fallback text"],
    })
    expect(parsed?.reasoningVi).toBe("Biên lai nguyên vẹn, phông chữ đồng nhất.")
  })

  it("rejects malformed payloads and out-of-range scores", () => {
    expect(parseDosafeDocForgeryResponse(null)).toBeNull()
    expect(parseDosafeDocForgeryResponse({})).toBeNull()
    expect(parseDosafeDocForgeryResponse({ verdict: "UNKNOWN", final_score: 0.2 })).toBeNull()
    expect(parseDosafeDocForgeryResponse({ verdict: "PASS", final_score: 1.5 })).toBeNull()
    expect(parseDosafeDocForgeryResponse({ verdict: "PASS", final_score: -0.1 })).toBeNull()
    expect(parseDosafeDocForgeryResponse({ verdict: "PASS", final_score: Number.NaN })).toBeNull()
  })
})

describe("referenceCodeMatches", () => {
  it("matches exact normalized codes and separator-delimited tokens", () => {
    expect(referenceCodeMatches("GV2026ABCD", "GV2026ABCD")).toBe(true)
    expect(referenceCodeMatches("gv2026-abcd", "GV2026ABCD")).toBe(true)
    expect(referenceCodeMatches("GV123", "GV123")).toBe(true)
    expect(referenceCodeMatches("XM123456", "xm123456")).toBe(true)
    expect(referenceCodeMatches("GV2026-ABCD UNG HO", "GV2026ABCD")).toBe(true)
    expect(referenceCodeMatches("GV2026-ABCD UNG HO", "GV2026-ABCD")).toBe(true)
    expect(referenceCodeMatches("MBVCB.123456.GV2026ABCD.UNGHO", "GV2026ABCD")).toBe(true)
    expect(referenceCodeMatches("FT24123/GV2026-ABCD/UNG HO", "GV2026ABCD")).toBe(true)
    expect(referenceCodeMatches("UNG HO: GV2026ABCD, CAM ON", "GV2026ABCD")).toBe(true)
  })

  it("matches space-stripped Vietnamese bank memos after full Give GV/XM codes", () => {
    expect(referenceCodeMatches("GV2026ABCDUNGHO", "GV2026ABCD")).toBe(true)
    expect(referenceCodeMatches("CHUYENTIEN GV2026ABCDUNGHO", "GV2026ABCD")).toBe(true)
    expect(referenceCodeMatches("GV2026ABCDỦNGHỘ", "GV2026ABCD")).toBe(true)
    expect(referenceCodeMatches("GV2026ABCDDOT2", "GV2026ABCD")).toBe(true)
    expect(referenceCodeMatches("XM2026ABCDXACMINH", "XM2026ABCD")).toBe(true)
    expect(referenceCodeMatches("GV2026-ABCD-UNGHO", "GV2026ABCD")).toBe(true)
  })

  it("rejects adjacent-code collisions, numeric/single-char ID extensions, and shorter extracted prefixes", () => {
    expect(referenceCodeMatches("GV1234", "GV123")).toBe(false)
    expect(referenceCodeMatches("GV20261", "GV2026")).toBe(false)
    expect(referenceCodeMatches("GV2026ABCD2", "GV2026ABCD")).toBe(false)
    expect(referenceCodeMatches("GV2026AB9", "GV2026AB")).toBe(false)
    expect(referenceCodeMatches("GV2026ABCDA", "GV2026ABCD")).toBe(false)
    expect(referenceCodeMatches("GV2026ABCD2UNGHO", "GV2026ABCD")).toBe(false)
    expect(referenceCodeMatches("GV2026ABCD-2", "GV2026ABCD")).toBe(false)
    expect(referenceCodeMatches("GV123-4", "GV123")).toBe(false)
    expect(referenceCodeMatches("GV2026-ABCD", "GV2026")).toBe(false)
    expect(referenceCodeMatches("GV123UNGHO", "GV123")).toBe(false)
    expect(referenceCodeMatches("GV2026UNGHO", "GV2026")).toBe(false)
    expect(referenceCodeMatches("GV2026", "GV2026ABCD")).toBe(false)
    expect(referenceCodeMatches("GV2026", "GV2026TEST")).toBe(false)
    expect(referenceCodeMatches("", "GV2026ABCD")).toBe(false)
    expect(referenceCodeMatches("GV2026ABCD", "---")).toBe(false)
  })
})

describe("evaluateReceiptValidity", () => {
  const passDosafe = parseDosafeDocForgeryResponse({
    verdict: "PASS",
    final_score: 0.06,
    reasoning_vi: "Ảnh chứng từ nguyên vẹn, không thấy dấu hiệu chỉnh sửa.",
    extracted_fields: {
      amount: "5000000",
      date: "2026-12-20",
      receiving_bank: "Vietcombank",
      receiving_account: "0011001234567",
      transfer_content: "GV99887766 ung ho",
    },
  })!

  it("marks receipt as verified when PASS and all cross-checks match", () => {
    const report = evaluateReceiptValidity({
      serviceStatus: "ok",
      dosafe: passDosafe,
      expectedAmountVnd: "5000000",
      expectedDateIso: "2026-12-20T02:00:00Z",
      expectedBankBin: "970436",
      expectedAccountNumber: "0011001234567",
      expectedReferenceCode: "GV99887766",
      nowMs: FIXED_NOW_MS,
    })

    expect(ReceiptValidityReportSchema.safeParse(report).success).toBe(true)
    expect(report.overallStatus).toBe("verified")
    expect(report.tone).toBe("brand")
    expect(report.badgeLabelVi).toBe("Chứng từ hợp lệ — chưa phát hiện dấu hiệu chỉnh sửa")
    expect(report.checks.every((c) => c.status === "pass")).toBe(true)
    expect(report.disclaimerVi).toBe(DOSAFE_DOC_FORGERY_DISCLAIMER_VI)
    expect(JSON.stringify(report)).not.toContain("0011001234567")
    expect(JSON.stringify(report)).toContain("****4567")
  })

  it("flags minor amount diff as needs_review and large diff as warning", () => {
    const minor = evaluateReceiptValidity({
      serviceStatus: "ok",
      dosafe: passDosafe,
      expectedAmountVnd: "5010000", // 10,000 VND diff <= 50,000
      nowMs: FIXED_NOW_MS,
    })
    expect(minor.overallStatus).toBe("needs_review")
    expect(minor.tone).toBe("warning")
    expect(minor.checks.find((c) => c.key === "amount")?.status).toBe("warn")

    const large = evaluateReceiptValidity({
      serviceStatus: "ok",
      dosafe: passDosafe,
      expectedAmountVnd: "8000000",
      nowMs: FIXED_NOW_MS,
    })
    expect(large.overallStatus).toBe("warning")
    expect(large.tone).toBe("danger")
    expect(large.checks.find((c) => c.key === "amount")?.status).toBe("fail")

    // Fixed absolute tolerance only (<= 50,000 VND): a 10,000,000 VND mismatch on a 1B VND
    // disbursement (1%) MUST fail instead of slipping through as warn
    const billionDosafe = parseDosafeDocForgeryResponse({
      verdict: "PASS",
      final_score: 0.05,
      extracted_fields: { amount: "990000000" },
    })!
    const billionMismatch = evaluateReceiptValidity({
      serviceStatus: "ok",
      dosafe: billionDosafe,
      expectedAmountVnd: "1000000000",
      nowMs: FIXED_NOW_MS,
    })
    expect(billionMismatch.overallStatus).toBe("warning")
    expect(billionMismatch.tone).toBe("danger")
    expect(billionMismatch.checks.find((c) => c.key === "amount")?.status).toBe("fail")
  })

  it("downgrades PASS to needs_review when requested cross-checks cannot be extracted (fail-closed)", () => {
    const emptyExtractDosafe = parseDosafeDocForgeryResponse({
      verdict: "PASS",
      final_score: 0.05,
      extracted_fields: {},
    })!

    const report = evaluateReceiptValidity({
      serviceStatus: "ok",
      dosafe: emptyExtractDosafe,
      expectedAmountVnd: "5000000",
      expectedDateIso: "2026-12-20",
      expectedBankBin: "970436",
      expectedAccountNumber: "0011001234567",
      expectedReferenceCode: "GV99887766",
      nowMs: FIXED_NOW_MS,
    })

    expect(report.overallStatus).toBe("needs_review")
    expect(report.tone).toBe("warning")
    expect(report.badgeLabelVi).toBe("Cần kiểm tra kỹ")
    expect(report.checks.find((c) => c.key === "amount")?.status).toBe("unknown")
    expect(report.checks.find((c) => c.key === "date")?.status).toBe("unknown")
    expect(report.checks.find((c) => c.key === "bank_account")?.status).toBe("unknown")
    expect(report.checks.find((c) => c.key === "reference_code")?.status).toBe("unknown")
    expect(report.summaryVi).not.toContain("đều nhất quán")

    // When NO cross-checks were requested, PASS without extracted fields stays verified
    const authenticityOnly = evaluateReceiptValidity({
      serviceStatus: "ok",
      dosafe: emptyExtractDosafe,
      nowMs: FIXED_NOW_MS,
    })
    expect(authenticityOnly.overallStatus).toBe("verified")
    expect(authenticityOnly.tone).toBe("brand")
  })

  it("flags future receipt dates and out-of-window dates as fail", () => {
    const futureDosafe = parseDosafeDocForgeryResponse({
      verdict: "PASS",
      final_score: 0.05,
      extracted_fields: { date: "2026-12-25" },
    })!
    const futureReport = evaluateReceiptValidity({
      serviceStatus: "ok",
      dosafe: futureDosafe,
      nowMs: FIXED_NOW_MS,
    })
    expect(futureReport.overallStatus).toBe("warning")
    expect(futureReport.checks.find((c) => c.key === "date")?.status).toBe("fail")

    const oldWindowReport = evaluateReceiptValidity({
      serviceStatus: "ok",
      dosafe: passDosafe,
      expectedDateIso: "2026-12-01",
      nowMs: FIXED_NOW_MS,
    })
    expect(oldWindowReport.overallStatus).toBe("warning")
    expect(oldWindowReport.checks.find((c) => c.key === "date")?.status).toBe("fail")
  })

  it("flags mismatched receiving account last-4 and reference code without echoing full account", () => {
    const report = evaluateReceiptValidity({
      serviceStatus: "ok",
      dosafe: passDosafe,
      expectedAccountNumber: "999988887777",
      expectedReferenceCode: "GV11112222",
      nowMs: FIXED_NOW_MS,
    })

    expect(report.overallStatus).toBe("warning")
    expect(report.checks.find((c) => c.key === "bank_account")?.status).toBe("fail")
    expect(report.checks.find((c) => c.key === "reference_code")?.status).toBe("fail")
    expect(JSON.stringify(report)).not.toContain("999988887777")
  })

  it("rejects a shorter prefix reference code instead of treating it as a match", () => {
    const prefixDosafe = parseDosafeDocForgeryResponse({
      verdict: "PASS",
      final_score: 0.05,
      extracted_fields: {
        transfer_content: "Ung ho GV2026 cam on",
      },
    })!

    const report = evaluateReceiptValidity({
      serviceStatus: "ok",
      dosafe: prefixDosafe,
      expectedReferenceCode: "GV2026TEST",
      nowMs: FIXED_NOW_MS,
    })

    expect(report.overallStatus).toBe("warning")
    expect(report.tone).toBe("danger")
    expect(report.checks.find((c) => c.key === "reference_code")?.status).toBe("fail")

    // Space-stripped VN bank memo (`GV2026ABCDUNGHO`) still matches `GV2026ABCD`
    const strippedSpaceDosafe = parseDosafeDocForgeryResponse({
      verdict: "PASS",
      final_score: 0.05,
      extracted_fields: {
        transfer_content: "CHUYENTIEN GV2026ABCDUNGHO",
      },
    })!
    const strippedReport = evaluateReceiptValidity({
      serviceStatus: "ok",
      dosafe: strippedSpaceDosafe,
      expectedReferenceCode: "GV2026ABCD",
      nowMs: FIXED_NOW_MS,
    })
    expect(strippedReport.overallStatus).toBe("verified")
    expect(strippedReport.checks.find((c) => c.key === "reference_code")?.status).toBe("pass")

    // Adjacent-code collisions MUST fail closed (`GV123` vs `GV1234`, `GV2026` vs `GV20261`,
    // `GV2026ABCD` vs `GV2026ABCD2`, and shorter extracted prefix `GV2026` vs `GV2026ABCD`)
    for (const [extractedRef, expectedRef] of [
      ["GV1234", "GV123"],
      ["GV20261", "GV2026"],
      ["GV2026ABCD2", "GV2026ABCD"],
      ["GV2026", "GV2026ABCD"],
    ] as const) {
      const collisionDosafe = parseDosafeDocForgeryResponse({
        verdict: "PASS",
        final_score: 0.05,
        extracted_fields: {
          transfer_content: `Ung ho ${extractedRef} cam on`,
        },
      })!
      const collisionReport = evaluateReceiptValidity({
        serviceStatus: "ok",
        dosafe: collisionDosafe,
        expectedReferenceCode: expectedRef,
        nowMs: FIXED_NOW_MS,
      })
      expect(collisionReport.overallStatus).toBe("warning")
      expect(collisionReport.tone).toBe("danger")
      expect(collisionReport.checks.find((c) => c.key === "reference_code")?.status).toBe("fail")
    }

    // Separator-delimited raw candidate (`GV2026-ABCD UNG HO`) passes exact tokenized comparison
    const separatorReport = evaluateReceiptValidity({
      serviceStatus: "ok",
      dosafe: {
        ...passDosafe,
        extractedHints: {
          ...passDosafe.extractedHints,
          referenceCodes: ["GV2026-ABCD UNG HO"],
        },
      },
      expectedReferenceCode: "GV2026ABCD",
      nowMs: FIXED_NOW_MS,
    })
    expect(separatorReport.overallStatus).toBe("verified")
    expect(separatorReport.checks.find((c) => c.key === "reference_code")?.status).toBe("pass")
  })

  it("matches bank name by NAPAS BIN only when no account number was expected, rejects vague tokens like BANK/NH, and fails closed if expected last-4 is missing", () => {
    const bankOnlyDosafe = parseDosafeDocForgeryResponse({
      verdict: "PASS",
      final_score: 0.1,
      extracted_fields: { receiving_bank: "VCB" },
    })!
    const ok = evaluateReceiptValidity({
      serviceStatus: "ok",
      dosafe: bankOnlyDosafe,
      expectedBankBin: "970436",
      nowMs: FIXED_NOW_MS,
    })
    expect(ok.overallStatus).toBe("verified")
    expect(ok.checks.find((c) => c.key === "bank_account")?.status).toBe("pass")

    // When an expected account number IS given, bank-name match alone CANNOT return verified
    const missingLast4 = evaluateReceiptValidity({
      serviceStatus: "ok",
      dosafe: bankOnlyDosafe,
      expectedBankBin: "970436",
      expectedAccountNumber: "0011001234567",
      nowMs: FIXED_NOW_MS,
    })
    expect(missingLast4.overallStatus).toBe("needs_review")
    expect(missingLast4.tone).toBe("warning")
    expect(missingLast4.checks.find((c) => c.key === "bank_account")?.status).toBe("unknown")

    // Generic / vague bank tokens ("BANK", "NH", "Ngan hang") must NOT match Agribank
    for (const vague of ["BANK", "NH", "Ngân hàng", "TMCP"]) {
      const vagueDosafe = parseDosafeDocForgeryResponse({
        verdict: "PASS",
        final_score: 0.1,
        extracted_fields: { receiving_bank: vague },
      })!
      const vagueRes = evaluateReceiptValidity({
        serviceStatus: "ok",
        dosafe: vagueDosafe,
        expectedBankBin: "970405", // Agribank
        nowMs: FIXED_NOW_MS,
      })
      expect(vagueRes.overallStatus).toBe("needs_review")
      expect(vagueRes.checks.find((c) => c.key === "bank_account")?.status).toBe("warn")
    }

    const diff = evaluateReceiptValidity({
      serviceStatus: "ok",
      dosafe: bankOnlyDosafe,
      expectedBankBin: "970407", // Techcombank
      nowMs: FIXED_NOW_MS,
    })
    expect(diff.checks.find((c) => c.key === "bank_account")?.status).toBe("warn")
  })

  it("handles REVIEW, REJECT, and graceful degradation when DOSafe is unavailable or rate-limited", () => {
    const reviewDosafe = parseDosafeDocForgeryResponse({
      verdict: "REVIEW",
      final_score: 0.55,
      tamper_regions: [{ x: 10, y: 10, w: 30, h: 20 }],
    })!
    const reviewReport = evaluateReceiptValidity({
      serviceStatus: "ok",
      dosafe: reviewDosafe,
      nowMs: FIXED_NOW_MS,
    })
    expect(reviewReport.overallStatus).toBe("needs_review")
    expect(reviewReport.tone).toBe("warning")
    expect(reviewReport.badgeLabelVi).toBe("Cần kiểm tra kỹ")

    const rejectDosafe = parseDosafeDocForgeryResponse({
      verdict: "REJECT",
      final_score: 0.92,
      tamper_regions: [{ x: 10, y: 10, w: 30, h: 20 }],
    })!
    const rejectReport = evaluateReceiptValidity({
      serviceStatus: "ok",
      dosafe: rejectDosafe,
      nowMs: FIXED_NOW_MS,
    })
    expect(rejectReport.overallStatus).toBe("warning")
    expect(rejectReport.tone).toBe("danger")
    expect(rejectReport.badgeLabelVi).toBe("Cảnh báo nghi vấn chỉnh sửa")

    const unavail = evaluateReceiptValidity({
      serviceStatus: "unavailable",
      dosafe: null,
      nowMs: FIXED_NOW_MS,
    })
    expect(unavail.overallStatus).toBe("unavailable")
    expect(unavail.tone).toBe("neutral")
    expect(unavail.disclaimerVi).toBe(DOSAFE_DOC_FORGERY_DISCLAIMER_VI)

    const limited = evaluateReceiptValidity({
      serviceStatus: "rate_limited",
      dosafe: null,
      nowMs: FIXED_NOW_MS,
    })
    expect(limited.overallStatus).toBe("unavailable")
    expect(limited.badgeLabelVi).toBe("DOSafe tạm quá tải")

    const timedOut = evaluateReceiptValidity({
      serviceStatus: "timeout",
      dosafe: null,
      nowMs: FIXED_NOW_MS,
    })
    expect(ReceiptValidityReportSchema.safeParse(timedOut).success).toBe(true)
    expect(timedOut.serviceStatus).toBe("timeout")
    expect(timedOut.overallStatus).toBe("unavailable")
    expect(timedOut.tone).toBe("neutral")
    expect(timedOut.badgeLabelVi).toBe("DOSafe phản hồi quá thời gian")
    expect(timedOut.summaryVi).toContain("quá thời gian")
    expect(timedOut.disclaimerVi).toBe(DOSAFE_DOC_FORGERY_DISCLAIMER_VI)
  })

  it("validates 550-char, 600-char, and >600-char reasoning_vi across VerifyReceiptResponseSchema and DisbursementAiCheckResponseSchema (DOS/Give#992)", () => {
    const makeReasoning = (length: number): string => {
      const unit = "Biên lai rõ nét, phông chữ đồng nhất, không có dấu hiệu chỉnh sửa. "
      return unit
        .repeat(Math.ceil(length / unit.length))
        .slice(0, length)
        .replace(/\s$/, "a")
    }

    for (const [inputLength, expectedLength, verdict] of [
      [550, 550, "PASS"],
      [600, 600, "REVIEW"],
      [750, 600, "REJECT"],
    ] as const) {
      const rawReasoning = makeReasoning(inputLength)
      expect(rawReasoning).toHaveLength(inputLength)

      const parsed = parseDosafeDocForgeryResponse({
        verdict,
        final_score: verdict === "PASS" ? 0.08 : verdict === "REVIEW" ? 0.55 : 0.91,
        reasoning_vi: rawReasoning,
        extracted_fields: {
          amount: "5000000",
          date: "2026-12-20",
        },
      })
      expect(parsed).not.toBeNull()
      expect(parsed!.reasoningVi).toHaveLength(expectedLength)

      const report = evaluateReceiptValidity({
        serviceStatus: "ok",
        dosafe: parsed,
        expectedAmountVnd: "5000000",
        expectedDateIso: "2026-12-20T02:00:00Z",
        nowMs: FIXED_NOW_MS,
      })
      expect(report.summaryVi).toHaveLength(expectedLength)
      expect(ReceiptValidityReportSchema.safeParse(report).success).toBe(true)

      const verifyRes = VerifyReceiptResponseSchema.safeParse({
        ok: true,
        validity: report,
        accountLabel: "Vietcombank ****4567",
        checkedAt: new Date(FIXED_NOW_MS).toISOString(),
      })
      expect(verifyRes.success).toBe(true)

      const disbursementRes = DisbursementAiCheckResponseSchema.safeParse({
        ok: true,
        reconciliation: {
          status: "exact_match",
          txAmountVnd: "5000000",
          receiptAmountVnd: "5000000",
          diffVnd: "0",
          absDiffVnd: "0",
          summaryVi: "Số tiền khớp chính xác.",
        },
        dateReconciliation: {
          status: "same_day",
          txDateVn: "2026-12-20",
          receiptDateVn: "2026-12-20",
          diffDays: 0,
          summaryVi: "Trùng ngày giao dịch.",
        },
        piiRisks: [],
        suggestedCategory: "goods",
        suggestedEvidenceKind: "receipt",
        suggestedMilestoneId: null,
        suggestedPurposeVi: "Mua nhu yếu phẩm cứu trợ",
        suggestedRecipientVi: "Nhà cung cấp ABC",
        summaryVi: report.summaryVi,
        confidence: "high",
        disclaimerVi: DISBURSEMENT_AI_DISCLAIMER_VI,
        checkedAt: new Date(FIXED_NOW_MS).toISOString(),
        forgeryCheck: report,
      })
      expect(disbursementRes.success).toBe(true)
    }
  })

  it("defensively clamps unparsed >600-char or whitespace-only dosafe.reasoningVi in direct evaluateReceiptValidity() calls", () => {
    const oversizedReasoning = "X".repeat(750)
    const oversizedReport = evaluateReceiptValidity({
      serviceStatus: "ok",
      dosafe: {
        ...passDosafe,
        reasoningVi: oversizedReasoning,
      },
      nowMs: FIXED_NOW_MS,
    })

    expect(oversizedReport.summaryVi).toHaveLength(600)
    expect(oversizedReport.dosafe?.reasoningVi).toHaveLength(600)
    expect(ReceiptValidityReportSchema.safeParse(oversizedReport).success).toBe(true)
    expect(
      VerifyReceiptResponseSchema.safeParse({
        ok: true,
        validity: oversizedReport,
        accountLabel: null,
        checkedAt: new Date(FIXED_NOW_MS).toISOString(),
      }).success
    ).toBe(true)

    const blankReport = evaluateReceiptValidity({
      serviceStatus: "ok",
      dosafe: {
        ...passDosafe,
        reasoningVi: "   \n\t  ",
      },
      nowMs: FIXED_NOW_MS,
    })

    expect(blankReport.summaryVi.length).toBeGreaterThanOrEqual(1)
    expect(blankReport.summaryVi.length).toBeLessThanOrEqual(600)
    expect(blankReport.dosafe?.reasoningVi).toBeNull()
    expect(ReceiptValidityReportSchema.safeParse(blankReport).success).toBe(true)
  })
})
