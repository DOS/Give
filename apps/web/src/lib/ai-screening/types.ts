/**
 * Client-safe shared types, bank BIN->DOSafe code mapping, PII display
 * masking helpers, and strictly synthetic demo presets for the 4-layer
 * AI Trust & Anti-Fraud Screening Engine (DOS/Give#554).
 *
 * INVARIANT: This module MUST remain pure TypeScript with ZERO imports from
 * `server-only`, `src/server/*`, `src/lib/supabase.ts`, or `ai` so client
 * components can import types and helpers safely.
 */

import type { LinkPlatform } from "./link-target"

export type ScreeningSurface = "public" | "organizer" | "admin"
export type RiskLevel = "low" | "medium" | "high" | "critical"
export type SignalSeverity = "pass" | "info" | "warn" | "flag"
export type ScreeningPillar = "phone" | "bank_account" | "organizer" | "campaign_content"
export type ScreeningLinkFetchStatus = "fetched" | "oembed" | "login_wall" | "blocked" | "timeout" | "error" | "skipped"

export interface ScreeningLinkInspectionSummary {
  urlMasked: string
  platform: LinkPlatform
  platformLabelVi: string
  domain: string
  finalDomain?: string
  isHttps: boolean
  isShortener: boolean
  fetchStatus: ScreeningLinkFetchStatus
  fetchNoteVi: string
  /** True when an HTML/plain-text page exceeded the byte cap and only its bounded prefix was parsed. */
  truncated?: boolean
  pageTitle?: string
  extractedPhoneCount: number
  extractedBankAccountCount: number
  /** Explicit server flag when DOSafe checked this exact normalized URL cleanly. */
  dosafeVerifiedExact?: boolean
}

export interface ScreeningCompletenessSummary {
  score: number
  providedCount: number
  missingFactsVi: string[]
}

export interface RiskSignal {
  id: string
  pillar: ScreeningPillar
  severity: SignalSeverity
  titleVi: string
  detailVi: string
  source: "rules" | "give_db" | "dosafe" | "ai"
  evidenceUrl?: string
  evidenceQuote?: string
}

export interface DosafeEntityVerdict {
  entityType: string
  entityIdMasked: string
  riskScore: number
  riskLevel: "safe" | "low" | "medium" | "high" | "critical"
  flagged: boolean
  categories: string[]
  sources: string[]
  signals: string[]
  clusterLinked: boolean
  summary?: string
}

export interface PillarSummary {
  pillar: ScreeningPillar
  labelVi: string
  score: number
  level: RiskLevel
  checked: boolean
  signals: RiskSignal[]
}

export interface ScreeningMilestoneInput {
  title: string
  targetAmountVnd?: string | number
}

export interface ScreeningInput {
  surface: ScreeningSurface
  phone?: string
  bankBin?: string
  bankCode?: string
  accountNumber?: string
  accountName?: string
  organizerName?: string
  organizerLegalName?: string
  organizerNameSource?: "database" | "user_input"
  organizerHandle?: string
  organizerVerificationStatus?: string
  organizerKind?: string
  socialUrl?: string
  campaignId?: string
  campaignSlug?: string
  campaignTitle?: string
  campaignSummary?: string
  campaignStory?: string
  campaignType?: "give" | "back"
  goalAmountVnd?: string | number
  milestones?: ScreeningMilestoneInput[]
  beneficiaryName?: string
  endsAt?: string
  statementFreshness?: string
  skipExternalCalls?: boolean
}

export interface ScreeningReport {
  overallScore: number
  riskLevel: RiskLevel
  trustLabelVi: string
  summaryVi: string
  pillars: Record<ScreeningPillar, PillarSummary>
  signals: RiskSignal[]
  dosafe: {
    status: "ok" | "partial" | "skipped" | "unavailable" | "rate_limited"
    verdicts: DosafeEntityVerdict[]
  }
  ai: {
    status: "ok" | "skipped_no_key" | "skipped" | "timeout" | "error"
    model?: string
    summaryVi?: string
    accuracyAssessmentVi?: string
    decree93Gaps: string[]
    scamIndicatorsVi?: string[]
    recommendedChecksVi: string[]
  }
  linkInspection?: ScreeningLinkInspectionSummary
  completeness?: ScreeningCompletenessSummary
  disclaimerVi: string
  checkedAt: string
}

