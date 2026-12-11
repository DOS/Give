import { StatementCheckerError, type BankId, type ColumnMapping, type DetectedBankLayout } from "./types"

/**
 * Pure browser-side Vietnamese bank statement header & layout detector.
 *
 * Detects MB Bank, Vietcombank, BIDV, ACB, Techcombank, and falls back cleanly
 * to a generic Vietnamese CSV/Excel layout when standard financial columns exist.
 */

export const BANK_DISPLAY_NAMES: Record<BankId, string> = {
  mb: "MB Bank",
  vcb: "Vietcombank",
  bidv: "BIDV",
  acb: "ACB",
  tcb: "Techcombank",
  generic: "Sao kê ngân hàng (Chuẩn chung)",
}

type ColumnRole = keyof ColumnMapping

/**
 * Strips Vietnamese diacritics (`đ` -> `d`), lowercases, and collapses
 * separators (`/`, `_`, `-`, `:`, parentheses) into single spaces.
 */
export function normalizeHeaderText(input: string): string {
  return input
    .replace(/[đĐ]/g, "d")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[()[\]{}:;.,_/-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
}

/** Matches a header cell against a list of exact normalized phrases or split bilingual parts. */
function matchAliases(rawCell: string, aliases: readonly string[]): boolean {
  const full = normalizeHeaderText(rawCell)
  if (!full) return false
  if (aliases.includes(full)) return true

  // Handle bilingual headers like "Nợ/Debit", "Ngày giao dịch / Transaction Date", "Diễn giải (Description)".
  const parts = rawCell
    .split(/[/|()]+/)
    .map((part) => normalizeHeaderText(part))
    .filter(Boolean)

  for (const part of parts) {
    if (aliases.includes(part)) return true
  }

  // Handle VND suffix variants like "Ghi nợ (VND)", "Phát sinh có VND".
  const strippedCurrency = full
    .replace(/\b(?:vnd|d|dong)\b/g, "")
    .replace(/\s+/g, " ")
    .trim()
  if (strippedCurrency && aliases.includes(strippedCurrency)) return true

  return false
}

const COLUMN_ALIASES: Record<ColumnRole, readonly string[]> = {
  date: [
    "ngay giao dich",
    "ngay gd",
    "ngay hieu luc",
    "ngay gio giao dich",
    "ngay gio gd",
    "thoi gian",
    "thoi gian giao dich",
    "ngay chung tu",
    "ngay hach toan",
    "transaction date",
    "posting date",
    "value date",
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
    "rut tien",
    "tien ra",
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
    "gui tien",
    "tien vao",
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
    "so du kha dung",
    "so du tai khoan",
    "balance",
    "running balance",
    "closing balance",
  ],
  ref: [
    "so but toan",
    "ma giao dich",
    "ma gd",
    "so ct",
    "so chung tu",
    "so tham chieu",
    "ma tham chieu",
    "so giao dich",
    "so lenh",
    "transaction no",
    "transaction number",
    "transaction id",
    "doc no",
    "document no",
    "ref no",
    "reference",
    "reference number",
    "ft",
  ],
  description: [
    "noi dung",
    "noi dung giao dich",
    "noi dung chi tiet",
    "dien giai",
    "mo ta",
    "ghi chu",
    "chi tiet giao dich",
    "description",
    "details",
    "transactions in detail",
    "transaction details",
    "remark",
    "remarks",
    "memo",
    "narrative",
  ],
  counterpartyName: [
    "doi tac giao dich",
    "ten tai khoan doi ung",
    "ten tk doi ung",
    "don vi thu huong",
    "nguoi thu huong",
    "nguoi chuyen",
    "ten doi tac",
    "remitter",
    "remitter s account name",
    "counterparty",
    "counterparty name",
    "beneficiary",
    "beneficiary name",
  ],
  counterpartyAccount: [
    "tai khoan doi ung",
    "so tai khoan doi ung",
    "tk doi ung",
    "stk doi ung",
    "so tk doi ung",
    "so tai khoan thu huong",
    "counterparty account",
    "remitter s account number",
    "beneficiary account",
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

function mapHeaderRow(row: readonly string[]): { columns: ColumnMapping; matchedCount: number } {
  const columns = emptyMapping()
  let matchedCount = 0

  for (let colIdx = 0; colIdx < row.length; colIdx += 1) {
    const raw = row[colIdx]?.trim() ?? ""
    if (!raw) continue

    for (const role of ROLE_ORDER) {
      if (columns[role] !== null) continue
      if (matchAliases(raw, COLUMN_ALIASES[role])) {
        columns[role] = colIdx
        matchedCount += 1
        break
      }
    }
  }

  return { columns, matchedCount }
}

function isUsableHeaderMapping(columns: ColumnMapping): boolean {
  const hasMoneyColumn =
    (columns.debit !== null && columns.credit !== null) ||
    columns.credit !== null ||
    columns.debit !== null ||
    columns.amount !== null
  const hasContextColumn = columns.description !== null || columns.date !== null
  return hasMoneyColumn && hasContextColumn
}

interface BankSignal {
  bankId: Exclude<BankId, "generic">
  preamblePatterns: readonly RegExp[]
  headerBoosts: readonly ((normalizedHeaders: readonly string[]) => number)[]
}

const BANK_SIGNALS: readonly BankSignal[] = [
  {
    bankId: "mb",
    preamblePatterns: [/\bmb\s*bank\b/, /\bmbbank\b/, /\bngan hang tmcp quan doi\b/, /\bmilitary commercial\b/],
    headerBoosts: [
      (h) => (h.includes("phat sinh no") && h.includes("phat sinh co") ? 4 : 0),
      (h) => (h.includes("so but toan") && h.includes("tai khoan doi ung") ? 3 : 0),
      (h) => (h.some((c) => c === "noi dung giao dich" || c === "noi dung") ? 1 : 0),
    ],
  },
  {
    bankId: "vcb",
    preamblePatterns: [
      /\bvietcombank\b/,
      /\bngan hang tmcp ngoai thuong\b/,
      /\bjoint stock commercial bank for foreign trade\b/,
    ],
    headerBoosts: [
      (h) => (h.some((c) => c.includes("transactions in detail") || c === "noi dung chi tiet") ? 5 : 0),
      (h) => (h.some((c) => c === "so ct" || c.includes("doc no")) ? 4 : 0),
      (h) =>
        h.some((c) => c === "ghi no" || c === "so tien ghi no") &&
        h.some((c) => c === "ghi co" || c === "so tien ghi co")
          ? 2
          : 0,
    ],
  },
  {
    bankId: "bidv",
    preamblePatterns: [/\bbidv\b/, /\bdau tu va phat trien viet nam\b/],
    headerBoosts: [
      (h) => (h.includes("so tien ghi no") && h.includes("so tien ghi co") ? 4 : 0),
      (h) => (h.includes("so tham chieu") ? 3 : 0),
    ],
  },
  {
    bankId: "acb",
    preamblePatterns: [/\bacb\b/, /\bngan hang tmcp a chau\b/, /\basia commercial bank\b/],
    headerBoosts: [
      (h) => (h.includes("so tien rut") && h.includes("so tien gui") ? 6 : 0),
      (h) => (h.includes("ma giao dich") && h.includes("dien giai") ? 2 : 0),
    ],
  },
  {
    bankId: "tcb",
    preamblePatterns: [/\btechcombank\b/, /\bky thuong viet nam\b/, /\btruy van giao dich tai khoan\b/],
    headerBoosts: [
      (h) => (h.some((c) => c.includes("doi tac giao dich") || c.includes("remitter")) ? 5 : 0),
      (h) => (h.some((c) => c.includes("no debit")) && h.some((c) => c.includes("co credit")) ? 5 : 0),
      (h) => (h.some((c) => c.includes("running balance")) ? 3 : 0),
    ],
  },
]

const MAX_HEADER_SCAN_ROWS = 30

/**
 * Scans the first 30 rows of a statement grid to locate the transaction header row,
 * map standard financial columns, and classify the bank layout.
 */
export function detectBankLayout(grid: readonly (readonly string[])[]): DetectedBankLayout {
  if (grid.length === 0) {
    throw new StatementCheckerError("EMPTY_FILE", "Tệp sao kê trống hoặc không có dòng dữ liệu nào.")
  }

  let bestRowIndex = -1
  let bestMapping: ColumnMapping | null = null
  let bestMatchedCount = 0

  const scanLimit = Math.min(grid.length, MAX_HEADER_SCAN_ROWS)
  for (let rowIdx = 0; rowIdx < scanLimit; rowIdx += 1) {
    const row = grid[rowIdx]
    const { columns, matchedCount } = mapHeaderRow(row)
    if (!isUsableHeaderMapping(columns)) continue

    // Prefer rows with more matched financial columns (and explicit debit+credit over single amount).
    const bonus = columns.debit !== null && columns.credit !== null ? 2 : 0
    const score = matchedCount + bonus
    if (score > bestMatchedCount) {
      bestMatchedCount = score
      bestRowIndex = rowIdx
      bestMapping = columns
    }
  }

  if (bestRowIndex < 0 || !bestMapping) {
    throw new StatementCheckerError(
      "NO_HEADER_FOUND",
      "Không nhận diện được hàng tiêu đề sao kê (cần tối thiểu cột ngày hoặc nội dung kèm cột phát sinh nợ/có hoặc số tiền). Vui lòng kiểm tra lại định dạng tệp CSV/Excel."
    )
  }

  const preambleText = grid
    .slice(0, bestRowIndex)
    .flatMap((row) => row)
    .map((cell) => normalizeHeaderText(cell))
    .join(" ")

  const headerRow = grid[bestRowIndex]
  const normalizedHeaders = headerRow.map((cell) => normalizeHeaderText(cell))

  let winningBank: BankId = "generic"
  let winningScore = 0
  let preambleMatched = false

  for (const signal of BANK_SIGNALS) {
    let score = 0
    let hitPreamble = false
    for (const pattern of signal.preamblePatterns) {
      if (pattern.test(preambleText)) {
        score += 10
        hitPreamble = true
        break
      }
    }
    for (const boost of signal.headerBoosts) {
      score += boost(normalizedHeaders)
    }

    if (score > winningScore) {
      winningScore = score
      winningBank = signal.bankId
      preambleMatched = hitPreamble
    }
  }

  // Require at least a meaningful fingerprint (>= 4) or preamble hit to claim a specific bank.
  if (winningScore < 4) {
    winningBank = "generic"
  }

  const confidence: DetectedBankLayout["confidence"] =
    winningBank === "generic" ? "fallback" : preambleMatched || winningScore >= 6 ? "high" : "medium"

  return {
    bankId: winningBank,
    bankName: BANK_DISPLAY_NAMES[winningBank],
    confidence,
    headerRowIndex: bestRowIndex,
    columns: bestMapping,
    headers: headerRow.map((h) => h.trim()),
  }
}
