import { describe, expect, it } from "vitest"

import type { Db } from "./campaigns"
import {
  buildMyContributionsCsv,
  filterScopeDescription,
  hasActiveMyContributionFilters,
  isVerifiedContribution,
  listMyContributionsKeyset,
  MY_CONTRIBUTION_EXPORT_COLUMNS,
  MY_CONTRIBUTIONS_CSV_HEADERS,
  myContributionCursorFilter,
  myContributionsExportFilename,
  myContributionsExportHref,
  myContributionsHref,
  parseMyContributionFilters,
  publicCampaignStatementLink,
  selectableContributionYears,
  summarizeMyContributions,
  verifiedContributionAmount,
  vnCurrentYear,
  vnYearBounds,
  type MyContributionExportRow,
} from "./my-contributions"
import { fakeDb, op, type Call } from "@/test/fake-db"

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
    created_at: "2026-11-05T01:30:00.000Z",
    campaign: { slug: "bua-trua", title: "Bữa trưa cho em", status: "live" },
    ...overrides,
  }
}

describe("parseMyContributionFilters & URL helpers (DOS/Give#379)", () => {
  it("normalizes defaults and rejects invalid type, status, and out-of-range years", () => {
    expect(parseMyContributionFilters({})).toEqual({ type: "all", status: "all", year: null })
    expect(
      parseMyContributionFilters({
        type: "invalid",
        status: "cancelled",
        year: "2019",
      })
    ).toEqual({ type: "all", status: "all", year: null })
    expect(parseMyContributionFilters({ year: "2101" })).toEqual({ type: "all", status: "all", year: null })
    expect(parseMyContributionFilters({ year: "2026; DROP TABLE" })).toEqual({ type: "all", status: "all", year: null })
    expect(parseMyContributionFilters({ type: ["give", "back"], status: " matched ", year: " 2026 " })).toEqual({
      type: "give",
      status: "matched",
      year: 2026,
    })
    expect(parseMyContributionFilters({ type: "back", status: "pending", year: "2020" })).toEqual({
      type: "back",
      status: "pending",
      year: 2020,
    })
    expect(parseMyContributionFilters({ year: "2100" })).toEqual({ type: "all", status: "all", year: 2100 })
  })

  it("omits default params from hrefs and builds sanitized ASCII CSV filenames", () => {
    expect(hasActiveMyContributionFilters({ type: "all", status: "all", year: null })).toBe(false)
    expect(hasActiveMyContributionFilters({ type: "give", status: "all", year: null })).toBe(true)

    expect(myContributionsHref({ type: "all", status: "all", year: null })).toBe("/quan-ly/dong-gop")
    expect(myContributionsHref({ type: "give", status: "matched", year: 2026 })).toBe(
      "/quan-ly/dong-gop?type=give&status=matched&year=2026"
    )
    expect(myContributionsExportHref({ type: "all", status: "all", year: null })).toBe("/quan-ly/dong-gop/export")
    expect(myContributionsExportHref({ type: "back", status: "pending", year: 2025 })).toBe(
      "/quan-ly/dong-gop/export?type=back&status=pending&year=2025"
    )

    expect(myContributionsExportFilename()).toBe("give-lich-su-ung-ho.csv")
    expect(myContributionsExportFilename({ year: 2026 })).toBe("give-lich-su-ung-ho-2026.csv")
    expect(myContributionsExportFilename({ type: "give", status: "matched", year: 2026 })).toBe(
      "give-lich-su-ung-ho-2026-give-matched.csv"
    )
    expect(myContributionsExportFilename({ year: 1999 })).toBe("give-lich-su-ung-ho.csv")
  })

  it("computes exact Vietnam UTC+07:00 half-open [gte, lt) year bounds", () => {
    expect(vnYearBounds(2026)).toEqual({
      gte: "2025-12-31T17:00:00.000Z",
      lt: "2026-12-31T17:00:00.000Z",
    })
    expect(vnYearBounds(2020)).toEqual({
      gte: "2019-12-31T17:00:00.000Z",
      lt: "2020-12-31T17:00:00.000Z",
    })
    expect(vnYearBounds(2019)).toBeNull()
    expect(vnYearBounds(2101)).toBeNull()
    expect(vnYearBounds(2026.5)).toBeNull()

    // 2025-12-31T16:59:59.999Z is 23:59:59.999+07:00 on 2025-12-31 -> year 2025
    expect(vnCurrentYear(new Date("2025-12-31T16:59:59.999Z"))).toBe(2025)
    // 2025-12-31T17:00:00.000Z is 00:00:00.000+07:00 on 2026-01-01 -> year 2026
    expect(vnCurrentYear(new Date("2025-12-31T17:00:00.000Z"))).toBe(2026)

    expect(selectableContributionYears(new Date("2026-11-20T03:00:00.000Z"), null)).toEqual([2026, 2025])
    expect(selectableContributionYears(new Date("2026-11-20T03:00:00.000Z"), 2023)).toEqual([2026, 2025, 2023])
  })

  it("describes active filter scope in Vietnamese", () => {
    expect(filterScopeDescription({ type: "all", status: "all", year: null })).toBe("Toàn bộ lịch sử")
    expect(filterScopeDescription({ type: "give", status: "matched", year: 2026 })).toBe(
      "Chiến dịch từ thiện · Đã ghi nhận / Đã thanh toán · Năm 2026"
    )
  })
})

