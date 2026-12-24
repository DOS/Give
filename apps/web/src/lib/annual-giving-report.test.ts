import { describe, expect, it } from "vitest"

import { fakeDb, op, type Call } from "@/test/fake-db"

import {
  ANNUAL_REPORT_MAX_ROWS,
  annualGivingReportHref,
  annualReportPeriodLabel,
  buildAnnualGivingReport,
  FALLBACK_CAMPAIGN_TITLE,
  fetchAnnualReportRows,
  GROSS_RECEIVED_REFUND_CAVEAT,
  NON_TAX_INVOICE_DISCLAIMER,
  parseAnnualReportYear,
} from "./annual-giving-report"
import type { Db } from "./campaigns"
import { MY_CONTRIBUTION_EXPORT_COLUMNS, type MyContributionExportRow } from "./my-contributions"

const USER = "11111111-1111-4111-8111-111111111111"

function makeRow(overrides: Partial<MyContributionExportRow> = {}): MyContributionExportRow {
  return {
    id: "33333333-3333-4333-8333-333333333333",
    kind: "donation",
    campaign_id: "22222222-2222-4222-8222-222222222222",
    reference_code: "GV2026AA",
    intended_amount: 250_000,
    received_amount: 250_000,
    status: "received",
    created_at: "2026-06-15T03:00:00.000Z",
    campaign: { slug: "bua-trua", title: "Bữa trưa cho em", status: "live" },
    ...overrides,
  }
}

describe("parseAnnualReportYear & URL helpers (DOS/Give#432)", () => {
  it("defaults to current Vietnam (Asia/Ho_Chi_Minh) calendar year and rejects invalid inputs", () => {
    // 2025-12-31T16:59:59.999Z -> 2025-12-31 23:59:59.999+07:00 (still 2025 in VN)
    const endOf2025Vn = new Date("2025-12-31T16:59:59.999Z")
    // 2025-12-31T17:00:00.000Z -> 2026-01-01 00:00:00.000+07:00 (already 2026 in VN)
    const startOf2026Vn = new Date("2025-12-31T17:00:00.000Z")

    expect(parseAnnualReportYear({}, endOf2025Vn)).toBe(2025)
    expect(parseAnnualReportYear({}, startOf2026Vn)).toBe(2026)
    expect(parseAnnualReportYear({ year: "2019" }, startOf2026Vn)).toBe(2026)
    expect(parseAnnualReportYear({ year: "2101" }, startOf2026Vn)).toBe(2026)
    expect(parseAnnualReportYear({ year: "2026; DROP TABLE" }, startOf2026Vn)).toBe(2026)
    expect(parseAnnualReportYear({ year: "abc" }, startOf2026Vn)).toBe(2026)
    expect(parseAnnualReportYear({ year: " 2025 " }, startOf2026Vn)).toBe(2025)
    expect(parseAnnualReportYear({ year: ["2024", "2026"] }, startOf2026Vn)).toBe(2024)
    expect(parseAnnualReportYear({ year: "2020" }, startOf2026Vn)).toBe(2020)
    expect(parseAnnualReportYear({ year: "2100" }, startOf2026Vn)).toBe(2100)
  })

  it("builds canonical report URLs and period labels", () => {
    expect(annualGivingReportHref(2026)).toBe("/quan-ly/dong-gop/bao-cao?year=2026")
    expect(annualGivingReportHref(null)).toBe("/quan-ly/dong-gop/bao-cao")
    expect(annualGivingReportHref(2019)).toBe("/quan-ly/dong-gop/bao-cao")
    expect(annualGivingReportHref(2101)).toBe("/quan-ly/dong-gop/bao-cao")
    expect(annualGivingReportHref(2026.5)).toBe("/quan-ly/dong-gop/bao-cao")
    expect(annualReportPeriodLabel(2026)).toBe("01/01/2026 – 31/12/2026 (Giờ Việt Nam, UTC+7)")
  })
})

