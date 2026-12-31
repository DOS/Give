import { formatVndBigInt } from "./budget-planner"
import { scrubCampaignShareTitle } from "./campaign-share-caption"
import { CANONICAL_GIVE_SHARE_ORIGIN, containsGvCode, sanitizeGiveShareOrigin } from "./give-share-origin"
import { isNavigableOrganizerHandle, normalizeOrganizerHandle, organizerProfileHref } from "./organizer-handle"
import { detectTextPiiKinds } from "./pii-guard"
import { truncateCodePoints } from "./viral-sharing"

/**
 * Pure, client-safe & SSR-safe builder for 1-click Zalo / Facebook Organizer
 * Transparency Portfolio Summary captions on `/u/[handle]` and
 * `/u/[handle]/report` (Give v111B, DOS/Give#1503).
 *
 * Security, Decree 13/2023 zero-PII, honesty & zero-spend invariants:
 * - 100% browser-local & SSR-safe: zero server-only, Node, Supabase, or AI SDK
 *   imports; zero network calls; $0 Vercel AI Gateway spend.
 * - Strict public-aggregate input boundary: accepts ONLY public organizer
 *   displayName, handle, verification flag, aggregate portfolio campaign/report
 *   counts, aggregate VND raised/disbursed/unexplained totals, explained
 *   percentage, non-VND exclusion count, truncation disclosure, variant
 *   (`"profile" | "report"`), and origin. Legal name, phone, email, bank
 *   account numbers, and `GV…` receipt codes are excluded at the type level.
 * - Fail-closed zero-PII & zero-`GV…` gate: validates `handle` strictly
 *   (no whitespace, canonical format, non-reserved, zero PII digits or `GV…`
 *   codes), normalizes `origin` via `sanitizeGiveShareOrigin`, scrubs
 *   `displayName` (including stripping spoofed verification claims), and
 *   returns `null` whenever `detectTextPiiKinds(caption).length > 0` or
 *   `containsGvCode(caption)` is true.
 * - Strict honesty invariants matching `computeOrganizerScorecard` &
 *   `buildStatementShareCaption`:
 *   - Never claims `100%` explained when `totalUnexplainedOutCount > 0` or
 *     `totalUnexplainedOutVnd > 0n` (caps explained `%` at `<= 99%` and appends
 *     a neutral caveat).
 *   - Omits explained `%` when `totalDisbursedVnd === 0n` or malformed.
 *   - Appends a truncation caveat when `isTruncated === true` (distinguishing
 *     the profile scan cap vs the dossier's exact lookahead truncation).
 *   - Appends a non-VND exclusion note when `excludedNonVndCampaignCount > 0`
 *     or malformed (and avoids fabricating misleading `0 ₫` sums when all
 *     public campaigns are non-VND).
 * - Plain Vietnamese, zero vendor/internal jargon, zero tax-deduction claims.
 */

export type OrganizerShareCaptionVariant = "profile" | "report"
export type OrganizerShareAmountLike = bigint | number | string

export const ORGANIZER_SHARE_CAPTION_CANONICAL_ORIGIN = CANONICAL_GIVE_SHARE_ORIGIN
export const ORGANIZER_SHARE_CAPTION_VERIFY_LINE = "Kiểm tra độ tin cậy tại give.vn/kiem-tra"
export const ORGANIZER_SHARE_CAPTION_DISPLAY_NAME_MAX = 80

export const ORGANIZER_PROFILE_SHARE_CAPTION_COPY_LABEL = "Chép tóm tắt hồ sơ Zalo / FB"
export const ORGANIZER_PROFILE_SHARE_CAPTION_TOAST_LABEL = "tóm tắt hồ sơ gửi Zalo / Facebook"
export const ORGANIZER_REPORT_SHARE_CAPTION_COPY_LABEL = "Chép tóm tắt hồ sơ minh bạch A4"
export const ORGANIZER_REPORT_SHARE_CAPTION_TOAST_LABEL = "tóm tắt hồ sơ minh bạch A4 gửi Zalo / Facebook"

