import { buildCsv, csvFilenameSlug } from "@/lib/csv"
import { buildVerificationQrSvgData, type VerificationQrSvgData } from "@/lib/decree-93-report"
import { formatDateTime } from "@/lib/format"

import { isSafeStandaloneGvDemoCode, maskStatementDescription } from "./privacy-masker"
import { isValidReferenceCode } from "./reconciliation-matcher"
import type { BalanceOrder, BalanceStatus, DetectionMethod, ParsedStatementRow, StatementCheckResult } from "./types"

/**
 * Pure, 100% browser-local Decree 13 PII-redacted CSV serializer, Web Crypto
 * SHA-256 file fingerprinter, and Decree 93/13 A4 reconciliation print report
 * model builder for `/kiem-tra-sao-ke` (DOS/Give#797).
 *
 * Hard privacy & security invariants:
 * - Zero server, database, Supabase, or network imports.
 * - `buildRedactedStatementCsv` ALWAYS serializes `row.maskedDescription` and
 *   `row.counterpartyAccountMasked` — NEVER `row.rawDescription`,
 *   `row.counterpartyAccountRaw`, `row.counterpartyName`, or `result.fileName`,
 *   even when the user temporarily toggles raw preview on their own screen.
 * - Reuses `buildCsv` and `csvFilenameSlug` from `@/lib/csv` for UTF-8 BOM
 *   Vietnamese Excel compatibility and DDE/formula injection neutralization
 *   (`=`, `+`, `-`, `@`, `\t`, `\r`).
 */

export const STATEMENT_CHECKER_CANONICAL_URL = "https://give.vn/kiem-tra-sao-ke"
export const MAX_PRINT_DISCREPANCY_ROWS = 20

export const REDACTED_STATEMENT_CSV_HEADERS = [
  "Ngày giao dịch",
  "Loại",
  "Số tiền VND",
  "Số dư sau GD",
  "Mã đối chiếu GV",
  "Nội dung đã che dữ liệu cá nhân",
  "Tài khoản đối ứng đã che",
] as const

const EMAIL_RE = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi
const SAFE_CONTROL_CHAR_RE = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]+/g
const SHA256_HEX_RE = /^[a-f0-9]{64}$/i
const CHECKSUM_GV_CODE_SHAPE_RE = /^GV[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{7}$/

const DATE_TOKEN_RE_PART =
  "(?:(?<![\\d/])(\\d{1,4})/(\\d{1,2})/(\\d{1,4})(?![\\d/])|(?<![\\d-])(\\d{1,4})-(\\d{1,2})-(\\d{1,4})(?![\\d-])|(?<![\\d.])(\\d{1,4})\\.(\\d{1,2})\\.(\\d{1,4})(?![\\d.]))"
const NEXT_DATE_LOOKAHEAD_PART = "\\d{1,4}[/.-]\\d{1,2}[/.-]\\d{1,4}(?![\\d/.-])"
const TIME_STOP_CHARS = "\\s,;)\"'\\]\\u2013\\u2014"
const TIME_CLOCK_RE_PART = "(?:[Tt]|\\s{1,16})(\\d{1,2}):(\\d{2})(?::(\\d{2}))?(\\.\\d*)?(?:[ \\t]{0,4}([AP]M))?"
const TIME_ZONE_TAIL_RE_PART = `((?:-(?!${NEXT_DATE_LOOKAHEAD_PART})|[^${TIME_STOP_CHARS}\\-])[^${TIME_STOP_CHARS}]*|[ \\t]{1,4}(?:\\+[^${TIME_STOP_CHARS}]*|-(?!${NEXT_DATE_LOOKAHEAD_PART})(?:[^${TIME_STOP_CHARS}]|$)[^${TIME_STOP_CHARS}]*))?`
const MALFORMED_DATE_GLUED_TAIL_RE_PART = `([TtZ+][^${TIME_STOP_CHARS}]*)`
const STATEMENT_DATE_SINGLE_PASS_RE = new RegExp(
  `${DATE_TOKEN_RE_PART}(?:${TIME_CLOCK_RE_PART}${TIME_ZONE_TAIL_RE_PART}|${MALFORMED_DATE_GLUED_TAIL_RE_PART})?`,
  "gi"
)

const vietnamDatePartsFormatter = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Asia/Ho_Chi_Minh",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
})

export type AllowedExportFileKind = "pdf" | "csv" | "tsv" | "xlsx" | "other"

