import type { CampaignType } from "./campaigns"
import { scrubCampaignTitleForShare } from "./donor-share-caption"
import { formatVnd, progressPercent } from "./format"
import {
  CANONICAL_GIVE_SHARE_ORIGIN,
  GV_DEMO_CODE_RE,
  GV_RECEIPT_CODE_RE,
  containsGvCode,
  sanitizeGiveShareOrigin,
} from "./give-share-origin"
import { BRACKETED_VN_MOBILE_RE, INVISIBLE_CHARS_RE, detectTextPiiKinds, isLikelyVnIntlPhoneDigits } from "./pii-guard"
import { SLUG_PATTERN } from "./slug"
import { truncateCodePoints } from "./viral-sharing"

/**
 * Pure, client-safe builder for 1-click Zalo / Facebook campaign invite
 * captions on public live campaigns and interactive demos (Give v108C,
 * DOS/Give#1470).
 *
 * Security, Decree 13/2023 zero-PII & zero-spend invariants:
 * - 100% browser-local & SSR-safe: zero server-only, Node, Supabase, or AI SDK
 *   imports; zero network calls; $0 Vercel AI Gateway spend.
 * - Type-system boundary: accepts ONLY public campaign metadata (`title`,
 *   `slug`, `campaignType`, `isDemo`, `goalVnd`, `raisedVnd`, `showProgress`,
 *   `origin`). Donor PII, bank accounts, organizer contact info, and `GV…` receipt codes cannot
 *   be passed.
 * - Strict origin allowlisting: accepts only `https://give.vn` (canonicalizing
 *   `www.give.vn`) and valid non-PII, non-`GV` `https://<subdomain>.give.vn`
 *   origins without credentials or custom ports; falls back to `https://give.vn`.
 * - Strict slug validation: accepts only lowercase `SLUG_PATTERN` slugs (<= 80
 *   chars) without embedded Decree 13 PII digit sequences or `GV…` codes,
 *   returning `null` (fail-closed) when missing or invalid.
 * - Decree 13 zero-PII scrubbing: normalizes NFKC, strips invisible/bidi/control
 *   chars, quotes, URLs, internal vendor jargon, emoji-bridged digits, labeled/
 *   grouped/typographic-dash phones/CCCD/bank accounts, and `GV…` codes (also
 *   running `scrubCampaignTitleForShare` + `@/lib/pii-guard`), and verifies
 *   `detectTextPiiKinds(caption) === []` and zero `GV…` codes before returning.
 * - Honest copy: distinguishes `give` (direct community charity) vs `back`
 *   (all-or-nothing reward crowdfunding) and clearly labels interactive demos
 *   with `(Dự án mẫu tham khảo)` linking to `/trai-nghiem/[slug]` so nobody
 *   mistakes a demo for a live fundraising appeal.
 */

export const CAMPAIGN_SHARE_CAPTION_CANONICAL_ORIGIN = CANONICAL_GIVE_SHARE_ORIGIN
export const CAMPAIGN_SHARE_CAPTION_VERIFY_LINE = "Kiểm tra độ tin cậy tại give.vn/kiem-tra"
export const CAMPAIGN_SHARE_CAPTION_COPY_LABEL = "Chép lời mời Zalo / FB"
export const CAMPAIGN_SHARE_CAPTION_TOAST_LABEL = "lời mời gửi Zalo / Facebook"
export const CAMPAIGN_SHARE_CAPTION_TITLE_MAX = 120
export const CAMPAIGN_SHARE_CAPTION_SLUG_MAX = 80

const MAX_RAW_TITLE_CHARS = 2000
const MAX_SAFE_VND = 1_000_000_000_000_000

const EXTRA_INVISIBLE_FILLERS_RE = /[\u115f\u1160\u17b4\u17b5\u2065\u206a-\u206f]/g

// Internal sentinel (stripped from user input by stripControlChars before scrubbing)
// so crafted text cannot reconstruct a visible redaction marker.
const REDACT_SENTINEL = "\u0000"
const REDACT_SENTINEL_RE = /\u0000/g