const DECIMAL_UINT_RE = /^\d{1,19}$/
const MAX_VND_BIGINT = 1_000_000_000_000_000_000n
const MAX_SAFE_COUNT = Number.MAX_SAFE_INTEGER

const HANDLE_8_PLUS_DIGITS_RE = /\d{8,}/
const HANDLE_GROUPED_DIGITS_RE = /\d+(?:-\d+)+/g
const HANDLE_PII_DISQUALIFYING_PREFIX_RE =
  /(?:(?:^|-)(?:so-tai-khoan|tai-khoan|so-tk|tk|acc|dt|tel|phone|hotline|zalo|lien-he|lh|vcb|vietcombank|tcb|techcombank|bidv|mb-bank|mbbank|mb|acb|vpbank|tpbank|vietinbank|agribank|sacombank)|(?:stk|sotk|sdt|dtdd|cccd|cmnd))-$/
const HANDLE_BENIGN_YEAR_RANGE_RE = /(?<=^|[a-z]-)(?:19|20)\d{2}-(?:19|20)\d{2}(?=$|-[a-z])/g
const HANDLE_BENIGN_DATE_RE =
  /(?<=^|[a-z]-)(?:(?:0?[1-9]|[12]\d|3[01])-(?:0?[1-9]|1[0-2])-(?:19|20)\d{2}|(?:19|20)\d{2}-(?:0?[1-9]|1[0-2])-(?:0?[1-9]|[12]\d|3[01]))(?=$|-[a-z])/g

// Covers Vietnamese Đ/đ, Latin Eth Ð/ð (visually identical homoglyph), vowel
// tone variants, optional "được", both "xác minh" and "xác thực", and
// punctuation/whitespace separators. Paired parentheses are matched separately
// from bare phrases so partial parens like "(Đã xác minh - Give)" stay balanced.
const SPOOFED_VERIFIED_PHRASE_SRC =
  "[đdð][aàáảãạ](?:[\\s.\\-_·/]+[đdð][uùúủũụưừứửữự][oòóỏõọơờớởỡợ]c)?[\\s.\\-_·/]+x[aàáảãạ]c[\\s.\\-_·/]+(?:m[iìíỉĩị]nh|th[uùúủũụưừứửữự]c)"
export const SPOOFED_VERIFIED_CLAIM_RE = new RegExp(
  `\\(\\s*${SPOOFED_VERIFIED_PHRASE_SRC}\\s*\\)|(?<![\\p{L}0-9])${SPOOFED_VERIFIED_PHRASE_SRC}(?![\\p{L}0-9])`,
  "giu"
)
const SPOOFED_VERIFIED_CLAIM_CHECK_RE = new RegExp(SPOOFED_VERIFIED_PHRASE_SRC, "iu")
const EMPTY_BRACKETS_RE = /[([\uFF08]\s*[:.,\-\u2013\u2014·|/]*\s*[)\]\uFF09]/g
const MAX_SPOOF_STRIP_PASSES = 5

/**
 * Strictly public-aggregate input accepted by `buildOrganizerShareCaption`.
 * Legal name, phone, email, bank account numbers, and `GV…` codes are excluded
 * at the type level so private organizer or donor data can never enter captions.
 */
export interface OrganizerShareCaptionInput {
  readonly displayName: string
  readonly handle: string
  readonly isVerified?: boolean
  readonly publicCampaignCount?: number | null
  readonly liveCampaignCount?: number | null
  readonly completedCampaignCount?: number | null
  readonly publishedImpactReportCount?: number | null
  readonly totalVerifiedRaisedVnd?: OrganizerShareAmountLike | null
  readonly totalDisbursedVnd?: OrganizerShareAmountLike | null
  readonly totalUnexplainedOutCount?: number | null
  readonly totalUnexplainedOutVnd?: OrganizerShareAmountLike | null
  readonly disbursementsExplainedPercent?: number | null
  readonly excludedNonVndCampaignCount?: number | null
  readonly isTruncated?: boolean
  readonly limit?: number | null
  readonly variant: OrganizerShareCaptionVariant
  readonly origin?: string | null
}

