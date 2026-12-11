import { referenceCode } from "@/test/reference-codes"
import { xlsxFile, type XlsxCell } from "@/test/xlsx-file"

/**
 * SYNTHETIC Vietcombank statement fixtures (DOS/Give#527). Every name, account
 * number, document number and transfer below is fabricated.
 */

export const CODES = {
  sameBank: referenceCode("7K2M9Q"),
  napas: referenceCode("3HT8WX"),
  duplicate: referenceCode("5PZ4NC"),
}

export interface VcbFixtureRow {
  at: string
  docNo: string
  debit?: number
  credit?: number
  balance: number
  description: string
  counterpartyAccount?: string
}

export const PERIOD = { from: "2026-11-01", to: "2026-11-15" }
export const OPENING = 20_000_000

/** Oldest first. */
export const ROWS: VcbFixtureRow[] = [
  {
    at: "2026-11-02",
    docNo: "5078.45892",
    credit: 500_000,
    balance: 20_500_000,
    description: `MBVCB.700001001.${CODES.sameBank}.CT tu 0011000012345 NGUYEN VAN AN`,
    counterpartyAccount: "0011000012345",
  },
  {
    at: "2026-11-03T10:15:30",
    docNo: "5078.45901",
    credit: 300_000,
    balance: 20_800_000,
    description: `261103.9001122.${CODES.napas} TRAN THI BINH chuyen tien ung ho`,
    counterpartyAccount: "1900000098765",
  },
  {
    at: "2026-11-05T08:00:00",
    docNo: "5078.46010",
    credit: 100_000,
    balance: 20_900_000,
    description: `MBVCB.700001002.${CODES.duplicate}.CT`,
  },
  {
    at: "2026-11-05T08:00:00",
    docNo: "5078.46011",
    credit: 100_000,
    balance: 21_000_000,
    description: `MBVCB.700001003.${CODES.duplicate}.CT`,
  },
  {
    at: "2026-11-08T14:20:00",
    docNo: "5078.46200",
    debit: 2_000_000,
    balance: 19_000_000,
    description: "CHI HO TRO DONG BAO MIEN TRUNG DOT 1",
    counterpartyAccount: "0123456784321",
  },
]

export const CLOSING = ROWS[ROWS.length - 1].balance

function dayFirst(at: string): string {
  const [day, time] = at.split("T")
  const [y, m, d] = day.split("-")
  return time === undefined ? `${d}/${m}/${y}` : `${d}/${m}/${y} ${time}`
}

function headerBlock(amount: (n: number) => XlsxCell, includeBalances: boolean): XlsxCell[][] {
  return [
    ["NGÂN HÀNG TMCP NGOẠI THƯƠNG VIỆT NAM (VIETCOMBANK)"],
    ["SAO KÊ TÀI KHOẢN / ACCOUNT STATEMENT"],
    ["Từ ngày / From Date", "01/11/2026", "Đến ngày / To Date", "15/11/2026"],
    ["Số tài khoản / Account No", "0011000099999"],
    ["Loại tiền / Currency", "VND"],
    ...(includeBalances
      ? [
          ["Số dư đầu kỳ / Opening Balance", amount(OPENING)],
          ["Số dư cuối kỳ / Closing Balance", amount(CLOSING)],
        ]
      : []),
    [],
  ]
}

/**
 * CSV export (supports both classic no-balance VCB layout and optional balance
 * column, UTF-8 with or without BOM, oldest-first or newest-first).
 */
export function syntheticCsv(
  options: { bom?: boolean; reversed?: boolean; includeBalance?: boolean; includeHeaderBalances?: boolean } = {}
): Uint8Array {
  const { bom = true, reversed = false, includeBalance = false, includeHeaderBalances = true } = options
  const money = (value: number | undefined) => (value === undefined ? "" : value.toLocaleString("en-US"))
  const quote = (cell: XlsxCell) => {
    const text = cell === null ? "" : typeof cell === "string" ? cell : ""
    return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text
  }
  const header = includeBalance
    ? [
        "Ngày GD / TNX Date",
        "Số CT / Doc No",
        "Phát sinh nợ / Debit",
        "Phát sinh có / Credit",
        "Số dư / Balance",
        "Nội dung chi tiết / Transactions in detail",
        "Tài khoản đối ứng / Counterparty Account",
      ]
    : [
        "Ngày GD / TNX Date",
        "Số CT / Doc No",
        "Phát sinh nợ / Debit",
        "Phát sinh có / Credit",
        "Nội dung chi tiết / Transactions in detail",
        "Tài khoản đối ứng / Counterparty Account",
      ]
  const ordered = reversed ? [...ROWS].reverse() : ROWS
  const table = ordered.map((row) =>
    includeBalance
      ? [
          dayFirst(row.at),
          row.docNo,
          money(row.debit),
          money(row.credit),
          money(row.balance),
          row.description,
          row.counterpartyAccount ?? "",
        ]
      : [
          dayFirst(row.at),
          row.docNo,
          money(row.debit),
          money(row.credit),
          row.description,
          row.counterpartyAccount ?? "",
        ]
  )
  const lines = [
    ...headerBlock((v) => money(v), includeHeaderBalances),
    header,
    ...table,
    ["Ngày giờ in / Printed on", "16/11/2026 09:00:00"],
  ].map((row) => row.map(quote).join(","))
  return new TextEncoder().encode(`${bom ? "\ufeff" : ""}${lines.join("\r\n")}\r\n`)
}

/** XLSX export with optional balance column, newest-first by default. */
export function syntheticXlsx(options: { reversed?: boolean; includeBalance?: boolean } = {}): Uint8Array {
  const { reversed = true, includeBalance = true } = options
  const n = (value: number | undefined): XlsxCell => (value === undefined ? null : { n: String(value) })
  const date = (iso: string): XlsxCell => ({ date: iso.includes("T") ? iso : `${iso}T00:00:00` })
  const header: XlsxCell[] = includeBalance
    ? [
        "Ngày GD / TNX Date",
        "Số CT / Doc No",
        "Phát sinh nợ / Debit",
        "Phát sinh có / Credit",
        "Số dư / Balance",
        "Nội dung chi tiết / Transactions in detail",
        "Tài khoản đối ứng / Counterparty Account",
      ]
    : [
        "Ngày GD / TNX Date",
        "Số CT / Doc No",
        "Phát sinh nợ / Debit",
        "Phát sinh có / Credit",
        "Nội dung chi tiết / Transactions in detail",
        "Tài khoản đối ứng / Counterparty Account",
      ]
  const ordered = reversed ? [...ROWS].reverse() : ROWS
  const table = ordered.map((row): XlsxCell[] =>
    includeBalance
      ? [
          date(row.at),
          row.docNo,
          n(row.debit),
          n(row.credit),
          n(row.balance),
          row.description,
          row.counterpartyAccount ?? null,
        ]
      : [date(row.at), row.docNo, n(row.debit), n(row.credit), row.description, row.counterpartyAccount ?? null]
  )
  return xlsxFile(
    [...headerBlock(n, true), header, ...table, ["Ngày giờ in / Printed on", "16/11/2026 09:00:00"]],
    "VCB Statement"
  )
}
