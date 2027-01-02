// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from "vitest"

import {
  LAUNCH_DRAFT_SESSION_STORAGE_KEY,
  MAX_LAUNCH_DRAFT_GOAL_VND,
  readLaunchDraftSession,
  writeLaunchDraftSession,
} from "@/app/tao-chien-dich/launch-draft"
import {
  buildCrowdfundingCsv,
  buildCrowdfundingCsvFilename,
  buildCrowdfundingHowToJsonLd,
  calculateCrowdfundingBudget,
  CROWDFUNDING_CALCULATOR_FAQS,
  CROWDFUNDING_PROJECT_PRESETS,
  DEFAULT_CROWDFUNDING_INPUT,
  MAX_FIXED_COST_VND,
  MAX_MOQ,
  MAX_SAFE_CALC_VND,
  MAX_SHIPPING_RATE_VND,
  MAX_UNIT_COST_VND,
  parsePercentInput,
  parseWholeNumberInput,
  SHIPPING_PRESETS,
  stageCrowdfundingLaunchDraft,
} from "@/lib/crowdfunding-calculator"
import { safeJsonLd } from "@/lib/jsonld"
import { detectTextPiiKinds } from "@/lib/pii-guard"

beforeEach(() => {
  window.sessionStorage.clear()
  vi.restoreAllMocks()
})

