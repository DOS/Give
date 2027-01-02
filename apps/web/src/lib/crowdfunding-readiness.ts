import {
  containsGluedPhoneOrAccount,
  containsGluedTwoGroupAccount,
  stripGluedTwoGroupAccounts,
} from "./canvas-glued-pii"
import {
  calculateLaunchReadiness,
  LAUNCH_READINESS_EXPAND_THRESHOLD_PERCENT,
  RECOMMENDED_DURATION_MAX_DAYS,
  RECOMMENDED_DURATION_MIN_DAYS,
  type CrowdfundingCalculationResult,
  type CrowdfundingCalculatorInput,
  type CrowdfundingProjectPresetId,
  type LaunchReadinessResult,
} from "./crowdfunding-calculator"
import { csvFilenameSlug } from "./csv"
import { formatVnd } from "./format"
import { CANONICAL_GIVE_SHARE_ORIGIN, containsGvCode, replaceGvCodes } from "./give-share-origin"
import {
  detectTextPiiKinds,
  formatPiiKindLabels,
  INVISIBLE_CHARS_RE,
  replaceBracketedVnMobiles,
  type PiiKind,
} from "./pii-guard"
import { maskStatementDescription } from "./statement-checker/privacy-masker"

/**
 * Pure deterministic 8-point Creator Launch Readiness Checklist & Pre-Launch
 * Teaser Share Card model/caption builder for `/du-toan-goi-von` (Give v142B,
 * DOS/Give#1849).
 *
 * Strict invariants:
 * - 100% browser-local & SSR-safe: zero `server-only`, Node, Supabase, React,
 *   or AI SDK imports; zero network calls; zero cookies; 0 đồng AI spend.
 * - Lookbehind-free regexes only (Safari < 16.4 safe).
 * - Zero U+2014 em-dashes in rendered labels, copy, or fallbacks.
 * - Strict Decree 13/2023/NĐ-CP zero-PII & zero-`GV...` fail-closed boundary
 *   across user-entered project titles, taglines, copied captions, card models,
 *   and downloaded `.png` filenames.
 */

export const READINESS_CHECKLIST_TOTAL = 8 as const
export const DEFAULT_PLANNED_DURATION_DAYS = 35
export const PLANNED_DURATION_OPTIONS: readonly number[] = [21, 30, 35, 40, 60] as const

export const MAX_TEASER_TITLE_LENGTH = 72
export const MAX_TEASER_TAGLINE_LENGTH = 110
const MAX_RAW_TEASER_INPUT_CHARS = 1_000

export type ReadinessChecklistItemId =
  | "waitlist_coverage"
  | "campaign_duration"
  | "cost_buffers"
  | "reward_tiers"
  | "production_milestones"
  | "public_ledger_plan"
  | "visual_prototype"
  | "bank_and_decree13"

export type ReadinessSelfCheckKey =
  "reward_tiers" | "production_milestones" | "public_ledger_plan" | "visual_prototype" | "bank_and_decree13"

export type ReadinessSelfChecks = Record<ReadinessSelfCheckKey, boolean>

export const DEFAULT_READINESS_SELF_CHECKS: ReadinessSelfChecks = {
  reward_tiers: false,
  production_milestones: false,
  public_ledger_plan: false,
  visual_prototype: false,
  bank_and_decree13: false,
}

export type ReadinessVerdictId = "ready" | "almost_ready" | "build_waitlist"
export type ReadinessVerdictTone = "brand" | "warning" | "danger"

export interface ReadinessChecklistItem {
  readonly id: ReadinessChecklistItemId
  readonly index: 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8
  readonly source: "auto" | "self_check"
  readonly passed: boolean
  readonly label: string
  readonly detail: string
  readonly infoTip: string
}

export interface ReadinessNextStepLink {
  readonly id: "create_creative" | "creator_hub" | "crowdfunding_guide"
  readonly href: "/tao-chien-dich?kind=creative" | "/nha-sang-tao" | "/huong-dan/goi-von-cong-dong"
  readonly label: string
  readonly description: string
}

export const READINESS_NEXT_STEP_LINKS: readonly ReadinessNextStepLink[] = [
  {
    id: "create_creative",
    href: "/tao-chien-dich?kind=creative",
    label: "Tạo bản nháp dự án sáng tạo",
    description: "Thiết lập trang gọi vốn 0% phí nền tảng, nhận đóng góp trực tiếp qua VietQR.",
  },
  {
    id: "creator_hub",
    href: "/nha-sang-tao",
    label: "Xem trang dành cho Nhà sáng tạo",
    description: "Khám phá mô hình gọi vốn cộng đồng minh bạch cho game, sách và sản phẩm sáng tạo.",
  },
  {
    id: "crowdfunding_guide",
    href: "/huong-dan/goi-von-cong-dong",
    label: "Đọc cẩm nang gọi vốn 30 ngày",
    description: "Lộ trình gom danh sách chờ, chia bậc quà Early Bird và cập nhật tiến độ sản xuất.",
  },
] as const

