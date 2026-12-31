import { campaignReportHref } from "./campaign-dossier"
import {
  isPublicStatus,
  PUBLIC_STATUSES,
  type CampaignStatus,
  type CampaignType,
  type OrganizerKind,
  type VerificationStatus,
} from "./campaigns"
import { computeDecree93LedgerBigInt, parseNonNegativeBigInt } from "./decree-93-report"
import { formatDate, formatDateTime } from "./format"
import type { OrganizerDossierModel } from "./organizer-dossier"
import { isNavigableOrganizerHandle, organizerProfileHref } from "./organizer-handle"
import { isCompletedCampaignStatus } from "./organizer-scorecard"
import { detectTextPiiKinds } from "./pii-guard"
import {
  categoryLabel,
  counterpartyLabel,
  explainedNotDonation,
  normalizeStatementSearchFilters,
  returnedTransferText,
  STATEMENT_EXPORT_MAX_ROWS,
  statementExportHref,
  statementHref,
  type MoneyTotals,
  type StatementFilter,
  type StatementPair,
  type StatementRow,
  type StatementSearchFilters,
} from "./statement"
import { maskStatementDescription } from "./statement-checker/privacy-masker"

/**
 * Pure, client-safe machine-readable JSON builders for public transparency
 * exports (Give v121C, DOS/Give#1614):
 * - `GET /chien-dich/[slug]/sao-ke/ledger.json`
 * - `GET /u/[handle]/dossier.json`
 *
 * Security, privacy, and money invariants:
 * - Zero database, Supabase, cookie, or server imports.
 * - Strictly allowlisted non-PII fields only: zero donor legal names, emails,
 *   phones, `reference_code`s, `refund_contribution_id`s, bank account numbers
 *   (not even masked), raw transfer memos, or evidence URLs.
 * - Exact `BigInt` integer VND arithmetic serialized as lossless base-10 integer
 *   strings (matching `decree-93-report.ts` so cross-campaign sums never drift
 *   above `Number.MAX_SAFE_INTEGER`; note upstream `statement.ts` /
 *   `organizer-dossier.ts` loaders currently coerce PostgREST bigint values to
 *   JS `number` before passing them into these pure builders).
 * - Honesty cap: `disbursements_explained_percent` is `null` when
 *   `disbursed_vnd === 0n` and strictly capped at `99` whenever any outgoing
 *   disbursement remains unexplained (`unexplained_out_count > 0` or
 *   `unexplained_out_vnd > 0n`).
 * - Non-VND campaigns and non-VND statement rows emit `null` in all `*_vnd`
 *   fields so automated consumers never mix currencies.
 */

export const PUBLIC_JSON_SCHEMA_VERSION = "1.0"
export const PUBLIC_JSON_CACHE_CONTROL = "public, s-maxage=300, stale-while-revalidate=600"

export const PUBLIC_JSON_NO_STORE_HEADERS = {
  "Content-Type": "application/json; charset=utf-8",
  "Cache-Control": "no-store",
  "X-Content-Type-Options": "nosniff",
  "X-Robots-Tag": "noindex, nofollow",
} as const

const VERIFIED_INFLOW_FORMULA = "max(0, paid_amount - other_in_amount)"
const DISBURSEMENTS_EXPLAINED_FORMULA =
  "floor(explained_out_vnd * 100 / disbursed_vnd), capped at 99 when unexplained_out_count > 0 or unexplained_out_vnd > 0, null when disbursed_vnd = 0"
const RETURN_BANK_FEE_NOTE =
  "return_bank_fee_vnd appears on both legs of a returned transfer pair; do not sum it across rows."
const PUBLIC_DISPLAY_NOTE =
  "For incoming rows, counterparty reflects only donor-chosen display name or 'Ẩn danh' (never bank account-holder names, bank numbers, emails, phones, reference codes, or raw transfer memos). For outgoing rows, counterparty (recipient) and details (purpose) are organizer-entered text, pattern-masked for phone, ID, bank account, and email patterns; they may still contain recipient names. System return notes are added separately."

const REDACTED_TEXT = "[đã ẩn]"
const EMAIL_MASK_RE = /(^|[^A-Za-z0-9._%+-])[A-Za-z0-9._%+-]+@(?:[A-Za-z0-9-]+\.)+[A-Za-z]{2,}/g
const MASKED_TOKEN_RE = /\d{4}\*{4}\d{4}|\d{2}\*{4}\d{3}|\*{4}\d{3,4}/g

function sanitizeOutgoingPublicText(raw: string): string {
  if (!raw) return ""
  if (detectTextPiiKinds(raw).length === 0 && !raw.includes("****")) {
    return raw
  }

  let sanitized = raw
  if (sanitized.includes("@")) {
    let prev: string
    do {
      prev = sanitized
      sanitized = sanitized.replace(EMAIL_MASK_RE, `$1${REDACTED_TEXT}`)
    } while (sanitized !== prev)
  }

  sanitized = maskStatementDescription(sanitized).masked
  if (sanitized.includes("****")) {
    sanitized = sanitized.replace(MASKED_TOKEN_RE, REDACTED_TEXT)
  }

  if (detectTextPiiKinds(sanitized).length > 0) {
    return REDACTED_TEXT
  }
  return sanitized
}

