"use server"

import { maskUrlForDisplay, scrubPiiForDisplay } from "@/lib/ai-screening/report-breakdown"
import {
  dosafeBankCodeFromBin,
  PILLAR_LABELS_VI,
  riskLevelFromScore,
  SCREENING_PILLARS,
  trustLabelFromRiskLevel,
  type DosafeEntityVerdict,
  type PillarSummary,
  type RiskSignal,
  type ScreeningCompletenessSummary,
  type ScreeningInput,
  type ScreeningLinkInspectionSummary,
  type ScreeningPillar,
  type ScreeningReport,
} from "@/lib/ai-screening/types"
import { requireSession } from "@/lib/auth/session"
import { boundAccountOf } from "@/lib/campaign-account"
import { getMyCampaignRole } from "@/lib/campaign-members"
import {
  getCampaignById,
  getOrganizer,
  getPublicOrganizer,
  listMilestones,
  type CampaignWithRefs,
} from "@/lib/campaigns"
import { dbErrorMessage, type DbErrorLike } from "@/lib/errors"
import { isUuid } from "@/lib/ids"
import { listMyAccounts } from "@/lib/receiving-accounts"
import { dbAs } from "@/lib/supabase"
import { checkScreeningRateLimit, deriveScreeningRateLimitKey, runTrustScreening } from "@/server/ai-screening"

export type OrganizerPrecheckScope = "full_owner" | "content_only"

export type OrganizerAiPrecheckResult =
  { ok: true; report: ScreeningReport; scope: OrganizerPrecheckScope } | { ok: false; errorVi: string }

const NOT_FOUND_ERROR = "Không tìm thấy chiến dịch hoặc bạn không có quyền kiểm tra."
const FORBIDDEN_ERROR = "Bạn không có quyền chạy kiểm tra AI cho chiến dịch này."

const CONTENT_ONLY_BLOCKED_SIGNAL_IDS = new Set([
  "organizer-db-frequent-swaps",
  "organizer-db-pending-swap",
  "consistency-org-personal-account-mismatch",
  "consistency-org-account-name-mismatch",
  "consistency-org-account-partial-match",
])

/**
 * Explicit allowlist of non-PII DOSafe verdict entity types permitted in
 * `content_only` co-organizer responses (blocks `bank_account`, `phone`,
 * `email`, and any unknown future private entity types).
 */
const CONTENT_ONLY_ALLOWED_VERDICT_TYPES = new Set(["domain", "url", "organization", "facebook", "telegram"])

/**
 * In `consistency-layer.ts`, `computeCompleteness` assigns 15 pts to owner
 * contact phone and 20 pts to receiving bank account (35 pts total outside
 * `content_only` scope). The remaining 4 content-scope facts sum to 65 pts.
 */
const CONTENT_ONLY_COMPLETENESS_MAX_SCORE = 65
const CONTENT_ONLY_COMPLETENESS_MAX_FACTS = 4

const PILLAR_WEIGHTS: Record<ScreeningPillar, number> = {
  phone: 0.2,
  bank_account: 0.3,
  organizer: 0.25,
  campaign_content: 0.25,
}

const OWNER_PRIVATE_MISSING_FACT_RE =
  /(?:số điện thoại|\bsđt\b|tài khoản ngân hàng|tài khoản nhận tiền|chủ tài khoản|\bstk\b)/iu

function clampPercent(value: number): number {
  if (!Number.isFinite(value)) return 0
  return Math.max(0, Math.min(100, Math.round(value)))
}

function clampNonNegativeInt(value: number): number {
  if (!Number.isFinite(value)) return 0
  return Math.max(0, Math.round(value))
}

function sanitizeStringList(
  items: readonly string[] | undefined,
  maxChars: number,
  predicate?: (item: string) => boolean
): string[] {
  if (!items || items.length === 0) return []
  const seen = new Set<string>()
  const out: string[] = []
  for (const raw of items) {
    const cleaned = scrubPiiForDisplay(raw, maxChars)
    if (!cleaned) continue
    if (predicate && !predicate(cleaned)) continue
    if (!seen.has(cleaned)) {
      seen.add(cleaned)
      out.push(cleaned)
    }
  }
  return out
}