describe("crowdfunding-calculator engine", () => {
  it("computes exact whole-VND budget, blended shipping, reserves, and savings for the default preset", () => {
    const res = calculateCrowdfundingBudget(DEFAULT_CROWDFUNDING_INPUT)

    // blended shipping: 22,000 * 55% + 32,000 * 45% = 12,100 + 14,400 = 26,500
    expect(res.blendedShippingPerUnitVnd).toBe(26_500)
    // direct production: 500 * 120,000 = 60,000,000
    expect(res.directProductionVnd).toBe(60_000_000)
    // packaging: 500 * 15,000 = 7,500,000
    expect(res.totalPackagingVnd).toBe(7_500_000)
    // shipping: 500 * 26,500 = 13,250,000
    expect(res.totalShippingVnd).toBe(13_250_000)
    // variable subtotal: 80,750,000; base cost with 25,000,000 fixed = 105,750,000
    expect(res.variableSubtotalVnd).toBe(80_750_000)
    expect(res.baseCostVnd).toBe(105_750_000)
    // marketing 8% of 105,750,000 = 8,460,000 -> subtotal = 114,210,000
    expect(res.marketingSampleVnd).toBe(8_460_000)
    // contingency 10% of 114,210,000 = 11,421,000 -> preTax = 125,631,000
    expect(res.contingencyVnd).toBe(11_421_000)
    expect(res.preTaxGoalVnd).toBe(125_631_000)
    // tax provision default 0% (neutral per #1208)
    expect(res.taxProvisionVnd).toBe(0)
    expect(res.minimumGoalVnd).toBe(125_631_000)
    expect(res.isZeroMoq).toBe(false)
    expect(res.overflowCapped).toBe(false)

    // Platform comparison: Give.vn 0% vs international 5% + 4% = 9%
    expect(res.comparison.giveFeePercent).toBe(0)
    expect(res.comparison.giveFeeVnd).toBe(0)
    expect(res.comparison.intlTotalFeePercent).toBe(9)
    expect(res.comparison.intlFeeVnd).toBe(11_306_790)
    expect(res.comparison.savedVnd).toBe(11_306_790)
    expect(res.comparison.intlNetReceivedVnd).toBe(125_631_000 - 11_306_790)
    expect(res.comparison.intlFeeLowVnd).toBe(Math.round(125_631_000 * 0.08))
    expect(res.comparison.intlFeeHighVnd).toBe(Math.round(125_631_000 * 0.1))
    expect(res.comparison.intlGrossTargetNeededVnd).toBeGreaterThan(res.minimumGoalVnd)
    expect(res.comparison.intlGrossTargetNeededVnd * 0.91).toBeGreaterThanOrEqual(res.minimumGoalVnd - 1)

    // All 5 suggested pricing tiers exist with positive monotonic unit prices for first 3 tiers
    expect(res.pricingTiers.map((t) => t.id)).toEqual([
      "super_early_bird",
      "early_bird",
      "standard",
      "combo_2",
      "combo_5",
    ])
    const [superEarly, earlyBird, standard, combo2, combo5] = res.pricingTiers
    expect(superEarly.priceVnd).toBeGreaterThanOrEqual(res.unitFullyLoadedCostVnd)
    expect(earlyBird.priceVnd).toBeGreaterThanOrEqual(superEarly.priceVnd)
    expect(standard.priceVnd).toBeGreaterThanOrEqual(earlyBird.priceVnd)
    expect(combo2.unitsPerPack).toBe(2)
    expect(combo2.pricePerUnitVnd).toBeLessThanOrEqual(standard.pricePerUnitVnd)
    expect(combo5.unitsPerPack).toBe(5)
    expect(combo5.pricePerUnitVnd).toBeLessThanOrEqual(combo2.pricePerUnitVnd)
    expect(res.breakEvenUnits).toBe(standard.breakEvenPacks)
    expect(res.breakEvenUnits).toBeGreaterThan(0)
    expect(res.breakEvenUnits).toBeLessThanOrEqual(DEFAULT_CROWDFUNDING_INPUT.moq)
  })

  it("handles MOQ = 0 safely with zero NaN, Infinity, or division-by-zero", () => {
    const res = calculateCrowdfundingBudget({
      ...DEFAULT_CROWDFUNDING_INPUT,
      moq: 0,
      taxProvisionPercent: 5,
    })

    expect(res.isZeroMoq).toBe(true)
    expect(res.directProductionVnd).toBe(0)
    expect(res.totalPackagingVnd).toBe(0)
    expect(res.totalShippingVnd).toBe(0)
    expect(res.unitFullyLoadedCostVnd).toBe(0)
    expect(res.breakEvenUnits).toBe(0)
    expect(res.breakEvenPercentOfMoq).toBe(0)
    expect(Number.isFinite(res.minimumGoalVnd)).toBe(true)
    expect(res.minimumGoalVnd).toBeGreaterThan(0)
    expect(res.taxProvisionVnd).toBeGreaterThan(0)
    for (const tier of res.pricingTiers) {
      expect(Number.isFinite(tier.priceVnd)).toBe(true)
      expect(Number.isFinite(tier.breakEvenPacks)).toBe(true)
      expect(tier.priceVnd).toBe(0)
      expect(tier.breakEvenPacks).toBe(0)
    }
  })

  it("clamps extreme inputs and prevents overflow beyond MAX_SAFE_CALC_VND", () => {
    const res = calculateCrowdfundingBudget({
      moq: MAX_MOQ * 10,
      unitProductionCostVnd: MAX_UNIT_COST_VND * 5,
      packagingCostVnd: 10_000_000,
      fixedSetupCostVnd: MAX_FIXED_COST_VND * 2,
      innerCityShippingVnd: MAX_SHIPPING_RATE_VND * 2,
      interProvinceShippingVnd: MAX_SHIPPING_RATE_VND * 2,
      innerCitySharePercent: 150,
      contingencyPercent: 99,
      marketingSamplePercent: 99,
      taxProvisionPercent: 99,
      intlCardFxPercent: 99,
    })

    expect(res.normalizedInput.moq).toBe(MAX_MOQ)
    expect(res.normalizedInput.unitProductionCostVnd).toBe(MAX_UNIT_COST_VND)
    expect(res.normalizedInput.innerCitySharePercent).toBe(100)
    expect(res.normalizedInput.contingencyPercent).toBe(50)
    expect(res.normalizedInput.taxProvisionPercent).toBe(30)
    expect(res.normalizedInput.intlCardFxPercent).toBe(5)
    expect(res.overflowCapped).toBe(true)
    expect(res.minimumGoalVnd).toBe(MAX_SAFE_CALC_VND)
    expect(Number.isSafeInteger(res.minimumGoalVnd)).toBe(true)
    expect(Number.isSafeInteger(res.comparison.intlGrossTargetNeededVnd)).toBe(true)
    expect(res.unitFullyLoadedCostVnd).toBeGreaterThanOrEqual(res.unitDirectCostVnd)
    expect(res.comparison.intlExtraTargetVnd).toBe(res.comparison.intlGrossTargetNeededVnd - res.minimumGoalVnd)
    expect(buildCrowdfundingCsv(res)).toContain("Cảnh báo giới hạn số tiền")
  })

  it("keeps gross-up math coherent when goal is near MAX_SAFE_CALC_VND", () => {
    const res = calculateCrowdfundingBudget({
      moq: 1,
      unitProductionCostVnd: 0,
      packagingCostVnd: 0,
      fixedSetupCostVnd: 10_000_000_000,
      shippingPresetId: "custom",
      innerCityShippingVnd: 0,
      interProvinceShippingVnd: 0,
      innerCitySharePercent: 100,
      contingencyPercent: 0,
      marketingSamplePercent: 0,
      taxProvisionPercent: 0,
      intlCardFxPercent: 4,
    })
    expect(res.overflowCapped).toBe(false)
    expect(res.comparison.intlExtraTargetVnd).toBe(res.comparison.intlGrossTargetNeededVnd - res.minimumGoalVnd)
  })

  it("computes coherent gross-up when goal reaches near-cap via unit cost", () => {
    const res = calculateCrowdfundingBudget({
      moq: 10_000,
      unitProductionCostVnd: 95_000_000,
      packagingCostVnd: 0,
      fixedSetupCostVnd: 0,
      shippingPresetId: "custom",
      innerCityShippingVnd: 0,
      interProvinceShippingVnd: 0,
      innerCitySharePercent: 100,
      contingencyPercent: 0,
      marketingSamplePercent: 0,
      taxProvisionPercent: 0,
      intlCardFxPercent: 4,
    })
    expect(res.minimumGoalVnd).toBe(950_000_000_000)
    expect(res.comparison.intlGrossTargetNeededVnd).toBeGreaterThan(res.minimumGoalVnd)
    expect(res.comparison.intlExtraTargetVnd).toBe(res.comparison.intlGrossTargetNeededVnd - res.minimumGoalVnd)
  })

  it("handles NaN, Infinity, and negative numeric inputs cleanly", () => {
    const res = calculateCrowdfundingBudget({
      moq: Number.NaN,
      unitProductionCostVnd: -5000,
      packagingCostVnd: Number.POSITIVE_INFINITY,
      fixedSetupCostVnd: -100,
      innerCitySharePercent: -20,
      contingencyPercent: Number.NaN,
      marketingSamplePercent: -10,
      taxProvisionPercent: Number.NaN,
      intlCardFxPercent: 0,
    })

    expect(res.isZeroMoq).toBe(true)
    expect(res.minimumGoalVnd).toBe(0)
    expect(res.comparison.intlCardFxPercent).toBe(3)
    expect(res.comparison.intlTotalFeePercent).toBe(8)
    expect(res.comparison.savedVnd).toBe(0)
  })

  it("calculates clean results for every project preset and shipping preset", () => {
    for (const preset of CROWDFUNDING_PROJECT_PRESETS) {
      const res = calculateCrowdfundingBudget(preset.input)
      expect(res.minimumGoalVnd).toBeGreaterThan(0)
      expect(res.breakEvenUnits).toBeGreaterThan(0)
      expect(res.comparison.savedVnd).toBeGreaterThan(0)
      expect(res.pricingTiers).toHaveLength(5)
    }
    expect(SHIPPING_PRESETS.map((p) => p.id)).toEqual(["ghtk", "ghn", "viettel_post", "custom"])
  })

  it("parses whole numbers and localized percentages accurately", () => {
    expect(parseWholeNumberInput("120.000", 1_000_000)).toBe(120_000)
    expect(parseWholeNumberInput("120,000 ₫", 1_000_000)).toBe(120_000)
    expect(parseWholeNumberInput("0", 1_000_000)).toBe(0)
    expect(parseWholeNumberInput("", 1_000_000)).toBe(0)
    expect(parseWholeNumberInput("1.5", 1_000_000)).toBeNull()
    expect(parseWholeNumberInput("-100", 1_000_000)).toBeNull()
    expect(parseWholeNumberInput("abc", 1_000_000)).toBeNull()

    expect(parsePercentInput("8,5%", 0, 50)).toBe(8.5)
    expect(parsePercentInput("12.3", 0, 50)).toBe(12.3)
    expect(parsePercentInput("99", 0, 50)).toBe(50)
    expect(parsePercentInput("", 3, 5)).toBe(3)
    expect(parsePercentInput("-5", 0, 50)).toBeNull()
    expect(parsePercentInput("abc", 0, 50)).toBeNull()
  })
})

