import {
  isSafeStandaloneGvDemoCode,
  maskAccountNumber,
  maskStatementDescription,
  STANDALONE_SAFE_GV_DEMO_REGEX,
} from "./privacy-masker"
import {
  MAX_PARSED_ROWS,
  type BalanceDiscrepancy,
  type BalanceOrder,
  type BalanceStatus,
  type DetectedBankLayout,
  type GvCodeKind,
  type MatchStatus,
  type ParsedStatementRow,
  type StatementSummary,
} from "./types"

/**
 * Pure browser-side statement reconciliation matcher (DOS/Give#528).
 *
 * Mirrors Give's Crockford-like Base32 mod-31 reference code checksum algorithm
 * (`give.normalize_transfer_content`, `give.code_check_char`, `give.find_reference_codes`)
 * without importing any server or Supabase code.
 */

export const GIVE_CODE_ALPHABET = "23456789ABCDEFGHJKMNPQRSTUVWXYZ"
const GIVE_CODE_ALPHABET_SET = new Set(GIVE_CODE_ALPHABET)

/** Decomposed, combining marks dropped, đ -> D, upper case, only A-Z and 0-9 kept. */
export function normalizeTransferContent(content: string | null | undefined): string {
  return (content ?? "")
    .replace(/[đĐ]/g, (c) => (c === "đ" ? "d" : "D"))
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, "")
}

/** Body character i (1-based) has weight i + 1, check character weight 1; sum is 0 mod 31. */
export function codeCheckChar(body: string): string | null {
  if (body === "" || body.length > 29) return null
  let sum = 0
  for (let i = 0; i < body.length; i += 1) {
    const point = GIVE_CODE_ALPHABET.indexOf(body[i])
    if (point < 0) return null
    sum = (sum + (i + 2) * point) % 31
  }
  return GIVE_CODE_ALPHABET[(31 - sum) % 31]
}

/** Builds a checksum-valid 9-character Give reference code from a 6-character body. */
export function makeReferenceCode(body: string, prefix = "GV"): string {
  const check = codeCheckChar(body)
  if (body.length !== 6 || check === null) {
    throw new Error(`Invalid Give reference code body: ${body}`)
  }
  return `${prefix}${body}${check}`
}

/** True when `code` is a valid 9-character `GV` reference code matching the mod-31 checksum. */
export function isValidReferenceCode(code: string, prefix = "GV"): boolean {
  const normalized = normalizeTransferContent(code)
  if (normalized.length !== 9 || !normalized.startsWith(prefix)) return false
  for (let i = 2; i < 9; i += 1) {
    if (!GIVE_CODE_ALPHABET_SET.has(normalized[i])) return false
  }
  return codeCheckChar(normalized.slice(2, 8)) === normalized[8]
}

/**
 * Extracts all checksum-valid `GV[2-9A-Z]{7}` codes (even when spaced/wrapped by bank text)
 * AND strictly PII-free standalone illustrative `GV-DEMO-...` codes from a statement description.
 */
export function extractGvCodes(content: string | null | undefined): {
  codes: string[]
  primaryCode: string | null
  kind: GvCodeKind | null
} {
  const raw = content ?? ""
  const checksumCodes = new Set<string>()
  const normalized = normalizeTransferContent(raw)

  for (let i = 0; i + 9 <= normalized.length; i += 1) {
    const candidate = normalized.slice(i, i + 9)
    if (!candidate.startsWith("GV")) continue
    let validAlphabet = true
    for (let j = 2; j < 9; j += 1) {
      if (!GIVE_CODE_ALPHABET_SET.has(candidate[j])) {
        validAlphabet = false
        break
      }
    }
    if (!validAlphabet) continue
    if (codeCheckChar(candidate.slice(2, 8)) === candidate[8]) {
      checksumCodes.add(candidate)
    }
  }

  const demoCodes = new Set<string>()
  for (const match of raw.matchAll(STANDALONE_SAFE_GV_DEMO_REGEX)) {
    const candidate = (match[1] ?? match[0]).toUpperCase()
    if (isSafeStandaloneGvDemoCode(candidate)) {
      demoCodes.add(candidate)
    }
  }

  const checksumList = [...checksumCodes]
  const demoList = [...demoCodes]
  const combined = [...checksumList, ...demoList]

  if (checksumList.length > 0) {
    return { codes: combined, primaryCode: checksumList[0], kind: "checksum" }
  }
  if (demoList.length > 0) {
    return { codes: combined, primaryCode: demoList[0], kind: "demo" }
  }
  return { codes: [], primaryCode: null, kind: null }
}

