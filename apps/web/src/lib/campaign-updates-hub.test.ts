import { describe, expect, it } from "vitest"

import type { Milestone, PublicCampaign, PublicOrganizer, ViewerCampaignUpdate } from "./campaigns"
import {
  buildCampaignUpdatesHubModel,
  buildUpdatesHubBreadcrumbJsonLd,
  buildUpdatesHubCollectionJsonLd,
  buildUpdatesHubMetadata,
  CAMPAIGN_SLUG_MAX_LENGTH,
  campaignUpdateHubPermalinkPath,
  campaignUpdatesHref,
  filterUpdatesByVisibility,
  isValidCampaignSlug,
  isVndAsset,
  MAX_JSONLD_UPDATES,
  normalizePublishedUpdates,
  paginateUpdates,
  parseUpdatesHubFilters,
  UPDATES_PAGE_SIZE,
} from "./campaign-updates-hub"
import { safeJsonLd } from "./jsonld"
import type { MoneyTotals } from "./statement"
import type { CampaignTransparencySummary } from "./transparency"

const CAMPAIGN_ID = "11111111-1111-4111-8111-111111111111"
const SLUG = "xay-truong-ban-may"

function makeCampaign(overrides: Partial<PublicCampaign> = {}): PublicCampaign {
  return {
    id: CAMPAIGN_ID,
    slug: SLUG,
    type: "give",
    funding_model: "flexible",
    category_id: "cat-1",
    title: "Xây trường Bản Mây",
    summary: "Dựng lớp học kiên cố cho học sinh vùng cao.",
    story: "Câu chuyện chi tiết.",
    beneficiary_name: "Điểm trường Bản Mây",
    beneficiary_relation: "Trường học thụ hưởng",
    cover_media_id: null,
    asset: "VND",
    goal_amount: 100_000_000,
    min_contribution: 20_000,
    stretch_goal_amount: null,
    display_options: { progress_bar: true, backers_count: true, time_remaining: true },
    starts_at: "2026-10-01T00:00:00.000Z",
    ends_at: "2027-01-31T00:00:00.000Z",
    payment_window_days: 7,
    status: "live",
    prelaunch_public: false,
    submitted_at: "2026-09-25T00:00:00.000Z",
    approved_at: "2026-09-28T00:00:00.000Z",
    outcome_at: null,
    created_at: "2026-09-20T00:00:00.000Z",
    updated_at: "2026-11-01T00:00:00.000Z",
    category: { id: "cat-1", slug: "giao-duc", name: "Giáo dục", icon: null, color: null },
    cover: null,
    ...overrides,
  }
}

function makeTotals(overrides: Partial<MoneyTotals> = {}): MoneyTotals {
  return {
    campaign_id: CAMPAIGN_ID,
    type: "give",
    asset: "VND",
    goal_amount: 100_000_000,
    pledged_amount: 0,
    paid_amount: 65_000_000,
    disbursable_amount: 65_000_000,
    disbursed_amount: 30_000_000,
    refunded_amount: 0,
    unexplained_out_amount: 0,
    unexplained_out_count: 0,
    supporters_count: 142,
    other_in_amount: 5_000_000,
    refund_owed_amount: 0,
    backers_count: 0,
    payments_stopped_at: null,
    payments_stopped_note: null,
    own_transfer_amount: 0,
    ...overrides,
  }
}

function makeTransparency(overrides: Partial<CampaignTransparencySummary> = {}): CampaignTransparencySummary {
  return {
    campaign_id: CAMPAIGN_ID,
    last_statement_at: "2026-11-15T09:00:00.000Z",
    matched_incoming_total: 55_000_000,
    disbursable_total: 65_000_000,
    disbursed_total: 30_000_000,
    refunded_total: 0,
    evidence_count: 8,
    unexplained_inbound_count: 0,
    unexplained_out_count: 0,
    has_impact_report: false,
    impact_report_published_at: null,
    milestone_rollups: [
      {
        milestone_id: "m-1",
        title: "San nền & làm móng",
        target_amount: 30_000_000,
        sort_order: 1,
        disbursed_total: 30_000_000,
        disbursement_count: 2,
        evidence_count: 5,
      },
      {
        milestone_id: "m-2",
        title: "Dựng khung và lợp mái",
        target_amount: 60_000_000,
        sort_order: 2,
        disbursed_total: 0,
        disbursement_count: 0,
        evidence_count: 0,
      },
    ],
    ...overrides,
  }
}

