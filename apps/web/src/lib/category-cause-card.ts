import { resolveCanvasSansFont, wrapCanvasLines } from "./canvas-cards"
import { isValidCategorySlug, resolveCategoryEmbedExplainedPercent, sanitizeCategoryEmbedTitle } from "./category-embed"
import type { CategoryBenchmark } from "./category-hubs"
import { CANONICAL_GIVE_SHARE_ORIGIN, containsGvCode, sanitizeGiveShareOrigin } from "./give-share-origin"
import { detectTextPiiKinds, INVISIBLE_CHARS_RE } from "./pii-guard"

/**
 * Pure view-model builder, share-caption formatter, and 100% browser-local
 * HTML5 Canvas 2D renderer for the `/danh-muc/[slug]` 1080x1080 PNG Category
 * Transparency Benchmark Card ("Minh bạch danh mục", Give v117E, DOS/Give#1571).
 *
 * Strict invariants:
 * - Zero `server-only`, Node, Supabase, React, or AI SDK imports; zero network
 *   requests; 0 VND Vercel AI Gateway spend.
 * - Strict Decree 13/2023/ND-CP zero-PII and zero-`GV...` fail-closed gate
 *   across every rendered string, caption, and exported `.png` filename.
 * - Honest fallback when `benchmark === null` or `campaignCount === 0`:
 *   renders a neutral non-custodial principle card and NEVER fabricates
 *   `0 ₫`, `0 chiến dịch`, or `0%`.
 * - Caps explained disbursement ratio at `<= 99%` whenever unexplained outflows
 *   exist, are malformed, or contradict `explainedOutVnd < disbursedVnd` via
 *   `resolveCategoryEmbedExplainedPercent`.
 * - Discloses `isTruncated` scan caps and `excludedNonVndCampaignCount`.
 * - Strict `#1208` legal/tax neutrality, zero banned internal/vendor jargon,
 *   and zero U+2014 em-dashes in any rendered text, caption, or filename.
 * - Follows `DESIGN.md` semantic light palette, low corner radii, and
 *   Be Vietnam Pro typography via `resolveCanvasSansFont()`.
 */

export const CATEGORY_CAUSE_CARD_SIZE = 1080 as const
export const CATEGORY_CAUSE_CARD_DEFAULT_LIMIT = 5000
export const CATEGORY_CAUSE_CARD_DEFAULT_FILENAME = "give-danh-muc-minh-bach.png"
export const CATEGORY_CAUSE_CARD_DEFAULT_CATEGORY_NAME = "Danh mục gây quỹ"
export const CATEGORY_CAUSE_CARD_EYEBROW = "DANH MỤC GÂY QUỸ"
export const CATEGORY_CAUSE_CARD_FOOTER_LINE = "give.vn · 0% phí nền tảng · Give không giữ tiền"
export const CATEGORY_CAUSE_CARD_DISCLAIMER =
  "Tổng hợp từ sao kê công khai của các chiến dịch trên Give.vn (không chứa thông tin cá nhân theo Nghị định 13/2023). Không thay thế tư vấn pháp lý hay thuế chính thức."

const MAX_SAFE_COUNT = Number.MAX_SAFE_INTEGER
const VIETNAM_OFFSET_MS = 7 * 60 * 60 * 1000
const ISO_DATE_PATTERN =
  /^(\d{4})-(\d{2})-(\d{2})(?:[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}(?::?\d{2})?))?$/i
const COMPUTED_PERCENT_VALUE_RE = /^(?:100|[1-9]?\d)%$/

const FORBIDDEN_LEGAL_TAX_RE =
  /\b20\s*%|TT\s*96(?:\/2015)?|Thông tư\s*96|Thong tu\s*96|thuế\s*TNDN|thue\s*TNDN|\bCIT\b|khấu trừ(?:\s+thuế)?|khau tru(?:\s+thue)?|giảm\s*thuế|giam\s*thue|miễn\s*thuế|mien\s*thue|hoàn\s*thuế|hoan\s*thue|tiết kiệm\s*thuế|tiet kiem\s*thue|ưu\s*đãi\s*thuế|uu\s*dai\s*thue|chứng nhận chính thức|chung nhan chinh thuc|được cấp phép|duoc cap phep|đã được duyệt pháp lý|da duoc duyet phap ly/i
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