export interface BuildRedactedStatementCsvOptions {
  /** Optional reference date for the `YYYY-MM-DD` filename stamp (Vietnam GMT+7). Defaults to `new Date()`. */
  now?: Date
  /** Optional row slice to serialize (defaults to `result.rows`). PII redaction is unconditional. */
  rows?: readonly ParsedStatementRow[]
  /**
   * Strict Zero-Memo mode (DOS/Give#807): when `true`, replaces free-text bank
   * memos with canonical `[Đã ẩn lời nhắn — Mã đối soát: GV...]` or `[Đã ẩn lời nhắn tự do]`.
   */
  zeroMemo?: boolean
}

export interface RedactedStatementCsvExport {
  csv: string
  filename: string
  rowCount: number
}

export interface PrintBalanceDiscrepancyRow {
  rowNumber: number
  dateText: string
  expectedVnd: number
  actualVnd: number
  deltaVnd: number
}

export interface ReconciliationPrintMeta {
  /** Lowercase 64-char SHA-256 digest of the original local file bytes, or `null` when unavailable/sample. */
  sha256Hex?: string | null
  /**
   * Snapshot timestamp formatted in Vietnam time (`Asia/Ho_Chi_Minh`, GMT+7).
   * Pass `null` during initial SSR before client hydration to avoid clock drift;
   * defaults to `new Date()` when omitted (`undefined`).
   */
  printedAt?: Date | null
  /** Optional allowlisted local file extension enum (never a raw local filename). */
  fileKind?: AllowedExportFileKind | null
  /** Distinguishes direct clipboard paste from a local file upload on print certificates. */
  inputOrigin?: "file" | "paste"
  /** Optional fallback statement period label for built-in sample presets. */
  samplePeriodLabel?: string | null
  /** Optional canonical verification URL override (must be valid `http:` or `https:`). */
  verificationUrl?: string | null
}

export interface ReconciliationPrintModel {
  reportTitle: string
  bankName: string
  bankBin: string | null
  bankDisplay: string
  detectionMethodLabel: string
  periodLabel: string
  sourceKind: StatementCheckResult["sourceKind"]
  sourceSummaryLabel: string
  totalRows: number
  inboundCount: number
  outboundCount: number
  totalInboundVnd: number
  totalOutboundVnd: number
  matchedGvCount: number
  matchedGvVnd: number
  unmatchedInboundCount: number
  unmatchedInboundVnd: number
  balanceStatus: BalanceStatus
  balanceVerdictLabel: string
  balanceVerdictDetail: string
  discrepancies: readonly PrintBalanceDiscrepancyRow[]
  totalDiscrepancyCount: number
  omittedDiscrepancyCount: number
  sha256Hex: string | null
  sha256Display: string
  piiRedactedItemsCount: number
  piiRedactedRowsCount: number
  piiSummaryText: string
  truncationNotes: readonly string[]
  printedAtText: string
  printedAtIso?: string
  verificationUrl: string
  verificationQr: VerificationQrSvgData | null
}

/**
 * Computes a lowercase 64-character SHA-256 hex fingerprint 100% locally in
 * browser memory via `crypto.subtle.digest("SHA-256", buffer)`.
 *
 * Gracefully returns `null` (never throws) when Web Crypto is unavailable
 * (e.g. non-secure context or older restricted WebView) or if hashing fails.
 */
export async function computeFileSha256Hex(buffer: ArrayBuffer | Uint8Array): Promise<string | null> {
  const subtle = globalThis.crypto?.subtle
  if (!subtle || typeof subtle.digest !== "function") {
    return null
  }

  try {
    let source: ArrayBuffer | Uint8Array<ArrayBuffer>
    if (buffer instanceof ArrayBuffer) {
      source = buffer
    } else if (buffer instanceof Uint8Array) {
      if (buffer.buffer instanceof ArrayBuffer) {
        source =
          buffer.byteOffset === 0 && buffer.byteLength === buffer.buffer.byteLength
            ? buffer.buffer
            : new Uint8Array(buffer.buffer, buffer.byteOffset, buffer.byteLength)
      } else {
        const copy = new Uint8Array(buffer.byteLength)
        copy.set(buffer)
        source = copy
      }
    } else if (Object.prototype.toString.call(buffer) === "[object ArrayBuffer]") {
      source = buffer as ArrayBuffer
    } else {
      return null
    }

    const digestBuffer = await subtle.digest("SHA-256", source)
    const digestBytes = new Uint8Array(digestBuffer)
    if (digestBytes.byteLength !== 32) return null

    let hex = ""
    for (let i = 0; i < digestBytes.byteLength; i += 1) {
      hex += digestBytes[i].toString(16).padStart(2, "0")
    }
    return hex
  } catch {
    return null
  }
}

/**
 * Defense-in-depth Decree 13 text scrubber for exported cells and print labels.
 * Preserves leading `\t` / `\r` / `=` / `+` / `-` / `@` triggers so `buildCsv`
 * always neutralizes spreadsheet formulas cleanly.
 */
