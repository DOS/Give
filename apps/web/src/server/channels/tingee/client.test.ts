import { describe, expect, it, vi } from "vitest"

import { paymentChannels } from "@/server/channels"
import { hasValidCrc } from "@/server/vietqr"

import {
  allowedTingeeAccountTypesForBank,
  defaultEnabledTingeeBankBins,
  isTechcombankBin,
  isTingeeAccountTypeAllowedForBank,
  isTingeeLinkableBankBin,
  isTingeeSupportedBankBin,
  isVietinBankBin,
  resolveTingeeBankBin,
  TINGEE_ACB_BIN,
  TINGEE_BAOKIM_CODE,
  TINGEE_BANKS,
  TINGEE_TECHCOMBANK_BIN,
  TINGEE_UNSUPPORTED_BANKS,
  TINGEE_VIETINBANK_BIN,
  tingeeBankByBin,
} from "./banks"
import { createTingeeChannel, tingeeChannel } from "./channel"
import { createTingeeClient, MAX_TINGEE_PAGE_SIZE, TingeeApiError } from "./client"
import { isTingeeBankEnabled, isTingeeConfigured, loadTingeeConfig, TingeeConfigError } from "./config"
import { computeTingeeSignature } from "./signature"

const CONFIG = {
  apiBaseUrl: "https://open-api.tingee.vn",
  clientId: "tingee-client-01",
  secretToken: "tingee-secret-0123456789abcdef",
  webhookSecret: "tingee-secret-0123456789abcdef",
  webhookMaxBodyBytes: 65536,
  enabledBankBins: new Set([TINGEE_ACB_BIN]),
}

const FIXED_NOW = new Date("2026-12-17T03:00:00.000Z")

