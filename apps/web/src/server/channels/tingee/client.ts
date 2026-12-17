import "server-only"

import { TINGEE_ACB_BIN } from "./banks"
import type { TingeeConfig } from "./config"
import { formatTingeeDateTimeUtc7, signTingeeRequest } from "./signature"

/**
 * Typed Tingee Open API v1 HTTP client (docs/research/tingee.md §§6.1, 6.2, 6.6).
 *
 * Intentionally omits Tingee's hosted card gateway and payouts endpoints so
 * Give strictly preserves zero custody (Founder Decisions D3 & D8).
 */

export const DEFAULT_TINGEE_TIMEOUT_MS = 8_000
export const MAX_TINGEE_PAGING_WINDOW_MS = 10 * 24 * 60 * 60 * 1_000
export const MAX_TINGEE_PAGE_SIZE = 100

export type TingeeAccountType = "personal-account" | "business-account" | "business-household-account"

export type TingeeApiErrorCode =
  | "TINGEE_API_INVALID_PAGING_WINDOW"
  | "TINGEE_API_INVALID_PAGE_SIZE"
  | "TINGEE_API_PAGE_LIMIT_EXCEEDED"
  | "TINGEE_API_ACCOUNT_MISMATCH"
  | "TINGEE_API_DEBIT_BANK_UNSUPPORTED"
  | "TINGEE_API_INVALID_DEBIT_INPUT"
  | "TINGEE_API_TIMEOUT"
  | "TINGEE_API_NETWORK_ERROR"
  | "TINGEE_API_HTTP_ERROR"
  | "TINGEE_API_INVALID_JSON"
  | "TINGEE_API_BUSINESS_ERROR"
  | "TINGEE_API_MALFORMED_RESPONSE"

export class TingeeApiError extends Error {
  constructor(
    public readonly code: TingeeApiErrorCode,
    public readonly options?: {
      httpStatus?: number
      tingeeCode?: string
      retryable?: boolean
    }
  ) {
    const suffix = options?.tingeeCode
      ? ` (tingeeCode=${options.tingeeCode})`
      : options?.httpStatus !== undefined
        ? ` (http=${options.httpStatus})`
        : ""
    super(`${code}${suffix}`)
    this.name = "TingeeApiError"
  }

  get retryable(): boolean {
    return this.options?.retryable === true
  }
}

export interface TingeeApiTransactionRecord {
  transactionId: string
  merchantId?: number | string | null
  shopId?: number | string | null
  bankBin?: string | null
  bank?: string | null
  code?: string | null
  amount: number | string
  type?: string | null
  content?: string | null
  currency?: string | null
  accountNumber?: string | null
  vaAccountNumber?: string | null
  transactionDate: string
  billId?: string | null
  cashFlowSource?: string | null
  counterpartyName?: string | null
  counterpartyAccountNumber?: string | null
}

export interface TingeeGetTransactionsPagingInput {
  merchantId?: number
  shopIds?: readonly number[]
  vaAccountNumbers?: readonly string[]
  bankBin?: string
  billId?: string
  filter?: string
  sorting?: string
  startTime: Date
  endTime: Date
  skipCount?: number
  maxResultCount?: number
}

export interface TingeePagedResult<T> {
  totalCount: number
  items: T[]
}

export interface TingeeVaAccountRecord {
  id?: string | number
  merchantAccountNumberId?: string | number
  merchantId?: number | string | null
  shopId?: number | string | null
  bankBin: string
  accountNumber: string
  accountName?: string | null
  vaAccountNumber: string
  status: string
}

export interface TingeeGetVaPagingInput {
  merchantId?: number
  shopId?: number
  bankBin?: string
  accountType?: TingeeAccountType
  transactionType?: "credit" | "debit"
  startTime?: string
  endTime?: string
  accountNumber?: string
  vaAccountNumber?: string
  status?: "active" | "inactive" | "lock"
  filter?: string
  skipCount?: number
  maxResultCount?: number
}

export interface TingeeCreateDebitInput {
  bankBin: string
  accountType: TingeeAccountType
  accountNumber: string
  accountName: string
  mobile: string
  acbUserId?: string
  merchantId?: number
  shopId?: number
  name?: string
  merchantName?: string
  merchantAddress?: string
}

