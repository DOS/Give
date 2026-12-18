import "server-only"

import {
  isExplicitlyUnsupportedTingeeBank,
  TINGEE_ACB_BIN,
  TINGEE_BAOKIM_CODE,
  type TingeeBankAccountType,
} from "./banks"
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

export type TingeeAccountType = TingeeBankAccountType

export type TingeeApiErrorCode =
  | "TINGEE_API_INVALID_PAGING_WINDOW"
  | "TINGEE_API_INVALID_PAGE_SIZE"
  | "TINGEE_API_PAGE_LIMIT_EXCEEDED"
  | "TINGEE_API_ACCOUNT_MISMATCH"
  | "TINGEE_API_DEBIT_BANK_UNSUPPORTED"
  | "TINGEE_API_INVALID_DEBIT_INPUT"
  | "TINGEE_API_INVALID_MERCHANT_INPUT"
  | "TINGEE_API_INVALID_BANK_LINK_INPUT"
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
  accountType?: string | null
  transactionType?: string | null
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

export interface TingeeCreateMerchantInput {
  name: string
  phoneNumber: string
  password?: string
  email?: string
  website?: string
  code?: string
  businessSectorIds?: readonly number[]
  provinceId?: string
  districtId?: string
  communeId?: string
  address?: string
  fullAddress?: string
  referralCode?: string
}

/**
 * Response from Tingee `POST /v1/merchant/create`.
 *
 * Accepted API boundary (DOS/Give#875): Tingee's response returns only the
 * numeric `merchantId` and does not indicate whether the phone already belonged
 * to a pre-existing empty sub-merchant with zero linked VAs.
 */
export interface TingeeCreateMerchantResult {
  merchantId: number
}

export type TingeeBankLinkSessionType = "bank-link" | "bank-config"

export interface TingeeCreateBankLinkSessionInput {
  type?: TingeeBankLinkSessionType
  shopId?: number
  /** Tingee bank short codes (e.g. `["ACB"]`), never 6-digit BINs or wallets. */
  allowedBanks?: readonly string[]
  disallowedBanks?: readonly string[]
  /** Lock the hosted bank-link UI to a single Tingee bank short code (e.g. `"ACB"`). */
  bankName?: string
  bankAccountType?: TingeeAccountType
  redirectUrl?: string
  /** Custom correlation string echoed back in `bank-link` webhooks (max 1000 chars). */
  metadata?: string
  isEnableQRScan?: boolean
  /** Numeric sub-merchant ID when operating under Master Merchant credentials. */
  merchantId?: number
}

export interface TingeeCreateBankLinkSessionResult {
  url: string
}

/**
 * Verified against `developers.tingee.vn/openapi.json` (`POST /v1/delete-va`).
 * Query params: `bankBin`, `vaAccountNumber`, optional `merchantId`.
 */
export interface TingeeDeleteVaInput {
  bankBin: string
  vaAccountNumber: string
  merchantId?: number
}

export interface TingeeDeleteVaResult {
  deletedImmediately: boolean
  confirmId?: string
  authorizeLink?: string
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
  createMerchant(input: TingeeCreateMerchantInput, signal?: AbortSignal): Promise<TingeeCreateMerchantResult>
  createBankLinkSession(
    input: TingeeCreateBankLinkSessionInput,
    signal?: AbortSignal
  ): Promise<TingeeCreateBankLinkSessionResult>
  deleteVa(input: TingeeDeleteVaInput, signal?: AbortSignal): Promise<TingeeDeleteVaResult>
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
    merchantAccountNumberId: asOptId(row.merchantAccountNumberId) ?? undefined,
    merchantId: asOptId(row.merchantId),
    shopId: asOptId(row.shopId),
    bankBin,
    accountNumber,
    accountName: asOptString(row.accountName),
    vaAccountNumber,
    status,
    accountType: asOptString(row.accountType),
    transactionType: asOptString(row.transactionType),
  }
}

const MAX_BANK_LINK_METADATA_LEN = 1_000
const SAFE_BANK_CODE_RE = /^[A-Z0-9]{2,20}$/

function parsePositiveSafeInt(value: unknown): number | null {
  if (typeof value === "number") {
    return Number.isSafeInteger(value) && value > 0 ? value : null
  }
  if (typeof value === "string" && /^\d+$/.test(value.trim())) {
    const parsed = Number(value.trim())
    return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : null
  }
  return null
}

