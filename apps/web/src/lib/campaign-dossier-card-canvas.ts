import { formatVndBigInt } from "./budget-planner"
import { sanitizeCampaignShareSlug, scrubCampaignShareTitle } from "./campaign-share-caption"
import { drawQrMatrix, resolveCanvasSansFont, wrapCanvasLines } from "./canvas-cards"
import { CANONICAL_GIVE_SHARE_ORIGIN, containsGvCode, sanitizeGiveShareOrigin } from "./give-share-origin"
import { scrubOrganizerShareDisplayName, SPOOFED_VERIFIED_CLAIM_RE } from "./organizer-share-caption"
import { detectTextPiiKinds, INVISIBLE_CHARS_RE } from "./pii-guard"
import { encodeQrMatrix, type QrMatrix } from "./viral-sharing"

/**
 * Pure view-model builder and 100% browser-local HTML5 Canvas 2D renderer for
 * the `/chien-dich/[slug]/bao-cao` 1080x1080 PNG Decree 93 Campaign Dossier
 * Proof Card (Give v118D, DOS/Give#1579).
 *
 * Strict invariants:
 * - Zero `server-only`, Node, Supabase, React, or AI SDK imports; zero network
 *   requests; 0 VND Vercel AI Gateway spend.
 * - Strictly public-aggregate inputs: donor names, emails, phones, CCCD, raw
 *   bank account numbers, transfer memos, and `GV...` codes are excluded at
 *   the type level and screened at runtime.
 * - Exact `BigInt` VND separation across `paidVnd`, `disbursedVnd`,
 *   `refundedVnd`, `remainingVnd`, and `unexplainedOutCount`:
 *   - NEVER fabricates `0 ₫` or `0%` when data is degraded, missing,
 *     malformed, or declared in a non-VND currency.
 *   - Hard `<= 99%` cap on explained disbursement `%` whenever any unexplained
 *     outflow remains, contradicts the ledger, or its count is missing/invalid.
 *   - Surfaces interim status, non-VND campaigns, excluded non-VND rows, and
 *     reconciliation caveats explicitly.
 * - Non-payment QR ONLY pointing strictly to
 *   `<safeOrigin>/chien-dich/<slug>/bao-cao` (explicitly NOT VietQR).
 * - Decree 13/2023/NĐ-CP zero-PII & zero-`GV...` fail-closed gate, strict
 *   `#1208` legal/tax neutrality (checked on raw and ASCII-folded campaign
 *   title/organizer text), zero banned internal/vendor jargon, and zero U+2014
 *   em-dashes in any rendered text or filename.
 */

export const CAMPAIGN_DOSSIER_CARD_SIZE = 1080 as const
export const CAMPAIGN_DOSSIER_CARD_FILENAME_FALLBACK = "give-ho-so-nd93.png"
export const CAMPAIGN_DOSSIER_CARD_DEFAULT_TITLE = "Chiến dịch công khai trên Give.vn"
export const CAMPAIGN_DOSSIER_CARD_QR_EYEBROW = "MÃ QR XÁC THỰC (KHÔNG PHẢI VIETQR)"
export const CAMPAIGN_DOSSIER_CARD_QR_CAPTION = "Quét để mở hồ sơ công khai, không phải mã chuyển tiền"
export const CAMPAIGN_DOSSIER_CARD_PRIVACY_NOTE = "Ẩn dữ liệu cá nhân (Nghị định 13) & không kèm mã biên nhận riêng"
export const CAMPAIGN_DOSSIER_CARD_DISCLAIMER =
  "Give không giữ tiền · 0% phí nền tảng. Tổng hợp từ sao kê công khai theo tinh thần Nghị định 93/2021/NĐ-CP; không phải kiểm toán độc lập, tư vấn pháp lý hay chứng từ thuế."
export const CAMPAIGN_DOSSIER_CARD_FOOTER_SUBLINE = "Kiểm tra độ tin cậy tại give.vn/kiem-tra · Đối chiếu độc lập"

const DECIMAL_UINT_RE = /^\d{1,19}$/
const MAX_VND_BIGINT = 1_000_000_000_000_000_000n
const MAX_SAFE_COUNT = Number.MAX_SAFE_INTEGER
const VIETNAM_OFFSET_MS = 7 * 60 * 60 * 1000
const ISO_DATE_PATTERN =
  /^(\d{4})-(\d{2})-(\d{2})(?:[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}(?::?\d{2})?))?$/i
