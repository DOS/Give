import { describe, expect, it } from "vitest"

import type { FulfillmentPledge } from "@/lib/fulfillment"
import type { RewardTier } from "@/lib/reward-tiers"
import type { CampaignSurvey, PledgeSurveyResponse } from "@/lib/surveys"
import { fakeDb, op, type Call } from "@/test/fake-db"

import {
  buildPackingSlipsBatch,
  computeFulfillmentHealthSummary,
  countActiveWorkbenchFilters,
  FULFILLMENT_QUERY_MAX,
  fulfillmentWorkbenchHref,
  getFulfillmentStatusCounts,
  hasActiveWorkbenchFilters,
  listFulfillmentWorkbenchPledges,
  matchesFulfillmentQuery,
  normalizeSearchText,
  PACKING_SLIPS_BATCH_MAX,
  packingSlipsHref,
  parseFulfillmentWorkbenchFilters,
  sanitizeFulfillmentQuery,
} from "./fulfillment-workbench"

const CAMPAIGN = "22222222-2222-4222-8222-222222222222"
const TIER_1 = "33333333-3333-4333-8333-333333333333"
const TIER_2 = "44444444-4444-4444-8444-444444444444"
const PLEDGE_1 = "55555555-5555-4555-8555-555555555555"
const PLEDGE_2 = "66666666-6666-4666-8666-666666666666"
const PLEDGE_3 = "77777777-7777-4777-8777-777777777777"

function makeTier(id: string, title: string, sort_order: number, requires_shipping = true): RewardTier {
  return {
    id,
    campaign_id: CAMPAIGN,
    title,
    description: null,
    min_amount: 200_000,
    quantity_limit: null,
    quantity_claimed: 1,
    estimated_delivery: "2027-03-01",
    requires_shipping,
    shipping_note: null,
    status: "active",
    sort_order,
    retired_at: null,
    is_early_bird: false,
    available_until: null,
  }
}

function makePledge(overrides: Partial<FulfillmentPledge> & { id: string; reference_code: string }): FulfillmentPledge {
  return {
    public_name: "Nguyễn Minh",
    is_anonymous: false,
    intended_amount: 350_000,
    received_amount: 350_000,
    reward_tier_id: TIER_1,
    shipping_address: {
      recipient: "Nguyễn Minh",
      phone: "0901234567",
      address: "12 Lê Lợi, Q.1, TP.HCM",
    },
    fulfillment_status: null,
    fulfillment_note: null,
    fulfillment_updated_at: null,
    created_at: "2026-11-10T04:00:00Z",
    ...overrides,
  }
}

describe("fulfillment-workbench filter parsing & URL builders", () => {
  it("sanitizes ?q= queries by stripping control characters, collapsing spaces, and capping length", () => {
    expect(sanitizeFulfillmentQuery(undefined)).toBeNull()
    expect(sanitizeFulfillmentQuery("   \t\n  ")).toBeNull()
    expect(sanitizeFulfillmentQuery("  GVBK1001 \u0000  Trần\t\nHà  ")).toBe("GVBK1001 Trần Hà")
    const overlong = "A".repeat(FULFILLMENT_QUERY_MAX + 25)
    expect(sanitizeFulfillmentQuery(overlong)).toHaveLength(FULFILLMENT_QUERY_MAX)
  })

  it("parses valid tier, status, q, survey, and page parameters while dropping invalid ones", () => {
    expect(
      parseFulfillmentWorkbenchFilters({
        tier: TIER_1,
        status: "shipped",
        q: "  Trần   Hà ",
        survey: "missing",
        page: "3",
      })
    ).toEqual({
      tier: TIER_1,
      status: "shipped",
      q: "Trần Hà",
      survey: "missing",
      page: 3,
    })

    expect(
      parseFulfillmentWorkbenchFilters({
        tier: "bad",
        status: "unknown",
        q: ["GVBK9999", "ignored"],
        survey: "invalid",
        page: "0",
      })
    ).toEqual({
      tier: null,
      status: null,
      q: "GVBK9999",
      survey: null,
      page: 1,
    })
  })

  it("builds filter-preserving fulfillment & packing-slips URLs and omits defaults", () => {
    expect(fulfillmentWorkbenchHref(CAMPAIGN)).toBe(`/quan-ly/chien-dich/${CAMPAIGN}/giao-qua`)
    expect(packingSlipsHref(CAMPAIGN)).toBe(`/quan-ly/chien-dich/${CAMPAIGN}/giao-qua/phieu-dong-goi`)

    expect(
      fulfillmentWorkbenchHref(CAMPAIGN, {
        tier: TIER_1,
        status: "in_progress",
        q: "GVBK1001",
        survey: "missing",
        page: 1,
      })
    ).toBe(`/quan-ly/chien-dich/${CAMPAIGN}/giao-qua?tier=${TIER_1}&status=in_progress&q=GVBK1001&survey=missing`)

    expect(
      packingSlipsHref(CAMPAIGN, {
        tier: "none",
        status: "none",
        q: "  ",
        survey: "answered",
        page: 2,
      })
    ).toBe(`/quan-ly/chien-dich/${CAMPAIGN}/giao-qua/phieu-dong-goi?tier=none&status=none&survey=answered&page=2`)
  })

  it("counts active filters accurately and ignores survey filter when no survey is published", () => {
    const filters = { tier: TIER_1, status: null, q: "Minh", survey: "missing" as const }
    expect(countActiveWorkbenchFilters(filters, true)).toBe(3)
    expect(countActiveWorkbenchFilters(filters, false)).toBe(2)
    expect(hasActiveWorkbenchFilters({ tier: null, status: null, q: null, survey: "missing" }, false)).toBe(false)
    expect(hasActiveWorkbenchFilters({ tier: null, status: null, q: null, survey: "missing" }, true)).toBe(true)
  })
})

