import { TYPE_LABELS, type CampaignType } from "./campaigns"
import {
  ANONYMOUS_RECEIPT_DONOR_LABEL,
  buildPublicStatementVerificationLink,
  NON_PUBLIC_STATEMENT_NOTE,
  NON_TAX_INVOICE_DISCLAIMER,
  VERIFIED_RECEIPT_FOOTER,
  VERIFIED_RECEIPT_STATUS_LABEL,
  VERIFIED_RECEIPT_TITLE,
  type PublicStatementVerificationLink,
} from "./donation-receipt"
import { formatDateTime, formatVnd } from "./format"
import { deliveryMonth } from "./pledges"

/**
 * Pure, client-safe view-model and eligibility builder for printable verified
 * backer pledge reconciliation receipts on `/quan-ly/ung-ho/[code]` (DOS/Give#406).
 *
 * Security, Privacy & Money Invariants:
 * - Strictly unlocks ONLY when `status === "paid"` AND `receivedAmount` is a
 *   positive whole-VND safe integer (`> 0`). Never unlocks for `pledged`,
 *   `payment_due`, `partially_paid`, `refund_due`, `refunded`, `lapsed`, or
 *   `cancelled`, nor when a newer balance snapshot reports a non-paid status.
 * - Discloses pledged amount, verified received amount, refunded / refund-owed
 *   amounts, and net contribution honestly whenever overpayment or refund
 *   adjustments exist (never misstates net contribution or subtracts across
 *   mismatched balance snapshots).
 * - NEVER accepts or renders `shipping_address` (recipient/phone/street),
 *   raw bank account numbers, raw bank transfer memos/narratives, backer
 *   messages, fulfillment notes, or survey answers.
 * - Fails closed on `isAnonymous`: unless `isAnonymous === false` explicitly,
 *   renders `"Ẩn danh"`.
 * - Public statement verification links and public organizer metadata are
 *   emitted ONLY for public campaigns (`isPublicStatus` + `SLUG_PATTERN`).
 */

export const VERIFIED_PLEDGE_RECEIPT_SUBTITLE = "Xác nhận khoản thanh toán cam kết đã đối soát trên Give"
export const NO_REWARD_RECEIPT_LABEL = "Ủng hộ không nhận quà"
export const DEFAULT_REWARD_RECEIPT_LABEL = "Phần quà của dự án"
export const OVERPAYMENT_BALANCE_UNAVAILABLE_NOTE =
  "Khoản chuyển vượt số tiền cam kết; thông tin hoàn phần thừa hiện chưa tải được. Hãy tải lại trang hoặc đối chiếu trên sao kê công khai."

export {
  ANONYMOUS_RECEIPT_DONOR_LABEL,
  NON_PUBLIC_STATEMENT_NOTE,
  NON_TAX_INVOICE_DISCLAIMER,
  VERIFIED_RECEIPT_FOOTER,
  VERIFIED_RECEIPT_STATUS_LABEL,
  VERIFIED_RECEIPT_TITLE,
}

export interface PledgeReceiptEligibilityInput {
  status: string
  receivedAmount: number | string | null | undefined
}

export interface PledgeReceiptCampaign {
  title: string
  slug: string
  status: string
  type: CampaignType
}

export interface PledgeReceiptOrganizer {
  displayName: string
  verified?: boolean
}

export interface PledgeReceiptBalance {
  /** Optional status from `give.pledge_balances` to detect status drift between queries. */
  status?: string | null
  /** Optional received_amount from `give.pledge_balances` to detect snapshot drift between queries. */
  receivedAmount?: number | string | null
  refundedAmount?: number | string | null
  refundOwedAmount?: number | string | null
}

