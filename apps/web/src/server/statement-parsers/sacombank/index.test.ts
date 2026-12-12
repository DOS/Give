import { describe, expect, it } from "vitest"

import { StatementImportError } from "@/server/channels/statement-import/errors"
import { normalizeStatement } from "@/server/channels/statement-import/normalize"
import { findReferenceCodes } from "@/test/reference-codes"
import { xlsxFile, type XlsxCell } from "@/test/xlsx-file"

import { SACOMBANK_BIN, sacombankParser } from "."
import { CLOSING, CODES, OPENING, PERIOD, ROWS, syntheticCsv, syntheticXlsx } from "./fixtures/synthetic"

const NOW = new Date("2026-11-18T03:00:00Z")

async function failure(file: Uint8Array): Promise<StatementImportError> {
  try {
    await sacombankParser.parse(file)
  } catch (err) {
    if (err instanceof StatementImportError) return err
    throw err
  }
  throw new Error("expected sacombankParser to refuse the file")
}

function statement({
  top = [
    ["NGÂN HÀNG TMCP SÀI GÒN THƯƠNG TÍN (SACOMBANK)"],
    ["Từ ngày / From date", "01/11/2026", "Đến ngày / To date", "15/11/2026"],
    ["Loại tiền tệ / Currency", "VND"],
    ["Số dư đầu kỳ / Opening balance", "9,500,000"],
    ["Số dư cuối kỳ / Closing balance", "10,700,000"],
  ] as XlsxCell[][],
  header = [
    "Ngày giao dịch / Transaction Date",
    "Số chứng từ / Reference No",
    "Ghi nợ / Debit",
    "Ghi có / Credit",
    "Số dư / Balance",
    "Nội dung / Description",
    "Tài khoản đối ứng / Counterparty Account",
  ] as XlsxCell[],
  rows = [
    [
      "02/11/2026 09:20:05",
      "STB2611020001",
      null,
      "1,200,000",
      "10,700,000",
      "UNG HO tu 0601000012345",
      "0601000012345",
    ],
  ] as XlsxCell[][],
} = {}): Uint8Array {
  return xlsxFile([...top, [], header, ...rows])
}

