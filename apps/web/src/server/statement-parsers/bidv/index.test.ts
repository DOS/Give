import { describe, expect, it } from "vitest"

import { StatementImportError } from "@/server/channels/statement-import/errors"
import { normalizeStatement } from "@/server/channels/statement-import/normalize"
import { findReferenceCodes } from "@/test/reference-codes"
import { xlsxFile, type XlsxCell } from "@/test/xlsx-file"

import { BIDV_BIN, bidvParser } from "."
import { CLOSING, CODES, OPENING, PERIOD, ROWS, syntheticCsv, syntheticXlsx } from "./fixtures/synthetic"

const NOW = new Date("2026-11-18T03:00:00Z")

async function failure(file: Uint8Array): Promise<StatementImportError> {
  try {
    await bidvParser.parse(file)
  } catch (err) {
    if (err instanceof StatementImportError) return err
    throw err
  }
  throw new Error("expected bidvParser to refuse the file")
}

function statement({
  top = [
    ["NGÂN HÀNG TMCP ĐẦU TƯ VÀ PHÁT TRIỂN VIỆT NAM (BIDV)"],
    ["Từ ngày / From date", "01/11/2026", "Đến ngày / To date", "15/11/2026"],
    ["Loại tiền tệ / Currency", "VND"],
    ["Số dư đầu kỳ / Opening balance", "8,000,000"],
    ["Số dư cuối kỳ / Closing balance", "9,000,000"],
  ] as XlsxCell[][],
  header = [
    "Ngày giao dịch / Transaction Date",
    "Số chứng từ / Reference No",
    "Ghi nợ / Debit",
    "Ghi có / Credit",
    "Số dư / Balance",
    "Nội dung giao dịch / Description",
    "Tài khoản đối ứng / Counterparty Account",
  ] as XlsxCell[],
  rows = [
    ["02/11/2026 09:10:00", "BIDV001", null, "1,000,000", "9,000,000", "UNG HO", "21510000123456"],
  ] as XlsxCell[][],
} = {}): Uint8Array {
  return xlsxFile([...top, [], header, ...rows])
}

