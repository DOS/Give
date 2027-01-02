import {
  MAX_LAUNCH_DRAFT_GOAL_VND,
  MAX_LAUNCH_DRAFT_STORY_LENGTH,
  MAX_LAUNCH_DRAFT_SUMMARY_LENGTH,
  readLaunchDraftSession,
  writeLaunchDraftSession,
} from "@/app/tao-chien-dich/launch-draft"
import {
  formatGroupedInteger,
  MAX_FIXED_COST_VND,
  MAX_SAFE_CALC_VND,
  type CrowdfundingProjectPresetId,
  type StageLaunchDraftOutcome,
} from "@/lib/crowdfunding-calculator"
import {
  inspectTeaserTextPii,
  scrubTeaserText,
  type CrowdfundingVerticalId,
  type TeaserPiiInspection,
} from "@/lib/crowdfunding-readiness"
import { buildCsv, csvFilenameSlug, type CsvCell } from "@/lib/csv"
import { formatVnd } from "@/lib/format"

/**
 * Pure deterministic integer-VND / BigInt-safe Reward Tier Ladder & Stretch Goal
 * Margin Designer for `/du-toan-goi-von` (Give v142C, DOS/Give#1850).
 *
 * Strict invariants:
 * - 100% browser-local & SSR-safe: zero `server-only`, `node:*`, Supabase, React,
 *   or AI SDK imports; zero network calls; zero cookies; 0 đồng AI spend.
 * - Lookbehind-free regexes only (Safari < 16.4 safe).
 * - Zero U+2014 em-dashes in rendered labels, copy, CSV, or handoff payloads.
 * - Strict BigInt integer-VND math: zero float drift, NaN, Infinity, or div-by-zero.
 * - Strict Decree 13/2023/NĐ-CP zero-PII fail-closed scrubbing for `sessionStorage`
 *   handoff into `/tao-chien-dich?kind=creative`, CSV export, and downloaded filenames.
 */

export const MIN_REWARD_TIERS = 3 as const
export const MAX_REWARD_TIERS = 5 as const
export const MIN_STRETCH_GOALS = 2 as const
export const MAX_STRETCH_GOALS = 3 as const

export const MAX_TIER_NAME_LENGTH = 64
export const MAX_STRETCH_GOAL_TITLE_LENGTH = 72
export const MAX_TIER_PRICE_VND = 100_000_000
export const MAX_TIER_COGS_VND = 100_000_000
export const MAX_TIER_SHIPPING_VND = 5_000_000
export const MAX_TIER_UNITS_PER_PACK = 20
export const MAX_TIER_QUANTITY_CAP = 100_000
export const MAX_TIER_ESTIMATED_BACKERS = 100_000
export const MIN_STRETCH_TARGET_PERCENT = 105
export const MAX_STRETCH_TARGET_PERCENT = 500
export const MAX_STRETCH_UPGRADE_COST_VND = 50_000_000

export const DEFAULT_SAFETY_BUFFER_PERCENT = 15
export const MIN_SAFETY_BUFFER_PERCENT = 5
export const MAX_SAFETY_BUFFER_PERCENT = 40
export const THIN_TIER_MARGIN_PERCENT = 20

const TIER_PLANNER_LAST_STAGED_KEY = "give_tier_planner_last_staged_v1"

export type RewardTierMarginHealth = "healthy" | "thin" | "negative"
export type RewardTierBadgeTone = "brand" | "warning" | "danger"
export type StretchGoalMarginStatus = "safe" | "warning" | "danger"

export interface RewardTierDraftInput {
  readonly id: string
  readonly name: string
  readonly unitsPerPack: number
  readonly priceVnd: number
  readonly unitCogsVnd: number
  readonly domesticShippingVnd: number
  readonly quantityCap: number | null
  readonly estimatedBackers: number
}

export interface StretchGoalDraftInput {
  readonly id: string
  readonly title: string
  readonly targetPercentOfBaseGoal: number
  readonly addedCostPerUnitVnd: number
}

export interface TierPlannerVerticalPreset {
  readonly id: CrowdfundingVerticalId
  readonly label: string
  readonly shortLabel: string
  readonly summary: string
  readonly defaultBaseGoalVnd: number
  readonly defaultFixedSetupCostVnd: number
  readonly defaultSafetyBufferPercent: number
  readonly tiers: readonly RewardTierDraftInput[]
  readonly stretchGoals: readonly StretchGoalDraftInput[]
}

export interface TierPlannerInput {
  readonly verticalId: CrowdfundingVerticalId
  readonly baseGoalVnd: number
  readonly fixedSetupCostVnd: number
  readonly safetyBufferPercent: number
  readonly tiers: readonly RewardTierDraftInput[]
  readonly stretchGoals: readonly StretchGoalDraftInput[]
}

export interface CalculatedRewardTier {
  readonly id: string
  readonly index: number
  readonly name: string
  readonly unitsPerPack: number
  readonly priceVnd: number
  readonly unitCogsVnd: number
  readonly domesticShippingVnd: number
  readonly quantityCap: number | null
  readonly estimatedBackers: number
  readonly effectiveBackers: number
  readonly cappedByLimit: boolean
  readonly totalCostPerBackerVnd: number
  readonly netMarginPerBackerVnd: number
  readonly netMarginPercent: number
  readonly revenueVnd: number
  readonly totalDirectCostVnd: number
  readonly totalNetProfitVnd: number
  readonly totalUnits: number
  readonly revenueMixSharePercent: number
  readonly backerMixSharePercent: number
  readonly marginHealth: RewardTierMarginHealth
  readonly marginHealthLabel: string
  readonly marginHealthTone: RewardTierBadgeTone
  readonly namePii: TeaserPiiInspection
}

export interface CalculatedStretchGoal {
  readonly id: string
  readonly index: number
  readonly unlockOrder: number
  readonly title: string
  readonly targetPercentOfBaseGoal: number
  readonly targetRevenueVnd: number
  readonly addedCostPerUnitVnd: number
  readonly cumulativeAddedCostPerUnitVnd: number
  readonly projectedUnitsAtMilestone: number
  readonly projectedDirectCostVnd: number
  readonly cumulativeUpgradeCostVnd: number
  readonly netProfitAfterStretchVnd: number
  readonly netMarginAfterStretchPercent: number
  readonly maxSafeCumulativeUpgradePerUnitVnd: number
  readonly erodedNegativeTierCount: number
  readonly exceedsTotalTierCap: boolean
  readonly status: StretchGoalMarginStatus
  readonly statusLabel: string
  readonly statusTone: RewardTierBadgeTone
  readonly warningMessage: string
  readonly titlePii: TeaserPiiInspection
}

export interface TierPlannerCalculationResult {
  readonly verticalId: CrowdfundingVerticalId
  readonly verticalLabel: string
  readonly baseGoalVnd: number
  readonly fixedSetupCostVnd: number
  readonly safetyBufferPercent: number
  readonly overflowCapped: boolean
  readonly totalBackers: number
  readonly totalUnits: number
  readonly totalRevenueVnd: number
  readonly totalDirectCostVnd: number
  readonly totalContributionProfitVnd: number
  readonly totalNetProfitVnd: number
  readonly weightedAveragePledgeVnd: number
  readonly portfolioContributionMarginPercent: number
  readonly portfolioNetMarginPercent: number
  readonly goalCoveragePercent: number
  readonly tiers: readonly CalculatedRewardTier[]
  readonly stretchGoals: readonly CalculatedStretchGoal[]
  readonly sortedStretchGoals: readonly CalculatedStretchGoal[]
  readonly negativeTierCount: number
  readonly thinTierCount: number
  readonly warningStretchGoalCount: number
  readonly dangerStretchGoalCount: number
  readonly hasAnyPii: boolean
}

