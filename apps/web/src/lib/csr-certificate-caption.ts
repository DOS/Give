import { formatVndBigInt } from "./budget-planner"
import { sanitizeCampaignShareSlug, scrubCampaignShareTitle } from "./campaign-share-caption"
import { CANONICAL_GIVE_SHARE_ORIGIN, containsGvCode, sanitizeGiveShareOrigin } from "./give-share-origin"
import { scrubOrganizerShareDisplayName } from "./organizer-share-caption"
import { detectTextPiiKinds } from "./pii-guard"
import { truncateCodePoints } from "./viral-sharing"

/**
 * Pure, client-safe & SSR-safe builder for 1-click CSR Impact Certificate
 * announcement captions on `/chien-dich/[slug]/doi-ung` (Give v112B,
 * DOS/Give#1514).
 *
 * Security, Decree 13/2023 zero-PII, money honesty & `#1208` invariants:
 * - 100% browser-local & SSR-safe: zero `server-only`, Node, Supabase, React,
 *   or AI SDK imports; zero network calls; 0 VND Vercel AI Gateway spend.
 * - Strict public-aggregate input boundary: accepts ONLY public campaign title,
 *   slug, public sponsor display names, optional public organizer display name
 *   + trusted verification boolean, optional shared ratio label, round counts,
 *   exact `BigInt`-safe VND totals (`verifiedSettledVnd`,
 *   `pendingCommitmentVnd`, `totalCapVnd`), variant (`"social" | "linkedin"`),
 *   and origin. Donor names, bank account numbers, transfer memos, contact
 *   details, and `GV…` codes are excluded at the type level.
 * - Strict money honesty:
 *   - Uses exact `BigInt` VND formatting via `formatVndBigInt`.
 *   - Strictly separates bank-reconciled settled inflows
 *     (`verifiedSettledVnd`, `settledCount > 0`) from open accruing / scheduled
 *     / awaiting-transfer commitments (`pendingCommitmentVnd`), and never adds
 *     them together or presents unverified promises as reconciled transfers.
 *   - Fails closed (`null`) on invalid/contradictory inputs (e.g.
 *     `settledCount === 0 && verifiedSettledVnd > 0n`,
 *     `settledCount === roundCount && pendingCommitmentVnd > 0n`, negative or
 *     malformed totals, or invalid counts/slugs).
 * - Strict `#1208` legal & tax neutrality: zero `20%` CIT savings, zero
 *   `TT 96/2015`, zero tax-deduction claims; includes a factual note that the
 *   certificate summarizes public ledger/statement data and does not replace
 *   financial invoices or tax documents.
 * - Fail-closed Decree 13/2023 zero-PII & zero-`GV…` gate: strips Decree 13
 *   masking placeholders (`[đã ẩn email theo NĐ 13]`, `••••1234`), PII, URLs,
 *   vendor jargon, and spoofed `(Đã xác minh)` badges; validates `slug` via
 *   `sanitizeCampaignShareSlug` and `origin` via `sanitizeGiveShareOrigin`;
 *   and verifies `detectTextPiiKinds === []` and zero `GV…` codes before
 *   returning.
 */

export type CsrCertificateCaptionVariant = "social" | "linkedin"
export type CsrCertificateAmountLike = bigint | number | string

export const CSR_CERTIFICATE_CAPTION_CANONICAL_ORIGIN = CANONICAL_GIVE_SHARE_ORIGIN
export const CSR_CERTIFICATE_CAPTION_VERIFY_LINE = "Kiểm tra độ tin cậy tại give.vn/kiem-tra"
export const CSR_CERTIFICATE_SOCIAL_COPY_LABEL = "Chép bài đăng Facebook / Zalo"
export const CSR_CERTIFICATE_SOCIAL_TOAST_LABEL = "bài công bố CSR cho Facebook / Zalo"
export const CSR_CERTIFICATE_LINKEDIN_COPY_LABEL = "Chép bản tin LinkedIn / ESG"
export const CSR_CERTIFICATE_LINKEDIN_TOAST_LABEL = "bản tin tác động CSR cho LinkedIn / ESG"
export const CSR_CERTIFICATE_SPONSOR_LIST_MAX = 3