describe("Tingee bank capability registry & config", () => {
  it("defines the 16 supported Tingee banks plus disabled Bảo Kim wallet and excludes Techcombank", () => {
    expect(TINGEE_BANKS).toHaveLength(17)
    expect(TINGEE_BANKS.filter((b) => !b.isWallet)).toHaveLength(16)

    const acb = tingeeBankByBin(TINGEE_ACB_BIN)
    expect(acb).toMatchObject({
      bankBin: "970416",
      code: "ACB",
      linkMode: "real_account",
      supportsDebitWebhook: true,
      enabledByDefault: true,
    })

    const vietin = tingeeBankByBin(TINGEE_VIETINBANK_BIN)
    expect(vietin?.enabledByDefault).toBe(false)
    expect(isVietinBankBin(TINGEE_VIETINBANK_BIN)).toBe(true)
    expect(isTingeeLinkableBankBin(TINGEE_VIETINBANK_BIN)).toBe(false)
    expect(allowedTingeeAccountTypesForBank(TINGEE_VIETINBANK_BIN)).toEqual([])

    // Vietcombank (970436) and VPBank (970432) restrict bank-link to personal accounts (code 1133 on DN/HKD).
    for (const restrictedBin of ["970436", "970432"]) {
      expect(isTingeeLinkableBankBin(restrictedBin)).toBe(true)
      expect(allowedTingeeAccountTypesForBank(restrictedBin)).toEqual(["personal-account"])
      expect(isTingeeAccountTypeAllowedForBank(restrictedBin, "personal-account")).toBe(true)
      expect(isTingeeAccountTypeAllowedForBank(restrictedBin, "business-account")).toBe(false)
      expect(isTingeeAccountTypeAllowedForBank(restrictedBin, "business-household-account")).toBe(false)
    }
    // Other Tier 1 & Tier 2 linkable banks allow all 3 account types.
    for (const openBin of [TINGEE_ACB_BIN, "970423", "970422", "970418", "970448"]) {
      expect(isTingeeLinkableBankBin(openBin)).toBe(true)
      expect(allowedTingeeAccountTypesForBank(openBin)).toHaveLength(3)
      expect(isTingeeAccountTypeAllowedForBank(openBin, "business-account")).toBe(true)
    }

    // Config rejects VietinBank (970415) in TINGEE_ENABLED_BANKS and defense-in-depth in isTingeeBankEnabled.
    expect(() =>
      loadTingeeConfig({
        TINGEE_CLIENT_ID: "cid-1",
        TINGEE_SECRET_TOKEN: "sec-1",
        TINGEE_ENABLED_BANKS: `${TINGEE_ACB_BIN},${TINGEE_VIETINBANK_BIN}`,
      })
    ).toThrowError(TingeeConfigError)
    expect(isTingeeBankEnabled(TINGEE_VIETINBANK_BIN, { enabledBankBins: new Set([TINGEE_VIETINBANK_BIN]) })).toBe(
      false
    )

    // Config accepts multi-bank Tier 1 + Tier 2 enabled lists.
    const multiBank = loadTingeeConfig({
      TINGEE_CLIENT_ID: "cid-1",
      TINGEE_SECRET_TOKEN: "sec-1",
      TINGEE_ENABLED_BANKS: "970416,970423,970422,970436,970418,970432",
    })
    expect([...multiBank.enabledBankBins]).toEqual(["970416", "970423", "970422", "970436", "970418", "970432"])
    expect(isTingeeBankEnabled("970422", multiBank)).toBe(true)
    expect(isTingeeBankEnabled("970436", multiBank)).toBe(true)

    const baokim = tingeeBankByBin(TINGEE_BAOKIM_CODE)
    expect(baokim?.isWallet).toBe(true)
    expect(baokim?.enabledByDefault).toBe(false)
    expect(isTingeeSupportedBankBin(TINGEE_BAOKIM_CODE)).toBe(false)
    expect(resolveTingeeBankBin("Bảo Kim")).toBeNull()

    expect(TINGEE_UNSUPPORTED_BANKS[0]).toMatchObject({
      bankBin: TINGEE_TECHCOMBANK_BIN,
      fallbackChannel: "statement_import",
    })
    expect(isTechcombankBin(TINGEE_TECHCOMBANK_BIN)).toBe(true)
    expect(isTingeeSupportedBankBin(TINGEE_TECHCOMBANK_BIN)).toBe(false)
    expect(resolveTingeeBankBin("Techcombank")).toBeNull()

    expect(defaultEnabledTingeeBankBins()).toEqual([TINGEE_ACB_BIN])
    expect(resolveTingeeBankBin("Ngân hàng TMCP Á Châu")).toBe(TINGEE_ACB_BIN)
    expect(resolveTingeeBankBin("Ngân hàng TMCP Á Châu (ACB)")).toBe(TINGEE_ACB_BIN)
    expect(resolveTingeeBankBin("Ngân hàng TMCP Kỹ Thương Việt Nam (TCB)")).toBeNull()
    expect(resolveTingeeBankBin("Vietcombank")).toBe("970436")
  })

  it("loads config fail-closed and degrades gracefully when TINGEE_* env vars are unset", () => {
    expect(isTingeeConfigured({})).toBe(false)

    const loaded = loadTingeeConfig({
      TINGEE_CLIENT_ID: "cid-1",
      TINGEE_SECRET_TOKEN: "sec-1",
    })
    expect(loaded.apiBaseUrl).toBe("https://open-api.tingee.vn")
    expect(loaded.webhookSecret).toBe("sec-1")
    expect(loaded.webhookVerifySecret).toBe("sec-1")
    expect(loaded.webhookVerifyClientId).toBeUndefined()
    expect(loaded.webhookMaxBodyBytes).toBe(65536)
    expect([...loaded.enabledBankBins]).toEqual([TINGEE_ACB_BIN])
    // Auto-provisioning defaults to false (explicit opt-in only, even when TINGEE_MERCHANT_ID is unset).
    expect(loaded.autoProvisionSubMerchant).toBe(false)

    const withFixedMerchant = loadTingeeConfig({
      TINGEE_CLIENT_ID: "cid-1",
      TINGEE_SECRET_TOKEN: "sec-1",
      TINGEE_MERCHANT_ID: "1042",
    })
    expect(withFixedMerchant.merchantId).toBe(1042)
    expect(withFixedMerchant.autoProvisionSubMerchant).toBe(false)

    // Explicit opt-in enables auto-provisioning (with or without TINGEE_MERCHANT_ID).
    expect(
      loadTingeeConfig({
        TINGEE_CLIENT_ID: "cid-1",
        TINGEE_SECRET_TOKEN: "sec-1",
        TINGEE_AUTO_PROVISION_SUB_MERCHANT: "true",
      }).autoProvisionSubMerchant
    ).toBe(true)
    expect(
      loadTingeeConfig({
        TINGEE_CLIENT_ID: "cid-1",
        TINGEE_SECRET_TOKEN: "sec-1",
        TINGEE_MERCHANT_ID: "1042",
        TINGEE_AUTO_PROVISION_SUB_MERCHANT: "true",
      }).autoProvisionSubMerchant
    ).toBe(true)
    expect(
      loadTingeeConfig({
        TINGEE_CLIENT_ID: "cid-1",
        TINGEE_SECRET_TOKEN: "sec-1",
        TINGEE_MERCHANT_ID: "1042",
        TINGEE_AUTO_PROVISION_SUB_MERCHANT: "1",
      }).autoProvisionSubMerchant
    ).toBe(true)

    // Explicit opt-out disables auto-provisioning even when TINGEE_MERCHANT_ID is unset.
    expect(
      loadTingeeConfig({
        TINGEE_CLIENT_ID: "cid-1",
        TINGEE_SECRET_TOKEN: "sec-1",
        TINGEE_AUTO_PROVISION_SUB_MERCHANT: "false",
      }).autoProvisionSubMerchant
    ).toBe(false)
    expect(
      loadTingeeConfig({
        TINGEE_CLIENT_ID: "cid-1",
        TINGEE_SECRET_TOKEN: "sec-1",
        TINGEE_AUTO_PROVISION_SUB_MERCHANT: "0",
      }).autoProvisionSubMerchant
    ).toBe(false)

    // Invalid boolean fails closed.
    expect(() =>
      loadTingeeConfig({
        TINGEE_CLIENT_ID: "cid-1",
        TINGEE_SECRET_TOKEN: "sec-1",
        TINGEE_AUTO_PROVISION_SUB_MERCHANT: "maybe",
      })
    ).toThrowError(TingeeConfigError)

    const separateVerify = loadTingeeConfig({
      TINGEE_CLIENT_ID: "cid-1",
      TINGEE_SECRET_TOKEN: "sec-1",
      TINGEE_WEBHOOK_VERIFY_SECRET: "verify-sec-2",
      TINGEE_WEBHOOK_VERIFY_CLIENT_ID: "  verify-cid-2  ",
    })
    expect(separateVerify.webhookVerifySecret).toBe("verify-sec-2")
    expect(separateVerify.webhookVerifyClientId).toBe("verify-cid-2")

    const blankVerifyClient = loadTingeeConfig({
      TINGEE_CLIENT_ID: "cid-1",
      TINGEE_SECRET_TOKEN: "sec-1",
      TINGEE_WEBHOOK_VERIFY_CLIENT_ID: "   ",
    })
    expect(blankVerifyClient.webhookVerifyClientId).toBeUndefined()

    expect(() =>
      loadTingeeConfig({
        TINGEE_API_BASE_URL: "http://insecure.example",
        TINGEE_CLIENT_ID: "cid-1",
        TINGEE_SECRET_TOKEN: "sec-1",
      })
    ).toThrowError(TingeeConfigError)

    expect(() =>
      loadTingeeConfig({
        TINGEE_CLIENT_ID: "cid-1",
        TINGEE_SECRET_TOKEN: "sec-1",
        TINGEE_ENABLED_BANKS: "970416,970407",
      })
    ).toThrowError(TingeeConfigError)

    expect(() =>
      loadTingeeConfig({
        TINGEE_CLIENT_ID: "cid-1",
        TINGEE_SECRET_TOKEN: "sec-1",
        TINGEE_ENABLED_BANKS: "BAOKIM",
      })
    ).toThrowError(TingeeConfigError)

    const withMerchant = loadTingeeConfig({
      TINGEE_CLIENT_ID: "cid-1",
      TINGEE_SECRET_TOKEN: "sec-1",
      TINGEE_MERCHANT_ID: "1042",
      TINGEE_SHOP_ID: "88",
    })
    expect(withMerchant.merchantId).toBe(1042)
    expect(withMerchant.shopId).toBe(88)

    expect(() =>
      loadTingeeConfig({
        TINGEE_CLIENT_ID: "cid-1",
        TINGEE_SECRET_TOKEN: "sec-1",
        TINGEE_MERCHANT_ID: "not-a-number",
      })
    ).toThrowError(TingeeConfigError)
  })
})

