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

const EXPLICIT_ORG_MULTI_TOKEN_PHRASES: readonly (readonly string[])[] = [
  ["cong", "ty"],
  ["co", "phan"],
  ["trach", "nhiem", "huu", "han"],
  ["to", "chuc"],
  ["trung", "tam"],
  ["tap", "doan"],
  ["doanh", "nghiep"],
  ["benh", "vien"],
  ["hop", "tac", "xa"],
  ["hiep", "hoi"],
  ["chi", "hoi"],
  ["tong", "hoi"],
]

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
  "org",
])

const VIETNAMESE_PERSONAL_MIDDLE_TOKENS = new Set(["van", "thi"])

const UNACCENTED_SCHOOL_QUALIFIERS = new Set([
  "tieu",
  "thcs",
  "thpt",
  "dai",
  "dh",
  "cao",
  "cd",
  "mam",
  "mau",
  "pho",
  "trung",
  "hoc",
  "noi",
  "dan",
  "chuyen",
  "quoc",
  "lien",
  "nghe",
])

function hasConsecutiveTokenPhrase(tokens: readonly string[], phrase: readonly string[]): boolean {
  if (tokens.length < phrase.length) return false
  for (let i = 0; i <= tokens.length - phrase.length; i += 1) {
    let matched = true
    for (let j = 0; j < phrase.length; j += 1) {
      if (tokens[i + j] !== phrase[j]) {
        matched = false
        break
      }
    }
    if (matched) return true
  }
  return false
}

/**
 * Checks whether a user-typed name explicitly designates a legal organization
 * or institution (Vietnamese or English) at word boundaries, while strictly
 * rejecting Vietnamese personal full names (including surname/given-name
 * lookalikes such as `"Ngô"`, `"Trương"`, `"Hội"`, `"Trường"`, `"Quý"`).
 *
 * Used strictly for Decree-13-safe ad-hoc (`organizerNameSource === "user_input"`)
 * DOSafe `organization` lookups when `organizerKind` is absent.
 */
export function isExplicitOrganizationEntityName(raw: string | null | undefined): boolean {
  if (!raw) return false
  const trimmed = raw.trim().slice(0, MAX_EXPLICIT_ORG_NAME_CHARS).normalize("NFC")
  if (!trimmed) return false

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

  for (const phrase of EXPLICIT_ORG_MULTI_TOKEN_PHRASES) {
    if (hasConsecutiveTokenPhrase(asciiTokens, phrase)) {
      return true
    }
  }

  for (let i = 0; i < rawTokens.length; i += 1) {
    const rawToken = rawTokens[i]!
    const lowerToken = lowerTokens[i]!
    const asciiToken = asciiTokens[i]!

    // "NGO" acronym: match exact uppercase "NGO", non-leading unaccented "ngo", or
    // all-lowercase leading "ngo ..." (never Vietnamese surname "Ngô" / "NGÔ" / "Ngo ...").
    if (
      rawToken === "NGO" ||
      (lowerToken === "ngo" &&
        (i > 0 ||
          (rawToken === "ngo" && rawTokens.length >= 2 && !VIETNAMESE_PERSONAL_MIDDLE_TOKENS.has(asciiTokens[1]!))))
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

  // Position-guarded Vietnamese prefixes requiring >= 2 tokens to avoid bare words or personal names.
  if (rawTokens.length >= 2) {
    const firstLower = lowerTokens[0]!
    const secondAscii = asciiTokens[1]!

    // Unaccented leading "Quy ..." (never trailing given name "Nguyen Van Quy", never "Quy Van/Thi ...").
    if (firstLower === "quy" && !VIETNAMESE_PERSONAL_MIDDLE_TOKENS.has(secondAscii)) {
      return true
    }

    // Leading "Hội ..." / "Hoi ..." (never trailing given name "Nguyễn Văn Hội").
    if ((firstLower === "hội" || firstLower === "hoi") && !VIETNAMESE_PERSONAL_MIDDLE_TOKENS.has(secondAscii)) {
      return true
    }

    // Leading accented "Trường ..." (never surname "Trương ..." and never trailing given name "Nguyễn Văn Trường").
    if (firstLower === "trường") {
      return true
    }

    // Unaccented leading "Truong ..." only when followed by an explicit school qualifier.
    if (firstLower === "truong" && UNACCENTED_SCHOOL_QUALIFIERS.has(secondAscii)) {
      return true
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
