import { identifyBankFromText, normalizeHeaderText } from "./bank-detector"
import { isDateLikeCell, parseCleanVndBigInt } from "./column-inference"
import { extractGvCodes, parseStatementVnd } from "./reconciliation-matcher"
import { MAX_PARSED_ROWS, type ColumnMapping } from "./types"

/**
 * Pure deterministic geometry-to-grid extractor for Vietnamese bank statement PDFs
 * (DOS/Give#623).
 *
 * Strict invariants:
 * - ZERO `pdfjs-dist` imports (synchronous, deterministic, millisecond unit tests).
 * - ZERO network calls, ZERO server/Supabase imports.
 * - Preserves page-1 preamble lines above the transaction header so `identifyBankFromText()`
 *   detects all 47 NAPAS banks and `assertVndCurrency()` enforces VND-only statements.
 */

export const MAX_CONTINUATION_LINES = 12
export const MAX_HISTOGRAM_BINS = 4096
export const MAX_FRAGMENTS_PER_PAGE = 20_000
export const MAX_TOTAL_FRAGMENTS = 400_000
export const MAX_PDF_COLUMNS = 25
const DEFAULT_MAX_EXTRACTED_ROWS = MAX_PARSED_ROWS + 80
const MAX_PREAMBLE_ROWS = 18
const MAX_HEADER_LINE_SEGMENTS = 30
const VALLEY_SAMPLE_LINES = 40
const HEADER_REPEAT_MATCH_THRESHOLD = 0.7

export interface PdfTextFragment {
  str: string
  /** Left X coordinate in PDF user space (increasing left -> right). */
  x: number
  /** Baseline Y coordinate in PDF user space (increasing bottom -> top). */
  y: number
  /** Horizontal advance width in PDF user space. */
  width: number
  /** Visual font height in PDF user space (positive). */
  height: number
  /** Optional end-of-line hint from PDF.js. */
  hasEOL?: boolean
}

export interface PdfPageText {
  pageNumber: number
  width: number
  height: number
  items: readonly PdfTextFragment[]
  /** True when the page contains image paint operators (scanned PDF indicator). */
  hasImageOperators?: boolean
}

export interface PdfTableExtractionOptions {
  /** Maximum reconstructed grid rows before truncating (default: MAX_PARSED_ROWS + 80). */
  maxRows?: number
  /** Total pages in the source PDF (used when caller already capped page count). */
  totalPages?: number
  /** Whether the source PDF was capped at `MAX_PDF_PAGES`. */
  truncatedByPages?: boolean
}

export interface PdfTableExtractionResult {
  grid: string[][]
  totalPages: number
  processedPages: number
  truncatedByPages: boolean
  truncatedByRows: boolean
  totalExtractedChars: number
  isLikelyScanned: boolean
  /** True when a wrapped line sat closer to the next dated/money row than the previous row (vertically centred cells). */
  hasAmbiguousContinuation?: boolean
}

interface VisualSegment {
  text: string
  x: number
  endX: number
  y: number
  height: number
}

interface VisualLine {
  pageNumber: number
  pageWidth: number
  pageHeight: number
  y: number
  medianHeight: number
  medianCharWidth: number
  segments: VisualSegment[]
  fullText: string
}

type ColumnRole = keyof ColumnMapping

const HEADER_ROLE_ALIASES: Record<ColumnRole, readonly string[]> = {
  date: [
    "ngay giao dich",
    "ngay gd",
    "ngay hieu luc",
    "ngay thuc hien",
    "ngay gia tri",
    "ngay gio giao dich",
    "ngay gio gd",
    "thoi gian",
    "thoi gian giao dich",
    "ngay chung tu",
    "ngay hach toan",
    "ngay lap",
    "transaction date",
    "transaction time",
    "execution date",
    "effective date",
    "posting date",
    "value date",
    "document date",
    "voucher date",
    "date",
    "datetime",
    "ngay",
  ],
  debit: [
    "phat sinh no",
    "ghi no",
    "so tien ghi no",
    "so tien no",
    "so tien rut",
    "so tien rut ra",
    "rut tien",
    "rut ra",
    "phat sinh rut",
    "phat sinh giam",
    "so tien giam",
    "tien ra",
    "tien rut",
    "tien chi",
    "chi",
    "no",
    "debit",
    "debit amount",
    "withdrawal",
    "outflow",
  ],
  credit: [
    "phat sinh co",
    "ghi co",
    "so tien ghi co",
    "so tien co",
    "so tien gui",
    "so tien nop",
    "so tien nop vao",
    "gui tien",
    "nop tien",
    "nop vao",
    "phat sinh nop",
    "phat sinh tang",
    "so tien tang",
    "tien vao",
    "tien nop",
    "tien thu",
    "thu",
    "co",
    "credit",
    "credit amount",
    "deposit",
    "inflow",
  ],
  amount: ["so tien", "so tien giao dich", "bien dong", "gia tri giao dich", "amount", "transaction amount"],
  balance: [
    "so du",
    "so du sau gd",
    "so du sau giao dich",
    "so du cuoi",
    "so du cuoi ngay",
    "so du cuoi giao dich",
    "so du kha dung",
    "so du tai khoan",
    "so du hien tai",
    "so du con lai",
    "balance",
    "running balance",
    "available balance",
    "account balance",
    "closing balance",
    "ending balance",
    "balance after transaction",
  ],
  ref: [
    "so but toan",
    "ma giao dich",
    "ma gd",
    "so ct",
    "so chung tu",
    "so phieu",
    "so tham chieu",
    "ma tham chieu",
    "so giao dich",
    "so hieu giao dich",
    "so lenh",
    "ma ft",
    "so ft",
    "transaction no",
    "transaction number",
    "transaction id",
    "transaction ref",
    "trans ref",
    "trans id",
    "doc no",
    "document no",
    "voucher no",
    "voucher number",
    "ref no",
    "ref id",
    "reference",
    "reference no",
    "reference number",
    "ft",
  ],
  description: [
    "noi dung",
    "noi dung giao dich",
    "noi dung chi tiet",
    "noi dung chi tiet giao dich",
    "noi dung chuyen khoan",
    "noi dung ck",
    "noi dung thanh toan",
    "dien giai",
    "dien giai chi tiet",
    "mo ta",
    "mo ta giao dich",
    "ghi chu",
    "chi tiet",
    "chi tiet giao dich",
    "description",
    "transaction description",
    "transfer description",
    "details",
    "transactions in detail",
    "transaction details",
    "payment details",
    "transaction narrative",
    "remark",
    "remarks",
    "memo",
    "narrative",
  ],
  counterpartyName: [
    "doi tac giao dich",
    "ten doi tac giao dich",
    "ten tai khoan doi ung",
    "ten tk doi ung",
    "ten doi ung",
    "don vi thu huong",
    "ten don vi thu huong",
    "nguoi thu huong",
    "ten nguoi thu huong",
    "nguoi chuyen",
    "ten nguoi chuyen",
    "ten nguoi gui",
    "nguoi gui nguoi nhan",
    "don vi chuyen nhan",
    "ten doi tac",
    "doi tac",
    "remitter",
    "remitter s account name",
    "counterparty",
    "counterparty name",
    "correspondent name",
    "offset name",
    "beneficiary",
    "beneficiary name",
    "sender name",
    "receiver name",
  ],
  counterpartyAccount: [
    "tai khoan doi ung",
    "so tai khoan doi ung",
    "tk doi ung",
    "stk doi ung",
    "so tk doi ung",
    "so tai khoan thu huong",
    "so tk thu huong",
    "tk thu huong",
    "so tai khoan nhan",
    "so tk nhan",
    "so tai khoan chuyen",
    "tk chuyen",
    "so tai khoan doi tac",
    "counterparty account",
    "correspondent account",
    "offset account",
    "remitter s account number",
    "beneficiary account",
    "sender account",
    "receiver account",
  ],
}

