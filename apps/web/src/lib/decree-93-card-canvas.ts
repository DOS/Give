import { sanitizeCampaignShareSlug, scrubCampaignShareTitle } from "./campaign-share-caption"
import { resolveCanvasSansFont, wrapCanvasLines } from "./canvas-cards"
import { csvFilenameSlug } from "./csv"
import {
  DECREE_93_CRITERIA,
  DECREE_93_PHASES,
  type Decree93ComplianceTier,
  type Decree93DateRangeEvaluation,
  type Decree93Evaluation,
  type Decree93OrganizerType,
  type Decree93PhaseId,
} from "./decree-93-checklist"
import { containsGvCode } from "./give-share-origin"
import { detectTextPiiKinds, INVISIBLE_CHARS_RE, stripUnlabeledCurrencyAmounts } from "./pii-guard"
import { maskStatementDescription } from "./statement-checker/privacy-masker"

/**
 * Pure view-model builder and 100% browser-local HTML5 Canvas 2D renderer for
 * the `/nghi-dinh-93` 1080×1080 PNG Decree 93 Readiness Proof Card ("Thẻ ảnh
 * tự rà soát Nghị định 93/2021", Give v114B, DOS/Give#1536).
 *
 * Strict invariants:
 * - Zero `server-only`, Node, Supabase, React, or AI SDK imports; zero network
 *   requests; 0 VND Vercel AI Gateway spend.
 * - Strict Decree 13/2023/NĐ-CP zero-PII & zero-`GV…` boundary: accepts ONLY
 *   `evaluation`, `organizerType`, optional `dateRange` status evaluation, and
 *   scrubbed `campaignTitle` (structurally excludes `organizerName`,
 *   `targetLocality`, and `bankAccountInfo` from Mẫu 1/2). Enforces fail-closed
 *   `detectTextPiiKinds === [] && !containsGvCode` on BOTH the drawn title and
 *   the exported `.png` filename (`give-nghi-dinh-93-<slug>.png`).
 * - Strict `#1208` & Decree 93/2021 legal neutrality: prints the explicit
 *   factual disclaimer ("Bảng tự rà soát tham khảo theo Nghị định 93/2021/NĐ-CP
 *   — không thay thế xác nhận pháp lý") with zero certification, government
 *   approval, or tax deductibility claims, and zero banned internal/vendor jargon.
 * - Follows `DESIGN.md` semantic light palette, low corner radii, and Be
 *   Vietnam Pro typography via `resolveCanvasSansFont()`.
 */

export const DECREE_93_PROOF_CARD_SIZE = 1080 as const
export const DECREE_93_PROOF_CARD_TITLE_MAX = 110
export const DECREE_93_PROOF_CARD_DEFAULT_TITLE = "Tự rà soát minh bạch theo Nghị định 93/2021"
export const DECREE_93_PROOF_CARD_EYEBROW = "TỰ RÀ SOÁT NGHỊ ĐỊNH 93/2021"
export const DECREE_93_PROOF_CARD_FOOTER_URL = "give.vn/nghi-dinh-93"
export const DECREE_93_PROOF_CARD_FOOTER_LINE = "give.vn/nghi-dinh-93 · Tự rà soát miễn phí · 0% phí nền tảng"
export const DECREE_93_PROOF_CARD_FOOTER_SUBLINE = "100% tạo cục bộ trên trình duyệt · Give không giữ tiền"
export const DECREE_93_PROOF_CARD_DISCLAIMER =
  "Bảng tự rà soát tham khảo theo Nghị định 93/2021/NĐ-CP — không thay thế xác nhận pháp lý hay tư vấn luật chính thức. Ban tổ chức tự chịu trách nhiệm về tính trung thực của hồ sơ và chứng từ."

