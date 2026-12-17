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
  RECONCILE_DEFAULT_LOOKBACK_MS,
  RECONCILE_MAX_LOOKBACK_MS,
  RECONCILE_OVERLAP_MS,
  reconcileTingeeAccounts,
  sliceReconcileWindows,
  vietnamCalendarDay,
} from "./reconcile"

const LINK_1_ID = "11111111-1111-4111-8111-111111111111"
const ACCT_1_ID = "22222222-2222-4222-8222-222222222222"
const LINK_2_ID = "33333333-3333-4333-8333-333333333333"
const ACCT_2_ID = "44444444-4444-4444-8444-444444444444"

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
    ...overrides,
  }
}

describe("Tingee reconcile pure helpers (DOS/Give#29)", () => {
  it("computes lookback window with 2-day overlap and 30-day safety clamp", () => {
    const now = new Date("2026-12-17T19:00:00.000Z")

    // Default when no prior reconcile exists: 24h + 2d overlap = 3 days.
    const defaultSince = computeReconcileSince(now, null)
    expect(now.getTime() - defaultSince.getTime()).toBe(RECONCILE_DEFAULT_LOOKBACK_MS + RECONCILE_OVERLAP_MS)

    // With prior reconcile 12 days ago: 12d + 2d overlap = 14 days.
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
  it("chunks >10-day lookback windows with 2-day overlap, pages at MAX_TINGEE_PAGE_SIZE, and records via='reconcile'", async () => {
    const now = new Date("2026-12-17T19:00:00.000Z")
    const lastReconcileAt = new Date(now.getTime() - 12 * 24 * 60 * 60 * 1_000).toISOString()

    const calls: Call[] = []
    const handler: Handler = (call) => {
      if (call.target === "tingee_links") return { data: [makeLinkRow()] }
      if (call.target === "bank_transaction_sources" && op(call, "limit")?.[0] === 1) {
        return { data: { created_at: lastReconcileAt } }
      }
      if (call.target === "bank_transactions") {
        return {
          data: [
            { id: "btx-existing-wh", direction: "in", booked_at: "2026-12-16T03:00:00.000Z" },
            { id: "btx-missing-in-tingee", direction: "in", booked_at: "2026-12-15T03:00:00.000Z" },
          ],
        }
      }
      if (call.target === "bank_transaction_sources") {
        return {
          data: [
            { bank_transaction_id: "btx-existing-wh", source_record_id: "tx-dup-webhook" },
            { bank_transaction_id: "btx-missing-in-tingee", source_record_id: "tx-gone-from-tingee" },
          ],
        }
      }
      if (call.target === "transaction_matches") {
        return { data: [{ bank_transaction_id: "btx-existing-wh" }] }
      }
      if (call.target === "rpc:record_tingee_transaction") {
        const args = op(call, "args")?.[0] as Record<string, unknown>
        if (args.p_source_record_id === "tx-dup-webhook") {
          return { data: { outcome: "duplicate", bank_transaction_id: "btx-existing-wh" } }
        }
        if (args.p_source_record_id === "tx-paired-csv") {
          return { data: { outcome: "paired_existing", bank_transaction_id: "btx-csv-1" } }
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
      // Window 1 returns a duplicate webhook row and a paired CSV row; window 2 returns a missed webhook row.
      const isSecondWindow = input.endTime.getTime() === now.getTime()
      if (!isSecondWindow) {
        return {
          totalCount: 2,
          items: [
            makeApiTx({ transactionId: "tx-dup-webhook", transactionDate: "20261216100000" }),
            makeApiTx({ transactionId: "tx-paired-csv", transactionDate: "20261216110000" }),
          ],
        }
      }
      return {
        totalCount: 1,
        items: [makeApiTx({ transactionId: "tx-new-missed", transactionDate: "20261217120000" })],
      }
    })
    const client = makeClient({ getTransactionsPaging })

    const summary = await reconcileTingeeAccounts(db, { client, now })

    expect(summary.ok).toBe(true)
    expect(summary.accountsScanned).toBe(1)
    expect(summary.accountsFailed).toBe(0)
    expect(summary.fetchedCount).toBe(3)
    expect(summary.recordedCount).toBe(1)
    expect(summary.duplicateCount).toBe(1)
    expect(summary.pairedExistingCount).toBe(1)
    expect(summary.missingInGiveBeforeRun).toBe(1)
    expect(summary.missingInTingee).toBe(1)
    // Incoming tracked: btx-existing-wh (matched), btx-missing-in-tingee (unmatched), btx-csv-1 (unmatched), btx-new-1 (matched) => 2/4 = 0.5
    expect(summary.matchedCount).toBe(2)
    expect(summary.unmatchedCount).toBe(2)
    expect(summary.autoMatchRate).toBe(0.5)

    // Verify 2 <=10-day windows were queried with MAX_TINGEE_PAGE_SIZE and merchantId.
    expect(getTransactionsPaging).toHaveBeenCalledTimes(2)
    for (const [input] of getTransactionsPaging.mock.calls) {
      expect(input.maxResultCount).toBe(MAX_TINGEE_PAGE_SIZE)
      expect(input.merchantId).toBe(10042)
      expect(input.endTime.getTime() - input.startTime.getTime()).toBeLessThanOrEqual(MAX_TINGEE_PAGING_WINDOW_MS)
    }

    // Verify every RPC call passes via="reconcile" (never "api_poll") and masks counterparty accounts.
    const rpcCalls = calls.filter((c) => c.target === "rpc:record_tingee_transaction")
    expect(rpcCalls).toHaveLength(3)
    for (const rpcCall of rpcCalls) {
      const args = op(rpcCall, "args")?.[0] as Record<string, unknown>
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

  it("refuses cashFlowSource='card', non-VND rows, and account mismatches with zero RPC mutations", async () => {
    const calls: Call[] = []
    const db = fakeDb((call) => {
      if (call.target === "tingee_links") return { data: [makeLinkRow()] }
      if (call.target === "bank_transaction_sources" && op(call, "limit")?.[0] === 1) return { data: null }
      if (call.target === "bank_transactions") return { data: [] }
      return undefined
    }, calls) as unknown as Db

    const client = makeClient({
      getTransactionsPaging: vi.fn(async () => ({
        totalCount: 3,
        items: [
          makeApiTx({ transactionId: "tx-card-1", cashFlowSource: "card" }),
          makeApiTx({ transactionId: "tx-usd-1", currency: "USD" }),
          makeApiTx({ transactionId: "tx-other-va", vaAccountNumber: "9999999999999" }),
        ],
      })),
    })

    const summary = await reconcileTingeeAccounts(db, {
      client,
      now: new Date("2026-12-17T19:00:00.000Z"),
    })

    expect(summary.cardRefusedCount).toBe(1)
    expect(summary.nonVndRefusedCount).toBe(1)
    expect(summary.rejectedCount).toBe(1)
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
      ])
    )
  })

  it("surfaces conflict_for_staff and ambiguous_for_staff outcomes as structured staff alerts", async () => {
    const db = fakeDb((call) => {
      if (call.target === "tingee_links") return { data: [makeLinkRow()] }
      if (call.target === "bank_transaction_sources" && op(call, "limit")?.[0] === 1) return { data: null }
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

  it("detects inactive links via getVaPaging while still sweeping lookback transactions, and isolates lapsed-plan errors", async () => {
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
      if (call.target === "bank_transaction_sources" && op(call, "limit")?.[0] === 1) return { data: null }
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
    })

    expect(summary.accountsScanned).toBe(2)
    expect(summary.accountsFailed).toBe(1)
    expect(summary.lapsedPlanErrors).toBe(1)
    expect(summary.inactiveLinksDetected).toBe(1)
    expect(summary.recordedCount).toBe(1)

    expect(summary.accounts[0]).toMatchObject({
      linkId: LINK_1_ID,
      linkHealth: "error",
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
})
