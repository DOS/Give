import { describe, expect, it } from "vitest"

import type { Db } from "./campaigns"
import {
  buildMonthlyPlansLedgerCsv,
  buildUpcomingReminderSchedule,
  clampDayToMonth,
  daysInCalendarMonth,
  filterAndOrderPlans,
  groupPlanMetrics,
  listMonthlyPlans,
  listPlanContributionsKeyset,
  MONTHLY_PLANS_CSV_HEADERS,
  monthlyPlansExportFilename,
  monthlyPlansExportHref,
  monthlyPlansHref,
  parseMonthlyPlansStatusFilter,
  PLAN_CONTRIBUTIONS_MAX_ROWS,
  planContributionCursorFilter,
  publicPlanCampaignHref,
  publicPlanStatementLink,
  scanPlanContributionsBounded,
  summarizeMonthlyPlansHub,
  type MonthlyPlanRow,
  type PlanContributionRow,
} from "./monthly-plans-hub"
import { fakeDb, op, type Call } from "@/test/fake-db"

const USER = "11111111-1111-4111-8111-111111111111"
const PLAN_1 = "44444444-4444-4444-8444-444444444441"
const PLAN_2 = "44444444-4444-4444-8444-444444444442"
const CAMP_1 = "22222222-2222-4222-8222-222222222221"
const CAMP_2 = "22222222-2222-4222-8222-222222222222"

function makePlan(overrides: Partial<MonthlyPlanRow> = {}): MonthlyPlanRow {
  return {
    id: PLAN_1,
    campaign_id: CAMP_1,
    amount: 200_000,
    day_of_month: 15,
    status: "active",
    ended_reason: null,
    next_period: "2026-12-01",
    created_at: "2026-10-01T01:00:00.000Z",
    ended_at: null,
    campaign: {
      slug: "bua-trua-cho-em",
      title: "Bữa trưa cho em",
      status: "live",
      ends_at: "2027-06-30T17:00:00.000Z",
    },
    ...overrides,
  }
}

function makeContribution(overrides: Partial<PlanContributionRow> = {}): PlanContributionRow {
  return {
    id: "33333333-3333-4333-8333-333333333331",
    kind: "donation",
    campaign_id: CAMP_1,
    reference_code: "GVPLAN001",
    intended_amount: 200_000,
    received_amount: 200_000,
    status: "received",
    is_anonymous: false,
    created_at: "2026-11-15T01:00:00.000Z",
    plan_id: PLAN_1,
    plan_period: "2026-11-01",
    campaign: {
      slug: "bua-trua-cho-em",
      title: "Bữa trưa cho em",
      status: "live",
    },
    ...overrides,
  }
}

