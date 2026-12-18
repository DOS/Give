import "server-only"

import type { Db } from "@/lib/campaigns"

import type { TingeeLinkMode } from "./banks"
import { MAX_TINGEE_VND_AMOUNT, normalizeAccountToken } from "./normalize"

/**
 * Isolated Supabase adapter for Tingee's `give` schema objects (DOS/Give#24, #25 & #855):
 * - `give.record_inbound_event` (`channel = "tingee"`)
 * - `give.inbound_events` authenticity check (`signature_valid`)
 * - `give.tingee_links` active link lookups (explicit column lists, never `*`)
 * - `give.record_tingee_transaction` account-locked SECURITY DEFINER RPC
 * - `give.record_tingee_reconcile_alert` durable staff alert SECURITY DEFINER RPC
 *
 * All untyped PostgREST calls are isolated in this file with strict TypeScript
 * input/output contracts and runtime validation.
 */

const TINGEE_LINK_COLUMNS =
  "id, receiving_account_id, tingee_merchant_id, tingee_shop_id, merchant_account_number_id, bank_bin, account_number, va_account_number, link_mode, notifies_debit, status"

/** Service-role ONLY column list including `session_nonce` for `bank-link` webhook correlation. */
const TINGEE_LINK_SERVICE_COLUMNS = `${TINGEE_LINK_COLUMNS}, session_nonce`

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

export function isPermanentGiveRefusal(code: string): boolean {
  return (
    code === "GIVE_ASSET_NOT_SUPPORTED" ||
    code === "GIVE_INBOUND_SIGNATURE_INVALID" ||
    code === "GIVE_INBOUND_CHANNEL_MISMATCH" ||
    code === "GIVE_INBOUND_EVENT_INVALID" ||
    code === "GIVE_INBOUND_EVENT_DISMISSED" ||
    code === "GIVE_TINGEE_MERCHANT_ID_IN_USE" ||
    code === "GIVE_ORGANIZER_TINGEE_MERCHANT_IMMUTABLE" ||
    code === "GIVE_INVALID_TINGEE_MERCHANT_ID" ||
    code === "GIVE_ORGANIZER_NOT_FOUND"
  )
}