export interface CrowdfundingReadinessChecklistInput {
  readonly calcInput: Pick<CrowdfundingCalculatorInput, "packagingCostVnd" | "contingencyPercent">
  readonly calcResult: Pick<CrowdfundingCalculationResult, "blendedShippingPerUnitVnd" | "minimumGoalVnd">
  readonly readinessResult: Pick<
    LaunchReadinessResult,
    "isZeroGoal" | "isZeroAvgPledge" | "coveragePercent" | "normalizedInput"
  >
  readonly plannedDurationDays: number
  readonly selfChecks: ReadinessSelfChecks
}

export interface CrowdfundingReadinessChecklistResult {
  readonly score: number
  readonly total: typeof READINESS_CHECKLIST_TOTAL
  readonly scorePercent: number
  readonly verdictId: ReadinessVerdictId
  readonly verdictLabel: "Sẵn sàng mở quỹ" | "Cần bổ sung vài điểm" | "Nên gom danh sách chờ thêm"
  readonly verdictTone: ReadinessVerdictTone
  readonly verdictSummary: string
  readonly plannedDurationDays: number
  readonly items: readonly ReadinessChecklistItem[]
  readonly nextSteps: readonly ReadinessNextStepLink[]
}

export type CrowdfundingVerticalId = "indie_game" | "books_comics" | "creative_product"

export interface CrowdfundingVerticalOption {
  readonly id: CrowdfundingVerticalId
  readonly label: string
  readonly defaultTitle: string
  readonly defaultTagline: string
  readonly hashtags: string
}

export const CROWDFUNDING_VERTICALS: readonly CrowdfundingVerticalOption[] = [
  {
    id: "indie_game",
    label: "Indie Game / Board Game",
    defaultTitle: "Dự án Indie Game / Board Game sắp ra mắt",
    defaultTagline: "Bản in đầu tiên kèm quyền lợi Early Bird cho cộng đồng đặt trước.",
    hashtags: "#GiveVN #GoiVonCongDong #IndieGame #BoardGameViet",
  },
  {
    id: "books_comics",
    label: "Sách & Truyện tranh",
    defaultTitle: "Dự án Sách & Truyện tranh sắp ra mắt",
    defaultTagline: "Ấn bản độc lập có quà tặng sớm và lộ trình in ấn minh bạch.",
    hashtags: "#GiveVN #GoiVonCongDong #SachDocLap #TruyenTranhViet",
  },
  {
    id: "creative_product",
    label: "Sản phẩm sáng tạo",
    defaultTitle: "Sản phẩm sáng tạo sắp ra mắt",
    defaultTagline: "Sản xuất đợt đầu theo tiêu chuẩn rõ ràng, công khai tiến độ giao hàng.",
    hashtags: "#GiveVN #GoiVonCongDong #SanPhamSangTao",
  },
] as const

export type PreLaunchWindowId = "two_weeks" | "thirty_days" | "next_quarter" | "tba"

export interface PreLaunchWindowOption {
  readonly id: PreLaunchWindowId
  readonly label: string
  readonly shortLabel: string
}

export const PRELAUNCH_WINDOWS: readonly PreLaunchWindowOption[] = [
  { id: "two_weeks", label: "Dự kiến mở quỹ trong 2 tuần tới", shortLabel: "Trong 2 tuần tới" },
  { id: "thirty_days", label: "Dự kiến mở quỹ trong 30 ngày tới", shortLabel: "Trong 30 ngày tới" },
  { id: "next_quarter", label: "Dự kiến mở quỹ quý tới", shortLabel: "Quý tới" },
  { id: "tba", label: "Sắp công bố ngày mở quỹ", shortLabel: "Sắp công bố" },
] as const

export const DEFAULT_PRELAUNCH_WINDOW_ID: PreLaunchWindowId = "thirty_days"

export function defaultVerticalForPreset(presetId: CrowdfundingProjectPresetId | null): CrowdfundingVerticalId {
  if (presetId === "board-game") return "indie_game"
  if (presetId === "art-book") return "books_comics"
  return "creative_product"
}

export function getCrowdfundingVertical(id: CrowdfundingVerticalId): CrowdfundingVerticalOption {
  return CROWDFUNDING_VERTICALS.find((item) => item.id === id) ?? CROWDFUNDING_VERTICALS[0]
}

export function getPreLaunchWindow(id: PreLaunchWindowId): PreLaunchWindowOption {
  return PRELAUNCH_WINDOWS.find((item) => item.id === id) ?? PRELAUNCH_WINDOWS[1]
}

function normalizeDurationDays(raw: number): number {
  if (!Number.isFinite(raw)) return DEFAULT_PLANNED_DURATION_DAYS
  const rounded = Math.trunc(raw)
  if (rounded < 1) return 1
  if (rounded > 120) return 120
  return rounded
}

function cleanFormattedVnd(amountVnd: number): string {
  const safe = Number.isFinite(amountVnd) && amountVnd > 0 ? Math.trunc(amountVnd) : 0
  return formatVnd(safe).replace(/\u00a0/g, " ")
}

