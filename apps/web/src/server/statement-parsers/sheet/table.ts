import type { NormalizedTx } from "@/server/channels/types"

import type { Cell, Grid } from "./read"
import { bankDate, label, vnd, vnInstant, wholeNumber, type LocalDate } from "./text"
import type { ParsedStatement, StatementCoverage } from "../types"

/**
 * Shared fail-closed spreadsheet layout, continuity, coverage, and PII-masking
 * primitives for Vietnamese bank statement parsers (DOS/Give#527).
 *
 * Every function here follows the same money-line invariants established in
 * `techcombank-business/layout.ts` and `channels/statement-import/normalize.ts`:
 * exact `bigint` VND math, strict chronological ordering, running-balance
 * verification, honest coverage detection, and counterparty account masking.
 */

export type StandardColumn =
  | "date"
  | "valueDate"
  | "ref"
  | "description"
  | "counterpartyName"
  | "counterpartyAccount"
  | "counterpartyBank"
  | "debit"
  | "credit"
  | "fee"
  | "vat"
  | "balance"

export interface ColumnSpec {
  /** Allowed folded labels per column (matched part-by-part across `/` or `\n`). */
  headers: Partial<Record<StandardColumn, readonly string[]>>
  /** Columns that MUST exist in the table header row. */
  required: readonly StandardColumn[]
  /**
   * When true, short diacritic-bearing Vietnamese single-word headers `"nợ"`
   * and `"có"` are matched strictly on the lowercased original text so plain
   * ASCII `"No"` (serial number) or `"Co"` never collides with Debit/Credit.
   */
  strictShortVietnameseSides?: boolean
}

export interface BankStatementConfig {
  /** Human-readable parser identifier for error diagnostics (never includes file data). */
  bankName: string
  /** Column header definitions and required columns. */
  columns: ColumnSpec
  /** Whether every row MUST carry a non-empty unique `providerTxId`. */
  hasStableRowId: boolean
  /** Whether every row MUST carry a verified running balance (`balanceAfter`). */
  hasRunningBalance: boolean
  /**
   * Whether opening and closing balances outside the table are required when
   * `hasRunningBalance` is true.
   */
  requireHeaderBalances: boolean
  /**
   * Foreign-bank banner patterns that MUST NOT appear in rows outside the
   * transaction table (prevents cross-bank mis-uploads).
   */
  foreignBankPatterns: readonly RegExp[]
  /** Additional summary/footer label patterns allowed to hold amounts after the table. */
  extraSummaryPatterns?: readonly RegExp[]
}

/** A file a parser does not recognise, or a row it cannot read. Never carries cell contents. */
export class StatementLayoutError extends Error {
  constructor(
    message: string,
    /** 1-based position among the statement's transactions, when one row is at fault. */
    readonly row?: number
  ) {
    super(message)
    this.name = "StatementLayoutError"
  }
}