function toRpcError(fnName: string, error: DbErrorLike): TingeeRpcError {
  const message = (error.message ?? "").trim()
  const giveCode = GIVE_CODE_RE.exec(message)?.[0]
  if (giveCode) {
    return new TingeeRpcError(giveCode, !isPermanentGiveRefusal(giveCode))
  }
  return new TingeeRpcError(`TINGEE_DB_${fnName.toUpperCase()}_FAILED`, true)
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
    throw new TingeeRpcError("TINGEE_DB_RECORD_INBOUND_MALFORMED", true)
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

export interface TingeeLinkWithNonce extends TingeeLink {
  sessionNonce: string | null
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

/**
 * True iff a `pending` `give.tingee_links` row matches an incoming payment
 * webhook by `(bank_bin, va_account_number / account_number)`. Used alongside
 * `findActiveTingeeLinkForWebhook` so a real donation arriving while a newly
 * authorized `bank-link` webhook is still activating in `after()` is recorded
 * and retried rather than dropped as foreign traffic.
 */
export async function hasPendingTingeeLinkForWebhook(
  db: Db,
  input: FindTingeeLinkQuery,
  signal?: AbortSignal
): Promise<boolean> {
  const trimmedBin = (input.bankBin ?? "").trim()
  const bankBin = trimmedBin !== "" ? trimmedBin : null
  const va = normalizeAccountToken(input.vaAccountNumber) ?? ""
  const acct = normalizeAccountToken(input.accountNumber) ?? ""

  const hasPendingByColumn = async (
    column: "va_account_number" | "account_number",
    value: string
  ): Promise<boolean> => {
    let query = db.from("tingee_links").select("id").eq("status", "pending").eq(column, value)
    if (bankBin && bankBin !== "") {
      query = query.eq("bank_bin", bankBin)
    }
    query = query.limit(1)
    if (signal) query = query.abortSignal(signal)
    const { data, error } = await query
    if (error) throw toRpcError("read_tingee_links", error)
    return Array.isArray(data) && data.length > 0
  }

  if (va !== "" && (await hasPendingByColumn("va_account_number", va))) {
    return true
  }

  const fallbackTarget = acct !== "" ? acct : va
  if (fallbackTarget !== "") {
    if (await hasPendingByColumn("account_number", fallbackTarget)) {
      return true
    }
    if (acct !== "" && acct !== va && (await hasPendingByColumn("va_account_number", acct))) {
      return true
    }
  }

  return false
}

function parseTingeeLinkWithNonceRow(raw: unknown): TingeeLinkWithNonce | null {
  const base = parseTingeeLinkRow(raw)
  if (!base || !isPlainRecord(raw)) return null
  const sessionNonce =
    typeof raw.session_nonce === "string" && raw.session_nonce.trim() !== "" ? raw.session_nonce.trim() : null
  return {
    ...base,
    sessionNonce,
  }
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

export async function findTingeeLinksByReceivingAccount(
  db: Db,
  receivingAccountId: string,
  signal?: AbortSignal
): Promise<TingeeLinkWithNonce[]> {
  let query = db
    .from("tingee_links")
    .select(TINGEE_LINK_SERVICE_COLUMNS)
    .eq("receiving_account_id", receivingAccountId)
    .order("created_at", { ascending: false })
    .limit(20)
  if (signal) query = query.abortSignal(signal)
  const { data, error } = await query
  if (error) throw toRpcError("read_tingee_links", error)
  const rows = Array.isArray(data) ? data : []
  const parsed: TingeeLinkWithNonce[] = []
  for (const item of rows) {
    const link = parseTingeeLinkWithNonceRow(item)
    if (!link) throw new TingeeRpcError("TINGEE_DB_LINK_MALFORMED", true)
    parsed.push(link)
  }
  return parsed
}

export async function findTingeeLinkById(
  db: Db,
  linkId: string,
  signal?: AbortSignal
): Promise<TingeeLinkWithNonce | null> {
  let query = db.from("tingee_links").select(TINGEE_LINK_SERVICE_COLUMNS).eq("id", linkId)
  if (signal) query = query.abortSignal(signal)
  const { data, error } = await query.maybeSingle()
  if (error) throw toRpcError("read_tingee_links", error)
  if (!data) return null
  const link = parseTingeeLinkWithNonceRow(data)
  if (!link) throw new TingeeRpcError("TINGEE_DB_LINK_MALFORMED", true)
  return link
}

export async function findPendingTingeeLinkByNonce(
  db: Db,
  sessionNonce: string,
  signal?: AbortSignal
): Promise<TingeeLinkWithNonce | null> {
  let query = db
    .from("tingee_links")
    .select(TINGEE_LINK_SERVICE_COLUMNS)
    .eq("status", "pending")
    .eq("session_nonce", sessionNonce)
  if (signal) query = query.abortSignal(signal)
  const { data, error } = await query.maybeSingle()
  if (error) throw toRpcError("read_tingee_links", error)
  if (!data) return null
  const link = parseTingeeLinkWithNonceRow(data)
  if (!link) throw new TingeeRpcError("TINGEE_DB_LINK_MALFORMED", true)
  return link
}

/**
 * True iff a bank account has NO active Tingee link on Give AND has at least
 * one `unlinked` row for the same resolved `bank_bin`. Used by
 * `/api/webhooks/tingee` and `tingeeProcessor` so private bank activity
 * (including ACB debits) sent by Tingee after an organizer unlinks is dropped
 * immediately and never persisted in `give.inbound_events` or parked in
 * `/admin/inbound`.
 *
 * Security / money-safety invariants:
 * - Resolves active links FIRST via `findActiveTingeeLinkForWebhook`
 *   (`.eq("status", "active").limit(2)`), so any number of historical
 *   `unlinked` rows can never crowd out an active link.
 * - Requires a non-null `bankBin` so an unmapped/missing bank code can never
 *   match an unlinked account at a different bank and silently drop a donation.
 */
export async function isUnlinkedOnlyTingeeAccount(
  db: Db,
  input: FindTingeeLinkQuery,
  signal?: AbortSignal
): Promise<boolean> {
  const trimmedBin = (input.bankBin ?? "").trim()
  const bankBin = trimmedBin !== "" ? trimmedBin : null
  const va = normalizeAccountToken(input.vaAccountNumber) ?? ""
  const acct = normalizeAccountToken(input.accountNumber) ?? ""

  if (!bankBin || (va === "" && acct === "")) {
    return false
  }

  const activeLookup = await findActiveTingeeLinkForWebhook(
    db,
    { bankBin, vaAccountNumber: va, accountNumber: acct },
    signal
  )
  if (activeLookup.kind !== "none") {
    return false
  }

  const hasPending = await hasPendingTingeeLinkForWebhook(
    db,
    { bankBin, vaAccountNumber: va, accountNumber: acct },
    signal
  )
  if (hasPending) {
    return false
  }

  const hasUnlinkedByColumn = async (
    column: "va_account_number" | "account_number",
    value: string
  ): Promise<boolean> => {
    let query = db
      .from("tingee_links")
      .select("id")
      .eq("status", "unlinked")
      .eq("bank_bin", bankBin)
      .eq(column, value)
      .limit(1)
    if (signal) query = query.abortSignal(signal)
    const { data, error } = await query
    if (error) throw toRpcError("read_tingee_links", error)
    return Array.isArray(data) && data.length > 0
  }

  if (va !== "" && (await hasUnlinkedByColumn("va_account_number", va))) {
    return true
  }

  const fallbackTarget = acct !== "" ? acct : va
  if (fallbackTarget !== "") {
    if (await hasUnlinkedByColumn("account_number", fallbackTarget)) {
      return true
    }
    if (acct !== "" && acct !== va && (await hasUnlinkedByColumn("va_account_number", acct))) {
      return true
    }
  }

  return false
}

export async function findActiveTingeeLinkByMerchantAccountNumberId(
  db: Db,
  merchantAccountNumberId: string,
  signal?: AbortSignal
): Promise<TingeeLink | null> {
  let query = db
    .from("tingee_links")
    .select(TINGEE_LINK_COLUMNS)
    .eq("status", "active")
    .eq("merchant_account_number_id", merchantAccountNumberId)
    .limit(2)
  if (signal) query = query.abortSignal(signal)
  const { data, error } = await query
  if (error) throw toRpcError("read_tingee_links", error)
  const rows = Array.isArray(data) ? data : []
  if (rows.length !== 1) return null
  const link = parseTingeeLinkRow(rows[0])
  if (!link) throw new TingeeRpcError("TINGEE_DB_LINK_MALFORMED", true)
  return link
}

/**
 * True iff any `give.tingee_links` row matches `merchant_account_number_id`.
 * Used by the `/api/webhooks/tingee` pre-insert allowlist to drop foreign
 * Master Merchant `bank-link` webhooks before touching `give.inbound_events`.
 */
export async function hasTingeeLinkByMerchantAccountNumberId(
  db: Db,
  merchantAccountNumberId: string,
  signal?: AbortSignal
): Promise<boolean> {
  const trimmed = merchantAccountNumberId.trim()
  if (trimmed === "") return false
  let query = db.from("tingee_links").select("id").eq("merchant_account_number_id", trimmed).limit(1)
  if (signal) query = query.abortSignal(signal)
  const { data, error } = await query
  if (error) throw toRpcError("read_tingee_links", error)
  return Array.isArray(data) && data.length > 0
}

export interface DeleteWebhookAllowlistQuery {
  merchantAccountNumberId?: string | null
  bankBin?: string | null
  vaAccountNumber?: string | null
  accountNumber?: string | null
}

/**
 * True iff an `active` or `pending` `give.tingee_links` row matches a signed
 * `bank-delete-va` webhook by `merchant_account_number_id` or by
 * `(bank_bin, va_account_number / account_number)`. Used by
 * `/api/webhooks/tingee` to drop foreign sub-merchant delete notifications
 * cleanly without inserting into `give.inbound_events`.
 */
export async function hasActiveOrPendingTingeeLinkForDeleteWebhook(
  db: Db,
  input: DeleteWebhookAllowlistQuery,
  signal?: AbortSignal
): Promise<boolean> {
  const merchantAccountNumberId = (input.merchantAccountNumberId ?? "").trim()
  if (merchantAccountNumberId !== "") {
    let byIdQuery = db
      .from("tingee_links")
      .select("id")
      .in("status", ["active", "pending"])
      .eq("merchant_account_number_id", merchantAccountNumberId)
      .limit(1)
    if (signal) byIdQuery = byIdQuery.abortSignal(signal)
    const { data, error } = await byIdQuery
    if (error) throw toRpcError("read_tingee_links", error)
    if (Array.isArray(data) && data.length > 0) return true
  }

  const trimmedBin = (input.bankBin ?? "").trim()
  const bankBin = trimmedBin !== "" ? trimmedBin : null
  const va = normalizeAccountToken(input.vaAccountNumber) ?? ""
  const acct = normalizeAccountToken(input.accountNumber) ?? ""

  const hasLiveByColumn = async (column: "va_account_number" | "account_number", value: string): Promise<boolean> => {
    let query = db.from("tingee_links").select("id").in("status", ["active", "pending"]).eq(column, value)
    if (bankBin) {
      query = query.eq("bank_bin", bankBin)
    }
    query = query.limit(1)
    if (signal) query = query.abortSignal(signal)
    const { data, error } = await query
    if (error) throw toRpcError("read_tingee_links", error)
    return Array.isArray(data) && data.length > 0
  }

  if (va !== "" && (await hasLiveByColumn("va_account_number", va))) {
    return true
  }

  const fallbackTarget = acct !== "" ? acct : va
  if (fallbackTarget !== "") {
    if (await hasLiveByColumn("account_number", fallbackTarget)) {
      return true
    }
    if (acct !== "" && acct !== va && (await hasLiveByColumn("va_account_number", acct))) {
      return true
    }
  }

  return false
}

const COLUMN_UNAVAILABLE_CODES = new Set(["42703", "PGRST204"])
const SUB_MERCHANT_SCHEMA_UNAVAILABLE_CODES = new Set(["42703", "PGRST204", "42P01", "PGRST205"])
const POSITIVE_INT_STRING_RE = /^[1-9]\d{0,18}$/

/**
 * Probes whether `DOS/DOS.Me` migration `20270120000000_give_tingee_submerchant_and_va.sql`
 * (`give.organizers.tingee_merchant_id`) is deployed before calling Tingee's
 * `POST /v1/merchant/create`. Returns `false` on schema-missing error codes
 * (`42703`/`PGRST204`/`42P01`/`PGRST205`) and throws `TingeeRpcError` on
 * transient DB failures so callers fail closed before any external API call.
 */
export async function isSubMerchantSchemaReady(db: Db, signal?: AbortSignal): Promise<boolean> {
  let query = db.from("organizers").select("tingee_merchant_id").limit(1)
  if (signal) query = query.abortSignal(signal)
  const { error } = await query
  if (error) {
    if (typeof error.code === "string" && SUB_MERCHANT_SCHEMA_UNAVAILABLE_CODES.has(error.code)) {
      return false
    }
    throw toRpcError("check_sub_merchant_schema", error)
  }
  return true
}

/**
 * Reads `give.organizers.tingee_merchant_id` (`service_role`). Pre-migration
 * resilient: returns `null` when the column has not yet been deployed (`42703`
 * / `PGRST204`).
 */
export async function findOrganizerTingeeMerchantId(
  db: Db,
  userId: string,
  signal?: AbortSignal
): Promise<string | null> {
  let query = db.from("organizers").select("tingee_merchant_id").eq("user_id", userId)
  if (signal) query = query.abortSignal(signal)
  const { data, error } = await query.maybeSingle()
  if (error) {
    if (typeof error.code === "string" && COLUMN_UNAVAILABLE_CODES.has(error.code)) {
      return null
    }
    throw toRpcError("read_organizer_tingee_merchant", error)
  }
  if (!isPlainRecord(data)) return null
  const id = optIdString(data.tingee_merchant_id)
  return id && POSITIVE_INT_STRING_RE.test(id) ? id : null
}

/**
 * Finds a prior valid numeric `tingee_merchant_id` across any `give.tingee_links`
 * row belonging to `ownerUserId`'s receiving accounts (backfill-safe across
 * multiple accounts even before `give.organizers.tingee_merchant_id` is migrated).
 */
export async function findPriorTingeeMerchantIdForOrganizer(
  db: Db,
  ownerUserId: string,
  signal?: AbortSignal
): Promise<string | null> {
  let acctQuery = db
    .from("receiving_accounts")
    .select("id")
    .eq("owner_user_id", ownerUserId)
    .order("created_at", { ascending: false })
    .limit(100)
  if (signal) acctQuery = acctQuery.abortSignal(signal)
  const { data: accounts, error: acctError } = await acctQuery
  if (acctError) throw toRpcError("read_receiving_accounts", acctError)
  if (!Array.isArray(accounts) || accounts.length === 0) return null

  const accountIds = accounts
    .map((row) => (isPlainRecord(row) && typeof row.id === "string" ? row.id.trim() : ""))
    .filter((id) => id !== "")
  if (accountIds.length === 0) return null

  let linkQuery = db
    .from("tingee_links")
    .select("tingee_merchant_id, status")
    .in("receiving_account_id", accountIds)
    .order("created_at", { ascending: false })
    .limit(50)
  if (signal) linkQuery = linkQuery.abortSignal(signal)
  const { data: links, error: linkError } = await linkQuery
  if (linkError) throw toRpcError("read_tingee_links", linkError)
  if (!Array.isArray(links) || links.length === 0) return null

  let fallbackId: string | null = null
  for (const row of links) {
    if (!isPlainRecord(row)) continue
    const candidate = optIdString(row.tingee_merchant_id)
    if (!candidate || !POSITIVE_INT_STRING_RE.test(candidate)) continue
    if (row.status === "active") return candidate
    if (fallbackId === null) fallbackId = candidate
  }
  return fallbackId
}

export type SetOrganizerTingeeMerchantIdResult = { outcome: "persisted" } | { outcome: "unavailable" }

const RPC_UNAVAILABLE_CODES = new Set(["42883", "PGRST202"])

/**
 * Persists a per-organizer Tingee sub-merchant ID via
 * `give.set_organizer_tingee_merchant_id` (`service_role` ONLY, DOS/DOS.Me#2943).
 *
 * Pre-migration resilient: returns `{ outcome: "unavailable" }` when the RPC
 * does not exist yet (`42883` / `PGRST202`), while NEVER swallowing `GIVE_*`
 * domain refusals such as `GIVE_TINGEE_MERCHANT_ID_IN_USE` or
 * `GIVE_ORGANIZER_TINGEE_MERCHANT_IMMUTABLE`.
 */
export async function setOrganizerTingeeMerchantId(
  db: Db,
  userId: string,
  tingeeMerchantId: string,
  signal?: AbortSignal
): Promise<SetOrganizerTingeeMerchantIdResult> {
  let query = db.rpc("set_organizer_tingee_merchant_id", {
    p_user_id: userId,
    p_tingee_merchant_id: tingeeMerchantId,
  })
  if (signal) query = query.abortSignal(signal)
  const { error } = await query
  if (error) {
    const message = (error.message ?? "").trim()
    if (GIVE_CODE_RE.test(message)) {
      throw toRpcError("set_organizer_tingee_merchant_id", error)
    }
    if (typeof error.code === "string" && RPC_UNAVAILABLE_CODES.has(error.code)) {
      return { outcome: "unavailable" }
    }
    throw toRpcError("set_organizer_tingee_merchant_id", error)
  }
  return { outcome: "persisted" }
}

export interface CreatePendingTingeeLinkInput {
  receivingAccountId: string
  tingeeMerchantId: string
  tingeeShopId?: string | null
  bankBin: string
  accountNumber: string
  vaAccountNumber: string
  linkMode: TingeeLinkMode
  notifiesDebit?: boolean
  sessionNonce?: string | null
}

/** Calls `#24`'s `give.create_pending_tingee_link` SECURITY DEFINER RPC (`service_role` ONLY). */
export async function createPendingTingeeLink(
  db: Db,
  input: CreatePendingTingeeLinkInput,
  signal?: AbortSignal
): Promise<string> {
  let query = db.rpc("create_pending_tingee_link", {
    p_receiving_account_id: input.receivingAccountId,
    p_tingee_merchant_id: input.tingeeMerchantId,
    p_tingee_shop_id: input.tingeeShopId ?? null,
    p_bank_bin: input.bankBin,
    p_account_number: input.accountNumber,
    p_va_account_number: input.vaAccountNumber,
    p_link_mode: input.linkMode,
    p_notifies_debit: input.notifiesDebit === true,
    p_session_nonce: input.sessionNonce ?? null,
  })
  if (signal) query = query.abortSignal(signal)
  const { data, error } = await query
  if (error) throw toRpcError("create_pending_tingee_link", error)
  const linkId = typeof data === "string" ? data.trim() : ""
  if (linkId === "") {
    throw new TingeeRpcError("TINGEE_DB_CREATE_LINK_MALFORMED", true)
  }
  return linkId
}

export type TingeeLinkMismatchReason = "bank_bin_mismatch" | "account_number_mismatch" | "account_name_mismatch"

export interface ActivateTingeeLinkInput {
  linkId: string
  merchantAccountNumberId: string
  verifiedBankBin: string
  verifiedAccountNumber: string
  verifiedAccountName: string
  vaAccountNumber?: string | null
  notifiesDebit?: boolean | null
}

export type ActivateTingeeLinkResult =
  | {
      outcome: "activated"
      linkId: string
      receivingAccountId: string
      alreadyActive: boolean
    }
  | {
      outcome: "mismatch"
      reason: TingeeLinkMismatchReason
      linkId: string
      receivingAccountId: string
    }

function isMismatchReason(value: unknown): value is TingeeLinkMismatchReason {
  return value === "bank_bin_mismatch" || value === "account_number_mismatch" || value === "account_name_mismatch"
}

/** Calls `#24`'s `give.activate_tingee_link` SECURITY DEFINER RPC (`service_role` ONLY). */
export async function activateTingeeLink(
  db: Db,
  input: ActivateTingeeLinkInput,
  signal?: AbortSignal
): Promise<ActivateTingeeLinkResult> {
  let query = db.rpc("activate_tingee_link", {
    p_link_id: input.linkId,
    p_merchant_account_number_id: input.merchantAccountNumberId,
    p_verified_bank_bin: input.verifiedBankBin,
    p_verified_account_number: input.verifiedAccountNumber,
    p_verified_account_name: input.verifiedAccountName,
    p_va_account_number: input.vaAccountNumber ?? null,
    p_notifies_debit: input.notifiesDebit ?? null,
  })
  if (signal) query = query.abortSignal(signal)
  const { data, error } = await query
  if (error) throw toRpcError("activate_tingee_link", error)

  const raw = Array.isArray(data) ? (data[0] as unknown) : (data as unknown)
  if (!isPlainRecord(raw)) {
    throw new TingeeRpcError("TINGEE_DB_ACTIVATE_LINK_MALFORMED", true)
  }

  const linkId = typeof raw.link_id === "string" && raw.link_id.trim() !== "" ? raw.link_id.trim() : input.linkId
  const receivingAccountId = typeof raw.receiving_account_id === "string" ? raw.receiving_account_id.trim() : ""

  if (raw.outcome === "activated" && receivingAccountId !== "") {
    return {
      outcome: "activated",
      linkId,
      receivingAccountId,
      alreadyActive: raw.already_active === true,
    }
  }

  if (raw.outcome === "mismatch" && isMismatchReason(raw.reason) && receivingAccountId !== "") {
    return {
      outcome: "mismatch",
      reason: raw.reason,
      linkId,
      receivingAccountId,
    }
  }

  throw new TingeeRpcError("TINGEE_DB_ACTIVATE_LINK_MALFORMED", true)
}

/** Calls `#24`'s `give.unlink_tingee_link` SECURITY DEFINER RPC (`service_role` ONLY). */
export async function unlinkTingeeLink(
  db: Db,
  linkId: string,
  reason?: string | null,
  signal?: AbortSignal
): Promise<boolean> {
  let query = db.rpc("unlink_tingee_link", {
    p_link_id: linkId,
    p_reason: reason ?? null,
  })
  if (signal) query = query.abortSignal(signal)
  const { data, error } = await query
  if (error) throw toRpcError("unlink_tingee_link", error)
  if (typeof data !== "boolean") {
    throw new TingeeRpcError("TINGEE_DB_UNLINK_MALFORMED", true)
  }
  return data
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

export const TINGEE_RECONCILE_DB_ALERT_CODES = [
  "reconcile_conflict_for_staff",
  "reconcile_ambiguous_for_staff",
  "card_payment_refused",
  "non_vnd_refused",
  "unsupported_cash_flow_source",
  "account_mismatch",
  "normalize_failed",
  "inactive_link",
  "plan_lapsed",
  "api_error",
  "rpc_error",
  "give_tx_missing_in_tingee",
  "incomplete_paging",
] as const

export type TingeeReconcileDbAlertCode = (typeof TINGEE_RECONCILE_DB_ALERT_CODES)[number]
export type TingeeReconcileAlertSeverity = "warning" | "error"
export type RecordTingeeReconcileAlertOutcome =
  "inserted" | "updated" | "already_dismissed" | "suppressed_by_parked_webhook" | "unavailable"

export interface RecordTingeeReconcileAlertInput {
  receivingAccountId: string
  tingeeLinkId?: string | null
  alertCode: TingeeReconcileDbAlertCode
  severity: TingeeReconcileAlertSeverity
  dedupeRef: string
  transactionId?: string | null
  details?: Record<string, unknown> | null
}

export interface RecordTingeeReconcileAlertResult {
  id: string | null
  outcome: RecordTingeeReconcileAlertOutcome
}

const SCHEMA_UNAVAILABLE_CODES = new Set(["42P01", "PGRST205", "42883", "PGRST202"])
const CONTROL_CHARS_RE = /[\u0000-\u001f\u007f]/g
const MAX_ALERT_DEDUPE_REF_LEN = 160
const MAX_ALERT_TX_ID_LEN = 128
const MAX_ALERT_DETAIL_STRING_LEN = 200
const MAX_ALERT_DETAILS_BYTES = 4096

const ALLOWED_ALERT_DETAIL_KEYS = new Set([
  "bankBin",
  "existingBankTransactionId",
  "candidateCount",
  "cashFlowSource",
  "currency",
  "reason",
  "missingCount",
  "skippedCount",
  "day",
  "httpStatus",
  "tingeeStatus",
  "tingeeCode",
  "sourceCode",
])

const VALID_ALERT_RPC_OUTCOMES = new Set<RecordTingeeReconcileAlertOutcome>([
  "inserted",
  "updated",
  "already_dismissed",
  "suppressed_by_parked_webhook",
])

function sanitizeAlertToken(value: string | null | undefined, maxLen: number): string | null {
  if (typeof value !== "string") return null
  const cleaned = value.replace(CONTROL_CHARS_RE, "").trim()
  if (cleaned === "") return null
  return [...cleaned].slice(0, maxLen).join("")
}

/**
 * Keeps strictly allowlisted operational scalar fields within PostgreSQL's
 * 4096-byte JSONB limit so raw payloads, credentials, or PII are never written
 * to `give.tingee_reconcile_alerts.details`.
 */
export function sanitizeReconcileAlertDetails(
  details: Record<string, unknown> | null | undefined
): Record<string, string | number | boolean> {
  if (!isPlainRecord(details)) return {}
  const out: Record<string, string | number | boolean> = {}
  for (const [key, value] of Object.entries(details)) {
    if (!ALLOWED_ALERT_DETAIL_KEYS.has(key)) continue
    if (typeof value === "string") {
      const cleaned = sanitizeAlertToken(value, MAX_ALERT_DETAIL_STRING_LEN)
      if (cleaned !== null) out[key] = cleaned
    } else if (typeof value === "number" && Number.isFinite(value)) {
      out[key] = value
    } else if (typeof value === "boolean") {
      out[key] = value
    }
  }
  if (Buffer.byteLength(JSON.stringify(out), "utf8") <= MAX_ALERT_DETAILS_BYTES) {
    return out
  }
  const bounded: Record<string, string | number | boolean> = {}
  for (const [key, value] of Object.entries(out)) {
    const candidate = { ...bounded, [key]: value }
    if (Buffer.byteLength(JSON.stringify(candidate), "utf8") <= MAX_ALERT_DETAILS_BYTES) {
      bounded[key] = value
    }
  }
  return bounded
}

/**
 * Persists a durable Tingee reconciliation staff alert via
 * `give.record_tingee_reconcile_alert` (`service_role` ONLY, DOS/Give#855).
 *
 * Pre-migration safe: returns `{ id: null, outcome: "unavailable" }` on
 * missing table/function codes (`42P01`, `PGRST205`, `42883`, `PGRST202`) so
 * deploys ahead of the DOS.Me migration never crash cron runs.
 */
export async function recordTingeeReconcileAlert(
  db: Db,
  input: RecordTingeeReconcileAlertInput,
  signal?: AbortSignal
): Promise<RecordTingeeReconcileAlertResult> {
  const dedupeRef = sanitizeAlertToken(input.dedupeRef, MAX_ALERT_DEDUPE_REF_LEN)
  if (!dedupeRef) {
    throw new TingeeRpcError("GIVE_ALERT_DEDUPE_REF_INVALID", false)
  }
  const transactionId = sanitizeAlertToken(input.transactionId, MAX_ALERT_TX_ID_LEN)
  const details = sanitizeReconcileAlertDetails(input.details)

  let query = db.rpc("record_tingee_reconcile_alert", {
    p_receiving_account_id: input.receivingAccountId,
    p_tingee_link_id: input.tingeeLinkId ?? null,
    p_alert_code: input.alertCode,
    p_severity: input.severity,
    p_dedupe_ref: dedupeRef,
    p_transaction_id: transactionId,
    p_details: details,
  })
  if (signal) query = query.abortSignal(signal)
  const { data, error } = await query
  if (error) {
    if (typeof error.code === "string" && SCHEMA_UNAVAILABLE_CODES.has(error.code)) {
      return { id: null, outcome: "unavailable" }
    }
    throw toRpcError("record_tingee_reconcile_alert", error)
  }

  const raw = Array.isArray(data) ? (data[0] as unknown) : (data as unknown)
  if (
    !isPlainRecord(raw) ||
    typeof raw.outcome !== "string" ||
    !VALID_ALERT_RPC_OUTCOMES.has(raw.outcome as RecordTingeeReconcileAlertOutcome)
  ) {
    throw new TingeeRpcError("TINGEE_DB_RECORD_RECONCILE_ALERT_MALFORMED", true)
  }

  return {
    id: typeof raw.id === "string" && raw.id.trim() !== "" ? raw.id.trim() : null,
    outcome: raw.outcome as RecordTingeeReconcileAlertOutcome,
  }
}
