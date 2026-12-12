import type { NormalizedTx } from "@/server/channels/types"

import type { Cell, Grid } from "../sheet/read"
import { cellText, maskCounterpartyAccount, StatementLayoutError } from "../sheet/table"
import { bankDate, label, vnd, vnInstant, wholeNumber, type LocalDate } from "../sheet/text"
import type { ParsedStatement, StatementCoverage } from "../types"

import { detectBannerBankBins } from "./banks"
import { redactPiiText, scrubDescription, scrubExplicitAccount, scrubUniversalCells } from "./pii"

/**
 * Production `universal-vn` two-pass Vietnamese bank statement parser
 * (DOS/Give#609) covering all 47 NAPAS banks in `@/lib/banks`.
 *
 * Pass 1: Bilingual Vietnamese/English header keyword matching (split debit/credit
 *         OR single signed amount OR unsigned amount + direction column, always
 *         with a running-balance column).
 * Pass 2: Deterministic mathematical column inference for abbreviated, custom,
 *         or headerless exports — verifies exact `BigInt` running-balance
 *         continuity across >= 3 consecutive transitions (oldest-first or
 *         newest-first).
 *
 * Non-negotiable safety invariants:
 * - Exact integer `BigInt` VND arithmetic (never floats).
 * - Continuous running balance verified on every transaction row + optional
 *   opening/closing header balances.
 * - Foreign currency refusal (USD, EUR, JPY, GBP, SGD, AUD, KRW, THB, etc.).
 * - Cross-bank banner refusal across all 47 NAPAS banks when target `bankBin`
 *   context is provided (or when a file carries conflicting bank banners).
 * - Decree 13 PII scrubbing (`****XXXX` on counterparty accounts, phones, CCCDs).
 * - Honest period & coverage extraction (never guesses a period from rows).
 */

export { StatementLayoutError as UniversalVnLayoutError }

export interface UniversalVnParseContext {
  /** Six-digit NAPAS BIN of the target receiving account, when known. */
  bankBin?: string
}

type UniversalColumn =
  | "date"
  | "valueDate"
  | "time"
  | "ref"
  | "description"
  | "counterpartyName"
  | "counterpartyAccount"
  | "counterpartyBank"
  | "debit"
  | "credit"
  | "amount"
  | "direction"
  | "fee"
  | "vat"
  | "balance"
  | "currency"

type ColumnMap = Partial<Record<UniversalColumn, number>>

type AmountMode = "split" | "signed" | "unsigned_dir" | "debit_only"

interface DetectedLayout {
  columns: ColumnMap
  mode: AmountMode
  headerIndex: number
  dataStart: number
  /** Pre-collected row indices when Pass 2 inferred the data block; null for Pass 1. */
  dataEnd: number | null
}

const ZERO = BigInt(0)
const MAX_TRANSACTIONS = 5000
const MIN_PASS2_ROWS = 4 // >= 3 consecutive running-balance transitions
const MAX_PASS2_NUMERIC_COLS = 20

const DATE_TEXT =
  "(\\d{4}-\\d{2}-\\d{2}|\\d{1,2}/\\d{1,2}/(?:\\d{4}|\\d{2})|\\d{1,2}-\\d{1,2}-(?:\\d{4}|\\d{2})|\\d{1,2}\\.\\d{1,2}\\.(?:\\d{4}|\\d{2}))"
const TIME_TEXT = "(?:(?:[,.] ?| |t)(\\d{1,2}:\\d{2}(?::\\d{2})?(?: ?(?:am|pm|sa|ch))?))?"
const CELL_GAP = " | "
const FROM_GAP = "(?: ?/ ?from(?: date)?)?:?(?: \\| | )?"
const TO_GAP = "(?: ?/ ?to(?: date)?)?:?(?: \\| | )?"
const PERIOD = new RegExp(
  `(?:tu ngay${FROM_GAP}|from(?: date)?:?(?: \\| | )?)${DATE_TEXT}${TIME_TEXT}.*?(?:den ngay${TO_GAP}|to(?: date)?:?(?: \\| | )?)${DATE_TEXT}${TIME_TEXT}`
)
const SINGLE_FROM = new RegExp(`(?:^| \\| )(?:tu ngay${FROM_GAP}|from(?: date)?:?(?: \\| | )?)${DATE_TEXT}${TIME_TEXT}`)
const SINGLE_TO = new RegExp(`(?:^| \\| )(?:den ngay${TO_GAP}|to(?: date)?:?(?: \\| | )?)${DATE_TEXT}${TIME_TEXT}`)
const PERIOD_DATE = new RegExp(`${DATE_TEXT}${TIME_TEXT}[,.]?`, "g")
const DATE_ONLY = new RegExp(`${DATE_TEXT}[,.]?`, "g")
const HAS_DATE = new RegExp(DATE_TEXT)
const ONE_DATE = new RegExp(DATE_TEXT)

const ANY_TIME_SOURCE =
  "(?<!\\d|\\d[.,:])\\d{1,2} ?: ?\\d{2}(?![\\d])|(?<!\\d|\\d[.,:])\\d{1,2} ?(?:h|g|gio)(?: ?\\d{2}|(?![a-z\\d]))|(?<!\\d|\\d[.,:])\\d{1,2}\\.\\d{2}(?![\\d.,])|(?<!\\d|\\d[.,:])\\d{1,2} ?(?:am|pm|sa|ch)\\b"
const ANY_TIME = new RegExp(ANY_TIME_SOURCE)
const ANY_TIMES = new RegExp(ANY_TIME_SOURCE, "g")
const SEP = "(?:-|–|—|~|→|/|to|den)"
const WHOLE_DAY_RANGE = new RegExp(
  `(?<![\\d:.,])(?:0?0:00(?::00)?|12:00(?::00)? ?(?:am|sa)) ?${SEP} ?(?:23:59(?::\\d{2})?|24:00(?::00)?|11:59(?::\\d{2})? ?(?:pm|ch))(?![\\d:])`,
  "g"
)
const TIME_RANGE = /\b(tu gio|den gio|from time|to time|gio bat dau|gio ket thuc|start time|end time)\b/
const EXPORT_LABEL =
  /^(?:ngay gio in|gio in|printed on|printed at|ngay in|in luc|thoi gian in|printed time|print time|ngay gio in bao cao|thoi gian in bao cao|printed date|thoi diem in|ngay gio xuat|ngay xuat|thoi gian xuat|exported at|export time|export date|ngay tao|created on|ngay lap|ngay xuat sao ke)$/
const DOTTED_TIME = /^\d{1,2}\.\d{2}$/
const DATE_TIME_ONLY = /^[\d/:.,\- ]*(?:(?:am|pm|sa|ch)[\d/:.,\- ]*)?$/
const START_OF_DAY = /^(?:0?0:00(?::00)?|12:00(?::00)? ?(?:am|sa))$/
const END_OF_DAY = /^(?:23:59(?::\d{2})?|11:59(?::\d{2})? ?(?:pm|ch))$/
const CLOCK_ONLY = /^(\d{1,2}):(\d{2})(?::(\d{2}))?$/