describe("verifiedContributionAmount & summarizeMyContributions", () => {
  it("counts ONLY received donations and paid pledges (net of refunds), never pending/cancelled/refunded rows", () => {
    const rows = [
      { id: "1", kind: "donation", status: "received", received_amount: "200000" },
      { id: "2", kind: "donation", status: "awaiting_transfer", received_amount: 500_000 },
      { id: "3", kind: "donation", status: "expired", received_amount: 100_000 },
      { id: "4", kind: "pledge", status: "paid", received_amount: 400_000 },
      { id: "5", kind: "pledge", status: "pledged", received_amount: 300_000 },
      { id: "6", kind: "pledge", status: "payment_due", received_amount: 300_000 },
      { id: "7", kind: "pledge", status: "partially_paid", received_amount: 150_000 },
      { id: "8", kind: "pledge", status: "cancelled", received_amount: 200_000 },
      { id: "9", kind: "pledge", status: "lapsed", received_amount: 200_000 },
      { id: "10", kind: "pledge", status: "refund_due", received_amount: 200_000 },
      { id: "11", kind: "pledge", status: "refunded", received_amount: 200_000 },
    ]
    const balances = new Map([["4", { received_amount: 400_000, refunded_amount: 50_000 }]])

    expect(isVerifiedContribution(rows[0])).toBe(true)
    expect(isVerifiedContribution(rows[3])).toBe(true)
    for (const row of rows.filter((r) => r.id !== "1" && r.id !== "4")) {
      expect(isVerifiedContribution(row)).toBe(false)
      expect(verifiedContributionAmount(row)).toBe(0)
    }

    expect(summarizeMyContributions(rows, balances)).toEqual({
      totalCount: 11,
      verifiedCount: 2,
      verifiedTotalVnd: 550_000, // 200,000 + (400,000 - 50,000)
    })
  })
})

