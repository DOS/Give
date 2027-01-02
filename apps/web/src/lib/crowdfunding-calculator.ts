import {
  MAX_LAUNCH_DRAFT_GOAL_VND,
  readLaunchDraftSession,
  writeLaunchDraftSession,
} from "@/app/tao-chien-dich/launch-draft"
import { buildCsv, csvFilenameSlug, type CsvCell } from "@/lib/csv"
import { formatVnd } from "@/lib/format"
import { sanitizeGiveShareOrigin } from "@/lib/give-share-origin"

export const MAX_MOQ = 100_000
export const MAX_UNIT_COST_VND = 100_000_000
export const MAX_PACKAGING_COST_VND = 50_000_000
export const MAX_FIXED_COST_VND = 10_000_000_000
export const MAX_SHIPPING_RATE_VND = 5_000_000
export const MAX_CONTINGENCY_PERCENT = 50
export const MAX_MARKETING_PERCENT = 50
export const MAX_TAX_PROVISION_PERCENT = 30
export const MIN_INTL_CARD_FX_PERCENT = 3
export const MAX_INTL_CARD_FX_PERCENT = 5
export const INTL_PLATFORM_FEE_PERCENT = 5
export const MAX_SAFE_CALC_VND = MAX_LAUNCH_DRAFT_GOAL_VND
export const MAX_PROJECT_LABEL_LENGTH = 80

export const DEFAULT_LAUNCH_READINESS_AVG_PLEDGE_VND = 500_000
export const DEFAULT_LAUNCH_READINESS_WAITLIST_SIZE = 2_000
export const MIN_LAUNCH_READINESS_CONVERSION_PERCENT = 0.5
export const MAX_LAUNCH_READINESS_CONVERSION_PERCENT = 5
export const STEP_LAUNCH_READINESS_CONVERSION_PERCENT = 0.5
export const DEFAULT_LAUNCH_READINESS_CONVERSION_PERCENT = 2
export const MAX_LAUNCH_READINESS_WAITLIST_SIZE = 10_000_000
export const MAX_LAUNCH_READINESS_AVG_PLEDGE_VND = MAX_SAFE_CALC_VND

export const RECOMMENDED_DURATION_MIN_DAYS = 30
export const RECOMMENDED_DURATION_MAX_DAYS = 40
export const EXTENDED_DURATION_REFERENCE_DAYS = 60

export const LAUNCH_READINESS_EXPAND_THRESHOLD_PERCENT = 30
export const LAUNCH_READINESS_READY_THRESHOLD_PERCENT = 100

export type LaunchReadinessLevel = "insufficient_momentum" | "expand_waitlist" | "day_one_ready"
export type LaunchReadinessTone = "danger" | "warning" | "brand"

export interface LaunchReadinessInput {
  goalVnd: number
  avgPledgeVnd: number
  waitlistSize: number
  conversionRatePercent: number
}

export interface LaunchDurationGuidance {
  recommendedRangeLabel: string
  minDays: number
  maxDays: number
  extendedReferenceDays: number
  summary: string
  caveat: string
}

export interface LaunchReadinessResult {
  normalizedInput: LaunchReadinessInput
  isZeroGoal: boolean
  isZeroAvgPledge: boolean
  overflowCapped: boolean
  neededBackers: number
  estimatedBackersFromWaitlist: number
  estimatedCommittedPledgeVnd: number
  coveragePercent: number
  coverageBarPercent: number
  remainingBackersNeeded: number
  remainingGoalVnd: number
  readinessLevel: LaunchReadinessLevel
  readinessLabel: string
  readinessTone: LaunchReadinessTone
  durationGuidance: LaunchDurationGuidance
  disclaimer: string
}

export const LAUNCH_DURATION_GUIDANCE: LaunchDurationGuidance = {
  recommendedRangeLabel: `${RECOMMENDED_DURATION_MIN_DAYS}-${RECOMMENDED_DURATION_MAX_DAYS} ngày`,
  minDays: RECOMMENDED_DURATION_MIN_DAYS,
  maxDays: RECOMMENDED_DURATION_MAX_DAYS,
  extendedReferenceDays: EXTENDED_DURATION_REFERENCE_DAYS,
  summary:
    "Khung 30-40 ngày thường giúp giữ nhịp truyền thông tập trung hơn so với chiến dịch kéo dài 60 ngày vốn dễ chùng đà ở giữa kỳ.",
  caveat:
    "Thời lượng phù hợp tùy thuộc vào độ mạnh cộng đồng và kế hoạch nội dung của bạn; khung 30-40 ngày không phải yếu tố bảo đảm thành công.",
}

export const LAUNCH_READINESS_DISCLAIMER =
  "Mô hình giả định minh họa để lập kế hoạch nội bộ, KHÔNG phải dự báo xác suất thành công. Trên Give.vn, cam kết ủng hộ chưa phải tiền mặt đã tất toán cho tới khi người ủng hộ hoàn tất chuyển khoản."

export type ShippingPresetId = "ghtk" | "ghn" | "viettel_post" | "custom"

export interface ShippingPreset {
  id: ShippingPresetId
  label: string
  shortLabel: string
  innerCityVnd: number
  interProvinceVnd: number
  note: string
}

/**
 * Vietnam domestic courier reference rates (whole VND, user-editable).
 * Marked clearly as illustrative reference values rather than official tariffs.
 */
export const SHIPPING_PRESETS: readonly ShippingPreset[] = [
  {
    id: "ghtk",
    label: "GHTK (tham khảo)",
    shortLabel: "GHTK",
    innerCityVnd: 22_000,
    interProvinceVnd: 32_000,
    note: "Biểu phí tham khảo gói dưới 0,5 kg. Tự chỉnh theo hợp đồng vận chuyển thực tế.",
  },
  {
    id: "ghn",
    label: "GHN (tham khảo)",
    shortLabel: "GHN",
    innerCityVnd: 24_000,
    interProvinceVnd: 35_000,
    note: "Biểu phí tham khảo gói chuẩn nội địa. Tự chỉnh theo trọng lượng và kích thước hộp.",
  },
  {
    id: "viettel_post",
    label: "Viettel Post (tham khảo)",
    shortLabel: "Viettel Post",
    innerCityVnd: 25_000,
    interProvinceVnd: 36_000,
    note: "Biểu phí tham khảo chuyển phát nhanh toàn quốc. Tự chỉnh theo vùng giao hàng.",
  },
  {
    id: "custom",
    label: "Tự nhập mức phí",
    shortLabel: "Tự nhập",
    innerCityVnd: 25_000,
    interProvinceVnd: 35_000,
    note: "Nhập trực tiếp đơn giá giao hàng bình quân trên mỗi suất ủng hộ.",
  },
] as const