export const SCREENING_PILLARS: readonly ScreeningPillar[] = [
  "phone",
  "bank_account",
  "organizer",
  "campaign_content",
] as const

export const PILLAR_LABELS_VI: Record<ScreeningPillar, string> = {
  phone: "Số điện thoại",
  bank_account: "Tài khoản nhận tiền",
  organizer: "Người tổ chức",
  campaign_content: "Nội dung & Nghị định 93",
}

export const RISK_LEVEL_LABELS_VI: Record<RiskLevel, string> = {
  low: "Rủi ro thấp",
  medium: "Cần xem thêm",
  high: "Rủi ro cao",
  critical: "Cảnh báo nghiêm trọng",
}

export const TRUST_LABELS_VI: Record<RiskLevel, string> = {
  low: "Tín hiệu minh bạch ổn định",
  medium: "Cần xác minh bổ sung",
  high: "Có dấu hiệu rủi ro cao",
  critical: "Phát hiện tín hiệu cảnh báo nghiêm trọng",
}

export const DOSAFE_RISK_LEVEL_LABELS_VI: Readonly<Record<DosafeEntityVerdict["riskLevel"], string>> = {
  safe: "Chưa thấy cảnh báo",
  low: "Rủi ro thấp",
  medium: "Rủi ro trung bình",
  high: "Rủi ro cao",
  critical: "Rủi ro rất cao",
}

export const DOSAFE_FLAGGED_LABEL_VI = "Có cờ cảnh báo"

export const DOSAFE_ENTITY_TYPE_LABELS_VI: Readonly<Record<string, string>> = {
  phone: "Số điện thoại",
  domain: "Tên miền",
  bank_account: "Tài khoản ngân hàng",
  organization: "Tên tổ chức (nhập tay)",
  url: "Liên kết",
  email: "Email",
  facebook: "Facebook",
  telegram: "Telegram",
}

export const DOSAFE_ORGANIZATION_VERDICT_NOTE_VI =
  "Chỉ quét trùng tên trong kho cảnh báo lừa đảo — không thay thế xác minh MST / giấy phép pháp nhân."

/** Maps a raw DOSafe entity type to its localized Vietnamese label. */
export function formatDosafeEntityTypeVi(entityType: string): string {
  const normalized = entityType.trim().toLowerCase()
  return Object.hasOwn(DOSAFE_ENTITY_TYPE_LABELS_VI, normalized) ? DOSAFE_ENTITY_TYPE_LABELS_VI[normalized] : entityType
}

/**
 * Maps a DOSafe entity verdict to its honest Vietnamese badge label.
 *
 * Keeps badge labels aligned with `organizer-layer.ts` risk thresholds:
 * - Flagged verdicts always render `Có cờ cảnh báo`.
 * - Explicit `high` / `critical` risk levels keep their Vietnamese severity label.
 * - Non-flagged contradictory verdicts with `riskScore >= 75` elevate to
 *   `Có cờ cảnh báo`, and `40 <= riskScore < 75` elevate to `Rủi ro trung bình`
 *   so elevated scores never render a calm `Chưa thấy cảnh báo` label.
 */