const MAX_RAW_TITLE_CHARS = 2000
const MAX_CHECKLIST_ITEMS = 100
const MAX_SAFE_CALENDAR_DAYS = 36500
const DEFAULT_FILENAME_SLUG = "tu-ra-soat"
const URL_RE = /https?:\/\/[^\s<>"')\]}]+/gi
const EXTRA_INVISIBLE_FILLERS_RE = /[\u115f\u1160\u17b4\u17b5\u2065\u206a-\u206f]/g
const MASK_PII_LABEL_PREFIX_SRC =
  "(?:(?<![\\p{L}0-9])(?:số\\s+tài\\s+khoản|so\\s+tai\\s+khoan|tài\\s+khoản|tai\\s+khoan|STK|số\\s*TK|so\\s*TK|TK|ACC|CCCD|CMND|SĐT|SDT|ĐTDĐ|DTDD|ĐT|DT|TEL|PHONE|Hotline|Zalo|Liên\\s+hệ|Lien\\s+he|LH|Email|Mail|mailto|VCB|Vietcombank|TCB|Techcombank|BIDV|MB\\s*Bank|ACB|VPBank|TPBank|VietinBank|Agribank|Sacombank)\\s*[:#.\\-=]?\\s*)?"
const DECREE_13_MASK_BRACKET_RE = new RegExp(
  `${MASK_PII_LABEL_PREFIX_SRC}\\[\\s*đã\\s+ẩn(?:\\s+[^\\]]{1,40})?\\s*\\]`,
  "giu"
)
const DECREE_13_MASKED_TAIL_RE = new RegExp(
  `${MASK_PII_LABEL_PREFIX_SRC}(?:(?<!\\d)\\d{2,4}[\\s.\\-\\u2010-\\u2015\\u2212]*)?(?:•|\\*){3,}[\\s.\\-\\u2010-\\u2015\\u2212]*\\d{2,6}(?!\\d)`,
  "giu"
)
const DIGIT_COMBINING_MARKS_RE = /(?<=\d)[\u0300-\u036f]+/gu
const PUNCT_BRIDGED_DIGITS_RE = /(?<!\d)\d+(?:[\s&;|':=~^%$#@!?*+./_,·\-\u2010-\u2015\u2212()[\]]{1,5}\d+)+/g
const NON_STANDARD_BRIDGE_RE = /[&;|':=~^%$#@!?*+]/
const BRIDGE_SAFE_DATE_RE =
  /(?<![\d/.-])(?:(?:0?[1-9]|[12]\d|3[01])[./-](?:0?[1-9]|1[0-2])[./-](?:19|20)\d{2}|(?:19|20)\d{2}[./-](?:0?[1-9]|1[0-2])[./-](?:0?[1-9]|[12]\d|3[01]))(?![\d/.-])/g
const BRIDGE_SAFE_GROUPED_VND_RE = /(?<![\d.,])[1-9]\d{0,2}(?:(?:\.\d{3}){2,}|(?:,\d{3}){2,})(?![\d.,])/g
const BRIDGE_UNLABELED_VND_RE =
  /(?<![\p{L}0-9.,/+])(?<![\p{L}0-9]-)([1-9]\d{8,11})[ \t]*(?:₫|(?:đồng|vn[dđ]|đ)(?![\p{L}0-9]))/giu
const BRIDGE_SAFE_YEAR_COUNT_RE = /^20\d{2}\s*[:&+]\s*(?:[1-9]\d{0,2}[.,]\d{3}|[1-9]\d{0,4})$/

const PHASE_ORDER: readonly Decree93PhaseId[] = ["before", "during", "after"]

const CANONICAL_PHASE_TOTALS: Record<Decree93PhaseId, number> = {
  before: DECREE_93_CRITERIA.filter((item) => item.phase === "before").length,
  during: DECREE_93_CRITERIA.filter((item) => item.phase === "during").length,
  after: DECREE_93_CRITERIA.filter((item) => item.phase === "after").length,
}

const CARD_PHASE_LABELS: Record<Decree93PhaseId, string> = {
  before: "Trước vận động",
  during: "Trong vận động",
  after: "Kết thúc & sao kê",
}

const CARD_PHASE_ARTICLES: Record<Decree93PhaseId, string> = {
  before: DECREE_93_PHASES.find((phase) => phase.id === "before")?.articleSummary ?? "Điều 17 NĐ 93/2021",
  during: DECREE_93_PHASES.find((phase) => phase.id === "during")?.articleSummary ?? "Điều 8, 9, 17 & 19 NĐ 93/2021",
  after: DECREE_93_PHASES.find((phase) => phase.id === "after")?.articleSummary ?? "Điều 18, 19 & 20 NĐ 93/2021",
}

/** DESIGN.md semantic light palette for crisp Zalo / Facebook 1080×1080 export cards. */
const CARD_COLORS = {
  bg: "#FFFFFF",
  surface: "#F7F8FA",
  border: "#E6E8EC",
  text: "#111318",
  muted: "#5B6270",
  primary: "#047857",
  primarySoft: "#ECFDF5",
  warning: "#B54708",
  warningSoft: "#FFFAEB",
  danger: "#B42318",
  dangerSoft: "#FEF3F2",
} as const

export type Decree93ProofCardPillTone = "brand" | "warning" | "danger" | "neutral"

export interface Decree93ProofCardPhaseBar {
  readonly id: Decree93PhaseId
  readonly label: string
  readonly articleSummary: string
  readonly completed: number
  readonly total: number
  readonly percentage: number
  readonly progressText: string
}

export interface Decree93ProofCardWindowPill {
  readonly days: number
  readonly text: string
  readonly tone: Decree93ProofCardPillTone
}

export interface Decree93ProofCardInput {
  /** Live evaluation snapshot from `evaluateDecree93Checklist`. */
  readonly evaluation: Pick<Decree93Evaluation, "score" | "total" | "percentage" | "tier" | "phaseScores">
  /** Optional organizer classification (`Cá nhân` / `Tổ chức` / unspecified). */
  readonly organizerType?: Decree93OrganizerType | null
  /** Optional evaluated 90-day receiving-window status (never raw date input text). */
  readonly dateRange?: Decree93DateRangeEvaluation | null
  /**
   * Optional draft campaign title ONLY (never organizerName, targetLocality, or
   * bankAccountInfo from Mẫu 1/2). Scrubbed with fail-closed Decree 13 zero-PII
   * and zero-`GV…` guards.
   */
  readonly campaignTitle?: string | null
}

export interface Decree93ProofCardModel {
  readonly width: typeof DECREE_93_PROOF_CARD_SIZE
  readonly height: typeof DECREE_93_PROOF_CARD_SIZE
  readonly eyebrow: string
  readonly organizerType: Decree93OrganizerType
  readonly organizerTypeLabel: string
  readonly organizerTypeTone: Decree93ProofCardPillTone
  readonly campaignTitle: string
  readonly score: number
  readonly total: number
  readonly percentage: number
  readonly scoreSummaryText: string
  readonly tier: Decree93ComplianceTier
  readonly tierPillText: string
  readonly tierPillTone: Decree93ProofCardPillTone
  readonly receivingWindowPill: Decree93ProofCardWindowPill | null
  readonly phaseBars: readonly Decree93ProofCardPhaseBar[]
  readonly disclaimer: string
  readonly footerUrl: string
  readonly footerLine: string
  readonly footerSubline: string
}

function stripDecree13MaskArtifacts(raw: string): string {
  return raw.replace(DECREE_13_MASK_BRACKET_RE, " ").replace(DECREE_13_MASKED_TAIL_RE, " ")
}

function foldAsciiForGuard(raw: string): string {
  return raw
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[đĐ]/g, "d")
}

function stripPunctBridgedPiiDigits(raw: string): string {
  const shielded: string[] = []
  const stash = (token: string): string => {
    const idx = shielded.length
    shielded.push(token)
    return `\uE000${idx}\uE001`
  }
  const cleanRaw = raw.replace(/[\uE000\uE001]/g, " ")
  const protectedInput = cleanRaw
    .replace(BRIDGE_UNLABELED_VND_RE, (full, _digits: string, offset: number, source: string) => {
      const ctxStart = Math.max(0, offset - 64)
      const slice = source.slice(ctxStart, offset + full.length)
      return stripUnlabeledCurrencyAmounts(slice) !== slice ? stash(full) : full
    })
    .replace(BRIDGE_SAFE_DATE_RE, stash)
    .replace(BRIDGE_SAFE_GROUPED_VND_RE, stash)

  const stripped = protectedInput.replace(PUNCT_BRIDGED_DIGITS_RE, (match) => {
    if (!NON_STANDARD_BRIDGE_RE.test(match)) return match
    if (BRIDGE_SAFE_YEAR_COUNT_RE.test(match)) return match
    const parts = match.split(/\D+/).filter(Boolean)
    if (parts.length === 2 && parts.every((part) => /^20\d{2}$/.test(part))) {
      return match
    }
    const totalDigits = parts.reduce((sum, part) => sum + part.length, 0)
    return totalDigits >= 8 ? " " : match
  })

  return stripped.replace(/\uE000(\d+)\uE001/g, (_full, idxStr: string) => shielded[Number(idxStr)] ?? "")
}

function stripFoldedGvTokens(raw: string): string {
  return raw
    .split(/\s+/)
    .filter((token) => !containsGvCode(foldAsciiForGuard(token)))
    .join(" ")
    .trim()
}

function isSlugifiedTextPiiFree(text: string): boolean {
  const withoutBenignNumbers = stripUnlabeledCurrencyAmounts(text)
    .replace(BRIDGE_SAFE_DATE_RE, " x ")
    .replace(BRIDGE_SAFE_GROUPED_VND_RE, " x ")
  const folded = foldAsciiForGuard(withoutBenignNumbers)
  if (detectTextPiiKinds(folded).length > 0 || containsGvCode(folded)) return false
  // Validate <= 80-char hyphenated windows against sanitizeCampaignShareSlug
  // without ever splitting across a contiguous run of numeric parts (or a
  // preceding PII/GV token) so numbers straddling char 80 cannot evade checks.
  const fullSlug = folded
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
  if (!fullSlug) return true
  if (fullSlug.length <= 80) {
    return sanitizeCampaignShareSlug(fullSlug) !== null
  }
  const parts = fullSlug.split("-")
  const groups: string[] = []
  let i = 0
  while (i < parts.length) {
    const part = parts[i]!
    if (/^\d+$/.test(part)) {
      const numericRun = [part]
      while (i + 1 < parts.length && /^\d+$/.test(parts[i + 1]!)) {
        i += 1
        numericRun.push(parts[i]!)
      }
      groups.push(numericRun.join("-"))
    } else {
      groups.push(part)
    }
    i += 1
  }
  let chunk = ""
  for (const group of groups) {
    if (group.length > 80) return false
    const candidate = chunk ? `${chunk}-${group}` : group
    if (candidate.length <= 80) {
      chunk = candidate
    } else {
      if (sanitizeCampaignShareSlug(chunk) === null) return false
      chunk = group
    }
  }
  return chunk ? sanitizeCampaignShareSlug(chunk) !== null : true
}

/**
 * Scrubs accidental Decree 13 PII (phones, CCCD/CMND, bank accounts, emails,
 * pre-masked tokens like `0792****1234` / `0912 - **** - 678` / `••••678`,
 * punctuation-bridged digits, combining-mark-obfuscated digits), `GV…` codes
 * (including diacritic-obfuscated lookalikes), raw HTML angle brackets, URLs,
 * and internal vendor jargon from a draft campaign title before drawing it onto
 * the 1080×1080 PNG card or embedding it in a filename.
 *
 * Enforces a strict fail-closed `detectTextPiiKinds === [] && !containsGvCode`
 * and slug-sequence gate across both raw and diacritic-folded forms, returning
 * `""` when nothing safe remains.
 */
export function scrubDecree93CardTitle(rawTitle?: string | null): string {
  if (typeof rawTitle !== "string") return ""
  const preCleaned = stripPunctBridgedPiiDigits(
    stripDecree13MaskArtifacts(
      rawTitle
        .slice(0, MAX_RAW_TITLE_CHARS)
        .normalize("NFKC")
        .replace(INVISIBLE_CHARS_RE, "")
        .replace(EXTRA_INVISIBLE_FILLERS_RE, "")
        .replace(DIGIT_COMBINING_MARKS_RE, "")
        .replace(/["“”]/g, "")
        .replace(/[<>]/g, " ")
        .replace(URL_RE, " ")
    )
  ).trim()
  if (!preCleaned) return ""

  let scrubbed = scrubCampaignShareTitle(preCleaned, DECREE_93_PROOF_CARD_TITLE_MAX)
  if (!scrubbed) return ""

  const afterArtifactStrip = stripPunctBridgedPiiDigits(stripDecree13MaskArtifacts(scrubbed))
    .replace(/\s+/g, " ")
    .trim()
  if (afterArtifactStrip !== scrubbed) {
    scrubbed = scrubCampaignShareTitle(afterArtifactStrip, DECREE_93_PROOF_CARD_TITLE_MAX)
  }

  if (scrubbed && containsGvCode(foldAsciiForGuard(scrubbed))) {
    const withoutFoldedGv = stripFoldedGvTokens(scrubbed)
    scrubbed = withoutFoldedGv ? scrubCampaignShareTitle(withoutFoldedGv, DECREE_93_PROOF_CARD_TITLE_MAX) : ""
  }

  if (scrubbed && (detectTextPiiKinds(scrubbed).length > 0 || containsGvCode(scrubbed))) {
    const masked = stripDecree13MaskArtifacts(maskStatementDescription(scrubbed).masked)
    scrubbed = scrubCampaignShareTitle(masked, DECREE_93_PROOF_CARD_TITLE_MAX)
  }

  if (
    !scrubbed ||
    detectTextPiiKinds(scrubbed).length > 0 ||
    containsGvCode(scrubbed) ||
    !isSlugifiedTextPiiFree(scrubbed)
  ) {
    return ""
  }
  return scrubbed
}

function isFilenameSegmentClean(segment: string): boolean {
  const fullName = `give-nghi-dinh-93-${segment}.png`
  return (
    sanitizeCampaignShareSlug(segment) !== null &&
    detectTextPiiKinds(segment).length === 0 &&
    !containsGvCode(segment) &&
    detectTextPiiKinds(fullName).length === 0 &&
    !containsGvCode(fullName)
  )
}

/**
 * Builds a Decree-13-safe ASCII `.png` filename slug (`give-nghi-dinh-93-<slug>.png`,
 * dashes only, zero underscores, zero raw PII, zero `GV…` codes).
 */
export function buildDecree93ProofCardFilename(input?: { readonly campaignTitle?: string | null } | null): string {
  const cleanTitle = scrubDecree93CardTitle(input?.campaignTitle)
  if (!cleanTitle) {
    return `give-nghi-dinh-93-${DEFAULT_FILENAME_SLUG}.png`
  }
  const candidateSlug = csvFilenameSlug(cleanTitle, DEFAULT_FILENAME_SLUG)
  const safeSlug = isFilenameSegmentClean(candidateSlug) ? candidateSlug : DEFAULT_FILENAME_SLUG
  return `give-nghi-dinh-93-${safeSlug}.png`
}

function clampNonNegativeInt(value: unknown, max: number): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return 0
  return Math.max(0, Math.min(max, Math.trunc(value)))
}

function parseBoundedPositiveInt(value: unknown, fallback: number): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value <= 0 || value > MAX_CHECKLIST_ITEMS) {
    return fallback
  }
  return value
}

function sanitizeCalendarDays(value: unknown): number | null {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value <= 0 || value > MAX_SAFE_CALENDAR_DAYS) {
    return null
  }
  return value
}

function normalizeOrganizerType(raw?: Decree93OrganizerType | null): {
  readonly type: Decree93OrganizerType
  readonly label: string
  readonly tone: Decree93ProofCardPillTone
} {
  if (raw === "individual") {
    return { type: "individual", label: "Cá nhân", tone: "brand" }
  }
  if (raw === "article_6_organization") {
    return { type: "article_6_organization", label: "Tổ chức", tone: "brand" }
  }
  return { type: "unspecified", label: "Cá nhân / Tổ chức", tone: "neutral" }
}

function buildReceivingWindowPill(dateRange?: Decree93DateRangeEvaluation | null): Decree93ProofCardWindowPill | null {
  if (!dateRange) return null
  switch (dateRange.status) {
    case "article_8_within_90_days": {
      const days = sanitizeCalendarDays(dateRange.referenceDays)
      if (days === null) return null
      if (dateRange.measuredFromLaunchDate && dateRange.launchToEndDays === dateRange.referenceDays) {
        return {
          days,
          text: `Tính từ ngày phát động: ${days} ngày (≤ 90 ngày, Khoản 2 Điều 8)`,
          tone: "neutral",
        }
      }
      if (dateRange.launchAfterReceivingStart) {
        return {
          days,
          text: `Thời gian tiếp nhận: ${days} ngày (cần rà soát lại ngày phát động)`,
          tone: "neutral",
        }
      }
      return {
        days,
        text: `Thời gian tiếp nhận: ${days} ngày (chưa nhập ngày phát động, K2 Đ8)`,
        tone: "neutral",
      }
    }
    case "article_8_over_90_days": {
      const days = sanitizeCalendarDays(dateRange.referenceDays)
      if (days === null) return null
      const prefix =
        dateRange.measuredFromLaunchDate && dateRange.launchToEndDays === dateRange.referenceDays
          ? "Tính từ ngày phát động"
          : "Thời gian tiếp nhận"
      return {
        days,
        text: `${prefix}: ${days} ngày (> 90 ngày, xem Khoản 2 Điều 8)`,
        tone: "warning",
      }
    }
    case "article_8_exception_documented": {
      const days = sanitizeCalendarDays(dateRange.referenceDays)
      if (days === null) return null
      const prefix =
        dateRange.measuredFromLaunchDate && dateRange.launchToEndDays === dateRange.referenceDays
          ? "Tính từ ngày phát động"
          : "Thời gian tiếp nhận"
      return {
        days,
        text: `${prefix}: ${days} ngày (nêu căn cứ kéo dài Điều 8)`,
        tone: "neutral",
      }
    }
    case "advisory_individual": {
      const days = sanitizeCalendarDays(dateRange.days)
      if (days === null) return null
      const basisLabel =
        dateRange.campaignPurpose === "disaster_relief"
          ? "Cá nhân · Điều 17"
          : dateRange.campaignPurpose === "serious_illness"
            ? "Cá nhân · Điều 22–24"
            : dateRange.campaignPurpose === "other_charitable"
              ? "Cá nhân · tham khảo ngoài Điều 8/17"
              : "Cá nhân · tham khảo"
      return {
        days,
        text: `Thời gian tiếp nhận: ${days} ngày (${basisLabel})`,
        tone: "neutral",
      }
    }
    case "advisory_outside_article_8": {
      const days = sanitizeCalendarDays(dateRange.days)
      if (days === null) return null
      return {
        days,
        text: `Thời gian tiếp nhận: ${days} ngày (tham khảo ngoài Điều 8)`,
        tone: "neutral",
      }
    }
    case "advisory_unspecified": {
      const days = sanitizeCalendarDays(dateRange.days)
      if (days === null) return null
      return {
        days,
        text: `Thời gian tiếp nhận: ${days} ngày lịch (tham khảo)`,
        tone: "neutral",
      }
    }
    default:
      return null
  }
}

function buildPhaseBars(
  evaluation: Pick<Decree93Evaluation, "phaseScores"> | null | undefined
): readonly Decree93ProofCardPhaseBar[] {
  const byId = new Map<Decree93PhaseId, { completed: number; total: number }>()
  if (Array.isArray(evaluation?.phaseScores)) {
    for (const entry of evaluation.phaseScores) {
      const rawId: unknown = entry?.phase?.id
      if (rawId === "before" || rawId === "during" || rawId === "after") {
        const total = parseBoundedPositiveInt(entry.total, CANONICAL_PHASE_TOTALS[rawId])
        const completed = clampNonNegativeInt(entry.completed, total)
        byId.set(rawId, { completed, total })
      }
    }
  }

  return PHASE_ORDER.map((id) => {
    const counts = byId.get(id) ?? { completed: 0, total: CANONICAL_PHASE_TOTALS[id] }
    const percentage = counts.total === 0 ? 0 : Math.round((counts.completed / counts.total) * 100)
    return {
      id,
      label: CARD_PHASE_LABELS[id],
      articleSummary: CARD_PHASE_ARTICLES[id],
      completed: counts.completed,
      total: counts.total,
      percentage,
      progressText: `${counts.completed}/${counts.total} tiêu chí · ${percentage}%`,
    }
  })
}

function resolveTierSummary(
  score: number,
  total: number
): {
  readonly tier: Decree93ComplianceTier
  readonly pillText: string
  readonly pillTone: Decree93ProofCardPillTone
} {
  if (total > 0 && score >= total) {
    return {
      tier: "ready",
      pillText: "Hoàn tất đủ tiêu chí tự rà soát",
      pillTone: "brand",
    }
  }
  const partialThreshold = Math.ceil(total * 0.7)
  if (total > 0 && score >= partialThreshold) {
    return {
      tier: "partial",
      pillText: "Cần bổ sung trước vận động/giải ngân",
      pillTone: "warning",
    }
  }
  if (score > 0) {
    return {
      tier: "high_risk",
      pillText: "Nguy cơ thiếu hồ sơ cao",
      pillTone: "danger",
    }
  }
  return {
    tier: "high_risk",
    pillText: "Bắt đầu tự rà soát tham khảo",
    pillTone: "neutral",
  }
}

/**
 * Pure, deterministic view-model builder for the 1080×1080 Decree 93 Readiness
 * Proof Card. Never mutates inputs, ignores any undeclared Mẫu 1/2 PII fields,
 * and guarantees Decree-13 zero-PII / zero-`GV…` / `#1208`-neutral text across
 * every emitted field.
 */
export function buildDecree93ProofCardModel(input: Decree93ProofCardInput): Decree93ProofCardModel {
  const phaseBars = buildPhaseBars(input?.evaluation)
  const total = phaseBars.reduce((sum, phase) => sum + phase.total, 0)
  const score = phaseBars.reduce((sum, phase) => sum + phase.completed, 0)
  const percentage = total === 0 ? 0 : Math.round((score / total) * 100)
  const tierSummary = resolveTierSummary(score, total)
  const organizer = normalizeOrganizerType(input?.organizerType)
  const scrubbedTitle = scrubDecree93CardTitle(input?.campaignTitle)
  const campaignTitle = scrubbedTitle || DECREE_93_PROOF_CARD_DEFAULT_TITLE
  const receivingWindowPill = buildReceivingWindowPill(input?.dateRange)

  return {
    width: DECREE_93_PROOF_CARD_SIZE,
    height: DECREE_93_PROOF_CARD_SIZE,
    eyebrow: DECREE_93_PROOF_CARD_EYEBROW,
    organizerType: organizer.type,
    organizerTypeLabel: organizer.label,
    organizerTypeTone: organizer.tone,
    campaignTitle,
    score,
    total,
    percentage,
    scoreSummaryText: `${score}/${total} tiêu chí (${percentage}%)`,
    tier: tierSummary.tier,
    tierPillText: tierSummary.pillText,
    tierPillTone: tierSummary.pillTone,
    receivingWindowPill,
    phaseBars,
    disclaimer: DECREE_93_PROOF_CARD_DISCLAIMER,
    footerUrl: DECREE_93_PROOF_CARD_FOOTER_URL,
    footerLine: DECREE_93_PROOF_CARD_FOOTER_LINE,
    footerSubline: DECREE_93_PROOF_CARD_FOOTER_SUBLINE,
  }
}

function fillRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number,
  fill: string,
  stroke?: string,
  lineWidth = 2
) {
  const r = Math.max(0, Math.min(radius, width / 2, height / 2))
  ctx.beginPath()
  ctx.moveTo(x + r, y)
  ctx.lineTo(x + width - r, y)
  ctx.quadraticCurveTo(x + width, y, x + width, y + r)
  ctx.lineTo(x + width, y + height - r)
  ctx.quadraticCurveTo(x + width, y + height, x + width - r, y + height)
  ctx.lineTo(x + r, y + height)
  ctx.quadraticCurveTo(x, y + height, x, y + height - r)
  ctx.lineTo(x, y + r)
  ctx.quadraticCurveTo(x, y, x + r, y)
  ctx.closePath()
  ctx.fillStyle = fill
  ctx.fill()
  if (stroke) {
    ctx.strokeStyle = stroke
    ctx.lineWidth = lineWidth
    ctx.stroke()
  }
}

