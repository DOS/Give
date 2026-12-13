import { formatVndBigInt } from "./budget-planner"
import type { CampaignDossierModel } from "./campaign-dossier"
import { qrMatrixToSvgPath } from "./campaign-poster"
import type { CampaignStatus, CampaignType, OrganizerKind, VerificationStatus } from "./campaigns"
import { csvFilenameSlug } from "./csv"
import { SLUG_PATTERN } from "./slug"
import { encodeQrMatrix } from "./viral-sharing"

/**
 * Pure, 100% client-safe Decree 93/2021 financial accounting engine, vector
 * verification QR builder, zero-PII JSON summary exporter, and route-scoped
 * A4 print stylesheet for `/chien-dich/[slug]/bao-cao` (DOS/Give#647).
 *
 * Security, privacy & money invariants:
 * - Zero server, database, Supabase, or network imports (passes `client-boundary.test.ts`).
 * - Exact `BigInt` integer VND arithmetic (zero floating-point drift even above
 *   `Number.MAX_SAFE_INTEGER`).
 * - Strict honesty cap: `disbursementsExplainedPercent` NEVER reaches `100`
 *   while `unexplainedOutCount > 0 || unexplainedOutVnd > 0n` (capped at `99`).
 * - Multi-asset guard: surfaces `asset`, `isNonVndCampaign`, and
 *   `excludedNonVndCount` explicitly so non-VND rows are never silently mixed.
 * - Zero-PII Decree 13/2023 JSON export constructed via explicit field
 *   whitelisting (never spreads raw campaign, organizer, or statement objects).
 */

export { formatVndBigInt }

export const DECREE_93_DEFAULT_ORIGIN = "https://give.vn"
export const DECREE_93_SCHEMA_VERSION = "give.decree93.v1" as const
export const DECREE_93_MAX_SLUG_LENGTH = 80

export const DECREE_93_PRIVACY_NOTICE =
  "Tệp tổng hợp công khai này tuân thủ Nghị định 13/2023/NĐ-CP về bảo vệ dữ liệu cá nhân: không chứa họ tên, số điện thoại, email, CCCD của người ủng hộ, không chứa số tài khoản ngân hàng đầy đủ, nội dung chuyển khoản gốc hay thông tin liên hệ riêng tư của đơn vị tổ chức."

const CONTROL_CHAR_RE = /[\u0000-\u001f\u007f]/
const DECIMAL_UINT_RE = /^\d+$/
const ISO_YMD_RE = /^\d{4}-\d{2}-\d{2}$/
const VIETNAM_OFFSET_MS = 7 * 60 * 60 * 1000
const MAX_SAFE_BIGINT = BigInt(Number.MAX_SAFE_INTEGER)
const MAX_HOSTNAME_LENGTH = 253
const MAX_QR_URL_LENGTH = 2048

export type BigIntLike = bigint | number | string | null | undefined

export interface Decree93TotalsInput {
  asset?: string | null
  paid_amount: BigIntLike
  other_in_amount?: BigIntLike
  disbursed_amount: BigIntLike
  unexplained_out_amount?: BigIntLike
  unexplained_out_count?: BigIntLike
  refunded_amount?: BigIntLike
}

export interface Decree93TransparencyInput {
  matched_incoming_total?: BigIntLike
}

export interface Decree93StatementBreakdownInput {
  excludedNonVndCount?: number | null
}

export interface Decree93LedgerInput {
  totals: Decree93TotalsInput
  transparency?: Decree93TransparencyInput | null
  statementBreakdown?: Decree93StatementBreakdownInput | null
}