const COMPUTED_PERCENT_VALUE_RE = /^(?:100|[1-9]?\d)%$/
const SAFE_ASSET_CODE_RE = /^[A-Z][A-Z0-9]{1,9}$/
const EMBEDDED_GV_ASSET_RE = /GV(?:[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{6,}|-?DEMO)/i
const BANNED_ASSET_CODE_RE =
  /(?:NAPAS|DOSAFE|TINGEE|DOSCLAW|GEMINI|PAYOS|VERCEL|SUPABASE|PRISMA|GRAPHQL)|^(?:BIN|AER|RAM|PII)$/i
const ALLOWED_KIND_LABELS: ReadonlySet<string> = new Set(["Cá nhân", "Tổ chức"])

const FORBIDDEN_LEGAL_TAX_ACCENTED_RE =
  /\b20\s*[%％]|TT\s*96(?:\/2015)?|Thông\s+tư\s+96|96\/2015|thuế\s+TNDN|(?<![\p{L}\p{N}])khấu\s+trừ(?![\p{L}\p{N}])(?:\s+thuế(?![\p{L}\p{N}]))?|giảm\s+thuế|miễn\s+thuế|hoàn\s+thuế|tiết\s+kiệm\s+thuế|ưu\s+đãi\s+thuế|chứng\s+nhận\s+chính\s+thức|được\s+cấp\s+phép|đã\s+được\s+duyệt\s+pháp\s+lý/iu
const FORBIDDEN_LEGAL_TAX_ASCII_RE =
  /\b20\s*[%％]|TT\s*96(?:\/2015)?|Thong\s+tu\s+96|96\/2015|thue\s+TNDN|(?<![\p{L}\p{N}])khau\s+tru(?![\p{L}\p{N}])(?:\s+thue(?![\p{L}\p{N}]))?|giam\s+thue|mien\s+thue|hoan\s+thue|tiet\s+kiem\s+thue|uu\s+dai\s+thue|chung\s+nhan\s+chinh\s+thuc|duoc\s+cap\s+phep|da\s+duoc\s+duyet\s+phap\s+ly/iu
const FORBIDDEN_LEGAL_TAX_ACRONYM_RE = /\bCIT\b/
const FORBIDDEN_JARGON_ACCENTED_RE =
  /\b(?:AI\s+Gateway|zero-custody|all-or-nothing|append-only|BigInt|PKCE|Blob|localStorage|sessionStorage|DOSafe|NAPAS\d*|EMVCo|Supabase|Tingee|Vercel|Postgres|webhook|HMAC-SHA512|sub-merchant|Master\s+Merchant)\b|gemini-|DOS\s*Claw|bốn\s+mắt|4\s*lớp\s*(?:kiểm|bảo\s*vệ|duyệt|an\s*toàn)|Đăng\s+nhập\s+bằng\s+DOS\.Me|0%\s*giữ\s*(?:hộ\s*)?tiền/i
const FORBIDDEN_JARGON_ASCII_RE =
  /\b(?:AI\s+Gateway|zero-custody|all-or-nothing|append-only|BigInt|PKCE|Blob|localStorage|sessionStorage|DOSafe|NAPAS\d*|EMVCo|Supabase|Tingee|Vercel|Postgres|webhook|HMAC-SHA512|sub-merchant|Master\s+Merchant)\b|gemini-|DOS\s*Claw|bon\s+mat|4\s*lop\s*(?:kiem|bao\s*ve|duyet|an\s*toan)|Dang\s+nhap\s+bang\s+DOS\.Me|0%\s*giu\s*(?:ho\s*)?tien/i
const FORBIDDEN_ACRONYM_RE = /\b(?:RAM|AER|BIN|PII)\b/
const ACCENTED_RENT_TERM_RE = /(?<![\p{L}\p{N}\p{M}])thuê(?![\p{L}\p{N}\p{M}])/giu
const ACCENTED_FACE_TERM_RE = /(?<![\p{L}\p{N}\p{M}])mặt(?![\p{L}\p{N}\p{M}])/giu
const SPOOFED_VERIFIED_CLAIM_CHECK_RE = new RegExp(
  SPOOFED_VERIFIED_CLAIM_RE.source,
  SPOOFED_VERIFIED_CLAIM_RE.flags.replace(/g/g, "")
)
const MAX_SPOOF_STRIP_PASSES = 5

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

export type CampaignDossierAmountLike = bigint | number | string
export type CampaignDossierCardTone = "brand" | "warning" | "neutral"

/**
 * Strictly public-aggregate input accepted by `buildCampaignDossierCardModel`.
 * Donor PII, bank account numbers, transfer memos, organizer contact info, and
 * `GV...` receipt codes are excluded at the type level.
 */
export interface CampaignDossierCardInput {
  readonly campaignTitle: string
  readonly slug: string
  readonly organizerName?: string | null
  readonly organizerVerified?: boolean
  readonly organizerKindLabel?: string | null
  readonly isInterim?: boolean
  readonly isReconciled?: boolean
  readonly asset?: string | null
  readonly isNonVndCampaign?: boolean
  readonly excludedNonVndCount?: number | null
  readonly paidVnd?: CampaignDossierAmountLike | null
  readonly disbursedVnd?: CampaignDossierAmountLike | null
  readonly refundedVnd?: CampaignDossierAmountLike | null
  readonly remainingVnd?: CampaignDossierAmountLike | null
  readonly explainedOutVnd?: CampaignDossierAmountLike | null
  readonly unexplainedOutVnd?: CampaignDossierAmountLike | null
  readonly unexplainedOutCount?: number | null
  readonly disbursementsExplainedPercent?: number | null
  readonly lastStatementAt?: string | null
  readonly generatedAt?: string | null
  readonly origin?: string | null
}

export interface CampaignDossierCardMetric {
  readonly label: string
  readonly valueText: string
  readonly subText: string
  readonly tone: CampaignDossierCardTone
}

export interface CampaignDossierCardExplainedSummary {
  readonly label: string
  readonly valueText: string
  readonly subText: string
  readonly tone: CampaignDossierCardTone
  readonly percent: number | null
}

export interface CampaignDossierCardModel {
  readonly width: typeof CAMPAIGN_DOSSIER_CARD_SIZE
  readonly height: typeof CAMPAIGN_DOSSIER_CARD_SIZE
  readonly slug: string
  readonly campaignTitle: string
  readonly organizerLabel: string | null
  readonly isInterim: boolean
  readonly isNonVndCampaign: boolean
  readonly eyebrow: string
  readonly statusBadgeText: string
  readonly statusBadgeTone: CampaignDossierCardTone
  readonly metaLine: string
  readonly metrics: readonly [
    CampaignDossierCardMetric,
    CampaignDossierCardMetric,
    CampaignDossierCardMetric,
    CampaignDossierCardMetric,
  ]
  readonly explainedSummary: CampaignDossierCardExplainedSummary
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
    .normalize("NFKC")
    .normalize("NFC")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[đĐðÐ]/g, "d")
}

function normalizeForGuard(raw: string): string {
  return raw.replace(INVISIBLE_CHARS_RE, "").normalize("NFKC").normalize("NFC").replace(/\s+/g, " ").trim()
}

