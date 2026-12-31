import { formatVndBigInt } from "./budget-planner"
import { sanitizeCampaignShareSlug, scrubCampaignShareTitle } from "./campaign-share-caption"
import type { MoneyProgressStatus } from "./campaign-updates-hub"
import type { CampaignType } from "./campaigns"
import { drawQrMatrix, resolveCanvasSansFont, wrapCanvasLines } from "./canvas-cards"
import { CANONICAL_GIVE_SHARE_ORIGIN, containsGvCode, sanitizeGiveShareOrigin } from "./give-share-origin"
import { scrubOrganizerShareDisplayName, SPOOFED_VERIFIED_CLAIM_RE } from "./organizer-share-caption"
import { detectTextPiiKinds, INVISIBLE_CHARS_RE } from "./pii-guard"
import { encodeQrMatrix, truncateCodePoints, type QrMatrix } from "./viral-sharing"

/**
 * Pure view-model builder and 100% browser-local HTML5 Canvas 2D renderer for
 * the `/chien-dich/[slug]/cap-nhat` 1080x1080 PNG Campaign Progress &
 * Milestone Card (Give v119E, DOS/Give#1592).
 *
 * Strict invariants:
 * - Zero `server-only`, Node, Supabase, React, or AI SDK imports; zero network
 *   requests; 0 VND Vercel AI Gateway spend.
 * - Strictly public-aggregate inputs: donor names, emails, phones, CCCD, raw
 *   bank account numbers, transfer memos, locked supporter-only updates, and
 *   `GV...` receipt codes are excluded at the type level and screened at
 *   runtime.
 * - Honest money states matching `buildCampaignUpdatesHubModel`:
 *   - Pre-launch (`isPrelaunch === true` or `moneyStatus === "prelaunch"`)
 *     NEVER fabricates raised VND, disbursed VND, supporter counts, progress %,
 *     or reached milestone counts.
 *   - Non-VND (`moneyStatus === "non_vnd"` or non-VND `asset`) NEVER labels
 *     targets as VND (`₫`) or fabricates VND progress %.
 *   - Unavailable totals (`moneyStatus === "unavailable"` or missing
 *     `raisedVnd`) hide progress % and avoid fabricating `0 ₫`.
 * - Non-payment verification QR ONLY pointing strictly to
 *   `<safeOrigin>/chien-dich/<slug>/cap-nhat` (explicitly NOT VietQR).
 * - Decree 13/2023/NĐ-CP zero-PII & zero-`GV...` fail-closed gate, spoofed
 *   verification-claim stripping via `SPOOFED_VERIFIED_CLAIM_RE`, strict
 *   `#1208` legal/tax neutrality, zero banned internal/vendor jargon, and zero
 *   U+2014 em-dashes in any rendered string or filename.
 */

export const CAMPAIGN_UPDATES_CARD_SIZE = 1080 as const
export const CAMPAIGN_UPDATES_CARD_FILENAME_FALLBACK = "give-tien-do.png"
export const CAMPAIGN_UPDATES_CARD_DEFAULT_TITLE = "Chiến dịch công khai trên Give.vn"
export const CAMPAIGN_UPDATES_CARD_QR_EYEBROW = "MÃ QR XÁC THỰC (KHÔNG PHẢI VIETQR)"
export const CAMPAIGN_UPDATES_CARD_QR_CAPTION = "Quét để mở trang hành trình & cập nhật, không phải mã chuyển tiền"
export const CAMPAIGN_UPDATES_CARD_PRIVACY_NOTE = "Ẩn dữ liệu cá nhân (Nghị định 13) & không kèm mã biên nhận riêng"
export const CAMPAIGN_UPDATES_CARD_DISCLAIMER =
  "Give không giữ tiền · 0% phí nền tảng. Tiến độ và mốc hiển thị từ sao kê công khai; không phải kiểm toán độc lập, tư vấn pháp lý hay chứng từ thuế."
export const CAMPAIGN_UPDATES_CARD_DISCLAIMER_BACK =
  "Give không giữ tiền · 0% phí nền tảng. Tiến độ và mốc tính theo tổng cam kết, chưa phải tiền đã nhận; khoản giải ngân lấy từ sao kê công khai. Không phải kiểm toán độc lập hay chứng từ thuế."
export const CAMPAIGN_UPDATES_CARD_FOOTER_SUBLINE = "Kiểm tra độ tin cậy tại give.vn/kiem-tra · Đối chiếu độc lập"