export interface Decree93LedgerBigInt {
  /** Total money that reached the receiving account (`donationsInVnd + otherInVnd`). */
  paidVnd: bigint
  /** Non-donation inflows clamped to `paidVnd` (top-up, bank adjustment, interest, sponsor match). */
  otherInVnd: bigint
  /** Donation/contribution pool (`paidVnd - otherInVnd`, guaranteed `>= 0n`). */
  donationsInVnd: bigint
  /** Matched incoming contributions from transparency summary, or `null` when unavailable. */
  matchedIncomingVnd: bigint | null
  /** Unmatched incoming inflows (`donationsInVnd - matchedIncomingVnd`), or `null` when unavailable. */
  unmatchedIncomingVnd: bigint | null
  /** Non-refund outgoing disbursements, net of bank-returned transfer principals and excluding own-account transfers. */
  disbursedVnd: bigint
  /** Explained portion of `disbursedVnd` (`disbursedVnd - unexplainedOutVnd`). */
  explainedOutVnd: bigint
  /** Unexplained portion of `disbursedVnd` (clamped to `disbursedVnd`). */
  unexplainedOutVnd: bigint
  /** Count of unexplained outgoing transactions. */
  unexplainedOutCount: number
  /** Total refunded to supporters/backers. */
  refundedVnd: bigint
  /** Remaining ledger balance: `max(0n, paidVnd - disbursedVnd - refundedVnd)`. */
  remainingVnd: bigint
  /** True when all accounting identities reconcile to the exact đồng. */
  isReconciled: boolean
  /** Exact `BigInt` floored share (0..100) of `paidVnd` disbursed, or `null` when `paidVnd === 0n`. */
  disbursedSharePercent: number | null
  /**
   * Exact `BigInt` floored share (0..100) of `disbursedVnd` explained, or `null` when `disbursedVnd === 0n`.
   * Honesty invariant: strictly capped at `99` whenever `unexplainedOutCount > 0 || unexplainedOutVnd > 0n`.
   */
  disbursementsExplainedPercent: number | null
  /** Normalized upper-case campaign asset code (defaults to `"VND"`). */
  asset: string
  /** True when `asset !== "VND"` so callers never silently mix non-VND amounts into VND totals. */
  isNonVndCampaign: boolean
  /** Count of outgoing statement rows skipped because `asset !== "VND"`. */
  excludedNonVndCount: number
}

export interface VerificationQrSvgData {
  /** Normalized `http:` or `https:` URL encoded inside the QR matrix. */
  url: string
  /** Run-length-encoded SVG `<path d="..." />` string for crisp print-DPI rendering. */
  path: string
  /** Square matrix dimension (including the 4-module quiet zone) for `viewBox="0 0 <size> <size>"`. */
  size: number
}

export interface Decree93VerificationUrls {
  reportUrl: string
  statementUrl: string
}

export interface Decree93VerificationQrs {
  origin: string
  report: VerificationQrSvgData
  statement: VerificationQrSvgData
}

export interface Decree93SummaryExportPayload {
  schemaVersion: typeof DECREE_93_SCHEMA_VERSION
  generatedAt: string
  campaign: {
    slug: string
    title: string
    kind: CampaignType
    status: CampaignStatus
    startsAt: string | null
    endsAt: string | null
    approvedAt: string | null
    outcomeAt: string | null
    beneficiaryName: string | null
    beneficiaryRelation: string | null
  }
  organizer: {
    displayName: string
    kind: OrganizerKind
    verificationStatus: VerificationStatus
    handle: string | null
  } | null
  accountingVnd: {
    paidVnd: string
    donationsInVnd: string
    otherInVnd: string
    matchedIncomingVnd: string | null
    unmatchedIncomingVnd: string | null
    disbursedVnd: string
    explainedOutVnd: string
    unexplainedOutVnd: string
    refundedVnd: string
    remainingVnd: string
    disbursedSharePercent: number | null
    disbursementsExplainedPercent: number | null
    unexplainedOutCount: number
    isReconciled: boolean
    asset: string
    isNonVndCampaign: boolean
    excludedNonVndCount: number
  }
  verificationUrls: Decree93VerificationUrls
  privacyNotice: string
}

function minBigInt(a: bigint, b: bigint): bigint {
  return a < b ? a : b
}

