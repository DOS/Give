import { describe, expect, it } from "vitest"

import { StatementImportError } from "@/server/channels/statement-import/errors"
import { normalizeStatement } from "@/server/channels/statement-import/normalize"
import { findReferenceCodes } from "@/test/reference-codes"
import { xlsxFile, type XlsxCell } from "@/test/xlsx-file"

import { VIETINBANK_BIN, vietinbankParser } from "."
import { CLOSING, CODES, OPENING, PERIOD, ROWS, syntheticCsv, syntheticXlsx } from "./fixtures/synthetic"

const NOW = new Date("2026-11-18T03:00:00Z")

async function failure(file: Uint8Array): Promise<StatementImportError> {
  try {
    await vietinbankParser.parse(file)
  } catch (err) {
    if (err instanceof StatementImportError) return err
    throw err
  }
  throw new Error("expected vietinbankParser to refuse the file")
}

function statement({
  top = [
    ["NGÂN HÀNG TMCP CÔNG THƯƠNG VIỆT NAM (VIETINBANK)"],
    ["Từ ngày / From date", "01/11/2026", "Đến ngày / To date", "15/11/2026"],
    ["Loại tiền / Currency", "VND"],
    ["Số dư đầu kỳ / Opening balance", "15,000,000"],
    ["Số dư cuối kỳ / Closing balance", "17,000,000"],
  ] as XlsxCell[][],
  header = [
    "STT",
    "Ngày giao dịch / Transaction Date",
    "Số bút toán / Ref No",
    "Phát sinh nợ / Debit",
    "Phát sinh có / Credit",
    "Số dư / Balance",
    "Nội dung giao dịch / Description",
    "Tài khoản đối ứng / Counterparty Account",
    "Tên tài khoản đối ứng / Counterparty Name",
  ] as XlsxCell[],
  rows = [
    [
      "1",
      "02/11/2026 10:05:22",
      "VTB26110200001",
      null,
      "2,000,000",
      "17,000,000",
      "CT DEN:109000012345 UNG HO",
      "109000012345",
      "NGUYEN VAN AN",
    ],
  ] as XlsxCell[][],
} = {}): Uint8Array {
  return xlsxFile([...top, [], header, ...rows])
}