/**
 * Evaluates the 8-point Creator Launch Readiness Checklist synced live with
 * calculator, launch-readiness simulator, planned duration, and 5 creator
 * self-checks.
 */
export function evaluateCrowdfundingReadinessChecklist(
  input: CrowdfundingReadinessChecklistInput
): CrowdfundingReadinessChecklistResult {
  const plannedDurationDays = normalizeDurationDays(input.plannedDurationDays)
  const calcGoalVnd = Number.isFinite(input.calcResult.minimumGoalVnd)
    ? Math.max(0, Math.trunc(input.calcResult.minimumGoalVnd))
    : 0
  const effectiveReadiness =
    input.readinessResult.normalizedInput.goalVnd === calcGoalVnd
      ? input.readinessResult
      : calculateLaunchReadiness({
          ...input.readinessResult.normalizedInput,
          goalVnd: calcGoalVnd,
        })
  const coveragePercent = Number.isFinite(effectiveReadiness.coveragePercent)
    ? Math.max(0, Math.trunc(effectiveReadiness.coveragePercent))
    : 0

  const waitlistPassed =
    !effectiveReadiness.isZeroGoal &&
    !effectiveReadiness.isZeroAvgPledge &&
    coveragePercent >= LAUNCH_READINESS_EXPAND_THRESHOLD_PERCENT

  const durationPassed =
    plannedDurationDays >= RECOMMENDED_DURATION_MIN_DAYS && plannedDurationDays <= RECOMMENDED_DURATION_MAX_DAYS

  const hasShipping = input.calcResult.blendedShippingPerUnitVnd > 0
  const hasPackaging = Number.isFinite(input.calcInput.packagingCostVnd) && input.calcInput.packagingCostVnd > 0
  const hasContingency = Number.isFinite(input.calcInput.contingencyPercent) && input.calcInput.contingencyPercent > 0
  const costBuffersPassed = hasShipping && hasPackaging && hasContingency

  const missingCostParts: string[] = []
  if (!hasShipping) missingCostParts.push("phí ship nội địa")
  if (!hasPackaging) missingCostParts.push("chi phí đóng gói")
  if (!hasContingency) missingCostParts.push("dự phòng phát sinh (%)")

  const waitlistDetail =
    effectiveReadiness.isZeroGoal || effectiveReadiness.isZeroAvgPledge
      ? "Chưa có đủ dữ liệu mục tiêu và mức ủng hộ bình quân trong mục Mô phỏng độ sẵn sàng."
      : waitlistPassed
        ? `Mô hình giả định đang đạt ${coveragePercent}% mục tiêu bảng tính (từ ${LAUNCH_READINESS_EXPAND_THRESHOLD_PERCENT}% trở lên; chỉ là giả định lập kế hoạch, không phải dự báo thành công).`
        : `Mô hình giả định hiện đạt ${coveragePercent}% mục tiêu bảng tính (cần từ ${LAUNCH_READINESS_EXPAND_THRESHOLD_PERCENT}% trở lên theo giả định lập kế hoạch, không phải dự báo thành công).`

  const durationDetail = durationPassed
    ? `Thời lượng dự kiến ${plannedDurationDays} ngày nằm trong khung tập trung ${RECOMMENDED_DURATION_MIN_DAYS}-${RECOMMENDED_DURATION_MAX_DAYS} ngày.`
    : `Thời lượng dự kiến ${plannedDurationDays} ngày đang nằm ngoài khung khuyến nghị ${RECOMMENDED_DURATION_MIN_DAYS}-${RECOMMENDED_DURATION_MAX_DAYS} ngày.`

  const costBuffersDetail = costBuffersPassed
    ? "Đã tính đủ phí vận chuyển nội địa, đóng gói mỗi suất và tỷ lệ dự phòng phát sinh > 0."
    : `Đang thiếu trong bảng tính: ${missingCostParts.join(", ")}.`

  const items: readonly ReadinessChecklistItem[] = [
    {
      id: "waitlist_coverage",
      index: 1,
      source: "auto",
      passed: waitlistPassed,
      label: "Độ phủ danh sách chờ đạt từ 30% mục tiêu (mô hình giả định)",
      detail: waitlistDetail,
      infoTip:
        "Tự đồng bộ từ mục Mô phỏng độ sẵn sàng ra mắt. Đây là mốc giả định lập kế hoạch nội bộ để tạo đà 48 giờ đầu, không phải dự báo xác suất thành công.",
    },
    {
      id: "campaign_duration",
      index: 2,
      source: "auto",
      passed: durationPassed,
      label: "Thời lượng gọi vốn nằm trong khung 30-40 ngày",
      detail: durationDetail,
      infoTip:
        "Khung 30-40 ngày thường giúp creator duy trì nhịp truyền thông đều đặn, tránh tình trạng chiến dịch 60 ngày bị hụt hơi ở giữa kỳ.",
    },
    {
      id: "cost_buffers",
      index: 3,
      source: "auto",
      passed: costBuffersPassed,
      label: "Giá vốn đã bao gồm ship nội địa, đóng gói và dự phòng phát sinh",
      detail: costBuffersDetail,
      infoTip:
        "Tự đồng bộ từ bảng tính dự toán: kiểm tra phí vận chuyển bình quân > 0 đ, đóng gói > 0 đ và dự phòng phát sinh > 0% để tránh lỗ khi giao hàng thật.",
    },
    {
      id: "reward_tiers",
      index: 4,
      source: "self_check",
      passed: Boolean(input.selfChecks.reward_tiers),
      label: "Đã thiết kế tối thiểu 3 bậc quà (Early Bird + Tiêu chuẩn + Combo/Sưu tầm)",
      detail: "Giúp người ủng hộ sớm có ưu đãi rõ rệt và tăng giá trị trung bình mỗi suất.",
      infoTip:
        "Bạn có thể tham khảo ngay 5 bậc giá gợi ý trong bảng tính phía trên để đặt mốc Early Bird, Tiêu chuẩn và Combo nhóm.",
    },
    {
      id: "production_milestones",
      index: 5,
      source: "self_check",
      passed: Boolean(input.selfChecks.production_milestones),
      label: "Đã lập mốc sản xuất và lịch giao hàng dự kiến cụ thể",
      detail: "Nêu rõ từng chặng: chốt file in/khuôn, sản xuất đại trà, đóng gói và giao từng đợt.",
      infoTip:
        "Lịch trình từng tháng giúp người ủng hộ hiểu thời gian chờ thực tế và giảm thắc mắc sau khi kết thúc gọi vốn.",
    },
    {
      id: "public_ledger_plan",
      index: 6,
      source: "self_check",
      passed: Boolean(input.selfChecks.public_ledger_plan),
      label: 'Đã chuẩn bị kế hoạch công khai sổ chi sản xuất ("chống bùng hàng")',
      detail: "Giải thích cách cập nhật hóa đơn xưởng, tiến độ thực tế và sao kê minh bạch trên trang dự án.",
      infoTip:
        "Trên Give.vn, người sáng tạo có thể công khai tiến độ và chứng từ từng đợt chi để tạo niềm tin dài hạn với cộng đồng.",
    },
    {
      id: "visual_prototype",
      index: 7,
      source: "self_check",
      passed: Boolean(input.selfChecks.visual_prototype),
      label: "Đã có bản mẫu thực tế, trailer ngắn hoặc trang đọc thử",
      detail: "Hình ảnh hoặc video bản mẫu thật giúp người xem dễ quyết định ủng hộ ngay ngày đầu.",
      infoTip:
        "Ngay cả ảnh chụp bản in thử, clip gameplay 45 giây hoặc 5 trang truyện đọc thử cũng hiệu quả hơn nhiều so với mô tả thuần chữ.",
    },
    {
      id: "bank_and_decree13",
      index: 8,
      source: "self_check",
      passed: Boolean(input.selfChecks.bank_and_decree13),
      label: "Đã chuẩn bị tài khoản nhận riêng và rà soát không lộ PII (Nghị định 13)",
      detail: "Tách riêng tài khoản nhận tiền dự án và không đưa SĐT, CCCD hay STK cá nhân vào ảnh/bài đăng.",
      infoTip:
        "Dùng tài khoản ngân hàng riêng giúp đối chiếu sao kê rõ ràng và bảo vệ dữ liệu cá nhân theo Nghị định 13/2023/NĐ-CP.",
    },
  ]

  const score = items.reduce((sum, item) => sum + (item.passed ? 1 : 0), 0)
  const scorePercent = Math.round((score / READINESS_CHECKLIST_TOTAL) * 100)

  let verdictId: ReadinessVerdictId
  let verdictLabel: CrowdfundingReadinessChecklistResult["verdictLabel"]
  let verdictTone: ReadinessVerdictTone
  let verdictSummary: string

  if (score >= 7 && waitlistPassed) {
    verdictId = "ready"
    verdictLabel = "Sẵn sàng mở quỹ"
    verdictTone = "brand"
    verdictSummary =
      "Dự án đã đáp ứng hầu hết điểm kiểm tra cốt lõi và mô hình danh sách chờ đạt tối thiểu 30%. Bạn có thể mở bản nháp và chia sẻ thẻ Sắp ra mắt."
  } else if (score >= 4) {
    verdictId = "almost_ready"
    verdictLabel = "Cần bổ sung vài điểm"
    verdictTone = "warning"
    verdictSummary = waitlistPassed
      ? "Bạn đã có nền tảng tốt. Hoàn thiện thêm các đầu mục còn trống trước ngày mở quỹ để giữ nhịp truyền thông ổn định."
      : "Bạn đã chuẩn bị nhiều hạng mục vận hành, nhưng mô hình danh sách chờ đang dưới 30% mục tiêu. Nên gom thêm người quan tâm trước khi bấm mở quỹ."
  } else {
    verdictId = "build_waitlist"
    verdictLabel = "Nên gom danh sách chờ thêm"
    verdictTone = "danger"
    verdictSummary =
      "Hãy ưu tiên dùng thẻ Sắp ra mắt để gom cộng đồng quan tâm sớm và hoàn thiện các mục chuẩn bị trước khi mở gọi vốn chính thức."
  }

  return {
    score,
    total: READINESS_CHECKLIST_TOTAL,
    scorePercent,
    verdictId,
    verdictLabel,
    verdictTone,
    verdictSummary,
    plannedDurationDays,
    items,
    nextSteps: READINESS_NEXT_STEP_LINKS,
  }
}

