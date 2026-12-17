import "server-only"

import type { Db } from "@/lib/campaigns"

import type { TingeeLinkMode } from "./banks"
import { MAX_TINGEE_VND_AMOUNT, normalizeAccountToken } from "./normalize"

/**
 * Isolated Supabase adapter for Tingee's `give` schema objects (DOS/Give#24 & #25):
 * - `give.record_inbound_event` (`channel = "tingee"`)
 * - `give.inbound_events` authenticity check (`signature_valid`)
 * - `give.tingee_links` active link lookups (explicit column lists, never `*`)
 * - `give.record_tingee_transaction` account-locked SECURITY DEFINER RPC
 *
 * All untyped PostgREST calls are isolated in this file with strict TypeScript
 * input/output contracts and runtime validation.
 */

const TINGEE_LINK_COLUMNS =
  "id, receiving_account_id, tingee_merchant_id, tingee_shop_id, merchant_account_number_id, bank_bin, account_number, va_account_number, link_mode, notifies_debit, status"

const GIVE_CODE_RE = /^GIVE_[A-Z0-9_]{1,59}/

interface DbErrorLike {
  code?: string
  message?: string
}

export class TingeeRpcError extends Error {
  constructor(
    public readonly code: string,
    public readonly retryable: boolean
  ) {
    super(code)
    this.name = "TingeeRpcError"
  }
}

function isPermanentGiveRefusal(code: string): boolean {
  return (
    code === "GIVE_ASSET_NOT_SUPPORTED" ||
    code === "GIVE_INBOUND_SIGNATURE_INVALID" ||
    code === "GIVE_INBOUND_CHANNEL_MISMATCH" ||
    code === "GIVE_INBOUND_EVENT_INVALID" ||
    code === "GIVE_INBOUND_EVENT_DISMISSED"
  )
}

