/**
 * Pure client-safe 4-Block Donor Risk Breakdown Mapper (Give v101B, DOS/Give#1368).
 *
 * Transforms any `ScreeningReport` (plus optional link inspection, consistency,
 * AI accuracy/scam metadata, or user-provided input context) into 4 structured,
 * Decree-13 PII-safe Vietnamese blocks designed for `/kiem-tra`:
 * 1. `accuracyOverview` — Thông tin có chính xác & nhất quán không?
 * 2. `scamRedFlags`     — Dấu hiệu nghi vấn / lừa đảo (tagged by origin)
 * 3. `itemRisks`        — Mức độ rủi ro theo từng thông tin cung cấp (5 rows)
 * 4. `suggestions`      — Gợi ý hành động cụ thể trước khi chuyển tiền (3–6 items)
 *
 * STRICT INVARIANT: Pure TypeScript with ZERO imports from `server-only`,
 * `src/server/*`, `@/lib/supabase`, `node:*`, or `ai`.
 */

import {
  formatDosafeEntityTypeVi,
  maskBankAccountForDisplay,
  maskPhoneForDisplay,
  SCREENING_PILLARS,
  type DosafeEntityVerdict,
  type RiskLevel,
  type RiskSignal,
  type ScreeningPillar,
  type ScreeningReport,
} from "./types"

// ---------------------------------------------------------------------------
// Public Types
// ---------------------------------------------------------------------------

export type LinkFetchStatus = "fetched" | "oembed" | "login_wall" | "blocked" | "timeout" | "error" | "skipped"

export interface LinkInspectionSnapshot {
  urlMasked?: string
  platform?: string
  platformLabelVi?: string
  domain?: string
  finalDomain?: string
  isHttps?: boolean
  isShortener?: boolean
  fetchStatus?: LinkFetchStatus
  fetchNoteVi?: string
  truncated?: boolean
  pageTitle?: string
  extractedPhoneCount?: number
  extractedBankAccountCount?: number
  /** Optional explicit server flag when DOSafe checked this exact normalized URL cleanly. */
  dosafeVerifiedExact?: boolean
}

export interface CompletenessSnapshot {
  score: number
  providedCount: number
  missingFactsVi: string[]
}

export interface DonorRiskBreakdownContext {
  linkInspection?: LinkInspectionSnapshot | null
  completeness?: CompletenessSnapshot | null
  aiAccuracyAssessmentVi?: string | null
  aiScamIndicatorsVi?: readonly string[] | null
  /** Optional raw or masked user-supplied fields; ALWAYS masked before output. */
  sourceUrl?: string | null
  /**
   * Explicit server-confirmed flag indicating `sourceUrl` belongs to a live,
   * verified Give.vn campaign record fetched directly from Give's database
   * (`mode === "campaign"` without running an external `linkInspection`).
   */
  dbVerified?: boolean
  phone?: string | null
  accountNumber?: string | null
  bankLabelVi?: string | null
  accountName?: string | null
  organizerName?: string | null
  hasContent?: boolean
  /** Optional extra consistency/link signals not yet merged into `report.signals`. */
  extraSignals?: readonly RiskSignal[]
}

/**
 * Backward- and forward-compatible input shape: accepts today's
 * `ScreeningReport` directly as well as Stage-2 extended reports carrying
 * optional `linkInspection`, `completeness`, `ai.accuracyAssessmentVi`, and
 * `ai.scamIndicatorsVi`.
 */
export type BreakdownReportInput = Omit<ScreeningReport, "linkInspection" | "completeness" | "ai"> & {
  linkInspection?: LinkInspectionSnapshot | null
  completeness?: CompletenessSnapshot | null
  ai: Omit<ScreeningReport["ai"], "accuracyAssessmentVi" | "scamIndicatorsVi"> & {
    accuracyAssessmentVi?: string
    scamIndicatorsVi?: string[]
  }
}

export type ReliabilityTier = "sufficient" | "partial" | "insufficient"

export type ReliabilityLabelVi =
  | "Đủ dữ liệu đối chiếu"
  | "Còn thiếu một số thông tin quan trọng"
  | "Thiếu nhiều thông tin — chưa thể khẳng định an toàn"

export interface AccuracyOverviewBlock {
  completenessScore: number
  reliabilityTier: ReliabilityTier
  reliabilityLabelVi: ReliabilityLabelVi
  verifiedPointsVi: string[]
  missingOrInconsistentVi: string[]
  aiAccuracyAssessmentVi?: string
}

export type ScamRedFlagOriginLabelVi = "Code kiểm tra tự động" | "Cảnh báo lừa đảo cộng đồng" | "Nhận định AI"

export interface ScamRedFlagItem {
  id: string
  severity: "flag" | "warn"
  titleVi: string
  detailVi: string
  originLabelVi: ScamRedFlagOriginLabelVi
  pillar?: ScreeningPillar
}

export type ItemRiskKey = "link" | "bank_account" | "phone" | "organizer" | "content"
export type ItemRiskLevel = RiskLevel | "unverified"

export interface ItemRiskRow {
  key: ItemRiskKey
  labelVi: string
  provided: boolean
  maskedValueVi: string
  riskLevel: ItemRiskLevel
  badgeLabelVi: string
  reasonVi: string
}

export interface DonorRiskBreakdown {
  accuracyOverview: AccuracyOverviewBlock
  scamRedFlags: ScamRedFlagItem[]
  itemRisks: ItemRiskRow[]
  suggestions: string[]
}

// ---------------------------------------------------------------------------
// Constants & PII Masking Helpers (Decree 13/2023)
// ---------------------------------------------------------------------------

const MAX_SCRUB_INPUT_CHARS = 1_500
const MAX_VERIFIED_POINTS = 6
const MAX_MISSING_OR_INCONSISTENT = 8
const MIN_SUGGESTIONS = 3
const MAX_SUGGESTIONS = 6

const ITEM_RISK_BADGE_LABELS_VI: Readonly<Record<RiskLevel, string>> = {
  low: "Tín hiệu ổn định",
  medium: "Cần kiểm chứng thêm",
  high: "Rủi ro cao",
  critical: "Cảnh báo nghiêm trọng",
}

const ORG_DISPLAY_ACCENTED_PHRASES: readonly (readonly string[])[] = [
  ["công", "ty"],
  ["tổ", "chức"],
  ["bệnh", "viện"],
  ["ủy", "ban"],
  ["mặt", "trận"],
  ["doanh", "nghiệp"],
  ["hợp", "tác", "xã"],
  ["hội", "chữ", "thập", "đỏ"],
  ["hội", "bảo", "trợ"],
  ["hội", "từ", "thiện"],
  ["hội", "thiện", "nguyện"],
  ["trường", "tiểu", "học"],
  ["trường", "đại", "học"],
  ["trường", "mầm", "non"],
  ["trường", "thcs"],
  ["trường", "thpt"],
]

const ORG_DISPLAY_UNACCENTED_PHRASES: readonly (readonly string[])[] = [
  ["cong", "ty"],
  ["benh", "vien"],
  ["uy", "ban"],
  ["mat", "tran"],
  ["doanh", "nghiep"],
  ["hop", "tac", "xa"],
  ["hoi", "chu", "thap", "do"],
  ["hoi", "bao", "tro"],
  ["hoi", "tu", "thien"],
  ["hoi", "thien", "nguyen"],
  ["truong", "tieu", "hoc"],
  ["truong", "dai", "hoc"],
  ["truong", "mam", "non"],
  ["truong", "thcs"],
  ["truong", "thpt"],
]

const ORG_DISPLAY_UNACCENTED_QUY_QUALIFIERS: readonly (readonly string[])[] = [
  ["tu", "thien"],
  ["thien", "nguyen"],
  ["bao", "tro"],
  ["khuyen", "hoc"],
  ["hoc", "bong"],
  ["cong", "dong"],
  ["xa", "hoi"],
  ["minh", "hoa"],
  ["anh", "sang"],
  ["trai", "tim"],
  ["viet", "nam"],
  ["ho", "tro"],
  ["cuu", "tro"],
  ["vi", "nguoi"],
  ["vi", "tre"],
]

const ORG_DISPLAY_ASCII_TOKENS = new Set([
  "ubnd",
  "mttq",
  "cty",
  "tnhh",
  "htx",
  "foundation",
  "charity",
  "association",
  "organization",
  "organisation",
  "hospital",
])

const CONSISTENCY_MISMATCH_SIGNAL_IDS = new Set([
  "consistency-org-personal-account-mismatch",
  "consistency-org-account-name-mismatch",
  "consistency-give-impersonation-claim",
  "consistency-urgency-personal-no-statement",
  "consistency-high-goal-missing-transparency",
  "bank-holder-name-mismatch",
  "bank-name-mismatch",
  "content-goal-milestone-mismatch",
])

const VERIFIED_PASS_SIGNAL_IDS = new Set([
  "organizer-verified",
  "organizer-kind-organization",
  "bank-db-verified-dedicated",
  "organizer-statement-fresh",
  "phone-valid-vn-carrier",
  "phone-dosafe-clean",
  "bank-valid-napas-bin",
  "bank-valid-account-format",
  "bank-dosafe-clean",
])

const SELF_REPORTED_PASS_SIGNAL_IDS = new Set([
  "bank-holder-name-match",
  "content-decree93-cues-present",
  "content-goal-milestone-aligned",
])

function isElevatedDosafeVerdict(v: DosafeEntityVerdict): boolean {
  return (
    v.flagged ||
    v.riskScore >= 40 ||
    v.clusterLinked ||
    v.riskLevel === "medium" ||
    v.riskLevel === "high" ||
    v.riskLevel === "critical"
  )
}

function isContradictedDosafeCleanSignal(signal: RiskSignal, verdicts: readonly DosafeEntityVerdict[]): boolean {
  if (signal.source !== "dosafe" || signal.severity !== "pass") return false
  if (signal.id === "bank-dosafe-clean") {
    return verdicts.some((v) => v.entityType.trim().toLowerCase() === "bank_account" && isElevatedDosafeVerdict(v))
  }
  if (signal.id === "phone-dosafe-clean") {
    return verdicts.some((v) => v.entityType.trim().toLowerCase() === "phone" && isElevatedDosafeVerdict(v))
  }
  if (signal.id.startsWith("content-dosafe-url-clean-")) {
    return verdicts.some((v) => {
      const t = v.entityType.trim().toLowerCase()
      return (t === "url" || t === "domain" || t === "facebook" || t === "telegram") && isElevatedDosafeVerdict(v)
    })
  }
  if (signal.id.startsWith("organizer-dosafe-clean-")) {
    const suffix = signal.id.slice("organizer-dosafe-clean-".length).trim().toLowerCase()
    return verdicts.some((v) => {
      const t = v.entityType.trim().toLowerCase()
      if (!isElevatedDosafeVerdict(v)) return false
      if (!suffix) return t === "organization"
      return t === suffix || (suffix === "org" && t === "organization")
    })
  }
  return false
}

function isAllowedVerifiedPassSignal(
  signal: RiskSignal,
  isVerifiedOnGive: boolean,
  verdicts: readonly DosafeEntityVerdict[]
): boolean {
  if (signal.severity !== "pass" || signal.source === "ai") return false
  if (isContradictedDosafeCleanSignal(signal, verdicts)) return false
  if (VERIFIED_PASS_SIGNAL_IDS.has(signal.id)) return true
  if (
    signal.source === "dosafe" &&
    (signal.id.startsWith("content-dosafe-url-clean-") || signal.id.startsWith("organizer-dosafe-clean-"))
  ) {
    return true
  }
  // Self-reported matches (`bank-holder-name-match`, `content-decree93-cues-present`, `content-goal-milestone-aligned`)
  // only count as verified points when the organizer identity itself is platform-verified on Give.
  return isVerifiedOnGive && SELF_REPORTED_PASS_SIGNAL_IDS.has(signal.id)
}

const LINK_SIGNAL_ID_PREFIXES = ["link-", "content-dosafe-url-"]

const BASELINE_DONOR_SUGGESTIONS_VI: readonly string[] = [
  "Đối chiếu chính xác tên chủ tài khoản ngân hàng hiển thị trên ứng dụng ngân hàng trước khi xác nhận chuyển khoản.",
  "Ưu tiên chiến dịch công khai sao kê tài khoản chuyên biệt định kỳ và có xác nhận của bệnh viện, nhà trường hoặc chính quyền địa phương.",
  "Tìm kiếm chéo số tài khoản, số điện thoại và tên người kêu gọi trên nhiều nguồn tin chính thống trước khi ủng hộ.",
  "Lưu lại biên lai chuyển khoản và theo dõi báo cáo giải ngân sau khi chiến dịch kết thúc.",
]