function makeMilestones(): Milestone[] {
  return [
    {
      id: "m-3",
      campaign_id: CAMPAIGN_ID,
      title: "Bàn ghế & thiết bị học tập",
      description: "Hoàn thiện nội thất cho 2 lớp học.",
      target_amount: 100_000_000,
      unlock_note: "Khởi công lắp đặt bàn ghế.",
      sort_order: 3,
    },
    {
      id: "m-1",
      campaign_id: CAMPAIGN_ID,
      title: "San nền & làm móng",
      description: "Đổ móng bê tông chống lún.",
      target_amount: 30_000_000,
      unlock_note: "Đã ký hợp đồng thi công nền móng.",
      sort_order: 1,
    },
    {
      id: "m-2",
      campaign_id: CAMPAIGN_ID,
      title: "Dựng khung và lợp mái",
      description: "Khung thép và mái tôn cách nhiệt.",
      target_amount: 60_000_000,
      unlock_note: "Đã mua vật tư mái tôn.",
      sort_order: 2,
    },
  ]
}

function makeUpdate(overrides: Partial<ViewerCampaignUpdate> = {}): ViewerCampaignUpdate {
  return {
    id: "upd-1",
    campaign_id: CAMPAIGN_ID,
    title: "Khởi công san nền điểm trường",
    body: "Đội thi công đã vận chuyển vật liệu lên bản.",
    visibility: "public",
    published_at: "2026-11-10T08:00:00.000Z",
    created_at: "2026-11-10T07:00:00.000Z",
    locked: false,
    ...overrides,
  }
}

const ORGANIZER: PublicOrganizer = {
  display_name: "Quỹ Ánh Sáng Vùng Cao",
  kind: "organization",
  verification_status: "verified",
  handle: "anh-sang-vung-cao",
}

describe("isValidCampaignSlug & isVndAsset", () => {
  it("validates slugs strictly against SLUG_PATTERN and max length", () => {
    expect(isValidCampaignSlug("xay-truong-ban-may")).toBe(true)
    expect(isValidCampaignSlug("a")).toBe(true)
    expect(isValidCampaignSlug("a".repeat(CAMPAIGN_SLUG_MAX_LENGTH))).toBe(true)
    expect(isValidCampaignSlug("a".repeat(CAMPAIGN_SLUG_MAX_LENGTH + 1))).toBe(false)
    expect(isValidCampaignSlug("")).toBe(false)
    expect(isValidCampaignSlug("Upper-Case")).toBe(false)
    expect(isValidCampaignSlug("../admin")).toBe(false)
    expect(isValidCampaignSlug("slug--double")).toBe(false)
    expect(isValidCampaignSlug("slug with space")).toBe(false)
  })

  it("matches only VND currency codes", () => {
    expect(isVndAsset("VND")).toBe(true)
    expect(isVndAsset(" vnd ")).toBe(true)
    expect(isVndAsset("USD")).toBe(false)
    expect(isVndAsset("USDT")).toBe(false)
    expect(isVndAsset(null)).toBe(false)
  })
})

