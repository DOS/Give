import { describe, expect, it } from "vitest"

import {
  batchExportFilename,
  batchExportHref,
  batchInspectorHref,
  buildStatementBatchAuditCsv,
  canAccessStatementBatch,
  classifyBatchState,
  computeAccountFreshness,
  computeBatchKpis,
  countActiveBatchRowFilters,
  countActiveStatementHubFilters,
  EXPORT_AUDIT_ROW_COLUMNS,
  filterStatementBatches,
  hasActiveBatchRowFilters,
  hasActiveStatementHubFilters,
  listBatchAuditExportRows,
  listBatchRowsPage,
  listHubBatches,
  loadBatchKpiSummary,
  parseBatchInspectorFilters,
  parseStatementHubFilters,
  STATEMENT_BATCH_AUDIT_CSV_HEADERS,
  STATEMENT_BATCH_MAX_PAGE,
  statementHubHref,
  type BatchKpiRowSample,
  type StatementAuditExportRow,
} from "./statement-batches-workbench"
import type { StatementBatch, UploadAccount } from "./statement-import"

import type { Db } from "./campaigns"
import { fakeDb, op, type Call, type Handler } from "@/test/fake-db"

function testDb(handler: Handler, calls?: Call[]): Db {
  return fakeDb(handler, calls) as unknown as Db
}

const OWNER_ID = "11111111-1111-4111-8111-111111111111"
const OTHER_ID = "22222222-2222-4222-8222-222222222222"
const ACCOUNT_A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"
const ACCOUNT_B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb"
const ACCOUNT_C = "cccccccc-cccc-4ccc-8ccc-cccccccccccc"
const BATCH_1 = "10000000-0000-4000-8000-000000000001"
const BATCH_2 = "10000000-0000-4000-8000-000000000002"
const BATCH_3 = "10000000-0000-4000-8000-000000000003"

function makeAccount(overrides: Partial<UploadAccount> = {}): UploadAccount {
  return {
    id: ACCOUNT_A,
    owner_user_id: OWNER_ID,
    bank_bin: "970436",
    account_number: "0011001234567",
    account_name: "NGUYEN VAN A",
    verification_status: "verified",
    ...overrides,
  }
}

function makeBatch(overrides: Partial<StatementBatch> = {}): StatementBatch {
  return {
    id: BATCH_1,
    batch_no: 12,
    receiving_account_id: ACCOUNT_A,
    parser: "vcb_csv",
    period_from: "2026-11-01",
    period_to: "2026-11-10",
    row_count: 10,
    staged_at: "2026-11-10T08:00:00.000Z",
    imported_at: "2026-11-10T08:01:00.000Z",
    ...overrides,
  }
}

