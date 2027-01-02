// @vitest-environment happy-dom
import { readFileSync } from "node:fs"
import { resolve } from "node:path"

import { beforeEach, describe, expect, it, vi } from "vitest"

import {
  MAX_LAUNCH_DRAFT_GOAL_VND,
  MAX_LAUNCH_DRAFT_SUMMARY_LENGTH,
  readLaunchDraftSession,
  writeLaunchDraftSession,
} from "@/app/tao-chien-dich/launch-draft"
import { MAX_SAFE_CALC_VND } from "@/lib/crowdfunding-calculator"
import {
  buildTierPlannerCsv,
  buildTierPlannerCsvFilename,
  buildTierPlannerLaunchStory,
  buildTierPlannerLaunchSummary,
  calculateTierPlanner,
  createAdditionalRewardTier,
  createAdditionalStretchGoal,
  createInitialTierPlannerInput,
  defaultTierPlannerVerticalForPreset,
  formatSignedVnd,
  formatViPercent1,
  MAX_REWARD_TIERS,
  MAX_STRETCH_GOALS,
  MIN_REWARD_TIERS,
  MIN_STRETCH_GOALS,
  stageTierPlannerLaunchDraft,
  TIER_PLANNER_VERTICAL_PRESETS,
} from "@/lib/crowdfunding-tier-planner"
import { detectTextPiiKinds } from "@/lib/pii-guard"

beforeEach(() => {
  window.sessionStorage.clear()
  vi.restoreAllMocks()
})