describe("parseUpdatesHubFilters & campaignUpdatesHref", () => {
  it("parses allowlisted visibility and bounded positive integer page", () => {
    expect(parseUpdatesHubFilters({})).toEqual({ visibility: "all", page: 1 })
    expect(parseUpdatesHubFilters({ visibility: "public", page: "2" })).toEqual({ visibility: "public", page: 2 })
    expect(parseUpdatesHubFilters({ visibility: "SUPPORTERS", page: ["3", "9"] })).toEqual({
      visibility: "supporters",
      page: 3,
    })
    expect(parseUpdatesHubFilters({ visibility: "backers", page: "0" })).toEqual({ visibility: "all", page: 1 })
    expect(parseUpdatesHubFilters({ visibility: "private", page: "-5" })).toEqual({ visibility: "all", page: 1 })
    expect(parseUpdatesHubFilters({ visibility: "all", page: "abc" })).toEqual({ visibility: "all", page: 1 })
    expect(parseUpdatesHubFilters({ page: "999999999" })).toEqual({ visibility: "all", page: 10_000 })
  })

  it("builds clean canonical hrefs omitting defaults for 'Tất cả' reset", () => {
    expect(campaignUpdatesHref(SLUG)).toBe(`/chien-dich/${SLUG}/cap-nhat`)
    expect(campaignUpdatesHref(SLUG, { visibility: "all", page: 1 })).toBe(`/chien-dich/${SLUG}/cap-nhat`)
    expect(campaignUpdatesHref(SLUG, { visibility: "public", page: 1 })).toBe(
      `/chien-dich/${SLUG}/cap-nhat?visibility=public`
    )
    expect(campaignUpdatesHref(SLUG, { visibility: "supporters", page: 2 })).toBe(
      `/chien-dich/${SLUG}/cap-nhat?visibility=supporters&page=2`
    )
    expect(campaignUpdatesHref(SLUG, { visibility: "all", page: 3 })).toBe(`/chien-dich/${SLUG}/cap-nhat?page=3`)
    expect(campaignUpdateHubPermalinkPath(SLUG, "u-42")).toBe(`/chien-dich/${SLUG}/cap-nhat#cap-nhat-u-42`)
  })
})

describe("normalizePublishedUpdates, filterUpdatesByVisibility & paginateUpdates", () => {
  it("strips drafts, redacts locked bodies defensively, deduplicates, and sorts newest first", () => {
    const rows = normalizePublishedUpdates([
      makeUpdate({ id: "draft-1", published_at: null }),
      makeUpdate({ id: "old", published_at: "2026-10-01T00:00:00.000Z" }),
      makeUpdate({
        id: "locked-leak",
        visibility: "backers",
        locked: true,
        body: "LEAKED_SECRET_BODY",
        published_at: "2026-11-20T00:00:00.000Z",
      }),
      makeUpdate({ id: "old", published_at: "2026-10-01T00:00:00.000Z" }),
      makeUpdate({ id: "mid", published_at: "2026-11-10T00:00:00.000Z" }),
    ])

    expect(rows.map((r) => r.id)).toEqual(["locked-leak", "mid", "old"])
    expect(rows[0].locked).toBe(true)
    expect(rows[0].body).toBeNull()
  })

  it("filters public vs supporters cleanly", () => {
    const items = [
      makeUpdate({ id: "p1", visibility: "public" }),
      makeUpdate({ id: "s1", visibility: "backers", locked: true, body: null }),
    ]
    expect(filterUpdatesByVisibility(items, "all").map((u) => u.id)).toEqual(["p1", "s1"])
    expect(filterUpdatesByVisibility(items, "public").map((u) => u.id)).toEqual(["p1"])
    expect(filterUpdatesByVisibility(items, "supporters").map((u) => u.id)).toEqual(["s1"])
  })

  it("computes pagination bounds and isOutOfRange guard accurately", () => {
    const items = Array.from({ length: UPDATES_PAGE_SIZE + 3 }, (_, i) => makeUpdate({ id: `u-${i + 1}` }))

    const p1 = paginateUpdates(items, 1)
    expect(p1.rows).toHaveLength(UPDATES_PAGE_SIZE)
    expect(p1.totalPages).toBe(2)
    expect(p1.rangeStart).toBe(1)
    expect(p1.rangeEnd).toBe(UPDATES_PAGE_SIZE)
    expect(p1.isOutOfRange).toBe(false)
    expect(p1.hasPrev).toBe(false)
    expect(p1.hasNext).toBe(true)
    expect(p1.showPaginationNav).toBe(true)

    const p2 = paginateUpdates(items, 2)
    expect(p2.rows).toHaveLength(3)
    expect(p2.rangeStart).toBe(UPDATES_PAGE_SIZE + 1)
    expect(p2.rangeEnd).toBe(UPDATES_PAGE_SIZE + 3)
    expect(p2.isOutOfRange).toBe(false)
    expect(p2.hasPrev).toBe(true)
    expect(p2.hasNext).toBe(false)
    expect(p2.showPaginationNav).toBe(true)

    const p3 = paginateUpdates(items, 3)
    expect(p3.rows).toHaveLength(0)
    expect(p3.isOutOfRange).toBe(true)
    expect(p3.hasPrev).toBe(false)
    expect(p3.hasNext).toBe(false)
    expect(p3.showPaginationNav).toBe(false)

    const empty = paginateUpdates([], 2)
    expect(empty.isOutOfRange).toBe(false)
    expect(empty.showPaginationNav).toBe(false)
  })
})

