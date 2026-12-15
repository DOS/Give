/**
 * Pure browser-local Closing Impact Report reconciliation engine (`BigInt`),
 * Decree 13/2023/NĐ-CP PII guard & VND/date/URL/`@give.vn`-safe auto-masker,
 * 0–100 5-check closing readiness scorer, shareable Vietnamese thank-you
 * summary formatter, shared Zod v4 schemas, and deterministic Vietnamese
 * fallback coach (Give v32A Phase 1, DOS/Give#663).
 *
 * STRICT INVARIANT:
 * - 100% client-safe: zero `server-only`, `src/server/*`, `@/lib/supabase`,
 *   `ai`, or Node.js built-in imports (verified by
 *   `apps/web/src/test/client-boundary.test.ts`).
 * - Exact `BigInt` VND arithmetic via `computeDecree93LedgerBigInt` and
 *   `formatVndBigInt` (zero floating-point drift; `disbursementsExplainedPercent`
 *   strictly capped at `99` while `unexplainedOutCount > 0 || unexplainedOutVnd > 0n`;
 *   explicit non-VND currency guard).
 * - ReDoS-safe Decree 13 PII detection & auto-masking reused from
 *   `@/lib/campaign-update-assistant` across BOTH `summary` (<= 20,000 chars)
 *   and every `highlights[i].label` / `highlights[i].value` (<= 10 x 120 chars).
 * - `ClosingImpactPiiFinding.maskedSamples` NEVER carries raw PII.
 */

import { z } from "zod"

import {
  redactUpdateDraftPii,
  redactUpdateTextPii,
  UPDATE_PII_KINDS,
  UPDATE_PII_SEVERITIES,
  type UpdatePiiKind,
  type UpdatePiiSeverity,
} from "./campaign-update-assistant"
import type { CampaignType } from "./campaigns"
import {
  computeDecree93LedgerBigInt,
  DECREE_93_MAX_SLUG_LENGTH,
  formatVndBigInt,
  sanitizeDecree93Origin,
  type BigIntLike,
} from "./decree-93-report"
import { SLUG_PATTERN } from "./slug"
import {
  IMPACT_HIGHLIGHT_FIELD_MAX,
  IMPACT_HIGHLIGHTS_MAX,
  IMPACT_SUMMARY_MAX,
  type ImpactHighlight,
} from "./transparency"

// ---------------------------------------------------------------------------
// Constants & domain enums
// ---------------------------------------------------------------------------

export const CLOSING_IMPACT_MAX_SUMMARY_SCAN_CHARS = IMPACT_SUMMARY_MAX // 20_000
export const CLOSING_IMPACT_AI_MAX_SUMMARY_CHARS = 10_000
export const CLOSING_IMPACT_AI_MAX_BODY_BYTES = 16 * 1024 // 16 KiB

export const CLOSING_IMPACT_SUMMARY_MIN_CHARS = 150
export const CLOSING_IMPACT_SUMMARY_RECOMMENDED_CHARS = 300
export const CLOSING_IMPACT_SHAREABLE_MAX_CHARS = 2_500

export const CLOSING_IMPACT_SCOPES = ["owner", "content_only"] as const
export type ClosingImpactScope = (typeof CLOSING_IMPACT_SCOPES)[number]

export const CLOSING_IMPACT_PII_FIELDS = ["summary", "highlight_label", "highlight_value"] as const
export type ClosingImpactPiiField = (typeof CLOSING_IMPACT_PII_FIELDS)[number]

export const CLOSING_IMPACT_CHECK_IDS = [
  "financial_reconciliation",
  "impact_metrics_highlights",
  "milestone_execution_proof",
  "narrative_and_gratitude",
  "privacy_decree13_cleanliness",
] as const
export type ClosingImpactCheckId = (typeof CLOSING_IMPACT_CHECK_IDS)[number]

export const CLOSING_IMPACT_CHECK_STATUSES = ["pass", "warn", "missing"] as const
export type ClosingImpactCheckStatus = (typeof CLOSING_IMPACT_CHECK_STATUSES)[number]

export const CLOSING_IMPACT_TIERS = ["ready", "needs_polish", "incomplete"] as const
export type ClosingImpactReadinessTier = (typeof CLOSING_IMPACT_TIERS)[number]

export const CLOSING_IMPACT_TONES = ["grateful", "formal", "community"] as const
export type ClosingImpactTone = (typeof CLOSING_IMPACT_TONES)[number]

export const CLOSING_IMPACT_COACH_PROVIDERS = ["dosclaw", "ai-gateway", "deterministic"] as const
export type ClosingImpactCoachProvider = (typeof CLOSING_IMPACT_COACH_PROVIDERS)[number]

export const CLOSING_IMPACT_AI_ERROR_CODES = [
  "FORBIDDEN_ORIGIN",
  "UNAUTHORIZED",
  "FORBIDDEN",
  "CAMPAIGN_LOCKED",
  "INVALID_INPUT",
  "UNSUPPORTED_MEDIA_TYPE",
  "PAYLOAD_TOO_LARGE",
  "RATE_LIMITED",
  "AI_UNAVAILABLE",
  "INTERNAL_ERROR",
] as const
export type ClosingImpactAiErrorCode = (typeof CLOSING_IMPACT_AI_ERROR_CODES)[number]

export const CLOSING_IMPACT_AI_DISCLAIMER_VI =
  "Kết quả đối soát số liệu công khai, rà soát dữ liệu cá nhân (Nghị định 13/2023/NĐ-CP), điểm sẵn sàng báo cáo tổng kết (Nghị định 93/2021/NĐ-CP) và gợi ý biên tập từ AI chỉ mang tính chất hỗ trợ tham khảo, KHÔNG phải tư vấn pháp lý hay kiểm toán chính thức. Người tổ chức và đồng tổ chức chịu trách nhiệm kiểm tra tính trung thực của nội dung, số liệu và che kín dữ liệu cá nhân trước khi công bố."

const DECIMAL_UINT_STRING_RE = /^\d+$/

// ---------------------------------------------------------------------------
// Shared Zod v4 schemas (used identically on server & Phase 2 client)
// ---------------------------------------------------------------------------

export const ClosingImpactLedgerSnapshotSchema = z.object({
  asset: z.string().trim().min(1).max(16),
  paidVnd: z.string().regex(DECIMAL_UINT_STRING_RE),
  otherInVnd: z.string().regex(DECIMAL_UINT_STRING_RE),
  disbursedVnd: z.string().regex(DECIMAL_UINT_STRING_RE),
  unexplainedOutVnd: z.string().regex(DECIMAL_UINT_STRING_RE),
  unexplainedOutCount: z.number().int().min(0),
  refundedVnd: z.string().regex(DECIMAL_UINT_STRING_RE),
})
export type ClosingImpactLedgerSnapshot = z.infer<typeof ClosingImpactLedgerSnapshotSchema>

export const ClosingImpactFormattedAmountsSchema = z.object({
  paid: z.string().min(1).max(64),
  otherIn: z.string().min(1).max(64),
  donationsIn: z.string().min(1).max(64),
  disbursed: z.string().min(1).max(64),
  explainedOut: z.string().min(1).max(64),
  unexplainedOut: z.string().min(1).max(64),
  refunded: z.string().min(1).max(64),
  remaining: z.string().min(1).max(64),
})
export type ClosingImpactFormattedAmounts = z.infer<typeof ClosingImpactFormattedAmountsSchema>

export const ClosingImpactReconciliationSummarySchema = z.object({
  asset: z.string().min(1).max(16),
  isNonVndCampaign: z.boolean(),
  paidVnd: z.string().regex(DECIMAL_UINT_STRING_RE),
  otherInVnd: z.string().regex(DECIMAL_UINT_STRING_RE),
  donationsInVnd: z.string().regex(DECIMAL_UINT_STRING_RE),
  disbursedVnd: z.string().regex(DECIMAL_UINT_STRING_RE),
  explainedOutVnd: z.string().regex(DECIMAL_UINT_STRING_RE),
  unexplainedOutVnd: z.string().regex(DECIMAL_UINT_STRING_RE),
  unexplainedOutCount: z.number().int().min(0),
  refundedVnd: z.string().regex(DECIMAL_UINT_STRING_RE),
  remainingVnd: z.string().regex(DECIMAL_UINT_STRING_RE),
  disbursedSharePercent: z.number().int().min(0).max(100).nullable(),
  disbursementsExplainedPercent: z.number().int().min(0).max(100).nullable(),
  isReconciled: z.boolean(),
  hasUnexplainedOut: z.boolean(),
  formatted: ClosingImpactFormattedAmountsSchema,
})
export type ClosingImpactReconciliationSummary = z.infer<typeof ClosingImpactReconciliationSummarySchema>

