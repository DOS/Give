import type { NormalizedTx } from "../types"
import { resolveTingeeBankBin, type TingeeLinkMode } from "./banks"
import type { TingeeApiTransactionRecord } from "./client"
import { parseTingeeTimestamp, VN_UTC_OFFSET_MS } from "./signature"

/**
 * Validation, normalization, and webhook-vs-API cross-verification for Tingee
 * transactions (docs/research/tingee.md §§6.4, 6.6, 8.3).
 *
 * Enforces Give's zero-custody and money invariants:
 * - cashFlowSource must be "bank-transfer" (never "card")
 * - currency must be "VND"
 * - amount must be a positive whole-VND integer <= 9,999,999,999,999
 * - counterparty account numbers are masked to "****" + last 1-4 chars
 * - clientId and raw counterparty accounts are scrubbed from stored raw JSON
 */

export const MAX_TINGEE_VND_AMOUNT = BigInt("9999999999999")
export const MAX_TINGEE_SCRUB_DEPTH = 8
const MAX_PROVIDER_TX_ID_LEN = 200
const MAX_DESCRIPTION_LEN = 1_000
const MAX_COUNTERPARTY_NAME_LEN = 200
const HYPHEN_DATETIME_UTC7_RE = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2}):(\d{2})$/
const POSITIVE_DIGITS_RE = /^[1-9]\d{0,12}$/

export type TingeeNormalizeErrorCode =
  | "TINGEE_PAYLOAD_INVALID"
  | "TINGEE_UNSUPPORTED_CASH_FLOW_SOURCE"
  | "TINGEE_UNSUPPORTED_CURRENCY"
  | "TINGEE_INVALID_AMOUNT"
  | "TINGEE_INVALID_DIRECTION"
  | "TINGEE_INVALID_DATE"
  | "TINGEE_INVALID_BANK"
  | "TINGEE_MISSING_TRANSACTION_CODE"
  | "TINGEE_MISSING_ACCOUNT"
  | "TINGEE_INVALID_TRANSACTION_ID"

export type TingeeVerificationFailureCode =
  | "TINGEE_UNSUPPORTED_CASH_FLOW_SOURCE"
  | "TINGEE_UNSUPPORTED_CURRENCY"
  | "TINGEE_MISMATCH_AMOUNT"
  | "TINGEE_MISMATCH_DIRECTION"
  | "TINGEE_MISMATCH_MERCHANT"
  | "TINGEE_MISMATCH_BANK_BIN"
  | "TINGEE_MISMATCH_TRANSACTION_ID"
  | "TINGEE_MISMATCH_CODE"
  | "TINGEE_MISMATCH_ACCOUNT"
  | "TINGEE_MISMATCH_CONTENT"

export class TingeeNormalizeError extends Error {
  constructor(public readonly code: TingeeNormalizeErrorCode) {
    super(code)
    this.name = "TingeeNormalizeError"
  }
}

/**
 * True only for deliberate zero-custody refusals (`card` or non-VND) that must
 * terminate immediately (`final = true`). All other parse/normalize failures
 * stay non-final so authentic events retry and park in `/admin/inbound` for staff.
 */
export function isZeroCustodyRefusalCode(code: string): boolean {
  return code === "TINGEE_UNSUPPORTED_CASH_FLOW_SOURCE" || code === "TINGEE_UNSUPPORTED_CURRENCY"
}

export const TINGEE_BANK_LINK_EVENT_TYPES = ["bank-link", "bank-delete-va"] as const
export type TingeeBankLinkEventType = (typeof TINGEE_BANK_LINK_EVENT_TYPES)[number]

export interface ParsedTingeeBankLinkWebhook {
  eventType: TingeeBankLinkEventType
  clientId: string | null
  merchantId: string | null
  shopId: string | null
  merchantAccountNumberId: string | null
  accountType: string | null
  vaAccountNumber: string | null
  accountNumber: string | null
  accountName: string | null
  rawBank: string | null
  bankBin: string | null
  status: string | null
  metadata: string | null
  sanitizedRaw: Record<string, unknown>
}

