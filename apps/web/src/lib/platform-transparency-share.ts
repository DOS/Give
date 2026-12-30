import { formatVndBigInt } from "./budget-planner"
import { CANONICAL_GIVE_SHARE_ORIGIN, containsGvCode, sanitizeGiveShareOrigin } from "./give-share-origin"
import { detectTextPiiKinds } from "./pii-guard"

/**
 * Pure, client-safe & SSR-safe helpers for `/minh-bach` (Give v111E, DOS/Give#1506):
 * 1. `buildPlatformTransparencyShareCaption`: 1-click Zalo / Facebook platform
 *    transparency summary kit (live verified public aggregates or graceful
 *    static zero-custody charter fallback when stats are unavailable/empty).
 * 2. `buildPlatformTransparencyDatasetJsonLd`: Schema.org `Dataset` structured
 *    data referencing `/minh-bach/export` (CSV) and `/minh-bach/ledger.json`
 *    (JSON) with fail-closed `dateModified` omission when unavailable (`#1162`).
 *
 * Security, Decree 13/2023 zero-PII, honesty & zero-spend invariants:
 * - 100% browser-local & SSR-safe: zero `server-only`, Node, Supabase, or AI
 *   SDK imports; zero network calls; $0 Vercel AI Gateway spend.
 * - Normalizes `origin` strictly via `sanitizeGiveShareOrigin` (canonical
 *   `https://give.vn` or safe `https://<subdomain>.give.vn`).
 * - Fail-closed Decree-13 zero-PII & zero-`GV…` gate on every emitted caption:
 *   guarantees `detectTextPiiKinds(caption).length === 0 && !containsGvCode(caption)`.
 * - Strict honesty invariants:
 *   - Never fabricates `0 ₫` or unavailable metrics when `stats === null` or
 *     `publicCampaignCount === 0` (or when all public campaigns are non-VND).
 *   - Never claims `100%` explained when `totalUnexplainedOutCount > 0`,
 *     malformed, or inconsistent with `totalExplainedOutVnd < totalDisbursedVnd`
 *     (caps explained `%` at `<= 99%` and appends a neutral caveat).
 *   - Discloses `isTruncated` scan cap and `excludedNonVndCampaignCount > 0`.
 *   - Plain Vietnamese only, zero internal/vendor jargon, zero tax-deduction claims.
 */

export const PLATFORM_TRANSPARENCY_SHARE_CANONICAL_ORIGIN = CANONICAL_GIVE_SHARE_ORIGIN
export const PLATFORM_TRANSPARENCY_SHARE_PATH = "/minh-bach"
export const PLATFORM_TRANSPARENCY_EXPORT_CSV_PATH = "/minh-bach/export"
export const PLATFORM_TRANSPARENCY_LEDGER_JSON_PATH = "/minh-bach/ledger.json"
export const PLATFORM_TRANSPARENCY_SHARE_VERIFY_LINE = "Kiểm tra độ tin cậy tại give.vn/kiem-tra"
export const PLATFORM_TRANSPARENCY_SHARE_COPY_LABEL = "Chép tóm tắt minh bạch Give.vn cho Zalo / FB"
export const PLATFORM_TRANSPARENCY_SHARE_TOAST_LABEL = "tóm tắt minh bạch Give.vn gửi Zalo / Facebook"
export const PLATFORM_TRANSPARENCY_SHARE_CAMPAIGN_LIMIT = 5000

export type PlatformTransparencyAmountLike = bigint | number | string

/**
 * Strictly public-aggregate snapshot accepted by `buildPlatformTransparencyShareCaption`.
 * Structurally compatible with `PlatformStats` without importing server-only modules.
 */
export interface PlatformTransparencyShareStats {
  readonly publicCampaignCount: number
  readonly liveCampaignCount?: number | null
  readonly totalVerifiedInflowVnd?: PlatformTransparencyAmountLike | null
  readonly totalDisbursedVnd?: PlatformTransparencyAmountLike | null
  readonly totalExplainedOutVnd?: PlatformTransparencyAmountLike | null
  readonly totalUnexplainedOutCount?: number | null
  readonly disbursementsExplainedPercent?: number | null
  readonly totalContributorsCount?: number | null
  readonly excludedNonVndCampaignCount?: number | null
  readonly isTruncated?: boolean
}

export interface PlatformTransparencyShareCaptionInput {
  readonly stats?: PlatformTransparencyShareStats | null
  readonly origin?: string | null
  /** Optional campaign scan cap shown when `stats.isTruncated === true` (defaults to `5000`). */
  readonly limit?: number | null
}