const OPENING = /^(so du dau|so du dau ngay|so du dau ky|opening balance|beginning balance|begin balance)$/
const CLOSING = /^(so du cuoi|so du cuoi ngay|so du cuoi ky|closing balance|ending balance|end balance)$/
const CURRENCY = /^(loai tien|loai tien te|tien te|don vi tinh|don vi tien te|currency)$/
const UNIT = /\(?\s*vn[dđ]\s*\)?/gi
const TRAILING_VND = /\s*(?:vn[dđ]|₫)$/i
const FOREIGN_CURRENCY =
  /\b(?:usd|eur|gbp|jpy|aud|cad|sgd|chf|cny|krw|thb|hkd|twd|myr|lak|khr|idr|php|nzd|rub)\b|[$€£¥₩฿]/i

const SUMMARY =
  /^(so du (dau|cuoi)( (ngay|ky))?|so du hien tai|tong (cong|ghi no|ghi co|phi|vat|thue gtgt|phat sinh no|phat sinh co|rut ra|gui vao|so tien no|so tien co|lenh ghi no|lenh ghi co|giao dich|so giao dich)|cong( phat sinh)?|(opening|beginning|closing|ending|actual) balance|total( (debits|credits|debit|credit|fees|vat|withdrawals|deposits|debit transaction|credit transaction|transactions))?)$/

const PERIOD_SCAN_CHARS = 300

const FULL_HEADER_MAP: Record<string, UniversalColumn> = {
  "cr/dr": "direction",
  "dr/cr": "direction",
  "c/d": "direction",
  "d/c": "direction",
  "no/co": "direction",
  "co/no": "direction",
  "debit/credit": "direction",
  "credit/debit": "direction",
  "date/time": "date",
  "ngay/gio": "date",
}

const HEADERS: Record<UniversalColumn, readonly string[]> = {
  date: [
    "ngay giao dich",
    "ngay gd",
    "ngay hach toan",
    "ngay",
    "ngay gio",
    "ngay gio giao dich",
    "ngay gio gd",
    "ngay chung tu",
    "ngay ct",
    "thoi gian giao dich",
    "thoi gian gd",
    "transaction date",
    "txn date",
    "tnx date",
    "posting date",
    "post date",
    "trans date",
    "date",
    "datetime",
  ],
  valueDate: ["ngay hieu luc", "ngay gia tri", "value date", "effective date"],
  time: ["gio", "gio gd", "gio giao dich", "thoi gian", "time", "txn time", "transaction time"],
  ref: [
    "so ct",
    "so chung tu",
    "so but toan",
    "so tham chieu",
    "so gd",
    "ma giao dich",
    "ma gd",
    "ma tham chieu",
    "ma but toan",
    "doc no",
    "doc number",
    "ref",
    "ref no",
    "reference",
    "reference no",
    "reference number",
    "transaction id",
    "transaction no",
    "transaction number",
    "txn id",
    "trace no",
    "ft no",
    "journal no",
  ],
  description: [
    "noi dung",
    "noi dung giao dich",
    "noi dung chi tiet",
    "dien giai",
    "mo ta",
    "chi tiet",
    "chi tiet giao dich",
    "ghi chu",
    "loi nhan",
    "description",
    "transaction description",
    "transactions in detail",
    "details",
    "detail",
    "narrative",
    "particulars",
    "remark",
    "remarks",
    "memo",
    "content",
  ],
  counterpartyAccount: [
    "tai khoan doi ung",
    "so tai khoan doi ung",
    "tk doi ung",
    "stk doi ung",
    "so tk doi ung",
    "tai khoan thu huong",
    "tai khoan chuyen",
    "so tai khoan doi tac",
    "stk doi tac",
    "counterparty",
    "counterparty account",
    "offset account",
    "beneficiary account",
    "remitter account",
    "contra account",
  ],
  counterpartyName: [
    "ten tai khoan doi ung",
    "ten doi tac",
    "doi tac",
    "doi tac giao dich",
    "ten don vi doi ung",
    "nguoi thu huong",
    "ten nguoi gui",
    "ten nguoi nhan",
    "counterparty name",
    "beneficiary name",
    "remitter name",
    "contra name",
  ],
  counterpartyBank: [
    "ngan hang doi ung",
    "ngan hang doi tac",
    "ten ngan hang doi ung",
    "counterparty bank",
    "bank name",
    "beneficiary bank",
  ],
  debit: [
    "phat sinh no",
    "ghi no",
    "so tien ghi no",
    "so tien no",
    "tien ra",
    "rut ra",
    "rut tien",
    "chi",
    "debit",
    "debit amount",
    "withdrawal",
    "withdrawals",
    "dr",
    "money out",
    "amount out",
  ],
  credit: [
    "phat sinh co",
    "ghi co",
    "so tien ghi co",
    "so tien co",
    "tien vao",
    "gui vao",
    "gui tien",
    "nop tien",
    "thu",
    "credit",
    "credit amount",
    "deposit",
    "deposits",
    "cr",
    "money in",
    "amount in",
  ],
  amount: [
    "so tien",
    "so tien giao dich",
    "so tien gd",
    "phat sinh",
    "gia tri",
    "gia tri giao dich",
    "bien dong",
    "bien dong so du",
    "amount",
    "transaction amount",
    "txn amount",
    "signed amount",
    "net amount",
    "change",
  ],
  direction: ["loai", "loai gd", "loai giao dich", "dc", "cd", "type", "direction"],
  fee: ["phi", "phi giao dich", "phi gd", "fee", "fees", "charge", "charges"],
  vat: ["thue", "thue gtgt", "vat", "tax"],
  balance: [
    "so du",
    "so du sau gd",
    "so du sau giao dich",
    "so du tai khoan",
    "so du kha dung",
    "so du cuoi",
    "so du hien tai",
    "balance",
    "running balance",
    "balance after",
    "ending balance",
    "available balance",
    "closing balance",
    "ledger balance",
  ],
  currency: ["loai tien", "loai tien te", "tien te", "don vi tien te", "currency", "ccy"],
}

const CREDIT_MARKERS = new Set(["cr", "c", "credit", "co", "ghi co", "tien vao", "thu", "in", "+", "deposit"])
const DEBIT_MARKERS = new Set(["dr", "d", "debit", "no", "ghi no", "tien ra", "chi", "out", "-", "withdrawal"])

const TEXT_COLUMNS: readonly UniversalColumn[] = [
  "description",
  "counterpartyAccount",
  "counterpartyName",
  "counterpartyBank",
]