function replaceUnlessPiiPrefixed(input: string, regex: RegExp): string {
  return input.replace(new RegExp(regex.source, regex.flags), (full, ...args) => {
    const offset = args[args.length - 2] as number
    const prefix = input.slice(Math.max(0, offset - 32), offset)
    if (HANDLE_PII_DISQUALIFYING_PREFIX_RE.test(prefix)) return full
    return "x"
  })
}

function shieldBenignHandleTokens(normalizedHandle: string): string {
  let out = replaceUnlessPiiPrefixed(normalizedHandle, HANDLE_BENIGN_DATE_RE)
  out = replaceUnlessPiiPrefixed(out, HANDLE_BENIGN_YEAR_RANGE_RE)
  return out
}

function hasPiiDigitSequenceInHandle(normalizedHandle: string): boolean {
  if (HANDLE_8_PLUS_DIGITS_RE.test(normalizedHandle)) return true
  const stripped = shieldBenignHandleTokens(normalizedHandle)
  const groupedRe = new RegExp(HANDLE_GROUPED_DIGITS_RE.source, HANDLE_GROUPED_DIGITS_RE.flags)
  for (const match of stripped.matchAll(groupedRe)) {
    const run = match[0]
    if (!run) continue
    if (run.replace(/\D/g, "").length >= 8) return true
  }
  return false
}

/**
 * Validates and canonicalizes an organizer handle for public share captions.
 * Rejects leading/trailing or internal whitespace, invalid format, reserved
 * handles, embedded Decree 13 PII digit sequences, and `GV…` codes, while
 * allowing benign dated/year-range handles (e.g. `quy-hoc-bong-2025-2026`,
 * `su-kien-2026-12-30`).
 */
export function sanitizeOrganizerShareHandle(handle: string | null | undefined): string | null {
  if (typeof handle !== "string") return null
  if (handle !== handle.trim() || /\s/.test(handle)) return null
  const normalized = normalizeOrganizerHandle(handle)
  if (!isNavigableOrganizerHandle(normalized)) return null
  if (hasPiiDigitSequenceInHandle(normalized)) return null
  if (containsGvCode(normalized)) return null

  const rawProfileUrl = `${ORGANIZER_SHARE_CAPTION_CANONICAL_ORIGIN}${organizerProfileHref(normalized)}`
  const rawReportUrl = `${rawProfileUrl}/report`
  const shielded = shieldBenignHandleTokens(normalized)
  const shieldedProfileUrl = `${ORGANIZER_SHARE_CAPTION_CANONICAL_ORIGIN}${organizerProfileHref(shielded)}`
  const shieldedReportUrl = `${shieldedProfileUrl}/report`
  if (
    detectTextPiiKinds(normalized).length > 0 ||
    detectTextPiiKinds(rawProfileUrl).length > 0 ||
    detectTextPiiKinds(rawReportUrl).length > 0 ||
    detectTextPiiKinds(shielded).length > 0 ||
    detectTextPiiKinds(shieldedProfileUrl).length > 0 ||
    detectTextPiiKinds(shieldedReportUrl).length > 0
  ) {
    return null
  }
  return normalized
}

export function cleanDanglingPunctuation(raw: string): string {
  return raw
    .replace(EMPTY_BRACKETS_RE, " ")
    .replace(/\s+([,.;:!?])/g, "$1")
    .replace(/\s{2,}/g, " ")
    .replace(/^[\s\-\u2013\u2014·|,:;]+|[\s\-\u2013\u2014·|,:;]+$/g, "")
    .trim()
}

/**
 * Scrubs Decree 13 PII, `GV…` codes, raw URLs, vendor jargon, and inline
 * verification claims (e.g. `"(Đã xác minh)"`, `"(Ðã xác-minh)"`,
 * `"(Đã được xác thực)"`) from an organizer display name so verification badges
 * come strictly from the trusted `isVerified` boolean without spoofing or
 * duplication. Fails closed to `""` on any residual PII or `GV…` code.
 */
