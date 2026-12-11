import { describe, expect, it } from "vitest"

import { decodeStatementBytes, detectDelimiter, parseCsvBytes, parseCsvText } from "./csv-parser"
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
})