function matchesLegalTaxClaim(normalized: string): boolean {
  const foldedForTax = foldAsciiForGuard(normalized.replace(ACCENTED_RENT_TERM_RE, "_rent_"))
  return (
    FORBIDDEN_LEGAL_TAX_ACCENTED_RE.test(normalized) ||
    FORBIDDEN_LEGAL_TAX_ASCII_RE.test(normalized) ||
    FORBIDDEN_LEGAL_TAX_ASCII_RE.test(foldedForTax) ||
    FORBIDDEN_LEGAL_TAX_ACRONYM_RE.test(normalized)
  )
}

function matchesForbiddenJargon(normalized: string): boolean {
  const foldedForJargon = foldAsciiForGuard(normalized.replace(ACCENTED_FACE_TERM_RE, "_face_"))
  return (
    FORBIDDEN_JARGON_ACCENTED_RE.test(normalized) ||
    FORBIDDEN_JARGON_ASCII_RE.test(normalized) ||
    FORBIDDEN_JARGON_ASCII_RE.test(foldedForJargon)
  )
}

function normalizeEmDashes(raw: string): string {
  return raw
    .replace(/\s*\u2014\s*/g, " - ")
    .replace(/\s{2,}/g, " ")
    .trim()
}

function stripSpoofedVerifiedBadge(raw: string): string {
  let out = raw.normalize("NFC")
  for (let i = 0; i < MAX_SPOOF_STRIP_PASSES; i++) {
    const next = out
      .replace(SPOOFED_VERIFIED_CLAIM_RE, " ")
      .replace(/\s{2,}/g, " ")
      .trim()
    if (next === out) break
    out = next
  }
  if (SPOOFED_VERIFIED_CLAIM_CHECK_RE.test(out)) return ""
  return out
}

function hasForbiddenLegalTaxClaim(raw: string): boolean {
  return matchesLegalTaxClaim(normalizeForGuard(raw))
}

function isSafeSlugText(slug: string): boolean {
  if (!slug || slug.includes("\u2014")) return false
  const normalized = normalizeForGuard(slug)
  if (matchesLegalTaxClaim(normalized) || matchesForbiddenJargon(normalized)) return false
  return true
}

function isSafeIdentityText(text: string): boolean {
  if (!text || text.includes("\u2014")) return false
  const cleaned = normalizeForGuard(text)
  const folded = foldAsciiForGuard(cleaned)
  if (detectTextPiiKinds(cleaned).length > 0 || detectTextPiiKinds(folded).length > 0) return false
  if (containsGvCode(cleaned) || containsGvCode(folded)) return false
  if (matchesLegalTaxClaim(cleaned) || matchesForbiddenJargon(cleaned)) return false
  return true
}

function isSafeText(text: string, options?: { allowComputedPercent?: boolean }): boolean {
  if (!text || text.includes("\u2014")) return false
  const cleaned = normalizeForGuard(text)
  const folded = foldAsciiForGuard(cleaned)
  if (detectTextPiiKinds(cleaned).length > 0 || detectTextPiiKinds(folded).length > 0) return false
  if (containsGvCode(cleaned) || containsGvCode(folded)) return false
  if (matchesForbiddenJargon(cleaned)) return false
  if (FORBIDDEN_ACRONYM_RE.test(cleaned)) return false
  const isBareComputedPercent = options?.allowComputedPercent === true && COMPUTED_PERCENT_VALUE_RE.test(cleaned)
  if (!isBareComputedPercent && matchesLegalTaxClaim(cleaned)) {
    return false
  }
  return true
}

function isSafeSlugStrict(rawSlug: string | null | undefined): string | null {
  const safe = sanitizeCampaignShareSlug(rawSlug)
  if (!safe) return null
  if (!isSafeSlugText(safe)) return null
  return safe
}

function sanitizeCampaignTitle(rawTitle: string | null | undefined): string {
  if (typeof rawTitle !== "string") return CAMPAIGN_DOSSIER_CARD_DEFAULT_TITLE
  const preCleaned = normalizeEmDashes(rawTitle.replace(INVISIBLE_CHARS_RE, ""))
  if (!preCleaned || hasForbiddenLegalTaxClaim(preCleaned)) {
    return CAMPAIGN_DOSSIER_CARD_DEFAULT_TITLE
  }
  const scrubbed = normalizeEmDashes(stripSpoofedVerifiedBadge(scrubCampaignShareTitle(preCleaned)))
  if (!scrubbed || !isSafeIdentityText(scrubbed)) {
    return CAMPAIGN_DOSSIER_CARD_DEFAULT_TITLE
  }
  return scrubbed
}

function sanitizeOrganizerName(rawName: string | null | undefined): string | null {
  if (typeof rawName !== "string") return null
  const preCleaned = normalizeEmDashes(rawName.replace(INVISIBLE_CHARS_RE, ""))
  if (!preCleaned || hasForbiddenLegalTaxClaim(preCleaned)) {
    return null
  }
  const scrubbed = normalizeEmDashes(stripSpoofedVerifiedBadge(scrubOrganizerShareDisplayName(preCleaned)))
  if (!scrubbed || !isSafeIdentityText(scrubbed)) {
    return null
  }
  return scrubbed
}

function sanitizeKindLabel(raw: string | null | undefined): string | null {
  if (typeof raw !== "string") return null
  const trimmed = raw.trim()
  return ALLOWED_KIND_LABELS.has(trimmed) ? trimmed : null
}

function normalizeAsset(
  rawAsset: string | null | undefined,
  explicitNonVnd?: boolean
): { isNonVnd: boolean; safeDisplayCode: string | null } {
  if (typeof rawAsset !== "string") {
    return { isNonVnd: explicitNonVnd === true, safeDisplayCode: null }
  }
  const trimmed = rawAsset.trim().toUpperCase()
  if (!trimmed || trimmed === "VND") {
    return { isNonVnd: explicitNonVnd === true, safeDisplayCode: explicitNonVnd === true ? null : "VND" }
  }
  const digitCount = trimmed.replace(/\D/g, "").length
  const isSafe =
    SAFE_ASSET_CODE_RE.test(trimmed) &&
    digitCount <= 2 &&
    !EMBEDDED_GV_ASSET_RE.test(trimmed) &&
    !BANNED_ASSET_CODE_RE.test(trimmed) &&
    !containsGvCode(trimmed) &&
    detectTextPiiKinds(trimmed).length === 0
  return { isNonVnd: true, safeDisplayCode: isSafe ? trimmed : null }
}

