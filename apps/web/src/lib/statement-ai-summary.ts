import { z } from "zod"

import type { PublicCampaign } from "@/lib/campaigns"
import { formatVnd, progressPercent } from "@/lib/format"
import { remainingAmount, type MoneyTotals } from "@/lib/statement"
import type { DisbursementBreakdown } from "@/lib/statement-breakdown"
import { maskStatementDescription } from "@/lib/statement-checker/privacy-masker"
import type { BalanceStatus, StatementCheckResult } from "@/lib/statement-checker/types"

/**
 * Maximum request body size accepted by `POST /api/statement-checker/ai-summary`.
 * Aggregate metrics or a campaign slug fit well inside 4 KB; anything larger is rejected.
 */
export const STATEMENT_AI_SUMMARY_MAX_BODY_BYTES = 4 * 1024

export const STATEMENT_AI_SUMMARY_SLUG_REGEX = /^[a-z0-9]+(?:-[a-z0-9]+)*$/
export const STATEMENT_AI_SUMMARY_MAX_SAFE_VND = 10_000_000_000_000
export const STATEMENT_AI_SUMMARY_MAX_SAFE_COUNT = 1_000_000

/**
 * Explicit denylist of row-level / PII / file-level keys that MUST NEVER be accepted
 * or forwarded by the statement summary pipeline.
 */
export const STATEMENT_AI_SUMMARY_FORBIDDEN_PII_KEYS = [
  "rows",
  "transactions",
  "items",
  "entries",
  "grid",
  "rawGrid",
  "previewRows",
  "description",
  "descriptions",
  "rawDescription",
  "maskedDescription",
  "memo",
  "narrative",
  "counterparty",
  "counterpartyName",
  "counterpartyAccount",
  "accountNumber",
  "bankAccount",
  "donorName",
  "supporterName",
  "fullName",
  "phone",
  "phoneNumber",
  "email",
  "cccd",
  "nationalId",
  "fileName",
  "filename",
  "fileBytes",
  "pdfBytes",
  "csvText",
] as const

const FORBIDDEN_KEY_SET = new Set<string>(STATEMENT_AI_SUMMARY_FORBIDDEN_PII_KEYS.map((key) => key.toLowerCase()))

/**
 * Recursively checks whether an unknown payload contains any forbidden PII/row-level key.
 */
export function findForbiddenStatementSummaryKey(value: unknown, depth = 0): string | null {
  if (depth > 5 || !value || typeof value !== "object") {
    return null
  }
  if (Array.isArray(value)) {
    for (const item of value) {
      const found = findForbiddenStatementSummaryKey(item, depth + 1)
      if (found) return found
    }
    return null
  }
  for (const [key, nested] of Object.entries(value as Record<string, unknown>)) {
    if (FORBIDDEN_KEY_SET.has(key.toLowerCase())) {
      return key
    }
    const found = findForbiddenStatementSummaryKey(nested, depth + 1)
    if (found) return found
  }
  return null
}

/**
 * Strips control characters and XML/HTML angle brackets, masks any accidental
 * phone/CCCD/account/email patterns via `maskStatementDescription`, collapses
 * whitespace, and caps length so labels are 100% PII-free and prompt-injection-safe.
 */