function resolvePillColors(tone: Decree93ProofCardPillTone): { bg: string; fg: string } {
  switch (tone) {
    case "brand":
      return { bg: CARD_COLORS.primarySoft, fg: CARD_COLORS.primary }
    case "warning":
      return { bg: CARD_COLORS.warningSoft, fg: CARD_COLORS.warning }
    case "danger":
      return { bg: CARD_COLORS.dangerSoft, fg: CARD_COLORS.danger }
    default:
      return { bg: CARD_COLORS.bg, fg: CARD_COLORS.muted }
  }
}

function resolveScoreColor(tone: Decree93ProofCardPillTone): string {
  switch (tone) {
    case "brand":
      return CARD_COLORS.primary
    case "warning":
      return CARD_COLORS.warning
    case "danger":
      return CARD_COLORS.danger
    default:
      return CARD_COLORS.text
  }
}

function drawBadge(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  options: {
    bg: string
    fg: string
    sansFont: string
    fontSize?: number
    height?: number
    padX?: number
    maxWidth?: number
  }
): number {
  const fontSize = options.fontSize ?? 22
  const height = options.height ?? 44
  const padX = options.padX ?? 18
  ctx.font = `700 ${fontSize}px ${options.sansFont}`
  const innerLimit = options.maxWidth ? Math.max(80, options.maxWidth - padX * 2) : null
  const safeText = innerLimit ? (wrapCanvasLines(ctx, text, innerLimit, 1)[0] ?? text) : text
  const measuredW = ctx.measureText(safeText).width
  const textWidth = innerLimit ? Math.min(measuredW, innerLimit) : measuredW
  const width = Math.ceil(textWidth + padX * 2)
  fillRoundedRect(ctx, x, y, width, height, 8, options.bg)
  ctx.fillStyle = options.fg
  ctx.textAlign = "left"
  ctx.textBaseline = "middle"
  ctx.fillText(safeText, x + padX, y + height / 2 + 1)
  return width
}