const ROLE_ORDER: readonly ColumnRole[] = [
  "date",
  "debit",
  "credit",
  "amount",
  "balance",
  "ref",
  "description",
  "counterpartyAccount",
  "counterpartyName",
]

const PAGINATION_PATTERNS: readonly RegExp[] = [
  /^(?:trang|page)\s*\d+\s*(?:\/|of|tren)\s*\d+$/i,
  /^(?:trang|page)\s*\d+$/i,
  /^\d+\s*\/\s*\d+$/,
]

const FOOTER_BOILERPLATE_PATTERN =
  /\b(?:hotline|tong dai|website|www|http|https|email|call center|in luc|ngay in|printed|print date|generated|tu dong|khong can ky ten|chung tu dien tu|luu y|bao mat|confidential|copyright|chi nhanh|so fax|dien thoai|postal|swift)\b/

const SUMMARY_ROW_PATTERN =
  /^(?:tong cong|tong phat sinh|cong phat sinh|total|subtotal|so du dau ky|so du cuoi ky|so du dau ngay|so du cuoi ngay|opening balance|closing balance|ending balance|beginning balance|dau ky|cuoi ky)\b/i

const STANDALONE_TIME_REGEX = /^\d{1,2}:\d{2}(?::\d{2})?(?:\s*[AP]M)?$/i
const VCB_DOC_CODE_REGEX = /^\d{3,6}\.\d{3,6}$/

function median(values: readonly number[], fallback: number): number {
  if (values.length === 0) return fallback
  const sorted = [...values].sort((a, b) => a - b)
  const mid = Math.floor(sorted.length / 2)
  return sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2
}

function cleanFragmentText(raw: string): string {
  return raw.replace(/\u0000/g, "")
}

function emptyMapping(): ColumnMapping {
  return {
    date: null,
    debit: null,
    credit: null,
    amount: null,
    balance: null,
    ref: null,
    description: null,
    counterpartyName: null,
    counterpartyAccount: null,
  }
}

function matchAliases(rawCell: string, aliases: readonly string[]): boolean {
  const full = normalizeHeaderText(rawCell)
  if (!full) return false
  if (aliases.includes(full)) return true

  const parts = rawCell
    .split(/[/|()]+/)
    .map((part) => normalizeHeaderText(part))
    .filter(Boolean)

  for (const part of parts) {
    if (aliases.includes(part)) return true
  }

  const strippedCurrency = full
    .replace(/\b(?:vnd|d|dong)\b/g, "")
    .replace(/\s+/g, " ")
    .trim()
  if (strippedCurrency && aliases.includes(strippedCurrency)) return true

  return false
}

function mapHeaderCells(cells: readonly string[]): { columns: ColumnMapping; matchedCount: number; score: number } {
  const columns = emptyMapping()
  let matchedCount = 0

  for (let colIdx = 0; colIdx < cells.length; colIdx += 1) {
    const raw = cells[colIdx]?.trim() ?? ""
    if (!raw) continue

    for (const role of ROLE_ORDER) {
      if (columns[role] !== null) continue
      if (matchAliases(raw, HEADER_ROLE_ALIASES[role])) {
        columns[role] = colIdx
        matchedCount += 1
        break
      }
    }
  }

  const hasBothDebitCredit = columns.debit !== null && columns.credit !== null
  const score = matchedCount + (hasBothDebitCredit ? 2 : 0)
  return { columns, matchedCount, score }
}

function isUsableHeaderMapping(columns: ColumnMapping): boolean {
  const hasMoney = columns.debit !== null || columns.credit !== null || columns.amount !== null
  const hasContext = columns.date !== null || columns.description !== null
  return hasMoney && hasContext
}

function isPaginationLine(rawFullText: string): boolean {
  const trimmed = rawFullText.trim()
  if (!trimmed) return false
  const normalized = normalizeHeaderText(trimmed).replace(/\s+/g, " ")
  // Check both raw slash-preserving form and normalized form.
  for (const pattern of PAGINATION_PATTERNS) {
    if (pattern.test(trimmed) || pattern.test(normalized)) {
      return true
    }
  }
  return false
}

function lineLooksLikeTransactionData(line: VisualLine): boolean {
  let hasDate = false
  let hasMoney = false
  for (const seg of line.segments) {
    if (isDateLikeCell(seg.text)) hasDate = true
    const vnd = parseCleanVndBigInt(seg.text)
    if (vnd !== null && vnd !== 0n) hasMoney = true
  }
  return hasDate && hasMoney
}

function lineHasDateOrMoney(line: VisualLine): boolean {
  for (const seg of line.segments) {
    if (isDateLikeCell(seg.text)) return true
    if (parseStatementVnd(seg.text) !== null) return true
  }
  return false
}

function isBottomBoilerplateFooter(line: VisualLine): boolean {
  if (line.pageHeight <= 0) return false
  if (line.y > line.pageHeight * 0.08) return false
  if (isPaginationLine(line.fullText)) return true
  if (lineLooksLikeTransactionData(line)) return false

  const norm = normalizeHeaderText(line.fullText)
  if (!norm) return true
  if (SUMMARY_ROW_PATTERN.test(norm)) return false
  if (isFooterMetadataLine(line.fullText)) return false
  if (extractGvCodes(line.fullText).codes.length > 0) return false
  if (FOOTER_BOILERPLATE_PATTERN.test(norm)) return true

  return false
}

const FOOTER_METADATA_PATTERN =
  /\b(?:loai tien|don vi tien te|currency|ngay gio in|ngay in|in luc|gio in|ngay xuat|thoi gian in|thoi gian xuat|printed on|printed at|exported at|tu gio|den gio|from time|to time|gio bat dau|gio ket thuc|start time|end time)\b/
const FOOTER_FOREIGN_CCY_PATTERN =
  /\b(?:usd|eur|gbp|jpy|aud|cad|sgd|chf|cny|krw|thb|hkd|twd|myr|(?<!dak\s)lak|khr|idr|php|nzd|rub)\b/

function isFooterMetadataLine(fullText: string): boolean {
  const norm = normalizeHeaderText(fullText)
  if (!norm) return false
  if (FOOTER_METADATA_PATTERN.test(norm)) return true
  const stripped = norm.replace(/\bdak\s+lak\b/g, " ")
  if (FOOTER_FOREIGN_CCY_PATTERN.test(stripped) || /[$€£¥₩฿]/.test(fullText)) return true
  if (identifyBankFromText(fullText) !== null) return true
  return false
}

function isSummaryText(text: string): boolean {
  const norm = normalizeHeaderText(text)
  return norm.length > 0 && SUMMARY_ROW_PATTERN.test(norm)
}

function isSummaryRow(cells: readonly string[], fullText: string, columns: ColumnMapping | null): boolean {
  if (isSummaryText(fullText)) return true
  const indices = columns
    ? [columns.date, columns.description, 0, 1].filter((idx): idx is number => idx !== null && idx >= 0)
    : [0, 1]
  for (const idx of indices) {
    if (isSummaryText(cells[idx] ?? "")) return true
  }
  return false
}

/**
 * Step (a): Clusters PDF text fragments on one page into top-to-bottom visual lines
 * and merges horizontally adjacent fragments into logical cell segments.
 */
