import { describe, expect, it, vi } from "vitest"

import { buildTingeeSlaCsv, TINGEE_SLA_CSV_HEADERS, tingeeSlaExportFilename } from "@/app/admin/inbound/tingee-sla-csv"
import type { Db } from "@/lib/campaigns"
import { FINANCE_ROLES } from "@/lib/receiving-accounts"
import { fakeDb, op, type Call, type Handler } from "@/test/fake-db"

import {
  computePercentileSeconds,
  computeSlaRate,
  createEmptyTingeeSlaMetrics,
  fetchTingeeSlaMetrics,
  TINGEE_SLA_BATCH_CONCURRENCY,
  TINGEE_SLA_TARGET_SECONDS,
  TingeeSlaAccessError,
} from "../sla-metrics"

const NOW = new Date("2026-12-18T12:00:00.000Z")

function hoursAgo(hours: number): string {
  return new Date(NOW.getTime() - hours * 60 * 60 * 1_000).toISOString()
}

function secondsAfter(iso: string, seconds: number): string {
  return new Date(Date.parse(iso) + seconds * 1_000).toISOString()
}

function makeDb(handler: Handler, log: Call[] = []): Db {
  return fakeDb(handler, log) as unknown as Db
}

type AsyncResult = { data?: unknown; error?: { code?: string; message?: string } | null; count?: number | null }
type AsyncHandler = (call: Call) => Promise<AsyncResult | undefined> | AsyncResult | undefined

function makeAsyncDb(handler: AsyncHandler, log: Call[] = []): Db {
  const run = async (call: Call): Promise<AsyncResult> => {
    log.push(call)
    const result = (await handler(call)) ?? {}
    return { data: result.data ?? null, error: result.error ?? null, count: result.count ?? null }
  }
  const chain = (target: string, ops: Call["ops"] = []) => {
    const call: Call = { target, ops }
    const builder: Record<string, unknown> = {}
    for (const opName of ["select", "eq", "gte", "in", "is", "order", "limit", "range"]) {
      builder[opName] = (...args: unknown[]) => {
        call.ops.push([opName, ...args])
        return builder
      }
    }
    builder.then = (resolve: (value: AsyncResult) => unknown, reject: (reason: unknown) => unknown) =>
      run(call).then(resolve, reject)
    return builder
  }
  return {
    from: (table: string) => chain(table),
    rpc: (fn: string, args: unknown) => chain(`rpc:${fn}`, [["args", args]]),
  } as unknown as Db
}

describe("Tingee SLA metrics pure helpers", () => {
  it("computes percentiles accurately including empty, single, even, and odd samples", () => {
    expect(computePercentileSeconds([], 0.5)).toBeNull()
    expect(computePercentileSeconds([Number.NaN, -5], 0.5)).toBeNull()
    expect(computePercentileSeconds([12.34], 0.5)).toBe(12.3)
    expect(computePercentileSeconds([12.34], 0.95)).toBe(12.3)
    expect(computePercentileSeconds([10, 20], 0.5)).toBe(15)
    expect(computePercentileSeconds([10, 20], 0.95)).toBe(19.5)
    expect(computePercentileSeconds([40, 10, 30, 20], 0.5)).toBe(25)
    expect(computePercentileSeconds([40, 10, 30, 20], 0.95)).toBe(38.5)
  })

  it("computes bounded SLA rates cleanly and returns null when denominator is zero", () => {
    expect(computeSlaRate(0, 0)).toBeNull()
    expect(computeSlaRate(3, 4)).toBe(0.75)
    expect(computeSlaRate(2, 3)).toBe(0.6667)
    expect(computeSlaRate(10, 4)).toBe(1)
  })
})