function isDate(cell: Cell | undefined): cell is LocalDate {
  return cell !== null && cell !== undefined && typeof cell === "object" && "day" in cell
}

function isBlank(row: readonly Cell[]): boolean {
  return row.every((cell) => cellText(cell) === "")
}

function parts(text: string): string[] {
  return text
    .split(/[/\n]/)
    .map(label)
    .filter((part) => part !== "")
}

function rawParts(text: string): string[] {
  return text
    .split(/[/\n]/)
    .map((part) => part.trim().toLowerCase())
    .filter((part) => part !== "")
}

function foldRow(row: readonly Cell[]): string[] {
  return row.map((cell) => label(cellText(cell).normalize("NFKC"))).filter((cell) => cell !== "")
}

function cellDate(cell: Cell | undefined): LocalDate {
  if (isDate(cell)) return cell
  if (typeof cell !== "string") throw new Error("not a date")
  return bankDate(cell)
}

function combineDateAndTime(date: LocalDate, timeCell: Cell | undefined): LocalDate {
  if (date.time !== null || timeCell === undefined || timeCell === null) return date
  const text = cellText(timeCell)
  if (text === "") return date
  const m = CLOCK_ONLY.exec(text)
  if (!m) return date
  const h = Number(m[1])
  const mi = Number(m[2])
  const s = m[3] === undefined ? 0 : Number(m[3])
  if (h > 23 || mi > 59 || s > 59) throw new Error("not a time of day")
  const pad = (n: number) => String(n).padStart(2, "0")
  return { day: date.day, time: `${pad(h)}:${pad(mi)}:${pad(s)}` }
}

/**
 * Exact integer `BigInt` VND parser supporting optional leading `+` (for signed
 * amount columns) and trailing `VND`/`₫`, while rejecting foreign currencies
 * and fractional minor units.
 */
function parseUniversalAmount(cell: Cell | undefined, allowPlus: boolean): bigint | null {
  if (cell === undefined || cell === null) return null
  if (isDate(cell)) throw new Error("not an amount")
  if (typeof cell === "object") return wholeNumber(cell.number)
  const trimmed = cell.trim()
  if (trimmed === "" || trimmed === "-" || trimmed === "--") return null
  if (FOREIGN_CURRENCY.test(trimmed)) throw new StatementLayoutError("not a VND statement")
  let cleaned = trimmed.replace(TRAILING_VND, "").trim()
  if (allowPlus && cleaned.startsWith("+")) {
    cleaned = cleaned.slice(1).trim()
    if (cleaned === "" || cleaned.startsWith("-") || cleaned.startsWith("+")) {
      throw new Error("not an amount")
    }
  }
  return vnd(cleaned)
}

function parseDirection(cell: Cell | undefined): "in" | "out" | null {
  const raw = cellText(cell)
  if (raw === "") return null
  const folded = label(raw)
  if (CREDIT_MARKERS.has(folded) || raw === "+") return "in"
  if (DEBIT_MARKERS.has(folded) || raw === "-") return "out"
  return null
}

function readsAs(read: () => unknown): boolean {
  try {
    return read() !== null
  } catch {
    return false
  }
}

function matchHeaderPart(folded: string, rawLower: string): UniversalColumn | undefined {
  const cleanRaw = rawLower
    .replace(/\(\s*vn[dđ]\s*\)/g, "")
    .replace(/[:\s]+$/g, "")
    .trim()
  if (cleanRaw === "nợ") return "debit"
  if (cleanRaw === "có") return "credit"
  const columns = Object.keys(HEADERS) as UniversalColumn[]
  return columns.find((column) => HEADERS[column].includes(folded))
}

function matchHeaderCell(text: string): UniversalColumn | undefined {
  const fullFolded = label(text)
  if (fullFolded === "") return undefined
  if (fullFolded in FULL_HEADER_MAP) return FULL_HEADER_MAP[fullFolded]

  const foldedParts = parts(text)
  if (foldedParts.length === 0) return undefined
  const originalParts = rawParts(text)
  const matched = foldedParts.map((folded, i) => matchHeaderPart(folded, originalParts[i] ?? ""))
  const unique = new Set(matched)
  if (unique.size !== 1) return undefined
  return [...unique][0]
}

/** Pass 1: Bilingual Vietnamese/English header keyword matching. */
function detectPass1Layout(grid: Grid): DetectedLayout | null {
  for (let r = 0; r < grid.length; r++) {
    const row = grid[r]
    const found: ColumnMap = {}
    row.forEach((cell, index) => {
      const col = matchHeaderCell(cellText(cell))
      if (col !== undefined && found[col] === undefined) {
        found[col] = index
      }
    })
    if (found.date === undefined && found.valueDate !== undefined) {
      found.date = found.valueDate
      delete found.valueDate
    }
    if (found.date === undefined || found.balance === undefined) continue
    if (found.debit !== undefined && found.credit !== undefined) {
      return { columns: found, mode: "split", headerIndex: r, dataStart: r + 1, dataEnd: null }
    }
    if (found.amount !== undefined) {
      const mode: AmountMode = found.direction !== undefined ? "unsigned_dir" : "signed"
      return { columns: found, mode, headerIndex: r, dataStart: r + 1, dataEnd: null }
    }
  }
  return null
}

function isDateMonotonic(dates: readonly LocalDate[]): boolean {
  let prevTimed: string | null = null
  for (let i = 0; i < dates.length; i++) {
    const cur = dates[i]
    if (i > 0 && cur.day < dates[i - 1].day) return false
    if (cur.time !== null) {
      const stamp = `${cur.day} ${cur.time}`
      if (prevTimed !== null && stamp < prevTimed) return false
      prevTimed = stamp
    }
  }
  return true
}

function isSequentialCounter(values: readonly (bigint | null)[]): boolean {
  if (values.length < MIN_PASS2_ROWS) return false
  if (values.some((v) => v === null)) return false
  const nums = values as bigint[]
  const first = nums[0]
  const last = nums[nums.length - 1]
  const n = BigInt(nums.length)
  const asc = first >= ZERO && first <= BigInt(10) && nums.every((v, i) => v === first + BigInt(i))
  const desc =
    last >= ZERO && last <= BigInt(10) && nums.every((v, i) => v === first - BigInt(i)) && first >= n - BigInt(1)
  return asc || desc
}

function isCandidateDataRow(row: readonly Cell[]): boolean {
  let dateCount = 0
  let amountCount = 0
  for (const cell of row) {
    if (readsAs(() => cellDate(cell))) {
      dateCount++
      continue
    }
    if (readsAs(() => parseUniversalAmount(cell, true))) {
      amountCount++
    }
  }
  return dateCount >= 1 && amountCount >= 2
}

