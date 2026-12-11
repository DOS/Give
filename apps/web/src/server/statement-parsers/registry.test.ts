import { describe, expect, it } from "vitest"

import { StatementImportError } from "@/server/channels/statement-import/errors"
import { csvStatementParser } from "@/test/csv-statement-parser"

import { statementParsers } from "."
import { syntheticCsv as acbCsv } from "./acb/fixtures/synthetic"
import { syntheticCsv as bidvCsv } from "./bidv/fixtures/synthetic"
import { syntheticCsv as mbCsv } from "./mb-bank/fixtures/synthetic"
import { assertSupportedFormat, ParserRegistry } from "./registry"
import { syntheticCsv as tcbCsv } from "./techcombank-business/fixtures/synthetic"
import { syntheticCsv as vcbCsv } from "./vietcombank/fixtures/synthetic"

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

  it.each(["", "VCB", "-vcb", "a".repeat(61), "vcb xlsx"])("refuses the parser name %j", (name) => {
    expect(() => new ParserRegistry([csvStatementParser({ name })])).toThrow("is invalid")
  })

  it("refuses a name registered twice", () => {
    expect(() => new ParserRegistry([csvStatementParser(), csvStatementParser()])).toThrow("registered twice")
  })

  it.each([[[]], [["97043"]], [["970436", "abc123"]]])("refuses the bank BINs %j", (bankBins) => {
    expect(() => new ParserRegistry([csvStatementParser({ bankBins })])).toThrow("six-digit bank BINs")
  })

  it("ships all five production Vietnamese bank statement parsers (DOS/Give#17, DOS/Give#527)", () => {
    expect(statementParsers.get("test-csv")).toBeUndefined()
    expect(statementParsers.forBank("970407").map((p) => p.name)).toEqual(["tcb-business"])
    expect(statementParsers.forBank("970422").map((p) => p.name)).toEqual(["mb-bank"])
    expect(statementParsers.forBank("970436").map((p) => p.name)).toEqual(["vietcombank"])
    expect(statementParsers.forBank("970418").map((p) => p.name)).toEqual(["bidv"])
    expect(statementParsers.forBank("970416").map((p) => p.name)).toEqual(["acb"])
    expect(statementParsers.forBank("970499")).toEqual([])

    const names = ["tcb-business", "mb-bank", "vietcombank", "bidv", "acb"]
    expect(new Set(names).size).toBe(names.length)
    for (const name of names) {
      const parser = statementParsers.get(name)
      expect(parser).toBeDefined()
      expect(parser!.hasStableRowId || parser!.hasRunningBalance).toBe(true)
    }
  })

  it("refuses cross-bank statement uploads across all new parsers", async () => {
    const samples: Record<string, Uint8Array> = {
      "tcb-business": tcbCsv(),
      "mb-bank": mbCsv(),
      vietcombank: vcbCsv(),
      bidv: bidvCsv(),
      acb: acbCsv(),
    }
    for (const parserName of ["mb-bank", "vietcombank", "bidv", "acb"]) {
      const parser = statementParsers.get(parserName)!
      for (const [sampleBank, file] of Object.entries(samples)) {
        if (sampleBank === parserName) continue
        await expect(parser.parse(file)).rejects.toThrow("STATEMENT_PARSE_FAILED")
      }
    }
  })
})