function isSignalAllowedForScope(signal: RiskSignal, scope: OrganizerPrecheckScope): boolean {
  if (scope === "full_owner") return true
  if (signal.pillar === "bank_account") return false
  if (signal.pillar === "phone") return signal.id === "phone-offplatform-in-text"
  if (CONTENT_ONLY_BLOCKED_SIGNAL_IDS.has(signal.id)) return false
  return true
}

function sanitizeSignalForOrganizer(signal: RiskSignal): RiskSignal {
  const { evidenceUrl: _omittedEvidenceUrl, evidenceQuote, ...rest } = signal
  const safeQuote = evidenceQuote ? scrubPiiForDisplay(evidenceQuote, 200) || undefined : undefined
  return {
    ...rest,
    titleVi: scrubPiiForDisplay(signal.titleVi, 200),
    detailVi: scrubPiiForDisplay(signal.detailVi, 400),
    ...(safeQuote ? { evidenceQuote: safeQuote } : {}),
  }
}

function deriveScoreFromSignals(signals: readonly RiskSignal[]): number {
  let score = 0
  for (const signal of signals) {
    if (signal.severity === "flag") {
      score += 35
    } else if (signal.severity === "warn") {
      score += signal.id === "phone-offplatform-in-text" ? 25 : 18
    }
  }
  return clampPercent(score)
}

function sanitizePillarForOrganizer(
  pillarKey: ScreeningPillar,
  pillar: PillarSummary,
  scope: OrganizerPrecheckScope
): { summary: PillarSummary; stripped: boolean } {
  if (scope === "content_only" && pillarKey === "bank_account") {
    const stripped = pillar.checked || pillar.score > 0 || pillar.signals.length > 0
    return {
      summary: {
        pillar: "bank_account",
        labelVi: PILLAR_LABELS_VI.bank_account,
        score: 0,
        level: "low",
        checked: false,
        signals: [],
      },
      stripped,
    }
  }

  const allowedSignals = pillar.signals.filter((signal) => isSignalAllowedForScope(signal, scope))
  const stripped = allowedSignals.length !== pillar.signals.length
  const safeSignals = allowedSignals.map(sanitizeSignalForOrganizer)

  if (scope === "content_only" && pillarKey === "phone") {
    if (safeSignals.length === 0) {
      return {
        summary: {
          pillar: "phone",
          labelVi: PILLAR_LABELS_VI.phone,
          score: 0,
          level: "low",
          checked: false,
          signals: [],
        },
        stripped: stripped || pillar.checked || pillar.score > 0,
      }
    }
    if (stripped) {
      const recomputedScore = deriveScoreFromSignals(safeSignals)
      return {
        summary: {
          ...pillar,
          score: recomputedScore,
          level: riskLevelFromScore(recomputedScore),
          checked: true,
          signals: safeSignals,
        },
        stripped: true,
      }
    }
  }

  if (scope === "content_only" && stripped) {
    const recomputedScore = deriveScoreFromSignals(safeSignals)
    return {
      summary: {
        ...pillar,
        score: recomputedScore,
        level: riskLevelFromScore(recomputedScore),
        checked: safeSignals.length > 0 || pillar.checked,
        signals: safeSignals,
      },
      stripped: true,
    }
  }

  return {
    summary: {
      ...pillar,
      signals: safeSignals,
    },
    stripped,
  }
}

function recomputeContentOnlyOverallScore(pillars: Record<ScreeningPillar, PillarSummary>): number {
  const checkedPillars = SCREENING_PILLARS.map((key) => pillars[key]).filter((pillar) => pillar.checked)
  if (checkedPillars.length === 0) return 0

  let weightedSum = 0
  let totalWeight = 0
  let highestPillarScore = 0
  for (const pillar of checkedPillars) {
    const weight = PILLAR_WEIGHTS[pillar.pillar]
    weightedSum += pillar.score * weight
    totalWeight += weight
    if (pillar.score > highestPillarScore) highestPillarScore = pillar.score
  }
  const weightedAvg = totalWeight > 0 ? weightedSum / totalWeight : 0
  const floor = highestPillarScore >= 75 ? highestPillarScore : Math.round(highestPillarScore * 0.85)
  return clampPercent(Math.max(Math.round(weightedAvg), floor))
}