describe("monthly-plans-hub URL, filter, and link helpers (DOS/Give#444)", () => {
  it("parses status filter safely and builds clean hrefs and ASCII filenames", () => {
    expect(parseMonthlyPlansStatusFilter({})).toBe("all")
    expect(parseMonthlyPlansStatusFilter({ status: "active" })).toBe("active")
    expect(parseMonthlyPlansStatusFilter({ status: "ended" })).toBe("ended")
    expect(parseMonthlyPlansStatusFilter({ status: "https://evil.test" })).toBe("all")
    expect(parseMonthlyPlansStatusFilter({ status: ["ended", "active"] })).toBe("ended")

    expect(monthlyPlansHref("all")).toBe("/quan-ly/dinh-ky")
    expect(monthlyPlansHref("active")).toBe("/quan-ly/dinh-ky?status=active")
    expect(monthlyPlansHref("ended")).toBe("/quan-ly/dinh-ky?status=ended")

    expect(monthlyPlansExportHref("all")).toBe("/quan-ly/dinh-ky/export")
    expect(monthlyPlansExportHref("active")).toBe("/quan-ly/dinh-ky/export?status=active")
    expect(monthlyPlansExportHref("ended")).toBe("/quan-ly/dinh-ky/export?status=ended")

    expect(monthlyPlansExportFilename("all")).toBe("give-ung-ho-hang-thang.csv")
    expect(monthlyPlansExportFilename("active")).toBe("give-ung-ho-hang-thang-active.csv")
    expect(monthlyPlansExportFilename("ended")).toBe("give-ung-ho-hang-thang-ended.csv")
  })

  it("gates public campaign and statement links strictly on isPublicStatus + SLUG_PATTERN", () => {
    expect(publicPlanCampaignHref({ slug: "bua-trua", status: "live" })).toBe("/chien-dich/bua-trua")
    expect(publicPlanCampaignHref({ slug: "bua-trua", status: "closed" })).toBe("/chien-dich/bua-trua")
    expect(publicPlanCampaignHref({ slug: "bua-trua", status: "suspended" })).toBeNull()
    expect(publicPlanCampaignHref({ slug: "bua-trua", status: "cancelled" })).toBeNull()
    expect(publicPlanCampaignHref({ slug: "../evil", status: "live" })).toBeNull()
    expect(publicPlanCampaignHref(null)).toBeNull()

    expect(publicPlanStatementLink({ slug: "bua-trua", status: "live" })).toBe("/chien-dich/bua-trua/sao-ke")
    expect(publicPlanStatementLink({ slug: "bua-trua", status: "live" }, "https://give.vn")).toBe(
      "https://give.vn/chien-dich/bua-trua/sao-ke"
    )
    expect(publicPlanStatementLink({ slug: "bua-trua", status: "live" }, undefined, "GVPLAN001")).toBe(
      "/chien-dich/bua-trua/sao-ke?q=GVPLAN001"
    )
    expect(publicPlanStatementLink({ slug: "bua-trua", status: "closed" }, "https://give.vn", "  GV 01&x=1  ")).toBe(
      "https://give.vn/chien-dich/bua-trua/sao-ke?q=GV%2001%26x%3D1"
    )
    expect(publicPlanStatementLink({ slug: "bua-trua", status: "live" }, undefined, "   ")).toBe(
      "/chien-dich/bua-trua/sao-ke"
    )
    expect(publicPlanStatementLink({ slug: "bua-trua", status: "live" }, undefined, null)).toBe(
      "/chien-dich/bua-trua/sao-ke"
    )
    expect(publicPlanStatementLink({ slug: "bua-trua", status: "draft" }, "https://give.vn")).toBe("")
    expect(publicPlanStatementLink({ slug: "bua-trua", status: "draft" }, undefined, "GVPLAN001")).toBe("")
    expect(publicPlanStatementLink({ slug: "bua-trua", status: "suspended" }, "https://give.vn", "GVPLAN001")).toBe("")
    expect(publicPlanStatementLink({ slug: "BAD_SLUG", status: "live" }, "https://give.vn")).toBe("")
    expect(publicPlanStatementLink({ slug: "BAD_SLUG", status: "live" }, undefined, "GVPLAN001")).toBe("")
  })

  it("orders active plans before ended plans and filters by status", () => {
    const ended = makePlan({ id: PLAN_2, status: "ended", ended_reason: "donor_cancelled" })
    const active = makePlan({ id: PLAN_1, status: "active" })
    expect(filterAndOrderPlans([ended, active], "all").map((p) => p.id)).toEqual([PLAN_1, PLAN_2])
    expect(filterAndOrderPlans([ended, active], "active").map((p) => p.id)).toEqual([PLAN_1])
    expect(filterAndOrderPlans([ended, active], "ended").map((p) => p.id)).toEqual([PLAN_2])
  })
})

describe("honest VND math and __proto__-safe Map grouping", () => {
  it("sums lifetime confirmed VND strictly from received_amount where status === received and separates active intention", () => {
    const plans = [
      makePlan({ id: PLAN_1, amount: 200_000, status: "active" }),
      makePlan({ id: PLAN_2, campaign_id: CAMP_2, amount: 500_000, status: "ended", ended_reason: "donor_cancelled" }),
    ]
    const contributions = [
      makeContribution({ id: "c1", status: "received", intended_amount: 200_000, received_amount: 250_000 }),
      makeContribution({ id: "c2", status: "awaiting_transfer", intended_amount: 200_000, received_amount: 200_000 }),
      makeContribution({ id: "c3", status: "expired", intended_amount: 300_000, received_amount: 300_000 }),
      makeContribution({
        id: "c4",
        plan_id: PLAN_2,
        campaign_id: CAMP_2,
        status: "received",
        intended_amount: 500_000,
        received_amount: 500_000,
      }),
    ]

    const summary = summarizeMonthlyPlansHub(plans, contributions)
    expect(summary).toEqual({
      totalPlansCount: 2,
      activePlansCount: 1,
      endedPlansCount: 1,
      activeMonthlyIntentionVnd: 200_000,
      lifetimeConfirmedVnd: 750_000,
      lifetimeConfirmedCount: 2,
      lifetimeIssuedCount: 4,
    })
  })

  it("handles __proto__ and constructor keys safely via Map grouping", () => {
    const protoPlan = makePlan({ id: "__proto__", campaign_id: "constructor" })
    const row = makeContribution({ id: "c-proto", plan_id: "__proto__", campaign_id: "constructor" })
    const metrics = groupPlanMetrics([protoPlan], [row], new Date("2026-11-20T03:00:00.000Z"))
    expect(metrics.get("__proto__")?.confirmedVnd).toBe(200_000)
    expect(metrics.get("__proto__")?.history).toHaveLength(1)
  })
})