/* -------------------------------------------------------------------------- */
/* Decree 13 zero-PII inspection & lookbehind-free scrubbing                  */
/* -------------------------------------------------------------------------- */

const CONTROL_CHARS_RE = /[\u0000-\u001f\u007f-\u009f]+/g
const EXTRA_INVISIBLE_FILLERS_RE = /[\u115f\u1160\u17b4\u17b5\u2065\u206a-\u206f]/g
const URL_RE = /https?:\/\/[^\s<>"')\]}]+/gi
const MAILTO_RE = /\bmailto:\s*[^\s<>()[\],;:"']+@[^\s<>()[\],;:"']+\.[^\s<>()[\],;:"']{2,}/gi
const EMAIL_TOKEN_RE = /[^\s<>()[\],;:"']+@[^\s<>()[\],;:"']+\.[^\s<>()[\],;:"']{2,}/g
const EM_DASH_RE = /\u2014/g
const MASK_BRACKET_RE = /\[\s*đã\s+ẩn(?:\s+[^\]]{1,40})?\s*\]/gi
const MASKED_TOKEN_DETECT_RE =
  /(?:^|[^\p{L}0-9])(?:\d{1,4}[\s.\-\u2010-\u2015\u2212]*)?(?:•|\*){3,}[\s.\-\u2010-\u2015\u2212]*\d{2,6}(?!\d)/u
