import { referenceCode } from "@/test/reference-codes"
import { xlsxFile, type XlsxCell } from "@/test/xlsx-file"

/**
 * SYNTHETIC TPBank eBank / Biz statement fixtures (DOS/Give#593). Every name,
 * account number, transaction ID and transfer below is fabricated.
 */

export const CODES = {
  sameBank: referenceCode("7K2M9Q"),
  napas: referenceCode("3HT8WX"),
  duplicate: referenceCode("5PZ4NC"),
}

export interface TpbankFixtureRow {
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
export const OPENING = 6_500_000

/** Oldest first. */
export const ROWS: TpbankFixtureRow[] = [
  {
    at: "2026-11-02T08:40:10",
    ref: "TPB261102000101",
    credit: 750_000,
    balance: 7_250_000,
    description: `TPB ${CODES.sameBank} NGUYEN VAN AN tu 000012345678`,
    counterpartyAccount: "000012345678",
    counterpartyName: "NGUYEN VAN AN",
  },
  {
    at: "2026-11-04T12:15:45",
    ref: "TPB261104000102",
    credit: 350_000,
    balance: 7_600_000,
    description: `IBFT ${CODES.napas} TRAN THI BINH chuyen tien ung ho`,
    counterpartyAccount: "0071000044332",
    counterpartyName: "TRAN THI BINH",
  },
  {
    at: "2026-11-06T09:00:00",
    ref: "TPB261106000103",
    credit: 150_000,
    balance: 7_750_000,
    description: `UNG HO ${CODES.duplicate}`,
    counterpartyAccount: "0300000088991",
    counterpartyName: "LE VAN CUONG",
  },
  {
    at: "2026-11-06T09:00:00",
    ref: "TPB261106000104",
    credit: 150_000,
    balance: 7_900_000,
    description: `UNG HO ${CODES.duplicate}`,
    counterpartyAccount: "0300000088991",
    counterpartyName: "LE VAN CUONG",
  },
  {
    at: "2026-11-09T15:30:00",
    ref: "TPB261109000105",
    debit: 2_200_000,
    balance: 5_700_000,
    description: "CHI MUA AO AM CHO TRE EM VUNG CAO",
    counterpartyAccount: "1231000077665",
    counterpartyName: "CONG TY MAY MAC MAU",
  },
  {
    at: "2026-11-12",
    ref: "TPBFEE261112",
    debit: 11_000,
    balance: 5_689_000,
    description: "PHI DICH VU THONG BAO BIEN DONG SO DU",
    counterpartyAccount: "",
    counterpartyName: "",
  },
]

export const CLOSING = ROWS[ROWS.length - 1].balance

const HEADER = [
  "STT",
  "Ngày giao dịch / Transaction Date",
  "Mã giao dịch / Transaction ID",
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
    ["NGÂN HÀNG TMCP TIÊN PHONG (TPBANK)"],
    ["SAO KÊ TÀI KHOẢN / ACCOUNT STATEMENT"],
    ["Từ ngày / From date", "01/11/2026", "Đến ngày / To date", "15/11/2026"],
    ["Số tài khoản / Account No", "00001234999"],
    ["Tên tài khoản / Account Name", "QUY VI DU TPBANK"],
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
    ["Tổng cộng", "", "", "2,211,000", "1,400,000", "", "", "", ""],
    ["Ngày giờ xuất / Exported at", "16/11/2026 11:00:00"],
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
      ["Tổng ghi nợ / Total debits", n(2_211_000)],
      ["Tổng ghi có / Total credits", n(1_400_000)],
      ["Ngày giờ xuất / Exported at", "16/11/2026 11:00:00"],
    ],
    "Sao ke TPBank"
  )
}
