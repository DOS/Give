import { buildCsv, csvFilenameSlug, type CsvCell } from "./csv"

/**
 * Pure browser-local transparent campaign budget & milestone planner engine
 * (`/du-toan`, DOS/Give#551).
 *
 * Strict invariants:
 * - Zero server, database, or network imports (100% browser-local & SSR-safe).
 * - Exact `BigInt` integer VND arithmetic for all totals, category breakdowns,
 *   milestone allocations, and unallocated deltas — zero floating-point drift
 *   even for multi-billion / multi-trillion VND campaigns.
 * - Percentages computed in integer basis points (`0..10000`, where `100` bps = `1%`)
 *   using exact `BigInt` half-up rounding.
 * - XSS-safe plain-text and Markdown export generators stripping control characters
 *   and raw HTML brackets (`<`, `>`).
 * - Persists only non-PII budget draft data under `give_budget_planner_draft_v1`.
 */

export type BudgetCampaignType = "charity" | "creative"

export type BudgetCategoryId = "direct_aid" | "construction" | "logistics" | "verification" | "contingency"

export type ProofTypeId =
  "red_invoice" | "handover_minutes" | "bank_statement" | "acceptance_report" | "beneficiary_list"

export type MilestoneAllocationMode = "percent" | "amount"

export type BudgetPresetId = "scholarship" | "clean_water" | "emergency_relief" | "creative_back"

export type BudgetDiagnosticSeverity = "danger" | "warning" | "info"

export type BudgetHealthStatus = "ready" | "needs_attention" | "incomplete"

export interface BudgetCategoryMeta {
  readonly id: BudgetCategoryId
  readonly label: string
  readonly shortLabel: string
  readonly description: string
}

export interface ProofTypeMeta {
  readonly id: ProofTypeId
  readonly label: string
  readonly shortLabel: string
}

export interface BudgetLineItem {
  readonly id: string
  readonly category: BudgetCategoryId
  readonly label: string
  /** Non-negative integer quantity (`0..1_000_000`). */
  readonly quantity: number
  /** Canonical non-negative ASCII integer string in VND (e.g. `"2000000"`). */
  readonly unitCostVnd: string
  readonly notes: string
}

export interface DisbursementMilestone {
  readonly id: string
  readonly title: string
  readonly allocationMode: MilestoneAllocationMode
  /** Integer percent (`0..100`) used when `allocationMode === "percent"`. */
  readonly percent: number
  /** Canonical non-negative ASCII integer string in VND used when `allocationMode === "amount"`. */
  readonly amountVnd: string
  readonly plannedPhase: string
  readonly proofType: ProofTypeId
}

export interface BudgetPlanDraft {
  readonly presetId: BudgetPresetId
  readonly campaignTitle: string
  readonly campaignType: BudgetCampaignType
  readonly items: readonly BudgetLineItem[]
  readonly milestones: readonly DisbursementMilestone[]
}

export interface BudgetPreset {
  readonly id: BudgetPresetId
  readonly name: string
  readonly shortName: string
  readonly campaignType: BudgetCampaignType
  readonly badgeLabel: string
  readonly summary: string
  readonly draft: BudgetPlanDraft
}

export interface EvaluatedLineItem {
  readonly item: BudgetLineItem
  readonly unitCostVnd: bigint
  readonly lineTotalVnd: bigint
  /** Share of grand total in basis points (`0..10000`). */
  readonly shareBps: number
}

export interface EvaluatedCategoryTotal {
  readonly category: BudgetCategoryMeta
  readonly itemCount: number
  readonly totalVnd: bigint
  readonly shareBps: number
}

export interface EvaluatedMilestone {
  readonly milestone: DisbursementMilestone
  readonly resolvedAmountVnd: bigint
  /** Share of grand total in basis points (`0..10000`). */
  readonly shareBps: number
}

export interface BudgetDiagnostic {
  readonly code:
    | "empty_budget"
    | "high_contingency"
    | "no_milestones"
    | "over_allocated"
    | "under_allocated"
    | "missing_milestone_title"
  readonly severity: BudgetDiagnosticSeverity
  readonly title: string
  readonly message: string
}

export interface BudgetPlanEvaluation {
  readonly items: readonly EvaluatedLineItem[]
  readonly categoryTotals: readonly EvaluatedCategoryTotal[]
  readonly directProgramTotalVnd: bigint
  readonly contingencyTotalVnd: bigint
  readonly grandTotalVnd: bigint
  /** Contingency share of grand total in basis points (`0..10000`). */
  readonly contingencyBps: number
  readonly isContingencyHigh: boolean
  readonly milestones: readonly EvaluatedMilestone[]
  readonly allocatedTotalVnd: bigint
  /** Total milestone allocation share of grand total in basis points (`0..10000+`). */
  readonly allocatedBps: number
  /** `grandTotalVnd - allocatedTotalVnd` (`0n` when balanced, `> 0n` when unallocated, `< 0n` when over-allocated). */
  readonly unallocatedVnd: bigint
  readonly isBalanced: boolean
  readonly status: BudgetHealthStatus
  readonly statusLabel: string
  readonly statusDescription: string
  readonly badgeTone: "brand" | "warning" | "danger" | "neutral"
  readonly progressTone: "primary" | "warning" | "danger" | "neutral"
  readonly diagnostics: readonly BudgetDiagnostic[]
}

export interface Decree93BudgetReminder {
  readonly id: string
  readonly articleRef: string
  readonly title: string
  readonly description: string
}

export interface BudgetPlannerFaqItem {
  readonly id: string
  readonly question: string
  readonly answer: string
}

export const BUDGET_PLANNER_STORAGE_KEY = "give_budget_planner_draft_v1"

/** Contingency ratio warning threshold: 15.00% = 1500 basis points. */
export const CONTINGENCY_WARNING_THRESHOLD_BPS = 1500

/** Hard upper ceiling for a single VND unit cost or milestone (15 digits = 999.999 tỷ ₫). */
export const MAX_VND_UNIT_AMOUNT = 999_999_999_999_999n

export const MAX_ITEM_QUANTITY = 1_000_000
export const MAX_LINE_ITEMS = 50
export const MAX_MILESTONES = 20

export const BUDGET_CATEGORIES: readonly BudgetCategoryMeta[] = [
  {
    id: "direct_aid",
    label: "Hỗ trợ trực tiếp / Hiện vật",
    shortLabel: "Hỗ trợ trực tiếp",
    description: "Học bổng, nhu yếu phẩm, viện phí, quà tri ân hoặc khoản trao trực tiếp cho người thụ hưởng.",
  },
  {
    id: "construction",
    label: "Vật tư, thi công & sản xuất",
    shortLabel: "Vật tư & Thi công",
    description: "Thiết bị, vật liệu xây dựng, lắp đặt công trình cộng đồng hoặc chi phí sản xuất ấn phẩm.",
  },
  {
    id: "logistics",
    label: "Vận chuyển & triển khai hiện trường",
    shortLabel: "Vận chuyển & Triển khai",
    description: "Cước vận tải, đóng gói, tổ chức trao tặng và chi phí đi lại tối thiểu phục vụ bàn giao.",
  },
  {
    id: "verification",
    label: "Kiểm định, bản quyền & chứng từ",
    shortLabel: "Kiểm định & Chứng từ",
    description: "Xét nghiệm mẫu nước, kiểm định chất lượng, giấy phép hoặc kiểm toán độc lập (nếu có).",
  },
  {
    id: "contingency",
    label: "Dự phòng phát sinh",
    shortLabel: "Dự phòng",
    description: "Khoản dự phòng biến động giá (khuyến nghị ≤ 15% tổng dự toán và công bố rõ hướng xử lý nếu dư).",
  },
] as const

export const PROOF_TYPES: readonly ProofTypeMeta[] = [
  {
    id: "red_invoice",
    label: "Hóa đơn GTGT / Hóa đơn đỏ",
    shortLabel: "Hóa đơn GTGT",
  },
  {
    id: "handover_minutes",
    label: "Biên bản bàn giao có xác nhận",
    shortLabel: "Biên bản bàn giao",
  },
  {
    id: "bank_statement",
    label: "Sao kê ngân hàng & Ủy nhiệm chi",
    shortLabel: "Sao kê & UNC",
  },
  {
    id: "acceptance_report",
    label: "Biên bản nghiệm thu công trình / sản phẩm",
    shortLabel: "Biên bản nghiệm thu",
  },
  {
    id: "beneficiary_list",
    label: "Danh sách nhận hỗ trợ (đã che thông tin riêng tư)",
    shortLabel: "Danh sách nhận hỗ trợ",
  },
] as const

