import { describe, expect, it } from "vitest"

import {
  ANONYMOUS_RECEIPT_DONOR_LABEL,
  buildDonationReceiptModel,
  buildPublicStatementVerificationLink,
  isDonationReceiptEligible,
  NON_PUBLIC_STATEMENT_NOTE,
  NON_TAX_INVOICE_DISCLAIMER,
  resolveReceiptDonorDisplay,
  VERIFIED_RECEIPT_STATUS_LABEL,
  VERIFIED_RECEIPT_TITLE,
  type DonationReceiptInput,
} from "./donation-receipt"

function baseInput(overrides: Partial<DonationReceiptInput> = {}): DonationReceiptInput {
  return {
    status: "received",
    receivedAmount: 250_000,
    referenceCode: "gvabcdefg",
    createdAt: "2026-11-10T02:15:00.000Z",
    issuedAt: "2026-11-10T03:30:00.000Z",
    planPeriod: null,
    viewerKind: "donor",
    donorName: "Nguyễn Minh",
    isAnonymous: false,
    campaign: {
      title: "Bữa trưa cho em",
      slug: "nuoi-em",
      status: "live",
      type: "give",
    },
    organizer: {
      displayName: "Quỹ Bữa Trưa",
      verified: true,
    },
    origin: "https://give.vn",
    ...overrides,
  }
}

describe("isDonationReceiptEligible (DOS/Give#395)", () => {
  it("unlocks only when status is received and receivedAmount is a positive finite number", () => {
    expect(isDonationReceiptEligible({ status: "received", receivedAmount: 1 })).toBe(true)
    expect(isDonationReceiptEligible({ status: "received", receivedAmount: 250_000 })).toBe(true)
    expect(isDonationReceiptEligible({ status: "received", receivedAmount: "500000" })).toBe(true)
  })

  it("rejects non-received statuses regardless of amount", () => {
    for (const status of ["awaiting_transfer", "pending", "expired", "cancelled", "refunded", "paid", ""]) {
      expect(isDonationReceiptEligible({ status, receivedAmount: 250_000 })).toBe(false)
    }
  })

  it("rejects zero, negative, fractional, hex, empty, NaN, and non-finite amounts even when status is received", () => {
    for (const amount of [
      0,
      -1000,
      0.4,
      10.5,
      "0",
      "0.1",
      "0x10",
      "1e5",
      "",
      "   ",
      Number.NaN,
      Number.POSITIVE_INFINITY,
      null,
      undefined,
    ]) {
      expect(isDonationReceiptEligible({ status: "received", receivedAmount: amount })).toBe(false)
    }
  })
})

describe("buildPublicStatementVerificationLink (DOS/Give#395)", () => {
  it("emits public statement path and absolute URL for public campaign statuses", () => {
    for (const status of ["live", "settling", "succeeded", "failed", "closed"]) {
      expect(buildPublicStatementVerificationLink({ slug: "nuoi-em", status }, "https://give.vn")).toEqual({
        path: "/campaigns/nuoi-em/statement",
        url: "https://give.vn/campaigns/nuoi-em/statement",
      })
    }
  })

  it("returns relative URL when origin is omitted or unsafe", () => {
    expect(buildPublicStatementVerificationLink({ slug: "nuoi-em", status: "live" })).toEqual({
      path: "/campaigns/nuoi-em/statement",
      url: "/campaigns/nuoi-em/statement",
    })
    expect(buildPublicStatementVerificationLink({ slug: "nuoi-em", status: "live" }, "javascript:alert(1)")).toEqual({
      path: "/campaigns/nuoi-em/statement",
      url: "/campaigns/nuoi-em/statement",
    })
  })

  it("blocks non-public, halted, cancelled, private, or unknown campaign statuses", () => {
    for (const status of ["draft", "in_review", "changes_requested", "approved", "suspended", "cancelled", "deleted"]) {
      expect(buildPublicStatementVerificationLink({ slug: "nuoi-em", status }, "https://give.vn")).toBeNull()
    }
    expect(buildPublicStatementVerificationLink(null, "https://give.vn")).toBeNull()
  })

  it("blocks malformed, uppercase, path-traversal, or overlong slugs", () => {
    for (const slug of ["", "Nuoi-Em", "../admin", "a/b", "nuoi em", "a".repeat(81), null]) {
      expect(buildPublicStatementVerificationLink({ slug, status: "live" }, "https://give.vn")).toBeNull()
    }
  })
})