export interface CrowdfundingCalculatorInput {
  projectLabel: string
  moq: number
  unitProductionCostVnd: number
  packagingCostVnd: number
  fixedSetupCostVnd: number
  shippingPresetId: ShippingPresetId
  innerCityShippingVnd: number
  interProvinceShippingVnd: number
  innerCitySharePercent: number
  contingencyPercent: number
  marketingSamplePercent: number
  /** Neutral informational planning reserve only (never tax advice, per #1208). */
  taxProvisionPercent: number
  intlCardFxPercent: number
}

export type CrowdfundingProjectPresetId = "board-game" | "art-book" | "handmade-craft" | "tech-gadget"

export interface CrowdfundingProjectPreset {
  id: CrowdfundingProjectPresetId
  label: string
  summary: string
  input: CrowdfundingCalculatorInput
}

export const CROWDFUNDING_PROJECT_PRESETS: readonly CrowdfundingProjectPreset[] = [
  {
    id: "board-game",
    label: "Board game / Thẻ bài",
    summary: "500 bộ · In offset, hộp cứng & bản thử",
    input: {
      projectLabel: "Board game sáng tạo",
      moq: 500,
      unitProductionCostVnd: 120_000,
      packagingCostVnd: 15_000,
      fixedSetupCostVnd: 25_000_000,
      shippingPresetId: "ghtk",
      innerCityShippingVnd: 22_000,
      interProvinceShippingVnd: 32_000,
      innerCitySharePercent: 55,
      contingencyPercent: 10,
      marketingSamplePercent: 8,
      taxProvisionPercent: 0,
      intlCardFxPercent: 4,
    },
  },
  {
    id: "art-book",
    label: "Sách ảnh / Truyện tranh",
    summary: "300 cuốn · Chế bản, in ấn & bọc chống sốc",
    input: {
      projectLabel: "Sách ảnh độc lập",
      moq: 300,
      unitProductionCostVnd: 85_000,
      packagingCostVnd: 12_000,
      fixedSetupCostVnd: 18_000_000,
      shippingPresetId: "viettel_post",
      innerCityShippingVnd: 25_000,
      interProvinceShippingVnd: 36_000,
      innerCitySharePercent: 50,
      contingencyPercent: 10,
      marketingSamplePercent: 6,
      taxProvisionPercent: 0,
      intlCardFxPercent: 4,
    },
  },
  {
    id: "handmade-craft",
    label: "Gốm / Quà thủ công",
    summary: "200 suất · Khuôn mẫu & đóng hộp chống vỡ",
    input: {
      projectLabel: "Bộ gốm thủ công",
      moq: 200,
      unitProductionCostVnd: 160_000,
      packagingCostVnd: 25_000,
      fixedSetupCostVnd: 12_000_000,
      shippingPresetId: "ghn",
      innerCityShippingVnd: 24_000,
      interProvinceShippingVnd: 35_000,
      innerCitySharePercent: 60,
      contingencyPercent: 12,
      marketingSamplePercent: 8,
      taxProvisionPercent: 0,
      intlCardFxPercent: 4,
    },
  },
  {
    id: "tech-gadget",
    label: "Phụ kiện công nghệ",
    summary: "400 suất · Khuôn ép, mẫu thử & hộp giấy",
    input: {
      projectLabel: "Phụ kiện công nghệ nhỏ",
      moq: 400,
      unitProductionCostVnd: 195_000,
      packagingCostVnd: 20_000,
      fixedSetupCostVnd: 45_000_000,
      shippingPresetId: "ghtk",
      innerCityShippingVnd: 22_000,
      interProvinceShippingVnd: 32_000,
      innerCitySharePercent: 60,
      contingencyPercent: 12,
      marketingSamplePercent: 10,
      taxProvisionPercent: 0,
      intlCardFxPercent: 4,
    },
  },
] as const

export const DEFAULT_CROWDFUNDING_INPUT: CrowdfundingCalculatorInput = CROWDFUNDING_PROJECT_PRESETS[0].input

export type PricingTierId = "super_early_bird" | "early_bird" | "standard" | "combo_2" | "combo_5"

export interface PricingTierRecommendation {
  id: PricingTierId
  label: string
  unitsPerPack: number
  discountNote: string
  priceVnd: number
  pricePerUnitVnd: number
  marginVsUnitCostVnd: number
  breakEvenPacks: number
  breakEvenUnits: number
}

export interface PlatformFeeComparison {
  giveFeePercent: 0
  giveFeeVnd: 0
  giveNetReceivedVnd: number
  intlPlatformFeePercent: 5
  intlCardFxPercent: number
  intlTotalFeePercent: number
  intlFeeVnd: number
  intlNetReceivedVnd: number
  savedVnd: number
  intlFeeLowVnd: number
  intlFeeHighVnd: number
  intlGrossTargetNeededVnd: number
  intlExtraTargetVnd: number
}

export interface CrowdfundingCalculationResult {
  normalizedInput: CrowdfundingCalculatorInput
  isZeroMoq: boolean
  overflowCapped: boolean
  blendedShippingPerUnitVnd: number
  directProductionVnd: number
  totalPackagingVnd: number
  totalShippingVnd: number
  variableSubtotalVnd: number
  fixedSetupVnd: number
  baseCostVnd: number
  marketingSampleVnd: number
  contingencyVnd: number
  preTaxGoalVnd: number
  taxProvisionVnd: number
  minimumGoalVnd: number
  unitDirectCostVnd: number
  unitFullyLoadedCostVnd: number
  breakEvenUnits: number
  breakEvenPercentOfMoq: number
  comparison: PlatformFeeComparison
  pricingTiers: readonly PricingTierRecommendation[]
}

