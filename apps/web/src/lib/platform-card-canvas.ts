import { formatVndBigInt } from "./budget-planner"
import { resolveCanvasSansFont, wrapCanvasLines } from "./canvas-cards"
import { CANONICAL_GIVE_SHARE_ORIGIN, containsGvCode, sanitizeGiveShareOrigin } from "./give-share-origin"
import { detectTextPiiKinds, INVISIBLE_CHARS_RE } from "./pii-guard"
import {
  PLATFORM_TRANSPARENCY_SHARE_CAMPAIGN_LIMIT,
  PLATFORM_TRANSPARENCY_SHARE_PATH,
  type PlatformTransparencyAmountLike,
  type PlatformTransparencyShareStats,
} from "./platform-transparency-share"

/**
 * Pure view-model builder and 100% browser-local HTML5 Canvas 2D renderer for
 * the `/minh-bach` 1080x1080 PNG Platform Transparency Proof Card
 * ("Sổ cái công khai toàn nền tảng", Give v116B, DOS/Give#1556).
 *
 * Strict invariants:
 * - Zero `server-only`, Node, Supabase, React, or AI SDK imports; zero network
 *   requests; 0 VND Vercel AI Gateway spend.
 * - Strict Decree 13/2023/NĐ-CP zero-PII & zero-`GV…` fail-closed gate across
 *   every rendered string and the exported `.png` filename.
 * - Strict honesty invariants (matching `platform-transparency-share.ts`):
 *   - Neutral non-custodial principle card when `stats === null` or
 *     `publicCampaignCount === 0` (never fabricates `0 ₫`, `0 chiến dịch`, or `0%`).
 *   - Displays `Chưa có` for any missing/malformed live aggregate instead of fabricating `0 ₫`.
 *   - Caps explained disbursement ratio at `<= 99%` whenever unexplained outflows
 *     exist, are malformed, or contradict `totalExplainedOutVnd < totalDisbursedVnd`.
 *   - Discloses `isTruncated` scan caps and excluded non-VND campaigns accurately.
 *   - Omits `generatedAt` date completely when absent or invalid.
 * - Strict `#1208` legal/tax neutrality, zero banned internal/vendor jargon, and
 *   zero U+2014 em-dashes in any rendered text or filename.
 * - Follows `DESIGN.md` semantic light palette, low corner radii, and Be
 *   Vietnam Pro typography via `resolveCanvasSansFont()`.
 */

export const PLATFORM_CARD_SIZE = 1080 as const
export const PLATFORM_CARD_FILENAME = "give-so-cai-minh-bach.png"
export const PLATFORM_CARD_EYEBROW = "SỔ CÁI MINH BẠCH"
export const PLATFORM_CARD_LIVE_TITLE = "Sổ cái công khai toàn nền tảng Give.vn"
export const PLATFORM_CARD_CHARTER_TITLE = "Nguyên tắc minh bạch không giữ tiền"
export const PLATFORM_CARD_FOOTER_LINE = "give.vn/minh-bach · 0% phí nền tảng · Give không giữ tiền"
export const PLATFORM_CARD_FOOTER_SUBLINE = "Kiểm tra độ tin cậy tại give.vn/kiem-tra · Sổ cái mở CSV / JSON"
export const PLATFORM_CARD_DISCLAIMER =
  "Tổng hợp từ sao kê công khai của các chiến dịch trên Give.vn (không chứa thông tin cá nhân theo Nghị định 13/2023). Không thay thế tư vấn pháp lý hay thuế chính thức."

const DECIMAL_UINT_RE = /^\d{1,19}$/
const MAX_VND_BIGINT = 1_000_000_000_000_000_000n
const MAX_SAFE_COUNT = Number.MAX_SAFE_INTEGER
const VIETNAM_OFFSET_MS = 7 * 60 * 60 * 1000
const ISO_DATE_PATTERN =
  /^(\d{4})-(\d{2})-(\d{2})(?:[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}(?::?\d{2})?))?$/i