const MASKED_TAIL_RE =
  /(^|[^\p{L}0-9])(?:\d{1,4}[\s.\-\u2010-\u2015\u2212]*)?(?:•|\*){3,}[\s.\-\u2010-\u2015\u2212]*\d{2,6}(?!\d)/gu
const SPREAD_EMOJI_DIGITS_DETECT_RE =
  /\+?\d(?:[\p{Extended_Pictographic}\p{Emoji_Modifier}\ufe0f\u200d\u20e3 .\-\u2010-\u2015\u2212]*\d){8,}(?:\ufe0f*\u20e3)?/gu
const EMOJI_OR_KEYCAP_DETECT_RE = /[\p{Extended_Pictographic}\u20e3]/u
const COMMA_VN_PHONE_DETECT_RE = /(?:^|[^\d])((?:\+?84[\s.,\-]{0,2}0?|0)(?:[35789]|2\d)(?:[\s.,\-]{0,2}\d){8})(?!\d)/g
const CURRENCY_SUFFIX_AFTER_RE = /^[ \t]{0,4}(?:₫|(?:đồng|vn[dđ]|đ)(?=$|[^\p{L}0-9]))/iu
const BANK_LABEL_PART =
  "(?:vcb|vietcombank|tcb|techcombank|bidv|mb\\s*bank|mb|acb|vpbank|tpbank|vietinbank|agribank|sacombank|ocb|shb|vib|hdbank|msb|eximbank|seabank|nam\\s*a\\s*bank|lpbank|abbank|kienlongbank|ncb|pgbank|pvcombank|scb|vietabank|vietbank)"
const COMMA_LABELED_ID_OR_ACCOUNT_RE = new RegExp(
  `(?:^|[^\\p{L}0-9])(?:(?:cccd|cmnd|stk|số\\s+tài\\s+khoản|so\\s+tai\\s+khoan|tài\\s+khoản|tai\\s+khoan|số\\s*tk|so\\s*tk|tk|acc)(?:\\s+${BANK_LABEL_PART})?|${BANK_LABEL_PART})[\\s:#.\\-=]{0,4}(\\d(?:[\\s.,\\-]{0,2}\\d){7,19})(?!\\d)`,
  "giu"
)
const COMMA_UNLABELED_CCCD_RE = /(?:^|[^\d])(0(?:[\s.,\-]{0,2}\d){11})(?!\d)/g
const BENIGN_DATE_FOR_EMOJI_SCAN_RE =
  /(?:^|[^\d])(?:(?:0?[1-9]|[12]\d|3[01])[./-](?:0?[1-9]|1[0-2])[./-](?:19|20)\d{2}|(?:19|20)\d{2}[./-](?:0?[1-9]|1[0-2])[./-](?:0?[1-9]|[12]\d|3[01]))(?!\d)/g
const BENIGN_AMOUNT_FOR_EMOJI_SCAN_RE =
  /(?:^|[^\d])[1-9]\d{0,2}(?:[.,]\d{3})+[ \t]{0,4}(?:₫|(?:đồng|vn[dđ]|đ)(?=$|[^\p{L}0-9]))/giu

function isDigitSeparatedBefore(text: string, tokenStart: number): boolean {
  if (tokenStart < 2) return false
  const prev = text[tokenStart - 1]
  const prev2 = text[tokenStart - 2]
  return (prev === "." || prev === ",") && prev2 !== undefined && prev2 >= "0" && prev2 <= "9"
}