export const ClosingImpactPiiFindingSchema = z.object({
  kind: z.enum(UPDATE_PII_KINDS),
  severity: z.enum(UPDATE_PII_SEVERITIES),
  field: z.enum(CLOSING_IMPACT_PII_FIELDS),
  highlightIndex: z
    .number()
    .int()
    .min(0)
    .max(IMPACT_HIGHLIGHTS_MAX - 1)
    .optional(),
  count: z.number().int().min(1),
  maskedSamples: z.array(z.string().min(1).max(64)).max(5),
  labelVi: z.string().min(1).max(160),
  adviceVi: z.string().min(1).max(320),
})
export type ClosingImpactPiiFinding = z.infer<typeof ClosingImpactPiiFindingSchema>

export const ClosingImpactPiiScanResultSchema = z.object({
  findings: z.array(ClosingImpactPiiFindingSchema),
  hasHighSeverityPii: z.boolean(),
  hasOffPlatformSolicitation: z.boolean(),
  totalMatches: z.number().int().min(0),
  redactableMatches: z.number().int().min(0),
})
export type ClosingImpactPiiScanResult = z.infer<typeof ClosingImpactPiiScanResultSchema>

export const ClosingImpactCheckItemSchema = z.object({
  id: z.enum(CLOSING_IMPACT_CHECK_IDS),
  labelVi: z.string().min(1).max(160),
  detailVi: z.string().min(1).max(480),
  status: z.enum(CLOSING_IMPACT_CHECK_STATUSES),
  points: z.number().int().min(0).max(25),
  maxPoints: z.number().int().min(1).max(25),
  articleRef: z.string().min(1).max(80).optional(),
})
export type ClosingImpactCheckItem = z.infer<typeof ClosingImpactCheckItemSchema>

export const ClosingImpactLocalResultSchema = z.object({
  scope: z.enum(CLOSING_IMPACT_SCOPES),
  score: z.number().int().min(0).max(100),
  tier: z.enum(CLOSING_IMPACT_TIERS),
  checks: z.array(ClosingImpactCheckItemSchema).length(5),
  pii: ClosingImpactPiiScanResultSchema,
  reconciliation: ClosingImpactReconciliationSummarySchema.nullable(),
})
export type ClosingImpactLocalResult = z.infer<typeof ClosingImpactLocalResultSchema>

export const ClosingImpactHighlightInputSchema = z.object({
  label: z.string().trim().max(IMPACT_HIGHLIGHT_FIELD_MAX),
  value: z.string().trim().max(IMPACT_HIGHLIGHT_FIELD_MAX),
})
export type ClosingImpactHighlightInput = z.infer<typeof ClosingImpactHighlightInputSchema>

export const ClosingImpactSuggestedHighlightSchema = z.object({
  label: z.string().trim().min(1).max(IMPACT_HIGHLIGHT_FIELD_MAX),
  value: z.string().trim().min(1).max(IMPACT_HIGHLIGHT_FIELD_MAX),
})
export type ClosingImpactSuggestedHighlight = z.infer<typeof ClosingImpactSuggestedHighlightSchema>

export const ClosingImpactCoachSuggestionsSchema = z.object({
  provider: z.enum(CLOSING_IMPACT_COACH_PROVIDERS),
  model: z.string().min(1).max(120),
  coachSummaryVi: z.string().min(1).max(600),
  suggestedOutlineVi: z.string().min(10).max(6_000).nullable(),
  suggestedHighlights: z.array(ClosingImpactSuggestedHighlightSchema).max(5),
  topTipsVi: z.array(z.string().min(1).max(240)).max(5),
  shareableThankYouVi: z.string().min(10).max(CLOSING_IMPACT_SHAREABLE_MAX_CHARS),
})
export type ClosingImpactCoachSuggestions = z.infer<typeof ClosingImpactCoachSuggestionsSchema>

export const ClosingImpactAiRequestSchema = z.object({
  campaignId: z.uuid(),
  summary: z.string().max(CLOSING_IMPACT_AI_MAX_SUMMARY_CHARS),
  highlights: z.array(ClosingImpactHighlightInputSchema).max(IMPACT_HIGHLIGHTS_MAX),
  tone: z.enum(CLOSING_IMPACT_TONES).optional(),
})
export type ClosingImpactAiRequest = z.infer<typeof ClosingImpactAiRequestSchema>

export const ClosingImpactAiResponseSchema = z.object({
  ok: z.literal(true),
  scope: z.enum(CLOSING_IMPACT_SCOPES),
  local: ClosingImpactLocalResultSchema,
  coach: ClosingImpactCoachSuggestionsSchema,
  disclaimerVi: z.string().min(1).max(600),
  checkedAt: z.string().min(1).max(64),
})
export type ClosingImpactAiResponse = z.infer<typeof ClosingImpactAiResponseSchema>

export const ClosingImpactAiErrorResponseSchema = z.object({
  ok: z.literal(false),
  code: z.enum(CLOSING_IMPACT_AI_ERROR_CODES),
  error: z.string().min(1).max(400),
  retryAfterSeconds: z.number().int().positive().optional(),
})
export type ClosingImpactAiErrorResponse = z.infer<typeof ClosingImpactAiErrorResponseSchema>

// ---------------------------------------------------------------------------
// Domain input/output interfaces
// ---------------------------------------------------------------------------

export interface ClosingImpactMilestoneRef {
  title: string
  targetAmountVnd?: string | number | null
  description?: string | null
  disbursementCount?: number | null
  evidenceCount?: number | null
}

export interface ClosingImpactReconciliation {
  asset: string
  isNonVndCampaign: boolean
  paidVnd: bigint
  otherInVnd: bigint
  donationsInVnd: bigint
  disbursedVnd: bigint
  explainedOutVnd: bigint
  unexplainedOutVnd: bigint
  unexplainedOutCount: number
  refundedVnd: bigint
  remainingVnd: bigint
  disbursedSharePercent: number | null
  disbursementsExplainedPercent: number | null
  isReconciled: boolean
  hasUnexplainedOut: boolean
  formatted: ClosingImpactFormattedAmounts
}

export interface ClosingImpactRawPublicTotals {
  asset?: string | null
  paid_amount: BigIntLike
  other_in_amount?: BigIntLike
  disbursed_amount: BigIntLike
  unexplained_out_amount?: BigIntLike
  unexplained_out_count?: BigIntLike
  refunded_amount?: BigIntLike
}

export interface ClosingImpactLocalInput {
  summary: string
  highlights: readonly ImpactHighlight[]
  campaignType: CampaignType
  scope: ClosingImpactScope
  ledgerSnapshot?: ClosingImpactLedgerSnapshot | null
  milestones?: readonly ClosingImpactMilestoneRef[]
}

export interface RedactClosingImpactPiiResult {
  summary: string
  highlights: ImpactHighlight[]
  changed: boolean
  redactedCount: number
  findings: ClosingImpactPiiFinding[]
  hasOffPlatformSolicitation: boolean
}

export interface ShareableThankYouSummaryInput {
  campaignTitle: string
  campaignSlug: string
  campaignType: CampaignType
  origin?: string | null
  summary?: string | null
  highlights?: readonly ImpactHighlight[] | null
  milestones?: readonly ClosingImpactMilestoneRef[] | null
  ledgerSnapshot?: ClosingImpactLedgerSnapshot | null
}

export type ClosingImpactPiiKind = UpdatePiiKind
export type ClosingImpactPiiSeverity = UpdatePiiSeverity

// ---------------------------------------------------------------------------
// Exact BigInt Ledger Snapshot & Reconciliation
// ---------------------------------------------------------------------------

function rawAmountToSnapshotString(value: BigIntLike): string {
  if (value === null || value === undefined) return "0"
  if (typeof value === "bigint") return value.toString()
  if (typeof value === "number") {
    return Number.isSafeInteger(value) && value >= 0 ? BigInt(value).toString() : String(value)
  }
  const trimmed = value.trim()
  return trimmed === "" ? "0" : trimmed
}