describe("buildAnnualGivingReport — year bounds, confirmed-only math, replaced pledges", () => {
  it("enforces exact Vietnam UTC+7 half-open [gte, lt) calendar year boundaries", () => {
    const report = buildAnnualGivingReport({
      year: 2026,
      rows: [
        // 2025-12-31 23:59:59.999+07:00 -> excluded from 2026
        makeRow({
          id: "row-2025-end",
          reference_code: "GV2025ZZ",
          received_amount: 100_000,
          created_at: "2025-12-31T16:59:59.999Z",
        }),
        // 2026-01-01 00:00:00.000+07:00 -> included in 2026
        makeRow({
          id: "row-2026-start",
          reference_code: "GV2026AA",
          received_amount: 200_000,
          created_at: "2025-12-31T17:00:00.000Z",
        }),
        // 2026-12-31 23:59:59.999+07:00 -> included in 2026
        makeRow({
          id: "row-2026-end",
          reference_code: "GV2026BB",
          received_amount: 300_000,
          created_at: "2026-12-31T16:59:59.999Z",
        }),
        // 2027-01-01 00:00:00.000+07:00 -> excluded from 2026
        makeRow({
          id: "row-2027-start",
          reference_code: "GV2027AA",
          received_amount: 400_000,
          created_at: "2026-12-31T17:00:00.000Z",
        }),
        // Malformed timestamp -> excluded fail-closed
        makeRow({
          id: "row-bad-date",
          reference_code: "GVBAD001",
          received_amount: 500_000,
          created_at: "not-a-date",
        }),
      ],
    })

    expect(report.totalConfirmedCount).toBe(2)
    expect(report.totalConfirmedVnd).toBe(500_000)
    expect(report.appendix.map((e) => e.referenceCode)).toEqual(["GV2026AA", "GV2026BB"])
  })

  it("strictly counts ONLY donation=received and pledge=paid using received_amount (never intended_amount)", () => {
    const report = buildAnnualGivingReport({
      year: 2026,
      rows: [
        // Confirmed charity donation where received_amount !== intended_amount
        makeRow({
          id: "don-ok",
          kind: "donation",
          status: "received",
          campaign_id: "camp-give-1",
          reference_code: "GVGIVE01",
          intended_amount: 1_000_000,
          received_amount: 600_000,
          created_at: "2026-03-10T04:00:00.000Z",
          campaign: { slug: "tu-thien-1", title: "Từ thiện 1", status: "live" },
        }),
        // Confirmed reward backing pledge where received_amount !== intended_amount
        makeRow({
          id: "plg-ok",
          kind: "pledge",
          status: "paid",
          campaign_id: "camp-back-1",
          reference_code: "GVBACK01",
          intended_amount: 350_000,
          received_amount: 400_000,
          created_at: "2026-04-12T04:00:00.000Z",
          campaign: { slug: "du-an-1", title: "Dự án 1", status: "succeeded" },
        }),
        // All non-confirmed statuses MUST be excluded even if received_amount > 0
        makeRow({
          id: "don-awaiting",
          kind: "donation",
          status: "awaiting_transfer",
          intended_amount: 500_000,
          received_amount: 500_000,
        }),
        makeRow({
          id: "don-expired",
          kind: "donation",
          status: "expired",
          intended_amount: 500_000,
          received_amount: 500_000,
        }),
        makeRow({
          id: "don-cancelled",
          kind: "donation",
          status: "cancelled",
          intended_amount: 500_000,
          received_amount: 500_000,
        }),
        makeRow({
          id: "don-wrong-status",
          kind: "donation",
          status: "paid",
          intended_amount: 500_000,
          received_amount: 500_000,
        }),
        makeRow({
          id: "plg-pledged",
          kind: "pledge",
          status: "pledged",
          intended_amount: 500_000,
          received_amount: 500_000,
        }),
        makeRow({
          id: "plg-payment-due",
          kind: "pledge",
          status: "payment_due",
          intended_amount: 500_000,
          received_amount: 500_000,
        }),
        makeRow({
          id: "plg-partial",
          kind: "pledge",
          status: "partially_paid",
          intended_amount: 500_000,
          received_amount: 250_000,
        }),
        makeRow({
          id: "plg-lapsed",
          kind: "pledge",
          status: "lapsed",
          intended_amount: 500_000,
          received_amount: 500_000,
        }),
        makeRow({
          id: "plg-refund-due",
          kind: "pledge",
          status: "refund_due",
          intended_amount: 500_000,
          received_amount: 500_000,
        }),
        makeRow({
          id: "plg-refunded",
          kind: "pledge",
          status: "refunded",
          intended_amount: 500_000,
          received_amount: 500_000,
        }),
        makeRow({
          id: "plg-wrong-status",
          kind: "pledge",
          status: "received",
          intended_amount: 500_000,
          received_amount: 500_000,
        }),
      ],
    })

    expect(report.totalConfirmedVnd).toBe(1_000_000)
    expect(report.totalConfirmedCount).toBe(2)
    expect(report.charityTotalVnd).toBe(600_000)
    expect(report.charityCount).toBe(1)
    expect(report.charityCampaignCount).toBe(1)
    expect(report.charitySharePercent).toBe(60)
    expect(report.backingTotalVnd).toBe(400_000)
    expect(report.backingCount).toBe(1)
    expect(report.backingCampaignCount).toBe(1)
    expect(report.backingSharePercent).toBe(40)
    expect(report.hasRewardBacking).toBe(true)
    expect(report.nonTaxDisclaimer).toBe(NON_TAX_INVOICE_DISCLAIMER)
    expect(report.grossRefundCaveat).toBe(GROSS_RECEIVED_REFUND_CAVEAT)
  })

  it("excludes replaced pledges (withoutReplacedPledges) even when input rows arrive unsorted", () => {
    const report = buildAnnualGivingReport({
      year: 2026,
      rows: [
        // Older cancelled pledge replaced by a newer pledge on the same campaign
        makeRow({
          id: "plg-old-replaced",
          kind: "pledge",
          campaign_id: "camp-back-9",
          reference_code: "GVOLD001",
          status: "cancelled",
          intended_amount: 300_000,
          received_amount: 300_000,
          created_at: "2026-02-01T02:00:00.000Z",
          campaign: { slug: "du-an-9", title: "Dự án 9", status: "succeeded" },
        }),
        // Newer active paid pledge on the same campaign
        makeRow({
          id: "plg-new-paid",
          kind: "pledge",
          campaign_id: "camp-back-9",
          reference_code: "GVNEW002",
          status: "paid",
          intended_amount: 500_000,
          received_amount: 500_000,
          created_at: "2026-02-05T02:00:00.000Z",
          campaign: { slug: "du-an-9", title: "Dự án 9", status: "succeeded" },
        }),
      ],
    })

    expect(report.totalConfirmedCount).toBe(1)
    expect(report.totalConfirmedVnd).toBe(500_000)
    expect(report.appendix.map((e) => e.referenceCode)).toEqual(["GVNEW002"])
  })
})

