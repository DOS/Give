import { readFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

import { describe, expect, it } from "vitest"

import type { Db } from "@/lib/campaigns"
import {
  STATEMENT_CSV_HEADERS,
  STATEMENT_EXPORT_BATCH_SIZE,
  STATEMENT_EXPORT_MAX_ROWS,
  type StatementCursor,
  type StatementRow,
} from "@/lib/statement"
import { fakeDb, op, type Call } from "@/test/fake-db"

import { loadPublicStatementCsvSnapshot } from "./statement-snapshot"

const CAMPAIGN_ID = "33333333-3333-4333-8333-333333333333"

function statementRow(overrides: Partial<StatementRow> = {}): StatementRow {
  return {
    id: "tx-1",
    direction: "in",
    asset: "VND",
    amount: 500_000,
    booked_at: "2026-11-10T02:30:00.000Z",
    booked_date_only: false,
    after_close: false,
    matched: true,
    counterparty_account_masked: null,
    explained: null,
    purpose: null,
    category: null,
    recipient: null,
    is_refund: null,
    explained_at: null,
    donor_name: "Cô Ba",
    donor_anonymous: false,
    in_explanation: null,
    in_explained_at: null,
    own_transfer_id: null,
    own_transfer_at: null,
    own_transfer_label: null,
    return_of: null,
    returned_by: null,
    returned_at: null,
    return_bank_fee: null,
    milestone_id: null,
    ...overrides,
  }
}

function parseKeysetOr(filter: string | undefined): StatementCursor | null {
  if (!filter) return null
  const match = filter.match(
    /^booked_at\.lt\."((?:\\.|[^"\\])*)",and\(booked_at\.eq\."((?:\\.|[^"\\])*)",id\.lt\."((?:\\.|[^"\\])*)"\)$/
  )
  if (!match || match[1] !== match[2]) throw new Error(`unexpected keyset .or() filter: ${filter}`)
  const unquote = (raw: string) => raw.replaceAll('\\"', '"').replaceAll("\\\\", "\\")
  return { booked_at: unquote(match[1]), id: unquote(match[3]) }
}

function compareStatementDesc(a: Pick<StatementRow, "booked_at" | "id">, b: Pick<StatementRow, "booked_at" | "id">) {
  const timeDiff = Date.parse(b.booked_at) - Date.parse(a.booked_at)
  if (timeDiff !== 0) return timeDiff
  if (a.id === b.id) return 0
  return a.id < b.id ? 1 : -1
}

function queryStatementDataset(dataset: readonly StatementRow[], call: Call): StatementRow[] {
  let rows = [...dataset]
  for (const [, rawOr] of call.ops.filter(([name]) => name === "or")) {
    const cursor = parseKeysetOr(String(rawOr))
    if (cursor) {
      const cursorTime = Date.parse(cursor.booked_at)
      rows = rows.filter((r) => {
        const rowTime = Date.parse(r.booked_at)
        return rowTime < cursorTime || (rowTime === cursorTime && r.id < cursor.id)
      })
    }
  }
  rows.sort(compareStatementDesc)
  const limit = op(call, "limit")?.[0] as number | undefined
  return limit != null ? rows.slice(0, limit) : rows
}

function makeSortedRows(count: number, customize?: (idx: number) => Partial<StatementRow>): StatementRow[] {
  const baseMs = Date.parse("2026-11-30T12:00:00.000Z")
  return Array.from({ length: count }, (_, idx) => {
    const rank = count - idx
    return statementRow({
      id: `tx-${String(rank).padStart(6, "0")}`,
      booked_at: new Date(baseMs - idx * 60_000).toISOString(),
      amount: 1_000 + idx,
      ...(customize ? customize(idx) : {}),
    })
  })
}