describe("matchesFulfillmentQuery", () => {
  it("matches reference codes and Vietnamese display names case- and diacritic-insensitively", () => {
    expect(normalizeSearchText("Đặng Quốc Huy")).toBe("dang quoc huy")

    const pledge = makePledge({
      id: PLEDGE_1,
      reference_code: "GVBK1001",
      public_name: "Trần Thu Hà",
      shipping_address: {
        recipient: "Bí Mật Người Nhận",
        phone: "0999888777",
        address: "99 Đường Riêng Tư",
      },
      fulfillment_note: "GHN-SECRET-NOTE",
    })

    expect(matchesFulfillmentQuery(pledge, "gvbk1001")).toBe(true)
    expect(matchesFulfillmentQuery(pledge, "1001")).toBe(true)
    expect(matchesFulfillmentQuery(pledge, "tran thu ha")).toBe(true)
    expect(matchesFulfillmentQuery(pledge, "Thu Hà")).toBe(true)
    expect(matchesFulfillmentQuery(pledge, null)).toBe(true)
    expect(matchesFulfillmentQuery(pledge, "   ")).toBe(true)

    // Privacy guard: NEVER matches shipping PII or private fulfillment notes.
    expect(matchesFulfillmentQuery(pledge, "0999888777")).toBe(false)
    expect(matchesFulfillmentQuery(pledge, "Bí Mật")).toBe(false)
    expect(matchesFulfillmentQuery(pledge, "Đường Riêng Tư")).toBe(false)
    expect(matchesFulfillmentQuery(pledge, "SECRET-NOTE")).toBe(false)
  })

  it("does not falsely match unnamed pledges by fallback label", () => {
    const anonymous = makePledge({ id: PLEDGE_2, reference_code: "GVBK1002", public_name: null, is_anonymous: true })
    expect(matchesFulfillmentQuery(anonymous, "Người ủng hộ")).toBe(false)
    expect(matchesFulfillmentQuery(anonymous, "GVBK1002")).toBe(true)
  })
})