export const TIER_PLANNER_VERTICAL_PRESETS: readonly TierPlannerVerticalPreset[] = [
  {
    id: "indie_game",
    label: "Indie Game & Board Game",
    shortLabel: "Indie / Board Game",
    summary: "Early Bird, Hộp chuẩn, Bản Deluxe & Combo nhóm 3 bộ",
    defaultBaseGoalVnd: 120_000_000,
    defaultFixedSetupCostVnd: 25_000_000,
    defaultSafetyBufferPercent: 15,
    tiers: [
      {
        id: "tier-early-bird",
        name: "Early Bird (Hộp tiêu chuẩn)",
        unitsPerPack: 1,
        priceVnd: 390_000,
        unitCogsVnd: 135_000,
        domesticShippingVnd: 28_000,
        quantityCap: 100,
        estimatedBackers: 90,
      },
      {
        id: "tier-standard",
        name: "Tiêu chuẩn (Hộp chính thức)",
        unitsPerPack: 1,
        priceVnd: 450_000,
        unitCogsVnd: 135_000,
        domesticShippingVnd: 28_000,
        quantityCap: null,
        estimatedBackers: 160,
      },
      {
        id: "tier-collector",
        name: "Bản Sưu tầm (Deluxe + Artbook)",
        unitsPerPack: 1,
        priceVnd: 750_000,
        unitCogsVnd: 245_000,
        domesticShippingVnd: 35_000,
        quantityCap: 80,
        estimatedBackers: 50,
      },
      {
        id: "tier-group-3",
        name: "Combo nhóm 3 bộ (Group-Buy 3-pack)",
        unitsPerPack: 3,
        priceVnd: 1_190_000,
        unitCogsVnd: 405_000,
        domesticShippingVnd: 45_000,
        quantityCap: 40,
        estimatedBackers: 20,
      },
    ],
    stretchGoals: [
      {
        id: "sg-120",
        title: "Nâng cấp thẻ bài cán mờ + hộp cứng dày",
        targetPercentOfBaseGoal: 120,
        addedCostPerUnitVnd: 18_000,
      },
      {
        id: "sg-150",
        title: "Mở rộng thêm 20 lá bài & khay định hình",
        targetPercentOfBaseGoal: 150,
        addedCostPerUnitVnd: 32_000,
      },
      {
        id: "sg-200",
        title: "Tặng bộ token gỗ khắc laser cho mọi hộp",
        targetPercentOfBaseGoal: 200,
        addedCostPerUnitVnd: 45_000,
      },
    ],
  },
  {
    id: "books_comics",
    label: "Sách & Truyện tranh",
    shortLabel: "Sách & Truyện tranh",
    summary: "Early Bird chữ ký, Bìa mềm, Bìa cứng & Combo nhóm 5 cuốn",
    defaultBaseGoalVnd: 80_000_000,
    defaultFixedSetupCostVnd: 18_000_000,
    defaultSafetyBufferPercent: 15,
    tiers: [
      {
        id: "tier-early-bird",
        name: "Early Bird (Bản bìa mềm có chữ ký)",
        unitsPerPack: 1,
        priceVnd: 220_000,
        unitCogsVnd: 95_000,
        domesticShippingVnd: 26_000,
        quantityCap: 100,
        estimatedBackers: 85,
      },
      {
        id: "tier-standard",
        name: "Tiêu chuẩn (Sách + Bookmark)",
        unitsPerPack: 1,
        priceVnd: 260_000,
        unitCogsVnd: 95_000,
        domesticShippingVnd: 26_000,
        quantityCap: null,
        estimatedBackers: 150,
      },
      {
        id: "tier-collector",
        name: "Bản Sưu tầm (Bìa cứng + Postcard Art)",
        unitsPerPack: 1,
        priceVnd: 450_000,
        unitCogsVnd: 165_000,
        domesticShippingVnd: 32_000,
        quantityCap: 70,
        estimatedBackers: 50,
      },
      {
        id: "tier-group-5",
        name: "Combo nhóm 5 cuốn (Group-Buy 5-pack)",
        unitsPerPack: 5,
        priceVnd: 1_100_000,
        unitCogsVnd: 475_000,
        domesticShippingVnd: 55_000,
        quantityCap: 30,
        estimatedBackers: 15,
      },
    ],
    stretchGoals: [
      {
        id: "sg-120",
        title: "Nâng cấp giấy mỹ thuật định lượng cao + bìa áo",
        targetPercentOfBaseGoal: 120,
        addedCostPerUnitVnd: 10_000,
      },
      {
        id: "sg-150",
        title: "Thêm 16 trang ngoại truyện & minh họa màu",
        targetPercentOfBaseGoal: 150,
        addedCostPerUnitVnd: 16_000,
      },
      {
        id: "sg-200",
        title: "Hộp trượt Slipcase bảo vệ + huy hiệu kim loại",
        targetPercentOfBaseGoal: 200,
        addedCostPerUnitVnd: 24_000,
      },
    ],
  },
  {
    id: "creative_product",
    label: "Sản phẩm sáng tạo giới hạn",
    shortLabel: "Sản phẩm sáng tạo",
    summary: "Early Bird, Bản đợt đầu, Bản đánh số seri & Combo 3 bộ",
    defaultBaseGoalVnd: 100_000_000,
    defaultFixedSetupCostVnd: 20_000_000,
    defaultSafetyBufferPercent: 15,
    tiers: [
      {
        id: "tier-early-bird",
        name: "Early Bird (Phiên bản tiêu chuẩn)",
        unitsPerPack: 1,
        priceVnd: 490_000,
        unitCogsVnd: 185_000,
        domesticShippingVnd: 30_000,
        quantityCap: 80,
        estimatedBackers: 70,
      },
      {
        id: "tier-standard",
        name: "Tiêu chuẩn (Đợt sản xuất đầu tiên)",
        unitsPerPack: 1,
        priceVnd: 590_000,
        unitCogsVnd: 185_000,
        domesticShippingVnd: 30_000,
        quantityCap: null,
        estimatedBackers: 120,
      },
      {
        id: "tier-collector",
        name: "Bản Giới hạn (Đánh số seri + Hộp quà)",
        unitsPerPack: 1,
        priceVnd: 890_000,
        unitCogsVnd: 295_000,
        domesticShippingVnd: 38_000,
        quantityCap: 50,
        estimatedBackers: 35,
      },
      {
        id: "tier-group-3",
        name: "Combo nhóm 3 bộ (Group-Buy 3-pack)",
        unitsPerPack: 3,
        priceVnd: 1_550_000,
        unitCogsVnd: 555_000,
        domesticShippingVnd: 52_000,
        quantityCap: 25,
        estimatedBackers: 15,
      },
    ],
    stretchGoals: [
      {
        id: "sg-120",
        title: "Nâng cấp hộp quà chống sốc + thẻ đánh số",
        targetPercentOfBaseGoal: 120,
        addedCostPerUnitVnd: 20_000,
      },
      {
        id: "sg-150",
        title: "Bổ sung phụ kiện bảo quản & túi vải đi kèm",
        targetPercentOfBaseGoal: 150,
        addedCostPerUnitVnd: 35_000,
      },
      {
        id: "sg-200",
        title: "Phiên bản phối màu đặc biệt + khắc dấu ấn",
        targetPercentOfBaseGoal: 200,
        addedCostPerUnitVnd: 50_000,
      },
    ],
  },
] as const

const MAX_CALC_BIG = BigInt(MAX_SAFE_CALC_VND)
const MAX_DISPLAY_COUNT_BIG = 10_000_000n
const BPS_DENOM = 10_000n
const CONTROL_CHARS_RE = /[\u0000-\u001f\u007f-\u009f]+/g
const EM_DASH_RE = /\u2014/g

export function getTierPlannerVerticalPreset(id: CrowdfundingVerticalId): TierPlannerVerticalPreset {
  return TIER_PLANNER_VERTICAL_PRESETS.find((item) => item.id === id) ?? TIER_PLANNER_VERTICAL_PRESETS[0]
}

export function defaultTierPlannerVerticalForPreset(
  presetId: CrowdfundingProjectPresetId | null
): CrowdfundingVerticalId {
  if (presetId === "board-game") return "indie_game"
  if (presetId === "art-book") return "books_comics"
  return "creative_product"
}