const ISO_OR_VN_DATE_RE = /^(?:\d{4}[-/.]\d{1,2}[-/.]\d{1,2}|\d{1,2}[-/.]\d{1,2}[-/.]\d{4})$/
const YEAR_RANGE_RE = /^(?:19|20)\d{2}\s*[-–—]\s*(?:19|20)\d{2}$/
const ISO_DATE_SRC =
  "(?:(?:19|20)\\d{2}-(?:0?[1-9]|1[0-2])-(?:0?[1-9]|[12]\\d|3[01])|(?:19|20)\\d{2}\\/(?:0?[1-9]|1[0-2])\\/(?:0?[1-9]|[12]\\d|3[01])|(?:19|20)\\d{2}\\.(?:0?[1-9]|1[0-2])\\.(?:0?[1-9]|[12]\\d|3[01]))"
const VN_DATE_SRC =
  "(?:(?:0?[1-9]|[12]\\d|3[01])-(?:0?[1-9]|1[0-2])-(?:19|20)\\d{2}|(?:0?[1-9]|[12]\\d|3[01])\\/(?:0?[1-9]|1[0-2])\\/(?:19|20)\\d{2}|(?:0?[1-9]|[12]\\d|3[01])\\.(?:0?[1-9]|1[0-2])\\.(?:19|20)\\d{2})"
