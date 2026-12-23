import { computeSponsorMatchPreview, type SponsorMatchPreview } from "@/lib/sponsor-matching"

/**
 * Pure calculation helpers, presets, and legal copy for Give v16 partner
 * showcase widgets (`/doanh-nghiep` and `/don-vi-to-chuc`, DOS/Give#512).
 *
 * All money math uses exact integer VND arithmetic and reuses
 * `computeSponsorMatchPreview` from `@/lib/sponsor-matching`.
 */

export const SPONSOR_CAP_PRESETS = [50_000_000, 100_000_000, 250_000_000, 500_000_000] as const
export type SponsorCapPreset = (typeof SPONSOR_CAP_PRESETS)[number]

export const DONOR_AVG_GIFT_PRESETS = [100_000, 200_000, 500_000] as const
export type DonorAvgGiftPreset = (typeof DONOR_AVG_GIFT_PRESETS)[number]

export const DEFAULT_SPONSOR_CAP_VND: SponsorCapPreset = 100_000_000
export const DEFAULT_AVG_DONOR_GIFT_VND: DonorAvgGiftPreset = 200_000

export const SPONSOR_SIMULATOR_ZERO_CUSTODY_DISCLAIMER =
  "Give.vn không thu hộ hay giữ tiền tài trợ. Khoản đối ứng chỉ được ghi nhận là tiền thực nhận sau khi doanh nghiệp chuyển trực tiếp vào tài khoản chiến dịch và đối soát khớp trên sao kê ngân hàng."

export const VIETNAM_STANDARD_CIT_RATE_PERCENT = 20

export const CIT_TAX_DEDUCTION_LEGAL_BASIS = "Thông tư 96/2015/TT-BTC & Luật Thuế TNDN"

export const CIT_TAX_DEDUCTION_ADVISORY_NOTE =
  "Ước tính minh họa theo thuế suất phổ thông 20% tại Thông tư 96/2015/TT-BTC và Luật Thuế TNDN đối với khoản tài trợ đủ điều kiện cho giáo dục, y tế, khắc phục hậu quả thiên tai hoặc làm nhà cho người nghèo kèm bộ hồ sơ đối chiếu Nghị định 93/2021 và chứng từ chuyển khoản ngân hàng (doanh nghiệp quy mô nhỏ áp dụng thuế suất ưu đãi 15%–17% sẽ có mức giảm thuế tương ứng thấp hơn). Đây chỉ là số liệu tham khảo, không phải tư vấn thuế có giá trị pháp lý ràng buộc — doanh nghiệp cần đối chiếu với bộ phận kế toán hoặc đơn vị tư vấn thuế độc lập."

export interface CitTaxBenefitEstimate {
  readonly sponsorshipVnd: bigint
  readonly citRatePercent: number
  readonly estimatedTaxSavingsVnd: bigint
  readonly netAfterTaxCostVnd: bigint
}

function toNonNegativeBigInt(value: bigint | number | string): bigint {
  if (typeof value === "bigint") return value > 0n ? value : 0n
  if (typeof value === "number") {
    if (!Number.isFinite(value) || value <= 0) return 0n
    return BigInt(Math.trunc(value))
  }
  const trimmed = value.trim()
  if (!/^\d+$/.test(trimmed)) return 0n
  return BigInt(trimmed)
}

/**
 * Estimates the illustrative Vietnamese Corporate Income Tax (CIT / Thuế TNDN)
 * deduction benefit and net after-tax CSR cost using exact `BigInt` VND math
 * under Thông tư 96/2015/TT-BTC (default 20% standard CIT rate).
 *
 * Uses conservative integer floor division so estimated tax savings are never
 * overstated and `estimatedTaxSavingsVnd + netAfterTaxCostVnd === sponsorshipVnd`
 * always holds to the exact đồng.
 */
export function estimateCitTaxBenefit(
  sponsorshipVnd: bigint | number | string,
  citRatePercent: number = VIETNAM_STANDARD_CIT_RATE_PERCENT
): CitTaxBenefitEstimate {
  const safeSponsorship = toNonNegativeBigInt(sponsorshipVnd)
  const safeRate = Number.isFinite(citRatePercent) ? Math.min(100, Math.max(0, Math.trunc(citRatePercent))) : 0

  const estimatedTaxSavingsVnd = (safeSponsorship * BigInt(safeRate)) / 100n
  const netAfterTaxCostVnd = safeSponsorship - estimatedTaxSavingsVnd

  return {
    sponsorshipVnd: safeSponsorship,
    citRatePercent: safeRate,
    estimatedTaxSavingsVnd,
    netAfterTaxCostVnd,
  }
}

export interface CorporateMatchSimulation {
  sponsorCapVnd: number
  communityRaisedVnd: number
  sponsorMatchVnd: number
  totalImpactVnd: number
  avgDonorGiftVnd: number
  estimatedDonors: number
  communitySharePercent: number
  sponsorSharePercent: number
  singleDonorPreview: SponsorMatchPreview
}

function clampNonNegativeInt(value: number): number {
  if (!Number.isFinite(value) || value <= 0) return 0
  return Math.min(Number.MAX_SAFE_INTEGER, Math.trunc(value))
}

/**
 * Simulates a 1:1 corporate CSR matching round at full cap activation,
 * reusing `computeSponsorMatchPreview` from `@/lib/sponsor-matching`.
 */