const COMPUTED_PERCENT_VALUE_RE = /^(?:100|[1-9]?\d)%$/

const FORBIDDEN_LEGAL_TAX_RE =
  /\b20\s*%|TT\s*96(?:\/2015)?|Thông tư\s*96|Thong tu\s*96|khấu trừ thuế chắc chắn|khau tru thue chac chan|miễn thuế|mien thue|hoàn thuế|hoan thue|chứng nhận chính thức|chung nhan chinh thuc|được cấp phép|duoc cap phep|đã được duyệt pháp lý|da duoc duyet phap ly/i
const FORBIDDEN_JARGON_RE =
  /\b(?:AI Gateway|zero-custody|all-or-nothing|append-only|BigInt|RAM|PII|PKCE|Blob|localStorage|sessionStorage|DOSafe|NAPAS\d*|EMVCo|Supabase|Tingee|Vercel|Postgres|AER|BIN|webhook|HMAC-SHA512|sub-merchant|Master Merchant)\b|gemini-|DOS\s*Claw|bốn mắt|bon mat|4\s*lớp|4\s*lop|Đăng nhập bằng DOS\.Me|Dang nhap bang DOS\.Me|0%\s*giữ\s*(?:hộ\s*)?tiền|0%\s*giu\s*(?:ho\s*)?tien/i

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

export type PlatformCardTone = "brand" | "warning" | "neutral"
export type PlatformCardMode = "live" | "charter"
export type PlatformCardFallbackReason = "unavailable" | "empty" | "guard"

export interface PlatformCardInput {
  readonly stats?: PlatformTransparencyShareStats | null
  readonly origin?: string | null
  /** Optional campaign scan cap shown when `stats.isTruncated === true` (defaults to `5000`). */
  readonly limit?: number | null
  /**
   * Verified ISO-8601 freshness timestamp from `openLedger.generatedAt`.
   * Strictly omitted when absent or invalid (never fabricated).
   */
  readonly generatedAt?: string | null
}

export interface PlatformCardMetric {
  readonly label: string
  readonly valueText: string
  readonly subText: string
  readonly tone: PlatformCardTone
}

export interface PlatformCardPrinciple {
  readonly index: number
  readonly title: string
  readonly body: string
}

export interface PlatformCardModel {
  readonly width: typeof PLATFORM_CARD_SIZE
  readonly height: typeof PLATFORM_CARD_SIZE
  readonly mode: PlatformCardMode
  readonly fallbackReason: PlatformCardFallbackReason | null
  readonly canonicalUrl: string
  readonly eyebrow: string
  readonly statusBadgeText: string
  readonly statusBadgeTone: PlatformCardTone
  readonly title: string
  readonly subtitle: string
  readonly metrics: readonly [PlatformCardMetric, PlatformCardMetric, PlatformCardMetric, PlatformCardMetric] | null
  readonly principles: readonly PlatformCardPrinciple[] | null
  readonly caveatLines: readonly string[]
  readonly disclaimer: string
  readonly footerLine: string
  readonly footerSubline: string
}

const CHARTER_PRINCIPLES: readonly PlatformCardPrinciple[] = [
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
    title: "Sao kê công khai & tự kiểm chứng",
    body: "Mọi khoản thu chi kèm chứng từ đều công khai để cộng đồng tải CSV / JSON và tự đối chiếu độc lập.",
  },
] as const

function foldAsciiForGuard(raw: string): string {
  return raw
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[đĐ]/g, "d")
}

function isSafePlatformCardText(text: string, options?: { allowComputedPercent?: boolean }): boolean {
  if (!text || text.includes("\u2014")) return false
  const cleaned = text.replace(INVISIBLE_CHARS_RE, "")
  const folded = foldAsciiForGuard(cleaned)
  if (detectTextPiiKinds(cleaned).length > 0 || detectTextPiiKinds(folded).length > 0) return false
  if (containsGvCode(cleaned) || containsGvCode(folded)) return false
  if (FORBIDDEN_JARGON_RE.test(cleaned) || FORBIDDEN_JARGON_RE.test(folded)) return false
  const isBareComputedPercent = options?.allowComputedPercent === true && COMPUTED_PERCENT_VALUE_RE.test(cleaned)
  if (!isBareComputedPercent && (FORBIDDEN_LEGAL_TAX_RE.test(cleaned) || FORBIDDEN_LEGAL_TAX_RE.test(folded))) {
    return false
  }
  return true
}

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

