import { describe, expect, it, vi } from "vitest"

import type { Db } from "@/lib/campaigns"
import { InboundError } from "@/server/inbound"
import { fakeDb, op, type Call, type Handler } from "@/test/fake-db"

import { TINGEE_ACB_BIN, TINGEE_TECHCOMBANK_BIN, TINGEE_VIETINBANK_BIN } from "./banks"
import { TingeeApiError, type TingeeClient, type TingeeVaAccountRecord } from "./client"
import type { TingeeConfig } from "./config"
import {
  confirmTingeeBankLinkWebhook,
  encodeTingeeLinkMetadata,
  normalizeVnMobilePhone,
  parseTingeeLinkMetadata,
  startTingeeBankLinkSession,
  TingeeLinkError,
  unlinkOrganizerTingeeLink,
} from "./links"
import { parseTingeeBankLinkWebhook } from "./normalize"
import { TingeeRpcError } from "./rpc"

const ACCOUNT_ID = "22222222-2222-4222-8222-222222222222"
const OTHER_ACCOUNT_ID = "22222222-2222-4222-8222-222222222299"
const ORGANIZER_USER_ID = "11111111-1111-4111-8111-111111111111"
const LINK_ID = "33333333-3333-4333-8333-333333333333"
const OLD_PENDING_ID = "33333333-3333-4333-8333-333333333399"
const NONCE = "a1b2c3d4e5f60718293a4b5c6d7e8f90a1b2c3d4e5f60718"

const CONFIG: TingeeConfig = {
  apiBaseUrl: "https://open-api.tingee.vn",
  clientId: "tingee-client-01",
  secretToken: "tingee-secret-0123456789abcdef",
  webhookSecret: "tingee-secret-0123456789abcdef",
  webhookVerifySecret: "tingee-secret-0123456789abcdef",
  webhookMaxBodyBytes: 65536,
  enabledBankBins: new Set([TINGEE_ACB_BIN]),
  merchantId: 1042,
  shopId: 88,
  autoProvisionSubMerchant: false,
}

function makeMockClient(overrides: Partial<TingeeClient> = {}): TingeeClient {
  return {
    getTransactionsPaging: vi.fn(),
    getVaPaging: vi.fn().mockResolvedValue({ totalCount: 0, items: [] }),
    createDebit: vi.fn(),
    createMerchant: vi.fn(),
    createBankLinkSession: vi.fn(),
    deleteVa: vi.fn(),
    ...overrides,
  }
}

function makePendingRow(overrides: Record<string, unknown> = {}) {
  return {
    id: LINK_ID,
    receiving_account_id: ACCOUNT_ID,
    tingee_merchant_id: "1042",
    tingee_shop_id: "88",
    merchant_account_number_id: null,
    bank_bin: TINGEE_ACB_BIN,
    account_number: "16888899",
    va_account_number: "16888899",
    link_mode: "real_account",
    notifies_debit: false,
    status: "pending",
    session_nonce: NONCE,
    ...overrides,
  }
}

function makeVaRecord(overrides: Partial<TingeeVaAccountRecord> = {}): TingeeVaAccountRecord {
  return {
    id: 501,
    merchantAccountNumberId: 501,
    merchantId: 1042,
    shopId: 88,
    bankBin: TINGEE_ACB_BIN,
    accountNumber: "16888899",
    accountName: "NGUYEN THI DAO",
    vaAccountNumber: "16888899",
    status: "active",
    transactionType: "credit",
    ...overrides,
  }
}

describe("Tingee bank-link metadata helpers", () => {
  it("encodes and parses linkId + sessionNonce cleanly and rejects malformed strings", () => {
    const encoded = encodeTingeeLinkMetadata(LINK_ID, NONCE)
    expect(encoded).toBe(`give:v1:${LINK_ID}:${NONCE}`)
    expect(parseTingeeLinkMetadata(encoded)).toEqual({ linkId: LINK_ID, sessionNonce: NONCE })
    expect(parseTingeeLinkMetadata(NONCE)).toEqual({ linkId: null, sessionNonce: NONCE })
    expect(parseTingeeLinkMetadata("invalid-meta")).toEqual({ linkId: null, sessionNonce: null })
    expect(parseTingeeLinkMetadata("")).toEqual({ linkId: null, sessionNonce: null })
  })
})

