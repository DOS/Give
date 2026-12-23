import { bankByBin, bankLabel } from "@/lib/banks"
import { csvFilenameSlug, neutralizeCsvFormula } from "@/lib/csv"
import { identifyBankFromText } from "@/lib/statement-checker/bank-detector"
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
 * - Preserves ONLY confirmed preamble bank identity (via `identifyBankFromText`,
 *   never column-header guesses), stated statement period ("Từ ngày … Đến ngày …"),
 *   stated export time ("Ngày in / Ngày xuất …"), and stated opening/closing
 *   balances so the server enforces wrong-bank refusal, full-period coverage,
 *   export-time bounds, and opening/closing balance continuity.
 * - Blocks direct submission on truncation, skipped/unaccounted dated rows,
 *   invalid debit+credit or negative money cells, foreign currency markers,
 *   unplaced partial-day time markers, unreadable balance/export labels,
 *   missing stated period, missing/broken running balances, or confirmed bank
 *   mismatch against the selected receiving account.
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
  warnings?: readonly string[]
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
  hasUnreadableBalanceLabel: boolean
  exportedAt: string | null
  hasUnreadableExportTime: boolean
  hasUnplacedTimeMarker: boolean
  hasForeignCurrency: boolean
  hasAmbiguousDirection: boolean
  hasConflictingBankBanners: boolean
  confirmedBankBin: string | null
  confirmedBankName: string | null
}

export interface PdfToCsvBridgeSummary {
  detectedBankId: string
  /** Confirmed 6-digit bank BIN extracted strictly from PDF preamble/footer text (never header guess). */
  confirmedBankBin: string | null
  /** Display bank BIN (confirmed preamble BIN when available, otherwise layout hint). */
  detectedBankBin: string | null
  detectedBankName: string
  bankMismatch: BankMismatchWarning | null
  statedPeriod: StatedStatementPeriod | null
  exportedAt: string | null
  openingBalance: bigint | null
  closingBalance: bigint | null
  hasUnreadableBalanceLabel: boolean
  hasUnreadableExportTime: boolean
  hasUnplacedTimeMarker: boolean
  hasForeignCurrency: boolean
  hasAmbiguousDirection: boolean
  hasConflictingBankBanners: boolean
  hasAmbiguousContinuation: boolean
  hasDescriptionColumn: boolean
  hasAmbiguousDateColumn: boolean
  rowCount: number
  inboundCount: number
  outboundCount: number
  matchedGvCount: number
  totalInboundVnd: bigint
  totalOutboundVnd: bigint
  skippedInvalidDateCount: number
  skippedInvalidAmountCount: number
  skippedByMatcherCount: number
  unaccountedDatedRowCount: number
  invalidMoneyRowCount: number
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
  /** Raw 2D grid extracted from the PDF so stated period, export time, bank banner, and balances can be verified. */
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

const TIME_RANGE_RE = /\b(?:tu gio|den gio|from time|to time|gio bat dau|gio ket thuc|start time|end time)\b/
const ANY_NON_DOTTED_TIME_RE =
  /(?<!\d|\d[.,:])\d{1,2} ?: ?\d{2}(?!\d)|(?<!\d|\d[.,:])\d{1,2} ?(?:h|g|gio)(?: ?\d{2}|(?![a-z\d]))|(?<!\d|\d[.,:])\d{1,2} ?(?:am|pm|sa|ch)\b/
const ANY_TIME_RE =
  /(?<!\d|\d[.,:])\d{1,2} ?: ?\d{2}(?!\d)|(?<!\d|\d[.,:])\d{1,2} ?(?:h|g|gio)(?: ?\d{2}|(?![a-z\d]))|(?<!\d|\d[.,:])\d{1,2}\.\d{2}(?![\d.,])|(?<!\d|\d[.,:])\d{1,2} ?(?:am|pm|sa|ch)\b/
const WHOLE_DAY_RANGE_RE =
  /(?<![\d:.,])(?:0?0:00(?::00)?|12:00(?::00)? ?(?:am|sa)) ?(?:-|–|—|~|→|\/|to|den) ?(?:23:59(?::\d{2})?|24:00(?::00)?|11:59(?::\d{2})? ?(?:pm|ch))(?![\d:])/g
const PERIOD_DATE_STRIP_RE = new RegExp(`${DATE_TOKEN}${TIME_TOKEN}[,.]?`, "g")
const DATE_ONLY_STRIP_RE = new RegExp(`${DATE_TOKEN}[,.]?`, "g")

const CURRENCY_HEADERS = new Set(["loai tien", "loai tien te", "tien te", "don vi tien te", "currency", "ccy"])
const VALUE_DATE_HEADERS = new Set(["ngay hieu luc", "ngay gia tri", "value date", "effective date"])
const TRANSACTION_DATE_HEADERS = new Set([
  "ngay",
  "ngay giao dich",
  "ngay gd",
  "ngay hach toan",
  "ngay thuc hien",
  "ngay lap",
  "ngay gio",
  "ngay gio giao dich",
  "ngay gio gd",
  "ngay chung tu",
  "ngay ct",
  "thoi gian",
  "thoi gian giao dich",
  "thoi gian gd",
  "date",
  "datetime",
  "transaction date",
  "transaction time",
  "execution date",
  "document date",
  "voucher date",
  "txn date",
  "tnx date",
  "posting date",
  "post date",
  "trans date",
  "date/time",
  "ngay/gio",
])
const FEE_VAT_HEADERS = new Set([
  "phi",
  "phi giao dich",
  "phi gd",
  "fee",
  "fees",
  "charge",
  "charges",
  "thue",
  "thue gtgt",
  "vat",
  "tax",
])
const SUMMARY_TOTAL_INLINE_RE = /\b(?:tong cong|tong phat sinh|cong phat sinh|tong ghi no|tong ghi co|total|subtotal)\b/
const STANDALONE_FOREIGN_CCY_RE =
  /^(?:usd|eur|gbp|jpy|aud|cad|sgd|chf|cny|krw|thb|hkd|twd|myr|lak|khr|idr|php|nzd|rub)$/i

function matchesHeaderAliasSet(rawCell: string, aliases: ReadonlySet<string>): boolean {
  const full = foldLabelText(rawCell.normalize("NFKC"))
  if (!full) return false
  if (aliases.has(full)) return true

  // Split bilingual headers like "Loại tiền/Currency", "Loại tiền / Currency", "Phí (Fee)", "Loại|Type".
  const parts = rawCell
    .normalize("NFKC")
    .split(/[/|()\n]+/)
    .map(foldLabelText)
    .filter(Boolean)
  if (parts.some((p) => aliases.has(p))) return true

  // Handle space-merged 2-line PDF headers like "Loại tiền Currency" or "Phí giao dịch Fee".
  for (const alias of aliases) {
    if (full.startsWith(`${alias} `) || full.endsWith(` ${alias}`)) {
      return true
    }
  }
  return false
}
const DIRECTION_HEADERS = new Set([
  "loai",
  "loai gd",
  "loai giao dich",
  "dc",
  "cd",
  "cr/dr",
  "dr/cr",
  "c/d",
  "d/c",
  "no/co",
  "co/no",
  "ghi no/ghi co",
  "ghi co/ghi no",
  "debit/credit",
  "credit/debit",
  "type",
  "direction",
])
const EXPLICIT_SIGNED_AMOUNT_RE = /^\s*(?:[+\-−]|\([^)]+\))/