const CATEGORY_MAP = new Map<BudgetCategoryId, BudgetCategoryMeta>(BUDGET_CATEGORIES.map((c) => [c.id, c]))
const PROOF_TYPE_MAP = new Map<ProofTypeId, ProofTypeMeta>(PROOF_TYPES.map((p) => [p.id, p]))

export const BUDGET_DECREE93_REMINDERS: readonly Decree93BudgetReminder[] = [
  {
    id: "dedicated-account",
    articleRef: "Khoản 2 Điều 17 NĐ 93/2021",
    title: "Mở 1 tài khoản ngân hàng riêng biệt cho chiến dịch",
    description:
      "Toàn bộ tiền đóng góp đi qua duy nhất 1 tài khoản riêng cho đợt vận động, tách biệt hoàn toàn với tài khoản cá nhân để chuỗi sao kê liên tục và rõ ràng.",
  },
  {
    id: "pre-campaign-budget",
    articleRef: "Khoản 1 Điều 17 NĐ 93/2021",
    title: "Công khai dự toán & mục tiêu ngay trước khi kêu gọi",
    description:
      "Đăng bảng dự toán chi tiết và lộ trình giải ngân cùng Thông báo mở vận động để người ủng hộ nắm rõ từng đồng sẽ đi đâu trước khi chuyển khoản.",
  },
  {
    id: "voucher-per-milestone",
    articleRef: "Điều 18 & Điều 19 NĐ 93/2021",
    title: "Gắn hóa đơn, sao kê và biên bản bàn giao theo từng đợt chi",
    description:
      "Mỗi đợt giải ngân cần kèm hóa đơn mua sắm, ủy nhiệm chi và biên bản bàn giao có xác nhận của UBND/UBMTTQ địa phương hoặc đơn vị thụ hưởng.",
  },
  {
    id: "contingency-surplus-rule",
    articleRef: "Điều 19 & Điều 20 NĐ 93/2021",
    title: "Minh bạch phương án xử lý khoản dự phòng hoặc tiền dư",
    description:
      "Giữ tỷ lệ dự phòng hợp lý (khuyến nghị ≤ 15%) và nêu rõ ngay từ đầu cách xử lý phần chưa dùng hết (mở rộng đối tượng thụ hưởng cùng mục tiêu hoặc công khai đối soát số dư cuối kỳ).",
  },
] as const

