import { isPublicStatus, type CampaignStatus, type CampaignType } from "./campaigns"
import { formatDate, formatVnd, progressPercent } from "./format"
import {
  CANONICAL_GIVE_SHARE_ORIGIN,
  containsGvCode,
  replaceGvCodes,
  sanitizeGiveShareOrigin,
} from "./give-share-origin"
import {
  detectTextPiiKinds,
  INVISIBLE_CHARS_RE,
  isLikelyVnIntlPhoneDigits,
  replaceBracketedVnMobiles,
} from "./pii-guard"
import { SLUG_PATTERN } from "./slug"
import { maskStatementDescription } from "./statement-checker/privacy-masker"
import { truncateCodePoints } from "./viral-sharing"

/**
 * Pure, client-safe 5-milestone Vietnamese crowdfunding social launch kit
 * builder for `back` campaigns in `CampaignLaunchKitPanel` (Give v141D,
 * DOS/Give#1837).
 *
 * Security, Decree 13/2023 zero-PII, Safari < 16.4 & zero-spend invariants:
 * - 100% browser-local & SSR-safe: zero server-only, Node, Supabase, or AI SDK
 *   imports; zero network calls; 0 VND AI spend.
 * - Lookbehind-free regexes only (Safari < 16.4 safe).
 * - Zero U+2014 em-dashes in generated copy, labels, and fallback text.
 * - Strict canonical HTTPS URL allowlisting via `sanitizeGiveShareOrigin`
 *   (`https://give.vn` or safe non-PII, non-`GV` `https://<sub >.give.vn`);
 *   unsafe origins or unsafe/PII/`GV` slugs fall back safely to `https://give.vn`.
 * - Decree 13 scrubbing strips emails, Vietnamese phones/landlines/bracketed
 *   mobiles, CCCD/CMND, 8+ digit bank accounts, labeled PII, emoji/keycap-split
 *   digits, `GV...` codes, raw URLs, invisible/bidi/control chars, and internal
 *   vendor jargon; every generated post passes a fail-closed zero-PII,
 *   zero-`GV`, and zero-U+2014 check before returning.
 */

export type CrowdfundingMilestoneId =
  "prelaunch_waitlist" | "countdown_24h" | "launch_day" | "milestone_stretch" | "last_call_48h"

export interface CrowdfundingLaunchMilestone {
  readonly id: CrowdfundingMilestoneId
  readonly stepNumber: 1 | 2 | 3 | 4 | 5
  readonly tabLabel: string
  readonly title: string
  readonly channelBadge: string
  readonly hint: string
  readonly copyLabel: string
  readonly copyName: string
  readonly body: string
}

export interface CrowdfundingTierAvailabilityInput {
  readonly status: "active" | "retired"
  readonly quantity_limit: number | null
  readonly quantity_claimed: number
  readonly is_early_bird: boolean
  readonly available_until: string | null
}

export interface CrowdfundingTierAvailability {
  readonly hasActiveTiers: boolean
  readonly earlyBirdAvailable: boolean
}

/**
 * Derives whether a crowdfunding campaign currently has at least one active,
 * non-sold-out, non-expired reward tier (`hasActiveTiers`) and at least one
 * available Early Bird tier (`earlyBirdAvailable`). Treats `null`/`undefined`
 * tier lists fail-closed as `{ hasActiveTiers: false, earlyBirdAvailable: false }`.
 */
export function summarizeCrowdfundingTierAvailability(
  tiers: readonly CrowdfundingTierAvailabilityInput[] | null | undefined,
  now: Date = new Date()
): CrowdfundingTierAvailability {
  if (!tiers || tiers.length === 0) {
    return { hasActiveTiers: false, earlyBirdAvailable: false }
  }
  const nowMs = Number.isNaN(now.getTime()) ? Date.now() : now.getTime()
  let hasActiveTiers = false
  let earlyBirdAvailable = false

  for (const tier of tiers) {
    if (tier.status !== "active") continue
    if (tier.quantity_limit !== null && tier.quantity_claimed >= tier.quantity_limit) continue
    if (tier.available_until) {
      const expiresMs = Date.parse(tier.available_until)
      if (Number.isFinite(expiresMs) && expiresMs <= nowMs) continue
    }
    hasActiveTiers = true
    if (tier.is_early_bird) {
      earlyBirdAvailable = true
    }
  }

  return { hasActiveTiers, earlyBirdAvailable }
}

export interface CrowdfundingLaunchKitInput {
  readonly title: string
  readonly slug: string
  readonly type?: CampaignType
  readonly status: CampaignStatus
  readonly goalVnd?: number | null
  readonly stretchGoalVnd?: number | null
  /** True only when the campaign has at least one active, available reward tier. */
  readonly hasActiveTiers?: boolean
  /** True only when the campaign has at least one active, non-sold-out, non-expired Early Bird tier. */
  readonly earlyBirdAvailable?: boolean
  readonly raisedVnd?: number | null
  readonly backersCount?: number | null
  readonly startsAt?: string | null
  readonly endsAt?: string | null
  readonly paymentsStoppedAt?: string | null
  readonly origin?: string | null
  readonly now?: Date
}

export interface CrowdfundingLaunchKitModel {
  readonly origin: string
  readonly cleanTitle: string
  readonly campaignUrl: string
  readonly statementUrl: string | null
  readonly hasCanonicalCampaignUrl: boolean
  readonly defaultMilestone: CrowdfundingMilestoneId
  readonly milestones: readonly [
    CrowdfundingLaunchMilestone,
    CrowdfundingLaunchMilestone,
    CrowdfundingLaunchMilestone,
    CrowdfundingLaunchMilestone,
    CrowdfundingLaunchMilestone,
  ]
}

export const CROWDFUNDING_LAUNCH_KIT_CANONICAL_ORIGIN = CANONICAL_GIVE_SHARE_ORIGIN
export const CROWDFUNDING_LAUNCH_KIT_SLUG_MAX = 80
export const CROWDFUNDING_LAUNCH_KIT_TITLE_MAX = 120
export const CROWDFUNDING_FALLBACK_TITLE = "Dự án gọi vốn cộng đồng trên Give.vn"

const MAX_RAW_TITLE_CHARS = 1000
const MAX_SAFE_VND = 1_000_000_000_000_000
const HOURS_24_MS = 24 * 60 * 60 * 1000
const HOURS_48_MS = 48 * 60 * 60 * 1000
const COUNT_FORMAT = new Intl.NumberFormat("vi-VN")