describe("startTingeeBankLinkSession", () => {
  it("creates a pending link with a cryptographic nonce and calls Tingee createBankLinkSession", async () => {
    const calls: Call[] = []
    const db = fakeDb((call) => {
      if (call.target === "tingee_links") return { data: [] }
      if (call.target === "rpc:create_pending_tingee_link") return { data: LINK_ID }
      return { data: null }
    }, calls) as unknown as Db

    const createBankLinkSession = vi.fn().mockResolvedValueOnce({
      url: "https://uat-bank-link.tingee.vn?token=session-tok&s=sig",
    })
    const client = makeMockClient({ createBankLinkSession })

    const res = await startTingeeBankLinkSession(
      db,
      {
        receivingAccountId: ACCOUNT_ID,
        bankBin: TINGEE_ACB_BIN,
        accountNumber: "1688 8899",
        accountType: "personal-account",
        redirectUrl: "https://give.vn/quan-ly/tai-khoan?tingee=returned",
      },
      {
        client,
        loadConfig: () => CONFIG,
        generateNonce: () => NONCE,
      }
    )

    expect(res).toEqual({
      linkId: LINK_ID,
      sessionUrl: "https://uat-bank-link.tingee.vn?token=session-tok&s=sig",
      bankCode: "ACB",
      linkMode: "real_account",
    })

    const createRpc = calls.find((c) => c.target === "rpc:create_pending_tingee_link")
    expect(op(createRpc, "args")?.[0]).toEqual({
      p_receiving_account_id: ACCOUNT_ID,
      p_tingee_merchant_id: "1042",
      p_tingee_shop_id: "88",
      p_bank_bin: TINGEE_ACB_BIN,
      p_account_number: "16888899",
      p_va_account_number: "16888899",
      p_link_mode: "real_account",
      p_notifies_debit: false,
      p_session_nonce: NONCE,
    })

    expect(createBankLinkSession).toHaveBeenCalledWith(
      {
        type: "bank-link",
        allowedBanks: ["ACB"],
        bankName: "ACB",
        bankAccountType: "personal-account",
        redirectUrl: "https://give.vn/quan-ly/tai-khoan?tingee=returned",
        metadata: `give:v1:${LINK_ID}:${NONCE}`,
        merchantId: 1042,
        shopId: 88,
      },
      undefined
    )
  })

  it("rolls back the pending link via unlink_tingee_link if Tingee session creation fails", async () => {
    const calls: Call[] = []
    const db = fakeDb((call) => {
      if (call.target === "tingee_links") return { data: [] }
      if (call.target === "rpc:create_pending_tingee_link") return { data: LINK_ID }
      if (call.target === "rpc:unlink_tingee_link") return { data: true }
      return { data: null }
    }, calls) as unknown as Db

    const client = makeMockClient({
      createBankLinkSession: vi.fn().mockRejectedValueOnce(new Error("tingee down")),
    })

    await expect(
      startTingeeBankLinkSession(
        db,
        { receivingAccountId: ACCOUNT_ID, bankBin: TINGEE_ACB_BIN, accountNumber: "16888899" },
        { client, loadConfig: () => CONFIG, generateNonce: () => NONCE }
      )
    ).rejects.toThrow("tingee down")

    const unlinkRpc = calls.find((c) => c.target === "rpc:unlink_tingee_link")
    expect(op(unlinkRpc, "args")?.[0]).toEqual({
      p_link_id: LINK_ID,
      p_reason: "session_creation_failed",
    })
  })

  it("reuses a matching pending link without unlinking it, refuses active/VA-only/missing-merchant/unsupported banks", async () => {
    const calls: Call[] = []
    const db = fakeDb((call) => {
      if (call.target === "tingee_links") return { data: [makePendingRow({ id: OLD_PENDING_ID })] }
      if (call.target === "rpc:unlink_tingee_link") return { data: true }
      if (call.target === "rpc:create_pending_tingee_link") return { data: LINK_ID }
      return { data: null }
    }, calls) as unknown as Db

    const createBankLinkSession = vi.fn().mockResolvedValue({ url: "https://bank-link.tingee.vn?token=retry" })
    const client = makeMockClient({ createBankLinkSession })

    const retried = await startTingeeBankLinkSession(
      db,
      {
        receivingAccountId: ACCOUNT_ID,
        bankBin: TINGEE_ACB_BIN,
        accountNumber: "16888899",
        accountType: "business-account",
      },
      { client, loadConfig: () => CONFIG, generateNonce: () => "f".repeat(48) }
    )
    expect(retried.linkId).toBe(OLD_PENDING_ID)
    expect(calls.find((c) => c.target === "rpc:unlink_tingee_link")).toBeUndefined()
    expect(calls.find((c) => c.target === "rpc:create_pending_tingee_link")).toBeUndefined()
    expect(createBankLinkSession).toHaveBeenCalledWith(
      expect.objectContaining({
        bankAccountType: "business-account",
        metadata: `give:v1:${OLD_PENDING_ID}:${NONCE}`,
      }),
      undefined
    )

    // Refuses onboarding when no numeric Tingee merchantId is configured (never falls back to clientId)
    const emptyDb = fakeDb((call) => {
      if (call.target === "tingee_links") return { data: [] }
      return { data: null }
    }) as unknown as Db
    await expect(
      startTingeeBankLinkSession(
        emptyDb,
        { receivingAccountId: ACCOUNT_ID, bankBin: TINGEE_ACB_BIN, accountNumber: "16888899" },
        { client, loadConfig: () => ({ ...CONFIG, merchantId: undefined, shopId: undefined }) }
      )
    ).rejects.toMatchObject({ code: "TINGEE_MERCHANT_ID_REQUIRED" })

    // Pre-migration DB guard: VA-mode banks fail closed with TINGEE_VA_SCHEMA_NOT_READY when
    // `give.payment_account` has not yet been migrated to return `tingee_va_account_number` / `tingee_link_mode`.
    for (const code of ["42703", "PGRST204"]) {
      const unmigratedDb = fakeDb((call) => {
        if (call.target === "rpc:payment_account") {
          return { error: { code, message: "column payment_account.tingee_va_account_number does not exist" } }
        }
        return { data: [] }
      }) as unknown as Db
      const unmigratedClient = makeMockClient()
      await expect(
        startTingeeBankLinkSession(
          unmigratedDb,
          { receivingAccountId: ACCOUNT_ID, bankBin: "970422", accountNumber: "16888899" },
          {
            client: unmigratedClient,
            loadConfig: () => ({ ...CONFIG, enabledBankBins: new Set([TINGEE_ACB_BIN, "970422"]) }),
          }
        )
      ).rejects.toMatchObject({ code: "TINGEE_VA_SCHEMA_NOT_READY" })
      expect(unmigratedClient.createBankLinkSession).not.toHaveBeenCalled()
    }

    // Allows enabled Tier 2 VA banks (e.g. MBBank 970422) and returns linkMode: "va"
    const vaDb = fakeDb((call) => {
      if (call.target === "tingee_links") return { data: [] }
      if (call.target === "rpc:create_pending_tingee_link") return { data: LINK_ID }
      return { data: null }
    }) as unknown as Db
    const vaClient = makeMockClient({
      createBankLinkSession: vi.fn().mockResolvedValue({ url: "https://bank-link.tingee.vn?token=mb-va" }),
    })
    const mbStarted = await startTingeeBankLinkSession(
      vaDb,
      { receivingAccountId: ACCOUNT_ID, bankBin: "970422", accountNumber: "16888899", accountType: "business-account" },
      { client: vaClient, loadConfig: () => ({ ...CONFIG, enabledBankBins: new Set([TINGEE_ACB_BIN, "970422"]) }) }
    )
    expect(mbStarted).toMatchObject({
      linkId: LINK_ID,
      bankCode: "MB",
      linkMode: "va",
      sessionUrl: "https://bank-link.tingee.vn?token=mb-va",
    })

    // Per-bank account-type guard: Vietcombank (970436) and VPBank (970432) allow personal-account only
    const restrictedConfig = () => ({
      ...CONFIG,
      enabledBankBins: new Set([TINGEE_ACB_BIN, "970436", "970432"]),
    })
    for (const restrictedBin of ["970436", "970432"]) {
      for (const blockedType of ["business-account", "business-household-account"] as const) {
        await expect(
          startTingeeBankLinkSession(
            vaDb,
            {
              receivingAccountId: ACCOUNT_ID,
              bankBin: restrictedBin,
              accountNumber: "0011012345678",
              accountType: blockedType,
            },
            { client: vaClient, loadConfig: restrictedConfig }
          )
        ).rejects.toMatchObject({ code: "TINGEE_ACCOUNT_TYPE_UNSUPPORTED" })
      }
      const personalOk = await startTingeeBankLinkSession(
        vaDb,
        {
          receivingAccountId: ACCOUNT_ID,
          bankBin: restrictedBin,
          accountNumber: "0011012345678",
          accountType: "personal-account",
        },
        { client: vaClient, loadConfig: restrictedConfig }
      )
      expect(personalOk.linkMode).toBe("va")
    }

    // Active link refuses new session
    const activeDb = fakeDb((call) => {
      if (call.target === "tingee_links") return { data: [makePendingRow({ status: "active" })] }
      return { data: null }
    }) as unknown as Db
    await expect(
      startTingeeBankLinkSession(
        activeDb,
        { receivingAccountId: ACCOUNT_ID, bankBin: TINGEE_ACB_BIN, accountNumber: "16888899" },
        { client, loadConfig: () => CONFIG }
      )
    ).rejects.toMatchObject({ code: "TINGEE_LINK_ALREADY_ACTIVE" })

    // Techcombank stays on statement_import
    await expect(
      startTingeeBankLinkSession(
        activeDb,
        { receivingAccountId: ACCOUNT_ID, bankBin: TINGEE_TECHCOMBANK_BIN, accountNumber: "190312345678" },
        { client, loadConfig: () => CONFIG }
      )
    ).rejects.toBeInstanceOf(TingeeLinkError)
    await expect(
      startTingeeBankLinkSession(
        activeDb,
        { receivingAccountId: ACCOUNT_ID, bankBin: TINGEE_TECHCOMBANK_BIN, accountNumber: "190312345678" },
        { client, loadConfig: () => CONFIG }
      )
    ).rejects.toMatchObject({ code: "TINGEE_BANK_UNSUPPORTED" })

    // VietinBank (970415) is explicitly excluded until Dynamic QR / billId matching exists
    await expect(
      startTingeeBankLinkSession(
        activeDb,
        { receivingAccountId: ACCOUNT_ID, bankBin: TINGEE_VIETINBANK_BIN, accountNumber: "101012345678" },
        { client, loadConfig: () => ({ ...CONFIG, enabledBankBins: new Set([TINGEE_ACB_BIN, TINGEE_VIETINBANK_BIN]) }) }
      )
    ).rejects.toMatchObject({ code: "TINGEE_BANK_UNSUPPORTED" })

    // Linkable bank not yet enabled in TINGEE_ENABLED_BANKS is refused cleanly
    await expect(
      startTingeeBankLinkSession(
        activeDb,
        { receivingAccountId: ACCOUNT_ID, bankBin: "970423", accountNumber: "101012345678" },
        { client, loadConfig: () => CONFIG }
      )
    ).rejects.toMatchObject({ code: "TINGEE_BANK_NOT_ENABLED" })
  })

  it("provisions a sub-merchant via createMerchant with a strong random password when auto-provisioning is enabled", async () => {
    const calls: Call[] = []
    const db = fakeDb((call) => {
      if (call.target === "organizers") return { data: { tingee_merchant_id: null } }
      if (call.target === "receiving_accounts") return { data: [{ id: ACCOUNT_ID }] }
      if (call.target === "tingee_links") return { data: [] }
      if (call.target === "rpc:set_organizer_tingee_merchant_id") return { data: null }
      if (call.target === "rpc:create_pending_tingee_link") return { data: LINK_ID }
      return { data: null }
    }, calls) as unknown as Db

    const createMerchant = vi.fn().mockResolvedValueOnce({ merchantId: 7788 })
    const getVaPaging = vi.fn().mockResolvedValueOnce({ totalCount: 0, items: [] })
    const createBankLinkSession = vi.fn().mockResolvedValueOnce({
      url: "https://bank-link.tingee.vn?token=sub",
    })
    const client = makeMockClient({ createMerchant, getVaPaging, createBankLinkSession })
    const configAutoProvision: TingeeConfig = {
      ...CONFIG,
      merchantId: undefined,
      shopId: undefined,
      autoProvisionSubMerchant: true,
    }

    await startTingeeBankLinkSession(
      db,
      {
        receivingAccountId: ACCOUNT_ID,
        bankBin: TINGEE_ACB_BIN,
        accountNumber: "16888899",
        organizerUserId: ORGANIZER_USER_ID,
        organizerVerified: true,
        organizerName: "Quỹ Minh Bạch",
        organizerPhone: "+84 901-234.567",
        organizerEmail: "quy@example.vn",
      },
      { client, loadConfig: () => configAutoProvision, generateNonce: () => NONCE }
    )

    expect(createMerchant).toHaveBeenCalledTimes(1)
    expect(getVaPaging).toHaveBeenCalledWith({ merchantId: 7788, skipCount: 0, maxResultCount: 1 }, undefined)
    const [merchantArg] = createMerchant.mock.calls[0]
    expect(merchantArg).toMatchObject({
      name: "Quỹ Minh Bạch",
      phoneNumber: "0901234567",
      email: "quy@example.vn",
    })
    // Strong random base64url password (24 random bytes -> 32 base64url chars) is always generated.
    expect(typeof merchantArg.password).toBe("string")
    expect(merchantArg.password).toMatch(/^[A-Za-z0-9_-]{32}$/)

    const persistRpc = calls.find((c) => c.target === "rpc:set_organizer_tingee_merchant_id")
    expect(op(persistRpc, "args")?.[0]).toEqual({
      p_user_id: ORGANIZER_USER_ID,
      p_tingee_merchant_id: "7788",
    })
    const createRpc = calls.find((c) => c.target === "rpc:create_pending_tingee_link")
    expect(op(createRpc, "args")?.[0]).toMatchObject({
      p_tingee_merchant_id: "7788",
    })
  })

  it("normalizes Vietnam mobile phones and rejects invalid or foreign numbers", () => {
    expect(normalizeVnMobilePhone("0901234567")).toBe("0901234567")
    expect(normalizeVnMobilePhone("+84 901 234 567")).toBe("0901234567")
    expect(normalizeVnMobilePhone("84-901.234.567")).toBe("0901234567")
    expect(normalizeVnMobilePhone("(+84) 912-345-678")).toBe("0912345678")
    expect(normalizeVnMobilePhone("+840901234567")).toBeNull()
    expect(normalizeVnMobilePhone("84090123456")).toBeNull()
    expect(normalizeVnMobilePhone("090123456")).toBeNull()
    expect(normalizeVnMobilePhone("+1 415 555 0199")).toBeNull()
    expect(normalizeVnMobilePhone("   ")).toBeNull()
    expect(normalizeVnMobilePhone(null)).toBeNull()
  })

  it("follows merchantId precedence: organizer column > cross-account prior tingee_links > auto-provision (never config.merchantId when auto-provisioning)", async () => {
    // (1) Reuses give.organizers.tingee_merchant_id without calling createMerchant.
    const createMerchant = vi.fn()
    const createBankLinkSession = vi.fn().mockResolvedValue({
      url: "https://bank-link.tingee.vn?token=reused",
    })
    const client = makeMockClient({ createMerchant, createBankLinkSession })
    const configAutoWithFallback: TingeeConfig = {
      ...CONFIG,
      merchantId: 1042,
      autoProvisionSubMerchant: true,
    }

    const orgColCalls: Call[] = []
    const orgColDb = fakeDb((call) => {
      if (call.target === "organizers") return { data: { tingee_merchant_id: "5501" } }
      if (call.target === "tingee_links") return { data: [] }
      if (call.target === "rpc:create_pending_tingee_link") return { data: LINK_ID }
      return { data: null }
    }, orgColCalls) as unknown as Db

    await startTingeeBankLinkSession(
      orgColDb,
      {
        receivingAccountId: ACCOUNT_ID,
        bankBin: TINGEE_ACB_BIN,
        accountNumber: "16888899",
        organizerUserId: ORGANIZER_USER_ID,
        organizerVerified: true,
        organizerName: "Quỹ Minh Bạch",
        organizerPhone: null,
      },
      { client, loadConfig: () => configAutoWithFallback, generateNonce: () => NONCE }
    )
    expect(createMerchant).not.toHaveBeenCalled()
    expect(
      op(
        orgColCalls.find((c) => c.target === "rpc:create_pending_tingee_link"),
        "args"
      )?.[0]
    ).toMatchObject({
      p_tingee_merchant_id: "5501",
    })

    // (2) Pre-migration fallback: 42703 on organizers.tingee_merchant_id falls back to prior tingee_links on another account of the same organizer.
    const crossAcctCalls: Call[] = []
    const crossAcctDb = fakeDb((call) => {
      if (call.target === "organizers") {
        return { data: null, error: { code: "42703", message: "column organizers.tingee_merchant_id does not exist" } }
      }
      if (call.target === "receiving_accounts") {
        return { data: [{ id: ACCOUNT_ID }, { id: OTHER_ACCOUNT_ID }] }
      }
      if (call.target === "tingee_links") {
        // Current account has no links, but OTHER_ACCOUNT_ID has a prior link with merchant 6602.
        const isInQuery = call.ops.some(([name]) => name === "in")
        return { data: isInQuery ? [{ tingee_merchant_id: "6602", status: "unlinked" }] : [] }
      }
      if (call.target === "rpc:create_pending_tingee_link") return { data: LINK_ID }
      return { data: null }
    }, crossAcctCalls) as unknown as Db

    await startTingeeBankLinkSession(
      crossAcctDb,
      {
        receivingAccountId: ACCOUNT_ID,
        bankBin: TINGEE_ACB_BIN,
        accountNumber: "16888899",
        organizerUserId: ORGANIZER_USER_ID,
        organizerVerified: true,
        organizerName: "Quỹ Minh Bạch",
        organizerPhone: null,
      },
      { client, loadConfig: () => configAutoWithFallback, generateNonce: () => NONCE }
    )
    expect(createMerchant).not.toHaveBeenCalled()
    expect(
      op(
        crossAcctCalls.find((c) => c.target === "rpc:create_pending_tingee_link"),
        "args"
      )?.[0]
    ).toMatchObject({
      p_tingee_merchant_id: "6602",
    })

    // (3) When autoProvisionSubMerchant is true and phone is missing/invalid, throws TINGEE_ORGANIZER_PHONE_REQUIRED instead of falling back to config.merchantId.
    const noPhoneDb = fakeDb((call) => {
      if (call.target === "organizers") return { data: { tingee_merchant_id: null } }
      if (call.target === "receiving_accounts") return { data: [{ id: ACCOUNT_ID }] }
      if (call.target === "tingee_links") return { data: [] }
      return { data: null }
    }) as unknown as Db

    await expect(
      startTingeeBankLinkSession(
        noPhoneDb,
        {
          receivingAccountId: ACCOUNT_ID,
          bankBin: TINGEE_ACB_BIN,
          accountNumber: "16888899",
          organizerUserId: ORGANIZER_USER_ID,
          organizerVerified: true,
          organizerName: "Quỹ Minh Bạch",
          organizerPhone: "not-a-phone",
        },
        { client, loadConfig: () => configAutoWithFallback, generateNonce: () => NONCE }
      )
    ).rejects.toMatchObject({ code: "TINGEE_ORGANIZER_PHONE_REQUIRED" })

    // Unverified organizer is refused before calling createMerchant.
    await expect(
      startTingeeBankLinkSession(
        noPhoneDb,
        {
          receivingAccountId: ACCOUNT_ID,
          bankBin: TINGEE_ACB_BIN,
          accountNumber: "16888899",
          organizerUserId: ORGANIZER_USER_ID,
          organizerVerified: false,
          organizerName: "Quỹ Minh Bạch",
          organizerPhone: "0901234567",
        },
        { client, loadConfig: () => configAutoWithFallback, generateNonce: () => NONCE }
      )
    ).rejects.toMatchObject({ code: "TINGEE_ORGANIZER_NOT_VERIFIED" })
    expect(createMerchant).not.toHaveBeenCalled()
  })

  it("fails closed before createMerchant on missing sub-merchant schema, after createMerchant on missing persist RPC (42883/PGRST202), and on GIVE_TINGEE_MERCHANT_ID_IN_USE", async () => {
    const configAuto: TingeeConfig = {
      ...CONFIG,
      merchantId: undefined,
      autoProvisionSubMerchant: true,
    }

    // (a) Pre-call schema probe: missing column/table fails closed BEFORE calling client.createMerchant.
    for (const schemaCode of ["42703", "PGRST204", "42P01", "PGRST205"]) {
      const calls: Call[] = []
      const createMerchant = vi.fn()
      const createBankLinkSession = vi.fn()
      const client = makeMockClient({ createMerchant, createBankLinkSession })
      const preMigSchemaDb = fakeDb((call) => {
        if (call.target === "organizers") {
          const isLimitProbe = call.ops.some(([name]) => name === "limit")
          if (isLimitProbe || schemaCode === "42703" || schemaCode === "PGRST204") {
            return { data: null, error: { code: schemaCode, message: "organizers.tingee_merchant_id not ready" } }
          }
          return { data: { tingee_merchant_id: null } }
        }
        if (call.target === "receiving_accounts") return { data: [{ id: ACCOUNT_ID }] }
        if (call.target === "tingee_links") return { data: [] }
        return { data: null }
      }, calls) as unknown as Db

      await expect(
        startTingeeBankLinkSession(
          preMigSchemaDb,
          {
            receivingAccountId: ACCOUNT_ID,
            bankBin: TINGEE_ACB_BIN,
            accountNumber: "16888899",
            organizerUserId: ORGANIZER_USER_ID,
            organizerVerified: true,
            organizerName: "Quỹ Minh Bạch",
            organizerPhone: "0901234567",
          },
          { client, loadConfig: () => configAuto, generateNonce: () => NONCE }
        )
      ).rejects.toMatchObject({ code: "TINGEE_SUB_MERCHANT_SCHEMA_NOT_READY" })
      expect(createMerchant).not.toHaveBeenCalled()
      expect(calls.some((c) => c.target === "rpc:set_organizer_tingee_merchant_id")).toBe(false)
      expect(calls.some((c) => c.target === "rpc:create_pending_tingee_link")).toBe(false)
      expect(createBankLinkSession).not.toHaveBeenCalled()
    }

    // (b) Post-call defense-in-depth: if persist RPC is missing (42883/PGRST202), fail closed BEFORE creating pending link or bank-link session.
    for (const missingCode of ["42883", "PGRST202"]) {
      const calls: Call[] = []
      const createMerchant = vi.fn().mockResolvedValueOnce({ merchantId: 8899 })
      const createBankLinkSession = vi.fn()
      const client = makeMockClient({ createMerchant, createBankLinkSession })
      const preMigRpcDb = fakeDb((call) => {
        if (call.target === "organizers") return { data: { tingee_merchant_id: null } }
        if (call.target === "receiving_accounts") return { data: [{ id: ACCOUNT_ID }] }
        if (call.target === "tingee_links") return { data: [] }
        if (call.target === "rpc:set_organizer_tingee_merchant_id") {
          return { data: null, error: { code: missingCode, message: "function not found" } }
        }
        if (call.target === "rpc:create_pending_tingee_link") return { data: LINK_ID }
        return { data: null }
      }, calls) as unknown as Db

      await expect(
        startTingeeBankLinkSession(
          preMigRpcDb,
          {
            receivingAccountId: ACCOUNT_ID,
            bankBin: TINGEE_ACB_BIN,
            accountNumber: "16888899",
            organizerUserId: ORGANIZER_USER_ID,
            organizerVerified: true,
            organizerName: "Quỹ Minh Bạch",
            organizerPhone: "0901234567",
          },
          { client, loadConfig: () => configAuto, generateNonce: () => NONCE }
        )
      ).rejects.toMatchObject({ code: "TINGEE_SUB_MERCHANT_SCHEMA_NOT_READY" })
      expect(createMerchant).toHaveBeenCalledTimes(1)
      expect(calls.some((c) => c.target === "rpc:create_pending_tingee_link")).toBe(false)
      expect(createBankLinkSession).not.toHaveBeenCalled()
    }

    // Cross-organizer collision MUST fail closed BEFORE creating a pending link or bank-link session.
    const collisionCalls: Call[] = []
    const createMerchantCollision = vi.fn().mockResolvedValueOnce({ merchantId: 9001 })
    const createBankLinkCollision = vi.fn()
    const collisionClient = makeMockClient({
      createMerchant: createMerchantCollision,
      createBankLinkSession: createBankLinkCollision,
    })
    const collisionDb = fakeDb((call) => {
      if (call.target === "organizers") return { data: { tingee_merchant_id: null } }
      if (call.target === "receiving_accounts") return { data: [{ id: ACCOUNT_ID }] }
      if (call.target === "tingee_links") return { data: [] }
      if (call.target === "rpc:set_organizer_tingee_merchant_id") {
        return {
          data: null,
          error: { code: "23505", message: "GIVE_TINGEE_MERCHANT_ID_IN_USE: merchant already assigned" },
        }
      }
      return { data: null }
    }, collisionCalls) as unknown as Db

    await expect(
      startTingeeBankLinkSession(
        collisionDb,
        {
          receivingAccountId: ACCOUNT_ID,
          bankBin: TINGEE_ACB_BIN,
          accountNumber: "16888899",
          organizerUserId: ORGANIZER_USER_ID,
          organizerVerified: true,
          organizerName: "Quỹ Khác",
          organizerPhone: "0901234567",
        },
        { client: collisionClient, loadConfig: () => configAuto, generateNonce: () => NONCE }
      )
    ).rejects.toSatisfy(
      (err: unknown) => err instanceof TingeeRpcError && err.code === "GIVE_TINGEE_MERCHANT_ID_IN_USE" && !err.retryable
    )
    expect(collisionCalls.some((c) => c.target === "rpc:create_pending_tingee_link")).toBe(false)
    expect(createBankLinkCollision).not.toHaveBeenCalled()
  })

  it("couples shopId strictly to the resolved merchantId and handles transient persist errors, concurrent IMMUTABLE races, and unverified callers", async () => {
    // 1. Sub-merchant must NEVER inherit Master Merchant's config.shopId or another merchant's prior shopId.
    const shopCalls: Call[] = []
    const createBankLinkShop = vi.fn().mockResolvedValue({
      url: "https://bank-link.tingee.vn?token=shop-safe",
    })
    const shopClient = makeMockClient({ createBankLinkSession: createBankLinkShop })
    const shopDb = fakeDb((call) => {
      if (call.target === "organizers") return { data: { tingee_merchant_id: "5501" } }
      if (call.target === "tingee_links") {
        // Prior unlinked row belonged to Master Merchant 1042 with shopId 88.
        return { data: [makePendingRow({ status: "unlinked", tingee_merchant_id: "1042", tingee_shop_id: "88" })] }
      }
      if (call.target === "rpc:create_pending_tingee_link") return { data: LINK_ID }
      return { data: null }
    }, shopCalls) as unknown as Db

    await startTingeeBankLinkSession(
      shopDb,
      {
        receivingAccountId: ACCOUNT_ID,
        bankBin: TINGEE_ACB_BIN,
        accountNumber: "16888899",
        organizerUserId: ORGANIZER_USER_ID,
        organizerVerified: true,
      },
      {
        client: shopClient,
        loadConfig: () => ({ ...CONFIG, merchantId: 1042, shopId: 88, autoProvisionSubMerchant: true }),
        generateNonce: () => NONCE,
      }
    )
    expect(createBankLinkShop.mock.calls[0][0].merchantId).toBe(5501)
    expect(createBankLinkShop.mock.calls[0][0].shopId).toBeUndefined()
    expect(
      op(
        shopCalls.find((c) => c.target === "rpc:create_pending_tingee_link"),
        "args"
      )?.[0]
    ).toMatchObject({
      p_tingee_merchant_id: "5501",
      p_tingee_shop_id: null,
    })

    // 2. Transient DB error on set_organizer_tingee_merchant_id MUST fail closed before creating any pending link or bank-link session.
    const transientCalls: Call[] = []
    const createMerchantTransient = vi.fn().mockResolvedValueOnce({ merchantId: 9111 })
    const createBankLinkTransient = vi.fn()
    const transientClient = makeMockClient({
      createMerchant: createMerchantTransient,
      createBankLinkSession: createBankLinkTransient,
    })
    const transientDb = fakeDb((call) => {
      if (call.target === "organizers") return { data: { tingee_merchant_id: null } }
      if (call.target === "receiving_accounts") return { data: [{ id: ACCOUNT_ID }] }
      if (call.target === "tingee_links") return { data: [] }
      if (call.target === "rpc:set_organizer_tingee_merchant_id") {
        return { data: null, error: { code: "57014", message: "statement timeout" } }
      }
      if (call.target === "rpc:create_pending_tingee_link") return { data: LINK_ID }
      return { data: null }
    }, transientCalls) as unknown as Db

    await expect(
      startTingeeBankLinkSession(
        transientDb,
        {
          receivingAccountId: ACCOUNT_ID,
          bankBin: TINGEE_ACB_BIN,
          accountNumber: "16888899",
          organizerUserId: ORGANIZER_USER_ID,
          organizerVerified: true,
          organizerName: "Quỹ Minh Bạch",
          organizerPhone: "0901234567",
        },
        {
          client: transientClient,
          loadConfig: () => ({ ...CONFIG, merchantId: undefined, shopId: undefined, autoProvisionSubMerchant: true }),
          generateNonce: () => NONCE,
        }
      )
    ).rejects.toSatisfy(
      (err: unknown) =>
        err instanceof TingeeRpcError &&
        err.code === "TINGEE_DB_SET_ORGANIZER_TINGEE_MERCHANT_ID_FAILED" &&
        err.retryable
    )
    expect(transientCalls.some((c) => c.target === "rpc:create_pending_tingee_link")).toBe(false)
    expect(createBankLinkTransient).not.toHaveBeenCalled()

    // 3. Concurrent double-click hitting GIVE_ORGANIZER_TINGEE_MERCHANT_IMMUTABLE adopts the winning canonical merchantId.
    let orgReadCount = 0
    const raceCalls: Call[] = []
    const createMerchantRace = vi.fn().mockResolvedValueOnce({ merchantId: 9222 })
    const createBankLinkRace = vi.fn().mockResolvedValueOnce({
      url: "https://bank-link.tingee.vn?token=race-ok",
    })
    const raceClient = makeMockClient({
      createMerchant: createMerchantRace,
      createBankLinkSession: createBankLinkRace,
    })
    const raceDb = fakeDb((call) => {
      if (call.target === "organizers") {
        orgReadCount += 1
        return { data: { tingee_merchant_id: orgReadCount === 1 ? null : "9200" } }
      }
      if (call.target === "receiving_accounts") return { data: [{ id: ACCOUNT_ID }] }
      if (call.target === "tingee_links") return { data: [] }
      if (call.target === "rpc:set_organizer_tingee_merchant_id") {
        return { data: null, error: { code: "P0001", message: "GIVE_ORGANIZER_TINGEE_MERCHANT_IMMUTABLE" } }
      }
      if (call.target === "rpc:create_pending_tingee_link") return { data: LINK_ID }
      return { data: null }
    }, raceCalls) as unknown as Db

    await startTingeeBankLinkSession(
      raceDb,
      {
        receivingAccountId: ACCOUNT_ID,
        bankBin: TINGEE_ACB_BIN,
        accountNumber: "16888899",
        organizerUserId: ORGANIZER_USER_ID,
        organizerVerified: true,
        organizerName: "Quỹ Minh Bạch",
        organizerPhone: "0901234567",
      },
      {
        client: raceClient,
        loadConfig: () => ({ ...CONFIG, merchantId: undefined, shopId: undefined, autoProvisionSubMerchant: true }),
        generateNonce: () => NONCE,
      }
    )
    expect(createBankLinkRace.mock.calls[0][0].merchantId).toBe(9200)
    expect(
      op(
        raceCalls.find((c) => c.target === "rpc:create_pending_tingee_link"),
        "args"
      )?.[0]
    ).toMatchObject({
      p_tingee_merchant_id: "9200",
    })

    // 4. Caller omitting organizerUserId (even with organizerVerified: true) is refused unconditionally before createMerchant.
    const anonCreateMerchant = vi.fn()
    const anonDb = fakeDb((call) => {
      if (call.target === "tingee_links") return { data: [] }
      return { data: null }
    }) as unknown as Db
    for (const verifiedFlag of [undefined, true]) {
      await expect(
        startTingeeBankLinkSession(
          anonDb,
          {
            receivingAccountId: ACCOUNT_ID,
            bankBin: TINGEE_ACB_BIN,
            accountNumber: "16888899",
            organizerVerified: verifiedFlag,
            organizerName: "Quỹ Minh Bạch",
            organizerPhone: "0901234567",
            provisionSubMerchant: true,
          },
          {
            client: makeMockClient({ createMerchant: anonCreateMerchant }),
            loadConfig: () => ({ ...CONFIG, merchantId: undefined, shopId: undefined, autoProvisionSubMerchant: true }),
          }
        )
      ).rejects.toMatchObject({ code: "TINGEE_ORGANIZER_NOT_VERIFIED" })
    }
    expect(anonCreateMerchant).not.toHaveBeenCalled()
  })

  it("guards against adopting pre-existing external sub-merchants, fails closed on transient getVaPaging errors, and retries safely after transient merchant persist failure (DOS/Give#869)", async () => {
    const configAuto: TingeeConfig = {
      ...CONFIG,
      merchantId: undefined,
      shopId: undefined,
      autoProvisionSubMerchant: true,
    }
    const baseInput = {
      receivingAccountId: ACCOUNT_ID,
      bankBin: TINGEE_ACB_BIN,
      accountNumber: "16888899",
      organizerUserId: ORGANIZER_USER_ID,
      organizerVerified: true,
      organizerName: "Quỹ Minh Bạch",
      organizerPhone: "0901234567",
    }

    // 1. Pre-existing external sub-merchant (`getVaPaging` returns totalCount > 0) MUST fail closed with
    //    TINGEE_MERCHANT_PHONE_EXTERNAL_CONFLICT BEFORE calling set_organizer_tingee_merchant_id or createBankLinkSession.
    const externalCalls: Call[] = []
    const externalDb = fakeDb((call) => {
      if (call.target === "organizers") return { data: { tingee_merchant_id: null } }
      if (call.target === "receiving_accounts") return { data: [{ id: ACCOUNT_ID }] }
      if (call.target === "tingee_links") return { data: [] }
      return { data: null }
    }, externalCalls) as unknown as Db
    const externalCreateMerchant = vi.fn().mockResolvedValueOnce({ merchantId: 9500 })
    const externalGetVaPaging = vi.fn().mockResolvedValueOnce({
      totalCount: 1,
      items: [makeVaRecord({ merchantId: 9500 })],
    })
    const externalCreateBankLink = vi.fn()
    const externalClient = makeMockClient({
      createMerchant: externalCreateMerchant,
      getVaPaging: externalGetVaPaging,
      createBankLinkSession: externalCreateBankLink,
    })

    await expect(
      startTingeeBankLinkSession(externalDb, baseInput, {
        client: externalClient,
        loadConfig: () => configAuto,
        generateNonce: () => NONCE,
      })
    ).rejects.toSatisfy(
      (err: unknown) => err instanceof TingeeLinkError && err.code === "TINGEE_MERCHANT_PHONE_EXTERNAL_CONFLICT"
    )
    expect(externalCreateMerchant).toHaveBeenCalledTimes(1)
    expect(externalGetVaPaging).toHaveBeenCalledWith({ merchantId: 9500, skipCount: 0, maxResultCount: 1 }, undefined)
    expect(externalCalls.some((c) => c.target === "rpc:set_organizer_tingee_merchant_id")).toBe(false)
    expect(externalCalls.some((c) => c.target === "rpc:create_pending_tingee_link")).toBe(false)
    expect(externalCreateBankLink).not.toHaveBeenCalled()

    // 2. Transient `getVaPaging` failure right after `createMerchant` MUST fail closed without adopting the merchant.
    const probeErrCalls: Call[] = []
    const probeErrDb = fakeDb((call) => {
      if (call.target === "organizers") return { data: { tingee_merchant_id: null } }
      if (call.target === "receiving_accounts") return { data: [{ id: ACCOUNT_ID }] }
      if (call.target === "tingee_links") return { data: [] }
      return { data: null }
    }, probeErrCalls) as unknown as Db
    const probeErrCreateBankLink = vi.fn()
    const probeErrClient = makeMockClient({
      createMerchant: vi.fn().mockResolvedValueOnce({ merchantId: 9501 }),
      getVaPaging: vi
        .fn()
        .mockRejectedValueOnce(new TingeeApiError("TINGEE_API_HTTP_ERROR", { httpStatus: 503, retryable: true })),
      createBankLinkSession: probeErrCreateBankLink,
    })

    await expect(
      startTingeeBankLinkSession(probeErrDb, baseInput, {
        client: probeErrClient,
        loadConfig: () => configAuto,
        generateNonce: () => NONCE,
      })
    ).rejects.toBeInstanceOf(TingeeApiError)
    expect(probeErrCalls.some((c) => c.target === "rpc:set_organizer_tingee_merchant_id")).toBe(false)
    expect(probeErrCalls.some((c) => c.target === "rpc:create_pending_tingee_link")).toBe(false)
    expect(probeErrCreateBankLink).not.toHaveBeenCalled()

    // 3. Retrying after a transient `set_organizer_tingee_merchant_id` DB error safely re-receives the idempotent
    //    merchantId from `createMerchant`, passes the empty `getVaPaging` check, persists it, and succeeds.
    let persistAttempt = 0
    const retryCalls: Call[] = []
    const retryDb = fakeDb((call) => {
      if (call.target === "organizers") return { data: { tingee_merchant_id: null } }
      if (call.target === "receiving_accounts") return { data: [{ id: ACCOUNT_ID }] }
      if (call.target === "tingee_links") return { data: [] }
      if (call.target === "rpc:set_organizer_tingee_merchant_id") {
        persistAttempt += 1
        if (persistAttempt === 1) {
          return { data: null, error: { code: "57014", message: "statement timeout" } }
        }
        return { data: null }
      }
      if (call.target === "rpc:create_pending_tingee_link") return { data: LINK_ID }
      return { data: null }
    }, retryCalls) as unknown as Db
    const retryCreateMerchant = vi.fn().mockResolvedValue({ merchantId: 9502 })
    const retryGetVaPaging = vi.fn().mockResolvedValue({ totalCount: 0, items: [] })
    const retryCreateBankLink = vi.fn().mockResolvedValue({
      url: "https://bank-link.tingee.vn?token=retry-ok",
    })
    const retryClient = makeMockClient({
      createMerchant: retryCreateMerchant,
      getVaPaging: retryGetVaPaging,
      createBankLinkSession: retryCreateBankLink,
    })

    // First attempt fails transiently at persist step — never creates pending link or bank-link session.
    await expect(
      startTingeeBankLinkSession(retryDb, baseInput, {
        client: retryClient,
        loadConfig: () => configAuto,
        generateNonce: () => NONCE,
      })
    ).rejects.toSatisfy(
      (err: unknown) =>
        err instanceof TingeeRpcError &&
        err.code === "TINGEE_DB_SET_ORGANIZER_TINGEE_MERCHANT_ID_FAILED" &&
        err.retryable
    )
    expect(retryCreateBankLink).not.toHaveBeenCalled()

    // Second attempt retries cleanly, passes empty getVaPaging check, persists 9502, and opens bank-link session.
    const recovered = await startTingeeBankLinkSession(retryDb, baseInput, {
      client: retryClient,
      loadConfig: () => configAuto,
      generateNonce: () => NONCE,
    })
    expect(recovered).toMatchObject({
      linkId: LINK_ID,
      sessionUrl: "https://bank-link.tingee.vn?token=retry-ok",
    })
    expect(retryCreateMerchant).toHaveBeenCalledTimes(2)
    expect(retryGetVaPaging).toHaveBeenCalledTimes(2)
    expect(retryGetVaPaging).toHaveBeenLastCalledWith({ merchantId: 9502, skipCount: 0, maxResultCount: 1 }, undefined)
    expect(retryCreateBankLink).toHaveBeenCalledTimes(1)
    expect(retryCreateBankLink.mock.calls[0][0].merchantId).toBe(9502)
  })

  it("handles concurrent double-click race after createMerchant while failing closed on real external conflicts and re-check DB errors (DOS/Give#875)", async () => {
    const configAuto: TingeeConfig = {
      ...CONFIG,
      merchantId: undefined,
      shopId: undefined,
      autoProvisionSubMerchant: true,
    }
    const baseInput = {
      receivingAccountId: ACCOUNT_ID,
      bankBin: TINGEE_ACB_BIN,
      accountNumber: "16888899",
      organizerUserId: ORGANIZER_USER_ID,
      organizerVerified: true,
      organizerName: "Quỹ Minh Bạch",
      organizerPhone: "0901234567",
    }

    // 1. Concurrent double-click recovery: `getVaPaging` returns `totalCount > 0` because a parallel
    //    request from THIS SAME organizer won the race, persisted `created.merchantId`, and linked a bank
    //    account. Re-check finds `created.merchantId` -> reuses it, skips redundant `set_organizer_tingee_merchant_id`,
    //    and proceeds directly to creating the pending link and opening `createBankLinkSession`.
    let raceOrgReads = 0
    const raceCalls: Call[] = []
    const raceDb = fakeDb((call) => {
      if (call.target === "organizers") {
        // Call 1: initial findOrganizerTingeeMerchantId (null)
        // Call 2: assertSubMerchantSchemaReady probe (has limit(1))
        // Call 3: re-check findOrganizerTingeeMerchantId after getVaPaging ("9600")
        const isSchemaProbe = call.ops.some(([name]) => name === "limit")
        if (isSchemaProbe) return { data: { tingee_merchant_id: null } }
        raceOrgReads += 1
        return { data: { tingee_merchant_id: raceOrgReads === 1 ? null : "9600" } }
      }
      if (call.target === "receiving_accounts") return { data: [{ id: ACCOUNT_ID }] }
      if (call.target === "tingee_links") return { data: [] }
      if (call.target === "rpc:create_pending_tingee_link") return { data: LINK_ID }
      return { data: null }
    }, raceCalls) as unknown as Db

    const raceCreateMerchant = vi.fn().mockResolvedValueOnce({ merchantId: 9600 })
    const raceGetVaPaging = vi.fn().mockResolvedValueOnce({
      totalCount: 1,
      items: [makeVaRecord({ merchantId: 9600 })],
    })
    const raceCreateBankLink = vi.fn().mockResolvedValueOnce({
      url: "https://bank-link.tingee.vn?token=double-click-recovered",
    })
    const raceClient = makeMockClient({
      createMerchant: raceCreateMerchant,
      getVaPaging: raceGetVaPaging,
      createBankLinkSession: raceCreateBankLink,
    })

    const recovered = await startTingeeBankLinkSession(raceDb, baseInput, {
      client: raceClient,
      loadConfig: () => configAuto,
      generateNonce: () => NONCE,
    })
    expect(recovered).toMatchObject({
      linkId: LINK_ID,
      sessionUrl: "https://bank-link.tingee.vn?token=double-click-recovered",
      bankCode: "ACB",
      linkMode: "real_account",
    })
    expect(raceOrgReads).toBe(2)
    expect(raceCalls.some((c) => c.target === "rpc:set_organizer_tingee_merchant_id")).toBe(false)
    expect(
      op(
        raceCalls.find((c) => c.target === "rpc:create_pending_tingee_link"),
        "args"
      )?.[0]
    ).toMatchObject({ p_tingee_merchant_id: "9600" })
    expect(raceCreateBankLink).toHaveBeenCalledTimes(1)
    expect(raceCreateBankLink.mock.calls[0][0].merchantId).toBe(9600)

    // 2. Real external conflict: `getVaPaging` returns `totalCount > 0` and re-check returns either `null`
    //    or a DIFFERENT organizer `merchantId` -> MUST fail closed with `TINGEE_MERCHANT_PHONE_EXTERNAL_CONFLICT`
    //    without calling `set_organizer_tingee_merchant_id`, `create_pending_tingee_link`, or `createBankLinkSession`.
    for (const recheckedValue of [null, "9999"]) {
      let conflictOrgReads = 0
      const conflictCalls: Call[] = []
      const conflictDb = fakeDb((call) => {
        if (call.target === "organizers") {
          const isSchemaProbe = call.ops.some(([name]) => name === "limit")
          if (isSchemaProbe) return { data: { tingee_merchant_id: null } }
          conflictOrgReads += 1
          return { data: { tingee_merchant_id: conflictOrgReads === 1 ? null : recheckedValue } }
        }
        if (call.target === "receiving_accounts") return { data: [{ id: ACCOUNT_ID }] }
        if (call.target === "tingee_links") return { data: [] }
        return { data: null }
      }, conflictCalls) as unknown as Db
      const conflictCreateBankLink = vi.fn()
      const conflictClient = makeMockClient({
        createMerchant: vi.fn().mockResolvedValueOnce({ merchantId: 9601 }),
        getVaPaging: vi.fn().mockResolvedValueOnce({
          totalCount: 1,
          items: [makeVaRecord({ merchantId: 9601 })],
        }),
        createBankLinkSession: conflictCreateBankLink,
      })

      await expect(
        startTingeeBankLinkSession(conflictDb, baseInput, {
          client: conflictClient,
          loadConfig: () => configAuto,
          generateNonce: () => NONCE,
        })
      ).rejects.toSatisfy(
        (err: unknown) => err instanceof TingeeLinkError && err.code === "TINGEE_MERCHANT_PHONE_EXTERNAL_CONFLICT"
      )
      expect(conflictOrgReads).toBe(2)
      expect(conflictCalls.some((c) => c.target === "rpc:set_organizer_tingee_merchant_id")).toBe(false)
      expect(conflictCalls.some((c) => c.target === "rpc:create_pending_tingee_link")).toBe(false)
      expect(conflictCreateBankLink).not.toHaveBeenCalled()
    }

    // 3. Transient DB error during `findOrganizerTingeeMerchantId` re-check MUST fail closed
    //    (never adopt blindly, never call `set_organizer_tingee_merchant_id` or `createBankLinkSession`).
    let errOrgReads = 0
    const errCalls: Call[] = []
    const errDb = fakeDb((call) => {
      if (call.target === "organizers") {
        const isSchemaProbe = call.ops.some(([name]) => name === "limit")
        if (isSchemaProbe) return { data: { tingee_merchant_id: null } }
        errOrgReads += 1
        if (errOrgReads === 1) return { data: { tingee_merchant_id: null } }
        return { data: null, error: { code: "57014", message: "statement timeout" } }
      }
      if (call.target === "receiving_accounts") return { data: [{ id: ACCOUNT_ID }] }
      if (call.target === "tingee_links") return { data: [] }
      return { data: null }
    }, errCalls) as unknown as Db
    const errCreateBankLink = vi.fn()
    const errClient = makeMockClient({
      createMerchant: vi.fn().mockResolvedValueOnce({ merchantId: 9602 }),
      getVaPaging: vi.fn().mockResolvedValueOnce({
        totalCount: 1,
        items: [makeVaRecord({ merchantId: 9602 })],
      }),
      createBankLinkSession: errCreateBankLink,
    })

    await expect(
      startTingeeBankLinkSession(errDb, baseInput, {
        client: errClient,
        loadConfig: () => configAuto,
        generateNonce: () => NONCE,
      })
    ).rejects.toSatisfy(
      (err: unknown) =>
        err instanceof TingeeRpcError && err.code === "TINGEE_DB_READ_ORGANIZER_TINGEE_MERCHANT_FAILED" && err.retryable
    )
    expect(errOrgReads).toBe(2)
    expect(errCalls.some((c) => c.target === "rpc:set_organizer_tingee_merchant_id")).toBe(false)
    expect(errCalls.some((c) => c.target === "rpc:create_pending_tingee_link")).toBe(false)
    expect(errCreateBankLink).not.toHaveBeenCalled()
  })
})

