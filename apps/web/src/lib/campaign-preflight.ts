/**
 * Pure client-safe Decree 93/2021/NĐ-CP & campaign transparency pre-flight
 * scorer, exact BigInt milestone splitter, and deterministic fallback coach
 * (Give v30 Phase 1, DOS/Give#631).
 *
 * STRICT INVARIANT:
 * - Zero `server-only`, `src/server/*`, or `@/lib/supabase` imports.
 * - Safe to import from any `"use client"` component (verified by
 *   `apps/web/src/test/client-boundary.test.ts`).
 * - All VND calculations use exact `BigInt` integer math (never floats).
 */

import type { RiskLevel, ScreeningPillar, ScreeningReport, SignalSeverity } from "@/lib/ai-screening/types"

export type CampaignPreflightSurface = "create" | "editor"
export type CampaignPreflightType = "give" | "back"
export type CampaignPreflightScope = "full_owner" | "content_only"
export type PreflightCheckStatus = "pass" | "warn" | "missing"
export type CampaignPreflightTier = "ready" | "needs_polish" | "incomplete"
export type CampaignCoachProvider = "dosclaw" | "ai-gateway" | "deterministic"

export interface CampaignPreflightMilestoneInput {
  title: string
  targetAmountVnd: string | number | null
  description?: string
}

export interface CampaignPreflightInput {
  surface: CampaignPreflightSurface
  campaignId?: string
  campaignType: CampaignPreflightType
  title: string
  summary?: string
  story?: string
  beneficiaryName?: string
  beneficiaryRelation?: string
  goalAmountVnd?: string | number | null
  startsAt?: string | null
  endsAt?: string | null
  milestones?: CampaignPreflightMilestoneInput[]
  faqCount?: number
}

export interface CampaignPreflightRequest extends CampaignPreflightInput {
  phone?: string
  bankBin?: string
  accountNumber?: string
  accountName?: string
}

export interface PreflightCheckItem {
  id: string
  labelVi: string
  detailVi: string
  status: PreflightCheckStatus
  articleRef?: string
}

export interface CampaignPreflightLocalResult {
  score: number
  tier: CampaignPreflightTier
  checks: PreflightCheckItem[]
  riskHighlightsVi: string[]
  parsedGoalVnd: string | null
}

export interface SuggestedMilestone {
  title: string
  targetAmountVnd: string
  description: string
}

export interface SuggestedFaq {
  question: string
  answer: string
}

export interface CampaignCoachSuggestions {
  provider: CampaignCoachProvider
  model: string
  coachSummaryVi: string
  improvedTitle: string | null
  improvedSummary: string | null
  polishedStoryOutline: string | null
  suggestedMilestones: SuggestedMilestone[]
  suggestedFaqs: SuggestedFaq[]
  decree93DisclosureSnippetVi: string
  topFixesVi: string[]
}

export interface PreflightScreeningSignal {
  id: string
  pillar: ScreeningPillar
  severity: SignalSeverity
  titleVi: string
  detailVi: string
  source: "rules" | "give_db" | "dosafe" | "ai"
  maskedSubject?: string
}

export interface CampaignPreflightScreeningSummary {
  riskScore: number
  riskLevel: RiskLevel
  dosafeStatus: ScreeningReport["dosafe"]["status"]
  dosafeSummaryVi: string
  signals: PreflightScreeningSignal[]
}

export interface CampaignPreflightResponse {
  scope: CampaignPreflightScope
  local: CampaignPreflightLocalResult
  screening: CampaignPreflightScreeningSummary
  coach: CampaignCoachSuggestions
  disclaimerVi: string
  checkedAt: string
}

export const PREFLIGHT_MIN_GOAL_VND = 10_000n
export const PREFLIGHT_HIGH_GOAL_WITHOUT_MILESTONES_VND = 100_000_000n
export const PREFLIGHT_MIN_MILESTONE_SPLIT_VND = 30_000n
export const PREFLIGHT_GIVE_MAX_DAYS = 90
export const PREFLIGHT_BACK_MAX_DAYS = 60

export const PREFLIGHT_MIN_TITLE_CHARS = 5
export const PREFLIGHT_MAX_TITLE_CHARS = 120
export const PREFLIGHT_MAX_SUMMARY_CHARS = 200
export const PREFLIGHT_REQUIRED_STORY_CHARS = 100
export const PREFLIGHT_RECOMMENDED_STORY_CHARS = 350
export const PREFLIGHT_MAX_FAQ_COUNT = 100

export const DECREE93_DISCLOSURE_HEADING_VI = "## Cam kết minh bạch & sao kê theo Nghị định 93/2021/NĐ-CP"

export const CAMPAIGN_PREFLIGHT_DISCLAIMER_VI =
  "Kết quả tự rà soát tiền kiểm và gợi ý biên tập từ AI chỉ mang tính chất tham khảo hỗ trợ chuẩn bị hồ sơ minh bạch theo Nghị định 93/2021/NĐ-CP, KHÔNG phải tư vấn pháp lý chính thức và KHÔNG thay thế quyết định xét duyệt của đội ngũ Give. Người tổ chức chịu hoàn toàn trách nhiệm về tính trung thực của thông tin, sao kê và chứng từ giải ngân."

const MS_PER_DAY = 24 * 60 * 60 * 1000