function rawCountToNonNegativeInt(value: BigIntLike): number {
  if (value === null || value === undefined) return 0
  if (typeof value === "bigint") {
    if (value <= 0n) return 0
    return value > BigInt(Number.MAX_SAFE_INTEGER) ? Number.MAX_SAFE_INTEGER : Number(value)
  }
  if (typeof value === "number") {
    return Number.isSafeInteger(value) && value >= 0 ? value : 0
  }
  const trimmed = value.trim()
  if (!DECIMAL_UINT_STRING_RE.test(trimmed)) return 0
  const big = BigInt(trimmed)
  return big > BigInt(Number.MAX_SAFE_INTEGER) ? Number.MAX_SAFE_INTEGER : Number(big)
}

/**
 * Converts a whitelisted `public_campaigns` aggregate row (owner-only) into a
 * JSON-serializable `ClosingImpactLedgerSnapshot` without floating-point coercion.
 */
export function buildClosingImpactLedgerSnapshot(raw: ClosingImpactRawPublicTotals): ClosingImpactLedgerSnapshot {
  const normalizedAsset =
    typeof raw.asset === "string" && raw.asset.trim() !== "" ? raw.asset.trim().toUpperCase().slice(0, 16) : "VND"
  return {
    asset: normalizedAsset,
    paidVnd: rawAmountToSnapshotString(raw.paid_amount),
    otherInVnd: rawAmountToSnapshotString(raw.other_in_amount),
    disbursedVnd: rawAmountToSnapshotString(raw.disbursed_amount),
    unexplainedOutVnd: rawAmountToSnapshotString(raw.unexplained_out_amount),
    unexplainedOutCount: rawCountToNonNegativeInt(raw.unexplained_out_count),
    refundedVnd: rawAmountToSnapshotString(raw.refunded_amount),
  }
}

function formatAmountForAsset(amount: bigint, asset: string, isNonVndCampaign: boolean): string {
  if (!isNonVndCampaign) {
    return formatVndBigInt(amount)
  }
  const sign = amount < 0n ? "-" : ""
  const abs = amount < 0n ? -amount : amount
  const grouped = abs.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ".")
  return `${sign}${grouped} ${asset}`
}

/**
 * Pure exact `BigInt` closing impact ledger reconciliation built directly on
 * `computeDecree93LedgerBigInt` and `formatVndBigInt`.
 *
 * Invariants:
 * - Zero floating-point arithmetic (safe well beyond `Number.MAX_SAFE_INTEGER`).
 * - `disbursementsExplainedPercent` is strictly capped at `99` whenever
 *   `unexplainedOutCount > 0 || unexplainedOutVnd > 0n`.
 * - Non-VND campaigns set `isNonVndCampaign: true` and format values with the
 *   explicit asset code instead of `"đ"`.
 */
export function computeClosingImpactReconciliation(snapshot: ClosingImpactLedgerSnapshot): ClosingImpactReconciliation {
  const ledger = computeDecree93LedgerBigInt({
    totals: {
      asset: snapshot.asset,
      paid_amount: snapshot.paidVnd,
      other_in_amount: snapshot.otherInVnd,
      disbursed_amount: snapshot.disbursedVnd,
      unexplained_out_amount: snapshot.unexplainedOutVnd,
      unexplained_out_count: snapshot.unexplainedOutCount,
      refunded_amount: snapshot.refundedVnd,
    },
  })

  const fmt = (v: bigint) => formatAmountForAsset(v, ledger.asset, ledger.isNonVndCampaign)
  const hasUnexplainedOut = ledger.unexplainedOutCount > 0 || ledger.unexplainedOutVnd > 0n

  return {
    asset: ledger.asset,
    isNonVndCampaign: ledger.isNonVndCampaign,
    paidVnd: ledger.paidVnd,
    otherInVnd: ledger.otherInVnd,
    donationsInVnd: ledger.donationsInVnd,
    disbursedVnd: ledger.disbursedVnd,
    explainedOutVnd: ledger.explainedOutVnd,
    unexplainedOutVnd: ledger.unexplainedOutVnd,
    unexplainedOutCount: ledger.unexplainedOutCount,
    refundedVnd: ledger.refundedVnd,
    remainingVnd: ledger.remainingVnd,
    disbursedSharePercent: ledger.disbursedSharePercent,
    disbursementsExplainedPercent: ledger.disbursementsExplainedPercent,
    isReconciled: ledger.isReconciled,
    hasUnexplainedOut,
    formatted: {
      paid: fmt(ledger.paidVnd),
      otherIn: fmt(ledger.otherInVnd),
      donationsIn: fmt(ledger.donationsInVnd),
      disbursed: fmt(ledger.disbursedVnd),
      explainedOut: fmt(ledger.explainedOutVnd),
      unexplainedOut: fmt(ledger.unexplainedOutVnd),
      refunded: fmt(ledger.refundedVnd),
      remaining: fmt(ledger.remainingVnd),
    },
  }
}

/** Converts a `BigInt` reconciliation result into a JSON-serializable summary object. */
export function serializeClosingImpactReconciliation(
  rec: ClosingImpactReconciliation
): ClosingImpactReconciliationSummary {
  return {
    asset: rec.asset,
    isNonVndCampaign: rec.isNonVndCampaign,
    paidVnd: rec.paidVnd.toString(),
    otherInVnd: rec.otherInVnd.toString(),
    donationsInVnd: rec.donationsInVnd.toString(),
    disbursedVnd: rec.disbursedVnd.toString(),
    explainedOutVnd: rec.explainedOutVnd.toString(),
    unexplainedOutVnd: rec.unexplainedOutVnd.toString(),
    unexplainedOutCount: rec.unexplainedOutCount,
    refundedVnd: rec.refundedVnd.toString(),
    remainingVnd: rec.remainingVnd.toString(),
    disbursedSharePercent: rec.disbursedSharePercent,
    disbursementsExplainedPercent: rec.disbursementsExplainedPercent,
    isReconciled: rec.isReconciled,
    hasUnexplainedOut: rec.hasUnexplainedOut,
    formatted: { ...rec.formatted },
  }
}

// ---------------------------------------------------------------------------
// Decree 13/2023 PII Detector & Auto-Masker (summary + all highlights)
// ---------------------------------------------------------------------------

function scanAndMaskSingleSegment(
  raw: string | null | undefined,
  field: ClosingImpactPiiField,
  maxChars: number,
  highlightIndex?: number
): { redacted: string; findings: ClosingImpactPiiFinding[]; changed: boolean } {
  const bounded = (raw ?? "").slice(0, maxChars)
  if (!bounded) {
    return { redacted: "", findings: [], changed: false }
  }

  const res = redactUpdateDraftPii({ title: "", body: bounded })
  const findings: ClosingImpactPiiFinding[] = res.findings.map((finding) => ({
    kind: finding.kind,
    severity: finding.severity,
    field,
    ...(highlightIndex !== undefined ? { highlightIndex } : {}),
    count: finding.count,
    maskedSamples: [...finding.maskedSamples],
    labelVi: finding.labelVi,
    adviceVi: finding.adviceVi,
  }))

  return {
    redacted: res.body,
    findings,
    changed: res.body !== bounded,
  }
}

function summarizeClosingImpactFindings(findings: readonly ClosingImpactPiiFinding[]): ClosingImpactPiiScanResult {
  let hasHighSeverityPii = false
  let hasOffPlatformSolicitation = false
  let totalMatches = 0
  let redactableMatches = 0

  for (const finding of findings) {
    totalMatches += finding.count
    if (finding.kind === "off_platform_solicitation") {
      hasOffPlatformSolicitation = true
    } else {
      redactableMatches += finding.count
      if (finding.severity === "high") {
        hasHighSeverityPii = true
      }
    }
  }

  return {
    findings: [...findings],
    hasHighSeverityPii,
    hasOffPlatformSolicitation,
    totalMatches,
    redactableMatches,
  }
}

/**
 * Pure browser-local Decree 13/2023 PII detector for Closing Impact Reports.
 * Scans BOTH `summary` (<= 20,000 chars) and every `highlights[i].label` and
 * `highlights[i].value` (<= 10 x 120 chars). `maskedSamples` NEVER contains raw PII.
 */