export function createInitialTierPlannerInput(
  verticalId: CrowdfundingVerticalId,
  overrides?: { baseGoalVnd?: number; fixedSetupCostVnd?: number; safetyBufferPercent?: number }
): TierPlannerInput {
  const preset = getTierPlannerVerticalPreset(verticalId)
  return {
    verticalId: preset.id,
    baseGoalVnd: overrides?.baseGoalVnd ?? preset.defaultBaseGoalVnd,
    fixedSetupCostVnd: overrides?.fixedSetupCostVnd ?? preset.defaultFixedSetupCostVnd,
    safetyBufferPercent: overrides?.safetyBufferPercent ?? preset.defaultSafetyBufferPercent,
    tiers: preset.tiers.map((tier) => ({ ...tier })),
    stretchGoals: preset.stretchGoals.map((goal) => ({ ...goal })),
  }
}

export function createAdditionalRewardTier(
  existingTiers: readonly RewardTierDraftInput[],
  verticalId: CrowdfundingVerticalId
): RewardTierDraftInput {
  const usedIds = new Set(existingTiers.map((t) => t.id))
  let seq = existingTiers.length + 1
  while (usedIds.has(`tier-custom-${seq}`)) {
    seq += 1
  }
  const hasGroup5 = existingTiers.some((t) => t.unitsPerPack >= 5)
  const baseTier = existingTiers[1] ?? existingTiers[0] ?? getTierPlannerVerticalPreset(verticalId).tiers[1]
  if (!hasGroup5) {
    const baseUnitPrice = baseTier
      ? Math.max(100_000, Math.trunc(baseTier.priceVnd / Math.max(1, baseTier.unitsPerPack)))
      : 400_000
    const baseUnitCogs = baseTier
      ? Math.max(50_000, Math.trunc(baseTier.unitCogsVnd / Math.max(1, baseTier.unitsPerPack)))
      : 150_000
    return {
      id: `tier-custom-${seq}`,
      name: "Combo nhóm 5 suất (Group-Buy 5-pack)",
      unitsPerPack: 5,
      priceVnd: Math.min(MAX_TIER_PRICE_VND, Math.round((baseUnitPrice * 5 * 85) / 100 / 10_000) * 10_000),
      unitCogsVnd: Math.min(MAX_TIER_COGS_VND, baseUnitCogs * 5),
      domesticShippingVnd: 60_000,
      quantityCap: 20,
      estimatedBackers: 10,
    }
  }
  return {
    id: `tier-custom-${seq}`,
    name: `Bậc ủng hộ mở rộng #${seq}`,
    unitsPerPack: 1,
    priceVnd: Math.min(MAX_TIER_PRICE_VND, (baseTier?.priceVnd ?? 500_000) + 150_000),
    unitCogsVnd: Math.min(MAX_TIER_COGS_VND, (baseTier?.unitCogsVnd ?? 150_000) + 40_000),
    domesticShippingVnd: baseTier?.domesticShippingVnd ?? 30_000,
    quantityCap: 50,
    estimatedBackers: 20,
  }
}

export function createAdditionalStretchGoal(existingGoals: readonly StretchGoalDraftInput[]): StretchGoalDraftInput {
  const usedIds = new Set(existingGoals.map((g) => g.id))
  let seq = existingGoals.length + 1
  while (usedIds.has(`sg-custom-${seq}`)) {
    seq += 1
  }
  const maxPct = existingGoals.reduce((acc, g) => Math.max(acc, g.targetPercentOfBaseGoal), 120)
  const nextPct = Math.min(MAX_STRETCH_TARGET_PERCENT, Math.max(MIN_STRETCH_TARGET_PERCENT, maxPct + 50))
  return {
    id: `sg-custom-${seq}`,
    title: `Quà mở rộng mốc ${nextPct}% mục tiêu`,
    targetPercentOfBaseGoal: nextPct,
    addedCostPerUnitVnd: 25_000,
  }
}

function clampInt(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min
  const truncated = Math.trunc(value)
  if (truncated < min) return min
  if (truncated > max) return max
  return truncated
}

function clampPercent1(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min
  const clamped = Math.min(max, Math.max(min, value))
  return Math.round(clamped * 10) / 10
}

function toBps(percent: number): bigint {
  return BigInt(Math.round(percent * 100))
}

function roundHalfUpUnsignedDivBig(numerator: bigint, denominator: bigint): bigint {
  if (denominator <= 0n || numerator <= 0n) return 0n
  return (numerator + denominator / 2n) / denominator
}

function roundHalfUpSignedDivBig(numerator: bigint, denominator: bigint): bigint {
  if (denominator <= 0n || numerator === 0n) return 0n
  if (numerator > 0n) {
    return (numerator + denominator / 2n) / denominator
  }
  return -((-numerator + denominator / 2n) / denominator)
}

function ceilDivBig(numerator: bigint, denominator: bigint): bigint {
  if (denominator <= 0n || numerator <= 0n) return 0n
  return (numerator + denominator - 1n) / denominator
}

function clampUnsignedBigVnd(value: bigint): { value: number; capped: boolean } {
  if (value <= 0n) return { value: 0, capped: false }
  if (value > MAX_CALC_BIG) return { value: MAX_SAFE_CALC_VND, capped: true }
  return { value: Number(value), capped: false }
}

function clampSignedBigVnd(value: bigint): { value: number; capped: boolean } {
  if (value > MAX_CALC_BIG) return { value: MAX_SAFE_CALC_VND, capped: true }
  if (value < -MAX_CALC_BIG) return { value: -MAX_SAFE_CALC_VND, capped: true }
  return { value: Number(value), capped: false }
}

/** Computes a signed 1-decimal percentage using exact BigInt arithmetic. */
function computeSignedPercent1(numerator: bigint, denominator: bigint): number {
  if (denominator <= 0n || numerator === 0n) return 0
  const scaledTenths = roundHalfUpSignedDivBig(numerator * 1000n, denominator)
  const bounded = scaledTenths > 10_000_000n ? 10_000_000n : scaledTenths < -10_000_000n ? -10_000_000n : scaledTenths
  return Number(bounded) / 10
}

function sanitizeEditableLabel(raw: string | null | undefined, maxLen: number): string {
  if (typeof raw !== "string") return ""
  return raw.replace(CONTROL_CHARS_RE, " ").replace(EM_DASH_RE, " - ").replace(/\s+/g, " ").trim().slice(0, maxLen)
}

/** Inspects both raw and whitespace-collapsed text so control/tab-split digits cannot bypass Decree 13 detection. */
function inspectRawAndCollapsedPii(raw: string | null | undefined, collapsed: string): TeaserPiiInspection {
  const rawPii = inspectTeaserTextPii(raw)
  if (rawPii.hasPii) return rawPii
  return inspectTeaserTextPii(collapsed)
}

function cleanFormattedVnd(amountVnd: number): string {
  const safe = Number.isFinite(amountVnd) ? Math.trunc(amountVnd) : 0
  return formatVnd(safe).replace(/\u00a0/g, " ")
}

export function formatSignedVnd(amountVnd: number): string {
  const safe = Number.isFinite(amountVnd) ? Math.trunc(amountVnd) : 0
  if (safe < 0) {
    return `-${cleanFormattedVnd(Math.abs(safe))}`
  }
  if (safe > 0) {
    return `+${cleanFormattedVnd(safe)}`
  }
  return cleanFormattedVnd(0)
}

export function formatViPercent1(value: number): string {
  const safe = Number.isFinite(value) ? value : 0
  const normalized = Object.is(safe, -0) ? 0 : safe
  return `${normalized.toFixed(1).replace(".", ",")}%`
}

interface IntermediateTier {
  readonly id: string
  readonly index: number
  readonly name: string
  readonly unitsPerPack: number
  readonly priceVnd: number
  readonly unitCogsVnd: number
  readonly domesticShippingVnd: number
  readonly quantityCap: number | null
  readonly estimatedBackers: number
  readonly effectiveBackers: number
  readonly cappedByLimit: boolean
  readonly priceBig: bigint
  readonly totalCostPerBackerBig: bigint
  readonly netMarginPerBackerBig: bigint
  readonly netMarginPercent: number
  readonly revenueBig: bigint
  readonly totalDirectCostBig: bigint
  readonly totalNetProfitBig: bigint
  readonly totalUnitsBig: bigint
  readonly marginHealth: RewardTierMarginHealth
  readonly marginHealthLabel: string
  readonly marginHealthTone: RewardTierBadgeTone
  readonly namePii: TeaserPiiInspection
}