function tryParseNonNegativeBigInt(value: unknown): bigint | null {
  if (typeof value === "bigint") {
    return value >= 0n ? value : null
  }
  if (typeof value === "number") {
    return Number.isSafeInteger(value) && value >= 0 ? BigInt(value) : null
  }
  if (typeof value === "string") {
    const trimmed = value.trim()
    if (!DECIMAL_UINT_RE.test(trimmed)) return null
    return BigInt(trimmed)
  }
  return null
}

/**
 * Strictly parses a non-negative integer into `BigInt`.
 * Accepts:
 * - non-negative `bigint`
 * - non-negative safe integer `number` (`Number.isSafeInteger(v) && v >= 0`)
 * - trimmed ASCII base-10 integer string (`/^\d+$/`)
 *
 * Rejects negatives, decimals (e.g. `"12.5"`, `"0.500"`, `12.5`), `NaN`,
 * `Infinity`, scientific notation (`"1e6"`), unsafe JS integers, and non-numeric
 * inputs by returning `0n`.
 */
export function parseNonNegativeBigInt(value: unknown): bigint {
  return tryParseNonNegativeBigInt(value) ?? 0n
}

function isMalformedBigIntField(value: unknown): boolean {
  if (value === null || value === undefined) return false
  return tryParseNonNegativeBigInt(value) === null
}

function parseNonNegativeSafeCount(value: unknown): number {
  const big = parseNonNegativeBigInt(value)
  if (big > MAX_SAFE_BIGINT) return Number.MAX_SAFE_INTEGER
  return Number(big)
}

function flooredPercentBigInt(part: bigint, total: bigint): number {
  if (total <= 0n || part <= 0n) return 0
  const raw = (part * 100n) / total
  return raw > 100n ? 100 : Number(raw)
}

/**
 * Pure exact `BigInt` Decree 93 VND accounting aggregator.
 * Zero float math; preserves exact accounting identities and honesty invariants.
 */
export function computeDecree93LedgerBigInt(input: Decree93LedgerInput): Decree93LedgerBigInt {
  const { totals, transparency = null, statementBreakdown = null } = input

  const paidVnd = parseNonNegativeBigInt(totals.paid_amount)
  const rawOtherInVnd = parseNonNegativeBigInt(totals.other_in_amount)
  const otherInVnd = minBigInt(paidVnd, rawOtherInVnd)
  const donationsInVnd = paidVnd - otherInVnd

  const hasMatchedIncoming =
    transparency !== null &&
    transparency.matched_incoming_total !== null &&
    transparency.matched_incoming_total !== undefined
  const rawMatchedIncomingVnd = hasMatchedIncoming ? parseNonNegativeBigInt(transparency.matched_incoming_total) : null
  const matchedIncomingVnd = rawMatchedIncomingVnd !== null ? minBigInt(donationsInVnd, rawMatchedIncomingVnd) : null
  const unmatchedIncomingVnd = matchedIncomingVnd !== null ? donationsInVnd - matchedIncomingVnd : null

  const disbursedVnd = parseNonNegativeBigInt(totals.disbursed_amount)
  const rawUnexplainedOutVnd = parseNonNegativeBigInt(totals.unexplained_out_amount)
  const unexplainedOutVnd = minBigInt(disbursedVnd, rawUnexplainedOutVnd)
  const explainedOutVnd = disbursedVnd - unexplainedOutVnd
  const unexplainedOutCount = parseNonNegativeSafeCount(totals.unexplained_out_count)

  const refundedVnd = parseNonNegativeBigInt(totals.refunded_amount)
  const totalOutflowVnd = disbursedVnd + refundedVnd
  const remainingVnd = paidVnd > totalOutflowVnd ? paidVnd - totalOutflowVnd : 0n

  const hasMalformedInput =
    isMalformedBigIntField(totals.paid_amount) ||
    isMalformedBigIntField(totals.other_in_amount) ||
    isMalformedBigIntField(totals.disbursed_amount) ||
    isMalformedBigIntField(totals.unexplained_out_amount) ||
    isMalformedBigIntField(totals.refunded_amount) ||
    (hasMatchedIncoming && isMalformedBigIntField(transparency.matched_incoming_total))

  const isReconciled =
    !hasMalformedInput &&
    rawOtherInVnd <= paidVnd &&
    rawUnexplainedOutVnd <= disbursedVnd &&
    (rawMatchedIncomingVnd === null || rawMatchedIncomingVnd <= donationsInVnd) &&
    disbursedVnd + refundedVnd + remainingVnd === paidVnd &&
    donationsInVnd + otherInVnd === paidVnd &&
    explainedOutVnd + unexplainedOutVnd === disbursedVnd &&
    (matchedIncomingVnd === null || matchedIncomingVnd + (unmatchedIncomingVnd ?? 0n) + otherInVnd === paidVnd)

  const disbursedSharePercent = paidVnd === 0n ? null : flooredPercentBigInt(disbursedVnd, paidVnd)

  let disbursementsExplainedPercent: number | null = null
  if (disbursedVnd > 0n) {
    const rawExplained = flooredPercentBigInt(explainedOutVnd, disbursedVnd)
    disbursementsExplainedPercent =
      unexplainedOutCount > 0 || unexplainedOutVnd > 0n ? Math.min(99, rawExplained) : rawExplained
  }

  const normalizedAsset =
    typeof totals.asset === "string" && totals.asset.trim() !== "" ? totals.asset.trim().toUpperCase() : "VND"
  const isNonVndCampaign = normalizedAsset !== "VND"
  const excludedNonVndCount = parseNonNegativeSafeCount(statementBreakdown?.excludedNonVndCount)

  return {
    paidVnd,
    otherInVnd,
    donationsInVnd,
    matchedIncomingVnd,
    unmatchedIncomingVnd,
    disbursedVnd,
    explainedOutVnd,
    unexplainedOutVnd,
    unexplainedOutCount,
    refundedVnd,
    remainingVnd,
    isReconciled,
    disbursedSharePercent,
    disbursementsExplainedPercent,
    asset: normalizedAsset,
    isNonVndCampaign,
    excludedNonVndCount,
  }
}

