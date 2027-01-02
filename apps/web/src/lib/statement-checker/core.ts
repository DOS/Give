/**
 * Lightweight core entrypoint for Give's in-browser statement checker
 * (DOS/Give#1177).
 *
 * Excludes the 9-bank CSV sample payloads (`./samples`) and the heavy PDF table
 * extractor (`./pdf-table-extractor`) so client routes like `/kiem-tra-sao-ke`
 * do not eagerly bundle them on initial page load. `.xlsx` and `.pdf` parsers
 * are loaded strictly on demand via dynamic `import()`.
 */

import { detectBankLayout, normalizeHeaderText } from "./bank-detector"
import { parseCsvBytes, parseCsvText, parsePastedStatementText } from "./csv-parser"
import { maskAccountNumber, maskStatementDescription } from "./privacy-masker"
import { reconcileStatementGrid } from "./reconciliation-matcher"
import {
  MAX_PARSED_ROWS,
  MAX_PDF_STATEMENT_FILE_BYTES,
  MAX_STATEMENT_FILE_BYTES,
  StatementCheckerError,
  type ColumnMapping,
  type DetectedBankLayout,
  type LocalStatementGridResult,
  type ParsedStatementRow,
  type PdfDocumentMeta,
  type PdfExtractionProgress,
  type SampleBankId,
  type SampleBankPreset,
  type StatementCheckResult,
  type StatementFilter,
  type StatementPreview,
  type StatementSourceKind,
} from "./types"

export * from "./bank-detector"
export * from "./column-inference"
export * from "./csv-parser"
export * from "./privacy-masker"
export * from "./reconciliation-matcher"
export * from "./types"

export type SampleBankChipMeta = Omit<SampleBankPreset, "csv">

/**
 * Lightweight metadata for the 9 1-tap demo bank chips (without CSV payloads)
 * so `/kiem-tra-sao-ke` renders all 9 chips immediately while deferring
 * `samples.ts` CSV payloads until a non-default bank chip is selected.
 */
export const STATEMENT_SAMPLE_CHIPS: readonly SampleBankChipMeta[] = [
  {
    id: "mb",
    bankName: "MB Bank",
    shortLabel: "MB Bank",
    accountLabel: "DEMO-93-GIVE-2026",
    periodLabel: "01/11/2026 – 10/11/2026",
    description: "Bố cục sao kê CSV MB Bank (Phát sinh nợ / Phát sinh có / Số dư), thứ tự cũ → mới.",
  },
  {
    id: "vcb",
    bankName: "Vietcombank",
    shortLabel: "Vietcombank",
    accountLabel: "DEMO-93-GIVE-2026",
    periodLabel: "02/11/2026 – 12/11/2026",
    description: "Bố cục sao kê Vietcombank (Số CT / Ghi nợ / Ghi có / Nội dung chi tiết), thứ tự mới → cũ.",
  },
  {
    id: "bidv",
    bankName: "BIDV",
    shortLabel: "BIDV",
    accountLabel: "DEMO-93-GIVE-2026",
    periodLabel: "03/11/2026 – 14/11/2026",
    description: "Bố cục sao kê BIDV (Số tham chiếu / Số tiền ghi nợ / Số tiền ghi có / Tài khoản đối ứng).",
  },
  {
    id: "acb",
    bankName: "ACB",
    shortLabel: "ACB",
    accountLabel: "DEMO-93-GIVE-2026",
    periodLabel: "04/11/2026 – 15/11/2026",
    description:
      "Bố cục sao kê ACB (Mã giao dịch / Số tiền rút / Số tiền gửi / Diễn giải) phân tách bằng dấu chấm phẩy.",
  },
  {
    id: "tcb",
    bankName: "Techcombank",
    shortLabel: "Techcombank",
    accountLabel: "DEMO-93-GIVE-2026",
    periodLabel: "05/11/2026 – 16/11/2026",
    description: "Bố cục sao kê song ngữ Techcombank Business (Nợ/Debit · Có/Credit · Số dư/Running Balance).",
  },
  {
    id: "vpbank",
    bankName: "VPBank",
    shortLabel: "VPBank",
    accountLabel: "DEMO-93-GIVE-2026",
    periodLabel: "06/11/2026 – 17/11/2026",
    description:
      "Bố cục sao kê VPBank NEO (Ngày thực hiện / Nội dung chuyển khoản / Rút ra / Nộp vào / Số dư khả dụng).",
  },
  {
    id: "tpbank",
    bankName: "TPBank",
    shortLabel: "TPBank",
    accountLabel: "DEMO-93-GIVE-2026",
    periodLabel: "07/11/2026 – 18/11/2026",
    description:
      "Bố cục sao kê TPBank eBank (Thời gian giao dịch / Tiền ra / Tiền vào / Số dư sau giao dịch / Đối ứng).",
  },
  {
    id: "vietinbank",
    bankName: "VietinBank",
    shortLabel: "VietinBank",
    accountLabel: "DEMO-93-GIVE-2026",
    periodLabel: "08/11/2026 – 19/11/2026",
    description:
      "Bố cục sao kê VietinBank eFAST (Ngày hạch toán / Số tiền nợ / Số tiền có / Mô tả giao dịch), thứ tự mới → cũ.",
  },
  {
    id: "sacombank",
    bankName: "Sacombank",
    shortLabel: "Sacombank",
    accountLabel: "DEMO-93-GIVE-2026",
    periodLabel: "09/11/2026 – 20/11/2026",
    description:
      "Bố cục sao kê Sacombank iBanking (Ngày chứng từ / Rút tiền / Nộp tiền / Số dư cuối / Chi tiết giao dịch).",
  },
] as const