const OFF_PLATFORM_SOLICITATION_PATTERNS: ReadonlyArray<{ label: string; regex: RegExp }> = [
  {
    label: "kêu gọi chuyển thẳng số tài khoản ngoài nền tảng",
    regex:
      /chuy[ểe]n\s*(?:th[ẳa]ng|tr[ựu]c\s*ti[ếe]p)\s*(?:v[àa]o\s*)?(?:stk|s[ốo]\s*t[àa]i\s*kho[ảa]n|t[àa]i\s*kho[ảa]n)/i,
  },
  {
    label: "yêu cầu nhắn tin / inbox để lấy số tài khoản",
    regex: /(?:inbox|ib|nh[ắa]n\s*tin)\s*(?:đ[ểe]\s*)?(?:nh[ậa]n|l[ấa]y)\s*(?:stk|s[ốo]\s*t[àa]i\s*kho[ảa]n)/i,
  },
  {
    label: "kêu gọi chuyển qua ví điện tử MoMo/ZaloPay cá nhân",
    regex: /\b(?:momo|zalopay|zalo\s*pay|vnpay\s*c[áa]\s*nh[âa]n)\b/i,
  },
  {
    label: "nhắc tới tài khoản cá nhân ngoài tài khoản chuyên biệt",
    regex: /(?:t[àa]i\s*kho[ảa]n|stk)\s*c[áa]\s*nh[âa]n/i,
  },
  {
    label: "chèn trực tiếp số tài khoản ngân hàng trong nội dung bài viết",
    regex:
      /\b(?:stk|s[ốo]\s*t[àa]i\s*kho[ảa]n|vietcombank|vcb|mbbank|techcombank|bidv|acb|vpbank|agribank|vietinbank|tpbank|sacombank)\s*[:#-]?\s*[0-9]{8,19}\b/i,
  },
]

const URGENCY_PRESSURE_PATTERNS: ReadonlyArray<{ label: string; regex: RegExp }> = [
  {
    label: "thúc ép chuyển tiền trong vài giờ",
    regex:
      /(?:kh[ẩa]n\s*c[ấa]p|chuy[ểe]n\s*ngay|g[ấa]p)\s*(?:trong|ch[ỉi]\s*c[òo]n)\s*(?:[1-9]|1[0-2])\s*(?:gi[ờo]|ti[ếe]ng|ph[úu]t)/i,
  },
  {
    label: "thúc giục bỏ qua bước xác minh",
    regex: /(?:kh[ôo]ng\s*k[ịi]p|b[ỏo]\s*qua)\s*(?:ch[ờo]\s*)?x[áa]c\s*minh/i,
  },
  {
    label: "tạo áp lực mất cơ hội chuyển gấp hôm nay",
    regex: /k[ẻe]o\s*kh[ôo]ng\s*k[ịi]p|chuy[ểe]n\s*g[ấa]p\s*trong\s*h[ôo]m\s*nay/i,
  },
  {
    label: "hứa hẹn hoàn tiền hoặc lợi nhuận bất thường",
    regex: /cam\s*k[ếe]t\s*ho[àa]n\s*ti[ềe]n|ho[àa]n\s*tr[ảa]\s*g[ấa]p\s*đ[ôo]i/i,
  },
]

const GIVE_LOCALITY_OR_INSTITUTION_CUE_RE =
  /(?:ubnd|ủy\s*ban\s*nhân\s*dân|mặt\s*trận\s*tổ\s*quốc|mttq|hội\s*chữ\s*thập\s*đỏ|chính\s*quyền\s*địa\s*phương|bệnh\s*viện|khoa\s+[\p{L}]+|trường\s*(?:tiểu\s*học|thcs|thpt|mầm\s*non|học)|nhà\s*trường|xã\s+[\p{L}]+|phường\s+[\p{L}]+|huyện\s+[\p{L}]+|quận\s+[\p{L}]+|tỉnh\s+[\p{L}]+|thành\s*phố\s+[\p{L}]+|thôn\s+[\p{L}]+|bản\s+[\p{L}]+)/iu

const BACK_PROTOTYPE_CUE_RE =
  /(?:nguyên\s*mẫu|prototype|mẫu\s*thử|bản\s*demo|demo|sản\s*xuất|xưởng|thiết\s*kế|phiên\s*bản\s*(?:thử|beta|mẫu)|thử\s*nghiệm)/iu

const BACK_DELIVERY_RISK_CUE_RE =
  /(?:giao\s*quà|giao\s*hàng|vận\s*chuyển|rủi\s*ro|chậm\s*tiến\s*độ|lộ\s*trình|dự\s*kiến\s*giao|bảo\s*hành|đóng\s*gói|bàn\s*giao)/iu

const GIVE_ACCOUNTABILITY_CUES: readonly RegExp[] = [
  /sao\s*kê/iu,
  /hóa\s*đơn/iu,
  /biên\s*bản(?:\s*bàn\s*giao|\s*giao\s*nhận)?/iu,
  /chứng\s*từ/iu,
  /công\s*khai(?:\s*thu\s*chi|\s*tài\s*chính)?/iu,
  /giải\s*ngân/iu,
  /tài\s*khoản\s*(?:riêng|chuyên\s*biệt)/iu,
]

const BACK_ACCOUNTABILITY_CUES: readonly RegExp[] = [
  /tiến\s*độ/iu,
  /cập\s*nhật/iu,
  /rủi\s*ro/iu,
  /giao\s*quà|giao\s*hàng/iu,
  /đóng\s*gói|vận\s*chuyển/iu,
  /minh\s*bạch|sao\s*kê/iu,
  /hoàn\s*trả|bảo\s*hành/iu,
]

const MARKDOWN_STRUCTURE_RE = /(?:^|\n)\s*(?:#{1,3}\s+\S|[-*+]\s+\S|\d+\.\s+\S)/

/** Counts Unicode code points after trimming, matching PostgreSQL char_length(btrim(...)). */
function trimmedCodePointLength(value: string | null | undefined): number {
  const trimmed = (value ?? "").trim()
  return trimmed === "" ? 0 : Array.from(trimmed).length
}

function isShoutingAllCaps(title: string): boolean {
  const letters = title.match(/\p{L}/gu)
  if (!letters || letters.length < 10) return false
  let uppercaseCount = 0
  for (const ch of letters) {
    if (ch === ch.toLocaleUpperCase("vi-VN") && ch !== ch.toLocaleLowerCase("vi-VN")) {
      uppercaseCount += 1
    }
  }
  return uppercaseCount / letters.length >= 0.75
}

function hasExcessiveExclamation(title: string): boolean {
  const marks = title.match(/!/g)
  return Boolean(marks && marks.length >= 3)
}

function parseDateTimestampMs(raw: string | null | undefined): number | null {
  if (!raw) return null
  const trimmed = raw.trim()
  if (!trimmed) return null

  // Support HTML datetime-local ("YYYY-MM-DDTHH:mm") as Vietnam time (+07:00)
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(trimmed)) {
    const ms = Date.parse(`${trimmed}:00+07:00`)
    return Number.isFinite(ms) ? ms : null
  }
  // Support HTML date-only ("YYYY-MM-DD") as end of Vietnam day (23:59:59+07:00)
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    const ms = Date.parse(`${trimmed}T23:59:59+07:00`)
    return Number.isFinite(ms) ? ms : null
  }

  const ms = Date.parse(trimmed)
  return Number.isFinite(ms) ? ms : null
}

function clampScore(value: number): number {
  return Math.max(0, Math.min(100, Math.round(value)))
}

function tierFromScore(score: number): CampaignPreflightTier {
  if (score >= 80) return "ready"
  if (score >= 50) return "needs_polish"
  return "incomplete"
}

/**
 * Parses a VND amount into an exact non-negative `BigInt` without ever using
 * floating-point arithmetic.
 *
 * Accepts:
 * - Non-negative safe JS integers (e.g. `150000000`)
 * - Plain digit strings (`"150000000"`)
 * - Dot-grouped thousand strings (`"150.000.000"`)
 * - Comma-grouped thousand strings (`"150,000,000"`)
 * - Optional trailing `VND`, `VNĐ`, `đ`, or `₫` suffix
 *
 * Rejects negatives, decimals/floats (`150.5`, `"150,5"`), mixed separators,
 * `NaN`, `Infinity`, and strings exceeding 18 digits by returning `null`.
 */
export function parsePreflightVndBigInt(value: string | number | null | undefined): bigint | null {
  if (value === null || value === undefined) return null
  if (typeof value === "number") {
    if (!Number.isSafeInteger(value) || value < 0) return null
    return BigInt(value)
  }

  const trimmed = value
    .trim()
    .replace(/[ \u00a0]*(?:vn[dđ]|₫|đ)$/i, "")
    .trim()
  if (!trimmed) return null

  const isPlain = /^[0-9]+$/.test(trimmed)
  const isDotGrouped = /^[1-9][0-9]{0,2}(?:\.[0-9]{3})+$/.test(trimmed)
  const isCommaGrouped = /^[1-9][0-9]{0,2}(?:,[0-9]{3})+$/.test(trimmed)

  if (!isPlain && !isDotGrouped && !isCommaGrouped) return null
  const digits = trimmed.replace(/[.,]/g, "")
  if (digits.length === 0 || digits.length > 18) return null
  return BigInt(digits)
}

function formatVndGrouped(amount: bigint): string {
  const digits = amount.toString()
  return digits.replace(/\B(?=(\d{3})+(?!\d))/g, ".")
}

/**
 * Pure deterministic 0–100 Transparency & Decree 93/2021 pre-flight scorer
 * tailored to `give` (charity, Decree 93) vs `back` (reward crowdfunding).
 */