describe("CSV export & formula-injection neutralization", () => {
  it("exports UTF-8 BOM RFC-4180 CSV and neutralizes formula triggers in project labels", () => {
    const payloads = [
      "=CMD|' /C calc'!A0",
      "+1+2",
      "-SUM(A1:A2)",
      "@SUM(1+1)",
      "\t=1+1",
      '\u200B=HYPERLINK("https://evil.example")',
    ]

    for (const payload of payloads) {
      const res = calculateCrowdfundingBudget({
        ...DEFAULT_CROWDFUNDING_INPUT,
        projectLabel: payload,
      })
      const csv = buildCrowdfundingCsv(res)
      expect(csv.startsWith("\uFEFF")).toBe(true)
      expect(csv).toContain("MỤC TIÊU GỌI VỐN TỐI THIỂU")
      expect(csv).toContain("Give.vn (VietQR trực tiếp)")
      expect(csv).toContain("không phải tư vấn thuế")
      // Neutralized formula cell begins with single quote after CSV quoting rules
      const firstDataLine = csv.slice(1).split("\r\n")[1]
      expect(firstDataLine).toMatch(/^Tên dự án \(nhãn cục bộ\),"?[']/)
    }
  })

  it("builds safe ASCII CSV filenames from Vietnamese project labels", () => {
    expect(buildCrowdfundingCsvFilename("Dự án Board Game Địa Phương")).toBe("du-an-board-game-dia-phuong-give.csv")
    expect(buildCrowdfundingCsvFilename("../../etc/passwd")).toBe("etc-passwd-give.csv")
    expect(buildCrowdfundingCsvFilename("")).toBe("du-toan-goi-von-give.csv")
  })
})

describe("CWE-598 safe launch handoff", () => {
  it("stages only non-PII creative goal into sessionStorage when empty", () => {
    expect(stageCrowdfundingLaunchDraft(125_631_000)).toBe("staged")
    expect(readLaunchDraftSession()).toMatchObject({
      kind: "creative",
      campaignType: "back",
      title: "",
      goalVnd: 125_631_000,
    })
  })

  it("preserves an existing charity or creative draft untouched", () => {
    writeLaunchDraftSession({ kind: "charity", title: "Học bổng vùng cao", goalVnd: 50_000_000 })
    expect(stageCrowdfundingLaunchDraft(125_631_000)).toBe("preserved")
    expect(readLaunchDraftSession()).toMatchObject({
      kind: "charity",
      campaignType: "give",
      title: "Học bổng vùng cao",
      goalVnd: 50_000_000,
    })

    window.sessionStorage.clear()
    writeLaunchDraftSession({ kind: "creative", title: "Sách ảnh 2027", goalVnd: 80_000_000 })
    expect(stageCrowdfundingLaunchDraft(200_000_000)).toBe("preserved")
    expect(readLaunchDraftSession()).toMatchObject({
      kind: "creative",
      title: "Sách ảnh 2027",
      goalVnd: 80_000_000,
    })
  })

  it("caps staged goal to MAX_LAUNCH_DRAFT_GOAL_VND and rejects invalid goals", () => {
    expect(stageCrowdfundingLaunchDraft(0)).toBe("invalid")
    expect(stageCrowdfundingLaunchDraft(-100)).toBe("invalid")
    expect(stageCrowdfundingLaunchDraft(Number.NaN)).toBe("invalid")
    expect(window.sessionStorage.getItem(LAUNCH_DRAFT_SESSION_STORAGE_KEY)).toBeNull()

    expect(stageCrowdfundingLaunchDraft(MAX_LAUNCH_DRAFT_GOAL_VND + 500)).toBe("staged")
    expect(readLaunchDraftSession()?.goalVnd).toBe(MAX_LAUNCH_DRAFT_GOAL_VND)
  })

  it("degrades gracefully when sessionStorage throws", () => {
    vi.spyOn(window.sessionStorage, "getItem").mockImplementation(() => {
      throw new Error("SecurityError")
    })
    vi.spyOn(window.sessionStorage, "setItem").mockImplementation(() => {
      throw new Error("SecurityError")
    })
    expect(stageCrowdfundingLaunchDraft(100_000_000)).toBe("unavailable")
  })
})

describe("HowTo JSON-LD & editorial hygiene", () => {
  it("emits Decree-13-safe HowTo JSON-LD serializable with safeJsonLd and zero U+2014 em-dashes", () => {
    const howTo = buildCrowdfundingHowToJsonLd("https://give.vn")
    const serialized = safeJsonLd(howTo)
    expect(detectTextPiiKinds(serialized)).toEqual([])
    const parsed = JSON.parse(serialized) as { "@type": string; url?: string; step: unknown[] }
    expect(parsed["@type"]).toBe("HowTo")
    expect(parsed.step).toHaveLength(4)

    for (const faq of CROWDFUNDING_CALCULATOR_FAQS) {
      expect(faq.question).not.toContain("\u2014")
      expect(faq.answer).not.toContain("\u2014")
    }
  })
})
