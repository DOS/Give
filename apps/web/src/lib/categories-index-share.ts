import { resolveCanvasSansFont, wrapCanvasLines } from "./canvas-cards"
import type { CampaignType } from "./campaigns"
import { isValidCategorySlug, sanitizeCategoryEmbedTitle } from "./category-embed"
import type { CategoryBenchmark, CategoryHubsOverview, CategoryHubSummary } from "./category-hubs"
import { CANONICAL_GIVE_SHARE_ORIGIN, containsGvCode, sanitizeGiveShareOrigin } from "./give-share-origin"
import { detectTextPiiKinds, INVISIBLE_CHARS_RE } from "./pii-guard"

/**
 * Pure view-model builder, share-caption formatter, and 100% browser-local
 * HTML5 Canvas 2D renderer for the `/danh-muc` 1080x1080 PNG Cross-Cause
 * Transparency Benchmark Card ("Chỉ số minh bạch theo lĩnh vực",
 * Give v120E, DOS/Give#1604).
 *
 * Strict invariants:
 * - Zero `server-only`, Node, Supabase, React, or AI SDK imports; zero network
 *   requests; 0 VND Vercel AI Gateway spend.
 * - Exact `BigInt` integer VND arithmetic and separation (zero floating-point
 *   drift even above `Number.MAX_SAFE_INTEGER`).
 * - Strict Decree 13/2023/ND-CP zero-PII and zero-`GV...` fail-closed gate
 *   across every rendered string, caption, and exported `.png` filename.
 * - Honest fallback when `overview === null` or `publicCampaignCount === 0`:
 *   renders a neutral non-custodial principle card and NEVER fabricates
 *   `0 ₫`, `0 chiến dịch`, or `0%`; when `isTruncated` is true with `0` rows,
 *   uses `"unavailable"` and discloses the truncation caveat instead of
 *   claiming the index has no campaigns.
 * - Hard `<= 99%` explained disbursement cap whenever unexplained outflows
 *   exist (`unexplainedOutCount > 0` or `unexplainedOutVnd > 0n`), are
 *   malformed/missing, or contradict `explainedOutVnd < disbursedVnd` (either
 *   on the overview OR any supplied category summary).
 * - Discloses `isTruncated` scan caps (without fabricating `5.000` if limit is
 *   missing/invalid) and `excludedNonVndCampaignCount`.
 * - Strict `#1208` legal/tax neutrality, zero banned internal/vendor jargon,
 *   and zero U+2014 em-dashes in any rendered text, caption, or filename.
 * - Follows `DESIGN.md` semantic light palette, low corner radii, and
 *   Be Vietnam Pro typography via `resolveCanvasSansFont()`.
 */

export const CATEGORIES_INDEX_CARD_SIZE = 1080 as const
export const CATEGORIES_INDEX_CARD_DEFAULT_FILENAME = "give-danh-muc-tong-quan.png"
export const CATEGORIES_INDEX_CARD_EYEBROW = "TỔNG QUAN LĨNH VỰC"
export const CATEGORIES_INDEX_CARD_FOOTER_LINE = "give.vn · 0% phí nền tảng · Give không giữ tiền"
export const CATEGORIES_INDEX_CARD_DISCLAIMER =
  "Tổng hợp từ sao kê công khai theo từng lĩnh vực trên Give.vn (không chứa thông tin cá nhân theo Nghị định 13/2023). Không thay thế tư vấn pháp lý hay thuế chính thức."
export const CATEGORIES_INDEX_TOP_CAUSES_LIMIT = 3

export type CategoriesIndexAmountLike = bigint | number | string

export interface CategoriesIndexOverviewInput {
  readonly categoryCount: number
  readonly publicCampaignCount: number
  readonly liveCampaignCount?: number | null
  readonly verifiedInflowVnd?: CategoriesIndexAmountLike | null
  readonly disbursedVnd?: CategoriesIndexAmountLike | null
  readonly explainedOutVnd?: CategoriesIndexAmountLike | null
  readonly unexplainedOutVnd?: CategoriesIndexAmountLike | null
  readonly unexplainedOutCount?: number | null
  readonly disbursementsExplainedPercent?: number | null
  readonly contributorsCount?: number | null
  readonly publishedImpactReportCount?: number | null
  readonly excludedNonVndCampaignCount?: number | null
  readonly isTruncated?: boolean
  readonly limit?: number | null
  readonly generatedAt?: string | null
}

export interface CategoriesIndexBenchmarkInput {
  readonly campaignCount: number
  readonly liveCampaignCount?: number | null
  readonly verifiedInflowVnd?: CategoriesIndexAmountLike | null
  readonly disbursedVnd?: CategoriesIndexAmountLike | null
  readonly explainedOutVnd?: CategoriesIndexAmountLike | null
  readonly unexplainedOutVnd?: CategoriesIndexAmountLike | null
  readonly unexplainedOutCount?: number | null
  readonly disbursementsExplainedPercent?: number | null
  readonly contributorsCount?: number | null
  readonly publishedImpactReportCount?: number | null
  readonly excludedNonVndCampaignCount?: number | null
}

export interface CategoriesIndexSummaryInput {
  readonly category: {
    readonly slug: string
    readonly name: string
    readonly applies_to?: "give" | "back" | "both"
  }
  readonly benchmark: CategoriesIndexBenchmarkInput | null
}

