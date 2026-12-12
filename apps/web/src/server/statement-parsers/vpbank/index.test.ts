import { describe, expect, it } from "vitest"

import { StatementImportError } from "@/server/channels/statement-import/errors"
import { normalizeStatement } from "@/server/channels/statement-import/normalize"
import { findReferenceCodes } from "@/test/reference-codes"
import { xlsxFile, type XlsxCell } from "@/test/xlsx-file"

import { VPBANK_BIN, vpbankParser } from "."
import { CLOSING, CODES, OPENING, PERIOD, ROWS, syntheticCsv, syntheticXlsx } from "./fixtures/synthetic"

const NOW = new Date("2026-11-18T03:00:00Z")

async function failure(file: Uint8Array): Promise<StatementImportError> {
  try {
    await vpbankParser.parse(file)
  } catch (err) {
    if (err instanceof StatementImportError) return err
    throw err
  }
  throw new Error("expected vpbankParser to refuse the file")
}

function statement({
  top = [
    ["NGÂN HÀNG TMCP VIỆT NAM THỊNH VƯỢNG (VPBANK)"],
    ["Từ ngày / From date", "01/11/2026", "Đến ngày / To date", "15/11/2026"],
    ["Loại tiền / Currency", "VND"],
    ["Số dư đầu kỳ / Opening balance", "12,000,000"],
    ["Số dư cuối kỳ / Closing balance", "13,500,000"],
  ] as XlsxCell[][],
  header = [
    "Ngày giao dịch / Transaction Date",
    "Số tham chiếu / Reference No",
    "Ghi nợ / Debit",
    "Ghi có / Credit",
    "Số dư / Balance",
    "Diễn giải / Description",
    "Tài khoản đối ứng / Counterparty Account",
  ] as XlsxCell[],
  rows = [
    [
      "02/11/2026 09:05:12",
      "FT263069001001",
      null,
      "1,500,000",
      "13,500,000",
      "UNG HO tu 2680000123456",
      "2680000123456",
    ],
  ] as XlsxCell[][],
} = {}): Uint8Array {
  return xlsxFile([...top, [], header, ...rows])
}