const EXPORT_LABEL_INLINE_RE =
  /\b(?:ngay gio in bao cao|thoi gian in bao cao|ngay gio in|ngay xuat sao ke|ngay gio xuat|thoi gian xuat|thoi gian in|thoi diem in|printed date|printed time|print time|printed on|printed at|exported at|export time|export date|created on|ngay in|in luc|gio in|ngay xuat|ngay tao|ngay lap)\b/
const EXPORT_DATETIME_VALUE_RE =
  /(?:(\d{1,2}:\d{2}(?::\d{2})?)(?:\s*(am|pm|sa|ch)\b)?\s+(\d{4}-\d{2}-\d{2}|\d{1,2}[/.-]\d{1,2}[/.-](?:\d{4}|\d{2}))|(\d{4}-\d{2}-\d{2}|\d{1,2}[/.-]\d{1,2}[/.-](?:\d{4}|\d{2}))(?:(?:[ T,]+)(\d{1,2}:\d{2}(?::\d{2})?)(?:\s*(am|pm|sa|ch)\b)?)?)/

const OPENING_INLINE_RE =
  /\b(?:so du dau ky|so du dau ngay|so du dau|opening balance|beginning balance|begin balance)\b/
const CLOSING_INLINE_RE = /\b(?:so du cuoi ky|so du cuoi ngay|so du cuoi|closing balance|ending balance|end balance)\b/
const BILINGUAL_ALIAS_SKIP_RE = /^(?:\s*\/\s*[^:\d]+)?/
const INLINE_MONEY_TOKEN_RE = /^\s*:?\s*(?:(?:\(\s*)?[+-]?\s*\d[\d.,\s]*(?:\s*(?:vn[dđ]|₫))?(?:\s*\))?)/i

const FOREIGN_CURRENCY_RE =
  /\b(?:usd|eur|gbp|jpy|aud|cad|sgd|chf|cny|krw|thb|hkd|twd|myr|(?<!dak\s)lak|khr|idr|php|nzd|rub)\b|[$€£¥₩฿]/i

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

type LabelledBalanceResult = { status: "none" } | { status: "ok"; value: bigint } | { status: "unreadable" }

/**
 * Extracts a labelled opening or closing balance from outside-table PDF rows.
 * Handles both multi-cell rows (`["Số dư đầu kỳ:", "1,000,000"]`) and
 * single-cell PDF lines with or without colons (`"Số dư đầu kỳ 1,000,000 Số dư cuối kỳ 1,300,000"`).
 * Returns `{ status: "unreadable" }` if the label appears but its amount cannot be parsed.
 */