export function scanClosingImpactPii(draft: {
  summary?: string | null
  highlights?: readonly ImpactHighlight[] | null
}): ClosingImpactPiiScanResult {
  const findings: ClosingImpactPiiFinding[] = []

  const summaryRes = scanAndMaskSingleSegment(draft.summary, "summary", CLOSING_IMPACT_MAX_SUMMARY_SCAN_CHARS)
  findings.push(...summaryRes.findings)

  const boundedHighlights = (draft.highlights ?? []).slice(0, IMPACT_HIGHLIGHTS_MAX)
  for (let i = 0; i < boundedHighlights.length; i += 1) {
    const item = boundedHighlights[i]
    const labelRes = scanAndMaskSingleSegment(item?.label, "highlight_label", IMPACT_HIGHLIGHT_FIELD_MAX, i)
    const valueRes = scanAndMaskSingleSegment(item?.value, "highlight_value", IMPACT_HIGHLIGHT_FIELD_MAX, i)
    findings.push(...labelRes.findings, ...valueRes.findings)
  }

  return summarizeClosingImpactFindings(findings)
}

/**
 * 1-click VND/date/URL/`@give.vn`-safe Decree 13 PII auto-masker for Closing
 * Impact Reports across `summary` AND every `highlights[i].label` / `.value`.
 */
export function redactClosingImpactPii(draft: {
  summary?: string | null
  highlights?: readonly ImpactHighlight[] | null
}): RedactClosingImpactPiiResult {
  const findings: ClosingImpactPiiFinding[] = []
  let changed = false

  const summaryRes = scanAndMaskSingleSegment(draft.summary, "summary", CLOSING_IMPACT_MAX_SUMMARY_SCAN_CHARS)
  findings.push(...summaryRes.findings)
  if (summaryRes.changed) changed = true

  const boundedHighlights = (draft.highlights ?? []).slice(0, IMPACT_HIGHLIGHTS_MAX)
  const redactedHighlights: ImpactHighlight[] = []
  for (let i = 0; i < boundedHighlights.length; i += 1) {
    const item = boundedHighlights[i]
    const labelRes = scanAndMaskSingleSegment(item?.label, "highlight_label", IMPACT_HIGHLIGHT_FIELD_MAX, i)
    const valueRes = scanAndMaskSingleSegment(item?.value, "highlight_value", IMPACT_HIGHLIGHT_FIELD_MAX, i)
    findings.push(...labelRes.findings, ...valueRes.findings)
    if (labelRes.changed || valueRes.changed) changed = true
    redactedHighlights.push({
      label: labelRes.redacted,
      value: valueRes.redacted,
    })
  }

  const summaryStats = summarizeClosingImpactFindings(findings)
  return {
    summary: summaryRes.redacted,
    highlights: redactedHighlights,
    changed,
    redactedCount: summaryStats.redactableMatches,
    findings: summaryStats.findings,
    hasOffPlatformSolicitation: summaryStats.hasOffPlatformSolicitation,
  }
}

/** Convenience helper for masking a single free-text closing report string safely. */
export function redactClosingImpactTextPii(raw: string, maxChars = CLOSING_IMPACT_MAX_SUMMARY_SCAN_CHARS): string {
  return redactUpdateTextPii(raw, maxChars)
}

// ---------------------------------------------------------------------------
// Deterministic 0–100 5-Check Closing Transparency Readiness Scorer
// ---------------------------------------------------------------------------

const FINANCIAL_NARRATIVE_CUE_RE =
  /(?:gi[ảa]i[ \t]+ng[âa]n|sao[ \t]+k[êe]|thu[ \t]*[-–—]?[ \t]*chi|t[ổo]ng[ \t]+thu|t[ổo]ng[ \t]+chi|t[ổo]ng[ \t]+ti[ếe]p[ \t]+nh[ậa]n|quy[ếe]t[ \t]+to[áa]n|t[ồo]n[ \t]+qu[ỹy]|ho[àa]n[ \t]+tr[ảa]|ho[àa]n[ \t]+ti[ềe]n|đ[ốo]i[ \t]+so[áa]t|ng[âa]n[ \t]+s[áa]ch|\d{1,3}(?:[.,]\d{3})*[ \u00a0]*(?:vn[dđ]|đ[ồo]ng|₫|đ|tri[ệe]u|t[ỷy]))/iu

const QUANTITATIVE_HIGHLIGHT_VALUE_RE = /\d/

const MILESTONE_CUE_RE =
  /(?:(?<![\p{L}\p{N}])m[ốo]c(?![\p{L}\p{N}])|(?<![\p{L}\p{N}])đ[ợo]t[ \t]*(?:\d+|cu[ốo]i|1|2|3)|giai[ \t]+đo[ạa]n|h[ạa]ng[ \t]+m[ụu]c|ho[àa]n[ \t]+th[àa]nh|b[àa]n[ \t]+giao|t[ổo]ng[ \t]+k[ếe]t)/iu

const PROOF_EVIDENCE_CUE_RE =
  /(?:h[óo]a[ \t]+đ[ơo]n|bi[êe]n[ \t]+b[ảa]n|ch[ứu]ng[ \t]+t[ừu]|sao[ \t]+k[êe]|nghi[ệe]m[ \t]+thu|x[áa]c[ \t]+nh[ậa]n|\/bao-cao|\/sao-ke|b[áa]o[ \t]+c[áa]o[ \t]+c[ôo]ng[ \t]+khai|minh[ \t]+ch[ứu]ng|[ảa]nh[ \t]+b[àa]n[ \t]+giao)/iu

const GRATITUDE_CUE_RE =
  /(?:c[ảa]m[ \t]+[ơo]n|tri[ \t]+[âa]n|bi[ếe]t[ \t]+[ơo]n|tr[âa]n[ \t]+tr[ọo]ng|đ[ồo]ng[ \t]+h[àa]nh|nh[àa][ \t]+h[ảa]o[ \t]+t[âa]m|ng[ươu][ờo]i[ \t]+[ủu]ng[ \t]+h[ộo]|m[ạa]nh[ \t]+th[ươu][ờo]ng[ \t]+qu[âa]n|c[ộo]ng[ \t]+đ[ồo]ng)/iu

const MARKDOWN_STRUCTURE_RE = /(?:^|\n)[ \t]*(?:#{1,3}[ \t]+\S|[-*+][ \t]+\S|\d+\.[ \t]+\S)/

function trimmedCodePointLength(value: string | null | undefined): number {
  const trimmed = (value ?? "").trim()
  return trimmed === "" ? 0 : Array.from(trimmed).length
}

function foldForMatch(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "D")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim()
}

function matchesAnyMilestoneTitle(
  combinedFolded: string,
  milestones: readonly ClosingImpactMilestoneRef[] | undefined
): string | null {
  if (!milestones || milestones.length === 0 || !combinedFolded) return null
  for (const milestone of milestones.slice(0, 15)) {
    const foldedTitle = foldForMatch(milestone.title)
    if (foldedTitle.length < 3) continue
    if (combinedFolded.includes(foldedTitle)) {
      return milestone.title.trim()
    }
    const significantTokens = foldedTitle.split(/[^a-z0-9]+/).filter((t) => t.length >= 3)
    if (significantTokens.length >= 2) {
      const matched = significantTokens.filter((token) => combinedFolded.includes(token))
      if (matched.length >= Math.min(3, significantTokens.length)) {
        return milestone.title.trim()
      }
    }
  }
  return null
}

function tierFromScore(score: number): ClosingImpactReadinessTier {
  if (score >= 80) return "ready"
  if (score >= 50) return "needs_polish"
  return "incomplete"
}

function describePiiFieldsVi(findings: readonly ClosingImpactPiiFinding[]): string {
  const labels = new Set<string>()
  for (const f of findings) {
    if (f.field === "summary") {
      labels.add("nội dung báo cáo")
    } else if (f.highlightIndex !== undefined) {
      labels.add(`chỉ số nổi bật #${f.highlightIndex + 1}`)
    } else {
      labels.add("chỉ số nổi bật")
    }
  }
  return [...labels].join(", ")
}

/**
 * Deterministic 0–100 Closing Impact Report transparency readiness scorer
 * (5 weighted checks totaling 100 points):
 * 1. `financial_reconciliation` (25 pts)
 * 2. `impact_metrics_highlights` (25 pts)
 * 3. `milestone_execution_proof` (20 pts)
 * 4. `narrative_and_gratitude` (15 pts)
 * 5. `privacy_decree13_cleanliness` (15 pts)
 *
 * Honesty invariants:
 * - When `scope === "content_only"` or `ledgerSnapshot` is absent, NEVER claims
 *   100% financial reconciliation; explicitly notes owner-only ledger check.
 * - Score is strictly capped at `<= 79` (`needs_polish` / `incomplete`) whenever
 *   `pii.hasHighSeverityPii || pii.hasOffPlatformSolicitation`, OR when owner
 *   reconciliation detects `!isReconciled || hasUnexplainedOut`.
 */
