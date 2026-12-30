import { readFileSync } from "node:fs"
import { resolve } from "node:path"

import { describe, expect, it } from "vitest"

import { containsGvCode } from "./give-share-origin"
import { detectTextPiiKinds } from "./pii-guard"
import {
  buildPlatformTransparencyDatasetJsonLd,
  buildPlatformTransparencyShareCaption,
  PLATFORM_TRANSPARENCY_EXPORT_CSV_PATH,
  PLATFORM_TRANSPARENCY_LEDGER_JSON_PATH,
  PLATFORM_TRANSPARENCY_SHARE_CAMPAIGN_LIMIT,
  PLATFORM_TRANSPARENCY_SHARE_CANONICAL_ORIGIN,
  PLATFORM_TRANSPARENCY_SHARE_COPY_LABEL,
  PLATFORM_TRANSPARENCY_SHARE_PATH,
  PLATFORM_TRANSPARENCY_SHARE_TOAST_LABEL,
  PLATFORM_TRANSPARENCY_SHARE_VERIFY_LINE,
} from "./platform-transparency-share"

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
  /zero-custody|append-only|zero-PII|webhook|HMAC-SHA512/i,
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

function assertCleanCaption(caption: string) {
  expect(caption).not.toContain("\u00a0")
  expect(detectTextPiiKinds(caption)).toEqual([])
  expect(containsGvCode(caption)).toBe(false)
  for (const pattern of [...BANNED_JARGON_PATTERNS, ...TAX_CLAIM_PATTERNS]) {
    expect(caption).not.toMatch(pattern)
  }
}

