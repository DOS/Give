import { formatVndBigInt } from "./budget-planner"
import { drawQrMatrix, resolveCanvasSansFont, wrapCanvasLines } from "./canvas-cards"
import { CANONICAL_GIVE_SHARE_ORIGIN, containsGvCode, sanitizeGiveShareOrigin } from "./give-share-origin"
import { sanitizeOrganizerShareHandle, scrubOrganizerShareDisplayName } from "./organizer-share-caption"
import { detectTextPiiKinds, INVISIBLE_CHARS_RE } from "./pii-guard"
import { encodeQrMatrix, type QrMatrix } from "./viral-sharing"

/**
 * Pure view-model builder and 100% browser-local HTML5 Canvas 2D renderer for
 * the `/u/[handle]/report` 1080x1080 PNG Organizer Transparency Dossier Card
 * (Give v117D, DOS/Give#1570).
 *
 * Strict invariants:
 * - Zero `server-only`, Node, Supabase, React, or AI SDK imports; zero network
 *   requests; 0 VND Vercel AI Gateway spend.
 * - Strictly public-aggregate inputs: legal name, phone, email, user_id, raw
 *   bank account numbers, transfer memos, and `GV…` codes are excluded at the
 *   type level and screened at runtime.
 * - Decree 13/2023/NĐ-CP zero-PII & zero-`GV…` fail-closed gate across handle,
 *   display name, assembled copy, QR URL, and `.png` filename.
 * - Portfolio-level scorecard honesty:
 *   - Public campaign count, verified raised, disbursed, and explained %.
 *   - Hard `<= 99%` explained cap whenever any unexplained outflow remains, is
 *     malformed, or contradicts `totalExplainedOutVnd < totalDisbursedVnd`.
 *   - Discloses `isTruncated` scan caps and excluded non-VND campaigns.
 *   - NEVER fabricates `0 ₫` or `0%` when data is degraded, missing, malformed,
 *     empty, or entirely non-VND.
 * - Non-payment QR ONLY linking strictly to `<safeOrigin>/u/<handle>/report`
 *   (explicitly NOT VietQR).
 * - Strict `#1208` legal/tax neutrality, zero banned internal/vendor jargon,
 *   and zero U+2014 em-dashes in any rendered text or filename.
 */

export const ORGANIZER_DOSSIER_CARD_SIZE = 1080 as const
export const ORGANIZER_DOSSIER_CARD_DEFAULT_LIMIT = 1_000
export const ORGANIZER_DOSSIER_CARD_FILENAME_FALLBACK = "give-ho-so-minh-bach.png"
export const ORGANIZER_DOSSIER_CARD_DEFAULT_DISPLAY_NAME = "Người tổ chức trên Give"
export const ORGANIZER_DOSSIER_CARD_EYEBROW = "HỒ SƠ MINH BẠCH"
export const ORGANIZER_DOSSIER_CARD_QR_EYEBROW = "MÃ QR XÁC THỰC (KHÔNG PHẢI VIETQR)"
export const ORGANIZER_DOSSIER_CARD_QR_CAPTION = "Quét để mở hồ sơ minh bạch công khai, không phải mã chuyển tiền"
export const ORGANIZER_DOSSIER_CARD_PRIVACY_NOTE = "Ẩn dữ liệu cá nhân (Nghị định 13) & không kèm mã biên nhận riêng"
export const ORGANIZER_DOSSIER_CARD_DISCLAIMER =
  "Give không giữ tiền · 0% phí nền tảng. Tổng hợp từ sao kê công khai theo tinh thần Nghị định 93/2021/NĐ-CP; không phải kiểm toán độc lập, tư vấn pháp lý hay chứng từ thuế."
export const ORGANIZER_DOSSIER_CARD_FOOTER_SUBLINE = "Kiểm tra độ tin cậy tại give.vn/kiem-tra · Đối chiếu độc lập"

const DECIMAL_UINT_RE = /^\d{1,19}$/
const MAX_VND_BIGINT = 1_000_000_000_000_000_000n
const MAX_SAFE_COUNT = Number.MAX_SAFE_INTEGER
const VIETNAM_OFFSET_MS = 7 * 60 * 60 * 1000
const ISO_DATE_PATTERN =
  /^(\d{4})-(\d{2})-(\d{2})(?:[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}(?::?\d{2})?))?$/i
const COMPUTED_PERCENT_VALUE_RE = /^(?:100|[1-9]?\d)%$/
const ALLOWED_KIND_LABELS: ReadonlySet<string> = new Set(["Cá nhân", "Tổ chức"])

const FORBIDDEN_LEGAL_TAX_RE =
  /\b20\s*%|TT\s*96(?:\/2015)?|Thông tư\s*96|Thong tu\s*96|khấu trừ thuế chắc chắn|khau tru thue chac chan|miễn thuế|mien thue|hoàn thuế|hoan thue|chứng nhận chính thức|chung nhan chinh thuc|được cấp phép|duoc cap phep|đã được duyệt pháp lý|da duoc duyet phap ly/i
const FORBIDDEN_JARGON_RE =
  /\b(?:AI Gateway|zero-custody|all-or-nothing|append-only|BigInt|PKCE|Blob|localStorage|sessionStorage|DOSafe|NAPAS\d*|EMVCo|Supabase|Tingee|Vercel|Postgres|webhook|HMAC-SHA512|sub-merchant|Master Merchant)\b|gemini-|DOS\s*Claw|bốn mắt|bon mat|4\s*lớp|4\s*lop|Đăng nhập bằng DOS\.Me|Dang nhap bang DOS\.Me|0%\s*giữ\s*(?:hộ\s*)?tiền|0%\s*giu\s*(?:ho\s*)?tien/i
// Case-sensitive short acronyms evaluated only on unfolded system-authored copy
// so Vietnamese words/names like "Rằm" or "Bìn" never false-positive.
const FORBIDDEN_ACRONYM_RE = /\b(?:RAM|AER|BIN|PII)\b/

/** DESIGN.md semantic light palette aligned with `canvas-cards.ts`. */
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
} as const

export type OrganizerDossierAmountLike = bigint | number | string
export type OrganizerDossierCardTone = "brand" | "warning" | "neutral"
export type OrganizerDossierCardMode = "live" | "empty" | "unavailable"

/**
 * Strictly public-aggregate input accepted by `buildOrganizerDossierCardModel`.
 * Legal name, phone, email, user_id, bank account numbers, transfer memos, and
 * `GV…` receipt codes are excluded at the type level.
 */