export function evaluateClosingImpactLocal(input: ClosingImpactLocalInput): ClosingImpactLocalResult {
  const summary = (input.summary ?? "").slice(0, CLOSING_IMPACT_MAX_SUMMARY_SCAN_CHARS).trim()
  const rawHighlights = (input.highlights ?? []).slice(0, IMPACT_HIGHLIGHTS_MAX)
  const completeHighlights = rawHighlights.filter((h) => h.label.trim().length > 0 && h.value.trim().length > 0)
  const partialHighlights = rawHighlights.filter((h) => h.label.trim().length > 0 !== h.value.trim().length > 0)

  const combinedText = [summary, ...completeHighlights.map((h) => `${h.label.trim()}: ${h.value.trim()}`)]
    .filter(Boolean)
    .join("\n")
  const combinedFolded = foldForMatch(combinedText)

  const pii = scanClosingImpactPii({ summary, highlights: rawHighlights })
  const rec =
    input.scope === "owner" && input.ledgerSnapshot ? computeClosingImpactReconciliation(input.ledgerSnapshot) : null
  const serializedRec = rec ? serializeClosingImpactReconciliation(rec) : null

  const checks: ClosingImpactCheckItem[] = []
  let totalPoints = 0

  // 1. financial_reconciliation (25 pts)
  const mentionsFinancials = FINANCIAL_NARRATIVE_CUE_RE.test(combinedText)
  if (rec) {
    if (rec.isNonVndCampaign) {
      const pts = 15
      totalPoints += pts
      checks.push({
        id: "financial_reconciliation",
        labelVi: "Đối soát thu–chi công khai (NĐ 93)",
        detailVi: `Chiến dịch sử dụng đơn vị tiền tệ ${rec.asset} (không phải VNĐ), nên bộ kiểm tra không tự quy đổi sang VNĐ. Hãy tự đối chiếu tổng thu (${rec.formatted.paid}) và đã chi (${rec.formatted.disbursed}) theo đúng đơn vị ${rec.asset}.`,
        status: "warn",
        points: pts,
        maxPoints: 25,
        articleRef: "Điều 19 NĐ 93/2021",
      })
    } else if (!rec.isReconciled) {
      const pts = 5
      totalPoints += pts
      checks.push({
        id: "financial_reconciliation",
        labelVi: "Đối soát thu–chi công khai (NĐ 93)",
        detailVi:
          "Số liệu sổ cái công khai đang có chênh lệch hoặc bất thường đầu vào. Hãy kiểm tra lại sao kê và bảng tổng hợp thu–chi trước khi công bố báo cáo tổng kết.",
        status: "missing",
        points: pts,
        maxPoints: 25,
        articleRef: "Điều 19 NĐ 93/2021",
      })
    } else if (rec.hasUnexplainedOut) {
      const pts = 12
      totalPoints += pts
      const explainedPct = rec.disbursementsExplainedPercent ?? 0
      checks.push({
        id: "financial_reconciliation",
        labelVi: "Đối soát thu–chi công khai (NĐ 93)",
        detailVi: `Còn ${rec.unexplainedOutCount} khoản chi chưa giải trình (${rec.formatted.unexplainedOut}; tỷ lệ giải trình tối đa ${explainedPct}%). Hãy bổ sung chứng từ giải trình trước khi khẳng định đã quyết toán đầy đủ.`,
        status: "warn",
        points: pts,
        maxPoints: 25,
        articleRef: "Điều 19 NĐ 93/2021",
      })
    } else if (mentionsFinancials || rec.paidVnd === 0n) {
      const pts = 25
      totalPoints += pts
      const explainedNote =
        rec.disbursedVnd > 0n
          ? `tỷ lệ giải trình chứng từ đạt ${rec.disbursementsExplainedPercent ?? 100}%`
          : "chưa phát sinh khoản chi chưa giải trình"
      checks.push({
        id: "financial_reconciliation",
        labelVi: "Đối soát thu–chi công khai (NĐ 93)",
        detailVi: `Sổ cái công khai khớp chính xác từng đồng (tiếp nhận ${rec.formatted.paid}, đã giải ngân ${rec.formatted.disbursed}, hoàn trả ${rec.formatted.refunded}, tồn quỹ ${rec.formatted.remaining}; ${explainedNote}).`,
        status: "pass",
        points: pts,
        maxPoints: 25,
        articleRef: "Điều 19 NĐ 93/2021",
      })
    } else {
      const pts = 18
      totalPoints += pts
      checks.push({
        id: "financial_reconciliation",
        labelVi: "Đối soát thu–chi công khai (NĐ 93)",
        detailVi: `Sổ cái công khai đã khớp (tiếp nhận ${rec.formatted.paid}, đã giải ngân ${rec.formatted.disbursed}), nhưng nội dung báo cáo chưa nhắc tới tổng thu–chi hoặc đường dẫn sao kê để người ủng hộ đọc nhanh.`,
        status: "warn",
        points: pts,
        maxPoints: 25,
        articleRef: "Điều 19 NĐ 93/2021",
      })
    }
  } else {
    // `scope === "content_only"` (co-organizer editor) or no ledger snapshot
    if (mentionsFinancials) {
      const pts = 18
      totalPoints += pts
      checks.push({
        id: "financial_reconciliation",
        labelVi: "Đối soát thu–chi công khai (NĐ 93)",
        detailVi:
          "Nội dung đã đề cập kết quả sử dụng quỹ hoặc sao kê, nhưng đối soát số liệu thu–chi tự động chỉ hiển thị cho chủ chiến dịch (#264). Hãy nhờ chủ chiến dịch kiểm tra lại bảng đối soát trước khi công bố.",
        status: "warn",
        points: pts,
        maxPoints: 25,
        articleRef: "Điều 19 NĐ 93/2021",
      })
    } else {
      const pts = 6
      totalPoints += pts
      checks.push({
        id: "financial_reconciliation",
        labelVi: "Đối soát thu–chi công khai (NĐ 93)",
        detailVi:
          "Nội dung chưa tóm lược tình hình sử dụng quỹ/sao kê; đồng thời quyền đối soát số liệu thu–chi tự động chỉ dành cho chủ chiến dịch (#264). Hãy phối hợp với chủ chiến dịch bổ sung số liệu công khai trước khi công bố.",
        status: "missing",
        points: pts,
        maxPoints: 25,
        articleRef: "Điều 19 NĐ 93/2021",
      })
    }
  }

  // 2. impact_metrics_highlights (25 pts)
  const quantitativeCount = completeHighlights.filter((h) => QUANTITATIVE_HIGHLIGHT_VALUE_RE.test(h.value)).length
  if (completeHighlights.length === 0) {
    checks.push({
      id: "impact_metrics_highlights",
      labelVi: "Chỉ số tác động nổi bật (1–10 mục)",
      detailVi:
        partialHighlights.length > 0
          ? "Có chỉ số nổi bật đang nhập dở (thiếu tiêu đề hoặc giá trị). Hãy điền đầy đủ ít nhất 1–3 chỉ số định lượng cụ thể (ví dụ: 120 học sinh, 3 phòng học)."
          : "Chưa có chỉ số tác động nổi bật nào. Hãy thêm 1–10 chỉ số cụ thể có số lượng rõ ràng để người ủng hộ thấy ngay kết quả.",
      status: "missing",
      points: 0,
      maxPoints: 25,
    })
  } else if (completeHighlights.length >= 3 && quantitativeCount >= 2 && partialHighlights.length === 0) {
    const pts = 25
    totalPoints += pts
    checks.push({
      id: "impact_metrics_highlights",
      labelVi: "Chỉ số tác động nổi bật (1–10 mục)",
      detailVi: `Đã có ${completeHighlights.length}/${IMPACT_HIGHLIGHTS_MAX} chỉ số nổi bật hoàn chỉnh (${quantitativeCount} chỉ số định lượng rõ ràng).`,
      status: "pass",
      points: pts,
      maxPoints: 25,
    })
  } else {
    const pts = completeHighlights.length >= 2 && quantitativeCount >= 1 ? 18 : 14
    totalPoints += pts
    const notes: string[] = []
    if (completeHighlights.length < 3) {
      notes.push(`hiện có ${completeHighlights.length} chỉ số (khuyến nghị 3–5 chỉ số tiêu biểu)`)
    }
    if (quantitativeCount < Math.min(2, completeHighlights.length)) {
      notes.push("nên kèm số liệu định lượng cụ thể (số người thụ hưởng, số suất, tỷ lệ %)")
    }
    if (partialHighlights.length > 0) {
      notes.push(`còn ${partialHighlights.length} dòng nhập chưa đủ cả tiêu đề và giá trị`)
    }
    checks.push({
      id: "impact_metrics_highlights",
      labelVi: "Chỉ số tác động nổi bật (1–10 mục)",
      detailVi: `Chỉ số tác động đạt mức cơ bản: ${notes.join("; ")}.`,
      status: "warn",
      points: pts,
      maxPoints: 25,
    })
  }

  // 3. milestone_execution_proof (20 pts)
  const matchedMilestone = matchesAnyMilestoneTitle(combinedFolded, input.milestones)
  const hasMilestoneCue = Boolean(matchedMilestone) || MILESTONE_CUE_RE.test(combinedText)
  const hasProofCue = PROOF_EVIDENCE_CUE_RE.test(combinedText)
  const hasMilestoneRollupEvidence = (input.milestones ?? []).some(
    (m) => (m.evidenceCount ?? 0) > 0 || (m.disbursementCount ?? 0) > 0
  )

  if (hasMilestoneCue && (hasProofCue || hasMilestoneRollupEvidence)) {
    const pts = 20
    totalPoints += pts
    const safeMilestone = matchedMilestone
      ? redactClosingImpactTextPii(matchedMilestone, 100).replace(/\s+/g, " ").trim().slice(0, 100)
      : null
    checks.push({
      id: "milestone_execution_proof",
      labelVi: "Hoàn thành mốc & minh chứng giải ngân",
      detailVi: safeMilestone
        ? `Báo cáo đã gắn kết quả thực hiện với mốc "${safeMilestone}" và dẫn chiếu chứng từ/sao kê đối chiếu.`
        : "Báo cáo đã nêu rõ kết quả hoàn thành các mốc/hạng mục và dẫn chiếu chứng từ/sao kê minh chứng.",
      status: "pass",
      points: pts,
      maxPoints: 20,
    })
  } else if (hasMilestoneCue || hasProofCue) {
    const pts = 12
    totalPoints += pts
    checks.push({
      id: "milestone_execution_proof",
      labelVi: "Hoàn thành mốc & minh chứng giải ngân",
      detailVi: hasMilestoneCue
        ? "Đã nhắc tới mốc/hạng mục thực hiện, nhưng nên dẫn chiếu thêm hóa đơn, biên bản bàn giao hoặc trang báo cáo/sao kê công khai."
        : "Đã nhắc tới chứng từ/sao kê, nhưng nên nêu rõ kết quả hoàn thành từng mốc hoặc hạng mục chính của chiến dịch.",
      status: "warn",
      points: pts,
      maxPoints: 20,
    })
  } else {
    checks.push({
      id: "milestone_execution_proof",
      labelVi: "Hoàn thành mốc & minh chứng giải ngân",
      detailVi:
        input.campaignType === "back"
          ? "Chưa nêu rõ tình trạng hoàn thành các mốc sản xuất/giao quà và biên bản/minh chứng bàn giao."
          : "Chưa nêu rõ các mốc đã hoàn thành và chứng từ giải ngân (hóa đơn, biên bản bàn giao, sao kê công khai).",
      status: "missing",
      points: 0,
      maxPoints: 20,
    })
  }

  // 4. narrative_and_gratitude (15 pts)
  const summaryLen = trimmedCodePointLength(summary)
  const hasGratitude = GRATITUDE_CUE_RE.test(summary)
  const hasStructure = MARKDOWN_STRUCTURE_RE.test(summary)

  if (summaryLen < 60) {
    checks.push({
      id: "narrative_and_gratitude",
      labelVi: "Nội dung tổng kết & lời tri ân (>= 150 ký tự)",
      detailVi: `Nội dung tổng kết hiện có ${summaryLen} ký tự. Hãy viết tối thiểu ${CLOSING_IMPACT_SUMMARY_MIN_CHARS} ký tự tóm tắt kết quả, bài học và lời cảm ơn người ủng hộ.`,
      status: "missing",
      points: 0,
      maxPoints: 15,
    })
  } else if (summaryLen < CLOSING_IMPACT_SUMMARY_MIN_CHARS || !hasGratitude) {
    const pts = summaryLen >= CLOSING_IMPACT_SUMMARY_MIN_CHARS ? 10 : 7
    totalPoints += pts
    const reasons: string[] = []
    if (summaryLen < CLOSING_IMPACT_SUMMARY_MIN_CHARS) {
      reasons.push(`mới đạt ${summaryLen}/${CLOSING_IMPACT_SUMMARY_MIN_CHARS} ký tự tối thiểu`)
    }
    if (!hasGratitude) {
      reasons.push("chưa có lời cảm ơn / tri ân người ủng hộ")
    }
    checks.push({
      id: "narrative_and_gratitude",
      labelVi: "Nội dung tổng kết & lời tri ân (>= 150 ký tự)",
      detailVi: `Phần tự sự cần bổ sung thêm: ${reasons.join(" và ")}.`,
      status: "warn",
      points: pts,
      maxPoints: 15,
    })
  } else {
    const pts = 15
    totalPoints += pts
    checks.push({
      id: "narrative_and_gratitude",
      labelVi: "Nội dung tổng kết & lời tri ân (>= 150 ký tự)",
      detailVi: hasStructure
        ? `Nội dung tổng kết đầy đặn (${summaryLen} ký tự), có cấu trúc Markdown rõ ràng và lời tri ân người ủng hộ.`
        : `Nội dung tổng kết đầy đặn (${summaryLen} ký tự) và có lời tri ân; bạn có thể chia mục bằng tiêu đề (##) hoặc gạch đầu dòng (-) để dễ đọc hơn.`,
      status: "pass",
      points: pts,
      maxPoints: 15,
    })
  }

  // 5. privacy_decree13_cleanliness (15 pts)
  if (pii.hasHighSeverityPii || pii.hasOffPlatformSolicitation) {
    const issues: string[] = []
    if (pii.hasHighSeverityPii) {
      issues.push("dữ liệu cá nhân nhạy cảm chưa che (SĐT/CCCD/STK/mã định danh)")
    }
    if (pii.hasOffPlatformSolicitation) {
      issues.push("dấu hiệu kêu gọi chuyển tiền ngoài nền tảng")
    }
    const where = describePiiFieldsVi(pii.findings)
    checks.push({
      id: "privacy_decree13_cleanliness",
      labelVi: "An toàn dữ liệu cá nhân (NĐ 13/2023)",
      detailVi: `Phát hiện ${issues.join(" và ")} tại ${where}. Hãy bấm che tự động dữ liệu cá nhân trước khi lưu hoặc công bố báo cáo.`,
      status: "missing",
      points: 0,
      maxPoints: 15,
      articleRef: pii.hasOffPlatformSolicitation ? "Điều 17 NĐ 93/2021 & NĐ 13/2023" : "NĐ 13/2023/NĐ-CP",
    })
  } else if (pii.findings.length > 0) {
    const pts = 8
    totalPoints += pts
    const where = describePiiFieldsVi(pii.findings)
    checks.push({
      id: "privacy_decree13_cleanliness",
      labelVi: "An toàn dữ liệu cá nhân (NĐ 13/2023)",
      detailVi: `Phát hiện địa chỉ email cá nhân tại ${where}. Nên che trước khi công bố công khai theo Nghị định 13/2023/NĐ-CP.`,
      status: "warn",
      points: pts,
      maxPoints: 15,
      articleRef: "NĐ 13/2023/NĐ-CP",
    })
  } else {
    const pts = 15
    totalPoints += pts
    checks.push({
      id: "privacy_decree13_cleanliness",
      labelVi: "An toàn dữ liệu cá nhân (NĐ 13/2023)",
      detailVi:
        "Không phát hiện dữ liệu cá nhân nhạy cảm chưa che (SĐT, CCCD, STK, email cá nhân, mã định danh) trong nội dung báo cáo và toàn bộ chỉ số nổi bật.",
      status: "pass",
      points: pts,
      maxPoints: 15,
      articleRef: "NĐ 13/2023/NĐ-CP",
    })
  }

  let score = Math.max(0, Math.min(100, Math.round(totalPoints)))
  const mustCapBelowReady =
    pii.hasHighSeverityPii ||
    pii.hasOffPlatformSolicitation ||
    (rec !== null && (!rec.isReconciled || rec.hasUnexplainedOut))
  if (mustCapBelowReady && score > 79) {
    score = 79
  }

  return {
    scope: input.scope,
    score,
    tier: tierFromScore(score),
    checks,
    pii,
    reconciliation: serializedRec,
  }
}

