import "server-only"

import { setTimeout as delay } from "node:timers/promises"

import { InboundError, type InboundProcessor } from "@/server/inbound"

import { isExplicitlyUnsupportedTingeeBank } from "./banks"
import {
  createTingeeClient,
  MAX_TINGEE_PAGE_SIZE,
  TingeeApiError,
  type TingeeApiTransactionRecord,
  type TingeeClient,
} from "./client"
import { isTingeeConfigured, loadTingeeConfig, TingeeConfigError, type TingeeConfig } from "./config"
import { confirmTingeeBankLinkWebhook } from "./links"
import {
  isTingeeBankLinkWebhook,
  isZeroCustodyRefusalCode,
  normalizeTingeeApiTransaction,
  parseTingeeBankLinkWebhook,
  parseTingeeWebhookPayload,
  TingeeNormalizeError,
  verifyWebhookAgainstApiTransaction,
  type ParsedTingeeWebhook,
} from "./normalize"
import {
  findActiveTingeeLinkForWebhook,
  getTingeeInboundEventAuthenticity,
  hasPendingTingeeLinkForWebhook,
  isPermanentGiveRefusal,
  isUnlinkedOnlyTingeeAccount,
  recordTingeeTransaction,
  TingeeRpcError,
  type TingeeLink,
} from "./rpc"

/**
 * Inbound event processor for `channel = "tingee"` (docs/research/tingee.md §8.3).
 *
 * A webhook body is treated solely as a wake-up signal:
 * 1. Defensively verify `give.inbound_events.signature_valid === true` (Section 8 test 12).
 * 2. Parse & validate the webhook payload (rejecting `card` or non-VND).
 * 3. Resolve the single active `give.tingee_links` row for `(bankBin, vaAccountNumber / accountNumber)`.
 * 4. Confirm the exact transaction via Tingee `POST /v1/transaction/get-paging`
 *    (narrow ±2h window first, widening to ±24h after one short in-attempt retry
 *    for webhook -> API indexing lag).
 * 5. Cross-verify all financial fields (`verifyWebhookAgainstApiTransaction`):
 *    - `card` or non-VND sources end immediately (`final = true`) without writing
 *      `give.bank_transactions`.
 *    - Field mismatches and statement cross-source conflicts throw `final = false`
 *      so `complete_inbound_event` parks them in `give.parked_inbound_events`
 *      (`/admin/inbound`) for finance staff without writing `give.bank_transactions`.
 * 6. Record via `#24`'s account-locked `give.record_tingee_transaction` RPC.
 */

export const DEFAULT_TINGEE_API_LAG_RETRY_MS = 1_200
const PROCESSOR_CONFIRM_TIMEOUT_MS = 6_000
const NARROW_CONFIRM_WINDOW_HALF_SPAN_MS = 2 * 60 * 60 * 1_000
const WIDE_CONFIRM_WINDOW_HALF_SPAN_MS = 24 * 60 * 60 * 1_000
const MAX_CONFIRM_PAGES = 10

export interface TingeeProcessorDeps {
  client?: TingeeClient
  loadConfig?: () => TingeeConfig
  isConfigured?: () => boolean
  retryDelayMs?: number
  sleep?: (ms: number, signal: AbortSignal) => Promise<void>
}

async function defaultSleep(ms: number, signal: AbortSignal): Promise<void> {
  if (ms <= 0) {
    signal.throwIfAborted()
    return
  }
  try {
    await delay(ms, undefined, { signal })
  } catch {
    signal.throwIfAborted()
  }
}

function toOptionalPositiveInt(value: string | null | undefined): number | undefined {
  if (!value || !/^\d+$/.test(value.trim())) return undefined
  const parsed = Number(value.trim())
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : undefined
}