describe("bidvParser", () => {
  it("declares honest format metadata and BIN", () => {
    expect(bidvParser).toMatchObject({
      name: "bidv",
      label: "BIDV (CSV / Excel)",
      bankBins: [BIDV_BIN],
      hasStableRowId: false,
      hasRunningBalance: true,
    })
  })

  it.each([
    ["UTF-8 CSV oldest-first", () => syntheticCsv({ bom: false, reversed: false })],
    ["UTF-8 BOM CSV newest-first", () => syntheticCsv({ bom: true, reversed: true })],
    ["XLSX newest-first", () => syntheticXlsx({ reversed: true })],
    ["XLSX oldest-first", () => syntheticXlsx({ reversed: false })],
  ])("parses %s accurately and normalizes oldest-first", async (_, build) => {
    const parsed = await bidvParser.parse(build())
    expect(parsed).toMatchObject({
      coverage: "full",
      periodFrom: PERIOD.from,
      periodTo: PERIOD.to,
      openingBalance: BigInt(OPENING),
      closingBalance: BigInt(CLOSING),
      exportedAt: new Date("2026-11-16T10:15:00+07:00"),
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
      bookedAt: new Date("2026-11-02T09:10:00+07:00"),
      bookedDateOnly: false,
      counterpartyAccount: "****3456",
      raw: expect.objectContaining({ ref: "BIDV2611020001" }),
    })
    expect(JSON.stringify(parsed.rows[0].raw)).not.toContain("21510000123456")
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

    const staged = normalizeStatement(bidvParser, parsed, NOW)
    expect(staged).toMatchObject({
      parser: "bidv",
      has_stable_row_id: false,
      has_running_balance: true,
      period_from: PERIOD.from,
      period_to: PERIOD.to,
      opening_balance: String(OPENING),
      closing_balance: String(CLOSING),
    })
    expect(staged.rows[0].counterparty_account).toBe("****3456")
    expect(JSON.stringify(staged.rows[0].raw)).not.toContain("21510000123456")
  })

  it("supports exports that only provide Ngày hiệu lực (value date)", async () => {
    const parsed = await bidvParser.parse(
      statement({
        header: ["Ngày hiệu lực", "Số tham chiếu", "Ghi nợ", "Ghi có", "Số dư", "Nội dung giao dịch"],
        rows: [["02/11/2026", "REF001", null, "1,000,000", "9,000,000", "UNG HO"]],
      })
    )
    expect(parsed.rows).toHaveLength(1)
    expect(parsed.rows[0]).toMatchObject({
      bookedDateOnly: true,
      bookedAt: new Date("2026-11-02T00:00:00+07:00"),
      amount: BigInt(1_000_000),
      balanceAfter: BigInt(9_000_000),
    })
  })

  describe("fail-closed rejections", () => {
    it.each([
      [
        "wrong bank (ACB banner)",
        statement({
          top: [
            ["NGÂN HÀNG TMCP Á CHÂU (ACB)"],
            ["Từ ngày", "01/11/2026", "Đến ngày", "15/11/2026"],
            ["Loại tiền", "VND"],
            ["Số dư đầu kỳ", "8,000,000"],
            ["Số dư cuối kỳ", "9,000,000"],
          ],
        }),
      ],
      ["missing required headers", statement({ header: ["Ngày giao dịch", "Số tiền", "Nội dung giao dịch"] })],
      [
        "non-VND currency (USD)",
        statement({
          top: [
            ["BIDV"],
            ["Từ ngày", "01/11/2026", "Đến ngày", "15/11/2026"],
            ["Loại tiền", "USD"],
            ["Số dư đầu kỳ", "8,000,000"],
            ["Số dư cuối kỳ", "9,000,000"],
          ],
        }),
      ],
      [
        "missing closing balance",
        statement({
          top: [
            ["BIDV"],
            ["Từ ngày", "01/11/2026", "Đến ngày", "15/11/2026"],
            ["Loại tiền", "VND"],
            ["Số dư đầu kỳ", "8,000,000"],
          ],
        }),
      ],
      [
        "dates out of order",
        statement({
          top: [
            ["BIDV"],
            ["Từ ngày", "01/11/2026", "Đến ngày", "15/11/2026"],
            ["Loại tiền", "VND"],
            ["Số dư đầu kỳ", "8,000,000"],
            ["Số dư cuối kỳ", "8,600,000"],
          ],
          rows: [
            ["05/11/2026", "R1", null, "100,000", "8,100,000", "A", null],
            ["02/11/2026", "R2", null, "200,000", "8,300,000", "B", null],
            ["04/11/2026", "R3", null, "300,000", "8,600,000", "C", null],
          ],
        }),
      ],
      ["empty file", new Uint8Array()],
    ])("refuses %s with STATEMENT_PARSE_FAILED", async (_, file) => {
      expect((await failure(file)).code).toBe("STATEMENT_PARSE_FAILED")
    })

    it.each<[string, XlsxCell[]]>([
      ["broken running balance continuity", ["02/11/2026", "R1", null, "1,000,000", "9,100,000", "UNG HO", null]],
      ["both debit and credit > 0", ["02/11/2026", "R1", "100,000", "1,000,000", "8,900,000", "UNG HO", null]],
      ["neither debit nor credit", ["02/11/2026", "R1", null, null, "8,000,000", "UNG HO", null]],
      ["negative credit amount", ["02/11/2026", "R1", null, "-1,000,000", "7,000,000", "UNG HO", null]],
      ["non-zero decimal VND", ["02/11/2026", "R1", null, "1,000,000.50", "9,000,000", "UNG HO", null]],
      ["NaN amount", ["02/11/2026", "R1", null, "NaN", "9,000,000", "UNG HO", null]],
      ["missing balance", ["02/11/2026", "R1", null, "1,000,000", null, "UNG HO", null]],
    ])("refuses %s with STATEMENT_ROW_INVALID at row 1", async (_, row) => {
      const err = await failure(statement({ rows: [row] }))
      expect([err.code, err.row]).toEqual(["STATEMENT_ROW_INVALID", 1])
    })
  })
})
