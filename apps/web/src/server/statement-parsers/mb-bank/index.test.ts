import { describe, expect, it } from "vitest"

import { StatementImportError } from "@/server/channels/statement-import/errors"
import { normalizeStatement } from "@/server/channels/statement-import/normalize"
import { findReferenceCodes } from "@/test/reference-codes"
import { xlsxFile, type XlsxCell } from "@/test/xlsx-file"

import { MB_BANK_BIN, mbBankParser } from "."
import { CLOSING, CODES, OPENING, PERIOD, ROWS, syntheticCsv, syntheticXlsx } from "./fixtures/synthetic"

const NOW = new Date("2026-11-18T03:00:00Z")

async function failure(file: Uint8Array): Promise<StatementImportError> {
  try {
    await mbBankParser.parse(file)
  } catch (err) {
    if (err instanceof StatementImportError) return err
    throw err
  }
  throw new Error("expected mbBankParser to refuse the file")
}

function statement({
  top = [
    ["NGÂN HÀNG TMCP QUÂN ĐỘI (MB BANK)"],
    ["Từ ngày / From date", "01/11/2026", "Đến ngày / To date", "15/11/2026"],
    ["Loại tiền / Currency", "VND"],
    ["Số dư đầu kỳ / Opening balance", "5,000,000"],
    ["Số dư cuối kỳ / Closing balance", "5,500,000"],
  ] as XlsxCell[][],
  header = [
    "STT / No",
    "Ngày giao dịch / Transaction Date",
    "Số bút toán / Ref No",
    "Phát sinh nợ / Debit",
    "Phát sinh có / Credit",
    "Số dư / Balance",
    "Nội dung / Description",
    "Tài khoản đối ứng / Counterparty",
  ] as XlsxCell[],
  rows = [
    ["1", "02/11/2026 08:30:15", "FT001", null, "500,000", "5,500,000", "UNG HO", "0901234567891"],
  ] as XlsxCell[][],
  bottom = [] as XlsxCell[][],
} = {}): Uint8Array {
  return xlsxFile([...top, [], header, ...rows, ...bottom])
}

