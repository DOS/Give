import { describe, expect, it } from "vitest"

import { referenceCode as serverMirrorRefCode } from "@/test/reference-codes"

import { detectBankLayout } from "./bank-detector"
import { parseCsvText } from "./csv-parser"
import {
  extractGvCodes,
  isValidReferenceCode,
  makeReferenceCode,
  parseStatementVnd,
  reconcileStatementGrid,
} from "./reconciliation-matcher"

describe("statement-checker reconciliation-matcher", () => {
  it("matches Give's exact mod-31 Crockford Base32 checksum algorithm", () => {
    for (const body of ["7K2M9Q", "4P8N3R", "9W5T6X", "222222", "ZZZZZZ"]) {
      const code = makeReferenceCode(body)
      expect(code).toBe(serverMirrorRefCode(body))
      expect(isValidReferenceCode(code)).toBe(true)
    }

    const valid = makeReferenceCode("7K2M9Q")
    const corrupted = valid.slice(0, 8) + (valid[8] === "A" ? "B" : "A")
    expect(isValidReferenceCode(corrupted)).toBe(false)
  })

  it("extracts checksum GV codes (even with spaces/dots) and illustrative GV-DEMO codes", () => {
    const valid = makeReferenceCode("7K2M9Q")
    const spaced = `${valid.slice(0, 2)} ${valid.slice(2, 6)}.${valid.slice(6)}`

    expect(extractGvCodes(`MBVCB.12345. ${spaced} UNG HO`)).toEqual({
      codes: [valid],
      primaryCode: valid,
      kind: "checksum",
    })

    expect(extractGvCodes("GV-DEMO-204 LE THI THU HA")).toEqual({
      codes: ["GV-DEMO-204"],
      primaryCode: "GV-DEMO-204",
      kind: "demo",
    })

    // Corrupted checksum is NOT accepted as matched
    const corrupted = valid.slice(0, 8) + (valid[8] === "A" ? "B" : "A")
    expect(extractGvCodes(`${corrupted} UNG HO`)).toEqual({
      codes: [],
      primaryCode: null,
      kind: null,
    })

    // PII-bearing or glued GV-DEMO-* strings are NEVER extracted into row.gvCodes / primaryGvCode (DOS/Give#818)
    for (const leakedMemo of [
      "GV-DEMO-0912345678",
      "-GV-DEMO-0912345678",
      "HÀGV-DEMO-0912345678",
      "ABCGV-DEMO-0912345678",
      "123GV-DEMO-0912345678",
      "-GV-DEMO-204",
      "HÀGV-DEMO-204",
      "ABCGV-DEMO-204",
      "GV-DEMO-TK123456",
      "GV-DEMO-1STK12345678",
      "GV-DEMO-ATK190345678",
      "GV-DEMO-1DT09123456",
      "GV-DEMO-ABC0912345678",
      "GV-DEMO-12340912345678",
      "GV-DEMO-010912345678",
      "GV-DEMO-001203045678",
      "GV-DEMO-19038844551234",
    ]) {
      expect(extractGvCodes(leakedMemo)).toEqual({
        codes: [],
        primaryCode: null,
        kind: null,
      })
    }
  })

  it("parses Vietnamese/English integer VND safely and rejects ambiguous decimals", () => {
    expect(parseStatementVnd("1.500.000")).toBe(1_500_000)
    expect(parseStatementVnd("1.500.000,00")).toBe(1_500_000)
    expect(parseStatementVnd("1,500,000")).toBe(1_500_000)
    expect(parseStatementVnd("1,500,000.00 VND")).toBe(1_500_000)
    expect(parseStatementVnd("(500,000)")).toBe(-500_000)
    expect(parseStatementVnd("-250.000 ₫")).toBe(-250_000)
    expect(parseStatementVnd(500_000)).toBe(500_000)
    expect(parseStatementVnd("-")).toBeNull()
    expect(parseStatementVnd("")).toBeNull()
    expect(parseStatementVnd("1,5")).toBeNull()
    expect(parseStatementVnd(123.45)).toBeNull()
  })

  it("verifies running-balance continuity for both oldest-first and newest-first exports and catches discrepancies", () => {
    const valid = makeReferenceCode("7K2M9Q")

    // Oldest-first continuous
    const oldestFirst = parseCsvText(
      [
        "Ngày GD,Ghi nợ,Ghi có,Số dư,Nội dung",
        `01/11/2026,0,2.000.000,12.000.000,${valid} UNG HO 1`,
        "02/11/2026,0,3.000.000,15.000.000,UNG HO KHONG MA",
        "03/11/2026,5.000.000,0,10.000.000,CHI GIAI NGAN",
      ].join("\n")
    )
    const oldestResult = reconcileStatementGrid(oldestFirst.rows, detectBankLayout(oldestFirst.rows))
    expect(oldestResult.summary.balanceStatus).toBe("continuous")
    expect(oldestResult.summary.balanceOrder).toBe("oldest_first")
    expect(oldestResult.summary.matchedGvCount).toBe(1)
    expect(oldestResult.summary.unmatchedInboundCount).toBe(1)
    expect(oldestResult.summary.outboundCount).toBe(1)
    expect(oldestResult.summary.totalInboundVnd).toBe(5_000_000)
    expect(oldestResult.summary.matchedGvVnd).toBe(2_000_000)
    expect(oldestResult.summary.totalOutboundVnd).toBe(5_000_000)

    // Newest-first continuous
    const newestFirst = parseCsvText(
      [
        "Ngày GD,Ghi nợ,Ghi có,Số dư,Nội dung",
        "03/11/2026,5.000.000,0,10.000.000,CHI GIAI NGAN",
        "02/11/2026,0,3.000.000,15.000.000,UNG HO KHONG MA",
        `01/11/2026,0,2.000.000,12.000.000,${valid} UNG HO 1`,
      ].join("\n")
    )
    const newestResult = reconcileStatementGrid(newestFirst.rows, detectBankLayout(newestFirst.rows))
    expect(newestResult.summary.balanceStatus).toBe("continuous")
    expect(newestResult.summary.balanceOrder).toBe("newest_first")

    // Discrepancy detected (tampered balance)
    const tampered = parseCsvText(
      [
        "Ngày GD,Ghi nợ,Ghi có,Số dư,Nội dung",
        `01/11/2026,0,2.000.000,12.000.000,${valid} UNG HO 1`,
        "02/11/2026,0,3.000.000,14.500.000,BI LECH 500K",
        "03/11/2026,5.000.000,0,9.500.000,CHI GIAI NGAN",
      ].join("\n")
    )
    const tamperedResult = reconcileStatementGrid(tampered.rows, detectBankLayout(tampered.rows))
    expect(tamperedResult.summary.balanceStatus).toBe("discrepancy")
    expect(tamperedResult.summary.balanceDiscrepancies).toHaveLength(1)
    expect(tamperedResult.summary.balanceDiscrepancies[0].deltaVnd).toBe(-500_000)
  })

  it("reports no_balance_column when the CSV omits a running balance column and skips summary rows", () => {
    const csv = parseCsvText(
      [
        "Ngày,Nội dung,Số tiền",
        "01/11/2026,Số dư đầu kỳ,10.000.000",
        "02/11/2026,GV-DEMO-001 UNG HO,1.000.000",
        "03/11/2026,CHI VAT TU,-400.000",
        "Tổng cộng,,600.000",
      ].join("\n")
    )
    const result = reconcileStatementGrid(csv.rows, detectBankLayout(csv.rows))
    expect(result.summary.balanceStatus).toBe("no_balance_column")
    expect(result.rows).toHaveLength(2)
    expect(result.summary.totalInboundVnd).toBe(1_000_000)
    expect(result.summary.totalOutboundVnd).toBe(400_000)
  })
})