describe("buildAnnualGivingReport — campaign grouping, __proto__ safety, URL hygiene & chronological appendix", () => {
  it("groups campaigns safely with Map (including __proto__ & constructor keys) and sorts appendix chronologically", () => {
    const report = buildAnnualGivingReport({
      year: 2026,
      origin: "https://give.vn",
      rows: [
        makeRow({
          id: "row-3",
          campaign_id: "__proto__",
          reference_code: "GVPROTO3",
          received_amount: 150_000,
          created_at: "2026-09-01T05:00:00.000Z",
          campaign: { slug: "chien-dich-a", title: "Chiến dịch A", status: "live" },
        }),
        makeRow({
          id: "row-1",
          campaign_id: "__proto__",
          reference_code: "GVPROTO1",
          received_amount: 250_000,
          created_at: "2026-01-15T05:00:00.000Z",
          campaign: { slug: "chien-dich-a", title: "Chiến dịch A", status: "live" },
        }),
        makeRow({
          id: "row-2",
          campaign_id: "constructor",
          kind: "pledge",
          status: "paid",
          reference_code: "GVCTOR02",
          received_amount: 600_000,
          created_at: "2026-05-10T05:00:00.000Z",
          campaign: { slug: "du-an-b", title: "Dự án B", status: "closed" },
        }),
      ],
    })

    // Campaigns sorted by confirmedTotalVnd DESC
    expect(report.campaigns).toHaveLength(2)
    expect(report.campaigns[0]).toMatchObject({
      campaignId: "constructor",
      title: "Dự án B",
      type: "back",
      confirmedCount: 1,
      confirmedTotalVnd: 600_000,
      sharePercent: 60,
      isPublic: true,
      campaignPath: "/chien-dich/du-an-b",
      statementPath: "/chien-dich/du-an-b/sao-ke",
      statementUrl: "https://give.vn/chien-dich/du-an-b/sao-ke",
    })
    expect(report.campaigns[1]).toMatchObject({
      campaignId: "__proto__",
      title: "Chiến dịch A",
      type: "give",
      confirmedCount: 2,
      confirmedTotalVnd: 400_000,
      sharePercent: 40,
      isPublic: true,
      campaignPath: "/chien-dich/chien-dich-a",
      statementPath: "/chien-dich/chien-dich-a/sao-ke",
      statementUrl: "https://give.vn/chien-dich/chien-dich-a/sao-ke",
    })

    // Appendix sorted chronologically (oldest -> newest)
    expect(report.appendix.map((e) => e.referenceCode)).toEqual(["GVPROTO1", "GVCTOR02", "GVPROTO3"])
  })

  it("suppresses public statement and campaign links for non-public statuses, null campaigns, malformed or oversized slugs", () => {
    const oversizedSlug = "a".repeat(81)
    const report = buildAnnualGivingReport({
      year: 2026,
      origin: "https://give.vn",
      rows: [
        makeRow({
          id: "r-draft",
          campaign_id: "c-draft",
          reference_code: "GVDRAFT1",
          received_amount: 100_000,
          campaign: { slug: "valid-draft", title: "Draft campaign", status: "draft" },
        }),
        makeRow({
          id: "r-approved",
          campaign_id: "c-approved",
          reference_code: "GVAPPR01",
          received_amount: 100_000,
          campaign: { slug: "valid-approved", title: "Approved campaign", status: "approved" },
        }),
        makeRow({
          id: "r-suspended",
          campaign_id: "c-suspended",
          reference_code: "GVSUSP01",
          received_amount: 100_000,
          campaign: { slug: "valid-suspended", title: "Suspended campaign", status: "suspended" },
        }),
        makeRow({
          id: "r-cancelled",
          campaign_id: "c-cancelled",
          reference_code: "GVCANC01",
          received_amount: 100_000,
          campaign: { slug: "valid-cancelled", title: "Cancelled campaign", status: "cancelled" },
        }),
        makeRow({
          id: "r-traversal",
          campaign_id: "c-traversal",
          reference_code: "GVEVIL01",
          received_amount: 100_000,
          campaign: { slug: "../admin", title: "Bad slug", status: "live" },
        }),
        makeRow({
          id: "r-oversized",
          campaign_id: "c-oversized",
          reference_code: "GVLONG01",
          received_amount: 100_000,
          campaign: { slug: oversizedSlug, title: "Oversized slug", status: "live" },
        }),
        makeRow({
          id: "r-null",
          campaign_id: "c-null",
          reference_code: "GVNULL01",
          received_amount: 100_000,
          campaign: null,
        }),
      ],
    })

    expect(report.campaigns).toHaveLength(7)
    for (const group of report.campaigns) {
      expect(group.isPublic).toBe(false)
      expect(group.campaignPath).toBeNull()
      expect(group.statementPath).toBeNull()
      expect(group.statementUrl).toBeNull()
    }
    const nullGroup = report.campaigns.find((c) => c.campaignId === "c-null")
    expect(nullGroup?.title).toBe(FALLBACK_CAMPAIGN_TITLE)
    for (const entry of report.appendix) {
      expect(entry.statementVerifyPath).toBeNull()
    }
  })

  it("keeps GROSS_RECEIVED_REFUND_CAVEAT in plain Vietnamese with zero raw SQL identifiers (DOS/Give#1226)", () => {
    expect(GROSS_RECEIVED_REFUND_CAVEAT).not.toContain("received_amount")
    expect(GROSS_RECEIVED_REFUND_CAVEAT).not.toContain("pledge_balances")
    expect(GROSS_RECEIVED_REFUND_CAVEAT).toContain("số tiền thực nhận")
    expect(GROSS_RECEIVED_REFUND_CAVEAT).toContain("hoàn trả")
  })

  it("emits typed receiptPath and fail-closed ?q= statementVerifyPath on appendix entries (DOS/Give#1226)", () => {
    const report = buildAnnualGivingReport({
      year: 2026,
      rows: [
        makeRow({
          id: "don-public",
          kind: "donation",
          status: "received",
          reference_code: "GV2623DN",
          created_at: "2026-03-01T03:00:00.000Z",
          campaign: { slug: "lop-hoc-vung-cao", title: "Lớp học vùng cao", status: "live" },
        }),
        makeRow({
          id: "plg-public",
          kind: "pledge",
          status: "paid",
          reference_code: "GV2623BK",
          created_at: "2026-04-01T03:00:00.000Z",
          campaign: { slug: "phim-tai-lieu", title: "Phim tài liệu", status: "succeeded" },
        }),
        makeRow({
          id: "don-non-public",
          kind: "donation",
          status: "received",
          reference_code: "GV2623PR",
          created_at: "2026-05-01T03:00:00.000Z",
          campaign: { slug: "tam-dung", title: "Chiến dịch tạm dừng", status: "suspended" },
        }),
        makeRow({
          id: "don-bad-code",
          kind: "donation",
          status: "received",
          reference_code: "../admin",
          created_at: "2026-06-01T03:00:00.000Z",
          campaign: { slug: "lop-hoc-vung-cao", title: "Lớp học vùng cao", status: "live" },
        }),
        makeRow({
          id: "don-lookalike-code",
          kind: "donation",
          status: "received",
          reference_code: "GV900001",
          created_at: "2026-06-15T03:00:00.000Z",
          campaign: { slug: "lop-hoc-vung-cao", title: "Lớp học vùng cao", status: "live" },
        }),
        makeRow({
          id: "plg-empty-code",
          kind: "pledge",
          status: "paid",
          reference_code: "   ",
          created_at: "2026-07-01T03:00:00.000Z",
          campaign: { slug: "phim-tai-lieu", title: "Phim tài liệu", status: "live" },
        }),
      ],
    })

    const byId = new Map(report.appendix.map((entry) => [entry.id, entry]))

    expect(byId.get("don-public")).toMatchObject({
      receiptPath: "/donations/GV2623DN",
      statementVerifyPath: "/chien-dich/lop-hoc-vung-cao/sao-ke?q=GV2623DN",
    })
    expect(byId.get("plg-public")).toMatchObject({
      receiptPath: "/quan-ly/ung-ho/GV2623BK",
      statementVerifyPath: "/chien-dich/phim-tai-lieu/sao-ke?q=GV2623BK",
    })
    expect(byId.get("don-non-public")).toMatchObject({
      receiptPath: "/donations/GV2623PR",
      statementVerifyPath: null,
    })
    expect(byId.get("don-bad-code")).toMatchObject({
      receiptPath: null,
      statementVerifyPath: null,
    })
    expect(byId.get("don-lookalike-code")).toMatchObject({
      receiptPath: null,
      statementVerifyPath: null,
    })
    expect(byId.get("plg-empty-code")).toMatchObject({
      receiptPath: null,
      statementVerifyPath: null,
    })
  })
})