export function getSampleBankChipMeta(bankId: SampleBankId): SampleBankChipMeta {
  return STATEMENT_SAMPLE_CHIPS.find((chip) => chip.id === bankId) ?? STATEMENT_SAMPLE_CHIPS[0]
}

const SUPPORTED_TEXT_EXTENSIONS = new Set([".csv", ".tsv", ".txt"])
const SUPPORTED_XLSX_EXTENSIONS = new Set([".xlsx"])
const SUPPORTED_PDF_EXTENSIONS = new Set([".pdf"])

const FOREIGN_CURRENCY_PREAMBLE_REGEX =
  /\b(?:currency|loai tien|don vi tien te|tien te)\s+(?:usd|eur|gbp|jpy|sgd|aud|cad|chf|krw|cny|thb|hkd)\b/
const FOREIGN_CURRENCY_HEADER_REGEX = /\b(?:usd|eur|gbp|jpy|sgd|aud|cad|chf|krw|cny|thb|hkd)\b/

function fileExtension(name: string): string {
  const idx = name.lastIndexOf(".")
  if (idx < 0) return ""
  return name.slice(idx).toLowerCase()
}

function pad2(n: number): string {
  return String(n).padStart(2, "0")
}

/** Formats an Excel Date object (whose UTC fields represent wall-clock date/time) to Vietnamese display text. */
function formatExcelDate(date: Date): string {
  if (!Number.isFinite(date.getTime())) return ""
  const dd = pad2(date.getUTCDate())
  const mm = pad2(date.getUTCMonth() + 1)
  const yyyy = date.getUTCFullYear()
  const hh = date.getUTCHours()
  const min = date.getUTCMinutes()
  if (hh === 0 && min === 0 && date.getUTCSeconds() === 0) {
    return `${dd}/${mm}/${yyyy}`
  }
  return `${dd}/${mm}/${yyyy} ${pad2(hh)}:${pad2(min)}`
}

function stringifySheetCell(cell: unknown): string {
  if (cell === null || cell === undefined) return ""
  if (cell instanceof Date) return formatExcelDate(cell)
  if (typeof cell === "number") {
    return Number.isFinite(cell) ? String(cell) : ""
  }
  if (typeof cell === "boolean") return cell ? "TRUE" : "FALSE"
  return String(cell)
}