function buildReconciledSummaryVi(
  overallScore: number,
  pillars: Record<ScreeningPillar, PillarSummary>,
  allSignals: readonly RiskSignal[],
  aiSummaryVi?: string
): string {
  const flagCount = allSignals.filter((s) => s.severity === "flag").length
  const warnCount = allSignals.filter((s) => s.severity === "warn").length
  const checkedCount = SCREENING_PILLARS.filter((p) => pillars[p].checked).length

  if (checkedCount === 0) {
    return "Chưa có đủ dữ liệu nội dung để sàng lọc. Vui lòng hoàn thiện tiêu đề, câu chuyện và các mốc mục tiêu."
  }

  const level = riskLevelFromScore(overallScore)
  const headline =
    level === "critical"
      ? `Phát hiện ${flagCount} cờ cảnh báo nghiêm trọng (điểm rủi ro ${overallScore}/100). Cần rà soát và chỉnh sửa kỹ nội dung trước khi gửi duyệt.`
      : level === "high"
        ? `Phát hiện ${flagCount} dấu hiệu rủi ro cao và ${warnCount} lưu ý (điểm rủi ro ${overallScore}/100). Nên bổ sung thông tin minh bạch trước khi gửi duyệt.`
        : level === "medium"
          ? `Ghi nhận ${warnCount} điểm cần làm rõ thêm (điểm rủi ro ${overallScore}/100). Chưa phát hiện dấu hiệu lừa đảo rõ rệt nhưng cần bổ sung minh bạch.`
          : `Các kiểm tra nội dung chính cho thấy tín hiệu minh bạch ổn định (điểm rủi ro ${overallScore}/100).`

  return aiSummaryVi ? `${headline} ${aiSummaryVi}` : headline
}

function sanitizeDosafeVerdictForOrganizer(verdict: DosafeEntityVerdict): DosafeEntityVerdict {
  const { summary: rawSummary, ...rest } = verdict
  const entityTypeLower = verdict.entityType.trim().toLowerCase()
  const safeEntityId =
    entityTypeLower === "url"
      ? maskUrlForDisplay(verdict.entityIdMasked)
      : scrubPiiForDisplay(verdict.entityIdMasked, 120)
  const safeSummary = rawSummary ? scrubPiiForDisplay(rawSummary, 400) || undefined : undefined
  const safeSignals = verdict.signals.map((item) => scrubPiiForDisplay(item, 200)).filter(Boolean)

  return {
    ...rest,
    entityIdMasked: safeEntityId,
    signals: safeSignals,
    ...(safeSummary !== undefined ? { summary: safeSummary } : {}),
  }
}

function sanitizeCompletenessForOrganizer(
  completeness: ScreeningCompletenessSummary | undefined,
  scope: OrganizerPrecheckScope
): ScreeningCompletenessSummary | undefined {
  if (!completeness) return undefined
  const missingFactsVi = sanitizeStringList(
    completeness.missingFactsVi,
    240,
    scope === "content_only" ? (fact) => !OWNER_PRIVATE_MISSING_FACT_RE.test(fact) : undefined
  )
  const rawScore = Number.isFinite(completeness.score) ? completeness.score : 0
  const score =
    scope === "content_only"
      ? clampPercent((rawScore / CONTENT_ONLY_COMPLETENESS_MAX_SCORE) * 100)
      : clampPercent(rawScore)
  const providedCount =
    scope === "content_only"
      ? Math.min(CONTENT_ONLY_COMPLETENESS_MAX_FACTS, clampNonNegativeInt(completeness.providedCount))
      : clampNonNegativeInt(completeness.providedCount)

  return {
    score,
    providedCount,
    missingFactsVi,
  }
}