describe("TingeeClient", () => {
  it("signs getTransactionsPaging, getVaPaging, and ACB createDebit calls with HMAC-SHA512", async () => {
    const fetchMock = vi.fn<typeof fetch>()
    fetchMock.mockResolvedValueOnce(
      Response.json({
        code: "00",
        message: "Success",
        data: {
          totalCount: 1,
          items: [
            {
              transactionId: "tx-001",
              merchantId: 1042,
              bankBin: "970416",
              code: "FT001",
              amount: 150000,
              type: "credit",
              content: "GV2468AC",
              currency: "VND",
              accountNumber: "16888899",
              vaAccountNumber: "16888899",
              transactionDate: "20261217100000",
              cashFlowSource: "bank-transfer",
            },
          ],
        },
      })
    )
    fetchMock.mockResolvedValueOnce(
      Response.json({
        code: "00",
        data: {
          totalCount: 1,
          items: [
            {
              id: 77,
              merchantId: 1042,
              bankBin: "970416",
              accountNumber: "16888899",
              accountName: "QUY BAN MAY",
              vaAccountNumber: "16888899",
              status: "active",
            },
          ],
        },
      })
    )
    fetchMock.mockResolvedValueOnce(
      Response.json({
        code: "00",
        data: {
          confirmId: "confirm-acb-01",
          status: "pending",
        },
      })
    )

    const client = createTingeeClient(CONFIG, {
      fetchImpl: fetchMock,
      now: () => FIXED_NOW,
    })

    const txPage = await client.getTransactionsPaging({
      merchantId: 1042,
      bankBin: "970416",
      vaAccountNumbers: ["16888899"],
      startTime: new Date("2026-12-16T03:00:00Z"),
      endTime: new Date("2026-12-17T03:00:00Z"),
    })
    expect(txPage.totalCount).toBe(1)
    expect(txPage.items[0].transactionId).toBe("tx-001")

    const [txUrl, txInit] = fetchMock.mock.calls[0]
    expect(txUrl).toBe("https://open-api.tingee.vn/v1/transaction/get-paging")
    const headers = txInit?.headers as Record<string, string>
    expect(headers["x-client-id"]).toBe(CONFIG.clientId)
    expect(headers["x-request-timestamp"]).toBe("20261217100000000")
    expect(headers["x-signature"]).toBe(
      computeTingeeSignature(CONFIG.secretToken, "20261217100000000", String(txInit?.body))
    )

    const vaPage = await client.getVaPaging({
      merchantId: 1042,
      bankBin: "970416",
      accountType: "personal-account",
      status: "active",
    })
    expect(vaPage.items[0].accountName).toBe("QUY BAN MAY")
    expect(fetchMock.mock.calls[1][0]).toBe("https://open-api.tingee.vn/v1/get-va-paging")

    const debit = await client.createDebit({
      merchantId: 1042,
      shopId: 88,
      bankBin: "970416",
      accountType: "personal-account",
      accountNumber: "16888899",
      accountName: "QUY BAN MAY",
      mobile: "0901234567",
      name: "ACB - 16888899 - Ghi no",
    })
    expect(debit.confirmId).toBe("confirm-acb-01")
    expect(fetchMock.mock.calls[2][0]).toBe("https://open-api.tingee.vn/v1/create-debit")
    expect(JSON.parse(String(fetchMock.mock.calls[2][1]?.body))).toEqual({
      bankBin: "970416",
      accountType: "personal-account",
      accountNumber: "16888899",
      accountName: "QUY BAN MAY",
      mobile: "0901234567",
      merchantId: 1042,
      shopId: 88,
      name: "ACB - 16888899 - Ghi no",
    })

    await expect(
      client.createDebit({
        bankBin: "970436",
        accountType: "personal-account",
        accountNumber: "0011004455667",
        accountName: "QUY BAN MAY",
        mobile: "0901234567",
      })
    ).rejects.toMatchObject({ code: "TINGEE_API_DEBIT_BANK_UNSUPPORTED" })

    await expect(
      client.createDebit({
        bankBin: "970416",
        accountType: "business-account",
        accountNumber: "16888899",
        accountName: "CONG TY QUY BAN MAY",
        mobile: "0901234567",
      })
    ).rejects.toMatchObject({ code: "TINGEE_API_INVALID_DEBIT_INPUT" })
  })

  it("refuses paging windows longer than 10 days and never leaks secrets in errors", async () => {
    const fetchMock = vi.fn<typeof fetch>()
    fetchMock.mockResolvedValueOnce(Response.json({ code: "1081", message: "Account error" }))
    const client = createTingeeClient(CONFIG, { fetchImpl: fetchMock, now: () => FIXED_NOW })

    await expect(
      client.getTransactionsPaging({
        startTime: new Date("2026-12-01T00:00:00Z"),
        endTime: new Date("2026-12-15T00:00:00Z"),
      })
    ).rejects.toMatchObject({ code: "TINGEE_API_INVALID_PAGING_WINDOW" })

    expect(MAX_TINGEE_PAGE_SIZE).toBe(100)
    await expect(
      client.getTransactionsPaging({
        startTime: new Date("2026-12-16T00:00:00Z"),
        endTime: new Date("2026-12-17T00:00:00Z"),
        maxResultCount: 101,
      })
    ).rejects.toMatchObject({ code: "TINGEE_API_INVALID_PAGE_SIZE" })

    let caught: unknown
    try {
      await client.getVaPaging({ bankBin: "970416" })
    } catch (err) {
      caught = err
    }
    expect(caught).toBeInstanceOf(TingeeApiError)
    expect(String(caught)).not.toContain(CONFIG.secretToken)
  })

  it("calls POST /v1/merchant/create and POST /v1/create-bank-link-session with strict validation", async () => {
    const fetchMock = vi.fn<typeof fetch>()
    fetchMock.mockResolvedValueOnce(
      Response.json({
        code: "00",
        message: "Success",
        data: { merchantId: 4096 },
      })
    )
    fetchMock.mockResolvedValueOnce(
      Response.json({
        code: "00",
        message: "Success",
        data: "https://uat-bank-link.tingee.vn?token=tok123&s=sig456",
      })
    )
    fetchMock.mockResolvedValueOnce(
      Response.json({
        code: "00",
        message: "Success",
        data: "https://phishing.evil.example/steal-otp",
      })
    )

    const client = createTingeeClient(CONFIG, { fetchImpl: fetchMock, now: () => FIXED_NOW })

    const created = await client.createMerchant({
      name: "Quỹ Minh Bạch",
      phoneNumber: "0901234567",
      email: "quy@example.vn",
    })
    expect(created).toEqual({ merchantId: 4096 })
    expect(fetchMock.mock.calls[0][0]).toBe("https://open-api.tingee.vn/v1/merchant/create")
    expect(JSON.parse(String(fetchMock.mock.calls[0][1]?.body))).toEqual({
      name: "Quỹ Minh Bạch",
      phoneNumber: "0901234567",
      email: "quy@example.vn",
    })

    const session = await client.createBankLinkSession({
      merchantId: 4096,
      shopId: 88,
      allowedBanks: ["ACB"],
      bankName: "ACB",
      bankAccountType: "personal-account",
      redirectUrl: "https://give.vn/quan-ly/tai-khoan?tingee=returned",
      metadata: "give:v1:33333333-3333-4333-8333-333333333333:abcdef",
    })
    expect(session).toEqual({ url: "https://uat-bank-link.tingee.vn?token=tok123&s=sig456" })
    expect(fetchMock.mock.calls[1][0]).toBe("https://open-api.tingee.vn/v1/create-bank-link-session")
    expect(JSON.parse(String(fetchMock.mock.calls[1][1]?.body))).toEqual({
      type: "bank-link",
      merchantId: 4096,
      shopId: 88,
      allowedBanks: ["ACB"],
      bankName: "ACB",
      bankAccountType: "personal-account",
      redirectUrl: "https://give.vn/quan-ly/tai-khoan?tingee=returned",
      metadata: "give:v1:33333333-3333-4333-8333-333333333333:abcdef",
    })

    // Rejects non-Tingee redirect URL returned by upstream
    await expect(
      client.createBankLinkSession({
        allowedBanks: ["ACB"],
      })
    ).rejects.toMatchObject({ code: "TINGEE_API_MALFORMED_RESPONSE" })

    // Rejects invalid merchant phone, Bảo Kim wallet, Techcombank, non-HTTPS redirectUrl, and oversized metadata
    await expect(client.createMerchant({ name: "Test", phoneNumber: "12345" })).rejects.toMatchObject({
      code: "TINGEE_API_INVALID_MERCHANT_INPUT",
    })
    await expect(client.createBankLinkSession({ allowedBanks: ["BAOKIM"] })).rejects.toMatchObject({
      code: "TINGEE_API_INVALID_BANK_LINK_INPUT",
    })
    await expect(client.createBankLinkSession({ allowedBanks: ["TCB"] })).rejects.toMatchObject({
      code: "TINGEE_API_INVALID_BANK_LINK_INPUT",
    })
    await expect(client.createBankLinkSession({ redirectUrl: "http://insecure.example/cb" })).rejects.toMatchObject({
      code: "TINGEE_API_INVALID_BANK_LINK_INPUT",
    })
    await expect(client.createBankLinkSession({ metadata: "a".repeat(1001) })).rejects.toMatchObject({
      code: "TINGEE_API_INVALID_BANK_LINK_INPUT",
    })
  })

  it("calls POST /v1/delete-va with query params and keeps get-va-paging row.id separate from merchantAccountNumberId", async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ code: "00", message: "Success", data: {} }), {
          status: 200,
          headers: { "content-type": "application/json" },
        })
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            code: "00",
            message: "Success",
            data: { confirmId: "DEL_CONFIRM_123" },
          }),
          {
            status: 200,
            headers: { "content-type": "application/json" },
          }
        )
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            code: "00",
            message: "Success",
            data: {
              totalCount: 1,
              items: [
                {
                  id: 99999,
                  merchantId: 1042,
                  bankBin: "970416",
                  accountNumber: "16888899",
                  vaAccountNumber: "16888899",
                  accountName: "NGUYEN THI DAO",
                  status: "active",
                },
              ],
            },
          }),
          {
            status: 200,
            headers: { "content-type": "application/json" },
          }
        )
      )

    const client = createTingeeClient(CONFIG, { fetchImpl: fetchMock, now: () => FIXED_NOW })

    const instant = await client.deleteVa({ bankBin: "970422", vaAccountNumber: "VQRs23GG4", merchantId: 1042 })
    expect(instant).toEqual({ deletedImmediately: true })
    expect(fetchMock.mock.calls[0][0]).toBe(
      "https://open-api.tingee.vn/v1/delete-va?bankBin=970422&vaAccountNumber=VQRs23GG4&merchantId=1042"
    )
    expect(fetchMock.mock.calls[0][1]?.body).toBe("{}")

    const otpDelete = await client.deleteVa({ bankBin: "970416", vaAccountNumber: "16888899" })
    expect(otpDelete).toEqual({ deletedImmediately: false, confirmId: "DEL_CONFIRM_123" })

    const vaPage = await client.getVaPaging({ bankBin: "970416", skipCount: 0, maxResultCount: 10 })
    expect(vaPage.items[0].id).toBe(99999)
    expect(vaPage.items[0].merchantAccountNumberId).toBeUndefined()
  })
})

