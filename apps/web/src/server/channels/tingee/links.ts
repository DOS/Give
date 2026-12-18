import "server-only"

import { randomBytes, timingSafeEqual } from "node:crypto"
import { setTimeout as delay } from "node:timers/promises"

import type { Db } from "@/lib/campaigns"
import { normalizeVnMobilePhone } from "@/lib/tingee-links"
import { InboundError } from "@/server/inbound"

import {
  isTechcombankBin,
  isTingeeAccountTypeAllowedForBank,
  isTingeeLinkableBankBin,
  isVietinBankBin,
  TINGEE_ACB_BIN,
  tingeeBankByBin,
  tingeeBankRequiresOtpToDelete,
  type TingeeLinkMode,
} from "./banks"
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
  findOrganizerTingeeMerchantId,
  findPendingTingeeLinkByNonce,
  findPriorTingeeMerchantIdForOrganizer,
  findTingeeLinkById,
  findTingeeLinksByReceivingAccount,
  isSubMerchantSchemaReady,
  setOrganizerTingeeMerchantId,
  TingeeRpcError,
  unlinkTingeeLink,
  type TingeeLink,
  type TingeeLinkMismatchReason,
  type TingeeLinkWithNonce,
} from "./rpc"

export { normalizeVnMobilePhone }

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
  | "TINGEE_MERCHANT_ID_REQUIRED"
  | "TINGEE_ORGANIZER_NOT_VERIFIED"
  | "TINGEE_ORGANIZER_PHONE_REQUIRED"
  | "TINGEE_MERCHANT_PHONE_EXTERNAL_CONFLICT"
  | "TINGEE_BANK_UNSUPPORTED"
  | "TINGEE_BANK_NOT_ENABLED"
  | "TINGEE_ACCOUNT_TYPE_UNSUPPORTED"
  | "TINGEE_VA_SCHEMA_NOT_READY"
  | "TINGEE_SUB_MERCHANT_SCHEMA_NOT_READY"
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
  /** Organizer user id for reading/persisting `give.organizers.tingee_merchant_id` and reusing prior links across accounts. */
  organizerUserId?: string | null
  /** Organizer identity verification status; required (`true`) before auto-provisioning a new sub-merchant. */
  organizerVerified?: boolean
  /** Optional organizer profile details used when auto-provisioning a per-organizer sub-merchant. */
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
  generatePassword?: () => string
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