describe("Vietnam-time (UTC+07:00) 30-day upcoming reminder schedule", () => {
  it("clamps short-month days cleanly (day 31 in Feb non-leap, leap Feb, and Apr)", () => {
    expect(daysInCalendarMonth(2026, 2)).toBe(28)
    expect(daysInCalendarMonth(2028, 2)).toBe(29)
    expect(daysInCalendarMonth(2026, 4)).toBe(30)
    expect(clampDayToMonth(2026, 2, 31)).toBe(28)
    expect(clampDayToMonth(2028, 2, 31)).toBe(29)
    expect(clampDayToMonth(2026, 4, 31)).toBe(30)
  })

  it("computes short-month Feb schedule in Asia/Ho_Chi_Minh (UTC+07:00) and respects campaign ends_at", () => {
    // 2026-01-30 01:00+07:00 = 2026-01-29T18:00:00.000Z (UTC date is Jan 29, VN date is Jan 30!)
    const now = new Date("2026-01-29T18:00:00.000Z")
    const plans = [
      makePlan({
        id: PLAN_1,
        campaign_id: CAMP_1,
        day_of_month: 31,
        next_period: "2026-02-01",
        campaign: {
          slug: "feb-open",
          title: "Chiến dịch mở qua tháng 2",
          status: "live",
          ends_at: "2026-03-31T17:00:00.000Z",
        },
      }),
      makePlan({
        id: PLAN_2,
        campaign_id: CAMP_2,
        day_of_month: 31,
        next_period: "2026-02-01",
        campaign: {
          slug: "feb-ending-early",
          title: "Chiến dịch kết thúc trước ngày 28/02",
          status: "live",
          ends_at: "2026-02-20T17:00:00.000Z",
        },
      }),
    ]

    const schedule = buildUpcomingReminderSchedule(plans, [], now, 30)
    expect(schedule).toHaveLength(1)
    expect(schedule[0]).toMatchObject({
      kind: "scheduled_issuance",
      planId: PLAN_1,
      period: "2026-02-01",
      periodLabel: "02/2026",
      scheduledDateLabel: "28/02/2026",
      daysUntil: 29,
      referenceCode: null,
      vietQrHref: null,
    })
  })

  it("places currently payable this-month donation first with direct VietQR link alongside next month issuance", () => {
    // 2026-11-20 10:00+07:00
    const now = new Date("2026-11-20T03:00:00.000Z")
    const plan = makePlan({
      id: PLAN_1,
      day_of_month: 5,
      next_period: "2026-12-01",
    })
    const openCurrent = makeContribution({
      id: "c-open",
      reference_code: "GVOPEN123",
      status: "awaiting_transfer",
      intended_amount: 200_000,
      received_amount: 0,
      plan_period: "2026-11-01",
    })

    const schedule = buildUpcomingReminderSchedule([plan], [openCurrent], now, 30)
    expect(schedule).toHaveLength(2)
    expect(schedule[0]).toMatchObject({
      kind: "payable_now",
      period: "2026-11-01",
      referenceCode: "GVOPEN123",
      vietQrHref: "/donations/GVOPEN123",
      daysUntil: 0,
    })
    expect(schedule[1]).toMatchObject({
      kind: "scheduled_issuance",
      period: "2026-12-01",
      scheduledDateLabel: "05/12/2026",
      daysUntil: 15,
    })
  })

  it("excludes ended plans, non-live campaigns, and reminders outside the 30-day window", () => {
    const now = new Date("2026-11-01T03:00:00.000Z")
    const plans = [
      makePlan({ id: "p-ended", status: "ended", ended_reason: "donor_cancelled" }),
      makePlan({
        id: "p-suspended",
        campaign: { slug: "s", title: "Suspended", status: "suspended", ends_at: "2027-01-01T00:00:00Z" },
      }),
      makePlan({
        id: "p-far",
        day_of_month: 15,
        next_period: "2026-12-01", // 44 days away from Nov 1 -> outside 30-day window
      }),
    ]
    expect(buildUpcomingReminderSchedule(plans, [], now, 30)).toEqual([])
  })
})

