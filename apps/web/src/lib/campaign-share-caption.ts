import type { CampaignType } from "./campaigns"
import { scrubCampaignTitleForShare } from "./donor-share-caption"
import { formatVnd, progressPercent } from "./format"
import { BRACKETED_VN_MOBILE_RE, INVISIBLE_CHARS_RE, detectTextPiiKinds, isLikelyVnIntlPhoneDigits } from "./pii-guard"
import { SLUG_PATTERN } from "./slug"

/**
 * Pure, client-safe builder for 1-click Zalo / Facebook campaign invite
 * captions on public live campaigns and interactive demos (Give v108C,
 * DOS/Give#1470).
 *
 * Security, Decree 13/2023 zero-PII & zero-spend invariants:
 * - 100% browser-local & SSR-safe: zero server-only, Node, Supabase, or AI SDK
 *   imports; zero network calls; $0 Vercel AI Gateway spend.
 * - Type-system boundary: accepts ONLY public campaign metadata (`title`,
 *   `slug`, `campaignType`, `isDemo`, `goalVnd`, `raisedVnd`, `origin`). Donor
 *   PII, bank accounts, organizer contact info, and `GV…` receipt codes cannot
 *   be passed.
 * - Strict origin allowlisting: accepts only `https://give.vn` (canonicalizing
 *   `www.give.vn`) and valid non-PII, non-`GV` `https://<subdomain>.give.vn`
 *   origins without credentials or custom ports; falls back to `https://give.vn`.
 * - Strict slug validation: accepts only lowercase `SLUG_PATTERN` slugs (<= 80
 *   chars) without embedded Decree 13 PII digit sequences or `GV…` codes,
 *   returning `null` (fail-closed) when missing or invalid.
 * - Decree 13 zero-PII scrubbing: normalizes NFKC, strips invisible/bidi/control
 *   chars, URLs, internal vendor jargon, and PII (reusing
 *   `scrubCampaignTitleForShare` + `@/lib/pii-guard`), and verifies
 *   `detectTextPiiKinds(caption) === []` and zero `GV…` codes before returning.
 * - Honest copy: distinguishes `give` (direct community charity) vs `back`
 *   (all-or-nothing reward crowdfunding) and clearly labels interactive demos
 *   with `(Dự án mẫu tham khảo)` linking to `/trai-nghiem/[slug]` so nobody
 *   mistakes a demo for a live fundraising appeal.
 */

export const CAMPAIGN_SHARE_CAPTION_CANONICAL_ORIGIN = "https://give.vn"
export const CAMPAIGN_SHARE_CAPTION_VERIFY_LINE = "Kiểm tra độ tin cậy tại give.vn/kiem-tra"
export const CAMPAIGN_SHARE_CAPTION_COPY_LABEL = "Chép lời mời Zalo / FB"
export const CAMPAIGN_SHARE_CAPTION_TOAST_LABEL = "lời mời gửi Zalo / Facebook"
export const CAMPAIGN_SHARE_CAPTION_TITLE_MAX = 120
export const CAMPAIGN_SHARE_CAPTION_SLUG_MAX = 80

const MAX_RAW_TITLE_CHARS = 2000
const MAX_SAFE_VND = 1_000_000_000_000_000

const SUBDOMAIN_LABEL_RE = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/
const EXTRA_INVISIBLE_FILLERS_RE = /[\u115f\u1160\u17b4\u17b5\u2065\u206a-\u206f]/g