export function evaluateCampaignPreflightLocal(
  input: CampaignPreflightInput,
  options: { nowMs?: number } = {}
): CampaignPreflightLocalResult {
  const nowMs = options.nowMs ?? Date.now()
  const isGive = input.campaignType === "give"
  const title = (input.title ?? "").trim()
  const summary = (input.summary ?? "").trim()
  const story = (input.story ?? "").trim()
  const beneficiaryName = (input.beneficiaryName ?? "").trim()
  const beneficiaryRelation = (input.beneficiaryRelation ?? "").trim()

  const combinedText = [title, summary, story, beneficiaryName, beneficiaryRelation].filter(Boolean).join("\n")
  const checks: PreflightCheckItem[] = []
  const riskHighlightsVi: string[] = []
  let score = 0

  // 1. Title clarity (max 15 pts)
  const titleLen = trimmedCodePointLength(title)
  const titleHasUrgency = URGENCY_PRESSURE_PATTERNS.some((p) => p.regex.test(title))
  const titleShouting = isShoutingAllCaps(title) || hasExcessiveExclamation(title)

  if (titleLen < PREFLIGHT_MIN_TITLE_CHARS || titleLen > PREFLIGHT_MAX_TITLE_CHARS) {
    checks.push({
      id: "title",
      labelVi: "Tiêu đề rõ ràng (5–120 ký tự)",
      detailVi:
        titleLen < PREFLIGHT_MIN_TITLE_CHARS
          ? `Tiêu đề hiện có ${titleLen} ký tự, cần tối thiểu ${PREFLIGHT_MIN_TITLE_CHARS} ký tự nêu rõ mục đích chiến dịch.`
          : `Tiêu đề dài ${titleLen} ký tự, vượt giới hạn tối đa ${PREFLIGHT_MAX_TITLE_CHARS} ký tự.`,
      status: "missing",
    })
  } else if (titleHasUrgency || titleShouting) {
    score += 7
    const reasons: string[] = []
    if (titleShouting) reasons.push("viết hoa toàn bộ hoặc quá nhiều dấu chấm than")
    if (titleHasUrgency) {
      reasons.push("chứa cụm từ thúc ép khẩn cấp")
      riskHighlightsVi.push("Tiêu đề có ngôn từ thúc giục khẩn cấp, dễ gây cảm giác áp lực cho người ủng hộ.")
    }
    checks.push({
      id: "title",
      labelVi: "Tiêu đề rõ ràng (5–120 ký tự)",
      detailVi: `Tiêu đề đủ độ dài nhưng ${reasons.join(" và ")}. Nên viết điềm tĩnh, nêu rõ đối tượng và mục tiêu cụ thể.`,
      status: "warn",
    })
  } else {
    score += 15
    checks.push({
      id: "title",
      labelVi: "Tiêu đề rõ ràng (5–120 ký tự)",
      detailVi: `Tiêu đề ngắn gọn, dễ đọc (${titleLen}/${PREFLIGHT_MAX_TITLE_CHARS} ký tự) và giữ giọng văn điềm tĩnh.`,
      status: "pass",
    })
  }

  // 2. Summary & Story depth (max 18 pts)
  const summaryLen = trimmedCodePointLength(summary)
  const storyLen = trimmedCodePointLength(story)
  const hasMarkdownStructure = MARKDOWN_STRUCTURE_RE.test(story)
  const hasValidSummary = summaryLen > 0 && summaryLen <= PREFLIGHT_MAX_SUMMARY_CHARS

  if (storyLen < PREFLIGHT_REQUIRED_STORY_CHARS) {
    score += hasValidSummary ? 4 : 0
    checks.push({
      id: "story_depth",
      labelVi: "Tóm tắt & câu chuyện chi tiết",
      detailVi: `Phần nội dung chi tiết mới có ${storyLen} ký tự (cần tối thiểu ${PREFLIGHT_REQUIRED_STORY_CHARS} ký tự để gửi duyệt và khuyến nghị từ ${PREFLIGHT_RECOMMENDED_STORY_CHARS} ký tự trở lên có chia mục rõ ràng).`,
      status: "missing",
      ...(isGive ? { articleRef: "Khoản 1 Điều 17 NĐ 93/2021" } : {}),
    })
  } else if (summaryLen > PREFLIGHT_MAX_SUMMARY_CHARS) {
    score += 12
    checks.push({
      id: "story_depth",
      labelVi: "Tóm tắt & câu chuyện chi tiết",
      detailVi: `Phần tóm tắt hiện dài ${summaryLen} ký tự, vượt mức tối đa ${PREFLIGHT_MAX_SUMMARY_CHARS} ký tự. Hãy rút gọn để hiển thị trọn vẹn trên thẻ chiến dịch.`,
      status: "warn",
      ...(isGive ? { articleRef: "Khoản 1 Điều 17 NĐ 93/2021" } : {}),
    })
  } else if (storyLen < PREFLIGHT_RECOMMENDED_STORY_CHARS || !hasValidSummary) {
    score += 10 + (hasMarkdownStructure ? 2 : 0) + (hasValidSummary ? 2 : 0)
    const missingHints: string[] = []
    if (!hasValidSummary) missingHints.push("bổ sung phần tóm tắt ngắn gọn (<= 200 ký tự)")
    if (storyLen < PREFLIGHT_RECOMMENDED_STORY_CHARS) {
      missingHints.push(`mở rộng câu chuyện lên từ ${PREFLIGHT_RECOMMENDED_STORY_CHARS} ký tự`)
    }
    if (!hasMarkdownStructure) missingHints.push("chia các mục bằng tiêu đề hoặc gạch đầu dòng Markdown")
    checks.push({
      id: "story_depth",
      labelVi: "Tóm tắt & câu chuyện chi tiết",
      detailVi: `Đã đạt ngưỡng tối thiểu (${storyLen} ký tự), nhưng nên ${missingHints.join(", ")} để tăng độ tin cậy.`,
      status: "warn",
      ...(isGive ? { articleRef: "Khoản 1 Điều 17 NĐ 93/2021" } : {}),
    })
  } else {
    score += 16 + (hasMarkdownStructure ? 2 : 0)
    checks.push({
      id: "story_depth",
      labelVi: "Tóm tắt & câu chuyện chi tiết",
      detailVi: hasMarkdownStructure
        ? `Tóm tắt gọn (${summaryLen} ký tự) và câu chuyện sâu (${storyLen} ký tự) có cấu trúc mục/gạch đầu dòng rõ ràng.`
        : `Tóm tắt gọn (${summaryLen} ký tự) và câu chuyện đủ độ sâu (${storyLen} ký tự). Có thể thêm gạch đầu dòng Markdown để người ủng hộ dễ quét nhanh.`,
      status: "pass",
      ...(isGive ? { articleRef: "Khoản 1 Điều 17 NĐ 93/2021" } : {}),
    })
  }

  // 3. Beneficiary & Locality (give) OR Prototype & Delivery/Risks (back) (max 15 pts)
  if (isGive) {
    const hasBeneficiary = trimmedCodePointLength(beneficiaryName) >= 2
    const hasLocalityCue = GIVE_LOCALITY_OR_INSTITUTION_CUE_RE.test(combinedText)
    if (hasBeneficiary && hasLocalityCue) {
      score += 15
      checks.push({
        id: "beneficiary_or_delivery",
        labelVi: "Đối tượng thụ hưởng & địa bàn phối hợp",
        detailVi: beneficiaryRelation
          ? "Đã nêu rõ người/đơn vị thụ hưởng, mối quan hệ và thông tin địa bàn hoặc đơn vị phối hợp (bệnh viện, nhà trường, UBND)."
          : "Đã nêu rõ đối tượng thụ hưởng và địa bàn/đơn vị phối hợp. Nên bổ sung thêm mối quan hệ giữa người vận động và người thụ hưởng nếu phù hợp.",
        status: "pass",
        articleRef: "Điều 17 & Điều 18 NĐ 93/2021",
      })
    } else if (hasBeneficiary || hasLocalityCue) {
      score += 8
      checks.push({
        id: "beneficiary_or_delivery",
        labelVi: "Đối tượng thụ hưởng & địa bàn phối hợp",
        detailVi: !hasBeneficiary
          ? "Đã nêu địa bàn/đơn vị phối hợp nhưng chưa điền cụ thể tên người hoặc nhóm thụ hưởng."
          : "Đã nêu tên đối tượng thụ hưởng nhưng nội dung chưa nêu rõ địa bàn (xã/phường/tỉnh) hoặc đơn vị phối hợp (bệnh viện, nhà trường, UBND/UBMTTQ).",
        status: "warn",
        articleRef: "Điều 17 & Điều 18 NĐ 93/2021",
      })
    } else {
      checks.push({
        id: "beneficiary_or_delivery",
        labelVi: "Đối tượng thụ hưởng & địa bàn phối hợp",
        detailVi:
          "Chưa nêu rõ đối tượng thụ hưởng cụ thể và địa bàn/đơn vị phối hợp (bệnh viện, nhà trường hoặc UBND/UBMTTQ địa phương).",
        status: "missing",
        articleRef: "Điều 17 & Điều 18 NĐ 93/2021",
      })
    }
  } else {
    const hasPrototypeCue = BACK_PROTOTYPE_CUE_RE.test(combinedText)
    const hasDeliveryCue = BACK_DELIVERY_RISK_CUE_RE.test(combinedText)
    if (hasPrototypeCue && hasDeliveryCue) {
      score += 15
      checks.push({
        id: "beneficiary_or_delivery",
        labelVi: "Nguyên mẫu sản phẩm, rủi ro & lộ trình giao quà",
        detailVi: "Bài viết đã đề cập tiến độ nguyên mẫu/sản xuất cùng lộ trình giao quà và phương án xử lý rủi ro.",
        status: "pass",
      })
    } else if (hasPrototypeCue || hasDeliveryCue) {
      score += 8
      checks.push({
        id: "beneficiary_or_delivery",
        labelVi: "Nguyên mẫu sản phẩm, rủi ro & lộ trình giao quà",
        detailVi: !hasPrototypeCue
          ? "Đã nêu lộ trình giao quà/rủi ro nhưng cần bổ sung trạng thái nguyên mẫu (prototype) hoặc năng lực sản xuất hiện tại."
          : "Đã mô tả sản phẩm/nguyên mẫu nhưng cần bổ sung mốc thời gian dự kiến giao quà và các rủi ro có thể phát sinh.",
        status: "warn",
      })
    } else {
      checks.push({
        id: "beneficiary_or_delivery",
        labelVi: "Nguyên mẫu sản phẩm, rủi ro & lộ trình giao quà",
        detailVi:
          "Chiến dịch gọi vốn sáng tạo nên trình bày rõ trạng thái nguyên mẫu hiện có, lịch giao quà dự kiến và rủi ro sản xuất.",
        status: "missing",
      })
    }
  }

  // 4. Timeline & Decree 93 / Platform cap (max 12 pts)
  const maxDays = isGive ? PREFLIGHT_GIVE_MAX_DAYS : PREFLIGHT_BACK_MAX_DAYS
  const timelineLabelVi = isGive
    ? "Thời hạn tiếp nhận (tối đa 90 ngày với thiên tai, dịch bệnh, sự cố)"
    : "Thời hạn gọi vốn (tối đa 60 ngày)"
  const timelineCommitmentRef = "Khoản 2 Điều 8 & Khoản 1, 2 Điều 17 NĐ 93/2021"
  const timelineCapRef = "Khoản 2 Điều 8 NĐ 93/2021"
  const hasEndsAtInput = Boolean(input.endsAt && input.endsAt.trim() !== "")
  const startsAtMs = parseDateTimestampMs(input.startsAt)
  const endsAtMs = parseDateTimestampMs(input.endsAt)
  const hasInvalidStartsAt = Boolean(input.startsAt && input.startsAt.trim() !== "" && startsAtMs === null)

  if (!hasEndsAtInput) {
    checks.push({
      id: "timeline",
      labelVi: timelineLabelVi,
      detailVi: isGive
        ? "Chưa ấn định ngày kết thúc tiếp nhận quyên góp. Cần công bố rõ thời hạn tiếp nhận và dừng nhận khi hết hạn cam kết (Khoản 1 & 2 Điều 17, Khoản 5 Điều 6, Khoản 7 Điều 9 NĐ 93/2021; với đợt vận động thiên tai, dịch bệnh, sự cố thì tối đa 90 ngày đối với tổ chức theo Khoản 2 Điều 8, trừ khi theo cam kết với bên đóng góp, và theo Mẫu thông báo phụ lục đối với cá nhân)."
        : "Chưa ấn định ngày kết thúc gọi vốn (chiến dịch gọi vốn trên Give có thời hạn tối đa 60 ngày).",
      status: "missing",
      ...(isGive ? { articleRef: timelineCommitmentRef } : {}),
    })
  } else if (endsAtMs === null || hasInvalidStartsAt) {
    riskHighlightsVi.push("Mốc thời gian bắt đầu hoặc kết thúc không đúng định dạng ngày hợp lệ.")
    checks.push({
      id: "timeline",
      labelVi: timelineLabelVi,
      detailVi: "Định dạng ngày bắt đầu hoặc ngày kết thúc chưa hợp lệ; vui lòng chọn lại mốc ngày rõ ràng.",
      status: "missing",
      ...(isGive ? { articleRef: timelineCommitmentRef } : {}),
    })
  } else if (endsAtMs <= nowMs) {
    riskHighlightsVi.push("Ngày kết thúc chiến dịch đang nằm trong quá khứ.")
    checks.push({
      id: "timeline",
      labelVi: timelineLabelVi,
      detailVi: "Ngày kết thúc đã qua thời điểm hiện tại. Hãy chọn ngày kết thúc trong tương lai.",
      status: "missing",
      ...(isGive ? { articleRef: timelineCommitmentRef } : {}),
    })
  } else if (startsAtMs !== null && endsAtMs <= startsAtMs) {
    riskHighlightsVi.push("Ngày kết thúc đang sớm hơn hoặc trùng với ngày bắt đầu.")
    checks.push({
      id: "timeline",
      labelVi: timelineLabelVi,
      detailVi: "Ngày kết thúc phải nằm sau ngày bắt đầu chiến dịch.",
      status: "missing",
      ...(isGive ? { articleRef: timelineCommitmentRef } : {}),
    })
  } else {
    const baseStartMs = startsAtMs ?? nowMs
    const durationDays = Math.ceil((endsAtMs - baseStartMs) / MS_PER_DAY)
    if (durationDays > maxDays) {
      score += 4
      riskHighlightsVi.push(
        isGive
          ? `Thời gian tiếp nhận dự kiến (${durationDays} ngày) vượt mốc 90 ngày: Khoản 2 Điều 8 NĐ 93/2021 giới hạn tối đa 90 ngày đối với tổ chức vận động khắc phục thiên tai, dịch bệnh, sự cố (trừ khi thực hiện theo cam kết với bên đóng góp; cá nhân theo Mẫu thông báo phụ lục). Chiến dịch hỗ trợ bệnh nhân mắc bệnh hiểm nghèo (Điều 22–24) hoặc mục đích thiện nguyện khác ngoài Nghị định 93 không bị áp trần 90 ngày này.`
          : `Thời gian gọi vốn dự kiến (${durationDays} ngày) vượt giới hạn 60 ngày của chiến dịch gọi vốn trên Give.`
      )
      checks.push({
        id: "timeline",
        labelVi: timelineLabelVi,
        detailVi: isGive
          ? `Thời gian tiếp nhận hiện là ${durationDays} ngày (> 90 ngày). Lưu ý: Khoản 2 Điều 8 NĐ 93/2021 quy định trần 90 ngày đối với tổ chức vận động khắc phục thiên tai, dịch bệnh, sự cố (trừ trường hợp theo cam kết với tổ chức, cá nhân đóng góp; cá nhân tham chiếu Mẫu thông báo phụ lục). Hỗ trợ bệnh nhân mắc bệnh hiểm nghèo (Điều 22–24) hoặc mục đích thiện nguyện khác ngoài Nghị định 93 không có trần 90 ngày theo luật định, nhưng vẫn nên ấn định mốc kết thúc hợp lý.`
          : `Thời gian gọi vốn hiện là ${durationDays} ngày, vượt trần 60 ngày của Give. Hãy điều chỉnh ngày kết thúc về trong phạm vi ≤ 60 ngày.`,
        status: "warn",
        ...(isGive ? { articleRef: timelineCapRef } : {}),
      })
    } else {
      score += 12
      checks.push({
        id: "timeline",
        labelVi: timelineLabelVi,
        detailVi: isGive
          ? `Thời hạn tiếp nhận rõ ràng (${durationDays} ngày; phù hợp mốc tối đa 90 ngày tại Khoản 2 Điều 8 NĐ 93/2021 nếu vận động khắc phục thiên tai, dịch bệnh, sự cố).`
          : `Thời hạn chiến dịch rõ ràng (${durationDays} ngày, nằm trong giới hạn tối đa ${maxDays} ngày).`,
        status: "pass",
        ...(isGive ? { articleRef: timelineCommitmentRef } : {}),
      })
    }
  }

  // 5. Target VND & Milestones realism (max 15 pts)
  const parsedGoal = parsePreflightVndBigInt(input.goalAmountVnd)
  const milestones = input.milestones ?? []
  const validMilestoneAmounts = milestones
    .map((m) => parsePreflightVndBigInt(m.targetAmountVnd))
    .filter((amt): amt is bigint => amt !== null && amt > 0n)

  if (parsedGoal === null || parsedGoal < PREFLIGHT_MIN_GOAL_VND) {
    checks.push({
      id: "goal_and_milestones",
      labelVi: "Mục tiêu VND & phân bổ mốc giải ngân",
      detailVi: "Chưa có mục tiêu gây quỹ hợp lệ (cần số nguyên dương tối thiểu 10.000 ₫).",
      status: "missing",
    })
  } else if (validMilestoneAmounts.length > 0) {
    let milestoneSum = 0n
    for (const amt of validMilestoneAmounts) {
      milestoneSum += amt
    }
    const diff = parsedGoal >= milestoneSum ? parsedGoal - milestoneSum : milestoneSum - parsedGoal
    // Exact BigInt >25% divergence check: diff * 100n > parsedGoal * 25n
    if (diff * 100n > parsedGoal * 25n) {
      score += 7
      riskHighlightsVi.push(
        `Tổng các mốc giải ngân (${formatVndGrouped(milestoneSum)} ₫) chênh lệch quá 25% so với mục tiêu (${formatVndGrouped(parsedGoal)} ₫).`
      )
      checks.push({
        id: "goal_and_milestones",
        labelVi: "Mục tiêu VND & phân bổ mốc giải ngân",
        detailVi: `Tổng ${validMilestoneAmounts.length} mốc (${formatVndGrouped(milestoneSum)} ₫) đang lệch trên 25% so với mục tiêu ${formatVndGrouped(parsedGoal)} ₫. Hãy cân chỉnh để các mốc cộng khớp mục tiêu.`,
        status: "warn",
      })
    } else {
      score += 15
      checks.push({
        id: "goal_and_milestones",
        labelVi: "Mục tiêu VND & phân bổ mốc giải ngân",
        detailVi: `Mục tiêu ${formatVndGrouped(parsedGoal)} ₫ khớp hợp lý với ${validMilestoneAmounts.length} mốc giải ngân (tổng ${formatVndGrouped(milestoneSum)} ₫).`,
        status: "pass",
      })
    }
  } else if (parsedGoal >= PREFLIGHT_HIGH_GOAL_WITHOUT_MILESTONES_VND) {
    score += 8
    riskHighlightsVi.push(
      `Mục tiêu gây quỹ từ 100 triệu ₫ trở lên (${formatVndGrouped(parsedGoal)} ₫) nhưng chưa chia mốc giải ngân cụ thể.`
    )
    checks.push({
      id: "goal_and_milestones",
      labelVi: "Mục tiêu VND & phân bổ mốc giải ngân",
      detailVi: `Mục tiêu ${formatVndGrouped(parsedGoal)} ₫ ở mức cao (≥ 100 triệu ₫) nên chia thành 2–3 mốc giải ngân cụ thể để người ủng hộ dễ theo dõi tiến độ chi tiêu.`,
      status: "warn",
    })
  } else {
    score += 15
    checks.push({
      id: "goal_and_milestones",
      labelVi: "Mục tiêu VND & phân bổ mốc giải ngân",
      detailVi: `Mục tiêu ${formatVndGrouped(parsedGoal)} ₫ hợp lệ. Bạn có thể chia thêm các mốc giải ngân nếu muốn tăng mức minh bạch.`,
      status: "pass",
    })
  }

  // 6. Off-platform solicitation & pressure risk check (max 13 pts)
  const matchedOffPlatform: string[] = []
  for (const pattern of OFF_PLATFORM_SOLICITATION_PATTERNS) {
    if (pattern.regex.test(combinedText)) {
      matchedOffPlatform.push(pattern.label)
    }
  }
  const matchedUrgency: string[] = []
  for (const pattern of URGENCY_PRESSURE_PATTERNS) {
    if (pattern.regex.test(combinedText)) {
      matchedUrgency.push(pattern.label)
    }
  }

  if (matchedOffPlatform.length > 0) {
    riskHighlightsVi.push(
      `Phát hiện dấu hiệu kêu gọi chuyển tiền ngoài nền tảng (${matchedOffPlatform.join(", ")}). Cần gỡ bỏ để toàn bộ đóng góp đi qua 1 tài khoản chuyên biệt có mã đối soát.`
    )
    checks.push({
      id: "offplatform_risk",
      labelVi: "Không kêu gọi chuyển tiền ngoài nền tảng",
      detailVi: `Nội dung đang chứa: ${matchedOffPlatform.join(", ")}. Hãy xóa số tài khoản cá nhân / ví điện tử khỏi bài viết để giữ dòng tiền tập trung qua tài khoản chuyên biệt đã xác minh.`,
      status: "missing",
      ...(isGive ? { articleRef: "Khoản 2 Điều 17 NĐ 93/2021" } : {}),
    })
  } else if (matchedUrgency.length > 0) {
    score += 6
    riskHighlightsVi.push(
      `Nội dung có ngôn từ gây áp lực thời gian (${matchedUrgency.join(", ")}), có thể khiến người ủng hộ nghi ngại.`
    )
    checks.push({
      id: "offplatform_risk",
      labelVi: "Không kêu gọi chuyển tiền ngoài nền tảng",
      detailVi: `Chưa thấy kêu gọi chuyển tiền ngoài nền tảng, nhưng có cụm từ thúc giục mạnh (${matchedUrgency.join(", ")}). Nên viết lại nhẹ nhàng, trung thực.`,
      status: "warn",
      ...(isGive ? { articleRef: "Khoản 2 Điều 17 NĐ 93/2021" } : {}),
    })
  } else {
    score += 13
    checks.push({
      id: "offplatform_risk",
      labelVi: "Không kêu gọi chuyển tiền ngoài nền tảng",
      detailVi: "Không phát hiện số tài khoản cá nhân, ví điện tử ngoài nền tảng hay ngôn từ ép buộc chuyển tiền gấp.",
      status: "pass",
      ...(isGive ? { articleRef: "Khoản 2 Điều 17 NĐ 93/2021" } : {}),
    })
  }

  // 7. Accountability & disbursement evidence cue (max 12 pts)
  const accountabilityCues = isGive ? GIVE_ACCOUNTABILITY_CUES : BACK_ACCOUNTABILITY_CUES
  const matchedAccountabilityCount = accountabilityCues.filter((regex) => regex.test(combinedText)).length

  if (matchedAccountabilityCount >= 2) {
    score += 12
    checks.push({
      id: "accountability",
      labelVi: isGive ? "Cam kết sao kê & chứng từ giải ngân" : "Cam kết tiến độ, rủi ro & giao quà",
      detailVi: isGive
        ? "Nội dung đã nêu rõ cam kết sao kê ngân hàng, hóa đơn hoặc biên bản bàn giao khi giải ngân."
        : "Nội dung đã nêu rõ kế hoạch cập nhật tiến độ, quản trị rủi ro và giao phần thưởng cho người ủng hộ.",
      status: "pass",
      ...(isGive ? { articleRef: "Điều 19 NĐ 93/2021" } : {}),
    })
  } else if (matchedAccountabilityCount === 1) {
    score += 7
    checks.push({
      id: "accountability",
      labelVi: isGive ? "Cam kết sao kê & chứng từ giải ngân" : "Cam kết tiến độ, rủi ro & giao quà",
      detailVi: isGive
        ? "Đã nhắc sơ qua việc công khai tài chính; nên ghi cụ thể lịch đăng sao kê ngân hàng, hóa đơn và biên bản bàn giao sau từng đợt giải ngân."
        : "Đã nhắc sơ qua kế hoạch triển khai; nên nêu rõ tần suất cập nhật tiến độ và phương án xử lý khi chậm giao quà.",
      status: "warn",
      ...(isGive ? { articleRef: "Điều 19 NĐ 93/2021" } : {}),
    })
  } else {
    checks.push({
      id: "accountability",
      labelVi: isGive ? "Cam kết sao kê & chứng từ giải ngân" : "Cam kết tiến độ, rủi ro & giao quà",
      detailVi: isGive
        ? "Chưa thấy cam kết công khai sao kê tài khoản riêng, hóa đơn mua sắm và biên bản bàn giao (Điều 19 NĐ 93/2021)."
        : "Chưa thấy cam kết cập nhật tiến độ định kỳ, quản lý rủi ro và thời gian giao quà minh bạch.",
      status: "missing",
      ...(isGive ? { articleRef: "Điều 19 NĐ 93/2021" } : {}),
    })
  }

  // 8. FAQ coverage check on editor surface when faqCount is supplied
  if (input.surface === "editor" && typeof input.faqCount === "number" && Number.isFinite(input.faqCount)) {
    const normalizedFaqCount = Math.min(PREFLIGHT_MAX_FAQ_COUNT, Math.max(0, Math.trunc(input.faqCount)))
    if (normalizedFaqCount === 0) {
      score = Math.max(0, score - 4)
      checks.push({
        id: "faq_coverage",
        labelVi: "Câu hỏi thường gặp (FAQ) cho người ủng hộ",
        detailVi: isGive
          ? "Chiến dịch chưa có câu hỏi thường gặp (FAQ). Nên bổ sung 2–3 FAQ giải đáp về tài khoản chuyên biệt, lịch công khai sao kê – chứng từ và phương án xử lý kinh phí dư (Điều 17–19 NĐ 93/2021)."
          : "Dự án chưa có câu hỏi thường gặp (FAQ). Nên bổ sung 2–3 FAQ giải đáp về lịch giao phần thưởng, chính sách đổi trả và phương án dự phòng rủi ro sản xuất.",
        status: "warn",
        ...(isGive ? { articleRef: "Điều 17–19 NĐ 93/2021" } : {}),
      })
    } else {
      checks.push({
        id: "faq_coverage",
        labelVi: "Câu hỏi thường gặp (FAQ) cho người ủng hộ",
        detailVi: `Đã có ${normalizedFaqCount} câu hỏi thường gặp giải đáp thắc mắc minh bạch cho người ủng hộ.`,
        status: "pass",
        ...(isGive ? { articleRef: "Điều 17–19 NĐ 93/2021" } : {}),
      })
    }
  }

  // Never rate a draft as "ready" while it contains active off-platform solicitation traps.
  let finalScore = clampScore(score)
  if (matchedOffPlatform.length > 0 && finalScore >= 80) {
    finalScore = 74
  }

  return {
    score: finalScore,
    tier: tierFromScore(finalScore),
    checks,
    riskHighlightsVi,
    parsedGoalVnd: parsedGoal !== null ? parsedGoal.toString() : null,
  }
}