function sanitizeLinkInspectionForOrganizer(
  linkInspection: ScreeningLinkInspectionSummary | undefined,
  scope: OrganizerPrecheckScope
): ScreeningLinkInspectionSummary | undefined {
  if (!linkInspection) return undefined
  const rawUrlMasked = linkInspection.urlMasked?.trim() ?? ""
  const urlMasked =
    rawUrlMasked && /\s/.test(rawUrlMasked) ? scrubPiiForDisplay(rawUrlMasked, 160) : maskUrlForDisplay(rawUrlMasked)
  const domain = scrubPiiForDisplay(linkInspection.domain, 120)
  const finalDomain = linkInspection.finalDomain
    ? scrubPiiForDisplay(linkInspection.finalDomain, 120) || undefined
    : undefined
  const pageTitle = linkInspection.pageTitle
    ? scrubPiiForDisplay(linkInspection.pageTitle, 160) || undefined
    : undefined

  return {
    urlMasked,
    platform: linkInspection.platform,
    platformLabelVi: scrubPiiForDisplay(linkInspection.platformLabelVi, 80),
    domain,
    ...(finalDomain ? { finalDomain } : {}),
    isHttps: Boolean(linkInspection.isHttps),
    isShortener: Boolean(linkInspection.isShortener),
    fetchStatus: linkInspection.fetchStatus,
    fetchNoteVi: scrubPiiForDisplay(linkInspection.fetchNoteVi, 320),
    ...(linkInspection.truncated === true ? { truncated: true } : {}),
    ...(pageTitle ? { pageTitle } : {}),
    extractedPhoneCount: scope === "content_only" ? 0 : clampNonNegativeInt(linkInspection.extractedPhoneCount),
    extractedBankAccountCount:
      scope === "content_only" ? 0 : clampNonNegativeInt(linkInspection.extractedBankAccountCount),
    ...(linkInspection.dosafeVerifiedExact === true ? { dosafeVerifiedExact: true } : {}),
  }
}

/**
 * Sanitizes a `ScreeningReport` before returning it to `/quan-ly/chien-dich/[id]`,
 * preserving Give v101 fields (`completeness`, `ai.accuracyAssessmentVi`,
 * `ai.scamIndicatorsVi`, and safe `linkInspection`) while scrubbing inline PII
 * (Decree 13), normalizing content-only completeness to its 65-pt denominator,
 * and reconciling scores/verdicts/signals under `#264` co-organizer isolation.
 */
