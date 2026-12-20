import { describe, expect, it, vi } from "vitest"

import { fakeDb, op, type Call } from "@/test/fake-db"

import type { CampaignStatus, CampaignType, Db } from "./campaigns"
import {
  computeOrganizerDashboard,
  dashboardSummaryParts,
  loadOrganizerDashboard,
  PENDING_FULFILLMENT_OR_FILTER,
  type DashboardCampaignInput,
} from "./organizer-dashboard"
import type { MoneyTotals } from "./statement"

const C_GIVE_LIVE = "11111111-1111-4111-8111-111111111111"
const C_GIVE_CLOSED = "22222222-2222-4222-8222-222222222222"
const C_BACK_SUCCEEDED = "33333333-3333-4333-8333-333333333333"
const C_BACK_SUCCEEDED_2 = "44444444-4444-4444-8444-444444444444"
const C_EDITOR_SUCCEEDED = "55555555-5555-4555-8555-555555555555"
const C_DRAFT = "66666666-6666-4666-8666-666666666666"
const C_UNRELATED = "99999999-9999-4999-8999-999999999999"

const vnd = (text: string) => text.replace(/ ₫/g, "\u00a0₫")

function makeCampaign(
  overrides: Partial<DashboardCampaignInput> & { id: string; type: CampaignType; status: CampaignStatus }
): DashboardCampaignInput {
  return {
    goal_amount: 10_000_000,
    role: "owner",
    ...overrides,
  }
}

function makeTotals(overrides: Partial<MoneyTotals> & { campaign_id: string }): MoneyTotals {
  return {
    type: "give",
    asset: "VND",
    goal_amount: 10_000_000,
    pledged_amount: 0,
    paid_amount: 0,
    disbursable_amount: 0,
    disbursed_amount: 0,
    refunded_amount: 0,
    unexplained_out_amount: 0,
    unexplained_out_count: 0,
    supporters_count: 0,
    other_in_amount: 0,
    refund_owed_amount: 0,
    backers_count: 0,
    payments_stopped_at: null,
    payments_stopped_note: null,
    own_transfer_amount: 0,
    ...overrides,
  }
}

function makePublicCampaignRow(overrides: Record<string, unknown> & { id: string }) {
  return {
    type: "give",
    asset: "VND",
    goal_amount: 10_000_000,
    pledged_amount: 0,
    paid_amount: 0,
    disbursable_amount: 0,
    disbursed_amount: 0,
    refunded_amount: 0,
    unexplained_out_amount: 0,
    unexplained_out_count: 0,
    supporters_count: 0,
    other_in_amount: 0,
    refund_owed_amount: 0,
    backers_count: 0,
    payments_stopped_at: null,
    payments_stopped_note: null,
    own_transfer_amount: 0,
    ...overrides,
  }
}

const isReturnedUnmatchedQuery = (call: Call) =>
  call.target === "bank_transactions" && String(op(call, "select")?.[0] ?? "").includes("inbound_explanation_returns")

