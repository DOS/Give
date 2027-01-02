import { describe, expect, it } from "vitest"

import {
  decodeStatementBytes,
  detectDelimiter,
  exceedsStatementPasteByteLimit,
  MAX_STATEMENT_PASTE_BYTES,
  normalizePastedStatementText,
  parseCsvBytes,
  parseCsvText,
  parsePastedStatementText,
} from "./csv-parser"
import { MAX_STATEMENT_FILE_BYTES, StatementCheckerError } from "./types"

function encodeUtf16LeWithBom(text: string): Uint8Array {
  const bytes = new Uint8Array(2 + text.length * 2)
  bytes[0] = 0xff
  bytes[1] = 0xfe
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i)
    bytes[2 + i * 2] = code & 0xff
    bytes[2 + i * 2 + 1] = code >> 8
  }
  return bytes
}

describe("statement-checker csv-parser", () => {
  it("decodes UTF-8, UTF-8 BOM, and UTF-16LE BOM bytes cleanly", () => {
    const plain = new TextEncoder().encode("Ngày,Số tiền\n01/11/2026,500000")
    expect(decodeStatementBytes(plain)).toEqual({
      text: "Ngày,Số tiền\n01/11/2026,500000",
      encoding: "utf-8",
    })

    const utf8Bom = new Uint8Array([0xef, 0xbb, 0xbf, ...plain])
    expect(decodeStatementBytes(utf8Bom)).toEqual({
      text: "Ngày,Số tiền\n01/11/2026,500000",
      encoding: "utf-8-bom",
    })

    const utf16 = encodeUtf16LeWithBom("Ngày;Diễn giải\r\n01/11/2026;Ủng hộ")
    expect(decodeStatementBytes(utf16)).toEqual({
      text: "Ngày;Diễn giải\r\n01/11/2026;Ủng hộ",
      encoding: "utf-16le-bom",
    })
  })

  it("auto-detects comma, semicolon, and tab delimiters outside quotes", () => {
    expect(detectDelimiter("A,B,C,D\n1,2,3,4")).toBe(",")
    expect(detectDelimiter("A;B;C;D\n1;2;3;4")).toBe(";")
    expect(detectDelimiter("A\tB\tC\tD\n1\t2\t3\t4")).toBe("\t")
    expect(detectDelimiter('Ngày;Nội dung;Số tiền\n01/11;"A, B, C, D";500000')).toBe(";")
  })

  it("parses RFC 4180 quoted multiline cells and escaped double quotes", () => {
    const csv = [
      "Ngày,Nội dung,Ghi có",
      '01/11/2026,"Dòng 1 ""trích dẫn""\nDòng 2, có dấu phẩy",1.500.000',
      "02/11/2026,Bình thường,2.000.000",
      "",
    ].join("\r\n")

    const result = parseCsvText(csv)
    expect(result.delimiter).toBe(",")
    expect(result.truncated).toBe(false)
    expect(result.rows).toEqual([
      ["Ngày", "Nội dung", "Ghi có"],
      ["01/11/2026", 'Dòng 1 "trích dẫn"\nDòng 2, có dấu phẩy', "1.500.000"],
      ["02/11/2026", "Bình thường", "2.000.000"],
    ])
  })

  it("enforces strict 5 MB byte cap on parseCsvBytes", () => {
    const oversized = new Uint8Array(MAX_STATEMENT_FILE_BYTES + 1)
    expect(() => parseCsvBytes(oversized)).toThrow(StatementCheckerError)
    try {
      parseCsvBytes(oversized)
    } catch (error) {
      expect(error).toBeInstanceOf(StatementCheckerError)
      expect((error as StatementCheckerError).code).toBe("FILE_TOO_LARGE")
    }
  })

  it("caps parsed rows and reports truncation cleanly", () => {
    const lines = ["Ngày,Nội dung,Ghi có"]
    for (let i = 0; i < 60; i += 1) {
      lines.push(`01/11/2026,Row ${i},100000`)
    }
    const result = parseCsvText(lines.join("\n"), { maxRows: 5 })
    expect(result.truncated).toBe(true)
    expect(result.rows.length).toBeLessThan(lines.length)
  })

  it("normalizes and parses Excel/Sheets TSV paste including headerless rows with US-comma numbers", () => {
    const tsv = [
      "\ufeffNgày\tNội dung\u200b\tSố tiền\tSố dư",
      "01/11/2026\tỦng hộ\u00a0nước sạch\t1,000,000\t10,000,000",
      "02/11/2026\tChi vật tư\t-500,000\t9,500,000",
      "",
    ].join("\r\n")

    expect(normalizePastedStatementText(tsv)).not.toContain("\u200b")
    expect(normalizePastedStatementText(tsv)).not.toContain("\u00a0")

    const parsed = parsePastedStatementText(tsv)
    expect(parsed.delimiter).toBe("\t")
    expect(parsed.encoding).toBe("utf-8")
    expect(parsed.rows).toEqual([
      ["Ngày", "Nội dung", "Số tiền", "Số dư"],
      ["01/11/2026", "Ủng hộ nước sạch", "1,000,000", "10,000,000"],
      ["02/11/2026", "Chi vật tư", "-500,000", "9,500,000"],
    ])

    const headerlessTsv = [
      "01/11/2026\tỦng hộ 1\t1,000,000\t10,000,000",
      "02/11/2026\tỦng hộ 2\t2,000,000\t12,000,000",
      "03/11/2026\tỦng hộ 3\t3,000,000\t15,000,000",
    ].join("\n")
    expect(detectDelimiter(headerlessTsv)).toBe("\t")

    // Regression: trailing empty columns in TSV must not be stripped by line.trim()
    // before counting delimiters, otherwise US-formatted commas outscore tabs.
    const tsvWithBlankTrailingCols = [
      "Date\tRef\tDebit\tCredit\tBalance\tAccount",
      "01/11/2026\tFT1\t0\t1,000,000\t11,000,000\t1900112233",
      "02/11/2026\tFT2\t0\t2,000,000\t13,000,000\t1900445566",
      "03/11/2026\tFT3\t0\t3,000,000\t16,000,000\t",
      "04/11/2026\tFT4\t0\t4,000,000\t20,000,000\t",
    ].join("\n")
    expect(detectDelimiter(tsvWithBlankTrailingCols)).toBe("\t")

    // Regression: sporadic unquoted tabs inside a comma CSV must not override comma.
    const csvWithSporadicTabs = [
      "Date,Ref,Debit,Credit,Balance,Note",
      "01/11/2026,FT1,0,100000,1100000,a\tb\tc",
      "02/11/2026,FT2,0,200000,1300000,normal note",
      "03/11/2026,FT3,0,300000,1600000,another note",
    ].join("\n")
    expect(detectDelimiter(csvWithSporadicTabs)).toBe(",")

    // Embedded BOM and narrow NBSP (\u202f) are normalized out.
    expect(normalizePastedStatementText("a\ufeffb\u202fc")).toBe("ab c")
  })

  it("parses pasted CSV with quoted commas and semicolon-delimited CSV", () => {
    const commaCsv = ["Ngày,Nội dung,Ghi có,Số dư", '01/11/2026,"Ủng hộ đợt 1, nước sạch",1500000,10500000'].join("\n")
    const commaResult = parsePastedStatementText(commaCsv)
    expect(commaResult.delimiter).toBe(",")
    expect(commaResult.rows[1][1]).toBe("Ủng hộ đợt 1, nước sạch")

    const semiCsv = ["Ngày;Nội dung;Ghi có;Số dư", '01/11/2026;"A, B, C";500.000;5.500.000'].join("\n")
    const semiResult = parsePastedStatementText(semiCsv)
    expect(semiResult.delimiter).toBe(";")
    expect(semiResult.rows[1][1]).toBe("A, B, C")
  })

  it("rejects empty/whitespace pastes and enforces exact UTF-8 byte limits across segments", () => {
    for (const empty of ["", "   ", "\n\t\r\n", "\u200b\u00a0"]) {
      try {
        parsePastedStatementText(empty)
        expect.fail("expected EMPTY_FILE error")
      } catch (error) {
        expect(error).toBeInstanceOf(StatementCheckerError)
        expect((error as StatementCheckerError).code).toBe("EMPTY_FILE")
        expect((error as StatementCheckerError).message).not.toContain("\u2014")
      }
    }

    // Exact multi-byte UTF-8 boundary: "đ" is 2 bytes, "ấ" is 3 bytes, "🙏" is 4 bytes.
    expect(exceedsStatementPasteByteLimit(["đ", "ấ"], 5)).toBe(false)
    expect(exceedsStatementPasteByteLimit(["đ", "ấ"], 4)).toBe(true)
    expect(exceedsStatementPasteByteLimit(["🙏", "a"], 5)).toBe(false)
    expect(exceedsStatementPasteByteLimit(["🙏", "a"], 4)).toBe(true)

    const oversized = "a".repeat(MAX_STATEMENT_PASTE_BYTES + 1)
    try {
      parsePastedStatementText(oversized)
      expect.fail("expected FILE_TOO_LARGE error")
    } catch (error) {
      expect(error).toBeInstanceOf(StatementCheckerError)
      expect((error as StatementCheckerError).code).toBe("FILE_TOO_LARGE")
      expect((error as StatementCheckerError).message).not.toContain("\u2014")
    }
  })

  it("caps pasted row counts identically to file parsing", () => {
    const lines = ["Ngày\tNội dung\tGhi có"]
    for (let i = 0; i < 60; i += 1) {
      lines.push(`01/11/2026\tRow ${i}\t100000`)
    }
    const result = parsePastedStatementText(lines.join("\n"), { maxRows: 5 })
    expect(result.delimiter).toBe("\t")
    expect(result.truncated).toBe(true)
    expect(result.rows.length).toBeLessThan(lines.length)
  })
})