export interface TingeeCreateDebitResult {
  confirmId?: string | null
  status?: string | null
  rawData: Record<string, unknown>
}

export interface TingeeClientOptions {
  fetchImpl?: typeof fetch
  now?: () => Date
  timeoutMs?: number
}

export interface TingeeClient {
  getTransactionsPaging(
    input: TingeeGetTransactionsPagingInput,
    signal?: AbortSignal
  ): Promise<TingeePagedResult<TingeeApiTransactionRecord>>
  getVaPaging(input: TingeeGetVaPagingInput, signal?: AbortSignal): Promise<TingeePagedResult<TingeeVaAccountRecord>>
  createDebit(input: TingeeCreateDebitInput, signal?: AbortSignal): Promise<TingeeCreateDebitResult>
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

function sanitizeTingeeCode(value: unknown): string | undefined {
  if (typeof value !== "string" && typeof value !== "number") return undefined
  const str = String(value).trim()
  return /^[A-Za-z0-9_-]{1,32}$/.test(str) ? str : "INVALID_CODE"
}

function extractPagedPayload(dataField: unknown): { totalCount: number; rawItems: Record<string, unknown>[] } {
  if (Array.isArray(dataField)) {
    const rawItems = dataField.filter(isPlainRecord)
    if (rawItems.length !== dataField.length) {
      throw new TingeeApiError("TINGEE_API_MALFORMED_RESPONSE", { retryable: true })
    }
    return { totalCount: rawItems.length, rawItems }
  }
  if (!isPlainRecord(dataField)) {
    throw new TingeeApiError("TINGEE_API_MALFORMED_RESPONSE", { retryable: true })
  }
  const itemsCandidate = Array.isArray(dataField.items)
    ? dataField.items
    : Array.isArray(dataField.data)
      ? dataField.data
      : null
  if (!itemsCandidate) {
    throw new TingeeApiError("TINGEE_API_MALFORMED_RESPONSE", { retryable: true })
  }
  const rawItems = itemsCandidate.filter(isPlainRecord)
  if (rawItems.length !== itemsCandidate.length) {
    throw new TingeeApiError("TINGEE_API_MALFORMED_RESPONSE", { retryable: true })
  }
  const rawTotal = dataField.totalCount
  const totalCount =
    typeof rawTotal === "number" && Number.isSafeInteger(rawTotal) && rawTotal >= 0 ? rawTotal : rawItems.length
  return { totalCount, rawItems }
}

function asOptString(value: unknown): string | null {
  if (value === undefined || value === null) return null
  if (typeof value !== "string") return null
  const trimmed = value.trim()
  return trimmed === "" ? null : value
}

function asOptId(value: unknown): string | number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value
  if (typeof value === "string" && value.trim() !== "") return value.trim()
  return null
}

function parseTransactionItem(row: Record<string, unknown>): TingeeApiTransactionRecord {
  const txId = typeof row.transactionId === "string" ? row.transactionId.trim() : ""
  const txDate = typeof row.transactionDate === "string" ? row.transactionDate.trim() : ""
  const amount = row.amount
  if (txId === "" || txDate === "" || (typeof amount !== "number" && typeof amount !== "string")) {
    throw new TingeeApiError("TINGEE_API_MALFORMED_RESPONSE", { retryable: true })
  }
  return {
    transactionId: txId,
    merchantId: asOptId(row.merchantId),
    shopId: asOptId(row.shopId),
    bankBin: asOptString(row.bankBin),
    bank: asOptString(row.bank),
    code: asOptString(row.code),
    amount,
    type: asOptString(row.type),
    content: typeof row.content === "string" ? row.content : null,
    currency: asOptString(row.currency),
    accountNumber: asOptString(row.accountNumber),
    vaAccountNumber: asOptString(row.vaAccountNumber),
    transactionDate: txDate,
    billId: asOptString(row.billId),
    cashFlowSource: asOptString(row.cashFlowSource),
    counterpartyName: asOptString(row.counterpartyName),
    counterpartyAccountNumber: asOptString(row.counterpartyAccountNumber ?? row.counterpartyAccount),
  }
}