function buildPageVisualLines(
  page: PdfPageText,
  maxFragmentsBudget: number
): { lines: VisualLine[]; extractedChars: number; fragmentCount: number; hitFragmentCap: boolean } {
  const cleanItems: {
    raw: string
    trimmed: string
    x: number
    y: number
    width: number
    height: number
  }[] = []

  const itemCap = Math.min(MAX_FRAGMENTS_PER_PAGE, Math.max(0, maxFragmentsBudget))
  let extractedChars = 0
  let hitFragmentCap = false
  const positiveHeights: number[] = []
  const charWidths: number[] = []

  for (const item of page.items) {
    if (cleanItems.length >= itemCap) {
      hitFragmentCap = true
      break
    }

    const raw = cleanFragmentText(item.str)
    const trimmed = raw.trim()
    if (!trimmed) continue

    const nonSpaceLen = trimmed.replace(/\s+/g, "").length
    extractedChars += nonSpaceLen

    const height = Number.isFinite(item.height) && item.height > 0 ? item.height : 10
    if (Number.isFinite(item.height) && item.height > 0) {
      positiveHeights.push(item.height)
    }

    const width = Number.isFinite(item.width) && item.width > 0 ? item.width : 0
    if (width > 0 && trimmed.length > 0) {
      charWidths.push(width / trimmed.length)
    }

    cleanItems.push({
      raw,
      trimmed,
      x: Number.isFinite(item.x) ? item.x : 0,
      y: Number.isFinite(item.y) ? item.y : 0,
      width,
      height,
    })
  }

  if (cleanItems.length === 0) {
    return { lines: [], extractedChars, fragmentCount: 0, hitFragmentCap }
  }

  const medianHeight = median(positiveHeights, 10)
  const medianCharWidth = median(charWidths, medianHeight * 0.5)
  const yTolerance = Math.max(2.5, medianHeight * 0.45)
  const mergeGapThreshold = Math.max(2.0, medianCharWidth * 1.35)
  const spaceGapThreshold = medianCharWidth * 0.28

  // Sort descending by Y (top-to-bottom), then ascending by X (left-to-right).
  cleanItems.sort((a, b) => {
    if (b.y !== a.y) return b.y - a.y
    return a.x - b.x
  })

  const rawClusters: { anchorY: number; items: typeof cleanItems }[] = []
  for (const item of cleanItems) {
    let target = rawClusters.length > 0 ? rawClusters[rawClusters.length - 1] : null
    if (!target || Math.abs(item.y - target.anchorY) > yTolerance) {
      target = { anchorY: item.y, items: [item] }
      rawClusters.push(target)
    } else {
      target.items.push(item)
    }
  }

  const lines: VisualLine[] = []
  for (const cluster of rawClusters) {
    cluster.items.sort((a, b) => a.x - b.x)

    const segments: VisualSegment[] = []
    let prevRawEndedWithSpace = false

    for (const item of cluster.items) {
      const estWidth = item.width > 0 ? item.width : item.trimmed.length * medianCharWidth
      const itemEndX = item.x + estWidth
      const currRawStartedWithSpace = /^\s/.test(item.raw)
      const currRawEndedWithSpace = /\s$/.test(item.raw)

      const last = segments.length > 0 ? segments[segments.length - 1] : null
      if (last) {
        const gap = item.x - last.endX
        if (gap <= mergeGapThreshold) {
          const needsSpace = gap > spaceGapThreshold || prevRawEndedWithSpace || currRawStartedWithSpace
          last.text = needsSpace ? `${last.text} ${item.trimmed}` : `${last.text}${item.trimmed}`
          last.endX = Math.max(last.endX, itemEndX)
          last.height = Math.max(last.height, item.height)
          prevRawEndedWithSpace = currRawEndedWithSpace
          continue
        }
      }

      segments.push({
        text: item.trimmed,
        x: item.x,
        endX: itemEndX,
        y: cluster.anchorY,
        height: item.height,
      })
      prevRawEndedWithSpace = currRawEndedWithSpace
    }

    for (const seg of segments) {
      seg.text = seg.text.replace(/\s+/g, " ").trim()
    }
    const nonEmptySegments = segments.filter((s) => s.text.length > 0)
    if (nonEmptySegments.length === 0) continue

    let computedPageWidth = page.width > 0 ? page.width : 595
    if (page.width <= 0) {
      for (const seg of nonEmptySegments) {
        if (Number.isFinite(seg.endX) && seg.endX > computedPageWidth) {
          computedPageWidth = Math.min(seg.endX, MAX_HISTOGRAM_BINS)
        }
      }
    }

    const fullText = nonEmptySegments.map((s) => s.text).join(" ")
    lines.push({
      pageNumber: page.pageNumber,
      pageWidth: computedPageWidth,
      pageHeight: page.height > 0 ? page.height : 842,
      y: cluster.anchorY,
      medianHeight,
      medianCharWidth,
      segments: nonEmptySegments,
      fullText,
    })
  }

  return { lines, extractedChars, fragmentCount: cleanItems.length, hitFragmentCap }
}

interface HeaderCandidate {
  lineIndex: number
  consumedLines: number
  segments: VisualSegment[]
  columns: ColumnMapping
  matchedCount: number
  score: number
  line1Norm: string
  line2Norm: string | null
  mergedTokens: Set<string>
}

function canBeSecondHeaderLine(line1: VisualLine, line2: VisualLine): boolean {
  if (line1.pageNumber !== line2.pageNumber) return false
  if (line2.segments.length === 0 || line2.segments.length > MAX_HEADER_LINE_SEGMENTS) return false
  const dy = line1.y - line2.y
  if (dy <= 0 || dy > Math.max(28, line1.medianHeight * 3.0)) return false
  if (isSummaryText(line2.fullText)) return false

  for (const seg of line2.segments) {
    if (isDateLikeCell(seg.text)) return false
    if (parseStatementVnd(seg.text) !== null) return false
    if (seg.text.length > 42) return false
  }
  return true
}

function mergeTwoHeaderLines(line1: VisualLine, line2: VisualLine, separator: " " | " / " = " "): VisualSegment[] {
  const merged: VisualSegment[] = line1.segments.map((s) => ({ ...s }))

  for (const seg2 of line2.segments) {
    const seg2Center = (seg2.x + seg2.endX) / 2
    let bestIdx = -1
    let bestOverlap = 0
    let bestDist = Infinity

    for (let j = 0; j < merged.length; j += 1) {
      const col = merged[j]
      const overlap = Math.min(col.endX, seg2.endX) - Math.max(col.x, seg2.x)
      const colCenter = (col.x + col.endX) / 2
      const dist = Math.abs(colCenter - seg2Center)
      const colSpan = Math.max(col.endX - col.x, 24)

      if (overlap > bestOverlap) {
        bestOverlap = overlap
        bestIdx = j
        bestDist = dist
      } else if (bestOverlap <= 0 && dist < bestDist && dist <= Math.max(40, colSpan * 0.85)) {
        bestDist = dist
        bestIdx = j
      }
    }

    if (bestIdx >= 0) {
      const target = merged[bestIdx]
      target.text =
        separator === " / "
          ? `${target.text.trim()} / ${seg2.text.trim()}`.replace(/\s+/g, " ").trim()
          : `${target.text} ${seg2.text}`.replace(/\s+/g, " ").trim()
      target.x = Math.min(target.x, seg2.x)
      target.endX = Math.max(target.endX, seg2.endX)
    } else {
      merged.push({ ...seg2 })
    }
  }

  merged.sort((a, b) => a.x - b.x)
  return merged
}

function tokenizeNormalized(text: string): Set<string> {
  const norm = normalizeHeaderText(text)
  if (!norm) return new Set()
  return new Set(norm.split(" ").filter(Boolean))
}