/** Compile-time check ensuring `CategoryHubsOverview` and `CategoryHubSummary` are directly assignable. */
type _AssertOverviewAssignable = CategoryHubsOverview extends CategoriesIndexOverviewInput ? true : never
type _AssertBenchmarkAssignable = CategoryBenchmark extends CategoriesIndexBenchmarkInput ? true : never
type _AssertSummaryAssignable = CategoryHubSummary extends CategoriesIndexSummaryInput ? true : never
const _assertTypes: readonly [_AssertOverviewAssignable, _AssertBenchmarkAssignable, _AssertSummaryAssignable] = [
  true,
  true,
  true,
]
void _assertTypes

export type CategoriesIndexCardTone = "brand" | "warning" | "neutral"
export type CategoriesIndexCardMode = "live" | "charter"
export type CategoriesIndexCardFallbackReason = "unavailable" | "empty" | "guard"

export interface CategoriesIndexCardInput {
  readonly overview?: CategoriesIndexOverviewInput | null
  readonly summaries?: readonly CategoriesIndexSummaryInput[]
  readonly typeFilter?: CampaignType | null
  readonly origin?: string | null
  /** Forces the canonical guard charter model regardless of inputs. */
  readonly forceGuard?: boolean
}

export interface CategoriesIndexCardMetric {
  readonly label: string
  readonly valueText: string
  readonly subText: string
  readonly tone: CategoriesIndexCardTone
}

export interface CategoriesIndexTopCauseRow {
  readonly slug: string
  readonly name: string
  readonly campaignCountText: string
  readonly inflowText: string
  readonly explainedText: string
  readonly explainedTone: CategoriesIndexCardTone
  readonly verifiedInflowBigInt: bigint | null
  readonly unexplainedOutCount: number
}

export interface CategoriesIndexCardPrinciple {
  readonly index: number
  readonly title: string
  readonly body: string
}

export interface CategoriesIndexCardModel {
  readonly width: typeof CATEGORIES_INDEX_CARD_SIZE
  readonly height: typeof CATEGORIES_INDEX_CARD_SIZE
  readonly mode: CategoriesIndexCardMode
  readonly fallbackReason: CategoriesIndexCardFallbackReason | null
  readonly typeFilter: CampaignType | null
  readonly filename: string
  readonly canonicalUrl: string
  readonly eyebrow: string
  readonly statusBadgeText: string
  readonly statusBadgeTone: CategoriesIndexCardTone
  readonly title: string
  readonly subtitle: string
  readonly metrics:
    | readonly [
        CategoriesIndexCardMetric,
        CategoriesIndexCardMetric,
        CategoriesIndexCardMetric,
        CategoriesIndexCardMetric,
      ]
    | null
  readonly topCauses: readonly CategoriesIndexTopCauseRow[]
  readonly principles: readonly CategoriesIndexCardPrinciple[] | null
  readonly caveatLines: readonly string[]
  readonly disclaimer: string
  readonly footerLine: string
  readonly footerSubline: string
  /** Exact BigInt VND separation exposed for deterministic auditing/testing. */
  readonly exactAmounts: {
    readonly verifiedInflowVnd: bigint | null
    readonly disbursedVnd: bigint | null
    readonly explainedOutVnd: bigint | null
    readonly unexplainedOutVnd: bigint | null
  } | null
}

const DECIMAL_UINT_RE = /^\d{1,19}$/
const MAX_VND_BIGINT = 1_000_000_000_000_000_000n
const MAX_SAFE_COUNT = Number.MAX_SAFE_INTEGER
const VIETNAM_OFFSET_MS = 7 * 60 * 60 * 1000
const ISO_DATE_PATTERN =
  /^(\d{4})-(\d{2})-(\d{2})(?:[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}(?::?\d{2})?))?$/i
const COMPUTED_PERCENT_VALUE_RE = /^(?:100|[1-9]?\d)%$/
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

const CHARTER_PRINCIPLES: readonly CategoriesIndexCardPrinciple[] = [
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
    title: "Sao kê công khai theo từng lĩnh vực",
    body: "Mọi khoản thu chi kèm chứng từ đều công khai để cộng đồng tải CSV / JSON và tự đối chiếu độc lập.",
  },
] as const

function foldAsciiForGuard(raw: string): string {
  return raw
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[đĐðÐ]/g, "d")
}

