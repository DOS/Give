import { describe, expect, it, vi } from "vitest"

import type { Db } from "@/lib/campaigns"
import { InboundError, processInboundEvent, type InboundEvent } from "@/server/inbound"
import { inboundProcessors } from "@/server/inbound/processors"
import { fakeDb, op, type Call, type Handler } from "@/test/fake-db"

import type { TingeeApiTransactionRecord, TingeeClient } from "./client"
import { createTingeeProcessor, tingeeProcessor } from "./processor"
import { isUnlinkedOnlyTingeeAccount } from "./rpc"

const EVENT_ID = "11111111-1111-4111-8111-111111111111"
const ACCOUNT_ID = "22222222-2222-4222-8222-222222222222"
const LINK_ID = "33333333-3333-4333-8333-333333333333"
const BANK_TX_ID = "44444444-4444-4444-8444-444444444444"
const CAMPAIGN_ID = "55555555-5555-4555-8555-555555555555"
const CONTRIBUTION_ID = "66666666-6666-4666-8666-666666666666"

const ACTIVE_ACB_LINK_ROW = {
  id: LINK_ID,
  receiving_account_id: ACCOUNT_ID,
  tingee_merchant_id: "1042",
  tingee_shop_id: "88",
  merchant_account_number_id: "501",
  bank_bin: "970416",
  account_number: "16888899",
  va_account_number: "16888899",
  link_mode: "real_account",
  notifies_debit: true,
  status: "active",
}

function webhookPayload(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    clientId: "tingee-client-01",
    transactionCode: "FT26296081245731",
    amount: 500000,
    content: "UNG HO GV2468AC",
    bank: "ACB",
    accountNumber: "16888899",
    vaAccountNumber: "16888899",
    transactionDate: "20261217143015",
    type: "credit",
    ...overrides,
  }
}

function apiTxRow(overrides: Partial<TingeeApiTransactionRecord> = {}): TingeeApiTransactionRecord {
  return {
    transactionId: "tingee-tx-uuid-001",
    merchantId: 1042,
    shopId: 88,
    bankBin: "970416",
    code: "FT26296081245731",
    amount: 500000,
    type: "credit",
    content: "UNG HO GV2468AC",
    currency: "VND",
    accountNumber: "16888899",
    vaAccountNumber: "16888899",
    transactionDate: "20261217143015",
    billId: null,
    cashFlowSource: "bank-transfer",
    counterpartyName: "NGUYEN THI DONOR",
    counterpartyAccountNumber: "098765432109",
    ...overrides,
  }
}

function makeEvent(payload: unknown = webhookPayload()): InboundEvent {
  return {
    id: EVENT_ID,
    channel: "tingee",
    dedupe_key: "tingee:sha256:abc",
    received_at: "2026-12-17T07:30:16.000Z",
    payload,
  }
}

function mockClient(rowsSequence: TingeeApiTransactionRecord[][]): {
  client: TingeeClient
  getTransactionsPaging: ReturnType<typeof vi.fn>
  getVaPaging: ReturnType<typeof vi.fn>
} {
  const getTransactionsPaging = vi.fn()
  for (const rows of rowsSequence) {
    getTransactionsPaging.mockResolvedValueOnce({
      totalCount: rows.length,
      items: rows,
    })
  }
  const getVaPaging = vi.fn()
  return {
    getTransactionsPaging,
    getVaPaging,
    client: {
      getTransactionsPaging,
      getVaPaging,
      createDebit: vi.fn(),
      createMerchant: vi.fn(),
      createBankLinkSession: vi.fn(),
      deleteVa: vi.fn(),
    },
  }
}

