import "server-only"

import { randomBytes, timingSafeEqual } from "node:crypto"
import { setTimeout as delay } from "node:timers/promises"

import type { Db } from "@/lib/campaigns"
import { InboundError } from "@/server/inbound"

import { isTechcombankBin, TINGEE_ACB_BIN, tingeeBankByBin, type TingeeLinkMode } from "./banks"
import {
  createTingeeClient,
  MAX_TINGEE_PAGE_SIZE,
  type TingeeAccountType,
  type TingeeClient,
  type TingeeVaAccountRecord,
} from "./client"
import { isTingeeBankEnabled, isTingeeConfigured, loadTingeeConfig, type TingeeConfig } from "./config"
import { normalizeAccountToken, type ParsedTingeeBankLinkWebhook } from "./normalize"
import {
  activateTingeeLink,
  createPendingTingeeLink,
  findActiveTingeeLinkByMerchantAccountNumberId,
  findActiveTingeeLinkForWebhook,
  findPendingTingeeLinkByNonce,
  findPendingTingeeLinkForWebhook,
  findTingeeLinkById,
  findTingeeLinksByReceivingAccount,
  unlinkTingeeLink,
  type TingeeLink,
  type TingeeLinkMismatchReason,
  type TingeeLinkWithNonce,
} from "./rpc"

/**
 * Tingee Bank Link lifecycle service (DOS/Give#25 Phase 2).
 *
 * Security & zero-custody invariants:
 * - Give NEVER sees or touches organizer bank credentials or bank OTPs.
 *   Organizers complete bank authorization directly on Tingee's hosted page.
 * - Every pending link carries a 192-bit cryptographic `session_nonce` embedded
 *   in Tingee's `metadata` field and verified in constant time on webhook return.
 * - A `bank-link` webhook is treated ONLY as a wake-up signal: the service
 *   always confirms the real `bankBin`, `accountNumber`, `accountName`, and
 *   `vaAccountNumber` via Tingee `POST /v1/get-va-paging` before calling `#24`'s
 *   `give.activate_tingee_link` RPC (which enforces holder/account parity and
 *   marks mismatches `'failed'`).
 * - Unlinking falls back cleanly to `statement_import` without disturbing any
 *   recorded transactions or campaign bindings.
 */

export const DEFAULT_BANK_LINK_RETRY_DELAY_MS = 1_200
const MAX_VA_CONFIRM_PAGES = 10
const METADATA_PREFIX = "give:v1:"
const METADATA_FULL_RE = /^give:v1:([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}):([0-9a-f]{32,128})$/i
const BARE_NONCE_RE = /^[0-9a-f]{32,128}$/i

const PROVIDER_FAILED_STATUSES = new Set(["failed", "fail", "cancelled", "canceled", "rejected", "error"])

export type TingeeLinkErrorCode =
  | "TINGEE_NOT_CONFIGURED"
  | "TINGEE_BANK_UNSUPPORTED"
  | "TINGEE_BANK_NOT_ENABLED"
  | "TINGEE_INVALID_ACCOUNT"
  | "TINGEE_LINK_ALREADY_ACTIVE"
  | "TINGEE_LINK_ALREADY_PENDING"

export class TingeeLinkError extends Error {
  constructor(public readonly code: TingeeLinkErrorCode) {
    super(code)
    this.name = "TingeeLinkError"
  }
}

export interface StartTingeeBankLinkInput {
  receivingAccountId: string
  bankBin: string
  accountNumber: string
  accountType?: TingeeAccountType
  /** Optional HTTPS return URL after the organizer finishes Tingee's hosted bank-link flow. */
  redirectUrl?: string
  tingeeMerchantId?: string | number | null
  tingeeShopId?: string | number | null
  /** Optional organizer profile details used only when `provisionSubMerchant` is true. */
  organizerName?: string | null
  organizerPhone?: string | null
  organizerEmail?: string | null
  provisionSubMerchant?: boolean
  /** Replace an existing abandoned `pending` link on this account before creating a new one (default true). */
  replacePending?: boolean
}

export interface StartTingeeBankLinkResult {
  linkId: string
  sessionUrl: string
  bankCode: string
  linkMode: TingeeLinkMode
}