export interface ParsedTingeeWebhook {
  clientId: string | null
  transactionId: string | null
  transactionCode: string
  amount: bigint
  direction: "in" | "out"
  content: string | null
  rawContent: string | null
  rawBank: string
  bankBin: string | null
  accountNumber: string | null
  vaAccountNumber: string | null
  bookedAt: Date
  transactionDateRaw: string
  billId: string | null
  sanitizedRaw: Record<string, unknown>
}

export interface NormalizedTingeeTx extends NormalizedTx {
  transactionId: string
  bankReference: string | null
}

export interface TingeeLinkMatchTarget {
  tingeeMerchantId?: string | number | null
  bankBin: string
  accountNumber: string
  vaAccountNumber: string
  linkMode: TingeeLinkMode
}

export type TingeeVerificationResult = { ok: true } | { ok: false; reason: TingeeVerificationFailureCode }

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

function hasNullByte(value: string): boolean {
  return value.includes("\u0000")
}

function headerValue(headers: Headers | Readonly<Record<string, string | undefined>>, name: string): string | null {
  if (headers instanceof Headers) {
    return headers.get(name)
  }
  const target = name.toLowerCase()
  for (const [key, value] of Object.entries(headers)) {
    if (key.toLowerCase() === target && typeof value === "string") {
      return value
    }
  }
  return null
}

/** Detects Tingee `bank-link` or `bank-delete-va` webhook events (distinct from payment & url-validation webhooks). */
export function isTingeeBankLinkWebhook(payload: unknown): boolean {
  if (!isPlainRecord(payload)) return false
  if (payload.transactionCode !== undefined && payload.transactionCode !== null) return false
  const rawType = typeof payload.type === "string" ? payload.type.trim().toLowerCase() : ""
  return rawType === "bank-link" || rawType === "bank-delete-va"
}

function optionalIdToken(value: unknown): string | null {
  if (typeof value === "number" && Number.isSafeInteger(value) && value > 0) {
    return String(value)
  }
  if (typeof value === "string") {
    if (hasNullByte(value)) throw new TingeeNormalizeError("TINGEE_PAYLOAD_INVALID")
    const trimmed = value.trim()
    return trimmed === "" ? null : trimmed
  }
  if (value === undefined || value === null) return null
  throw new TingeeNormalizeError("TINGEE_PAYLOAD_INVALID")
}

export function parseTingeeBankLinkWebhook(payload: unknown): ParsedTingeeBankLinkWebhook {
  if (!isPlainRecord(payload) || !isTingeeBankLinkWebhook(payload)) {
    throw new TingeeNormalizeError("TINGEE_PAYLOAD_INVALID")
  }

  const eventType = String(payload.type).trim().toLowerCase() as TingeeBankLinkEventType
  const clientId = optionalCleanString(payload.clientId)
  const merchantId = optionalIdToken(payload.merchantId)
  const shopId = optionalIdToken(payload.shopId)
  const merchantAccountNumberId = optionalIdToken(payload.merchantAccountNumberId)
  const accountType = optionalCleanString(payload.accountType)
  const vaAccountNumber = normalizeAccountToken(optionalCleanString(payload.vaAccountNumber))
  const accountNumber = normalizeAccountToken(optionalCleanString(payload.accountNumber))
  const accountName = optionalCleanString(payload.accountName)
  const rawBank =
    optionalCleanString(payload.bankBin) ??
    optionalCleanString(payload.bankName) ??
    optionalCleanString(payload.bank)
  const bankBin = rawBank ? resolveTingeeBankBin(rawBank) : null
  const rawStatus = optionalCleanString(payload.status)
  const status = rawStatus ? rawStatus.toLowerCase() : null
  const metadata = optionalCleanString(payload.metadata)
  if (metadata && metadata.length > 1_000) {
    throw new TingeeNormalizeError("TINGEE_PAYLOAD_INVALID")
  }

  return {
    eventType,
    clientId,
    merchantId,
    shopId,
    merchantAccountNumberId,
    accountType,
    vaAccountNumber,
    accountNumber,
    accountName,
    rawBank,
    bankBin,
    status,
    metadata,
    sanitizedRaw: scrubRawRecord(payload),
  }
}

