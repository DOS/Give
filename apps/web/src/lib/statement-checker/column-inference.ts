import { parseStatementVnd } from "./reconciliation-matcher"
import type { BalanceOrder, ColumnMapping } from "./types"

/**
 * Deterministic content-based mathematical column inference for Vietnamese bank statements
 * (DOS/Give#607).
 *
 * When a bank export has missing, abbreviated, translated, or non-standard column headers,
 * this module locates the transaction block and mathematically proves column roles using
 * exact `BigInt` running-balance equations:
 *
 * - Chronological (oldest-first): `B[i] === B[i-1] + C[i] - D[i]` (or `B[i-1] + A[i]`)
 * - Reverse chronological (newest-first): `B[i-1] === B[i] + C[i-1] - D[i-1]` (or `B[i] + A[i-1]`)
 *
 * Requires at least 3 exact non-zero `BigInt` balance transitions with >= 90% match ratio
 * to prevent false positives on arbitrary non-statement spreadsheets.
 */

export interface ContentInferenceResult {
  headerRowIndex: number
  headers: string[]
  columns: ColumnMapping
  order: Exclude<BalanceOrder, "unknown">
  matchedTransitions: number
  totalTransitions: number
  matchRatio: number
}

export interface ContentInferenceOptions {
  /** Minimum exact non-zero `BigInt` transitions required to lock a layout (default: 3). */
  minMatchedTransitions?: number
  /** Minimum ratio of exact transitions over evaluated transitions (default: 0.9). */
  minMatchRatio?: number
}

const MAX_SCAN_ROWS = 80
const MAX_EVAL_ROWS = 60
const MAX_COLUMNS = 25
const MIN_VND_MAX_DELTA = 100n
const MAX_REASONABLE_VND = 1_000_000_000_000_000n // 1 quadrillion VND

const SUMMARY_ROW_REGEX =
  /^(?:tong cong|tong phat sinh|cong phat sinh|total|subtotal|so du dau ky|so du cuoi ky|so du dau ngay|so du cuoi ngay|opening balance|closing balance|ending balance|beginning balance|dau ky|cuoi ky)\b/i

function normalizeSimple(input: string): string {
  return input
    .replace(/[đĐ]/g, "d")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim()
}

function isBlankOrDash(raw: string | undefined): boolean {
  const trimmed = (raw ?? "").trim()
  return trimmed === "" || trimmed === "-" || trimmed === "—" || trimmed === "–" || trimmed.toUpperCase() === "N/A"
}

function isValidDayMonth(a: number, b: number): boolean {
  return (a >= 1 && a <= 31 && b >= 1 && b <= 12) || (a >= 1 && a <= 12 && b >= 1 && b <= 31)
}

/**
 * Recognizes Vietnamese and ISO statement dates/timestamps:
 * `DD/MM/YYYY`, `DD-MM-YYYY`, `DD.MM.YYYY`, `YYYY-MM-DD`, `YYYY/MM/DD`, `DD/MM/YY`,
 * with optional time (`HH:MM`, `HH:MM:SS`, `AM/PM`, ISO timezone).
 */
export function isDateLikeCell(raw: string | undefined): boolean {
  const text = (raw ?? "").trim()
  if (text.length < 6 || text.length > 35) return false

  // DD/MM/YYYY, DD-MM-YYYY, DD.MM.YYYY (+ optional time)
  const dmy = /^(\d{1,2})[/.-](\d{1,2})[/.-]((?:19|20)\d{2})(?:[\sT]+\d{1,2}:\d{2}(?::\d{2})?(?:\s*[AP]M)?)?$/i.exec(
    text
  )
  if (dmy) {
    return isValidDayMonth(Number(dmy[1]), Number(dmy[2]))
  }

  // YYYY-MM-DD, YYYY/MM/DD, YYYY.MM.DD (+ optional ISO time/tz)
  const ymd =
    /^((?:19|20)\d{2})[/.-](\d{1,2})[/.-](\d{1,2})(?:[\sT]+\d{1,2}:\d{2}(?::\d{2})?(?:\.\d+)?(?:Z|[+-]\d{2}:?\d{2})?)?$/i.exec(
      text
    )
  if (ymd) {
    const month = Number(ymd[2])
    const day = Number(ymd[3])
    return month >= 1 && month <= 12 && day >= 1 && day <= 31
  }

  // DD/MM/YY (+ optional time)
  const dmyShort = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2})(?:[\sT]+\d{1,2}:\d{2}(?::\d{2})?)?$/.exec(text)
  if (dmyShort) {
    return isValidDayMonth(Number(dmyShort[1]), Number(dmyShort[2]))
  }

  return false
}