// ---------------------------------------------------------------------------
// Shareable Vietnamese Social Thank-You Summary (Facebook / Zalo, PII-safe)
// ---------------------------------------------------------------------------

function normalizeSafeSlug(slug: string | null | undefined): string | null {
  if (typeof slug !== "string") return null
  const trimmed = slug.trim()
  if (trimmed.length === 0 || trimmed.length > DECREE_93_MAX_SLUG_LENGTH) return null
  return SLUG_PATTERN.test(trimmed) ? trimmed : null
}

function cleanSingleLinePiiSafe(raw: string, maxChars: number): string {
  return redactClosingImpactTextPii(raw, maxChars * 2)
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, maxChars)
    .trim()
}

/**
 * Produces a clean, PII-safe Vietnamese social thank-you summary suitable for
 * Facebook/Zalo sharing, grounded strictly in verified `BigInt` figures (only
 * when an owner `ledgerSnapshot` is provided), redacted highlights/milestones,
 * and canonical links to `/chien-dich/[slug]` and `/chien-dich/[slug]/bao-cao`.
 */
export function formatShareableThankYouSummary(input: ShareableThankYouSummaryInput): string {
  const safeOrigin = sanitizeDecree93Origin(input.origin)
  const safeSlug = normalizeSafeSlug(input.campaignSlug)
  const safeTitle = cleanSingleLinePiiSafe(input.campaignTitle || "Chiến dịch trên Give", 160) || "Chiến dịch trên Give"
  const rec = input.ledgerSnapshot ? computeClosingImpactReconciliation(input.ledgerSnapshot) : null

  const lines: string[] = []
  lines.push(
    input.campaignType === "give"
      ? `Lời tri ân & Báo cáo tổng kết chiến dịch "${safeTitle}"`
      : `Cảm ơn cộng đồng & Tổng kết chiến dịch "${safeTitle}"`
  )
  lines.push("")
  lines.push(
    input.campaignType === "give"
      ? "Chân thành cảm ơn quý nhà hảo tâm và cộng đồng đã đồng hành, tin tưởng cùng chiến dịch."
      : "Chân thành cảm ơn tất cả người ủng hộ đã đồng hành cùng dự án đến khi hoàn thành."
  )

  if (rec && rec.isReconciled) {
    lines.push("")
    lines.push("Tổng hợp tài chính công khai trên Give:")
    if (rec.isNonVndCampaign) {
      lines.push(`- Đơn vị tiền tệ: ${rec.asset} (không tự quy đổi VNĐ)`)
      lines.push(`- Tổng tiếp nhận: ${rec.formatted.paid}`)
      lines.push(`- Đã giải ngân: ${rec.formatted.disbursed}`)
    } else {
      lines.push(`- Tổng tiếp nhận: ${rec.formatted.paid}`)
      lines.push(`- Đã giải ngân: ${rec.formatted.disbursed}`)
      if (rec.refundedVnd > 0n) {
        lines.push(`- Đã hoàn trả: ${rec.formatted.refunded}`)
      }
      if (rec.remainingVnd > 0n) {
        lines.push(`- Số dư còn lại: ${rec.formatted.remaining}`)
      }
      if (rec.disbursementsExplainedPercent !== null) {
        const explainedSuffix = rec.hasUnexplainedOut
          ? ` (còn ${rec.unexplainedOutCount} khoản đang tiếp tục cập nhật chứng từ)`
          : " (đã giải trình đầy đủ chứng từ)"
        lines.push(`- Tỷ lệ giải trình giải ngân: ${rec.disbursementsExplainedPercent}%${explainedSuffix}`)
      }
    }
  }

  const redactedHighlights = (input.highlights ?? [])
    .slice(0, IMPACT_HIGHLIGHTS_MAX)
    .map((h) => ({
      label: cleanSingleLinePiiSafe(h.label, IMPACT_HIGHLIGHT_FIELD_MAX),
      value: cleanSingleLinePiiSafe(h.value, IMPACT_HIGHLIGHT_FIELD_MAX),
    }))
    .filter((h) => h.label.length > 0 && h.value.length > 0)
    .slice(0, 5)

  if (redactedHighlights.length > 0) {
    lines.push("")
    lines.push("Kết quả nổi bật:")
    for (const item of redactedHighlights) {
      lines.push(`- ${item.label}: ${item.value}`)
    }
  }

  const redactedMilestones = (input.milestones ?? [])
    .slice(0, 3)
    .map((m) => cleanSingleLinePiiSafe(m.title, 100))
    .filter((t) => t.length > 0)

  if (redactedMilestones.length > 0) {
    lines.push("")
    lines.push("Các mốc đã triển khai:")
    for (const title of redactedMilestones) {
      lines.push(`- ${title}`)
    }
  }

  if (safeSlug) {
    const encodedSlug = encodeURIComponent(safeSlug)
    lines.push("")
    lines.push(`Xem chi tiết chiến dịch: ${safeOrigin}/chien-dich/${encodedSlug}`)
    lines.push(`Xem báo cáo & sao kê minh bạch: ${safeOrigin}/chien-dich/${encodedSlug}/bao-cao`)
  }

  const joined = lines.join("\n").trim()
  return redactClosingImpactTextPii(joined, CLOSING_IMPACT_SHAREABLE_MAX_CHARS)
    .slice(0, CLOSING_IMPACT_SHAREABLE_MAX_CHARS)
    .trim()
}

