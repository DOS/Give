import type { CampaignStatus, CampaignType } from "./campaigns"
import { detectTextPiiKinds } from "./pii-guard"
import { SLUG_PATTERN } from "./slug"
import { truncateCodePoints } from "./viral-sharing"

/**
 * Pure, client-safe generator for the 1-click Organizer Donor FAQ Reply Kit
 * on `/quan-ly/chien-dich/[id]` (Give v106D — DOS/Give#1449).
 *
 * Security, privacy (Decree 13/2023), `#264` co-organizer isolation &
 * zero-spend invariants:
 * - 100% browser-local & SSR-safe: zero server-only, Node, Supabase, or AI SDK
 *   imports; zero network calls; $0 Vercel AI Gateway spend.
 * - Strict origin allowlisting: accepts only `https://give.vn` (canonicalizing
 *   `www.give.vn`) and valid non-PII `https://<subdomain>.give.vn` hosts with
 *   no credentials or custom ports; rejects numeric PII-like subdomains, HTTP,
 *   localhost, Vercel preview aliases, and arbitrary third-party hosts.
 * - Strict slug validation: accepts only lowercase `SLUG_PATTERN` slugs (<= 80
 *   chars) without raw Decree 13 PII digit sequences (contiguous or grouped),
 *   returning `null` when missing or invalid.
 * - Strict Decree 13 zero-PII enforcement: strips zero-width/invisible/bidi
 *   characters first, scrubs phones (including bracketed mobiles/landlines and
 *   `+84`), emails, CCCD/CMND, bank account numbers, URLs, and internal jargon
 *   from `campaignTitle` BEFORE truncation, and fail-closes so
 *   `detectTextPiiKinds(item.reply)` is ALWAYS `[]` on every template.
 * - Zero bank account numbers, zero owner PII, and zero private financial
 *   totals are required or emitted (`#264` co-organizer safe).
 */

export const ORGANIZER_FAQ_REPLY_CANONICAL_ORIGIN = "https://give.vn"
export const ORGANIZER_FAQ_REPLY_CHECKER_URL = "https://give.vn/kiem-tra"
export const ORGANIZER_FAQ_REPLY_TITLE_MAX = 90
export const ORGANIZER_FAQ_REPLY_SLUG_MAX = 80

export const ORGANIZER_FAQ_REPLY_ELIGIBLE_STATUSES: readonly CampaignStatus[] = [
  "live",
  "settling",
  "succeeded",
  "closed",
] as const

export type OrganizerFaqReplyId = "no-middleman" | "public-statement" | "missing-reference" | "disbursement-proof"

export interface OrganizerFaqReplyItem {
  readonly id: OrganizerFaqReplyId
  readonly question: string
  readonly reply: string
}

export interface OrganizerFaqReplyKitInput {
  readonly slug: string | null | undefined
  readonly campaignTitle?: string | null
  readonly campaignType?: CampaignType
  readonly status?: CampaignStatus
  readonly origin?: string | null
}

export interface OrganizerFaqReplyKit {
  readonly slug: string
  readonly campaignTitle: string
  readonly origin: string
  readonly campaignUrl: string
  readonly statementUrl: string
  readonly checkerUrl: string
  readonly items: readonly OrganizerFaqReplyItem[]
}

const SUBDOMAIN_LABEL_RE = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/
const ZERO_WIDTH_AND_BIDI_RE =
  /[\u00ad\u034f\u061c\u115f\u1160\u17b4\u17b5\u180e\u200b-\u200f\u202a-\u202e\u2060-\u206f\ufeff]/g

