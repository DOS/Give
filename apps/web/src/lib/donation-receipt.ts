import { siteOrigin } from "./auth/origin"
import { isPublicStatus, TYPE_LABELS, type CampaignStatus, type CampaignType } from "./campaigns"
import { formatDateTime, formatVnd } from "./format"
import { periodLabel } from "./plans"
import { SLUG_PATTERN } from "./slug"

/**
 * Pure, client-safe view-model and verification link builder for printable
 * verified reconciliation receipts on `/donations/[code]` (DOS/Give#395).
 *
 * Security & Money Invariants:
 * - Strictly unlocks ONLY when `status === "received"` AND `receivedAmount > 0`.
 * - Guest views (`viewerKind === "guest"`) NEVER display or print donor PII.
 * - Signed-in donor views strictly honor `isAnonymous`.
 * - Never accepts or renders raw bank account numbers or raw bank transfer memos.
 * - Public statement verification links are emitted ONLY for public campaigns
 *   with a valid slug (`isPublicStatus` + `SLUG_PATTERN`).
 */

export const VERIFIED_RECEIPT_TITLE = "Biên nhận đối soát minh bạch"
export const VERIFIED_RECEIPT_SUBTITLE = "Xác nhận khoản ủng hộ đã đối soát trên Give"
export const VERIFIED_RECEIPT_STATUS_LABEL = "Đã đối soát"
export const ANONYMOUS_RECEIPT_DONOR_LABEL = "Ẩn danh"
export const NON_PUBLIC_STATEMENT_NOTE = "Sao kê công khai hiện không khả dụng cho trạng thái hiện tại của chiến dịch."
export const NON_TAX_INVOICE_DISCLAIMER =
  "Đây là biên nhận đối soát minh bạch điện tử do Give ghi nhận theo sao kê tài khoản nhận của chiến dịch, không phải hóa đơn tài chính, hóa đơn giá trị gia tăng (VAT) hay chứng từ khấu trừ thuế. Give không giữ tiền và không thay mặt người tổ chức phát hành hóa đơn."
export const VERIFIED_RECEIPT_FOOTER =
  "give.vn · Tiền vào thẳng tài khoản nhận của chiến dịch · Đối chiếu sao kê công khai"
export const RECEIPT_SHARE_HEADING = "Lan tỏa chiến dịch cùng bạn bè"
export const RECEIPT_SHARE_DESCRIPTION =
  "Chỉ chia sẻ liên kết công khai của chiến dịch — không kèm tên hay số tiền của bạn."

export type ReceiptViewerKind = "guest" | "donor"

export interface DonationReceiptEligibilityInput {
  status: string
  receivedAmount: number | string | null | undefined
}

export interface DonationReceiptCampaign {
  title: string
  slug: string
  status: string
  type: CampaignType
}

export interface DonationReceiptOrganizer {
  displayName: string
  verified?: boolean
}

export interface PublicStatementVerificationLink {
  path: string
  url: string
}

export interface PublicCampaignShareTarget {
  /** Validated public campaign slug (`^[a-z0-9]+(-[a-z0-9]+)*$`, max 80 chars). */
  slug: string
  /** Public campaign path strictly matching `/chien-dich/<valid-slug>` (never receipt URLs). */
  path: string
  /** Configured http(s) origin extracted from a verified `statementLink.url`, or undefined when relative/untrusted. */
  origin: string | undefined
  /** Public campaign title only (zero donor PII, zero amount). */
  title: string
  /** Plain-Vietnamese share copy referencing only the public campaign title (zero donor PII, zero amount). */
  shareText: string
}

export interface DonationReceiptInput {
  status: string
  receivedAmount: number | string | null | undefined
  referenceCode: string
  createdAt: string
  /** ISO timestamp when the receipt was rendered or live-confirmed (displayed in Asia/Ho_Chi_Minh). */
  issuedAt?: string | null
  /** Monthly plan period (`YYYY-MM-DD`) when the donation belongs to a monthly plan. */
  planPeriod?: string | null
  /**
   * Authorization boundary of the caller:
   * - `"guest"` relies solely on the httpOnly status-token cookie and MUST NEVER show donor PII.
   * - `"donor"` is the signed-in owner and strictly honors `isAnonymous`.
   */
  viewerKind: ReceiptViewerKind
  /** Ignored for guests and anonymous donations. */
  donorName?: string | null
  isAnonymous?: boolean
  campaign: DonationReceiptCampaign | null | undefined
  /** Public organizer info; emitted only when the campaign is publicly accessible. */
  organizer?: DonationReceiptOrganizer | null
  /** Configured http(s) site origin used for the printable absolute verification URL. */
  origin?: string
}

