import "server-only"

import { classifyLinkTarget } from "@/lib/ai-screening/link-target"
import { maskUrlForDisplay, scrubPiiForDisplay } from "@/lib/ai-screening/report-breakdown"
import {
  dosafeBankCodeFromBin,
  maskBankAccountForDisplay,
  riskLevelFromScore,
  SCREENING_DISCLAIMER_VI,
  SCREENING_PILLARS,
  trustLabelFromRiskLevel,
  type DosafeEntityVerdict,
  type PillarSummary,
  type RiskSignal,
  type ScreeningCompletenessSummary,
  type ScreeningInput,
  type ScreeningLinkFetchStatus,
  type ScreeningLinkInspectionSummary,
  type ScreeningPillar,
  type ScreeningReport,
} from "@/lib/ai-screening/types"
import type { Db } from "@/lib/campaigns"

import { redactPiiForLlm, runAiCampaignAudit, type AiAuditLinkContext, type AiAuditorDeps } from "./ai-auditor"
import { evaluateBankLayer } from "./bank-layer"
import { evaluateConsistencySignals } from "./consistency-layer"
import { evaluateContentLayer, extractExternalUrls } from "./content-layer"
import { runGiveDbCrossCheck } from "./db-crosscheck"
import {
  checkDosafeEntity,
  checkDosafeUrl,
  formatDosafeBankAccountEntityId,
  type DosafeCallResult,
  type DosafeCheckOptions,
} from "./dosafe-client"
import {
  inspectCampaignLink,
  validateUrlSyntaxForSsrf,
  type LinkInspectionResult,
  type LinkInspectorDeps,
} from "./link-inspector"
import { evaluateOrganizerLayer, parseOrganizerSocialTarget, type ParsedSocialTarget } from "./organizer-layer"
import { evaluatePhoneLayer, normalizeVnPhone } from "./phone-layer"

export const DOSAFE_MAX_CALLS_PER_SCREENING = 5
const MIN_SCREENABLE_ORG_NAME_CHARS = 6
const MIN_SINGLE_TOKEN_ORG_NAME_CHARS = 10
const MAX_EXPLICIT_ORG_NAME_CHARS = 300

const EXPLICIT_ORG_ACCENTED_PHRASES: readonly (readonly string[])[] = [
  ["công", "ty"],
  ["cổ", "phần"],
  ["trách", "nhiệm", "hữu", "hạn"],
  ["tổ", "chức"],
  ["tập", "đoàn"],
  ["doanh", "nghiệp"],
  ["bệnh", "viện"],
  ["hợp", "tác", "xã"],
  ["hiệp", "hội"],
  ["chi", "hội"],
  ["tổng", "hội"],
]

const EXPLICIT_ORG_UNACCENTED_ANYWHERE_PHRASES: readonly (readonly string[])[] = [
  ["trach", "nhiem", "huu", "han"],
  ["tap", "doan"],
  ["doanh", "nghiep"],
  ["benh", "vien"],
  ["hop", "tac", "xa"],
]

const EXPLICIT_ORG_UNACCENTED_LEADING_3_PHRASES: readonly (readonly string[])[] = [
  ["cong", "ty"],
  ["trung", "tam"],
  ["hiep", "hoi"],
  ["chi", "hoi"],
]

const EXPLICIT_ORG_UNACCENTED_LEADING_4_PHRASES: readonly (readonly string[])[] = [
  ["to", "chuc"],
  ["tong", "hoi"],
]

const VN_PERSONAL_MIDDLE_NAME_TOKENS = new Set(["văn", "thị", "van", "thi"])

const EXPLICIT_ORG_UNAMBIGUOUS_TOKENS = new Set([
  "cty",
  "tnhh",
  "htx",
  "dntn",
  "dnxh",
  "foundation",
  "association",
  "charity",
  "organization",
  "organisation",
  "corporation",
  "company",
  "limited",
  "ltd",
  "llc",
  "jsc",
  "corp",
])

const SCHOOL_MULTI_TOKEN_QUALIFIERS: readonly (readonly string[])[] = [
  ["tieu", "hoc"],
  ["dai", "hoc"],
  ["cao", "dang"],
  ["mam", "non"],
  ["mau", "giao"],
  ["pho", "thong"],
  ["trung", "hoc"],
  ["trung", "cap"],
  ["noi", "tru"],
  ["dan", "toc"],
  ["quoc", "te"],
  ["lien", "cap"],
  ["day", "nghe"],
  ["chuyen", "biet"],
]

const SCHOOL_ACRONYM_QUALIFIERS = new Set(["thcs", "thpt", "ptth", "ptdtbt", "ptdtnt", "dh", "cd"])

const UNACCENTED_QUY_QUALIFIER_PHRASES: readonly (readonly string[])[] = [
  ["tu", "thien"],
  ["thien", "nguyen"],
  ["bao", "tro"],
  ["khuyen", "hoc"],
  ["hoc", "bong"],
  ["cong", "dong"],
  ["xa", "hoi"],
  ["phat", "trien"],
  ["nhan", "ai"],
  ["hy", "vong"],
  ["anh", "sang"],
  ["viet", "nam"],
  ["ho", "tro"],
  ["cham", "soc"],
  ["giao", "duc"],
  ["y", "te"],
  ["vi", "nguoi"],
  ["vi", "tre"],
]

const HOI_QUALIFIER_PHRASES: readonly (readonly string[])[] = [
  ["chu", "thap", "do"],
  ["bao", "tro"],
  ["bao", "ve"],
  ["tu", "thien"],
  ["thien", "nguyen"],
  ["khuyen", "hoc"],
  ["lien", "hiep"],
  ["phu", "nu"],
  ["nong", "dan"],
  ["cuu", "chien", "binh"],
  ["thanh", "nien"],
  ["sinh", "vien"],
  ["doanh", "nhan"],
  ["doanh", "nghiep"],
  ["nguoi", "khuyet", "tat"],
  ["nguoi", "mu"],
  ["nan", "nhan"],
  ["dong", "huong"],
  ["y", "hoc"],
  ["dong"],
]

function matchesPhraseAt(tokens: readonly string[], offset: number, phrase: readonly string[]): boolean {
  if (offset < 0 || offset + phrase.length > tokens.length) return false
  for (let i = 0; i < phrase.length; i += 1) {
    if (tokens[offset + i] !== phrase[i]) return false
  }
  return true
}

function hasConsecutiveTokenPhrase(tokens: readonly string[], phrase: readonly string[]): boolean {
  if (tokens.length < phrase.length) return false
  for (let i = 0; i <= tokens.length - phrase.length; i += 1) {
    if (matchesPhraseAt(tokens, i, phrase)) return true
  }
  return false
}

/**
 * Checks whether a user-typed name explicitly designates a legal organization
 * or institution (Vietnamese or English) at word boundaries, while strictly
 * rejecting emails, domain literals, and Vietnamese personal full names
 * (including ALL-CAPS bank/CCCD formats and surname/given-name lookalikes such
 * as `"Ngô"`, `"NGO VAN MINH"`, `"Trần Văn NGO"`, `"Trương"`, `"Trường Giang"`, `"Nguyễn Trung Tâm"`,
 * `"Cô Phấn"`, `"Cô Phan Thị Hoa"`, `"Nguyễn Công Tý"`, `"Nguyễn Chí Hội"`,
 * `"Tô Chúc Linh"`, `"Tống Hội"`, `"Tong Hoi Anh"`, `"Hội Nguyễn"`, `"Quy Nguyen"`, `"Quý"`).
 *
 * Used strictly for Decree-13-safe ad-hoc (`organizerNameSource === "user_input"`)
 * DOSafe `organization` lookups when `organizerKind` is absent.
 */