export interface OrganizerDossierCardInput {
  readonly displayName: string
  readonly handle: string
  readonly isVerified?: boolean
  readonly kindLabel?: string | null
  readonly publicCampaignCount?: number | null
  readonly liveCampaignCount?: number | null
  readonly completedCampaignCount?: number | null
  readonly publishedImpactReportCount?: number | null
  readonly totalVerifiedRaisedVnd?: OrganizerDossierAmountLike | null
  readonly totalDisbursedVnd?: OrganizerDossierAmountLike | null
  readonly totalExplainedOutVnd?: OrganizerDossierAmountLike | null
  readonly totalUnexplainedOutCount?: number | null
  readonly totalUnexplainedOutVnd?: OrganizerDossierAmountLike | null
  readonly disbursementsExplainedPercent?: number | null
  readonly excludedNonVndCampaignCount?: number | null
  readonly missingTotalsCampaignCount?: number | null
  readonly isTruncated?: boolean
  readonly limit?: number | null
  readonly latestStatementAt?: string | null
  readonly generatedAt?: string | null
  readonly origin?: string | null
}

export interface OrganizerDossierCardMetric {
  readonly label: string
  readonly valueText: string
  readonly subText: string
  readonly tone: OrganizerDossierCardTone
}

export interface OrganizerDossierCardModel {
  readonly width: typeof ORGANIZER_DOSSIER_CARD_SIZE
  readonly height: typeof ORGANIZER_DOSSIER_CARD_SIZE
  readonly mode: OrganizerDossierCardMode
  readonly handle: string
  readonly displayName: string
  readonly isVerified: boolean
  readonly eyebrow: string
  readonly statusBadgeText: string
  readonly statusBadgeTone: OrganizerDossierCardTone
  readonly metaLine: string
  readonly metrics: readonly [
    OrganizerDossierCardMetric,
    OrganizerDossierCardMetric,
    OrganizerDossierCardMetric,
    OrganizerDossierCardMetric,
  ]
  readonly caveatLines: readonly string[]
  readonly canonicalReportUrl: string
  readonly shortReportUrl: string
  readonly qr: QrMatrix
  readonly qrEyebrow: string
  readonly qrCaption: string
  readonly privacyNote: string
  readonly disclaimerLine: string
  readonly footerLine: string
  readonly footerSubline: string
  readonly filename: string
}

function foldAsciiForGuard(raw: string): string {
  return raw
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[đĐ]/g, "d")
}

function normalizeEmDashes(raw: string): string {
  return raw
    .replace(/\s*\u2014\s*/g, " - ")
    .replace(/\s{2,}/g, " ")
    .trim()
}

function isSafeIdentityText(text: string): boolean {
  if (!text || text.includes("\u2014")) return false
  const cleaned = text.replace(INVISIBLE_CHARS_RE, "")
  const folded = foldAsciiForGuard(cleaned)
  if (detectTextPiiKinds(cleaned).length > 0 || detectTextPiiKinds(folded).length > 0) return false
  if (containsGvCode(cleaned) || containsGvCode(folded)) return false
  if (FORBIDDEN_LEGAL_TAX_RE.test(cleaned) || FORBIDDEN_LEGAL_TAX_RE.test(folded)) return false
  return true
}

function isSafeText(text: string, options?: { allowComputedPercent?: boolean }): boolean {
  if (!text || text.includes("\u2014")) return false
  const cleaned = text.replace(INVISIBLE_CHARS_RE, "")
  const folded = foldAsciiForGuard(cleaned)
  if (detectTextPiiKinds(cleaned).length > 0 || detectTextPiiKinds(folded).length > 0) return false
  if (containsGvCode(cleaned) || containsGvCode(folded)) return false
  if (FORBIDDEN_JARGON_RE.test(cleaned) || FORBIDDEN_JARGON_RE.test(folded)) return false
  if (FORBIDDEN_ACRONYM_RE.test(cleaned)) return false
  const isBareComputedPercent = options?.allowComputedPercent === true && COMPUTED_PERCENT_VALUE_RE.test(cleaned)
  if (!isBareComputedPercent && (FORBIDDEN_LEGAL_TAX_RE.test(cleaned) || FORBIDDEN_LEGAL_TAX_RE.test(folded))) {
    return false
  }
  return true
}

function isSafeHandleStrict(rawHandle: string | null | undefined): string | null {
  const safe = sanitizeOrganizerShareHandle(rawHandle)
  if (!safe) return null
  if (!isSafeIdentityText(safe)) return null
  return safe
}

function sanitizeDisplayName(rawName: string | null | undefined): string {
  if (typeof rawName !== "string") return ORGANIZER_DOSSIER_CARD_DEFAULT_DISPLAY_NAME
  const preCleaned = normalizeEmDashes(rawName.replace(INVISIBLE_CHARS_RE, ""))
  if (!preCleaned) return ORGANIZER_DOSSIER_CARD_DEFAULT_DISPLAY_NAME
  const scrubbed = normalizeEmDashes(scrubOrganizerShareDisplayName(preCleaned))
  if (!scrubbed || !isSafeIdentityText(scrubbed)) {
    return ORGANIZER_DOSSIER_CARD_DEFAULT_DISPLAY_NAME
  }
  return scrubbed
}

function sanitizeKindLabel(raw: string | null | undefined): string | null {
  if (typeof raw !== "string") return null
  const trimmed = raw.trim()
  return ALLOWED_KIND_LABELS.has(trimmed) ? trimmed : null
}

function parseNonNegativeBigIntOrNull(value: OrganizerDossierAmountLike | null | undefined): bigint | null {
  if (typeof value === "bigint") {
    return value >= 0n && value <= MAX_VND_BIGINT ? value : null
  }
  if (typeof value === "number") {
    return Number.isSafeInteger(value) && value >= 0 ? BigInt(value) : null
  }
  if (typeof value === "string") {
    const trimmed = value.trim()
    if (!DECIMAL_UINT_RE.test(trimmed)) return null
    const parsed = BigInt(trimmed)
    return parsed <= MAX_VND_BIGINT ? parsed : null
  }
  return null
}

function parseNonNegativeDisplayIntOrNull(value: number | null | undefined): number | null {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) return null
  return Math.min(MAX_SAFE_COUNT, Math.trunc(value))
}

function parsePositiveLimitOrNull(value: number | null | undefined): number | null {
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) return null
  return Math.min(MAX_SAFE_COUNT, Math.trunc(value))
}

function parsePositiveCeilCount(value: number | null | undefined): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) return 0
  return Math.min(MAX_SAFE_COUNT, Math.ceil(value))
}

function isMalformedNonNullishCount(value: number | null | undefined): boolean {
  if (value === null || value === undefined) return false
  return typeof value !== "number" || !Number.isFinite(value) || value < 0
}