describe("sacombankParser", () => {
  it("declares honest format metadata and BIN", () => {
    expect(sacombankParser).toMatchObject({
      name: "sacombank",
      label: "Sacombank (CSV / Excel)",
      bankBins: [SACOMBANK_BIN],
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
    const parsed = await sacombankParser.parse(build())
    expect(parsed).toMatchObject({
      coverage: "full",
      periodFrom: PERIOD.from,
      periodTo: PERIOD.to,
      openingBalance: BigInt(OPENING),
      closingBalance: BigInt(CLOSING),
      exportedAt: new Date("2026-11-16T11:30:00+07:00"),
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
      bookedAt: new Date("2026-11-02T09:20:05+07:00"),
      bookedDateOnly: false,
      counterpartyAccount: "****2345",
      raw: expect.objectContaining({ ref: "STB2611020001" }),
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

    const staged = normalizeStatement(sacombankParser, parsed, NOW)
    expect(staged).toMatchObject({
      parser: "sacombank",
      has_stable_row_id: false,
      has_running_balance: true,
      period_from: PERIOD.from,
      period_to: PERIOD.to,
      opening_balance: String(OPENING),
      closing_balance: String(CLOSING),
    })
    expect(staged.rows[0].counterparty_account).toBe("****2345")
    expect(JSON.stringify(staged.rows[0].raw)).not.toContain("0601000012345")
  })

  it("supports Ngày hiệu lực / Số tham chiếu / Rút ra / Gửi vào / Diễn giải header variant", async () => {
    const parsed = await sacombankParser.parse(
      statement({
        header: ["Ngày hiệu lực", "Số tham chiếu", "Rút ra", "Gửi vào", "Số dư", "Diễn giải"],
        rows: [["02/11/2026", "REF001", null, "1,200,000", "10,700,000", "UNG HO"]],
      })
    )
    expect(parsed.rows).toHaveLength(1)
    expect(parsed.rows[0]).toMatchObject({
      bookedDateOnly: true,
      bookedAt: new Date("2026-11-02T00:00:00+07:00"),
      amount: BigInt(1_200_000),
      balanceAfter: BigInt(10_700_000),
    })
  })

  describe("fail-closed rejections", () => {
    it.each([
      [
        "wrong bank (VietinBank banner)",
        statement({
          top: [
            ["NGÂN HÀNG TMCP CÔNG THƯƠNG VIỆT NAM (VIETINBANK)"],
            ["Từ ngày", "01/11/2026", "Đến ngày", "15/11/2026"],
            ["Loại tiền", "VND"],
            ["Số dư đầu kỳ", "9,500,000"],
            ["Số dư cuối kỳ", "10,700,000"],
          ],
        }),
      ],
      ["missing required headers", statement({ header: ["Ngày giao dịch", "Số tiền", "Nội dung"] })],
      [
        "non-VND currency (USD)",
        statement({
          top: [
            ["SACOMBANK"],
            ["Từ ngày", "01/11/2026", "Đến ngày", "15/11/2026"],
            ["Loại tiền", "USD"],
            ["Số dư đầu kỳ", "9,500,000"],
            ["Số dư cuối kỳ", "10,700,000"],
          ],
        }),
      ],
      [
        "missing closing balance",
        statement({
          top: [
            ["SACOMBANK"],
            ["Từ ngày", "01/11/2026", "Đến ngày", "15/11/2026"],
            ["Loại tiền", "VND"],
            ["Số dư đầu kỳ", "9,500,000"],
          ],
        }),
      ],
      [
        "closing balance mismatch",
        statement({
          top: [
            ["SACOMBANK"],
            ["Từ ngày", "01/11/2026", "Đến ngày", "15/11/2026"],
            ["Loại tiền", "VND"],
            ["Số dư đầu kỳ", "9,500,000"],
            ["Số dư cuối kỳ", "10,700,001"],
          ],
        }),
      ],
      [
        "ambiguous row order",
        statement({
          top: [
            ["SACOMBANK"],
            ["Từ ngày", "01/11/2026", "Đến ngày", "15/11/2026"],
            ["Loại tiền", "VND"],
            ["Số dư đầu kỳ", "10,000"],
            ["Số dư cuối kỳ", "11,000"],
          ],
          rows: [
            ["02/11/2026", "R1", null, "1,000", "11,000", "A", null],
            ["02/11/2026", "R2", "1,000", null, "10,000", "B", null],
            ["02/11/2026", "R3", null, "1,000", "11,000", "C", null],
          ],
        }),
      ],
      [
        "dates out of order",
        statement({
          top: [
            ["SACOMBANK"],
            ["Từ ngày", "01/11/2026", "Đến ngày", "15/11/2026"],
            ["Loại tiền", "VND"],
            ["Số dư đầu kỳ", "9,500,000"],
            ["Số dư cuối kỳ", "10,100,000"],
          ],
          rows: [
            ["05/11/2026", "R1", null, "100,000", "9,600,000", "A", null],
            ["02/11/2026", "R2", null, "200,000", "9,800,000", "B", null],
            ["04/11/2026", "R3", null, "300,000", "10,100,000", "C", null],
          ],
        }),
      ],
      ["empty file", new Uint8Array()],
    ])("refuses %s with STATEMENT_PARSE_FAILED", async (_, file) => {
      expect((await failure(file)).code).toBe("STATEMENT_PARSE_FAILED")
    })

    it.each<[string, XlsxCell[]]>([
      ["broken running balance continuity", ["02/11/2026", "R1", null, "1,200,000", "10,750,000", "UNG HO", null]],
      ["both debit and credit > 0", ["02/11/2026", "R1", "100,000", "1,200,000", "10,600,000", "UNG HO", null]],
      ["neither debit nor credit", ["02/11/2026", "R1", null, null, "9,500,000", "UNG HO", null]],
      ["negative credit amount", ["02/11/2026", "R1", null, "-1,200,000", "8,300,000", "UNG HO", null]],
      ["non-zero decimal VND", ["02/11/2026", "R1", null, "1,200,000.50", "10,700,000", "UNG HO", null]],
      ["NaN amount", ["02/11/2026", "R1", null, "NaN", "10,700,000", "UNG HO", null]],
      ["missing balance", ["02/11/2026", "R1", null, "1,200,000", null, "UNG HO", null]],
    ])("refuses %s with STATEMENT_ROW_INVALID at row 1", async (_, row) => {
      const err = await failure(statement({ rows: [row] }))
      expect([err.code, err.row]).toEqual(["STATEMENT_ROW_INVALID", 1])
    })
  })
})