describe("statement-batches-workbench hub filters and URL builders", () => {
  it("validates hub query params strictly against allowlists", () => {
    expect(parseStatementHubFilters({})).toEqual({ account: null, state: "all" })
    expect(
      parseStatementHubFilters({
        account: ACCOUNT_A.toUpperCase(),
        state: "waiting",
      })
    ).toEqual({ account: ACCOUNT_A, state: "waiting" })

    expect(
      parseStatementHubFilters({
        account: "not-a-uuid",
        state: "evil_state",
      })
    ).toEqual({ account: null, state: "all" })

    expect(
      parseStatementHubFilters({
        account: [ACCOUNT_B, ACCOUNT_A],
        state: ["imported", "waiting"],
      })
    ).toEqual({ account: ACCOUNT_B, state: "imported" })
  })

  it("builds canonical hub URLs and clears all params on reset", () => {
    expect(statementHubHref()).toBe("/quan-ly/sao-ke")
    expect(statementHubHref({ account: null, state: "all" })).toBe("/quan-ly/sao-ke")
    expect(statementHubHref({ account: ACCOUNT_A, state: "all" })).toBe(`/quan-ly/sao-ke?account=${ACCOUNT_A}`)
    expect(statementHubHref({ account: null, state: "waiting" })).toBe("/quan-ly/sao-ke?state=waiting")
    expect(statementHubHref({ account: ACCOUNT_A, state: "imported" })).toBe(
      `/quan-ly/sao-ke?account=${ACCOUNT_A}&state=imported`
    )
    expect(hasActiveStatementHubFilters({ account: null, state: "all" })).toBe(false)
    expect(hasActiveStatementHubFilters({ account: ACCOUNT_A, state: "all" })).toBe(true)
    expect(countActiveStatementHubFilters({ account: ACCOUNT_A, state: "waiting" })).toBe(2)
  })

  it("classifies and filters batches by account and processing state", () => {
    const b1 = makeBatch({ id: BATCH_1, receiving_account_id: ACCOUNT_A, imported_at: "2026-11-10T08:01:00.000Z" })
    const b2 = makeBatch({ id: BATCH_2, receiving_account_id: ACCOUNT_A, imported_at: "2026-11-09T08:01:00.000Z" })
    const b3 = makeBatch({ id: BATCH_3, receiving_account_id: ACCOUNT_B, imported_at: null })
    const waiting = new Map<string, number>([
      [BATCH_1, 3],
      [BATCH_2, 0],
      [BATCH_3, 0],
    ])

    expect(classifyBatchState(b1, 3)).toBe("waiting")
    expect(classifyBatchState(b2, 0)).toBe("imported")
    expect(classifyBatchState(b3, 0)).toBe("processing")

    expect(filterStatementBatches([b1, b2, b3], waiting, { account: null, state: "all" }).map((b) => b.id)).toEqual([
      BATCH_1,
      BATCH_2,
      BATCH_3,
    ])
    expect(
      filterStatementBatches([b1, b2, b3], waiting, { account: ACCOUNT_A, state: "waiting" }).map((b) => b.id)
    ).toEqual([BATCH_1])
    expect(
      filterStatementBatches([b1, b2, b3], waiting, { account: ACCOUNT_A, state: "imported" }).map((b) => b.id)
    ).toEqual([BATCH_2])
    expect(
      filterStatementBatches([b1, b2, b3], waiting, { account: null, state: "processing" }).map((b) => b.id)
    ).toEqual([BATCH_3])
  })
})

