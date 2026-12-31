import { readFileSync } from "node:fs"
import { resolve } from "node:path"

import { describe, expect, it } from "vitest"

import { containsGvCode } from "./give-share-origin"
import {
  buildOrganizerShareCaption,
  cleanDanglingPunctuation,
  ORGANIZER_PROFILE_SHARE_CAPTION_COPY_LABEL,
  ORGANIZER_PROFILE_SHARE_CAPTION_TOAST_LABEL,
  ORGANIZER_REPORT_SHARE_CAPTION_COPY_LABEL,
  ORGANIZER_REPORT_SHARE_CAPTION_TOAST_LABEL,
  ORGANIZER_SHARE_CAPTION_CANONICAL_ORIGIN,
  ORGANIZER_SHARE_CAPTION_VERIFY_LINE,
  sanitizeOrganizerShareHandle,
  scrubOrganizerShareDisplayName,
  SPOOFED_VERIFIED_CLAIM_RE,
} from "./organizer-share-caption"
import { detectTextPiiKinds } from "./pii-guard"

const BANNED_JARGON_PATTERNS: readonly RegExp[] = [
  /\bNAPAS\b/i,
  /\bBIN\b/,
  /DOSafe/i,
  /Tingee/i,
  /DOS\s*Claw/i,
  /\bAER\b/,
  /bốn mắt/i,
  /4 lớp/i,
  /gemini-/i,
  /Đăng nhập bằng DOS\.Me/i,
  /0%\s*giữ\s*(?:hộ\s*)?tiền/i,
  /\b(?:supabase|vercel|payos|prisma|graphql)\b/i,
]

const TAX_CLAIM_PATTERNS: readonly RegExp[] = [
  /miễn thuế/i,
  /khấu trừ thuế/i,
  /giảm trừ thuế/i,
  /biên lai thuế/i,
  /chứng từ thuế/i,
  /hóa đơn thuế/i,
]

