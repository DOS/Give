import { bankByBin, bankLabel } from "@/lib/banks"
import { csvFilenameSlug, neutralizeCsvFormula } from "@/lib/csv"
import { parseStatementVnd } from "@/lib/statement-checker/reconciliation-matcher"
import type {
  BalanceOrder,
  BalanceStatus,
  DetectedBankLayout,
  ParsedStatementRow,
  PdfDocumentMeta,
  StatementCheckResult,
} from "@/lib/statement-checker/types"

/**
 * Browser-local bridge converting parsed mobile-bank PDF statement rows into
 * a strict RFC-4180 CSV compatible with Give's `universal-vn` server parser
 * and `normalizeStatement` pipeline (DOS/Give#1173).
 *
 * Strict client-boundary & money-safety invariants:
 * - Zero imports from `@/server/*` or `@/lib/supabase`.
 * - Exact integer `BigInt` VND arithmetic for all totals and running-balance
 *   continuity checks (zero floating-point drift).
 * - Preserves bank identity banner, stated statement period ("Từ ngày … Đến ngày …"),
 *   and stated opening/closing balances from the PDF preamble/footer so the
 *   server enforces wrong-bank refusal, full-period coverage, and opening/closing
 *   balance continuity. NEVER derives period dates from transaction rows.
 * - Blocks direct submission when the PDF is truncated, has skipped/unparseable
 *   rows, lacks a stated period, has missing or broken running balances, or
 *   mismatches the selected receiving account's bank.
 * - Neutralizes spreadsheet formula injection (`=`, `+`, `-`, `@`, `\t`, `\r`)
 *   in all text cells while keeping integer money/balance cells unquoted plain
 *   digits so `universal-vn` parses them deterministically.
 */

export const PDF_BRIDGE_CSV_HEADERS = [
  "Ngày giao dịch",
  "Số tham chiếu",
  "Nội dung giao dịch",
  "Phát sinh nợ",
  "Phát sinh có",
  "Số dư",
  "Tài khoản đối ứng",
  "Tên tài khoản đối ứng",
] as const

export interface PdfBridgeRowInput {
  rowNumber: number
  dateText: string
  direction: "in" | "out"
  amountVnd: number | bigint
  balanceVnd: number | bigint | null
  refNo: string | null
  rawDescription: string
  counterpartyName: string | null
  counterpartyAccountRaw: string | null
  primaryGvCode: string | null
  matchStatus: ParsedStatementRow["matchStatus"]
}

export interface BigIntBalanceDiscrepancy {
  /** 1-based row index among exported CSV rows where running balance diverged. */
  rowNumber: number
  expectedVnd: bigint
  actualVnd: bigint
  deltaVnd: bigint
}

export interface BigIntBalanceCheck {
  status: BalanceStatus
  order: BalanceOrder
  checkedTransitions: number
  missingBalanceRowCount: number
  discrepancies: BigIntBalanceDiscrepancy[]
}

export interface BankMismatchWarning {
  detectedBankBin: string
  detectedBankName: string
  expectedBankBin: string
  expectedBankName: string
  message: string
}

export interface StatedStatementPeriod {
  /** Exact `YYYY-MM-DD` start date stated in the PDF preamble (never derived from rows). */
  from: string
  /** Exact `YYYY-MM-DD` end date stated in the PDF preamble (never derived from rows). */
  to: string
}

export interface ExtractedPdfMetadata {
  period: StatedStatementPeriod | null
  openingBalance: bigint | null
  closingBalance: bigint | null
}

export interface PdfToCsvBridgeSummary {
  detectedBankId: string
  detectedBankBin: string | null
  detectedBankName: string
  bankMismatch: BankMismatchWarning | null
  statedPeriod: StatedStatementPeriod | null
  openingBalance: bigint | null
  closingBalance: bigint | null
  rowCount: number
  inboundCount: number
  outboundCount: number
  matchedGvCount: number
  totalInboundVnd: bigint
  totalOutboundVnd: bigint
  skippedInvalidDateCount: number
  skippedInvalidAmountCount: number
  skippedByMatcherCount: number
  totalSkippedRows: number
  balanceCheck: BigIntBalanceCheck
  hasCompleteBalances: boolean
  truncated: boolean
  /** True only when all completeness & money-safety invariants pass for server upload. */
  canSubmit: boolean
  pdfMeta?: PdfDocumentMeta
}