async function queryCandidateApiRows(
  client: TingeeClient,
  link: TingeeLink,
  webhookTx: ParsedTingeeWebhook,
  options: { halfSpanMs: number; includeBillId: boolean },
  signal: AbortSignal
): Promise<TingeeApiTransactionRecord[]> {
  const startTime = new Date(webhookTx.bookedAt.getTime() - options.halfSpanMs)
  const endTime = new Date(webhookTx.bookedAt.getTime() + options.halfSpanMs)
  const merchantId = toOptionalPositiveInt(link.tingeeMerchantId)
  const shopId = toOptionalPositiveInt(link.tingeeShopId)
  const billId = options.includeBillId && webhookTx.billId ? webhookTx.billId : undefined

  const matchedById = new Map<string, TingeeApiTransactionRecord>()
  let skipCount = 0

  for (let page = 0; page < MAX_CONFIRM_PAGES; page += 1) {
    signal.throwIfAborted()
    const paged = await client.getTransactionsPaging(
      {
        merchantId,
        shopIds: shopId !== undefined ? [shopId] : undefined,
        bankBin: link.bankBin,
        vaAccountNumbers: [link.vaAccountNumber],
        billId,
        sorting: "transactionDate asc",
        startTime,
        endTime,
        skipCount,
        maxResultCount: MAX_TINGEE_PAGE_SIZE,
      },
      signal
    )

    for (const row of paged.items) {
      const txId = row.transactionId.trim()
      const rowCode = (row.code ?? "").trim()
      const isCandidate = webhookTx.transactionId
        ? txId === webhookTx.transactionId
        : rowCode !== "" && rowCode === webhookTx.transactionCode
      if (isCandidate && !matchedById.has(txId)) {
        matchedById.set(txId, row)
      }
    }

    skipCount += paged.items.length
    if (paged.items.length < MAX_TINGEE_PAGE_SIZE || skipCount >= paged.totalCount) {
      break
    }
  }

  return [...matchedById.values()]
}

function mapCaughtError(error: unknown): unknown {
  if (error instanceof InboundError) return error
  if (error instanceof TingeeNormalizeError) {
    return new InboundError(error.code, isZeroCustodyRefusalCode(error.code))
  }
  if (error instanceof TingeeConfigError) {
    return new InboundError(error.code, false)
  }
  if (error instanceof TingeeApiError) {
    return new InboundError(error.code, false)
  }
  if (error instanceof TingeeRpcError) {
    return new InboundError(error.code, isPermanentGiveRefusal(error.code))
  }
  return error
}

