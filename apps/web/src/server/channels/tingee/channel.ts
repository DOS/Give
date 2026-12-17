import "server-only"

import { buildDonationPayload, formatAmount } from "@/server/vietqr"

import type {
  InstructionAccount,
  InstructionContribution,
  NormalizedTx,
  PaymentChannel,
  PaymentInstruction,
} from "../types"
import { isTingeeSupportedBankBin, resolveTingeeBankBin } from "./banks"
import {
  createTingeeClient,
  MAX_TINGEE_PAGE_SIZE,
  MAX_TINGEE_PAGING_WINDOW_MS,
  TingeeApiError,
  type TingeeApiTransactionRecord,
  type TingeeClient,
} from "./client"
import { loadTingeeConfig, type TingeeConfig } from "./config"
import {
  isZeroCustodyRefusalCode,
  normalizeAccountToken,
  normalizeTingeeApiTransaction,
  TingeeNormalizeError,
} from "./normalize"
import type { TingeeLink } from "./rpc"

/**
 * Tingee payment channel (docs/research/tingee.md §§6.3, 6.6, 8.1).
 *
 * Donors always pay via a VietQR generated locally by Give (EMVCo/NAPAS, zero
 * external gateway, zero custody). When the organizer's bank link uses VA mode
 * (e.g. Vietcombank, BIDV, MB), the QR targets `va_account_number` (which
 * settles straight into the organizer's real bank account); when it uses
 * `real_account` mode (e.g. ACB, TPBank), it targets `account_number`.
 */

const MAX_PAGES_PER_WINDOW = 100

export type TingeeInstructionAccount = InstructionAccount

export interface CreateTingeeChannelOptions {
  client?: TingeeClient
  loadConfig?: () => TingeeConfig
  now?: () => Date
}

function resolveTargetAccountNumber(account: TingeeInstructionAccount): string {
  const real = account.account_number.trim()
  const va = (account.va_account_number ?? "").trim()
  if (account.link_mode === "real_account") return real
  if (va !== "") return va
  return real
}

function toOptionalPositiveInt(value: string | number | null | undefined): number | undefined {
  if (typeof value === "number") {
    return Number.isSafeInteger(value) && value > 0 ? value : undefined
  }
  if (typeof value === "string" && /^\d+$/.test(value.trim())) {
    const parsed = Number(value.trim())
    return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : undefined
  }
  return undefined
}

function assertApiRowMatchesAccount(item: TingeeApiTransactionRecord, account: TingeeInstructionAccount): void {
  const expectedBankBin = account.bank_bin.trim()
  const actualBankBin = resolveTingeeBankBin(item.bankBin ?? item.bank)
  if (!actualBankBin || actualBankBin !== expectedBankBin) {
    throw new TingeeApiError("TINGEE_API_ACCOUNT_MISMATCH", { retryable: true })
  }

  const expectedMerchantId =
    account.tingee_merchant_id !== undefined && account.tingee_merchant_id !== null
      ? String(account.tingee_merchant_id).trim()
      : ""
  if (expectedMerchantId !== "") {
    const actualMerchantId =
      item.merchantId !== undefined && item.merchantId !== null ? String(item.merchantId).trim() : ""
    if (actualMerchantId !== expectedMerchantId) {
      throw new TingeeApiError("TINGEE_API_ACCOUNT_MISMATCH", { retryable: true })
    }
  }

  const expectedReal = normalizeAccountToken(account.account_number) ?? ""
  const expectedVa = normalizeAccountToken(account.va_account_number) ?? ""
  const apiVa = normalizeAccountToken(item.vaAccountNumber) ?? ""
  const apiAcct = normalizeAccountToken(item.accountNumber) ?? ""
  const usesVaMode =
    account.link_mode === "va" || (account.link_mode == null && expectedVa !== "" && expectedVa !== expectedReal)

  if (usesVaMode) {
    if (expectedVa === "" || apiVa !== expectedVa) {
      throw new TingeeApiError("TINGEE_API_ACCOUNT_MISMATCH", { retryable: true })
    }
    if (apiAcct !== "" && expectedReal !== "" && apiAcct !== expectedReal) {
      throw new TingeeApiError("TINGEE_API_ACCOUNT_MISMATCH", { retryable: true })
    }
    return
  }

  const matchesReal = expectedReal !== "" && (apiAcct === expectedReal || (apiAcct === "" && apiVa === expectedReal))
  const validOptionalVa = apiVa === "" || apiVa === expectedReal || (expectedVa !== "" && apiVa === expectedVa)
  if (!matchesReal || !validOptionalVa) {
    throw new TingeeApiError("TINGEE_API_ACCOUNT_MISMATCH", { retryable: true })
  }
}

