import { describe, expect, it } from "vitest"

import {
  BACKER_PLEDGE_COLUMNS,
  BACKER_PLEDGES_CSV_HEADERS,
  BACKER_PLEDGES_MAX_ROWS,
  backerPledgeCursorFilter,
  backerPledgesExportFilename,
  backerPledgesExportHref,
  backerPledgesHref,
  buildBackerPledgeItems,
  buildBackerPledgesCsv,
  filterBackerPledges,
  hasActiveBackerPledgesFilters,
  isConfirmedPaidPledge,
  listBackerPledgesKeyset,
  listRewardTiersByIds,
  loadBackerPledgesHub,
  paginateBackerPledges,
  parseBackerPledgesFilters,
  publicPledgeCampaignHref,
  publicPledgeStatementLink,
  REWARD_TIER_SUMMARY_COLUMNS,
  scanBackerPledgesBounded,
  summarizeBackerPledges,
  type BackerPledgeRow,
  type BackerRewardTierInfo,
} from "./backer-pledges-hub"
import type { Db } from "./campaigns"
import type { CampaignSurvey } from "./surveys"
import { fakeDb, op, type Call } from "@/test/fake-db"

const USER = "11111111-1111-4111-8111-111111111111"
const CAMP_SUCCEEDED = "22222222-2222-4222-8222-222222222221"
const CAMP_LIVE = "22222222-2222-4222-8222-222222222222"
const CAMP_SUSP = "22222222-2222-4222-8222-222222222223"
const CAMP_NON_VND = "22222222-2222-4222-8222-222222222224"
const TIER_1 = "33333333-3333-4333-8333-333333333331"
const NOW = new Date("2026-12-09T03:00:00.000Z")

function makePledge(overrides: Partial<BackerPledgeRow> = {}): BackerPledgeRow {
  return {
    id: "44444444-4444-4444-8444-444444444441",
    kind: "pledge",
    campaign_id: CAMP_SUCCEEDED,
    reference_code: "GVPLG0001",
    intended_amount: 500_000,
    received_amount: 500_000,
    status: "paid",
    is_anonymous: false,
    payment_due_at: "2026-12-01T17:00:00.000Z",
    refund_due_at: null,
    fulfillment_status: "pending",
    fulfillment_note: null,
    fulfillment_updated_at: "2026-12-05T03:00:00.000Z",
    reward_tier_id: TIER_1,
    created_at: "2026-11-20T03:00:00.000Z",
    campaign: {
      slug: "boardgame-viet",
      title: "Boardgame Việt",
      status: "succeeded",
      type: "back",
      asset: "VND",
      ends_at: "2026-11-30T17:00:00.000Z",
      payments_stopped_at: null,
    },
    ...overrides,
  }
}

function makeSurvey(overrides: Partial<CampaignSurvey> = {}): CampaignSurvey {
  return {
    id: "55555555-5555-4555-8555-555555555551",
    campaign_id: CAMP_SUCCEEDED,
    title: "Khảo sát chọn phiên bản",
    intro: null,
    questions: [{ id: "size", label: "Size áo", type: "text", required: true }],
    published_at: "2026-12-01T00:00:00.000Z",
    closed_at: null,
    created_at: "2026-12-01T00:00:00.000Z",
    updated_at: "2026-12-01T00:00:00.000Z",
    ...overrides,
  }
}