/**
 * Splits `targetVnd` into 3 concrete Vietnamese milestones using pure `BigInt`
 * arithmetic (40% / 35% / remainder), guaranteeing the 3 stage amounts sum
 * EXACTLY to `targetVnd` with zero floating-point drift.
 *
 * Returns `[]` if `targetVnd < 30_000n`.
 */
export function buildDeterministicMilestoneDrafts(
  targetVnd: bigint,
  campaignType: CampaignPreflightType
): SuggestedMilestone[] {
  if (targetVnd < PREFLIGHT_MIN_MILESTONE_SPLIT_VND) {
    return []
  }

  const stage1 = (targetVnd * 40n) / 100n
  const stage2 = (targetVnd * 35n) / 100n
  const stage3 = targetVnd - stage1 - stage2

  if (campaignType === "give") {
    return [
      {
        title: "Đợt 1: Chuẩn bị & giải ngân hạng mục ưu tiên",
        targetAmountVnd: stage1.toString(),
        description:
          "Triển khai phần ngân sách ưu tiên ban đầu (viện phí, nhu yếu phẩm hoặc vật tư đợt 1) kèm hóa đơn và sao kê công khai trên Give.",
      },
      {
        title: "Đợt 2: Triển khai chính & phối hợp địa phương",
        targetAmountVnd: stage2.toString(),
        description:
          "Thực hiện hạng mục hỗ trợ trọng tâm có xác nhận của bệnh viện, nhà trường hoặc UBND/UBMTTQ địa phương thụ hưởng (Điều 18 NĐ 93).",
      },
      {
        title: "Đợt 3: Hoàn tất bàn giao & tổng kết sao kê",
        targetAmountVnd: stage3.toString(),
        description:
          "Giải ngân phần còn lại, đính kèm biên bản bàn giao có chữ ký xác nhận và công khai trọn bộ sao kê thu–chi đầu vào, đầu ra (Điều 19 NĐ 93).",
      },
    ]
  }

  return [
    {
      title: "Mốc 1: Chốt thiết kế & đặt nguyên vật liệu",
      targetAmountVnd: stage1.toString(),
      description:
        "Hoàn thiện nguyên mẫu cuối cùng, đặt mua linh kiện/nguyên liệu và công khai cập nhật tiến độ sản xuất đợt đầu.",
    },
    {
      title: "Mốc 2: Sản xuất lô chính & kiểm định chất lượng",
      targetAmountVnd: stage2.toString(),
      description:
        "Tiến hành sản xuất hàng loạt, kiểm tra chất lượng từng hạng mục và thông báo sớm nếu có rủi ro tiến độ.",
    },
    {
      title: "Mốc 3: Đóng gói, giao quà & hỗ trợ sau bàn giao",
      targetAmountVnd: stage3.toString(),
      description:
        "Đóng gói, vận chuyển phần thưởng đến toàn bộ người ủng hộ đúng lịch cam kết và hỗ trợ bảo hành/đổi trả.",
    },
  ]
}

