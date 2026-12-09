import { describe, expect, it } from "vitest"

import type { Db } from "@/lib/campaigns"
import { FINANCE_ROLES } from "@/lib/receiving-accounts"
import { fakeDb, op, type Call, type Handler } from "@/test/fake-db"

import {
  ADMIN_REFUNDS_CSV_HEADERS,
  ADMIN_REFUNDS_MAX_QUERY_LENGTH,
  adminRefundsExportFilename,
  adminRefundsExportHref,
  adminRefundsHref,
  buildAdminRefundsCsv,
  classifyAgingBucket,
  computeAdminRefundsSummary,
  computeWaitAgeDays,
  countActiveAdminRefundsFilters,
  DEFAULT_ADMIN_REFUNDS_FILTERS,
  enrichRefundCampaigns,
  filterAndSortAdminRefunds,
  hasActiveAdminRefundsFilters,
  isFinanceStaffForRefunds,
  loadAdminRefundsWorkbench,
  neutralizeRefundCsvCell,
  parseAdminRefundsFilters,
  UNEXPLAINED_SCAN_LIMIT,
  type CampaignWithUnexplainedOutgoing,
} from "./admin-refunds-workbench"

const NOW = new Date("2026-12-10T12:00:00.000Z")
const CAMP_OVERDUE = "11111111-1111-4111-8111-111111111111"
const CAMP_WARNING = "22222222-2222-4222-8222-222222222222"
const CAMP_FRESH = "33333333-3333-4333-8333-333333333333"
const CAMP_OTHER = "44444444-4444-4444-8444-444444444444"

function sampleCampaigns(): CampaignWithUnexplainedOutgoing[] {
  return [
    {
      campaign_id: CAMP_OVERDUE,
      title: "Quỹ Hỗ Trợ Miền Trung",
      status: "live",
      count: 2,
      amount: 500_000,
      oldest_booked_at: "2026-12-01T10:00:00.000Z", // 9 days before NOW
    },
    {
      campaign_id: CAMP_WARNING,
      title: "Học bổng Ánh Sáng",
      status: "closed",
      count: 5,
      amount: 1_200_000,
      oldest_booked_at: "2026-12-06T08:00:00.000Z", // 4 days before NOW
    },
    {
      campaign_id: CAMP_FRESH,
      title: "Dự án Sách Cho Em",
      status: "succeeded",
      count: 1,
      amount: 2_500_000,
      oldest_booked_at: "2026-12-09T10:00:00.000Z", // 1 day before NOW
    },
    {
      campaign_id: CAMP_OTHER,
      title: "Quỹ Tạm Dừng",
      status: "suspended",
      count: 3,
      amount: 300_000,
      oldest_booked_at: "2026-12-03T12:00:00.000Z", // exactly 7 days before NOW
    },
  ]
}

describe("computeWaitAgeDays & classifyAgingBucket", () => {
  it("computes whole non-negative days and classifies exact SLA bucket boundaries", () => {
    expect(computeWaitAgeDays("2026-12-10T12:00:00.000Z", NOW)).toBe(0)
    expect(classifyAgingBucket(0)).toBe("fresh")

    // 2 days 23 hours -> 2 days -> fresh (< 3d)
    expect(computeWaitAgeDays("2026-12-07T13:00:00.000Z", NOW)).toBe(2)
    expect(classifyAgingBucket(2)).toBe("fresh")

    // Exactly 3 days -> warning_3d (3-6d)
    expect(computeWaitAgeDays("2026-12-07T12:00:00.000Z", NOW)).toBe(3)
    expect(classifyAgingBucket(3)).toBe("warning_3d")

    // 6 days 23 hours -> 6 days -> warning_3d (3-6d)
    expect(computeWaitAgeDays("2026-12-03T13:00:00.000Z", NOW)).toBe(6)
    expect(classifyAgingBucket(6)).toBe("warning_3d")

    // Exactly 7 days -> overdue_7d (>= 7d)
    expect(computeWaitAgeDays("2026-12-03T12:00:00.000Z", NOW)).toBe(7)
    expect(classifyAgingBucket(7)).toBe("overdue_7d")

    // Future or invalid timestamps clamp safely to 0 / fresh
    expect(computeWaitAgeDays("2026-12-20T00:00:00.000Z", NOW)).toBe(0)
    expect(computeWaitAgeDays("not-a-date", NOW)).toBe(0)
  })
})