/** Detects Tingee's `webhook-type: url-validation` endpoint verification challenge. */
export function isTingeeUrlValidation(
  headers: Headers | Readonly<Record<string, string | undefined>>,
  payload?: unknown
): boolean {
  if (isPlainRecord(payload) && payload.transactionCode !== undefined) {
    return false
  }
  const whType = (headerValue(headers, "webhook-type") ?? "").trim().toLowerCase()
  if (whType === "url-validation") return true
  if (!isPlainRecord(payload)) return false
  const event = typeof payload.event === "string" ? payload.event.trim().toLowerCase() : ""
  const bodyType = typeof payload.webhookType === "string" ? payload.webhookType.trim().toLowerCase() : ""
  if (event === "url-validation" || bodyType === "url-validation") return true
  return typeof payload.plainToken === "string"
}

/** Normalizes bank/VA account identifiers to uppercase alphanumeric tokens matching `give.tingee_links`. */
export function normalizeAccountToken(raw: string | null | undefined): string | null {
  if (!raw) return null
  const upper = raw.trim().toUpperCase()
  const cleaned = upper.replace(/[\s.-]+/g, "")
  return cleaned === "" ? null : cleaned
}

/** Masks a counterparty account number to `****` + last 1-4 alphanumeric chars. */
export function maskCounterpartyAccount(account: string | null | undefined): string | null {
  const trimmed = (account ?? "").trim()
  if (trimmed === "") return null
  const alnum = trimmed.replace(/[^0-9A-Za-z]/g, "")
  return `****${alnum.slice(-4)}`
}

/** Parses a positive whole-VND integer up to 9,999,999,999,999. */
export function parseWholeVndAmount(value: unknown): bigint | null {
  if (typeof value === "number") {
    if (!Number.isSafeInteger(value) || value <= 0) return null
    const amount = BigInt(value)
    return amount <= MAX_TINGEE_VND_AMOUNT ? amount : null
  }
  if (typeof value === "string") {
    const trimmed = value.trim()
    if (!POSITIVE_DIGITS_RE.test(trimmed)) return null
    const amount = BigInt(trimmed)
    return amount > BigInt(0) && amount <= MAX_TINGEE_VND_AMOUNT ? amount : null
  }
  return null
}

/** Maps Tingee `credit` -> `"in"` and `debit` -> `"out"`. */
export function mapTingeeDirection(rawType: unknown, options?: { defaultCredit?: boolean }): "in" | "out" | null {
  if (rawType === undefined || rawType === null || (typeof rawType === "string" && rawType.trim() === "")) {
    return options?.defaultCredit ? "in" : null
  }
  if (typeof rawType !== "string") return null
  const normalized = rawType.trim().toLowerCase()
  if (normalized === "credit") return "in"
  if (normalized === "debit") return "out"
  return null
}

/**
 * Parses Tingee transaction timestamps (`yyyyMMddHHmmss`, `yyyyMMddHHmmssSSS`,
 * `YYYY-MM-DD HH:mm:ss` in Asia/Ho_Chi_Minh UTC+7, or ISO-8601 with explicit TZ).
 */
export function parseTingeeTransactionDate(raw: string | null | undefined): Date | null {
  if (!raw) return null
  const trimmed = raw.trim()
  if (trimmed === "" || /^\d{10}$/.test(trimmed) || /^\d{13}$/.test(trimmed)) {
    return null
  }
  const hyphen = HYPHEN_DATETIME_UTC7_RE.exec(trimmed)
  if (hyphen) {
    const compact = `${hyphen[1]}${hyphen[2]}${hyphen[3]}${hyphen[4]}${hyphen[5]}${hyphen[6]}`
    const parsed = parseTingeeTimestamp(compact)
    if (!parsed) return null
    const checkVn = new Date(parsed.getTime() + VN_UTC_OFFSET_MS)
    return checkVn.getUTCFullYear() === Number(hyphen[1]) ? parsed : null
  }
  return parseTingeeTimestamp(trimmed)
}

function extractBillId(payload: Record<string, unknown>): string | null {
  if (typeof payload.billId === "string" && payload.billId.trim() !== "") {
    return payload.billId.trim()
  }
  if (!Array.isArray(payload.additionalData)) return null
  for (const item of payload.additionalData) {
    if (!isPlainRecord(item)) continue
    let key = ""
    if (typeof item.name === "string") key = item.name
    else if (typeof item.key === "string") key = item.key
    if (key.trim() === "billId" && typeof item.value === "string" && item.value.trim() !== "") {
      return item.value.trim()
    }
  }
  return null
}