describe("computeFulfillmentHealthSummary & getFulfillmentStatusCounts", () => {
  it("computes true totals, delivered %, and survey response rate %", () => {
    const summary = computeFulfillmentHealthSummary(
      { none: 10, pending: 5, in_progress: 15, shipped: 20, delivered: 45, issue: 5 },
      { published: true, respondedCount: 72 }
    )
    expect(summary).toEqual({
      totalPaid: 100,
      counts: { none: 10, pending: 5, in_progress: 15, shipped: 20, delivered: 45, issue: 5 },
      deliveredPct: 45,
      shippedOrDeliveredCount: 65,
      surveyPublished: true,
      surveyRespondedCount: 72,
      surveyMissingCount: 28,
      surveyResponseRatePct: 72,
    })
  })

  it("handles zero paid pledges, unpublished survey, and clamps response rate at 100%", () => {
    const empty = computeFulfillmentHealthSummary(
      { none: 0, pending: 0, in_progress: 0, shipped: 0, delivered: 0, issue: 0 },
      { published: false, respondedCount: 10 }
    )
    expect(empty.totalPaid).toBe(0)
    expect(empty.deliveredPct).toBe(0)
    expect(empty.surveyPublished).toBe(false)
    expect(empty.surveyRespondedCount).toBe(0)
    expect(empty.surveyResponseRatePct).toBeNull()

    const clamped = computeFulfillmentHealthSummary(
      { none: 0, pending: 0, in_progress: 0, shipped: 0, delivered: 10, issue: 0 },
      { published: true, respondedCount: 12 }
    )
    expect(clamped.surveyRespondedCount).toBe(10)
    expect(clamped.surveyResponseRatePct).toBe(100)
    expect(clamped.surveyMissingCount).toBe(0)
  })

  it("queries all 6 fulfillment status buckets strictly scoped to paid pledges via head count", async () => {
    const calls: Call[] = []
    const db = fakeDb((call) => {
      if (call.target !== "contributions") return undefined
      const isOp = op(call, "is")
      if (isOp?.[0] === "fulfillment_status" && isOp[1] === null) return { count: 4 }
      const statusEq = call.ops.find(([n, col]) => n === "eq" && col === "fulfillment_status")
      const map: Record<string, number> = {
        pending: 2,
        in_progress: 3,
        shipped: 5,
        delivered: 11,
        issue: 1,
      }
      return { count: map[String(statusEq?.[2])] ?? 0 }
    }, calls)

    const counts = await getFulfillmentStatusCounts(db as never, CAMPAIGN)
    expect(counts).toEqual({
      none: 4,
      pending: 2,
      in_progress: 3,
      shipped: 5,
      delivered: 11,
      issue: 1,
    })
    expect(calls).toHaveLength(6)
    for (const call of calls) {
      expect(op(call, "select")).toEqual(["id", { count: "exact", head: true }])
      const eqs = call.ops.filter(([n]) => n === "eq").map(([, ...a]) => a)
      expect(eqs).toContainEqual(["campaign_id", CAMPAIGN])
      expect(eqs).toContainEqual(["kind", "pledge"])
      expect(eqs).toContainEqual(["status", "paid"])
    }
  })
})