function isSafeCategoriesIndexCardText(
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
  if (containsGvCode(cleaned) || containsGvCode(folded)) return false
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

function parseNonNegativeBigIntOrNull(value: CategoriesIndexAmountLike | null | undefined): bigint | null {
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

function isMalformedNonNullishAmount(value: CategoriesIndexAmountLike | null | undefined): boolean {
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

function normalizeTypeFilter(typeFilter: CampaignType | null | undefined): CampaignType | null {
  return typeFilter === "give" || typeFilter === "back" ? typeFilter : null
}

function typeFilterLabel(typeFilter: CampaignType | null): string | null {
  if (typeFilter === "give") return "Từ thiện"
  if (typeFilter === "back") return "Dự án sáng tạo"
  return null
}

export function buildCategoriesIndexCardFilename(typeFilter?: CampaignType | null): string {
  const normalized = normalizeTypeFilter(typeFilter)
  if (normalized === "give") return "give-danh-muc-tu-thien.png"
  if (normalized === "back") return "give-danh-muc-du-an-sang-tao.png"
  return CATEGORIES_INDEX_CARD_DEFAULT_FILENAME
}

function buildCanonicalPath(typeFilter: CampaignType | null): string {
  if (typeFilter === "give") return "/danh-muc?type=give"
  if (typeFilter === "back") return "/danh-muc?type=back"
  return "/danh-muc"
}

function displayHostPath(canonicalUrl: string): string {
  try {
    const parsed = new URL(canonicalUrl)
    return `${parsed.host}${parsed.pathname}${parsed.search}`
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

/**
 * Exact `BigInt` calculation for disbursement-explained ratio (`0..100`, or
 * `null` when unavailable/no disbursements).
 *
 * Guarantees a hard `<= 99%` cap whenever `hasUnexplained` is true (nonzero
 * unexplained count/amount, malformed inputs, or `explainedOutVnd < disbursedVnd`).
 */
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
    hasMalformedDisbursed ||
    hasMalformedExplainedOut ||
    !unexplainedCountKnown
  ) {
    return null
  }

  const computedFromBigInt =
    disbursedVnd !== null && disbursedVnd > 0n && explainedOutVnd !== null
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
  return hasUnexplained ? Math.min(99, Math.max(0, rawPercent)) : Math.min(100, Math.max(0, rawPercent))
}

function buildCharterModel(
  safeOrigin: string,
  typeFilter: CampaignType | null,
  reason: CategoriesIndexCardFallbackReason,
  caveatLines: readonly string[] = []
): CategoriesIndexCardModel {
  const scopeLabel = typeFilterLabel(typeFilter)
  const canonicalUrl = `${safeOrigin}${buildCanonicalPath(typeFilter)}`
  const title = scopeLabel ? `Chỉ số minh bạch · ${scopeLabel}` : "Chỉ số minh bạch theo lĩnh vực"
  const subtitle =
    reason === "unavailable"
      ? "Số liệu trực tiếp tạm chưa đầy đủ hoặc chưa tải được. Nguyên tắc minh bạch không giữ tiền luôn áp dụng."
      : reason === "empty"
        ? "Chưa có chiến dịch công khai nào trong phạm vi này. Nguyên tắc minh bạch luôn áp dụng từ chiến dịch đầu tiên."
        : "Mọi chiến dịch công khai trên Give.vn đều tuân thủ nguyên tắc tách bạch tài khoản và công khai sao kê."

  return {
    width: CATEGORIES_INDEX_CARD_SIZE,
    height: CATEGORIES_INDEX_CARD_SIZE,
    mode: "charter",
    fallbackReason: reason,
    typeFilter,
    filename: buildCategoriesIndexCardFilename(typeFilter),
    canonicalUrl,
    eyebrow: CATEGORIES_INDEX_CARD_EYEBROW,
    statusBadgeText: "Không giữ tiền hộ",
    statusBadgeTone: "brand",
    title,
    subtitle,
    metrics: null,
    topCauses: [],
    principles: CHARTER_PRINCIPLES,
    caveatLines,
    disclaimer: CATEGORIES_INDEX_CARD_DISCLAIMER,
    footerLine: CATEGORIES_INDEX_CARD_FOOTER_LINE,
    footerSubline: `${displayHostPath(canonicalUrl)} · Sổ cái mở give.vn/minh-bach`,
    exactAmounts: null,
  }
}

function collectModelStringsWithMeta(
  model: CategoriesIndexCardModel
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
    ...model.topCauses.flatMap((row) => [
      { text: row.name },
      { text: row.campaignCountText },
      { text: row.inflowText },
      { text: row.explainedText, allowComputedPercent: true },
    ]),
    ...(model.principles ? model.principles.flatMap((p) => [{ text: p.title }, { text: p.body }]) : []),
    ...model.caveatLines.map((text) => ({ text })),
    { text: model.disclaimer },
    { text: model.footerLine },
    { text: model.footerSubline, skipJargonCheck: true },
  ]
}

function isModelSafe(model: CategoriesIndexCardModel): boolean {
  return collectModelStringsWithMeta(model).every((entry) =>
    isSafeCategoriesIndexCardText(entry.text, {
      allowComputedPercent: entry.allowComputedPercent,
      skipJargonCheck: entry.skipJargonCheck,
    })
  )
}

function extractTopCauseRows(summaries: readonly CategoriesIndexSummaryInput[]): {
  rows: CategoriesIndexTopCauseRow[]
  summaryHasUnexplained: boolean
  summaryUnexplainedCount: number
} {
  interface Candidate {
    slug: string
    name: string
    campaignCount: number
    inflow: bigint | null
    disbursed: bigint | null
    explained: bigint | null
    unexplainedCount: number
    hasUnexplained: boolean
    explainedPercent: number | null
    allNonVnd: boolean
  }

  const seenSlugs = new Set<string>()
  const candidates: Candidate[] = []
  let summaryHasUnexplained = false
  let summaryUnexplainedCount = 0

  for (const summary of summaries) {
    const rawSlug = summary?.category?.slug
    const b = summary?.benchmark
    if (!b || !isValidCategorySlug(rawSlug) || seenSlugs.has(rawSlug)) continue
    seenSlugs.add(rawSlug)

    const campaignCount = parseNonNegativeIntOrNull(b.campaignCount)
    const unexplainedCount = parsePositiveCeilCount(b.unexplainedOutCount)
    const unexplainedVnd = parseNonNegativeBigIntOrNull(b.unexplainedOutVnd)
    const disbursed = parseNonNegativeBigIntOrNull(b.disbursedVnd)
    const explained = parseNonNegativeBigIntOrNull(b.explainedOutVnd)
    const hasMalformedDisbursed = isMalformedNonNullishAmount(b.disbursedVnd)
    const hasMalformedExplained = isMalformedNonNullishAmount(b.explainedOutVnd)
    const hasMalformedUnexplainedVnd = isMalformedNonNullishAmount(b.unexplainedOutVnd)
    const hasMalformedUnexplainedCount = isMalformedNonNullishCount(b.unexplainedOutCount)
    const deltaUnexplained = disbursed !== null && explained !== null && disbursed > 0n && explained < disbursed
    const rowHasUnexplained =
      unexplainedCount > 0 ||
      (unexplainedVnd ?? 0n) > 0n ||
      hasMalformedUnexplainedVnd ||
      hasMalformedUnexplainedCount ||
      deltaUnexplained

    if (rowHasUnexplained) {
      summaryHasUnexplained = true
      summaryUnexplainedCount = Math.min(MAX_SAFE_COUNT, summaryUnexplainedCount + unexplainedCount)
    }

    if (campaignCount === null || campaignCount === 0) continue

    const safeName = sanitizeCategoryEmbedTitle(summary.category.name, "")
    if (!safeName || !isSafeCategoriesIndexCardText(safeName)) continue

    const inflow = parseNonNegativeBigIntOrNull(b.verifiedInflowVnd)
    const hasMalformedInflow = isMalformedNonNullishAmount(b.verifiedInflowVnd)
    const excludedNonVnd = parsePositiveCeilCount(b.excludedNonVndCampaignCount)
    const allNonVnd =
      excludedNonVnd >= campaignCount &&
      !hasMalformedInflow &&
      !hasMalformedDisbursed &&
      !hasMalformedExplained &&
      !hasMalformedUnexplainedVnd &&
      (inflow ?? 0n) === 0n &&
      (disbursed ?? 0n) === 0n &&
      (explained ?? 0n) === 0n &&
      (unexplainedVnd ?? 0n) === 0n

    const explainedPercent = allNonVnd
      ? null
      : resolveExactExplainedPercent({
          callerPercent: b.disbursementsExplainedPercent,
          disbursedVnd: disbursed,
          explainedOutVnd: explained,
          hasMalformedDisbursed,
          hasMalformedExplainedOut: hasMalformedExplained,
          hasUnexplained: rowHasUnexplained,
          unexplainedCountKnown:
            b.unexplainedOutCount !== null &&
            b.unexplainedOutCount !== undefined &&
            !hasMalformedUnexplainedCount &&
            !hasMalformedUnexplainedVnd,
        })

    candidates.push({
      slug: rawSlug,
      name: safeName,
      campaignCount,
      inflow: allNonVnd ? null : inflow,
      disbursed,
      explained,
      unexplainedCount,
      hasUnexplained: rowHasUnexplained,
      explainedPercent,
      allNonVnd,
    })
  }

  candidates.sort((a, b) => {
    const aHas = a.inflow !== null
    const bHas = b.inflow !== null
    if (aHas && bHas && a.inflow !== b.inflow) {
      return b.inflow! > a.inflow! ? 1 : -1
    }
    if (aHas !== bHas) return aHas ? -1 : 1
    if (a.campaignCount !== b.campaignCount) return b.campaignCount - a.campaignCount
    return a.name.localeCompare(b.name, "vi")
  })

  const rows: CategoriesIndexTopCauseRow[] = candidates.slice(0, CATEGORIES_INDEX_TOP_CAUSES_LIMIT).map((c) => ({
    slug: c.slug,
    name: c.name,
    campaignCountText: `${formatGroupedInt(c.campaignCount)} chiến dịch`,
    inflowText: c.inflow !== null ? formatCleanVndBigInt(c.inflow) : "Chưa có VND",
    explainedText: c.explainedPercent !== null ? `${c.explainedPercent}%` : "Chưa có",
    explainedTone:
      c.explainedPercent === null ? "neutral" : c.explainedPercent === 100 && !c.hasUnexplained ? "brand" : "warning",
    verifiedInflowBigInt: c.inflow,
    unexplainedOutCount: c.unexplainedCount,
  }))

  return { rows, summaryHasUnexplained, summaryUnexplainedCount }
}

/**
 * Builds the pure, deterministic, Decree-13-safe view model for the 1080x1080
 * `/danh-muc` Cross-Cause Transparency Benchmark Card PNG.
 */
export function buildCategoriesIndexCardModel(input: CategoriesIndexCardInput = {}): CategoriesIndexCardModel {
  const typeFilter = normalizeTypeFilter(input.typeFilter)
  const safeOrigin = sanitizeGiveShareOrigin(input.origin)

  if (input.forceGuard === true) {
    return buildCharterModel(CANONICAL_GIVE_SHARE_ORIGIN, typeFilter, "guard")
  }

  const overview = input.overview ?? null
  const isTruncated = overview?.isTruncated === true
  const truncatedCaveatLines = isTruncated ? [buildTruncatedCaveatLine(overview?.limit)] : []

  const publicCampaignCount = parseNonNegativeIntOrNull(overview?.publicCampaignCount)
  if (!overview || publicCampaignCount === null || publicCampaignCount === 0) {
    const reason: CategoriesIndexCardFallbackReason =
      overview && publicCampaignCount === 0 && !isTruncated ? "empty" : "unavailable"
    const charter = buildCharterModel(safeOrigin, typeFilter, reason, truncatedCaveatLines)
    return isModelSafe(charter) ? charter : buildCharterModel(CANONICAL_GIVE_SHARE_ORIGIN, typeFilter, "guard")
  }

  const categoryCount = parseNonNegativeIntOrNull(overview.categoryCount)
  const liveCampaignCountRaw = parseNonNegativeIntOrNull(overview.liveCampaignCount)
  const liveCampaignCount = liveCampaignCountRaw !== null ? Math.min(publicCampaignCount, liveCampaignCountRaw) : null
  const contributorsCount = parseNonNegativeIntOrNull(overview.contributorsCount)
  const publishedImpactReportCount = parseNonNegativeIntOrNull(overview.publishedImpactReportCount)

  const verifiedInflowVnd = parseNonNegativeBigIntOrNull(overview.verifiedInflowVnd)
  const disbursedVnd = parseNonNegativeBigIntOrNull(overview.disbursedVnd)
  const explainedOutVnd = parseNonNegativeBigIntOrNull(overview.explainedOutVnd)
  const explicitUnexplainedOutVnd = parseNonNegativeBigIntOrNull(overview.unexplainedOutVnd)
  const hasMalformedInflow = isMalformedNonNullishAmount(overview.verifiedInflowVnd)
  const hasMalformedDisbursed = isMalformedNonNullishAmount(overview.disbursedVnd)
  const hasMalformedExplainedOut = isMalformedNonNullishAmount(overview.explainedOutVnd)
  const hasMalformedUnexplainedVnd = isMalformedNonNullishAmount(overview.unexplainedOutVnd)
  const hasMalformedUnexplainedCount = isMalformedNonNullishCount(overview.unexplainedOutCount)
  const isUnexplainedMissing = overview.unexplainedOutCount === null || overview.unexplainedOutCount === undefined

  const { rows: topCauses, summaryHasUnexplained, summaryUnexplainedCount } = extractTopCauseRows(input.summaries ?? [])

  const overviewUnexplainedCount = parsePositiveCeilCount(overview.unexplainedOutCount)
  const effectiveUnexplainedCount = Math.max(overviewUnexplainedCount, summaryUnexplainedCount)

  const deltaUnexplainedVnd =
    disbursedVnd !== null && explainedOutVnd !== null && disbursedVnd > explainedOutVnd
      ? disbursedVnd - explainedOutVnd
      : 0n
  const computedUnexplainedOutVnd =
    explicitUnexplainedOutVnd !== null
      ? explicitUnexplainedOutVnd > deltaUnexplainedVnd
        ? explicitUnexplainedOutVnd
        : deltaUnexplainedVnd
      : deltaUnexplainedVnd > 0n
        ? deltaUnexplainedVnd
        : disbursedVnd !== null && explainedOutVnd !== null && !hasMalformedDisbursed && !hasMalformedExplainedOut
          ? 0n
          : null

  const hasUnexplainedDelta = deltaUnexplainedVnd > 0n
  const hasUnexplainedVnd = (explicitUnexplainedOutVnd ?? 0n) > 0n || hasMalformedUnexplainedVnd
  const hasUncertainUnexplained = hasMalformedUnexplainedCount || hasMalformedUnexplainedVnd || isUnexplainedMissing
  const hasUnexplained =
    effectiveUnexplainedCount > 0 ||
    hasUnexplainedVnd ||
    hasUncertainUnexplained ||
    hasUnexplainedDelta ||
    summaryHasUnexplained

  const clampedExplainedOutVnd =
    explainedOutVnd !== null
      ? disbursedVnd !== null && explainedOutVnd > disbursedVnd
        ? disbursedVnd
        : explainedOutVnd
      : null

  const excludedNonVndCampaignCount = parsePositiveCeilCount(overview.excludedNonVndCampaignCount)
  const hasUncertainExcludedNonVnd = isMalformedNonNullishCount(overview.excludedNonVndCampaignCount)
  const allCampaignsNonVnd =
    excludedNonVndCampaignCount >= publicCampaignCount &&
    !hasMalformedInflow &&
    !hasMalformedDisbursed &&
    !hasMalformedExplainedOut &&
    !hasMalformedUnexplainedVnd &&
    (verifiedInflowVnd ?? 0n) === 0n &&
    (disbursedVnd ?? 0n) === 0n &&
    (explainedOutVnd ?? 0n) === 0n &&
    (explicitUnexplainedOutVnd ?? 0n) === 0n

  const explainedPercent = allCampaignsNonVnd
    ? null
    : resolveExactExplainedPercent({
        callerPercent: overview.disbursementsExplainedPercent,
        disbursedVnd,
        explainedOutVnd: clampedExplainedOutVnd,
        hasMalformedDisbursed,
        hasMalformedExplainedOut,
        hasUnexplained,
        unexplainedCountKnown: !hasUncertainUnexplained,
      })

  const scopeLabel = typeFilterLabel(typeFilter)
  const canonicalUrl = `${safeOrigin}${buildCanonicalPath(typeFilter)}`
  const verifiedDate = formatVerifiedVietnamDate(overview.generatedAt)

  const campaignsSubParts: string[] = []
  if (liveCampaignCount !== null) {
    campaignsSubParts.push(`${formatGroupedInt(liveCampaignCount)} đang gây quỹ`)
  }
  if (categoryCount !== null && categoryCount > 0) {
    campaignsSubParts.push(`${formatGroupedInt(categoryCount)} danh mục`)
  }
  const campaignsSubText = campaignsSubParts.length > 0 ? campaignsSubParts.join(" · ") : "Đã công khai trên Give.vn"

  const inflowMetric: CategoriesIndexCardMetric = allCampaignsNonVnd
    ? {
        label: "TIỀN ĐÃ NHẬN QUA SAO KÊ",
        valueText: "Chưa có",
        subText: "Không cộng tổng ngoài VND",
        tone: "neutral",
      }
    : verifiedInflowVnd === null
      ? {
          label: "TIỀN ĐÃ NHẬN QUA SAO KÊ",
          valueText: "Chưa có",
          subText: "Chưa có dữ liệu VND",
          tone: "neutral",
        }
      : {
          label: "TIỀN ĐÃ NHẬN QUA SAO KÊ",
          valueText: formatCleanVndBigInt(verifiedInflowVnd),
          subText:
            disbursedVnd !== null && disbursedVnd > 0n
              ? `Đã chi ${formatCleanVndBigInt(disbursedVnd)}`
              : verifiedInflowVnd === 0n
                ? "Chưa phát sinh giao dịch"
                : "Đã trừ khoản tự nạp và cam kết",
          tone: "brand",
        }

  let explainedMetric: CategoriesIndexCardMetric
  if (allCampaignsNonVnd) {
    explainedMetric = hasUnexplained
      ? {
          label: "CHI TIÊU ĐÃ GIẢI TRÌNH",
          valueText: "Chưa có",
          subText:
            effectiveUnexplainedCount > 0
              ? `Còn ${formatGroupedInt(effectiveUnexplainedCount)} khoản chưa giải trình`
              : "Cần đối chiếu trực tiếp trên sổ cái",
          tone: "warning",
        }
      : {
          label: "CHI TIÊU ĐÃ GIẢI TRÌNH",
          valueText: "Chưa có",
          subText: "Xem trực tiếp trên sổ cái công khai",
          tone: "neutral",
        }
  } else if (explainedPercent !== null) {
    const isFull = explainedPercent === 100 && !hasUnexplained
    explainedMetric = {
      label: "CHI TIÊU ĐÃ GIẢI TRÌNH",
      valueText: `${explainedPercent}%`,
      subText:
        effectiveUnexplainedCount > 0
          ? `Còn ${formatGroupedInt(effectiveUnexplainedCount)} khoản chưa giải trình`
          : hasUnexplained
            ? "Có khoản chi cần đối chiếu thêm"
            : clampedExplainedOutVnd !== null
              ? `Đã giải trình ${formatCleanVndBigInt(clampedExplainedOutVnd)}`
              : "Theo sao kê đã giải trình công khai",
      tone: isFull ? "brand" : "warning",
    }
  } else if (disbursedVnd === 0n && !hasMalformedDisbursed && !hasMalformedExplainedOut && !hasUnexplained) {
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
        effectiveUnexplainedCount > 0
          ? `Còn ${formatGroupedInt(effectiveUnexplainedCount)} khoản chưa giải trình`
          : "Cần đối chiếu trực tiếp trên sổ cái",
      tone: "warning",
    }
  } else {
    explainedMetric = {
      label: "CHI TIÊU ĐÃ GIẢI TRÌNH",
      valueText: "Chưa có",
      subText: "Xem trực tiếp trên sổ cái công khai",
      tone: "neutral",
    }
  }

  const contributorsMetric: CategoriesIndexCardMetric =
    contributorsCount === null
      ? {
          label: "LƯỢT ỦNG HỘ & ĐỒNG HÀNH",
          valueText: "Chưa có",
          subText: "Chưa có dữ liệu",
          tone: "neutral",
        }
      : {
          label: "LƯỢT ỦNG HỘ & ĐỒNG HÀNH",
          valueText: formatGroupedInt(contributorsCount),
          subText:
            publishedImpactReportCount !== null && publishedImpactReportCount > 0
              ? `${formatGroupedInt(publishedImpactReportCount)} báo cáo tổng kết`
              : contributorsCount === 0
                ? "Chưa có lượt đóng góp"
                : "Lượt đóng góp đã ghi nhận",
          tone: "neutral",
        }

  const caveatLines: string[] = []
  if (effectiveUnexplainedCount > 0) {
    caveatLines.push(`Lưu ý: còn ${formatGroupedInt(effectiveUnexplainedCount)} khoản chi chưa giải trình công khai.`)
  } else if (hasUnexplained) {
    caveatLines.push("Lưu ý: có khoản chi chưa giải trình cần đối chiếu trực tiếp trên sổ cái công khai.")
  }

  if (excludedNonVndCampaignCount > 0) {
    caveatLines.push(
      allCampaignsNonVnd
        ? `Lưu ý: ${formatGroupedInt(excludedNonVndCampaignCount)} chiến dịch dùng đơn vị ngoài VND không cộng vào tổng VND.`
        : `Lưu ý: tổng số liệu VND chưa gồm ${formatGroupedInt(excludedNonVndCampaignCount)} chiến dịch dùng đơn vị ngoài VND.`
    )
  } else if (hasUncertainExcludedNonVnd) {
    caveatLines.push("Lưu ý: sổ cái có thể gồm chiến dịch dùng đơn vị ngoài VND không cộng vào tổng VND.")
  }

  if (typeFilter !== null && (input.summaries ?? []).some((s) => s?.category?.applies_to === "both")) {
    caveatLines.push("Lưu ý: danh mục dùng chung có thể gồm số liệu cả Từ thiện và Dự án sáng tạo.")
  }

  caveatLines.push(...truncatedCaveatLines)

  const title = scopeLabel ? `Chỉ số minh bạch · ${scopeLabel}` : "Chỉ số minh bạch theo lĩnh vực"
  const subtitleScope = scopeLabel ? "nhóm danh mục phù hợp" : "toàn danh mục"
  const subtitle = verifiedDate
    ? `Tổng hợp từ sao kê công khai (${subtitleScope}) · Cập nhật ${verifiedDate} (giờ VN)`
    : `Tổng hợp từ sao kê ngân hàng công khai (${subtitleScope}) trên Give.vn`

  const liveModel: CategoriesIndexCardModel = {
    width: CATEGORIES_INDEX_CARD_SIZE,
    height: CATEGORIES_INDEX_CARD_SIZE,
    mode: "live",
    fallbackReason: null,
    typeFilter,
    filename: buildCategoriesIndexCardFilename(typeFilter),
    canonicalUrl,
    eyebrow: CATEGORIES_INDEX_CARD_EYEBROW,
    statusBadgeText: hasUnexplained ? "Cần đối chiếu khoản chi" : "Dữ liệu sao kê công khai",
    statusBadgeTone: hasUnexplained ? "warning" : "brand",
    title,
    subtitle,
    metrics: [
      {
        label: "CHIẾN DỊCH CÔNG KHAI",
        valueText: formatGroupedInt(publicCampaignCount),
        subText: campaignsSubText,
        tone: "neutral",
      },
      inflowMetric,
      explainedMetric,
      contributorsMetric,
    ],
    topCauses,
    principles: null,
    caveatLines,
    disclaimer: CATEGORIES_INDEX_CARD_DISCLAIMER,
    footerLine: CATEGORIES_INDEX_CARD_FOOTER_LINE,
    footerSubline: `${displayHostPath(canonicalUrl)} · Sổ cái mở give.vn/minh-bach`,
    exactAmounts: allCampaignsNonVnd
      ? null
      : {
          verifiedInflowVnd,
          disbursedVnd,
          explainedOutVnd: clampedExplainedOutVnd,
          unexplainedOutVnd: computedUnexplainedOutVnd,
        },
  }

  if (isModelSafe(liveModel)) {
    return liveModel
  }

  const fallback = buildCharterModel(safeOrigin, typeFilter, "guard")
  return isModelSafe(fallback) ? fallback : buildCharterModel(CANONICAL_GIVE_SHARE_ORIGIN, typeFilter, "guard")
}

/**
 * Builds a concise, Decree-13 zero-PII plain-Vietnamese share caption for
 * Zalo, Facebook, press, or CSR posts directly from a validated
 * `CategoriesIndexCardModel`.
 */
export function buildCategoriesIndexShareCaption(model: CategoriesIndexCardModel): string {
  const safePath = buildCanonicalPath(model.typeFilter)
  const fallbackUrl = `${CANONICAL_GIVE_SHARE_ORIGIN}${safePath}`
  const minimalFallback = `Chỉ số minh bạch theo lĩnh vực trên Give.vn\nXem chi tiết: ${fallbackUrl}`
  const safeCanonicalUrl = isSafeCategoriesIndexCardText(model.canonicalUrl, { skipJargonCheck: true })
    ? model.canonicalUrl
    : fallbackUrl

  if (model.mode === "charter" || !model.metrics) {
    const intro =
      model.fallbackReason === "empty"
        ? "Hiện chưa có chiến dịch công khai nào trong phạm vi danh mục này trên Give.vn."
        : "Khám phá các lĩnh vực gây quỹ trên Give.vn: tiền ủng hộ đi thẳng vào tài khoản riêng của từng chiến dịch, 0% phí nền tảng, Give không giữ tiền."
    const lines = [
      `${model.title} trên Give.vn`,
      intro,
      ...model.caveatLines,
      `Xem danh mục và sổ cái công khai: ${safeCanonicalUrl}`,
    ]
    const safeLines = lines.filter((line, idx) =>
      isSafeCategoriesIndexCardText(line, { skipJargonCheck: idx === lines.length - 1 })
    )
    return safeLines.length > 0 ? safeLines.join("\n") : minimalFallback
  }

  const [campaigns, inflow, explained, contributors] = model.metrics
  const lines: string[] = [
    `${model.title} trên Give.vn`,
    `- Chiến dịch công khai: ${campaigns.valueText} (${campaigns.subText})`,
  ]

  if (inflow.valueText !== "Chưa có") {
    lines.push(`- Tiền đã nhận qua sao kê: ${inflow.valueText}`)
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

  if (model.topCauses.length > 0) {
    lines.push("Lĩnh vực nổi bật:")
    for (const row of model.topCauses) {
      const parts = [row.campaignCountText]
      if (row.inflowText !== "Chưa có VND") parts.push(row.inflowText)
      if (row.explainedText !== "Chưa có") parts.push(`giải trình ${row.explainedText}`)
      lines.push(`  · ${row.name}: ${parts.join(" · ")}`)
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
      return isSafeCategoriesIndexCardText(`- Chi tiêu đã giải trình: [PCT]${line.slice(percentPrefix.length)}`)
    }
    if (line.startsWith("  · ")) {
      const scrubbedPct = line.replace(/giải trình (?:100|[1-9]?\d)%$/, "giải trình [PCT]")
      return isSafeCategoriesIndexCardText(scrubbedPct)
    }
    return isSafeCategoriesIndexCardText(line, { skipJargonCheck: idx === lines.length - 1 })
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

function resolveToneColors(tone: CategoriesIndexCardTone): { bg: string; fg: string } {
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
 * Renders the crisp 1080x1080 Cross-Cause Transparency Benchmark Card PNG onto
 * `canvas` using `DESIGN.md` semantic light colors, Be Vietnam Pro typography
 * via `resolveCanvasSansFont()`, and zero external network requests.
 *
 * Returns `false` if a 2D canvas context is unavailable.
 */
export function renderCategoriesIndexCardCanvas(canvas: HTMLCanvasElement, model: CategoriesIndexCardModel): boolean {
  if (!canvas || typeof canvas.getContext !== "function") return false
  const size = CATEGORIES_INDEX_CARD_SIZE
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

  // 2. Header row: Give wordmark drawn first for collision bound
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

  // 4. Main content area (2x2 KPI grid + top causes breakdown OR 3 charter principle panels)
  const bodyTopY = Math.max(cursorY + 24, 240)
  let bodyBottomY = bodyTopY

  if (model.mode === "live" && model.metrics) {
    const hasTopCauses = model.topCauses.length > 0
    const hasCaveats = model.caveatLines.length > 0
    const compactForCaveats = hasTopCauses && hasCaveats
    const colGap = 18
    const rowGap = compactForCaveats ? 12 : 16
    const colW = Math.floor((contentW - colGap) / 2)
    const tileH = compactForCaveats ? 126 : hasTopCauses ? 148 : 188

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
      ctx.fillText(labelLine, x + 24, y + (compactForCaveats ? 16 : hasTopCauses ? 20 : 28), colW - 48)

      const valueFontSize =
        metric.valueText.length >= 16
          ? compactForCaveats
            ? 28
            : hasTopCauses
              ? 30
              : 34
          : compactForCaveats
            ? 32
            : hasTopCauses
              ? 36
              : 42
      ctx.font = `700 ${valueFontSize}px ${sansFont}`
      ctx.fillStyle = valueColor
      ctx.fillText(metric.valueText, x + 24, y + (compactForCaveats ? 40 : hasTopCauses ? 48 : 66), colW - 48)

      ctx.font = `500 ${compactForCaveats ? 16 : hasTopCauses ? 17 : 19}px ${sansFont}`
      ctx.fillStyle = metric.tone === "warning" ? CARD_COLORS.warning : CARD_COLORS.muted
      const subLines = wrapCanvasLines(ctx, metric.subText, colW - 48, compactForCaveats ? 2 : 2)
      subLines.forEach((line, lineIdx) => {
        ctx.fillText(
          line,
          x + 24,
          y + (compactForCaveats ? 80 : hasTopCauses ? 96 : 124) + lineIdx * (compactForCaveats ? 19 : 21),
          colW - 48
        )
      })
    })

    bodyBottomY = bodyTopY + tileH * 2 + rowGap

    // Compact cross-cause breakdown strip (up to 3 top causes)
    if (hasTopCauses) {
      const stripTopY = bodyBottomY + (compactForCaveats ? 14 : 20)
      const headerH = compactForCaveats ? 32 : 38
      const rowH = compactForCaveats ? 40 : 48
      const stripH = headerH + model.topCauses.length * rowH + (compactForCaveats ? 10 : 14)
      fillRoundedRect(ctx, padX, stripTopY, contentW, stripH, 12, CARD_COLORS.surface, CARD_COLORS.border, 2)

      ctx.textAlign = "left"
      ctx.textBaseline = "middle"
      ctx.font = `700 15px ${sansFont}`
      ctx.fillStyle = CARD_COLORS.muted
      ctx.fillText("LĨNH VỰC NỔI BẬT", padX + 24, stripTopY + (compactForCaveats ? 19 : 24))

      ctx.textAlign = "right"
      ctx.fillText("ĐÃ NHẬN (VND) · GIẢI TRÌNH", padX + contentW - 24, stripTopY + (compactForCaveats ? 19 : 24))

      model.topCauses.forEach((row, idx) => {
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
        const nameMaxW = Math.floor(contentW * 0.52)
        ctx.textAlign = "left"
        ctx.textBaseline = "middle"
        ctx.font = `600 19px ${sansFont}`
        ctx.fillStyle = CARD_COLORS.text
        const nameLine = wrapCanvasLines(ctx, `${row.name} (${row.campaignCountText})`, nameMaxW, 1)[0] ?? row.name
        ctx.fillText(nameLine, padX + 24, midY, nameMaxW)

        ctx.textAlign = "right"
        ctx.font = `700 19px ${sansFont}`
        ctx.fillStyle = resolveToneColors(row.explainedTone).fg
        ctx.fillText(row.explainedText, padX + contentW - 24, midY)

        const explainedWidth = ctx.measureText(row.explainedText).width
        ctx.font = `600 19px ${sansFont}`
        ctx.fillStyle = CARD_COLORS.text
        const inflowMaxW = contentW - nameMaxW - explainedWidth - 96
        ctx.fillText(row.inflowText, padX + contentW - 24 - explainedWidth - 18, midY, Math.max(80, inflowMaxW))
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
        wrappedCaveats[wrappedCaveats.length - 1] =
          `+${formatGroupedInt(droppedCaveatCount + 1)} lưu ý phạm vi khác; xem chi tiết trực tiếp trên danh mục.`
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