export const BUDGET_PLANNER_PRESETS: readonly BudgetPreset[] = [
  {
    id: "scholarship",
    name: "Học bổng / Tiếp sức đến trường",
    shortName: "Học bổng",
    campaignType: "charity",
    badgeLabel: "Từ thiện · Giáo dục",
    summary: "50 suất học bổng và bộ dụng cụ học tập cho học sinh vùng cao, dự phòng 8% và 3 đợt giải ngân rõ ràng.",
    draft: {
      presetId: "scholarship",
      campaignTitle: "Học bổng Tiếp sức đến trường vùng cao 2026",
      campaignType: "charity",
      items: [
        {
          id: "sch-1",
          category: "direct_aid",
          label: "Suất học bổng tiền mặt cho học sinh hoàn cảnh khó khăn",
          quantity: 50,
          unitCostVnd: "2000000",
          notes: "Trao trực tiếp tại trường có xác nhận Ban Giám hiệu",
        },
        {
          id: "sch-2",
          category: "direct_aid",
          label: "Balo, sách giáo khoa & đồng phục mới",
          quantity: 50,
          unitCostVnd: "600000",
          notes: "Mua tập trung có hóa đơn GTGT đầy đủ",
        },
        {
          id: "sch-3",
          category: "logistics",
          label: "Vận chuyển học phẩm & tổ chức trao tại điểm trường",
          quantity: 1,
          unitCostVnd: "8000000",
          notes: "Xe vận chuyển tuyến huyện và phông nền tối giản",
        },
        {
          id: "sch-4",
          category: "contingency",
          label: "Dự phòng phát sinh (chuyển tăng suất học bổng nếu dư)",
          quantity: 1,
          unitCostVnd: "12000000",
          notes: "8% tổng dự toán; công khai quyết toán toàn bộ sau đợt trao",
        },
      ],
      milestones: [
        {
          id: "sch-m1",
          title: "Đợt 1: Mua sắm balo, sách giáo khoa & đồng phục",
          allocationMode: "percent",
          percent: 20,
          amountVnd: "30000000",
          plannedPhase: "Tuần 2 sau khi mở vận động",
          proofType: "red_invoice",
        },
        {
          id: "sch-m2",
          title: "Đợt 2: Trao 50 suất học bổng & chi phí vận chuyển điểm trường",
          allocationMode: "percent",
          percent: 70,
          amountVnd: "105000000",
          plannedPhase: "Tuần 4 (trước khai giảng)",
          proofType: "handover_minutes",
        },
        {
          id: "sch-m3",
          title: "Đợt 3: Quyết toán dự phòng & công khai trọn bộ sao kê",
          allocationMode: "percent",
          percent: 10,
          amountVnd: "15000000",
          plannedPhase: "Tuần 6 (tất toán hồ sơ)",
          proofType: "bank_statement",
        },
      ],
    },
  },
  {
    id: "clean_water",
    name: "Nước sạch / Công trình cộng đồng",
    shortName: "Nước sạch / Công trình",
    campaignType: "charity",
    badgeLabel: "Từ thiện · Công trình",
    summary: "Lắp đặt 2 hệ thống lọc nước RO đạt chuẩn QCVN cho điểm trường, kèm kiểm định mẫu nước và nghiệm thu.",
    draft: {
      presetId: "clean_water",
      campaignTitle: "Hệ thống lọc nước sạch cho trường tiểu học vùng sâu",
      campaignType: "charity",
      items: [
        {
          id: "cw-1",
          category: "construction",
          label: "Hệ thống lọc nước RO công suất 500L/giờ đạt chuẩn QCVN",
          quantity: 2,
          unitCostVnd: "85000000",
          notes: "Kèm hợp đồng bảo hành 24 tháng và hóa đơn GTGT",
        },
        {
          id: "cw-2",
          category: "construction",
          label: "Bồn chứa inox, đường ống dẫn & nhân công lắp đặt",
          quantity: 1,
          unitCostVnd: "55000000",
          notes: "Theo bảng khối lượng dự toán đã khảo sát tại trường",
        },
        {
          id: "cw-3",
          category: "verification",
          label: "Kiểm định độc lập mẫu nước đầu ra đạt chuẩn uống trực tiếp",
          quantity: 2,
          unitCostVnd: "5000000",
          notes: "Phiếu kết quả xét nghiệm của trung tâm kiểm nghiệm",
        },
        {
          id: "cw-4",
          category: "logistics",
          label: "Vận chuyển thiết bị lên điểm trường & tập huấn vận hành",
          quantity: 1,
          unitCostVnd: "15000000",
          notes: "Hướng dẫn nhà trường lịch thay lõi lọc định kỳ",
        },
        {
          id: "cw-5",
          category: "contingency",
          label: "Dự phòng vật tư thi công & lõi lọc thay thế năm đầu",
          quantity: 1,
          unitCostVnd: "25000000",
          notes: "9,09% tổng dự toán; chỉ chi khi có biên bản phát sinh",
        },
      ],
      milestones: [
        {
          id: "cw-m1",
          title: "Đợt 1: Tạm ứng đặt thiết bị lọc RO & vật tư đầu vào",
          allocationMode: "amount",
          percent: 30,
          amountVnd: "82500000",
          plannedPhase: "Tháng 1 (ký hợp đồng cung cấp)",
          proofType: "red_invoice",
        },
        {
          id: "cw-m2",
          title: "Đợt 2: Thi công lắp đặt & chạy thử hệ thống tại trường",
          allocationMode: "amount",
          percent: 50,
          amountVnd: "137500000",
          plannedPhase: "Tháng 2 (hoàn thiện lắp đặt)",
          proofType: "acceptance_report",
        },
        {
          id: "cw-m3",
          title: "Đợt 3: Kiểm định mẫu nước, bàn giao & tất toán công khai",
          allocationMode: "amount",
          percent: 20,
          amountVnd: "55000000",
          plannedPhase: "Tháng 3 (nghiệm thu & bàn giao)",
          proofType: "handover_minutes",
        },
      ],
    },
  },
  {
    id: "emergency_relief",
    name: "Cứu trợ khẩn cấp (thiên tai / y tế)",
    shortName: "Cứu trợ khẩn cấp",
    campaignType: "charity",
    badgeLabel: "Từ thiện · Khẩn cấp",
    summary: "Ứng phó nhanh trong 14 ngày với 300 phần nhu yếu phẩm, hỗ trợ hộ thiệt hại nặng và phối hợp UBND xã.",
    draft: {
      presetId: "emergency_relief",
      campaignTitle: "Cứu trợ nhu yếu phẩm khẩn cấp sau bão lũ miền Trung",
      campaignType: "charity",
      items: [
        {
          id: "er-1",
          category: "direct_aid",
          label: "Thùng nhu yếu phẩm (gạo, nước uống, đèn pin, thuốc cơ bản)",
          quantity: 300,
          unitCostVnd: "450000",
          notes: "Mua từ nhà phân phối có hóa đơn điện tử rõ ràng",
        },
        {
          id: "er-2",
          category: "direct_aid",
          label: "Hỗ trợ tiền mặt hộ gia đình thiệt hại nặng sau bão",
          quantity: 50,
          unitCostVnd: "2000000",
          notes: "Phối hợp UBND/UBMTTQ xã lập danh sách đúng đối tượng",
        },
        {
          id: "er-3",
          category: "logistics",
          label: "Thuê xe tải vận chuyển hàng cứu trợ & áo phao bảo hộ",
          quantity: 2,
          unitCostVnd: "12500000",
          notes: "2 chuyến xe 5 tấn vào địa bàn bị ảnh hưởng",
        },
        {
          id: "er-4",
          category: "contingency",
          label: "Dự phòng y tế khẩn cấp & phát sinh tuyến đường chia cắt",
          quantity: 1,
          unitCostVnd: "20000000",
          notes: "7,14% tổng dự toán; công khai chi tiết từng khoản chi",
        },
      ],
      milestones: [
        {
          id: "er-m1",
          title: "Đợt 1: Mua khẩn cấp 300 phần nhu yếu phẩm & điều xe vận chuyển",
          allocationMode: "percent",
          percent: 40,
          amountVnd: "112000000",
          plannedPhase: "Ngày 1–3 kể từ khi phát động",
          proofType: "red_invoice",
        },
        {
          id: "er-m2",
          title: "Đợt 2: Phối hợp UBND/UBMTTQ xã trao tiền mặt & hàng cứu trợ",
          allocationMode: "percent",
          percent: 45,
          amountVnd: "126000000",
          plannedPhase: "Ngày 4–7 tại địa bàn thụ hưởng",
          proofType: "beneficiary_list",
        },
        {
          id: "er-m3",
          title: "Đợt 3: Đối soát sao kê, công khai chứng từ & khóa tiếp nhận",
          allocationMode: "percent",
          percent: 15,
          amountVnd: "42000000",
          plannedPhase: "Ngày 10–14 (tổng kết Điều 19)",
          proofType: "bank_statement",
        },
      ],
    },
  },
  {
    id: "creative_back",
    name: "Dự án sáng tạo cộng đồng (Back)",
    shortName: "Dự án sáng tạo",
    campaignType: "creative",
    badgeLabel: "Dự án sáng tạo · Back",
    summary:
      "Gây quỹ xuất bản ấn phẩm cộng đồng theo mốc sản xuất, quà tri ân người đồng hành (Backer) và sao kê chi phí.",
    draft: {
      presetId: "creative_back",
      campaignTitle: "Ấn phẩm sách ảnh & tư liệu Di sản làng nghề Việt",
      campaignType: "creative",
      items: [
        {
          id: "cb-1",
          category: "construction",
          label: "Sản xuất nội dung, chụp ảnh thực địa & biên tập bản thảo",
          quantity: 1,
          unitCostVnd: "80000000",
          notes: "Thực hiện tại 8 làng nghề truyền thống trong 6 tuần",
        },
        {
          id: "cb-2",
          category: "direct_aid",
          label: "In ấn 500 bản sách bìa cứng & bộ quà tri ân người đồng hành",
          quantity: 500,
          unitCostVnd: "160000",
          notes: "Giấy mỹ thuật định lượng cao, kèm chứng từ nhà in",
        },
        {
          id: "cb-3",
          category: "logistics",
          label: "Đóng gói chống sốc, giao quà toàn quốc & buổi ra mắt",
          quantity: 1,
          unitCostVnd: "20000000",
          notes: "Gửi mã vận đơn cho từng người đồng hành",
        },
        {
          id: "cb-4",
          category: "verification",
          label: "Giấy phép xuất bản, bản quyền tư liệu & đối soát chi phí",
          quantity: 1,
          unitCostVnd: "10000000",
          notes: "Hợp đồng cấp phép với NXB và tác giả tư liệu",
        },
        {
          id: "cb-5",
          category: "contingency",
          label: "Dự phòng chênh lệch giá giấy in & cước vận chuyển",
          quantity: 1,
          unitCostVnd: "10000000",
          notes: "5% tổng dự toán; báo cáo minh bạch cho cộng đồng Backer",
        },
      ],
      milestones: [
        {
          id: "cb-m1",
          title: "Đợt 1: Hoàn thiện bản thảo, cấp phép xuất bản & đặt cọc nhà in",
          allocationMode: "percent",
          percent: 35,
          amountVnd: "70000000",
          plannedPhase: "Tháng 1 sau khi đạt mục tiêu",
          proofType: "red_invoice",
        },
        {
          id: "cb-m2",
          title: "Đợt 2: In ấn hoàn chỉnh 500 ấn phẩm & kiểm tra bản mẫu",
          allocationMode: "percent",
          percent: 45,
          amountVnd: "90000000",
          plannedPhase: "Tháng 2 (nghiệm thu thành phẩm)",
          proofType: "acceptance_report",
        },
        {
          id: "cb-m3",
          title: "Đợt 3: Giao quà tri ân người đồng hành & công bố sao kê dự án",
          allocationMode: "percent",
          percent: 20,
          amountVnd: "40000000",
          plannedPhase: "Tháng 3 (hoàn tất bàn giao)",
          proofType: "bank_statement",
        },
      ],
    },
  },
] as const

const PRESET_MAP = new Map<BudgetPresetId, BudgetPreset>(BUDGET_PLANNER_PRESETS.map((preset) => [preset.id, preset]))

