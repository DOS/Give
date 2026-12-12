import { referenceCode } from "@/test/reference-codes"
import { xlsxFile, type XlsxCell } from "@/test/xlsx-file"

/**
 * SYNTHETIC VietinBank iPay / eFAST statement fixtures (DOS/Give#593). Every
 * name, account number, entry number and transfer below is fabricated.
 */

export const CODES = {
  sameBank: referenceCode("7K2M9Q"),
  napas: referenceCode("3HT8WX"),
  duplicate: referenceCode("5PZ4NC"),
}

export interface VietinbankFixtureRow {
  at: string
  ref: string
  debit?: number
  credit?: number
  balance: number
  description: string
  counterpartyAccount: string
  counterpartyName: string
}

export const PERIOD = { from: "2026-11-01", to: "2026-11-15" }
export const OPENING = 15_000_000

/** Oldest first. */
export const ROWS: VietinbankFixtureRow[] = [
  {
    at: "2026-11-02T10:05:22",
    ref: "VTB26110200001",
    credit: 2_000_000,
    balance: 17_000_000,
    description: `CT DEN:109000012345 NGUYEN VAN AN ung ho ${CODES.sameBank}`,
    counterpartyAccount: "109000012345",
    counterpartyName: "NGUYEN VAN AN",
  },
  {
    at: "2026-11-04T15:40:10",
    ref: "VTB26110400002",
    credit: 500_000,
    balance: 17_500_000,
    description: `NAPAS247 ${CODES.napas} TRAN THI BINH chuyen tien`,
    counterpartyAccount: "0071000055667",
    counterpartyName: "TRAN THI BINH",
  },
  {
    at: "2026-11-06T08:30:00",
    ref: "VTB26110600003",
    credit: 300_000,
    balance: 17_800_000,
    description: `UNG HO ${CODES.duplicate}`,
    counterpartyAccount: "0300000022119",
    counterpartyName: "LE VAN CUONG",
  },
  {
    at: "2026-11-06T08:30:00",
    ref: "VTB26110600004",
    credit: 300_000,
    balance: 18_100_000,
    description: `UNG HO ${CODES.duplicate}`,
    counterpartyAccount: "0300000022119",
    counterpartyName: "LE VAN CUONG",
  },
  {
    at: "2026-11-10T16:15:00",
    ref: "VTB26111000005",
    debit: 5_000_000,
    balance: 13_100_000,
    description: "CHI THANH TOAN THUC PHAM CUU TRO DOT 1",
    counterpartyAccount: "11000000778899",
    counterpartyName: "CONG TY LUONG THUC MAU",
  },
  {
    at: "2026-11-12",
    ref: "VTBFEE261112",
    debit: 11_000,
    balance: 13_089_000,
    description: "PHI DUY TRI TAI KHOAN",
    counterpartyAccount: "",
    counterpartyName: "",
  },
]

export const CLOSING = ROWS[ROWS.length - 1].balance

const HEADER = [
  "STT",
  "Ngày giao dịch / Transaction Date",
  "Số bút toán / Ref No",
  "Phát sinh nợ / Debit",
  "Phát sinh có / Credit",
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
    ["NGÂN HÀNG TMCP CÔNG THƯƠNG VIỆT NAM (VIETINBANK)"],
    ["SỔ PHỤ TÀI KHOẢN TIỀN GỬI / ACCOUNT STATEMENT"],
    ["Từ ngày / From date", "01/11/2026", "Đến ngày / To date", "15/11/2026"],
    ["Số tài khoản / Account Number", "109000008888"],
    ["Tên tài khoản / Account Name", "QUY VI DU VIETINBANK"],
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
    ["Cộng phát sinh", "", "", "5,011,000", "3,100,000", "", "", "", ""],
    ["Ngày giờ in / Printed on", "16/11/2026 10:45:00"],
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
      ["Tổng phát sinh nợ / Total debits", n(5_011_000)],
      ["Tổng phát sinh có / Total credits", n(3_100_000)],
      ["Ngày giờ in / Printed on", "16/11/2026 10:45:00"],
    ],
    "Sao ke VietinBank"
  )
}
