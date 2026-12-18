import { describe, expect, it, vi } from "vitest"

import type { Db } from "@/lib/campaigns"
import { fakeDb, op, type Call, type Handler } from "@/test/fake-db"

import {
  MAX_TINGEE_PAGE_SIZE,
  MAX_TINGEE_PAGING_WINDOW_MS,
  TingeeApiError,
  type TingeeApiTransactionRecord,
  type TingeeClient,
  type TingeeGetTransactionsPagingInput,
  type TingeeGetVaPagingInput,
  type TingeeVaAccountRecord,
} from "./client"
import {
  computeReconcileSince,
  isLapsedPlanOrSubscriptionError,
  orderLinksForSweep,
  RECONCILE_DEFAULT_LOOKBACK_MS,
  RECONCILE_MAX_LOOKBACK_MS,
  RECONCILE_MAX_PERSISTED_ALERTS_PER_RUN,
  RECONCILE_OVERLAP_MS,
  reconcileTingeeAccounts,
  sliceReconcileWindows,
  toPersistedReconcileAlertInput,
  vietnamCalendarDay,
} from "./reconcile"
import { recordTingeeReconcileAlert, sanitizeReconcileAlertDetails, type TingeeLink } from "./rpc"

const LINK_1_ID = "11111111-1111-4111-8111-111111111111"
const ACCT_1_ID = "22222222-2222-4222-8222-222222222222"
const LINK_2_ID = "33333333-3333-4333-8333-333333333333"
const ACCT_2_ID = "44444444-4444-4444-8444-444444444444"
const LINK_3_ID = "55555555-5555-4555-8555-555555555555"
const ACCT_3_ID = "66666666-6666-4666-8666-666666666666"

function makeLinkRow(overrides: Record<string, unknown> = {}) {
  return {
    id: LINK_1_ID,
    receiving_account_id: ACCT_1_ID,
    tingee_merchant_id: "10042",
    tingee_shop_id: "501",
    merchant_account_number_id: "va-rec-1",
    bank_bin: "970416",
    account_number: "123456789",
    va_account_number: "9900123456789",
    link_mode: "va",
    notifies_debit: false,
    status: "active",
    ...overrides,
  }
}

function makeTingeeLink(id: string): TingeeLink {
  return {
    id,
    receivingAccountId: ACCT_1_ID,
    tingeeMerchantId: "10042",
    tingeeShopId: "501",
    merchantAccountNumberId: "va-rec-1",
    bankBin: "970416",
    accountNumber: "123456789",
    vaAccountNumber: "9900123456789",
    linkMode: "va",
    notifiesDebit: false,
    status: "active",
  }
}

function makeVaRecord(overrides: Partial<TingeeVaAccountRecord> = {}): TingeeVaAccountRecord {
  return {
    id: "va-rec-1",
    merchantAccountNumberId: "va-rec-1",
    merchantId: 10042,
    shopId: 501,
    bankBin: "970416",
    accountNumber: "123456789",
    vaAccountNumber: "9900123456789",
    status: "active",
    ...overrides,
  }
}

function makeApiTx(overrides: Partial<TingeeApiTransactionRecord> = {}): TingeeApiTransactionRecord {
  return {
    transactionId: "tingee-tx-001",
    merchantId: 10042,
    shopId: 501,
    bankBin: "970416",
    code: "FT263510001",
    amount: 250_000,
    type: "credit",
    content: "GVABCDEFG ung ho",
    currency: "VND",
    accountNumber: "123456789",
    vaAccountNumber: "9900123456789",
    transactionDate: "20261217103000",
    cashFlowSource: "bank-transfer",
    counterpartyName: "NGUYEN VAN A",
    counterpartyAccountNumber: "0999888777",
    ...overrides,
  }
}

function makeClient(overrides: Partial<TingeeClient> = {}): TingeeClient {
  return {
    getTransactionsPaging: vi.fn(async () => ({ totalCount: 0, items: [] })),
    getVaPaging: vi.fn(async () => ({ totalCount: 1, items: [makeVaRecord()] })),
    createDebit: vi.fn(async () => ({ rawData: {} })),
    createMerchant: vi.fn(async () => ({ merchantId: 10042 })),
    createBankLinkSession: vi.fn(async () => ({ url: "https://uat-bank-link.tingee.vn?token=test" })),
    deleteVa: vi.fn(async () => ({ deletedImmediately: true })),
    ...overrides,
  }
}

describe("Tingee reconcile pure helpers (DOS/Give#29)", () => {
  it("computes lookback window with 2-day overlap and 30-day safety clamp", () => {
    const now = new Date("2026-12-17T19:00:00.000Z")

    // Default rolling window: 24h + 2d overlap = 3 days.
    const defaultSince = computeReconcileSince(now, null)
    expect(now.getTime() - defaultSince.getTime()).toBe(RECONCILE_DEFAULT_LOOKBACK_MS + RECONCILE_OVERLAP_MS)

    // With fresh activity 1h ago: still guarantees full 24h + 2d = 3d rolling window.
    const oneHourAgo = new Date(now.getTime() - 60 * 60 * 1_000)
    const freshSince = computeReconcileSince(now, oneHourAgo)
    expect(now.getTime() - freshSince.getTime()).toBe(RECONCILE_DEFAULT_LOOKBACK_MS + RECONCILE_OVERLAP_MS)

    // With prior activity 12 days ago (e.g. after outage): 12d + 2d overlap = 14 days.
    const twelveDaysAgo = new Date(now.getTime() - 12 * 24 * 60 * 60 * 1_000)
    const fourteenDaysSince = computeReconcileSince(now, twelveDaysAgo)
    expect(now.getTime() - fourteenDaysSince.getTime()).toBe(14 * 24 * 60 * 60 * 1_000)

    // With stale checkpoint 45 days ago: clamped to 30 days.
    const stale = new Date(now.getTime() - 45 * 24 * 60 * 60 * 1_000)
    const clamped = computeReconcileSince(now, stale)
    expect(now.getTime() - clamped.getTime()).toBe(RECONCILE_MAX_LOOKBACK_MS)
  })

  it("slices lookback ranges into <= 10-day windows", () => {
    const end = new Date("2026-12-17T19:00:00.000Z")
    const start14d = new Date(end.getTime() - 14 * 24 * 60 * 60 * 1_000)
    const windows = sliceReconcileWindows(start14d, end)

    expect(windows).toHaveLength(2)
    expect(windows[0].startTime.toISOString()).toBe(start14d.toISOString())
    expect(windows[0].endTime.getTime() - windows[0].startTime.getTime()).toBe(MAX_TINGEE_PAGING_WINDOW_MS)
    expect(windows[1].startTime.toISOString()).toBe(windows[0].endTime.toISOString())
    expect(windows[1].endTime.toISOString()).toBe(end.toISOString())
    expect(windows[1].endTime.getTime() - windows[1].startTime.getTime()).toBe(4 * 24 * 60 * 60 * 1_000)
  })

  it("computes Vietnam UTC+7 calendar day correctly across midnight boundary", () => {
    expect(vietnamCalendarDay(new Date("2026-12-16T16:59:59.000Z"))).toBe("2026-12-16")
    expect(vietnamCalendarDay(new Date("2026-12-16T17:00:00.000Z"))).toBe("2026-12-17")
  })

  it("rotates active link sweep order daily by Vietnam day and honors startFromLinkId cursor", () => {
    const links = [makeTingeeLink(LINK_3_ID), makeTingeeLink(LINK_1_ID), makeTingeeLink(LINK_2_ID)]

    const day1 = orderLinksForSweep(links, new Date("2026-12-17T19:00:00.000Z"))
    const day2 = orderLinksForSweep(links, new Date("2026-12-18T19:00:00.000Z"))
    const day3 = orderLinksForSweep(links, new Date("2026-12-19T19:00:00.000Z"))

    expect(new Set([day1[0].id, day2[0].id, day3[0].id])).toEqual(new Set([LINK_1_ID, LINK_2_ID, LINK_3_ID]))

    // Resuming from a pivoted cursor preserves wrapped links even if the active link set changes.
    const dayWithWrap = new Date("2026-12-18T19:00:00.000Z") // VN 2026-12-19 => [L2, L3, L1]
    expect(orderLinksForSweep(links, dayWithWrap).map((l) => l.id)).toEqual([LINK_2_ID, LINK_3_ID, LINK_1_ID])
    const link4 = makeTingeeLink("77777777-7777-4777-8777-777777777777")
    const resumedRotated = orderLinksForSweep([...links, link4], new Date("2026-12-20T19:00:00.000Z"), {
      startFromLinkId: `${LINK_2_ID}:${LINK_3_ID}`,
    })
    expect(resumedRotated.map((l) => l.id)).toEqual([LINK_3_ID, link4.id, LINK_1_ID])

    // Resuming from a plain linkId cursor preserves ascending order without rotation.
    const resumedPlain = orderLinksForSweep(links, dayWithWrap, {
      startFromLinkId: LINK_2_ID,
    })
    expect(resumedPlain.map((l) => l.id)).toEqual([LINK_2_ID, LINK_3_ID])

    // Low-discrepancy rotation keeps revisit gap <= 3 days (inside the 3-day lookback window)
    // even when N=10 active links exceed a single run's K=4 capacity.
    const tenLinks = Array.from({ length: 10 }, (_, idx) =>
      makeTingeeLink(`00000000-0000-4000-8000-${String(idx + 1).padStart(12, "0")}`)
    )
    const lastSeen = new Map<string, number>()
    let maxGapDays = 0
    for (let day = 0; day < 30; day += 1) {
      const d = new Date(Date.UTC(2026, 11, 1 + day, 19, 0, 0))
      const topFour = orderLinksForSweep(tenLinks, d).slice(0, 4)
      for (const link of topFour) {
        const prev = lastSeen.get(link.id)
        if (prev !== undefined) maxGapDays = Math.max(maxGapDays, day - prev)
        lastSeen.set(link.id, day)
      }
    }
    expect(lastSeen.size).toBe(10)
    expect(maxGapDays).toBeLessThanOrEqual(3)
  })

  it("classifies lapsed plan / subscription errors cleanly", () => {
    expect(isLapsedPlanOrSubscriptionError(new TingeeApiError("TINGEE_API_HTTP_ERROR", { httpStatus: 402 }))).toBe(true)
    expect(isLapsedPlanOrSubscriptionError(new TingeeApiError("TINGEE_API_HTTP_ERROR", { httpStatus: 403 }))).toBe(true)
    expect(
      isLapsedPlanOrSubscriptionError(new TingeeApiError("TINGEE_API_BUSINESS_ERROR", { tingeeCode: "PLAN_EXPIRED" }))
    ).toBe(true)
    expect(isLapsedPlanOrSubscriptionError(new TingeeApiError("TINGEE_API_HTTP_ERROR", { httpStatus: 500 }))).toBe(
      false
    )
    expect(isLapsedPlanOrSubscriptionError(new Error("boom"))).toBe(false)
  })
})

