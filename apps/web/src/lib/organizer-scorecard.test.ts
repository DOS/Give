import { describe, expect, it } from "vitest"

import type { CampaignStatus } from "./campaigns"
import {
  computeOrganizerScorecard,
  isCompletedCampaignStatus,
  type ScorecardCampaignInput,
  type ScorecardMoneyTotals,
} from "./organizer-scorecard"

function totals(overrides: Partial<ScorecardMoneyTotals> = {}): ScorecardMoneyTotals {
  return {
    asset: "VND",
    paid_amount: 0,
    other_in_amount: 0,
    disbursed_amount: 0,
    unexplained_out_amount: 0,
    unexplained_out_count: 0,
    ...overrides,
  }
}

describe("computeOrganizerScorecard (DOS/Give#359)", () => {
  it("returns deterministic zero/empty state with null disbursement percentage when organizer has no campaigns", () => {
    const result = computeOrganizerScorecard([], new Map(), new Set())
    expect(result).toEqual({
      publicCampaignCount: 0,
      liveCampaignCount: 0,
      completedCampaignCount: 0,
      totalVerifiedRaisedVnd: 0,
      totalDisbursedVnd: 0,
      totalExplainedOutVnd: 0,
      totalUnexplainedOutCount: 0,
      disbursementsExplainedPercent: null,
      publishedImpactReportCount: 0,
      excludedNonVndCampaignCount: 0,
    })
  })

  it("computes verified raised funds (excluding other_in), completed count, explained %, and impact reports across public campaigns", () => {
    const campaigns: ScorecardCampaignInput[] = [
      { id: "c-live", status: "live" },
      { id: "c-closed", status: "closed" },
      { id: "c-succeeded", status: "succeeded" },
      { id: "c-failed", status: "failed" },
      { id: "c-settling", status: "settling" },
    ]
    const map = new Map<string, ScorecardMoneyTotals>([
      [
        "c-live",
        totals({
          paid_amount: 75_000_000,
          other_in_amount: 5_000_000, // organizer top-up / interest excluded
          disbursed_amount: 20_000_000,
          unexplained_out_amount: 0,
          unexplained_out_count: 0,
        }),
      ],
      [
        "c-closed",
        totals({
          paid_amount: 100_000_000,
          other_in_amount: 0,
          disbursed_amount: 80_000_000,
          unexplained_out_amount: 10_000_000,
          unexplained_out_count: 2,
        }),
      ],
      [
        "c-succeeded",
        totals({
          paid_amount: 55_000_000,
          other_in_amount: 0,
          disbursed_amount: 0,
          unexplained_out_amount: 0,
          unexplained_out_count: 0,
        }),
      ],
      [
        "c-failed",
        totals({
          paid_amount: 0,
          other_in_amount: 0,
          disbursed_amount: 0,
        }),
      ],
      [
        "c-settling",
        totals({
          paid_amount: 10_000_000,
          other_in_amount: 0,
          disbursed_amount: 0,
        }),
      ],
    ])

    const result = computeOrganizerScorecard(campaigns, map, new Set(["c-closed", "c-succeeded"]))

    expect(result).toEqual({
      publicCampaignCount: 5,
      liveCampaignCount: 1,
      completedCampaignCount: 2, // closed + succeeded only
      totalVerifiedRaisedVnd: 235_000_000, // 70M + 100M + 55M + 0 + 10M
      totalDisbursedVnd: 100_000_000, // 20M + 80M
      totalExplainedOutVnd: 90_000_000, // 20M + 70M
      totalUnexplainedOutCount: 2,
      disbursementsExplainedPercent: 90,
      publishedImpactReportCount: 2,
      excludedNonVndCampaignCount: 0,
    })
  })

  it("omits percentage (null) when total disbursements are 0 — never misleading 0% or NaN", () => {
    const result = computeOrganizerScorecard(
      [{ id: "c-1", status: "live" }],
      new Map([["c-1", totals({ paid_amount: 50_000_000, disbursed_amount: 0 })]]),
      new Set()
    )
    expect(result.totalVerifiedRaisedVnd).toBe(50_000_000)
    expect(result.totalDisbursedVnd).toBe(0)
    expect(result.disbursementsExplainedPercent).toBeNull()
  })

  it("returns 100% only when all disbursements are explained with zero unexplained rows", () => {
    const full = computeOrganizerScorecard(
      [{ id: "c-1", status: "closed" }],
      new Map([
        [
          "c-1",
          totals({
            paid_amount: 50_000_000,
            disbursed_amount: 50_000_000,
            unexplained_out_amount: 0,
            unexplained_out_count: 0,
          }),
        ],
      ]),
      new Set(["c-1"])
    )
    expect(full.disbursementsExplainedPercent).toBe(100)

    // 99.9% explained must floor to 99%, never round up to misleading 100%.
    const almostFull = computeOrganizerScorecard(
      [{ id: "c-1", status: "closed" }],
      new Map([
        [
          "c-1",
          totals({
            paid_amount: 100_000_000,
            disbursed_amount: 100_000_000,
            unexplained_out_amount: 100_000,
            unexplained_out_count: 1,
          }),
        ],
      ]),
      new Set()
    )
    expect(almostFull.disbursementsExplainedPercent).toBe(99)
    expect(almostFull.totalUnexplainedOutCount).toBe(1)

    // Even if unexplained_out_amount is 0 while unexplained_out_count > 0, never claim 100%.
    const countAnomaly = computeOrganizerScorecard(
      [{ id: "c-1", status: "closed" }],
      new Map([
        [
          "c-1",
          totals({
            disbursed_amount: 10_000_000,
            unexplained_out_amount: 0,
            unexplained_out_count: 1,
          }),
        ],
      ]),
      new Set()
    )
    expect(countAnomaly.disbursementsExplainedPercent).toBe(99)

    // 0% when disbursements exist and none are explained.
    const noneExplained = computeOrganizerScorecard(
      [{ id: "c-1", status: "live" }],
      new Map([
        [
          "c-1",
          totals({
            disbursed_amount: 5_000_000,
            unexplained_out_amount: 5_000_000,
            unexplained_out_count: 3,
          }),
        ],
      ]),
      new Set()
    )
    expect(noneExplained.disbursementsExplainedPercent).toBe(0)
  })

  it("enforces privacy invariants: excludes draft, in_review, changes_requested, pre-launch approved, suspended, cancelled, and extraneous IDs", () => {
    const nonPublicStatuses: CampaignStatus[] = [
      "draft",
      "in_review",
      "changes_requested",
      "approved",
      "suspended",
      "cancelled",
    ]
    const campaigns: ScorecardCampaignInput[] = [
      ...nonPublicStatuses.map((status) => ({ id: `nonpublic-${status}`, status })),
      { id: "pub-1", status: "live" },
    ]
    const map = new Map<string, ScorecardMoneyTotals>([
      ["pub-1", totals({ paid_amount: 10_000_000, disbursed_amount: 4_000_000 })],
      // Extraneous campaign not belonging to this organizer.
      ["other-organizer-campaign", totals({ paid_amount: 999_000_000, disbursed_amount: 999_000_000 })],
    ])
    const reportIds = new Set<string>(["other-organizer-campaign"])

    for (const status of nonPublicStatuses) {
      const id = `nonpublic-${status}`
      map.set(id, totals({ paid_amount: 500_000_000, disbursed_amount: 500_000_000, unexplained_out_count: 5 }))
      reportIds.add(id)
    }

    const result = computeOrganizerScorecard(campaigns, map, reportIds)
    expect(result).toEqual({
      publicCampaignCount: 1,
      liveCampaignCount: 1,
      completedCampaignCount: 0,
      totalVerifiedRaisedVnd: 10_000_000,
      totalDisbursedVnd: 4_000_000,
      totalExplainedOutVnd: 4_000_000,
      totalUnexplainedOutCount: 0,
      disbursementsExplainedPercent: 100,
      publishedImpactReportCount: 0,
      excludedNonVndCampaignCount: 0,
    })
  })

  it("deduplicates duplicate campaign rows and excludes non-VND currency rows from VND sums", () => {
    const campaigns: ScorecardCampaignInput[] = [
      { id: "c-vnd", status: "closed" },
      { id: "c-vnd", status: "closed" }, // duplicate must not double count
      { id: "c-usd", status: "succeeded" },
    ]
    const map = new Map<string, ScorecardMoneyTotals>([
      ["c-vnd", totals({ asset: "vnd", paid_amount: 20_000_000, disbursed_amount: 10_000_000 })],
      [
        "c-usd",
        totals({
          asset: "USD",
          paid_amount: 5_000,
          disbursed_amount: 5_000,
          unexplained_out_amount: 5_000,
          unexplained_out_count: 2,
        }),
      ],
    ])

    const result = computeOrganizerScorecard(campaigns, map, new Set(["c-vnd", "c-usd"]))
    expect(result).toEqual({
      publicCampaignCount: 2,
      liveCampaignCount: 0,
      completedCampaignCount: 2,
      totalVerifiedRaisedVnd: 20_000_000,
      totalDisbursedVnd: 10_000_000,
      totalExplainedOutVnd: 10_000_000,
      totalUnexplainedOutCount: 0,
      disbursementsExplainedPercent: 100,
      publishedImpactReportCount: 2,
      excludedNonVndCampaignCount: 1,
    })
  })

  it("guards against negative, NaN, Infinity, or out-of-range numeric inputs without producing NaN or negative totals", () => {
    const campaigns: ScorecardCampaignInput[] = [
      { id: "c-bad", status: "closed" },
      { id: "c-ok", status: "closed" },
    ]
    const map = new Map<string, ScorecardMoneyTotals>([
      [
        "c-bad",
        totals({
          paid_amount: Number.NaN,
          other_in_amount: Number.POSITIVE_INFINITY,
          disbursed_amount: -100,
          unexplained_out_amount: 50_000_000,
          unexplained_out_count: Number.NaN,
        }),
      ],
      [
        "c-ok",
        totals({
          paid_amount: 10_000_000,
          other_in_amount: 25_000_000, // other_in > paid clamps to 0
          disbursed_amount: 5_000_000,
          unexplained_out_amount: 8_000_000, // unexplained > disbursed clamps per-campaign explained to 0
          unexplained_out_count: 1,
        }),
      ],
    ])

    const result = computeOrganizerScorecard(campaigns, map, new Set())
    expect(result.totalVerifiedRaisedVnd).toBe(0)
    expect(result.totalDisbursedVnd).toBe(5_000_000)
    expect(result.totalExplainedOutVnd).toBe(0)
    expect(result.totalUnexplainedOutCount).toBe(1)
    expect(result.disbursementsExplainedPercent).toBe(0)
    expect(Number.isNaN(result.totalVerifiedRaisedVnd)).toBe(false)
    expect(Number.isNaN(result.disbursementsExplainedPercent)).toBe(false)
  })

  it("recognizes only succeeded and closed as completed campaign statuses", () => {
    expect(isCompletedCampaignStatus("succeeded")).toBe(true)
    expect(isCompletedCampaignStatus("closed")).toBe(true)
    expect(isCompletedCampaignStatus("live")).toBe(false)
    expect(isCompletedCampaignStatus("settling")).toBe(false)
    expect(isCompletedCampaignStatus("failed")).toBe(false)
    expect(isCompletedCampaignStatus("approved")).toBe(false)
    expect(isCompletedCampaignStatus("draft")).toBe(false)
  })
})