describe("tingeeChannel", () => {
  it("is registered in paymentChannels and generates local VietQR for real_account and VA modes", async () => {
    expect(paymentChannels.tingee).toBe(tingeeChannel)
    expect(tingeeChannel.kind).toBe("tingee")

    const acbQr = await tingeeChannel.buildInstruction(
      {
        bank_bin: "970416",
        account_number: "16888899",
        account_name: "QUY BAN MAY",
        va_account_number: "16888899",
        link_mode: "real_account",
      },
      { intended_amount: 200000, reference_code: "GV2468AC" }
    )
    expect(acbQr.kind).toBe("vietqr")
    expect(acbQr.vietqr?.accountNumber).toBe("16888899")
    expect(hasValidCrc(acbQr.vietqr?.emvPayload ?? "")).toBe(true)

    const vcbVaQr = await tingeeChannel.buildInstruction(
      {
        bank_bin: "970436",
        account_number: "0011004455667",
        account_name: "QUY BAN MAY",
        va_account_number: "968600112233",
        link_mode: "va",
      },
      { intended_amount: 200000, reference_code: "GV2468AC" }
    )
    expect(vcbVaQr.vietqr?.accountNumber).toBe("968600112233")
    expect(hasValidCrc(vcbVaQr.vietqr?.emvPayload ?? "")).toBe(true)
  })

  it("fetches and normalizes transactions across 10-day paging windows", async () => {
    const getTransactionsPaging = vi.fn()
    getTransactionsPaging
      .mockResolvedValueOnce({
        totalCount: 2,
        items: [
          {
            transactionId: "tx-win-1",
            bankBin: "970416",
            code: "FT1",
            amount: 100000,
            type: "credit",
            content: "GV2468AC",
            currency: "VND",
            accountNumber: "16888899",
            vaAccountNumber: "16888899",
            transactionDate: "20261205100000",
            cashFlowSource: "bank-transfer",
          },
          {
            transactionId: "tx-card-ignored",
            bankBin: "970416",
            code: "CARD1",
            amount: 99000,
            type: "credit",
            content: "CARD",
            currency: "VND",
            accountNumber: "16888899",
            vaAccountNumber: "16888899",
            transactionDate: "20261205110000",
            cashFlowSource: "card",
          },
        ],
      })
      .mockResolvedValueOnce({
        totalCount: 1,
        items: [
          {
            transactionId: "tx-win-2",
            bankBin: "970416",
            code: "FT2",
            amount: 250000,
            type: "debit",
            content: "GIAI NGAN",
            currency: "VND",
            accountNumber: "16888899",
            vaAccountNumber: "16888899",
            transactionDate: "20261216100000",
            cashFlowSource: "bank-transfer",
          },
        ],
      })

    const channel = createTingeeChannel({
      client: {
        getTransactionsPaging,
        getVaPaging: vi.fn(),
        createDebit: vi.fn(),
        createMerchant: vi.fn(),
        createBankLinkSession: vi.fn(),
        deleteVa: vi.fn(),
      },
      now: () => FIXED_NOW,
    })

    const txs = await channel.fetchTransactions!(
      { bank_bin: "970416", account_number: "16888899", account_name: "QUY BAN MAY" },
      new Date("2026-12-02T03:00:00Z")
    )

    expect(getTransactionsPaging).toHaveBeenCalledTimes(2)
    expect(getTransactionsPaging.mock.calls[0][0]).toMatchObject({ sorting: "transactionDate asc" })
    expect(txs).toHaveLength(2)
    expect(txs[0].providerTxId).toBe("tx-win-1")
    expect(txs[0].direction).toBe("in")
    expect(txs[1].providerTxId).toBe("tx-win-2")
    expect(txs[1].direction).toBe("out")
  })

  it("rejects get-paging items whose bankBin, VA/account, or merchantId mismatch the account", async () => {
    const baseItem = {
      transactionId: "tx-leak-1",
      merchantId: 1042,
      bankBin: "970436",
      code: "FT99",
      amount: 100000,
      type: "credit",
      content: "GV2468AC",
      currency: "VND",
      accountNumber: "0011004455667",
      vaAccountNumber: "968600112233",
      transactionDate: "20261216100000",
      cashFlowSource: "bank-transfer",
    }
    const queriedAccount = {
      bank_bin: "970436",
      account_number: "0011004455667",
      account_name: "QUY BAN MAY",
      va_account_number: "968600112233",
      link_mode: "va" as const,
      tingee_merchant_id: 1042,
    }

    for (const badOverride of [
      { bankBin: "970416" },
      { vaAccountNumber: "968699999999" },
      { accountNumber: "9999999999999" },
      { merchantId: 9999 },
    ]) {
      const channel = createTingeeChannel({
        client: {
          getTransactionsPaging: vi.fn().mockResolvedValueOnce({
            totalCount: 1,
            items: [{ ...baseItem, ...badOverride }],
          }),
          getVaPaging: vi.fn(),
          createDebit: vi.fn(),
          createMerchant: vi.fn(),
          createBankLinkSession: vi.fn(),
          deleteVa: vi.fn(),
        },
        now: () => FIXED_NOW,
      })

      const since = new Date("2026-12-15T03:00:00Z")
      await expect(channel.fetchTransactions!(queriedAccount, since)).rejects.toMatchObject({
        code: "TINGEE_API_ACCOUNT_MISMATCH",
        retryable: true,
      })
    }
  })
})