export function scrubDecree13ExportText(input: string | null | undefined): string {
  if (typeof input !== "string" || input.length === 0) return ""
  const withoutUnsafeControls = input.replace(SAFE_CONTROL_CHAR_RE, " ")
  const masked = maskStatementDescription(withoutUnsafeControls).masked
  return masked.replace(EMAIL_RE, "[đã ẩn email]")
}

function sanitizeMaskedAccountCell(rawMasked: string | null | undefined): string {
  if (typeof rawMasked !== "string") return ""
  const trimmed = rawMasked.trim()
  if (!trimmed) return ""
  if (/^\*{4,}\d{0,4}$/.test(trimmed)) return trimmed
  if (/^DEMO-[A-Z0-9-]{1,24}$/i.test(trimmed)) return trimmed

  const digitsOnly = trimmed.replace(/\D/g, "")
  if (digitsOnly.length >= 6) {
    return `****${digitsOnly.slice(-4)}`
  }
  if (digitsOnly.length >= 4) {
    return `****${digitsOnly.slice(-2)}`
  }
  if (digitsOnly.length > 0) {
    return "****"
  }
  return ""
}

function formatVietnamDateSlug(date: Date | undefined): string {
  const validDate = date instanceof Date && Number.isFinite(date.getTime()) ? date : new Date()
  const parts = vietnamDatePartsFormatter.formatToParts(validDate)
  const year = parts.find((p) => p.type === "year")?.value ?? "2026"
  const month = parts.find((p) => p.type === "month")?.value ?? "01"
  const day = parts.find((p) => p.type === "day")?.value ?? "01"
  return `${year}-${month}-${day}`
}

function buildSafeBankFilenameSlug(result: StatementCheckResult): string {
  if (result.layout.bankId === "generic") {
    return "ngan-hang"
  }
  const rawLabel = result.layout.bankName || String(result.layout.bankId || "")
  const scrubbed = scrubDecree13ExportText(rawLabel).replace(/\d{3,}/g, "")
  return csvFilenameSlug(scrubbed, "ngan-hang")
}

function extractSafeGvCodeCell(row: ParsedStatementRow, strictChecksumOnly: boolean): string {
  const candidates =
    Array.isArray(row.gvCodes) && row.gvCodes.length > 0 ? row.gvCodes : row.primaryGvCode ? [row.primaryGvCode] : []
  const validCodes: string[] = []
  for (const raw of candidates) {
    if (typeof raw !== "string") continue
    const trimmed = raw.trim().toUpperCase()
    const isChecksumGv = CHECKSUM_GV_CODE_SHAPE_RE.test(trimmed) && isValidReferenceCode(trimmed)
    const isAllowedDemoGv = !strictChecksumOnly && isSafeStandaloneGvDemoCode(trimmed)
    if ((isChecksumGv || isAllowedDemoGv) && !validCodes.includes(trimmed)) {
      validCodes.push(trimmed)
    }
  }
  return validCodes.join(" ")
}

export const STATEMENT_PERIOD_FALLBACK_LABEL = "Chưa xác định kỳ ngày giao dịch"
export const ZERO_MEMO_UNMATCHED_LABEL = "[Đã ẩn lời nhắn tự do]"

export function formatZeroMemoDescription(safeGvCodes: string): string {
  const trimmed = safeGvCodes.trim()
  return trimmed ? `[Đã ẩn lời nhắn — Mã đối soát: ${trimmed}]` : ZERO_MEMO_UNMATCHED_LABEL
}

function toRedactedStatementCsvRow(
  row: ParsedStatementRow,
  zeroMemo: boolean,
  strictChecksumOnly: boolean
): [string, string, number, number | string, string, string, string] {
  const dateCell = formatCanonicalStatementDate(row.dateText)
  const directionCell = row.direction === "in" ? "Tiền vào" : "Tiền ra"
  const amountCell = Number.isFinite(row.amountVnd) ? Math.max(0, Math.trunc(row.amountVnd)) : 0
  const balanceCell = row.balanceVnd !== null && Number.isFinite(row.balanceVnd) ? Math.trunc(row.balanceVnd) : ""
  const gvCodeCell = extractSafeGvCodeCell(row, strictChecksumOnly)
  const rawMaskedDesc = typeof row.maskedDescription === "string" ? row.maskedDescription : ""
  const descriptionCell = zeroMemo ? formatZeroMemoDescription(gvCodeCell) : scrubDecree13ExportText(rawMaskedDesc)
  const accountCell = sanitizeMaskedAccountCell(row.counterpartyAccountMasked)

  return [dateCell, directionCell, amountCell, balanceCell, gvCodeCell, descriptionCell, accountCell]
}