describe("computeOrganizerDashboard (DOS/Give#378)", () => {
  it("computes live raised (excluding other_in), progress %, owner actions, and workspace summary", () => {
    const campaigns = [
      makeCampaign({ id: C_GIVE_LIVE, type: "give", status: "live", goal_amount: 20_000_000 }),
      makeCampaign({ id: C_GIVE_CLOSED, type: "give", status: "closed", goal_amount: 10_000_000 }),
      makeCampaign({ id: C_BACK_SUCCEEDED, type: "back", status: "succeeded", goal_amount: 50_000_000 }),
      makeCampaign({ id: C_DRAFT, type: "give", status: "draft", goal_amount: 5_000_000 }),
    ]

    const totalsByCampaignId = new Map<string, MoneyTotals>([
      [
        C_GIVE_LIVE,
        makeTotals({
          campaign_id: C_GIVE_LIVE,
          paid_amount: 16_000_000,
          other_in_amount: 1_000_000, // Excluded from raised -> 15_000_000 (75%)
          unexplained_out_count: 2,
        }),
      ],
      [
        C_GIVE_CLOSED,
        makeTotals({
          campaign_id: C_GIVE_CLOSED,
          paid_amount: 12_500_000, // Exceeds goal -> capped at 100%
          unexplained_out_count: 0,
        }),
      ],
      [
        C_BACK_SUCCEEDED,
        makeTotals({
          campaign_id: C_BACK_SUCCEEDED,
          type: "back",
          pledged_amount: 52_000_000,
          paid_amount: 40_000_000,
          refund_owed_amount: 350_000,
        }),
      ],
    ])

    const dashboard = computeOrganizerDashboard(campaigns, {
      totalsByCampaignId,
      publishedImpactReportIds: new Set([C_BACK_SUCCEEDED]),
      unmatchedCountsByCampaignId: new Map([
        [C_GIVE_LIVE, 3],
        [C_GIVE_CLOSED, 0],
        [C_BACK_SUCCEEDED, 1],
      ]),
      pendingFulfillmentByCampaignId: new Map([[C_BACK_SUCCEEDED, 7]]),
    })

    const giveLive = dashboard.byCampaignId.get(C_GIVE_LIVE)!
    expect(giveLive.raisedAmount).toBe(15_000_000)
    expect(giveLive.progressPercent).toBe(75)
    expect(giveLive.unexplainedOutCount).toBe(2)
    expect(giveLive.unmatchedCount).toBe(3)
    expect(giveLive.missingImpactReport).toBe(false)
    expect(giveLive.actions).toEqual([
      {
        kind: "unexplained_disbursements",
        label: "Giải trình 2 khoản chi",
        href: `/quan-ly/chien-dich/${C_GIVE_LIVE}/giai-ngan`,
        tone: "warning",
      },
      {
        kind: "unmatched_transfers",
        label: "Khớp 3 giao dịch",
        href: `/quan-ly/chien-dich/${C_GIVE_LIVE}/chua-khop`,
        tone: "warning",
      },
    ])

    const giveClosed = dashboard.byCampaignId.get(C_GIVE_CLOSED)!
    expect(giveClosed.raisedAmount).toBe(12_500_000)
    expect(giveClosed.progressPercent).toBe(100)
    expect(giveClosed.missingImpactReport).toBe(true)
    expect(giveClosed.actions).toEqual([
      {
        kind: "impact_report",
        label: "Viết báo cáo tổng kết",
        href: `/quan-ly/chien-dich/${C_GIVE_CLOSED}#impact-report`,
        tone: "primary",
      },
    ])

    const backSucceeded = dashboard.byCampaignId.get(C_BACK_SUCCEEDED)!
    expect(backSucceeded.raisedAmount).toBe(52_000_000)
    expect(backSucceeded.progressPercent).toBe(100)
    expect(backSucceeded.refundOwedAmount).toBe(350_000)
    expect(backSucceeded.pendingFulfillmentCount).toBe(7)
    expect(backSucceeded.missingImpactReport).toBe(false)
    expect(backSucceeded.actions).toEqual([
      {
        kind: "unmatched_transfers",
        label: "Khớp 1 giao dịch",
        href: `/quan-ly/chien-dich/${C_BACK_SUCCEEDED}/chua-khop`,
        tone: "warning",
      },
      {
        kind: "refund_owed",
        label: vnd("Hoàn tiền còn nợ 350.000 ₫"),
        href: `/quan-ly/chien-dich/${C_BACK_SUCCEEDED}/giai-ngan`,
        tone: "warning",
      },
      {
        kind: "fulfillment",
        label: "Cập nhật giao quà (7)",
        href: `/quan-ly/chien-dich/${C_BACK_SUCCEEDED}/giao-qua`,
        tone: "primary",
      },
    ])

    const draft = dashboard.byCampaignId.get(C_DRAFT)!
    expect(draft.raisedAmount).toBeNull()
    expect(draft.progressPercent).toBeNull()
    expect(draft.unmatchedCount).toBeNull()
    expect(draft.actions).toEqual([])

    expect(dashboard.summary).toEqual({
      campaignsNeedingActionCount: 3,
      totalActionCount: 6,
      totalUnexplainedOutCount: 2,
      totalUnmatchedCount: 4,
      totalRefundOwedVnd: 350_000,
      totalPendingFulfillmentCount: 7,
      missingImpactReportCount: 1,
    })

    expect(dashboardSummaryParts(dashboard.summary)).toEqual([
      "2 khoản chi chưa giải trình",
      "4 giao dịch chưa khớp",
      vnd("350.000 ₫ hoàn tiền còn nợ"),
      "7 lượt ủng hộ chờ giao quà",
      "1 báo cáo tổng kết chưa công bố",
    ])
  })

  it("enforces strict #264 owner-only isolation for co-organizer editor rows in depth", () => {
    const editorCampaign = makeCampaign({
      id: C_EDITOR_SUCCEEDED,
      type: "back",
      status: "succeeded",
      goal_amount: 10_000_000,
      role: "editor",
    })

    // Even if signals carry owner-only figures for the editor campaign, computeOrganizerDashboard suppresses them.
    const dashboard = computeOrganizerDashboard([editorCampaign], {
      totalsByCampaignId: new Map([
        [
          C_EDITOR_SUCCEEDED,
          makeTotals({
            campaign_id: C_EDITOR_SUCCEEDED,
            type: "back",
            pledged_amount: 12_000_000,
            unexplained_out_count: 5,
            refund_owed_amount: 200_000,
          }),
        ],
      ]),
      publishedImpactReportIds: new Set(),
      unmatchedCountsByCampaignId: new Map([[C_EDITOR_SUCCEEDED, 4]]),
      pendingFulfillmentByCampaignId: new Map([[C_EDITOR_SUCCEEDED, 9]]),
    })

    const health = dashboard.byCampaignId.get(C_EDITOR_SUCCEEDED)!
    // Public raised progress & narrative closing impact report are allowed for co-organizer editors.
    expect(health.raisedAmount).toBe(12_000_000)
    expect(health.progressPercent).toBe(100)
    expect(health.missingImpactReport).toBe(true)

    // Owner-only money & fulfillment counts and routes are strictly suppressed.
    expect(health.unexplainedOutCount).toBe(0)
    expect(health.refundOwedAmount).toBe(0)
    expect(health.unmatchedCount).toBeNull()
    expect(health.pendingFulfillmentCount).toBeNull()
    expect(health.actions).toEqual([
      {
        kind: "impact_report",
        label: "Viết báo cáo tổng kết",
        href: `/quan-ly/chien-dich/${C_EDITOR_SUCCEEDED}#impact-report`,
        tone: "primary",
      },
    ])
    expect(health.actions.some((a) => /\/(disbursements|unmatched|fulfillment)$/.test(a.href))).toBe(false)

    expect(dashboard.summary).toEqual({
      campaignsNeedingActionCount: 1,
      totalActionCount: 1,
      totalUnexplainedOutCount: 0,
      totalUnmatchedCount: 0,
      totalRefundOwedVnd: 0,
      totalPendingFulfillmentCount: 0,
      missingImpactReportCount: 1,
    })
  })

  it("never flags missingImpactReport when the impact-report lookup failed (null) or on non-completed statuses", () => {
    const campaigns = [
      makeCampaign({ id: C_GIVE_CLOSED, type: "give", status: "closed" }),
      makeCampaign({ id: C_GIVE_LIVE, type: "give", status: "settling" }),
    ]

    const whenLookupFailed = computeOrganizerDashboard(campaigns, {
      totalsByCampaignId: null,
      publishedImpactReportIds: null,
      unmatchedCountsByCampaignId: null,
      pendingFulfillmentByCampaignId: null,
    })
    expect(whenLookupFailed.byCampaignId.get(C_GIVE_CLOSED)?.missingImpactReport).toBe(false)
    expect(whenLookupFailed.byCampaignId.get(C_GIVE_CLOSED)?.actions).toEqual([])
    expect(whenLookupFailed.byCampaignId.get(C_GIVE_LIVE)?.missingImpactReport).toBe(false)

    const whenEmptySet = computeOrganizerDashboard(campaigns, {
      totalsByCampaignId: null,
      publishedImpactReportIds: new Set(),
      unmatchedCountsByCampaignId: null,
      pendingFulfillmentByCampaignId: null,
    })
    expect(whenEmptySet.byCampaignId.get(C_GIVE_CLOSED)?.missingImpactReport).toBe(true)
    expect(whenEmptySet.byCampaignId.get(C_GIVE_LIVE)?.missingImpactReport).toBe(false)
  })

  it("skips VND formatting for non-VND totals while keeping unitless disbursement counts", () => {
    const campaign = makeCampaign({ id: C_GIVE_LIVE, type: "give", status: "live", goal_amount: 1_000 })
    const dashboard = computeOrganizerDashboard([campaign], {
      totalsByCampaignId: new Map([
        [
          C_GIVE_LIVE,
          makeTotals({
            campaign_id: C_GIVE_LIVE,
            asset: "USDC",
            paid_amount: 500,
            unexplained_out_count: 2,
            refund_owed_amount: 50,
          }),
        ],
      ]),
      publishedImpactReportIds: null,
      unmatchedCountsByCampaignId: null,
      pendingFulfillmentByCampaignId: null,
    })

    const health = dashboard.byCampaignId.get(C_GIVE_LIVE)!
    expect(health.raisedAmount).toBeNull()
    expect(health.progressPercent).toBeNull()
    expect(health.refundOwedAmount).toBe(0)
    expect(health.unexplainedOutCount).toBe(2)
    expect(health.actions.map((a) => a.kind)).toEqual(["unexplained_disbursements"])
  })
})