describe("listFulfillmentWorkbenchPledges", () => {
  it("uses fast-path offset slicing for packing slips (pageSize=100) without extra queries", async () => {
    const pledges = Array.from({ length: 125 }, (_, i) =>
      makePledge({
        id: `00000000-0000-4000-8000-${String(i + 1).padStart(12, "0")}`,
        reference_code: `GVBK${String(1001 + i)}`,
      })
    )
    const calls: Call[] = []
    const db = fakeDb((call) => {
      if (call.target === "contributions") return { data: pledges, count: 125 }
      return undefined
    }, calls)

    const batch2 = await listFulfillmentWorkbenchPledges(db as never, CAMPAIGN, {
      filters: { tier: null, status: null, q: null, survey: null, page: 2 },
      surveyPublished: false,
      pageSize: PACKING_SLIPS_BATCH_MAX,
    })

    expect(batch2.pledges).toHaveLength(25)
    expect(batch2.pledges[0].reference_code).toBe("GVBK1101")
    expect(batch2.total).toBe(125)
    expect(batch2.totalPages).toBe(2)
    expect(batch2.scanTruncated).toBe(false)
    expect(calls).toHaveLength(1)
    expect(op(calls[0], "range")).toEqual([0, 499])
  })

  it("maps packing-slip page 6 to database page 2 (.range(500, 999))", async () => {
    const calls: Call[] = []
    const db = fakeDb((call) => {
      if (call.target === "contributions") {
        return { data: [makePledge({ id: PLEDGE_1, reference_code: "GVBK1501" })], count: 501 }
      }
      return undefined
    }, calls)

    const batch6 = await listFulfillmentWorkbenchPledges(db as never, CAMPAIGN, {
      filters: { tier: null, status: null, q: null, survey: null, page: 6 },
      surveyPublished: false,
      pageSize: PACKING_SLIPS_BATCH_MAX,
    })

    expect(op(calls[0], "range")).toEqual([500, 999])
    expect(batch6.pledges).toHaveLength(1)
    expect(batch6.totalPages).toBe(6)
  })

  it("filters by ?q= and ?survey=missing via keyset scan and reports scanTruncated honestly", async () => {
    const p1 = makePledge({
      id: PLEDGE_1,
      reference_code: "GVBK1001",
      public_name: "Trần Thu Hà",
      created_at: "2026-11-10T01:00:00Z",
    })
    const p2 = makePledge({
      id: PLEDGE_2,
      reference_code: "GVBK1002",
      public_name: "Trần Minh Quân",
      created_at: "2026-11-10T02:00:00Z",
    })
    const p3 = makePledge({
      id: PLEDGE_3,
      reference_code: "GVBK1003",
      public_name: "Lê Lan",
      created_at: "2026-11-10T03:00:00Z",
    })

    const db = fakeDb((call) => {
      if (call.target === "contributions") {
        // Return limit + 1 (3 rows when limit=2) so hasMore=true and scanTruncated=true!
        return { data: [p1, p2, p3] }
      }
      if (call.target === "pledge_survey_responses") {
        return {
          data: [
            {
              id: "resp-1",
              survey_id: "surv-1",
              campaign_id: CAMPAIGN,
              contribution_id: PLEDGE_1,
              answers: { size: "M" },
              submitted_at: "2026-11-11T00:00:00Z",
              updated_at: "2026-11-11T00:00:00Z",
            },
          ],
        }
      }
      return undefined
    })

    const result = await listFulfillmentWorkbenchPledges(db as never, CAMPAIGN, {
      filters: { tier: null, status: null, q: "tran", survey: "missing", page: 1 },
      surveyPublished: true,
      pageSize: 2,
      scanMaxRows: 2,
    })

    expect(result.scanTruncated).toBe(true)
    expect(result.scannedRows).toBe(2)
    expect(result.total).toBe(1)
    expect(result.pledges.map((p) => p.id)).toEqual([PLEDGE_2])
    expect(result.surveyResponses.size).toBe(0)
  })

  it("ignores ?survey= filter and stays on fast path when survey is not published", async () => {
    const calls: Call[] = []
    const db = fakeDb((call) => {
      if (call.target === "contributions") {
        return { data: [makePledge({ id: PLEDGE_1, reference_code: "GVBK1001" })], count: 1 }
      }
      return undefined
    }, calls)

    const result = await listFulfillmentWorkbenchPledges(db as never, CAMPAIGN, {
      filters: { tier: null, status: null, q: null, survey: "missing", page: 1 },
      surveyPublished: false,
      pageSize: 500,
    })

    expect(result.total).toBe(1)
    expect(calls).toHaveLength(1)
    expect(op(calls[0], "range")).toEqual([0, 499])
  })

  it("continues keyset scanning when an intermediate batch contains only rows skipped by runtime guard", async () => {
    const unpaidRow1 = {
      ...makePledge({ id: PLEDGE_1, reference_code: "GVUNP1", created_at: "2026-11-10T01:00:00Z" }),
      status: "pending",
    } as unknown as FulfillmentPledge
    const paidRow2 = makePledge({
      id: PLEDGE_2,
      reference_code: "GVBK2002",
      public_name: "Trần Lan",
      created_at: "2026-11-10T02:00:00Z",
    })

    let batchNum = 0
    const db = fakeDb((call) => {
      if (call.target === "contributions") {
        batchNum += 1
        // Batch 1 returns unpaidRow1 + lookahead paidRow2 -> only unpaidRow1 is in batch.pledges, hasMore=true
        if (batchNum === 1) return { data: [unpaidRow1, paidRow2] }
        // Batch 2 returns paidRow2
        return { data: [paidRow2] }
      }
      return undefined
    })

    const result = await listFulfillmentWorkbenchPledges(db as never, CAMPAIGN, {
      filters: { tier: null, status: null, q: "GVBK2002", survey: null, page: 1 },
      surveyPublished: false,
      pageSize: 1,
      scanMaxRows: 1,
    })

    expect(batchNum).toBe(2)
    expect(result.total).toBe(1)
    expect(result.pledges.map((p) => p.reference_code)).toEqual(["GVBK2002"])
    expect(result.scanTruncated).toBe(false)
  })
})