describe("fetchTingeeSlaMetrics (DOS/Give#892)", () => {
  it("rejects unauthorized callers via isFinanceOrAdminStrict BEFORE touching any data table", async () => {
    const calls: Call[] = []
    const db = makeDb((call) => {
      if (call.target === "rpc:is_admin") return { data: false }
      return undefined
    }, calls)

    await expect(fetchTingeeSlaMetrics(db, { now: NOW, isConfigured: () => true })).rejects.toBeInstanceOf(
      TingeeSlaAccessError
    )
    expect(calls.map((c) => c.target)).toEqual(["rpc:is_admin"])
    expect(op(calls[0], "args")).toEqual([{ p_roles: [...FINANCE_ROLES] }])
  })

  it("degrades cleanly in Safe Mode without querying optional M2 tables", async () => {
    const calls: Call[] = []
    const db = makeDb((call) => {
      if (call.target === "rpc:is_admin") return { data: true }
      return undefined
    }, calls)

    const result = await fetchTingeeSlaMetrics(db, { now: NOW, isConfigured: () => false })
    expect(result.availability).toBe("safe_mode")
    expect(result.errorCode).toBeNull()
    expect(result.missingTables).toEqual([])
    expect(result.links.total).toBe(0)
    expect(result.alerts.openCount).toBe(0)
    expect(result.windows["7d"].incomingCount).toBe(0)
    expect(result.windows["7d"].autoMatchRate).toBeNull()
    expect(result.windows["7d"].latency.p50Seconds).toBeNull()
    expect(result.windows["7d"].latency.p95Seconds).toBeNull()
    expect(result.windows["7d"].latency.withinSlaRate).toBeNull()
    expect(calls.map((c) => c.target)).toEqual(["rpc:is_admin"])
  })

  it("handles zero-data live state honestly with null rates and null latency percentiles", async () => {
    const calls: Call[] = []
    const db = makeDb((call) => {
      if (call.target === "rpc:is_admin") return { data: true }
      if (call.target === "tingee_reconcile_alerts") return { data: [], count: 0 }
      return { data: [] }
    }, calls)

    const result = await fetchTingeeSlaMetrics(db, { now: NOW, isConfigured: () => true })
    expect(result.availability).toBe("live")
    expect(result.links.total).toBe(0)
    expect(result.alerts.openCount).toBe(0)
    expect(result.windows["7d"].incomingCount).toBe(0)
    expect(result.windows["7d"].autoMatchRate).toBeNull()
    expect(result.windows["7d"].latency.sampleCount).toBe(0)
    expect(result.windows["7d"].latency.p50Seconds).toBeNull()
    expect(result.windows["7d"].latency.p95Seconds).toBeNull()
    expect(result.windows["7d"].latency.withinSlaRate).toBeNull()
    expect(result.windows["30d"].incomingCount).toBe(0)

    // Verify strict zero-PII column lists on every table queried
    const linksCall = calls.find((c) => c.target === "tingee_links")
    expect(op(linksCall, "select")?.[0]).toBe("id, link_mode, status")
    expect(String(op(linksCall, "select")?.[0])).not.toContain("session_nonce")
    expect(String(op(linksCall, "select")?.[0])).not.toContain("account_number")

    const txCall = calls.find((c) => c.target === "bank_transactions")
    expect(op(txCall, "select")?.[0]).toBe("id, booked_at, booked_date_only, recorded_at, source")
    expect(String(op(txCall, "select")?.[0])).not.toContain("description")
    expect(String(op(txCall, "select")?.[0])).not.toContain("counterparty")
    expect(String(op(txCall, "select")?.[0])).not.toContain("raw")

    // Zero transactions => should not issue unnecessary sources/matches batch queries
    expect(calls.some((c) => c.target === "bank_transaction_sources")).toBe(false)
    expect(calls.some((c) => c.target === "transaction_matches")).toBe(false)
  })

  it("computes link health, alerts, 7d/30d auto-match rates, p50/p95 latency, and source coverage accurately", async () => {
    const t1 = hoursAgo(2) // 7d: Tingee webhook auto-match, 10s latency (<= 60s)
    const t2 = hoursAgo(24) // 7d: Tingee webhook auto-match, 30s latency (<= 60s), also cross-paired with statement
    const t3 = hoursAgo(48) // 7d: Tingee reconcile auto-match, 90s latency (> 60s)
    const t4 = hoursAgo(72) // 7d: Tingee webhook manual match (not included in auto-match latency)
    const t5 = hoursAgo(96) // 7d: Statement-only auto-match (not included in Tingee latency)
    const t6 = hoursAgo(120) // 7d: Tingee webhook clock skew (-3s -> clamped to 0s, <= 60s)
    const t7 = hoursAgo(140) // 7d: Date-only statement row paired with Tingee (excluded from latency, counts as cross-paired)
    const t8 = hoursAgo(10 * 24) // 30d only: Tingee webhook auto-match, 20s latency (<= 60s)
    const t9 = hoursAgo(15 * 24) // 30d only: Tingee webhook unmatched

    const calls: Call[] = []
    const db = makeDb((call) => {
      if (call.target === "rpc:is_admin") return { data: true }
      if (call.target === "tingee_links") {
        return {
          data: [
            { id: "l1", link_mode: "real_account", status: "active" },
            { id: "l2", link_mode: "real_account", status: "pending" },
            { id: "l3", link_mode: "real_account", status: "failed" },
            { id: "l4", link_mode: "va", status: "active" },
            { id: "l5", link_mode: "va", status: "active" },
            { id: "l6", link_mode: "va", status: "unlinked" },
            { id: "l7", link_mode: "real_account", status: "paused" },
          ],
        }
      }
      if (call.target === "tingee_reconcile_alerts") {
        return {
          data: [
            { id: "a1", severity: "error" },
            { id: "a2", severity: "warning" },
            { id: "a3", severity: "error" },
          ],
          count: 3,
        }
      }
      if (call.target === "bank_transactions") {
        return {
          data: [
            { id: "tx1", booked_at: t1, booked_date_only: false, recorded_at: secondsAfter(t1, 10), source: "webhook" },
            { id: "tx2", booked_at: t2, booked_date_only: false, recorded_at: secondsAfter(t2, 30), source: "webhook" },
            {
              id: "tx3",
              booked_at: t3,
              booked_date_only: false,
              recorded_at: secondsAfter(t3, 90),
              source: "api_poll",
            },
            { id: "tx4", booked_at: t4, booked_date_only: false, recorded_at: secondsAfter(t4, 5), source: "webhook" },
            {
              id: "tx5",
              booked_at: t5,
              booked_date_only: false,
              recorded_at: secondsAfter(t5, 500),
              source: "statement_import",
            },
            { id: "tx6", booked_at: t6, booked_date_only: false, recorded_at: secondsAfter(t6, -3), source: "webhook" },
            {
              id: "tx7",
              booked_at: t7,
              booked_date_only: true,
              recorded_at: secondsAfter(t7, 10_000),
              source: "statement_import",
            },
            { id: "tx8", booked_at: t8, booked_date_only: false, recorded_at: secondsAfter(t8, 20), source: "webhook" },
            { id: "tx9", booked_at: t9, booked_date_only: false, recorded_at: secondsAfter(t9, 15), source: "webhook" },
          ],
        }
      }
      if (call.target === "bank_transaction_sources") {
        const requested = new Set((op(call, "in")?.[1] as string[]) ?? [])
        const allSources = [
          { bank_transaction_id: "tx1", source: "tingee", via: "webhook", created_at: secondsAfter(t1, 8) },
          { bank_transaction_id: "tx2", source: "tingee", via: "webhook", created_at: secondsAfter(t2, 25) },
          { bank_transaction_id: "tx2", source: "statement_import", via: "statement_import", created_at: hoursAgo(10) },
          { bank_transaction_id: "tx3", source: "tingee", via: "reconcile", created_at: secondsAfter(t3, 85) },
          { bank_transaction_id: "tx4", source: "tingee", via: "webhook", created_at: secondsAfter(t4, 4) },
          { bank_transaction_id: "tx5", source: "statement_import", via: "statement_import", created_at: hoursAgo(90) },
          { bank_transaction_id: "tx6", source: "tingee", via: "webhook", created_at: secondsAfter(t6, 1) },
          // tx7 has only a tingee row in bank_transaction_sources, while tx.source is statement_import -> cross-paired!
          { bank_transaction_id: "tx7", source: "tingee", via: "reconcile", created_at: hoursAgo(120) },
          { bank_transaction_id: "tx8", source: "tingee", via: "webhook", created_at: secondsAfter(t8, 18) },
          { bank_transaction_id: "tx9", source: "tingee", via: "webhook", created_at: secondsAfter(t9, 12) },
        ]
        return { data: allSources.filter((s) => requested.has(s.bank_transaction_id)) }
      }
      if (call.target === "transaction_matches") {
        const requested = new Set((op(call, "in")?.[1] as string[]) ?? [])
        const allMatches = [
          { bank_transaction_id: "tx1", matched_by: "auto_reference", matched_at: secondsAfter(t1, 10) },
          { bank_transaction_id: "tx2", matched_by: "auto_reference", matched_at: secondsAfter(t2, 30) },
          { bank_transaction_id: "tx3", matched_by: "auto_reference", matched_at: secondsAfter(t3, 90) },
          { bank_transaction_id: "tx4", matched_by: "manual", matched_at: secondsAfter(t4, 300) },
          { bank_transaction_id: "tx5", matched_by: "auto_reference", matched_at: secondsAfter(t5, 500) },
          { bank_transaction_id: "tx6", matched_by: "auto_reference", matched_at: secondsAfter(t6, -3) },
          { bank_transaction_id: "tx7", matched_by: "auto_reference", matched_at: secondsAfter(t7, 10_000) },
          { bank_transaction_id: "tx8", matched_by: "auto_reference", matched_at: secondsAfter(t8, 20) },
        ]
        return { data: allMatches.filter((m) => requested.has(m.bank_transaction_id)) }
      }
      return { data: [] }
    }, calls)

    // Exercise batching with inBatchSize = 4 across 9 transactions (3 chunks per table)
    const metrics = await fetchTingeeSlaMetrics(db, { now: NOW, isConfigured: () => true, inBatchSize: 4 })

    expect(metrics.availability).toBe("live")
    expect(metrics.links).toEqual({
      total: 7,
      active: 3,
      pending: 1,
      failed: 1,
      paused: 2,
      byMode: {
        realAccount: { total: 4, active: 1, pending: 1, failed: 1, paused: 1 },
        va: { total: 3, active: 2, pending: 0, failed: 0, paused: 1 },
      },
      isTruncated: false,
    })
    expect(metrics.alerts).toEqual({
      openCount: 3,
      errorCount: 2,
      warningCount: 1,
      isTruncated: false,
    })

    // 7d window: tx1..tx7 (7 incoming, 6 auto_reference, 1 manual, 0 unmatched)
    const w7 = metrics.windows["7d"]
    expect(w7.incomingCount).toBe(7)
    expect(w7.tingeeIncomingCount).toBe(6)
    expect(w7.matchedCount).toBe(7)
    expect(w7.autoMatchedCount).toBe(6)
    expect(w7.manualMatchedCount).toBe(1)
    expect(w7.unmatchedCount).toBe(0)
    expect(w7.autoMatchRate).toBe(0.8571)
    expect(w7.autoShareOfMatchedRate).toBe(0.8571)
    // Latency samples in 7d: tx6 (0s), tx1 (10s), tx2 (30s), tx3 (90s)
    // tx4 is manual, tx5 is statement_import only, tx7 is booked_date_only + statement_import
    expect(w7.latency).toEqual({
      sampleCount: 4,
      p50Seconds: 20, // median([0, 10, 30, 90]) = 20
      p95Seconds: 81, // R-7 p95 of [0, 10, 30, 90]: idx=2.85 => 30 + 0.85*(90-30) = 81
      withinSlaCount: 3,
      withinSlaRate: 0.75,
      targetSeconds: TINGEE_SLA_TARGET_SECONDS,
    })
    expect(w7.sourceCoverage).toEqual({
      tingeeOnly: 4, // tx1, tx3, tx4, tx6
      statementOnly: 1, // tx5
      crossPaired: 2, // tx2, tx7
      other: 0,
      tingeeViaWebhook: 4, // tx1, tx2, tx4, tx6
      tingeeViaReconcile: 2, // tx3, tx7
    })

    // 30d window: tx1..tx9 (9 incoming, 7 auto, 1 manual, 1 unmatched)
    const w30 = metrics.windows["30d"]
    expect(w30.incomingCount).toBe(9)
    expect(w30.tingeeIncomingCount).toBe(8)
    expect(w30.matchedCount).toBe(8)
    expect(w30.autoMatchedCount).toBe(7)
    expect(w30.manualMatchedCount).toBe(1)
    expect(w30.unmatchedCount).toBe(1)
    expect(w30.autoMatchRate).toBe(0.7778)
    expect(w30.autoShareOfMatchedRate).toBe(0.875)
    // Latency samples in 30d: [0, 10, 20, 30, 90] -> p50 = 20, p95 idx = 3.8 => 30 + 0.8*60 = 78
    expect(w30.latency).toEqual({
      sampleCount: 5,
      p50Seconds: 20,
      p95Seconds: 78,
      withinSlaCount: 4,
      withinSlaRate: 0.8,
      targetSeconds: TINGEE_SLA_TARGET_SECONDS,
    })
    expect(w30.sourceCoverage).toEqual({
      tingeeOnly: 6,
      statementOnly: 1,
      crossPaired: 2,
      other: 0,
      tingeeViaWebhook: 6,
      tingeeViaReconcile: 2,
    })

    // Verify batching happened (3 batches for 9 tx IDs with batch size 4)
    expect(calls.filter((c) => c.target === "bank_transaction_sources")).toHaveLength(3)
    expect(calls.filter((c) => c.target === "transaction_matches")).toHaveLength(3)
  })

  it("rethrows expired JWT errors (PGRST301 / PGRST303) from RBAC and from any queried table", async () => {
    for (const code of ["PGRST301", "PGRST303"] as const) {
      const rbacDb = makeDb((call) => {
        if (call.target === "rpc:is_admin") return { error: { code, message: "JWT expired" } }
        return { data: [] }
      })
      await expect(fetchTingeeSlaMetrics(rbacDb, { now: NOW, isConfigured: () => true })).rejects.toMatchObject({
        code,
      })

      for (const failingTable of [
        "tingee_links",
        "tingee_reconcile_alerts",
        "bank_transactions",
        "bank_transaction_sources",
        "transaction_matches",
      ] as const) {
        const db = makeDb((call) => {
          if (call.target === "rpc:is_admin") return { data: true }
          if (call.target === failingTable) return { error: { code, message: "JWT expired" } }
          if (call.target === "bank_transactions") {
            return {
              data: [
                {
                  id: "tx1",
                  booked_at: hoursAgo(1),
                  booked_date_only: false,
                  recorded_at: hoursAgo(1),
                  source: "webhook",
                },
              ],
            }
          }
          return { data: [] }
        })
        await expect(fetchTingeeSlaMetrics(db, { now: NOW, isConfigured: () => true })).rejects.toMatchObject({
          code,
        })
      }
    }
  })

  it("degrades cleanly to schema_unavailable when optional M2 tables return 42P01 or PGRST205", async () => {
    for (const code of ["42P01", "PGRST205"] as const) {
      const db = makeDb((call) => {
        if (call.target === "rpc:is_admin") return { data: true }
        if (call.target === "tingee_links" || call.target === "tingee_reconcile_alerts") {
          return { error: { code, message: "relation does not exist" } }
        }
        if (call.target === "bank_transactions") {
          return {
            data: [
              {
                id: "tx1",
                booked_at: hoursAgo(1),
                booked_date_only: false,
                recorded_at: hoursAgo(1),
                source: "statement_import",
              },
            ],
          }
        }
        if (call.target === "bank_transaction_sources") {
          return { error: { code, message: "relation does not exist" } }
        }
        return { data: [] }
      })

      const result = await fetchTingeeSlaMetrics(db, { now: NOW, isConfigured: () => true })
      expect(result.availability).toBe("schema_unavailable")
      expect(result.errorCode).toBeNull()
      expect(result.missingTables).toEqual(["tingee_links", "tingee_reconcile_alerts", "bank_transaction_sources"])
      expect(result.links.total).toBe(0)
      expect(result.alerts.openCount).toBe(0)
      expect(result.windows["7d"].incomingCount).toBe(1)
      expect(result.windows["7d"].sourceCoverage.statementOnly).toBe(1)
    }
  })

  it("fails closed to error availability on unexpected DB errors without fabricating healthy zeroes", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {})
    try {
      const db = makeDb((call) => {
        if (call.target === "rpc:is_admin") return { data: true }
        if (call.target === "bank_transactions") return { error: { code: "57014", message: "statement timeout" } }
        return { data: [] }
      })

      const result = await fetchTingeeSlaMetrics(db, { now: NOW, isConfigured: () => true })
      expect(result.availability).toBe("error")
      expect(result.errorCode).toBe("57014")
      expect(result.windows["7d"].autoMatchRate).toBeNull()
      expect(result.windows["7d"].latency.p50Seconds).toBeNull()
      expect(errorSpy).toHaveBeenCalledTimes(1)
    } finally {
      errorSpy.mockRestore()
    }
  })

  it("marks truncation flags accurately when bounded scan limits are exceeded", async () => {
    const db = makeDb((call) => {
      if (call.target === "rpc:is_admin") return { data: true }
      if (call.target === "tingee_links") {
        return {
          data: [
            { id: "l1", link_mode: "real_account", status: "active" },
            { id: "l2", link_mode: "va", status: "active" },
            { id: "l3", link_mode: "va", status: "pending" },
          ],
        }
      }
      if (call.target === "tingee_reconcile_alerts") {
        return {
          data: [
            { id: "a1", severity: "error" },
            { id: "a2", severity: "warning" },
            { id: "a3", severity: "warning" },
          ],
          count: 15,
        }
      }
      if (call.target === "bank_transactions") {
        return {
          data: [
            { id: "tx1", booked_at: hoursAgo(1), booked_date_only: false, recorded_at: hoursAgo(1), source: "webhook" },
            { id: "tx2", booked_at: hoursAgo(2), booked_date_only: false, recorded_at: hoursAgo(2), source: "webhook" },
            { id: "tx3", booked_at: hoursAgo(3), booked_date_only: false, recorded_at: hoursAgo(3), source: "webhook" },
          ],
        }
      }
      return { data: [] }
    })

    const result = await fetchTingeeSlaMetrics(db, {
      now: NOW,
      isConfigured: () => true,
      maxLinksScan: 2,
      maxAlertsScan: 2,
      maxTxScan: 2,
    })

    expect(result.links.total).toBe(2)
    expect(result.links.isTruncated).toBe(true)
    expect(result.alerts.openCount).toBe(15)
    expect(result.alerts.isTruncated).toBe(true)
    expect(result.windows["7d"].incomingCount).toBe(2)
    expect(result.windows["7d"].isTruncated).toBe(true)
    expect(result.windows["30d"].isTruncated).toBe(true)
  })

  it("paginates under PostgREST max_rows=1000 cap so 2,001 transactions, 1,001 links, and >1,000 source rows do not silently clip", async () => {
    const POSTGREST_MAX_ROWS = 1_000
    const allLinks = Array.from({ length: 1_001 }, (_, idx) => ({
      id: `link-${String(idx).padStart(4, "0")}`,
      link_mode: idx % 2 === 0 ? "real_account" : "va",
      status: "active",
    }))
    const allTxs = Array.from({ length: 2_001 }, (_, idx) => ({
      id: `tx-${String(idx).padStart(4, "0")}`,
      booked_at: hoursAgo(1),
      booked_date_only: false,
      recorded_at: hoursAgo(1),
      source: "webhook",
    }))
    // Simulate 6 source rows per transaction for the first 200 txs (= 1,200 source rows in one 200-ID batch!)
    const allSources = allTxs.flatMap((tx, idx) =>
      idx < 200
        ? [
            { bank_transaction_id: tx.id, source: "tingee", via: "webhook", created_at: hoursAgo(1) },
            ...Array.from({ length: 5 }, (_, dup) => ({
              bank_transaction_id: tx.id,
              source: "statement_import",
              via: `csv-${dup}`,
              created_at: hoursAgo(1),
            })),
          ]
        : [{ bank_transaction_id: tx.id, source: "tingee", via: "webhook", created_at: hoursAgo(1) }]
    )
    const sourcesByTxId = new Map<string, typeof allSources>()
    for (const row of allSources) {
      const list = sourcesByTxId.get(row.bank_transaction_id) ?? []
      list.push(row)
      sourcesByTxId.set(row.bank_transaction_id, list)
    }

    const db = makeDb((call) => {
      if (call.target === "rpc:is_admin") return { data: true }
      const rangeArgs = op(call, "range") as [number, number] | undefined
      const sliceByPostgrest = <T>(rows: readonly T[]): T[] => {
        if (!rangeArgs) return rows.slice(0, POSTGREST_MAX_ROWS)
        const [from, to] = rangeArgs
        const cappedEnd = Math.min(to + 1, from + POSTGREST_MAX_ROWS)
        return rows.slice(from, cappedEnd)
      }
      if (call.target === "tingee_links") {
        return { data: sliceByPostgrest(allLinks) }
      }
      if (call.target === "tingee_reconcile_alerts") {
        return { data: [], count: 0 }
      }
      if (call.target === "bank_transactions") {
        return { data: sliceByPostgrest(allTxs) }
      }
      if (call.target === "bank_transaction_sources") {
        const ids = (op(call, "in")?.[1] as string[] | undefined) ?? []
        const matched = ids.flatMap((id) => sourcesByTxId.get(id) ?? [])
        return { data: sliceByPostgrest(matched) }
      }
      if (call.target === "transaction_matches") {
        return { data: [] }
      }
      return { data: [] }
    })

    const result = await fetchTingeeSlaMetrics(db, { now: NOW, isConfigured: () => true })
    expect(result.availability).toBe("live")
    // 1,001 links -> collects 1,000 and marks links.isTruncated = true despite max_rows=1000
    expect(result.links.total).toBe(1_000)
    expect(result.links.isTruncated).toBe(true)
    // 2,001 txs -> collects 2,000 and marks window isTruncated = true despite max_rows=1000
    expect(result.windows["30d"].incomingCount).toBe(2_000)
    expect(result.windows["30d"].isTruncated).toBe(true)
    expect(result.windows["7d"].isTruncated).toBe(true)
    // All 200 cross-paired transactions in the 1,200-row batch were paginated without silent clipping
    expect(result.windows["7d"].sourceCoverage.crossPaired).toBe(200)
    expect(result.windows["7d"].sourceCoverage.tingeeOnly).toBe(1_800)
  })

  it("stays strictly fail-closed by default and skips duplicate rpc:is_admin only when verifiedFinanceOrAdmin === true (DOS/Give#904)", async () => {
    // 1. Default (omitted), explicit false, and runtime non-boolean values MUST run isFinanceOrAdminStrict(db) and reject.
    for (const badOpt of [undefined, false, "true" as unknown as boolean, 1 as unknown as boolean]) {
      const calls: Call[] = []
      const db = makeDb((call) => {
        if (call.target === "rpc:is_admin") return { data: false }
        return { data: [] }
      }, calls)
      await expect(
        fetchTingeeSlaMetrics(db, { now: NOW, isConfigured: () => true, verifiedFinanceOrAdmin: badOpt })
      ).rejects.toBeInstanceOf(TingeeSlaAccessError)
      expect(calls.map((c) => c.target)).toEqual(["rpc:is_admin"])
    }

    // 2. Explicit verifiedFinanceOrAdmin: true skips the duplicate rpc:is_admin while preserving caller-authenticated reads & JWT expiry rethrow.
    const verifiedCalls: Call[] = []
    const verifiedDb = makeDb((call) => {
      if (call.target === "tingee_reconcile_alerts") return { data: [], count: 0 }
      return { data: [] }
    }, verifiedCalls)
    const result = await fetchTingeeSlaMetrics(verifiedDb, {
      now: NOW,
      isConfigured: () => true,
      verifiedFinanceOrAdmin: true,
    })
    expect(result.availability).toBe("live")
    expect(verifiedCalls.some((c) => c.target === "rpc:is_admin")).toBe(false)
    expect(verifiedCalls.map((c) => c.target).sort()).toEqual([
      "bank_transactions",
      "tingee_links",
      "tingee_reconcile_alerts",
    ])

    const expiredDb = makeDb((call) => {
      if (call.target === "bank_transactions") return { error: { code: "PGRST301", message: "JWT expired" } }
      return { data: [] }
    })
    await expect(
      fetchTingeeSlaMetrics(expiredDb, { now: NOW, isConfigured: () => true, verifiedFinanceOrAdmin: true })
    ).rejects.toMatchObject({ code: "PGRST301" })
  })

  it("runs source/match ID-chunk batches concurrently capped at 4 with deterministic ordering and short-circuiting on failure (DOS/Give#904)", async () => {
    // 10 chunks of 2 IDs = 20 transactions; track per-table active concurrency & invert resolution timing so later batches finish earlier.
    const txs = Array.from({ length: 20 }, (_, idx) => {
      const booked = hoursAgo(idx + 1)
      return {
        id: `tx-${String(idx).padStart(2, "0")}`,
        booked_at: booked,
        booked_date_only: false,
        recorded_at: secondsAfter(booked, 15),
        source: "webhook",
      }
    })

    const active = { bank_transaction_sources: 0, transaction_matches: 0 }
    const maxInFlight = { bank_transaction_sources: 0, transaction_matches: 0 }
    let sourceBatchSeq = 0
    let matchBatchSeq = 0

    const db = makeAsyncDb(async (call) => {
      if (call.target === "rpc:is_admin") return { data: true }
      if (call.target === "tingee_reconcile_alerts") return { data: [], count: 0 }
      if (call.target === "bank_transactions") return { data: txs }
      if (call.target === "bank_transaction_sources" || call.target === "transaction_matches") {
        const key = call.target
        active[key] += 1
        maxInFlight[key] = Math.max(maxInFlight[key], active[key])
        const seq = key === "bank_transaction_sources" ? sourceBatchSeq++ : matchBatchSeq++
        // Resolve earlier chunks slower than later chunks to verify deterministic batch-index assembly.
        const delayMs = (10 - (seq % 10)) * 2
        await new Promise((resolve) => setTimeout(resolve, delayMs))
        active[key] -= 1

        const ids = (op(call, "in")?.[1] as string[]) ?? []
        if (key === "bank_transaction_sources") {
          return {
            data: ids.map((id) => ({
              bank_transaction_id: id,
              source: "tingee",
              via: "webhook",
              created_at: hoursAgo(1),
            })),
          }
        }
        return {
          data: ids.map((id) => {
            const tx = txs.find((row) => row.id === id)!
            return {
              bank_transaction_id: id,
              matched_by: "auto_reference",
              matched_at: secondsAfter(tx.booked_at, 12),
            }
          }),
        }
      }
      return { data: [] }
    })

    // Pass an excessive batchConcurrency (99) to verify the hard cap of TINGEE_SLA_BATCH_CONCURRENCY (4) is enforced.
    const metrics = await fetchTingeeSlaMetrics(db, {
      now: NOW,
      isConfigured: () => true,
      inBatchSize: 2,
      batchConcurrency: 99,
    })

    expect(metrics.availability).toBe("live")
    expect(metrics.windows["7d"].incomingCount).toBe(20)
    expect(metrics.windows["7d"].autoMatchedCount).toBe(20)
    expect(metrics.windows["7d"].latency.sampleCount).toBe(20)
    expect(metrics.windows["7d"].latency.p50Seconds).toBe(12)
    expect(maxInFlight.bank_transaction_sources).toBe(TINGEE_SLA_BATCH_CONCURRENCY)
    expect(maxInFlight.transaction_matches).toBe(TINGEE_SLA_BATCH_CONCURRENCY)

    // Verify JWT expiry (PGRST303) still wins and rethrows even when an earlier in-flight batch returns a non-auth DB error,
    // and queued batches beyond the initial 4 in-flight wave are short-circuited.
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {})
    try {
      const failCalls: Call[] = []
      let batchCount = 0
      const raceDb = makeAsyncDb(async (call) => {
        if (call.target === "tingee_reconcile_alerts") return { data: [], count: 0 }
        if (call.target === "bank_transactions") return { data: txs }
        if (call.target === "bank_transaction_sources") {
          const seq = batchCount++
          if (seq === 0) {
            // Fast non-auth error in batch 0
            return { error: { code: "57014", message: "timeout" } }
          }
          if (seq === 1) {
            // Slower JWT expiry in batch 1 MUST still be rethrown
            await new Promise((resolve) => setTimeout(resolve, 10))
            return { error: { code: "PGRST303", message: "JWT expired" } }
          }
          await new Promise((resolve) => setTimeout(resolve, 15))
          return { data: [] }
        }
        return { data: [] }
      }, failCalls)

      await expect(
        fetchTingeeSlaMetrics(raceDb, {
          now: NOW,
          isConfigured: () => true,
          verifiedFinanceOrAdmin: true,
          inBatchSize: 2,
        })
      ).rejects.toMatchObject({ code: "PGRST303" })

      // Short-circuited: at most the initial 4 concurrent source batches were launched out of 10 total chunks.
      expect(failCalls.filter((c) => c.target === "bank_transaction_sources").length).toBeLessThanOrEqual(
        TINGEE_SLA_BATCH_CONCURRENCY
      )
    } finally {
      errorSpy.mockRestore()
    }
  })
})