function sanitizeOrganizerPrecheckReport(report: ScreeningReport, scope: OrganizerPrecheckScope): ScreeningReport {
  const phonePillar = sanitizePillarForOrganizer("phone", report.pillars.phone, scope)
  const bankPillar = sanitizePillarForOrganizer("bank_account", report.pillars.bank_account, scope)
  const organizerPillar = sanitizePillarForOrganizer("organizer", report.pillars.organizer, scope)
  const contentPillar = sanitizePillarForOrganizer("campaign_content", report.pillars.campaign_content, scope)

  const safePillars: Record<ScreeningPillar, PillarSummary> = {
    phone: phonePillar.summary,
    bank_account: bankPillar.summary,
    organizer: organizerPillar.summary,
    campaign_content: contentPillar.summary,
  }

  const allowedTopSignals = report.signals.filter((signal) => isSignalAllowedForScope(signal, scope))
  const safeSignals = allowedTopSignals.map(sanitizeSignalForOrganizer)

  const allowedVerdicts = report.dosafe.verdicts.filter((verdict) => {
    if (scope === "full_owner") return true
    return CONTENT_ONLY_ALLOWED_VERDICT_TYPES.has(verdict.entityType.trim().toLowerCase())
  })
  const safeVerdicts = allowedVerdicts.map(sanitizeDosafeVerdictForOrganizer)

  const safeAiSummaryVi = report.ai.summaryVi ? scrubPiiForDisplay(report.ai.summaryVi, 500) || undefined : undefined
  const safeAccuracyAssessmentVi = report.ai.accuracyAssessmentVi
    ? scrubPiiForDisplay(report.ai.accuracyAssessmentVi, 600) || undefined
    : undefined
  const safeDecree93Gaps = sanitizeStringList(report.ai.decree93Gaps, 240)
  const safeScamIndicatorsVi = sanitizeStringList(report.ai.scamIndicatorsVi, 240)
  const safeRecommendedChecksVi = sanitizeStringList(report.ai.recommendedChecksVi, 240)

  const safeCompleteness = sanitizeCompletenessForOrganizer(report.completeness, scope)
  const safeLinkInspection = sanitizeLinkInspectionForOrganizer(report.linkInspection, scope)

  const strippedDisallowedData =
    scope === "content_only" &&
    (phonePillar.stripped ||
      bankPillar.stripped ||
      organizerPillar.stripped ||
      contentPillar.stripped ||
      allowedTopSignals.length !== report.signals.length ||
      allowedVerdicts.length !== report.dosafe.verdicts.length)

  const overallScore = strippedDisallowedData
    ? recomputeContentOnlyOverallScore(safePillars)
    : clampPercent(report.overallScore)
  const riskLevel = strippedDisallowedData ? riskLevelFromScore(overallScore) : report.riskLevel
  const trustLabelVi = strippedDisallowedData ? trustLabelFromRiskLevel(riskLevel) : report.trustLabelVi
  const summaryVi = strippedDisallowedData
    ? buildReconciledSummaryVi(overallScore, safePillars, safeSignals, safeAiSummaryVi)
    : scrubPiiForDisplay(report.summaryVi, 800)

  return {
    overallScore,
    riskLevel,
    trustLabelVi,
    summaryVi,
    pillars: safePillars,
    signals: safeSignals,
    dosafe: {
      status: report.dosafe.status,
      verdicts: safeVerdicts,
    },
    ai: {
      status: report.ai.status,
      ...(safeAiSummaryVi ? { summaryVi: safeAiSummaryVi } : {}),
      ...(safeAccuracyAssessmentVi ? { accuracyAssessmentVi: safeAccuracyAssessmentVi } : {}),
      decree93Gaps: safeDecree93Gaps,
      ...(safeScamIndicatorsVi.length > 0 ? { scamIndicatorsVi: safeScamIndicatorsVi } : {}),
      recommendedChecksVi: safeRecommendedChecksVi,
    },
    ...(safeLinkInspection ? { linkInspection: safeLinkInspection } : {}),
    ...(safeCompleteness ? { completeness: safeCompleteness } : {}),
    disclaimerVi: report.disclaimerVi,
    checkedAt: report.checkedAt,
  }
}

/**
 * Organizer Pre-Submission AI Self-Check Server Action (DOS/Give#557).
 *
 * Security & #264 Co-Organizer Isolation invariants:
 * - Strictly runs under the caller's authenticated JWT via `dbAs(session.accessToken)`.
 *   NEVER uses `dbService()`.
 * - Verifies caller is either the owning organizer (`campaign.organizer_id === session.user.id`)
 *   or an active accepted co-organizer editor (`getMyCampaignRole(db, campaign.id) === "editor"`).
 * - When the caller is an `"editor"`, screens ONLY campaign content and public organizer
 *   display metadata — NEVER queries or exposes owner phone, legal name, or receiving
 *   account details.
 * - Enforces per-user organizer rate limit (`10 checks / hour`).
 */