const GV_DEMO_CODE_RE = /(?<![\p{L}0-9])GV-DEMO-[A-Z0-9]{2,12}(?![\p{L}0-9])/giu
const GV_RECEIPT_CODE_RE = /(?<![\p{L}0-9])GV[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{6,10}(?![\p{L}0-9])/giu

const URL_RE = /https?:\/\/[^\s<>"')\]}]+/gi
const ANGLE_EMAIL_RE = /<\s*[^\s@<>]+@[^\s@<>]+\.[^\s@<>]{2,}\s*>/g
const MAILTO_EMAIL_RE = /\bmailto:\s*[^\s@<>()[\],;:"']+@[^\s@<>()[\],;:"']+\.[^\s@<>()[\],;:"']{2,}/gi
const UNICODE_EMAIL_RE = /(?<![^\s<>()[\],;:"'])[^\s@<>()[\],;:"']+@[^\s@<>()[\],;:"']+\.[^\s@<>()[\],;:"']{2,}/g
const TYPO_DASH_VN_PHONE_RE =
  /(?<![A-Za-z0-9*]|\d\.)(?:\+?84[\s.\-\u2010-\u2015\u2212]?0?|0)(?:[35789][\s.\-\u2010-\u2015\u2212]?\d(?:[\s.\-\u2010-\u2015\u2212]?\d){7}|2\d(?:[\s.\-\u2010-\u2015\u2212]?\d){8})(?![A-Za-z0-9]|\.\d)/g
const BRACKETED_VN_PHONE_RE =
  /(?:(?<!\d)(?<!\d\s)[(\[]\s*(?:\+?84[\s.\-\u2010-\u2015\u2212]?0?|0)[235789]\d{0,3}\s*[)\]][\s.\-\u2010-\u2015\u2212()[\]]*\d(?:[\s.\-\u2010-\u2015\u2212]?\d){4,8}|(?<![A-Za-z0-9*]|\d\.)(?:\+?84[\s.\-\u2010-\u2015\u2212]?0?|0)[235789]\d{0,2}\s*[(\[]\s*\d{2,4}\s*[)\]][\s.\-\u2010-\u2015\u2212()[\]]*\d(?:[\s.\-\u2010-\u2015\u2212]?\d){3,7})/g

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
const SLUG_TRAILING_YEAR_SUFFIX_RE = /(?<=^|-)20\d{2}-[a-z0-9]{5}$/

const DEMO_TITLE_SUFFIX_RE = /\s*\(Dự án mẫu(?:\s+tham khảo)?\)\s*$/iu
const EMPTY_BRACKETS_RE = /[([\uFF08]\s*[:.,\-\u2013\u2014·|/]*\s*[)\]\uFF09]/g

// Scrubs banned internal/vendor jargon if it accidentally appears in a campaign title.
const INTERNAL_JARGON_REPLACEMENTS: readonly [RegExp, string][] = [
  [/\b(?:NAPAS|DOSafe|Tingee|PayOS|Supabase|Vercel|Prisma|GraphQL)\b/gi, " "],
  [/\bDOS\s*Claw\b/gi, " "],
  [/\bDOS\.Me\b/gi, " "],
  [/\bBIN\b/g, " "],
  [/\bAER\b/g, " "],
  [/\bgemini-[a-z0-9.-]+/gi, " "],
  [/0%\s*giữ\s*(?:hộ\s*)?tiền/gi, " "],
  [/bốn\s+mắt/giu, " "],
  [/4\s+lớp/giu, " "],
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
  readonly origin?: string | null
}

function containsGvCode(text: string): boolean {
  return new RegExp(GV_DEMO_CODE_RE.source, "iu").test(text) || new RegExp(GV_RECEIPT_CODE_RE.source, "iu").test(text)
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

function isDisallowedSubdomain(subPart: string): boolean {
  // Reject any subdomain whose combined digits reach 8+ (phone/CCCD/account-like)
  // or embeds a GV… reference/demo code or triggers Decree 13 PII detection.
  if (subPart.replace(/\D/g, "").length >= 8) return true
  if (containsGvCode(subPart)) return true
  return detectTextPiiKinds(`https://${subPart}.give.vn`).length > 0
}

/**
 * Sanitizes an origin strictly to `https://give.vn` (canonicalizing
 * `https://www.give.vn`) or a valid non-PII, non-`GV`
 * `https://<subdomain>.give.vn` host without credentials or custom ports.
 */
export function sanitizeCampaignShareOrigin(origin?: string | null): string {
  if (typeof origin !== "string") return CAMPAIGN_SHARE_CAPTION_CANONICAL_ORIGIN
  const trimmed = origin.trim()
  if (!trimmed) return CAMPAIGN_SHARE_CAPTION_CANONICAL_ORIGIN
  try {
    const parsed = new URL(trimmed)
    if (parsed.protocol !== "https:") return CAMPAIGN_SHARE_CAPTION_CANONICAL_ORIGIN
    if (parsed.username !== "" || parsed.password !== "" || parsed.port !== "") {
      return CAMPAIGN_SHARE_CAPTION_CANONICAL_ORIGIN
    }
    const host = parsed.hostname.toLowerCase()
    if (host === "give.vn" || host === "www.give.vn") {
      return CAMPAIGN_SHARE_CAPTION_CANONICAL_ORIGIN
    }
    if (host.endsWith(".give.vn")) {
      const subPart = host.slice(0, -".give.vn".length)
      const subLabels = subPart.split(".")
      if (
        subLabels.length > 0 &&
        subLabels.every((label) => SUBDOMAIN_LABEL_RE.test(label)) &&
        !isDisallowedSubdomain(subPart)
      ) {
        return `https://${host}`
      }
    }
    return CAMPAIGN_SHARE_CAPTION_CANONICAL_ORIGIN
  } catch {
    return CAMPAIGN_SHARE_CAPTION_CANONICAL_ORIGIN
  }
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

/**
 * Defensively scrubs Decree 13 PII, `GV…` codes, raw URLs, and internal vendor
 * jargon from a campaign title before embedding it in a Zalo/Facebook caption.
 * Reuses `scrubCampaignTitleForShare` and fails closed to `""` on any residual
 * PII or `GV…` code.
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

  let preCleaned = normalized
  if (preCleaned.includes("://")) {
    preCleaned = preCleaned.replace(URL_RE, " ")
  }
  if (preCleaned.includes("@")) {
    preCleaned = preCleaned.replace(ANGLE_EMAIL_RE, " ").replace(MAILTO_EMAIL_RE, " ").replace(UNICODE_EMAIL_RE, " ")
  }
  preCleaned = preCleaned
    .replace(new RegExp(BRACKETED_VN_MOBILE_RE.source, BRACKETED_VN_MOBILE_RE.flags), " ")
    .replace(BRACKETED_VN_PHONE_RE, " ")
    .replace(TYPO_DASH_VN_PHONE_RE, " ")
    .replace(new RegExp(GV_DEMO_CODE_RE.source, GV_DEMO_CODE_RE.flags), " ")
    .replace(new RegExp(GV_RECEIPT_CODE_RE.source, GV_RECEIPT_CODE_RE.flags), " ")

  for (const [pattern, replacement] of INTERNAL_JARGON_REPLACEMENTS) {
    preCleaned = preCleaned.replace(pattern, replacement)
  }

  preCleaned = preCleaned.replace(/["“”]/g, "").replace(EMPTY_BRACKETS_RE, " ").replace(/\s+/g, " ").trim()

  const scrubbed = scrubCampaignTitleForShare(preCleaned, maxChars, MAX_RAW_TITLE_CHARS)
  if (!scrubbed) return ""

  const finalTitle = scrubbed
    .replace(EMPTY_BRACKETS_RE, " ")
    .replace(/\s+([,.;:!?])/g, "$1")
    .replace(/\s{2,}/g, " ")
    .replace(/^[\s\-\u2013\u2014·|,:;]+|[\s\-\u2013\u2014·|,:;]+$/g, "")
    .trim()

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
  goalVnd?: number | null,
  raisedVnd?: number | null
): string | null {
  const validGoal = normalizePositiveVnd(goalVnd)
  const validRaised = normalizePositiveVnd(raisedVnd)
  if (validGoal === null && validRaised === null) return null

  const verb = campaignType === "back" ? "Đã cam kết" : "Đã nhận"

  if (validGoal !== null && validRaised !== null) {
    const pct = progressPercent(validRaised, validGoal)
    if (isDemo) {
      return `Số liệu minh họa: ${verb.toLowerCase()} ${formatCleanVnd(validRaised)} / mục tiêu ${formatCleanVnd(validGoal)} · ${pct}%`
    }
    return `${verb} ${formatCleanVnd(validRaised)} / mục tiêu ${formatCleanVnd(validGoal)} · ${pct}%`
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
  origin,
}: CampaignShareCaptionInput): string | null {
  const rawTitle = typeof title === "string" ? title.trim() : ""
  if (!rawTitle) return null

  const safeSlug = sanitizeCampaignShareSlug(slug)
  if (!safeSlug) return null

  const safeOrigin = sanitizeCampaignShareOrigin(origin)
  const resolvedType: CampaignType = campaignType === "back" ? "back" : "give"
  const cleanTitle = scrubCampaignShareTitle(rawTitle)
  const progressSnippet = buildProgressSnippet(resolvedType, isDemo, goalVnd, raisedVnd)

  const candidate = assembleFourLineCaption({
    cleanTitle,
    campaignType: resolvedType,
    isDemo,
    safeOrigin,
    slug: safeSlug,
    progressSnippet,
  })

  if (detectTextPiiKinds(candidate).length === 0 && !containsGvCode(candidate)) {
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
    if (detectTextPiiKinds(fallback).length === 0 && !containsGvCode(fallback)) {
      return fallback
    }
  }

  return null
}