function parseNonNegativeBigIntOrNull(value: CampaignDossierAmountLike | null | undefined): bigint | null {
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

function isMalformedNonNullishAmount(value: CampaignDossierAmountLike | null | undefined): boolean {
  if (value === null || value === undefined) return false
  return parseNonNegativeBigIntOrNull(value) === null
}

function isMalformedNonNullishCount(value: number | null | undefined): boolean {
  if (value === null || value === undefined) return false
  return typeof value !== "number" || !Number.isFinite(value) || !Number.isInteger(value) || value < 0
}

function parsePositiveCeilCount(value: number | null | undefined): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) return 0
  return Math.min(MAX_SAFE_COUNT, Math.ceil(value))
}

function formatGroupedInt(value: number): string {
  return Math.trunc(value)
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, ".")
}

function formatCleanVndBigInt(amount: bigint): string {
  return formatVndBigInt(amount).replace(/\u00a0/g, " ")
}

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
  disbursedVnd,
  explainedOutVnd,
  unexplainedOutVnd,
  hasMalformedDisbursed,
  hasMalformedExplainedOut,
  hasMalformedUnexplainedVnd,
  hasUnexplainedOrUncertain,
  canFallbackToLedger,
}: {
  disbursementsExplainedPercent: number | null | undefined
  disbursedVnd: bigint | null
  explainedOutVnd: bigint | null
  unexplainedOutVnd: bigint | null
  hasMalformedDisbursed: boolean
  hasMalformedExplainedOut: boolean
  hasMalformedUnexplainedVnd: boolean
  hasUnexplainedOrUncertain: boolean
  canFallbackToLedger: boolean
}): number | null {
  if (
    disbursementsExplainedPercent === null ||
    disbursedVnd === null ||
    disbursedVnd === 0n ||
    hasMalformedDisbursed ||
    hasMalformedExplainedOut ||
    hasMalformedUnexplainedVnd
  ) {
    return null
  }

  let derivedExplained: bigint | null = null
  if (disbursedVnd !== null && disbursedVnd > 0n) {
    if (explainedOutVnd !== null && unexplainedOutVnd !== null) {
      const fromUnexplained = unexplainedOutVnd >= disbursedVnd ? 0n : disbursedVnd - unexplainedOutVnd
      const clampedExplained = explainedOutVnd > disbursedVnd ? disbursedVnd : explainedOutVnd
      derivedExplained = clampedExplained < fromUnexplained ? clampedExplained : fromUnexplained
    } else if (explainedOutVnd !== null) {
      derivedExplained = explainedOutVnd > disbursedVnd ? disbursedVnd : explainedOutVnd
    } else if (unexplainedOutVnd !== null) {
      derivedExplained = unexplainedOutVnd >= disbursedVnd ? 0n : disbursedVnd - unexplainedOutVnd
    }
  }

  const computedFromLedger =
    disbursedVnd !== null && disbursedVnd > 0n && derivedExplained !== null
      ? Number((derivedExplained * 100n) / disbursedVnd)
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
  return hasUnexplainedOrUncertain ? Math.min(99, Math.max(0, rawPercent)) : Math.min(100, Math.max(0, rawPercent))
}

/** Builds a Decree-13-safe, `GV...`-free PNG filename strictly from a validated campaign slug. */
export function buildCampaignDossierCardFilename(slug?: string | null): string {
  const safeSlug = isSafeSlugStrict(slug)
  if (!safeSlug) return CAMPAIGN_DOSSIER_CARD_FILENAME_FALLBACK
  const candidate = `give-ho-so-nd93-${safeSlug}.png`
  if (!isSafeSlugText(candidate)) {
    return CAMPAIGN_DOSSIER_CARD_FILENAME_FALLBACK
  }
  return candidate
}

function isModelSafe(model: CampaignDossierCardModel): boolean {
  const stripUrl = (text: string) =>
    text.replaceAll(model.canonicalReportUrl, CANONICAL_GIVE_SHARE_ORIGIN).replaceAll(model.shortReportUrl, "give.vn")
  const stripMeta = (text: string) => {
    const withoutUrl = stripUrl(text)
    return model.organizerLabel ? withoutUrl.replaceAll(model.organizerLabel, "Đơn vị tổ chức") : withoutUrl
  }

  const systemEntries: { text: string; allowComputedPercent?: boolean }[] = [
    { text: model.eyebrow },
    { text: model.statusBadgeText },
    { text: stripMeta(model.metaLine) },
    ...model.metrics.flatMap((m) => [{ text: m.label }, { text: m.valueText }, { text: m.subText }]),
    { text: model.explainedSummary.label },
    { text: model.explainedSummary.valueText, allowComputedPercent: true },
    { text: model.explainedSummary.subText },
    ...model.caveatLines.map((text) => ({ text })),
    { text: model.qrEyebrow },
    { text: model.qrCaption },
    { text: model.privacyNote },
    { text: model.disclaimerLine },
    { text: stripUrl(model.footerLine) },
    { text: model.footerSubline },
  ]

  return (
    isSafeSlugStrict(model.slug) !== null &&
    isSafeIdentityText(model.campaignTitle) &&
    (model.organizerLabel === null || isSafeIdentityText(model.organizerLabel)) &&
    isSafeSlugText(model.filename) &&
    systemEntries.every((entry) => isSafeText(entry.text, { allowComputedPercent: entry.allowComputedPercent }))
  )
}