describe("computeAccountFreshness", () => {
  it("computes freshness tiers, last upload dates, and waiting row counts for verified accounts only", () => {
    const now = new Date("2026-11-20T12:00:00.000Z")
    const accounts: UploadAccount[] = [
      makeAccount({ id: ACCOUNT_A, owner_user_id: OWNER_ID, verification_status: "verified" }),
      makeAccount({
        id: ACCOUNT_B,
        owner_user_id: OTHER_ID,
        verification_status: "verified",
        account_number: "99998888",
      }),
      makeAccount({
        id: ACCOUNT_C,
        owner_user_id: OWNER_ID,
        verification_status: "verified",
        account_number: "77776666",
      }),
      makeAccount({ id: "dddddddd-dddd-4ddd-8ddd-dddddddddddd", verification_status: "pending" }),
    ]
    const batches: StatementBatch[] = [
      makeBatch({
        id: BATCH_1,
        receiving_account_id: ACCOUNT_A,
        staged_at: "2026-11-18T10:00:00.000Z", // 2 days ago -> fresh
        period_to: "2026-11-18",
      }),
      makeBatch({
        id: BATCH_2,
        receiving_account_id: ACCOUNT_A,
        staged_at: "2026-11-01T10:00:00.000Z",
        period_to: "2026-11-01",
      }),
      makeBatch({
        id: BATCH_3,
        receiving_account_id: ACCOUNT_B,
        staged_at: "2026-10-01T10:00:00.000Z", // 50 days ago -> stale
        period_to: "2026-10-01",
      }),
    ]
    const waiting = new Map<string, number>([
      [BATCH_1, 2],
      [BATCH_2, 4],
      [BATCH_3, 1],
    ])

    const summary = computeAccountFreshness({
      accounts,
      batches,
      waitingCounts: waiting,
      viewerId: OWNER_ID,
      now,
    })

    expect(summary.verifiedAccountCount).toBe(3) // pending excluded
    expect(summary.staleOrNeverCount).toBe(2) // ACCOUNT_B (stale) + ACCOUNT_C (never)
    expect(summary.totalWaitingRows).toBe(7)

    const a = summary.items.find((i) => i.accountId === ACCOUNT_A)!
    expect(a.isOwn).toBe(true)
    expect(a.batchCount).toBe(2)
    expect(a.lastStagedAt).toBe("2026-11-18T10:00:00.000Z")
    expect(a.lastPeriodTo).toBe("2026-11-18")
    expect(a.waitingRowCount).toBe(6)
    expect(a.daysSinceLastUpload).toBe(2)
    expect(a.freshness).toBe("fresh")

    const b = summary.items.find((i) => i.accountId === ACCOUNT_B)!
    expect(b.isOwn).toBe(false)
    expect(b.freshness).toBe("stale")
    expect(b.waitingRowCount).toBe(1)

    const c = summary.items.find((i) => i.accountId === ACCOUNT_C)!
    expect(c.lastStagedAt).toBeNull()
    expect(c.freshness).toBe("never")
    expect(c.waitingRowCount).toBe(0)
    expect(c.batchCount).toBe(0)
    expect(summary.isWindowCapped).toBe(false)
    expect(summary.outsideWindowCount).toBe(0)
  })

  it("marks absent accounts as outside_window (not never / 0 rows) when the global 50-batch window is saturated", () => {
    const now = new Date("2026-11-20T12:00:00.000Z")
    const accounts: UploadAccount[] = [
      makeAccount({ id: ACCOUNT_A, owner_user_id: OWNER_ID, verification_status: "verified" }),
      makeAccount({
        id: ACCOUNT_B,
        owner_user_id: OWNER_ID,
        verification_status: "verified",
        account_number: "99998888",
      }),
    ]
    const recentBatches: StatementBatch[] = [
      makeBatch({
        id: BATCH_1,
        receiving_account_id: ACCOUNT_A,
        staged_at: "2026-11-19T10:00:00.000Z",
      }),
    ]

    const summary = computeAccountFreshness({
      accounts,
      batches: recentBatches,
      waitingCounts: new Map([[BATCH_1, 3]]),
      viewerId: OWNER_ID,
      isWindowCapped: true,
      windowLimit: 50,
      now,
    })

    expect(summary.isWindowCapped).toBe(true)
    expect(summary.windowLimit).toBe(50)
    expect(summary.outsideWindowCount).toBe(1)
    expect(summary.staleOrNeverCount).toBe(0)
    expect(summary.totalWaitingRows).toBe(3)

    const a = summary.items.find((i) => i.accountId === ACCOUNT_A)!
    expect(a.freshness).toBe("fresh")
    expect(a.waitingRowCount).toBe(3)

    const b = summary.items.find((i) => i.accountId === ACCOUNT_B)!
    expect(b.freshness).toBe("outside_window")
    expect(b.lastStagedAt).toBeNull()
    expect(b.waitingRowCount).toBeNull()
  })
})