/**
 * Cap-aware milestone projection: holds capped tiers at their `quantityCap` once
 * scaled demand reaches the cap, allocating remaining target revenue across
 * uncapped tiers so stretch-goal margin safety never relies on impossible sales
 * above a limited tier's cap.
 */
function projectMilestoneTotals(
  tiers: readonly IntermediateTier[],
  targetRevenueBig: bigint,
  totalRevenueBig: bigint,
  totalUnitsBig: bigint,
  totalDirectCostBig: bigint
): {
  projectedUnitsBig: bigint
  projectedDirectCostBig: bigint
  exceedsTotalTierCap: boolean
} {
  if (targetRevenueBig <= 0n || totalRevenueBig <= 0n || totalUnitsBig <= 0n) {
    return { projectedUnitsBig: 0n, projectedDirectCostBig: 0n, exceedsTotalTierCap: false }
  }

  const activeTiers = tiers.filter((t) => t.effectiveBackers > 0 && t.priceBig > 0n)
  if (activeTiers.length === 0) {
    return {
      projectedUnitsBig: ceilDivBig(totalUnitsBig * targetRevenueBig, totalRevenueBig),
      projectedDirectCostBig: roundHalfUpUnsignedDivBig(totalDirectCostBig * targetRevenueBig, totalRevenueBig),
      exceedsTotalTierCap: false,
    }
  }

  // Iterative water-filling: freeze any capped tier whose proportional share exceeds its cap.
  const frozen = new Set<number>()
  let frozenRevenueBig = 0n
  let frozenUnitsBig = 0n
  let frozenDirectCostBig = 0n

  for (let pass = 0; pass < activeTiers.length; pass += 1) {
    const remainingTargetBig = targetRevenueBig > frozenRevenueBig ? targetRevenueBig - frozenRevenueBig : 0n
    let unfrozenBaseRevBig = 0n
    for (const tier of activeTiers) {
      if (!frozen.has(tier.index)) {
        unfrozenBaseRevBig += tier.revenueBig
      }
    }
    if (unfrozenBaseRevBig <= 0n || remainingTargetBig <= 0n) {
      break
    }

    let newlyFrozen = false
    for (const tier of activeTiers) {
      if (frozen.has(tier.index) || tier.quantityCap === null) continue
      const capBig = BigInt(tier.quantityCap)
      const capRevenueBig = capBig * tier.priceBig
      // Check if scaled tier revenue >= capRevenueBig:
      // tier.revenueBig * remainingTargetBig >= capRevenueBig * unfrozenBaseRevBig
      if (tier.revenueBig * remainingTargetBig >= capRevenueBig * unfrozenBaseRevBig) {
        frozen.add(tier.index)
        frozenRevenueBig += capRevenueBig
        frozenUnitsBig += capBig * BigInt(tier.unitsPerPack)
        frozenDirectCostBig += capBig * tier.totalCostPerBackerBig
        newlyFrozen = true
      }
    }
    if (!newlyFrozen) break
  }

  let unfrozenBaseRevBig = 0n
  let unfrozenBaseUnitsBig = 0n
  let unfrozenBaseDirectCostBig = 0n
  for (const tier of activeTiers) {
    if (!frozen.has(tier.index)) {
      unfrozenBaseRevBig += tier.revenueBig
      unfrozenBaseUnitsBig += tier.totalUnitsBig
      unfrozenBaseDirectCostBig += tier.totalDirectCostBig
    }
  }

  const remainingTargetBig = targetRevenueBig > frozenRevenueBig ? targetRevenueBig - frozenRevenueBig : 0n

  if (unfrozenBaseRevBig === 0n && remainingTargetBig > 0n) {
    // Every active tier hit its cap below targetRevenueBig -> fall back to proportional scaling above cap and flag it!
    return {
      projectedUnitsBig: ceilDivBig(totalUnitsBig * targetRevenueBig, totalRevenueBig),
      projectedDirectCostBig: roundHalfUpUnsignedDivBig(totalDirectCostBig * targetRevenueBig, totalRevenueBig),
      exceedsTotalTierCap: true,
    }
  }

  const unfrozenProjUnitsBig =
    remainingTargetBig > 0n && unfrozenBaseRevBig > 0n
      ? ceilDivBig(unfrozenBaseUnitsBig * remainingTargetBig, unfrozenBaseRevBig)
      : 0n
  const unfrozenProjDirectCostBig =
    remainingTargetBig > 0n && unfrozenBaseRevBig > 0n
      ? roundHalfUpUnsignedDivBig(unfrozenBaseDirectCostBig * remainingTargetBig, unfrozenBaseRevBig)
      : 0n

  return {
    projectedUnitsBig: frozenUnitsBig + unfrozenProjUnitsBig,
    projectedDirectCostBig: frozenDirectCostBig + unfrozenProjDirectCostBig,
    exceedsTotalTierCap: false,
  }
}

/**
 * Pure deterministic integer-VND / BigInt-safe Reward Tier Ladder & Stretch Goal
 * calculation engine. Computes per-tier net margin (VND & %), weighted average
 * pledge, revenue mix share, total revenue, total net profit, and cumulative
 * cap-aware stretch goal margin erosion against the creator's safety buffer.
 */
