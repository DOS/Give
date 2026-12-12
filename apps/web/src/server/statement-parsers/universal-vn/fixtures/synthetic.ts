import { referenceCode } from "@/test/reference-codes"
import { xlsxFile, type XlsxCell } from "@/test/xlsx-file"

/**
 * SYNTHETIC fixtures for `universal-vn` (DOS/Give#609).
 * Every name, account number, phone, CCCD, reference, and transfer below is fabricated.
 */

export const CODES = {
  alpha: referenceCode("7K2M9Q"),
  beta: referenceCode("3HT8WX"),
  gamma: referenceCode("5PZ4NC"),
  delta: referenceCode("8RD2KM"),
}

export interface UniversalFixtureRow {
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
export const OPENING = 10_000_000

/** Oldest first (5 rows -> 4 consecutive running-balance transitions). */
export const ROWS: UniversalFixtureRow[] = [
  {
    at: "2026-11-02T08:30:15",
    ref: "TXN2611020001",
    credit: 500_000,
    balance: 10_500_000,
    description: `NGUYEN VAN AN UNG HO ${CODES.alpha}`,
    counterpartyAccount: "0901234567891",
    counterpartyName: "NGUYEN VAN AN",
  },
  {
    at: "2026-11-03T11:45:00",
    ref: "TXN2611030002",
    credit: 250_000,
    balance: 10_750_000,
    description: `CT TU 0070000001122 ${CODES.beta} SDT 0912345678`,
    counterpartyAccount: "0070000001122",
    counterpartyName: "TRAN THI BINH",
  },
  {
    at: "2026-11-05T09:10:00",
    ref: "TXN2611050003",
    debit: 1_200_000,
    balance: 9_550_000,
    description: "CHI MUA NHU YEU PHAM DOT 1 CCCD 079091001234",
    counterpartyAccount: "1900000003344",
    counterpartyName: "CONG TY CUNG UNG MAU",
  },
  {
    at: "2026-11-08T14:20:00",
    ref: "TXN2611080004",
    credit: 300_000,
    balance: 9_850_000,
    description: `PHAM VAN DUNG ${CODES.gamma} +84987654321`,
    counterpartyAccount: "0123456785566",
    counterpartyName: "PHAM VAN DUNG",
  },
  {
    at: "2026-11-10",
    ref: "FEE20261110",
    debit: 11_000,
    balance: 9_839_000,
    description: `PHI DICH VU THANG 10 ${CODES.delta}`,
    counterpartyAccount: "",
    counterpartyName: "",
  },
]

export const CLOSING = ROWS[ROWS.length - 1].balance

export interface BankFixtureProfile {
  bin: string
  shortName: string
  banner: string
  layout: "split" | "signed" | "unsigned_dir" | "dot_thousands" | "split_date_time" | "two_row_period" | "english"
  reversed?: boolean
}

export const BANK_PROFILES: readonly BankFixtureProfile[] = [
  {
    bin: "970405",
    shortName: "Agribank",
    banner: "NGÂN HÀNG NÔNG NGHIỆP VÀ PHÁT TRIỂN NÔNG THÔN VIỆT NAM (AGRIBANK)",
    layout: "split",
  },
  {
    bin: "970437",
    shortName: "HDBank",
    banner: "NGÂN HÀNG TMCP PHÁT TRIỂN THÀNH PHỐ HỒ CHÍ MINH (HDBANK)",
    layout: "split",
  },
  {
    bin: "970441",
    shortName: "VIB",
    banner: "NGÂN HÀNG TMCP QUỐC TẾ VIỆT NAM (VIB)",
    layout: "signed",
  },
  {
    bin: "970443",
    shortName: "SHB",
    banner: "NGÂN HÀNG TMCP SÀI GÒN - HÀ NỘI (SHB)",
    layout: "unsigned_dir",
  },
  {
    bin: "970448",
    shortName: "OCB",
    banner: "NGÂN HÀNG TMCP PHƯƠNG ĐÔNG (OCB)",
    layout: "split",
    reversed: true,
  },
  {
    bin: "970431",
    shortName: "Eximbank",
    banner: "NGÂN HÀNG TMCP XUẤT NHẬP KHẨU VIỆT NAM (EXIMBANK)",
    layout: "dot_thousands",
  },
  {
    bin: "970426",
    shortName: "MSB",
    banner: "NGÂN HÀNG TMCP HÀNG HẢI (MSB)",
    layout: "split_date_time",
  },
  {
    bin: "970440",
    shortName: "SeABank",
    banner: "NGÂN HÀNG TMCP ĐÔNG NAM Á (SEABANK)",
    layout: "two_row_period",
  },
  {
    bin: "970449",
    shortName: "LPBank",
    banner: "NGÂN HÀNG TMCP LỘC PHÁT VIỆT NAM (LPBANK)",
    layout: "split",
  },
  {
    bin: "458761",
    shortName: "HSBC",
    banner: "NGÂN HÀNG TNHH MTV HSBC (VIỆT NAM)",
    layout: "english",
  },
]

function dayFirst(at: string): string {
  const [day, time] = at.split("T")
  const [y, m, d] = day.split("-")
  return time === undefined ? `${d}/${m}/${y}` : `${d}/${m}/${y} ${time}`
}

function splitDatePart(at: string): [string, string] {
  const [day, time] = at.split("T")
  const [y, m, d] = day.split("-")
  return [`${d}/${m}/${y}`, time ?? ""]
}

function commaMoney(n: number | undefined): string {
  return n === undefined ? "" : n.toLocaleString("en-US")
}

function dotMoney(n: number | undefined): string {
  return n === undefined ? "" : n.toLocaleString("en-US").replace(/,/g, ".")
}

function signedMoney(row: UniversalFixtureRow): string {
  return row.credit !== undefined ? `+${commaMoney(row.credit)}` : `-${commaMoney(row.debit)}`
}

function toCsvBytes(rows: XlsxCell[][], delimiter = ","): Uint8Array {
  const quote = (cell: XlsxCell) => {
    let text = ""
    if (typeof cell === "string") text = cell
    else if (cell && typeof cell === "object" && "n" in cell) text = cell.n
    else if (cell && typeof cell === "object" && "date" in cell) text = dayFirst(cell.date)
    return text.includes(delimiter) || /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text
  }
  const body = rows.map((row) => row.map(quote).join(delimiter)).join("\r\n")
  return new TextEncoder().encode(`\ufeff${body}\r\n`)
}

function buildBankGrid(profile: BankFixtureProfile, format: "csv" | "xlsx"): XlsxCell[][] {
  const ordered = profile.reversed ? [...ROWS].reverse() : ROWS
  const money = (value: number | undefined): XlsxCell => {
    if (value === undefined) return null
    if (format === "xlsx") return { n: String(value) }
    return profile.layout === "dot_thousands" ? dotMoney(value) : commaMoney(value)
  }
  const dateCell = (iso: string): XlsxCell => {
    if (format === "xlsx" && profile.layout !== "split_date_time") {
      return { date: iso.includes("T") ? iso : `${iso}T00:00:00` }
    }
    return dayFirst(iso)
  }

  const preamble: XlsxCell[][] =
    profile.layout === "two_row_period"
      ? [
          [profile.banner],
          ["Từ ngày", "01/11/2026"],
          ["Đến ngày", "15/11/2026"],
          ["Loại tiền", "VND"],
          ["Số dư đầu kỳ", money(OPENING)],
          ["Số dư cuối kỳ", money(CLOSING)],
          [],
        ]
      : profile.layout === "english"
        ? [
            [profile.banner],
            ["ACCOUNT STATEMENT"],
            ["From date", "2026-11-01", "To date", "2026-11-15"],
            ["Currency", "VND"],
            ["Opening balance", money(OPENING)],
            ["Closing balance", money(CLOSING)],
            [],
          ]
        : [
            [profile.banner],
            ["SAO KÊ TÀI KHOẢN / ACCOUNT STATEMENT"],
            ["Từ ngày / From date", "01/11/2026", "Đến ngày / To date", "15/11/2026"],
            ["Loại tiền / Currency", "VND"],
            ["Số dư đầu kỳ / Opening balance", money(OPENING)],
            ["Số dư cuối kỳ / Closing balance", money(CLOSING)],
            [],
          ]

  let header: XlsxCell[]
  let table: XlsxCell[][]

  switch (profile.layout) {
    case "signed":
      header = [
        "STT / No",
        "Ngày giao dịch",
        "Số tham chiếu",
        "Số tiền",
        "Số dư",
        "Nội dung",
        "Tài khoản đối ứng",
        "Tên đối tác",
      ]
      table = ordered.map((row, i) => [
        String(i + 1),
        dateCell(row.at),
        row.ref,
        format === "xlsx" ? { n: String(row.credit !== undefined ? row.credit : -(row.debit ?? 0)) } : signedMoney(row),
        money(row.balance),
        row.description,
        row.counterpartyAccount || null,
        row.counterpartyName || null,
      ])
      break

    case "unsigned_dir":
      header = [
        "Ngày GD",
        "Mã GD",
        "Loại GD",
        "Số tiền (VND)",
        "Số dư (VND)",
        "Diễn giải",
        "TK đối ứng",
        "Tên tài khoản đối ứng",
      ]
      table = ordered.map((row) => [
        dateCell(row.at),
        row.ref,
        row.credit !== undefined ? "CR" : "DR",
        money(row.credit ?? row.debit),
        money(row.balance),
        row.description,
        row.counterpartyAccount || null,
        row.counterpartyName || null,
      ])
      break

    case "split_date_time":
      header = [
        "Ngày",
        "Giờ",
        "Số chứng từ",
        "Ghi nợ",
        "Ghi có",
        "Số dư sau GD",
        "Nội dung giao dịch",
        "STK đối ứng",
        "Tên đối tác",
      ]
      table = ordered.map((row) => {
        const [d, t] = splitDatePart(row.at)
        return [
          d,
          t || null,
          row.ref,
          money(row.debit),
          money(row.credit),
          money(row.balance),
          row.description,
          row.counterpartyAccount || null,
          row.counterpartyName || null,
        ]
      })
      break

    case "english":
      header = [
        "Transaction Date",
        "Reference No",
        "Debit",
        "Credit",
        "Running Balance",
        "Description",
        "Counterparty Account",
        "Counterparty Name",
      ]
      table = ordered.map((row) => [
        format === "xlsx" ? dateCell(row.at) : row.at.replace("T", " "),
        row.ref,
        money(row.debit),
        money(row.credit),
        money(row.balance),
        row.description,
        row.counterpartyAccount || null,
        row.counterpartyName || null,
      ])
      break

    default:
      header = [
        "STT / No",
        "Ngày giao dịch / Transaction Date",
        "Số bút toán / Ref No",
        "Phát sinh nợ / Debit",
        "Phát sinh có / Credit",
        "Số dư / Balance",
        "Nội dung / Description",
        "Tài khoản đối ứng / Counterparty Account",
        "Tên tài khoản đối ứng / Counterparty Name",
      ]
      table = ordered.map((row, i) => [
        format === "xlsx" ? { n: String(i + 1) } : String(i + 1),
        dateCell(row.at),
        row.ref,
        money(row.debit),
        money(row.credit),
        money(row.balance),
        row.description,
        row.counterpartyAccount || null,
        row.counterpartyName || null,
      ])
      break
  }

  const footer: XlsxCell[][] =
    profile.layout === "english"
      ? [
          ["Total debits", money(1_211_000)],
          ["Total credits", money(1_050_000)],
          ["Exported at", "16/11/2026 08:30:00"],
        ]
      : [
          ["Tổng cộng", "", "", money(1_211_000), money(1_050_000)],
          ["Ngày giờ xuất / Exported at", "16/11/2026 08:30:00"],
        ]

  return [...preamble, header, ...table, ...footer]
}

export function bankSyntheticCsv(profile: BankFixtureProfile): Uint8Array {
  return toCsvBytes(buildBankGrid(profile, "csv"))
}

export function bankSyntheticXlsx(profile: BankFixtureProfile): Uint8Array {
  return xlsxFile(buildBankGrid(profile, "xlsx"), profile.shortName)
}

/** Pass 2 fixture: unrecognized abbreviated headers, chronological split debit/credit. */
export function abbreviatedHeadersCsv(): Uint8Array {
  const rows: XlsxCell[][] = [
    ["Từ ngày", "01/11/2026", "Đến ngày", "15/11/2026"],
    ["Số dư đầu kỳ", commaMoney(OPENING)],
    ["Số dư cuối kỳ", commaMoney(CLOSING)],
    [],
    ["DT", "REF_ID", "OUT_VND", "IN_VND", "BAL_AFTER", "MEMO_TXT", "ACCT_CP"],
    ...ROWS.map((row) => [
      dayFirst(row.at),
      row.ref,
      commaMoney(row.debit),
      commaMoney(row.credit),
      commaMoney(row.balance),
      row.description,
      row.counterpartyAccount,
    ]),
  ]
  return toCsvBytes(rows)
}

/** Pass 2 fixture: completely headerless CSV (chronological or newest-first, split or signed). */
export function headerlessCsv(
  options: { reversed?: boolean; signed?: boolean; unsignedDir?: boolean } = {}
): Uint8Array {
  const { reversed = false, signed = false, unsignedDir = false } = options
  const ordered = reversed ? [...ROWS].reverse() : ROWS
  const rows: XlsxCell[][] = ordered.map((row) => {
    if (signed) {
      return [
        dayFirst(row.at),
        row.ref,
        signedMoney(row),
        commaMoney(row.balance),
        row.description,
        row.counterpartyAccount,
      ]
    }
    if (unsignedDir) {
      return [
        dayFirst(row.at),
        row.ref,
        row.credit !== undefined ? "CR" : "DR",
        commaMoney(row.credit ?? row.debit),
        commaMoney(row.balance),
        row.description,
      ]
    }
    return [
      dayFirst(row.at),
      row.ref,
      commaMoney(row.debit),
      commaMoney(row.credit),
      commaMoney(row.balance),
      row.description,
      row.counterpartyAccount,
    ]
  })
  return toCsvBytes(rows)
}

/** Pass 2 fixture: completely headerless XLSX, newest-first reverse order. */
export function headerlessXlsxReversed(): Uint8Array {
  const ordered = [...ROWS].reverse()
  const rows: XlsxCell[][] = ordered.map((row) => [
    { date: row.at.includes("T") ? row.at : `${row.at}T00:00:00` },
    row.ref,
    row.debit === undefined ? null : { n: String(row.debit) },
    row.credit === undefined ? null : { n: String(row.credit) },
    { n: String(row.balance) },
    row.description,
    row.counterpartyAccount || null,
  ])
  return xlsxFile(rows, "Raw")
}