describe("tingeeProcessor", () => {
  it("is registered in inboundProcessors for the reprocess-inbound cron", () => {
    expect(inboundProcessors.tingee).toBe(tingeeProcessor)
  })

  it("confirms a valid webhook via get-paging and records it via record_tingee_transaction (test 1)", async () => {
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {})
    const calls: Call[] = []
    const handle: Handler = (call) => {
      if (call.target === "rpc:begin_inbound_attempt") return { data: "started" }
      if (call.target === "inbound_events") {
        return { data: { id: EVENT_ID, channel: "tingee", signature_valid: true } }
      }
      if (call.target === "tingee_links") {
        return { data: [ACTIVE_ACB_LINK_ROW] }
      }
      if (call.target === "rpc:record_tingee_transaction") {
        return {
          data: {
            outcome: "recorded",
            bank_transaction_id: BANK_TX_ID,
            match_result: {
              outcome: "matched",
              campaign_id: CAMPAIGN_ID,
              contribution_id: CONTRIBUTION_ID,
            },
          },
        }
      }
      if (call.target === "rpc:complete_inbound_event") {
        const args = op(call, "args")?.[0] as { p_error: string | null } | undefined
        return { data: args?.p_error === null ? "2026-12-17T07:30:17.000Z" : null }
      }
      return { data: null }
    }

    const db = fakeDb(handle, calls) as unknown as Db
    const { client, getTransactionsPaging } = mockClient([[apiTxRow()]])
    const processor = createTingeeProcessor({
      client,
      sleep: async () => {},
    })

    const outcome = await processInboundEvent(db, makeEvent(), processor)
    expect(outcome).toBe("processed")
    expect(getTransactionsPaging).toHaveBeenCalledTimes(1)

    const recordCall = calls.find((c) => c.target === "rpc:record_tingee_transaction")
    expect(recordCall).toBeDefined()
    expect(op(recordCall!, "args")?.[0]).toMatchObject({
      p_receiving_account_id: ACCOUNT_ID,
      p_inbound_event_id: EVENT_ID,
      p_via: "webhook",
      p_source_record_id: "tingee-tx-uuid-001",
      p_bank_reference: "FT26296081245731",
      p_direction: "in",
      p_amount: 500000,
      p_asset: "VND",
      p_description: "UNG HO GV2468AC",
      p_counterparty_name: "NGUYEN THI DONOR",
      p_counterparty_account_masked: "****2109",
      p_balance_after: null,
    })

    const completeCall = calls.find((c) => c.target === "rpc:complete_inbound_event")
    expect(op(completeCall!, "args")?.[0]).toEqual({
      p_inbound_event_id: EVENT_ID,
      p_error: null,
      p_final: false,
    })
    warnSpy.mockRestore()
  })

  it.each(["duplicate", "paired_existing"] as const)(
    "completes idempotently without double-posting when record_tingee_transaction returns '%s' (Section 8 tests 1 & 2)",
    async (rpcOutcome) => {
      const calls: Call[] = []
      const db = fakeDb((call) => {
        if (call.target === "inbound_events") {
          return { data: { id: EVENT_ID, channel: "tingee", signature_valid: true } }
        }
        if (call.target === "tingee_links") return { data: [ACTIVE_ACB_LINK_ROW] }
        if (call.target === "rpc:record_tingee_transaction") {
          return {
            data: {
              outcome: rpcOutcome,
              bank_transaction_id: BANK_TX_ID,
              campaign_id: CAMPAIGN_ID,
              contribution_id: CONTRIBUTION_ID,
            },
          }
        }
        return { data: null }
      }, calls) as unknown as Db

      const { client } = mockClient([[apiTxRow()]])
      const processor = createTingeeProcessor({ client, sleep: async () => {} })

      await expect(processor(db, makeEvent(), new AbortController().signal)).resolves.toBeUndefined()
    }
  )

  it("retries once on webhook->API lag and throws retryable TINGEE_TX_NOT_INDEXED_YET if still absent", async () => {
    const db = fakeDb((call) => {
      if (call.target === "inbound_events") {
        return { data: { id: EVENT_ID, channel: "tingee", signature_valid: true } }
      }
      if (call.target === "tingee_links") return { data: [ACTIVE_ACB_LINK_ROW] }
      if (call.target === "rpc:record_tingee_transaction") {
        return {
          data: {
            outcome: "recorded",
            bank_transaction_id: BANK_TX_ID,
            campaign_id: CAMPAIGN_ID,
            contribution_id: null,
          },
        }
      }
      return { data: null }
    }) as unknown as Db

    const sleepSpy = vi.fn(async () => {})
    const { client: lagRecoveredClient, getTransactionsPaging: recoveredPaging } = mockClient([[], [apiTxRow()]])
    const recoveredProcessor = createTingeeProcessor({
      client: lagRecoveredClient,
      retryDelayMs: 50,
      sleep: sleepSpy,
    })

    await expect(
      recoveredProcessor(db, makeEvent(webhookPayload({ billId: "BILL-01" })), new AbortController().signal)
    ).resolves.toBeUndefined()
    expect(sleepSpy).toHaveBeenCalledTimes(1)
    expect(recoveredPaging).toHaveBeenCalledTimes(2)
    // First query uses narrow ±2h window with billId; retry widens to ±24h without billId filter.
    const firstPagingInput = recoveredPaging.mock.calls[0][0] as {
      startTime: Date
      endTime: Date
      billId?: string
    }
    const secondPagingInput = recoveredPaging.mock.calls[1][0] as {
      startTime: Date
      endTime: Date
      billId?: string
    }
    expect(firstPagingInput.billId).toBe("BILL-01")
    expect(firstPagingInput.endTime.getTime() - firstPagingInput.startTime.getTime()).toBe(4 * 60 * 60 * 1_000)
    expect(secondPagingInput.billId).toBeUndefined()
    expect(secondPagingInput.endTime.getTime() - secondPagingInput.startTime.getTime()).toBe(48 * 60 * 60 * 1_000)

    const { client: stillLaggingClient } = mockClient([[], []])
    const laggingProcessor = createTingeeProcessor({
      client: stillLaggingClient,
      sleep: async () => {},
    })

    let caught: unknown
    try {
      await laggingProcessor(db, makeEvent(), new AbortController().signal)
    } catch (err) {
      caught = err
    }
    expect(caught).toBeInstanceOf(InboundError)
    expect((caught as InboundError).code).toBe("TINGEE_TX_NOT_INDEXED_YET")
    expect((caught as InboundError).final).toBe(false)
  })

  it("parks mismatches for staff (p_final = false) and ends card rows (p_final = true) with zero money writes", async () => {
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {})
    let parkedAt: string | null = "2026-12-17T07:30:18.000Z"
    const calls: Call[] = []
    const db = fakeDb((call) => {
      if (call.target === "rpc:begin_inbound_attempt") return { data: "started" }
      if (call.target === "inbound_events") {
        return {
          data: {
            id: EVENT_ID,
            channel: "tingee",
            signature_valid: true,
            parked_at: parkedAt,
          },
        }
      }
      if (call.target === "tingee_links") return { data: [ACTIVE_ACB_LINK_ROW] }
      if (call.target === "rpc:complete_inbound_event") {
        const args = op(call, "args")?.[0] as { p_error: string | null } | undefined
        return { data: args?.p_error === null ? "2026-12-17T07:30:18.000Z" : null }
      }
      return { data: null }
    }, calls) as unknown as Db

    // API reports 100,000 VND while tampered webhook claimed 500,000 VND -> parks without writing money.
    const { client } = mockClient([[apiTxRow({ amount: 100000 })]])
    const processor = createTingeeProcessor({ client, sleep: async () => {} })

    const outcome = await processInboundEvent(db, makeEvent(), processor)
    expect(outcome).toBe("parked")
    expect(calls.find((c) => c.target === "rpc:record_tingee_transaction")).toBeUndefined()

    const completeCall = calls.find((c) => c.target === "rpc:complete_inbound_event")
    expect(op(completeCall!, "args")?.[0]).toEqual({
      p_inbound_event_id: EVENT_ID,
      p_error: "TINGEE_MISMATCH_AMOUNT",
      p_final: false,
    })

    // Card cashFlowSource on API row is a permanent zero-custody violation -> ends immediately (p_final = true).
    parkedAt = null
    calls.length = 0
    const { client: cardClient } = mockClient([[apiTxRow({ cashFlowSource: "card" })]])
    const cardProcessor = createTingeeProcessor({ client: cardClient, sleep: async () => {} })
    const cardOutcome = await processInboundEvent(db, makeEvent(), cardProcessor)
    expect(cardOutcome).toBe("pending")
    expect(calls.find((c) => c.target === "rpc:record_tingee_transaction")).toBeUndefined()
    const cardComplete = calls.find((c) => c.target === "rpc:complete_inbound_event")
    expect(op(cardComplete!, "args")?.[0]).toEqual({
      p_inbound_event_id: EVENT_ID,
      p_error: "TINGEE_UNSUPPORTED_CASH_FLOW_SOURCE",
      p_final: true,
    })
    warnSpy.mockRestore()
  })

  it.each([
    ["conflict_for_staff", "TINGEE_CONFLICT_FOR_STAFF"],
    ["ambiguous_for_staff", "TINGEE_AMBIGUOUS_FOR_STAFF"],
  ] as const)(
    "maps '%s' RPC outcome to parkable staff-review error %s (final = false)",
    async (rpcOutcome, expectedCode) => {
      const db = fakeDb((call) => {
        if (call.target === "inbound_events") {
          return { data: { id: EVENT_ID, channel: "tingee", signature_valid: true } }
        }
        if (call.target === "tingee_links") return { data: [ACTIVE_ACB_LINK_ROW] }
        if (call.target === "rpc:record_tingee_transaction") {
          return {
            data: {
              outcome: rpcOutcome,
              existing_bank_transaction_id: BANK_TX_ID,
              candidate_count: 2,
            },
          }
        }
        return { data: null }
      }) as unknown as Db

      const { client } = mockClient([[apiTxRow()]])
      const processor = createTingeeProcessor({ client, sleep: async () => {} })

      await expect(processor(db, makeEvent(), new AbortController().signal)).rejects.toMatchObject({
        code: expectedCode,
        final: false,
      })
    }
  )

  it("refuses to process events with signature_valid = false (Section 8 test 12 defensive check)", async () => {
    const calls: Call[] = []
    const db = fakeDb((call) => {
      if (call.target === "inbound_events") {
        return { data: { id: EVENT_ID, channel: "tingee", signature_valid: false } }
      }
      return { data: null }
    }, calls) as unknown as Db

    const { client, getTransactionsPaging } = mockClient([[apiTxRow()]])
    const processor = createTingeeProcessor({ client, sleep: async () => {} })

    await expect(processor(db, makeEvent(), new AbortController().signal)).rejects.toMatchObject({
      code: "TINGEE_SIGNATURE_INVALID",
      final: true,
    })
    expect(getTransactionsPaging).not.toHaveBeenCalled()
    expect(calls.find((c) => c.target === "rpc:record_tingee_transaction")).toBeUndefined()
  })

  it("keeps non-zero-custody errors non-final for staff parking and resolves bank-less links", async () => {
    const db = fakeDb((call) => {
      if (call.target === "inbound_events") {
        return { data: { id: EVENT_ID, channel: "tingee", signature_valid: true } }
      }
      if (call.target === "tingee_links") return { data: [ACTIVE_ACB_LINK_ROW] }
      if (call.target === "rpc:record_tingee_transaction") {
        return {
          data: {
            outcome: "recorded",
            bank_transaction_id: BANK_TX_ID,
            match_result: { outcome: "matched", campaign_id: CAMPAIGN_ID, contribution_id: CONTRIBUTION_ID },
          },
        }
      }
      return { data: null }
    }) as unknown as Db

    // Unrecognized bank display label resolves via unique active account link + authoritative API bankBin.
    const { client: fallbackClient, getTransactionsPaging } = mockClient([[apiTxRow()]])
    const fallbackProcessor = createTingeeProcessor({ client: fallbackClient, sleep: async () => {} })
    await expect(
      fallbackProcessor(db, makeEvent(webhookPayload({ bank: "Unknown Partner Label" })), new AbortController().signal)
    ).resolves.toBeUndefined()
    expect(getTransactionsPaging.mock.calls[0][0]).toMatchObject({ sorting: "transactionDate asc" })

    // Explicitly unsupported bank (Techcombank) stays non-final, while unknown account on a known bank is final (DOS/Give#862).
    await expect(
      fallbackProcessor(db, makeEvent(webhookPayload({ bank: "Techcombank" })), new AbortController().signal)
    ).rejects.toMatchObject({
      code: "TINGEE_UNSUPPORTED_BANK",
      final: false,
    })

    const unknownAcctDb = fakeDb((call) => {
      if (call.target === "inbound_events") {
        return { data: { id: EVENT_ID, channel: "tingee", signature_valid: true } }
      }
      if (call.target === "tingee_links") return { data: [] }
      return { data: null }
    }) as unknown as Db
    await expect(
      fallbackProcessor(
        unknownAcctDb,
        makeEvent(webhookPayload({ bank: "ACB", accountNumber: "9999999999" })),
        new AbortController().signal
      )
    ).rejects.toMatchObject({
      code: "TINGEE_UNKNOWN_ACCOUNT",
      final: true,
    })

    // When a matching `pending` link exists (bank-link activation still in flight), TINGEE_UNKNOWN_ACCOUNT stays retryable (final = false),
    // even when historical `unlinked` rows also exist on the same account.
    const pendingAndUnlinkedDb = fakeDb((call) => {
      if (call.target === "inbound_events") {
        return { data: { id: EVENT_ID, channel: "tingee", signature_valid: true } }
      }
      if (call.target === "tingee_links") {
        const isPendingOrUnlinkedQuery = call.ops.some(
          ([n, col, val]) => n === "eq" && col === "status" && (val === "pending" || val === "unlinked")
        )
        return { data: isPendingOrUnlinkedQuery ? [{ id: LINK_ID }] : [] }
      }
      return { data: null }
    }) as unknown as Db
    await expect(
      isUnlinkedOnlyTingeeAccount(pendingAndUnlinkedDb, {
        bankBin: "970416",
        vaAccountNumber: "16888899",
        accountNumber: "16888899",
      })
    ).resolves.toBe(false)
    await expect(
      fallbackProcessor(
        pendingAndUnlinkedDb,
        makeEvent(webhookPayload({ bank: "ACB", accountNumber: "16888899" })),
        new AbortController().signal
      )
    ).rejects.toMatchObject({
      code: "TINGEE_UNKNOWN_ACCOUNT",
      final: false,
    })

    await expect(
      fallbackProcessor(db, makeEvent(webhookPayload({ amount: "500000.00" })), new AbortController().signal)
    ).rejects.toMatchObject({
      code: "TINGEE_INVALID_AMOUNT",
      final: false,
    })

    // Non-content GIVE_* DB error (e.g. GIVE_ACCOUNT_NOT_FOUND) stays non-final so it parks for staff.
    const errDb = fakeDb((call) => {
      if (call.target === "inbound_events") {
        return { data: { id: EVENT_ID, channel: "tingee", signature_valid: true } }
      }
      if (call.target === "tingee_links") return { data: [ACTIVE_ACB_LINK_ROW] }
      if (call.target === "rpc:record_tingee_transaction") {
        return { data: null, error: { code: "P0002", message: "GIVE_ACCOUNT_NOT_FOUND" } }
      }
      return { data: null }
    }) as unknown as Db
    const { client: dbErrClient } = mockClient([[apiTxRow()]])
    const dbErrProcessor = createTingeeProcessor({ client: dbErrClient, sleep: async () => {} })
    await expect(dbErrProcessor(errDb, makeEvent(), new AbortController().signal)).rejects.toMatchObject({
      code: "GIVE_ACCOUNT_NOT_FOUND",
      final: false,
    })
  })

  it("keeps PostgREST/DB errors (PGRST202, 42883) and TINGEE_CLIENT_ID_MISMATCH non-final", async () => {
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {})
    for (const dbError of [
      { code: "PGRST202", message: "Could not find the function give.record_tingee_transaction in the schema cache" },
      { code: "42883", message: "function give.record_tingee_transaction does not exist" },
      { code: "PGRST205", message: "Could not find the table give.tingee_links in the schema cache" },
      { code: "42P01", message: 'relation "give.tingee_links" does not exist' },
      { code: "42501", message: "permission denied for function record_tingee_transaction" },
      { code: "23505", message: "duplicate key value violates unique constraint" },
    ]) {
      const calls: Call[] = []
      const db = fakeDb((call) => {
        if (call.target === "rpc:begin_inbound_attempt") return { data: "started" }
        if (call.target === "inbound_events") {
          return {
            data: {
              id: EVENT_ID,
              channel: "tingee",
              signature_valid: true,
              parked_at: "2026-12-17T07:35:00.000Z",
            },
          }
        }
        if (call.target === "tingee_links") {
          if (dbError.code === "PGRST205" || dbError.code === "42P01") {
            return { data: null, error: dbError }
          }
          return { data: [ACTIVE_ACB_LINK_ROW] }
        }
        if (call.target === "rpc:record_tingee_transaction") {
          return { data: null, error: dbError }
        }
        if (call.target === "rpc:complete_inbound_event") {
          return { data: null }
        }
        return { data: null }
      }, calls) as unknown as Db

      const { client } = mockClient([[apiTxRow()]])
      const processor = createTingeeProcessor({ client, sleep: async () => {} })

      await expect(processor(db, makeEvent(), new AbortController().signal)).rejects.toMatchObject({
        final: false,
      })

      const { client: e2eClient } = mockClient([[apiTxRow()]])
      const e2eProcessor = createTingeeProcessor({ client: e2eClient, sleep: async () => {} })
      const outcome = await processInboundEvent(db, makeEvent(), e2eProcessor)
      expect(outcome).toBe("parked")
      const completeCall = calls.find((c) => c.target === "rpc:complete_inbound_event")
      expect(op(completeCall!, "args")?.[0]).toMatchObject({
        p_inbound_event_id: EVENT_ID,
        p_final: false,
      })
    }

    // TINGEE_CLIENT_ID_MISMATCH during credential rotation stays non-final so it parks for staff review.
    const rotationDb = fakeDb((call) => {
      if (call.target === "inbound_events") {
        return { data: { id: EVENT_ID, channel: "tingee", signature_valid: true } }
      }
      return { data: null }
    }) as unknown as Db
    const { client: rotationClient } = mockClient([[apiTxRow()]])
    const rotationProcessor = createTingeeProcessor({
      client: rotationClient,
      loadConfig: () => ({
        apiBaseUrl: "https://open-api.tingee.vn",
        clientId: "rotated-new-client-id",
        secretToken: "sec-1",
        webhookSecret: "sec-1",
        webhookVerifySecret: "sec-1",
        webhookMaxBodyBytes: 65536,
        enabledBankBins: new Set(["970416"]),
        autoProvisionSubMerchant: false,
      }),
      sleep: async () => {},
    })
    await expect(rotationProcessor(rotationDb, makeEvent(), new AbortController().signal)).rejects.toMatchObject({
      code: "TINGEE_CLIENT_ID_MISMATCH",
      final: false,
    })

    // Permanent GIVE_* signature/asset refusals still terminate immediately (final = true).
    const permDb = fakeDb((call) => {
      if (call.target === "inbound_events") {
        return { data: { id: EVENT_ID, channel: "tingee", signature_valid: true } }
      }
      if (call.target === "tingee_links") return { data: [ACTIVE_ACB_LINK_ROW] }
      if (call.target === "rpc:record_tingee_transaction") {
        return { data: null, error: { code: "P0001", message: "GIVE_INBOUND_SIGNATURE_INVALID" } }
      }
      return { data: null }
    }) as unknown as Db
    const { client: permClient } = mockClient([[apiTxRow()]])
    const permProcessor = createTingeeProcessor({ client: permClient, sleep: async () => {} })
    await expect(permProcessor(permDb, makeEvent(), new AbortController().signal)).rejects.toMatchObject({
      code: "GIVE_INBOUND_SIGNATURE_INVALID",
      final: true,
    })
    warnSpy.mockRestore()
  })

  it("routes signed bank-link webhooks through get-va-paging + activate_tingee_link and refuses unsigned ones", async () => {
    const NONCE = "a1b2c3d4e5f60718293a4b5c6d7e8f90a1b2c3d4e5f60718"
    const bankLinkPayload = {
      clientId: "tingee-client-01",
      type: "bank-link",
      merchantId: 1042,
      merchantAccountNumberId: 501,
      accountType: "personal-account",
      vaAccountNumber: "16888899",
      bankName: "ACB",
      bankBin: "970416",
      shopId: 88,
      status: "success",
      metadata: `give:v1:${LINK_ID}:${NONCE}`,
    }

    const calls: Call[] = []
    const db = fakeDb((call) => {
      if (call.target === "inbound_events") {
        return { data: { id: EVENT_ID, channel: "tingee", signature_valid: true } }
      }
      if (call.target === "tingee_links") {
        return {
          data: {
            ...ACTIVE_ACB_LINK_ROW,
            merchant_account_number_id: null,
            notifies_debit: false,
            status: "pending",
            session_nonce: NONCE,
          },
        }
      }
      if (call.target === "rpc:activate_tingee_link") {
        return {
          data: { outcome: "activated", link_id: LINK_ID, receiving_account_id: ACCOUNT_ID },
        }
      }
      return { data: null }
    }, calls) as unknown as Db

    const { client, getTransactionsPaging, getVaPaging } = mockClient([])
    getVaPaging.mockResolvedValueOnce({
      totalCount: 1,
      items: [
        {
          id: 501,
          merchantAccountNumberId: 501,
          merchantId: 1042,
          shopId: 88,
          bankBin: "970416",
          accountNumber: "16888899",
          accountName: "NGUYEN THI DAO",
          vaAccountNumber: "16888899",
          status: "active",
        },
      ],
    })

    const processor = createTingeeProcessor({ client, sleep: async () => {} })
    await expect(processor(db, makeEvent(bankLinkPayload), new AbortController().signal)).resolves.toBeUndefined()
    expect(getVaPaging).toHaveBeenCalledTimes(1)
    expect(getTransactionsPaging).not.toHaveBeenCalled()
    expect(calls.find((c) => c.target === "rpc:activate_tingee_link")).toBeDefined()
    expect(calls.find((c) => c.target === "rpc:record_tingee_transaction")).toBeUndefined()

    // Unsigned / forged bank-link webhook is strictly refused before getVaPaging or activate_tingee_link
    const forgedCalls: Call[] = []
    const forgedDb = fakeDb((call) => {
      if (call.target === "inbound_events") {
        return { data: { id: EVENT_ID, channel: "tingee", signature_valid: false } }
      }
      return { data: null }
    }, forgedCalls) as unknown as Db
    const { client: forgedClient, getVaPaging: forgedVaPaging } = mockClient([])
    const forgedProcessor = createTingeeProcessor({ client: forgedClient, sleep: async () => {} })

    await expect(
      forgedProcessor(forgedDb, makeEvent(bankLinkPayload), new AbortController().signal)
    ).rejects.toMatchObject({
      code: "TINGEE_SIGNATURE_INVALID",
      final: true,
    })
    expect(forgedVaPaging).not.toHaveBeenCalled()
    expect(forgedCalls.find((c) => c.target === "rpc:activate_tingee_link")).toBeUndefined()
  })

  it("drops post-unlink payment webhooks as final=true (TINGEE_LINK_UNLINKED) so private bank activity is never parked", async () => {
    const calls: Call[] = []
    const db = fakeDb((call) => {
      if (call.target === "inbound_events") {
        return { data: { id: EVENT_ID, channel: "tingee", signature_valid: true } }
      }
      if (call.target === "tingee_links") {
        const isUnlinkedQuery = call.ops.some(([n, col, val]) => n === "eq" && col === "status" && val === "unlinked")
        return { data: isUnlinkedQuery ? [{ id: LINK_ID, status: "unlinked" }] : [] }
      }
      return { data: null }
    }, calls) as unknown as Db

    const { client, getTransactionsPaging } = mockClient([])
    const processor = createTingeeProcessor({ client, sleep: async () => {} })

    await expect(
      processor(db, makeEvent(webhookPayload({ type: "debit" })), new AbortController().signal)
    ).rejects.toMatchObject({
      code: "TINGEE_LINK_UNLINKED",
      final: true,
    })
    expect(getTransactionsPaging).not.toHaveBeenCalled()
    expect(calls.find((c) => c.target === "rpc:record_tingee_transaction")).toBeUndefined()
  })
})
