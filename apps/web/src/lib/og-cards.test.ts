import { afterEach, describe, expect, it, vi } from "vitest"

import { PUBLIC_COVER_CACHE } from "./cover-route"
import {
  buildAboutOgCardModel,
  buildAiCheckerOgCardModel,
  buildAssistantOgCardModel,
  buildBudgetPlannerOgCardModel,
  buildCampaignDiscoveryOgCardModel,
  buildCategoriesIndexOgCardModel,
  buildCategoryHubOgCardModel,
  buildCsrProposalOgCardModel,
  buildDecree93OgCardModel,
  buildDemoOgCardModel,
  buildEnterpriseCsrOgCardModel,
  buildHomeOgCardModel,
  buildOrganizerDirectoryOgCardModel,
  buildOrganizerLandingOgCardModel,
  buildOrganizerOgCardModel,
  buildOrganizersLandingOgCardModel,
  buildPosterStudioOgCardModel,
  buildPublicGuideDetailOgCardModel,
  buildPublicGuidesOgCardModel,
  buildSponsorLandingOgCardModel,
  buildStatementCheckerOgCardModel,
  buildStatementVerifierOgCardModel,
  buildTransparencyOgCardModel,
  countVisiblePrelaunchCampaigns,
  hasCompletePublicTotals,
  isValidOgOrganizerHandle,
  loadOgFonts,
  ogImageHeaders,
  ogNotFoundResponse,
  renderBrandOgCard,
  sanitizeOgText,
  type OgOrganizerProfileInput,
} from "./og-cards"
import type { OrganizerScorecard } from "./organizer-scorecard"
import { detectTextPiiKinds } from "./pii-guard"
import type { PlatformStats } from "./platform-stats"
import { PUBLIC_GUIDES, type PublicGuide } from "./public-guides"

function platformStatsFixture(overrides: Partial<PlatformStats> = {}): PlatformStats {
  return {
    publicCampaignCount: 12,
    liveCampaignCount: 5,
    giveCampaignCount: 8,
    backCampaignCount: 4,
    totalVerifiedInflowVnd: 1_250_000_000,
    totalDisbursedVnd: 800_000_000,
    totalExplainedOutVnd: 800_000_000,
    totalUnexplainedOutCount: 0,
    disbursementsExplainedPercent: 100,
    totalSupportersCount: 420,
    totalBackersCount: 110,
    totalContributorsCount: 530,
    excludedNonVndCampaignCount: 0,
    isTruncated: false,
    ...overrides,
  }
}

function organizerProfileFixture(overrides: Partial<OgOrganizerProfileInput> = {}): OgOrganizerProfileInput {
  return {
    handle: "quy-ban-may",
    display_name: "Quỹ Bản Mây",
    kind: "organization",
    verification_status: "verified",
    bio: "Xây trường cho trẻ em vùng cao Tây Bắc.",
    created_at: "2026-10-01T00:00:00Z",
    ...overrides,
  }
}