/**
 * Parses a clean integer VND cell as `bigint`, rejecting leading-zero multi-digit
 * identifiers (phones like `0900000123`, CCCDs like `001200005678`, 0-prefixed accounts)
 * and unformatted >=14-digit card/account numbers.
 */
export function parseCleanVndBigInt(raw: string | undefined): bigint | null {
  const trimmed = (raw ?? "").trim()
  if (!trimmed) return null

  // Reject multi-digit leading-zero tokens (phones, CCCD, 0-prefixed account numbers),
  // while still allowing "0", "0.00", "0,00", "-0".
  const strippedCurrency = trimmed.replace(/\s*(?:VND|VNĐ|₫|đ|Đ)$/i, "").trim()
  if (/^[+-]?0\d+$/.test(strippedCurrency)) {
    return null
  }

  // Reject unformatted >=14-digit integers (almost always bank account / card / trace numbers).
  if (/^[+-]?\d{14,}$/.test(strippedCurrency)) {
    return null
  }

  const parsed = parseStatementVnd(trimmed)
  if (parsed === null) return null

  const big = BigInt(parsed)
  const abs = big < 0n ? -big : big
  if (abs > MAX_REASONABLE_VND) return null
  return big
}

function absBigInt(value: bigint): bigint {
  return value < 0n ? -value : value
}

function isSummaryLikeRow(row: readonly string[]): boolean {
  for (let i = 0; i < Math.min(row.length, 6); i += 1) {
    const norm = normalizeSimple(row[i] ?? "")
    if (norm && SUMMARY_ROW_REGEX.test(norm)) {
      return true
    }
  }
  return false
}

function isCandidateDataRow(row: readonly string[]): boolean {
  if (isSummaryLikeRow(row)) return false

  let nonEmpty = 0
  let dateCount = 0
  let numericCount = 0
  let nonZeroNumericCount = 0

  const limit = Math.min(row.length, MAX_COLUMNS)
  for (let i = 0; i < limit; i += 1) {
    const cell = (row[i] ?? "").trim()
    if (!cell) continue
    nonEmpty += 1
    if (isDateLikeCell(cell)) {
      dateCount += 1
      continue
    }
    const vnd = parseCleanVndBigInt(cell)
    if (vnd !== null) {
      numericCount += 1
      if (vnd !== 0n) nonZeroNumericCount += 1
    }
  }

  return nonEmpty >= 3 && dateCount >= 1 && numericCount >= 2 && nonZeroNumericCount >= 1
}

function looksLikeHeaderRow(row: readonly string[]): boolean {
  let nonEmpty = 0
  let dateCells = 0
  let largeNumericCells = 0

  const limit = Math.min(row.length, MAX_COLUMNS)
  for (let i = 0; i < limit; i += 1) {
    const cell = (row[i] ?? "").trim()
    if (!cell) continue
    nonEmpty += 1
    if (isDateLikeCell(cell)) dateCells += 1
    const vnd = parseCleanVndBigInt(cell)
    if (vnd !== null && absBigInt(vnd) >= 100n) largeNumericCells += 1
  }

  return nonEmpty >= 3 && dateCells === 0 && largeNumericCells === 0
}

interface ColumnStats {
  col: number
  nonEmptyCount: number
  effectiveNonEmptyCount: number
  parsedCount: number
  nonZeroCount: number
  explicitZeroCount: number
  hasNegative: boolean
  hasPositive: boolean
  hasFormattedSeparator: boolean
  isSequentialCounter: boolean
  values: (bigint | null)[]
}