export interface StartTingeeBankLinkDeps {
  client?: TingeeClient
  isConfigured?: () => boolean
  loadConfig?: () => TingeeConfig
  generateNonce?: () => string
  signal?: AbortSignal
}

export type ConfirmTingeeBankLinkOutcome =
  | { outcome: "activated"; linkId: string; receivingAccountId: string }
  | { outcome: "already_active"; linkId: string; receivingAccountId: string }
  | { outcome: "mismatch"; reason: TingeeLinkMismatchReason; linkId: string; receivingAccountId: string }
  | { outcome: "unlinked"; linkId: string; receivingAccountId: string }
  | { outcome: "ignored_unlinked" }
  | { outcome: "provider_failed"; linkId?: string }

export interface ConfirmTingeeBankLinkOptions {
  retryDelayMs?: number
  sleep?: (ms: number, signal: AbortSignal) => Promise<void>
  signal?: AbortSignal
}

export function generateTingeeSessionNonce(): string {
  return randomBytes(24).toString("hex")
}

export function encodeTingeeLinkMetadata(linkId: string, sessionNonce: string): string {
  return `${METADATA_PREFIX}${linkId}:${sessionNonce}`
}

export function parseTingeeLinkMetadata(raw: string | null | undefined): {
  linkId: string | null
  sessionNonce: string | null
} {
  const trimmed = (raw ?? "").trim()
  if (trimmed === "") return { linkId: null, sessionNonce: null }
  const full = METADATA_FULL_RE.exec(trimmed)
  if (full) {
    return { linkId: full[1].toLowerCase(), sessionNonce: full[2] }
  }
  if (BARE_NONCE_RE.test(trimmed)) {
    return { linkId: null, sessionNonce: trimmed }
  }
  return { linkId: null, sessionNonce: null }
}

