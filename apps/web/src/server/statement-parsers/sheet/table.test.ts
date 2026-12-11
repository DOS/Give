import { describe, expect, it } from "vitest"

import { normalizeStatement } from "@/server/channels/statement-import/normalize"
import { xlsxFile, type XlsxCell } from "@/test/xlsx-file"

import { mbBankParser } from "../mb-bank"
import { vietcombankParser } from "../vietcombank"
import { maskCounterpartyAccount } from "./table"

const NOW = new Date("2026-11-18T03:00:00Z")

describe("shared statement table safety invariants", () => {
  it("masks counterparty accounts identically to give.mask_account", () => {
    expect(maskCounterpartyAccount("0123456789")).toBe("****6789")
    expect(maskCounterpartyAccount("  9704 3612 3456  ")).toBe("****3456")
    expect(maskCounterpartyAccount("2026")).toBe("****2026")
    expect(maskCounterpartyAccount("****6789")).toBe("****6789")
    expect(maskCounterpartyAccount("   ")).toBeNull()
    expect(maskCounterpartyAccount(null)).toBeNull()
  })

  it("does not confuse plain ASCII 'No' serial header with Vietnamese 'Nợ' debit", async () => {
    const file = xlsxFile([
      ["NGÂN HÀNG TMCP QUÂN ĐỘI"],
      ["Từ ngày", "01/11/2026", "Đến ngày", "15/11/2026"],
      ["Loại tiền", "VND"],
      ["Số dư đầu kỳ", "1,000,000"],
      ["Số dư cuối kỳ", "1,500,000"],
      [],
      ["No", "Ngày giao dịch", "Nợ", "Có", "Số dư", "Nội dung"],
      ["1", "02/11/2026", null, "500,000", "1,500,000", "UNG HO"],
    ])
    const parsed = await mbBankParser.parse(file)
    expect(parsed.rows).toHaveLength(1)
    expect(parsed.rows[0]).toMatchObject({
      direction: "in",
      amount: BigInt(500_000),
      balanceAfter: BigInt(1_500_000),
    })
  })

  it("refuses files where VND only appears in a customer account name", async () => {
    const file = xlsxFile([
      ["NGÂN HÀNG TMCP QUÂN ĐỘI"],
      ["Tên tài khoản", "CONG TY TNHH VND"],
      ["Từ ngày", "01/11/2026", "Đến ngày", "15/11/2026"],
      ["Số dư đầu kỳ", "1,000,000"],
      ["Số dư cuối kỳ", "1,500,000"],
      [],
      ["Ngày giao dịch", "Phát sinh nợ", "Phát sinh có", "Số dư", "Nội dung"],
      ["02/11/2026", null, "500,000", "1,500,000", "UNG HO"],
    ])
    await expect(mbBankParser.parse(file)).rejects.toThrow("STATEMENT_PARSE_FAILED")
  })

  it("refuses ambiguous row ordering when both directions satisfy running balance", async () => {
    const file = xlsxFile([
      ["NGÂN HÀNG TMCP QUÂN ĐỘI"],
      ["Từ ngày", "01/11/2026", "Đến ngày", "15/11/2026"],
      ["Loại tiền", "VND"],
      ["Số dư đầu kỳ", "10,000"],
      ["Số dư cuối kỳ", "11,000"],
      [],
      ["Ngày giao dịch", "Phát sinh nợ", "Phát sinh có", "Số dư", "Nội dung"],
      ["02/11/2026", null, "1,000", "11,000", "UNG HO A"],
      ["02/11/2026", "1,000", null, "10,000", "HOAN TIEN"],
      ["02/11/2026", null, "1,000", "11,000", "UNG HO B"],
    ])
    await expect(mbBankParser.parse(file)).rejects.toThrow("STATEMENT_PARSE_FAILED")
  })

  it("refuses trailing transaction rows hidden after a footer line", async () => {
    const file = xlsxFile([
      ["NGÂN HÀNG TMCP QUÂN ĐỘI"],
      ["Từ ngày", "01/11/2026", "Đến ngày", "15/11/2026"],
      ["Loại tiền", "VND"],
      ["Số dư đầu kỳ", "10,000"],
      ["Số dư cuối kỳ", "11,000"],
      [],
      ["Ngày giao dịch", "Phát sinh nợ", "Phát sinh có", "Số dư", "Nội dung"],
      ["02/11/2026", null, "1,000", "11,000", "UNG HO A"],
      ["Tổng cộng", null, "1,000", null, null],
      ["03/11/2026", null, "2,000", "13,000", "HIDDEN ROW"],
    ])
    await expect(mbBankParser.parse(file)).rejects.toThrow("STATEMENT_PARSE_FAILED")
  })

  it("excludes unrecognised columns from raw cells and scrubs counterparty account everywhere in raw", async () => {
    const file = xlsxFile([
      ["NGÂN HÀNG TMCP QUÂN ĐỘI"],
      ["Từ ngày", "01/11/2026", "Đến ngày", "15/11/2026"],
      ["Loại tiền", "VND"],
      ["Số dư đầu kỳ", "10,000"],
      ["Số dư cuối kỳ", "11,000"],
      [],
      ["Ngày giao dịch", "Phát sinh nợ", "Phát sinh có", "Số dư", "Nội dung", "Tài khoản đối ứng", "Cột bí mật"],
      [
        "02/11/2026",
        null,
        "1,000",
        "11,000",
        "CT tu 0987654321001 NGUYEN A",
        "0987654321001",
        "SECRET_UNRECOGNISED_99999",
      ],
    ])
    const parsed = await mbBankParser.parse(file)
    expect(parsed.rows[0].counterpartyAccount).toBe("****1001")
    expect(parsed.rows[0].description).toBe("CT tu 0987654321001 NGUYEN A")
    expect(JSON.stringify(parsed.rows[0].raw)).not.toContain("0987654321001")
    expect(JSON.stringify(parsed.rows[0].raw)).not.toContain("SECRET_UNRECOGNISED_99999")
  })

  it("flags partial coverage and unplaced times honestly so normalizeStatement refuses them", async () => {
    const make = (top: XlsxCell[][]) =>
      xlsxFile([
        ...top,
        [],
        ["Ngày giao dịch", "Phát sinh nợ", "Phát sinh có", "Số dư", "Nội dung"],
        ["02/11/2026", null, "1,000", "11,000", "UNG HO"],
      ])

    const noPeriod = await mbBankParser.parse(
      make([["NGÂN HÀNG TMCP QUÂN ĐỘI"], ["Loại tiền", "VND"], ["Số dư đầu kỳ", "10,000"], ["Số dư cuối kỳ", "11,000"]])
    )
    expect([noPeriod.coverage, noPeriod.coverageDetail]).toEqual(["partial", undefined])
    expect(() => normalizeStatement(mbBankParser, noPeriod, NOW)).toThrow("STATEMENT_PARTIAL_EXPORT")

    const unplaced = await mbBankParser.parse(
      make([
        ["NGÂN HÀNG TMCP QUÂN ĐỘI"],
        ["Từ ngày", "01/11/2026", "Đến ngày", "15/11/2026"],
        ["Khung giờ", "08:00 - 14:30"],
        ["Loại tiền", "VND"],
        ["Số dư đầu kỳ", "10,000"],
        ["Số dư cuối kỳ", "11,000"],
      ])
    )
    expect([unplaced.coverage, unplaced.coverageDetail]).toEqual(["partial", "unplaced_time"])
    expect(() => normalizeStatement(mbBankParser, unplaced, NOW)).toThrow("STATEMENT_COVERAGE_UNCLEAR")
  })

  it("supports negative overdraft running balances while refusing negative transaction amounts", async () => {
    const file = xlsxFile([
      ["NGÂN HÀNG TMCP QUÂN ĐỘI"],
      ["Từ ngày", "01/11/2026", "Đến ngày", "15/11/2026"],
      ["Loại tiền", "VND"],
      ["Số dư đầu kỳ", "10,000"],
      ["Số dư cuối kỳ", "-5,000"],
      [],
      ["Ngày giao dịch", "Phát sinh nợ", "Phát sinh có", "Số dư", "Nội dung"],
      ["02/11/2026", "15,000", null, "-5,000", "THAU CHI"],
    ])
    const parsed = await mbBankParser.parse(file)
    expect(parsed.rows[0]).toMatchObject({
      direction: "out",
      amount: BigInt(15_000),
      balanceAfter: BigInt(-5_000),
    })
  })

  it("verifies consecutive row-to-row balance continuity on Vietcombank even without header balances", async () => {
    const broken = xlsxFile([
      ["VIETCOMBANK"],
      ["Từ ngày", "01/11/2026", "Đến ngày", "15/11/2026"],
      ["Loại tiền", "VND"],
      [],
      ["Ngày GD", "Số CT", "Phát sinh nợ", "Phát sinh có", "Số dư", "Nội dung chi tiết"],
      ["02/11/2026", "5078.1", null, "100,000", "1,100,000", "A"],
      ["03/11/2026", "5078.2", null, "200,000", "1,500,000", "B"],
    ])
    await expect(vietcombankParser.parse(broken)).rejects.toMatchObject({
      code: "STATEMENT_ROW_INVALID",
      row: 2,
    })
  })
})