export function isExplicitOrganizationEntityName(raw: string | null | undefined): boolean {
  if (!raw) return false
  const trimmed = raw.trim().slice(0, MAX_EXPLICIT_ORG_NAME_CHARS).normalize("NFC")
  if (!trimmed || trimmed.includes("@")) return false

  const rawTokens = trimmed.match(/[\p{L}\p{N}]+/gu)
  if (!rawTokens || rawTokens.length === 0) return false

  const lowerTokens = rawTokens.map((token) => token.toLocaleLowerCase("vi"))
  const asciiTokens = rawTokens.map((token) =>
    token
      .replace(/[đĐ]/g, "d")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
  )
  const hasVietnameseDiacritics = lowerTokens.some((token, idx) => token !== asciiTokens[idx])
  const isAllCapsInput = trimmed === trimmed.toLocaleUpperCase("vi") && trimmed !== trimmed.toLocaleLowerCase("vi")

  // 1. Multi-token organization phrases (diacritic-strict when Vietnamese accents are present;
  //    position-guarded for phrases that collide with Vietnamese personal names).
  if (hasVietnameseDiacritics) {
    for (const phrase of EXPLICIT_ORG_ACCENTED_PHRASES) {
      if (hasConsecutiveTokenPhrase(lowerTokens, phrase)) {
        return true
      }
    }
    // "Trung tâm ..." must lead with >= 3 tokens so personal names like "Nguyễn Trung Tâm" never match.
    if (rawTokens.length >= 3 && matchesPhraseAt(lowerTokens, 0, ["trung", "tâm"])) {
      return true
    }
  } else {
    for (const phrase of EXPLICIT_ORG_UNACCENTED_ANYWHERE_PHRASES) {
      if (hasConsecutiveTokenPhrase(asciiTokens, phrase)) {
        return true
      }
    }
    if (rawTokens.length >= 3) {
      for (const phrase of EXPLICIT_ORG_UNACCENTED_LEADING_3_PHRASES) {
        if (matchesPhraseAt(asciiTokens, 0, phrase)) {
          return true
        }
      }
    }
    // Unaccented "To chuc ..." and "Tong hoi ..." require >= 4 tokens so 3-word personal names
    // like "To Chuc Linh" or "Tong Hoi Anh" never match while "Tong Hoi Y Hoc Viet Nam" passes.
    if (rawTokens.length >= 4) {
      for (const phrase of EXPLICIT_ORG_UNACCENTED_LEADING_4_PHRASES) {
        if (matchesPhraseAt(asciiTokens, 0, phrase)) {
          return true
        }
      }
    }
  }

  // 2. Standalone single-token legal/org keywords.
  const hasVietnamesePersonalNameMarker = lowerTokens.some((token) => VN_PERSONAL_MIDDLE_NAME_TOKENS.has(token))

  for (let i = 0; i < rawTokens.length; i += 1) {
    const rawToken = rawTokens[i]!
    const lowerToken = lowerTokens[i]!
    const asciiToken = asciiTokens[i]!

    // "NGO": exact uppercase ASCII token inside mixed-case input ONLY, with >= 3 tokens
    // (>= 4 tokens when leading at index 0 to block passport-style 3-word names like
    // "NGO Minh Anh" or "NGO Quang Huy"), never at the trailing personal given-name
    // position (blocks "Trần Văn NGO", "Trần Minh NGO", "NGO Minh"), and never alongside
    // Vietnamese personal middle-name markers (`văn`/`thị`/`van`/`thi`, blocking
    // "NGO Văn Minh", "NGO Thị Lan", "NGO Van Minh"). Still matches
    // "NGO Save the Children", "Care NGO Vietnam", and "Tổ chức NGO Ánh Sáng"
    // (which also matches Step 1 via `["tổ", "chức"]`).
    if (
      rawToken === "NGO" &&
      !isAllCapsInput &&
      rawTokens.length >= 3 &&
      (i > 0 || rawTokens.length >= 4) &&
      i < rawTokens.length - 1 &&
      !hasVietnamesePersonalNameMarker
    ) {
      return true
    }

    // Unambiguous legal/org keywords (require ASCII token without Vietnamese diacritics).
    if (lowerToken === asciiToken && EXPLICIT_ORG_UNAMBIGUOUS_TOKENS.has(asciiToken)) {
      return true
    }

    // Exact accented "quỹ" (tilde) anywhere as a standalone word (never personal name "Quý").
    if (lowerToken === "quỹ") return true
  }

  // Standalone "org" word token (never domain/TLD suffix like "example.org" or email).
  const whitespaceTokens = trimmed.split(/\s+/)
  for (const wsToken of whitespaceTokens) {
    const cleanedWsToken = wsToken.replace(/^[^\p{L}\p{N}.]+|[^\p{L}\p{N}.]+$/gu, "")
    if (/^org$/i.test(cleanedWsToken)) {
      return true
    }
  }

  // 3. Position- and qualifier-guarded Vietnamese institutional prefixes ("quỹ", "hội", "trường").
  if (rawTokens.length >= 3) {
    const firstLower = lowerTokens[0]!
    const secondAscii = asciiTokens[1]!

    // Unaccented leading "Quy ..." requires an explicit charity/org qualifier (blocks "Quy Nguyen", "Quy Minh Anh").
    if (
      !hasVietnameseDiacritics &&
      firstLower === "quy" &&
      UNACCENTED_QUY_QUALIFIER_PHRASES.some((phrase) => matchesPhraseAt(asciiTokens, 1, phrase))
    ) {
      return true
    }

    // Leading "Hội ..." / "Hoi ..." requires an explicit association qualifier (blocks "Hội Nguyễn", "Hoi Nguyen").
    if (
      (firstLower === "hội" || (!hasVietnameseDiacritics && firstLower === "hoi")) &&
      HOI_QUALIFIER_PHRASES.some((phrase) => matchesPhraseAt(asciiTokens, 1, phrase))
    ) {
      return true
    }

    // Leading "Trường ..." (exact grave accent) or unaccented "Truong ..." requires an explicit
    // school level phrase or acronym (blocks "Trường Giang", "Trương Thị Minh Hoa", "Truong Quoc Bao").
    if (firstLower === "trường" || (!hasVietnameseDiacritics && firstLower === "truong")) {
      if (
        SCHOOL_ACRONYM_QUALIFIERS.has(secondAscii) ||
        SCHOOL_MULTI_TOKEN_QUALIFIERS.some((phrase) => matchesPhraseAt(asciiTokens, 1, phrase))
      ) {
        return true
      }
    }
  }

  return false
}

/**
 * Determines whether a free-text organization name is specific enough to query
 * against DOSafe's `organization` scam-blacklist endpoint.
 *
 * Skips short or ambiguous inputs (`< 6` non-whitespace/substantive chars, or a
 * single short word / all-caps acronym without spaces like `"DOS"` or `"ABC"`)
 * so screening avoids noisy non-matches that imply false safety.
 */
export function isScreenableFreeTextOrgName(raw: string | null | undefined): boolean {
  if (!raw) return false
  const trimmed = raw.trim()
  if (!trimmed) return false

  const compact = trimmed.replace(/\s+/g, "")
  if (Array.from(compact).length < MIN_SCREENABLE_ORG_NAME_CHARS) return false

  const substantive = trimmed.replace(/[^\p{L}\p{N}]/gu, "")
  const substantiveLen = Array.from(substantive).length
  if (substantiveLen < MIN_SCREENABLE_ORG_NAME_CHARS || !/\p{L}/u.test(substantive)) {
    return false
  }

  const tokens = trimmed.split(/\s+/).filter(Boolean)
  if (tokens.length === 1) {
    const isAllCapsOrDigits = /^[\p{Lu}\p{N}._/-]+$/u.test(trimmed)
    if (isAllCapsOrDigits || substantiveLen < MIN_SINGLE_TOKEN_ORG_NAME_CHARS) {
      return false
    }
  }

  return true
}

export interface ScreeningEngineOptions {
  /** Strictly RLS-scoped Supabase client (`dbAs(accessToken)` or `dbAs()`). Never `dbService()`. */
  db?: Db
  dosafeOptions?: DosafeCheckOptions
  aiAuditorDeps?: AiAuditorDeps
  linkInspectorDeps?: LinkInspectorDeps
  inspectCampaignLinkImpl?: typeof inspectCampaignLink
  nowMs?: number
  /** Skip Layer 4 LLM audit (e.g., when daily AI audit budget is exhausted) while keeping rules/DB/DOSafe intact. */
  skipAiAudit?: boolean
}

interface DosafeTask {
  pillar: ScreeningPillar
  isExactInspectedUrl?: boolean
  phoneE164?: string
  bankEntityId?: string
  bankCompactNumber?: string
  run: () => Promise<DosafeCallResult>
}

const PILLAR_WEIGHTS: Record<ScreeningPillar, number> = {
  phone: 0.2,
  bank_account: 0.3,
  organizer: 0.25,
  campaign_content: 0.25,
}

const LINK_SIGNAL_SCORE_DELTAS: Readonly<Record<string, number>> = {
  "link-ssrf-blocked": 55,
  "link-lookalike-domain": 55,
  "link-suspicious-tld": 20,
  "link-non-https": 18,
  "link-shortener-redirect": 18,
  "link-bank-account-mismatch-with-input": 22,
  "link-login-wall": 0,
}

const DOSAFE_RISK_LEVEL_RANK: Readonly<Record<DosafeEntityVerdict["riskLevel"], number>> = {
  safe: 0,
  low: 1,
  medium: 2,
  high: 3,
  critical: 4,
}

function dosafeVerdictSeverityTier(verdict: DosafeEntityVerdict): number {
  if (verdict.flagged || verdict.riskScore >= 75) return 2
  if (verdict.riskScore >= 40 || verdict.clusterLinked) return 1
  return 0
}