export interface PublicJsonMethodology {
  verified_inflow_formula: string
  disbursements_explained_formula: string
  public_statuses: readonly CampaignStatus[]
  zero_custody: true
  pii_included: false
  public_display_note?: string
  return_bank_fee_note?: string
}

export interface CampaignStatementLedgerJsonTotals {
  asset: string
  goal_vnd: string | null
  pledged_vnd: string | null
  paid_vnd: string | null
  other_in_vnd: string | null
  verified_inflow_vnd: string | null
  disbursed_vnd: string | null
  explained_out_vnd: string | null
  unexplained_out_vnd: string | null
  unexplained_out_count: number
  disbursements_explained_percent: number | null
  refunded_vnd: string | null
  refund_owed_vnd: string | null
  remaining_vnd: string | null
  own_transfer_vnd: string | null
  supporters_count: number
  backers_count: number
  is_reconciled: boolean
}

export interface CampaignStatementLedgerJsonRow {
  id: string
  booked_at: string
  booked_date_only: boolean
  displayed_time: string
  direction: "in" | "out"
  asset: string
  amount_vnd: string | null
  group: string
  counterparty: string
  status: string
  explained: boolean | null
  category: string | null
  category_label: string | null
  is_refund: boolean
  after_close: boolean
  matched: boolean
  is_own_transfer: boolean
  is_returned: boolean
  return_bank_fee_vnd: string | null
  milestone_id: string | null
  details: string
}

export interface CampaignStatementLedgerJsonPayload {
  schema_version: string
  generated_at: string
  source: "give.public_statement"
  currency: "VND"
  methodology: PublicJsonMethodology
  limit: number
  truncated: boolean
  row_count: number
  filters: {
    filter: StatementFilter
    milestone: string | null
    category: string | null
    from: string | null
    to: string | null
    q_applied: boolean
  }
  campaign: {
    slug: string
    title: string
    type: CampaignType
    status: CampaignStatus
    asset: string
    is_non_vnd_campaign: boolean
    campaign_path: string
    statement_path: string
    report_path: string
    csv_export_path: string
  }
  totals: CampaignStatementLedgerJsonTotals
  rows: CampaignStatementLedgerJsonRow[]
}

export interface BuildCampaignStatementLedgerJsonInput {
  campaign: {
    slug: string
    title: string
    type: CampaignType
    status: CampaignStatus
  }
  totals: MoneyTotals
  rows: readonly StatementRow[]
  pairs?: ReadonlyMap<string, StatementPair>
  filter?: StatementFilter
  filters?: StatementSearchFilters | null
  limit?: number
  truncated?: boolean
  generatedAt?: string | Date
}

export interface OrganizerDossierJsonCampaignEntry {
  id: string
  slug: string
  title: string
  type: CampaignType
  status: CampaignStatus
  asset: string
  is_vnd: boolean
  has_totals: boolean
  goal_vnd: string | null
  pledged_vnd: string | null
  paid_vnd: string | null
  other_in_vnd: string | null
  verified_inflow_vnd: string | null
  disbursed_vnd: string | null
  explained_out_vnd: string | null
  unexplained_out_vnd: string | null
  unexplained_out_count: number
  disbursements_explained_percent: number | null
  refunded_vnd: string | null
  refund_owed_vnd: string | null
  remaining_vnd: string | null
  supporters_count: number
  backers_count: number
  contributors_count: number
  has_impact_report: boolean
  last_statement_at: string | null
  ends_at: string | null
  created_at: string | null
  campaign_path: string
  statement_path: string
  statement_ledger_json_path: string
  report_path: string
}

export interface OrganizerDossierJsonPayload {
  schema_version: string
  generated_at: string
  source: "give.public_campaigns"
  currency: "VND"
  methodology: PublicJsonMethodology
  limit: number
  truncated: boolean
  latest_statement_at: string | null
  excluded_non_vnd_campaign_count: number
  missing_totals_campaign_count: number
  organizer: {
    handle: string
    display_name: string
    kind: OrganizerKind
    verification_status: VerificationStatus
    is_verified: boolean
    bio: string | null
    created_at: string
    follower_count: number
    profile_path: string
    report_path: string
    ledger_csv_path: string
    dossier_json_path: string
  }
  summary: {
    public_campaign_count: number
    live_campaign_count: number
    completed_campaign_count: number
    give_campaign_count: number
    back_campaign_count: number
    published_impact_report_count: number
    total_paid_vnd: string | null
    total_other_in_vnd: string | null
    total_verified_inflow_vnd: string | null
    total_disbursed_vnd: string | null
    total_explained_out_vnd: string | null
    total_unexplained_out_vnd: string | null
    total_unexplained_out_count: number
    campaigns_with_unexplained_out_count: number
    disbursements_explained_percent: number | null
    total_refunded_vnd: string | null
    total_refund_owed_vnd: string | null
    total_remaining_vnd: string | null
    total_supporters_count: number
    total_backers_count: number
    total_contributors_count: number
    excluded_non_vnd_campaign_count: number
    missing_totals_campaign_count: number
  }
  caveats: {
    truncated: boolean
    has_unexplained_out: boolean
    has_excluded_non_vnd: boolean
    excluded_non_vnd_count: number
    has_refund_owed: boolean
    has_missing_totals: boolean
  }
  campaigns: OrganizerDossierJsonCampaignEntry[]
}