export const BUDGET_PLANNER_FAQS: readonly BudgetPlannerFaqItem[] = [
  {
    id: "budget-why-transparent",
    question: "Vì sao cần công khai bảng dự toán và lộ trình giải ngân trước khi mở chiến dịch?",
    answer:
      "Người ủng hộ luôn muốn biết rõ từng khoản chi cụ thể trước khi chuyển khoản. Một bảng dự toán bóc tách theo hạng mục (hỗ trợ trực tiếp, vật tư, vận chuyển, dự phòng) kèm lộ trình giải ngân gắn chứng từ giúp tăng mạnh niềm tin ngay từ ngày đầu, đồng thời là căn cứ đối chiếu thuận lợi khi công khai sao kê theo Nghị định 93/2021/NĐ-CP.",
  },
  {
    id: "budget-contingency-ratio",
    question: "Khoản dự phòng phát sinh nên chiếm bao nhiêu phần trăm tổng dự toán là hợp lý?",
    answer:
      "Thông lệ minh bạch khuyến nghị khoản dự phòng phát sinh không vượt quá 10%–15% tổng ngân sách chiến dịch. Nếu tỷ lệ dự phòng vượt 15%, công cụ sẽ tự động cảnh báo để bạn tách rõ các hạng mục cụ thể hơn và ghi chú minh bạch phương án xử lý phần dự phòng nếu không dùng hết (ví dụ: tăng thêm suất hỗ trợ cùng mục tiêu hoặc công khai số dư cuối kỳ).",
  },
  {
    id: "budget-milestone-balance",
    question: "Lộ trình giải ngân theo từng đợt cần đáp ứng nguyên tắc nào?",
    answer:
      "Tổng giá trị các đợt giải ngân nên khớp đúng 100% tổng dự toán (chênh lệch chưa phân bổ bằng 0 ₫), và mỗi đợt cần gắn trước loại chứng từ đối chiếu cụ thể (hóa đơn GTGT, biên bản bàn giao, biên bản nghiệm thu hoặc sao kê ngân hàng). Nhờ vậy cộng đồng có thể theo dõi tiến độ giải ngân minh bạch theo từng mốc thay vì dồn toàn bộ vào một lần chi.",
  },
  {
    id: "budget-privacy-local",
    question: "Dữ liệu dự toán tôi nhập trên /du-toan có bị gửi lên máy chủ không?",
    answer:
      "Không. Công cụ lập dự toán hoạt động 100% cục bộ trên trình duyệt của bạn với không một yêu cầu mạng nào. Bản nháp dự toán (không chứa dữ liệu cá nhân nhạy cảm như số tài khoản, số điện thoại hay CCCD) chỉ được lưu tạm ngay trên trình duyệt của thiết bị bạn đang dùng để tránh mất khi tải lại trang, và bạn có thể xóa sạch chỉ bằng một chạm vào nút Đặt lại dự toán.",
  },
  {
    id: "budget-export-usage",
    question: "Tôi có thể dùng bản tóm tắt xuất ra ở đâu sau khi lập xong dự toán?",
    answer:
      "Bạn có thể sao chép ngay Bản văn bản thuần để dán thẳng vào bài đăng kêu gọi trên Zalo, Facebook, hoặc chọn Bản Markdown chuẩn để dán vào phần mô tả chiến dịch khi khởi tạo trên Give.vn. Ngoài ra, nút In / Lưu PDF A4 giúp bạn xuất nhanh một bản dự toán sạch sẽ để đính kèm hồ sơ gửi UBND cấp xã, nhà tài trợ doanh nghiệp hoặc ban vận động.",
  },
] as const

/** Returns a fresh mutable clone of a preset draft so state edits never mutate constants. */
export function createDraftFromPreset(presetId: BudgetPresetId = "scholarship"): BudgetPlanDraft {
  const preset = PRESET_MAP.get(presetId) ?? BUDGET_PLANNER_PRESETS[0]
  return {
    presetId: preset.id,
    campaignTitle: preset.draft.campaignTitle,
    campaignType: preset.draft.campaignType,
    items: preset.draft.items.map((item) => ({ ...item })),
    milestones: preset.draft.milestones.map((m) => ({ ...m })),
  }
}

export function getBudgetCategoryMeta(categoryId: BudgetCategoryId): BudgetCategoryMeta {
  return CATEGORY_MAP.get(categoryId) ?? BUDGET_CATEGORIES[0]
}

export function getProofTypeMeta(proofTypeId: ProofTypeId): ProofTypeMeta {
  return PROOF_TYPE_MAP.get(proofTypeId) ?? PROOF_TYPES[0]
}

export function getBudgetPreset(presetId: BudgetPresetId): BudgetPreset {
  return PRESET_MAP.get(presetId) ?? BUDGET_PLANNER_PRESETS[0]
}

/**
 * Strips ASCII control chars, raw HTML angle brackets (`<`, `>`), and collapses
 * whitespace so user-supplied text is safe in plain-text and Markdown exports.
 */
export function sanitizeBudgetText(value: unknown, maxLength = 160): string {
  if (typeof value !== "string") return ""
  const cleaned = value
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .replace(/[<>]/g, "")
    .replace(/\s+/g, " ")
    .trim()
  return cleaned.length > maxLength ? cleaned.slice(0, maxLength).trim() : cleaned
}

/**
 * Parses arbitrary user/stored VND input into an exact non-negative `BigInt`,
 * clamping negatives, `NaN`, `Infinity`, decimals, and malformed text to `0n`
 * and capping at `MAX_VND_UNIT_AMOUNT`.
 */
export function parseVndBigInt(value: unknown): bigint {
  if (typeof value === "bigint") {
    if (value <= 0n) return 0n
    return value > MAX_VND_UNIT_AMOUNT ? MAX_VND_UNIT_AMOUNT : value
  }
  if (typeof value === "number") {
    if (!Number.isFinite(value) || value <= 0) return 0n
    const floored = BigInt(Math.floor(value))
    return floored > MAX_VND_UNIT_AMOUNT ? MAX_VND_UNIT_AMOUNT : floored
  }
  if (typeof value !== "string") return 0n

  const trimmed = value.trim()
  if (trimmed === "" || trimmed.startsWith("-")) return 0n

  // Strip optional trailing currency suffix before checking grouping/digits.
  const withoutCurrency = trimmed.replace(/[ \u00a0\u202f]*(?:vn[dđ]|₫|đ)$/i, "").trim()
  if (withoutCurrency === "") return 0n

  // Reject decimal/scientific inputs (e.g. "1.5", "1e6", "50.000,50") instead of
  // silently multiplying them by 10x or 100x.
  const isPlainDigits = /^[0-9]+$/.test(withoutCurrency)
  const isDotGrouped = /^0*[0-9]{1,3}(?:\.[0-9]{3})+$/.test(withoutCurrency)
  const isCommaGrouped = /^0*[0-9]{1,3}(?:,[0-9]{3})+$/.test(withoutCurrency)
  const isSpaceGrouped = /^0*[0-9]{1,3}(?:[ \u00a0\u202f][0-9]{3})+$/.test(withoutCurrency)

  if (!isPlainDigits && !isDotGrouped && !isCommaGrouped && !isSpaceGrouped) {
    return 0n
  }

  const digits = withoutCurrency.replace(/[^0-9]/g, "").replace(/^0+/, "")
  if (digits === "") return 0n

  try {
    const parsed = BigInt(digits)
    if (parsed <= 0n) return 0n
    return parsed > MAX_VND_UNIT_AMOUNT ? MAX_VND_UNIT_AMOUNT : parsed
  } catch {
    return 0n
  }
}

/** Normalizes any VND input to a canonical ASCII integer digit string (`"0"` for empty/invalid). */
export function normalizeVndDigitString(value: unknown): string {
  return parseVndBigInt(value).toString()
}

/** Clamps quantity to a safe non-negative integer in `[0, MAX_ITEM_QUANTITY]`. */
export function clampQuantity(value: unknown): number {
  if (typeof value === "string") {
    const digits = value.trim().replace(/[.,\s]/g, "")
    if (!/^[0-9]+$/.test(digits)) return 0
    const parsed = Number(digits)
    if (!Number.isFinite(parsed) || parsed <= 0) return 0
    return Math.min(MAX_ITEM_QUANTITY, Math.floor(parsed))
  }
  if (typeof value === "number") {
    if (!Number.isFinite(value) || value <= 0) return 0
    return Math.min(MAX_ITEM_QUANTITY, Math.floor(value))
  }
  return 0
}

/** Clamps milestone percentage to an integer in `[0, 100]`. */
export function clampPercent(value: unknown): number {
  if (typeof value === "string") {
    const trimmed = value.trim()
    if (!/^[0-9]+$/.test(trimmed)) return 0
    const parsed = Number(trimmed)
    if (!Number.isFinite(parsed) || parsed <= 0) return 0
    return Math.min(100, Math.floor(parsed))
  }
  if (typeof value === "number") {
    if (!Number.isFinite(value) || value <= 0) return 0
    return Math.min(100, Math.floor(value))
  }
  return 0
}

/**
 * Computes `part / total` in integer basis points (`100` bps = `1.00%`, `10000` bps = `100.00%`)
 * using exact `BigInt` half-up rounding with zero floating-point operations.
 */
export function computeShareBps(part: bigint, total: bigint): number {
  if (total <= 0n || part <= 0n) return 0
  const bpsBig = (part * 10000n + total / 2n) / total
  // Cap safely for display while preserving exact values well past 100%.
  if (bpsBig > 999_999n) return 999_999
  return Number(bpsBig)
}

