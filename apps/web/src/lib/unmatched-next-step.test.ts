import { describe, expect, it } from "vitest"

import { computeUnmatchedNextStep, type UnmatchedNextStepHealthInput } from "./unmatched-next-step"

const CAMPAIGN_ID = "22222222-2222-4222-8222-222222222222"
const CAMPAIGN_SLUG = "quy-hoc-bong-mua-thu"

function makeHealth(overrides: Partial<UnmatchedNextStepHealthInput> = {}): UnmatchedNextStepHealthInput {
  return {
    unmatchedCount: 0,
    unmatchedAmountVnd: 0,
    suggestedReadyCount: 0,
    afterCloseCount: 0,
    returnedCount: 0,
    returnedAmountVnd: 0,
    blockedCount: 0,
    isTruncated: false,
    maxRows: 5_000,
    totalsSource: "ledger",
    ...overrides,
  }
}

describe("computeUnmatchedNextStep (DOS/Give#1073)", () => {
  it("prioritizes batch_ready over returned_review and manual_pending, linking to #smart-reconcile", () => {
    const step = computeUnmatchedNextStep({
      campaignId: CAMPAIGN_ID,
      campaignSlug: CAMPAIGN_SLUG,
      isPublic: true,
      health: makeHealth({
        unmatchedCount: 5,
        unmatchedAmountVnd: 2_500_000,
        suggestedReadyCount: 3,
        returnedCount: 1,
        returnedAmountVnd: 300_000,
        blockedCount: 1,
      }),
      batchEligibleCount: 2,
      batchEligibleAmountVnd: 1_200_000n,
      collisionCount: 1,
    })

    expect(step.kind).toBe("batch_ready")
    expect(step.tone).toBe("brand")
    expect(step.primary.href).toBe("#smart-reconcile")
    expect(step.title).toContain("2")
    expect(step.detail.replace(/\u00a0/g, " ")).toContain("1.200.000 ₫")
    expect(step.detail).toContain("không tự động khớp")
    expect(step.note).toContain("1 khoản giải trình bị đưa về")
    expect(step.note).toContain("1 khoản có xung đột gợi ý 1-1")
    expect(step.note).toContain("1 khoản bị chặn khớp")
    expect(step.secondary?.href).toBe(`/quan-ly/chien-dich/${CAMPAIGN_ID}/chua-khop?filter=returned#unmatched-heading`)
  })

  it("prioritizes returned_review when no batch-eligible items exist and links to ?filter=returned", () => {
    const step = computeUnmatchedNextStep({
      campaignId: CAMPAIGN_ID,
      campaignSlug: CAMPAIGN_SLUG,
      isPublic: true,
      health: makeHealth({
        unmatchedCount: 3,
        unmatchedAmountVnd: 900_000,
        returnedCount: 2,
        returnedAmountVnd: 400_000,
      }),
      batchEligibleCount: 0,
    })

    expect(step.kind).toBe("returned_review")
    expect(step.tone).toBe("warning")
    expect(step.primary.href).toBe(`/quan-ly/chien-dich/${CAMPAIGN_ID}/chua-khop?filter=returned#unmatched-heading`)
    expect(step.title).toContain("2")
    expect(step.detail.replace(/\u00a0/g, " ")).toContain("400.000 ₫")
    expect(step.note).toContain("Còn 1 khoản chờ khớp khác")
  })

  it("avoids redundant reload when already strictly filtered to ?filter=returned", () => {
    const step = computeUnmatchedNextStep({
      campaignId: CAMPAIGN_ID,
      campaignSlug: CAMPAIGN_SLUG,
      isPublic: true,
      health: makeHealth({
        unmatchedCount: 1,
        unmatchedAmountVnd: 150_000,
        returnedCount: 1,
        returnedAmountVnd: 150_000,
      }),
      batchEligibleCount: 0,
      filters: { filter: "returned", q: "", sort: "newest" },
    })

    expect(step.kind).toBe("returned_review")
    expect(step.primary.href).toBe("#unmatched-heading")
    expect(step.primary.label).toBe("Xem khoản bị đưa về")
  })

  it("re-applies clean ?filter=returned when search query q is also active", () => {
    const step = computeUnmatchedNextStep({
      campaignId: CAMPAIGN_ID,
      campaignSlug: CAMPAIGN_SLUG,
      isPublic: true,
      health: makeHealth({
        unmatchedCount: 2,
        returnedCount: 1,
      }),
      batchEligibleCount: 0,
      filters: { filter: "returned", q: "khong-ton-tai", sort: "newest" },
    })

    expect(step.kind).toBe("returned_review")
    expect(step.primary.href).toBe(`/quan-ly/chien-dich/${CAMPAIGN_ID}/chua-khop?filter=returned#unmatched-heading`)
  })

  it("returns manual_pending pointing to #unmatched-heading when unmatched items need manual pick", () => {
    const step = computeUnmatchedNextStep({
      campaignId: CAMPAIGN_ID,
      campaignSlug: CAMPAIGN_SLUG,
      isPublic: true,
      health: makeHealth({
        unmatchedCount: 4,
        unmatchedAmountVnd: 1_500_000,
        suggestedReadyCount: 1,
        afterCloseCount: 2,
        blockedCount: 1,
      }),
      batchEligibleCount: 0,
      collisionCount: 1,
      splitClusterCount: 2,
    })

    expect(step.kind).toBe("manual_pending")
    expect(step.tone).toBe("warning")
    expect(step.primary.href).toBe("#unmatched-heading")
    expect(step.title).toContain("4")
    expect(step.detail.replace(/\u00a0/g, " ")).toContain("1.500.000 ₫")
    expect(step.note).toContain("1 khoản có xung đột gợi ý 1-1")
    expect(step.note).toContain("2 khoản thuộc cụm chuyển tách nhỏ")
    expect(step.note).toContain("2 khoản tiền vào sau khi đóng")
    expect(step.note).toContain("1 khoản bị chặn khớp")
    expect(step.secondary?.href).toBe(`/quan-ly/chien-dich/${CAMPAIGN_ID}/chua-khop?filter=suggested#unmatched-heading`)
  })

  it("handles manual_pending when all remaining unmatched transactions are owner-mismatch blocked (#119/#148)", () => {
    const step = computeUnmatchedNextStep({
      campaignId: CAMPAIGN_ID,
      campaignSlug: CAMPAIGN_SLUG,
      isPublic: true,
      health: makeHealth({
        unmatchedCount: 2,
        unmatchedAmountVnd: 500_000,
        blockedCount: 2,
      }),
      batchEligibleCount: 0,
    })

    expect(step.kind).toBe("manual_pending")
    expect(step.tone).toBe("warning")
    expect(step.badgeLabel).toBe("Bị chặn khớp")
    expect(step.primary.href).toBe("#unmatched-heading")
    expect(step.detail).toContain("liên hệ Give hỗ trợ")
    expect(step.secondary).toBeUndefined()
  })

  it("returns all_clear with CTAs to /giai-ngan and public /sao-ke for public campaigns", () => {
    const step = computeUnmatchedNextStep({
      campaignId: CAMPAIGN_ID,
      campaignSlug: CAMPAIGN_SLUG,
      isPublic: true,
      health: makeHealth(),
      batchEligibleCount: 0,
    })

    expect(step.kind).toBe("all_clear")
    expect(step.tone).toBe("brand")
    expect(step.primary.href).toBe(`/quan-ly/chien-dich/${CAMPAIGN_ID}/giai-ngan`)
    expect(step.secondary?.href).toBe(`/chien-dich/${CAMPAIGN_SLUG}/sao-ke`)
    expect(step.title).toBe("Không còn giao dịch tiền vào chờ khớp")
    expect(step.note).toBeUndefined()
  })

  it("returns all_clear falling back to campaign management instead of public /sao-ke for non-public drafts", () => {
    const step = computeUnmatchedNextStep({
      campaignId: CAMPAIGN_ID,
      campaignSlug: CAMPAIGN_SLUG,
      isPublic: false,
      health: makeHealth(),
      batchEligibleCount: 0,
    })

    expect(step.kind).toBe("all_clear")
    expect(step.primary.href).toBe(`/quan-ly/chien-dich/${CAMPAIGN_ID}/giai-ngan`)
    expect(step.secondary?.href).toBe(`/quan-ly/chien-dich/${CAMPAIGN_ID}`)
  })

  it("softens all_clear wording when isTruncated is true so it never overclaims full-history completeness", () => {
    const step = computeUnmatchedNextStep({
      campaignId: CAMPAIGN_ID,
      campaignSlug: CAMPAIGN_SLUG,
      isPublic: true,
      health: makeHealth({
        unmatchedCount: 0,
        isTruncated: true,
        maxRows: 5_000,
      }),
      batchEligibleCount: 0,
    })

    expect(step.kind).toBe("all_clear")
    expect(step.tone).toBe("brand")
    expect(step.badgeLabel).toBe("Trong phạm vi đã tải")
    expect(step.title).toContain("trong phạm vi đã tải")
    expect(step.detail).toContain("5.000")
    expect(step.detail).not.toContain("Mọi khoản tiền vào tài khoản nhận đều đã được đối soát")
    expect(step.note).toContain("phạm vi giao dịch đã tải")
    expect(step.primary.href).toBe(`/quan-ly/chien-dich/${CAMPAIGN_ID}/giai-ngan`)
    expect(step.secondary?.href).toBe(`/chien-dich/${CAMPAIGN_SLUG}/sao-ke`)
  })

  it("appends '+' suffixes accurately across non-zero states when isTruncated is true", () => {
    const batchStep = computeUnmatchedNextStep({
      campaignId: CAMPAIGN_ID,
      campaignSlug: CAMPAIGN_SLUG,
      isPublic: true,
      health: makeHealth({
        unmatchedCount: 5_000,
        unmatchedAmountVnd: 99_000_000,
        isTruncated: true,
        totalsSource: "computed",
      }),
      batchEligibleCount: 12,
      batchEligibleAmountVnd: "2400000",
    })
    expect(batchStep.title).toContain("12+")
    expect(batchStep.detail.replace(/\u00a0/g, " ")).toContain("2.400.000 ₫+")

    const manualStep = computeUnmatchedNextStep({
      campaignId: CAMPAIGN_ID,
      campaignSlug: CAMPAIGN_SLUG,
      isPublic: true,
      health: makeHealth({
        unmatchedCount: 5_000,
        unmatchedAmountVnd: 99_000_000,
        isTruncated: true,
        totalsSource: "computed",
      }),
      batchEligibleCount: 0,
    })
    expect(manualStep.title).toContain("5.000+")
    expect(manualStep.detail.replace(/\u00a0/g, " ")).toContain("99.000.000 ₫+")

    // When ledger breakdown provides exact unmatched total, amount must not add '+'
    const ledgerManualStep = computeUnmatchedNextStep({
      campaignId: CAMPAIGN_ID,
      campaignSlug: CAMPAIGN_SLUG,
      isPublic: true,
      health: makeHealth({
        unmatchedCount: 5_000,
        unmatchedAmountVnd: 99_000_000,
        isTruncated: true,
        totalsSource: "ledger",
      }),
      batchEligibleCount: 0,
    })
    expect(ledgerManualStep.title).toContain("5.000+")
    expect(ledgerManualStep.detail.replace(/\u00a0/g, " ")).toContain("(tổng 99.000.000 ₫)")
  })

  it("clears stale narrowing filters on manual_pending while preserving non-default sort, and preserves sort on filter CTAs", () => {
    // 1. After resolving last returned item while URL still has ?filter=returned&sort=amount_desc
    const manualAfterReturned = computeUnmatchedNextStep({
      campaignId: CAMPAIGN_ID,
      campaignSlug: CAMPAIGN_SLUG,
      isPublic: true,
      health: makeHealth({
        unmatchedCount: 2,
        unmatchedAmountVnd: 600_000,
        suggestedReadyCount: 1,
      }),
      batchEligibleCount: 0,
      filters: { filter: "returned", q: "", sort: "amount_desc" },
    })
    expect(manualAfterReturned.kind).toBe("manual_pending")
    expect(manualAfterReturned.primary.href).toBe(
      `/quan-ly/chien-dich/${CAMPAIGN_ID}/chua-khop?sort=amount_desc#unmatched-heading`
    )
    expect(manualAfterReturned.secondary?.href).toBe(
      `/quan-ly/chien-dich/${CAMPAIGN_ID}/chua-khop?filter=suggested&sort=amount_desc#unmatched-heading`
    )

    // 2. All-blocked manual_pending with active search query resets narrowing filter and preserves sort
    const blockedWithQuery = computeUnmatchedNextStep({
      campaignId: CAMPAIGN_ID,
      campaignSlug: CAMPAIGN_SLUG,
      isPublic: true,
      health: makeHealth({
        unmatchedCount: 1,
        blockedCount: 1,
      }),
      batchEligibleCount: 0,
      filters: { filter: "all", q: "nguyen", sort: "oldest" },
    })
    expect(blockedWithQuery.primary.href).toBe(
      `/quan-ly/chien-dich/${CAMPAIGN_ID}/chua-khop?sort=oldest#unmatched-heading`
    )

    // 3. returned_review preserves non-default sort
    const returnedWithSort = computeUnmatchedNextStep({
      campaignId: CAMPAIGN_ID,
      campaignSlug: CAMPAIGN_SLUG,
      isPublic: true,
      health: makeHealth({
        unmatchedCount: 2,
        returnedCount: 1,
      }),
      batchEligibleCount: 0,
      filters: { filter: "all", q: "", sort: "amount_desc" },
    })
    expect(returnedWithSort.primary.href).toBe(
      `/quan-ly/chien-dich/${CAMPAIGN_ID}/chua-khop?filter=returned&sort=amount_desc#unmatched-heading`
    )

    // 4. Strict ?filter=suggested suppresses redundant secondary suggested filter CTA
    const strictSuggested = computeUnmatchedNextStep({
      campaignId: CAMPAIGN_ID,
      campaignSlug: CAMPAIGN_SLUG,
      isPublic: true,
      health: makeHealth({
        unmatchedCount: 2,
        suggestedReadyCount: 1,
      }),
      batchEligibleCount: 0,
      filters: { filter: "suggested", q: "", sort: "newest" },
    })
    expect(strictSuggested.secondary).toBeUndefined()
  })

  it("defensively sanitizes NaN/Infinity/negative inputs and falls back when public campaignSlug is empty", () => {
    const step = computeUnmatchedNextStep({
      campaignId: CAMPAIGN_ID,
      campaignSlug: "",
      isPublic: true,
      health: makeHealth({
        unmatchedCount: Number.NaN,
        unmatchedAmountVnd: -500,
        returnedCount: Number.NEGATIVE_INFINITY,
        blockedCount: -1,
        maxRows: 0,
      }),
      batchEligibleCount: -3,
      batchEligibleAmountVnd: "-1000",
    })

    expect(step.kind).toBe("all_clear")
    expect(step.primary.href).toBe(`/quan-ly/chien-dich/${CAMPAIGN_ID}/giai-ngan`)
    expect(step.secondary?.href).toBe(`/quan-ly/chien-dich/${CAMPAIGN_ID}`)
  })

  it("routes to blocked manual_pending instead of returned_review when all returned rows are simultaneously matchBlocked (DOS/Give#1083)", () => {
    // 1. All unmatched rows are both returned and blocked (inferred even without blockedReturnedCount)
    const allBlockedReturned = computeUnmatchedNextStep({
      campaignId: CAMPAIGN_ID,
      campaignSlug: CAMPAIGN_SLUG,
      isPublic: true,
      health: makeHealth({
        unmatchedCount: 2,
        unmatchedAmountVnd: 500_000,
        returnedCount: 2,
        returnedAmountVnd: 500_000,
        blockedCount: 2,
      }),
      batchEligibleCount: 0,
    })
    expect(allBlockedReturned.kind).toBe("manual_pending")
    expect(allBlockedReturned.badgeLabel).toBe("Bị chặn khớp")
    expect(allBlockedReturned.detail).toContain("liên hệ Give hỗ trợ")
    expect(allBlockedReturned.note).toContain("2 khoản giải trình bị đưa về")

    // 2. Mixed queue: only returned row is blocked while other unmatched rows remain actionable
    const mixedBlockedReturned = computeUnmatchedNextStep({
      campaignId: CAMPAIGN_ID,
      campaignSlug: CAMPAIGN_SLUG,
      isPublic: true,
      health: makeHealth({
        unmatchedCount: 3,
        unmatchedAmountVnd: 900_000,
        returnedCount: 1,
        returnedAmountVnd: 200_000,
        blockedCount: 1,
      }),
      batchEligibleCount: 0,
      blockedReturnedCount: 1,
    })
    expect(mixedBlockedReturned.kind).toBe("manual_pending")
    expect(mixedBlockedReturned.badgeLabel).toBe("Chờ khớp thủ công")
    expect(mixedBlockedReturned.note).toContain("1 khoản bị chặn khớp (gồm 1 khoản giải trình bị đưa về)")

    // 3. batch_ready when all returned rows are blocked suppresses misleading "cần khớp lại" secondary CTA
    const batchWithBlockedReturned = computeUnmatchedNextStep({
      campaignId: CAMPAIGN_ID,
      campaignSlug: CAMPAIGN_SLUG,
      isPublic: true,
      health: makeHealth({
        unmatchedCount: 3,
        unmatchedAmountVnd: 900_000,
        returnedCount: 1,
        returnedAmountVnd: 200_000,
        blockedCount: 1,
      }),
      batchEligibleCount: 2,
      batchEligibleAmountVnd: 700_000n,
      blockedReturnedCount: 1,
    })
    expect(batchWithBlockedReturned.kind).toBe("batch_ready")
    expect(batchWithBlockedReturned.secondary).toBeUndefined()
    expect(batchWithBlockedReturned.note).not.toContain("cần khớp lại")
    expect(batchWithBlockedReturned.note).toContain("1 khoản bị chặn khớp (gồm 1 khoản giải trình bị đưa về)")

    // 4. Partial overlap: 2 returned rows where 1 is blocked and 1 is actionable
    const partialBlockedReturned = computeUnmatchedNextStep({
      campaignId: CAMPAIGN_ID,
      campaignSlug: CAMPAIGN_SLUG,
      isPublic: true,
      health: makeHealth({
        unmatchedCount: 3,
        unmatchedAmountVnd: 900_000,
        returnedCount: 2,
        returnedAmountVnd: 600_000,
        blockedCount: 1,
      }),
      batchEligibleCount: 0,
      blockedReturnedCount: 1,
    })
    expect(partialBlockedReturned.kind).toBe("returned_review")
    expect(partialBlockedReturned.title).toContain("Khớp lại 1 khoản giải trình bị đưa về")
    expect(partialBlockedReturned.detail).toContain("Có 1 khoản từng được giải trình nhầm")
    expect(partialBlockedReturned.note).toContain("1 khoản bị chặn khớp (gồm 1 khoản giải trình bị đưa về)")
  })
})