const ZERO = BigInt(0)
const MAX_PROVIDER_ID = 200
const MADE_UP_ID = /^stmt(row)?:/i
const UNSTORABLE = /\u0000|[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/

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

const OPENING = /^(so du dau|so du dau ngay|so du dau ky|opening balance|beginning balance|begin balance)$/
const CLOSING = /^(so du cuoi|so du cuoi ngay|so du cuoi ky|closing balance|ending balance|end balance)$/
const CURRENCY = /^(loai tien|loai tien te|tien te|don vi tinh|don vi tien te|currency)$/
const UNIT = /\(?\s*vn[dđ]\s*\)?/gi
const VND_MARKER = /(?:^|[^a-z])vn[dđ](?:[^a-z]|$)/i
const FOREIGN_CURRENCY = /\b(?:usd|eur|gbp|jpy|aud|cad|sgd|chf|cny|krw|thb|hkd|twd|myr)\b|[$€£¥]/i

const SUMMARY =
  /^(so du (dau|cuoi)( (ngay|ky))?|so du hien tai|tong (cong|ghi no|ghi co|phi|vat|thue gtgt|phat sinh no|phat sinh co|rut ra|gui vao|so tien no|so tien co|lenh ghi no|lenh ghi co|giao dich|so giao dich)|cong( phat sinh)?|(opening|beginning|closing|ending|actual) balance|total( (debits|credits|debit|credit|fees|vat|withdrawals|deposits|debit transaction|credit transaction|transactions))?)$/

const PERIOD_SCAN_CHARS = 300

/** Shared bank-identity patterns used across parsers to reject wrong-bank files. */
export const BANK_BANNERS = {
  tcb: /\b(?:techcombank|ngan hang tmcp ky thuong|ky thuong viet nam)\b/,
  mb: /\b(?:mbbank|mb bank|ngan hang tmcp quan doi|ngan hang quan doi|military commercial joint stock bank)\b/,
  vcb: /\b(?:vietcombank|vcb digibank|ngan hang tmcp ngoai thuong|ngoai thuong viet nam)\b/,
  bidv: /\b(?:bidv|ngan hang tmcp dau tu va phat trien|dau tu va phat trien viet nam)\b/,
  acb: /\b(?:acb|acb one|ngan hang tmcp a chau|asia commercial(?: joint stock)? bank)\b/,
  vietinbank:
    /\b(?:vietinbank|ngan hang tmcp cong thuong|cong thuong viet nam|vietnam joint stock commercial bank for industry and trade)\b/,
  vpbank: /\b(?:vpbank|ngan hang tmcp viet nam thinh vuong|vietnam prosperity(?: joint stock)? commercial bank)\b/,
  tpbank: /\b(?:tpbank|tien phong(?: commercial(?: joint stock)?)? bank|ngan hang tmcp tien phong)\b/,
  agribank: /\b(?:agribank|nong nghiep va phat trien nong thon)\b/,
  sacombank:
    /\b(?:sacombank|ngan hang tmcp sai gon thuong tin|sai gon thuong tin|saigon thuong tin commercial(?: joint stock)? bank)\b/,
} as const

export function foreignBankBanners(self: keyof typeof BANK_BANNERS): readonly RegExp[] {
  return (Object.keys(BANK_BANNERS) as (keyof typeof BANK_BANNERS)[])
    .filter((key) => key !== self)
    .map((key) => BANK_BANNERS[key])
}

/** Matches give.mask_account / normalize.ts: "****" + last 1-4 alphanumeric chars; null when blank. */
export function maskCounterpartyAccount(account: string | null | undefined): string | null {
  const trimmed = (account ?? "").trim()
  if (trimmed === "") return null
  return `****${/[0-9A-Za-z]{1,4}$/.exec(trimmed)?.[0] ?? ""}`
}

/** Masks the counterparty account column and scrubs any >=5-char account token from raw cells. */
function scrubAccountFromCells(
  cells: Record<string, string>,
  rawAccount: string,
  accountHeader: string | undefined
): Record<string, string> {
  const masked = maskCounterpartyAccount(rawAccount)
  if (masked === null) return cells
  const result: Record<string, string> = { ...cells }
  if (accountHeader && accountHeader in result) {
    result[accountHeader] = masked
  }
  const chars = rawAccount.replace(/[^0-9A-Za-z]/g, "")
  if (chars.length >= 5) {
    const pattern = new RegExp(`(?<![0-9A-Za-z])${chars.split("").join("[\\s.-]?")}(?![0-9A-Za-z])`, "g")
    for (const [key, value] of Object.entries(result)) {
      result[key] = value.replace(pattern, masked)
    }
  }
  return result
}

function isDate(cell: Cell | undefined): cell is LocalDate {
  return cell !== null && cell !== undefined && typeof cell === "object" && "day" in cell
}

export function cellText(cell: Cell | undefined): string {
  if (cell === null || cell === undefined) return ""
  if (typeof cell === "string") return cell.trim()
  if (!isDate(cell)) return cell.number
  const [y, m, d] = cell.day.split("-")
  return cell.time === null ? `${d}/${m}/${y}` : `${d}/${m}/${y} ${cell.time}`
}

/** Splits a bilingual or multiline header cell into folded parts: "Nợ/Debit" -> ["no", "debit"]. */
function parts(text: string): string[] {
  return text
    .split(/[/\n]/)
    .map(label)
    .filter((part) => part !== "")
}

/** Splits a header cell into raw trimmed parts (preserving Vietnamese diacritics). */
function rawParts(text: string): string[] {
  return text
    .split(/[/\n]/)
    .map((part) => part.trim().toLowerCase())
    .filter((part) => part !== "")
}

function cellDate(cell: Cell | undefined): LocalDate {
  if (isDate(cell)) return cell
  if (typeof cell !== "string") throw new Error("not a date")
  return bankDate(cell)
}

function cellAmount(cell: Cell | undefined): bigint | null {
  if (cell === undefined || cell === null) return null
  if (isDate(cell)) throw new Error("not an amount")
  if (typeof cell === "object") return wholeNumber(cell.number)
  return vnd(cell.trim())
}

function readsAs(read: () => unknown): boolean {
  try {
    return read() !== null
  } catch {
    return false
  }
}

function isBlank(row: readonly Cell[]): boolean {
  return row.every((cell) => cellText(cell) === "")
}

function matchHeaderPart(folded: string, rawLower: string, spec: ColumnSpec): StandardColumn | undefined {
  if (spec.strictShortVietnameseSides !== false) {
    // Strip trailing "(vnd)" and colons from rawLower for accurate diacritic check.
    const cleanRaw = rawLower
      .replace(/\(\s*vn[dđ]\s*\)/g, "")
      .replace(/[:\s]+$/g, "")
      .trim()
    if (cleanRaw === "nợ" && spec.headers.debit) return "debit"
    if (cleanRaw === "có" && spec.headers.credit) return "credit"
  }
  const columns = Object.keys(spec.headers) as StandardColumn[]
  return columns.find((column) => spec.headers[column]?.includes(folded))
}

function headerColumns(row: readonly Cell[], spec: ColumnSpec): Partial<Record<StandardColumn, number>> | null {
  const found: Partial<Record<StandardColumn, number>> = {}
  row.forEach((cell, index) => {
    const text = cellText(cell)
    const foldedParts = parts(text)
    if (foldedParts.length === 0) return
    const originalParts = rawParts(text)
    const matched = foldedParts.map((folded, i) => matchHeaderPart(folded, originalParts[i] ?? "", spec))
    const columns = new Set(matched)
    if (columns.size !== 1) return
    const [column] = [...columns]
    if (column !== undefined && found[column] === undefined) found[column] = index
  })
  if (found.date === undefined && found.valueDate !== undefined) {
    found.date = found.valueDate
    delete found.valueDate
  }
  return spec.required.every((column) => found[column] !== undefined) ? found : null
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
    return cellAmount(typeof cell === "string" ? cell.replace(UNIT, "") : cell)
  } catch {
    throw new StatementLayoutError("unreadable balance outside the table")
  }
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

function isSummaryLabel(part: string, extraSummaryPatterns?: readonly RegExp[]): boolean {
  return (
    SUMMARY.test(part) ||
    OPENING.test(part) ||
    CLOSING.test(part) ||
    (extraSummaryPatterns?.some((re) => re.test(part)) ?? false)
  )
}

function timeBoundRow(cells: readonly string[], extraSummaryPatterns?: readonly RegExp[]): boolean {
  if (cells.some((cell) => TIME_RANGE.test(cell))) return true
  let afterSummary = false
  for (let i = 0; i < cells.length; i++) {
    const cell = cells[i]
    if (labelOf(cell).some((part) => isSummaryLabel(part, extraSummaryPatterns))) {
      const colon = cell.indexOf(":")
      const value = colon > 0 ? cell.slice(colon + 1).trim() : ""
      const labelOnly = colon > 0 && !/\d/.test(cell.slice(0, colon))
      if (!(labelOnly && value !== "" && readsAs(() => cellAmount(value.replace(UNIT, ""))))) {
        if (ANY_TIME.test(cell.replace(WHOLE_DAY_RANGE, " ").replace(DATE_ONLY, " "))) return true
      }
      afterSummary = true
      continue
    }
    const stripped = cell.replace(UNIT, "").trim()
    const amount: boolean = readsAs(() => cellAmount(stripped))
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

function foldRow(row: readonly Cell[]): string[] {
  return row.map((cell) => label(cellText(cell).normalize("NFKC"))).filter((cell) => cell !== "")
}

function headerPeriod(rows: Grid, extraSummaryPatterns?: readonly RegExp[]): HeaderPeriod | null {
  const folded = rows.map(foldRow)
  // First pass: single-row period ("Từ ngày ... Đến ngày ...").
  for (const [index, cells] of folded.entries()) {
    const text = cells.join(CELL_GAP)
    const match = PERIOD.exec(text.slice(0, PERIOD_SCAN_CHARS))
    if (!match) continue
    const end = match.index + match[0].length
    const rest = text.slice(0, match.index) + match[0].replace(PERIOD_DATE, " ") + text.slice(end).replace(/^[,.]/, " ")
    return {
      otherTime: folded.some((other, i) =>
        timeBoundRow(i === index ? rest.split(CELL_GAP) : other, extraSummaryPatterns)
      ),
      from: bankDate(match[1]).day,
      fromTime: match[2] ?? null,
      to: bankDate(match[3]).day,
      toTime: match[4] ?? null,
    }
  }
  // Second pass: two-row period ("Từ ngày" on one row, "Đến ngày" on another row).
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
        return timeBoundRow(target, extraSummaryPatterns)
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
            /^\d{1,2}:\d{2}(?::\d{2})?$/.test(cellText(afterNext))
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

interface Entry {
  date: LocalDate
  tx: NormalizedTx
}

function signed(tx: NormalizedTx): bigint {
  return tx.direction === "in" ? tx.amount : -tx.amount
}

function isChronological(list: readonly Entry[]): boolean {
  let prevTimed: string | null = null
  for (let i = 0; i < list.length; i++) {
    const cur = list[i].date
    if (i > 0 && cur.day < list[i - 1].date.day) return false
    if (cur.time !== null) {
      const stamp = `${cur.day} ${cur.time}`
      if (prevTimed !== null && stamp < prevTimed) return false
      prevTimed = stamp
    }
  }
  return true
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

function oldestFirstWithoutBalance(entries: Entry[]): Entry[] {
  const reversed = entries.toReversed()
  const forwardOk = isChronological(entries)
  const reverseOk = isChronological(reversed)
  if (forwardOk) return entries
  if (reverseOk) return reversed
  throw new StatementLayoutError("rows are not in date order")
}

function labelPartsOfCell(text: string): string[] {
  const colon = text.indexOf(":")
  const head = colon > 0 && !/\d/.test(text.slice(0, colon)) ? text.slice(0, colon) : text
  return parts(head)
}

function assertCurrencyVnd(
  above: Grid,
  headerRow: readonly Cell[],
  after: Grid,
  extraSummaryPatterns?: readonly RegExp[]
): void {
  const outside = [...above, ...after]
  const currencyCell = labelled(outside, CURRENCY)
  if (currencyCell !== undefined) {
    if (currencyCell === null || label(cellText(currencyCell)) !== "vnd") {
      throw new StatementLayoutError("not a VND statement")
    }
  }
  // Reject foreign currency indicators on table headers and balance/summary rows,
  // and require at least one explicit VND indicator in the file metadata or headers.
  let sawVnd = currencyCell !== undefined
  for (const cell of headerRow) {
    const text = cellText(cell)
    if (text === "") continue
    if (FOREIGN_CURRENCY.test(text)) throw new StatementLayoutError("not a VND statement")
    if (!sawVnd && VND_MARKER.test(text)) sawVnd = true
  }
  for (const row of outside) {
    const first = row.find((cell) => cellText(cell) !== "")
    const isBalanceOrSummary =
      first !== undefined &&
      labelPartsOfCell(cellText(first)).some(
        (part) => isSummaryLabel(part, extraSummaryPatterns) || CURRENCY.test(part)
      )
    if (!isBalanceOrSummary) continue
    for (const cell of row) {
      const text = cellText(cell)
      if (text === "") continue
      if (FOREIGN_CURRENCY.test(text)) {
        throw new StatementLayoutError("not a VND statement")
      }
      if (!sawVnd && VND_MARKER.test(text)) sawVnd = true
    }
  }
  if (!sawVnd) throw new StatementLayoutError("not a VND statement")
}

function assertNoForeignBank(outside: Grid, patterns: readonly RegExp[]): void {
  for (const row of outside) {
    const folded = foldRow(row).join(" ")
    if (folded === "") continue
    for (const pattern of patterns) {
      if (pattern.test(folded)) throw new StatementLayoutError("statement belongs to another bank")
    }
  }
}

/**
 * Parses a Vietnamese bank statement grid using a declarative per-bank config.
 * Throws `StatementLayoutError` (with 1-based `row` when a single row is at
 * fault) on any unrecognised, corrupt, or non-VND file.
 */
export function parseBankStatementGrid(grid: Grid, config: BankStatementConfig): ParsedStatement {
  const headerIndex = grid.findIndex((row) => headerColumns(row, config.columns) !== null)
  if (headerIndex < 0) throw new StatementLayoutError(`no ${config.bankName} table header`)
  const columns = headerColumns(grid[headerIndex], config.columns)!
  const headerRow = grid[headerIndex]
  const headerLabels = headerRow.map(cellText)
  const above = grid.slice(0, headerIndex)

  // Fail fast on wrong-bank header banners before inspecting rows.
  assertNoForeignBank(above, config.foreignBankPatterns)

  const hasBalanceColumn = columns.balance !== undefined
  if (config.hasRunningBalance && !hasBalanceColumn) {
    throw new StatementLayoutError(`${config.bankName} statement missing running balance column`)
  }
  if (config.hasStableRowId && columns.ref === undefined) {
    throw new StatementLayoutError(`${config.bankName} statement missing reference id column`)
  }

  const entries: Entry[] = []
  const seenIds = new Set<string>()
  let end = grid.length

  for (let r = headerIndex + 1; r < grid.length; r++) {
    const row = grid[r]
    if (isBlank(row)) continue
    let date: LocalDate
    try {
      date = cellDate(row[columns.date!])
    } catch {
      end = r
      break
    }
    const position = entries.length + 1

    let debit: bigint | null
    let credit: bigint | null
    let fee: bigint | null
    let vat: bigint | null
    let balance: bigint | null
    try {
      debit = cellAmount(row[columns.debit!])
      credit = cellAmount(row[columns.credit!])
      fee = columns.fee === undefined ? null : cellAmount(row[columns.fee])
      vat = columns.vat === undefined ? null : cellAmount(row[columns.vat])
      balance = hasBalanceColumn ? cellAmount(row[columns.balance!]) : null
    } catch {
      throw new StatementLayoutError("unreadable cell", position)
    }

    if (hasBalanceColumn && balance === null) {
      throw new StatementLayoutError("row has no balance", position)
    }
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

    const text = (column: StandardColumn) => (columns[column] === undefined ? "" : cellText(row[columns[column]!]))
    const ref = text("ref")

    if (config.hasStableRowId) {
      if (ref === "" || ref.length > MAX_PROVIDER_ID || UNSTORABLE.test(ref) || MADE_UP_ID.test(ref)) {
        throw new StatementLayoutError("row has invalid provider transaction id", position)
      }
      if (seenIds.has(ref)) {
        throw new StatementLayoutError("duplicate provider transaction id", position)
      }
      seenIds.add(ref)
    }

    const rawAccount = text("counterpartyAccount")
    const maskedAccount = maskCounterpartyAccount(rawAccount)
    const accountHeader =
      columns.counterpartyAccount === undefined ? undefined : headerLabels[columns.counterpartyAccount]

    // Keep only recognised columns in raw, with counterparty account scrubbed.
    const cells: Record<string, string> = {}
    for (const index of Object.values(columns) as number[]) {
      const value = cellText(row[index])
      if (headerLabels[index] !== "" && value !== "") cells[headerLabels[index]] = value
    }
    const scrubbedCells = scrubAccountFromCells(cells, rawAccount, accountHeader)

    entries.push({
      date,
      tx: {
        providerTxId: config.hasStableRowId ? ref : null,
        direction: incoming > ZERO ? "in" : "out",
        asset: "VND",
        amount: incoming > ZERO ? incoming : outgoing,
        bookedAt: vnInstant(date),
        bookedDateOnly: date.time === null,
        description: text("description") || null,
        counterpartyName: text("counterpartyName") || null,
        counterpartyAccount: maskedAccount,
        balanceAfter: balance,
        raw: {
          sheetRow: r + 1,
          ...(!config.hasStableRowId && ref !== "" ? { ref } : {}),
          cells: scrubbedCells,
        },
      },
    })
  }

  if (entries.length === 0) throw new StatementLayoutError("no transactions")

  const after = grid.slice(end)
  const outside = [...above, ...after]
  assertNoForeignBank(after, config.foreignBankPatterns)
  assertCurrencyVnd(above, headerRow, after, config.extraSummaryPatterns)

  const footerTime = after.some((row) => timeBoundRow(foldRow(row), config.extraSummaryPatterns))
  for (const row of after) {
    if (isBlank(row)) continue
    const first = row.find((cell) => cellText(cell) !== "")
    const names = labelPartsOfCell(cellText(first))
    const isExportRow = names.length > 0 && names.every((name) => EXPORT_LABEL.test(name))
    const isSummaryRow =
      names.length > 0 &&
      names.every((name) => isSummaryLabel(name, config.extraSummaryPatterns)) &&
      !row.some((cell) => readsAs(() => cellDate(cell)))
    if (isExportRow || isSummaryRow) continue
    if (row.some((cell) => readsAs(() => cellAmount(cell)) || readsAs(() => cellDate(cell)))) {
      throw new StatementLayoutError("rows after the end of the table")
    }
  }

  const opening = balanceAt(outside, OPENING)
  const closing = balanceAt(outside, CLOSING)
  if (config.hasRunningBalance && config.requireHeaderBalances && (opening === null || closing === null)) {
    throw new StatementLayoutError("no opening or closing balance")
  }

  let period: HeaderPeriod | null
  try {
    period = headerPeriod(above, config.extraSummaryPatterns)
  } catch {
    throw new StatementLayoutError("unreadable statement period")
  }

  const rows = hasBalanceColumn ? oldestFirstWithBalance(entries, opening) : oldestFirstWithoutBalance(entries)

  if (hasBalanceColumn) {
    const last = rows[rows.length - 1].tx.balanceAfter!
    if (closing !== null && closing !== last) {
      throw new StatementLayoutError("closing balance does not match the last row")
    }
  } else if (opening !== null && closing !== null) {
    const expectedClosing = rows.reduce((acc, entry) => acc + signed(entry.tx), opening)
    if (expectedClosing !== closing) {
      throw new StatementLayoutError("closing balance does not match transactions")
    }
  }

  // Enforce strict time order on timed rows (matching normalizeStatement).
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
