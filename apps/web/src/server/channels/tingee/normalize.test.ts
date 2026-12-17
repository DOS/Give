import { describe, expect, it } from "vitest"

import type { TingeeApiTransactionRecord } from "./client"
import {
  isTingeeUrlValidation,
  maskCounterpartyAccount,
  MAX_TINGEE_SCRUB_DEPTH,
  normalizeTingeeApiTransaction,
  parseTingeeTransactionDate,
  parseTingeeWebhookPayload,
  scrubTingeeWebhookPayload,
  TingeeNormalizeError,
  verifyWebhookAgainstApiTransaction,
  type TingeeLinkMatchTarget,
} from "./normalize"

const ACB_LINK: TingeeLinkMatchTarget = {
  tingeeMerchantId: "1042",
  bankBin: "970416",
  accountNumber: "16888899",
  vaAccountNumber: "16888899",
  linkMode: "real_account",
}

const VCB_VA_LINK: TingeeLinkMatchTarget = {
  tingeeMerchantId: "1042",
  bankBin: "970436",
  accountNumber: "0011004455667",
  vaAccountNumber: "968600112233",
  linkMode: "va",
}

function makeApiTx(overrides: Partial<TingeeApiTransactionRecord> = {}): TingeeApiTransactionRecord {
  return {
    transactionId: "tx-uuid-acb-001",
    merchantId: 1042,
    shopId: 88,
    bankBin: "970416",
    code: "FT26296081245731",
    amount: 250000,
    type: "credit",
    content: "UNG HO GV2468AC",
    currency: "VND",
    accountNumber: "16888899",
    vaAccountNumber: "16888899",
    transactionDate: "20261217143015",
    billId: null,
    cashFlowSource: "bank-transfer",
    counterpartyName: "TRAN THI B",
    counterpartyAccountNumber: "012345678901",
    ...overrides,
  }
}