const URL_RE = /https?:\/\/[^\s<>"')\]}]+/gi
const EMAIL_RE = /(?<![A-Za-z0-9._%+-])[A-Za-z0-9._%+-]+@(?:[A-Za-z0-9-]+\.)+[A-Za-z]{2,}/g
const MAILTO_EMAIL_RE = /\bmailto:\s*[A-Za-z0-9._%+-]+@(?:[A-Za-z0-9-]+\.)+[A-Za-z]{2,}/gi
const ANGLE_EMAIL_RE = /<\s*[A-Za-z0-9._%+-]+@(?:[A-Za-z0-9-]+\.)+[A-Za-z]{2,}\s*>/gi

// Covers parenthesized and square-bracketed VN mobiles/landlines, e.g.
// "(090) 123 4567", "(0901) 234 567", "[090] 123-4567", "(+84 90) 123 4567",
// "(+84) 901 234 567", "(84) 0901 234 567", "(024) 3812 3456".
const BRACKETED_VN_PHONE_RE =
  /(?:\(\s*(?:\+?84[\s.-]?0?|0)[235789]\d{0,3}\s*\)|\[\s*(?:\+?84[\s.-]?0?|0)[235789]\d{0,3}\s*\])[\s.-]?\d(?:[\s.-]?\d){5,8}/g
const BRACKETED_INTL_VN_PHONE_RE = /(?:\(\s*\+?84\s*\)|\[\s*\+?84\s*\])[\s.-]?0?[235789]\d?(?:[\s.-]?\d){7,8}/g
const VN_PHONE_RE =
  /(?<![A-Za-z0-9*]|\d\.)(?:\+?84[\s.-]?0?|0)(?:[35789][\s.-]?\d(?:[\s.-]?\d){7}|2\d(?:[\s.-]?\d){8})(?![A-Za-z0-9]|\.\d)/g
const GROUPED_ANY_DIGITS_RE = /\d+(?:[\s.-]\d+)+/g
const ANY_8_PLUS_DIGITS_RE = /\d{8,}/g
const SLUG_8_PLUS_DIGITS_RE = /\d{8,}/
const SLUG_GROUPED_DIGITS_RE = /(?:^|-)(\d+(?:-\d+)+)(?=-|$)/g

const YEAR_RANGE_RE = /^(?:19|20)\d{2}[\s\u2013-](?:19|20)\d{2}$/
const FORMATTED_DATE_RE = /^(?:\d{1,2}[.-]\d{1,2}[.-](?:19|20)\d{2}|(?:19|20)\d{2}[.-]\d{1,2}[.-]\d{1,2})$/
const FORMATTED_VND_DOTS_RE = /^[1-9]\d{0,2}(?:\.\d{3}){2,}$/

const PII_LABEL_CORE =
  "(?:số\\s+tài\\s+khoản|so\\s+tai\\s+khoan|tài\\s+khoản|tai\\s+khoan|STK|số\\s*TK|so\\s*TK|TK|ACC|CCCD|CMND|SĐT|SDT|ĐTDĐ|DTDD|ĐT|DT|TEL|PHONE|Hotline|Zalo|LH|Liên\\s+hệ|Email|Mail|mailto|VCB|Vietcombank|TCB|Techcombank|BIDV|MB\\s*Bank|ACB|VPBank|TPBank|VietinBank|Agribank|Sacombank)"
const LABELED_DIGITS_RE = new RegExp(
  `(?<![\\p{L}0-9])${PII_LABEL_CORE}(?:\\s*[:#.\\-=])?\\s*(?:\\+?\\d(?:[\\s.-]?\\d){7,})(?![A-Za-z0-9]|\\.\\d)`,
  "giu"
)
const LABELED_REDACTED_TOKEN_RE = new RegExp(
  `(?<![\\p{L}0-9])${PII_LABEL_CORE}(?:\\s*[:#.\\-=])?\\s*\\[đã ẩn\\]`,
  "giu"
)
const REDACTION_TOKEN_RE = /\[đã ẩn\]/g
const EMPTY_BRACKETS_RE = /\(\s*[:.,\-\u2013\u2014·|/]*\s*\)|\[\s*[:.,\-\u2013\u2014·|/]*\s*\]/g

// Scrubs banned internal/vendor jargon if it accidentally appears in a campaign title.
const INTERNAL_JARGON_REPLACEMENTS: readonly [RegExp, string][] = [
  [/\b(?:NAPAS|DOSafe|Tingee|PayOS|Supabase|Vercel)\b/gi, " "],
  [/\bDOS\s*Claw\b/gi, " "],
  [/\bDOS\.Me\b/gi, " "],
  [/\bgemini-[a-z0-9.-]+/gi, " "],
  [/0%\s*giữ\s*(?:hộ\s*)?tiền/gi, " "],
]

function stripControlChars(raw: string): string {
  let out = ""
  for (let i = 0; i < raw.length; i += 1) {
    const code = raw.charCodeAt(i)
    if (code === 0x09 || code === 0x0a || code === 0x0d) {
      out += " "
      continue
    }
    if (code <= 0x1f || code === 0x7f) continue
    out += raw[i]
  }
  return out.replace(/\s+/g, " ").trim()
}

function cleanDanglingPunctuation(raw: string): string {
  return raw
    .replace(EMPTY_BRACKETS_RE, " ")
    .replace(/\s+([,.;:!?])/g, "$1")
    .replace(/\s{2,}/g, " ")
    .replace(/^[\s\-\u2013\u2014·|,:;]+|[\s\-\u2013\u2014·|,:;]+$/g, "")
    .trim()
}

function hasPiiDigitSequenceInSlug(slug: string): boolean {
  if (SLUG_8_PLUS_DIGITS_RE.test(slug)) return true
  const groupedRe = new RegExp(SLUG_GROUPED_DIGITS_RE.source, SLUG_GROUPED_DIGITS_RE.flags)
  for (const match of slug.matchAll(groupedRe)) {
    const run = match[1]
    if (!run) continue
    if (YEAR_RANGE_RE.test(run) || FORMATTED_DATE_RE.test(run)) continue
    if (run.replace(/\D/g, "").length >= 8) return true
  }
  return false
}

function isNumericPiiSubdomain(subPart: string): boolean {
  // Any subdomain whose combined digits reach 8+ (e.g. "0901234567", "090-123-4567",
  // "090.123.4567", "19034567890123", "sub-001203045678") is rejected so numeric
  // PII-like hostnames can never enter donor replies.
  if (subPart.replace(/\D/g, "").length >= 8) return true
  return detectTextPiiKinds(`https://${subPart}.give.vn`).length > 0
}

/**
 * Sanitizes an origin strictly to `https://give.vn` (canonicalizing
 * `https://www.give.vn`) or a non-PII `https://<subdomain>.give.vn`. Rejects
 * non-HTTPS, credentials, custom ports, localhost, Vercel preview aliases,
 * numeric PII-like subdomains, malformed values, and third-party hosts.
 */
export function sanitizeFaqReplyOrigin(origin?: string | null): string {
  if (typeof origin !== "string") return ORGANIZER_FAQ_REPLY_CANONICAL_ORIGIN
  const candidate = origin.trim()
  if (!candidate) return ORGANIZER_FAQ_REPLY_CANONICAL_ORIGIN
  try {
    const parsed = new URL(candidate)
    if (parsed.protocol !== "https:") return ORGANIZER_FAQ_REPLY_CANONICAL_ORIGIN
    if (parsed.username !== "" || parsed.password !== "" || parsed.port !== "") {
      return ORGANIZER_FAQ_REPLY_CANONICAL_ORIGIN
    }
    const host = parsed.hostname.toLowerCase()
    if (host === "give.vn" || host === "www.give.vn") {
      return ORGANIZER_FAQ_REPLY_CANONICAL_ORIGIN
    }
    if (host.endsWith(".give.vn")) {
      const subPart = host.slice(0, -".give.vn".length)
      const subLabels = subPart.split(".")
      if (
        subLabels.length > 0 &&
        subLabels.every((label) => SUBDOMAIN_LABEL_RE.test(label)) &&
        !isNumericPiiSubdomain(subPart)
      ) {
        return `https://${host}`
      }
    }
    return ORGANIZER_FAQ_REPLY_CANONICAL_ORIGIN
  } catch {
    return ORGANIZER_FAQ_REPLY_CANONICAL_ORIGIN
  }
}

/**
 * Validates a public campaign slug strictly (`^[a-z0-9]+(-[a-z0-9]+)*$`,
 * <= 80 chars, zero embedded Decree 13 PII digit sequences). Returns `null`
 * when missing, malformed, or PII-like.
 */
export function sanitizeFaqReplySlug(slug: string | null | undefined): string | null {
  if (typeof slug !== "string") return null
  if (slug.length === 0 || slug.length > ORGANIZER_FAQ_REPLY_SLUG_MAX) return null
  if (!SLUG_PATTERN.test(slug)) return null
  if (hasPiiDigitSequenceInSlug(slug)) return null
  const probeCampaignUrl = `${ORGANIZER_FAQ_REPLY_CANONICAL_ORIGIN}/chien-dich/${slug}`
  const probeStatementUrl = `${probeCampaignUrl}/sao-ke`
  if (
    detectTextPiiKinds(slug).length > 0 ||
    detectTextPiiKinds(probeCampaignUrl).length > 0 ||
    detectTextPiiKinds(probeStatementUrl).length > 0
  ) {
    return null
  }
  return slug
}

/**
 * Visibility gate for the Organizer Donor FAQ Reply Kit on
 * `/quan-ly/chien-dich/[id]`, consistent with v104E (`OrganizerSocialDigestCard`):
 * shown only on public live/settling/succeeded/closed campaigns with a safe slug.
 */
export function isOrganizerFaqReplyEligible(status: CampaignStatus, slug: string | null | undefined): boolean {
  if (!ORGANIZER_FAQ_REPLY_ELIGIBLE_STATUSES.includes(status)) return false
  return sanitizeFaqReplySlug(slug) !== null
}

function redactGroupedPiiDigits(text: string): string {
  return text.replace(GROUPED_ANY_DIGITS_RE, (match) => {
    if (YEAR_RANGE_RE.test(match) || FORMATTED_DATE_RE.test(match) || FORMATTED_VND_DOTS_RE.test(match)) {
      return match
    }
    const digits = match.replace(/\D/g, "")
    if (digits.length >= 8) {
      return " [đã ẩn] "
    }
    return match
  })
}

/**
 * Scrubs accidental Decree 13 PII (including bracketed mobiles/landlines,
 * zero-width-obfuscated digits, emails, CCCD/CMND, bank accounts), raw URLs,
 * and internal vendor jargon from `campaignTitle` BEFORE truncating to
 * `ORGANIZER_FAQ_REPLY_TITLE_MAX`. Fails closed to `""` on any residual PII.
 */
export function scrubFaqReplyCampaignTitle(rawTitle?: string | null): string {
  if (typeof rawTitle !== "string") return ""

  // Strip zero-width & invisible/bidi chars BEFORE any regex matching so
  // obfuscated sequences like "090\u200b123\u200b4567" collapse and get scrubbed.
  const withoutInvisible = rawTitle.normalize("NFC").replace(ZERO_WIDTH_AND_BIDI_RE, "").slice(0, 500)
  let cleaned = stripControlChars(withoutInvisible)
  if (!cleaned) return ""

  if (cleaned.includes("://")) {
    cleaned = cleaned.replace(URL_RE, " ")
  }
  if (cleaned.includes("@")) {
    cleaned = cleaned
      .replace(ANGLE_EMAIL_RE, " [đã ẩn] ")
      .replace(MAILTO_EMAIL_RE, " [đã ẩn] ")
      .replace(EMAIL_RE, " [đã ẩn] ")
  }

  cleaned = cleaned
    .replace(BRACKETED_VN_PHONE_RE, " [đã ẩn] ")
    .replace(BRACKETED_INTL_VN_PHONE_RE, " [đã ẩn] ")
    .replace(LABELED_DIGITS_RE, " [đã ẩn] ")
    .replace(VN_PHONE_RE, " [đã ẩn] ")
  cleaned = redactGroupedPiiDigits(cleaned)
    .replace(ANY_8_PLUS_DIGITS_RE, " [đã ẩn] ")
    .replace(LABELED_REDACTED_TOKEN_RE, " ")
    .replace(REDACTION_TOKEN_RE, " ")

  for (const [pattern, replacement] of INTERNAL_JARGON_REPLACEMENTS) {
    cleaned = cleaned.replace(pattern, replacement)
  }

  // Strip double quotes so title embeds cleanly inside quoted Vietnamese copy.
  cleaned = cleanDanglingPunctuation(cleaned.replace(/["“”]/g, ""))

  if (cleaned && detectTextPiiKinds(cleaned).length > 0) {
    cleaned = cleanDanglingPunctuation(
      cleaned
        .replace(/[^\s@]+@[^\s@]+/g, " [đã ẩn] ")
        .replace(/\d(?:[\s.-]?\d){7,}/g, " [đã ẩn] ")
        .replace(LABELED_REDACTED_TOKEN_RE, " ")
        .replace(REDACTION_TOKEN_RE, " ")
    )
    if (cleaned && detectTextPiiKinds(cleaned).length > 0) {
      return ""
    }
  }

  // Truncate ONLY after all PII scrubbing has completed.
  cleaned = cleanDanglingPunctuation(truncateCodePoints(cleaned, ORGANIZER_FAQ_REPLY_TITLE_MAX))
  if (cleaned && detectTextPiiKinds(cleaned).length > 0) {
    return ""
  }

  return cleaned
}

function buildTemplates(
  noun: string,
  subjectPhrase: string,
  campaignUrl: string,
  statementUrl: string,
  checkerUrl: string
): readonly OrganizerFaqReplyItem[] {
  return [
    {
      id: "no-middleman",
      question: "Tiền ủng hộ có qua trung gian không?",
      reply:
        `Dạ không qua trung gian ạ. Mọi khoản ủng hộ cho ${subjectPhrase} đều đi thẳng vào tài khoản riêng của ${noun} — ` +
        `Give.vn thu 0% phí nền tảng và không giữ tiền. ` +
        `Anh/chị xem chi tiết tại ${campaignUrl} hoặc tự kiểm tra độ tin cậy tại ${checkerUrl} nhé.`,
    },
    {
      id: "public-statement",
      question: "Xem sao kê thu chi công khai ở đâu?",
      reply:
        `Anh/chị xem toàn bộ sao kê thu – chi công khai của ${subjectPhrase} trực tiếp tại đây ạ: ${statementUrl}. ` +
        `Mọi khoản vào và khoản ra đều hiển thị minh bạch để cộng đồng tự đối chiếu bất cứ lúc nào ` +
        `(có thể kiểm tra thêm tại ${checkerUrl}).`,
    },
    {
      id: "missing-reference",
      question: "Chuyển khoản quên ghi mã tham chiếu thì sao?",
      reply:
        `Anh/chị yên tâm nhé, khoản chuyển vẫn vào đúng tài khoản ${noun} và hiển thị trên sao kê công khai tại ${statementUrl}. ` +
        `Để ban tổ chức đối chiếu giao dịch và cập nhật đúng ghi nhận, anh/chị nhắn riêng giờ chuyển và số tiền cho ban tổ chức — ` +
        `lưu ý không đăng ảnh biên lai có số điện thoại hay số CCCD ở phần bình luận công khai ạ.`,
    },
    {
      id: "disbursement-proof",
      question: "Khi nào giải ngân và xem chứng từ ở đâu?",
      reply:
        `Mọi đợt giải ngân của ${subjectPhrase} đều được cập nhật công khai kèm chứng từ trên trang ${noun} (${campaignUrl}) ` +
        `và mục sao kê thu – chi (${statementUrl}). ` +
        `Anh/chị có thể theo dõi từng đợt chi và tự kiểm tra minh bạch tại ${checkerUrl} bất cứ lúc nào ạ.`,
    },
  ] as const
}

/**
 * Builds the 4 crisp, plain-Vietnamese, Decree-13-zero-PII 1-click reply
 * templates pre-filled with the campaign's canonical public links, or returns
 * `null` when the slug is missing/invalid or `status` is ineligible.
 */
export function buildOrganizerFaqReplyKit(input: OrganizerFaqReplyKitInput): OrganizerFaqReplyKit | null {
  if (input.status !== undefined && !ORGANIZER_FAQ_REPLY_ELIGIBLE_STATUSES.includes(input.status)) {
    return null
  }

  const slug = sanitizeFaqReplySlug(input.slug)
  if (!slug) return null

  const origin = sanitizeFaqReplyOrigin(input.origin)
  const campaignTitle = scrubFaqReplyCampaignTitle(input.campaignTitle)
  const noun = input.campaignType === "back" ? "dự án" : "chiến dịch"
  const campaignUrl = `${origin}/chien-dich/${encodeURIComponent(slug)}`
  const statementUrl = `${campaignUrl}/sao-ke`
  const checkerUrl = ORGANIZER_FAQ_REPLY_CHECKER_URL

  const subjectWithTitle = campaignTitle ? `${noun} “${campaignTitle}”` : `${noun} này`
  const itemsWithTitle = buildTemplates(noun, subjectWithTitle, campaignUrl, statementUrl, checkerUrl)

  // Fail-closed Decree 13 verification on every rendered template.
  const hasResidualPii = itemsWithTitle.some((item) => detectTextPiiKinds(item.reply).length > 0)
  const items = hasResidualPii
    ? buildTemplates(noun, `${noun} này`, campaignUrl, statementUrl, checkerUrl)
    : itemsWithTitle

  if (items.some((item) => detectTextPiiKinds(item.reply).length > 0)) {
    return null
  }

  return {
    slug,
    campaignTitle: hasResidualPii ? "" : campaignTitle,
    origin,
    campaignUrl,
    statementUrl,
    checkerUrl,
    items,
  }
}