describe("loadPublicStatementCsvSnapshot (DOS/Give#707)", () => {
  it("guards statement-snapshot.ts with server-only and never touches dbService, cookies, or getSession", () => {
    const source = readFileSync(join(dirname(fileURLToPath(import.meta.url)), "statement-snapshot.ts"), "utf8")
    const codeOnly = source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/[^\n]*/g, "")
    expect(source).toMatch(/^import "server-only"/m)
    expect(codeOnly).not.toMatch(/\bdbService\b/)
    expect(codeOnly).not.toMatch(/\bcookies\b/)
    expect(codeOnly).not.toMatch(/\bgetSession\b/)
    expect(codeOnly).not.toMatch(/next\/headers/)
    expect(codeOnly).not.toMatch(/@\/lib\/supabase/)
  })

  it("paginates via multi-page keyset cursor, deduplicates rows, and preserves UTF-8 BOM + exact CSV headers", async () => {
    const dataset = makeSortedRows(12)
    const calls: Call[] = []
    const db = fakeDb((call) => {
      if (call.target === "public_statement") {
        return { data: queryStatementDataset(dataset, call) }
      }
      return undefined
    }, calls) as unknown as Db

    const snapshot = await loadPublicStatementCsvSnapshot(db, CAMPAIGN_ID, { maxRows: 20, batchSize: 5 })

    expect(snapshot.exportedRowCount).toBe(12)
    expect(snapshot.maxRows).toBe(20)
    expect(snapshot.truncated).toBe(false)
    expect(calls).toHaveLength(3)

    expect(snapshot.csv.startsWith("\uFEFF")).toBe(true)
    const lines = snapshot.csv.slice(1).split("\r\n")
    expect(lines).toHaveLength(13)
    expect(lines[0]).toBe(STATEMENT_CSV_HEADERS.join(","))
    expect(lines[1].split(",")[3]).toBe("1000")
    expect(lines[12].split(",")[3]).toBe("1011")
  })

  it("sets truncated = false at exact maxRows boundary and truncated = true when > maxRows exist", async () => {
    const exactDataset = makeSortedRows(10)
    const exactDb = fakeDb((call) => {
      if (call.target === "public_statement") {
        return { data: queryStatementDataset(exactDataset, call) }
      }
      return undefined
    }) as unknown as Db

    const exact = await loadPublicStatementCsvSnapshot(exactDb, CAMPAIGN_ID, { maxRows: 10, batchSize: 4 })
    expect(exact.exportedRowCount).toBe(10)
    expect(exact.maxRows).toBe(10)
    expect(exact.truncated).toBe(false)

    const overDataset = makeSortedRows(11)
    const overDb = fakeDb((call) => {
      if (call.target === "public_statement") {
        return { data: queryStatementDataset(overDataset, call) }
      }
      return undefined
    }) as unknown as Db

    const over = await loadPublicStatementCsvSnapshot(overDb, CAMPAIGN_ID, { maxRows: 10, batchSize: 4 })
    expect(over.exportedRowCount).toBe(10)
    expect(over.maxRows).toBe(10)
    expect(over.truncated).toBe(true)
    expect(over.csv.slice(1).split("\r\n")).toHaveLength(11)
  })

  it("stops cleanly on a stagnant / non-advancing cursor and marks snapshot truncated", async () => {
    const repeated = makeSortedRows(6)
    let calls = 0
    const db = fakeDb((call) => {
      if (call.target === "public_statement") {
        calls += 1
        return { data: repeated }
      }
      return undefined
    }) as unknown as Db

    const snapshot = await loadPublicStatementCsvSnapshot(db, CAMPAIGN_ID, { maxRows: 20, batchSize: 5 })

    expect(calls).toBe(2)
    expect(snapshot.exportedRowCount).toBe(5)
    expect(snapshot.truncated).toBe(true)
    expect(snapshot.csv.slice(1).split("\r\n")).toHaveLength(6)
  })

  it("chunks returned-transfer pair queries in batches of 100 and enriches CSV rows cleanly", async () => {
    const returnedRows = makeSortedRows(125, (i) => ({
      id: `in-${String(125 - i).padStart(4, "0")}`,
      direction: "in",
      matched: false,
      return_of: `out-${i}`,
      returned_at: "2026-11-29T05:00:00.000Z",
      return_bank_fee: 5_000,
      donor_name: null,
      donor_anonymous: null,
    }))
    const pairBatchSizes: number[] = []
    const db = fakeDb((call) => {
      if (call.target === "public_statement") {
        const inArgs = op(call, "in")?.[1] as string[] | undefined
        if (inArgs) {
          pairBatchSizes.push(inArgs.length)
          return {
            data: inArgs.map((id) => ({
              id,
              direction: "out",
              is_refund: false,
              amount: 100_000,
              booked_at: "2026-11-28T05:00:00.000Z",
            })),
          }
        }
        return { data: queryStatementDataset(returnedRows, call) }
      }
      return undefined
    }) as unknown as Db

    const snapshot = await loadPublicStatementCsvSnapshot(db, CAMPAIGN_ID, { maxRows: 200, batchSize: 100 })

    expect(snapshot.exportedRowCount).toBe(125)
    expect(snapshot.truncated).toBe(false)
    expect(pairBatchSizes).toEqual([100, 25])
    expect(snapshot.csv).toContain("Ngân hàng trả lại khoản chi")
    expect(snapshot.csv.slice(1).split("\r\n")).toHaveLength(126)
  })

  it("degrades gracefully when returned-transfer pair lookup errors without dropping statement rows", async () => {
    const returnedRows = makeSortedRows(105, (i) => ({
      id: `in-${String(105 - i).padStart(4, "0")}`,
      direction: "in",
      matched: false,
      return_of: `out-${i}`,
      donor_name: null,
      donor_anonymous: null,
    }))
    const pairBatchSizes: number[] = []
    const db = fakeDb((call) => {
      if (call.target === "public_statement") {
        const inArgs = op(call, "in")?.[1] as string[] | undefined
        if (inArgs) {
          pairBatchSizes.push(inArgs.length)
          return { error: { code: "57014", message: "pair lookup timeout" } }
        }
        return { data: queryStatementDataset(returnedRows, call) }
      }
      return undefined
    }) as unknown as Db

    const snapshot = await loadPublicStatementCsvSnapshot(db, CAMPAIGN_ID, { maxRows: 200, batchSize: 100 })

    expect(pairBatchSizes).toEqual([100, 5])
    expect(snapshot.exportedRowCount).toBe(105)
    expect(snapshot.truncated).toBe(false)
    expect(snapshot.csv).toContain("Tiền chiến dịch đã chuyển đi quay về")
    expect(snapshot.csv.slice(1).split("\r\n")).toHaveLength(106)
  })

  it("returns header-only CSV with exportedRowCount = 0 and truncated = false for an empty campaign", async () => {
    const db = fakeDb((call) => {
      if (call.target === "public_statement") return { data: [] }
      return undefined
    }) as unknown as Db

    const snapshot = await loadPublicStatementCsvSnapshot(db, CAMPAIGN_ID)

    expect(snapshot.exportedRowCount).toBe(0)
    expect(snapshot.maxRows).toBe(STATEMENT_EXPORT_MAX_ROWS)
    expect(snapshot.truncated).toBe(false)
    expect(snapshot.csv).toBe(`\uFEFF${STATEMENT_CSV_HEADERS.join(",")}`)
  })

  it("deduplicates overlapping IDs across pages while continuing pagination to completion", async () => {
    const all = makeSortedRows(7)
    let page = 0
    const db = fakeDb((call) => {
      if (call.target === "public_statement") {
        page += 1
        // Batch size = 4 -> listStatementKeyset requests limit = 5 (4 + 1 lookahead)
        if (page === 1) return { data: [all[0], all[1], all[2], all[3], all[4]] }
        // Page 2 overlaps with all[2], all[3] from page 1 plus new all[4], all[5] + lookahead all[6]
        if (page === 2) return { data: [all[2], all[3], all[4], all[5], all[6]] }
        // Page 3 overlaps with all[5] plus final row all[6] (no more rows)
        return { data: [all[5], all[6]] }
      }
      return undefined
    }) as unknown as Db

    const snapshot = await loadPublicStatementCsvSnapshot(db, CAMPAIGN_ID, { maxRows: 20, batchSize: 4 })

    expect(page).toBe(3)
    expect(snapshot.exportedRowCount).toBe(7)
    expect(snapshot.truncated).toBe(false)
    const dataLines = snapshot.csv.slice(1).split("\r\n").slice(1)
    expect(dataLines).toHaveLength(7)
    const amounts = dataLines.map((line) => line.split(",")[3])
    expect(amounts).toEqual(["1000", "1001", "1002", "1003", "1004", "1005", "1006"])
  })

  it("clamps invalid, non-positive, NaN, and oversized maxRows/batchSize options safely", async () => {
    const dataset = makeSortedRows(3)

    const zeroCalls: Call[] = []
    const zeroDb = fakeDb((call) => {
      if (call.target === "public_statement") return { data: queryStatementDataset(dataset, call) }
      return undefined
    }, zeroCalls) as unknown as Db
    const zero = await loadPublicStatementCsvSnapshot(zeroDb, CAMPAIGN_ID, { maxRows: 0, batchSize: -5 })
    expect(zero.maxRows).toBe(1)
    expect(zero.exportedRowCount).toBe(1)
    expect(zero.truncated).toBe(true)
    // batchSize clamped to 1 -> listStatementKeyset requests limit = 1 + 1 = 2
    expect(op(zeroCalls[0], "limit")).toEqual([2])

    const nanCalls: Call[] = []
    const nanDb = fakeDb((call) => {
      if (call.target === "public_statement") return { data: queryStatementDataset(dataset, call) }
      return undefined
    }, nanCalls) as unknown as Db
    const nanOptions = { maxRows: Number.NaN, batchSize: Number.NaN }
    const nan = await loadPublicStatementCsvSnapshot(nanDb, CAMPAIGN_ID, nanOptions)
    expect(nan.maxRows).toBe(STATEMENT_EXPORT_MAX_ROWS)
    expect(nan.exportedRowCount).toBe(3)
    expect(nan.truncated).toBe(false)
    expect(op(nanCalls[0], "limit")).toEqual([STATEMENT_EXPORT_BATCH_SIZE + 1])

    const hugeCalls: Call[] = []
    const hugeDb = fakeDb((call) => {
      if (call.target === "public_statement") return { data: queryStatementDataset(dataset, call) }
      return undefined
    }, hugeCalls) as unknown as Db
    const huge = await loadPublicStatementCsvSnapshot(hugeDb, CAMPAIGN_ID, { maxRows: 99_999, batchSize: 99_999 })
    expect(huge.maxRows).toBe(STATEMENT_EXPORT_MAX_ROWS)
    expect(huge.exportedRowCount).toBe(3)
    expect(huge.truncated).toBe(false)
    expect(op(hugeCalls[0], "limit")).toEqual([STATEMENT_EXPORT_BATCH_SIZE + 1])
  })

  it("propagates listStatementKeyset DB errors so callers fail closed instead of emitting fake empty CSVs", async () => {
    const db = fakeDb(() => ({ error: { code: "57014", message: "statement query timeout" } })) as unknown as Db

    await expect(loadPublicStatementCsvSnapshot(db, CAMPAIGN_ID)).rejects.toEqual({
      code: "57014",
      message: "statement query timeout",
    })
  })
})