function normalizeScrubKey(rawKey: string): string {
  const lower = rawKey.trim().toLowerCase()
  return lower.replace(/[\s_-]+/g, "")
}

function isForbiddenSecretKey(normalizedKey: string, keepClientId: boolean): boolean {
  if (!keepClientId && normalizedKey === "clientid") return true
  return (
    normalizedKey === "secrettoken" ||
    normalizedKey === "secretkey" ||
    normalizedKey === "webhooksecret" ||
    normalizedKey === "webhookverifysecret" ||
    normalizedKey === "signature" ||
    normalizedKey === "accesstoken" ||
    normalizedKey === "authorization"
  )
}

function isCounterpartyAccountKey(normalizedKey: string): boolean {
  return (
    normalizedKey === "counterpartyaccount" ||
    normalizedKey === "counterpartyaccountnumber" ||
    normalizedKey === "senderaccount" ||
    normalizedKey === "senderaccountnumber" ||
    normalizedKey === "payeraccount" ||
    normalizedKey === "payeraccountnumber"
  )
}

function scrubRecordAtDepth(
  source: Record<string, unknown>,
  keepClientId: boolean,
  depth: number
): Record<string, unknown> {
  const scrubbed: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(source)) {
    const normalized = normalizeScrubKey(key)
    if (isForbiddenSecretKey(normalized, keepClientId)) {
      continue
    }
    if (isCounterpartyAccountKey(normalized)) {
      scrubbed[key] = typeof value === "string" ? maskCounterpartyAccount(value) : null
      continue
    }
    scrubbed[key] = scrubValueAtDepth(value, keepClientId, depth + 1)
  }

  let kvEntryName = ""
  if (typeof source.name === "string") kvEntryName = normalizeScrubKey(source.name)
  else if (typeof source.key === "string") kvEntryName = normalizeScrubKey(source.key)
  if (kvEntryName !== "" && "value" in scrubbed) {
    if (isForbiddenSecretKey(kvEntryName, keepClientId)) {
      delete scrubbed.value
    } else if (isCounterpartyAccountKey(kvEntryName)) {
      scrubbed.value = typeof source.value === "string" ? maskCounterpartyAccount(source.value) : null
    }
  }

  return scrubbed
}

function scrubValueAtDepth(value: unknown, keepClientId: boolean, depth: number): unknown {
  if (value === null || typeof value === "string" || typeof value === "number" || typeof value === "boolean") {
    return value
  }
  if (value === undefined) return null
  if (depth >= MAX_TINGEE_SCRUB_DEPTH) {
    return "[TRUNCATED_DEPTH]"
  }
  if (Array.isArray(value)) {
    return value.map((entry) => scrubValueAtDepth(entry, keepClientId, depth + 1))
  }
  if (isPlainRecord(value)) {
    return scrubRecordAtDepth(value, keepClientId, depth)
  }
  return null
}

/**
 * Recursively scrubs secret fields and masks counterparty account numbers
 * (including nested objects and `additionalData` arrays, with a safe depth cap)
 * before persisting JSON in `give.inbound_events` or `give.bank_transactions`.
 */
export function scrubTingeeWebhookPayload(
  source: Record<string, unknown>,
  options?: { keepClientId?: boolean }
): Record<string, unknown> {
  return scrubRecordAtDepth(source, options?.keepClientId === true, 0)
}

function scrubRawRecord(source: Record<string, unknown>): Record<string, unknown> {
  return scrubTingeeWebhookPayload(source, { keepClientId: false })
}

function optionalCleanString(value: unknown): string | null {
  if (value === undefined || value === null) return null
  if (typeof value !== "string" || hasNullByte(value)) {
    throw new TingeeNormalizeError("TINGEE_PAYLOAD_INVALID")
  }
  const trimmed = value.trim()
  return trimmed === "" ? null : trimmed
}

