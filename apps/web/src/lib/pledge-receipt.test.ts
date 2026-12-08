import { describe, expect, it } from "vitest"

import {
  ANONYMOUS_RECEIPT_DONOR_LABEL,
  buildPledgeReceiptModel,
  DEFAULT_REWARD_RECEIPT_LABEL,
  isPledgeReceiptEligible,
  NO_REWARD_RECEIPT_LABEL,
  NON_PUBLIC_STATEMENT_NOTE,
  NON_TAX_INVOICE_DISCLAIMER,
  OVERPAYMENT_BALANCE_UNAVAILABLE_NOTE,
  resolvePledgeReceiptBackerDisplay,
  resolvePledgeThankYouAmount,
  VERIFIED_PLEDGE_RECEIPT_SUBTITLE,
  VERIFIED_RECEIPT_STATUS_LABEL,
  VERIFIED_RECEIPT_TITLE,
  type PledgeReceiptInput,
} from "./pledge-receipt"

function baseInput(overrides: Partial<PledgeReceiptInput> = {}): PledgeReceiptInput {
  return {
    status: "paid",
    intendedAmount: 350_000,
    receivedAmount: 350_000,
    referenceCode: "gvbk2345",
    createdAt: "2026-11-10T02:15:00.000Z",
    issuedAt: "2026-11-10T03:30:00.000Z",
    backerName: "Nguyễn Minh",
    isAnonymous: false,
    hasRewardTier: true,
    rewardTierTitle: "Bản sớm",
    estimatedDelivery: "2027-03-01",
    balance: { refundedAmount: 0, refundOwedAmount: 0 },
    campaign: {
      title: "Đèn gỗ thủ công",
      slug: "den-go",
      status: "succeeded",
      type: "back",
    },
    organizer: {
      displayName: "Xưởng Đèn Gỗ",
      verified: true,
    },
    origin: "https://give.vn",
    ...overrides,
  }
}

describe("isPledgeReceiptEligible (DOS/Give#406)", () => {
  it("unlocks only when status is paid and receivedAmount is a positive whole-VND safe integer", () => {
    expect(isPledgeReceiptEligible({ status: "paid", receivedAmount: 1 })).toBe(true)
    expect(isPledgeReceiptEligible({ status: "paid", receivedAmount: 350_000 })).toBe(true)
    expect(isPledgeReceiptEligible({ status: "paid", receivedAmount: "500000" })).toBe(true)
  })

  it("rejects all non-paid pledge statuses regardless of receivedAmount", () => {
    for (const status of [
      "pledged",
      "payment_due",
      "partially_paid",
      "refund_due",
      "refunded",
      "lapsed",
      "cancelled",
      "received",
      "awaiting_transfer",
      "",
    ]) {
      expect(isPledgeReceiptEligible({ status, receivedAmount: 350_000 })).toBe(false)
    }
  })

  it("rejects zero, negative, fractional, non-decimal, unsafe, NaN, and nullish amounts even when paid", () => {
    for (const amount of [
      0,
      -1000,
      0.5,
      350_000.5,
      Number.MAX_SAFE_INTEGER + 1,
      "0",
      "0.5",
      "0x10",
      "1e5",
      "-100",
      "",
      "   ",
      Number.NaN,
      Number.POSITIVE_INFINITY,
      null,
      undefined,
    ]) {
      expect(isPledgeReceiptEligible({ status: "paid", receivedAmount: amount })).toBe(false)
    }
  })
})

