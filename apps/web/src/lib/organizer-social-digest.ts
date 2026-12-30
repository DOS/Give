import type { CampaignStatus, CampaignType } from "./campaigns"
import { formatVnd, progressPercent } from "./format"
import { detectTextPiiKinds } from "./pii-guard"
import { SLUG_PATTERN } from "./slug"
import { scrubProofCardText } from "./transparency-proof-card"

/**
 * Pure, client-safe Organizer Social Digest formatter for Zalo / Facebook
 * progress updates on `/quan-ly/chien-dich/[id]` (Give v104E — DOS/Give#1428).
 *
 * Security, Decree 13 & `#264` co-organizer isolation invariants:
 * - 100% browser-local & SSR-safe: zero server-only, database, or AI SDK imports;
 *   zero network requests; $0 AI Gateway spend.
 * - Strict Decree 13 zero-PII enforcement: scrubs phone numbers (mobile/landline/
 *   +84), emails, CCCD/CMND, 8–20 digit bank account numbers (labeled, contiguous,
 *   or grouped), URLs with credentials/queries, and internal jargon so
 *   `detectTextPiiKinds(output)` is ALWAYS `[]`.
 * - Honest financial copy: never fabricates VND totals when `raisedVnd` is null/
 *   unavailable; reserves bank-reconciled wording strictly for `give` campaigns
 *   with verified positive inflows (`raisedVnd > 0`); distinguishes `back` pledged
 *   progress; includes disbursed line strictly when `disbursedVnd > 0`.
 * - Safe origin sanitization: allows only `https://give.vn` and `https://*.give.vn`
 *   (canonicalizing `www.give.vn` to `give.vn`), falling back to `https://give.vn`
 *   for preview, localhost, non-HTTPS, or arbitrary third-party hosts.
 */

export type OrganizerSocialDigestStyle = "zalo" | "facebook"

export interface OrganizerSocialDigestStyleOption {
  readonly id: OrganizerSocialDigestStyle
  readonly label: string
  readonly description: string
}

export const ORGANIZER_SOCIAL_DIGEST_STYLES: readonly OrganizerSocialDigestStyleOption[] = [
  {
    id: "zalo",
    label: "Ngắn gọn (Zalo)",
    description: "4–5 dòng dễ đọc nhanh khi dán vào nhóm Zalo",
  },
  {
    id: "facebook",
    label: "Đầy đủ (Facebook)",
    description: "Bố cục rõ tiến độ, sao kê công khai và lời kêu gọi kiểm tra",
  },
] as const

export const ORGANIZER_SOCIAL_DIGEST_ELIGIBLE_STATUSES: readonly CampaignStatus[] = [
  "live",
  "settling",
  "succeeded",
  "closed",
] as const

export const DIGEST_DEFAULT_ORIGIN = "https://give.vn"
export const DIGEST_CHECKER_CTA_LINE = "Kiểm tra độ tin cậy tại give.vn/kiem-tra"
export const DIGEST_ZERO_FEE_LABEL = "0% phí nền tảng"
export const MAX_DIGEST_SLUG_LENGTH = 80

const DEFAULT_FALLBACK_TITLE = "Chiến dịch minh bạch trên Give.vn"
const COUNT_FORMAT = new Intl.NumberFormat("vi-VN")

// Additional linear-time cleanup for 8–20 digit account runs and PII labels paired directly with redacted tokens.
const CONTIGUOUS_8_TO_20_DIGITS_RE = /(?<![A-Za-z0-9*]|\d\.)\d{8,20}(?![A-Za-z0-9]|\.\d)/g
const PII_LABEL_CORE =
  "(?:số\\s+tài\\s+khoản|so\\s+tai\\s+khoan|tài\\s+khoản|tai\\s+khoan|STK|số\\s*TK|so\\s*TK|TK|ACC|CCCD|CMND|SĐT|SDT|ĐT|LH|Liên\\s+hệ)"
const LABELED_ACCOUNT_20_RE = new RegExp(
  `(?<![\\p{L}0-9])${PII_LABEL_CORE}(?:\\s*[:#.\\-=])?\\s*(?:\\d(?:[\\s.-]?\\d){7,19})(?![A-Za-z0-9]|\\.\\d)`,
  "giu"
)
const LABELED_REDACTED_TOKEN_RE = new RegExp(
  `(?<![\\p{L}0-9])${PII_LABEL_CORE}(?:\\s*[:#.\\-=])?\\s*\\[đã ẩn\\]`,
  "giu"
)
const REDACTION_TOKEN_RE = /\[đã ẩn\]/g
const EMPTY_PARENS_RE = /\(\s*[:.,\-–—·|/]*\s*\)|\[\s*[:.,\-–—·|/]*\s*\]/g

