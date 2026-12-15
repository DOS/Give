import { describe, expect, it } from "vitest"

import { BANKS } from "@/lib/banks"
import { StatementImportError } from "@/server/channels/statement-import/errors"
import { csvStatementParser } from "@/test/csv-statement-parser"

import { statementParsers } from "."
import { syntheticCsv as acbCsv, syntheticXlsx as acbXlsx } from "./acb/fixtures/synthetic"
import { syntheticCsv as bidvCsv, syntheticXlsx as bidvXlsx } from "./bidv/fixtures/synthetic"
import { syntheticCsv as mbCsv, syntheticXlsx as mbXlsx } from "./mb-bank/fixtures/synthetic"
import { assertSupportedFormat, ParserRegistry } from "./registry"
import { syntheticCsv as sacombankCsv, syntheticXlsx as sacombankXlsx } from "./sacombank/fixtures/synthetic"
import { syntheticCsv as tcbCsv, syntheticXlsx as tcbXlsx } from "./techcombank-business/fixtures/synthetic"
import { syntheticCsv as tpbankCsv, syntheticXlsx as tpbankXlsx } from "./tpbank/fixtures/synthetic"
import { syntheticCsv as vcbCsv, syntheticXlsx as vcbXlsx } from "./vietcombank/fixtures/synthetic"
import { syntheticCsv as vietinbankCsv, syntheticXlsx as vietinbankXlsx } from "./vietinbank/fixtures/synthetic"
import { syntheticCsv as vpbankCsv, syntheticXlsx as vpbankXlsx } from "./vpbank/fixtures/synthetic"