function discoverHeader(lines: readonly VisualLine[]): HeaderCandidate | null {
  const maxHeaderPage = lines.length > 0 ? Math.min(lines[0].pageNumber + 1, 2) : 2

  const scanOnPage = (targetPage: number): HeaderCandidate | null => {
    let best: HeaderCandidate | null = null

    for (let i = 0; i < lines.length; i += 1) {
      const line = lines[i]
      if (line.pageNumber !== targetPage) continue
      if (line.segments.length < 2 || line.segments.length > MAX_HEADER_LINE_SEGMENTS) continue

      const singleCells = line.segments.map((s) => s.text)
      const singleMap = mapHeaderCells(singleCells)
      const singleUsable = isUsableHeaderMapping(singleMap.columns)

      let candidate: HeaderCandidate | null = singleUsable
        ? {
            lineIndex: i,
            consumedLines: 1,
            segments: line.segments,
            columns: singleMap.columns,
            matchedCount: singleMap.matchedCount,
            score: singleMap.score,
            line1Norm: normalizeHeaderText(line.fullText),
            line2Norm: null,
            mergedTokens: tokenizeNormalized(singleCells.join(" ")),
          }
        : null

      const nextLine = i + 1 < lines.length ? lines[i + 1] : null
      if (nextLine && canBeSecondHeaderLine(line, nextLine)) {
        const spaceSegments = mergeTwoHeaderLines(line, nextLine, " ")
        const spaceCells = spaceSegments.map((s) => s.text)
        const spaceMap = mapHeaderCells(spaceCells)
        const spaceUsable = isUsableHeaderMapping(spaceMap.columns)

        const slashSegments = mergeTwoHeaderLines(line, nextLine, " / ")
        const slashCells = slashSegments.map((s) => s.text)
        const slashMap = mapHeaderCells(slashCells)
        const slashUsable = isUsableHeaderMapping(slashMap.columns)

        const nextLineMap = mapHeaderCells(nextLine.segments.map((s) => s.text))
        const nextLineHasHeaderSignal = isUsableHeaderMapping(nextLineMap.columns) || nextLineMap.matchedCount >= 2

        let chosenSegments: VisualSegment[] | null = null
        let chosenMap: ReturnType<typeof mapHeaderCells> | null = null

        // Prefer space-joined merge when it already produces a usable header with at least as high a score
        // (preserves wrapped Vietnamese headers like "Ngày giao" + "dịch" and parenthesized bilingual headers).
        // Fall back to " / "-joined merge for unparenthesized bilingual 2-line headers
        // (e.g. "Ngày giao dịch | Nợ | Có | Số dư | Nội dung" + "Transaction Date | Debit | Credit | Balance | Description")
        // or when " / " produces a strictly higher-scoring header mapping.
        const preferSlash =
          slashUsable &&
          (!spaceUsable || slashMap.score > spaceMap.score) &&
          (!candidate || slashMap.score > candidate.score || nextLineHasHeaderSignal)

        if (preferSlash) {
          chosenSegments = slashSegments
          chosenMap = slashMap
        } else if (spaceUsable) {
          chosenSegments = spaceSegments
          chosenMap = spaceMap
        }

        if (chosenSegments && chosenMap) {
          // Adopt 2-line merged header when it improves score OR adds a genuine bilingual/unit header line
          // (never absorb a leading wrapped transaction memo line into an already-usable header).
          const improvesScore = !candidate || chosenMap.score > candidate.score
          const nextLineIsUnitOnly =
            nextLine.segments.length >= 1 &&
            nextLine.segments.every((s) => /^\(?(?:vnd|vnđ|đ|đồng)\)?$/i.test(s.text.trim()))
          const clarifiesHeader =
            candidate !== null && chosenMap.score >= candidate.score && (nextLineHasHeaderSignal || nextLineIsUnitOnly)
          if (improvesScore || clarifiesHeader) {
            candidate = {
              lineIndex: i,
              consumedLines: 2,
              segments: chosenSegments,
              columns: chosenMap.columns,
              matchedCount: chosenMap.matchedCount,
              score: chosenMap.score,
              line1Norm: normalizeHeaderText(line.fullText),
              line2Norm: normalizeHeaderText(nextLine.fullText),
              mergedTokens: tokenizeNormalized(`${line.fullText} ${nextLine.fullText}`),
            }
          }
        }
      }

      if (candidate && (!best || candidate.score > best.score)) {
        best = candidate
      }
    }

    return best
  }

  for (let p = 1; p <= maxHeaderPage; p += 1) {
    const found = scanOnPage(p)
    if (found) return found
  }
  return null
}

/**
 * Refines column split X-boundaries between header columns using horizontal whitespace
 * valley projection across the first ~40 data lines.
 */
function computeRefinedColumnSplits(
  headerSegments: readonly VisualSegment[],
  sampleDataLines: readonly VisualLine[]
): number[] {
  const colCount = headerSegments.length
  if (colCount <= 1) return []

  const initialSplits: number[] = []
  for (let j = 0; j < colCount - 1; j += 1) {
    const left = headerSegments[j]
    const right = headerSegments[j + 1]
    if (left.endX < right.x) {
      initialSplits.push((left.endX + right.x) / 2)
    } else {
      const cLeft = (left.x + left.endX) / 2
      const cRight = (right.x + right.endX) / 2
      initialSplits.push((cLeft + cRight) / 2)
    }
  }

  const validSamples = sampleDataLines.filter((l) => l.segments.length >= 2).slice(0, VALLEY_SAMPLE_LINES)
  if (validSamples.length < 2) {
    return initialSplits
  }

  let maxX = 0
  for (const seg of headerSegments) {
    if (Number.isFinite(seg.endX) && seg.endX > maxX) {
      maxX = Math.min(seg.endX, MAX_HISTOGRAM_BINS)
    }
  }
  for (const line of validSamples) {
    for (const seg of line.segments) {
      if (Number.isFinite(seg.endX) && seg.endX > maxX) {
        maxX = Math.min(seg.endX, MAX_HISTOGRAM_BINS)
      }
    }
  }
  const binsLen = Math.min(MAX_HISTOGRAM_BINS, Math.ceil(maxX) + 4)
  if (binsLen <= 4) return initialSplits

  const occ = new Uint16Array(binsLen)
  for (const line of validSamples) {
    for (const seg of line.segments) {
      if (!Number.isFinite(seg.x) || !Number.isFinite(seg.endX)) continue
      if (seg.endX <= 0 || seg.x >= binsLen) continue
      const start = Math.max(0, Math.floor(seg.x + 0.5))
      const end = Math.min(binsLen - 1, Math.ceil(seg.endX - 0.5))
      for (let b = start; b <= end; b += 1) {
        occ[b] += 1
      }
    }
  }

  const maxAllowedOcc = Math.max(1, Math.floor(validSamples.length * 0.1))
  const refined: number[] = []

  for (let j = 0; j < colCount - 1; j += 1) {
    const left = headerSegments[j]
    const right = headerSegments[j + 1]
    const cLeft = (left.x + left.endX) / 2
    const cRight = (right.x + right.endX) / 2
    const prevSplit = j > 0 ? refined[j - 1] : 0
    const monotonicFallback = j > 0 ? Math.max(initialSplits[j], refined[j - 1] + 1) : initialSplits[j]

    const winStart = Math.max(Math.floor(prevSplit + 2), Math.floor(cLeft + 2), 0)
    const winEnd = Math.min(Math.ceil(cRight - 2), binsLen - 1)

    if (winEnd <= winStart) {
      refined.push(monotonicFallback)
      continue
    }

    let minOcc = Infinity
    for (let b = winStart; b <= winEnd; b += 1) {
      if (occ[b] < minOcc) minOcc = occ[b]
    }

    if (minOcc > maxAllowedOcc) {
      refined.push(monotonicFallback)
      continue
    }

    // Find the widest contiguous valley at `minOcc` (breaking ties by proximity to initialSplits[j]).
    let bestStart = -1
    let bestEnd = -1
    let bestWidth = -1
    let bestCenterDist = Infinity

    let runStart = -1
    for (let b = winStart; b <= winEnd + 1; b += 1) {
      const inValley = b <= winEnd && occ[b] <= minOcc
      if (inValley) {
        if (runStart < 0) runStart = b
      } else if (runStart >= 0) {
        const runEnd = b - 1
        const runWidth = runEnd - runStart + 1
        const runCenter = (runStart + runEnd) / 2
        const dist = Math.abs(runCenter - initialSplits[j])
        if (runWidth > bestWidth || (runWidth === bestWidth && dist < bestCenterDist)) {
          bestWidth = runWidth
          bestStart = runStart
          bestEnd = runEnd
          bestCenterDist = dist
        }
        runStart = -1
      }
    }

    if (bestStart >= 0 && bestEnd >= bestStart) {
      const valleyMid = (bestStart + bestEnd) / 2
      refined.push(j > 0 ? Math.max(valleyMid, refined[j - 1] + 1) : valleyMid)
    } else {
      refined.push(monotonicFallback)
    }
  }

  return refined
}