export function calculateTierPlanner(input: TierPlannerInput): TierPlannerCalculationResult {
  const preset = getTierPlannerVerticalPreset(input.verticalId)
  const baseGoalVnd = clampInt(input.baseGoalVnd, 0, MAX_SAFE_CALC_VND)
  const fixedSetupCostVnd = clampInt(input.fixedSetupCostVnd, 0, MAX_FIXED_COST_VND)
  const safetyBufferPercent = clampPercent1(
    input.safetyBufferPercent,
    MIN_SAFETY_BUFFER_PERCENT,
    MAX_SAFETY_BUFFER_PERCENT
  )

  const baseGoalBig = BigInt(baseGoalVnd)
  const fixedSetupBig = BigInt(fixedSetupCostVnd)
  const safetyBufferBps = toBps(safetyBufferPercent)

  let overflowCapped = false
  const trackUnsigned = (val: bigint): number => {
    const res = clampUnsignedBigVnd(val)
    if (res.capped) overflowCapped = true
    return res.value
  }
  const trackSigned = (val: bigint): number => {
    const res = clampSignedBigVnd(val)
    if (res.capped) overflowCapped = true
    return res.value
  }
  const trackDisplayCount = (val: bigint): number => {
    if (val <= 0n) return 0
    if (val > MAX_DISPLAY_COUNT_BIG) {
      overflowCapped = true
      return Number(MAX_DISPLAY_COUNT_BIG)
    }
    return Number(val)
  }

  const rawTiers = input.tiers.slice(0, MAX_REWARD_TIERS)
  const rawStretchGoals = input.stretchGoals.slice(0, MAX_STRETCH_GOALS)

  let totalBackersBig = 0n
  let totalUnitsBig = 0n
  let totalRevenueBig = 0n
  let totalDirectCostBig = 0n
  let hasAnyPii = false

  const intermediateTiers: IntermediateTier[] = rawTiers.map((rawTier, idx) => {
    const name = sanitizeEditableLabel(rawTier.name, MAX_TIER_NAME_LENGTH) || `Bậc quà #${idx + 1}`
    const namePii = inspectRawAndCollapsedPii(rawTier.name, name)
    if (namePii.hasPii) hasAnyPii = true

    const unitsPerPack = clampInt(rawTier.unitsPerPack, 1, MAX_TIER_UNITS_PER_PACK)
    const priceVnd = clampInt(rawTier.priceVnd, 0, MAX_TIER_PRICE_VND)
    const unitCogsVnd = clampInt(rawTier.unitCogsVnd, 0, MAX_TIER_COGS_VND)
    const domesticShippingVnd = clampInt(rawTier.domesticShippingVnd, 0, MAX_TIER_SHIPPING_VND)
    const quantityCap =
      rawTier.quantityCap === null || !Number.isFinite(rawTier.quantityCap) || Math.trunc(rawTier.quantityCap) <= 0
        ? null
        : clampInt(rawTier.quantityCap, 1, MAX_TIER_QUANTITY_CAP)
    const estimatedBackers = clampInt(rawTier.estimatedBackers, 0, MAX_TIER_ESTIMATED_BACKERS)
    const cappedByLimit = quantityCap !== null && estimatedBackers > quantityCap
    const effectiveBackers = cappedByLimit && quantityCap !== null ? quantityCap : estimatedBackers

    const priceBig = BigInt(priceVnd)
    const totalCostPerBackerBig = BigInt(unitCogsVnd) + BigInt(domesticShippingVnd)
    const netMarginPerBackerBig = priceBig - totalCostPerBackerBig
    const netMarginPercent =
      priceBig > 0n ? computeSignedPercent1(netMarginPerBackerBig, priceBig) : totalCostPerBackerBig > 0n ? -100 : 0

    const backersBig = BigInt(effectiveBackers)
    const revenueBig = priceBig * backersBig
    const totalDirectCostTierBig = totalCostPerBackerBig * backersBig
    const totalNetProfitTierBig = netMarginPerBackerBig * backersBig
    const tierUnitsBig = backersBig * BigInt(unitsPerPack)

    totalBackersBig += backersBig
    totalUnitsBig += tierUnitsBig
    totalRevenueBig += revenueBig
    totalDirectCostBig += totalDirectCostTierBig

    let marginHealth: RewardTierMarginHealth
    let marginHealthLabel: string
    let marginHealthTone: RewardTierBadgeTone
    if (netMarginPerBackerBig < 0n || (priceBig === 0n && totalCostPerBackerBig > 0n)) {
      marginHealth = "negative"
      marginHealthLabel = "Lỗ mỗi suất"
      marginHealthTone = "danger"
    } else if (priceBig === 0n || netMarginPercent < THIN_TIER_MARGIN_PERCENT) {
      marginHealth = "thin"
      marginHealthLabel = `Biên mỏng (<${THIN_TIER_MARGIN_PERCENT}%)`
      marginHealthTone = "warning"
    } else {
      marginHealth = "healthy"
      marginHealthLabel = "Biên an toàn"
      marginHealthTone = "brand"
    }

    return {
      id: rawTier.id || `tier-${idx + 1}`,
      index: idx,
      name,
      unitsPerPack,
      priceVnd,
      unitCogsVnd,
      domesticShippingVnd,
      quantityCap,
      estimatedBackers,
      effectiveBackers,
      cappedByLimit,
      priceBig,
      totalCostPerBackerBig,
      netMarginPerBackerBig,
      netMarginPercent,
      revenueBig,
      totalDirectCostBig: totalDirectCostTierBig,
      totalNetProfitBig: totalNetProfitTierBig,
      totalUnitsBig: tierUnitsBig,
      marginHealth,
      marginHealthLabel,
      marginHealthTone,
      namePii,
    }
  })

  let negativeTierCount = 0
  let thinTierCount = 0

  const tiers: CalculatedRewardTier[] = intermediateTiers.map((tier) => {
    if (tier.marginHealth === "negative") negativeTierCount += 1
    if (tier.marginHealth === "thin") thinTierCount += 1

    const revenueMixSharePercent = totalRevenueBig > 0n ? computeSignedPercent1(tier.revenueBig, totalRevenueBig) : 0
    const backerMixSharePercent =
      totalBackersBig > 0n ? computeSignedPercent1(BigInt(tier.effectiveBackers), totalBackersBig) : 0

    return {
      id: tier.id,
      index: tier.index,
      name: tier.name,
      unitsPerPack: tier.unitsPerPack,
      priceVnd: tier.priceVnd,
      unitCogsVnd: tier.unitCogsVnd,
      domesticShippingVnd: tier.domesticShippingVnd,
      quantityCap: tier.quantityCap,
      estimatedBackers: tier.estimatedBackers,
      effectiveBackers: tier.effectiveBackers,
      cappedByLimit: tier.cappedByLimit,
      totalCostPerBackerVnd: trackUnsigned(tier.totalCostPerBackerBig),
      netMarginPerBackerVnd: trackSigned(tier.netMarginPerBackerBig),
      netMarginPercent: tier.netMarginPercent,
      revenueVnd: trackUnsigned(tier.revenueBig),
      totalDirectCostVnd: trackUnsigned(tier.totalDirectCostBig),
      totalNetProfitVnd: trackSigned(tier.totalNetProfitBig),
      totalUnits: trackDisplayCount(tier.totalUnitsBig),
      revenueMixSharePercent,
      backerMixSharePercent,
      marginHealth: tier.marginHealth,
      marginHealthLabel: tier.marginHealthLabel,
      marginHealthTone: tier.marginHealthTone,
      namePii: tier.namePii,
    }
  })

  const totalContributionProfitBig = totalRevenueBig - totalDirectCostBig
  const totalNetProfitBig = totalContributionProfitBig - fixedSetupBig
  const weightedAvgPledgeBig = totalBackersBig > 0n ? roundHalfUpUnsignedDivBig(totalRevenueBig, totalBackersBig) : 0n
  const portfolioContributionMarginPercent =
    totalRevenueBig > 0n ? computeSignedPercent1(totalContributionProfitBig, totalRevenueBig) : 0
  const portfolioNetMarginPercent = totalRevenueBig > 0n ? computeSignedPercent1(totalNetProfitBig, totalRevenueBig) : 0
  const goalCoveragePercent = baseGoalBig > 0n ? computeSignedPercent1(totalRevenueBig, baseGoalBig) : 0

  // Stretch Goal cumulative cap-aware margin stress test (sorted ascending by % of base goal)
  const normalizedGoals = rawStretchGoals.map((goal, idx) => {
    const targetPercent = clampInt(goal.targetPercentOfBaseGoal, MIN_STRETCH_TARGET_PERCENT, MAX_STRETCH_TARGET_PERCENT)
    const addedCostPerUnitVnd = clampInt(goal.addedCostPerUnitVnd, 0, MAX_STRETCH_UPGRADE_COST_VND)
    const title = sanitizeEditableLabel(goal.title, MAX_STRETCH_GOAL_TITLE_LENGTH) || `Mốc mở rộng ${targetPercent}%`
    const titlePii = inspectRawAndCollapsedPii(goal.title, title)
    if (titlePii.hasPii) hasAnyPii = true
    return {
      id: goal.id || `sg-${idx + 1}`,
      index: idx,
      title,
      targetPercent,
      addedCostPerUnitVnd,
      titlePii,
    }
  })

  const sortedRawGoals = [...normalizedGoals].sort((a, b) => a.targetPercent - b.targetPercent || a.index - b.index)

  let runningUpgradePerUnitBig = 0n
  let warningStretchGoalCount = 0
  let dangerStretchGoalCount = 0

  const tiersForStress = intermediateTiers.some((t) => t.effectiveBackers > 0)
    ? intermediateTiers.filter((t) => t.effectiveBackers > 0)
    : intermediateTiers

  const sortedStretchGoals: CalculatedStretchGoal[] = sortedRawGoals.map((goal, orderIdx) => {
    runningUpgradePerUnitBig += BigInt(goal.addedCostPerUnitVnd)
    const targetRevenueBig = roundHalfUpUnsignedDivBig(baseGoalBig * BigInt(goal.targetPercent), 100n)

    const hasModeledBase = baseGoalBig > 0n && totalRevenueBig > 0n && totalUnitsBig > 0n
    const projected = hasModeledBase
      ? projectMilestoneTotals(intermediateTiers, targetRevenueBig, totalRevenueBig, totalUnitsBig, totalDirectCostBig)
      : { projectedUnitsBig: 0n, projectedDirectCostBig: 0n, exceedsTotalTierCap: false }

    const cumulativeUpgradeCostBig = projected.projectedUnitsBig * runningUpgradePerUnitBig
    const netProfitAfterStretchBig = hasModeledBase
      ? targetRevenueBig - projected.projectedDirectCostBig - fixedSetupBig - cumulativeUpgradeCostBig
      : 0n
    const netMarginAfterStretchPercent = hasModeledBase
      ? computeSignedPercent1(netProfitAfterStretchBig, targetRevenueBig)
      : 0

    let maxSafeCumulativeUpgradeBig = 0n
    if (hasModeledBase && projected.projectedUnitsBig > 0n) {
      const requiredBufferBig = ceilDivBig(targetRevenueBig * safetyBufferBps, BPS_DENOM)
      const availableForUpgradesBig =
        targetRevenueBig - projected.projectedDirectCostBig - fixedSetupBig - requiredBufferBig
      if (availableForUpgradesBig > 0n) {
        maxSafeCumulativeUpgradeBig = availableForUpgradesBig / projected.projectedUnitsBig
      }
    }

    let erodedNegativeTierCount = 0
    for (const tier of tiersForStress) {
      const postStretchTierMargin = tier.netMarginPerBackerBig - runningUpgradePerUnitBig * BigInt(tier.unitsPerPack)
      if (postStretchTierMargin < 0n) {
        erodedNegativeTierCount += 1
      }
    }

    const cumulativeAddedCostPerUnitVnd = trackUnsigned(runningUpgradePerUnitBig)
    const maxSafeCumulativeUpgradePerUnitVnd = trackUnsigned(maxSafeCumulativeUpgradeBig)
    const targetRevenueVnd = trackUnsigned(targetRevenueBig)
    const projectedDirectCostVnd = trackUnsigned(projected.projectedDirectCostBig)
    const cumulativeUpgradeCostVnd = trackUnsigned(cumulativeUpgradeCostBig)
    const netProfitAfterStretchVnd = trackSigned(netProfitAfterStretchBig)
    const projectedUnitsAtMilestone = trackDisplayCount(projected.projectedUnitsBig)

    let status: StretchGoalMarginStatus
    let statusLabel: string
    let statusTone: RewardTierBadgeTone
    let warningMessage = ""

    if (!hasModeledBase) {
      status = "warning"
      statusLabel = "Chưa đủ dữ liệu"
      statusTone = "warning"
      warningMessage = "Cần mục tiêu gốc và ít nhất 1 bậc quà có người ủng hộ > 0 để kiểm tra biên mở rộng."
      warningStretchGoalCount += 1
    } else if (netProfitAfterStretchBig < 0n || erodedNegativeTierCount > 0) {
      status = "danger"
      statusLabel = "Lỗ biên mở rộng"
      statusTone = "danger"
      dangerStretchGoalCount += 1
      if (netProfitAfterStretchBig < 0n && erodedNegativeTierCount > 0) {
        warningMessage = `Mở khóa mốc ${goal.targetPercent}% khiến dự án âm ${cleanFormattedVnd(Math.abs(netProfitAfterStretchVnd))} và đẩy ${erodedNegativeTierCount} bậc quà xuống lỗ. Tổng chi nâng cấp cộng dồn tối đa để giữ biên ${formatViPercent1(safetyBufferPercent)} là ${cleanFormattedVnd(maxSafeCumulativeUpgradePerUnitVnd)}/SP.`
      } else if (netProfitAfterStretchBig < 0n) {
        warningMessage = `Chi phí nâng cấp cộng dồn (${cleanFormattedVnd(cumulativeAddedCostPerUnitVnd)}/SP) khiến dự án lỗ ${cleanFormattedVnd(Math.abs(netProfitAfterStretchVnd))}. Mức cộng dồn an toàn tối đa là ${cleanFormattedVnd(maxSafeCumulativeUpgradePerUnitVnd)}/SP.`
      } else {
        warningMessage = `Chi phí nâng cấp cộng dồn (${cleanFormattedVnd(cumulativeAddedCostPerUnitVnd)}/SP) đẩy ${erodedNegativeTierCount} bậc quà xuống biên âm dù tổng dự án còn lãi. Hãy nâng giá bậc quà mỏng hoặc giảm chi nâng cấp.`
      }
    } else if (netMarginAfterStretchPercent < safetyBufferPercent) {
      status = "warning"
      statusLabel = `Dưới đệm ${formatViPercent1(safetyBufferPercent)}`
      statusTone = "warning"
      warningStretchGoalCount += 1
      warningMessage = `Biên lợi nhuận ròng sau mốc ${goal.targetPercent}% giảm còn ${formatViPercent1(netMarginAfterStretchPercent)}, thấp hơn ngưỡng dự phòng an toàn ${formatViPercent1(safetyBufferPercent)}. Mức nâng cấp cộng dồn an toàn tối đa: ${cleanFormattedVnd(maxSafeCumulativeUpgradePerUnitVnd)}/SP.`
    } else if (projected.exceedsTotalTierCap) {
      status = "warning"
      statusLabel = "Vượt tổng trần suất"
      statusTone = "warning"
      warningStretchGoalCount += 1
      warningMessage = `Tổng giới hạn suất của mọi bậc quà hiện thấp hơn doanh thu mốc ${goal.targetPercent}%. Hãy bỏ trần ở ít nhất 1 bậc Tiêu chuẩn hoặc nới giới hạn suất.`
    } else {
      status = "safe"
      statusLabel = "An toàn biên"
      statusTone = "brand"
    }

    return {
      id: goal.id,
      index: goal.index,
      unlockOrder: orderIdx + 1,
      title: goal.title,
      targetPercentOfBaseGoal: goal.targetPercent,
      targetRevenueVnd,
      addedCostPerUnitVnd: goal.addedCostPerUnitVnd,
      cumulativeAddedCostPerUnitVnd,
      projectedUnitsAtMilestone,
      projectedDirectCostVnd,
      cumulativeUpgradeCostVnd,
      netProfitAfterStretchVnd,
      netMarginAfterStretchPercent,
      maxSafeCumulativeUpgradePerUnitVnd,
      erodedNegativeTierCount,
      exceedsTotalTierCap: projected.exceedsTotalTierCap,
      status,
      statusLabel,
      statusTone,
      warningMessage,
      titlePii: goal.titlePii,
    }
  })

  // Key by input array index so duplicate caller-supplied IDs cannot overwrite entries.
  const byIndex = new Map(sortedStretchGoals.map((g) => [g.index, g]))
  const stretchGoals = normalizedGoals.map((g) => byIndex.get(g.index)!).filter(Boolean)

  const totalRevenueVnd = trackUnsigned(totalRevenueBig)
  const totalDirectCostVnd = trackUnsigned(totalDirectCostBig)
  const totalContributionProfitVnd = trackSigned(totalContributionProfitBig)
  const totalNetProfitVnd = trackSigned(totalNetProfitBig)
  const weightedAveragePledgeVnd = trackUnsigned(weightedAvgPledgeBig)
  const totalBackers = trackDisplayCount(totalBackersBig)
  const totalUnits = trackDisplayCount(totalUnitsBig)

  return {
    verticalId: preset.id,
    verticalLabel: preset.label,
    baseGoalVnd,
    fixedSetupCostVnd,
    safetyBufferPercent,
    overflowCapped,
    totalBackers,
    totalUnits,
    totalRevenueVnd,
    totalDirectCostVnd,
    totalContributionProfitVnd,
    totalNetProfitVnd,
    weightedAveragePledgeVnd,
    portfolioContributionMarginPercent,
    portfolioNetMarginPercent,
    goalCoveragePercent,
    tiers,
    stretchGoals,
    sortedStretchGoals,
    negativeTierCount,
    thinTierCount,
    warningStretchGoalCount,
    dangerStretchGoalCount,
    hasAnyPii,
  }
}