/**
 * Parses a Vietnamese/English bank statement money cell into an exact integer VND
 * without floating-point drift. Supports:
 * - Plain integers (`500000`, `-200000`, `+1000000`)
 * - Vietnamese dot-thousands (`1.500.000`, `1.500.000,00`)
 * - English comma-thousands (`1,500,000`, `1,500,000.00`)
 * - Space-thousands (`1 500 000`)
 * - Accounting parentheses (`(500,000)` -> `-500000`)
 * - Optional currency labels (`VND`, `₫`, `đ`)
 *
 * Returns `null` for empty/dash cells or ambiguous non-integer decimals (e.g. `1,5`).
 */
export function parseStatementVnd(raw: string | number | null | undefined): number | null {
  if (raw === null || raw === undefined) return null

  if (typeof raw === "number") {
    if (!Number.isFinite(raw) || !Number.isInteger(raw) || !Number.isSafeInteger(raw)) {
      return null
    }
    return raw
  }

  let text = raw.trim()
  if (!text || text === "-" || text === "—" || text === "–" || text === "N/A") {
    return null
  }

  let negative = false
  if (text.startsWith("(") && text.endsWith(")")) {
    negative = true
    text = text.slice(1, -1).trim()
  }

  text = text.replace(/\s*(?:VND|VNĐ|₫|đ|Đ)$/i, "").trim()

  if (text.startsWith("+")) {
    text = text.slice(1).trim()
  } else if (text.startsWith("-") || text.startsWith("−")) {
    negative = !negative
    text = text.slice(1).trim()
  }

  if (!text) return null

  let digitsOnly: string | null = null

  if (/^\d+$/.test(text)) {
    digitsOnly = text
  } else if (/^\d+(?:[.,]0{1,2})$/.test(text)) {
    // Plain number with zero fractional part: "500000.00" or "500000,00"
    digitsOnly = text.slice(0, text.search(/[.,]/))
  } else if (/^\d{1,3}(?:\.\d{3})+(?:,0{1,2})?$/.test(text)) {
    // Vietnamese dot-thousands with optional ",00": "1.500.000" or "1.500.000,00"
    const intPart = text.split(",")[0]
    digitsOnly = intPart.replace(/\./g, "")
  } else if (/^\d{1,3}(?:,\d{3})+(?:\.0{1,2})?$/.test(text)) {
    // English comma-thousands with optional ".00": "1,500,000" or "1,500,000.00"
    const intPart = text.split(".")[0]
    digitsOnly = intPart.replace(/,/g, "")
  } else if (/^\d{1,3}(?:\s\d{3})+$/.test(text)) {
    // Space-grouped thousands: "1 500 000"
    digitsOnly = text.replace(/\s+/g, "")
  } else {
    return null
  }

  try {
    const big = BigInt(digitsOnly)
    const signed = negative ? -big : big
    if (signed > BigInt(Number.MAX_SAFE_INTEGER) || signed < BigInt(Number.MIN_SAFE_INTEGER)) {
      return null
    }
    return Number(signed)
  } catch {
    return null
  }
}

const SUMMARY_ROW_PATTERN =
  /^(?:tong cong|tong phat sinh|cong phat sinh|total|subtotal|so du dau ky|so du cuoi ky|so du dau ngay|so du cuoi ngay|opening balance|closing balance|ending balance|beginning balance|dau ky|cuoi ky)\b/i

function normalizeSimple(text: string): string {
  return text
    .replace(/[đĐ]/g, "d")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim()
}

function isSummaryOrFooterRow(row: readonly string[], layout: DetectedBankLayout): boolean {
  const candidates = [
    layout.columns.date !== null ? (row[layout.columns.date] ?? "") : "",
    layout.columns.description !== null ? (row[layout.columns.description] ?? "") : "",
    row[0] ?? "",
    row[1] ?? "",
  ]
  return candidates.some((cell) => {
    const norm = normalizeSimple(cell)
    return norm.length > 0 && SUMMARY_ROW_PATTERN.test(norm)
  })
}