function drawRightAlignedPill(
  ctx: CanvasRenderingContext2D,
  text: string,
  rightEdge: number,
  y: number,
  options: {
    bg: string
    fg: string
    sansFont: string
    maxWidth: number
    fontSize?: number
    height?: number
    padX?: number
  }
) {
  const fontSize = options.fontSize ?? 18
  const height = options.height ?? 38
  const padX = options.padX ?? 14
  ctx.font = `700 ${fontSize}px ${options.sansFont}`
  const innerLimit = Math.max(80, options.maxWidth - padX * 2)
  const safeText = wrapCanvasLines(ctx, text, innerLimit, 1)[0] ?? text
  const textWidth = Math.min(ctx.measureText(safeText).width, innerLimit)
  const width = Math.ceil(textWidth + padX * 2)
  const x = rightEdge - width
  fillRoundedRect(ctx, x, y, width, height, 8, options.bg)
  ctx.fillStyle = options.fg
  ctx.textAlign = "left"
  ctx.textBaseline = "middle"
  ctx.fillText(safeText, x + padX, y + height / 2 + 1)
}

function drawGiveBrand(ctx: CanvasRenderingContext2D, rightEdge: number, y: number, sansFont: string) {
  ctx.font = `700 32px ${sansFont}`
  const labelWidth = ctx.measureText("Give").width
  const markSize = 42
  const gap = 12
  const startX = rightEdge - (markSize + gap + labelWidth)

  fillRoundedRect(ctx, startX, y, markSize, markSize, 8, CARD_COLORS.primary)
  ctx.fillStyle = "#FFFFFF"
  ctx.font = `700 26px ${sansFont}`
  ctx.textAlign = "center"
  ctx.textBaseline = "middle"
  ctx.fillText("G", startX + markSize / 2, y + markSize / 2 + 1)

  ctx.textAlign = "left"
  ctx.fillStyle = CARD_COLORS.text
  ctx.font = `700 32px ${sansFont}`
  ctx.fillText("Give", startX + markSize + gap, y + markSize / 2 + 1)
}