describe("platform-transparency-share module boundaries (Give v111E, DOS/Give#1506)", () => {
  it("stays strictly client-safe with zero server-only, Node, Supabase, or AI SDK imports", () => {
    const source = readFileSync(resolve(__dirname, "./platform-transparency-share.ts"), "utf8")
    expect(source).not.toMatch(
      /["']server-only["']|from\s+["']node:|from\s+["']@\/server\/|from\s+["']@\/lib\/supabase|from\s+["']ai["']/
    )
    expect(source).not.toMatch(/from\s+["']\.\/platform-stats["']/)
    expect(PLATFORM_TRANSPARENCY_SHARE_CANONICAL_ORIGIN).toBe("https://give.vn")
    expect(PLATFORM_TRANSPARENCY_SHARE_PATH).toBe("/minh-bach")
    expect(PLATFORM_TRANSPARENCY_EXPORT_CSV_PATH).toBe("/minh-bach/export")
    expect(PLATFORM_TRANSPARENCY_LEDGER_JSON_PATH).toBe("/minh-bach/ledger.json")
    expect(PLATFORM_TRANSPARENCY_SHARE_COPY_LABEL).toBe("Chép tóm tắt minh bạch Give.vn cho Zalo / FB")
    expect(PLATFORM_TRANSPARENCY_SHARE_TOAST_LABEL).toBe("tóm tắt minh bạch Give.vn gửi Zalo / Facebook")
    expect(PLATFORM_TRANSPARENCY_SHARE_VERIFY_LINE).toBe("Kiểm tra độ tin cậy tại give.vn/kiem-tra")
    expect(PLATFORM_TRANSPARENCY_SHARE_CAMPAIGN_LIMIT).toBe(5000)
  })
})

describe("buildPlatformTransparencyShareCaption (Give v111E, DOS/Give#1506)", () => {
  it("formats verified live platform aggregates with 100% explained when fully explained, zero-custody notice, canonical /minh-bach, and /kiem-tra loop", () => {
    const caption = buildPlatformTransparencyShareCaption({
      stats: {
        publicCampaignCount: 12,
        liveCampaignCount: 4,
        totalVerifiedInflowVnd: 450_000_000,
        totalDisbursedVnd: 200_000_000,
        totalExplainedOutVnd: 200_000_000,
        totalUnexplainedOutCount: 0,
        disbursementsExplainedPercent: 100,
        totalContributorsCount: 355,
        excludedNonVndCampaignCount: 0,
        isTruncated: false,
      },
      origin: "https://give.vn",
    })

    const lines = caption.split("\n")
    expect(lines).toHaveLength(5)
    expect(lines[0]).toBe("Minh bạch & Sổ cái công khai Give.vn")
    expect(lines[1]).toBe("Toàn nền tảng: 12 chiến dịch công khai (4 đang gây quỹ) · 355 lượt ủng hộ & đồng hành")
    expect(lines[2]).toBe("Tiền ủng hộ đã vào tài khoản: 450.000.000 ₫ · Chi tiêu đã giải trình: 100%")
    expect(lines[3]).toContain("0% phí nền tảng · Give không giữ tiền")
    expect(lines[3]).toContain("https://give.vn/minh-bach")
    expect(lines[4]).toBe(PLATFORM_TRANSPARENCY_SHARE_VERIFY_LINE)
    expect(caption).not.toContain("Lưu ý")
    assertCleanCaption(caption)
  })

  it("caps explained percentage at <= 99% and appends a neutral caveat whenever totalUnexplainedOutCount > 0, fractional, malformed, or ledger-discrepant", () => {
    const withCount = buildPlatformTransparencyShareCaption({
      stats: {
        publicCampaignCount: 12,
        liveCampaignCount: 4,
        totalVerifiedInflowVnd: 450_000_000,
        totalDisbursedVnd: 200_000_000,
        totalExplainedOutVnd: 199_999_999,
        totalUnexplainedOutCount: 2,
        disbursementsExplainedPercent: 100,
        totalContributorsCount: 355,
      },
      origin: "https://give.vn",
    })
    expect(withCount).toContain("Chi tiêu đã giải trình: 99%")
    expect(withCount).not.toContain("100%")
    expect(withCount).toContain("Lưu ý: còn 2 khoản chi chưa giải trình công khai.")
    assertCleanCaption(withCount)

    const withFractional = buildPlatformTransparencyShareCaption({
      stats: {
        publicCampaignCount: 5,
        totalVerifiedInflowVnd: 50_000_000,
        totalUnexplainedOutCount: 0.3,
        disbursementsExplainedPercent: 100,
      },
    })
    expect(withFractional).toContain("Chi tiêu đã giải trình: 99%")
    expect(withFractional).toContain("Lưu ý: còn 1 khoản chi chưa giải trình công khai.")
    assertCleanCaption(withFractional)

    for (const malformedCount of [Number.NaN, -1, Number.POSITIVE_INFINITY]) {
      const caption = buildPlatformTransparencyShareCaption({
        stats: {
          publicCampaignCount: 5,
          totalVerifiedInflowVnd: 50_000_000,
          totalUnexplainedOutCount: malformedCount,
          disbursementsExplainedPercent: 100,
        },
      })
      expect(caption).toContain("Chi tiêu đã giải trình: 99%")
      expect(caption).not.toContain("100%")
      expect(caption).toContain("Lưu ý: có khoản chi chưa giải trình cần đối chiếu trực tiếp trên sổ cái công khai.")
      assertCleanCaption(caption)
    }

    const withLedgerDelta = buildPlatformTransparencyShareCaption({
      stats: {
        publicCampaignCount: 5,
        totalVerifiedInflowVnd: 100_000_000,
        totalDisbursedVnd: 100_000_000,
        totalExplainedOutVnd: 99_500_000,
        totalUnexplainedOutCount: 0,
        disbursementsExplainedPercent: 100,
      },
    })
    expect(withLedgerDelta).toContain("Chi tiêu đã giải trình: 99%")
    expect(withLedgerDelta).not.toContain("100%")
    expect(withLedgerDelta).toContain(
      "Lưu ý: có khoản chi chưa giải trình cần đối chiếu trực tiếp trên sổ cái công khai."
    )
    assertCleanCaption(withLedgerDelta)
  })

  it("omits explained percentage when disbursementsExplainedPercent is null (no disbursements yet)", () => {
    const caption = buildPlatformTransparencyShareCaption({
      stats: {
        publicCampaignCount: 3,
        liveCampaignCount: 3,
        totalVerifiedInflowVnd: 25_000_000,
        totalDisbursedVnd: 0,
        totalExplainedOutVnd: 0,
        totalUnexplainedOutCount: 0,
        disbursementsExplainedPercent: null,
        totalContributorsCount: 18,
      },
    })

    expect(caption).toContain("Tiền ủng hộ đã vào tài khoản: 25.000.000 ₫")
    expect(caption).not.toContain("Chi tiêu đã giải trình")
    expect(caption).not.toContain("giải trình: 0%")
    expect(caption).toContain("0% phí nền tảng · Give không giữ tiền")
    assertCleanCaption(caption)
  })

  it("rejects malformed disbursementsExplainedPercent and requires explicit totalUnexplainedOutCount before ledger fallback can emit 100% (DOS/Give#1513)", () => {
    const baseStats = {
      publicCampaignCount: 5,
      totalVerifiedInflowVnd: 100_000_000,
      totalDisbursedVnd: 80_000_000,
      totalExplainedOutVnd: 80_000_000,
    }

    // Malformed caller percentages must omit explained % instead of falling back to computedFromLedger (100%).
    for (const badPercent of [Number.NaN, -5, 101, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) {
      const caption = buildPlatformTransparencyShareCaption({
        stats: {
          ...baseStats,
          totalUnexplainedOutCount: 0,
          disbursementsExplainedPercent: badPercent,
        },
      })
      expect(caption, String(badPercent)).not.toContain("Chi tiêu đã giải trình")
      expect(caption, String(badPercent)).not.toContain("100%")
      assertCleanCaption(caption)
    }

    // Omitting or passing null/malformed totalUnexplainedOutCount with omitted percent must never emit 100%.
    for (const [label, unexplainedCount] of [
      ["omitted", undefined],
      ["null", null],
      ["nan", Number.NaN],
      ["negative", -1],
    ] as const) {
      const caption = buildPlatformTransparencyShareCaption({
        stats: {
          ...baseStats,
          totalUnexplainedOutCount: unexplainedCount,
        },
      })
      expect(caption, label).not.toContain("Chi tiêu đã giải trình")
      expect(caption, label).not.toContain("100%")
      assertCleanCaption(caption)
    }

    // Explicit totalUnexplainedOutCount: 0 with omitted disbursementsExplainedPercent allows verified 100% ledger fallback.
    const verifiedFallback = buildPlatformTransparencyShareCaption({
      stats: {
        ...baseStats,
        totalUnexplainedOutCount: 0,
      },
    })
    expect(verifiedFallback).toContain("Chi tiêu đã giải trình: 100%")
    assertCleanCaption(verifiedFallback)

    // Explicit totalUnexplainedOutCount > 0 with omitted percent caps at <= 99% and appends caveat.
    const cappedFallback = buildPlatformTransparencyShareCaption({
      stats: {
        ...baseStats,
        totalUnexplainedOutCount: 2,
      },
    })
    expect(cappedFallback).toContain("Chi tiêu đã giải trình: 99%")
    expect(cappedFallback).not.toContain("100%")
    expect(cappedFallback).toContain("Lưu ý: còn 2 khoản chi chưa giải trình công khai.")
    assertCleanCaption(cappedFallback)
  })

  it("discloses isTruncated scan cap and excludedNonVndCampaignCount > 0 honestly", () => {
    const caption = buildPlatformTransparencyShareCaption({
      stats: {
        publicCampaignCount: 5000,
        liveCampaignCount: 120,
        totalVerifiedInflowVnd: 10_000_000_000,
        totalDisbursedVnd: 8_000_000_000,
        totalExplainedOutVnd: 8_000_000_000,
        totalUnexplainedOutCount: 0,
        disbursementsExplainedPercent: 100,
        totalContributorsCount: 10_500,
        excludedNonVndCampaignCount: 3,
        isTruncated: true,
      },
      origin: "https://give.vn",
    })

    expect(caption).toContain(
      "Toàn nền tảng: 5.000 chiến dịch công khai (120 đang gây quỹ) · 10.500 lượt ủng hộ & đồng hành"
    )
    expect(caption).toContain("Tiền ủng hộ đã vào tài khoản: 10.000.000.000 ₫ · Chi tiêu đã giải trình: 100%")
    expect(caption).toContain("Lưu ý: tổng số liệu VND chưa gồm 3 chiến dịch dùng đơn vị ngoài VND.")
    expect(caption).toContain("Lưu ý phạm vi: mới tổng hợp 5.000 chiến dịch công khai đầu tiên trên hệ thống.")
    assertCleanCaption(caption)
  })

  it("avoids fabricating misleading 0 ₫ VND totals when all public campaigns are non-VND", () => {
    const caption = buildPlatformTransparencyShareCaption({
      stats: {
        publicCampaignCount: 2,
        liveCampaignCount: 1,
        totalVerifiedInflowVnd: 0,
        totalDisbursedVnd: 0,
        totalExplainedOutVnd: 0,
        totalUnexplainedOutCount: 0,
        disbursementsExplainedPercent: null,
        totalContributorsCount: 14,
        excludedNonVndCampaignCount: 2,
        isTruncated: false,
      },
    })

    expect(caption).toContain("Toàn nền tảng: 2 chiến dịch công khai (1 đang gây quỹ) · 14 lượt ủng hộ & đồng hành")
    expect(caption).not.toContain("0 ₫")
    expect(caption).toContain("Lưu ý: 2 chiến dịch dùng đơn vị ngoài VND không cộng vào tổng VND")
    assertCleanCaption(caption)
  })

  it("emits a clean static zero-custody transparency charter caption without fabricating 0 ₫ when stats is null or publicCampaignCount is 0", () => {
    const unavailableCaption = buildPlatformTransparencyShareCaption({
      stats: null,
      origin: "https://give.vn",
    })
    const emptyCaption = buildPlatformTransparencyShareCaption({
      stats: {
        publicCampaignCount: 0,
        liveCampaignCount: 0,
        totalVerifiedInflowVnd: 0,
        totalDisbursedVnd: 0,
        totalExplainedOutVnd: 0,
        totalUnexplainedOutCount: 0,
        disbursementsExplainedPercent: null,
        totalContributorsCount: 0,
        excludedNonVndCampaignCount: 0,
        isTruncated: false,
      },
      origin: "https://give.vn",
    })

    for (const caption of [unavailableCaption, emptyCaption, buildPlatformTransparencyShareCaption()]) {
      const lines = caption.split("\n")
      expect(lines).toHaveLength(4)
      expect(lines[0]).toBe("Minh bạch & Sổ cái công khai Give.vn")
      expect(lines[1]).toContain("Nghị định 93/2021")
      expect(lines[2]).toContain("0% phí nền tảng · Give không giữ tiền")
      expect(lines[2]).toContain("https://give.vn/minh-bach")
      expect(lines[3]).toBe(PLATFORM_TRANSPARENCY_SHARE_VERIFY_LINE)
      expect(caption).not.toContain("0 ₫")
      expect(caption).not.toContain("0 chiến dịch")
      expect(caption).not.toContain("—")
      assertCleanCaption(caption)
    }
  })

  it("supports exact BigInt VND amounts above MAX_SAFE_INTEGER and clamps liveCampaignCount <= publicCampaignCount", () => {
    const caption = buildPlatformTransparencyShareCaption({
      stats: {
        publicCampaignCount: 4,
        liveCampaignCount: 99,
        totalVerifiedInflowVnd: 9_007_199_254_740_993n,
        totalContributorsCount: 1200,
      },
      origin: "https://beta.give.vn",
    })

    expect(caption).toContain("Toàn nền tảng: 4 chiến dịch công khai (4 đang gây quỹ) · 1.200 lượt ủng hộ & đồng hành")
    expect(caption).toContain("Tiền ủng hộ đã vào tài khoản: 9.007.199.254.740.993 ₫")
    expect(caption).toContain("https://beta.give.vn/minh-bach")
    assertCleanCaption(caption)
  })

  it("sanitizes untrusted, preview, PII-like, and GV-embedding origins back to canonical https://give.vn", () => {
    const unsafeOrigins = [
      "http://give.vn",
      "http://localhost:3000",
      "https://give-git-feat-metados.vercel.app",
      "https://evil.example",
      "https://www.give.vn",
      "https://0912345678.give.vn",
      "https://gvabcd2345.give.vn",
      "https://user:pass@give.vn",
      "https://give.vn:8443",
    ]
    for (const origin of unsafeOrigins) {
      const caption = buildPlatformTransparencyShareCaption({ stats: null, origin })
      expect(caption).toContain("https://give.vn/minh-bach")
      expect(caption).not.toContain("vercel.app")
      expect(caption).not.toContain("evil.example")
      expect(caption).not.toContain("localhost")
      assertCleanCaption(caption)
    }
  })
})

describe("buildPlatformTransparencyDatasetJsonLd (Give v111E, DOS/Give#1506)", () => {
  it("emits Schema.org Dataset with free access, Vietnamese language, Give publisher, CSV+JSON distributions, and verified dateModified", () => {
    const jsonLd = buildPlatformTransparencyDatasetJsonLd({
      origin: "https://give.vn",
      dateModified: "2026-12-30T17:15:00.000Z",
    })

    expect(jsonLd).toEqual({
      "@context": "https://schema.org",
      "@type": "Dataset",
      name: "Sổ cái minh bạch công khai toàn nền tảng Give",
      description:
        "Dữ liệu tổng hợp công khai theo hình thức gây quỹ và danh mục từ sao kê các chiến dịch công khai trên Give.vn (không chứa thông tin cá nhân hay số tài khoản ngân hàng).",
      url: "https://give.vn/minh-bach",
      inLanguage: "vi",
      isAccessibleForFree: true,
      dateModified: "2026-12-30T17:15:00.000Z",
      publisher: {
        "@type": "Organization",
        name: "Give",
        url: "https://give.vn",
      },
      distribution: [
        {
          "@type": "DataDownload",
          encodingFormat: "text/csv",
          contentUrl: "https://give.vn/minh-bach/export",
        },
        {
          "@type": "DataDownload",
          encodingFormat: "application/json",
          contentUrl: "https://give.vn/minh-bach/ledger.json",
        },
      ],
    })

    const serialized = JSON.stringify(jsonLd)
    expect(detectTextPiiKinds(serialized)).toEqual([])
    expect(containsGvCode(serialized)).toBe(false)
    for (const pattern of BANNED_JARGON_PATTERNS) {
      expect(serialized).not.toMatch(pattern)
    }
  })

  it("strictly omits dateModified when openLedger timestamp is null, undefined, blank, or malformed (#1162 fail-closed invariant)", () => {
    for (const invalidDate of [null, undefined, "", "   ", "not-a-date", "2026-02-31", "2026-13-01T00:00:00Z"]) {
      const jsonLd = buildPlatformTransparencyDatasetJsonLd({
        origin: "https://give.vn",
        dateModified: invalidDate,
      })
      expect("dateModified" in jsonLd).toBe(false)
      expect(jsonLd.distribution).toHaveLength(2)
    }
  })

  it("sanitizes origin strictly via sanitizeGiveShareOrigin for url, publisher, and both distributions", () => {
    const betaJsonLd = buildPlatformTransparencyDatasetJsonLd({
      origin: "https://beta.give.vn",
      dateModified: "2026-12-30T12:00:00Z",
    })
    expect(betaJsonLd.url).toBe("https://beta.give.vn/minh-bach")
    expect(betaJsonLd.publisher.url).toBe("https://beta.give.vn")
    expect(betaJsonLd.distribution[0].contentUrl).toBe("https://beta.give.vn/minh-bach/export")
    expect(betaJsonLd.distribution[1].contentUrl).toBe("https://beta.give.vn/minh-bach/ledger.json")

    const previewFallback = buildPlatformTransparencyDatasetJsonLd({
      origin: "https://give-git-preview-metados.vercel.app",
      dateModified: null,
    })
    expect(previewFallback.url).toBe("https://give.vn/minh-bach")
    expect(previewFallback.publisher.url).toBe("https://give.vn")
    expect(previewFallback.distribution[0].contentUrl).toBe("https://give.vn/minh-bach/export")
    expect(previewFallback.distribution[1].contentUrl).toBe("https://give.vn/minh-bach/ledger.json")
    expect("dateModified" in previewFallback).toBe(false)
  })
})