/**
 * Builds the pure, deterministic, Decree-13-safe view model for the 1080x1080
 * Decree 93 Campaign Dossier Proof Card PNG on `/chien-dich/[slug]/bao-cao`.
 *
 * Returns `null` (fail-closed) when `slug` is invalid/PII/`GV...`-tainted or
 * if assembled copy fails the Decree 13, `#1208` neutrality, jargon, or
 * zero-U+2014 gate.
 */
export function buildCampaignDossierCardModel(input: CampaignDossierCardInput): CampaignDossierCardModel | null {
  if (!input) return null

  const safeSlug = isSafeSlugStrict(input.slug)
  if (!safeSlug) return null

  const safeOrigin = sanitizeGiveShareOrigin(input.origin)
  const canonicalReportUrl = `${safeOrigin}/chien-dich/${safeSlug}/bao-cao`
  const shortReportUrl = canonicalReportUrl.replace(/^https:\/\//, "")

  const campaignTitle = sanitizeCampaignTitle(input.campaignTitle)
  const cleanOrganizerName = sanitizeOrganizerName(input.organizerName)
  const isVerified = input.organizerVerified === true && cleanOrganizerName !== null
  const organizerKindLabel = sanitizeKindLabel(input.organizerKindLabel)
  const organizerLabel = cleanOrganizerName ? `${cleanOrganizerName}${isVerified ? " (Đã xác minh)" : ""}` : null

  const isInterim = input.isInterim === true
  const assetInfo = normalizeAsset(input.asset, input.isNonVndCampaign)
  const isNonVnd = assetInfo.isNonVnd

  const paidVnd = isNonVnd ? null : parseNonNegativeBigIntOrNull(input.paidVnd)
  const disbursedVnd = isNonVnd ? null : parseNonNegativeBigIntOrNull(input.disbursedVnd)
  const refundedVnd = isNonVnd ? null : parseNonNegativeBigIntOrNull(input.refundedVnd)
  const remainingVnd = isNonVnd ? null : parseNonNegativeBigIntOrNull(input.remainingVnd)
  const explainedOutVnd = isNonVnd ? null : parseNonNegativeBigIntOrNull(input.explainedOutVnd)
  const unexplainedOutVnd = isNonVnd ? null : parseNonNegativeBigIntOrNull(input.unexplainedOutVnd)

  const hasMalformedPaid = !isNonVnd && isMalformedNonNullishAmount(input.paidVnd)
  const hasMalformedDisbursed = !isNonVnd && isMalformedNonNullishAmount(input.disbursedVnd)
  const hasMalformedRefunded = !isNonVnd && isMalformedNonNullishAmount(input.refundedVnd)
  const hasMalformedRemaining = !isNonVnd && isMalformedNonNullishAmount(input.remainingVnd)
  const hasMalformedExplainedOut = !isNonVnd && isMalformedNonNullishAmount(input.explainedOutVnd)
  const hasMalformedUnexplainedVnd = !isNonVnd && isMalformedNonNullishAmount(input.unexplainedOutVnd)
  const hasMalformedUnexplainedCount = isMalformedNonNullishCount(input.unexplainedOutCount)
  const hasMalformedExcludedNonVnd = isMalformedNonNullishCount(input.excludedNonVndCount)

  const hasAnyMalformed =
    hasMalformedPaid ||
    hasMalformedDisbursed ||
    hasMalformedRefunded ||
    hasMalformedRemaining ||
    hasMalformedExplainedOut ||
    hasMalformedUnexplainedVnd ||
    hasMalformedUnexplainedCount ||
    hasMalformedExcludedNonVnd

  const unexplainedOutCount = parsePositiveCeilCount(input.unexplainedOutCount)
  const isUnexplainedCountMissing = input.unexplainedOutCount === undefined || input.unexplainedOutCount === null
  const excludedNonVndCount = parsePositiveCeilCount(input.excludedNonVndCount)

  const hasExplicitUnexplained = unexplainedOutCount > 0 || (unexplainedOutVnd !== null && unexplainedOutVnd > 0n)
  const hasLedgerDelta =
    !isNonVnd &&
    disbursedVnd !== null &&
    disbursedVnd > 0n &&
    explainedOutVnd !== null &&
    explainedOutVnd < disbursedVnd
  const hasUncertainUnexplained =
    hasMalformedUnexplainedCount ||
    hasMalformedUnexplainedVnd ||
    hasMalformedExplainedOut ||
    (isUnexplainedCountMissing && (disbursedVnd === null || disbursedVnd > 0n))
  const hasUnexplainedOrUncertain = hasExplicitUnexplained || hasLedgerDelta || hasUncertainUnexplained

  const hasArithmeticMismatch =
    !isNonVnd &&
    paidVnd !== null &&
    disbursedVnd !== null &&
    refundedVnd !== null &&
    remainingVnd !== null &&
    (disbursedVnd + refundedVnd > paidVnd || paidVnd - disbursedVnd - refundedVnd !== remainingVnd)
  const isLedgerUnreconciled = input.isReconciled === false || hasArithmeticMismatch

  const canFallbackToLedger =
    !isNonVnd && !hasMalformedUnexplainedCount && !hasMalformedUnexplainedVnd && !hasMalformedExplainedOut

  const explainedPercent = isNonVnd
    ? null
    : resolveExplainedPercent({
        disbursementsExplainedPercent: input.disbursementsExplainedPercent,
        disbursedVnd,
        explainedOutVnd,
        unexplainedOutVnd,
        hasMalformedDisbursed,
        hasMalformedExplainedOut,
        hasMalformedUnexplainedVnd,
        hasUnexplainedOrUncertain,
        canFallbackToLedger,
      })

  const unavailableVndSubtext = isNonVnd
    ? assetInfo.safeDisplayCode
      ? `Đơn vị chính là ${assetInfo.safeDisplayCode}`
      : "Đơn vị ngoài VND"
    : "Chưa có dữ liệu VND"

  const paidMetric: CampaignDossierCardMetric =
    paidVnd === null
      ? { label: "TỔNG TIỀN VÀO (VND)", valueText: "Chưa có", subText: unavailableVndSubtext, tone: "neutral" }
      : {
          label: "TỔNG TIỀN VÀO (VND)",
          valueText: formatCleanVndBigInt(paidVnd),
          subText: paidVnd === 0n ? "Chưa ghi nhận giao dịch vào" : "Gồm ủng hộ và khoản vào khác",
          tone: paidVnd > 0n ? "brand" : "neutral",
        }

  const disbursedMetric: CampaignDossierCardMetric =
    disbursedVnd === null
      ? { label: "ĐÃ GIẢI NGÂN (RÒNG)", valueText: "Chưa có", subText: unavailableVndSubtext, tone: "neutral" }
      : {
          label: "ĐÃ GIẢI NGÂN (RÒNG)",
          valueText: formatCleanVndBigInt(disbursedVnd),
          subText: disbursedVnd === 0n ? "Chưa phát sinh khoản chi" : "Gồm chi đã giải trình và chưa giải trình",
          tone: "neutral",
        }

  const refundedMetric: CampaignDossierCardMetric =
    refundedVnd === null
      ? { label: "ĐÃ HOÀN TRẢ", valueText: "Chưa có", subText: unavailableVndSubtext, tone: "neutral" }
      : {
          label: "ĐÃ HOÀN TRẢ",
          valueText: formatCleanVndBigInt(refundedVnd),
          subText: refundedVnd === 0n ? "Chưa ghi nhận hoàn trả" : "Hoàn lại người ủng hộ / đồng hành",
          tone: "neutral",
        }

  const remainingMetric: CampaignDossierCardMetric =
    remainingVnd === null
      ? { label: "SỐ DƯ CÒN LẠI", valueText: "Chưa có", subText: unavailableVndSubtext, tone: "neutral" }
      : {
          label: "SỐ DƯ CÒN LẠI",
          valueText: formatCleanVndBigInt(remainingVnd),
          subText: isLedgerUnreconciled ? "Cần đối chiếu thêm trên sao kê" : "Tiền vào trừ đã chi và hoàn trả",
          tone: isLedgerUnreconciled ? "warning" : remainingVnd > 0n ? "brand" : "neutral",
        }

  let explainedSummary: CampaignDossierCardExplainedSummary
  if (isNonVnd) {
    explainedSummary = {
      label: "TỶ LỆ CHI ĐÃ GIẢI TRÌNH",
      valueText: "Chưa có",
      subText: "Xem trực tiếp trên hồ sơ gốc",
      tone: "neutral",
      percent: null,
    }
  } else if (explainedPercent !== null) {
    const isFullyExplained = explainedPercent === 100 && !hasUnexplainedOrUncertain
    explainedSummary = {
      label: "TỶ LỆ CHI ĐÃ GIẢI TRÌNH",
      valueText: `${explainedPercent}%`,
      subText:
        unexplainedOutCount > 0
          ? `Còn ${formatGroupedInt(unexplainedOutCount)} khoản chưa giải trình (tối đa 99%)`
          : hasExplicitUnexplained || hasLedgerDelta
            ? "Có khoản chi chưa giải trình (tối đa 99%)"
            : hasUncertainUnexplained
              ? "Thiếu số khoản chưa giải trình (tối đa 99%)"
              : "Toàn bộ khoản chi đã có giải trình công khai",
      tone: isFullyExplained ? "brand" : "warning",
      percent: explainedPercent,
    }
  } else if (
    disbursedVnd === 0n &&
    !hasMalformedDisbursed &&
    !hasExplicitUnexplained &&
    !hasMalformedUnexplainedCount &&
    !hasMalformedUnexplainedVnd &&
    !hasMalformedExplainedOut
  ) {
    explainedSummary = {
      label: "TỶ LỆ CHI ĐÃ GIẢI TRÌNH",
      valueText: "Chưa chi",
      subText: "Chưa phát sinh khoản chi VND",
      tone: "neutral",
      percent: null,
    }
  } else if (hasExplicitUnexplained || hasLedgerDelta || hasUncertainUnexplained) {
    explainedSummary = {
      label: "TỶ LỆ CHI ĐÃ GIẢI TRÌNH",
      valueText: "Chưa có",
      subText:
        unexplainedOutCount > 0
          ? `Còn ${formatGroupedInt(unexplainedOutCount)} khoản chi chưa giải trình`
          : "Cần đối chiếu số khoản chi chưa giải trình",
      tone: "warning",
      percent: null,
    }
  } else {
    explainedSummary = {
      label: "TỶ LỆ CHI ĐÃ GIẢI TRÌNH",
      valueText: "Chưa có",
      subText: "Xem trực tiếp trên hồ sơ gốc",
      tone: "neutral",
      percent: null,
    }
  }

  // Honest scope & reconciliation caveats (ordered by disclosure priority)
  const caveatLines: string[] = []
  if (unexplainedOutCount > 0) {
    caveatLines.push(
      unexplainedOutVnd !== null && unexplainedOutVnd > 0n
        ? `Lưu ý: còn ${formatGroupedInt(unexplainedOutCount)} khoản chi chưa giải trình (${formatCleanVndBigInt(unexplainedOutVnd)}); tỷ lệ tối đa 99%.`
        : `Lưu ý: còn ${formatGroupedInt(unexplainedOutCount)} khoản chi chưa giải trình; tỷ lệ tối đa 99%.`
    )
  } else if (unexplainedOutVnd !== null && unexplainedOutVnd > 0n) {
    caveatLines.push(
      `Lưu ý: còn ${formatCleanVndBigInt(unexplainedOutVnd)} tiền chi chưa giải trình; tỷ lệ tối đa 99%.`
    )
  } else if (hasLedgerDelta) {
    caveatLines.push("Lưu ý: có khoản chi chưa giải trình cần đối chiếu thêm; tỷ lệ tối đa 99%.")
  } else if (hasUncertainUnexplained && !isNonVnd) {
    caveatLines.push("Lưu ý: chưa xác định đủ số khoản chi chưa giải trình; tỷ lệ tối đa 99%.")
  }

  if (isNonVnd) {
    caveatLines.push(
      assetInfo.safeDisplayCode
        ? `Lưu ý: chiến dịch khai báo đơn vị ${assetInfo.safeDisplayCode} (ngoài VND); đối chiếu trên sao kê gốc.`
        : "Lưu ý: chiến dịch dùng đơn vị ngoài VND; đối chiếu trực tiếp trên sao kê gốc."
    )
  } else if (isLedgerUnreconciled) {
    caveatLines.push("Lưu ý: sổ cái tổng hợp cần đối chiếu bổ sung trên sao kê công khai và tệp CSV.")
  }

  if (excludedNonVndCount > 0) {
    caveatLines.push(`Lưu ý: đã tách riêng ${formatGroupedInt(excludedNonVndCount)} giao dịch ngoài VND.`)
  } else if (hasMalformedExcludedNonVnd) {
    caveatLines.push("Lưu ý: có thể gồm giao dịch ngoài VND; đối chiếu trực tiếp trên sao kê gốc.")
  }

  if (hasAnyMalformed && !isNonVnd) {
    caveatLines.push("Lưu ý: một phần số liệu tạm chưa đầy đủ; xem chi tiết trên hồ sơ trực tuyến.")
  }

  const metaParts: string[] = []
  if (organizerLabel) {
    metaParts.push(organizerKindLabel ? `${organizerLabel} · ${organizerKindLabel}` : organizerLabel)
  }
  const latestDate = formatVerifiedVietnamDate(input.lastStatementAt)
  const generatedDate = formatVerifiedVietnamDate(input.generatedAt)
  if (latestDate) {
    metaParts.push(`Sao kê ${latestDate}`)
  } else if (generatedDate) {
    metaParts.push(`Xuất ${generatedDate}`)
  }
  metaParts.push(shortReportUrl)

  const hasWarning = hasUnexplainedOrUncertain || isLedgerUnreconciled || hasAnyMalformed || isNonVnd
  const eyebrow = isInterim ? "HỒ SƠ MINH BẠCH NĐ 93" : "HỒ SƠ QUYẾT TOÁN NĐ 93"
  const statusBadgeTone: CampaignDossierCardTone = hasWarning ? "warning" : isInterim ? "neutral" : "brand"
  const verifiedBadgeText = organizerKindLabel === "Tổ chức" ? "Tổ chức đã xác minh" : "Người tổ chức đã xác minh"
  const statusBadgeText = hasWarning
    ? "Cần đối chiếu"
    : isInterim
      ? "Đang cập nhật"
      : isVerified
        ? verifiedBadgeText
        : "Công khai"

  const model: CampaignDossierCardModel = {
    width: CAMPAIGN_DOSSIER_CARD_SIZE,
    height: CAMPAIGN_DOSSIER_CARD_SIZE,
    slug: safeSlug,
    campaignTitle,
    organizerLabel,
    isInterim,
    isNonVndCampaign: isNonVnd,
    eyebrow,
    statusBadgeText,
    statusBadgeTone,
    metaLine: metaParts.join(" · "),
    metrics: [paidMetric, disbursedMetric, refundedMetric, remainingMetric],
    explainedSummary,
    caveatLines,
    canonicalReportUrl,
    shortReportUrl,
    qr: encodeQrMatrix(canonicalReportUrl),
    qrEyebrow: CAMPAIGN_DOSSIER_CARD_QR_EYEBROW,
    qrCaption: CAMPAIGN_DOSSIER_CARD_QR_CAPTION,
    privacyNote: CAMPAIGN_DOSSIER_CARD_PRIVACY_NOTE,
    disclaimerLine: CAMPAIGN_DOSSIER_CARD_DISCLAIMER,
    footerLine: `${shortReportUrl} · Hồ sơ công khai NĐ 93`,
    footerSubline: CAMPAIGN_DOSSIER_CARD_FOOTER_SUBLINE,
    filename: buildCampaignDossierCardFilename(safeSlug),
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

function resolveToneColors(tone: CampaignDossierCardTone): { bg: string; fg: string } {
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
  const fontSize = options.fontSize ?? 17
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
  ctx.fillText(line, x, y, maxWidth)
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
 * Renders the crisp 1080x1080 Decree 93 Campaign Dossier Proof Card PNG onto
 * `canvas` using `DESIGN.md` semantic light colors, Be Vietnam Pro typography
 * via `resolveCanvasSansFont()`, and zero external network requests.
 *
 * Returns `false` if a 2D canvas context is unavailable.
 */
export function renderCampaignDossierCardCanvas(canvas: HTMLCanvasElement, model: CampaignDossierCardModel): boolean {
  const size = CAMPAIGN_DOSSIER_CARD_SIZE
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

  // 2. Header row: eyebrow + status pill + collision-bounded Give wordmark
  const headerY = 38
  const giveStartX = drawGiveBrand(ctx, size - padX, headerY, sansFont)
  const eyebrowW = drawBadge(ctx, model.eyebrow, padX, headerY + 2, {
    bg: CARD_COLORS.surface,
    fg: CARD_COLORS.muted,
    fontSize: 16,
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
      fontSize: 16,
      maxWidth: statusMaxW,
      sansFont,
    })
  }

  // 3. Campaign title (max 2 lines) + organizer / date / short URL line
  let cursorY = 94
  ctx.textAlign = "left"
  ctx.textBaseline = "top"
  ctx.font = `700 36px ${sansFont}`
  ctx.fillStyle = CARD_COLORS.text
  const titleLines = wrapCanvasLines(ctx, model.campaignTitle, contentW, 2)
  for (const line of titleLines) {
    ctx.fillText(line, padX, cursorY)
    cursorY += 44
  }

  cursorY += 4
  ctx.font = `500 19px ${sansFont}`
  ctx.fillStyle = CARD_COLORS.muted
  const metaLine = wrapCanvasLines(ctx, model.metaLine, contentW, 1)[0] ?? model.metaLine
  ctx.fillText(metaLine, padX, cursorY, contentW)

  // 4. 2x2 Exact BigInt VND Ledger Grid (paid, disbursed, refunded, remaining)
  const gridTopY = Math.max(cursorY + 32, 218)
  const colGap = 20
  const rowGap = 10
  const colW = Math.floor((contentW - colGap) / 2)
  const tileH = 114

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
    ctx.font = `700 15px ${sansFont}`
    ctx.fillStyle = labelColor
    const labelText = wrapCanvasLines(ctx, metric.label, colW - 44, 1)[0] ?? metric.label
    ctx.fillText(labelText, x + 22, y + 14, colW - 44)

    drawFittedSingleLine(ctx, metric.valueText, x + 22, y + 38, colW - 44, sansFont, 34, 16, "700", valueColor)

    ctx.font = `500 15px ${sansFont}`
    ctx.fillStyle = metric.tone === "warning" ? CARD_COLORS.warning : CARD_COLORS.muted
    const subLine = wrapCanvasLines(ctx, metric.subText, colW - 44, 1)[0] ?? metric.subText
    ctx.fillText(subLine, x + 22, y + 81, colW - 44)
  })

  // 5. Explained-ratio strip (hard capped <= 99% whenever unexplained or uncertain)
  const explainedY = gridTopY + tileH * 2 + rowGap + 10
  const explainedH = 52
  const expColors = resolveToneColors(model.explainedSummary.tone)
  fillRoundedRect(
    ctx,
    padX,
    explainedY,
    contentW,
    explainedH,
    10,
    expColors.bg,
    model.explainedSummary.tone === "neutral" ? CARD_COLORS.border : undefined,
    2
  )
  ctx.textAlign = "left"
  ctx.textBaseline = "middle"
  ctx.font = `700 16px ${sansFont}`
  ctx.fillStyle = expColors.fg
  const expLead = `${model.explainedSummary.label}: ${model.explainedSummary.valueText}`
  const expLeadW = Math.min(ctx.measureText(expLead).width, contentW - 44)
  ctx.fillText(expLead, padX + 22, explainedY + explainedH / 2 + 1, contentW - 44)

  const expSubX = padX + 22 + expLeadW + 18
  const expSubMaxW = padX + contentW - 22 - expSubX
  if (expSubMaxW >= 120) {
    ctx.textAlign = "right"
    ctx.font = `500 15px ${sansFont}`
    ctx.fillStyle = model.explainedSummary.tone === "warning" ? CARD_COLORS.warning : CARD_COLORS.muted
    const expSubLine =
      wrapCanvasLines(ctx, model.explainedSummary.subText, expSubMaxW, 1)[0] ?? model.explainedSummary.subText
    ctx.fillText(expSubLine, padX + contentW - 22, explainedY + explainedH / 2 + 1, expSubMaxW)
    ctx.textAlign = "left"
  }

  // 6. Optional honest caveat banner (never overlaps QR panel)
  const noteY = 856
  const noteH = 92
  const qrPanelH = model.caveatLines.length > 0 ? 198 : 212
  const qrPanelY = noteY - 12 - qrPanelH

  if (model.caveatLines.length > 0) {
    const caveatTopY = explainedY + explainedH + 10
    const caveatAvailH = qrPanelY - 10 - caveatTopY
    if (caveatAvailH >= 40) {
      const lineH = 20
      const padY = 10
      const maxLines = Math.max(1, Math.floor((caveatAvailH - padY * 2) / lineH))
      const wrappedCaveats: string[] = []
      let droppedCaveatCount = 0
      ctx.font = `500 15px ${sansFont}`
      ctx.textBaseline = "top"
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
          `+${formatGroupedInt(droppedCaveatCount + 1)} lưu ý khác; xem trực tiếp trên hồ sơ công khai.`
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

  // 7. Non-payment QR Verification Panel (keeps >= 3px modules up to 80-char slugs)
  fillRoundedRect(ctx, padX, qrPanelY, contentW, qrPanelH, 12, CARD_COLORS.surface, CARD_COLORS.border, 2)
  const qrSize = Math.max(162, qrPanelH - 36)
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
  ctx.fillText(qrEye, qrTextX, qrPanelY + 20)

  ctx.font = `700 22px ${sansFont}`
  ctx.fillStyle = CARD_COLORS.text
  const qrCapLines = wrapCanvasLines(ctx, model.qrCaption, qrTextW, 2)
  qrCapLines.forEach((line, idx) => {
    ctx.fillText(line, qrTextX, qrPanelY + 48 + idx * 28)
  })

  drawFittedSingleLine(
    ctx,
    model.shortReportUrl,
    qrTextX,
    qrPanelY + 114,
    qrTextW,
    sansFont,
    18,
    12,
    "600",
    CARD_COLORS.primary
  )

  ctx.font = `500 15px ${sansFont}`
  ctx.fillStyle = CARD_COLORS.muted
  const privacyLine = wrapCanvasLines(ctx, model.privacyNote, qrTextW, 1)[0] ?? model.privacyNote
  ctx.fillText(privacyLine, qrTextX, qrPanelY + 146)

  // 8. #1208-neutral & Decree 13 disclaimer strip
  fillRoundedRect(ctx, padX, noteY, contentW, noteH, 8, CARD_COLORS.surface)
  ctx.font = `500 17px ${sansFont}`
  ctx.fillStyle = CARD_COLORS.muted
  const disclaimerLines = wrapCanvasLines(ctx, model.disclaimerLine, contentW - 48, 3)
  const disclaimerTop = noteY + Math.max(12, Math.floor((noteH - disclaimerLines.length * 24) / 2))
  disclaimerLines.forEach((line, idx) => {
    ctx.fillText(line, padX + 24, disclaimerTop + idx * 24, contentW - 48)
  })

  // 9. Footer growth & trust bar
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