describe("crowdfunding-tier-planner (Give v142C, DOS/Give#1850)", () => {
  it("exposes starter presets for all 3 priority Give verticals with healthy initial margins and zero em-dashes", () => {
    expect(TIER_PLANNER_VERTICAL_PRESETS.map((p) => p.id)).toEqual(["indie_game", "books_comics", "creative_product"])
    expect(TIER_PLANNER_VERTICAL_PRESETS.map((p) => p.label)).toEqual([
      "Indie Game & Board Game",
      "Sách & Truyện tranh",
      "Sản phẩm sáng tạo giới hạn",
    ])

    for (const preset of TIER_PLANNER_VERTICAL_PRESETS) {
      expect(preset.tiers.length).toBeGreaterThanOrEqual(MIN_REWARD_TIERS)
      expect(preset.tiers.length).toBeLessThanOrEqual(MAX_REWARD_TIERS)
      expect(preset.stretchGoals.length).toBeGreaterThanOrEqual(MIN_STRETCH_GOALS)
      expect(preset.stretchGoals.length).toBeLessThanOrEqual(MAX_STRETCH_GOALS)

      const res = calculateTierPlanner(createInitialTierPlannerInput(preset.id))
      expect(res.negativeTierCount).toBe(0)
      expect(res.thinTierCount).toBe(0)
      expect(res.dangerStretchGoalCount).toBe(0)
      expect(res.warningStretchGoalCount).toBe(0)
      expect(res.totalRevenueVnd).toBeGreaterThan(0)
      expect(res.weightedAveragePledgeVnd).toBeGreaterThan(0)
      expect(res.totalNetProfitVnd).toBeGreaterThan(0)
      expect(res.hasAnyPii).toBe(false)
      expect(JSON.stringify(res)).not.toContain("\u2014")
    }

    expect(defaultTierPlannerVerticalForPreset("board-game")).toBe("indie_game")
    expect(defaultTierPlannerVerticalForPreset("art-book")).toBe("books_comics")
    expect(defaultTierPlannerVerticalForPreset("handmade-craft")).toBe("creative_product")
    expect(defaultTierPlannerVerticalForPreset("tech-gadget")).toBe("creative_product")
  })

  it("computes exact integer-VND per-tier net margin, revenue mix share, weighted avg pledge, and quantity cap clamping", () => {
    const res = calculateTierPlanner({
      verticalId: "indie_game",
      baseGoalVnd: 100_000_000,
      fixedSetupCostVnd: 20_000_000,
      safetyBufferPercent: 15,
      tiers: [
        {
          id: "t1",
          name: "Early Bird",
          unitsPerPack: 1,
          priceVnd: 400_000,
          unitCogsVnd: 150_000,
          domesticShippingVnd: 30_000,
          quantityCap: 50,
          estimatedBackers: 80, // Exceeds cap 50 -> clamped to 50
        },
        {
          id: "t2",
          name: "Tiêu chuẩn",
          unitsPerPack: 1,
          priceVnd: 500_000,
          unitCogsVnd: 150_000,
          domesticShippingVnd: 30_000,
          quantityCap: null,
          estimatedBackers: 100,
        },
        {
          id: "t3",
          name: "Combo 3 bộ",
          unitsPerPack: 3,
          priceVnd: 1_200_000,
          unitCogsVnd: 450_000,
          domesticShippingVnd: 50_000,
          quantityCap: 30,
          estimatedBackers: 25,
        },
      ],
      stretchGoals: [
        { id: "s1", title: "Hộp ép kim", targetPercentOfBaseGoal: 120, addedCostPerUnitVnd: 10_000 },
        { id: "s2", title: "Token gỗ", targetPercentOfBaseGoal: 150, addedCostPerUnitVnd: 20_000 },
      ],
    })

    // Effective backers: 50 (clamped) + 100 + 25 = 175
    expect(res.tiers[0].cappedByLimit).toBe(true)
    expect(res.tiers[0].effectiveBackers).toBe(50)
    expect(res.tiers[0].netMarginPerBackerVnd).toBe(220_000)
    expect(res.tiers[0].netMarginPercent).toBe(55)
    expect(res.tiers[0].revenueVnd).toBe(20_000_000)

    expect(res.tiers[1].revenueVnd).toBe(50_000_000)
    expect(res.tiers[1].netMarginPerBackerVnd).toBe(320_000)
    expect(res.tiers[1].netMarginPercent).toBe(64)

    expect(res.tiers[2].revenueVnd).toBe(30_000_000)
    expect(res.tiers[2].netMarginPerBackerVnd).toBe(700_000)
    expect(res.tiers[2].totalUnits).toBe(75)

    // Total revenue = 20M + 50M + 30M = 100M
    expect(res.totalBackers).toBe(175)
    expect(res.totalUnits).toBe(225)
    expect(res.totalRevenueVnd).toBe(100_000_000)
    expect(res.goalCoveragePercent).toBe(100)
    // Revenue mix shares: 20%, 50%, 30%
    expect(res.tiers[0].revenueMixSharePercent).toBe(20)
    expect(res.tiers[1].revenueMixSharePercent).toBe(50)
    expect(res.tiers[2].revenueMixSharePercent).toBe(30)

    // Weighted avg pledge: round(100_000_000 / 175) = 571_429
    expect(res.weightedAveragePledgeVnd).toBe(571_429)

    // Direct cost: 50*180k (9M) + 100*180k (18M) + 25*500k (12.5M) = 39.5M
    expect(res.totalDirectCostVnd).toBe(39_500_000)
    expect(res.totalContributionProfitVnd).toBe(60_500_000)
    expect(res.totalNetProfitVnd).toBe(40_500_000)
    expect(res.portfolioNetMarginPercent).toBe(40.5)
  })

  it("flags negative-margin and thin-margin tiers cleanly", () => {
    const res = calculateTierPlanner({
      verticalId: "books_comics",
      baseGoalVnd: 50_000_000,
      fixedSetupCostVnd: 5_000_000,
      safetyBufferPercent: 15,
      tiers: [
        {
          id: "loss",
          name: "Early Bird lỗ",
          unitsPerPack: 1,
          priceVnd: 100_000,
          unitCogsVnd: 90_000,
          domesticShippingVnd: 30_000,
          quantityCap: 50,
          estimatedBackers: 40,
        },
        {
          id: "thin",
          name: "Tiêu chuẩn biên mỏng",
          unitsPerPack: 1,
          priceVnd: 200_000,
          unitCogsVnd: 150_000,
          domesticShippingVnd: 25_000,
          quantityCap: null,
          estimatedBackers: 100,
        },
        {
          id: "ok",
          name: "Sưu tầm khỏe",
          unitsPerPack: 1,
          priceVnd: 500_000,
          unitCogsVnd: 180_000,
          domesticShippingVnd: 30_000,
          quantityCap: 50,
          estimatedBackers: 50,
        },
      ],
      stretchGoals: [
        { id: "s1", title: "Bookmark", targetPercentOfBaseGoal: 120, addedCostPerUnitVnd: 5_000 },
        { id: "s2", title: "Postcard", targetPercentOfBaseGoal: 150, addedCostPerUnitVnd: 5_000 },
      ],
    })

    expect(res.tiers[0].marginHealth).toBe("negative")
    expect(res.tiers[0].marginHealthTone).toBe("danger")
    expect(res.tiers[0].netMarginPerBackerVnd).toBe(-20_000)
    expect(res.tiers[0].netMarginPercent).toBe(-20)

    expect(res.tiers[1].marginHealth).toBe("thin")
    expect(res.tiers[1].marginHealthTone).toBe("warning")
    expect(res.tiers[1].netMarginPerBackerVnd).toBe(25_000)
    expect(res.tiers[1].netMarginPercent).toBe(12.5)

    expect(res.tiers[2].marginHealth).toBe("healthy")
    expect(res.tiers[2].marginHealthTone).toBe("brand")

    expect(res.negativeTierCount).toBe(1)
    expect(res.thinTierCount).toBe(1)
  })

  it("accumulates Stretch Goal upgrade costs in ascending % order and warns on safety buffer erosion or negative profit", () => {
    const res = calculateTierPlanner({
      verticalId: "creative_product",
      baseGoalVnd: 100_000_000,
      fixedSetupCostVnd: 20_000_000,
      safetyBufferPercent: 20,
      tiers: [
        {
          id: "t1",
          name: "Early Bird",
          unitsPerPack: 1,
          priceVnd: 500_000,
          unitCogsVnd: 250_000,
          domesticShippingVnd: 30_000,
          quantityCap: 100,
          estimatedBackers: 100,
        },
        {
          id: "t2",
          name: "Tiêu chuẩn",
          unitsPerPack: 1,
          priceVnd: 500_000,
          unitCogsVnd: 250_000,
          domesticShippingVnd: 30_000,
          quantityCap: null,
          estimatedBackers: 100,
        },
        {
          id: "t3",
          name: "Combo 3",
          unitsPerPack: 3,
          priceVnd: 1_500_000,
          unitCogsVnd: 750_000,
          domesticShippingVnd: 90_000,
          quantityCap: 50,
          estimatedBackers: 20,
        },
      ],
      // Intentionally passed unsorted (200% before 120%) to verify ascending unlock accumulation
      stretchGoals: [
        { id: "sg-200", title: "Nâng cấp quá đắt", targetPercentOfBaseGoal: 200, addedCostPerUnitVnd: 160_000 },
        { id: "sg-120", title: "Hộp đẹp vừa túi tiền", targetPercentOfBaseGoal: 120, addedCostPerUnitVnd: 15_000 },
        { id: "sg-150", title: "Phụ kiện làm mỏng biên", targetPercentOfBaseGoal: 150, addedCostPerUnitVnd: 85_000 },
      ],
    })

    // Sorted order must be 120% -> 150% -> 200%
    expect(res.sortedStretchGoals.map((g) => g.id)).toEqual(["sg-120", "sg-150", "sg-200"])
    expect(res.sortedStretchGoals[0].cumulativeAddedCostPerUnitVnd).toBe(15_000)
    expect(res.sortedStretchGoals[1].cumulativeAddedCostPerUnitVnd).toBe(100_000)
    expect(res.sortedStretchGoals[2].cumulativeAddedCostPerUnitVnd).toBe(260_000)

    // 120%: 120M rev, 240 units, direct 67.2M, fixed 20M, upgrade 3.6M -> net 29.2M (24.3% >= 20% safe)
    expect(res.sortedStretchGoals[0].status).toBe("safe")
    expect(res.sortedStretchGoals[0].warningMessage).toBe("")

    // 150%: 150M rev, 300 units, direct 84M, fixed 20M, upgrade 30M -> net 16M (10.7% < 20% warning!)
    expect(res.sortedStretchGoals[1].status).toBe("warning")
    expect(res.sortedStretchGoals[1].netMarginAfterStretchPercent).toBeLessThan(20)
    expect(res.sortedStretchGoals[1].warningMessage).toContain("ngưỡng dự phòng an toàn")
    expect(res.sortedStretchGoals[1].maxSafeCumulativeUpgradePerUnitVnd).toBeGreaterThan(0)

    // 200%: cumulative 260k/unit > 220k per-unit tier margin -> negative net profit AND eroded tiers -> danger!
    expect(res.sortedStretchGoals[2].status).toBe("danger")
    expect(res.sortedStretchGoals[2].erodedNegativeTierCount).toBe(3)
    expect(res.sortedStretchGoals[2].netProfitAfterStretchVnd).toBeLessThan(0)
    expect(res.warningStretchGoalCount).toBe(1)
    expect(res.dangerStretchGoalCount).toBe(1)
  })

  it("handles zero goal, zero backers, NaN, negative values, and BigInt overflow cleanly without NaN or Infinity", () => {
    const zeroRes = calculateTierPlanner({
      verticalId: "indie_game",
      baseGoalVnd: 0,
      fixedSetupCostVnd: -500,
      safetyBufferPercent: Number.NaN,
      tiers: [
        {
          id: "z1",
          name: "",
          unitsPerPack: 0,
          priceVnd: 0,
          unitCogsVnd: 0,
          domesticShippingVnd: 0,
          quantityCap: 0,
          estimatedBackers: 0,
        },
      ],
      stretchGoals: [{ id: "zs1", title: "", targetPercentOfBaseGoal: 50, addedCostPerUnitVnd: -10 }],
    })

    expect(zeroRes.baseGoalVnd).toBe(0)
    expect(zeroRes.fixedSetupCostVnd).toBe(0)
    expect(zeroRes.totalRevenueVnd).toBe(0)
    expect(zeroRes.weightedAveragePledgeVnd).toBe(0)
    expect(zeroRes.tiers[0].unitsPerPack).toBe(1)
    expect(zeroRes.stretchGoals[0].targetPercentOfBaseGoal).toBe(105)
    expect(zeroRes.stretchGoals[0].status).toBe("warning")
    expect(Number.isFinite(zeroRes.portfolioNetMarginPercent)).toBe(true)

    const hugeRes = calculateTierPlanner({
      verticalId: "indie_game",
      baseGoalVnd: MAX_SAFE_CALC_VND,
      fixedSetupCostVnd: 0,
      safetyBufferPercent: 15,
      tiers: [
        {
          id: "h1",
          name: "Siêu gói",
          unitsPerPack: 20,
          priceVnd: 100_000_000,
          unitCogsVnd: 10_000_000,
          domesticShippingVnd: 100_000,
          quantityCap: null,
          estimatedBackers: 100_000,
        },
      ],
      stretchGoals: [{ id: "hs1", title: "Mốc lớn", targetPercentOfBaseGoal: 500, addedCostPerUnitVnd: 1_000_000 }],
    })

    expect(hugeRes.overflowCapped).toBe(true)
    expect(hugeRes.totalRevenueVnd).toBe(MAX_SAFE_CALC_VND)
    expect(Number.isSafeInteger(hugeRes.totalRevenueVnd)).toBe(true)
    expect(Number.isSafeInteger(hugeRes.totalNetProfitVnd)).toBe(true)
  })

  it("exports RFC-4180 UTF-8 BOM CSV with strict DDE/formula neutralization and Decree 13 PII scrubbing", () => {
    const base = createInitialTierPlannerInput("indie_game")
    const poisoned = calculateTierPlanner({
      ...base,
      tiers: [
        { ...base.tiers[0], name: "=CMD|' /C calc'!A0" },
        { ...base.tiers[1], name: "Gói VIP gọi 0912345678" },
        { ...base.tiers[2], name: "\t+SUM(A1:A5)" },
      ],
      stretchGoals: [
        { ...base.stretchGoals[0], title: '@HYPERLINK("https://evil.example")' },
        { ...base.stretchGoals[1], title: "Liên hệ test@example.com nhận quà" },
      ],
    })

    expect(poisoned.hasAnyPii).toBe(true)

    const csv = buildTierPlannerCsv(poisoned, "=1+1")
    expect(csv.startsWith("\uFEFF")).toBe(true)
    expect(csv).not.toContain("\u2014")
    // Formula triggers neutralized with leading single quote (leading \t stripped & + neutralized)
    expect(csv).toContain("'=CMD|' /C calc'!A0")
    expect(csv).toContain("'+SUM(A1:A5)")
    expect(csv).toContain("'@HYPERLINK(")
    expect(csv).toContain("'=1+1")
    // PII stripped from CSV body
    expect(csv).not.toContain("0912345678")
    expect(csv).not.toContain("test@example.com")
    expect(detectTextPiiKinds(csv)).toEqual([])

    // Filename fails closed on PII (including punctuation-split phone numbers that become hyphenated slugs)
    expect(buildTierPlannerCsvFilename("Board game 0912345678", "indie_game")).toBe("bac-qua-indie-board-game-give.csv")
    expect(buildTierPlannerCsvFilename("0912!345!678", "indie_game")).toBe("bac-qua-indie-board-game-give.csv")
    expect(buildTierPlannerCsvFilename("Đại Việt Kỳ Sử", "indie_game")).toBe("bac-qua-dai-viet-ky-su-give.csv")

    // Multi-space / tab-split PII collapsed by sanitizeEditableLabel is still caught and scrubbed
    const splitPii = calculateTierPlanner({
      ...base,
      tiers: [
        { ...base.tiers[0], name: "Early Bird 09123    45678" },
        { ...base.tiers[1], name: "Tiêu chuẩn" },
        { ...base.tiers[2], name: "Sưu tầm" },
      ],
      stretchGoals: [
        { ...base.stretchGoals[0], title: "Quà 001203\t\t\t\t045678" },
        { ...base.stretchGoals[1], title: "Hộp đẹp" },
      ],
    })
    expect(splitPii.hasAnyPii).toBe(true)
    expect(splitPii.tiers[0].namePii.hasPii).toBe(true)
    expect(splitPii.stretchGoals[0].titlePii.hasPii).toBe(true)
    const splitCsv = buildTierPlannerCsv(splitPii)
    expect(splitCsv).not.toContain("09123 45678")
    expect(splitCsv).not.toContain("001203 045678")
  })

  it("respects quantityCap during Stretch Goal projections and flags when all tiers hit their cap below target", () => {
    // High-margin capped Early Bird/VIP + lower-margin uncapped Standard:
    // At 200% (200M), VIP cap (10 * 5M = 50M) cannot scale infinitely -> remaining 150M goes to Standard.
    const capAware = calculateTierPlanner({
      verticalId: "creative_product",
      baseGoalVnd: 100_000_000,
      fixedSetupCostVnd: 10_000_000,
      safetyBufferPercent: 15,
      tiers: [
        {
          id: "vip",
          name: "VIP giới hạn",
          unitsPerPack: 1,
          priceVnd: 5_000_000,
          unitCogsVnd: 500_000,
          domesticShippingVnd: 50_000,
          quantityCap: 10,
          estimatedBackers: 10,
        },
        {
          id: "std",
          name: "Tiêu chuẩn không giới hạn",
          unitsPerPack: 1,
          priceVnd: 500_000,
          unitCogsVnd: 320_000,
          domesticShippingVnd: 30_000,
          quantityCap: null,
          estimatedBackers: 100,
        },
        {
          id: "eb",
          name: "Early Bird",
          unitsPerPack: 1,
          priceVnd: 450_000,
          unitCogsVnd: 320_000,
          domesticShippingVnd: 30_000,
          quantityCap: 20,
          estimatedBackers: 0,
        },
      ],
      stretchGoals: [
        { id: "s1", title: "Mốc 200%", targetPercentOfBaseGoal: 200, addedCostPerUnitVnd: 10_000 },
        { id: "s2", title: "Mốc 250%", targetPercentOfBaseGoal: 250, addedCostPerUnitVnd: 10_000 },
      ],
    })
    // At 200% (200M): 10 VIP (50M) + 300 Standard (150M) = 310 units (NOT 220 units from naive linear scaling!)
    expect(capAware.sortedStretchGoals[0].projectedUnitsAtMilestone).toBe(310)
    expect(capAware.sortedStretchGoals[0].exceedsTotalTierCap).toBe(false)

    // When EVERY tier is capped below 200% target revenue -> exceedsTotalTierCap warning fires
    const allCapped = calculateTierPlanner({
      verticalId: "creative_product",
      baseGoalVnd: 100_000_000,
      fixedSetupCostVnd: 10_000_000,
      safetyBufferPercent: 15,
      tiers: [
        {
          id: "c1",
          name: "Bậc 1",
          unitsPerPack: 1,
          priceVnd: 500_000,
          unitCogsVnd: 100_000,
          domesticShippingVnd: 20_000,
          quantityCap: 100,
          estimatedBackers: 100,
        },
        {
          id: "c2",
          name: "Bậc 2",
          unitsPerPack: 1,
          priceVnd: 500_000,
          unitCogsVnd: 100_000,
          domesticShippingVnd: 20_000,
          quantityCap: 100,
          estimatedBackers: 100,
        },
        {
          id: "c3",
          name: "Bậc 3",
          unitsPerPack: 1,
          priceVnd: 500_000,
          unitCogsVnd: 100_000,
          domesticShippingVnd: 20_000,
          quantityCap: 50,
          estimatedBackers: 0,
        },
      ],
      stretchGoals: [
        { id: "sc1", title: "Mốc 200%", targetPercentOfBaseGoal: 200, addedCostPerUnitVnd: 10_000 },
        { id: "sc2", title: "Mốc 300%", targetPercentOfBaseGoal: 300, addedCostPerUnitVnd: 10_000 },
      ],
    })
    expect(allCapped.sortedStretchGoals[0].exceedsTotalTierCap).toBe(true)
    expect(allCapped.sortedStretchGoals[0].status).toBe("warning")
    expect(allCapped.sortedStretchGoals[0].statusLabel).toBe("Vượt tổng trần suất")
  })

  it("stages CWE-598-safe sessionStorage handoff with Decree 13 PII scrubbing, zero private COGS, and existing-draft protection", () => {
    const base = createInitialTierPlannerInput("books_comics")
    const poisoned = calculateTierPlanner({
      ...base,
      tiers: [
        { ...base.tiers[0], name: "Early Bird LH 0987654321", unitCogsVnd: 99_999 },
        { ...base.tiers[1], name: "Tiêu chuẩn Sách Bìa Mềm", unitCogsVnd: 88_888 },
        { ...base.tiers[2], name: "Bản Sưu Tầm — Deluxe", unitCogsVnd: 77_777 },
      ],
      stretchGoals: [
        { ...base.stretchGoals[0], title: "Bìa áo ép kim — phiên bản đặc biệt" },
        { ...base.stretchGoals[1], title: "Chuyển khoản STK 012345678901 VCB" },
      ],
    })

    const summary = buildTierPlannerLaunchSummary(poisoned)
    const story = buildTierPlannerLaunchStory(poisoned)

    expect(summary.length).toBeLessThanOrEqual(MAX_LAUNCH_DRAFT_SUMMARY_LENGTH)
    expect(summary).not.toContain("\u2014")
    expect(story).not.toContain("\u2014")
    // Zero PII in summary or story
    expect(story).not.toContain("0987654321")
    expect(story).not.toContain("012345678901")
    expect(detectTextPiiKinds(summary)).toEqual([])
    expect(detectTextPiiKinds(story)).toEqual([])
    // Never exposes private COGS in public campaign story draft
    expect(story).not.toContain("99.999")
    expect(story).not.toContain("88.888")
    expect(story).not.toContain("77.777")
    // Preserves clean public tier names & prices
    expect(story).toContain("Tiêu chuẩn Sách Bìa Mềm")
    expect(story).toContain("Bản Sưu Tầm - Deluxe")
    expect(story).toContain("Bậc quà #1")
    expect(story).toContain("Mốc mở rộng 150%")

    // 1. Fresh sessionStorage -> stages creative draft
    expect(stageTierPlannerLaunchDraft(poisoned)).toBe("staged")
    const staged = readLaunchDraftSession()
    expect(staged).toMatchObject({
      kind: "creative",
      campaignType: "back",
      goalVnd: Math.min(poisoned.baseGoalVnd, MAX_LAUNCH_DRAFT_GOAL_VND),
      summary,
      story,
    })

    // 1b. Second handoff after editing tiers refreshes unmodified planner draft automatically (never stale!)
    const revised = calculateTierPlanner({
      ...base,
      baseGoalVnd: 95_000_000,
      tiers: [{ ...base.tiers[0], priceVnd: 299_000 }, ...base.tiers.slice(1)],
    })
    expect(stageTierPlannerLaunchDraft(revised)).toBe("staged")
    expect(readLaunchDraftSession()?.goalVnd).toBe(95_000_000)
    expect(readLaunchDraftSession()?.story).toContain("299.000 ₫")

    // 2. Bare creative goal-only draft from budget calculator -> safely enriched
    window.sessionStorage.clear()
    writeLaunchDraftSession({ kind: "creative", title: "", goalVnd: 125_000_000 })
    expect(stageTierPlannerLaunchDraft(poisoned)).toBe("staged")
    expect(readLaunchDraftSession()?.story).toBe(story)

    // 3. Existing user draft with title or charity kind -> preserved, never clobbered
    window.sessionStorage.clear()
    writeLaunchDraftSession({ kind: "charity", title: "Bản nháp từ thiện cũ", goalVnd: 50_000_000 })
    expect(stageTierPlannerLaunchDraft(poisoned)).toBe("preserved")
    expect(readLaunchDraftSession()).toMatchObject({
      kind: "charity",
      title: "Bản nháp từ thiện cũ",
      goalVnd: 50_000_000,
    })

    // 4. Zero goal & zero revenue -> invalid
    const emptyRes = calculateTierPlanner({
      verticalId: "indie_game",
      baseGoalVnd: 0,
      fixedSetupCostVnd: 0,
      safetyBufferPercent: 15,
      tiers: [
        {
          id: "e1",
          name: "Trống",
          unitsPerPack: 1,
          priceVnd: 0,
          unitCogsVnd: 0,
          domesticShippingVnd: 0,
          quantityCap: null,
          estimatedBackers: 0,
        },
      ],
      stretchGoals: [],
    })
    expect(stageTierPlannerLaunchDraft(emptyRes)).toBe("invalid")

    // 5. Storage unavailable -> returns unavailable gracefully
    window.sessionStorage.clear()
    const setSpy = vi.spyOn(window.sessionStorage, "setItem").mockImplementation(() => {
      throw new Error("QuotaExceeded")
    })
    expect(stageTierPlannerLaunchDraft(poisoned)).toBe("unavailable")
    setSpy.mockRestore()
  })

  it("creates unique additional tiers/stretch goals, formats signed VND & percentages, and avoids Safari <16.4 lookbehind regexes", () => {
    const initial = createInitialTierPlannerInput("indie_game")
    const addedTier = createAdditionalRewardTier(initial.tiers, "indie_game")
    expect(initial.tiers.some((t) => t.id === addedTier.id)).toBe(false)
    expect(addedTier.unitsPerPack).toBe(5)

    const addedGoal = createAdditionalStretchGoal(initial.stretchGoals.slice(0, 2))
    expect(addedGoal.targetPercentOfBaseGoal).toBe(200)

    expect(formatSignedVnd(250_000)).toBe("+250.000 ₫")
    expect(formatSignedVnd(-50_000)).toBe("-50.000 ₫")
    expect(formatSignedVnd(0)).toBe("0 ₫")
    expect(formatViPercent1(58.2)).toBe("58,2%")
    expect(formatViPercent1(-0)).toBe("0,0%")

    // Static Safari <16.4 lookbehind & em-dash guard on module source
    const src = readFileSync(resolve(__dirname, "crowdfunding-tier-planner.ts"), "utf8")
    expect(src).not.toMatch(/\(\?<[!=]/)
  })
})