function compareDosafeVerdictSeverity(a: DosafeEntityVerdict, b: DosafeEntityVerdict): number {
  const tierDiff = dosafeVerdictSeverityTier(a) - dosafeVerdictSeverityTier(b)
  if (tierDiff !== 0) return tierDiff
  const scoreDiff = a.riskScore - b.riskScore
  if (scoreDiff !== 0) return scoreDiff
  const flaggedDiff = Number(a.flagged) - Number(b.flagged)
  if (flaggedDiff !== 0) return flaggedDiff
  const clusterDiff = Number(a.clusterLinked) - Number(b.clusterLinked)
  if (clusterDiff !== 0) return clusterDiff
  return DOSAFE_RISK_LEVEL_RANK[a.riskLevel] - DOSAFE_RISK_LEVEL_RANK[b.riskLevel]
}

/**
 * Selects the worst (highest-severity) DOSafe verdict from a pillar's verdicts
 * aligned strictly with `evaluateBankLayer` and `evaluatePhoneLayer` thresholds
 * (`flagged || riskScore >= 75`, then `riskScore >= 40 || clusterLinked`, then
 * highest `riskScore` within a tier) so a scam page listing a clean decoy
 * account/phone first can never mask or downgrade a worse second verdict.
 */
export function selectWorstDosafeVerdict(verdicts: readonly DosafeEntityVerdict[]): DosafeEntityVerdict | undefined {
  if (verdicts.length === 0) return undefined
  let worst = verdicts[0]!
  for (let i = 1; i < verdicts.length; i += 1) {
    const candidate = verdicts[i]!
    if (compareDosafeVerdictSeverity(candidate, worst) > 0) {
      worst = candidate
    }
  }
  return worst
}

function normalizeBankAccountCompact(raw: string | null | undefined): string {
  if (!raw) return ""
  return raw.replace(/[\s.-]/g, "").toUpperCase()
}

function resolveCanonicalBankCode(bankCode?: string | null, bankBin?: string | null): string {
  return (dosafeBankCodeFromBin(bankBin) || bankCode?.trim().toUpperCase() || "").replace(/[^A-Z0-9]/g, "")
}

function isLinkEligibleForEntityEnrichment(input: ScreeningInput, linkResult: LinkInspectionResult | null): boolean {
  if (input.organizerNameSource === "database") return false
  if (!linkResult || linkResult.fetchStatus !== "ok") return false
  if ((linkResult.finalTarget ?? linkResult.target)?.platform === "give") return false
  return true
}

function matchesUserSelectedBank(
  userBin: string,
  userCode: string,
  candidate: { bankBin: string | null; bankCode: string | null }
): boolean {
  const candBin = candidate.bankBin?.trim() ?? ""
  const candCode = resolveCanonicalBankCode(candidate.bankCode, candBin)
  const canonicalUserCode = resolveCanonicalBankCode(userCode, userBin)
  if (!candBin && !candCode) return false
  if (userBin && candBin && userBin !== candBin) return false
  if (canonicalUserCode && candCode && canonicalUserCode !== candCode) return false
  return Boolean((userBin && candBin === userBin) || (canonicalUserCode && candCode === canonicalUserCode))
}

const CONSISTENCY_SIGNAL_SCORE_DELTAS: Readonly<Record<string, number>> = {
  "consistency-org-personal-account-mismatch": 32,
  "consistency-org-account-name-mismatch": 22,
  "consistency-give-impersonation-claim": 35,
  "consistency-urgency-personal-no-statement": 30,
  "consistency-high-goal-missing-transparency": 18,
}

function clampScore(score: number): number {
  return Math.max(0, Math.min(100, Math.round(score)))
}

function mapLinkFetchStatusForReport(result: LinkInspectionResult): ScreeningLinkFetchStatus {
  switch (result.fetchStatus) {
    case "ok":
      return result.extractionMethod === "oembed" ? "oembed" : "fetched"
    case "login_wall":
      return "login_wall"
    case "ssrf_blocked":
      return "blocked"
    case "timeout":
      return "timeout"
    case "invalid_url":
    case "body_too_large":
    case "unsupported_content_type":
    case "too_many_redirects":
    case "http_error":
    case "fetch_error":
    default:
      return "error"
  }
}

function hasDistinctRedirectDestination(linkResult: LinkInspectionResult | null): boolean {
  if (!linkResult?.finalUrl) return false
  const initialHost = linkResult.target?.displayHostname
  const finalHost = linkResult.finalTarget?.displayHostname
  if (initialHost && finalHost && initialHost !== finalHost) {
    return true
  }
  if (linkResult.target?.isShortener && linkResult.finalUrl !== linkResult.target.url) {
    return true
  }
  return false
}

function isInitialHopBlockedOrInvalid(linkResult: LinkInspectionResult | null): boolean {
  if (!linkResult) return false
  if (linkResult.fetchStatus !== "ssrf_blocked" && linkResult.fetchStatus !== "invalid_url") {
    return false
  }
  // `finalUrl === null` means initial URL syntax failed; `httpStatus === null` means
  // initial DNS failed/blocked before any HTTP response. When `httpStatus !== null`,
  // the initial public host already responded (e.g. malicious 3xx to oversized Location
  // or private IP), so we MUST still screen the initial host / last validated hop on DOSafe.
  return linkResult.finalUrl === null || linkResult.httpStatus === null
}

function resolveEffectiveInspectedUrl(linkResult: LinkInspectionResult | null): string | null {
  if (!linkResult) return null
  if (isInitialHopBlockedOrInvalid(linkResult)) {
    return null
  }
  const candidate = linkResult.finalUrl ?? linkResult.target?.url ?? null
  if (!candidate) return null
  const effectiveTarget = linkResult.finalTarget ?? linkResult.target
  if (!effectiveTarget || effectiveTarget.platform === "give") return null
  return candidate
}

function buildClientSafeLinkInspectionSummary(
  result: LinkInspectionResult,
  dosafeVerifiedExact?: boolean
): ScreeningLinkInspectionSummary {
  const effectiveTarget = result.finalTarget ?? result.target
  const domain = scrubPiiForDisplay(result.target?.displayHostname ?? effectiveTarget?.displayHostname ?? "", 120)
  const finalDomainRaw =
    result.finalTarget && result.target && result.finalTarget.displayHostname !== result.target.displayHostname
      ? scrubPiiForDisplay(result.finalTarget.displayHostname, 120)
      : undefined
  const isHttps = Boolean(
    effectiveTarget?.isHttps && (result.target ? result.target.isHttps : true) && result.fetchStatus !== "ssrf_blocked"
  )
  const isShortener = Boolean(result.target?.isShortener || result.finalTarget?.isShortener)
  const safeUrlSource =
    result.fetchStatus === "ssrf_blocked" || result.fetchStatus === "invalid_url"
      ? domain || "Liên kết không hợp lệ"
      : maskUrlForDisplay(result.finalUrl ?? result.inputUrl)
  const safePageTitle = result.title ? scrubPiiForDisplay(result.title, 160) || undefined : undefined

  return {
    urlMasked: safeUrlSource,
    platform: result.platform,
    platformLabelVi: result.platformLabelVi,
    domain,
    ...(finalDomainRaw ? { finalDomain: finalDomainRaw } : {}),
    isHttps,
    isShortener,
    fetchStatus: mapLinkFetchStatusForReport(result),
    fetchNoteVi: scrubPiiForDisplay(result.fetchNoteVi, 320),
    ...(result.truncated ? { truncated: true } : {}),
    ...(safePageTitle ? { pageTitle: safePageTitle } : {}),
    extractedPhoneCount: result.entities.phones.length,
    extractedBankAccountCount: result.entities.bankAccounts.length,
    ...(dosafeVerifiedExact ? { dosafeVerifiedExact: true } : {}),
  }
}

function buildSkippedLinkInspectionSummary(rawSocialUrl: string): ScreeningLinkInspectionSummary | undefined {
  const target = classifyLinkTarget(rawSocialUrl)
  if (!target) return undefined
  return {
    urlMasked: maskUrlForDisplay(target.url),
    platform: target.platform,
    platformLabelVi: target.platformLabelVi,
    domain: scrubPiiForDisplay(target.displayHostname, 120),
    isHttps: target.isHttps,
    isShortener: target.isShortener,
    fetchStatus: "skipped",
    fetchNoteVi: "Đã bỏ qua truy xuất liên kết ngoài theo chế độ kiểm tra ngoại tuyến.",
    extractedPhoneCount: 0,
    extractedBankAccountCount: 0,
  }
}

const VN_PHONE_PATH_SEGMENT_RE = /^(?:84|0)[35789]\d{8}$/
const SOCIAL_PHONE_PATH_HOSTS = new Set([
  "zalo.me",
  "oa.zalo.me",
  "chat.zalo.me",
  "facebook.com",
  "fb.com",
  "fb.me",
  "m.facebook.com",
  "mbasic.facebook.com",
  "mobile.facebook.com",
  "touch.facebook.com",
  "web.facebook.com",
  "t.me",
  "telegram.me",
  "telegram.dog",
  "threads.net",
  "threads.com",
  "m.threads.net",
  "m.threads.com",
  "x.com",
  "twitter.com",
  "m.x.com",
  "mobile.x.com",
  "mobile.twitter.com",
  "m.twitter.com",
  "tiktok.com",
  "m.tiktok.com",
  "instagram.com",
  "m.instagram.com",
  "wa.me",
  "api.whatsapp.com",
])