describe("buildMyContributionsCsv & statement link guards", () => {
  it("builds UTF-8 BOM formula-safe CSV and omits statement links for non-public campaigns", () => {
    const csv = buildMyContributionsCsv(
      [
        makeRow({
          reference_code: "GV202601",
          campaign: { slug: "bua-trua", title: '=HYPERLINK("https://evil.example","Click")', status: "live" },
          intended_amount: 300_000,
          received_amount: 300_000,
          status: "received",
        }),
        makeRow({
          id: "44444444-4444-4444-8444-444444444444",
          kind: "pledge",
          reference_code: "GVBK0002",
          campaign: { slug: "den-go", title: "+cmd|' /C calc'!A0", status: "suspended" },
          intended_amount: 500_000,
          received_amount: 500_000,
          status: "cancelled",
        }),
        makeRow({
          id: "55555555-5555-4555-8555-555555555555",
          kind: "pledge",
          reference_code: "GVBK0003",
          campaign: { slug: "sach-anh", title: "\u200B@SUM(A1:A5)", status: "succeeded" },
          intended_amount: 450_000,
          received_amount: 450_000,
          status: "paid",
        }),
      ],
      { origin: "https://give.vn" }
    )

    expect(csv.startsWith("\uFEFF")).toBe(true)
    const lines = csv.slice(1).split("\r\n")
    expect(lines[0]).toBe(MY_CONTRIBUTIONS_CSV_HEADERS.join(","))
    // Row 1: donation (give), formula neutralized, public statement link included
    expect(lines[1]).toContain(`"'=HYPERLINK(""https://evil.example"",""Click"")"`)
    expect(lines[1]).toContain(",give,GV202601,300000,300000,Đã nhận,https://give.vn/chien-dich/bua-trua/sao-ke")
    // Row 2: cancelled pledge (back), formula neutralized, paid amount forced to 0, suspended statement link omitted
    expect(lines[2]).toContain("'+cmd|' /C calc'!A0")
    expect(lines[2]).toContain(",back,GVBK0002,500000,0,Đã hủy,")
    expect(lines[2]).not.toContain("/chien-dich/den-go/sao-ke")
    // Row 3: paid pledge (back), zero-width prefix + @SUM neutralized, succeeded statement link included
    expect(lines[3]).toContain("'\u200B@SUM(A1:A5)")
    expect(lines[3]).toContain(",back,GVBK0003,450000,450000,Đã thanh toán,https://give.vn/chien-dich/sach-anh/sao-ke")
  })

  it("applies optional net-of-refund balances for paid pledges in buildMyContributionsCsv", () => {
    const csv = buildMyContributionsCsv(
      [
        makeRow({
          id: "55555555-5555-4555-8555-555555555555",
          kind: "pledge",
          reference_code: "GVBK0004",
          campaign: { slug: "sach-anh", title: "Sách ảnh", status: "succeeded" },
          intended_amount: 450_000,
          received_amount: 500_000,
          status: "paid",
        }),
      ],
      {
        origin: "https://give.vn",
        balances: new Map([
          ["55555555-5555-4555-8555-555555555555", { received_amount: 500_000, refunded_amount: 50_000 }],
        ]),
      }
    )

    const lines = csv.slice(1).split("\r\n")
    expect(lines[0]).toContain("Số tiền đã khớp (VND)")
    expect(lines[1]).toContain(",back,GVBK0004,450000,450000,Đã thanh toán,")
  })

  it("rejects non-public statuses, null campaigns, and malformed slugs in publicCampaignStatementLink", () => {
    expect(publicCampaignStatementLink({ slug: "valid-slug", status: "live" })).toBe("/chien-dich/valid-slug/sao-ke")
    expect(publicCampaignStatementLink({ slug: "valid-slug", status: "closed" }, "https://give.vn")).toBe(
      "https://give.vn/chien-dich/valid-slug/sao-ke"
    )
    expect(publicCampaignStatementLink({ slug: "valid-slug", status: "suspended" })).toBe("")
    expect(publicCampaignStatementLink({ slug: "valid-slug", status: "draft" })).toBe("")
    expect(publicCampaignStatementLink({ slug: "valid-slug", status: "approved" })).toBe("")
    expect(publicCampaignStatementLink({ slug: "../evil", status: "live" })).toBe("")
    expect(publicCampaignStatementLink(null)).toBe("")
  })

  it("appends encoded ?q=<referenceCode> in publicCampaignStatementLink when non-empty and ignores blank/non-public inputs (DOS/Give#1214)", () => {
    expect(publicCampaignStatementLink({ slug: "bua-trua", status: "live" }, undefined, "GV2026AA")).toBe(
      "/chien-dich/bua-trua/sao-ke?q=GV2026AA"
    )
    expect(publicCampaignStatementLink({ slug: "bua-trua", status: "closed" }, "https://give.vn", "  GV2026AA  ")).toBe(
      "https://give.vn/chien-dich/bua-trua/sao-ke?q=GV2026AA"
    )
    expect(publicCampaignStatementLink({ slug: "bua-trua", status: "live" }, undefined, "GV+2026&x=1")).toBe(
      "/chien-dich/bua-trua/sao-ke?q=GV%2B2026%26x%3D1"
    )
    expect(publicCampaignStatementLink({ slug: "bua-trua", status: "live" }, undefined, "")).toBe(
      "/chien-dich/bua-trua/sao-ke"
    )
    expect(publicCampaignStatementLink({ slug: "bua-trua", status: "live" }, undefined, "   ")).toBe(
      "/chien-dich/bua-trua/sao-ke"
    )
    expect(publicCampaignStatementLink({ slug: "bua-trua", status: "live" }, undefined, null)).toBe(
      "/chien-dich/bua-trua/sao-ke"
    )
    expect(publicCampaignStatementLink({ slug: "bua-trua", status: "suspended" }, undefined, "GV2026AA")).toBe("")
    expect(publicCampaignStatementLink({ slug: "../evil", status: "live" }, undefined, "GV2026AA")).toBe("")
    expect(publicCampaignStatementLink(null, undefined, "GV2026AA")).toBe("")
  })
})