/* -------------------------------------------------------------------------- */
/* Browser-local CSV Export (RFC-4180 + strict DDE neutralization)            */
/* -------------------------------------------------------------------------- */

export function buildTierPlannerCsvFilename(
  projectLabel: string | null | undefined,
  verticalId: CrowdfundingVerticalId
): string {
  const fallbackSlug =
    verticalId === "indie_game"
      ? "bac-qua-indie-board-game"
      : verticalId === "books_comics"
        ? "bac-qua-sach-truyen"
        : "bac-qua-san-pham-sang-tao"
  if (!projectLabel || inspectTeaserTextPii(projectLabel).hasPii) {
    return `${fallbackSlug}-give.csv`
  }
  const cleanLabel = scrubTeaserText(projectLabel, 64)
  if (!cleanLabel) {
    return `${fallbackSlug}-give.csv`
  }
  const slug = csvFilenameSlug(`bac-qua-${cleanLabel}`, fallbackSlug)
  const fullName = `${slug}-give.csv`
  if (inspectTeaserTextPii(slug).hasPii || inspectTeaserTextPii(fullName).hasPii) {
    return `${fallbackSlug}-give.csv`
  }
  return fullName
}

/**
 * Serializes the Reward Tier Ladder & Stretch Goal Margin plan into a UTF-8 BOM
 * RFC-4180 CSV with strict spreadsheet formula-injection (DDE) neutralization via
 * Give's canonical `buildCsv` and fail-closed Decree 13 PII checks.
 */