export interface BuildOrganizerDossierJsonOptions {
  generatedAt?: string | Date
}

function normalizeAsset(asset: string | null | undefined): string {
  const trimmed = typeof asset === "string" ? asset.trim().toUpperCase() : ""
  return trimmed || "VND"
}

function normalizeGeneratedAt(generatedAt?: string | Date): string {
  if (generatedAt instanceof Date && Number.isFinite(generatedAt.getTime())) {
    return generatedAt.toISOString()
  }
  if (typeof generatedAt === "string") {
    const parsed = Date.parse(generatedAt)
    if (Number.isFinite(parsed)) {
      return new Date(parsed).toISOString()
    }
  }
  return new Date().toISOString()
}

const DECIMAL_UINT_RE = /^\d+$/

function toExactVndStringOrNull(value: unknown): string | null {
  if (typeof value === "bigint") {
    return value >= 0n ? value.toString() : null
  }
  if (typeof value === "number") {
    return Number.isSafeInteger(value) && value >= 0 ? BigInt(value).toString() : null
  }
  if (typeof value === "string") {
    const trimmed = value.trim()
    return DECIMAL_UINT_RE.test(trimmed) ? BigInt(trimmed).toString() : null
  }
  return null
}

function isUnsafeOrMalformedAmount(value: unknown): boolean {
  if (value === null || value === undefined) return false
  return toExactVndStringOrNull(value) === null
}

function clampPercentValue(raw: number | null | undefined, unexplainedOutCount: number): number | null {
  if (typeof raw !== "number" || !Number.isFinite(raw) || raw < 0) return null
  const floored = Math.floor(raw)
  return unexplainedOutCount > 0 ? Math.min(99, floored) : Math.min(100, floored)
}

function safeNonNegativeInt(value: unknown): number {
  const n = typeof value === "number" ? value : typeof value === "string" && value.trim() !== "" ? Number(value) : NaN
  return Number.isFinite(n) && n > 0 ? Math.trunc(n) : 0
}

function minBigInt(a: bigint, b: bigint): bigint {
  return a < b ? a : b
}

function computeExplainedPercentBigInt(
  disbursedVnd: bigint,
  explainedOutVnd: bigint,
  unexplainedOutCount: number,
  unexplainedOutVnd: bigint
): number | null {
  if (disbursedVnd <= 0n) return null
  if (unexplainedOutCount > 0 || unexplainedOutVnd > 0n) {
    const raw = (explainedOutVnd * 100n) / disbursedVnd
    const floored = raw > 99n ? 99 : Number(raw)
    return Math.min(99, Math.max(0, floored))
  }
  if (explainedOutVnd >= disbursedVnd) return 100
  const raw = (explainedOutVnd * 100n) / disbursedVnd
  return Math.min(99, Math.max(0, Number(raw)))
}

function computeReturnBankFeeBigInt(row: StatementRow, pair: StatementPair | null): bigint | null {
  if (!row.return_of && !row.returned_by) return null
  if (row.return_bank_fee != null) {
    return parseNonNegativeBigInt(row.return_bank_fee)
  }
  if (!pair) return null
  const rowAmt = parseNonNegativeBigInt(row.amount)
  const pairAmt = parseNonNegativeBigInt(pair.amount)
  if (row.direction === "in") {
    return pairAmt > rowAmt ? pairAmt - rowAmt : 0n
  }
  return rowAmt > pairAmt ? rowAmt - pairAmt : 0n
}

export function campaignStatementLedgerJsonHref(
  slug: string,
  filter: StatementFilter = "all",
  filters?: StatementSearchFilters | null
): string {
  const params = new URLSearchParams()
  if (filter !== "all") params.set("filter", filter)
  const normalized = normalizeStatementSearchFilters(filters)
  if (normalized.milestone) params.set("milestone", normalized.milestone)
  if (normalized.category) params.set("category", normalized.category)
  if (normalized.from) params.set("from", normalized.from)
  if (normalized.to) params.set("to", normalized.to)
  if (normalized.q) params.set("q", normalized.q)
  const query = params.toString()
  return `/chien-dich/${encodeURIComponent(slug)}/sao-ke/ledger.json${query ? `?${query}` : ""}`
}