const MAX_SAFE_VND_BIGINT = 1_000_000_000_000_000_000n
const MAX_SAFE_COUNT = Number.MAX_SAFE_INTEGER
const SAFE_ASSET_CODE_RE = /^[A-Z][A-Z0-9]{1,9}$/
const EMBEDDED_GV_ASSET_RE = /GV(?:[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{6,}|-?DEMO)/i
const BANNED_ASSET_CODE_RE =
  /(?:NAPAS|DOSAFE|TINGEE|DOSCLAW|GEMINI|PAYOS|VERCEL|SUPABASE|PRISMA|GRAPHQL)|^(?:BIN|AER|RAM|PII)$/i
const ALLOWED_KIND_LABELS: ReadonlySet<string> = new Set(["Người gây quỹ", "Tổ chức gây quỹ", "Cá nhân", "Tổ chức"])
const ALLOWED_STATUS_LABELS: ReadonlyMap<string, { label: string; tone: CampaignUpdatesCardTone }> = new Map([
  ["đang gây quỹ", { label: "Đang gây quỹ", tone: "brand" }],
  ["đang tất toán", { label: "Đang tất toán", tone: "brand" }],
  ["đã kết thúc", { label: "Đã kết thúc", tone: "neutral" }],
  ["đã hoàn thành", { label: "Đã hoàn thành", tone: "brand" }],
  ["thành công", { label: "Đã hoàn thành", tone: "brand" }],
  ["đã đạt mục tiêu", { label: "Đạt mục tiêu", tone: "brand" }],
  ["không đạt mục tiêu", { label: "Không đạt mục tiêu", tone: "neutral" }],
  ["tạm dừng", { label: "Tạm dừng", tone: "neutral" }],
  ["đã đóng", { label: "Đã kết thúc", tone: "neutral" }],
  ["đã hủy", { label: "Đã hủy", tone: "neutral" }],
  ["sắp ra mắt", { label: "Sắp ra mắt", tone: "info" }],
])
const SAFE_VIETNAM_DATE_RE = /^\d{2}\/\d{2}\/\d{4}$/
const COMPUTED_PERCENT_VALUE_RE = /^(?:100|[1-9]?\d)%$/
const EXTRA_INVISIBLE_FILLERS_RE = /[\u115f\u1160\u17b4\u17b5\u2065\u206a-\u206f]/g
const EMPTY_BRACKETS_RE = /[([\uFF08]\s*[:.,\-\u2013\u2014·|/]*\s*[)\]\uFF09]/g
const MAX_SPOOF_STRIP_PASSES = 5

const FORBIDDEN_LEGAL_TAX_ACCENTED_RE =
  /\b20\s*[%％]|TT\s*96(?:\/2015)?|Thông\s+tư\s+96|96\/2015|thuế\s+TNDN|(?<![\p{L}\p{N}])khấu\s+trừ(?![\p{L}\p{N}])(?:\s+thuế(?![\p{L}\p{N}]))?|giảm\s+thuế|miễn\s+thuế|hoàn\s+thuế|tiết\s+kiệm\s+thuế|ưu\s+đãi\s+thuế|chứng\s+nhận\s+chính\s+thức|[đdð]ược\s+cấp\s+phép|[đdð]ã\s+[đdð]ược\s+duyệt\s+pháp\s+lý/iu
const FORBIDDEN_LEGAL_TAX_ASCII_RE =
  /\b20\s*[%％]|TT\s*96(?:\/2015)?|Thong\s+tu\s+96|96\/2015|thue\s+TNDN|(?<![\p{L}\p{N}])khau\s+tru(?![\p{L}\p{N}])(?:\s+thue(?![\p{L}\p{N}]))?|giam\s+thue|mien\s+thue|hoan\s+thue|tiet\s+kiem\s+thue|uu\s+dai\s+thue|chung\s+nhan\s+chinh\s+thuc|duoc\s+cap\s+phep|da\s+duoc\s+duyet\s+phap\s+ly/iu
const FORBIDDEN_LEGAL_TAX_ACRONYM_RE = /\bCIT\b/
const FORBIDDEN_JARGON_ACCENTED_RE =
  /\b(?:AI\s+Gateway|zero-custody|all-or-nothing|append-only|BigInt|PKCE|Blob|localStorage|sessionStorage|DOSafe|NAPAS\d*|EMVCo|Supabase|Tingee|Vercel|Postgres|webhook|HMAC-SHA512|sub-merchant|Master\s+Merchant)\b|gemini-|DOS\s*Claw|bốn\s+mắt|4\s*lớp\s*(?:kiểm|bảo\s*vệ|duyệt|an\s*toàn)|[ĐDÐ]ăng\s+nhập\s+bằng\s+DOS\.Me|0%\s*giữ\s*(?:hộ\s*)?tiền/i
const FORBIDDEN_JARGON_ASCII_RE =
  /\b(?:AI\s+Gateway|zero-custody|all-or-nothing|append-only|BigInt|PKCE|Blob|localStorage|sessionStorage|DOSafe|NAPAS\d*|EMVCo|Supabase|Tingee|Vercel|Postgres|webhook|HMAC-SHA512|sub-merchant|Master\s+Merchant)\b|gemini-|DOS\s*Claw|bon\s+mat|4\s*lop\s*(?:kiem|bao\s*ve|duyet|an\s*toan)|Dang\s+nhap\s+bang\s+DOS\.Me|0%\s*giu\s*(?:ho\s*)?tien/i
const FORBIDDEN_ACRONYM_RE = /\b(?:RAM|AER|BIN|PII)\b/
const ACCENTED_RENT_TERM_RE = /(?<![\p{L}\p{N}\p{M}])thuê(?![\p{L}\p{N}\p{M}])(?!\s*TNDN)/giu
const ACCENTED_FACE_TERM_RE = /(?<![\p{L}\p{N}\p{M}])mặt(?![\p{L}\p{N}\p{M}])/giu
const AMBIGUOUS_SLUG_MIEN_THUE_RE = /(?<![\p{L}\p{N}])mien\s+thue(?![\p{L}\p{N}])(?!\s*TNDN)/iu
const AMBIGUOUS_SLUG_HOAN_THUE_RE = /(?<![\p{L}\p{N}])hoan\s+thue(?![\p{L}\p{N}])(?!\s*TNDN)/iu
const AMBIGUOUS_SLUG_RENT_OR_TAX_RE = /(?<![\p{L}\p{N}])(?:mien|hoan)\s+thue(?![\p{L}\p{N}])(?!\s*TNDN)/giu
const ACCENTED_MIEN_THUE_RENT_RE = /(?<![\p{L}\p{N}\p{M}])miễn\s+thuê(?![\p{L}\p{N}\p{M}])(?!\s*TNDN)/iu
const ACCENTED_HOAN_THUE_RENT_RE = /(?<![\p{L}\p{N}\p{M}])hoàn\s+thuê(?![\p{L}\p{N}\p{M}])(?!\s*TNDN)/iu

/** DESIGN.md semantic light palette aligned with `canvas-cards.ts`. */
const CARD_COLORS = {
  bg: "#FFFFFF",
  surface: "#F7F8FA",
  border: "#E6E8EC",
  text: "#111318",
  muted: "#5B6270",
  primary: "#047857",
  primarySoft: "#ECFDF5",
  accent: "#C2410C",
  accentSoft: "#FFF7ED",
  info: "#1D4ED8",
  infoSoft: "#EFF6FF",
  warning: "#B54708",
  warningSoft: "#FFFAEB",
} as const

export type CampaignUpdatesCardTone = "brand" | "accent" | "info" | "warning" | "neutral"

/**
 * Strictly public-aggregate input accepted by `buildCampaignUpdatesCardModel`.
 * Donor PII, emails, phones, CCCD, bank account numbers, transfer memos,
 * supporter-only locked updates, and `GV...` receipt codes are excluded at
 * the type level.
 */
export interface CampaignUpdatesCardInput {
  readonly campaignTitle: string
  readonly slug: string
  readonly campaignType: CampaignType
  readonly statusLabel?: string | null
  readonly isPrelaunch?: boolean
  readonly organizerName?: string | null
  readonly organizerVerified?: boolean
  readonly organizerKindLabel?: string | null
  readonly moneyStatus: MoneyProgressStatus
  readonly asset?: string | null
  readonly goalAmount?: number | null
  readonly raisedVnd?: number | null
  readonly goalProgressPercent?: number | null
  readonly disbursedVnd?: number | null
  readonly supportersCount?: number | null
  readonly evidenceCount?: number | null
  readonly unexplainedOutCount?: number | null
  readonly lastStatementAtText?: string | null
  readonly startsAtText?: string | null
  readonly endsAtText?: string | null
  readonly milestoneTotalCount?: number | null
  readonly milestoneReachedCount?: number | null
  readonly milestoneDisbursedCount?: number | null
  readonly nextMilestoneTitle?: string | null
  readonly nextMilestoneFundingPercent?: number | null
  readonly publishedUpdatesCount?: number | null
  readonly latestPublishedAtText?: string | null
  readonly displayOptions?: {
    readonly progress_bar?: boolean
    readonly backers_count?: boolean
  } | null
  readonly origin?: string | null
}

export interface CampaignUpdatesCardMetric {
  readonly label: string
  readonly valueText: string
  readonly subText: string
  readonly tone: CampaignUpdatesCardTone
}

export interface CampaignUpdatesCardModel {
  readonly width: typeof CAMPAIGN_UPDATES_CARD_SIZE
  readonly height: typeof CAMPAIGN_UPDATES_CARD_SIZE
  readonly slug: string
  readonly campaignTitle: string
  readonly organizerLabel: string | null
  readonly campaignType: CampaignType
  readonly isPrelaunch: boolean
  readonly isNonVnd: boolean
  readonly moneyStatus: MoneyProgressStatus
  readonly eyebrow: string
  readonly statusBadgeText: string
  readonly statusBadgeTone: CampaignUpdatesCardTone
  readonly metaLine: string
  readonly headlineLabel: string
  readonly headlineValueText: string
  readonly headlinePercentText: string | null
  readonly headlineSubText: string
  readonly progressPercent: number | null
  readonly metrics: readonly [
    CampaignUpdatesCardMetric,
    CampaignUpdatesCardMetric,
    CampaignUpdatesCardMetric,
    CampaignUpdatesCardMetric,
  ]
  readonly nextMilestoneLine: string | null
  readonly nextMilestonePercentText: string | null
  readonly caveatLines: readonly string[]
  readonly canonicalUpdatesUrl: string
  readonly shortUpdatesUrl: string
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
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[đĐðÐ]/g, "d")
}

