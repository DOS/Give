import { describe, expect, it } from "vitest"

import { inferColumnsFromContent, isDateLikeCell, parseCleanVndBigInt } from "./column-inference"

describe("statement-checker column-inference", () => {
  it("recognizes Vietnamese and ISO dates while rejecting invalid dates and phone/account numbers", () => {
    expect(isDateLikeCell("05/11/2026")).toBe(true)
    expect(isDateLikeCell("05/11/2026 08:15")).toBe(true)
    expect(isDateLikeCell("05-11-2026 14:30:22")).toBe(true)
    expect(isDateLikeCell("2026-11-05")).toBe(true)
    expect(isDateLikeCell("2026-11-05T09:15:00Z")).toBe(true)
    expect(isDateLikeCell("05/11/26")).toBe(true)

    expect(isDateLikeCell("99/99/2026")).toBe(false)
    expect(isDateLikeCell("0900000123")).toBe(false)
    expect(isDateLikeCell("1.500.000")).toBe(false)
    expect(isDateLikeCell("FT2630500001")).toBe(false)
  })

  it("parses clean VND integers while rejecting leading-zero phones, CCCDs, and long unformatted account numbers", () => {
    expect(parseCleanVndBigInt("0")).toBe(0n)
    expect(parseCleanVndBigInt("0.00")).toBe(0n)
    expect(parseCleanVndBigInt("1.500.000")).toBe(1_500_000n)
    expect(parseCleanVndBigInt("-250,000")).toBe(-250_000n)
    expect(parseCleanVndBigInt("(500,000)")).toBe(-500_000n)

    expect(parseCleanVndBigInt("0900000123")).toBeNull()
    expect(parseCleanVndBigInt("001200005678")).toBeNull()
    expect(parseCleanVndBigInt("0011001234567")).toBeNull()
    expect(parseCleanVndBigInt("19030000111222")).toBeNull()
    expect(parseCleanVndBigInt("123.45")).toBeNull()
  })

  it("infers separate debit/credit/balance/description columns with cryptic headers in chronological order", () => {
    const grid = [
      ["D", "Ref", "Dr", "Cr", "Bal", "Txt", "Acct"],
      ["01/11/2026", "TXN001", "0", "2.000.000", "12.000.000", "GV-DEMO-001 NGUYEN ANH UNG HO", "19030000111222"],
      ["02/11/2026", "TXN002", "0", "3.000.000", "15.000.000", "TRAN MINH UNG HO NUOC SACH", "19030000222333"],
      ["03/11/2026", "TXN003", "4.500.000", "0", "10.500.000", "CHI MUA VAT TU MOC 1", "19030000333444"],
      ["04/11/2026", "TXN004", "0", "1.500.000", "12.000.000", "LE THI HA DONG GOP DU AN", "19030000444555"],
    ]

    const inferred = inferColumnsFromContent(grid)
    expect(inferred).not.toBeNull()
    expect(inferred!.headerRowIndex).toBe(0)
    expect(inferred!.headers).toEqual(["D", "Ref", "Dr", "Cr", "Bal", "Txt", "Acct"])
    expect(inferred!.order).toBe("oldest_first")
    expect(inferred!.matchedTransitions).toBe(3)
    expect(inferred!.matchRatio).toBe(1)
    expect(inferred!.columns.date).toBe(0)
    expect(inferred!.columns.ref).toBe(1)
    expect(inferred!.columns.debit).toBe(2)
    expect(inferred!.columns.credit).toBe(3)
    expect(inferred!.columns.balance).toBe(4)
    expect(inferred!.columns.description).toBe(5)
    expect(inferred!.columns.counterpartyAccount).toBe(6)
    expect(inferred!.columns.amount).toBeNull()
  })

  it("infers separate debit/credit columns in reverse chronological (newest-first) order", () => {
    const grid = [
      ["C1", "C2", "C3", "C4", "C5"],
      ["04/11/2026", "1.500.000", "0", "12.000.000", "LE THI HA DONG GOP DU AN"],
      ["03/11/2026", "0", "4.500.000", "10.500.000", "CHI MUA VAT TU MOC 1"],
      ["02/11/2026", "3.000.000", "0", "15.000.000", "TRAN MINH UNG HO NUOC SACH"],
      ["01/11/2026", "2.000.000", "0", "12.000.000", "GV-DEMO-001 NGUYEN ANH UNG HO"],
    ]

    const inferred = inferColumnsFromContent(grid)
    expect(inferred).not.toBeNull()
    expect(inferred!.order).toBe("newest_first")
    expect(inferred!.columns.date).toBe(0)
    expect(inferred!.columns.credit).toBe(1)
    expect(inferred!.columns.debit).toBe(2)
    expect(inferred!.columns.balance).toBe(3)
    expect(inferred!.columns.description).toBe(4)
  })

  it("infers headerless tables starting on row 0 with single signed-amount column", () => {
    const grid = [
      ["2026-11-01", "GV-DEMO-101 UNG HO LAN 1", "+2,000,000", "12,000,000"],
      ["2026-11-02", "GV-DEMO-102 UNG HO LAN 2", "+3,500,000", "15,500,000"],
      ["2026-11-03", "CHI VAT TU GIAI NGAN", "-5,000,000", "10,500,000"],
      ["2026-11-04", "NGUOI UNG HO AN DANH", "+1,000,000", "11,500,000"],
    ]

    const inferred = inferColumnsFromContent(grid)
    expect(inferred).not.toBeNull()
    expect(inferred!.headerRowIndex).toBe(-1)
    expect(inferred!.headers).toEqual([])
    expect(inferred!.order).toBe("oldest_first")
    expect(inferred!.columns.date).toBe(0)
    expect(inferred!.columns.description).toBe(1)
    expect(inferred!.columns.amount).toBe(2)
    expect(inferred!.columns.balance).toBe(3)
    expect(inferred!.columns.debit).toBeNull()
    expect(inferred!.columns.credit).toBeNull()
  })

  it("skips noisy bank preamble rows, STT counters, and summary/footer rows", () => {
    const grid = [
      ["AGRIBANK - SAO KE TAI KHOAN"],
      ["Chi nhanh: Cau Giay", "So TK: DEMO-93-GIVE-2026"],
      [""],
      ["#", "X1", "X2", "X3", "X4", "X5"],
      ["", "01/11/2026", "So du dau ky", "", "", "10.000.000"],
      ["1", "01/11/2026", "UNG HO NUOC SACH DOT 1", "0", "2.000.000", "12.000.000"],
      ["2", "02/11/2026", "UNG HO NUOC SACH DOT 2", "0", "3.000.000", "15.000.000"],
      ["3", "03/11/2026", "CHI VAT TU ONG NUOC", "4.000.000", "0", "11.000.000"],
      ["4", "04/11/2026", "UNG HO NUOC SACH DOT 3", "0", "1.500.000", "12.500.000"],
      ["", "Tong cong", "", "4.000.000", "6.500.000", ""],
    ]

    const inferred = inferColumnsFromContent(grid)
    expect(inferred).not.toBeNull()
    expect(inferred!.columns.date).toBe(1)
    expect(inferred!.columns.description).toBe(2)
    expect(inferred!.columns.debit).toBe(3)
    expect(inferred!.columns.credit).toBe(4)
    expect(inferred!.columns.balance).toBe(5)
    expect(inferred!.matchedTransitions).toBe(3)
  })

  it("rejects random garbage tables, broken running-balance math, and STT/quantity counters cleanly", () => {
    // Broken math table
    const brokenMath = [
      ["A", "B", "C", "D", "E"],
      ["01/11/2026", "0", "1.000.000", "9.999.999", "Row 1"],
      ["02/11/2026", "0", "2.000.000", "5.555.555", "Row 2"],
      ["03/11/2026", "500.000", "0", "1.234.567", "Row 3"],
      ["04/11/2026", "0", "700.000", "8.888.888", "Row 4"],
    ]
    expect(inferColumnsFromContent(brokenMath)).toBeNull()

    // STT counter + constant quantity 1 (must NOT match as balance = prev + 1)
    const sttCounter = [
      ["A", "B", "C", "D"],
      ["01/11/2026", "1", "1", "Item alpha"],
      ["02/11/2026", "1", "2", "Item beta"],
      ["03/11/2026", "1", "3", "Item gamma"],
      ["04/11/2026", "1", "4", "Item delta"],
    ]
    expect(inferColumnsFromContent(sttCounter)).toBeNull()

    // Too few rows (only 2 transitions < 3 minimum)
    const tooShort = [
      ["01/11/2026", "1.000.000", "11.000.000", "First row"],
      ["02/11/2026", "2.000.000", "13.000.000", "Second row"],
      ["03/11/2026", "3.000.000", "16.000.000", "Third row"],
    ]
    expect(inferColumnsFromContent(tooShort)).toBeNull()
  })

  it("recovers adjacent explicit-zero debit column for all-inbound statements", () => {
    const allInbound = [
      ["D", "Dr", "Cr", "Bal", "Memo"],
      ["01/11/2026", "0", "1.000.000", "11.000.000", "UNG HO 1"],
      ["02/11/2026", "0", "2.000.000", "13.000.000", "UNG HO 2"],
      ["03/11/2026", "0", "3.000.000", "16.000.000", "UNG HO 3"],
      ["04/11/2026", "0", "500.000", "16.500.000", "UNG HO 4"],
    ]

    const inferred = inferColumnsFromContent(allInbound)
    expect(inferred).not.toBeNull()
    expect(inferred!.columns.debit).toBe(1)
    expect(inferred!.columns.credit).toBe(2)
    expect(inferred!.columns.balance).toBe(3)
    expect(inferred!.columns.amount).toBeNull()
  })
})