describe("buildCampaignUpdatesHubModel", () => {
  const NOW = new Date("2026-11-20T00:00:00.000Z")

  it("computes honest VND milestone progress, execution states, and unlock note gating", () => {
    // paid = 65M, other_in = 5M => raised = 60M
    const model = buildCampaignUpdatesHubModel({
      campaign: makeCampaign(),
      organizer: ORGANIZER,
      milestones: makeMilestones(),
      updates: [
        makeUpdate({ id: "u-pub", visibility: "public", published_at: "2026-11-15T00:00:00.000Z" }),
        makeUpdate({
          id: "u-sup",
          visibility: "backers",
          locked: true,
          body: null,
          published_at: "2026-11-12T00:00:00.000Z",
        }),
      ],
      totals: makeTotals(),
      transparency: makeTransparency(),
      filters: { visibility: "all", page: 1 },
      signedIn: false,
      now: NOW,
    })

    expect(model.money.status).toBe("available")
    expect(model.money.showMoneyProgress).toBe(true)
    expect(model.money.raisedVnd).toBe(60_000_000)
    expect(model.money.goalProgressPercent).toBe(60)
    expect(model.money.disbursedVnd).toBe(30_000_000)
    expect(model.money.supportersCount).toBe(142)
    expect(model.money.evidenceCount).toBe(8)

    expect(model.milestones.map((m) => m.id)).toEqual(["m-1", "m-2", "m-3"])
    // m-1: 30M target, reached + 2 disbursements -> "disbursed"
    expect(model.milestones[0]).toMatchObject({
      executionState: "disbursed",
      reached: true,
      fundingPercent: 100,
      remainingToUnlockVnd: 0,
      unlockNote: "Đã ký hợp đồng thi công nền móng.",
      disbursedVnd: 30_000_000,
      disbursementCount: 2,
      evidenceCount: 5,
      disbursedTargetPercent: 100,
    })
    // m-2: 60M target, reached (60M === 60M), 0 disbursements -> "reached"
    expect(model.milestones[1]).toMatchObject({
      executionState: "reached",
      reached: true,
      fundingPercent: 100,
      remainingToUnlockVnd: 0,
      unlockNote: "Đã mua vật tư mái tôn.",
    })
    // m-3: 100M target, 60% funded -> "in_progress", unlockNote withheld until reached
    expect(model.milestones[2]).toMatchObject({
      executionState: "in_progress",
      reached: false,
      fundingPercent: 60,
      remainingToUnlockVnd: 40_000_000,
      unlockNote: null,
    })

    expect(model.roadmapSummary.reachedCount).toBe(2)
    expect(model.roadmapSummary.disbursedMilestonesCount).toBe(1)
    expect(model.roadmapSummary.nextMilestone?.id).toBe("m-3")

    expect(model.counts).toMatchObject({
      totalAll: 2,
      totalPublic: 1,
      totalSupporters: 1,
      lockedCount: 1,
    })
    expect(model.publicUpdatesForJsonLd.map((u) => u.id)).toEqual(["u-pub"])
    expect(model.links.reportPath).toBe(`/chien-dich/${SLUG}/bao-cao`)
    expect(model.links.statementPath).toBe(`/chien-dich/${SLUG}/sao-ke`)
    expect(model.links.supportPath).toBe(`/chien-dich/${SLUG}#ung-ho`)
  })

  it("strictly masks monetary progress and disables statement/report links on pre-launch approved campaigns", () => {
    const model = buildCampaignUpdatesHubModel({
      campaign: makeCampaign({
        status: "approved",
        prelaunch_public: true,
        starts_at: "2026-12-15T00:00:00.000Z",
      }),
      organizer: ORGANIZER,
      milestones: makeMilestones(),
      updates: [makeUpdate()],
      totals: makeTotals({ paid_amount: 50_000_000, disbursed_amount: 10_000_000 }),
      transparency: makeTransparency(),
      filters: { visibility: "all", page: 1 },
      signedIn: false,
      now: NOW,
    })

    expect(model.isPrelaunch).toBe(true)
    expect(model.isPublicLiveOrEnded).toBe(false)
    expect(model.money.status).toBe("prelaunch")
    expect(model.money.showMoneyProgress).toBe(false)
    expect(model.money.raisedVnd).toBeNull()
    expect(model.money.disbursedVnd).toBeNull()
    expect(model.money.goalProgressPercent).toBeNull()
    expect(model.money.supportersCount).toBeNull()
    expect(
      model.milestones.every((m) => m.executionState === "prelaunch" && !m.reached && m.fundingPercent === null)
    ).toBe(true)
    expect(model.milestones.every((m) => m.unlockNote === null && m.disbursedVnd === null)).toBe(true)
    expect(model.roadmapSummary.reachedCount).toBeNull()
    expect(model.links.statementPath).toBeNull()
    expect(model.links.reportPath).toBeNull()
    expect(model.links.supportPath).toBeNull()
  })

  it("hides money progress cleanly when money totals are unavailable instead of fabricating 0 ₫", () => {
    const model = buildCampaignUpdatesHubModel({
      campaign: makeCampaign(),
      organizer: ORGANIZER,
      milestones: makeMilestones(),
      updates: [],
      totals: null,
      transparency: null,
      filters: { visibility: "all", page: 1 },
      signedIn: false,
      now: NOW,
    })

    expect(model.money.status).toBe("unavailable")
    expect(model.money.showMoneyProgress).toBe(false)
    expect(model.money.raisedVnd).toBeNull()
    expect(model.milestones.every((m) => m.executionState === "unavailable" && m.fundingPercent === null)).toBe(true)
  })

  it("handles non-VND currency honestly without mixing currencies or labeling as VND", () => {
    const model = buildCampaignUpdatesHubModel({
      campaign: makeCampaign(),
      organizer: ORGANIZER,
      milestones: makeMilestones(),
      updates: [],
      totals: makeTotals({ asset: "USD" }),
      transparency: makeTransparency(),
      filters: { visibility: "all", page: 1 },
      signedIn: false,
      now: NOW,
    })

    expect(model.money.status).toBe("non_vnd")
    expect(model.money.isVnd).toBe(false)
    expect(model.money.asset).toBe("USD")
    expect(model.money.showMoneyProgress).toBe(false)
    expect(model.money.raisedVnd).toBeNull()
    expect(model.milestones.every((m) => !m.isVnd && m.asset === "USD" && m.fundingPercent === null)).toBe(true)
  })

  it("uses pledged_amount and pledge supportPath for back campaigns", () => {
    const model = buildCampaignUpdatesHubModel({
      campaign: makeCampaign({ type: "back" }),
      organizer: ORGANIZER,
      milestones: makeMilestones(),
      updates: [],
      totals: makeTotals({ type: "back", pledged_amount: 45_000_000, paid_amount: 0, backers_count: 28 }),
      transparency: null,
      filters: { visibility: "all", page: 1 },
      signedIn: false,
      now: NOW,
    })

    expect(model.money.raisedVnd).toBe(45_000_000)
    expect(model.money.supportersCount).toBe(28)
    expect(model.links.supportPath).toBe(`/chien-dich/${SLUG}/dong-hanh`)
  })
})