function assertVndCurrency(grid: readonly (readonly string[])[], layout: DetectedBankLayout): void {
  const preambleEnd = Math.max(
    0,
    layout.headerRowIndex + (layout.headers.length === 0 && layout.headerRowIndex >= 0 ? 1 : 0)
  )
  const preambleText = grid
    .slice(0, preambleEnd)
    .flatMap((row) => row)
    .map((cell) => normalizeHeaderText(cell))
    .join(" ")

  if (FOREIGN_CURRENCY_PREAMBLE_REGEX.test(preambleText)) {
    throw new StatementCheckerError(
      "UNSUPPORTED_FORMAT",
      "Công cụ chỉ hỗ trợ đối soát sao kê tiền tệ VND. Tệp sao kê ngoại tệ hiện chưa được hỗ trợ."
    )
  }

  const headerRow = layout.headerRowIndex >= 0 ? (grid[layout.headerRowIndex] ?? []) : []
  const moneyColIndices = [
    layout.columns.debit,
    layout.columns.credit,
    layout.columns.amount,
    layout.columns.balance,
  ].filter((idx): idx is number => idx !== null)

  for (const colIdx of moneyColIndices) {
    const headerCell = normalizeHeaderText(headerRow[colIdx] ?? "")
    if (headerCell && FOREIGN_CURRENCY_HEADER_REGEX.test(headerCell)) {
      throw new StatementCheckerError(
        "UNSUPPORTED_FORMAT",
        "Công cụ chỉ hỗ trợ đối soát sao kê tiền tệ VND. Tệp sao kê ngoại tệ hiện chưa được hỗ trợ."
      )
    }
  }
}

function validateOverrideLayout(
  grid: readonly (readonly string[])[],
  override: DetectedBankLayout
): DetectedBankLayout {
  if (grid.length === 0) {
    throw new StatementCheckerError("EMPTY_FILE", "Tệp sao kê trống hoặc không có dòng dữ liệu nào.")
  }

  if (
    !Number.isInteger(override.headerRowIndex) ||
    override.headerRowIndex < -1 ||
    override.headerRowIndex >= grid.length
  ) {
    throw new StatementCheckerError(
      "PARSE_FAILED",
      "Cấu hình hàng tiêu đề (headerRowIndex) nằm ngoài phạm vi tệp sao kê."
    )
  }

  let maxCols = 0
  for (let i = Math.max(0, override.headerRowIndex); i < grid.length; i += 1) {
    if (grid[i].length > maxCols) maxCols = grid[i].length
  }

  const cols = override.columns
  const roleEntries = Object.entries(cols) as [keyof ColumnMapping, number | null][]
  for (const [, colIdx] of roleEntries) {
    if (colIdx === null) continue
    if (!Number.isInteger(colIdx) || colIdx < 0 || colIdx >= maxCols) {
      throw new StatementCheckerError("PARSE_FAILED", "Cấu hình chỉ số cột nằm ngoài phạm vi bảng dữ liệu sao kê.")
    }
  }

  const hasMoneyColumn = cols.debit !== null || cols.credit !== null || cols.amount !== null
  if (!hasMoneyColumn) {
    throw new StatementCheckerError(
      "PARSE_FAILED",
      "Cấu hình cột phải chỉ định tối thiểu một cột số tiền (phát sinh nợ, phát sinh có hoặc số tiền)."
    )
  }

  if (cols.debit !== null && cols.credit !== null && cols.debit === cols.credit) {
    throw new StatementCheckerError("PARSE_FAILED", "Cột phát sinh nợ và phát sinh có không được trùng nhau.")
  }

  if (
    cols.balance !== null &&
    (cols.balance === cols.debit || cols.balance === cols.credit || cols.balance === cols.amount)
  ) {
    throw new StatementCheckerError("PARSE_FAILED", "Cột số dư không được trùng với cột số tiền giao dịch.")
  }

  return {
    ...override,
    detectionMethod: override.detectionMethod ?? "ai-override",
    bankBin: override.bankBin ?? null,
    headers:
      override.headers.length > 0
        ? override.headers
        : override.headerRowIndex >= 0
          ? (grid[override.headerRowIndex] ?? []).map((cell) => cell.trim())
          : [],
  }
}

/**
 * Extracts a compact, Decree 13 PII-masked preview of the first few non-empty rows of a
 * statement grid so optional column-mapping helpers never see raw phone/CCCD/account numbers.
 */
export function extractAnonymizedPreview(grid: readonly (readonly string[])[], maxRows = 5): StatementPreview {
  const nonEmpty = grid.filter((row) => row.some((cell) => cell.trim() !== ""))
  if (nonEmpty.length === 0) {
    return { headers: [], sampleRows: [], totalRows: 0, columnCount: 0 }
  }

  const limit = Math.max(1, Math.min(maxRows, 20))
  const maskCell = (cell: string) => maskStatementDescription(cell.trim()).masked.slice(0, 120)

  const headers = nonEmpty[0].map(maskCell)
  const sampleRows = nonEmpty.slice(1, 1 + limit).map((row) => row.map(maskCell))
  let columnCount = headers.length
  for (const row of sampleRows) {
    if (row.length > columnCount) columnCount = row.length
  }

  return {
    headers,
    sampleRows,
    totalRows: nonEmpty.length,
    columnCount,
  }
}