export interface DonationReceiptModel {
  title: string
  subtitle: string
  statusLabel: string
  referenceCode: string
  receivedAmount: number
  receivedAmountText: string
  campaignTitle: string
  campaignType?: CampaignType
  campaignTypeLabel: string
  isCampaignPublic: boolean
  organizerName: string | null
  organizerVerified: boolean
  /** Strictly null for guests; `"Ẩn danh"` for anonymous signed-in donors; display name otherwise. */
  donorDisplayLabel: string | null
  planPeriodLabel: string | null
  createdAtText: string
  issuedAtText: string | null
  statementLink: PublicStatementVerificationLink | null
  nonPublicStatementNote: string | null
  disclaimer: string
  footerNote: string
}

const VALID_PLAN_PERIOD = /^\d{4}-(0[1-9]|1[0-2])-01$/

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

/**
 * Strict unlock condition for the verified reconciliation receipt:
 * ONLY `status === "received"` AND `receivedAmount > 0` (finite).
 */
export function isDonationReceiptEligible({ status, receivedAmount }: DonationReceiptEligibilityInput): boolean {
  return status === "received" && parsePositiveAmount(receivedAmount) !== null
}

/** Validates a campaign slug against Give's database slug rules (`^[a-z0-9]+(-[a-z0-9]+)*$`, max 80 chars). */
function isValidCampaignSlug(slug: string | null | undefined): slug is string {
  return typeof slug === "string" && slug.length > 0 && slug.length <= 80 && SLUG_PATTERN.test(slug)
}

/**
 * Builds the public campaign statement verification link ONLY when the campaign
 * is in a public lifecycle status (`live`, `settling`, `succeeded`, `failed`, `closed`)
 * and carries a valid slug. Returns null for private, draft, approved, suspended,
 * cancelled, or malformed campaigns.
 */
export function buildPublicStatementVerificationLink(
  campaign: { slug?: string | null; status?: string | null } | null | undefined,
  origin?: string
): PublicStatementVerificationLink | null {
  if (!campaign || typeof campaign.status !== "string") return null
  if (!isPublicStatus(campaign.status as CampaignStatus)) return null
  if (!isValidCampaignSlug(campaign.slug)) return null
  const path = `/chien-dich/${campaign.slug}/sao-ke`
  const safeOrigin = origin ? siteOrigin(origin) : undefined
  return {
    path,
    url: safeOrigin ? `${safeOrigin}${path}` : path,
  }
}

const STATEMENT_PATH_PREFIX = "/chien-dich/"
const STATEMENT_PATH_SUFFIX = "/sao-ke"

/**
 * Derives a Decree 13-safe public campaign share target (`/chien-dich/<slug>`)
 * from a verified receipt model's public metadata.
 *
 * Privacy Invariants:
 * - Returns `null` unless `isCampaignPublic === true`, `campaignTitle` is
 *   non-empty, and `statementLink.path` strictly matches
 *   `/chien-dich/<valid-slug>/sao-ke`.
 * - NEVER emits `/donations/[code]` or `/quan-ly/ung-ho/[code]` URLs.
 * - Accepts only public campaign metadata so donor name, contact info,
 *   reference code, and donation amount can never enter the share payload.
 */
export function buildPublicCampaignShareTarget(input: {
  isCampaignPublic: boolean
  campaignTitle: string | null | undefined
  statementLink: PublicStatementVerificationLink | null | undefined
}): PublicCampaignShareTarget | null {
  if (input.isCampaignPublic !== true) return null

  const title = input.campaignTitle?.trim() ?? ""
  if (title.length === 0) return null

  const link = input.statementLink
  if (!link || typeof link.path !== "string") return null
  if (!link.path.startsWith(STATEMENT_PATH_PREFIX) || !link.path.endsWith(STATEMENT_PATH_SUFFIX)) return null

  const slug = link.path.slice(STATEMENT_PATH_PREFIX.length, -STATEMENT_PATH_SUFFIX.length)
  if (!isValidCampaignSlug(slug)) return null

  let origin: string | undefined
  if (typeof link.url === "string" && link.url !== link.path) {
    const parsedOrigin = siteOrigin(link.url)
    if (parsedOrigin && link.url === `${parsedOrigin}${link.path}`) {
      origin = parsedOrigin
    }
  }

  return {
    slug,
    path: `/chien-dich/${slug}`,
    origin,
    title,
    shareText: `Mình vừa đồng hành cùng "${title}" trên Give — tiền vào thẳng tài khoản nhận, có sao kê công khai. Cùng lan tỏa nhé!`,
  }
}

