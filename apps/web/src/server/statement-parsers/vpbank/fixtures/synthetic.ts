import { referenceCode } from "@/test/reference-codes"
import { xlsxFile, type XlsxCell } from "@/test/xlsx-file"

/**
 * SYNTHETIC VPBank Neo / VPBank Online statement fixtures (DOS/Give#593). Every
 * name, account number, reference and transfer below is fabricated.
 */

export const CODES = {
  sameBank: referenceCode("7K2M9Q"),
  napas: referenceCode("3HT8WX"),
  duplicate: referenceCode("5PZ4NC"),
}

export interface VpbankFixtureRow {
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
export const OPENING = 12_000_000

/** Oldest first. */
export const ROWS: VpbankFixtureRow[] = [
  {
    at: "2026-11-02T09:05:12",
    valueDate: "2026-11-02",
    ref: "FT263069001001",
    credit: 1_500_000,
    balance: 13_500_000,
    description: `VPB ${CODES.sameBank} NGUYEN VAN AN chuyen khoan tu 2680000123456`,
    counterpartyAccount: "2680000123456",
    counterpartyName: "NGUYEN VAN AN",
  },
  {
    at: "2026-11-04T14:22:30",
    valueDate: "2026-11-04",
    ref: "FT263089001002",
    credit: 600_000,
    balance: 14_100_000,
    description: `NAPAS247 ${CODES.napas} TRAN THI BINH ung ho`,
    counterpartyAccount: "0071000099887",
    counterpartyName: "TRAN THI BINH",
  },
  {
    at: "2026-11-06T08:15:00",
    valueDate: "2026-11-06",
    ref: "FT263109001003",
    credit: 250_000,
    balance: 14_350_000,
    description: `UNG HO ${CODES.duplicate}`,
    counterpartyAccount: "0300000066778",
    counterpartyName: "LE VAN CUONG",
  },
  {
    at: "2026-11-06T08:15:00",
    valueDate: "2026-11-06",
    ref: "FT263109001004",
    credit: 250_000,
    balance: 14_600_000,
    description: `UNG HO ${CODES.duplicate}`,
    counterpartyAccount: "0300000066778",
    counterpartyName: "LE VAN CUONG",
  },
  {
    at: "2026-11-09T17:10:00",
    valueDate: "2026-11-09",
    ref: "FT263139001005",
    debit: 4_000_000,
    balance: 10_600_000,
    description: "CHI MUA SACH VO CHO HOC SINH VUNG CAO",
    counterpartyAccount: "19000000554433",
    counterpartyName: "CONG TY THIEU NHI MAU",
  },
  {
    at: "2026-11-12",
    valueDate: "2026-11-12",
    ref: "VPBFEE261112",
    debit: 11_000,
    balance: 10_589_000,
    description: "PHI QUAN LY TAI KHOAN THANG 11",
    counterpartyAccount: "",
    counterpartyName: "",
  },
]

export const CLOSING = ROWS[ROWS.length - 1].balance

const HEADER = [
  "STT",
  "Ngày giao dịch / Transaction Date",
  "Ngày hiệu lực / Value Date",
  "Số tham chiếu / Reference No",
  "Ghi nợ / Debit",
  "Ghi có / Credit",
  "Số dư / Balance",
  "Diễn giải / Description",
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
    ["NGÂN HÀNG TMCP VIỆT NAM THỊNH VƯỢNG (VPBANK)"],
    ["SAO KÊ TÀI KHOẢN THANH TOÁN / ACCOUNT STATEMENT"],
    ["Từ ngày / From date", "01/11/2026", "Đến ngày / To date", "15/11/2026"],
    ["Số tài khoản / Account Number", "2680000199999"],
    ["Tên tài khoản / Account Name", "QUY VI DU VPBANK"],
    ["Loại tiền / Currency", "VND"],
    ["Số dư đầu kỳ / Opening balance", amount(OPENING)],
    ["Số dư cuối kỳ / Closing balance", amount(CLOSING)],
    [],
  ]
}

function encodeUtf16LeBom(text: string): Uint8Array {
  const bytes = new Uint8Array(2 + text.length * 2)
  bytes[0] = 0xff
  bytes[1] = 0xfe
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i)
    bytes[2 + i * 2] = code & 0xff
    bytes[2 + i * 2 + 1] = code >> 8
  }
  return bytes
}

/** CSV export (UTF-8 / UTF-8 BOM / UTF-16LE BOM, comma/semicolon/tab delimiter, oldest- or newest-first). */
export function syntheticCsv(
  options: { bom?: boolean; reversed?: boolean; delimiter?: "," | ";" | "\t"; utf16le?: boolean } = {}
): Uint8Array {
  const { bom = true, reversed = false, delimiter = ",", utf16le = false } = options
  const money = (value: number | undefined) => (value === undefined ? "" : value.toLocaleString("en-US"))
  const quote = (cell: XlsxCell) => {
    const text = cell === null ? "" : typeof cell === "string" ? cell : ""
    return text.includes(delimiter) || /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text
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
    ["Tổng cộng", "", "", "", "4,011,000", "2,600,000", "", "", "", ""],
    ["Ngày giờ in / Printed on", "16/11/2026 09:30:00"],
  ].map((row) => row.map(quote).join(delimiter))
  const body = `${lines.join("\r\n")}\r\n`
  if (utf16le) return encodeUtf16LeBom(body)
  return new TextEncoder().encode(`${bom ? "\ufeff" : ""}${body}`)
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
      ["Tổng ghi nợ / Total debits", n(4_011_000)],
      ["Tổng ghi có / Total credits", n(2_600_000)],
      ["Ngày giờ in / Printed on", "16/11/2026 09:30:00"],
    ],
    "Sao ke VPBank"
  )
}
