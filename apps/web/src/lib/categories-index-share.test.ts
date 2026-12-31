import { readFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

import { describe, expect, it, vi } from "vitest"

import {
  buildCategoriesIndexCardFilename,
  buildCategoriesIndexCardModel,
  buildCategoriesIndexShareCaption,
  CATEGORIES_INDEX_CARD_DEFAULT_FILENAME,
  CATEGORIES_INDEX_CARD_SIZE,
  renderCategoriesIndexCardCanvas,
  type CategoriesIndexOverviewInput,
  type CategoriesIndexSummaryInput,
} from "@/lib/categories-index-share"
import { containsGvCode } from "@/lib/give-share-origin"
import { detectTextPiiKinds } from "@/lib/pii-guard"

const BANNED_JARGON_RE =
  /\b(?:AI Gateway|zero-custody|all-or-nothing|append-only|BigInt|localStorage|sessionStorage|DOSafe|NAPAS\d*|EMVCo|Supabase|Tingee|Vercel|Postgres|webhook|HMAC-SHA512|sub-merchant|Master Merchant|RAM|BIN|AER|PII|PKCE)\b|gemini-|DOS\s*Claw|bốn mắt|0%\s*giữ\s*(?:hộ\s*)?tiền/i

const FORBIDDEN_TAX_RE =
  /\b20\s*%|TT\s*96(?:\/2015)?|Thông tư\s*96|96\/2015|thuế\s*TNDN|\bCIT\b|khấu trừ(?:\s+thuế)?|giảm\s*thuế|miễn\s*thuế|hoàn\s*thuế|tiết kiệm\s*thuế|ưu\s*đãi\s*thuế/iu

const SAMPLE_OVERVIEW: CategoriesIndexOverviewInput = {
  categoryCount: 3,
  publicCampaignCount: 10,
  liveCampaignCount: 6,
  verifiedInflowVnd: 500_000_000,
  disbursedVnd: 300_000_000,
  explainedOutVnd: 300_000_000,
  unexplainedOutCount: 0,
  disbursementsExplainedPercent: 100,
  contributorsCount: 250,
  publishedImpactReportCount: 4,
  excludedNonVndCampaignCount: 0,
  isTruncated: false,
  limit: 5000,
  generatedAt: "2026-12-30T18:00:00.000Z", // 01:00 31/12/2026 UTC+7
}

const SAMPLE_SUMMARIES: CategoriesIndexSummaryInput[] = [
  {
    category: { slug: "y-te", name: "Y tế" },
    benchmark: {
      campaignCount: 4,
      liveCampaignCount: 2,
      verifiedInflowVnd: 220_000_000,
      disbursedVnd: 150_000_000,
      explainedOutVnd: 150_000_000,
      unexplainedOutCount: 0,
      disbursementsExplainedPercent: 100,
    },
  },
  {
    category: { slug: "giao-duc", name: "Giáo dục" },
    benchmark: {
      campaignCount: 5,
      liveCampaignCount: 3,
      verifiedInflowVnd: 250_000_000,
      disbursedVnd: 120_000_000,
      explainedOutVnd: 120_000_000,
      unexplainedOutCount: 0,
      disbursementsExplainedPercent: 100,
    },
  },
  {
    category: { slug: "sang-tao", name: "Dự án sáng tạo" },
    benchmark: {
      campaignCount: 1,
      liveCampaignCount: 1,
      verifiedInflowVnd: 30_000_000,
      disbursedVnd: 30_000_000,
      explainedOutVnd: 30_000_000,
      unexplainedOutCount: 0,
      disbursementsExplainedPercent: 100,
    },
  },
  {
    category: { slug: "moi-truong", name: "Môi trường" },
    benchmark: {
      campaignCount: 0,
      liveCampaignCount: 0,
      verifiedInflowVnd: 0,
      disbursedVnd: 0,
      explainedOutVnd: 0,
      unexplainedOutCount: 0,
      disbursementsExplainedPercent: null,
    },
  },
]

function createMockCanvas() {
  const texts: string[] = []
  const ctx = {
    fillStyle: "",
    strokeStyle: "",
    lineWidth: 0,
    font: "",
    textAlign: "left",
    textBaseline: "top",
    beginPath: vi.fn(),
    moveTo: vi.fn(),
    lineTo: vi.fn(),
    quadraticCurveTo: vi.fn(),
    closePath: vi.fn(),
    fill: vi.fn(),
    stroke: vi.fn(),
    fillRect: vi.fn(),
    measureText: vi.fn((text: string) => ({ width: text.length * 10 })),
    fillText: vi.fn((text: string) => {
      texts.push(text)
    }),
  }
  const canvas = {
    width: 0,
    height: 0,
    getContext: vi.fn(() => ctx),
  } as unknown as HTMLCanvasElement
  return { canvas, ctx, texts }
}

describe("categories-index-share (Give v120E, DOS/Give#1604)", () => {
  it("computes exact BigInt VND separation above Number.MAX_SAFE_INTEGER and enforces <= 99% cap", () => {
    const bigDisbursed = 9_007_199_254_740_993n
    const bigExplained = 9_007_199_254_740_992n // 1 VND unexplained!
    const model = buildCategoriesIndexCardModel({
      overview: {
        categoryCount: 2,
        publicCampaignCount: 5,
        liveCampaignCount: 3,
        verifiedInflowVnd: "10000000000000000",
        disbursedVnd: bigDisbursed,
        explainedOutVnd: bigExplained,
        unexplainedOutCount: 0, // caller claims 0, but exact BigInt delta is 1n!
        disbursementsExplainedPercent: 100, // caller falsely claims 100%
        contributorsCount: 120,
      },
      summaries: SAMPLE_SUMMARIES,
      origin: "https://give.vn",
    })

    expect(model.mode).toBe("live")
    expect(model.exactAmounts).toEqual({
      verifiedInflowVnd: 10_000_000_000_000_000n,
      disbursedVnd: bigDisbursed,
      explainedOutVnd: bigExplained,
      unexplainedOutVnd: 1n,
    })
    expect(model.metrics?.[2].valueText).toBe("99%")
    expect(model.metrics?.[2].tone).toBe("warning")
    expect(model.statusBadgeTone).toBe("warning")
    expect(model.caveatLines.some((l) => l.includes("cần đối chiếu"))).toBe(true)

    // Summary unexplained row also blocks 100% claim even when overview claims 0
    const summaryMismatch = buildCategoriesIndexCardModel({
      overview: SAMPLE_OVERVIEW,
      summaries: [
        {
          category: { slug: "y-te", name: "Y tế" },
          benchmark: {
            campaignCount: 4,
            verifiedInflowVnd: 200_000_000,
            disbursedVnd: 100_000_000,
            explainedOutVnd: 99_000_000,
            unexplainedOutCount: 2,
            disbursementsExplainedPercent: 100,
          },
        },
      ],
      origin: "https://give.vn",
    })
    expect(summaryMismatch.metrics?.[2].valueText).toBe("99%")
    expect(summaryMismatch.topCauses[0]?.explainedText).toBe("99%")
    expect(summaryMismatch.caveatLines.some((l) => l.includes("2 khoản chi chưa giải trình"))).toBe(true)

    // Malformed unexplainedOutCount fails closed (never emits 100%)
    const malformed = buildCategoriesIndexCardModel({
      overview: {
        ...SAMPLE_OVERVIEW,
        unexplainedOutCount: Number.NaN,
      },
      origin: "https://give.vn",
    })
    expect(malformed.metrics?.[2].valueText).toBe("Chưa có")
    expect(malformed.statusBadgeTone).toBe("warning")
  })

  it("orders top causes deterministically, renders UTC+7 date, honest captions, and scopes ?type= filters", () => {
    const model = buildCategoriesIndexCardModel({
      overview: SAMPLE_OVERVIEW,
      summaries: SAMPLE_SUMMARIES,
      origin: "https://beta.give.vn",
    })

    expect(model.mode).toBe("live")
    expect(model.filename).toBe(CATEGORIES_INDEX_CARD_DEFAULT_FILENAME)
    expect(model.canonicalUrl).toBe("https://beta.give.vn/danh-muc")
    expect(model.subtitle).toContain("31/12/2026")
    expect(model.topCauses.map((c) => c.slug)).toEqual(["giao-duc", "y-te", "sang-tao"])
    expect(model.metrics?.[2].valueText).toBe("100%")
    expect(model.metrics?.[2].tone).toBe("brand")

    const caption = buildCategoriesIndexShareCaption(model)
    expect(caption).toContain("Chỉ số minh bạch theo lĩnh vực trên Give.vn")
    expect(caption).toContain("500.000.000 ₫")
    expect(caption).toContain("100%")
    expect(caption).toContain("Giáo dục")
    expect(caption).toContain("https://beta.give.vn/danh-muc")
    expect(detectTextPiiKinds(caption)).toEqual([])
    expect(containsGvCode(caption)).toBe(false)
    expect(caption).not.toContain("\u2014")
    expect(caption).not.toMatch(BANNED_JARGON_RE)
    expect(caption).not.toMatch(FORBIDDEN_TAX_RE)

    const giveModel = buildCategoriesIndexCardModel({
      overview: SAMPLE_OVERVIEW,
      typeFilter: "give",
      origin: "https://give.vn",
    })
    expect(giveModel.filename).toBe("give-danh-muc-tu-thien.png")
    expect(giveModel.canonicalUrl).toBe("https://give.vn/danh-muc?type=give")
    expect(giveModel.title).toContain("Từ thiện")

    expect(buildCategoriesIndexCardFilename("back")).toBe("give-danh-muc-du-an-sang-tao.png")
    expect(buildCategoriesIndexCardFilename(null)).toBe(CATEGORIES_INDEX_CARD_DEFAULT_FILENAME)
  })

  it("never fabricates 0 ₫ when overview is null, empty, truncated, or all non-VND", () => {
    const unavailable = buildCategoriesIndexCardModel({ overview: null, origin: "https://give.vn" })
    expect(unavailable.mode).toBe("charter")
    expect(unavailable.fallbackReason).toBe("unavailable")
    const unavailableCaption = buildCategoriesIndexShareCaption(unavailable)
    expect(unavailableCaption).not.toContain("0 ₫")
    expect(unavailableCaption).not.toMatch(/giải trình.*0%/i)

    const empty = buildCategoriesIndexCardModel({
      overview: { ...SAMPLE_OVERVIEW, publicCampaignCount: 0, liveCampaignCount: 0 },
      origin: "https://give.vn",
    })
    expect(empty.mode).toBe("charter")
    expect(empty.fallbackReason).toBe("empty")

    const truncatedZero = buildCategoriesIndexCardModel({
      overview: { ...SAMPLE_OVERVIEW, publicCampaignCount: 0, isTruncated: true, limit: null },
      origin: "https://give.vn",
    })
    expect(truncatedZero.mode).toBe("charter")
    expect(truncatedZero.fallbackReason).toBe("unavailable")
    expect(truncatedZero.caveatLines[0]).toContain("một phần các chiến dịch công khai")
    expect(truncatedZero.caveatLines[0]).not.toContain("5.000")

    const allNonVnd = buildCategoriesIndexCardModel({
      overview: {
        categoryCount: 1,
        publicCampaignCount: 2,
        liveCampaignCount: 1,
        verifiedInflowVnd: 0,
        disbursedVnd: 0,
        explainedOutVnd: 0,
        unexplainedOutCount: 0,
        disbursementsExplainedPercent: null,
        excludedNonVndCampaignCount: 2,
        isTruncated: true,
        limit: 5000,
      },
      origin: "https://give.vn",
    })
    expect(allNonVnd.mode).toBe("live")
    expect(allNonVnd.exactAmounts).toBeNull()
    expect(allNonVnd.metrics?.[1].valueText).toBe("Chưa có")
    expect(allNonVnd.caveatLines.some((l) => l.includes("ngoài VND"))).toBe(true)
    expect(allNonVnd.caveatLines.some((l) => l.includes("5.000 chiến dịch"))).toBe(true)
    const allNonVndCaption = buildCategoriesIndexShareCaption(allNonVnd)
    expect(allNonVndCaption).not.toContain("0 ₫")
  })

  it("enforces Decree 13 zero-PII, zero-GV, #1208 neutrality, benign 'thuê' safety, and zero U+2014", () => {
    const filtered = buildCategoriesIndexCardModel({
      overview: SAMPLE_OVERVIEW,
      summaries: [
        {
          category: { slug: "thue-nha", name: "Hỗ trợ miễn thuê mặt bằng" },
          benchmark: { campaignCount: 2, verifiedInflowVnd: 10_000_000, unexplainedOutCount: 0 },
        },
        {
          category: { slug: "bon-mat-nang", name: "Lớp học bốn mặt mặt đón nắng" },
          benchmark: { campaignCount: 2, verifiedInflowVnd: 9_000_000, unexplainedOutCount: 0 },
        },
        {
          category: { slug: "thue-thue", name: "Hỗ trợ thuê thuê nhà trọ" },
          benchmark: { campaignCount: 2, verifiedInflowVnd: 8_000_000, unexplainedOutCount: 0 },
        },
        {
          category: { slug: "bad-khau-tru-start", name: "Khấu trừ chi phí học tập" },
          benchmark: { campaignCount: 3, verifiedInflowVnd: 99_000_000, unexplainedOutCount: 0 },
        },
        {
          category: { slug: "bad-thue-thue-tndn", name: "Hỗ trợ thuê thuê TNDN" },
          benchmark: { campaignCount: 3, verifiedInflowVnd: 99_000_000, unexplainedOutCount: 0 },
        },
        {
          category: { slug: "bad-thue-tndn", name: "Hỗ trợ miễn thuê TNDN" },
          benchmark: { campaignCount: 3, verifiedInflowVnd: 99_000_000, unexplainedOutCount: 0 },
        },
        {
          category: { slug: "bad-tax", name: "Khấu trừ thuế 20% TT 96/2015" },
          benchmark: { campaignCount: 3, verifiedInflowVnd: 99_000_000, unexplainedOutCount: 0 },
        },
        {
          category: { slug: "bad-tax-nfd", name: "Miễn thuế TNDN".normalize("NFD") },
          benchmark: { campaignCount: 3, verifiedInflowVnd: 99_000_000, unexplainedOutCount: 0 },
        },
        {
          category: { slug: "bad-jargon", name: "Hỗ trợ NAPAS Tingee DOSafe" },
          benchmark: { campaignCount: 3, verifiedInflowVnd: 99_000_000, unexplainedOutCount: 0 },
        },
        {
          category: { slug: "bad-emdash", name: "Giáo dục \u2014 Y tế" },
          benchmark: { campaignCount: 3, verifiedInflowVnd: 99_000_000, unexplainedOutCount: 0 },
        },
      ],
      origin: "https://evil.example",
    })

    expect(filtered.canonicalUrl).toBe("https://give.vn/danh-muc")
    expect(filtered.topCauses.map((c) => c.slug)).toEqual(["thue-nha", "bon-mat-nang", "thue-thue"])

    const guarded = buildCategoriesIndexCardModel({
      overview: SAMPLE_OVERVIEW,
      origin: "https://beta.give.vn",
      forceGuard: true,
    })
    expect(guarded.mode).toBe("charter")
    expect(guarded.fallbackReason).toBe("guard")
    expect(guarded.canonicalUrl).toBe("https://give.vn/danh-muc")
  })

  it("renders 1080x1080 PNG canvas cleanly for live + charter modes and returns false without context", () => {
    const { canvas, texts } = createMockCanvas()
    const liveModel = buildCategoriesIndexCardModel({
      overview: { ...SAMPLE_OVERVIEW, isTruncated: true, excludedNonVndCampaignCount: 1 },
      summaries: SAMPLE_SUMMARIES,
      origin: "https://give.vn",
    })
    expect(renderCategoriesIndexCardCanvas(canvas, liveModel)).toBe(true)
    expect(canvas.width).toBe(CATEGORIES_INDEX_CARD_SIZE)
    expect(canvas.height).toBe(CATEGORIES_INDEX_CARD_SIZE)
    expect(texts.join("\n")).toContain("LĨNH VỰC NỔI BẬT")
    expect(texts.join("\n")).toContain("give.vn · 0% phí nền tảng · Give không giữ tiền")
    expect(texts.join("\n")).not.toContain("\u2014")

    const charterCanvas = createMockCanvas()
    const charterModel = buildCategoriesIndexCardModel({ overview: null })
    expect(renderCategoriesIndexCardCanvas(charterCanvas.canvas, charterModel)).toBe(true)
    expect(charterCanvas.texts.join("\n")).toContain("Tài khoản riêng theo Nghị định 93/2021")

    const noCtx = { width: 0, height: 0, getContext: () => null } as unknown as HTMLCanvasElement
    expect(renderCategoriesIndexCardCanvas(noCtx, liveModel)).toBe(false)

    // Neutral top-cause row ("Chưa có" when no disbursements yet) uses muted gray, never brand green
    const fillStylesAtChuaCo: string[] = []
    const neutralCanvas = createMockCanvas()
    const origFillText = neutralCanvas.ctx.fillText
    neutralCanvas.ctx.fillText = vi.fn((text: string) => {
      if (text === "Chưa có") fillStylesAtChuaCo.push(neutralCanvas.ctx.fillStyle)
      origFillText(text)
    })
    const neutralModel = buildCategoriesIndexCardModel({
      overview: {
        ...SAMPLE_OVERVIEW,
        isTruncated: true,
        excludedNonVndCampaignCount: 1,
        unexplainedOutCount: 1,
        disbursementsExplainedPercent: 99,
      },
      summaries: [
        {
          category: { slug: "y-te", name: "Y tế", applies_to: "both" },
          benchmark: {
            campaignCount: 2,
            verifiedInflowVnd: 100_000_000,
            disbursedVnd: 0,
            explainedOutVnd: 0,
            unexplainedOutCount: 0,
            disbursementsExplainedPercent: null,
          },
        },
        ...SAMPLE_SUMMARIES.slice(1, 3),
      ],
      typeFilter: "give",
      origin: "https://give.vn",
    })
    expect(neutralModel.subtitle).toContain("nhóm danh mục phù hợp")
    expect(neutralModel.subtitle).not.toContain("toàn danh mục")
    expect(neutralModel.caveatLines.some((l) => l.includes("danh mục dùng chung"))).toBe(true)
    expect(renderCategoriesIndexCardCanvas(neutralCanvas.canvas, neutralModel)).toBe(true)
    expect(fillStylesAtChuaCo).toContain("#5B6270")
    expect(fillStylesAtChuaCo).not.toContain("#047857")
    expect(neutralCanvas.texts.join("\n")).toContain("Phạm vi tổng hợp")

    // Fractional 0 < count/limit < 1 fails closed instead of fabricating 0
    const fractional = buildCategoriesIndexCardModel({
      overview: { ...SAMPLE_OVERVIEW, publicCampaignCount: 0.5, isTruncated: true, limit: 0.5 },
      origin: "https://give.vn",
    })
    expect(fractional.fallbackReason).toBe("unavailable")
    expect(fractional.caveatLines[0]).not.toContain("mới tính 0 ")

    // Malformed non-VND amounts never trigger allCampaignsNonVnd and warning tone stays visible
    const malformedNonVnd = buildCategoriesIndexCardModel({
      overview: {
        categoryCount: 1,
        publicCampaignCount: 2,
        verifiedInflowVnd: Number.NaN,
        disbursedVnd: 0,
        explainedOutVnd: 0,
        unexplainedOutCount: 1,
        excludedNonVndCampaignCount: 2,
      },
      origin: "https://give.vn",
    })
    expect(malformedNonVnd.metrics?.[2].tone).toBe("warning")
  })

  it("stays strictly client-safe with zero server/Supabase/AI imports and zero U+2014 em-dashes", () => {
    const filePath = join(dirname(fileURLToPath(import.meta.url)), "categories-index-share.ts")
    const source = readFileSync(filePath, "utf8")
    expect(source).not.toContain("\u2014")
    expect(source).not.toMatch(/\(\?<[!=]/)
    expect(source).not.toMatch(/from\s+["'](?:@\/server\/|@\/lib\/supabase|server-only|node:|ai["']|@ai-sdk\/)/)
  })
})