function buildDeterministicStoryOutline(campaignType: CampaignPreflightType): string {
  if (campaignType === "give") {
    return [
      "## 1. Hoàn cảnh & đối tượng thụ hưởng",
      "- Đối tượng thụ hưởng cụ thể: [điền họ tên / nhóm đối tượng thụ hưởng].",
      "- Mối quan hệ với người đứng ra vận động: [điền mối quan hệ hoặc vai trò phối hợp].",
      "- Tình trạng hiện tại và lý do cần hỗ trợ: [điền thông tin thực tế, không phóng đại].",
      "",
      "## 2. Địa bàn & đơn vị phối hợp (Điều 18 NĐ 93/2021)",
      "- Địa bàn thụ hưởng: [điền xã/phường, quận/huyện, tỉnh/thành phố].",
      "- Đơn vị phối hợp xác nhận: [điền tên bệnh viện / nhà trường / UBND xã / UBMTTQ địa phương].",
      "",
      "## 3. Kế hoạch sử dụng ngân sách & thời hạn tiếp nhận",
      "- Thời gian tiếp nhận đóng góp: từ [điền ngày bắt đầu] đến [điền ngày kết thúc — tối đa 90 ngày nếu vận động khắc phục thiên tai, dịch bệnh, sự cố].",
      "- Phân bổ chi tiêu theo từng đợt giải ngân cụ thể và thời gian dự kiến hoàn tất trao tặng.",
      "",
      "## 4. Cam kết minh bạch & sao kê (Điều 17 & Điều 19 NĐ 93/2021)",
      "- Toàn bộ tiền ủng hộ tiếp nhận qua duy nhất tài khoản ngân hàng riêng đã xác minh trên Give.",
      "- Công khai toàn bộ sao kê ngân hàng đầu vào – đầu ra, hóa đơn mua sắm và biên bản bàn giao có xác nhận sau mỗi đợt giải ngân.",
    ].join("\n")
  }

  return [
    "## 1. Sản phẩm & mục tiêu dự án",
    "- Giới thiệu ngắn gọn giá trị sản phẩm/dự án và lý do cộng đồng nên đồng hành: [điền mô tả cốt lõi].",
    "- Trạng thái nguyên mẫu (prototype) hiện tại: [điền mức độ hoàn thiện thực tế].",
    "",
    "## 2. Kế hoạch sử dụng nguồn vốn",
    "- Phân bổ ngân sách minh bạch cho nguyên vật liệu, sản xuất, đóng gói và vận chuyển.",
    "",
    "## 3. Lộ trình sản xuất & giao phần thưởng",
    "- Thời gian gọi vốn: tối đa 60 ngày, kết thúc vào [điền ngày kết thúc].",
    "- Mốc sản xuất và tháng dự kiến giao quà tới người ủng hộ: [điền lịch dự kiến].",
    "",
    "## 4. Rủi ro dự kiến & cam kết cập nhật",
    "- Các rủi ro có thể gặp (nguồn cung, vận chuyển) và phương án dự phòng: [điền phương án thực tế].",
    "- Cam kết cập nhật tiến độ định kỳ công khai trên trang chiến dịch Give.",
  ].join("\n")
}