/**
 * Serializes a reconciled statement into a UTF-8 BOM RFC-4180 CSV with strict
 * Decree 13/2023 PII redaction and Excel formula neutralization (`@/lib/csv`).
 *
 * CRITICAL INVARIANT: Never reads `row.rawDescription`, `row.counterpartyAccountRaw`,
 * `row.counterpartyName`, or `result.fileName`, and formats `Ngày giao dịch` strictly
 * from parsed canonical `DD/MM/YYYY` (with optional `HH:mm(:ss)`), falling back to `"—"`.
 */
export function buildRedactedStatementCsv(
  result: StatementCheckResult,
  options: BuildRedactedStatementCsvOptions = {}
): RedactedStatementCsvExport {
  const sourceRows = options.rows ?? result.rows
  const zeroMemo = options.zeroMemo === true
  const strictChecksumOnly = result.sourceKind !== "sample"
  const csv = buildCsv(
    [
      REDACTED_STATEMENT_CSV_HEADERS,
      ...sourceRows.map((row) => toRedactedStatementCsvRow(row, zeroMemo, strictChecksumOnly)),
    ],
    {
      bom: true,
      newline: "\r\n",
    }
  )

  const prefix = result.sourceKind === "sample" ? "sao-ke-mau-da-che-pii" : "sao-ke-da-che-pii"
  const bankSlug = buildSafeBankFilenameSlug(result)
  const dateSlug = formatVietnamDateSlug(options.now)
  const filename = `${prefix}-${bankSlug}-${dateSlug}.csv`

  return {
    csv,
    filename,
    rowCount: sourceRows.length,
  }
}

export interface ParsedCanonicalStatementDate {
  sortKey: string
  dateDisplay: string
  dateTimeDisplay: string
}

function isValidCalendarDate(year: number, month: number, day: number): boolean {
  if (year < 1990 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) {
    return false
  }
  const probe = new Date(Date.UTC(year, month - 1, day))
  return probe.getUTCFullYear() === year && probe.getUTCMonth() === month - 1 && probe.getUTCDate() === day
}

interface ParsedCanonicalClockParts {
  hour24: number
  minute: number
  second?: number
}

function parseCanonicalClockParts(
  hourRaw: string,
  minuteRaw: string,
  secondRaw: string | undefined,
  meridiemRaw: string | undefined
): ParsedCanonicalClockParts | null {
  let hour24 = Number(hourRaw)
  const minute = Number(minuteRaw)
  const second = secondRaw !== undefined ? Number(secondRaw) : undefined

  if (!Number.isInteger(hour24) || !Number.isInteger(minute) || minute < 0 || minute > 59) {
    return null
  }
  if (second !== undefined && (!Number.isInteger(second) || second < 0 || second > 59)) {
    return null
  }

  if (meridiemRaw) {
    if (hour24 < 1 || hour24 > 12) return null
    const upper = meridiemRaw.toUpperCase()
    if (upper === "PM" && hour24 < 12) hour24 += 12
    if (upper === "AM" && hour24 === 12) hour24 = 0
  } else if (hour24 < 0 || hour24 > 23) {
    return null
  }

  return { hour24, minute, second }
}

function parseIsoUtcOffsetMinutes(tzRaw: string): number | null {
  const trimmed = tzRaw.trim()
  if (trimmed.toUpperCase() === "Z") return 0
  const match = /^([+-])(\d{2})(?::?(\d{2}))?$/.exec(trimmed)
  if (!match) return null
  const sign = match[1] === "-" ? -1 : 1
  const hh = Number(match[2])
  const mm = match[3] !== undefined ? Number(match[3]) : 0
  if (!Number.isInteger(hh) || !Number.isInteger(mm) || hh > 14 || mm > 59 || (hh === 14 && mm > 0)) {
    return null
  }
  return sign * (hh * 60 + mm)
}

function formatClockText(hour24: number, minute: number, second: number | undefined): string {
  const hh = String(hour24).padStart(2, "0")
  const mm = String(minute).padStart(2, "0")
  if (second !== undefined) {
    return `${hh}:${mm}:${String(second).padStart(2, "0")}`
  }
  return `${hh}:${mm}`
}

