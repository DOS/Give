import { maskDecree13Text } from "@/components/campaign/PrintVerificationHeader"

import { scrubCampaignShareTitle } from "./campaign-share-caption"
import {
  DECREE_93_CRITERIA,
  DECREE_93_PHASES,
  type Decree93Evaluation,
  type Decree93PhaseId,
} from "./decree-93-checklist"
import { CANONICAL_GIVE_SHARE_ORIGIN, containsGvCode, sanitizeGiveShareOrigin } from "./give-share-origin"
import { detectTextPiiKinds, INVISIBLE_CHARS_RE } from "./pii-guard"

/**
 * Pure, client-safe & SSR-safe builder for the 1-click Decree 93 Transparency
 * Readiness Pledge Caption on `/nghi-dinh-93` (Give v112D, DOS/Give#1516).
 *
 * Security, Decree 13/2023 zero-PII, `#1208` legal neutrality & zero-spend invariants:
 * - 100% browser-local & SSR-safe: zero `server-only`, Node, Supabase, or AI
 *   SDK imports; zero network calls; 0 VND Vercel AI Gateway spend.
 * - Strict type boundary: accepts ONLY live `Decree93Evaluation` (`score`,
 *   `total`, `phaseScores`), an optional draft `campaignTitle`, and an optional
 *   `origin`. Organizer name, phone, bank account number, and target address
 *   from Mẫu 1/2 inputs are excluded at the type level and never read.
 * - Strict Decree 13/2023 zero-PII scrubbing: runs `scrubCampaignShareTitle`
 *   first on intact compound tokens (preserving benign VND amounts and year
 *   ranges while scrubbing typographic-dash, bracketed, slash, quote-split,
 *   and emoji-bridged PII), applies `maskDecree13Text` + artifact stripping as
 *   a defense-in-depth fallback if any residual PII or `GV…` code remains, and
 *   enforces a fail-closed `detectTextPiiKinds(caption).length === 0 && !containsGvCode(caption)`
 *   gate on every emitted caption.
 * - Strict `#1208` & Decree 93 legal neutrality: explicitly states
 *   "tự rà soát tham khảo theo Nghị định 93/2021/NĐ-CP", never claims legal
 *   certification or government approval, and clarifies that it does not
 *   replace formal legal advice.
 * - Plain Vietnamese only: zero internal/vendor jargon and zero tax claims.
 */

export const DECREE_93_SHARE_CANONICAL_ORIGIN = CANONICAL_GIVE_SHARE_ORIGIN
export const DECREE_93_SHARE_PATH = "/nghi-dinh-93"
export const DECREE_93_SHARE_CHECKER_PATH = "/kiem-tra"
export const DECREE_93_SHARE_COPY_LABEL = "Chép cam kết minh bạch cho Zalo / FB"
export const DECREE_93_SHARE_TOAST_LABEL = "cam kết tự rà soát Nghị định 93 cho Zalo / Facebook"
export const DECREE_93_SHARE_TITLE_MAX = 120

const MAX_RAW_TITLE_CHARS = 2000
const MAX_CHECKLIST_ITEMS = 100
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

const CANONICAL_TOTAL = DECREE_93_CRITERIA.length
const CANONICAL_PHASE_TOTALS: Record<Decree93PhaseId, number> = {
  before: DECREE_93_CRITERIA.filter((item) => item.phase === "before").length,
  during: DECREE_93_CRITERIA.filter((item) => item.phase === "during").length,
  after: DECREE_93_CRITERIA.filter((item) => item.phase === "after").length,
}

const PHASE_SHORT_LABELS: Record<Decree93PhaseId, string> = {
  before: DECREE_93_PHASES.find((phase) => phase.id === "before")?.shortTitle ?? "Trước vận động",
  during: DECREE_93_PHASES.find((phase) => phase.id === "during")?.shortTitle ?? "Trong vận động",
  after: DECREE_93_PHASES.find((phase) => phase.id === "after")?.shortTitle ?? "Giải ngân & Công khai",
}

export interface Decree93ReadinessCaptionInput {
  /** Live evaluation snapshot from `evaluateDecree93Checklist`. */
  readonly evaluation: Pick<Decree93Evaluation, "score" | "total" | "phaseScores">
  /**
   * Optional draft campaign title only (never organizer name, phone, bank
   * account, or address). Scrubbed with zero-PII fail-closed checks.
   */
  readonly campaignTitle?: string | null
  /** Optional site origin; sanitized strictly via `sanitizeGiveShareOrigin`. */
  readonly origin?: string | null
}