export function parseTingeeWebhookPayload(payload: unknown): ParsedTingeeWebhook {
  if (!isPlainRecord(payload)) {
    throw new TingeeNormalizeError("TINGEE_PAYLOAD_INVALID")
  }

  if (payload.cashFlowSource !== undefined && payload.cashFlowSource !== null && payload.cashFlowSource !== "") {
    if (payload.cashFlowSource !== "bank-transfer") {
      throw new TingeeNormalizeError("TINGEE_UNSUPPORTED_CASH_FLOW_SOURCE")
    }
  }

  if (payload.currency !== undefined && payload.currency !== null && payload.currency !== "") {
    if (typeof payload.currency !== "string" || payload.currency.trim().toUpperCase() !== "VND") {
      throw new TingeeNormalizeError("TINGEE_UNSUPPORTED_CURRENCY")
    }
  }

  const amount = parseWholeVndAmount(payload.amount)
  if (amount === null) {
    throw new TingeeNormalizeError("TINGEE_INVALID_AMOUNT")
  }

  const direction = mapTingeeDirection(payload.type, { defaultCredit: true })
  if (direction === null) {
    throw new TingeeNormalizeError("TINGEE_INVALID_DIRECTION")
  }

  const transactionCode = optionalCleanString(payload.transactionCode)
  if (!transactionCode || transactionCode.length > MAX_PROVIDER_TX_ID_LEN) {
    throw new TingeeNormalizeError("TINGEE_MISSING_TRANSACTION_CODE")
  }

  const transactionId = optionalCleanString(payload.transactionId)
  if (transactionId && transactionId.length > MAX_PROVIDER_TX_ID_LEN) {
    throw new TingeeNormalizeError("TINGEE_INVALID_TRANSACTION_ID")
  }

  const rawBank = optionalCleanString(payload.bankBin) ?? optionalCleanString(payload.bank)
  if (!rawBank) {
    throw new TingeeNormalizeError("TINGEE_INVALID_BANK")
  }
  const bankBin = resolveTingeeBankBin(rawBank)

  const accountNumber = optionalCleanString(payload.accountNumber)
  const vaAccountNumber = optionalCleanString(payload.vaAccountNumber)
  if (!accountNumber && !vaAccountNumber) {
    throw new TingeeNormalizeError("TINGEE_MISSING_ACCOUNT")
  }

  const transactionDateRaw = optionalCleanString(payload.transactionDate)
  const bookedAt = parseTingeeTransactionDate(transactionDateRaw)
  if (!transactionDateRaw || !bookedAt) {
    throw new TingeeNormalizeError("TINGEE_INVALID_DATE")
  }

  let rawContent: string | null = null
  let content: string | null = null
  if (payload.content !== undefined && payload.content !== null) {
    if (typeof payload.content !== "string" || hasNullByte(payload.content)) {
      throw new TingeeNormalizeError("TINGEE_PAYLOAD_INVALID")
    }
    const trimmedContent = payload.content.trim()
    if (trimmedContent !== "") {
      rawContent = trimmedContent
      content = trimmedContent.slice(0, MAX_DESCRIPTION_LEN)
    }
  }

  const clientId = optionalCleanString(payload.clientId)
  const billId = extractBillId(payload)

  return {
    clientId,
    transactionId,
    transactionCode,
    amount,
    direction,
    content,
    rawContent,
    rawBank,
    bankBin,
    accountNumber,
    vaAccountNumber,
    bookedAt,
    transactionDateRaw,
    billId,
    sanitizedRaw: scrubRawRecord(payload),
  }
}