describe("Tingee SLA CSV serializer (formula-safe, zero-PII, UTF-8 BOM)", () => {
  it("emits UTF-8 BOM, CRLF RFC-4180 headers, honest numeric rows, and safe filename", () => {
    const metrics = createEmptyTingeeSlaMetrics("live", NOW)
    metrics.links.total = 3
    metrics.links.active = 2
    metrics.links.byMode.realAccount.active = 1
    metrics.links.byMode.va.active = 1
    metrics.windows["7d"].incomingCount = 10
    metrics.windows["7d"].autoMatchedCount = 9
    metrics.windows["7d"].manualMatchedCount = 1
    metrics.windows["7d"].matchedCount = 10
    metrics.windows["7d"].autoMatchRate = 0.9
    metrics.windows["7d"].latency = {
      sampleCount: 9,
      p50Seconds: 7.5,
      p95Seconds: 42.1,
      withinSlaCount: 9,
      withinSlaRate: 1,
      targetSeconds: 60,
    }

    const csv = buildTingeeSlaCsv(metrics, "7d")
    expect(csv.startsWith("\uFEFF")).toBe(true)
    const lines = csv.slice(1).split("\r\n")
    expect(lines[0]).toBe(TINGEE_SLA_CSV_HEADERS.join(","))
    expect(csv).toContain("reconciliation,auto_match_rate_pct,Tỷ lệ khớp tự động trên tổng tiền vào,7d,90,percent,")
    expect(csv).toContain("latency,latency_p50_seconds,Độ trễ trung vị (p50),7d,7.5,seconds,")
    expect(csv).toContain("latency,latency_within_60s_rate_pct,Tỷ lệ đạt SLA <= 60 giây,7d,100,percent,")
    expect(tingeeSlaExportFilename("7d", NOW.toISOString())).toBe("give-tingee-sla-7d-2026-12-18.csv")
    expect(tingeeSlaExportFilename("30d", NOW.toISOString())).toBe("give-tingee-sla-30d-2026-12-18.csv")
  })

  it("leaves numeric cells blank on error without exposing raw DB error codes, and flags links/alerts truncation", () => {
    const metrics = createEmptyTingeeSlaMetrics("error", NOW, { errorCode: "57014" })
    const csv = buildTingeeSlaCsv(metrics, "30d")
    expect(csv).toContain("status,availability,Trạng thái dữ liệu SLA,30d,error,status,")
    expect(csv).not.toContain("57014")
    expect(csv).not.toContain("error_code")
    expect(csv).toContain("links,links_active,Liên kết đang hoạt động,snapshot,,links,")
    expect(csv).toContain("reconciliation,incoming_transactions,Tổng giao dịch tiền vào,30d,,transactions,")

    const truncatedAlerts = createEmptyTingeeSlaMetrics("live", NOW)
    truncatedAlerts.alerts.isTruncated = true
    expect(buildTingeeSlaCsv(truncatedAlerts, "7d")).toContain(
      "status,is_truncated,Dữ liệu bị giới hạn ngưỡng quét,7d,true,bool,"
    )
  })

  it("leaves missing-table metrics blank on schema_unavailable while keeping available tables populated", () => {
    const partial = createEmptyTingeeSlaMetrics("schema_unavailable", NOW, {
      missingTables: ["tingee_links", "tingee_reconcile_alerts"],
    })
    partial.windows["7d"].incomingCount = 5
    partial.windows["7d"].autoMatchedCount = 4
    partial.windows["7d"].matchedCount = 4
    partial.windows["7d"].autoMatchRate = 0.8

    const csv = buildTingeeSlaCsv(partial, "7d")
    expect(csv).toContain("links,links_active,Liên kết đang hoạt động,snapshot,,links,")
    expect(csv).toContain("alerts,open_alerts_total,Cảnh báo đối soát đang mở,snapshot,,alerts,")
    expect(csv).toContain("reconciliation,incoming_transactions,Tổng giao dịch tiền vào,7d,5,transactions,")
    expect(csv).toContain("reconciliation,auto_match_rate_pct,Tỷ lệ khớp tự động trên tổng tiền vào,7d,80,percent,")
  })

  it("neutralizes spreadsheet formula injection across =, +, -, @, tab, CR, LF, and invisible prefix chars", () => {
    const injected = createEmptyTingeeSlaMetrics("schema_unavailable", NOW, {
      missingTables: ["=CMD|' /C calc'!A0", "+SUM(1,2)"],
    })
    injected.generatedAt = "\u200B@SUM(A1:A9)"
    injected.windows["7d"].since = '\n=HYPERLINK("https://evil.example")'

    const csv = buildTingeeSlaCsv(injected, "7d")
    expect(csv).toContain("'=CMD|' /C calc'!A0;+SUM(1,2)")
    expect(csv).toContain("\"'\\n".replace("\\n", "\n") + '=HYPERLINK(""https://evil.example"")"')
    expect(csv).toContain("'\u200B@SUM(A1:A9)")

    const minusInjected = createEmptyTingeeSlaMetrics("schema_unavailable", NOW, { missingTables: ["-1+1"] })
    expect(buildTingeeSlaCsv(minusInjected, "7d")).toContain("'-1+1")

    const tabInjected = createEmptyTingeeSlaMetrics("schema_unavailable", NOW, { missingTables: ["\t=1+1"] })
    expect(buildTingeeSlaCsv(tabInjected, "7d")).toContain("'\t=1+1")
  })
})
