import { referenceCode } from "@/test/reference-codes"
import { xlsxFile, type XlsxCell } from "@/test/xlsx-file"

/**
 * SYNTHETIC Sacombank Pay / iBanking statement fixtures (DOS/Give#593). Every
 * name, account number, document number and transfer below is fabricated.
 */

export const CODES = {
  sameBank: referenceCode("7K2M9Q"),
  napas: referenceCode("3HT8WX"),
  duplicate: referenceCode("5PZ4NC"),
}

export interface SacombankFixtureRow {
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
export const OPENING = 9_500_000

/** Oldest first. */
export const ROWS: SacombankFixtureRow[] = [
  {
    at: "2026-11-02T09:20:05",
    valueDate: "2026-11-02",
    ref: "STB2611020001",
    credit: 1_200_000,
    balance: 10_700_000,
    description: `STB ${CODES.sameBank} NGUYEN VAN AN tu 0601000012345`,
    counterpartyAccount: "0601000012345",
    counterpartyName: "NGUYEN VAN AN",
  },
  {
    at: "2026-11-04T13:50:30",
    valueDate: "2026-11-04",
    ref: "STB2611040002",
    credit: 400_000,
    balance: 11_100_000,
    description: `IBFT ${CODES.napas} TRAN THI BINH ung ho`,
    counterpartyAccount: "0071000033221",
    counterpartyName: "TRAN THI BINH",
  },
  {
    at: "2026-11-06T08:45:00",
    valueDate: "2026-11-06",
    ref: "STB2611060003",
    credit: 200_000,
    balance: 11_300_000,
    description: `UNG HO ${CODES.duplicate}`,
    counterpartyAccount: "0300000077661",
    counterpartyName: "LE VAN CUONG",
  },
  {
    at: "2026-11-06T08:45:00",
    valueDate: "2026-11-06",
    ref: "STB2611060004",
    credit: 200_000,
    balance: 11_500_000,
    description: `UNG HO ${CODES.duplicate}`,
    counterpartyAccount: "0300000077661",
    counterpartyName: "LE VAN CUONG",
  },
  {
    at: "2026-11-09T16:30:00",
    valueDate: "2026-11-09",
    ref: "STB2611090005",
    debit: 3_000_000,
    balance: 8_500_000,
    description: "CHI HO TRO HOC BONG HOC SINH NGHEO",
    counterpartyAccount: "0602000099887",
    counterpartyName: "TRUONG TIEU HOC MAU",
  },
  {
    at: "2026-11-12",
    valueDate: "2026-11-12",
    ref: "STBFEE261112",
    debit: 11_000,
    balance: 8_489_000,
    description: "PHI QUAN LY TAI KHOAN",
    counterpartyAccount: "",
    counterpartyName: "",
  },
]

export const CLOSING = ROWS[ROWS.length - 1].balance

const HEADER = [
  "Ngày giao dịch / Transaction Date",
  "Ngày hiệu lực / Value Date",
  "Số chứng từ / Reference No",
  "Ghi nợ / Debit",
  "Ghi có / Credit",
  "Số dư / Balance",
  "Nội dung / Description",
  "Tài khoản đối ứng / Counterparty Account",
  "Tên đối tác / Counterparty Name",
]

function dayFirst(at: string): string {
  const [day, time] = at.split("T")
  const [y, m, d] = day.split("-")
  return time === undefined ? `${d}/${m}/${y}` : `${d}/${m}/${y} ${time}`
}

function headerBlock(amount: (n: number) => XlsxCell): XlsxCell[][] {
  return [
    ["NGÂN HÀNG TMCP SÀI GÒN THƯƠNG TÍN (SACOMBANK)"],
    ["SAO KÊ TÀI KHOẢN / ACCOUNT STATEMENT"],
    ["Từ ngày / From date", "01/11/2026", "Đến ngày / To date", "15/11/2026"],
    ["Số tài khoản / Account Number", "060100008888"],
    ["Tên tài khoản / Account Name", "QUY VI DU SACOMBANK"],
    ["Loại tiền tệ / Currency", "VND"],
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
  const table = ordered.map((row) => [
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
    ["Tổng rút ra / Total withdrawals", "", "", "3,011,000", "", "", "", "", ""],
    ["Tổng gửi vào / Total deposits", "", "", "", "2,000,000", "", "", "", ""],
    ["Ngày giờ in / Printed on", "16/11/2026 11:30:00"],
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
  const table = ordered.map((row): XlsxCell[] => [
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
      ["Tổng rút ra / Total withdrawals", n(3_011_000)],
      ["Tổng gửi vào / Total deposits", n(2_000_000)],
      ["Ngày giờ in / Printed on", "16/11/2026 11:30:00"],
    ],
    "Sao ke Sacombank"
  )
}
