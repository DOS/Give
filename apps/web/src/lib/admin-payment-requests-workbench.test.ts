import { describe, expect, it } from "vitest"

import { fakeDb, op, type Call } from "@/test/fake-db"

import {
  ADMIN_PAYMENT_REQUESTS_CSV_HEADERS,
  ADMIN_PAYMENT_REQUESTS_LIMIT,
  ADMIN_PAYMENT_REQUESTS_SEARCH_MAX,
  adminPaymentRequestsExportFilename,
  adminPaymentRequestsExportHref,
  adminPaymentRequestsHref,
  buildAdminPaymentRequestsCsv,
  buildAdminPaymentRequestsWorkbench,
  computePaidRatio,
  computeStoppedDurationDays,
  countActiveAdminPaymentRequestsFilters,
  enrichPaymentRequestCampaign,
  fetchAdminPaymentRequestsWorkbench,
  filterAndSortAdminPaymentRequests,
  formatCollectionPercent,
  hasActiveAdminPaymentRequestsFilters,
  isPaymentRequestsStaffStrict,
  neutralizePaymentRequestCsvCell,
  parseAdminPaymentRequestsFilters,
  PAYMENT_REQUESTS_ROLES,
  ratioToPercent,
  STOP_PUBLIC_NOTE_MAX,
  STOP_REASON_MAX,
} from "./admin-payment-requests-workbench"
import type { Db } from "./campaigns"
import type { SucceededBackCampaign } from "./payment-requests"

const NOW = new Date("2026-12-10T12:00:00.000Z")

function makeCampaign(overrides: Partial<SucceededBackCampaign> = {}): SucceededBackCampaign {
  return {
    id: "11111111-1111-4111-8111-111111111111",
    slug: "sach-cho-em",
    title: "Sách cho em vùng cao",
    outcome_at: "2026-12-05T10:00:00.000Z",
    pledged_amount: 10_000_000,
    paid_amount: 6_500_000,
    refund_owed_amount: 0,
    backers_count: 25,
    payments_stopped_at: null,
    payments_stopped_note: null,
    ...overrides,
  }
}