export const CROWDFUNDING_CALCULATOR_FAQS: readonly { id: string; question: string; answer: string }[] = [
  {
    id: "cach-tinh-muc-tieu-toi-thieu",
    question: "Mục tiêu gọi vốn tối thiểu được tính như thế nào?",
    answer:
      "Tổng mục tiêu bằng chi phí cố định (thiết kế, khuôn mẫu, bản in thử) cộng chi phí biến đổi theo số lượng MOQ (sản xuất, đóng gói, vận chuyển nội địa bình quân), sau đó cộng các khoản dự phòng tiếp thị/mẫu thử, dự phòng rủi ro và dự phòng thuế tạm tính (nếu bạn tự nhập). Mọi phép tính dùng số nguyên VND chính xác ngay trên trình duyệt.",
  },
  {
    id: "so-sanh-phi-nen-tang",
    question: "Vì sao có chênh lệch giữa Give.vn và nền tảng gọi vốn quốc tế?",
    answer:
      "Trên Give.vn, phí nền tảng là 0% và tiền ủng hộ đi trực tiếp qua VietQR về tài khoản người tổ chức (phí chuyển khoản ngân hàng nội địa thông thường là 0 ₫ tùy ngân hàng). Các nền tảng quốc tế thường thu khoảng 5% phí nền tảng cộng thêm 3% đến 5% phí xử lý thẻ và quy đổi ngoại tệ (tổng 8% đến 10%). Mức so sánh giúp bạn ước lượng số tiền tiết kiệm được và không phải nâng mục tiêu gọi vốn quá cao.",
  },
  {
    id: "du-phong-thue-la-gi",
    question: "Mục dự phòng thuế trên công cụ có phải tư vấn thuế không?",
    answer:
      "Không. Đây chỉ là ô ước tính trung lập để người sáng tạo chủ động dành một khoản ngân sách nội bộ theo kế hoạch riêng (mặc định 0%). Nghĩa vụ thuế thực tế phụ thuộc vào loại hình pháp lý, doanh thu và quy định hiện hành; bạn nên trao đổi trực tiếp với kế toán hoặc cơ quan thuế để xác định chính xác.",
  },
  {
    id: "phi-ship-ghtk-ghn-viettel-post",
    question: "Mức phí ship GHTK, GHN và Viettel Post có phải bảng giá chính thức không?",
    answer:
      "Không. Các mức phí cài sẵn chỉ là số liệu tham khảo cho gói hàng phổ thông nội thành HN/HCM và liên tỉnh để bạn khởi tạo nhanh. Bạn có thể sửa trực tiếp từng mức giá hoặc chọn Tự nhập mức phí theo báo giá thực tế của đơn vị vận chuyển, cân nặng và kích thước hộp.",
  },
  {
    id: "du-lieu-va-mo-ban-nhap",
    question: "Dữ liệu dự toán của tôi có bị gửi lên máy chủ không?",
    answer:
      "Không. Toàn bộ phép tính và thao tác xuất CSV/Excel đều diễn ra 100% trong trình duyệt của bạn, không gọi mạng, không đặt cookie và không tốn chi phí AI. Khi bấm Mở bản nháp gọi vốn với mục tiêu này, Give chỉ lưu duy nhất loại dự án sáng tạo và mục tiêu VND vào sessionStorage của cùng tab (không đưa lên URL) và sẽ giữ nguyên nếu bạn đang có bản nháp dở dang.",
  },
] as const

const MAX_CALC_BIG = BigInt(MAX_SAFE_CALC_VND)
const BPS_DENOM = 10_000n
const CONTROL_CHARS_RE = /[\u0000-\u001f\u007f]+/g

function clampInt(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min
  const truncated = Math.trunc(value)
  if (truncated < min) return min
  if (truncated > max) return max
  return truncated
}

function clampPercent(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min
  const clamped = Math.min(max, Math.max(min, value))
  return Math.round(clamped * 10) / 10
}

function toBps(percent: number): bigint {
  return BigInt(Math.round(percent * 100))
}

function roundHalfUpDivBig(numerator: bigint, denominator: bigint): bigint {
  if (denominator <= 0n || numerator <= 0n) return 0n
  return (numerator + denominator / 2n) / denominator
}

function ceilDivBig(numerator: bigint, denominator: bigint): bigint {
  if (denominator <= 0n || numerator <= 0n) return 0n
  return (numerator + denominator - 1n) / denominator
}

function clampBigVnd(value: bigint): { value: number; capped: boolean } {
  if (value <= 0n) return { value: 0, capped: false }
  if (value > MAX_CALC_BIG) return { value: MAX_SAFE_CALC_VND, capped: true }
  return { value: Number(value), capped: false }
}

function roundUpToNiceVnd(amount: bigint): bigint {
  if (amount <= 0n) return 0n
  const step = amount >= 100_000n ? 10_000n : 1_000n
  return ((amount + step - 1n) / step) * step
}

export function getShippingPreset(presetId: ShippingPresetId): ShippingPreset {
  return SHIPPING_PRESETS.find((preset) => preset.id === presetId) ?? SHIPPING_PRESETS[0]
}

export function sanitizeProjectLabel(raw: string | null | undefined): string {
  if (typeof raw !== "string") return ""
  return raw.replace(CONTROL_CHARS_RE, " ").replace(/\s+/g, " ").trim().slice(0, MAX_PROJECT_LABEL_LENGTH)
}

/**
 * Parses a whole-number string allowing Vietnamese grouping dots/commas/spaces
 * ("120.000", "120,000", "120 000", "0", or empty -> 0). Rejects invalid strings.
 */
export function parseWholeNumberInput(raw: string, max: number): number | null {
  const cleaned = raw.trim().replace(/\s*[₫đĐ]$/, "")
  if (!cleaned) return 0
  if (!/^\d+$/.test(cleaned) && !/^\d{1,3}([.,\s]\d{3})+$/.test(cleaned)) {
    return null
  }
  const digits = cleaned.replace(/[.,\s]/g, "")
  if (!digits) return 0
  const parsed = Number(digits)
  if (!Number.isSafeInteger(parsed) || parsed < 0) return null
  return Math.min(parsed, max)
}

/**
 * Parses a localized percentage string ("8", "8,5", "8.5") into a clamped value
 * with 1-decimal precision, returning null for invalid text.
 */
export function parsePercentInput(raw: string, min: number, max: number): number | null {
  const cleaned = raw.trim().replace(/%$/, "").replace(",", ".")
  if (!cleaned) return min
  if (!/^\d+(?:\.\d{1,2})?$/.test(cleaned)) return null
  const parsed = Number(cleaned)
  if (!Number.isFinite(parsed) || parsed < 0) return null
  return clampPercent(parsed, min, max)
}

/** Formats an integer for plain editable input without currency symbol ("120.000"). */
export function formatGroupedInteger(value: number): string {
  const safe = Number.isFinite(value) && value >= 0 ? Math.trunc(value) : 0
  return new Intl.NumberFormat("vi-VN", { maximumFractionDigits: 0 }).format(safe)
}