const DECIMAL_UINT_RE = /^\d{1,19}$/
const MAX_VND_BIGINT = 1_000_000_000_000_000_000n
const MAX_SAFE_ROUNDS = 10_000
const SAFE_RATIO_LABEL_RE = /^[1-9]\d{0,2}:[1-9]\d{0,2}$/
const MASK_PII_LABEL_PREFIX_SRC =
  "(?:(?<![\\p{L}0-9])(?:số\\s+tài\\s+khoản|so\\s+tai\\s+khoan|tài\\s+khoản|tai\\s+khoan|STK|số\\s*TK|so\\s*TK|TK|ACC|CCCD|CMND|SĐT|SDT|ĐTDĐ|DTDD|ĐT|DT|TEL|PHONE|Hotline|Zalo|Liên\\s+hệ|Lien\\s+he|LH|Email|Mail|mailto)\\s*[:#.\\-=]?\\s*)?"
const DECREE_13_MASK_BRACKET_RE = new RegExp(
  `${MASK_PII_LABEL_PREFIX_SRC}\\[\\s*đã\\s+ẩn(?:\\s+[^\\]]{1,40})?\\s*\\]`,
  "giu"
)
const DECREE_13_MASKED_TAIL_RE = new RegExp(
  `${MASK_PII_LABEL_PREFIX_SRC}(?:(?<!\\d)\\d{2,4}[\\s.\\-\\u2010-\\u2015\\u2212]*)?(?:•|\\*){3,}[\\s.\\-\\u2010-\\u2015\\u2212]*\\d{2,6}(?!\\d)`,
  "giu"
)
const MAX_ENTITY_NAME_CHARS = 80
const MAX_CAMPAIGN_TITLE_CHARS = 120

/**
 * Strictly public-aggregate input accepted by `buildCsrCertificateCaption`.
 * Donor PII, bank account numbers, transfer memos, contact details, and `GV…`
 * receipt codes are omitted at the type level so they can never enter captions.
 */
export interface CsrCertificateCaptionInput {
  readonly campaignTitle: string
  readonly slug: string
  readonly variant: CsrCertificateCaptionVariant
  readonly sponsorNames?: readonly string[] | null
  readonly organizerName?: string | null
  readonly organizerVerified?: boolean
  readonly sharedRatioLabel?: string | null
  readonly roundCount: number
  readonly settledCount: number
  readonly openAccruingCount?: number | null
  readonly scheduledCount?: number | null
  readonly awaitingTransferCount?: number | null
  readonly verifiedSettledVnd: CsrCertificateAmountLike
  readonly pendingCommitmentVnd: CsrCertificateAmountLike
  readonly totalCapVnd: CsrCertificateAmountLike
  readonly origin?: string | null
}

function parseNonNegativeBigIntOrNull(value: CsrCertificateAmountLike | null | undefined): bigint | null {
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

function parseStrictIntInRange(value: number | null | undefined, min: number, max: number): number | null {
  if (typeof value !== "number" || !Number.isSafeInteger(value)) return null
  if (value < min || value > max) return null
  return value
}

function parseOptionalBreakdownCount(value: number | null | undefined): { valid: boolean; count: number } {
  if (value === null || value === undefined) return { valid: true, count: 0 }
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0 || value > MAX_SAFE_ROUNDS) {
    return { valid: false, count: 0 }
  }
  return { valid: true, count: value }
}

function formatGroupedInt(value: number): string {
  return Math.trunc(value)
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, ".")
}

function formatCleanVndBigInt(amount: bigint): string {
  return formatVndBigInt(amount).replace(/\u00a0/g, " ")
}

function stripDecree13MaskArtifacts(raw: string): string {
  return raw.replace(DECREE_13_MASK_BRACKET_RE, " ").replace(DECREE_13_MASKED_TAIL_RE, " ")
}

function sanitizeRatioLabel(raw: string | null | undefined): string | null {
  if (typeof raw !== "string") return null
  const trimmed = raw.trim()
  return SAFE_RATIO_LABEL_RE.test(trimmed) ? trimmed : null
}