/**
 * Validates and normalizes an `http:` / `https:` origin via `URL.origin`
 * (stripping any path, query, or hash), falling back to `https://give.vn` for
 * invalid protocols, embedded userinfo credentials, control characters,
 * oversized hostnames, or malformed inputs.
 */
export function sanitizeDecree93Origin(origin?: string | null): string {
  if (typeof origin !== "string" || CONTROL_CHAR_RE.test(origin)) return DECREE_93_DEFAULT_ORIGIN
  const trimmed = origin.trim()
  if (trimmed === "") return DECREE_93_DEFAULT_ORIGIN
  try {
    const parsed = new URL(trimmed)
    if (
      (parsed.protocol !== "https:" && parsed.protocol !== "http:") ||
      parsed.username !== "" ||
      parsed.password !== "" ||
      !parsed.hostname ||
      parsed.hostname.length > MAX_HOSTNAME_LENGTH ||
      parsed.origin === "null"
    ) {
      return DECREE_93_DEFAULT_ORIGIN
    }
    return parsed.origin
  } catch {
    return DECREE_93_DEFAULT_ORIGIN
  }
}

/**
 * Validates a strict `http:` / `https:` URL (rejecting `javascript:`, `data:`,
 * embedded userinfo credentials, control characters, oversized hostnames/URLs,
 * and malformed URLs) and returns a deterministic vector SVG QR descriptor
 * (`{ url, path, size }`), or `null` when invalid or unencodable.
 */