describe("organizer-share-caption module boundaries (Give v111B, DOS/Give#1503)", () => {
  it("stays strictly client-safe with zero server-only, Node, Supabase, or AI SDK imports", () => {
    const source = readFileSync(resolve(__dirname, "./organizer-share-caption.ts"), "utf8")
    expect(source).not.toMatch(
      /["']server-only["']|from\s+["']node:|from\s+["']@\/server\/|from\s+["']@\/lib\/supabase|from\s+["']ai["']/
    )
    expect(ORGANIZER_SHARE_CAPTION_CANONICAL_ORIGIN).toBe("https://give.vn")
    expect(ORGANIZER_PROFILE_SHARE_CAPTION_COPY_LABEL).toBe("Chép tóm tắt hồ sơ Zalo / FB")
    expect(ORGANIZER_PROFILE_SHARE_CAPTION_TOAST_LABEL).toBe("tóm tắt hồ sơ gửi Zalo / Facebook")
    expect(ORGANIZER_REPORT_SHARE_CAPTION_COPY_LABEL).toBe("Chép tóm tắt hồ sơ minh bạch A4")
    expect(ORGANIZER_REPORT_SHARE_CAPTION_TOAST_LABEL).toBe("tóm tắt hồ sơ minh bạch A4 gửi Zalo / Facebook")
    expect(ORGANIZER_SHARE_CAPTION_VERIFY_LINE).toBe("Kiểm tra độ tin cậy tại give.vn/kiem-tra")
  })
})

describe("buildOrganizerShareCaption (Give v111B, DOS/Give#1503)", () => {
  it("formats a verified profile summary with exact VND totals, 100% explained when fully explained, canonical /u/[handle], and /kiem-tra loop", () => {
    const caption = buildOrganizerShareCaption({
      displayName: "Quỹ Bản Mây",
      handle: "quy-ban-may",
      isVerified: true,
      publicCampaignCount: 3,
      liveCampaignCount: 1,
      completedCampaignCount: 2,
      publishedImpactReportCount: 2,
      totalVerifiedRaisedVnd: 125_000_000,
      totalDisbursedVnd: 80_000_000,
      totalUnexplainedOutCount: 0,
      totalUnexplainedOutVnd: 0,
      disbursementsExplainedPercent: 100,
      excludedNonVndCampaignCount: 0,
      isTruncated: false,
      limit: 100,
      variant: "profile",
      origin: "https://give.vn",
    })

    expect(caption).not.toBeNull()
    const lines = caption!.split("\n")
    expect(lines).toHaveLength(5)
    expect(lines[0]).toBe('Hồ sơ minh bạch: "Quỹ Bản Mây" (Đã xác minh) trên Give')
    expect(lines[1]).toBe("Danh mục: 3 chiến dịch công khai (1 đang gây quỹ · 2 đã hoàn thành) · 2 báo cáo tổng kết")
    expect(lines[2]).toBe("Tổng nhận qua sao kê: 125.000.000 ₫ · Đã giải ngân: 80.000.000 ₫ · Giải trình chi: 100%")
    expect(lines[3]).toContain("0% phí nền tảng · Give không giữ tiền")
    expect(lines[3]).toContain("https://give.vn/u/quy-ban-may")
    expect(lines[3]).not.toContain("/report")
    expect(lines[4]).toBe(ORGANIZER_SHARE_CAPTION_VERIFY_LINE)

    expect(caption).not.toContain("\u00a0")
    expect(caption).not.toContain("Lưu ý")
    expect(detectTextPiiKinds(caption!)).toEqual([])
    expect(containsGvCode(caption!)).toBe(false)
    for (const pattern of [...BANNED_JARGON_PATTERNS, ...TAX_CLAIM_PATTERNS]) {
      expect(caption).not.toMatch(pattern)
    }
  })

  it("formats a report variant linking to /u/[handle]/report and supports exact BigInt VND amounts above MAX_SAFE_INTEGER", () => {
    const caption = buildOrganizerShareCaption({
      displayName: "Quỹ Thiện Nguyện Miền Trung",
      handle: "quy-mien-trung",
      isVerified: false,
      publicCampaignCount: 4,
      liveCampaignCount: 0,
      completedCampaignCount: 4,
      publishedImpactReportCount: 3,
      totalVerifiedRaisedVnd: "9007199254740993",
      totalDisbursedVnd: 9_007_199_254_740_991n,
      totalUnexplainedOutCount: 0,
      totalUnexplainedOutVnd: 0n,
      disbursementsExplainedPercent: 100,
      variant: "report",
      origin: "https://beta.give.vn",
    })

    expect(caption).not.toBeNull()
    expect(caption!.split("\n")[0]).toBe('Hồ sơ minh bạch A4 (NĐ 93): "Quỹ Thiện Nguyện Miền Trung" trên Give')
    expect(caption).not.toContain("Đã xác minh")
    expect(caption).toContain("Tổng nhận qua sao kê: 9.007.199.254.740.993 ₫")
    expect(caption).toContain("Đã giải ngân: 9.007.199.254.740.991 ₫")
    expect(caption).toContain("https://beta.give.vn/u/quy-mien-trung/report")
    expect(caption).toContain("0% phí nền tảng · Give không giữ tiền")
    expect(caption).toContain(ORGANIZER_SHARE_CAPTION_VERIFY_LINE)
    expect(detectTextPiiKinds(caption!)).toEqual([])
    expect(containsGvCode(caption!)).toBe(false)
  })

  it("caps explained % at <= 99% and appends a neutral caveat whenever totalUnexplainedOutCount > 0 or totalUnexplainedOutVnd > 0", () => {
    const withCountAndVnd = buildOrganizerShareCaption({
      displayName: "Quỹ Bản Mây",
      handle: "quy-ban-may",
      publicCampaignCount: 2,
      totalVerifiedRaisedVnd: 100_000_000,
      totalDisbursedVnd: 80_000_000,
      totalUnexplainedOutCount: 2,
      totalUnexplainedOutVnd: 10_000,
      disbursementsExplainedPercent: 100,
      variant: "profile",
    })
    expect(withCountAndVnd).not.toBeNull()
    expect(withCountAndVnd).toContain("Giải trình chi: 99%")
    expect(withCountAndVnd).not.toContain("100%")
    expect(withCountAndVnd).toContain("Lưu ý: còn 2 khoản chi chưa giải trình (10.000 ₫).")

    const countOnly = buildOrganizerShareCaption({
      displayName: "Quỹ Bản Mây",
      handle: "quy-ban-may",
      publicCampaignCount: 2,
      totalVerifiedRaisedVnd: 50_000_000,
      totalDisbursedVnd: 50_000_000,
      totalUnexplainedOutCount: 1,
      totalUnexplainedOutVnd: 0,
      disbursementsExplainedPercent: 100,
      variant: "profile",
    })
    expect(countOnly).toContain("Giải trình chi: 99%")
    expect(countOnly).not.toContain("100%")
    expect(countOnly).toContain("Lưu ý: còn 1 khoản chi chưa giải trình công khai.")

    const amountOnly = buildOrganizerShareCaption({
      displayName: "Quỹ Bản Mây",
      handle: "quy-ban-may",
      publicCampaignCount: 2,
      totalVerifiedRaisedVnd: 50_000_000,
      totalDisbursedVnd: 50_000_000,
      totalUnexplainedOutCount: 0,
      totalUnexplainedOutVnd: 1n,
      variant: "report",
    })
    expect(amountOnly).toContain("Giải trình chi: 99%")
    expect(amountOnly).not.toContain("100%")
    expect(amountOnly).toContain("Lưu ý: còn 1 ₫ tiền chi chưa giải trình công khai.")

    // Caller-inflated explainedPercent never overrides actual ledger ratio (20% actual).
    const inflatedCaller = buildOrganizerShareCaption({
      displayName: "Quỹ Bản Mây",
      handle: "quy-ban-may",
      publicCampaignCount: 1,
      totalVerifiedRaisedVnd: 1_000_000,
      totalDisbursedVnd: 1_000_000,
      totalUnexplainedOutCount: 1,
      totalUnexplainedOutVnd: 800_000,
      disbursementsExplainedPercent: 100,
      variant: "profile",
    })
    expect(inflatedCaller).toContain("Giải trình chi: 20%")
    expect(inflatedCaller).not.toContain("99%")
    expect(inflatedCaller).not.toContain("100%")

    // Malformed caller percentages (NaN, Infinity, < 0, > 100) return null (omit explained %) rather than falling back to 100%.
    for (const badPercent of [-10, 150, Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) {
      const cap = buildOrganizerShareCaption({
        displayName: "Quỹ Bản Mây",
        handle: "quy-ban-may",
        publicCampaignCount: 1,
        totalVerifiedRaisedVnd: 1_000_000,
        totalDisbursedVnd: 1_000_000,
        totalUnexplainedOutCount: 0,
        totalUnexplainedOutVnd: 0,
        disbursementsExplainedPercent: badPercent,
        variant: "profile",
      })
      expect(cap, String(badPercent)).not.toBeNull()
      expect(cap, String(badPercent)).not.toContain("Giải trình chi:")
      expect(cap, String(badPercent)).not.toContain("100%")
    }

    const overPercentNoDisbursed = buildOrganizerShareCaption({
      displayName: "Quỹ Bản Mây",
      handle: "quy-ban-may",
      publicCampaignCount: 1,
      disbursementsExplainedPercent: 150,
      variant: "profile",
    })
    expect(overPercentNoDisbursed).not.toContain("Giải trình chi:")

    // Omitting disbursementsExplainedPercent with omitted/null/malformed unexplained inputs never fabricates 100% (DOS/Give#1513).
    const basePortfolio = {
      displayName: "Quỹ Bản Mây",
      handle: "quy-ban-may",
      publicCampaignCount: 1,
      totalVerifiedRaisedVnd: 1_000_000,
      totalDisbursedVnd: 1_000_000,
      variant: "profile" as const,
    }
    for (const [label, partial] of [
      ["both-omitted", {}],
      ["count-only", { totalUnexplainedOutCount: 0 }],
      ["vnd-only", { totalUnexplainedOutVnd: 0n }],
      ["both-null", { totalUnexplainedOutCount: null, totalUnexplainedOutVnd: null }],
      ["count-zero-vnd-null", { totalUnexplainedOutCount: 0, totalUnexplainedOutVnd: null }],
      ["count-null-vnd-zero", { totalUnexplainedOutCount: null, totalUnexplainedOutVnd: 0n }],
      ["malformed-vnd", { totalUnexplainedOutCount: 0, totalUnexplainedOutVnd: -1 }],
      ["malformed-count", { totalUnexplainedOutCount: -1, totalUnexplainedOutVnd: 0 }],
    ] as const) {
      const cap = buildOrganizerShareCaption({ ...basePortfolio, ...partial })
      expect(cap, label).not.toBeNull()
      expect(cap, label).not.toContain("Giải trình chi:")
      expect(cap, label).not.toContain("100%")
    }

    // Explicitly providing both unexplained inputs as 0 allows computed 100% fallback when percent is undefined.
    const explicitZeroFallback = buildOrganizerShareCaption({
      ...basePortfolio,
      totalUnexplainedOutCount: 0,
      totalUnexplainedOutVnd: 0n,
    })
    expect(explicitZeroFallback).toContain("Giải trình chi: 100%")

    // Fractional unexplained count (0.5 -> 1) and malformed unexplained amount fail closed (never 100%).
    const fractionalCount = buildOrganizerShareCaption({
      displayName: "Quỹ Bản Mây",
      handle: "quy-ban-may",
      publicCampaignCount: 1,
      totalVerifiedRaisedVnd: 1_000_000,
      totalDisbursedVnd: 1_000_000,
      totalUnexplainedOutCount: 0.5,
      disbursementsExplainedPercent: 100,
      variant: "profile",
    })
    expect(fractionalCount).toContain("Giải trình chi: 99%")
    expect(fractionalCount).not.toContain("100%")
    expect(fractionalCount).toContain("Lưu ý: còn 1 khoản chi chưa giải trình công khai.")

    const malformedUnexplained = buildOrganizerShareCaption({
      displayName: "Quỹ Bản Mây",
      handle: "quy-ban-may",
      publicCampaignCount: 1,
      totalVerifiedRaisedVnd: 1_000_000,
      totalDisbursedVnd: 1_000_000,
      totalUnexplainedOutVnd: -500,
      disbursementsExplainedPercent: 100,
      variant: "report",
    })
    expect(malformedUnexplained).toContain("Giải trình chi: 99%")
    expect(malformedUnexplained).not.toContain("100%")
    expect(malformedUnexplained).toContain(
      "Lưu ý: có khoản chi chưa giải trình cần đối chiếu trực tiếp trên hồ sơ công khai."
    )
  })

  it("appends accurate truncation caveats for profile vs report and non-VND exclusion caveats (including malformed counts)", () => {
    const truncatedMixed = buildOrganizerShareCaption({
      displayName: "Quỹ Bản Mây",
      handle: "quy-ban-may",
      publicCampaignCount: 95,
      liveCampaignCount: 5,
      completedCampaignCount: 95,
      totalVerifiedRaisedVnd: 500_000_000,
      totalDisbursedVnd: 400_000_000,
      totalUnexplainedOutCount: 0,
      totalUnexplainedOutVnd: 0,
      disbursementsExplainedPercent: 100,
      excludedNonVndCampaignCount: 2,
      isTruncated: true,
      limit: 100,
      variant: "profile",
    })
    expect(truncatedMixed).not.toBeNull()
    // Clamps completed so live + completed never exceeds publicCampaignCount.
    expect(truncatedMixed).toContain("Danh mục: 95 chiến dịch công khai (5 đang gây quỹ · 90 đã hoàn thành)")
    expect(truncatedMixed).toContain("Lưu ý: tổng số liệu VND chưa gồm 2 chiến dịch dùng đơn vị ngoài VND.")
    // Profile variant uses scan-cap wording ("có thể chưa gồm") because profile has no lookahead row.
    expect(truncatedMixed).toContain(
      "Lưu ý phạm vi: giới hạn quét 100 chiến dịch gần nhất; có thể chưa gồm các chiến dịch cũ hơn."
    )

    // Report truncation with limit 1,000 uses exact dossier lookahead phrasing.
    const reportTruncated = buildOrganizerShareCaption({
      displayName: "Quỹ Bản Mây",
      handle: "quy-ban-may",
      publicCampaignCount: 1_000,
      totalVerifiedRaisedVnd: 1_000_000_000,
      totalDisbursedVnd: 900_000_000,
      disbursementsExplainedPercent: 100,
      isTruncated: true,
      limit: 1_000,
      variant: "report",
    })
    expect(reportTruncated).toContain(
      "Lưu ý phạm vi: mới tổng hợp 1.000 chiến dịch công khai gần nhất (chưa gồm các chiến dịch cũ hơn)."
    )

    // Truncated without limit falls back to plain-Vietnamese phrasing without technical jargon.
    const truncatedNoLimit = buildOrganizerShareCaption({
      displayName: "Quỹ Bản Mây",
      handle: "quy-ban-may",
      publicCampaignCount: 100,
      isTruncated: true,
      variant: "profile",
    })
    expect(truncatedNoLimit).toContain("mới tổng hợp nhóm chiến dịch gần nhất; có thể chưa gồm các chiến dịch cũ hơn.")

    // All public campaigns non-VND: avoids misleading 0 ₫ VND totals.
    const allNonVnd = buildOrganizerShareCaption({
      displayName: "Quỹ Học Bổng Quốc Tế",
      handle: "quy-hoc-bong-quoc-te",
      publicCampaignCount: 2,
      liveCampaignCount: 2,
      totalVerifiedRaisedVnd: 0,
      totalDisbursedVnd: 0,
      disbursementsExplainedPercent: null,
      excludedNonVndCampaignCount: 2,
      variant: "profile",
    })
    expect(allNonVnd).not.toBeNull()
    expect(allNonVnd).not.toContain("₫")
    expect(allNonVnd).toContain(
      "Lưu ý: 2 chiến dịch dùng đơn vị ngoài VND không cộng vào tổng VND; xem chi tiết trực tiếp trên sao kê từng chiến dịch."
    )

    // Malformed non-nullish excludedNonVndCampaignCount fails closed with a neutral caveat.
    for (const badExcluded of [Number.NaN, -1, Number.POSITIVE_INFINITY]) {
      const uncertainNonVnd = buildOrganizerShareCaption({
        displayName: "Quỹ Bản Mây",
        handle: "quy-ban-may",
        publicCampaignCount: 2,
        totalVerifiedRaisedVnd: 50_000_000,
        excludedNonVndCampaignCount: badExcluded,
        variant: "profile",
      })
      expect(uncertainNonVnd, String(badExcluded)).toContain(
        "Lưu ý: danh mục có thể gồm chiến dịch dùng đơn vị ngoài VND không cộng vào tổng VND"
      )
    }
  })

  it("handles zero public campaigns, contradictory caveats, and zero disbursed VND honestly without misleading 0% or 100%", () => {
    const emptyPortfolio = buildOrganizerShareCaption({
      displayName: "Quỹ Mới Thành Lập",
      handle: "quy-moi",
      publicCampaignCount: 0,
      liveCampaignCount: 0,
      completedCampaignCount: 0,
      publishedImpactReportCount: 0,
      totalVerifiedRaisedVnd: 0,
      totalDisbursedVnd: 0,
      disbursementsExplainedPercent: null,
      variant: "profile",
    })
    expect(emptyPortfolio).not.toBeNull()
    expect(emptyPortfolio).toContain("Hiện chưa có chiến dịch công khai nào trong danh mục.")
    expect(emptyPortfolio).not.toContain("Giải trình chi:")
    expect(emptyPortfolio).not.toContain("0 ₫")

    // Contradictory empty count with non-VND caveat does not print the empty-portfolio sentence.
    const contradictoryEmpty = buildOrganizerShareCaption({
      displayName: "Quỹ Bản Mây",
      handle: "quy-ban-may",
      publicCampaignCount: 0,
      excludedNonVndCampaignCount: 1,
      variant: "profile",
    })
    expect(contradictoryEmpty).not.toContain("Hiện chưa có chiến dịch công khai nào")
    expect(contradictoryEmpty).toContain("Lưu ý: tổng số liệu VND chưa gồm 1 chiến dịch dùng đơn vị ngoài VND.")

    const zeroDisbursed = buildOrganizerShareCaption({
      displayName: "Quỹ Bản Mây",
      handle: "quy-ban-may",
      publicCampaignCount: 1,
      liveCampaignCount: 1,
      totalVerifiedRaisedVnd: 10_000_000,
      totalDisbursedVnd: 0,
      disbursementsExplainedPercent: 100,
      variant: "profile",
    })
    expect(zeroDisbursed).toContain("Tổng nhận qua sao kê: 10.000.000 ₫ · Đã giải ngân: 0 ₫")
    expect(zeroDisbursed).not.toContain("Giải trình chi:")
  })

  it("scrubs PII, GV codes, raw URLs, vendor jargon, and spoofed/homoglyph/duplicate verification claims from displayName while preserving benign names", () => {
    expect(scrubOrganizerShareDisplayName("Quỹ Bé BIN")).toBe("Quỹ Bé BIN")
    expect(scrubOrganizerShareDisplayName("Quỹ ABC (Đã xác minh)")).toBe("Quỹ ABC")
    expect(scrubOrganizerShareDisplayName("Quỹ ABC (da xac minh)")).toBe("Quỹ ABC")
    expect(scrubOrganizerShareDisplayName("Quỹ ABC (Ðã xác minh)")).toBe("Quỹ ABC")
    expect(scrubOrganizerShareDisplayName("Quỹ ABC (Đã xác-minh)")).toBe("Quỹ ABC")
    expect(scrubOrganizerShareDisplayName("Quỹ ABC (Đã_xác_minh)")).toBe("Quỹ ABC")
    expect(scrubOrganizerShareDisplayName("Quỹ ABC (Đã được xác minh)")).toBe("Quỹ ABC")
    expect(scrubOrganizerShareDisplayName("Quỹ ABC (Đã xác thực)")).toBe("Quỹ ABC")
    expect(scrubOrganizerShareDisplayName("Quỹ ABC (Đã xác minh - Give)")).toBe("Quỹ ABC ( - Give)")

    // Verified organizer with "(Đã xác minh)" in displayName gets single badge (no duplicate).
    const verifiedNoDup = buildOrganizerShareCaption({
      displayName: "Quỹ ABC (Đã xác minh)",
      handle: "quy-abc",
      isVerified: true,
      publicCampaignCount: 1,
      variant: "profile",
    })
    expect(verifiedNoDup!.split("\n")[0]).toBe('Hồ sơ minh bạch: "Quỹ ABC" (Đã xác minh) trên Give')

    const scrubbed = buildOrganizerShareCaption({
      displayName:
        'Quỹ Bản Mây (Ðã được xác thực) - SĐT 0912345678, organizer@example.com, CCCD 001203045678, STK 19034567890123, GVABCDEFG, GV-DEMO-AB12, https://evil.example, T"in"gee NAPAS DOSafe',
      handle: "quy-ban-may",
      isVerified: false,
      publicCampaignCount: 2,
      totalVerifiedRaisedVnd: 5_000_000,
      variant: "profile",
      origin: "https://give-git-dev-metados.vercel.app",
    })

    expect(scrubbed).not.toBeNull()
    expect(scrubbed!.split("\n")[0]).toBe('Hồ sơ minh bạch: "Quỹ Bản Mây" trên Give')
    expect(scrubbed).toContain("https://give.vn/u/quy-ban-may")
    expect(scrubbed).not.toContain("Đã xác minh")
    expect(scrubbed).not.toContain("xác thực")
    expect(scrubbed).not.toContain("vercel.app")
    expect(scrubbed).not.toContain("0912345678")
    expect(scrubbed).not.toContain("organizer@example.com")
    expect(scrubbed).not.toContain("001203045678")
    expect(scrubbed).not.toContain("19034567890123")
    expect(scrubbed).not.toContain("GVABCDEFG")
    expect(scrubbed).not.toContain("GV-DEMO-AB12")
    expect(detectTextPiiKinds(scrubbed!)).toEqual([])
    expect(containsGvCode(scrubbed!)).toBe(false)
    for (const pattern of [...BANNED_JARGON_PATTERNS, ...TAX_CLAIM_PATTERNS]) {
      expect(scrubbed).not.toMatch(pattern)
    }

    // PII-only displayName falls back cleanly to generic wording without leaking any PII.
    const piiOnly = buildOrganizerShareCaption({
      displayName: "0912345678 organizer@example.com GVABCDEFG",
      handle: "quy-ban-may",
      isVerified: true,
      publicCampaignCount: 1,
      variant: "report",
    })
    expect(piiOnly).not.toBeNull()
    expect(piiOnly!.split("\n")[0]).toBe("Hồ sơ minh bạch A4 (NĐ 93) người tổ chức (Đã xác minh) trên Give")
    expect(detectTextPiiKinds(piiOnly!)).toEqual([])
    expect(containsGvCode(piiOnly!)).toBe(false)
  })

  it("allows benign dated/year-range handles, canonicalizes mixed-case handles, sanitizes origins, and fails closed on invalid, reserved, whitespace, PII, glued-label, or GV handles", () => {
    expect(sanitizeOrganizerShareHandle("quy-hoc-bong-2025-2026")).toBe("quy-hoc-bong-2025-2026")
    expect(sanitizeOrganizerShareHandle("su-kien-2026-12-30")).toBe("su-kien-2026-12-30")
    expect(sanitizeOrganizerShareHandle("quy-01-05-2026")).toBe("quy-01-05-2026")
    expect(sanitizeOrganizerShareHandle("Quy-Ban-May")).toBe("quy-ban-may")

    for (const benignHandle of ["quy-hoc-bong-2025-2026", "su-kien-2026-12-30", "quy-01-05-2026"]) {
      for (const variant of ["profile", "report"] as const) {
        const cap = buildOrganizerShareCaption({
          displayName: "Quỹ Bản Mây",
          handle: benignHandle,
          publicCampaignCount: 1,
          variant,
        })
        expect(cap, `${benignHandle}:${variant}`).not.toBeNull()
        expect(cap, `${benignHandle}:${variant}`).toContain(
          variant === "report" ? `https://give.vn/u/${benignHandle}/report` : `https://give.vn/u/${benignHandle}`
        )
        expect(detectTextPiiKinds(cap!), `${benignHandle}:${variant}`).toEqual([])
        expect(containsGvCode(cap!), `${benignHandle}:${variant}`).toBe(false)
      }
    }

    // Untrusted / PII / GV origins fall back strictly to https://give.vn.
    for (const badOrigin of [
      "http://give.vn",
      "https://evil.com",
      "https://0912345678.give.vn",
      "https://gvabcdefg.give.vn",
      "https://give-git-dev-metados.vercel.app",
    ]) {
      const cap = buildOrganizerShareCaption({
        displayName: "Quỹ Bản Mây",
        handle: "quy-ban-may",
        variant: "profile",
        origin: badOrigin,
      })
      expect(cap, badOrigin).toContain("https://give.vn/u/quy-ban-may")
    }

    // Fail-closed for blank displayName or invalid variant.
    expect(buildOrganizerShareCaption({ displayName: "   ", handle: "quy-ban-may", variant: "profile" })).toBeNull()
    expect(
      buildOrganizerShareCaption({
        displayName: "Quỹ Bản Mây",
        handle: "quy-ban-may",
        variant: "invalid" as unknown as "profile",
      })
    ).toBeNull()

    // Fail-closed for invalid, reserved, whitespace, PII, glued-label PII, or GV handles.
    for (const badHandle of [
      "",
      "   ",
      " quy-ban-may ",
      "quy ban may",
      "ab",
      "a".repeat(41),
      "admin",
      "give",
      "report",
      "../admin",
      "quy--ban-may",
      "quy_ban_may",
      "0912345678",
      "quy-0912345678",
      "quy0912345678",
      "quy-001203045678",
      "quy-19034567890123",
      "1903-4567-8901-23",
      "quy-0912-345-678",
      "stk-2025-2026",
      "quystk-2025-2026",
      "quysotk-2025-2026",
      "quystk-01-05-2026",
      "sdt-01-05-2026",
      "lien-he-2025-2026",
      "quy-lien-he-01-05-2026",
      "lh-2025-2026",
      "quy-lh-01-05-2026",
      "quy-gvabcdefg",
      "gv-demo-ab12",
      "quy-gv23456789",
    ]) {
      expect(sanitizeOrganizerShareHandle(badHandle), badHandle).toBeNull()
      expect(
        buildOrganizerShareCaption({ displayName: "Quỹ Bản Mây", handle: badHandle, variant: "profile" }),
        badHandle
      ).toBeNull()
      expect(
        buildOrganizerShareCaption({ displayName: "Quỹ Bản Mây", handle: badHandle, variant: "report" }),
        badHandle
      ).toBeNull()
    }
  })

  it("exports SPOOFED_VERIFIED_CLAIM_RE matching accented, homoglyph, and parenthesized verification claims (DOS/Give#1578)", () => {
    expect(SPOOFED_VERIFIED_CLAIM_RE).toBeInstanceOf(RegExp)
    const clean = (input: string) => input.replace(SPOOFED_VERIFIED_CLAIM_RE, "").trim()
    expect(clean("Quỹ A (Đã xác minh)")).toBe("Quỹ A")
    expect(clean("Quỹ B Ðã xác-thực")).toBe("Quỹ B")
    expect(clean("Quỹ C đã được xác minh")).toBe("Quỹ C")
    expect(clean("Quỹ Ánh Dương")).toBe("Quỹ Ánh Dương")
  })

  it("exports cleanDanglingPunctuation for stripping empty brackets and edge separators (DOS/Give#1600)", () => {
    expect(cleanDanglingPunctuation("Quỹ Bản Mây ()")).toBe("Quỹ Bản Mây")
    expect(cleanDanglingPunctuation(" - ( ) Quỹ A , . - ")).toBe("Quỹ A,.")
  })
})