describe("fetchAnnualReportRows — bounded keyset scan & truncation logic", () => {
  it("scans with explicit non-PII columns, matched-only filter, Vietnam year bounds, and sets isTruncated when exceeding maxRows", async () => {
    expect(MY_CONTRIBUTION_EXPORT_COLUMNS).not.toContain("*")
    expect(MY_CONTRIBUTION_EXPORT_COLUMNS).not.toContain("shipping_address")
    expect(MY_CONTRIBUTION_EXPORT_COLUMNS).not.toContain("guest_email")
    expect(MY_CONTRIBUTION_EXPORT_COLUMNS).not.toContain("status_token_hash")

    const batchResponses = [
      // Batch 1 (limit=2 -> requests 3 rows; returns 3 so hasMore=true)
      [
        makeRow({ id: "id-5", created_at: "2026-10-05T00:00:00.000Z", reference_code: "GV000005" }),
        makeRow({ id: "id-4", created_at: "2026-10-04T00:00:00.000Z", reference_code: "GV000004" }),
        makeRow({ id: "id-3", created_at: "2026-10-03T00:00:00.000Z", reference_code: "GV000003" }),
      ],
      // Batch 2 (remaining=1 -> requests 2 rows; returns 2 so hasMore=true -> truncated!)
      [
        makeRow({ id: "id-3", created_at: "2026-10-03T00:00:00.000Z", reference_code: "GV000003" }),
        makeRow({ id: "id-2", created_at: "2026-10-02T00:00:00.000Z", reference_code: "GV000002" }),
      ],
    ]

    let callIdx = 0
    const calls: Call[] = []
    const db = fakeDb(() => {
      const data = batchResponses[callIdx] ?? []
      callIdx += 1
      return { data }
    }, calls)

    const scan = await fetchAnnualReportRows(db as unknown as Db, USER, 2026, { maxRows: 3, batchSize: 2 })

    expect(scan.rows).toHaveLength(3)
    expect(scan.scannedRows).toBe(3)
    expect(scan.maxRows).toBe(3)
    expect(scan.isTruncated).toBe(true)

    expect(calls).toHaveLength(2)
    expect(op(calls[0], "select")).toEqual([MY_CONTRIBUTION_EXPORT_COLUMNS])
    expect(calls[0].ops).toContainEqual(["eq", "contributor_user_id", USER])
    expect(calls[0].ops).toContainEqual(["in", "status", ["received", "paid"]])
    expect(calls[0].ops).toContainEqual(["gte", "created_at", "2025-12-31T17:00:00.000Z"])
    expect(calls[0].ops).toContainEqual(["lt", "created_at", "2026-12-31T17:00:00.000Z"])
    expect(op(calls[1], "or")).toBeDefined()

    const report = buildAnnualGivingReport({
      year: 2026,
      rows: scan.rows,
      isTruncated: scan.isTruncated,
      maxRows: scan.maxRows,
      scannedRows: scan.scannedRows,
    })
    expect(report.isTruncated).toBe(true)
    expect(report.maxRows).toBe(3)
    expect(report.scannedRows).toBe(3)
  })

  it("reports isTruncated=false when all rows fit within the cap and fails closed for out-of-range years", async () => {
    const calls: Call[] = []
    const db = fakeDb(
      () => ({
        data: [makeRow({ id: "only-1", created_at: "2026-08-01T00:00:00.000Z", reference_code: "GVONLY01" })],
      }),
      calls
    )

    const scan = await fetchAnnualReportRows(db as unknown as Db, USER, 2026)
    expect(scan.isTruncated).toBe(false)
    expect(scan.maxRows).toBe(ANNUAL_REPORT_MAX_ROWS)
    expect(scan.rows).toHaveLength(1)
    expect(calls).toHaveLength(1)

    const invalidScan = await fetchAnnualReportRows(db as unknown as Db, USER, 1999)
    expect(invalidScan.rows).toEqual([])
    expect(invalidScan.isTruncated).toBe(false)
    expect(calls).toHaveLength(1) // no DB query issued for invalid year
  })
})