function decodeUrlSegmentSafely(raw: string): string {
  let current = raw
  for (let pass = 0; pass < 3; pass += 1) {
    let next: string
    try {
      next = decodeURIComponent(current)
    } catch {
      next = current.replace(/%[0-9A-Fa-f]{2}/g, (hex) => {
        try {
          return decodeURIComponent(hex)
        } catch {
          return hex
        }
      })
    }
    if (next === current) break
    current = next
  }
  return current
}

function isVnPhoneUrlSegment(rawSegment: string | undefined): boolean {
  if (!rawSegment) return false
  const decoded = decodeUrlSegmentSafely(rawSegment).trim()
  const withoutMalformedPct = decoded.replace(/%[0-9A-Fa-f]{0,2}/g, "")
  const compact = withoutMalformedPct.replace(/^@+/, "").replace(/[\s._()–—+-]/g, "")
  return VN_PHONE_PATH_SEGMENT_RE.test(compact)
}

function normalizeSocialUrlForInspection(raw: string | null | undefined): string {
  const trimmed = raw?.trim() ?? ""
  if (!trimmed) return ""
  if (/[\s\u0000-\u001f\u007f]/.test(trimmed)) return trimmed
  if (/^[a-z][a-z0-9+.-]*:/i.test(trimmed)) return trimmed
  const withHttps = `https://${trimmed}`
  return classifyLinkTarget(withHttps) && validateUrlSyntaxForSsrf(withHttps).ok ? withHttps : trimmed
}

function isZaloPhonePathUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl)
    const host = parsed.hostname
      .toLowerCase()
      .replace(/^www\./, "")
      .replace(/\.$/, "")
    if (!SOCIAL_PHONE_PATH_HOSTS.has(host)) return false

    // Guard query-param phone URLs (e.g. `chat.zalo.me/?phone=0903814275`,
    // `zalo.me/pc?phone=0903814275`, `api.whatsapp.com/send?phone=84903814275`,
    // `facebook.com/profile.php?id=0903814275`) regardless of path depth.
    for (const value of parsed.searchParams.values()) {
      if (isVnPhoneUrlSegment(value)) return true
    }

    const segments = parsed.pathname.split("/").filter(Boolean)
    return segments.some((segment) => isVnPhoneUrlSegment(segment))
  } catch {
    return false
  }
}

function sanitizeDosafeVerdictForReport(verdict: DosafeEntityVerdict): DosafeEntityVerdict {
  const entityTypeLower = verdict.entityType.trim().toLowerCase()
  const safeEntityId =
    entityTypeLower === "url"
      ? maskUrlForDisplay(verdict.entityIdMasked)
      : scrubPiiForDisplay(verdict.entityIdMasked, 120)
  const safeSummary = verdict.summary ? scrubPiiForDisplay(verdict.summary, 400) || undefined : undefined
  const safeSignals = verdict.signals.map((s) => scrubPiiForDisplay(s, 200))
  return {
    ...verdict,
    entityIdMasked: safeEntityId,
    signals: safeSignals,
    ...(safeSummary !== undefined ? { summary: safeSummary } : { summary: undefined }),
  }
}

function resolveDosafeSocialTarget(
  normalizedSocialUrl: string,
  linkResult: LinkInspectionResult | null
): ParsedSocialTarget | null {
  if (!normalizedSocialUrl) return null
  if (isInitialHopBlockedOrInvalid(linkResult)) {
    return null
  }
  if (linkResult?.target?.isShortener) {
    if (linkResult.fetchStatus === "ok" && linkResult.finalUrl && !linkResult.finalTarget?.isShortener) {
      return parseOrganizerSocialTarget(linkResult.finalUrl)
    }
    return null
  }
  return parseOrganizerSocialTarget(normalizedSocialUrl)
}

function enrichInputFromLinkInspection(input: ScreeningInput, linkResult: LinkInspectionResult | null): ScreeningInput {
  // Never enrich campaign/account text from DB-backed statement links (`public_statement_url`)
  // or Give.vn's own pages: neither should be scored as third-party off-platform fundraising copy.
  if (!isLinkEligibleForEntityEnrichment(input, linkResult) || !linkResult) {
    return input
  }

  const enriched: ScreeningInput = { ...input }

  if (!input.campaignTitle?.trim() && linkResult.title?.trim()) {
    enriched.campaignTitle = linkResult.title.trim()
  }
  if (!input.campaignSummary?.trim() && !input.campaignStory?.trim() && linkResult.description?.trim()) {
    enriched.campaignSummary = linkResult.description.trim()
  }
  if (!input.campaignStory?.trim() && linkResult.extractedText.trim()) {
    enriched.campaignStory = linkResult.extractedText.trim()
  }
  if (!input.phone?.trim() && linkResult.entities.phones[0]?.local) {
    enriched.phone = linkResult.entities.phones[0].local
  }
  if (!input.accountNumber?.trim() && linkResult.entities.bankAccounts.length > 0) {
    const userBin = input.bankBin?.trim() ?? ""
    const userCode = input.bankCode?.trim().toUpperCase() ?? ""
    const hasUserBank = Boolean(userBin || userCode)

    const chosenAccount = hasUserBank
      ? linkResult.entities.bankAccounts.find((candidate) => matchesUserSelectedBank(userBin, userCode, candidate))
      : linkResult.entities.bankAccounts[0]

    if (chosenAccount?.accountNumber) {
      enriched.accountNumber = chosenAccount.accountNumber
      if (!hasUserBank) {
        if (chosenAccount.bankBin) enriched.bankBin = chosenAccount.bankBin
        if (chosenAccount.bankCode) enriched.bankCode = chosenAccount.bankCode
      }
    }
  }

  return enriched
}

function sanitizeLinkSignalForReport(signal: RiskSignal): RiskSignal {
  // Omit raw `evidenceUrl` on external link signals so query strings/secrets/PII
  // never leak into `ScreeningReport` and untrusted phishing links are not made clickable.
  const { evidenceUrl: _omittedEvidenceUrl, ...rest } = signal
  return {
    ...rest,
    titleVi: scrubPiiForDisplay(signal.titleVi, 200),
    detailVi: scrubPiiForDisplay(signal.detailVi, 400),
  }
}

function buildAiLinkContext(linkResult: LinkInspectionResult | null): AiAuditLinkContext | undefined {
  if (!linkResult) return undefined
  const domain = linkResult.target?.displayHostname ?? linkResult.finalTarget?.displayHostname ?? ""
  const finalDomain =
    linkResult.finalTarget &&
    linkResult.target &&
    linkResult.finalTarget.displayHostname !== linkResult.target.displayHostname
      ? linkResult.finalTarget.displayHostname
      : undefined
  const safeTitle = linkResult.title ? redactPiiForLlm(linkResult.title).slice(0, 300).trim() || undefined : undefined
  const safeDescription = linkResult.description
    ? redactPiiForLlm(linkResult.description).slice(0, 1000).trim() || undefined
    : undefined

  return {
    platformLabelVi: linkResult.platformLabelVi,
    domain,
    ...(finalDomain ? { finalDomain } : {}),
    fetchStatus: mapLinkFetchStatusForReport(linkResult),
    ...(linkResult.truncated ? { truncated: true } : {}),
    ...(safeTitle ? { title: safeTitle } : {}),
    ...(safeDescription ? { description: safeDescription } : {}),
    hasShortenerRedirect: Boolean(linkResult.target?.isShortener || hasDistinctRedirectDestination(linkResult)),
  }
}

