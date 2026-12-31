import { resolveCanvasSansFont, wrapCanvasLines } from "./canvas-cards"
import { CANONICAL_GIVE_SHARE_ORIGIN, sanitizeGiveShareOrigin } from "./give-share-origin"
import type { OrganizerDirectoryEntry, OrganizerDirectorySnapshot } from "./organizer-directory"
import {
  ORGANIZER_DIRECTORY_EMBED_FALLBACK_NAME,
  sanitizeOrganizerEmbedDisplayName,
  sanitizeOrganizerEmbedHandle,
} from "./organizer-directory-embed"
import { detectTextPiiKinds, INVISIBLE_CHARS_RE } from "./pii-guard"

/**
 * Pure view-model builder, share-caption formatter, and 100% browser-local
 * HTML5 Canvas 2D renderer for the `/to-chuc` 1080x1080 PNG Organizer Directory
 * Benchmark Card ("Danh bạ người tổ chức minh bạch", Give v122E, DOS/Give#1627).
 *
 * Strict invariants:
 * - Zero `server-only`, Node, Supabase, React, or AI SDK imports; zero network
 *   requests; 0 VND Vercel AI Gateway spend.
 * - Lookbehind-free regexes only (Safari < 16.4 safe).
 * - Exact `BigInt` integer VND arithmetic and separation (zero floating-point
 *   drift even above `Number.MAX_SAFE_INTEGER`).
 * - Strict mirror of `organizer-directory.ts` money & honesty invariants:
 *   VND-only sums, `totalVerifiedRaisedVnd`, `totalDisbursedVnd`,
 *   `disbursementsExplainedPercent` floored and capped at `99%` whenever
 *   `totalUnexplainedOutCount > 0` (or unexplained delta/malformed), and `null`
 *   when `totalDisbursedVnd === 0`.
 * - Honest fallback charter card when `snapshot === null` or has `0` valid
 *   organizers (never fabricates `0 ₫`, `0 người tổ chức`, or `0%`).
 * - Explicit `isTruncated` and `excludedNonVndCampaignCount` disclosures.
 * - Strict Decree 13/2023/ND-CP zero-PII, zero-`GV...`, zero `organizer_id` /
 *   `legal_name`, `#1208` legal/tax neutrality, zero banned jargon, and zero
 *   U+2014 em-dashes in any rendered text, caption, or filename.
 */

export const ORGANIZER_DIRECTORY_CARD_SIZE = 1080 as const
export const ORGANIZER_DIRECTORY_CARD_FILENAME = "give-danh-ba-nguoi-to-chuc.png"
export const ORGANIZER_DIRECTORY_CARD_PATH = "/to-chuc"
export const ORGANIZER_DIRECTORY_CARD_DEFAULT_LIMIT = 5000
export const ORGANIZER_DIRECTORY_CARD_TOP_LIMIT = 3

export const ORGANIZER_DIRECTORY_CARD_EYEBROW = "DANH BẠ MINH BẠCH"
export const ORGANIZER_DIRECTORY_CARD_LIVE_TITLE = "Danh bạ người tổ chức minh bạch"
export const ORGANIZER_DIRECTORY_CARD_CHARTER_TITLE = "Nguyên tắc công khai người tổ chức"
export const ORGANIZER_DIRECTORY_CARD_FOOTER_LINE = "give.vn/to-chuc · 0% phí nền tảng · Give không giữ tiền"
export const ORGANIZER_DIRECTORY_CARD_DISCLAIMER =
  "Tổng hợp từ sao kê công khai của các người tổ chức trên Give.vn (không chứa thông tin cá nhân theo Nghị định 13/2023). Không thay thế tư vấn pháp lý hay thuế chính thức."

export type OrganizerDirectoryAmountLike = bigint | number | string

export interface OrganizerDirectoryCardEntryInput {
  readonly handle: string
  readonly displayName: string
  readonly kind: "organization" | "individual"
  readonly verificationStatus: "verified" | "pending" | "rejected" | "unverified"
  readonly publicCampaignCount: number
  readonly liveCampaignCount?: number | null
  readonly completedCampaignCount?: number | null
  readonly totalVerifiedRaisedVnd: OrganizerDirectoryAmountLike | null
  readonly totalDisbursedVnd: OrganizerDirectoryAmountLike | null
  readonly totalExplainedOutVnd: OrganizerDirectoryAmountLike | null
  readonly totalUnexplainedOutCount: number
  readonly disbursementsExplainedPercent: number | null
  readonly publishedImpactReportCount?: number | null
  readonly totalContributorsCount?: number | null
  readonly excludedNonVndCampaignCount?: number | null
}

export interface OrganizerDirectoryCardSummarySeed {
  readonly organizerCount: number
  readonly verifiedOrganizerCount: number
  readonly organizationCount: number
  readonly individualCount: number
  readonly totalPublicCampaignCount: number
  readonly totalLiveCampaignCount: number
  readonly totalPublishedImpactReportCount: number
  readonly totalContributorsCount: number
  /** Exact decimal integer VND strings, or null when malformed/unknown (JSON-safe across Server -> Client boundary). */
  readonly totalVerifiedRaisedVnd: string | null
  readonly totalDisbursedVnd: string | null
  readonly totalExplainedOutVnd: string | null
  readonly totalUnexplainedOutCount: number
  readonly disbursementsExplainedPercent: number | null
  readonly excludedNonVndCampaignCount: number
  readonly hasUncertainUnexplained?: boolean
  readonly hasUncertainAmounts?: boolean
  readonly hasUncertainExcludedNonVnd?: boolean
}

export interface OrganizerDirectoryCardSnapshotInput {
  readonly organizers: readonly OrganizerDirectoryCardEntryInput[]
  readonly summary?: OrganizerDirectoryCardSummarySeed | null
  readonly scannedCampaignCount?: number | null
  readonly excludedNonVndCampaignCount?: number | null
  readonly isTruncated?: boolean
  readonly limit?: number | null
  readonly generatedAt?: string | null
}

/** Plain JSON-serializable seed passed from `/to-chuc` Server Component to client export button. */
export interface OrganizerDirectoryCardSeed {
  readonly organizers: readonly {
    readonly handle: string
    readonly displayName: string
    readonly kind: "organization" | "individual"
    readonly verificationStatus: "verified" | "pending" | "rejected" | "unverified"
    readonly publicCampaignCount: number
    readonly liveCampaignCount: number
    readonly completedCampaignCount: number
    readonly totalVerifiedRaisedVnd: string | null
    readonly totalDisbursedVnd: string | null
    readonly totalExplainedOutVnd: string | null
    readonly totalUnexplainedOutCount: number
    readonly disbursementsExplainedPercent: number | null
    readonly publishedImpactReportCount: number
    readonly totalContributorsCount: number
    readonly excludedNonVndCampaignCount: number
  }[]
  readonly summary: OrganizerDirectoryCardSummarySeed
  readonly scannedCampaignCount: number
  readonly excludedNonVndCampaignCount: number
  readonly isTruncated: boolean
  readonly limit: number
  readonly generatedAt: string | null
}

/** Compile-time check ensuring `OrganizerDirectoryEntry` and `OrganizerDirectorySnapshot` are directly assignable. */
type _AssertEntryAssignable = OrganizerDirectoryEntry extends OrganizerDirectoryCardEntryInput ? true : never
type _AssertSnapshotAssignable = OrganizerDirectorySnapshot extends OrganizerDirectoryCardSnapshotInput ? true : never
const _assertTypes: readonly [_AssertEntryAssignable, _AssertSnapshotAssignable] = [true, true]
void _assertTypes

export type OrganizerDirectoryCardTone = "brand" | "warning" | "neutral"
export type OrganizerDirectoryCardMode = "live" | "charter"
export type OrganizerDirectoryCardFallbackReason = "unavailable" | "empty" | "guard"

export interface OrganizerDirectoryCardInput {
  readonly snapshot?: OrganizerDirectoryCardSnapshotInput | null
  readonly origin?: string | null
  readonly limit?: number | null
  /** Forces the canonical guard charter card regardless of inputs. */
  readonly forceGuard?: boolean
}

export interface OrganizerDirectoryCardMetric {
  readonly label: string
  readonly valueText: string
  readonly subText: string
  readonly tone: OrganizerDirectoryCardTone
}

export interface OrganizerDirectoryCardTopOrganizerRow {
  readonly handle: string
  readonly displayName: string
  readonly isVerified: boolean
  readonly raisedText: string
  readonly explainedText: string
  readonly explainedTone: OrganizerDirectoryCardTone
  readonly raisedBigInt: bigint | null
  readonly unexplainedOutCount: number
}

export interface OrganizerDirectoryCardPrinciple {
  readonly index: number
  readonly title: string
  readonly body: string
}

