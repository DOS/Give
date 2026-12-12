import { describe, expect, it } from "vitest"

import { StatementImportError } from "@/server/channels/statement-import/errors"
import { normalizeStatement } from "@/server/channels/statement-import/normalize"
import { findReferenceCodes } from "@/test/reference-codes"
import { xlsxFile, type XlsxCell } from "@/test/xlsx-file"

import { TPBANK_BIN, tpbankParser } from "."
import { CLOSING, CODES, OPENING, PERIOD, ROWS, syntheticCsv, syntheticXlsx } from "./fixtures/synthetic"

const NOW = new Date("2026-11-18T03:00:00Z")

async function failure(file: Uint8Array): Promise<StatementImportError> {
  try {
    await tpbankParser.parse(file)
  } catch (err) {
    if (err instanceof StatementImportError) return err
    throw err
  }
  throw new Error("expected tpbankParser to refuse the file")
}

function statement({
  top = [
    ["NGÂN HÀNG TMCP TIÊN PHONG (TPBANK)"],
    ["Từ ngày / From date", "01/11/2026", "Đến ngày / To date", "15/11/2026"],
    ["Loại tiền / Currency", "VND"],
    ["Số dư đầu kỳ / Opening balance", "6,500,000"],
    ["Số dư cuối kỳ / Closing balance", "7,250,000"],
  ] as XlsxCell[][],
  header = [
    "STT",
    "Ngày giao dịch / Transaction Date",
    "Mã giao dịch / Transaction ID",
    "Ghi nợ / Debit",
    "Ghi có / Credit",
    "Số dư / Balance",
    "Nội dung / Description",
    "Tài khoản đối ứng / Counterparty Account",
  ] as XlsxCell[],
  rows = [
    [
      "1",
      "02/11/2026 08:40:10",
      "TPB261102000101",
      null,
      "750,000",
      "7,250,000",
      "UNG HO tu 000012345678",
      "000012345678",
    ],
  ] as XlsxCell[][],
} = {}): Uint8Array {
  return xlsxFile([...top, [], header, ...rows])
}