/**
 * Headerless X-gap valley clustering fallback: projects multi-segment lines onto
 * a 1-pt horizontal histogram and splits columns at whitespace valleys.
 */
function computeHeaderlessColumnSplits(lines: readonly VisualLine[]): number[] {
  const samples = lines.filter((l) => l.segments.length >= 3).slice(0, VALLEY_SAMPLE_LINES)
  if (samples.length === 0) return []

  let maxX = 0
  const charWidths: number[] = []
  for (const line of samples) {
    charWidths.push(line.medianCharWidth)
    for (const seg of line.segments) {
      if (Number.isFinite(seg.endX) && seg.endX > maxX) {
        maxX = Math.min(seg.endX, MAX_HISTOGRAM_BINS)
      }
    }
  }

  const binsLen = Math.min(MAX_HISTOGRAM_BINS, Math.ceil(maxX) + 4)
  if (binsLen <= 4) return []

  const occ = new Uint16Array(binsLen)
  for (const line of samples) {
    for (const seg of line.segments) {
      if (!Number.isFinite(seg.x) || !Number.isFinite(seg.endX)) continue
      if (seg.endX <= 0 || seg.x >= binsLen) continue
      const start = Math.max(0, Math.floor(seg.x + 0.5))
      const end = Math.min(binsLen - 1, Math.ceil(seg.endX - 0.5))
      for (let b = start; b <= end; b += 1) {
        occ[b] += 1
      }
    }
  }

  let firstInk = -1
  let lastInk = -1
  for (let b = 0; b < binsLen; b += 1) {
    if (occ[b] > 0) {
      if (firstInk < 0) firstInk = b
      lastInk = b
    }
  }
  if (firstInk < 0 || lastInk <= firstInk) return []

  const medCharWidth = median(charWidths, 5)
  const minValleyWidth = Math.max(4, Math.round(medCharWidth * 1.1))
  const valleyThreshold = Math.floor(samples.length * 0.05)

  const valleys: { center: number; width: number }[] = []
  let runStart = -1
  for (let b = firstInk; b <= lastInk; b += 1) {
    if (occ[b] <= valleyThreshold) {
      if (runStart < 0) runStart = b
    } else if (runStart >= 0) {
      const runEnd = b - 1
      const width = runEnd - runStart + 1
      if (width >= minValleyWidth) {
        valleys.push({ center: (runStart + runEnd) / 2, width })
      }
      runStart = -1
    }
  }

  const maxSplits = MAX_PDF_COLUMNS - 1
  if (valleys.length > maxSplits) {
    valleys.sort((a, b) => b.width - a.width || a.center - b.center)
    valleys.length = maxSplits
    valleys.sort((a, b) => a.center - b.center)
  }

  return valleys.map((v) => v.center)
}

function assignSegmentsToColumns(segments: readonly VisualSegment[], splits: readonly number[]): string[] {
  const numCols = splits.length + 1
  const buckets: string[][] = Array.from({ length: numCols }, () => [])

  for (const seg of segments) {
    let bestCol = 0
    let bestOverlap = -1
    const segCenter = (seg.x + seg.endX) / 2

    for (let c = 0; c < numCols; c += 1) {
      const colLeft = c === 0 ? -Infinity : splits[c - 1]
      const colRight = c === numCols - 1 ? Infinity : splits[c]
      const overlapLeft = Math.max(seg.x, colLeft)
      const overlapRight = Math.min(seg.endX, colRight)
      const overlap = Math.max(0, overlapRight - overlapLeft)
      if (overlap > bestOverlap) {
        bestOverlap = overlap
        bestCol = c
      }
    }

    if (bestOverlap <= 0) {
      // Fallback: place by center against split boundaries.
      bestCol = 0
      while (bestCol < splits.length && segCenter >= splits[bestCol]) {
        bestCol += 1
      }
    }

    buckets[bestCol].push(seg.text)
  }

  return buckets.map((parts) => parts.join(" ").trim())
}

function tokenOverlapRatio(aTokens: ReadonlySet<string>, bTokens: ReadonlySet<string>): number {
  if (aTokens.size === 0 || bTokens.size === 0) return 0
  let hits = 0
  for (const tok of aTokens) {
    if (bTokens.has(tok)) hits += 1
  }
  const denom = Math.max(aTokens.size, bTokens.size)
  return hits / denom
}

function matchesRepeatedHeaderLine(line: VisualLine, header: HeaderCandidate): boolean {
  if (lineLooksLikeTransactionData(line)) return false
  const norm = normalizeHeaderText(line.fullText)
  if (!norm) return false
  if (norm === header.line1Norm) return true
  if (header.line2Norm && norm === header.line2Norm) return true

  const lineTokens = tokenizeNormalized(line.fullText)
  if (tokenOverlapRatio(lineTokens, header.mergedTokens) >= HEADER_REPEAT_MATCH_THRESHOLD) {
    return true
  }
  if (header.line1Norm) {
    const l1Tokens = tokenizeNormalized(header.line1Norm)
    if (l1Tokens.size >= 3 && tokenOverlapRatio(lineTokens, l1Tokens) >= HEADER_REPEAT_MATCH_THRESHOLD) {
      return true
    }
  }
  if (header.line2Norm) {
    const l2Tokens = tokenizeNormalized(header.line2Norm)
    if (l2Tokens.size >= 3 && tokenOverlapRatio(lineTokens, l2Tokens) >= HEADER_REPEAT_MATCH_THRESHOLD) {
      return true
    }
  }
  return false
}

function matchesRepeatedTwoLineHeader(line1: VisualLine, line2: VisualLine, header: HeaderCandidate): boolean {
  if (!header.line2Norm) return false
  if (lineLooksLikeTransactionData(line1)) return false
  if (!canBeSecondHeaderLine(line1, line2)) return false

  const combinedTokens = tokenizeNormalized(`${line1.fullText} ${line2.fullText}`)
  return tokenOverlapRatio(combinedTokens, header.mergedTokens) >= HEADER_REPEAT_MATCH_THRESHOLD
}

function getMoneyColumnIndices(columns: ColumnMapping): number[] {
  const cols: number[] = []
  for (const idx of [columns.debit, columns.credit, columns.amount, columns.balance]) {
    if (idx !== null && !cols.includes(idx)) cols.push(idx)
  }
  return cols
}

function hasValidMoneyInRow(cells: readonly string[], moneyCols: readonly number[] | null): boolean {
  if (moneyCols && moneyCols.length > 0) {
    for (const col of moneyCols) {
      const cell = (cells[col] ?? "").trim()
      if (cell && parseStatementVnd(cell) !== null) {
        return true
      }
    }
    return false
  }

  // Headerless mode: any cell that parses as a clean VND BigInt counts as monetary.
  for (const cell of cells) {
    if (parseCleanVndBigInt(cell) !== null) {
      return true
    }
  }
  return false
}

function rowStartsNewDate(cells: readonly string[], dateCol: number | null, hasHeader: boolean): boolean {
  if (dateCol !== null) {
    return isDateLikeCell(cells[dateCol])
  }
  if (hasHeader) {
    return false
  }
  return cells.some((cell) => isDateLikeCell(cell))
}