describe("resolvePledgeReceiptBackerDisplay (DOS/Give#406)", () => {
  it("fails closed to 'Ẩn danh' when isAnonymous is true, undefined, or null", () => {
    expect(resolvePledgeReceiptBackerDisplay({ backerName: "Nguyễn Minh", isAnonymous: true })).toBe(
      ANONYMOUS_RECEIPT_DONOR_LABEL
    )
    expect(resolvePledgeReceiptBackerDisplay({ backerName: "Nguyễn Minh", isAnonymous: undefined })).toBe(
      ANONYMOUS_RECEIPT_DONOR_LABEL
    )
    expect(resolvePledgeReceiptBackerDisplay({ backerName: "Nguyễn Minh", isAnonymous: null })).toBe(
      ANONYMOUS_RECEIPT_DONOR_LABEL
    )
  })

  it("returns trimmed display name when isAnonymous is explicitly false and null when blank", () => {
    expect(resolvePledgeReceiptBackerDisplay({ backerName: "  Nguyễn Minh  ", isAnonymous: false })).toBe("Nguyễn Minh")
    expect(resolvePledgeReceiptBackerDisplay({ backerName: "   ", isAnonymous: false })).toBeNull()
    expect(resolvePledgeReceiptBackerDisplay({ backerName: null, isAnonymous: false })).toBeNull()
  })
})

describe("resolvePledgeThankYouAmount (DOS/Give#406)", () => {
  it("returns verified net contribution for paid pledges and never overstates overpaid transfers", () => {
    expect(
      resolvePledgeThankYouAmount({
        status: "paid",
        intendedAmount: 350_000,
        receivedAmount: 350_000,
        balance: { refundedAmount: 0, refundOwedAmount: 0 },
      })
    ).toBe(350_000)

    // Overpaid, excess still owed back
    expect(
      resolvePledgeThankYouAmount({
        status: "paid",
        intendedAmount: 350_000,
        receivedAmount: 500_000,
        balance: { refundedAmount: 0, refundOwedAmount: 150_000 },
      })
    ).toBe(350_000)

    // Overpaid, partially refunded
    expect(
      resolvePledgeThankYouAmount({
        status: "paid",
        intendedAmount: 350_000,
        receivedAmount: 500_000,
        balance: { refundedAmount: 100_000, refundOwedAmount: 50_000 },
      })
    ).toBe(350_000)

    // Overpaid, fully refunded
    expect(
      resolvePledgeThankYouAmount({
        status: "paid",
        intendedAmount: 350_000,
        receivedAmount: 500_000,
        balance: { refundedAmount: 150_000, refundOwedAmount: 0 },
      })
    ).toBe(350_000)

    // Overpaid when balance lookup failed: caps at intendedAmount instead of overstating gross transfer
    expect(
      resolvePledgeThankYouAmount({
        status: "paid",
        intendedAmount: 350_000,
        receivedAmount: 500_000,
        balance: null,
      })
    ).toBe(350_000)
  })

  it("returns null for non-paid statuses, non-positive amounts, status drift, or fully refunded net zero", () => {
    for (const status of [
      "pledged",
      "payment_due",
      "partially_paid",
      "refund_due",
      "refunded",
      "lapsed",
      "cancelled",
    ]) {
      expect(resolvePledgeThankYouAmount({ status, intendedAmount: 350_000, receivedAmount: 350_000 })).toBeNull()
    }
    expect(resolvePledgeThankYouAmount({ status: "paid", intendedAmount: 350_000, receivedAmount: 0 })).toBeNull()
    expect(
      resolvePledgeThankYouAmount({
        status: "paid",
        intendedAmount: 350_000,
        receivedAmount: 350_000,
        balance: { status: "refund_due", receivedAmount: 350_000, refundedAmount: 0, refundOwedAmount: 350_000 },
      })
    ).toBeNull()
    expect(
      resolvePledgeThankYouAmount({
        status: "paid",
        intendedAmount: 350_000,
        receivedAmount: 350_000,
        balance: { refundedAmount: 350_000, refundOwedAmount: 0 },
      })
    ).toBeNull()
  })

  it("handles digit-string amounts, snapshot mismatch, and zero/nullish overpaid balances without overstating net contribution", () => {
    expect(
      resolvePledgeThankYouAmount({
        status: "paid",
        intendedAmount: "350000",
        receivedAmount: "500000",
        balance: { status: "paid", receivedAmount: "500000", refundedAmount: "100000", refundOwedAmount: "50000" },
      })
    ).toBe(350_000)

    // Snapshot mismatch: query 1 saw 350k, query 2 saw 500k + 150k owed -> must NOT fabricate 350k - 150k = 200k
    expect(
      resolvePledgeThankYouAmount({
        status: "paid",
        intendedAmount: 350_000,
        receivedAmount: 350_000,
        balance: { status: "paid", receivedAmount: 500_000, refundedAmount: 0, refundOwedAmount: 150_000 },
      })
    ).toBe(350_000)

    // Overpaid with zero or nullish balance fields -> must NOT overstate gross 500k
    for (const balance of [
      { refundedAmount: 0, refundOwedAmount: 0 },
      { refundedAmount: null, refundOwedAmount: null },
      { refundedAmount: 50_000, refundOwedAmount: 0 },
    ]) {
      expect(
        resolvePledgeThankYouAmount({
          status: "paid",
          intendedAmount: 350_000,
          receivedAmount: 500_000,
          balance,
        })
      ).toBe(350_000)
    }
  })
})