function isSequentialCounterColumn(values: readonly (bigint | null)[]): boolean {
  const present = values.filter((v): v is bigint => v !== null)
  if (present.length < 4) return false

  let stepOneCount = 0
  let minVal = present[0]
  let maxVal = present[0]
  for (let i = 0; i < present.length; i += 1) {
    if (present[i] < minVal) minVal = present[i]
    if (present[i] > maxVal) maxVal = present[i]
    if (i > 0) {
      const diff = present[i] - present[i - 1]
      if (diff === 1n || diff === -1n) {
        stepOneCount += 1
      }
    }
  }

  const transitions = present.length - 1
  return minVal >= 0n && maxVal <= BigInt(present.length + 10) && stepOneCount === transitions
}

interface BalanceEquationHypothesis {
  mode: "separate" | "signed"
  balanceCol: number
  creditCol: number | null
  debitCol: number | null
  amountCol: number | null
  order: Exclude<BalanceOrder, "unknown">
  matchedTransitions: number
  totalTransitions: number
  matchRatio: number
  hasBothSides: boolean
  isAdjacentZeroPair: boolean
  hasMixedSigns: boolean
  balanceRightOfFlow: boolean
  formattedScore: number
}

function evaluateSeparateTuple(
  balanceStats: ColumnStats,
  creditStats: ColumnStats,
  debitStats: ColumnStats,
  rowCount: number,
  minMatchedTransitions: number,
  minMatchRatio: number
): BalanceEquationHypothesis | null {
  const evalIndices: number[] = []
  for (let r = 0; r < rowCount; r += 1) {
    if (balanceStats.values[r] !== null) {
      evalIndices.push(r)
    }
  }
  if (evalIndices.length < minMatchedTransitions + 1) return null

  const runDirection = (order: Exclude<BalanceOrder, "unknown">) => {
    let matched = 0
    let evaluated = 0
    let maxAbsDelta = 0n
    let usedCredit = 0
    let usedDebit = 0

    for (let i = 1; i < evalIndices.length; i += 1) {
      const prevIdx = evalIndices[i - 1]
      const currIdx = evalIndices[i]
      const bPrev = balanceStats.values[prevIdx]!
      const bCurr = balanceStats.values[currIdx]!

      const moveIdx = order === "oldest_first" ? currIdx : prevIdx
      const rawC = creditStats.values[moveIdx]
      const rawD = debitStats.values[moveIdx]
      const c = rawC !== null ? absBigInt(rawC) : 0n
      const d = rawD !== null ? absBigInt(rawD) : 0n
      const delta = c - d

      evaluated += 1
      if (delta === 0n) continue

      const absDelta = absBigInt(delta)
      const expected = order === "oldest_first" ? bPrev + delta : bCurr + delta
      const actual = order === "oldest_first" ? bCurr : bPrev

      if (expected === actual) {
        matched += 1
        if (absDelta > maxAbsDelta) maxAbsDelta = absDelta
        if (c > 0n) usedCredit += 1
        if (d > 0n) usedDebit += 1
      }
    }

    return { matched, evaluated, maxAbsDelta, usedCredit, usedDebit }
  }

  const oldest = runDirection("oldest_first")
  const newest = runDirection("newest_first")
  const best =
    newest.matched > oldest.matched
      ? { ...newest, order: "newest_first" as const }
      : { ...oldest, order: "oldest_first" as const }

  if (best.evaluated < minMatchedTransitions) return null
  if (best.matched < minMatchedTransitions) return null
  if (best.maxAbsDelta < MIN_VND_MAX_DELTA) return null

  const matchRatio = best.matched / best.evaluated
  if (matchRatio < minMatchRatio) return null

  const hasBothSides = best.usedCredit > 0 && best.usedDebit > 0

  // If one side has zero non-zero values (e.g., all-inbound statement), only pair with
  // a column that actually contains explicit "0" cells (not an unrelated sparse column)
  // and sits next to the active flow column.
  if (!hasBothSides) {
    const idleStats = best.usedCredit === 0 ? creditStats : debitStats
    const isAdjacent = Math.abs(creditStats.col - debitStats.col) === 1
    if (idleStats.explicitZeroCount < 2 || !isAdjacent) {
      return null
    }
  }

  return {
    mode: "separate",
    balanceCol: balanceStats.col,
    creditCol: creditStats.col,
    debitCol: debitStats.col,
    amountCol: null,
    order: best.order,
    matchedTransitions: best.matched,
    totalTransitions: best.evaluated,
    matchRatio,
    hasBothSides,
    isAdjacentZeroPair: !hasBothSides && Math.abs(creditStats.col - debitStats.col) === 1,
    hasMixedSigns: false,
    balanceRightOfFlow: balanceStats.col > Math.max(creditStats.col, debitStats.col),
    formattedScore:
      (balanceStats.hasFormattedSeparator ? 1 : 0) +
      (creditStats.hasFormattedSeparator ? 1 : 0) +
      (debitStats.hasFormattedSeparator ? 1 : 0),
  }
}

