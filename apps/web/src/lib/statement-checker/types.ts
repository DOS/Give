/**
 * Pure browser-side types and constants for `/kiem-tra-sao-ke` (DOS/Give#528, DOS/Give#594).
 *
 * Strict client-boundary invariant:
 * - Zero imports from `@/server/*` or `@/lib/supabase`.
 * - Every file operation happens 100% locally in browser memory.
 */

export const MAX_STATEMENT_FILE_BYTES = 5 * 1024 * 1024 // 5 MB (CSV/TSV/XLSX)
export const MAX_PDF_STATEMENT_FILE_BYTES = 15 * 1024 * 1024 // 15 MB (PDF)
export const MAX_PDF_PAGES = 150
export const MAX_PARSED_ROWS = 5_000
export const MAX_DISPLAY_ROWS = 100

export type SampleBankId = "mb" | "vcb" | "bidv" | "acb" | "tcb" | "vpbank" | "tpbank" | "vietinbank" | "sacombank"
export type BankId = SampleBankId | "generic" | (string & {})

export type DetectionMethod = "dedicated" | "header-generic" | "content-math" | "ai-override"

export type StatementSourceKind = "sample" | "local_file"

export type CsvDelimiter = "," | ";" | "\t"
export type CsvEncoding = "utf-8" | "utf-8-bom" | "utf-16le-bom"

export interface CsvParseResult {
  rows: string[][]
  delimiter: CsvDelimiter
  encoding: CsvEncoding
  truncated: boolean
  totalRawRows: number
}

export interface ColumnMapping {
  date: number | null
  debit: number | null
  credit: number | null
  amount: number | null
  balance: number | null
  ref: number | null
  description: number | null
  counterpartyName: number | null
  counterpartyAccount: number | null
}

export interface DetectedBankLayout {
  bankId: BankId
  bankName: string
  /** Six-digit NAPAS bank BIN when matched against the 47-bank catalog, otherwise null. */
  bankBin?: string | null
  /** How the column layout was determined. */
  detectionMethod?: DetectionMethod
  confidence: "high" | "medium" | "fallback"
  headerRowIndex: number
  columns: ColumnMapping
  headers: string[]
}

export interface StatementPreview {
  headers: string[]
  sampleRows: string[][]
  totalRows: number
  columnCount: number
}

export type MatchStatus = "matched_gv" | "unmatched_in" | "outbound"
export type StatementFilter = "all" | MatchStatus
export type GvCodeKind = "checksum" | "demo"

export type BalanceStatus = "continuous" | "discrepancy" | "no_balance_column" | "insufficient_rows"
export type BalanceOrder = "oldest_first" | "newest_first" | "unknown"

export interface BalanceDiscrepancy {
  /** 1-based data row index where the running balance diverged. */
  rowNumber: number
  expectedVnd: number
  actualVnd: number
  deltaVnd: number
}

export interface ParsedStatementRow {
  id: string
  /** 1-based index among parsed transaction rows. */
  rowNumber: number
  dateText: string
  direction: "in" | "out"
  /** Always positive integer VND amount. */
  amountVnd: number
  /** Integer VND running balance when present on the statement, otherwise null. */
  balanceVnd: number | null
  refNo: string | null
  rawDescription: string
  maskedDescription: string
  /** Precomputed NFD-normalized search haystack using masked PII fields (Decree 13 safe). */
  searchTextMasked?: string
  /** Precomputed NFD-normalized search haystack using raw unmasked fields (local toggle). */
  searchTextRaw?: string
  counterpartyName: string | null
  counterpartyAccountRaw: string | null
  counterpartyAccountMasked: string | null
  gvCodes: string[]
  primaryGvCode: string | null
  gvCodeKind: GvCodeKind | null
  matchStatus: MatchStatus
  piiRedactionCount: number
  warnings: string[]
}

export interface StatementSummary {
  totalRows: number
  matchedGvCount: number
  unmatchedInboundCount: number
  outboundCount: number
  totalInboundVnd: number
  matchedGvVnd: number
  unmatchedInboundVnd: number
  totalOutboundVnd: number
  balanceStatus: BalanceStatus
  balanceOrder: BalanceOrder
  balanceCheckedTransitions: number
  balanceDiscrepancies: BalanceDiscrepancy[]
  piiRedactedRowsCount: number
  piiRedactedItemsCount: number
  skippedInvalidRows: number
  truncated: boolean
}

export interface PdfExtractionProgress {
  currentPage: number
  totalPages: number
}

export interface PdfDocumentMeta {
  totalPages: number
  processedPages: number
  truncatedByPages: boolean
  /** True when a wrapped continuation line sat closer to (or ambiguously between) the next dated row, e.g. vertically centred PDF cells. */
  hasAmbiguousContinuation?: boolean
}

export interface LocalStatementGridResult {
  grid: string[][]
  truncatedByParser?: boolean
  pdfMeta?: PdfDocumentMeta
}

export interface StatementCheckResult {
  sourceKind: StatementSourceKind
  sourceLabel: string
  fileName: string | null
  layout: DetectedBankLayout
  rows: ParsedStatementRow[]
  summary: StatementSummary
  pdfMeta?: PdfDocumentMeta
}

export interface SampleBankPreset {
  id: SampleBankId
  bankName: string
  shortLabel: string
  accountLabel: string
  periodLabel: string
  description: string
  csv: string
}

export type StatementCheckerErrorCode =
  | "FILE_TOO_LARGE"
  | "UNSUPPORTED_FORMAT"
  | "EMPTY_FILE"
  | "NO_HEADER_FOUND"
  | "PARSE_FAILED"
  | "PDF_ENCRYPTED"
  | "PDF_SCANNED_NO_TEXT"
  | "ABORTED"

export class StatementCheckerError extends Error {
  readonly code: StatementCheckerErrorCode

  constructor(code: StatementCheckerErrorCode, message: string) {
    super(message)
    this.name = "StatementCheckerError"
    this.code = code
  }
}