export interface OrganizerSocialDigestInput {
  readonly title: string
  readonly slug: string
  readonly type: CampaignType
  readonly status: CampaignStatus
  /** Verified raised VND (`give` bank-reconciled inflows or `back` pledged total), or null if unavailable. */
  readonly raisedVnd?: number | null
  /** Campaign funding goal in VND, or null if unavailable. */
  readonly goalVnd?: number | null
  /** Supporters (`give`) or backers (`back`) count, or null if unavailable/hidden. */
  readonly supportersCount?: number | null
  /** Disbursed total in VND (shown strictly when finite and > 0). */
  readonly disbursedVnd?: number | null
  /** Unexplained outflow total in VND (disclosed honestly on the outflow line when > 0). */
  readonly unexplainedOutVnd?: number | null
  /** Unexplained outflow transaction count (disclosed when > 0 and unexplainedOutVnd is absent). */
  readonly unexplainedOutCount?: number | null
  /** Optional origin; sanitized strictly to `https://give.vn` (or `https://*.give.vn`). */
  readonly origin?: string | null
}

/**
 * Visibility gate for the Organizer Social Digest card on `/quan-ly/chien-dich/[id]`.
 * Visible strictly for public active/settling/succeeded/closed campaigns with a valid slug
 * (hidden on draft, in_review, changes_requested, approved, failed, suspended, cancelled).
 */
export function isOrganizerSocialDigestEligible(status: CampaignStatus, slug: string | null | undefined): boolean {
  if (!ORGANIZER_SOCIAL_DIGEST_ELIGIBLE_STATUSES.includes(status)) return false
  if (typeof slug !== "string" || slug.length === 0 || slug.length > MAX_DIGEST_SLUG_LENGTH) return false
  return SLUG_PATTERN.test(slug)
}

/**
 * Sanitizes an origin string strictly to `https://give.vn` (or `https://*.give.vn`,
 * canonicalizing `www.give.vn` to `https://give.vn`). Rejects non-HTTPS, Vercel
 * preview domains, localhost, malformed strings, and arbitrary third-party hosts.
 */
export function sanitizeDigestOrigin(origin?: string | null): string {
  if (!origin) return DIGEST_DEFAULT_ORIGIN
  try {
    const parsed = new URL(origin.trim())
    if (parsed.protocol !== "https:") return DIGEST_DEFAULT_ORIGIN
    const host = parsed.hostname.toLowerCase()
    if (host === "give.vn" || host === "www.give.vn") return DIGEST_DEFAULT_ORIGIN
    if (host.endsWith(".give.vn") && parsed.port === "") {
      return `https://${host}`
    }
    return DIGEST_DEFAULT_ORIGIN
  } catch {
    return DIGEST_DEFAULT_ORIGIN
  }
}

function sanitizeDigestSlug(rawSlug: string): string {
  const cleaned = rawSlug
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, "-")
    .replace(/^-+|-+$/g, "")
  return cleaned.slice(0, MAX_DIGEST_SLUG_LENGTH)
}

function normalizeNonNegativeVnd(value: number | null | undefined): number | null {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) return null
  return Math.round(value)
}

function normalizePositiveInt(value: number | null | undefined): number | null {
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) return null
  return Math.round(value)
}

function cleanDanglingPunctuation(raw: string): string {
  return raw
    .replace(EMPTY_PARENS_RE, " ")
    .replace(/\s+([,.;:!?])/g, "$1")
    .replace(/\s{2,}/g, " ")
    .replace(/^[\s\-–—·|,:;]+|[\s\-–—·|,:;]+$/g, "")
    .trim()
}

/**
 * Scrubs any accidental Decree 13 PII (phones, emails, CCCD/CMND, 8–20 digit
 * bank accounts, URLs, internal jargon) from a campaign title before embedding
 * it in a copyable Zalo/Facebook progress post.
 */