describe("vpbankParser", () => {
  it("declares honest format metadata and BIN", () => {
    expect(vpbankParser).toMatchObject({
      name: "vpbank",
      label: "VPBank (CSV / Excel)",
      bankBins: [VPBANK_BIN],
      hasStableRowId: false,
      hasRunningBalance: true,
    })
  })

  it.each([
    ["UTF-8 CSV oldest-first", () => syntheticCsv({ bom: false, reversed: false })],
    ["UTF-8 BOM CSV newest-first", () => syntheticCsv({ bom: true, reversed: true })],
    ["semicolon-delimited CSV", () => syntheticCsv({ delimiter: ";", reversed: false })],
    ["tab-delimited CSV", () => syntheticCsv({ delimiter: "\t", reversed: true })],
    ["UTF-16LE BOM CSV", () => syntheticCsv({ utf16le: true, reversed: false })],
    ["XLSX newest-first", () => syntheticXlsx({ reversed: true })],
    ["XLSX oldest-first", () => syntheticXlsx({ reversed: false })],
  ])("parses %s accurately, scrubs counterparty accounts, and normalizes oldest-first", async (_, build) => {
    const parsed = await vpbankParser.parse(build())
    expect(parsed).toMatchObject({
      coverage: "full",
      periodFrom: PERIOD.from,
      periodTo: PERIOD.to,
      openingBalance: BigInt(OPENING),
      closingBalance: BigInt(CLOSING),
      exportedAt: new Date("2026-11-16T09:30:00+07:00"),
    })
    expect(parsed.rows).toHaveLength(ROWS.length)
    expect(parsed.rows.map((r) => [r.direction, r.amount, r.balanceAfter])).toEqual(
      ROWS.map((row) => [
        row.credit === undefined ? "out" : "in",
        BigInt(row.credit ?? row.debit ?? 0),
        BigInt(row.balance),
      ])
    )
    expect(parsed.rows[0]).toMatchObject({
      providerTxId: null,
      asset: "VND",
      bookedAt: new Date("2026-11-02T09:05:12+07:00"),
      bookedDateOnly: false,
      counterpartyAccount: "****3456",
      raw: expect.objectContaining({ ref: "FT263069001001" }),
    })
    // Decree 13 PII scrubbing: raw >=5-char account numbers must never leak into raw JSON.
    for (let i = 0; i < ROWS.length; i++) {
      const rawAccount = ROWS[i].counterpartyAccount
      if (rawAccount.length >= 5) {
        expect(JSON.stringify(parsed.rows[i].raw)).not.toContain(rawAccount)
      }
    }
    expect(parsed.rows[5]).toMatchObject({
      bookedDateOnly: true,
      bookedAt: new Date("2026-11-12T00:00:00+07:00"),
      counterpartyAccount: null,
    })
    expect(parsed.rows.map((r) => findReferenceCodes(r.description))).toEqual([
      [CODES.sameBank],
      [CODES.napas],
      [CODES.duplicate],
      [CODES.duplicate],
      [],
      [],
    ])

    const staged = normalizeStatement(vpbankParser, parsed, NOW)
    expect(staged).toMatchObject({
      parser: "vpbank",
      has_stable_row_id: false,
      has_running_balance: true,
      period_from: PERIOD.from,
      period_to: PERIOD.to,
      opening_balance: String(OPENING),
      closing_balance: String(CLOSING),
    })
    expect(staged.rows[0].counterparty_account).toBe("****3456")
    expect(JSON.stringify(staged.rows[0].raw)).not.toContain("2680000123456")
  })

  it("supports Phát sinh nợ / Phát sinh có / Mã giao dịch / Nội dung giao dịch header variant", async () => {
    const parsed = await vpbankParser.parse(
      statement({
        header: ["Ngày hiệu lực", "Mã giao dịch", "Phát sinh nợ", "Phát sinh có", "Số dư", "Nội dung giao dịch"],
        rows: [["02/11/2026", "VPB001", null, "1,500,000", "13,500,000", "UNG HO"]],
      })
    )
    expect(parsed.rows).toHaveLength(1)
    expect(parsed.rows[0]).toMatchObject({
      bookedDateOnly: true,
      bookedAt: new Date("2026-11-02T00:00:00+07:00"),
      amount: BigInt(1_500_000),
      balanceAfter: BigInt(13_500_000),
    })
  })

  describe("fail-closed rejections", () => {
    it.each([
      [
        "wrong bank (TPBank banner)",
        statement({
          top: [
            ["NGÂN HÀNG TMCP TIÊN PHONG (TPBANK)"],
            ["Từ ngày", "01/11/2026", "Đến ngày", "15/11/2026"],
            ["Loại tiền", "VND"],
            ["Số dư đầu kỳ", "12,000,000"],
            ["Số dư cuối kỳ", "13,500,000"],
          ],
        }),
      ],
      ["missing required headers", statement({ header: ["Ngày giao dịch", "Số tiền", "Diễn giải"] })],
      [
        "non-VND currency (USD)",
        statement({
          top: [
            ["VPBANK"],
            ["Từ ngày", "01/11/2026", "Đến ngày", "15/11/2026"],
            ["Loại tiền", "USD"],
            ["Số dư đầu kỳ", "12,000,000"],
            ["Số dư cuối kỳ", "13,500,000"],
          ],
        }),
      ],
      [
        "non-VND currency (EUR)",
        statement({
          top: [
            ["VPBANK"],
            ["Từ ngày", "01/11/2026", "Đến ngày", "15/11/2026"],
            ["Loại tiền", "EUR"],
            ["Số dư đầu kỳ", "12,000,000"],
            ["Số dư cuối kỳ", "13,500,000"],
          ],
        }),
      ],
      [
        "missing closing balance",
        statement({
          top: [
            ["VPBANK"],
            ["Từ ngày", "01/11/2026", "Đến ngày", "15/11/2026"],
            ["Loại tiền", "VND"],
            ["Số dư đầu kỳ", "12,000,000"],
          ],
        }),
      ],
      [
        "closing balance mismatch",
        statement({
          top: [
            ["VPBANK"],
            ["Từ ngày", "01/11/2026", "Đến ngày", "15/11/2026"],
            ["Loại tiền", "VND"],
            ["Số dư đầu kỳ", "12,000,000"],
            ["Số dư cuối kỳ", "13,500,001"],
          ],
        }),
      ],
      [
        "ambiguous row order (both directions satisfy running balance)",
        statement({
          top: [
            ["VPBANK"],
            ["Từ ngày", "01/11/2026", "Đến ngày", "15/11/2026"],
            ["Loại tiền", "VND"],
            ["Số dư đầu kỳ", "10,000"],
            ["Số dư cuối kỳ", "11,000"],
          ],
          rows: [
            ["02/11/2026", "R1", null, "1,000", "11,000", "UNG HO A", null],
            ["02/11/2026", "R2", "1,000", null, "10,000", "HOAN TIEN", null],
            ["02/11/2026", "R3", null, "1,000", "11,000", "UNG HO B", null],
          ],
        }),
      ],
      [
        "dates out of order",
        statement({
          top: [
            ["VPBANK"],
            ["Từ ngày", "01/11/2026", "Đến ngày", "15/11/2026"],
            ["Loại tiền", "VND"],
            ["Số dư đầu kỳ", "12,000,000"],
            ["Số dư cuối kỳ", "12,600,000"],
          ],
          rows: [
            ["05/11/2026", "R1", null, "100,000", "12,100,000", "A", null],
            ["02/11/2026", "R2", null, "200,000", "12,300,000", "B", null],
            ["04/11/2026", "R3", null, "300,000", "12,600,000", "C", null],
          ],
        }),
      ],
      ["empty file", new Uint8Array()],
    ])("refuses %s with STATEMENT_PARSE_FAILED", async (_, file) => {
      expect((await failure(file)).code).toBe("STATEMENT_PARSE_FAILED")
    })

    it.each<[string, XlsxCell[]]>([
      ["broken running balance continuity", ["02/11/2026", "R1", null, "1,500,000", "13,600,000", "UNG HO", null]],
      ["both debit and credit > 0", ["02/11/2026", "R1", "100,000", "1,500,000", "13,400,000", "UNG HO", null]],
      ["neither debit nor credit", ["02/11/2026", "R1", null, null, "12,000,000", "UNG HO", null]],
      ["negative credit amount", ["02/11/2026", "R1", null, "-1,500,000", "10,500,000", "UNG HO", null]],
      ["non-zero decimal VND", ["02/11/2026", "R1", null, "1,500,000.50", "13,500,000", "UNG HO", null]],
      ["NaN amount", ["02/11/2026", "R1", null, "NaN", "13,500,000", "UNG HO", null]],
      ["missing balance", ["02/11/2026", "R1", null, "1,500,000", null, "UNG HO", null]],
    ])("refuses %s with STATEMENT_ROW_INVALID at row 1", async (_, row) => {
      const err = await failure(statement({ rows: [row] }))
      expect([err.code, err.row]).toEqual(["STATEMENT_ROW_INVALID", 1])
    })
  })
})