function buildCanonicalDateEntry(
  year: number,
  month: number,
  day: number,
  hourRaw: string | undefined,
  minuteRaw: string | undefined,
  secondRaw: string | undefined,
  meridiemRaw: string | undefined,
  tzRaw: string | undefined
): ParsedCanonicalStatementDate | null {
  if (!isValidCalendarDate(year, month, day)) return null

  if (hourRaw === undefined || minuteRaw === undefined) {
    if (tzRaw !== undefined) return null
    const dd = String(day).padStart(2, "0")
    const mm = String(month).padStart(2, "0")
    const yyyy = String(year)
    const dateDisplay = `${dd}/${mm}/${yyyy}`
    return {
      sortKey: `${yyyy}-${mm}-${dd}`,
      dateDisplay,
      dateTimeDisplay: dateDisplay,
    }
  }

  if (meridiemRaw && tzRaw) return null
  const clock = parseCanonicalClockParts(hourRaw, minuteRaw, secondRaw, meridiemRaw)
  if (!clock) return null

  let finalYear = year
  let finalMonth = month
  let finalDay = day
  let finalHour = clock.hour24
  let finalMinute = clock.minute
  let finalSecond = clock.second

  if (tzRaw) {
    const offsetMinutes = parseIsoUtcOffsetMinutes(tzRaw)
    if (offsetMinutes === null) return null
    const utcMs = Date.UTC(year, month - 1, day, clock.hour24, clock.minute, clock.second ?? 0)
    const vnDate = new Date(utcMs + (420 - offsetMinutes) * 60_000)
    finalYear = vnDate.getUTCFullYear()
    finalMonth = vnDate.getUTCMonth() + 1
    finalDay = vnDate.getUTCDate()
    finalHour = vnDate.getUTCHours()
    finalMinute = vnDate.getUTCMinutes()
    if (clock.second !== undefined) {
      finalSecond = vnDate.getUTCSeconds()
    }
  }

  const dd = String(finalDay).padStart(2, "0")
  const mm = String(finalMonth).padStart(2, "0")
  const yyyy = String(finalYear)
  const dateDisplay = `${dd}/${mm}/${yyyy}`
  const timePart = formatClockText(finalHour, finalMinute, finalSecond)

  return {
    sortKey: `${yyyy}-${mm}-${dd}`,
    dateDisplay,
    dateTimeDisplay: `${dateDisplay} ${timePart}`,
  }
}

function classifyDateParts(p1: string, p2: string, p3: string): { year: number; month: number; day: number } | null {
  if (p3.length === 4 && p1.length <= 2 && p2.length <= 2) {
    return { day: Number(p1), month: Number(p2), year: Number(p3) }
  }
  if (p1.length === 4 && p2.length <= 2 && p3.length <= 2) {
    return { year: Number(p1), month: Number(p2), day: Number(p3) }
  }
  if (p3.length === 2 && p1.length <= 2 && p2.length <= 2) {
    const yy = Number(p3)
    return {
      day: Number(p1),
      month: Number(p2),
      year: yy >= 90 ? 1900 + yy : 2000 + yy,
    }
  }
  return null
}

function matchToCanonicalDateEntry(match: RegExpExecArray): ParsedCanonicalStatementDate | null {
  if (match[16] !== undefined) return null
  const fractionRaw = match[13]
  if (fractionRaw !== undefined && fractionRaw.length < 2) return null

  const p1 = match[1] ?? match[4] ?? match[7]
  const p2 = match[2] ?? match[5] ?? match[8]
  const p3 = match[3] ?? match[6] ?? match[9]
  if (!p1 || !p2 || !p3) return null

  const ymd = classifyDateParts(p1, p2, p3)
  if (!ymd) return null

  return buildCanonicalDateEntry(ymd.year, ymd.month, ymd.day, match[10], match[11], match[12], match[14], match[15])
}

export function extractCanonicalStatementDates(input: string): ParsedCanonicalStatementDate[] {
  const trimmed = input.trim()
  if (!trimmed) return []

  const collected: ParsedCanonicalStatementDate[] = []
  STATEMENT_DATE_SINGLE_PASS_RE.lastIndex = 0
  let match: RegExpExecArray | null
  while ((match = STATEMENT_DATE_SINGLE_PASS_RE.exec(trimmed)) !== null) {
    const entry = matchToCanonicalDateEntry(match)
    if (entry) {
      collected.push(entry)
    }
  }
  return collected
}

export function parseFirstCanonicalStatementDate(
  dateText: string | null | undefined
): ParsedCanonicalStatementDate | null {
  if (typeof dateText !== "string") return null
  const trimmed = dateText.trim()
  if (!trimmed) return null

  STATEMENT_DATE_SINGLE_PASS_RE.lastIndex = 0
  let match: RegExpExecArray | null
  while ((match = STATEMENT_DATE_SINGLE_PASS_RE.exec(trimmed)) !== null) {
    const entry = matchToCanonicalDateEntry(match)
    if (entry) {
      return entry
    }
  }
  return null
}