export function formatDosafeVerdictLabelVi(
  verdict: Pick<DosafeEntityVerdict, "flagged" | "riskLevel"> & { riskScore?: number }
): string {
  if (verdict.flagged) return DOSAFE_FLAGGED_LABEL_VI
  if (verdict.riskLevel === "high" || verdict.riskLevel === "critical") {
    return DOSAFE_RISK_LEVEL_LABELS_VI[verdict.riskLevel]
  }
  const score = typeof verdict.riskScore === "number" && Number.isFinite(verdict.riskScore) ? verdict.riskScore : null
  if (score !== null && score >= 75) {
    return DOSAFE_FLAGGED_LABEL_VI
  }
  if (score !== null && score >= 40) {
    return DOSAFE_RISK_LEVEL_LABELS_VI.medium
  }
  return Object.hasOwn(DOSAFE_RISK_LEVEL_LABELS_VI, verdict.riskLevel)
    ? DOSAFE_RISK_LEVEL_LABELS_VI[verdict.riskLevel]
    : "Chưa xác định"
}

/**
 * Maps a DOSafe entity verdict to a semantic badge tone.
 *
 * Non-flagged `safe` / `low` verdicts with `riskScore < 40` ALWAYS use
 * `"neutral"` (never green `"brand"`) because DOSafe is a scam-blacklist
 * lookup, not a legal-entity verification check. Any flagged verdict,
 * `high` / `critical` risk level, or `riskScore >= 75` uses `"danger"`;
 * non-flagged verdicts with `40 <= riskScore < 75` (aligned with
 * `organizer-layer.ts`) or `medium` risk level use `"warning"`.
 */
export function dosafeVerdictBadgeTone(
  verdict: Pick<DosafeEntityVerdict, "flagged" | "riskLevel"> & { riskScore?: number }
): "neutral" | "warning" | "danger" {
  const score = typeof verdict.riskScore === "number" && Number.isFinite(verdict.riskScore) ? verdict.riskScore : null
  if (verdict.flagged || (score !== null && score >= 75)) return "danger"
  if (verdict.riskLevel === "high" || verdict.riskLevel === "critical") return "danger"
  if (score !== null && score >= 40) return "warning"
  switch (verdict.riskLevel) {
    case "medium":
      return "warning"
    case "safe":
    case "low":
    default:
      return "neutral"
  }
}

/**
 * Calm, legally sound Vietnamese disclaimer shown alongside every screening
 * report. Never claims absolute truth and never substitutes for human review
 * or statutory authority.
 */
export const SCREENING_DISCLAIMER_VI =
  "Kết quả sàng lọc tự động (tổng hợp từ quy tắc minh bạch Give, dữ liệu đối chiếu DOSafe và phân tích AI) chỉ mang tính chất tham khảo hỗ trợ kiểm tra nhanh. Hệ thống không tự động khóa tài khoản hay kết luận vi phạm pháp luật; mọi quyết định quan trọng cần được con người đối chiếu trực tiếp với sao kê ngân hàng, giấy tờ pháp lý và quy định Nghị định 93/2021/NĐ-CP."

/**
 * Maps NAPAS 6-digit bank BINs (aligned with `apps/web/src/lib/banks.ts`) to
 * canonical DOSafe bank codes used in `bank_account` entity checks
 * (`BANK_CODE:ACCOUNT_NUMBER`).
 */
