import { describe, expect, it } from "vitest"

import { StatementImportError } from "@/server/channels/statement-import/errors"
import { normalizeStatement } from "@/server/channels/statement-import/normalize"
import { findReferenceCodes } from "@/test/reference-codes"
import { xlsxFile, type XlsxCell } from "@/test/xlsx-file"

import { ACB_BIN, acbParser } from "."
import { CLOSING, CODES, OPENING, PERIOD, ROWS, syntheticCsv, syntheticXlsx } from "./fixtures/synthetic"

const NOW = new Date("2026-11-18T03:00:00Z")

async function failure(file: Uint8Array): Promise<StatementImportError> {
  try {
    await acbParser.parse(file)
  } catch (err) {
    if (err instanceof StatementImportError) return err
    throw err
  }
  throw new Error("expected acbParser to refuse the file")
}

function statement({
  top = [
    ["NGÂN HÀNG TMCP Á CHÂU (ACB)"],
    ["Bảng sao kê giao dịch"],
    ["Từ ngày: 01/11/2026 Đến ngày: 15/11/2026"],
    ["Số dư đầu: 5.725.084 (VND)"],
  ] as XlsxCell[][],
  header = ["Ngày", "Số GD", "Diễn giải", "Ghi nợ", "Ghi có", "Số dư", "Tài khoản đối ứng"] as XlsxCell[],
  rows = [
    ["02-11-26", "4224", "PHAM HOANG TRANG UNG HO", null, "1.000.000", "6.725.084", "88123456789"],
  ] as XlsxCell[][],
  bottom = [["Số dư cuối: 6.725.084 (VND)"]] as XlsxCell[][],
} = {}): Uint8Array {
  return xlsxFile([...top, [], header, ...rows, ...bottom])
}

describe("acbParser", () => {
  it("declares honest format metadata and BIN", () => {
    expect(acbParser).toMatchObject({
      name: "acb",
      label: "ACB (CSV / Excel)",
      bankBins: [ACB_BIN],
      hasStableRowId: false,
      hasRunningBalance: true,
    })
  })

  it.each([
    ["UTF-8 CSV oldest-first (classic ACB layout)", () => syntheticCsv({ bom: false, reversed: false })],
    ["UTF-8 BOM CSV newest-first (classic ACB layout)", () => syntheticCsv({ bom: true, reversed: true })],
    ["XLSX newest-first (ACB ONE BIZ layout)", () => syntheticXlsx({ reversed: true })],
    ["XLSX oldest-first (ACB ONE BIZ layout)", () => syntheticXlsx({ reversed: false })],
  ])("parses %s accurately and normalizes oldest-first", async (_, build) => {
    const parsed = await acbParser.parse(build())
    expect(parsed).toMatchObject({
      coverage: "full",
      periodFrom: PERIOD.from,
      periodTo: PERIOD.to,
      openingBalance: BigInt(OPENING),
      closingBalance: BigInt(CLOSING),
      exportedAt: null,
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
      bookedAt: new Date("2026-11-02T00:00:00+07:00"),
      bookedDateOnly: true,
      counterpartyAccount: "****6789",
      raw: expect.objectContaining({ ref: "4224" }),
    })
    expect(JSON.stringify(parsed.rows[0].raw)).not.toContain("88123456789")
    expect(parsed.rows[1]).toMatchObject({
      bookedAt: new Date("2026-11-04T11:30:05+07:00"),
      bookedDateOnly: false,
      counterpartyAccount: "****2345",
    })
    expect(parsed.rows.map((r) => findReferenceCodes(r.description))).toEqual([
      [CODES.sameBank],
      [CODES.napas],
      [CODES.duplicate],
      [CODES.duplicate],
      [],
    ])

    const staged = normalizeStatement(acbParser, parsed, NOW)
    expect(staged).toMatchObject({
      parser: "acb",
      has_stable_row_id: false,
      has_running_balance: true,
      period_from: PERIOD.from,
      period_to: PERIOD.to,
      opening_balance: String(OPENING),
      closing_balance: String(CLOSING),
    })
    expect(staged.rows[0].counterparty_account).toBe("****6789")
    expect(JSON.stringify(staged.rows[0].raw)).not.toContain("88123456789")
  })

  describe("fail-closed rejections", () => {
    it.each([
      [
        "wrong bank (Techcombank banner)",
        statement({
          top: [
            ["NGÂN HÀNG TMCP KỸ THƯƠNG VIỆT NAM"],
            ["Từ ngày: 01/11/2026 Đến ngày: 15/11/2026"],
            ["Số dư đầu: 5.725.084 (VND)"],
          ],
        }),
      ],
      ["missing required headers", statement({ header: ["Ngày", "Số GD", "Diễn giải", "Số tiền"] })],
      [
        "foreign currency (USD) on balance line",
        statement({
          top: [
            ["NGÂN HÀNG TMCP Á CHÂU (ACB)"],
            ["Từ ngày: 01/11/2026 Đến ngày: 15/11/2026"],
            ["Số dư đầu: 5.725.084 (USD)"],
          ],
          bottom: [["Số dư cuối: 6.725.084 (USD)"]],
        }),
      ],
      ["closing balance mismatch", statement({ bottom: [["Số dư cuối: 6.725.085 (VND)"]] })],
      [
        "missing opening balance",
        statement({
          top: [["NGÂN HÀNG TMCP Á CHÂU (ACB)"], ["Từ ngày: 01/11/2026 Đến ngày: 15/11/2026"]],
        }),
      ],
      [
        "dates out of order",
        statement({
          rows: [
            ["05-11-26", "1", "A", null, "100.000", "5.825.084", null],
            ["02-11-26", "2", "B", null, "200.000", "6.025.084", null],
            ["04-11-26", "3", "C", null, "300.000", "6.325.084", null],
          ],
          bottom: [["Số dư cuối: 6.325.084 (VND)"]],
        }),
      ],
      ["empty file", new Uint8Array()],
    ])("refuses %s with STATEMENT_PARSE_FAILED", async (_, file) => {
      expect((await failure(file)).code).toBe("STATEMENT_PARSE_FAILED")
    })

    it.each<[string, XlsxCell[]]>([
      ["broken running balance continuity", ["02-11-26", "4224", "UNG HO", null, "1.000.000", "6.725.999", null]],
      ["both debit and credit > 0", ["02-11-26", "4224", "UNG HO", "100.000", "1.000.000", "6.625.084", null]],
      ["neither debit nor credit", ["02-11-26", "4224", "UNG HO", null, null, "5.725.084", null]],
      ["negative credit amount", ["02-11-26", "4224", "UNG HO", null, "-1.000.000", "4.725.084", null]],
      ["non-zero decimal VND", ["02-11-26", "4224", "UNG HO", null, "1.000.000,50", "6.725.084", null]],
      ["NaN amount", ["02-11-26", "4224", "UNG HO", null, "NaN", "6.725.084", null]],
      ["missing balance", ["02-11-26", "4224", "UNG HO", null, "1.000.000", null, null]],
    ])("refuses %s with STATEMENT_ROW_INVALID at row 1", async (_, row) => {
      const err = await failure(statement({ rows: [row] }))
      expect([err.code, err.row]).toEqual(["STATEMENT_ROW_INVALID", 1])
    })
  })
})