export function normalizeCrowdfundingInput(raw: Partial<CrowdfundingCalculatorInput>): CrowdfundingCalculatorInput {
  const presetId: ShippingPresetId = SHIPPING_PRESETS.some((p) => p.id === raw.shippingPresetId)
    ? (raw.shippingPresetId as ShippingPresetId)
    : DEFAULT_CROWDFUNDING_INPUT.shippingPresetId
  const shippingPreset = getShippingPreset(presetId)

  return {
    projectLabel: sanitizeProjectLabel(raw.projectLabel ?? DEFAULT_CROWDFUNDING_INPUT.projectLabel),
    moq: clampInt(raw.moq ?? DEFAULT_CROWDFUNDING_INPUT.moq, 0, MAX_MOQ),
    unitProductionCostVnd: clampInt(
      raw.unitProductionCostVnd ?? DEFAULT_CROWDFUNDING_INPUT.unitProductionCostVnd,
      0,
      MAX_UNIT_COST_VND
    ),
    packagingCostVnd: clampInt(
      raw.packagingCostVnd ?? DEFAULT_CROWDFUNDING_INPUT.packagingCostVnd,
      0,
      MAX_PACKAGING_COST_VND
    ),
    fixedSetupCostVnd: clampInt(
      raw.fixedSetupCostVnd ?? DEFAULT_CROWDFUNDING_INPUT.fixedSetupCostVnd,
      0,
      MAX_FIXED_COST_VND
    ),
    shippingPresetId: presetId,
    innerCityShippingVnd: clampInt(raw.innerCityShippingVnd ?? shippingPreset.innerCityVnd, 0, MAX_SHIPPING_RATE_VND),
    interProvinceShippingVnd: clampInt(
      raw.interProvinceShippingVnd ?? shippingPreset.interProvinceVnd,
      0,
      MAX_SHIPPING_RATE_VND
    ),
    innerCitySharePercent: clampPercent(
      raw.innerCitySharePercent ?? DEFAULT_CROWDFUNDING_INPUT.innerCitySharePercent,
      0,
      100
    ),
    contingencyPercent: clampPercent(
      raw.contingencyPercent ?? DEFAULT_CROWDFUNDING_INPUT.contingencyPercent,
      0,
      MAX_CONTINGENCY_PERCENT
    ),
    marketingSamplePercent: clampPercent(
      raw.marketingSamplePercent ?? DEFAULT_CROWDFUNDING_INPUT.marketingSamplePercent,
      0,
      MAX_MARKETING_PERCENT
    ),
    taxProvisionPercent: clampPercent(
      raw.taxProvisionPercent ?? DEFAULT_CROWDFUNDING_INPUT.taxProvisionPercent,
      0,
      MAX_TAX_PROVISION_PERCENT
    ),
    intlCardFxPercent: clampPercent(
      raw.intlCardFxPercent ?? DEFAULT_CROWDFUNDING_INPUT.intlCardFxPercent,
      MIN_INTL_CARD_FX_PERCENT,
      MAX_INTL_CARD_FX_PERCENT
    ),
  }
}

/**
 * Pure whole-VND crowdfunding budget, shipping, fee comparison, pricing ladder,
 * and break-even engine. Uses BigInt internally so intermediate products never
 * overflow IEEE-754 integers or produce NaN / Infinity.
 */