/**
 * Analyzes an already-parsed 2D string grid (from CSV, XLSX, or PDF) 100% locally in memory.
 */
export function analyzeStatementGrid(
  grid: readonly (readonly string[])[],
  options: {
    sourceKind: StatementSourceKind
    sourceLabel: string
    fileName?: string | null
    truncatedByParser?: boolean
    maxRows?: number
    overrideLayout?: DetectedBankLayout
    pdfMeta?: PdfDocumentMeta
  }
): StatementCheckResult {
  const layout = options.overrideLayout
    ? validateOverrideLayout(grid, options.overrideLayout)
    : detectBankLayout(grid, { fileName: options.fileName })

  assertVndCurrency(grid, layout)

  const { rows, summary } = reconcileStatementGrid(grid, layout, {
    truncatedByParser: options.truncatedByParser,
    maxRows: options.maxRows,
  })

  if (rows.length === 0) {
    throw new StatementCheckerError(
      "EMPTY_FILE",
      "Đã nhận diện cấu trúc cột nhưng không tìm thấy dòng giao dịch VND hợp lệ nào (có số tiền phát sinh nợ/có khác 0)."
    )
  }

  const indexedRows: ParsedStatementRow[] = rows.map((row) => {
    const maskedDescription = row.maskedDescription ?? maskStatementDescription(row.rawDescription).masked
    const counterpartyAccountMasked =
      row.counterpartyAccountMasked !== undefined
        ? row.counterpartyAccountMasked
        : maskAccountNumber(row.counterpartyAccountRaw)
    const prepared: ParsedStatementRow = {
      ...row,
      maskedDescription,
      counterpartyAccountMasked,
    }
    prepared.searchTextMasked = buildRowSearchHaystack(prepared, true)
    prepared.searchTextRaw = buildRowSearchHaystack(prepared, false)
    return prepared
  })

  return {
    sourceKind: options.sourceKind,
    sourceLabel: options.sourceLabel,
    fileName: options.fileName ?? null,
    layout,
    rows: indexedRows,
    summary,
    ...(options.pdfMeta ? { pdfMeta: options.pdfMeta } : {}),
  }
}

/**
 * Parses and reconciles a CSV/TSV string 100% locally in memory.
 */
export function analyzeStatementCsv(
  csvText: string,
  options: {
    sourceKind: StatementSourceKind
    sourceLabel: string
    fileName?: string | null
    maxRows?: number
    overrideLayout?: DetectedBankLayout
  }
): StatementCheckResult {
  const parsed = parseCsvText(csvText, { maxRows: options.maxRows })
  return analyzeStatementGrid(parsed.rows, {
    ...options,
    truncatedByParser: parsed.truncated,
  })
}

/**
 * Normalizes, parses, and reconciles statement rows pasted directly from Excel,
 * Google Sheets, or Zalo (TSV/CSV) 100% locally in browser memory.
 */
export function analyzeStatementPaste(
  pastedText: string,
  options: {
    sourceLabel?: string
    maxRows?: number
    overrideLayout?: DetectedBankLayout
  } = {}
): { result: StatementCheckResult; delimiter: "\t" | "," | ";" } {
  const parsed = parsePastedStatementText(pastedText, { maxRows: options.maxRows })
  const result = analyzeStatementGrid(parsed.rows, {
    sourceKind: "local_file",
    sourceLabel: options.sourceLabel ?? "Dữ liệu dán trực tiếp (chỉ xử lý cục bộ)",
    fileName: null,
    truncatedByParser: parsed.truncated,
    maxRows: options.maxRows,
    overrideLayout: options.overrideLayout,
  })
  return { result, delimiter: parsed.delimiter }
}

/**
 * Extracts a 2D statement grid from a local `.csv`, `.tsv`, `.txt`, `.xlsx`, or `.pdf` file
 * 100% inside the browser — zero network requests, zero server uploads.
 *
 * `.xlsx` (`read-excel-file/browser`) and `.pdf` (`./pdf-parser` / `pdfjs-dist`) are loaded
 * strictly on demand via dynamic `import()` so initial page load pays 0 extra bytes.
 */
