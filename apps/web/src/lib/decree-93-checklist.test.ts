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
    expect(ninetyDayCriterion?.articleRef).toContain("Điểm a Khoản 1 Điều 9")
    expect(ninetyDayCriterion?.articleRef).toContain("Khoản 2 Điều 17")
    expect(ninetyDayCriterion?.explanation).toContain("thiên tai, dịch bệnh, sự cố")
    expect(ninetyDayCriterion?.explanation).toContain("Ban Vận động cấp tỉnh trở lên")
    expect(ninetyDayCriterion?.explanation).toContain("không tự gia hạn")
    expect(ninetyDayCriterion?.explanation).toContain("Điều 17")
    expect(ninetyDayCriterion?.explanation).toContain("bệnh hiểm nghèo")
    expect(ninetyDayCriterion?.actionHint).toContain("Ban Vận động cấp tỉnh trở lên")
    expect(ninetyDayCriterion?.actionHint).toContain("Điểm a Khoản 1 Điều 9")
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
    expect(defaultOpening).toContain("ngày phát động cuộc vận động")
    expect(defaultOpening).toContain("cam kết với tổ chức, cá nhân đóng góp")
    expect(defaultOpening).toContain("Ban Vận động cấp tỉnh trở lên")
    expect(defaultOpening).toContain("không tự gia hạn")
    expect(defaultOpening).toContain("Điểm a Khoản 1 Điều 9")
    expect(defaultOpening).toContain("Mẫu số 01 Phụ lục")
    expect(defaultOpening).not.toContain("[Ngày/Tháng/Năm kết thúc — tối đa 90 ngày")
    expect(defaultOpening).not.toContain("Điều 7")
    expect(defaultOpening).toContain("UBND")
    expect(defaultOpening).toContain("[Họ tên cá nhân / Tên tổ chức vận động]")

    // Context-qualified Mẫu 1 outputs for Article 6 org (both exceptions), individual, and other purposes (DOS/Give#1252)
    const orgCommitmentOpening = buildOpeningNoticeTemplate({
      organizerType: "article_6_organization",
      campaignPurpose: "disaster_relief",
      extensionBasis: "donor_commitment",
      launchDate: "28/12/2026",
      startDate: "01/01/2027",
      endDate: "05/04/2027",
    })
    expect(orgCommitmentOpening).toContain("Ngày phát động cuộc vận động: 28/12/2026.")
    expect(orgCommitmentOpening).toContain("Từ 01/01/2027 đến 05/04/2027")
    expect(orgCommitmentOpening).toContain("theo cam kết với tổ chức, cá nhân đóng góp")
    expect(orgCommitmentOpening).toContain("Điểm a Khoản 1 Điều 9")

    const orgCommitteeOpening = buildOpeningNoticeTemplate({
      organizerType: "article_6_organization",
      campaignPurpose: "disaster_relief",
      extensionBasis: "committee_decision",
      startDate: "01/01/2027",
      endDate: "05/04/2027",
    })
    expect(orgCommitteeOpening).toContain("quyết định của Ban Vận động cấp tỉnh trở lên")
    expect(orgCommitteeOpening).toContain("không tự quyết định gia hạn")
    expect(orgCommitteeOpening).toContain("Điểm a Khoản 1 Điều 9")

    const individualOpening = buildOpeningNoticeTemplate({
      organizerType: "individual",
      campaignPurpose: "disaster_relief",
      launchDate: "28/12/2026",
      startDate: "01/01/2027",
      endDate: "05/04/2027",
    })
    expect(individualOpening).toContain("Điều 17 và Mẫu số 01 Phụ lục")
    expect(individualOpening).toContain("không tự động đồng nhất với mốc 90 ngày tại Khoản 2 Điều 8")
    expect(individualOpening).not.toContain("Ngày phát động cuộc vận động:")

    const individualIllnessOpening = buildOpeningNoticeTemplate({
      organizerType: "individual",
      campaignPurpose: "serious_illness",
      startDate: "01/01/2027",
      endDate: "05/04/2027",
    })
    expect(individualIllnessOpening).toContain("Chương III (Điều 22–24)")
    expect(individualIllnessOpening).toContain("không áp dụng mốc 90 ngày")

    const individualOtherOpening = buildOpeningNoticeTemplate({
      organizerType: "individual",
      campaignPurpose: "other_charitable",
      startDate: "01/01/2027",
      endDate: "05/04/2027",
    })
    expect(individualOtherOpening).toContain("ngoài phạm vi Khoản 2 Điều 8 và thủ tục cứu trợ thiên tai tại Điều 17")
    expect(individualOtherOpening).toContain("không có nghĩa là không có quy định hay cam kết thời hạn áp dụng")

    // When Article 6 org dates are shortened to <= 90 days, Mẫu 1 does not falsely claim an over-90 extension applies
    const orgWithin90WithStaleBasis = buildOpeningNoticeTemplate({
      organizerType: "article_6_organization",
      campaignPurpose: "disaster_relief",
      extensionBasis: "committee_decision",
      startDate: "01/01/2026",
      endDate: "30/03/2026",
    })
    expect(orgWithin90WithStaleBasis).toContain("không quá 90 ngày kể từ ngày phát động cuộc vận động")
    expect(orgWithin90WithStaleBasis).not.toContain("áp dụng thời gian kéo dài theo quyết định")

    const otherPurposeOpening = buildOpeningNoticeTemplate({
      organizerType: "article_6_organization",
      campaignPurpose: "other_charitable",
      startDate: "01/01/2027",
      endDate: "05/04/2027",
    })
    expect(otherPurposeOpening).toContain("ngoài phạm vi mốc 90 ngày tại Khoản 2 Điều 8")
    expect(otherPurposeOpening).toContain("vẫn phải tuân thủ quy định pháp luật liên quan")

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
    expect(ninetyDayFaq?.answer).toContain("cơ quan, tổ chức, đơn vị quy định tại Điều 6")
    expect(ninetyDayFaq?.answer).toContain("ngày phát động cuộc vận động")
    expect(ninetyDayFaq?.answer).toContain("thiên tai, dịch bệnh, sự cố")
    expect(ninetyDayFaq?.answer).toContain("cam kết với tổ chức, cá nhân đóng góp")
    expect(ninetyDayFaq?.answer).toContain("Ban Vận động cấp tỉnh trở lên quyết định kéo dài")
    expect(ninetyDayFaq?.answer).toContain("không tự quyết định gia hạn")
    expect(ninetyDayFaq?.answer).toContain("Điểm a Khoản 1 Điều 9")
    expect(ninetyDayFaq?.answer).toContain("Điều 17 và Mẫu số 01 Phụ lục")
    expect(ninetyDayFaq?.answer).toContain("không tự động đồng nhất với Khoản 2 Điều 8")
    expect(ninetyDayFaq?.answer).toContain("bệnh hiểm nghèo")
    expect(ninetyDayFaq?.answer).toContain("không có nghĩa là không chịu quy định pháp luật liên quan")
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

  it("evaluates Decree 93 receiving date ranges as a neutral advisory calendar calculator across organizer types, purposes, launch date, and both Article 8(2) exceptions (DOS/Give#1217, #1252)", () => {
    expect(DECREE_93_MAX_DISASTER_DAYS).toBe(90)

    // Empty and valid partial inputs return "empty" without premature errors
    expect(evaluateDecree93DateRange()).toMatchObject({ status: "empty", days: null, tone: "neutral" })
    expect(evaluateDecree93DateRange("", "")).toMatchObject({ status: "empty", days: null, tone: "neutral" })
    expect(evaluateDecree93DateRange("   ", "\t")).toMatchObject({ status: "empty", days: null, tone: "neutral" })
    expect(evaluateDecree93DateRange("15/12/2026", "")).toMatchObject({ status: "empty", days: null, tone: "neutral" })
    expect(evaluateDecree93DateRange("", "15/02/2027")).toMatchObject({ status: "empty", days: null, tone: "neutral" })

    // Missing organizer/purpose -> accurate calendar-day arithmetic with strictly neutral advisory status (never warning or compliance badge)
    expect(evaluateDecree93DateRange("15/12/2026", "15/12/2026")).toMatchObject({
      status: "advisory_unspecified",
      days: 1,
      referenceDays: 1,
      tone: "neutral",
    })
    expect(evaluateDecree93DateRange("  1/12/2026 ", " 10-12-2026  ")).toMatchObject({
      status: "advisory_unspecified",
      days: 10,
      tone: "neutral",
    })
    expect(evaluateDecree93DateRange("2026-12-15", "15/02/2027")).toMatchObject({
      status: "advisory_unspecified",
      days: 63,
      tone: "neutral",
    })
    // Synthetic 01/01/2027 - 05/04/2027 = 95 inclusive days from #1252 stays neutral when legal context is missing
    expect(evaluateDecree93DateRange("01/01/2027", "05/04/2027")).toMatchObject({
      status: "advisory_unspecified",
      days: 95,
      referenceDays: 95,
      measuredFromLaunchDate: false,
      tone: "neutral",
    })
    // Partial legal facts (only organizer OR only purpose known) also remain neutral
    expect(
      evaluateDecree93DateRange("01/01/2027", "05/04/2027", { organizerType: "article_6_organization" })
    ).toMatchObject({
      status: "advisory_unspecified",
      days: 95,
      tone: "neutral",
    })
    expect(evaluateDecree93DateRange("01/01/2027", "05/04/2027", { campaignPurpose: "disaster_relief" })).toMatchObject(
      {
        status: "advisory_unspecified",
        days: 95,
        tone: "neutral",
      }
    )

    // Individual organizers follow Article 17 & Annex Form 01 separately (neutral even on 91/95 days)
    for (const purpose of ["unspecified", "disaster_relief", "serious_illness", "other_charitable"] as const) {
      expect(
        evaluateDecree93DateRange("01/01/2027", "05/04/2027", {
          organizerType: "individual",
          campaignPurpose: purpose,
        })
      ).toMatchObject({
        status: "advisory_individual",
        days: 95,
        organizerType: "individual",
        campaignPurpose: purpose,
        tone: "neutral",
      })
    }

    // Article 6 organizations raising for serious illness or other charitable purposes -> outside Article 8(2), neutral
    for (const purpose of ["serious_illness", "other_charitable"] as const) {
      expect(
        evaluateDecree93DateRange("01/01/2027", "05/04/2027", {
          organizerType: "article_6_organization",
          campaignPurpose: purpose,
        })
      ).toMatchObject({
        status: "advisory_outside_article_8",
        days: 95,
        organizerType: "article_6_organization",
        campaignPurpose: purpose,
        tone: "neutral",
      })
    }

    // Article 6 organization + disaster relief: exact 89 / 90 / 91 / 95-day boundary in non-leap 2026 & 2027
    const orgDisaster = {
      organizerType: "article_6_organization",
      campaignPurpose: "disaster_relief",
    } as const

    expect(evaluateDecree93DateRange("01/01/2026", "30/03/2026", orgDisaster)).toMatchObject({
      status: "article_8_within_90_days",
      days: 89,
      referenceDays: 89,
      measuredFromLaunchDate: false,
      tone: "info",
    })
    expect(evaluateDecree93DateRange("01/01/2026", "31/03/2026", orgDisaster)).toMatchObject({
      status: "article_8_within_90_days",
      days: 90,
      referenceDays: 90,
      tone: "info",
    })
    expect(evaluateDecree93DateRange("01/01/2026", "01/04/2026", orgDisaster)).toMatchObject({
      status: "article_8_over_90_days",
      days: 91,
      referenceDays: 91,
      tone: "warning",
    })
    expect(evaluateDecree93DateRange("01/01/2027", "05/04/2027", orgDisaster)).toMatchObject({
      status: "article_8_over_90_days",
      days: 95,
      referenceDays: 95,
      tone: "warning",
    })

    // Both Article 8(2) statutory extension pathways: donor commitment AND provincial-or-higher committee decision
    expect(
      evaluateDecree93DateRange("01/01/2027", "05/04/2027", {
        ...orgDisaster,
        extensionBasis: "donor_commitment",
      })
    ).toMatchObject({
      status: "article_8_exception_documented",
      days: 95,
      referenceDays: 95,
      extensionBasis: "donor_commitment",
      tone: "info",
    })
    expect(
      evaluateDecree93DateRange("01/01/2027", "05/04/2027", {
        ...orgDisaster,
        extensionBasis: "committee_decision",
      })
    ).toMatchObject({
      status: "article_8_exception_documented",
      days: 95,
      referenceDays: 95,
      extensionBasis: "committee_decision",
      tone: "info",
    })

    // Campaign launch date earlier than receiving-start date governs the Article 8(2) reference span
    expect(
      evaluateDecree93DateRange("01/01/2026", "30/03/2026", {
        ...orgDisaster,
        launchDate: "26/12/2025",
      })
    ).toMatchObject({
      status: "article_8_over_90_days",
      days: 89,
      launchToEndDays: 95,
      referenceDays: 95,
      measuredFromLaunchDate: true,
      launchAfterReceivingStart: false,
      tone: "warning",
    })
    expect(
      evaluateDecree93DateRange("01/01/2026", "30/03/2026", {
        ...orgDisaster,
        launchDate: "05/01/2026",
      })
    ).toMatchObject({
      status: "article_8_within_90_days",
      days: 89,
      launchToEndDays: 85,
      referenceDays: 89,
      measuredFromLaunchDate: true,
      launchAfterReceivingStart: true,
      tone: "info",
    })
    // A mistyped launch date after receiving-start cannot mask an over-90-day receiving span
    expect(
      evaluateDecree93DateRange("01/01/2027", "05/04/2027", {
        ...orgDisaster,
        launchDate: "10/01/2027",
      })
    ).toMatchObject({
      status: "article_8_over_90_days",
      days: 95,
      launchToEndDays: 86,
      referenceDays: 95,
      measuredFromLaunchDate: true,
      launchAfterReceivingStart: true,
      tone: "warning",
    })

    // Leap year 2028: accepts 29/02/2028 across formats and counts Feb 29 accurately (Jan 31 + Feb 29 + Mar 30 = 90)
    expect(evaluateDecree93DateRange("29/02/2028", "29-02-2028", orgDisaster)).toMatchObject({
      status: "article_8_within_90_days",
      days: 1,
      tone: "info",
    })
    expect(evaluateDecree93DateRange("2028-02-29", "2028-03-01", orgDisaster)).toMatchObject({
      status: "article_8_within_90_days",
      days: 2,
      tone: "info",
    })
    expect(evaluateDecree93DateRange("01/01/2028", "30/03/2028", orgDisaster)).toMatchObject({
      status: "article_8_within_90_days",
      days: 90,
      tone: "info",
    })
    expect(evaluateDecree93DateRange("01/01/2028", "31/03/2028", orgDisaster)).toMatchObject({
      status: "article_8_over_90_days",
      days: 91,
      tone: "warning",
    })

    // Reversed date ranges (end before start AND end before launch)
    expect(evaluateDecree93DateRange("16/12/2026", "15/12/2026")).toMatchObject({
      status: "reversed",
      days: null,
      reversedReason: "end_before_start",
      tone: "danger",
    })
    expect(evaluateDecree93DateRange("2027-01-01", "2026-12-31")).toMatchObject({
      status: "reversed",
      days: null,
      reversedReason: "end_before_start",
      tone: "danger",
    })
    expect(
      evaluateDecree93DateRange("01/01/2026", "10/01/2026", {
        ...orgDisaster,
        launchDate: "15/01/2026",
      })
    ).toMatchObject({
      status: "reversed",
      days: null,
      reversedReason: "end_before_launch",
      tone: "danger",
    })

    // Impossible calendar dates & malformed strings are strictly rejected across launch/start/end
    expect(evaluateDecree93DateRange("31/02/2026", "15/03/2026")).toMatchObject({
      status: "invalid_format",
      days: null,
      invalidFields: ["startDate"],
    })
    expect(evaluateDecree93DateRange("29/02/2025", "")).toMatchObject({
      status: "invalid_format",
      days: null,
      invalidFields: ["startDate"],
    })
    expect(evaluateDecree93DateRange("01/01/2026", "31/04/2026")).toMatchObject({
      status: "invalid_format",
      days: null,
      invalidFields: ["endDate"],
    })
    expect(
      evaluateDecree93DateRange("01/01/2026", "15/03/2026", {
        ...orgDisaster,
        launchDate: "29/02/2025",
      })
    ).toMatchObject({
      status: "invalid_format",
      days: null,
      invalidFields: ["launchDate"],
    })
    expect(evaluateDecree93DateRange("29/02/1900", "29/02/2100")).toMatchObject({
      status: "invalid_format",
      days: null,
      invalidFields: ["startDate", "endDate"],
    })
    expect(evaluateDecree93DateRange("15.12.2026", "15/12/26")).toMatchObject({
      status: "invalid_format",
      days: null,
      invalidFields: ["startDate", "endDate"],
    })
    expect(evaluateDecree93DateRange("00/01/2026", "15/13/2026")).toMatchObject({
      status: "invalid_format",
      days: null,
      invalidFields: ["startDate", "endDate"],
    })
    expect(evaluateDecree93DateRange("ngày mai", "")).toMatchObject({
      status: "invalid_format",
      days: null,
      invalidFields: ["startDate"],
    })
  })
})