/**
 * Resolves the donor display line under strict fail-closed privacy boundaries:
 * - Guest viewers NEVER receive or print any donor name (`null`).
 * - Signed-in donors render as `"Ẩn danh"` unless `isAnonymous === false` explicitly.
 * - Non-anonymous signed-in donors render their trimmed display name when present.
 */
export function resolveReceiptDonorDisplay({
  viewerKind,
  donorName,
  isAnonymous,
}: {
  viewerKind: ReceiptViewerKind
  donorName?: string | null
  isAnonymous?: boolean | null
}): string | null {
  if (viewerKind !== "donor") return null
  if (isAnonymous !== false) return ANONYMOUS_RECEIPT_DONOR_LABEL
  const trimmed = donorName?.trim() ?? ""
  return trimmed.length > 0 ? trimmed : null
}

function formatReceiptTimestamp(iso: string | null | undefined): string | null {
  if (!iso || Number.isNaN(Date.parse(iso))) return null
  return formatDateTime(iso)
}

/**
 * Builds the printable verified reconciliation receipt view-model, or returns
 * `null` when the donation does not meet the strict unlock condition
 * (`status === "received"` AND `receivedAmount > 0`) or lacks required identifiers.
 */
export function buildDonationReceiptModel(input: DonationReceiptInput): DonationReceiptModel | null {
  const receivedAmount = parsePositiveAmount(input.receivedAmount)
  if (input.status !== "received" || receivedAmount === null) return null

  const referenceCode = input.referenceCode.trim().toUpperCase()
  if (referenceCode.length === 0) return null

  const campaign = input.campaign
  const campaignTitle = campaign?.title?.trim() ?? ""
  if (!campaign || campaignTitle.length === 0) return null

  const statementLink = buildPublicStatementVerificationLink(campaign, input.origin)
  const isCampaignPublic = statementLink !== null

  const organizerName = isCampaignPublic ? input.organizer?.displayName?.trim() || null : null
  const organizerVerified = isCampaignPublic && organizerName !== null && input.organizer?.verified === true

  const donorDisplayLabel = resolveReceiptDonorDisplay({
    viewerKind: input.viewerKind,
    donorName: input.donorName,
    isAnonymous: input.isAnonymous,
  })

  const rawPlanPeriod = input.planPeriod?.trim() ?? ""
  const planPeriodLabel = VALID_PLAN_PERIOD.test(rawPlanPeriod) ? `Tháng ${periodLabel(rawPlanPeriod)}` : null
  const campaignType: CampaignType = Object.hasOwn(TYPE_LABELS, campaign.type) ? campaign.type : "give"
  const campaignTypeLabel = TYPE_LABELS[campaignType]

  return {
    title: VERIFIED_RECEIPT_TITLE,
    subtitle: VERIFIED_RECEIPT_SUBTITLE,
    statusLabel: VERIFIED_RECEIPT_STATUS_LABEL,
    referenceCode,
    receivedAmount,
    receivedAmountText: formatVnd(receivedAmount),
    campaignTitle,
    campaignType,
    campaignTypeLabel,
    isCampaignPublic,
    organizerName,
    organizerVerified,
    donorDisplayLabel,
    planPeriodLabel,
    createdAtText: formatReceiptTimestamp(input.createdAt) ?? "—",
    issuedAtText: formatReceiptTimestamp(input.issuedAt),
    statementLink,
    nonPublicStatementNote: isCampaignPublic ? null : NON_PUBLIC_STATEMENT_NOTE,
    disclaimer: NON_TAX_INVOICE_DISCLAIMER,
    footerNote: VERIFIED_RECEIPT_FOOTER,
  }
}