/**
 * Formats a statement row's raw date cell strictly into canonical `DD/MM/YYYY`
 * (with optional `HH:mm` or `HH:mm:ss`), falling back to `"—"` when no valid
 * calendar date can be parsed so mis-mapped free-text/name columns never leak.
 */
export function formatCanonicalStatementDate(dateText: string | null | undefined): string {
  const first = parseFirstCanonicalStatementDate(dateText)
  return first ? first.dateTimeDisplay : "—"
}

export function computeStatementPeriod(
  parsedRowDates: Iterable<ParsedCanonicalStatementDate | null | undefined>,
  fallbackPeriodLabel?: string | null
): string {
  let minDay: ParsedCanonicalStatementDate | null = null
  let maxDay: ParsedCanonicalStatementDate | null = null

  for (const parsed of parsedRowDates) {
    if (!parsed) continue
    if (!minDay || parsed.sortKey < minDay.sortKey) minDay = parsed
    if (!maxDay || parsed.sortKey > maxDay.sortKey) maxDay = parsed
  }

  if (minDay && maxDay) {
    return minDay.sortKey === maxDay.sortKey ? minDay.dateDisplay : `${minDay.dateDisplay} – ${maxDay.dateDisplay}`
  }

  if (typeof fallbackPeriodLabel === "string" && fallbackPeriodLabel.trim() !== "") {
    const fallbackMatches = extractCanonicalStatementDates(fallbackPeriodLabel)
    for (const parsed of fallbackMatches) {
      if (!minDay || parsed.sortKey < minDay.sortKey) minDay = parsed
      if (!maxDay || parsed.sortKey > maxDay.sortKey) maxDay = parsed
    }
    if (minDay && maxDay) {
      return minDay.sortKey === maxDay.sortKey ? minDay.dateDisplay : `${minDay.dateDisplay} – ${maxDay.dateDisplay}`
    }
  }

  return STATEMENT_PERIOD_FALLBACK_LABEL
}

export function deriveStatementPeriodLabel(
  rows: readonly ParsedStatementRow[],
  fallbackPeriodLabel?: string | null
): string {
  return computeStatementPeriod(
    rows.map((row) => parseFirstCanonicalStatementDate(row.dateText)),
    fallbackPeriodLabel
  )
}

function formatDetectionMethodVi(result: StatementCheckResult): string {
  const method: DetectionMethod =
    result.layout.detectionMethod ?? (result.layout.bankId === "generic" ? "header-generic" : "dedicated")
  switch (method) {
    case "dedicated":
      return "Mẫu chuẩn ngân hàng"
    case "content-math":
      return "Suy luận cấu trúc cột bằng toán học chính xác tuyệt đối"
    case "ai-override":
      return "AI hỗ trợ nhận diện cột · Đối soát toán học cục bộ"
    case "header-generic":
      return "Nhận diện tiêu đề cột chuẩn"
  }
}

function formatBalanceOrderVi(order: BalanceOrder): string {
  switch (order) {
    case "oldest_first":
      return "thứ tự cũ đến mới"
    case "newest_first":
      return "thứ tự mới đến cũ"
    case "unknown":
      return "chuỗi giao dịch"
  }
}

function formatFileKindVi(kind?: AllowedExportFileKind | null): string {
  switch (kind) {
    case "pdf":
      return "PDF gốc kỹ thuật số"
    case "xlsx":
      return "Excel (.xlsx)"
    case "csv":
      return "CSV"
    case "tsv":
      return "TSV"
    default:
      return "tệp sao kê"
  }
}

function buildSourceSummaryLabel(
  result: StatementCheckResult,
  fileKind?: AllowedExportFileKind | null,
  inputOrigin?: "file" | "paste"
): string {
  if (result.sourceKind === "sample") {
    const safeSource = scrubDecree13ExportText(result.sourceLabel).trim()
    return safeSource ? `Dữ liệu mẫu minh họa · ${safeSource}` : "Dữ liệu mẫu minh họa dựng sẵn trên trình duyệt"
  }

  if (inputOrigin === "paste") {
    return `Dữ liệu dán trực tiếp (${formatFileKindVi(fileKind)}) đối soát cục bộ trên trình duyệt (0 tải lên máy chủ)`
  }

  if (result.pdfMeta) {
    const pagesNote =
      result.pdfMeta.processedPages < result.pdfMeta.totalPages
        ? `${result.pdfMeta.processedPages}/${result.pdfMeta.totalPages} trang`
        : `${result.pdfMeta.processedPages} trang`
    return `Tệp PDF gốc kỹ thuật số đối soát cục bộ (${pagesNote} · 0 tải lên máy chủ)`
  }

  return `Tệp ${formatFileKindVi(fileKind)} đối soát cục bộ trên trình duyệt (0 tải lên máy chủ)`
}