function parseVaItem(row: Record<string, unknown>): TingeeVaAccountRecord {
  const bankBin = typeof row.bankBin === "string" ? row.bankBin.trim() : ""
  const accountNumber = typeof row.accountNumber === "string" ? row.accountNumber.trim() : ""
  const vaAccountNumber =
    typeof row.vaAccountNumber === "string" && row.vaAccountNumber.trim() !== ""
      ? row.vaAccountNumber.trim()
      : accountNumber
  const status = typeof row.status === "string" ? row.status.trim() : ""
  if (bankBin === "" || accountNumber === "" || vaAccountNumber === "" || status === "") {
    throw new TingeeApiError("TINGEE_API_MALFORMED_RESPONSE", { retryable: true })
  }
  return {
    id: asOptId(row.id) ?? undefined,
    merchantAccountNumberId: asOptId(row.merchantAccountNumberId ?? row.id) ?? undefined,
    merchantId: asOptId(row.merchantId),
    shopId: asOptId(row.shopId),
    bankBin,
    accountNumber,
    accountName: asOptString(row.accountName),
    vaAccountNumber,
    status,
  }
}

function validatePaging(skipCount: number, maxResultCount: number): void {
  if (!Number.isSafeInteger(skipCount) || skipCount < 0) {
    throw new TingeeApiError("TINGEE_API_INVALID_PAGE_SIZE")
  }
  if (!Number.isSafeInteger(maxResultCount) || maxResultCount < 1 || maxResultCount > MAX_TINGEE_PAGE_SIZE) {
    throw new TingeeApiError("TINGEE_API_INVALID_PAGE_SIZE")
  }
}