function looksLikeAbbreviatedHeader(row: readonly Cell[]): boolean {
  const nonEmpty = row.map(cellText).filter((t) => t !== "")
  if (nonEmpty.length < 3) return false
  if (row.some((cell) => readsAs(() => cellDate(cell)))) return false
  if (row.some((cell) => readsAs(() => parseUniversalAmount(cell, true)))) return false
  const joined = foldRow(row).join(CELL_GAP)
  if (PERIOD.test(joined) || SINGLE_FROM.test(joined) || SINGLE_TO.test(joined)) return false
  return true
}

function labelled(rows: Grid, pattern: RegExp): Cell | undefined {
  for (const row of rows) {
    for (let i = 0; i < row.length; i++) {
      const text = cellText(row[i])
      const colon = text.indexOf(":")
      if (colon > 0 && parts(text.slice(0, colon)).some((p) => pattern.test(p)) && text.slice(colon + 1).trim()) {
        return text.slice(colon + 1).trim()
      }
      if (parts(text).some((p) => pattern.test(p))) {
        return row.slice(i + 1).find((cell) => cellText(cell) !== "") ?? null
      }
    }
  }
  return undefined
}

function balanceAt(rows: Grid, pattern: RegExp): bigint | null {
  const cell = labelled(rows, pattern)
  if (cell === undefined || cell === null) return null
  try {
    return parseUniversalAmount(typeof cell === "string" ? cell.replace(UNIT, "") : cell, true)
  } catch {
    throw new StatementLayoutError("unreadable balance outside the table")
  }
}

/**
 * Pass 2: Deterministic mathematical column inference for abbreviated, custom,
 * or headerless statements. Requires >= 4 transaction rows (>= 3 consecutive
 * running-balance transitions) verified with exact `BigInt` math.
 */