describe("loadOrganizerDashboard (DOS/Give#378)", () => {
  it("makes zero database calls when the campaign list is empty", async () => {
    const calls: Call[] = []
    const db = fakeDb(() => undefined, calls) as unknown as Db
    const dashboard = await loadOrganizerDashboard(db, [])
    expect(calls).toHaveLength(0)
    expect(dashboard.byCampaignId.size).toBe(0)
    expect(dashboard.summary.totalActionCount).toBe(0)
  })

  it("makes zero owner-only financial or fulfillment queries when caller only has editor rows or draft rows (#264)", async () => {
    const calls: Call[] = []
    const db = fakeDb((call) => {
      if (call.target === "public_campaigns") {
        return {
          data: [makePublicCampaignRow({ id: C_EDITOR_SUCCEEDED, type: "back", pledged_amount: 8_000_000 })],
        }
      }
      if (call.target === "campaign_impact_reports") {
        return { data: [] }
      }
      return undefined
    }, calls) as unknown as Db

    const dashboard = await loadOrganizerDashboard(db, [
      makeCampaign({
        id: C_EDITOR_SUCCEEDED,
        type: "back",
        status: "succeeded",
        goal_amount: 10_000_000,
        role: "editor",
      }),
      makeCampaign({ id: C_DRAFT, type: "give", status: "draft", role: "owner" }),
    ])

    const targets = calls.map((c) => c.target)
    expect(targets).toContain("public_campaigns")
    expect(targets).toContain("campaign_impact_reports")
    expect(targets).not.toContain("bank_transactions")
    expect(targets).not.toContain("contributions")

    const editorHealth = dashboard.byCampaignId.get(C_EDITOR_SUCCEEDED)!
    expect(editorHealth.raisedAmount).toBe(8_000_000)
    expect(editorHealth.progressPercent).toBe(80)
    expect(editorHealth.actions.map((a) => a.kind)).toEqual(["impact_report"])
  })

  it("loads open + returned unmatched counts and exact head pending fulfillment counts for owned campaigns only", async () => {
    const calls: Call[] = []
    const db = fakeDb((call) => {
      if (call.target === "public_campaigns") {
        return {
          data: [
            makePublicCampaignRow({
              id: C_GIVE_LIVE,
              type: "give",
              paid_amount: 6_500_000,
              other_in_amount: 500_000,
              unexplained_out_count: 1,
            }),
            makePublicCampaignRow({
              id: C_BACK_SUCCEEDED,
              type: "back",
              pledged_amount: 15_000_000,
            }),
            makePublicCampaignRow({
              id: C_EDITOR_SUCCEEDED,
              type: "back",
              pledged_amount: 10_000_000,
              unexplained_out_count: 9,
            }),
          ],
        }
      }
      if (call.target === "campaign_impact_reports") {
        return { data: [{ campaign_id: C_BACK_SUCCEEDED }] }
      }
      if (call.target === "bank_transactions") {
        if (isReturnedUnmatchedQuery(call)) {
          return { data: [{ campaign_id: C_GIVE_LIVE }], count: 1 }
        }
        return {
          data: [
            { campaign_id: C_GIVE_LIVE },
            { campaign_id: C_GIVE_LIVE },
            // Unrelated campaign row (defense-in-depth ignored if ever returned)
            { campaign_id: C_UNRELATED },
          ],
          count: 3,
        }
      }
      if (call.target === "contributions") {
        return { count: 4 }
      }
      return undefined
    }, calls) as unknown as Db

    const dashboard = await loadOrganizerDashboard(db, [
      makeCampaign({ id: C_GIVE_LIVE, type: "give", status: "live", goal_amount: 10_000_000, role: "owner" }),
      makeCampaign({ id: C_BACK_SUCCEEDED, type: "back", status: "succeeded", goal_amount: 15_000_000, role: "owner" }),
      makeCampaign({
        id: C_EDITOR_SUCCEEDED,
        type: "back",
        status: "succeeded",
        goal_amount: 10_000_000,
        role: "editor",
      }),
    ])

    // Unmatched query must ONLY pass owned non-draft campaign IDs (never editor campaign ID).
    const unmatchedCalls = calls.filter((c) => c.target === "bank_transactions")
    expect(unmatchedCalls).toHaveLength(2)
    for (const c of unmatchedCalls) {
      expect(op(c, "in")).toEqual(["campaign_id", [C_GIVE_LIVE, C_BACK_SUCCEEDED]])
    }

    // Fulfillment count query must ONLY run for owned succeeded back campaign, with exact head count & reward filter.
    const contribCalls = calls.filter((c) => c.target === "contributions")
    expect(contribCalls).toHaveLength(1)
    expect(op(contribCalls[0], "select")).toEqual(["id", { count: "exact", head: true }])
    expect(contribCalls[0].ops).toContainEqual(["eq", "campaign_id", C_BACK_SUCCEEDED])
    expect(contribCalls[0].ops).toContainEqual(["eq", "kind", "pledge"])
    expect(contribCalls[0].ops).toContainEqual(["eq", "status", "paid"])
    expect(contribCalls[0].ops).toContainEqual(["not", "reward_tier_id", "is", null])
    expect(contribCalls[0].ops).toContainEqual(["or", PENDING_FULFILLMENT_OR_FILTER])

    // Give live: 2 open + 1 returned = 3 unmatched, 1 unexplained disbursement, 6M raised (60%).
    const giveLive = dashboard.byCampaignId.get(C_GIVE_LIVE)!
    expect(giveLive.raisedAmount).toBe(6_000_000)
    expect(giveLive.progressPercent).toBe(60)
    expect(giveLive.unmatchedCount).toBe(3)
    expect(giveLive.unexplainedOutCount).toBe(1)

    // Back succeeded: 4 pending fulfillments, impact report published -> only fulfillment action.
    const backSucceeded = dashboard.byCampaignId.get(C_BACK_SUCCEEDED)!
    expect(backSucceeded.pendingFulfillmentCount).toBe(4)
    expect(backSucceeded.missingImpactReport).toBe(false)
    expect(backSucceeded.actions.map((a) => a.kind)).toEqual(["fulfillment"])

    // Editor succeeded: only missing impact report, zero owner-only counts.
    const editor = dashboard.byCampaignId.get(C_EDITOR_SUCCEEDED)!
    expect(editor.unexplainedOutCount).toBe(0)
    expect(editor.unmatchedCount).toBeNull()
    expect(editor.pendingFulfillmentCount).toBeNull()
    expect(editor.actions.map((a) => a.kind)).toEqual(["impact_report"])
  })

  it("falls back to per-campaign head counts if batched unmatched rows are truncated by PostgREST cap", async () => {
    const calls: Call[] = []
    const db = fakeDb((call) => {
      if (call.target === "bank_transactions") {
        const selectArgs = op(call, "select")
        const isHead = Boolean((selectArgs?.[1] as { head?: boolean } | undefined)?.head)
        if (!isHead) {
          // Simulate PostgREST returning 1 row out of count=1200 (truncated batch)
          return isReturnedUnmatchedQuery(call)
            ? { data: [], count: 0 }
            : { data: [{ campaign_id: C_GIVE_LIVE }], count: 1200 }
        }
        const campaignId = op(call, "eq") && call.ops.find(([k, col]) => k === "eq" && col === "campaign_id")?.[2]
        if (campaignId === C_GIVE_LIVE) {
          return isReturnedUnmatchedQuery(call) ? { count: 2 } : { count: 1198 }
        }
        return { count: 0 }
      }
      return undefined
    }, calls) as unknown as Db

    const dashboard = await loadOrganizerDashboard(db, [
      makeCampaign({ id: C_GIVE_LIVE, type: "give", status: "live", role: "owner" }),
      makeCampaign({ id: C_GIVE_CLOSED, type: "give", status: "closed", role: "owner" }),
    ])

    expect(dashboard.byCampaignId.get(C_GIVE_LIVE)?.unmatchedCount).toBe(1200)
    expect(dashboard.byCampaignId.get(C_GIVE_CLOSED)?.unmatchedCount).toBe(0)
    // 2 initial batched queries + 2 campaigns * 2 head queries = 6 total
    expect(calls.filter((c) => c.target === "bank_transactions")).toHaveLength(6)
  })

  it("fail-isolates individual secondary loader failures without crashing /quan-ly/chien-dich and logs warnings", async () => {
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {})
    try {
      const db = fakeDb((call) => {
        if (call.target === "public_campaigns") {
          return { error: { code: "XX000", message: "public_campaigns timeout" } }
        }
        if (call.target === "campaign_impact_reports") {
          return { error: { code: "XX000", message: "impact reports failed" } }
        }
        if (call.target === "bank_transactions") {
          return isReturnedUnmatchedQuery(call)
            ? { data: [], count: 0 }
            : { data: [{ campaign_id: C_BACK_SUCCEEDED }], count: 1 }
        }
        if (call.target === "contributions") {
          const campaignId = call.ops.find(([k, col]) => k === "eq" && col === "campaign_id")?.[2]
          if (campaignId === C_BACK_SUCCEEDED) {
            return { error: { code: "XX000", message: "contributions query failed for campaign 1" } }
          }
          return { count: 5 }
        }
        return undefined
      }) as unknown as Db

      const dashboard = await loadOrganizerDashboard(db, [
        makeCampaign({ id: C_BACK_SUCCEEDED, type: "back", status: "succeeded", role: "owner" }),
        makeCampaign({ id: C_BACK_SUCCEEDED_2, type: "back", status: "succeeded", role: "owner" }),
      ])

      // Campaign 1: totals failed -> null progress; impact failed -> no false alarm; fulfillment failed -> null; unmatched STILL succeeded!
      const c1 = dashboard.byCampaignId.get(C_BACK_SUCCEEDED)!
      expect(c1.raisedAmount).toBeNull()
      expect(c1.progressPercent).toBeNull()
      expect(c1.missingImpactReport).toBe(false)
      expect(c1.pendingFulfillmentCount).toBeNull()
      expect(c1.unmatchedCount).toBe(1)
      expect(c1.actions.map((a) => a.kind)).toEqual(["unmatched_transfers"])

      // Campaign 2: fulfillment succeeded independently despite campaign 1's fulfillment query failing!
      const c2 = dashboard.byCampaignId.get(C_BACK_SUCCEEDED_2)!
      expect(c2.pendingFulfillmentCount).toBe(5)
      expect(c2.actions.map((a) => a.kind)).toEqual(["fulfillment"])

      // Secondary failures are logged for production observability without breaking the page.
      expect(warnSpy).toHaveBeenCalledWith("organizer-dashboard: listMoneyTotals failed", {
        code: "XX000",
        message: "public_campaigns timeout",
      })
      expect(warnSpy).toHaveBeenCalledWith("organizer-dashboard: listPublishedImpactReportCampaignIds failed", {
        code: "XX000",
        message: "impact reports failed",
      })
      expect(warnSpy).toHaveBeenCalledWith("organizer-dashboard: pending_fulfillment_count failed", {
        code: "XX000",
        message: "contributions query failed for campaign 1",
      })
    } finally {
      warnSpy.mockRestore()
    }
  })
})