const URL_RE = /https?:\/\/[^\s<>"')\]}]+/gi
const ANGLE_EMAIL_RE = /<\s*[^\s@<>]+@[^\s@<>]+\.[^\s@<>]{2,}\s*>/g
const MAILTO_EMAIL_RE = /\bmailto:\s*[^\s@<>()[\],;:"']+@[^\s@<>()[\],;:"']+\.[^\s@<>()[\],;:"']{2,}/gi
const UNICODE_EMAIL_RE = /(?<![^\s<>()[\],;:"'])[^\s@<>()[\],;:"']+@[^\s@<>()[\],;:"']+\.[^\s@<>()[\],;:"']{2,}/g

// Disjoint digit vs separator classes guarantee linear-time matching across
// parenthesized/bracketed phones, typographic dashes, slashes, underscores,
// middots, commas, and emoji-bridged digit sequences.
const DIGIT_EMOJI_CLUSTER_RE = /(?<!\d)\d+(?:[\p{Extended_Pictographic}\p{Emoji_Modifier}\ufe0f\u200d]+\d+)+/gu
// 8+ digits spread over keycaps, emojis, spaces, or dashes (`0️⃣9️⃣1️⃣…`, `0912 🌱 345 678`).
// Only used on titles that already failed `detectTextPiiKinds`.
const SPREAD_EMOJI_DIGITS_RE =
  /\+?\d(?:[\p{Extended_Pictographic}\p{Emoji_Modifier}\ufe0f\u200d\u20e3 .\-\u2010-\u2015\u2212]*\d){7,}(?:\ufe0f*\u20e3)?/gu
const EMOJI_OR_KEYCAP_RE = /[\p{Extended_Pictographic}\u20e3]/u
const FLEX_GROUPED_DIGITS_RE = /(?:[(\[]\s*)?\+?\d+(?:[\s./_,·\-\u2010-\u2015\u2212()[\]]{1,4}\d+)+(?:\s*[)\]])?/g
const BRACKETED_VN_PHONE_RE =
  /(?:(?<!\d)(?<!\d\s)[(\[]\s*(?:\+?84[\s.\-\u2010-\u2015\u2212]?0?|0)[235789]\d{0,3}\s*[)\]][\s.\-\u2010-\u2015\u2212()[\]]*\d(?:[\s.\-\u2010-\u2015\u2212]?\d){4,8}|(?<![A-Za-z0-9*]|\d\.)(?:\+?84[\s.\-\u2010-\u2015\u2212]?0?|0)[235789]\d{0,2}\s*[(\[]\s*\d{2,4}\s*[)\]][\s.\-\u2010-\u2015\u2212()[\]]*\d(?:[\s.\-\u2010-\u2015\u2212]?\d){3,7})/g
const VN_PHONE_RE =
  /(?<![A-Za-z0-9*]|\d\.)(?:\+?84[\s.\-\u2010-\u2015\u2212]?0?|0)(?:[35789][\s.\-\u2010-\u2015\u2212]?\d(?:[\s.\-\u2010-\u2015\u2212]?\d){7}|2\d(?:[\s.\-\u2010-\u2015\u2212]?\d){8})(?![A-Za-z0-9]|\.\d)/g
const ANY_8_PLUS_DIGITS_RE = /\d{8,}/g

const SLUG_8_PLUS_DIGITS_RE = /\d{8,}/
const SLUG_GROUPED_DIGITS_RE = /\d+(?:-\d+)+/g
const SLUG_COUNT_OPT_SRC = "(?:-(?:[1-9]\\d{0,2}-\\d{3}|[1-9]\\d{0,4}))?"
const SLUG_DAY_MONTH_PART_SRC = "(?:0?[1-9]|[12]\\d|3[01])-(?:0?[1-9]|1[0-2])"
const SLUG_BENIGN_DAY_MONTH_RANGE_RE = new RegExp(
  `(?<=^|[a-z]-)${SLUG_DAY_MONTH_PART_SRC}-${SLUG_DAY_MONTH_PART_SRC}(?:-[a-z0-9]{5}$|(?=$|-[a-z]))`,
  "g"
)
const SLUG_BENIGN_MONTH_YEAR_RANGE_RE = new RegExp(
  `(?<=^|[a-z]-)(?:0?[1-9]|1[0-2])-20\\d{2}-(?:0?[1-9]|1[0-2])-20\\d{2}${SLUG_COUNT_OPT_SRC}(?=$|-[a-z])`,
  "g"
)
const SLUG_BENIGN_20XX_YEAR_RANGE_RE = new RegExp(
  `(?<=^|[a-z]-)(?:[1-9]\\d?-)?20\\d{2}-20\\d{2}${SLUG_COUNT_OPT_SRC}(?=$|-[a-z])`,
  "g"
)
const SLUG_BENIGN_YEAR_RANGE_RE = /(?<=^|[a-z]-)(?:19|20)\d{2}-(?:19|20)\d{2}(?=$|-[a-z])/g
const SLUG_QUANTITY_UNIT_WORDS_SRC =
  "suat|phan|goi|bo|em|ho|nguoi|chiec|cay|lop|truong|can|cuon|thung|trieu|ty|qua|bua|com|ao|sach|xe|nha|cau|be|chau|tre|gia|dinh|ban|lang|xa|thon|hoc|sinh|vien|tui|hop|kg|lit|met"
const SLUG_BASE36_SUFFIX_SRC = "-(?=[a-z0-9]*[a-z])[a-z0-9]{5}$"
const SLUG_DATE_PART_SRC =
  "(?:(?:0?[1-9]|[12]\\d|3[01])-(?:0?[1-9]|1[0-2])-(?:19|20)\\d{2}|(?:19|20)\\d{2}-(?:0?[1-9]|1[0-2])-(?:0?[1-9]|[12]\\d|3[01]))"
const SLUG_DATE_20XX_PART_SRC =
  "(?:(?:0?[1-9]|[12]\\d|3[01])-(?:0?[1-9]|1[0-2])-20\\d{2}|20\\d{2}-(?:0?[1-9]|1[0-2])-(?:0?[1-9]|[12]\\d|3[01]))"
const SLUG_BENIGN_ORDINAL_DATE_RANGE_RE = new RegExp(
  `(?<=^|-)(?:dot|lan|ky|khoa)-[1-9]\\d?-${SLUG_DATE_20XX_PART_SRC}-${SLUG_DATE_20XX_PART_SRC}(?:${SLUG_BASE36_SUFFIX_SRC}|(?=$|-[a-z]))`,
  "g"
)
const SLUG_BENIGN_DATE_RANGE_RE = new RegExp(
  `(?<=^|[a-z]-)${SLUG_DATE_PART_SRC}-${SLUG_DATE_PART_SRC}(?:-(?:[1-9]\\d{0,2}-\\d{3}|[1-9]\\d{0,4})(?=-(?:${SLUG_QUANTITY_UNIT_WORDS_SRC})(?:-|$))|${SLUG_BASE36_SUFFIX_SRC}|(?=$|-[a-z]))`,
  "g"
)
const SLUG_BENIGN_DATE_WITH_COUNT_RE = new RegExp(
  `(?<=^|[a-z]-)${SLUG_DATE_20XX_PART_SRC}-(?:[1-9]\\d{0,2}-\\d{3}|[1-9]\\d{0,4})(?=-(?:${SLUG_QUANTITY_UNIT_WORDS_SRC})(?:-|$))`,
  "g"
)
const SLUG_BENIGN_DATE_RE = new RegExp(
  `(?<=^|[a-z]-)${SLUG_DATE_PART_SRC}(?:${SLUG_BASE36_SUFFIX_SRC}|(?=$|-[a-z]))`,
  "g"
)
const SLUG_BENIGN_VND_ROUND_RE = /(?<=^|-)[1-9]\d{0,2}(?:-000){2,}(?:d|vnd|dong)?(?=-|$)/g
const SLUG_BENIGN_VND_CURRENCY_RE = /(?<=^|-)[1-9]\d{0,2}(?:-\d{3})+-000-?(?:d|vnd|dong)(?=-|$)/g
// Only shield round million-VND multiples (ending in 000000) with explicit vnd or terminal -dong/-d
// so arbitrary 8–12 digit bank accounts before Vietnamese words like `-dong-bao` / `-d-abc12` are never shielded.
const SLUG_UNFORMATTED_VND_RE = /(?<=^|-)([1-9]\d{1,5}000000)(?:-?vnd(?=-|$)|-(?:dong|d)$)/g
const SLUG_PII_DISQUALIFYING_PREFIX_RE =
  /(?:^|-)(?:so-tai-khoan|tai-khoan|so-tk|sotk|stk|tk|acc|cccd|cmnd|sdt|dtdd|dt|tel|phone|hotline|zalo|lien-he|lh|vcb|vietcombank|tcb|techcombank|bidv|mb-bank|mbbank|mb|acb|vpbank|tpbank|vietinbank|agribank|sacombank)-$/
const SLUG_BENIGN_YEAR_COUNT_RE =
  /(?<=^|[a-z]-)(?:(?:(?:0?[1-9]|1[0-2])-)?20\d{2}-(?:[1-9]\d{0,2}-\d{3}|[1-9]\d{0,4})|(?:[1-9]\d{0,2}-\d{3}|[1-9]\d{0,4})-(?:(?:0?[1-9]|1[0-2])-)?20\d{2})(?=$|-[a-z])/g
const SLUG_TRAILING_YEAR_SUFFIX_RE = /(?<=^|-)20\d{2}-(?=[a-z0-9]*[a-z])[a-z0-9]{5}$/

const UNLABELED_CURRENCY_AMOUNT_RE =
  /(?<![\p{L}0-9.,/+])(?<![\p{L}0-9]-)([1-9]\d{8,11})[ \t]*(?:₫|(?:đồng|vn[dđ]|đ)(?![\p{L}0-9]))/giu

const DATE_PART_SRC =
  "(?:(?:0?[1-9]|[12]\\d|3[01])[./-](?:0?[1-9]|1[0-2])[./-](?:19|20)\\d{2}|(?:19|20)\\d{2}[./-](?:0?[1-9]|1[0-2])[./-](?:0?[1-9]|[12]\\d|3[01]))"
const DAY_MONTH_PART_SRC = "(?:0?[1-9]|[12]\\d|3[01])[./-](?:0?[1-9]|1[0-2])"
const MONTH_YEAR_PART_SRC = "(?:0?[1-9]|1[0-2])[./-](?:19|20)\\d{2}"
const DASH_SEP_SRC = "[\\-\\u2010-\\u2015\\u2212]"
const YEAR_RANGE_20XX_SRC = `20\\d{2}\\s*[/\\-\\u2010-\\u2015\\u2212]\\s*20\\d{2}`
const BENIGN_TITLE_TOKEN_PATTERNS: readonly RegExp[] = [
  new RegExp(`(?<![\\d./-])${DATE_PART_SRC}\\s*${DASH_SEP_SRC}\\s*${DATE_PART_SRC}(?![\\d./-])`, "g"),
  new RegExp(`(?<![\\d./-])${MONTH_YEAR_PART_SRC}\\s*${DASH_SEP_SRC}\\s*${MONTH_YEAR_PART_SRC}(?![\\d./-])`, "g"),
  new RegExp(`(?<![\\d./-])${DATE_PART_SRC}(?![\\d./-])`, "g"),
  new RegExp(
    `(?<!\\d\\s)(?<![\\d./-])${DAY_MONTH_PART_SRC}\\s*${DASH_SEP_SRC}\\s*${DAY_MONTH_PART_SRC}(?![\\d./-])(?!\\s\\d)`,
    "g"
  ),
  new RegExp(`(?<!\\d\\s)(?<![\\d./-])${YEAR_RANGE_20XX_SRC}(?![\\d./-])(?!\\s\\d)`, "g"),
  new RegExp(
    `(?<!\\d\\s)(?<![\\d./-])(?:19|20)\\d{2}\\s*${DASH_SEP_SRC}\\s*(?:19|20)\\d{2}(?![\\d./-])(?!\\s\\d)`,
    "g"
  ),
  /(?<![\d.,])(?:[1-9]\d{0,2}(?:\.\d{3}){2,}|[1-9]\d{0,2}(?:,\d{3}){2,})(?![\d.,])/g,
]
const PROTECTED_PLACEHOLDER_RE = /\u0001(\d+)\u0002/g
const CURRENCY_PLACEHOLDER_RE = /\u0003(\d+)\u0004/g
const YEAR_OR_MONTH_20XX_SRC = "(?:(?:0?[1-9]|1[0-2])/)?20\\d{2}"
const COUNT_OR_THOUSANDS_SRC = "(?:[1-9]\\d{0,2}[.,]\\d{3}|[1-9]\\d{0,4})"
const COUNT_SEP_SRC = "[\\s\\-\\u2010-\\u2015\\u2212()\\[\\]]{1,4}"
const BENIGN_YEAR_COUNT_MATCH_RE = new RegExp(
  `^[(\\[\\s]*(?:${YEAR_RANGE_20XX_SRC}${COUNT_SEP_SRC}${COUNT_OR_THOUSANDS_SRC}|${COUNT_OR_THOUSANDS_SRC}${COUNT_SEP_SRC}${YEAR_RANGE_20XX_SRC}|${YEAR_OR_MONTH_20XX_SRC}${COUNT_SEP_SRC}${COUNT_OR_THOUSANDS_SRC}|${COUNT_OR_THOUSANDS_SRC}${COUNT_SEP_SRC}${YEAR_OR_MONTH_20XX_SRC}|[1-9]\\d?${COUNT_SEP_SRC}${YEAR_RANGE_20XX_SRC})[)\\]\\s]*$`
)

const PII_LABEL_CORE =
  "(?:số\\s+tài\\s+khoản|so\\s+tai\\s+khoan|tài\\s+khoản|tai\\s+khoan|STK|số\\s*TK|so\\s*TK|TK|ACC|CCCD|CMND|SĐT|SDT|ĐTDĐ|DTDD|ĐT|DT|TEL|PHONE|Hotline|Zalo|LH|Liên\\s+hệ|Email|Mail|mailto|VCB|Vietcombank|TCB|Techcombank|BIDV|MB\\s*Bank|ACB|VPBank|TPBank|VietinBank|Agribank|Sacombank)"
const LABELED_DIGITS_RE = new RegExp(
  `(?<![\\p{L}0-9])${PII_LABEL_CORE}(?:\\s*[:#.\\-=])?\\s*(?:\\+?\\d(?:[\\s./_,·\\-\\u2010-\\u2015\\u2212()\\[\\]]{0,4}\\d){7,})(?![A-Za-z0-9]|\\.\\d)`,
  "giu"
)
const LABELED_SENTINEL_RE = new RegExp(
  `(?<![\\p{L}0-9])${PII_LABEL_CORE}(?:\\s*[:#.\\-=])?\\s*${REDACT_SENTINEL}`,
  "giu"
)
const CURRENCY_DISQUALIFYING_PREFIX_RE = new RegExp(
  `(?<![\\p{L}0-9])(?:${PII_LABEL_CORE}|ngân\\s+hàng|ngan\\s+hang|MB)[\\s,:#.\\-=]{0,4}$|(?:^|[^\\p{L}0-9/:])(?:0\\d{2,5}|\\+?84)\\s*[)\\]]?[\\s.-]{1,4}$`,
  "iu"
)

const DEMO_TITLE_SUFFIX_RE = /\s*\(Dự án mẫu(?:\s+tham khảo)?\)\s*$/iu
const EMPTY_BRACKETS_RE = /[([\uFF08]\s*[:.,\-\u2013\u2014·|/]*\s*[)\]\uFF09]/g
const LITERAL_REDACTED_TOKEN_RE = /\[\s*đã\s+ẩn\s*\]/giu

// Scrubs unambiguous internal/vendor names if accidentally placed in a title,
// without touching legitimate ordinary Vietnamese words like "4 lớp học" or "Quỹ Bé BIN".
const INTERNAL_JARGON_REPLACEMENTS: readonly [RegExp, string][] = [
  [/\b(?:NAPAS|DOSafe|Tingee|PayOS|Supabase|Vercel|Prisma|GraphQL)\b/gi, " "],
  [/\bDOS\s*Claw\b/gi, " "],
  [/\bDOS\.Me\b/gi, " "],
  [/\bgemini-[a-z0-9.-]+/gi, " "],
  [/0%\s*giữ\s*(?:hộ\s*)?tiền/gi, " "],
  [/(?<![\p{L}\d])(?:sàng\s+lọc|thẩm\s+định|đối\s+chiếu)\s+4\s+lớp(?!\s+học)/giu, " "],
]

/**
 * Strictly public campaign metadata accepted by `buildCampaignShareCaption`.
 * Donor PII, bank account numbers, organizer contact details, and `GV…` codes
 * are omitted at the type level so they can never be passed into captions.
 */
export interface CampaignShareCaptionInput {
  readonly title: string
  readonly slug: string
  readonly campaignType?: CampaignType
  readonly isDemo?: boolean
  readonly goalVnd?: number | null
  readonly raisedVnd?: number | null
  /** `false` omits the percentage when the organizer hides the progress bar. Defaults to `true`. */
  readonly showProgress?: boolean
  readonly origin?: string | null
}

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
  let cleaned = raw
  for (let pass = 0; pass < 4; pass += 1) {
    const next = cleaned.replace(LITERAL_REDACTED_TOKEN_RE, " ").replace(EMPTY_BRACKETS_RE, " ")
    if (next === cleaned) break
    cleaned = next
  }
  return cleaned
    .replace(/\s+([,.;:!?])/g, "$1")
    .replace(/\s{2,}/g, " ")
    .replace(/^[\s\-\u2013\u2014·|,:;]+|[\s\-\u2013\u2014·|,:;]+$/g, "")
    .trim()
}

/**
 * Sanitizes an origin strictly to `https://give.vn` (canonicalizing
 * `https://www.give.vn`) or a valid non-PII, non-`GV`
 * `https://<subdomain>.give.vn` host without credentials or custom ports.
 */
export function sanitizeCampaignShareOrigin(origin?: string | null): string {
  return sanitizeGiveShareOrigin(origin)
}

function shieldUnformattedVndInSlug(slug: string): string {
  return slug.replace(
    new RegExp(SLUG_UNFORMATTED_VND_RE.source, SLUG_UNFORMATTED_VND_RE.flags),
    (full, digits: string, offset: number) => {
      if (isLikelyVnIntlPhoneDigits(digits)) return full
      const prefix = slug.slice(Math.max(0, offset - 32), offset)
      if (SLUG_PII_DISQUALIFYING_PREFIX_RE.test(prefix)) return full
      return "x"
    }
  )
}

function replaceUnlessPiiPrefixed(input: string, regex: RegExp): string {
  return input.replace(new RegExp(regex.source, regex.flags), (full, ...args) => {
    const offset = args[args.length - 2] as number
    const prefix = input.slice(Math.max(0, offset - 32), offset)
    if (SLUG_PII_DISQUALIFYING_PREFIX_RE.test(prefix)) return full
    return "x"
  })
}

function shieldBenignSlugTokens(slug: string): string {
  let out = shieldUnformattedVndInSlug(slug).replace(SLUG_TRAILING_YEAR_SUFFIX_RE, (match) => match.slice(0, 4))
  for (const pattern of [
    SLUG_BENIGN_DAY_MONTH_RANGE_RE,
    SLUG_BENIGN_MONTH_YEAR_RANGE_RE,
    SLUG_BENIGN_20XX_YEAR_RANGE_RE,
    SLUG_BENIGN_YEAR_RANGE_RE,
    SLUG_BENIGN_ORDINAL_DATE_RANGE_RE,
    SLUG_BENIGN_DATE_RANGE_RE,
    SLUG_BENIGN_DATE_WITH_COUNT_RE,
    SLUG_BENIGN_DATE_RE,
    SLUG_BENIGN_VND_ROUND_RE,
    SLUG_BENIGN_VND_CURRENCY_RE,
    SLUG_BENIGN_YEAR_COUNT_RE,
  ]) {
    out = replaceUnlessPiiPrefixed(out, pattern)
  }
  return out
}

function hasPiiDigitSequenceInSlug(slug: string): boolean {
  const withoutUnformattedVnd = shieldUnformattedVndInSlug(slug)
  if (SLUG_8_PLUS_DIGITS_RE.test(withoutUnformattedVnd)) return true
  const stripped = shieldBenignSlugTokens(slug)
  const groupedRe = new RegExp(SLUG_GROUPED_DIGITS_RE.source, SLUG_GROUPED_DIGITS_RE.flags)
  for (const match of stripped.matchAll(groupedRe)) {
    const run = match[0]
    if (!run) continue
    if (run.replace(/\D/g, "").length >= 8) return true
  }
  return false
}

/**
 * Validates a public campaign or demo slug strictly
 * (`^[a-z0-9]+(-[a-z0-9]+)*$`, <= 80 chars, zero embedded Decree 13 PII digit
 * sequences, zero `GV…` receipt/demo codes). Returns `null` when invalid.
 */
export function sanitizeCampaignShareSlug(slug: string | null | undefined): string | null {
  if (typeof slug !== "string") return null
  if (slug.length === 0 || slug.length > CAMPAIGN_SHARE_CAPTION_SLUG_MAX) return null
  if (!SLUG_PATTERN.test(slug)) return null
  if (hasPiiDigitSequenceInSlug(slug)) return null
  if (containsGvCode(slug)) return null
  const shieldedSlug = shieldBenignSlugTokens(slug)
  const probeCampaignUrl = `${CAMPAIGN_SHARE_CAPTION_CANONICAL_ORIGIN}/chien-dich/${shieldedSlug}`
  const probeStatementUrl = `${probeCampaignUrl}/sao-ke`
  const probeDemoUrl = `${CAMPAIGN_SHARE_CAPTION_CANONICAL_ORIGIN}/trai-nghiem/${shieldedSlug}`
  if (
    detectTextPiiKinds(shieldedSlug).length > 0 ||
    detectTextPiiKinds(probeCampaignUrl).length > 0 ||
    detectTextPiiKinds(probeStatementUrl).length > 0 ||
    detectTextPiiKinds(probeDemoUrl).length > 0
  ) {
    return null
  }
  return slug
}

function redactSpreadEmojiNumber(match: string): string {
  if (!EMOJI_OR_KEYCAP_RE.test(match) || detectTextPiiKinds(match).length === 0) return match
  // The match can start at an unrelated number (`2026 🌱 0912 🌱 345 678`): keep what precedes a phone.
  const phoneStart = match.search(/(?<!\d)(?:0|\+?84)[\ufe0f\u20e3]*(?=[^\d]*\d)/u)
  const before = phoneStart > 0 ? match.slice(0, phoneStart) : ""
  const keepBefore = before.replace(/\D/g, "").length < 8 && detectTextPiiKinds(match.slice(phoneStart)).length > 0
  return `${keepBefore ? before : ""} ${REDACT_SENTINEL} `
}

function redactGroupedPiiDigits(text: string): string {
  const protectedTokens: string[] = []
  let shielded = text
  for (const pattern of BENIGN_TITLE_TOKEN_PATTERNS) {
    shielded = shielded.replace(new RegExp(pattern.source, pattern.flags), (match) => {
      const idx = protectedTokens.length
      protectedTokens.push(match)
      return `\u0001${idx}\u0002`
    })
  }

  const redacted = shielded.replace(FLEX_GROUPED_DIGITS_RE, (match) => {
    if (!match.trimStart().startsWith("+") && BENIGN_YEAR_COUNT_MATCH_RE.test(match)) {
      return match
    }
    const digits = match.replace(/\D/g, "")
    if (digits.length >= 8) {
      return ` ${REDACT_SENTINEL} `
    }
    return match
  })

  return redacted.replace(PROTECTED_PLACEHOLDER_RE, (_full, indexStr: string) => {
    const idx = Number(indexStr)
    return protectedTokens[idx] ?? ""
  })
}

/**
 * Defensively scrubs Decree 13 PII (including typographic-dash CCCD/accounts,
 * spaced/slashed/underscored/middotted phones, bracketed `+84`/`(0)` phones,
 * grouped bank accounts, emoji-bridged digit sequences, ASCII/IDN emails),
 * `GV…` codes, raw URLs, and unambiguous vendor jargon from a campaign title
 * before embedding it in a Zalo/Facebook caption.
 *
 * Also passes through `scrubCampaignTitleForShare` and fails closed to `""` on
 * any residual PII or `GV…` code.
 */
export function scrubCampaignShareTitle(rawTitle: string, maxChars = CAMPAIGN_SHARE_CAPTION_TITLE_MAX): string {
  if (typeof rawTitle !== "string") return ""
  const normalized = stripControlChars(
    rawTitle
      .slice(0, MAX_RAW_TITLE_CHARS)
      .normalize("NFKC")
      .replace(INVISIBLE_CHARS_RE, "")
      .replace(EXTRA_INVISIBLE_FILLERS_RE, "")
  )
  if (!normalized) return ""

  // Strip double quotes BEFORE jargon and PII checks so quoted characters
  // (e.g. `T"in"gee`) cannot reconstruct a banned vendor name after scrubbing.
  let cleaned = normalized.replace(/["“”]/g, "")

  if (cleaned.includes("://")) {
    cleaned = cleaned.replace(URL_RE, " ")
  }
  if (cleaned.includes("@")) {
    cleaned = cleaned
      .replace(ANGLE_EMAIL_RE, ` ${REDACT_SENTINEL} `)
      .replace(MAILTO_EMAIL_RE, ` ${REDACT_SENTINEL} `)
      .replace(UNICODE_EMAIL_RE, ` ${REDACT_SENTINEL} `)
  }

  cleaned = cleaned
    .replace(DIGIT_EMOJI_CLUSTER_RE, (match) => (match.replace(/\D/g, "").length >= 8 ? ` ${REDACT_SENTINEL} ` : match))
    .replace(new RegExp(BRACKETED_VN_MOBILE_RE.source, BRACKETED_VN_MOBILE_RE.flags), ` ${REDACT_SENTINEL} `)
    .replace(new RegExp(GV_DEMO_CODE_RE.source, GV_DEMO_CODE_RE.flags), ` ${REDACT_SENTINEL} `)
    .replace(new RegExp(GV_RECEIPT_CODE_RE.source, GV_RECEIPT_CODE_RE.flags), ` ${REDACT_SENTINEL} `)

  const shieldedCurrencies: string[] = []
  cleaned = cleaned.replace(
    new RegExp(UNLABELED_CURRENCY_AMOUNT_RE.source, UNLABELED_CURRENCY_AMOUNT_RE.flags),
    (full, digits: string, offset: number) => {
      if (isLikelyVnIntlPhoneDigits(digits)) return full
      const prefix = cleaned.slice(Math.max(0, offset - 64), offset)
      if (CURRENCY_DISQUALIFYING_PREFIX_RE.test(prefix)) return full
      const idx = shieldedCurrencies.length
      shieldedCurrencies.push(full)
      return `\u0003${idx}\u0004`
    }
  )

  cleaned = cleaned
    .replace(LABELED_DIGITS_RE, ` ${REDACT_SENTINEL} `)
    .replace(BRACKETED_VN_PHONE_RE, ` ${REDACT_SENTINEL} `)
    .replace(VN_PHONE_RE, ` ${REDACT_SENTINEL} `)
  cleaned = redactGroupedPiiDigits(cleaned)
    .replace(ANY_8_PLUS_DIGITS_RE, ` ${REDACT_SENTINEL} `)
    .replace(LABELED_SENTINEL_RE, " ")
    .replace(REDACT_SENTINEL_RE, " ")
    .replace(CURRENCY_PLACEHOLDER_RE, (_full, idxStr: string) => shieldedCurrencies[Number(idxStr)] ?? "")

  for (const [pattern, replacement] of INTERNAL_JARGON_REPLACEMENTS) {
    cleaned = cleaned.replace(pattern, replacement)
  }

  cleaned = cleanDanglingPunctuation(cleaned)
  if (!cleaned) return ""

  // Remove only the emoji- or keycap-split number so the rest of the title survives
  // the fail-closed checks below.
  if (detectTextPiiKinds(cleaned).length > 0) {
    cleaned = cleanDanglingPunctuation(
      cleaned
        .replace(SPREAD_EMOJI_DIGITS_RE, redactSpreadEmojiNumber)
        .replace(LABELED_SENTINEL_RE, " ")
        .replace(REDACT_SENTINEL_RE, " ")
    )
    if (!cleaned) return ""
  }

  // Defense-in-depth pass through Give's shared donor-caption title scrubber.
  const scrubbed = scrubCampaignTitleForShare(cleaned, MAX_RAW_TITLE_CHARS, MAX_RAW_TITLE_CHARS)
  if (!scrubbed) return ""

  let finalTitle = cleanDanglingPunctuation(scrubbed)
  if (finalTitle && (detectTextPiiKinds(finalTitle).length > 0 || containsGvCode(finalTitle))) {
    finalTitle = cleanDanglingPunctuation(
      finalTitle
        .replace(/[^\s@]+@[^\s@]+/g, ` ${REDACT_SENTINEL} `)
        .replace(new RegExp(GV_DEMO_CODE_RE.source, GV_DEMO_CODE_RE.flags), ` ${REDACT_SENTINEL} `)
        .replace(new RegExp(GV_RECEIPT_CODE_RE.source, GV_RECEIPT_CODE_RE.flags), ` ${REDACT_SENTINEL} `)
        .replace(/\d(?:[\s./_,·\-\u2010-\u2015\u2212()[\]]?\d){7,}/g, ` ${REDACT_SENTINEL} `)
        .replace(LABELED_SENTINEL_RE, " ")
        .replace(REDACT_SENTINEL_RE, " ")
    )
    if (finalTitle && (detectTextPiiKinds(finalTitle).length > 0 || containsGvCode(finalTitle))) {
      return ""
    }
  }

  // Truncate ONLY after all PII scrubbing has completed.
  finalTitle = cleanDanglingPunctuation(truncateCodePoints(finalTitle, maxChars))
  if (!finalTitle || detectTextPiiKinds(finalTitle).length > 0 || containsGvCode(finalTitle)) {
    return ""
  }

  return finalTitle
}

function normalizePositiveVnd(amount: number | null | undefined): number | null {
  if (typeof amount !== "number" || !Number.isFinite(amount)) return null
  const rounded = Math.round(amount)
  if (rounded <= 0 || rounded > MAX_SAFE_VND) return null
  return rounded
}

function formatCleanVnd(amount: number): string {
  return formatVnd(amount).replace(/\u00a0/g, " ")
}

function buildProgressSnippet(
  campaignType: CampaignType,
  isDemo: boolean,
  showProgress: boolean,
  goalVnd?: number | null,
  raisedVnd?: number | null
): string | null {
  const validGoal = normalizePositiveVnd(goalVnd)
  const validRaised = normalizePositiveVnd(raisedVnd)
  if (validGoal === null && validRaised === null) return null

  const verb = campaignType === "back" ? "Đã cam kết" : "Đã nhận"

  if (validGoal !== null && validRaised !== null) {
    const pctSuffix = showProgress ? ` · ${progressPercent(validRaised, validGoal)}%` : ""
    if (isDemo) {
      return `Số liệu minh họa: ${verb.toLowerCase()} ${formatCleanVnd(validRaised)} / mục tiêu ${formatCleanVnd(validGoal)}${pctSuffix}`
    }
    return `${verb} ${formatCleanVnd(validRaised)} / mục tiêu ${formatCleanVnd(validGoal)}${pctSuffix}`
  }

  if (validGoal !== null) {
    return isDemo ? `Số liệu minh họa: mục tiêu ${formatCleanVnd(validGoal)}` : `Mục tiêu ${formatCleanVnd(validGoal)}`
  }

  return isDemo
    ? `Số liệu minh họa: ${verb.toLowerCase()} ${formatCleanVnd(validRaised!)}`
    : `${verb} ${formatCleanVnd(validRaised!)}`
}

function assembleFourLineCaption({
  cleanTitle,
  campaignType,
  isDemo,
  safeOrigin,
  slug,
  progressSnippet,
}: {
  cleanTitle: string
  campaignType: CampaignType
  isDemo: boolean
  safeOrigin: string
  slug: string
  progressSnippet: string | null
}): string {
  const progressSuffix = progressSnippet ? ` (${progressSnippet})` : ""

  if (isDemo) {
    const demoTitle = cleanTitle.replace(DEMO_TITLE_SUFFIX_RE, "").trim()
    const demoUrl = `${safeOrigin}/trai-nghiem/${slug}`
    const subject = demoTitle ? `"${demoTitle}" (Dự án mẫu tham khảo)` : "dự án mẫu tham khảo"

    if (campaignType === "back") {
      return [
        `Mời bạn xem thử ${subject} trên Give để trải nghiệm gọi vốn sáng tạo minh bạch!${progressSuffix}`,
        "0% phí nền tảng · Mô phỏng cam kết quà tri ân, chỉ chuyển tiền thẳng vào tài khoản riêng của dự án khi đạt 100% mục tiêu và sao kê công khai (không phát sinh giao dịch thật).",
        `Trải nghiệm dự án mẫu: ${demoUrl}`,
        CAMPAIGN_SHARE_CAPTION_VERIFY_LINE,
      ].join("\n")
    }

    return [
      `Mời bạn xem thử ${subject} trên Give để trải nghiệm gây quỹ cộng đồng minh bạch!${progressSuffix}`,
      "0% phí nền tảng · Mô phỏng ủng hộ chuyển thẳng vào tài khoản riêng của chiến dịch và sao kê ngân hàng công khai (không phát sinh giao dịch thật).",
      `Trải nghiệm dự án mẫu: ${demoUrl}`,
      CAMPAIGN_SHARE_CAPTION_VERIFY_LINE,
    ].join("\n")
  }

  const campaignUrl = `${safeOrigin}/chien-dich/${slug}`
  const statementUrl = `${campaignUrl}/sao-ke`

  if (campaignType === "back") {
    const headline = cleanTitle
      ? `Mời bạn xem và đồng hành cùng dự án "${cleanTitle}" trên Give nhé!${progressSuffix}`
      : `Mời bạn xem và đồng hành cùng một dự án sáng tạo trên Give nhé!${progressSuffix}`
    return [
      headline,
      `0% phí nền tảng · Cam kết chọn quà tri ân, chỉ chuyển tiền thẳng vào tài khoản riêng của dự án khi đạt 100% mục tiêu · Sao kê công khai: ${statementUrl}`,
      `Xem chi tiết & đồng hành: ${campaignUrl}`,
      CAMPAIGN_SHARE_CAPTION_VERIFY_LINE,
    ].join("\n")
  }

  const headline = cleanTitle
    ? `Cùng chung tay ủng hộ chiến dịch "${cleanTitle}" trên Give nhé!${progressSuffix}`
    : `Cùng chung tay ủng hộ một chiến dịch thiện nguyện trên Give nhé!${progressSuffix}`
  return [
    headline,
    `0% phí nền tảng · Tiền ủng hộ chuyển thẳng vào tài khoản riêng của chiến dịch · Sao kê thu chi công khai: ${statementUrl}`,
    `Xem chi tiết & ủng hộ: ${campaignUrl}`,
    CAMPAIGN_SHARE_CAPTION_VERIFY_LINE,
  ].join("\n")
}

/**
 * Builds a warm, crisp 4-line plain-Vietnamese Zalo / Facebook invite caption
 * from strictly public campaign metadata.
 *
 * Returns `null` (fail-closed) when `title` is blank, `slug` is malformed or
 * embeds PII digits / `GV…` codes, or the assembled caption fails a strict
 * `detectTextPiiKinds(caption) === []` and zero-`GV…` verification check.
 */
export function buildCampaignShareCaption({
  title,
  slug,
  campaignType = "give",
  isDemo = false,
  goalVnd,
  raisedVnd,
  showProgress = true,
  origin,
}: CampaignShareCaptionInput): string | null {
  const rawTitle = typeof title === "string" ? title.trim() : ""
  if (!rawTitle) return null

  const safeSlug = sanitizeCampaignShareSlug(slug)
  if (!safeSlug) return null

  const safeOrigin = sanitizeCampaignShareOrigin(origin)
  const resolvedType: CampaignType = campaignType === "back" ? "back" : "give"
  const cleanTitle = scrubCampaignShareTitle(rawTitle)
  const progressSnippet = buildProgressSnippet(resolvedType, isDemo, showProgress, goalVnd, raisedVnd)

  const campaignUrl = `${safeOrigin}/chien-dich/${safeSlug}`
  const statementUrl = `${campaignUrl}/sao-ke`
  const demoUrl = `${safeOrigin}/trai-nghiem/${safeSlug}`

  // Neutralize the already-validated canonical URLs before running
  // `detectTextPiiKinds` (matching `checkReplyPii` in `organizer-faq-replies.ts`)
  // so benign dated slugs like `quyen-gop-05-09-2026-30-09-2026-ab1cd` are not
  // misclassified as hyphenated phones inside the URL.
  const isCaptionClean = (caption: string): boolean => {
    const withoutValidatedUrls = isDemo
      ? caption.replaceAll(demoUrl, CAMPAIGN_SHARE_CAPTION_CANONICAL_ORIGIN)
      : caption
          .replaceAll(statementUrl, CAMPAIGN_SHARE_CAPTION_CANONICAL_ORIGIN)
          .replaceAll(campaignUrl, CAMPAIGN_SHARE_CAPTION_CANONICAL_ORIGIN)
    return detectTextPiiKinds(withoutValidatedUrls).length === 0 && !containsGvCode(withoutValidatedUrls)
  }

  const candidate = assembleFourLineCaption({
    cleanTitle,
    campaignType: resolvedType,
    isDemo,
    safeOrigin,
    slug: safeSlug,
    progressSnippet,
  })

  if (isCaptionClean(candidate)) {
    return candidate
  }

  if (cleanTitle) {
    const fallback = assembleFourLineCaption({
      cleanTitle: "",
      campaignType: resolvedType,
      isDemo,
      safeOrigin,
      slug: safeSlug,
      progressSnippet,
    })
    if (isCaptionClean(fallback)) {
      return fallback
    }
  }

  return null
}