function normalizeForGuard(raw: string): string {
  return raw
    .replace(INVISIBLE_CHARS_RE, "")
    .replace(EXTRA_INVISIBLE_FILLERS_RE, "")
    .normalize("NFKC")
    .normalize("NFC")
    .replace(/\s+/g, " ")
    .trim()
}

function normalizeEmDashes(raw: string): string {
  return raw
    .replace(/\s*\u2014\s*/g, " - ")
    .replace(/\s{2,}/g, " ")
    .trim()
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

function sanitizeUpdatesOrigin(origin?: string | null): string {
  const safe = sanitizeGiveShareOrigin(origin)
  try {
    const parsed = new URL(safe)
    const hostParts = parsed.hostname.toLowerCase().split(".")
    const subdomainText = hostParts.length > 2 ? hostParts.slice(0, -2).join(" ").replace(/-/g, " ") : ""
    if (subdomainText && (matchesLegalTaxClaim(subdomainText) || matchesForbiddenJargon(subdomainText))) {
      return CANONICAL_GIVE_SHARE_ORIGIN
    }
  } catch {
    return CANONICAL_GIVE_SHARE_ORIGIN
  }
  return safe
}

function stripSpoofedVerifiedClaims(raw: string): string {
  let cleaned = raw.normalize("NFC")
  let passes = 0
  while (passes < MAX_SPOOF_STRIP_PASSES) {
    const next = cleaned
      .replace(SPOOFED_VERIFIED_CLAIM_RE, " ")
      .replace(EMPTY_BRACKETS_RE, " ")
      .replace(/\s{2,}/g, " ")
      .replace(/^[\s\-\u2013\u2014·|,:;]+|[\s\-\u2013\u2014·|,:;]+$/g, "")
      .trim()
    passes += 1
    if (next === cleaned) return next
    cleaned = next
  }
  return ""
}

function isSafeSlugText(text: string, accentedCampaignTitle?: string | null): boolean {
  if (!text || text.includes("\u2014")) return false
  const normalized = normalizeForGuard(text)
  const spaced = normalized.replace(/-/g, " ")
  if (matchesLegalTaxClaim(normalized) || matchesForbiddenJargon(normalized) || matchesForbiddenJargon(spaced)) {
    return false
  }
  if (!matchesLegalTaxClaim(spaced)) return true

  // De-hyphenated Vietnamese slugs collapse "miễn thuê" -> "mien thue" (rent)
  // identically to "miễn thuế" (tax). Reject unambiguous matches (e.g. tt-96,
  // tndn, giam-thue) unconditionally, and allow ambiguous mien/hoan thue only
  // when the accented campaign title explicitly confirms benign rent usage.
  const withoutAmbiguous = spaced.replace(AMBIGUOUS_SLUG_RENT_OR_TAX_RE, " ")
  if (matchesLegalTaxClaim(withoutAmbiguous)) return false
  if (typeof accentedCampaignTitle !== "string") return false
  const normalizedTitle = normalizeForGuard(accentedCampaignTitle)
  if (!normalizedTitle || matchesLegalTaxClaim(normalizedTitle) || matchesForbiddenJargon(normalizedTitle)) {
    return false
  }
  if (AMBIGUOUS_SLUG_MIEN_THUE_RE.test(spaced) && !ACCENTED_MIEN_THUE_RENT_RE.test(normalizedTitle)) {
    return false
  }
  if (AMBIGUOUS_SLUG_HOAN_THUE_RE.test(spaced) && !ACCENTED_HOAN_THUE_RENT_RE.test(normalizedTitle)) {
    return false
  }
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

function isSafeSlugStrict(rawSlug: string | null | undefined, accentedCampaignTitle?: string | null): string | null {
  const safe = sanitizeCampaignShareSlug(rawSlug)
  if (!safe || !isSafeSlugText(safe, accentedCampaignTitle)) return null
  return safe
}

function sanitizePublicTitle(rawTitle: string | null | undefined, maxChars: number, fallback: string): string {
  if (typeof rawTitle !== "string") return fallback
  const preCleaned = normalizeEmDashes(rawTitle.replace(INVISIBLE_CHARS_RE, "").replace(EXTRA_INVISIBLE_FILLERS_RE, ""))
  if (!preCleaned || matchesLegalTaxClaim(normalizeForGuard(preCleaned))) return fallback
  const stripped = stripSpoofedVerifiedClaims(preCleaned)
  if (!stripped) return fallback
  // Scrub quotes / NFKC / PII at full length BEFORE stripping spoofed claims and truncating.
  const scrubbedFull = scrubCampaignShareTitle(stripped, 2000)
  if (!scrubbedFull) return fallback
  const deSpoofed = normalizeEmDashes(stripSpoofedVerifiedClaims(scrubbedFull))
  if (!deSpoofed || !isSafeIdentityText(deSpoofed)) return fallback
  const truncated = truncateCodePoints(deSpoofed, maxChars)
    .replace(/^[\s\-\u2013\u2014·|,:;]+|[\s\-\u2013\u2014·|,:;]+$/g, "")
    .trim()
  if (!truncated || !isSafeIdentityText(truncated)) return fallback
  return truncated
}

function sanitizeOrganizerName(rawName: string | null | undefined): string | null {
  if (typeof rawName !== "string") return null
  const preCleaned = normalizeEmDashes(rawName.replace(INVISIBLE_CHARS_RE, "").replace(EXTRA_INVISIBLE_FILLERS_RE, ""))
  if (!preCleaned || matchesLegalTaxClaim(normalizeForGuard(preCleaned))) return null
  const stripped = stripSpoofedVerifiedClaims(preCleaned)
  if (!stripped) return null
  const scrubbed = normalizeEmDashes(stripSpoofedVerifiedClaims(scrubOrganizerShareDisplayName(stripped)))
  if (!scrubbed || !isSafeIdentityText(scrubbed)) return null
  return scrubbed
}

function sanitizeKindLabel(raw: string | null | undefined): string | null {
  if (typeof raw !== "string") return null
  const trimmed = normalizeEmDashes(raw)
  return ALLOWED_KIND_LABELS.has(trimmed) ? trimmed : null
}

function sanitizeStatusLabel(
  raw: string | null | undefined,
  campaignType: CampaignType
): { label: string; tone: CampaignUpdatesCardTone } {
  const defaultTone: CampaignUpdatesCardTone = campaignType === "back" ? "accent" : "brand"
  if (typeof raw !== "string") return { label: "Công khai", tone: defaultTone }
  const key = normalizeForGuard(raw).toLowerCase()
  const entry = ALLOWED_STATUS_LABELS.get(key)
  if (!entry) return { label: "Công khai", tone: defaultTone }
  return {
    label: entry.label,
    tone: entry.tone === "brand" ? defaultTone : entry.tone,
  }
}

function sanitizeDisplayDate(raw: string | null | undefined): string | null {
  if (typeof raw !== "string") return null
  const trimmed = raw.trim()
  return SAFE_VIETNAM_DATE_RE.test(trimmed) ? trimmed : null
}

function normalizeAsset(
  rawAsset: string | null | undefined,
  explicitNonVnd: boolean
): { isNonVnd: boolean; safeDisplayCode: string | null } {
  if (typeof rawAsset !== "string") {
    return { isNonVnd: explicitNonVnd, safeDisplayCode: explicitNonVnd ? null : "VND" }
  }
  const trimmed = rawAsset.trim().toUpperCase()
  if (!trimmed || trimmed === "VND") {
    return { isNonVnd: explicitNonVnd, safeDisplayCode: explicitNonVnd ? null : "VND" }
  }
  const digitCount = trimmed.replace(/\D/g, "").length
  const isSafe =
    SAFE_ASSET_CODE_RE.test(trimmed) &&
    digitCount <= 2 &&
    !EMBEDDED_GV_ASSET_RE.test(trimmed) &&
    !BANNED_ASSET_CODE_RE.test(trimmed) &&
    !matchesLegalTaxClaim(trimmed) &&
    !matchesForbiddenJargon(trimmed) &&
    !containsGvCode(trimmed) &&
    detectTextPiiKinds(trimmed).length === 0
  return { isNonVnd: true, safeDisplayCode: isSafe ? trimmed : null }
}

function parseNonNegativeSafeIntOrNull(value: number | null | undefined): number | null {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) return null
  const truncated = Math.trunc(value)
  return truncated <= MAX_SAFE_COUNT ? truncated : null
}

function parseNonNegativeBigIntOrNull(value: number | null | undefined): bigint | null {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0) return null
  const parsed = BigInt(value)
  return parsed <= MAX_SAFE_VND_BIGINT ? parsed : null
}