export interface PledgeReceiptInput {
  status: string
  intendedAmount: number | string | null | undefined
  receivedAmount: number | string | null | undefined
  referenceCode: string
  createdAt: string
  /** ISO timestamp when the receipt was rendered (displayed in Asia/Ho_Chi_Minh). */
  issuedAt?: string | null
  /** Ignored unless `isAnonymous === false` explicitly (fail-closed). */
  backerName?: string | null
  isAnonymous?: boolean | null
  /** Whether the pledge selected a reward tier (false/omitted = no-reward backing). */
  hasRewardTier?: boolean
  /** Public reward tier title (non-PII). */
  rewardTierTitle?: string | null
  /** Estimated delivery month ISO date (`YYYY-MM-01`), formatted as `Tháng M/YYYY`. */
  estimatedDelivery?: string | null
  /** Optional refund balance from `give.pledge_balances` for honest overpayment/refund disclosure. */
  balance?: PledgeReceiptBalance | null
  campaign: PledgeReceiptCampaign | null | undefined
  /** Public organizer info; emitted only when the campaign is publicly accessible. */
  organizer?: PledgeReceiptOrganizer | null
  /** Configured http(s) site origin used for the printable absolute verification URL. */
  origin?: string
}

export interface PledgeReceiptModel {
  title: string
  subtitle: string
  statusLabel: string
  referenceCode: string
  intendedAmount: number | null
  intendedAmountText: string | null
  receivedAmount: number
  receivedAmountText: string
  refundedAmount: number | null
  refundedAmountText: string | null
  refundOwedAmount: number | null
  refundOwedAmountText: string | null
  netContributionAmount: number | null
  netContributionAmountText: string | null
  hasRefundDisclosure: boolean
  overpaymentBalanceUnavailable: boolean
  overpaymentBalanceUnavailableNote: string | null
  campaignTitle: string
  campaignTypeLabel: string
  isCampaignPublic: boolean
  organizerName: string | null
  organizerVerified: boolean
  /** Strictly `"Ẩn danh"` unless `isAnonymous === false` explicitly; trimmed display name otherwise. */
  backerDisplayLabel: string | null
  rewardTierLabel: string
  estimatedDeliveryLabel: string | null
  createdAtText: string
  issuedAtText: string | null
  statementLink: PublicStatementVerificationLink | null
  nonPublicStatementNote: string | null
  disclaimer: string
  footerNote: string
}

/** Parses a positive whole-VND safe integer from a number or digit-only string; returns null otherwise. */
function parsePositiveAmount(value: number | string | null | undefined): number | null {
  if (typeof value === "number") {
    return Number.isSafeInteger(value) && value > 0 ? value : null
  }
  if (typeof value === "string") {
    const trimmed = value.trim()
    if (!/^\d+$/.test(trimmed)) return null
    const parsed = Number(trimmed)
    return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : null
  }
  return null
}

/** Parses a non-negative whole-VND safe integer from a number or digit-only string; returns null otherwise. */
function parseNonNegativeAmount(value: number | string | null | undefined): number | null {
  if (typeof value === "number") {
    return Number.isSafeInteger(value) && value >= 0 ? value : null
  }
  if (typeof value === "string") {
    const trimmed = value.trim()
    if (!/^\d+$/.test(trimmed)) return null
    const parsed = Number(trimmed)
    return Number.isSafeInteger(parsed) && parsed >= 0 ? parsed : null
  }
  return null
}

interface ValidatedBalanceSnapshot {
  refunded: number
  refundOwed: number
}

/**
 * Validates that a `PledgeReceiptBalance` snapshot is consistent with the
 * pledge's `receivedAmount` and `intendedAmount`:
 * - Explicit non-null, non-negative safe integers for both `refundedAmount` and `refundOwedAmount`.
 * - If `balance.receivedAmount` is provided, it MUST equal `receivedAmount` (prevents cross-snapshot subtraction).
 * - If `intendedAmount` is known and `receivedAmount > intendedAmount`, `refunded + refundOwed` MUST account for
 *   at least `receivedAmount - intendedAmount` (otherwise the balance snapshot is inconsistent with overpayment).
 */