export function buildTierPlannerCsv(result: TierPlannerCalculationResult, projectLabel?: string | null): string {
  const rawLabel = projectLabel && !inspectTeaserTextPii(projectLabel).hasPii ? scrubTeaserText(projectLabel, 64) : ""
  const displayLabel = rawLabel && !inspectTeaserTextPii(rawLabel).hasPii ? rawLabel : result.verticalLabel

  const rows: CsvCell[][] = [
    ["THIẾT KẾ BẬC QUÀ & MỐC MỞ RỘNG (STRETCH GOALS) - GIVE.VN", "Giá trị", "Ghi chú"],
    ["Nhóm dự án sáng tạo", result.verticalLabel, "Mô hình cục bộ 100% trên trình duyệt"],
    ["Nhãn dự án cục bộ", displayLabel, "Không gửi lên máy chủ"],
    ["Mục tiêu gọi vốn gốc (VND)", result.baseGoalVnd, "Đồng bộ từ bảng tính dự toán hoặc tự chỉnh"],
    ["Chi phí cố định ban đầu (VND)", result.fixedSetupCostVnd, "Thiết kế, khuôn mẫu, bản in thử"],
    [
      "Ngưỡng biên lợi nhuận đệm an toàn (%)",
      result.safetyBufferPercent,
      "Cảnh báo khi Stretch Goal giảm dưới mức này",
    ],
    ["Tổng số người ủng hộ dự kiến", result.totalBackers, "Đã áp dụng giới hạn suất (nếu có)"],
    ["Tổng số đơn vị sản phẩm dự kiến", result.totalUnits, "Tính theo SL sản phẩm mỗi bậc quà"],
    ["Mức ủng hộ bình quân trọng số (VND)", result.weightedAveragePledgeVnd, "Tổng doanh thu / tổng người ủng hộ"],
    [
      "Tổng doanh thu dự kiến theo bậc quà (VND)",
      result.totalRevenueVnd,
      `Đạt ${formatViPercent1(result.goalCoveragePercent)} mục tiêu gốc`,
    ],
    [
      "Tổng giá vốn & vận chuyển trực tiếp (VND)",
      result.totalDirectCostVnd,
      "Tổng (COGS + ship nội địa) x người ủng hộ",
    ],
    [
      "Tổng biên đóng góp trước chi phí cố định (VND)",
      result.totalContributionProfitVnd,
      `${formatViPercent1(result.portfolioContributionMarginPercent)} doanh thu`,
    ],
    [
      "Lợi nhuận ròng dự kiến sau chi phí cố định (VND)",
      result.totalNetProfitVnd,
      `${formatViPercent1(result.portfolioNetMarginPercent)} doanh thu`,
    ],
    [],
    [
      "BẬC QUÀ ỦNG HỘ",
      "SL SP/suất",
      "Giá bậc (VND)",
      "Giá vốn/suất (VND)",
      "Ship nội địa (VND)",
      "Giới hạn suất",
      "Người ủng hộ dự kiến",
      "Biên ròng/người (VND)",
      "Biên ròng (%)",
      "Tỷ trọng doanh thu (%)",
      "Tổng doanh thu (VND)",
      "Tổng lãi bậc (VND)",
      "Đánh giá biên",
    ],
    ...result.tiers.map((tier) => [
      tier.namePii.hasPii || inspectTeaserTextPii(tier.name).hasPii ? `Bậc quà #${tier.index + 1}` : tier.name,
      tier.unitsPerPack,
      tier.priceVnd,
      tier.unitCogsVnd,
      tier.domesticShippingVnd,
      tier.quantityCap ?? "Không giới hạn",
      tier.effectiveBackers,
      tier.netMarginPerBackerVnd,
      tier.netMarginPercent,
      tier.revenueMixSharePercent,
      tier.revenueVnd,
      tier.totalNetProfitVnd,
      tier.marginHealthLabel,
    ]),
    [],
    [
      "MỐC MỞ RỘNG (STRETCH GOALS)",
      "Mốc (% mục tiêu)",
      "Doanh thu mở khóa (VND)",
      "Chi nâng cấp thêm/SP (VND)",
      "Chi nâng cấp cộng dồn/SP (VND)",
      "SL SP dự kiến tại mốc",
      "Tổng chi nâng cấp cộng dồn (VND)",
      "Lãi ròng sau mở rộng (VND)",
      "Biên ròng sau mở rộng (%)",
      "Mức nâng cấp an toàn tối đa/SP (VND)",
      "Trạng thái",
      "Cảnh báo",
    ],
    ...result.sortedStretchGoals.map((goal) => [
      goal.titlePii.hasPii || inspectTeaserTextPii(goal.title).hasPii
        ? `Mốc mở rộng ${goal.targetPercentOfBaseGoal}%`
        : goal.title,
      goal.targetPercentOfBaseGoal,
      goal.targetRevenueVnd,
      goal.addedCostPerUnitVnd,
      goal.cumulativeAddedCostPerUnitVnd,
      goal.projectedUnitsAtMilestone,
      goal.cumulativeUpgradeCostVnd,
      goal.netProfitAfterStretchVnd,
      goal.netMarginAfterStretchPercent,
      goal.maxSafeCumulativeUpgradePerUnitVnd,
      goal.statusLabel,
      goal.warningMessage || "Biên lợi nhuận nằm trong vùng an toàn",
    ]),
    [],
    ...(result.overflowCapped
      ? [
          [
            "Cảnh báo giới hạn số tiền",
            `Một số tổng tiền hoặc số lượng đã được giới hạn an toàn ở mức hiển thị tối đa (${cleanFormattedVnd(MAX_SAFE_CALC_VND)}).`,
          ],
        ]
      : []),
    [
      "Lưu ý quan trọng",
      "Số liệu dự toán bậc quà và mốc mở rộng chỉ mang tính mô phỏng lập kế hoạch nội bộ (0% phí nền tảng Give.vn), không phải tư vấn thuế hay kế toán.",
    ],
  ]

  return buildCsv(rows, { bom: true, newline: "\r\n" })
}

/* -------------------------------------------------------------------------- */
/* CWE-598-Safe sessionStorage Handoff into `/tao-chien-dich?kind=creative`   */
/* -------------------------------------------------------------------------- */

function safeTierLabelForHandoff(tier: CalculatedRewardTier): string {
  if (tier.namePii.hasPii || inspectTeaserTextPii(tier.name).hasPii) {
    return `Bậc quà #${tier.index + 1}`
  }
  return scrubTeaserText(tier.name, MAX_TIER_NAME_LENGTH) || `Bậc quà #${tier.index + 1}`
}

function safeStretchTitleForHandoff(goal: CalculatedStretchGoal): string {
  if (goal.titlePii.hasPii || inspectTeaserTextPii(goal.title).hasPii) {
    return `Mốc mở rộng ${goal.targetPercentOfBaseGoal}%`
  }
  return scrubTeaserText(goal.title, MAX_STRETCH_GOAL_TITLE_LENGTH) || `Mốc mở rộng ${goal.targetPercentOfBaseGoal}%`
}