function generateSubMerchantPassword(): string {
  return randomBytes(24).toString("base64url")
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

const ZERO_UUID = "00000000-0000-0000-0000-000000000000"

/**
 * Verifies that the connected Supabase database has `DOS/DOS.Me` migration
 * `20270120000000_give_tingee_submerchant_and_va.sql` applied so donors actually
 * receive `tingee_va_account_number` / `tingee_link_mode` from `give.payment_account`.
 * Fails closed (`TINGEE_VA_SCHEMA_NOT_READY`) before creating a VA link if the
 * migration has not landed yet, preventing organizers from activating a VA link
 * while donor VietQR still routes to their real account number.
 */
async function assertVaPaymentAccountSchemaReady(db: Db, signal?: AbortSignal): Promise<void> {
  const base = db
    .rpc("payment_account", { p_campaign_id: ZERO_UUID })
    .select("tingee_va_account_number, tingee_link_mode")
    .limit(1)
  const query = signal ? base.abortSignal(signal) : base
  const { error } = await query
  if (error) {
    throw new TingeeLinkError("TINGEE_VA_SCHEMA_NOT_READY")
  }
}

/**
 * Verifies that `DOS/DOS.Me` migration `20270120000000_give_tingee_submerchant_and_va.sql`
 * (`give.organizers.tingee_merchant_id` + `give.set_organizer_tingee_merchant_id`) is
 * deployed BEFORE calling Tingee `POST /v1/merchant/create`. Fails closed so we never
 * provision an unpersisted, unguarded sub-merchant on a pre-migration database.
 */
async function assertSubMerchantSchemaReady(db: Db, signal?: AbortSignal): Promise<void> {
  const ready = await isSubMerchantSchemaReady(db, signal)
  if (!ready) {
    throw new TingeeLinkError("TINGEE_SUB_MERCHANT_SCHEMA_NOT_READY")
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
  if (
    !bankCap ||
    bankCap.isWallet ||
    isTechcombankBin(bankBin) ||
    isVietinBankBin(bankBin) ||
    !isTingeeLinkableBankBin(bankBin)
  ) {
    throw new TingeeLinkError("TINGEE_BANK_UNSUPPORTED")
  }
  if (!isTingeeBankEnabled(bankBin, config)) {
    throw new TingeeLinkError("TINGEE_BANK_NOT_ENABLED")
  }

  const resolvedAccountType: TingeeAccountType = input.accountType ?? "personal-account"
  if (!isTingeeAccountTypeAllowedForBank(bankBin, resolvedAccountType)) {
    throw new TingeeLinkError("TINGEE_ACCOUNT_TYPE_UNSUPPORTED")
  }

  const accountNumber = normalizeAccountToken(input.accountNumber)
  if (!accountNumber) {
    throw new TingeeLinkError("TINGEE_INVALID_ACCOUNT")
  }

  if (bankCap.linkMode === "va") {
    await assertVaPaymentAccountSchemaReady(db, deps.signal)
  }

  const client = deps.client ?? createTingeeClient(config)
  const existingLinks = await findTingeeLinksByReceivingAccount(db, input.receivingAccountId, deps.signal)

  if (existingLinks.some((link) => link.status === "active")) {
    throw new TingeeLinkError("TINGEE_LINK_ALREADY_ACTIVE")
  }

  // Resolve real numeric Tingee merchantId / shopId (never fall back to API clientId,
  // which would fail TINGEE_MISMATCH_MERCHANT when confirming live payments).
  // Precedence (DOS/Give#862):
  // (1) explicit `input.tingeeMerchantId` or `give.organizers.tingee_merchant_id`
  // (2) prior `tingee_merchant_id` on any `give.tingee_links` row owned by the same organizer
  // (3) auto-provision per-organizer sub-merchant when `autoProvisionSubMerchant` (or `input.provisionSubMerchant === true`)
  // (4) fallback `config.merchantId` ONLY when auto-provisioning is disabled.
  const organizerUserId =
    typeof input.organizerUserId === "string" && input.organizerUserId.trim() !== ""
      ? input.organizerUserId.trim()
      : null

  let numericMerchantId = toOptionalPositiveInt(input.tingeeMerchantId)
  if (numericMerchantId === undefined && organizerUserId) {
    numericMerchantId = toOptionalPositiveInt(await findOrganizerTingeeMerchantId(db, organizerUserId, deps.signal))
  }

  const priorAccountMerchantInt = existingLinks
    .map((l) => toOptionalPositiveInt(l.tingeeMerchantId))
    .find((id): id is number => id !== undefined)
  if (numericMerchantId === undefined) {
    numericMerchantId = priorAccountMerchantInt
  }
  if (numericMerchantId === undefined && organizerUserId) {
    numericMerchantId = toOptionalPositiveInt(
      await findPriorTingeeMerchantIdForOrganizer(db, organizerUserId, deps.signal)
    )
  }

  const shouldAutoProvision = input.provisionSubMerchant ?? config.autoProvisionSubMerchant
  if (numericMerchantId === undefined && shouldAutoProvision) {
    if (!organizerUserId || input.organizerVerified !== true) {
      throw new TingeeLinkError("TINGEE_ORGANIZER_NOT_VERIFIED")
    }
    const normalizedPhone = normalizeVnMobilePhone(input.organizerPhone)
    if (!normalizedPhone) {
      throw new TingeeLinkError("TINGEE_ORGANIZER_PHONE_REQUIRED")
    }
    const organizerName = (input.organizerName ?? "").trim()
    if (organizerName === "") {
      throw new TingeeLinkError("TINGEE_MERCHANT_ID_REQUIRED")
    }

    await assertSubMerchantSchemaReady(db, deps.signal)

    const password = (deps.generatePassword ?? generateSubMerchantPassword)()
    const created = await client.createMerchant(
      {
        name: organizerName,
        phoneNumber: normalizedPhone,
        password,
        email: input.organizerEmail ?? undefined,
      },
      deps.signal
    )
    numericMerchantId = created.merchantId

    // Cross-product adoption guard (DOS/Give#869): Tingee `POST /v1/merchant/create`
    // is idempotent by phone across the entire Master Merchant and returns only
    // `{ merchantId }` (an empty pre-existing sub-merchant with 0 VAs is
    // indistinguishable via API — accepted boundary, DOS/Give#875). Probe
    // `getVaPaging` before persisting `organizers.tingee_merchant_id` so we never
    // adopt a pre-existing external sub-merchant that already has linked bank
    // accounts belonging to another product/account. Transient API errors propagate
    // and fail closed without persisting or opening a bank-link session.
    const existingVa = await client.getVaPaging(
      {
        merchantId: numericMerchantId,
        skipCount: 0,
        maxResultCount: 1,
      },
      deps.signal
    )
    let alreadyPersistedByConcurrentRequest = false
    if (existingVa.totalCount > 0 || existingVa.items.length > 0) {
      // Concurrent double-click race guard (DOS/Give#875): if another request from
      // this same organizer won the race, persisted `created.merchantId`, and linked
      // a bank account before this slower request reached `getVaPaging`, reuse it
      // cleanly and skip the redundant persist write. Otherwise (`null`, different
      // `merchantId`, or transient DB error) fail closed without persisting or
      // opening a bank-link session.
      const recheckedMerchantId = toOptionalPositiveInt(
        await findOrganizerTingeeMerchantId(db, organizerUserId, deps.signal)
      )
      if (recheckedMerchantId !== numericMerchantId) {
        throw new TingeeLinkError("TINGEE_MERCHANT_PHONE_EXTERNAL_CONFLICT")
      }
      alreadyPersistedByConcurrentRequest = true
    }

    // Fail closed on missing RPC (`unavailable` on 42883/PGRST202), cross-organizer
    // collision (`GIVE_TINGEE_MERCHANT_ID_IN_USE`), and transient DB errors before
    // creating any pending link or bank-link session (Tingee `POST /v1/merchant/create`
    // is idempotent by phone, so retries are safe and never bypass the DB uniqueness guard).
    // Concurrent double-click for the same organizer (`GIVE_ORGANIZER_TINGEE_MERCHANT_IMMUTABLE`)
    // re-reads and adopts the winning canonical `tingee_merchant_id` if present.
    if (!alreadyPersistedByConcurrentRequest) {
      try {
        const persisted = await setOrganizerTingeeMerchantId(
          db,
          organizerUserId,
          String(numericMerchantId),
          deps.signal
        )
        if (persisted.outcome === "unavailable") {
          throw new TingeeLinkError("TINGEE_SUB_MERCHANT_SCHEMA_NOT_READY")
        }
      } catch (error) {
        if (error instanceof TingeeRpcError && error.code === "GIVE_ORGANIZER_TINGEE_MERCHANT_IMMUTABLE") {
          const winnerId = toOptionalPositiveInt(await findOrganizerTingeeMerchantId(db, organizerUserId, deps.signal))
          if (winnerId !== undefined) {
            numericMerchantId = winnerId
          } else {
            throw error
          }
        } else {
          throw error
        }
      }
    }
  }

  if (numericMerchantId === undefined && !shouldAutoProvision) {
    numericMerchantId = config.merchantId
  }

  if (numericMerchantId === undefined) {
    throw new TingeeLinkError("TINGEE_MERCHANT_ID_REQUIRED")
  }

  const dbMerchantId = String(numericMerchantId)
  // Couple shopId strictly to the resolved merchantId so a per-organizer
  // sub-merchant never inherits the Master Merchant's or another merchant's shopId.
  const priorShopInt = existingLinks
    .filter((l) => l.tingeeMerchantId === dbMerchantId)
    .map((l) => toOptionalPositiveInt(l.tingeeShopId))
    .find((id): id is number => id !== undefined)
  const fallbackShopId =
    config.merchantId !== undefined && numericMerchantId === config.merchantId ? config.shopId : undefined
  const numericShopId = toOptionalPositiveInt(input.tingeeShopId) ?? priorShopInt ?? fallbackShopId
  const dbShopId = numericShopId !== undefined ? String(numericShopId) : null

  const pendingLinks = existingLinks.filter((link) => link.status === "pending")
  if (pendingLinks.length > 0) {
    if (input.replacePending === false) {
      throw new TingeeLinkError("TINGEE_LINK_ALREADY_PENDING")
    }
    // Reuse a matching pending row's linkId + session_nonce instead of unlinking it so a
    // late bank-link webhook from an earlier tab still activates cleanly and reopening
    // cannot race with an activation already in flight.
    const reusable = pendingLinks.find(
      (pending) =>
        pending.sessionNonce !== null &&
        pending.bankBin === bankBin &&
        pending.accountNumber === accountNumber &&
        pending.tingeeMerchantId === dbMerchantId &&
        (pending.tingeeShopId ?? null) === dbShopId
    )
    if (reusable && reusable.sessionNonce) {
      const session = await client.createBankLinkSession(
        {
          type: "bank-link",
          allowedBanks: [bankCap.code],
          bankName: bankCap.code,
          bankAccountType: resolvedAccountType,
          redirectUrl: toSafeHttpsRedirectUrl(input.redirectUrl),
          metadata: encodeTingeeLinkMetadata(reusable.id, reusable.sessionNonce),
          merchantId: numericMerchantId,
          shopId: numericShopId,
        },
        deps.signal
      )
      return {
        linkId: reusable.id,
        sessionUrl: session.url,
        bankCode: bankCap.code,
        linkMode: bankCap.linkMode,
      }
    }

    for (const pending of pendingLinks) {
      await unlinkTingeeLink(db, pending.id, "replaced_by_new_session", deps.signal)
    }
  }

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
        bankAccountType: resolvedAccountType,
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
    // Roll back the newly created pending row so a transient Tingee API outage never locks out retry.
    await unlinkTingeeLink(db, linkId, "session_creation_failed", deps.signal).catch((rollbackError) => {
      console.error("[tingee] failed to roll back pending link after session creation error", {
        linkId,
        error: rollbackError instanceof Error ? rollbackError.message : "unknown",
      })
    })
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
    merchantId?: number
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
): Promise<{ rows: TingeeVaAccountRecord[]; complete: boolean }> {
  const matched: TingeeVaAccountRecord[] = []
  let skipCount = 0
  let complete = false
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
      complete = true
      break
    }
  }

  return { rows: matched, complete }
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
): Promise<{ kind: "pending"; link: TingeeLink } | { kind: "already_active"; link: TingeeLink }> {
  if (webhook.metadata !== null) {
    const parsedMeta = parseTingeeLinkMetadata(webhook.metadata)
    if (!parsedMeta.sessionNonce) {
      throw new InboundError("TINGEE_LINK_METADATA_INVALID", false)
    }

    const link: TingeeLinkWithNonce | null = parsedMeta.linkId
      ? await findTingeeLinkById(db, parsedMeta.linkId, signal)
      : await findPendingTingeeLinkByNonce(db, parsedMeta.sessionNonce, signal)

    if (!link) {
      throw new InboundError("TINGEE_LINK_NONCE_NOT_FOUND", true)
    }

    if (link.status === "active") {
      const sameAcctNumId =
        webhook.merchantAccountNumberId !== null && link.merchantAccountNumberId === webhook.merchantAccountNumberId
      const sameBankBin = !webhook.bankBin || link.bankBin === webhook.bankBin
      const sameVa = !webhook.vaAccountNumber || link.vaAccountNumber === webhook.vaAccountNumber
      if (sameAcctNumId && sameBankBin && sameVa) {
        return { kind: "already_active", link }
      }
      throw new InboundError("TINGEE_LINK_ALREADY_ACTIVE_MISMATCH", false)
    }

    if (link.status === "unlinked" || link.status === "failed") {
      // Authentic late webhook from an abandoned or cancelled session: mark final so it does not park.
      throw new InboundError("TINGEE_LINK_SESSION_CLOSED", true)
    }

    if (!link.sessionNonce || !timingSafeEqualStrings(link.sessionNonce, parsedMeta.sessionNonce)) {
      throw new InboundError("TINGEE_LINK_NONCE_MISMATCH", false)
    }
    return { kind: "pending", link }
  }

  // Never activate a pending link when metadata/session_nonce is omitted; only allow
  // idempotent replay when an already-active link matches the confirmed merchantAccountNumberId.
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

  throw new InboundError("TINGEE_LINK_METADATA_REQUIRED", false)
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
        useFilter: false,
      },
      signal
    )
    if (stillActive.rows.length > 0) {
      throw new InboundError("TINGEE_LINK_DELETE_NOT_REFLECTED", false)
    }
    if (!stillActive.complete) {
      throw new InboundError("TINGEE_VA_DELETE_INCONCLUSIVE", false)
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

  const expectedMerchantId = toOptionalPositiveInt(link.tingeeMerchantId)
  const expectedShopId = toOptionalPositiveInt(link.tingeeShopId)
  if (
    expectedMerchantId !== undefined &&
    webhook.merchantId !== null &&
    webhook.merchantId !== String(expectedMerchantId)
  ) {
    throw new InboundError("TINGEE_MISMATCH_MERCHANT", false)
  }
  if (expectedShopId !== undefined && webhook.shopId !== null && webhook.shopId !== String(expectedShopId)) {
    throw new InboundError("TINGEE_MISMATCH_SHOP", false)
  }

  const queryBankBin = webhook.bankBin ?? link.bankBin
  const merchantId = expectedMerchantId
  const shopId = expectedShopId

  let matchedResult = await queryMatchingActiveVaRows(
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

  if (matchedResult.rows.length === 0) {
    await sleepFn(retryDelayMs, signal)
    matchedResult = await queryMatchingActiveVaRows(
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

  const matchedRows = matchedResult.rows
  if (matchedRows.length === 0) {
    throw new InboundError("TINGEE_VA_NOT_INDEXED_YET", false)
  }

  const primary = matchedRows[0]
  if (matchedRows.some((row) => !isSameConfirmedBankAccount(primary, row))) {
    throw new InboundError("TINGEE_VA_AMBIGUOUS", false)
  }
  if (
    expectedMerchantId !== undefined &&
    primary.merchantId !== undefined &&
    primary.merchantId !== null &&
    String(primary.merchantId).trim() !== String(expectedMerchantId)
  ) {
    throw new InboundError("TINGEE_MISMATCH_MERCHANT", false)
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

export interface UnlinkOrganizerTingeeResult {
  unlinked: boolean
  providerRevoked: boolean
  requiresBankAppRevocation: boolean
}

export interface UnlinkOrganizerTingeeDeps {
  client?: TingeeClient
  isConfigured?: () => boolean
  loadConfig?: () => TingeeConfig
  signal?: AbortSignal
}

/**
 * Unlinks an organizer's Tingee link cleanly so the receiving account falls
 * back to `statement_import` without altering any recorded transactions.
 *
 * - For banks whose Tingee `POST /v1/delete-va` deletes immediately without a
 *   bank OTP, revokes on Tingee first before updating Give's DB.
 * - For banks that require a bank SMS OTP to delete (e.g. ACB), Give never
 *   triggers unsolicited bank OTPs; Give unlinks locally and drops any future
 *   post-unlink payment webhooks before storing them in `inbound_events`.
 */
export async function unlinkOrganizerTingeeLink(
  db: Db,
  linkId: string,
  reason = "organizer_unlinked",
  deps: UnlinkOrganizerTingeeDeps = {}
): Promise<UnlinkOrganizerTingeeResult> {
  const link = await findTingeeLinkById(db, linkId, deps.signal)
  let providerRevoked = false
  let requiresBankAppRevocation = false

  if (link?.status === "active") {
    if (tingeeBankRequiresOtpToDelete(link.bankBin)) {
      requiresBankAppRevocation = true
    } else {
      const checkConfigured = deps.isConfigured ?? isTingeeConfigured
      const loadCfg = deps.loadConfig ?? loadTingeeConfig
      const client = deps.client ?? (checkConfigured() ? createTingeeClient(loadCfg()) : null)
      if (client) {
        const deleted = await client.deleteVa(
          {
            bankBin: link.bankBin,
            vaAccountNumber: link.vaAccountNumber,
            merchantId: toOptionalPositiveInt(link.tingeeMerchantId),
          },
          deps.signal
        )
        providerRevoked = deleted.deletedImmediately
        requiresBankAppRevocation = !deleted.deletedImmediately
      } else {
        requiresBankAppRevocation = true
      }
    }
  }

  const unlinked = await unlinkTingeeLink(db, linkId, reason, deps.signal)
  return { unlinked, providerRevoked, requiresBankAppRevocation }
}