/** Formats basis points as a clean Vietnamese percentage string (`1500` -> `"15%"`, `714` -> `"7,14%"`). */
export function formatBpsPercent(bps: number): string {
  if (!Number.isFinite(bps) || bps <= 0) return "0%"
  const safe = Math.floor(bps)
  const whole = Math.floor(safe / 100)
  const frac = safe % 100
  if (frac === 0) return `${whole}%`
  const fracPadded = String(frac).padStart(2, "0").replace(/0+$/, "")
  return `${whole},${fracPadded}%`
}

/** Formats an exact `BigInt` VND integer with Vietnamese dot thousand separators (`125000000n` -> `"125.000.000\u00a0₫"`). */
export function formatVndBigInt(amount: bigint, options: { withSymbol?: boolean } = {}): string {
  const withSymbol = options.withSymbol ?? true
  const isNegative = amount < 0n
  const absDigits = (isNegative ? -amount : amount).toString()
  const grouped = absDigits.replace(/\B(?=(\d{3})+(?!\d))/g, ".")
  const signed = isNegative ? `-${grouped}` : grouped
  return withSymbol ? `${signed}\u00a0₫` : signed
}

/** Formats a raw digit string for editable VND input fields (`"2000000"` -> `"2.000.000"`, `""` or `"0"` -> `"0"`). */
export function formatVndEditableDigits(raw: string): string {
  const digits = raw.replace(/[^0-9]/g, "").replace(/^0+/, "")
  if (digits === "") return ""
  return digits.slice(0, 15).replace(/\B(?=(\d{3})+(?!\d))/g, ".")
}

/**
 * Pure exact `BigInt` budget & milestone evaluation engine.
 * Never throws, never loses precision, and produces deterministic diagnostics.
 */
export function evaluateBudgetPlan(draft: BudgetPlanDraft): BudgetPlanEvaluation {
  const rawItems = draft.items.slice(0, MAX_LINE_ITEMS)
  const rawMilestones = draft.milestones.slice(0, MAX_MILESTONES)

  let directProgramTotalVnd = 0n
  let contingencyTotalVnd = 0n

  const preliminaryItems = rawItems.map((item) => {
    const qty = clampQuantity(item.quantity)
    const unitCostVnd = parseVndBigInt(item.unitCostVnd)
    const lineTotalVnd = BigInt(qty) * unitCostVnd
    if (item.category === "contingency") {
      contingencyTotalVnd += lineTotalVnd
    } else {
      directProgramTotalVnd += lineTotalVnd
    }
    return { item, unitCostVnd, lineTotalVnd }
  })

  const grandTotalVnd = directProgramTotalVnd + contingencyTotalVnd

  const items: EvaluatedLineItem[] = preliminaryItems.map((entry) => ({
    item: entry.item,
    unitCostVnd: entry.unitCostVnd,
    lineTotalVnd: entry.lineTotalVnd,
    shareBps: computeShareBps(entry.lineTotalVnd, grandTotalVnd),
  }))

  const categoryTotals: EvaluatedCategoryTotal[] = BUDGET_CATEGORIES.map((category) => {
    let totalVnd = 0n
    let itemCount = 0
    for (const entry of items) {
      if (entry.item.category === category.id) {
        totalVnd += entry.lineTotalVnd
        itemCount += 1
      }
    }
    return {
      category,
      itemCount,
      totalVnd,
      shareBps: computeShareBps(totalVnd, grandTotalVnd),
    }
  })

  const contingencyBps = computeShareBps(contingencyTotalVnd, grandTotalVnd)
  const isContingencyHigh =
    grandTotalVnd > 0n && contingencyTotalVnd * 10000n > grandTotalVnd * BigInt(CONTINGENCY_WARNING_THRESHOLD_BPS)

  let allocatedTotalVnd = 0n
  const milestones: EvaluatedMilestone[] = rawMilestones.map((milestone) => {
    const resolvedAmountVnd =
      milestone.allocationMode === "percent"
        ? (grandTotalVnd * BigInt(clampPercent(milestone.percent)) + 50n) / 100n
        : parseVndBigInt(milestone.amountVnd)
    allocatedTotalVnd += resolvedAmountVnd
    return {
      milestone,
      resolvedAmountVnd,
      shareBps: computeShareBps(resolvedAmountVnd, grandTotalVnd),
    }
  })

  const allocatedBps = computeShareBps(allocatedTotalVnd, grandTotalVnd)
  const unallocatedVnd = grandTotalVnd - allocatedTotalVnd
  const isBalanced = grandTotalVnd > 0n && milestones.length > 0 && unallocatedVnd === 0n

  const diagnostics: BudgetDiagnostic[] = []

  if (grandTotalVnd === 0n) {
    diagnostics.push({
      code: "empty_budget",
      severity: "warning",
      title: "Chưa có tổng dự toán",
      message: "Hãy thêm ít nhất một hạng mục chi với số lượng và đơn giá lớn hơn 0 ₫ để bắt đầu lập dự toán.",
    })
  }

  if (isContingencyHigh) {
    const isVeryHigh = contingencyTotalVnd * 10000n > grandTotalVnd * 2500n
    const contingencyLabel =
      contingencyBps <= CONTINGENCY_WARNING_THRESHOLD_BPS ? "> 15%" : `${formatBpsPercent(contingencyBps)} > 15%`
    diagnostics.push({
      code: "high_contingency",
      severity: isVeryHigh ? "danger" : "warning",
      title: `Tỷ lệ dự phòng cao (${contingencyLabel})`,
      message:
        "Khuyến nghị giữ khoản dự phòng phát sinh ở mức ≤ 15% tổng ngân sách để tăng độ tin cậy với người ủng hộ. Hãy tách các chi phí dự kiến thành hạng mục cụ thể hoặc giảm tỷ lệ dự phòng.",
    })
  }

  if (grandTotalVnd > 0n && milestones.length === 0) {
    diagnostics.push({
      code: "no_milestones",
      severity: "warning",
      title: "Chưa thiết lập lộ trình giải ngân",
      message:
        "Hãy chia ngân sách thành tối thiểu 1–3 đợt giải ngân gắn chứng từ đối chiếu (hóa đơn GTGT, biên bản bàn giao, sao kê) để minh bạch tiến độ.",
    })
  }

  if (grandTotalVnd > 0n && milestones.length > 0 && unallocatedVnd < 0n) {
    diagnostics.push({
      code: "over_allocated",
      severity: "danger",
      title: `Tổng các đợt giải ngân vượt dự toán ${formatVndBigInt(-unallocatedVnd)}`,
      message:
        "Tổng số tiền phân bổ cho các đợt giải ngân đang lớn hơn tổng dự toán hạng mục. Hãy điều chỉnh lại phần trăm hoặc số tiền để khớp đúng 100%.",
    })
  } else if (grandTotalVnd > 0n && milestones.length > 0 && unallocatedVnd > 0n) {
    diagnostics.push({
      code: "under_allocated",
      severity: "warning",
      title: `Còn ${formatVndBigInt(unallocatedVnd)} chưa phân bổ vào đợt giải ngân`,
      message:
        "Toàn bộ tổng dự toán cần được phân bổ hết (chênh lệch 0 ₫) vào các đợt giải ngân để người ủng hộ thấy rõ kế hoạch chi trọn gói.",
    })
  }

  const untitledMilestoneCount = milestones.filter((m) => sanitizeBudgetText(m.milestone.title) === "").length
  if (untitledMilestoneCount > 0) {
    diagnostics.push({
      code: "missing_milestone_title",
      severity: "warning",
      title: `${untitledMilestoneCount} đợt giải ngân chưa có tên mục tiêu`,
      message: "Hãy đặt tên rõ ràng cho từng đợt giải ngân để cộng đồng dễ theo dõi khi đối chiếu chứng từ.",
    })
  }

  const hasDanger = diagnostics.some((d) => d.severity === "danger")
  const hasWarning = diagnostics.some((d) => d.severity === "warning")

  if (grandTotalVnd === 0n) {
    return {
      items,
      categoryTotals,
      directProgramTotalVnd,
      contingencyTotalVnd,
      grandTotalVnd,
      contingencyBps,
      isContingencyHigh,
      milestones,
      allocatedTotalVnd,
      allocatedBps,
      unallocatedVnd,
      isBalanced,
      status: "incomplete",
      statusLabel: "Chưa có hạng mục",
      statusDescription: "Thêm hạng mục chi và lộ trình giải ngân để hoàn thiện bản dự toán minh bạch.",
      badgeTone: "neutral",
      progressTone: "neutral",
      diagnostics,
    }
  }

  if (!hasDanger && !hasWarning && isBalanced) {
    return {
      items,
      categoryTotals,
      directProgramTotalVnd,
      contingencyTotalVnd,
      grandTotalVnd,
      contingencyBps,
      isContingencyHigh,
      milestones,
      allocatedTotalVnd,
      allocatedBps,
      unallocatedVnd,
      isBalanced,
      status: "ready",
      statusLabel: "Cân đối · Sẵn sàng công khai",
      statusDescription:
        "Tổng dự toán và lộ trình giải ngân khớp 100% (chênh lệch 0 ₫), tỷ lệ dự phòng trong ngưỡng khuyến nghị ≤ 15%.",
      badgeTone: "brand",
      progressTone: "primary",
      diagnostics,
    }
  }

  return {
    items,
    categoryTotals,
    directProgramTotalVnd,
    contingencyTotalVnd,
    grandTotalVnd,
    contingencyBps,
    isContingencyHigh,
    milestones,
    allocatedTotalVnd,
    allocatedBps,
    unallocatedVnd,
    isBalanced,
    status: "needs_attention",
    statusLabel: hasDanger ? "Cần chỉnh sửa ngay" : "Cần cân đối thêm",
    statusDescription: hasDanger
      ? "Dự toán đang có chênh lệch vượt ngân sách hoặc tỷ lệ dự phòng quá cao. Hãy điều chỉnh trước khi công khai."
      : "Còn một vài điểm cần rà soát (chênh lệch phân bổ hoặc tỷ lệ dự phòng > 15%) để bản dự toán chặt chẽ nhất.",
    badgeTone: hasDanger ? "danger" : "warning",
    progressTone: hasDanger ? "danger" : "warning",
    diagnostics,
  }
}