function isMalformedNonNullishAmount(value: OrganizerDossierAmountLike | null | undefined): boolean {
  if (value === null || value === undefined) return false
  return parseNonNegativeBigIntOrNull(value) === null
}

function formatGroupedInt(value: number): string {
  return Math.trunc(value)
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, ".")
}

function formatCleanVndBigInt(amount: bigint): string {
  return formatVndBigInt(amount).replace(/\u00a0/g, " ")
}

/**
 * Formats a verified ISO-8601 timestamp as `DD/MM/YYYY` in Vietnam time (UTC+7)
 * using deterministic offset arithmetic. Returns `null` when missing or invalid.
 */
function formatVerifiedVietnamDate(value: string | null | undefined): string | null {
  if (typeof value !== "string") return null
  const trimmed = value.trim()
  if (!trimmed) return null
  const match = ISO_DATE_PATTERN.exec(trimmed)
  if (!match) return null
  const year = Number(match[1])
  const month = Number(match[2])
  const day = Number(match[3])
  const calendarDate = new Date(Date.UTC(year, month - 1, day))
  if (
    calendarDate.getUTCFullYear() !== year ||
    calendarDate.getUTCMonth() !== month - 1 ||
    calendarDate.getUTCDate() !== day
  ) {
    return null
  }
  const timestamp = Date.parse(trimmed)
  if (Number.isNaN(timestamp)) return null
  const vnDate = new Date(timestamp + VIETNAM_OFFSET_MS)
  const dd = String(vnDate.getUTCDate()).padStart(2, "0")
  const mm = String(vnDate.getUTCMonth() + 1).padStart(2, "0")
  const yyyy = String(vnDate.getUTCFullYear())
  return `${dd}/${mm}/${yyyy}`
}

function resolveExplainedPercent({
  disbursementsExplainedPercent,
  totalDisbursedVnd,
  totalExplainedOutVnd,
  totalUnexplainedOutVnd,
  hasMalformedDisbursed,
  hasMalformedExplainedOut,
  hasMalformedUnexplainedVnd,
  hasUnexplained,
  canFallbackToLedger,
}: {
  disbursementsExplainedPercent: number | null | undefined
  totalDisbursedVnd: bigint | null
  totalExplainedOutVnd: bigint | null
  totalUnexplainedOutVnd: bigint | null
  hasMalformedDisbursed: boolean
  hasMalformedExplainedOut: boolean
  hasMalformedUnexplainedVnd: boolean
  hasUnexplained: boolean
  canFallbackToLedger: boolean
}): number | null {
  if (
    disbursementsExplainedPercent === null ||
    totalDisbursedVnd === 0n ||
    hasMalformedDisbursed ||
    hasMalformedExplainedOut ||
    hasMalformedUnexplainedVnd
  ) {
    return null
  }

  let derivedExplained: bigint | null = null
  if (totalDisbursedVnd !== null && totalDisbursedVnd > 0n) {
    if (totalExplainedOutVnd !== null && totalUnexplainedOutVnd !== null) {
      const fromUnexplained =
        totalUnexplainedOutVnd >= totalDisbursedVnd ? 0n : totalDisbursedVnd - totalUnexplainedOutVnd
      const clampedExplained = totalExplainedOutVnd > totalDisbursedVnd ? totalDisbursedVnd : totalExplainedOutVnd
      derivedExplained = clampedExplained < fromUnexplained ? clampedExplained : fromUnexplained
    } else if (totalExplainedOutVnd !== null) {
      derivedExplained = totalExplainedOutVnd > totalDisbursedVnd ? totalDisbursedVnd : totalExplainedOutVnd
    } else if (totalUnexplainedOutVnd !== null) {
      derivedExplained = totalUnexplainedOutVnd >= totalDisbursedVnd ? 0n : totalDisbursedVnd - totalUnexplainedOutVnd
    }
  }

  const computedFromLedger =
    totalDisbursedVnd !== null && totalDisbursedVnd > 0n && derivedExplained !== null
      ? Number((derivedExplained * 100n) / totalDisbursedVnd)
      : null

  let rawPercent: number | null = null
  if (
    typeof disbursementsExplainedPercent === "number" &&
    Number.isFinite(disbursementsExplainedPercent) &&
    disbursementsExplainedPercent >= 0 &&
    disbursementsExplainedPercent <= 100
  ) {
    const callerPercent = Math.floor(disbursementsExplainedPercent)
    rawPercent = computedFromLedger !== null ? Math.min(callerPercent, computedFromLedger) : callerPercent
  } else if (disbursementsExplainedPercent === undefined && canFallbackToLedger && computedFromLedger !== null) {
    rawPercent = computedFromLedger
  }

  if (rawPercent === null) return null
  return hasUnexplained ? Math.min(99, Math.max(0, rawPercent)) : Math.min(100, Math.max(0, rawPercent))
}

/** Builds a Decree-13-safe, `GV…`-free PNG filename strictly from a validated organizer handle. */
export function buildOrganizerDossierCardFilename(handle?: string | null): string {
  const safeHandle = isSafeHandleStrict(handle)
  if (!safeHandle) return ORGANIZER_DOSSIER_CARD_FILENAME_FALLBACK
  const candidate = `give-ho-so-minh-bach-${safeHandle}.png`
  if (!isSafeIdentityText(safeHandle) || !isSafeIdentityText(candidate)) {
    return ORGANIZER_DOSSIER_CARD_FILENAME_FALLBACK
  }
  return candidate
}

function isModelSafe(model: OrganizerDossierCardModel): boolean {
  const stripUrlAndHandle = (text: string) =>
    text
      .replaceAll(model.canonicalReportUrl, CANONICAL_GIVE_SHARE_ORIGIN)
      .replaceAll(model.shortReportUrl, "give.vn")
      .replaceAll(`@${model.handle}`, "@to-chuc")

  const systemEntries: { text: string; allowComputedPercent?: boolean }[] = [
    { text: model.eyebrow },
    { text: model.statusBadgeText },
    { text: stripUrlAndHandle(model.metaLine) },
    ...model.metrics.flatMap((m, idx) => [
      { text: m.label },
      { text: m.valueText, allowComputedPercent: idx === 3 },
      { text: m.subText },
    ]),
    ...model.caveatLines.map((text) => ({ text })),
    { text: model.qrEyebrow },
    { text: model.qrCaption },
    { text: model.privacyNote },
    { text: model.disclaimerLine },
    { text: stripUrlAndHandle(model.footerLine) },
    { text: model.footerSubline },
  ]

  return (
    isSafeHandleStrict(model.handle) !== null &&
    isSafeIdentityText(model.displayName) &&
    isSafeIdentityText(model.filename) &&
    isSafeIdentityText(model.metaLine) &&
    systemEntries.every((entry) => isSafeText(entry.text, { allowComputedPercent: entry.allowComputedPercent }))
  )
}

