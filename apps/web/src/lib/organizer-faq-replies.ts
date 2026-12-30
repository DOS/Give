import type { CampaignStatus, CampaignType } from "./campaigns"
import { BRACKETED_VN_MOBILE_RE, detectTextPiiKinds, INVISIBLE_CHARS_RE, isLikelyVnIntlPhoneDigits } from "./pii-guard"
import { SLUG_PATTERN } from "./slug"
import { truncateCodePoints } from "./viral-sharing"

/**
 * Pure, client-safe generator for the 1-click Organizer Donor FAQ Reply Kit
 * on `/quan-ly/chien-dich/[id]` (Give v106D, DOS/Give#1449).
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
 *   chars) without raw Decree 13 PII digit sequences (contiguous or grouped,
 *   including letter-glued grouped runs), returning `null` when missing or
 *   invalid.
 * - Strict Decree 13 zero-PII enforcement: normalizes NFKC and strips
 *   zero-width/invisible/bidi characters first, scrubs phones (including
 *   bracketed/fullwidth/typographic-dash mobiles & landlines and `+84`),
 *   emails (ASCII & Unicode/IDN), CCCD/CMND, bank account numbers, URLs, and
 *   internal jargon from `campaignTitle` BEFORE truncation, and fail-closes so
 *   `detectTextPiiKinds(item.reply)` is ALWAYS `[]` on every template.
 * - Honest copy & `#264` isolation: zero bank account numbers, zero owner PII,
 *   and zero private financial totals are required or emitted; never claims
 *   unexplained outflows have receipts attached.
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
// Supplements `INVISIBLE_CHARS_RE` with Hangul/Khmer invisible fillers and
// deprecated format chars while preserving legitimate ZWJ emoji sequences.
const EXTRA_INVISIBLE_FILLERS_RE = /[\u115f\u1160\u17b4\u17b5\u2065\u206a-\u206f]/g

const GV_DEMO_CODE_RE = /(?<![\p{L}0-9])GV-DEMO-[A-Z0-9]{2,12}(?![\p{L}0-9])/giu
const GV_RECEIPT_CODE_RE = /(?<![\p{L}0-9])GV[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{6,10}(?![\p{L}0-9])/giu

function containsGvCode(text: string): boolean {
  return new RegExp(GV_DEMO_CODE_RE.source, "iu").test(text) || new RegExp(GV_RECEIPT_CODE_RE.source, "iu").test(text)
}

// Internal sentinel (stripped from user input by stripControlChars before scrubbing)
// so crafted text cannot reconstruct a visible redaction marker.
const REDACT_SENTINEL = "\u0000"
const REDACT_SENTINEL_RE = /\u0000/g

const URL_RE = /https?:\/\/[^\s<>"')\]}]+/gi
const ANGLE_EMAIL_RE = /<\s*[^\s@<>]+@[^\s@<>]+\.[^\s@<>]{2,}\s*>/g
const MAILTO_EMAIL_RE = /\bmailto:\s*[^\s@<>()[\],;:"']+@[^\s@<>()[\],;:"']+\.[^\s@<>()[\],;:"']{2,}/gi
const UNICODE_EMAIL_RE = /(?<![^\s<>()[\],;:"'])[^\s@<>()[\],;:"']+@[^\s@<>()[\],;:"']+\.[^\s@<>()[\],;:"']{2,}/g

// Disjoint digit vs separator classes guarantee strictly linear-time matching
// while covering parenthesized/square-bracketed phones, typographic dashes,
// slashes, underscores, middots, commas, and split/middle brackets.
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
const SLUG_BENIGN_DATE_RE = /(?<=^|-)(?:\d{1,2}-\d{1,2}-(?:19|20)\d{2}|(?:19|20)\d{2}-\d{1,2}-\d{1,2})(?=-|$)/g
const SLUG_BENIGN_VND_ROUND_RE = /(?<=^|-)[1-9]\d{0,2}(?:-000){2,}(?:d|vnd|dong)?(?=-|$)/g
const SLUG_BENIGN_VND_CURRENCY_RE = /(?<=^|-)[1-9]\d{0,2}(?:-\d{3})+-000-?(?:d|vnd|dong)(?=-|$)/g
const SLUG_UNFORMATTED_VND_RE = /(?<=^|-)([1-9]\d{7,11})-?(?:d|vnd|dong)(?=-|$)/g
const SLUG_PII_DISQUALIFYING_PREFIX_RE =
  /(?:^|-)(?:so-tai-khoan|tai-khoan|so-tk|sotk|stk|tk|acc|cccd|cmnd|sdt|dtdd|dt|tel|phone|hotline|zalo|vcb|vietcombank|tcb|techcombank|bidv|mb-bank|mbbank|mb|acb|vpbank|tpbank|vietinbank|agribank|sacombank)-$/
const SLUG_BENIGN_YEAR_COUNT_RE =
  /(?<=^|[a-z]-)(?:(?:(?:0?[1-9]|1[0-2])-)?20\d{2}-(?:[1-9]\d{0,2}-\d{3}|[1-9]\d{0,4})|(?:[1-9]\d{0,2}-\d{3}|[1-9]\d{0,4})-(?:(?:0?[1-9]|1[0-2])-)?20\d{2})(?=$|-[a-z])/g
// Strip only the final 5-char uniqueSlug() base36 suffix when immediately
// preceded by a 20xx year segment (keeping the 20xx year intact so longer
// bank-account prefixes like "1903-4567-2026-789ab" remain rejected).
const SLUG_TRAILING_YEAR_SUFFIX_RE = /(?<=^|-)20\d{2}-[a-z0-9]{5}$/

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
const EMPTY_BRACKETS_RE = /\(\s*[:.,\-\u2013\u2014·|/]*\s*\)|\[\s*[:.,\-\u2013\u2014·|/]*\s*\]/g
const LITERAL_REDACTED_TOKEN_RE = /\[\s*đã\s+ẩn\s*\]/giu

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

function isNumericPiiSubdomain(subPart: string): boolean {
  // Any subdomain whose combined digits reach 8+ (e.g. "0901234567", "090-123-4567",
  // "090.123.4567", "19034567890123", "sub-001203045678") or embeds a GV… code is
  // rejected so numeric PII-like or receipt-code hostnames never enter donor replies.
  if (subPart.replace(/\D/g, "").length >= 8) return true
  if (containsGvCode(subPart)) return true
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
  if (containsGvCode(slug)) return null
  // Run detectTextPiiKinds after shielding benign date/year/amount segments so
  // zero-padded calendar date ranges (e.g. "-05-09-2026-30-09-2026-") are not
  // misclassified as hyphenated 10-digit domestic mobile phones.
  const shieldedSlug = shieldBenignSlugTokens(slug)
  const probeCampaignUrl = `${ORGANIZER_FAQ_REPLY_CANONICAL_ORIGIN}/chien-dich/${shieldedSlug}`
  const probeStatementUrl = `${probeCampaignUrl}/sao-ke`
  if (
    detectTextPiiKinds(shieldedSlug).length > 0 ||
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
  // Temporarily shield benign dates, date/month-year/year ranges, and formatted
  // VND amounts with control-char placeholders (already stripped from user input
  // by stripControlChars) so adjacent small numbers (e.g. "đợt 2 - 30/12/2026")
  // are never merged into false-positive 8+ digit runs.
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
 * Scrubs accidental Decree 13 PII (including bracketed/fullwidth/typographic-dash
 * mobiles & landlines, zero-width-obfuscated digits, ASCII/IDN emails, CCCD/CMND,
 * bank accounts), raw URLs, and internal vendor jargon from `campaignTitle` BEFORE
 * truncating to `ORGANIZER_FAQ_REPLY_TITLE_MAX`. Fails closed to `""` on any
 * residual PII.
 */
