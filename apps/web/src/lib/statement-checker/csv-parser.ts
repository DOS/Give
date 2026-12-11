import {
  MAX_PARSED_ROWS,
  MAX_STATEMENT_FILE_BYTES,
  StatementCheckerError,
  type CsvDelimiter,
  type CsvEncoding,
  type CsvParseResult,
} from "./types"

/** Extra raw rows allowed above MAX_PARSED_ROWS to accommodate bank preamble & headers. */
const PREAMBLE_BUFFER_ROWS = 40

/**
 * Decodes raw CSV/TSV bytes supporting UTF-16LE BOM, UTF-8 BOM, and plain UTF-8.
 */
export function decodeStatementBytes(bytes: Uint8Array): { text: string; encoding: CsvEncoding } {
  if (bytes.byteLength >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe) {
    const decoder = new TextDecoder("utf-16le")
    return {
      text: decoder.decode(bytes.subarray(2)),
      encoding: "utf-16le-bom",
    }
  }

  if (bytes.byteLength >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
    const decoder = new TextDecoder("utf-8")
    return {
      text: decoder.decode(bytes.subarray(3)),
      encoding: "utf-8-bom",
    }
  }

  const decoder = new TextDecoder("utf-8")
  const text = decoder.decode(bytes)
  if (text.charCodeAt(0) === 0xfeff) {
    return { text: text.slice(1), encoding: "utf-8-bom" }
  }
  return { text, encoding: "utf-8" }
}

function countDelimiterOutsideQuotes(line: string, delimiter: CsvDelimiter): number {
  let inQuotes = false
  let count = 0
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i]
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        i += 1
      } else {
        inQuotes = !inQuotes
      }
    } else if (!inQuotes && ch === delimiter) {
      count += 1
    }
  }
  return count
}

/**
 * Auto-detects the most consistent delimiter among `,`, `;`, and `\t` across the
 * first 25 non-empty lines, accounting for bank metadata preamble lines.
 */
export function detectDelimiter(text: string): CsvDelimiter {
  const candidates: readonly CsvDelimiter[] = [",", ";", "\t"]
  const sampleLines = text
    .split(/\r\n|\n|\r/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0)
    .slice(0, 25)

  if (sampleLines.length === 0) return ","

  let bestDelimiter: CsvDelimiter = ","
  let bestScore = -1

  for (const delimiter of candidates) {
    const counts = sampleLines.map((line) => countDelimiterOutsideQuotes(line, delimiter)).filter((c) => c >= 2)
    if (counts.length === 0) continue

    // Reward high frequency of the same multi-column width across lines.
    const freq = new Map<number, number>()
    let maxFreq = 0
    let modeWidth = 0
    for (const c of counts) {
      const next = (freq.get(c) ?? 0) + 1
      freq.set(c, next)
      if (next > maxFreq || (next === maxFreq && c > modeWidth)) {
        maxFreq = next
        modeWidth = c
      }
    }

    const score = maxFreq * 100 + modeWidth * 5 + counts.length
    if (score > bestScore) {
      bestScore = score
      bestDelimiter = delimiter
    }
  }

  return bestDelimiter
}

/**
 * Pure RFC 4180 CSV/TSV parser supporting quoted multiline cells, escaped `""`
 * quotes, auto-detected delimiters (`,`, `;`, `\t`), and strict row capping.
 */
export function parseCsvText(
  input: string,
  options: {
    delimiter?: CsvDelimiter
    maxRows?: number
    encoding?: CsvEncoding
  } = {}
): CsvParseResult {
  const hasBom = input.charCodeAt(0) === 0xfeff
  const text = hasBom ? input.slice(1) : input
  const encoding: CsvEncoding = options.encoding ?? (hasBom ? "utf-8-bom" : "utf-8")

  if (text.trim().length === 0) {
    return {
      rows: [],
      delimiter: options.delimiter ?? ",",
      encoding,
      truncated: false,
      totalRawRows: 0,
    }
  }

  const delimiter = options.delimiter ?? detectDelimiter(text)
  const rawRowCap = (options.maxRows ?? MAX_PARSED_ROWS) + PREAMBLE_BUFFER_ROWS

  const rows: string[][] = []
  let currentRow: string[] = []
  let cell = ""
  let inQuotes = false
  let truncated = false
  let totalRawRows = 0

  const len = text.length
  for (let i = 0; i < len; i += 1) {
    const ch = text[i]

    if (inQuotes) {
      if (ch === '"') {
        if (i + 1 < len && text[i + 1] === '"') {
          cell += '"'
          i += 1
        } else {
          inQuotes = false
        }
      } else {
        cell += ch
      }
      continue
    }

    if (ch === '"' && cell.length === 0) {
      inQuotes = true
    } else if (ch === delimiter) {
      currentRow.push(cell)
      cell = ""
    } else if (ch === "\r" || ch === "\n") {
      if (ch === "\r" && i + 1 < len && text[i + 1] === "\n") {
        i += 1
      }
      currentRow.push(cell)
      cell = ""
      totalRawRows += 1
      if (rows.length < rawRowCap) {
        rows.push(currentRow)
      } else {
        truncated = true
        break
      }
      currentRow = []
    } else {
      cell += ch
    }
  }

  if (!truncated && (cell.length > 0 || currentRow.length > 0)) {
    currentRow.push(cell)
    totalRawRows += 1
    if (rows.length < rawRowCap) {
      rows.push(currentRow)
    } else {
      truncated = true
    }
  }

  // Drop trailing completely empty rows (common trailing newline artifact).
  while (rows.length > 0 && rows[rows.length - 1].every((c) => c.trim() === "")) {
    rows.pop()
  }

  return {
    rows,
    delimiter,
    encoding,
    truncated,
    totalRawRows,
  }
}

/**
 * Decodes and parses raw CSV/TSV bytes with a strict 5 MB size guard.
 */
export function parseCsvBytes(bytes: Uint8Array, options: { maxRows?: number } = {}): CsvParseResult {
  if (bytes.byteLength > MAX_STATEMENT_FILE_BYTES) {
    throw new StatementCheckerError(
      "FILE_TOO_LARGE",
      "Tệp sao kê vượt quá giới hạn 5 MB để xử lý an toàn ngay trên trình duyệt. Vui lòng xuất khoảng thời gian ngắn hơn hoặc chia nhỏ tệp."
    )
  }

  const { text, encoding } = decodeStatementBytes(bytes)
  return parseCsvText(text, { maxRows: options.maxRows, encoding })
}