export interface OrganizerDirectoryCardModel {
  readonly width: typeof ORGANIZER_DIRECTORY_CARD_SIZE
  readonly height: typeof ORGANIZER_DIRECTORY_CARD_SIZE
  readonly mode: OrganizerDirectoryCardMode
  readonly fallbackReason: OrganizerDirectoryCardFallbackReason | null
  readonly filename: string
  readonly canonicalUrl: string
  readonly eyebrow: string
  readonly statusBadgeText: string
  readonly statusBadgeTone: OrganizerDirectoryCardTone
  readonly title: string
  readonly subtitle: string
  readonly metrics:
    | readonly [
        OrganizerDirectoryCardMetric,
        OrganizerDirectoryCardMetric,
        OrganizerDirectoryCardMetric,
        OrganizerDirectoryCardMetric,
      ]
    | null
  readonly topOrganizers: readonly OrganizerDirectoryCardTopOrganizerRow[]
  readonly principles: readonly OrganizerDirectoryCardPrinciple[] | null
  readonly caveatLines: readonly string[]
  readonly disclaimer: string
  readonly footerLine: string
  readonly footerSubline: string
  /** Exact BigInt VND separation exposed for deterministic auditing/testing. */
  readonly exactAmounts: {
    readonly totalVerifiedRaisedVnd: bigint | null
    readonly totalDisbursedVnd: bigint | null
    readonly totalExplainedOutVnd: bigint | null
    readonly totalUnexplainedOutVnd: bigint | null
  } | null
}

const DECIMAL_UINT_RE = /^\d{1,19}$/
const MAX_VND_BIGINT = 1_000_000_000_000_000_000n
const MAX_SAFE_COUNT = Number.MAX_SAFE_INTEGER
const VIETNAM_OFFSET_MS = 7 * 60 * 60 * 1000
const ISO_DATE_PATTERN =
  /^(\d{4})-(\d{2})-(\d{2})(?:[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}(?::?\d{2})?))?$/i
const COMPUTED_PERCENT_VALUE_RE = /^(?:100|[1-9]?\d)%$/

// Lookbehind-free GV code checks for Safari < 16.4 safety.
const GV_DEMO_CODE_SAFE_RE =
  /(?:^|[^\p{L}0-9])GV[-\u2010-\u2015\u2212]DEMO[-\u2010-\u2015\u2212][A-Z0-9]{2,12}(?![\p{L}0-9])/iu
const GV_RECEIPT_CODE_SAFE_RE = /(?:^|[^\p{L}0-9])GV[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{6,10}(?![\p{L}0-9])/iu

// Lookbehind-free Vietnamese accent disambiguation helpers for #1208 & jargon guards.
const ACCENTED_RENT_TERM_RE = /(^|[^\p{L}\p{N}\p{M}])thuê(?![\p{L}\p{N}\p{M}])(?!\s*TNDN)/giu
const ACCENTED_FACE_TERM_RE = /(^|[^\p{L}\p{N}\p{M}])mặt(?![\p{L}\p{N}\p{M}])/giu

const FORBIDDEN_LEGAL_TAX_RE =
  /\b20\s*%|TT\s*96(?:\/2015)?|Thông tư\s*96|Thong tu\s*96|96\/2015|thuế\s*TNDN|thue\s*TNDN|(?:^|[^\p{L}\p{N}])khấu\s*trừ(?![\p{L}\p{N}])(?:\s+thuế(?![\p{L}\p{N}]))?|(?:^|[^\p{L}\p{N}])khau\s*tru(?![\p{L}\p{N}])(?:\s+thue(?![\p{L}\p{N}]))?|giảm\s*thuế|giam\s*thue|miễn\s*thuế|mien\s*thue|hoàn\s*thuế|hoan\s*thue|tiết kiệm\s*thuế|tiet kiem\s*thue|ưu\s*đãi\s*thuế|uu\s*dai\s*thue|chứng nhận chính thức|chung nhan chinh thuc|được cấp phép|duoc cap phep|đã được duyệt pháp lý|da duoc duyet phap ly/iu
const FORBIDDEN_LEGAL_TAX_ACRONYM_RE = /\bCIT\b/
const FORBIDDEN_JARGON_RE =
  /\b(?:AI Gateway|zero-custody|all-or-nothing|append-only|BigInt|localStorage|sessionStorage|DOSafe|NAPAS\d*|EMVCo|Supabase|Tingee|Vercel|Postgres|webhook|HMAC-SHA512|sub-merchant|Master Merchant)\b|gemini-|DOS\s*Claw|bốn mắt|bon mat|4\s*lớp\s*(?:kiểm|bảo\s*vệ|duyệt|an\s*toàn)|4\s*lop\s*(?:kiem|bao\s*ve|duyet|an\s*toan)|Đăng nhập bằng DOS\.Me|Dang nhap bang DOS\.Me|0%\s*giữ\s*(?:hộ\s*)?tiền|0%\s*giu\s*(?:ho\s*)?tien/i
const FORBIDDEN_JARGON_ACRONYM_RE = /\b(?:RAM|BIN|AER|PII|PKCE)\b/

/** DESIGN.md semantic light palette for crisp Zalo / Facebook 1080x1080 export cards. */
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

const CHARTER_PRINCIPLES: readonly OrganizerDirectoryCardPrinciple[] = [
  {
    index: 1,
    title: "Tài khoản riêng theo Nghị định 93/2021",
    body: "Mỗi chiến dịch dùng một tài khoản ngân hàng riêng biệt; tiền ủng hộ đi thẳng vào tài khoản chiến dịch.",
  },
  {
    index: 2,
    title: "0% phí nền tảng · Give không giữ tiền",
    body: "Give không đứng làm tài khoản trung gian và không thu phí từ bất kỳ khoản đóng góp nào của cộng đồng.",
  },
  {
    index: 3,
    title: "So sánh công khai theo sao kê thực",
    body: "Mỗi hồ sơ người tổ chức đều công khai tỷ lệ chi tiêu đã giải trình kèm CSV / JSON để tự đối chiếu.",
  },
] as const

function containsGvCodeSafe(text: string): boolean {
  return GV_DEMO_CODE_SAFE_RE.test(text) || GV_RECEIPT_CODE_SAFE_RE.test(text)
}

function foldAsciiForGuard(raw: string): string {
  return raw
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[đĐðÐ]/g, "d")
}

function isSafeCardText(
  text: string,
  options?: { allowComputedPercent?: boolean; skipJargonCheck?: boolean }
): boolean {
  if (!text || text.includes("\u2014")) return false
  const cleaned = text.replace(INVISIBLE_CHARS_RE, "")
  const nfkc = cleaned.normalize("NFKC").normalize("NFC")
  const folded = foldAsciiForGuard(nfkc)
  const foldedForTax = foldAsciiForGuard(nfkc.replace(ACCENTED_RENT_TERM_RE, "$1_rent_"))
  const foldedForJargon = foldAsciiForGuard(nfkc.replace(ACCENTED_FACE_TERM_RE, "$1_face_"))
  if (detectTextPiiKinds(cleaned).length > 0 || detectTextPiiKinds(folded).length > 0) return false
  if (containsGvCodeSafe(cleaned) || containsGvCodeSafe(folded)) return false
  if (
    options?.skipJargonCheck !== true &&
    (FORBIDDEN_JARGON_RE.test(cleaned) ||
      FORBIDDEN_JARGON_RE.test(nfkc) ||
      FORBIDDEN_JARGON_RE.test(foldedForJargon) ||
      FORBIDDEN_JARGON_ACRONYM_RE.test(cleaned) ||
      FORBIDDEN_JARGON_ACRONYM_RE.test(nfkc))
  ) {
    return false
  }
  const isBareComputedPercent = options?.allowComputedPercent === true && COMPUTED_PERCENT_VALUE_RE.test(cleaned)
  if (
    !isBareComputedPercent &&
    (FORBIDDEN_LEGAL_TAX_RE.test(cleaned) ||
      FORBIDDEN_LEGAL_TAX_RE.test(nfkc) ||
      FORBIDDEN_LEGAL_TAX_RE.test(foldedForTax) ||
      FORBIDDEN_LEGAL_TAX_ACRONYM_RE.test(cleaned) ||
      FORBIDDEN_LEGAL_TAX_ACRONYM_RE.test(nfkc))
  ) {
    return false
  }
  return true
}

function parseNonNegativeBigIntOrNull(value: OrganizerDirectoryAmountLike | null | undefined): bigint | null {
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

function isMalformedNonNullishAmount(value: OrganizerDirectoryAmountLike | null | undefined): boolean {
  if (value === null || value === undefined) return false
  return parseNonNegativeBigIntOrNull(value) === null
}

function parseNonNegativeIntOrNull(value: number | null | undefined): number | null {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0 || !Number.isInteger(value)) return null
  return Math.min(MAX_SAFE_COUNT, value)
}

function parsePositiveCeilCount(value: number | null | undefined): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) return 0
  return Math.min(MAX_SAFE_COUNT, Math.ceil(value))
}

function parsePositiveLimitOrNull(value: number | null | undefined): number | null {
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) return null
  const truncated = Math.trunc(value)
  return truncated > 0 ? Math.min(MAX_SAFE_COUNT, truncated) : null
}

function isMalformedNonNullishCount(value: number | null | undefined): boolean {
  if (value === null || value === undefined) return false
  return typeof value !== "number" || !Number.isFinite(value) || value < 0
}

function formatGroupedInt(value: number): string {
  return Math.trunc(value)
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, ".")
}

function formatGroupedBigInt(amount: bigint): string {
  const digits = (amount < 0n ? 0n : amount).toString()
  return digits.replace(/\B(?=(\d{3})+(?!\d))/g, ".")
}

function formatCleanVndBigInt(amount: bigint): string {
  return `${formatGroupedBigInt(amount)} ₫`
}