function parseConsistentBalance(
  balance: PledgeReceiptBalance | null | undefined,
  receivedAmount: number,
  intendedAmount: number | null
): ValidatedBalanceSnapshot | null {
  if (balance == null) return null
  if (balance.receivedAmount !== undefined && balance.receivedAmount !== null) {
    if (parsePositiveAmount(balance.receivedAmount) !== receivedAmount) return null
  }
  const refunded = parseNonNegativeAmount(balance.refundedAmount)
  const refundOwed = parseNonNegativeAmount(balance.refundOwedAmount)
  if (refunded === null || refundOwed === null) return null
  if (intendedAmount !== null && receivedAmount > intendedAmount) {
    const expectedExcess = receivedAmount - intendedAmount
    if (refunded + refundOwed < expectedExcess) return null
  }
  return { refunded, refundOwed }
}

/**
 * Strict unlock condition for the verified pledge reconciliation receipt and
 * thank-you card: ONLY `status === "paid"` AND `receivedAmount` is a positive
 * whole-VND safe integer.
 */
export function isPledgeReceiptEligible({ status, receivedAmount }: PledgeReceiptEligibilityInput): boolean {
  return status === "paid" && parsePositiveAmount(receivedAmount) !== null
}

/**
 * Resolves the backer display line under strict fail-closed privacy rules:
 * - Renders `"Ẩn danh"` unless `isAnonymous === false` explicitly.
 * - Non-anonymous backers render their trimmed display name when present.
 */
export function resolvePledgeReceiptBackerDisplay({
  backerName,
  isAnonymous,
}: {
  backerName?: string | null
  isAnonymous?: boolean | null
}): string | null {
  if (isAnonymous !== false) return ANONYMOUS_RECEIPT_DONOR_LABEL
  const trimmed = backerName?.trim() ?? ""
  return trimmed.length > 0 ? trimmed : null
}

/**
 * Computes the honest net contribution VND amount for a paid pledge's shareable
 * thank-you card, returning `null` when ineligible, when a newer balance
 * snapshot reports a non-paid status, or when net contribution is not a
 * positive whole-VND safe integer.
 *
 * When a backer overpaid, this never overstates the gross overpaid transfer as
 * their net contribution (deducts refunded + refund-owed when balance is
 * consistent and caps at `intendedAmount` whenever `received > intended`).
 */
export function resolvePledgeThankYouAmount({
  status,
  intendedAmount,
  receivedAmount,
  balance,
}: {
  status: string
  intendedAmount: number | string | null | undefined
  receivedAmount: number | string | null | undefined
  balance?: PledgeReceiptBalance | null
}): number | null {
  const received = parsePositiveAmount(receivedAmount)
  if (status !== "paid" || received === null) return null
  if (balance?.status != null && balance.status !== "paid") return null

  const intended = parsePositiveAmount(intendedAmount)
  const validBalance = parseConsistentBalance(balance, received, intended)
  if (validBalance !== null) {
    const rawNet = received - validBalance.refunded - validBalance.refundOwed
    const net = intended !== null && received > intended ? Math.min(rawNet, intended) : rawNet
    return Number.isSafeInteger(net) && net > 0 ? net : null
  }

  if (intended !== null && received > intended) {
    return intended
  }
  return received
}

function formatReceiptTimestamp(iso: string | null | undefined): string | null {
  if (!iso || Number.isNaN(Date.parse(iso))) return null
  return formatDateTime(iso)
}

/**
 * Builds the printable verified pledge reconciliation receipt view-model, or
 * returns `null` when the pledge does not meet the strict unlock condition
 * (`status === "paid"` AND positive whole-VND safe integer `receivedAmount`,
 * with no non-paid status drift in `balance`) or lacks required identifiers.
 */