function checkBalanceContinuity(
  rows: readonly ParsedStatementRow[],
  hasBalanceColumn: boolean
): {
  status: BalanceStatus
  order: BalanceOrder
  checkedTransitions: number
  discrepancies: BalanceDiscrepancy[]
} {
  if (!hasBalanceColumn) {
    return { status: "no_balance_column", order: "unknown", checkedTransitions: 0, discrepancies: [] }
  }

  const withBalance = rows.filter((row) => row.balanceVnd !== null)
  if (withBalance.length < 2) {
    return { status: "insufficient_rows", order: "unknown", checkedTransitions: 0, discrepancies: [] }
  }

  const signedDelta = (row: ParsedStatementRow): bigint =>
    row.direction === "in" ? BigInt(row.amountVnd) : -BigInt(row.amountVnd)

  // Check oldest-first: row[i].balance === row[i-1].balance + signedDelta(row[i])
  const oldestDiscrepancies: BalanceDiscrepancy[] = []
  for (let i = 1; i < withBalance.length; i += 1) {
    const prev = withBalance[i - 1]
    const curr = withBalance[i]
    const expected = BigInt(prev.balanceVnd!) + signedDelta(curr)
    const actual = BigInt(curr.balanceVnd!)
    if (expected !== actual) {
      oldestDiscrepancies.push({
        rowNumber: curr.rowNumber,
        expectedVnd: Number(expected),
        actualVnd: Number(actual),
        deltaVnd: Number(actual - expected),
      })
    }
  }

  // Check newest-first: row[i-1].balance === row[i].balance + signedDelta(row[i-1])
  // equivalently: expected row[i].balance = row[i-1].balance - signedDelta(row[i-1])
  const newestDiscrepancies: BalanceDiscrepancy[] = []
  for (let i = 1; i < withBalance.length; i += 1) {
    const newer = withBalance[i - 1]
    const older = withBalance[i]
    const expectedOlder = BigInt(older.balanceVnd!) + signedDelta(newer)
    const actualNewer = BigInt(newer.balanceVnd!)
    if (expectedOlder !== actualNewer) {
      newestDiscrepancies.push({
        rowNumber: newer.rowNumber,
        expectedVnd: Number(expectedOlder),
        actualVnd: Number(actualNewer),
        deltaVnd: Number(actualNewer - expectedOlder),
      })
    }
  }

  const transitions = withBalance.length - 1
  const useNewestFirst = newestDiscrepancies.length < oldestDiscrepancies.length
  const discrepancies = useNewestFirst ? newestDiscrepancies : oldestDiscrepancies
  const order: BalanceOrder = useNewestFirst ? "newest_first" : "oldest_first"

  return {
    status: discrepancies.length === 0 ? "continuous" : "discrepancy",
    order,
    checkedTransitions: transitions,
    discrepancies,
  }
}

function getCell(row: readonly string[], index: number | null): string {
  if (index === null || index < 0 || index >= row.length) return ""
  return (row[index] ?? "").trim()
}

/**
 * Parses transaction rows beneath the detected header row, masks PII, extracts &
 * validates Give `GV` codes, sums exact integer VND totals, and verifies running
 * balance continuity.
 */
