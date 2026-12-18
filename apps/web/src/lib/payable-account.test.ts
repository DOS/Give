import { describe, expect, it } from "vitest"

import { resolvePayableBankAccount } from "./payable-account"

describe("resolvePayableBankAccount (DOS/Give#863)", () => {
  it("routes to tingee_va_account_number and marks automated receiving number when link_mode is va", () => {
    expect(
      resolvePayableBankAccount({
        bank_bin: " 970422 ",
        account_number: " 0123456789 ",
        account_name: "NGUYEN VAN A",
        tingee_va_account_number: " VQR963388001 ",
        tingee_link_mode: "va",
      })
    ).toEqual({
      bankBin: "970422",
      accountNumber: "VQR963388001",
      accountName: "NGUYEN VAN A",
      isAutomatedReceivingNumber: true,
    })
  })

  it("keeps real account_number for real_account mode, null/undefined (pre-migration), and blank VA", () => {
    for (const overrides of [
      { tingee_va_account_number: "0123456789", tingee_link_mode: "real_account" as const },
      { tingee_va_account_number: "VQR963388001", tingee_link_mode: "real_account" as const },
      { tingee_va_account_number: null, tingee_link_mode: "va" as const },
      { tingee_va_account_number: "   ", tingee_link_mode: "va" as const },
      { tingee_va_account_number: null, tingee_link_mode: null },
      {},
    ]) {
      expect(
        resolvePayableBankAccount({
          bank_bin: "970416",
          account_number: "0123456789",
          account_name: "NGUYEN VAN A",
          ...overrides,
        })
      ).toEqual({
        bankBin: "970416",
        accountNumber: "0123456789",
        accountName: "NGUYEN VAN A",
        isAutomatedReceivingNumber: false,
      })
    }
  })

  it("treats matching va_account_number and real account_number (e.g. OCB corporate) as non-separate receiving number", () => {
    expect(
      resolvePayableBankAccount({
        bank_bin: "970448",
        account_number: "0123456789",
        account_name: "CONG TY A",
        tingee_va_account_number: "0123456789",
        tingee_link_mode: "va",
      })
    ).toEqual({
      bankBin: "970448",
      accountNumber: "0123456789",
      accountName: "CONG TY A",
      isAutomatedReceivingNumber: false,
    })
  })
})