function evaluateSignedTuple(
  balanceStats: ColumnStats,
  amountStats: ColumnStats,
  rowCount: number,
  minMatchedTransitions: number,
  minMatchRatio: number
): BalanceEquationHypothesis | null {
  const evalIndices: number[] = []
  for (let r = 0; r < rowCount; r += 1) {
    if (balanceStats.values[r] !== null) {
      evalIndices.push(r)
    }
  }
  if (evalIndices.length < minMatchedTransitions + 1) return null

  const runDirection = (order: Exclude<BalanceOrder, "unknown">) => {
    let matched = 0
    let evaluated = 0
    let maxAbsDelta = 0n
    let posUsed = 0
    let negUsed = 0

    for (let i = 1; i < evalIndices.length; i += 1) {
      const prevIdx = evalIndices[i - 1]
      const currIdx = evalIndices[i]
      const bPrev = balanceStats.values[prevIdx]!
      const bCurr = balanceStats.values[currIdx]!

      const moveIdx = order === "oldest_first" ? currIdx : prevIdx
      const amount = amountStats.values[moveIdx] ?? 0n

      evaluated += 1
      if (amount === 0n) continue

      const absAmt = absBigInt(amount)
      const expected = order === "oldest_first" ? bPrev + amount : bCurr + amount
      const actual = order === "oldest_first" ? bCurr : bPrev

      if (expected === actual) {
        matched += 1
        if (absAmt > maxAbsDelta) maxAbsDelta = absAmt
        if (amount > 0n) posUsed += 1
        if (amount < 0n) negUsed += 1
      }
    }

    return { matched, evaluated, maxAbsDelta, posUsed, negUsed }
  }

  const oldest = runDirection("oldest_first")
  const newest = runDirection("newest_first")
  const best =
    newest.matched > oldest.matched
      ? { ...newest, order: "newest_first" as const }
      : { ...oldest, order: "oldest_first" as const }

  if (best.evaluated < minMatchedTransitions) return null
  if (best.matched < minMatchedTransitions) return null
  if (best.maxAbsDelta < MIN_VND_MAX_DELTA) return null

  const matchRatio = best.matched / best.evaluated
  if (matchRatio < minMatchRatio) return null

  return {
    mode: "signed",
    balanceCol: balanceStats.col,
    creditCol: null,
    debitCol: null,
    amountCol: amountStats.col,
    order: best.order,
    matchedTransitions: best.matched,
    totalTransitions: best.evaluated,
    matchRatio,
    hasBothSides: false,
    isAdjacentZeroPair: false,
    hasMixedSigns: best.posUsed > 0 && best.negUsed > 0,
    balanceRightOfFlow: balanceStats.col > amountStats.col,
    formattedScore: (balanceStats.hasFormattedSeparator ? 1 : 0) + (amountStats.hasFormattedSeparator ? 1 : 0),
  }
}