describe("admin-payment-requests-workbench metrics & KPIs (DOS/Give#468)", () => {
  it("re-exports payment-requests length limits", () => {
    expect(STOP_REASON_MAX).toBe(1000)
    expect(STOP_PUBLIC_NOTE_MAX).toBe(500)
  })

  it("checks moderator/admin RBAC strictly and rethrows JWT/DB errors instead of returning false", async () => {
    const calls: Call[] = []
    const okDb = fakeDb(() => ({ data: true }), calls) as unknown as Db
    await expect(isPaymentRequestsStaffStrict(okDb)).resolves.toBe(true)
    expect(calls[0].target).toBe("rpc:is_admin")
    expect(op(calls[0], "args")).toEqual([{ p_roles: [...PAYMENT_REQUESTS_ROLES] }])

    const deniedDb = fakeDb(() => ({ data: false })) as unknown as Db
    await expect(isPaymentRequestsStaffStrict(deniedDb)).resolves.toBe(false)

    const jwtErrDb = fakeDb(() => ({ error: { code: "PGRST301", message: "JWT expired" } })) as unknown as Db
    await expect(isPaymentRequestsStaffStrict(jwtErrDb)).rejects.toMatchObject({ code: "PGRST301" })

    const timeoutDb = fakeDb(() => ({ error: { code: "57014", message: "statement timeout" } })) as unknown as Db
    await expect(isPaymentRequestsStaffStrict(timeoutDb)).rejects.toMatchObject({ code: "57014" })
  })

  it("clamps collection ratio and percent safely for zero pledged, overpayment, and non-finite inputs", () => {
    expect(computePaidRatio(5_000_000, 0)).toBe(0)
    expect(computePaidRatio(0, 0)).toBe(0)
    expect(computePaidRatio(15_000_000, 10_000_000)).toBe(1)
    expect(computePaidRatio(-100, 10_000_000)).toBe(0)
    expect(computePaidRatio(Number.NaN, 10_000_000)).toBe(0)
    expect(computePaidRatio(2_000_000, 3_000_000)).toBeCloseTo(2 / 3, 6)

    expect(ratioToPercent(2 / 3)).toBe(66.7)
    expect(ratioToPercent(1.5)).toBe(100)
    expect(ratioToPercent(-0.2)).toBe(0)
    expect(ratioToPercent(Number.NaN)).toBe(0)

    expect(formatCollectionPercent(66.7)).toBe("66,7%")
    expect(formatCollectionPercent(100)).toBe("100%")
    expect(formatCollectionPercent(0)).toBe("0%")
  })

  it("computes stopped duration in whole non-negative days and returns null when unset or invalid", () => {
    expect(computeStoppedDurationDays(null, NOW)).toBeNull()
    expect(computeStoppedDurationDays(undefined, NOW)).toBeNull()
    expect(computeStoppedDurationDays("not-a-date", NOW)).toBeNull()
    expect(computeStoppedDurationDays("2026-12-10T10:00:00.000Z", NOW)).toBe(0)
    expect(computeStoppedDurationDays("2026-12-06T12:00:00.000Z", NOW)).toBe(4)
    expect(computeStoppedDurationDays("2026-12-12T00:00:00.000Z", NOW)).toBe(0)
  })

  it("enriches a campaign with unpaid amount, progress percent, refund flag, and stopped duration", () => {
    const active = enrichPaymentRequestCampaign(
      makeCampaign({ pledged_amount: 12_000_000, paid_amount: 3_000_000, refund_owed_amount: 0 }),
      NOW
    )
    expect(active.isStopped).toBe(false)
    expect(active.hasRefundOwed).toBe(false)
    expect(active.collectionProgressPercent).toBe(25)
    expect(active.unpaidAmount).toBe(9_000_000)
    expect(active.stoppedDurationDays).toBeNull()

    const overpaidStopped = enrichPaymentRequestCampaign(
      makeCampaign({
        pledged_amount: 5_000_000,
        paid_amount: 6_200_000,
        refund_owed_amount: 1_200_000,
        payments_stopped_at: "2026-12-03T00:00:00.000Z",
        payments_stopped_note: "Đang xác minh",
      }),
      NOW
    )
    expect(overpaidStopped.isStopped).toBe(true)
    expect(overpaidStopped.hasRefundOwed).toBe(true)
    expect(overpaidStopped.collectionProgressPercent).toBe(100)
    expect(overpaidStopped.unpaidAmount).toBe(0)
    expect(overpaidStopped.stoppedDurationDays).toBe(7)

    const zeroPledged = enrichPaymentRequestCampaign(makeCampaign({ pledged_amount: 0, paid_amount: 500_000 }), NOW)
    expect(zeroPledged.collectionProgressPercent).toBe(0)
    expect(zeroPledged.unpaidAmount).toBe(0)
  })

  it("computes aggregate KPI summary accurately across mixed campaigns and empty datasets", () => {
    const empty = buildAdminPaymentRequestsWorkbench([], { now: NOW })
    expect(empty.summary).toEqual({
      totalCampaigns: 0,
      activeCount: 0,
      stoppedCount: 0,
      refundOwedCount: 0,
      totalPledgedVnd: 0,
      totalPaidVnd: 0,
      totalUnpaidVnd: 0,
      overallCollectionRatePercent: 0,
      totalRefundOwedVnd: 0,
      totalBackersCount: 0,
    })
    expect(empty.isTruncated).toBe(false)

    const wb = buildAdminPaymentRequestsWorkbench(
      [
        makeCampaign({
          id: "11111111-1111-4111-8111-111111111111",
          pledged_amount: 10_000_000,
          paid_amount: 8_000_000,
          refund_owed_amount: 0,
          backers_count: 10,
        }),
        makeCampaign({
          id: "22222222-2222-4222-8222-222222222222",
          pledged_amount: 20_000_000,
          paid_amount: 5_000_000,
          refund_owed_amount: 2_500_000,
          backers_count: 30,
          payments_stopped_at: "2026-12-01T12:00:00.000Z",
          payments_stopped_note: "Xác minh gian lận",
        }),
        makeCampaign({
          id: "33333333-3333-4333-8333-333333333333",
          pledged_amount: 10_000_000,
          paid_amount: 11_000_000,
          refund_owed_amount: 1_000_000,
          backers_count: 15,
        }),
      ],
      { now: NOW }
    )

    expect(wb.summary).toEqual({
      totalCampaigns: 3,
      activeCount: 2,
      stoppedCount: 1,
      refundOwedCount: 2,
      totalPledgedVnd: 40_000_000,
      totalPaidVnd: 24_000_000,
      totalUnpaidVnd: 17_000_000,
      overallCollectionRatePercent: 60,
      totalRefundOwedVnd: 3_500_000,
      totalBackersCount: 55,
    })
    expect(wb.isTruncated).toBe(false)
  })

  it("loads via listSucceededBackCampaigns(db) and reports truncation at limit", async () => {
    const calls: Call[] = []
    const db = fakeDb((call) => {
      if (call.target === "public_campaigns") {
        return {
          data: [
            {
              ...makeCampaign(),
              pledged_amount: "10000000",
              paid_amount: "5000000",
              refund_owed_amount: "0",
              backers_count: "12",
            },
          ],
        }
      }
      return { data: [] }
    }, calls) as unknown as Db

    const wb = await fetchAdminPaymentRequestsWorkbench(db, { now: NOW })
    expect(calls).toHaveLength(1)
    expect(calls[0].target).toBe("public_campaigns")
    expect(op(calls[0], "limit")).toEqual([ADMIN_PAYMENT_REQUESTS_LIMIT])
    expect(wb.items).toHaveLength(1)
    expect(wb.items[0].pledged_amount).toBe(10_000_000)
    expect(wb.items[0].collectionProgressPercent).toBe(50)
    expect(wb.isTruncated).toBe(false)

    const truncated = await fetchAdminPaymentRequestsWorkbench(db, { limit: 1, now: NOW })
    expect(truncated.isTruncated).toBe(true)
  })
})