describe("tpbankParser", () => {
  it("declares honest format metadata and BIN", () => {
    expect(tpbankParser).toMatchObject({
      name: "tpbank",
      label: "TPBank (CSV / Excel)",
      bankBins: [TPBANK_BIN],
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
    const parsed = await tpbankParser.parse(build())
    expect(parsed).toMatchObject({
      coverage: "full",
      periodFrom: PERIOD.from,
      periodTo: PERIOD.to,
      openingBalance: BigInt(OPENING),
      closingBalance: BigInt(CLOSING),
      exportedAt: new Date("2026-11-16T11:00:00+07:00"),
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
      bookedAt: new Date("2026-11-02T08:40:10+07:00"),
      bookedDateOnly: false,
      counterpartyAccount: "****5678",
      raw: expect.objectContaining({ ref: "TPB261102000101" }),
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

    const staged = normalizeStatement(tpbankParser, parsed, NOW)
    expect(staged).toMatchObject({
      parser: "tpbank",
      has_stable_row_id: false,
      has_running_balance: true,
      period_from: PERIOD.from,
      period_to: PERIOD.to,
      opening_balance: String(OPENING),
      closing_balance: String(CLOSING),
    })
    expect(staged.rows[0].counterparty_account).toBe("****5678")
    expect(JSON.stringify(staged.rows[0].raw)).not.toContain("000012345678")
  })

  it("supports Thời gian / Số bút toán / Diễn giải header variant", async () => {
    const parsed = await tpbankParser.parse(
      statement({
        header: ["STT", "Thời gian", "Số bút toán", "Debit", "Credit", "Balance", "Diễn giải"],
        rows: [["1", "02/11/2026 08:40:10", "BT001", null, "750,000", "7,250,000", "UNG HO"]],
      })
    )
    expect(parsed.rows).toHaveLength(1)
    expect(parsed.rows[0]).toMatchObject({
      bookedDateOnly: false,
      bookedAt: new Date("2026-11-02T08:40:10+07:00"),
      amount: BigInt(750_000),
      balanceAfter: BigInt(7_250_000),
    })
  })

  describe("fail-closed rejections", () => {
    it.each([
      [
        "wrong bank (VPBank banner)",
        statement({
          top: [
            ["NGÂN HÀNG TMCP VIỆT NAM THỊNH VƯỢNG (VPBANK)"],
            ["Từ ngày", "01/11/2026", "Đến ngày", "15/11/2026"],
            ["Loại tiền", "VND"],
            ["Số dư đầu kỳ", "6,500,000"],
            ["Số dư cuối kỳ", "7,250,000"],
          ],
        }),
      ],
      ["missing required headers", statement({ header: ["STT", "Thời gian", "Số tiền", "Nội dung"] })],
      [
        "non-VND currency (USD)",
        statement({
          top: [
            ["TPBANK"],
            ["Từ ngày", "01/11/2026", "Đến ngày", "15/11/2026"],
            ["Loại tiền", "USD"],
            ["Số dư đầu kỳ", "6,500,000"],
            ["Số dư cuối kỳ", "7,250,000"],
          ],
        }),
      ],
      [
        "missing opening balance",
        statement({
          top: [
            ["TPBANK"],
            ["Từ ngày", "01/11/2026", "Đến ngày", "15/11/2026"],
            ["Loại tiền", "VND"],
            ["Số dư cuối kỳ", "7,250,000"],
          ],
        }),
      ],
      [
        "closing balance mismatch",
        statement({
          top: [
            ["TPBANK"],
            ["Từ ngày", "01/11/2026", "Đến ngày", "15/11/2026"],
            ["Loại tiền", "VND"],
            ["Số dư đầu kỳ", "6,500,000"],
            ["Số dư cuối kỳ", "7,250,001"],
          ],
        }),
      ],
      [
        "ambiguous row order",
        statement({
          top: [
            ["TPBANK"],
            ["Từ ngày", "01/11/2026", "Đến ngày", "15/11/2026"],
            ["Loại tiền", "VND"],
            ["Số dư đầu kỳ", "10,000"],
            ["Số dư cuối kỳ", "11,000"],
          ],
          rows: [
            ["1", "02/11/2026", "R1", null, "1,000", "11,000", "A", null],
            ["2", "02/11/2026", "R2", "1,000", null, "10,000", "B", null],
            ["3", "02/11/2026", "R3", null, "1,000", "11,000", "C", null],
          ],
        }),
      ],
      [
        "dates out of order",
        statement({
          top: [
            ["TPBANK"],
            ["Từ ngày", "01/11/2026", "Đến ngày", "15/11/2026"],
            ["Loại tiền", "VND"],
            ["Số dư đầu kỳ", "6,500,000"],
            ["Số dư cuối kỳ", "7,100,000"],
          ],
          rows: [
            ["1", "05/11/2026", "R1", null, "100,000", "6,600,000", "A", null],
            ["2", "02/11/2026", "R2", null, "200,000", "6,800,000", "B", null],
            ["3", "04/11/2026", "R3", null, "300,000", "7,100,000", "C", null],
          ],
        }),
      ],
      ["empty file", new Uint8Array()],
    ])("refuses %s with STATEMENT_PARSE_FAILED", async (_, file) => {
      expect((await failure(file)).code).toBe("STATEMENT_PARSE_FAILED")
    })

    it.each<[string, XlsxCell[]]>([
      ["broken running balance continuity", ["1", "02/11/2026", "R1", null, "750,000", "7,260,000", "UNG HO", null]],
      ["both debit and credit > 0", ["1", "02/11/2026", "R1", "50,000", "750,000", "7,200,000", "UNG HO", null]],
      ["neither debit nor credit", ["1", "02/11/2026", "R1", null, null, "6,500,000", "UNG HO", null]],
      ["negative credit amount", ["1", "02/11/2026", "R1", null, "-750,000", "5,750,000", "UNG HO", null]],
      ["non-zero decimal VND", ["1", "02/11/2026", "R1", null, "750,000.25", "7,250,000", "UNG HO", null]],
      ["NaN amount", ["1", "02/11/2026", "R1", null, "NaN", "7,250,000", "UNG HO", null]],
      ["missing balance", ["1", "02/11/2026", "R1", null, "750,000", null, "UNG HO", null]],
    ])("refuses %s with STATEMENT_ROW_INVALID at row 1", async (_, row) => {
      const err = await failure(statement({ rows: [row] }))
      expect([err.code, err.row]).toEqual(["STATEMENT_ROW_INVALID", 1])
    })
  })
})