function parsePercentOrNull(value: number | null | undefined): number | null {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0 || value > 100) return null
  return Math.floor(value)
}

function formatGroupedInt(value: number): string {
  return Math.trunc(value)
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, ".")
}

function formatCleanVndBigInt(amount: bigint): string {
  return formatVndBigInt(amount).replace(/\u00a0/g, " ")
}

function formatGoalAmountLabel(goalAmount: number | null, isNonVnd: boolean, safeAssetCode: string | null): string {
  if (goalAmount === null || goalAmount <= 0) return "Chưa công bố"
  if (isNonVnd) {
    return safeAssetCode ? `${formatGroupedInt(goalAmount)} ${safeAssetCode}` : "Đơn vị ngoài VND"
  }
  const big = parseNonNegativeBigIntOrNull(goalAmount)
  return big !== null ? formatCleanVndBigInt(big) : "Chưa công bố"
}

/** Builds a Decree-13-safe, `GV...`-free PNG filename strictly from a validated campaign slug. */
export function buildCampaignUpdatesCardFilename(slug?: string | null, accentedCampaignTitle?: string | null): string {
  const safeSlug = isSafeSlugStrict(slug, accentedCampaignTitle)
  if (!safeSlug) return CAMPAIGN_UPDATES_CARD_FILENAME_FALLBACK
  const candidate = `give-tien-do-${safeSlug}.png`
  if (!isSafeSlugText(candidate, accentedCampaignTitle)) return CAMPAIGN_UPDATES_CARD_FILENAME_FALLBACK
  return candidate
}

function isModelSafe(model: CampaignUpdatesCardModel): boolean {
  const stripUrl = (text: string) =>
    text.replaceAll(model.canonicalUpdatesUrl, CANONICAL_GIVE_SHARE_ORIGIN).replaceAll(model.shortUpdatesUrl, "give.vn")
  const stripMeta = (text: string) => {
    const withoutUrl = stripUrl(text)
    return model.organizerLabel ? withoutUrl.replaceAll(model.organizerLabel, "Đơn vị tổ chức") : withoutUrl
  }

  const systemEntries: { text: string; allowComputedPercent?: boolean }[] = [
    { text: model.eyebrow },
    { text: model.statusBadgeText },
    { text: stripMeta(model.metaLine) },
    { text: model.headlineLabel },
    { text: model.headlineValueText },
    ...(model.headlinePercentText ? [{ text: model.headlinePercentText, allowComputedPercent: true }] : []),
    { text: model.headlineSubText },
    ...model.metrics.flatMap((m) => [{ text: m.label }, { text: m.valueText }, { text: m.subText }]),
    ...(model.nextMilestonePercentText ? [{ text: model.nextMilestonePercentText, allowComputedPercent: true }] : []),
    ...model.caveatLines.map((text) => ({ text })),
    { text: model.qrEyebrow },
    { text: model.qrCaption },
    { text: model.privacyNote },
    { text: model.disclaimerLine },
    { text: stripUrl(model.footerLine) },
    { text: model.footerSubline },
  ]

  const milestoneSafe =
    model.nextMilestoneLine === null || isSafeIdentityText(model.nextMilestoneLine.replace(/^Mốc kế tiếp:\s*/, ""))

  return (
    isSafeSlugStrict(model.slug, model.campaignTitle) !== null &&
    isSafeIdentityText(model.campaignTitle) &&
    (model.organizerLabel === null || isSafeIdentityText(model.organizerLabel)) &&
    milestoneSafe &&
    isSafeSlugText(model.filename, model.campaignTitle) &&
    systemEntries.every((entry) => isSafeText(entry.text, { allowComputedPercent: entry.allowComputedPercent }))
  )
}

/**
 * Builds the pure, deterministic, Decree-13-safe view model for the 1080x1080
 * Campaign Progress & Milestone Card PNG on `/chien-dich/[slug]/cap-nhat`.
 *
 * Returns `null` (fail-closed) when `slug` is invalid/PII/`GV...`-tainted or
 * if assembled copy fails the Decree 13, `#1208` neutrality, jargon, or
 * zero-U+2014 gate.
 */