function detectPass2Layout(grid: Grid): DetectedLayout | null {
  // Find the longest contiguous run of candidate transaction rows (skipping blank rows).
  let bestIndices: number[] = []
  let current: number[] = []
  for (let r = 0; r < grid.length; r++) {
    if (isBlank(grid[r])) continue
    if (isCandidateDataRow(grid[r])) {
      current.push(r)
      if (current.length > bestIndices.length) bestIndices = current
    } else {
      current = []
    }
  }
  if (bestIndices.length < MIN_PASS2_ROWS || bestIndices.length > MAX_TRANSACTIONS) return null

  const dataStart = bestIndices[0]
  const dataEnd = bestIndices[bestIndices.length - 1] + 1
  const dataRows = bestIndices.map((idx) => grid[idx])

  // Check if the last non-blank row immediately before the data block is an abbreviated header.
  let headerIndex = -1
  for (let r = dataStart - 1; r >= 0; r--) {
    if (isBlank(grid[r])) continue
    if (looksLikeAbbreviatedHeader(grid[r])) headerIndex = r
    break
  }

  const above = grid.slice(0, headerIndex >= 0 ? headerIndex : dataStart)
  const after = grid.slice(dataEnd)
  const outside = [...above, ...after]
  let openingHint: bigint | null = null
  let closingHint: bigint | null = null
  try {
    openingHint = balanceAt(outside, OPENING)
    closingHint = balanceAt(outside, CLOSING)
  } catch {
    // Let the main parser handle malformed outside balances cleanly.
  }

  const maxCols = Math.max(...dataRows.map((row) => row.length))

  // 1. Find monotonic date columns.
  const dateCandidates: { col: number; dates: LocalDate[]; hasTime: boolean; forward: boolean; reverse: boolean }[] = []
  for (let c = 0; c < maxCols; c++) {
    const parsed: LocalDate[] = []
    let allDates = true
    for (const row of dataRows) {
      try {
        parsed.push(cellDate(row[c]))
      } catch {
        allDates = false
        break
      }
    }
    if (!allDates) continue
    const forward = isDateMonotonic(parsed)
    const reverse = isDateMonotonic(parsed.toReversed())
    if (!forward && !reverse) continue
    dateCandidates.push({
      col: c,
      dates: parsed,
      hasTime: parsed.some((d) => d.time !== null),
      forward,
      reverse,
    })
  }
  if (dateCandidates.length === 0) return null
  const chosenDate = dateCandidates.find((d) => d.hasTime) ?? dateCandidates[0]

  // Optional separate clock time column if chosenDate is date-only.
  let timeCol: number | undefined
  if (!chosenDate.hasTime) {
    for (let c = 0; c < maxCols; c++) {
      if (c === chosenDate.col) continue
      if (dataRows.every((row) => CLOCK_ONLY.test(cellText(row[c])))) {
        timeCol = c
        break
      }
    }
  }

  // Recompute forward/reverse with combined times if timeCol exists.
  const combinedDates =
    timeCol === undefined
      ? chosenDate.dates
      : chosenDate.dates.map((d, i) => combineDateAndTime(d, dataRows[i][timeCol]))
  const allowedOrders: ("forward" | "reverse")[] = []
  if (isDateMonotonic(combinedDates)) allowedOrders.push("forward")
  if (isDateMonotonic(combinedDates.toReversed())) allowedOrders.push("reverse")
  if (allowedOrders.length === 0) return null

  // 2. Collect numeric columns (strict whole VND BigInt) and direction columns.
  const dateColSet = new Set(dateCandidates.map((d) => d.col))
  const numericValues = new Map<number, (bigint | null)[]>()
  const balanceCandidates: number[] = []
  const dirCandidates = new Map<number, ("in" | "out")[]>()

  for (let c = 0; c < maxCols; c++) {
    if (dateColSet.has(c) || c === timeCol) continue

    // Try numeric column.
    const vals: (bigint | null)[] = []
    let ok = true
    let nonNull = 0
    for (const row of dataRows) {
      try {
        const v = parseUniversalAmount(row[c], true)
        vals.push(v)
        if (v !== null) nonNull++
      } catch {
        ok = false
        break
      }
    }
    if (ok && nonNull > 0 && !isSequentialCounter(vals)) {
      numericValues.set(c, vals)
      if (nonNull === dataRows.length) balanceCandidates.push(c)
      continue
    }

    // Try direction column.
    const dirs: ("in" | "out")[] = []
    let allDir = true
    for (const row of dataRows) {
      const dir = parseDirection(row[c])
      if (dir === null) {
        allDir = false
        break
      }
      dirs.push(dir)
    }
    if (allDir) dirCandidates.set(c, dirs)
  }

  const numericCols = [...numericValues.keys()]
  if (balanceCandidates.length === 0 || numericCols.length > MAX_PASS2_NUMERIC_COLS) return null

  const n = dataRows.length

  const verifyChain = (
    order: "forward" | "reverse",
    balCol: number,
    deltaAt: (idx: number) => bigint | null
  ): boolean => {
    const bals = numericValues.get(balCol)!
    let prevBal: bigint | null = null
    for (let step = 0; step < n; step++) {
      const idx = order === "forward" ? step : n - 1 - step
      const delta = deltaAt(idx)
      const bal = bals[idx]
      if (delta === null || delta === ZERO || bal === null) return false
      if (step === 0) {
        if (openingHint !== null && openingHint + delta !== bal) return false
      } else if (prevBal! + delta !== bal) {
        return false
      }
      prevBal = bal
    }
    if (closingHint !== null && prevBal !== closingHint) return false
    return true
  }

  interface MatchCandidate {
    mode: AmountMode
    columns: ColumnMap
    order: "forward" | "reverse"
  }

  // Priority 1: Split debit + credit + balance (both debit and credit have >= 1 positive value).
  const splitMatches: MatchCandidate[] = []
  for (const b of balanceCandidates) {
    for (const d of numericCols) {
      if (d === b) continue
      const dVals = numericValues.get(d)!
      if (dVals.some((v) => v !== null && v < ZERO)) continue
      if (!dVals.some((v) => v !== null && v > ZERO)) continue
      for (const c of numericCols) {
        if (c === b || c === d) continue
        const cVals = numericValues.get(c)!
        if (cVals.some((v) => v !== null && v < ZERO)) continue
        if (!cVals.some((v) => v !== null && v > ZERO)) continue
        for (const order of allowedOrders) {
          const ok = verifyChain(order, b, (idx) => {
            const dv = dVals[idx] ?? ZERO
            const cv = cVals[idx] ?? ZERO
            if ((dv === ZERO) === (cv === ZERO)) return null
            return cv > ZERO ? cv : -dv
          })
          if (ok) {
            splitMatches.push({
              mode: "split",
              columns: { date: chosenDate.col, debit: d, credit: c, balance: b },
              order,
            })
          }
        }
      }
    }
  }

  // Priority 2: Unsigned amount + direction + balance.
  const dirMatches: MatchCandidate[] = []
  if (splitMatches.length === 0 && dirCandidates.size > 0) {
    for (const b of balanceCandidates) {
      for (const a of numericCols) {
        if (a === b) continue
        const aVals = numericValues.get(a)!
        if (aVals.some((v) => v === null || v <= ZERO)) continue
        for (const [dirCol, dirs] of dirCandidates.entries()) {
          for (const order of allowedOrders) {
            const ok = verifyChain(order, b, (idx) => (dirs[idx] === "in" ? aVals[idx]! : -aVals[idx]!))
            if (ok) {
              dirMatches.push({
                mode: "unsigned_dir",
                columns: { date: chosenDate.col, amount: a, direction: dirCol, balance: b },
                order,
              })
            }
          }
        }
      }
    }
  }

  // Priority 3: Single signed amount + balance (B[i] === B[i-1] + A[i]).
  const signedMatches: MatchCandidate[] = []
  if (splitMatches.length === 0 && dirMatches.length === 0) {
    for (const b of balanceCandidates) {
      for (const a of numericCols) {
        if (a === b) continue
        const aVals = numericValues.get(a)!
        if (aVals.some((v) => v === null || v === ZERO)) continue
        for (const order of allowedOrders) {
          const ok = verifyChain(order, b, (idx) => aVals[idx])
          if (ok) {
            signedMatches.push({ mode: "signed", columns: { date: chosenDate.col, amount: a, balance: b }, order })
          }
        }
      }
    }
  }

  // Priority 4: Unsigned debit-only + balance (B[i] === B[i-1] - D[i]) when all transactions are debits.
  const debitOnlyMatches: MatchCandidate[] = []
  if (splitMatches.length === 0 && dirMatches.length === 0 && signedMatches.length === 0) {
    for (const b of balanceCandidates) {
      for (const d of numericCols) {
        if (d === b) continue
        const dVals = numericValues.get(d)!
        if (dVals.some((v) => v === null || v <= ZERO)) continue
        for (const order of allowedOrders) {
          const ok = verifyChain(order, b, (idx) => -dVals[idx]!)
          if (ok) {
            debitOnlyMatches.push({
              mode: "debit_only",
              columns: { date: chosenDate.col, debit: d, balance: b },
              order,
            })
          }
        }
      }
    }
  }

  const winningPool =
    splitMatches.length > 0
      ? splitMatches
      : dirMatches.length > 0
        ? dirMatches
        : signedMatches.length > 0
          ? signedMatches
          : debitOnlyMatches

  if (winningPool.length !== 1) return null

  const winner = winningPool[0]
  const columns: ColumnMap = { ...winner.columns }
  if (timeCol !== undefined) columns.time = timeCol

  // Infer optional text columns (description, ref, counterpartyAccount, currency) from unused columns.
  const used = new Set<number>(Object.values(columns).filter((v): v is number => v !== undefined))
  for (const dc of dateColSet) used.add(dc)

  // First use abbreviated header hints if a header row exists.
  if (headerIndex >= 0) {
    const hRow = grid[headerIndex]
    for (let c = 0; c < maxCols; c++) {
      if (used.has(c)) continue
      const matched = matchHeaderCell(cellText(hRow[c]))
      if (
        matched &&
        (matched === "description" ||
          matched === "ref" ||
          matched === "counterpartyAccount" ||
          matched === "counterpartyName" ||
          matched === "counterpartyBank" ||
          matched === "currency") &&
        columns[matched] === undefined
      ) {
        columns[matched] = c
        used.add(c)
      }
    }
  }

  // Heuristically classify remaining unused non-empty text columns.
  const unusedTextCols: { col: number; values: string[]; avgLen: number }[] = []
  for (let c = 0; c < maxCols; c++) {
    if (used.has(c)) continue
    const values = dataRows.map((row) => cellText(row[c])).filter((t) => t !== "")
    if (values.length === 0) continue
    // Skip pure STT sequential counters.
    const maybeNums = dataRows.map((row) => {
      try {
        return parseUniversalAmount(row[c], false)
      } catch {
        return null
      }
    })
    if (isSequentialCounter(maybeNums)) continue
    const avgLen = values.reduce((sum, v) => sum + v.length, 0) / values.length
    unusedTextCols.push({ col: c, values, avgLen })
  }

  // Detect currency column if every value is a 3-letter currency code.
  if (columns.currency === undefined) {
    const ccyIdx = unusedTextCols.findIndex((item) => item.values.every((v) => /^[A-Za-z]{3}$/.test(v)))
    if (ccyIdx >= 0) {
      columns.currency = unusedTextCols[ccyIdx].col
      unusedTextCols.splice(ccyIdx, 1)
    }
  }

  // Detect counterpartyAccount column (raw 9-19 digit account or masked ****XXXX).
  if (columns.counterpartyAccount === undefined) {
    const acctIdx = unusedTextCols.findIndex((item) =>
      item.values.every((v) => /^\d{9,19}$/.test(v) || /^\*{2,}[0-9A-Za-z]{1,4}$/.test(v))
    )
    if (acctIdx >= 0) {
      columns.counterpartyAccount = unusedTextCols[acctIdx].col
      unusedTextCols.splice(acctIdx, 1)
    }
  }

  // Detect ref column (letter-prefixed compact tokens without spaces).
  if (columns.ref === undefined) {
    const refIdx = unusedTextCols.findIndex((item) =>
      item.values.every((v) => /^[A-Za-z][A-Za-z0-9._/-]{3,39}$/.test(v))
    )
    if (refIdx >= 0) {
      columns.ref = unusedTextCols[refIdx].col
      unusedTextCols.splice(refIdx, 1)
    }
  }

  // Longest remaining text column with alphabetic content becomes description.
  if (columns.description === undefined && unusedTextCols.length > 0) {
    const narrativeCols = unusedTextCols.filter((item) => item.values.some((v) => /\p{L}/u.test(v)))
    if (narrativeCols.length > 0) {
      narrativeCols.sort((a, b) => b.avgLen - a.avgLen)
      columns.description = narrativeCols[0].col
    }
  }

  return { columns, mode: winner.mode, headerIndex, dataStart, dataEnd }
}