export function buildVerificationQrSvgData(url: string): VerificationQrSvgData | null {
  if (typeof url !== "string" || CONTROL_CHAR_RE.test(url)) return null
  const trimmed = url.trim()
  if (trimmed === "") return null

  let parsed: URL
  try {
    parsed = new URL(trimmed)
  } catch {
    return null
  }

  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return null
  if (parsed.username !== "" || parsed.password !== "") return null
  if (!parsed.hostname || parsed.hostname.length > MAX_HOSTNAME_LENGTH || parsed.origin === "null") return null

  const normalizedUrl = parsed.toString()
  if (normalizedUrl.length > MAX_QR_URL_LENGTH) return null

  try {
    const matrix = encodeQrMatrix(normalizedUrl)
    const path = qrMatrixToSvgPath(matrix)
    if (!path || matrix.size <= 0) return null

    return {
      url: normalizedUrl,
      path,
      size: matrix.size,
    }
  } catch {
    return null
  }
}

/**
 * Builds deterministic vector SVG QR descriptors for a campaign's Decree 93
 * public report (`/chien-dich/<slug>/bao-cao`) and public statement
 * (`/chien-dich/<slug>/sao-ke`).
 *
 * Returns `null` when `slug` fails `SLUG_PATTERN` or exceeds 80 characters.
 */
export function buildDecree93VerificationQrs(
  origin: string | null | undefined,
  slug: string
): Decree93VerificationQrs | null {
  if (typeof slug !== "string" || slug.length === 0 || slug.length > DECREE_93_MAX_SLUG_LENGTH) {
    return null
  }
  if (!SLUG_PATTERN.test(slug)) {
    return null
  }

  const safeOrigin = sanitizeDecree93Origin(origin)
  const encodedSlug = encodeURIComponent(slug)
  const report = buildVerificationQrSvgData(`${safeOrigin}/chien-dich/${encodedSlug}/bao-cao`)
  const statement = buildVerificationQrSvgData(`${safeOrigin}/chien-dich/${encodedSlug}/sao-ke`)
  if (!report || !statement) return null

  return {
    origin: safeOrigin,
    report,
    statement,
  }
}

/**
 * Builds a deterministic, pretty-printed, zero-PII Decree 13/2023-compliant
 * JSON summary of a public Decree 93 campaign report.
 *
 * All `BigInt` VND fields serialize as exact base-10 digit strings. Only
 * explicitly whitelisted public fields are included (never `organizer_id`,
 * `review_note`, `legal_name`, `phone`, `email`, raw bank account numbers,
 * internal IDs, or donor PII).
 */
export function buildDecree93SummaryExportJson(
  dossier: Pick<
    CampaignDossierModel,
    | "slug"
    | "title"
    | "type"
    | "status"
    | "startsAtText"
    | "endsAtText"
    | "approvedAtText"
    | "outcomeAtText"
    | "beneficiaryName"
    | "beneficiaryRelation"
    | "generatedAtIso"
    | "organizer"
    | "links"
  >,
  bigIntLedger: Decree93LedgerBigInt,
  verificationUrls?: Partial<Decree93VerificationUrls>
): string {
  const payload: Decree93SummaryExportPayload = {
    schemaVersion: DECREE_93_SCHEMA_VERSION,
    generatedAt: dossier.generatedAtIso,
    campaign: {
      slug: dossier.slug,
      title: dossier.title,
      kind: dossier.type,
      status: dossier.status,
      startsAt: dossier.startsAtText,
      endsAt: dossier.endsAtText,
      approvedAt: dossier.approvedAtText,
      outcomeAt: dossier.outcomeAtText,
      beneficiaryName: dossier.beneficiaryName,
      beneficiaryRelation: dossier.beneficiaryRelation,
    },
    organizer: dossier.organizer
      ? {
          displayName: dossier.organizer.displayName,
          kind: dossier.organizer.kind,
          verificationStatus: dossier.organizer.verificationStatus,
          handle: dossier.organizer.handle,
        }
      : null,
    accountingVnd: {
      paidVnd: bigIntLedger.paidVnd.toString(),
      donationsInVnd: bigIntLedger.donationsInVnd.toString(),
      otherInVnd: bigIntLedger.otherInVnd.toString(),
      matchedIncomingVnd: bigIntLedger.matchedIncomingVnd !== null ? bigIntLedger.matchedIncomingVnd.toString() : null,
      unmatchedIncomingVnd:
        bigIntLedger.unmatchedIncomingVnd !== null ? bigIntLedger.unmatchedIncomingVnd.toString() : null,
      disbursedVnd: bigIntLedger.disbursedVnd.toString(),
      explainedOutVnd: bigIntLedger.explainedOutVnd.toString(),
      unexplainedOutVnd: bigIntLedger.unexplainedOutVnd.toString(),
      refundedVnd: bigIntLedger.refundedVnd.toString(),
      remainingVnd: bigIntLedger.remainingVnd.toString(),
      disbursedSharePercent: bigIntLedger.disbursedSharePercent,
      disbursementsExplainedPercent: bigIntLedger.disbursementsExplainedPercent,
      unexplainedOutCount: bigIntLedger.unexplainedOutCount,
      isReconciled: bigIntLedger.isReconciled,
      asset: bigIntLedger.asset,
      isNonVndCampaign: bigIntLedger.isNonVndCampaign,
      excludedNonVndCount: bigIntLedger.excludedNonVndCount,
    },
    verificationUrls: {
      reportUrl: verificationUrls?.reportUrl ?? dossier.links.reportUrl,
      statementUrl: verificationUrls?.statementUrl ?? dossier.links.statementUrl,
    },
    privacyNotice: DECREE_93_PRIVACY_NOTICE,
  }

  return JSON.stringify(payload, null, 2)
}