export async function extractLocalStatementGrid(
  file: File,
  options: {
    signal?: AbortSignal
    onProgress?: (progress: PdfExtractionProgress) => void
  } = {}
): Promise<LocalStatementGridResult> {
  if (options.signal?.aborted) {
    throw new StatementCheckerError("ABORTED", "Đã hủy thao tác đọc tệp sao kê.")
  }

  const ext = fileExtension(file.name)
  const isPdf = SUPPORTED_PDF_EXTENSIONS.has(ext)
  const maxBytes = isPdf ? MAX_PDF_STATEMENT_FILE_BYTES : MAX_STATEMENT_FILE_BYTES

  if (file.size > maxBytes) {
    throw new StatementCheckerError(
      "FILE_TOO_LARGE",
      isPdf
        ? "Tệp sao kê PDF vượt quá giới hạn 15 MB để xử lý an toàn ngay trên trình duyệt. Vui lòng xuất khoảng thời gian ngắn hơn hoặc chia nhỏ tệp."
        : "Tệp sao kê vượt quá giới hạn 5 MB để xử lý an toàn ngay trên trình duyệt. Vui lòng xuất khoảng thời gian ngắn hơn hoặc chia nhỏ tệp."
    )
  }

  if (file.size === 0) {
    throw new StatementCheckerError("EMPTY_FILE", "Tệp sao kê trống (0 byte). Vui lòng chọn tệp có dữ liệu giao dịch.")
  }

  if (isPdf) {
    const buffer = await file.arrayBuffer()
    if (options.signal?.aborted) {
      throw new StatementCheckerError("ABORTED", "Đã hủy thao tác đọc tệp PDF.")
    }
    if (buffer.byteLength === 0) {
      throw new StatementCheckerError(
        "EMPTY_FILE",
        "Tệp sao kê trống (0 byte). Vui lòng chọn tệp có dữ liệu giao dịch."
      )
    }
    if (buffer.byteLength > MAX_PDF_STATEMENT_FILE_BYTES) {
      throw new StatementCheckerError(
        "FILE_TOO_LARGE",
        "Tệp sao kê PDF vượt quá giới hạn 15 MB để xử lý an toàn ngay trên trình duyệt. Vui lòng xuất khoảng thời gian ngắn hơn hoặc chia nhỏ tệp."
      )
    }
    const bytes = new Uint8Array(buffer)
    const { extractPdfStatementGrid } = await import("./pdf-parser")
    return extractPdfStatementGrid(bytes, {
      signal: options.signal,
      onProgress: options.onProgress,
    })
  }

  if (SUPPORTED_XLSX_EXTENSIONS.has(ext)) {
    try {
      const { readSheet } = await import("read-excel-file/browser")
      const sheetRows = await readSheet(file)
      if (options.signal?.aborted) {
        throw new StatementCheckerError("ABORTED", "Đã hủy thao tác đọc tệp sao kê.")
      }
      const cap = MAX_PARSED_ROWS + 40
      const truncatedByParser = sheetRows.length > cap
      const grid = sheetRows.slice(0, cap).map((row) => row.map(stringifySheetCell))
      return { grid, truncatedByParser }
    } catch (error) {
      if (error instanceof StatementCheckerError) throw error
      throw new StatementCheckerError(
        "PARSE_FAILED",
        "Không thể đọc tệp Excel (.xlsx) này trên trình duyệt. Vui lòng kiểm tra tệp không bị đặt mật khẩu bảo vệ hoặc xuất lại sang định dạng .csv / .xlsx chuẩn."
      )
    }
  }

  if (!SUPPORTED_TEXT_EXTENSIONS.has(ext) && ext !== "") {
    if (ext === ".xls") {
      throw new StatementCheckerError(
        "UNSUPPORTED_FORMAT",
        "Định dạng Excel cũ (.xls) chưa được hỗ trợ trực tiếp trên trình duyệt. Vui lòng lưu lại tệp thành .xlsx hoặc .csv trong Excel/Google Sheets rồi thử lại."
      )
    }
    throw new StatementCheckerError(
      "UNSUPPORTED_FORMAT",
      `Định dạng tệp "${ext}" chưa được hỗ trợ. Vui lòng chọn tệp sao kê .csv, .tsv, .txt, .xlsx hoặc .pdf.`
    )
  }

  const buffer = await file.arrayBuffer()
  if (options.signal?.aborted) {
    throw new StatementCheckerError("ABORTED", "Đã hủy thao tác đọc tệp sao kê.")
  }
  if (buffer.byteLength === 0) {
    throw new StatementCheckerError("EMPTY_FILE", "Tệp sao kê trống (0 byte). Vui lòng chọn tệp có dữ liệu giao dịch.")
  }
  if (buffer.byteLength > MAX_STATEMENT_FILE_BYTES) {
    throw new StatementCheckerError(
      "FILE_TOO_LARGE",
      "Tệp sao kê vượt quá giới hạn 5 MB để xử lý an toàn ngay trên trình duyệt. Vui lòng xuất khoảng thời gian ngắn hơn hoặc chia nhỏ tệp."
    )
  }
  const bytes = new Uint8Array(buffer)
  const parsed = parseCsvBytes(bytes)
  return {
    grid: parsed.rows,
    truncatedByParser: parsed.truncated,
  }
}