/**
 * Builds a concise, Decree-13-scrubbed, em-dash-free summary (<= 200 chars) of
 * the modeled reward tier ladder & stretch goals for `launch-draft.ts`.
 */
export function buildTierPlannerLaunchSummary(result: TierPlannerCalculationResult): string {
  const prices = result.tiers.map((t) => t.priceVnd).filter((p) => p > 0)
  const minPrice = prices.length > 0 ? Math.min(...prices) : 0
  const maxPrice = prices.length > 0 ? Math.max(...prices) : 0
  let stretchRange = ""
  if (result.sortedStretchGoals.length > 0) {
    const firstPct = result.sortedStretchGoals[0].targetPercentOfBaseGoal
    const lastPct = result.sortedStretchGoals[result.sortedStretchGoals.length - 1].targetPercentOfBaseGoal
    stretchRange = firstPct === lastPct ? `${firstPct}%` : `${firstPct}%-${lastPct}%`
  }

  const parts: string[] = [
    `Dự án ${result.verticalLabel}: ${result.tiers.length} bậc quà`,
    minPrice > 0 && maxPrice > 0
      ? minPrice === maxPrice
        ? `mức ${cleanFormattedVnd(minPrice)}`
        : `từ ${cleanFormattedVnd(minPrice)} đến ${cleanFormattedVnd(maxPrice)}`
      : "",
    stretchRange ? `và ${result.sortedStretchGoals.length} mốc mở rộng (${stretchRange})` : "",
  ].filter(Boolean)

  const summary = `${parts.join(" ")}.`.replace(EM_DASH_RE, " - ").replace(/\s+/g, " ").trim()
  return summary.slice(0, MAX_LAUNCH_DRAFT_SUMMARY_LENGTH)
}

/**
 * Builds a public-safe, Decree-13-scrubbed Markdown story outline carrying ONLY
 * public reward tier prices, caps, and stretch goal milestones (never private
 * factory COGS or internal unit costs) into `/tao-chien-dich?kind=creative`.
 */
export function buildTierPlannerLaunchStory(result: TierPlannerCalculationResult): string {
  const tierLines = result.tiers.map((tier) => {
    const safeName = safeTierLabelForHandoff(tier)
    const capNote = tier.quantityCap !== null ? ` (giới hạn ${formatGroupedInteger(tier.quantityCap)} suất)` : ""
    const packNote = tier.unitsPerPack > 1 ? ` · ${tier.unitsPerPack} sản phẩm/gói` : ""
    return `- **${safeName}**: ${cleanFormattedVnd(tier.priceVnd)}${packNote}${capNote}`
  })

  const stretchLines = result.sortedStretchGoals.map((goal) => {
    const safeTitle = safeStretchTitleForHandoff(goal)
    const targetText = goal.targetRevenueVnd > 0 ? ` (${cleanFormattedVnd(goal.targetRevenueVnd)})` : ""
    return `- **Mốc ${goal.targetPercentOfBaseGoal}%${targetText}**: ${safeTitle}`
  })

  const goalDisplay =
    result.baseGoalVnd > 0 ? cleanFormattedVnd(result.baseGoalVnd) : cleanFormattedVnd(result.totalRevenueVnd)

  const sections: string[] = [
    `## Giới thiệu dự án (${result.verticalLabel})`,
    "[Bổ sung câu chuyện sáng tạo, hình ảnh bản mẫu thực tế và tiến độ sản xuất dự kiến trước khi gửi duyệt.]",
    "",
    "## Cơ cấu bậc quà ủng hộ dự kiến",
    ...tierLines,
    "",
    "## Các mốc mở rộng (Stretch Goals)",
    ...stretchLines,
    "",
    "## Minh bạch mục tiêu & lịch giao hàng",
    `- Mục tiêu gọi vốn cơ bản: ${goalDisplay} (0% phí nền tảng trên Give.vn, nhận đóng góp trực tiếp qua VietQR).`,
    "- Toàn bộ hóa đơn xưởng, tiến độ đóng gói và lịch giao hàng sẽ được cập nhật công khai trên trang dự án.",
  ]

  return sections.join("\n").replace(EM_DASH_RE, " - ").slice(0, MAX_LAUNCH_DRAFT_STORY_LENGTH)
}

interface LastStagedPlannerRecord {
  goalVnd: number
  summary: string
  story: string
}

function readLastStagedPlannerRecord(): LastStagedPlannerRecord | null {
  try {
    if (typeof window === "undefined" || !window.sessionStorage) return null
    const raw = window.sessionStorage.getItem(TIER_PLANNER_LAST_STAGED_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as Partial<LastStagedPlannerRecord>
    if (
      typeof parsed?.goalVnd === "number" &&
      typeof parsed?.summary === "string" &&
      typeof parsed?.story === "string"
    ) {
      return { goalVnd: parsed.goalVnd, summary: parsed.summary, story: parsed.story }
    }
    return null
  } catch {
    return null
  }
}

function writeLastStagedPlannerRecord(record: LastStagedPlannerRecord): void {
  try {
    if (typeof window === "undefined" || !window.sessionStorage) return
    window.sessionStorage.setItem(TIER_PLANNER_LAST_STAGED_KEY, JSON.stringify(record))
  } catch {
    // Best-effort marker only; launch-draft storage remains the source of truth.
  }
}

/**
 * CWE-598-safe `sessionStorage` handoff of the modeled base goal + sanitized
 * reward tier ladder & stretch goal outline into `/tao-chien-dich?kind=creative`.
 *
 * - NEVER places tier titles, stretch goals, or financial figures into URL query params.
 * - Strictly Decree 13 PII-scrubbed (fail-closed fallback labels on any detected PII).
 * - Automatically refreshes an unmodified earlier handoff from this same planner (so
 *   revising prices/tiers and clicking handoff again never carries stale figures),
 *   while preserving any user-edited or charity draft unless `overwrite: true` is passed.
 */
export function stageTierPlannerLaunchDraft(
  result: TierPlannerCalculationResult,
  options?: { overwrite?: boolean; nowMs?: number }
): StageLaunchDraftOutcome {
  const effectiveGoalVnd = result.baseGoalVnd > 0 ? result.baseGoalVnd : result.totalRevenueVnd
  if (!Number.isSafeInteger(effectiveGoalVnd) || effectiveGoalVnd <= 0) {
    return "invalid"
  }
  const boundedGoal = Math.min(effectiveGoalVnd, MAX_LAUNCH_DRAFT_GOAL_VND)

  if (!options?.overwrite) {
    const existing = readLaunchDraftSession(options?.nowMs !== undefined ? { nowMs: options.nowMs } : undefined)
    if (existing !== null) {
      const isBareCreativeGoalOnly =
        existing.kind === "creative" &&
        !existing.title &&
        !existing.starterTemplateId &&
        !existing.summary &&
        !existing.story
      const lastStaged = readLastStagedPlannerRecord()
      const isUnmodifiedPlannerDraft =
        lastStaged !== null &&
        existing.kind === "creative" &&
        !existing.title &&
        !existing.starterTemplateId &&
        existing.goalVnd === lastStaged.goalVnd &&
        (existing.summary ?? "") === lastStaged.summary &&
        (existing.story ?? "") === lastStaged.story

      if (!isBareCreativeGoalOnly && !isUnmodifiedPlannerDraft) {
        return "preserved"
      }
    }
  }

  const summary = buildTierPlannerLaunchSummary(result)
  const story = buildTierPlannerLaunchStory(result)

  const ok = writeLaunchDraftSession(
    {
      kind: "creative",
      title: "",
      goalVnd: boundedGoal,
      summary,
      story,
    },
    options?.nowMs !== undefined ? { nowMs: options.nowMs } : undefined
  )

  if (ok) {
    writeLastStagedPlannerRecord({ goalVnd: boundedGoal, summary, story })
  }

  return ok ? "staged" : "unavailable"
}