function validateHttpsUrl(raw: string, errorCode: TingeeApiErrorCode): string {
  const trimmed = raw.trim()
  let parsed: URL
  try {
    parsed = new URL(trimmed)
  } catch {
    throw new TingeeApiError(errorCode)
  }
  if (parsed.protocol !== "https:" || parsed.username || parsed.password) {
    throw new TingeeApiError(errorCode)
  }
  return trimmed
}

function validateTingeeHostedUrl(raw: unknown, apiBaseUrl: string): string {
  const candidate =
    typeof raw === "string" ? raw.trim() : isPlainRecord(raw) && typeof raw.url === "string" ? raw.url.trim() : ""
  if (candidate === "") {
    throw new TingeeApiError("TINGEE_API_MALFORMED_RESPONSE", { retryable: true })
  }
  let parsed: URL
  let apiHost: string
  try {
    parsed = new URL(candidate)
    apiHost = new URL(apiBaseUrl).hostname.toLowerCase()
  } catch {
    throw new TingeeApiError("TINGEE_API_MALFORMED_RESPONSE", { retryable: true })
  }
  const host = parsed.hostname.toLowerCase()
  const hostAllowed = host === "tingee.vn" || host.endsWith(".tingee.vn") || host === apiHost
  if (parsed.protocol !== "https:" || parsed.username || parsed.password || !hostAllowed) {
    throw new TingeeApiError("TINGEE_API_MALFORMED_RESPONSE", { retryable: true })
  }
  return candidate
}