/**
 * Scrubs Decree 13 PII, `maskDecree13Text` placeholder artifacts, `GV…` codes,
 * URLs, and vendor jargon from a campaign title for CSR announcement captions.
 */
export function scrubCsrCertificateCampaignTitle(rawTitle?: string | null): string {
  if (typeof rawTitle !== "string") return ""
  const preCleaned = stripDecree13MaskArtifacts(rawTitle)
  return scrubCampaignShareTitle(preCleaned, MAX_CAMPAIGN_TITLE_CHARS)
}

/**
 * Scrubs Decree 13 PII, `maskDecree13Text` placeholder artifacts, `GV…` codes,
 * URLs, vendor jargon, and spoofed `(Đã xác minh)` verification badges from a
 * sponsor or organizer display name.
 */
export function scrubCsrCertificateEntityName(rawName?: string | null): string {
  if (typeof rawName !== "string") return ""
  const preCleaned = stripDecree13MaskArtifacts(rawName)
  const scrubbed = scrubOrganizerShareDisplayName(preCleaned)
  if (!scrubbed) return ""
  const bounded = truncateCodePoints(scrubbed, MAX_ENTITY_NAME_CHARS).trim()
  if (!bounded || detectTextPiiKinds(bounded).length > 0 || containsGvCode(bounded)) {
    return ""
  }
  return bounded
}

function buildSponsorSummary(sponsorNames?: readonly string[] | null): string {
  if (!Array.isArray(sponsorNames) || sponsorNames.length === 0) return ""
  const seen = new Set<string>()
  const uniqueNames: string[] = []
  for (const raw of sponsorNames) {
    const clean = scrubCsrCertificateEntityName(raw)
    if (!clean) continue
    const key = clean.toLocaleLowerCase("vi-VN")
    if (seen.has(key)) continue
    seen.add(key)
    uniqueNames.push(clean)
  }
  if (uniqueNames.length === 0) return ""
  if (uniqueNames.length <= CSR_CERTIFICATE_SPONSOR_LIST_MAX) {
    return uniqueNames.join(", ")
  }
  const head = uniqueNames.slice(0, CSR_CERTIFICATE_SPONSOR_LIST_MAX).join(", ")
  const remainder = uniqueNames.length - CSR_CERTIFICATE_SPONSOR_LIST_MAX
  return `${head} và ${formatGroupedInt(remainder)} đơn vị khác`
}

function buildPendingBreakdownText(
  pendingCount: number,
  openAccruingCount: number,
  scheduledCount: number,
  awaitingTransferCount: number
): string {
  const breakdownSum = openAccruingCount + scheduledCount + awaitingTransferCount
  if (breakdownSum === 0 || breakdownSum > pendingCount) {
    return `${formatGroupedInt(pendingCount)} đợt đang mở hoặc chờ chuyển khoản`
  }

  const parts: string[] = []
  if (openAccruingCount > 0) parts.push(`${formatGroupedInt(openAccruingCount)} đợt đang mở`)
  if (scheduledCount > 0) parts.push(`${formatGroupedInt(scheduledCount)} đợt sắp mở`)
  if (awaitingTransferCount > 0) parts.push(`${formatGroupedInt(awaitingTransferCount)} đợt chờ chuyển khoản`)
  const remaining = pendingCount - breakdownSum
  if (remaining > 0) parts.push(`${formatGroupedInt(remaining)} đợt chưa đối soát`)
  return parts.join(" · ")
}

interface AssembledCaptionParams {
  readonly variant: CsrCertificateCaptionVariant
  readonly cleanTitle: string
  readonly sponsorSummary: string
  readonly cleanOrganizerName: string
  readonly organizerVerified: boolean
  readonly sharedRatioLabel: string | null
  readonly roundCount: number
  readonly settledCount: number
  readonly pendingCount: number
  readonly pendingBreakdownText: string
  readonly verifiedSettledVnd: bigint
  readonly pendingCommitmentVnd: bigint
  readonly totalCapVnd: bigint
  readonly certificateUrl: string
  readonly statementUrl: string
}