function collectModelStringsWithMeta(model: PlatformCardModel): { text: string; allowComputedPercent?: boolean }[] {
  return [
    { text: model.canonicalUrl },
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
    ...(model.principles ? model.principles.flatMap((p) => [{ text: p.title }, { text: p.body }]) : []),
    ...model.caveatLines.map((text) => ({ text })),
    { text: model.disclaimer },
    { text: model.footerLine },
    { text: model.footerSubline },
  ]
}

function isModelSafe(model: PlatformCardModel): boolean {
  return collectModelStringsWithMeta(model).every((entry) =>
    isSafePlatformCardText(entry.text, { allowComputedPercent: entry.allowComputedPercent })
  )
}

function buildCharterModel(safeOrigin: string, reason: PlatformCardFallbackReason): PlatformCardModel {
  const subtitle =
    reason === "unavailable"
      ? "Số liệu trực tiếp tạm chưa tải được. Nguyên tắc minh bạch không giữ tiền luôn áp dụng cho mọi chiến dịch."
      : reason === "empty"
        ? "Chưa có chiến dịch công khai nào mở gây quỹ. Nguyên tắc minh bạch luôn áp dụng từ chiến dịch đầu tiên."
        : "Mọi chiến dịch công khai trên Give.vn đều tuân thủ nguyên tắc tách bạch tài khoản và công khai sao kê."

  return {
    width: PLATFORM_CARD_SIZE,
    height: PLATFORM_CARD_SIZE,
    mode: "charter",
    fallbackReason: reason,
    canonicalUrl: `${safeOrigin}${PLATFORM_TRANSPARENCY_SHARE_PATH}`,
    eyebrow: PLATFORM_CARD_EYEBROW,
    statusBadgeText: "Không giữ tiền hộ",
    statusBadgeTone: "brand",
    title: PLATFORM_CARD_CHARTER_TITLE,
    subtitle,
    metrics: null,
    principles: CHARTER_PRINCIPLES,
    caveatLines: [],
    disclaimer: PLATFORM_CARD_DISCLAIMER,
    footerLine: PLATFORM_CARD_FOOTER_LINE,
    footerSubline: PLATFORM_CARD_FOOTER_SUBLINE,
  }
}

/**
 * Builds the pure, deterministic, Decree-13-safe view model for the 1080x1080
 * Platform Transparency Proof Card PNG on `/minh-bach`.
 *
 * - Live mode renders strictly public VND aggregates with honest `Chưa có` fallbacks,
 *   a hard `<= 99%` explained ratio cap whenever unexplained outflows exist or
 *   cannot be ruled out, and explicit truncation / non-VND disclosures.
 * - Charter mode renders a neutral non-custodial principle card when stats are
 *   unavailable or empty (never fabricating `0 ₫`, `0 chiến dịch`, or `0%`).
 * - Fails closed to the canonical charter card if any field fails Decree 13
 *   zero-PII, zero-`GV…`, `#1208` neutrality, jargon, or U+2014 checks.
 */
