import { describe, expect, it, vi } from "vitest"

vi.mock("server-only", () => ({}))

import { TINGEE_ACB_BIN, TINGEE_BAOKIM_CODE, TINGEE_VIETINBANK_BIN } from "@/lib/tingee-banks"
import { ALL_LINKABLE_TINGEE_BANK_BINS } from "@/lib/tingee-public-copy"

import { getPublicTingeeRealtimeSummary } from "./public-copy"

describe("server/channels/tingee/public-copy (DOS/Give#886)", () => {
  it("fails closed to Safe Mode when Tingee credentials are missing", () => {
    const summary = getPublicTingeeRealtimeSummary({})
    expect(summary.isRealtimeEnabled).toBe(false)
    expect(summary.totalCount).toBe(0)
    expect(summary.infoTipText).toBeNull()
  })

  it("reflects Prod default (ACB only, 1 bank) when Tingee is configured and TINGEE_ENABLED_BANKS is unset", () => {
    const summary = getPublicTingeeRealtimeSummary({
      TINGEE_CLIENT_ID: "client_prod",
      TINGEE_SECRET_TOKEN: "secret_prod",
    })

    expect(summary.isRealtimeEnabled).toBe(true)
    expect(summary.totalCount).toBe(1)
    expect(summary.bankNames).toEqual(["ACB"])
    expect(summary.hasRealAccount).toBe(true)
    expect(summary.hasVa).toBe(false)
    expect(summary.scopePhrase).toBe("ngân hàng ACB")
    expect(summary.infoTipText).not.toContain("15 ngân hàng")
  })

  it("fails closed to Safe Mode when TINGEE_ENABLED_BANKS contains invalid or non-linkable BINs", () => {
    const invalidWallet = getPublicTingeeRealtimeSummary({
      TINGEE_CLIENT_ID: "client_prod",
      TINGEE_SECRET_TOKEN: "secret_prod",
      TINGEE_ENABLED_BANKS: `${TINGEE_ACB_BIN},${TINGEE_BAOKIM_CODE}`,
    })
    expect(invalidWallet.isRealtimeEnabled).toBe(false)
    expect(invalidWallet.totalCount).toBe(0)

    const invalidVietin = getPublicTingeeRealtimeSummary({
      TINGEE_CLIENT_ID: "client_prod",
      TINGEE_SECRET_TOKEN: "secret_prod",
      TINGEE_ENABLED_BANKS: TINGEE_VIETINBANK_BIN,
    })
    expect(invalidVietin.isRealtimeEnabled).toBe(false)
    expect(invalidVietin.totalCount).toBe(0)
  })

  it("reflects partial and full 15-bank TINGEE_ENABLED_BANKS rollouts dynamically", () => {
    const partial = getPublicTingeeRealtimeSummary({
      TINGEE_CLIENT_ID: "client_prod",
      TINGEE_SECRET_TOKEN: "secret_prod",
      TINGEE_ENABLED_BANKS: `${TINGEE_ACB_BIN},970423,970432`,
    })
    expect(partial.isRealtimeEnabled).toBe(true)
    expect(partial.totalCount).toBe(3)
    expect(partial.realAccountLabels).toEqual(["ACB", "TPBank"])
    expect(partial.vaLabels).toEqual(["VPBank (cá nhân)"])
    expect(partial.scopePhrase).toBe("3 ngân hàng")

    const full = getPublicTingeeRealtimeSummary({
      TINGEE_CLIENT_ID: "client_prod",
      TINGEE_SECRET_TOKEN: "secret_prod",
      TINGEE_ENABLED_BANKS: ALL_LINKABLE_TINGEE_BANK_BINS.join(","),
    })
    expect(full.isRealtimeEnabled).toBe(true)
    expect(full.totalCount).toBe(15)
    expect(full.realAccountCount).toBe(4)
    expect(full.vaCount).toBe(11)
    expect(full.scopePhrase).toBe("15 ngân hàng")
  })
})