/**
 * Reads and reconciles a user's local `.csv`, `.tsv`, `.txt`, `.xlsx`, or `.pdf` file
 * 100% inside the browser — zero network requests, zero server uploads.
 *
 * `.xlsx` and `.pdf` parsers are dynamically imported on demand so the initial
 * page JavaScript bundle pays 0 extra bytes.
 */
export async function analyzeLocalStatementFile(
  file: File,
  options: {
    overrideLayout?: DetectedBankLayout
    signal?: AbortSignal
    onProgress?: (progress: PdfExtractionProgress) => void
  } = {}
): Promise<StatementCheckResult> {
  const extracted = await extractLocalStatementGrid(file, {
    signal: options.signal,
    onProgress: options.onProgress,
  })

  if (options.signal?.aborted) {
    throw new StatementCheckerError("ABORTED", "Đã hủy thao tác đọc tệp sao kê.")
  }

  return analyzeStatementGrid(extracted.grid, {
    sourceKind: "local_file",
    sourceLabel: "Tệp từ máy của bạn (chỉ xử lý cục bộ)",
    fileName: file.name,
    truncatedByParser: extracted.truncatedByParser,
    overrideLayout: options.overrideLayout,
    pdfMeta: extracted.pdfMeta,
  })
}

export const STATEMENT_FILTER_OPTIONS: readonly {
  value: StatementFilter
  label: string
}[] = [
  { value: "all", label: "Tất cả" },
  { value: "matched_gv", label: "Khớp mã GV" },
  { value: "unmatched_in", label: "Tiền vào chưa mã" },
  { value: "outbound", label: "Tiền ra / Giải ngân" },
] as const

export function countStatementRowsByFilter(rows: readonly ParsedStatementRow[]): Record<StatementFilter, number> {
  let matchedGv = 0
  let unmatchedIn = 0
  let outbound = 0
  for (const row of rows) {
    if (row.matchStatus === "matched_gv") matchedGv += 1
    else if (row.matchStatus === "unmatched_in") unmatchedIn += 1
    else outbound += 1
  }
  return {
    all: rows.length,
    matched_gv: matchedGv,
    unmatched_in: unmatchedIn,
    outbound,
  }
}

function normalizeQuery(input: string): string {
  return input
    .replace(/[đĐ]/g, "d")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim()
}

function buildRowSearchHaystack(row: ParsedStatementRow, maskPii: boolean): string {
  let desc = row.rawDescription
  let acct = row.counterpartyAccountRaw ?? ""
  if (maskPii) {
    desc = row.maskedDescription ?? maskStatementDescription(row.rawDescription).masked
    const maskedAcct =
      row.counterpartyAccountMasked !== undefined
        ? row.counterpartyAccountMasked
        : maskAccountNumber(row.counterpartyAccountRaw)
    acct = maskedAcct ?? ""
  }
  return normalizeQuery(
    [row.dateText, row.refNo ?? "", row.primaryGvCode ?? "", row.counterpartyName ?? "", acct, desc].join(" ")
  )
}

export function filterStatementRows(
  rows: readonly ParsedStatementRow[],
  filter: StatementFilter,
  query = "",
  maskPii = true
): ParsedStatementRow[] {
  const q = normalizeQuery(query)
  return rows.filter((row) => {
    if (filter !== "all" && row.matchStatus !== filter) return false
    if (!q) return true
    const precomputed = maskPii ? row.searchTextMasked : row.searchTextRaw
    const haystack = precomputed !== undefined ? precomputed : buildRowSearchHaystack(row, maskPii)
    return haystack.includes(q)
  })
}
