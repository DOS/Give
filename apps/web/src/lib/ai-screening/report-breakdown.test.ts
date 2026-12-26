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

  it("provides standalone PII helper behavior for emails, URLs, and names", () => {
    expect(scrubPiiForDisplay("Gửi mail test.user@give.vn hoặc 0912345678")).toBe("Gửi mail t***@give.vn hoặc ****5678")
    expect(maskUrlForDisplay("https://user:pass@www.example.org/campaign/abc?token=123#frag")).toBe(
      "example.org/campaign/abc"
    )
    expect(maskOrganizerNameForDisplay("Trần Thị Bình", false)).toBe("T*** T*** B***")
    expect(maskOrganizerNameForDisplay("Quý Nguyễn", false)).toBe("Q*** N***")
    expect(maskOrganizerNameForDisplay("Trường Giang", false)).toBe("T*** G***")
    expect(maskOrganizerNameForDisplay("Quỹ Ánh Sáng Việt Nam", false)).toBe("Quỹ Ánh Sáng Việt Nam")
  })
})