describe("listMyContributionsKeyset", () => {
  it("uses explicit non-PII columns, deterministic DESC keyset cursor, limit+1 lookahead, and zero COUNT(*)", async () => {
    expect(MY_CONTRIBUTION_EXPORT_COLUMNS).not.toContain("*")
    expect(MY_CONTRIBUTION_EXPORT_COLUMNS).not.toContain("shipping_address")
    expect(MY_CONTRIBUTION_EXPORT_COLUMNS).not.toContain("guest_email")
    expect(MY_CONTRIBUTION_EXPORT_COLUMNS).not.toContain("guest_name")

    const calls: Call[] = []
    const db = fakeDb(
      () => ({
        data: [
          makeRow({ id: "b", created_at: "2026-11-05T02:00:00.000Z", received_amount: "300000" as unknown as number }),
          makeRow({ id: "a", created_at: "2026-11-05T01:00:00.000Z", received_amount: "100000" as unknown as number }),
          makeRow({ id: "0", created_at: "2026-11-05T00:00:00.000Z", received_amount: 0 }),
        ],
      }),
      calls
    )

    const cursor = { created_at: "2026-11-06T00:00:00.000Z", id: "ffff" }
    const result = await listMyContributionsKeyset(
      db as unknown as Db,
      USER,
      { type: "give", status: "matched", year: 2026 },
      cursor,
      2
    )

    expect(result.hasMore).toBe(true)
    expect(result.rows).toHaveLength(2)
    expect(result.rows[0].received_amount).toBe(300_000)
    expect(result.nextCursor).toEqual({ created_at: "2026-11-05T01:00:00.000Z", id: "a" })

    const call = calls[0]
    expect(call.target).toBe("contributions")
    expect(op(call, "select")).toEqual([MY_CONTRIBUTION_EXPORT_COLUMNS])
    expect(call.ops).toContainEqual(["eq", "contributor_user_id", USER])
    expect(call.ops).toContainEqual(["eq", "kind", "donation"])
    expect(call.ops).toContainEqual(["in", "status", ["received", "paid"]])
    expect(call.ops).toContainEqual(["gte", "created_at", "2025-12-31T17:00:00.000Z"])
    expect(call.ops).toContainEqual(["lt", "created_at", "2026-12-31T17:00:00.000Z"])
    expect(op(call, "or")).toEqual([myContributionCursorFilter(cursor)])
    expect(call.ops).toContainEqual(["order", "created_at", { ascending: false }])
    expect(call.ops).toContainEqual(["order", "id", { ascending: false }])
    expect(op(call, "limit")).toEqual([3])
    expect(op(call, "range")).toBeUndefined()
  })
})