describe("admin-payment-requests-workbench URL filters, search & sorting", () => {
  it("parses and validates state, q, and sort searchParams safely", () => {
    expect(parseAdminPaymentRequestsFilters()).toEqual({
      state: "all",
      q: "",
      sort: "outcome_desc",
    })
    expect(parseAdminPaymentRequestsFilters({ state: "invalid", sort: "bogus", q: "  hello  " })).toEqual({
      state: "all",
      q: "hello",
      sort: "outcome_desc",
    })
    expect(
      parseAdminPaymentRequestsFilters({
        state: ["stopped", "active"],
        sort: ["paid_ratio_asc"],
        q: [`  ${"a".repeat(200)}  `],
      })
    ).toEqual({
      state: "stopped",
      q: "a".repeat(ADMIN_PAYMENT_REQUESTS_SEARCH_MAX),
      sort: "paid_ratio_asc",
    })
  })

  it("builds canonical workbench and export hrefs and safe ASCII filenames", () => {
    const defaults = parseAdminPaymentRequestsFilters()
    expect(hasActiveAdminPaymentRequestsFilters(defaults)).toBe(false)
    expect(countActiveAdminPaymentRequestsFilters(defaults)).toBe(0)
    expect(adminPaymentRequestsHref(defaults)).toBe("/admin/payment-requests")
    expect(adminPaymentRequestsExportHref(defaults)).toBe("/admin/payment-requests/export")
    expect(adminPaymentRequestsExportFilename(defaults)).toBe("give-yeu-cau-thanh-toan.csv")

    const active = parseAdminPaymentRequestsFilters({
      state: "refund_owed",
      q: "bản mây",
      sort: "refund_desc",
    })
    expect(hasActiveAdminPaymentRequestsFilters(active)).toBe(true)
    expect(countActiveAdminPaymentRequestsFilters(active)).toBe(3)
    expect(adminPaymentRequestsHref(active)).toBe(
      "/admin/payment-requests?state=refund_owed&q=b%E1%BA%A3n+m%C3%A2y&sort=refund_desc"
    )
    expect(adminPaymentRequestsExportHref(active)).toBe(
      "/admin/payment-requests/export?state=refund_owed&q=b%E1%BA%A3n+m%C3%A2y&sort=refund_desc"
    )
    expect(adminPaymentRequestsExportFilename(active)).toBe(
      "give-yeu-cau-thanh-toan-refund-owed-refund-desc-filtered.csv"
    )
  })

  it("filters by state and search query across title, slug, id, and public stop note (diacritic-insensitive)", () => {
    const items = buildAdminPaymentRequestsWorkbench(
      [
        makeCampaign({
          id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
          slug: "xay-truong-ban-may",
          title: "Xây trường Bản Mây",
          outcome_at: "2026-12-09T00:00:00.000Z",
          pledged_amount: 20_000_000,
          paid_amount: 16_000_000,
          refund_owed_amount: 0,
        }),
        makeCampaign({
          id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
          slug: "tu-sach-mien-trung",
          title: "Tủ sách miền Trung",
          outcome_at: "2026-12-07T00:00:00.000Z",
          pledged_amount: 50_000_000,
          paid_amount: 10_000_000,
          refund_owed_amount: 4_000_000,
          payments_stopped_at: "2026-12-04T00:00:00.000Z",
          payments_stopped_note: "Đang kiểm tra hóa đơn bất thường",
        }),
        makeCampaign({
          id: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
          slug: "bep-an-tu-thien",
          title: "Bếp ăn từ thiện",
          outcome_at: "2026-12-08T00:00:00.000Z",
          pledged_amount: 10_000_000,
          paid_amount: 9_000_000,
          refund_owed_amount: 1_500_000,
          payments_stopped_at: "2026-12-02T00:00:00.000Z",
          payments_stopped_note: "Chờ đối chiếu chứng từ",
        }),
      ],
      { now: NOW }
    ).items

    expect(
      filterAndSortAdminPaymentRequests(items, { state: "active", q: "", sort: "outcome_desc" }).map((c) => c.slug)
    ).toEqual(["xay-truong-ban-may"])

    expect(
      filterAndSortAdminPaymentRequests(items, { state: "stopped", q: "", sort: "outcome_desc" }).map((c) => c.slug)
    ).toEqual(["bep-an-tu-thien", "tu-sach-mien-trung"])

    expect(
      filterAndSortAdminPaymentRequests(items, { state: "refund_owed", q: "", sort: "outcome_desc" }).map((c) => c.slug)
    ).toEqual(["bep-an-tu-thien", "tu-sach-mien-trung"])

    // Search by Vietnamese title without diacritics
    expect(
      filterAndSortAdminPaymentRequests(items, { state: "all", q: "ban may", sort: "outcome_desc" }).map((c) => c.slug)
    ).toEqual(["xay-truong-ban-may"])

    // Search by slug
    expect(
      filterAndSortAdminPaymentRequests(items, { state: "all", q: "tu-sach", sort: "outcome_desc" }).map((c) => c.slug)
    ).toEqual(["tu-sach-mien-trung"])

    // Search by campaign ID
    expect(
      filterAndSortAdminPaymentRequests(items, { state: "all", q: "cccccccc", sort: "outcome_desc" }).map((c) => c.slug)
    ).toEqual(["bep-an-tu-thien"])

    // Search by public stop note
    expect(
      filterAndSortAdminPaymentRequests(items, { state: "all", q: "hóa đơn bất thường", sort: "outcome_desc" }).map(
        (c) => c.slug
      )
    ).toEqual(["tu-sach-mien-trung"])
  })

  it("sorts deterministically under all 5 sort modes without mutating input", () => {
    const items = buildAdminPaymentRequestsWorkbench(
      [
        makeCampaign({
          id: "11111111-1111-4111-8111-111111111111",
          slug: "c-newest",
          outcome_at: "2026-12-09T00:00:00.000Z",
          pledged_amount: 20_000_000,
          paid_amount: 16_000_000, // 80%
          refund_owed_amount: 500_000,
        }),
        makeCampaign({
          id: "22222222-2222-4222-8222-222222222222",
          slug: "c-low-ratio-high-refund",
          outcome_at: "2026-12-06T00:00:00.000Z",
          pledged_amount: 50_000_000,
          paid_amount: 10_000_000, // 20%
          refund_owed_amount: 4_000_000,
          payments_stopped_at: "2026-12-05T00:00:00.000Z",
        }),
        makeCampaign({
          id: "33333333-3333-4333-8333-333333333333",
          slug: "c-oldest-stop",
          outcome_at: "2026-12-08T00:00:00.000Z",
          pledged_amount: 10_000_000,
          paid_amount: 9_000_000, // 90%
          refund_owed_amount: 1_500_000,
          payments_stopped_at: "2026-12-01T00:00:00.000Z",
        }),
      ],
      { now: NOW }
    ).items

    const originalOrder = items.map((c) => c.slug)

    expect(
      filterAndSortAdminPaymentRequests(items, { state: "all", q: "", sort: "outcome_desc" }).map((c) => c.slug)
    ).toEqual(["c-newest", "c-oldest-stop", "c-low-ratio-high-refund"])

    expect(
      filterAndSortAdminPaymentRequests(items, { state: "all", q: "", sort: "refund_desc" }).map((c) => c.slug)
    ).toEqual(["c-low-ratio-high-refund", "c-oldest-stop", "c-newest"])

    expect(
      filterAndSortAdminPaymentRequests(items, { state: "all", q: "", sort: "paid_ratio_asc" }).map((c) => c.slug)
    ).toEqual(["c-low-ratio-high-refund", "c-newest", "c-oldest-stop"])

    expect(
      filterAndSortAdminPaymentRequests(items, { state: "all", q: "", sort: "pledged_desc" }).map((c) => c.slug)
    ).toEqual(["c-low-ratio-high-refund", "c-newest", "c-oldest-stop"])

    expect(
      filterAndSortAdminPaymentRequests(items, { state: "all", q: "", sort: "stopped_oldest" }).map((c) => c.slug)
    ).toEqual(["c-oldest-stop", "c-low-ratio-high-refund", "c-newest"])

    // Input array untouched
    expect(items.map((c) => c.slug)).toEqual(originalOrder)
  })
})