export function normalizeTingeeApiTransaction(
  apiRow: TingeeApiTransactionRecord,
  options?: { webhookPayload?: Record<string, unknown> | null }
): NormalizedTingeeTx {
  const transactionId = typeof apiRow.transactionId === "string" ? apiRow.transactionId.trim() : ""
  if (transactionId === "" || transactionId.length > MAX_PROVIDER_TX_ID_LEN || hasNullByte(transactionId)) {
    throw new TingeeNormalizeError("TINGEE_INVALID_TRANSACTION_ID")
  }

  if ((apiRow.cashFlowSource ?? "").trim() !== "bank-transfer") {
    throw new TingeeNormalizeError("TINGEE_UNSUPPORTED_CASH_FLOW_SOURCE")
  }

  if ((apiRow.currency ?? "").trim().toUpperCase() !== "VND") {
    throw new TingeeNormalizeError("TINGEE_UNSUPPORTED_CURRENCY")
  }

  const amount = parseWholeVndAmount(apiRow.amount)
  if (amount === null) {
    throw new TingeeNormalizeError("TINGEE_INVALID_AMOUNT")
  }

  const direction = mapTingeeDirection(apiRow.type, { defaultCredit: false })
  if (direction === null) {
    throw new TingeeNormalizeError("TINGEE_INVALID_DIRECTION")
  }

  const bankBin = resolveTingeeBankBin(apiRow.bankBin ?? apiRow.bank)
  if (!bankBin) {
    throw new TingeeNormalizeError("TINGEE_INVALID_BANK")
  }

  const bookedAt = parseTingeeTransactionDate(apiRow.transactionDate)
  if (!bookedAt) {
    throw new TingeeNormalizeError("TINGEE_INVALID_DATE")
  }

  let description: string | null = null
  if (typeof apiRow.content === "string") {
    if (hasNullByte(apiRow.content)) {
      throw new TingeeNormalizeError("TINGEE_PAYLOAD_INVALID")
    }
    const trimmed = apiRow.content.trim()
    description = trimmed === "" ? null : trimmed.slice(0, MAX_DESCRIPTION_LEN)
  }

  let counterpartyName: string | null = null
  if (typeof apiRow.counterpartyName === "string") {
    if (hasNullByte(apiRow.counterpartyName)) {
      throw new TingeeNormalizeError("TINGEE_PAYLOAD_INVALID")
    }
    const trimmed = apiRow.counterpartyName.trim()
    counterpartyName = trimmed === "" ? null : trimmed.slice(0, MAX_COUNTERPARTY_NAME_LEN)
  }

  const counterpartyAccount = maskCounterpartyAccount(apiRow.counterpartyAccountNumber)
  const bankReference = optionalCleanString(apiRow.code)

  const sanitizedApi = scrubRawRecord({
    transactionId,
    merchantId: apiRow.merchantId ?? null,
    shopId: apiRow.shopId ?? null,
    bankBin,
    code: bankReference,
    amount: amount.toString(),
    type: apiRow.type ?? null,
    content: description,
    currency: "VND",
    accountNumber: apiRow.accountNumber ?? null,
    vaAccountNumber: apiRow.vaAccountNumber ?? null,
    transactionDate: apiRow.transactionDate,
    billId: apiRow.billId ?? null,
    cashFlowSource: "bank-transfer",
    counterpartyName,
    counterpartyAccountNumber: counterpartyAccount,
  })

  const raw: Record<string, unknown> = options?.webhookPayload
    ? { api: sanitizedApi, webhook: scrubRawRecord(options.webhookPayload) }
    : { api: sanitizedApi }

  return {
    transactionId,
    bankReference,
    providerTxId: transactionId,
    direction,
    asset: "VND",
    amount,
    bookedAt,
    bookedDateOnly: false,
    description,
    counterpartyName,
    counterpartyAccount,
    balanceAfter: null,
    raw,
  }
}

/**
 * Cross-checks a received webhook payload against the authoritative Tingee
 * Open API `get-paging` transaction row and active `give.tingee_links` row.
 */