/**
 * Builds up to 3 concise, ready-to-apply Vietnamese donor/Decree 93 FAQ drafts
 * tailored to the campaign type (`give` vs `back`) and current draft metadata,
 * without fabricating any external facts.
 */
export function buildDeterministicFaqDrafts(input: CampaignPreflightInput): SuggestedFaq[] {
  const parsedGoal = parsePreflightVndBigInt(input.goalAmountVnd)
  const goalPhrase =
    parsedGoal !== null && parsedGoal >= PREFLIGHT_MIN_GOAL_VND
      ? `mục tiêu ${formatVndGrouped(parsedGoal)} ₫`
      : "ngân sách mục tiêu của chiến dịch"
  const rawBeneficiary = (input.beneficiaryName ?? "").trim()
  const beneficiaryPhrase =
    trimmedCodePointLength(rawBeneficiary) >= 2 ? rawBeneficiary.slice(0, 120) : "đối tượng thụ hưởng đã công bố"

  if (input.campaignType === "give") {
    return [
      {
        question: "Tiền ủng hộ cho chiến dịch được tiếp nhận và đối soát qua tài khoản nào?",
        answer: `Toàn bộ khoản đóng góp (${goalPhrase}) được tiếp nhận duy nhất qua tài khoản ngân hàng chuyên biệt đã xác minh trên Give theo Điều 17 Nghị định 93/2021/NĐ-CP. Mỗi giao dịch chuyển khoản VietQR đều tự động đối soát và hiển thị công khai trên sổ sao kê thời gian thực của chiến dịch, tuyệt đối không nhận qua tài khoản cá nhân ngoài nền tảng.`,
      },
      {
        question: "Khi nào ban tổ chức công khai sao kê ngân hàng, hóa đơn và biên bản bàn giao?",
        answer: `Sau từng đợt giải ngân cho ${beneficiaryPhrase}, ban tổ chức sẽ đăng tải đầy đủ sao kê ngân hàng đầu vào – đầu ra, hóa đơn/chứng từ mua sắm hợp lệ và biên bản bàn giao có xác nhận của đơn vị phối hợp hoặc chính quyền địa phương (Điều 18 & Điều 19 Nghị định 93/2021/NĐ-CP) ngay tại mục Cập nhật và Sao kê của chiến dịch.`,
      },
      {
        question: "Thời hạn phân phối và phương án xử lý kinh phí dư được thực hiện thế nào?",
        answer:
          "Việc tiếp nhận kết thúc đúng thời hạn đã công bố (không quá 90 ngày đối với đợt vận động khắc phục thiên tai, dịch bệnh, sự cố theo Khoản 2 Điều 8 và Mẫu thông báo kèm theo Nghị định 93/2021/NĐ-CP, trừ trường hợp theo cam kết với bên đóng góp) và giải ngân theo các cột mốc ngân sách đã đăng ký. Trường hợp còn kinh phí dư sau khi hoàn tất các hạng mục chính, ban tổ chức sẽ thống nhất phương án xử lý cùng bên đóng góp hoặc đơn vị phối hợp/UBMTTQ địa phương theo đúng quy định tại Nghị định 93/2021/NĐ-CP và công bố báo cáo quyết toán công khai.",
      },
    ]
  }

  return [
    {
      question: "Khi nào người ủng hộ nhận được phần thưởng và theo dõi tiến độ ở đâu?",
      answer: `Lộ trình sản xuất và thời gian giao quà dự kiến được chia theo từng cột mốc giải ngân (${goalPhrase}) trên trang dự án. Nhóm dự án sẽ đăng cập nhật tiến độ định kỳ kèm hình ảnh thực tế tại mục Cập nhật và gửi thông báo ngay khi bắt đầu đóng gói – vận chuyển.`,
    },
    {
      question: "Nguồn vốn huy động được phân bổ và kiểm soát minh bạch như thế nào?",
      answer:
        "Toàn bộ khoản ủng hộ đi qua tài khoản tiếp nhận đã xác minh trên Give và được phân bổ theo đúng các cột mốc: hoàn thiện nguyên mẫu, đặt nguyên vật liệu, sản xuất lô chính và đóng gói giao quà. Mọi giao dịch và báo cáo tiến độ từng chặng đều được công khai để người ủng hộ đối chiếu.",
    },
    {
      question: "Nếu quá trình sản xuất phát sinh chậm trễ hoặc phần thưởng có lỗi thì xử lý ra sao?",
      answer:
        "Trong trường hợp nguồn cung linh kiện hoặc vận chuyển phát sinh thay đổi so với lịch dự kiến, nhóm dự án cam kết thông báo công khai nguyên nhân và lịch điều chỉnh trong vòng 48 giờ. Mọi phần thưởng giao tới người ủng hộ đều được kiểm định chất lượng và hỗ trợ đổi trả nếu có lỗi kỹ thuật.",
    },
  ]
}

