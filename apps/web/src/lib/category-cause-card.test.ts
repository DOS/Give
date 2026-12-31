import { readFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

import { describe, expect, it, vi } from "vitest"

import {
  buildCategoryCauseCardFilename,
  buildCategoryCauseCardModel,
  buildCategoryCauseShareCaption,
  CATEGORY_CAUSE_CARD_DEFAULT_FILENAME,
  CATEGORY_CAUSE_CARD_SIZE,
  renderCategoryCauseCardCanvas,
} from "./category-cause-card"
import type { CategoryBenchmark } from "./category-hubs"
import { containsGvCode } from "./give-share-origin"
import { detectTextPiiKinds } from "./pii-guard"

const FORBIDDEN_1208_TAX_CLAIMS =
  /\b20\s*%|TT\s*96(?:\/2015)?|Thông tư\s*96|96\/2015|thuế\s*TNDN|\bCIT\b|khấu trừ(?:\s+thuế)?|giảm\s*thuế|miễn\s*thuế|tiết kiệm\s*thuế|ưu\s*đãi\s*thuế|hoàn\s*thuế/iu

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
  /\bAI Gateway\b/i,
  /\bSupabase\b/i,
  /\bPostgres\b/i,
  /\bVercel\b/i,
]

function makeBenchmark(overrides: Partial<CategoryBenchmark> = {}): CategoryBenchmark {
  return {
    campaignCount: 4,
    liveCampaignCount: 2,
    verifiedInflowVnd: 120_000_000,
    disbursedVnd: 90_000_000,
    explainedOutVnd: 90_000_000,
    unexplainedOutVnd: 0,
    unexplainedOutCount: 0,
    disbursementsExplainedPercent: 100,
    refundedVnd: 0,
    contributorsCount: 65,
    publishedImpactReportCount: 1,
    excludedNonVndCampaignCount: 0,
    ...overrides,
  }
}

function makeFakeCanvas() {
  const texts: string[] = []
  const ctx = {
    fillStyle: "",
    strokeStyle: "",
    lineWidth: 0,
    font: "",
    textAlign: "left",
    textBaseline: "top",
    fillRect: vi.fn(),
    beginPath: vi.fn(),
    moveTo: vi.fn(),
    lineTo: vi.fn(),
    quadraticCurveTo: vi.fn(),
    closePath: vi.fn(),
    fill: vi.fn(),
    stroke: vi.fn(),
    fillText: vi.fn((text: string) => {
      texts.push(String(text))
    }),
    measureText: vi.fn((text: string) => ({ width: String(text).length * 9 })),
  }
  const canvas = {
    width: 0,
    height: 0,
    getContext: vi.fn(() => ctx),
  } as unknown as HTMLCanvasElement
  return { canvas, ctx, texts }
}