interface NormalizedPhaseCounts {
  readonly completed: number
  readonly total: number
}

interface NormalizedEvaluationSnapshot {
  readonly score: number
  readonly total: number
  readonly phases: Record<Decree93PhaseId, NormalizedPhaseCounts> | null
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

function normalizeEvaluationSnapshot(
  evaluation: Pick<Decree93Evaluation, "score" | "total" | "phaseScores"> | null | undefined
): NormalizedEvaluationSnapshot {
  const phaseMap = new Map<Decree93PhaseId, NormalizedPhaseCounts>()
  const rawPhaseScores = evaluation?.phaseScores
  if (Array.isArray(rawPhaseScores)) {
    for (const entry of rawPhaseScores) {
      const rawId: unknown = entry?.phase?.id
      if (rawId === "before" || rawId === "during" || rawId === "after") {
        const phaseId: Decree93PhaseId = rawId
        const phaseTotal = parseBoundedPositiveInt(entry.total, CANONICAL_PHASE_TOTALS[phaseId])
        const phaseCompleted = clampNonNegativeInt(entry.completed, phaseTotal)
        phaseMap.set(phaseId, { completed: phaseCompleted, total: phaseTotal })
      }
    }
  }

  const before = phaseMap.get("before")
  const during = phaseMap.get("during")
  const after = phaseMap.get("after")

  if (before && during && after) {
    return {
      score: before.completed + during.completed + after.completed,
      total: before.total + during.total + after.total,
      phases: { before, during, after },
    }
  }

  const total = parseBoundedPositiveInt(evaluation?.total, CANONICAL_TOTAL)
  const score = clampNonNegativeInt(evaluation?.score, total)
  return {
    score,
    total,
    phases: null,
  }
}

function stripDecree13MaskArtifacts(raw: string): string {
  return raw.replace(DECREE_13_MASK_BRACKET_RE, " ").replace(DECREE_13_MASKED_TAIL_RE, " ")
}

/**
 * Sanitizes an origin strictly to `https://give.vn` (canonicalizing
 * `https://www.give.vn`) or a safe non-PII, non-`GV` `https://<subdomain>.give.vn`.
 */
export function sanitizeDecree93ShareOrigin(origin?: string | null): string {
  return sanitizeGiveShareOrigin(origin)
}

/**
 * Scrubs accidental Decree 13 PII (phones, CCCD/CMND, bank accounts, emails,
 * pre-masked tokens like `0792****1234` / `••••678`), `GV…` codes, URLs, and
 * internal/vendor jargon from an optional draft campaign title before embedding
 * it in a Zalo/Facebook transparency readiness pledge caption.
 *
 * Runs `scrubCampaignShareTitle` first on intact compound tokens so benign VND
 * amounts (`150000000 đồng`, `150.000.000 ₫`) and year/quantity phrases
 * (`2026-2027 500 suất`) stay readable while compound PII (`190345–6789012`,
 * `(028) 38225678`, `0912345🌱678`, `190345/6789012`) is removed whole, then
 * falls back to `maskDecree13Text` if any PII or `GV…` code still remains.
 */
export function scrubDecree93CaptionTitle(rawTitle?: string | null): string {
  if (typeof rawTitle !== "string") return ""
  const preCleaned = stripDecree13MaskArtifacts(
    rawTitle
      .slice(0, MAX_RAW_TITLE_CHARS)
      .normalize("NFKC")
      .replace(INVISIBLE_CHARS_RE, "")
      .replace(EXTRA_INVISIBLE_FILLERS_RE, "")
      .replace(URL_RE, " ")
  ).trim()
  if (!preCleaned) return ""

  let scrubbed = scrubCampaignShareTitle(preCleaned, DECREE_93_SHARE_TITLE_MAX)
  if (!scrubbed) return ""

  if (detectTextPiiKinds(scrubbed).length > 0 || containsGvCode(scrubbed)) {
    const masked = stripDecree13MaskArtifacts(maskDecree13Text(scrubbed))
    scrubbed = scrubCampaignShareTitle(masked, DECREE_93_SHARE_TITLE_MAX)
  }

  if (!scrubbed || detectTextPiiKinds(scrubbed).length > 0 || containsGvCode(scrubbed)) {
    return ""
  }
  return scrubbed
}

function assembleCaption(snapshot: NormalizedEvaluationSnapshot, cleanTitle: string, safeOrigin: string): string {
  const { score, total, phases } = snapshot
  const remaining = Math.max(0, total - score)
  const decree93Url = `${safeOrigin}${DECREE_93_SHARE_PATH}`
  const checkerUrl = `${safeOrigin}${DECREE_93_SHARE_CHECKER_PATH}`

  const phaseSummary = phases
    ? `${PHASE_SHORT_LABELS.before} ${phases.before.completed}/${phases.before.total} · ${PHASE_SHORT_LABELS.during} ${phases.during.completed}/${phases.during.total} · ${PHASE_SHORT_LABELS.after} ${phases.after.completed}/${phases.after.total}`
    : null

  const titleClause = cleanTitle ? ` cho "${cleanTitle}"` : ""

  let headline: string
  let phaseLine: string | null = null
  let commitmentLine: string

  if (score === 0) {
    headline = `Cam kết chuẩn bị minh bạch${titleClause}: đang bắt đầu tự rà soát tham khảo theo Nghị định 93/2021/NĐ-CP (0/${total} tiêu chí)`
    if (phaseSummary) {
      phaseLine = `Tiến độ 3 giai đoạn: ${phaseSummary}.`
    }
    commitmentLine =
      "Mục tiêu trước khi kêu gọi: mở tài khoản ngân hàng riêng, thông báo công khai và công bố đầy đủ sao kê thu-chi kèm chứng từ."
  } else if (score >= total) {
    headline = `Cam kết minh bạch${titleClause}: đã hoàn tất ${total}/${total} tiêu chí tự rà soát tham khảo theo Nghị định 93/2021/NĐ-CP`
    if (phaseSummary) {
      phaseLine = `Đủ cả 3 giai đoạn: ${phaseSummary}.`
    }
    commitmentLine =
      "Cam kết dùng tài khoản ngân hàng riêng, công khai đầy đủ sao kê đầu vào-đầu ra và lưu trữ chứng từ giải ngân để cộng đồng đối chiếu."
  } else {
    headline = `Cam kết minh bạch${titleClause}: đã tự rà soát ${score}/${total} tiêu chí tham khảo theo Nghị định 93/2021/NĐ-CP`
    if (phaseSummary) {
      phaseLine = `Tiến độ 3 giai đoạn: ${phaseSummary}.`
    }
    commitmentLine = `Đang tiếp tục hoàn thiện ${remaining}/${total} tiêu chí còn lại về tài khoản riêng, sao kê ngân hàng công khai và chứng từ giải ngân.`
  }

  return [
    headline,
    ...(phaseLine ? [phaseLine] : []),
    commitmentLine,
    "Lưu ý: Đây là kết quả tự rà soát tham khảo theo Nghị định 93/2021/NĐ-CP, không phải chứng nhận pháp lý hay xác nhận của cơ quan nhà nước và không thay thế tư vấn pháp lý chính thức.",
    `Tự rà soát miễn phí & tải mẫu công khai Điều 17/19 tại: ${decree93Url}`,
    `Kiểm tra độ tin cậy bài kêu gọi tại: ${checkerUrl}`,
  ].join("\n")
}

function isCaptionClean(caption: string): boolean {
  return detectTextPiiKinds(caption).length === 0 && !containsGvCode(caption)
}

/**
 * Builds a concise, Decree-13 zero-PII, legally neutral plain-Vietnamese
 * transparency readiness pledge caption for 1-click sharing into Zalo or
 * Facebook from `/nghi-dinh-93`.
 *
 * Handles `0/10` (starting), `1–9/10` (partial progress), and `10/10`
 * (completed self-check) cleanly and fails closed on PII / `GV…` checks.
 */
export function buildDecree93ReadinessCaption(input: Decree93ReadinessCaptionInput): string {
  const snapshot = normalizeEvaluationSnapshot(input?.evaluation)
  const safeOrigin = sanitizeDecree93ShareOrigin(input?.origin)
  const cleanTitle = scrubDecree93CaptionTitle(input?.campaignTitle)

  const candidate = assembleCaption(snapshot, cleanTitle, safeOrigin)
  if (isCaptionClean(candidate)) {
    return candidate
  }

  if (cleanTitle) {
    const withoutTitle = assembleCaption(snapshot, "", safeOrigin)
    if (isCaptionClean(withoutTitle)) {
      return withoutTitle
    }
  }

  const canonicalCandidate = assembleCaption(snapshot, "", DECREE_93_SHARE_CANONICAL_ORIGIN)
  if (isCaptionClean(canonicalCandidate)) {
    return canonicalCandidate
  }

  return assembleCaption({ score: 0, total: CANONICAL_TOTAL, phases: null }, "", DECREE_93_SHARE_CANONICAL_ORIGIN)
}