/**
 * Builds a concise, non-destructive Decree 93 Articles 17–19 transparency
 * commitment block ready to be appended to the end of `#story` with 1 tap.
 */
export function buildDeterministicDecree93DisclosureSnippet(input: CampaignPreflightInput): string {
  const rawBeneficiary = (input.beneficiaryName ?? "").trim()
  const beneficiaryTarget =
    trimmedCodePointLength(rawBeneficiary) >= 2
      ? rawBeneficiary.slice(0, 120)
      : "[điền tên người hoặc nhóm đối tượng thụ hưởng]"

  if (input.campaignType === "back") {
    return [
      "## Cam kết minh bạch ngân sách, tiến độ & giao phần thưởng",
      "- **Tài khoản tiếp nhận chuyên biệt:** Toàn bộ khoản ủng hộ được tiếp nhận duy nhất qua tài khoản ngân hàng đã xác minh trên Give và đối soát VietQR tự động, không kêu gọi chuyển khoản cá nhân ngoài nền tảng.",
      "- **Công khai chứng từ & tiến độ theo cột mốc:** Sau mỗi cột mốc sản xuất, nhóm dự án công khai sao kê thu – chi, chứng từ đặt hàng/sản xuất và hình ảnh tiến độ thực tế tại mục Cập nhật & Sao kê.",
      "- **Thời hạn gọi vốn & lộ trình giao quà:** Thời gian gọi vốn không quá 60 ngày; nhóm dự án cam kết thông báo trong vòng 48 giờ nếu phát sinh rủi ro tiến độ và hỗ trợ bảo hành/đổi trả phần thưởng đúng cam kết.",
    ].join("\n")
  }

  return [
    DECREE93_DISCLOSURE_HEADING_VI,
    `- **Tài khoản tiếp nhận chuyên biệt (Điều 17 NĐ 93/2021):** Toàn bộ khoản quyên góp cho ${beneficiaryTarget} được tiếp nhận duy nhất qua tài khoản ngân hàng chuyên biệt đã xác minh trên Give, đối soát VietQR tự động theo thời gian thực và tuyệt đối không nhận qua tài khoản cá nhân ngoài nền tảng.`,
    "- **Công khai sao kê, hóa đơn & biên bản bàn giao (Điều 19 NĐ 93/2021):** Sau từng đợt giải ngân, ban tổ chức cam kết đăng tải đầy đủ sao kê ngân hàng đầu vào – đầu ra, hóa đơn/chứng từ mua sắm hợp lệ và biên bản bàn giao có chữ ký xác nhận của đơn vị phối hợp hoặc chính quyền địa phương.",
    "- **Thời hạn tiếp nhận & tiến độ phân phối (Khoản 2 Điều 8, Điều 17 & Điều 18 NĐ 93/2021):** Ban tổ chức dừng tiếp nhận ngay khi hết thời hạn đã công bố (tối đa 90 ngày đối với đợt vận động khắc phục thiên tai, dịch bệnh, sự cố theo Khoản 2 Điều 8 và Mẫu thông báo phụ lục, trừ khi theo cam kết với bên đóng góp); kinh phí được phân phối đúng các cột mốc giải ngân đã đăng ký dưới sự phối hợp, xác nhận của cơ quan/địa phương nơi tiếp nhận hỗ trợ.",
    "- **Phương án xử lý kinh phí dư (Điều 18 & Điều 19 NĐ 93/2021):** Trường hợp còn khoản tiền dư sau khi hoàn thành các hạng mục đã cam kết, ban tổ chức sẽ thống nhất với đơn vị phối hợp/địa phương để mở rộng hỗ trợ cùng nhóm đối tượng thụ hưởng theo đúng Nghị định 93/2021/NĐ-CP và công bố báo cáo tổng kết quyết toán công khai.",
  ].join("\n")
}