export function buildPledgeReceiptModel(input: PledgeReceiptInput): PledgeReceiptModel | null {
  const receivedAmount = parsePositiveAmount(input.receivedAmount)
  if (input.status !== "paid" || receivedAmount === null) return null
  if (input.balance?.status != null && input.balance.status !== "paid") return null

  const referenceCode = input.referenceCode.trim().toUpperCase()
  if (referenceCode.length === 0) return null

  const campaign = input.campaign
  const campaignTitle = campaign?.title?.trim() ?? ""
  if (!campaign || campaignTitle.length === 0) return null

  const intendedAmount = parsePositiveAmount(input.intendedAmount)
  const validBalance = parseConsistentBalance(input.balance, receivedAmount, intendedAmount)

  const refundedAmount = validBalance !== null && validBalance.refunded > 0 ? validBalance.refunded : null
  const refundOwedAmount = validBalance !== null && validBalance.refundOwed > 0 ? validBalance.refundOwed : null
  const hasRefundDisclosure = refundedAmount !== null || refundOwedAmount !== null

  let netContributionAmount: number | null = null
  if (hasRefundDisclosure && validBalance !== null) {
    const rawNet = receivedAmount - validBalance.refunded - validBalance.refundOwed
    if (Number.isSafeInteger(rawNet) && rawNet >= 0) {
      netContributionAmount = rawNet
    }
  }

  const overpaymentBalanceUnavailable =
    validBalance === null && intendedAmount !== null && receivedAmount > intendedAmount

  const statementLink = buildPublicStatementVerificationLink(campaign, input.origin)
  const isCampaignPublic = statementLink !== null

  const organizerName = isCampaignPublic ? input.organizer?.displayName?.trim() || null : null
  const organizerVerified = isCampaignPublic && organizerName !== null && input.organizer?.verified === true

  const backerDisplayLabel = resolvePledgeReceiptBackerDisplay({
    backerName: input.backerName,
    isAnonymous: input.isAnonymous,
  })

  const trimmedTierTitle = input.rewardTierTitle?.trim() ?? ""
  const rewardTierLabel = input.hasRewardTier
    ? trimmedTierTitle.length > 0
      ? trimmedTierTitle
      : DEFAULT_REWARD_RECEIPT_LABEL
    : NO_REWARD_RECEIPT_LABEL
  const estimatedDeliveryLabel = input.hasRewardTier ? deliveryMonth(input.estimatedDelivery) : null

  const campaignTypeLabel = Object.hasOwn(TYPE_LABELS, campaign.type) ? TYPE_LABELS[campaign.type] : TYPE_LABELS.back

  return {
    title: VERIFIED_RECEIPT_TITLE,
    subtitle: VERIFIED_PLEDGE_RECEIPT_SUBTITLE,
    statusLabel: VERIFIED_RECEIPT_STATUS_LABEL,
    referenceCode,
    intendedAmount,
    intendedAmountText: intendedAmount !== null ? formatVnd(intendedAmount) : null,
    receivedAmount,
    receivedAmountText: formatVnd(receivedAmount),
    refundedAmount,
    refundedAmountText: refundedAmount !== null ? formatVnd(refundedAmount) : null,
    refundOwedAmount,
    refundOwedAmountText: refundOwedAmount !== null ? formatVnd(refundOwedAmount) : null,
    netContributionAmount,
    netContributionAmountText: netContributionAmount !== null ? formatVnd(netContributionAmount) : null,
    hasRefundDisclosure,
    overpaymentBalanceUnavailable,
    overpaymentBalanceUnavailableNote: overpaymentBalanceUnavailable ? OVERPAYMENT_BALANCE_UNAVAILABLE_NOTE : null,
    campaignTitle,
    campaignTypeLabel,
    isCampaignPublic,
    organizerName,
    organizerVerified,
    backerDisplayLabel,
    rewardTierLabel,
    estimatedDeliveryLabel,
    createdAtText: formatReceiptTimestamp(input.createdAt) ?? "—",
    issuedAtText: formatReceiptTimestamp(input.issuedAt),
    statementLink,
    nonPublicStatementNote: isCampaignPublic ? null : NON_PUBLIC_STATEMENT_NOTE,
    disclaimer: NON_TAX_INVOICE_DISCLAIMER,
    footerNote: VERIFIED_RECEIPT_FOOTER,
  }
}