describe("enrichRefundCampaigns & computeAdminRefundsSummary", () => {
  it("computes accurate KPI totals, oldest wait age, aging buckets, and truncation metadata", () => {
    const enriched = enrichRefundCampaigns(sampleCampaigns(), NOW)
    const summary = computeAdminRefundsSummary(enriched, { truncated: true, scanLimit: UNEXPLAINED_SCAN_LIMIT })

    expect(summary).toEqual({
      affectedCampaignsCount: 4,
      totalUnexplainedCount: 11,
      totalAmountVnd: 4_500_000,
      oldestWaitDays: 9,
      oldestBookedAt: "2026-12-01T10:00:00.000Z",
      agingCounts: { overdue_7d: 2, warning_3d: 1, fresh: 1 },
      agingTransferCounts: { overdue_7d: 5, warning_3d: 5, fresh: 1 },
      agingAmountVnd: { overdue_7d: 800_000, warning_3d: 1_200_000, fresh: 2_500_000 },
      truncated: true,
      scanLimit: UNEXPLAINED_SCAN_LIMIT,
    })
  })

  it("handles empty list cleanly", () => {
    const summary = computeAdminRefundsSummary([])
    expect(summary).toEqual({
      affectedCampaignsCount: 0,
      totalUnexplainedCount: 0,
      totalAmountVnd: 0,
      oldestWaitDays: 0,
      oldestBookedAt: null,
      agingCounts: { overdue_7d: 0, warning_3d: 0, fresh: 0 },
      agingTransferCounts: { overdue_7d: 0, warning_3d: 0, fresh: 0 },
      agingAmountVnd: { overdue_7d: 0, warning_3d: 0, fresh: 0 },
      truncated: false,
      scanLimit: UNEXPLAINED_SCAN_LIMIT,
    })
  })
})

describe("parseAdminRefundsFilters & URL builders", () => {
  it("parses valid params and falls back safely for unknown or malformed values", () => {
    expect(parseAdminRefundsFilters({})).toEqual(DEFAULT_ADMIN_REFUNDS_FILTERS)

    expect(
      parseAdminRefundsFilters({
        aging: "overdue_7d",
        status: "live",
        q: "  Miền\tTrung\n ",
        sort: "amount_desc",
      })
    ).toEqual({
      aging: "overdue_7d",
      status: "live",
      q: "Miền Trung",
      sort: "amount_desc",
    })

    // Array params pick first; unknown enum values fall back to defaults
    expect(
      parseAdminRefundsFilters({
        aging: ["warning_3d", "fresh"],
        status: "bogus",
        q: "x".repeat(ADMIN_REFUNDS_MAX_QUERY_LENGTH + 50),
        sort: "unknown",
      })
    ).toEqual({
      aging: "warning_3d",
      status: "all",
      q: "x".repeat(ADMIN_REFUNDS_MAX_QUERY_LENGTH),
      sort: "oldest",
    })
  })

  it("counts active filters (excluding default sort) and builds canonical page & export URLs", () => {
    expect(hasActiveAdminRefundsFilters(DEFAULT_ADMIN_REFUNDS_FILTERS)).toBe(false)
    expect(countActiveAdminRefundsFilters(DEFAULT_ADMIN_REFUNDS_FILTERS)).toBe(0)

    const active = { aging: "overdue_7d" as const, status: "other" as const, q: "Quỹ A", sort: "count_desc" as const }
    expect(hasActiveAdminRefundsFilters(active)).toBe(true)
    expect(countActiveAdminRefundsFilters(active)).toBe(3)

    expect(adminRefundsHref()).toBe("/admin/refunds")
    expect(adminRefundsHref(DEFAULT_ADMIN_REFUNDS_FILTERS)).toBe("/admin/refunds")
    expect(adminRefundsHref(active)).toBe(
      "/admin/refunds?aging=overdue_7d&status=other&q=Qu%E1%BB%B9+A&sort=count_desc"
    )

    expect(adminRefundsExportHref()).toBe("/admin/refunds/export")
    expect(adminRefundsExportHref(active)).toBe(
      "/admin/refunds/export?aging=overdue_7d&status=other&q=Qu%E1%BB%B9+A&sort=count_desc"
    )
  })

  it("formats export filename as give-admin-refunds-YYYY-MM-DD.csv in Vietnam local date (UTC+7)", () => {
    // 2026-12-09 18:00 UTC === 2026-12-10 01:00 UTC+7
    expect(adminRefundsExportFilename(new Date("2026-12-09T18:00:00.000Z"))).toBe("give-admin-refunds-2026-12-10.csv")
    expect(adminRefundsExportFilename(new Date("2026-12-09T10:00:00.000Z"))).toBe("give-admin-refunds-2026-12-09.csv")
  })
})

