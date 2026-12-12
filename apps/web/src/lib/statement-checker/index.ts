import { detectBankLayout } from "./bank-detector"
import { parseCsvBytes, parseCsvText } from "./csv-parser"
import { reconcileStatementGrid } from "./reconciliation-matcher"
import { getSampleBankPreset } from "./samples"
import {
  MAX_PARSED_ROWS,
  MAX_STATEMENT_FILE_BYTES,
  StatementCheckerError,
  type ParsedStatementRow,
  type SampleBankId,
  type StatementCheckResult,
  type StatementFilter,
  type StatementSourceKind,
} from "./types"

export * from "./bank-detector"
export * from "./csv-parser"
export * from "./privacy-masker"
export * from "./reconciliation-matcher"
export * from "./samples"
export * from "./types"

const SUPPORTED_TEXT_EXTENSIONS = new Set([".csv", ".tsv", ".txt"])
const SUPPORTED_XLSX_EXTENSIONS = new Set([".xlsx"])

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

/**
 * Analyzes an already-parsed 2D string grid (from CSV or XLSX) 100% locally in memory.
 */
export function analyzeStatementGrid(
  grid: readonly (readonly string[])[],
  options: {
    sourceKind: StatementSourceKind
    sourceLabel: string
    fileName?: string | null
    truncatedByParser?: boolean
    maxRows?: number
  }
): StatementCheckResult {
  const layout = detectBankLayout(grid)
  const { rows, summary } = reconcileStatementGrid(grid, layout, {
    truncatedByParser: options.truncatedByParser,
    maxRows: options.maxRows,
  })

  if (rows.length === 0) {
    throw new StatementCheckerError(
      "EMPTY_FILE",
      "Đã nhận diện hàng tiêu đề nhưng không tìm thấy dòng giao dịch hợp lệ nào (có số tiền phát sinh nợ/có khác 0)."
    )
  }

  return {
    sourceKind: options.sourceKind,
    sourceLabel: options.sourceLabel,
    fileName: options.fileName ?? null,
    layout,
    rows,
    summary,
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
  }
): StatementCheckResult {
  const parsed = parseCsvText(csvText, { maxRows: options.maxRows })
  return analyzeStatementGrid(parsed.rows, {
    ...options,
    truncatedByParser: parsed.truncated,
  })
}

/**
 * Runs the checker on one of the 9 built-in illustrative bank statement samples.
 */
export function analyzeSampleBank(bankId: SampleBankId): StatementCheckResult {
  const preset = getSampleBankPreset(bankId)
  return analyzeStatementCsv(preset.csv, {
    sourceKind: "sample",
    sourceLabel: `Sao kê mẫu ${preset.bankName} (${preset.accountLabel})`,
    fileName: null,
  })
}

/**
 * Reads and reconciles a user's local `.csv`, `.tsv`, `.txt`, or `.xlsx` file
 * 100% inside the browser — zero network requests, zero server uploads.
 *
 * `.xlsx` support dynamically imports `read-excel-file/browser` on demand so the
 * initial page JavaScript bundle pays 0 extra bytes.
 */
export async function analyzeLocalStatementFile(file: File): Promise<StatementCheckResult> {
  if (file.size > MAX_STATEMENT_FILE_BYTES) {
    throw new StatementCheckerError(
      "FILE_TOO_LARGE",
      "Tệp sao kê vượt quá giới hạn 5 MB để xử lý an toàn ngay trên trình duyệt. Vui lòng xuất khoảng thời gian ngắn hơn hoặc chia nhỏ tệp."
    )
  }

  if (file.size === 0) {
    throw new StatementCheckerError("EMPTY_FILE", "Tệp sao kê trống (0 byte). Vui lòng chọn tệp có dữ liệu giao dịch.")
  }

  const ext = fileExtension(file.name)

  if (SUPPORTED_XLSX_EXTENSIONS.has(ext)) {
    try {
      const { readSheet } = await import("read-excel-file/browser")
      const sheetRows = await readSheet(file)
      const cap = MAX_PARSED_ROWS + 40
      const truncatedByParser = sheetRows.length > cap
      const grid = sheetRows.slice(0, cap).map((row) => row.map(stringifySheetCell))
      return analyzeStatementGrid(grid, {
        sourceKind: "local_file",
        sourceLabel: "Tệp từ máy của bạn (chỉ xử lý cục bộ)",
        fileName: file.name,
        truncatedByParser,
      })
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
      `Định dạng tệp "${ext}" chưa được hỗ trợ. Vui lòng chọn tệp sao kê .csv, .tsv, .txt hoặc .xlsx.`
    )
  }

  const buffer = await file.arrayBuffer()
  const bytes = new Uint8Array(buffer)
  const parsed = parseCsvBytes(bytes)
  return analyzeStatementGrid(parsed.rows, {
    sourceKind: "local_file",
    sourceLabel: "Tệp từ máy của bạn (chỉ xử lý cục bộ)",
    fileName: file.name,
    truncatedByParser: parsed.truncated,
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
    const desc = maskPii ? row.maskedDescription : row.rawDescription
    const acct = maskPii ? (row.counterpartyAccountMasked ?? "") : (row.counterpartyAccountRaw ?? "")
    const haystack = normalizeQuery(
      [row.dateText, row.refNo ?? "", row.primaryGvCode ?? "", row.counterpartyName ?? "", acct, desc].join(" ")
    )
    return haystack.includes(q)
  })
}