function normalizeForPiiScan(raw: string): string {
  return raw
    .slice(0, MAX_RAW_TEASER_INPUT_CHARS)
    .normalize("NFKC")
    .replace(INVISIBLE_CHARS_RE, "")
    .replace(EXTRA_INVISIBLE_FILLERS_RE, "")
}

function hasPreMaskedOrEmojiPii(normalized: string): boolean {
  if (MASKED_TOKEN_DETECT_RE.test(normalized) || MASK_BRACKET_RE.test(normalized)) {
    MASK_BRACKET_RE.lastIndex = 0
    return true
  }
  MASK_BRACKET_RE.lastIndex = 0

  COMMA_VN_PHONE_DETECT_RE.lastIndex = 0
  let commaMatch: RegExpExecArray | null
  while ((commaMatch = COMMA_VN_PHONE_DETECT_RE.exec(normalized)) !== null) {
    const token = commaMatch[1] ?? ""
    const tokenStart = commaMatch.index + commaMatch[0].length - token.length
    if (!token.includes(",")) {
      COMMA_VN_PHONE_DETECT_RE.lastIndex = tokenStart + 1
      continue
    }
    if (token.startsWith("0") && isDigitSeparatedBefore(normalized, tokenStart)) {
      COMMA_VN_PHONE_DETECT_RE.lastIndex = tokenStart + 1
      continue
    }
    if (token.startsWith("84")) {
      const after = normalized.slice(commaMatch.index + commaMatch[0].length)
      if (CURRENCY_SUFFIX_AFTER_RE.test(after)) {
        COMMA_VN_PHONE_DETECT_RE.lastIndex = tokenStart + 1
        continue
      }
    }
    return true
  }

  COMMA_LABELED_ID_OR_ACCOUNT_RE.lastIndex = 0
  let labeledMatch: RegExpExecArray | null
  while ((labeledMatch = COMMA_LABELED_ID_OR_ACCOUNT_RE.exec(normalized)) !== null) {
    if ((labeledMatch[1] ?? "").includes(",")) {
      return true
    }
  }

  COMMA_UNLABELED_CCCD_RE.lastIndex = 0
  let cccdMatch: RegExpExecArray | null
  while ((cccdMatch = COMMA_UNLABELED_CCCD_RE.exec(normalized)) !== null) {
    const token = cccdMatch[1] ?? ""
    const tokenStart = cccdMatch.index + cccdMatch[0].length - token.length
    if (!token.includes(",") || isDigitSeparatedBefore(normalized, tokenStart)) {
      COMMA_UNLABELED_CCCD_RE.lastIndex = tokenStart + 1
      continue
    }
    return true
  }

  if (EMOJI_OR_KEYCAP_DETECT_RE.test(normalized)) {
    const shielded = normalized
      .replace(BENIGN_AMOUNT_FOR_EMOJI_SCAN_RE, " | ")
      .replace(BENIGN_DATE_FOR_EMOJI_SCAN_RE, " | ")
    SPREAD_EMOJI_DIGITS_DETECT_RE.lastIndex = 0
    let emojiMatch: RegExpExecArray | null
    while ((emojiMatch = SPREAD_EMOJI_DIGITS_DETECT_RE.exec(shielded)) !== null) {
      if (EMOJI_OR_KEYCAP_DETECT_RE.test(emojiMatch[0])) {
        return true
      }
    }
  }
  return false
}

export interface TeaserPiiInspection {
  readonly hasPii: boolean
  readonly kinds: readonly PiiKind[]
  readonly hasGvCode: boolean
  readonly hasGluedPii: boolean
  readonly warningMessage: string
}

export function inspectTeaserTextPii(raw: string | null | undefined): TeaserPiiInspection {
  if (typeof raw !== "string" || !raw.trim()) {
    return {
      hasPii: false,
      kinds: [],
      hasGvCode: false,
      hasGluedPii: false,
      warningMessage: "",
    }
  }
  const normalized = normalizeForPiiScan(raw)
  const kinds = detectTextPiiKinds(normalized)
  const hasGvCode = containsGvCode(normalized)
  const hasGluedPii =
    containsGluedPhoneOrAccount(normalized) ||
    containsGluedTwoGroupAccount(normalized) ||
    hasPreMaskedOrEmojiPii(normalized)
  const hasPii = kinds.length > 0 || hasGvCode || hasGluedPii

  if (!hasPii) {
    return {
      hasPii: false,
      kinds: [],
      hasGvCode: false,
      hasGluedPii: false,
      warningMessage: "",
    }
  }

  const reasons: string[] = []
  if (kinds.length > 0) {
    reasons.push(formatPiiKindLabels(kinds))
  }
  if (hasGluedPii && kinds.length === 0) {
    reasons.push("dãy số nhạy cảm hoặc chuỗi đã che một phần")
  }
  if (hasGvCode) {
    reasons.push("mã đối chiếu GV")
  }

  return {
    hasPii: true,
    kinds,
    hasGvCode,
    hasGluedPii,
    warningMessage: `Phát hiện ${reasons.join(", ")}. Theo Nghị định 13/2023/NĐ-CP, thông tin cá nhân và mã đối chiếu sẽ không được đưa vào nội dung sao chép hay thẻ ảnh PNG.`,
  }
}