export function buildPlatformCardModel(input: PlatformCardInput = {}): PlatformCardModel {
  const safeOrigin = sanitizeGiveShareOrigin(input.origin)
  const stats = input.stats ?? null

  const publicCampaignCount = parseNonNegativeDisplayIntOrNull(stats?.publicCampaignCount)
  if (!stats || publicCampaignCount === null || publicCampaignCount === 0) {
    const reason: PlatformCardFallbackReason = stats && publicCampaignCount === 0 ? "empty" : "unavailable"
    const charterCandidate = buildCharterModel(safeOrigin, reason)
    return isModelSafe(charterCandidate) ? charterCandidate : buildCharterModel(CANONICAL_GIVE_SHARE_ORIGIN, "guard")
  }

  const liveCampaignCountRaw = parseNonNegativeDisplayIntOrNull(stats.liveCampaignCount)
  const liveCampaignCount = liveCampaignCountRaw !== null ? Math.min(publicCampaignCount, liveCampaignCountRaw) : null
  const totalContributorsCount = parseNonNegativeDisplayIntOrNull(stats.totalContributorsCount)

  const totalVerifiedInflowVnd = parseNonNegativeBigIntOrNull(stats.totalVerifiedInflowVnd)
  const totalDisbursedVnd = parseNonNegativeBigIntOrNull(stats.totalDisbursedVnd)
  const totalExplainedOutVnd = parseNonNegativeBigIntOrNull(stats.totalExplainedOutVnd)
  const hasMalformedDisbursed = isMalformedNonNullishAmount(stats.totalDisbursedVnd)
  const hasMalformedExplainedOut = isMalformedNonNullishAmount(stats.totalExplainedOutVnd)

  const totalUnexplainedOutCount = parsePositiveCeilCount(stats.totalUnexplainedOutCount)
  const isUnexplainedCountMissing =
    stats.totalUnexplainedOutCount === undefined || stats.totalUnexplainedOutCount === null
  const hasUncertainUnexplained =
    isMalformedNonNullishCount(stats.totalUnexplainedOutCount) ||
    (isUnexplainedCountMissing && totalDisbursedVnd !== 0n)
  const hasLedgerUnexplainedDelta =
    totalDisbursedVnd !== null &&
    totalExplainedOutVnd !== null &&
    totalDisbursedVnd > 0n &&
    totalExplainedOutVnd < totalDisbursedVnd
  const hasUnexplained = totalUnexplainedOutCount > 0 || hasUncertainUnexplained || hasLedgerUnexplainedDelta
  const canFallbackToLedger = !isUnexplainedCountMissing && !isMalformedNonNullishCount(stats.totalUnexplainedOutCount)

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
  const verifiedDate = formatVerifiedVietnamDate(input.generatedAt)

  const campaignsSubText =
    liveCampaignCount !== null && liveCampaignCount > 0
      ? `${formatGroupedInt(liveCampaignCount)} đang gây quỹ`
      : "Đã ghi nhận trên sổ cái công khai"

  const inflowMetric: PlatformCardMetric = allCampaignsNonVnd
    ? {
        label: "TIỀN ỦNG HỘ ĐÃ VÀO TÀI KHOẢN",
        valueText: "Chưa có",
        subText: "Không cộng tổng ngoài VND",
        tone: "neutral",
      }
    : totalVerifiedInflowVnd === null
      ? {
          label: "TIỀN ỦNG HỘ ĐÃ VÀO TÀI KHOẢN",
          valueText: "Chưa có",
          subText: "Chưa có dữ liệu VND",
          tone: "neutral",
        }
      : {
          label: "TIỀN ỦNG HỘ ĐÃ VÀO TÀI KHOẢN",
          valueText: formatCleanVndBigInt(totalVerifiedInflowVnd),
          subText: totalVerifiedInflowVnd === 0n ? "Chưa phát sinh giao dịch" : "Đã trừ khoản tự nạp và cam kết",
          tone: "brand",
        }

  let explainedMetric: PlatformCardMetric
  if (allCampaignsNonVnd) {
    explainedMetric = {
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
        totalUnexplainedOutCount > 0
          ? `Còn ${formatGroupedInt(totalUnexplainedOutCount)} khoản chưa giải trình`
          : hasUncertainUnexplained || hasLedgerUnexplainedDelta
            ? "Có khoản chi cần đối chiếu thêm"
            : totalExplainedOutVnd !== null
              ? `Đã giải trình ${formatCleanVndBigInt(totalExplainedOutVnd)}`
              : "Theo sao kê đã giải trình công khai",
      tone: isFull ? "brand" : "warning",
    }
  } else if (totalDisbursedVnd === 0n && !hasMalformedDisbursed && !hasMalformedExplainedOut && !hasUnexplained) {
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
        totalUnexplainedOutCount > 0
          ? `Còn ${formatGroupedInt(totalUnexplainedOutCount)} khoản chưa giải trình`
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

  const contributorsMetric: PlatformCardMetric =
    totalContributorsCount === null
      ? {
          label: "LƯỢT ỦNG HỘ & ĐỒNG HÀNH",
          valueText: "Chưa có",
          subText: "Chưa có dữ liệu",
          tone: "neutral",
        }
      : {
          label: "LƯỢT ỦNG HỘ & ĐỒNG HÀNH",
          valueText: formatGroupedInt(totalContributorsCount),
          subText: totalContributorsCount === 0 ? "Chưa có lượt đóng góp" : "Lượt đóng góp đã ghi nhận",
          tone: "neutral",
        }

  const caveatLines: string[] = []
  if (totalUnexplainedOutCount > 0) {
    caveatLines.push(`Lưu ý: còn ${formatGroupedInt(totalUnexplainedOutCount)} khoản chi chưa giải trình công khai.`)
  } else if (hasUncertainUnexplained || hasLedgerUnexplainedDelta) {
    caveatLines.push("Lưu ý: có khoản chi chưa giải trình cần đối chiếu trực tiếp trên sổ cái công khai.")
  }

  if (excludedNonVndCampaignCount > 0) {
    caveatLines.push(
      allCampaignsNonVnd
        ? `Lưu ý: ${formatGroupedInt(excludedNonVndCampaignCount)} chiến dịch dùng đơn vị ngoài VND không cộng vào tổng VND; xem chi tiết trên sổ cái công khai.`
        : `Lưu ý: tổng số liệu VND chưa gồm ${formatGroupedInt(excludedNonVndCampaignCount)} chiến dịch dùng đơn vị ngoài VND.`
    )
  } else if (hasUncertainExcludedNonVnd) {
    caveatLines.push("Lưu ý: sổ cái có thể gồm chiến dịch dùng đơn vị ngoài VND không cộng vào tổng VND.")
  }

  if (isTruncated) {
    caveatLines.push(
      `Phạm vi tổng hợp: mới tính ${formatGroupedInt(limit)} chiến dịch công khai đầu tiên trên hệ thống.`
    )
  }

  const subtitle = verifiedDate
    ? `Số liệu tổng hợp từ sao kê công khai · Cập nhật ${verifiedDate} (giờ VN)`
    : "Số liệu tổng hợp từ sao kê công khai trên Give.vn"

  const liveModel: PlatformCardModel = {
    width: PLATFORM_CARD_SIZE,
    height: PLATFORM_CARD_SIZE,
    mode: "live",
    fallbackReason: null,
    canonicalUrl: `${safeOrigin}${PLATFORM_TRANSPARENCY_SHARE_PATH}`,
    eyebrow: PLATFORM_CARD_EYEBROW,
    statusBadgeText: hasUnexplained ? "Cần đối chiếu khoản chi" : "Dữ liệu sao kê công khai",
    statusBadgeTone: hasUnexplained ? "warning" : "brand",
    title: PLATFORM_CARD_LIVE_TITLE,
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
    principles: null,
    caveatLines,
    disclaimer: PLATFORM_CARD_DISCLAIMER,
    footerLine: PLATFORM_CARD_FOOTER_LINE,
    footerSubline: PLATFORM_CARD_FOOTER_SUBLINE,
  }

  if (isModelSafe(liveModel)) {
    return liveModel
  }

  const fallback = buildCharterModel(safeOrigin, "guard")
  return isModelSafe(fallback) ? fallback : buildCharterModel(CANONICAL_GIVE_SHARE_ORIGIN, "guard")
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

function resolveToneColors(tone: PlatformCardTone): { bg: string; fg: string } {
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
 * Renders the crisp 1080x1080 Platform Transparency Proof Card PNG onto `canvas`
 * using `DESIGN.md` semantic light colors, Be Vietnam Pro typography via
 * `resolveCanvasSansFont()`, and zero external network requests.
 *
 * Returns `false` if a 2D canvas context is unavailable.
 */
export function renderPlatformCardCanvas(canvas: HTMLCanvasElement, model: PlatformCardModel): boolean {
  const size = PLATFORM_CARD_SIZE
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

  // 2. Header row: Give wordmark (drawn first for explicit collision bound) + eyebrow + status badge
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

  // 3. Headline (max 2 lines) + honest subtitle
  let cursorY = 120
  ctx.textAlign = "left"
  ctx.textBaseline = "top"
  ctx.font = `700 40px ${sansFont}`
  ctx.fillStyle = CARD_COLORS.text
  const titleLines = wrapCanvasLines(ctx, model.title, contentW, 2)
  for (const line of titleLines) {
    ctx.fillText(line, padX, cursorY)
    cursorY += 50
  }

  cursorY += 8
  ctx.font = `500 21px ${sansFont}`
  ctx.fillStyle = CARD_COLORS.muted
  const subtitleLines = wrapCanvasLines(ctx, model.subtitle, contentW, 2)
  for (const line of subtitleLines) {
    ctx.fillText(line, padX, cursorY)
    cursorY += 28
  }

  // 4. Main content area (2x2 live KPI metrics OR 3 non-custodial charter principle panels)
  const bodyTopY = Math.max(cursorY + 28, 258)
  let bodyBottomY = bodyTopY

  if (model.mode === "live" && model.metrics) {
    const colGap = 20
    const rowGap = 20
    const colW = Math.floor((contentW - colGap) / 2)
    const tileH = 188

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
      ctx.font = `700 17px ${sansFont}`
      ctx.fillStyle = labelColor
      const labelLine = wrapCanvasLines(ctx, metric.label, colW - 56, 1)[0] ?? metric.label
      ctx.fillText(labelLine, x + 28, y + 28, colW - 56)

      const valueFontSize = metric.valueText.length >= 16 ? 34 : 42
      ctx.font = `700 ${valueFontSize}px ${sansFont}`
      ctx.fillStyle = valueColor
      ctx.fillText(metric.valueText, x + 28, y + (valueFontSize === 34 ? 70 : 66), colW - 56)

      ctx.font = `500 19px ${sansFont}`
      ctx.fillStyle = metric.tone === "warning" ? CARD_COLORS.warning : CARD_COLORS.muted
      const subLines = wrapCanvasLines(ctx, metric.subText, colW - 56, 2)
      subLines.forEach((line, lineIdx) => {
        ctx.fillText(line, x + 28, y + 124 + lineIdx * 24, colW - 56)
      })
    })

    bodyBottomY = bodyTopY + tileH * 2 + rowGap
  } else {
    const principles = model.principles ?? CHARTER_PRINCIPLES
    const panelH = 128
    const panelGap = 18

    principles.forEach((principle, idx) => {
      const y = bodyTopY + idx * (panelH + panelGap)
      fillRoundedRect(ctx, padX, y, contentW, panelH, 12, CARD_COLORS.surface, CARD_COLORS.border, 2)

      // Number badge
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

  // 6. Optional honest scope caveats box between metrics and disclaimer
  if (model.caveatLines.length > 0) {
    const caveatTopY = bodyBottomY + 20
    const caveatAvailH = disclaimerY - 12 - caveatTopY
    if (caveatAvailH >= 48) {
      const caveatLineH = 23
      const caveatPadY = 14
      const maxLines = Math.max(1, Math.floor((caveatAvailH - caveatPadY * 2) / caveatLineH))
      const wrappedCaveats: string[] = []
      ctx.font = `500 18px ${sansFont}`
      for (const raw of model.caveatLines) {
        const remaining = maxLines - wrappedCaveats.length
        if (remaining <= 0) break
        const lines = wrapCanvasLines(ctx, raw, contentW - 48, Math.min(2, remaining))
        wrappedCaveats.push(...lines.slice(0, remaining))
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