describe("filterAndSortAdminRefunds", () => {
  const items = enrichRefundCampaigns(sampleCampaigns(), NOW)

  it("filters by aging bucket", () => {
    expect(
      filterAndSortAdminRefunds(items, { ...DEFAULT_ADMIN_REFUNDS_FILTERS, aging: "overdue_7d" }).map(
        (c) => c.campaign_id
      )
    ).toEqual([CAMP_OVERDUE, CAMP_OTHER])

    expect(
      filterAndSortAdminRefunds(items, { ...DEFAULT_ADMIN_REFUNDS_FILTERS, aging: "warning_3d" }).map(
        (c) => c.campaign_id
      )
    ).toEqual([CAMP_WARNING])

    expect(
      filterAndSortAdminRefunds(items, { ...DEFAULT_ADMIN_REFUNDS_FILTERS, aging: "fresh" }).map((c) => c.campaign_id)
    ).toEqual([CAMP_FRESH])
  })

  it("filters by campaign status including primary statuses and other", () => {
    expect(
      filterAndSortAdminRefunds(items, { ...DEFAULT_ADMIN_REFUNDS_FILTERS, status: "live" }).map((c) => c.campaign_id)
    ).toEqual([CAMP_OVERDUE])

    expect(
      filterAndSortAdminRefunds(items, { ...DEFAULT_ADMIN_REFUNDS_FILTERS, status: "closed" }).map((c) => c.campaign_id)
    ).toEqual([CAMP_WARNING])

    expect(
      filterAndSortAdminRefunds(items, { ...DEFAULT_ADMIN_REFUNDS_FILTERS, status: "succeeded" }).map(
        (c) => c.campaign_id
      )
    ).toEqual([CAMP_FRESH])

    expect(filterAndSortAdminRefunds(items, { ...DEFAULT_ADMIN_REFUNDS_FILTERS, status: "failed" })).toHaveLength(0)

    expect(
      filterAndSortAdminRefunds(items, { ...DEFAULT_ADMIN_REFUNDS_FILTERS, status: "other" }).map((c) => c.campaign_id)
    ).toEqual([CAMP_OTHER])
  })

  it("searches by campaign title (Vietnamese diacritic-insensitive) or campaign ID", () => {
    expect(
      filterAndSortAdminRefunds(items, { ...DEFAULT_ADMIN_REFUNDS_FILTERS, q: "mien trung" }).map((c) => c.campaign_id)
    ).toEqual([CAMP_OVERDUE])

    expect(
      filterAndSortAdminRefunds(items, { ...DEFAULT_ADMIN_REFUNDS_FILTERS, q: "Ánh Sáng" }).map((c) => c.campaign_id)
    ).toEqual([CAMP_WARNING])

    expect(
      filterAndSortAdminRefunds(items, { ...DEFAULT_ADMIN_REFUNDS_FILTERS, q: "33333333-3333" }).map(
        (c) => c.campaign_id
      )
    ).toEqual([CAMP_FRESH])
  })

  it("sorts deterministically by oldest, amount_desc, and count_desc", () => {
    expect(
      filterAndSortAdminRefunds(items, { ...DEFAULT_ADMIN_REFUNDS_FILTERS, sort: "oldest" }).map((c) => c.campaign_id)
    ).toEqual([CAMP_OVERDUE, CAMP_OTHER, CAMP_WARNING, CAMP_FRESH])

    expect(
      filterAndSortAdminRefunds(items, { ...DEFAULT_ADMIN_REFUNDS_FILTERS, sort: "amount_desc" }).map(
        (c) => c.campaign_id
      )
    ).toEqual([CAMP_FRESH, CAMP_WARNING, CAMP_OVERDUE, CAMP_OTHER])

    expect(
      filterAndSortAdminRefunds(items, { ...DEFAULT_ADMIN_REFUNDS_FILTERS, sort: "count_desc" }).map(
        (c) => c.campaign_id
      )
    ).toEqual([CAMP_WARNING, CAMP_OTHER, CAMP_OVERDUE, CAMP_FRESH])
  })
})