export function scrubFaqReplyCampaignTitle(rawTitle?: string | null): string {
  if (typeof rawTitle !== "string") return ""

  // Normalize NFKC (folds fullwidth/math digits and fullwidth punctuation while
  // keeping Vietnamese diacritics composed) and strip invisible/bidi/control
  // chars via shared `INVISIBLE_CHARS_RE` BEFORE any URL or PII matching.
  const normalized = rawTitle
    .slice(0, 2000)
    .normalize("NFKC")
    .replace(INVISIBLE_CHARS_RE, "")
    .replace(EXTRA_INVISIBLE_FILLERS_RE, "")
  let cleaned = stripControlChars(normalized)
  if (!cleaned) return ""

  if (cleaned.includes("://")) {
    cleaned = cleaned.replace(URL_RE, " ")
  }
  if (cleaned.includes("@")) {
    cleaned = cleaned
      .replace(ANGLE_EMAIL_RE, ` ${REDACT_SENTINEL} `)
      .replace(MAILTO_EMAIL_RE, ` ${REDACT_SENTINEL} `)
      .replace(UNICODE_EMAIL_RE, ` ${REDACT_SENTINEL} `)
  }

  // Scrub bracketed mobile phones BEFORE currency sheltering (matching
  // `donor-share-caption.ts`) so "(+84) 912345678 đồng hành" is removed cleanly
  // without sheltering "912345678 đồng" and leaving a cosmetic "(+84)" fragment.
  cleaned = cleaned
    .replace(new RegExp(BRACKETED_VN_MOBILE_RE.source, BRACKETED_VN_MOBILE_RE.flags), ` ${REDACT_SENTINEL} `)
    .replace(new RegExp(GV_DEMO_CODE_RE.source, GV_DEMO_CODE_RE.flags), ` ${REDACT_SENTINEL} `)
    .replace(new RegExp(GV_RECEIPT_CODE_RE.source, GV_RECEIPT_CODE_RE.flags), ` ${REDACT_SENTINEL} `)

  // Shield unlabeled unformatted >=100M VND currency amounts (same exemption
  // rules as `stripUnlabeledCurrencyAmounts` in `pii-guard.ts`) so titles like
  // "Quỹ 150000000đ xây trường" are not garbled into "Quỹ đ xây trường".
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

  // Strip double quotes so title embeds cleanly inside quoted Vietnamese copy.
  cleaned = cleanDanglingPunctuation(cleaned.replace(/["“”]/g, ""))

  if (cleaned && (detectTextPiiKinds(cleaned).length > 0 || containsGvCode(cleaned))) {
    cleaned = cleanDanglingPunctuation(
      cleaned
        .replace(/[^\s@]+@[^\s@]+/g, ` ${REDACT_SENTINEL} `)
        .replace(new RegExp(GV_DEMO_CODE_RE.source, GV_DEMO_CODE_RE.flags), ` ${REDACT_SENTINEL} `)
        .replace(new RegExp(GV_RECEIPT_CODE_RE.source, GV_RECEIPT_CODE_RE.flags), ` ${REDACT_SENTINEL} `)
        .replace(/\d(?:[\s./_,·\-\u2010-\u2015\u2212()[\]]?\d){7,}/g, ` ${REDACT_SENTINEL} `)
        .replace(LABELED_SENTINEL_RE, " ")
        .replace(REDACT_SENTINEL_RE, " ")
    )
    if (cleaned && (detectTextPiiKinds(cleaned).length > 0 || containsGvCode(cleaned))) {
      return ""
    }
  }

  // Truncate ONLY after all PII scrubbing has completed.
  cleaned = cleanDanglingPunctuation(truncateCodePoints(cleaned, ORGANIZER_FAQ_REPLY_TITLE_MAX))
  if (cleaned && (detectTextPiiKinds(cleaned).length > 0 || containsGvCode(cleaned))) {
    return ""
  }

  return cleaned
}

function buildTemplates(
  campaignType: CampaignType,
  noun: string,
  subjectPhrase: string,
  campaignUrl: string,
  statementUrl: string,
  checkerUrl: string
): readonly OrganizerFaqReplyItem[] {
  const noMiddlemanLead =
    campaignType === "back"
      ? `Dạ không qua trung gian ạ. Khi dự án đạt mục tiêu và mở thanh toán, mọi khoản đóng góp cho ${subjectPhrase} đều đi thẳng vào tài khoản riêng của dự án.`
      : `Dạ không qua trung gian ạ. Mọi khoản ủng hộ cho ${subjectPhrase} đều đi thẳng vào tài khoản riêng của chiến dịch.`

  return [
    {
      id: "no-middleman",
      question: "Tiền ủng hộ có qua trung gian không?",
      reply:
        `${noMiddlemanLead} Give.vn thu 0% phí nền tảng và không giữ tiền. ` +
        `Anh/chị xem chi tiết tại ${campaignUrl} hoặc tự kiểm tra độ tin cậy tại ${checkerUrl} nhé.`,
    },
    {
      id: "public-statement",
      question: "Xem sao kê thu chi công khai ở đâu?",
      reply:
        `Anh/chị xem toàn bộ sao kê thu - chi công khai của ${subjectPhrase} trực tiếp tại đây ạ: ${statementUrl}. ` +
        `Mọi khoản vào và khoản ra đều hiển thị minh bạch để cộng đồng tự đối chiếu bất cứ lúc nào ` +
        `(có thể kiểm tra thêm tại ${checkerUrl}).`,
    },
    {
      id: "missing-reference",
      question: "Chuyển khoản quên ghi mã tham chiếu thì sao?",
      reply:
        `Anh/chị yên tâm nhé, khoản chuyển vẫn vào đúng tài khoản ${noun} và hiển thị trên sao kê công khai tại ${statementUrl}. ` +
        `Để ban tổ chức đối chiếu giao dịch và cập nhật đúng ghi nhận, anh/chị nhắn riêng giờ chuyển và số tiền cho ban tổ chức. ` +
        `Lưu ý không đăng ảnh biên lai có số điện thoại hay số CCCD ở phần bình luận công khai ạ.`,
    },
    {
      id: "disbursement-proof",
      question: "Khi nào giải ngân và xem chứng từ ở đâu?",
      reply:
        `Mọi khoản tiền ra của ${subjectPhrase} đều hiển thị trên sao kê công khai (${statementUrl}). ` +
        `Khoản nào ban tổ chức chưa bổ sung mục đích chi sẽ mang nhãn “Chưa giải trình”; ` +
        `tiến độ giải ngân và chứng từ đã đăng xem trực tiếp trên trang ${noun} (${campaignUrl}) hoặc tự kiểm tra minh bạch tại ${checkerUrl} ạ.`,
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
  const campaignType: CampaignType = input.campaignType === "back" ? "back" : "give"
  const noun = campaignType === "back" ? "dự án" : "chiến dịch"
  const campaignUrl = `${origin}/chien-dich/${encodeURIComponent(slug)}`
  const statementUrl = `${campaignUrl}/sao-ke`
  const checkerUrl = ORGANIZER_FAQ_REPLY_CHECKER_URL

  const subjectWithTitle = campaignTitle ? `${noun} “${campaignTitle}”` : `${noun} này`
  const itemsWithTitle = buildTemplates(campaignType, noun, subjectWithTitle, campaignUrl, statementUrl, checkerUrl)

  // Fail-closed Decree 13 verification on every rendered template (neutralizing
  // the already-validated campaign/statement URLs so benign zero-padded date
  // slugs like "-05-09-2026-30-09-2026-" do not false-positive in the URL).
  const checkReplyPii = (reply: string): boolean => {
    const withoutValidatedUrls = reply
      .replaceAll(statementUrl, "https://give.vn")
      .replaceAll(campaignUrl, "https://give.vn")
    return detectTextPiiKinds(withoutValidatedUrls).length > 0 || containsGvCode(withoutValidatedUrls)
  }

  const hasResidualPii = itemsWithTitle.some((item) => checkReplyPii(item.reply))
  const items = hasResidualPii
    ? buildTemplates(campaignType, noun, `${noun} này`, campaignUrl, statementUrl, checkerUrl)
    : itemsWithTitle

  if (items.some((item) => checkReplyPii(item.reply))) {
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