function buildDosafeTasks(
  input: ScreeningInput,
  baseInput: ScreeningInput,
  userStoryExternalUrls: readonly string[],
  linkResult: LinkInspectionResult | null,
  opts?: DosafeCheckOptions
): DosafeTask[] {
  if (input.skipExternalCalls) return []

  const tasks: DosafeTask[] = []
  const scheduledPhoneE164s = new Set<string>()
  const scheduledBankEntityIds = new Set<string>()
  const scheduledBankRawNumbers = new Set<string>()

  // 1. Primary phone check
  const normalizedPhone = normalizeVnPhone(input.phone)
  if (normalizedPhone) {
    scheduledPhoneE164s.add(normalizedPhone.e164)
    tasks.push({
      pillar: "phone",
      phoneE164: normalizedPhone.e164,
      run: () => checkDosafeEntity("phone", normalizedPhone.e164, opts),
    })
  }

  // 2. Primary bank account check
  if (input.accountNumber?.trim()) {
    const formattedBankId = formatDosafeBankAccountEntityId(input.accountNumber, input.bankCode, input.bankBin)
    if (formattedBankId) {
      scheduledBankEntityIds.add(formattedBankId)
      const compactNum = normalizeBankAccountCompact(input.accountNumber)
      if (compactNum) scheduledBankRawNumbers.add(compactNum)
      tasks.push({
        pillar: "bank_account",
        bankEntityId: formattedBankId,
        bankCompactNumber: compactNum || undefined,
        run: () => checkDosafeEntity("bank_account", formattedBankId, opts),
      })
    }
  }

  // 3. Organizer social URL or organization name
  const normalizedSocialUrl = normalizeSocialUrlForInspection(input.socialUrl)
  const socialTarget = resolveDosafeSocialTarget(normalizedSocialUrl, linkResult)
  if (socialTarget && tasks.length < DOSAFE_MAX_CALLS_PER_SCREENING) {
    tasks.push({
      pillar: "organizer",
      run: () => checkDosafeEntity(socialTarget.entityType, socialTarget.entityId, opts),
    })
  }

  // Decree 13 data minimisation: ONLY send `organization` entity lookups to
  // DOSafe when:
  // (a) the DB-backed organizer is explicitly a legal organization (`organizerKind === "organization"`),
  //     preferring its public display name (`organizerName`) and falling back to `organizerLegalName`
  //     ONLY when `organizerVerificationStatus === "verified"`, OR
  // (b) `organizerKind` is absent on a manual/ad-hoc user lookup (`organizerNameSource === "user_input"`)
  //     AND the user-typed string passes BOTH `isScreenableFreeTextOrgName` and
  //     `isExplicitOrganizationEntityName`, guaranteeing natural-person names never leave Give.
  const organizerKind = input.organizerKind?.trim().toLowerCase()
  if (organizerKind === "organization") {
    const verificationStatus = input.organizerVerificationStatus?.trim().toLowerCase()
    const candidateOrgNames =
      verificationStatus === "verified"
        ? [input.organizerName?.trim(), input.organizerLegalName?.trim()]
        : [input.organizerName?.trim()]
    const orgName = candidateOrgNames.find((name): name is string => isScreenableFreeTextOrgName(name))
    if (orgName && tasks.length < DOSAFE_MAX_CALLS_PER_SCREENING) {
      tasks.push({
        pillar: "organizer",
        run: () => checkDosafeEntity("organization", orgName, opts),
      })
    }
  } else if (!organizerKind && input.organizerNameSource === "user_input") {
    const userOrgName = input.organizerName?.trim()
    if (
      userOrgName &&
      isScreenableFreeTextOrgName(userOrgName) &&
      isExplicitOrganizationEntityName(userOrgName) &&
      tasks.length < DOSAFE_MAX_CALLS_PER_SCREENING
    ) {
      tasks.push({
        pillar: "organizer",
        run: () => checkDosafeEntity("organization", userOrgName, opts),
      })
    }
  }

  // 4. External URL checks (strictly capped to DOSAFE_MAX_CALLS_PER_SCREENING):
  //    - If a shortener/redirect resolved to a distinct `finalUrl` / `finalDomain`,
  //      prioritize checking `finalUrl` first so redirect destinations are always screened.
  //    - Keep explicit user-provided story URLs next (never page-scraped URLs so a
  //      malicious page cannot crowd out its own URL check), followed by the exact
  //      inspected URL, and finally page-extracted external URLs.
  const scheduledUrls = new Set<string>()
  const effectiveInspectedUrl = resolveEffectiveInspectedUrl(linkResult)
  const distinctRedirect = hasDistinctRedirectDestination(linkResult)

  const pushUrlTask = (rawUrl: string, isExactInspectedUrl = false) => {
    if (tasks.length >= DOSAFE_MAX_CALLS_PER_SCREENING) return
    const trimmed = rawUrl.trim()
    if (!trimmed || scheduledUrls.has(trimmed)) return
    if (!validateUrlSyntaxForSsrf(trimmed).ok) return
    if (isZaloPhonePathUrl(trimmed)) return
    scheduledUrls.add(trimmed)
    tasks.push({
      pillar: "campaign_content",
      isExactInspectedUrl,
      run: () => checkDosafeUrl(trimmed, opts),
    })
  }

  if (distinctRedirect && effectiveInspectedUrl) {
    pushUrlTask(effectiveInspectedUrl, true)
  } else if (effectiveInspectedUrl && (!socialTarget || socialTarget.entityType === "domain")) {
    pushUrlTask(effectiveInspectedUrl, true)
  }

  for (const url of userStoryExternalUrls) {
    pushUrlTask(url, Boolean(effectiveInspectedUrl && url === effectiveInspectedUrl))
  }

  // 5. Multi-account & multi-phone decoy defense (Give v102C):
  //    Use spare slots strictly within DOSAFE_MAX_CALLS_PER_SCREENING (5) to check
  //    additional extracted bank accounts and phones beyond index 0, alternating
  //    bank and phone candidates so extra accounts of one type cannot starve the
  //    other, and prioritized ahead of scraped page external URLs so benign links
  //    cannot starve decoy checks. Strictly respects explicit user inputs and bank
  //    selection (never replaces or conflicts with user-typed phone/account/bank).
  if (isLinkEligibleForEntityEnrichment(baseInput, linkResult) && linkResult) {
    const extraBankTasks: Array<{ bankId: string; compactNum: string; task: DosafeTask }> = []
    if (!baseInput.accountNumber?.trim() && linkResult.entities.bankAccounts.length > 1) {
      const userBin = baseInput.bankBin?.trim() ?? ""
      const userCode = baseInput.bankCode?.trim().toUpperCase() ?? ""
      const hasUserBank = Boolean(userBin || userCode)
      const queuedBankIds = new Set<string>(scheduledBankEntityIds)
      const queuedBankNums = new Set<string>(scheduledBankRawNumbers)

      for (const candidate of linkResult.entities.bankAccounts) {
        if (!candidate.accountNumber?.trim()) continue
        if (hasUserBank && !matchesUserSelectedBank(userBin, userCode, candidate)) continue

        const compactNum = normalizeBankAccountCompact(candidate.accountNumber)
        if (!compactNum) continue
        const effectiveCode = hasUserBank ? userCode || candidate.bankCode : candidate.bankCode
        const effectiveBin = hasUserBank ? userBin || candidate.bankBin : candidate.bankBin
        const candidateBankId = formatDosafeBankAccountEntityId(candidate.accountNumber, effectiveCode, effectiveBin)
        if (!candidateBankId || queuedBankIds.has(candidateBankId)) continue
        // Avoid redundant bare-number lookup when the exact same account number was already scheduled with a bank prefix
        if (!effectiveCode && !effectiveBin && queuedBankNums.has(compactNum)) continue

        queuedBankIds.add(candidateBankId)
        queuedBankNums.add(compactNum)
        extraBankTasks.push({
          bankId: candidateBankId,
          compactNum,
          task: {
            pillar: "bank_account",
            bankEntityId: candidateBankId,
            bankCompactNumber: compactNum,
            run: () => checkDosafeEntity("bank_account", candidateBankId, opts),
          },
        })
      }
    }

    const extraPhoneTasks: Array<{ e164: string; task: DosafeTask }> = []
    if (!baseInput.phone?.trim() && linkResult.entities.phones.length > 1) {
      const queuedPhoneE164s = new Set<string>(scheduledPhoneE164s)
      for (const candidate of linkResult.entities.phones) {
        const norm = normalizeVnPhone(candidate.local || candidate.e164)
        if (!norm || queuedPhoneE164s.has(norm.e164)) continue
        queuedPhoneE164s.add(norm.e164)
        extraPhoneTasks.push({
          e164: norm.e164,
          task: {
            pillar: "phone",
            phoneE164: norm.e164,
            run: () => checkDosafeEntity("phone", norm.e164, opts),
          },
        })
      }
    }

    let bankIdx = 0
    let phoneIdx = 0
    while (
      tasks.length < DOSAFE_MAX_CALLS_PER_SCREENING &&
      (bankIdx < extraBankTasks.length || phoneIdx < extraPhoneTasks.length)
    ) {
      if (bankIdx < extraBankTasks.length && tasks.length < DOSAFE_MAX_CALLS_PER_SCREENING) {
        const entry = extraBankTasks[bankIdx++]!
        scheduledBankEntityIds.add(entry.bankId)
        scheduledBankRawNumbers.add(entry.compactNum)
        tasks.push(entry.task)
      }
      if (phoneIdx < extraPhoneTasks.length && tasks.length < DOSAFE_MAX_CALLS_PER_SCREENING) {
        const entry = extraPhoneTasks[phoneIdx++]!
        scheduledPhoneE164s.add(entry.e164)
        tasks.push(entry.task)
      }
    }
  }

  if (linkResult?.fetchStatus === "ok") {
    for (const pageUrl of linkResult.entities.externalUrls) {
      pushUrlTask(pageUrl, false)
    }
  }

  return tasks.slice(0, DOSAFE_MAX_CALLS_PER_SCREENING)
}