export function scrubDigestTitle(rawTitle: string | null | undefined): string {
  if (!rawTitle) return DEFAULT_FALLBACK_TITLE

  // Pre-strip labeled 8–20 digit accounts before delegating to the linear-time scrubber
  const preCleaned = rawTitle.slice(0, 400).replace(LABELED_ACCOUNT_20_RE, " [đã ẩn] ")
  let cleaned = scrubProofCardText(preCleaned, 140)
    .replace(CONTIGUOUS_8_TO_20_DIGITS_RE, " [đã ẩn] ")
    .replace(LABELED_REDACTED_TOKEN_RE, " ")
    .replace(REDACTION_TOKEN_RE, " ")

  cleaned = cleanDanglingPunctuation(cleaned)

  // Fail-closed Decree 13 guard: ensure `detectTextPiiKinds` is strictly empty.
  if (cleaned && detectTextPiiKinds(cleaned).length > 0) {
    cleaned = cleanDanglingPunctuation(
      cleaned
        .replace(/[^\s@]+@[^\s@]+/g, " [đã ẩn] ")
        .replace(/\d(?:[\s.-]?\d){7,19}/g, " [đã ẩn] ")
        .replace(LABELED_REDACTED_TOKEN_RE, " ")
        .replace(REDACTION_TOKEN_RE, " ")
    )
    if (cleaned && detectTextPiiKinds(cleaned).length > 0) {
      return DEFAULT_FALLBACK_TITLE
    }
  }

  return cleaned || DEFAULT_FALLBACK_TITLE
}

function statusHeadingTag(status: CampaignStatus): string {
  switch (status) {
    case "settling":
      return "Cập nhật tất toán & giải ngân"
    case "succeeded":
      return "Cập nhật kết quả chiến dịch"
    case "closed":
      return "Tổng kết & đối chiếu sao kê"
    default:
      return "Cập nhật tiến độ"
  }
}

function facebookLeadSentence(type: CampaignType, status: CampaignStatus): string {
  const noun = type === "give" ? "chiến dịch" : "dự án"
  if (status === "settling") {
    return `${type === "give" ? "Chiến dịch" : "Dự án"} đang trong giai đoạn tất toán và hoàn thiện giải ngân. Số liệu mới nhất trên sổ cái công khai Give.vn:`
  }
  if (status === "closed" || status === "succeeded") {
    return `Cảm ơn cộng đồng đã tin tưởng đồng hành cùng ${noun}. Toàn bộ số liệu và sao kê tiếp tục được công khai minh bạch trên Give.vn:`
  }
  return `Cảm ơn mọi người đã tin tưởng đồng hành cùng ${noun}. Tình hình mới nhất trên sổ cái công khai Give.vn:`
}

/**
 * Formats a clean, Decree-13-safe, ready-to-paste Vietnamese progress update
 * for Zalo groups (`"zalo"`) or Facebook posts (`"facebook"`).
 */