interface HeaderPeriod {
  from: string
  to: string
  fromTime: string | null
  toTime: string | null
  otherTime: boolean
}

function labelOf(cell: string): string[] {
  const colon = cell.indexOf(":")
  const head = colon > 0 && !/\d$/.test(cell.slice(0, colon)) ? cell.slice(0, colon) : cell
  return head.split("/").map((part) => part.trim())
}

function isOneMoment(value: string): boolean {
  const rest = value.replace(ONE_DATE, " ")
  return (rest.match(ANY_TIMES) ?? []).length <= 1 && !HAS_DATE.test(rest)
}

function isSummaryLabel(part: string): boolean {
  return SUMMARY.test(part) || OPENING.test(part) || CLOSING.test(part)
}

function timeBoundRow(cells: readonly string[]): boolean {
  if (cells.some((cell) => TIME_RANGE.test(cell))) return true
  let afterSummary = false
  for (let i = 0; i < cells.length; i++) {
    const cell = cells[i]
    if (labelOf(cell).some((part) => isSummaryLabel(part))) {
      const colon = cell.indexOf(":")
      const value = colon > 0 ? cell.slice(colon + 1).trim() : ""
      const labelOnly = colon > 0 && !/\d/.test(cell.slice(0, colon))
      if (!(labelOnly && value !== "" && readsAs(() => parseUniversalAmount(value.replace(UNIT, ""), true)))) {
        if (ANY_TIME.test(cell.replace(WHOLE_DAY_RANGE, " ").replace(DATE_ONLY, " "))) return true
      }
      afterSummary = true
      continue
    }
    const stripped = cell.replace(UNIT, "").trim()
    const amount: boolean = readsAs(() => parseUniversalAmount(stripped, true))
    const summaryAmount: boolean = afterSummary && amount
    afterSummary = summaryAmount
    if (labelOf(cell).some((part) => EXPORT_LABEL.test(part))) {
      const colon = cell.indexOf(":")
      let value = colon > 0 ? cell.slice(colon + 1) : ""
      if (value.trim() === "") {
        for (let k = 0; k < 2 && i + 1 < cells.length && DATE_TIME_ONLY.test(cells[i + 1]); k++) {
          value += ` ${cells[++i]}`
        }
      }
      if (!isOneMoment(value)) return true
      continue
    }
    if (amount && (summaryAmount || !DOTTED_TIME.test(stripped))) continue
    const rest = cell.replace(WHOLE_DAY_RANGE, " ").replace(DATE_ONLY, " ")
    if (ANY_TIME.test(rest)) return true
  }
  return false
}

function headerPeriod(rows: Grid): HeaderPeriod | null {
  const folded = rows.map(foldRow)
  for (const [index, cells] of folded.entries()) {
    const text = cells.join(CELL_GAP)
    const match = PERIOD.exec(text.slice(0, PERIOD_SCAN_CHARS))
    if (!match) continue
    const end = match.index + match[0].length
    const rest = text.slice(0, match.index) + match[0].replace(PERIOD_DATE, " ") + text.slice(end).replace(/^[,.]/, " ")
    return {
      otherTime: folded.some((other, i) => timeBoundRow(i === index ? rest.split(CELL_GAP) : other)),
      from: bankDate(match[1]).day,
      fromTime: match[2] ?? null,
      to: bankDate(match[3]).day,
      toTime: match[4] ?? null,
    }
  }
  let fromMatch: { index: number; date: string; time: string | null; rest: string[] } | null = null
  let toMatch: { index: number; date: string; time: string | null; rest: string[] } | null = null
  for (const [index, cells] of folded.entries()) {
    const text = cells.join(CELL_GAP)
    const slice = text.slice(0, PERIOD_SCAN_CHARS)
    if (fromMatch === null) {
      const m = SINGLE_FROM.exec(slice)
      if (m) {
        const end = m.index + m[0].length
        const rest = text.slice(0, m.index) + m[0].replace(PERIOD_DATE, " ") + text.slice(end).replace(/^[,.]/, " ")
        fromMatch = { index, date: bankDate(m[1]).day, time: m[2] ?? null, rest: rest.split(CELL_GAP) }
        continue
      }
    }
    if (toMatch === null) {
      const m = SINGLE_TO.exec(slice)
      if (m) {
        const end = m.index + m[0].length
        const rest = text.slice(0, m.index) + m[0].replace(PERIOD_DATE, " ") + text.slice(end).replace(/^[,.]/, " ")
        toMatch = { index, date: bankDate(m[1]).day, time: m[2] ?? null, rest: rest.split(CELL_GAP) }
      }
    }
  }
  if (fromMatch !== null && toMatch !== null) {
    return {
      otherTime: folded.some((other, i) => {
        const target = i === fromMatch.index ? fromMatch.rest : i === toMatch.index ? toMatch.rest : other
        return timeBoundRow(target)
      }),
      from: fromMatch.date,
      fromTime: fromMatch.time,
      to: toMatch.date,
      toTime: toMatch.time,
    }
  }
  return null
}

function computeCoverage(period: HeaderPeriod | null, footerTime: boolean): StatementCoverage {
  if (period === null || period.otherTime || footerTime) return "partial"
  if (period.fromTime !== null && !START_OF_DAY.test(period.fromTime)) return "partial"
  if (period.toTime !== null && !END_OF_DAY.test(period.toTime)) return "ends_early"
  return "full"
}