describe("backer-pledges-hub (DOS/Give#453)", () => {
  it("keeps explicit zero-PII column lists without wildcard or forbidden columns", () => {
    expect(BACKER_PLEDGE_COLUMNS).not.toContain("*")
    expect(REWARD_TIER_SUMMARY_COLUMNS).not.toContain("*")
    for (const forbidden of [
      "shipping_address",
      "guest_email",
      "guest_name",
      "status_token_hash",
      "organizer_id",
      "review_note",
    ]) {
      expect(BACKER_PLEDGE_COLUMNS).not.toContain(forbidden)
    }
  })

  it("parses and allowlists URL filter params and builds clean reset & export URLs", () => {
    expect(parseBackerPledgesFilters({})).toEqual({
      status: "all",
      fulfillment: "all",
      survey: "all",
      page: 1,
    })

    expect(
      parseBackerPledgesFilters({
        status: "https://evil.test",
        fulfillment: "bogus",
        survey: "hack",
        page: "0",
      })
    ).toEqual({
      status: "all",
      fulfillment: "all",
      survey: "all",
      page: 1,
    })

    expect(
      parseBackerPledgesFilters({
        status: ["paid", "closed"],
        fulfillment: "shipped",
        survey: "pending",
        page: "3",
      })
    ).toEqual({
      status: "paid",
      fulfillment: "shipped",
      survey: "pending",
      page: 3,
    })

    expect(parseBackerPledgesFilters({ page: "9999999" }).page).toBe(10_000)

    expect(backerPledgesHref()).toBe("/quan-ly/ung-ho")
    expect(backerPledgesHref({ status: "all", fulfillment: "all", survey: "all", page: 1 })).toBe("/quan-ly/ung-ho")
    expect(backerPledgesHref({ status: "paid", fulfillment: "shipped", survey: "pending", page: 2 })).toBe(
      "/quan-ly/ung-ho?status=paid&fulfillment=shipped&survey=pending&page=2"
    )
    expect(backerPledgesExportHref({ status: "paid", fulfillment: "delivered" })).toBe(
      "/quan-ly/ung-ho/export?status=paid&fulfillment=delivered"
    )
    expect(backerPledgesExportHref()).toBe("/quan-ly/ung-ho/export")
    expect(backerPledgesExportFilename()).toBe("give-cam-ket-cua-toi.csv")
    expect(backerPledgesExportFilename({ status: "paid", fulfillment: "shipped", survey: "pending" })).toBe(
      "give-cam-ket-cua-toi-paid-giao-qua-shipped-khao-sat-pending.csv"
    )
    expect(hasActiveBackerPledgesFilters({ status: "all", fulfillment: "all", survey: "all" })).toBe(false)
    expect(hasActiveBackerPledgesFilters({ status: "all", fulfillment: "all", survey: "pending" })).toBe(true)
  })

  it("gates public campaign & statement URLs strictly on isPublicStatus + SLUG_PATTERN and supports ?q= reference deep-links", () => {
    expect(publicPledgeCampaignHref({ slug: "boardgame-viet", status: "succeeded" })).toBe("/chien-dich/boardgame-viet")
    expect(publicPledgeStatementLink({ slug: "boardgame-viet", status: "live" }, "https://give.vn")).toBe(
      "https://give.vn/chien-dich/boardgame-viet/sao-ke"
    )
    expect(publicPledgeStatementLink({ slug: "boardgame-viet", status: "succeeded" }, undefined, "GVPLG0001")).toBe(
      "/chien-dich/boardgame-viet/sao-ke?q=GVPLG0001"
    )
    expect(
      publicPledgeStatementLink({ slug: "boardgame-viet", status: "succeeded" }, "https://give.vn", "  GV+01/2  ")
    ).toBe("https://give.vn/chien-dich/boardgame-viet/sao-ke?q=GV%2B01%2F2")
    expect(publicPledgeStatementLink({ slug: "boardgame-viet", status: "succeeded" }, undefined, "   ")).toBe(
      "/chien-dich/boardgame-viet/sao-ke"
    )
    expect(publicPledgeCampaignHref({ slug: "tam-dung", status: "suspended" })).toBeNull()
    expect(publicPledgeStatementLink({ slug: "tam-dung", status: "draft" })).toBeNull()
    expect(publicPledgeStatementLink({ slug: "tam-dung", status: "suspended" }, undefined, "GVPLG0001")).toBeNull()
    expect(publicPledgeCampaignHref({ slug: "../escape", status: "live" })).toBeNull()
    expect(publicPledgeStatementLink({ slug: "../escape", status: "live" }, undefined, "GVPLG0001")).toBeNull()
    expect(publicPledgeCampaignHref(null)).toBeNull()
  })

  it("populates statementVerifyHref strictly for confirmed paid pledges on public campaigns with non-empty reference_code (DOS/Give#1240)", () => {
    const items = buildBackerPledgeItems({
      pledges: [
        makePledge({ id: "paid-public", status: "paid", reference_code: "GVPAID001" }),
        makePledge({ id: "paid-empty-ref", status: "paid", reference_code: "   " }),
        makePledge({
          id: "paid-suspended",
          campaign_id: CAMP_SUSP,
          status: "paid",
          reference_code: "GVSUSP001",
          campaign: {
            slug: "tam-dung",
            title: "Dự án tạm dừng",
            status: "suspended",
            type: "back",
            asset: "VND",
            ends_at: null,
            payments_stopped_at: null,
          },
        }),
        makePledge({ id: "pledged-public", status: "pledged", reference_code: "GVPLG0002" }),
        makePledge({ id: "due-public", status: "payment_due", reference_code: "GVDUE0003" }),
        makePledge({ id: "partial-public", status: "partially_paid", reference_code: "GVPRT0004" }),
        makePledge({ id: "refund-public", status: "refund_due", reference_code: "GVRFD0005" }),
        makePledge({ id: "cancelled-public", status: "cancelled", reference_code: "GVCNC0006" }),
      ],
      tiersById: new Map(),
      openSurveysByCampaignId: new Map(),
      respondedContributionIds: new Set(),
      now: NOW,
    })

    const byId = new Map(items.map((item) => [item.pledge.id, item]))
    expect(byId.get("paid-public")?.statementHref).toBe("/chien-dich/boardgame-viet/sao-ke")
    expect(byId.get("paid-public")?.statementVerifyHref).toBe("/chien-dich/boardgame-viet/sao-ke?q=GVPAID001")

    expect(byId.get("paid-empty-ref")?.statementHref).toBe("/chien-dich/boardgame-viet/sao-ke")
    expect(byId.get("paid-empty-ref")?.statementVerifyHref).toBeNull()

    expect(byId.get("paid-suspended")?.statementHref).toBeNull()
    expect(byId.get("paid-suspended")?.statementVerifyHref).toBeNull()

    for (const unpaidId of ["pledged-public", "due-public", "partial-public", "refund-public", "cancelled-public"]) {
      expect(byId.get(unpaidId)?.statementHref).toBe("/chien-dich/boardgame-viet/sao-ke")
      expect(byId.get(unpaidId)?.statementVerifyHref).toBeNull()
    }
  })

  it("computes honest VND math strictly from paid VND rows and discloses non-VND paid rows", () => {
    const tiers = new Map<string, BackerRewardTierInfo>([
      [TIER_1, { id: TIER_1, title: "Bản sớm", estimated_delivery: "2027-03-01", requires_shipping: true }],
    ])
    const openSurveys = new Map<string, CampaignSurvey>([[CAMP_SUCCEEDED, makeSurvey()]])
    const responded = new Set<string>(["p-paid-submitted"])

    const pledges: BackerPledgeRow[] = [
      // Paid VND with open survey pending
      makePledge({
        id: "p-paid-pending",
        status: "paid",
        intended_amount: 500_000,
        received_amount: 550_000,
        fulfillment_status: "pending",
      }),
      // Paid VND with submitted survey and shipped
      makePledge({
        id: "p-paid-submitted",
        status: "paid",
        intended_amount: 300_000,
        received_amount: 300_000,
        fulfillment_status: "shipped",
      }),
      // Paid VND delivered (locks open survey even if unresponded!)
      makePledge({
        id: "p-paid-delivered",
        status: "paid",
        intended_amount: 200_000,
        received_amount: 200_000,
        fulfillment_status: "delivered",
      }),
      // Paid non-VND (excluded from VND total, disclosed explicitly)
      makePledge({
        id: "p-paid-usdt",
        campaign_id: CAMP_NON_VND,
        status: "paid",
        intended_amount: 100,
        received_amount: 100,
        fulfillment_status: "issue",
        campaign: {
          slug: "non-vnd",
          title: "Non VND Project",
          status: "succeeded",
          type: "back",
          asset: "USDT",
          ends_at: "2026-11-30T17:00:00.000Z",
          payments_stopped_at: null,
        },
      }),
      // Non-paid rows MUST NEVER add to confirmedBackedVnd even if received_amount > 0
      makePledge({
        id: "p-partial",
        status: "partially_paid",
        intended_amount: 1_000_000,
        received_amount: 400_000,
        payment_due_at: "2026-12-20T17:00:00.000Z",
        fulfillment_status: null,
      }),
      makePledge({
        id: "p-due-stopped",
        status: "payment_due",
        intended_amount: 800_000,
        received_amount: 0,
        payment_due_at: "2026-12-20T17:00:00.000Z",
        fulfillment_status: null,
        campaign: {
          slug: "stopped-proj",
          title: "Stopped Project",
          status: "succeeded",
          type: "back",
          asset: "VND",
          ends_at: "2026-11-30T17:00:00.000Z",
          payments_stopped_at: "2026-12-02T00:00:00.000Z",
        },
      }),
      makePledge({
        id: "p-pledged",
        campaign_id: CAMP_LIVE,
        status: "pledged",
        intended_amount: 600_000,
        received_amount: 0,
        payment_due_at: null,
        fulfillment_status: null,
      }),
      makePledge({
        id: "p-refund",
        status: "refund_due",
        intended_amount: 400_000,
        received_amount: 400_000,
        fulfillment_status: null,
      }),
      makePledge({
        id: "p-cancelled",
        status: "cancelled",
        intended_amount: 300_000,
        received_amount: 300_000,
        fulfillment_status: null,
      }),
    ]

    const items = buildBackerPledgeItems({
      pledges,
      tiersById: tiers,
      openSurveysByCampaignId: openSurveys,
      respondedContributionIds: responded,
      now: NOW,
    })

    expect(isConfirmedPaidPledge({ status: "paid" })).toBe(true)
    expect(isConfirmedPaidPledge({ status: "partially_paid" })).toBe(false)
    expect(isConfirmedPaidPledge({ status: "refund_due" })).toBe(false)

    // Pending survey only on paid + succeeded + unlocked + unresponded
    expect(items.find((i) => i.pledge.id === "p-paid-pending")?.surveyStatus).toBe("pending")
    expect(items.find((i) => i.pledge.id === "p-paid-submitted")?.surveyStatus).toBe("submitted")
    expect(items.find((i) => i.pledge.id === "p-paid-delivered")?.surveyStatus).toBe("none")

    // VietQR payment CTA allowed for p-partial, strictly suppressed when payments_stopped_at is set
    expect(items.find((i) => i.pledge.id === "p-partial")?.canPayNow).toBe(true)
    expect(items.find((i) => i.pledge.id === "p-due-stopped")?.canPayNow).toBe(false)
    expect(items.find((i) => i.pledge.id === "p-due-stopped")?.isPaymentsStopped).toBe(true)

    const summary = summarizeBackerPledges(items)
    expect(summary.totalPledgesCount).toBe(9)
    expect(summary.paidPledgesCount).toBe(4)
    expect(summary.confirmedBackedVnd).toBe(550_000 + 300_000 + 200_000)
    expect(summary.nonVndPaidCount).toBe(1)
    expect(summary.nonVndAssets).toEqual(["USDT"])
    expect(summary.activePledgedCount).toBe(1)
    expect(summary.awaitingPaymentCount).toBe(2)
    expect(summary.payableNowCount).toBe(1)
    expect(summary.pendingSurveysCount).toBe(1)
    expect(summary.submittedSurveysCount).toBe(1)
    expect(summary.shippedCount).toBe(1)
    expect(summary.deliveredCount).toBe(1)
    expect(summary.issueCount).toBe(1)
    expect(summary.refundCount).toBe(1)
    expect(summary.closedCount).toBe(1)

    // Filter & pagination guards
    expect(filterBackerPledges(items, { status: "awaiting_payment", fulfillment: "all", survey: "all" })).toHaveLength(
      2
    )
    expect(filterBackerPledges(items, { status: "all", fulfillment: "shipped", survey: "all" })).toHaveLength(1)
    expect(filterBackerPledges(items, { status: "all", fulfillment: "all", survey: "pending" })).toHaveLength(1)

    const page1 = paginateBackerPledges(items, 1, 4)
    expect(page1).toMatchObject({ total: 9, page: 1, totalPages: 3, isOutOfRange: false })
    expect(page1.rows).toHaveLength(4)

    const outOfRange = paginateBackerPledges(items, 5, 4)
    expect(outOfRange).toMatchObject({ total: 9, page: 5, totalPages: 3, isOutOfRange: true })
    expect(outOfRange.rows).toHaveLength(0)

    // Empty result set with page=99 is NOT out-of-range
    const emptyPage99 = paginateBackerPledges([], 99, 4)
    expect(emptyPage99).toMatchObject({ total: 0, page: 99, totalPages: 1, isOutOfRange: false })
  })

  it("handles keyset cursor filtering, PGRST103, replaced-pledge dedupe, and exact 5,000 vs 5,001 truncation", async () => {
    expect(backerPledgeCursorFilter({ created_at: "2026-12-01T00:00:00Z", id: "abc" })).toBe(
      'created_at.lt."2026-12-01T00:00:00Z",and(created_at.eq."2026-12-01T00:00:00Z",id.lt."abc")'
    )

    // PGRST103 returns empty non-truncated result
    const pgrstCalls: Call[] = []
    const pgrstDb = fakeDb(
      () => ({ error: { code: "PGRST103", message: "Range Not Satisfiable" } }),
      pgrstCalls
    ) as unknown as Db
    expect(await listBackerPledgesKeyset(pgrstDb, USER)).toEqual({ rows: [], nextCursor: null, hasMore: false })

    // Non-PGRST103 DB error fails closed
    const failDb = fakeDb(() => ({ error: { code: "57014", message: "timeout" } })) as unknown as Db
    await expect(listBackerPledgesKeyset(failDb, USER)).rejects.toMatchObject({ code: "57014" })

    // Replaced cancelled pledge on same campaign is skipped, standalone cancelled pledge stays
    const dedupeDb = fakeDb(() => ({
      data: [
        makePledge({ id: "p-new", campaign_id: CAMP_SUCCEEDED, status: "paid", created_at: "2026-12-05T00:00:00Z" }),
        makePledge({
          id: "p-replaced",
          campaign_id: CAMP_SUCCEEDED,
          status: "cancelled",
          created_at: "2026-12-04T00:00:00Z",
        }),
        makePledge({
          id: "p-standalone-cancelled",
          campaign_id: CAMP_LIVE,
          status: "cancelled",
          created_at: "2026-12-03T00:00:00Z",
        }),
      ],
    })) as unknown as Db
    const deduped = await scanBackerPledgesBounded(dedupeDb, USER)
    expect(deduped.rows.map((r) => r.id)).toEqual(["p-new", "p-standalone-cancelled"])
    expect(deduped.isTruncated).toBe(false)

    // Exact 5,000 -> isTruncated: false; 5,001 -> isTruncated: true
    const runWithTotal = async (total: number) => {
      const all = Array.from({ length: total }, (_, idx) =>
        makePledge({
          id: `44444444-4444-4444-8444-${String(total - idx).padStart(12, "0")}`,
          campaign_id: `22222222-2222-4222-8222-${String(idx).padStart(12, "0")}`,
          reference_code: `GV${String(idx).padStart(7, "0")}`,
          created_at: new Date(Date.UTC(2026, 11, 9, 0, 0, 0) - idx * 1000).toISOString(),
        })
      )
      let offset = 0
      const db = fakeDb((call) => {
        const limit = Number(op(call, "limit")?.[0] ?? 501)
        const slice = all.slice(offset, offset + limit)
        offset += Math.min(limit - 1, slice.length)
        return { data: slice }
      }) as unknown as Db
      return scanBackerPledgesBounded(db, USER)
    }

    const exact = await runWithTotal(BACKER_PLEDGES_MAX_ROWS)
    expect(exact.rows).toHaveLength(BACKER_PLEDGES_MAX_ROWS)
    expect(exact.isTruncated).toBe(false)

    const overflow = await runWithTotal(BACKER_PLEDGES_MAX_ROWS + 1)
    expect(overflow.rows).toHaveLength(BACKER_PLEDGES_MAX_ROWS)
    expect(overflow.isTruncated).toBe(true)
  })

  it("loads tiers/surveys via caller token and fails closed on any enrichment DB error", async () => {
    const calls: Call[] = []
    const db = fakeDb((call) => {
      if (call.target === "contributions") return { data: [makePledge()] }
      if (call.target === "reward_tiers") {
        return { data: [{ id: TIER_1, title: "Bản sớm", estimated_delivery: "2027-03-01", requires_shipping: true }] }
      }
      if (call.target === "campaign_surveys") return { data: [makeSurvey()] }
      if (call.target === "pledge_survey_responses") return { data: [] }
      return { data: [] }
    }, calls) as unknown as Db

    const hub = await loadBackerPledgesHub(db, USER, NOW)
    expect(hub.items).toHaveLength(1)
    expect(hub.pendingSurveys).toHaveLength(1)
    expect(hub.items[0].tier?.title).toBe("Bản sớm")

    const tierCall = calls.find((c) => c.target === "reward_tiers")!
    expect(op(tierCall, "select")).toEqual([REWARD_TIER_SUMMARY_COLUMNS])

    // Fail-closed when reward_tiers fails
    const failingTierDb = fakeDb((call) => {
      if (call.target === "reward_tiers") return { error: { code: "57014", message: "db error" } }
      return { data: [] }
    }) as unknown as Db
    await expect(listRewardTiersByIds(failingTierDb, [TIER_1])).rejects.toMatchObject({ code: "57014" })
  })

  it("builds UTF-8 BOM, DDE-neutralized, zero-PII CSV with gated public links", () => {
    const items = buildBackerPledgeItems({
      pledges: [
        makePledge({
          id: "p-dde",
          reference_code: "GVDDE0001",
          status: "paid",
          intended_amount: 500_000,
          received_amount: 500_000,
          fulfillment_status: "shipped",
          fulfillment_note: '+HYPERLINK("https://evil.test","click")',
          campaign: {
            slug: "boardgame-viet",
            title: "=cmd|'/C calc'!A0",
            status: "succeeded",
            type: "back",
            asset: "VND",
            ends_at: null,
            payments_stopped_at: null,
          },
        }),
        makePledge({
          id: "p-susp",
          campaign_id: CAMP_SUSP,
          reference_code: "GVSUSP002",
          status: "payment_due",
          intended_amount: 300_000,
          received_amount: 300_000, // non-paid must export 0 confirmed
          is_anonymous: true,
          fulfillment_status: null,
          reward_tier_id: null,
          campaign: {
            slug: "tam-dung",
            title: "Dự án tạm dừng",
            status: "suspended",
            type: "back",
            asset: "VND",
            ends_at: null,
            payments_stopped_at: null,
          },
        }),
      ],
      tiersById: new Map([
        [TIER_1, { id: TIER_1, title: "@SUM(1,2)", estimated_delivery: "2027-04-01", requires_shipping: true }],
      ]),
      openSurveysByCampaignId: new Map(),
      respondedContributionIds: new Set(),
      now: NOW,
    })

    const csv = buildBackerPledgesCsv(items, { origin: "https://give.vn" })
    expect(csv.startsWith("\uFEFF")).toBe(true)
    const lines = csv.slice(1).split("\r\n")
    expect(lines[0]).toBe(BACKER_PLEDGES_CSV_HEADERS.join(","))
    expect(lines).toHaveLength(3)
    expect(lines[1]).toContain("'=cmd|'/C calc'!A0")
    expect(lines[1]).toContain("'@SUM(1,2)")
    expect(lines[1]).toContain("'+HYPERLINK")
    expect(lines[1]).toContain(",500000,500000,VND,Đã thanh toán,")
    expect(lines[1]).toContain("https://give.vn/chien-dich/boardgame-viet")
    expect(lines[1]).toContain("https://give.vn/chien-dich/boardgame-viet/sao-ke")
    expect(lines[1]).not.toContain("?q=")
    expect(lines[2]).toContain(",300000,0,VND,Chờ thanh toán,")
    expect(lines[2]).not.toContain("/chien-dich/tam-dung")
  })
})
