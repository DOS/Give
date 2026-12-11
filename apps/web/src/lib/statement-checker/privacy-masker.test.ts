import { describe, expect, it } from "vitest"

import { maskAccountNumber, maskStatementDescription } from "./privacy-masker"
import { makeReferenceCode } from "./reconciliation-matcher"

describe("statement-checker privacy-masker", () => {
  it("masks domestic and international Vietnamese mobile phone numbers to 09****123", () => {
    expect(maskStatementDescription("NGUYEN VAN A SDT 0900000123 UNG HO")).toEqual({
      masked: "NGUYEN VAN A SDT 09****123 UNG HO",
      redactions: 1,
    })

    expect(maskStatementDescription("LH 0912.345.678 hoac 0387 654 321")).toEqual({
      masked: "LH 09****678 hoac 03****321",
      redactions: 2,
    })

    expect(maskStatementDescription("CALL +84 900 000 123 THANK YOU")).toEqual({
      masked: "CALL 09****123 THANK YOU",
      redactions: 1,
    })
  })

  it("masks 12-digit Vietnamese CCCD numbers to 0012****5678", () => {
    expect(maskStatementDescription("LE THI B CCCD 001203045678 UNG HO")).toEqual({
      masked: "LE THI B CCCD 0012****5678 UNG HO",
      redactions: 1,
    })

    expect(maskStatementDescription("TRAN C 001200005678 UNG HO")).toEqual({
      masked: "TRAN C 0012****5678 UNG HO",
      redactions: 1,
    })
  })

  it("masks standalone long bank account numbers (9-16 digits) without mangling FT trace IDs", () => {
    expect(maskStatementDescription("CHUYEN TU TK 19038844551234 SANG QUY")).toEqual({
      masked: "CHUYEN TU TK ****1234 SANG QUY",
      redactions: 1,
    })

    // Alphanumeric trace codes like FT263050000123 must stay intact
    expect(maskStatementDescription("FT263050000123 UNG HO")).toEqual({
      masked: "FT263050000123 UNG HO",
      redactions: 0,
    })
  })

  it("NEVER corrupts GV reference codes, GV-DEMO codes, dates, times, or formatted VND amounts", () => {
    const validGv = makeReferenceCode("7K2M9Q")
    const input = `${validGv} GV-DEMO-204 NGAY 15/11/2026 09:45:00 SO TIEN 1.500.000 VA 25,000,000 SDT 0900000123`
    const result = maskStatementDescription(input)
    expect(result.redactions).toBe(1)
    expect(result.masked).toContain(validGv)
    expect(result.masked).toContain("GV-DEMO-204")
    expect(result.masked).toContain("15/11/2026")
    expect(result.masked).toContain("09:45:00")
    expect(result.masked).toContain("1.500.000")
    expect(result.masked).toContain("25,000,000")
    expect(result.masked).toContain("09****123")
    expect(result.masked).not.toContain("0900000123")
  })

  it("masks counterparty account numbers cleanly while preserving DEMO accounts", () => {
    expect(maskAccountNumber("19038844551234")).toBe("****1234")
    expect(maskAccountNumber("001100445566")).toBe("****5566")
    expect(maskAccountNumber("****1234")).toBe("****1234")
    expect(maskAccountNumber("DEMO-93-GIVE-2026")).toBe("DEMO-93-GIVE-2026")
    expect(maskAccountNumber("")).toBeNull()
  })
})