const DATE_TIME_UNIT_SRC = `(?:${ISO_DATE_SRC}|${VN_DATE_SRC})(?:[T\\s]+(?:[01]?\\d|2[0-3]):[0-5]\\d(?::[0-5]\\d)?)?`
const PROTECTED_DATE_OR_RANGE_RE = new RegExp(
  `(?<![0-9*])${DATE_TIME_UNIT_SRC}(?:\\s*[-–—]\\s*${DATE_TIME_UNIT_SRC})?(?![0-9])`,
  "g"
)
const DIRECT_ACCOUNT_OR_PHONE_LABEL_BEFORE_RE =
  /(?:^|[^\p{L}\p{N}])(?:stk|số\s*tài\s*khoản|so\s*tai\s*khoan|tài\s*khoản|tai\s*khoan|account|acct|sdt|sđt|đt|tel|phone|hotline|zalo)\s*[:#-]?\s*$/iu
const DIRECT_ACCOUNT_LABEL_BEFORE_RE =
  /(?:^|[^\p{L}\p{N}])(?:stk|tk|số\s*tài\s*khoản|so\s*tai\s*khoan|tài\s*khoản|tai\s*khoan|account|acct|vietcombank|vietinbank|techcombank|mbbank|agribank|sacombank|vpbank|tpbank|hdbank|seabank|eximbank|lpbank|vcb|icb|bidv|vba|tcb|mb|acb|vpb|tpb|stb|hdb|vib|shb|eib|msb|ocb)\s*[:#-]?\s*$/iu
const GROUPED_VND_AMOUNT_RE = /^[1-9]\d{0,2}(?:(?:\.\d{3}){2,5}|(?:,\d{3}){2,5})$/
const PLAUSIBLE_VND_AMOUNT_RE = /^(?:[1-9]\d{7,17}|[1-9]\d{0,2}(?:\.\d{3}){2,5}|[1-9]\d{0,2}(?:,\d{3}){2,5})$/
const ACCOUNT_LABEL_BEFORE_RE =
  /(?:^|[^\p{L}\p{N}])(?:stk|tk|số\s*tài\s*khoản|so\s*tai\s*khoan|tài\s*khoản|tai\s*khoan|account|acct|vietcombank|vietinbank|techcombank|mbbank|agribank|sacombank|vpbank|tpbank|hdbank|seabank|eximbank|lpbank|vcb|icb|bidv|vba|tcb|mb|acb|vpb|tpb|stb|hdb|vib|shb|eib|msb|ocb)(?:[^0-9]{0,24})$/iu
const CURRENCY_UNIT_AFTER_RE = /^\s*(?:vn[dđ](?![\p{L}\p{N}])|₫|đ(?![\p{L}\p{N}])|đồng(?![\p{L}\p{N}]))/iu
const DONG_NON_CURRENCY_COMPOUND_RE =
  /^\s*đồng\s+(?:thời|hành|bào|ý|đội|cảm|tình|á|tâm|nhất|cấp|nghiệp|phục|tiền|hương|môn|loạt|thuận|loại|dạng|tính|bộ|đều|quê)(?![\p{L}\p{N}])/iu
const VND_RANGE_TAIL_AFTER_RE =
  /^(?:[.,]\d{3})*(?:\s*[-–—]\s*[1-9]\d{0,2}(?:[.,]\d{3})+)?\s*(?:vn[dđ](?![\p{L}\p{N}])|₫|đ(?![\p{L}\p{N}])|đồng(?![\p{L}\p{N}]))/iu

function isCurrencyUnitAfter(after: string): boolean {
  return CURRENCY_UNIT_AFTER_RE.test(after) && !DONG_NON_CURRENCY_COMPOUND_RE.test(after)
}

function normalizeDedupKey(text: string): string {
  return text
    .slice(0, 300)
    .replace(/[đĐ]/g, "d")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
}

function hasTokenSubphrase(tokens: readonly string[], phrase: readonly string[]): boolean {
  if (tokens.length < phrase.length) return false
  for (let i = 0; i <= tokens.length - phrase.length; i += 1) {
    let ok = true
    for (let j = 0; j < phrase.length; j += 1) {
      if (tokens[i + j] !== phrase[j]) {
        ok = false
        break
      }
    }
    if (ok) return true
  }
  return false
}

function isInstitutionalDisplayName(raw: string): boolean {
  const rawTokens = raw
    .normalize("NFC")
    .toLocaleLowerCase("vi")
    .replace(/uỷ/g, "ủy")
    .match(/[\p{L}\p{N}]+/gu)
  if (!rawTokens || rawTokens.length === 0) return false
  if (rawTokens.includes("quỹ")) return true

  const asciiTokens = rawTokens.map((t) =>
    t
      .replace(/[đĐ]/g, "d")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
  )
  const hasDiacritics = rawTokens.some((tok, idx) => tok !== asciiTokens[idx])

  if (asciiTokens.some((token, idx) => rawTokens[idx] === token && ORG_DISPLAY_ASCII_TOKENS.has(token))) {
    return true
  }

  if (hasDiacritics) {
    if (ORG_DISPLAY_ACCENTED_PHRASES.some((phrase) => hasTokenSubphrase(rawTokens, phrase))) return true
    if (rawTokens.length >= 3 && rawTokens[0] === "trung" && rawTokens[1] === "tâm") return true
    return false
  }

  if (ORG_DISPLAY_UNACCENTED_PHRASES.some((phrase) => hasTokenSubphrase(asciiTokens, phrase))) return true
  // Recognize unaccented bank-format fund names like "QUY MINH HOA CONG DONG" / "QUY TU THIEN ANH SANG"
  if (
    asciiTokens.length >= 3 &&
    asciiTokens[0] === "quy" &&
    ORG_DISPLAY_UNACCENTED_QUY_QUALIFIERS.some((q) => {
      for (let i = 0; i < q.length; i += 1) {
        if (asciiTokens[1 + i] !== q[i]) return false
      }
      return true
    })
  ) {
    return true
  }
  // Guard unaccented "to chuc" to >= 4 tokens leading (blocks personal name "To Chuc Linh")
  if (asciiTokens.length >= 4 && asciiTokens[0] === "to" && asciiTokens[1] === "chuc") return true
  if (asciiTokens.length >= 3 && asciiTokens[0] === "trung" && asciiTokens[1] === "tam") return true
  return false
}

function scrubInlinePiiPatterns(input: string): string {
  let text = input

  // 1. Emails -> a***@domain
  text = text.replace(
    /\b([A-Z0-9._%+-])([A-Z0-9._%+-]*)@([A-Z0-9.-]+\.[A-Z]{2,})\b/gi,
    (_m, first: string, _rest: string, domain: string) => `${first}***@${domain.toLowerCase()}`
  )

  // 2. Explicit CCCD / CMND references (require "nhân dân" or "thư" after "chứng minh" so the verb "chứng minh 50.000.000 đồng" is preserved)
  text = text.replace(
    /(?<![\p{L}\p{N}])(cccd|cmnd|căn\s*cước(?:\s*công\s*dân)?|chứng\s*minh\s*(?:nhân\s*dân|thư(?:\s*nhân\s*dân)?))\s*[:#-]?\s*\d[\d\s.-]{7,14}\d(?![0-9])/giu,
    "$1 [đã ẩn]"
  )

  // 3. Standalone 12-digit CCCD numbers starting with 0 (runs before VN mobile so 079... isn't half-masked)
  text = text.replace(/(?<![0-9*])0\d{11}(?![0-9])/g, "[đã ẩn]")

  // 3b. Protect valid calendar dates, date-times (`2026-12-26 10:30`, `03-04-2027 10:30`), and date ranges
  //     (`01-03-2027 - 30-04-2027`) before phone/account passes unless directly preceded by an account/phone label.
  const protectedDateTokens: Array<{ placeholder: string; original: string }> = []
  let placeholderOpen = "\uE000"
  let placeholderClose = "\uE001"
  while (text.includes(placeholderOpen) || text.includes(placeholderClose)) {
    placeholderOpen += "\uE000"
    placeholderClose += "\uE001"
  }
  text = text.replace(PROTECTED_DATE_OR_RANGE_RE, (match, offset: number, full: string) => {
    const before = full.slice(Math.max(0, offset - 32), offset)
    if (DIRECT_ACCOUNT_OR_PHONE_LABEL_BEFORE_RE.test(before)) {
      return match
    }
    const idxEncoded = protectedDateTokens.length
      .toString(16)
      .split("")
      .map((ch) => String.fromCharCode(97 + Number.parseInt(ch, 16)))
      .join("")
    const placeholder = `${placeholderOpen}${idxEncoded}${placeholderClose}`
    protectedDateTokens.push({ placeholder, original: match })
    return placeholder
  })

  // 4. Vietnamese mobile numbers -> ****XXXX (supports `(090) 381 4275`, `sdt0903814275`, `+84 912-345-678`,
  //    while preserving thousand-grouped VND amounts/ranges like `84.500.000.000 VND` and `1.050.000.000 - 2.000.000.000 VND`).
  text = text.replace(
    /(?<![0-9*])\(?(?:\+?84|0)[\s.)–—-]{0,3}(?:3|5|7|8|9)(?:[\s.()–—-]{0,3}\d){8}(?![0-9])/g,
    (match, offset: number, full: string) => {
      const before = full.slice(Math.max(0, offset - 32), offset)
      const after = full.slice(offset + match.length)
      const isPartOfGroupedVnd =
        (/\d[.,]$/.test(before) || /(?:[.,]\d{3}){2,}/.test(match)) &&
        !DIRECT_ACCOUNT_OR_PHONE_LABEL_BEFORE_RE.test(before) &&
        VND_RANGE_TAIL_AFTER_RE.test(after) &&
        !DONG_NON_CURRENCY_COMPOUND_RE.test(after)
      if (isPartOfGroupedVnd) {
        return match
      }
      return maskPhoneForDisplay(match)
    }
  )

  // 5. Remaining bank account / card numeric runs (>= 8 digits, including glued labels like `STK0011012345678`,
  //    spaced dashes like `0011 - 0123 - 45678`, and adjacent accounts like `1234567890 1234567891`),
  //    while preserving plausible VND currency amounts, ISO/VN dates, and year ranges.
  text = text.replace(/(?<![0-9*])\d(?:[\s.–—-]{0,3}\d){7,}(?![0-9])/g, (match, offset: number, full: string) => {
    const trimmedMatch = match.trim()
    const before = full.slice(Math.max(0, offset - 32), offset)
    if (
      !DIRECT_ACCOUNT_OR_PHONE_LABEL_BEFORE_RE.test(before) &&
      (ISO_OR_VN_DATE_RE.test(trimmedMatch) || YEAR_RANGE_RE.test(trimmedMatch))
    ) {
      return match
    }
    const after = full.slice(offset + match.length)
    const rangeParts = trimmedMatch.split(/\s*[-–—]\s*/)
    const isGroupedVndOrRange =
      GROUPED_VND_AMOUNT_RE.test(trimmedMatch) ||
      (rangeParts.length >= 2 && rangeParts.every((part) => GROUPED_VND_AMOUNT_RE.test(part.trim())))
    const isPlausibleVndOrRange =
      isGroupedVndOrRange ||
      PLAUSIBLE_VND_AMOUNT_RE.test(trimmedMatch) ||
      (rangeParts.length >= 2 && rangeParts.every((part) => PLAUSIBLE_VND_AMOUNT_RE.test(part.trim())))
    // For thousand-grouped amounts followed by a currency unit (e.g. "Tài khoản đã nhận 50.000.000 đồng"),
    // only mask when directly preceded by an account/phone label; keep the wider label check for ungrouped runs.
    const blockedByAccountLabel = isGroupedVndOrRange
      ? DIRECT_ACCOUNT_OR_PHONE_LABEL_BEFORE_RE.test(before)
      : ACCOUNT_LABEL_BEFORE_RE.test(before)
    if (!blockedByAccountLabel && isPlausibleVndOrRange && isCurrencyUnitAfter(after)) {
      return match
    }
    const digitsOnly = trimmedMatch.replace(/\D/g, "")
    if (digitsOnly.length < 8) {
      return match
    }
    if (digitsOnly.length > 19) {
      // Mask adjacent multi-account runs chunk by chunk (e.g. `1234567890 1234567891`) or as a whole if contiguous.
      const parts = trimmedMatch.split(/\s+/)
      if (parts.length > 1 && parts.every((part) => part.replace(/\D/g, "").length >= 8)) {
        return parts.map((part) => maskBankAccountForDisplay(part.replace(/\D/g, ""))).join(" ")
      }
      return maskBankAccountForDisplay(digitsOnly)
    }
    return maskBankAccountForDisplay(digitsOnly)
  })

  // 5b. Explicitly labelled 6–7 digit bank account numbers (e.g. `STK 1234567`, `ACB: 123456`)
  text = text.replace(/(?<![0-9*])\d(?:[\s.–—-]{0,2}\d){5,6}(?![0-9])/g, (match, offset: number, full: string) => {
    const before = full.slice(Math.max(0, offset - 32), offset)
    if (!DIRECT_ACCOUNT_LABEL_BEFORE_RE.test(before)) {
      return match
    }
    const digitsOnly = match.replace(/\D/g, "")
    if (digitsOnly.length < 6 || digitsOnly.length > 7) {
      return match
    }
    return maskBankAccountForDisplay(digitsOnly)
  })

  for (const item of protectedDateTokens) {
    text = text.split(item.placeholder).join(item.original)
  }

  return text
}

interface SensitiveNameMaskPair {
  asciiTokens: string[]
  masked: string
}

function foldWordToAsciiLower(word: string): string {
  return word
    .replace(/[đĐ]/g, "d")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
}

function tokenizeFoldedWords(raw: string): string[] {
  const words = raw.normalize("NFC").match(/[\p{L}\p{N}]+/gu)
  return words ? words.map(foldWordToAsciiLower) : []
}

function buildSensitivePersonalNameMasks(
  report: BreakdownReportInput,
  context?: DonorRiskBreakdownContext,
  isVerifiedOnGive = false
): SensitiveNameMaskPair[] {
  const verifiedOrganizerNorm =
    isVerifiedOnGive && context?.organizerName?.trim() ? tokenizeFoldedWords(context.organizerName).join(" ") : null
  const institutionalOrganizerNorm =
    context?.organizerName?.trim() && isInstitutionalDisplayName(context.organizerName)
      ? tokenizeFoldedWords(context.organizerName).join(" ")
      : null

  const entries: Array<{ value: string | null | undefined; isVerifiedOrganizerSlot: boolean }> = [
    { value: context?.organizerName, isVerifiedOrganizerSlot: isVerifiedOnGive },
    { value: context?.accountName, isVerifiedOrganizerSlot: false },
  ]
  for (const verdict of report.dosafe.verdicts) {
    if (verdict.entityType.trim().toLowerCase() === "organization") {
      entries.push({ value: verdict.entityIdMasked, isVerifiedOrganizerSlot: false })
    }
  }

  const pairs: SensitiveNameMaskPair[] = []
  const seen = new Set<string>()

  for (const entry of entries) {
    const trimmed = entry.value?.trim()
    if (!trimmed) continue
    const asciiTokens = tokenizeFoldedWords(trimmed)
    // Skip single-token names so common Vietnamese words like "Minh" never corrupt "xác minh" / "minh bạch".
    if (asciiTokens.length < 2) continue
    const key = asciiTokens.join(" ")
    // Only exempt institutional display names (or matching bank-format folded org names) and the verified organizer's own name —
    // never leave a third-party personal `accountName` or verdict name unmasked.
    if (isInstitutionalDisplayName(trimmed)) continue
    if (institutionalOrganizerNorm !== null && key === institutionalOrganizerNorm) continue
    if (entry.isVerifiedOrganizerSlot || (verifiedOrganizerNorm !== null && key === verifiedOrganizerNorm)) continue
    if (seen.has(key)) continue
    seen.add(key)
    const masked = maskOrganizerNameForDisplay(trimmed, false)
    if (masked && masked !== trimmed) {
      pairs.push({ asciiTokens, masked })
    }
  }
  return pairs
}

/**
 * Replaces multi-word personal names in `text` using diacritic- and
 * whitespace-insensitive token-span matching in linear `O(n)` time, so
 * `accountName: "NGUYEN VAN AN"` masks `"Nguyễn Văn An"` and `"Nguyễn  Văn\nAn"`
 * while preserving exact word boundaries.
 */
function applySensitiveNameMasks(text: string, masks: readonly SensitiveNameMaskPair[]): string {
  if (!text || masks.length === 0) return text
  const normalized = text.normalize("NFC")
  const spans: Array<{ start: number; end: number; ascii: string }> = []
  for (const match of normalized.matchAll(/[\p{L}\p{N}]+/gu)) {
    const start = match.index ?? 0
    spans.push({ start, end: start + match[0].length, ascii: foldWordToAsciiLower(match[0]) })
  }
  if (spans.length === 0) return normalized

  const orderedMasks = [...masks].sort((a, b) => b.asciiTokens.length - a.asciiTokens.length)
  let out = ""
  let cursor = 0
  let i = 0

  while (i < spans.length) {
    let matchedPair: SensitiveNameMaskPair | null = null
    for (const pair of orderedMasks) {
      const len = pair.asciiTokens.length
      if (i + len > spans.length) continue
      let ok = true
      for (let j = 0; j < len; j += 1) {
        if (spans[i + j]!.ascii !== pair.asciiTokens[j]) {
          ok = false
          break
        }
        if (j > 0) {
          const gap = normalized.slice(spans[i + j - 1]!.end, spans[i + j]!.start)
          if (!/^\s+$/.test(gap)) {
            ok = false
            break
          }
        }
      }
      if (ok) {
        matchedPair = pair
        break
      }
    }

    if (matchedPair) {
      const spanStart = spans[i]!.start
      const spanEnd = spans[i + matchedPair.asciiTokens.length - 1]!.end
      out += normalized.slice(cursor, spanStart) + matchedPair.masked
      cursor = spanEnd
      i += matchedPair.asciiTokens.length
    } else {
      i += 1
    }
  }

  return cursor === 0 ? normalized : out + normalized.slice(cursor)
}

/**
 * Pure client-safe Decree 13/2023 PII scrubber for display copy.
 * Scrubs a bounded full buffer BEFORE truncating to `maxChars` so phones,
 * emails, or account numbers straddling the truncation boundary never leak
 * partial prefixes.
 */
export function scrubPiiForDisplay(raw: string | null | undefined, maxChars = MAX_SCRUB_INPUT_CHARS): string {
  if (!raw) return ""
  const bounded = raw.slice(0, Math.max(maxChars, MAX_SCRUB_INPUT_CHARS)).replace(/\s+/g, " ").trim()
  if (!bounded) return ""

  // Strip URL query/hash/credentials and scrub PII inside URL paths first
  const urlScrubbed = bounded.replace(/https?:\/\/[^\s<>"')\]}]+/gi, (rawUrl) => maskUrlForDisplay(rawUrl))
  const fullyScrubbed = scrubInlinePiiPatterns(urlScrubbed)
  if (fullyScrubbed.length <= maxChars) return fullyScrubbed
  return `${fullyScrubbed.slice(0, Math.max(1, maxChars - 1)).trimEnd()}…`
}

/**
 * Strips credentials, query strings, and fragments from a URL AND scrubs any
 * raw phone numbers, CCCD IDs, emails, or bank account numbers embedded in the
 * URL path (e.g. `https://zalo.me/0903814275` -> `zalo.me/****4275`) before
 * truncating path length.
 */
export function maskUrlForDisplay(rawUrl: string | null | undefined): string {
  if (!rawUrl?.trim()) return "—"
  const trimmed = rawUrl.trim().slice(0, 500)
  try {
    const withScheme = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`
    const parsed = new URL(withScheme)
    const rawHost = parsed.hostname.toLowerCase().replace(/^www\./, "")
    if (!rawHost) return "—"
    const host = scrubInlinePiiPatterns(rawHost)

    let decodedPath = parsed.pathname
    try {
      decodedPath = decodeURIComponent(parsed.pathname)
    } catch {
      decodedPath = parsed.pathname
    }

    if (!decodedPath || decodedPath === "/") {
      return host
    }

    const scrubbedPath = scrubInlinePiiPatterns(decodedPath)
    const truncatedPath = scrubbedPath.length > 24 ? `${scrubbedPath.slice(0, 24)}…` : scrubbedPath
    return `${host}${truncatedPath}`
  } catch {
    return "Liên kết đã cung cấp"
  }
}

/**
 * Masks an unverified personal name (`"Nguyễn Văn An"` -> `"N*** V*** A***"`)
 * to prevent raw natural-person PII exposure in risk cards, while keeping
 * verified/institutional organization names readable (with embedded numbers scrubbed).
 */
export function maskOrganizerNameForDisplay(rawName: string | null | undefined, isVerifiedOrg = false): string {
  if (!rawName?.trim()) return "Đã cung cấp"
  const scrubbed = scrubPiiForDisplay(rawName, 120)
  if (!scrubbed) return "Đã cung cấp"

  if (isVerifiedOrg || isInstitutionalDisplayName(scrubbed)) {
    return scrubbed.length > 60 ? `${scrubbed.slice(0, 59)}…` : scrubbed
  }

  const words = scrubbed.split(/\s+/).filter(Boolean)
  if (words.length === 0) return "Đã cung cấp"

  return words
    .slice(0, 6)
    .map((word) => {
      if (word.includes("***") || word.startsWith("****") || word === "[đã ẩn]") return word
      const chars = Array.from(word)
      if (chars.length <= 1) return "*"
      return `${chars[0]}***`
    })
    .join(" ")
}

function clampScore(score: number): number {
  if (!Number.isFinite(score)) return 0
  return Math.max(0, Math.min(100, Math.round(score)))
}

const SHARED_MULTI_TENANT_HOSTS = new Set([
  "facebook.com",
  "fb.com",
  "m.facebook.com",
  "threads.net",
  "threads.com",
  "x.com",
  "twitter.com",
  "tiktok.com",
  "youtube.com",
  "youtu.be",
  "t.me",
  "telegram.me",
  "zalo.me",
  "sites.google.com",
  "docs.google.com",
  "drive.google.com",
  "forms.gle",
  "blogspot.com",
  "wordpress.com",
  "medium.com",
  "notion.site",
  "linktr.ee",
  "carrd.co",
  "github.io",
  "vercel.app",
  "pages.dev",
  "netlify.app",
])

function parseNormalizedHostAndPath(raw: string): { host: string; path: string } | null {
  const trimmed = raw.trim()
  if (!trimmed) return null
  try {
    const withScheme = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`
    const parsed = new URL(withScheme)
    const host = parsed.hostname.toLowerCase().replace(/^www\./, "")
    if (!host) return null
    const path = parsed.pathname.replace(/\/+$/, "").toLowerCase()
    return { host, path }
  } catch {
    return null
  }
}

function isSharedMultiTenantHost(host: string): boolean {
  if (SHARED_MULTI_TENANT_HOSTS.has(host)) return true
  for (const suffix of SHARED_MULTI_TENANT_HOSTS) {
    if (host.endsWith(`.${suffix}`)) return true
  }
  return false
}

function verdictMatchesInspectedLink(
  verdict: DosafeEntityVerdict,
  linkInspection: LinkInspectionSnapshot | null
): boolean {
  const entityType = verdict.entityType.trim().toLowerCase()
  if (entityType !== "url" && entityType !== "domain") return false
  const targetHost = (linkInspection?.finalDomain || linkInspection?.domain || "")
    .trim()
    .toLowerCase()
    .replace(/^www\./, "")
  if (!targetHost) return false

  // Never trust a truncated masked path (`…` / `...`) for positive URL identity equality.
  if (verdict.entityIdMasked.includes("…") || verdict.entityIdMasked.includes("...")) {
    return false
  }

  const parsedVerdict = parseNormalizedHostAndPath(verdict.entityIdMasked)
  if (!parsedVerdict || parsedVerdict.host !== targetHost) return false

  // Shared multi-tenant hosts (e.g. youtube.com/watch?v=..., facebook.com/permalink.php?...,
  // sites.google.com/...) cannot be safely matched from query-stripped masked URLs;
  // require an explicit server-verified `linkInspection.dosafeVerifiedExact` flag instead.
  if (isSharedMultiTenantHost(targetHost)) {
    return false
  }

  if (entityType === "domain") {
    return true
  }

  if (!linkInspection?.urlMasked?.trim()) return false
  if (linkInspection.urlMasked.includes("…") || linkInspection.urlMasked.includes("...")) {
    return false
  }
  const parsedInspected = parseNormalizedHostAndPath(linkInspection.urlMasked)
  if (!parsedInspected || parsedInspected.host !== targetHost) return false
  return parsedVerdict.path === parsedInspected.path
}

function toSingleLine(text: string, maxChars = 180): string {
  return scrubPiiForDisplay(text, maxChars)
}

// ---------------------------------------------------------------------------
// Signal Collection & Origin Tagging
// ---------------------------------------------------------------------------

const SIGNAL_SEVERITY_RANK: Readonly<Record<RiskSignal["severity"], number>> = {
  flag: 3,
  warn: 2,
  info: 1,
  pass: 0,
}

function collectAllSignals(report: BreakdownReportInput, extraSignals?: readonly RiskSignal[]): RiskSignal[] {
  const byId = new Map<string, RiskSignal>()
  const candidates = [
    ...SCREENING_PILLARS.flatMap((pillar) => report.pillars[pillar].signals),
    ...report.signals,
    ...(extraSignals ?? []),
  ]

  for (const signal of candidates) {
    if (!signal?.id) continue
    const existing = byId.get(signal.id)
    if (!existing || SIGNAL_SEVERITY_RANK[signal.severity] > SIGNAL_SEVERITY_RANK[existing.severity]) {
      byId.set(signal.id, signal)
    }
  }
  return [...byId.values()]
}

function mapSignalOriginLabel(source: RiskSignal["source"]): ScamRedFlagOriginLabelVi {
  if (source === "dosafe") return "Cảnh báo lừa đảo cộng đồng"
  if (source === "ai") return "Nhận định AI"
  return "Code kiểm tra tự động"
}

function originSortRank(origin: ScamRedFlagOriginLabelVi): number {
  if (origin === "Cảnh báo lừa đảo cộng đồng") return 0
  if (origin === "Code kiểm tra tự động") return 1
  return 2
}

function isGiveHost(host: string | null | undefined): boolean {
  if (!host) return false
  const lower = host
    .trim()
    .toLowerCase()
    .replace(/^www\./, "")
  return lower === "give.vn" || lower.endsWith(".give.vn")
}

const GIVE_CAMPAIGN_PATH_RE = /^\/chien-dich\/([a-z0-9]+(?:-[a-z0-9]+)*)\/?$/i
const GIVE_DNS_LABEL_RE = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/

function hasRawAuthorityAtSign(rawUrl: string): boolean {
  const schemeEnd = rawUrl.indexOf("://")
  if (schemeEnd === -1) return false
  const rest = rawUrl.slice(schemeEnd + 3)
  let authorityEnd = rest.length
  for (const sep of ["/", "?", "#", "\\"]) {
    const idx = rest.indexOf(sep)
    if (idx !== -1 && idx < authorityEnd) authorityEnd = idx
  }
  return rest.slice(0, authorityEnd).includes("@")
}

function isValidGiveFqdn(hostname: string): boolean {
  const lower = hostname.toLowerCase()
  if (!lower || lower.length > 253 || lower.startsWith(".") || lower.endsWith(".") || lower.includes("..")) {
    return false
  }
  const labels = lower.split(".")
  if (labels.length < 2) return false
  return labels.every((label) => GIVE_DNS_LABEL_RE.test(label))
}

function isCanonicalGiveCampaignUrl(rawUrl: string | null | undefined): boolean {
  const trimmed = rawUrl?.trim()
  if (!trimmed || trimmed.length > 500 || hasRawAuthorityAtSign(trimmed)) return false
  try {
    const parsed = new URL(trimmed)
    if (parsed.protocol !== "https:") return false
    if (parsed.username !== "" || parsed.password !== "" || parsed.port !== "") return false
    if (!isValidGiveFqdn(parsed.hostname) || !isGiveHost(parsed.hostname)) return false
    const match = GIVE_CAMPAIGN_PATH_RE.exec(parsed.pathname)
    if (!match) return false
    return match[1]!.toLowerCase() !== "opengraph-image"
  } catch {
    return false
  }
}

const GIVE_CAMPAIGN_DISQUALIFYING_SIGNAL_IDS = new Set([
  "consistency-give-impersonation-claim",
  "organizer-unverified",
  "organizer-pending-verification",
  "organizer-rejected",
  "organizer-db-halted-campaigns",
  "organizer-db-actioned-reports",
  "organizer-db-open-reports",
  "organizer-db-frequent-swaps",
  "organizer-db-pending-swap",
])

function isVerifiedGiveDbCampaignContext(
  report: BreakdownReportInput,
  allSignals: readonly RiskSignal[],
  linkInspection: LinkInspectionSnapshot | null,
  context?: DonorRiskBreakdownContext
): boolean {
  if (linkInspection) return false
  if (context?.dbVerified !== true) return false
  if (!isCanonicalGiveCampaignUrl(context.sourceUrl)) return false

  const dosafeDegraded =
    report.dosafe.status === "unavailable" ||
    report.dosafe.status === "rate_limited" ||
    report.dosafe.status === "partial"
  if (dosafeDegraded) return false
  if (report.riskLevel === "high" || report.riskLevel === "critical") return false

  const isOrganizerVerifiedOnGive = allSignals.some((s) => s.id === "organizer-verified" && s.severity === "pass")
  if (!isOrganizerVerifiedOnGive) return false

  if (report.dosafe.verdicts.some(isElevatedDosafeVerdict)) return false
  if (allSignals.some((s) => s.severity === "flag")) return false
  if (
    allSignals.some(
      (s) =>
        (s.severity === "flag" || s.severity === "warn") &&
        (isLinkSignal(s) || GIVE_CAMPAIGN_DISQUALIFYING_SIGNAL_IDS.has(s.id))
    )
  ) {
    return false
  }

  return true
}

// ---------------------------------------------------------------------------
// Block 1: Accuracy & Consistency Overview
// ---------------------------------------------------------------------------

function inferFallbackCompleteness(
  report: BreakdownReportInput,
  linkInspection: LinkInspectionSnapshot | null,
  context?: DonorRiskBreakdownContext
): CompletenessSnapshot {
  let score = 0
  let providedCount = 0
  const missingFactsVi: string[] = []

  const phoneProvided = report.pillars.phone.checked || Boolean(context?.phone?.trim())
  if (phoneProvided) {
    score += 20
    providedCount += 1
  } else {
    missingFactsVi.push("Chưa có số điện thoại liên hệ để đối chiếu")
  }

  const bankProvided =
    report.pillars.bank_account.checked || Boolean(context?.accountNumber?.trim() || context?.accountName?.trim())
  if (bankProvided) {
    score += 25
    providedCount += 1
  } else {
    missingFactsVi.push("Chưa có thông tin tài khoản ngân hàng nhận tiền")
  }

  const organizerProvided = report.pillars.organizer.checked || Boolean(context?.organizerName?.trim())
  if (organizerProvided) {
    score += 20
    providedCount += 1
  } else {
    missingFactsVi.push("Chưa rõ danh tính người hoặc tổ chức kêu gọi")
  }

  const linkProvided = Boolean(linkInspection || context?.sourceUrl?.trim())
  if (linkProvided) {
    score += 15
    providedCount += 1
  } else {
    missingFactsVi.push("Chưa có đường dẫn bài đăng gốc hoặc trang chiến dịch")
  }

  const contentProvided = report.pillars.campaign_content.checked || Boolean(context?.hasContent)
  if (contentProvided) {
    score += 20
    providedCount += 1
  } else {
    missingFactsVi.push("Chưa có nội dung bài kêu gọi chi tiết để phân tích")
  }

  return {
    score: clampScore(score),
    providedCount,
    missingFactsVi,
  }
}

function buildAccuracyOverview(
  report: BreakdownReportInput,
  allSignals: readonly RiskSignal[],
  linkInspection: LinkInspectionSnapshot | null,
  context?: DonorRiskBreakdownContext
): AccuracyOverviewBlock {
  const completeness =
    context?.completeness ?? report.completeness ?? inferFallbackCompleteness(report, linkInspection, context)
  const completenessScore = clampScore(completeness.score)

  const dosafeDegraded =
    report.dosafe.status === "unavailable" ||
    report.dosafe.status === "rate_limited" ||
    report.dosafe.status === "partial"
  const dosafeSkipped = report.dosafe.status === "skipped"
  const linkRestricted =
    linkInspection?.fetchStatus === "login_wall" ||
    linkInspection?.fetchStatus === "blocked" ||
    linkInspection?.fetchStatus === "timeout" ||
    linkInspection?.fetchStatus === "error"
  const linkTruncated =
    linkInspection?.truncated === true &&
    (linkInspection.fetchStatus === "fetched" || linkInspection.fetchStatus === "oembed")

  let reliabilityTier: ReliabilityTier
  let reliabilityLabelVi: ReliabilityLabelVi

  if (completenessScore < 40) {
    reliabilityTier = "insufficient"
    reliabilityLabelVi = "Thiếu nhiều thông tin — chưa thể khẳng định an toàn"
  } else if (
    completenessScore >= 75 &&
    !dosafeDegraded &&
    !dosafeSkipped &&
    !linkTruncated &&
    !(linkRestricted && !report.pillars.campaign_content.checked)
  ) {
    reliabilityTier = "sufficient"
    reliabilityLabelVi = "Đủ dữ liệu đối chiếu"
  } else {
    reliabilityTier = "partial"
    reliabilityLabelVi = "Còn thiếu một số thông tin quan trọng"
  }

  const verifiedPointsVi: string[] = []
  const seenVerified = new Set<string>()
  const pushVerified = (text: string) => {
    const clean = toSingleLine(text, 180)
    const key = normalizeDedupKey(clean)
    if (!clean || !key || seenVerified.has(key) || verifiedPointsVi.length >= MAX_VERIFIED_POINTS) return
    seenVerified.add(key)
    verifiedPointsVi.push(clean)
  }

  const verifiedPriorityIds = new Set([
    "organizer-verified",
    "bank-db-verified-dedicated",
    "organizer-statement-fresh",
    "content-decree93-cues-present",
    "content-goal-milestone-aligned",
  ])
  // Strictly restrict `verifiedPointsVi` to platform/DB/DOSafe/objective-format pass signals
  // (excluding LLM `source === "ai"`, unverified self-reported matches, and DOSafe clean signals
  // contradicted by an elevated verdict for the same entity type).
  const isVerifiedOnGive = allSignals.some((s) => s.id === "organizer-verified" && s.severity === "pass")
  const passSignals = allSignals
    .filter((s) => isAllowedVerifiedPassSignal(s, isVerifiedOnGive, report.dosafe.verdicts))
    .sort((a, b) => Number(verifiedPriorityIds.has(b.id)) - Number(verifiedPriorityIds.has(a.id)))

  for (const signal of passSignals) {
    pushVerified(signal.titleVi)
  }

  if (
    linkInspection &&
    linkInspection.isHttps &&
    !linkTruncated &&
    (linkInspection.fetchStatus === "fetched" || linkInspection.fetchStatus === "oembed")
  ) {
    const platformLabel = linkInspection.platformLabelVi || "Liên kết"
    const domain = linkInspection.finalDomain || linkInspection.domain || ""
    pushVerified(
      domain
        ? `Đã đọc được nội dung công khai từ ${platformLabel} (${domain}) qua HTTPS.`
        : `Đã đọc được nội dung công khai từ ${platformLabel} qua HTTPS.`
    )
  } else if (isVerifiedGiveDbCampaignContext(report, allSignals, linkInspection, context)) {
    pushVerified("Đường dẫn chiến dịch đã được xác thực trực tiếp trên hệ thống Give.vn.")
  }

  const missingOrInconsistentVi: string[] = []
  const seenMissing = new Set<string>()
  const pushMissing = (text: string) => {
    const clean = toSingleLine(text, 200)
    const key = normalizeDedupKey(clean)
    if (!clean || !key || seenMissing.has(key) || missingOrInconsistentVi.length >= MAX_MISSING_OR_INCONSISTENT) return
    seenMissing.add(key)
    missingOrInconsistentVi.push(clean)
  }

  // 1. Cross-field inconsistency / mismatch signals first
  for (const signal of allSignals) {
    if (
      (signal.severity === "flag" || signal.severity === "warn") &&
      (CONSISTENCY_MISMATCH_SIGNAL_IDS.has(signal.id) || signal.id.startsWith("consistency-"))
    ) {
      pushMissing(signal.titleVi)
    }
  }

  // 2. Link fetch restriction, login wall, or bounded-prefix truncation notice
  if ((linkRestricted || linkTruncated) && linkInspection?.fetchNoteVi) {
    pushMissing(linkInspection.fetchNoteVi)
  }

  // 3. Completeness missing facts
  for (const fact of completeness.missingFactsVi) {
    pushMissing(fact)
  }

  // 4. Decree 93 gaps from AI auditor
  for (const gap of report.ai.decree93Gaps) {
    pushMissing(gap)
  }

  // 5. DOSafe degraded or skipped notice
  if (dosafeDegraded) {
    pushMissing("Nguồn đối chiếu cảnh báo lừa đảo cộng đồng tạm thời chưa phản hồi đầy đủ.")
  } else if (dosafeSkipped) {
    pushMissing("Chưa thực hiện đối chiếu cảnh báo lừa đảo cộng đồng cho lần kiểm tra này.")
  }

  const rawAiAssessment = context?.aiAccuracyAssessmentVi?.trim() || report.ai.accuracyAssessmentVi?.trim()
  const aiAccuracyAssessmentVi = rawAiAssessment ? scrubPiiForDisplay(rawAiAssessment, 360) || undefined : undefined

  return {
    completenessScore,
    reliabilityTier,
    reliabilityLabelVi,
    verifiedPointsVi,
    missingOrInconsistentVi,
    ...(aiAccuracyAssessmentVi ? { aiAccuracyAssessmentVi } : {}),
  }
}

// ---------------------------------------------------------------------------
// Block 2: Scam Red Flags (Deduplicated & Severity-Sorted)
// ---------------------------------------------------------------------------

function extractVerdictHost(verdict: DosafeEntityVerdict): string | null {
  const raw = verdict.entityIdMasked?.trim()
  if (!raw) return null
  try {
    const withScheme = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`
    const host = new URL(withScheme).hostname.toLowerCase().replace(/^www\./, "")
    return host && host.includes(".") ? host : null
  } catch {
    return null
  }
}

function extractVerdictEntityHints(
  verdict: DosafeEntityVerdict,
  allowBareHostFallback: boolean
): Array<{ value: string; bareHostFallback: boolean }> {
  const raw = verdict.entityIdMasked?.trim()
  if (!raw) return []
  const normalizedType = verdict.entityType.trim().toLowerCase()
  const hints: Array<{ value: string; bareHostFallback: boolean }> = []
  const seen = new Set<string>()
  const lowered = raw
    .toLowerCase()
    .replace(/^https?:\/\//, "")
    .replace(/^www\./, "")
    .replace(/\/+$/, "")
  if (lowered && !/^\*+$/.test(lowered)) {
    seen.add(lowered)
    hints.push({ value: lowered, bareHostFallback: false })
  }
  try {
    const withScheme = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`
    const parsed = new URL(withScheme)
    const host = parsed.hostname.toLowerCase().replace(/^www\./, "")
    const hasNonRootPath = Boolean(parsed.pathname && parsed.pathname !== "/")
    if (host && host.includes(".") && !seen.has(host)) {
      if (normalizedType === "domain" || !hasNonRootPath) {
        seen.add(host)
        hints.push({ value: host, bareHostFallback: false })
      } else if (allowBareHostFallback) {
        seen.add(host)
        hints.push({ value: host, bareHostFallback: true })
      }
    }
  } catch {
    // Non-URL entityIdMasked — keep the cleaned raw hint only.
  }
  return hints
}

function haystackContainsEntityHint(haystack: string, hint: string, bareHostFallback = false): boolean {
  if (!hint) return false
  const isPathQualified = hint.includes("/")
  let fromIndex = 0
  while (fromIndex <= haystack.length - hint.length) {
    const idx = haystack.indexOf(hint, fromIndex)
    if (idx === -1) return false
    const end = idx + hint.length
    const prevChar = idx > 0 ? haystack[idx - 1]! : ""
    const nextChar = end < haystack.length ? haystack[end]! : ""
    const leftOk = idx === 0 || !/[a-z0-9.-]/.test(prevChar)
    let rightOk: boolean
    if (end === haystack.length) {
      rightOk = true
    } else if (isPathQualified) {
      rightOk = !/[a-z0-9._~/-]/.test(nextChar)
    } else if (bareHostFallback && nextChar === "/") {
      // Bare-host fallback must NOT match a signal that already specifies a concrete URL path.
      rightOk = false
    } else if (nextChar === ".") {
      // Allow a sentence-ending period (`evil.com.`), reject TLD/domain continuations (`evil.com.vn`).
      const afterDot = end + 1 < haystack.length ? haystack[end + 1]! : ""
      rightOk = afterDot === "" || /\s/.test(afterDot)
    } else {
      rightOk = !/[a-z0-9.-]/.test(nextChar)
    }
    if (leftOk && rightOk) return true
    fromIndex = idx + 1
  }
  return false
}

function buildScamRedFlags(
  report: BreakdownReportInput,
  allSignals: readonly RiskSignal[],
  context?: DonorRiskBreakdownContext
): ScamRedFlagItem[] {
  const byTitleKey = new Map<string, ScamRedFlagItem>()
  const seenIds = new Set<string>()

  const upsertItem = (item: ScamRedFlagItem, entityDedupHint?: string) => {
    const cleanTitle = toSingleLine(item.titleVi, 160)
    const cleanDetail = toSingleLine(item.detailVi, 320)
    const baseTitleKey = normalizeDedupKey(cleanTitle)
    if (!cleanTitle || !baseTitleKey) return
    if (seenIds.has(item.id)) return
    seenIds.add(item.id)

    // Preserve distinct flagged/warned external URL signals (`content-dosafe-url-*`) and distinct
    // fallback DOSafe verdicts (`dosafe-verdict-*`) even when they share a generic per-type title.
    const dedupKey = item.id.startsWith("content-dosafe-url-")
      ? `${baseTitleKey}::${normalizeDedupKey(cleanDetail) || item.id}`
      : item.id.startsWith("dosafe-verdict-")
        ? `${baseTitleKey}::${normalizeDedupKey(entityDedupHint || cleanDetail) || item.id}`
        : baseTitleKey

    const sanitized: ScamRedFlagItem = {
      ...item,
      titleVi: cleanTitle,
      detailVi: cleanDetail || cleanTitle,
    }

    const existing = byTitleKey.get(dedupKey)
    if (!existing) {
      byTitleKey.set(dedupKey, sanitized)
      return
    }

    // Never let an earlier `warn` discard a later `flag` with the same normalized title;
    // upgrade severity and prefer the higher-trust origin on collision.
    const incomingHigherSeverity = sanitized.severity === "flag" && existing.severity === "warn"
    const sameSeverityHigherOrigin =
      sanitized.severity === existing.severity &&
      originSortRank(sanitized.originLabelVi) < originSortRank(existing.originLabelVi)
    if (incomingHigherSeverity || sameSeverityHigherOrigin) {
      byTitleKey.set(dedupKey, sanitized)
    }
  }

  // 1. All warn/flag signals from rules, give_db, dosafe, ai
  for (const signal of allSignals) {
    if (signal.severity !== "flag" && signal.severity !== "warn") continue
    upsertItem({
      id: signal.id,
      severity: signal.severity,
      titleVi: signal.titleVi,
      detailVi: signal.detailVi,
      originLabelVi: mapSignalOriginLabel(signal.source),
      pillar: signal.pillar,
    })
  }

  // 2. Any flagged/elevated DOSafe verdicts not already represented by a DOSafe signal
  const urlHostCounts = new Map<string, number>()
  const elevatedSummaryCounts = new Map<string, number>()
  for (const v of report.dosafe.verdicts) {
    const t = v.entityType.trim().toLowerCase()
    if (t === "url" || t === "facebook" || t === "telegram") {
      const host = extractVerdictHost(v)
      if (host) {
        urlHostCounts.set(host, (urlHostCounts.get(host) ?? 0) + 1)
      }
    }
    if (isElevatedDosafeVerdict(v) && v.summary?.trim()) {
      const normSummary = normalizeDedupKey(v.summary)
      if (normSummary) {
        elevatedSummaryCounts.set(normSummary, (elevatedSummaryCounts.get(normSummary) ?? 0) + 1)
      }
    }
  }

  const hasDosafeSignalForVerdict = (verdict: DosafeEntityVerdict): boolean => {
    const normalizedType = verdict.entityType.trim().toLowerCase()
    const dosafeRiskSignals = allSignals.filter(
      (s) => s.source === "dosafe" && (s.severity === "flag" || s.severity === "warn")
    )
    if (dosafeRiskSignals.length === 0) return false

    // For URL/domain/social verdicts, suppress only when an existing DOSafe warn/flag signal
    // specifically refers to the same entity (or matches a unique verdict.summary used as detailVi).
    if (
      normalizedType === "url" ||
      normalizedType === "domain" ||
      normalizedType === "facebook" ||
      normalizedType === "telegram"
    ) {
      const host = extractVerdictHost(verdict)
      const allowBareHostFallback = Boolean(host && (urlHostCounts.get(host) ?? 0) === 1)
      const hints = extractVerdictEntityHints(verdict, allowBareHostFallback)
      const typeScopedSignals = dosafeRiskSignals.filter(
        (s) =>
          s.id.includes(normalizedType) ||
          (normalizedType === "url" && s.pillar === "campaign_content" && s.id.startsWith("content-dosafe-url-"))
      )
      if (typeScopedSignals.length === 0) return false
      if (hints.length === 0) return true
      const normSummary = verdict.summary?.trim() ? normalizeDedupKey(verdict.summary) : ""
      const canMatchUniqueSummary = Boolean(normSummary && (elevatedSummaryCounts.get(normSummary) ?? 0) === 1)
      return typeScopedSignals.some((s) => {
        if (canMatchUniqueSummary && normalizeDedupKey(s.detailVi) === normSummary) {
          return true
        }
        const haystack = `${s.id} ${s.titleVi} ${s.detailVi}`.toLowerCase()
        return hints.some((hint) => haystackContainsEntityHint(haystack, hint.value, hint.bareHostFallback))
      })
    }

    return dosafeRiskSignals.some(
      (s) =>
        s.id.includes(normalizedType) ||
        (normalizedType === "bank_account" && s.pillar === "bank_account") ||
        (normalizedType === "phone" && s.pillar === "phone")
    )
  }

  for (let i = 0; i < report.dosafe.verdicts.length; i += 1) {
    const verdict = report.dosafe.verdicts[i]!
    const isCritical =
      verdict.flagged || verdict.riskScore >= 75 || verdict.riskLevel === "high" || verdict.riskLevel === "critical"
    const isElevated = verdict.riskScore >= 40 || verdict.clusterLinked || verdict.riskLevel === "medium"
    if (!isCritical && !isElevated) continue
    if (hasDosafeSignalForVerdict(verdict)) continue

    const typeLabel = formatDosafeEntityTypeVi(verdict.entityType)
    const maskedEntity =
      verdict.entityType.trim().toLowerCase() === "organization"
        ? maskOrganizerNameForDisplay(verdict.entityIdMasked, false)
        : scrubPiiForDisplay(verdict.entityIdMasked, 80)
    upsertItem(
      {
        id: `dosafe-verdict-${verdict.entityType}-${i + 1}`,
        severity: isCritical ? "flag" : "warn",
        titleVi: isCritical
          ? `Cảnh báo lừa đảo cộng đồng với ${typeLabel}`
          : `Tín hiệu cần lưu ý từ cộng đồng với ${typeLabel}`,
        detailVi:
          verdict.summary ||
          `Thực thể ${maskedEntity} có điểm rủi ro ${verdict.riskScore}/100 trong dữ liệu cảnh báo cộng đồng.`,
        originLabelVi: "Cảnh báo lừa đảo cộng đồng",
      },
      maskedEntity
    )
  }

  // 3. AI scamIndicatorsVi (from context or Stage-2 report.ai)
  const aiScamIndicators = context?.aiScamIndicatorsVi ?? report.ai.scamIndicatorsVi ?? []
  for (let i = 0; i < aiScamIndicators.length; i += 1) {
    const rawIndicator = aiScamIndicators[i]?.trim()
    if (!rawIndicator) continue
    upsertItem({
      id: `ai-scam-indicator-${i + 1}`,
      severity: "warn",
      titleVi: rawIndicator,
      detailVi: rawIndicator,
      originLabelVi: "Nhận định AI",
      pillar: "campaign_content",
    })
  }

  // Deterministic sort: flag -> warn, then Community Scam Alert -> Auto Code -> AI
  return [...byTitleKey.values()].sort((a, b) => {
    const severityDiff = (a.severity === "flag" ? 0 : 1) - (b.severity === "flag" ? 0 : 1)
    if (severityDiff !== 0) return severityDiff
    return originSortRank(a.originLabelVi) - originSortRank(b.originLabelVi)
  })
}

// ---------------------------------------------------------------------------
// Block 3: Per-Item Risk Table (5 Fixed Rows, Zero Raw PII)
// ---------------------------------------------------------------------------

function isLinkSignal(signal: RiskSignal): boolean {
  return LINK_SIGNAL_ID_PREFIXES.some((prefix) => signal.id.startsWith(prefix))
}

function highestSeveritySignal(signals: readonly RiskSignal[]): RiskSignal | undefined {
  const flag = signals.find((s) => s.severity === "flag")
  if (flag) return flag
  const warn = signals.find((s) => s.severity === "warn")
  if (warn) return warn
  const info = signals.find((s) => s.severity === "info")
  if (info) return info
  return signals.find((s) => s.severity === "pass")
}

function badgeLabelForItemRisk(level: ItemRiskLevel, provided: boolean): string {
  if (!provided) return "Chưa cung cấp"
  if (level === "unverified") return "Chưa đủ dữ liệu"
  return ITEM_RISK_BADGE_LABELS_VI[level]
}

function derivePillarItemRiskLevel(
  provided: boolean,
  pillarScore: number,
  pillarSignals: readonly RiskSignal[],
  verdicts: readonly DosafeEntityVerdict[],
  hasTrustedPositiveCheck: boolean
): ItemRiskLevel {
  if (!provided) return "unverified"

  const hasFlagSignal = pillarSignals.some((s) => s.severity === "flag")
  const hasCriticalVerdict = verdicts.some((v) => v.flagged || v.riskScore >= 75 || v.riskLevel === "critical")
  const hasHighVerdict = verdicts.some((v) => v.riskLevel === "high")

  if (pillarScore >= 75 || hasCriticalVerdict) return "critical"
  if (pillarScore >= 50 || hasFlagSignal || hasHighVerdict) return "high"

  const hasWarnSignal = pillarSignals.some((s) => s.severity === "warn")
  const hasMediumVerdict = verdicts.some((v) => v.riskScore >= 40 || v.clusterLinked || v.riskLevel === "medium")
  if (pillarScore >= 25 || hasWarnSignal || hasMediumVerdict) return "medium"

  if (hasTrustedPositiveCheck) return "low"
  return "unverified"
}

function isElevatedItemRisk(level: ItemRiskLevel): boolean {
  return level === "medium" || level === "high" || level === "critical"
}

function verdictOrScoreFallbackReasonVi(
  verdicts: readonly DosafeEntityVerdict[],
  riskLevel: ItemRiskLevel,
  subjectVi: string
): string {
  const hasRiskyVerdict = verdicts.some(
    (v) =>
      v.flagged ||
      v.riskScore >= 40 ||
      v.clusterLinked ||
      v.riskLevel === "medium" ||
      v.riskLevel === "high" ||
      v.riskLevel === "critical"
  )
  if (hasRiskyVerdict) {
    if (riskLevel === "critical") {
      return `Có cảnh báo rủi ro nghiêm trọng từ cộng đồng đối với ${subjectVi} này.`
    }
    if (riskLevel === "high") {
      return `Có cảnh báo rủi ro cao từ cộng đồng đối với ${subjectVi} này.`
    }
    return `Có cảnh báo rủi ro từ cộng đồng với ${subjectVi} này — cần kiểm chứng kỹ trước khi ủng hộ.`
  }
  return `Hệ thống ghi nhận điểm rủi ro đáng chú ý đối với ${subjectVi} này — cần kiểm chứng kỹ.`
}

function buildLinkItemRow(
  report: BreakdownReportInput,
  allSignals: readonly RiskSignal[],
  linkInspection: LinkInspectionSnapshot | null,
  context?: DonorRiskBreakdownContext
): ItemRiskRow {
  const linkSignals = allSignals.filter(isLinkSignal)
  const urlVerdicts = report.dosafe.verdicts.filter((v) => {
    const t = v.entityType.trim().toLowerCase()
    return t === "url" || t === "domain" || t === "facebook" || t === "telegram"
  })
  const provided = Boolean(
    linkInspection || context?.sourceUrl?.trim() || linkSignals.length > 0 || urlVerdicts.length > 0
  )

  const isGiveCampaignUrl = !linkInspection && isCanonicalGiveCampaignUrl(context?.sourceUrl)
  const isVerifiedGiveDbCampaign = isVerifiedGiveDbCampaignContext(report, allSignals, linkInspection, context)
  const hasImpersonationFlag = allSignals.some(
    (s) => s.id === "consistency-give-impersonation-claim" && s.severity === "flag"
  )

  let maskedValueVi = "Chưa cung cấp"
  if (provided) {
    if (linkInspection) {
      const platform = linkInspection.platformLabelVi?.trim()
      const domain = (linkInspection.finalDomain || linkInspection.domain || "").trim()
      if (platform && domain) {
        maskedValueVi = `${platform} · ${scrubPiiForDisplay(domain, 80)}`
      } else if (linkInspection.urlMasked?.trim()) {
        maskedValueVi = maskUrlForDisplay(linkInspection.urlMasked)
      } else if (platform) {
        maskedValueVi = platform
      } else {
        maskedValueVi = "Liên kết đã cung cấp"
      }
    } else if (context?.sourceUrl?.trim()) {
      const maskedSource = maskUrlForDisplay(context.sourceUrl)
      maskedValueVi = isGiveCampaignUrl ? `Give.vn · ${maskedSource}` : maskedSource
    } else if (urlVerdicts[0]?.entityIdMasked) {
      maskedValueVi = scrubPiiForDisplay(urlVerdicts[0].entityIdMasked, 80)
    } else {
      maskedValueVi = "Liên kết đã cung cấp"
    }
  }

  let riskLevel: ItemRiskLevel = "unverified"
  let hasRiskyUrlVerdict = false
  if (provided) {
    const hasCriticalVerdict = urlVerdicts.some((v) => v.flagged || v.riskScore >= 75 || v.riskLevel === "critical")
    const hasFlagSignal = linkSignals.some((s) => s.severity === "flag")
    const hasHighVerdict = urlVerdicts.some((v) => v.riskLevel === "high")
    const hasWarnSignal = linkSignals.some((s) => s.severity === "warn")
    const hasMediumVerdict = urlVerdicts.some((v) => v.riskScore >= 40 || v.clusterLinked || v.riskLevel === "medium")
    hasRiskyUrlVerdict = hasCriticalVerdict || hasHighVerdict || hasMediumVerdict
    const inspectedHost = (linkInspection?.finalDomain || linkInspection?.domain || "").trim()
    const isTrustedGiveLink =
      Boolean(linkInspection?.isHttps) &&
      (inspectedHost ? isGiveHost(inspectedHost) : linkInspection?.platform === "give")
    const hasCleanDosafeUrlVerdict =
      report.dosafe.status === "ok" &&
      (Boolean(linkInspection?.dosafeVerifiedExact) ||
        urlVerdicts.some((v) => !v.flagged && v.riskScore < 40 && verdictMatchesInspectedLink(v, linkInspection)))
    const isTruncatedLink =
      linkInspection?.truncated === true &&
      (linkInspection.fetchStatus === "fetched" || linkInspection.fetchStatus === "oembed")
    const isReadableHttps =
      Boolean(linkInspection?.isHttps) &&
      !isTruncatedLink &&
      (linkInspection?.fetchStatus === "fetched" || linkInspection?.fetchStatus === "oembed")

    if (hasCriticalVerdict) {
      riskLevel = "critical"
    } else if (hasFlagSignal || hasHighVerdict || (hasImpersonationFlag && isGiveCampaignUrl)) {
      riskLevel = "high"
    } else if (
      hasWarnSignal ||
      hasMediumVerdict ||
      linkInspection?.isHttps === false ||
      linkInspection?.isShortener === true
    ) {
      riskLevel = "medium"
    } else if (isTrustedGiveLink && !isTruncatedLink && (isReadableHttps || !linkInspection?.fetchStatus)) {
      riskLevel = "low"
    } else if (isVerifiedGiveDbCampaign) {
      riskLevel = "low"
    } else if (isReadableHttps && hasCleanDosafeUrlVerdict) {
      riskLevel = "low"
    } else {
      // Honest neutral-grey rule: unchecked external links (DOSafe skipped/unavailable),
      // truncated pages (only bounded prefix read), login-walled links, unverified/degraded
      // Give campaigns, or bare URLs never earn a false green "low" badge.
      riskLevel = "unverified"
    }
  }

  const topSignal = highestSeveritySignal(linkSignals)
  const dosafeDegraded =
    report.dosafe.status === "unavailable" ||
    report.dosafe.status === "rate_limited" ||
    report.dosafe.status === "partial"
  let reasonVi = "Chưa nhập đường dẫn bài đăng hoặc trang chiến dịch."
  if (provided) {
    if (topSignal && (topSignal.severity === "flag" || topSignal.severity === "warn")) {
      reasonVi = toSingleLine(topSignal.titleVi)
    } else if (hasImpersonationFlag && isGiveCampaignUrl) {
      reasonVi = "Phát hiện dấu hiệu mạo danh hoặc tự nhận liên kết với Give.vn chưa được xác thực."
    } else if (hasRiskyUrlVerdict && isElevatedItemRisk(riskLevel)) {
      reasonVi = verdictOrScoreFallbackReasonVi(urlVerdicts, riskLevel, "liên kết")
    } else if (linkInspection?.isHttps === false) {
      reasonVi = "Liên kết không dùng giao thức bảo mật HTTPS — cần thận trọng khi truy cập."
    } else if (linkInspection?.isShortener) {
      reasonVi = "Đường dẫn dùng dịch vụ rút gọn nên khó nhìn rõ tên miền đích trước khi mở."
    } else if (isElevatedItemRisk(riskLevel)) {
      reasonVi = verdictOrScoreFallbackReasonVi(urlVerdicts, riskLevel, "liên kết")
    } else if (linkInspection?.fetchNoteVi && riskLevel === "unverified") {
      reasonVi = toSingleLine(linkInspection.fetchNoteVi)
    } else if (isVerifiedGiveDbCampaign && riskLevel === "low") {
      reasonVi = "Chiến dịch công khai thuộc hệ thống Give.vn và đã xác minh hồ sơ trên nền tảng."
    } else if (riskLevel === "low") {
      reasonVi = "Liên kết HTTPS hợp lệ và chưa ghi nhận cảnh báo độc hại."
    } else if (isGiveCampaignUrl) {
      const hasUnverifiedOrganizerSignal = allSignals.some(
        (s) =>
          (s.id === "organizer-unverified" || s.id === "organizer-pending-verification") &&
          (s.severity === "warn" || s.severity === "flag")
      )
      if (dosafeDegraded) {
        reasonVi = "Chiến dịch trên Give.vn nhưng nguồn đối chiếu cảnh báo cộng đồng tạm thời chưa phản hồi đầy đủ."
      } else if (
        hasUnverifiedOrganizerSignal ||
        (context?.dbVerified && !allSignals.some((s) => s.id === "organizer-verified" && s.severity === "pass"))
      ) {
        reasonVi = "Chiến dịch thuộc Give.vn nhưng hồ sơ người tổ chức chưa hoàn tất xác minh."
      } else {
        reasonVi = "Đã nhận diện đường dẫn Give.vn nhưng chưa đủ dữ liệu xác minh để khẳng định an toàn."
      }
    } else if (
      linkInspection?.isHttps &&
      (linkInspection.fetchStatus === "fetched" || linkInspection.fetchStatus === "oembed")
    ) {
      reasonVi =
        "Đã đọc được liên kết HTTPS nhưng chưa có kết quả đối chiếu cảnh báo cộng đồng — chưa thể khẳng định an toàn."
    } else {
      reasonVi = "Đã kiểm tra tên miền liên kết nhưng chưa đủ dữ liệu nội dung để kết luận an toàn."
    }
  }

  return {
    key: "link",
    labelVi: "Link / Nền tảng",
    provided,
    maskedValueVi,
    riskLevel,
    badgeLabelVi:
      isVerifiedGiveDbCampaign && riskLevel === "low"
        ? "Đã xác minh trên Give.vn"
        : badgeLabelForItemRisk(riskLevel, provided),
    reasonVi,
  }
}

function buildBankItemRow(
  report: BreakdownReportInput,
  allSignals: readonly RiskSignal[],
  context?: DonorRiskBreakdownContext
): ItemRiskRow {
  const bankSignals = allSignals.filter((s) => s.pillar === "bank_account")
  const bankVerdicts = report.dosafe.verdicts.filter((v) => v.entityType.trim().toLowerCase() === "bank_account")
  const provided =
    report.pillars.bank_account.checked ||
    bankSignals.length > 0 ||
    bankVerdicts.length > 0 ||
    Boolean(context?.accountNumber?.trim() || context?.accountName?.trim() || context?.bankLabelVi?.trim())

  let maskedValueVi = "Chưa cung cấp"
  if (provided) {
    const bankLabel = context?.bankLabelVi?.trim() ? scrubPiiForDisplay(context.bankLabelVi, 40) : ""
    if (context?.accountNumber?.trim()) {
      const maskedAcct = maskBankAccountForDisplay(context.accountNumber)
      maskedValueVi = bankLabel ? `${bankLabel} · ${maskedAcct}` : maskedAcct
    } else if (bankVerdicts[0]?.entityIdMasked) {
      maskedValueVi = scrubPiiForDisplay(bankVerdicts[0].entityIdMasked, 60)
    } else if (bankLabel) {
      maskedValueVi = `${bankLabel} · đã ẩn STK`
    } else {
      maskedValueVi = "Đã cung cấp (đã ẩn STK)"
    }
  }

  // Strictly aligned with traffic-light.ts POSITIVE_VERIFIED_SIGNAL_IDS:
  // only Give DB-verified dedicated accounts earn green "low"; DOSafe-clean alone stays honest "unverified".
  const verifiedDedicatedSignal = bankSignals.find(
    (s) => s.id === "bank-db-verified-dedicated" && s.severity === "pass"
  )
  const hasTrustedPositive = Boolean(verifiedDedicatedSignal)

  const riskLevel = derivePillarItemRiskLevel(
    provided,
    report.pillars.bank_account.score,
    bankSignals,
    bankVerdicts,
    hasTrustedPositive
  )

  const topSignal = highestSeveritySignal(bankSignals)
  let reasonVi = "Chưa cung cấp số tài khoản nhận tiền để đối chiếu."
  if (provided) {
    if (topSignal && (topSignal.severity === "flag" || topSignal.severity === "warn")) {
      reasonVi = toSingleLine(topSignal.titleVi)
    } else if (isElevatedItemRisk(riskLevel)) {
      reasonVi = verdictOrScoreFallbackReasonVi(bankVerdicts, riskLevel, "tài khoản nhận tiền")
    } else if (riskLevel === "low" && verifiedDedicatedSignal) {
      reasonVi = toSingleLine(verifiedDedicatedSignal.titleVi)
    } else if (riskLevel === "low" && topSignal) {
      reasonVi = toSingleLine(topSignal.titleVi)
    } else {
      reasonVi = "Chưa ghi nhận cảnh báo với tài khoản này, nhưng chưa có xác minh sở hữu trên Give."
    }
  }

  return {
    key: "bank_account",
    labelVi: "Tài khoản nhận tiền",
    provided,
    maskedValueVi,
    riskLevel,
    badgeLabelVi: badgeLabelForItemRisk(riskLevel, provided),
    reasonVi,
  }
}

function buildPhoneItemRow(
  report: BreakdownReportInput,
  allSignals: readonly RiskSignal[],
  context?: DonorRiskBreakdownContext
): ItemRiskRow {
  const phoneSignals = allSignals.filter((s) => s.pillar === "phone")
  const phoneVerdicts = report.dosafe.verdicts.filter((v) => v.entityType.trim().toLowerCase() === "phone")
  const provided =
    report.pillars.phone.checked ||
    phoneSignals.length > 0 ||
    phoneVerdicts.length > 0 ||
    Boolean(context?.phone?.trim())

  let maskedValueVi = "Chưa cung cấp"
  if (provided) {
    if (context?.phone?.trim()) {
      maskedValueVi = maskPhoneForDisplay(context.phone)
    } else if (phoneVerdicts[0]?.entityIdMasked) {
      maskedValueVi = scrubPiiForDisplay(phoneVerdicts[0].entityIdMasked, 60)
    } else {
      maskedValueVi = "Đã cung cấp (đã ẩn số)"
    }
  }

  const hasTrustedPositive =
    report.dosafe.status === "ok" &&
    phoneSignals.some((s) => s.id === "phone-valid-vn-carrier" && s.severity === "pass") &&
    phoneSignals.some((s) => s.id === "phone-dosafe-clean" && s.severity === "pass")

  const riskLevel = derivePillarItemRiskLevel(
    provided,
    report.pillars.phone.score,
    phoneSignals,
    phoneVerdicts,
    hasTrustedPositive
  )

  const topSignal = highestSeveritySignal(phoneSignals)
  let reasonVi = "Chưa cung cấp số điện thoại liên hệ."
  if (provided) {
    if (topSignal && (topSignal.severity === "flag" || topSignal.severity === "warn")) {
      reasonVi = toSingleLine(topSignal.titleVi)
    } else if (isElevatedItemRisk(riskLevel)) {
      reasonVi = verdictOrScoreFallbackReasonVi(phoneVerdicts, riskLevel, "số điện thoại")
    } else if (riskLevel === "low") {
      reasonVi = "Định dạng thuê bao di động Việt Nam hợp lệ và chưa ghi nhận cảnh báo cộng đồng."
    } else {
      reasonVi = "Chưa ghi nhận cảnh báo lừa đảo, nhưng cần xác nhận trực tiếp chủ thuê bao."
    }
  }

  return {
    key: "phone",
    labelVi: "Số điện thoại",
    provided,
    maskedValueVi,
    riskLevel,
    badgeLabelVi: badgeLabelForItemRisk(riskLevel, provided),
    reasonVi,
  }
}

function buildOrganizerItemRow(
  report: BreakdownReportInput,
  allSignals: readonly RiskSignal[],
  context?: DonorRiskBreakdownContext
): ItemRiskRow {
  const organizerSignals = allSignals.filter((s) => s.pillar === "organizer")
  const organizerVerdicts = report.dosafe.verdicts.filter((v) => v.entityType.trim().toLowerCase() === "organization")
  const provided =
    report.pillars.organizer.checked ||
    organizerSignals.length > 0 ||
    organizerVerdicts.length > 0 ||
    Boolean(context?.organizerName?.trim())
  const isVerifiedOnGive = organizerSignals.some((s) => s.id === "organizer-verified" && s.severity === "pass")

  let maskedValueVi = "Chưa cung cấp"
  if (provided) {
    if (context?.organizerName?.trim()) {
      maskedValueVi = maskOrganizerNameForDisplay(context.organizerName, isVerifiedOnGive)
    } else if (organizerVerdicts[0]?.entityIdMasked) {
      maskedValueVi = maskOrganizerNameForDisplay(organizerVerdicts[0].entityIdMasked, isVerifiedOnGive)
    } else {
      maskedValueVi = isVerifiedOnGive ? "Tổ chức/cá nhân đã xác minh trên Give" : "Đã cung cấp (chưa xác minh)"
    }
  }

  const riskLevel = derivePillarItemRiskLevel(
    provided,
    report.pillars.organizer.score,
    organizerSignals,
    organizerVerdicts,
    isVerifiedOnGive
  )

  const topSignal = highestSeveritySignal(organizerSignals)
  let reasonVi = "Chưa cung cấp tên hoặc hồ sơ người/tổ chức kêu gọi."
  if (provided) {
    if (topSignal && (topSignal.severity === "flag" || topSignal.severity === "warn")) {
      reasonVi = toSingleLine(topSignal.titleVi)
    } else if (isElevatedItemRisk(riskLevel)) {
      reasonVi = verdictOrScoreFallbackReasonVi(organizerVerdicts, riskLevel, "người hoặc tổ chức kêu gọi")
    } else if (isVerifiedOnGive) {
      reasonVi = "Người hoặc tổ chức kêu gọi đã hoàn tất xác minh danh tính trên Give."
    } else if (topSignal && topSignal.severity === "info") {
      reasonVi = toSingleLine(topSignal.titleVi)
    } else {
      reasonVi = "Chưa có xác minh danh tính pháp lý trên Give — cần đối chiếu MST hoặc giấy phép."
    }
  }

  return {
    key: "organizer",
    labelVi: "Người / Tổ chức kêu gọi",
    provided,
    maskedValueVi,
    riskLevel,
    badgeLabelVi: badgeLabelForItemRisk(riskLevel, provided),
    reasonVi,
  }
}

function buildContentItemRow(
  report: BreakdownReportInput,
  allSignals: readonly RiskSignal[],
  linkInspection: LinkInspectionSnapshot | null,
  context?: DonorRiskBreakdownContext
): ItemRiskRow {
  const allContentPillarSignals = allSignals.filter((s) => s.pillar === "campaign_content")
  const hasLinkSignalsInContentPillar = allContentPillarSignals.some(isLinkSignal)
  const hasRiskyLinkSignalsInContentPillar = allContentPillarSignals.some(
    (s) => isLinkSignal(s) && (s.severity === "warn" || s.severity === "flag")
  )
  const contentSignals = allContentPillarSignals.filter((s) => !isLinkSignal(s))

  const provided =
    contentSignals.length > 0 ||
    Boolean(context?.hasContent) ||
    linkInspection?.fetchStatus === "fetched" ||
    linkInspection?.fetchStatus === "oembed" ||
    (report.pillars.campaign_content.checked && !hasLinkSignalsInContentPillar)

  let maskedValueVi = "Chưa cung cấp"
  if (provided) {
    if (linkInspection?.pageTitle?.trim()) {
      maskedValueVi = toSingleLine(linkInspection.pageTitle, 64)
    } else {
      maskedValueVi = "Đã phân tích nội dung chiến dịch"
    }
  }

  // Require platform organizer verification alongside Decree 93 / milestone cues so an unverified
  // organizer's self-reported text alone can never earn a green "low" ("Tín hiệu ổn định") badge.
  const isVerifiedOnGive = allSignals.some((s) => s.id === "organizer-verified" && s.severity === "pass")
  const hasTrustedPositive =
    isVerifiedOnGive &&
    contentSignals.some(
      (s) =>
        s.severity === "pass" && (s.id === "content-decree93-cues-present" || s.id === "content-goal-milestone-aligned")
    )

  // When risky link signals exist without non-link flags, estimate the non-link content score
  // from non-link warn signals so stacked content warnings (e.g. 3 warns -> high) aren't downgraded
  // to medium while clean text with only a flagged link stays unverified.
  const hasNonLinkFlag = contentSignals.some((s) => s.severity === "flag")
  const nonLinkWarnCount = contentSignals.filter((s) => s.severity === "warn").length
  const effectiveContentScore =
    hasRiskyLinkSignalsInContentPillar && !hasNonLinkFlag
      ? Math.min(report.pillars.campaign_content.score, nonLinkWarnCount * 18)
      : report.pillars.campaign_content.score

  const riskLevel = derivePillarItemRiskLevel(provided, effectiveContentScore, contentSignals, [], hasTrustedPositive)

  const topSignal = highestSeveritySignal(contentSignals)
  let reasonVi = "Chưa có nội dung bài kêu gọi để rà soát dấu hiệu thúc giục hoặc minh bạch."
  if (provided) {
    if (topSignal && (topSignal.severity === "flag" || topSignal.severity === "warn")) {
      reasonVi = toSingleLine(topSignal.titleVi)
    } else if (isElevatedItemRisk(riskLevel)) {
      reasonVi = verdictOrScoreFallbackReasonVi([], riskLevel, "nội dung chiến dịch")
    } else if (riskLevel === "low" && topSignal) {
      reasonVi = toSingleLine(topSignal.titleVi)
    } else {
      reasonVi = "Chưa thấy mẫu ngôn từ lừa đảo rõ rệt, nhưng vẫn nên đối chiếu kế hoạch sao kê."
    }
  }

  return {
    key: "content",
    labelVi: "Nội dung & Minh bạch",
    provided,
    maskedValueVi,
    riskLevel,
    badgeLabelVi: badgeLabelForItemRisk(riskLevel, provided),
    reasonVi,
  }
}

// ---------------------------------------------------------------------------
// Block 4: Prioritized Actionable Suggestions (3–6 Deduplicated Items)
// ---------------------------------------------------------------------------

function buildSuggestions(
  report: BreakdownReportInput,
  allSignals: readonly RiskSignal[],
  linkInspection: LinkInspectionSnapshot | null
): string[] {
  const suggestions: string[] = []
  const seen = new Set<string>()
  const signalIds = new Set(allSignals.map((s) => s.id))

  const pushSuggestion = (raw: string) => {
    const clean = toSingleLine(raw, 220)
    const key = normalizeDedupKey(clean)
    if (!clean || !key || seen.has(key) || suggestions.length >= MAX_SUGGESTIONS) return
    seen.add(key)
    suggestions.push(clean)
  }

  // Priority 1: Critical deterministic & community red-flag actions
  const hasDosafeFlag = report.dosafe.verdicts.some(
    (v) => v.flagged || v.riskScore >= 75 || v.riskLevel === "high" || v.riskLevel === "critical"
  )
  if (hasDosafeFlag) {
    pushSuggestion(
      "Tạm dừng chuyển tiền ngay — thông tin này đang có cảnh báo rủi ro lừa đảo từ hệ thống cảnh báo cộng đồng."
    )
  }

  if (
    signalIds.has("consistency-org-personal-account-mismatch") ||
    signalIds.has("consistency-org-account-name-mismatch") ||
    signalIds.has("bank-holder-name-mismatch") ||
    signalIds.has("bank-name-mismatch")
  ) {
    pushSuggestion(
      "Liên hệ trực tiếp kênh chính thức của tổ chức để xác nhận số tài khoản trước khi chuyển vì tên chủ tài khoản không khớp."
    )
  }

  if (signalIds.has("consistency-give-impersonation-claim")) {
    pushSuggestion(
      "Truy cập trực tiếp give.vn để tìm chiến dịch thay vì tin bài đăng bên ngoài tự nhận được Give.vn bảo trợ."
    )
  }

  if (
    signalIds.has("content-offplatform-transfer-trap") ||
    signalIds.has("consistency-urgency-personal-no-statement")
  ) {
    pushSuggestion(
      "Không chuyển tiền gấp vào tài khoản hoặc ví cá nhân không có sao kê công khai; chỉ ủng hộ qua tài khoản chuyên biệt đã xác minh."
    )
  }

  // Priority 2: Link restriction & deterministic transparency gaps
  if (
    linkInspection?.fetchStatus === "login_wall" ||
    linkInspection?.fetchStatus === "blocked" ||
    linkInspection?.fetchStatus === "timeout" ||
    linkInspection?.fetchStatus === "error"
  ) {
    pushSuggestion(
      "Dán thêm nội dung bài đăng hoặc tải ảnh chụp màn hình để hệ thống phân tích trọn vẹn văn bản kêu gọi."
    )
  } else if (
    linkInspection?.truncated === true &&
    (linkInspection.fetchStatus === "fetched" || linkInspection.fetchStatus === "oembed")
  ) {
    pushSuggestion(
      "Trang nguồn dài hơn giới hạn đọc nhanh — hãy kiểm tra trực tiếp phần thông tin tài khoản và sao kê nằm phía dưới trang hoặc dán thêm văn bản nếu cần."
    )
  }

  if (
    signalIds.has("consistency-high-goal-missing-transparency") ||
    signalIds.has("content-high-goal-no-milestones") ||
    signalIds.has("content-decree93-cues-sparse")
  ) {
    pushSuggestion(
      "Yêu cầu công khai rõ đối tượng thụ hưởng, thời hạn tiếp nhận, các mốc giải ngân và kế hoạch sao kê trước khi đóng góp."
    )
  }

  if (signalIds.has("organizer-statement-stale")) {
    pushSuggestion("Kiểm tra bản sao kê ngân hàng mới nhất trước khi tiếp tục chuyển tiền ủng hộ.")
  }

  if (signalIds.has("organizer-unverified") || signalIds.has("organizer-pending-verification")) {
    pushSuggestion(
      "Kiểm tra danh tính pháp lý (MST, giấy phép hoạt động hoặc xác nhận chính quyền địa phương) của người kêu gọi."
    )
  }

  // Priority 3: AI recommended checks
  for (const check of report.ai.recommendedChecksVi) {
    pushSuggestion(check)
  }

  // Priority 4: Decree 93 gaps converted into actionable checks
  for (const gap of report.ai.decree93Gaps) {
    const trimmed = gap.trim()
    if (!trimmed) continue
    const formatted = /^(?:kiểm\s*tra|yêu\s*cầu|đối\s*chiếu|xác\s*nhận|hỏi\s*thêm|làm\s*rõ)/i.test(trimmed)
      ? trimmed
      : `Làm rõ thêm trước khi ủng hộ: ${trimmed}`
    pushSuggestion(formatted)
  }

  // Priority 5: Baseline donor safety checks so we always return at least 3–6 crisp recommendations
  for (const baseline of BASELINE_DONOR_SUGGESTIONS_VI) {
    if (suggestions.length >= MIN_SUGGESTIONS) break
    pushSuggestion(baseline)
  }

  return suggestions.slice(0, MAX_SUGGESTIONS)
}

// ---------------------------------------------------------------------------
// Public Entry Point
// ---------------------------------------------------------------------------

/**
 * Builds the 4-block client-safe Vietnamese Donor Risk Breakdown from any
 * `ScreeningReport` and optional link/consistency/input context.
 */
export function buildDonorRiskBreakdown(
  report: BreakdownReportInput,
  context?: DonorRiskBreakdownContext
): DonorRiskBreakdown {
  const rawLinkInspection = context?.linkInspection ?? report.linkInspection ?? null
  const rawAllSignals = collectAllSignals(report, context?.extraSignals)
  const isVerifiedOrg = rawAllSignals.some((s) => s.id === "organizer-verified" && s.severity === "pass")
  const personalNameMasks = buildSensitivePersonalNameMasks(report, context, isVerifiedOrg)

  // Always mask exact raw account (digits or alphanumeric like `DEMO-93-GIVE-2026`) and phone runs from `context`
  // regardless of any trailing currency suffix.
  const exactSecretMasks: Array<{ regex: RegExp; masked: string }> = []
  const rawAcctAlphaNum = context?.accountNumber?.replace(/[^A-Z0-9]/gi, "").toUpperCase() ?? ""
  if (rawAcctAlphaNum.length >= 6) {
    const flexibleAcct = rawAcctAlphaNum.split("").join("[\\s.–—-]{0,3}")
    exactSecretMasks.push({
      regex: new RegExp(`(?<![A-Z0-9*])${flexibleAcct}(?![A-Z0-9])`, "gi"),
      masked: maskBankAccountForDisplay(rawAcctAlphaNum),
    })
  }
  const rawPhoneDigits = context?.phone?.replace(/\D/g, "") ?? ""
  if (rawPhoneDigits.length >= 9) {
    const flexiblePhone = rawPhoneDigits.split("").join("[\\s.()–—-]{0,3}")
    exactSecretMasks.push({
      regex: new RegExp(`(?<![0-9*])${flexiblePhone}(?![0-9])`, "g"),
      masked: maskPhoneForDisplay(rawPhoneDigits),
    })
  }

  const hasDynamicMasks = personalNameMasks.length > 0 || exactSecretMasks.length > 0
  const maskNames = (text: string): string => {
    let out = personalNameMasks.length > 0 ? applySensitiveNameMasks(text, personalNameMasks) : text
    for (const secret of exactSecretMasks) {
      out = out.replace(secret.regex, secret.masked)
    }
    return out
  }

  // Apply personal name & exact-secret masks BEFORE builders run so values straddling any truncation
  // boundary or followed by currency words are completely masked before slicing.
  const allSignals: RiskSignal[] = !hasDynamicMasks
    ? rawAllSignals
    : rawAllSignals.map((signal) => ({
        ...signal,
        titleVi: maskNames(signal.titleVi),
        detailVi: maskNames(signal.detailVi),
      }))

  const linkInspection: LinkInspectionSnapshot | null =
    rawLinkInspection && hasDynamicMasks
      ? {
          ...rawLinkInspection,
          ...(rawLinkInspection.pageTitle ? { pageTitle: maskNames(rawLinkInspection.pageTitle) } : {}),
          ...(rawLinkInspection.fetchNoteVi ? { fetchNoteVi: maskNames(rawLinkInspection.fetchNoteVi) } : {}),
        }
      : rawLinkInspection

  const maskedReport: BreakdownReportInput = !hasDynamicMasks
    ? report
    : {
        ...report,
        ...(report.completeness
          ? {
              completeness: {
                ...report.completeness,
                missingFactsVi: report.completeness.missingFactsVi.map(maskNames),
              },
            }
          : {}),
        dosafe: {
          ...report.dosafe,
          verdicts: report.dosafe.verdicts.map((v) => ({
            ...v,
            ...(v.summary ? { summary: maskNames(v.summary) } : {}),
          })),
        },
        ai: {
          ...report.ai,
          decree93Gaps: report.ai.decree93Gaps.map(maskNames),
          recommendedChecksVi: report.ai.recommendedChecksVi.map(maskNames),
          ...(report.ai.accuracyAssessmentVi
            ? { accuracyAssessmentVi: maskNames(report.ai.accuracyAssessmentVi) }
            : {}),
          ...(report.ai.scamIndicatorsVi ? { scamIndicatorsVi: report.ai.scamIndicatorsVi.map(maskNames) } : {}),
        },
      }

  const maskedContext: DonorRiskBreakdownContext | undefined =
    context && hasDynamicMasks
      ? {
          ...context,
          ...(context.completeness
            ? {
                completeness: {
                  ...context.completeness,
                  missingFactsVi: context.completeness.missingFactsVi.map(maskNames),
                },
              }
            : {}),
          ...(context.aiAccuracyAssessmentVi
            ? { aiAccuracyAssessmentVi: maskNames(context.aiAccuracyAssessmentVi) }
            : {}),
          ...(context.aiScamIndicatorsVi ? { aiScamIndicatorsVi: context.aiScamIndicatorsVi.map(maskNames) } : {}),
        }
      : context

  const accuracyOverview = buildAccuracyOverview(maskedReport, allSignals, linkInspection, maskedContext)
  const scamRedFlags = buildScamRedFlags(maskedReport, allSignals, maskedContext)
  const itemRisks: ItemRiskRow[] = [
    buildLinkItemRow(maskedReport, allSignals, linkInspection, maskedContext),
    buildBankItemRow(maskedReport, allSignals, maskedContext),
    buildPhoneItemRow(maskedReport, allSignals, maskedContext),
    buildOrganizerItemRow(maskedReport, allSignals, maskedContext),
    buildContentItemRow(maskedReport, allSignals, linkInspection, maskedContext),
  ]
  const suggestions = buildSuggestions(maskedReport, allSignals, linkInspection)

  return {
    accuracyOverview,
    scamRedFlags,
    itemRisks,
    suggestions,
  }
}