function exportedAtFrom(rows: Grid): Date | null {
  for (const row of rows) {
    for (let i = 0; i < row.length; i++) {
      const text = cellText(row[i])
      const colon = text.indexOf(":")
      let value: Cell | undefined
      if (
        colon > 0 &&
        !/\d/.test(text.slice(0, colon)) &&
        parts(text.slice(0, colon)).some((p) => EXPORT_LABEL.test(p))
      ) {
        const rest = text.slice(colon + 1).trim()
        if (rest !== "") value = rest
      }
      if (value === undefined && parts(text).some((p) => EXPORT_LABEL.test(p))) {
        const nextIdx = row.findIndex((c, idx) => idx > i && cellText(c) !== "")
        if (nextIdx >= 0) {
          value = row[nextIdx]
          const afterNext = row.slice(nextIdx + 1).find((c) => cellText(c) !== "")
          if (
            typeof value === "string" &&
            afterNext !== undefined &&
            typeof afterNext === "string" &&
            CLOCK_ONLY.test(cellText(afterNext))
          ) {
            value = `${cellText(value)} ${cellText(afterNext)}`
          }
        }
      }
      if (value === undefined) continue
      try {
        if (typeof value === "string") {
          const cleaned = value.trim().replace(/,\s*/, " ")
          const timeFirst = /^(\d{1,2}:\d{2}(?::\d{2})?)\s+(\S+)$/.exec(cleaned)
          return vnInstant(bankDate(timeFirst ? `${timeFirst[2]} ${timeFirst[1]}` : cleaned))
        }
        return vnInstant(cellDate(value))
      } catch {
        throw new StatementLayoutError("unreadable export time")
      }
    }
  }
  return null
}

function labelPartsOfCell(text: string): string[] {
  const colon = text.indexOf(":")
  const head = colon > 0 && !/\d/.test(text.slice(0, colon)) ? text.slice(0, colon) : text
  return parts(head)
}

function assertCurrencyVndUniversal(above: Grid, headerRow: readonly Cell[] | null, after: Grid): void {
  const outside = [...above, ...after]
  const currencyCell = labelled(outside, CURRENCY)
  if (currencyCell !== undefined) {
    if (currencyCell === null || label(cellText(currencyCell)) !== "vnd") {
      throw new StatementLayoutError("not a VND statement")
    }
  }
  if (headerRow !== null) {
    for (const cell of headerRow) {
      const text = cellText(cell)
      if (text !== "" && FOREIGN_CURRENCY.test(text)) {
        throw new StatementLayoutError("not a VND statement")
      }
    }
  }
  for (const row of outside) {
    for (const cell of row) {
      const text = cellText(cell)
      if (text !== "" && FOREIGN_CURRENCY.test(text)) {
        throw new StatementLayoutError("not a VND statement")
      }
    }
  }
}

function assertBankBannerConsistent(outside: Grid, expectedBankBin?: string): void {
  const foldedLines = outside.map((row) => foldRow(row).join(" ")).filter((line) => line !== "")
  const detected = detectBannerBankBins(foldedLines)
  if (detected.length > 1) {
    throw new StatementLayoutError("conflicting bank banners in statement")
  }
  if (expectedBankBin !== undefined && detected.length === 1 && detected[0] !== expectedBankBin) {
    throw new StatementLayoutError("statement belongs to another bank")
  }
}

interface Entry {
  date: LocalDate
  tx: NormalizedTx
}

function signed(tx: NormalizedTx): bigint {
  return tx.direction === "in" ? tx.amount : -tx.amount
}

function isChronological(list: readonly Entry[]): boolean {
  return isDateMonotonic(list.map((entry) => entry.date))
}

function chainBreak(entries: readonly Entry[], opening: bigint | null): number {
  for (let i = 0; i < entries.length; i++) {
    if (i === 0) {
      if (opening !== null && opening + signed(entries[0].tx) !== entries[0].tx.balanceAfter) return 0
      continue
    }
    const before = entries[i - 1].tx.balanceAfter!
    if (before + signed(entries[i].tx) !== entries[i].tx.balanceAfter) return i
  }
  return -1
}

function oldestFirstWithBalance(entries: Entry[], opening: bigint | null): Entry[] {
  const reversed = entries.toReversed()
  const holds = [entries, reversed].filter((list) => isChronological(list) && chainBreak(list, opening) < 0)
  if (holds.length === 2 && holds[0].some((entry, i) => entry !== holds[1][i])) {
    throw new StatementLayoutError("row order is ambiguous")
  }
  if (holds.length > 0) return holds[0]
  const inDateOrder = isChronological(entries) ? entries : isChronological(reversed) ? reversed : null
  if (inDateOrder === null) throw new StatementLayoutError("rows are not in date order")
  const at = chainBreak(inDateOrder, opening)
  throw new StatementLayoutError(
    "running balance does not add up",
    inDateOrder === entries ? at + 1 : entries.length - at
  )
}

/**
 * Parses a Vietnamese bank statement CSV/XLSX grid via two-pass detection:
 * Pass 1 (bilingual headers) -> Pass 2 (mathematical running-balance inference).
 * Throws `StatementLayoutError` on invalid, foreign-currency, cross-bank, or
 * tampered statements.
 */