describe("batch authorization, inspector filters, and KPI computation", () => {
  it("enforces owner-or-staff authorization strictly", () => {
    expect(canAccessStatementBatch({ owner_user_id: OWNER_ID }, OWNER_ID, false)).toBe(true)
    expect(canAccessStatementBatch({ owner_user_id: OWNER_ID }, OTHER_ID, false)).toBe(false)
    expect(canAccessStatementBatch(null, OTHER_ID, false)).toBe(false)
    expect(canAccessStatementBatch({ owner_user_id: OWNER_ID }, OTHER_ID, true)).toBe(true)
    expect(canAccessStatementBatch(null, OTHER_ID, true)).toBe(true)
  })

  it("parses inspector filters, clamps page bounds, and builds clean canonical URLs", () => {
    expect(parseBatchInspectorFilters({})).toEqual({ status: "all", direction: "all", page: 1 })
    expect(parseBatchInspectorFilters({ status: "ambiguous", direction: "in", page: "3" })).toEqual({
      status: "ambiguous",
      direction: "in",
      page: 3,
    })
    expect(parseBatchInspectorFilters({ status: "bad", direction: "sideways", page: "-5" })).toEqual({
      status: "all",
      direction: "all",
      page: 1,
    })
    expect(parseBatchInspectorFilters({ page: "999999" }).page).toBe(STATEMENT_BATCH_MAX_PAGE)

    expect(batchInspectorHref(BATCH_1)).toBe(`/quan-ly/sao-ke/${BATCH_1}`)
    expect(batchInspectorHref(BATCH_1, { status: "all", direction: "all", page: 1 })).toBe(`/quan-ly/sao-ke/${BATCH_1}`)
    expect(batchInspectorHref(BATCH_1, { status: "imported", direction: "out", page: 2 })).toBe(
      `/quan-ly/sao-ke/${BATCH_1}?status=imported&direction=out&page=2`
    )
    expect(batchExportHref(BATCH_1)).toBe(`/quan-ly/sao-ke/${BATCH_1}/export`)
    expect(batchExportHref(BATCH_1, { status: "ambiguous", direction: "in" })).toBe(
      `/quan-ly/sao-ke/${BATCH_1}/export?status=ambiguous&direction=in`
    )
    expect(batchExportFilename({ id: BATCH_1, batch_no: 42 })).toBe("sao-ke-kiem-toan-lan-42.csv")
    expect(batchExportFilename({ id: BATCH_1, batch_no: 42 }, { status: "not_a_transaction", direction: "out" })).toBe(
      "sao-ke-kiem-toan-lan-42-not-a-transaction-out.csv"
    )
    expect(hasActiveBatchRowFilters({ status: "all", direction: "all" })).toBe(false)
    expect(countActiveBatchRowFilters({ status: "imported", direction: "in" })).toBe(2)
  })

  it("computes batch VND in/out and outcome KPIs accurately", () => {
    const samples: BatchKpiRowSample[] = [
      { row_no: 1, direction: "in", amount: 500_000, asset: "VND", status: "imported" },
      { row_no: 2, direction: "in", amount: 300_000, asset: "VND", status: "ambiguous" },
      { row_no: 3, direction: "out", amount: 200_000, asset: "VND", status: "imported" },
      { row_no: 4, direction: "out", amount: 100_000, asset: "VND", status: "duplicate" },
      { row_no: 5, direction: "in", amount: 50_000, asset: "VND", status: "not_a_transaction" },
      { row_no: 6, direction: "in", amount: 10_000, asset: "USD", status: "ready" },
    ]

    const kpis = computeBatchKpis(samples)
    expect(kpis.totalRows).toBe(6)
    expect(kpis.inCount).toBe(4)
    expect(kpis.inAmountVnd).toBe(850_000)
    expect(kpis.outCount).toBe(2)
    expect(kpis.outAmountVnd).toBe(300_000)
    expect(kpis.netAmountVnd).toBe(550_000)
    expect(kpis.importedCount).toBe(2)
    expect(kpis.importedInVnd).toBe(500_000)
    expect(kpis.importedOutVnd).toBe(200_000)
    expect(kpis.ambiguousCount).toBe(1)
    expect(kpis.ambiguousAmountVnd).toBe(300_000)
    expect(kpis.duplicateCount).toBe(1)
    expect(kpis.notATransactionCount).toBe(1)
    expect(kpis.readyCount).toBe(1)
    expect(kpis.isTruncated).toBe(false)
  })
})