export function calculateCrowdfundingBudget(
  rawInput: Partial<CrowdfundingCalculatorInput>
): CrowdfundingCalculationResult {
  const input = normalizeCrowdfundingInput(rawInput)
  const moqBig = BigInt(input.moq)
  const isZeroMoq = input.moq === 0
  let overflowCapped = false

  const trackClamp = (val: bigint): number => {
    const res = clampBigVnd(val)
    if (res.capped) overflowCapped = true
    return res.value
  }

  const innerShareBps = toBps(input.innerCitySharePercent)
  const interShareBps = BPS_DENOM - innerShareBps
  const blendedShippingBig = roundHalfUpDivBig(
    BigInt(input.innerCityShippingVnd) * innerShareBps + BigInt(input.interProvinceShippingVnd) * interShareBps,
    BPS_DENOM
  )

  const directProductionBig = moqBig * BigInt(input.unitProductionCostVnd)
  const totalPackagingBig = moqBig * BigInt(input.packagingCostVnd)
  const totalShippingBig = moqBig * blendedShippingBig
  const variableSubtotalBig = directProductionBig + totalPackagingBig + totalShippingBig
  const fixedSetupBig = BigInt(input.fixedSetupCostVnd)
  const baseCostBig = fixedSetupBig + variableSubtotalBig

  const marketingSampleBig = roundHalfUpDivBig(baseCostBig * toBps(input.marketingSamplePercent), BPS_DENOM)
  const subtotalWithMarketingBig = baseCostBig + marketingSampleBig
  const contingencyBig = roundHalfUpDivBig(subtotalWithMarketingBig * toBps(input.contingencyPercent), BPS_DENOM)
  const preTaxGoalBig = subtotalWithMarketingBig + contingencyBig
  const taxProvisionBig = roundHalfUpDivBig(preTaxGoalBig * toBps(input.taxProvisionPercent), BPS_DENOM)
  const rawMinimumGoalBig = preTaxGoalBig + taxProvisionBig
  const clampedGoalBig = rawMinimumGoalBig > MAX_CALC_BIG ? MAX_CALC_BIG : rawMinimumGoalBig
  if (rawMinimumGoalBig > MAX_CALC_BIG) overflowCapped = true

  const unitDirectCostBig = BigInt(input.unitProductionCostVnd) + BigInt(input.packagingCostVnd) + blendedShippingBig
  const unitFullyLoadedBig = moqBig > 0n ? ceilDivBig(rawMinimumGoalBig, moqBig) : 0n

  // Platform comparison: Give.vn 0% vs international 5% platform + 3-5% card/FX
  const intlTotalFeePercent = Math.round((INTL_PLATFORM_FEE_PERCENT + input.intlCardFxPercent) * 10) / 10
  const intlTotalFeeBps = toBps(intlTotalFeePercent)
  const intlFeeLowBps = toBps(INTL_PLATFORM_FEE_PERCENT + MIN_INTL_CARD_FX_PERCENT)
  const intlFeeHighBps = toBps(INTL_PLATFORM_FEE_PERCENT + MAX_INTL_CARD_FX_PERCENT)

  const intlFeeBig = roundHalfUpDivBig(clampedGoalBig * intlTotalFeeBps, BPS_DENOM)
  const intlNetReceivedBig = clampedGoalBig > intlFeeBig ? clampedGoalBig - intlFeeBig : 0n
  const intlFeeLowBig = roundHalfUpDivBig(clampedGoalBig * intlFeeLowBps, BPS_DENOM)
  const intlFeeHighBig = roundHalfUpDivBig(clampedGoalBig * intlFeeHighBps, BPS_DENOM)
  const maxSafeJsBig = BigInt(Number.MAX_SAFE_INTEGER)
  const intlGrossTargetNeededBig = ceilDivBig(clampedGoalBig * BPS_DENOM, BPS_DENOM - intlTotalFeeBps)
  const intlGrossSafeBig = intlGrossTargetNeededBig > maxSafeJsBig ? maxSafeJsBig : intlGrossTargetNeededBig
  if (intlGrossTargetNeededBig > maxSafeJsBig) overflowCapped = true
  const intlExtraTargetBig = intlGrossSafeBig > clampedGoalBig ? intlGrossSafeBig - clampedGoalBig : 0n

  // Suggested pricing ladder (5 tiers)
  const superEarlyRaw = roundUpToNiceVnd(roundHalfUpDivBig(unitFullyLoadedBig * 115n, 100n))
  const earlyBirdRaw = roundUpToNiceVnd(roundHalfUpDivBig(unitFullyLoadedBig * 125n, 100n))
  const standardRaw = roundUpToNiceVnd(roundHalfUpDivBig(unitFullyLoadedBig * 140n, 100n))

  const superEarlyPrice = superEarlyRaw > unitFullyLoadedBig ? superEarlyRaw : unitFullyLoadedBig
  const earlyBirdPrice = earlyBirdRaw > superEarlyPrice ? earlyBirdRaw : superEarlyPrice
  const standardPrice = standardRaw > earlyBirdPrice ? standardRaw : earlyBirdPrice

  const combo2Base = standardPrice * 2n
  const combo2Floor = unitFullyLoadedBig * 2n
  const combo2Discounted = roundUpToNiceVnd(roundHalfUpDivBig(combo2Base * 92n, 100n))
  const combo2Price = combo2Discounted > combo2Floor ? combo2Discounted : combo2Floor
  const combo2DiscountPct =
    combo2Base > 0n && combo2Base > combo2Price
      ? Number(roundHalfUpDivBig((combo2Base - combo2Price) * 100n, combo2Base))
      : 0

  const combo5Base = standardPrice * 5n
  const combo5Floor = unitFullyLoadedBig * 5n
  const combo5Discounted = roundUpToNiceVnd(roundHalfUpDivBig(combo5Base * 85n, 100n))
  const combo5Price = combo5Discounted > combo5Floor ? combo5Discounted : combo5Floor
  const combo5DiscountPct =
    combo5Base > 0n && combo5Base > combo5Price
      ? Number(roundHalfUpDivBig((combo5Base - combo5Price) * 100n, combo5Base))
      : 0

  const buildTier = (
    id: PricingTierId,
    label: string,
    unitsPerPack: number,
    discountNote: string,
    priceBig: bigint
  ): PricingTierRecommendation => {
    const unitsBig = BigInt(unitsPerPack)
    const priceVnd = trackClamp(priceBig)
    const pricePerUnitVnd = trackClamp(roundHalfUpDivBig(priceBig, unitsBig))
    const marginBig = priceBig - unitFullyLoadedBig * unitsBig
    const marginVsUnitCostVnd = Number(
      marginBig > MAX_CALC_BIG ? MAX_CALC_BIG : marginBig < -MAX_CALC_BIG ? -MAX_CALC_BIG : marginBig
    )
    const goalForBreakEven = rawMinimumGoalBig > maxSafeJsBig ? maxSafeJsBig : rawMinimumGoalBig
    const breakEvenPacksBig = priceBig > 0n && goalForBreakEven > 0n ? ceilDivBig(goalForBreakEven, priceBig) : 0n
    const breakEvenPacks = Number(breakEvenPacksBig > 10_000_000n ? 10_000_000n : breakEvenPacksBig)
    const breakEvenUnits = breakEvenPacks * unitsPerPack
    return {
      id,
      label,
      unitsPerPack,
      discountNote,
      priceVnd,
      pricePerUnitVnd,
      marginVsUnitCostVnd,
      breakEvenPacks,
      breakEvenUnits,
    }
  }

  const combo2Note =
    combo2DiscountPct > 0
      ? `Giảm ~${combo2DiscountPct}% so với 2 suất Tiêu chuẩn`
      : "Tương đương 2 suất Tiêu chuẩn (đã chạm giá vốn tối thiểu)"
  const combo5Note =
    combo5DiscountPct > 0
      ? `Giảm ~${combo5DiscountPct}% so với 5 suất Tiêu chuẩn`
      : "Tương đương 5 suất Tiêu chuẩn (đã chạm giá vốn tối thiểu)"

  const pricingTiers: readonly PricingTierRecommendation[] = [
    buildTier("super_early_bird", "Super Early Bird", 1, "Ưu đãi mở bán sớm (+15% trên giá vốn)", superEarlyPrice),
    buildTier("early_bird", "Early Bird", 1, "Ưu đãi đợt đầu (+25% trên giá vốn)", earlyBirdPrice),
    buildTier("standard", "Tiêu chuẩn", 1, "Mức giá chính thức (+40% trên giá vốn)", standardPrice),
    buildTier("combo_2", "Combo 2 bạn", 2, combo2Note, combo2Price),
    buildTier("combo_5", "Combo 5 nhóm/đại lý", 5, combo5Note, combo5Price),
  ]

  const standardTier = pricingTiers[2]
  const breakEvenUnits = isZeroMoq ? 0 : standardTier.breakEvenPacks
  const breakEvenPercentOfMoq = input.moq > 0 && breakEvenUnits > 0 ? Math.ceil((breakEvenUnits / input.moq) * 100) : 0

  // Compute all clamped fields before assembling the return object so overflowCapped is exact.
  const blendedShippingPerUnitVnd = trackClamp(blendedShippingBig)
  const directProductionVnd = trackClamp(directProductionBig)
  const totalPackagingVnd = trackClamp(totalPackagingBig)
  const totalShippingVnd = trackClamp(totalShippingBig)
  const variableSubtotalVnd = trackClamp(variableSubtotalBig)
  const fixedSetupVnd = trackClamp(fixedSetupBig)
  const baseCostVnd = trackClamp(baseCostBig)
  const marketingSampleVnd = trackClamp(marketingSampleBig)
  const contingencyVnd = trackClamp(contingencyBig)
  const preTaxGoalVnd = trackClamp(preTaxGoalBig)
  const taxProvisionVnd = trackClamp(taxProvisionBig)
  const minimumGoalVnd = trackClamp(clampedGoalBig)
  const unitDirectCostVnd = trackClamp(unitDirectCostBig)
  const unitFullyLoadedCostVnd = trackClamp(unitFullyLoadedBig)
  const intlFeeVnd = trackClamp(intlFeeBig)
  const intlNetReceivedVnd = trackClamp(intlNetReceivedBig)
  const intlFeeLowVnd = trackClamp(intlFeeLowBig)
  const intlFeeHighVnd = trackClamp(intlFeeHighBig)
  const intlGrossTargetNeededVnd = Number(intlGrossSafeBig)
  const intlExtraTargetVnd = Number(intlExtraTargetBig)

  return {
    normalizedInput: input,
    isZeroMoq,
    overflowCapped,
    blendedShippingPerUnitVnd,
    directProductionVnd,
    totalPackagingVnd,
    totalShippingVnd,
    variableSubtotalVnd,
    fixedSetupVnd,
    baseCostVnd,
    marketingSampleVnd,
    contingencyVnd,
    preTaxGoalVnd,
    taxProvisionVnd,
    minimumGoalVnd,
    unitDirectCostVnd,
    unitFullyLoadedCostVnd,
    breakEvenUnits,
    breakEvenPercentOfMoq,
    comparison: {
      giveFeePercent: 0,
      giveFeeVnd: 0,
      giveNetReceivedVnd: minimumGoalVnd,
      intlPlatformFeePercent: INTL_PLATFORM_FEE_PERCENT,
      intlCardFxPercent: input.intlCardFxPercent,
      intlTotalFeePercent,
      intlFeeVnd,
      intlNetReceivedVnd,
      savedVnd: intlFeeVnd,
      intlFeeLowVnd,
      intlFeeHighVnd,
      intlGrossTargetNeededVnd,
      intlExtraTargetVnd,
    },
    pricingTiers,
  }
}