describe("mbBankParser", () => {
  it("declares honest format metadata and BIN", () => {
    expect(mbBankParser).toMatchObject({
      name: "mb-bank",
      label: "MB Bank (CSV / Excel)",
      bankBins: [MB_BANK_BIN],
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
    const parsed = await mbBankParser.parse(build())
    expect(parsed).toMatchObject({
      coverage: "full",
      periodFrom: PERIOD.from,
      periodTo: PERIOD.to,
      openingBalance: BigInt(OPENING),
      closingBalance: BigInt(CLOSING),
      exportedAt: new Date("2026-11-16T08:30:00+07:00"),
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
      bookedAt: new Date("2026-11-02T08:30:15+07:00"),
      bookedDateOnly: false,
      counterpartyAccount: "****7891",
      raw: expect.objectContaining({ ref: "FT26306100000001" }),
    })
    // Counterparty account number must never leak unmasked in parsed raw cells.
    expect(JSON.stringify(parsed.rows[0].raw)).not.toContain("0901234567891")
    // Date-only row stays bookedDateOnly at Hanoi midnight.
    expect(parsed.rows[5]).toMatchObject({
      bookedDateOnly: true,
      bookedAt: new Date("2026-11-10T00:00:00+07:00"),
      counterpartyAccount: null,
    })
    // Reference codes remain intact for donation matching.
    expect(parsed.rows.map((r) => findReferenceCodes(r.description))).toEqual([
      [CODES.sameBank],
      [CODES.napas],
      [CODES.duplicate],
      [CODES.duplicate],
      [],
      [CODES.diacritics],
    ])

    // Passes full statement-import normalization pipeline.
    const staged = normalizeStatement(mbBankParser, parsed, NOW)
    expect(staged).toMatchObject({
      parser: "mb-bank",
      has_stable_row_id: false,
      has_running_balance: true,
      period_from: PERIOD.from,
      period_to: PERIOD.to,
      opening_balance: String(OPENING),
      closing_balance: String(CLOSING),
    })
    expect(staged.rows[0].counterparty_account).toBe("****7891")
    expect(JSON.stringify(staged.rows[0].raw)).not.toContain("0901234567891")
  })

  it("handles two-row split period headers and ends_early coverage", async () => {
    const parsed = await mbBankParser.parse(
      statement({
        top: [
          ["NGÂN HÀNG TMCP QUÂN ĐỘI"],
          ["Từ ngày", "18/11/2026"],
          ["Đến ngày", "18/11/2026 09:30"],
          ["Loại tiền", "VND"],
          ["Số dư đầu kỳ", "5,000,000"],
          ["Số dư cuối kỳ", "5,500,000"],
        ],
        rows: [["1", "18/11/2026 08:30:00", "FT001", null, "500,000", "5,500,000", "UNG HO", null]],
      })
    )
    expect(parsed.coverage).toBe("ends_early")
    expect(normalizeStatement(mbBankParser, parsed, NOW).period_to).toBe("2026-11-18")
  })

  describe("fail-closed rejections", () => {
    it.each([
      [
        "wrong bank (Vietcombank banner)",
        statement({
          top: [
            ["NGÂN HÀNG TMCP NGOẠI THƯƠNG VIỆT NAM (VIETCOMBANK)"],
            ["Từ ngày", "01/11/2026", "Đến ngày", "15/11/2026"],
            ["Loại tiền", "VND"],
            ["Số dư đầu kỳ", "5,000,000"],
            ["Số dư cuối kỳ", "5,500,000"],
          ],
        }),
      ],
      ["missing required headers", statement({ header: ["Ngày giao dịch", "Nội dung", "Số tiền", "Số dư"] })],
      [
        "non-VND currency (USD)",
        statement({
          top: [
            ["NGÂN HÀNG TMCP QUÂN ĐỘI"],
            ["Từ ngày", "01/11/2026", "Đến ngày", "15/11/2026"],
            ["Loại tiền", "USD"],
            ["Số dư đầu kỳ", "5,000,000"],
            ["Số dư cuối kỳ", "5,500,000"],
          ],
        }),
      ],
      [
        "missing opening balance",
        statement({
          top: [
            ["NGÂN HÀNG TMCP QUÂN ĐỘI"],
            ["Từ ngày", "01/11/2026", "Đến ngày", "15/11/2026"],
            ["Loại tiền", "VND"],
            ["Số dư cuối kỳ", "5,500,000"],
          ],
        }),
      ],
      [
        "closing balance mismatch",
        statement({
          top: [
            ["NGÂN HÀNG TMCP QUÂN ĐỘI"],
            ["Từ ngày", "01/11/2026", "Đến ngày", "15/11/2026"],
            ["Loại tiền", "VND"],
            ["Số dư đầu kỳ", "5,000,000"],
            ["Số dư cuối kỳ", "5,500,001"],
          ],
        }),
      ],
      [
        "dates out of order",
        statement({
          top: [
            ["NGÂN HÀNG TMCP QUÂN ĐỘI"],
            ["Từ ngày", "01/11/2026", "Đến ngày", "15/11/2026"],
            ["Loại tiền", "VND"],
            ["Số dư đầu kỳ", "5,000,000"],
            ["Số dư cuối kỳ", "5,600,000"],
          ],
          rows: [
            ["1", "05/11/2026", "FT1", null, "100,000", "5,100,000", "A", null],
            ["2", "02/11/2026", "FT2", null, "200,000", "5,300,000", "B", null],
            ["3", "04/11/2026", "FT3", null, "300,000", "5,600,000", "C", null],
          ],
        }),
      ],
      ["empty file", new Uint8Array()],
      [
        "invalid date after good row",
        statement({
          rows: [
            ["1", "02/11/2026", "FT1", null, "500,000", "5,500,000", "A", null],
            ["2", "31/02/2026", "FT2", null, "100,000", "5,600,000", "B", null],
          ],
        }),
      ],
    ])("refuses %s with STATEMENT_PARSE_FAILED", async (_, file) => {
      expect((await failure(file)).code).toBe("STATEMENT_PARSE_FAILED")
    })

    it.each<[string, XlsxCell[]]>([
      ["broken running balance continuity", ["1", "02/11/2026", "FT1", null, "500,000", "5,600,000", "UNG HO", null]],
      ["both debit and credit > 0", ["1", "02/11/2026", "FT1", "100,000", "500,000", "5,400,000", "UNG HO", null]],
      ["neither debit nor credit", ["1", "02/11/2026", "FT1", null, null, "5,000,000", "UNG HO", null]],
      ["zero transaction amount", ["1", "02/11/2026", "FT1", "0", "0", "5,000,000", "UNG HO", null]],
      ["negative credit amount", ["1", "02/11/2026", "FT1", null, "-500,000", "4,500,000", "UNG HO", null]],
      ["negative debit amount", ["1", "02/11/2026", "FT1", "-500,000", null, "4,500,000", "UNG HO", null]],
      ["non-zero decimal VND", ["1", "02/11/2026", "FT1", null, "500,000.50", "5,500,000", "UNG HO", null]],
      ["NaN amount", ["1", "02/11/2026", "FT1", null, "NaN", "5,500,000", "UNG HO", null]],
      ["missing balance", ["1", "02/11/2026", "FT1", null, "500,000", null, "UNG HO", null]],
    ])("refuses %s with STATEMENT_ROW_INVALID at row 1", async (_, row) => {
      const err = await failure(statement({ rows: [row] }))
      expect([err.code, err.row]).toEqual(["STATEMENT_ROW_INVALID", 1])
    })

    it("never leaks file contents in error messages", async () => {
      const err = await failure(
        statement({
          rows: [["1", "02/11/2026", "FT1", null, "NaN", "5,500,000", "NGUYEN VAN SECRET 0987654321", "0987654321"]],
        })
      )
      expect(`${err.message} ${err.code}`).not.toMatch(/SECRET|0987654321/)
    })
  })
})
