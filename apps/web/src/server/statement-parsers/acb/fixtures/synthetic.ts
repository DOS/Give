import { referenceCode } from "@/test/reference-codes"
import { xlsxFile, type XlsxCell } from "@/test/xlsx-file"

/**
 * SYNTHETIC ACB statement fixtures (DOS/Give#527), following the confirmed ACB
 * grid layout in docs/research/bank-statements.md §6.1 (`Ngày | Số GD | Diễn
 * giải | Ghi nợ | Ghi có | Số dư`, `Số dư đầu ... (VND)` above, `Tổng rút ra`,
 * `Tổng gửi vào`, `Số dư cuối` below, dot-separated thousands and `dd-mm-yy`
 * or `dd/mm/yyyy HH:MM:SS` dates). Every name, account and transfer is made up.
 */

export const CODES = {
  sameBank: referenceCode("7K2M9Q"),
  napas: referenceCode("3HT8WX"),
  duplicate: referenceCode("5PZ4NC"),
}

export interface AcbFixtureRow {
  at: string
  seq: string
  description: string
  debit?: number
  credit?: number
  balance: number
  counterpartyAccount?: string
}

export const PERIOD = { from: "2026-11-01", to: "2026-11-15" }
export const OPENING = 5_725_084

/** Oldest first. */
export const ROWS: AcbFixtureRow[] = [
  {
    at: "2026-11-02",
    seq: "4224",
    description: `PHAM HOANG TRANG ${CODES.sameBank} UNG HO`,
    credit: 1_000_000,
    balance: 6_725_084,
    counterpartyAccount: "88123456789",
  },
  {
    at: "2026-11-04T11:30:05",
    seq: "4225",
    description: `IBTSAN NGOC NGAN ${CODES.napas} CHUYEN TIEN GD 079121`,
    credit: 500_000,
    balance: 7_225_084,
    counterpartyAccount: "1900000012345",
  },
  {
    at: "2026-11-06T08:00:00",
    seq: "4226",
    description: `UNG HO ${CODES.duplicate}`,
    credit: 250_000,
    balance: 7_475_084,
  },
  {
    at: "2026-11-06T08:00:00",
    seq: "4227",
    description: `UNG HO ${CODES.duplicate}`,
    credit: 250_000,
    balance: 7_725_084,
  },
  {
    at: "2026-11-10T16:45:00",
    seq: "4228",
    description: "CHI MUA THUOC Y TE DOT 1",
    debit: 2_000_000,
    balance: 5_725_084,
    counterpartyAccount: "0123456789988",
  },
]

export const CLOSING = ROWS[ROWS.length - 1].balance

function dotMoney(value: number | undefined): string {
  if (value === undefined) return ""
  return value.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ".")
}

function acbDate(at: string): string {
  const [day, time] = at.split("T")
  const [y, m, d] = day.split("-")
  // Classic ACB uses dd-mm-yy for date-only rows and dd/mm/yyyy HH:MM:SS for timed rows.
  return time === undefined ? `${d}-${m}-${y.slice(2)}` : `${d}/${m}/${y} ${time}`
}

/**
 * Classic ACB CSV export (UTF-8, optionally with BOM, optionally newest-first),
 * using dot thousands and inline `(VND)` balances matching research §6.1.
 */
export function syntheticCsv(options: { bom?: boolean; reversed?: boolean } = {}): Uint8Array {
  const { bom = true, reversed = false } = options
  const quote = (cell: string) => (/[",\n]/.test(cell) ? `"${cell.replace(/"/g, '""')}"` : cell)
  const ordered = reversed ? [...ROWS].reverse() : ROWS
  const header = ["Ngày", "Số GD", "Diễn giải", "Ghi nợ", "Ghi có", "Số dư", "Tài khoản đối ứng"]
  const table = ordered.map((row) => [
    acbDate(row.at),
    row.seq,
    row.description,
    dotMoney(row.debit),
    dotMoney(row.credit),
    dotMoney(row.balance),
    row.counterpartyAccount ?? "",
  ])
  const lines = [
    ["NGÂN HÀNG TMCP Á CHÂU (ACB)"],
    ["Bảng sao kê giao dịch"],
    ["Số tài khoản: 88000001 - Chủ tài khoản: QUY VI DU GIVE"],
    ["Từ ngày: 01/11/2026 Đến ngày: 15/11/2026"],
    [`Số dư đầu: ${dotMoney(OPENING)} (VND)`],
    [],
    header,
    ...table,
    [`Tổng rút ra: ${dotMoney(2_000_000)} (VND)`],
    [`Tổng gửi vào: ${dotMoney(2_000_000)} (VND)`],
    [`Số dư cuối: ${dotMoney(CLOSING)} (VND)`],
  ].map((row) => row.map(quote).join(","))
  return new TextEncoder().encode(`${bom ? "\ufeff" : ""}${lines.join("\r\n")}\r\n`)
}

/** ACB ONE BIZ XLSX export: native numbers and date cells, bilingual headers, newest-first by default. */
export function syntheticXlsx(options: { reversed?: boolean } = {}): Uint8Array {
  const { reversed = true } = options
  const n = (value: number | undefined): XlsxCell => (value === undefined ? null : { n: String(value) })
  const date = (iso: string): XlsxCell => ({ date: iso.includes("T") ? iso : `${iso}T00:00:00` })
  const header: XlsxCell[] = [
    "Ngày giao dịch / Transaction Date",
    "Số GD / Transaction No",
    "Diễn giải / Description",
    "Rút tiền / Debit",
    "Gửi tiền / Credit",
    "Số dư / Balance",
    "Tài khoản đối ứng / Counterparty Account",
  ]
  const ordered = reversed ? [...ROWS].reverse() : ROWS
  const table = ordered.map((row): XlsxCell[] => [
    date(row.at),
    { n: row.seq },
    row.description,
    n(row.debit),
    n(row.credit),
    n(row.balance),
    row.counterpartyAccount ?? null,
  ])
  return xlsxFile(
    [
      ["NGÂN HÀNG TMCP Á CHÂU (ACB)"],
      ["Bảng sao kê giao dịch"],
      ["Từ ngày", "01/11/2026", "Đến ngày", "15/11/2026"],
      ["Loại tiền / Currency", "VND"],
      ["Số dư đầu", n(OPENING)],
      [],
      header,
      ...table,
      ["Tổng rút ra (VND)", n(2_000_000)],
      ["Tổng gửi vào (VND)", n(2_000_000)],
      ["Số dư cuối (VND)", n(CLOSING)],
    ],
    "Sao ke ACB"
  )
}