function mergeContinuationIntoRow(
  targetRow: string[],
  contCells: readonly string[],
  columns: ColumnMapping | null,
  moneyColSet: ReadonlySet<number>
): void {
  if (!columns) {
    for (let c = 0; c < contCells.length && c < targetRow.length; c += 1) {
      const piece = (contCells[c] ?? "").trim()
      if (!piece) continue
      if (STANDALONE_TIME_REGEX.test(piece) && isDateLikeCell(targetRow[c])) {
        if (!/\d{1,2}:\d{2}/.test(targetRow[c])) {
          targetRow[c] = `${targetRow[c]} ${piece}`.trim()
        }
        continue
      }
      targetRow[c] = targetRow[c] ? `${targetRow[c]} ${piece}` : piece
    }
    return
  }

  const { date: dateCol, ref: refCol, description: descCol, counterpartyName, counterpartyAccount } = columns

  // 1. Handle standalone time (HH:MM[:SS]) or VCB doc code (xxxx.xxxxx) in date column.
  if (dateCol !== null) {
    const dateExtra = (contCells[dateCol] ?? "").trim()
    if (dateExtra) {
      if (STANDALONE_TIME_REGEX.test(dateExtra)) {
        if (targetRow[dateCol] && !/\d{1,2}:\d{2}/.test(targetRow[dateCol])) {
          targetRow[dateCol] = `${targetRow[dateCol]} ${dateExtra}`
        }
      } else if (VCB_DOC_CODE_REGEX.test(dateExtra)) {
        if (refCol !== null && !targetRow[refCol]) {
          targetRow[refCol] = dateExtra
        } else if (refCol !== null && targetRow[refCol] !== dateExtra) {
          targetRow[refCol] = `${targetRow[refCol]} ${dateExtra}`
        } else if (refCol === null && descCol !== null) {
          targetRow[descCol] = targetRow[descCol] ? `${targetRow[descCol]} ${dateExtra}` : dateExtra
        }
      } else if (descCol !== null) {
        // Never silently discard wrapped memo text that landed in the date column.
        targetRow[descCol] = targetRow[descCol] ? `${targetRow[descCol]} ${dateExtra}` : dateExtra
      }
    }
  }

  // 2. Handle ref column doc code / continuation if empty or wrapped across lines.
  if (refCol !== null) {
    const refExtra = (contCells[refCol] ?? "").trim()
    if (refExtra) {
      if (!targetRow[refCol]) {
        targetRow[refCol] = refExtra
      } else if (targetRow[refCol] !== refExtra) {
        targetRow[refCol] = `${targetRow[refCol]} ${refExtra}`
      }
    }
  }

  // 3. Merge wrapped description & counterparty text.
  if (descCol !== null) {
    const descExtra = (contCells[descCol] ?? "").trim()
    if (descExtra) {
      targetRow[descCol] = targetRow[descCol] ? `${targetRow[descCol]} ${descExtra}` : descExtra
    }
  }

  if (counterpartyName !== null) {
    const nameExtra = (contCells[counterpartyName] ?? "").trim()
    if (nameExtra) {
      targetRow[counterpartyName] = targetRow[counterpartyName]
        ? `${targetRow[counterpartyName]} ${nameExtra}`
        : nameExtra
    }
  }

  if (counterpartyAccount !== null) {
    const acctExtra = (contCells[counterpartyAccount] ?? "").trim()
    if (acctExtra) {
      if (!targetRow[counterpartyAccount]) {
        targetRow[counterpartyAccount] = acctExtra
      } else if (/^\d+$/.test(acctExtra)) {
        targetRow[counterpartyAccount] = `${targetRow[counterpartyAccount]}${acctExtra}`
      } else if (descCol !== null) {
        targetRow[descCol] = targetRow[descCol] ? `${targetRow[descCol]} ${acctExtra}` : acctExtra
      }
    }
  }

  // 4. Preserve any remaining wrapped text in unlabeled columns (and non-numeric memo overflow in money columns).
  for (let c = 0; c < contCells.length && c < targetRow.length; c += 1) {
    if (c === dateCol || c === refCol || c === descCol || c === counterpartyName || c === counterpartyAccount) {
      continue
    }
    const piece = (contCells[c] ?? "").trim()
    if (!piece) continue
    if (moneyColSet.has(c)) {
      if (parseStatementVnd(piece) === null && descCol !== null) {
        targetRow[descCol] = targetRow[descCol] ? `${targetRow[descCol]} ${piece}` : piece
      }
      continue
    }
    if (descCol !== null && !targetRow[c] && /[A-Za-zÀ-ỹ]/.test(piece)) {
      targetRow[descCol] = targetRow[descCol] ? `${targetRow[descCol]} ${piece}` : piece
    } else {
      targetRow[c] = targetRow[c] ? `${targetRow[c]} ${piece}` : piece
    }
  }
}

/**
 * Reconstructs a tabular 2D `string[][]` grid from positioned PDF text fragments across
 * all pages, suitable for `detectBankLayout()` / `analyzeStatementGrid()`.
 */