export interface PdfToCsvBridgeResult {
  csv: string
  csvFileName: string
  csvByteLength: number
  summary: PdfToCsvBridgeSummary
}

export interface BuildPdfToCsvBridgeOptions {
  selectedAccountBankBin?: string | null
  originalFileName?: string | null
  /** Raw 2D grid extracted from the PDF so stated period and opening/closing balances can be read from preamble/footer. */
  rawGrid?: readonly (readonly string[])[]
}

const ISO_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{1,2}):(\d{2})(?::(\d{2}))?(?:\.\d+)?(?:Z|[+-]\d{2}:?\d{2})?)?$/i
const DAY_FIRST_DATE_RE = /^(\d{1,2})([/.-])(\d{1,2})\2(\d{4}|\d{2})(?:(?:[ T,]+)(\d{1,2}):(\d{2})(?::(\d{2}))?)?$/
const TIME_FIRST_DAY_DATE_RE = /^(\d{1,2}):(\d{2})(?::(\d{2}))?(?:[ T,]+)(\d{1,2})([/.-])(\d{1,2})\5(\d{4}|\d{2})$/
const TIME_FIRST_ISO_DATE_RE = /^(\d{1,2}):(\d{2})(?::(\d{2}))?(?:[ T,]+)(\d{4})-(\d{2})-(\d{2})$/

const DATE_TOKEN =
  "(\\d{4}-\\d{2}-\\d{2}|\\d{1,2}/\\d{1,2}/(?:\\d{4}|\\d{2})|\\d{1,2}-\\d{1,2}-(?:\\d{4}|\\d{2})|\\d{1,2}\\.\\d{1,2}\\.(?:\\d{4}|\\d{2}))"
const TIME_TOKEN = "(?:(?:[,.] ?| |t)(\\d{1,2}:\\d{2}(?::\\d{2})?))?"
const FROM_GAP = "(?: ?/ ?from(?: date)?)?:?(?: \\| | )?"
const TO_GAP = "(?: ?/ ?to(?: date)?)?:?(?: \\| | )?"
const PERIOD_PAIR_RE = new RegExp(
  `(?:tu ngay${FROM_GAP}|from(?: date)?:?(?: \\| | )?)${DATE_TOKEN}${TIME_TOKEN}.*?(?:den ngay${TO_GAP}|to(?: date)?:?(?: \\| | )?)${DATE_TOKEN}${TIME_TOKEN}`
)
const SINGLE_FROM_RE = new RegExp(
  `(?:^| \\| )(?:tu ngay${FROM_GAP}|from(?: date)?:?(?: \\| | )?)${DATE_TOKEN}${TIME_TOKEN}`
)
const SINGLE_TO_RE = new RegExp(`(?:^| \\| )(?:den ngay${TO_GAP}|to(?: date)?:?(?: \\| | )?)${DATE_TOKEN}${TIME_TOKEN}`)
const START_OF_DAY_RE = /^0?0:00(?::00)?$/
const END_OF_DAY_RE = /^23:59(?::\d{2})?$/

const OPENING_BALANCE_LABEL_RE =
  /^(?:so du dau|so du dau ngay|so du dau ky|opening balance|beginning balance|begin balance)$/
const CLOSING_BALANCE_LABEL_RE =
  /^(?:so du cuoi|so du cuoi ngay|so du cuoi ky|closing balance|ending balance|end balance)$/

const UNSAFE_CONTROL_RE = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]+/g
const SIX_DIGIT_BIN_RE = /^\d{6}$/
const ZERO = 0n

function pad2(n: number): string {
  return String(n).padStart(2, "0")
}

function foldLabelText(text: string): string {
  return text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[đĐ]/g, "d")
    .toLowerCase()
    .replace(/\(\s*vn[dđ]\s*\)/g, "")
    .replace(/\s+/g, " ")
    .replace(/[:\s]+$/g, "")
    .trim()
}