describe("buildAdminRefundsCsv & formula neutralization", () => {
  it("neutralizes all CSV formula triggers (=, +, -, @, \\t, \\r, \\n) including after leading whitespace", () => {
    expect(neutralizeRefundCsvCell("=CMD|' /C calc'!A0")).toBe("'=CMD|' /C calc'!A0")
    expect(neutralizeRefundCsvCell("+1+1")).toBe("'+1+1")
    expect(neutralizeRefundCsvCell("-2+3")).toBe("'-2+3")
    expect(neutralizeRefundCsvCell("@SUM(A1:A2)")).toBe("'@SUM(A1:A2)")
    expect(neutralizeRefundCsvCell("\tHello")).toBe("'\tHello")
    expect(neutralizeRefundCsvCell("\rHello")).toBe("'\rHello")
    expect(neutralizeRefundCsvCell("\nHello")).toBe("'\nHello")
    expect(neutralizeRefundCsvCell("  \u200B=HYPERLINK()")).toBe("'  \u200B=HYPERLINK()")
    expect(neutralizeRefundCsvCell("Quỹ bình thường")).toBe("Quỹ bình thường")
    expect(neutralizeRefundCsvCell(500_000)).toBe(500_000)
  })

  it("serializes UTF-8 BOM, RFC-4180 quoting, formula-neutralized cells, and Vietnamese headers", () => {
    const items = enrichRefundCampaigns(
      [
        {
          campaign_id: CAMP_OVERDUE,
          title: '=SUM(1,2), "Miền Trung"',
          status: "live",
          count: 2,
          amount: 500_000,
          oldest_booked_at: "2026-12-01T18:00:00.000Z", // 2026-12-02 in UTC+7
        },
        {
          campaign_id: CAMP_FRESH,
          title: null,
          status: null,
          count: 1,
          amount: 100_000,
          oldest_booked_at: "2026-12-09T02:00:00.000Z",
        },
      ],
      NOW
    )

    const csv = buildAdminRefundsCsv(items)
    expect(csv.startsWith("\uFEFF")).toBe(true)

    const lines = csv.slice(1).split("\r\n")
    expect(lines).toHaveLength(3)
    expect(lines[0]).toBe(ADMIN_REFUNDS_CSV_HEADERS.join(","))
    expect(lines[1]).toBe(
      `${CAMP_OVERDUE},"\'=SUM(1,2), ""Miền Trung""",Đang gây quỹ,2,500000,2026-12-02,8,Quá hạn >= 7 ngày`
    )
    expect(lines[2]).toBe(`${CAMP_FRESH},${CAMP_FRESH},Không rõ,1,100000,2026-12-09,1,Mới < 3 ngày`)
  })
})

describe("isFinanceStaffForRefunds & loadAdminRefundsWorkbench", () => {
  it("checks is_admin with FINANCE_ROLES and throws on RPC errors", async () => {
    const calls: Call[] = []
    const okDb = fakeDb(() => ({ data: true }), calls) as unknown as Db
    expect(await isFinanceStaffForRefunds(okDb)).toBe(true)
    expect(calls[0].target).toBe("rpc:is_admin")
    expect(op(calls[0], "args")).toEqual([{ p_roles: FINANCE_ROLES }])

    const errDb = fakeDb(() => ({ error: { code: "PGRST301", message: "JWT expired" } })) as unknown as Db
    await expect(isFinanceStaffForRefunds(errDb)).rejects.toMatchObject({ code: "PGRST301" })
  })

  it("loads unexplained outgoing campaigns under RLS and computes enriched summary & truncation", async () => {
    const handler: Handler = (call) => {
      if (call.target === "bank_transactions") {
        return {
          data: [
            { campaign_id: CAMP_OVERDUE, amount: "200000", booked_at: "2026-12-01T10:00:00.000Z", returned: [] },
            { campaign_id: CAMP_OVERDUE, amount: "300000", booked_at: "2026-12-05T10:00:00.000Z", returned: [] },
          ],
        }
      }
      if (call.target === "rpc:managed_campaigns") {
        return { data: [{ id: CAMP_OVERDUE, title: "Quỹ Hỗ Trợ", status: "live" }] }
      }
      return undefined
    }

    const db = fakeDb(handler) as unknown as Db
    const data = await loadAdminRefundsWorkbench(db, { limit: 2, now: NOW })

    expect(data.truncated).toBe(true)
    expect(data.scanLimit).toBe(2)
    expect(data.items).toHaveLength(1)
    expect(data.items[0]).toMatchObject({
      campaign_id: CAMP_OVERDUE,
      title: "Quỹ Hỗ Trợ",
      status: "live",
      count: 2,
      amount: 500_000,
      waitDays: 9,
      aging: "overdue_7d",
    })
    expect(data.summary.truncated).toBe(true)
    expect(data.summary.totalAmountVnd).toBe(500_000)
    expect(data.summary.agingCounts.overdue_7d).toBe(1)
  })
})