export function organizerDossierJsonHref(handle: string): string {
  return `/u/${encodeURIComponent(handle)}/dossier.json`
}

function buildStatementJsonRow(row: StatementRow, pair: StatementPair | null): CampaignStatementLedgerJsonRow {
  const incoming = row.direction === "in"
  const ownTransfer = Boolean(row.own_transfer_label)
  const isReturned = Boolean(row.return_of || row.returned_by)
  const asset = normalizeAsset(row.asset)
  const isVnd = asset === "VND"
  const displayedTime = row.booked_date_only ? formatDate(row.booked_at) : formatDateTime(row.booked_at)

  let group = ""
  let counterparty = counterpartyLabel(row)
  let status = ""
  let details = ""
  let category: string | null = null
  let categoryText: string | null = null
  let milestoneId: string | null = null

  if (ownTransfer) {
    group = "Chuyển tài khoản"
    status = row.own_transfer_at ? `Give xác nhận ngày ${formatDate(row.own_transfer_at)}` : "Đã xác nhận"
    details = incoming
      ? "Tiền từ tài khoản cũ của chiến dịch, không tính là tiền ủng hộ mới."
      : "Chuyển sang tài khoản mới của chiến dịch, không tính là khoản chi."
  } else if (incoming && row.return_of) {
    group = "Không phải tiền ủng hộ"
    if (pair) {
      counterparty = `Ngân hàng trả lại ${pair.is_refund ? "khoản hoàn tiền" : "khoản chi"}`
    }
    status = row.returned_at ? `Give ghi nhận ngày ${formatDate(row.returned_at)}` : "Ngân hàng trả lại"
    details = isVnd
      ? returnedTransferText(row, pair)
      : "Tiền chiến dịch đã chuyển đi quay về (đơn vị tiền tệ khác VND), không tính vào tổng đã nhận."
  } else if (explainedNotDonation(row)) {
    group = "Không phải tiền ủng hộ"
    status = row.in_explained_at ? `Give giải trình ngày ${formatDate(row.in_explained_at)}` : "Đã giải trình"
    details = row.after_close ? "Tiền về sau khi chiến dịch đã kết thúc." : ""
  } else if (incoming) {
    group = row.matched ? "Tiền ủng hộ" : "Chưa khớp lượt ủng hộ"
    status = row.matched ? "Đã khớp lượt ủng hộ" : "Chưa khớp lượt ủng hộ"
    details = row.after_close ? "Tiền về sau khi chiến dịch đã kết thúc." : ""
  } else if (row.explained) {
    if (row.recipient) {
      counterparty = sanitizeOutgoingPublicText(row.recipient)
    }
    category = row.category ?? null
    categoryText = categoryLabel(row.category)
    if (row.is_refund) {
      group = categoryText && row.category !== "refund" ? `Hoàn tiền · ${categoryText}` : (categoryText ?? "Hoàn tiền")
    } else {
      group = categoryText ?? ""
      milestoneId = row.milestone_id ?? null
    }
    const safePurpose = row.purpose ? sanitizeOutgoingPublicText(row.purpose) : ""
    if (row.returned_by) {
      status = row.returned_at ? `Bị ngân hàng trả lại (${formatDate(row.returned_at)})` : "Bị ngân hàng trả lại"
      const returnNote = isVnd
        ? returnedTransferText(row, pair)
        : "Khoản này bị ngân hàng trả lại (đơn vị tiền tệ khác VND)."
      details = safePurpose ? `${safePurpose} - ${returnNote}` : returnNote
    } else {
      status = row.explained_at ? `Đã giải trình (${formatDate(row.explained_at)})` : "Đã giải trình"
      details = safePurpose
    }
  } else {
    status = "Chưa giải trình"
    details = "Người tổ chức chưa giải trình khoản chi này."
  }

  const feeBig = isVnd ? computeReturnBankFeeBigInt(row, pair) : null
  const hasUnsafeFee =
    isVnd &&
    Boolean(row.return_of || row.returned_by) &&
    (row.return_bank_fee != null
      ? isUnsafeOrMalformedAmount(row.return_bank_fee)
      : pair != null && (isUnsafeOrMalformedAmount(row.amount) || isUnsafeOrMalformedAmount(pair.amount)))

  return {
    id: row.id,
    booked_at: row.booked_at,
    booked_date_only: Boolean(row.booked_date_only),
    displayed_time: displayedTime,
    direction: row.direction,
    asset,
    amount_vnd: isVnd ? toExactVndStringOrNull(row.amount) : null,
    group,
    counterparty,
    status,
    explained: incoming ? null : Boolean(row.explained),
    category,
    category_label: categoryText,
    is_refund: Boolean(row.is_refund),
    after_close: Boolean(row.after_close),
    matched: Boolean(row.matched),
    is_own_transfer: ownTransfer,
    is_returned: isReturned,
    return_bank_fee_vnd: !hasUnsafeFee && feeBig !== null ? feeBig.toString() : null,
    milestone_id: milestoneId,
    details,
  }
}