function toRpcError(fnName: string, error: DbErrorLike): TingeeRpcError {
  const message = (error.message ?? "").trim()
  const giveCode = GIVE_CODE_RE.exec(message)?.[0]
  if (giveCode) {
    return new TingeeRpcError(giveCode, !isPermanentGiveRefusal(giveCode))
  }
  const sqlState = (error.code ?? "").trim()
  const retryable =
    sqlState === "" ||
    sqlState === "40001" ||
    sqlState === "40P01" ||
    sqlState === "55P03" ||
    sqlState === "57014" ||
    sqlState.startsWith("08") ||
    sqlState.startsWith("53")
  return new TingeeRpcError(`TINGEE_DB_${fnName.toUpperCase()}_FAILED`, retryable)
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

function optIdString(value: unknown): string | null {
  if (typeof value === "string" && value.trim() !== "") return value.trim()
  if (typeof value === "number" && Number.isFinite(value)) return String(value)
  return null
}

export interface RecordedTingeeInboundEvent {
  inboundEventId: string
  created: boolean
  processedAt: string | null
}

export interface RecordTingeeInboundInput {
  dedupeKey: string
  signatureValid: boolean
  payload: unknown
}

export async function recordTingeeInboundEvent(
  db: Db,
  input: RecordTingeeInboundInput
): Promise<RecordedTingeeInboundEvent> {
  const { data, error } = await db
    .rpc("record_inbound_event", {
      p_channel: "tingee",
      p_dedupe_key: input.dedupeKey,
      p_signature_valid: input.signatureValid,
      p_payload: input.payload,
    })
    .single()
  if (error) throw toRpcError("record_inbound_event", error)
  const raw = Array.isArray(data) ? (data[0] as unknown) : (data as unknown)
  if (!isPlainRecord(raw) || typeof raw.inbound_event_id !== "string" || raw.inbound_event_id.trim() === "") {
    throw new TingeeRpcError("TINGEE_DB_RECORD_INBOUND_MALFORMED", false)
  }
  return {
    inboundEventId: raw.inbound_event_id,
    created: raw.created === true,
    processedAt: typeof raw.processed_at === "string" ? raw.processed_at : null,
  }
}

export async function getTingeeInboundEventAuthenticity(
  db: Db,
  inboundEventId: string,
  signal?: AbortSignal
): Promise<{ exists: boolean; signatureValid: boolean }> {
  let query = db.from("inbound_events").select("id, channel, signature_valid").eq("id", inboundEventId)
  if (signal) query = query.abortSignal(signal)
  const { data, error } = await query.maybeSingle()
  if (error) throw toRpcError("read_inbound_event", error)
  if (!isPlainRecord(data)) {
    return { exists: false, signatureValid: false }
  }
  return {
    exists: true,
    signatureValid: data.signature_valid === true && data.channel === "tingee",
  }
}

export type TingeeLinkStatus = "pending" | "active" | "unlinked" | "failed"

export interface TingeeLink {
  id: string
  receivingAccountId: string
  tingeeMerchantId: string | null
  tingeeShopId: string | null
  merchantAccountNumberId: string | null
  bankBin: string
  accountNumber: string
  vaAccountNumber: string
  linkMode: TingeeLinkMode
  notifiesDebit: boolean
  status: TingeeLinkStatus
}

function parseTingeeLinkRow(raw: unknown): TingeeLink | null {
  if (!isPlainRecord(raw)) return null
  const id = typeof raw.id === "string" ? raw.id.trim() : ""
  const receivingAccountId = typeof raw.receiving_account_id === "string" ? raw.receiving_account_id.trim() : ""
  const bankBin = typeof raw.bank_bin === "string" ? raw.bank_bin.trim() : ""
  const rawAcct = typeof raw.account_number === "string" ? raw.account_number : null
  const accountNumber = normalizeAccountToken(rawAcct) ?? ""
  const rawVa = typeof raw.va_account_number === "string" ? raw.va_account_number : null
  const vaAccountNumber = normalizeAccountToken(rawVa) ?? accountNumber
  const linkMode = raw.link_mode === "real_account" || raw.link_mode === "va" ? raw.link_mode : null
  const status =
    raw.status === "pending" || raw.status === "active" || raw.status === "unlinked" || raw.status === "failed"
      ? raw.status
      : null
  if (!id || !receivingAccountId || !bankBin || !accountNumber || !vaAccountNumber || !linkMode || !status) {
    return null
  }
  return {
    id,
    receivingAccountId,
    tingeeMerchantId: optIdString(raw.tingee_merchant_id),
    tingeeShopId: optIdString(raw.tingee_shop_id),
    merchantAccountNumberId: optIdString(raw.merchant_account_number_id),
    bankBin,
    accountNumber,
    vaAccountNumber,
    linkMode,
    notifiesDebit: raw.notifies_debit === true,
    status,
  }
}

export type TingeeLinkLookupResult = { kind: "found"; link: TingeeLink } | { kind: "none" } | { kind: "ambiguous" }

export interface FindTingeeLinkQuery {
  bankBin?: string | null
  vaAccountNumber?: string | null
  accountNumber?: string | null
}

async function queryActiveLinksByColumn(
  db: Db,
  bankBin: string | null,
  column: "va_account_number" | "account_number",
  value: string,
  signal?: AbortSignal
): Promise<TingeeLink[]> {
  let query = db.from("tingee_links").select(TINGEE_LINK_COLUMNS).eq("status", "active").eq(column, value)
  if (bankBin && bankBin !== "") {
    query = query.eq("bank_bin", bankBin)
  }
  query = query.limit(2)
  if (signal) query = query.abortSignal(signal)
  const { data, error } = await query
  if (error) throw toRpcError("read_tingee_links", error)
  const rows = Array.isArray(data) ? data : []
  const parsed: TingeeLink[] = []
  for (const item of rows) {
    const link = parseTingeeLinkRow(item)
    if (!link) throw new TingeeRpcError("TINGEE_DB_LINK_MALFORMED", true)
    parsed.push(link)
  }
  return parsed
}

/**
 * Resolves the single active `give.tingee_links` row for an incoming webhook,
 * matching `(bank_bin, va_account_number)` first and falling back to
 * `(bank_bin, account_number)` (or account number alone when the webhook sent
 * an unmapped bank display name).
 */
export async function findActiveTingeeLinkForWebhook(
  db: Db,
  input: FindTingeeLinkQuery,
  signal?: AbortSignal
): Promise<TingeeLinkLookupResult> {
  const trimmedBin = (input.bankBin ?? "").trim()
  const bankBin = trimmedBin !== "" ? trimmedBin : null
  const va = normalizeAccountToken(input.vaAccountNumber) ?? ""
  const acct = normalizeAccountToken(input.accountNumber) ?? ""

  if (va !== "") {
    const byVa = await queryActiveLinksByColumn(db, bankBin, "va_account_number", va, signal)
    if (byVa.length > 1) return { kind: "ambiguous" }
    if (byVa.length === 1) return { kind: "found", link: byVa[0] }
  }

  const fallbackTarget = acct !== "" ? acct : va
  if (fallbackTarget !== "") {
    const byAcct = await queryActiveLinksByColumn(db, bankBin, "account_number", fallbackTarget, signal)
    if (byAcct.length > 1) return { kind: "ambiguous" }
    if (byAcct.length === 1) return { kind: "found", link: byAcct[0] }
    if (acct !== "" && acct !== va) {
      const byVaFromAcct = await queryActiveLinksByColumn(db, bankBin, "va_account_number", acct, signal)
      if (byVaFromAcct.length > 1) return { kind: "ambiguous" }
      if (byVaFromAcct.length === 1) return { kind: "found", link: byVaFromAcct[0] }
    }
  }

  return { kind: "none" }
}

export async function findActiveTingeeLinkByReceivingAccount(
  db: Db,
  receivingAccountId: string,
  signal?: AbortSignal
): Promise<TingeeLink | null> {
  let query = db
    .from("tingee_links")
    .select(TINGEE_LINK_COLUMNS)
    .eq("receiving_account_id", receivingAccountId)
    .eq("status", "active")
  if (signal) query = query.abortSignal(signal)
  const { data, error } = await query.maybeSingle()
  if (error) throw toRpcError("read_tingee_links", error)
  if (!data) return null
  const link = parseTingeeLinkRow(data)
  if (!link) throw new TingeeRpcError("TINGEE_DB_LINK_MALFORMED", true)
  return link
}

export const TINGEE_RECORD_OUTCOMES = [
  "recorded",
  "duplicate",
  "paired_existing",
  "conflict_for_staff",
  "ambiguous_for_staff",
] as const

export type RecordTingeeTransactionOutcome = (typeof TINGEE_RECORD_OUTCOMES)[number]

export interface RecordTingeeTransactionInput {
  receivingAccountId: string
  transactionId: string
  bankReference: string | null
  direction: "in" | "out"
  amount: bigint
  bookedAt: Date
  via: "webhook" | "reconcile"
  description: string | null
  counterpartyName?: string | null
  counterpartyAccount?: string | null
  balanceAfter?: bigint | null
  inboundEventId?: string | null
  raw?: Record<string, unknown> | null
  asset?: "VND"
}

export interface RecordTingeeTransactionResult {
  outcome: RecordTingeeTransactionOutcome
  bankTransactionId: string | null
  campaignId: string | null
  contributionId: string | null
  existingBankTransactionId: string | null
  candidateCount: number | null
}

function isValidOutcome(value: unknown): value is RecordTingeeTransactionOutcome {
  return typeof value === "string" && (TINGEE_RECORD_OUTCOMES as readonly string[]).includes(value)
}

/**
 * Calls `#24`'s `give.record_tingee_transaction` SECURITY DEFINER RPC, holding
 * the receiving-account lock to deduplicate `(account, 'tingee', transactionId)`
 * and safely pair cross-source statement rows without double-counting.
 */
export async function recordTingeeTransaction(
  db: Db,
  input: RecordTingeeTransactionInput,
  signal?: AbortSignal
): Promise<RecordTingeeTransactionResult> {
  if (input.amount <= BigInt(0) || input.amount > MAX_TINGEE_VND_AMOUNT) {
    throw new TingeeRpcError("GIVE_AMOUNT_INVALID", true)
  }
  const asset = input.asset ?? "VND"
  if (asset !== "VND") {
    throw new TingeeRpcError("GIVE_ASSET_NOT_SUPPORTED", false)
  }
  let balanceAfterNum: number | null = null
  if (input.balanceAfter !== undefined && input.balanceAfter !== null) {
    balanceAfterNum = Number(input.balanceAfter)
    if (!Number.isSafeInteger(balanceAfterNum)) {
      throw new TingeeRpcError("GIVE_AMOUNT_INVALID", true)
    }
  }

  let query = db.rpc("record_tingee_transaction", {
    p_receiving_account_id: input.receivingAccountId,
    p_inbound_event_id: input.inboundEventId ?? null,
    p_via: input.via,
    p_source_record_id: input.transactionId,
    p_bank_reference: input.bankReference,
    p_direction: input.direction,
    p_amount: Number(input.amount),
    p_asset: asset,
    p_booked_at: input.bookedAt.toISOString(),
    p_description: input.description,
    p_counterparty_name: input.counterpartyName ?? null,
    p_counterparty_account_masked: input.counterpartyAccount ?? null,
    p_balance_after: balanceAfterNum,
    p_raw: input.raw ?? {},
  })
  if (signal) query = query.abortSignal(signal)
  const { data, error } = await query
  if (error) throw toRpcError("record_tingee_transaction", error)

  const raw = Array.isArray(data) ? (data[0] as unknown) : (data as unknown)
  if (!isPlainRecord(raw) || !isValidOutcome(raw.outcome)) {
    throw new TingeeRpcError("TINGEE_DB_RECORD_TX_MALFORMED", true)
  }

  const bankTransactionId = typeof raw.bank_transaction_id === "string" ? raw.bank_transaction_id : null
  const requiresBankTxId =
    raw.outcome === "recorded" || raw.outcome === "duplicate" || raw.outcome === "paired_existing"
  if (requiresBankTxId && (!bankTransactionId || bankTransactionId.trim() === "")) {
    throw new TingeeRpcError("TINGEE_DB_RECORD_TX_MALFORMED", true)
  }

  const matchObj = isPlainRecord(raw.match_result) ? raw.match_result : raw

  return {
    outcome: raw.outcome,
    bankTransactionId,
    campaignId: typeof matchObj.campaign_id === "string" ? matchObj.campaign_id : null,
    contributionId: typeof matchObj.contribution_id === "string" ? matchObj.contribution_id : null,
    existingBankTransactionId:
      typeof raw.existing_bank_transaction_id === "string" ? raw.existing_bank_transaction_id : null,
    candidateCount: typeof raw.candidate_count === "number" ? raw.candidate_count : null,
  }
}