/**
 * Balances the last milestone in the draft so total milestone allocations match
 * `grandTotalVnd` exactly (`unallocatedVnd === 0n`). Switches the last milestone
 * to exact VND amount mode if rounding would otherwise leave a residual.
 */
export function balanceLastMilestone(draft: BudgetPlanDraft): BudgetPlanDraft {
  if (draft.milestones.length === 0) return draft
  const evaluation = evaluateBudgetPlan(draft)
  if (evaluation.grandTotalVnd <= 0n || evaluation.unallocatedVnd === 0n) return draft

  const lastIndex = draft.milestones.length - 1
  let sumBeforeLast = 0n
  for (let i = 0; i < lastIndex; i += 1) {
    sumBeforeLast += evaluation.milestones[i]?.resolvedAmountVnd ?? 0n
  }

  const remainingForLast = evaluation.grandTotalVnd - sumBeforeLast
  if (remainingForLast < 0n) return draft

  const nextMilestones = draft.milestones.map((milestone, index) => {
    if (index !== lastIndex) return milestone
    return {
      ...milestone,
      allocationMode: "amount" as const,
      amountVnd: remainingForLast.toString(),
      percent: Math.min(100, Math.round(computeShareBps(remainingForLast, evaluation.grandTotalVnd) / 100)),
    }
  })

  return {
    ...draft,
    milestones: nextMilestones,
  }
}

function escapeMarkdownCell(text: string): string {
  return sanitizeBudgetText(text, 160).replace(/\|/g, "\\|")
}

export function formatContingencyShare(
  evaluation: Pick<BudgetPlanEvaluation, "isContingencyHigh" | "contingencyBps">
): string {
  return evaluation.isContingencyHigh && evaluation.contingencyBps <= CONTINGENCY_WARNING_THRESHOLD_BPS
    ? "> 15%"
    : formatBpsPercent(evaluation.contingencyBps)
}

export function formatBudgetItemShare(
  entry: Pick<EvaluatedLineItem, "item" | "lineTotalVnd" | "shareBps">,
  grandTotalVnd: bigint
): string {
  if (
    entry.item.category === "contingency" &&
    grandTotalVnd > 0n &&
    entry.lineTotalVnd * 10000n > grandTotalVnd * BigInt(CONTINGENCY_WARNING_THRESHOLD_BPS) &&
    entry.shareBps <= CONTINGENCY_WARNING_THRESHOLD_BPS
  ) {
    return "> 15%"
  }
  return formatBpsPercent(entry.shareBps)
}

/**
 * Generates an XSS-safe plain-text budget & milestone summary ready to paste
 * straight into Zalo, Facebook, or messaging apps (zero raw HTML).
 */
export function buildPlainTextBudgetSummary(
  draft: BudgetPlanDraft,
  evaluation: BudgetPlanEvaluation = evaluateBudgetPlan(draft)
): string {
  const title = sanitizeBudgetText(draft.campaignTitle, 140) || "[Tên chiến dịch chưa nhập]"
  const typeLabel = draft.campaignType === "creative" ? "Dự án sáng tạo (Back)" : "Chiến dịch thiện nguyện"

  const lines: string[] = [
    `DỰ TOÁN MINH BẠCH & LỘ TRÌNH GIẢI NGÂN`,
    `Chiến dịch: ${title}`,
    `Phân loại: ${typeLabel}`,
    `Tổng dự toán: ${formatVndBigInt(evaluation.grandTotalVnd)}`,
    `- Chi trực tiếp & triển khai: ${formatVndBigInt(evaluation.directProgramTotalVnd)} (${formatBpsPercent(computeShareBps(evaluation.directProgramTotalVnd, evaluation.grandTotalVnd))})`,
    `- Dự phòng phát sinh: ${formatVndBigInt(evaluation.contingencyTotalVnd)} (${formatContingencyShare(evaluation)})`,
    "",
    "I. CHI TIẾT HẠNG MỤC DỰ TOÁN",
  ]

  if (evaluation.items.length === 0) {
    lines.push("- Chưa có hạng mục nào.")
  } else {
    evaluation.items.forEach((entry, idx) => {
      const cat = getBudgetCategoryMeta(entry.item.category).shortLabel
      const itemLabel = sanitizeBudgetText(entry.item.label, 120) || `Hạng mục #${idx + 1}`
      const note = sanitizeBudgetText(entry.item.notes, 120)
      const qty = clampQuantity(entry.item.quantity)
      lines.push(
        `${idx + 1}. [${cat}] ${itemLabel}: ${qty} × ${formatVndBigInt(entry.unitCostVnd)} = ${formatVndBigInt(entry.lineTotalVnd)} (${formatBudgetItemShare(entry, evaluation.grandTotalVnd)})`
      )
      if (note) {
        lines.push(`   Ghi chú: ${note}`)
      }
    })
  }

  lines.push("", "II. LỘ TRÌNH GIẢI NGÂN & CHỨNG TỪ ĐỐI CHIẾU")

  if (evaluation.milestones.length === 0) {
    lines.push("- Chưa thiết lập đợt giải ngân.")
  } else {
    evaluation.milestones.forEach((entry, idx) => {
      const mTitle = sanitizeBudgetText(entry.milestone.title, 120) || `Đợt ${idx + 1}`
      const phase = sanitizeBudgetText(entry.milestone.plannedPhase, 80) || "Chưa ấn định thời gian"
      const proof = getProofTypeMeta(entry.milestone.proofType).label
      lines.push(
        `${idx + 1}. ${mTitle} — ${formatVndBigInt(entry.resolvedAmountVnd)} (${formatBpsPercent(entry.shareBps)})`
      )
      lines.push(`   Thời điểm: ${phase} | Chứng từ: ${proof}`)
    })
  }

  lines.push("")
  if (evaluation.unallocatedVnd === 0n && evaluation.grandTotalVnd > 0n) {
    lines.push(`Tổng phân bổ giải ngân: ${formatVndBigInt(evaluation.allocatedTotalVnd)} (Khớp 100% dự toán).`)
  } else if (evaluation.unallocatedVnd > 0n) {
    lines.push(`Lưu ý: Còn ${formatVndBigInt(evaluation.unallocatedVnd)} chưa phân bổ vào lộ trình giải ngân.`)
  } else if (evaluation.unallocatedVnd < 0n) {
    lines.push(`Lưu ý: Tổng đợt giải ngân đang vượt dự toán ${formatVndBigInt(-evaluation.unallocatedVnd)}.`)
  }

  lines.push(
    "",
    "III. CAM KẾT MINH BẠCH (THAM KHẢO NGHỊ ĐỊNH 93/2021/NĐ-CP)",
    "- Tiếp nhận qua 1 tài khoản ngân hàng riêng biệt dành duy nhất cho chiến dịch.",
    "- Công khai trọn bộ sao kê đầu vào – đầu ra, hóa đơn và biên bản bàn giao theo từng đợt chi.",
    "- Số tiền dự phòng không dùng hết (nếu có) sẽ được công khai minh bạch phương án xử lý.",
    "(Lập trên công cụ dự toán miễn phí 0% phí nền tảng tại Give.vn/du-toan)"
  )

  return lines.join("\n")
}