export function reconcileStatementGrid(
  grid: readonly (readonly string[])[],
  layout: DetectedBankLayout,
  options: { truncatedByParser?: boolean; maxRows?: number } = {}
): { rows: ParsedStatementRow[]; summary: StatementSummary } {
  const maxRows = options.maxRows ?? MAX_PARSED_ROWS
  const dataRows = grid.slice(layout.headerRowIndex + 1)
  const parsedRows: ParsedStatementRow[] = []

  let skippedInvalidRows = 0
  let truncated = Boolean(options.truncatedByParser)

  let matchedGvCount = 0
  let unmatchedInboundCount = 0
  let outboundCount = 0
  let totalInboundBig = 0n
  let matchedGvBig = 0n
  let unmatchedInboundBig = 0n
  let totalOutboundBig = 0n
  let piiRedactedRowsCount = 0
  let piiRedactedItemsCount = 0

  for (let i = 0; i < dataRows.length; i += 1) {
    const rawRow = dataRows[i]
    if (rawRow.every((c) => c.trim() === "")) continue
    if (isSummaryOrFooterRow(rawRow, layout)) continue

    if (parsedRows.length >= maxRows) {
      truncated = true
      break
    }

    const dateText = getCell(rawRow, layout.columns.date)
    const refNo = getCell(rawRow, layout.columns.ref) || null
    const rawDescription = getCell(rawRow, layout.columns.description)
    const counterpartyName = getCell(rawRow, layout.columns.counterpartyName) || null
    const counterpartyAccountRaw = getCell(rawRow, layout.columns.counterpartyAccount) || null
    const balanceRaw = getCell(rawRow, layout.columns.balance)
    const balanceVnd = balanceRaw ? parseStatementVnd(balanceRaw) : null

    let direction: "in" | "out" | null = null
    let amountVnd: number | null = null
    const warnings: string[] = []

    const hasDebitOrCredit = layout.columns.debit !== null || layout.columns.credit !== null
    if (hasDebitOrCredit) {
      const debitRaw = getCell(rawRow, layout.columns.debit)
      const creditRaw = getCell(rawRow, layout.columns.credit)
      const debitVal = debitRaw ? parseStatementVnd(debitRaw) : null
      const creditVal = creditRaw ? parseStatementVnd(creditRaw) : null

      const absDebit = debitVal !== null ? Math.abs(debitVal) : 0
      const absCredit = creditVal !== null ? Math.abs(creditVal) : 0

      if (absCredit > 0 && absDebit === 0) {
        direction = "in"
        amountVnd = absCredit
      } else if (absDebit > 0 && absCredit === 0) {
        direction = "out"
        amountVnd = absDebit
      } else if (absCredit > 0 && absDebit > 0) {
        warnings.push("Dòng có cả phát sinh nợ và có")
        if (absCredit >= absDebit) {
          direction = "in"
          amountVnd = absCredit - absDebit
        } else {
          direction = "out"
          amountVnd = absDebit - absCredit
        }
        if (amountVnd === 0) {
          skippedInvalidRows += 1
          continue
        }
      } else if (layout.columns.amount !== null) {
        const amt = parseStatementVnd(getCell(rawRow, layout.columns.amount))
        if (amt !== null && amt !== 0) {
          direction = amt > 0 ? "in" : "out"
          amountVnd = Math.abs(amt)
        }
      }
    } else if (layout.columns.amount !== null) {
      const amt = parseStatementVnd(getCell(rawRow, layout.columns.amount))
      if (amt !== null && amt !== 0) {
        direction = amt > 0 ? "in" : "out"
        amountVnd = Math.abs(amt)
      }
    }

    if (direction === null || amountVnd === null || amountVnd <= 0) {
      // Ignore pure empty/non-monetary trailing notes, count ambiguous rows if they had text in money cells
      const hadRawMoney =
        Boolean(getCell(rawRow, layout.columns.debit)) ||
        Boolean(getCell(rawRow, layout.columns.credit)) ||
        Boolean(getCell(rawRow, layout.columns.amount))
      if (hadRawMoney) {
        skippedInvalidRows += 1
      }
      continue
    }

    const maskDesc = maskStatementDescription(rawDescription)
    const counterpartyAccountMasked = maskAccountNumber(counterpartyAccountRaw)
    const accountWasMasked =
      counterpartyAccountRaw !== null &&
      counterpartyAccountMasked !== null &&
      counterpartyAccountMasked !== counterpartyAccountRaw
    const rowRedactions = maskDesc.redactions + (accountWasMasked ? 1 : 0)

    if (rowRedactions > 0) {
      piiRedactedRowsCount += 1
      piiRedactedItemsCount += rowRedactions
    }

    const codeSearchTarget = [rawDescription, refNo ?? ""].join(" ")
    const extracted = extractGvCodes(codeSearchTarget)

    let matchStatus: MatchStatus
    if (direction === "out") {
      matchStatus = "outbound"
      outboundCount += 1
      totalOutboundBig += BigInt(amountVnd)
    } else if (extracted.primaryCode !== null) {
      matchStatus = "matched_gv"
      matchedGvCount += 1
      totalInboundBig += BigInt(amountVnd)
      matchedGvBig += BigInt(amountVnd)
    } else {
      matchStatus = "unmatched_in"
      unmatchedInboundCount += 1
      totalInboundBig += BigInt(amountVnd)
      unmatchedInboundBig += BigInt(amountVnd)
    }

    const rowNumber = parsedRows.length + 1
    parsedRows.push({
      id: `row-${rowNumber}`,
      rowNumber,
      dateText: dateText || "—",
      direction,
      amountVnd,
      balanceVnd,
      refNo,
      rawDescription,
      maskedDescription: maskDesc.masked,
      counterpartyName,
      counterpartyAccountRaw,
      counterpartyAccountMasked,
      gvCodes: extracted.codes,
      primaryGvCode: extracted.primaryCode,
      gvCodeKind: extracted.kind,
      matchStatus,
      piiRedactionCount: rowRedactions,
      warnings,
    })
  }

  const balanceCheck = checkBalanceContinuity(parsedRows, layout.columns.balance !== null)

  return {
    rows: parsedRows,
    summary: {
      totalRows: parsedRows.length,
      matchedGvCount,
      unmatchedInboundCount,
      outboundCount,
      totalInboundVnd: Number(totalInboundBig),
      matchedGvVnd: Number(matchedGvBig),
      unmatchedInboundVnd: Number(unmatchedInboundBig),
      totalOutboundVnd: Number(totalOutboundBig),
      balanceStatus: balanceCheck.status,
      balanceOrder: balanceCheck.order,
      balanceCheckedTransitions: balanceCheck.checkedTransitions,
      balanceDiscrepancies: balanceCheck.discrepancies,
      piiRedactedRowsCount,
      piiRedactedItemsCount,
      skippedInvalidRows,
      truncated,
    },
  }
}