describe("bounded DB loaders and zero-PII CSV serialization", () => {
  it("listHubBatches keeps recentBatches independent of ?account=, reports isWindowCapped, and merges without duplicates", async () => {
    const calls: Call[] = []
    const db = testDb((call) => {
      const eqAccount = op(call, "eq")
      if (eqAccount?.[0] === "receiving_account_id") {
        return {
          data: [
            makeBatch({ id: BATCH_2, batch_no: 20, receiving_account_id: ACCOUNT_A }),
            makeBatch({ id: BATCH_3, batch_no: 5, receiving_account_id: ACCOUNT_A }),
          ],
        }
      }
      return {
        data: [
          makeBatch({ id: BATCH_1, batch_no: 30, receiving_account_id: ACCOUNT_B }),
          makeBatch({ id: BATCH_2, batch_no: 20, receiving_account_id: ACCOUNT_A }),
        ],
      }
    }, calls)

    const result = await listHubBatches(db, { limit: 2, accountId: ACCOUNT_A })
    expect(result.recentBatches.map((b) => b.id)).toEqual([BATCH_1, BATCH_2])
    expect(result.batches.map((b) => b.id)).toEqual([BATCH_1, BATCH_2, BATCH_3])
    expect(result.isWindowCapped).toBe(true)
    expect(result.windowLimit).toBe(2)

    const uncapped = await listHubBatches(db, { limit: 50, accountId: null })
    expect(uncapped.isWindowCapped).toBe(false)
    expect(uncapped.batches.map((b) => b.id)).toEqual([BATCH_1, BATCH_2])

    const failingDb = testDb(() => ({ error: { code: "57014", message: "timeout" } }))
    await expect(listHubBatches(failingDb)).rejects.toMatchObject({ code: "57014" })
  })

  it("listBatchRowsPage paginates 50 rows/page, applies filters, and handles PGRST103 out-of-range pages gracefully", async () => {
    const calls: Call[] = []
    const db = testDb((call) => {
      const range = op(call, "range") as [number, number] | undefined
      if (range && range[0] >= 50) {
        return { error: { code: "PGRST103", message: "Requested range not satisfiable" } }
      }
      const selectOpts = op(call, "select")?.[1] as { head?: boolean } | undefined
      if (selectOpts?.head) {
        return { count: 42 }
      }
      return {
        data: [
          {
            id: "row-1",
            import_batch_id: BATCH_1,
            row_no: 1,
            booked_at: "2026-11-10T04:00:00.000Z",
            booked_date_only: false,
            direction: "in",
            amount: "150000",
            description: "Ung ho",
            counterparty_name: "NGUYEN A",
            counterparty_account_masked: "****1234",
            balance_after: "500000",
            provider_tx_id: "FT1",
            status: "imported",
            ambiguous_reason: null,
            bank_transaction_id: "tx-1",
            duplicate_of_row_id: null,
            candidate_row_id: null,
            resolution: null,
            resolved_at: null,
            resolution_note: null,
          },
        ],
        count: 42,
      }
    }, calls)

    const page1 = await listBatchRowsPage(db, BATCH_1, { status: "imported", direction: "in", page: 1 })
    expect(page1.rows).toHaveLength(1)
    expect(page1.rows[0].amount).toBe(150_000)
    expect(page1.rows[0].balance_after).toBe(500_000)
    expect(page1.total).toBe(42)
    expect(page1.totalPages).toBe(1)
    expect(page1.isOutOfRange).toBe(false)

    // Out-of-range page triggers PGRST103 -> graceful fallback without throwing
    const page9 = await listBatchRowsPage(db, BATCH_1, { status: "imported", direction: "in", page: 9 })
    expect(page9.rows).toEqual([])
    expect(page9.total).toBe(42)
    expect(page9.totalPages).toBe(1)
    expect(page9.isOutOfRange).toBe(true)

    // PGRST103 with 0 matching rows (e.g. ?status=ambiguous&page=999) must set isOutOfRange: false
    const emptyFilterDb = testDb((call) => {
      const selectOpts = op(call, "select")?.[1] as { head?: boolean } | undefined
      if (selectOpts?.head) return { count: 0 }
      return { error: { code: "PGRST103", message: "Requested range not satisfiable" } }
    })
    const emptyPage999 = await listBatchRowsPage(emptyFilterDb, BATCH_1, {
      status: "ambiguous",
      direction: "all",
      page: 999,
    })
    expect(emptyPage999.rows).toEqual([])
    expect(emptyPage999.total).toBe(0)
    expect(emptyPage999.totalPages).toBe(1)
    expect(emptyPage999.isOutOfRange).toBe(false)

    // Non-PGRST103 DB errors still fail closed
    const brokenDb = testDb(() => ({ error: { code: "57014", message: "db down" } }))
    await expect(
      listBatchRowsPage(brokenDb, BATCH_1, { status: "all", direction: "all", page: 1 })
    ).rejects.toMatchObject({
      code: "57014",
    })
  })

  it("loadBatchKpiSummary scans deterministically, handles PGRST103, and fails closed on errors", async () => {
    const db = testDb((call) => {
      const [from] = op(call, "range") as [number, number]
      if (from === 0) {
        return {
          data: [
            { row_no: 1, direction: "in", amount: "200000", asset: "VND", status: "imported" },
            { row_no: 2, direction: "out", amount: "50000", asset: "VND", status: "ambiguous" },
          ],
        }
      }
      return { error: { code: "PGRST103", message: "range" } }
    })

    const summary = await loadBatchKpiSummary(db, BATCH_1, { pageSize: 2, maxRows: 4 })
    expect(summary.totalRows).toBe(2)
    expect(summary.inAmountVnd).toBe(200_000)
    expect(summary.outAmountVnd).toBe(50_000)
    expect(summary.ambiguousAmountVnd).toBe(50_000)
    expect(summary.isTruncated).toBe(false)

    const failingDb = testDb(() => ({ error: { code: "08006", message: "connection failed" } }))
    await expect(loadBatchKpiSummary(failingDb, BATCH_1)).rejects.toMatchObject({ code: "08006" })
  })

  it("listBatchAuditExportRows keyset-paginates on row_no, omits PII columns, survives mid-export status changes, and detects exact truncation", async () => {
    const calls: Call[] = []
    const makeRows = (dataset: StatementAuditExportRow[]) =>
      testDb((call) => {
        // Keyset pagination must never use offset .range(...)
        expect(op(call, "range")).toBeUndefined()
        const gtOp = op(call, "gt") as [string, number] | undefined
        const limitOp = op(call, "limit") as [number] | undefined
        const eqStatus = call.ops.find(([m, col]) => m === "eq" && col === "status")?.[2] as string | undefined

        const filtered = dataset.filter((row) => {
          if (eqStatus && row.status !== eqStatus) return false
          if (gtOp && gtOp[0] === "row_no" && row.row_no <= gtOp[1]) return false
          return true
        })
        const slice = limitOp ? filtered.slice(0, limitOp[0]) : filtered
        return { data: slice }
      }, calls)

    const buildRows = (
      count: number,
      status: StatementAuditExportRow["status"] = "imported"
    ): StatementAuditExportRow[] =>
      Array.from({ length: count }, (_, idx) => ({
        row_no: idx + 1,
        booked_at: "2026-11-10T04:00:00.000Z",
        direction: "in",
        amount: 100_000,
        asset: "VND",
        status,
        bank_transaction_id: `tx-${idx + 1}`,
        created_at: "2026-11-10T05:00:00.000Z",
      }))

    const exact = await listBatchAuditExportRows(
      makeRows(buildRows(4)),
      BATCH_1,
      { status: "all", direction: "all" },
      { pageSize: 2, maxRows: 4 }
    )
    expect(exact.rows.map((r) => r.row_no)).toEqual([1, 2, 3, 4])
    expect(exact.isTruncated).toBe(false)

    // Verify SQL projection strictly omits PII columns and uses keyset gt("row_no", ...) + limit(...)
    expect(calls.length).toBe(3) // 2 data pages + 1-row keyset lookahead
    expect(op(calls[1], "gt")).toEqual(["row_no", 2])
    expect(op(calls[2], "gt")).toEqual(["row_no", 4])
    expect(op(calls[2], "limit")).toEqual([1])
    for (const call of calls) {
      const sel = String(op(call, "select")?.[0] ?? "")
      expect(sel).not.toContain("description")
      expect(sel).not.toContain("counterparty_name")
      expect(sel).not.toContain("counterparty_account_masked")
      expect(sel).not.toContain("provider_tx_id")
      expect(sel).not.toContain("resolution_note")
    }
    expect(EXPORT_AUDIT_ROW_COLUMNS).toBe(
      "row_no, booked_at, direction, amount, asset, status, bank_transaction_id, created_at"
    )

    const over = await listBatchAuditExportRows(
      makeRows(buildRows(5)),
      BATCH_1,
      { status: "all", direction: "all" },
      { pageSize: 2, maxRows: 4 }
    )
    expect(over.rows.map((r) => r.row_no)).toEqual([1, 2, 3, 4])
    expect(over.isTruncated).toBe(true)

    // Mid-export mutation: finance staff resolves row_no=1 from ambiguous -> imported after page 1.
    // Keyset pagination (gt("row_no", 2)) must NOT skip row_no=3!
    const mutableRows = buildRows(4, "ambiguous")
    let fetchCount = 0
    const mutatingDb = testDb((call) => {
      fetchCount += 1
      const gtOp = op(call, "gt") as [string, number] | undefined
      const limitOp = op(call, "limit") as [number] | undefined
      if (fetchCount === 2) {
        // Resolve row 1 between page 1 and page 2
        mutableRows[0] = { ...mutableRows[0], status: "imported" }
      }
      const matching = mutableRows.filter(
        (r) => r.status === "ambiguous" && (!gtOp || (gtOp[0] === "row_no" && r.row_no > gtOp[1]))
      )
      return { data: limitOp ? matching.slice(0, limitOp[0]) : matching }
    })
    const midExport = await listBatchAuditExportRows(
      mutatingDb,
      BATCH_1,
      { status: "ambiguous", direction: "all" },
      { pageSize: 2, maxRows: 10 }
    )
    expect(midExport.rows.map((r) => r.row_no)).toEqual([1, 2, 3, 4])
    expect(midExport.isTruncated).toBe(false)
  })

  it("buildStatementBatchAuditCsv emits UTF-8 BOM, exact zero-PII headers, and DDE formula neutralization", () => {
    const rows: StatementAuditExportRow[] = [
      {
        row_no: 1,
        booked_at: "2026-11-10T04:00:00.000Z",
        direction: "in",
        amount: 250_000,
        asset: "VND",
        status: "imported",
        bank_transaction_id: '=HYPERLINK("http://evil")',
        created_at: "2026-11-10T05:00:00.000Z",
      },
      {
        row_no: 2,
        booked_at: "2026-11-10T06:00:00.000Z",
        direction: "out",
        amount: 75_000,
        asset: "VND",
        status: "ambiguous",
        bank_transaction_id: null,
        created_at: "2026-11-10T06:05:00.000Z",
      },
    ]

    const csv = buildStatementBatchAuditCsv(rows)
    expect(csv.startsWith("\uFEFF")).toBe(true)
    const lines = csv.slice(1).split("\r\n")
    expect(lines[0]).toBe(STATEMENT_BATCH_AUDIT_CSV_HEADERS.join(","))
    expect(lines[0]).toBe("row_number,booked_at,direction,amount,currency,status,bank_transaction_id,created_at")
    expect(lines[1]).toContain('"\'=HYPERLINK(""http://evil"")"')
    expect(lines[2]).toBe("2,2026-11-10T06:00:00.000Z,out,75000,VND,ambiguous,,2026-11-10T06:05:00.000Z")
  })
})