function formatValidatedDate(
  year: number,
  month: number,
  day: number,
  hour?: number,
  minute?: number,
  second?: number
): string | null {
  if (year < 2000 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) {
    return null
  }
  const probe = new Date(Date.UTC(year, month - 1, day))
  if (probe.getUTCFullYear() !== year || probe.getUTCMonth() !== month - 1 || probe.getUTCDate() !== day) {
    return null
  }
  const datePart = `${year}-${pad2(month)}-${pad2(day)}`
  if (hour === undefined || minute === undefined) {
    return datePart
  }
  const sec = second ?? 0
  if (hour < 0 || hour > 23 || minute < 0 || minute > 59 || sec < 0 || sec > 59) {
    return null
  }
  return `${datePart} ${pad2(hour)}:${pad2(minute)}:${pad2(sec)}`
}

/**
 * Normalizes a Vietnamese mobile-bank PDF date/datetime cell into a clean
 * ISO `YYYY-MM-DD` or `YYYY-MM-DD HH:MM:SS` string accepted deterministically
 * by `universal-vn`'s `bankDate()` parser.
 *
 * Returns `null` when the cell is empty or does not represent a valid calendar date.
 */
export function normalizeStatementDateForCsv(rawDate: string | null | undefined): string | null {
  if (!rawDate) return null
  const compact = rawDate
    .replace(/[\r\n\t]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
  if (!compact || compact === "-" || compact === "—" || compact === "–") return null

  const iso = ISO_DATE_RE.exec(compact)
  if (iso) {
    return formatValidatedDate(
      Number(iso[1]),
      Number(iso[2]),
      Number(iso[3]),
      iso[4] !== undefined ? Number(iso[4]) : undefined,
      iso[5] !== undefined ? Number(iso[5]) : undefined,
      iso[6] !== undefined ? Number(iso[6]) : undefined
    )
  }

  const dayFirst = DAY_FIRST_DATE_RE.exec(compact)
  if (dayFirst) {
    const yearRaw = dayFirst[4]
    const year = yearRaw.length === 2 ? 2000 + Number(yearRaw) : Number(yearRaw)
    return formatValidatedDate(
      year,
      Number(dayFirst[3]),
      Number(dayFirst[1]),
      dayFirst[5] !== undefined ? Number(dayFirst[5]) : undefined,
      dayFirst[6] !== undefined ? Number(dayFirst[6]) : undefined,
      dayFirst[7] !== undefined ? Number(dayFirst[7]) : undefined
    )
  }

  const timeFirstDay = TIME_FIRST_DAY_DATE_RE.exec(compact)
  if (timeFirstDay) {
    const yearRaw = timeFirstDay[7]
    const year = yearRaw.length === 2 ? 2000 + Number(yearRaw) : Number(yearRaw)
    return formatValidatedDate(
      year,
      Number(timeFirstDay[6]),
      Number(timeFirstDay[4]),
      Number(timeFirstDay[1]),
      Number(timeFirstDay[2]),
      timeFirstDay[3] !== undefined ? Number(timeFirstDay[3]) : undefined
    )
  }

  const timeFirstIso = TIME_FIRST_ISO_DATE_RE.exec(compact)
  if (timeFirstIso) {
    return formatValidatedDate(
      Number(timeFirstIso[4]),
      Number(timeFirstIso[5]),
      Number(timeFirstIso[6]),
      Number(timeFirstIso[1]),
      Number(timeFirstIso[2]),
      timeFirstIso[3] !== undefined ? Number(timeFirstIso[3]) : undefined
    )
  }

  return null
}

function normalizeDayOnly(rawDate: string): string | null {
  const normalized = normalizeStatementDateForCsv(rawDate)
  if (!normalized) return null
  return normalized.slice(0, 10)
}

function extractLabelledBalance(rows: readonly (readonly string[])[], pattern: RegExp): bigint | null {
  for (const row of rows) {
    for (let i = 0; i < row.length; i += 1) {
      const cell = (row[i] ?? "").trim()
      if (!cell) continue
      const colonIdx = cell.indexOf(":")
      if (colonIdx > 0) {
        const headParts = cell.slice(0, colonIdx).split(/[/\n]/).map(foldLabelText).filter(Boolean)
        const valueText = cell.slice(colonIdx + 1).trim()
        if (headParts.some((p) => pattern.test(p)) && valueText) {
          const parsed = parseStatementVnd(valueText)
          if (parsed !== null) return BigInt(parsed)
        }
      }
      const parts = cell.split(/[/\n]/).map(foldLabelText).filter(Boolean)
      if (parts.some((p) => pattern.test(p))) {
        const nextCell = row.slice(i + 1).find((c) => c.trim() !== "")
        if (nextCell) {
          const parsed = parseStatementVnd(nextCell)
          if (parsed !== null) return BigInt(parsed)
        }
      }
    }
  }
  return null
}

/**
 * Extracts explicitly stated statement period ("Từ ngày … Đến ngày …") and
 * opening/closing balances from the PDF's preamble and footer rows.
 * NEVER derives period dates from transaction rows.
 */
export function extractPdfStatementMetadata(
  grid: readonly (readonly string[])[] | undefined,
  headerRowIndex: number
): ExtractedPdfMetadata {
  if (!grid || grid.length === 0) {
    return { period: null, openingBalance: null, closingBalance: null }
  }

  const preamble = headerRowIndex > 0 ? grid.slice(0, headerRowIndex) : []
  const footerStart = Math.max(0, headerRowIndex + 1)
  const footerCandidates = grid.slice(footerStart)

  // Extract stated period strictly from preamble rows.
  let period: StatedStatementPeriod | null = null
  const foldedPreambleLines = preamble.map((row) =>
    row
      .map((cell) => foldLabelText(cell.normalize("NFKC")))
      .filter(Boolean)
      .join(" | ")
  )

  for (const line of foldedPreambleLines) {
    const m = PERIOD_PAIR_RE.exec(line.slice(0, 300))
    if (!m) continue
    const fromDay = normalizeDayOnly(m[1])
    const fromTime = m[2] ?? null
    const toDay = normalizeDayOnly(m[3])
    const toTime = m[4] ?? null
    if (
      fromDay &&
      toDay &&
      fromDay <= toDay &&
      (fromTime === null || START_OF_DAY_RE.test(fromTime)) &&
      (toTime === null || END_OF_DAY_RE.test(toTime))
    ) {
      period = { from: fromDay, to: toDay }
      break
    }
  }

  if (!period) {
    let fromDay: string | null = null
    let toDay: string | null = null
    for (const line of foldedPreambleLines) {
      const slice = line.slice(0, 300)
      if (!fromDay) {
        const m = SINGLE_FROM_RE.exec(slice)
        if (m && (m[2] === undefined || START_OF_DAY_RE.test(m[2]))) {
          fromDay = normalizeDayOnly(m[1])
        }
      }
      if (!toDay) {
        const m = SINGLE_TO_RE.exec(slice)
        if (m && (m[2] === undefined || END_OF_DAY_RE.test(m[2]))) {
          toDay = normalizeDayOnly(m[1])
        }
      }
    }
    if (fromDay && toDay && fromDay <= toDay) {
      period = { from: fromDay, to: toDay }
    }
  }

  const outsideRows = [...preamble, ...footerCandidates]
  const openingBalance = extractLabelledBalance(outsideRows, OPENING_BALANCE_LABEL_RE)
  const closingBalance = extractLabelledBalance(outsideRows, CLOSING_BALANCE_LABEL_RE)

  return { period, openingBalance, closingBalance }
}

/**
 * Converts a safe integer number or `bigint` into an exact `bigint` VND value.
 * Rejects floats, NaN, Infinity, or unsafe integers (> 2^53 - 1).
 */
export function toExactBigIntVnd(value: number | bigint | null | undefined): bigint | null {
  if (value === null || value === undefined) return null
  if (typeof value === "bigint") return value
  if (!Number.isFinite(value) || !Number.isInteger(value) || !Number.isSafeInteger(value)) {
    return null
  }
  return BigInt(value)
}

/**
 * Formats a text cell per RFC-4180 with spreadsheet formula-injection
 * neutralization (`=`, `+`, `-`, `@`, `\t`, `\r`) applied BEFORE collapsing
 * embedded line breaks so leading `\t` / `\r` triggers are always neutralized.
 */
export function formatBridgeTextCell(raw: string | null | undefined): string {
  if (!raw) return ""
  const neutralized = neutralizeCsvFormula(raw)
  const cleaned = neutralized
    .replace(UNSAFE_CONTROL_RE, " ")
    .replace(/[\r\n\t]+/g, " ")
    .trim()
  if (/[",\r\n]/.test(cleaned)) {
    return `"${cleaned.replaceAll('"', '""')}"`
  }
  return cleaned
}

/**
 * Formats an exact integer `BigInt` VND cell as plain unquoted digits
 * (including negative overdraft balances without a leading quote so
 * `universal-vn` parses them cleanly as exact `BigInt`).
 */
export function formatBridgeNumericCell(value: bigint | null): string {
  if (value === null) return ""
  return value.toString()
}

interface NormalizedBridgeRow {
  rowNumber: number
  date: string
  refNo: string
  description: string
  direction: "in" | "out"
  amount: bigint
  balance: bigint | null
  counterpartyAccount: string
  counterpartyName: string
  matchedGv: boolean
}

/**
 * Verifies exact `BigInt` running-balance continuity across all exported rows,
 * checking both oldest-first and newest-first chronological ordering (plus
 * optional opening/closing balances when stated in the PDF).
 */
export function verifyBigIntRunningBalance(
  rows: readonly { rowNumber: number; direction: "in" | "out"; amount: bigint; balance: bigint | null }[],
  hasBalanceColumn: boolean,
  bounds?: { openingBalance?: bigint | null; closingBalance?: bigint | null }
): BigIntBalanceCheck {
  const missingBalanceRowCount = rows.filter((row) => row.balance === null).length

  if (!hasBalanceColumn && missingBalanceRowCount === rows.length) {
    return {
      status: "no_balance_column",
      order: "unknown",
      checkedTransitions: 0,
      missingBalanceRowCount,
      discrepancies: [],
    }
  }

  const withBalance = rows.filter((row) => row.balance !== null)
  const opening = bounds?.openingBalance ?? null
  const closing = bounds?.closingBalance ?? null

  if (withBalance.length === 0) {
    return {
      status: "insufficient_rows",
      order: "unknown",
      checkedTransitions: 0,
      missingBalanceRowCount,
      discrepancies: [],
    }
  }

  const signedDelta = (row: { direction: "in" | "out"; amount: bigint }): bigint =>
    row.direction === "in" ? row.amount : -row.amount

  if (withBalance.length === 1) {
    const only = withBalance[0]
    const singleDiscrepancies: BigIntBalanceDiscrepancy[] = []
    if (opening !== null && opening + signedDelta(only) !== only.balance!) {
      singleDiscrepancies.push({
        rowNumber: only.rowNumber,
        expectedVnd: opening + signedDelta(only),
        actualVnd: only.balance!,
        deltaVnd: only.balance! - (opening + signedDelta(only)),
      })
    } else if (closing !== null && closing !== only.balance!) {
      singleDiscrepancies.push({
        rowNumber: only.rowNumber,
        expectedVnd: closing,
        actualVnd: only.balance!,
        deltaVnd: only.balance! - closing,
      })
    }
    return {
      status: singleDiscrepancies.length > 0 ? "discrepancy" : "insufficient_rows",
      order: "unknown",
      checkedTransitions: opening !== null || closing !== null ? 1 : 0,
      missingBalanceRowCount,
      discrepancies: singleDiscrepancies,
    }
  }

  const oldestDiscrepancies: BigIntBalanceDiscrepancy[] = []
  if (opening !== null) {
    const first = withBalance[0]
    const expectedFirst = opening + signedDelta(first)
    if (expectedFirst !== first.balance!) {
      oldestDiscrepancies.push({
        rowNumber: first.rowNumber,
        expectedVnd: expectedFirst,
        actualVnd: first.balance!,
        deltaVnd: first.balance! - expectedFirst,
      })
    }
  }
  for (let i = 1; i < withBalance.length; i += 1) {
    const prev = withBalance[i - 1]
    const curr = withBalance[i]
    const expected = prev.balance! + signedDelta(curr)
    const actual = curr.balance!
    if (expected !== actual) {
      oldestDiscrepancies.push({
        rowNumber: curr.rowNumber,
        expectedVnd: expected,
        actualVnd: actual,
        deltaVnd: actual - expected,
      })
    }
  }
  if (closing !== null) {
    const last = withBalance[withBalance.length - 1]
    if (last.balance! !== closing) {
      oldestDiscrepancies.push({
        rowNumber: last.rowNumber,
        expectedVnd: closing,
        actualVnd: last.balance!,
        deltaVnd: last.balance! - closing,
      })
    }
  }

  const newestDiscrepancies: BigIntBalanceDiscrepancy[] = []
  if (opening !== null) {
    const oldest = withBalance[withBalance.length - 1]
    const expectedOldest = opening + signedDelta(oldest)
    if (expectedOldest !== oldest.balance!) {
      newestDiscrepancies.push({
        rowNumber: oldest.rowNumber,
        expectedVnd: expectedOldest,
        actualVnd: oldest.balance!,
        deltaVnd: oldest.balance! - expectedOldest,
      })
    }
  }
  for (let i = 1; i < withBalance.length; i += 1) {
    const newer = withBalance[i - 1]
    const older = withBalance[i]
    const expectedNewer = older.balance! + signedDelta(newer)
    const actualNewer = newer.balance!
    if (expectedNewer !== actualNewer) {
      newestDiscrepancies.push({
        rowNumber: newer.rowNumber,
        expectedVnd: expectedNewer,
        actualVnd: actualNewer,
        deltaVnd: actualNewer - expectedNewer,
      })
    }
  }
  if (closing !== null) {
    const newest = withBalance[0]
    if (newest.balance! !== closing) {
      newestDiscrepancies.push({
        rowNumber: newest.rowNumber,
        expectedVnd: closing,
        actualVnd: newest.balance!,
        deltaVnd: newest.balance! - closing,
      })
    }
  }

  const useNewestFirst = newestDiscrepancies.length < oldestDiscrepancies.length
  const discrepancies = useNewestFirst ? newestDiscrepancies : oldestDiscrepancies
  const order: BalanceOrder = useNewestFirst ? "newest_first" : "oldest_first"

  return {
    status: discrepancies.length === 0 ? "continuous" : "discrepancy",
    order,
    checkedTransitions: withBalance.length - 1,
    missingBalanceRowCount,
    discrepancies,
  }
}

/**
 * Compares the detected bank BIN from the PDF against the selected receiving
 * account's bank BIN. Returns a plain-Vietnamese warning when both are known
 * 6-digit Vietnamese bank BINs and differ, otherwise `null`.
 */
export function evaluateBankMismatch(params: {
  detectedBankBin: string | null | undefined
  detectedBankName: string
  selectedAccountBankBin: string | null | undefined
}): BankMismatchWarning | null {
  const detectedBin = params.detectedBankBin?.trim() ?? ""
  const expectedBin = params.selectedAccountBankBin?.trim() ?? ""
  if (!SIX_DIGIT_BIN_RE.test(detectedBin) || !SIX_DIGIT_BIN_RE.test(expectedBin)) {
    return null
  }
  if (detectedBin === expectedBin) {
    return null
  }
  const detectedName = bankByBin(detectedBin)?.shortName ?? params.detectedBankName
  const expectedName = bankLabel(expectedBin)
  return {
    detectedBankBin: detectedBin,
    detectedBankName: detectedName,
    expectedBankBin: expectedBin,
    expectedBankName: expectedName,
    message: `Sao kê PDF nhận diện thuộc ${detectedName}, khác với tài khoản nhận đang chọn (${expectedName}). Hãy kiểm tra lại đúng tài khoản nhận trước khi tải lên.`,
  }
}

/**
 * Generates a safe ASCII `.csv` filename derived from the original PDF filename.
 */
export function buildBridgeCsvFileName(originalFileName: string | null | undefined): string {
  const raw = (originalFileName ?? "").trim()
  const withoutExt = raw.replace(/\.pdf$/i, "")
  const slug = csvFilenameSlug(withoutExt, "sao-ke-pdf")
  return `${slug}-chuyen-doi.csv`
}

/**
 * Builds an unambiguous bank banner line for a known 6-digit Vietnamese bank BIN
 * so `universal-vn`'s server-side `assertBankBannerConsistent` enforces wrong-bank
 * rejection even if client checks are bypassed.
 */
function buildBankBannerText(bankBin: string | null): string | null {
  if (!bankBin || !SIX_DIGIT_BIN_RE.test(bankBin)) return null
  const bank = bankByBin(bankBin)
  if (!bank) return null
  // Official legal name matches every bank in VN_BANK_IDENTITY_PATTERNS cleanly
  // without false cross-bank collisions (e.g., CBBank vs Vietcombank, Vikki).
  return bank.name
}

/**
 * Converts a browser-local `StatementCheckResult` (produced by parsing a bank
 * PDF in browser RAM) into a strict RFC-4180 CSV + verified `BigInt` summary.
 */
export function buildPdfToCsvBridgeResult(
  checkResult: Pick<StatementCheckResult, "layout" | "summary" | "pdfMeta"> & {
    rows: readonly PdfBridgeRowInput[]
  },
  options: BuildPdfToCsvBridgeOptions = {}
): PdfToCsvBridgeResult {
  const exportedRows: NormalizedBridgeRow[] = []
  let skippedInvalidDateCount = 0
  let skippedInvalidAmountCount = 0
  let inboundCount = 0
  let outboundCount = 0
  let matchedGvCount = 0
  let totalInboundVnd = ZERO
  let totalOutboundVnd = ZERO

  for (const row of checkResult.rows) {
    const normalizedDate = normalizeStatementDateForCsv(row.dateText)
    if (!normalizedDate) {
      skippedInvalidDateCount += 1
      continue
    }

    const amount = toExactBigIntVnd(row.amountVnd)
    if (amount === null || amount <= ZERO) {
      skippedInvalidAmountCount += 1
      continue
    }

    const balance = toExactBigIntVnd(row.balanceVnd)
    const matchedGv = row.matchStatus === "matched_gv" || row.primaryGvCode !== null

    if (row.direction === "in") {
      inboundCount += 1
      totalInboundVnd += amount
    } else {
      outboundCount += 1
      totalOutboundVnd += amount
    }
    if (matchedGv) {
      matchedGvCount += 1
    }

    exportedRows.push({
      rowNumber: exportedRows.length + 1,
      date: normalizedDate,
      refNo: row.refNo ?? "",
      description: row.rawDescription,
      direction: row.direction,
      amount,
      balance,
      counterpartyAccount: row.counterpartyAccountRaw ?? "",
      counterpartyName: row.counterpartyName ?? "",
      matchedGv,
    })
  }

  const layout: DetectedBankLayout = checkResult.layout
  const extractedMeta = extractPdfStatementMetadata(options.rawGrid, layout.headerRowIndex)

  const hasBalanceColumn = layout.columns.balance !== null
  const balanceCheck = verifyBigIntRunningBalance(exportedRows, hasBalanceColumn, {
    openingBalance: extractedMeta.openingBalance,
    closingBalance: extractedMeta.closingBalance,
  })
  const hasCompleteBalances = exportedRows.length > 0 && balanceCheck.missingBalanceRowCount === 0

  const detectedBankBin = layout.bankBin ?? null
  const detectedBankName =
    layout.bankId === "generic" ? "Chuẩn chung ngân hàng Việt Nam" : layout.bankName || "Ngân hàng Việt Nam"

  const bankMismatch = evaluateBankMismatch({
    detectedBankBin,
    detectedBankName,
    selectedAccountBankBin: options.selectedAccountBankBin,
  })

  const truncated = Boolean(checkResult.summary.truncated || checkResult.pdfMeta?.truncatedByPages)
  const skippedByMatcherCount = checkResult.summary.skippedInvalidRows
  const totalSkippedRows = skippedByMatcherCount + skippedInvalidDateCount + skippedInvalidAmountCount

  // Preamble rows preserve bank identity, stated statement period, and stated
  // opening/closing balances so server-side universal-vn & normalizeStatement
  // enforce every money-safety invariant end-to-end.
  const preambleLines: string[] = []
  const bannerText = buildBankBannerText(detectedBankBin)
  if (bannerText) {
    preambleLines.push([formatBridgeTextCell("Ngân hàng"), formatBridgeTextCell(bannerText)].join(","))
  }
  if (extractedMeta.period) {
    preambleLines.push(
      [
        formatBridgeTextCell("Từ ngày"),
        formatBridgeTextCell(extractedMeta.period.from),
        formatBridgeTextCell("Đến ngày"),
        formatBridgeTextCell(extractedMeta.period.to),
      ].join(",")
    )
  }
  if (extractedMeta.openingBalance !== null) {
    preambleLines.push(
      [formatBridgeTextCell("Số dư đầu kỳ"), formatBridgeNumericCell(extractedMeta.openingBalance)].join(",")
    )
  }
  if (extractedMeta.closingBalance !== null) {
    preambleLines.push(
      [formatBridgeTextCell("Số dư cuối kỳ"), formatBridgeNumericCell(extractedMeta.closingBalance)].join(",")
    )
  }

  const headerLine = PDF_BRIDGE_CSV_HEADERS.map((header) => formatBridgeTextCell(header)).join(",")
  const dataLines = exportedRows.map((row) =>
    [
      formatBridgeTextCell(row.date),
      formatBridgeTextCell(row.refNo),
      formatBridgeTextCell(row.description),
      formatBridgeNumericCell(row.direction === "out" ? row.amount : null),
      formatBridgeNumericCell(row.direction === "in" ? row.amount : null),
      formatBridgeNumericCell(row.balance),
      formatBridgeTextCell(row.counterpartyAccount),
      formatBridgeTextCell(row.counterpartyName),
    ].join(",")
  )

  const csv = `\uFEFF${[...preambleLines, headerLine, ...dataLines].join("\r\n")}`
  const csvFileName = buildBridgeCsvFileName(options.originalFileName)
  const csvByteLength = new TextEncoder().encode(csv).byteLength

  const canSubmit =
    exportedRows.length > 0 &&
    !truncated &&
    totalSkippedRows === 0 &&
    extractedMeta.period !== null &&
    hasCompleteBalances &&
    balanceCheck.status !== "discrepancy" &&
    bankMismatch === null

  return {
    csv,
    csvFileName,
    csvByteLength,
    summary: {
      detectedBankId: layout.bankId,
      detectedBankBin,
      detectedBankName,
      bankMismatch,
      statedPeriod: extractedMeta.period,
      openingBalance: extractedMeta.openingBalance,
      closingBalance: extractedMeta.closingBalance,
      rowCount: exportedRows.length,
      inboundCount,
      outboundCount,
      matchedGvCount,
      totalInboundVnd,
      totalOutboundVnd,
      skippedInvalidDateCount,
      skippedInvalidAmountCount,
      skippedByMatcherCount,
      totalSkippedRows,
      balanceCheck,
      hasCompleteBalances,
      truncated,
      canSubmit,
      ...(checkResult.pdfMeta ? { pdfMeta: checkResult.pdfMeta } : {}),
    },
  }
}

/**
 * Wraps the generated RFC-4180 CSV string in a browser `File` ready to attach
 * to Give's existing `/quan-ly/sao-ke` upload `FormData`.
 */
export function createBridgeCsvFile(bridge: Pick<PdfToCsvBridgeResult, "csv" | "csvFileName">): File {
  return new File([bridge.csv], bridge.csvFileName, { type: "text/csv;charset=utf-8" })
}