/**
 * Pure builder for `GET /chien-dich/[slug]/sao-ke/ledger.json`.
 *
 * Strictly omits donor legal names, anonymous donor names, `reference_code`,
 * `refund_contribution_id`, bank account numbers (even masked), raw transfer
 * memos, and evidence URLs.
 */
export function buildCampaignStatementLedgerJson(
  input: BuildCampaignStatementLedgerJsonInput
): CampaignStatementLedgerJsonPayload {
  const {
    campaign,
    totals,
    rows,
    pairs = new Map<string, StatementPair>(),
    filter = "all",
    filters = null,
    limit = STATEMENT_EXPORT_MAX_ROWS,
    truncated = false,
    generatedAt,
  } = input

  if (!isPublicStatus(campaign.status)) {
    throw new Error(`Cannot serialize non-public campaign status: ${campaign.status}`)
  }

  const bigIntLedger = computeDecree93LedgerBigInt({ totals })
  const isVnd = !bigIntLedger.isNonVndCampaign
  // Fail closed to `null` (never silent `"0"`) if any VND total is an unsafe JS number
  // (> Number.MAX_SAFE_INTEGER) or malformed non-integer input.
  const hasUnsafeLedgerInput =
    isVnd &&
    (isUnsafeOrMalformedAmount(totals.paid_amount) ||
      isUnsafeOrMalformedAmount(totals.other_in_amount) ||
      isUnsafeOrMalformedAmount(totals.disbursed_amount) ||
      isUnsafeOrMalformedAmount(totals.unexplained_out_amount) ||
      isUnsafeOrMalformedAmount(totals.refunded_amount))
  const normalizedFilters = normalizeStatementSearchFilters(filters)
  const seenIds = new Set<string>()
  const publicRows: CampaignStatementLedgerJsonRow[] = []

  for (const row of rows) {
    if (!row || typeof row.id !== "string" || !row.id || seenIds.has(row.id)) continue
    seenIds.add(row.id)
    publicRows.push(buildStatementJsonRow(row, pairs.get(row.id) ?? null))
  }

  const encodedSlug = encodeURIComponent(campaign.slug)
  const safeLimit = Math.max(1, safeNonNegativeInt(limit) || STATEMENT_EXPORT_MAX_ROWS)

  return {
    schema_version: PUBLIC_JSON_SCHEMA_VERSION,
    generated_at: normalizeGeneratedAt(generatedAt),
    source: "give.public_statement",
    currency: "VND",
    methodology: {
      verified_inflow_formula: VERIFIED_INFLOW_FORMULA,
      disbursements_explained_formula: DISBURSEMENTS_EXPLAINED_FORMULA,
      public_statuses: [...PUBLIC_STATUSES],
      zero_custody: true,
      pii_included: false,
      public_display_note: PUBLIC_DISPLAY_NOTE,
      return_bank_fee_note: RETURN_BANK_FEE_NOTE,
    },
    limit: safeLimit,
    truncated: Boolean(truncated),
    row_count: publicRows.length,
    filters: {
      filter,
      milestone: normalizedFilters.milestone,
      category: normalizedFilters.category,
      from: normalizedFilters.from,
      to: normalizedFilters.to,
      q_applied: Boolean(normalizedFilters.q),
    },
    campaign: {
      slug: campaign.slug,
      title: campaign.title,
      type: campaign.type === "back" ? "back" : "give",
      status: campaign.status,
      asset: bigIntLedger.asset,
      is_non_vnd_campaign: bigIntLedger.isNonVndCampaign,
      campaign_path: `/chien-dich/${encodedSlug}`,
      statement_path: statementHref(campaign.slug, "all"),
      report_path: campaignReportHref(campaign.slug),
      csv_export_path: statementExportHref(campaign.slug, "all"),
    },
    totals: {
      asset: bigIntLedger.asset,
      goal_vnd: isVnd ? toExactVndStringOrNull(totals.goal_amount) : null,
      pledged_vnd: isVnd ? toExactVndStringOrNull(totals.pledged_amount) : null,
      paid_vnd: isVnd && !hasUnsafeLedgerInput ? bigIntLedger.paidVnd.toString() : null,
      other_in_vnd: isVnd && !hasUnsafeLedgerInput ? bigIntLedger.otherInVnd.toString() : null,
      verified_inflow_vnd: isVnd && !hasUnsafeLedgerInput ? bigIntLedger.donationsInVnd.toString() : null,
      disbursed_vnd: isVnd && !hasUnsafeLedgerInput ? bigIntLedger.disbursedVnd.toString() : null,
      explained_out_vnd: isVnd && !hasUnsafeLedgerInput ? bigIntLedger.explainedOutVnd.toString() : null,
      unexplained_out_vnd: isVnd && !hasUnsafeLedgerInput ? bigIntLedger.unexplainedOutVnd.toString() : null,
      unexplained_out_count: bigIntLedger.unexplainedOutCount,
      disbursements_explained_percent:
        isVnd && !hasUnsafeLedgerInput ? bigIntLedger.disbursementsExplainedPercent : null,
      refunded_vnd: isVnd && !hasUnsafeLedgerInput ? bigIntLedger.refundedVnd.toString() : null,
      refund_owed_vnd: isVnd ? toExactVndStringOrNull(totals.refund_owed_amount) : null,
      remaining_vnd: isVnd && !hasUnsafeLedgerInput ? bigIntLedger.remainingVnd.toString() : null,
      own_transfer_vnd: isVnd ? toExactVndStringOrNull(totals.own_transfer_amount) : null,
      supporters_count: safeNonNegativeInt(totals.supporters_count),
      backers_count: safeNonNegativeInt(totals.backers_count),
      is_reconciled: !hasUnsafeLedgerInput && bigIntLedger.isReconciled,
    },
    rows: publicRows,
  }
}