/**
 * Renders the crisp 1080×1080 Decree 93 Readiness Proof Card PNG onto `canvas`
 * using `DESIGN.md` semantic light colors, Be Vietnam Pro font resolution via
 * `resolveCanvasSansFont()`, and zero external network requests.
 *
 * Returns `true` when rendered successfully, or `false` if a 2D canvas context
 * is unavailable.
 */
export function renderDecree93ProofCardCanvas(canvas: HTMLCanvasElement, model: Decree93ProofCardModel): boolean {
  const size = DECREE_93_PROOF_CARD_SIZE
  canvas.width = size
  canvas.height = size
  const ctx = canvas.getContext("2d")
  if (!ctx) return false

  const sansFont = resolveCanvasSansFont()
  const padX = 72
  const contentW = size - padX * 2

  // 1. Clean white canvas + top brand rule
  ctx.fillStyle = CARD_COLORS.bg
  ctx.fillRect(0, 0, size, size)
  ctx.fillStyle = CARD_COLORS.primary
  ctx.fillRect(0, 0, size, 16)

  // 2. Header row: organizer type badge + eyebrow + Give wordmark
  const headerY = 52
  const orgColors =
    model.organizerTypeTone === "brand"
      ? { bg: CARD_COLORS.primarySoft, fg: CARD_COLORS.primary }
      : { bg: CARD_COLORS.surface, fg: CARD_COLORS.muted }
  const orgBadgeW = drawBadge(ctx, model.organizerTypeLabel, padX, headerY, {
    bg: orgColors.bg,
    fg: orgColors.fg,
    sansFont,
    fontSize: 20,
    height: 44,
    padX: 16,
  })
  drawBadge(ctx, model.eyebrow, padX + orgBadgeW + 12, headerY, {
    bg: CARD_COLORS.surface,
    fg: CARD_COLORS.muted,
    sansFont,
    fontSize: 18,
    height: 44,
    padX: 16,
  })
  drawGiveBrand(ctx, size - padX, headerY + 1, sansFont)

  // 3. Campaign title (max 2 lines)
  let cursorY = 124
  ctx.textAlign = "left"
  ctx.textBaseline = "top"
  ctx.font = `700 38px ${sansFont}`
  ctx.fillStyle = CARD_COLORS.text
  const titleLines = wrapCanvasLines(ctx, model.campaignTitle, contentW, 2)
  for (const line of titleLines) {
    ctx.fillText(line, padX, cursorY)
    cursorY += 48
  }

  // 4. Hero summary panel (score, percentage, tier pill, overall bar, optional 90-day pill)
  const summaryY = Math.max(cursorY + 20, 240)
  const summaryH = 224
  fillRoundedRect(ctx, padX, summaryY, contentW, summaryH, 12, CARD_COLORS.surface, CARD_COLORS.border, 2)

  const innerX = padX + 32
  const innerRight = padX + contentW - 32
  const innerW = contentW - 64

  ctx.textAlign = "left"
  ctx.textBaseline = "top"
  ctx.font = `600 18px ${sansFont}`
  ctx.fillStyle = CARD_COLORS.muted
  ctx.fillText("KẾT QUẢ TỰ RÀ SOÁT THAM KHẢO", innerX, summaryY + 28, innerW - 460 - 16)

  const tierColors = resolvePillColors(model.tierPillTone)
  drawRightAlignedPill(ctx, model.tierPillText, innerRight, summaryY + 20, {
    bg: tierColors.bg,
    fg: tierColors.fg,
    sansFont,
    maxWidth: 460,
    fontSize: 18,
    height: 38,
    padX: 14,
  })

  ctx.textAlign = "left"
  ctx.textBaseline = "top"
  ctx.font = `700 46px ${sansFont}`
  ctx.fillStyle = resolveScoreColor(model.tierPillTone)
  ctx.fillText(model.scoreSummaryText, innerX, summaryY + 70, innerW)

  // Overall progress bar
  const overallBarY = summaryY + 134
  const overallBarH = 16
  fillRoundedRect(ctx, innerX, overallBarY, innerW, overallBarH, 6, CARD_COLORS.border)
  const clampedPct = Math.max(0, Math.min(100, model.percentage))
  const overallFillW = Math.round((innerW * clampedPct) / 100)
  if (overallFillW > 0) {
    const overallFillColor =
      model.tierPillTone === "danger"
        ? CARD_COLORS.danger
        : model.tierPillTone === "warning"
          ? CARD_COLORS.warning
          : CARD_COLORS.primary
    fillRoundedRect(ctx, innerX, overallBarY, Math.max(12, overallFillW), overallBarH, 6, overallFillColor)
  }

  // Optional 90-day receiving-window pill (or calm reference metadata line)
  const metaRowY = summaryY + 166
  if (model.receivingWindowPill) {
    const windowColors = resolvePillColors(model.receivingWindowPill.tone)
    drawBadge(ctx, model.receivingWindowPill.text, innerX, metaRowY, {
      bg: windowColors.bg,
      fg: windowColors.fg,
      sansFont,
      fontSize: 18,
      height: 38,
      padX: 14,
      maxWidth: innerW,
    })
  } else {
    ctx.textAlign = "left"
    ctx.textBaseline = "top"
    ctx.font = `500 19px ${sansFont}`
    ctx.fillStyle = CARD_COLORS.muted
    ctx.fillText("3 giai đoạn trọng yếu · Điều 8, 9, 17, 18, 19 & 20 NĐ 93/2021", innerX, metaRowY + 8, innerW)
  }

  // 5. 3-phase progress bars
  const phaseSectionY = summaryY + summaryH + 34
  ctx.textAlign = "left"
  ctx.textBaseline = "top"
  ctx.font = `700 24px ${sansFont}`
  ctx.fillStyle = CARD_COLORS.text
  ctx.fillText("Tiến độ theo 3 giai đoạn Nghị định 93/2021", padX, phaseSectionY)

  ctx.textAlign = "right"
  ctx.font = `500 20px ${sansFont}`
  ctx.fillStyle = CARD_COLORS.muted
  ctx.fillText(`Tổng ${model.total} tiêu chí`, size - padX, phaseSectionY + 4)
  ctx.textAlign = "left"

  const barsTopY = phaseSectionY + 48
  const rowStep = 94
  const phaseBarH = 18

  model.phaseBars.forEach((phase, idx) => {
    const rowY = barsTopY + idx * rowStep
    const isComplete = phase.total > 0 && phase.completed >= phase.total
    const barFillColor = isComplete ? CARD_COLORS.primary : CARD_COLORS.warning

    ctx.textAlign = "left"
    ctx.textBaseline = "top"
    ctx.font = `700 22px ${sansFont}`
    ctx.fillStyle = CARD_COLORS.text
    ctx.fillText(`${idx + 1}. ${phase.label}`, padX, rowY, contentW * 0.42)

    ctx.font = `500 18px ${sansFont}`
    ctx.fillStyle = CARD_COLORS.muted
    ctx.fillText(phase.articleSummary, padX, rowY + 30, contentW * 0.56)

    ctx.textAlign = "right"
    ctx.font = `700 22px ${sansFont}`
    ctx.fillStyle = isComplete ? CARD_COLORS.primary : CARD_COLORS.text
    ctx.fillText(phase.progressText, size - padX, rowY, contentW * 0.44)
    ctx.textAlign = "left"

    const barY = rowY + 58
    fillRoundedRect(ctx, padX, barY, contentW, phaseBarH, 6, CARD_COLORS.border)
    const phasePct = Math.max(0, Math.min(100, phase.percentage))
    const fillW = Math.round((contentW * phasePct) / 100)
    if (fillW > 0) {
      fillRoundedRect(ctx, padX, barY, Math.max(12, fillW), phaseBarH, 6, barFillColor)
    }
  })

  // 6. Strict #1208 / Decree 93 neutral disclaimer band
  const noteY = 836
  const noteH = 104
  fillRoundedRect(ctx, padX, noteY, contentW, noteH, 10, CARD_COLORS.surface)
  ctx.textAlign = "left"
  ctx.textBaseline = "top"
  ctx.font = `500 18px ${sansFont}`
  ctx.fillStyle = CARD_COLORS.muted
  const noteLines = wrapCanvasLines(ctx, model.disclaimer, contentW - 48, 3)
  noteLines.forEach((line, idx) => {
    ctx.fillText(line, padX + 24, noteY + 14 + idx * 26)
  })

  // 7. Footer attribution band
  const footerDividerY = 968
  ctx.strokeStyle = CARD_COLORS.border
  ctx.lineWidth = 2
  ctx.beginPath()
  ctx.moveTo(padX, footerDividerY)
  ctx.lineTo(size - padX, footerDividerY)
  ctx.stroke()

  ctx.textAlign = "center"
  ctx.textBaseline = "top"
  ctx.font = `700 23px ${sansFont}`
  ctx.fillStyle = CARD_COLORS.primary
  ctx.fillText(model.footerLine, size / 2, footerDividerY + 22, contentW)

  ctx.font = `500 19px ${sansFont}`
  ctx.fillStyle = CARD_COLORS.muted
  ctx.fillText(model.footerSubline, size / 2, footerDividerY + 58, contentW)
  ctx.textAlign = "left"

  return true
}