export function parseUniversalVnGrid(grid: Grid, context?: UniversalVnParseContext): ParsedStatement {
  if (grid.length === 0) throw new StatementLayoutError("empty statement")

  const layout = detectPass1Layout(grid) ?? detectPass2Layout(grid)
  if (layout === null) throw new StatementLayoutError("unrecognised Vietnamese bank statement layout")

  const { columns, mode, headerIndex, dataStart } = layout
  const headerRow = headerIndex >= 0 ? grid[headerIndex] : null
  const headerLabels = headerRow ? headerRow.map(cellText) : []
  const above = grid.slice(0, headerIndex >= 0 ? headerIndex : dataStart)

  // Fail fast on wrong-bank / conflicting-bank preamble banners.
  assertBankBannerConsistent(above, context?.bankBin)

  // Determine raw-cell key names for recognized columns.
  const columnKeys = new Map<UniversalColumn, string>()
  for (const [col, idx] of Object.entries(columns) as [UniversalColumn, number][]) {
    const labelText = headerLabels[idx]
    columnKeys.set(col, labelText && labelText !== "" ? labelText : col)
  }
  const textHeaders = new Set<string>()
  for (const col of TEXT_COLUMNS) {
    const key = columnKeys.get(col)
    if (key !== undefined) textHeaders.add(key)
  }
  const accountHeader = columnKeys.get("counterpartyAccount")

  const entries: Entry[] = []
  let end = layout.dataEnd ?? grid.length

  for (let r = dataStart; r < end; r++) {
    const row = grid[r]
    if (isBlank(row)) continue
    let date: LocalDate
    try {
      date = combineDateAndTime(
        cellDate(row[columns.date!]),
        columns.time === undefined ? undefined : row[columns.time]
      )
    } catch {
      end = r
      break
    }
    const position = entries.length + 1
    if (position > MAX_TRANSACTIONS) {
      throw new StatementLayoutError("too many transactions")
    }

    // Check optional per-row currency column.
    if (columns.currency !== undefined) {
      const ccy = cellText(row[columns.currency])
      if (ccy !== "" && label(ccy) !== "vnd") {
        throw new StatementLayoutError("not a VND statement")
      }
    }

    let direction: "in" | "out"
    let amount: bigint
    let balance: bigint | null

    try {
      balance = parseUniversalAmount(row[columns.balance!], true)
      if (balance === null) {
        throw new StatementLayoutError("row has no balance", position)
      }

      if (mode === "split") {
        const debit = parseUniversalAmount(row[columns.debit!], false)
        const credit = parseUniversalAmount(row[columns.credit!], false)
        const fee = columns.fee === undefined ? null : parseUniversalAmount(row[columns.fee], false)
        const vat = columns.vat === undefined ? null : parseUniversalAmount(row[columns.vat], false)
        if (
          (debit !== null && debit < ZERO) ||
          (credit !== null && credit < ZERO) ||
          (fee !== null && fee < ZERO) ||
          (vat !== null && vat < ZERO)
        ) {
          throw new StatementLayoutError("negative transaction amount", position)
        }
        const outgoing = (debit ?? ZERO) + (fee ?? ZERO) + (vat ?? ZERO)
        const incoming = credit ?? ZERO
        if ((outgoing === ZERO) === (incoming === ZERO)) {
          throw new StatementLayoutError("row needs either money in or money out", position)
        }
        direction = incoming > ZERO ? "in" : "out"
        amount = incoming > ZERO ? incoming : outgoing
      } else if (mode === "signed") {
        const rawAmt = parseUniversalAmount(row[columns.amount!], true)
        if (rawAmt === null || rawAmt === ZERO) {
          throw new StatementLayoutError("row needs non-zero amount", position)
        }
        direction = rawAmt > ZERO ? "in" : "out"
        amount = rawAmt > ZERO ? rawAmt : -rawAmt
      } else if (mode === "unsigned_dir") {
        const rawAmt = parseUniversalAmount(row[columns.amount!], false)
        const dir = parseDirection(row[columns.direction!])
        if (rawAmt === null || rawAmt <= ZERO || dir === null) {
          throw new StatementLayoutError("row needs positive amount and direction", position)
        }
        direction = dir
        amount = rawAmt
      } else {
        // debit_only inferred via Pass 2
        const rawDebit = parseUniversalAmount(row[columns.debit!], false)
        if (rawDebit === null || rawDebit <= ZERO) {
          throw new StatementLayoutError("row needs positive debit amount", position)
        }
        direction = "out"
        amount = rawDebit
      }
    } catch (err) {
      if (err instanceof StatementLayoutError) {
        if (err.message === "not a VND statement") throw err
        throw err.row === undefined ? new StatementLayoutError(err.message, position) : err
      }
      throw new StatementLayoutError("unreadable cell", position)
    }

    const text = (column: UniversalColumn) => (columns[column] === undefined ? "" : cellText(row[columns[column]!]))
    const ref = text("ref")
    const rawAccount = text("counterpartyAccount")
    const maskedAccount = maskCounterpartyAccount(rawAccount)
    const cleanDescription = scrubDescription(text("description"), rawAccount)
    const rawCounterpartyName = text("counterpartyName")
    const cleanCounterpartyName = rawCounterpartyName
      ? redactPiiText(rawAccount ? scrubExplicitAccount(rawCounterpartyName, rawAccount) : rawCounterpartyName)
      : null

    // Keep only recognized columns in raw.cells, with Decree 13 PII scrubbed.
    const cells: Record<string, string> = {}
    for (const [col, idx] of Object.entries(columns) as [UniversalColumn, number][]) {
      const key = columnKeys.get(col)!
      const value = cellText(row[idx])
      if (value !== "") cells[key] = value
    }
    const scrubbedCells = scrubUniversalCells(cells, rawAccount, accountHeader, textHeaders)

    entries.push({
      date,
      tx: {
        providerTxId: null,
        direction,
        asset: "VND",
        amount,
        bookedAt: vnInstant(date),
        bookedDateOnly: date.time === null,
        description: cleanDescription,
        counterpartyName: cleanCounterpartyName,
        counterpartyAccount: maskedAccount,
        balanceAfter: balance,
        raw: {
          sheetRow: r + 1,
          ...(ref !== "" ? { ref } : {}),
          cells: scrubbedCells,
        },
      },
    })
  }

  if (entries.length === 0) throw new StatementLayoutError("no transactions")

  const after = grid.slice(end)
  const outside = [...above, ...after]
  assertBankBannerConsistent(outside, context?.bankBin)
  assertCurrencyVndUniversal(above, headerRow, after)

  const footerTime = after.some((row) => timeBoundRow(foldRow(row)))
  for (const row of after) {
    if (isBlank(row)) continue
    const first = row.find((cell) => cellText(cell) !== "")
    const names = labelPartsOfCell(cellText(first))
    const isExportRow = names.length > 0 && names.every((name) => EXPORT_LABEL.test(name))
    const isSummaryRow =
      names.length > 0 &&
      names.every((name) => isSummaryLabel(name)) &&
      !row.some((cell) => readsAs(() => cellDate(cell)))
    if (isExportRow || isSummaryRow) continue
    if (row.some((cell) => readsAs(() => parseUniversalAmount(cell, true)) || readsAs(() => cellDate(cell)))) {
      throw new StatementLayoutError("rows after the end of the table")
    }
  }

  const opening = balanceAt(outside, OPENING)
  const closing = balanceAt(outside, CLOSING)

  let period: HeaderPeriod | null
  try {
    period = headerPeriod(above)
  } catch {
    throw new StatementLayoutError("unreadable statement period")
  }

  const rows = oldestFirstWithBalance(entries, opening)

  const lastBalance = rows[rows.length - 1].tx.balanceAfter!
  if (closing !== null && closing !== lastBalance) {
    throw new StatementLayoutError("closing balance does not match the last row")
  }

  // Enforce strict time order on timed rows.
  let prevTimed: string | null = null
  for (const entry of rows) {
    if (entry.date.time !== null) {
      const stamp = `${entry.date.day} ${entry.date.time}`
      if (prevTimed !== null && stamp < prevTimed) {
        throw new StatementLayoutError("rows are not in time order")
      }
      prevTimed = stamp
    }
  }

  return {
    coverage: computeCoverage(period, footerTime),
    ...(period !== null && (period.otherTime || footerTime) ? { coverageDetail: "unplaced_time" as const } : {}),
    periodFrom: period?.from ?? null,
    periodTo: period?.to ?? null,
    openingBalance: opening,
    closingBalance: closing,
    exportedAt: exportedAtFrom(outside),
    rows: rows.map((entry) => entry.tx),
  }
}