/**
 * Pure builder for `GET /u/[handle]/dossier.json`.
 *
 * Re-aggregates VND totals strictly in `BigInt` across deduplicated
 * public-status VND campaigns so there is zero floating-point drift and
 * `disbursements_explained_percent` is strictly capped at `99` whenever any
 * unexplained outgoing disbursement exists.
 */
export function buildOrganizerDossierJson(
  dossier: OrganizerDossierModel,
  options: BuildOrganizerDossierJsonOptions = {}
): OrganizerDossierJsonPayload {
  const { organizer } = dossier
  if (!isNavigableOrganizerHandle(organizer.handle)) {
    throw new Error(`Cannot serialize non-navigable organizer handle: ${organizer.handle}`)
  }

  const seenIds = new Set<string>()
  let publicCampaignCount = 0
  let liveCampaignCount = 0
  let completedCampaignCount = 0
  let giveCampaignCount = 0
  let backCampaignCount = 0
  let publishedImpactReportCount = 0
  let excludedNonVndCampaignCount = 0
  let missingTotalsCampaignCount = 0
  let totalSupportersCount = 0
  let totalBackersCount = 0

  let totalPaidVnd = 0n
  let totalOtherInVnd = 0n
  let totalVerifiedInflowVnd = 0n
  let totalDisbursedVnd = 0n
  let totalExplainedOutVnd = 0n
  let totalUnexplainedOutVnd = 0n
  let totalUnexplainedOutCount = 0
  let campaignsWithUnexplainedOutCount = 0
  let totalRefundedVnd = 0n
  let totalRefundOwedVnd = 0n
  let totalRemainingVnd = 0n
  // Fail closed to `null` (never silent `"0"`) if any VND campaign contains an unsafe JS
  // number (> Number.MAX_SAFE_INTEGER) or malformed non-integer input, matching `ledger.json`.
  let hasUnsafeSummaryLedger = false
  let hasUnexplainedOutEvidence = false
  let hasUnsafeSummaryRefundOwed = false

  const campaigns: OrganizerDossierJsonCampaignEntry[] = []

  for (const entry of dossier.campaigns) {
    if (!entry || typeof entry.id !== "string" || !entry.id || seenIds.has(entry.id)) continue
    if (!isPublicStatus(entry.status)) continue
    if (typeof entry.slug !== "string" || !entry.slug.trim()) continue
    seenIds.add(entry.id)

    publicCampaignCount += 1
    const type: CampaignType = entry.type === "back" ? "back" : "give"
    if (type === "back") backCampaignCount += 1
    else giveCampaignCount += 1
    if (entry.status === "live") liveCampaignCount += 1
    if (isCompletedCampaignStatus(entry.status)) completedCampaignCount += 1
    if (entry.hasImpactReport) publishedImpactReportCount += 1

    const hasTotals = Boolean(entry.hasTotals)
    const asset = hasTotals ? normalizeAsset(entry.asset) : "VND"
    const isVnd = hasTotals && asset === "VND"
    if (!hasTotals) {
      missingTotalsCampaignCount += 1
    } else if (!isVnd) {
      excludedNonVndCampaignCount += 1
    }

    const supportersCount = type === "give" ? safeNonNegativeInt(entry.supportersCount) : 0
    const backersCount = type === "back" ? safeNonNegativeInt(entry.backersCount) : 0
    totalSupportersCount += supportersCount
    totalBackersCount += backersCount

    let goalVnd: string | null = null
    let pledgedVnd: string | null = null
    let paidVnd: string | null = null
    let otherInVnd: string | null = null
    let verifiedInflowVnd: string | null = null
    let disbursedVnd: string | null = null
    let explainedOutVnd: string | null = null
    let unexplainedOutVnd: string | null = null
    let unexplainedOutCount = safeNonNegativeInt(entry.unexplainedOutCount)
    let explainedPercent: number | null = null
    let refundedVnd: string | null = null
    let refundOwedVnd: string | null = null
    let remainingVnd: string | null = null

    if (isVnd) {
      const hasUnsafeEntryUnexplained = isUnsafeOrMalformedAmount(entry.unexplainedOutVnd)
      const hasUnsafeEntryLedger =
        isUnsafeOrMalformedAmount(entry.paidVnd) ||
        isUnsafeOrMalformedAmount(entry.otherInVnd) ||
        isUnsafeOrMalformedAmount(entry.disbursedVnd) ||
        hasUnsafeEntryUnexplained ||
        isUnsafeOrMalformedAmount(entry.refundedVnd)
      const hasUnsafeEntryRefundOwed = isUnsafeOrMalformedAmount(entry.refundOwedVnd)
      if (hasUnsafeEntryUnexplained) {
        hasUnexplainedOutEvidence = true
      }

      goalVnd = toExactVndStringOrNull(entry.goalVnd)
      pledgedVnd = toExactVndStringOrNull(entry.pledgedVnd)

      if (hasUnsafeEntryRefundOwed) {
        hasUnsafeSummaryRefundOwed = true
      } else {
        const refundOwed = parseNonNegativeBigInt(entry.refundOwedVnd)
        refundOwedVnd = refundOwed.toString()
        totalRefundOwedVnd += refundOwed
      }

      if (hasUnsafeEntryLedger) {
        hasUnsafeSummaryLedger = true
        totalUnexplainedOutCount += unexplainedOutCount
        const hasKnownUnexplained = !hasUnsafeEntryUnexplained && parseNonNegativeBigInt(entry.unexplainedOutVnd) > 0n
        if (hasKnownUnexplained) {
          hasUnexplainedOutEvidence = true
        }
        if (unexplainedOutCount > 0 || hasUnsafeEntryUnexplained || hasKnownUnexplained) {
          campaignsWithUnexplainedOutCount += 1
        }
      } else {
        const paid = parseNonNegativeBigInt(entry.paidVnd)
        const otherIn = minBigInt(paid, parseNonNegativeBigInt(entry.otherInVnd))
        const verifiedInflow = paid - otherIn
        const disbursed = parseNonNegativeBigInt(entry.disbursedVnd)
        const rawUnexplained = parseNonNegativeBigInt(entry.unexplainedOutVnd)
        const unexplained = minBigInt(disbursed, rawUnexplained)
        const explained = disbursed - unexplained
        const refunded = parseNonNegativeBigInt(entry.refundedVnd)
        const outflows = disbursed + refunded
        const remaining = paid > outflows ? paid - outflows : 0n

        explainedPercent = computeExplainedPercentBigInt(disbursed, explained, unexplainedOutCount, unexplained)

        paidVnd = paid.toString()
        otherInVnd = otherIn.toString()
        verifiedInflowVnd = verifiedInflow.toString()
        disbursedVnd = disbursed.toString()
        explainedOutVnd = explained.toString()
        unexplainedOutVnd = unexplained.toString()
        refundedVnd = refunded.toString()
        remainingVnd = remaining.toString()

        totalPaidVnd += paid
        totalOtherInVnd += otherIn
        totalVerifiedInflowVnd += verifiedInflow
        totalDisbursedVnd += disbursed
        totalExplainedOutVnd += explained
        totalUnexplainedOutVnd += unexplained
        totalUnexplainedOutCount += unexplainedOutCount
        if (unexplainedOutCount > 0 || unexplained > 0n) {
          campaignsWithUnexplainedOutCount += 1
        }
        totalRefundedVnd += refunded
        totalRemainingVnd += remaining
      }
    } else if (hasTotals) {
      // Non-VND row keeps currency-independent `unexplainedOutCount` & defense-in-depth clamped `percent`,
      // while omitting all `*_vnd` fields so currency sums never mix.
      explainedPercent = clampPercentValue(entry.disbursementsExplainedPercent, unexplainedOutCount)
    } else {
      unexplainedOutCount = 0
    }

    const encodedSlug = encodeURIComponent(entry.slug)

    campaigns.push({
      id: entry.id,
      slug: entry.slug,
      title: entry.title,
      type,
      status: entry.status,
      asset,
      is_vnd: isVnd,
      has_totals: hasTotals,
      goal_vnd: goalVnd,
      pledged_vnd: pledgedVnd,
      paid_vnd: paidVnd,
      other_in_vnd: otherInVnd,
      verified_inflow_vnd: verifiedInflowVnd,
      disbursed_vnd: disbursedVnd,
      explained_out_vnd: explainedOutVnd,
      unexplained_out_vnd: unexplainedOutVnd,
      unexplained_out_count: unexplainedOutCount,
      disbursements_explained_percent: explainedPercent,
      refunded_vnd: refundedVnd,
      refund_owed_vnd: refundOwedVnd,
      remaining_vnd: remainingVnd,
      supporters_count: supportersCount,
      backers_count: backersCount,
      contributors_count: supportersCount + backersCount,
      has_impact_report: Boolean(entry.hasImpactReport),
      last_statement_at: entry.lastStatementAt ?? null,
      ends_at: entry.endsAt ?? null,
      created_at: entry.createdAt ?? null,
      campaign_path: `/chien-dich/${encodedSlug}`,
      statement_path: statementHref(entry.slug, "all"),
      statement_ledger_json_path: campaignStatementLedgerJsonHref(entry.slug),
      report_path: campaignReportHref(entry.slug),
    })
  }

  const portfolioExplainedPercent = hasUnsafeSummaryLedger
    ? null
    : computeExplainedPercentBigInt(
        totalDisbursedVnd,
        totalExplainedOutVnd,
        totalUnexplainedOutCount,
        totalUnexplainedOutVnd
      )
  const truncated = Boolean(dossier.isTruncated || dossier.caveats.isTruncated)
  const profilePath = organizerProfileHref(organizer.handle)
  const encodedHandle = encodeURIComponent(organizer.handle)

  return {
    schema_version: PUBLIC_JSON_SCHEMA_VERSION,
    generated_at: normalizeGeneratedAt(options.generatedAt ?? dossier.generatedAtIso),
    source: "give.public_campaigns",
    currency: "VND",
    methodology: {
      verified_inflow_formula: VERIFIED_INFLOW_FORMULA,
      disbursements_explained_formula: DISBURSEMENTS_EXPLAINED_FORMULA,
      public_statuses: [...PUBLIC_STATUSES],
      zero_custody: true,
      pii_included: false,
    },
    limit: Math.max(1, safeNonNegativeInt(dossier.limit)),
    truncated,
    latest_statement_at: dossier.latestStatementAt ?? null,
    excluded_non_vnd_campaign_count: excludedNonVndCampaignCount,
    missing_totals_campaign_count: missingTotalsCampaignCount,
    organizer: {
      handle: organizer.handle,
      display_name: organizer.displayName,
      kind: organizer.kind,
      verification_status: organizer.verificationStatus,
      is_verified: organizer.verificationStatus === "verified",
      bio: organizer.bio?.trim() ? organizer.bio.trim() : null,
      created_at: organizer.createdAt,
      follower_count: safeNonNegativeInt(organizer.followerCount),
      profile_path: profilePath,
      report_path: `/u/${encodedHandle}/report`,
      ledger_csv_path: `/u/${encodedHandle}/ledger.csv`,
      dossier_json_path: organizerDossierJsonHref(organizer.handle),
    },
    summary: {
      public_campaign_count: publicCampaignCount,
      live_campaign_count: liveCampaignCount,
      completed_campaign_count: completedCampaignCount,
      give_campaign_count: giveCampaignCount,
      back_campaign_count: backCampaignCount,
      published_impact_report_count: publishedImpactReportCount,
      total_paid_vnd: hasUnsafeSummaryLedger ? null : totalPaidVnd.toString(),
      total_other_in_vnd: hasUnsafeSummaryLedger ? null : totalOtherInVnd.toString(),
      total_verified_inflow_vnd: hasUnsafeSummaryLedger ? null : totalVerifiedInflowVnd.toString(),
      total_disbursed_vnd: hasUnsafeSummaryLedger ? null : totalDisbursedVnd.toString(),
      total_explained_out_vnd: hasUnsafeSummaryLedger ? null : totalExplainedOutVnd.toString(),
      total_unexplained_out_vnd: hasUnsafeSummaryLedger ? null : totalUnexplainedOutVnd.toString(),
      total_unexplained_out_count: totalUnexplainedOutCount,
      campaigns_with_unexplained_out_count: campaignsWithUnexplainedOutCount,
      disbursements_explained_percent: portfolioExplainedPercent,
      total_refunded_vnd: hasUnsafeSummaryLedger ? null : totalRefundedVnd.toString(),
      total_refund_owed_vnd: hasUnsafeSummaryRefundOwed ? null : totalRefundOwedVnd.toString(),
      total_remaining_vnd: hasUnsafeSummaryLedger ? null : totalRemainingVnd.toString(),
      total_supporters_count: totalSupportersCount,
      total_backers_count: totalBackersCount,
      total_contributors_count: totalSupportersCount + totalBackersCount,
      excluded_non_vnd_campaign_count: excludedNonVndCampaignCount,
      missing_totals_campaign_count: missingTotalsCampaignCount,
    },
    caveats: {
      truncated,
      has_unexplained_out: totalUnexplainedOutCount > 0 || totalUnexplainedOutVnd > 0n || hasUnexplainedOutEvidence,
      has_excluded_non_vnd: excludedNonVndCampaignCount > 0,
      excluded_non_vnd_count: excludedNonVndCampaignCount,
      has_refund_owed: totalRefundOwedVnd > 0n || hasUnsafeSummaryRefundOwed,
      has_missing_totals: missingTotalsCampaignCount > 0,
    },
    campaigns,
  }
}