describe("buildPledgeReceiptModel (DOS/Give#406)", () => {
  it("builds a complete verified pledge receipt model for a paid backer on a public campaign", () => {
    const model = buildPledgeReceiptModel(baseInput())

    expect(model).not.toBeNull()
    expect(model!.title).toBe(VERIFIED_RECEIPT_TITLE)
    expect(model!.subtitle).toBe(VERIFIED_PLEDGE_RECEIPT_SUBTITLE)
    expect(model!.statusLabel).toBe(VERIFIED_RECEIPT_STATUS_LABEL)
    expect(model!.referenceCode).toBe("GVBK2345")
    expect(model!.intendedAmount).toBe(350_000)
    expect(model!.intendedAmountText).toContain("350.000")
    expect(model!.receivedAmount).toBe(350_000)
    expect(model!.receivedAmountText).toContain("350.000")
    expect(model!.hasRefundDisclosure).toBe(false)
    expect(model!.refundedAmount).toBeNull()
    expect(model!.refundOwedAmount).toBeNull()
    expect(model!.netContributionAmount).toBeNull()
    expect(model!.overpaymentBalanceUnavailable).toBe(false)
    expect(model!.campaignTitle).toBe("Đèn gỗ thủ công")
    expect(model!.campaignTypeLabel).toBe("Dự án")
    expect(model!.isCampaignPublic).toBe(true)
    expect(model!.organizerName).toBe("Xưởng Đèn Gỗ")
    expect(model!.organizerVerified).toBe(true)
    expect(model!.backerDisplayLabel).toBe("Nguyễn Minh")
    expect(model!.rewardTierLabel).toBe("Bản sớm")
    expect(model!.estimatedDeliveryLabel).toBe("Tháng 3/2027")
    expect(model!.createdAtText).toMatch(/09:15.*10\/11\/2026/)
    expect(model!.issuedAtText).toMatch(/10:30.*10\/11\/2026/)
    expect(model!.statementLink).toEqual({
      path: "/campaigns/den-go/statement",
      url: "https://give.vn/campaigns/den-go/statement",
    })
    expect(model!.nonPublicStatementNote).toBeNull()
    expect(model!.disclaimer).toBe(NON_TAX_INVOICE_DISCLAIMER)
    expect(model!.disclaimer).toContain("không phải hóa đơn tài chính")
    expect(model!.disclaimer).toContain("khấu trừ thuế")
  })

  it("honestly discloses overpayment, refunded, refund-owed, and net contribution when balance has refund adjustments", () => {
    // Partial refund with remaining refund owed
    const partial = buildPledgeReceiptModel(
      baseInput({
        intendedAmount: 350_000,
        receivedAmount: 500_000,
        balance: { refundedAmount: 100_000, refundOwedAmount: 50_000 },
      })
    )
    expect(partial).not.toBeNull()
    expect(partial!.hasRefundDisclosure).toBe(true)
    expect(partial!.intendedAmount).toBe(350_000)
    expect(partial!.receivedAmount).toBe(500_000)
    expect(partial!.refundedAmount).toBe(100_000)
    expect(partial!.refundedAmountText).toContain("100.000")
    expect(partial!.refundOwedAmount).toBe(50_000)
    expect(partial!.refundOwedAmountText).toContain("50.000")
    expect(partial!.netContributionAmount).toBe(350_000)
    expect(partial!.netContributionAmountText).toContain("350.000")

    // Refund owed only
    const owedOnly = buildPledgeReceiptModel(
      baseInput({
        intendedAmount: 350_000,
        receivedAmount: 500_000,
        balance: { refundedAmount: 0, refundOwedAmount: 150_000 },
      })
    )
    expect(owedOnly!.hasRefundDisclosure).toBe(true)
    expect(owedOnly!.refundedAmount).toBeNull()
    expect(owedOnly!.refundOwedAmount).toBe(150_000)
    expect(owedOnly!.netContributionAmount).toBe(350_000)

    // Fully refunded excess
    const refundedOnly = buildPledgeReceiptModel(
      baseInput({
        intendedAmount: 350_000,
        receivedAmount: 500_000,
        balance: { refundedAmount: 150_000, refundOwedAmount: 0 },
      })
    )
    expect(refundedOnly!.hasRefundDisclosure).toBe(true)
    expect(refundedOnly!.refundedAmount).toBe(150_000)
    expect(refundedOnly!.refundOwedAmount).toBeNull()
    expect(refundedOnly!.netContributionAmount).toBe(350_000)
  })

  it("flags unavailable balance honestly when overpaid and balance is null, nullish, zero, or inconsistent (never fabricates refund totals)", () => {
    for (const balance of [
      null,
      { refundedAmount: null, refundOwedAmount: null },
      { refundedAmount: 0, refundOwedAmount: 0 },
      { refundedAmount: 50_000, refundOwedAmount: 0 },
      { status: "paid", receivedAmount: 600_000, refundedAmount: 0, refundOwedAmount: 250_000 },
    ]) {
      const model = buildPledgeReceiptModel(
        baseInput({
          intendedAmount: 350_000,
          receivedAmount: 500_000,
          balance,
        })
      )
      expect(model).not.toBeNull()
      expect(model!.hasRefundDisclosure).toBe(false)
      expect(model!.refundedAmount).toBeNull()
      expect(model!.refundOwedAmount).toBeNull()
      expect(model!.netContributionAmount).toBeNull()
      expect(model!.overpaymentBalanceUnavailable).toBe(true)
      expect(model!.overpaymentBalanceUnavailableNote).toBe(OVERPAYMENT_BALANCE_UNAVAILABLE_NOTE)
    }
  })

  it("fails closed on balance status drift and avoids cross-snapshot subtraction on received_amount drift", () => {
    // Status drifted out of paid between pledge query and balance query
    expect(
      buildPledgeReceiptModel(
        baseInput({
          balance: { status: "refund_due", receivedAmount: 350_000, refundedAmount: 0, refundOwedAmount: 350_000 },
        })
      )
    ).toBeNull()

    // Query 1 saw 350k, query 2 saw 500k + 150k owed -> must NOT fabricate net 200k
    const drifted = buildPledgeReceiptModel(
      baseInput({
        intendedAmount: 350_000,
        receivedAmount: 350_000,
        balance: { status: "paid", receivedAmount: 500_000, refundedAmount: 0, refundOwedAmount: 150_000 },
      })
    )
    expect(drifted).not.toBeNull()
    expect(drifted!.hasRefundDisclosure).toBe(false)
    expect(drifted!.netContributionAmount).toBeNull()
    expect(drifted!.refundOwedAmount).toBeNull()
  })

  it("discloses partial refunds even when receivedAmount equals intendedAmount (overpaid === 0) and accepts digit-string amounts", () => {
    const model = buildPledgeReceiptModel(
      baseInput({
        intendedAmount: "350000",
        receivedAmount: "350000",
        balance: { status: "paid", receivedAmount: "350000", refundedAmount: "50000", refundOwedAmount: "0" },
      })
    )
    expect(model).not.toBeNull()
    expect(model!.hasRefundDisclosure).toBe(true)
    expect(model!.refundedAmount).toBe(50_000)
    expect(model!.refundOwedAmount).toBeNull()
    expect(model!.netContributionAmount).toBe(300_000)
  })

  it("omits netContributionAmount instead of printing a negative figure if balance refund totals exceed received", () => {
    const model = buildPledgeReceiptModel(
      baseInput({
        intendedAmount: 350_000,
        receivedAmount: 350_000,
        balance: { refundedAmount: 300_000, refundOwedAmount: 100_000 },
      })
    )
    expect(model).not.toBeNull()
    expect(model!.hasRefundDisclosure).toBe(true)
    expect(model!.netContributionAmount).toBeNull()
    expect(model!.netContributionAmountText).toBeNull()
  })

  it("fails closed on anonymity and never leaks backer name when isAnonymous is not explicitly false", () => {
    for (const isAnonymous of [true, undefined, null]) {
      const model = buildPledgeReceiptModel(baseInput({ backerName: "Secret Backer", isAnonymous }))
      expect(model).not.toBeNull()
      expect(model!.backerDisplayLabel).toBe(ANONYMOUS_RECEIPT_DONOR_LABEL)
    }
  })

  it("withholds statement link and organizer info for non-public or malformed-slug campaigns", () => {
    for (const status of ["draft", "in_review", "changes_requested", "approved", "suspended", "cancelled"]) {
      const model = buildPledgeReceiptModel(
        baseInput({
          campaign: { title: "Dự án tạm dừng", slug: "tam-dung", status, type: "back" },
          organizer: { displayName: "Hidden Organizer", verified: true },
        })
      )
      expect(model).not.toBeNull()
      expect(model!.isCampaignPublic).toBe(false)
      expect(model!.statementLink).toBeNull()
      expect(model!.organizerName).toBeNull()
      expect(model!.organizerVerified).toBe(false)
      expect(model!.nonPublicStatementNote).toBe(NON_PUBLIC_STATEMENT_NOTE)
    }

    for (const slug of ["", "Den-Go", "../admin", "den go", "a/b", "javascript:alert(1)"]) {
      const model = buildPledgeReceiptModel(
        baseInput({
          campaign: { title: "Dự án mẫu", slug, status: "succeeded", type: "back" },
          organizer: { displayName: "Hidden Organizer", verified: true },
        })
      )
      expect(model).not.toBeNull()
      expect(model!.isCampaignPublic).toBe(false)
      expect(model!.statementLink).toBeNull()
      expect(model!.organizerName).toBeNull()
    }
  })

  it("handles no-reward pledges, missing tier titles, and invalid timestamps gracefully", () => {
    const noReward = buildPledgeReceiptModel(
      baseInput({
        hasRewardTier: false,
        rewardTierTitle: "Should Not Render",
        estimatedDelivery: "2027-03-01",
        createdAt: "invalid-date",
        issuedAt: "bad-date",
      })
    )
    expect(noReward!.rewardTierLabel).toBe(NO_REWARD_RECEIPT_LABEL)
    expect(noReward!.estimatedDeliveryLabel).toBeNull()
    expect(noReward!.createdAtText).toBe("—")
    expect(noReward!.issuedAtText).toBeNull()

    const fallbackTier = buildPledgeReceiptModel(
      baseInput({
        hasRewardTier: true,
        rewardTierTitle: "   ",
        estimatedDelivery: null,
      })
    )
    expect(fallbackTier!.rewardTierLabel).toBe(DEFAULT_REWARD_RECEIPT_LABEL)
    expect(fallbackTier!.estimatedDeliveryLabel).toBeNull()
  })

  it("returns null for ineligible statuses, non-positive received amounts, or missing identifiers", () => {
    for (const status of [
      "pledged",
      "payment_due",
      "partially_paid",
      "refund_due",
      "refunded",
      "lapsed",
      "cancelled",
    ]) {
      expect(buildPledgeReceiptModel(baseInput({ status }))).toBeNull()
    }
    expect(buildPledgeReceiptModel(baseInput({ receivedAmount: 0 }))).toBeNull()
    expect(buildPledgeReceiptModel(baseInput({ referenceCode: "   " }))).toBeNull()
    expect(buildPledgeReceiptModel(baseInput({ campaign: null }))).toBeNull()
    expect(
      buildPledgeReceiptModel(
        baseInput({ campaign: { title: "  ", slug: "den-go", status: "succeeded", type: "back" } })
      )
    ).toBeNull()
  })
})