/**
 * Deterministic calm Vietnamese coaching fallback used when external AI
 * providers (DOS Claw and Vercel AI Gateway) are unconfigured or unavailable.
 * Never fabricates facts, personal names, diagnoses, permits, or bank numbers.
 */
export function buildDeterministicPreflightFallback(
  input: CampaignPreflightInput,
  localEval: CampaignPreflightLocalResult
): CampaignCoachSuggestions {
  const nonPassChecks = [
    ...localEval.checks.filter((c) => c.status === "missing"),
    ...localEval.checks.filter((c) => c.status === "warn"),
  ]

  const topFixesVi = nonPassChecks.slice(0, 5).map((item) => {
    const ref = item.articleRef ? ` (${item.articleRef})` : ""
    return `${item.labelVi}${ref}: ${item.detailVi}`
  })

  if (topFixesVi.length === 0) {
    topFixesVi.push(
      input.campaignType === "give"
        ? "Kiểm tra lại tài khoản nhận tiền chuyên biệt và lưu sẵn hồ sơ phối hợp địa phương (Điều 17–19 NĐ 93/2021) trước khi gửi duyệt."
        : "Rà soát lại các gói phần thưởng, ảnh bìa và lịch giao quà dự kiến trước khi gửi duyệt."
    )
  }

  const coachSummaryVi =
    localEval.tier === "ready"
      ? `Bản nháp đạt ${localEval.score}/100 điểm sẵn sàng minh bạch (chế độ rà soát quy tắc tự động). Cấu trúc nội dung đã khá đầy đủ; bạn chỉ cần rà lại vài chi tiết nhỏ trước khi gửi duyệt.`
      : localEval.tier === "needs_polish"
        ? `Bản nháp đạt ${localEval.score}/100 điểm sẵn sàng minh bạch (chế độ rà soát quy tắc tự động). Cần bổ sung ${nonPassChecks.length} điểm khuyến nghị bên dưới để hồ sơ rõ ràng và tạo niềm tin tốt hơn.`
        : `Bản nháp hiện đạt ${localEval.score}/100 điểm (chế độ rà soát quy tắc tự động) và còn thiếu một số yếu tố trọng yếu. Hãy ưu tiên hoàn thiện các mục còn thiếu theo gợi ý bên dưới trước khi gửi duyệt.`

  const goalBigInt = parsePreflightVndBigInt(localEval.parsedGoalVnd)
  const needsMilestoneDraft =
    goalBigInt !== null &&
    goalBigInt >= PREFLIGHT_MIN_MILESTONE_SPLIT_VND &&
    ((input.milestones?.length ?? 0) === 0 ||
      localEval.checks.some((c) => c.id === "goal_and_milestones" && c.status !== "pass"))

  const suggestedMilestones = needsMilestoneDraft
    ? buildDeterministicMilestoneDrafts(goalBigInt, input.campaignType)
    : []

  const needsStoryOutline = localEval.checks.some(
    (c) =>
      (c.id === "story_depth" || c.id === "accountability" || c.id === "beneficiary_or_delivery") && c.status !== "pass"
  )

  return {
    provider: "deterministic",
    model: "give-rules-v1",
    coachSummaryVi,
    improvedTitle: null,
    improvedSummary: null,
    polishedStoryOutline: needsStoryOutline ? buildDeterministicStoryOutline(input.campaignType) : null,
    suggestedMilestones,
    suggestedFaqs: buildDeterministicFaqDrafts(input),
    decree93DisclosureSnippetVi: buildDeterministicDecree93DisclosureSnippet(input),
    topFixesVi,
  }
}