/**
 * Generates an XSS-safe Markdown budget & milestone summary ready to paste
 * straight into Give campaign descriptions (zero raw HTML).
 */
export function buildMarkdownBudgetSummary(
  draft: BudgetPlanDraft,
  evaluation: BudgetPlanEvaluation = evaluateBudgetPlan(draft)
): string {
  const title = sanitizeBudgetText(draft.campaignTitle, 140) || "[Tên chiến dịch chưa nhập]"
  const typeLabel = draft.campaignType === "creative" ? "Dự án sáng tạo (Back)" : "Chiến dịch thiện nguyện"

  const lines: string[] = [
    `## Dự toán minh bạch: ${title}`,
    "",
    `- **Phân loại:** ${typeLabel}`,
    `- **Tổng dự toán:** **${formatVndBigInt(evaluation.grandTotalVnd)}**`,
    `- **Chi trực tiếp & triển khai:** ${formatVndBigInt(evaluation.directProgramTotalVnd)} (${formatBpsPercent(computeShareBps(evaluation.directProgramTotalVnd, evaluation.grandTotalVnd))})`,
    `- **Dự phòng phát sinh:** ${formatVndBigInt(evaluation.contingencyTotalVnd)} (${formatContingencyShare(evaluation)})`,
    "",
    "### 1. Bảng hạng mục chi tiết",
    "",
    "| STT | Nhóm chi | Hạng mục | SL | Đơn giá | Thành tiền | Tỷ trọng |",
    "| --- | --- | --- | ---: | ---: | ---: | ---: |",
  ]

  if (evaluation.items.length === 0) {
    lines.push("| — | — | Chưa có hạng mục | 0 | 0\u00a0₫ | 0\u00a0₫ | 0% |")
  } else {
    evaluation.items.forEach((entry, idx) => {
      const cat = escapeMarkdownCell(getBudgetCategoryMeta(entry.item.category).shortLabel)
      const label = escapeMarkdownCell(entry.item.label) || `Hạng mục #${idx + 1}`
      const note = escapeMarkdownCell(entry.item.notes)
      const labelWithNote = note ? `${label} (${note})` : label
      const qty = clampQuantity(entry.item.quantity)
      lines.push(
        `| ${idx + 1} | ${cat} | ${labelWithNote} | ${qty} | ${formatVndBigInt(entry.unitCostVnd)} | **${formatVndBigInt(entry.lineTotalVnd)}** | ${formatBudgetItemShare(entry, evaluation.grandTotalVnd)} |`
      )
    })
  }

  lines.push(
    "",
    "### 2. Lộ trình giải ngân & chứng từ đối chiếu",
    "",
    "| Đợt | Mục tiêu giải ngân | Thời gian dự kiến | Số tiền | Tỷ trọng | Chứng từ công khai |",
    "| --- | --- | --- | ---: | ---: | --- |"
  )

  if (evaluation.milestones.length === 0) {
    lines.push("| — | Chưa thiết lập đợt giải ngân | — | 0\u00a0₫ | 0% | — |")
  } else {
    evaluation.milestones.forEach((entry, idx) => {
      const mTitle = escapeMarkdownCell(entry.milestone.title) || `Đợt ${idx + 1}`
      const phase = escapeMarkdownCell(entry.milestone.plannedPhase) || "Chưa ấn định"
      const proof = escapeMarkdownCell(getProofTypeMeta(entry.milestone.proofType).label)
      lines.push(
        `| Đợt ${idx + 1} | ${mTitle} | ${phase} | **${formatVndBigInt(entry.resolvedAmountVnd)}** | ${formatBpsPercent(entry.shareBps)} | ${proof} |`
      )
    })
  }

  lines.push(
    "",
    "### 3. Cam kết minh bạch theo Nghị định 93/2021/NĐ-CP",
    "",
    "- Sử dụng **01 tài khoản ngân hàng riêng biệt** cho chiến dịch này.",
    "- Công khai nguyên vẹn **sao kê ngân hàng đầu vào – đầu ra**, hóa đơn GTGT và biên bản bàn giao theo từng đợt giải ngân.",
    "- Cam kết xử lý minh bạch phần dự phòng chưa sử dụng hết (nếu có) và đối soát toàn bộ số dư cuối kỳ."
  )

  return lines.join("\n")
}

function sanitizeCsvFreeText(value: unknown, maxLength = 300): string {
  if (typeof value !== "string") return ""
  const cleaned = value.replace(/\u0000/g, "")
  return cleaned.length > maxLength ? cleaned.slice(0, maxLength) : cleaned
}

/**
 * Builds a clean ASCII `.csv` filename slug for a budget plan export.
 */
export function buildBudgetCsvFilename(draft: Pick<BudgetPlanDraft, "campaignTitle" | "presetId">): string {
  const base = sanitizeBudgetText(draft.campaignTitle, 80) || draft.presetId || "du-toan"
  return `give-du-toan-${csvFilenameSlug(base, "du-toan")}.csv`
}

/**
 * Generates a UTF-8 BOM, RFC-4180, spreadsheet formula-injection-safe CSV export
 * of the campaign budget items, category subtotals, and disbursement milestones
 * using exact `BigInt` integer VND arithmetic (100% browser-local).
 */