function extractLabelledBalance(rows: readonly (readonly string[])[], labelPattern: RegExp): LabelledBalanceResult {
  let sawLabel = false

  for (const row of rows) {
    for (let i = 0; i < row.length; i += 1) {
      const rawCell = (row[i] ?? "").trim()
      if (!rawCell) continue
      const folded = foldLabelText(rawCell.normalize("NFKC"))
      const match = labelPattern.exec(folded)
      if (!match) continue

      sawLabel = true
      const afterLabel = folded
        .slice(match.index + match[0].length)
        .replace(BILINGUAL_ALIAS_SKIP_RE, "")
        .replace(/^\s*(?:ngay\s+)?/, "")
        .replace(DATE_ONLY_STRIP_RE, "")
      const inlineToken = INLINE_MONEY_TOKEN_RE.exec(afterLabel)
      if (inlineToken) {
        const candidate = inlineToken[0].replace(/^\s*:?\s*/, "").trim()
        const parsed = parseStatementVnd(candidate)
        if (parsed !== null) {
          return { status: "ok", value: BigInt(parsed) }
        }
      } else {
        const nextCell = row.slice(i + 1).find((c) => c.trim() !== "")
        if (nextCell) {
          const parsed = parseStatementVnd(nextCell)
          if (parsed !== null) {
            return { status: "ok", value: BigInt(parsed) }
          }
        }
      }
    }
  }

  return sawLabel ? { status: "unreadable" } : { status: "none" }
}

type ExportTimeResult = { status: "none" } | { status: "ok"; value: string } | { status: "unreadable" }

function extractExportTime(rows: readonly (readonly string[])[]): ExportTimeResult {
  let sawLabel = false

  for (const row of rows) {
    const joinedFolded = row
      .map((cell) => foldLabelText(cell.normalize("NFKC")))
      .filter(Boolean)
      .join(" ")
    if (!joinedFolded) continue

    const labelMatch = EXPORT_LABEL_INLINE_RE.exec(joinedFolded)
    if (!labelMatch) continue

    sawLabel = true
    const afterLabel = joinedFolded.slice(labelMatch.index + labelMatch[0].length).replace(/^\s*:?\s*/, "")
    const dtMatch = EXPORT_DATETIME_VALUE_RE.exec(afterLabel)
    if (!dtMatch) continue

    // Refuse 12-hour AM/PM/SA/CH meridiem suffixes (matching universal-vn bankDate) instead of silently shifting by 12h.
    if (dtMatch[2] || dtMatch[6]) {
      return { status: "unreadable" }
    }

    const rawCandidate = dtMatch[1] && dtMatch[3] ? `${dtMatch[3]} ${dtMatch[1]}` : dtMatch[0]
    const normalized = normalizeStatementDateForCsv(rawCandidate)
    if (normalized) {
      return { status: "ok", value: normalized }
    }
  }

  return sawLabel ? { status: "unreadable" } : { status: "none" }
}

function stripExportTimestampClause(line: string): string {
  const labelMatch = EXPORT_LABEL_INLINE_RE.exec(line)
  if (!labelMatch) return line
  const afterStart = labelMatch.index + labelMatch[0].length
  const afterLabel = line.slice(afterStart)
  const colonPrefix = /^\s*:?\s*/.exec(afterLabel)?.[0] ?? ""
  const rest = afterLabel.slice(colonPrefix.length)
  const dtMatch = EXPORT_DATETIME_VALUE_RE.exec(rest)
  if (!dtMatch || dtMatch.index !== 0) {
    return line.slice(0, labelMatch.index) + " " + line.slice(afterStart)
  }
  return line.slice(0, labelMatch.index) + " " + rest.slice(dtMatch[0].length)
}

function detectOutsideBankBanners(outsideRows: readonly (readonly string[])[]): {
  confirmedBankBin: string | null
  confirmedBankName: string | null
  hasConflictingBankBanners: boolean
} {
  const found = new Map<string, string>()

  const scanText = (text: string) => {
    const id = identifyBankFromText(text)
    if (id && !found.has(id.bankBin)) {
      found.set(id.bankBin, id.bankName)
    }
  }

  for (const row of outsideRows) {
    const fullRow = row.join(" ").trim()
    if (!fullRow) continue
    scanText(fullRow)
    for (const cell of row) {
      if (!cell.trim()) continue
      scanText(cell)
      for (const segment of cell.split(/[|,;]+/)) {
        if (segment.trim()) scanText(segment)
      }
    }
  }

  if (found.size > 1) {
    return { confirmedBankBin: null, confirmedBankName: null, hasConflictingBankBanners: true }
  }
  if (found.size === 1) {
    const [[bin, name]] = [...found.entries()]
    return { confirmedBankBin: bin, confirmedBankName: name, hasConflictingBankBanners: false }
  }
  return { confirmedBankBin: null, confirmedBankName: null, hasConflictingBankBanners: false }
}

/**
 * Extracts explicitly stated statement period ("Từ ngày … Đến ngày …"),
 * confirmed bank identity (strictly from preamble/footer text), export time,
 * foreign-currency flags, unplaced partial-day time markers, and opening/closing
 * balances from the PDF's outside-table rows.
 * NEVER derives period dates from transaction rows.
 */