export function createTingeeClient(
  config: Pick<TingeeConfig, "apiBaseUrl" | "clientId" | "secretToken">,
  options: TingeeClientOptions = {}
): TingeeClient {
  const fetchFn = options.fetchImpl ?? fetch
  const timeoutMs = options.timeoutMs ?? DEFAULT_TINGEE_TIMEOUT_MS

  async function postJson(path: string, payload: Record<string, unknown>, signal?: AbortSignal): Promise<unknown> {
    const signed = signTingeeRequest({
      secretToken: config.secretToken,
      clientId: config.clientId,
      body: payload,
      now: options.now,
    })

    const timeoutSignal = AbortSignal.timeout(timeoutMs)
    const combinedSignal = signal ? AbortSignal.any([timeoutSignal, signal]) : timeoutSignal

    let response: Response
    try {
      response = await fetchFn(`${config.apiBaseUrl}${path}`, {
        method: "POST",
        headers: signed.headers,
        body: signed.bodyString,
        redirect: "error",
        signal: combinedSignal,
      })
    } catch (error) {
      const errName = error instanceof Error ? error.name : ""
      if (errName === "TimeoutError" || errName === "AbortError") {
        throw new TingeeApiError("TINGEE_API_TIMEOUT", { retryable: true })
      }
      throw new TingeeApiError("TINGEE_API_NETWORK_ERROR", { retryable: true })
    }

    if (!response.ok) {
      // HTTP 401/403 during credential rotation, 408/429, and 5xx are all retryable
      // so pending inbound events recover or park for finance/admin staff instead of dropping.
      throw new TingeeApiError("TINGEE_API_HTTP_ERROR", { httpStatus: response.status, retryable: true })
    }

    let envelope: unknown
    try {
      envelope = await response.json()
    } catch {
      throw new TingeeApiError("TINGEE_API_INVALID_JSON", { retryable: true })
    }

    if (!isPlainRecord(envelope)) {
      throw new TingeeApiError("TINGEE_API_MALFORMED_RESPONSE", { retryable: true })
    }

    const code = sanitizeTingeeCode(envelope.code)
    if (code !== "00") {
      throw new TingeeApiError("TINGEE_API_BUSINESS_ERROR", {
        tingeeCode: code ?? "UNKNOWN",
        retryable: true,
      })
    }

    return envelope.data
  }

  return {
    async getTransactionsPaging(input, signal) {
      const startMs = input.startTime.getTime()
      const endMs = input.endTime.getTime()
      if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs < startMs) {
        throw new TingeeApiError("TINGEE_API_INVALID_PAGING_WINDOW")
      }
      if (endMs - startMs > MAX_TINGEE_PAGING_WINDOW_MS) {
        throw new TingeeApiError("TINGEE_API_INVALID_PAGING_WINDOW")
      }

      const skipCount = input.skipCount ?? 0
      const maxResultCount = input.maxResultCount ?? 50
      validatePaging(skipCount, maxResultCount)

      const body: Record<string, unknown> = {
        skipCount,
        maxResultCount,
        startTime: formatTingeeDateTimeUtc7(input.startTime),
        endTime: formatTingeeDateTimeUtc7(input.endTime),
      }
      if (input.merchantId !== undefined) body.merchantId = input.merchantId
      if (input.shopIds && input.shopIds.length > 0) body.shopIds = [...input.shopIds]
      if (input.vaAccountNumbers && input.vaAccountNumbers.length > 0) {
        body.vaAccountNumbers = [...input.vaAccountNumbers]
      }
      if (input.bankBin) body.bankBin = input.bankBin
      if (input.billId) body.billId = input.billId
      if (input.filter) body.filter = input.filter
      if (input.sorting) body.sorting = input.sorting

      const data = await postJson("/v1/transaction/get-paging", body, signal)
      const { totalCount, rawItems } = extractPagedPayload(data)
      return {
        totalCount,
        items: rawItems.map(parseTransactionItem),
      }
    },

    async getVaPaging(input, signal) {
      const skipCount = input.skipCount ?? 0
      const maxResultCount = input.maxResultCount ?? 50
      validatePaging(skipCount, maxResultCount)

      const body: Record<string, unknown> = {
        skipCount,
        maxResultCount,
      }
      if (input.merchantId !== undefined) body.merchantId = input.merchantId
      if (input.shopId !== undefined) body.shopId = input.shopId
      if (input.bankBin) body.bankBin = input.bankBin
      if (input.accountType) body.accountType = input.accountType
      if (input.transactionType) body.transactionType = input.transactionType
      if (input.startTime) body.startTime = input.startTime
      if (input.endTime) body.endTime = input.endTime
      if (input.accountNumber) body.accountNumber = input.accountNumber
      if (input.vaAccountNumber) body.vaAccountNumber = input.vaAccountNumber
      if (input.status) body.status = input.status
      if (input.filter) body.filter = input.filter

      const data = await postJson("/v1/get-va-paging", body, signal)
      const { totalCount, rawItems } = extractPagedPayload(data)
      return {
        totalCount,
        items: rawItems.map(parseVaItem),
      }
    },

    async createDebit(input, signal) {
      if (input.bankBin.trim() !== TINGEE_ACB_BIN) {
        throw new TingeeApiError("TINGEE_API_DEBIT_BANK_UNSUPPORTED")
      }
      const accountType = input.accountType
      if (
        accountType !== "personal-account" &&
        accountType !== "business-account" &&
        accountType !== "business-household-account"
      ) {
        throw new TingeeApiError("TINGEE_API_INVALID_DEBIT_INPUT")
      }
      const accountNumber = input.accountNumber.trim()
      const accountName = input.accountName.trim()
      const mobile = input.mobile.trim()
      const acbUserId = (input.acbUserId ?? "").trim()
      if (accountNumber === "" || accountName === "" || !/^0\d{9}$/.test(mobile)) {
        throw new TingeeApiError("TINGEE_API_INVALID_DEBIT_INPUT")
      }
      if (accountType !== "personal-account" && acbUserId === "") {
        throw new TingeeApiError("TINGEE_API_INVALID_DEBIT_INPUT")
      }

      const body: Record<string, unknown> = {
        bankBin: TINGEE_ACB_BIN,
        accountType,
        accountNumber,
        accountName,
        mobile,
      }
      if (acbUserId !== "") body.acbUserId = acbUserId
      if (input.merchantId !== undefined) body.merchantId = input.merchantId
      if (input.shopId !== undefined) body.shopId = input.shopId
      if (input.name && input.name.trim() !== "") body.name = input.name.trim()
      if (input.merchantName && input.merchantName.trim() !== "") body.merchantName = input.merchantName.trim()
      if (input.merchantAddress && input.merchantAddress.trim() !== "") {
        body.merchantAddress = input.merchantAddress.trim()
      }

      const data = await postJson("/v1/create-debit", body, signal)
      const rawData = isPlainRecord(data) ? data : {}
      return {
        confirmId: asOptString(rawData.confirmId),
        status: asOptString(rawData.status),
        rawData,
      }
    },
  }
}