export interface PlatformTransparencyDatasetJsonLdInput {
  readonly origin?: string | null
  /**
   * Verified ISO-8601 timestamp from `openLedger.generatedAt`.
   * Strictly omitted when `openLedger` is unavailable or invalid (`#1162`).
   */
  readonly dateModified?: string | null
}

const DECIMAL_UINT_RE = /^\d{1,19}$/
const MAX_VND_BIGINT = 1_000_000_000_000_000_000n
const MAX_SAFE_COUNT = Number.MAX_SAFE_INTEGER
const ISO_DATE_PATTERN =
  /^(\d{4})-(\d{2})-(\d{2})(?:[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}(?::?\d{2})?)?)?$/i

function parseNonNegativeBigIntOrNull(value: PlatformTransparencyAmountLike | null | undefined): bigint | null {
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

function isMalformedNonNullishAmount(value: PlatformTransparencyAmountLike | null | undefined): boolean {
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

function isValidCalendarIsoDate(value: string | null | undefined): string | undefined {
  if (typeof value !== "string") return undefined
  const trimmed = value.trim()
  if (!trimmed) return undefined
  const match = ISO_DATE_PATTERN.exec(trimmed)
  if (!match) return undefined
  const year = Number(match[1])
  const month = Number(match[2])
  const day = Number(match[3])
  const calendarDate = new Date(Date.UTC(year, month - 1, day))
  if (
    calendarDate.getUTCFullYear() !== year ||
    calendarDate.getUTCMonth() !== month - 1 ||
    calendarDate.getUTCDate() !== day
  ) {
    return undefined
  }
  return Number.isNaN(Date.parse(trimmed)) ? undefined : trimmed
}

function resolveExplainedPercent({
  disbursementsExplainedPercent,
  totalDisbursedVnd,
  totalExplainedOutVnd,
  hasMalformedDisbursed,
  hasMalformedExplainedOut,
  hasUnexplained,
  canFallbackToLedger,
}: {
  disbursementsExplainedPercent: number | null | undefined
  totalDisbursedVnd: bigint | null
  totalExplainedOutVnd: bigint | null
  hasMalformedDisbursed: boolean
  hasMalformedExplainedOut: boolean
  hasUnexplained: boolean
  canFallbackToLedger: boolean
}): number | null {
  if (
    disbursementsExplainedPercent === null ||
    totalDisbursedVnd === 0n ||
    hasMalformedDisbursed ||
    hasMalformedExplainedOut
  ) {
    return null
  }

  const computedFromLedger =
    totalDisbursedVnd !== null && totalDisbursedVnd > 0n && totalExplainedOutVnd !== null
      ? Number(
          ((totalExplainedOutVnd > totalDisbursedVnd ? totalDisbursedVnd : totalExplainedOutVnd) * 100n) /
            totalDisbursedVnd
        )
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
  return hasUnexplained ? Math.min(99, rawPercent) : Math.min(100, rawPercent)
}

function assembleStaticCharterCaption(safeOrigin: string): string {
  const canonicalUrl = `${safeOrigin}${PLATFORM_TRANSPARENCY_SHARE_PATH}`
  return [
    "Minh bạch & Sổ cái công khai Give.vn",
    "Mỗi chiến dịch dùng một tài khoản ngân hàng riêng theo Nghị định 93/2021; tiền ủng hộ đi thẳng vào tài khoản chiến dịch và công khai sao kê thu chi kèm chứng từ.",
    `Xem nguyên tắc minh bạch & sổ cái công khai (0% phí nền tảng · Give không giữ tiền): ${canonicalUrl}`,
    PLATFORM_TRANSPARENCY_SHARE_VERIFY_LINE,
  ].join("\n")
}

function isPlatformCaptionSafe(caption: string): boolean {
  return detectTextPiiKinds(caption).length === 0 && !containsGvCode(caption)
}

/**
 * Builds a concise, Decree-13 zero-PII plain-Vietnamese platform transparency
 * summary caption for 1-click sharing into Zalo or Facebook groups from `/minh-bach`.
 *
 * - When `stats !== null && stats.publicCampaignCount > 0`: formats verified
 *   public aggregates with strict honesty caps (`<= 99%` explained + neutral
 *   caveat when unexplained outflows exist or are malformed, plus truncation
 *   and non-VND exclusion disclosures).
 * - When `stats === null` (DB unavailable) or `publicCampaignCount === 0`:
 *   emits a clean static zero-custody transparency charter caption without
 *   fabricating `0 ₫` or unavailable metrics.
 * - Fails closed on Decree-13 PII or `GV…` code checks.
 */
export function buildPlatformTransparencyShareCaption(input: PlatformTransparencyShareCaptionInput = {}): string {
  const safeOrigin = sanitizeGiveShareOrigin(input.origin)
  const stats = input.stats ?? null

  const publicCampaignCount = parseNonNegativeDisplayIntOrNull(stats?.publicCampaignCount)
  if (!stats || publicCampaignCount === null || publicCampaignCount === 0) {
    const staticCandidate = assembleStaticCharterCaption(safeOrigin)
    return isPlatformCaptionSafe(staticCandidate)
      ? staticCandidate
      : assembleStaticCharterCaption(PLATFORM_TRANSPARENCY_SHARE_CANONICAL_ORIGIN)
  }

  const canonicalUrl = `${safeOrigin}${PLATFORM_TRANSPARENCY_SHARE_PATH}`
  const liveCampaignCountRaw = parseNonNegativeDisplayIntOrNull(stats.liveCampaignCount)
  const liveCampaignCount = liveCampaignCountRaw !== null ? Math.min(publicCampaignCount, liveCampaignCountRaw) : null
  const totalContributorsCount = parseNonNegativeDisplayIntOrNull(stats.totalContributorsCount)

  const totalVerifiedInflowVnd = parseNonNegativeBigIntOrNull(stats.totalVerifiedInflowVnd)
  const totalDisbursedVnd = parseNonNegativeBigIntOrNull(stats.totalDisbursedVnd)
  const totalExplainedOutVnd = parseNonNegativeBigIntOrNull(stats.totalExplainedOutVnd)
  const hasMalformedDisbursed = isMalformedNonNullishAmount(stats.totalDisbursedVnd)
  const hasMalformedExplainedOut = isMalformedNonNullishAmount(stats.totalExplainedOutVnd)

  const totalUnexplainedOutCount = parsePositiveCeilCount(stats.totalUnexplainedOutCount)
  const hasUncertainUnexplained = isMalformedNonNullishCount(stats.totalUnexplainedOutCount)
  const hasLedgerUnexplainedDelta =
    totalDisbursedVnd !== null &&
    totalExplainedOutVnd !== null &&
    totalDisbursedVnd > 0n &&
    totalExplainedOutVnd < totalDisbursedVnd
  const hasUnexplained = totalUnexplainedOutCount > 0 || hasUncertainUnexplained || hasLedgerUnexplainedDelta
  const canFallbackToLedger =
    stats.totalUnexplainedOutCount !== undefined && stats.totalUnexplainedOutCount !== null && !hasUncertainUnexplained

  const explainedPercent = resolveExplainedPercent({
    disbursementsExplainedPercent: stats.disbursementsExplainedPercent,
    totalDisbursedVnd,
    totalExplainedOutVnd,
    hasMalformedDisbursed,
    hasMalformedExplainedOut,
    hasUnexplained,
    canFallbackToLedger,
  })

  const excludedNonVndCampaignCount = parsePositiveCeilCount(stats.excludedNonVndCampaignCount)
  const hasUncertainExcludedNonVnd = isMalformedNonNullishCount(stats.excludedNonVndCampaignCount)
  const allCampaignsNonVnd =
    excludedNonVndCampaignCount >= publicCampaignCount &&
    (totalVerifiedInflowVnd ?? 0n) === 0n &&
    (totalDisbursedVnd ?? 0n) === 0n

  const isTruncated = stats.isTruncated === true
  const limit = parsePositiveLimitOrNull(input.limit) ?? PLATFORM_TRANSPARENCY_SHARE_CAMPAIGN_LIMIT

  const lines: string[] = ["Minh bạch & Sổ cái công khai Give.vn"]

  const campaignSummaryParts: string[] = []
  const liveSuffix =
    liveCampaignCount !== null && liveCampaignCount > 0 ? ` (${formatGroupedInt(liveCampaignCount)} đang gây quỹ)` : ""
  campaignSummaryParts.push(`Toàn nền tảng: ${formatGroupedInt(publicCampaignCount)} chiến dịch công khai${liveSuffix}`)
  if (totalContributorsCount !== null && totalContributorsCount > 0) {
    campaignSummaryParts.push(`${formatGroupedInt(totalContributorsCount)} lượt ủng hộ & đồng hành`)
  }
  lines.push(campaignSummaryParts.join(" · "))

  if (!allCampaignsNonVnd) {
    const moneyParts: string[] = []
    if (totalVerifiedInflowVnd !== null) {
      moneyParts.push(`Tiền ủng hộ đã vào tài khoản: ${formatCleanVndBigInt(totalVerifiedInflowVnd)}`)
    }
    if (explainedPercent !== null) {
      moneyParts.push(`Chi tiêu đã giải trình: ${explainedPercent}%`)
    }
    if (moneyParts.length > 0) {
      lines.push(moneyParts.join(" · "))
    }
  }

  if (totalUnexplainedOutCount > 0) {
    lines.push(`Lưu ý: còn ${formatGroupedInt(totalUnexplainedOutCount)} khoản chi chưa giải trình công khai.`)
  } else if (hasUncertainUnexplained || hasLedgerUnexplainedDelta) {
    lines.push("Lưu ý: có khoản chi chưa giải trình cần đối chiếu trực tiếp trên sổ cái công khai.")
  }

  if (excludedNonVndCampaignCount > 0) {
    if (allCampaignsNonVnd) {
      lines.push(
        `Lưu ý: ${formatGroupedInt(excludedNonVndCampaignCount)} chiến dịch dùng đơn vị ngoài VND không cộng vào tổng VND; xem chi tiết trực tiếp trên sổ cái công khai.`
      )
    } else {
      lines.push(
        `Lưu ý: tổng số liệu VND chưa gồm ${formatGroupedInt(excludedNonVndCampaignCount)} chiến dịch dùng đơn vị ngoài VND.`
      )
    }
  } else if (hasUncertainExcludedNonVnd) {
    lines.push(
      "Lưu ý: sổ cái có thể gồm chiến dịch dùng đơn vị ngoài VND không cộng vào tổng VND; xem chi tiết trực tiếp trên trang minh bạch."
    )
  }

  if (isTruncated) {
    lines.push(`Lưu ý phạm vi: mới tổng hợp ${formatGroupedInt(limit)} chiến dịch công khai đầu tiên trên hệ thống.`)
  }

  lines.push(`Xem sổ cái công khai, tải CSV/JSON (0% phí nền tảng · Give không giữ tiền): ${canonicalUrl}`)
  lines.push(PLATFORM_TRANSPARENCY_SHARE_VERIFY_LINE)

  const candidate = lines.join("\n")
  if (isPlatformCaptionSafe(candidate)) {
    return candidate
  }

  const staticFallback = assembleStaticCharterCaption(safeOrigin)
  if (isPlatformCaptionSafe(staticFallback)) {
    return staticFallback
  }
  return assembleStaticCharterCaption(PLATFORM_TRANSPARENCY_SHARE_CANONICAL_ORIGIN)
}

/**
 * Schema.org `Dataset` JSON-LD for Give.vn's flagship Open Transparency Ledger
 * (`/minh-bach`), listing both CSV (`/minh-bach/export`) and JSON
 * (`/minh-bach/ledger.json`) distributions.
 *
 * Strictly omits `dateModified` when `dateModified` is unavailable or invalid
 * (`#1162` fail-closed freshness invariant). Zero PII, zero `GV…` codes.
 */
export function buildPlatformTransparencyDatasetJsonLd(input: PlatformTransparencyDatasetJsonLdInput = {}) {
  const safeOrigin = sanitizeGiveShareOrigin(input.origin)
  const validModified = isValidCalendarIsoDate(input.dateModified)

  return {
    "@context": "https://schema.org",
    "@type": "Dataset",
    name: "Sổ cái minh bạch công khai toàn nền tảng Give",
    description:
      "Dữ liệu tổng hợp công khai theo hình thức gây quỹ và danh mục từ sao kê các chiến dịch công khai trên Give.vn (không chứa thông tin cá nhân hay số tài khoản ngân hàng).",
    url: `${safeOrigin}${PLATFORM_TRANSPARENCY_SHARE_PATH}`,
    inLanguage: "vi",
    isAccessibleForFree: true,
    ...(validModified ? { dateModified: validModified } : {}),
    publisher: {
      "@type": "Organization",
      name: "Give",
      url: safeOrigin,
    },
    distribution: [
      {
        "@type": "DataDownload",
        encodingFormat: "text/csv",
        contentUrl: `${safeOrigin}${PLATFORM_TRANSPARENCY_EXPORT_CSV_PATH}`,
      },
      {
        "@type": "DataDownload",
        encodingFormat: "application/json",
        contentUrl: `${safeOrigin}${PLATFORM_TRANSPARENCY_LEDGER_JSON_PATH}`,
      },
    ],
  } as const
}