function isTeaserStringClean(candidate: string): boolean {
  if (!candidate) return true
  if (candidate.includes("\u2014")) return false
  const normalized = normalizeForPiiScan(candidate)
  if (detectTextPiiKinds(normalized).length > 0) return false
  if (containsGvCode(normalized)) return false
  if (containsGluedPhoneOrAccount(normalized)) return false
  if (containsGluedTwoGroupAccount(normalized)) return false
  if (hasPreMaskedOrEmojiPii(normalized)) return false
  return true
}

function truncateSafeCodePoints(text: string, maxLen: number): string {
  const chars = Array.from(text)
  if (chars.length <= maxLen) return text
  return chars.slice(0, maxLen).join("").trimEnd()
}

/**
 * Lookbehind-free, fail-closed Decree 13 scrubber for user-entered Pre-Launch
 * Teaser titles and taglines. Returns `""` if any PII, invisible-split digits,
 * pre-masked tokens, glued digits, or `GV` code is present.
 */
export function scrubTeaserText(raw: string | null | undefined, maxLength: number): string {
  if (typeof raw !== "string") return ""
  if (inspectTeaserTextPii(raw).hasPii) {
    return ""
  }
  let text = normalizeForPiiScan(raw)
    .replace(CONTROL_CHARS_RE, " ")
    .replace(EM_DASH_RE, " - ")
    .replace(/["“”<>]/g, " ")
    .replace(URL_RE, " ")
    .replace(MAILTO_RE, " ")
    .replace(EMAIL_TOKEN_RE, " ")

  text = replaceGvCodes(text, " ")
  text = replaceBracketedVnMobiles(text, " ")
  text = stripGluedTwoGroupAccounts(text)

  if (detectTextPiiKinds(text).length > 0 || containsGluedPhoneOrAccount(text)) {
    text = maskStatementDescription(text).masked
  }

  text = text.replace(MASK_BRACKET_RE, " ").replace(MASKED_TAIL_RE, "$1 ").replace(/\s+/g, " ").trim()

  text = truncateSafeCodePoints(text, maxLength)

  if (!text || !isTeaserStringClean(text)) {
    return ""
  }
  return text
}

/* -------------------------------------------------------------------------- */
/* Pre-Launch Teaser Card Model, Caption & Filename                           */
/* -------------------------------------------------------------------------- */

export interface PreLaunchTeaserInput {
  readonly title?: string | null
  readonly fallbackTitle?: string | null
  readonly tagline?: string | null
  readonly verticalId: CrowdfundingVerticalId
  readonly launchWindowId: PreLaunchWindowId
  readonly goalVnd: number
  readonly plannedDurationDays: number
  readonly readinessScore: number
  readonly readinessVerdictLabel: string
}

export interface PreLaunchTeaserCardModel {
  readonly eyebrow: "SẮP RA MẮT TRÊN GIVE.VN"
  readonly verticalId: CrowdfundingVerticalId
  readonly verticalLabel: string
  readonly title: string
  readonly tagline: string
  readonly goalVnd: number
  readonly goalText: string
  readonly launchWindowLabel: string
  readonly durationText: string
  readonly feeBadgeText: "0% phí nền tảng · VietQR trực tiếp"
  readonly readinessText: string
  readonly footerLine: "give.vn · Gọi vốn cộng đồng minh bạch · 0% phí nền tảng"
  readonly footerSubline: "Thẻ giới thiệu tạo 100% trên trình duyệt · Không chứa thông tin cá nhân"
  readonly usedFallbackTitle: boolean
  readonly titlePii: TeaserPiiInspection
  readonly taglinePii: TeaserPiiInspection
}

export function buildPreLaunchTeaserCardModel(input: PreLaunchTeaserInput): PreLaunchTeaserCardModel {
  const vertical = getCrowdfundingVertical(input.verticalId)
  const launchWindow = getPreLaunchWindow(input.launchWindowId)
  const durationDays = normalizeDurationDays(input.plannedDurationDays)
  const safeGoalVnd = Number.isFinite(input.goalVnd) && input.goalVnd > 0 ? Math.trunc(input.goalVnd) : 0
  const safeScore = Number.isFinite(input.readinessScore)
    ? Math.max(0, Math.min(READINESS_CHECKLIST_TOTAL, Math.trunc(input.readinessScore)))
    : 0

  const titlePii = inspectTeaserTextPii(input.title)
  const fallbackTitlePii = inspectTeaserTextPii(input.fallbackTitle)
  const taglinePii = inspectTeaserTextPii(input.tagline)

  // Fail-closed: if the user's title has PII or scrubs empty, fall back safely.
  const scrubbedTitle = titlePii.hasPii ? "" : scrubTeaserText(input.title, MAX_TEASER_TITLE_LENGTH)
  const scrubbedFallback = fallbackTitlePii.hasPii ? "" : scrubTeaserText(input.fallbackTitle, MAX_TEASER_TITLE_LENGTH)
  const title = scrubbedTitle || scrubbedFallback || vertical.defaultTitle
  const usedFallbackTitle = !scrubbedTitle

  const scrubbedTagline = taglinePii.hasPii ? "" : scrubTeaserText(input.tagline, MAX_TEASER_TAGLINE_LENGTH)
  const tagline = scrubbedTagline || vertical.defaultTagline

  const goalText = safeGoalVnd > 0 ? cleanFormattedVnd(safeGoalVnd) : "Đang hoàn thiện dự toán"
  const safeVerdict = scrubTeaserText(input.readinessVerdictLabel, 48) || "Đang chuẩn bị mở quỹ"

  return {
    eyebrow: "SẮP RA MẮT TRÊN GIVE.VN",
    verticalId: vertical.id,
    verticalLabel: vertical.label,
    title,
    tagline,
    goalVnd: safeGoalVnd,
    goalText,
    launchWindowLabel: launchWindow.label,
    durationText: `Thời lượng dự kiến: ${durationDays} ngày`,
    feeBadgeText: "0% phí nền tảng · VietQR trực tiếp",
    readinessText: `Mức sẵn sàng: ${safeScore}/${READINESS_CHECKLIST_TOTAL} (${safeVerdict})`,
    footerLine: "give.vn · Gọi vốn cộng đồng minh bạch · 0% phí nền tảng",
    footerSubline: "Thẻ giới thiệu tạo 100% trên trình duyệt · Không chứa thông tin cá nhân",
    usedFallbackTitle,
    titlePii,
    taglinePii,
  }
}

/**
 * Builds a copyable Vietnamese Pre-Launch Teaser Caption for Facebook, Threads,
 * Zalo, or Discord with `give.vn` branding, funding goal, zero PII, and zero
 * U+2014 em-dashes.
 */
export function buildPreLaunchTeaserCaption(input: PreLaunchTeaserInput): string {
  const model = buildPreLaunchTeaserCardModel(input)
  const vertical = getCrowdfundingVertical(model.verticalId)

  const lines: string[] = [
    `[SẮP RA MẮT · ${model.verticalLabel}] ${model.title}`,
    "",
    model.tagline,
    "",
    `- Mục tiêu gọi vốn dự kiến: ${model.goalText}`,
    `- Thời điểm mở quỹ: ${model.launchWindowLabel} (${model.durationText.toLowerCase()})`,
    "- Gọi vốn 0% phí nền tảng trên Give.vn: tiền ủng hộ về trực tiếp tài khoản dự án qua VietQR, sao kê công khai minh bạch.",
    "",
    `Đăng ký danh sách chờ sớm bằng cách bình luận hoặc theo dõi trang dự án sắp mở tại ${CANONICAL_GIVE_SHARE_ORIGIN}/nha-sang-tao để không bỏ lỡ suất Early Bird.`,
    "",
    vertical.hashtags,
  ]

  const caption = lines.join("\n").replace(EM_DASH_RE, " - ")

  // Final fail-closed verification (zero PII, zero GV code, zero em-dash).
  if (!isTeaserStringClean(caption)) {
    return [
      `[SẮP RA MẮT · ${vertical.label}] ${vertical.defaultTitle}`,
      "",
      vertical.defaultTagline,
      "",
      `- Mục tiêu gọi vốn dự kiến: ${model.goalText}`,
      `- Thời điểm mở quỹ: ${model.launchWindowLabel}`,
      `- Theo dõi dự án gọi vốn 0% phí nền tảng tại ${CANONICAL_GIVE_SHARE_ORIGIN}/nha-sang-tao`,
      "",
      vertical.hashtags,
    ].join("\n")
  }

  return caption
}

/**
 * Builds a Decree-13-safe ASCII `.png` filename slug for the downloaded 1:1
 * Pre-Launch Teaser Card (zero raw PII, zero `GV` codes).
 */
export function buildPreLaunchTeaserFilename(
  title: string | null | undefined,
  verticalId: CrowdfundingVerticalId
): string {
  const fallbackSlug =
    verticalId === "indie_game" ? "indie-game" : verticalId === "books_comics" ? "sach-truyen" : "san-pham-sang-tao"
  const inspection = inspectTeaserTextPii(title)
  if (inspection.hasPii) {
    return `give-sap-ra-mat-${fallbackSlug}.png`
  }
  const cleanTitle = scrubTeaserText(title, MAX_TEASER_TITLE_LENGTH)
  if (!cleanTitle) {
    return `give-sap-ra-mat-${fallbackSlug}.png`
  }
  const slug = csvFilenameSlug(cleanTitle, fallbackSlug)
  const fullName = `give-sap-ra-mat-${slug}.png`
  if (!isTeaserStringClean(slug) || !isTeaserStringClean(fullName)) {
    return `give-sap-ra-mat-${fallbackSlug}.png`
  }
  return fullName
}
