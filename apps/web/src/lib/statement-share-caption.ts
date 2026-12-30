import { formatVndBigInt } from "./budget-planner"
import { sanitizeCampaignShareSlug, scrubCampaignShareTitle } from "./campaign-share-caption"
import { CANONICAL_GIVE_SHARE_ORIGIN, containsGvCode, sanitizeGiveShareOrigin } from "./give-share-origin"
import { detectTextPiiKinds } from "./pii-guard"

/**
 * Pure, client-safe builder for 1-click Zalo / Facebook public transparency
 * summary captions on `/chien-dich/[slug]/sao-ke` and `/chien-dich/[slug]/bao-cao`
 * (Give v110B, DOS/Give#1492).
 *
 * Security, Decree 13/2023 zero-PII, honesty & zero-spend invariants:
 * - 100% browser-local & SSR-safe: zero server-only, Node, Supabase, or AI SDK
 *   imports; zero network calls; $0 Vercel AI Gateway spend.
 * - Strict public-aggregate type boundary: accepts ONLY public campaign title,
 *   slug, variant (`"statement" | "dossier"`), asset, aggregate VND totals,
 *   unexplained outflow count/amount, explained percentage, interim/reconciled
 *   flags, and origin. Donor names, bank account numbers, transfer memos,
 *   organizer contact info, and `GV…` codes are excluded at the type level.
 * - Fail-closed zero-PII & zero-`GV…` gate: validates `slug` via
 *   `sanitizeCampaignShareSlug`, sanitizes `origin` via
 *   `sanitizeGiveShareOrigin`, scrubs `title` via `scrubCampaignShareTitle`,
 *   and returns `null` whenever `detectTextPiiKinds(caption).length > 0` or
 *   `containsGvCode(caption)` is true.
 * - Strict honesty invariants:
 *   - Never claims 100% explained when `unexplainedOutCount > 0 || unexplainedOutVnd > 0n`
 *     (caps explained percentage at `<= 99%` and appends a neutral caveat).
 *   - Never fabricates VND totals when `asset !== "VND"` (states asset
 *     explicitly and links to the live statement ledger).
 *   - Distinguishes `"Hồ sơ minh bạch (đang cập nhật)"` (`isInterim`) vs
 *     `"Hồ sơ quyết toán"` on `/bao-cao` and appends a reconciliation caveat
 *     when `isReconciled === false`.
 * - Plain Vietnamese, zero internal/vendor jargon, zero tax-deduction claims.
 */

export type StatementShareCaptionVariant = "statement" | "dossier"
export type StatementShareAmountLike = bigint | number | string

export const STATEMENT_SHARE_CAPTION_CANONICAL_ORIGIN = CANONICAL_GIVE_SHARE_ORIGIN
export const STATEMENT_SHARE_CAPTION_VERIFY_LINE = "Kiểm tra độ tin cậy tại give.vn/kiem-tra"
export const STATEMENT_SHARE_CAPTION_COPY_LABEL = "Chép tóm tắt sao kê Zalo / FB"
export const STATEMENT_SHARE_CAPTION_TOAST_LABEL = "tóm tắt sao kê gửi Zalo / Facebook"
export const DOSSIER_SHARE_CAPTION_COPY_LABEL = "Chép tóm tắt hồ sơ NĐ 93"
export const DOSSIER_SHARE_CAPTION_TOAST_LABEL = "tóm tắt hồ sơ NĐ 93 gửi Zalo / Facebook"

const DECIMAL_UINT_RE = /^\d{1,19}$/
const MAX_VND_BIGINT = 1_000_000_000_000_000_000n
const SAFE_ASSET_CODE_RE = /^[A-Z][A-Z0-9]{1,9}$/
const EMBEDDED_GV_ASSET_RE = /GV(?:[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{6,}|-?DEMO)/i
const BANNED_ASSET_CODE_RE =
  /(?:NAPAS|DOSAFE|TINGEE|DOSCLAW|GEMINI|PAYOS|VERCEL|SUPABASE|PRISMA|GRAPHQL)|^(?:BIN|AER)$/i
const MAX_SAFE_COUNT = Number.MAX_SAFE_INTEGER

/**
 * Strictly public-aggregate input accepted by `buildStatementShareCaption`.
 * Donor PII, bank account numbers, transfer memos, and `GV…` codes are omitted
 * at the type level so they can never be passed into share captions.
 */
export interface StatementShareCaptionInput {
  readonly title: string
  readonly slug: string
  readonly variant: StatementShareCaptionVariant
  readonly asset?: string | null
  readonly paidVnd?: StatementShareAmountLike | null
  readonly disbursedVnd?: StatementShareAmountLike | null
  readonly refundedVnd?: StatementShareAmountLike | null
  readonly remainingVnd?: StatementShareAmountLike | null
  readonly unexplainedOutCount?: number | null
  readonly unexplainedOutVnd?: StatementShareAmountLike | null
  readonly explainedPercent?: number | null
  readonly isInterim?: boolean
  readonly isReconciled?: boolean
  readonly origin?: string | null
}

function parseNonNegativeBigIntOrNull(value: StatementShareAmountLike | null | undefined): bigint | null {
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

function parseNonNegativeCount(value: number | null | undefined): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) return 0
  return Math.min(MAX_SAFE_COUNT, Math.ceil(value))
}