function scorecardFixture(overrides: Partial<OrganizerScorecard> = {}): OrganizerScorecard {
  return {
    publicCampaignCount: 4,
    liveCampaignCount: 2,
    completedCampaignCount: 2,
    totalVerifiedRaisedVnd: 320_000_000,
    totalDisbursedVnd: 200_000_000,
    totalExplainedOutVnd: 200_000_000,
    totalUnexplainedOutCount: 0,
    disbursementsExplainedPercent: 100,
    publishedImpactReportCount: 1,
    excludedNonVndCampaignCount: 0,
    isTruncated: false,
    ...overrides,
  }
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe("og-cards shared helpers & bundled local fonts (DOS/Give#396)", () => {
  it("loads bundled local Be Vietnam Pro TTF fonts from disk with zero network fetches", async () => {
    const fetchSpy = vi.fn(() => {
      throw new Error("SSRF violation: fetch must never be called")
    })
    vi.stubGlobal("fetch", fetchSpy)

    const fonts = await loadOgFonts()
    expect(fetchSpy).not.toHaveBeenCalled()
    expect(Buffer.isBuffer(fonts.regular)).toBe(true)
    expect(Buffer.isBuffer(fonts.bold)).toBe(true)
    expect(fonts.regular.byteLength).toBeGreaterThan(10_000)
    expect(fonts.bold.byteLength).toBeGreaterThan(10_000)
    // TrueType sfnt magic bytes: 00 01 00 00
    expect(Array.from(fonts.regular.subarray(0, 4))).toEqual([0x00, 0x01, 0x00, 0x00])
    expect(Array.from(fonts.bold.subarray(0, 4))).toEqual([0x00, 0x01, 0x00, 0x00])
  })

  it("sets public cache headers when cacheable and no-store when degraded or 404", () => {
    expect(ogImageHeaders(true)).toEqual({
      "Cache-Control": PUBLIC_COVER_CACHE,
      "X-Content-Type-Options": "nosniff",
    })
    expect(ogImageHeaders(false)).toEqual({
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    })
    const res = ogNotFoundResponse()
    expect(res.status).toBe(404)
    expect(res.headers.get("cache-control")).toBe("no-store")
    expect(res.headers.get("x-content-type-options")).toBe("nosniff")
  })

  it("sanitizes control chars, emojis, and non-Latin scripts while preserving NFD/NFC Vietnamese diacritics", () => {
    expect(sanitizeOgText("Quỹ\u0000Bản\nMây\t  vùng cao", 100)).toBe("Quỹ Bản Mây vùng cao")
    expect(sanitizeOgText("Chiến dịch hỗ trợ trẻ em miền núi phía Bắc", 15)).toBe("Chiến dịch hỗ…")
    expect(sanitizeOgText("🇻🇳 Quỹ Bản Mây ❤️🌱🩷 ©®™", 100)).toBe("Quỹ Bản Mây")
    expect(sanitizeOgText("Chung tay vì trẻ em 🙏 日本語 한국어 ไทย العربية", 100)).toBe("Chung tay vì trẻ em")
    // Decomposed NFD Vietnamese ("lễ") normalizes to NFC ("lễ") covered by BeVietnamPro.
    expect(sanitizeOgText("le\u0302\u0303", 20)).toBe("lễ")
    expect(sanitizeOgText(null, 20)).toBe("")
  })

  it("validates canonical lowercase organizer handles and rejects reserved, uppercase, whitespace, and invalid ones", () => {
    expect(isValidOgOrganizerHandle("quy-ban-may")).toBe(true)
    expect(isValidOgOrganizerHandle("nhom-2026")).toBe(true)

    for (const bad of [
      "",
      "ab",
      "a".repeat(41),
      "Quy-Ban-May",
      " quy-ban-may",
      "quy-ban-may ",
      "quy ban may",
      "bad--slug",
      "-leading",
      "trailing-",
      "admin",
      "me",
      "campaigns",
      "api",
      "../admin",
      "quy/ban",
    ]) {
      expect(isValidOgOrganizerHandle(bad), `expected ${JSON.stringify(bad)} to be rejected`).toBe(false)
    }
  })

  it("verifies public totals completeness and visible future pre-launch counts", () => {
    const campaigns = [
      { id: "c1", status: "live" as const },
      { id: "c2", status: "closed" as const },
      { id: "c3", status: "approved" as const, prelaunch_public: true, starts_at: "2099-01-01T00:00:00Z" },
      { id: "c4", status: "approved" as const, prelaunch_public: true, starts_at: "2020-01-01T00:00:00Z" },
      { id: "c5", status: "approved" as const, prelaunch_public: false, starts_at: "2099-01-01T00:00:00Z" },
      { id: "c6", status: "draft" as const },
    ]
    expect(hasCompletePublicTotals(campaigns, new Map([["c1", {}]]))).toBe(false)
    expect(
      hasCompletePublicTotals(
        campaigns,
        new Map([
          ["c1", {}],
          ["c2", {}],
        ])
      )
    ).toBe(true)
    expect(countVisiblePrelaunchCampaigns(campaigns, new Date("2026-12-08T00:00:00Z"))).toBe(1)
  })
})

describe("buildHomeOgCardModel", () => {
  it("builds live metrics and marks response cacheable when platform stats succeed with public campaigns", () => {
    const model = buildHomeOgCardModel(platformStatsFixture())
    expect(model.cacheable).toBe(true)
    expect(model.pillars).toBeNull()
    expect(model.metrics).toHaveLength(3)
    expect(model.metrics?.[0]?.value.replace(/\u00a0/g, " ")).toBe("1.250.000.000 ₫")
    expect(model.metrics?.[1]).toMatchObject({ value: "100%", tone: "primary" })
    expect(model.metrics?.[2]).toMatchObject({ value: "12", helper: "5 đang gây quỹ" })
    expect(model.footerLeft).toContain("530")
  })

  it("marks response cacheable with trust pillars (no 0 ₫) on an empty platform", () => {
    const model = buildHomeOgCardModel(
      platformStatsFixture({
        publicCampaignCount: 0,
        liveCampaignCount: 0,
        totalVerifiedInflowVnd: 0,
        totalDisbursedVnd: 0,
        totalExplainedOutVnd: 0,
        disbursementsExplainedPercent: null,
        totalContributorsCount: 0,
      })
    )
    expect(model.cacheable).toBe(true)
    expect(model.metrics).toBeNull()
    expect(model.pillars).toHaveLength(3)
  })

  it("marks response non-cacheable (no-store) without 0 ₫ when stats fail to load", () => {
    const model = buildHomeOgCardModel(null)
    expect(model.cacheable).toBe(false)
    expect(model.metrics).toBeNull()
    expect(model.pillars).toHaveLength(3)
    expect(JSON.stringify(model)).not.toContain("0 ₫")
  })

  it("handles all-non-VND campaigns without rendering misleading 0 ₫ and labels truncated platform stats", () => {
    const allNonVnd = buildHomeOgCardModel(
      platformStatsFixture({
        publicCampaignCount: 2,
        excludedNonVndCampaignCount: 2,
        totalVerifiedInflowVnd: 0,
        totalDisbursedVnd: 0,
        disbursementsExplainedPercent: null,
      })
    )
    expect(allNonVnd.metrics?.[0]).toMatchObject({ value: "—", helper: "Chưa có chiến dịch VND", tone: "muted" })
    expect(JSON.stringify(allNonVnd)).not.toContain("0 ₫")

    const truncated = buildHomeOgCardModel(
      platformStatsFixture({
        publicCampaignCount: 5000,
        excludedNonVndCampaignCount: 1,
        isTruncated: true,
      })
    )
    expect(truncated.metrics?.[0]?.helper).toContain("ngoại tệ")
    expect(truncated.metrics?.[2]?.value).toBe("5.000+")
    expect(truncated.metrics?.[2]?.helper).toContain("5.000")
  })
})

describe("buildTransparencyOgCardModel", () => {
  it("highlights warning tone when unexplained disbursements exist", () => {
    const model = buildTransparencyOgCardModel(
      platformStatsFixture({
        disbursementsExplainedPercent: 92,
        totalUnexplainedOutCount: 3,
      })
    )
    expect(model.cacheable).toBe(true)
    expect(model.metrics?.[1]).toMatchObject({
      value: "92%",
      tone: "warning",
      helper: "Còn 3 khoản chưa giải trình",
    })
  })

  it("returns cacheable=false and charter pillars (no 0 ₫) when stats are null", () => {
    const model = buildTransparencyOgCardModel(null)
    expect(model.cacheable).toBe(false)
    expect(model.metrics).toBeNull()
    expect(model.pillars).toHaveLength(3)
    expect(JSON.stringify(model)).not.toContain("0 ₫")
  })
})

describe("buildOrganizerOgCardModel", () => {
  it("builds verified organizer card with initials tile and live transparency scorecard", () => {
    const model = buildOrganizerOgCardModel({
      profile: organizerProfileFixture(),
      scorecard: scorecardFixture(),
    })
    expect(model.cacheable).toBe(true)
    expect(model.verified).toBe(true)
    expect(model.initial).toBe("Q")
    expect(model.kindLabel).toBe("Tổ chức")
    expect(model.joinedText).toBe("Tham gia từ 01/10/2026")
    expect(model.metrics?.[0]?.value.replace(/\u00a0/g, " ")).toBe("320.000.000 ₫")
    expect(model.metrics?.[1]).toMatchObject({ value: "100%", tone: "primary" })
    expect(model.metrics?.[2]).toMatchObject({ value: "4", helper: "2 đang gây quỹ" })
    expect(model.footerLeft).toBe("give.vn/u/quy-ban-may")
  })

  it("renders pre-launch or empty-state organizer summary cleanly and keeps cacheable=true when healthy", () => {
    const empty = buildOrganizerOgCardModel({
      profile: organizerProfileFixture({ verification_status: "unverified", kind: "individual", bio: null }),
      scorecard: scorecardFixture({
        publicCampaignCount: 0,
        liveCampaignCount: 0,
        completedCampaignCount: 0,
        totalVerifiedRaisedVnd: 0,
        disbursementsExplainedPercent: null,
      }),
      prelaunchCount: 2,
    })
    expect(empty.cacheable).toBe(true)
    expect(empty.verified).toBe(false)
    expect(empty.kindLabel).toBe("Cá nhân")
    expect(empty.metrics).toBeNull()
    expect(empty.emptyStateTitle).toBe("2 chiến dịch sắp ra mắt")
  })

  it("marks cacheable=false and omits 0 ₫ when scorecard is null due to transient error", () => {
    const degraded = buildOrganizerOgCardModel({
      profile: organizerProfileFixture(),
      scorecard: null,
    })
    expect(degraded.cacheable).toBe(false)
    expect(degraded.metrics).toBeNull()
    expect(degraded.emptyStateTitle).toContain("minh bạch")
    expect(JSON.stringify(degraded)).not.toContain("0 ₫")
  })

  it("derives clean initials for emoji-prefixed or emoji-only names, avoids 0 ₫ for all-non-VND, and labels truncated scorecards", () => {
    const emojiPrefixed = buildOrganizerOgCardModel({
      profile: organizerProfileFixture({ display_name: "🇻🇳 Quỹ Bản Mây ❤️🌱🩷" }),
      scorecard: scorecardFixture({
        publicCampaignCount: 100,
        excludedNonVndCampaignCount: 100,
        totalVerifiedRaisedVnd: 0,
        disbursementsExplainedPercent: null,
        isTruncated: true,
      }),
    })
    expect(emojiPrefixed.displayName).toBe("Quỹ Bản Mây")
    expect(emojiPrefixed.initial).toBe("Q")
    expect(emojiPrefixed.metrics?.[0]).toMatchObject({ value: "—", helper: "Chưa có chiến dịch VND", tone: "muted" })
    expect(emojiPrefixed.metrics?.[2]).toMatchObject({ value: "100+", helper: "Trong 100 chiến dịch gần nhất" })
    expect(JSON.stringify(emojiPrefixed)).not.toContain("0 ₫")

    const emojiOnly = buildOrganizerOgCardModel({
      profile: organizerProfileFixture({ display_name: "🇻🇳 ❤️" }),
      scorecard: scorecardFixture({ publicCampaignCount: 0, isTruncated: true }),
    })
    expect(emojiOnly.displayName).toBe("@quy-ban-may")
    expect(emojiOnly.initial).toBe("Q")
    expect(emojiOnly.emptyStateTitle).toBe("Hồ sơ gây quỹ minh bạch trên Give")

    // µ.toUpperCase() produces uncovered Greek Μ (U+039C); keep µ to avoid external font fetch.
    const micro = buildOrganizerOgCardModel({
      profile: organizerProfileFixture({ display_name: "\u00b5-fund" }),
      scorecard: scorecardFixture(),
    })
    expect(micro.initial).toBe("\u00b5")

    // ß.toUpperCase() expands to 2 chars ("SS"); keep a single character.
    const eszett = buildOrganizerOgCardModel({
      profile: organizerProfileFixture({ display_name: "ß-fund" }),
      scorecard: scorecardFixture(),
    })
    expect(eszett.initial).toBe("S")
  })
})

describe("static brand & landing OG card builders and renderBrandOgCard (DOS/Give#519)", () => {
  it("builds the plain-Vietnamese #1208-neutral corporate CSR 1:1 landing card model without vendor jargon, truncation, or PII (DOS/Give#519, Give v108E, DOS/Give#1472)", () => {
    const model = buildSponsorLandingOgCardModel()
    expect(buildEnterpriseCsrOgCardModel()).toEqual(model)
    expect(model).toEqual({
      eyebrow: "Dành cho Doanh nghiệp · CSR 1:1",
      headline: "Tài trợ đối ứng 1:1 minh bạch từng giao dịch",
      subtitle: "Không giữ tiền hộ · Sao kê ngân hàng đối soát công khai · Hồ sơ Nghị định 93/2021",
      stats: ["Không giữ tiền hộ", "Đối ứng CSR 1:1", "Nghị định 93/2021"],
      footer: "give.vn/doanh-nghiep",
      footerNote: "Give.vn · Minh bạch từng đồng",
    })
    const serialized = JSON.stringify(model)
    expect(serialized).not.toContain("…")
    expect(serialized).not.toMatch(/0%\s*giữ\s*(?:hộ\s*)?tiền|DOSafe|DOS\s*Claw|\bNAPAS\d*\b|Tingee/i)
    expect(serialized).not.toMatch(/\b20\s*%|TT\s*96(?:\/2015)?|Thông tư\s*96|thuế\s*TNDN|\bCIT\b|khấu trừ thuế/i)
    expect(
      detectTextPiiKinds([model.eyebrow, model.headline, model.subtitle, ...model.stats, model.footerNote].join(" "))
    ).toEqual([])
  })

  it("builds the plain-Vietnamese high-trust organizer landing card model without vendor jargon, truncation, or PII (DOS/Give#633, Give v108E, DOS/Give#1472)", () => {
    const model = buildOrganizerLandingOgCardModel()
    expect(buildOrganizersLandingOgCardModel()).toEqual(model)
    expect(model).toEqual({
      eyebrow: "Dành cho Tổ chức & Nhà vận động · AI & Nghị định 93",
      headline: "Gây quỹ 0% phí nền tảng, tiền về thẳng tài khoản",
      subtitle:
        "Tiền về thẳng qua VietQR · Trợ lý AI soạn bài & kiểm tra rủi ro · Sao kê 47 ngân hàng Việt Nam chuẩn Nghị định 93/2021",
      stats: ["0% phí · Tiền thẳng VietQR", "Trợ lý AI & Kiểm tra NĐ 93", "Sao kê 47 ngân hàng Việt Nam"],
      footer: "give.vn/don-vi-to-chuc",
      footerNote: "Give.vn · Minh bạch từng đồng",
    })
    const serialized = JSON.stringify(model)
    expect(serialized).not.toContain("…")
    expect(serialized).not.toMatch(/0%\s*giữ\s*(?:hộ\s*)?tiền|DOSafe|DOS\s*Claw|\bNAPAS\d*\b|Tingee/i)
    expect(
      detectTextPiiKinds([model.eyebrow, model.headline, model.subtitle, ...model.stats, model.footerNote].join(" "))
    ).toEqual([])
  })

  it("builds the Vietnamese 60-second interactive demo card model", () => {
    const model = buildDemoOgCardModel()
    expect(model).toEqual({
      eyebrow: "Trải nghiệm 60 giây · Dữ liệu minh họa",
      headline: "Xem cách Give.vn công khai sao kê & tài trợ 1:1",
      subtitle: "Mô phỏng tài trợ đối ứng · Lọc sao kê đối soát tức thì · Hồ sơ Nghị định 93 mẫu",
      stats: ["Demo tương tác", "Không chuyển tiền", "Chuẩn Nghị định 93"],
      footer: "give.vn/trai-nghiem",
      footerNote: "Give.vn · Minh bạch từng đồng",
    })
  })

  it("builds the plain-Vietnamese privacy-first PDF/CSV/Excel 47-bank in-browser statement checker card model without vendor jargon, truncation, or PII (DOS/Give#529, DOS/Give#595, DOS/Give#625, Give v107E, DOS/Give#1461)", () => {
    const model = buildStatementCheckerOgCardModel()
    expect(buildStatementVerifierOgCardModel()).toEqual(model)
    expect(model).toEqual({
      eyebrow: "Kiểm tra sao kê PDF · 100% trên trình duyệt",
      headline: "Thử đọc & đối soát sao kê ngân hàng trong 5 giây",
      subtitle:
        "Hỗ trợ PDF gốc kỹ thuật số, CSV, TSV & Excel (.xlsx) · 47 ngân hàng Việt Nam · Tự ẩn SĐT/CCCD · Khớp mã GV cục bộ",
      stats: ["PDF · CSV · Excel (.xlsx)", "47 ngân hàng Việt Nam", "0 tải lên máy chủ · NĐ 13"],
      footer: "give.vn/kiem-tra-sao-ke",
      footerNote: "Give.vn · 0 tải lên máy chủ · Minh bạch từng đồng",
    })
    expect(model.eyebrow).toContain("PDF")
    expect(model.subtitle).toContain("PDF gốc kỹ thuật số")
    expect(model.subtitle).toContain("47 ngân hàng Việt Nam")
    expect(model.stats).toContain("47 ngân hàng Việt Nam")
    const serialized = JSON.stringify(model)
    expect(serialized).not.toContain("9 ngân hàng VN")
    expect(serialized).not.toContain("…")
    expect(serialized).not.toMatch(/0%\s*giữ\s*(?:hộ\s*)?tiền|DOSafe|DOS\s*Claw|\bNAPAS\d*\b|Tingee/i)
    expect(
      detectTextPiiKinds([model.eyebrow, model.headline, model.subtitle, ...model.stats, model.footerNote].join(" "))
    ).toEqual([])
  })

  it("builds the Vietnamese Decree 93/2021 compliance checklist card model in plain Vietnamese without truncation or PII (DOS/Give#545, DOS/Give#1450)", () => {
    const model = buildDecree93OgCardModel()
    expect(model).toEqual({
      eyebrow: "Nghị định 93/2021 · 100% trên trình duyệt",
      headline: "Tự kiểm tra tuân thủ Nghị định 93 & Biểu mẫu công khai",
      subtitle: "Rà soát 10 tiêu chí qua 3 giai đoạn · Mẫu 1 (Điều 17) & Mẫu 2 (Điều 19) · Sao chép & in PDF miễn phí",
      stats: ["10 tiêu chí NĐ 93", "100% trên trình duyệt", "Miễn phí · In PDF"],
      footer: "give.vn/nghi-dinh-93",
      footerNote: "Give.vn · Minh bạch từng đồng",
    })
    expect(model.eyebrow).toContain("Nghị định 93/2021")
    expect(model.subtitle).toContain("10 tiêu chí")
    expect(model.subtitle).toContain("miễn phí")
    expect(model.footer).toBe("give.vn/nghi-dinh-93")
    const serialized = JSON.stringify(model)
    expect(serialized).not.toContain("…")
    expect(serialized).not.toMatch(/0%\s*giữ\s*(?:hộ\s*)?tiền|DOSafe|DOS\s*Claw|\bNAPAS\d*\b|Tingee/i)
    expect(
      detectTextPiiKinds([model.eyebrow, model.headline, model.subtitle, ...model.stats, model.footerNote].join(" "))
    ).toEqual([])
  })

  it("builds the Vietnamese zero-custody About page card model without vendor jargon, truncation, or PII (DOS/Give#545, Give v109D, DOS/Give#1483)", () => {
    const model = buildAboutOgCardModel()
    expect(model).toEqual({
      eyebrow: "Giới thiệu Give · DOS Labs Vietnam",
      headline: "Nền tảng gây quỹ minh bạch 0% phí, không giữ tiền",
      subtitle: "Tiền đi thẳng tới tài khoản chiến dịch qua VietQR · Sao kê ngân hàng công khai · Chuẩn Nghị định 93",
      stats: ["0% phí nền tảng", "0 giữ tiền hộ", "Sao kê công khai"],
      footer: "give.vn/gioi-thieu",
      footerNote: "Give.vn · Minh bạch từng đồng",
    })
    expect(model.stats).toContain("0% phí nền tảng")
    expect(model.stats).toContain("0 giữ tiền hộ")
    expect(model.subtitle).toContain("Sao kê ngân hàng công khai")
    expect(model.footer).toBe("give.vn/gioi-thieu")
    const serialized = JSON.stringify(model)
    expect(serialized).not.toContain("…")
    expect(serialized).not.toMatch(/0%\s*giữ\s*(?:hộ\s*)?tiền|DOSafe|DOS\s*Claw|\bNAPAS\d*\b|Tingee/i)
    expect(
      detectTextPiiKinds([model.eyebrow, model.headline, model.subtitle, ...model.stats, model.footerNote].join(" "))
    ).toEqual([])
  })

  it("builds the plain-Vietnamese Smart Campaign Link & Scam Checker 2.0 card model with give.vn/kiem-tra branding and zero vendor jargon (DOS/Give#1387)", () => {
    const model = buildAiCheckerOgCardModel()
    expect(model).toEqual({
      eyebrow: "Kiểm tra độ tin cậy · Miễn phí trên Give.vn",
      headline: "Kiểm tra link kêu gọi, SĐT, số tài khoản & ảnh trước khi chuyển tiền",
      subtitle:
        "Dán link Facebook, Threads, X, TikTok, trang web, SĐT, số tài khoản & ảnh chụp màn hình để kiểm tra rủi ro. Xử lý tạm, không lưu.",
      stats: ["Link MXH, trang web & ảnh chụp", "Kiểm tra SĐT & số tài khoản", "Miễn phí · Không lưu ảnh"],
      footer: "give.vn/kiem-tra",
      footerNote: "Give.vn · Không lưu ảnh · Minh bạch từng đồng",
    })
    expect(model.subtitle).toContain("Facebook")
    expect(model.subtitle).toContain("Threads")
    expect(model.subtitle).toContain("X")
    expect(model.subtitle).toContain("TikTok")
    expect(model.subtitle).toContain("trang web")
    expect(model.subtitle).toContain("SĐT")
    expect(model.subtitle).toContain("số tài khoản")
    expect(model.subtitle).toContain("ảnh chụp màn hình")
    expect(model.subtitle).toContain("Xử lý tạm, không lưu")
    expect(JSON.stringify(model)).not.toMatch(
      /AI\s*Vision|DOSafe|DOS\s*Claw|Sàng\s*lọc\s*4\s*lớp|4\s*lớp|\bNAPAS\b|(?<![\p{L}\p{N}_])(?:BigInt|RAM|PII)(?![\p{L}\p{N}_])|zero-PII|Web\s*Crypto|UTF-8\s*BOM/iu
    )
    expect(model.eyebrow).not.toContain("…")
    expect(model.headline).not.toContain("…")
    expect(model.subtitle).not.toContain("…")
    expect(model.footer).not.toContain("…")
    expect(model.footerNote).not.toContain("…")
    for (const stat of model.stats) {
      expect(stat).not.toContain("…")
    }
    expect(model.footer).toBe("give.vn/kiem-tra")
  })

  it("builds the plain-Vietnamese browser-local exact VND budget & milestone planner card model without vendor jargon, truncation, or PII (DOS/Give#553, Give v107E, DOS/Give#1461)", () => {
    const model = buildBudgetPlannerOgCardModel()
    expect(model).toEqual({
      eyebrow: "Lập dự toán chiến dịch · 100% trên trình duyệt",
      headline: "Lập dự toán & Lộ trình giải ngân chiến dịch minh bạch",
      subtitle:
        "Tính chính xác từng đồng VND · 4 mẫu chiến dịch chuẩn · Dự phòng ≤ 15% & chuẩn Nghị định 93/2021 · In PDF A4",
      stats: ["Chính xác VND", "100% trên trình duyệt", "Chuẩn Nghị định 93"],
      footer: "give.vn/du-toan",
      footerNote: "Give.vn · Minh bạch từng đồng",
    })
    expect(model.eyebrow).toContain("100% trên trình duyệt")
    expect(model.subtitle).toContain("VND")
    expect(model.subtitle).toContain("Nghị định 93/2021")
    expect(model.footer).toBe("give.vn/du-toan")
    const serialized = JSON.stringify(model)
    expect(serialized).not.toContain("…")
    expect(serialized).not.toMatch(/0%\s*giữ\s*(?:hộ\s*)?tiền|DOSafe|DOS\s*Claw|\bNAPAS\d*\b|Tingee/i)
    expect(
      detectTextPiiKinds([model.eyebrow, model.headline, model.subtitle, ...model.stats, model.footerNote].join(" "))
    ).toEqual([])
  })

  it("builds the plain-Vietnamese #1208-neutral corporate 1:1 CSR sponsor matching proposal card model without vendor jargon, truncation, or PII (DOS/Give#553, DOS/Give#1450)", () => {
    const model = buildCsrProposalOgCardModel()
    expect(model).toEqual({
      eyebrow: "Đề xuất CSR 1:1 · 100% trên trình duyệt",
      headline: "Tạo đề xuất tài trợ đối ứng CSR 1:1 (1 trang A4)",
      subtitle:
        "Đối ứng 1:1 nhân đôi tác động · Không giữ tiền hộ · Sao kê chuẩn Nghị định 93/2021 · Sao chép Zalo/Email & in A4",
      stats: ["Đối ứng CSR 1:1", "Không giữ tiền hộ", "Miễn phí · In A4"],
      footer: "give.vn/de-xuat-csr",
      footerNote: "Give.vn · Minh bạch từng đồng",
    })
    expect(model.headline).toContain("CSR 1:1")
    expect(model.subtitle).toContain("Không giữ tiền hộ")
    expect(model.subtitle).toContain("Nghị định 93/2021")
    expect(model.footer).toBe("give.vn/de-xuat-csr")
    const serialized = JSON.stringify(model)
    expect(serialized).not.toContain("…")
    expect(serialized).not.toMatch(/0%\s*giữ\s*(?:hộ\s*)?tiền|DOSafe|DOS\s*Claw|\bNAPAS\d*\b|Tingee/i)
    expect(serialized).not.toMatch(/20%|TT\s*96\/2015|Thông tư 96|thuế\s*TNDN|\bCIT\b|khấu trừ thuế/i)
    expect(
      detectTextPiiKinds([model.eyebrow, model.headline, model.subtitle, ...model.stats, model.footerNote].join(" "))
    ).toEqual([])
  })

  it("builds the plain-Vietnamese Give AI assistant card model without DOS Claw jargon, truncation, or PII (DOS/Give#577, Give v109D, DOS/Give#1483)", () => {
    const model = buildAssistantOgCardModel()
    expect(model).toEqual({
      eyebrow: "Trợ lý AI Give · Hỏi đáp tức thì",
      headline: "Hỏi đáp thiện nguyện minh bạch, sao kê & Nghị định 93",
      subtitle:
        "Gợi ý theo vai trò Người ủng hộ, Người tổ chức & Doanh nghiệp CSR · Miễn phí, không giữ tiền, không lưu hội thoại",
      stats: ["Hỏi đáp tiếng Việt", "Nghị định 93/2021", "Miễn phí · Không lưu"],
      footer: "give.vn/tro-ly",
      footerNote: "Give.vn · Minh bạch từng đồng",
    })
    expect(model.eyebrow).toContain("Trợ lý AI Give")
    expect(model.headline).toContain("Nghị định 93")
    expect(model.subtitle).toContain("không giữ tiền")
    expect(model.footer).toBe("give.vn/tro-ly")
    const serialized = JSON.stringify(model)
    expect(serialized).not.toContain("…")
    expect(serialized).not.toMatch(/0%\s*giữ\s*(?:hộ\s*)?tiền|DOSafe|DOS\s*Claw|\bNAPAS\d*\b|Tingee|4\s+lớp/i)
    expect(
      detectTextPiiKinds([model.eyebrow, model.headline, model.subtitle, ...model.stats, model.footerNote].join(" "))
    ).toEqual([])
  })

  it("builds the Vietnamese VietQR transparent poster studio card model without vendor jargon, truncation, or PII (DOS/Give#587, Give v109D, DOS/Give#1483)", () => {
    const model = buildPosterStudioOgCardModel()
    expect(model).toEqual({
      eyebrow: "Tạo Poster VietQR · 100% trên trình duyệt",
      headline: "Tạo Poster VietQR Minh Bạch chuẩn Nghị định 93/2021",
      subtitle:
        "Hỗ trợ 47 ngân hàng tại Việt Nam · Xử lý 100% cục bộ trên trình duyệt · Xuất PNG/In A4 miễn phí không lưu số tài khoản",
      stats: ["47 ngân hàng Việt Nam", "100% cục bộ trình duyệt", "Chuẩn NĐ 93/2021"],
      footer: "give.vn/tao-poster-qr",
      footerNote: "Give.vn · Minh bạch từng đồng",
    })
    expect(model.headline).toContain("Tạo Poster VietQR Minh Bạch")
    expect(model.subtitle).toContain("47 ngân hàng tại Việt Nam")
    const serialized = JSON.stringify(model)
    expect(serialized).not.toContain("…")
    expect(serialized).not.toMatch(/0%\s*giữ\s*(?:hộ\s*)?tiền|DOSafe|DOS\s*Claw|\bNAPAS\d*\b|Tingee/i)
    expect(model.subtitle).toContain("100% cục bộ")
    expect(model.stats).toContain("Chuẩn NĐ 93/2021")
    expect(model.footer).toBe("give.vn/tao-poster-qr")
    expect(
      detectTextPiiKinds([model.eyebrow, model.headline, model.subtitle, ...model.stats, model.footerNote].join(" "))
    ).toEqual([])
  })

  it("builds the discovery, categories index, category hub (with fallback), and organizer directory OG card models without truncation (DOS/Give#731)", () => {
    const discovery = buildCampaignDiscoveryOgCardModel()
    expect(discovery.footer).toBe("give.vn/chien-dich")
    expect(discovery.headline).toContain("Khám phá chiến dịch")
    expect(JSON.stringify(discovery)).not.toContain("…")

    const categoriesIndex = buildCategoriesIndexOgCardModel()
    expect(categoriesIndex.footer).toBe("give.vn/danh-muc")
    expect(categoriesIndex.eyebrow).toContain("Danh mục gây quỹ")
    expect(JSON.stringify(categoriesIndex)).not.toContain("…")

    const categoryHub = buildCategoryHubOgCardModel({
      slug: "giao-duc",
      name: "Giáo dục",
      description: "Hỗ trợ học bổng và xây dựng điểm trường vùng cao minh bạch từng đồng.",
      applies_to: "give",
    })
    expect(categoryHub.footer).toBe("give.vn/danh-muc/giao-duc")
    expect(categoryHub.headline).toContain("Giáo dục")
    expect(categoryHub.eyebrow).toContain("Từ thiện")
    expect(JSON.stringify(categoryHub)).not.toContain("…")

    // Safe fallback when category is null or slug is malformed
    expect(buildCategoryHubOgCardModel(null)).toEqual(categoriesIndex)
    const malformedSlugHub = buildCategoryHubOgCardModel({
      slug: "../bad-slug",
      name: "Y tế",
      applies_to: "both",
    })
    expect(malformedSlugHub.footer).toBe("give.vn/danh-muc")
    expect(JSON.stringify(malformedSlugHub)).not.toContain("bad-slug")

    const organizerDirectory = buildOrganizerDirectoryOgCardModel()
    expect(organizerDirectory.footer).toBe("give.vn/to-chuc")
    expect(organizerDirectory.headline).toContain("Người tổ chức minh bạch")
    expect(JSON.stringify(organizerDirectory)).not.toContain("…")

    const publicGuides = buildPublicGuidesOgCardModel()
    expect(publicGuides).toEqual({
      eyebrow: "Trung tâm 10 hướng dẫn · Miễn phí",
      headline: "Hướng dẫn gọi vốn & thiện nguyện minh bạch · Give.vn",
      subtitle:
        "10 hướng dẫn từng bước: gọi vốn cộng đồng, ủng hộ gọi vốn an toàn, kiểm tra bài kêu gọi, NĐ 93, sao kê, dự toán, VietQR & CSR 1:1",
      stats: ["Gọi vốn & Ủng hộ an toàn", "Kiểm tra, NĐ 93 & VietQR", "Sao kê công khai & CSR 1:1"],
      footer: "give.vn/huong-dan",
      footerNote: "Give.vn · 0% phí nền tảng · Minh bạch từng đồng",
    })
    expect(JSON.stringify(publicGuides)).not.toContain("…")
  })

  it("builds distinct plain-Vietnamese #1208-neutral OG card models for all 10 /huong-dan/[slug] guides without truncation or PII (Give v107B #1458, v108B #1469, v110C #1493, v141B #1835 & v142E #1852)", () => {
    const forbiddenJargon =
      /\b(?:AI Gateway|zero-custody|all-or-nothing|BigInt|RAM|PII|PKCE|Blob|localStorage|sessionStorage|DOSafe|NAPAS\d*|EMVCo|Supabase|Tingee|Vercel|Postgres)\b|DOS\s*Claw|4\s*lớp|0%\s*giữ\s*(?:hộ\s*)?tiền/i
    const forbiddenCsrTaxClaims = /\b20\s*%|TT\s*96(?:\/2015)?|Thông tư\s*96|thuế\s*TNDN|\bCIT\b|khấu trừ thuế/i

    const footers = new Set<string>()
    const headlines = new Set<string>()

    for (const guide of PUBLIC_GUIDES) {
      const model = buildPublicGuideDetailOgCardModel(guide)
      expect(model.eyebrow, guide.id).toBe(`Hướng dẫn · ${guide.audienceLabel} · ${guide.estimatedTimeVi}`)
      expect(model.headline, guide.id).toBe(guide.title)
      expect(model.subtitle, guide.id).toBe(guide.summary)
      expect(model.stats, guide.id).toHaveLength(3)
      expect(model.footer, guide.id).toBe(`give.vn/huong-dan/${guide.id}`)
      expect(model.footerNote, guide.id).toContain("Give.vn")

      footers.add(model.footer)
      headlines.add(model.headline)

      const serialized = JSON.stringify(model)
      expect(serialized, guide.id).not.toContain("…")
      expect(serialized, guide.id).not.toMatch(forbiddenJargon)
      expect(serialized, guide.id).not.toMatch(forbiddenCsrTaxClaims)
      expect(
        detectTextPiiKinds([model.eyebrow, model.headline, model.subtitle, ...model.stats, model.footerNote].join(" ")),
        guide.id
      ).toEqual([])
    }

    expect(footers.size).toBe(10)
    expect(headlines.size).toBe(10)

    // Defensive fallback for unknown or prototype-key guide id at runtime
    const malformedGuide = { ...PUBLIC_GUIDES[0], id: "__proto__" } as unknown as PublicGuide
    expect(buildPublicGuideDetailOgCardModel(malformedGuide)).toEqual(buildPublicGuidesOgCardModel())
  })

  it("renders a valid PNG with public cache headers and sanitizes emoji/non-Latin inputs with zero outbound fetches", async () => {
    const externalFetchUrls: string[] = []
    const fetchSpy = vi.fn(async (input: RequestInfo | URL) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url
      if (!/^data:/i.test(url)) externalFetchUrls.push(url)
      throw new Error(`SSRF violation: outbound fetch called for ${url}`)
    })
    vi.stubGlobal("fetch", fetchSpy)

    const response = await renderBrandOgCard({
      eyebrow: "🇻🇳 Dành cho Đối tác ❤️",
      headline: "Minh bạch sao kê 日本語 🚀",
      subtitle: "Đối soát tự động 한국어 ©®™",
      stats: ["0% phí 🌟", "VietQR 💳", "Nghị định 93 ✅"],
      footer: "give.vn/test 🏁",
      footerNote: "Give.vn 🌱",
    })

    expect(response.status).toBe(200)
    expect(response.headers.get("content-type")).toContain("image/png")
    expect(response.headers.get("cache-control")).toBe(PUBLIC_COVER_CACHE)
    expect(response.headers.get("x-content-type-options")).toBe("nosniff")

    const bytes = new Uint8Array(await response.arrayBuffer())
    expect(externalFetchUrls).toEqual([])
    expect(bytes.length).toBeGreaterThan(1000)
    expect(Array.from(bytes.slice(0, 8))).toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
  })
})