export function buildBudgetCsv(
  draft: BudgetPlanDraft,
  evaluation: BudgetPlanEvaluation = evaluateBudgetPlan(draft)
): string {
  const rawTitle = sanitizeCsvFreeText(draft.campaignTitle, 160)
  const title = rawTitle.trim() ? rawTitle : "[Tên chiến dịch chưa nhập]"
  const typeLabel = draft.campaignType === "creative" ? "Dự án sáng tạo (Back)" : "Chiến dịch thiện nguyện"
  const directShareBps = computeShareBps(evaluation.directProgramTotalVnd, evaluation.grandTotalVnd)
  const totalShareLabel = evaluation.grandTotalVnd > 0n ? "100%" : "0%"

  const rows: CsvCell[][] = [
    ["DỰ TOÁN MINH BẠCH & LỘ TRÌNH GIẢI NGÂN (GIVE.VN)"],
    ["Tên chiến dịch", title],
    ["Phân loại", typeLabel],
    ["Trạng thái cân đối", evaluation.statusLabel],
    ["Tổng dự toán (VND)", evaluation.grandTotalVnd.toString(), totalShareLabel],
    ["Chi trực tiếp & triển khai (VND)", evaluation.directProgramTotalVnd.toString(), formatBpsPercent(directShareBps)],
    ["Dự phòng phát sinh (VND)", evaluation.contingencyTotalVnd.toString(), formatContingencyShare(evaluation)],
    [],
    ["I. CHI TIẾT HẠNG MỤC DỰ TOÁN"],
    ["STT", "Nhóm chi", "Tên hạng mục", "Số lượng", "Đơn giá (VND)", "Thành tiền (VND)", "Tỷ trọng", "Ghi chú"],
  ]

  if (evaluation.items.length === 0) {
    rows.push(["", "", "Chưa có hạng mục nào", 0, "0", "0", "0%", ""])
  } else {
    evaluation.items.forEach((entry, idx) => {
      const cat = getBudgetCategoryMeta(entry.item.category).label
      const rawLabel = sanitizeCsvFreeText(entry.item.label, 160)
      const label = rawLabel.trim() ? rawLabel : `Hạng mục #${idx + 1}`
      const notes = sanitizeCsvFreeText(entry.item.notes, 300)
      const qty = clampQuantity(entry.item.quantity)
      rows.push([
        idx + 1,
        cat,
        label,
        qty,
        entry.unitCostVnd.toString(),
        entry.lineTotalVnd.toString(),
        formatBudgetItemShare(entry, evaluation.grandTotalVnd),
        notes,
      ])
    })
  }

  rows.push(["", "", "TỔNG CỘNG DỰ TOÁN", "", "", evaluation.grandTotalVnd.toString(), totalShareLabel, ""])

  rows.push([], ["II. TỔNG HỢP THEO NHÓM CHI"], ["Nhóm chi", "Số hạng mục", "Tổng tiền (VND)", "Tỷ trọng"])

  for (const cat of evaluation.categoryTotals) {
    const shareText =
      cat.category.id === "contingency" ? formatContingencyShare(evaluation) : formatBpsPercent(cat.shareBps)
    rows.push([cat.category.label, cat.itemCount, cat.totalVnd.toString(), shareText])
  }
  rows.push(["TỔNG CỘNG", evaluation.items.length, evaluation.grandTotalVnd.toString(), totalShareLabel])

  rows.push(
    [],
    ["III. LỘ TRÌNH GIẢI NGÂN & CHỨNG TỪ ĐỐI CHIẾU"],
    [
      "Đợt",
      "Mục tiêu giải ngân",
      "Cách phân bổ",
      "Giá trị phân bổ",
      "Số tiền giải ngân (VND)",
      "Tỷ trọng",
      "Thời gian dự kiến",
      "Chứng từ công khai",
    ]
  )

  if (evaluation.milestones.length === 0) {
    rows.push(["", "Chưa thiết lập đợt giải ngân", "", "", "0", "0%", "", ""])
  } else {
    evaluation.milestones.forEach((entry, idx) => {
      const rawMilestoneTitle = sanitizeCsvFreeText(entry.milestone.title, 160)
      const mTitle = rawMilestoneTitle.trim() ? rawMilestoneTitle : `Đợt ${idx + 1}`
      const isPercent = entry.milestone.allocationMode === "percent"
      const modeLabel = isPercent ? "Theo tỷ lệ (%)" : "Số tiền cố định (VND)"
      const allocationValue = isPercent
        ? `${clampPercent(entry.milestone.percent)}%`
        : parseVndBigInt(entry.milestone.amountVnd).toString()
      const rawPhase = sanitizeCsvFreeText(entry.milestone.plannedPhase, 120)
      const phase = rawPhase.trim() ? rawPhase : "Chưa ấn định"
      const proof = getProofTypeMeta(entry.milestone.proofType).label
      rows.push([
        idx + 1,
        mTitle,
        modeLabel,
        allocationValue,
        entry.resolvedAmountVnd.toString(),
        formatBpsPercent(entry.shareBps),
        phase,
        proof,
      ])
    })
  }

  rows.push([
    "",
    "TỔNG PHÂN BỔ GIẢI NGÂN",
    "",
    "",
    evaluation.allocatedTotalVnd.toString(),
    formatBpsPercent(evaluation.allocatedBps),
    "",
    "",
  ])

  if (evaluation.unallocatedVnd < 0n) {
    rows.push(["", "CHÊNH LỆCH VƯỢT DỰ TOÁN", "", "", (-evaluation.unallocatedVnd).toString(), "", "", ""])
  } else {
    rows.push(["", "CÒN LẠI CHƯA PHÂN BỔ", "", "", evaluation.unallocatedVnd.toString(), "", "", ""])
  }

  return buildCsv(rows, { bom: true, newline: "\r\n" })
}

const VALID_PRESET_IDS = new Set<string>(BUDGET_PLANNER_PRESETS.map((p) => p.id))
const VALID_CATEGORY_IDS = new Set<string>(BUDGET_CATEGORIES.map((c) => c.id))
const VALID_PROOF_IDS = new Set<string>(PROOF_TYPES.map((p) => p.id))

/**
 * Safely parses a non-PII budget draft from browser `localStorage`.
 * Never throws; returns `null` when raw JSON is missing, malformed, or invalid.
 */
export function parseStoredBudgetDraft(raw: string | null): BudgetPlanDraft | null {
  if (!raw) return null
  try {
    const parsed: unknown = JSON.parse(raw)
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null
    const obj = parsed as Record<string, unknown>

    const presetId: BudgetPresetId =
      typeof obj.presetId === "string" && VALID_PRESET_IDS.has(obj.presetId)
        ? (obj.presetId as BudgetPresetId)
        : "scholarship"
    const campaignType: BudgetCampaignType = obj.campaignType === "creative" ? "creative" : "charity"
    const campaignTitle = sanitizeBudgetText(obj.campaignTitle, 140)

    if (!Array.isArray(obj.items) || !Array.isArray(obj.milestones)) return null

    const items: BudgetLineItem[] = []
    for (let i = 0; i < Math.min(obj.items.length, MAX_LINE_ITEMS); i += 1) {
      const rawItem = obj.items[i]
      if (!rawItem || typeof rawItem !== "object" || Array.isArray(rawItem)) continue
      const r = rawItem as Record<string, unknown>
      const category: BudgetCategoryId =
        typeof r.category === "string" && VALID_CATEGORY_IDS.has(r.category)
          ? (r.category as BudgetCategoryId)
          : "direct_aid"
      items.push({
        id: sanitizeBudgetText(r.id, 40) || `item-${i + 1}`,
        category,
        label: sanitizeBudgetText(r.label, 140),
        quantity: clampQuantity(r.quantity),
        unitCostVnd: normalizeVndDigitString(r.unitCostVnd),
        notes: sanitizeBudgetText(r.notes, 160),
      })
    }

    const milestones: DisbursementMilestone[] = []
    for (let i = 0; i < Math.min(obj.milestones.length, MAX_MILESTONES); i += 1) {
      const rawM = obj.milestones[i]
      if (!rawM || typeof rawM !== "object" || Array.isArray(rawM)) continue
      const r = rawM as Record<string, unknown>
      const allocationMode: MilestoneAllocationMode = r.allocationMode === "amount" ? "amount" : "percent"
      const proofType: ProofTypeId =
        typeof r.proofType === "string" && VALID_PROOF_IDS.has(r.proofType)
          ? (r.proofType as ProofTypeId)
          : "bank_statement"
      milestones.push({
        id: sanitizeBudgetText(r.id, 40) || `milestone-${i + 1}`,
        title: sanitizeBudgetText(r.title, 140),
        allocationMode,
        percent: clampPercent(r.percent),
        amountVnd: normalizeVndDigitString(r.amountVnd),
        plannedPhase: sanitizeBudgetText(r.plannedPhase, 80),
        proofType,
      })
    }

    return {
      presetId,
      campaignTitle,
      campaignType,
      items,
      milestones,
    }
  } catch {
    return null
  }
}

/** Serializes only non-PII budget draft fields for browser-local storage. */
export function serializeBudgetDraft(draft: BudgetPlanDraft): string {
  const safeDraft: BudgetPlanDraft = {
    presetId: VALID_PRESET_IDS.has(draft.presetId) ? draft.presetId : "scholarship",
    campaignTitle: sanitizeBudgetText(draft.campaignTitle, 140),
    campaignType: draft.campaignType === "creative" ? "creative" : "charity",
    items: draft.items.slice(0, MAX_LINE_ITEMS).map((item, idx) => ({
      id: sanitizeBudgetText(item.id, 40) || `item-${idx + 1}`,
      category: VALID_CATEGORY_IDS.has(item.category) ? item.category : "direct_aid",
      label: sanitizeBudgetText(item.label, 140),
      quantity: clampQuantity(item.quantity),
      unitCostVnd: normalizeVndDigitString(item.unitCostVnd),
      notes: sanitizeBudgetText(item.notes, 160),
    })),
    milestones: draft.milestones.slice(0, MAX_MILESTONES).map((m, idx) => ({
      id: sanitizeBudgetText(m.id, 40) || `milestone-${idx + 1}`,
      title: sanitizeBudgetText(m.title, 140),
      allocationMode: m.allocationMode === "amount" ? "amount" : "percent",
      percent: clampPercent(m.percent),
      amountVnd: normalizeVndDigitString(m.amountVnd),
      plannedPhase: sanitizeBudgetText(m.plannedPhase, 80),
      proofType: VALID_PROOF_IDS.has(m.proofType) ? m.proofType : "bank_statement",
    })),
  }
  return JSON.stringify(safeDraft)
}