function timingSafeEqualStrings(a: string, b: string): boolean {
  const bufA = Buffer.from(a, "utf8")
  const bufB = Buffer.from(b, "utf8")
  if (bufA.length !== bufB.length) return false
  return timingSafeEqual(bufA, bufB)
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

function toSafeHttpsRedirectUrl(raw: string | undefined): string | undefined {
  if (!raw || raw.trim() === "") return undefined
  try {
    const parsed = new URL(raw.trim())
    if (parsed.protocol !== "https:" || parsed.username || parsed.password) return undefined
    return parsed.toString()
  } catch {
    return undefined
  }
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

/**
 * Starts a hosted Tingee Bank Link session for an organizer's verified
 * receiving account. Creates a `pending` `give.tingee_links` row with a
 * cryptographic `session_nonce` before calling Tingee's
 * `POST /v1/create-bank-link-session`, and cleans up the pending row if the
 * Tingee API call fails so the organizer is never left stuck.
 */
export async function startTingeeBankLinkSession(
  db: Db,
  input: StartTingeeBankLinkInput,
  deps: StartTingeeBankLinkDeps = {}
): Promise<StartTingeeBankLinkResult> {
  const checkConfigured = deps.isConfigured ?? isTingeeConfigured
  const loadCfg = deps.loadConfig ?? loadTingeeConfig
  if (!deps.client && !checkConfigured()) {
    throw new TingeeLinkError("TINGEE_NOT_CONFIGURED")
  }
  const config = loadCfg()

  const bankBin = input.bankBin.trim()
  const bankCap = tingeeBankByBin(bankBin)
  if (!bankCap || bankCap.isWallet || isTechcombankBin(bankBin)) {
    throw new TingeeLinkError("TINGEE_BANK_UNSUPPORTED")
  }
  if (!isTingeeBankEnabled(bankBin, config)) {
    throw new TingeeLinkError("TINGEE_BANK_NOT_ENABLED")
  }

  const accountNumber = normalizeAccountToken(input.accountNumber)
  if (!accountNumber) {
    throw new TingeeLinkError("TINGEE_INVALID_ACCOUNT")
  }

  const client = deps.client ?? createTingeeClient(config)
  const existingLinks = await findTingeeLinksByReceivingAccount(db, input.receivingAccountId, deps.signal)

  if (existingLinks.some((link) => link.status === "active")) {
    throw new TingeeLinkError("TINGEE_LINK_ALREADY_ACTIVE")
  }

  const pendingLinks = existingLinks.filter((link) => link.status === "pending")
  if (pendingLinks.length > 0) {
    if (input.replacePending === false) {
      throw new TingeeLinkError("TINGEE_LINK_ALREADY_PENDING")
    }
    for (const pending of pendingLinks) {
      await unlinkTingeeLink(db, pending.id, "replaced_by_new_session", deps.signal)
    }
  }

  // Resolve merchantId / shopId (supports both Master Merchant sub-merchants and single-merchant credentials).
  const priorMerchantInt = existingLinks
    .map((l) => toOptionalPositiveInt(l.tingeeMerchantId))
    .find((id): id is number => id !== undefined)
  const priorShopInt = existingLinks
    .map((l) => toOptionalPositiveInt(l.tingeeShopId))
    .find((id): id is number => id !== undefined)

  let numericMerchantId = toOptionalPositiveInt(input.tingeeMerchantId) ?? priorMerchantInt ?? config.merchantId
  if (
    numericMerchantId === undefined &&
    input.provisionSubMerchant === true &&
    input.organizerName &&
    input.organizerName.trim() !== "" &&
    input.organizerPhone &&
    /^0\d{9}$/.test(input.organizerPhone.trim())
  ) {
    const created = await client.createMerchant(
      {
        name: input.organizerName.trim(),
        phoneNumber: input.organizerPhone.trim(),
        email: input.organizerEmail ?? undefined,
      },
      deps.signal
    )
    numericMerchantId = created.merchantId
  }

  const dbMerchantId =
    numericMerchantId !== undefined
      ? String(numericMerchantId)
      : typeof input.tingeeMerchantId === "string" && input.tingeeMerchantId.trim() !== ""
        ? input.tingeeMerchantId.trim()
        : config.clientId

  const numericShopId = toOptionalPositiveInt(input.tingeeShopId) ?? priorShopInt ?? config.shopId
  const dbShopId =
    numericShopId !== undefined
      ? String(numericShopId)
      : typeof input.tingeeShopId === "string" && input.tingeeShopId.trim() !== ""
        ? input.tingeeShopId.trim()
        : null

  const sessionNonce = (deps.generateNonce ?? generateTingeeSessionNonce)()
  const linkId = await createPendingTingeeLink(
    db,
    {
      receivingAccountId: input.receivingAccountId,
      tingeeMerchantId: dbMerchantId,
      tingeeShopId: dbShopId,
      bankBin,
      accountNumber,
      vaAccountNumber: accountNumber,
      linkMode: bankCap.linkMode,
      notifiesDebit: false,
      sessionNonce,
    },
    deps.signal
  )

  try {
    const session = await client.createBankLinkSession(
      {
        type: "bank-link",
        allowedBanks: [bankCap.code],
        bankName: bankCap.code,
        bankAccountType: input.accountType ?? "personal-account",
        redirectUrl: toSafeHttpsRedirectUrl(input.redirectUrl),
        metadata: encodeTingeeLinkMetadata(linkId, sessionNonce),
        merchantId: numericMerchantId,
        shopId: numericShopId,
      },
      deps.signal
    )

    return {
      linkId,
      sessionUrl: session.url,
      bankCode: bankCap.code,
      linkMode: bankCap.linkMode,
    }
  } catch (error) {
    // Roll back the pending row so a transient Tingee API outage never locks out retry.
    await unlinkTingeeLink(db, linkId, "session_creation_failed").catch(() => {})
    throw error
  }
}

function vaRecordMatchesWebhook(
  row: TingeeVaAccountRecord,
  target: {
    bankBin: string
    vaAccountNumber: string | null
    accountNumber: string | null
    merchantAccountNumberId: string | null
    merchantId: number | undefined
  }
): boolean {
  if (row.status.trim().toLowerCase() !== "active") return false
  if (row.bankBin.trim() !== target.bankBin) return false

  if (target.merchantId !== undefined && row.merchantId !== undefined && row.merchantId !== null) {
    if (String(row.merchantId).trim() !== String(target.merchantId)) return false
  }
  if (target.merchantAccountNumberId && row.merchantAccountNumberId !== undefined) {
    if (String(row.merchantAccountNumberId).trim() !== target.merchantAccountNumberId) return false
  }

  const rowVa = normalizeAccountToken(row.vaAccountNumber)
  const rowAcct = normalizeAccountToken(row.accountNumber)

  if (target.vaAccountNumber) {
    if (rowVa !== target.vaAccountNumber && rowAcct !== target.vaAccountNumber) return false
  } else if (target.accountNumber) {
    if (rowAcct !== target.accountNumber && rowVa !== target.accountNumber) return false
  } else {
    return false
  }

  if (target.accountNumber && rowAcct && rowAcct !== target.accountNumber) {
    return false
  }

  return true
}

async function queryMatchingActiveVaRows(
  client: TingeeClient,
  query: {
    merchantId?: number
    shopId?: number
    bankBin: string
    vaAccountNumber: string | null
    accountNumber: string | null
    merchantAccountNumberId: string | null
    useFilter: boolean
  },
  signal: AbortSignal
): Promise<TingeeVaAccountRecord[]> {
  const matched: TingeeVaAccountRecord[] = []
  let skipCount = 0
  const filterValue = query.useFilter ? (query.vaAccountNumber ?? query.accountNumber ?? undefined) : undefined

  for (let page = 0; page < MAX_VA_CONFIRM_PAGES; page += 1) {
    signal.throwIfAborted()
    const paged = await client.getVaPaging(
      {
        merchantId: query.merchantId,
        shopId: query.shopId,
        bankBin: query.bankBin,
        status: "active",
        filter: filterValue,
        skipCount,
        maxResultCount: MAX_TINGEE_PAGE_SIZE,
      },
      signal
    )

    for (const row of paged.items) {
      if (vaRecordMatchesWebhook(row, query)) {
        matched.push(row)
      }
    }

    skipCount += paged.items.length
    if (paged.items.length < MAX_TINGEE_PAGE_SIZE || skipCount >= paged.totalCount) {
      break
    }
  }

  return matched
}

function isSameConfirmedBankAccount(a: TingeeVaAccountRecord, b: TingeeVaAccountRecord): boolean {
  const acctA = normalizeAccountToken(a.accountNumber)
  const acctB = normalizeAccountToken(b.accountNumber)
  const vaA = normalizeAccountToken(a.vaAccountNumber)
  const vaB = normalizeAccountToken(b.vaAccountNumber)
  const nameA = (a.accountName ?? "").trim().toUpperCase()
  const nameB = (b.accountName ?? "").trim().toUpperCase()
  return a.bankBin.trim() === b.bankBin.trim() && acctA === acctB && vaA === vaB && nameA === nameB
}

async function resolveLinkForBankLinkWebhook(
  db: Db,
  webhook: ParsedTingeeBankLinkWebhook,
  signal: AbortSignal
): Promise<
  | { kind: "pending"; link: TingeeLink }
  | { kind: "already_active"; link: TingeeLink }
> {
  if (webhook.metadata !== null) {
    const parsedMeta = parseTingeeLinkMetadata(webhook.metadata)
    if (!parsedMeta.sessionNonce) {
      throw new InboundError("TINGEE_LINK_METADATA_INVALID", false)
    }

    const link: TingeeLinkWithNonce | null = parsedMeta.linkId
      ? await findTingeeLinkById(db, parsedMeta.linkId, signal)
      : await findPendingTingeeLinkByNonce(db, parsedMeta.sessionNonce, signal)

    if (link && link.status === "active") {
      const sameAcctNumId =
        webhook.merchantAccountNumberId !== null && link.merchantAccountNumberId === webhook.merchantAccountNumberId
      const sameVa = !webhook.vaAccountNumber || link.vaAccountNumber === webhook.vaAccountNumber
      if (sameAcctNumId && sameVa) {
        return { kind: "already_active", link }
      }
      throw new InboundError("TINGEE_LINK_ALREADY_ACTIVE_MISMATCH", false)
    }

    if (!link || link.status !== "pending") {
      throw new InboundError("TINGEE_LINK_NONCE_NOT_FOUND", false)
    }
    if (!link.sessionNonce || !timingSafeEqualStrings(link.sessionNonce, parsedMeta.sessionNonce)) {
      throw new InboundError("TINGEE_LINK_NONCE_MISMATCH", false)
    }
    return { kind: "pending", link }
  }

  const pendingLookup = await findPendingTingeeLinkForWebhook(
    db,
    {
      bankBin: webhook.bankBin,
      vaAccountNumber: webhook.vaAccountNumber,
      accountNumber: webhook.accountNumber,
    },
    signal
  )
  if (pendingLookup.kind === "ambiguous") {
    throw new InboundError("TINGEE_LINK_AMBIGUOUS", false)
  }
  if (pendingLookup.kind === "found") {
    return { kind: "pending", link: pendingLookup.link }
  }

  if (webhook.merchantAccountNumberId) {
    const active = await findActiveTingeeLinkByMerchantAccountNumberId(db, webhook.merchantAccountNumberId, signal)
    if (
      active &&
      (!webhook.bankBin || active.bankBin === webhook.bankBin) &&
      (!webhook.vaAccountNumber || active.vaAccountNumber === webhook.vaAccountNumber)
    ) {
      return { kind: "already_active", link: active }
    }
  }

  throw new InboundError("TINGEE_LINK_NOT_FOUND", false)
}

/**
 * Processes a signed `bank-link` or `bank-delete-va` webhook.
 *
 * Caller MUST have already verified `signature_valid === true`. This function
 * NEVER trusts `accountNumber` or `accountName` from the webhook body alone —
 * it always confirms the real account via `POST /v1/get-va-paging` before
 * activating the link via `give.activate_tingee_link`.
 */
export async function confirmTingeeBankLinkWebhook(
  db: Db,
  webhook: ParsedTingeeBankLinkWebhook,
  client: TingeeClient,
  options: ConfirmTingeeBankLinkOptions = {}
): Promise<ConfirmTingeeBankLinkOutcome> {
  const signal = options.signal ?? new AbortController().signal
  const sleepFn = options.sleep ?? defaultSleep
  const retryDelayMs = options.retryDelayMs ?? DEFAULT_BANK_LINK_RETRY_DELAY_MS

  if (webhook.eventType === "bank-delete-va") {
    let activeLink: TingeeLink | null = null
    if (webhook.merchantAccountNumberId) {
      activeLink = await findActiveTingeeLinkByMerchantAccountNumberId(db, webhook.merchantAccountNumberId, signal)
    }
    if (!activeLink) {
      const lookup = await findActiveTingeeLinkForWebhook(
        db,
        {
          bankBin: webhook.bankBin,
          vaAccountNumber: webhook.vaAccountNumber,
          accountNumber: webhook.accountNumber,
        },
        signal
      )
      if (lookup.kind === "ambiguous") {
        throw new InboundError("TINGEE_LINK_AMBIGUOUS", false)
      }
      if (lookup.kind === "found") {
        activeLink = lookup.link
      }
    }
    if (!activeLink) {
      return { outcome: "ignored_unlinked" }
    }

    const stillActive = await queryMatchingActiveVaRows(
      client,
      {
        merchantId: toOptionalPositiveInt(activeLink.tingeeMerchantId),
        shopId: toOptionalPositiveInt(activeLink.tingeeShopId),
        bankBin: activeLink.bankBin,
        vaAccountNumber: activeLink.vaAccountNumber,
        accountNumber: activeLink.accountNumber,
        merchantAccountNumberId: activeLink.merchantAccountNumberId,
        useFilter: true,
      },
      signal
    )
    if (stillActive.length > 0) {
      throw new InboundError("TINGEE_LINK_DELETE_NOT_REFLECTED", false)
    }

    await unlinkTingeeLink(db, activeLink.id, "tingee_webhook_delete_va", signal)
    return {
      outcome: "unlinked",
      linkId: activeLink.id,
      receivingAccountId: activeLink.receivingAccountId,
    }
  }

  if (webhook.status && PROVIDER_FAILED_STATUSES.has(webhook.status)) {
    if (webhook.metadata) {
      const parsedMeta = parseTingeeLinkMetadata(webhook.metadata)
      if (parsedMeta.sessionNonce) {
        const pending = parsedMeta.linkId
          ? await findTingeeLinkById(db, parsedMeta.linkId, signal)
          : await findPendingTingeeLinkByNonce(db, parsedMeta.sessionNonce, signal)
        if (
          pending &&
          pending.status === "pending" &&
          pending.sessionNonce &&
          timingSafeEqualStrings(pending.sessionNonce, parsedMeta.sessionNonce)
        ) {
          await unlinkTingeeLink(db, pending.id, "tingee_bank_link_failed", signal)
          return { outcome: "provider_failed", linkId: pending.id }
        }
      }
    }
    return { outcome: "provider_failed" }
  }

  if (!webhook.merchantAccountNumberId || (!webhook.vaAccountNumber && !webhook.accountNumber)) {
    throw new InboundError("TINGEE_BANK_LINK_PAYLOAD_INVALID", false)
  }

  const resolved = await resolveLinkForBankLinkWebhook(db, webhook, signal)
  if (resolved.kind === "already_active") {
    return {
      outcome: "already_active",
      linkId: resolved.link.id,
      receivingAccountId: resolved.link.receivingAccountId,
    }
  }
  const link = resolved.link

  const queryBankBin = webhook.bankBin ?? link.bankBin
  const merchantId = toOptionalPositiveInt(webhook.merchantId ?? link.tingeeMerchantId)
  const shopId = toOptionalPositiveInt(webhook.shopId ?? link.tingeeShopId)

  let matchedRows = await queryMatchingActiveVaRows(
    client,
    {
      merchantId,
      shopId,
      bankBin: queryBankBin,
      vaAccountNumber: webhook.vaAccountNumber,
      accountNumber: webhook.accountNumber,
      merchantAccountNumberId: webhook.merchantAccountNumberId,
      useFilter: true,
    },
    signal
  )

  if (matchedRows.length === 0) {
    await sleepFn(retryDelayMs, signal)
    matchedRows = await queryMatchingActiveVaRows(
      client,
      {
        merchantId,
        shopId,
        bankBin: queryBankBin,
        vaAccountNumber: webhook.vaAccountNumber,
        accountNumber: webhook.accountNumber,
        merchantAccountNumberId: webhook.merchantAccountNumberId,
        useFilter: false,
      },
      signal
    )
  }

  if (matchedRows.length === 0) {
    throw new InboundError("TINGEE_VA_NOT_INDEXED_YET", false)
  }

  const primary = matchedRows[0]
  if (matchedRows.some((row) => !isSameConfirmedBankAccount(primary, row))) {
    throw new InboundError("TINGEE_VA_AMBIGUOUS", false)
  }

  const verifiedAccountName = (primary.accountName ?? "").trim()
  if (verifiedAccountName === "") {
    throw new InboundError("TINGEE_VA_MISSING_ACCOUNT_NAME", false)
  }

  const hasAcbDebit =
    primary.bankBin.trim() === TINGEE_ACB_BIN &&
    matchedRows.some((row) => (row.transactionType ?? "").trim().toLowerCase() === "debit")

  const activation = await activateTingeeLink(
    db,
    {
      linkId: link.id,
      merchantAccountNumberId: webhook.merchantAccountNumberId,
      verifiedBankBin: primary.bankBin.trim(),
      verifiedAccountNumber: primary.accountNumber.trim(),
      verifiedAccountName,
      vaAccountNumber: primary.vaAccountNumber.trim(),
      notifiesDebit: hasAcbDebit ? true : null,
    },
    signal
  )

  if (activation.outcome === "mismatch") {
    return {
      outcome: "mismatch",
      reason: activation.reason,
      linkId: activation.linkId,
      receivingAccountId: activation.receivingAccountId,
    }
  }

  return {
    outcome: activation.alreadyActive ? "already_active" : "activated",
    linkId: activation.linkId,
    receivingAccountId: activation.receivingAccountId,
  }
}

/**
 * Unlinks an organizer's Tingee link cleanly so the receiving account falls
 * back to `statement_import` without altering any recorded transactions.
 */
export async function unlinkOrganizerTingeeLink(
  db: Db,
  linkId: string,
  reason = "organizer_unlinked",
  signal?: AbortSignal
): Promise<boolean> {
  return unlinkTingeeLink(db, linkId, reason, signal)
}