export const VN_BANK_BIN_TO_DOSAFE_CODE: Readonly<Record<string, string>> = {
  "970436": "VCB", // Vietcombank
  "970415": "ICB", // VietinBank
  "970418": "BIDV", // BIDV
  "970405": "VBA", // Agribank
  "970407": "TCB", // Techcombank
  "970422": "MB", // MBBank
  "970416": "ACB", // ACB
  "970432": "VPB", // VPBank
  "970423": "TPB", // TPBank
  "970403": "STB", // Sacombank
  "970437": "HDB", // HDBank
  "970441": "VIB", // VIB
  "970443": "SHB", // SHB
  "970431": "EIB", // Eximbank
  "970426": "MSB", // MSB
  "970448": "OCB", // OCB
  "970440": "SEAB", // SeABank
  "970449": "LPB", // LPBank
  "970454": "VCCB", // BVBank
  "970429": "SCB", // SCB
  "970400": "SGICB", // Saigonbank
  "970409": "BAB", // BacABank
  "970412": "PVCB", // PVcomBank
  "970414": "MBV", // MBV
  "970419": "NCB", // NCB
  "970425": "ABB", // ABBANK
  "970427": "VAB", // VietABank
  "970428": "NAB", // NamABank
  "970430": "PGB", // PGBank
  "970433": "VIETBANK", // VietBank
  "970438": "BVB", // BaoVietBank
  "970446": "COOPBANK", // Co-opBank
  "970452": "KLB", // KienLongBank
  "970444": "CBB", // CBBank
  "970408": "GPB", // GPBank
  "970406": "DOB", // Vikki (former DongABank BIN)
  "970421": "VRB", // VRB
  "970434": "IVB", // IndovinaBank
  "970424": "SHBVN", // ShinhanBank
  "970457": "WVN", // Woori
  "970439": "PBVN", // PublicBank
  "970442": "HLBVN", // HongLeong
  "970410": "SCVN", // StandardChartered
  "458761": "HSBC", // HSBC
  "422589": "CIMB", // CIMB
  "970458": "UOB", // UOB
  "668888": "KBANK", // KBank
}

/** Resolves a NAPAS BIN to its DOSafe bank code, or `null` if unknown. */
export function dosafeBankCodeFromBin(bin: string | null | undefined): string | null {
  if (!bin) return null
  const normalized = bin.trim()
  return VN_BANK_BIN_TO_DOSAFE_CODE[normalized] ?? null
}

/** Maps a composite risk score (0..100, higher = riskier) to `RiskLevel`. */
export function riskLevelFromScore(score: number): RiskLevel {
  if (!Number.isFinite(score)) return "medium"
  if (score >= 75) return "critical"
  if (score >= 50) return "high"
  if (score >= 25) return "medium"
  return "low"
}

export function trustLabelFromRiskLevel(level: RiskLevel): string {
  return TRUST_LABELS_VI[level]
}

/**
 * Masks a phone number for display and logs in line with Decree 13/2023 PII
 * minimization, keeping only the last 4 digits (`****XXXX`).
 */
export function maskPhoneForDisplay(phone: string | null | undefined): string {
  if (!phone) return "****"
  const digits = phone.replace(/\D/g, "")
  if (digits.length <= 4) return "****"
  return `****${digits.slice(-4)}`
}

/**
 * Masks a bank account number for display and logs in line with Decree 13/2023
 * PII minimization, keeping only the last 4 characters (`****XXXX`).
 */
export function maskBankAccountForDisplay(accountNumber: string | null | undefined): string {
  if (!accountNumber) return "****"
  const compact = accountNumber.replace(/[\s.-]/g, "").toUpperCase()
  if (compact.length <= 4) return "****"
  return `****${compact.slice(-4)}`
}

export interface ScreeningDemoPreset {
  id: "transparent_sample" | "suspicious_sample"
  labelVi: string
  descriptionVi: string
  bankLabelVi: string
  input: ScreeningInput
}

/**
 * Strictly synthetic, non-real demo presets for interactive preview and QA.
 * Uses only fictional placeholders (`0900000000`, `DEMO-93-GIVE-2026`,
 * `Ngân hàng Minh họa`) so zero real people, organizations, or bank accounts
 * are ever referenced or implicated.
 */