export function verifyWebhookAgainstApiTransaction(
  webhookTx: ParsedTingeeWebhook,
  apiTx: TingeeApiTransactionRecord,
  link: TingeeLinkMatchTarget
): TingeeVerificationResult {
  if ((apiTx.cashFlowSource ?? "").trim() !== "bank-transfer") {
    return { ok: false, reason: "TINGEE_UNSUPPORTED_CASH_FLOW_SOURCE" }
  }

  if ((apiTx.currency ?? "").trim().toUpperCase() !== "VND") {
    return { ok: false, reason: "TINGEE_UNSUPPORTED_CURRENCY" }
  }

  const apiAmount = parseWholeVndAmount(apiTx.amount)
  if (apiAmount === null || apiAmount !== webhookTx.amount) {
    return { ok: false, reason: "TINGEE_MISMATCH_AMOUNT" }
  }

  const apiDirection = mapTingeeDirection(apiTx.type, { defaultCredit: false })
  if (apiDirection === null || apiDirection !== webhookTx.direction) {
    return { ok: false, reason: "TINGEE_MISMATCH_DIRECTION" }
  }

  const expectedMerchantId =
    link.tingeeMerchantId !== undefined && link.tingeeMerchantId !== null ? String(link.tingeeMerchantId).trim() : ""
  if (expectedMerchantId !== "") {
    const actualMerchantId =
      apiTx.merchantId !== undefined && apiTx.merchantId !== null ? String(apiTx.merchantId).trim() : ""
    if (actualMerchantId !== expectedMerchantId) {
      return { ok: false, reason: "TINGEE_MISMATCH_MERCHANT" }
    }
  }

  const linkBankBin = link.bankBin.trim()
  const apiBankBin = resolveTingeeBankBin(apiTx.bankBin ?? apiTx.bank)
  if (!apiBankBin || apiBankBin !== linkBankBin) {
    return { ok: false, reason: "TINGEE_MISMATCH_BANK_BIN" }
  }
  if (webhookTx.bankBin !== null && webhookTx.bankBin !== linkBankBin) {
    return { ok: false, reason: "TINGEE_MISMATCH_BANK_BIN" }
  }

  if (webhookTx.transactionId && webhookTx.transactionId !== apiTx.transactionId.trim()) {
    return { ok: false, reason: "TINGEE_MISMATCH_TRANSACTION_ID" }
  }

  const apiCode = (apiTx.code ?? "").trim()
  if (apiCode === "" || apiCode !== webhookTx.transactionCode) {
    return { ok: false, reason: "TINGEE_MISMATCH_CODE" }
  }

  const linkVa = normalizeAccountToken(link.vaAccountNumber) ?? ""
  const linkAcct = normalizeAccountToken(link.accountNumber) ?? ""
  const apiVa = normalizeAccountToken(apiTx.vaAccountNumber) ?? ""
  const apiAcct = normalizeAccountToken(apiTx.accountNumber) ?? ""
  const whVa = normalizeAccountToken(webhookTx.vaAccountNumber) ?? ""
  const whAcct = normalizeAccountToken(webhookTx.accountNumber) ?? ""

  if (link.linkMode === "va") {
    if (linkVa === "" || apiVa !== linkVa) {
      return { ok: false, reason: "TINGEE_MISMATCH_ACCOUNT" }
    }
    if (apiAcct !== "" && linkAcct !== "" && apiAcct !== linkAcct) {
      return { ok: false, reason: "TINGEE_MISMATCH_ACCOUNT" }
    }
    if (whVa !== "" && whVa !== linkVa) {
      return { ok: false, reason: "TINGEE_MISMATCH_ACCOUNT" }
    }
    if (whVa === "" && whAcct !== linkVa && whAcct !== linkAcct) {
      return { ok: false, reason: "TINGEE_MISMATCH_ACCOUNT" }
    }
    if (whAcct !== "" && linkAcct !== "" && whAcct !== linkAcct && whAcct !== linkVa) {
      return { ok: false, reason: "TINGEE_MISMATCH_ACCOUNT" }
    }
  } else {
    if (linkAcct === "") {
      return { ok: false, reason: "TINGEE_MISMATCH_ACCOUNT" }
    }
    const apiMatchesReal = apiAcct === linkAcct || (apiAcct === "" && apiVa === linkAcct)
    if (!apiMatchesReal || (apiVa !== "" && apiVa !== linkVa && apiVa !== linkAcct)) {
      return { ok: false, reason: "TINGEE_MISMATCH_ACCOUNT" }
    }
    const whMatchesReal = whAcct === linkAcct || (whAcct === "" && (whVa === linkAcct || whVa === linkVa))
    if (!whMatchesReal || (whVa !== "" && whVa !== linkVa && whVa !== linkAcct)) {
      return { ok: false, reason: "TINGEE_MISMATCH_ACCOUNT" }
    }
  }

  const whContent = (webhookTx.rawContent ?? webhookTx.content ?? "").trim()
  const apiContent = (apiTx.content ?? "").trim()
  if (whContent !== apiContent) {
    return { ok: false, reason: "TINGEE_MISMATCH_CONTENT" }
  }

  return { ok: true }
}