function normalizeSha256Hex(
  raw: string | null | undefined,
  sourceKind: StatementCheckResult["sourceKind"]
): string | null {
  if (sourceKind === "sample") return null
  if (typeof raw !== "string") return null
  const trimmed = raw.trim().toLowerCase()
  return SHA256_HEX_RE.test(trimmed) ? trimmed : null
}

function resolveBalanceVerdict(summary: StatementCheckResult["summary"]): {
  label: string
  detail: string
} {
  const { balanceStatus, balanceOrder, balanceCheckedTransitions, balanceDiscrepancies } = summary
  switch (balanceStatus) {
    case "continuous": {
      const orderText = formatBalanceOrderVi(balanceOrder)
      return {
        label: "Khớp số dư liên tục 100%",
        detail: `Đã kiểm chứng chính xác tuyệt đối qua ${balanceCheckedTransitions} bước chuyển số dư (${orderText}): 0 sai lệch.`,
      }
    }
    case "discrepancy": {
      const badCount = balanceDiscrepancies.length
      return {
        label: `Phát hiện lệch số dư (${badCount} vị trí)`,
        detail: `Phát hiện ${badCount}/${balanceCheckedTransitions} bước chuyển số dư không khớp phát sinh thu/chi.`,
      }
    }
    case "insufficient_rows":
      return {
        label: "Chưa đủ dòng để kiểm chứng chuỗi số dư",
        detail: "Tệp có ít hơn 2 dòng giao dịch kèm số dư hợp lệ nên chưa đối chiếu được bước nhảy số dư liên tiếp.",
      }
    case "no_balance_column":
      return {
        label: "Tệp không có cột số dư sau giao dịch",
        detail: "Tệp không xuất cột số dư sau mỗi giao dịch; hệ thống chỉ tổng hợp thu/chi và khớp mã đối chiếu GV.",
      }
  }
}

/**
 * Builds a deterministic, PII-free view model for the A4 / Save-as-PDF
 * Reconciliation Certificate (`hidden print:block`) on `/kiem-tra-sao-ke`.
 */