export async function runOrganizerAiPrecheckAction(campaignId: string): Promise<OrganizerAiPrecheckResult> {
  const safeReturnPath = isUuid(campaignId) ? `/quan-ly/chien-dich/${campaignId}` : "/quan-ly/chien-dich"
  const session = await requireSession(safeReturnPath)

  if (!isUuid(campaignId)) {
    return { ok: false, errorVi: NOT_FOUND_ERROR }
  }

  const db = dbAs(session.accessToken)

  let campaign: CampaignWithRefs | null
  try {
    campaign = await getCampaignById(db, campaignId)
  } catch (error) {
    return { ok: false, errorVi: dbErrorMessage(error as DbErrorLike) }
  }

  if (!campaign) {
    return { ok: false, errorVi: NOT_FOUND_ERROR }
  }

  const isOwner = campaign.organizer_id === session.user.id
  if (!isOwner) {
    try {
      const role = await getMyCampaignRole(db, campaign.id)
      if (role !== "editor") {
        return { ok: false, errorVi: FORBIDDEN_ERROR }
      }
    } catch (error) {
      return { ok: false, errorVi: dbErrorMessage(error as DbErrorLike) }
    }
  }

  const clientKey = deriveScreeningRateLimitKey("organizer", { userId: session.user.id })
  const rateLimit = await checkScreeningRateLimit("organizer", clientKey)
  if (!rateLimit.allowed) {
    const retryMinutes = Math.max(1, Math.ceil(rateLimit.retryAfterSeconds / 60))
    return {
      ok: false,
      errorVi: `Bạn đã dùng hết ${rateLimit.limit} lượt kiểm tra AI trong 1 giờ. Vui lòng thử lại sau khoảng ${retryMinutes} phút.`,
    }
  }

  const baseInput: ScreeningInput = {
    surface: "organizer",
    campaignId: campaign.id,
    campaignSlug: campaign.slug,
    campaignTitle: campaign.title,
    campaignSummary: campaign.summary ?? undefined,
    campaignStory: campaign.story ?? undefined,
    campaignType: campaign.type,
    goalAmountVnd: campaign.goal_amount,
    beneficiaryName: campaign.beneficiary_name ?? undefined,
    endsAt: campaign.ends_at ?? undefined,
  }

  if (isOwner) {
    const [milestones, organizer, accounts] = await Promise.all([
      listMilestones(db, campaign.id).catch(() => []),
      getOrganizer(db, session.user.id).catch(() => null),
      listMyAccounts(db, session.user.id).catch(() => []),
    ])
    const boundAccount = boundAccountOf(accounts, campaign.id)

    baseInput.milestones = milestones.map((m) => ({
      title: m.title,
      targetAmountVnd: m.target_amount,
    }))

    if (organizer) {
      baseInput.phone = organizer.phone ?? undefined
      baseInput.organizerLegalName = organizer.legal_name
      baseInput.organizerName = organizer.display_name
      baseInput.organizerNameSource = "database"
      baseInput.organizerHandle = organizer.handle ?? undefined
      baseInput.organizerVerificationStatus = organizer.verification_status
      baseInput.organizerKind = organizer.kind
    }

    if (boundAccount) {
      baseInput.bankBin = boundAccount.bank_bin ?? undefined
      baseInput.bankCode = dosafeBankCodeFromBin(boundAccount.bank_bin) ?? undefined
      baseInput.accountNumber = boundAccount.account_number ?? undefined
      baseInput.accountName = boundAccount.account_name ?? undefined
    }
  } else {
    // #264 co-organizer isolation: editors NEVER fetch or screen owner phone,
    // legal name, or receiving account numbers.
    const [milestones, publicOrganizer] = await Promise.all([
      listMilestones(db, campaign.id).catch(() => []),
      getPublicOrganizer(db, campaign.id).catch(() => null),
    ])

    baseInput.milestones = milestones.map((m) => ({
      title: m.title,
      targetAmountVnd: m.target_amount,
    }))

    if (publicOrganizer) {
      baseInput.organizerName = publicOrganizer.display_name
      baseInput.organizerVerificationStatus = publicOrganizer.verification_status
      baseInput.organizerKind = publicOrganizer.kind
    }
  }

  try {
    const scope: OrganizerPrecheckScope = isOwner ? "full_owner" : "content_only"
    const report = await runTrustScreening(baseInput, { db })
    return {
      ok: true,
      report: sanitizeOrganizerPrecheckReport(report, scope),
      scope,
    }
  } catch (error) {
    console.error("organizer ai precheck failed", error instanceof Error ? error.message : "unknown")
    return {
      ok: false,
      errorVi: "Không thể chạy kiểm tra AI lúc này. Vui lòng thử lại sau ít phút.",
    }
  }
}