function assembleCsrCertificateCaption(params: AssembledCaptionParams): string {
  const {
    variant,
    cleanTitle,
    sponsorSummary,
    cleanOrganizerName,
    organizerVerified,
    sharedRatioLabel,
    roundCount,
    settledCount,
    pendingCount,
    pendingBreakdownText,
    verifiedSettledVnd,
    pendingCommitmentVnd,
    totalCapVnd,
    certificateUrl,
    statementUrl,
  } = params

  const ratioSuffix = sharedRatioLabel ? ` ${sharedRatioLabel}` : ""
  const allSettled = settledCount > 0 && pendingCount === 0
  const partiallySettled = settledCount > 0 && pendingCount > 0
  const organizerDisplay = cleanOrganizerName ? `${cleanOrganizerName}${organizerVerified ? " (Đã xác minh)" : ""}` : ""

  if (variant === "linkedin") {
    const headingCore = allSettled
      ? `Bản tin Tác động CSR (Tài trợ Đối ứng${ratioSuffix})`
      : partiallySettled
        ? `Cập nhật Tác động CSR (Tài trợ Đối ứng${ratioSuffix} · đối soát một phần)`
        : `Cập nhật tạm tính Tác động CSR (Tài trợ Đối ứng${ratioSuffix})`
    const headline = cleanTitle ? `${headingCore}: "${cleanTitle}"` : `${headingCore} trên Give.vn`

    const bullets: string[] = []
    if (sponsorSummary) {
      bullets.push(`- Doanh nghiệp đồng hành: ${sponsorSummary}.`)
    }
    if (organizerDisplay) {
      bullets.push(`- Đơn vị tổ chức chiến dịch: ${organizerDisplay}.`)
    }
    if (settledCount > 0) {
      bullets.push(
        verifiedSettledVnd > 0n
          ? `- Thực chuyển đã đối soát sao kê ngân hàng: ${formatCleanVndBigInt(verifiedSettledVnd)} (${formatGroupedInt(settledCount)}/${formatGroupedInt(roundCount)} đợt đã ghi sổ ngân hàng).`
          : `- Thực chuyển đã đối soát sao kê ngân hàng: 0 ₫ (${formatGroupedInt(settledCount)}/${formatGroupedInt(roundCount)} đợt đã hoàn tất đối soát, không phát sinh thực chuyển).`
      )
    } else {
      bullets.push("- Thực chuyển đã đối soát sao kê ngân hàng: 0 ₫ (chưa có đợt nào về tài khoản nhận).")
    }
    if (pendingCount > 0) {
      bullets.push(
        `- Cam kết đối ứng tạm tính (tách riêng, chưa chuyển khoản và chưa cộng vào tiền thực nhận): ${formatCleanVndBigInt(pendingCommitmentVnd)} (${pendingBreakdownText}).`
      )
    }
    bullets.push(
      `- Tổng hạn mức cam kết công khai: ${formatCleanVndBigInt(totalCapVnd)} trên ${formatGroupedInt(roundCount)} đợt tài trợ đối ứng.`
    )
    bullets.push(
      "- Phạm vi dữ liệu & minh bạch: Give không giữ tiền (0% phí nền tảng), khoản đối ứng đã đối soát ghi sổ riêng và không cộng trùng vào tiền ủng hộ cộng đồng. Chứng nhận tổng hợp tự động từ sổ cái và sao kê công khai, không thay thế hóa đơn tài chính hay chứng từ thuế."
    )

    return [
      headline,
      "",
      ...bullets,
      "",
      `Chứng nhận tác động đối ứng trực tuyến: ${certificateUrl}`,
      `Sao kê ngân hàng công khai để đối chiếu độc lập: ${statementUrl}`,
      CSR_CERTIFICATE_CAPTION_VERIFY_LINE,
      "#CSR #ESG #ThienNguyenMinhBach #DoiUngCSR #GiveVN",
    ].join("\n")
  }

  // Variant: "social" (Facebook / Zalo)
  const socialPrefix =
    settledCount === 0
      ? `Chứng nhận tạm tính Tài trợ Đối ứng${ratioSuffix}`
      : `Chứng nhận Tác động Tài trợ Đối ứng${ratioSuffix}`
  const headline = cleanTitle ? `${socialPrefix}: "${cleanTitle}" trên Give` : `${socialPrefix} trên Give`

  const lines: string[] = [headline]

  const entityParts: string[] = []
  if (sponsorSummary) entityParts.push(`Doanh nghiệp đồng hành: ${sponsorSummary}`)
  if (organizerDisplay) entityParts.push(`Đơn vị tổ chức: ${organizerDisplay}`)
  if (entityParts.length > 0) {
    lines.push(entityParts.join(" · "))
  }

  if (allSettled) {
    lines.push(
      verifiedSettledVnd > 0n
        ? `Thực chuyển đã đối soát sao kê: ${formatCleanVndBigInt(verifiedSettledVnd)} (${formatGroupedInt(settledCount)}/${formatGroupedInt(roundCount)} đợt đã ghi sổ ngân hàng) · Tổng hạn mức cam kết: ${formatCleanVndBigInt(totalCapVnd)}.`
        : `Thực chuyển đã đối soát sao kê: 0 ₫ (${formatGroupedInt(settledCount)}/${formatGroupedInt(roundCount)} đợt đã hoàn tất đối soát, không phát sinh thực chuyển) · Tổng hạn mức cam kết: ${formatCleanVndBigInt(totalCapVnd)}.`
    )
  } else {
    if (settledCount > 0) {
      lines.push(
        verifiedSettledVnd > 0n
          ? `Thực chuyển đã đối soát sao kê: ${formatCleanVndBigInt(verifiedSettledVnd)} (${formatGroupedInt(settledCount)}/${formatGroupedInt(roundCount)} đợt đã ghi sổ ngân hàng).`
          : `Thực chuyển đã đối soát sao kê: 0 ₫ (${formatGroupedInt(settledCount)}/${formatGroupedInt(roundCount)} đợt đã hoàn tất đối soát, không phát sinh thực chuyển).`
      )
    } else {
      lines.push("Thực chuyển đã đối soát sao kê: 0 ₫ (chưa có đợt nào về tài khoản nhận).")
    }
    lines.push(
      `Cam kết đối ứng tạm tính (chưa chuyển khoản, chưa cộng vào tiền thực nhận): ${formatCleanVndBigInt(pendingCommitmentVnd)} (${pendingBreakdownText}) · Tổng hạn mức cam kết: ${formatCleanVndBigInt(totalCapVnd)}.`
    )
  }

  lines.push(
    "Give không giữ tiền (0% phí nền tảng). Chứng nhận tổng hợp tự động từ sổ cái và sao kê công khai, không thay thế hóa đơn tài chính hay chứng từ thuế."
  )
  lines.push(`Xem chứng nhận đối ứng: ${certificateUrl}`)
  lines.push(`Đối chiếu sao kê ngân hàng công khai: ${statementUrl}`)
  lines.push(CSR_CERTIFICATE_CAPTION_VERIFY_LINE)

  return lines.join("\n")
}