export function buildReconciliationPrintModel(
  result: StatementCheckResult,
  meta: ReconciliationPrintMeta = {}
): ReconciliationPrintModel {
  const bankName =
    result.layout.bankId === "generic"
      ? "Chưa xác định ngân hàng"
      : scrubDecree13ExportText(result.layout.bankName || "Chưa xác định ngân hàng").trim() || "Chưa xác định ngân hàng"
  const bankBin =
    typeof result.layout.bankBin === "string" && /^\d{6}$/.test(result.layout.bankBin.trim())
      ? result.layout.bankBin.trim()
      : null
  const bankDisplay = bankBin ? `${bankName} (BIN ${bankBin})` : bankName

  const totalRows = Math.max(0, Math.trunc(result.summary.totalRows))
  const matchedGvCount = Math.max(0, Math.trunc(result.summary.matchedGvCount))
  const unmatchedInboundCount = Math.max(0, Math.trunc(result.summary.unmatchedInboundCount))
  const inboundCount = matchedGvCount + unmatchedInboundCount
  const outboundCount = Math.max(0, Math.trunc(result.summary.outboundCount))
  const totalInboundVnd = Math.max(0, Math.trunc(result.summary.totalInboundVnd))
  const totalOutboundVnd = Math.max(0, Math.trunc(result.summary.totalOutboundVnd))
  const matchedGvVnd = Math.max(0, Math.trunc(result.summary.matchedGvVnd))
  const unmatchedInboundVnd = Math.max(0, Math.trunc(result.summary.unmatchedInboundVnd))

  const { balanceStatus, balanceDiscrepancies } = result.summary
  const { label: balanceVerdictLabel, detail: balanceVerdictDetail } = resolveBalanceVerdict(result.summary)

  const totalDiscrepancyCount = balanceDiscrepancies.length
  const topDiscrepancies = totalDiscrepancyCount > 0 ? balanceDiscrepancies.slice(0, MAX_PRINT_DISCREPANCY_ROWS) : []
  const neededDiscrepancyRowNumbers =
    topDiscrepancies.length > 0 ? new Set(topDiscrepancies.map((item) => item.rowNumber)) : null
  const rowDateByNumber = neededDiscrepancyRowNumbers ? new Map<number, string>() : null
  const parsedRowDates: (ParsedCanonicalStatementDate | null)[] = []

  for (const row of result.rows) {
    const parsed = parseFirstCanonicalStatementDate(row.dateText)
    parsedRowDates.push(parsed)
    if (rowDateByNumber && neededDiscrepancyRowNumbers?.has(row.rowNumber)) {
      rowDateByNumber.set(row.rowNumber, parsed ? parsed.dateTimeDisplay : "—")
    }
  }

  const discrepancies: PrintBalanceDiscrepancyRow[] = topDiscrepancies.map((item) => ({
    rowNumber: item.rowNumber,
    dateText: rowDateByNumber?.get(item.rowNumber) ?? "—",
    expectedVnd: Math.trunc(item.expectedVnd),
    actualVnd: Math.trunc(item.actualVnd),
    deltaVnd: Math.trunc(item.deltaVnd),
  }))
  const omittedDiscrepancyCount = Math.max(0, totalDiscrepancyCount - discrepancies.length)

  const isPaste = result.sourceKind !== "sample" && meta.inputOrigin === "paste"
  const sha256Hex = isPaste ? null : normalizeSha256Hex(meta.sha256Hex, result.sourceKind)
  const sha256Display =
    result.sourceKind === "sample"
      ? "Không áp dụng (bộ dữ liệu mẫu minh họa dựng sẵn)"
      : isPaste
        ? "Không áp dụng (dữ liệu dán trực tiếp, không có tệp gốc)"
        : (sha256Hex ?? "Không khả dụng trên trình duyệt hiện tại (trình duyệt chưa hỗ trợ tạo mã SHA-256 cục bộ)")

  const piiItems = Math.max(0, Math.trunc(result.summary.piiRedactedItemsCount))
  const piiRows = Math.max(0, Math.trunc(result.summary.piiRedactedRowsCount))
  const piiGuardNote = "Bản in không hiển thị họ tên, SĐT, CCCD, email, số tài khoản nguyên văn hay tên tệp cục bộ."
  const piiSummaryText =
    piiItems > 0
      ? `Đã tự động che ${piiItems} mục SĐT/CCCD/STK trên ${piiRows} giao dịch (NĐ 13/2023). ${piiGuardNote}`
      : `Đã quét tự động SĐT/CCCD/STK theo Nghị định 13/2023/NĐ-CP (0 mục thông tin cá nhân phát hiện). ${piiGuardNote}`

  const truncationNotes: string[] = []
  if (result.pdfMeta?.truncatedByPages) {
    truncationNotes.push(
      `Giới hạn trình duyệt đọc ${result.pdfMeta.processedPages}/${result.pdfMeta.totalPages} trang PDF đầu tiên.`
    )
  }
  if (result.summary.truncated) {
    truncationNotes.push(`Giới hạn trình duyệt đọc tối đa ${totalRows} dòng giao dịch đầu tiên.`)
  }

  let printedAtText: string
  let printedAtIso: string | undefined
  if (meta.printedAt === null) {
    printedAtText = "Theo thời điểm in trên trình duyệt"
    printedAtIso = undefined
  } else {
    const resolvedDate =
      meta.printedAt instanceof Date && Number.isFinite(meta.printedAt.getTime()) ? meta.printedAt : new Date()
    printedAtIso = resolvedDate.toISOString()
    printedAtText = formatDateTime(printedAtIso)
  }

  const candidateQr =
    typeof meta.verificationUrl === "string" && meta.verificationUrl.trim() !== ""
      ? buildVerificationQrSvgData(meta.verificationUrl)
      : null
  const fallbackQr = buildVerificationQrSvgData(STATEMENT_CHECKER_CANONICAL_URL)
  const verificationQr = candidateQr ?? fallbackQr
  const verificationUrl = verificationQr?.url ?? STATEMENT_CHECKER_CANONICAL_URL

  return {
    reportTitle: "BIÊN BẢN ĐỐI SOÁT SAO KÊ NGÂN HÀNG (BẢN IN A4 / PDF)",
    bankName,
    bankBin,
    bankDisplay,
    detectionMethodLabel: formatDetectionMethodVi(result),
    periodLabel: computeStatementPeriod(parsedRowDates, meta.samplePeriodLabel),
    sourceKind: result.sourceKind,
    sourceSummaryLabel: buildSourceSummaryLabel(result, meta.fileKind, meta.inputOrigin),
    totalRows,
    inboundCount,
    outboundCount,
    totalInboundVnd,
    totalOutboundVnd,
    matchedGvCount,
    matchedGvVnd,
    unmatchedInboundCount,
    unmatchedInboundVnd,
    balanceStatus,
    balanceVerdictLabel,
    balanceVerdictDetail,
    discrepancies,
    totalDiscrepancyCount,
    omittedDiscrepancyCount,
    sha256Hex,
    sha256Display,
    piiRedactedItemsCount: piiItems,
    piiRedactedRowsCount: piiRows,
    piiSummaryText,
    truncationNotes,
    printedAtText,
    printedAtIso,
    verificationUrl,
    verificationQr,
  }
}