describe("ParserRegistry", () => {
  it("accepts formats with a stable row id, a running balance or both", () => {
    const registry = new ParserRegistry([
      csvStatementParser({ name: "ids-only", hasStableRowId: true, hasRunningBalance: false }),
      csvStatementParser({ name: "balance-only", hasStableRowId: false, hasRunningBalance: true }),
      csvStatementParser({ name: "both", bankBins: ["970436", "970415"] }),
    ])
    expect(registry.get("ids-only")?.name).toBe("ids-only")
    expect(registry.get("missing")).toBeUndefined()
    expect(registry.forBank("970415").map((p) => p.name)).toEqual(["both"])
    expect(registry.forBank("970436").map((p) => p.name)).toEqual(["ids-only", "balance-only", "both"])
  })

  it("refuses a format with neither a stable row id nor a running balance", () => {
    const parser = csvStatementParser({ hasStableRowId: false, hasRunningBalance: false })
    expect(() => new ParserRegistry([parser])).toThrow(StatementImportError)
    expect(() => assertSupportedFormat(parser)).toThrow("STATEMENT_FORMAT_UNSUPPORTED")
  })

  it("refuses flags that are not booleans", () => {
    const parser = csvStatementParser({ hasStableRowId: "yes" as unknown as boolean, hasRunningBalance: false })
    expect(() => new ParserRegistry([parser])).toThrow("STATEMENT_FORMAT_UNSUPPORTED")
  })

  it.each(["", "auto", "VCB", "-vcb", "a".repeat(61), "vcb xlsx"])("refuses the parser name %j", (name) => {
    expect(() => new ParserRegistry([csvStatementParser({ name })])).toThrow("is invalid")
  })

  it("refuses a name registered twice", () => {
    expect(() => new ParserRegistry([csvStatementParser(), csvStatementParser()])).toThrow("registered twice")
  })

  it.each([[[]], [["97043"]], [["970436", "abc123"]]])("refuses the bank BINs %j", (bankBins) => {
    expect(() => new ParserRegistry([csvStatementParser({ bankBins })])).toThrow("six-digit bank BINs")
  })

  it("ships all nine dedicated parsers first plus universal-vn across all 47 NAPAS banks (DOS/Give#17, #527, #593, #609)", () => {
    expect(statementParsers.get("test-csv")).toBeUndefined()
    expect(statementParsers.forBank("970407").map((p) => p.name)).toEqual(["tcb-business", "universal-vn"])
    expect(statementParsers.forBank("970422").map((p) => p.name)).toEqual(["mb-bank", "universal-vn"])
    expect(statementParsers.forBank("970436").map((p) => p.name)).toEqual(["vietcombank", "universal-vn"])
    expect(statementParsers.forBank("970418").map((p) => p.name)).toEqual(["bidv", "universal-vn"])
    expect(statementParsers.forBank("970416").map((p) => p.name)).toEqual(["acb", "universal-vn"])
    expect(statementParsers.forBank("970432").map((p) => p.name)).toEqual(["vpbank", "universal-vn"])
    expect(statementParsers.forBank("970423").map((p) => p.name)).toEqual(["tpbank", "universal-vn"])
    expect(statementParsers.forBank("970415").map((p) => p.name)).toEqual(["vietinbank", "universal-vn"])
    expect(statementParsers.forBank("970403").map((p) => p.name)).toEqual(["sacombank", "universal-vn"])
    expect(statementParsers.forBank("970499")).toEqual([])

    const dedicatedBins = new Set([
      "970407",
      "970422",
      "970436",
      "970418",
      "970416",
      "970432",
      "970423",
      "970415",
      "970403",
    ])
    expect(BANKS).toHaveLength(47)
    for (const bank of BANKS) {
      const supported = statementParsers.forBank(bank.bin)
      expect(supported.length).toBeGreaterThanOrEqual(1)
      if (dedicatedBins.has(bank.bin)) {
        expect(supported).toHaveLength(2)
        expect(supported[0].name).not.toBe("universal-vn")
        expect(supported[1].name).toBe("universal-vn")
      } else {
        expect(supported.map((p) => p.name)).toEqual(["universal-vn"])
      }
    }

    const names = [
      "tcb-business",
      "mb-bank",
      "vietcombank",
      "bidv",
      "acb",
      "vpbank",
      "tpbank",
      "vietinbank",
      "sacombank",
      "universal-vn",
    ]
    expect(new Set(names).size).toBe(names.length)
    for (const name of names) {
      const parser = statementParsers.get(name)
      expect(parser).toBeDefined()
      expect(parser!.hasStableRowId || parser!.hasRunningBalance).toBe(true)
    }
  })

  it("enforces an all-against-all 9x9 cross-bank refusal matrix for both CSV and XLSX", async () => {
    const samples: Record<string, { csv: Uint8Array; xlsx: Uint8Array }> = {
      "tcb-business": { csv: tcbCsv(), xlsx: tcbXlsx() },
      "mb-bank": { csv: mbCsv(), xlsx: mbXlsx() },
      vietcombank: { csv: vcbCsv(), xlsx: vcbXlsx() },
      bidv: { csv: bidvCsv(), xlsx: bidvXlsx() },
      acb: { csv: acbCsv(), xlsx: acbXlsx() },
      vpbank: { csv: vpbankCsv(), xlsx: vpbankXlsx() },
      tpbank: { csv: tpbankCsv(), xlsx: tpbankXlsx() },
      vietinbank: { csv: vietinbankCsv(), xlsx: vietinbankXlsx() },
      sacombank: { csv: sacombankCsv(), xlsx: sacombankXlsx() },
    }
    const parserNames = Object.keys(samples)
    expect(parserNames).toHaveLength(9)

    for (const parserName of parserNames) {
      const parser = statementParsers.get(parserName)!
      for (const [sampleBank, files] of Object.entries(samples)) {
        if (sampleBank === parserName) {
          const parsedCsv = await parser.parse(files.csv)
          const parsedXlsx = await parser.parse(files.xlsx)
          expect(parsedCsv.rows.length).toBeGreaterThan(0)
          expect(parsedXlsx.rows.length).toBeGreaterThan(0)
        } else {
          await expect(parser.parse(files.csv)).rejects.toThrow("STATEMENT_PARSE_FAILED")
          await expect(parser.parse(files.xlsx)).rejects.toThrow("STATEMENT_PARSE_FAILED")
        }
      }
    }
  })
})