describe("confirmTingeeBankLinkWebhook", () => {
  const validBankLinkPayload = {
    type: "bank-link",
    merchantId: 1042,
    merchantAccountNumberId: 501,
    accountType: "personal-account",
    vaAccountNumber: "16888899",
    bankName: "ACB",
    bankBin: TINGEE_ACB_BIN,
    shopId: 88,
    status: "success",
    metadata: encodeTingeeLinkMetadata(LINK_ID, NONCE),
  }

  const noopSleep = { sleep: async () => {} }

  it("verifies nonce, confirms real account via get-va-paging (with ACB debit detection), and activates link", async () => {
    const calls: Call[] = []
    const db = fakeDb((call) => {
      if (call.target === "tingee_links") return { data: makePendingRow() }
      if (call.target === "rpc:activate_tingee_link") {
        return {
          data: { outcome: "activated", link_id: LINK_ID, receiving_account_id: ACCOUNT_ID },
        }
      }
      return { data: null }
    }, calls) as unknown as Db

    const getVaPaging = vi.fn().mockResolvedValueOnce({
      totalCount: 2,
      items: [makeVaRecord({ transactionType: "credit" }), makeVaRecord({ transactionType: "debit" })],
    })
    const client = makeMockClient({ getVaPaging })

    const parsed = parseTingeeBankLinkWebhook(validBankLinkPayload)
    const outcome = await confirmTingeeBankLinkWebhook(db, parsed, client, noopSleep)

    expect(outcome).toEqual({
      outcome: "activated",
      linkId: LINK_ID,
      receivingAccountId: ACCOUNT_ID,
    })
    expect(getVaPaging).toHaveBeenCalledTimes(1)
    const activateRpc = calls.find((c) => c.target === "rpc:activate_tingee_link")
    expect(op(activateRpc, "args")?.[0]).toEqual({
      p_link_id: LINK_ID,
      p_merchant_account_number_id: "501",
      p_verified_bank_bin: TINGEE_ACB_BIN,
      p_verified_account_number: "16888899",
      p_verified_account_name: "NGUYEN THI DAO",
      p_va_account_number: "16888899",
      p_notifies_debit: true,
    })
  })

  it("handles holder/account mismatch cleanly when activate_tingee_link marks the link failed", async () => {
    const db = fakeDb((call) => {
      if (call.target === "tingee_links") return { data: makePendingRow() }
      if (call.target === "rpc:activate_tingee_link") {
        return {
          data: {
            outcome: "mismatch",
            reason: "account_name_mismatch",
            link_id: LINK_ID,
            receiving_account_id: ACCOUNT_ID,
          },
        }
      }
      return { data: null }
    }) as unknown as Db

    const client = makeMockClient({
      getVaPaging: vi.fn().mockResolvedValueOnce({
        totalCount: 1,
        items: [makeVaRecord({ accountName: "NGUYEN VAN KHAC" })],
      }),
    })

    const parsed = parseTingeeBankLinkWebhook(validBankLinkPayload)
    const outcome = await confirmTingeeBankLinkWebhook(db, parsed, client, { sleep: async () => {} })

    expect(outcome).toEqual({
      outcome: "mismatch",
      reason: "account_name_mismatch",
      linkId: LINK_ID,
      receivingAccountId: ACCOUNT_ID,
    })
  })

  it("rejects tampered session_nonce and never trusts webhook accountName when get-va-paging omits it", async () => {
    const calls: Call[] = []
    const db = fakeDb((call) => {
      if (call.target === "tingee_links") return { data: makePendingRow() }
      return { data: null }
    }, calls) as unknown as Db

    const getVaPaging = vi.fn()
    const client = makeMockClient({ getVaPaging })

    const wrongNoncePayload = parseTingeeBankLinkWebhook({
      ...validBankLinkPayload,
      metadata: encodeTingeeLinkMetadata(LINK_ID, "f".repeat(48)),
    })

    await expect(
      confirmTingeeBankLinkWebhook(db, wrongNoncePayload, client, { sleep: async () => {} })
    ).rejects.toMatchObject({ code: "TINGEE_LINK_NONCE_MISMATCH", final: false })
    expect(getVaPaging).not.toHaveBeenCalled()
    expect(calls.find((c) => c.target === "rpc:activate_tingee_link")).toBeUndefined()

    // Even if webhook includes accountName, missing accountName from get-va-paging fails closed
    const missingNameClient = makeMockClient({
      getVaPaging: vi.fn().mockResolvedValueOnce({
        totalCount: 1,
        items: [makeVaRecord({ accountName: null })],
      }),
    })
    const spoofedNamePayload = parseTingeeBankLinkWebhook({
      ...validBankLinkPayload,
      accountName: "NGUYEN THI DAO",
    })
    await expect(
      confirmTingeeBankLinkWebhook(db, spoofedNamePayload, missingNameClient, { sleep: async () => {} })
    ).rejects.toBeInstanceOf(InboundError)
    await expect(
      confirmTingeeBankLinkWebhook(
        db,
        spoofedNamePayload,
        makeMockClient({
          getVaPaging: vi.fn().mockResolvedValueOnce({
            totalCount: 1,
            items: [makeVaRecord({ accountName: "" })],
          }),
        }),
        { sleep: async () => {} }
      )
    ).rejects.toMatchObject({ code: "TINGEE_VA_MISSING_ACCOUNT_NAME", final: false })

    // Missing metadata cannot bypass session_nonce verification to activate a pending link
    const noMetaPayload = parseTingeeBankLinkWebhook({ ...validBankLinkPayload, metadata: undefined })
    const noMetaDb = fakeDb(() => ({ data: [] })) as unknown as Db
    await expect(confirmTingeeBankLinkWebhook(noMetaDb, noMetaPayload, client, noopSleep)).rejects.toMatchObject({
      code: "TINGEE_LINK_METADATA_REQUIRED",
      final: false,
    })

    // Closed/unlinked session webhook ends final=true so abandoned sessions never pile up in staff queue
    const closedDb = fakeDb((call) => {
      if (call.target === "tingee_links") return { data: makePendingRow({ status: "unlinked" }) }
      return { data: null }
    }) as unknown as Db
    const validParsed = parseTingeeBankLinkWebhook(validBankLinkPayload)
    await expect(confirmTingeeBankLinkWebhook(closedDb, validParsed, client, noopSleep)).rejects.toMatchObject({
      code: "TINGEE_LINK_SESSION_CLOSED",
      final: true,
    })

    // Conflicting webhook merchantId is refused before calling get-va-paging
    const wrongMerchantPayload = parseTingeeBankLinkWebhook({ ...validBankLinkPayload, merchantId: 9999 })
    await expect(
      confirmTingeeBankLinkWebhook(db, wrongMerchantPayload, client, { sleep: async () => {} })
    ).rejects.toMatchObject({ code: "TINGEE_MISMATCH_MERCHANT", final: false })
    expect(getVaPaging).not.toHaveBeenCalled()

    // Already-active metadata replay verifies bankBin in addition to merchantAccountNumberId and vaAccountNumber
    const activeReplayDb = fakeDb((call) => {
      if (call.target === "tingee_links") {
        return { data: makePendingRow({ status: "active", merchant_account_number_id: "501" }) }
      }
      return { data: null }
    }) as unknown as Db
    await expect(confirmTingeeBankLinkWebhook(activeReplayDb, validParsed, client, noopSleep)).resolves.toEqual({
      outcome: "already_active",
      linkId: LINK_ID,
      receivingAccountId: ACCOUNT_ID,
    })
    const wrongBankReplay = parseTingeeBankLinkWebhook({ ...validBankLinkPayload, bankBin: "970422" })
    await expect(
      confirmTingeeBankLinkWebhook(activeReplayDb, wrongBankReplay, client, noopSleep)
    ).rejects.toMatchObject({
      code: "TINGEE_LINK_ALREADY_ACTIVE_MISMATCH",
      final: false,
    })
  })

  it("retries once on get-va-paging indexing lag and handles bank-delete-va unlinking", async () => {
    const calls: Call[] = []
    const handle: Handler = (call) => {
      if (call.target === "tingee_links") return { data: makePendingRow() }
      if (call.target === "rpc:activate_tingee_link") {
        return { data: { outcome: "activated", link_id: LINK_ID, receiving_account_id: ACCOUNT_ID } }
      }
      if (call.target === "rpc:unlink_tingee_link") return { data: true }
      return { data: null }
    }
    const db = fakeDb(handle, calls) as unknown as Db

    const sleepSpy = vi.fn(async () => {})
    const getVaPaging = vi
      .fn()
      .mockResolvedValueOnce({ totalCount: 0, items: [] })
      .mockResolvedValueOnce({ totalCount: 1, items: [makeVaRecord()] })
    const client = makeMockClient({ getVaPaging })

    const parsedPayload = parseTingeeBankLinkWebhook(validBankLinkPayload)
    const recovered = await confirmTingeeBankLinkWebhook(db, parsedPayload, client, {
      retryDelayMs: 10,
      sleep: sleepSpy,
    })
    expect(recovered.outcome).toBe("activated")
    expect(sleepSpy).toHaveBeenCalledTimes(1)
    expect(getVaPaging).toHaveBeenCalledTimes(2)

    // bank-delete-va unlinks once unfiltered get-va-paging confirms the VA is no longer active
    const activeRow = makePendingRow({ status: "active", merchant_account_number_id: "501" })
    const deleteCalls: Call[] = []
    const deleteDb = fakeDb((call) => {
      if (call.target === "tingee_links") return { data: [activeRow] }
      if (call.target === "rpc:unlink_tingee_link") return { data: true }
      return { data: null }
    }, deleteCalls) as unknown as Db
    const deleteGetVaPaging = vi.fn().mockResolvedValueOnce({ totalCount: 0, items: [] })
    const deleteClient = makeMockClient({ getVaPaging: deleteGetVaPaging })

    const deletePayload = parseTingeeBankLinkWebhook({
      type: "bank-delete-va",
      merchantAccountNumberId: 501,
      bankBin: TINGEE_ACB_BIN,
      vaAccountNumber: "16888899",
    })
    const unlinked = await confirmTingeeBankLinkWebhook(deleteDb, deletePayload, deleteClient, noopSleep)
    expect(deleteGetVaPaging).toHaveBeenCalledWith(
      expect.objectContaining({ filter: undefined }),
      expect.any(AbortSignal)
    )
    expect(unlinked).toEqual({
      outcome: "unlinked",
      linkId: LINK_ID,
      receivingAccountId: ACCOUNT_ID,
    })
    const deleteUnlinkRpc = deleteCalls.find((c) => c.target === "rpc:unlink_tingee_link")
    expect(op(deleteUnlinkRpc, "args")?.[0]).toEqual({
      p_link_id: LINK_ID,
      p_reason: "tingee_webhook_delete_va",
    })

    // Direct organizer unlink helper: ACB skips OTP-triggering deleteVa; non-OTP bank revokes via deleteVa first
    const acbUnlinkCalls: Call[] = []
    const acbUnlinkDb = fakeDb((call) => {
      if (call.target === "tingee_links") return { data: activeRow }
      if (call.target === "rpc:unlink_tingee_link") return { data: true }
      return { data: null }
    }, acbUnlinkCalls) as unknown as Db
    const deleteVaMock = vi.fn().mockResolvedValue({ deletedImmediately: true })
    expect(
      await unlinkOrganizerTingeeLink(acbUnlinkDb, LINK_ID, "organizer_unlinked", {
        client: makeMockClient({ deleteVa: deleteVaMock }),
      })
    ).toEqual({ unlinked: true, providerRevoked: false, requiresBankAppRevocation: true })
    expect(deleteVaMock).not.toHaveBeenCalled()
    const acbUnlinkRpc = acbUnlinkCalls.find((c) => c.target === "rpc:unlink_tingee_link")
    expect(op(acbUnlinkRpc, "args")?.[0]).toEqual({
      p_link_id: LINK_ID,
      p_reason: "organizer_unlinked",
    })

    const mbUnlinkDb = fakeDb((call) => {
      if (call.target === "tingee_links") {
        return {
          data: makePendingRow({ status: "active", bank_bin: "970422", link_mode: "va", va_account_number: "VQ99" }),
        }
      }
      if (call.target === "rpc:unlink_tingee_link") return { data: true }
      return { data: null }
    }) as unknown as Db
    expect(
      await unlinkOrganizerTingeeLink(mbUnlinkDb, LINK_ID, "organizer_unlinked", {
        client: makeMockClient({ deleteVa: deleteVaMock }),
      })
    ).toEqual({ unlinked: true, providerRevoked: true, requiresBankAppRevocation: false })
    expect(deleteVaMock).toHaveBeenCalledWith(
      { bankBin: "970422", vaAccountNumber: "VQ99", merchantId: 1042 },
      undefined
    )
  })
})