describe("Tingee webhook & API normalization", () => {
  it("normalizes ACB credit and debit transactions in Asia/Ho_Chi_Minh (UTC+7) and masks counterparty accounts", () => {
    const credit = normalizeTingeeApiTransaction(makeApiTx(), {
      webhookPayload: {
        clientId: "secret-client-id",
        transactionCode: "FT26296081245731",
        counterpartyAccountNumber: "012345678901",
      },
    })

    expect(credit.transactionId).toBe("tx-uuid-acb-001")
    expect(credit.providerTxId).toBe("tx-uuid-acb-001")
    expect(credit.bankReference).toBe("FT26296081245731")
    expect(credit.direction).toBe("in")
    expect(credit.asset).toBe("VND")
    expect(credit.amount).toBe(BigInt(250000))
    expect(credit.bookedAt.toISOString()).toBe("2026-12-17T07:30:15.000Z")
    expect(credit.bookedDateOnly).toBe(false)
    expect(credit.description).toBe("UNG HO GV2468AC")
    expect(credit.counterpartyName).toBe("TRAN THI B")
    expect(credit.counterpartyAccount).toBe("****8901")

    const serializedRaw = JSON.stringify(credit.raw)
    expect(serializedRaw).not.toContain("012345678901")
    expect(serializedRaw).not.toContain("secret-client-id")
    expect(serializedRaw).toContain("****8901")

    const debit = normalizeTingeeApiTransaction(
      makeApiTx({
        transactionId: "tx-uuid-acb-debit-002",
        type: "debit",
        amount: "1200000",
        content: "GIAI NGAN DOT 1",
      })
    )
    expect(debit.direction).toBe("out")
    expect(debit.amount).toBe(BigInt(1200000))
    expect(debit.description).toBe("GIAI NGAN DOT 1")
  })

  it("defaults omitted webhook type to credit ('in') per Tingee payment callback contract", () => {
    const parsed = parseTingeeWebhookPayload({
      transactionCode: "FT26296081245731",
      amount: 100000,
      content: "GV2468AC",
      bank: "ACB",
      accountNumber: "16888899",
      transactionDate: "20261217143015",
    })
    expect(parsed.direction).toBe("in")
    expect(parsed.bankBin).toBe("970416")
  })

  it("rejects cashFlowSource: 'card' and missing cashFlowSource on API transactions (zero custody)", () => {
    expect(() => normalizeTingeeApiTransaction(makeApiTx({ cashFlowSource: "card" }))).toThrowError(
      new TingeeNormalizeError("TINGEE_UNSUPPORTED_CASH_FLOW_SOURCE")
    )
    expect(() => normalizeTingeeApiTransaction(makeApiTx({ cashFlowSource: null }))).toThrowError(
      new TingeeNormalizeError("TINGEE_UNSUPPORTED_CASH_FLOW_SOURCE")
    )
    expect(() =>
      parseTingeeWebhookPayload({
        transactionCode: "FT1",
        amount: 100000,
        bank: "ACB",
        accountNumber: "16888899",
        transactionDate: "20261217143015",
        cashFlowSource: "card",
      })
    ).toThrowError(new TingeeNormalizeError("TINGEE_UNSUPPORTED_CASH_FLOW_SOURCE"))
  })

  it("rejects non-VND currencies", () => {
    expect(() => normalizeTingeeApiTransaction(makeApiTx({ currency: "USD" }))).toThrowError(
      new TingeeNormalizeError("TINGEE_UNSUPPORTED_CURRENCY")
    )
    expect(() => normalizeTingeeApiTransaction(makeApiTx({ currency: "" }))).toThrowError(
      new TingeeNormalizeError("TINGEE_UNSUPPORTED_CURRENCY")
    )
    expect(() =>
      parseTingeeWebhookPayload({
        transactionCode: "FT1",
        amount: 100000,
        bank: "ACB",
        accountNumber: "16888899",
        transactionDate: "20261217143015",
        currency: "USDT",
      })
    ).toThrowError(new TingeeNormalizeError("TINGEE_UNSUPPORTED_CURRENCY"))
  })

  it.each([0, -5000, 12.5, "0", "-100", "100.00", "10000000000000", ""])("rejects invalid amount %s", (badAmount) => {
    expect(() => normalizeTingeeApiTransaction(makeApiTx({ amount: badAmount as number | string }))).toThrowError(
      new TingeeNormalizeError("TINGEE_INVALID_AMOUNT")
    )
  })

  it("masks counterparty account numbers consistently with give.mask_account", () => {
    expect(maskCounterpartyAccount("012345678901")).toBe("****8901")
    expect(maskCounterpartyAccount("0123-4567-8901")).toBe("****8901")
    expect(maskCounterpartyAccount("AB9")).toBe("****AB9")
    expect(maskCounterpartyAccount("   ")).toBeNull()
    expect(maskCounterpartyAccount(null)).toBeNull()
  })

  it("recursively scrubs nested objects and additionalData arrays with a safe depth cap", () => {
    let deep: Record<string, unknown> = {
      secretToken: "deep-secret-never-keep",
      counterpartyAccountNumber: "012345678901",
    }
    for (let i = 0; i < MAX_TINGEE_SCRUB_DEPTH + 3; i += 1) {
      deep = { child: deep }
    }

    const scrubbed = scrubTingeeWebhookPayload({
      clientId: "top-client",
      secretToken: "top-secret",
      counterpartyAccountNumber: "012345678901",
      additionalData: [
        { name: "billId", value: "BILL-123" },
        { name: "counterpartyAccountNumber", value: "998877665544" },
        { key: "secretToken", value: "kv-secret-leak" },
        {
          nestedMeta: {
            clientId: "nested-client",
            webhookSecret: "nested-secret",
            senderAccount: "112233445566",
          },
        },
      ],
      deepTree: deep,
    })

    const serialized = JSON.stringify(scrubbed)
    expect(serialized).not.toContain("top-client")
    expect(serialized).not.toContain("nested-client")
    expect(serialized).not.toContain("top-secret")
    expect(serialized).not.toContain("kv-secret-leak")
    expect(serialized).not.toContain("nested-secret")
    expect(serialized).not.toContain("deep-secret-never-keep")
    expect(serialized).not.toContain("012345678901")
    expect(serialized).not.toContain("998877665544")
    expect(serialized).not.toContain("112233445566")
    expect(serialized).toContain("BILL-123")
    expect(serialized).toContain("****8901")
    expect(serialized).toContain("****5544")
    expect(serialized).toContain("****5566")
    expect(serialized).toContain("[TRUNCATED_DEPTH]")
  })

  it("parses UTC+7 compact and hyphenated transaction dates and rejects invalid dates", () => {
    expect(parseTingeeTransactionDate("20261217000000")?.toISOString()).toBe("2026-12-16T17:00:00.000Z")
    expect(parseTingeeTransactionDate("2026-12-17 14:30:15")?.toISOString()).toBe("2026-12-17T07:30:15.000Z")
    expect(parseTingeeTransactionDate("20260230120000")).toBeNull()
    expect(parseTingeeTransactionDate("1734404400")).toBeNull()
  })

  it("detects url-validation challenges from header or body without swallowing payment callbacks", () => {
    expect(isTingeeUrlValidation(new Headers({ "webhook-type": "url-validation" }), {})).toBe(true)
    expect(isTingeeUrlValidation({}, { event: "url-validation", plainToken: "abc" })).toBe(true)
    expect(isTingeeUrlValidation({}, { plainToken: "abc" })).toBe(true)
    expect(isTingeeUrlValidation({}, { transactionCode: "FT1", amount: 10000 })).toBe(false)
    expect(
      isTingeeUrlValidation(new Headers({ "webhook-type": "url-validation" }), {
        transactionCode: "FT1",
        amount: 10000,
      })
    ).toBe(false)
  })
})