export const SCREENING_DEMO_PRESETS: Readonly<Record<ScreeningDemoPreset["id"], ScreeningDemoPreset>> = {
  transparent_sample: {
    id: "transparent_sample",
    labelVi: "Mẫu chiến dịch minh bạch (dữ liệu giả lập)",
    descriptionVi:
      "Hồ sơ giả lập đáp ứng đầy đủ mốc giải ngân, tên chủ tài khoản trùng pháp lý và cam kết sao kê theo Nghị định 93.",
    bankLabelVi: "Ngân hàng Minh họa (BIN 970436)",
    input: {
      surface: "public",
      phone: "0900000000",
      bankBin: "970436",
      bankCode: "VCB",
      accountNumber: "DEMO-93-GIVE-2026",
      accountName: "QUY MINH HOA CONG DONG",
      organizerName: "Quỹ Minh Họa Cộng Đồng",
      organizerLegalName: "Quỹ Minh Họa Cộng Đồng",
      organizerKind: "organization",
      organizerVerificationStatus: "verified",
      campaignType: "give",
      campaignTitle: "Mẫu minh họa: Hỗ trợ 50 suất học bổng học sinh vùng cao (dữ liệu giả lập)",
      campaignSummary:
        "Chương trình giả lập trao 50 suất học bổng có phối hợp UBND xã Minh Họa, công khai sao kê tài khoản chuyên biệt hằng tuần.",
      campaignStory:
        "Chiến dịch giả lập nhằm minh họa cấu trúc công khai theo Nghị định 93/2021/NĐ-CP. " +
        "Đơn vị tiếp nhận: Trường Tiểu học Minh Họa, phối hợp xác nhận cùng chính quyền địa phương và UBND xã. " +
        "Thời gian tiếp nhận từ ngày 01/03/2026 đến 30/04/2026, giải ngân theo 2 đợt kèm hóa đơn, biên bản bàn giao và sao kê công khai trên Give.",
      goalAmountVnd: "50000000",
      milestones: [
        { title: "Đợt 1: Mua sách vở và đồng phục cho 50 học sinh", targetAmountVnd: "20000000" },
        { title: "Đợt 2: Trao học bổng tiền mặt có xác nhận nhà trường", targetAmountVnd: "30000000" },
      ],
      beneficiaryName: "50 học sinh Trường Tiểu học Minh Họa (giả lập)",
      endsAt: "2026-12-31T00:00:00.000Z",
      statementFreshness: "2026-12-10T00:00:00.000Z",
      skipExternalCalls: true,
    },
  },
  suspicious_sample: {
    id: "suspicious_sample",
    labelVi: "Mẫu có nhiều dấu hiệu rủi ro (dữ liệu giả lập)",
    descriptionVi:
      "Hồ sơ giả lập cố tình chứa các mẫu rủi ro phổ biến: kêu gọi chuyển thẳng STK cá nhân, ép chuyển gấp và lệch mốc ngân sách.",
    bankLabelVi: "Ngân hàng Minh họa (BIN 970422)",
    input: {
      surface: "public",
      phone: "0900000000",
      bankBin: "970422",
      bankCode: "MB",
      accountNumber: "DEMO-93-GIVE-2026",
      accountName: "NGUYEN VAN MINH HOA KHAC TEN",
      organizerName: "Nhóm Thiện Nguyện Giả Lập",
      organizerLegalName: "TRAN THI MINH HOA",
      organizerKind: "individual",
      organizerVerificationStatus: "unverified",
      campaignType: "give",
      campaignTitle: "KHẨN CẤP TRONG 2 GIỜ! Cứu giúp ca mổ gấp (dữ liệu giả lập)",
      campaignSummary:
        "Chuyển thẳng STK cá nhân hoặc inbox nhận STK MoMo gấp trong hôm nay để kịp ca mổ, không kịp chờ xác minh!",
      campaignStory:
        "Đây là nội dung giả lập để kiểm thử bộ lọc rủi ro. " +
        "Mọi người chuyển khoản ngay trong 1 giờ tới, chuyển thẳng stk 000011112222 hoặc gửi ví MoMo / ZaloPay qua số 0900000000, " +
        "inbox nhận stk nhanh kẻo không kịp nữa. Cam kết hoàn tiền sau khi xong việc.",
      goalAmountVnd: "500000000",
      milestones: [{ title: "Tạm ứng ban đầu", targetAmountVnd: "50000000" }],
      skipExternalCalls: true,
    },
  },
}