function displayHostPath(canonicalUrl: string): string {
  try {
    const parsed = new URL(canonicalUrl)
    return `${parsed.host}${parsed.pathname}`
  } catch {
    return canonicalUrl.replace(/^https?:\/\//i, "")
  }
}

function buildTruncatedCaveatLine(limit: number | null | undefined): string {
  const parsed = parsePositiveLimitOrNull(limit)
  if (parsed !== null) {
    return `Phạm vi tổng hợp: mới tính ${formatGroupedInt(parsed)} chiến dịch công khai đầu tiên trên hệ thống.`
  }
  return "Phạm vi tổng hợp: mới tính một phần các chiến dịch công khai đầu tiên trên hệ thống."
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

function resolveExactExplainedPercent({
  callerPercent,
  disbursedVnd,
  explainedOutVnd,
  hasMalformedDisbursed,
  hasMalformedExplainedOut,
  hasUnexplained,
  unexplainedCountKnown,
}: {
  callerPercent: number | null | undefined
  disbursedVnd: bigint | null
  explainedOutVnd: bigint | null
  hasMalformedDisbursed: boolean
  hasMalformedExplainedOut: boolean
  hasUnexplained: boolean
  unexplainedCountKnown: boolean
}): number | null {
  if (
    callerPercent === null ||
    disbursedVnd === 0n ||
    disbursedVnd === null ||
    hasMalformedDisbursed ||
    hasMalformedExplainedOut ||
    !unexplainedCountKnown
  ) {
    return null
  }

  const computedFromBigInt =
    disbursedVnd > 0n && explainedOutVnd !== null
      ? Number(((explainedOutVnd > disbursedVnd ? disbursedVnd : explainedOutVnd) * 100n) / disbursedVnd)
      : null

  let rawPercent: number | null = null
  if (
    typeof callerPercent === "number" &&
    Number.isFinite(callerPercent) &&
    callerPercent >= 0 &&
    callerPercent <= 100
  ) {
    const flooredCaller = Math.floor(callerPercent)
    rawPercent = computedFromBigInt !== null ? Math.min(flooredCaller, computedFromBigInt) : flooredCaller
  } else if (callerPercent === undefined && computedFromBigInt !== null) {
    rawPercent = computedFromBigInt
  }

  if (rawPercent === null) return null
  if (hasUnexplained) {
    return Math.min(99, Math.max(0, rawPercent))
  }
  return Math.min(100, Math.max(0, rawPercent))
}

interface AggregatedDirectoryData {
  organizerCount: number
  verifiedOrganizerCount: number
  organizationCount: number
  individualCount: number
  totalPublicCampaignCount: number
  totalLiveCampaignCount: number
  totalPublishedImpactReportCount: number
  totalContributorsCount: number
  totalVerifiedRaisedVnd: bigint | null
  totalDisbursedVnd: bigint | null
  totalExplainedOutVnd: bigint | null
  totalUnexplainedOutCount: number
  disbursementsExplainedPercent: number | null
  excludedNonVndCampaignCount: number
  hasUncertainUnexplained: boolean
  hasUncertainAmounts: boolean
  hasUncertainExcludedNonVnd: boolean
  hasUnexplainedDelta: boolean
  topOrganizers: OrganizerDirectoryCardTopOrganizerRow[]
}

interface RankedCandidate {
  /** Safe navigable handle for public display, or null when the handle itself is unsafe/PII/GV-like. */
  safeHandle: string | null
  displayName: string
  kind: "organization" | "individual"
  isVerified: boolean
  publicCampaignCount: number
  liveCampaignCount: number
  completedCampaignCount: number
  publishedImpactReportCount: number
  totalContributorsCount: number
  verifiedRaised: bigint | null
  disbursed: bigint | null
  explained: bigint | null
  unexplainedCount: number
  explainedPercent: number | null
  hasUnexplained: boolean
  excludedNonVnd: number
}

interface AnalyzedEntries {
  /** Every unique organizer entry (never drops unsafe handles or filtered names from money totals). */
  allEntries: RankedCandidate[]
  /** Ranked subset with safe public handles eligible for `topOrganizers` display. */
  displayableRanked: RankedCandidate[]
  hasUncertainAmounts: boolean
  hasUncertainUnexplained: boolean
}

function analyzeEntries(entries: readonly OrganizerDirectoryCardEntryInput[]): AnalyzedEntries {
  const seenKeys = new Set<string>()
  const allEntries: RankedCandidate[] = []
  const displayableRanked: RankedCandidate[] = []
  let hasUncertainAmounts = false
  let hasUncertainUnexplained = false

  for (let i = 0; i < entries.length; i++) {
    const entry = entries[i]
    if (!entry) continue

    const rawHandle = typeof entry.handle === "string" ? entry.handle.trim().toLowerCase() : ""
    const dedupeKey = rawHandle || `__idx_${i}`
    if (seenKeys.has(dedupeKey)) continue
    seenKeys.add(dedupeKey)

    const sanitizedHandle = sanitizeOrganizerEmbedHandle(entry.handle)
    const safeHandle = sanitizedHandle && !containsGvCodeSafe(sanitizedHandle) ? sanitizedHandle : null

    const isVerified = entry.verificationStatus === "verified"
    const scrubbedName = sanitizeOrganizerEmbedDisplayName(entry.displayName, { isVerified })
    const displayName = isSafeCardText(scrubbedName) ? scrubbedName : ORGANIZER_DIRECTORY_EMBED_FALLBACK_NAME

    const publicCampaignCount = parseNonNegativeIntOrNull(entry.publicCampaignCount) ?? 0
    const liveCampaignCount = parseNonNegativeIntOrNull(entry.liveCampaignCount) ?? 0
    const completedCampaignCount = parseNonNegativeIntOrNull(entry.completedCampaignCount) ?? 0
    const publishedImpactReportCount = parseNonNegativeIntOrNull(entry.publishedImpactReportCount) ?? 0
    const totalContributorsCount = parseNonNegativeIntOrNull(entry.totalContributorsCount) ?? 0
    const excludedNonVnd = parsePositiveCeilCount(entry.excludedNonVndCampaignCount)

    const verifiedRaised = parseNonNegativeBigIntOrNull(entry.totalVerifiedRaisedVnd)
    const disbursed = parseNonNegativeBigIntOrNull(entry.totalDisbursedVnd)
    const rawExplained = parseNonNegativeBigIntOrNull(entry.totalExplainedOutVnd)
    const explained =
      rawExplained !== null ? (disbursed !== null && rawExplained > disbursed ? disbursed : rawExplained) : null

    const hasMalformedRaised =
      entry.totalVerifiedRaisedVnd === null || isMalformedNonNullishAmount(entry.totalVerifiedRaisedVnd)
    const hasMalformedDisbursed =
      entry.totalDisbursedVnd === null || isMalformedNonNullishAmount(entry.totalDisbursedVnd)
    const hasMalformedExplained =
      entry.totalExplainedOutVnd === null || isMalformedNonNullishAmount(entry.totalExplainedOutVnd)
    if (hasMalformedRaised || hasMalformedDisbursed || hasMalformedExplained) {
      hasUncertainAmounts = true
    }

    const hasMalformedUnexplainedCount = isMalformedNonNullishCount(entry.totalUnexplainedOutCount)
    const isUnexplainedMissing = entry.totalUnexplainedOutCount === null || entry.totalUnexplainedOutCount === undefined
    if (hasMalformedUnexplainedCount || isUnexplainedMissing) {
      hasUncertainUnexplained = true
    }

    const unexplainedCount = parsePositiveCeilCount(entry.totalUnexplainedOutCount)
    const deltaUnexplained = disbursed !== null && explained !== null && disbursed > 0n && explained < disbursed
    const rowHasUnexplained =
      unexplainedCount > 0 || hasMalformedUnexplainedCount || isUnexplainedMissing || deltaUnexplained

    const explainedPercent = resolveExactExplainedPercent({
      callerPercent: entry.disbursementsExplainedPercent,
      disbursedVnd: disbursed,
      explainedOutVnd: explained,
      hasMalformedDisbursed,
      hasMalformedExplainedOut: hasMalformedExplained,
      hasUnexplained: rowHasUnexplained,
      unexplainedCountKnown: !isUnexplainedMissing && !hasMalformedUnexplainedCount,
    })

    const candidate: RankedCandidate = {
      safeHandle,
      displayName,
      kind: entry.kind === "organization" ? "organization" : "individual",
      isVerified,
      publicCampaignCount,
      liveCampaignCount,
      completedCampaignCount,
      publishedImpactReportCount,
      totalContributorsCount,
      verifiedRaised,
      disbursed,
      explained,
      unexplainedCount,
      explainedPercent,
      hasUnexplained: rowHasUnexplained,
      excludedNonVnd,
    }
    allEntries.push(candidate)
    if (safeHandle !== null) {
      displayableRanked.push(candidate)
    }
  }

  // Matches `organizer-directory.ts` default `"transparency"` ranking.
  displayableRanked.sort((a, b) => {
    const aRate = a.explainedPercent ?? -1
    const bRate = b.explainedPercent ?? -1
    if (bRate !== aRate) return bRate - aRate
    const aVer = a.isVerified ? 1 : 0
    const bVer = b.isVerified ? 1 : 0
    if (bVer !== aVer) return bVer - aVer
    if (b.publishedImpactReportCount !== a.publishedImpactReportCount) {
      return b.publishedImpactReportCount - a.publishedImpactReportCount
    }
    const aRaised = a.verifiedRaised ?? -1n
    const bRaised = b.verifiedRaised ?? -1n
    if (bRaised !== aRaised) return bRaised > aRaised ? 1 : -1
    if (b.liveCampaignCount !== a.liveCampaignCount) return b.liveCampaignCount - a.liveCampaignCount
    if (b.publicCampaignCount !== a.publicCampaignCount) return b.publicCampaignCount - a.publicCampaignCount
    return (a.safeHandle ?? "").localeCompare(b.safeHandle ?? "")
  })

  return { allEntries, displayableRanked, hasUncertainAmounts, hasUncertainUnexplained }
}

function toTopOrganizerRows(candidates: readonly RankedCandidate[]): OrganizerDirectoryCardTopOrganizerRow[] {
  const rows: OrganizerDirectoryCardTopOrganizerRow[] = []
  for (const c of candidates) {
    if (rows.length >= ORGANIZER_DIRECTORY_CARD_TOP_LIMIT) break
    if (!c.safeHandle) continue
    rows.push({
      handle: c.safeHandle,
      displayName: c.displayName,
      isVerified: c.isVerified,
      raisedText: c.verifiedRaised !== null ? formatCleanVndBigInt(c.verifiedRaised) : "Chưa có VND",
      explainedText: c.explainedPercent !== null ? `${c.explainedPercent}%` : "Chưa có",
      explainedTone:
        c.explainedPercent === null ? "neutral" : c.explainedPercent === 100 && !c.hasUnexplained ? "brand" : "warning",
      raisedBigInt: c.verifiedRaised,
      unexplainedOutCount: c.unexplainedCount,
    })
  }
  return rows
}

function aggregateFromAnalyzed(
  analyzed: AnalyzedEntries,
  snapshot: OrganizerDirectoryCardSnapshotInput
): AggregatedDirectoryData {
  const { allEntries, displayableRanked, hasUncertainAmounts, hasUncertainUnexplained } = analyzed
  const snapshotExcludedNonVnd = parsePositiveCeilCount(snapshot.excludedNonVndCampaignCount)
  let entryExcludedSum = 0
  let verifiedOrganizerCount = 0
  let organizationCount = 0
  let individualCount = 0
  let totalPublicCampaignCount = 0
  let totalLiveCampaignCount = 0
  let totalPublishedImpactReportCount = 0
  let totalContributorsCount = 0
  let totalVerifiedRaisedVnd = 0n
  let totalDisbursedVnd = 0n
  let totalExplainedOutVnd = 0n
  let totalUnexplainedOutCount = 0
  const hasUncertainExcludedNonVnd = isMalformedNonNullishCount(snapshot.excludedNonVndCampaignCount)
  let hasUnexplainedDelta = false

  for (const c of allEntries) {
    if (c.isVerified) verifiedOrganizerCount += 1
    if (c.kind === "organization") {
      organizationCount += 1
    } else {
      individualCount += 1
    }
    totalPublicCampaignCount = Math.min(MAX_SAFE_COUNT, totalPublicCampaignCount + c.publicCampaignCount)
    totalLiveCampaignCount = Math.min(MAX_SAFE_COUNT, totalLiveCampaignCount + c.liveCampaignCount)
    totalPublishedImpactReportCount = Math.min(
      MAX_SAFE_COUNT,
      totalPublishedImpactReportCount + c.publishedImpactReportCount
    )
    totalContributorsCount = Math.min(MAX_SAFE_COUNT, totalContributorsCount + c.totalContributorsCount)
    entryExcludedSum = Math.min(MAX_SAFE_COUNT, entryExcludedSum + c.excludedNonVnd)
    totalUnexplainedOutCount = Math.min(MAX_SAFE_COUNT, totalUnexplainedOutCount + c.unexplainedCount)

    if (c.verifiedRaised !== null) totalVerifiedRaisedVnd += c.verifiedRaised
    if (c.disbursed !== null) totalDisbursedVnd += c.disbursed
    if (c.explained !== null) totalExplainedOutVnd += c.explained
    if (c.disbursed !== null && c.explained !== null && c.disbursed > 0n && c.explained < c.disbursed) {
      hasUnexplainedDelta = true
    }
  }

  const clampedExplained = totalExplainedOutVnd > totalDisbursedVnd ? totalDisbursedVnd : totalExplainedOutVnd
  const hasUnexplained = totalUnexplainedOutCount > 0 || hasUncertainUnexplained || hasUnexplainedDelta
  const disbursementsExplainedPercent = resolveExactExplainedPercent({
    callerPercent: undefined,
    disbursedVnd: hasUncertainAmounts ? null : totalDisbursedVnd,
    explainedOutVnd: hasUncertainAmounts ? null : clampedExplained,
    hasMalformedDisbursed: hasUncertainAmounts,
    hasMalformedExplainedOut: hasUncertainAmounts,
    hasUnexplained,
    unexplainedCountKnown: !hasUncertainUnexplained,
  })

  return {
    organizerCount: allEntries.length,
    verifiedOrganizerCount,
    organizationCount,
    individualCount,
    totalPublicCampaignCount,
    totalLiveCampaignCount,
    totalPublishedImpactReportCount,
    totalContributorsCount,
    totalVerifiedRaisedVnd: hasUncertainAmounts ? null : totalVerifiedRaisedVnd,
    totalDisbursedVnd: hasUncertainAmounts ? null : totalDisbursedVnd,
    totalExplainedOutVnd: hasUncertainAmounts ? null : clampedExplained,
    totalUnexplainedOutCount,
    disbursementsExplainedPercent,
    excludedNonVndCampaignCount: Math.max(snapshotExcludedNonVnd, entryExcludedSum),
    hasUncertainUnexplained,
    hasUncertainAmounts,
    hasUncertainExcludedNonVnd,
    hasUnexplainedDelta,
    topOrganizers: toTopOrganizerRows(displayableRanked),
  }
}

function aggregateFromEntries(snapshot: OrganizerDirectoryCardSnapshotInput): AggregatedDirectoryData {
  return aggregateFromAnalyzed(analyzeEntries(snapshot.organizers ?? []), snapshot)
}

function aggregateFromSummarySeed(snapshot: OrganizerDirectoryCardSnapshotInput): AggregatedDirectoryData {
  const s = snapshot.summary!
  const analyzed = analyzeEntries(snapshot.organizers ?? [])
  const totalVerifiedRaisedVnd = parseNonNegativeBigIntOrNull(s.totalVerifiedRaisedVnd)
  const totalDisbursedVnd = parseNonNegativeBigIntOrNull(s.totalDisbursedVnd)
  const rawExplained = parseNonNegativeBigIntOrNull(s.totalExplainedOutVnd)
  const clampedExplained =
    rawExplained !== null
      ? totalDisbursedVnd !== null && rawExplained > totalDisbursedVnd
        ? totalDisbursedVnd
        : rawExplained
      : null

  const hasUncertainAmounts =
    Boolean(s.hasUncertainAmounts) ||
    s.totalVerifiedRaisedVnd === null ||
    s.totalDisbursedVnd === null ||
    s.totalExplainedOutVnd === null ||
    isMalformedNonNullishAmount(s.totalVerifiedRaisedVnd) ||
    isMalformedNonNullishAmount(s.totalDisbursedVnd) ||
    isMalformedNonNullishAmount(s.totalExplainedOutVnd)
  const hasUncertainUnexplained =
    Boolean(s.hasUncertainUnexplained) ||
    isMalformedNonNullishCount(s.totalUnexplainedOutCount) ||
    s.totalUnexplainedOutCount === null ||
    s.totalUnexplainedOutCount === undefined
  const totalUnexplainedOutCount = parsePositiveCeilCount(s.totalUnexplainedOutCount)
  const hasUnexplainedDelta =
    totalDisbursedVnd !== null &&
    clampedExplained !== null &&
    totalDisbursedVnd > 0n &&
    clampedExplained < totalDisbursedVnd
  const hasUnexplained = totalUnexplainedOutCount > 0 || hasUncertainUnexplained || hasUnexplainedDelta

  const disbursementsExplainedPercent = resolveExactExplainedPercent({
    callerPercent: s.disbursementsExplainedPercent,
    disbursedVnd: hasUncertainAmounts ? null : totalDisbursedVnd,
    explainedOutVnd: hasUncertainAmounts ? null : clampedExplained,
    hasMalformedDisbursed: hasUncertainAmounts,
    hasMalformedExplainedOut: hasUncertainAmounts,
    hasUnexplained,
    unexplainedCountKnown: !hasUncertainUnexplained,
  })

  return {
    organizerCount: parseNonNegativeIntOrNull(s.organizerCount) ?? 0,
    verifiedOrganizerCount: parseNonNegativeIntOrNull(s.verifiedOrganizerCount) ?? 0,
    organizationCount: parseNonNegativeIntOrNull(s.organizationCount) ?? 0,
    individualCount: parseNonNegativeIntOrNull(s.individualCount) ?? 0,
    totalPublicCampaignCount: parseNonNegativeIntOrNull(s.totalPublicCampaignCount) ?? 0,
    totalLiveCampaignCount: parseNonNegativeIntOrNull(s.totalLiveCampaignCount) ?? 0,
    totalPublishedImpactReportCount: parseNonNegativeIntOrNull(s.totalPublishedImpactReportCount) ?? 0,
    totalContributorsCount: parseNonNegativeIntOrNull(s.totalContributorsCount) ?? 0,
    totalVerifiedRaisedVnd: hasUncertainAmounts ? null : totalVerifiedRaisedVnd,
    totalDisbursedVnd: hasUncertainAmounts ? null : totalDisbursedVnd,
    totalExplainedOutVnd: hasUncertainAmounts ? null : clampedExplained,
    totalUnexplainedOutCount,
    disbursementsExplainedPercent,
    excludedNonVndCampaignCount: Math.max(
      parsePositiveCeilCount(s.excludedNonVndCampaignCount),
      parsePositiveCeilCount(snapshot.excludedNonVndCampaignCount)
    ),
    hasUncertainUnexplained,
    hasUncertainAmounts,
    hasUncertainExcludedNonVnd:
      Boolean(s.hasUncertainExcludedNonVnd) || isMalformedNonNullishCount(snapshot.excludedNonVndCampaignCount),
    hasUnexplainedDelta,
    topOrganizers: toTopOrganizerRows(analyzed.displayableRanked),
  }
}

/**
 * Compresses a full `OrganizerDirectorySnapshot` into a constant-size,
 * JSON-serializable, Decree-13-safe seed for `<OrganizerDirectoryCardExportButton />`.
 * Avoids sending hundreds of organizer rows or any `BigInt` across the RSC boundary,
 * and preserves `null` for malformed/unknown amounts so seed-vs-direct parity holds.
 */
export function buildOrganizerDirectoryCardSeed(
  snapshot: OrganizerDirectorySnapshot | null,
  options?: { limit?: number | null }
): OrganizerDirectoryCardSeed | null {
  if (!snapshot) return null
  const limit = parsePositiveLimitOrNull(options?.limit) ?? ORGANIZER_DIRECTORY_CARD_DEFAULT_LIMIT
  const analyzed = analyzeEntries(snapshot.organizers)
  const agg = aggregateFromAnalyzed(analyzed, snapshot)

  return {
    organizers: analyzed.displayableRanked.slice(0, ORGANIZER_DIRECTORY_CARD_TOP_LIMIT).map((c) => ({
      handle: c.safeHandle!,
      displayName: c.displayName,
      kind: c.kind,
      verificationStatus: c.isVerified ? "verified" : "unverified",
      publicCampaignCount: c.publicCampaignCount,
      liveCampaignCount: c.liveCampaignCount,
      completedCampaignCount: c.completedCampaignCount,
      totalVerifiedRaisedVnd: c.verifiedRaised !== null ? c.verifiedRaised.toString() : null,
      totalDisbursedVnd: c.disbursed !== null ? c.disbursed.toString() : null,
      totalExplainedOutVnd: c.explained !== null ? c.explained.toString() : null,
      totalUnexplainedOutCount: c.unexplainedCount,
      disbursementsExplainedPercent: c.explainedPercent,
      publishedImpactReportCount: c.publishedImpactReportCount,
      totalContributorsCount: c.totalContributorsCount,
      excludedNonVndCampaignCount: c.excludedNonVnd,
    })),
    summary: {
      organizerCount: agg.organizerCount,
      verifiedOrganizerCount: agg.verifiedOrganizerCount,
      organizationCount: agg.organizationCount,
      individualCount: agg.individualCount,
      totalPublicCampaignCount: agg.totalPublicCampaignCount,
      totalLiveCampaignCount: agg.totalLiveCampaignCount,
      totalPublishedImpactReportCount: agg.totalPublishedImpactReportCount,
      totalContributorsCount: agg.totalContributorsCount,
      totalVerifiedRaisedVnd: agg.totalVerifiedRaisedVnd !== null ? agg.totalVerifiedRaisedVnd.toString() : null,
      totalDisbursedVnd: agg.totalDisbursedVnd !== null ? agg.totalDisbursedVnd.toString() : null,
      totalExplainedOutVnd: agg.totalExplainedOutVnd !== null ? agg.totalExplainedOutVnd.toString() : null,
      totalUnexplainedOutCount: agg.totalUnexplainedOutCount,
      disbursementsExplainedPercent: agg.disbursementsExplainedPercent,
      excludedNonVndCampaignCount: agg.excludedNonVndCampaignCount,
      hasUncertainUnexplained: agg.hasUncertainUnexplained,
      hasUncertainAmounts: agg.hasUncertainAmounts,
      hasUncertainExcludedNonVnd: agg.hasUncertainExcludedNonVnd,
    },
    scannedCampaignCount: parseNonNegativeIntOrNull(snapshot.scannedCampaignCount) ?? 0,
    excludedNonVndCampaignCount: agg.excludedNonVndCampaignCount,
    isTruncated: Boolean(snapshot.isTruncated),
    limit,
    generatedAt: typeof snapshot.generatedAt === "string" ? snapshot.generatedAt : null,
  }
}

function buildCharterModel(
  safeOrigin: string,
  reason: OrganizerDirectoryCardFallbackReason,
  caveatLines: readonly string[] = []
): OrganizerDirectoryCardModel {
  const canonicalUrl = `${safeOrigin}${ORGANIZER_DIRECTORY_CARD_PATH}`
  const subtitle =
    reason === "unavailable"
      ? "Số liệu trực tiếp tạm chưa tải được. Nguyên tắc minh bạch không giữ tiền luôn áp dụng cho mọi người tổ chức."
      : reason === "empty"
        ? "Chưa có người tổ chức công khai nào trên hệ thống. Nguyên tắc minh bạch luôn áp dụng từ chiến dịch đầu tiên."
        : "Mọi người tổ chức công khai trên Give.vn đều tuân thủ nguyên tắc tách bạch tài khoản và công khai sao kê."

  return {
    width: ORGANIZER_DIRECTORY_CARD_SIZE,
    height: ORGANIZER_DIRECTORY_CARD_SIZE,
    mode: "charter",
    fallbackReason: reason,
    filename: ORGANIZER_DIRECTORY_CARD_FILENAME,
    canonicalUrl,
    eyebrow: ORGANIZER_DIRECTORY_CARD_EYEBROW,
    statusBadgeText: "Không giữ tiền hộ",
    statusBadgeTone: "brand",
    title: ORGANIZER_DIRECTORY_CARD_CHARTER_TITLE,
    subtitle,
    metrics: null,
    topOrganizers: [],
    principles: CHARTER_PRINCIPLES,
    caveatLines,
    disclaimer: ORGANIZER_DIRECTORY_CARD_DISCLAIMER,
    footerLine: ORGANIZER_DIRECTORY_CARD_FOOTER_LINE,
    footerSubline: `${displayHostPath(canonicalUrl)} · Sổ cái mở give.vn/minh-bach`,
    exactAmounts: null,
  }
}

function collectModelStringsWithMeta(
  model: OrganizerDirectoryCardModel
): { text: string; allowComputedPercent?: boolean; skipJargonCheck?: boolean }[] {
  return [
    { text: model.filename, skipJargonCheck: true },
    { text: model.canonicalUrl, skipJargonCheck: true },
    { text: model.eyebrow },
    { text: model.statusBadgeText },
    { text: model.title },
    { text: model.subtitle },
    ...(model.metrics
      ? model.metrics.flatMap((m, idx) => [
          { text: m.label },
          { text: m.valueText, allowComputedPercent: idx === 2 },
          { text: m.subText },
        ])
      : []),
    ...model.topOrganizers.flatMap((row) => [
      { text: row.displayName },
      { text: `@${row.handle}`, skipJargonCheck: true },
      { text: row.raisedText },
      { text: row.explainedText, allowComputedPercent: true },
    ]),
    ...(model.principles ? model.principles.flatMap((p) => [{ text: p.title }, { text: p.body }]) : []),
    ...model.caveatLines.map((text) => ({ text })),
    { text: model.disclaimer },
    { text: model.footerLine },
    { text: model.footerSubline, skipJargonCheck: true },
  ]
}

function isModelSafe(model: OrganizerDirectoryCardModel): boolean {
  return collectModelStringsWithMeta(model).every((entry) =>
    isSafeCardText(entry.text, {
      allowComputedPercent: entry.allowComputedPercent,
      skipJargonCheck: entry.skipJargonCheck,
    })
  )
}

/**
 * Builds the pure, deterministic, Decree-13-safe view model for the 1080x1080
 * `/to-chuc` Organizer Directory Benchmark Card PNG.
 */
export function buildOrganizerDirectoryCardModel(input: OrganizerDirectoryCardInput = {}): OrganizerDirectoryCardModel {
  const safeOrigin = sanitizeGiveShareOrigin(input.origin)

  if (input.forceGuard === true) {
    return buildCharterModel(CANONICAL_GIVE_SHARE_ORIGIN, "guard")
  }

  const snapshot = input.snapshot ?? null
  const isTruncated = snapshot?.isTruncated === true
  const resolvedLimit =
    input.limit !== undefined
      ? input.limit
      : snapshot?.limit !== undefined
        ? snapshot.limit
        : ORGANIZER_DIRECTORY_CARD_DEFAULT_LIMIT
  const truncatedCaveatLines = isTruncated ? [buildTruncatedCaveatLine(resolvedLimit)] : []

  if (!snapshot) {
    const charter = buildCharterModel(safeOrigin, "unavailable", truncatedCaveatLines)
    return isModelSafe(charter) ? charter : buildCharterModel(CANONICAL_GIVE_SHARE_ORIGIN, "guard")
  }

  const agg = snapshot.summary ? aggregateFromSummarySeed(snapshot) : aggregateFromEntries(snapshot)

  if (agg.organizerCount === 0) {
    const reason: OrganizerDirectoryCardFallbackReason = isTruncated ? "unavailable" : "empty"
    const charter = buildCharterModel(safeOrigin, reason, truncatedCaveatLines)
    return isModelSafe(charter) ? charter : buildCharterModel(CANONICAL_GIVE_SHARE_ORIGIN, "guard")
  }

  const hasUnexplained = agg.totalUnexplainedOutCount > 0 || agg.hasUncertainUnexplained || agg.hasUnexplainedDelta
  const allCampaignsNonVnd =
    agg.totalPublicCampaignCount > 0 &&
    agg.excludedNonVndCampaignCount >= agg.totalPublicCampaignCount &&
    !agg.hasUncertainAmounts &&
    (agg.totalVerifiedRaisedVnd ?? 0n) === 0n &&
    (agg.totalDisbursedVnd ?? 0n) === 0n

  const computedUnexplainedOutVnd =
    agg.totalDisbursedVnd !== null && agg.totalExplainedOutVnd !== null
      ? agg.totalDisbursedVnd > agg.totalExplainedOutVnd
        ? agg.totalDisbursedVnd - agg.totalExplainedOutVnd
        : 0n
      : null

  const orgSubParts: string[] = []
  if (agg.verifiedOrganizerCount > 0) {
    orgSubParts.push(`${formatGroupedInt(agg.verifiedOrganizerCount)} đã xác minh`)
  }
  if (agg.totalPublicCampaignCount > 0) {
    orgSubParts.push(`${formatGroupedInt(agg.totalPublicCampaignCount)} chiến dịch`)
  }
  const orgSubText = orgSubParts.length > 0 ? orgSubParts.join(" · ") : "Có chiến dịch công khai trên Give.vn"

  const raisedMetric: OrganizerDirectoryCardMetric = allCampaignsNonVnd
    ? {
        label: "TIỀN ĐÃ NHẬN QUA SAO KÊ",
        valueText: "Chưa có",
        subText: "Không cộng tổng ngoài VND",
        tone: "neutral",
      }
    : agg.totalVerifiedRaisedVnd === null
      ? {
          label: "TIỀN ĐÃ NHẬN QUA SAO KÊ",
          valueText: "Chưa có",
          subText: "Chưa có dữ liệu VND",
          tone: "neutral",
        }
      : {
          label: "TIỀN ĐÃ NHẬN QUA SAO KÊ",
          valueText: formatCleanVndBigInt(agg.totalVerifiedRaisedVnd),
          subText:
            agg.totalDisbursedVnd !== null && agg.totalDisbursedVnd > 0n
              ? `Đã chi ${formatCleanVndBigInt(agg.totalDisbursedVnd)}`
              : agg.totalVerifiedRaisedVnd === 0n
                ? "Chưa phát sinh giao dịch"
                : "Đã trừ khoản tự nạp và cam kết",
          tone: "brand",
        }

  let explainedMetric: OrganizerDirectoryCardMetric
  if (allCampaignsNonVnd) {
    explainedMetric = hasUnexplained
      ? {
          label: "CHI TIÊU ĐÃ GIẢI TRÌNH",
          valueText: "Chưa có",
          subText:
            agg.totalUnexplainedOutCount > 0
              ? `Còn ${formatGroupedInt(agg.totalUnexplainedOutCount)} khoản chưa giải trình`
              : "Cần đối chiếu trực tiếp trên danh bạ",
          tone: "warning",
        }
      : {
          label: "CHI TIÊU ĐÃ GIẢI TRÌNH",
          valueText: "Chưa có",
          subText: "Xem trực tiếp trên danh bạ công khai",
          tone: "neutral",
        }
  } else if (agg.disbursementsExplainedPercent !== null) {
    const isFull = agg.disbursementsExplainedPercent === 100 && !hasUnexplained
    explainedMetric = {
      label: "CHI TIÊU ĐÃ GIẢI TRÌNH",
      valueText: `${agg.disbursementsExplainedPercent}%`,
      subText:
        agg.totalUnexplainedOutCount > 0
          ? `Còn ${formatGroupedInt(agg.totalUnexplainedOutCount)} khoản chưa giải trình`
          : hasUnexplained
            ? "Có khoản chi cần đối chiếu thêm"
            : agg.totalExplainedOutVnd !== null
              ? `Đã giải trình ${formatCleanVndBigInt(agg.totalExplainedOutVnd)}`
              : "Theo sao kê đã giải trình công khai",
      tone: isFull ? "brand" : "warning",
    }
  } else if (agg.totalDisbursedVnd === 0n && !agg.hasUncertainAmounts && !hasUnexplained) {
    explainedMetric = {
      label: "CHI TIÊU ĐÃ GIẢI TRÌNH",
      valueText: "Chưa có",
      subText: "Chưa phát sinh khoản chi",
      tone: "neutral",
    }
  } else if (hasUnexplained) {
    explainedMetric = {
      label: "CHI TIÊU ĐÃ GIẢI TRÌNH",
      valueText: "Chưa có",
      subText:
        agg.totalUnexplainedOutCount > 0
          ? `Còn ${formatGroupedInt(agg.totalUnexplainedOutCount)} khoản chưa giải trình`
          : "Cần đối chiếu trực tiếp trên danh bạ",
      tone: "warning",
    }
  } else {
    explainedMetric = {
      label: "CHI TIÊU ĐÃ GIẢI TRÌNH",
      valueText: "Chưa có",
      subText: "Xem trực tiếp trên danh bạ công khai",
      tone: "neutral",
    }
  }

  const contributorsMetric: OrganizerDirectoryCardMetric = {
    label: "LƯỢT ỦNG HỘ & ĐỒNG HÀNH",
    valueText: formatGroupedInt(agg.totalContributorsCount),
    subText:
      agg.totalPublishedImpactReportCount > 0
        ? `${formatGroupedInt(agg.totalPublishedImpactReportCount)} báo cáo tổng kết`
        : agg.totalContributorsCount === 0
          ? "Chưa có lượt đóng góp"
          : "Lượt đóng góp đã ghi nhận",
    tone: "neutral",
  }

  const caveatLines: string[] = []
  if (agg.totalUnexplainedOutCount > 0) {
    caveatLines.push(
      `Lưu ý: còn ${formatGroupedInt(agg.totalUnexplainedOutCount)} khoản chi chưa giải trình công khai.`
    )
  } else if (hasUnexplained) {
    caveatLines.push("Lưu ý: có khoản chi chưa giải trình cần đối chiếu trực tiếp trên danh bạ công khai.")
  }

  if (agg.excludedNonVndCampaignCount > 0) {
    caveatLines.push(
      allCampaignsNonVnd
        ? `Lưu ý: ${formatGroupedInt(agg.excludedNonVndCampaignCount)} chiến dịch dùng đơn vị ngoài VND không cộng vào tổng VND.`
        : `Lưu ý: tổng số liệu VND chưa gồm ${formatGroupedInt(agg.excludedNonVndCampaignCount)} chiến dịch dùng đơn vị ngoài VND.`
    )
  } else if (agg.hasUncertainExcludedNonVnd) {
    caveatLines.push("Lưu ý: danh bạ có thể gồm chiến dịch dùng đơn vị ngoài VND không cộng vào tổng VND.")
  }

  caveatLines.push(...truncatedCaveatLines)

  const verifiedDate = formatVerifiedVietnamDate(snapshot.generatedAt)
  const canonicalUrl = `${safeOrigin}${ORGANIZER_DIRECTORY_CARD_PATH}`
  const subtitle = verifiedDate
    ? `Tổng hợp từ sao kê ngân hàng công khai · Cập nhật ${verifiedDate} (giờ VN)`
    : "Tổng hợp từ sao kê ngân hàng công khai của các người tổ chức trên Give.vn"

  const liveModel: OrganizerDirectoryCardModel = {
    width: ORGANIZER_DIRECTORY_CARD_SIZE,
    height: ORGANIZER_DIRECTORY_CARD_SIZE,
    mode: "live",
    fallbackReason: null,
    filename: ORGANIZER_DIRECTORY_CARD_FILENAME,
    canonicalUrl,
    eyebrow: ORGANIZER_DIRECTORY_CARD_EYEBROW,
    statusBadgeText: hasUnexplained ? "Cần đối chiếu khoản chi" : "Dữ liệu sao kê công khai",
    statusBadgeTone: hasUnexplained ? "warning" : "brand",
    title: ORGANIZER_DIRECTORY_CARD_LIVE_TITLE,
    subtitle,
    metrics: [
      {
        label: "NGƯỜI TỔ CHỨC CÔNG KHAI",
        valueText: formatGroupedInt(agg.organizerCount),
        subText: orgSubText,
        tone: "neutral",
      },
      raisedMetric,
      explainedMetric,
      contributorsMetric,
    ],
    topOrganizers: agg.topOrganizers,
    principles: null,
    caveatLines,
    disclaimer: ORGANIZER_DIRECTORY_CARD_DISCLAIMER,
    footerLine: ORGANIZER_DIRECTORY_CARD_FOOTER_LINE,
    footerSubline: `${displayHostPath(canonicalUrl)} · Sổ cái mở give.vn/minh-bach`,
    exactAmounts: allCampaignsNonVnd
      ? null
      : {
          totalVerifiedRaisedVnd: agg.totalVerifiedRaisedVnd,
          totalDisbursedVnd: agg.totalDisbursedVnd,
          totalExplainedOutVnd: agg.totalExplainedOutVnd,
          totalUnexplainedOutVnd: computedUnexplainedOutVnd,
        },
  }

  if (isModelSafe(liveModel)) {
    return liveModel
  }

  const fallback = buildCharterModel(safeOrigin, "guard")
  return isModelSafe(fallback) ? fallback : buildCharterModel(CANONICAL_GIVE_SHARE_ORIGIN, "guard")
}

/**
 * Builds a concise, Decree-13 zero-PII plain-Vietnamese share caption for
 * Zalo, Facebook, press, or CSR posts directly from a validated
 * `OrganizerDirectoryCardModel`.
 */
export function buildOrganizerDirectoryShareCaption(model: OrganizerDirectoryCardModel): string {
  const fallbackUrl = `${CANONICAL_GIVE_SHARE_ORIGIN}${ORGANIZER_DIRECTORY_CARD_PATH}`
  const minimalFallback = `Danh bạ người tổ chức minh bạch trên Give.vn\nXem chi tiết: ${fallbackUrl}`
  const safeCanonicalUrl = isSafeCardText(model.canonicalUrl, { skipJargonCheck: true })
    ? model.canonicalUrl
    : fallbackUrl

  if (model.mode === "charter" || !model.metrics) {
    const intro =
      model.fallbackReason === "empty"
        ? "Hiện chưa có người tổ chức công khai nào trên Give.vn."
        : "Khám phá danh bạ người tổ chức minh bạch trên Give.vn: tiền ủng hộ đi thẳng vào tài khoản riêng của từng chiến dịch, 0% phí nền tảng, Give không giữ tiền."
    const lines = [
      `${model.title} trên Give.vn`,
      intro,
      ...model.caveatLines,
      `Xem danh bạ và sổ cái công khai: ${safeCanonicalUrl}`,
    ]
    const safeLines = lines.filter((line, idx) => isSafeCardText(line, { skipJargonCheck: idx === lines.length - 1 }))
    return safeLines.length > 0 ? safeLines.join("\n") : minimalFallback
  }

  const [organizers, raised, explained, contributors] = model.metrics
  const lines: string[] = [
    `${model.title} trên Give.vn`,
    `- Người tổ chức công khai: ${organizers.valueText} (${organizers.subText})`,
  ]

  if (raised.valueText !== "Chưa có") {
    lines.push(`- Tiền đã nhận qua sao kê: ${raised.valueText}`)
  }

  const explainedIsPercent = COMPUTED_PERCENT_VALUE_RE.test(explained.valueText)
  if (explained.valueText !== "Chưa có") {
    lines.push(`- Chi tiêu đã giải trình: ${explained.valueText} (${explained.subText})`)
  } else if (explained.subText) {
    lines.push(`- Chi tiêu đã giải trình: ${explained.subText}`)
  }

  if (contributors.valueText !== "Chưa có") {
    lines.push(`- Lượt ủng hộ & đồng hành: ${contributors.valueText}`)
  }

  if (model.topOrganizers.length > 0) {
    lines.push("Hồ sơ nổi bật:")
    for (const row of model.topOrganizers) {
      const parts = [row.raisedText]
      if (row.explainedText !== "Chưa có") parts.push(`giải trình ${row.explainedText}`)
      const verifiedTag = row.isVerified ? " (Đã xác minh)" : ""
      lines.push(`  · ${row.displayName}${verifiedTag}: ${parts.join(" · ")}`)
    }
  }

  for (const caveat of model.caveatLines) {
    lines.push(caveat)
  }

  lines.push("0% phí nền tảng · Give không giữ tiền · Sao kê đối chiếu công khai.")
  lines.push(`Xem chi tiết: ${safeCanonicalUrl}`)

  const isAllSafe = lines.every((line, idx) => {
    const percentPrefix = `- Chi tiêu đã giải trình: ${explained.valueText}`
    if (explainedIsPercent && line.startsWith(percentPrefix)) {
      return isSafeCardText(`- Chi tiêu đã giải trình: [PCT]${line.slice(percentPrefix.length)}`)
    }
    if (line.startsWith("  · ")) {
      const scrubbedPct = line.replace(/giải trình (?:100|[1-9]?\d)%$/, "giải trình [PCT]")
      return isSafeCardText(scrubbedPct)
    }
    return isSafeCardText(line, { skipJargonCheck: idx === lines.length - 1 })
  })

  return isAllSafe ? lines.join("\n") : minimalFallback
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

function resolveToneColors(tone: OrganizerDirectoryCardTone): { bg: string; fg: string } {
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
  const height = options.height ?? 42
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

function drawGiveBrand(ctx: CanvasRenderingContext2D, rightEdge: number, y: number, sansFont: string): number {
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
  return startX
}

/**
 * Renders the crisp 1080x1080 Organizer Directory Benchmark Card PNG onto
 * `canvas` using `DESIGN.md` semantic light colors, Be Vietnam Pro typography
 * via `resolveCanvasSansFont()`, and zero external network requests.
 *
 * Returns `false` if a 2D canvas context is unavailable.
 */
export function renderOrganizerDirectoryCardCanvas(
  canvas: HTMLCanvasElement,
  model: OrganizerDirectoryCardModel
): boolean {
  if (!canvas || typeof canvas.getContext !== "function") return false
  const size = ORGANIZER_DIRECTORY_CARD_SIZE
  canvas.width = size
  canvas.height = size
  const ctx = canvas.getContext("2d")
  if (!ctx) return false

  const sansFont = resolveCanvasSansFont()
  const padX = 64
  const contentW = size - padX * 2
  const topBarColor = model.statusBadgeTone === "warning" ? CARD_COLORS.warning : CARD_COLORS.primary

  // 1. Clean white canvas + top brand rule
  ctx.fillStyle = CARD_COLORS.bg
  ctx.fillRect(0, 0, size, size)
  ctx.fillStyle = topBarColor
  ctx.fillRect(0, 0, size, 16)

  // 2. Header row: Give wordmark drawn first for explicit collision bound
  const headerY = 48
  const giveStartX = drawGiveBrand(ctx, size - padX, headerY, sansFont)
  const eyebrowW = drawBadge(ctx, model.eyebrow, padX, headerY, {
    bg: CARD_COLORS.surface,
    fg: CARD_COLORS.muted,
    fontSize: 18,
    maxWidth: giveStartX - padX - 16,
    sansFont,
  })
  const statusBadgeX = padX + eyebrowW + 12
  const statusBadgeMaxW = giveStartX - 16 - statusBadgeX
  if (statusBadgeMaxW >= 96) {
    const statusColors = resolveToneColors(model.statusBadgeTone)
    drawBadge(ctx, model.statusBadgeText, statusBadgeX, headerY, {
      bg: statusColors.bg,
      fg: statusColors.fg,
      fontSize: 18,
      maxWidth: statusBadgeMaxW,
      sansFont,
    })
  }

  // 3. Headline + honest subtitle
  let cursorY = 118
  ctx.textAlign = "left"
  ctx.textBaseline = "top"
  ctx.font = `700 38px ${sansFont}`
  ctx.fillStyle = CARD_COLORS.text
  const titleLines = wrapCanvasLines(ctx, model.title, contentW, 2)
  for (const line of titleLines) {
    ctx.fillText(line, padX, cursorY)
    cursorY += 46
  }

  cursorY += 8
  ctx.font = `500 20px ${sansFont}`
  ctx.fillStyle = CARD_COLORS.muted
  const subtitleLines = wrapCanvasLines(ctx, model.subtitle, contentW, 2)
  for (const line of subtitleLines) {
    ctx.fillText(line, padX, cursorY)
    cursorY += 26
  }

  // 4. Main content area (2x2 KPI grid + top organizers strip OR 3 charter principle panels)
  const bodyTopY = Math.max(cursorY + 24, 240)
  let bodyBottomY = bodyTopY

  if (model.mode === "live" && model.metrics) {
    const hasTop = model.topOrganizers.length > 0
    const hasCaveats = model.caveatLines.length > 0
    const compactForCaveats = hasTop && hasCaveats
    const colGap = 18
    const rowGap = compactForCaveats ? 12 : 16
    const colW = Math.floor((contentW - colGap) / 2)
    const tileH = compactForCaveats ? 126 : hasTop ? 148 : 188

    model.metrics.forEach((metric, index) => {
      const col = index % 2
      const row = Math.floor(index / 2)
      const x = padX + col * (colW + colGap)
      const y = bodyTopY + row * (tileH + rowGap)
      const toneColors = resolveToneColors(metric.tone)
      const fill = metric.tone === "neutral" ? CARD_COLORS.surface : toneColors.bg
      const stroke = metric.tone === "neutral" ? CARD_COLORS.border : undefined
      const valueColor = metric.tone === "neutral" ? CARD_COLORS.text : toneColors.fg
      const labelColor = metric.tone === "neutral" ? CARD_COLORS.muted : toneColors.fg

      fillRoundedRect(ctx, x, y, colW, tileH, 12, fill, stroke, 2)

      ctx.textAlign = "left"
      ctx.textBaseline = "top"
      ctx.font = `700 15px ${sansFont}`
      ctx.fillStyle = labelColor
      const labelLine = wrapCanvasLines(ctx, metric.label, colW - 48, 1)[0] ?? metric.label
      ctx.fillText(labelLine, x + 24, y + (compactForCaveats ? 16 : hasTop ? 20 : 28), colW - 48)

      const valueFontSize =
        metric.valueText.length >= 16
          ? compactForCaveats
            ? 28
            : hasTop
              ? 30
              : 34
          : compactForCaveats
            ? 32
            : hasTop
              ? 36
              : 42
      ctx.font = `700 ${valueFontSize}px ${sansFont}`
      ctx.fillStyle = valueColor
      ctx.fillText(metric.valueText, x + 24, y + (compactForCaveats ? 40 : hasTop ? 48 : 66), colW - 48)

      ctx.font = `500 ${compactForCaveats ? 16 : hasTop ? 17 : 19}px ${sansFont}`
      ctx.fillStyle = metric.tone === "warning" ? CARD_COLORS.warning : CARD_COLORS.muted
      const subLines = wrapCanvasLines(ctx, metric.subText, colW - 48, 2)
      subLines.forEach((line, lineIdx) => {
        ctx.fillText(
          line,
          x + 24,
          y + (compactForCaveats ? 80 : hasTop ? 96 : 124) + lineIdx * (compactForCaveats ? 19 : 21),
          colW - 48
        )
      })
    })

    bodyBottomY = bodyTopY + tileH * 2 + rowGap

    if (hasTop) {
      const stripTopY = bodyBottomY + (compactForCaveats ? 14 : 20)
      const headerH = compactForCaveats ? 32 : 38
      const rowH = compactForCaveats ? 42 : 50
      const stripH = headerH + model.topOrganizers.length * rowH + (compactForCaveats ? 10 : 14)
      fillRoundedRect(ctx, padX, stripTopY, contentW, stripH, 12, CARD_COLORS.surface, CARD_COLORS.border, 2)

      ctx.textAlign = "left"
      ctx.textBaseline = "middle"
      ctx.font = `700 15px ${sansFont}`
      ctx.fillStyle = CARD_COLORS.muted
      ctx.fillText("HỒ SƠ NỔI BẬT", padX + 24, stripTopY + (compactForCaveats ? 19 : 24))

      ctx.textAlign = "right"
      ctx.fillText("ĐÃ NHẬN (VND) · GIẢI TRÌNH", padX + contentW - 24, stripTopY + (compactForCaveats ? 19 : 24))

      model.topOrganizers.forEach((row, idx) => {
        const rowY = stripTopY + headerH + idx * rowH
        if (idx > 0) {
          ctx.strokeStyle = CARD_COLORS.border
          ctx.lineWidth = 1
          ctx.beginPath()
          ctx.moveTo(padX + 24, rowY)
          ctx.lineTo(padX + contentW - 24, rowY)
          ctx.stroke()
        }

        const midY = rowY + rowH / 2 + 1
        const nameMaxW = Math.floor(contentW * 0.54)
        const label = row.isVerified ? `${row.displayName} · Đã xác minh` : `${row.displayName} (@${row.handle})`
        ctx.textAlign = "left"
        ctx.textBaseline = "middle"
        ctx.font = `600 19px ${sansFont}`
        ctx.fillStyle = CARD_COLORS.text
        const nameLine = wrapCanvasLines(ctx, label, nameMaxW, 1)[0] ?? row.displayName
        ctx.fillText(nameLine, padX + 24, midY, nameMaxW)

        ctx.textAlign = "right"
        ctx.font = `700 19px ${sansFont}`
        ctx.fillStyle = resolveToneColors(row.explainedTone).fg
        ctx.fillText(row.explainedText, padX + contentW - 24, midY)

        const explainedWidth = ctx.measureText(row.explainedText).width
        ctx.font = `600 19px ${sansFont}`
        ctx.fillStyle = CARD_COLORS.text
        const raisedMaxW = contentW - nameMaxW - explainedWidth - 96
        ctx.fillText(row.raisedText, padX + contentW - 24 - explainedWidth - 18, midY, Math.max(80, raisedMaxW))
      })

      bodyBottomY = stripTopY + stripH
    }
  } else {
    const principles = model.principles ?? CHARTER_PRINCIPLES
    const panelH = 128
    const panelGap = 18

    principles.forEach((principle, idx) => {
      const y = bodyTopY + idx * (panelH + panelGap)
      fillRoundedRect(ctx, padX, y, contentW, panelH, 12, CARD_COLORS.surface, CARD_COLORS.border, 2)

      const badgeSize = 44
      const badgeX = padX + 28
      const badgeY = y + Math.floor((panelH - badgeSize) / 2)
      fillRoundedRect(ctx, badgeX, badgeY, badgeSize, badgeSize, 8, CARD_COLORS.primarySoft)
      ctx.fillStyle = CARD_COLORS.primary
      ctx.font = `700 22px ${sansFont}`
      ctx.textAlign = "center"
      ctx.textBaseline = "middle"
      ctx.fillText(String(principle.index), badgeX + badgeSize / 2, badgeY + badgeSize / 2 + 1)

      const textX = badgeX + badgeSize + 24
      const textW = padX + contentW - 28 - textX
      ctx.textAlign = "left"
      ctx.textBaseline = "top"
      ctx.font = `700 25px ${sansFont}`
      ctx.fillStyle = CARD_COLORS.text
      const titleLine = wrapCanvasLines(ctx, principle.title, textW, 1)[0] ?? principle.title
      ctx.fillText(titleLine, textX, y + 26, textW)

      ctx.font = `400 20px ${sansFont}`
      ctx.fillStyle = CARD_COLORS.muted
      const bodyLines = wrapCanvasLines(ctx, principle.body, textW, 2)
      bodyLines.forEach((line, lineIdx) => {
        ctx.fillText(line, textX, y + 62 + lineIdx * 26, textW)
      })
    })

    bodyBottomY = bodyTopY + principles.length * panelH + (principles.length - 1) * panelGap
  }

  // 5. Reserved disclaimer box anchored right above footer (ALWAYS drawn unclipped)
  const footerDividerY = 964
  const disclaimerH = 82
  const disclaimerY = footerDividerY - 14 - disclaimerH

  // 6. Optional honest scope caveats box between content and disclaimer
  if (model.caveatLines.length > 0) {
    const caveatTopY = bodyBottomY + 18
    const caveatAvailH = disclaimerY - 12 - caveatTopY
    if (caveatAvailH >= 44) {
      const caveatLineH = 20
      const caveatPadY = 12
      const maxLines = Math.max(1, Math.floor((caveatAvailH - caveatPadY * 2) / caveatLineH))
      const perCaveatMax = model.caveatLines.length > 1 ? 1 : 2
      const wrappedCaveats: string[] = []
      let droppedCaveatCount = 0
      ctx.font = `500 16px ${sansFont}`
      for (let i = 0; i < model.caveatLines.length; i++) {
        const raw = model.caveatLines[i]!
        const remaining = maxLines - wrappedCaveats.length
        if (remaining <= 0) {
          droppedCaveatCount = model.caveatLines.length - i
          break
        }
        const lines = wrapCanvasLines(ctx, raw, contentW - 48, Math.min(perCaveatMax, remaining))
        wrappedCaveats.push(...lines.slice(0, remaining))
      }
      if (droppedCaveatCount > 0 && wrappedCaveats.length > 0) {
        const lastIdx = wrappedCaveats.length - 1
        const hiddenCount = droppedCaveatCount + 1
        wrappedCaveats[lastIdx] =
          lastIdx === 0
            ? `${formatGroupedInt(hiddenCount)} lưu ý phạm vi; xem chi tiết trực tiếp trên danh bạ.`
            : `+${formatGroupedInt(hiddenCount)} lưu ý phạm vi khác; xem chi tiết trực tiếp trên danh bạ.`
      }
      if (wrappedCaveats.length > 0) {
        const boxH = Math.min(caveatAvailH, wrappedCaveats.length * caveatLineH + caveatPadY * 2)
        fillRoundedRect(ctx, padX, caveatTopY, contentW, boxH, 10, CARD_COLORS.warningSoft)
        ctx.textAlign = "left"
        ctx.textBaseline = "top"
        ctx.fillStyle = CARD_COLORS.warning
        wrappedCaveats.forEach((line, idx) => {
          ctx.fillText(line, padX + 24, caveatTopY + caveatPadY + idx * caveatLineH, contentW - 48)
        })
      }
    }
  }

  // Draw reserved disclaimer band
  fillRoundedRect(ctx, padX, disclaimerY, contentW, disclaimerH, 10, CARD_COLORS.surface)
  ctx.textAlign = "left"
  ctx.textBaseline = "top"
  ctx.font = `500 17px ${sansFont}`
  ctx.fillStyle = CARD_COLORS.muted
  const disclaimerLines = wrapCanvasLines(ctx, model.disclaimer, contentW - 48, 3)
  const disclaimerTextY = disclaimerY + Math.max(12, Math.floor((disclaimerH - disclaimerLines.length * 22) / 2))
  disclaimerLines.forEach((line, idx) => {
    ctx.fillText(line, padX + 24, disclaimerTextY + idx * 22, contentW - 48)
  })

  // 7. Footer transparency rule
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
  ctx.fillText(model.footerLine, size / 2, footerDividerY + 20, contentW)

  ctx.font = `500 18px ${sansFont}`
  ctx.fillStyle = CARD_COLORS.muted
  ctx.fillText(model.footerSubline, size / 2, footerDividerY + 56, contentW)
  ctx.textAlign = "left"

  return true
}