describe("reconcileTingeeAccounts (DOS/Give#29)", () => {
  it("chunks >10-day lookback windows, fast-path skips pre-existing Tingee duplicates, classifies auto vs manual matches, and records via='reconcile'", async () => {
    const now = new Date("2026-12-17T19:00:00.000Z")

    const calls: Call[] = []
    const handler: Handler = (call) => {
      if (call.target === "tingee_links") return { data: [makeLinkRow()] }
      if (call.target === "bank_transactions") {
        return {
          data: [
            { id: "btx-existing-wh", direction: "in", booked_at: "2026-12-16T03:00:00.000Z" },
            { id: "btx-manual-wh", direction: "in", booked_at: "2026-12-15T03:00:00.000Z" },
          ],
        }
      }
      if (call.target === "bank_transaction_sources") {
        return {
          data: [
            { bank_transaction_id: "btx-existing-wh", source_record_id: "tx-dup-webhook" },
            { bank_transaction_id: "btx-manual-wh", source_record_id: "tx-gone-from-tingee" },
          ],
        }
      }
      if (call.target === "transaction_matches") {
        const ids = (op(call, "in")?.[1] ?? []) as string[]
        const rows: Array<{ bank_transaction_id: string; matched_by: string }> = []
        if (ids.includes("btx-existing-wh")) {
          rows.push({ bank_transaction_id: "btx-existing-wh", matched_by: "auto_reference" })
        }
        if (ids.includes("btx-manual-wh")) {
          rows.push({ bank_transaction_id: "btx-manual-wh", matched_by: "manual" })
        }
        if (ids.includes("btx-csv-1")) {
          rows.push({ bank_transaction_id: "btx-csv-1", matched_by: "auto_reference" })
        }
        return { data: rows }
      }
      if (call.target === "rpc:record_tingee_transaction") {
        const args = op(call, "args")?.[0] as Record<string, unknown>
        if (args.p_source_record_id === "tx-paired-csv") {
          return { data: { outcome: "paired_existing", bank_transaction_id: "btx-csv-1" } }
        }
        if (args.p_source_record_id === "tx-concurrent-dup") {
          return { data: { outcome: "duplicate", bank_transaction_id: "btx-concurrent-1" } }
        }
        if (args.p_source_record_id === "tx-new-missed") {
          return {
            data: {
              outcome: "recorded",
              bank_transaction_id: "btx-new-1",
              match_result: { campaign_id: "camp-1", contribution_id: "contrib-1" },
            },
          }
        }
      }
      return undefined
    }
    const db = fakeDb(handler, calls) as unknown as Db

    const getTransactionsPaging = vi.fn(async (input: TingeeGetTransactionsPagingInput) => {
      const isSecondWindow = input.endTime.getTime() === now.getTime()
      if (!isSecondWindow) {
        // Return a short page first (1 item while totalCount=2) to verify pagination does NOT stop early.
        if (input.skipCount === 0) {
          return {
            totalCount: 2,
            items: [makeApiTx({ transactionId: "tx-dup-webhook", transactionDate: "20261216100000" })],
          }
        }
        return {
          totalCount: 2,
          items: [makeApiTx({ transactionId: "tx-paired-csv", transactionDate: "20261216110000" })],
        }
      }
      return {
        totalCount: 2,
        items: [
          makeApiTx({ transactionId: "tx-concurrent-dup", transactionDate: "20261217110000" }),
          makeApiTx({ transactionId: "tx-new-missed", transactionDate: "20261217120000" }),
        ],
      }
    })
    const client = makeClient({ getTransactionsPaging })

    // lookbackDays: 12 + 2d overlap = 14d => sliced into 2 windows (10d + 4d).
    const summary = await reconcileTingeeAccounts(db, { client, now, lookbackDays: 12 })

    expect(summary.ok).toBe(true)
    expect(summary.accountsScanned).toBe(1)
    expect(summary.accountsFailed).toBe(0)
    expect(summary.accountsSkipped).toBe(0)
    expect(summary.nextCursor).toBeNull()
    expect(summary.fetchedCount).toBe(4)
    expect(summary.recordedCount).toBe(1)
    expect(summary.duplicateCount).toBe(2) // 1 fast-path preRun skip + 1 concurrent RPC duplicate
    expect(summary.pairedExistingCount).toBe(1)
    expect(summary.missingInGiveBeforeRun).toBe(1)
    expect(summary.missingInTingee).toBe(1)

    // Tracked incoming (5 total):
    // - btx-existing-wh (auto_reference)
    // - btx-manual-wh (manual - NOT counted in autoMatchedCount!)
    // - btx-csv-1 (auto_reference via Step 4b post-run lookup)
    // - btx-concurrent-1 (unmatched via Step 4b)
    // - btx-new-1 (auto_reference via recorded contributionId)
    // => autoMatchedCount = 3, manualMatchedCount = 1, matchedCount = 4, unmatchedCount = 1, autoMatchRate = 3/5 = 0.6
    expect(summary.autoMatchedCount).toBe(3)
    expect(summary.manualMatchedCount).toBe(1)
    expect(summary.matchedCount).toBe(4)
    expect(summary.unmatchedCount).toBe(1)
    expect(summary.autoMatchRate).toBe(0.6)

    // Verify 3 paging calls (2 pages in window 1 + 1 page in window 2) with MAX_TINGEE_PAGE_SIZE, merchantId, and ascending sort.
    expect(getTransactionsPaging).toHaveBeenCalledTimes(3)
    for (const [input] of getTransactionsPaging.mock.calls) {
      expect(input.maxResultCount).toBe(MAX_TINGEE_PAGE_SIZE)
      expect(input.merchantId).toBe(10042)
      expect(input.sorting).toBe("transactionDate asc")
      expect(input.endTime.getTime() - input.startTime.getTime()).toBeLessThanOrEqual(MAX_TINGEE_PAGING_WINDOW_MS)
    }

    // Verify fast-path skipped RPC for `tx-dup-webhook`, so only 3 RPCs ran, all with via="reconcile".
    const rpcCalls = calls.filter((c) => c.target === "rpc:record_tingee_transaction")
    expect(rpcCalls).toHaveLength(3)
    for (const rpcCall of rpcCalls) {
      const args = op(rpcCall, "args")?.[0] as Record<string, unknown>
      expect(args.p_source_record_id).not.toBe("tx-dup-webhook")
      expect(args.p_via).toBe("reconcile")
      expect(args.p_inbound_event_id).toBeNull()
      expect(args.p_counterparty_account_masked).toBe("****8777")
    }

    // Verify per-day discrepancies and alert for Give row missing in Tingee.
    expect(summary.accounts[0].windowsFetched).toBe(2)
    expect(summary.accounts[0].dailyDiscrepancies).toEqual([
      { day: "2026-12-15", missingInGiveBeforeRun: 0, missingInTingee: 1 },
      { day: "2026-12-17", missingInGiveBeforeRun: 1, missingInTingee: 0 },
    ])
    expect(summary.alerts).toContainEqual(
      expect.objectContaining({ code: "give_tx_missing_in_tingee", missingCount: 1 })
    )

    // Zero raw account numbers or counterparty PII leak in the summary JSON.
    const serialized = JSON.stringify(summary)
    expect(serialized).not.toContain("123456789")
    expect(serialized).not.toContain("9900123456789")
    expect(serialized).not.toContain("NGUYEN VAN A")
    expect(serialized).not.toContain("0999888777")
  })

  it("refuses cashFlowSource='card', non-VND rows, account mismatches, and missing merchantId with zero RPC mutations", async () => {
    const calls: Call[] = []
    const db = fakeDb((call) => {
      if (call.target === "tingee_links") return { data: [makeLinkRow()] }
      if (call.target === "bank_transactions") return { data: [] }
      return undefined
    }, calls) as unknown as Db

    const client = makeClient({
      getTransactionsPaging: vi.fn(async () => ({
        totalCount: 4,
        items: [
          makeApiTx({ transactionId: "tx-card-1", cashFlowSource: "card" }),
          makeApiTx({ transactionId: "tx-usd-1", currency: "USD" }),
          makeApiTx({ transactionId: "tx-other-va", vaAccountNumber: "9999999999999" }),
          makeApiTx({ transactionId: "tx-no-merchant", merchantId: undefined }),
        ],
      })),
    })

    const summary = await reconcileTingeeAccounts(db, {
      client,
      now: new Date("2026-12-17T19:00:00.000Z"),
    })

    expect(summary.ok).toBe(true)
    expect(summary.cardRefusedCount).toBe(1)
    expect(summary.nonVndRefusedCount).toBe(1)
    expect(summary.rejectedCount).toBe(2)
    expect(summary.recordedCount).toBe(0)
    expect(calls.filter((c) => c.target === "rpc:record_tingee_transaction")).toHaveLength(0)

    expect(summary.alerts).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          code: "card_payment_refused",
          severity: "error",
          transactionId: "tx-card-1",
          cashFlowSource: "card",
        }),
        expect.objectContaining({
          code: "non_vnd_refused",
          severity: "error",
          transactionId: "tx-usd-1",
          currency: "USD",
        }),
        expect.objectContaining({
          code: "account_mismatch",
          severity: "warning",
          transactionId: "tx-other-va",
        }),
        expect.objectContaining({
          code: "account_mismatch",
          severity: "warning",
          transactionId: "tx-no-merchant",
        }),
      ])
    )
  })

  it("fails closed with invalid_link_config when a link has a non-numeric merchantId or shopId", async () => {
    const db = fakeDb((call) => {
      if (call.target === "tingee_links") {
        return { data: [makeLinkRow({ tingee_merchant_id: "not-a-number" })] }
      }
      return undefined
    }) as unknown as Db

    const getVaPaging = vi.fn(async () => ({ totalCount: 0, items: [] }))
    const getTransactionsPaging = vi.fn(async () => ({ totalCount: 0, items: [] }))
    const client = makeClient({ getVaPaging, getTransactionsPaging })

    const summary = await reconcileTingeeAccounts(db, {
      client,
      now: new Date("2026-12-17T19:00:00.000Z"),
    })

    expect(summary.ok).toBe(false)
    expect(summary.accountsFailed).toBe(1)
    expect(getVaPaging).not.toHaveBeenCalled()
    expect(getTransactionsPaging).not.toHaveBeenCalled()
    expect(summary.accounts[0]).toMatchObject({
      linkHealth: "error",
      incomplete: true,
      error: "TINGEE_LINK_INVALID_MERCHANT_ID",
    })
    expect(summary.alerts).toContainEqual(
      expect.objectContaining({
        code: "invalid_link_config",
        severity: "error",
        reason: "TINGEE_LINK_INVALID_MERCHANT_ID",
      })
    )
  })

  it("flags incomplete paging when Tingee returns an empty page before totalCount and skips missingInTingee false positives", async () => {
    const db = fakeDb((call) => {
      if (call.target === "tingee_links") return { data: [makeLinkRow()] }
      if (call.target === "bank_transactions") {
        return { data: [{ id: "btx-1", direction: "in", booked_at: "2026-12-17T03:00:00.000Z" }] }
      }
      if (call.target === "bank_transaction_sources") {
        return { data: [{ bank_transaction_id: "btx-1", source_record_id: "tx-on-page-2" }] }
      }
      if (call.target === "transaction_matches") return { data: [] }
      return undefined
    }) as unknown as Db

    const client = makeClient({
      getTransactionsPaging: vi.fn(async (input: TingeeGetTransactionsPagingInput) => {
        if (input.skipCount === 0) {
          return { totalCount: 5, items: [] }
        }
        return { totalCount: 5, items: [] }
      }),
    })

    const summary = await reconcileTingeeAccounts(db, {
      client,
      now: new Date("2026-12-17T19:00:00.000Z"),
    })

    expect(summary.ok).toBe(false)
    expect(summary.accountsFailed).toBe(1)
    expect(summary.accounts[0].incomplete).toBe(true)
    expect(summary.missingInTingee).toBe(0)
    expect(summary.alerts).toContainEqual(
      expect.objectContaining({
        code: "reconcile_incomplete_paging",
        severity: "error",
      })
    )
  })

  it("surfaces conflict_for_staff and ambiguous_for_staff outcomes as structured staff alerts", async () => {
    const db = fakeDb((call) => {
      if (call.target === "tingee_links") return { data: [makeLinkRow()] }
      if (call.target === "bank_transactions") return { data: [] }
      if (call.target === "rpc:record_tingee_transaction") {
        const args = op(call, "args")?.[0] as Record<string, unknown>
        if (args.p_source_record_id === "tx-conflict") {
          return { data: { outcome: "conflict_for_staff", existing_bank_transaction_id: "btx-old-1" } }
        }
        return { data: { outcome: "ambiguous_for_staff", candidate_count: 2 } }
      }
      return undefined
    }) as unknown as Db

    const client = makeClient({
      getTransactionsPaging: vi.fn(async () => ({
        totalCount: 2,
        items: [makeApiTx({ transactionId: "tx-conflict" }), makeApiTx({ transactionId: "tx-ambiguous" })],
      })),
    })

    const summary = await reconcileTingeeAccounts(db, {
      client,
      now: new Date("2026-12-17T19:00:00.000Z"),
    })

    expect(summary.ok).toBe(true)
    expect(summary.conflictCount).toBe(1)
    expect(summary.ambiguousCount).toBe(1)
    expect(summary.alerts).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          code: "reconcile_conflict_for_staff",
          transactionId: "tx-conflict",
          existingBankTransactionId: "btx-old-1",
        }),
        expect.objectContaining({
          code: "reconcile_ambiguous_for_staff",
          transactionId: "tx-ambiguous",
          candidateCount: 2,
        }),
      ])
    )
  })

  it("detects inactive links via getVaPaging while still sweeping lookback transactions, isolates lapsed-plan errors, and reports ok=false", async () => {
    const db = fakeDb((call) => {
      if (call.target === "tingee_links") {
        return {
          data: [
            makeLinkRow({ id: LINK_1_ID, receiving_account_id: ACCT_1_ID, tingee_merchant_id: "10042" }),
            makeLinkRow({
              id: LINK_2_ID,
              receiving_account_id: ACCT_2_ID,
              tingee_merchant_id: "20099",
              account_number: "987654321",
              va_account_number: "9900987654321",
            }),
          ],
        }
      }
      if (call.target === "bank_transactions") return { data: [] }
      if (call.target === "rpc:record_tingee_transaction") {
        return { data: { outcome: "recorded", bank_transaction_id: "btx-final-1" } }
      }
      return undefined
    }) as unknown as Db

    const client = makeClient({
      getVaPaging: vi.fn(async (input: TingeeGetVaPagingInput) => {
        if (input.merchantId === 10042) {
          throw new TingeeApiError("TINGEE_API_HTTP_ERROR", { httpStatus: 402, retryable: true })
        }
        return {
          totalCount: 1,
          items: [
            makeVaRecord({
              merchantId: 20099,
              accountNumber: "987654321",
              vaAccountNumber: "9900987654321",
              status: "inactive",
            }),
          ],
        }
      }),
      getTransactionsPaging: vi.fn(async (input: TingeeGetTransactionsPagingInput) => {
        if (input.merchantId === 20099) {
          return {
            totalCount: 1,
            items: [
              makeApiTx({
                transactionId: "tx-before-inactive",
                merchantId: 20099,
                accountNumber: "987654321",
                vaAccountNumber: "9900987654321",
              }),
            ],
          }
        }
        return { totalCount: 0, items: [] }
      }),
    })

    const summary = await reconcileTingeeAccounts(db, {
      client,
      now: new Date("2026-12-17T19:00:00.000Z"),
      rotateDaily: false,
    })

    expect(summary.ok).toBe(false)
    expect(summary.accountsScanned).toBe(2)
    expect(summary.accountsFailed).toBe(1)
    expect(summary.lapsedPlanErrors).toBe(1)
    expect(summary.inactiveLinksDetected).toBe(1)
    expect(summary.recordedCount).toBe(1)

    expect(summary.accounts[0]).toMatchObject({
      linkId: LINK_1_ID,
      linkHealth: "error",
      incomplete: true,
      error: "TINGEE_API_HTTP_ERROR",
    })
    expect(summary.accounts[1]).toMatchObject({
      linkId: LINK_2_ID,
      linkHealth: "inactive",
      recordedCount: 1,
    })

    expect(summary.alerts).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          code: "lapsed_plan_suspected",
          severity: "error",
          linkId: LINK_1_ID,
          httpStatus: 402,
        }),
        expect.objectContaining({
          code: "inactive_link",
          severity: "warning",
          linkId: LINK_2_ID,
          tingeeStatus: "inactive",
        }),
      ])
    )
  })

  it("stops dispatching links when the shared AbortSignal fires and returns a resumable nextCursor", async () => {
    const controller = new AbortController()
    const db = fakeDb((call) => {
      if (call.target === "tingee_links") {
        return {
          data: [
            makeLinkRow({ id: LINK_1_ID, receiving_account_id: ACCT_1_ID, tingee_merchant_id: "10042" }),
            makeLinkRow({
              id: LINK_2_ID,
              receiving_account_id: ACCT_2_ID,
              tingee_merchant_id: "20099",
              account_number: "987654321",
              va_account_number: "9900987654321",
            }),
            makeLinkRow({
              id: LINK_3_ID,
              receiving_account_id: ACCT_3_ID,
              tingee_merchant_id: "30099",
              account_number: "555666777",
              va_account_number: "9900555666777",
            }),
          ],
        }
      }
      if (call.target === "bank_transactions") return { data: [] }
      return undefined
    }) as unknown as Db

    const getVaPaging = vi.fn(async (input: TingeeGetVaPagingInput) => {
      if (input.merchantId === 10042) {
        // Abort right after the first link's health check completes so link 2 & 3 are never dispatched.
        controller.abort()
      }
      return { totalCount: 1, items: [makeVaRecord({ merchantId: input.merchantId })] }
    })
    const client = makeClient({ getVaPaging })

    const summary = await reconcileTingeeAccounts(db, {
      client,
      now: new Date("2026-12-17T19:00:00.000Z"),
      signal: controller.signal,
      rotateDaily: false,
      concurrency: 1,
    })

    expect(summary.ok).toBe(false)
    expect(summary.accountsScanned).toBe(1)
    expect(summary.accountsFailed).toBe(1)
    expect(summary.accountsSkipped).toBe(2)
    expect(summary.nextCursor).toBe(LINK_1_ID)
    expect(getVaPaging).toHaveBeenCalledTimes(1)
    expect(summary.alerts).toContainEqual(
      expect.objectContaining({
        code: "reconcile_deadline_exceeded",
        severity: "error",
        linkId: LINK_1_ID,
        skippedCount: 3,
      })
    )
  })

  it("resumes a daily-rotated cursor across a wrap boundary without skipping wrapped links", async () => {
    const controller = new AbortController()
    const makeThreeLinksDb = () =>
      fakeDb((call) => {
        if (call.target === "tingee_links") {
          return {
            data: [
              makeLinkRow({ id: LINK_1_ID, receiving_account_id: ACCT_1_ID, tingee_merchant_id: "10042" }),
              makeLinkRow({
                id: LINK_2_ID,
                receiving_account_id: ACCT_2_ID,
                tingee_merchant_id: "20099",
                account_number: "987654321",
                va_account_number: "9900987654321",
              }),
              makeLinkRow({
                id: LINK_3_ID,
                receiving_account_id: ACCT_3_ID,
                tingee_merchant_id: "30099",
                account_number: "555666777",
                va_account_number: "9900555666777",
              }),
            ],
          }
        }
        if (call.target === "bank_transactions") return { data: [] }
        return undefined
      }) as unknown as Db

    // VN 2026-12-19 rotates [L1, L2, L3] -> [L2, L3, L1]. Abort while processing L3 so wrapped L1 is skipped.
    const vaForMerchant = (merchantId?: number) => {
      if (merchantId === 20099) {
        return makeVaRecord({ merchantId: 20099, accountNumber: "987654321", vaAccountNumber: "9900987654321" })
      }
      if (merchantId === 30099) {
        return makeVaRecord({ merchantId: 30099, accountNumber: "555666777", vaAccountNumber: "9900555666777" })
      }
      return makeVaRecord({ merchantId: 10042 })
    }

    const run1Client = makeClient({
      getVaPaging: vi.fn(async (input: TingeeGetVaPagingInput) => {
        if (input.merchantId === 30099) {
          controller.abort()
        }
        return { totalCount: 1, items: [vaForMerchant(input.merchantId)] }
      }),
    })

    const run1 = await reconcileTingeeAccounts(makeThreeLinksDb(), {
      client: run1Client,
      now: new Date("2026-12-18T19:00:00.000Z"),
      signal: controller.signal,
      concurrency: 1,
    })

    expect(run1.ok).toBe(false)
    expect(run1.accounts.map((a) => a.linkId)).toEqual([LINK_2_ID, LINK_3_ID])
    expect(run1.accountsSkipped).toBe(1)
    expect(run1.nextCursor).toBe(`${LINK_2_ID}:${LINK_3_ID}`)

    // Resuming even on a later calendar day replays exact pivoted order from L3 -> [L3, L1].
    const run2Client = makeClient({
      getVaPaging: vi.fn(async (input: TingeeGetVaPagingInput) => ({
        totalCount: 1,
        items: [vaForMerchant(input.merchantId)],
      })),
    })

    const run2 = await reconcileTingeeAccounts(makeThreeLinksDb(), {
      client: run2Client,
      now: new Date("2026-12-19T19:00:00.000Z"),
      startFromLinkId: run1.nextCursor,
    })

    expect(run2.ok).toBe(true)
    expect(run2.accounts.map((a) => a.linkId)).toEqual([LINK_3_ID, LINK_1_ID])
    expect(run2.accountsSkipped).toBe(0)
    expect(run2.nextCursor).toBeNull()
  })

  it("ignores older-VA rows (nested normalize raw shape) and window-edge rows when computing missingInTingee", async () => {
    const now = new Date("2026-12-17T19:00:00.000Z")
    // Default rolling window is 3 days: 2026-12-14T19:00:00Z .. 2026-12-17T19:00:00Z.
    const db = fakeDb((call) => {
      if (call.target === "tingee_links") return { data: [makeLinkRow()] }
      if (call.target === "bank_transactions") {
        return {
          data: [
            // Older unlinked VA on the same receiving account (real `{ api: {...} }` raw shape from normalize.ts).
            {
              id: "btx-old-va",
              direction: "in",
              booked_at: "2026-12-16T10:00:00.000Z",
              raw: { api: { merchantId: 10042, vaAccountNumber: "9900OLDVA0000", accountNumber: "123456789" } },
            },
            // Within 10-minute edge tolerance of window start and end -> must NOT be flagged missingInTingee.
            { id: "btx-edge-start", direction: "in", booked_at: "2026-12-14T19:02:00.000Z" },
            { id: "btx-edge-end", direction: "in", booked_at: "2026-12-17T18:58:00.000Z" },
            // Genuine mid-window missing row belonging to current VA -> MUST be flagged missingInTingee.
            {
              id: "btx-genuine-missing",
              direction: "in",
              booked_at: "2026-12-16T12:00:00.000Z",
              raw: { api: { merchantId: 10042, vaAccountNumber: "9900123456789", accountNumber: "123456789" } },
            },
          ],
        }
      }
      if (call.target === "bank_transaction_sources") {
        return {
          data: [
            { bank_transaction_id: "btx-old-va", source_record_id: "tx-old-va" },
            { bank_transaction_id: "btx-edge-start", source_record_id: "tx-edge-start" },
            { bank_transaction_id: "btx-edge-end", source_record_id: "tx-edge-end" },
            { bank_transaction_id: "btx-genuine-missing", source_record_id: "tx-genuine-missing" },
          ],
        }
      }
      if (call.target === "transaction_matches") return { data: [] }
      return undefined
    }) as unknown as Db

    const summary = await reconcileTingeeAccounts(db, { client: makeClient(), now })

    expect(summary.ok).toBe(true)
    expect(summary.missingInTingee).toBe(1)
    expect(summary.accounts[0].dailyDiscrepancies).toEqual([
      { day: "2026-12-16", missingInGiveBeforeRun: 0, missingInTingee: 1 },
    ])
  })

  it("automatically expands lookback up to 30 days after multi-day outages using latest Tingee activity", async () => {
    const now = new Date("2026-12-17T19:00:00.000Z")
    const sixDaysAgo = new Date(now.getTime() - 6 * 24 * 60 * 60 * 1_000)

    const db = fakeDb((call) => {
      if (call.target === "tingee_links") return { data: [makeLinkRow()] }
      if (call.target === "bank_transaction_sources" && op(call, "limit")?.[0] === 1) {
        return { data: { created_at: sixDaysAgo.toISOString() } }
      }
      if (call.target === "bank_transactions") return { data: [] }
      return undefined
    }) as unknown as Db

    const getTransactionsPaging = vi.fn(async () => ({ totalCount: 0, items: [] }))
    const summary = await reconcileTingeeAccounts(db, { client: makeClient({ getTransactionsPaging }), now })

    expect(summary.ok).toBe(true)
    const expectedSince = new Date(sixDaysAgo.getTime() - RECONCILE_OVERLAP_MS)
    expect(summary.accounts[0].windowStart).toBe(expectedSince.toISOString())
    expect(getTransactionsPaging).toHaveBeenCalledTimes(1)
  })

  it("refuses ambiguous active links sharing the same bankBin and VA with zero RPC calls", async () => {
    const calls: Call[] = []
    const db = fakeDb((call) => {
      if (call.target === "tingee_links") {
        return {
          data: [
            makeLinkRow({ id: LINK_1_ID, receiving_account_id: ACCT_1_ID }),
            makeLinkRow({ id: LINK_2_ID, receiving_account_id: ACCT_2_ID }),
          ],
        }
      }
      return undefined
    }, calls) as unknown as Db

    const getVaPaging = vi.fn(async () => ({ totalCount: 1, items: [makeVaRecord()] }))
    const getTransactionsPaging = vi.fn(async () => ({ totalCount: 1, items: [makeApiTx()] }))
    const summary = await reconcileTingeeAccounts(db, {
      client: makeClient({ getVaPaging, getTransactionsPaging }),
      now: new Date("2026-12-17T19:00:00.000Z"),
      rotateDaily: false,
    })

    expect(summary.ok).toBe(false)
    expect(summary.accountsScanned).toBe(2)
    expect(summary.accountsFailed).toBe(2)
    expect(getVaPaging).not.toHaveBeenCalled()
    expect(getTransactionsPaging).not.toHaveBeenCalled()
    expect(calls.filter((c) => c.target === "rpc:record_tingee_transaction")).toHaveLength(0)
    expect(summary.alerts).toEqual([
      expect.objectContaining({ code: "ambiguous_link", severity: "error", linkId: LINK_1_ID }),
      expect.objectContaining({ code: "ambiguous_link", severity: "error", linkId: LINK_2_ID }),
    ])
  })
})