describe("bounded keyset scan and CSV builder", () => {
  it("builds exact tie-breaker cursor filter and handles PGRST103 cleanly", async () => {
    expect(planContributionCursorFilter({ created_at: "2026-11-15T01:00:00.000Z", id: "abc" })).toBe(
      'created_at.lt."2026-11-15T01:00:00.000Z",and(created_at.eq."2026-11-15T01:00:00.000Z",id.lt."abc")'
    )

    const calls: Call[] = []
    const db = fakeDb(() => ({ error: { code: "PGRST103", message: "Range Not Satisfiable" } }), calls) as unknown as Db
    expect(await listMonthlyPlans(db, USER)).toEqual({ plans: [], isTruncated: false })
    expect(await listPlanContributionsKeyset(db, USER)).toEqual({ rows: [], nextCursor: null, hasMore: false })
  })

  it("scans keyset batches up to cap and accurately reports isTruncated with +1 lookahead", async () => {
    const makeRows = (count: number) =>
      Array.from({ length: count }, (_, idx) =>
        makeContribution({
          id: `33333333-3333-4333-8333-${String(count - idx).padStart(12, "0")}`,
          reference_code: `GV${String(idx).padStart(7, "2")}`,
          created_at: new Date(Date.UTC(2026, 10, 20, 0, 0, 0) - idx * 1000).toISOString(),
        })
      )

    const run = async (total: number) => {
      const dataset = makeRows(total)
      let offset = 0
      const calls: Call[] = []
      const db = fakeDb((call) => {
        const limit = Number(op(call, "limit")?.[0] ?? 11)
        const slice = dataset.slice(offset, offset + limit)
        offset += Math.min(limit - 1, slice.length)
        return { data: slice }
      }, calls) as unknown as Db
      const res = await scanPlanContributionsBounded(db, USER, { maxRows: 12, batchSize: 5 })
      return { res, calls }
    }

    const exact = await run(12)
    expect(exact.res.rows).toHaveLength(12)
    expect(exact.res.isTruncated).toBe(false)
    expect(exact.calls[0].ops).toContainEqual(["eq", "contributor_user_id", USER])
    expect(exact.calls[0].ops).toContainEqual(["not", "plan_id", "is", null])

    const over = await run(13)
    expect(over.res.rows).toHaveLength(12)
    expect(over.res.isTruncated).toBe(true)
    expect(PLAN_CONTRIBUTIONS_MAX_ROWS).toBe(5_000)
  })

  it("emits UTF-8 BOM, DDE-safe zero-PII CSV with honest received_amount and gated statement URL", () => {
    const plan = makePlan({
      campaign: {
        slug: "bua-trua-cho-em",
        title: "=SUM(A1:A2) Bữa trưa",
        status: "live",
        ends_at: "2027-06-30T17:00:00.000Z",
      },
    })
    const planMap = new Map([[plan.id, plan]])
    const rows = [
      makeContribution({
        id: "r1",
        status: "received",
        intended_amount: 200_000,
        received_amount: 200_000,
        campaign: { slug: "bua-trua-cho-em", title: "=SUM(A1:A2) Bữa trưa", status: "live" },
      }),
      makeContribution({
        id: "r2",
        reference_code: "GVEXP0002",
        status: "expired",
        intended_amount: 200_000,
        received_amount: 200_000, // Even if non-zero in a synthetic row, non-received MUST export 0
        is_anonymous: true,
        campaign: { slug: "hidden-camp", title: "Chiến dịch tạm dừng", status: "suspended" },
      }),
    ]

    const csv = buildMonthlyPlansLedgerCsv(rows, planMap, { origin: "https://give.vn" })
    expect(csv.startsWith("\uFEFF")).toBe(true)
    const lines = csv.slice(1).split("\r\n")
    expect(lines[0]).toBe(MONTHLY_PLANS_CSV_HEADERS.join(","))
    expect(lines).toHaveLength(3)
    // Formula trigger neutralized, bare statement URL (no ?q=) present for live campaign (CSV backward compatibility)
    expect(lines[1]).toContain("'=SUM(A1:A2) Bữa trưa")
    expect(lines[1]).toContain(",200000,200000,Đã nhận,Không,")
    expect(lines[1]).toContain("https://give.vn/chien-dich/bua-trua-cho-em/sao-ke")
    expect(lines[1]).not.toContain("?q=")
    // Non-received exports 0 confirmed VND and omits statement URL for suspended campaign
    expect(lines[2]).toContain(",200000,0,Mã QR đã hết hạn,Có,")
    expect(lines[2]).not.toContain("/chien-dich/hidden-camp/sao-ke")
  })
})