export function buildCampaignUpdatesCardModel(input: CampaignUpdatesCardInput): CampaignUpdatesCardModel | null {
  if (!input) return null

  const campaignTitle = sanitizePublicTitle(input.campaignTitle, 110, CAMPAIGN_UPDATES_CARD_DEFAULT_TITLE)
  const safeSlug = isSafeSlugStrict(input.slug, campaignTitle)
  if (!safeSlug) return null

  const campaignType: CampaignType = input.campaignType === "back" ? "back" : "give"
  const safeOrigin = sanitizeUpdatesOrigin(input.origin)
  const canonicalUpdatesUrl = `${safeOrigin}/chien-dich/${safeSlug}/cap-nhat`
  const shortUpdatesUrl = canonicalUpdatesUrl.replace(/^https:\/\//, "")

  const showProgressBar = input.displayOptions?.progress_bar !== false
  const showSupportersCount = input.displayOptions?.backers_count !== false

  const cleanOrganizerName = sanitizeOrganizerName(input.organizerName)
  const isVerified = input.organizerVerified === true && cleanOrganizerName !== null
  const organizerKindLabel = sanitizeKindLabel(input.organizerKindLabel)
  const organizerLabel = cleanOrganizerName ? `${cleanOrganizerName}${isVerified ? " (Đã xác minh)" : ""}` : null

  const isPrelaunch = input.isPrelaunch === true || input.moneyStatus === "prelaunch"
  const assetInfo = normalizeAsset(input.asset, input.moneyStatus === "non_vnd")
  const isNonVnd = !isPrelaunch && assetInfo.isNonVnd
  const effectiveMoneyStatus: MoneyProgressStatus = isPrelaunch
    ? "prelaunch"
    : isNonVnd
      ? "non_vnd"
      : input.moneyStatus === "available"
        ? "available"
        : "unavailable"

  const goalAmount = parseNonNegativeSafeIntOrNull(input.goalAmount)
  const goalBigInt = parseNonNegativeBigIntOrNull(input.goalAmount)
  const candidateRaisedVnd = effectiveMoneyStatus === "available" ? parseNonNegativeBigIntOrNull(input.raisedVnd) : null

  // Effective live money requires valid `raisedVnd` so we never fabricate 0 ₫ or leak milestone counts.
  const hasLiveMoney = effectiveMoneyStatus === "available" && candidateRaisedVnd !== null
  const resolvedMoneyStatus: MoneyProgressStatus = isPrelaunch
    ? "prelaunch"
    : isNonVnd
      ? "non_vnd"
      : hasLiveMoney
        ? "available"
        : "unavailable"

  const raisedVnd = resolvedMoneyStatus === "available" ? candidateRaisedVnd : null
  const disbursedVnd = resolvedMoneyStatus === "available" ? parseNonNegativeBigIntOrNull(input.disbursedVnd) : null
  const supportersCount =
    resolvedMoneyStatus === "available" ? parseNonNegativeSafeIntOrNull(input.supportersCount) : null
  const evidenceCount = resolvedMoneyStatus === "available" ? parseNonNegativeSafeIntOrNull(input.evidenceCount) : null
  const isUnexplainedMalformed =
    resolvedMoneyStatus === "available" &&
    input.unexplainedOutCount !== undefined &&
    (typeof input.unexplainedOutCount !== "number" ||
      !Number.isInteger(input.unexplainedOutCount) ||
      input.unexplainedOutCount < 0)
  const unexplainedOutCount =
    resolvedMoneyStatus === "available" && !isUnexplainedMalformed
      ? (parseNonNegativeSafeIntOrNull(input.unexplainedOutCount) ?? 0)
      : 0

  const milestoneTotal = parseNonNegativeSafeIntOrNull(input.milestoneTotalCount) ?? 0
  const milestoneReachedRaw =
    resolvedMoneyStatus === "available" ? parseNonNegativeSafeIntOrNull(input.milestoneReachedCount) : null
  const milestoneReached =
    milestoneReachedRaw !== null && milestoneTotal > 0 ? Math.min(milestoneReachedRaw, milestoneTotal) : null
  const milestoneDisbursedRaw =
    resolvedMoneyStatus === "available" ? parseNonNegativeSafeIntOrNull(input.milestoneDisbursedCount) : null
  const milestoneDisbursed =
    milestoneDisbursedRaw !== null && milestoneTotal > 0 ? Math.min(milestoneDisbursedRaw, milestoneTotal) : null
  const publishedUpdatesCount = parseNonNegativeSafeIntOrNull(input.publishedUpdatesCount) ?? 0

  const startsAtText = sanitizeDisplayDate(input.startsAtText)
  const endsAtText = sanitizeDisplayDate(input.endsAtText)
  const lastStatementAtText = sanitizeDisplayDate(input.lastStatementAtText)
  const latestPublishedAtText = sanitizeDisplayDate(input.latestPublishedAtText)

  let computedProgressPercent: number | null = null
  if (showProgressBar && hasLiveMoney && raisedVnd !== null && goalBigInt !== null && goalBigInt > 0n) {
    const derived = Math.min(100, Number((raisedVnd * 100n) / goalBigInt))
    const callerPct = parsePercentOrNull(input.goalProgressPercent)
    computedProgressPercent = callerPct !== null ? Math.min(callerPct, derived) : derived
  }

  // Headline progress block
  let headlineLabel: string
  let headlineValueText: string
  let headlinePercentText: string | null = null
  let headlineSubText: string

  if (resolvedMoneyStatus === "prelaunch") {
    headlineLabel = "MỤC TIÊU DỰ KIẾN (SẮP RA MẮT)"
    headlineValueText = formatGoalAmountLabel(goalAmount, assetInfo.isNonVnd, assetInfo.safeDisplayCode)
    const scheduleParts: string[] = []
    if (startsAtText) scheduleParts.push(`Dự kiến mở ${startsAtText}`)
    if (endsAtText) scheduleParts.push(`Kết thúc ${endsAtText}`)
    headlineSubText =
      scheduleParts.length > 0
        ? `${scheduleParts.join(" · ")} · Chưa mở nhận ủng hộ`
        : "Số tiền gây quỹ sẽ công khai ngay khi chiến dịch bắt đầu"
  } else if (resolvedMoneyStatus === "non_vnd") {
    headlineLabel = "MỤC TIÊU CHIẾN DỊCH (NGOÀI VND)"
    headlineValueText = formatGoalAmountLabel(goalAmount, true, assetInfo.safeDisplayCode)
    headlineSubText = "Không quy đổi sang VND; xem số liệu gốc trực tiếp trên sao kê công khai"
  } else if (resolvedMoneyStatus === "unavailable" || raisedVnd === null) {
    headlineLabel = "MỤC TIÊU CHIẾN DỊCH (VND)"
    headlineValueText = formatGoalAmountLabel(goalAmount, false, "VND")
    headlineSubText = "Tạm ẩn số tiền đã nhận khi chưa tải đủ tổng thu chi công khai"
  } else {
    headlineLabel = campaignType === "back" ? "TỔNG CAM KẾT HIỆN TẠI (VND)" : "ĐÃ GÂY QUỸ TỪ SAO KÊ CÔNG KHAI"
    headlineValueText = formatCleanVndBigInt(raisedVnd)
    headlinePercentText = computedProgressPercent !== null ? `${computedProgressPercent}%` : null
    const subParts: string[] = []
    if (goalBigInt !== null && goalBigInt > 0n) {
      subParts.push(`Mục tiêu ${formatCleanVndBigInt(goalBigInt)}`)
    }
    if (campaignType === "back") {
      subParts.push("Cam kết, chưa phải tiền đã nhận")
    } else if (lastStatementAtText) {
      subParts.push(`Sao kê tới ${lastStatementAtText}`)
    }
    headlineSubText = subParts.length > 0 ? subParts.join(" · ") : "Đối chiếu trực tiếp từ sao kê công khai"
  }

  // 2x2 metric grid
  const supporterLabel = campaignType === "back" ? "NGƯỜI ĐỒNG HÀNH" : "NGƯỜI ỦNG HỘ"
  const supporterMetric: CampaignUpdatesCardMetric =
    resolvedMoneyStatus === "prelaunch"
      ? { label: supporterLabel, valueText: "Chưa mở", subText: "Sắp mở gây quỹ", tone: "info" }
      : resolvedMoneyStatus === "non_vnd"
        ? { label: supporterLabel, valueText: "Xem gốc", subText: "Đơn vị ngoài VND", tone: "neutral" }
        : !showSupportersCount
          ? { label: supporterLabel, valueText: "Đã ẩn", subText: "Theo thiết lập chiến dịch", tone: "neutral" }
          : supportersCount !== null
            ? {
                label: supporterLabel,
                valueText: formatGroupedInt(supportersCount),
                subText:
                  supportersCount === 0
                    ? campaignType === "back"
                      ? "Chưa ghi nhận người đồng hành"
                      : "Chưa ghi nhận lượt ủng hộ"
                    : "Đã ghi nhận công khai",
                tone: supportersCount > 0 ? "brand" : "neutral",
              }
            : { label: supporterLabel, valueText: "Chưa có", subText: "Chưa tải đủ tổng hợp", tone: "neutral" }

  const disbursedMetric: CampaignUpdatesCardMetric =
    resolvedMoneyStatus === "prelaunch"
      ? { label: "ĐÃ GIẢI NGÂN", valueText: "Chưa mở", subText: "Ẩn tới khi bắt đầu", tone: "neutral" }
      : resolvedMoneyStatus === "non_vnd"
        ? { label: "ĐÃ GIẢI NGÂN", valueText: "Xem gốc", subText: "Đơn vị ngoài VND", tone: "neutral" }
        : disbursedVnd !== null
          ? {
              label: "ĐÃ GIẢI NGÂN",
              valueText: formatCleanVndBigInt(disbursedVnd),
              subText:
                unexplainedOutCount > 0 || isUnexplainedMalformed
                  ? "Cần đối chiếu khoản chi"
                  : evidenceCount !== null && evidenceCount > 0
                    ? `${formatGroupedInt(evidenceCount)} chứng từ công khai`
                    : disbursedVnd === 0n
                      ? "Chưa phát sinh khoản chi"
                      : "Từ sao kê công khai",
              tone:
                unexplainedOutCount > 0 || isUnexplainedMalformed ? "warning" : disbursedVnd > 0n ? "brand" : "neutral",
            }
          : { label: "ĐÃ GIẢI NGÂN", valueText: "Chưa có", subText: "Chưa tải đủ tổng hợp", tone: "neutral" }

  const milestoneMetric: CampaignUpdatesCardMetric =
    milestoneTotal <= 0
      ? {
          label: "MỐC ĐÃ ĐẠT",
          valueText: "Không đặt mốc",
          subText: "Chiến dịch không chia mốc",
          tone: "neutral",
        }
      : resolvedMoneyStatus === "prelaunch"
        ? {
            label: "LỘ TRÌNH MỐC",
            valueText: `${formatGroupedInt(milestoneTotal)} mốc`,
            subText: "Mở khóa sau khi gây quỹ",
            tone: "info",
          }
        : resolvedMoneyStatus === "non_vnd"
          ? {
              label: "LỘ TRÌNH MỐC",
              valueText: `${formatGroupedInt(milestoneTotal)} mốc`,
              subText: "Không quy đổi VND",
              tone: "neutral",
            }
          : milestoneReached !== null
            ? {
                label: "MỐC ĐÃ ĐẠT",
                valueText: `${formatGroupedInt(milestoneReached)} / ${formatGroupedInt(milestoneTotal)}`,
                subText:
                  milestoneDisbursed !== null && milestoneDisbursed > 0
                    ? `${formatGroupedInt(milestoneDisbursed)} mốc đã giải ngân`
                    : milestoneReached === milestoneTotal
                      ? campaignType === "back"
                        ? "Đã đạt ngưỡng cam kết mọi mốc"
                        : "Đã đạt ngưỡng gây quỹ mọi mốc"
                      : campaignType === "back"
                        ? "Tính theo tổng cam kết"
                        : "Tính theo tổng thu sao kê",
                tone: milestoneReached > 0 ? "brand" : "neutral",
              }
            : {
                label: "LỘ TRÌNH MỐC",
                valueText: `${formatGroupedInt(milestoneTotal)} mốc`,
                subText: "Chưa tải đủ tiến độ mở khóa",
                tone: "neutral",
              }

  const updatesMetric: CampaignUpdatesCardMetric = {
    label: "CẬP NHẬT ĐÃ ĐĂNG",
    valueText: formatGroupedInt(publishedUpdatesCount),
    subText: latestPublishedAtText
      ? `Gần nhất ${latestPublishedAtText}`
      : publishedUpdatesCount > 0
        ? "Nhật ký công khai"
        : "Chưa đăng cập nhật mới",
    tone: "neutral",
  }

  // Next milestone line (omitted in pre-launch, non-VND, and unavailable states)
  let nextMilestoneLine: string | null = null
  let nextMilestonePercentText: string | null = null
  if (resolvedMoneyStatus === "available" && typeof input.nextMilestoneTitle === "string") {
    const cleanNextTitle = sanitizePublicTitle(input.nextMilestoneTitle, 72, "")
    if (cleanNextTitle) {
      nextMilestoneLine = `Mốc kế tiếp: ${cleanNextTitle}`
      const pct = parsePercentOrNull(input.nextMilestoneFundingPercent)
      if (pct !== null) {
        nextMilestonePercentText = `${pct}%`
      }
    }
  }

  // Honest caveat lines
  const caveatLines: string[] = []
  if (resolvedMoneyStatus === "non_vnd") {
    caveatLines.push(
      assetInfo.safeDisplayCode
        ? `Lưu ý: chiến dịch dùng đơn vị ${assetInfo.safeDisplayCode} (ngoài VND); không quy đổi sang VND, vui lòng xem trên sao kê gốc.`
        : "Lưu ý: chiến dịch dùng đơn vị ngoài VND; vui lòng xem trực tiếp trên sao kê gốc."
    )
  } else if (resolvedMoneyStatus === "unavailable") {
    caveatLines.push(
      "Lưu ý: chưa tải đủ tổng thu chi công khai lúc này nên tạm ẩn thanh tiến độ thay vì hiển thị số liệu chưa đầy đủ."
    )
  } else if (unexplainedOutCount > 0) {
    caveatLines.push(
      `Lưu ý: còn ${formatGroupedInt(unexplainedOutCount)} khoản chi chưa giải trình công khai; đối chiếu trực tiếp trên sao kê gốc.`
    )
  } else if (isUnexplainedMalformed) {
    caveatLines.push("Lưu ý: chưa xác định đủ số khoản chi chưa giải trình; đối chiếu trực tiếp trên sao kê gốc.")
  }

  const eyebrow = campaignType === "back" ? "HÀNH TRÌNH & CẬP NHẬT DỰ ÁN" : "TIẾN ĐỘ & CẬP NHẬT CHIẾN DỊCH"
  const resolvedStatus = sanitizeStatusLabel(input.statusLabel, campaignType)
  let statusBadgeText: string
  let statusBadgeTone: CampaignUpdatesCardTone
  let badgeOverriddenByWarning = false
  if (resolvedMoneyStatus === "prelaunch") {
    statusBadgeText = "Sắp ra mắt"
    statusBadgeTone = "info"
  } else if (resolvedMoneyStatus === "non_vnd") {
    statusBadgeText = "Ngoài VND"
    statusBadgeTone = "warning"
    badgeOverriddenByWarning = true
  } else if (resolvedMoneyStatus === "unavailable") {
    statusBadgeText = "Đang cập nhật"
    statusBadgeTone = "warning"
    badgeOverriddenByWarning = true
  } else if (unexplainedOutCount > 0 || isUnexplainedMalformed) {
    statusBadgeText = "Cần đối chiếu"
    statusBadgeTone = "warning"
    badgeOverriddenByWarning = true
  } else {
    statusBadgeText = resolvedStatus.label
    statusBadgeTone = resolvedStatus.tone
  }

  const metaParts: string[] = []
  if (badgeOverriddenByWarning && resolvedStatus.label !== "Công khai") {
    metaParts.push(resolvedStatus.label)
  }
  if (organizerLabel) {
    metaParts.push(organizerKindLabel ? `${organizerLabel} · ${organizerKindLabel}` : organizerLabel)
  }
  if (latestPublishedAtText) {
    metaParts.push(`Cập nhật ${latestPublishedAtText}`)
  } else if (lastStatementAtText) {
    metaParts.push(`Sao kê ${lastStatementAtText}`)
  }
  metaParts.push(shortUpdatesUrl)

  const model: CampaignUpdatesCardModel = {
    width: CAMPAIGN_UPDATES_CARD_SIZE,
    height: CAMPAIGN_UPDATES_CARD_SIZE,
    slug: safeSlug,
    campaignTitle,
    organizerLabel,
    campaignType,
    isPrelaunch: resolvedMoneyStatus === "prelaunch",
    isNonVnd: resolvedMoneyStatus === "non_vnd",
    moneyStatus: resolvedMoneyStatus,
    eyebrow,
    statusBadgeText,
    statusBadgeTone,
    metaLine: metaParts.join(" · "),
    headlineLabel,
    headlineValueText,
    headlinePercentText,
    headlineSubText,
    progressPercent: computedProgressPercent,
    metrics: [supporterMetric, disbursedMetric, milestoneMetric, updatesMetric],
    nextMilestoneLine,
    nextMilestonePercentText,
    caveatLines,
    canonicalUpdatesUrl,
    shortUpdatesUrl,
    qr: encodeQrMatrix(canonicalUpdatesUrl),
    qrEyebrow: CAMPAIGN_UPDATES_CARD_QR_EYEBROW,
    qrCaption: CAMPAIGN_UPDATES_CARD_QR_CAPTION,
    privacyNote: CAMPAIGN_UPDATES_CARD_PRIVACY_NOTE,
    disclaimerLine: campaignType === "back" ? CAMPAIGN_UPDATES_CARD_DISCLAIMER_BACK : CAMPAIGN_UPDATES_CARD_DISCLAIMER,
    footerLine: `${shortUpdatesUrl} · Hành trình & cập nhật công khai`,
    footerSubline: CAMPAIGN_UPDATES_CARD_FOOTER_SUBLINE,
    filename: buildCampaignUpdatesCardFilename(safeSlug, campaignTitle),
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

function resolveToneColors(tone: CampaignUpdatesCardTone): { bg: string; fg: string } {
  switch (tone) {
    case "brand":
      return { bg: CARD_COLORS.primarySoft, fg: CARD_COLORS.primary }
    case "accent":
      return { bg: CARD_COLORS.accentSoft, fg: CARD_COLORS.accent }
    case "info":
      return { bg: CARD_COLORS.infoSoft, fg: CARD_COLORS.info }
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
 * Renders the crisp 1080x1080 Campaign Progress & Milestone Card PNG onto
 * `canvas` using `DESIGN.md` semantic light colors, Be Vietnam Pro typography
 * via `resolveCanvasSansFont()`, and zero external network requests.
 *
 * Returns `false` if a 2D canvas context is unavailable.
 */
export function renderCampaignUpdatesCardCanvas(canvas: HTMLCanvasElement, model: CampaignUpdatesCardModel): boolean {
  const size = CAMPAIGN_UPDATES_CARD_SIZE
  canvas.width = size
  canvas.height = size
  const ctx = canvas.getContext("2d")
  if (!ctx) return false

  const sansFont = resolveCanvasSansFont()
  const padX = 64
  const contentW = size - padX * 2
  const accentColor =
    model.statusBadgeTone === "warning"
      ? CARD_COLORS.warning
      : model.campaignType === "back"
        ? CARD_COLORS.accent
        : CARD_COLORS.primary

  // 1. White canvas + top rule
  ctx.fillStyle = CARD_COLORS.bg
  ctx.fillRect(0, 0, size, size)
  ctx.fillStyle = accentColor
  ctx.fillRect(0, 0, size, 14)

  // 2. Header row: eyebrow + status badge + collision-bounded Give wordmark
  const headerY = 36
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
  let cursorY = 92
  ctx.textAlign = "left"
  ctx.textBaseline = "top"
  ctx.font = `700 34px ${sansFont}`
  ctx.fillStyle = CARD_COLORS.text
  const titleLines = wrapCanvasLines(ctx, model.campaignTitle, contentW, 2)
  for (const line of titleLines) {
    ctx.fillText(line, padX, cursorY)
    cursorY += 42
  }

  cursorY += 4
  ctx.font = `500 18px ${sansFont}`
  ctx.fillStyle = CARD_COLORS.muted
  const metaLine = wrapCanvasLines(ctx, model.metaLine, contentW, 1)[0] ?? model.metaLine
  ctx.fillText(metaLine, padX, cursorY, contentW)

  // 4. Headline progress box (progress bar rendered ONLY when honest live VND % exists)
  const progressY = Math.max(cursorY + 28, 208)
  const progressH = model.progressPercent !== null ? 114 : 94
  fillRoundedRect(ctx, padX, progressY, contentW, progressH, 12, CARD_COLORS.surface, CARD_COLORS.border, 2)

  ctx.textAlign = "left"
  ctx.textBaseline = "top"
  ctx.font = `700 15px ${sansFont}`
  ctx.fillStyle = CARD_COLORS.muted
  ctx.fillText(model.headlineLabel, padX + 24, progressY + 12, contentW - 48)

  const percentReserve = model.headlinePercentText ? 116 : 0
  drawFittedSingleLine(
    ctx,
    model.headlineValueText,
    padX + 24,
    progressY + 34,
    contentW - 48 - percentReserve,
    sansFont,
    34,
    18,
    "700",
    CARD_COLORS.text
  )

  if (model.headlinePercentText) {
    ctx.textAlign = "right"
    ctx.font = `700 32px ${sansFont}`
    ctx.fillStyle = model.campaignType === "back" ? CARD_COLORS.accent : CARD_COLORS.primary
    ctx.fillText(model.headlinePercentText, padX + contentW - 24, progressY + 35)
    ctx.textAlign = "left"
  }

  const subY = progressY + 72
  ctx.font = `500 15px ${sansFont}`
  ctx.fillStyle = CARD_COLORS.muted
  const subLine = wrapCanvasLines(ctx, model.headlineSubText, contentW - 48, 1)[0] ?? model.headlineSubText
  ctx.fillText(subLine, padX + 24, subY, contentW - 48)

  if (model.progressPercent !== null) {
    const barY = progressY + 94
    const barH = 10
    const barW = contentW - 48
    fillRoundedRect(ctx, padX + 24, barY, barW, barH, 4, CARD_COLORS.border)
    const fillW = Math.round((barW * Math.max(0, Math.min(100, model.progressPercent))) / 100)
    if (fillW > 0) {
      fillRoundedRect(
        ctx,
        padX + 24,
        barY,
        Math.max(10, fillW),
        barH,
        4,
        model.campaignType === "back" ? CARD_COLORS.accent : CARD_COLORS.primary
      )
    }
  }

  // 5. 2x2 Milestone & Transparency Metric Grid
  const gridTopY = progressY + progressH + 10
  const colGap = 20
  const rowGap = 10
  const colW = Math.floor((contentW - colGap) / 2)
  const tileH = 90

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

    fillRoundedRect(ctx, x, y, colW, tileH, 10, fill, stroke, 2)

    ctx.textAlign = "left"
    ctx.textBaseline = "top"
    ctx.font = `700 15px ${sansFont}`
    ctx.fillStyle = labelColor
    const labelText = wrapCanvasLines(ctx, metric.label, colW - 40, 1)[0] ?? metric.label
    ctx.fillText(labelText, x + 20, y + 10, colW - 40)

    drawFittedSingleLine(ctx, metric.valueText, x + 20, y + 30, colW - 40, sansFont, 28, 16, "700", valueColor)

    ctx.font = `500 15px ${sansFont}`
    ctx.fillStyle = metric.tone === "warning" ? CARD_COLORS.warning : CARD_COLORS.muted
    const metricSub = wrapCanvasLines(ctx, metric.subText, colW - 40, 1)[0] ?? metric.subText
    ctx.fillText(metricSub, x + 20, y + 63, colW - 40)
  })

  // 6. Optional next milestone strip and honest caveat banner (bounded above QR panel)
  const noteY = 858
  const noteH = 90
  const hasSecondaryBanner = model.caveatLines.length > 0 || model.nextMilestoneLine !== null
  const qrPanelH = hasSecondaryBanner ? 196 : 212
  const qrPanelY = noteY - 10 - qrPanelH

  let stripCursorY = gridTopY + tileH * 2 + rowGap + 8
  if (model.nextMilestoneLine !== null && stripCursorY + 36 <= qrPanelY - 10) {
    const stripH = 36
    fillRoundedRect(ctx, padX, stripCursorY, contentW, stripH, 8, CARD_COLORS.infoSoft)
    ctx.textAlign = "left"
    ctx.textBaseline = "middle"
    const pctLabel = model.nextMilestonePercentText ? `${model.nextMilestonePercentText} mục tiêu mốc` : ""
    ctx.font = `700 15px ${sansFont}`
    const pctLabelWidth = pctLabel ? Math.min(200, Math.ceil(ctx.measureText(pctLabel).width)) : 0
    const pctReserve = pctLabel ? pctLabelWidth + 24 : 0
    ctx.font = `600 16px ${sansFont}`
    ctx.fillStyle = CARD_COLORS.info
    const nextLine =
      wrapCanvasLines(ctx, model.nextMilestoneLine, contentW - 40 - pctReserve, 1)[0] ?? model.nextMilestoneLine
    ctx.fillText(nextLine, padX + 20, stripCursorY + stripH / 2 + 1, contentW - 40 - pctReserve)
    if (pctLabel) {
      ctx.textAlign = "right"
      ctx.font = `700 15px ${sansFont}`
      ctx.fillText(pctLabel, padX + contentW - 20, stripCursorY + stripH / 2 + 1, pctLabelWidth)
      ctx.textAlign = "left"
    }
    stripCursorY += stripH + 6
  }

  if (model.caveatLines.length > 0) {
    const caveatAvailH = qrPanelY - 10 - stripCursorY
    if (caveatAvailH >= 36) {
      const lineH = 20
      const padY = 10
      const maxLines = Math.max(1, Math.floor((caveatAvailH - padY * 2) / lineH))
      ctx.font = `500 15px ${sansFont}`
      ctx.textBaseline = "top"
      const wrappedCaveats: string[] = []
      for (const raw of model.caveatLines) {
        const remaining = maxLines - wrappedCaveats.length
        if (remaining <= 0) break
        const lines = wrapCanvasLines(ctx, raw, contentW - 40, Math.min(2, remaining))
        wrappedCaveats.push(...lines.slice(0, remaining))
      }
      if (wrappedCaveats.length > 0) {
        const boxH = Math.min(caveatAvailH, wrappedCaveats.length * lineH + padY * 2)
        fillRoundedRect(ctx, padX, stripCursorY, contentW, boxH, 8, CARD_COLORS.warningSoft)
        ctx.fillStyle = CARD_COLORS.warning
        wrappedCaveats.forEach((line, idx) => {
          ctx.fillText(line, padX + 20, stripCursorY + padY + idx * lineH, contentW - 40)
        })
      }
    }
  }

  // 7. Non-payment QR Verification Panel (explicitly NOT VietQR)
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
    model.shortUpdatesUrl,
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

  // 9. Footer bar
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