function clampConversionRate(value: number): number {
  if (!Number.isFinite(value)) return MIN_LAUNCH_READINESS_CONVERSION_PERCENT
  const clamped = Math.min(
    MAX_LAUNCH_READINESS_CONVERSION_PERCENT,
    Math.max(MIN_LAUNCH_READINESS_CONVERSION_PERCENT, value)
  )
  const stepped =
    Math.round(clamped / STEP_LAUNCH_READINESS_CONVERSION_PERCENT) * STEP_LAUNCH_READINESS_CONVERSION_PERCENT
  return Math.min(
    MAX_LAUNCH_READINESS_CONVERSION_PERCENT,
    Math.max(MIN_LAUNCH_READINESS_CONVERSION_PERCENT, Math.round(stepped * 10) / 10)
  )
}

export function normalizeLaunchReadinessInput(raw: Partial<LaunchReadinessInput>): LaunchReadinessInput {
  return {
    goalVnd: clampInt(raw.goalVnd ?? 0, 0, MAX_SAFE_CALC_VND),
    avgPledgeVnd: clampInt(
      raw.avgPledgeVnd ?? DEFAULT_LAUNCH_READINESS_AVG_PLEDGE_VND,
      0,
      MAX_LAUNCH_READINESS_AVG_PLEDGE_VND
    ),
    waitlistSize: clampInt(
      raw.waitlistSize ?? DEFAULT_LAUNCH_READINESS_WAITLIST_SIZE,
      0,
      MAX_LAUNCH_READINESS_WAITLIST_SIZE
    ),
    conversionRatePercent: clampConversionRate(
      raw.conversionRatePercent ?? DEFAULT_LAUNCH_READINESS_CONVERSION_PERCENT
    ),
  }
}

/**
 * Pure deterministic Creator Launch Readiness Simulator (Give v140C, #1826).
 * Uses BigInt internally so intermediate products never suffer float rounding
 * errors, NaN, Infinity, or division-by-zero.
 */
export function calculateLaunchReadiness(rawInput: Partial<LaunchReadinessInput>): LaunchReadinessResult {
  const input = normalizeLaunchReadinessInput(rawInput)
  const goalBig = BigInt(input.goalVnd)
  const avgPledgeBig = BigInt(input.avgPledgeVnd)
  const waitlistBig = BigInt(input.waitlistSize)
  const rateBps = toBps(input.conversionRatePercent)

  const isZeroGoal = goalBig === 0n
  const isZeroAvgPledge = avgPledgeBig === 0n
  let overflowCapped = false

  const neededBackersBig = !isZeroGoal && !isZeroAvgPledge ? ceilDivBig(goalBig, avgPledgeBig) : 0n
  const estimatedBackersBig = (waitlistBig * rateBps) / BPS_DENOM
  const rawEstimatedPledgedBig = estimatedBackersBig * avgPledgeBig

  const clampedEstimatedPledged = clampBigVnd(rawEstimatedPledgedBig)
  if (clampedEstimatedPledged.capped) overflowCapped = true

  const maxSafeJsBig = BigInt(Number.MAX_SAFE_INTEGER)
  const coverageBig = !isZeroGoal && !isZeroAvgPledge ? (rawEstimatedPledgedBig * 100n) / goalBig : 0n
  const coveragePercent = Number(coverageBig > maxSafeJsBig ? maxSafeJsBig : coverageBig)
  const coverageBarPercent = Math.min(100, Math.max(0, coveragePercent))

  const remainingBackersBig = neededBackersBig > estimatedBackersBig ? neededBackersBig - estimatedBackersBig : 0n
  const rawRemainingGoalBig =
    !isZeroGoal && !isZeroAvgPledge && goalBig > rawEstimatedPledgedBig ? goalBig - rawEstimatedPledgedBig : 0n
  const clampedRemainingGoal = clampBigVnd(rawRemainingGoalBig)
  if (clampedRemainingGoal.capped) overflowCapped = true

  let readinessLevel: LaunchReadinessLevel
  let readinessLabel: string
  let readinessTone: LaunchReadinessTone

  if (!isZeroGoal && !isZeroAvgPledge && coveragePercent >= LAUNCH_READINESS_READY_THRESHOLD_PERCENT) {
    readinessLevel = "day_one_ready"
    readinessLabel = "Đủ đà ngày đầu"
    readinessTone = "brand"
  } else if (!isZeroGoal && !isZeroAvgPledge && coveragePercent >= LAUNCH_READINESS_EXPAND_THRESHOLD_PERCENT) {
    readinessLevel = "expand_waitlist"
    readinessLabel = "Cần mở rộng danh sách chờ"
    readinessTone = "warning"
  } else {
    readinessLevel = "insufficient_momentum"
    readinessLabel = "Chưa đủ đà"
    readinessTone = "danger"
  }

  return {
    normalizedInput: input,
    isZeroGoal,
    isZeroAvgPledge,
    overflowCapped,
    neededBackers: Number(neededBackersBig > maxSafeJsBig ? maxSafeJsBig : neededBackersBig),
    estimatedBackersFromWaitlist: Number(estimatedBackersBig > maxSafeJsBig ? maxSafeJsBig : estimatedBackersBig),
    estimatedCommittedPledgeVnd: clampedEstimatedPledged.value,
    coveragePercent,
    coverageBarPercent,
    remainingBackersNeeded: Number(remainingBackersBig > maxSafeJsBig ? maxSafeJsBig : remainingBackersBig),
    remainingGoalVnd: clampedRemainingGoal.value,
    readinessLevel,
    readinessLabel,
    readinessTone,
    durationGuidance: LAUNCH_DURATION_GUIDANCE,
    disclaimer: LAUNCH_READINESS_DISCLAIMER,
  }
}