export function sanitizeStatementSummaryLabel(raw: string, maxLength = 80, fallback = "Không rõ"): string {
  const withoutControls = raw
    .replace(/[\u0000-\u001F\u007F]/g, " ")
    .replace(/[<>`]/g, " ")
    .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, "[email]")
    .trim()
  const { masked } = maskStatementDescription(withoutControls)
  const normalized = masked.replace(/\s+/g, " ").trim()
  const clipped = normalized.slice(0, maxLength).trim()
  return clipped.length > 0 ? clipped : fallback
}

export const StatementBalanceStatusSchema = z.enum([
  "continuous",
  "discrepancy",
  "no_balance_column",
  "insufficient_rows",
])

/**
 * Browser request payload for `mode: "public_campaign"`.
 * Callers only send `{ mode: "public_campaign", slug }`; the API route queries
 * `getCampaignBySlug`, `getMoneyTotals`, and `fetchStatementBreakdown` on the server
 * so campaign figures can never be spoofed.
 */
export const PublicCampaignAiSummaryRequestSchema = z
  .object({
    mode: z.literal("public_campaign"),
    slug: z
      .string()
      .trim()
      .min(1, "Slug chiến dịch không được để trống.")
      .max(80, "Slug chiến dịch tối đa 80 ký tự.")
      .regex(STATEMENT_AI_SUMMARY_SLUG_REGEX, "Slug chiến dịch không hợp lệ."),
  })
  .strict()

export type PublicCampaignAiSummaryRequest = z.infer<typeof PublicCampaignAiSummaryRequestSchema>

/**
 * Zero-PII aggregate input for `mode: "local_checker"` (from `/kiem-tra-sao-ke`).
 * Strictly accepts aggregate numeric counts, VND sums, and balance status — zero rows,
 * zero descriptions, zero donor names, zero account numbers, and zero filenames.
 */
export const LocalCheckerAiSummaryInputSchema = z
  .object({
    mode: z.literal("local_checker"),
    bankName: z.string().trim().min(1).max(80),
    totalRows: z.number().int().min(0).max(STATEMENT_AI_SUMMARY_MAX_SAFE_COUNT),
    totalInboundVnd: z.number().int().min(0).max(STATEMENT_AI_SUMMARY_MAX_SAFE_VND),
    matchedGvCount: z.number().int().min(0).max(STATEMENT_AI_SUMMARY_MAX_SAFE_COUNT),
    matchedGvVnd: z.number().int().min(0).max(STATEMENT_AI_SUMMARY_MAX_SAFE_VND),
    unmatchedInboundCount: z.number().int().min(0).max(STATEMENT_AI_SUMMARY_MAX_SAFE_COUNT),
    unmatchedInboundVnd: z.number().int().min(0).max(STATEMENT_AI_SUMMARY_MAX_SAFE_VND),
    outboundCount: z.number().int().min(0).max(STATEMENT_AI_SUMMARY_MAX_SAFE_COUNT),
    totalOutboundVnd: z.number().int().min(0).max(STATEMENT_AI_SUMMARY_MAX_SAFE_VND),
    balanceStatus: StatementBalanceStatusSchema,
    discrepancyCount: z.number().int().min(0).max(STATEMENT_AI_SUMMARY_MAX_SAFE_COUNT),
    piiRedactedItemsCount: z.number().int().min(0).max(STATEMENT_AI_SUMMARY_MAX_SAFE_COUNT),
    piiRedactedRowsCount: z.number().int().min(0).max(STATEMENT_AI_SUMMARY_MAX_SAFE_COUNT),
  })
  .strict()

export type LocalCheckerAiSummaryInput = z.infer<typeof LocalCheckerAiSummaryInputSchema>

/**
 * API route request union (`POST /api/statement-checker/ai-summary`).
 */
export const StatementAiSummaryApiRequestSchema = z.discriminatedUnion("mode", [
  PublicCampaignAiSummaryRequestSchema,
  LocalCheckerAiSummaryInputSchema,
])

export type StatementAiSummaryApiRequest = z.infer<typeof StatementAiSummaryApiRequestSchema>

export const PublicCampaignBreakdownCategorySchema = z
  .object({
    label: z.string().trim().min(1).max(80),
    amountVnd: z.number().int().min(0).max(STATEMENT_AI_SUMMARY_MAX_SAFE_VND),
    transactionCount: z.number().int().min(0).max(STATEMENT_AI_SUMMARY_MAX_SAFE_COUNT),
    sharePercent: z.number().int().min(0).max(100),
  })
  .strict()

export const PublicCampaignBreakdownMilestoneSchema = z
  .object({
    title: z.string().trim().min(1).max(120),
    targetAmountVnd: z.number().int().min(0).max(STATEMENT_AI_SUMMARY_MAX_SAFE_VND),
    amountVnd: z.number().int().min(0).max(STATEMENT_AI_SUMMARY_MAX_SAFE_VND),
    transactionCount: z.number().int().min(0).max(STATEMENT_AI_SUMMARY_MAX_SAFE_COUNT),
    sharePercent: z.number().int().min(0).max(100),
    targetPercent: z.number().int().min(0).max(10_000).nullable(),
  })
  .strict()

export const PublicCampaignBreakdownSummarySchema = z
  .object({
    totalDisbursedVnd: z.number().int().min(0).max(STATEMENT_AI_SUMMARY_MAX_SAFE_VND),
    explainedVnd: z.number().int().min(0).max(STATEMENT_AI_SUMMARY_MAX_SAFE_VND),
    unexplainedVnd: z.number().int().min(0).max(STATEMENT_AI_SUMMARY_MAX_SAFE_VND),
    unexplainedCount: z.number().int().min(0).max(STATEMENT_AI_SUMMARY_MAX_SAFE_COUNT),
    returnedBankFeeVnd: z.number().int().min(0).max(STATEMENT_AI_SUMMARY_MAX_SAFE_VND),
    totalTransactionCount: z.number().int().min(0).max(STATEMENT_AI_SUMMARY_MAX_SAFE_COUNT),
    categories: z.array(PublicCampaignBreakdownCategorySchema).max(10),
    milestones: z.array(PublicCampaignBreakdownMilestoneSchema).max(20),
    unassignedMilestoneVnd: z.number().int().min(0).max(STATEMENT_AI_SUMMARY_MAX_SAFE_VND),
    unassignedMilestoneCount: z.number().int().min(0).max(STATEMENT_AI_SUMMARY_MAX_SAFE_COUNT),
    isTruncated: z.boolean(),
  })
  .strict()

/**
 * Full server-side aggregate input for `mode: "public_campaign"`.
 */
export const PublicCampaignAiSummaryInputSchema = z
  .object({
    mode: z.literal("public_campaign"),
    slug: z.string().trim().min(1).max(80).regex(STATEMENT_AI_SUMMARY_SLUG_REGEX),
    campaignTitle: z.string().trim().min(1).max(140),
    campaignType: z.enum(["give", "back"]),
    goalAmountVnd: z.number().int().min(0).max(STATEMENT_AI_SUMMARY_MAX_SAFE_VND),
    paidAmountVnd: z.number().int().min(0).max(STATEMENT_AI_SUMMARY_MAX_SAFE_VND),
    pledgedAmountVnd: z.number().int().min(0).max(STATEMENT_AI_SUMMARY_MAX_SAFE_VND),
    disbursedAmountVnd: z.number().int().min(0).max(STATEMENT_AI_SUMMARY_MAX_SAFE_VND),
    refundedAmountVnd: z.number().int().min(0).max(STATEMENT_AI_SUMMARY_MAX_SAFE_VND),
    remainingAmountVnd: z.number().int().min(-STATEMENT_AI_SUMMARY_MAX_SAFE_VND).max(STATEMENT_AI_SUMMARY_MAX_SAFE_VND),
    unexplainedOutAmountVnd: z.number().int().min(0).max(STATEMENT_AI_SUMMARY_MAX_SAFE_VND),
    unexplainedOutCount: z.number().int().min(0).max(STATEMENT_AI_SUMMARY_MAX_SAFE_COUNT),
    supportersCount: z.number().int().min(0).max(STATEMENT_AI_SUMMARY_MAX_SAFE_COUNT),
    otherInAmountVnd: z.number().int().min(0).max(STATEMENT_AI_SUMMARY_MAX_SAFE_VND),
    ownTransferAmountVnd: z.number().int().min(0).max(STATEMENT_AI_SUMMARY_MAX_SAFE_VND),
    breakdown: PublicCampaignBreakdownSummarySchema.nullable(),
  })
  .strict()

export type PublicCampaignAiSummaryInput = z.infer<typeof PublicCampaignAiSummaryInputSchema>

export const StatementAiSummaryInputSchema = z.discriminatedUnion("mode", [
  PublicCampaignAiSummaryInputSchema,
  LocalCheckerAiSummaryInputSchema,
])

export type StatementAiSummaryInput = z.infer<typeof StatementAiSummaryInputSchema>

export const StatementAiSummaryModelOutputSchema = z
  .object({
    headlineVi: z.string().trim().min(10).max(260),
    inflowOutflowDigestVi: z.string().trim().min(15).max(520),
    transparencyHighlightsVi: z.array(z.string().trim().min(5).max(280)).min(1).max(5),
    watchoutsVi: z.array(z.string().trim().min(5).max(280)).max(4),
    decree93NoteVi: z.string().trim().min(10).max(340),
    shareableSummaryVi: z.string().trim().min(15).max(520),
  })
  .strict()

export type StatementAiSummaryModelOutput = z.infer<typeof StatementAiSummaryModelOutputSchema>

export const StatementAiSummaryOutputSchema = StatementAiSummaryModelOutputSchema.extend({
  provider: z.enum(["dosclaw", "deterministic"]),
}).strict()

export type StatementAiSummaryOutput = z.infer<typeof StatementAiSummaryOutputSchema>

function clampNonNegativeInt(value: number, max: number): number {
  if (!Number.isFinite(value)) return 0
  return Math.max(0, Math.min(max, Math.round(value)))
}

function clampSignedInt(value: number, maxAbs: number): number {
  if (!Number.isFinite(value)) return 0
  return Math.max(-maxAbs, Math.min(maxAbs, Math.round(value)))
}

/**
 * Extracts strictly zero-PII aggregate metrics from a local `StatementCheckResult`
 * on `/kiem-tra-sao-ke`. Never reads transaction rows, descriptions, reference codes, or filenames.
 */
export function buildLocalCheckerAiSummaryInput(
  result: Pick<StatementCheckResult, "layout" | "summary">
): LocalCheckerAiSummaryInput {
  const s = result.summary
  const rawDiscrepancyCount = Array.isArray(s.balanceDiscrepancies) ? s.balanceDiscrepancies.length : 0
  return {
    mode: "local_checker",
    bankName:
      result.layout.bankId === "generic"
        ? "Chưa xác định ngân hàng"
        : sanitizeStatementSummaryLabel(result.layout.bankName, 60, "Chưa xác định ngân hàng"),
    totalRows: clampNonNegativeInt(s.totalRows, STATEMENT_AI_SUMMARY_MAX_SAFE_COUNT),
    totalInboundVnd: clampNonNegativeInt(s.totalInboundVnd, STATEMENT_AI_SUMMARY_MAX_SAFE_VND),
    matchedGvCount: clampNonNegativeInt(s.matchedGvCount, STATEMENT_AI_SUMMARY_MAX_SAFE_COUNT),
    matchedGvVnd: clampNonNegativeInt(s.matchedGvVnd, STATEMENT_AI_SUMMARY_MAX_SAFE_VND),
    unmatchedInboundCount: clampNonNegativeInt(s.unmatchedInboundCount, STATEMENT_AI_SUMMARY_MAX_SAFE_COUNT),
    unmatchedInboundVnd: clampNonNegativeInt(s.unmatchedInboundVnd, STATEMENT_AI_SUMMARY_MAX_SAFE_VND),
    outboundCount: clampNonNegativeInt(s.outboundCount, STATEMENT_AI_SUMMARY_MAX_SAFE_COUNT),
    totalOutboundVnd: clampNonNegativeInt(s.totalOutboundVnd, STATEMENT_AI_SUMMARY_MAX_SAFE_VND),
    balanceStatus: s.balanceStatus,
    discrepancyCount: clampNonNegativeInt(rawDiscrepancyCount, STATEMENT_AI_SUMMARY_MAX_SAFE_COUNT),
    piiRedactedItemsCount: clampNonNegativeInt(s.piiRedactedItemsCount, STATEMENT_AI_SUMMARY_MAX_SAFE_COUNT),
    piiRedactedRowsCount: clampNonNegativeInt(s.piiRedactedRowsCount, STATEMENT_AI_SUMMARY_MAX_SAFE_COUNT),
  }
}

export interface PublicCampaignAiSummaryBuildParams {
  campaign: Pick<PublicCampaign, "slug" | "title" | "type" | "goal_amount">
  totals: MoneyTotals
  breakdown: DisbursementBreakdown | null
}

function sanitizeBreakdownSummary(b: DisbursementBreakdown) {
  return {
    totalDisbursedVnd: clampNonNegativeInt(b.totalDisbursedVnd, STATEMENT_AI_SUMMARY_MAX_SAFE_VND),
    explainedVnd: clampNonNegativeInt(b.explainedVnd, STATEMENT_AI_SUMMARY_MAX_SAFE_VND),
    unexplainedVnd: clampNonNegativeInt(b.unexplainedVnd, STATEMENT_AI_SUMMARY_MAX_SAFE_VND),
    unexplainedCount: clampNonNegativeInt(b.unexplainedCount, STATEMENT_AI_SUMMARY_MAX_SAFE_COUNT),
    returnedBankFeeVnd: clampNonNegativeInt(b.returnedBankFeeVnd, STATEMENT_AI_SUMMARY_MAX_SAFE_VND),
    totalTransactionCount: clampNonNegativeInt(b.totalTransactionCount, STATEMENT_AI_SUMMARY_MAX_SAFE_COUNT),
    categories: b.categories
      .filter((item) => item.amountVnd > 0)
      .slice(0, 10)
      .map((item) => ({
        label: sanitizeStatementSummaryLabel(item.label, 60, "Hạng mục giải ngân"),
        amountVnd: clampNonNegativeInt(item.amountVnd, STATEMENT_AI_SUMMARY_MAX_SAFE_VND),
        transactionCount: clampNonNegativeInt(item.transactionCount, STATEMENT_AI_SUMMARY_MAX_SAFE_COUNT),
        sharePercent: clampNonNegativeInt(item.sharePercent, 100),
      })),
    milestones: b.milestones.slice(0, 20).map((ms) => ({
      title: sanitizeStatementSummaryLabel(ms.title, 100, "Cột mốc giải ngân"),
      targetAmountVnd: clampNonNegativeInt(ms.targetAmountVnd, STATEMENT_AI_SUMMARY_MAX_SAFE_VND),
      amountVnd: clampNonNegativeInt(ms.amountVnd, STATEMENT_AI_SUMMARY_MAX_SAFE_VND),
      transactionCount: clampNonNegativeInt(ms.transactionCount, STATEMENT_AI_SUMMARY_MAX_SAFE_COUNT),
      sharePercent: clampNonNegativeInt(ms.sharePercent, 100),
      targetPercent: ms.targetPercent === null ? null : clampNonNegativeInt(ms.targetPercent, 10_000),
    })),
    unassignedMilestoneVnd: clampNonNegativeInt(b.unassignedMilestoneVnd, STATEMENT_AI_SUMMARY_MAX_SAFE_VND),
    unassignedMilestoneCount: clampNonNegativeInt(b.unassignedMilestoneCount, STATEMENT_AI_SUMMARY_MAX_SAFE_COUNT),
    isTruncated: Boolean(b.isTruncated),
  }
}

/**
 * Builds a sanitized zero-PII `PublicCampaignAiSummaryInput` from server-fetched
 * `PublicCampaign`, `MoneyTotals`, and `DisbursementBreakdown | null`.
 */
export function buildPublicCampaignAiSummaryInput(
  params: PublicCampaignAiSummaryBuildParams
): PublicCampaignAiSummaryInput {
  const { campaign, totals, breakdown } = params
  const sanitizedBreakdown = breakdown ? sanitizeBreakdownSummary(breakdown) : null
  const remainingVnd = remainingAmount(totals)
  const isBack = campaign.type === "back"
  const rawSupportersCount = isBack ? totals.backers_count : totals.supporters_count

  return {
    mode: "public_campaign",
    slug: campaign.slug.trim().toLowerCase(),
    campaignTitle: sanitizeStatementSummaryLabel(campaign.title, 120, "Chiến dịch"),
    campaignType: isBack ? "back" : "give",
    goalAmountVnd: clampNonNegativeInt(campaign.goal_amount, STATEMENT_AI_SUMMARY_MAX_SAFE_VND),
    paidAmountVnd: clampNonNegativeInt(totals.paid_amount, STATEMENT_AI_SUMMARY_MAX_SAFE_VND),
    pledgedAmountVnd: clampNonNegativeInt(totals.pledged_amount, STATEMENT_AI_SUMMARY_MAX_SAFE_VND),
    disbursedAmountVnd: clampNonNegativeInt(totals.disbursed_amount, STATEMENT_AI_SUMMARY_MAX_SAFE_VND),
    refundedAmountVnd: clampNonNegativeInt(totals.refunded_amount, STATEMENT_AI_SUMMARY_MAX_SAFE_VND),
    remainingAmountVnd: clampSignedInt(remainingVnd, STATEMENT_AI_SUMMARY_MAX_SAFE_VND),
    unexplainedOutAmountVnd: clampNonNegativeInt(totals.unexplained_out_amount, STATEMENT_AI_SUMMARY_MAX_SAFE_VND),
    unexplainedOutCount: clampNonNegativeInt(totals.unexplained_out_count, STATEMENT_AI_SUMMARY_MAX_SAFE_COUNT),
    supportersCount: clampNonNegativeInt(rawSupportersCount, STATEMENT_AI_SUMMARY_MAX_SAFE_COUNT),
    otherInAmountVnd: clampNonNegativeInt(totals.other_in_amount, STATEMENT_AI_SUMMARY_MAX_SAFE_VND),
    ownTransferAmountVnd: clampNonNegativeInt(totals.own_transfer_amount, STATEMENT_AI_SUMMARY_MAX_SAFE_VND),
    breakdown: sanitizedBreakdown,
  }
}

/**
 * Validates and sanitizes a `StatementAiSummaryInput` so every label is scrubbed of
 * potential PII or control/injection characters before formatting or calling DOS Claw.
 */
export function sanitizeStatementAiSummaryInput(input: StatementAiSummaryInput): StatementAiSummaryInput {
  const parsed = StatementAiSummaryInputSchema.parse(input)
  if (parsed.mode === "local_checker") {
    return {
      ...parsed,
      bankName: sanitizeStatementSummaryLabel(parsed.bankName, 60, "Ngân hàng"),
    }
  }
  if (!parsed.breakdown) {
    return {
      ...parsed,
      campaignTitle: sanitizeStatementSummaryLabel(parsed.campaignTitle, 120, "Chiến dịch"),
      breakdown: null,
    }
  }

  return {
    ...parsed,
    campaignTitle: sanitizeStatementSummaryLabel(parsed.campaignTitle, 120, "Chiến dịch"),
    breakdown: {
      ...parsed.breakdown,
      categories: parsed.breakdown.categories.map((cat) => ({
        ...cat,
        label: sanitizeStatementSummaryLabel(cat.label, 60, "Hạng mục giải ngân"),
      })),
      milestones: parsed.breakdown.milestones.map((ms) => ({
        ...ms,
        title: sanitizeStatementSummaryLabel(ms.title, 100, "Cột mốc giải ngân"),
      })),
    },
  }
}

function formatBalanceStatusLabelVi(status: BalanceStatus, discrepancyCount: number): string {
  switch (status) {
    case "continuous":
      return "Khớp số dư liên tục 100%"
    case "discrepancy":
      return `Phát hiện ${discrepancyCount.toLocaleString("vi-VN")} dòng lệch số dư lũy kế`
    case "no_balance_column":
      return "Tệp không có cột số dư sau giao dịch"
    case "insufficient_rows":
      return "Chưa đủ dòng có số dư để kiểm tra tính liên tục"
  }
}

function buildPublicCampaignDeterministicSummary(input: PublicCampaignAiSummaryInput): StatementAiSummaryOutput {
  const paidVnd = formatVnd(input.paidAmountVnd)
  const goalVnd = formatVnd(input.goalAmountVnd)
  const giveRaisedVnd = Math.max(0, input.paidAmountVnd - input.otherInAmountVnd)
  const raisedForGoalVnd = input.campaignType === "back" ? input.pledgedAmountVnd : giveRaisedVnd
  const goalPercent = input.goalAmountVnd > 0 ? progressPercent(raisedForGoalVnd, input.goalAmountVnd) : null
  const disbursedVnd = formatVnd(input.disbursedAmountVnd)
  const remainingVnd = formatVnd(input.remainingAmountVnd)
  const supportersFormatted = input.supportersCount.toLocaleString("vi-VN")

  // Authoritative campaign-wide spending figures always come from MoneyTotals (never truncated breakdown)
  const totalDisbursedNum = input.disbursedAmountVnd
  const unexplainedVnd = input.unexplainedOutAmountVnd
  const unexplainedCount = input.unexplainedOutCount
  const explainedNum = Math.max(0, input.disbursedAmountVnd - input.unexplainedOutAmountVnd)

  let explainedPercent = 100
  if (totalDisbursedNum > 0 && unexplainedVnd > 0) {
    explainedPercent = Math.min(99, Math.round((explainedNum / totalDisbursedNum) * 100))
  }

  let headlineVi: string
  if (unexplainedVnd > 0) {
    headlineVi = `Chiến dịch "${input.campaignTitle}" đã tiếp nhận ${paidVnd}, giải ngân ${disbursedVnd} và có ${unexplainedCount.toLocaleString("vi-VN")} giao dịch chi (${formatVnd(unexplainedVnd)}) đang chờ bổ sung chứng từ.`
  } else if (totalDisbursedNum > 0) {
    headlineVi = `Chiến dịch "${input.campaignTitle}" đã tiếp nhận ${paidVnd}, giải ngân ${disbursedVnd} (100% có chứng từ đối soát) và còn dư tại tài khoản ${remainingVnd}.`
  } else {
    headlineVi = `Chiến dịch "${input.campaignTitle}" đã tiếp nhận ${paidVnd} từ ${supportersFormatted} người ủng hộ, chưa phát sinh giao dịch giải ngân và số dư hiện tại là ${remainingVnd}.`
  }

  const goalSuffix = goalPercent !== null ? ` (${goalPercent}% mục tiêu ${goalVnd})` : ""
  const refundSuffix = input.refundedAmountVnd > 0 ? ` · Hoàn trả: ${formatVnd(input.refundedAmountVnd)}` : ""
  const inflowOutflowDigestVi = `Tổng thu đã thanh toán: ${paidVnd}${goalSuffix} từ ${supportersFormatted} người ủng hộ. Tổng chi giải ngân: ${disbursedVnd}${refundSuffix}. Số dư còn lại tại tài khoản chuyên biệt: ${remainingVnd}.`

  const pledgedVnd = formatVnd(input.pledgedAmountVnd)
  const pledgedSuffix = input.pledgedAmountVnd > 0 ? ` (còn ${pledgedVnd} cam kết chờ chuyển khoản)` : ""
  const transparencyHighlightsVi: string[] = [
    `Tiếp nhận ${paidVnd} từ ${supportersFormatted} người ủng hộ${pledgedSuffix}.`,
  ]

  if (totalDisbursedNum > 0) {
    const rawTxCount = input.breakdown?.totalTransactionCount ?? 0
    const txCount = input.breakdown?.isTruncated ? 0 : rawTxCount
    const txCountText = txCount > 0 ? ` qua ${txCount.toLocaleString("vi-VN")} giao dịch chi` : ""
    transparencyHighlightsVi.push(
      `Đã giải trình chứng từ ${formatVnd(explainedNum)} / ${formatVnd(totalDisbursedNum)} (${explainedPercent}% tổng tiền ra)${txCountText}.`
    )
  } else {
    transparencyHighlightsVi.push(
      "Chưa phát sinh khoản chi giải ngân nào khỏi tài khoản chuyên biệt; 100% nguồn thu đang được bảo toàn."
    )
  }

  if (input.breakdown && input.breakdown.categories.length > 0) {
    const topCategories = input.breakdown.categories
      .slice(0, 3)
      .map((cat) => `${cat.label} ${formatVnd(cat.amountVnd)} (${cat.sharePercent}%)`)
      .join(", ")
    transparencyHighlightsVi.push(`Hạng mục chi chính: ${topCategories}.`)
  }

  const activeMilestones = input.breakdown?.milestones.filter((ms) => ms.amountVnd > 0) ?? []
  if (activeMilestones.length > 0) {
    const milestoneSummary = activeMilestones
      .slice(0, 2)
      .map((ms) => {
        const pctSuffix = ms.targetPercent !== null ? ` · đạt ${ms.targetPercent}% dự toán` : ""
        return `${ms.title} (${formatVnd(ms.amountVnd)}${pctSuffix})`
      })
      .join("; ")
    transparencyHighlightsVi.push(`Tiến độ giải ngân theo cột mốc: ${milestoneSummary}.`)
  }

  const feeVnd = input.breakdown?.returnedBankFeeVnd ?? 0
  const feeBonus = feeVnd > 0 ? ` (đã cộng ${formatVnd(feeVnd)} hoàn phí ngân hàng)` : ""
  transparencyHighlightsVi.push(`Số dư khả dụng trên tài khoản chuyên biệt: ${remainingVnd}${feeBonus}.`)

  const watchoutsVi: string[] = []
  if (unexplainedVnd > 0) {
    watchoutsVi.push(
      `Còn ${unexplainedCount.toLocaleString("vi-VN")} khoản tiền ra (${formatVnd(unexplainedVnd)}) chưa gắn yêu cầu giải ngân được duyệt hoặc đang chờ chứng từ.`
    )
  }
  if (input.breakdown?.isTruncated) {
    watchoutsVi.push(
      "Phân bổ danh mục và cột mốc chỉ tổng hợp từ 5.000 khoản tiền ra gần nhất; các con số tổng thu, tổng chi và số dư vẫn tính trên toàn bộ sao kê chiến dịch."
    )
  }
  if (input.otherInAmountVnd > 0) {
    watchoutsVi.push(
      `Trong tổng đã nhận có ${formatVnd(input.otherInAmountVnd)} được xác nhận không phải tiền ủng hộ (người tổ chức nạp thêm, ngân hàng hoàn phí/điều chỉnh hoặc trả lãi).`
    )
  }
  if (input.ownTransferAmountVnd > 0) {
    watchoutsVi.push(
      `Không tính ${formatVnd(input.ownTransferAmountVnd)} chuyển từ tài khoản cũ sang tài khoản mới của chiến dịch sau khi đổi tài khoản (không cộng vào tổng đã nhận hay tổng đã chi).`
    )
  }
  if (
    input.breakdown &&
    input.breakdown.unassignedMilestoneCount > 0 &&
    input.breakdown.unassignedMilestoneVnd > 0 &&
    watchoutsVi.length < 4
  ) {
    watchoutsVi.push(
      `Có ${input.breakdown.unassignedMilestoneCount.toLocaleString("vi-VN")} khoản giải ngân (${formatVnd(input.breakdown.unassignedMilestoneVnd)}) chưa gắn vào cột mốc cụ thể.`
    )
  }

  const decree93NoteVi =
    "Sao kê tuân thủ nguyên tắc tài khoản từ thiện riêng biệt theo Nghị định 93/2021/NĐ-CP và ẩn danh thông tin cá nhân người ủng hộ theo Nghị định 13/2023/NĐ-CP. Bản tóm tắt chỉ tổng hợp số liệu VND, không truy cập dữ liệu cá nhân."

  const unexplainedTag = `Chờ giải trình: ${formatVnd(unexplainedVnd)} (${unexplainedCount.toLocaleString("vi-VN")} GD)`
  const statusTag = unexplainedVnd > 0 ? unexplainedTag : "100% khoản chi có đối soát"
  const shareableSummaryVi = `[Give.vn · Tóm tắt sao kê "${input.campaignTitle}"] Thu: ${paidVnd} (${supportersFormatted} người ủng hộ) · Chi giải ngân: ${disbursedVnd} · Số dư còn lại: ${remainingVnd} · ${statusTag}. Xem trực tiếp tại https://give.vn/chien-dich/${input.slug}/sao-ke`

  return {
    headlineVi,
    inflowOutflowDigestVi,
    transparencyHighlightsVi: transparencyHighlightsVi.slice(0, 5),
    watchoutsVi: watchoutsVi.slice(0, 4),
    decree93NoteVi,
    shareableSummaryVi,
    provider: "deterministic",
  }
}

const GENERIC_SUMMARY_BANK_LABEL_RE =
  /^(?:chưa\s+xác\s+định\s+ngân\s+hàng|(?:sao\s+kê\s+)?ngân\s+hàng(?:\s*\(\s*chuẩn\s+chung\s*\))?)$/iu

function buildLocalCheckerDeterministicSummary(input: LocalCheckerAiSummaryInput): StatementAiSummaryOutput {
  const isGenericBank = GENERIC_SUMMARY_BANK_LABEL_RE.test(input.bankName.trim())
  const statementSubject = isGenericBank ? "Sao kê" : `Sao kê ${input.bankName}`
  const bankTxPhrase = isGenericBank ? "dòng giao dịch sao kê" : `dòng giao dịch ngân hàng ${input.bankName}`
  const shareTitle = isGenericBank ? "Tóm tắt kiểm tra sao kê" : `Tóm tắt kiểm tra sao kê ${input.bankName}`
  const totalRowsFormatted = input.totalRows.toLocaleString("vi-VN")
  const totalInboundVnd = formatVnd(input.totalInboundVnd)
  const matchedGvVnd = formatVnd(input.matchedGvVnd)
  const unmatchedInboundVnd = formatVnd(input.unmatchedInboundVnd)
  const totalOutboundVnd = formatVnd(input.totalOutboundVnd)
  const totalInboundCount = input.matchedGvCount + input.unmatchedInboundCount
  const matchedRatio = input.totalInboundVnd > 0 ? input.matchedGvVnd / input.totalInboundVnd : 0
  const matchedRatePercent = Math.round(matchedRatio * 100)
  const balanceLabel = formatBalanceStatusLabelVi(input.balanceStatus, input.discrepancyCount)

  let headlineVi: string
  if (input.balanceStatus === "discrepancy") {
    headlineVi = `${statementSubject} (${totalRowsFormatted} giao dịch) ghi nhận tổng thu ${totalInboundVnd}, tổng chi ${totalOutboundVnd}, phát hiện ${input.discrepancyCount.toLocaleString("vi-VN")} điểm lệch số dư lũy kế cần kiểm tra.`
  } else if (input.balanceStatus === "continuous") {
    headlineVi = `${statementSubject} (${totalRowsFormatted} giao dịch) ghi nhận tổng thu ${totalInboundVnd} (${input.matchedGvCount.toLocaleString("vi-VN")} GD khớp mã GV), tổng chi ${totalOutboundVnd} và khớp số dư liên tục 100%.`
  } else {
    headlineVi = `${statementSubject} (${totalRowsFormatted} giao dịch) ghi nhận tổng thu ${totalInboundVnd} (${input.matchedGvCount.toLocaleString("vi-VN")} GD khớp mã GV) và tổng chi ${totalOutboundVnd}.`
  }

  const inflowOutflowDigestVi = `Tổng tiền vào (Ghi có): ${totalInboundVnd} qua ${totalInboundCount.toLocaleString("vi-VN")} giao dịch (khớp mã GV: ${matchedGvVnd} · chưa có mã GV: ${unmatchedInboundVnd}). Tổng tiền ra (Ghi nợ): ${totalOutboundVnd} qua ${input.outboundCount.toLocaleString("vi-VN")} giao dịch. Trạng thái số dư: ${balanceLabel}.`

  const matchedPctSuffix = input.totalInboundVnd > 0 ? ` (${matchedRatePercent}% tổng tiền vào)` : ""
  const transparencyHighlightsVi: string[] = [
    `Đối soát ${totalRowsFormatted} ${bankTxPhrase}: ${totalInboundCount.toLocaleString("vi-VN")} giao dịch tiền vào và ${input.outboundCount.toLocaleString("vi-VN")} giao dịch tiền ra.`,
    `Khớp mã tham chiếu Give (GV): ${input.matchedGvCount.toLocaleString("vi-VN")} giao dịch với tổng số tiền ${matchedGvVnd}${matchedPctSuffix}.`,
  ]

  switch (input.balanceStatus) {
    case "continuous":
      transparencyHighlightsVi.push(
        "Toán học số dư lũy kế khớp liên tục 100% giữa các dòng giao dịch liền kề, không có dấu hiệu cắt ghép hay bỏ sót dòng."
      )
      break
    case "discrepancy":
      transparencyHighlightsVi.push(
        `Kiểm tra số dư lũy kế ghi nhận ${input.discrepancyCount.toLocaleString("vi-VN")} vị trí chênh lệch giữa số dư đầu, phát sinh và số dư cuối.`
      )
      break
    case "no_balance_column":
      transparencyHighlightsVi.push(
        "Bản xuất sao kê hiện tại không kèm cột Số dư sau giao dịch nên chỉ đối soát tổng phát sinh thu/chi."
      )
      break
    case "insufficient_rows":
      transparencyHighlightsVi.push(
        "Số dòng có cột số dư chưa đủ lớn (cần từ 2 dòng trở lên) để đối chiếu tính liên tục lũy kế."
      )
      break
  }

  if (input.piiRedactedItemsCount > 0) {
    transparencyHighlightsVi.push(
      `Đã tự động che ${input.piiRedactedItemsCount.toLocaleString("vi-VN")} thông tin cá nhân (SĐT, CCCD, số tài khoản, email) trên ${input.piiRedactedRowsCount.toLocaleString("vi-VN")} dòng ngay trên trình duyệt.`
    )
  } else {
    transparencyHighlightsVi.push(
      "Không phát hiện SĐT, CCCD, số tài khoản hoặc email lộ trong cột nội dung chuyển khoản."
    )
  }

  const watchoutsVi: string[] = []
  if (input.balanceStatus === "discrepancy") {
    watchoutsVi.push(
      `Có ${input.discrepancyCount.toLocaleString("vi-VN")} dòng lệch số dư lũy kế (Số dư trước + Ghi có − Ghi nợ ≠ Số dư sau). Cần kiểm tra xem tệp có bị lọc dòng, sắp xếp ngược thời gian hoặc cắt trang không.`
    )
  }
  if (input.unmatchedInboundCount > 0) {
    watchoutsVi.push(
      `Có ${input.unmatchedInboundCount.toLocaleString("vi-VN")} giao dịch tiền vào (${unmatchedInboundVnd}) không chứa mã tham chiếu GV chuẩn, cần đối chiếu thủ công với danh sách ủng hộ.`
    )
  }
  if (input.outboundCount > 0) {
    watchoutsVi.push(
      `Có ${input.outboundCount.toLocaleString("vi-VN")} giao dịch rút/chuyển ra (${totalOutboundVnd}) cần đối chiếu với hóa đơn, biên bản bàn giao hoặc yêu cầu giải ngân.`
    )
  }
  if (input.balanceStatus === "no_balance_column") {
    watchoutsVi.push(
      "Nên xuất lại sao kê có đầy đủ cột Số dư (Balance) từ ngân hàng để kiểm chứng tính toàn vẹn chuỗi giao dịch."
    )
  }

  const decree93NoteVi =
    "Đối soát theo tiêu chuẩn minh bạch Nghị định 93/2021/NĐ-CP và bảo vệ dữ liệu cá nhân Nghị định 13/2023/NĐ-CP: toàn bộ tệp sao kê được đọc cục bộ trên trình duyệt, bản tóm tắt chỉ dùng số liệu tổng hợp (0 byte thông tin cá nhân)."

  const shareableSummaryVi = `[Give.vn · ${shareTitle}] ${totalRowsFormatted} giao dịch · Tổng thu: ${totalInboundVnd} (${input.matchedGvCount.toLocaleString("vi-VN")} GD khớp mã GV: ${matchedGvVnd}; ${input.unmatchedInboundCount.toLocaleString("vi-VN")} GD chưa mã: ${unmatchedInboundVnd}) · Tổng chi: ${totalOutboundVnd} (${input.outboundCount.toLocaleString("vi-VN")} GD) · Số dư: ${balanceLabel}. Kiểm tra tại https://give.vn/kiem-tra-sao-ke`

  return {
    headlineVi,
    inflowOutflowDigestVi,
    transparencyHighlightsVi: transparencyHighlightsVi.slice(0, 5),
    watchoutsVi: watchoutsVi.slice(0, 4),
    decree93NoteVi,
    shareableSummaryVi,
    provider: "deterministic",
  }
}

/**
 * $0 deterministic Vietnamese statement summary builder.
 * Always succeeds synchronously with exact VND arithmetic and Decree 93/13 transparency notes.
 */
export function buildDeterministicStatementAiSummary(input: StatementAiSummaryInput): StatementAiSummaryOutput {
  const sanitized = sanitizeStatementAiSummaryInput(input)
  if (sanitized.mode === "public_campaign") {
    return buildPublicCampaignDeterministicSummary(sanitized)
  }
  return buildLocalCheckerDeterministicSummary(sanitized)
}