export function computeCorporateMatchSimulation(
  sponsorCapVnd: number,
  avgDonorGiftVnd: number
): CorporateMatchSimulation {
  const safeCap = clampNonNegativeInt(sponsorCapVnd)
  const safeAvgGift = clampNonNegativeInt(avgDonorGiftVnd)

  // Reuses the production 1:1 matching preview helper for both campaign-level
  // cap mobilization and a single average donor contribution.
  const fullRoundPreview = computeSponsorMatchPreview(safeCap, safeCap, 1, 1)
  const singleDonorPreview = computeSponsorMatchPreview(safeAvgGift, safeCap, 1, 1)

  const estimatedDonors = safeCap > 0 && safeAvgGift > 0 ? Math.ceil(safeCap / safeAvgGift) : 0
  const hasImpact = fullRoundPreview.totalImpactVnd > 0

  return {
    sponsorCapVnd: safeCap,
    communityRaisedVnd: fullRoundPreview.donationVnd,
    sponsorMatchVnd: fullRoundPreview.sponsorMatchVnd,
    totalImpactVnd: fullRoundPreview.totalImpactVnd,
    avgDonorGiftVnd: safeAvgGift,
    estimatedDonors,
    communitySharePercent: hasImpact ? 50 : 0,
    sponsorSharePercent: hasImpact ? 50 : 0,
    singleDonorPreview,
  }
}

export const ORGANIZER_GOAL_PRESETS = [50_000_000, 200_000_000, 500_000_000, 1_000_000_000] as const
export type OrganizerGoalPreset = (typeof ORGANIZER_GOAL_PRESETS)[number]

export const DEFAULT_ORGANIZER_GOAL_VND: OrganizerGoalPreset = 200_000_000

export const ORGANIZER_FEE_TRANSPARENCY_NOTE =
  "Give.vn thu 0% phí nền tảng trên mọi khoản quyên góp. Phí chuyển khoản ngân hàng (nếu có) áp dụng theo biểu phí riêng của từng ngân hàng — thông thường là 0 ₫ khi chuyển nhanh qua mã VietQR."

export type OrganizerFeeModelId = "give" | "custodial_5" | "custodial_8"

export interface OrganizerFeeModelSpec {
  id: OrganizerFeeModelId
  name: string
  feeRatePercent: number
  feeRateLabel: string
  isGive: boolean
  badgeLabel: string | null
  fundFlowSummary: string
}

export const ORGANIZER_FEE_MODELS: readonly OrganizerFeeModelSpec[] = [
  {
    id: "give",
    name: "Give.vn",
    feeRatePercent: 0,
    feeRateLabel: "0% phí nền tảng",
    isGive: true,
    badgeLabel: "0% phí nền tảng",
    fundFlowSummary:
      "100% tiền về thẳng tài khoản tổ chức qua VietQR · Tự động đối soát sao kê & xuất Hồ sơ Nghị định 93",
  },
  {
    id: "custodial_5",
    name: "Nền tảng giữ tiền truyền thống",
    feeRatePercent: 5,
    feeRateLabel: "Phí tham chiếu 5%",
    isGive: false,
    badgeLabel: null,
    fundFlowSummary: "Tiền giữ trung gian chờ giải ngân theo đợt · Khấu trừ phí trước khi chuyển về tổ chức",
  },
  {
    id: "custodial_8",
    name: "Nền tảng thu phí cao",
    feeRatePercent: 8,
    feeRateLabel: "Phí tham chiếu 8%",
    isGive: false,
    badgeLabel: null,
    fundFlowSummary: "Tiền giữ trung gian, chi phí vận hành cao trích trực tiếp từ tổng tiền nhà hảo tâm đóng góp",
  },
] as const

export interface OrganizerFeeComparisonRow extends OrganizerFeeModelSpec {
  goalVnd: number
  platformFeeVnd: number
  netToBeneficiaryVnd: number
  savedWithGiveVnd: number
}

export interface OrganizerFeeComparisonResult {
  goalVnd: number
  rows: readonly OrganizerFeeComparisonRow[]
  minSavedVnd: number
  maxSavedVnd: number
}

/**
 * Computes exact integer VND platform fees and beneficiary retention for a
 * fundraising goal across Give.vn (0%) vs. 5% and 8% reference custodial models.
 */
export function computeOrganizerFeeComparison(goalVnd: number): OrganizerFeeComparisonResult {
  const safeGoal = clampNonNegativeInt(goalVnd)

  const rows: OrganizerFeeComparisonRow[] = ORGANIZER_FEE_MODELS.map((model) => {
    const platformFeeVnd = model.feeRatePercent === 0 ? 0 : Math.round((safeGoal * model.feeRatePercent) / 100)
    const netToBeneficiaryVnd = Math.max(0, safeGoal - platformFeeVnd)
    return {
      ...model,
      goalVnd: safeGoal,
      platformFeeVnd,
      netToBeneficiaryVnd,
      savedWithGiveVnd: platformFeeVnd,
    }
  })

  const benchmarkSavings = rows.filter((row) => !row.isGive).map((row) => row.savedWithGiveVnd)
  const minSavedVnd = benchmarkSavings.length > 0 ? Math.min(...benchmarkSavings) : 0
  const maxSavedVnd = benchmarkSavings.length > 0 ? Math.max(...benchmarkSavings) : 0

  return {
    goalVnd: safeGoal,
    rows,
    minSavedVnd,
    maxSavedVnd,
  }
}

const integerCountFormat = new Intl.NumberFormat("vi-VN", {
  maximumFractionDigits: 0,
})

/** Formats a Vietnamese integer count with dot thousands separators, e.g. 1250 -> "1.250". */
export function formatViCount(value: number): string {
  return integerCountFormat.format(clampNonNegativeInt(value))
}
