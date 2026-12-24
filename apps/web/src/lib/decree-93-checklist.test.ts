import { describe, expect, it } from "vitest"

import {
  buildClosingReportTemplate,
  buildOpeningNoticeTemplate,
  DECREE_93_CRITERIA,
  DECREE_93_FAQS,
  DECREE_93_LEGAL_DISCLAIMER,
  DECREE_93_LEGAL_DISCLAIMER_TITLE,
  DECREE_93_MAX_DISASTER_DAYS,
  DECREE_93_PHASES,
  DECREE_93_STORAGE_KEY,
  evaluateDecree93Checklist,
  evaluateDecree93DateRange,
  parseStoredChecklistState,
  serializeChecklistState,
} from "./decree-93-checklist"

const FORBIDDEN_JARGON_REGEX =
  /\b(?:AI Gateway|zero-custody|all-or-nothing|BigInt|RAM|PII|PKCE|Blob|localStorage|sessionStorage|DOSafe|NAPAS\d*|EMVCo|QRIBFTTA)\b|DOS\s*Claw|CRC-16|CCITT-FALSE|Canvas 2D|window\.print\(\)|Row-Level Security|EXIF\/GPS|POST \/api\/|\[(?:slug|id)\]/i

describe("decree-93-checklist pure compliance engine (DOS/Give#543)", () => {
  it("defines exactly 10 statutory Decree 93/2021 criteria distributed 3 / 3 / 4 across 3 phases", () => {
    expect(DECREE_93_PHASES).toHaveLength(3)
    expect(DECREE_93_PHASES.map((p) => p.id)).toEqual(["before", "during", "after"])

    expect(DECREE_93_CRITERIA).toHaveLength(10)
    expect(DECREE_93_CRITERIA.filter((c) => c.phase === "before")).toHaveLength(3)
    expect(DECREE_93_CRITERIA.filter((c) => c.phase === "during")).toHaveLength(3)
    expect(DECREE_93_CRITERIA.filter((c) => c.phase === "after")).toHaveLength(4)

    const ids = DECREE_93_CRITERIA.map((c) => c.id)
    expect(new Set(ids).size).toBe(10)
    expect(DECREE_93_CRITERIA.map((c) => c.order)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10])

    const allArticles = DECREE_93_CRITERIA.map((c) => c.articleRef).join(" | ")
    expect(allArticles).toContain("Khoản 2 Điều 8")
    expect(allArticles).toContain("Điều 17")
    expect(allArticles).toContain("Điều 18")
    expect(allArticles).toContain("Điều 19")
    expect(allArticles).toContain("Điều 20")
    expect(allArticles).not.toContain("Điều 7")

    for (const criterion of DECREE_93_CRITERIA) {
      expect(criterion.title.length).toBeGreaterThan(10)
      expect(criterion.explanation.length).toBeGreaterThan(20)
      expect(criterion.explanation.length).toBeLessThan(320)
      expect(criterion.giveAutomation.length).toBeGreaterThan(20)
      expect(criterion.actionHint.length).toBeGreaterThan(20)
    }

    const ninetyDayCriterion = DECREE_93_CRITERIA.find((c) => c.id === "stop-within-90-days")
    expect(ninetyDayCriterion?.articleRef).toContain("Khoản 2 Điều 8")
    expect(ninetyDayCriterion?.explanation).toContain("thiên tai, dịch bệnh, sự cố")
    expect(ninetyDayCriterion?.explanation).toContain("bệnh hiểm nghèo")
  })

  it("evaluates compliance score, percentage, per-phase sub-scores, tier thresholds, and action plan", () => {
    // 0/10 -> high_risk
    const zero = evaluateDecree93Checklist([])
    expect(zero.score).toBe(0)
    expect(zero.total).toBe(10)
    expect(zero.percentage).toBe(0)
    expect(zero.tier).toBe("high_risk")
    expect(zero.tierLabel).toBe("Nguy cơ thiếu hồ sơ cao")
    expect(zero.badgeTone).toBe("danger")
    expect(zero.missingCriteria).toHaveLength(10)
    expect(zero.missingCriteria[0].id).toBe("dedicated-bank-account")
    expect(zero.phaseScores.map((s) => `${s.phase.id}:${s.completed}/${s.total}`)).toEqual([
      "before:0/3",
      "during:0/3",
      "after:0/4",
    ])

    // 6/10 -> still high_risk (<7)
    const sixIds = DECREE_93_CRITERIA.slice(0, 6).map((c) => c.id)
    const six = evaluateDecree93Checklist(sixIds)
    expect(six.score).toBe(6)
    expect(six.percentage).toBe(60)
    expect(six.tier).toBe("high_risk")
    expect(six.phaseScores.map((s) => `${s.phase.id}:${s.completed}/${s.total}:${s.percentage}%`)).toEqual([
      "before:3/3:100%",
      "during:3/3:100%",
      "after:0/4:0%",
    ])

    // 7/10 -> partial (7-9)
    const seven = evaluateDecree93Checklist(DECREE_93_CRITERIA.slice(0, 7).map((c) => c.id))
    expect(seven.score).toBe(7)
    expect(seven.percentage).toBe(70)
    expect(seven.tier).toBe("partial")
    expect(seven.tierLabel).toBe("Cần bổ sung trước khi vận động/giải ngân")
    expect(seven.badgeTone).toBe("warning")
    expect(seven.missingCriteria).toHaveLength(3)

    // 9/10 -> partial
    const nine = evaluateDecree93Checklist(DECREE_93_CRITERIA.slice(0, 9).map((c) => c.id))
    expect(nine.score).toBe(9)
    expect(nine.percentage).toBe(90)
    expect(nine.tier).toBe("partial")
    expect(nine.missingCriteria.map((c) => c.id)).toEqual(["document-archiving"])

    // 10/10 -> ready
    const ten = evaluateDecree93Checklist(DECREE_93_CRITERIA.map((c) => c.id))
    expect(ten.score).toBe(10)
    expect(ten.percentage).toBe(100)
    expect(ten.tier).toBe("ready")
    expect(ten.tierLabel).toBe("Tuân thủ xuất sắc")
    expect(ten.badgeTone).toBe("brand")
    expect(ten.calloutTone).toBe("success")
    expect(ten.progressTone).toBe("primary")
    expect(ten.missingCriteria).toEqual([])
  })

  it("deduplicates checked IDs, ignores unknown IDs, and keeps prioritized action plan in lifecycle order", () => {
    const result = evaluateDecree93Checklist([
      "document-archiving",
      "document-archiving",
      "unknown-criterion",
      "__proto__",
      "stop-within-90-days",
    ])
    expect(result.score).toBe(2)
    expect(result.completedIds).toEqual(["stop-within-90-days", "document-archiving"])
    // Phase 1 items always precede Phase 2 and Phase 3 items in immediate action plan
    expect(result.missingCriteria[0].phase).toBe("before")
    expect(result.missingCriteria.map((c) => c.order)).toEqual([1, 2, 3, 4, 5, 7, 8, 9])
  })

  it("safely parses and serializes browser-local storage state without throwing", () => {
    expect(DECREE_93_STORAGE_KEY).toBe("give_nd93_checklist_v1")
    expect(parseStoredChecklistState(null)).toEqual([])
    expect(parseStoredChecklistState("")).toEqual([])
    expect(parseStoredChecklistState("{invalid-json")).toEqual([])
    expect(parseStoredChecklistState('{"not":"array"}')).toEqual([])
    expect(
      parseStoredChecklistState(JSON.stringify(["dedicated-bank-account", 42, "fake-id", "dedicated-bank-account"]))
    ).toEqual(["dedicated-bank-account"])

    const serialized = serializeChecklistState(["document-archiving", "dedicated-bank-account", "fake-id"])
    expect(parseStoredChecklistState(serialized)).toEqual(["dedicated-bank-account", "document-archiving"])
  })

  it("builds dynamic plain-text Article 17 opening and Article 19 closing templates with zero HTML injection", () => {
    const defaultOpening = buildOpeningNoticeTemplate()
    expect(defaultOpening).toContain("THÔNG BÁO CÔNG KHAI")
    expect(defaultOpening).toContain("Điều 17 Nghị định 93/2021/NĐ-CP")
    expect(defaultOpening).toContain("Khoản 2 Điều 8")
    expect(defaultOpening).toContain("thiên tai, dịch bệnh, sự cố")
    expect(defaultOpening).toContain("90 ngày")
    expect(defaultOpening).not.toContain("Điều 7")
    expect(defaultOpening).toContain("UBND")
    expect(defaultOpening).toContain("[Họ tên cá nhân / Tên tổ chức vận động]")

    const defaultClosing = buildClosingReportTemplate()
    expect(defaultClosing).toContain("BÁO CÁO CÔNG KHAI KẾT QUẢ")
    expect(defaultClosing).toContain("Điều 19 Nghị định 93/2021/NĐ-CP")
    expect(defaultClosing).toContain("sao kê ngân hàng")
    expect(defaultClosing).toContain("ĐIỀU 20")

    const customOpening = buildOpeningNoticeTemplate({
      organizerName: "Nhóm Tình Nguyện <script>alert(1)</script> Ánh Dương",
      campaignTitle: "Áo ấm vùng cao\n2026",
      targetLocality: "Xã Mường Tè, Lai Châu",
      startDate: "01/12/2026",
      endDate: "28/02/2027",
      bankAccountInfo: "0123456789 - MB Bank - NGUYEN VAN A",
    })
    expect(customOpening).toContain("Nhóm Tình Nguyện scriptalert(1)/script Ánh Dương")
    expect(customOpening).toContain("Áo ấm vùng cao 2026")
    expect(customOpening).toContain("Xã Mường Tè, Lai Châu")
    expect(customOpening).toContain("01/12/2026")
    expect(customOpening).toContain("28/02/2027")
    expect(customOpening).toContain("0123456789 - MB Bank - NGUYEN VAN A")
    expect(customOpening).not.toContain("<script>")
    expect(customOpening).not.toContain("</script>")

    const customClosing = buildClosingReportTemplate({
      organizerName: "Quỹ Cộng Đồng <b>Thiện Tâm</b>",
      campaignTitle: "Bữa cơm đến trường",
      targetLocality: "Huyện Bắc Hà, Lào Cai",
    })
    expect(customClosing).toContain("Quỹ Cộng Đồng bThiện Tâm/b")
    expect(customClosing).toContain("Bữa cơm đến trường")
    expect(customClosing).toContain("Huyện Bắc Hà, Lào Cai")
    expect(customClosing).not.toContain("<b>")
  })

  it("enforces explicit legal disclaimer and structured Decree 93 FAQ invariants", () => {
    expect(DECREE_93_LEGAL_DISCLAIMER_TITLE).toContain("Lưu ý pháp lý")
    expect(DECREE_93_LEGAL_DISCLAIMER).toContain("Nghị định 93/2021/NĐ-CP")
    expect(DECREE_93_LEGAL_DISCLAIMER).toContain("KHÔNG phải tư vấn pháp lý chính thức")
    expect(DECREE_93_LEGAL_DISCLAIMER).toContain("KHÔNG phải xác nhận hay chứng nhận của cơ quan nhà nước")

    expect(DECREE_93_FAQS).toHaveLength(6)
    const faqIds = DECREE_93_FAQS.map((f) => f.id)
    expect(new Set(faqIds).size).toBe(faqIds.length)

    // Item #8 & #10 + FAQs highlight browser-local A4/PDF Decree 93 transparency report & live verification QR (DOS/Give#649, #838)
    const statementCriterion = DECREE_93_CRITERIA.find((c) => c.id === "full-bank-statement-disclosure")
    expect(statementCriterion?.order).toBe(8)
    expect(statementCriterion?.giveAutomation).toContain("trang báo cáo công khai của chiến dịch")
    expect(statementCriterion?.giveAutomation).toContain("trực tiếp ngay trên trình duyệt")
    expect(statementCriterion?.giveAutomation).toContain("chính xác đến từng đồng")
    expect(statementCriterion?.giveAutomation).toContain("99%")
    expect(statementCriterion?.giveAutomation).toContain("sổ cái sao kê và trang báo cáo công khai")
    expect(statementCriterion?.giveAutomation).toContain("QR")

    const archivingCriterion = DECREE_93_CRITERIA.find((c) => c.id === "document-archiving")
    expect(archivingCriterion?.order).toBe(10)
    expect(archivingCriterion?.giveAutomation).toContain("trang Báo cáo minh bạch chuẩn khổ A4 của chiến dịch")
    expect(archivingCriterion?.giveAutomation).toContain("100% cục bộ trên trình duyệt")
    expect(archivingCriterion?.giveAutomation).toContain("in giấy hoặc xuất PDF 100% cục bộ trên trình duyệt")
    expect(archivingCriterion?.giveAutomation).toContain("không tạo hay lưu tệp PDF trên máy chủ")
    expect(archivingCriterion?.giveAutomation).toContain("sổ cái sao kê công khai")
    expect(archivingCriterion?.giveAutomation).toContain("trang báo cáo chính tắc của chiến dịch")
    expect(archivingCriterion?.giveAutomation).toContain("Nghị định 13/2023/NĐ-CP")
    // Item #10 also covers Closing Impact Report with exact VND balance reconciliation, Decree 13 personal data masking & thank-you summary (DOS/Give#665, #838)
    expect(archivingCriterion?.giveAutomation).toContain("mục báo cáo tổng kết trong trang quản lý chiến dịch")
    expect(archivingCriterion?.giveAutomation).toContain("báo cáo tổng kết tác động")
    expect(archivingCriterion?.giveAutomation).toContain("tóm tắt tri ân")
    expect(archivingCriterion?.giveAutomation).toContain("chính xác đến từng đồng VNĐ")
    expect(archivingCriterion?.giveAutomation).toContain("@give.vn")
    expect(archivingCriterion?.giveAutomation).toContain("Trợ lý AI báo cáo tổng kết")

    const ninetyDayFaq = DECREE_93_FAQS.find((f) => f.id === "nd93-90-day-limit")
    expect(ninetyDayFaq?.answer).toContain("Khoản 2 Điều 8 Nghị định 93/2021/NĐ-CP")
    expect(ninetyDayFaq?.answer).toContain("thiên tai, dịch bệnh, sự cố")
    expect(ninetyDayFaq?.answer).toContain("bệnh hiểm nghèo")
    expect(ninetyDayFaq?.answer).not.toContain("Điều 7")

    const publicDisclosureFaq = DECREE_93_FAQS.find((f) => f.id === "nd93-public-disclosure")
    expect(publicDisclosureFaq?.answer).toContain("mục báo cáo tổng kết trong trang quản lý chiến dịch")
    expect(publicDisclosureFaq?.answer).toContain("báo cáo tổng kết tác động")
    expect(publicDisclosureFaq?.answer).toContain("tóm tắt tri ân")
    expect(publicDisclosureFaq?.answer).toContain("trang Báo cáo minh bạch khổ A4 công khai của chiến dịch")
    expect(publicDisclosureFaq?.answer).toContain("chính xác đến từng đồng")
    expect(publicDisclosureFaq?.answer).toContain("99%")
    expect(publicDisclosureFaq?.answer).toContain("100% cục bộ trên trình duyệt")
    expect(publicDisclosureFaq?.answer).toContain("sổ cái sao kê và trang báo cáo công khai")
    expect(publicDisclosureFaq?.answer).toContain("Nghị định 13/2023/NĐ-CP")

    const automationFaq = DECREE_93_FAQS.find((f) => f.id === "nd93-give-automation")
    expect(automationFaq?.answer).toContain("trang báo cáo công khai của từng chiến dịch")
    expect(automationFaq?.answer).toContain("in hoặc xuất PDF cục bộ ngay trên trình duyệt")
    expect(automationFaq?.answer).toContain("chính xác đến từng đồng")
    expect(automationFaq?.answer).toContain("QR")
    expect(automationFaq?.answer).toContain("sổ cái sao kê và trang báo cáo công khai")

    // Item #5 (receipt-ledger-recording) & #9 (disbursement-vouchers-disclosure) + FAQs include campaign update personal data guard & public financial-update reminder (DOS/Give#657, #838)
    const ledgerCriterion = DECREE_93_CRITERIA.find((c) => c.id === "receipt-ledger-recording")
    expect(ledgerCriterion?.order).toBe(5)
    expect(ledgerCriterion?.giveAutomation).toContain("trang quản lý chiến dịch")
    expect(ledgerCriterion?.giveAutomation).toContain("bản tin cập nhật tiến độ hoặc giải ngân")
    expect(ledgerCriterion?.giveAutomation).toContain("Nghị định 13/2023")
    expect(ledgerCriterion?.giveAutomation).toContain("100% cục bộ trên trình duyệt")
    expect(ledgerCriterion?.giveAutomation).toContain("mã bệnh nhân")
    expect(ledgerCriterion?.giveAutomation).toContain("giữ nguyên các con số tiền VNĐ")
    expect(ledgerCriterion?.giveAutomation).toContain("Công khai")

    // Item #9 (disbursement-vouchers-disclosure) & Decree 13 evidence redaction FAQ (DOS/Give#641, #657, #838)
    const voucherCriterion = DECREE_93_CRITERIA.find((c) => c.id === "disbursement-vouchers-disclosure")
    expect(voucherCriterion?.order).toBe(9)
    expect(voucherCriterion?.giveAutomation).toContain("Nghị định 13/2023")
    expect(voucherCriterion?.giveAutomation).toContain("100% cục bộ trên trình duyệt")
    expect(voucherCriterion?.giveAutomation).toContain("thông tin vị trí chụp")
    expect(voucherCriterion?.giveAutomation).toContain("bộ nhớ xử lý tạm thời không lưu trữ")
    expect(voucherCriterion?.giveAutomation).toContain("trang quản lý chiến dịch")
    expect(voucherCriterion?.giveAutomation).toContain("mã bệnh nhân")
    expect(voucherCriterion?.giveAutomation).toContain("giữ nguyên số tiền VNĐ")

    expect(automationFaq?.answer).toContain("trang quản lý chiến dịch")
    expect(automationFaq?.answer).toContain("bản tin cập nhật tiến độ")
    expect(automationFaq?.answer).toContain("mã bệnh nhân")
    expect(automationFaq?.answer).toContain("Công khai")
    expect(automationFaq?.answer).toContain("Trợ lý biên tập AI")
    expect(automationFaq?.answer).toContain("soạn báo cáo tổng kết tác động & tóm tắt tri ân cuối chiến dịch")
    expect(automationFaq?.answer).toContain("báo cáo tổng kết tác động")
    expect(automationFaq?.answer).toContain("tóm tắt tri ân")
    expect(automationFaq?.answer).toContain("Trợ lý AI báo cáo tổng kết")

    const decree13Faq = DECREE_93_FAQS.find((f) => f.id === "nd93-decree-13-evidence-redaction")
    expect(decree13Faq?.question).toBe(
      "Làm sao công khai hóa đơn, biên nhận giải ngân theo Điều 19 mà không làm lộ CCCD, số điện thoại người thụ hưởng theo Nghị định 13/2023?"
    )
    expect(decree13Faq?.answer).toContain("mục quản lý chứng từ giải ngân dành riêng cho chủ chiến dịch")
    expect(decree13Faq?.answer).toContain("100% cục bộ ngay trên trình duyệt")
    expect(decree13Faq?.answer).toContain("thông tin vị trí chụp")
    expect(decree13Faq?.answer).toContain("WebP")
    expect(decree13Faq?.answer).toContain("chính xác đến từng đồng VNĐ")
    expect(decree13Faq?.answer).toContain("bộ nhớ xử lý tạm thời của máy chủ")
    expect(decree13Faq?.answer).toContain("Hoàn tác")
    expect(decree13Faq?.answer).toContain("trang quản lý chiến dịch")
    expect(decree13Faq?.answer).toContain("bản tin cập nhật tiến độ hoặc giải ngân")
    expect(decree13Faq?.answer).toContain("soạn báo cáo tổng kết tác động")
    expect(decree13Faq?.answer).toContain("báo cáo tổng kết tác động")
    expect(decree13Faq?.answer).toContain("@give.vn")
    expect(decree13Faq?.answer).toContain("đồng tổ chức biên tập viên")
    expect(decree13Faq?.answer).toContain("mã bệnh nhân")
    expect(decree13Faq?.answer).toContain("Công khai")

    const allChecklistText = [
      ...DECREE_93_CRITERIA.map((c) => `${c.title} ${c.explanation} ${c.giveAutomation} ${c.actionHint}`),
      ...DECREE_93_FAQS.map((f) => `${f.question} ${f.answer}`),
    ].join(" ")
    expect(allChecklistText).toContain("47 ngân hàng tại Việt Nam")
    expect(allChecklistText).toContain("/kiem-tra-sao-ke")
    expect(allChecklistText).not.toContain("5 ngân hàng")
    expect(allChecklistText).not.toContain("9 ngân hàng lớn")
    for (const bank of [
      "MB Bank",
      "Vietcombank",
      "BIDV",
      "ACB",
      "Techcombank",
      "VPBank",
      "TPBank",
      "VietinBank",
      "Sacombank",
    ]) {
      expect(allChecklistText).toContain(bank)
    }
  })

  it("eliminates raw engineering jargon, internal API routes, and bracket route templates across all checklist copy (DOS/Give#838)", () => {
    const userFacingTexts = [
      DECREE_93_LEGAL_DISCLAIMER_TITLE,
      DECREE_93_LEGAL_DISCLAIMER,
      ...DECREE_93_PHASES.flatMap((p) => [p.title, p.shortTitle, p.subtitle, p.articleSummary]),
      ...DECREE_93_CRITERIA.flatMap((c) => [c.articleRef, c.title, c.explanation, c.giveAutomation, c.actionHint]),
      ...DECREE_93_FAQS.flatMap((f) => [f.question, f.answer]),
      evaluateDecree93Checklist([]).tierDescription,
      evaluateDecree93Checklist(DECREE_93_CRITERIA.slice(0, 7).map((c) => c.id)).tierDescription,
      evaluateDecree93Checklist(DECREE_93_CRITERIA.map((c) => c.id)).tierDescription,
      buildOpeningNoticeTemplate(),
      buildClosingReportTemplate(),
    ]

    for (const entry of userFacingTexts) {
      expect(entry).not.toMatch(FORBIDDEN_JARGON_REGEX)
    }
  })

  it("evaluates Decree 93 receiving date ranges with strict UTC calendar validation and 90-day boundary (DOS/Give#1217)", () => {
    expect(DECREE_93_MAX_DISASTER_DAYS).toBe(90)

    // Empty and valid partial inputs return "empty" without premature errors
    expect(evaluateDecree93DateRange()).toEqual({ status: "empty", days: null })
    expect(evaluateDecree93DateRange("", "")).toEqual({ status: "empty", days: null })
    expect(evaluateDecree93DateRange("   ", "\t")).toEqual({ status: "empty", days: null })
    expect(evaluateDecree93DateRange("15/12/2026", "")).toEqual({ status: "empty", days: null })
    expect(evaluateDecree93DateRange("", "15/02/2027")).toEqual({ status: "empty", days: null })

    // Supported formats: DD/MM/YYYY, DD-MM-YYYY, YYYY-MM-DD, single-digit D/M/YYYY, mixed formats, trimmed whitespace
    expect(evaluateDecree93DateRange("15/12/2026", "15/12/2026")).toEqual({ status: "within_90_days", days: 1 })
    expect(evaluateDecree93DateRange("  1/12/2026 ", " 10-12-2026  ")).toEqual({ status: "within_90_days", days: 10 })
    expect(evaluateDecree93DateRange("2026-12-15", "15/02/2027")).toEqual({ status: "within_90_days", days: 63 })

    // Exact 90 vs 91 inclusive calendar day boundary in non-leap year 2026 (Jan 31 + Feb 28 + Mar 31 = 90)
    expect(evaluateDecree93DateRange("01/01/2026", "31/03/2026")).toEqual({ status: "within_90_days", days: 90 })
    expect(evaluateDecree93DateRange("01/01/2026", "01/04/2026")).toEqual({ status: "over_90_days", days: 91 })

    // Leap year 2028: accepts 29/02/2028 across formats and counts Feb 29 accurately (Jan 31 + Feb 29 + Mar 30 = 90)
    expect(evaluateDecree93DateRange("29/02/2028", "29-02-2028")).toEqual({ status: "within_90_days", days: 1 })
    expect(evaluateDecree93DateRange("2028-02-29", "2028-03-01")).toEqual({ status: "within_90_days", days: 2 })
    expect(evaluateDecree93DateRange("01/01/2028", "30/03/2028")).toEqual({ status: "within_90_days", days: 90 })
    expect(evaluateDecree93DateRange("01/01/2028", "31/03/2028")).toEqual({ status: "over_90_days", days: 91 })

    // Reversed date ranges
    expect(evaluateDecree93DateRange("16/12/2026", "15/12/2026")).toEqual({ status: "reversed", days: null })
    expect(evaluateDecree93DateRange("2027-01-01", "2026-12-31")).toEqual({ status: "reversed", days: null })

    // Impossible calendar dates & malformed strings are strictly rejected
    expect(evaluateDecree93DateRange("31/02/2026", "15/03/2026")).toEqual({
      status: "invalid_format",
      days: null,
      invalidFields: ["startDate"],
    })
    expect(evaluateDecree93DateRange("29/02/2025", "")).toEqual({
      status: "invalid_format",
      days: null,
      invalidFields: ["startDate"],
    })
    expect(evaluateDecree93DateRange("01/01/2026", "31/04/2026")).toEqual({
      status: "invalid_format",
      days: null,
      invalidFields: ["endDate"],
    })
    expect(evaluateDecree93DateRange("29/02/1900", "29/02/2100")).toEqual({
      status: "invalid_format",
      days: null,
      invalidFields: ["startDate", "endDate"],
    })
    expect(evaluateDecree93DateRange("15.12.2026", "15/12/26")).toEqual({
      status: "invalid_format",
      days: null,
      invalidFields: ["startDate", "endDate"],
    })
    expect(evaluateDecree93DateRange("00/01/2026", "15/13/2026")).toEqual({
      status: "invalid_format",
      days: null,
      invalidFields: ["startDate", "endDate"],
    })
    expect(evaluateDecree93DateRange("ngày mai", "")).toEqual({
      status: "invalid_format",
      days: null,
      invalidFields: ["startDate"],
    })
  })
})