/**
 * Builds the pure, deterministic, Decree-13-safe view model for the 1080x1080
 * Organizer Transparency Dossier Card PNG on `/u/[handle]/report`.
 *
 * Returns `null` (fail-closed) when `handle` is invalid/reserved/PII/`GV…`-tainted
 * or if assembled copy fails the Decree 13, `#1208` neutrality, jargon, or
 * zero-U+2014 gate.
 */
export function buildOrganizerDossierCardModel(input: OrganizerDossierCardInput): OrganizerDossierCardModel | null {
  if (!input) return null

  const safeHandle = isSafeHandleStrict(input.handle)
  if (!safeHandle) return null

  const safeOrigin = sanitizeGiveShareOrigin(input.origin)
  const canonicalReportUrl = `${safeOrigin}/u/${safeHandle}/report`
  const shortReportUrl = canonicalReportUrl.replace(/^https:\/\//, "")
  const displayName = sanitizeDisplayName(input.displayName)
  const isVerified = input.isVerified === true
  const kindLabel = sanitizeKindLabel(input.kindLabel)

  const publicCampaignCount = parseNonNegativeDisplayIntOrNull(input.publicCampaignCount)
  const hasMalformedCampaignCount = isMalformedNonNullishCount(input.publicCampaignCount)
  const liveCampaignCountRaw = parseNonNegativeDisplayIntOrNull(input.liveCampaignCount)
  const completedCampaignCountRaw = parseNonNegativeDisplayIntOrNull(input.completedCampaignCount)
  const publishedImpactReportCount = parseNonNegativeDisplayIntOrNull(input.publishedImpactReportCount)

  const safeLive =
    publicCampaignCount !== null && liveCampaignCountRaw !== null
      ? Math.min(publicCampaignCount, liveCampaignCountRaw)
      : null
  const safeCompleted =
    publicCampaignCount !== null && completedCampaignCountRaw !== null
      ? Math.min(Math.max(0, publicCampaignCount - (safeLive ?? 0)), completedCampaignCountRaw)
      : null

  const totalVerifiedRaisedVnd = parseNonNegativeBigIntOrNull(input.totalVerifiedRaisedVnd)
  const totalDisbursedVnd = parseNonNegativeBigIntOrNull(input.totalDisbursedVnd)
  const totalExplainedOutVnd = parseNonNegativeBigIntOrNull(input.totalExplainedOutVnd)
  const totalUnexplainedOutVnd = parseNonNegativeBigIntOrNull(input.totalUnexplainedOutVnd)

  const hasMalformedRaised = isMalformedNonNullishAmount(input.totalVerifiedRaisedVnd)
  const hasMalformedDisbursed = isMalformedNonNullishAmount(input.totalDisbursedVnd)
  const hasMalformedExplainedOut = isMalformedNonNullishAmount(input.totalExplainedOutVnd)
  const hasMalformedUnexplainedVnd = isMalformedNonNullishAmount(input.totalUnexplainedOutVnd)
  const hasMalformedUnexplainedCount = isMalformedNonNullishCount(input.totalUnexplainedOutCount)
  const hasMalformedExcludedNonVnd = isMalformedNonNullishCount(input.excludedNonVndCampaignCount)
  const hasMalformedMissingTotals = isMalformedNonNullishCount(input.missingTotalsCampaignCount)

  const hasAnyMalformed =
    hasMalformedCampaignCount ||
    hasMalformedRaised ||
    hasMalformedDisbursed ||
    hasMalformedExplainedOut ||
    hasMalformedUnexplainedVnd ||
    hasMalformedUnexplainedCount ||
    hasMalformedExcludedNonVnd ||
    hasMalformedMissingTotals

  const totalUnexplainedOutCount = parsePositiveCeilCount(input.totalUnexplainedOutCount)
  const isUnexplainedMissing = input.totalUnexplainedOutCount === undefined || input.totalUnexplainedOutCount === null
  const hasLedgerDelta =
    totalDisbursedVnd !== null &&
    totalDisbursedVnd > 0n &&
    ((totalExplainedOutVnd !== null && totalExplainedOutVnd < totalDisbursedVnd) ||
      (totalUnexplainedOutVnd !== null && totalUnexplainedOutVnd > 0n))
  const hasUncertainUnexplained =
    hasMalformedUnexplainedCount ||
    hasMalformedUnexplainedVnd ||
    hasMalformedExplainedOut ||
    (isUnexplainedMissing &&
      totalDisbursedVnd !== null &&
      totalDisbursedVnd > 0n &&
      totalUnexplainedOutVnd === null &&
      totalExplainedOutVnd === null)
  const hasUnexplained = totalUnexplainedOutCount > 0 || hasLedgerDelta || hasUncertainUnexplained
  const canFallbackToLedger = !hasMalformedUnexplainedCount && !hasMalformedUnexplainedVnd && !hasMalformedExplainedOut

  const excludedNonVndCampaignCount = parsePositiveCeilCount(input.excludedNonVndCampaignCount)
  const missingTotalsCampaignCount = parsePositiveCeilCount(input.missingTotalsCampaignCount)
  const allCampaignsNonVnd =
    publicCampaignCount !== null &&
    publicCampaignCount > 0 &&
    excludedNonVndCampaignCount >= publicCampaignCount &&
    (totalVerifiedRaisedVnd ?? 0n) === 0n &&
    (totalDisbursedVnd ?? 0n) === 0n
  const vndCandidateCount =
    publicCampaignCount !== null ? Math.max(0, publicCampaignCount - excludedNonVndCampaignCount) : 0
  const allVndMissingTotals =
    !allCampaignsNonVnd &&
    vndCandidateCount > 0 &&
    missingTotalsCampaignCount >= vndCandidateCount &&
    (totalVerifiedRaisedVnd ?? 0n) === 0n &&
    (totalDisbursedVnd ?? 0n) === 0n

  const isTruncated = input.isTruncated === true
  const limit = parsePositiveLimitOrNull(input.limit) ?? ORGANIZER_DOSSIER_CARD_DEFAULT_LIMIT

  const isUnavailable = publicCampaignCount === null
  const isEmpty =
    publicCampaignCount === 0 &&
    !hasAnyMalformed &&
    !hasUnexplained &&
    excludedNonVndCampaignCount === 0 &&
    missingTotalsCampaignCount === 0 &&
    !isTruncated &&
    (totalVerifiedRaisedVnd ?? 0n) === 0n &&
    (totalDisbursedVnd ?? 0n) === 0n

  const mode: OrganizerDossierCardMode = isUnavailable ? "unavailable" : isEmpty ? "empty" : "live"

  const explainedPercent =
    mode === "live" && !allCampaignsNonVnd && !allVndMissingTotals
      ? resolveExplainedPercent({
          disbursementsExplainedPercent: input.disbursementsExplainedPercent,
          totalDisbursedVnd,
          totalExplainedOutVnd,
          totalUnexplainedOutVnd,
          hasMalformedDisbursed,
          hasMalformedExplainedOut,
          hasMalformedUnexplainedVnd,
          hasUnexplained,
          canFallbackToLedger,
        })
      : null

  // Metric 1: Public campaigns
  let campaignsMetric: OrganizerDossierCardMetric
  if (publicCampaignCount === null) {
    campaignsMetric = {
      label: "CHIẾN DỊCH CÔNG KHAI",
      valueText: "Chưa có",
      subText: "Dữ liệu danh mục chưa sẵn sàng",
      tone: "neutral",
    }
  } else if (isEmpty) {
    campaignsMetric = {
      label: "CHIẾN DỊCH CÔNG KHAI",
      valueText: "0",
      subText: "Chưa có chiến dịch công khai",
      tone: "neutral",
    }
  } else {
    const breakdown: string[] = []
    if (safeLive !== null && safeLive > 0) breakdown.push(`${formatGroupedInt(safeLive)} đang gây quỹ`)
    if (safeCompleted !== null && safeCompleted > 0) breakdown.push(`${formatGroupedInt(safeCompleted)} hoàn thành`)
    const subFallback =
      publishedImpactReportCount !== null && publishedImpactReportCount > 0
        ? `${formatGroupedInt(publishedImpactReportCount)} báo cáo tổng kết`
        : "Đã công bố trên sổ cái công khai"
    campaignsMetric = {
      label: "CHIẾN DỊCH CÔNG KHAI",
      valueText: formatGroupedInt(publicCampaignCount),
      subText: breakdown.length > 0 ? breakdown.join(" · ") : subFallback,
      tone: "neutral",
    }
  }

  // Metric 2: Verified raised (NEVER fabricates `0 ₫` when degraded/missing/empty/non-VND)
  let raisedMetric: OrganizerDossierCardMetric
  if (allCampaignsNonVnd) {
    raisedMetric = {
      label: "TIỀN NHẬN QUA SAO KÊ",
      valueText: "Chưa có",
      subText: "Không cộng tổng ngoài VND",
      tone: "neutral",
    }
  } else if (allVndMissingTotals) {
    raisedMetric = {
      label: "TIỀN NHẬN QUA SAO KÊ",
      valueText: "Chưa có",
      subText: "Chưa có dữ liệu tổng hợp VND",
      tone: "neutral",
    }
  } else if (isEmpty) {
    raisedMetric = {
      label: "TIỀN NHẬN QUA SAO KÊ",
      valueText: "Chưa có",
      subText: "Chưa phát sinh chiến dịch VND",
      tone: "neutral",
    }
  } else if (isUnavailable || totalVerifiedRaisedVnd === null) {
    raisedMetric = {
      label: "TIỀN NHẬN QUA SAO KÊ",
      valueText: "Chưa có",
      subText: "Chưa có dữ liệu VND",
      tone: "neutral",
    }
  } else {
    raisedMetric = {
      label: "TIỀN NHẬN QUA SAO KÊ",
      valueText: formatCleanVndBigInt(totalVerifiedRaisedVnd),
      subText:
        totalVerifiedRaisedVnd === 0n ? "Chưa ghi nhận giao dịch vào VND" : "Tiền ủng hộ thực nhận (trừ khoản nạp bù)",
      tone: totalVerifiedRaisedVnd === 0n ? "neutral" : "brand",
    }
  }

  // Metric 3: Disbursed (NEVER fabricates `0 ₫` when degraded/missing/empty/non-VND)
  let disbursedMetric: OrganizerDossierCardMetric
  if (allCampaignsNonVnd) {
    disbursedMetric = {
      label: "ĐÃ GIẢI NGÂN (RÒNG)",
      valueText: "Chưa có",
      subText: "Không cộng tổng ngoài VND",
      tone: "neutral",
    }
  } else if (allVndMissingTotals) {
    disbursedMetric = {
      label: "ĐÃ GIẢI NGÂN (RÒNG)",
      valueText: "Chưa có",
      subText: "Chưa có dữ liệu tổng hợp VND",
      tone: "neutral",
    }
  } else if (isEmpty) {
    disbursedMetric = {
      label: "ĐÃ GIẢI NGÂN (RÒNG)",
      valueText: "Chưa có",
      subText: "Chưa phát sinh khoản chi",
      tone: "neutral",
    }
  } else if (isUnavailable || totalDisbursedVnd === null) {
    disbursedMetric = {
      label: "ĐÃ GIẢI NGÂN (RÒNG)",
      valueText: "Chưa có",
      subText: "Chưa có dữ liệu VND",
      tone: "neutral",
    }
  } else {
    disbursedMetric = {
      label: "ĐÃ GIẢI NGÂN (RÒNG)",
      valueText: formatCleanVndBigInt(totalDisbursedVnd),
      subText: totalDisbursedVnd === 0n ? "Chưa phát sinh khoản chi VND" : "Gồm chi đã giải trình và chưa giải trình",
      tone: "neutral",
    }
  }

  // Metric 4: Explained disbursement % (hard cap <= 99% when any unexplained outflow remains)
  let explainedMetric: OrganizerDossierCardMetric
  if (allCampaignsNonVnd || allVndMissingTotals) {
    explainedMetric = {
      label: "TỶ LỆ CHI ĐÃ GIẢI TRÌNH",
      valueText: "Chưa có",
      subText: "Xem trực tiếp trên hồ sơ công khai",
      tone: "neutral",
    }
  } else if (isEmpty) {
    explainedMetric = {
      label: "TỶ LỆ CHI ĐÃ GIẢI TRÌNH",
      valueText: "Chưa có",
      subText: "Chưa phát sinh khoản chi",
      tone: "neutral",
    }
  } else if (explainedPercent !== null) {
    const isFull = explainedPercent === 100 && !hasUnexplained
    explainedMetric = {
      label: "TỶ LỆ CHI ĐÃ GIẢI TRÌNH",
      valueText: `${explainedPercent}%`,
      subText:
        totalUnexplainedOutCount > 0
          ? `Còn ${formatGroupedInt(totalUnexplainedOutCount)} khoản chưa giải trình`
          : hasLedgerDelta || hasUncertainUnexplained
            ? "Có khoản chi cần đối chiếu thêm"
            : totalExplainedOutVnd !== null
              ? `Đã giải trình ${formatCleanVndBigInt(totalExplainedOutVnd)}`
              : "Theo sao kê đã giải trình công khai",
      tone: isFull ? "brand" : "warning",
    }
  } else if (totalDisbursedVnd === 0n && !hasMalformedDisbursed && !hasUnexplained) {
    explainedMetric = {
      label: "TỶ LỆ CHI ĐÃ GIẢI TRÌNH",
      valueText: "Chưa có",
      subText: "Chưa phát sinh khoản chi VND",
      tone: "neutral",
    }
  } else if (hasUnexplained) {
    explainedMetric = {
      label: "TỶ LỆ CHI ĐÃ GIẢI TRÌNH",
      valueText: "Chưa có",
      subText:
        totalUnexplainedOutCount > 0
          ? `Còn ${formatGroupedInt(totalUnexplainedOutCount)} khoản chưa giải trình`
          : "Cần đối chiếu trực tiếp trên hồ sơ",
      tone: "warning",
    }
  } else {
    explainedMetric = {
      label: "TỶ LỆ CHI ĐÃ GIẢI TRÌNH",
      valueText: "Chưa có",
      subText: "Xem trực tiếp trên hồ sơ công khai",
      tone: "neutral",
    }
  }

  // Honest scope caveat lines (ordered by disclosure priority: unexplained, truncated, missing totals, non-VND, degraded)
  const caveatLines: string[] = []
  if (totalUnexplainedOutCount > 0) {
    caveatLines.push(
      totalUnexplainedOutVnd !== null && totalUnexplainedOutVnd > 0n
        ? `Lưu ý: còn ${formatGroupedInt(totalUnexplainedOutCount)} khoản chi chưa giải trình (${formatCleanVndBigInt(totalUnexplainedOutVnd)}); tỷ lệ tối đa 99%.`
        : `Lưu ý: còn ${formatGroupedInt(totalUnexplainedOutCount)} khoản chi chưa giải trình công khai; tỷ lệ tối đa 99%.`
    )
  } else if (totalUnexplainedOutVnd !== null && totalUnexplainedOutVnd > 0n) {
    caveatLines.push(
      `Lưu ý: còn ${formatCleanVndBigInt(totalUnexplainedOutVnd)} tiền chi chưa giải trình; tỷ lệ tối đa 99%.`
    )
  } else if (hasLedgerDelta || hasUncertainUnexplained) {
    caveatLines.push("Lưu ý: có khoản chi chưa giải trình cần đối chiếu trực tiếp trên hồ sơ công khai.")
  }

  if (isTruncated) {
    caveatLines.push(
      `Phạm vi tổng hợp: mới tính ${formatGroupedInt(limit)} chiến dịch công khai gần nhất trên hệ thống.`
    )
  }

  if (missingTotalsCampaignCount > 0) {
    caveatLines.push(
      allVndMissingTotals
        ? `Lưu ý: ${formatGroupedInt(missingTotalsCampaignCount)} chiến dịch chưa có dữ liệu sổ cái VND; xem trực tiếp trên hồ sơ.`
        : `Lưu ý: tổng số liệu VND chưa gồm ${formatGroupedInt(missingTotalsCampaignCount)} chiến dịch thiếu dữ liệu sổ cái.`
    )
  }

  if (excludedNonVndCampaignCount > 0) {
    caveatLines.push(
      allCampaignsNonVnd
        ? `Lưu ý: ${formatGroupedInt(excludedNonVndCampaignCount)} chiến dịch dùng đơn vị ngoài VND không cộng vào tổng VND.`
        : `Lưu ý: tổng số liệu VND chưa gồm ${formatGroupedInt(excludedNonVndCampaignCount)} chiến dịch dùng đơn vị ngoài VND.`
    )
  } else if (hasMalformedExcludedNonVnd) {
    caveatLines.push("Lưu ý: danh mục có thể gồm chiến dịch dùng đơn vị ngoài VND không cộng vào tổng VND.")
  }

  if (isUnavailable || hasAnyMalformed) {
    caveatLines.push("Lưu ý: một phần số liệu đang tạm chưa sẵn sàng; xem trực tiếp trên hồ sơ trực tuyến.")
  }

  const metaParts: string[] = [`@${safeHandle}`]
  if (kindLabel) metaParts.push(kindLabel)
  if (publishedImpactReportCount !== null && publishedImpactReportCount > 0) {
    metaParts.push(`${formatGroupedInt(publishedImpactReportCount)} báo cáo tổng kết`)
  }
  const latestDate = formatVerifiedVietnamDate(input.latestStatementAt)
  const generatedDate = formatVerifiedVietnamDate(input.generatedAt)
  if (latestDate) {
    metaParts.push(`Sao kê ${latestDate}`)
  } else if (generatedDate) {
    metaParts.push(`Xuất ${generatedDate}`)
  }

  const statusBadgeTone: OrganizerDossierCardTone = hasUnexplained ? "warning" : isVerified ? "brand" : "neutral"
  const statusBadgeText = hasUnexplained
    ? "Cần đối chiếu khoản chi"
    : isVerified
      ? "Đã xác minh"
      : isUnavailable
        ? "Dữ liệu tạm thiếu"
        : "Hồ sơ công khai"

  const model: OrganizerDossierCardModel = {
    width: ORGANIZER_DOSSIER_CARD_SIZE,
    height: ORGANIZER_DOSSIER_CARD_SIZE,
    mode,
    handle: safeHandle,
    displayName,
    isVerified,
    eyebrow: ORGANIZER_DOSSIER_CARD_EYEBROW,
    statusBadgeText,
    statusBadgeTone,
    metaLine: metaParts.join(" · "),
    metrics: [campaignsMetric, raisedMetric, disbursedMetric, explainedMetric],
    caveatLines,
    canonicalReportUrl,
    shortReportUrl,
    qr: encodeQrMatrix(canonicalReportUrl),
    qrEyebrow: ORGANIZER_DOSSIER_CARD_QR_EYEBROW,
    qrCaption: ORGANIZER_DOSSIER_CARD_QR_CAPTION,
    privacyNote: ORGANIZER_DOSSIER_CARD_PRIVACY_NOTE,
    disclaimerLine: ORGANIZER_DOSSIER_CARD_DISCLAIMER,
    footerLine: `${shortReportUrl} · Hồ sơ minh bạch công khai`,
    footerSubline: ORGANIZER_DOSSIER_CARD_FOOTER_SUBLINE,
    filename: buildOrganizerDossierCardFilename(safeHandle),
  }

  return isModelSafe(model) ? model : null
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

function resolveToneColors(tone: OrganizerDossierCardTone): { bg: string; fg: string } {
  switch (tone) {
    case "brand":
      return { bg: CARD_COLORS.primarySoft, fg: CARD_COLORS.primary }
    case "warning":
      return { bg: CARD_COLORS.warningSoft, fg: CARD_COLORS.warning }
    default:
      return { bg: CARD_COLORS.surface, fg: CARD_COLORS.muted }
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
    fontSize?: number
    height?: number
    padX?: number
    maxWidth?: number
    sansFont: string
  }
): number {
  const fontSize = options.fontSize ?? 18
  const height = options.height ?? 38
  const padX = options.padX ?? 16
  ctx.font = `700 ${fontSize}px ${options.sansFont}`
  const maxTextWidth =
    options.maxWidth !== undefined ? Math.max(48, options.maxWidth - padX * 2) : Number.POSITIVE_INFINITY
  const safeText = options.maxWidth !== undefined ? (wrapCanvasLines(ctx, text, maxTextWidth, 1)[0] ?? text) : text
  const textWidth = Math.min(ctx.measureText(safeText).width, maxTextWidth)
  const width = Math.ceil(textWidth + padX * 2)
  fillRoundedRect(ctx, x, y, width, height, 6, options.bg)
  ctx.fillStyle = options.fg
  ctx.textAlign = "left"
  ctx.textBaseline = "middle"
  ctx.fillText(safeText, x + padX, y + height / 2 + 1, maxTextWidth)
  return width
}

function drawFittedSingleLine(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  maxWidth: number,
  sansFont: string,
  baseSize: number,
  minSize: number,
  weight: string,
  color: string
) {
  let size = baseSize
  while (size > minSize) {
    ctx.font = `${weight} ${size}px ${sansFont}`
    if (ctx.measureText(text).width <= maxWidth) break
    size -= 2
  }
  ctx.font = `${weight} ${size}px ${sansFont}`
  ctx.fillStyle = color
  const line = ctx.measureText(text).width <= maxWidth ? text : (wrapCanvasLines(ctx, text, maxWidth, 1)[0] ?? text)
  ctx.fillText(line, x, y)
}

function drawGiveBrand(ctx: CanvasRenderingContext2D, rightEdge: number, y: number, sansFont: string): number {
  ctx.font = `700 32px ${sansFont}`
  const labelWidth = ctx.measureText("Give").width
  const markSize = 42
  const gap = 12
  const startX = rightEdge - (markSize + gap + labelWidth)

  fillRoundedRect(ctx, startX, y, markSize, markSize, 8, CARD_COLORS.primary)
  ctx.fillStyle = CARD_COLORS.bg
  ctx.font = `700 26px ${sansFont}`
  ctx.textAlign = "center"
  ctx.textBaseline = "middle"
  ctx.fillText("G", startX + markSize / 2, y + markSize / 2 + 1)

  ctx.textAlign = "left"
  ctx.fillStyle = CARD_COLORS.text
  ctx.font = `700 32px ${sansFont}`
  ctx.fillText("Give", startX + markSize + gap, y + markSize / 2 + 1)
  return startX
}

/**
 * Renders the crisp 1080x1080 Organizer Transparency Dossier Card PNG onto
 * `canvas` using `DESIGN.md` semantic light colors, Be Vietnam Pro typography
 * via `resolveCanvasSansFont()`, and zero external network requests.
 *
 * Returns `false` if a 2D canvas context is unavailable.
 */
export function renderOrganizerDossierCardCanvas(canvas: HTMLCanvasElement, model: OrganizerDossierCardModel): boolean {
  const size = ORGANIZER_DOSSIER_CARD_SIZE
  canvas.width = size
  canvas.height = size
  const ctx = canvas.getContext("2d")
  if (!ctx) return false

  const sansFont = resolveCanvasSansFont()
  const padX = 64
  const contentW = size - padX * 2
  const topBarColor = model.statusBadgeTone === "warning" ? CARD_COLORS.warning : CARD_COLORS.primary

  // 1. White canvas + top brand rule
  ctx.fillStyle = CARD_COLORS.bg
  ctx.fillRect(0, 0, size, size)
  ctx.fillStyle = topBarColor
  ctx.fillRect(0, 0, size, 14)

  // 2. Header row: Give wordmark (collision bound) + eyebrow + status pill
  const headerY = 42
  const giveStartX = drawGiveBrand(ctx, size - padX, headerY, sansFont)
  const eyebrowW = drawBadge(ctx, model.eyebrow, padX, headerY + 2, {
    bg: CARD_COLORS.surface,
    fg: CARD_COLORS.muted,
    fontSize: 17,
    maxWidth: giveStartX - padX - 16,
    sansFont,
  })
  const statusX = padX + eyebrowW + 12
  const statusMaxW = giveStartX - 16 - statusX
  if (statusMaxW >= 96) {
    const statusColors = resolveToneColors(model.statusBadgeTone)
    drawBadge(ctx, model.statusBadgeText, statusX, headerY + 2, {
      bg: statusColors.bg,
      fg: statusColors.fg,
      fontSize: 17,
      maxWidth: statusMaxW,
      sansFont,
    })
  }

  // 3. Organizer display name (max 2 lines) + @handle / kind / freshness line
  let cursorY = 104
  ctx.textAlign = "left"
  ctx.textBaseline = "top"
  ctx.font = `700 40px ${sansFont}`
  ctx.fillStyle = CARD_COLORS.text
  const nameLines = wrapCanvasLines(ctx, model.displayName, contentW, 2)
  for (const line of nameLines) {
    ctx.fillText(line, padX, cursorY)
    cursorY += 48
  }

  cursorY += 6
  ctx.font = `500 20px ${sansFont}`
  ctx.fillStyle = CARD_COLORS.muted
  const metaLine = wrapCanvasLines(ctx, model.metaLine, contentW, 1)[0] ?? model.metaLine
  ctx.fillText(metaLine, padX, cursorY, contentW)

  // 4. 2x2 Portfolio Transparency Scorecard tiles
  const gridTopY = Math.max(cursorY + 38, 240)
  const colGap = 20
  const rowGap = 14
  const colW = Math.floor((contentW - colGap) / 2)
  const tileH = 132

  model.metrics.forEach((metric, index) => {
    const col = index % 2
    const row = Math.floor(index / 2)
    const x = padX + col * (colW + colGap)
    const y = gridTopY + row * (tileH + rowGap)
    const toneColors = resolveToneColors(metric.tone)
    const fill = metric.tone === "neutral" ? CARD_COLORS.surface : toneColors.bg
    const stroke = metric.tone === "neutral" ? CARD_COLORS.border : undefined
    const labelColor = metric.tone === "neutral" ? CARD_COLORS.muted : toneColors.fg
    const valueColor = metric.tone === "neutral" ? CARD_COLORS.text : toneColors.fg

    fillRoundedRect(ctx, x, y, colW, tileH, 12, fill, stroke, 2)

    ctx.textAlign = "left"
    ctx.textBaseline = "top"
    ctx.font = `700 16px ${sansFont}`
    ctx.fillStyle = labelColor
    const labelText = wrapCanvasLines(ctx, metric.label, colW - 48, 1)[0] ?? metric.label
    ctx.fillText(labelText, x + 24, y + 16, colW - 48)

    drawFittedSingleLine(ctx, metric.valueText, x + 24, y + 42, colW - 48, sansFont, 36, 18, "700", valueColor)

    ctx.font = `500 15px ${sansFont}`
    ctx.fillStyle = metric.tone === "warning" ? CARD_COLORS.warning : CARD_COLORS.muted
    const subLines = wrapCanvasLines(ctx, metric.subText, colW - 48, 2)
    subLines.forEach((line, lineIdx) => {
      ctx.fillText(line, x + 24, y + 84 + lineIdx * 19, colW - 48)
    })
  })

  const gridBottomY = gridTopY + tileH * 2 + rowGap

  // 5. Optional honest scope caveat banner (unexplained / truncated / missing totals / non-VND / degraded)
  const noteY = 846
  const noteH = 98
  const qrPanelH = model.caveatLines.length > 0 ? 196 : 212
  const qrPanelY = noteY - 16 - qrPanelH

  if (model.caveatLines.length > 0) {
    const caveatTopY = gridBottomY + 10
    const caveatAvailH = qrPanelY - 10 - caveatTopY
    if (caveatAvailH >= 40) {
      const lineH = 20
      const padY = 10
      const maxLines = Math.max(1, Math.floor((caveatAvailH - padY * 2) / lineH))
      const wrappedCaveats: string[] = []
      let droppedCaveatCount = 0
      ctx.font = `500 15px ${sansFont}`
      for (let i = 0; i < model.caveatLines.length; i++) {
        const raw = model.caveatLines[i]!
        const remaining = maxLines - wrappedCaveats.length
        if (remaining <= 0) {
          droppedCaveatCount = model.caveatLines.length - i
          break
        }
        const maxLinesForItem = model.caveatLines.length > 1 ? 1 : Math.min(2, remaining)
        const lines = wrapCanvasLines(ctx, raw, contentW - 40, maxLinesForItem)
        wrappedCaveats.push(...lines.slice(0, remaining))
      }
      if (droppedCaveatCount > 0 && wrappedCaveats.length > 0) {
        wrappedCaveats[wrappedCaveats.length - 1] =
          `+${formatGroupedInt(droppedCaveatCount + 1)} lưu ý phạm vi khác; xem chi tiết trực tiếp trên hồ sơ.`
      }
      if (wrappedCaveats.length > 0) {
        const boxH = Math.min(caveatAvailH, wrappedCaveats.length * lineH + padY * 2)
        fillRoundedRect(ctx, padX, caveatTopY, contentW, boxH, 10, CARD_COLORS.warningSoft)
        ctx.fillStyle = CARD_COLORS.warning
        wrappedCaveats.forEach((line, idx) => {
          ctx.fillText(line, padX + 20, caveatTopY + padY + idx * lineH, contentW - 40)
        })
      }
    }
  }

  // 6. Non-payment QR Verification Panel
  fillRoundedRect(ctx, padX, qrPanelY, contentW, qrPanelH, 12, CARD_COLORS.surface, CARD_COLORS.border, 2)
  const qrSize = qrPanelH - 44
  const qrX = padX + 24
  const qrY = qrPanelY + Math.floor((qrPanelH - qrSize) / 2)
  fillRoundedRect(ctx, qrX - 8, qrY - 8, qrSize + 16, qrSize + 16, 8, CARD_COLORS.bg, CARD_COLORS.border, 2)
  drawQrMatrix(ctx, model.qr, qrX, qrY, qrSize)

  const qrTextX = qrX + qrSize + 34
  const qrTextW = padX + contentW - 24 - qrTextX
  ctx.textAlign = "left"
  ctx.textBaseline = "top"
  ctx.font = `700 16px ${sansFont}`
  ctx.fillStyle = CARD_COLORS.primary
  const qrEye = wrapCanvasLines(ctx, model.qrEyebrow, qrTextW, 1)[0] ?? model.qrEyebrow
  ctx.fillText(qrEye, qrTextX, qrPanelY + 22)

  ctx.font = `700 22px ${sansFont}`
  ctx.fillStyle = CARD_COLORS.text
  const qrCapLines = wrapCanvasLines(ctx, model.qrCaption, qrTextW, 2)
  qrCapLines.forEach((line, idx) => {
    ctx.fillText(line, qrTextX, qrPanelY + 50 + idx * 28)
  })

  drawFittedSingleLine(
    ctx,
    model.shortReportUrl,
    qrTextX,
    qrPanelY + 118,
    qrTextW,
    sansFont,
    18,
    12,
    "600",
    CARD_COLORS.primary
  )

  ctx.font = `500 16px ${sansFont}`
  ctx.fillStyle = CARD_COLORS.muted
  const privacyLine = wrapCanvasLines(ctx, model.privacyNote, qrTextW, 1)[0] ?? model.privacyNote
  ctx.fillText(privacyLine, qrTextX, qrPanelY + 150)

  // 7. #1208-neutral & Decree 13 disclaimer strip
  fillRoundedRect(ctx, padX, noteY, contentW, noteH, 8, CARD_COLORS.surface)
  ctx.font = `500 17px ${sansFont}`
  ctx.fillStyle = CARD_COLORS.muted
  const disclaimerLines = wrapCanvasLines(ctx, model.disclaimerLine, contentW - 48, 3)
  const disclaimerTop = noteY + Math.max(12, Math.floor((noteH - disclaimerLines.length * 24) / 2))
  disclaimerLines.forEach((line, idx) => {
    ctx.fillText(line, padX + 24, disclaimerTop + idx * 24, contentW - 48)
  })

  // 8. Footer growth & trust bar
  const footerY = 964
  const footerH = size - footerY
  ctx.fillStyle = CARD_COLORS.primary
  ctx.fillRect(0, footerY, size, footerH)
  ctx.textAlign = "center"
  ctx.textBaseline = "top"
  drawFittedSingleLine(ctx, model.footerLine, size / 2, footerY + 26, contentW, sansFont, 24, 16, "700", CARD_COLORS.bg)
  ctx.font = `500 18px ${sansFont}`
  ctx.fillStyle = CARD_COLORS.primarySoft
  ctx.fillText(model.footerSubline, size / 2, footerY + 66, contentW)
  ctx.textAlign = "left"

  return true
}
