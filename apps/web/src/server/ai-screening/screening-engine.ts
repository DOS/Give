import "server-only"

import {
  riskLevelFromScore,
  SCREENING_DISCLAIMER_VI,
  SCREENING_PILLARS,
  trustLabelFromRiskLevel,
  type DosafeEntityVerdict,
  type PillarSummary,
  type RiskSignal,
  type ScreeningInput,
  type ScreeningPillar,
  type ScreeningReport,
} from "@/lib/ai-screening/types"
import type { Db } from "@/lib/campaigns"

import { runAiCampaignAudit, type AiAuditorDeps } from "./ai-auditor"
import { evaluateBankLayer } from "./bank-layer"
import { evaluateContentLayer, extractExternalUrls } from "./content-layer"
import { runGiveDbCrossCheck } from "./db-crosscheck"
import {
  checkDosafeEntity,
  checkDosafeUrl,
  formatDosafeBankAccountEntityId,
  type DosafeCallResult,
  type DosafeCheckOptions,
} from "./dosafe-client"
import { evaluateOrganizerLayer, parseOrganizerSocialTarget } from "./organizer-layer"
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
  nowMs?: number
  /** Skip Layer 4 LLM audit (e.g., when daily AI audit budget is exhausted) while keeping rules/DB/DOSafe intact. */
  skipAiAudit?: boolean
}

interface DosafeTask {
  pillar: ScreeningPillar
  run: () => Promise<DosafeCallResult>
}

const PILLAR_WEIGHTS: Record<ScreeningPillar, number> = {
  phone: 0.2,
  bank_account: 0.3,
  organizer: 0.25,
  campaign_content: 0.25,
}

function clampScore(score: number): number {
  return Math.max(0, Math.min(100, Math.round(score)))
}

function buildDosafeTasks(
  input: ScreeningInput,
  externalUrls: readonly string[],
  opts?: DosafeCheckOptions
): DosafeTask[] {
  if (input.skipExternalCalls) return []

  const tasks: DosafeTask[] = []

  // 1. Phone check
  const normalizedPhone = normalizeVnPhone(input.phone)
  if (normalizedPhone) {
    tasks.push({
      pillar: "phone",
      run: () => checkDosafeEntity("phone", normalizedPhone.e164, opts),
    })
  }

  // 2. Bank account check
  if (input.accountNumber?.trim()) {
    const formattedBankId = formatDosafeBankAccountEntityId(input.accountNumber, input.bankCode, input.bankBin)
    if (formattedBankId) {
      tasks.push({
        pillar: "bank_account",
        run: () => checkDosafeEntity("bank_account", formattedBankId, opts),
      })
    }
  }

  // 3. Organizer social URL or organization name
  const socialTarget = parseOrganizerSocialTarget(input.socialUrl)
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

  // 4. External HTTPS URLs from campaign content (capped to total max 5 calls)
  for (const url of externalUrls) {
    if (tasks.length >= DOSAFE_MAX_CALLS_PER_SCREENING) break
    tasks.push({
      pillar: "campaign_content",
      run: () => checkDosafeUrl(url, opts),
    })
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
  const combinedText = [input.campaignTitle, input.campaignSummary, input.campaignStory].filter(Boolean).join("\n")
  const externalUrls = extractExternalUrls(combinedText)

  const dosafeTasks = buildDosafeTasks(input, externalUrls, options.dosafeOptions)

  // Execute Give DB cross-check and bounded DOSafe lookups in parallel
  const [dbCheck, dosafeOutcomes] = await Promise.all([
    runGiveDbCrossCheck(input, options.db),
    Promise.all(
      dosafeTasks.map(async (task) => ({
        pillar: task.pillar,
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

  for (const outcome of dosafeOutcomes) {
    if (outcome.result.status === "ok") {
      verdictsByPillar[outcome.pillar].push(outcome.result.verdict)
      allVerdicts.push(outcome.result.verdict)
    }
  }

  const dosafeStatus = summarizeDosafeStatus(
    input.skipExternalCalls,
    dosafeOutcomes.map((o) => o.result)
  )

  // Evaluate 4 deterministic layers (incorporating Give DB & DOSafe signals)
  const phonePillar = evaluatePhoneLayer(input, dbCheck.phone, verdictsByPillar.phone[0])
  const bankPillar = evaluateBankLayer(input, dbCheck.bankAccount, verdictsByPillar.bank_account[0])
  const organizerPillar = evaluateOrganizerLayer(input, dbCheck.organizer, verdictsByPillar.organizer, nowMs)
  const contentEval = evaluateContentLayer(input, verdictsByPillar.campaign_content)
  const contentPillar = contentEval.summary

  const pillars: Record<ScreeningPillar, PillarSummary> = {
    phone: phonePillar,
    bank_account: bankPillar,
    organizer: organizerPillar,
    campaign_content: contentPillar,
  }

  const preAiSignals: RiskSignal[] = [
    ...phonePillar.signals,
    ...bankPillar.signals,
    ...organizerPillar.signals,
    ...contentPillar.signals,
  ]
  const dosafeFlaggedCount = allVerdicts.filter((v) => v.flagged || v.riskScore >= 75).length

  // Layer 4: Structured AI auditor (skips cleanly when skipAiAudit, skipExternalCalls, or DOS Claw is unconfigured)
  const aiResult = options.skipAiAudit
    ? {
        status: "skipped" as const,
        riskAdjustment: 0,
        findings: [],
        decree93Gaps: [],
        recommendedChecksVi: [],
      }
    : await runAiCampaignAudit(
        input,
        {
          deterministicSignals: preAiSignals,
          dosafeFlaggedCount,
        },
        options.aiAuditorDeps
      )

  // Merge AI findings into corresponding pillars (only additive; never erases deterministic flags)
  for (const finding of aiResult.findings) {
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

  // Apply clamped AI adjustment, but never allow AI to discount critical DOSafe or deterministic flags
  const hasCriticalDeterministicOrDosafe =
    dosafeFlaggedCount > 0 || preAiSignals.some((s) => s.severity === "flag" && highestPillarScore >= 50)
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
      decree93Gaps: aiResult.decree93Gaps,
      recommendedChecksVi: aiResult.recommendedChecksVi,
    },
    disclaimerVi: SCREENING_DISCLAIMER_VI,
    checkedAt: new Date(nowMs).toISOString(),
  }
}
