import { readFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

import { describe, expect, it } from "vitest"

import {
  buildDonorRiskBreakdown,
  maskOrganizerNameForDisplay,
  maskUrlForDisplay,
  scrubPiiForDisplay,
  type BreakdownReportInput,
} from "./report-breakdown"
import { PILLAR_LABELS_VI, SCREENING_DISCLAIMER_VI, type RiskSignal, type ScreeningReport } from "./types"

function makeBaseReport(overrides?: Partial<BreakdownReportInput>): BreakdownReportInput {
  const base: ScreeningReport = {
    overallScore: 0,
    riskLevel: "low",
    trustLabelVi: "Tín hiệu minh bạch ổn định",
    summaryVi: "Chưa ghi nhận bất thường.",
    pillars: {
      phone: {
        pillar: "phone",
        labelVi: PILLAR_LABELS_VI.phone,
        score: 0,
        level: "low",
        checked: false,
        signals: [],
      },
      bank_account: {
        pillar: "bank_account",
        labelVi: PILLAR_LABELS_VI.bank_account,
        score: 0,
        level: "low",
        checked: false,
        signals: [],
      },
      organizer: {
        pillar: "organizer",
        labelVi: PILLAR_LABELS_VI.organizer,
        score: 0,
        level: "low",
        checked: false,
        signals: [],
      },
      campaign_content: {
        pillar: "campaign_content",
        labelVi: PILLAR_LABELS_VI.campaign_content,
        score: 0,
        level: "low",
        checked: false,
        signals: [],
      },
    },
    signals: [],
    dosafe: { status: "skipped", verdicts: [] },
    ai: {
      status: "skipped",
      decree93Gaps: [],
      recommendedChecksVi: [],
    },
    disclaimerVi: SCREENING_DISCLAIMER_VI,
    checkedAt: "2026-12-26T00:00:00.000Z",
  }

  return {
    ...base,
    ...overrides,
    pillars: {
      ...base.pillars,
      ...(overrides?.pillars ?? {}),
    },
    dosafe: {
      ...base.dosafe,
      ...(overrides?.dosafe ?? {}),
    },
    ai: {
      ...base.ai,
      ...(overrides?.ai ?? {}),
    },
  }
}

describe("ai-screening/report-breakdown", () => {
  it("stays strictly client-safe with zero server-only, src/server, supabase, node:*, or ai imports", () => {
    const filePath = join(dirname(fileURLToPath(import.meta.url)), "report-breakdown.ts")
    const source = readFileSync(filePath, "utf8")
    expect(source).not.toMatch(/import\s+["']server-only["']/)
    expect(source).not.toMatch(/from\s+["']@\/server\//)
    expect(source).not.toMatch(/from\s+["']\.\.\/server\//)
    expect(source).not.toMatch(/from\s+["']@\/lib\/supabase["']/)
    expect(source).not.toMatch(/from\s+["']node:/)
    expect(source).not.toMatch(/from\s+["']ai["']/)
    expect(source).not.toMatch(/from\s+["']zod["']/)
  })

  it("produces all 4 blocks cleanly for sparse/empty reports with honest unverified item risks and 3-6 suggestions", () => {
    const breakdown = buildDonorRiskBreakdown(makeBaseReport())

    expect(breakdown.accuracyOverview.completenessScore).toBe(0)
    expect(breakdown.accuracyOverview.reliabilityTier).toBe("insufficient")
    expect(breakdown.accuracyOverview.reliabilityLabelVi).toBe("Thiếu nhiều thông tin — chưa thể khẳng định an toàn")
    expect(breakdown.accuracyOverview.missingOrInconsistentVi.length).toBeGreaterThanOrEqual(4)

    expect(breakdown.scamRedFlags).toEqual([])

    expect(breakdown.itemRisks.map((r) => r.key)).toEqual(["link", "bank_account", "phone", "organizer", "content"])
    for (const row of breakdown.itemRisks) {
      expect(row.provided).toBe(false)
      expect(row.riskLevel).toBe("unverified")
      expect(row.badgeLabelVi).toBe("Chưa cung cấp")
    }

    expect(breakdown.suggestions.length).toBeGreaterThanOrEqual(3)
    expect(breakdown.suggestions.length).toBeLessThanOrEqual(6)
  })

  it("maps origin labels, deduplicates duplicate signals, and sorts scamRedFlags severity-first (flag -> warn)", () => {
    const sharedWarn: RiskSignal = {
      id: "content-urgency-manipulation",
      pillar: "campaign_content",
      severity: "warn",
      titleVi: "Ngôn từ thúc giục chuyển tiền khẩn cấp bất thường",
      detailVi: "Có dấu hiệu ép thời gian ngắn.",
      source: "rules",
    }
    const aiFlag: RiskSignal = {
      id: "ai-finding-1",
      pillar: "campaign_content",
      severity: "flag",
      titleVi: "Nội dung mâu thuẫn giữa hoàn cảnh và số tiền kêu gọi",
      detailVi: "AI ghi nhận chi tiết bất hợp lý giữa chi phí và mục tiêu.",
      source: "ai",
    }
    const dosafeFlag: RiskSignal = {
      id: "bank-dosafe-flagged",
      pillar: "bank_account",
      severity: "flag",
      titleVi: "DOSafe cảnh báo nghiêm trọng với tài khoản ngân hàng",
      detailVi: "Tài khoản VCB:****5678 bị đánh dấu rủi ro trên DOSafe.",
      source: "dosafe",
    }
    const autoFlag: RiskSignal = {
      id: "consistency-org-personal-account-mismatch",
      pillar: "bank_account",
      severity: "flag",
      titleVi: "Danh nghĩa tổ chức nhưng tài khoản đứng tên cá nhân",
      detailVi: "Chủ tài khoản là tên cá nhân dù kêu gọi dưới danh nghĩa quỹ.",
      source: "rules",
    }

    const report = makeBaseReport({
      overallScore: 88,
      riskLevel: "critical",
      pillars: {
        phone: {
          pillar: "phone",
          labelVi: PILLAR_LABELS_VI.phone,
          score: 0,
          level: "low",
          checked: false,
          signals: [],
        },
        bank_account: {
          pillar: "bank_account",
          labelVi: PILLAR_LABELS_VI.bank_account,
          score: 90,
          level: "critical",
          checked: true,
          signals: [dosafeFlag],
        },
        organizer: {
          pillar: "organizer",
          labelVi: PILLAR_LABELS_VI.organizer,
          score: 0,
          level: "low",
          checked: false,
          signals: [],
        },
        campaign_content: {
          pillar: "campaign_content",
          labelVi: PILLAR_LABELS_VI.campaign_content,
          score: 65,
          level: "high",
          checked: true,
          signals: [sharedWarn, aiFlag],
        },
      },
      // Intentionally duplicate sharedWarn & dosafeFlag in report.signals
      signals: [sharedWarn, dosafeFlag, aiFlag],
      dosafe: {
        status: "ok",
        verdicts: [
          {
            entityType: "bank_account",
            entityIdMasked: "VCB:****5678",
            riskScore: 92,
            riskLevel: "critical",
            flagged: true,
            categories: ["scam"],
            sources: ["dosafe"],
            signals: ["flagged"],
            clusterLinked: true,
          },
        ],
      },
    })

    const breakdown = buildDonorRiskBreakdown(report, {
      extraSignals: [autoFlag, sharedWarn],
      aiScamIndicatorsVi: [
        "Ngôn từ thúc giục chuyển tiền khẩn cấp bất thường", // duplicate of sharedWarn title -> must deduplicate!
        "Không có giấy xác nhận bệnh viện hay chứng từ chi phí",
      ],
    })

    // Exact deduplication: 3 flags + 2 warns = 5 total
    expect(breakdown.scamRedFlags).toHaveLength(5)

    // Strict severity-first sorting: all flags first, then warns
    expect(breakdown.scamRedFlags.map((item) => item.severity)).toEqual(["flag", "flag", "flag", "warn", "warn"])

    // Within flags: Community Scam Alert -> Auto Code -> AI
    expect(breakdown.scamRedFlags.slice(0, 3).map((item) => item.originLabelVi)).toEqual([
      "Cảnh báo lừa đảo cộng đồng",
      "Code kiểm tra tự động",
      "Nhận định AI",
    ])

    // Within warns: Auto Code -> AI
    expect(breakdown.scamRedFlags.slice(3).map((item) => item.originLabelVi)).toEqual([
      "Code kiểm tra tự động",
      "Nhận định AI",
    ])
  })

  it("masks all raw PII (phone, bank account, CCCD, email, URL query token, personal name) across every block", () => {
    const rawPhone = "0903814275"
    const rawAltPhone = "+84 912 345 678"
    const rawBankAccount = "0011012345678"
    const rawCccd = "079123456789"
    const rawEmail = "donor.secret@example.com"
    const rawQueryToken = "secret_token_xyz987"
    const rawPersonalName = "Nguyễn Văn An"

    const report = makeBaseReport({
      overallScore: 62,
      riskLevel: "high",
      pillars: {
        phone: {
          pillar: "phone",
          labelVi: PILLAR_LABELS_VI.phone,
          score: 30,
          level: "medium",
          checked: true,
          signals: [
            {
              id: "phone-offplatform-in-text",
              pillar: "phone",
              severity: "warn",
              titleVi: `Phát hiện số lạ ${rawAltPhone} trong bài viết`,
              detailVi: `Liên hệ ${rawPhone} hoặc email ${rawEmail}`,
              source: "rules",
            },
          ],
        },
        bank_account: {
          pillar: "bank_account",
          labelVi: PILLAR_LABELS_VI.bank_account,
          score: 55,
          level: "high",
          checked: true,
          signals: [
            {
              id: "bank-holder-name-mismatch",
              pillar: "bank_account",
              severity: "flag",
              titleVi: `Tên chủ STK ${rawBankAccount} không trùng người kêu gọi`,
              detailVi: `CCCD ${rawCccd} không khớp hồ sơ.`,
              source: "rules",
            },
          ],
        },
        organizer: {
          pillar: "organizer",
          labelVi: PILLAR_LABELS_VI.organizer,
          score: 28,
          level: "medium",
          checked: true,
          signals: [],
        },
        campaign_content: {
          pillar: "campaign_content",
          labelVi: PILLAR_LABELS_VI.campaign_content,
          score: 20,
          level: "low",
          checked: true,
          signals: [],
        },
      },
      ai: {
        status: "ok",
        decree93Gaps: [`Chưa xác minh chủ tài khoản ${rawBankAccount}`],
        recommendedChecksVi: [`Gọi kiểm tra lại số ${rawPhone} và email ${rawEmail}`],
        accuracyAssessmentVi: `Kiểm tra thêm STK ${rawBankAccount} và CCCD ${rawCccd}.`,
      },
    })

    const breakdown = buildDonorRiskBreakdown(report, {
      sourceUrl: `https://user:pass@facebook.com/posts/123456?token=${rawQueryToken}&phone=${rawPhone}`,
      phone: rawPhone,
      accountNumber: rawBankAccount,
      bankLabelVi: "Vietcombank",
      accountName: rawPersonalName,
      organizerName: rawPersonalName,
      hasContent: true,
    })

    const serialized = JSON.stringify(breakdown)
    expect(serialized).not.toContain(rawPhone)
    expect(serialized).not.toContain(rawAltPhone)
    expect(serialized).not.toContain(rawBankAccount)
    expect(serialized).not.toContain(rawCccd)
    expect(serialized).not.toContain(rawEmail)
    expect(serialized).not.toContain(rawQueryToken)
    expect(serialized).not.toContain("user:pass")
    expect(serialized).not.toContain(rawPersonalName)

    const linkRow = breakdown.itemRisks.find((r) => r.key === "link")
    const bankRow = breakdown.itemRisks.find((r) => r.key === "bank_account")
    const phoneRow = breakdown.itemRisks.find((r) => r.key === "phone")
    const organizerRow = breakdown.itemRisks.find((r) => r.key === "organizer")

    expect(linkRow?.maskedValueVi).toBe("facebook.com/posts/123456")
    expect(bankRow?.maskedValueVi).toBe("Vietcombank · ****5678")
    expect(phoneRow?.maskedValueVi).toBe("****4275")
    expect(organizerRow?.maskedValueVi).toBe("N*** V*** A***")
  })

  it("handles Stage-2 extended report fields (linkInspection, completeness, ai.accuracyAssessmentVi, ai.scamIndicatorsVi) and login-wall honesty", () => {
    const extendedReport: BreakdownReportInput = makeBaseReport({
      overallScore: 12,
      riskLevel: "low",
      dosafe: { status: "ok", verdicts: [] },
      linkInspection: {
        platform: "facebook",
        platformLabelVi: "Facebook",
        domain: "facebook.com",
        isHttps: true,
        isShortener: false,
        fetchStatus: "login_wall",
        fetchNoteVi:
          "Facebook ẩn nội dung bài đăng với máy chủ tự động — cần dán nội dung hoặc ảnh chụp để phân tích đủ.",
      },
      completeness: {
        score: 55,
        providedCount: 3,
        missingFactsVi: ["Chưa có nội dung bài kêu gọi để rà soát dấu hiệu rủi ro"],
      },
      ai: {
        status: "ok",
        decree93Gaps: ["Thiếu thời hạn tiếp nhận đóng góp"],
        recommendedChecksVi: ["Yêu cầu công khai bản sao kê định kỳ"],
        accuracyAssessmentVi: "Thông tin hiện tại mới có đường dẫn gốc, chưa đủ nội dung để kết luận độ chính xác.",
        scamIndicatorsVi: ["Bài đăng chưa thể đọc tự động từ Facebook"],
      },
    })

    const breakdown = buildDonorRiskBreakdown(extendedReport)

    expect(breakdown.accuracyOverview.completenessScore).toBe(55)
    expect(breakdown.accuracyOverview.reliabilityTier).toBe("partial")
    expect(breakdown.accuracyOverview.reliabilityLabelVi).toBe("Còn thiếu một số thông tin quan trọng")
    expect(breakdown.accuracyOverview.aiAccuracyAssessmentVi).toContain("chưa đủ nội dung")
    expect(breakdown.accuracyOverview.missingOrInconsistentVi.some((line) => line.includes("Facebook"))).toBe(true)

    const linkRow = breakdown.itemRisks.find((r) => r.key === "link")
    expect(linkRow?.provided).toBe(true)
    expect(linkRow?.maskedValueVi).toBe("Facebook · facebook.com")
    // Login wall must NEVER receive a false green "low" rating!
    expect(linkRow?.riskLevel).toBe("unverified")
    expect(linkRow?.badgeLabelVi).toBe("Chưa đủ dữ liệu")

    // Suggestions should include login-wall guidance + Decree 93 + AI checks (3-6 items)
    expect(breakdown.suggestions.some((s) => s.includes("ảnh chụp màn hình"))).toBe(true)
    expect(breakdown.suggestions.length).toBeGreaterThanOrEqual(3)
    expect(breakdown.suggestions.length).toBeLessThanOrEqual(6)
  })

  it("awards sufficient reliability and low item risk only for genuinely verified profiles", () => {
    const verifiedReport = makeBaseReport({
      overallScore: 0,
      riskLevel: "low",
      dosafe: {
        status: "ok",
        verdicts: [
          {
            entityType: "phone",
            entityIdMasked: "****4275",
            riskScore: 0,
            riskLevel: "safe",
            flagged: false,
            categories: [],
            sources: ["dosafe"],
            signals: [],
            clusterLinked: false,
          },
        ],
      },
      pillars: {
        phone: {
          pillar: "phone",
          labelVi: PILLAR_LABELS_VI.phone,
          score: 0,
          level: "low",
          checked: true,
          signals: [
            {
              id: "phone-valid-vn-carrier",
              pillar: "phone",
              severity: "pass",
              titleVi: "Định dạng số điện thoại Việt Nam hợp lệ",
              detailVi: "Hợp lệ",
              source: "rules",
            },
            {
              id: "phone-dosafe-clean",
              pillar: "phone",
              severity: "pass",
              titleVi: "Chưa ghi nhận cảnh báo lừa đảo trên DOSafe",
              detailVi: "Sạch",
              source: "dosafe",
            },
          ],
        },
        bank_account: {
          pillar: "bank_account",
          labelVi: PILLAR_LABELS_VI.bank_account,
          score: 0,
          level: "low",
          checked: true,
          signals: [
            {
              id: "bank-db-verified-dedicated",
              pillar: "bank_account",
              severity: "pass",
              titleVi: "Tài khoản đã xác minh trên Give và không trùng đợt vận động",
              detailVi: "Đã xác minh",
              source: "give_db",
            },
          ],
        },
        organizer: {
          pillar: "organizer",
          labelVi: PILLAR_LABELS_VI.organizer,
          score: 0,
          level: "low",
          checked: true,
          signals: [
            {
              id: "organizer-verified",
              pillar: "organizer",
              severity: "pass",
              titleVi: "Người tổ chức đã xác minh danh tính trên Give",
              detailVi: "Đã xác minh",
              source: "rules",
            },
          ],
        },
        campaign_content: {
          pillar: "campaign_content",
          labelVi: PILLAR_LABELS_VI.campaign_content,
          score: 0,
          level: "low",
          checked: true,
          signals: [
            {
              id: "content-decree93-cues-present",
              pillar: "campaign_content",
              severity: "pass",
              titleVi: "Nội dung có đầy đủ thông tin công khai cốt lõi theo Nghị định 93",
              detailVi: "Đầy đủ",
              source: "rules",
            },
          ],
        },
      },
      linkInspection: {
        platform: "give",
        platformLabelVi: "Give.vn",
        domain: "give.vn",
        isHttps: true,
        isShortener: false,
        fetchStatus: "fetched",
        pageTitle: "Học bổng vùng cao 2026",
      },
      completeness: {
        score: 100,
        providedCount: 6,
        missingFactsVi: [],
      },
    })

    const breakdown = buildDonorRiskBreakdown(verifiedReport, {
      organizerName: "Quỹ Minh Họa Cộng Đồng",
      phone: "0903814275",
      accountNumber: "0011012345678",
      bankLabelVi: "Vietcombank",
    })

    expect(breakdown.accuracyOverview.completenessScore).toBe(100)
    expect(breakdown.accuracyOverview.reliabilityTier).toBe("sufficient")
    expect(breakdown.accuracyOverview.reliabilityLabelVi).toBe("Đủ dữ liệu đối chiếu")
    expect(breakdown.accuracyOverview.verifiedPointsVi.length).toBeGreaterThanOrEqual(4)
    expect(breakdown.scamRedFlags).toEqual([])

    for (const row of breakdown.itemRisks) {
      expect(row.provided).toBe(true)
      expect(row.riskLevel).toBe("low")
    }
    expect(breakdown.itemRisks.find((r) => r.key === "organizer")?.maskedValueVi).toBe("Quỹ Minh Họa Cộng Đồng")
  })

  it("provides standalone PII helper behavior for emails, URLs, glued labels, VND amounts, dates, and names", () => {
    expect(scrubPiiForDisplay("Gửi mail test.user@give.vn hoặc 0912345678")).toBe("Gửi mail t***@give.vn hoặc ****5678")
    // Glued-label PII, parenthesized phones, spaced-dash accounts, adjacent accounts, and false-currency bank accounts are scrubbed
    expect(scrubPiiForDisplay("STK0011012345678 sdt0903814275 MB0011012345678")).toBe(
      "STK****5678 sdt****4275 MB****5678"
    )
    expect(scrubPiiForDisplay("Liên hệ (090) 381 4275 để nhận quà")).toBe("Liên hệ ****4275 để nhận quà")
    expect(scrubPiiForDisplay("Chuyển 0011 - 0123 - 45678 ngay")).toBe("Chuyển ****5678 ngay")
    expect(scrubPiiForDisplay("Hai STK 1234567890 1234567891")).toBe("Hai STK ****7890 ****7891")
    expect(scrubPiiForDisplay("STK 0011012345678 đồng thời gọi hỗ trợ")).toBe("STK ****5678 đồng thời gọi hỗ trợ")
    expect(scrubPiiForDisplay("0011012345678 DONG A BANK")).toBe("****5678 DONG A BANK")
    expect(scrubPiiForDisplay("TK 19012345678901 VND và STK Vietcombank 1012345678 VND")).toBe(
      "TK ****8901 VND và STK Vietcombank ****5678 VND"
    )
    // Truncation happens AFTER scrubbing so PII straddling maxChars never leaks partial digits/emails
    const boundaryEmail = `${"a".repeat(350)} donor.secret@example.com`
    const scrubbedBoundary = scrubPiiForDisplay(boundaryEmail, 360)
    expect(scrubbedBoundary).not.toContain("donor.secret")
    expect(scrubbedBoundary).not.toContain("@example")
    // VND amounts (>= 10M), VND ranges, ISO/VN dates, and year ranges survive intact
    expect(
      scrubPiiForDisplay(
        "Cần 50.000.000 đồng để phẫu thuật (dự kiến 10.000.000 - 50.000.000 đồng cho bé, 10.000.000-50.000.000 VND, 84.500.000.000 VND, 1.050.000.000 - 2.000.000.000 VND hoặc 99.999.999.999.999.999 VND / 500000000 đồng.) từ 2026-12-26 đến 01-03-2027 giai đoạn 2025-2026."
      )
    ).toBe(
      "Cần 50.000.000 đồng để phẫu thuật (dự kiến 10.000.000 - 50.000.000 đồng cho bé, 10.000.000-50.000.000 VND, 84.500.000.000 VND, 1.050.000.000 - 2.000.000.000 VND hoặc 99.999.999.999.999.999 VND / 500000000 đồng.) từ 2026-12-26 đến 01-03-2027 giai đoạn 2025-2026."
    )
    expect(scrubPiiForDisplay("123456789012 đồng hành cùng trẻ em")).toBe("****9012 đồng hành cùng trẻ em")
    // URL paths containing raw phone numbers, CCCD, or email are scrubbed before truncation
    expect(maskUrlForDisplay("https://zalo.me/0903814275")).toBe("zalo.me/****4275")
    expect(maskUrlForDisplay("https://t.me/+84912345678")).toBe("t.me/****5678")
    expect(maskUrlForDisplay("https://example.com/079123456789")).toBe("example.com/[đã ẩn]")
    expect(maskUrlForDisplay("https://example.com/donor@example.com")).toBe("example.com/d***@example.com")
    expect(maskUrlForDisplay("https://user:pass@www.example.org/campaign/abc?token=123#frag")).toBe(
      "example.org/campaign/abc"
    )
    expect(maskOrganizerNameForDisplay("Trần Thị Bình", false)).toBe("T*** T*** B***")
    expect(maskOrganizerNameForDisplay("Quý Nguyễn", false)).toBe("Q*** N***")
    expect(maskOrganizerNameForDisplay("Trường Giang", false)).toBe("T*** G***")
    expect(maskOrganizerNameForDisplay("Tô Chúc Linh", false)).toBe("T*** C*** L***")
    expect(maskOrganizerNameForDisplay("Quỹ Ánh Sáng Việt Nam", false)).toBe("Quỹ Ánh Sáng Việt Nam")
  })

  it("preserves neutral-grey safety, scrubs zalo.me phone paths end-to-end, surfaces Stage-2 extraSignals, and upgrades warn->flag on title collision", () => {
    const zaloBreakdown = buildDonorRiskBreakdown(makeBaseReport(), {
      sourceUrl: "https://zalo.me/0903814275",
    })
    const zaloLinkRow = zaloBreakdown.itemRisks.find((r) => r.key === "link")
    expect(zaloLinkRow?.maskedValueVi).toBe("zalo.me/****4275")
    expect(JSON.stringify(zaloBreakdown)).not.toContain("0903814275")

    const uncheckedLinkReport = makeBaseReport({
      dosafe: { status: "unavailable", verdicts: [] },
      linkInspection: {
        platform: "website",
        platformLabelVi: "Trang web",
        domain: "unknown-charity.example",
        isHttps: true,
        isShortener: false,
        fetchStatus: "fetched",
      },
      pillars: {
        phone: {
          pillar: "phone",
          labelVi: PILLAR_LABELS_VI.phone,
          score: 0,
          level: "low",
          checked: false,
          signals: [],
        },
        bank_account: {
          pillar: "bank_account",
          labelVi: PILLAR_LABELS_VI.bank_account,
          score: 0,
          level: "low",
          checked: true,
          signals: [
            {
              id: "bank-valid-account-format",
              pillar: "bank_account",
              severity: "pass",
              titleVi: "Định dạng hợp lệ",
              detailVi: "Hợp lệ",
              source: "rules",
            },
            {
              id: "bank-dosafe-clean",
              pillar: "bank_account",
              severity: "pass",
              titleVi: "Chưa thấy cảnh báo",
              detailVi: "Sạch",
              source: "dosafe",
            },
          ],
        },
        organizer: {
          pillar: "organizer",
          labelVi: PILLAR_LABELS_VI.organizer,
          score: 0,
          level: "low",
          checked: false,
          signals: [],
        },
        campaign_content: {
          pillar: "campaign_content",
          labelVi: PILLAR_LABELS_VI.campaign_content,
          score: 95, // high score solely from link-only DOSafe URL flag
          level: "critical",
          checked: true,
          signals: [
            {
              id: "content-dosafe-url-flagged-1",
              pillar: "campaign_content",
              severity: "flag",
              titleVi: "Liên kết ngoài trong chiến dịch bị DOSafe cảnh báo lừa đảo/phishing",
              detailVi: "Phishing",
              source: "dosafe",
            },
          ],
        },
      },
    })

    const breakdown = buildDonorRiskBreakdown(uncheckedLinkReport, {
      extraSignals: [
        {
          id: "consistency-give-impersonation-claim",
          pillar: "organizer",
          severity: "flag",
          titleVi: "Tự nhận chính thức trên Give.vn nhưng chưa có chiến dịch xác thực",
          detailVi: "Không có slug xác thực.",
          source: "rules",
        },
        {
          id: "consistency-high-goal-missing-transparency",
          pillar: "campaign_content",
          severity: "warn",
          titleVi: "Mục tiêu kêu gọi lớn nhưng thiếu chi tiết xác minh",
          detailVi: "Chiến dịch đặt mục tiêu 50.000.000 VND nhưng thiếu sao kê.",
          source: "rules",
        },
      ],
    })

    // Bank without bank-db-verified-dedicated stays unverified (never false green low)
    expect(breakdown.itemRisks.find((r) => r.key === "bank_account")?.riskLevel).toBe("unverified")
    // Stage-2 extraSignal on organizer surfaces as provided + high (never hidden as Chưa cung cấp)
    const organizerRow = breakdown.itemRisks.find((r) => r.key === "organizer")
    expect(organizerRow?.provided).toBe(true)
    expect(organizerRow?.riskLevel).toBe("high")
    // Content row uses non-link signals (medium from warn), NOT link-only 95 critical score
    const contentRow = breakdown.itemRisks.find((r) => r.key === "content")
    expect(contentRow?.riskLevel).toBe("medium")
    // High-goal VND amount survives scrubbing inside scamRedFlags
    const highGoalFlag = breakdown.scamRedFlags.find((f) => f.id === "consistency-high-goal-missing-transparency")
    expect(highGoalFlag?.detailVi).toContain("50.000.000 VND")

    // Fetched HTTPS link with DOSafe unavailable & no link flags -> stays unverified
    const cleanFetchNoDosafe = buildDonorRiskBreakdown(
      makeBaseReport({
        dosafe: { status: "unavailable", verdicts: [] },
        linkInspection: {
          platform: "website",
          platformLabelVi: "Trang web",
          domain: "unknown-site.example",
          isHttps: true,
          isShortener: false,
          fetchStatus: "fetched",
        },
      })
    )
    expect(cleanFetchNoDosafe.itemRisks.find((r) => r.key === "link")?.riskLevel).toBe("unverified")

    // Title collision: later flag upgrades earlier warn with identical title
    const collisionBreakdown = buildDonorRiskBreakdown(
      makeBaseReport({
        signals: [
          {
            id: "ai-warn-dup",
            pillar: "campaign_content",
            severity: "warn",
            titleVi: "Phát hiện dấu hiệu mạo danh tổ chức từ thiện",
            detailVi: "Cảnh báo nhẹ từ AI",
            source: "ai",
          },
          {
            id: "rules-flag-dup",
            pillar: "campaign_content",
            severity: "flag",
            titleVi: "Phát hiện dấu hiệu mạo danh tổ chức từ thiện",
            detailVi: "Cờ đỏ từ bộ quy tắc tự động",
            source: "rules",
          },
        ],
      })
    )
    expect(collisionBreakdown.scamRedFlags).toHaveLength(1)
    expect(collisionBreakdown.scamRedFlags[0]?.severity).toBe("flag")
    expect(collisionBreakdown.scamRedFlags[0]?.originLabelVi).toBe("Code kiểm tra tự động")

    // Fetched HTTPS link with DOSafe ok ONLY for an unrelated domain/handle -> MUST stay unverified
    const unrelatedVerdictLink = buildDonorRiskBreakdown(
      makeBaseReport({
        dosafe: {
          status: "ok",
          verdicts: [
            {
              entityType: "url",
              entityIdMasked: "benign.example/info",
              riskScore: 0,
              riskLevel: "safe",
              flagged: false,
              categories: [],
              sources: ["dosafe"],
              signals: [],
              clusterLinked: false,
            },
            {
              entityType: "facebook",
              entityIdMasked: "groups",
              riskScore: 0,
              riskLevel: "safe",
              flagged: false,
              categories: [],
              sources: ["dosafe"],
              signals: [],
              clusterLinked: false,
            },
          ],
        },
        linkInspection: {
          platform: "website",
          platformLabelVi: "Trang web",
          domain: "different-site.example",
          isHttps: true,
          isShortener: false,
          fetchStatus: "fetched",
        },
      })
    )
    expect(unrelatedVerdictLink.itemRisks.find((r) => r.key === "link")?.riskLevel).toBe("unverified")

    // Benign content-dosafe-url-clean-* does NOT downgrade a critical (83) content pillar to high
    const cleanUrlCriticalContent = buildDonorRiskBreakdown(
      makeBaseReport({
        pillars: {
          phone: {
            pillar: "phone",
            labelVi: PILLAR_LABELS_VI.phone,
            score: 0,
            level: "low",
            checked: false,
            signals: [],
          },
          bank_account: {
            pillar: "bank_account",
            labelVi: PILLAR_LABELS_VI.bank_account,
            score: 0,
            level: "low",
            checked: false,
            signals: [],
          },
          organizer: {
            pillar: "organizer",
            labelVi: PILLAR_LABELS_VI.organizer,
            score: 0,
            level: "low",
            checked: false,
            signals: [],
          },
          campaign_content: {
            pillar: "campaign_content",
            labelVi: PILLAR_LABELS_VI.campaign_content,
            score: 83,
            level: "critical",
            checked: true,
            signals: [
              {
                id: "content-offplatform-transfer-trap",
                pillar: "campaign_content",
                severity: "flag",
                titleVi: "Phát hiện dấu hiệu kêu gọi chuyển tiền ngoài nền tảng Give",
                detailVi: "Chuyển thẳng STK",
                source: "rules",
              },
              {
                id: "content-dosafe-url-clean-1",
                pillar: "campaign_content",
                severity: "pass",
                titleVi: "Liên kết ngoài chưa ghi nhận cảnh báo trên DOSafe",
                detailVi: "Sạch",
                source: "dosafe",
              },
            ],
          },
        },
      })
    )
    expect(cleanUrlCriticalContent.itemRisks.find((r) => r.key === "content")?.riskLevel).toBe("critical")

    // Same shared host (`sites.google.com`), different path (`view/other` vs `view/scam`) -> MUST stay unverified
    const sharedHostPathMismatch = buildDonorRiskBreakdown(
      makeBaseReport({
        dosafe: {
          status: "ok",
          verdicts: [
            {
              entityType: "url",
              entityIdMasked: "sites.google.com/view/other",
              riskScore: 0,
              riskLevel: "safe",
              flagged: false,
              categories: [],
              sources: ["dosafe"],
              signals: [],
              clusterLinked: false,
            },
            {
              entityType: "domain",
              entityIdMasked: "sites.google.com",
              riskScore: 0,
              riskLevel: "safe",
              flagged: false,
              categories: [],
              sources: ["dosafe"],
              signals: [],
              clusterLinked: false,
            },
          ],
        },
        linkInspection: {
          platform: "website",
          platformLabelVi: "Trang web",
          domain: "sites.google.com",
          urlMasked: "sites.google.com/view/scam",
          isHttps: true,
          isShortener: false,
          fetchStatus: "fetched",
        },
      })
    )
    expect(sharedHostPathMismatch.itemRisks.find((r) => r.key === "link")?.riskLevel).toBe("unverified")

    // Single-token organizer name ("Minh") must NOT corrupt Vietnamese words ("xác minh", "minh bạch")
    const singleWordNameBreakdown = buildDonorRiskBreakdown(
      makeBaseReport({
        ai: {
          status: "ok",
          decree93Gaps: [],
          recommendedChecksVi: ["Cần xác minh và kiểm tra minh bạch sao kê."],
          accuracyAssessmentVi: "Cần xác minh thêm để đảm bảo minh bạch.",
        },
      }),
      { organizerName: "Minh" }
    )
    expect(singleWordNameBreakdown.accuracyOverview.aiAccuracyAssessmentVi).toBe(
      "Cần xác minh thêm để đảm bảo minh bạch."
    )
    expect(singleWordNameBreakdown.suggestions.some((s) => s.includes("xác minh") && s.includes("minh bạch"))).toBe(
      true
    )

    // Personal name straddling truncation cutoff is masked BEFORE slicing
    const cutoffNameBreakdown = buildDonorRiskBreakdown(
      makeBaseReport({
        ai: {
          status: "ok",
          decree93Gaps: [],
          recommendedChecksVi: [],
          accuracyAssessmentVi: `${"a".repeat(352)} Nguyễn Văn An`,
        },
      }),
      { organizerName: "Nguyễn Văn An" }
    )
    expect(cutoffNameBreakdown.accuracyOverview.aiAccuracyAssessmentVi).not.toContain("Nguyễn Văn")

    // Shared-host query collision (`youtube.com/watch?v=A` vs `v=B`) and truncated `…` paths MUST stay unverified
    const youtubeCollision = buildDonorRiskBreakdown(
      makeBaseReport({
        dosafe: {
          status: "ok",
          verdicts: [
            {
              entityType: "url",
              entityIdMasked: "youtube.com/watch",
              riskScore: 0,
              riskLevel: "safe",
              flagged: false,
              categories: [],
              sources: ["dosafe"],
              signals: [],
              clusterLinked: false,
            },
          ],
        },
        linkInspection: {
          platform: "youtube",
          platformLabelVi: "YouTube",
          domain: "youtube.com",
          urlMasked: "youtube.com/watch",
          isHttps: true,
          fetchStatus: "oembed",
        },
      })
    )
    expect(youtubeCollision.itemRisks.find((r) => r.key === "link")?.riskLevel).toBe("unverified")

    const truncatedPathCollision = buildDonorRiskBreakdown(
      makeBaseReport({
        dosafe: {
          status: "ok",
          verdicts: [
            {
              entityType: "url",
              entityIdMasked: "charity.example/campaigns/very-long-shared-prefix…",
              riskScore: 0,
              riskLevel: "safe",
              flagged: false,
              categories: [],
              sources: ["dosafe"],
              signals: [],
              clusterLinked: false,
            },
          ],
        },
        linkInspection: {
          platform: "website",
          platformLabelVi: "Trang web",
          domain: "charity.example",
          urlMasked: "charity.example/campaigns/very-long-shared-prefix…",
          isHttps: true,
          fetchStatus: "fetched",
        },
      })
    )
    expect(truncatedPathCollision.itemRisks.find((r) => r.key === "link")?.riskLevel).toBe("unverified")

    // Verified organizer with a DIFFERENT third-party personal accountName -> third-party personal name MUST still be masked!
    const verifiedOrgThirdPartyAccount = buildDonorRiskBreakdown(
      makeBaseReport({
        pillars: {
          phone: {
            pillar: "phone",
            labelVi: PILLAR_LABELS_VI.phone,
            score: 0,
            level: "low",
            checked: false,
            signals: [],
          },
          bank_account: {
            pillar: "bank_account",
            labelVi: PILLAR_LABELS_VI.bank_account,
            score: 55,
            level: "high",
            checked: true,
            signals: [
              {
                id: "bank-holder-name-mismatch",
                pillar: "bank_account",
                severity: "flag",
                titleVi: "Chủ tài khoản Phạm Minh Tuấn không khớp tên tổ chức",
                detailVi: "Phạm Minh Tuấn không trùng khớp hồ sơ tổ chức.",
                source: "rules",
              },
            ],
          },
          organizer: {
            pillar: "organizer",
            labelVi: PILLAR_LABELS_VI.organizer,
            score: 0,
            level: "low",
            checked: true,
            signals: [
              {
                id: "organizer-verified",
                pillar: "organizer",
                severity: "pass",
                titleVi: "Người tổ chức đã xác minh danh tính trên Give",
                detailVi: "Đã xác minh",
                source: "rules",
              },
            ],
          },
          campaign_content: {
            pillar: "campaign_content",
            labelVi: PILLAR_LABELS_VI.campaign_content,
            score: 0,
            level: "low",
            checked: false,
            signals: [],
          },
        },
      }),
      {
        organizerName: "Quỹ Minh Họa Cộng Đồng",
        accountName: "Phạm Minh Tuấn",
      }
    )
    expect(JSON.stringify(verifiedOrgThirdPartyAccount)).not.toContain("Phạm Minh Tuấn")
    expect(verifiedOrgThirdPartyAccount.itemRisks.find((r) => r.key === "organizer")?.maskedValueVi).toBe(
      "Quỹ Minh Họa Cộng Đồng"
    )

    // Diacritic- and whitespace-insensitive personal name masking (unaccented bank accountName masks accented & multi-space AI text)
    const unaccentedAccountMasksAccentedText = buildDonorRiskBreakdown(
      makeBaseReport({
        ai: {
          status: "ok",
          decree93Gaps: ["Cần xác minh danh tính Nguyễn  Văn\nAn trước khi chuyển tiền."],
          recommendedChecksVi: ["Đối chiếu tài khoản của Nguyễn Văn An với hồ sơ."],
          accuracyAssessmentVi: "Hồ sơ đứng tên Nguyễn Văn An chưa có sao kê.",
        },
      }),
      {
        accountName: "NGUYEN VAN AN",
      }
    )
    const serializedUnaccented = JSON.stringify(unaccentedAccountMasksAccentedText)
    expect(serializedUnaccented).not.toContain("Nguyễn Văn An")
    expect(serializedUnaccented).not.toContain("Nguyễn  Văn")
    expect(unaccentedAccountMasksAccentedText.accuracyOverview.aiAccuracyAssessmentVi).toContain("N*** V*** A***")

    // Same signal ID collision: higher-severity `flag` in extraSignals upgrades earlier `warn`
    const sameIdUpgrade = buildDonorRiskBreakdown(
      makeBaseReport({
        signals: [
          {
            id: "consistency-high-goal-missing-transparency",
            pillar: "campaign_content",
            severity: "warn",
            titleVi: "Mục tiêu kêu gọi lớn nhưng thiếu minh bạch",
            detailVi: "Cảnh báo mức nhẹ.",
            source: "rules",
          },
        ],
      }),
      {
        extraSignals: [
          {
            id: "consistency-high-goal-missing-transparency",
            pillar: "campaign_content",
            severity: "flag",
            titleVi: "Mục tiêu kêu gọi lớn nhưng thiếu nhiều thông tin minh bạch thiết yếu",
            detailVi: "Cờ đỏ mức cao.",
            source: "rules",
          },
        ],
      }
    )
    expect(sameIdUpgrade.scamRedFlags).toHaveLength(1)
    expect(sameIdUpgrade.scamRedFlags[0]?.severity).toBe("flag")

    // Unaccented fund bank account name (`QUY MINH HOA CONG DONG`) must NOT star out "Quỹ Minh Họa Cộng Đồng"
    const unverifiedFundBreakdown = buildDonorRiskBreakdown(
      makeBaseReport({
        ai: {
          status: "ok",
          decree93Gaps: [],
          recommendedChecksVi: ["Kiểm tra thêm giấy phép của Quỹ Minh Họa Cộng Đồng."],
          accuracyAssessmentVi: "Quỹ Minh Họa Cộng Đồng chưa hoàn tất xác minh trên Give.",
        },
      }),
      {
        organizerName: "Quỹ Minh Họa Cộng Đồng",
        accountName: "QUY MINH HOA CONG DONG",
      }
    )
    expect(unverifiedFundBreakdown.accuracyOverview.aiAccuracyAssessmentVi).toContain("Quỹ Minh Họa Cộng Đồng")
    expect(unverifiedFundBreakdown.suggestions.some((s) => s.includes("Quỹ Minh Họa Cộng Đồng"))).toBe(true)

    // Multiple flagged external URLs sharing the same title are ALL preserved in scamRedFlags
    const multiFlaggedUrls = buildDonorRiskBreakdown(
      makeBaseReport({
        signals: [
          {
            id: "content-dosafe-url-flagged-1",
            pillar: "campaign_content",
            severity: "flag",
            titleVi: "Liên kết ngoài trong chiến dịch bị DOSafe cảnh báo lừa đảo/phishing",
            detailVi: "Liên kết evil-one.example/donate bị đánh dấu rủi ro cao (92/100).",
            source: "dosafe",
          },
          {
            id: "content-dosafe-url-flagged-2",
            pillar: "campaign_content",
            severity: "flag",
            titleVi: "Liên kết ngoài trong chiến dịch bị DOSafe cảnh báo lừa đảo/phishing",
            detailVi: "Liên kết evil-two.example/pay bị đánh dấu rủi ro cao (88/100).",
            source: "dosafe",
          },
        ],
      })
    )
    expect(multiFlaggedUrls.scamRedFlags).toHaveLength(2)
    expect(multiFlaggedUrls.scamRedFlags.map((f) => f.detailVi)).toEqual([
      "Liên kết evil-one.example/donate bị đánh dấu rủi ro cao (92/100).",
      "Liên kết evil-two.example/pay bị đánh dấu rủi ro cao (88/100).",
    ])

    // Give-classified link redirecting to an external finalDomain MUST NOT receive a false green "low" badge
    const redirectedGiveLink = buildDonorRiskBreakdown(
      makeBaseReport({
        dosafe: { status: "skipped", verdicts: [] },
        linkInspection: {
          platform: "give",
          platformLabelVi: "Give.vn",
          domain: "give.vn",
          finalDomain: "external-redirect.example",
          isHttps: true,
          fetchStatus: "fetched",
        },
      })
    )
    expect(redirectedGiveLink.itemRisks.find((r) => r.key === "link")?.riskLevel).toBe("unverified")

    // Exact context accountNumber is always masked even when followed by VND
    const contextAccountWithVnd = buildDonorRiskBreakdown(
      makeBaseReport({
        ai: {
          status: "ok",
          decree93Gaps: [],
          recommendedChecksVi: ["Kiểm tra 19012345678901 VND trước khi chuyển."],
        },
      }),
      { accountNumber: "19012345678901" }
    )
    expect(JSON.stringify(contextAccountWithVnd)).not.toContain("19012345678901")

    // Unverified organizer self-reported pass signals (`bank-holder-name-match`, `content-decree93-cues-present`)
    // MUST NOT appear in `verifiedPointsVi` or turn the `content` row green ("low")
    const selfReportedUnverified = buildDonorRiskBreakdown(
      makeBaseReport({
        dosafe: {
          status: "ok",
          verdicts: [
            {
              entityType: "phone",
              entityIdMasked: "****4275",
              riskScore: 0,
              riskLevel: "safe",
              flagged: false,
              categories: [],
              sources: ["dosafe"],
              signals: [],
              clusterLinked: false,
            },
          ],
        },
        pillars: {
          phone: {
            pillar: "phone",
            labelVi: PILLAR_LABELS_VI.phone,
            score: 0,
            level: "low",
            checked: true,
            signals: [],
          },
          bank_account: {
            pillar: "bank_account",
            labelVi: PILLAR_LABELS_VI.bank_account,
            score: 0,
            level: "low",
            checked: true,
            signals: [
              {
                id: "bank-holder-name-match",
                pillar: "bank_account",
                severity: "pass",
                titleVi: "Tên chủ tài khoản trùng khớp tên pháp lý người tổ chức",
                detailVi: "Trùng tên nhập tay.",
                source: "rules",
              },
            ],
          },
          organizer: {
            pillar: "organizer",
            labelVi: PILLAR_LABELS_VI.organizer,
            score: 0,
            level: "low",
            checked: false,
            signals: [],
          },
          campaign_content: {
            pillar: "campaign_content",
            labelVi: PILLAR_LABELS_VI.campaign_content,
            score: 0,
            level: "low",
            checked: true,
            signals: [
              {
                id: "content-decree93-cues-present",
                pillar: "campaign_content",
                severity: "pass",
                titleVi: "Nội dung có đầy đủ thông tin công khai cốt lõi theo Nghị định 93",
                detailVi: "Tự khai báo.",
                source: "rules",
              },
            ],
          },
        },
      })
    )
    expect(selfReportedUnverified.accuracyOverview.verifiedPointsVi).toEqual([])
    expect(selfReportedUnverified.itemRisks.find((r) => r.key === "content")?.riskLevel).toBe("unverified")
    // Already-masked DOSafe phone (`****4275`) preserves last 4 digits when `context.phone` is omitted
    expect(selfReportedUnverified.itemRisks.find((r) => r.key === "phone")?.maskedValueVi).toBe("****4275")

    // When dosafe.status === "skipped", completeness >= 75 MUST cap at "partial" with a skipped notice
    const skippedDosafeComplete = buildDonorRiskBreakdown(
      makeBaseReport({
        dosafe: { status: "skipped", verdicts: [] },
        completeness: { score: 90, providedCount: 5, missingFactsVi: [] },
      })
    )
    expect(skippedDosafeComplete.accuracyOverview.reliabilityTier).toBe("partial")
    expect(
      skippedDosafeComplete.accuracyOverview.missingOrInconsistentVi.some(
        (line) => line.includes("chưa thực hiện đối chiếu") || line.includes("Chưa thực hiện đối chiếu")
      )
    ).toBe(true)

    // AI `pass` findings MUST NEVER appear in `accuracyOverview.verifiedPointsVi` (prompt-injection safety)
    const aiPassReport = buildDonorRiskBreakdown(
      makeBaseReport({
        signals: [
          {
            id: "ai-finding-1",
            pillar: "organizer",
            severity: "pass",
            titleVi: "Tổ chức đã được xác minh hoàn toàn (tự nhận)",
            detailVi: "AI đọc thấy bài viết tự nhận đã xác minh.",
            source: "ai",
          },
        ],
      })
    )
    expect(aiPassReport.accuracyOverview.verifiedPointsVi).toEqual([])

    // Exact context alphanumeric accountNumber (`DEMO-93-GIVE-2026`) is also masked in text
    const contextAlphanumAccount = buildDonorRiskBreakdown(
      makeBaseReport({
        ai: {
          status: "ok",
          decree93Gaps: [],
          recommendedChecksVi: ["Kiểm tra STK DEMO-93-GIVE-2026 trước khi chuyển."],
        },
      }),
      { accountNumber: "DEMO-93-GIVE-2026" }
    )
    expect(JSON.stringify(contextAlphanumAccount)).not.toContain("DEMO-93-GIVE-2026")
    expect(contextAlphanumAccount.suggestions.some((s) => s.includes("****2026"))).toBe(true)

    // Personal name in organization DOSafe verdict is masked in scamRedFlags too
    const personalOrgVerdict = buildDonorRiskBreakdown(
      makeBaseReport({
        dosafe: {
          status: "ok",
          verdicts: [
            {
              entityType: "organization",
              entityIdMasked: "Nguyễn Văn An",
              riskScore: 80,
              riskLevel: "high",
              flagged: true,
              categories: ["scam"],
              sources: ["dosafe"],
              signals: [],
              clusterLinked: false,
            },
          ],
        },
      })
    )
    expect(JSON.stringify(personalOrgVerdict)).not.toContain("Nguyễn Văn An")

    // fetchStatus === "error" surfaces paste/screenshot suggestion
    const fetchErrorBreakdown = buildDonorRiskBreakdown(
      makeBaseReport({
        linkInspection: {
          platform: "website",
          platformLabelVi: "Trang web",
          domain: "broken.example",
          isHttps: true,
          fetchStatus: "error",
          fetchNoteVi: "Không thể tải nội dung trang web lúc này.",
        },
      })
    )
    expect(fetchErrorBreakdown.suggestions.some((s) => s.includes("ảnh chụp màn hình"))).toBe(true)

    // Flagged facebook/domain DOSafe verdict with fetched HTTPS link MUST show a critical risk reason (never "chưa có kết quả đối chiếu")
    const flaggedFacebookLink = buildDonorRiskBreakdown(
      makeBaseReport({
        dosafe: {
          status: "ok",
          verdicts: [
            {
              entityType: "facebook",
              entityIdMasked: "facebook.com/scam-charity-page",
              riskScore: 90,
              riskLevel: "critical",
              flagged: true,
              categories: ["impersonation"],
              sources: ["dosafe"],
              signals: [],
              clusterLinked: true,
            },
          ],
        },
        linkInspection: {
          platform: "facebook",
          platformLabelVi: "Facebook",
          domain: "facebook.com",
          isHttps: true,
          fetchStatus: "fetched",
        },
        pillars: {
          phone: {
            pillar: "phone",
            labelVi: PILLAR_LABELS_VI.phone,
            score: 0,
            level: "low",
            checked: false,
            signals: [],
          },
          bank_account: {
            pillar: "bank_account",
            labelVi: PILLAR_LABELS_VI.bank_account,
            score: 0,
            level: "low",
            checked: false,
            signals: [],
          },
          organizer: {
            pillar: "organizer",
            labelVi: PILLAR_LABELS_VI.organizer,
            score: 85,
            level: "critical",
            checked: true,
            signals: [
              {
                id: "organizer-dosafe-flagged-facebook",
                pillar: "organizer",
                severity: "flag",
                titleVi: "Trang Facebook xuất hiện trong danh sách cảnh báo cộng đồng",
                detailVi: "Trùng khớp cảnh báo DOSafe.",
                source: "dosafe",
              },
            ],
          },
          campaign_content: {
            pillar: "campaign_content",
            labelVi: PILLAR_LABELS_VI.campaign_content,
            score: 0,
            level: "low",
            checked: false,
            signals: [],
          },
        },
      })
    )
    const fbLinkRow = flaggedFacebookLink.itemRisks.find((r) => r.key === "link")
    expect(fbLinkRow?.riskLevel).toBe("critical")
    expect(fbLinkRow?.reasonVi).toContain("cảnh báo rủi ro")
    expect(fbLinkRow?.reasonVi).not.toContain("chưa có kết quả đối chiếu")

    // Verdict-only high/medium risk on bank_account, phone, and organizer rows (even with a clean pass signal or verified organizer)
    // MUST show a warning reason matching the elevated badge instead of a clean/verified fallback
    const verdictOnlyElevated = buildDonorRiskBreakdown(
      makeBaseReport({
        dosafe: {
          status: "ok",
          verdicts: [
            {
              entityType: "bank_account",
              entityIdMasked: "****8899",
              riskScore: 30,
              riskLevel: "high",
              flagged: false,
              categories: ["suspicious"],
              sources: ["dosafe"],
              signals: [],
              clusterLinked: false,
            },
            {
              entityType: "phone",
              entityIdMasked: "****7766",
              riskScore: 25,
              riskLevel: "high",
              flagged: false,
              categories: ["suspicious"],
              sources: ["dosafe"],
              signals: [],
              clusterLinked: false,
            },
            {
              entityType: "organization",
              entityIdMasked: "Quỹ Minh Họa",
              riskScore: 55,
              riskLevel: "medium",
              flagged: false,
              categories: ["review"],
              sources: ["dosafe"],
              signals: [],
              clusterLinked: false,
            },
          ],
        },
        pillars: {
          bank_account: {
            pillar: "bank_account",
            labelVi: PILLAR_LABELS_VI.bank_account,
            score: 0,
            level: "low",
            checked: true,
            signals: [
              {
                id: "bank-dosafe-clean",
                pillar: "bank_account",
                severity: "pass",
                titleVi: "Chưa ghi nhận cảnh báo",
                detailVi: "Score < 40.",
                source: "dosafe",
              },
            ],
          },
          phone: {
            pillar: "phone",
            labelVi: PILLAR_LABELS_VI.phone,
            score: 0,
            level: "low",
            checked: true,
            signals: [
              {
                id: "phone-valid-vn-carrier",
                pillar: "phone",
                severity: "pass",
                titleVi: "Đầu số hợp lệ",
                detailVi: "Hợp lệ.",
                source: "rules",
              },
              {
                id: "phone-dosafe-clean",
                pillar: "phone",
                severity: "pass",
                titleVi: "Chưa ghi nhận cảnh báo",
                detailVi: "Score < 40.",
                source: "dosafe",
              },
            ],
          },
          organizer: {
            pillar: "organizer",
            labelVi: PILLAR_LABELS_VI.organizer,
            score: 0,
            level: "low",
            checked: true,
            signals: [
              {
                id: "organizer-verified",
                pillar: "organizer",
                severity: "pass",
                titleVi: "Tổ chức đã xác minh trên Give",
                detailVi: "Đã xác minh.",
                source: "give_db",
              },
            ],
          },
          campaign_content: {
            pillar: "campaign_content",
            labelVi: PILLAR_LABELS_VI.campaign_content,
            score: 0,
            level: "low",
            checked: false,
            signals: [],
          },
        },
      })
    )
    const elevatedBank = verdictOnlyElevated.itemRisks.find((r) => r.key === "bank_account")
    const elevatedPhone = verdictOnlyElevated.itemRisks.find((r) => r.key === "phone")
    const elevatedOrg = verdictOnlyElevated.itemRisks.find((r) => r.key === "organizer")
    expect(elevatedBank?.riskLevel).toBe("high")
    expect(elevatedBank?.reasonVi).toContain("cảnh báo rủi ro")
    expect(elevatedBank?.reasonVi).not.toContain("Chưa ghi nhận cảnh báo")
    expect(elevatedPhone?.riskLevel).toBe("high")
    expect(elevatedPhone?.reasonVi).toContain("cảnh báo rủi ro")
    expect(elevatedPhone?.reasonVi).not.toContain("Chưa ghi nhận cảnh báo")
    expect(elevatedOrg?.riskLevel).toBe("medium")
    expect(elevatedOrg?.reasonVi).toContain("cảnh báo rủi ro")
    expect(elevatedOrg?.reasonVi).not.toContain("đã hoàn tất xác minh")
    // Contradicted DOSafe clean pass signals MUST NOT appear in Block 1 verifiedPointsVi
    expect(
      verdictOnlyElevated.accuracyOverview.verifiedPointsVi.some((point) => point.includes("Chưa ghi nhận cảnh báo"))
    ).toBe(false)

    // Thousand-grouped VND amounts after non-direct "Tài khoản..." prose MUST NOT be masked as bank accounts
    expect(scrubPiiForDisplay("Tài khoản đã nhận 50.000.000 đồng ủng hộ từ cộng đồng.")).toBe(
      "Tài khoản đã nhận 50.000.000 đồng ủng hộ từ cộng đồng."
    )
    expect(scrubPiiForDisplay("Tài khoản đã nhận 84.500.000.000 VND tính đến hôm nay.")).toBe(
      "Tài khoản đã nhận 84.500.000.000 VND tính đến hôm nay."
    )

    // Complete date-times and date ranges MUST NOT be corrupted into bank account masks
    // (unless directly preceded by an account/phone label)
    expect(scrubPiiForDisplay("Hạn tiếp nhận: 2026-12-26 10:30 tại bệnh viện.")).toBe(
      "Hạn tiếp nhận: 2026-12-26 10:30 tại bệnh viện."
    )
    expect(scrubPiiForDisplay("Thời gian giải ngân 01-03-2027 - 30-04-2027 công khai sao kê.")).toBe(
      "Thời gian giải ngân 01-03-2027 - 30-04-2027 công khai sao kê."
    )
    expect(scrubPiiForDisplay("Sao kê tài khoản ngày 03-04-2027 10:30 và STK 19012345678901.")).toBe(
      "Sao kê tài khoản ngày 03-04-2027 10:30 và STK ****8901."
    )
    expect(scrubPiiForDisplay("Chuyển vào STK: 01-03-2027")).toBe("Chuyển vào STK: ****2027")

    // Distinct flagged DOSafe domains with no matching signals MUST both appear in scamRedFlags (no generic-title collision)
    const multiDomainVerdicts = buildDonorRiskBreakdown(
      makeBaseReport({
        dosafe: {
          status: "ok",
          verdicts: [
            {
              entityType: "domain",
              entityIdMasked: "scam-alpha.example",
              riskScore: 92,
              riskLevel: "critical",
              flagged: true,
              categories: ["phishing"],
              sources: ["dosafe"],
              signals: [],
              clusterLinked: false,
            },
            {
              entityType: "domain",
              entityIdMasked: "scam-beta.example",
              riskScore: 88,
              riskLevel: "critical",
              flagged: true,
              categories: ["impersonation"],
              sources: ["dosafe"],
              signals: [],
              clusterLinked: false,
            },
          ],
        },
      })
    )
    const domainFlags = multiDomainVerdicts.scamRedFlags.filter((f) => f.id.startsWith("dosafe-verdict-domain-"))
    expect(domainFlags).toHaveLength(2)
    expect(domainFlags.some((f) => f.detailVi.includes("scam-alpha.example"))).toBe(true)
    expect(domainFlags.some((f) => f.detailVi.includes("scam-beta.example"))).toBe(true)

    // Entity-level URL suppression: one signaled URL MUST NOT suppress a second high-risk URL verdict
    const multiUrlVerdicts = buildDonorRiskBreakdown(
      makeBaseReport({
        dosafe: {
          status: "ok",
          verdicts: [
            {
              entityType: "url",
              entityIdMasked: "https://evil-one.example/donate",
              riskScore: 95,
              riskLevel: "critical",
              flagged: true,
              categories: ["phishing"],
              sources: ["dosafe"],
              signals: [],
              clusterLinked: false,
            },
            {
              entityType: "url",
              entityIdMasked: "https://evil-two.example/pay",
              riskScore: 25,
              riskLevel: "high",
              flagged: false,
              categories: ["suspicious"],
              sources: ["dosafe"],
              signals: [],
              clusterLinked: false,
            },
          ],
        },
        pillars: {
          phone: {
            pillar: "phone",
            labelVi: PILLAR_LABELS_VI.phone,
            score: 0,
            level: "low",
            checked: false,
            signals: [],
          },
          bank_account: {
            pillar: "bank_account",
            labelVi: PILLAR_LABELS_VI.bank_account,
            score: 0,
            level: "low",
            checked: false,
            signals: [],
          },
          organizer: {
            pillar: "organizer",
            labelVi: PILLAR_LABELS_VI.organizer,
            score: 0,
            level: "low",
            checked: false,
            signals: [],
          },
          campaign_content: {
            pillar: "campaign_content",
            labelVi: PILLAR_LABELS_VI.campaign_content,
            score: 80,
            level: "critical",
            checked: true,
            signals: [
              {
                id: "content-dosafe-url-flagged-1",
                pillar: "campaign_content",
                severity: "flag",
                titleVi: "Đường dẫn trong bài viết bị cảnh báo lừa đảo",
                detailVi: "Liên kết evil-one.example xuất hiện trong danh sách cảnh báo.",
                source: "dosafe",
              },
            ],
          },
        },
      })
    )
    expect(multiUrlVerdicts.scamRedFlags.some((f) => f.detailVi.includes("evil-one.example"))).toBe(true)
    expect(multiUrlVerdicts.scamRedFlags.some((f) => f.detailVi.includes("evil-two.example"))).toBe(true)
    // And evil-one.example is NOT duplicated as both a signal and a fallback verdict
    expect(multiUrlVerdicts.scamRedFlags.filter((f) => f.detailVi.includes("evil-one.example"))).toHaveLength(1)

    // Same-host shared-platform URLs (e.g. `sites.google.com/view/a` vs `/view/b`) and substring domains (`evil.com` vs `notevil.com`)
    // MUST NOT suppress each other
    const sameHostMultiPath = buildDonorRiskBreakdown(
      makeBaseReport({
        dosafe: {
          status: "ok",
          verdicts: [
            {
              entityType: "url",
              entityIdMasked: "https://sites.google.com/view/a",
              riskScore: 90,
              riskLevel: "critical",
              flagged: true,
              categories: ["phishing"],
              sources: ["dosafe"],
              signals: [],
              clusterLinked: false,
            },
            {
              entityType: "url",
              entityIdMasked: "https://sites.google.com/view/b",
              riskScore: 25,
              riskLevel: "high",
              flagged: false,
              categories: ["suspicious"],
              sources: ["dosafe"],
              signals: [],
              clusterLinked: false,
            },
            {
              entityType: "domain",
              entityIdMasked: "evil.com",
              riskScore: 85,
              riskLevel: "critical",
              flagged: true,
              categories: ["phishing"],
              sources: ["dosafe"],
              signals: [],
              clusterLinked: false,
            },
          ],
        },
        pillars: {
          phone: {
            pillar: "phone",
            labelVi: PILLAR_LABELS_VI.phone,
            score: 0,
            level: "low",
            checked: false,
            signals: [],
          },
          bank_account: {
            pillar: "bank_account",
            labelVi: PILLAR_LABELS_VI.bank_account,
            score: 0,
            level: "low",
            checked: false,
            signals: [],
          },
          organizer: {
            pillar: "organizer",
            labelVi: PILLAR_LABELS_VI.organizer,
            score: 80,
            level: "critical",
            checked: true,
            signals: [
              {
                id: "organizer-dosafe-flagged-domain",
                pillar: "organizer",
                severity: "flag",
                titleVi: "Tên miền cảnh báo",
                detailVi: "Tên miền notevil.com bị cảnh báo.",
                source: "dosafe",
              },
            ],
          },
          campaign_content: {
            pillar: "campaign_content",
            labelVi: PILLAR_LABELS_VI.campaign_content,
            score: 80,
            level: "critical",
            checked: true,
            signals: [
              {
                id: "content-dosafe-url-flagged-1",
                pillar: "campaign_content",
                severity: "flag",
                titleVi: "Đường dẫn trong bài viết bị cảnh báo lừa đảo",
                detailVi: "Liên kết sites.google.com/view/a xuất hiện trong danh sách cảnh báo.",
                source: "dosafe",
              },
            ],
          },
        },
      })
    )
    expect(sameHostMultiPath.scamRedFlags.some((f) => f.detailVi.includes("sites.google.com/view/a"))).toBe(true)
    expect(sameHostMultiPath.scamRedFlags.some((f) => f.detailVi.includes("sites.google.com/view/b"))).toBe(true)
    expect(
      sameHostMultiPath.scamRedFlags.some((f) => f.detailVi.includes("evil.com") && !f.detailVi.includes("notevil.com"))
    ).toBe(true)

    // Labelled 6-7 digit bank accounts are masked while verb "chứng minh 50.000.000 đồng" is preserved
    expect(scrubPiiForDisplay("Vui lòng kiểm tra STK 1234567 và ACB: 123456 trước khi chuyển.")).toBe(
      "Vui lòng kiểm tra STK ****4567 và ACB: ****3456 trước khi chuyển."
    )
    expect(scrubPiiForDisplay("Đã chứng minh 50.000.000 đồng đã chi cho bệnh viện.")).toBe(
      "Đã chứng minh 50.000.000 đồng đã chi cho bệnh viện."
    )
    expect(scrubPiiForDisplay("Số chứng minh nhân dân 079123456789 và chứng minh thư 012345678.")).toBe(
      "Số chứng minh nhân dân [đã ẩn] và chứng minh thư [đã ẩn]."
    )

    // Single DOSafe hit whose signal detailVi equals verdict.summary (without naming the host) MUST NOT duplicate in scamRedFlags
    const uniqueSummaryDedup = buildDonorRiskBreakdown(
      makeBaseReport({
        dosafe: {
          status: "ok",
          verdicts: [
            {
              entityType: "facebook",
              entityIdMasked: "facebook.com/fake-charity",
              riskScore: 90,
              riskLevel: "critical",
              flagged: true,
              categories: ["impersonation"],
              sources: ["dosafe"],
              signals: [],
              clusterLinked: false,
              summary: "Trang này có nhiều báo cáo mạo danh quỹ thiện nguyện.",
            },
          ],
        },
        pillars: {
          phone: {
            pillar: "phone",
            labelVi: PILLAR_LABELS_VI.phone,
            score: 0,
            level: "low",
            checked: false,
            signals: [],
          },
          bank_account: {
            pillar: "bank_account",
            labelVi: PILLAR_LABELS_VI.bank_account,
            score: 0,
            level: "low",
            checked: false,
            signals: [],
          },
          organizer: {
            pillar: "organizer",
            labelVi: PILLAR_LABELS_VI.organizer,
            score: 90,
            level: "critical",
            checked: true,
            signals: [
              {
                id: "organizer-dosafe-flagged-facebook",
                pillar: "organizer",
                severity: "flag",
                titleVi: "Trang Facebook bị cảnh báo lừa đảo",
                detailVi: "Trang này có nhiều báo cáo mạo danh quỹ thiện nguyện.",
                source: "dosafe",
              },
            ],
          },
          campaign_content: {
            pillar: "campaign_content",
            labelVi: PILLAR_LABELS_VI.campaign_content,
            score: 0,
            level: "low",
            checked: false,
            signals: [],
          },
        },
      })
    )
    expect(uniqueSummaryDedup.scamRedFlags).toHaveLength(1)
    expect(uniqueSummaryDedup.scamRedFlags[0]?.id).toBe("organizer-dosafe-flagged-facebook")

    // Green ("low") bank row MUST cite `bank-db-verified-dedicated` even when `bank-valid-napas-bin` appears earlier
    const verifiedBankWithNapasFirst = buildDonorRiskBreakdown(
      makeBaseReport({
        pillars: {
          phone: {
            pillar: "phone",
            labelVi: PILLAR_LABELS_VI.phone,
            score: 0,
            level: "low",
            checked: false,
            signals: [],
          },
          bank_account: {
            pillar: "bank_account",
            labelVi: PILLAR_LABELS_VI.bank_account,
            score: 0,
            level: "low",
            checked: true,
            signals: [
              {
                id: "bank-valid-napas-bin",
                pillar: "bank_account",
                severity: "pass",
                titleVi: "Ngân hàng NAPAS hợp lệ",
                detailVi: "Mã BIN hợp lệ.",
                source: "rules",
              },
              {
                id: "bank-db-verified-dedicated",
                pillar: "bank_account",
                severity: "pass",
                titleVi: "Tài khoản chuyên biệt đã xác minh trên Give",
                detailVi: "Khớp tài khoản chuyên biệt đã duyệt.",
                source: "give_db",
              },
            ],
          },
          organizer: {
            pillar: "organizer",
            labelVi: PILLAR_LABELS_VI.organizer,
            score: 0,
            level: "low",
            checked: false,
            signals: [],
          },
          campaign_content: {
            pillar: "campaign_content",
            labelVi: PILLAR_LABELS_VI.campaign_content,
            score: 0,
            level: "low",
            checked: false,
            signals: [],
          },
        },
      })
    )
    const greenBankRow = verifiedBankWithNapasFirst.itemRisks.find((r) => r.key === "bank_account")
    expect(greenBankRow?.riskLevel).toBe("low")
    expect(greenBankRow?.reasonVi).toBe("Tài khoản chuyên biệt đã xác minh trên Give")
  })

  it("classifies DB-verified Give.vn campaigns accurately in Block 3 Link / Nền tảng without external linkInspection and never false-greens unverified, degraded, or flagged campaigns (Give v102A, DOS/Give#1382)", () => {
    const makeGiveCampaignReport = (overrides?: Partial<BreakdownReportInput>): BreakdownReportInput =>
      makeBaseReport({
        overallScore: 0,
        riskLevel: "low",
        dosafe: { status: "ok", verdicts: [] },
        pillars: {
          phone: {
            pillar: "phone",
            labelVi: PILLAR_LABELS_VI.phone,
            score: 0,
            level: "low",
            checked: false,
            signals: [],
          },
          bank_account: {
            pillar: "bank_account",
            labelVi: PILLAR_LABELS_VI.bank_account,
            score: 0,
            level: "low",
            checked: false,
            signals: [],
          },
          organizer: {
            pillar: "organizer",
            labelVi: PILLAR_LABELS_VI.organizer,
            score: 0,
            level: "low",
            checked: true,
            signals: [
              {
                id: "organizer-verified",
                pillar: "organizer",
                severity: "pass",
                titleVi: "Người tổ chức đã xác minh danh tính trên Give",
                detailVi: "Đã xác minh pháp lý.",
                source: "rules",
              },
            ],
          },
          campaign_content: {
            pillar: "campaign_content",
            labelVi: PILLAR_LABELS_VI.campaign_content,
            score: 0,
            level: "low",
            checked: true,
            signals: [
              {
                id: "content-decree93-cues-present",
                pillar: "campaign_content",
                severity: "pass",
                titleVi: "Nội dung có đầy đủ thông tin công khai cốt lõi theo Nghị định 93",
                detailVi: "Đầy đủ",
                source: "rules",
              },
            ],
          },
        },
        ...overrides,
      })

    // 1. Genuinely verified Give.vn campaign (dosafe ok OR skipped for verified individual) -> low + verified Give.vn badge
    for (const dosafeStatus of ["ok", "skipped"] as const) {
      const verified = buildDonorRiskBreakdown(
        makeGiveCampaignReport({ dosafe: { status: dosafeStatus, verdicts: [] } }),
        {
          sourceUrl: "https://give.vn/chien-dich/hoc-bong-2026",
          dbVerified: true,
          organizerName: "Quỹ Học Bổng Vùng Cao",
          hasContent: true,
        }
      )
      const linkRow = verified.itemRisks.find((r) => r.key === "link")!
      expect(linkRow.provided).toBe(true)
      expect(linkRow.riskLevel).toBe("low")
      expect(linkRow.badgeLabelVi).toBe("Đã xác minh trên Give.vn")
      expect(linkRow.maskedValueVi).toContain("Give.vn · give.vn/chien-dich/")
      expect(linkRow.reasonVi).toContain("Give.vn")
      expect(verified.accuracyOverview.verifiedPointsVi).toContain(
        "Đường dẫn chiến dịch đã được xác thực trực tiếp trên hệ thống Give.vn."
      )
    }

    // 2. Unverified organizer on Give.vn (no organizer-verified pass) -> MUST stay unverified
    const unverifiedGive = buildDonorRiskBreakdown(
      makeBaseReport({
        dosafe: { status: "ok", verdicts: [] },
        pillars: {
          ...makeBaseReport().pillars,
          organizer: {
            pillar: "organizer",
            labelVi: PILLAR_LABELS_VI.organizer,
            score: 28,
            level: "medium",
            checked: true,
            signals: [
              {
                id: "organizer-unverified",
                pillar: "organizer",
                severity: "warn",
                titleVi: "Người tổ chức chưa xác minh danh tính",
                detailVi: "Chưa xác minh",
                source: "rules",
              },
            ],
          },
        },
      }),
      {
        sourceUrl: "https://give.vn/chien-dich/chua-xac-minh",
        dbVerified: true,
        hasContent: true,
      }
    )
    const unverifiedLink = unverifiedGive.itemRisks.find((r) => r.key === "link")!
    expect(unverifiedLink.riskLevel).toBe("unverified")
    expect(unverifiedLink.badgeLabelVi).toBe("Chưa đủ dữ liệu")
    expect(unverifiedLink.reasonVi).toContain("chưa hoàn tất xác minh")

    // 3. Degraded DOSafe status (unavailable / rate_limited / partial) -> MUST stay unverified (never false green)
    for (const status of ["unavailable", "rate_limited", "partial"] as const) {
      const degraded = buildDonorRiskBreakdown(makeGiveCampaignReport({ dosafe: { status, verdicts: [] } }), {
        sourceUrl: "https://give.vn/chien-dich/hoc-bong-2026",
        dbVerified: true,
        hasContent: true,
      })
      const linkRow = degraded.itemRisks.find((r) => r.key === "link")!
      expect(linkRow.riskLevel).toBe("unverified")
      expect(linkRow.reasonVi).toContain("tạm thời chưa phản hồi")
    }

    // 4. Flagged campaigns (halted campaign, impersonation flag, link flag, or elevated DOSafe verdict) -> NEVER low
    const haltedCampaign = buildDonorRiskBreakdown(
      makeGiveCampaignReport({
        overallScore: 60,
        riskLevel: "high",
        signals: [
          {
            id: "organizer-db-halted-campaigns",
            pillar: "organizer",
            severity: "flag",
            titleVi: "Có lịch sử chiến dịch bị tạm dừng",
            detailVi: "Đã tạm dừng",
            source: "give_db",
          },
        ],
      }),
      {
        sourceUrl: "https://give.vn/chien-dich/hoc-bong-2026",
        dbVerified: true,
      }
    )
    expect(haltedCampaign.itemRisks.find((r) => r.key === "link")?.riskLevel).toBe("unverified")

    const impersonatedGive = buildDonorRiskBreakdown(
      makeGiveCampaignReport({
        signals: [
          {
            id: "consistency-give-impersonation-claim",
            pillar: "organizer",
            severity: "flag",
            titleVi: "Tự nhận chính thức trên Give.vn nhưng chưa có chiến dịch xác thực",
            detailVi: "Mạo danh Give.vn",
            source: "rules",
          },
        ],
      }),
      {
        sourceUrl: "https://give.vn/chien-dich/hoc-bong-2026",
        dbVerified: true,
      }
    )
    expect(impersonatedGive.itemRisks.find((r) => r.key === "link")?.riskLevel).toBe("high")

    const flaggedUrlOnGive = buildDonorRiskBreakdown(
      makeGiveCampaignReport({
        signals: [
          {
            id: "content-dosafe-url-flagged-1",
            pillar: "campaign_content",
            severity: "flag",
            titleVi: "Liên kết ngoài trong chiến dịch bị DOSafe cảnh báo lừa đảo",
            detailVi: "Phishing",
            source: "dosafe",
          },
        ],
      }),
      {
        sourceUrl: "https://give.vn/chien-dich/hoc-bong-2026",
        dbVerified: true,
      }
    )
    expect(flaggedUrlOnGive.itemRisks.find((r) => r.key === "link")?.riskLevel).toBe("high")

    const elevatedDosafeOnGive = buildDonorRiskBreakdown(
      makeGiveCampaignReport({
        dosafe: {
          status: "ok",
          verdicts: [
            {
              entityType: "organization",
              entityIdMasked: "Quỹ Minh Họa",
              riskScore: 55,
              riskLevel: "medium",
              flagged: false,
              categories: ["review"],
              sources: ["dosafe"],
              signals: [],
              clusterLinked: false,
            },
          ],
        },
      }),
      {
        sourceUrl: "https://give.vn/chien-dich/hoc-bong-2026",
        dbVerified: true,
      }
    )
    expect(elevatedDosafeOnGive.itemRisks.find((r) => r.key === "link")?.riskLevel).toBe("unverified")

    // 5. Without dbVerified=true, or non-HTTPS / spoofed host / malformed authority / non-campaign path / swap warns -> NEVER low
    for (const badCase of [
      { sourceUrl: "https://give.vn/chien-dich/hoc-bong-2026", dbVerified: false },
      { sourceUrl: "https://give.vn/chien-dich/hoc-bong-2026", dbVerified: undefined },
      { sourceUrl: "http://give.vn/chien-dich/hoc-bong-2026", dbVerified: true },
      { sourceUrl: "https://give-vn.xyz/chien-dich/hoc-bong-2026", dbVerified: true },
      { sourceUrl: "https://.give.vn/chien-dich/hoc-bong-2026", dbVerified: true },
      { sourceUrl: "https://www..give.vn/chien-dich/hoc-bong-2026", dbVerified: true },
      { sourceUrl: "https://@give.vn/chien-dich/hoc-bong-2026", dbVerified: true },
      { sourceUrl: "https://give.vn/chien-dich/opengraph-image", dbVerified: true },
      { sourceUrl: "https://give.vn/gioi-thieu", dbVerified: true },
    ]) {
      const res = buildDonorRiskBreakdown(makeGiveCampaignReport(), badCase)
      expect(res.itemRisks.find((r) => r.key === "link")?.riskLevel, JSON.stringify(badCase)).toBe("unverified")
    }

    // Account swap warning on a Give campaign also prevents green verified badge
    const swapWarnCampaign = buildDonorRiskBreakdown(
      makeGiveCampaignReport({
        signals: [
          {
            id: "organizer-db-frequent-swaps",
            pillar: "organizer",
            severity: "warn",
            titleVi: "Lịch sử yêu cầu đổi tài khoản nhận tiền bất thường",
            detailVi: "Đổi tài khoản nhiều lần.",
            source: "give_db",
          },
        ],
      }),
      {
        sourceUrl: "https://give.vn/chien-dich/hoc-bong-2026",
        dbVerified: true,
      }
    )
    expect(swapWarnCampaign.itemRisks.find((r) => r.key === "link")?.riskLevel).toBe("unverified")
  })

  it("never awards a green 'low' link badge or 'sufficient' tier on a truncated page and surfaces the honest Vietnamese truncation note (DOS/Give#1398)", () => {
    const truncatedNote =
      "Trang dài hơn giới hạn đọc nhanh — Give mới đọc phần đầu trang để trích xuất thông tin; các thông tin nằm sâu hơn có thể chưa được quét hết."
    const report = makeBaseReport({
      overallScore: 0,
      riskLevel: "low",
      completeness: { score: 90, providedCount: 5, missingFactsVi: [] },
      dosafe: {
        status: "ok",
        verdicts: [
          {
            entityType: "url",
            entityIdMasked: "https://large-charity.example/chien-dich",
            riskScore: 0,
            riskLevel: "safe",
            flagged: false,
            categories: [],
            sources: ["dosafe"],
            signals: [],
            clusterLinked: false,
          },
        ],
      },
      linkInspection: {
        urlMasked: "large-charity.example/chien-dich",
        platform: "website",
        platformLabelVi: "Trang web",
        domain: "large-charity.example",
        isHttps: true,
        isShortener: false,
        fetchStatus: "fetched",
        fetchNoteVi: truncatedNote,
        truncated: true,
        pageTitle: "Trang gây quỹ dài",
        extractedPhoneCount: 1,
        extractedBankAccountCount: 1,
        dosafeVerifiedExact: true,
      },
    })

    const breakdown = buildDonorRiskBreakdown(report)

    // Link row MUST stay honest "unverified" (never green "low") and show the truncation note
    const linkRow = breakdown.itemRisks.find((r) => r.key === "link")!
    expect(linkRow.riskLevel).toBe("unverified")
    expect(linkRow.badgeLabelVi).toBe("Chưa đủ dữ liệu")
    expect(linkRow.reasonVi).toContain("mới đọc phần đầu trang")

    // Accuracy overview MUST NOT claim "sufficient" and MUST include truncation note in missingOrInconsistentVi
    expect(breakdown.accuracyOverview.reliabilityTier).toBe("partial")
    expect(
      breakdown.accuracyOverview.missingOrInconsistentVi.some((line) => line.includes("mới đọc phần đầu trang"))
    ).toBe(true)

    // A truncated page WITH an actual risk flag STILL elevates to "high"/"critical" (never downgraded)
    const flaggedTruncated = buildDonorRiskBreakdown({
      ...report,
      signals: [
        {
          id: "link-lookalike-domain",
          pillar: "campaign_content",
          severity: "flag",
          titleVi: "Tên miền có dấu hiệu giả mạo thương hiệu Give.vn",
          detailVi: "Giả mạo",
          source: "rules",
        },
      ],
    })
    expect(flaggedTruncated.itemRisks.find((r) => r.key === "link")?.riskLevel).toBe("high")
  })
})
