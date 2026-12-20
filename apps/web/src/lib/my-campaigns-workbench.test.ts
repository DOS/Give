import { describe, expect, it, vi } from "vitest"

import type { WorkspaceCampaign } from "./campaign-members"
import type { CampaignStatus, CampaignType, Db } from "./campaigns"
import {
  buildMyCampaignsCsv,
  buildMyCampaignsPortfolio,
  filterAndSortMyCampaigns,
  foldVietnameseSearchText,
  hasActiveMyCampaignsFilters,
  hasNonDefaultMyCampaignsParams,
  loadMyCampaignsWorkbench,
  matchesCampaignSearchQuery,
  MY_CAMPAIGNS_CSV_HEADERS,
  MY_CAMPAIGNS_MAX_QUERY_LENGTH,
  myCampaignsExportFilename,
  myCampaignsExportHref,
  myCampaignsHref,
  neutralizeCampaignCsvCell,
  parseMyCampaignsFilters,
} from "./my-campaigns-workbench"
import { computeOrganizerDashboard } from "./organizer-dashboard"
import type { MoneyTotals } from "./statement"
import { fakeDb, type Call } from "@/test/fake-db"

const USER = "11111111-1111-4111-8111-111111111111"
const OTHER = "99999999-9999-4999-8999-999999999999"
const CAMP_1 = "22222222-2222-4222-8222-222222222222"
const CAMP_2 = "33333333-3333-4333-8333-333333333333"
const CAMP_3 = "44444444-4444-4444-8444-444444444444"
const CAMP_4 = "55555555-5555-4555-8555-555555555555"
const CAMP_5 = "66666666-6666-4666-8666-666666666666"
const CAMP_6 = "77777777-7777-4777-8777-777777777777"

function makeWorkspaceCampaign(
  overrides: Partial<WorkspaceCampaign> & {
    id: string
    slug: string
    type: CampaignType
    status: CampaignStatus
  }
): WorkspaceCampaign {
  return {
    organizer_id: overrides.role === "editor" ? OTHER : USER,
    role: "owner",
    funding_model: overrides.type === "give" ? "flexible" : "all_or_nothing",
    category_id: null,
    title: `Chiến dịch ${overrides.slug}`,
    summary: "Tóm tắt nội bộ",
    story: "Câu chuyện đầy đủ",
    beneficiary_name: "Người thụ hưởng bí mật",
    beneficiary_relation: null,
    cover_media_id: null,
    asset: "VND",
    goal_amount: 20_000_000,
    min_contribution: 20_000,
    stretch_goal_amount: null,
    display_options: { progress_bar: true, backers_count: true, time_remaining: true },
    starts_at: null,
    ends_at: "2026-12-31T00:00:00Z",
    payment_window_days: 7,
    review_note: "Ghi chú kiểm duyệt nội bộ không được xuất",
    submitted_at: null,
    approved_at: null,
    outcome_at: null,
    created_at: "2026-11-10T03:00:00Z",
    updated_at: "2026-11-10T03:00:00Z",
    category: null,
    cover: null,
    ...overrides,
  }
}