export function scrubOrganizerShareDisplayName(displayName?: string | null): string {
  if (typeof displayName !== "string") return ""
  let cleaned = scrubCampaignShareTitle(displayName, 200)
  if (!cleaned) return ""

  let passes = 0
  let stabilized = false
  while (passes < MAX_SPOOF_STRIP_PASSES) {
    const previous = cleaned
    cleaned = scrubCampaignShareTitle(cleanDanglingPunctuation(cleaned.replace(SPOOFED_VERIFIED_CLAIM_RE, " ")), 200)
    passes += 1
    if (cleaned === previous) {
      stabilized = true
      break
    }
  }
  if (!stabilized) return ""
  if (cleaned && SPOOFED_VERIFIED_CLAIM_CHECK_RE.test(cleaned)) return ""

  cleaned = cleanDanglingPunctuation(truncateCodePoints(cleaned, ORGANIZER_SHARE_CAPTION_DISPLAY_NAME_MAX))
  if (!cleaned || detectTextPiiKinds(cleaned).length > 0 || containsGvCode(cleaned)) {
    return ""
  }
  return cleaned
}

function parseNonNegativeBigIntOrNull(value: OrganizerShareAmountLike | null | undefined): bigint | null {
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

function isMalformedNonNullishAmount(value: OrganizerShareAmountLike | null | undefined): boolean {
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

function resolveExplainedPercent({
  disbursementsExplainedPercent,
  totalDisbursedVnd,
  hasMalformedDisbursed,
  totalUnexplainedOutVnd,
  hasUnexplained,
  canFallbackToLedger,
}: {
  disbursementsExplainedPercent: number | null | undefined
  totalDisbursedVnd: bigint | null
  hasMalformedDisbursed: boolean
  totalUnexplainedOutVnd: bigint
  hasUnexplained: boolean
  canFallbackToLedger: boolean
}): number | null {
  if (disbursementsExplainedPercent === null || totalDisbursedVnd === 0n || hasMalformedDisbursed) {
    return null
  }

  const computedFromLedger =
    totalDisbursedVnd !== null && totalDisbursedVnd > 0n
      ? Number(
          ((totalDisbursedVnd -
            (totalUnexplainedOutVnd > totalDisbursedVnd ? totalDisbursedVnd : totalUnexplainedOutVnd)) *
            100n) /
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

function buildUnexplainedCaveat({
  totalUnexplainedOutCount,
  totalUnexplainedOutVnd,
  hasUncertainUnexplained,
}: {
  totalUnexplainedOutCount: number
  totalUnexplainedOutVnd: bigint
  hasUncertainUnexplained: boolean
}): string | null {
  const hasCount = totalUnexplainedOutCount > 0
  const hasVnd = totalUnexplainedOutVnd > 0n
  if (!hasCount && !hasVnd && !hasUncertainUnexplained) return null

  if (hasCount && hasVnd) {
    return `Lưu ý: còn ${formatGroupedInt(totalUnexplainedOutCount)} khoản chi chưa giải trình (${formatCleanVndBigInt(totalUnexplainedOutVnd)}).`
  }
  if (hasCount) {
    return `Lưu ý: còn ${formatGroupedInt(totalUnexplainedOutCount)} khoản chi chưa giải trình công khai.`
  }
  if (hasVnd) {
    return `Lưu ý: còn ${formatCleanVndBigInt(totalUnexplainedOutVnd)} tiền chi chưa giải trình công khai.`
  }
  return "Lưu ý: có khoản chi chưa giải trình cần đối chiếu trực tiếp trên hồ sơ công khai."
}

function assembleOrganizerCaption({
  cleanDisplayName,
  isVerified,
  variant,
  canonicalUrl,
  publicCampaignCount,
  liveCampaignCount,
  completedCampaignCount,
  publishedImpactReportCount,
  totalVerifiedRaisedVnd,
  totalDisbursedVnd,
  hasMalformedRaised,
  hasMalformedDisbursed,
  totalUnexplainedOutCount,
  totalUnexplainedOutVnd,
  hasUncertainUnexplained,
  hasUnexplained,
  explainedPercent,
  excludedNonVndCampaignCount,
  hasUncertainExcludedNonVnd,
  isTruncated,
  limit,
}: {
  cleanDisplayName: string
  isVerified: boolean
  variant: OrganizerShareCaptionVariant
  canonicalUrl: string
  publicCampaignCount: number | null
  liveCampaignCount: number | null
  completedCampaignCount: number | null
  publishedImpactReportCount: number | null
  totalVerifiedRaisedVnd: bigint | null
  totalDisbursedVnd: bigint | null
  hasMalformedRaised: boolean
  hasMalformedDisbursed: boolean
  totalUnexplainedOutCount: number
  totalUnexplainedOutVnd: bigint
  hasUncertainUnexplained: boolean
  hasUnexplained: boolean
  explainedPercent: number | null
  excludedNonVndCampaignCount: number
  hasUncertainExcludedNonVnd: boolean
  isTruncated: boolean
  limit: number | null
}): string {
  const verifiedSuffix = isVerified ? " (Đã xác minh)" : ""
  const headlinePrefix = variant === "report" ? "Hồ sơ minh bạch A4 (NĐ 93)" : "Hồ sơ minh bạch"
  const headline = cleanDisplayName
    ? `${headlinePrefix}: "${cleanDisplayName}"${verifiedSuffix} trên Give`
    : `${headlinePrefix} người tổ chức${verifiedSuffix} trên Give`

  const lines: string[] = [headline]

  const isEmptyPortfolio =
    publicCampaignCount === 0 &&
    (totalVerifiedRaisedVnd ?? 0n) === 0n &&
    (totalDisbursedVnd ?? 0n) === 0n &&
    excludedNonVndCampaignCount === 0 &&
    !hasUncertainExcludedNonVnd &&
    !hasUnexplained &&
    !isTruncated &&
    !hasMalformedRaised &&
    !hasMalformedDisbursed

  const allCampaignsNonVnd =
    publicCampaignCount !== null &&
    publicCampaignCount > 0 &&
    excludedNonVndCampaignCount >= publicCampaignCount &&
    (totalVerifiedRaisedVnd ?? 0n) === 0n &&
    (totalDisbursedVnd ?? 0n) === 0n

  if (isEmptyPortfolio) {
    lines.push("Hiện chưa có chiến dịch công khai nào trong danh mục.")
  } else {
    const portfolioParts: string[] = []
    if (publicCampaignCount !== null && publicCampaignCount > 0) {
      const safeLive = liveCampaignCount !== null ? Math.min(publicCampaignCount, liveCampaignCount) : 0
      const safeCompleted =
        completedCampaignCount !== null
          ? Math.min(Math.max(0, publicCampaignCount - safeLive), completedCampaignCount)
          : 0
      const breakdownParts: string[] = []
      if (safeLive > 0) breakdownParts.push(`${formatGroupedInt(safeLive)} đang gây quỹ`)
      if (safeCompleted > 0) breakdownParts.push(`${formatGroupedInt(safeCompleted)} đã hoàn thành`)
      const breakdown = breakdownParts.length > 0 ? ` (${breakdownParts.join(" · ")})` : ""
      portfolioParts.push(`Danh mục: ${formatGroupedInt(publicCampaignCount)} chiến dịch công khai${breakdown}`)
    }
    if (publishedImpactReportCount !== null && publishedImpactReportCount > 0) {
      portfolioParts.push(`${formatGroupedInt(publishedImpactReportCount)} báo cáo tổng kết`)
    }
    if (portfolioParts.length > 0) {
      lines.push(portfolioParts.join(" · "))
    }

    if (!allCampaignsNonVnd) {
      const moneyParts: string[] = []
      if (totalVerifiedRaisedVnd !== null) {
        moneyParts.push(`Tổng nhận qua sao kê: ${formatCleanVndBigInt(totalVerifiedRaisedVnd)}`)
      }
      if (totalDisbursedVnd !== null) {
        moneyParts.push(`Đã giải ngân: ${formatCleanVndBigInt(totalDisbursedVnd)}`)
      }
      if (explainedPercent !== null) {
        moneyParts.push(`Giải trình chi: ${explainedPercent}%`)
      }
      if (moneyParts.length > 0) {
        lines.push(moneyParts.join(" · "))
      } else if (portfolioParts.length === 0) {
        lines.push("Tổng hợp minh bạch các chiến dịch công khai và sao kê thu chi trên Give.")
      }
    }
  }

  const unexplainedCaveat = buildUnexplainedCaveat({
    totalUnexplainedOutCount,
    totalUnexplainedOutVnd,
    hasUncertainUnexplained,
  })
  if (unexplainedCaveat) {
    lines.push(unexplainedCaveat)
  }

  if (excludedNonVndCampaignCount > 0) {
    if (allCampaignsNonVnd) {
      lines.push(
        `Lưu ý: ${formatGroupedInt(excludedNonVndCampaignCount)} chiến dịch dùng đơn vị ngoài VND không cộng vào tổng VND; xem chi tiết trực tiếp trên sao kê từng chiến dịch.`
      )
    } else {
      lines.push(
        `Lưu ý: tổng số liệu VND chưa gồm ${formatGroupedInt(excludedNonVndCampaignCount)} chiến dịch dùng đơn vị ngoài VND.`
      )
    }
  } else if (hasUncertainExcludedNonVnd) {
    lines.push(
      "Lưu ý: danh mục có thể gồm chiến dịch dùng đơn vị ngoài VND không cộng vào tổng VND; xem chi tiết trực tiếp trên hồ sơ công khai."
    )
  }

  if (isTruncated) {
    if (variant === "report") {
      if (limit !== null) {
        lines.push(
          `Lưu ý phạm vi: mới tổng hợp ${formatGroupedInt(limit)} chiến dịch công khai gần nhất (chưa gồm các chiến dịch cũ hơn).`
        )
      } else {
        lines.push("Lưu ý phạm vi: mới tổng hợp nhóm chiến dịch công khai gần nhất (chưa gồm các chiến dịch cũ hơn).")
      }
    } else if (limit !== null) {
      lines.push(
        `Lưu ý phạm vi: giới hạn quét ${formatGroupedInt(limit)} chiến dịch gần nhất; có thể chưa gồm các chiến dịch cũ hơn.`
      )
    } else {
      lines.push("Lưu ý phạm vi: mới tổng hợp nhóm chiến dịch gần nhất; có thể chưa gồm các chiến dịch cũ hơn.")
    }
  }

  if (variant === "report") {
    lines.push(`Xem hồ sơ minh bạch A4 & sổ cái công khai (0% phí nền tảng · Give không giữ tiền): ${canonicalUrl}`)
  } else {
    lines.push(`Xem hồ sơ & sao kê công khai (0% phí nền tảng · Give không giữ tiền): ${canonicalUrl}`)
  }

  lines.push(ORGANIZER_SHARE_CAPTION_VERIFY_LINE)
  return lines.join("\n")
}

/**
 * Builds a concise, verified, Decree-13 zero-PII plain-Vietnamese organizer
 * transparency portfolio summary caption for pasting into Zalo or Facebook
 * from `/u/[handle]` or `/u/[handle]/report`.
 *
 * Returns `null` (fail-closed) when `displayName` is blank, `variant` is
 * invalid, `handle` is malformed / reserved / embeds PII or `GV…` codes, or
 * the assembled caption fails `detectTextPiiKinds(caption).length === 0` or
 * `!containsGvCode(caption)`.
 */
export function buildOrganizerShareCaption(input: OrganizerShareCaptionInput): string | null {
  if (!input || (input.variant !== "profile" && input.variant !== "report")) {
    return null
  }

  const rawDisplayName = typeof input.displayName === "string" ? input.displayName.trim() : ""
  if (!rawDisplayName) return null

  const safeHandle = sanitizeOrganizerShareHandle(input.handle)
  if (!safeHandle) return null

  const safeOrigin = sanitizeGiveShareOrigin(input.origin)
  const profilePath = organizerProfileHref(safeHandle)
  const canonicalUrl = input.variant === "report" ? `${safeOrigin}${profilePath}/report` : `${safeOrigin}${profilePath}`

  const isVerified = input.isVerified === true
  const publicCampaignCount = parseNonNegativeDisplayIntOrNull(input.publicCampaignCount)
  const liveCampaignCount = parseNonNegativeDisplayIntOrNull(input.liveCampaignCount)
  const completedCampaignCount = parseNonNegativeDisplayIntOrNull(input.completedCampaignCount)
  const publishedImpactReportCount = parseNonNegativeDisplayIntOrNull(input.publishedImpactReportCount)
  const totalVerifiedRaisedVnd = parseNonNegativeBigIntOrNull(input.totalVerifiedRaisedVnd)
  const totalDisbursedVnd = parseNonNegativeBigIntOrNull(input.totalDisbursedVnd)
  const hasMalformedRaised = isMalformedNonNullishAmount(input.totalVerifiedRaisedVnd)
  const hasMalformedDisbursed = isMalformedNonNullishAmount(input.totalDisbursedVnd)
  const totalUnexplainedOutCount = parsePositiveCeilCount(input.totalUnexplainedOutCount)
  const totalUnexplainedOutVnd = parseNonNegativeBigIntOrNull(input.totalUnexplainedOutVnd) ?? 0n
  const hasUncertainUnexplained =
    isMalformedNonNullishCount(input.totalUnexplainedOutCount) ||
    isMalformedNonNullishAmount(input.totalUnexplainedOutVnd)
  const hasUnexplained = totalUnexplainedOutCount > 0 || totalUnexplainedOutVnd > 0n || hasUncertainUnexplained
  const canFallbackToLedger =
    input.totalUnexplainedOutVnd !== undefined &&
    input.totalUnexplainedOutVnd !== null &&
    input.totalUnexplainedOutCount !== undefined &&
    input.totalUnexplainedOutCount !== null &&
    !hasUncertainUnexplained
  const explainedPercent = resolveExplainedPercent({
    disbursementsExplainedPercent: input.disbursementsExplainedPercent,
    totalDisbursedVnd,
    hasMalformedDisbursed,
    totalUnexplainedOutVnd,
    hasUnexplained,
    canFallbackToLedger,
  })
  const excludedNonVndCampaignCount = parsePositiveCeilCount(input.excludedNonVndCampaignCount)
  const hasUncertainExcludedNonVnd = isMalformedNonNullishCount(input.excludedNonVndCampaignCount)
  const isTruncated = input.isTruncated === true
  const limit = parsePositiveLimitOrNull(input.limit)

  const cleanDisplayName = scrubOrganizerShareDisplayName(rawDisplayName)

  const sharedParams = {
    isVerified,
    variant: input.variant,
    canonicalUrl,
    publicCampaignCount,
    liveCampaignCount,
    completedCampaignCount,
    publishedImpactReportCount,
    totalVerifiedRaisedVnd,
    totalDisbursedVnd,
    hasMalformedRaised,
    hasMalformedDisbursed,
    totalUnexplainedOutCount,
    totalUnexplainedOutVnd,
    hasUncertainUnexplained,
    hasUnexplained,
    explainedPercent,
    excludedNonVndCampaignCount,
    hasUncertainExcludedNonVnd,
    isTruncated,
    limit,
  }

  const failsFinalPiiOrGvCheck = (caption: string): boolean =>
    detectTextPiiKinds(caption).length > 0 || containsGvCode(caption)

  const candidate = assembleOrganizerCaption({ ...sharedParams, cleanDisplayName })
  if (!failsFinalPiiOrGvCheck(candidate)) {
    return candidate
  }

  if (cleanDisplayName) {
    const fallback = assembleOrganizerCaption({ ...sharedParams, cleanDisplayName: "" })
    if (!failsFinalPiiOrGvCheck(fallback)) {
      return fallback
    }
  }

  return null
}