export function buildOrganizerSocialDigest(
  input: OrganizerSocialDigestInput,
  style: OrganizerSocialDigestStyle = "zalo"
): string {
  const title = scrubDigestTitle(input.title)
  const safeSlug = sanitizeDigestSlug(input.slug)
  const origin = sanitizeDigestOrigin(input.origin)
  const isGive = input.type !== "back"

  const statementUrl = safeSlug ? `${origin}/chien-dich/${encodeURIComponent(safeSlug)}/sao-ke` : `${origin}/kiem-tra`
  const campaignUrl = safeSlug ? `${origin}/chien-dich/${encodeURIComponent(safeSlug)}` : origin

  const raisedVnd = normalizeNonNegativeVnd(input.raisedVnd)
  const goalVnd = normalizePositiveInt(input.goalVnd)
  const supportersCount = normalizePositiveInt(input.supportersCount)
  const disbursedVnd = normalizePositiveInt(input.disbursedVnd)
  const unexplainedOutVnd = normalizePositiveInt(input.unexplainedOutVnd)
  const unexplainedOutCount = normalizePositiveInt(input.unexplainedOutCount)

  const unexplainedSuffix =
    unexplainedOutVnd !== null
      ? ` (trong đó ${formatVnd(unexplainedOutVnd)} chưa giải trình)`
      : unexplainedOutCount !== null
        ? ` (trong đó ${COUNT_FORMAT.format(unexplainedOutCount)} khoản chưa giải trình)`
        : ""
  const disbursedCopy =
    disbursedVnd !== null
      ? `Đã chi theo sao kê: ${formatVnd(disbursedVnd)}${unexplainedSuffix}`
      : unexplainedOutVnd !== null
        ? `Khoản chi chưa giải trình trên sao kê: ${formatVnd(unexplainedOutVnd)}`
        : unexplainedOutCount !== null
          ? `Có ${COUNT_FORMAT.format(unexplainedOutCount)} khoản chi chưa giải trình trên sao kê`
          : null

  const percent = raisedVnd !== null && goalVnd !== null ? progressPercent(raisedVnd, goalVnd) : null
  const headingTag = statusHeadingTag(input.status)
  const peopleText =
    supportersCount !== null
      ? `${COUNT_FORMAT.format(supportersCount)} ${isGive ? "lượt ủng hộ" : "người đồng hành"}`
      : null

  // Honest financial label: reserve bank-reconciled inflows strictly for positive-inflow `give` campaigns.
  const zaloRaisedLabel = isGive
    ? raisedVnd !== null && raisedVnd > 0
      ? "Đã nhận đối chiếu sao kê"
      : "Đã ghi nhận công khai"
    : "Đã cam kết công khai"

  const facebookRaisedLabel = isGive
    ? raisedVnd !== null && raisedVnd > 0
      ? "Đã nhận đối chiếu sao kê ngân hàng"
      : "Đã ghi nhận trên sổ cái công khai"
    : "Tiến độ cam kết công khai"

  const raisedAmountPart =
    raisedVnd !== null
      ? goalVnd !== null && percent !== null
        ? `${formatVnd(raisedVnd)} / ${formatVnd(goalVnd)} (${percent}%)`
        : formatVnd(raisedVnd)
      : null

  if (style === "zalo") {
    const lines: string[] = [`[${headingTag}] ${title}`]

    if (raisedAmountPart !== null) {
      const peopleSuffix = peopleText ? ` · ${peopleText}` : ""
      lines.push(`• ${zaloRaisedLabel}: ${raisedAmountPart}${peopleSuffix}`)
    } else if (goalVnd !== null) {
      const peopleSuffix = peopleText ? ` · ${peopleText}` : ""
      lines.push(`• Mục tiêu công khai: ${formatVnd(goalVnd)}${peopleSuffix} (xem số liệu thực tế trên sao kê)`)
    } else if (peopleText) {
      lines.push(`• Cộng đồng chung tay: ${peopleText} (xem số liệu thực tế trên sao kê)`)
    } else {
      lines.push("• Tiến độ thu – chi công khai đang được cập nhật trực tiếp trên Give.vn.")
    }

    if (disbursedCopy !== null) {
      lines.push(`• ${disbursedCopy}`)
    }

    const statementVerb = isGive ? "Xem sao kê trực tiếp" : "Xem sao kê công khai"
    lines.push(`• ${statementVerb} (${DIGEST_ZERO_FEE_LABEL}): ${statementUrl}`)
    lines.push(`• ${DIGEST_CHECKER_CTA_LINE}`)

    return lines.join("\n")
  }

  // Facebook ("Đầy đủ") structured format
  const bulletLines: string[] = []
  if (raisedAmountPart !== null) {
    bulletLines.push(`- ${facebookRaisedLabel}: ${raisedAmountPart}`)
  } else if (goalVnd !== null) {
    bulletLines.push(`- Mục tiêu công khai: ${formatVnd(goalVnd)} (số liệu thực tế cập nhật trực tiếp trên sao kê)`)
  } else {
    bulletLines.push("- Số liệu thu – chi công khai được cập nhật trực tiếp trên trang sao kê Give.vn")
  }

  if (peopleText) {
    bulletLines.push(`- Cộng đồng đồng hành: ${peopleText}`)
  }

  if (disbursedCopy !== null) {
    bulletLines.push(`- ${disbursedCopy}`)
  }

  const transparencyCallout = isGive
    ? `Toàn bộ khoản thu – chi được đối chiếu minh bạch trên sổ cái công khai Give.vn (${DIGEST_ZERO_FEE_LABEL}, tiền đi thẳng vào tài khoản chuyên biệt của chiến dịch).`
    : `Toàn bộ tiến độ dự án và sổ cái công khai được cập nhật minh bạch trên Give.vn (${DIGEST_ZERO_FEE_LABEL}).`

  const statementCtaLabel = isGive ? "Xem sao kê trực tiếp" : "Xem sao kê công khai"
  const campaignCtaLabel = isGive ? "Xem chi tiết chiến dịch" : "Xem chi tiết dự án"

  return [
    `[${headingTag}] ${title}`,
    `${facebookLeadSentence(input.type, input.status)}\n${bulletLines.join("\n")}`,
    transparencyCallout,
    `${statementCtaLabel}: ${statementUrl}\n${campaignCtaLabel}: ${campaignUrl}\n${DIGEST_CHECKER_CTA_LINE}`,
  ].join("\n\n")
}