export type StageLaunchDraftOutcome = "staged" | "preserved" | "invalid" | "unavailable"

/**
 * CWE-598 safe 1-tap handoff to bare `/tao-chien-dich`:
 * - Stores ONLY non-PII `{ kind: "creative", title: "", goalVnd }` in same-tab `sessionStorage`.
 * - NEVER overwrites an existing draft returned by `readLaunchDraftSession()`.
 * - NEVER puts draft values or free-form text in URL query strings.
 */
export function stageCrowdfundingLaunchDraft(minimumGoalVnd: number): StageLaunchDraftOutcome {
  if (!Number.isSafeInteger(minimumGoalVnd) || minimumGoalVnd <= 0) {
    return "invalid"
  }
  const boundedGoal = Math.min(minimumGoalVnd, MAX_LAUNCH_DRAFT_GOAL_VND)
  if (readLaunchDraftSession() !== null) {
    return "preserved"
  }
  const ok = writeLaunchDraftSession({
    kind: "creative",
    title: "",
    goalVnd: boundedGoal,
  })
  return ok ? "staged" : "unavailable"
}

export function buildCrowdfundingCsvFilename(projectLabel: string): string {
  const slug = csvFilenameSlug(projectLabel || "du-toan-goi-von", "du-toan-goi-von")
  return `${slug}-give.csv`
}

/**
 * Builds a UTF-8 BOM RFC-4180 CSV with full spreadsheet formula-injection
 * neutralization (`=`, `+`, `-`, `@`, `\t`, `\r` including leading control/invisible chars)
 * via Give's canonical `buildCsv` serializer.
 */