describe("vietinbankParser", () => {
  it("declares honest format metadata and BIN", () => {
    expect(vietinbankParser).toMatchObject({
      name: "vietinbank",
      label: "VietinBank (CSV / Excel)",
      bankBins: [VIETINBANK_BIN],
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
    const parsed = await vietinbankParser.parse(build())
    expect(parsed).toMatchObject({
      coverage: "full",
      periodFrom: PERIOD.from,
      periodTo: PERIOD.to,
      openingBalance: BigInt(OPENING),
      closingBalance: BigInt(CLOSING),
      exportedAt: new Date("2026-11-16T10:45:00+07:00"),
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
      bookedAt: new Date("2026-11-02T10:05:22+07:00"),
      bookedDateOnly: false,
      counterpartyAccount: "****2345",
      counterpartyName: "NGUYEN VAN AN",
      raw: expect.objectContaining({ ref: "VTB26110200001" }),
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

    const staged = normalizeStatement(vietinbankParser, parsed, NOW)
    expect(staged).toMatchObject({
      parser: "vietinbank",
      has_stable_row_id: false,
      has_running_balance: true,
      period_from: PERIOD.from,
      period_to: PERIOD.to,
      opening_balance: String(OPENING),
      closing_balance: String(CLOSING),
    })
    expect(staged.rows[0].counterparty_account).toBe("****2345")
    expect(JSON.stringify(staged.rows[0].raw)).not.toContain("109000012345")
  })

  it("supports Ngày GD / Số chứng từ / Ghi nợ / Ghi có / Diễn giải header variant", async () => {
    const parsed = await vietinbankParser.parse(
      statement({
        header: ["Ngày GD", "Số chứng từ", "Ghi nợ", "Ghi có", "Số dư", "Diễn giải"],
        rows: [["02/11/2026", "CT001", null, "2,000,000", "17,000,000", "UNG HO"]],
      })
    )
    expect(parsed.rows).toHaveLength(1)
    expect(parsed.rows[0]).toMatchObject({
      bookedDateOnly: true,
      bookedAt: new Date("2026-11-02T00:00:00+07:00"),
      amount: BigInt(2_000_000),
      balanceAfter: BigInt(17_000_000),
    })
  })

  describe("fail-closed rejections", () => {
    it.each([
      [
        "wrong bank (Sacombank banner)",
        statement({
          top: [
            ["NGÂN HÀNG TMCP SÀI GÒN THƯƠNG TÍN (SACOMBANK)"],
            ["Từ ngày", "01/11/2026", "Đến ngày", "15/11/2026"],
            ["Loại tiền", "VND"],
            ["Số dư đầu kỳ", "15,000,000"],
            ["Số dư cuối kỳ", "17,000,000"],
          ],
        }),
      ],
      ["missing required headers", statement({ header: ["Ngày giao dịch", "Số tiền", "Nội dung giao dịch"] })],
      [
        "non-VND currency (USD)",
        statement({
          top: [
            ["VIETINBANK"],
            ["Từ ngày", "01/11/2026", "Đến ngày", "15/11/2026"],
            ["Loại tiền", "USD"],
            ["Số dư đầu kỳ", "15,000,000"],
            ["Số dư cuối kỳ", "17,000,000"],
          ],
        }),
      ],
      [
        "missing closing balance",
        statement({
          top: [
            ["VIETINBANK"],
            ["Từ ngày", "01/11/2026", "Đến ngày", "15/11/2026"],
            ["Loại tiền", "VND"],
            ["Số dư đầu kỳ", "15,000,000"],
          ],
        }),
      ],
      [
        "closing balance mismatch",
        statement({
          top: [
            ["VIETINBANK"],
            ["Từ ngày", "01/11/2026", "Đến ngày", "15/11/2026"],
            ["Loại tiền", "VND"],
            ["Số dư đầu kỳ", "15,000,000"],
            ["Số dư cuối kỳ", "17,000,001"],
          ],
        }),
      ],
      [
        "ambiguous row order",
        statement({
          top: [
            ["VIETINBANK"],
            ["Từ ngày", "01/11/2026", "Đến ngày", "15/11/2026"],
            ["Loại tiền", "VND"],
            ["Số dư đầu kỳ", "10,000"],
            ["Số dư cuối kỳ", "11,000"],
          ],
          rows: [
            ["1", "02/11/2026", "R1", null, "1,000", "11,000", "A", null, null],
            ["2", "02/11/2026", "R2", "1,000", null, "10,000", "B", null, null],
            ["3", "02/11/2026", "R3", null, "1,000", "11,000", "C", null, null],
          ],
        }),
      ],
      [
        "dates out of order",
        statement({
          top: [
            ["VIETINBANK"],
            ["Từ ngày", "01/11/2026", "Đến ngày", "15/11/2026"],
            ["Loại tiền", "VND"],
            ["Số dư đầu kỳ", "15,000,000"],
            ["Số dư cuối kỳ", "15,600,000"],
          ],
          rows: [
            ["1", "05/11/2026", "R1", null, "100,000", "15,100,000", "A", null, null],
            ["2", "02/11/2026", "R2", null, "200,000", "15,300,000", "B", null, null],
            ["3", "04/11/2026", "R3", null, "300,000", "15,600,000", "C", null, null],
          ],
        }),
      ],
      ["empty file", new Uint8Array()],
    ])("refuses %s with STATEMENT_PARSE_FAILED", async (_, file) => {
      expect((await failure(file)).code).toBe("STATEMENT_PARSE_FAILED")
    })

    it.each<[string, XlsxCell[]]>([
      [
        "broken running balance continuity",
        ["1", "02/11/2026", "R1", null, "2,000,000", "17,100,000", "UNG HO", null, null],
      ],
      [
        "both debit and credit > 0",
        ["1", "02/11/2026", "R1", "100,000", "2,000,000", "16,900,000", "UNG HO", null, null],
      ],
      ["neither debit nor credit", ["1", "02/11/2026", "R1", null, null, "15,000,000", "UNG HO", null, null]],
      ["negative credit amount", ["1", "02/11/2026", "R1", null, "-2,000,000", "13,000,000", "UNG HO", null, null]],
      ["non-zero decimal VND", ["1", "02/11/2026", "R1", null, "2,000,000.50", "17,000,000", "UNG HO", null, null]],
      ["NaN amount", ["1", "02/11/2026", "R1", null, "NaN", "17,000,000", "UNG HO", null, null]],
      ["missing balance", ["1", "02/11/2026", "R1", null, "2,000,000", null, "UNG HO", null, null]],
    ])("refuses %s with STATEMENT_ROW_INVALID at row 1", async (_, row) => {
      const err = await failure(statement({ rows: [row] }))
      expect([err.code, err.row]).toEqual(["STATEMENT_ROW_INVALID", 1])
    })
  })
})