export type CategoryCauseCardTone = "brand" | "warning" | "neutral"
export type CategoryCauseCardMode = "live" | "charter"
export type CategoryCauseCardFallbackReason = "unavailable" | "empty" | "guard"

export interface CategoryCauseCardInput {
  readonly slug: string
  readonly categoryName: string
  readonly benchmark?: CategoryBenchmark | null
  readonly isTruncated?: boolean
  readonly ledgerLimit?: number | null
  readonly generatedAt?: string | null
  readonly origin?: string | null
}

export interface CategoryCauseCardMetric {
  readonly label: string
  readonly valueText: string
  readonly subText: string
  readonly tone: CategoryCauseCardTone
}

export interface CategoryCauseCardPrinciple {
  readonly index: number
  readonly title: string
  readonly body: string
}

export interface CategoryCauseCardModel {
  readonly width: typeof CATEGORY_CAUSE_CARD_SIZE
  readonly height: typeof CATEGORY_CAUSE_CARD_SIZE
  readonly mode: CategoryCauseCardMode
  readonly fallbackReason: CategoryCauseCardFallbackReason | null
  readonly slug: string
  readonly categoryName: string
  readonly filename: string
  readonly canonicalUrl: string
  readonly eyebrow: string
  readonly statusBadgeText: string
  readonly statusBadgeTone: CategoryCauseCardTone
  readonly title: string
  readonly subtitle: string
  readonly metrics:
    readonly [CategoryCauseCardMetric, CategoryCauseCardMetric, CategoryCauseCardMetric, CategoryCauseCardMetric] | null
  readonly principles: readonly CategoryCauseCardPrinciple[] | null
  readonly caveatLines: readonly string[]
  readonly disclaimer: string
  readonly footerLine: string
  readonly footerSubline: string
}

const CHARTER_PRINCIPLES: readonly CategoryCauseCardPrinciple[] = [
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

function isSafeCategoryCardText(text: string, options?: { allowComputedPercent?: boolean }): boolean {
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

function parseNonNegativeIntOrNull(value: number | null | undefined): number | null {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) return null
  return Math.min(MAX_SAFE_COUNT, Math.trunc(value))
}

function parsePositiveCeilCount(value: number | null | undefined): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) return 0
  return Math.min(MAX_SAFE_COUNT, Math.ceil(value))
}

function parsePositiveLimitOrDefault(value: number | null | undefined): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) {
    return CATEGORY_CAUSE_CARD_DEFAULT_LIMIT
  }
  return Math.min(MAX_SAFE_COUNT, Math.trunc(value))
}

function isMalformedNonNullishNumber(value: number | null | undefined): boolean {
  if (value === null || value === undefined) return false
  return typeof value !== "number" || !Number.isFinite(value) || value < 0
}

function formatGroupedInt(value: number): string {
  return Math.trunc(value)
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, ".")
}

function formatCleanVnd(amount: number): string {
  return `${formatGroupedInt(amount)} ₫`
}