function normalizeBankCode(raw: string): string {
  const code = raw.trim().toUpperCase()
  if (!SAFE_BANK_CODE_RE.test(code) || code === TINGEE_BAOKIM_CODE || isExplicitlyUnsupportedTingeeBank(code)) {
    throw new TingeeApiError("TINGEE_API_INVALID_BANK_LINK_INPUT")
  }
  return code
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

    async createMerchant(input, signal) {
      const name = input.name.trim()
      const phoneNumber = input.phoneNumber.trim()
      if (name === "" || name.length > 500 || !/^0\d{9}$/.test(phoneNumber)) {
        throw new TingeeApiError("TINGEE_API_INVALID_MERCHANT_INPUT")
      }

      const body: Record<string, unknown> = {
        name,
        phoneNumber,
      }
      if (input.password !== undefined && input.password.trim() !== "") {
        body.password = input.password
      }
      if (input.email !== undefined && input.email.trim() !== "") {
        body.email = input.email.trim()
      }
      if (input.website !== undefined && input.website.trim() !== "") {
        const website = input.website.trim()
        if (website.length > 256) throw new TingeeApiError("TINGEE_API_INVALID_MERCHANT_INPUT")
        body.website = website
      }
      if (input.code !== undefined && input.code.trim() !== "") {
        const code = input.code.trim()
        if (code.length > 20) throw new TingeeApiError("TINGEE_API_INVALID_MERCHANT_INPUT")
        body.code = code
      }
      if (input.businessSectorIds && input.businessSectorIds.length > 0) {
        if (input.businessSectorIds.some((id) => !Number.isSafeInteger(id) || id <= 0)) {
          throw new TingeeApiError("TINGEE_API_INVALID_MERCHANT_INPUT")
        }
        body.businessSectorIds = [...input.businessSectorIds]
      }
      if (input.provinceId !== undefined && input.provinceId.trim() !== "") {
        body.provinceId = input.provinceId.trim().slice(0, 20)
      }
      if (input.districtId !== undefined && input.districtId.trim() !== "") {
        body.districtId = input.districtId.trim().slice(0, 20)
      }
      if (input.communeId !== undefined && input.communeId.trim() !== "") {
        body.communeId = input.communeId.trim().slice(0, 20)
      }
      if (input.address !== undefined && input.address.trim() !== "") {
        body.address = input.address.trim().slice(0, 125)
      }
      if (input.fullAddress !== undefined && input.fullAddress.trim() !== "") {
        body.fullAddress = input.fullAddress.trim().slice(0, 250)
      }
      if (input.referralCode !== undefined && input.referralCode.trim() !== "") {
        body.referralCode = input.referralCode.trim().slice(0, 50)
      }

      const data = await postJson("/v1/merchant/create", body, signal)
      const merchantId = isPlainRecord(data) ? parsePositiveSafeInt(data.merchantId) : null
      if (merchantId === null) {
        throw new TingeeApiError("TINGEE_API_MALFORMED_RESPONSE", { retryable: true })
      }
      return { merchantId }
    },

    async createBankLinkSession(input, signal) {
      const sessionType = input.type ?? "bank-link"
      if (sessionType !== "bank-link" && sessionType !== "bank-config") {
        throw new TingeeApiError("TINGEE_API_INVALID_BANK_LINK_INPUT")
      }

      const body: Record<string, unknown> = {
        type: sessionType,
      }

      if (input.merchantId !== undefined) {
        if (!Number.isSafeInteger(input.merchantId) || input.merchantId <= 0) {
          throw new TingeeApiError("TINGEE_API_INVALID_BANK_LINK_INPUT")
        }
        body.merchantId = input.merchantId
      }
      if (input.shopId !== undefined) {
        if (!Number.isSafeInteger(input.shopId) || input.shopId <= 0) {
          throw new TingeeApiError("TINGEE_API_INVALID_BANK_LINK_INPUT")
        }
        body.shopId = input.shopId
      }
      if (input.allowedBanks && input.allowedBanks.length > 0) {
        body.allowedBanks = input.allowedBanks.map(normalizeBankCode)
      }
      if (input.disallowedBanks && input.disallowedBanks.length > 0) {
        body.disallowedBanks = input.disallowedBanks.map((code) => {
          const upper = code.trim().toUpperCase()
          if (!SAFE_BANK_CODE_RE.test(upper)) {
            throw new TingeeApiError("TINGEE_API_INVALID_BANK_LINK_INPUT")
          }
          return upper
        })
      }
      if (input.bankName !== undefined && input.bankName.trim() !== "") {
        body.bankName = normalizeBankCode(input.bankName)
      }
      if (input.bankAccountType !== undefined) {
        if (
          input.bankAccountType !== "personal-account" &&
          input.bankAccountType !== "business-account" &&
          input.bankAccountType !== "business-household-account"
        ) {
          throw new TingeeApiError("TINGEE_API_INVALID_BANK_LINK_INPUT")
        }
        body.bankAccountType = input.bankAccountType
      }
      if (input.redirectUrl !== undefined && input.redirectUrl.trim() !== "") {
        body.redirectUrl = validateHttpsUrl(input.redirectUrl, "TINGEE_API_INVALID_BANK_LINK_INPUT")
      }
      if (input.metadata !== undefined && input.metadata !== "") {
        if (input.metadata.length > MAX_BANK_LINK_METADATA_LEN || input.metadata.includes("\u0000")) {
          throw new TingeeApiError("TINGEE_API_INVALID_BANK_LINK_INPUT")
        }
        body.metadata = input.metadata
      }
      if (input.isEnableQRScan !== undefined) {
        body.isEnableQRScan = input.isEnableQRScan
      }

      const data = await postJson("/v1/create-bank-link-session", body, signal)
      const url = validateTingeeHostedUrl(data, config.apiBaseUrl)
      return { url }
    },

    async deleteVa(input, signal) {
      const bankBin = input.bankBin.trim()
      const vaAccountNumber = input.vaAccountNumber.trim()
      if (!/^\d{6}$/.test(bankBin) || vaAccountNumber === "" || vaAccountNumber.length > 64) {
        throw new TingeeApiError("TINGEE_API_INVALID_BANK_LINK_INPUT")
      }
      const params = new URLSearchParams({ bankBin, vaAccountNumber })
      if (input.merchantId !== undefined) {
        if (!Number.isSafeInteger(input.merchantId) || input.merchantId <= 0) {
          throw new TingeeApiError("TINGEE_API_INVALID_BANK_LINK_INPUT")
        }
        params.set("merchantId", String(input.merchantId))
      }

      const data = await postJson(`/v1/delete-va?${params.toString()}`, {}, signal)
      const confirmId = isPlainRecord(data) ? (asOptString(data.confirmId) ?? undefined) : undefined
      const authorizeLink = isPlainRecord(data) ? (asOptString(data.authorizeLink) ?? undefined) : undefined
      return {
        deletedImmediately: !confirmId && !authorizeLink,
        ...(confirmId ? { confirmId } : {}),
        ...(authorizeLink ? { authorizeLink } : {}),
      }
    },
  }
}
