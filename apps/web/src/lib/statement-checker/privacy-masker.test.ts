import { readFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

import { describe, expect, it } from "vitest"

import { isSafeStandaloneGvDemoCode, maskAccountNumber, maskStatementDescription } from "./privacy-masker"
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

  it("masks glued and punctuated Vietnamese bank memo identifiers (SDT, SĐT, DT, ĐTDĐ, TEL, PHONE, STK, TK, SO TK, ACC, CCCD, CMND) while preserving GV codes (DOS/Give#807)", () => {
    const validGv = makeReferenceCode("6T3W9K")

    // Glued phone labels without spaces
    expect(maskStatementDescription("IBFT NGUYEN VAN A SDT0912345678 UNG HO")).toEqual({
      masked: "IBFT NGUYEN VAN A SDT09****678 UNG HO",
      redactions: 1,
    })
    expect(maskStatementDescription("CHUYEN KHOAN SĐT:0912345678 ĐTDĐ0901234567 DT0387654321")).toEqual({
      masked: "CHUYEN KHOAN SĐT:09****678 ĐTDĐ09****567 DT03****321",
      redactions: 3,
    })
    expect(maskStatementDescription("LIEN HE TEL02438234567 PHONE#0987654321")).toEqual({
      masked: "LIEN HE TEL02****567 PHONE#09****321",
      redactions: 2,
    })
    expect(maskStatementDescription("TEL: 024.3823.4567 ĐT 028 3823 4567 PHONE +84 24 3823 4567")).toEqual({
      masked: "TEL: 02****567 ĐT 02****567 PHONE 02****567",
      redactions: 3,
    })
    expect(maskStatementDescription("IBFT NGUYENVANASDT0912345678UNGHO STK19034567890123CHUYEN")).toEqual({
      masked: "IBFT NGUYENVANASDT09****678UNGHO STK****0123CHUYEN",
      redactions: 2,
    })

    // Glued bank account labels without spaces (including <9-digit 7-8 digit accounts under explicit TK/STK/ACC labels)
    expect(maskStatementDescription("MBVCB.12345.STK19034567890123.TK1903456789.CT TU ACC.0071009876543")).toEqual({
      masked: "MBVCB.12345.STK****0123.TK****6789.CT TU ACC.****6543",
      redactions: 3,
    })
    expect(maskStatementDescription("CHUYEN TU SO TK:12345678 HOAC SỐ TK 87654321")).toEqual({
      masked: "CHUYEN TU SO TK:****5678 HOAC SỐ TK ****4321",
      redactions: 2,
    })

    // Glued CCCD & 9-digit old CMND labels without spaces
    expect(maskStatementDescription("UNG HO CCCD001203045678 CMND012345678")).toEqual({
      masked: "UNG HO CCCD0012****5678 CMND01****678",
      redactions: 2,
    })

    // Protected GV and GV-DEMO codes glued on either side of phone/account/CCCD identifiers must NEVER be corrupted
    const gluedWithGv = maskStatementDescription(`MBVCB SDT0912345678${validGv} STK19034567890123 ${validGv}`)
    expect(gluedWithGv).toEqual({
      masked: `MBVCB SDT09****678${validGv} STK****0123 ${validGv}`,
      redactions: 2,
    })
    expect(maskStatementDescription("MBVCB SDT0912345678GV3P8T5X7 UNG HO 123GV-DEMO-TK123456")).toEqual({
      masked: "MBVCB SDT09****678GV3P8T5X7 UNG HO 123GV-DEMO-TK****3456",
      redactions: 2,
    })

    // Labeled PII glued immediately after digit-ending/letter-ending GV codes or Vietnamese words
    expect(maskStatementDescription("MBVCB GV3P8T5X7SDT0912345678")).toEqual({
      masked: "MBVCB GV3P8T5X7SDT09****678",
      redactions: 1,
    })
    expect(maskStatementDescription("GV3P8T5X7STK19034567890123")).toEqual({
      masked: "GV3P8T5X7STK****0123",
      redactions: 1,
    })
    expect(maskStatementDescription("GV3P8T5X7TK1903456789")).toEqual({
      masked: "GV3P8T5X7TK****6789",
      redactions: 1,
    })
    expect(maskStatementDescription("GV3P8T5X7CCCD001203045678")).toEqual({
      masked: "GV3P8T5X7CCCD0012****5678",
      redactions: 1,
    })
    expect(maskStatementDescription("CHUYENTUTK1903456789")).toEqual({
      masked: "CHUYENTUTK****6789",
      redactions: 1,
    })
    expect(maskStatementDescription("NGUYENVANADT0912345678")).toEqual({
      masked: "NGUYENVANADT09****678",
      redactions: 1,
    })

    // Checksum-valid GV codes ending in a digit or letter stay 100% intact even when glued on both sides
    const gvDigitEnd = makeReferenceCode("3S8T5X")
    const gvLetterEnd = makeReferenceCode("3P8T5X")
    expect(/\d$/.test(gvDigitEnd)).toBe(true)
    expect(/[A-Z]$/.test(gvLetterEnd)).toBe(true)
    const bothSidesInput = `UNGHO${gvDigitEnd}SDT0912345678 CHUYENTU${gvLetterEnd}TK1903456789 GV-DEMO-204SDT0987654321`
    expect(maskStatementDescription(bothSidesInput)).toEqual({
      masked: `UNGHO${gvDigitEnd}SDT09****678 CHUYENTU${gvLetterEnd}TK****6789 GV-DEMO-204SDT09****321`,
      redactions: 3,
    })

    // Linear O(N) time guarantee on padded labels (zero polynomial ReDoS backtracking)
    const startMs = performance.now()
    for (const label of ["TK", "SDT", "CCCD", "SO TK"]) {
      const padded = `${label}${" ".repeat(50_000)}X`
      expect(maskStatementDescription(padded)).toEqual({ masked: padded, redactions: 0 })
    }
    expect(performance.now() - startMs).toBeLessThan(250)
  })

  it("closes glued GV-DEMO- phone, CCCD, account, and 1-char-prefixed labeled PII leaks while keeping standalone GV-DEMO-* tokens protected (DOS/Give#818)", () => {
    expect(maskStatementDescription("ABCGV-DEMO-0912345678")).toEqual({
      masked: "ABCGV-DEMO-09****678",
      redactions: 1,
    })
    expect(maskStatementDescription("123GV-DEMO-0912345678")).toEqual({
      masked: "123GV-DEMO-09****678",
      redactions: 1,
    })
    expect(maskStatementDescription("-GV-DEMO-0912345678")).toEqual({
      masked: "-GV-DEMO-09****678",
      redactions: 1,
    })
    expect(maskStatementDescription("HÀGV-DEMO-0912345678")).toEqual({
      masked: "HÀGV-DEMO-09****678",
      redactions: 1,
    })
    expect(maskStatementDescription("UNG HO GV-DEMO-0912345678")).toEqual({
      masked: "UNG HO GV-DEMO-09****678",
      redactions: 1,
    })
    expect(maskStatementDescription("GV-DEMO-ABC0912345678")).toEqual({
      masked: "GV-DEMO-ABC09****678",
      redactions: 1,
    })
    expect(maskStatementDescription("GV-DEMO-12340912345678")).toEqual({
      masked: "GV-DEMO-123409****678",
      redactions: 1,
    })
    expect(maskStatementDescription("GV-DEMO-010912345678")).toEqual({
      masked: "GV-DEMO-0109****678",
      redactions: 1,
    })
    expect(maskStatementDescription("GV-DEMO-001203045678")).toEqual({
      masked: "GV-DEMO-0012****5678",
      redactions: 1,
    })
    expect(maskStatementDescription("GV-DEMO-19038844551234")).toEqual({
      masked: "GV-DEMO-****1234",
      redactions: 1,
    })
    expect(maskStatementDescription("GV-DEMO-1STK12345678")).toEqual({
      masked: "GV-DEMO-1STK****5678",
      redactions: 1,
    })
    expect(maskStatementDescription("GV-DEMO-ATK190345678")).toEqual({
      masked: "GV-DEMO-ATK****5678",
      redactions: 1,
    })
    expect(maskStatementDescription("GV-DEMO-1DT09123456")).toEqual({
      masked: "GV-DEMO-1DT****456",
      redactions: 1,
    })
    expect(maskStatementDescription("GV-DEMO-ADT09123456")).toEqual({
      masked: "GV-DEMO-ADT****456",
      redactions: 1,
    })
    expect(maskStatementDescription("GV-DEMO-ATK12345678")).toEqual({
      masked: "GV-DEMO-ATK****5678",
      redactions: 1,
    })
    expect(maskStatementDescription("GV-DEMO-ABC001203045678")).toEqual({
      masked: "GV-DEMO-ABC0012****5678",
      redactions: 1,
    })
    expect(maskStatementDescription("GV-DEMO-ABC19038844551234")).toEqual({
      masked: "GV-DEMO-ABC****1234",
      redactions: 1,
    })

    for (const safeDemo of ["GV-DEMO-01", "GV-DEMO-204", "GV-DEMO-952", "GV-DEMO-ABC123"]) {
      expect(maskStatementDescription(safeDemo)).toEqual({ masked: safeDemo, redactions: 0 })
      expect(isSafeStandaloneGvDemoCode(safeDemo)).toBe(true)
    }
    for (const unsafeDemo of [
      "GV-DEMO-0912345678",
      "GV-DEMO-ABC0912345678",
      "GV-DEMO-12340912345678",
      "GV-DEMO-010912345678",
      "GV-DEMO-001203045678",
      "GV-DEMO-19038844551234",
      "GV-DEMO-TK123456",
      "GV-DEMO-1STK12345678",
      "GV-DEMO-ATK190345678",
      "GV-DEMO-1DT09123456",
      "-GV-DEMO-204",
      "HÀGV-DEMO-204",
    ]) {
      expect(isSafeStandaloneGvDemoCode(unsafeDemo)).toBe(false)
    }

    expect(maskStatementDescription("GV-DEMO-01 UNG HO 0912345678")).toEqual({
      masked: "GV-DEMO-01 UNG HO 09****678",
      redactions: 1,
    })
    expect(maskStatementDescription("GV-DEMO-01-0912345678")).toEqual({
      masked: "GV-DEMO-01-09****678",
      redactions: 1,
    })
  })

  it("stays free of Safari <16.4 lookbehind assertions and matches single-pass digit runs accurately (DOS/Give#1635)", () => {
    const source = readFileSync(join(dirname(fileURLToPath(import.meta.url)), "privacy-masker.ts"), "utf8")
    expect(source).not.toContain("(?<=")
    expect(source).not.toContain("(?<!")

    // Adjacent GV-DEMO codes, overlap-safe phone retries, and 17-digit run behavior match original rules
    expect(maskStatementDescription("CK 20260912 098 765 4321")).toEqual({
      masked: "CK 20260912 09****321",
      redactions: 1,
    })
    expect(maskStatementDescription("CK 2026+84 912 345 678")).toEqual({
      masked: "CK 2026+09****678",
      redactions: 1,
    })
    expect(maskStatementDescription("12345678901234567")).toEqual({
      masked: "12345678901234567",
      redactions: 0,
    })
    expect(maskStatementDescription("0012030456789")).toEqual({
      masked: "****6789",
      redactions: 1,
    })
    const start = performance.now()
    expect(maskStatementDescription("1".repeat(50_000)).redactions).toBe(0)
    expect(performance.now() - start).toBeLessThan(250)
  })
})