export function extractPdfStatementMetadata(
  grid: readonly (readonly string[])[] | undefined,
  headerRowIndex: number,
  columns?: DetectedBankLayout["columns"],
  isHeaderless?: boolean
): ExtractedPdfMetadata {
  if (!grid || grid.length === 0) {
    return {
      period: null,
      openingBalance: null,
      closingBalance: null,
      hasUnreadableBalanceLabel: false,
      exportedAt: null,
      hasUnreadableExportTime: false,
      hasUnplacedTimeMarker: false,
      hasForeignCurrency: false,
      hasAmbiguousDirection: false,
      hasConflictingBankBanners: false,
      confirmedBankBin: null,
      confirmedBankName: null,
    }
  }

  // For headerless PDFs (`layout.headers.length === 0`), `headerRowIndex` points to `firstDataRow - 1`
  // which is still a preamble line — include it in `preamble` so partial-day/currency/balance lines aren't skipped.
  const preambleEnd = headerRowIndex >= 0 ? headerRowIndex + (isHeaderless ? 1 : 0) : 0
  const preamble = preambleEnd > 0 ? grid.slice(0, preambleEnd) : []
  const headerRow = !isHeaderless && headerRowIndex >= 0 ? (grid[headerRowIndex] ?? []) : []
  const bodyRows = grid.slice(Math.max(0, headerRowIndex + 1))

  // Identify trailing footer rows after the last dated transaction row.
  let lastDataRowOffset = -1
  for (let i = bodyRows.length - 1; i >= 0; i -= 1) {
    if (bodyRows[i].some((cell) => normalizeStatementDateForCsv(cell) !== null)) {
      lastDataRowOffset = i
      break
    }
  }
  const footerRows = lastDataRowOffset >= 0 ? bodyRows.slice(lastDataRowOffset + 1) : bodyRows
  const outsideRows = [...preamble, ...footerRows]

  // 1. Confirmed bank identity strictly from outside-table (preamble + footer) text (never column-header guesses).
  const { confirmedBankBin, confirmedBankName, hasConflictingBankBanners } = detectOutsideBankBanners(outsideRows)

  // 2. Foreign currency scan across outside-table rows, header row, per-row currency column, and money cells.
  // Strip "dak lak" (Vietnamese province name) before scanning so branches in Đắk Lắk are never misread as Lao Kip (LAK).
  const hasForeignCurrencyInText = (text: string): boolean => {
    const stripped = foldLabelText(text.normalize("NFKC")).replace(/\bdak\s+lak\b/g, " ")
    return FOREIGN_CURRENCY_RE.test(stripped) || /[$€£¥₩฿]/.test(text)
  }

  let hasForeignCurrency = [...outsideRows, headerRow].some((row) =>
    row.some((cell) => cell.trim() !== "" && hasForeignCurrencyInText(cell))
  )

  if (!hasForeignCurrency) {
    const currencyColIdx = headerRow.findIndex((cell) => matchesHeaderAliasSet(cell, CURRENCY_HEADERS))
    const moneyCols = columns
      ? [columns.debit, columns.credit, columns.amount, columns.balance].filter((idx): idx is number => idx !== null)
      : []
    const textColSet = new Set<number>(
      columns
        ? [columns.description, columns.ref, columns.counterpartyName, columns.counterpartyAccount].filter(
            (idx): idx is number => idx !== null
          )
        : []
    )

    for (const row of bodyRows) {
      if (currencyColIdx >= 0) {
        const ccy = foldLabelText((row[currencyColIdx] ?? "").normalize("NFKC"))
        if (ccy !== "" && ccy !== "vnd") {
          hasForeignCurrency = true
          break
        }
      }
      for (const colIdx of moneyCols) {
        const val = (row[colIdx] ?? "").trim()
        if (val !== "" && hasForeignCurrencyInText(val)) {
          hasForeignCurrency = true
          break
        }
      }
      if (!hasForeignCurrency) {
        for (let c = 0; c < row.length; c += 1) {
          if (textColSet.has(c)) continue
          const val = (row[c] ?? "").trim()
          if (val !== "" && STANDALONE_FOREIGN_CCY_RE.test(val)) {
            hasForeignCurrency = true
            break
          }
        }
      }
      if (hasForeignCurrency) break
    }
  }

  // 3. Extract stated period strictly from preamble rows.
  let period: StatedStatementPeriod | null = null
  let hasUnplacedTimeMarker = false

  const foldedPreambleLines = preamble.map((row) =>
    row
      .map((cell) => foldLabelText(cell.normalize("NFKC")))
      .filter(Boolean)
      .join(" | ")
  )

  let periodLineIndex = -1
  let periodRestLine: string | null = null
  let singleFromLineIndex = -1
  let singleFromRestLine: string | null = null
  let singleToLineIndex = -1
  let singleToRestLine: string | null = null

  for (let i = 0; i < foldedPreambleLines.length; i += 1) {
    const line = foldedPreambleLines[i]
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
      periodLineIndex = i
      const end = m.index + m[0].length
      periodRestLine =
        line.slice(0, m.index) + m[0].replace(PERIOD_DATE_STRIP_RE, " ") + line.slice(end).replace(/^[,.]/, " ")
      break
    }
    if ((fromTime !== null && !START_OF_DAY_RE.test(fromTime)) || (toTime !== null && !END_OF_DAY_RE.test(toTime))) {
      hasUnplacedTimeMarker = true
    }
  }

  if (!period) {
    let fromDay: string | null = null
    let toDay: string | null = null
    for (let i = 0; i < foldedPreambleLines.length; i += 1) {
      const line = foldedPreambleLines[i]
      const slice = line.slice(0, 300)
      if (!fromDay) {
        const m = SINGLE_FROM_RE.exec(slice)
        if (m) {
          if (m[2] !== undefined && !START_OF_DAY_RE.test(m[2])) {
            hasUnplacedTimeMarker = true
          } else {
            fromDay = normalizeDayOnly(m[1])
            singleFromLineIndex = i
            const end = m.index + m[0].length
            singleFromRestLine =
              line.slice(0, m.index) + m[0].replace(PERIOD_DATE_STRIP_RE, " ") + line.slice(end).replace(/^[,.]/, " ")
          }
        }
      }
      if (!toDay) {
        const m = SINGLE_TO_RE.exec(slice)
        if (m) {
          if (m[2] !== undefined && !END_OF_DAY_RE.test(m[2])) {
            hasUnplacedTimeMarker = true
          } else {
            toDay = normalizeDayOnly(m[1])
            singleToLineIndex = i
            const end = m.index + m[0].length
            singleToRestLine =
              line.slice(0, m.index) + m[0].replace(PERIOD_DATE_STRIP_RE, " ") + line.slice(end).replace(/^[,.]/, " ")
          }
        }
      }
    }
    if (fromDay && toDay && fromDay <= toDay) {
      period = { from: fromDay, to: toDay }
    }
  }

  // 4. Extract export time from preamble/footer rows.
  const exportTimeResult = extractExportTime(outsideRows)
  const exportedAt = exportTimeResult.status === "ok" ? exportTimeResult.value : null
  const hasUnreadableExportTime = exportTimeResult.status === "unreadable"

  // 5. Detect unplaced partial-day time markers outside the matched period and export timestamp clauses.
  const outsideFoldedLines = [
    ...foldedPreambleLines.map((line, i) => {
      if (i === periodLineIndex && periodRestLine !== null) return periodRestLine
      if (i === singleFromLineIndex && singleFromRestLine !== null) return singleFromRestLine
      if (i === singleToLineIndex && singleToRestLine !== null) return singleToRestLine
      return line
    }),
    ...footerRows.map((row) =>
      row
        .map((cell) => foldLabelText(cell.normalize("NFKC")))
        .filter(Boolean)
        .join(" | ")
    ),
  ]

  for (const line of outsideFoldedLines) {
    if (!line) continue
    if (TIME_RANGE_RE.test(line)) {
      hasUnplacedTimeMarker = true
      break
    }
    const withoutExport = stripExportTimestampClause(line)
    const cleaned = withoutExport.replace(WHOLE_DAY_RANGE_RE, " ").replace(DATE_ONLY_STRIP_RE, " ")
    // On opening/closing/total lines, money values may contain `.00` (e.g. `0.00`), so exempt ONLY
    // the dotted-time branch while still checking colon (`08:00`), `h`/`gio`, and `am`/`pm` times.
    const isBalanceOrTotalLine =
      OPENING_INLINE_RE.test(line) || CLOSING_INLINE_RE.test(line) || SUMMARY_TOTAL_INLINE_RE.test(line)
    if (isBalanceOrTotalLine ? ANY_NON_DOTTED_TIME_RE.test(cleaned) : ANY_TIME_RE.test(cleaned)) {
      hasUnplacedTimeMarker = true
      break
    }
  }

  // 6. Extract opening/closing balances from preamble + non-dated summary/footer rows
  // (never scan dated transaction rows so a transfer memo like "chuyen so du cuoi thang" cannot false-match).
  const dateColIdx = columns?.date ?? null
  const nonDatedBodyRows = bodyRows.filter((row) => {
    if (dateColIdx !== null) {
      return normalizeStatementDateForCsv(row[dateColIdx] ?? "") === null
    }
    return !row.some((cell) => normalizeStatementDateForCsv(cell) !== null)
  })
  const balanceScanRows = [...preamble, ...nonDatedBodyRows]
  const openingResult = extractLabelledBalance(balanceScanRows, OPENING_INLINE_RE)
  const closingResult = extractLabelledBalance(balanceScanRows, CLOSING_INLINE_RE)

  // 7. Detect ambiguous direction:
  // (a) Combined debit+credit header mapped to debit/credit (e.g. "Số tiền (Nợ/Có)", "Phát sinh nợ/có") even if `amount === null`.
  // (b) Unsigned single-amount + Direction/Nợ/Có column (excluding currency headers like "Loại tiền"),
  //     or any dated row falling back to an unsigned `amount` column without a stated opening balance.
  let hasAmbiguousDirection = false
  if (columns) {
    const isCombinedDebitCreditCell = (rawCell: string): boolean => {
      if (matchesHeaderAliasSet(rawCell, CURRENCY_HEADERS)) return false
      if (matchesHeaderAliasSet(rawCell, DIRECTION_HEADERS)) return true
      const folded = foldLabelText(rawCell.normalize("NFKC"))
      const hasDebitWord = /\b(?:no|ghi no|debit|dr)\b/.test(folded)
      const hasCreditWord = /\b(?:co|ghi co|credit|cr)\b/.test(folded)
      return hasDebitWord && hasCreditWord
    }
    if (
      (columns.debit !== null && isCombinedDebitCreditCell(headerRow[columns.debit] ?? "")) ||
      (columns.credit !== null && isCombinedDebitCreditCell(headerRow[columns.credit] ?? ""))
    ) {
      hasAmbiguousDirection = true
    }
  }
  if (!hasAmbiguousDirection && columns && columns.amount !== null) {
    const hasDirectionHeader = headerRow.some(
      (cell) => !matchesHeaderAliasSet(cell, CURRENCY_HEADERS) && matchesHeaderAliasSet(cell, DIRECTION_HEADERS)
    )
    if (hasDirectionHeader) {
      hasAmbiguousDirection = true
    } else {
      const hasOpening = openingResult.status === "ok"
      for (const row of bodyRows) {
        if (dateColIdx !== null && normalizeStatementDateForCsv(row[dateColIdx] ?? "") === null) continue
        const debitVal = columns.debit !== null ? parseStatementVnd((row[columns.debit] ?? "").trim()) : null
        const creditVal = columns.credit !== null ? parseStatementVnd((row[columns.credit] ?? "").trim()) : null
        if ((debitVal !== null && debitVal !== 0) || (creditVal !== null && creditVal !== 0)) continue
        const rawAmt = (row[columns.amount] ?? "").trim()
        if (!rawAmt || rawAmt === "-" || rawAmt === "—" || rawAmt === "–") continue
        if (!EXPLICIT_SIGNED_AMOUNT_RE.test(rawAmt) && !hasOpening) {
          hasAmbiguousDirection = true
          break
        }
      }
    }
  }

  return {
    period,
    openingBalance: openingResult.status === "ok" ? openingResult.value : null,
    closingBalance: closingResult.status === "ok" ? closingResult.value : null,
    hasUnreadableBalanceLabel: openingResult.status === "unreadable" || closingResult.status === "unreadable",
    exportedAt,
    hasUnreadableExportTime,
    hasUnplacedTimeMarker,
    hasForeignCurrency,
    hasAmbiguousDirection,
    hasConflictingBankBanners,
    confirmedBankBin,
    confirmedBankName,
  }
}