/**
 * Builds a concise, verified, `#1208`-neutral, Decree-13 zero-PII
 * plain-Vietnamese CSR Impact Certificate announcement caption for Facebook /
 * Zalo (`"social"`) or LinkedIn / internal ESG newsletters (`"linkedin"`).
 *
 * Returns `null` (fail-closed) when required inputs are blank/malformed,
 * counts/money are contradictory (e.g. `settledCount === 0` with positive
 * `verifiedSettledVnd`, or all rounds settled with positive
 * `pendingCommitmentVnd`), `slug` is invalid or embeds PII / `GV…` codes, or
 * the assembled caption fails `detectTextPiiKinds(caption).length === 0 && !containsGvCode(caption)`.
 */
export function buildCsrCertificateCaption(input: CsrCertificateCaptionInput): string | null {
  if (!input || (input.variant !== "social" && input.variant !== "linkedin")) {
    return null
  }

  const rawTitle = typeof input.campaignTitle === "string" ? input.campaignTitle.trim() : ""
  if (!rawTitle) return null

  const safeSlug = sanitizeCampaignShareSlug(input.slug)
  if (!safeSlug) return null

  const roundCount = parseStrictIntInRange(input.roundCount, 1, MAX_SAFE_ROUNDS)
  if (roundCount === null) return null

  const settledCount = parseStrictIntInRange(input.settledCount, 0, roundCount)
  if (settledCount === null) return null

  const verifiedSettledVnd = parseNonNegativeBigIntOrNull(input.verifiedSettledVnd)
  const pendingCommitmentVnd = parseNonNegativeBigIntOrNull(input.pendingCommitmentVnd)
  const totalCapVnd = parseNonNegativeBigIntOrNull(input.totalCapVnd)
  if (verifiedSettledVnd === null || pendingCommitmentVnd === null || totalCapVnd === null) {
    return null
  }

  const pendingCount = roundCount - settledCount
  // Fail closed on contradictory money states so unverified promises can never
  // be represented as bank-reconciled inflows or vice versa.
  if (settledCount === 0 && verifiedSettledVnd > 0n) return null
  if (pendingCount === 0 && pendingCommitmentVnd > 0n) return null

  const openAccruing = parseOptionalBreakdownCount(input.openAccruingCount)
  const scheduled = parseOptionalBreakdownCount(input.scheduledCount)
  const awaitingTransfer = parseOptionalBreakdownCount(input.awaitingTransferCount)
  const hasValidBreakdown = openAccruing.valid && scheduled.valid && awaitingTransfer.valid
  const pendingBreakdownText =
    pendingCount > 0
      ? hasValidBreakdown
        ? buildPendingBreakdownText(pendingCount, openAccruing.count, scheduled.count, awaitingTransfer.count)
        : `${formatGroupedInt(pendingCount)} đợt đang mở hoặc chờ chuyển khoản`
      : ""

  const safeOrigin = sanitizeGiveShareOrigin(input.origin)
  const certificateUrl = `${safeOrigin}/chien-dich/${safeSlug}/doi-ung`
  const statementUrl = `${safeOrigin}/chien-dich/${safeSlug}/sao-ke`

  const cleanTitle = scrubCsrCertificateCampaignTitle(rawTitle)
  const sponsorSummary = buildSponsorSummary(input.sponsorNames)
  const cleanOrganizerName = scrubCsrCertificateEntityName(input.organizerName)
  const organizerVerified = input.organizerVerified === true
  const sharedRatioLabel = sanitizeRatioLabel(input.sharedRatioLabel)

  const sharedParams = {
    variant: input.variant,
    organizerVerified,
    sharedRatioLabel,
    roundCount,
    settledCount,
    pendingCount,
    pendingBreakdownText,
    verifiedSettledVnd,
    pendingCommitmentVnd,
    totalCapVnd,
    certificateUrl,
    statementUrl,
  }

  // Neutralize the already-validated canonical URLs before running
  // `detectTextPiiKinds` so benign dated slugs (e.g.
  // `quyen-gop-05-09-2026-30-09-2026-ab1cd`) are not misclassified as phones.
  const isCaptionClean = (caption: string): boolean => {
    const withoutValidatedUrls = caption
      .replaceAll(certificateUrl, CSR_CERTIFICATE_CAPTION_CANONICAL_ORIGIN)
      .replaceAll(statementUrl, CSR_CERTIFICATE_CAPTION_CANONICAL_ORIGIN)
    return detectTextPiiKinds(withoutValidatedUrls).length === 0 && !containsGvCode(withoutValidatedUrls)
  }

  const candidate = assembleCsrCertificateCaption({
    ...sharedParams,
    cleanTitle,
    sponsorSummary,
    cleanOrganizerName,
  })
  if (isCaptionClean(candidate)) {
    return candidate
  }

  if (cleanTitle || sponsorSummary || cleanOrganizerName) {
    const fallback = assembleCsrCertificateCaption({
      ...sharedParams,
      cleanTitle: "",
      sponsorSummary: "",
      cleanOrganizerName: "",
    })
    if (isCaptionClean(fallback)) {
      return fallback
    }
  }

  return null
}