describe("category-cause-card (Give v117E, DOS/Give#1571)", () => {
  it("builds a live 1080x1080 model & share caption with full metrics and honest caveats", () => {
    const model = buildCategoryCauseCardModel({
      slug: "giao-duc",
      categoryName: "Giáo dục",
      benchmark: makeBenchmark({ excludedNonVndCampaignCount: 2 }),
      isTruncated: true,
      ledgerLimit: 5000,
      generatedAt: "2026-12-30T18:00:00.000Z", // 2026-12-31 in UTC+7
      origin: "https://give.vn",
    })!

    expect(model).not.toBeNull()
    expect(model.width).toBe(CATEGORY_CAUSE_CARD_SIZE)
    expect(model.height).toBe(CATEGORY_CAUSE_CARD_SIZE)
    expect(model.mode).toBe("live")
    expect(model.fallbackReason).toBeNull()
    expect(model.filename).toBe("give-danh-muc-giao-duc.png")
    expect(model.canonicalUrl).toBe("https://give.vn/danh-muc/giao-duc")
    expect(model.subtitle).toContain("31/12/2026")
    expect(model.metrics?.[0].valueText).toBe("4")
    expect(model.metrics?.[1].valueText).toBe("120.000.000 ₫")
    expect(model.metrics?.[2].valueText).toBe("100%")
    expect(model.metrics?.[2].tone).toBe("brand")
    expect(model.metrics?.[3].valueText).toBe("65")
    expect(model.caveatLines.join(" ")).toContain("2 chiến dịch dùng đơn vị ngoài VND")
    expect(model.caveatLines.join(" ")).toContain("5.000 chiến dịch công khai đầu tiên")

    const caption = buildCategoryCauseShareCaption(model)
    expect(caption).toContain("Minh bạch danh mục Giáo dục trên Give.vn")
    expect(caption).toContain("120.000.000 ₫")
    expect(caption).toContain("100%")
    expect(caption).toContain("5.000 chiến dịch công khai đầu tiên")
    expect(caption).toContain("2 chiến dịch dùng đơn vị ngoài VND")
    expect(caption).toContain("https://give.vn/danh-muc/giao-duc")
    expect(caption).not.toContain("\u2014")
    expect(detectTextPiiKinds(caption)).toEqual([])
    expect(containsGvCode(caption)).toBe(false)
  })

  it("renders an honest neutral charter card when benchmark is null or campaignCount === 0 without fabricating 0 VND or 0%", () => {
    const unavailable = buildCategoryCauseCardModel({
      slug: "y-te",
      categoryName: "Y tế",
      benchmark: null,
      origin: "https://give.vn",
    })!
    expect(unavailable.mode).toBe("charter")
    expect(unavailable.fallbackReason).toBe("unavailable")
    expect(unavailable.metrics).toBeNull()
    expect(unavailable.principles).toHaveLength(3)
    const unavailableCaption = buildCategoryCauseShareCaption(unavailable)
    expect(unavailableCaption).not.toContain("0 ₫")
    expect(unavailableCaption).not.toMatch(/giải trình[^\n]*0%/i)
    expect(unavailableCaption).toContain("0% phí nền tảng")
    expect(unavailableCaption).toContain("https://give.vn/danh-muc/y-te")

    const empty = buildCategoryCauseCardModel({
      slug: "y-te",
      categoryName: "Y tế",
      benchmark: makeBenchmark({
        campaignCount: 0,
        liveCampaignCount: 0,
        verifiedInflowVnd: 0,
        disbursedVnd: 0,
        explainedOutVnd: 0,
        contributorsCount: 0,
        disbursementsExplainedPercent: null,
      }),
      origin: "https://give.vn",
    })!
    expect(empty.mode).toBe("charter")
    expect(empty.fallbackReason).toBe("empty")
    const emptyCaption = buildCategoryCauseShareCaption(empty)
    expect(emptyCaption).not.toContain("0 ₫")
    expect(emptyCaption).not.toMatch(/giải trình[^\n]*0%/i)
    expect(emptyCaption).toContain("chưa có chiến dịch công khai")
  })

  it("caps explained disbursement percent at <= 99% when unexplained outflows exist or ledger totals disagree, and allows bare 20% computed metric without tripping #1208 tax guard", () => {
    const unexplained = buildCategoryCauseCardModel({
      slug: "giao-duc",
      categoryName: "Giáo dục",
      benchmark: makeBenchmark({
        disbursedVnd: 100_000_000,
        explainedOutVnd: 100_000_000,
        unexplainedOutCount: 1,
        disbursementsExplainedPercent: 100,
      }),
      origin: "https://give.vn",
    })!
    expect(unexplained.statusBadgeTone).toBe("warning")
    expect(unexplained.metrics?.[2].valueText).toBe("99%")
    expect(unexplained.metrics?.[2].tone).toBe("warning")
    expect(unexplained.caveatLines.join(" ")).toContain("1 khoản chi chưa giải trình")

    const twentyPercent = buildCategoryCauseCardModel({
      slug: "giao-duc",
      categoryName: "Giáo dục",
      benchmark: makeBenchmark({
        disbursedVnd: 100_000_000,
        explainedOutVnd: 20_000_000,
        unexplainedOutCount: 2,
        disbursementsExplainedPercent: 20,
      }),
      origin: "https://give.vn",
    })!
    expect(twentyPercent.mode).toBe("live")
    expect(twentyPercent.metrics?.[2].valueText).toBe("20%")
    const caption20 = buildCategoryCauseShareCaption(twentyPercent)
    expect(caption20).toContain("Chi tiêu đã giải trình: 20%")
  })

  it("fails closed on invalid slugs, untrusted origins, Decree 13 PII, GV... codes, and #1208 tax claims", () => {
    expect(buildCategoryCauseCardModel({ slug: "../evil", categoryName: "Giáo dục" })).toBeNull()
    expect(buildCategoryCauseCardFilename("../evil")).toBe(CATEGORY_CAUSE_CARD_DEFAULT_FILENAME)
    expect(buildCategoryCauseCardFilename("GVABC123")).toBe(CATEGORY_CAUSE_CARD_DEFAULT_FILENAME)

    const piiCategory = buildCategoryCauseCardModel({
      slug: "giao-duc",
      categoryName: "Học bổng 0901234567 GVABC123 test@example.com",
      benchmark: makeBenchmark(),
      origin: "https://evil.example",
    })!
    expect(piiCategory.canonicalUrl).toBe("https://give.vn/danh-muc/giao-duc")
    expect(detectTextPiiKinds(piiCategory.categoryName)).toEqual([])
    expect(containsGvCode(piiCategory.categoryName)).toBe(false)

    const taxClaimCategory = buildCategoryCauseCardModel({
      slug: "giao-duc",
      categoryName: "Giáo dục khấu trừ thuế 20% TT 96/2015",
      benchmark: makeBenchmark(),
      origin: "https://give.vn",
    })!
    expect(taxClaimCategory.mode).toBe("charter")
    expect(taxClaimCategory.fallbackReason).toBe("guard")
    expect(taxClaimCategory.title).not.toMatch(FORBIDDEN_1208_TAX_CLAIMS)

    const caption = buildCategoryCauseShareCaption(taxClaimCategory)
    expect(caption).not.toMatch(FORBIDDEN_1208_TAX_CLAIMS)
    expect(caption).not.toContain("\u2014")
  })

  it("renders live and charter cards onto Canvas 2D cleanly and returns false when context is unavailable", () => {
    const liveModel = buildCategoryCauseCardModel({
      slug: "giao-duc",
      categoryName: "Giáo dục",
      benchmark: makeBenchmark({ excludedNonVndCampaignCount: 1 }),
      isTruncated: true,
      ledgerLimit: 5000,
      origin: "https://give.vn",
    })!
    const liveFake = makeFakeCanvas()
    expect(renderCategoryCauseCardCanvas(liveFake.canvas, liveModel)).toBe(true)
    expect(liveFake.canvas.width).toBe(1080)
    expect(liveFake.canvas.height).toBe(1080)
    expect(liveFake.texts.join(" ")).toContain("120.000.000 ₫")
    expect(liveFake.texts.join(" ")).toContain("100%")
    expect(liveFake.texts.join(" ")).toContain("5.000 chiến dịch")
    expect(liveFake.texts.join(" ")).not.toContain("\u2014")

    const charterModel = buildCategoryCauseCardModel({
      slug: "giao-duc",
      categoryName: "Giáo dục",
      benchmark: null,
      origin: "https://give.vn",
    })!
    const charterFake = makeFakeCanvas()
    expect(renderCategoryCauseCardCanvas(charterFake.canvas, charterModel)).toBe(true)
    expect(charterFake.texts.join(" ")).toContain("Tài khoản riêng theo Nghị định 93/2021")
    expect(charterFake.texts.join(" ")).not.toContain("0 ₫")

    const noCtxCanvas = { width: 0, height: 0, getContext: () => null } as unknown as HTMLCanvasElement
    expect(renderCategoryCauseCardCanvas(noCtxCanvas, liveModel)).toBe(false)
    expect(renderCategoryCauseCardCanvas(null as unknown as HTMLCanvasElement, liveModel)).toBe(false)
  })

  it("keeps category-cause-card.ts strictly client-safe, em-dash-free, jargon-free, and #1208-neutral", () => {
    const filePath = join(dirname(fileURLToPath(import.meta.url)), "category-cause-card.ts")
    const source = readFileSync(filePath, "utf8")
    expect(source).not.toContain("\u2014")
    expect(source).not.toMatch(/from\s+["'](?:@\/server\/|@\/lib\/supabase|server-only|node:|ai["']|@ai-sdk\/|react)/)
    const withoutComments = source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/[^\n]*/g, "")
    const withoutRegexLiterals = withoutComments.replace(
      /const FORBIDDEN_(?:LEGAL_TAX|JARGON)_RE =[\s\S]*?(?=\n\n|\/\*\*)/g,
      ""
    )
    for (const pattern of BANNED_JARGON_PATTERNS) {
      expect(withoutRegexLiterals).not.toMatch(pattern)
    }
    expect(withoutRegexLiterals).not.toMatch(FORBIDDEN_1208_TAX_CLAIMS)
  })
})