// ---------------------------------------------------------------------------
// Deterministic Vietnamese Fallback Coach (zero invented VND figures, PII-safe)
// ---------------------------------------------------------------------------

function buildDeterministicSuggestedHighlights(
  rec: ClosingImpactReconciliation | null,
  milestones: readonly ClosingImpactMilestoneRef[] | undefined,
  redactedHighlights: readonly ImpactHighlight[]
): ClosingImpactSuggestedHighlight[] {
  const suggestions: ClosingImpactSuggestedHighlight[] = []
  const seenLabels = new Set<string>()

  const pushUnique = (label: string, value: string) => {
    const cleanLabel = label.trim().slice(0, IMPACT_HIGHLIGHT_FIELD_MAX)
    const cleanValue = value.trim().slice(0, IMPACT_HIGHLIGHT_FIELD_MAX)
    if (!cleanLabel || !cleanValue) return
    const key = foldForMatch(cleanLabel)
    if (seenLabels.has(key) || suggestions.length >= 5) return
    seenLabels.add(key)
    suggestions.push({ label: cleanLabel, value: cleanValue })
  }

  if (rec && rec.isReconciled) {
    pushUnique("Tổng tiếp nhận công khai", rec.formatted.paid)
    pushUnique("Tổng đã giải ngân", rec.formatted.disbursed)
    if (rec.refundedVnd > 0n) {
      pushUnique("Đã hoàn trả người ủng hộ", rec.formatted.refunded)
    }
    if (!rec.isNonVndCampaign && rec.disbursementsExplainedPercent !== null) {
      pushUnique("Tỷ lệ giải trình chứng từ", `${rec.disbursementsExplainedPercent}%`)
    }
  }

  if (milestones && milestones.length > 0) {
    pushUnique("Số mốc kế hoạch đã lập", `${milestones.length} mốc`)
  }

  for (const h of redactedHighlights) {
    if (suggestions.length >= 5) break
    pushUnique(h.label, h.value)
  }

  return suggestions.slice(0, 5)
}