export async function buildTingeeInstruction(
  account: TingeeInstructionAccount,
  contribution: InstructionContribution,
  link?: Pick<TingeeLink, "vaAccountNumber" | "linkMode"> | null
): Promise<PaymentInstruction> {
  if (!isTingeeSupportedBankBin(account.bank_bin)) {
    throw new Error("TINGEE_UNSUPPORTED_BANK")
  }
  const merged: TingeeInstructionAccount = link
    ? { ...account, va_account_number: link.vaAccountNumber, link_mode: link.linkMode }
    : account
  const targetAccountNumber = resolveTargetAccountNumber(merged)
  const amount = BigInt(formatAmount(contribution.intended_amount))
  const emvPayload = buildDonationPayload({
    bankBin: account.bank_bin,
    accountNumber: targetAccountNumber,
    amount,
    addInfo: contribution.reference_code,
  })
  return {
    kind: "vietqr",
    vietqr: {
      emvPayload,
      bankBin: account.bank_bin,
      accountNumber: targetAccountNumber,
      accountName: account.account_name,
      amount,
      addInfo: contribution.reference_code,
    },
  }
}

export function createTingeeChannel(options: CreateTingeeChannelOptions = {}): PaymentChannel {
  const loadCfg = options.loadConfig ?? loadTingeeConfig
  const nowFn = options.now ?? (() => new Date())

  return {
    kind: "tingee",

    async buildInstruction(
      account: TingeeInstructionAccount,
      contribution: InstructionContribution
    ): Promise<PaymentInstruction> {
      return buildTingeeInstruction(account, contribution)
    },

    async fetchTransactions(account: TingeeInstructionAccount, since: Date): Promise<NormalizedTx[]> {
      if (!isTingeeSupportedBankBin(account.bank_bin)) {
        throw new Error("TINGEE_UNSUPPORTED_BANK")
      }
      const end = nowFn()
      const sinceMs = since.getTime()
      const endMs = end.getTime()
      if (!Number.isFinite(sinceMs) || !Number.isFinite(endMs) || sinceMs > endMs) {
        return []
      }

      const client = options.client ?? createTingeeClient(loadCfg(), { now: options.now })
      const targetAccount = resolveTargetAccountNumber(account)
      const merchantId = toOptionalPositiveInt(account.tingee_merchant_id)
      const shopId = toOptionalPositiveInt(account.tingee_shop_id)

      const seenTxIds = new Set<string>()
      const results: NormalizedTx[] = []

      let windowStartMs = sinceMs
      while (windowStartMs <= endMs) {
        const windowEndMs = Math.min(endMs, windowStartMs + MAX_TINGEE_PAGING_WINDOW_MS)
        let skipCount = 0
        let windowCompleted = false

        for (let page = 0; page < MAX_PAGES_PER_WINDOW; page += 1) {
          const response = await client.getTransactionsPaging({
            merchantId,
            shopIds: shopId !== undefined ? [shopId] : undefined,
            bankBin: account.bank_bin,
            vaAccountNumbers: [targetAccount],
            sorting: "transactionDate asc",
            startTime: new Date(windowStartMs),
            endTime: new Date(windowEndMs),
            skipCount,
            maxResultCount: MAX_TINGEE_PAGE_SIZE,
          })

          for (const item of response.items) {
            assertApiRowMatchesAccount(item, account)
            const txId = item.transactionId.trim()
            if (seenTxIds.has(txId)) continue
            seenTxIds.add(txId)
            try {
              results.push(normalizeTingeeApiTransaction(item))
            } catch (error) {
              if (error instanceof TingeeNormalizeError && isZeroCustodyRefusalCode(error.code)) {
                continue
              }
              throw error
            }
          }

          skipCount += response.items.length
          if (response.items.length < MAX_TINGEE_PAGE_SIZE || skipCount >= response.totalCount) {
            windowCompleted = true
            break
          }
        }

        if (!windowCompleted) {
          throw new TingeeApiError("TINGEE_API_PAGE_LIMIT_EXCEEDED", { retryable: true })
        }

        if (windowEndMs >= endMs) break
        windowStartMs = windowEndMs + 1
      }

      return results
    },
  }
}

export const tingeeChannel: PaymentChannel = createTingeeChannel()
