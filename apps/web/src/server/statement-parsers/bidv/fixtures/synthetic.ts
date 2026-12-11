import { referenceCode } from "@/test/reference-codes"
import { xlsxFile, type XlsxCell } from "@/test/xlsx-file"

/**
 * SYNTHETIC BIDV SmartBanking / iBank statement fixtures (DOS/Give#527). Every
 * name, account number, document number and transfer below is fabricated.
 */

export const CODES = {
  sameBank: referenceCode("7K2M9Q"),
  napas: referenceCode("3HT8WX"),
  duplicate: referenceCode("5PZ4NC"),
}

export interface BidvFixtureRow {
  at: string
  valueDate: string
  ref: string
  debit?: number
  credit?: number
  balance: number
  description: string
  counterpartyAccount: string
  counterpartyName: string
}

export const PERIOD = { from: "2026-11-01", to: "2026-11-15" }
export const OPENING = 8_000_000

/** Oldest first. */
export const ROWS: BidvFixtureRow[] = [
  {
    at: "2026-11-02T09:10:00",
    valueDate: "2026-11-02",
    ref: "BIDV2611020001",
    credit: 1_000_000,
    balance: 9_000_000,
    description: `NGUYEN VAN AN chuyen tien ${CODES.sameBank}`,
    counterpartyAccount: "21510000123456",
    counterpartyName: "NGUYEN VAN AN",
  },
  {
    at: "2026-11-04T13:25:40",
    valueDate: "2026-11-04",
    ref: "BIDV2611040002",
    credit: 450_000,
    balance: 9_450_000,
    description: `IBFT ${CODES.napas} TRAN THI BINH ung ho`,
    counterpartyAccount: "0071000077889",
    counterpartyName: "TRAN THI BINH",
  },
  {
    at: "2026-11-06T08:00:00",
    valueDate: "2026-11-06",
    ref: "BIDV2611060003",
    credit: 200_000,
    balance: 9_650_000,
    description: `UNG HO ${CODES.duplicate}`,
    counterpartyAccount: "0300000044556",
    counterpartyName: "LE VAN CUONG",
  },
  {
    at: "2026-11-06T08:00:00",
    valueDate: "2026-11-06",
    ref: "BIDV2611060004",
    credit: 200_000,
    balance: 9_850_000,
    description: `UNG HO ${CODES.duplicate}`,
    counterpartyAccount: "0300000044556",
    counterpartyName: "LE VAN CUONG",
  },
  {
    at: "2026-11-09T16:00:00",
    valueDate: "2026-11-09",
    ref: "BIDV2611090005",
    debit: 3_500_000,
    balance: 6_350_000,
    description: "CHI THANH TOAN VAT TU XAY TRUONG",
    counterpartyAccount: "12310000990011",
    counterpartyName: "CONG TY VAT LIEU XAY DUNG MAU",
  },
  {
    at: "2026-11-12",
    valueDate: "2026-11-12",
    ref: "FEE20261112",
    debit: 9_900,
    balance: 6_340_100,
    description: "PHI QUAN LY TAI KHOAN",
    counterpartyAccount: "",
    counterpartyName: "",
  },
]

export const CLOSING = ROWS[ROWS.length - 1].balance

const HEADER = [
  "STT",
  "Ngày giao dịch / Transaction Date",
  "Ngày hiệu lực / Value Date",
  "Số chứng từ / Reference No",
  "Ghi nợ / Debit",
  "Ghi có / Credit",
  "Số dư / Balance",
  "Nội dung giao dịch / Description",
  "Tài khoản đối ứng / Counterparty Account",
  "Tên tài khoản đối ứng / Counterparty Name",
]

function dayFirst(at: string): string {
  const [day, time] = at.split("T")
  const [y, m, d] = day.split("-")
  return time === undefined ? `${d}/${m}/${y}` : `${d}/${m}/${y} ${time}`
}

function headerBlock(amount: (n: number) => XlsxCell): XlsxCell[][] {
  return [
    ["NGÂN HÀNG TMCP ĐẦU TƯ VÀ PHÁT TRIỂN VIỆT NAM (BIDV)"],
    ["SỔ PHỤ TÀI KHOẢN TIỀN GỬI / ACCOUNT STATEMENT"],
    ["Từ ngày / From date", "01/11/2026", "Đến ngày / To date", "15/11/2026"],
    ["Số tài khoản / Account Number", "21510000999999"],
    ["Loại tiền tệ / Currency", "VND"],
    ["Số dư đầu kỳ / Opening balance", amount(OPENING)],
    ["Số dư cuối kỳ / Closing balance", amount(CLOSING)],
    [],
  ]
}

/** CSV export (UTF-8, optionally with BOM, optionally newest-first). */
export function syntheticCsv(options: { bom?: boolean; reversed?: boolean } = {}): Uint8Array {
  const { bom = true, reversed = false } = options
  const money = (value: number | undefined) => (value === undefined ? "" : value.toLocaleString("en-US"))
  const quote = (cell: XlsxCell) => {
    const text = cell === null ? "" : typeof cell === "string" ? cell : ""
    return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text
  }
  const ordered = reversed ? [...ROWS].reverse() : ROWS
  const table = ordered.map((row, idx) => [
    String(idx + 1),
    dayFirst(row.at),
    dayFirst(row.valueDate),
    row.ref,
    money(row.debit),
    money(row.credit),
    money(row.balance),
    row.description,
    row.counterpartyAccount,
    row.counterpartyName,
  ])
  const lines = [
    ...headerBlock((v) => money(v)),
    HEADER,
    ...table,
    ["Cộng phát sinh", "", "", "", "3,509,900", "1,850,000", "", "", "", ""],
    ["Ngày giờ in / Printed on", "16/11/2026 10:15:00"],
  ].map((row) => row.map(quote).join(","))
  return new TextEncoder().encode(`${bom ? "\ufeff" : ""}${lines.join("\r\n")}\r\n`)
}

/** XLSX export: native numbers and date cells, newest-first by default. */
export function syntheticXlsx(options: { reversed?: boolean } = {}): Uint8Array {
  const { reversed = true } = options
  const n = (value: number | undefined): XlsxCell => (value === undefined ? null : { n: String(value) })
  const date = (iso: string): XlsxCell => ({ date: iso.includes("T") ? iso : `${iso}T00:00:00` })
  const ordered = reversed ? [...ROWS].reverse() : ROWS
  const table = ordered.map((row, idx): XlsxCell[] => [
    { n: String(idx + 1) },
    date(row.at),
    date(row.valueDate),
    row.ref,
    n(row.debit),
    n(row.credit),
    n(row.balance),
    row.description,
    row.counterpartyAccount || null,
    row.counterpartyName || null,
  ])
  return xlsxFile(
    [
      ...headerBlock(n),
      HEADER,
      ...table,
      ["Tổng ghi nợ / Total debits", n(3_509_900)],
      ["Tổng ghi có / Total credits", n(1_850_000)],
      ["Ngày giờ in / Printed on", "16/11/2026 10:15:00"],
    ],
    "Sao ke BIDV"
  )
}