describe("Tingee reconcile alert persistence (DOS/Give#855)", () => {
  it("sanitizes alert details strictly to allowlisted operational metadata within 4096 bytes", () => {
    const cleaned = sanitizeReconcileAlertDetails({
      bankBin: "970416\u0000",
      cashFlowSource: "card",
      httpStatus: 402,
      missingCount: 3,
      rawPayload: { secret: "must-drop" },
      counterpartyName: "NGUYEN VAN A",
      accountNumber: "123456789",
      authorization: "Bearer secret",
      badNumber: Number.NaN,
    })

    expect(cleaned).toEqual({
      bankBin: "970416",
      cashFlowSource: "card",
      httpStatus: 402,
      missingCount: 3,
    })
  })

  it("handles missing table/RPC codes (42P01, PGRST205, 42883, PGRST202) in recordTingeeReconcileAlert without crashing", async () => {
    for (const code of ["42P01", "PGRST205", "42883", "PGRST202"]) {
      const db = fakeDb(() => ({ error: { code, message: "missing" } })) as unknown as Db
      const res = await recordTingeeReconcileAlert(db, {
        receivingAccountId: ACCT_1_ID,
        tingeeLinkId: LINK_1_ID,
        alertCode: "inactive_link",
        severity: "warning",
        dedupeRef: `link:${LINK_1_ID}:day:2026-12-18`,
        details: { bankBin: "970416" },
      })
      expect(res).toEqual({ id: null, outcome: "unavailable" })
    }
  })

  it("persists tx-scoped, day-scoped, and link-scoped alerts with deterministic dedupeRef across repeat runs and counts webhook suppression", async () => {
    const now = new Date("2026-12-17T19:00:00.000Z") // Vietnam calendar day: 2026-12-18

    const runOnce = async (isRepeat: boolean) => {
      const calls: Call[] = []
      const db = fakeDb((call) => {
        if (call.target === "tingee_links") return { data: [makeLinkRow()] }
        if (call.target === "bank_transactions") {
          return {
            data: [
              {
                id: "btx-missing-1",
                direction: "in",
                booked_at: "2026-12-16T05:00:00.000Z", // Vietnam day 2026-12-16
                raw: { api: { merchantId: 10042, vaAccountNumber: "9900123456789", accountNumber: "123456789" } },
              },
            ],
          }
        }
        if (call.target === "bank_transaction_sources") {
          return { data: [{ bank_transaction_id: "btx-missing-1", source_record_id: "tx-missing-on-tingee" }] }
        }
        if (call.target === "transaction_matches") return { data: [] }
        if (call.target === "rpc:record_tingee_transaction") {
          const args = op(call, "args")?.[0] as Record<string, unknown>
          if (args.p_source_record_id === "tx-conflict-1") {
            return { data: { outcome: "conflict_for_staff", existing_bank_transaction_id: "btx-existing-9" } }
          }
          if (args.p_source_record_id === "tx-ambig-1") {
            return { data: { outcome: "ambiguous_for_staff", candidate_count: 3 } }
          }
          if (args.p_source_record_id === "tx-rpc-fail-1") {
            return { error: { code: "57014", message: "timeout" } }
          }
        }
        if (call.target === "rpc:record_tingee_reconcile_alert") {
          const args = op(call, "args")?.[0] as Record<string, unknown>
          if (args.p_transaction_id === "tx-card-suppressed") {
            return { data: { id: null, outcome: "suppressed_by_parked_webhook" } }
          }
          return {
            data: {
              id: `alert-${String(args.p_alert_code)}`,
              outcome: isRepeat ? "updated" : "inserted",
            },
          }
        }
        return undefined
      }, calls) as unknown as Db

      const client = makeClient({
        getVaPaging: vi.fn(async () => ({
          totalCount: 1,
          items: [makeVaRecord({ status: "inactive" })],
        })),
        getTransactionsPaging: vi.fn(async () => ({
          totalCount: 8,
          items: [
            makeApiTx({ transactionId: "tx-conflict-1" }),
            makeApiTx({ transactionId: "tx-ambig-1" }),
            makeApiTx({ transactionId: "tx-card-suppressed", cashFlowSource: "card" }),
            makeApiTx({ transactionId: "tx-usd-1", currency: "USD" }),
            makeApiTx({ transactionId: "tx-unsupported-1", cashFlowSource: "ewallet" }),
            makeApiTx({ transactionId: "tx-mismatch-1", vaAccountNumber: "9999999999999" }),
            makeApiTx({ transactionId: "tx-bad-norm-1", amount: -1 }),
            makeApiTx({ transactionId: "tx-rpc-fail-1" }),
          ],
        })),
      })

      const summary = await reconcileTingeeAccounts(db, { client, now })
      const alertRpcArgs = calls
        .filter((c) => c.target === "rpc:record_tingee_reconcile_alert")
        .map((c) => op(c, "args")?.[0] as Record<string, unknown>)

      return { summary, alertRpcArgs }
    }

    const first = await runOnce(false)
    const second = await runOnce(true)

    // 10 alerts total: inactive_link, conflict, ambiguous, card (suppressed), non_vnd,
    // unsupported_cash_flow_source, account_mismatch, normalize_failed, rpc_error (tx-scoped),
    // give_tx_missing_in_tingee (day-scoped 2026-12-16).
    expect(first.alertRpcArgs).toHaveLength(10)
    expect(first.summary.alertsPersisted).toBe(9)
    expect(first.summary.alertsSuppressedByWebhook).toBe(1)
    expect(first.summary.alertsPersistenceFailed).toBe(0)
    expect(second.summary.alertsPersisted).toBe(9)
    expect(second.summary.alertsSuppressedByWebhook).toBe(1)
    expect(second.summary.alertsPersistenceFailed).toBe(0)

    // Repeat run sends the exact same deterministic dedupe_ref for every single alert.
    const toKeyList = (rows: Record<string, unknown>[]) =>
      rows.map((r) => `${String(r.p_alert_code)}|${String(r.p_dedupe_ref)}|${String(r.p_transaction_id ?? "")}`)
    expect(toKeyList(second.alertRpcArgs)).toEqual(toKeyList(first.alertRpcArgs))

    expect(first.alertRpcArgs).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          p_receiving_account_id: ACCT_1_ID,
          p_tingee_link_id: LINK_1_ID,
          p_alert_code: "inactive_link",
          p_severity: "warning",
          p_dedupe_ref: `link:${LINK_1_ID}:day:2026-12-18`,
          p_transaction_id: null,
        }),
        expect.objectContaining({
          p_alert_code: "reconcile_conflict_for_staff",
          p_dedupe_ref: "tx:tx-conflict-1",
          p_transaction_id: "tx-conflict-1",
          p_details: expect.objectContaining({ bankBin: "970416", existingBankTransactionId: "btx-existing-9" }),
        }),
        expect.objectContaining({
          p_alert_code: "reconcile_ambiguous_for_staff",
          p_dedupe_ref: "tx:tx-ambig-1",
          p_transaction_id: "tx-ambig-1",
          p_details: expect.objectContaining({ bankBin: "970416", candidateCount: 3 }),
        }),
        expect.objectContaining({
          p_alert_code: "card_payment_refused",
          p_severity: "error",
          p_dedupe_ref: "tx:tx-card-suppressed",
          p_transaction_id: "tx-card-suppressed",
        }),
        expect.objectContaining({
          p_alert_code: "non_vnd_refused",
          p_dedupe_ref: "tx:tx-usd-1",
          p_transaction_id: "tx-usd-1",
          p_details: expect.objectContaining({ currency: "USD" }),
        }),
        expect.objectContaining({
          p_alert_code: "unsupported_cash_flow_source",
          p_dedupe_ref: "tx:tx-unsupported-1",
          p_transaction_id: "tx-unsupported-1",
          p_details: expect.objectContaining({ cashFlowSource: "ewallet" }),
        }),
        expect.objectContaining({
          p_alert_code: "account_mismatch",
          p_dedupe_ref: "tx:tx-mismatch-1",
          p_transaction_id: "tx-mismatch-1",
        }),
        expect.objectContaining({
          p_alert_code: "normalize_failed",
          p_dedupe_ref: "tx:tx-bad-norm-1",
          p_transaction_id: "tx-bad-norm-1",
        }),
        expect.objectContaining({
          p_alert_code: "rpc_error",
          p_dedupe_ref: "tx:tx-rpc-fail-1",
          p_transaction_id: "tx-rpc-fail-1",
        }),
        expect.objectContaining({
          p_alert_code: "give_tx_missing_in_tingee",
          p_dedupe_ref: `link:${LINK_1_ID}:day:2026-12-16`,
          p_transaction_id: null,
          p_details: expect.objectContaining({ missingCount: 1, day: "2026-12-16" }),
        }),
      ])
    )
  })

  it("maps lapsed_plan_suspected, tingee_api_error, and paging alerts to DB-allowlisted codes with link/day dedupeRef", () => {
    const today = "2026-12-18"
    expect(
      toPersistedReconcileAlertInput(
        {
          code: "lapsed_plan_suspected",
          severity: "error",
          linkId: LINK_1_ID,
          receivingAccountId: ACCT_1_ID,
          bankBin: "970416",
          httpStatus: 402,
          reason: "TINGEE_API_HTTP_ERROR",
        },
        today
      )
    ).toMatchObject({
      alertCode: "plan_lapsed",
      dedupeRef: `link:${LINK_1_ID}:day:${today}`,
      transactionId: null,
      details: expect.objectContaining({ httpStatus: 402, reason: "TINGEE_API_HTTP_ERROR" }),
    })

    expect(
      toPersistedReconcileAlertInput(
        {
          code: "tingee_api_error",
          severity: "error",
          linkId: LINK_1_ID,
          receivingAccountId: ACCT_1_ID,
          bankBin: "970416",
          httpStatus: 502,
        },
        today
      )
    ).toMatchObject({
      alertCode: "api_error",
      dedupeRef: `link:${LINK_1_ID}:day:${today}`,
      transactionId: null,
    })

    expect(
      toPersistedReconcileAlertInput(
        {
          code: "reconcile_incomplete_paging",
          severity: "error",
          linkId: LINK_1_ID,
          receivingAccountId: ACCT_1_ID,
          bankBin: "970416",
          reason: "EMPTY_PAGE_BEFORE_TOTAL_0_OF_5",
        },
        today
      )
    ).toMatchObject({
      alertCode: "incomplete_paging",
      dedupeRef: `link:${LINK_1_ID}:day:${today}`,
      transactionId: null,
    })
  })

  it("is fail-soft when alert persistence returns 42P01 (short-circuiting remaining writes) or throws DB errors, without breaking reconciliation", async () => {
    const now = new Date("2026-12-17T19:00:00.000Z")

    // Case 1: Pre-migration 42P01 short-circuits after first call, 0 failures, ok stays true.
    const calls42P01: Call[] = []
    const db42P01 = fakeDb((call) => {
      if (call.target === "tingee_links") return { data: [makeLinkRow()] }
      if (call.target === "bank_transactions") return { data: [] }
      if (call.target === "rpc:record_tingee_transaction") {
        return { data: { outcome: "recorded", bank_transaction_id: "btx-ok-1" } }
      }
      if (call.target === "rpc:record_tingee_reconcile_alert") {
        return { error: { code: "42P01", message: 'relation "give.tingee_reconcile_alerts" does not exist' } }
      }
      return undefined
    }, calls42P01) as unknown as Db

    const client = makeClient({
      getTransactionsPaging: vi.fn(async () => ({
        totalCount: 3,
        items: [
          makeApiTx({ transactionId: "tx-good-1" }),
          makeApiTx({ transactionId: "tx-card-1", cashFlowSource: "card" }),
          makeApiTx({ transactionId: "tx-usd-1", currency: "USD" }),
        ],
      })),
    })

    const res42P01 = await reconcileTingeeAccounts(db42P01, { client, now })
    expect(res42P01.ok).toBe(true)
    expect(res42P01.recordedCount).toBe(1)
    expect(res42P01.alertsPersisted).toBe(0)
    expect(res42P01.alertsPersistenceFailed).toBe(0)
    expect(calls42P01.filter((c) => c.target === "rpc:record_tingee_reconcile_alert")).toHaveLength(1)

    // Case 2: Runtime RPC failure is caught and counted without aborting or flipping summary.ok.
    const callsErr: Call[] = []
    const dbErr = fakeDb((call) => {
      if (call.target === "tingee_links") return { data: [makeLinkRow()] }
      if (call.target === "bank_transactions") return { data: [] }
      if (call.target === "rpc:record_tingee_transaction") {
        return { data: { outcome: "recorded", bank_transaction_id: "btx-ok-2" } }
      }
      if (call.target === "rpc:record_tingee_reconcile_alert") {
        return { error: { code: "57014", message: "statement timeout" } }
      }
      return undefined
    }, callsErr) as unknown as Db

    const resErr = await reconcileTingeeAccounts(dbErr, { client, now })
    expect(resErr.ok).toBe(true)
    expect(resErr.recordedCount).toBe(1)
    expect(resErr.alertsPersisted).toBe(0)
    expect(resErr.alertsPersistenceFailed).toBe(2)
  })

  it("caps persisted alert writes at RECONCILE_MAX_PERSISTED_ALERTS_PER_RUN, prioritizing errors and link-scoped alerts, and counts drops", async () => {
    const calls: Call[] = []
    // 115 tx-scoped `reconcile_ambiguous_for_staff` warnings + 5 tx-scoped `card_payment_refused` errors + 1 link/day-scoped warning.
    const manyRows = [
      ...Array.from({ length: RECONCILE_MAX_PERSISTED_ALERTS_PER_RUN + 15 }, (_, i) =>
        makeApiTx({ transactionId: `tx-ambig-cap-${i}` })
      ),
      ...Array.from({ length: 5 }, (_, i) => makeApiTx({ transactionId: `tx-card-cap-${i}`, cashFlowSource: "card" })),
    ]
    const db = fakeDb((call) => {
      if (call.target === "tingee_links") return { data: [makeLinkRow()] }
      if (call.target === "bank_transactions") {
        // Inject a Give-only row so link/day-scoped `give_tx_missing_in_tingee` (warning) is pushed after tx alerts.
        return {
          data: [
            {
              id: "btx-give-only-cap",
              direction: "in",
              booked_at: "2026-12-16T05:00:00.000Z",
              raw: { api: { merchantId: 10042, vaAccountNumber: "9900123456789", accountNumber: "123456789" } },
            },
          ],
        }
      }
      if (call.target === "bank_transaction_sources") {
        return { data: [{ bank_transaction_id: "btx-give-only-cap", source_record_id: "tx-missing-on-tingee" }] }
      }
      if (call.target === "transaction_matches") return { data: [] }
      if (call.target === "rpc:record_tingee_transaction") {
        return { data: { outcome: "ambiguous_for_staff", candidate_count: 2 } }
      }
      if (call.target === "rpc:record_tingee_reconcile_alert") {
        return { data: { id: "alert-id", outcome: "inserted" } }
      }
      return undefined
    }, calls) as unknown as Db

    const client = makeClient({
      getTransactionsPaging: vi.fn(async (input: TingeeGetTransactionsPagingInput) => {
        const skip = input.skipCount ?? 0
        const limit = input.maxResultCount ?? manyRows.length
        return {
          totalCount: manyRows.length,
          items: manyRows.slice(skip, skip + limit),
        }
      }),
    })

    const summary = await reconcileTingeeAccounts(db, {
      client,
      now: new Date("2026-12-17T19:00:00.000Z"),
    })

    expect(summary.ok).toBe(true)
    expect(summary.cardRefusedCount).toBe(5)
    expect(summary.alertsPersisted).toBe(RECONCILE_MAX_PERSISTED_ALERTS_PER_RUN)
    // Total unique alerts = 115 ambiguous + 5 card errors + 1 give_tx_missing_in_tingee = 121 -> 21 dropped by cap.
    expect(summary.alertsDroppedByCap).toBe(21)

    const alertCalls = calls
      .filter((c) => c.target === "rpc:record_tingee_reconcile_alert")
      .map((c) => op(c, "args")?.[0] as Record<string, unknown>)
    expect(alertCalls).toHaveLength(RECONCILE_MAX_PERSISTED_ALERTS_PER_RUN)
    // All 5 `card_payment_refused` errors come first, then the link/day-scoped `give_tx_missing_in_tingee` warning, before tx-scoped warnings!
    expect(alertCalls.slice(0, 5).map((a) => a.p_alert_code)).toEqual(Array(5).fill("card_payment_refused"))
    expect(alertCalls[5]?.p_alert_code).toBe("give_tx_missing_in_tingee")
    expect(alertCalls[6]?.p_alert_code).toBe("reconcile_ambiguous_for_staff")
  })

  it("still persists finished-link alerts and incomplete_paging when the sweep deadline signal aborts mid-run", async () => {
    const controller = new AbortController()
    const calls: Call[] = []
    const link1 = makeLinkRow({ id: LINK_1_ID, receiving_account_id: ACCT_1_ID, va_account_number: "99001111" })
    const link2 = makeLinkRow({
      id: LINK_2_ID,
      receiving_account_id: ACCT_2_ID,
      va_account_number: "99002222",
    })

    const db = fakeDb((call) => {
      if (call.target === "tingee_links") return { data: [link1, link2] }
      if (call.target === "bank_transactions") return { data: [] }
      if (call.target === "rpc:record_tingee_reconcile_alert") {
        return { data: { id: "alert-aborted-sweep", outcome: "inserted" } }
      }
      return undefined
    }, calls) as unknown as Db

    let vaCalls = 0
    const client = makeClient({
      getVaPaging: vi.fn(async () => {
        vaCalls += 1
        if (vaCalls === 2) {
          // Abort the sweep signal as link 2 begins so link 1 finished cleanly while link 2 aborts.
          controller.abort()
          throw new DOMException("The operation was aborted", "AbortError")
        }
        return {
          totalCount: 1,
          items: [makeVaRecord({ vaAccountNumber: "99001111", bankBin: "970416", status: "ACTIVE" })],
        }
      }),
      getTransactionsPaging: vi.fn(async () => ({
        totalCount: 1,
        items: [
          makeApiTx({
            transactionId: "tx-card-before-abort",
            cashFlowSource: "card",
            vaAccountNumber: "99001111",
          }),
        ],
      })),
    })

    const summary = await reconcileTingeeAccounts(db, {
      client,
      now: new Date("2026-12-17T19:00:00.000Z"),
      concurrency: 1,
      rotateDaily: false,
      signal: controller.signal,
    })

    expect(summary.ok).toBe(false)
    expect(summary.accountsScanned).toBe(2)
    expect(summary.accountsFailed).toBe(1)
    expect(summary.nextCursor).toBe(link2.id)
    expect(summary.alertsPersisted).toBe(2)
    expect(summary.alertsPersistenceFailed).toBe(0)

    const alertCalls = calls
      .filter((c) => c.target === "rpc:record_tingee_reconcile_alert")
      .map((c) => op(c, "args")?.[0] as Record<string, unknown>)
    // Link-scoped `incomplete_paging` error is prioritized first, followed by link 1's tx-scoped `card_payment_refused` error!
    expect(alertCalls.map((a) => a.p_alert_code)).toEqual(["incomplete_paging", "card_payment_refused"])
    expect(alertCalls[0]).toMatchObject({
      p_receiving_account_id: link2.receiving_account_id,
      p_tingee_link_id: link2.id,
      p_alert_code: "incomplete_paging",
      p_severity: "error",
      p_dedupe_ref: `link:${link2.id}:deadline:2026-12-18`,
      p_details: expect.objectContaining({
        sourceCode: "reconcile_deadline_exceeded",
        reason: `resume_link:${link2.id}`,
      }),
    })
    expect(alertCalls[1]).toMatchObject({
      p_receiving_account_id: link1.receiving_account_id,
      p_alert_code: "card_payment_refused",
      p_dedupe_ref: "tx:tx-card-before-abort",
      p_transaction_id: "tx-card-before-abort",
    })
  })

  it("deduplicates reconcile_deadline_exceeded across continuation hops via the daily sweep pivot and keeps it distinct from per-link incomplete_paging (DOS/Give#869)", async () => {
    const now = new Date("2026-12-18T19:00:00.000Z") // VN 2026-12-19 rotates [L1, L2, L3] -> [L2, L3, L1]
    const link1 = makeLinkRow({ id: LINK_1_ID, receiving_account_id: ACCT_1_ID, tingee_merchant_id: "10042" })
    const link2 = makeLinkRow({
      id: LINK_2_ID,
      receiving_account_id: ACCT_2_ID,
      tingee_merchant_id: "20099",
      account_number: "987654321",
      va_account_number: "9900987654321",
    })
    const link3 = makeLinkRow({
      id: LINK_3_ID,
      receiving_account_id: ACCT_3_ID,
      tingee_merchant_id: "30099",
      account_number: "555666777",
      va_account_number: "9900555666777",
    })

    const vaForMerchant = (merchantId?: number) => {
      if (merchantId === 20099) {
        return makeVaRecord({ merchantId: 20099, accountNumber: "987654321", vaAccountNumber: "9900987654321" })
      }
      if (merchantId === 30099) {
        return makeVaRecord({ merchantId: 30099, accountNumber: "555666777", vaAccountNumber: "9900555666777" })
      }
      return makeVaRecord({ merchantId: 10042 })
    }

    const seenKeys = new Set<string>()
    const makeMultiHopDb = (calls: Call[]) =>
      fakeDb((call) => {
        if (call.target === "tingee_links") return { data: [link1, link2, link3] }
        if (call.target === "bank_transactions") return { data: [] }
        if (call.target === "rpc:record_tingee_reconcile_alert") {
          const args = op(call, "args")?.[0] as Record<string, unknown>
          const key = `${args.p_receiving_account_id}:${args.p_alert_code}:${args.p_dedupe_ref}`
          const existed = seenKeys.has(key)
          seenKeys.add(key)
          return { data: { id: "alert-deadline-hop", outcome: existed ? "updated" : "inserted" } }
        }
        return undefined
      }, calls) as unknown as Db

    // Hop 0: pivot is LINK_2_ID; finishes LINK_2_ID (with a per-link paging error) then aborts on LINK_3_ID.
    const hop0Controller = new AbortController()
    const hop0Calls: Call[] = []
    const hop0 = await reconcileTingeeAccounts(makeMultiHopDb(hop0Calls), {
      client: makeClient({
        getVaPaging: vi.fn(async (input: TingeeGetVaPagingInput) => {
          if (input.merchantId === 30099) {
            hop0Controller.abort()
            throw new DOMException("The operation was aborted", "AbortError")
          }
          return { totalCount: 1, items: [vaForMerchant(input.merchantId)] }
        }),
        getTransactionsPaging: vi.fn(async () => ({
          // totalCount exceeds returned items on an empty page -> triggers per-link `reconcile_incomplete_paging` on LINK_2_ID.
          totalCount: 50,
          items: [],
        })),
      }),
      now,
      concurrency: 1,
      signal: hop0Controller.signal,
    })

    expect(hop0.ok).toBe(false)
    expect(hop0.nextCursor).toBe(`${LINK_2_ID}:${LINK_3_ID}`)
    const hop0Alerts = hop0Calls
      .filter((c) => c.target === "rpc:record_tingee_reconcile_alert")
      .map((c) => op(c, "args")?.[0] as Record<string, unknown>)
    // Both per-link `incomplete_paging` (`day:2026-12-19`) and sweep `deadline` (`deadline:2026-12-19`) persist without colliding!
    expect(hop0Alerts).toHaveLength(2)
    expect(hop0Alerts).toContainEqual(
      expect.objectContaining({
        p_receiving_account_id: ACCT_2_ID,
        p_tingee_link_id: LINK_2_ID,
        p_alert_code: "incomplete_paging",
        p_dedupe_ref: `link:${LINK_2_ID}:deadline:2026-12-19`,
        p_details: expect.objectContaining({
          sourceCode: "reconcile_deadline_exceeded",
          reason: `resume_link:${LINK_3_ID}`,
          skippedCount: 2,
        }),
      })
    )
    expect(hop0Alerts).toContainEqual(
      expect.objectContaining({
        p_receiving_account_id: ACCT_2_ID,
        p_tingee_link_id: LINK_2_ID,
        p_alert_code: "incomplete_paging",
        p_dedupe_ref: `link:${LINK_2_ID}:day:2026-12-19`,
        p_details: expect.objectContaining({
          sourceCode: "reconcile_incomplete_paging",
        }),
      })
    )

    // Hop 1: resumes from `${LINK_2_ID}:${LINK_3_ID}`, finishes LINK_3_ID, then aborts on LINK_1_ID.
    // Must upsert the EXACT same pivot-anchored row (`ACCT_2_ID`, `link:${LINK_2_ID}:deadline:2026-12-19`).
    const hop1Controller = new AbortController()
    const hop1Calls: Call[] = []
    const hop1 = await reconcileTingeeAccounts(makeMultiHopDb(hop1Calls), {
      client: makeClient({
        getVaPaging: vi.fn(async (input: TingeeGetVaPagingInput) => {
          if (input.merchantId === 10042) {
            hop1Controller.abort()
            throw new DOMException("The operation was aborted", "AbortError")
          }
          return { totalCount: 1, items: [vaForMerchant(input.merchantId)] }
        }),
      }),
      now,
      startFromLinkId: hop0.nextCursor,
      concurrency: 1,
      signal: hop1Controller.signal,
    })

    expect(hop1.ok).toBe(false)
    expect(hop1.nextCursor).toBe(`${LINK_2_ID}:${LINK_1_ID}`)
    const hop1Alerts = hop1Calls
      .filter((c) => c.target === "rpc:record_tingee_reconcile_alert")
      .map((c) => op(c, "args")?.[0] as Record<string, unknown>)
    expect(hop1Alerts).toHaveLength(1)
    expect(hop1Alerts[0]).toMatchObject({
      p_receiving_account_id: ACCT_2_ID,
      p_tingee_link_id: LINK_2_ID,
      p_alert_code: "incomplete_paging",
      p_dedupe_ref: `link:${LINK_2_ID}:deadline:2026-12-19`,
      p_details: expect.objectContaining({
        sourceCode: "reconcile_deadline_exceeded",
        reason: `resume_link:${LINK_1_ID}`,
        skippedCount: 1,
      }),
    })

    // Hop 2: finishes LINK_1_ID cleanly -> zero deadline alerts emitted.
    const hop2Calls: Call[] = []
    const hop2 = await reconcileTingeeAccounts(makeMultiHopDb(hop2Calls), {
      client: makeClient({
        getVaPaging: vi.fn(async (input: TingeeGetVaPagingInput) => ({
          totalCount: 1,
          items: [vaForMerchant(input.merchantId)],
        })),
      }),
      now,
      startFromLinkId: hop1.nextCursor,
      concurrency: 1,
    })
    expect(hop2.ok).toBe(true)
    expect(hop2.nextCursor).toBeNull()
    expect(hop2Calls.filter((c) => c.target === "rpc:record_tingee_reconcile_alert")).toHaveLength(0)
  })

  it("accurately counts alertsAlreadyDismissed alongside alertsPersisted and alertsSuppressedByWebhook (DOS/Give#869)", async () => {
    const now = new Date("2026-12-17T19:00:00.000Z")
    const db = fakeDb((call) => {
      if (call.target === "tingee_links") return { data: [makeLinkRow()] }
      if (call.target === "bank_transactions") return { data: [] }
      if (call.target === "rpc:record_tingee_reconcile_alert") {
        const args = op(call, "args")?.[0] as Record<string, unknown>
        if (args.p_transaction_id === "tx-card-dismissed-1" || args.p_transaction_id === "tx-card-dismissed-2") {
          return { data: { id: "alert-dismissed", outcome: "already_dismissed" } }
        }
        if (args.p_transaction_id === "tx-card-parked") {
          return { data: { id: null, outcome: "suppressed_by_parked_webhook" } }
        }
        if (args.p_transaction_id === "tx-usd-updated") {
          return { data: { id: "alert-updated", outcome: "updated" } }
        }
        return { data: { id: "alert-inserted", outcome: "inserted" } }
      }
      return undefined
    }) as unknown as Db

    const client = makeClient({
      getTransactionsPaging: vi.fn(async () => ({
        totalCount: 5,
        items: [
          makeApiTx({ transactionId: "tx-card-inserted", cashFlowSource: "card" }),
          makeApiTx({ transactionId: "tx-usd-updated", currency: "USD" }),
          makeApiTx({ transactionId: "tx-card-dismissed-1", cashFlowSource: "card" }),
          makeApiTx({ transactionId: "tx-card-dismissed-2", cashFlowSource: "card" }),
          makeApiTx({ transactionId: "tx-card-parked", cashFlowSource: "card" }),
        ],
      })),
    })

    const summary = await reconcileTingeeAccounts(db, { client, now })
    expect(summary.ok).toBe(true)
    expect(summary.alertsPersisted).toBe(2)
    expect(summary.alertsAlreadyDismissed).toBe(2)
    expect(summary.alertsSuppressedByWebhook).toBe(1)
    expect(summary.alertsPersistenceFailed).toBe(0)
    expect(summary.alertsDroppedByCap).toBe(0)
  })
})