export function createTingeeProcessor(deps: TingeeProcessorDeps = {}): InboundProcessor {
  const sleepFn = deps.sleep ?? defaultSleep
  const retryDelayMs = deps.retryDelayMs ?? DEFAULT_TINGEE_API_LAG_RETRY_MS
  const checkConfigured = deps.isConfigured ?? isTingeeConfigured
  const loadCfg = deps.loadConfig ?? loadTingeeConfig

  return async (db, event, signal) => {
    try {
      // Defensive double-check: forged inbound events (signature_valid = false)
      // must NEVER execute money confirmation or ledger RPCs (Section 8 test 12).
      if ("signature_valid" in event && (event as { signature_valid?: unknown }).signature_valid !== true) {
        throw new InboundError("TINGEE_SIGNATURE_INVALID", true)
      }
      const authenticity = await getTingeeInboundEventAuthenticity(db, event.id, signal)
      if (!authenticity.exists) {
        throw new InboundError("TINGEE_EVENT_NOT_FOUND", false)
      }
      if (!authenticity.signatureValid) {
        throw new InboundError("TINGEE_SIGNATURE_INVALID", true)
      }

      if (isTingeeBankLinkWebhook(event.payload)) {
        const bankLinkWebhook = parseTingeeBankLinkWebhook(event.payload)
        let client = deps.client
        if (!client) {
          if (!checkConfigured()) {
            throw new InboundError("TINGEE_NOT_CONFIGURED", false)
          }
          const cfg = loadCfg()
          if (bankLinkWebhook.clientId && bankLinkWebhook.clientId !== cfg.clientId) {
            throw new InboundError("TINGEE_CLIENT_ID_MISMATCH", false)
          }
          client = createTingeeClient(cfg, { timeoutMs: PROCESSOR_CONFIRM_TIMEOUT_MS })
        } else if (deps.loadConfig) {
          const cfg = deps.loadConfig()
          if (bankLinkWebhook.clientId && bankLinkWebhook.clientId !== cfg.clientId) {
            throw new InboundError("TINGEE_CLIENT_ID_MISMATCH", false)
          }
        }

        await confirmTingeeBankLinkWebhook(db, bankLinkWebhook, client, {
          retryDelayMs,
          sleep: sleepFn,
          signal,
        })
        return
      }

      const webhookTx = parseTingeeWebhookPayload(event.payload)
      if (!webhookTx.bankBin && isExplicitlyUnsupportedTingeeBank(webhookTx.rawBank)) {
        throw new InboundError("TINGEE_UNSUPPORTED_BANK", false)
      }

      let client = deps.client
      if (!client) {
        if (!checkConfigured()) {
          throw new InboundError("TINGEE_NOT_CONFIGURED", false)
        }
        const cfg = loadCfg()
        if (webhookTx.clientId && webhookTx.clientId !== cfg.clientId) {
          throw new InboundError("TINGEE_CLIENT_ID_MISMATCH", false)
        }
        client = createTingeeClient(cfg, { timeoutMs: PROCESSOR_CONFIRM_TIMEOUT_MS })
      } else if (deps.loadConfig) {
        const cfg = deps.loadConfig()
        if (webhookTx.clientId && webhookTx.clientId !== cfg.clientId) {
          throw new InboundError("TINGEE_CLIENT_ID_MISMATCH", false)
        }
      }

      const linkLookup = await findActiveTingeeLinkForWebhook(
        db,
        {
          bankBin: webhookTx.bankBin,
          vaAccountNumber: webhookTx.vaAccountNumber,
          accountNumber: webhookTx.accountNumber,
        },
        signal
      )
      if (linkLookup.kind === "none") {
        // Check pending links FIRST so a re-linked account with historical `unlinked`
        // rows never drops a real donation while bank-link activation is still in flight.
        const hasPending = await hasPendingTingeeLinkForWebhook(
          db,
          {
            bankBin: webhookTx.bankBin,
            vaAccountNumber: webhookTx.vaAccountNumber,
            accountNumber: webhookTx.accountNumber,
          },
          signal
        )
        if (hasPending) {
          // Bank-link activation may still be in flight in after(): keep retryable so real donations are never dropped.
          throw new InboundError("TINGEE_UNKNOWN_ACCOUNT", false)
        }
        const unlinkedOnly = await isUnlinkedOnlyTingeeAccount(
          db,
          {
            bankBin: webhookTx.bankBin,
            vaAccountNumber: webhookTx.vaAccountNumber,
            accountNumber: webhookTx.accountNumber,
          },
          signal
        )
        if (unlinkedOnly) {
          // Organizer withdrew consent on Give: drop as final so private bank activity is never parked.
          throw new InboundError("TINGEE_LINK_UNLINKED", true)
        }
        // Mark TINGEE_UNKNOWN_ACCOUNT as final when no active or pending link exists so stale/foreign webhook retries never re-queue 10x into parked_inbound_events.
        throw new InboundError(
          webhookTx.bankBin ? "TINGEE_UNKNOWN_ACCOUNT" : "TINGEE_UNSUPPORTED_BANK",
          Boolean(webhookTx.bankBin)
        )
      }
      if (linkLookup.kind === "ambiguous") {
        throw new InboundError("TINGEE_AMBIGUOUS_ACCOUNT", false)
      }
      const link = linkLookup.link

      let candidates = await queryCandidateApiRows(
        client,
        link,
        webhookTx,
        { halfSpanMs: NARROW_CONFIRM_WINDOW_HALF_SPAN_MS, includeBillId: true },
        signal
      )
      if (candidates.length === 0) {
        await sleepFn(retryDelayMs, signal)
        candidates = await queryCandidateApiRows(
          client,
          link,
          webhookTx,
          { halfSpanMs: WIDE_CONFIRM_WINDOW_HALF_SPAN_MS, includeBillId: false },
          signal
        )
      }

      if (candidates.length === 0) {
        throw new InboundError("TINGEE_TX_NOT_INDEXED_YET", false)
      }
      if (candidates.length > 1) {
        throw new InboundError("TINGEE_AMBIGUOUS_API_MATCH", false)
      }

      const apiRow = candidates[0]
      const verification = verifyWebhookAgainstApiTransaction(webhookTx, apiRow, link)
      if (!verification.ok) {
        throw new InboundError(verification.reason, isZeroCustodyRefusalCode(verification.reason))
      }

      const normalized = normalizeTingeeApiTransaction(apiRow, { webhookPayload: webhookTx.sanitizedRaw })

      const recorded = await recordTingeeTransaction(
        db,
        {
          receivingAccountId: link.receivingAccountId,
          transactionId: normalized.transactionId,
          bankReference: normalized.bankReference,
          direction: normalized.direction,
          amount: normalized.amount,
          bookedAt: normalized.bookedAt,
          via: "webhook",
          description: normalized.description,
          counterpartyName: normalized.counterpartyName ?? null,
          counterpartyAccount: normalized.counterpartyAccount ?? null,
          balanceAfter: normalized.balanceAfter ?? null,
          inboundEventId: event.id,
          raw: normalized.raw ?? null,
          asset: "VND",
        },
        signal
      )

      if (recorded.outcome === "conflict_for_staff") {
        throw new InboundError("TINGEE_CONFLICT_FOR_STAFF", false)
      }
      if (recorded.outcome === "ambiguous_for_staff") {
        throw new InboundError("TINGEE_AMBIGUOUS_FOR_STAFF", false)
      }
    } catch (error) {
      throw mapCaughtError(error)
    }
  }
}

export const tingeeProcessor: InboundProcessor = createTingeeProcessor()