function compareHypotheses(a: BalanceEquationHypothesis, b: BalanceEquationHypothesis): number {
  // 1. Higher match ratio
  if (Math.abs(a.matchRatio - b.matchRatio) > 0.001) {
    return b.matchRatio - a.matchRatio
  }
  // 2. More verified transitions
  if (a.matchedTransitions !== b.matchedTransitions) {
    return b.matchedTransitions - a.matchedTransitions
  }
  // 3. Genuine two-sided separate (credit + debit) beats everything else
  if (a.hasBothSides !== b.hasBothSides) {
    return a.hasBothSides ? -1 : 1
  }
  // 4. Signed column with both positive & negative movements beats a one-sided + zero-col pair
  if (a.hasMixedSigns !== b.hasMixedSigns) {
    return a.hasMixedSigns ? -1 : 1
  }
  // 5. All-inbound/all-outbound with an adjacent explicit-zero partner column beats single amount
  if (a.isAdjacentZeroPair !== b.isAdjacentZeroPair) {
    return a.isAdjacentZeroPair ? -1 : 1
  }
  // 6. Standard left-to-right layout (balance to the right of flow columns)
  if (a.balanceRightOfFlow !== b.balanceRightOfFlow) {
    return a.balanceRightOfFlow ? -1 : 1
  }
  // 7. Prefer formatted VND columns (thousand separators)
  if (a.formattedScore !== b.formattedScore) {
    return b.formattedScore - a.formattedScore
  }
  // 8. Deterministic tie-break by balance column index
  return a.balanceCol - b.balanceCol
}

/**
 * Infers statement column layout purely from cell content and exact `BigInt`
 * running-balance mathematics. Returns `null` if no mathematically verified
 * transaction table is found.
 */