describe("SEO metadata & Schema.org JSON-LD", () => {
  it("returns generic noindex metadata for missing/invalid campaigns without leaking slug", () => {
    expect(buildUpdatesHubMetadata(null)).toEqual({
      title: "Không tìm thấy",
      robots: { index: false, follow: false },
    })
  })

  it("builds canonical metadata, dedicated /cap-nhat/opengraph-image, and Twitter card strictly from public campaign info (Give v110D, DOS/Give#1494)", () => {
    const meta = buildUpdatesHubMetadata(makeCampaign())
    expect(meta.title).toBe("Hành trình & Cập nhật: Xây trường Bản Mây")
    expect(meta.alternates?.canonical).toBe(`/chien-dich/${SLUG}/cap-nhat`)
    expect(meta.alternates?.types).toEqual({
      "application/rss+xml": [
        {
          url: `/chien-dich/${SLUG}/cap-nhat/feed.xml`,
          title: "Cập nhật: Xây trường Bản Mây · Give.vn",
        },
      ],
      "application/feed+json": [
        {
          url: `/chien-dich/${SLUG}/cap-nhat/feed.json`,
          title: "Cập nhật: Xây trường Bản Mây · Give.vn",
        },
      ],
    })
    expect(meta.openGraph).toMatchObject({
      title: "Hành trình & Cập nhật: Xây trường Bản Mây · Give",
      description: meta.description,
      url: `/chien-dich/${SLUG}/cap-nhat`,
      images: [
        {
          url: `/chien-dich/${SLUG}/cap-nhat/opengraph-image`,
          width: 1200,
          height: 630,
          alt: "Xây trường Bản Mây",
        },
      ],
    })
    expect(meta.twitter).toMatchObject({
      card: "summary_large_image",
      title: "Hành trình & Cập nhật: Xây trường Bản Mây · Give",
      description: meta.description,
      images: [`/chien-dich/${SLUG}/cap-nhat/opengraph-image`],
    })
  })

  it("emits BreadcrumbList and CollectionPage JSON-LD via safeJsonLd with zero supporter-only leakage", () => {
    const campaign = makeCampaign({ title: "Xây trường </script><script>alert(1)</script>" })
    const breadcrumb = buildUpdatesHubBreadcrumbJsonLd({ origin: "https://give.vn/", campaign })
    expect(breadcrumb["@type"]).toBe("BreadcrumbList")
    expect(breadcrumb.itemListElement.at(-1)).toEqual({
      "@type": "ListItem",
      position: 6,
      name: "Hành trình & Cập nhật",
      item: `https://give.vn/chien-dich/${SLUG}/cap-nhat`,
    })

    const updates: ViewerCampaignUpdate[] = [
      makeUpdate({
        id: "pub-1",
        title: "Cập nhật công khai 1",
        body: "Công khai",
        visibility: "public",
        locked: false,
      }),
      makeUpdate({
        id: "sup-unlocked",
        title: "SECRET_SUPPORTER_TITLE",
        body: "SECRET_SUPPORTER_BODY",
        visibility: "backers",
        locked: false,
      }),
      makeUpdate({
        id: "sup-locked",
        title: "LOCKED_SUPPORTER_TITLE",
        body: null,
        visibility: "backers",
        locked: true,
      }),
      ...Array.from({ length: MAX_JSONLD_UPDATES + 5 }, (_, i) =>
        makeUpdate({ id: `extra-${i}`, title: `Extra ${i}`, visibility: "public", locked: false })
      ),
    ]

    const collection = buildUpdatesHubCollectionJsonLd({
      origin: "https://give.vn",
      campaign,
      updates,
    })

    expect(collection["@type"]).toBe("CollectionPage")
    expect(collection.url).toBe(`https://give.vn/chien-dich/${SLUG}/cap-nhat`)
    expect(collection.mainEntity.numberOfItems).toBe(MAX_JSONLD_UPDATES)

    const serialized = safeJsonLd(collection)
    expect(serialized).not.toContain("</script>")
    expect(serialized).not.toContain("SECRET_SUPPORTER_TITLE")
    expect(serialized).not.toContain("SECRET_SUPPORTER_BODY")
    expect(serialized).not.toContain("LOCKED_SUPPORTER_TITLE")
    expect(serialized).toContain("Cập nhật công khai 1")
  })
})