describe("resolveReceiptDonorDisplay (DOS/Give#395)", () => {
  it("never exposes donor name for guest viewers even if passed", () => {
    expect(
      resolveReceiptDonorDisplay({ viewerKind: "guest", donorName: "Secret Guest", isAnonymous: false })
    ).toBeNull()
    expect(resolveReceiptDonorDisplay({ viewerKind: "guest", donorName: "Secret Guest", isAnonymous: true })).toBeNull()
  })

  it("strictly honors isAnonymous and fails closed when isAnonymous is undefined or null for signed-in donors", () => {
    expect(resolveReceiptDonorDisplay({ viewerKind: "donor", donorName: "Nguyễn Minh", isAnonymous: true })).toBe(
      ANONYMOUS_RECEIPT_DONOR_LABEL
    )
    expect(resolveReceiptDonorDisplay({ viewerKind: "donor", donorName: null, isAnonymous: true })).toBe(
      ANONYMOUS_RECEIPT_DONOR_LABEL
    )
    expect(resolveReceiptDonorDisplay({ viewerKind: "donor", donorName: "Nguyễn Minh", isAnonymous: undefined })).toBe(
      ANONYMOUS_RECEIPT_DONOR_LABEL
    )
    expect(resolveReceiptDonorDisplay({ viewerKind: "donor", donorName: "Nguyễn Minh", isAnonymous: null })).toBe(
      ANONYMOUS_RECEIPT_DONOR_LABEL
    )
  })

  it("shows trimmed display name for non-anonymous signed-in donors and null when empty", () => {
    expect(resolveReceiptDonorDisplay({ viewerKind: "donor", donorName: "  Nguyễn Minh  ", isAnonymous: false })).toBe(
      "Nguyễn Minh"
    )
    expect(resolveReceiptDonorDisplay({ viewerKind: "donor", donorName: "   ", isAnonymous: false })).toBeNull()
  })
})

describe("buildDonationReceiptModel (DOS/Give#395)", () => {
  it("builds a complete verified receipt view-model for a signed-in donor on a public campaign", () => {
    const model = buildDonationReceiptModel(baseInput({ planPeriod: "2026-11-01" }))

    expect(model).not.toBeNull()
    expect(model!.title).toBe(VERIFIED_RECEIPT_TITLE)
    expect(model!.statusLabel).toBe(VERIFIED_RECEIPT_STATUS_LABEL)
    expect(model!.referenceCode).toBe("GVABCDEFG")
    expect(model!.receivedAmount).toBe(250_000)
    expect(model!.receivedAmountText).toContain("250.000")
    expect(model!.campaignTitle).toBe("Bữa trưa cho em")
    expect(model!.campaignTypeLabel).toBe("Từ thiện")
    expect(model!.isCampaignPublic).toBe(true)
    expect(model!.organizerName).toBe("Quỹ Bữa Trưa")
    expect(model!.organizerVerified).toBe(true)
    expect(model!.donorDisplayLabel).toBe("Nguyễn Minh")
    expect(model!.planPeriodLabel).toBe("Tháng 11/2026")
    expect(model!.createdAtText).toMatch(/09:15.*10\/11\/2026/)
    expect(model!.issuedAtText).toMatch(/10:30.*10\/11\/2026/)
    expect(model!.statementLink).toEqual({
      path: "/campaigns/nuoi-em/statement",
      url: "https://give.vn/campaigns/nuoi-em/statement",
    })
    expect(model!.nonPublicStatementNote).toBeNull()
    expect(model!.disclaimer).toBe(NON_TAX_INVOICE_DISCLAIMER)
    expect(model!.disclaimer).toContain("không phải hóa đơn tài chính")
    expect(model!.disclaimer).toContain("khấu trừ thuế")
  })

  it("strips donor PII for guest viewers", () => {
    const model = buildDonationReceiptModel(
      baseInput({
        viewerKind: "guest",
        donorName: "Should Never Appear",
        isAnonymous: false,
      })
    )

    expect(model).not.toBeNull()
    expect(model!.donorDisplayLabel).toBeNull()
  })

  it("withholds statement link and organizer info when campaign is non-public", () => {
    const model = buildDonationReceiptModel(
      baseInput({
        campaign: { title: "Chiến dịch tạm dừng", slug: "tam-dung", status: "suspended", type: "give" },
        organizer: { displayName: "Hidden Organizer", verified: true },
      })
    )

    expect(model).not.toBeNull()
    expect(model!.isCampaignPublic).toBe(false)
    expect(model!.statementLink).toBeNull()
    expect(model!.organizerName).toBeNull()
    expect(model!.organizerVerified).toBe(false)
    expect(model!.nonPublicStatementNote).toBe(NON_PUBLIC_STATEMENT_NOTE)
  })

  it("returns null when ineligible or missing required identifiers", () => {
    expect(buildDonationReceiptModel(baseInput({ status: "awaiting_transfer" }))).toBeNull()
    expect(buildDonationReceiptModel(baseInput({ receivedAmount: 0 }))).toBeNull()
    expect(buildDonationReceiptModel(baseInput({ referenceCode: "   " }))).toBeNull()
    expect(buildDonationReceiptModel(baseInput({ campaign: null }))).toBeNull()
    expect(
      buildDonationReceiptModel(baseInput({ campaign: { title: "  ", slug: "nuoi-em", status: "live", type: "give" } }))
    ).toBeNull()
  })

  it("handles invalid timestamps, malformed plan periods, and back campaign types gracefully", () => {
    const model = buildDonationReceiptModel(
      baseInput({
        createdAt: "invalid-date",
        issuedAt: "bad-date",
        planPeriod: "2026-13-01",
        campaign: { title: "Dự án mẫu", slug: "du-an-mau", status: "live", type: "back" },
      })
    )

    expect(model).not.toBeNull()
    expect(model!.createdAtText).toBe("—")
    expect(model!.issuedAtText).toBeNull()
    expect(model!.planPeriodLabel).toBeNull()
    expect(model!.campaignTypeLabel).toBe("Dự án")

    for (const badPeriod of ["not-a-date", "2026-00-01", "2026-11-15"]) {
      expect(buildDonationReceiptModel(baseInput({ planPeriod: badPeriod }))?.planPeriodLabel).toBeNull()
    }
  })
})