export function buildCrowdfundingCsv(result: CrowdfundingCalculationResult, readiness?: LaunchReadinessResult): string {
  const { normalizedInput: inp, comparison } = result
  const shippingPreset = getShippingPreset(inp.shippingPresetId)
  const label = inp.projectLabel || "Dự án sáng tạo"

  const readinessRows: CsvCell[][] = readiness
    ? [
        [],
        ["MÔ PHỎNG ĐỘ SẴN SÀNG RA MẮT", "Giá trị", "Ghi chú"],
        ["Mục tiêu áp dụng mô phỏng (VND)", readiness.normalizedInput.goalVnd, "Đồng bộ bảng tính hoặc tự chỉnh"],
        ["Mức ủng hộ bình quân / người (VND)", readiness.normalizedInput.avgPledgeVnd, "Giá trị giả định nội bộ"],
        ["Quy mô danh sách chờ / cộng đồng (người)", readiness.normalizedInput.waitlistSize, "Không gửi lên máy chủ"],
        [
          "Tỷ lệ chuyển đổi giả định (%)",
          readiness.normalizedInput.conversionRatePercent,
          "Khung tham khảo 0,5% - 5,0%",
        ],
        ["Số người ủng hộ cần thiết", readiness.neededBackers, "Làm tròn lên theo mức ủng hộ bình quân"],
        [
          "Số người ủng hộ ước tính từ danh sách chờ",
          readiness.estimatedBackersFromWaitlist,
          "Làm tròn xuống theo tỷ lệ chuyển đổi",
        ],
        [
          "Tổng giá trị cam kết ước tính (VND)",
          readiness.estimatedCommittedPledgeVnd,
          readiness.overflowCapped ? `Đã giới hạn an toàn ở ${formatVnd(MAX_SAFE_CALC_VND)}` : "Cam kết giả định",
        ],
        ["Tỷ lệ bao phủ mục tiêu (%)", readiness.coveragePercent, "So với mục tiêu áp dụng mô phỏng"],
        [
          "Số người ủng hộ còn thiếu từ kênh khác",
          readiness.remainingBackersNeeded,
          "Cần huy động thêm ngoài danh sách chờ",
        ],
        ["Số tiền còn thiếu từ kênh khác (VND)", readiness.remainingGoalVnd, "Chênh lệch so với mục tiêu áp dụng"],
        ["Đánh giá độ sẵn sàng", readiness.readinessLabel, readiness.disclaimer],
        ["Khung thời lượng gợi ý", readiness.durationGuidance.recommendedRangeLabel, readiness.durationGuidance.caveat],
      ]
    : []

  const rows: CsvCell[][] = [
    ["DỰ TOÁN GỌI VỐN CỘNG ĐỒNG GIVE.VN", "Giá trị", "Ghi chú"],
    ["Tên dự án (nhãn cục bộ)", label, "Tính toán 100% trên trình duyệt"],
    ["Số lượng tối thiểu (MOQ)", inp.moq, "Suất / sản phẩm"],
    ["Đơn vị vận chuyển tham khảo", shippingPreset.label, shippingPreset.note],
    ["Tỷ lệ đơn nội thành HN/HCM (%)", inp.innerCitySharePercent, "Còn lại là liên tỉnh"],
    ["Phí ship nội thành (VND/suất)", inp.innerCityShippingVnd, "Tham khảo, người dùng tự chỉnh"],
    ["Phí ship liên tỉnh (VND/suất)", inp.interProvinceShippingVnd, "Tham khảo, người dùng tự chỉnh"],
    ["Phí ship bình quân (VND/suất)", result.blendedShippingPerUnitVnd, "Tính theo tỷ trọng nội thành/liên tỉnh"],
    [],
    ["CƠ CẤU CHI PHÍ (VND)", "Số tiền (VND)", "Diễn giải"],
    ["Chi phí cố định (thiết kế, khuôn, bản mẫu)", result.fixedSetupVnd, "Không đổi theo số lượng"],
    ["Chi phí sản xuất trực tiếp", result.directProductionVnd, `${inp.moq} x ${formatVnd(inp.unitProductionCostVnd)}`],
    ["Chi phí đóng gói & bao bì", result.totalPackagingVnd, `${inp.moq} x ${formatVnd(inp.packagingCostVnd)}`],
    [
      "Chi phí vận chuyển dự kiến",
      result.totalShippingVnd,
      `${inp.moq} x ${formatVnd(result.blendedShippingPerUnitVnd)}`,
    ],
    ["Tiểu tổng chi phí gốc", result.baseCostVnd, "Cố định + biến đổi"],
    [
      `Tiếp thị & mẫu thử (${inp.marketingSamplePercent}%)`,
      result.marketingSampleVnd,
      "Tính trên tiểu tổng chi phí gốc",
    ],
    [`Dự phòng phát sinh (${inp.contingencyPercent}%)`, result.contingencyVnd, "Tính trên chi phí gốc + tiếp thị"],
    [
      `Dự phòng thuế tạm tính (${inp.taxProvisionPercent}%)`,
      result.taxProvisionVnd,
      "Chỉ mang tính tham khảo nội bộ, không phải tư vấn thuế",
    ],
    ["MỤC TIÊU GỌI VỐN TỐI THIỂU", result.minimumGoalVnd, "Tổng số tiền cần huy động"],
    ["Giá vốn đầy đủ mỗi suất", result.unitFullyLoadedCostVnd, "Đã phân bổ cố định, ship và dự phòng"],
    ["Số suất hòa vốn (giá Tiêu chuẩn)", result.breakEvenUnits, `${result.breakEvenPercentOfMoq}% so với MOQ`],
    [],
    ["SO SÁNH PHÍ NỀN TẢNG", "Tỷ lệ (%)", "Số tiền (VND)", "Ghi chú"],
    ["Give.vn (VietQR trực tiếp)", 0, 0, "0% phí nền tảng"],
    [
      "Nền tảng quốc tế (tổng ước tính)",
      comparison.intlTotalFeePercent,
      comparison.intlFeeVnd,
      `5% phí nền tảng + ${comparison.intlCardFxPercent}% thẻ/quy đổi ngoại tệ`,
    ],
    [
      "Tiết kiệm khi gọi vốn trên Give.vn",
      comparison.intlTotalFeePercent,
      comparison.savedVnd,
      "Trên cùng mục tiêu gọi vốn",
    ],
    [
      "Mục tiêu cần nâng nếu gọi quốc tế",
      comparison.intlTotalFeePercent,
      comparison.intlGrossTargetNeededVnd,
      `Cần gọi thêm ${formatVnd(comparison.intlExtraTargetVnd)} để thực nhận đủ mục tiêu`,
    ],
    [],
    ["THANG GIÁ GỢI Ý", "Số lượng/suất", "Giá đề xuất (VND)", "Đơn giá/SP (VND)", "Số suất hòa vốn", "Ghi chú"],
    ...result.pricingTiers.map((tier) => [
      tier.label,
      tier.unitsPerPack,
      tier.priceVnd,
      tier.pricePerUnitVnd,
      tier.breakEvenPacks,
      tier.discountNote,
    ]),
    ...readinessRows,
    [],
    ...(result.overflowCapped || readiness?.overflowCapped
      ? [
          [
            "Cảnh báo giới hạn số tiền",
            `Một số tổng tiền đã được giới hạn an toàn ở ${formatVnd(MAX_SAFE_CALC_VND)}. Vui lòng kiểm tra lại số lượng MOQ và đơn giá.`,
          ],
        ]
      : []),
    [
      "Lưu ý quan trọng",
      "Các mức phí ship và dự phòng thuế chỉ mang tính tham khảo nội bộ, không phải tư vấn thuế hay pháp lý.",
    ],
  ]

  return buildCsv(rows, { bom: true, newline: "\r\n" })
}

export function buildCrowdfundingHowToJsonLd(origin?: string | null) {
  const baseUrl = sanitizeGiveShareOrigin(origin)
  const pageUrl = `${baseUrl}/du-toan-goi-von`
  return {
    "@context": "https://schema.org",
    "@type": "HowTo" as const,
    "@id": `${pageUrl}#howto`,
    name: "Cách tính ngân sách gọi vốn cộng đồng, phí ship và điểm hòa vốn",
    description:
      "Hướng dẫn 4 bước ước tính mục tiêu gọi vốn tối thiểu, so sánh phí Give.vn 0% với nền tảng quốc tế và tạo thang giá Early Bird/Combo.",
    inLanguage: "vi",
    totalTime: "PT3M",
    estimatedCost: {
      "@type": "MonetaryAmount" as const,
      currency: "VND" as const,
      value: "0",
    },
    step: [
      {
        "@type": "HowToStep" as const,
        position: 1,
        name: "Nhập MOQ và chi phí sản xuất",
        text: "Chọn mẫu dự án hoặc nhập số lượng tối thiểu (MOQ), giá sản xuất, đóng gói và chi phí cố định ban đầu.",
      },
      {
        "@type": "HowToStep" as const,
        position: 2,
        name: "Chọn phí ship nội địa và mức dự phòng",
        text: "Chọn mức phí tham khảo GHTK, GHN, Viettel Post hoặc tự nhập đơn giá nội thành/liên tỉnh cùng tỷ lệ dự phòng phát sinh và tiếp thị.",
      },
      {
        "@type": "HowToStep" as const,
        position: 3,
        name: "Xem điểm hòa vốn và so sánh phí nền tảng",
        text: "Đối chiếu số tiền tiết kiệm được với Give.vn 0% phí nền tảng so với mức phí nền tảng quốc tế (8% đến 10%) và kiểm tra thang giá 5 bậc.",
      },
      {
        "@type": "HowToStep" as const,
        position: 4,
        name: "Xuất bảng dự toán hoặc mở bản nháp gọi vốn",
        text: "Tải file CSV/Excel để lưu trữ hoặc bấm Mở bản nháp gọi vốn với mục tiêu này để chuyển thẳng sang bước tạo dự án.",
      },
    ],
  }
}