function formatVietnamDateYmd(iso: string): string {
  const ms = Date.parse(iso)
  if (!Number.isFinite(ms)) return "unknown-date"
  const shifted = new Date(ms + VIETNAM_OFFSET_MS)
  if (!Number.isFinite(shifted.getTime())) return "unknown-date"
  const ymd = shifted.toISOString().slice(0, 10)
  return ISO_YMD_RE.test(ymd) ? ymd : "unknown-date"
}

/**
 * Generates a filesystem-safe ASCII filename in Vietnam time (`+07:00`), e.g.
 * `bao-cao-nd93-xay-truong-ban-may-2026-12-13.json`.
 */
export function decree93ReportFilename(slug: string, generatedAtIso: string): string {
  const safeSlug = csvFilenameSlug(slug, "chien-dich")
  const datePart = formatVietnamDateYmd(generatedAtIso)
  return `bao-cao-nd93-${safeSlug}-${datePart}.json`
}

/**
 * Route-scoped A4 portrait print stylesheet for `/chien-dich/[slug]/bao-cao`.
 * Forces crisp dark-on-white ink, repeating table headers/footers, row and
 * keep-together page-break protection, and unclipped multi-page sections.
 */
export const DECREE_93_A4_PRINT_CSS = [
  "@page { size: A4 portrait; margin: 14mm 12mm 16mm 12mm; }",
  "@media print {",
  "  .decree93-report-root {",
  "    background: #ffffff !important;",
  "    color: #111318 !important;",
  "    -webkit-print-color-adjust: exact;",
  "    print-color-adjust: exact;",
  "  }",
  "  .decree93-report-root thead {",
  "    display: table-header-group;",
  "  }",
  "  .decree93-report-root tfoot {",
  "    display: table-footer-group;",
  "  }",
  "  .decree93-report-root tr {",
  "    break-inside: avoid;",
  "    page-break-inside: avoid;",
  "  }",
  "  .decree93-report-root h2,",
  "  .decree93-report-root h3 {",
  "    break-after: avoid;",
  "    page-break-after: avoid;",
  "  }",
  "  .decree93-report-root .decree93-keep-together {",
  "    break-inside: avoid;",
  "    page-break-inside: avoid;",
  "  }",
  "  .decree93-report-root .decree93-section {",
  "    break-inside: auto;",
  "    page-break-inside: auto;",
  "    overflow: visible !important;",
  "    content-visibility: visible !important;",
  "  }",
  "  .decree93-report-root .overflow-x-auto,",
  "  .decree93-report-root .decree93-table-wrap {",
  "    overflow: visible !important;",
  "  }",
  "}",
].join("\n")
