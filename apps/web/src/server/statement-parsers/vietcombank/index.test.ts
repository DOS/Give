import { describe, expect, it } from "vitest"

import { StatementImportError } from "@/server/channels/statement-import/errors"
import { normalizeStatement } from "@/server/channels/statement-import/normalize"
import { findReferenceCodes } from "@/test/reference-codes"
import { xlsxFile, type XlsxCell } from "@/test/xlsx-file"

import { VIETCOMBANK_BIN, vietcombankParser } from "."
import { CLOSING, CODES, OPENING, PERIOD, ROWS, syntheticCsv, syntheticXlsx } from "./fixtures/synthetic"

const NOW = new Date("2026-11-18T03:00:00Z")

async function failure(file: Uint8Array): Promise<StatementImportError> {
  try {
    await vietcombankParser.parse(file)
  } catch (err) {
    if (err instanceof StatementImportError) return err
    throw err
  }
  throw new Error("expected vietcombankParser to refuse the file")
}

function statement({
  top = [
    ["NGÂN HÀNG TMCP NGOẠI THƯƠNG VIỆT NAM (VIETCOMBANK)"],
    ["Từ ngày / From Date", "01/11/2026", "Đến ngày / To Date", "15/11/2026"],
    ["Loại tiền / Currency", "VND"],
    ["Số dư đầu kỳ / Opening Balance", "20,000,000"],
    ["Số dư cuối kỳ / Closing Balance", "20,500,000"],
  ] as XlsxCell[][],
  header = [
    "Ngày GD / TNX Date",
    "Số CT / Doc No",
    "Phát sinh nợ / Debit",
    "Phát sinh có / Credit",
    "Số dư / Balance",
    "Nội dung chi tiết / Transactions in detail",
    "Tài khoản đối ứng / Counterparty Account",
  ] as XlsxCell[],
  rows = [["02/11/2026", "5078.45892", null, "500,000", "20,500,000", "UNG HO", "0011000012345"]] as XlsxCell[][],
} = {}): Uint8Array {
  return xlsxFile([...top, [], header, ...rows])
}