function summarizeDosafeStatus(
  skipExternalCalls: boolean | undefined,
  results: readonly DosafeCallResult[]
): ScreeningReport["dosafe"]["status"] {
  if (skipExternalCalls || results.length === 0) return "skipped"

  const okCount = results.filter((r) => r.status === "ok").length
  const rateLimitedCount = results.filter((r) => r.status === "rate_limited").length
  const skippedCount = results.filter((r) => r.status === "skipped").length

  if (okCount === results.length - skippedCount && okCount > 0) return "ok"
  if (okCount > 0) return "partial"
  if (rateLimitedCount > 0) return "rate_limited"
  if (skippedCount === results.length) return "skipped"
  return "unavailable"
}

function buildExecutiveSummaryVi(
  overallScore: number,
  pillars: Record<ScreeningPillar, PillarSummary>,
  allSignals: readonly RiskSignal[],
  aiSummaryVi?: string
): string {
  const flagCount = allSignals.filter((s) => s.severity === "flag").length
  const warnCount = allSignals.filter((s) => s.severity === "warn").length
  const checkedCount = SCREENING_PILLARS.filter((p) => pillars[p].checked).length

  if (checkedCount === 0) {
    return "Chưa có đủ dữ liệu đầu vào để sàng lọc. Vui lòng nhập ít nhất số điện thoại, tài khoản ngân hàng, thông tin người tổ chức hoặc nội dung chiến dịch."
  }

  const level = riskLevelFromScore(overallScore)
  const headline =
    level === "critical"
      ? `Phát hiện ${flagCount} cờ cảnh báo nghiêm trọng (điểm rủi ro ${overallScore}/100). Cần dừng lại kiểm chứng kỹ trước khi ủng hộ hoặc phê duyệt.`
      : level === "high"
        ? `Phát hiện ${flagCount} dấu hiệu rủi ro cao và ${warnCount} lưu ý (điểm rủi ro ${overallScore}/100). Nên đối chiếu kỹ sao kê và danh tính pháp lý.`
        : level === "medium"
          ? `Ghi nhận ${warnCount} điểm cần làm rõ thêm (điểm rủi ro ${overallScore}/100). Chưa phát hiện dấu hiệu lừa đảo rõ rệt nhưng cần bổ sung minh bạch.`
          : `Các lớp kiểm tra chính cho thấy tín hiệu minh bạch ổn định (điểm rủi ro ${overallScore}/100).`

  return aiSummaryVi ? `${headline} ${aiSummaryVi}` : headline
}

/**
 * Orchestrates the 4-layer AI Trust & Anti-Fraud Screening Engine:
 * - Layer 1: Deterministic phone, bank, organizer, and campaign-content rules
 * - Layer 2: RLS-scoped Give DB cross-checks (zero service-role bypass)
 * - Layer 3: DOSafe Ecosystem threat-intel checks (capped at 5 parallel calls)
 * - Layer 4: DOS Claw structured campaign audit (Decree 13 PII-redacted)
 */
