import { bankByBin, bankLabel } from "@/lib/banks"
import { csvFilenameSlug, neutralizeCsvFormula } from "@/lib/csv"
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
 * (DOS/Give#1173).
 *
 * Strict client-boundary & money-safety invariants:
 * - Zero imports from `@/server/*` or `@/lib/supabase`.
 * - Exact integer `BigInt` VND arithmetic for all totals and running-balance
 *   continuity checks (zero floating-point drift).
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

export interface PdfToCsvBridgeSummary {
  detectedBankId: string
  detectedBankBin: string | null
  detectedBankName: string
  bankMismatch: BankMismatchWarning | null
  rowCount: number
  inboundCount: number
  outboundCount: number
  matchedGvCount: number
  totalInboundVnd: bigint
  totalOutboundVnd: bigint
  skippedInvalidDateCount: number
  skippedInvalidAmountCount: number
  balanceCheck: BigIntBalanceCheck
  hasCompleteBalances: boolean
  truncated: boolean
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
}

const ISO_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{1,2}):(\d{2})(?::(\d{2}))?(?:\.\d+)?(?:Z|[+-]\d{2}:?\d{2})?)?$/i
const DAY_FIRST_DATE_RE = /^(\d{1,2})([/.-])(\d{1,2})\2(\d{4}|\d{2})(?:(?:[ T,]+)(\d{1,2}):(\d{2})(?::(\d{2}))?)?$/
const TIME_FIRST_DAY_DATE_RE = /^(\d{1,2}):(\d{2})(?::(\d{2}))?(?:[ T,]+)(\d{1,2})([/.-])(\d{1,2})\5(\d{4}|\d{2})$/
const TIME_FIRST_ISO_DATE_RE = /^(\d{1,2}):(\d{2})(?::(\d{2}))?(?:[ T,]+)(\d{4})-(\d{2})-(\d{2})$/

const UNSAFE_CONTROL_RE = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]+/g
const SIX_DIGIT_BIN_RE = /^\d{6}$/
const ZERO = 0n

function pad2(n: number): string {
  return String(n).padStart(2, "0")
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
 * checking both oldest-first and newest-first chronological ordering.
 */
export function verifyBigIntRunningBalance(
  rows: readonly { rowNumber: number; direction: "in" | "out"; amount: bigint; balance: bigint | null }[],
  hasBalanceColumn: boolean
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
  if (withBalance.length < 2) {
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

  const oldestDiscrepancies: BigIntBalanceDiscrepancy[] = []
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

  const newestDiscrepancies: BigIntBalanceDiscrepancy[] = []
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

  const hasBalanceColumn = checkResult.layout.columns.balance !== null
  const balanceCheck = verifyBigIntRunningBalance(exportedRows, hasBalanceColumn)
  const hasCompleteBalances = exportedRows.length > 0 && balanceCheck.missingBalanceRowCount === 0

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

  const csv = `\uFEFF${[headerLine, ...dataLines].join("\r\n")}`
  const csvFileName = buildBridgeCsvFileName(options.originalFileName)
  const csvByteLength = new TextEncoder().encode(csv).byteLength

  const layout: DetectedBankLayout = checkResult.layout
  const detectedBankBin = layout.bankBin ?? null
  const detectedBankName =
    layout.bankId === "generic" ? "Chuẩn chung ngân hàng Việt Nam" : layout.bankName || "Ngân hàng Việt Nam"

  const bankMismatch = evaluateBankMismatch({
    detectedBankBin,
    detectedBankName,
    selectedAccountBankBin: options.selectedAccountBankBin,
  })

  return {
    csv,
    csvFileName,
    csvByteLength,
    summary: {
      detectedBankId: layout.bankId,
      detectedBankBin,
      detectedBankName,
      bankMismatch,
      rowCount: exportedRows.length,
      inboundCount,
      outboundCount,
      matchedGvCount,
      totalInboundVnd,
      totalOutboundVnd,
      skippedInvalidDateCount,
      skippedInvalidAmountCount,
      balanceCheck,
      hasCompleteBalances,
      truncated: checkResult.summary.truncated,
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