describe("vietcombankParser", () => {
  it("declares honest format metadata and BIN", () => {
    expect(vietcombankParser).toMatchObject({
      name: "vietcombank",
      label: "Vietcombank (CSV / Excel)",
      bankBins: [VIETCOMBANK_BIN],
      hasStableRowId: true,
      hasRunningBalance: false,
    })
  })

  it.each([
    [
      "UTF-8 CSV without balance column (oldest-first)",
      () => syntheticCsv({ bom: false, reversed: false, includeBalance: false }),
      false,
    ],
    [
      "UTF-8 BOM CSV without balance column (newest-first)",
      () => syntheticCsv({ bom: true, reversed: true, includeBalance: false }),
      false,
    ],
    [
      "UTF-8 BOM CSV with optional balance column (newest-first)",
      () => syntheticCsv({ bom: true, reversed: true, includeBalance: true }),
      true,
    ],
    [
      "XLSX with optional balance column (newest-first)",
      () => syntheticXlsx({ reversed: true, includeBalance: true }),
      true,
    ],
    [
      "XLSX without balance column (oldest-first)",
      () => syntheticXlsx({ reversed: false, includeBalance: false }),
      false,
    ],
  ])("parses %s accurately and normalizes oldest-first", async (_, build, hasBalance) => {
    const parsed = await vietcombankParser.parse(build())
    expect(parsed).toMatchObject({
      coverage: "full",
      periodFrom: PERIOD.from,
      periodTo: PERIOD.to,
      openingBalance: BigInt(OPENING),
      closingBalance: BigInt(CLOSING),
      exportedAt: new Date("2026-11-16T09:00:00+07:00"),
    })
    expect(parsed.rows).toHaveLength(ROWS.length)
    expect(parsed.rows.map((r) => [r.providerTxId, r.direction, r.amount, r.balanceAfter])).toEqual(
      ROWS.map((row) => [
        row.docNo,
        row.credit === undefined ? "out" : "in",
        BigInt(row.credit ?? row.debit ?? 0),
        hasBalance ? BigInt(row.balance) : null,
      ])
    )
    expect(parsed.rows[0]).toMatchObject({
      asset: "VND",
      bookedAt: new Date("2026-11-02T00:00:00+07:00"),
      bookedDateOnly: true,
      counterpartyAccount: "****2345",
    })
    expect(JSON.stringify(parsed.rows[0].raw)).not.toContain("0011000012345")
    expect(parsed.rows[1]).toMatchObject({
      bookedAt: new Date("2026-11-03T10:15:30+07:00"),
      bookedDateOnly: false,
      counterpartyAccount: "****8765",
    })
    expect(parsed.rows.map((r) => findReferenceCodes(r.description))).toEqual([
      [CODES.sameBank],
      [CODES.napas],
      [CODES.duplicate],
      [CODES.duplicate],
      [],
    ])

    const staged = normalizeStatement(vietcombankParser, parsed, NOW)
    expect(staged).toMatchObject({
      parser: "vietcombank",
      has_stable_row_id: true,
      has_running_balance: false,
      period_from: PERIOD.from,
      period_to: PERIOD.to,
    })
    expect(staged.rows[0].provider_tx_id).toBe("5078.45892")
    expect(staged.rows[0].counterparty_account).toBe("****2345")
    expect(JSON.stringify(staged.rows[0].raw)).not.toContain("0011000012345")
  })

  it("never fabricates opening or closing balance when absent from a no-balance statement", async () => {
    const parsed = await vietcombankParser.parse(syntheticCsv({ includeBalance: false, includeHeaderBalances: false }))
    expect(parsed.openingBalance).toBeNull()
    expect(parsed.closingBalance).toBeNull()
    expect(parsed.rows.every((r) => r.balanceAfter === null)).toBe(true)
    const staged = normalizeStatement(vietcombankParser, parsed, NOW)
    expect(staged.opening_balance).toBeNull()
    expect(staged.closing_balance).toBeNull()
  })

  describe("fail-closed rejections", () => {
    it.each([
      [
        "wrong bank (MB Bank banner)",
        statement({
          top: [
            ["NGÂN HÀNG TMCP QUÂN ĐỘI (MB BANK)"],
            ["Từ ngày / From Date", "01/11/2026", "Đến ngày / To Date", "15/11/2026"],
            ["Loại tiền / Currency", "VND"],
            ["Số dư đầu kỳ", "20,000,000"],
            ["Số dư cuối kỳ", "20,500,000"],
          ],
        }),
      ],
      [
        "missing required Số CT / Doc No column",
        statement({
          header: ["Ngày GD / TNX Date", "Phát sinh nợ / Debit", "Phát sinh có / Credit", "Nội dung chi tiết"],
          rows: [["02/11/2026", null, "500,000", "UNG HO"]],
        }),
      ],
      [
        "non-VND currency (EUR)",
        statement({
          top: [["VIETCOMBANK"], ["Từ ngày", "01/11/2026", "Đến ngày", "15/11/2026"], ["Loại tiền", "EUR"]],
        }),
      ],
      [
        "opening + transactions != closing when balance column is absent",
        statement({
          header: [
            "Ngày GD / TNX Date",
            "Số CT / Doc No",
            "Phát sinh nợ / Debit",
            "Phát sinh có / Credit",
            "Nội dung chi tiết",
          ],
          rows: [["02/11/2026", "5078.1", null, "499,999", "UNG HO"]],
        }),
      ],
      [
        "dates out of order without balance column",
        statement({
          top: [["VIETCOMBANK"], ["Từ ngày", "01/11/2026", "Đến ngày", "15/11/2026"], ["Loại tiền", "VND"]],
          header: ["Ngày GD", "Số CT", "Phát sinh nợ", "Phát sinh có", "Nội dung chi tiết"],
          rows: [
            ["05/11/2026", "5078.1", null, "100,000", "A"],
            ["02/11/2026", "5078.2", null, "200,000", "B"],
            ["04/11/2026", "5078.3", null, "300,000", "C"],
          ],
        }),
      ],
      ["empty file", new Uint8Array()],
    ])("refuses %s with STATEMENT_PARSE_FAILED", async (_, file) => {
      expect((await failure(file)).code).toBe("STATEMENT_PARSE_FAILED")
    })

    it.each<[string, XlsxCell[][], number]>([
      ["missing providerTxId (blank Số CT)", [["02/11/2026", "", null, "500,000", "20,500,000", "UNG HO", null]], 1],
      [
        "duplicate providerTxId",
        [
          ["02/11/2026", "5078.100", null, "200,000", "20,200,000", "UNG HO 1", null],
          ["03/11/2026", "5078.100", null, "300,000", "20,500,000", "UNG HO 2", null],
        ],
        2,
      ],
      ["made-up stmt: prefix id", [["02/11/2026", "stmt:fake-1", null, "500,000", "20,500,000", "UNG HO", null]], 1],
      [
        "broken running balance continuity when optional balance column exists",
        [["02/11/2026", "5078.100", null, "500,000", "20,999,999", "UNG HO", null]],
        1,
      ],
      [
        "both debit and credit > 0",
        [["02/11/2026", "5078.100", "100,000", "500,000", "20,400,000", "UNG HO", null]],
        1,
      ],
      ["neither debit nor credit", [["02/11/2026", "5078.100", null, null, "20,000,000", "UNG HO", null]], 1],
      ["non-zero decimal VND", [["02/11/2026", "5078.100", null, "500,000.25", "20,500,000", "UNG HO", null]], 1],
      ["negative amount", [["02/11/2026", "5078.100", "-500,000", null, "19,500,000", "CHI", null]], 1],
    ])("refuses %s with STATEMENT_ROW_INVALID at row %i", async (_, rows, expectedRow) => {
      const err = await failure(statement({ rows }))
      expect([err.code, err.row]).toEqual(["STATEMENT_ROW_INVALID", expectedRow])
    })
  })
})