export async function runTrustScreening(
  input: ScreeningInput,
  options: ScreeningEngineOptions = {}
): Promise<ScreeningReport> {
  const nowMs = options.nowMs ?? Date.now()
  const normalizedSocialUrl = normalizeSocialUrlForInspection(input.socialUrl)
  const baseInput: ScreeningInput =
    normalizedSocialUrl && normalizedSocialUrl !== input.socialUrl
      ? { ...input, socialUrl: normalizedSocialUrl }
      : input

  // Step 0: Optional SSRF-safe public link inspection when a link is supplied
  // and external calls are allowed (demo presets with skipExternalCalls stay 100% offline).
  let linkResult: LinkInspectionResult | null = null
  if (normalizedSocialUrl && !baseInput.skipExternalCalls) {
    const inspectLink = options.inspectCampaignLinkImpl ?? inspectCampaignLink
    try {
      linkResult = await inspectLink(normalizedSocialUrl, options.linkInspectorDeps)
    } catch {
      linkResult = null
    }
  }

  // Supplement missing fields from inspected public content without EVER overwriting explicit user inputs
  const enrichedInput = enrichInputFromLinkInspection(baseInput, linkResult)

  // Extract story URLs strictly from original user input so scraped page links cannot crowd out the submitted URL
  const userCombinedText = [baseInput.campaignTitle, baseInput.campaignSummary, baseInput.campaignStory]
    .filter(Boolean)
    .join("\n")
  const userStoryExternalUrls = extractExternalUrls(userCombinedText)

  const dosafeTasks = buildDosafeTasks(
    enrichedInput,
    baseInput,
    userStoryExternalUrls,
    linkResult,
    options.dosafeOptions
  )

  // Execute Give DB cross-check and bounded DOSafe lookups in parallel
  const [dbCheck, dosafeOutcomes] = await Promise.all([
    runGiveDbCrossCheck(enrichedInput, options.db),
    Promise.all(
      dosafeTasks.map(async (task) => ({
        pillar: task.pillar,
        isExactInspectedUrl: task.isExactInspectedUrl === true,
        phoneE164: task.phoneE164,
        bankEntityId: task.bankEntityId,
        bankCompactNumber: task.bankCompactNumber,
        result: await task.run(),
      }))
    ),
  ])

  const verdictsByPillar: Record<ScreeningPillar, DosafeEntityVerdict[]> = {
    phone: [],
    bank_account: [],
    organizer: [],
    campaign_content: [],
  }
  const allVerdicts: DosafeEntityVerdict[] = []
  const succeededPhoneE164s = new Set<string>()
  const succeededBankEntityIds = new Set<string>()
  const succeededBankRawNumbers = new Set<string>()
  const failedPhoneE164s = new Set<string>()
  const failedBankEntityIds = new Set<string>()
  const failedBankRawNumbers = new Set<string>()
  let dosafeVerifiedExact = false

  for (const outcome of dosafeOutcomes) {
    if (outcome.result.status === "ok") {
      if (outcome.phoneE164) succeededPhoneE164s.add(outcome.phoneE164)
      if (outcome.bankEntityId) succeededBankEntityIds.add(outcome.bankEntityId)
      if (outcome.bankCompactNumber) succeededBankRawNumbers.add(outcome.bankCompactNumber)
      const verdict = sanitizeDosafeVerdictForReport(outcome.result.verdict)
      verdictsByPillar[outcome.pillar].push(verdict)
      allVerdicts.push(verdict)
      if (
        outcome.isExactInspectedUrl &&
        linkResult?.fetchStatus === "ok" &&
        !verdict.flagged &&
        verdict.riskScore < 40 &&
        !verdict.clusterLinked &&
        (verdict.riskLevel === "safe" || verdict.riskLevel === "low")
      ) {
        dosafeVerifiedExact = true
      }
    } else if (outcome.result.status === "rate_limited" || outcome.result.status === "unavailable") {
      if (outcome.phoneE164) failedPhoneE164s.add(outcome.phoneE164)
      if (outcome.bankEntityId) failedBankEntityIds.add(outcome.bankEntityId)
      if (outcome.bankCompactNumber) failedBankRawNumbers.add(outcome.bankCompactNumber)
    }
  }

  const dosafeStatus = summarizeDosafeStatus(
    enrichedInput.skipExternalCalls,
    dosafeOutcomes.map((o) => o.result)
  )

  // Evaluate 4 deterministic layers (incorporating Give DB & worst DOSafe verdict per pillar)
  const worstPhoneVerdict = selectWorstDosafeVerdict(verdictsByPillar.phone)
  const worstBankVerdict = selectWorstDosafeVerdict(verdictsByPillar.bank_account)
  const phonePillar = evaluatePhoneLayer(enrichedInput, dbCheck.phone, worstPhoneVerdict)
  const bankPillar = evaluateBankLayer(enrichedInput, dbCheck.bankAccount, worstBankVerdict)
  const organizerPillar = evaluateOrganizerLayer(enrichedInput, dbCheck.organizer, verdictsByPillar.organizer, nowMs)
  const contentEval = evaluateContentLayer(enrichedInput, verdictsByPillar.campaign_content)
  const contentPillar = contentEval.summary

  // Honest unreadable-link invariant: a clean URL check on any unreadable link
  // (`login_wall`, `timeout`, `http_error`, `body_too_large`, `fetch_error`, etc.)
  // must NOT mark `campaign_content` as checked when the user supplied no content/goal/milestones
  // and DOSafe found no elevated/flagged URL verdict.
  const hasUserSuppliedContentOrGoal = Boolean(
    baseInput.campaignTitle?.trim() ||
    baseInput.campaignSummary?.trim() ||
    baseInput.campaignStory?.trim() ||
    (baseInput.goalAmountVnd !== undefined && String(baseInput.goalAmountVnd).trim() !== "") ||
    (baseInput.milestones?.length ?? 0) > 0
  )
  const hasElevatedContentDosafeVerdict = verdictsByPillar.campaign_content.some(
    (v) =>
      v.flagged ||
      v.riskScore >= 40 ||
      v.clusterLinked ||
      v.riskLevel === "medium" ||
      v.riskLevel === "high" ||
      v.riskLevel === "critical"
  )
  if (
    linkResult &&
    linkResult.fetchStatus !== "ok" &&
    !hasUserSuppliedContentOrGoal &&
    !hasElevatedContentDosafeVerdict
  ) {
    contentPillar.checked = false
  }

  const pillars: Record<ScreeningPillar, PillarSummary> = {
    phone: phonePillar,
    bank_account: bankPillar,
    organizer: organizerPillar,
    campaign_content: contentPillar,
  }

  const seenSignalIds = new Set<string>([
    ...phonePillar.signals.map((s) => s.id),
    ...bankPillar.signals.map((s) => s.id),
    ...organizerPillar.signals.map((s) => s.id),
    ...contentPillar.signals.map((s) => s.id),
  ])

  // Fold deterministic link risk signals (sanitized to zero raw PII/query strings)
  if (linkResult && linkResult.signals.length > 0) {
    for (const rawSignal of linkResult.signals) {
      if (seenSignalIds.has(rawSignal.id)) continue
      seenSignalIds.add(rawSignal.id)
      const safeSignal = sanitizeLinkSignalForReport(rawSignal)
      const targetPillar = pillars[safeSignal.pillar]
      targetPillar.signals = [...targetPillar.signals, safeSignal]
      const delta =
        LINK_SIGNAL_SCORE_DELTAS[safeSignal.id] ??
        (safeSignal.severity === "flag" ? 50 : safeSignal.severity === "warn" ? 18 : 0)
      if (delta > 0) {
        targetPillar.checked = true
        targetPillar.score = clampScore(targetPillar.score + delta)
        targetPillar.level = riskLevelFromScore(targetPillar.score)
      }
    }
  }

  // Deterministic Decree-13-masked warning when an inspected public page lists a bank account
  // different from the one explicitly typed by the user (Give v102C decoy/bait-and-switch defense).
  const explicitUserAccountNorm = normalizeBankAccountCompact(baseInput.accountNumber)
  if (
    explicitUserAccountNorm &&
    isLinkEligibleForEntityEnrichment(baseInput, linkResult) &&
    linkResult &&
    linkResult.entities.bankAccounts.length > 0 &&
    !seenSignalIds.has("link-bank-account-mismatch-with-input")
  ) {
    const userBankCode = resolveCanonicalBankCode(baseInput.bankCode, baseInput.bankBin)
    const mismatchedLabels: string[] = []
    const seenMismatchKeys = new Set<string>()
    let hasMatchingPageAccount = false

    for (const candidate of linkResult.entities.bankAccounts) {
      const candNorm = normalizeBankAccountCompact(candidate.accountNumber)
      if (!candNorm) continue
      const candBankCode = resolveCanonicalBankCode(candidate.bankCode, candidate.bankBin)
      const bankDiffers = Boolean(userBankCode && candBankCode && userBankCode !== candBankCode)
      if (candNorm === explicitUserAccountNorm && !bankDiffers) {
        hasMatchingPageAccount = true
        continue
      }
      const dedupeKey = `${candBankCode}:${candNorm}`
      if (seenMismatchKeys.has(dedupeKey)) continue
      seenMismatchKeys.add(dedupeKey)
      const maskedCand = maskBankAccountForDisplay(candNorm)
      mismatchedLabels.push(candBankCode ? `${candBankCode} ${maskedCand}` : maskedCand)
    }

    if (mismatchedLabels.length > 0) {
      seenSignalIds.add("link-bank-account-mismatch-with-input")
      const maskedUser = maskBankAccountForDisplay(explicitUserAccountNorm)
      const maskedUserLabel = userBankCode ? `${userBankCode} ${maskedUser}` : maskedUser
      const maskedPageList = mismatchedLabels.slice(0, 3).join(", ")
      const extraSuffix = mismatchedLabels.length > 3 ? ` và ${mismatchedLabels.length - 3} tài khoản khác` : ""

      const mismatchSignal: RiskSignal = {
        id: "link-bank-account-mismatch-with-input",
        pillar: "bank_account",
        severity: "warn",
        titleVi: scrubPiiForDisplay(
          hasMatchingPageAccount
            ? "Trang đích liệt kê thêm tài khoản ngân hàng khác với tài khoản bạn đã nhập"
            : "Tài khoản ngân hàng trên trang đích khác với tài khoản bạn đã nhập",
          200
        ),
        detailVi: scrubPiiForDisplay(
          hasMatchingPageAccount
            ? `Ngoài tài khoản đã nhập (${maskedUserLabel}), trang đích còn liệt kê ${mismatchedLabels.length} tài khoản khác (${maskedPageList}${extraSuffix}). Cần kiểm tra lý do xuất hiện nhiều tài khoản nhận tiền trước khi chuyển khoản.`
            : `Trang đích liệt kê tài khoản (${maskedPageList}${extraSuffix}) khác với tài khoản bạn đã nhập (${maskedUserLabel}). Cần đối chiếu kỹ để tránh rủi ro đánh tráo số tài khoản nhận tiền.`,
          400
        ),
        source: "rules",
      }
      pillars.bank_account.signals = [...pillars.bank_account.signals, mismatchSignal]
      const delta = LINK_SIGNAL_SCORE_DELTAS["link-bank-account-mismatch-with-input"] ?? 22
      pillars.bank_account.checked = true
      pillars.bank_account.score = clampScore(pillars.bank_account.score + delta)
      pillars.bank_account.level = riskLevelFromScore(pillars.bank_account.score)
    }
  }

  // Note when multiple phones or bank accounts were extracted on a public page so
  // donors/moderators know accurately how many were checked vs require manual review.
  if (
    isLinkEligibleForEntityEnrichment(baseInput, linkResult) &&
    linkResult &&
    (linkResult.entities.phones.length > 1 || linkResult.entities.bankAccounts.length > 1) &&
    !seenSignalIds.has("link-multiple-extracted-entities")
  ) {
    seenSignalIds.add("link-multiple-extracted-entities")
    const parts: string[] = []
    if (linkResult.entities.phones.length > 1) {
      parts.push(`${linkResult.entities.phones.length} số điện thoại`)
    }
    if (linkResult.entities.bankAccounts.length > 1) {
      parts.push(`${linkResult.entities.bankAccounts.length} số tài khoản ngân hàng`)
    }

    const totalExtracted = linkResult.entities.phones.length + linkResult.entities.bankAccounts.length
    let checkedExtracted = 0
    let failedExtracted = 0
    for (const candidate of linkResult.entities.phones) {
      const norm = normalizeVnPhone(candidate.local || candidate.e164)
      if (!norm) continue
      if (succeededPhoneE164s.has(norm.e164)) {
        checkedExtracted += 1
      } else if (failedPhoneE164s.has(norm.e164)) {
        failedExtracted += 1
      }
    }
    for (const candidate of linkResult.entities.bankAccounts) {
      const compactNum = normalizeBankAccountCompact(candidate.accountNumber)
      const bankId = formatDosafeBankAccountEntityId(candidate.accountNumber, candidate.bankCode, candidate.bankBin)
      const matchedSucceeded =
        (bankId && succeededBankEntityIds.has(bankId)) ||
        (!candidate.bankCode && !candidate.bankBin && compactNum && succeededBankRawNumbers.has(compactNum))
      const matchedFailed =
        (bankId && failedBankEntityIds.has(bankId)) ||
        (!candidate.bankCode && !candidate.bankBin && compactNum && failedBankRawNumbers.has(compactNum))
      if (matchedSucceeded) {
        checkedExtracted += 1
      } else if (matchedFailed) {
        failedExtracted += 1
      }
    }
    const uncheckedExtracted = Math.max(0, totalExtracted - checkedExtracted)
    const skippedByBudgetOrFilter = Math.max(0, uncheckedExtracted - failedExtracted)
    let coverageClause: string
    if (checkedExtracted === 0 && failedExtracted > 0) {
      coverageClause = `Chưa đối chiếu được ${totalExtracted} mục trích xuất từ trang do DOSafe tạm thời không phản hồi hoặc giới hạn tốc độ`
    } else if (checkedExtracted === 0) {
      coverageClause = `Chưa đối chiếu tự động ${totalExtracted} mục trích xuất từ trang trên DOSafe`
    } else if (uncheckedExtracted > 0 && failedExtracted > 0) {
      const extraLimitClause =
        skippedByBudgetOrFilter > 0
          ? `; ${skippedByBudgetOrFilter} mục chưa đối chiếu tự động do hạn mức ${DOSAFE_MAX_CALLS_PER_SCREENING} lượt hoặc bộ lọc đầu vào`
          : ""
      coverageClause = `Hệ thống chỉ đối chiếu thành công ${checkedExtracted}/${totalExtracted} mục trên DOSafe (${failedExtracted} mục chưa đối chiếu được do DOSafe tạm thời không phản hồi hoặc giới hạn tốc độ${extraLimitClause})`
    } else if (uncheckedExtracted > 0) {
      coverageClause = `Hệ thống đã đối chiếu tự động ${checkedExtracted}/${totalExtracted} mục trên DOSafe (còn ${uncheckedExtracted} mục chưa đối chiếu tự động do hạn mức ${DOSAFE_MAX_CALLS_PER_SCREENING} lượt hoặc bộ lọc đầu vào)`
    } else {
      coverageClause = `Hệ thống đã đối chiếu tự động cả ${checkedExtracted}/${totalExtracted} mục trên DOSafe`
    }

    pillars.campaign_content.signals = [
      ...pillars.campaign_content.signals,
      {
        id: "link-multiple-extracted-entities",
        pillar: "campaign_content",
        severity: "info",
        titleVi: `Trang đích liệt kê nhiều thông tin nhận tiền/liên hệ (${parts.join(" và ")})`,
        detailVi: `${coverageClause}; người ủng hộ và quản trị viên vẫn nên kiểm tra thủ công toàn bộ thông tin nhận tiền trên trang đích trước khi chuyển khoản.`,
        source: "rules",
      },
    ]
  }

  // Evaluate cross-field consistency signals & information completeness score
  const effectiveVerificationStatus = (
    enrichedInput.organizerVerificationStatus ??
    dbCheck.organizer.verificationStatus ??
    ""
  )
    .trim()
    .toLowerCase()
  const consistencyResult = evaluateConsistencySignals({
    ...enrichedInput,
    organizerKind: enrichedInput.organizerKind ?? dbCheck.organizer.kind ?? undefined,
    organizerVerificationStatus:
      enrichedInput.organizerVerificationStatus ?? dbCheck.organizer.verificationStatus ?? undefined,
    statementFreshness: enrichedInput.statementFreshness ?? dbCheck.organizer.lastStatementAt ?? undefined,
    publicStatementUrl: baseInput.organizerNameSource === "database" ? baseInput.socialUrl : undefined,
    verifiedGiveCampaign: Boolean(
      enrichedInput.campaignSlug?.trim() &&
      enrichedInput.surface === "public" &&
      effectiveVerificationStatus === "verified"
    ),
    extractedPhoneCount: linkResult?.entities.phones.length ?? 0,
    extractedBankAccountCount: linkResult?.entities.bankAccounts.length ?? 0,
  })

  for (const consistencySignal of consistencyResult.consistencySignals) {
    if (seenSignalIds.has(consistencySignal.id)) continue
    seenSignalIds.add(consistencySignal.id)
    const targetPillar = pillars[consistencySignal.pillar]
    targetPillar.signals = [...targetPillar.signals, consistencySignal]
    if (consistencySignal.severity === "flag" || consistencySignal.severity === "warn") {
      const delta =
        CONSISTENCY_SIGNAL_SCORE_DELTAS[consistencySignal.id] ?? (consistencySignal.severity === "flag" ? 30 : 18)
      targetPillar.checked = true
      targetPillar.score = clampScore(targetPillar.score + delta)
      targetPillar.level = riskLevelFromScore(targetPillar.score)
    }
  }

  const preAiSignals: RiskSignal[] = [
    ...pillars.phone.signals,
    ...pillars.bank_account.signals,
    ...pillars.organizer.signals,
    ...pillars.campaign_content.signals,
  ]
  const dosafeFlaggedCount = allVerdicts.filter((v) => v.flagged || v.riskScore >= 75).length
  const aiLinkContext = buildAiLinkContext(linkResult)

  // Layer 4: Structured AI auditor (skips cleanly when skipAiAudit, skipExternalCalls, or DOS Claw is unconfigured)
  const aiResult = options.skipAiAudit
    ? {
        status: "skipped" as const,
        riskAdjustment: 0,
        findings: [],
        decree93Gaps: [],
        scamIndicatorsVi: [],
        recommendedChecksVi: [],
      }
    : await runAiCampaignAudit(
        enrichedInput,
        {
          deterministicSignals: preAiSignals,
          dosafeFlaggedCount,
          ...(aiLinkContext ? { linkContext: aiLinkContext } : {}),
        },
        options.aiAuditorDeps
      )

  // Merge AI findings into corresponding pillars (only additive; never erases deterministic flags)
  for (const finding of aiResult.findings) {
    if (seenSignalIds.has(finding.id)) continue
    seenSignalIds.add(finding.id)
    const targetPillar = pillars[finding.pillar]
    targetPillar.signals = [...targetPillar.signals, finding]
    targetPillar.checked = true
    if (finding.severity === "flag") {
      targetPillar.score = clampScore(targetPillar.score + 12)
      targetPillar.level = riskLevelFromScore(targetPillar.score)
    } else if (finding.severity === "warn") {
      targetPillar.score = clampScore(targetPillar.score + 5)
      targetPillar.level = riskLevelFromScore(targetPillar.score)
    }
  }

  // Deterministic composite score:
  // Weighted average over checked pillars + max-pillar floor so a single critical
  // fraud hit (e.g. DOSafe scam bank account or off-platform transfer trap) cannot
  // be diluted into a "low" rating.
  const checkedPillars = SCREENING_PILLARS.map((key) => pillars[key]).filter((p) => p.checked)
  let baseScore = 0
  let highestPillarScore = 0

  if (checkedPillars.length > 0) {
    let weightedSum = 0
    let totalWeight = 0
    for (const p of checkedPillars) {
      const weight = PILLAR_WEIGHTS[p.pillar]
      weightedSum += p.score * weight
      totalWeight += weight
      if (p.score > highestPillarScore) highestPillarScore = p.score
    }
    const weightedAvg = totalWeight > 0 ? weightedSum / totalWeight : 0
    // Floor ensures severe single-pillar risk keeps overall risk clearly visible
    const floor = highestPillarScore >= 75 ? highestPillarScore : Math.round(highestPillarScore * 0.85)
    baseScore = Math.max(Math.round(weightedAvg), floor)
  }

  // Apply clamped AI adjustment, but never allow AI to discount any DOSafe or deterministic red flag
  const hasCriticalDeterministicOrDosafe = dosafeFlaggedCount > 0 || preAiSignals.some((s) => s.severity === "flag")
  const effectiveAiAdjustment =
    hasCriticalDeterministicOrDosafe && aiResult.riskAdjustment < 0 ? 0 : aiResult.riskAdjustment

  const overallScore = checkedPillars.length > 0 ? clampScore(baseScore + effectiveAiAdjustment) : 0
  const riskLevel = riskLevelFromScore(overallScore)

  const allSignals: RiskSignal[] = [
    ...pillars.phone.signals,
    ...pillars.bank_account.signals,
    ...pillars.organizer.signals,
    ...pillars.campaign_content.signals,
  ]

  const linkInspectionSummary: ScreeningLinkInspectionSummary | undefined = linkResult
    ? buildClientSafeLinkInspectionSummary(linkResult, dosafeVerifiedExact)
    : normalizedSocialUrl && baseInput.skipExternalCalls
      ? buildSkippedLinkInspectionSummary(normalizedSocialUrl)
      : undefined

  const completenessSummary: ScreeningCompletenessSummary = {
    score: consistencyResult.completeness.score,
    providedCount: consistencyResult.completeness.providedCount,
    missingFactsVi: consistencyResult.completeness.missingFactsVi,
  }

  return {
    overallScore,
    riskLevel,
    trustLabelVi: trustLabelFromRiskLevel(riskLevel),
    summaryVi: buildExecutiveSummaryVi(overallScore, pillars, allSignals, aiResult.summaryVi),
    pillars,
    signals: allSignals,
    dosafe: {
      status: dosafeStatus,
      verdicts: allVerdicts,
    },
    ai: {
      status: aiResult.status,
      model: aiResult.model,
      summaryVi: aiResult.summaryVi,
      ...(aiResult.accuracyAssessmentVi ? { accuracyAssessmentVi: aiResult.accuracyAssessmentVi } : {}),
      decree93Gaps: aiResult.decree93Gaps,
      ...(aiResult.scamIndicatorsVi && aiResult.scamIndicatorsVi.length > 0
        ? { scamIndicatorsVi: aiResult.scamIndicatorsVi }
        : {}),
      recommendedChecksVi: aiResult.recommendedChecksVi,
    },
    ...(linkInspectionSummary ? { linkInspection: linkInspectionSummary } : {}),
    completeness: completenessSummary,
    disclaimerVi: SCREENING_DISCLAIMER_VI,
    checkedAt: new Date(nowMs).toISOString(),
  }
}