function displayHostPath(canonicalUrl: string): string {
  try {
    const parsed = new URL(canonicalUrl)
    return `${parsed.host}${parsed.pathname}`
  } catch {
    return canonicalUrl.replace(/^https?:\/\//i, "")
  }
}

/**
 * Formats a verified ISO-8601 timestamp as `DD/MM/YYYY` in Vietnam time (UTC+7).
 * Returns `null` when missing or invalid (never fabricates a date).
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

/**
 * Builds the safe, deterministic `.png` filename for a category hub card.
 * Fails closed to `CATEGORY_CAUSE_CARD_DEFAULT_FILENAME` on invalid or unsafe slugs.
 */
export function buildCategoryCauseCardFilename(slug: string): string {
  if (!isValidCategorySlug(slug)) return CATEGORY_CAUSE_CARD_DEFAULT_FILENAME
  const candidate = `give-danh-muc-${slug}.png`
  return isSafeCategoryCardText(candidate) ? candidate : CATEGORY_CAUSE_CARD_DEFAULT_FILENAME
}

function sanitizeSafeCategoryName(raw: string | null | undefined): { name: string; guarded: boolean } {
  const scrubbed = sanitizeCategoryEmbedTitle(raw, CATEGORY_CAUSE_CARD_DEFAULT_CATEGORY_NAME)
  if (!isSafeCategoryCardText(scrubbed)) {
    return { name: CATEGORY_CAUSE_CARD_DEFAULT_CATEGORY_NAME, guarded: true }
  }
  return { name: scrubbed, guarded: false }
}

function buildCharterModel(
  safeOrigin: string,
  slug: string,
  categoryName: string,
  reason: CategoryCauseCardFallbackReason
): CategoryCauseCardModel {
  const canonicalUrl = `${safeOrigin}/danh-muc/${encodeURIComponent(slug)}`
  const subtitle =
    reason === "unavailable"
      ? "Số liệu trực tiếp tạm chưa tải được. Nguyên tắc minh bạch không giữ tiền luôn áp dụng cho mọi chiến dịch."
      : reason === "empty"
        ? "Chưa có chiến dịch công khai nào trong danh mục này. Nguyên tắc minh bạch luôn áp dụng từ chiến dịch đầu tiên."
        : "Mọi chiến dịch công khai trên Give.vn đều tuân thủ nguyên tắc tách bạch tài khoản và công khai sao kê."

  return {
    width: CATEGORY_CAUSE_CARD_SIZE,
    height: CATEGORY_CAUSE_CARD_SIZE,
    mode: "charter",
    fallbackReason: reason,
    slug,
    categoryName,
    filename: buildCategoryCauseCardFilename(slug),
    canonicalUrl,
    eyebrow: CATEGORY_CAUSE_CARD_EYEBROW,
    statusBadgeText: "Không giữ tiền hộ",
    statusBadgeTone: "brand",
    title: categoryName,
    subtitle,
    metrics: null,
    principles: CHARTER_PRINCIPLES,
    caveatLines: [],
    disclaimer: CATEGORY_CAUSE_CARD_DISCLAIMER,
    footerLine: CATEGORY_CAUSE_CARD_FOOTER_LINE,
    footerSubline: `${displayHostPath(canonicalUrl)} · Sổ cái mở give.vn/minh-bach`,
  }
}

function collectModelStringsWithMeta(
  model: CategoryCauseCardModel
): { text: string; allowComputedPercent?: boolean }[] {
  return [
    { text: model.filename },
    { text: model.canonicalUrl },
    { text: model.categoryName },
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

function isModelSafe(model: CategoryCauseCardModel): boolean {
  return collectModelStringsWithMeta(model).every((entry) =>
    isSafeCategoryCardText(entry.text, { allowComputedPercent: entry.allowComputedPercent })
  )
}

/**
 * Builds the pure, deterministic, Decree-13-safe view model for the 1080x1080
 * Category Transparency Benchmark Card PNG on `/danh-muc/[slug]`.
 *
 * Returns `null` when `slug` is invalid (fail closed).
 */
export function buildCategoryCauseCardModel(input: CategoryCauseCardInput): CategoryCauseCardModel | null {
  if (!isValidCategorySlug(input.slug)) return null

  const safeOrigin = sanitizeGiveShareOrigin(input.origin)
  const { name: categoryName, guarded: categoryNameGuarded } = sanitizeSafeCategoryName(input.categoryName)
  if (categoryNameGuarded) {
    const safeGuard = buildCharterModel(
      CANONICAL_GIVE_SHARE_ORIGIN,
      input.slug,
      CATEGORY_CAUSE_CARD_DEFAULT_CATEGORY_NAME,
      "guard"
    )
    return isModelSafe(safeGuard) ? safeGuard : null
  }
  const benchmark = input.benchmark ?? null

  const campaignCount = parseNonNegativeIntOrNull(benchmark?.campaignCount)
  if (!benchmark || campaignCount === null || campaignCount === 0) {
    const reason: CategoryCauseCardFallbackReason = benchmark && campaignCount === 0 ? "empty" : "unavailable"
    const charterCandidate = buildCharterModel(safeOrigin, input.slug, categoryName, reason)
    if (isModelSafe(charterCandidate)) return charterCandidate
    const safeGuard = buildCharterModel(
      CANONICAL_GIVE_SHARE_ORIGIN,
      input.slug,
      CATEGORY_CAUSE_CARD_DEFAULT_CATEGORY_NAME,
      "guard"
    )
    return isModelSafe(safeGuard) ? safeGuard : null
  }

  const liveCampaignCountRaw = parseNonNegativeIntOrNull(benchmark.liveCampaignCount)
  const liveCampaignCount = liveCampaignCountRaw !== null ? Math.min(campaignCount, liveCampaignCountRaw) : null
  const contributorsCount = parseNonNegativeIntOrNull(benchmark.contributorsCount)
  const publishedImpactReportCount = parseNonNegativeIntOrNull(benchmark.publishedImpactReportCount)

  const verifiedInflowVnd = parseNonNegativeIntOrNull(benchmark.verifiedInflowVnd)
  const disbursedVnd = parseNonNegativeIntOrNull(benchmark.disbursedVnd)
  const explainedOutVnd = parseNonNegativeIntOrNull(benchmark.explainedOutVnd)
  const hasMalformedDisbursed = isMalformedNonNullishNumber(benchmark.disbursedVnd)
  const hasMalformedExplainedOut = isMalformedNonNullishNumber(benchmark.explainedOutVnd)

  const unexplainedOutCount = parsePositiveCeilCount(benchmark.unexplainedOutCount)
  const isUnexplainedMissing = benchmark.unexplainedOutCount === null || benchmark.unexplainedOutCount === undefined
  const hasUncertainUnexplained =
    isMalformedNonNullishNumber(benchmark.unexplainedOutCount) || (isUnexplainedMissing && disbursedVnd !== 0)
  const hasLedgerUnexplainedDelta =
    disbursedVnd !== null && explainedOutVnd !== null && disbursedVnd > 0 && explainedOutVnd < disbursedVnd
  const hasUnexplained = unexplainedOutCount > 0 || hasUncertainUnexplained || hasLedgerUnexplainedDelta

  const explainedPercent =
    disbursedVnd !== null &&
    explainedOutVnd !== null &&
    !hasMalformedDisbursed &&
    !hasMalformedExplainedOut &&
    !isUnexplainedMissing &&
    !isMalformedNonNullishNumber(benchmark.unexplainedOutCount)
      ? resolveCategoryEmbedExplainedPercent({
          disbursementsExplainedPercent: benchmark.disbursementsExplainedPercent,
          totalDisbursedVnd: disbursedVnd,
          totalExplainedOutVnd: explainedOutVnd,
          totalUnexplainedOutCount: unexplainedOutCount,
        })
      : null

  const excludedNonVndCampaignCount = parsePositiveCeilCount(benchmark.excludedNonVndCampaignCount)
  const hasUncertainExcludedNonVnd = isMalformedNonNullishNumber(benchmark.excludedNonVndCampaignCount)
  const allCampaignsNonVnd =
    excludedNonVndCampaignCount >= campaignCount && (verifiedInflowVnd ?? 0) === 0 && (disbursedVnd ?? 0) === 0

  const isTruncated = input.isTruncated === true
  const limit = parsePositiveLimitOrDefault(input.ledgerLimit)
  const verifiedDate = formatVerifiedVietnamDate(input.generatedAt)
  const canonicalUrl = `${safeOrigin}/danh-muc/${encodeURIComponent(input.slug)}`

  const campaignsSubText =
    liveCampaignCount !== null && liveCampaignCount > 0
      ? `${formatGroupedInt(liveCampaignCount)} đang gây quỹ`
      : "Đã ghi nhận trên sao kê"

  const inflowMetric: CategoryCauseCardMetric = allCampaignsNonVnd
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
          valueText: formatCleanVnd(verifiedInflowVnd),
          subText:
            disbursedVnd !== null && disbursedVnd > 0
              ? `Đã chi ${formatCleanVnd(disbursedVnd)}`
              : verifiedInflowVnd === 0
                ? "Chưa phát sinh giao dịch"
                : "Đã trừ khoản tự nạp và cam kết",
          tone: "brand",
        }

  let explainedMetric: CategoryCauseCardMetric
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
        unexplainedOutCount > 0
          ? `Còn ${formatGroupedInt(unexplainedOutCount)} khoản chưa giải trình`
          : hasUncertainUnexplained || hasLedgerUnexplainedDelta
            ? "Có khoản chi cần đối chiếu thêm"
            : explainedOutVnd !== null
              ? `Đã giải trình ${formatCleanVnd(explainedOutVnd)}`
              : "Theo sao kê đã giải trình công khai",
      tone: isFull ? "brand" : "warning",
    }
  } else if (disbursedVnd === 0 && !hasMalformedDisbursed && !hasMalformedExplainedOut && !hasUnexplained) {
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
        unexplainedOutCount > 0
          ? `Còn ${formatGroupedInt(unexplainedOutCount)} khoản chưa giải trình`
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

  const contributorsMetric: CategoryCauseCardMetric =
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
  if (unexplainedOutCount > 0) {
    caveatLines.push(`Lưu ý: còn ${formatGroupedInt(unexplainedOutCount)} khoản chi chưa giải trình công khai.`)
  } else if (hasUncertainUnexplained || hasLedgerUnexplainedDelta) {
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

  if (isTruncated) {
    caveatLines.push(
      `Phạm vi tổng hợp: mới tính ${formatGroupedInt(limit)} chiến dịch công khai đầu tiên trên hệ thống.`
    )
  }

  const subtitle = verifiedDate
    ? `Minh bạch danh mục từ sao kê công khai · Cập nhật ${verifiedDate} (giờ VN)`
    : "Minh bạch danh mục từ sao kê ngân hàng công khai trên Give.vn"

  const liveModel: CategoryCauseCardModel = {
    width: CATEGORY_CAUSE_CARD_SIZE,
    height: CATEGORY_CAUSE_CARD_SIZE,
    mode: "live",
    fallbackReason: null,
    slug: input.slug,
    categoryName,
    filename: buildCategoryCauseCardFilename(input.slug),
    canonicalUrl,
    eyebrow: CATEGORY_CAUSE_CARD_EYEBROW,
    statusBadgeText: hasUnexplained ? "Cần đối chiếu khoản chi" : "Dữ liệu sao kê công khai",
    statusBadgeTone: hasUnexplained ? "warning" : "brand",
    title: `Minh bạch danh mục · ${categoryName}`,
    subtitle,
    metrics: [
      {
        label: "CHIẾN DỊCH CÔNG KHAI",
        valueText: formatGroupedInt(campaignCount),
        subText: campaignsSubText,
        tone: "neutral",
      },
      inflowMetric,
      explainedMetric,
      contributorsMetric,
    ],
    principles: null,
    caveatLines,
    disclaimer: CATEGORY_CAUSE_CARD_DISCLAIMER,
    footerLine: CATEGORY_CAUSE_CARD_FOOTER_LINE,
    footerSubline: `${displayHostPath(canonicalUrl)} · Sổ cái mở give.vn/minh-bach`,
  }

  if (isModelSafe(liveModel)) {
    return liveModel
  }

  const fallback = buildCharterModel(safeOrigin, input.slug, categoryName, "guard")
  if (isModelSafe(fallback)) return fallback
  const canonicalFallback = buildCharterModel(
    CANONICAL_GIVE_SHARE_ORIGIN,
    input.slug,
    CATEGORY_CAUSE_CARD_DEFAULT_CATEGORY_NAME,
    "guard"
  )
  return isModelSafe(canonicalFallback) ? canonicalFallback : null
}

/**
 * Builds the 1-click Zalo / Facebook share caption directly from a validated
 * `CategoryCauseCardModel`. Never fabricates `0 ₫` or `0%`, preserves scope
 * caveats, and fails closed to a minimal canonical link caption on guard failure.
 */
export function buildCategoryCauseShareCaption(model: CategoryCauseCardModel): string {
  const safeCanonicalUrl = model.canonicalUrl
  const safeName = model.categoryName

  if (model.mode === "charter" || !model.metrics) {
    const intro =
      model.fallbackReason === "empty"
        ? `Danh mục ${safeName} trên Give.vn hiện chưa có chiến dịch công khai nào đang mở gây quỹ.`
        : `Theo dõi danh mục ${safeName} trên Give.vn: tiền ủng hộ đi thẳng vào tài khoản riêng của từng chiến dịch, 0% phí nền tảng, Give không giữ tiền.`
    const lines = [
      `${CATEGORY_CAUSE_CARD_EYEBROW} · ${safeName}`,
      intro,
      `Xem danh mục và sao kê công khai: ${safeCanonicalUrl}`,
    ]
    const safeLines = lines.filter((line) => isSafeCategoryCardText(line))
    return safeLines.join("\n")
  }

  const [campaigns, inflow, explained, contributors] = model.metrics
  const lines: string[] = [
    `Minh bạch danh mục ${safeName} trên Give.vn`,
    `- Chiến dịch công khai: ${campaigns.valueText} (${campaigns.subText})`,
  ]

  if (inflow.valueText !== "Chưa có") {
    lines.push(`- Tiền đã nhận qua sao kê: ${inflow.valueText}`)
  }

  const explainedValueIsPercent = COMPUTED_PERCENT_VALUE_RE.test(explained.valueText)
  if (explained.valueText !== "Chưa có") {
    lines.push(`- Chi tiêu đã giải trình: ${explained.valueText} (${explained.subText})`)
  } else if (explained.subText) {
    lines.push(`- Chi tiêu đã giải trình: ${explained.subText}`)
  }

  if (contributors.valueText !== "Chưa có") {
    lines.push(`- Lượt ủng hộ & đồng hành: ${contributors.valueText}`)
  }

  for (const caveat of model.caveatLines) {
    lines.push(caveat)
  }

  lines.push("0% phí nền tảng · Give không giữ tiền · Sao kê đối chiếu công khai.")
  lines.push(`Xem chi tiết: ${safeCanonicalUrl}`)

  const isAllSafe = lines.every((line) => {
    if (explainedValueIsPercent && line.startsWith("- Chi tiêu đã giải trình: ")) {
      const withoutPct = line.replace(explained.valueText, "[PCT]")
      return isSafeCategoryCardText(withoutPct)
    }
    return isSafeCategoryCardText(line)
  })

  if (isAllSafe) return lines.join("\n")
  return `${CATEGORY_CAUSE_CARD_DEFAULT_CATEGORY_NAME} trên Give.vn\nXem chi tiết: ${CANONICAL_GIVE_SHARE_ORIGIN}/danh-muc/${encodeURIComponent(model.slug)}`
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

function resolveToneColors(tone: CategoryCauseCardTone): { bg: string; fg: string } {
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
 * Renders the crisp 1080x1080 Category Transparency Benchmark Card PNG onto
 * `canvas` using `DESIGN.md` semantic light colors, Be Vietnam Pro typography
 * via `resolveCanvasSansFont()`, and zero external network requests.
 *
 * Returns `false` if a 2D canvas context is unavailable.
 */
export function renderCategoryCauseCardCanvas(canvas: HTMLCanvasElement, model: CategoryCauseCardModel): boolean {
  if (!canvas || typeof canvas.getContext !== "function") return false
  const size = CATEGORY_CAUSE_CARD_SIZE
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

  // 2. Header row: Give wordmark (drawn first for collision bound) + eyebrow + status badge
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