function buildDeterministicOutline(params: {
  campaignType: CampaignType
  scope: ClosingImpactScope
  rec: ClosingImpactReconciliation | null
  redactedSummary: string
  milestones: readonly ClosingImpactMilestoneRef[] | undefined
  tone: ClosingImpactTone
}): string {
  const { campaignType, scope, rec, redactedSummary, milestones, tone } = params

  const opening =
    tone === "formal"
      ? "Kính gửi quý nhà hảo tâm, cơ quan phối hợp và cộng đồng, chúng tôi xin gửi báo cáo tổng kết kết quả thực hiện chiến dịch."
      : tone === "community"
        ? "Cảm ơn cả nhà và cộng đồng đã cùng nhau đi trọn hành trình của chiến dịch. Dưới đây là báo cáo tổng kết công khai những kết quả đạt được."
        : "Xin chân thành tri ân quý nhà hảo tâm và cộng đồng đã tin tưởng, đồng hành giúp chiến dịch hoàn thành mục tiêu đề ra."

  const sections: string[] = [opening, ""]

  const trimmedDraft = redactedSummary.trim()
  if (trimmedDraft) {
    sections.push("## Nội dung bản nháp hiện có (đã rà soát dữ liệu cá nhân)", trimmedDraft, "")
  }

  sections.push("## 1. Tổng hợp tài chính & đối soát công khai")
  if (scope === "owner" && rec && rec.isReconciled) {
    sections.push(`- Tổng tiếp nhận công khai: ${rec.formatted.paid}.`)
    sections.push(`- Tổng đã giải ngân: ${rec.formatted.disbursed}.`)
    if (rec.refundedVnd > 0n) {
      sections.push(`- Đã hoàn trả: ${rec.formatted.refunded}.`)
    }
    if (rec.remainingVnd > 0n) {
      sections.push(`- Số dư còn lại: ${rec.formatted.remaining} (nêu rõ phương án xử lý/chuyển giao theo quy định).`)
    }
    if (!rec.isNonVndCampaign && rec.disbursementsExplainedPercent !== null) {
      sections.push(
        rec.hasUnexplainedOut
          ? `- Tỷ lệ giải trình chứng từ: ${rec.disbursementsExplainedPercent}% (còn ${rec.unexplainedOutCount} khoản chi ${rec.formatted.unexplainedOut} đang tiếp tục cập nhật chứng từ).`
          : `- Tỷ lệ giải trình chứng từ: ${rec.disbursementsExplainedPercent}% (đối chiếu đầy đủ trên sao kê công khai).`
      )
    }
  } else if (scope === "content_only") {
    sections.push(
      "- [Chủ chiến dịch bổ sung tổng thu, tổng chi và tình trạng đối soát từ bảng sao kê công khai trên Give — đồng tổ chức không tự điền số liệu tài chính]."
    )
  } else {
    sections.push("- [Kiểm tra lại bảng tổng hợp thu–chi trên trang sao kê công khai và điền số liệu chính xác].")
  }
  sections.push("")

  sections.push("## 2. Kết quả thực hiện các mốc & tác động thực tế")
  if (milestones && milestones.length > 0) {
    for (const m of milestones.slice(0, 5)) {
      const safeTitle = cleanSingleLinePiiSafe(m.title, 100)
      if (safeTitle) {
        sections.push(`- ${safeTitle}: [điền kết quả hoàn thành & số lượng thụ hưởng thực tế].`)
      }
    }
  } else {
    sections.push(
      campaignType === "give"
        ? "- Kết quả trao tặng / hỗ trợ: [điền số lượng người thụ hưởng, địa bàn triển khai và thời gian bàn giao]."
        : "- Kết quả hoàn thiện sản phẩm / giao quà: [điền số lượng đã bàn giao và mốc hoàn tất]."
    )
  }
  sections.push("")

  sections.push("## 3. Chứng từ minh bạch & lời cảm ơn")
  sections.push(
    "- Toàn bộ sao kê, hóa đơn và biên bản bàn giao (đã che thông tin cá nhân theo Nghị định 13/2023/NĐ-CP) được lưu công khai trên trang báo cáo chiến dịch."
  )
  sections.push(
    "- Một lần nữa, xin chân thành cảm ơn sự đồng hành của cộng đồng. Mọi thắc mắc xin liên hệ qua kênh chính thức của chiến dịch trên Give."
  )

  return sections.join("\n").slice(0, 6_000)
}

/**
 * Deterministic Vietnamese Closing Impact Report coach fallback used when DOS
 * Claw and Vercel AI Gateway are unconfigured or unavailable.
 * - Pre-redacts PII across summary & highlights before echoing.
 * - Strictly cites ONLY verified `BigInt` figures when `scope === "owner"`,
 *   and NEVER invents VND figures for `content_only` editors.
 */
export function buildDeterministicClosingImpactCoachFallback(
  input: ClosingImpactLocalInput & {
    tone?: ClosingImpactTone
    campaignTitle?: string
    campaignSlug?: string
    origin?: string | null
  },
  localEval?: ClosingImpactLocalResult
): ClosingImpactCoachSuggestions {
  const local = localEval ?? evaluateClosingImpactLocal(input)
  const redacted = redactClosingImpactPii({ summary: input.summary, highlights: input.highlights })
  const tone: ClosingImpactTone = input.tone ?? "grateful"
  const rec =
    input.scope === "owner" && input.ledgerSnapshot ? computeClosingImpactReconciliation(input.ledgerSnapshot) : null

  const tips: string[] = []

  if (local.pii.redactableMatches > 0) {
    tips.push(
      `Phát hiện ${local.pii.redactableMatches} thông tin cá nhân cần che (NĐ 13/2023/NĐ-CP). Hãy dùng nút che tự động cho cả nội dung và chỉ số nổi bật trước khi công bố.`
    )
  }
  if (local.pii.hasOffPlatformSolicitation) {
    tips.push(
      "Gỡ bỏ cụm từ kêu gọi chuyển khoản trực tiếp vào tài khoản cá nhân hoặc ví điện tử ngoài Give để đảm bảo tính minh bạch."
    )
  }
  if (rec?.hasUnexplainedOut) {
    tips.push(
      `Còn ${rec.unexplainedOutCount} khoản chi chưa giải trình (${rec.formatted.unexplainedOut}). Hãy bổ sung chứng từ giải trình để đạt 100% minh bạch.`
    )
  }

  const nonPassChecks = [
    ...local.checks.filter((c) => c.status === "missing" && c.id !== "privacy_decree13_cleanliness"),
    ...local.checks.filter((c) => c.status === "warn" && c.id !== "privacy_decree13_cleanliness"),
  ]
  for (const check of nonPassChecks) {
    if (tips.length >= 5) break
    tips.push(`${check.labelVi}: ${check.detailVi}`.slice(0, 240))
  }

  if (tips.length === 0) {
    tips.push(
      "Rà soát lần cuối ảnh chứng từ đính kèm để chắc chắn đã che kín CCCD, SĐT và số tài khoản cá nhân trước khi công bố."
    )
  }

  const scopeNote =
    input.scope === "content_only"
      ? " (chế độ đồng tổ chức: chỉ rà soát nội dung và bảo mật, không truy cập tổng tiền thu–chi)"
      : ""

  const coachSummaryVi =
    local.tier === "ready"
      ? `Báo cáo tổng kết đạt ${local.score}/100 điểm sẵn sàng (chế độ rà soát quy tắc tự động)${scopeNote}. Nội dung rõ ràng và chưa phát hiện dữ liệu cá nhân cần che.`
      : local.tier === "needs_polish"
        ? `Báo cáo tổng kết đạt ${local.score}/100 điểm sẵn sàng (chế độ rà soát quy tắc tự động)${scopeNote}. Hãy hoàn thiện các gợi ý ưu tiên bên dưới trước khi công bố.`
        : `Báo cáo tổng kết hiện đạt ${local.score}/100 điểm (chế độ rà soát quy tắc tự động)${scopeNote} và còn thiếu một số hạng mục quan trọng. Bạn có thể áp dụng khung mẫu bên dưới.`

  const needsOutline =
    redacted.changed ||
    local.checks.some(
      (c) =>
        (c.id === "narrative_and_gratitude" ||
          c.id === "milestone_execution_proof" ||
          c.id === "financial_reconciliation") &&
        c.status !== "pass"
    )

  const suggestedOutlineVi = needsOutline
    ? buildDeterministicOutline({
        campaignType: input.campaignType,
        scope: input.scope,
        rec,
        redactedSummary: redacted.summary,
        milestones: input.milestones,
        tone,
      })
    : null

  const suggestedHighlights = buildDeterministicSuggestedHighlights(rec, input.milestones, redacted.highlights)

  const shareableThankYouVi = formatShareableThankYouSummary({
    campaignTitle: input.campaignTitle ?? "Chiến dịch trên Give",
    campaignSlug: input.campaignSlug ?? "",
    campaignType: input.campaignType,
    origin: input.origin,
    summary: redacted.summary,
    highlights: redacted.highlights.length > 0 ? redacted.highlights : suggestedHighlights,
    milestones: input.milestones,
    ledgerSnapshot: input.scope === "owner" ? input.ledgerSnapshot : null,
  })

  return {
    provider: "deterministic",
    model: "give-closing-impact-rules-v1",
    coachSummaryVi: coachSummaryVi.slice(0, 600),
    suggestedOutlineVi,
    suggestedHighlights,
    topTipsVi: tips.slice(0, 5),
    shareableThankYouVi,
  }
}