/**
 * Audits raw PDF body rows against the exported bridge rows to catch:
 * 1. Dated transaction rows silently dropped as summary rows or empty-money rows.
 * 2. Orphan undated text rows between the header and the first dated transaction
 *    (which can occur on vertically centred PDF cells).
 * 3. Rows with both debit & credit non-zero, or negative debit/credit cells
 *    (which the server's `universal-vn` parser strictly refuses).
 */
function auditRawGridBodyRows(
  grid: readonly (readonly string[])[] | undefined,
  layout: DetectedBankLayout,
  exportedRowCount: number
): { unaccountedDatedRowCount: number; rawInvalidMoneyRowCount: number } {
  if (!grid || grid.length === 0 || layout.columns.date === null) {
    return { unaccountedDatedRowCount: 0, rawInvalidMoneyRowCount: 0 }
  }

  const headerRow = layout.headerRowIndex >= 0 ? (grid[layout.headerRowIndex] ?? []) : []
  const feeVatCols: number[] = []
  headerRow.forEach((cell, idx) => {
    if (matchesHeaderAliasSet(cell, FEE_VAT_HEADERS)) {
      feeVatCols.push(idx)
    }
  })

  const bodyRows = grid.slice(Math.max(0, layout.headerRowIndex + 1))
  let lastDatedBodyIdx = -1
  for (let i = bodyRows.length - 1; i >= 0; i -= 1) {
    if (normalizeStatementDateForCsv(bodyRows[i][layout.columns.date] ?? "") !== null) {
      lastDatedBodyIdx = i
      break
    }
  }

  let rawDatedRowCount = 0
  let rawInvalidMoneyRowCount = 0
  let orphanUndatedRows = 0

  for (let i = 0; i < bodyRows.length; i += 1) {
    const row = bodyRows[i]
    const dateCell = row[layout.columns.date] ?? ""
    if (normalizeStatementDateForCsv(dateCell) === null) {
      // Count any non-empty, non-summary undated row appearing before or between dated transaction rows.
      if (i < lastDatedBodyIdx && row.some((c) => c.trim() !== "")) {
        const joined = foldLabelText(row.join(" ").normalize("NFKC"))
        if (!OPENING_INLINE_RE.test(joined) && !CLOSING_INLINE_RE.test(joined)) {
          orphanUndatedRows += 1
        }
      }
      continue
    }

    rawDatedRowCount += 1

    const isPlaceholder = (v: string) => !v || v === "-" || v === "—" || v === "–" || v === "N/A"
    const debitIdx = layout.columns.debit
    const creditIdx = layout.columns.credit
    const amountIdx = layout.columns.amount
    const balanceIdx = layout.columns.balance

    let hasUnreadableMoneyCell = false
    for (const colIdx of [debitIdx, creditIdx, amountIdx, balanceIdx]) {
      if (colIdx === null) continue
      const rawCell = (row[colIdx] ?? "").trim()
      if (!isPlaceholder(rawCell) && parseStatementVnd(rawCell) === null) {
        hasUnreadableMoneyCell = true
        break
      }
    }

    if (hasUnreadableMoneyCell) {
      rawInvalidMoneyRowCount += 1
    } else if (debitIdx !== null || creditIdx !== null) {
      const debitRaw = debitIdx !== null ? (row[debitIdx] ?? "").trim() : ""
      const creditRaw = creditIdx !== null ? (row[creditIdx] ?? "").trim() : ""
      const debitVal = debitRaw ? parseStatementVnd(debitRaw) : null
      const creditVal = creditRaw ? parseStatementVnd(creditRaw) : null

      if ((debitVal !== null && debitVal < 0) || (creditVal !== null && creditVal < 0)) {
        rawInvalidMoneyRowCount += 1
      } else if (debitVal !== null && debitVal > 0 && creditVal !== null && creditVal > 0) {
        rawInvalidMoneyRowCount += 1
      }
    }

    // Reject rows carrying non-zero or unreadable fee/VAT column values since client ColumnMapping omits them.
    if (feeVatCols.length > 0) {
      let hasFeeOrVat = false
      for (const colIdx of feeVatCols) {
        const rawFee = (row[colIdx] ?? "").trim()
        if (!rawFee || rawFee === "-" || rawFee === "—" || rawFee === "–") continue
        const parsedFee = parseStatementVnd(rawFee)
        if (parsedFee === null || parsedFee !== 0) {
          hasFeeOrVat = true
          break
        }
      }
      if (hasFeeOrVat) {
        rawInvalidMoneyRowCount += 1
      }
    }
  }

  return {
    unaccountedDatedRowCount: Math.abs(rawDatedRowCount - exportedRowCount) + orphanUndatedRows,
    rawInvalidMoneyRowCount,
  }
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
 * Compares the confirmed bank BIN from the PDF preamble against the selected
 * receiving account's bank BIN. Returns a plain-Vietnamese warning when both
 * are known 6-digit Vietnamese bank BINs and differ, otherwise `null`.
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
 * Builds an unambiguous bank banner line for a confirmed 6-digit Vietnamese bank BIN
 * so `universal-vn`'s server-side `assertBankBannerConsistent` enforces wrong-bank
 * rejection even if client checks are bypassed.
 */
function buildBankBannerText(confirmedBankBin: string | null): string | null {
  if (!confirmedBankBin || !SIX_DIGIT_BIN_RE.test(confirmedBankBin)) return null
  const bank = bankByBin(confirmedBankBin)
  if (!bank) return null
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
  let matcherWarningRowCount = 0
  let inboundCount = 0
  let outboundCount = 0
  let matchedGvCount = 0
  let totalInboundVnd = ZERO
  let totalOutboundVnd = ZERO

  for (const row of checkResult.rows) {
    if (row.warnings && row.warnings.length > 0) {
      matcherWarningRowCount += 1
    }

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
  const isHeaderless = layout.headers.length === 0
  const extractedMeta = extractPdfStatementMetadata(
    options.rawGrid,
    layout.headerRowIndex,
    layout.columns,
    isHeaderless
  )
  const bodyAudit = auditRawGridBodyRows(options.rawGrid, layout, exportedRows.length)

  const hasBalanceColumn = layout.columns.balance !== null
  const balanceCheck = verifyBigIntRunningBalance(exportedRows, hasBalanceColumn, {
    openingBalance: extractedMeta.openingBalance,
    closingBalance: extractedMeta.closingBalance,
  })
  const hasCompleteBalances = exportedRows.length > 0 && balanceCheck.missingBalanceRowCount === 0

  // Confirmed bank identity comes strictly from PDF preamble text — never from column-header guesses.
  const confirmedBankBin = extractedMeta.confirmedBankBin
  const detectedBankBin = confirmedBankBin ?? layout.bankBin ?? null
  const detectedBankName =
    extractedMeta.confirmedBankName ??
    (layout.bankId === "generic" ? "Chuẩn chung ngân hàng Việt Nam" : layout.bankName || "Ngân hàng Việt Nam")

  const bankMismatch = evaluateBankMismatch({
    detectedBankBin: confirmedBankBin,
    detectedBankName,
    selectedAccountBankBin: options.selectedAccountBankBin,
  })

  const truncated = Boolean(checkResult.summary.truncated || checkResult.pdfMeta?.truncatedByPages)
  const skippedByMatcherCount = checkResult.summary.skippedInvalidRows
  const unaccountedDatedRowCount = bodyAudit.unaccountedDatedRowCount
  const invalidMoneyRowCount = Math.max(matcherWarningRowCount, bodyAudit.rawInvalidMoneyRowCount)
  const totalSkippedRows =
    skippedByMatcherCount + skippedInvalidDateCount + skippedInvalidAmountCount + unaccountedDatedRowCount

  const hasAmbiguousContinuation = Boolean(checkResult.pdfMeta?.hasAmbiguousContinuation)
  const hasDescriptionColumn = layout.columns.description !== null

  // Guard against value-date column overriding a separate transaction-date column (e.g. "Ngày hiệu lực | Ngày giao dịch").
  const headerRowForDateCheck =
    options.rawGrid && layout.headerRowIndex >= 0 ? (options.rawGrid[layout.headerRowIndex] ?? []) : []
  const chosenDateHeader = layout.columns.date !== null ? (headerRowForDateCheck[layout.columns.date] ?? "") : ""
  const hasAmbiguousDateColumn =
    layout.columns.date !== null &&
    matchesHeaderAliasSet(chosenDateHeader, VALUE_DATE_HEADERS) &&
    headerRowForDateCheck.some(
      (cell, idx) => idx !== layout.columns.date && matchesHeaderAliasSet(cell, TRANSACTION_DATE_HEADERS)
    )

  // Whether all PDF-intrinsic integrity checks pass (independent of which receiving account is currently selected).
  // When any PDF-intrinsic check fails, omit the "Từ ngày … Đến ngày …" line from the downloadable CSV backup
  // so a blocked PDF can NEVER be bypassed by downloading and re-uploading its CSV backup.
  const isPdfIntegrityValid =
    exportedRows.length > 0 &&
    !truncated &&
    totalSkippedRows === 0 &&
    invalidMoneyRowCount === 0 &&
    extractedMeta.period !== null &&
    !extractedMeta.hasUnreadableBalanceLabel &&
    !extractedMeta.hasUnreadableExportTime &&
    !extractedMeta.hasUnplacedTimeMarker &&
    !extractedMeta.hasForeignCurrency &&
    !extractedMeta.hasAmbiguousDirection &&
    !extractedMeta.hasConflictingBankBanners &&
    !hasAmbiguousContinuation &&
    hasDescriptionColumn &&
    !hasAmbiguousDateColumn &&
    hasCompleteBalances &&
    balanceCheck.status !== "discrepancy"

  // Preamble rows preserve confirmed bank identity, stated statement period,
  // export time, and stated opening/closing balances so server-side
  // universal-vn & normalizeStatement enforce every money-safety invariant.
  const preambleLines: string[] = []
  const bannerText = buildBankBannerText(confirmedBankBin)
  if (bannerText) {
    preambleLines.push([formatBridgeTextCell("Ngân hàng"), formatBridgeTextCell(bannerText)].join(","))
  }
  if (isPdfIntegrityValid && extractedMeta.period) {
    preambleLines.push(
      [
        formatBridgeTextCell("Từ ngày"),
        formatBridgeTextCell(extractedMeta.period.from),
        formatBridgeTextCell("Đến ngày"),
        formatBridgeTextCell(extractedMeta.period.to),
      ].join(",")
    )
  }
  if (extractedMeta.exportedAt) {
    preambleLines.push([formatBridgeTextCell("Ngày xuất"), formatBridgeTextCell(extractedMeta.exportedAt)].join(","))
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

  const canSubmit = isPdfIntegrityValid && bankMismatch === null

  return {
    csv,
    csvFileName,
    csvByteLength,
    summary: {
      detectedBankId: layout.bankId,
      confirmedBankBin,
      detectedBankBin,
      detectedBankName,
      bankMismatch,
      statedPeriod: extractedMeta.period,
      exportedAt: extractedMeta.exportedAt,
      openingBalance: extractedMeta.openingBalance,
      closingBalance: extractedMeta.closingBalance,
      hasUnreadableBalanceLabel: extractedMeta.hasUnreadableBalanceLabel,
      hasUnreadableExportTime: extractedMeta.hasUnreadableExportTime,
      hasUnplacedTimeMarker: extractedMeta.hasUnplacedTimeMarker,
      hasForeignCurrency: extractedMeta.hasForeignCurrency,
      hasAmbiguousDirection: extractedMeta.hasAmbiguousDirection,
      hasConflictingBankBanners: extractedMeta.hasConflictingBankBanners,
      hasAmbiguousContinuation,
      hasDescriptionColumn,
      hasAmbiguousDateColumn,
      rowCount: exportedRows.length,
      inboundCount,
      outboundCount,
      matchedGvCount,
      totalInboundVnd,
      totalOutboundVnd,
      skippedInvalidDateCount,
      skippedInvalidAmountCount,
      skippedByMatcherCount,
      unaccountedDatedRowCount,
      invalidMoneyRowCount,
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