export function inferColumnsFromContent(
  grid: readonly (readonly string[])[],
  options: ContentInferenceOptions = {}
): ContentInferenceResult | null {
  const minMatchedTransitions = options.minMatchedTransitions ?? 3
  const minMatchRatio = options.minMatchRatio ?? 0.9

  if (grid.length < minMatchedTransitions + 1) return null

  // 1. Locate candidate data rows within the initial scan window.
  const scanLimit = Math.min(grid.length, MAX_SCAN_ROWS)
  const candidateRowIndices: number[] = []
  for (let rowIdx = 0; rowIdx < scanLimit; rowIdx += 1) {
    if (isCandidateDataRow(grid[rowIdx])) {
      candidateRowIndices.push(rowIdx)
    }
  }

  if (candidateRowIndices.length < minMatchedTransitions + 1) return null

  const firstDataRow = candidateRowIndices[0]
  const sampleRows = candidateRowIndices.slice(0, MAX_EVAL_ROWS).map((idx) => grid[idx])
  const rowCount = sampleRows.length

  let maxCols = 0
  for (const row of sampleRows) {
    if (row.length > maxCols) maxCols = row.length
  }
  maxCols = Math.min(maxCols, MAX_COLUMNS)
  if (maxCols < 3) return null

  // 2. Score date column by Vietnamese/ISO date density.
  let dateCol: number | null = null
  let bestDateDensity = 0
  for (let col = 0; col < maxCols; col += 1) {
    let dateHits = 0
    for (const row of sampleRows) {
      if (isDateLikeCell(row[col])) dateHits += 1
    }
    const density = dateHits / rowCount
    if (density >= 0.6 && density > bestDateDensity) {
      bestDateDensity = density
      dateCol = col
    }
  }

  // 3. Compute numeric VND statistics for every non-date column.
  const statsByCol: ColumnStats[] = []
  const sttCols = new Set<number>()

  for (let col = 0; col < maxCols; col += 1) {
    if (col === dateCol) continue

    let nonEmptyCount = 0
    let effectiveNonEmptyCount = 0
    let parsedCount = 0
    let nonZeroCount = 0
    let explicitZeroCount = 0
    let hasNegative = false
    let hasPositive = false
    let hasFormattedSeparator = false
    const values: (bigint | null)[] = new Array(rowCount).fill(null)

    for (let r = 0; r < rowCount; r += 1) {
      const cell = (sampleRows[r][col] ?? "").trim()
      if (cell) nonEmptyCount += 1
      if (isBlankOrDash(cell)) continue
      effectiveNonEmptyCount += 1

      const val = parseCleanVndBigInt(cell)
      if (val !== null) {
        values[r] = val
        parsedCount += 1
        if (val === 0n) {
          explicitZeroCount += 1
        } else {
          nonZeroCount += 1
          if (val > 0n) hasPositive = true
          if (val < 0n) hasNegative = true
        }
        if (/[.,]\d{3}\b/.test(cell)) {
          hasFormattedSeparator = true
        }
      }
    }

    const isSeq = isSequentialCounterColumn(values)
    if (isSeq) {
      sttCols.add(col)
    }

    statsByCol.push({
      col,
      nonEmptyCount,
      effectiveNonEmptyCount,
      parsedCount,
      nonZeroCount,
      explicitZeroCount,
      hasNegative,
      hasPositive,
      hasFormattedSeparator,
      isSequentialCounter: isSeq,
      values,
    })
  }

  const balanceCandidates = statsByCol.filter(
    (s) =>
      !s.isSequentialCounter &&
      s.parsedCount >= minMatchedTransitions + 1 &&
      s.parsedCount / rowCount >= 0.7 &&
      s.effectiveNonEmptyCount > 0 &&
      s.parsedCount / s.effectiveNonEmptyCount >= 0.85
  )

  const flowCandidates = statsByCol.filter(
    (s) => !s.isSequentialCounter && s.effectiveNonEmptyCount > 0 && s.parsedCount / s.effectiveNonEmptyCount >= 0.85
  )

  if (balanceCandidates.length === 0 || flowCandidates.length === 0) {
    return null
  }

  // 4. Test all candidate running-balance equations using exact BigInt arithmetic.
  const hypotheses: BalanceEquationHypothesis[] = []

  for (const balanceStats of balanceCandidates) {
    // 4a. Separate (creditCol, debitCol) tuples
    for (const creditStats of flowCandidates) {
      if (creditStats.col === balanceStats.col) continue
      for (const debitStats of flowCandidates) {
        if (debitStats.col === balanceStats.col || debitStats.col === creditStats.col) continue
        if (creditStats.nonZeroCount === 0 && debitStats.nonZeroCount === 0) continue

        const hyp = evaluateSeparateTuple(
          balanceStats,
          creditStats,
          debitStats,
          rowCount,
          minMatchedTransitions,
          minMatchRatio
        )
        if (hyp) hypotheses.push(hyp)
      }
    }

    // 4b. Single signed amount column tuples
    for (const amountStats of flowCandidates) {
      if (amountStats.col === balanceStats.col) continue
      if (amountStats.nonZeroCount === 0) continue

      const hyp = evaluateSignedTuple(balanceStats, amountStats, rowCount, minMatchedTransitions, minMatchRatio)
      if (hyp) hypotheses.push(hyp)
    }
  }

  if (hypotheses.length === 0) return null

  hypotheses.sort(compareHypotheses)
  const winner = hypotheses[0]

  // 5. Assign remaining free-text description, reference, and counterparty columns.
  const usedCols = new Set<number>(sttCols)
  if (dateCol !== null) usedCols.add(dateCol)
  usedCols.add(winner.balanceCol)
  if (winner.creditCol !== null) usedCols.add(winner.creditCol)
  if (winner.debitCol !== null) usedCols.add(winner.debitCol)
  if (winner.amountCol !== null) usedCols.add(winner.amountCol)

  interface TextColProfile {
    col: number
    fillRate: number
    avgLen: number
    alphaRatio: number
    spaceRatio: number
    codeLikeRatio: number
    accountLikeRatio: number
  }

  const textProfiles: TextColProfile[] = []
  for (let col = 0; col < maxCols; col += 1) {
    if (usedCols.has(col)) continue

    let nonEmpty = 0
    let totalLen = 0
    let alphaHits = 0
    let spaceHits = 0
    let codeHits = 0
    let accountHits = 0

    for (const row of sampleRows) {
      const cell = (row[col] ?? "").trim()
      if (!cell) continue
      nonEmpty += 1
      totalLen += cell.length
      if (/[A-Za-zÀ-ỹ]/.test(cell)) alphaHits += 1
      if (/\s/.test(cell)) spaceHits += 1
      if (/^[A-Za-z0-9._/-]{4,28}$/.test(cell) && /\d/.test(cell) && !/^\d{8,16}$/.test(cell)) {
        codeHits += 1
      }
      if (/^(?:\d{8,16}|\*{3,}\d{3,6})$/.test(cell)) {
        accountHits += 1
      }
    }

    if (nonEmpty === 0) continue
    textProfiles.push({
      col,
      fillRate: nonEmpty / rowCount,
      avgLen: totalLen / nonEmpty,
      alphaRatio: alphaHits / nonEmpty,
      spaceRatio: spaceHits / nonEmpty,
      codeLikeRatio: codeHits / nonEmpty,
      accountLikeRatio: accountHits / nonEmpty,
    })
  }

  // Pick longest average free-text prose column as description.
  let descriptionCol: number | null = null
  const proseCandidates = textProfiles
    .filter((p) => p.fillRate >= 0.5 && p.alphaRatio >= 0.5 && p.accountLikeRatio < 0.7)
    .sort((a, b) => b.avgLen * (1 + b.spaceRatio) - a.avgLen * (1 + a.spaceRatio))

  if (proseCandidates.length > 0) {
    descriptionCol = proseCandidates[0].col
    usedCols.add(descriptionCol)
  } else {
    const longestRemaining = [...textProfiles]
      .filter((p) => p.fillRate >= 0.5 && p.avgLen >= 6 && p.accountLikeRatio < 0.7)
      .sort((a, b) => b.avgLen - a.avgLen)
    if (longestRemaining.length > 0) {
      descriptionCol = longestRemaining[0].col
      usedCols.add(descriptionCol)
    }
  }

  // Optional counterparty account column (8-16 digit bank account numbers).
  let counterpartyAccountCol: number | null = null
  const accountCandidate = textProfiles.find(
    (p) => !usedCols.has(p.col) && p.fillRate >= 0.5 && p.accountLikeRatio >= 0.7
  )
  if (accountCandidate) {
    counterpartyAccountCol = accountCandidate.col
    usedCols.add(counterpartyAccountCol)
  }

  // Optional reference / transaction ID column (compact alphanumeric codes).
  let refCol: number | null = null
  const refCandidate = textProfiles.find(
    (p) => !usedCols.has(p.col) && p.fillRate >= 0.5 && p.codeLikeRatio >= 0.7 && p.avgLen >= 4 && p.avgLen <= 28
  )
  if (refCandidate) {
    refCol = refCandidate.col
    usedCols.add(refCol)
  }

  // Optional counterparty name column (remaining human name prose column).
  let counterpartyNameCol: number | null = null
  const nameCandidate = textProfiles.find(
    (p) => !usedCols.has(p.col) && p.fillRate >= 0.5 && p.alphaRatio >= 0.8 && p.spaceRatio >= 0.4 && p.avgLen >= 5
  )
  if (nameCandidate) {
    counterpartyNameCol = nameCandidate.col
    usedCols.add(counterpartyNameCol)
  }

  const headerRowIndex = firstDataRow - 1
  const headers =
    headerRowIndex >= 0 && looksLikeHeaderRow(grid[headerRowIndex])
      ? grid[headerRowIndex].map((cell) => cell.trim())
      : []

  return {
    headerRowIndex,
    headers,
    columns: {
      date: dateCol,
      debit: winner.debitCol,
      credit: winner.creditCol,
      amount: winner.amountCol,
      balance: winner.balanceCol,
      ref: refCol,
      description: descriptionCol,
      counterpartyName: counterpartyNameCol,
      counterpartyAccount: counterpartyAccountCol,
    },
    order: winner.order,
    matchedTransitions: winner.matchedTransitions,
    totalTransitions: winner.totalTransitions,
    matchRatio: winner.matchRatio,
  }
}
