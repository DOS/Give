import { referenceCode } from "@/test/reference-codes"
import { xlsxFile, type XlsxCell } from "@/test/xlsx-file"

/**
 * SYNTHETIC MB Bank statement fixtures (DOS/Give#527). Every name, account
 * number, reference and transfer below is fabricated.
 */

export const CODES = {
  sameBank: referenceCode("7K2M9Q"),
  napas: referenceCode("3HT8WX"),
  duplicate: referenceCode("5PZ4NC"),
  diacritics: referenceCode("8RD2KM"),
}

export interface MbFixtureRow {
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
export const OPENING = 5_000_000

/** Oldest first. */
export const ROWS: MbFixtureRow[] = [
  {
    at: "2026-11-02T08:30:15",
    ref: "FT26306100000001",
    credit: 500_000,
    balance: 5_500_000,
    description: `NGUYEN VAN AN ung ho ${CODES.sameBank}`,
    counterpartyAccount: "0901234567891",
    counterpartyName: "NGUYEN VAN AN",
  },
  {
    at: "2026-11-03T11:45:00",
    ref: "FT26307100000002",
    credit: 250_000,
    balance: 5_750_000,
    description: `VCB.900112233.${CODES.napas}.CT tu 0070000001122 TRAN THI BINH`,
    counterpartyAccount: "0070000001122",
    counterpartyName: "TRAN THI BINH",
  },
  {
    at: "2026-11-05T09:00:00",
    ref: "FT26309100000003",
    credit: 100_000,
    balance: 5_850_000,
    description: `UNG HO ${CODES.duplicate}`,
    counterpartyAccount: "1900000003344",
    counterpartyName: "PHAM VAN DUNG",
  },
  {
    at: "2026-11-05T09:00:00",
    ref: "FT26309100000004",
    credit: 100_000,
    balance: 5_950_000,
    description: `UNG HO ${CODES.duplicate}`,
    counterpartyAccount: "1900000003344",
    counterpartyName: "PHAM VAN DUNG",
  },
  {
    at: "2026-11-07T15:20:00",
    ref: "FT26311100000005",
    debit: 1_200_000,
    balance: 4_750_000,
    description: "CHI MUA NHU YEU PHAM DOT 1",
    counterpartyAccount: "0123456785566",
    counterpartyName: "CONG TY TNHH CUNG UNG MAU",
  },
  {
    at: "2026-11-10",
    ref: "MBFEE20261110",
    debit: 11_000,
    balance: 4_739_000,
    description: `PHI SMS BANKING THANG 10 ${CODES.diacritics}`,
    counterpartyAccount: "",
    counterpartyName: "",
  },
]

export const CLOSING = ROWS[ROWS.length - 1].balance

const HEADER = [
  "STT / No",
  "Ngày giao dịch / Transaction Date",
  "Số bút toán / Ref No",
  "Phát sinh nợ / Debit",
  "Phát sinh có / Credit",
  "Số dư / Balance",
  "Nội dung / Description",
  "Tài khoản đối ứng / Counterparty",
  "Tên tài khoản đối ứng / Counterparty Name",
]

function dayFirst(at: string): string {
  const [day, time] = at.split("T")
  const [y, m, d] = day.split("-")
  return time === undefined ? `${d}/${m}/${y}` : `${d}/${m}/${y} ${time}`
}

function headerBlock(amount: (n: number) => XlsxCell): XlsxCell[][] {
  return [
    ["NGÂN HÀNG TMCP QUÂN ĐỘI (MB BANK)"],
    ["SỔ PHỤ TÀI KHOẢN / ACCOUNT STATEMENT"],
    ["Từ ngày / From date", "01/11/2026", "Đến ngày / To date", "15/11/2026"],
    ["Số tài khoản / Account No", "2026"],
    ["Tên tài khoản / Account Name", "QUY THIEN NGUYEN VI DU"],
    ["Loại tiền / Currency", "VND"],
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
    ["Tổng cộng", "", "", "1,211,000", "950,000", "", "", "", ""],
    ["Ngày giờ xuất / Exported at", "16/11/2026 08:30:00"],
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
      ["Tổng phát sinh nợ / Total debits", n(1_211_000)],
      ["Tổng phát sinh có / Total credits", n(950_000)],
      ["Ngày giờ in / Printed on", "16/11/2026 08:30:00"],
    ],
    "Sao ke MB"
  )
}