const REDACT_SENTINEL = "\u0000"
const REDACT_SENTINEL_RE = /\u0000/g
const EXTRA_INVISIBLE_FILLERS_RE = /[\u115f\u1160\u17b4\u17b5\u2065\u206a-\u206f\uE000-\uF8FF]/g
const EM_DASH_RE = /\u2014/g
const PROTECTED_PLACEHOLDER_RE = /\u0001(\d+)\u0002/g

const URL_RE = /https?:\/\/[^\s<>"')\]}]+/gi
const ANGLE_EMAIL_RE = /<\s*[^\s@<>]+@[^\s@<>]+\.[^\s@<>]{2,}\s*>/g
const EMAIL_TOKEN_RE =
  /(^|[\s<>"'()[\],;:])(?:mailto:\s*)?[^\s@<>()[\],;:"']+@[^\s@<>()[\],;:"']+\.[^\s@<>()[\],;:"']{2,}/gi
const FALLBACK_EMAIL_RE = /\S*@\S*/g

const DIGIT_EMOJI_CLUSTER_RE = /(^|\D)(\d+(?:[\p{Extended_Pictographic}\p{Emoji_Modifier}\ufe0f\u200d]+\d+)+)/gu
const SPREAD_EMOJI_DIGITS_RE =
  /\+?\d(?:[\p{Extended_Pictographic}\p{Emoji_Modifier}\ufe0f\u200d\u20e3 .\-\u2010-\u2015\u2212]*\d){7,}(?:\ufe0f*\u20e3)?/gu
const EMOJI_OR_KEYCAP_RE = /[\p{Extended_Pictographic}\u20e3]/u

const PII_LABEL_CORE =
  "(?:số\\s+tài\\s+khoản|so\\s+tai\\s+khoan|tài\\s+khoản|tai\\s+khoan|STK|số\\s*TK|so\\s*TK|SOTK|TK|ACC|CCCD|CMND|SĐT|SDT|ĐTDĐ|DTDD|ĐT|DT|TEL|PHONE|Hotline|Zalo|LH|Liên\\s+hệ|Email|Mail|mailto|VCB|Vietcombank|TCB|Techcombank|BIDV|MB\\s*Bank|ACB|VPBank|TPBank|VietinBank|Agribank|Sacombank)"
const LABELED_DIGITS_RE = new RegExp(
  `(^|[^\\p{L}0-9])${PII_LABEL_CORE}(?:\\s*[:#.\\-=])?\\s*(?:\\+?\\d(?:[\\s./_,·\\-\\u2010-\\u2015\\u2212()\\[\\]]{0,4}\\d){7,})(?![A-Za-z0-9]|\\.\\d)`,
  "giu"
)
const LABELED_SENTINEL_RE = new RegExp(
  `(^|[^\\p{L}0-9])${PII_LABEL_CORE}(?:\\s*[:#.\\-=])?\\s*${REDACT_SENTINEL}`,
  "giu"
)

const MASKED_TOKEN_RE = /(?:\d{4}\*{4}\d{4}|\d{2}\*{4}\d{3}|\*{4}\d{2,4}|\*{4})/g
const VN_PHONE_RE =
  /(^|[^A-Za-z0-9*])(?:\+?84[\s.\-\u2010-\u2015\u2212]?0?|0)(?:[35789][\s.\-\u2010-\u2015\u2212]?\d(?:[\s.\-\u2010-\u2015\u2212]?\d){7}|2\d(?:[\s.\-\u2010-\u2015\u2212]?\d){8})(?![A-Za-z0-9]|\.\d)/g
const BRACKETED_VN_LANDLINE_RE = /\((?:\+?84[\s.-]?)?0?2\d{1,2}\)[\s.-]?\d(?:[\s.-]?\d){6,7}(?![A-Za-z0-9]|[\s.-]\d)/g
const FLEX_GROUPED_DIGITS_RE = /(?:[(\[]\s*)?\+?\d+(?:[\s./_,·\-\u2010-\u2015\u2212()[\]]{1,4}\d+)+(?:\s*[)\]])?/g
const ANY_8_PLUS_DIGITS_RE = /\d{8,}/g
const FALLBACK_LONG_DIGITS_RE = /\+?\d(?:[\s./_,·\-\u2010-\u2015\u2212()[\]]?\d){5,}/g

const BENIGN_TITLE_PATTERNS: readonly RegExp[] = [
  // Dates DD/MM/YYYY or YYYY-MM-DD (group 1 = boundary, group 2 = token)
  /(^|[^\d./-])((?:0?[1-9]|[12]\d|3[01])[./-](?:0?[1-9]|1[0-2])[./-](?:19|20)\d{2}|(?:19|20)\d{2}[./-](?:0?[1-9]|1[0-2])[./-](?:0?[1-9]|[12]\d|3[01]))(?![\d./-])/g,
  // Year ranges 2025-2026 / 2025/2026 (including U+2014 em-dash before normalization)
  /(^|[^\d./-])((?:19|20)\d{2}\s*[/\-\u2010-\u2014\u2212]\s*(?:19|20)\d{2})(?![\d./-])/g,
  // Formatted VND numbers 150.000.000 or 25,000,000
  /(^|[^\d.,])([1-9]\d{0,2}(?:\.\d{3}){2,}|[1-9]\d{0,2}(?:,\d{3}){2,})(?![\d.,])/g,
]

const EMPTY_BRACKETS_RE = /[([\uFF08]\s*[:.,\-\u2013·|/]*\s*[)\]\uFF09]/g
const LITERAL_REDACTED_TOKEN_RE = /\[\s*đã\s+ẩn\s*\]/giu
const ORPHAN_TRAILING_PII_LABEL_RE = new RegExp(
  `(?:^|[\\s\\-\\u2013,:;|/•·])${PII_LABEL_CORE}(?:\\s*[:#.\\-=])?\\s*$`,
  "iu"
)

const INTERNAL_JARGON_REPLACEMENTS: readonly [RegExp, string][] = [
  [/\b(?:NAPAS|DOSafe|Tingee|PayOS|Supabase|Vercel|Prisma|GraphQL)\b/gi, " "],
  [/\bDOS\s*Claw\b/gi, " "],
  [/\bDOS\.Me\b/gi, " "],
  [/\bgemini-[a-z0-9.-]+/gi, " "],
  [/0%\s*giữ\s*(?:hộ\s*)?tiền/gi, " "],
]

const SLUG_8_PLUS_DIGITS_RE = /\d{8,}/
const SLUG_GROUPED_DIGITS_RE = /\d+(?:-\d+)+/g
const SLUG_PII_DISQUALIFYING_PREFIX_RE =
  /(?:^|-)(?:so-tai-khoan|tai-khoan|so-tk|sotk|stk|tk|acc|cccd|cmnd|sdt|dtdd|dt|tel|phone|hotline|zalo|lien-he|lh|vcb|vietcombank|tcb|techcombank|bidv|mb-bank|mbbank|mb|acb|vpbank|tpbank|vietinbank|agribank|sacombank)-$/
const SLUG_BENIGN_DATE_RE =
  /(^|[a-z]-)((?:0?[1-9]|[12]\d|3[01])-(?:0?[1-9]|1[0-2])-(?:19|20)\d{2}|(?:19|20)\d{2}-(?:0?[1-9]|1[0-2])-(?:0?[1-9]|[12]\d|3[01]))(?=$|-[a-z])/g
const SLUG_BENIGN_YEAR_RANGE_RE = /(^|[a-z]-)((?:19|20)\d{2}-(?:19|20)\d{2})(?=$|-[a-z])/g
const SLUG_BENIGN_VND_ROUND_RE = /(^|[a-z]-)([1-9]\d{0,2}(?:-000){2,}(?:d|vnd|dong)?)(?=$|-[a-z])/g
const SLUG_UNFORMATTED_VND_RE = /(^|[a-z]-)([1-9]\d{1,5}000000)(?=-?vnd(?=$|-[a-z])|-(?:dong|d)(?=$|-[a-z]))/g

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
  let cleaned = raw.replace(EM_DASH_RE, " - ")
  for (let pass = 0; pass < 4; pass += 1) {
    const next = cleaned
      .replace(LITERAL_REDACTED_TOKEN_RE, " ")
      .replace(EMPTY_BRACKETS_RE, " ")
      .replace(ORPHAN_TRAILING_PII_LABEL_RE, " ")
    if (next === cleaned) break
    cleaned = next
  }
  return cleaned
    .replace(/\s+([,.;:!?])/g, "$1")
    .replace(/\s{2,}/g, " ")
    .replace(/^[\s\-\u2013·|,:;]+|[\s\-\u2013·|,:;]+$/g, "")
    .trim()
}

function replaceSlugTokenUnlessPiiPrefixed(input: string, regex: RegExp): string {
  return input.replace(new RegExp(regex.source, regex.flags), (full, lead: string, _token: string, offset: number) => {
    const prefix = input.slice(Math.max(0, offset - 32), offset + lead.length)
    if (SLUG_PII_DISQUALIFYING_PREFIX_RE.test(prefix)) return full
    return `${lead}x`
  })
}

function shieldBenignSlugTokens(slug: string): string {
  let out = slug.replace(
    new RegExp(SLUG_UNFORMATTED_VND_RE.source, SLUG_UNFORMATTED_VND_RE.flags),
    (full, lead: string, digits: string, offset: number) => {
      if (isLikelyVnIntlPhoneDigits(digits)) return full
      const prefix = slug.slice(Math.max(0, offset - 32), offset + lead.length)
      if (SLUG_PII_DISQUALIFYING_PREFIX_RE.test(prefix)) return full
      return `${lead}x`
    }
  )
  out = replaceSlugTokenUnlessPiiPrefixed(out, SLUG_BENIGN_DATE_RE)
  out = replaceSlugTokenUnlessPiiPrefixed(out, SLUG_BENIGN_YEAR_RANGE_RE)
  out = replaceSlugTokenUnlessPiiPrefixed(out, SLUG_BENIGN_VND_ROUND_RE)
  return out
}

function hasPiiDigitSequenceInSlug(slug: string): boolean {
  const shielded = shieldBenignSlugTokens(slug)
  if (SLUG_8_PLUS_DIGITS_RE.test(shielded)) return true
  const groupedRe = new RegExp(SLUG_GROUPED_DIGITS_RE.source, SLUG_GROUPED_DIGITS_RE.flags)
  for (const match of shielded.matchAll(groupedRe)) {
    const run = match[0]
    if (run && run.replace(/\D/g, "").length >= 8) return true
  }
  return false
}

/**
 * Sanitizes an origin strictly to `https://give.vn` (canonicalizing `www.give.vn`)
 * or a safe non-PII, non-`GV` `https://<sub >.give.vn` origin. Falls back to
 * `https://give.vn` for HTTP, third-party domains, preview aliases, credentials,
 * ports, or malformed strings.
 */
export function sanitizeCrowdfundingOrigin(origin?: string | null): string {
  return sanitizeGiveShareOrigin(origin)
}

/**
 * Validates a crowdfunding slug (`SLUG_PATTERN`, <= 80 chars, zero embedded
 * Decree-13 PII digits, zero `GV...` codes). Returns `null` when unsafe.
 */
export function sanitizeCrowdfundingSlug(slug: string | null | undefined): string | null {
  if (typeof slug !== "string") return null
  if (slug.length === 0 || slug.length > CROWDFUNDING_LAUNCH_KIT_SLUG_MAX) return null
  if (!SLUG_PATTERN.test(slug)) return null
  if (containsGvCode(slug)) return null
  if (hasPiiDigitSequenceInSlug(slug)) return null
  const shielded = shieldBenignSlugTokens(slug)
  const probeUrl = `${CROWDFUNDING_LAUNCH_KIT_CANONICAL_ORIGIN}/chien-dich/${shielded}`
  if (detectTextPiiKinds(shielded).length > 0 || detectTextPiiKinds(probeUrl).length > 0) {
    return null
  }
  return slug
}

/**
 * Resolves a safe canonical HTTPS URL for crowdfunding social posts.
 * Unsafe origins fall back to `https://give.vn`; unsafe/PII/`GV` slugs fall
 * back to the safe origin root (`https://give.vn`) without leaking the slug.
 */
export function resolveCrowdfundingLaunchUrl(
  slug: string | null | undefined,
  origin?: string | null
): { origin: string; safeSlug: string | null; campaignUrl: string; hasCanonicalCampaignUrl: boolean } {
  const safeOrigin = sanitizeCrowdfundingOrigin(origin)
  const safeSlug = sanitizeCrowdfundingSlug(slug)
  if (!safeSlug) {
    return {
      origin: safeOrigin,
      safeSlug: null,
      campaignUrl: safeOrigin,
      hasCanonicalCampaignUrl: false,
    }
  }
  return {
    origin: safeOrigin,
    safeSlug,
    campaignUrl: `${safeOrigin}/chien-dich/${safeSlug}`,
    hasCanonicalCampaignUrl: true,
  }
}

/**
 * Scrubs Decree 13 PII (phones, landlines, bracketed mobiles, emails, CCCD,
 * 8+ digit accounts, emoji/keycap-split digits), `GV...` codes, raw URLs,
 * U+2014 em-dashes, invisible/control chars, and internal vendor jargon from a
 * crowdfunding title. Lookbehind-free (Safari < 16.4 safe).
 */
export function scrubCrowdfundingTitle(
  rawTitle: string | null | undefined,
  maxChars = CROWDFUNDING_LAUNCH_KIT_TITLE_MAX
): string {
  if (typeof rawTitle !== "string") return ""
  const normalized = stripControlChars(
    rawTitle
      .slice(0, MAX_RAW_TITLE_CHARS)
      .normalize("NFKC")
      .replace(INVISIBLE_CHARS_RE, "")
      .replace(EXTRA_INVISIBLE_FILLERS_RE, "")
  )
  if (!normalized) return ""

  let cleaned = normalized.replace(/["“”]/g, "")

  if (cleaned.includes("://")) {
    cleaned = cleaned.replace(URL_RE, " ")
  }
  if (cleaned.includes("@")) {
    cleaned = cleaned
      .replace(ANGLE_EMAIL_RE, ` ${REDACT_SENTINEL} `)
      .replace(EMAIL_TOKEN_RE, (_full, lead: string) => `${lead} ${REDACT_SENTINEL} `)
  }

  cleaned = replaceGvCodes(cleaned, ` ${REDACT_SENTINEL} `)
  cleaned = replaceBracketedVnMobiles(cleaned, ` ${REDACT_SENTINEL} `)
  cleaned = cleaned.replace(DIGIT_EMOJI_CLUSTER_RE, (full, lead: string, cluster: string) =>
    cluster.replace(/\D/g, "").length >= 8 ? `${lead} ${REDACT_SENTINEL} ` : full
  )

  cleaned = cleaned.replace(LABELED_DIGITS_RE, (_full, lead: string) => `${lead} ${REDACT_SENTINEL} `)

  const protectedTokens: string[] = []
  for (const pattern of BENIGN_TITLE_PATTERNS) {
    cleaned = cleaned.replace(new RegExp(pattern.source, pattern.flags), (full, lead: string, token: string) => {
      if (lead === "+" || isLikelyVnIntlPhoneDigits(token.replace(/\D/g, ""))) {
        return full
      }
      const idx = protectedTokens.length
      protectedTokens.push(token)
      return `${lead}\u0001${idx}\u0002`
    })
  }

  const maskResult = maskStatementDescription(cleaned)
  if (maskResult.redactions > 0) {
    cleaned = maskResult.masked.replace(MASKED_TOKEN_RE, ` ${REDACT_SENTINEL} `)
  }

  cleaned = cleaned
    .replace(BRACKETED_VN_LANDLINE_RE, ` ${REDACT_SENTINEL} `)
    .replace(VN_PHONE_RE, (_full, lead: string) => `${lead} ${REDACT_SENTINEL} `)
    .replace(FLEX_GROUPED_DIGITS_RE, (match) => (match.replace(/\D/g, "").length >= 8 ? ` ${REDACT_SENTINEL} ` : match))
    .replace(ANY_8_PLUS_DIGITS_RE, ` ${REDACT_SENTINEL} `)
    .replace(LABELED_SENTINEL_RE, (_full, lead: string) => `${lead} `)
    .replace(REDACT_SENTINEL_RE, " ")
    .replace(PROTECTED_PLACEHOLDER_RE, (_full, idxStr: string) => protectedTokens[Number(idxStr)] ?? "")

  for (const [pattern, replacement] of INTERNAL_JARGON_REPLACEMENTS) {
    cleaned = cleaned.replace(pattern, replacement)
  }

  cleaned = cleanDanglingPunctuation(cleaned)
  if (!cleaned) return ""

  if (detectTextPiiKinds(cleaned).length > 0 || containsGvCode(cleaned)) {
    cleaned = replaceGvCodes(cleaned, ` ${REDACT_SENTINEL} `)
      .replace(SPREAD_EMOJI_DIGITS_RE, (match) =>
        EMOJI_OR_KEYCAP_RE.test(match) && detectTextPiiKinds(match).length > 0 ? ` ${REDACT_SENTINEL} ` : match
      )
      .replace(FALLBACK_EMAIL_RE, ` ${REDACT_SENTINEL} `)
      .replace(FALLBACK_LONG_DIGITS_RE, (match) =>
        detectTextPiiKinds(match).length > 0 ? ` ${REDACT_SENTINEL} ` : match
      )
      .replace(LABELED_SENTINEL_RE, (_full, lead: string) => `${lead} `)
      .replace(REDACT_SENTINEL_RE, " ")
    cleaned = cleanDanglingPunctuation(cleaned)
    if (!cleaned) return ""
  }

  const bounded = cleanDanglingPunctuation(truncateCodePoints(cleaned, maxChars))
  if (!bounded || detectTextPiiKinds(bounded).length > 0 || containsGvCode(bounded) || bounded.includes("\u2014")) {
    return ""
  }
  return bounded
}

function normalizePositiveVnd(value: number | null | undefined): number | null {
  if (typeof value !== "number" || !Number.isFinite(value)) return null
  const rounded = Math.round(value)
  if (rounded <= 0 || rounded > MAX_SAFE_VND) return null
  return rounded
}

function normalizeNonNegativeVnd(value: number | null | undefined): number | null {
  if (typeof value !== "number" || !Number.isFinite(value)) return null
  const rounded = Math.round(value)
  if (rounded < 0 || rounded > MAX_SAFE_VND) return null
  return rounded
}

function normalizePositiveCount(value: number | null | undefined): number | null {
  if (typeof value !== "number" || !Number.isFinite(value)) return null
  const rounded = Math.round(value)
  if (rounded <= 0 || rounded > Number.MAX_SAFE_INTEGER) return null
  return rounded
}

function formatCleanVnd(amount: number): string {
  return formatVnd(amount)
    .replace(/\u00a0/g, " ")
    .replace(EM_DASH_RE, "-")
}

function parseValidTimestamp(iso: string | null | undefined): number | null {
  if (typeof iso !== "string" || !iso.trim()) return null
  const ms = Date.parse(iso)
  return Number.isNaN(ms) ? null : ms
}

function formatSafeDate(iso: string | null | undefined): string | null {
  const ms = parseValidTimestamp(iso)
  if (ms === null) return null
  return formatDate(new Date(ms).toISOString()).replace(EM_DASH_RE, "-")
}

/**
 * Auto-selects the most relevant default milestone tab for a crowdfunding
 * campaign based on its current status, schedule, and public funding progress:
 * - `approved` (and pre-live drafts): `prelaunch_waitlist` (or `countdown_24h`
 *   when `startsAt` is within the next 24 hours).
 * - `live`: `last_call_48h` when `endsAt` is within the final 48 hours;
 *   `milestone_stretch` when progress >= 50%; otherwise `launch_day`.
 * - `settling` / `succeeded` / `closed` / `failed`: `milestone_stretch`.
 */
export function selectDefaultCrowdfundingMilestone({
  status,
  goalVnd = null,
  raisedVnd = null,
  startsAt = null,
  endsAt = null,
  now = new Date(),
}: Pick<
  CrowdfundingLaunchKitInput,
  "status" | "goalVnd" | "raisedVnd" | "startsAt" | "endsAt" | "now"
>): CrowdfundingMilestoneId {
  const nowMs = Number.isNaN(now.getTime()) ? Date.now() : now.getTime()

  if (status === "approved" || status === "draft" || status === "in_review" || status === "changes_requested") {
    const startsAtMs = parseValidTimestamp(startsAt)
    if (startsAtMs !== null) {
      const remainingToStart = startsAtMs - nowMs
      if (remainingToStart > 0 && remainingToStart <= HOURS_24_MS) {
        return "countdown_24h"
      }
    }
    return "prelaunch_waitlist"
  }

  if (status === "live") {
    const endsAtMs = parseValidTimestamp(endsAt)
    if (endsAtMs !== null) {
      const remainingToEnd = endsAtMs - nowMs
      if (remainingToEnd > 0 && remainingToEnd <= HOURS_48_MS) {
        return "last_call_48h"
      }
    }
    const safeGoal = normalizePositiveVnd(goalVnd)
    const safeRaised = normalizeNonNegativeVnd(raisedVnd)
    if (safeGoal !== null && safeRaised !== null && progressPercent(safeRaised, safeGoal) >= 50) {
      return "milestone_stretch"
    }
    return "launch_day"
  }

  return "milestone_stretch"
}

interface MilestoneBodyContext {
  readonly displayTitle: string
  readonly goalVnd: number | null
  readonly stretchGoalVnd: number | null
  readonly hasStretchGoal: boolean
  readonly stretchGoalReached: boolean
  readonly hasActiveTiers: boolean
  readonly earlyBirdAvailable: boolean
  readonly raisedVnd: number | null
  readonly percent: number | null
  readonly backersCount: number | null
  readonly startDateText: string | null
  readonly endDateText: string | null
  readonly campaignUrl: string
  readonly statementUrl: string | null
}

function buildProgressSummary(ctx: MilestoneBodyContext): string | null {
  const backersSuffix = ctx.backersCount !== null ? ` từ ${COUNT_FORMAT.format(ctx.backersCount)} người đồng hành` : ""
  if (ctx.raisedVnd !== null && ctx.goalVnd !== null && ctx.percent !== null) {
    return `Tiến độ hiện tại: ${formatCleanVnd(ctx.raisedVnd)} / ${formatCleanVnd(ctx.goalVnd)} (${ctx.percent}%)${backersSuffix}.`
  }
  if (ctx.goalVnd !== null) {
    return `Mục tiêu gọi vốn: ${formatCleanVnd(ctx.goalVnd)}${backersSuffix}.`
  }
  if (ctx.backersCount !== null) {
    return `Đã có ${COUNT_FORMAT.format(ctx.backersCount)} người đồng hành cùng dự án.`
  }
  return null
}

function buildLinksBlock(campaignUrl: string, statementUrl: string | null, primaryLabel: string): string {
  if (statementUrl) {
    return `${primaryLabel}: ${campaignUrl}\nTheo dõi sổ cái minh bạch: ${statementUrl}`
  }
  return `${primaryLabel}: ${campaignUrl}`
}

function buildPrelaunchWaitlistBody(ctx: MilestoneBodyContext): string {
  const datePart = ctx.startDateText ? ` (dự kiến mở ngày ${ctx.startDateText})` : ""
  const goalLine = ctx.goalVnd !== null ? `Mục tiêu gọi vốn dự kiến: ${formatCleanVnd(ctx.goalVnd)}.` : null
  const previewParagraph = ctx.earlyBirdAvailable
    ? 'Tụi mình sắp chính thức mở gọi vốn cộng đồng trên Give.vn! Mời bạn xem trước câu chuyện dự án, danh sách quà tri ân và bấm "Nhận thông báo khi mở" để vào danh sách VIP Waitlist nhận tin sớm nhất khi mở suất Early Bird.'
    : ctx.hasActiveTiers
      ? 'Tụi mình sắp chính thức mở gọi vốn cộng đồng trên Give.vn! Mời bạn xem trước câu chuyện dự án, danh sách quà tri ân và bấm "Nhận thông báo khi mở" để vào danh sách VIP Waitlist nhận tin sớm nhất ngay khi dự án mở gọi vốn.'
      : 'Tụi mình sắp chính thức mở gọi vốn cộng đồng trên Give.vn! Mời bạn xem trước câu chuyện, kế hoạch triển khai và bấm "Nhận thông báo khi mở" để vào danh sách VIP Waitlist nhận tin sớm nhất ngay khi dự án mở gọi vốn.'

  return [
    `[Sắp ra mắt - VIP Waitlist] ${ctx.displayTitle}${datePart}`,
    goalLine,
    previewParagraph,
    "Gọi vốn minh bạch trên Give.vn: 0% phí nền tảng, chỉ triển khai khi đạt 100% mục tiêu và công khai toàn bộ tiến độ trên sổ cái.",
    `Xem trước & đăng ký VIP Waitlist: ${ctx.campaignUrl}`,
  ]
    .filter((line): line is string => Boolean(line))
    .join("\n\n")
}

function buildCountdown24hBody(ctx: MilestoneBodyContext): string {
  const datePart = ctx.startDateText ? ` vào ngày ${ctx.startDateText}` : ""
  const goalLine = ctx.goalVnd !== null ? `Mục tiêu gọi vốn: ${formatCleanVnd(ctx.goalVnd)}.` : null
  const reminderParagraph = ctx.earlyBirdAvailable
    ? "Các suất quà Early Bird giới hạn sẽ mở ngay từ phút đầu tiên. Mời bạn xem trước các gói quà tri ân và lưu sẵn đường dẫn để không bỏ lỡ ưu đãi dành cho người đồng hành sớm nhất."
    : ctx.hasActiveTiers
      ? "Mời bạn xem trước các gói quà tri ân và lưu sẵn đường dẫn để đồng hành ngay từ phút đầu tiên khi dự án chính thức mở gọi vốn."
      : "Mời bạn xem trước câu chuyện dự án và lưu sẵn đường dẫn để trở thành những người đồng hành đầu tiên ngay khi dự án chính thức mở gọi vốn."

  return [
    `[Đếm ngược 24 giờ trước giờ G] ${ctx.displayTitle}`,
    `Chỉ còn 24 giờ nữa dự án sẽ chính thức mở gọi vốn trên Give.vn${datePart}!${goalLine ? ` ${goalLine}` : ""}`,
    reminderParagraph,
    "0% phí nền tảng · Minh bạch sổ cái công khai · Chỉ triển khai khi đạt 100% mục tiêu.",
    `Lưu link & nhận thông báo giờ mở: ${ctx.campaignUrl}`,
  ].join("\n\n")
}

function buildLaunchDayBody(ctx: MilestoneBodyContext): string {
  const progressLine = buildProgressSummary(ctx)
  const headline = ctx.earlyBirdAvailable
    ? `[Chính thức mở gọi vốn - Early Bird] ${ctx.displayTitle}`
    : `[Chính thức mở gọi vốn] ${ctx.displayTitle}`
  const introParagraph = ctx.earlyBirdAvailable
    ? "Dự án đã chính thức mở gọi vốn trên Give.vn! Các suất quà Early Bird với mức tri ân tốt nhất đang mở cho những người đồng hành đầu tiên."
    : ctx.hasActiveTiers
      ? "Dự án đã chính thức mở gọi vốn trên Give.vn! Mời bạn xem câu chuyện dự án, chọn gói quà tri ân phù hợp và đồng hành từ ngày đầu tiên."
      : "Dự án đã chính thức mở gọi vốn trên Give.vn! Mời bạn xem câu chuyện, lộ trình thực hiện và đồng hành cùng dự án từ ngày đầu tiên."
  const trustLine = ctx.hasActiveTiers
    ? "0% phí nền tảng · Cam kết quà tri ân minh bạch, chỉ chuyển tiền triển khai khi đạt 100% mục tiêu và cập nhật công khai toàn bộ tiến độ trên sổ cái."
    : "0% phí nền tảng · Cam kết đồng hành minh bạch, chỉ chuyển tiền triển khai khi đạt 100% mục tiêu và cập nhật công khai toàn bộ tiến độ trên sổ cái."
  const ctaLabel = ctx.earlyBirdAvailable ? "Xem chi tiết & chốt suất Early Bird" : "Xem chi tiết & đồng hành ngay"

  return [
    headline,
    progressLine,
    introParagraph,
    trustLine,
    buildLinksBlock(ctx.campaignUrl, ctx.statementUrl, ctaLabel),
  ]
    .filter((line): line is string => Boolean(line))
    .join("\n\n")
}

function buildMilestoneStretchBody(ctx: MilestoneBodyContext): string {
  const stretchSuffix = ctx.hasStretchGoal ? " & Stretch Goal" : ""
  const headline = ctx.stretchGoalReached
    ? `[Đã đạt Stretch Goal] ${ctx.displayTitle}`
    : ctx.percent !== null && ctx.percent >= 100
      ? ctx.hasStretchGoal
        ? `[Đạt 100% mục tiêu - Mở khóa Stretch Goal] ${ctx.displayTitle}`
        : `[Đạt 100% mục tiêu] ${ctx.displayTitle}`
      : ctx.percent !== null && ctx.percent >= 50
        ? `[Vượt mốc ${ctx.percent}% - Hướng tới 100%${stretchSuffix}] ${ctx.displayTitle}`
        : `[Cập nhật cột mốc 50% / 100%${stretchSuffix}] ${ctx.displayTitle}`

  const progressLine = buildProgressSummary(ctx)
  const stretchGoalLine =
    ctx.hasStretchGoal && ctx.stretchGoalVnd !== null
      ? ctx.stretchGoalReached
        ? `Mục tiêu mở rộng (Stretch Goal) đã đạt: ${formatCleanVnd(ctx.stretchGoalVnd)}.`
        : `Mục tiêu mở rộng (Stretch Goal): ${formatCleanVnd(ctx.stretchGoalVnd)}.`
      : null

  const thankYouParagraph = ctx.stretchGoalReached
    ? "Cảm ơn cộng đồng đã giúp dự án vượt cả mục tiêu mở rộng (Stretch Goal)! Tụi mình rất trân trọng sự tin tưởng của toàn bộ người đồng hành và sẽ cập nhật sát sao từng bước triển khai công khai."
    : ctx.percent !== null && ctx.percent >= 100
      ? ctx.hasStretchGoal
        ? "Cảm ơn cộng đồng đã giúp dự án chạm mốc 100% mục tiêu! Tụi mình chính thức kích hoạt chặng Stretch Goal để nâng cấp thêm giá trị cho toàn bộ người đồng hành."
        : ctx.hasActiveTiers
          ? "Cảm ơn cộng đồng đã giúp dự án chạm mốc 100% mục tiêu! Các gói quà tri ân vẫn đang mở cho những bạn muốn đồng hành trước khi đợt gọi vốn khép lại."
          : "Cảm ơn cộng đồng đã giúp dự án chạm mốc 100% mục tiêu! Dự án vẫn đang mở nhận cam kết đồng hành trước khi đợt gọi vốn khép lại."
      : ctx.hasStretchGoal
        ? "Cảm ơn mọi người đã tin tưởng đồng hành cùng dự án trên Give.vn! Mỗi lượt ủng hộ và chia sẻ lúc này đều đưa dự án tiến gần hơn tới cột mốc tiếp theo và mở khóa quyền lợi Stretch Goal cho cả cộng đồng."
        : "Cảm ơn mọi người đã tin tưởng đồng hành cùng dự án trên Give.vn! Mỗi lượt ủng hộ và chia sẻ lúc này đều giúp dự án tiến gần hơn tới 100% mục tiêu để chính thức triển khai."

  return [
    headline,
    progressLine,
    stretchGoalLine,
    thankYouParagraph,
    "Mọi cam kết và tiến độ cột mốc đều được ghi nhận minh bạch trên sổ cái công khai Give.vn (0% phí nền tảng).",
    buildLinksBlock(ctx.campaignUrl, ctx.statementUrl, "Xem cột mốc & đồng hành ngay"),
  ]
    .filter((line): line is string => Boolean(line))
    .join("\n\n")
}

function buildLastCall48hBody(ctx: MilestoneBodyContext): string {
  const endPart = ctx.endDateText ? ` (đóng gọi vốn ngày ${ctx.endDateText})` : ""
  const progressLine = buildProgressSummary(ctx)
  const closingParagraph = ctx.hasActiveTiers
    ? "Chỉ còn 48 giờ cuối cùng trước khi đợt gọi vốn cộng đồng khép lại! Đây là cơ hội cuối để sở hữu các gói quà tri ân dành riêng cho người đồng hành đợt đầu trên Give.vn."
    : "Chỉ còn 48 giờ cuối cùng trước khi đợt gọi vốn cộng đồng khép lại! Đây là cơ hội cuối để bạn đồng hành cùng dự án trong đợt gọi vốn này trên Give.vn."

  return [
    `[48 giờ cuối - Last Call] ${ctx.displayTitle}${endPart}`,
    progressLine,
    closingParagraph,
    "0% phí nền tảng · Sổ cái công khai minh bạch · Cảm ơn bạn đã lan tỏa dự án trong chặng nước rút.",
    buildLinksBlock(ctx.campaignUrl, ctx.statementUrl, "Chốt suất đồng hành trước khi đóng"),
  ]
    .filter((line): line is string => Boolean(line))
    .join("\n\n")
}

function isPostClean(body: string, campaignUrl: string, statementUrl: string | null): boolean {
  if (body.includes("\u2014")) return false
  let probe = body
  if (statementUrl) {
    probe = probe.replaceAll(statementUrl, CROWDFUNDING_LAUNCH_KIT_CANONICAL_ORIGIN)
  }
  probe = probe.replaceAll(campaignUrl, CROWDFUNDING_LAUNCH_KIT_CANONICAL_ORIGIN)
  return detectTextPiiKinds(probe).length === 0 && !containsGvCode(probe)
}

function buildSafeMilestoneBody(
  builder: (ctx: MilestoneBodyContext) => string,
  ctx: MilestoneBodyContext,
  fallbackCtx: MilestoneBodyContext
): string {
  const candidate = builder(ctx)
  if (isPostClean(candidate, ctx.campaignUrl, ctx.statementUrl)) {
    return candidate
  }
  const fallbackCandidate = builder(fallbackCtx)
  if (isPostClean(fallbackCandidate, fallbackCtx.campaignUrl, fallbackCtx.statementUrl)) {
    return fallbackCandidate
  }
  // Last-resort guaranteed clean fallback with root canonical URL only
  return builder({
    ...fallbackCtx,
    campaignUrl: CROWDFUNDING_LAUNCH_KIT_CANONICAL_ORIGIN,
    statementUrl: null,
  }).replace(EM_DASH_RE, "-")
}

/**
 * Active crowdfunding launch statuses eligible for promotional launch posts.
 * Halted (`paymentsStoppedAt`), expired (`endsAt <= now`), and post-live
 * archival statuses (`settling`, `succeeded`, `failed`, `closed`, `suspended`,
 * `cancelled`) return `null` so closed campaigns never receive active
 * fundraising CTAs.
 */
function isActiveCrowdfundingLaunchStage(
  input: Pick<CrowdfundingLaunchKitInput, "status" | "endsAt" | "paymentsStoppedAt">,
  now: Date
): boolean {
  if (input.paymentsStoppedAt != null) return false
  if (input.status === "approved") return true
  if (input.status !== "live") return false
  const endsAtMs = parseValidTimestamp(input.endsAt)
  if (endsAtMs !== null && endsAtMs <= now.getTime()) return false
  return true
}

/**
 * Builds the 5-milestone Vietnamese crowdfunding social launch kit for active
 * (`approved` pre-launch or active `live`) `back` campaigns (Give v141D,
 * DOS/Give#1837). Returns `null` for `give` campaigns or ended/halted campaigns.
 */
export function buildCrowdfundingLaunchKit(input: CrowdfundingLaunchKitInput): CrowdfundingLaunchKitModel | null {
  if (input.type === "give") return null
  const now = input.now && !Number.isNaN(input.now.getTime()) ? input.now : new Date()
  if (!isActiveCrowdfundingLaunchStage(input, now)) return null

  const { origin, safeSlug, campaignUrl, hasCanonicalCampaignUrl } = resolveCrowdfundingLaunchUrl(
    input.slug,
    input.origin
  )
  const statementUrl = safeSlug && isPublicStatus(input.status) ? `${campaignUrl}/sao-ke` : null
  const scrubbedTitle = scrubCrowdfundingTitle(input.title)
  const cleanTitle = scrubbedTitle || CROWDFUNDING_FALLBACK_TITLE

  const goalVnd = normalizePositiveVnd(input.goalVnd)
  const rawStretchGoal = normalizePositiveVnd(input.stretchGoalVnd)
  const hasStretchGoal = rawStretchGoal !== null && goalVnd !== null && rawStretchGoal > goalVnd
  const stretchGoalVnd = hasStretchGoal ? rawStretchGoal : null
  const raisedVnd = normalizeNonNegativeVnd(input.raisedVnd)
  const stretchGoalReached =
    hasStretchGoal && stretchGoalVnd !== null && raisedVnd !== null && raisedVnd >= stretchGoalVnd
  const earlyBirdAvailable = input.earlyBirdAvailable === true
  const hasActiveTiers = input.hasActiveTiers === true || earlyBirdAvailable
  const percent = goalVnd !== null && raisedVnd !== null ? progressPercent(raisedVnd, goalVnd) : null
  const backersCount = normalizePositiveCount(input.backersCount)
  const startDateText = formatSafeDate(input.startsAt)
  const endDateText = formatSafeDate(input.endsAt)

  const defaultMilestone = selectDefaultCrowdfundingMilestone({
    status: input.status,
    goalVnd,
    raisedVnd,
    startsAt: input.startsAt,
    endsAt: input.endsAt,
    now,
  })

  const ctx: MilestoneBodyContext = {
    displayTitle: cleanTitle,
    goalVnd,
    stretchGoalVnd,
    hasStretchGoal,
    stretchGoalReached,
    hasActiveTiers,
    earlyBirdAvailable,
    raisedVnd,
    percent,
    backersCount,
    startDateText,
    endDateText,
    campaignUrl,
    statementUrl,
  }

  const fallbackCtx: MilestoneBodyContext = {
    ...ctx,
    displayTitle: CROWDFUNDING_FALLBACK_TITLE,
  }

  const milestone1Hint = earlyBirdAvailable
    ? "Đăng trước ngày mở 7-14 ngày để gom danh sách VIP Waitlist đón suất Early Bird ngay khi khai màn."
    : "Đăng trước ngày mở 7-14 ngày để gom danh sách VIP Waitlist nhận thông báo ngay khi dự án khai màn."
  const milestone2Hint = earlyBirdAvailable
    ? "Đăng trước giờ mở chính thức đúng 24 giờ để nhắc cộng đồng xem trước các gói quà Early Bird."
    : hasActiveTiers
      ? "Đăng trước giờ mở chính thức đúng 24 giờ để nhắc cộng đồng xem trước các gói quà tri ân và lưu link dự án."
      : "Đăng trước giờ mở chính thức đúng 24 giờ để nhắc cộng đồng lưu link và đón chờ giờ mở gọi vốn."
  const milestone3Title = earlyBirdAvailable
    ? "Ngày ra mắt (Mở suất Early Bird)"
    : "Ngày ra mắt (Chính thức mở gọi vốn)"
  const milestone3Hint = earlyBirdAvailable
    ? "Đăng ngay trong 2-4 giờ đầu khi vừa mở gọi vốn để tạo đà với các suất quà Early Bird giới hạn."
    : "Đăng ngay trong 2-4 giờ đầu khi vừa mở gọi vốn để tạo đà từ những người đồng hành đầu tiên."
  const milestone3CopyName = earlyBirdAvailable
    ? "bài đăng ngày ra mắt mở suất Early Bird"
    : "bài đăng ngày ra mắt chính thức mở gọi vốn"
  const milestone4Title = hasStretchGoal ? "Đạt mốc 50% / 100% & Mở khóa Stretch Goal" : "Đạt mốc 50% / 100% mục tiêu"
  const milestone4Hint = hasStretchGoal
    ? "Đăng khi vượt mốc 50%, chạm 100% hoặc mở khóa Stretch Goal để cảm ơn cộng đồng và kéo thêm lượt ủng hộ."
    : "Đăng khi vượt mốc 50% hoặc chạm 100% mục tiêu để cảm ơn cộng đồng và kêu gọi thêm người đồng hành."
  const milestone4CopyName = hasStretchGoal
    ? "bài đăng đạt mốc 50% 100% và mở khóa Stretch Goal"
    : "bài đăng đạt mốc 50% 100% mục tiêu"
  const milestone5Hint = hasActiveTiers
    ? "Đăng khi còn 48 giờ cuối để nhắc cộng đồng chốt gói quà tri ân trước khi hết hạn gọi vốn."
    : "Đăng khi còn 48 giờ cuối để nhắc cộng đồng đồng hành trước khi hết hạn gọi vốn."

  const milestones: readonly [
    CrowdfundingLaunchMilestone,
    CrowdfundingLaunchMilestone,
    CrowdfundingLaunchMilestone,
    CrowdfundingLaunchMilestone,
    CrowdfundingLaunchMilestone,
  ] = [
    {
      id: "prelaunch_waitlist",
      stepNumber: 1,
      tabLabel: "1. Sắp ra mắt",
      title: "Mở trang Sắp ra mắt (Pre-Launch VIP Waitlist)",
      channelBadge: "Facebook · Zalo · Threads",
      hint: milestone1Hint,
      copyLabel: "Sao chép bài Sắp ra mắt",
      copyName: "bài đăng mở trang Sắp ra mắt VIP Waitlist",
      body: buildSafeMilestoneBody(buildPrelaunchWaitlistBody, ctx, fallbackCtx),
    },
    {
      id: "countdown_24h",
      stepNumber: 2,
      tabLabel: "2. Đếm ngược 24h",
      title: "Đếm ngược 24 giờ trước giờ G",
      channelBadge: "Facebook · Zalo · Discord",
      hint: milestone2Hint,
      copyLabel: "Sao chép bài Đếm ngược 24h",
      copyName: "bài đăng đếm ngược 24 giờ trước giờ G",
      body: buildSafeMilestoneBody(buildCountdown24hBody, ctx, fallbackCtx),
    },
    {
      id: "launch_day",
      stepNumber: 3,
      tabLabel: "3. Ngày ra mắt",
      title: milestone3Title,
      channelBadge: "Facebook · Zalo · Threads",
      hint: milestone3Hint,
      copyLabel: "Sao chép bài Ngày ra mắt",
      copyName: milestone3CopyName,
      body: buildSafeMilestoneBody(buildLaunchDayBody, ctx, fallbackCtx),
    },
    {
      id: "milestone_stretch",
      stepNumber: 4,
      tabLabel: "4. Mốc 50% / 100%",
      title: milestone4Title,
      channelBadge: "Facebook · Zalo · Discord",
      hint: milestone4Hint,
      copyLabel: "Sao chép bài Cột mốc",
      copyName: milestone4CopyName,
      body: buildSafeMilestoneBody(buildMilestoneStretchBody, ctx, fallbackCtx),
    },
    {
      id: "last_call_48h",
      stepNumber: 5,
      tabLabel: "5. 48 giờ cuối",
      title: "48 giờ cuối (Last Call trước khi đóng gọi vốn)",
      channelBadge: "Facebook · Zalo · Threads",
      hint: milestone5Hint,
      copyLabel: "Sao chép bài 48 giờ cuối",
      copyName: "bài đăng 48 giờ cuối trước khi đóng gọi vốn",
      body: buildSafeMilestoneBody(buildLastCall48hBody, ctx, fallbackCtx),
    },
  ]

  return {
    origin,
    cleanTitle,
    campaignUrl,
    statementUrl,
    hasCanonicalCampaignUrl,
    defaultMilestone,
    milestones,
  }
}