function makeMoneyTotals(
  overrides: Partial<MoneyTotals> & { campaign_id: string; type: CampaignType; goal_amount: number }
): MoneyTotals {
  return {
    asset: "VND",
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

describe("my-campaigns-workbench filters & URL builders (DOS/Give#477)", () => {
  it("parses and allowlists status, type, role, sort, and normalized q parameters", () => {
    expect(parseMyCampaignsFilters({})).toEqual({
      status: "all",
      type: "all",
      role: "all",
      q: "",
      sort: "newest",
    })

    expect(
      parseMyCampaignsFilters({
        status: "needs_action",
        type: "give",
        role: "editor",
        sort: "raised_desc",
        q: "  Bếp\u0000\tấm   vùng\n cao  ",
      })
    ).toEqual({
      status: "needs_action",
      type: "give",
      role: "editor",
      sort: "raised_desc",
      q: "Bếp ấm vùng cao",
    })

    expect(
      parseMyCampaignsFilters({
        status: ["live", "draft"],
        type: ["back", "give"],
        role: ["owner", "editor"],
        sort: ["progress_desc", "newest"],
        q: ["x".repeat(MY_CAMPAIGNS_MAX_QUERY_LENGTH + 30)],
      })
    ).toEqual({
      status: "live",
      type: "back",
      role: "owner",
      sort: "progress_desc",
      q: "x".repeat(MY_CAMPAIGNS_MAX_QUERY_LENGTH),
    })

    // Unknown or injected values fall back to safe defaults
    expect(
      parseMyCampaignsFilters({
        status: "admin_all",
        type: "crypto",
        role: "superuser",
        sort: "drop_table",
      })
    ).toEqual({
      status: "all",
      type: "all",
      role: "all",
      q: "",
      sort: "newest",
    })
  })

  it("builds canonical /quan-ly/chien-dich and /quan-ly/chien-dich/export URLs omitting defaults", () => {
    expect(myCampaignsHref()).toBe("/quan-ly/chien-dich")
    expect(myCampaignsHref({ status: "all", type: "all", role: "all", q: "   ", sort: "newest" })).toBe(
      "/quan-ly/chien-dich"
    )
    expect(myCampaignsExportHref()).toBe("/quan-ly/chien-dich/export")

    const active = {
      status: "pending" as const,
      type: "back" as const,
      role: "owner" as const,
      q: "Sách ảnh",
      sort: "needs_action" as const,
    }
    expect(myCampaignsHref(active)).toBe(
      "/quan-ly/chien-dich?status=pending&type=back&role=owner&q=S%C3%A1ch+%E1%BA%A3nh&sort=needs_action"
    )
    expect(myCampaignsExportHref(active)).toBe(
      "/quan-ly/chien-dich/export?status=pending&type=back&role=owner&q=S%C3%A1ch+%E1%BA%A3nh&sort=needs_action"
    )

    expect(hasActiveMyCampaignsFilters({ status: "all", type: "all", role: "all", q: "" })).toBe(false)
    expect(
      hasNonDefaultMyCampaignsParams({ status: "all", type: "all", role: "all", q: "", sort: "raised_desc" })
    ).toBe(true)
    expect(hasActiveMyCampaignsFilters({ status: "all", type: "all", role: "all", q: "bep" })).toBe(true)
  })

  it("builds sanitized ASCII CSV filenames reflecting scope and Vietnam date", () => {
    const fixedDate = new Date("2026-12-10T02:00:00Z")
    expect(myCampaignsExportFilename({}, fixedDate)).toBe("give-chien-dich-cua-toi-2026-12-10.csv")
    expect(
      myCampaignsExportFilename({ status: "needs_action", type: "give", role: "editor", q: "Đèn lồng" }, fixedDate)
    ).toBe("give-chien-dich-cua-toi-needs-action-give-editor-tim-kiem-2026-12-10.csv")
  })
})

describe("diacritic-insensitive search, portfolio KPIs, filtering & sorting (DOS/Give#477)", () => {
  it("matches Vietnamese diacritics and đ/Đ across title and slug only (never review_note)", () => {
    expect(foldVietnameseSearchText("Đèn Lồng Trung Thu — Vùng Cao")).toBe("den long trung thu — vung cao")

    const campaign = makeWorkspaceCampaign({
      id: CAMP_1,
      slug: "bep-am-vung-cao",
      title: "Đèn ấm vùng cao 2026",
      type: "give",
      status: "live",
      review_note: "SECRET_MOD_NOTE_XYZ",
    })

    expect(matchesCampaignSearchQuery(campaign, "den am")).toBe(true)
    expect(matchesCampaignSearchQuery(campaign, "VUNG CAO 2026")).toBe(true)
    expect(matchesCampaignSearchQuery(campaign, "bep-am")).toBe(true)
    expect(matchesCampaignSearchQuery(campaign, "bep den")).toBe(true)
    expect(matchesCampaignSearchQuery(campaign, "SECRET_MOD_NOTE_XYZ")).toBe(false)
  })

  it("computes accurate KPI totals, strict publicReportHref gating, filtering, and deterministic sorting", () => {
    const now = new Date("2026-11-20T00:00:00Z")
    const campaigns: WorkspaceCampaign[] = [
      makeWorkspaceCampaign({
        id: CAMP_1,
        slug: "bep-am",
        title: "Bếp ấm vùng cao",
        type: "give",
        status: "live",
        role: "owner",
        goal_amount: 20_000_000,
        created_at: "2026-11-15T00:00:00Z",
      }),
      makeWorkspaceCampaign({
        id: CAMP_2,
        slug: "sach-anh",
        title: "Sách ảnh thiếu nhi",
        type: "back",
        status: "succeeded",
        role: "owner",
        goal_amount: 10_000_000,
        created_at: "2026-11-14T00:00:00Z",
      }),
      makeWorkspaceCampaign({
        id: CAMP_3,
        slug: "nhap-moi",
        title: "Bản nháp học bổng",
        type: "give",
        status: "draft",
        role: "owner",
        goal_amount: 5_000_000,
        created_at: "2026-11-16T00:00:00Z",
      }),
      makeWorkspaceCampaign({
        id: CAMP_4,
        slug: "can-chinh-sua",
        title: "Cầu treo bản xa",
        type: "give",
        status: "changes_requested",
        role: "editor",
        goal_amount: 30_000_000,
        created_at: "2026-11-13T00:00:00Z",
      }),
      makeWorkspaceCampaign({
        id: CAMP_5,
        slug: "sap-ra-mat",
        title: "Dự án sắp mở",
        type: "back",
        status: "approved",
        prelaunch_public: true,
        starts_at: "2026-12-01T00:00:00Z",
        role: "owner",
        goal_amount: 15_000_000,
        created_at: "2026-11-12T00:00:00Z",
      }),
      makeWorkspaceCampaign({
        id: CAMP_6,
        slug: "dong-to-chuc-closed",
        title: "Thư viện xanh",
        type: "give",
        status: "closed",
        role: "editor",
        goal_amount: 10_000_000,
        created_at: "2026-11-11T00:00:00Z",
      }),
    ]

    const dashboard = computeOrganizerDashboard(campaigns, {
      totalsByCampaignId: new Map<string, MoneyTotals>([
        [
          CAMP_1,
          makeMoneyTotals({
            campaign_id: CAMP_1,
            type: "give",
            goal_amount: 20_000_000,
            paid_amount: 15_000_000,
            unexplained_out_count: 2,
          }),
        ],
        [
          CAMP_2,
          makeMoneyTotals({
            campaign_id: CAMP_2,
            type: "back",
            goal_amount: 10_000_000,
            pledged_amount: 12_000_000,
            paid_amount: 10_000_000,
          }),
        ],
        [
          CAMP_6,
          makeMoneyTotals({
            campaign_id: CAMP_6,
            type: "give",
            goal_amount: 10_000_000,
            paid_amount: 8_000_000,
            unexplained_out_count: 3, // Ignored for editor (#264 isolation)
            refund_owed_amount: 500_000,
          }),
        ],
      ]),
      publishedImpactReportIds: new Set([CAMP_2]), // CAMP_6 missing impact report -> 1 primary action
      unmatchedCountsByCampaignId: new Map([[CAMP_1, 1]]),
      pendingFulfillmentByCampaignId: new Map([[CAMP_2, 4]]),
    })

    const portfolio = buildMyCampaignsPortfolio(campaigns, dashboard, now)
    expect(portfolio.summary.totalCount).toBe(6)
    expect(portfolio.summary.ownedCount).toBe(4)
    expect(portfolio.summary.editorCount).toBe(2)
    expect(portfolio.summary.giveCount).toBe(4)
    expect(portfolio.summary.backCount).toBe(2)
    expect(portfolio.summary.liveCount).toBe(1)
    expect(portfolio.summary.draftCount).toBe(1)
    expect(portfolio.summary.pendingCount).toBe(2) // changes_requested + approved
    expect(portfolio.summary.changesRequestedCount).toBe(1)
    expect(portfolio.summary.draftAndPendingCount).toBe(3)
    expect(portfolio.summary.endedCount).toBe(2) // succeeded + closed
    expect(portfolio.summary.publicCount).toBe(3) // live + succeeded + closed
    expect(portfolio.summary.raisedAvailableCount).toBe(3)
    expect(portfolio.summary.totalRaisedVnd).toBe(35_000_000) // 15M + 12M + 8M
    expect(portfolio.summary.hasRaisedTotals).toBe(true)
    expect(portfolio.summary.campaignsNeedingActionCount).toBe(3) // CAMP_1 (2), CAMP_2 (1), CAMP_6 (1)
    expect(portfolio.summary.totalActionCount).toBe(4)
    expect(portfolio.summary.hasWarningActions).toBe(true)

    // Pre-launch approved has publicHref (teaser page) but NEVER publicReportHref (report route requires isPublicStatus)
    const prelaunchItem = portfolio.items.find((i) => i.campaign.id === CAMP_5)!
    expect(prelaunchItem.isPublicVisible).toBe(true)
    expect(prelaunchItem.publicHref).toBe("/chien-dich/sap-ra-mat")
    expect(prelaunchItem.publicReportHref).toBeNull()

    // Public-status campaigns expose /chien-dich/[slug]/bao-cao
    const liveItem = portfolio.items.find((i) => i.campaign.id === CAMP_1)!
    expect(liveItem.publicReportHref).toBe("/chien-dich/bep-am/bao-cao")

    // Draft exposes neither
    const draftItem = portfolio.items.find((i) => i.campaign.id === CAMP_3)!
    expect(draftItem.publicHref).toBeNull()
    expect(draftItem.publicReportHref).toBeNull()

    // Filter by status
    expect(
      filterAndSortMyCampaigns(portfolio.items, {
        status: "needs_action",
        type: "all",
        role: "all",
        q: "",
        sort: "newest",
      }).map((i) => i.campaign.id)
    ).toEqual([CAMP_1, CAMP_2, CAMP_6])
    expect(
      filterAndSortMyCampaigns(portfolio.items, {
        status: "pending",
        type: "all",
        role: "all",
        q: "",
        sort: "newest",
      }).map((i) => i.campaign.id)
    ).toEqual([CAMP_4, CAMP_5])
    expect(
      filterAndSortMyCampaigns(portfolio.items, {
        status: "ended",
        type: "all",
        role: "all",
        q: "",
        sort: "newest",
      }).map((i) => i.campaign.id)
    ).toEqual([CAMP_2, CAMP_6])

    // Filter by role + type + search
    expect(
      filterAndSortMyCampaigns(portfolio.items, {
        status: "all",
        type: "give",
        role: "editor",
        q: "thu vien",
        sort: "newest",
      }).map((i) => i.campaign.id)
    ).toEqual([CAMP_6])

    // Sort: needs_action (actionCount desc, warning first, newest)
    expect(
      filterAndSortMyCampaigns(portfolio.items, {
        status: "all",
        type: "all",
        role: "all",
        q: "",
        sort: "needs_action",
      }).map((i) => i.campaign.id)
    ).toEqual([CAMP_1, CAMP_2, CAMP_6, CAMP_3, CAMP_4, CAMP_5])

    // Sort: raised_desc (non-null desc, nulls last)
    expect(
      filterAndSortMyCampaigns(portfolio.items, {
        status: "all",
        type: "all",
        role: "all",
        q: "",
        sort: "raised_desc",
      }).map((i) => i.campaign.id)
    ).toEqual([CAMP_1, CAMP_2, CAMP_6, CAMP_3, CAMP_4, CAMP_5])

    // Sort: progress_desc (CAMP_2 100%, CAMP_6 80%, CAMP_1 75%, nulls last)
    expect(
      filterAndSortMyCampaigns(portfolio.items, {
        status: "all",
        type: "all",
        role: "all",
        q: "",
        sort: "progress_desc",
      }).map((i) => i.campaign.id)
    ).toEqual([CAMP_2, CAMP_6, CAMP_1, CAMP_3, CAMP_4, CAMP_5])
  })

  it("marks hasRaisedTotals false when public campaigns exist but money totals failed to load", () => {
    const campaigns = [
      makeWorkspaceCampaign({ id: CAMP_1, slug: "live-camp", type: "give", status: "live", goal_amount: 10_000_000 }),
    ]
    const dashboard = computeOrganizerDashboard(campaigns, {
      totalsByCampaignId: null,
      publishedImpactReportIds: null,
      unmatchedCountsByCampaignId: null,
      pendingFulfillmentByCampaignId: null,
    })

    const portfolio = buildMyCampaignsPortfolio(campaigns, dashboard)
    expect(portfolio.summary.publicCount).toBe(1)
    expect(portfolio.summary.raisedAvailableCount).toBe(0)
    expect(portfolio.summary.hasRaisedTotals).toBe(false)
    expect(portfolio.items[0]?.raisedVnd).toBeNull()
    expect(portfolio.items[0]?.progressPercent).toBeNull()
  })

  it("skips secondary dashboard queries when user has zero workspace campaigns", async () => {
    const calls: Call[] = []
    const db = fakeDb((call) => {
      if (call.target === "rpc:my_campaign_roles") return { data: [] }
      return undefined
    }, calls) as unknown as Db

    const portfolio = await loadMyCampaignsWorkbench(db, USER)
    expect(portfolio.items).toHaveLength(0)
    expect(portfolio.summary.totalCount).toBe(0)
    expect(portfolio.summary.hasRaisedTotals).toBe(true)
    expect(calls.map((c) => c.target)).toEqual(["rpc:my_campaign_roles"])
  })
})

describe("safe CSV serialization & formula neutralization (DOS/Give#477)", () => {
  it("neutralizes all formula triggers including leading whitespace, control chars, and format chars", () => {
    const dangerous = [
      "=CMD|' /C calc'!A0",
      "+1+1",
      "-100",
      "@SUM(A1:A2)",
      "\t=1+1",
      "\r=1+1",
      "\n=1+1",
      '   =HYPERLINK("https://evil.example")',
      "\u0000+2",
      "\u200B=1+1",
      "\uFEFF@IMPORTXML()",
      "\u00AD-5",
    ]
    for (const value of dangerous) {
      expect(neutralizeCampaignCsvCell(value)).toBe(`'${value}`)
    }
    expect(neutralizeCampaignCsvCell("Bếp ấm vùng cao")).toBe("Bếp ấm vùng cao")
    expect(neutralizeCampaignCsvCell("   Bếp ấm")).toBe("   Bếp ấm")
    expect(neutralizeCampaignCsvCell("")).toBe("")
  })

  it("emits UTF-8 BOM, RFC-4180 CRLF, exact 11 safe columns, and never leaks review_note or organizer_id", () => {
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {})
    try {
      const campaigns = [
        makeWorkspaceCampaign({
          id: CAMP_1,
          slug: "bep-am",
          title: '=SUM(A1), "Bếp ấm"\nvùng cao',
          type: "give",
          status: "live",
          role: "owner",
          goal_amount: 20_000_000,
          created_at: "2026-11-15T03:00:00Z",
          review_note: "PRIVATE_REVIEW_NOTE_NEVER_EXPORT",
          organizer_id: USER,
        }),
        makeWorkspaceCampaign({
          id: CAMP_2,
          slug: "nhap-du-an",
          title: "\u200B+Dự án nháp",
          type: "back",
          status: "draft",
          role: "editor",
          goal_amount: 10_000_000,
          created_at: "2026-11-14T03:00:00Z",
          organizer_id: OTHER,
        }),
      ]
      const dashboard = computeOrganizerDashboard(campaigns, {
        totalsByCampaignId: new Map<string, MoneyTotals>([
          [
            CAMP_1,
            makeMoneyTotals({
              campaign_id: CAMP_1,
              type: "give",
              goal_amount: 20_000_000,
              paid_amount: 15_000_000,
              unexplained_out_count: 1,
            }),
          ],
        ]),
        publishedImpactReportIds: new Set(),
        unmatchedCountsByCampaignId: new Map([[CAMP_1, 0]]),
        pendingFulfillmentByCampaignId: new Map(),
      })

      const portfolio = buildMyCampaignsPortfolio(campaigns, dashboard)
      const csv = buildMyCampaignsCsv(portfolio.items)

      expect(csv.startsWith("\uFEFF")).toBe(true)
      expect(csv).toContain("\r\n")
      expect(csv.slice(1).startsWith(MY_CAMPAIGNS_CSV_HEADERS.join(","))).toBe(true)
      expect(MY_CAMPAIGNS_CSV_HEADERS).toHaveLength(11)

      // Neutralized + RFC-4180 quoted title with embedded quotes, comma, and newline
      expect(csv).toContain(`"'=SUM(A1), ""Bếp ấm""\nvùng cao"`)
      // Neutralized invisible format char + formula trigger
      expect(csv).toContain("'\u200B+Dự án nháp")
      // Live campaign numeric columns: goal, raised, progress %, action count
      expect(csv).toContain(",20000000,15000000,75,1,2026-11-15T03:00:00Z")
      // Draft campaign has empty raised/progress (never fabricated 0)
      expect(csv).toContain(",10000000,,,0,2026-11-14T03:00:00Z")

      // Never leaks private fields
      expect(csv).not.toContain("PRIVATE_REVIEW_NOTE_NEVER_EXPORT")
      expect(csv).not.toContain(USER)
      expect(csv).not.toContain(OTHER)
      expect(csv).not.toContain("Người thụ hưởng bí mật")
    } finally {
      warnSpy.mockRestore()
    }
  })
})