describe("buildPackingSlipsBatch", () => {
  it("builds numbered slips, canonical tier manifest, survey entries, and enforces paid-pledge runtime guard", () => {
    const tiers = [makeTier(TIER_2, "Bản đặc biệt", 2, true), makeTier(TIER_1, "Bản sớm", 1, true)]
    const survey: Pick<CampaignSurvey, "questions" | "published_at"> = {
      published_at: "2026-11-12T00:00:00Z",
      questions: [
        { id: "size", label: "Kích cỡ", type: "choice", required: true, options: ["S", "M", "L"] },
        { id: "note", label: "Tên khắc", type: "text", required: false },
      ],
    }
    const responses = new Map<string, PledgeSurveyResponse>([
      [
        PLEDGE_1,
        {
          id: "r1",
          survey_id: "s1",
          campaign_id: CAMPAIGN,
          contribution_id: PLEDGE_1,
          answers: { size: "L", note: "Minh" },
          submitted_at: "2026-11-13T04:00:00Z",
          updated_at: "2026-11-13T04:00:00Z",
        },
      ],
    ])

    const unpaidBogus = {
      ...makePledge({ id: "unpaid-row", reference_code: "GVUNPAID" }),
      status: "pending",
    } as unknown as FulfillmentPledge

    const batch = buildPackingSlipsBatch({
      pledges: [
        makePledge({
          id: PLEDGE_1,
          reference_code: "GVBK1001",
          reward_tier_id: TIER_2,
          fulfillment_status: "in_progress",
          fulfillment_note: "Hộp quà đỏ",
        }),
        makePledge({
          id: PLEDGE_2,
          reference_code: "GVBK1002",
          public_name: null,
          is_anonymous: true,
          reward_tier_id: TIER_1,
          shipping_address: null,
          fulfillment_status: null,
        }),
        makePledge({
          id: PLEDGE_3,
          reference_code: "GVBK1003",
          reward_tier_id: null,
          shipping_address: null,
        }),
        unpaidBogus,
      ],
      startIndex: 101,
      tiers,
      survey,
      responsesByContributionId: responses,
    })

    // Unpaid row filtered out by defense-in-depth runtime guard.
    expect(batch.slips).toHaveLength(3)
    expect(batch.slips.map((s) => s.slipNumber)).toEqual([101, 102, 103])
    expect(batch.slips[0].surveyAnswered).toBe(true)
    expect(batch.slips[0].surveyEntries).toEqual([
      { questionId: "size", label: "Kích cỡ", answer: "L" },
      { questionId: "note", label: "Tên khắc", answer: "Minh" },
    ])
    expect(batch.slips[1].backerName).toBe("Người ủng hộ")
    expect(batch.slips[1].hasShippingAddress).toBe(false)
    expect(batch.slips[1].surveyAnswered).toBe(false)
    expect(batch.slips[2].tierTitle).toBe("Không nhận quà")

    // Missing counts: PLEDGE_2 needs shipping but lacks address; PLEDGE_2 & PLEDGE_3 lack survey responses.
    expect(batch.missingAddressCount).toBe(1)
    expect(batch.missingSurveyCount).toBe(2)

    // Manifest ordered by sort_order: Bản sớm (1) -> Bản đặc biệt (2) -> Không nhận quà (last).
    expect(batch.manifest).toEqual([
      {
        tierId: TIER_1,
        tierTitle: "Bản sớm",
        count: 1,
        withAddressCount: 0,
        surveyAnsweredCount: 0,
        surveyMissingCount: 1,
      },
      {
        tierId: TIER_2,
        tierTitle: "Bản đặc biệt",
        count: 1,
        withAddressCount: 1,
        surveyAnsweredCount: 1,
        surveyMissingCount: 0,
      },
      {
        tierId: null,
        tierTitle: "Không nhận quà",
        count: 1,
        withAddressCount: 0,
        surveyAnsweredCount: 0,
        surveyMissingCount: 1,
      },
    ])
  })
})