describe("verifyWebhookAgainstApiTransaction", () => {
  const baseWebhook = parseTingeeWebhookPayload({
    transactionCode: "FT26296081245731",
    amount: 250000,
    content: "UNG HO GV2468AC",
    bank: "ACB",
    accountNumber: "16888899",
    transactionDate: "20261217143015",
    type: "credit",
  })

  it("succeeds when all financial, merchant, account, and content fields match (real_account & VA modes)", () => {
    expect(verifyWebhookAgainstApiTransaction(baseWebhook, makeApiTx(), ACB_LINK)).toEqual({ ok: true })

    const vcbWebhook = parseTingeeWebhookPayload({
      transactionCode: "FT99887766",
      amount: 300000,
      content: "GV9988AC",
      bank: "Vietcombank",
      accountNumber: "0011004455667",
      vaAccountNumber: "968600112233",
      transactionDate: "20261217143015",
      type: "credit",
    })
    const vcbApi = makeApiTx({
      bankBin: "970436",
      code: "FT99887766",
      amount: 300000,
      content: "GV9988AC",
      accountNumber: "0011004455667",
      vaAccountNumber: "968600112233",
    })
    expect(verifyWebhookAgainstApiTransaction(vcbWebhook, vcbApi, VCB_VA_LINK)).toEqual({ ok: true })

    // Descriptions > 1,000 chars compare untruncated rawContent before storage slicing.
    const longContent = `${"NOI DUNG CHUYEN KHOAN ".repeat(55)}GV2468AC`
    const longWebhook = parseTingeeWebhookPayload({
      transactionCode: "FT26296081245731",
      amount: 250000,
      content: longContent,
      bank: "ACB",
      accountNumber: "1688-8899",
      transactionDate: "20261217143015",
      type: "credit",
    })
    expect(longWebhook.content?.length).toBe(1000)
    expect(verifyWebhookAgainstApiTransaction(longWebhook, makeApiTx({ content: longContent }), ACB_LINK)).toEqual({
      ok: true,
    })
  })

  it("returns explicit mismatch reason when any critical field diverges", () => {
    expect(verifyWebhookAgainstApiTransaction(baseWebhook, makeApiTx({ cashFlowSource: "card" }), ACB_LINK)).toEqual({
      ok: false,
      reason: "TINGEE_UNSUPPORTED_CASH_FLOW_SOURCE",
    })

    expect(verifyWebhookAgainstApiTransaction(baseWebhook, makeApiTx({ currency: "EUR" }), ACB_LINK)).toEqual({
      ok: false,
      reason: "TINGEE_UNSUPPORTED_CURRENCY",
    })

    expect(verifyWebhookAgainstApiTransaction(baseWebhook, makeApiTx({ amount: 250001 }), ACB_LINK)).toEqual({
      ok: false,
      reason: "TINGEE_MISMATCH_AMOUNT",
    })

    expect(verifyWebhookAgainstApiTransaction(baseWebhook, makeApiTx({ type: "debit" }), ACB_LINK)).toEqual({
      ok: false,
      reason: "TINGEE_MISMATCH_DIRECTION",
    })

    expect(verifyWebhookAgainstApiTransaction(baseWebhook, makeApiTx({ merchantId: 9999 }), ACB_LINK)).toEqual({
      ok: false,
      reason: "TINGEE_MISMATCH_MERCHANT",
    })

    expect(verifyWebhookAgainstApiTransaction(baseWebhook, makeApiTx({ bankBin: "970423" }), ACB_LINK)).toEqual({
      ok: false,
      reason: "TINGEE_MISMATCH_BANK_BIN",
    })

    expect(verifyWebhookAgainstApiTransaction(baseWebhook, makeApiTx({ code: "FT_OTHER" }), ACB_LINK)).toEqual({
      ok: false,
      reason: "TINGEE_MISMATCH_CODE",
    })

    expect(
      verifyWebhookAgainstApiTransaction(
        baseWebhook,
        makeApiTx({ accountNumber: "99999999", vaAccountNumber: "99999999" }),
        ACB_LINK
      )
    ).toEqual({ ok: false, reason: "TINGEE_MISMATCH_ACCOUNT" })

    expect(
      verifyWebhookAgainstApiTransaction(baseWebhook, makeApiTx({ content: "UNG HO GV_DIFFERENT" }), ACB_LINK)
    ).toEqual({ ok: false, reason: "TINGEE_MISMATCH_CONTENT" })
  })
})