function isMalformedNonNullishCount(value: number | null | undefined): boolean {
  if (value === null || value === undefined) return false
  return typeof value !== "number" || !Number.isFinite(value) || value < 0
}

function isMalformedNonNullishAmount(value: StatementShareAmountLike | null | undefined): boolean {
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

interface NormalizedAsset {
  readonly isVnd: boolean
  /** Clean short asset code (e.g. `"USD"`, `"USDC"`), or `null` when raw non-VND input was unsafe. */
  readonly safeDisplayCode: string | null
}

function normalizeAsset(raw: string | null | undefined): NormalizedAsset {
  if (typeof raw !== "string") return { isVnd: true, safeDisplayCode: "VND" }
  const trimmed = raw.trim().toUpperCase()
  if (trimmed === "" || trimmed === "VND") return { isVnd: true, safeDisplayCode: "VND" }
  const digitCount = trimmed.replace(/\D/g, "").length
  const isSafe =
    SAFE_ASSET_CODE_RE.test(trimmed) &&
    digitCount <= 2 &&
    !EMBEDDED_GV_ASSET_RE.test(trimmed) &&
    !BANNED_ASSET_CODE_RE.test(trimmed) &&
    !containsGvCode(trimmed) &&
    detectTextPiiKinds(trimmed).length === 0
  return { isVnd: false, safeDisplayCode: isSafe ? trimmed : null }
}

function resolveExplainedPercent({
  explainedPercent,
  disbursedVnd,
  hasMalformedDisbursed,
  unexplainedOutVnd,
  hasUnexplained,
  canFallbackToLedger,
}: {
  explainedPercent: number | null | undefined
  disbursedVnd: bigint | null
  hasMalformedDisbursed: boolean
  unexplainedOutVnd: bigint
  hasUnexplained: boolean
  canFallbackToLedger: boolean
}): number | null {
  if (explainedPercent === null || disbursedVnd === 0n || hasMalformedDisbursed) return null

  const computedFromLedger =
    disbursedVnd !== null && disbursedVnd > 0n
      ? Number(
          ((disbursedVnd - (unexplainedOutVnd > disbursedVnd ? disbursedVnd : unexplainedOutVnd)) * 100n) / disbursedVnd
        )
      : null

  let rawPercent: number | null = null
  if (typeof explainedPercent === "number" && Number.isFinite(explainedPercent)) {
    const callerPercent = Math.max(0, Math.min(100, Math.floor(explainedPercent)))
    rawPercent = computedFromLedger !== null ? Math.min(callerPercent, computedFromLedger) : callerPercent
  } else if (explainedPercent === undefined && canFallbackToLedger && computedFromLedger !== null) {
    rawPercent = computedFromLedger
  }

  if (rawPercent === null) return null
  return hasUnexplained ? Math.min(99, rawPercent) : Math.min(100, rawPercent)
}

function buildUnexplainedCaveat({
  isVnd,
  unexplainedOutCount,
  unexplainedOutVnd,
  hasUncertainUnexplained,
}: {
  isVnd: boolean
  unexplainedOutCount: number
  unexplainedOutVnd: bigint
  hasUncertainUnexplained: boolean
}): string | null {
  const hasCount = unexplainedOutCount > 0
  const hasVnd = isVnd && unexplainedOutVnd > 0n
  if (!hasCount && !hasVnd && !hasUncertainUnexplained) return null

  if (hasCount && hasVnd) {
    return `Lưu ý: còn ${formatGroupedInt(unexplainedOutCount)} khoản chi chưa giải trình (${formatCleanVndBigInt(unexplainedOutVnd)}).`
  }
  if (hasCount) {
    return `Lưu ý: còn ${formatGroupedInt(unexplainedOutCount)} khoản chi chưa giải trình công khai.`
  }
  if (hasVnd) {
    return `Lưu ý: còn ${formatCleanVndBigInt(unexplainedOutVnd)} tiền chi chưa giải trình công khai.`
  }
  return "Lưu ý: có khoản chi chưa giải trình cần đối chiếu trực tiếp trên sao kê công khai."
}

function assembleStatementCaption({
  cleanTitle,
  variant,
  safeOrigin,
  safeSlug,
  assetInfo,
  paidVnd,
  disbursedVnd,
  refundedVnd,
  remainingVnd,
  unexplainedOutCount,
  unexplainedOutVnd,
  hasUncertainUnexplained,
  explainedPercent,
  isInterim,
  isReconciled,
}: {
  cleanTitle: string
  variant: StatementShareCaptionVariant
  safeOrigin: string
  safeSlug: string
  assetInfo: NormalizedAsset
  paidVnd: bigint | null
  disbursedVnd: bigint | null
  refundedVnd: bigint | null
  remainingVnd: bigint | null
  unexplainedOutCount: number
  unexplainedOutVnd: bigint
  hasUncertainUnexplained: boolean
  explainedPercent: number | null
  isInterim: boolean
  isReconciled: boolean
}): string {
  const statementUrl = `${safeOrigin}/chien-dich/${safeSlug}/sao-ke`
  const dossierUrl = `${safeOrigin}/chien-dich/${safeSlug}/bao-cao`

  const headline =
    variant === "dossier"
      ? (() => {
          const dossierHeading = isInterim ? "Hồ sơ minh bạch (đang cập nhật)" : "Hồ sơ quyết toán"
          return cleanTitle
            ? `${dossierHeading} (NĐ 93): "${cleanTitle}" trên Give`
            : `${dossierHeading} (NĐ 93) chiến dịch trên Give`
        })()
      : cleanTitle
        ? `Sao kê công khai: "${cleanTitle}" trên Give`
        : "Sao kê công khai chiến dịch trên Give"

  const lines: string[] = [headline]

  if (!assetInfo.isVnd) {
    const assetPhrase = assetInfo.safeDisplayCode
      ? `đơn vị ${assetInfo.safeDisplayCode} (ngoài VND)`
      : "đơn vị ngoài VND"
    lines.push(
      `Chiến dịch sử dụng ${assetPhrase}, không cộng gộp hay quy đổi sang VND · Xem chi tiết trực tiếp trên sao kê công khai.`
    )
  } else {
    const metricParts: string[] = []
    if (paidVnd !== null) metricParts.push(`Đã nhận: ${formatCleanVndBigInt(paidVnd)}`)
    if (disbursedVnd !== null) metricParts.push(`Đã chi: ${formatCleanVndBigInt(disbursedVnd)}`)
    if (refundedVnd !== null && refundedVnd > 0n) metricParts.push(`Đã hoàn: ${formatCleanVndBigInt(refundedVnd)}`)
    if (remainingVnd !== null) metricParts.push(`Còn lại: ${formatCleanVndBigInt(remainingVnd)}`)
    if (explainedPercent !== null) metricParts.push(`Giải trình chi: ${explainedPercent}%`)

    if (metricParts.length > 0) {
      lines.push(metricParts.join(" · "))
    } else {
      lines.push("Sao kê thu chi công khai từ tài khoản nhận, ẩn thông tin cá nhân theo NĐ 13.")
    }
  }

  const unexplainedCaveat = buildUnexplainedCaveat({
    isVnd: assetInfo.isVnd,
    unexplainedOutCount,
    unexplainedOutVnd,
    hasUncertainUnexplained,
  })
  if (unexplainedCaveat) {
    lines.push(unexplainedCaveat)
  }

  if (!isReconciled) {
    lines.push("Lưu ý đối chiếu: số liệu tổng hợp thu chi hiện cần đối chiếu bổ sung trên sao kê gốc.")
  }

  if (variant === "dossier") {
    if (!assetInfo.isVnd) {
      lines.push(`Xem hồ sơ NĐ 93: ${dossierUrl} · Sao kê trực tiếp: ${statementUrl}`)
    } else {
      lines.push(`Xem hồ sơ NĐ 93 công khai (0% phí nền tảng · Give không giữ tiền): ${dossierUrl}`)
    }
  } else {
    lines.push(`Xem sao kê & chứng từ công khai (0% phí nền tảng · Give không giữ tiền): ${statementUrl}`)
  }

  lines.push(STATEMENT_SHARE_CAPTION_VERIFY_LINE)
  return lines.join("\n")
}

/**
 * Builds a concise, verified, Decree-13 zero-PII plain-Vietnamese summary
 * caption for pasting into Zalo or Facebook groups from `/sao-ke` or `/bao-cao`.
 *
 * Returns `null` (fail-closed) when `title` is blank, `variant` is invalid,
 * `slug` is malformed or embeds PII digits / `GV…` codes, or the assembled
 * caption fails `detectTextPiiKinds(caption).length === 0 && !containsGvCode(caption)`.
 */
export function buildStatementShareCaption(input: StatementShareCaptionInput): string | null {
  if (!input || (input.variant !== "statement" && input.variant !== "dossier")) {
    return null
  }

  const rawTitle = typeof input.title === "string" ? input.title.trim() : ""
  if (!rawTitle) return null

  const safeSlug = sanitizeCampaignShareSlug(input.slug)
  if (!safeSlug) return null

  const safeOrigin = sanitizeGiveShareOrigin(input.origin)
  const assetInfo = normalizeAsset(input.asset)
  const paidVnd = parseNonNegativeBigIntOrNull(input.paidVnd)
  const disbursedVnd = parseNonNegativeBigIntOrNull(input.disbursedVnd)
  const refundedVnd = parseNonNegativeBigIntOrNull(input.refundedVnd)
  const remainingVnd = parseNonNegativeBigIntOrNull(input.remainingVnd)
  const hasMalformedDisbursed = isMalformedNonNullishAmount(input.disbursedVnd)
  const hasMalformedVndTotal =
    assetInfo.isVnd &&
    (isMalformedNonNullishAmount(input.paidVnd) ||
      hasMalformedDisbursed ||
      isMalformedNonNullishAmount(input.refundedVnd) ||
      isMalformedNonNullishAmount(input.remainingVnd))
  const unexplainedOutCount = parseNonNegativeCount(input.unexplainedOutCount)
  const unexplainedOutVnd = parseNonNegativeBigIntOrNull(input.unexplainedOutVnd) ?? 0n
  const hasUncertainUnexplained =
    isMalformedNonNullishCount(input.unexplainedOutCount) ||
    (assetInfo.isVnd && isMalformedNonNullishAmount(input.unexplainedOutVnd))
  const hasUnexplained =
    unexplainedOutCount > 0 || (assetInfo.isVnd && unexplainedOutVnd > 0n) || hasUncertainUnexplained
  const canFallbackToLedger =
    input.unexplainedOutVnd !== undefined &&
    input.unexplainedOutVnd !== null &&
    input.unexplainedOutCount !== undefined &&
    input.unexplainedOutCount !== null &&
    !hasUncertainUnexplained
  const explainedPercent = assetInfo.isVnd
    ? resolveExplainedPercent({
        explainedPercent: input.explainedPercent,
        disbursedVnd,
        hasMalformedDisbursed,
        unexplainedOutVnd,
        hasUnexplained,
        canFallbackToLedger,
      })
    : null
  const isInterim = Boolean(input.isInterim)
  const isReconciled = input.isReconciled !== false && !hasUncertainUnexplained && !hasMalformedVndTotal

  const cleanTitle = scrubCampaignShareTitle(rawTitle)

  const sharedParams = {
    variant: input.variant,
    safeOrigin,
    safeSlug,
    assetInfo,
    paidVnd,
    disbursedVnd,
    refundedVnd,
    remainingVnd,
    unexplainedOutCount,
    unexplainedOutVnd,
    hasUncertainUnexplained,
    explainedPercent,
    isInterim,
    isReconciled,
  }

  const statementUrl = `${safeOrigin}/chien-dich/${safeSlug}/sao-ke`
  const dossierUrl = `${safeOrigin}/chien-dich/${safeSlug}/bao-cao`

  // Neutralize the already-validated canonical URLs before running
  // `detectTextPiiKinds` (matching `checkReplyPii` in `organizer-faq-replies.ts`)
  // so benign dated slugs like `quyen-gop-05-09-2026-30-09-2026-ab1cd` are not
  // misclassified as hyphenated phones inside the URL.
  const isCaptionClean = (caption: string): boolean => {
    const withoutValidatedUrls = caption
      .replaceAll(statementUrl, STATEMENT_SHARE_CAPTION_CANONICAL_ORIGIN)
      .replaceAll(dossierUrl, STATEMENT_SHARE_CAPTION_CANONICAL_ORIGIN)
    return detectTextPiiKinds(withoutValidatedUrls).length === 0 && !containsGvCode(withoutValidatedUrls)
  }

  const candidate = assembleStatementCaption({ ...sharedParams, cleanTitle })
  if (isCaptionClean(candidate)) {
    return candidate
  }

  if (cleanTitle) {
    const fallback = assembleStatementCaption({ ...sharedParams, cleanTitle: "" })
    if (isCaptionClean(fallback)) {
      return fallback
    }
  }

  return null
}