describe("admin-payment-requests-workbench CSV serializer", () => {
  it.each([
    ["=SUM(1,2)", "'=SUM(1,2)"],
    ["+1+1", "'+1+1"],
    ["-100", "'-100"],
    ["@cmd", "'@cmd"],
    ["\tleading-tab", "'\tleading-tab"],
    ["\rleading-cr", "'\rleading-cr"],
    ["\nleading-lf", "'\nleading-lf"],
    ["  =HYPERLINK()", "'  =HYPERLINK()"],
    ["\u200B+cmd", "'\u200B+cmd"],
    ["Bình thường", "Bình thường"],
    ["", ""],
  ])("neutralizes CSV formula trigger %j -> %j", (input, expected) => {
    expect(neutralizePaymentRequestCsvCell(input)).toBe(expected)
  })

  it("emits UTF-8 BOM, CRLF RFC-4180 quoting, and neutralized formulas without double-prefixing", () => {
    const items = buildAdminPaymentRequestsWorkbench(
      [
        makeCampaign({
          id: "11111111-1111-4111-8111-111111111111",
          slug: "du-an-a",
          title: '=SUM(A1,A2) "Dự án A"',
          outcome_at: "2026-12-05T10:00:00.000Z",
          pledged_amount: 10_000_000,
          paid_amount: 6_500_000,
          refund_owed_amount: 500_000,
          backers_count: 14,
          payments_stopped_at: "2026-12-07T12:00:00.000Z",
          payments_stopped_note: "\nĐang xác minh, vui lòng chờ",
        }),
      ],
      { now: NOW }
    ).items

    const csv = buildAdminPaymentRequestsCsv(items)
    expect(csv.startsWith("\uFEFF")).toBe(true)

    const body = csv.slice(1)
    const [headerLine, ...rest] = body.split("\r\n")
    expect(headerLine).toBe(ADMIN_PAYMENT_REQUESTS_CSV_HEADERS.join(","))

    const dataRow = rest.join("\r\n")
    // Title is neutralized once (not ''=) and RFC-4180 quoted with doubled quotes
    expect(dataRow).toContain('"\'=SUM(A1,A2) ""Dự án A"""')
    expect(dataRow).not.toContain("''=SUM")
    // Leading newline note is neutralized with single quote and RFC-4180 quoted
    expect(dataRow).toContain('"\'\nĐang xác minh, vui lòng chờ"')
    expect(dataRow).toContain(",stopped,10000000,6500000,3500000,65,500000,14,2026-12-07T12:00:00.000Z,3,")
  })
})