export function extractPdfTableGrid(
  pages: readonly PdfPageText[],
  options: PdfTableExtractionOptions = {}
): PdfTableExtractionResult {
  const maxRows = options.maxRows ?? DEFAULT_MAX_EXTRACTED_ROWS
  const processedPages = pages.length
  const totalPages = options.totalPages ?? processedPages
  const truncatedByPages = options.truncatedByPages ?? totalPages > processedPages

  if (processedPages === 0) {
    return {
      grid: [],
      totalPages,
      processedPages: 0,
      truncatedByPages,
      truncatedByRows: false,
      totalExtractedChars: 0,
      isLikelyScanned: false,
    }
  }

  const allVisualLines: VisualLine[] = []
  let totalExtractedChars = 0
  let totalFragments = 0
  let truncatedByFragments = false
  let anyImageOperators = false

  for (const page of pages) {
    if (page.hasImageOperators) anyImageOperators = true
    const remainingBudget = MAX_TOTAL_FRAGMENTS - totalFragments
    if (remainingBudget <= 0) {
      truncatedByFragments = true
      break
    }
    const { lines, extractedChars, fragmentCount, hitFragmentCap } = buildPageVisualLines(page, remainingBudget)
    totalExtractedChars += extractedChars
    totalFragments += fragmentCount
    if (hitFragmentCap) truncatedByFragments = true
    allVisualLines.push(...lines)
  }

  const avgCharsPerPage = totalExtractedChars / processedPages
  const isLikelyScanned = totalExtractedChars < 40 || (anyImageOperators && avgCharsPerPage < 15)

  if (isLikelyScanned) {
    return {
      grid: [],
      totalPages,
      processedPages,
      truncatedByPages,
      truncatedByRows: false,
      totalExtractedChars,
      isLikelyScanned: true,
    }
  }

  // Filter out standalone pagination & bottom-8% boilerplate footers across all pages,
  // comparing against the last KEPT line (not a previously dropped footer) so stacked
  // multi-line footers are dropped cleanly; if a boilerplate line sits right below a
  // kept line (<= 3x font height), flag `hasAmbiguousContinuation` instead of silently merging.
  let hasAmbiguousContinuation = false
  const cleanLines: VisualLine[] = []
  let lastNonFooterKeptLine: VisualLine | null = null
  for (const line of allVisualLines) {
    if (isPaginationLine(line.fullText)) {
      const inMargin = line.pageHeight <= 0 || line.y <= line.pageHeight * 0.1 || line.y >= line.pageHeight * 0.9
      if (inMargin) continue
    }
    if (!isBottomBoilerplateFooter(line)) {
      cleanLines.push(line)
      const isBottomMarginMetadata =
        line.pageHeight > 0 && line.y <= line.pageHeight * 0.08 && isFooterMetadataLine(line.fullText)
      if (!isBottomMarginMetadata) {
        lastNonFooterKeptLine = line
      }
      continue
    }
    const lineHeight = Math.max(line.segments[0]?.height ?? 10, 10)
    if (
      lastNonFooterKeptLine !== null &&
      lastNonFooterKeptLine.pageNumber === line.pageNumber &&
      lastNonFooterKeptLine.y - line.y <= lineHeight * 3
    ) {
      hasAmbiguousContinuation = true
      cleanLines.push(line)
      lastNonFooterKeptLine = line
    }
  }

  if (cleanLines.length === 0) {
    return {
      grid: [],
      totalPages,
      processedPages,
      truncatedByPages,
      truncatedByRows: false,
      totalExtractedChars,
      isLikelyScanned: false,
    }
  }

  const header = discoverHeader(cleanLines)
  const grid: string[][] = []
  let truncatedByRows = truncatedByFragments

  if (header) {
    const headerPage = cleanLines[header.lineIndex].pageNumber

    // Preserve page 1 (and cover preamble) lines above the table header for 47-bank & VND detection.
    const preambleLines = cleanLines.slice(0, header.lineIndex)
    const preambleLineSet = new Set<string>()
    for (const line of preambleLines) {
      const norm = normalizeHeaderText(line.fullText)
      if (norm.length >= 6) preambleLineSet.add(norm)
    }

    if (preambleLines.length > MAX_PREAMBLE_ROWS) {
      truncatedByRows = true
    }
    const cappedPreamble =
      preambleLines.length <= MAX_PREAMBLE_ROWS ? preambleLines : preambleLines.slice(0, MAX_PREAMBLE_ROWS)

    for (const line of cappedPreamble) {
      grid.push([line.fullText])
    }

    // Emit the merged header row.
    grid.push(header.segments.map((s) => s.text))

    const bodyLines = cleanLines.slice(header.lineIndex + header.consumedLines)

    // Refine column splits using whitespace valley projection on the first ~40 data lines.
    const valleySamples = bodyLines.filter(
      (line) =>
        !matchesRepeatedHeaderLine(line, header) &&
        !(!lineLooksLikeTransactionData(line) && preambleLineSet.has(normalizeHeaderText(line.fullText))) &&
        !isSummaryText(line.fullText)
    )
    const splits = computeRefinedColumnSplits(header.segments, valleySamples)
    const moneyCols = getMoneyColumnIndices(header.columns)
    const moneyColSet = new Set<number>(moneyCols)

    // Precompute the last body line index that carries a transaction date or valid money amount.
    // Only lines strictly AFTER `lastTxLineIndex` are treated as footer metadata so mid-table
    // wrapped transfer memos mentioning a bank name or currency are never cut out of their row.
    let lastTxLineIndex = -1
    for (let k = bodyLines.length - 1; k >= 0; k -= 1) {
      const candLine = bodyLines[k]
      const candCells = assignSegmentsToColumns(candLine.segments, splits)
      if (candCells.every((c) => c === "")) continue
      if (isSummaryRow(candCells, candLine.fullText, header.columns)) continue
      if (hasValidMoneyInRow(candCells, moneyCols) || rowStartsNewDate(candCells, header.columns.date, true)) {
        lastTxLineIndex = k
        break
      }
    }

    let currentRow: string[] | null = null
    let currentRowPage = -1
    let lastRowLineY = 0
    let continuationCount = 0
    let deferredFooterPage = -1
    const deferredPageFooters: string[] = []

    for (let i = 0; i < bodyLines.length; i += 1) {
      const line = bodyLines[i]

      // Deduplicate repeated headers and top-of-page bank banners on pages 2..N.
      if (line.pageNumber > headerPage) {
        const nextLine = i + 1 < bodyLines.length ? bodyLines[i + 1] : null
        if (nextLine && matchesRepeatedTwoLineHeader(line, nextLine, header)) {
          i += 1
          continue
        }
        if (matchesRepeatedHeaderLine(line, header)) {
          continue
        }
        const normFull = normalizeHeaderText(line.fullText)
        if (normFull.length >= 6 && !lineLooksLikeTransactionData(line) && preambleLineSet.has(normFull)) {
          continue
        }
      }

      const cells = assignSegmentsToColumns(line.segments, splits)
      if (cells.every((c) => c === "")) continue

      // Summary / opening / closing balance rows are never merged into preceding transactions.
      if (isSummaryRow(cells, line.fullText, header.columns)) {
        const lineHeight = Math.max(line.segments[0]?.height ?? 10, 10)
        if (
          currentRow !== null &&
          !hasValidMoneyInRow(cells, moneyCols) &&
          line.pageNumber === currentRowPage &&
          lastRowLineY - line.y <= lineHeight * 2.2
        ) {
          hasAmbiguousContinuation = true
        }
        if (grid.length >= maxRows) {
          truncatedByRows = true
          break
        }
        grid.push(cells)
        currentRow = null
        currentRowPage = -1
        continuationCount = 0
        continue
      }

      const hasMoney = hasValidMoneyInRow(cells, moneyCols)
      const startsNewDate = rowStartsNewDate(cells, header.columns.date, true)

      // Strictly after the last transaction row, emit bank banners, currency labels, export timestamps,
      // time-range footers, or any non-wrapped footer block (outside normal 2.2x line spacing) as separate rows.
      if (i > lastTxLineIndex && !hasMoney && !startsNewDate) {
        const lineHeight = Math.max(line.segments[0]?.height ?? 10, 10)
        const outsideWrapSpacing =
          currentRow === null || line.pageNumber !== currentRowPage || lastRowLineY - line.y > lineHeight * 2.2
        const footerMeta = isFooterMetadataLine(line.fullText)
        if (footerMeta || outsideWrapSpacing) {
          if (!outsideWrapSpacing) {
            hasAmbiguousContinuation = true
          } else if (
            currentRow !== null &&
            line.pageNumber > currentRowPage &&
            !footerMeta &&
            [
              header.columns.description,
              header.columns.ref,
              header.columns.counterpartyName,
              header.columns.counterpartyAccount,
            ].some((col) => col !== null && Boolean((cells[col] ?? "").trim()))
          ) {
            // A non-metadata line at the top of a new page after the last transaction may be its wrapped memo.
            hasAmbiguousContinuation = true
          }
          if (grid.length >= maxRows) {
            truncatedByRows = true
            break
          }
          grid.push([line.fullText])
          currentRow = null
          currentRowPage = -1
          continuationCount = 0
          continue
        }
      }

      if (
        i <= lastTxLineIndex &&
        currentRow === null &&
        line.pageNumber === deferredFooterPage &&
        !hasMoney &&
        !startsNewDate
      ) {
        // Subsequent lines of a multi-line footer on the same page stay deferred when no transaction follows on that page.
        let hasLaterTxOnPage = false
        for (let j = i + 1; j < bodyLines.length; j += 1) {
          const candidate = bodyLines[j]
          if (candidate.pageNumber !== line.pageNumber) break
          const candCells = assignSegmentsToColumns(candidate.segments, splits)
          if (candCells.every((c) => c === "")) continue
          if (isSummaryRow(candCells, candidate.fullText, header.columns)) continue
          if (hasValidMoneyInRow(candCells, moneyCols) || rowStartsNewDate(candCells, header.columns.date, true)) {
            hasLaterTxOnPage = true
            break
          }
        }
        if (!hasLaterTxOnPage) {
          deferredPageFooters.push(line.fullText)
          continue
        }
      }

      if (currentRow !== null && !hasMoney && !startsNewDate && continuationCount >= MAX_CONTINUATION_LINES) {
        hasAmbiguousContinuation = true
      }

      if (currentRow !== null && !hasMoney && !startsNewDate && continuationCount < MAX_CONTINUATION_LINES) {
        // Find the next transaction anchor on the same page as `line`.
        let nextAnchorY: number | null = null
        for (let j = i + 1; j < bodyLines.length; j += 1) {
          const candidate = bodyLines[j]
          if (candidate.pageNumber !== line.pageNumber) break
          const candCells = assignSegmentsToColumns(candidate.segments, splits)
          if (candCells.every((c) => c === "")) continue
          if (
            isSummaryRow(candCells, candidate.fullText, header.columns) ||
            (j > lastTxLineIndex && isFooterMetadataLine(candidate.fullText))
          ) {
            break
          }
          if (hasValidMoneyInRow(candCells, moneyCols) || rowStartsNewDate(candCells, header.columns.date, true)) {
            nextAnchorY = candidate.y
            break
          }
        }

        if (nextAnchorY !== null) {
          if (line.pageNumber !== currentRowPage) {
            // A continuation line at the top of a new page before that page's first dated/money row
            // is ambiguous (may be the leading wrapped memo of page N's first vertically-centred row).
            hasAmbiguousContinuation = true
          } else {
            const prevGap = lastRowLineY - line.y
            const nextGap = line.y - nextAnchorY
            if (prevGap >= 0 && nextGap >= 0 && nextGap <= prevGap * 1.15) {
              hasAmbiguousContinuation = true
            }
          }
        } else if (i <= lastTxLineIndex) {
          // No transaction follows on this page: defer any footer-metadata line or any line outside
          // normal wrap spacing (2.2x line height) instead of merging page footers into the last transaction.
          const lineHeight = Math.max(line.segments[0]?.height ?? 10, 10)
          const gapFromPrev = line.pageNumber === currentRowPage ? lastRowLineY - line.y : Number.POSITIVE_INFINITY
          const outsideWrapSpacing = line.pageNumber !== currentRowPage || gapFromPrev > lineHeight * 2.2
          const footerMeta = isFooterMetadataLine(line.fullText)
          if (footerMeta || outsideWrapSpacing) {
            const memoCols = new Set(
              [
                header.columns.description,
                header.columns.ref,
                header.columns.counterpartyName,
                header.columns.counterpartyAccount,
              ].filter((col): col is number => col !== null)
            )
            const nonEmptyCols = cells.map((c, idx) => (c.trim() ? idx : -1)).filter((idx) => idx >= 0)
            const onlyInMemoCols = nonEmptyCols.length > 0 && nonEmptyCols.every((idx) => memoCols.has(idx))
            if (
              !outsideWrapSpacing ||
              (!footerMeta && (extractGvCodes(line.fullText).codes.length > 0 || onlyInMemoCols))
            ) {
              hasAmbiguousContinuation = true
            }
            deferredPageFooters.push(line.fullText)
            deferredFooterPage = line.pageNumber
            currentRow = null
            currentRowPage = -1
            continuationCount = 0
            continue
          }
          if (gapFromPrev > lineHeight * 1.5) {
            hasAmbiguousContinuation = true
          }
        }

        mergeContinuationIntoRow(currentRow, cells, header.columns, moneyColSet)
        if (line.pageNumber === currentRowPage) {
          lastRowLineY = line.y
        }
        continuationCount += 1
        continue
      }

      if (grid.length >= maxRows) {
        truncatedByRows = true
        break
      }

      grid.push(cells)
      if (hasMoney || startsNewDate) {
        currentRow = cells
        currentRowPage = line.pageNumber
        lastRowLineY = line.y
      } else {
        currentRow = null
        currentRowPage = -1
      }
      continuationCount = 0
    }

    for (const footerText of deferredPageFooters) {
      if (grid.length >= maxRows) {
        truncatedByRows = true
        break
      }
      grid.push([footerText])
    }
  } else {
    // Headerless fallback: preserve preamble lines above first multi-segment table row,
    // then split columns via X-gap whitespace valleys for `inferColumnsFromContent()` / AI mapper.
    const firstTableIdx = cleanLines.findIndex((l) => l.segments.length >= 3)
    if (firstTableIdx < 0) {
      for (const line of cleanLines) {
        if (grid.length >= maxRows) {
          truncatedByRows = true
          break
        }
        grid.push(line.segments.map((s) => s.text))
      }
    } else {
      const preambleLines = cleanLines.slice(0, firstTableIdx)
      const preambleLineSet = new Set<string>()
      for (const line of preambleLines) {
        const norm = normalizeHeaderText(line.fullText)
        if (norm.length >= 6) preambleLineSet.add(norm)
      }
      if (preambleLines.length > MAX_PREAMBLE_ROWS) {
        truncatedByRows = true
      }
      for (const line of preambleLines.slice(0, MAX_PREAMBLE_ROWS)) {
        grid.push([line.fullText])
      }

      const tableLines = cleanLines.slice(firstTableIdx)
      const firstPage = tableLines[0].pageNumber
      const firstTableLine = tableLines[0]
      let exoticHeaderNorm: string | null = null
      if (
        firstTableLine.segments.length >= 3 &&
        !lineHasDateOrMoney(firstTableLine) &&
        !isSummaryText(firstTableLine.fullText)
      ) {
        const candidateNorm = normalizeHeaderText(firstTableLine.fullText)
        if (candidateNorm.length >= 6) {
          exoticHeaderNorm = candidateNorm
        }
      }
      const splits = computeHeaderlessColumnSplits(tableLines)
      const emptyMoneySet = new Set<number>()

      let lastTableTxIdx = -1
      for (let k = tableLines.length - 1; k >= 0; k -= 1) {
        const candLine = tableLines[k]
        const candCells =
          splits.length > 0 ? assignSegmentsToColumns(candLine.segments, splits) : candLine.segments.map((s) => s.text)
        if (candCells.every((c) => c === "")) continue
        if (isSummaryRow(candCells, candLine.fullText, null)) continue
        if (hasValidMoneyInRow(candCells, null) || rowStartsNewDate(candCells, null, false)) {
          lastTableTxIdx = k
          break
        }
      }

      let currentRow: string[] | null = null
      let continuationCount = 0

      for (let i = 0; i < tableLines.length; i += 1) {
        const line = tableLines[i]
        if (line.pageNumber > firstPage) {
          const normFull = normalizeHeaderText(line.fullText)
          if (normFull.length >= 6 && !lineLooksLikeTransactionData(line) && preambleLineSet.has(normFull)) {
            continue
          }
          if (
            exoticHeaderNorm !== null &&
            line.segments.length >= 3 &&
            !lineHasDateOrMoney(line) &&
            normFull === exoticHeaderNorm
          ) {
            continue
          }
        }

        const cells =
          splits.length > 0 ? assignSegmentsToColumns(line.segments, splits) : line.segments.map((s) => s.text)
        if (cells.every((c) => c === "")) continue

        if (isSummaryRow(cells, line.fullText, null)) {
          if (grid.length >= maxRows) {
            truncatedByRows = true
            break
          }
          grid.push(cells)
          currentRow = null
          continuationCount = 0
          continue
        }

        const hasMoney = hasValidMoneyInRow(cells, null)
        const startsNewDate = rowStartsNewDate(cells, null, false)

        if (i > lastTableTxIdx && !hasMoney && !startsNewDate && isFooterMetadataLine(line.fullText)) {
          if (grid.length >= maxRows) {
            truncatedByRows = true
            break
          }
          grid.push([line.fullText])
          currentRow = null
          continuationCount = 0
          continue
        }

        if (currentRow !== null && !hasMoney && !startsNewDate && continuationCount >= MAX_CONTINUATION_LINES) {
          hasAmbiguousContinuation = true
        }

        if (currentRow !== null && !hasMoney && !startsNewDate && continuationCount < MAX_CONTINUATION_LINES) {
          hasAmbiguousContinuation = true
          mergeContinuationIntoRow(currentRow, cells, null, emptyMoneySet)
          continuationCount += 1
          continue
        }

        if (grid.length >= maxRows) {
          truncatedByRows = true
          break
        }

        grid.push(cells)
        currentRow = hasMoney || startsNewDate ? cells : null
        continuationCount = 0
      }
    }
  }

  return {
    grid,
    totalPages,
    processedPages,
    truncatedByPages,
    truncatedByRows,
    totalExtractedChars,
    isLikelyScanned: false,
    ...(hasAmbiguousContinuation ? { hasAmbiguousContinuation: true } : {}),
  }
}
