import { beforeEach, describe, expect, it, vi } from "vitest"

import type { CampaignStatus, PublicOrganizer } from "@/lib/campaigns"
import type { MoneyTotals } from "@/lib/statement"
import { fakeDb, op, type Call, type Handler } from "@/test/fake-db"

const state = vi.hoisted(() => ({
  dbAsArgs: [] as unknown[][],
  serviceCalled: 0,
  anonHandler: (() => undefined) as Handler,
  anonCalls: [] as Call[],
}))

vi.mock("@/lib/supabase", () => ({
  dbAs: (...args: unknown[]) => {
    state.dbAsArgs.push(args)
    return fakeDb((call) => state.anonHandler(call), state.anonCalls)
  },
  dbService: () => {
    state.serviceCalled += 1
    throw new Error("dbService must NEVER be called by related-campaigns")
  },
}))

const {
  RELATED_CAMPAIGNS_LIMIT,
  isEndedCampaignStatus,
  isOpenLiveCandidate,
  loadRelatedLiveCampaigns,
  parsePreviewQueryParam,
  selectRelatedLiveCampaigns,
  shouldShowRelatedCampaigns,
} = await import("./related-campaigns")

import type { RelatedCandidateRow } from "./related-campaigns"

const NOW = new Date("2026-12-08T00:00:00.000Z")

function candidate(overrides: Partial<RelatedCandidateRow> & { id: string; slug: string }): RelatedCandidateRow {
  return {
    type: "give",
    category_id: "cat-edu",
    title: `Chiến dịch ${overrides.slug}`,
    goal_amount: 100_000_000,
    starts_at: null,
    ends_at: "2099-12-31T00:00:00.000Z",
    status: "live",
    prelaunch_public: false,
    display_options: { progress_bar: true, backers_count: true, time_remaining: true },
    approved_at: "2026-12-01T00:00:00.000Z",
    created_at: "2026-11-25T00:00:00.000Z",
    cover: null,
    ...overrides,
  }
}

function totalsRow(id: string, overrides: Partial<MoneyTotals> = {}): MoneyTotals {
  return {
    campaign_id: id,
    type: "give",
    asset: "VND",
    goal_amount: 100_000_000,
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

beforeEach(() => {
  state.dbAsArgs.length = 0
  state.serviceCalled = 0
  state.anonCalls.length = 0
  state.anonHandler = () => undefined
})

describe("shouldShowRelatedCampaigns & helpers (DOS/Give#394)", () => {
  it.each(["live", "settling", "succeeded", "failed", "closed"] as const)(
    "allows related campaigns on public non-preview %s campaigns",
    (status) => {
      expect(shouldShowRelatedCampaigns({ status, prelaunch_public: false, starts_at: null }, false, NOW)).toBe(true)
    }
  )

  it("allows related campaigns on active public pre-launch teasers", () => {
    expect(
      shouldShowRelatedCampaigns(
        { status: "approved", prelaunch_public: true, starts_at: "2026-12-20T00:00:00.000Z" },
        false,
        NOW
      )
    ).toBe(true)
  })

  it.each(["draft", "in_review", "changes_requested", "approved", "suspended", "cancelled"] as const)(
    "suppresses related campaigns on non-public or halted %s campaigns",
    (status) => {
      expect(shouldShowRelatedCampaigns({ status, prelaunch_public: false, starts_at: null }, false, NOW)).toBe(false)
    }
  )

  it("always suppresses in preview mode or when payments_stopped_at is set", () => {
    expect(shouldShowRelatedCampaigns({ status: "live" }, true, NOW)).toBe(false)
    expect(shouldShowRelatedCampaigns({ status: "succeeded" }, true, NOW)).toBe(false)
    expect(
      shouldShowRelatedCampaigns({ status: "succeeded", payments_stopped_at: "2026-12-01T00:00:00.000Z" }, false, NOW)
    ).toBe(false)
  })

  it("recognizes ended campaign statuses and ?preview=1 / ?preview=true query params", () => {
    expect(isEndedCampaignStatus("succeeded")).toBe(true)
    expect(isEndedCampaignStatus("closed")).toBe(true)
    expect(isEndedCampaignStatus("failed")).toBe(true)
    expect(isEndedCampaignStatus("settling")).toBe(true)
    expect(isEndedCampaignStatus("live")).toBe(false)
    expect(isEndedCampaignStatus("approved")).toBe(false)

    expect(parsePreviewQueryParam({ preview: "1" })).toBe(true)
    expect(parsePreviewQueryParam({ preview: "true" })).toBe(true)
    expect(parsePreviewQueryParam({ preview: ["TRUE"] })).toBe(true)
    expect(parsePreviewQueryParam({ preview: "0" })).toBe(false)
    expect(parsePreviewQueryParam({})).toBe(false)
  })

  it("checks open live time window strictly (future starts_at, past ends_at, invalid dates)", () => {
    expect(isOpenLiveCandidate({ status: "live", starts_at: null, ends_at: null }, NOW)).toBe(true)
    expect(
      isOpenLiveCandidate(
        { status: "live", starts_at: "2026-12-01T00:00:00.000Z", ends_at: "2026-12-10T00:00:00.000Z" },
        NOW
      )
    ).toBe(true)
    expect(isOpenLiveCandidate({ status: "live", starts_at: "2026-12-09T00:00:00.000Z", ends_at: null }, NOW)).toBe(
      false
    )
    expect(isOpenLiveCandidate({ status: "live", starts_at: null, ends_at: "2026-12-08T00:00:00.000Z" }, NOW)).toBe(
      false
    )
    expect(isOpenLiveCandidate({ status: "live", starts_at: "not-a-date", ends_at: null }, NOW)).toBe(false)
    expect(isOpenLiveCandidate({ status: "live", starts_at: null, ends_at: "not-a-date" }, NOW)).toBe(false)
  })
})

describe("selectRelatedLiveCampaigns", () => {
  const current = {
    id: "cur-1",
    slug: "current-campaign",
    type: "give" as const,
    categoryId: "cat-edu",
  }

  it("strictly includes open status='live' only and excludes current, non-live, expired, future-start, and stopped-payment campaigns", () => {
    const nonLiveStatuses: CampaignStatus[] = [
      "draft",
      "in_review",
      "changes_requested",
      "approved",
      "settling",
      "succeeded",
      "failed",
      "closed",
      "suspended",
      "cancelled",
    ]
    const rows = [
      candidate({ id: current.id, slug: "other-slug", status: "live" }),
      candidate({ id: "other-id", slug: current.slug, status: "live" }),
      ...nonLiveStatuses.map((status, idx) =>
        candidate({
          id: `non-live-${idx}`,
          slug: `non-live-${status}`,
          status,
          prelaunch_public: status === "approved",
          starts_at: status === "approved" ? "2099-01-01T00:00:00.000Z" : null,
        })
      ),
      candidate({ id: "expired-live", slug: "expired-live", ends_at: "2026-12-01T00:00:00.000Z" }),
      candidate({ id: "future-live", slug: "future-live", starts_at: "2026-12-20T00:00:00.000Z" }),
      candidate({ id: "invalid-date-live", slug: "invalid-date-live", ends_at: "invalid" }),
      candidate({ id: "stopped-live", slug: "stopped-live" }),
      candidate({ id: "live-ok", slug: "live-ok", status: "live" }),
    ]
    const totals = new Map<string, MoneyTotals>([
      ["stopped-live", totalsRow("stopped-live", { payments_stopped_at: "2026-12-07T00:00:00.000Z" })],
    ])

    const selected = selectRelatedLiveCampaigns(rows, current, totals, new Map(), RELATED_CAMPAIGNS_LIMIT, NOW)
    expect(selected.map((item) => item.campaign.id)).toEqual(["live-ok"])
  })

  it("ranks same-category+same-type -> same-category -> same-type -> other live, deduplicating and capping at 3", () => {
    const rows = [
      candidate({ id: "c-other", slug: "other", type: "back", category_id: "cat-art" }),
      candidate({ id: "c-same-type", slug: "same-type", type: "give", category_id: "cat-health" }),
      candidate({ id: "c-same-cat-other-type", slug: "same-cat-back", type: "back", category_id: "cat-edu" }),
      candidate({ id: "c-best", slug: "best", type: "give", category_id: "cat-edu" }),
      // Duplicate id & duplicate slug should never appear twice.
      candidate({ id: "c-best", slug: "best", type: "give", category_id: "cat-edu" }),
      candidate({ id: "c-z-dup-slug", slug: "same-cat-back", type: "back", category_id: "cat-edu" }),
    ]

    const selected = selectRelatedLiveCampaigns(rows, current, new Map(), new Map(), RELATED_CAMPAIGNS_LIMIT, NOW)
    expect(selected.map((item) => item.campaign.id)).toEqual(["c-best", "c-same-cat-other-type", "c-same-type"])
  })

  it("orders within the same relevance tier by closest to goal (under-goal first), then newest, then deterministic id", () => {
    const rows = [
      candidate({
        id: "c-reached",
        slug: "reached",
        goal_amount: 100_000_000,
        approved_at: "2026-12-07T00:00:00.000Z",
      }),
      candidate({
        id: "c-near-80",
        slug: "near-80",
        goal_amount: 100_000_000,
        approved_at: "2026-12-01T00:00:00.000Z",
      }),
      candidate({
        id: "c-near-50-newer",
        slug: "near-50-newer",
        goal_amount: 100_000_000,
        approved_at: "2026-12-06T00:00:00.000Z",
      }),
      candidate({
        id: "c-near-50-older",
        slug: "near-50-older",
        goal_amount: 100_000_000,
        approved_at: "2026-12-02T00:00:00.000Z",
      }),
    ]
    const totals = new Map<string, MoneyTotals>([
      ["c-reached", totalsRow("c-reached", { paid_amount: 120_000_000, supporters_count: 40 })],
      // Honest raised math excludes other_in_amount (90M - 10M = 80M -> 80%).
      [
        "c-near-80",
        totalsRow("c-near-80", { paid_amount: 90_000_000, other_in_amount: 10_000_000, supporters_count: 15 }),
      ],
      ["c-near-50-newer", totalsRow("c-near-50-newer", { paid_amount: 50_000_000, supporters_count: 9 })],
      ["c-near-50-older", totalsRow("c-near-50-older", { paid_amount: 50_000_000, supporters_count: 8 })],
    ])
    const organizers = new Map<string, PublicOrganizer>([
      [
        "c-near-80",
        { display_name: "Quỹ Ánh Sáng", kind: "organization", verification_status: "verified", handle: "anh-sang" },
      ],
    ])

    const selected = selectRelatedLiveCampaigns(rows, current, totals, organizers, 4, NOW)
    expect(selected.map((item) => item.campaign.id)).toEqual([
      "c-near-80",
      "c-near-50-newer",
      "c-near-50-older",
      "c-reached",
    ])
    expect(selected[0]).toMatchObject({
      raised: 80_000_000,
      people: 15,
      campaign: {
        organizer: { display_name: "Quỹ Ánh Sáng", verification_status: "verified", handle: "anh-sang" },
      },
    })
  })

  it("handles string bigint goal_amount, zero/negative goals, invalid recency dates, and non-positive/NaN limits safely", () => {
    const rows = [
      candidate({
        id: "c-string-goal",
        slug: "string-goal",
        goal_amount: "100000000" as unknown as number,
        approved_at: "invalid-date",
        created_at: "invalid-date",
      }),
      candidate({
        id: "c-zero-goal",
        slug: "zero-goal",
        goal_amount: 0,
        approved_at: "2026-12-06T00:00:00.000Z",
      }),
      candidate({
        id: "c-neg-goal",
        slug: "neg-goal",
        goal_amount: -50_000,
        approved_at: "2026-12-05T00:00:00.000Z",
      }),
    ]
    const totals = new Map<string, MoneyTotals>([
      ["c-string-goal", totalsRow("c-string-goal", { paid_amount: 75_000_000, supporters_count: 7 })],
      ["c-zero-goal", totalsRow("c-zero-goal", { paid_amount: 10_000_000, supporters_count: 2 })],
    ])

    const selected = selectRelatedLiveCampaigns(rows, current, totals, new Map(), 3, NOW)
    expect(selected.map((i) => i.campaign.id)).toEqual(["c-string-goal", "c-zero-goal", "c-neg-goal"])
    expect(selected[0].campaign.goal_amount).toBe(100_000_000)
    expect(selected[2].campaign.goal_amount).toBe(0)

    expect(selectRelatedLiveCampaigns(rows, current, totals, new Map(), 0, NOW)).toEqual([])
    expect(selectRelatedLiveCampaigns(rows, current, totals, new Map(), -2, NOW)).toEqual([])
    expect(selectRelatedLiveCampaigns(rows, current, totals, new Map(), Number.NaN, NOW)).toEqual([])
  })

  it("uses pledged_amount and backers_count for back campaigns and falls back to deterministic id on equal timestamps", () => {
    const rows = [
      candidate({ id: "b-2", slug: "b-2", type: "back", category_id: null, approved_at: "2026-12-05T00:00:00.000Z" }),
      candidate({ id: "b-1", slug: "b-1", type: "back", category_id: null, approved_at: "2026-12-05T00:00:00.000Z" }),
    ]
    const totals = new Map<string, MoneyTotals>([
      ["b-1", totalsRow("b-1", { type: "back", pledged_amount: 25_000_000, backers_count: 12 })],
      ["b-2", totalsRow("b-2", { type: "back", pledged_amount: 25_000_000, backers_count: 10 })],
    ])

    const selected = selectRelatedLiveCampaigns(
      rows,
      { id: "cur", slug: "cur", type: "back", categoryId: null },
      totals,
      new Map(),
      3,
      NOW
    )
    expect(selected.map((i) => i.campaign.id)).toEqual(["b-1", "b-2"])
    expect(selected[0].raised).toBe(25_000_000)
    expect(selected[0].people).toBe(12)
  })
})

describe("loadRelatedLiveCampaigns (anonymous dbAs(), backfill, fail-open)", () => {
  const current = {
    id: "cur-1",
    slug: "xay-truong-ban-may",
    type: "give" as const,
    categoryId: "cat-edu",
  }

  it("uses strictly anonymous dbAs() (zero args, never dbService()), queries disjoint Stage 2 buckets, and backfills deterministically", async () => {
    state.anonHandler = (call) => {
      if (call.target === "rpc:discover_campaigns") {
        const args = op(call, "args")?.[0] as { p_type: string | null; p_category_id: string | null }
        if (args.p_category_id === "cat-edu" && args.p_type === "give") {
          return { data: [{ campaign_id: "cur-1" }, { campaign_id: "live-1" }] }
        }
        if (args.p_category_id === "cat-edu" && args.p_type === "back") {
          return { data: [] }
        }
        if (args.p_category_id === null && args.p_type === "give") {
          return { data: [{ campaign_id: "live-2" }] }
        }
        if (args.p_category_id === null && args.p_type === null) {
          return { data: [{ campaign_id: "live-3" }, { campaign_id: "prelaunch-leak" }] }
        }
        return { data: [] }
      }
      if (call.target === "campaigns") {
        return {
          data: [
            candidate({ id: "live-3", slug: "live-3", type: "back", category_id: "cat-art" }),
            candidate({ id: "live-2", slug: "live-2", type: "give", category_id: "cat-health" }),
            candidate({ id: "live-1", slug: "live-1", type: "give", category_id: "cat-edu" }),
            // Defense-in-depth: even if DB returned an approved pre-launch row, it must be stripped.
            candidate({
              id: "prelaunch-leak",
              slug: "prelaunch-leak",
              status: "approved",
              prelaunch_public: true,
              starts_at: "2099-01-01T00:00:00.000Z",
            }),
          ],
        }
      }
      if (call.target === "public_campaigns") {
        return {
          data: [
            { ...totalsRow("live-1", { paid_amount: 40_000_000, supporters_count: 10 }), id: "live-1" },
            { ...totalsRow("live-2", { paid_amount: 70_000_000, supporters_count: 20 }), id: "live-2" },
            { ...totalsRow("live-3", { type: "back", pledged_amount: 90_000_000, backers_count: 30 }), id: "live-3" },
          ],
        }
      }
      if (call.target === "rpc:public_campaign_organizers") {
        return {
          data: [
            {
              campaign_id: "live-1",
              display_name: "Quỹ Bản Mây",
              kind: "organization",
              verification_status: "verified",
              handle: "quy-ban-may",
            },
          ],
        }
      }
      return undefined
    }

    const items = await loadRelatedLiveCampaigns(current, RELATED_CAMPAIGNS_LIMIT, NOW)

    // Strictly anonymous dbAs() with zero arguments, never dbService().
    expect(state.dbAsArgs).toEqual([[]])
    expect(state.serviceCalled).toBe(0)

    // Every discover_campaigns call must explicitly request p_status: "live" and p_sort: "near_goal",
    // and Stage 2 same-category bucket queries disjoint otherType ("back").
    const discoverCalls = state.anonCalls.filter((c) => c.target === "rpc:discover_campaigns")
    expect(discoverCalls).toHaveLength(4)
    expect(discoverCalls.map((c) => op(c, "args")?.[0])).toEqual([
      { p_status: "live", p_type: "give", p_category_id: "cat-edu", p_search: null, p_sort: "near_goal", p_limit: 6 },
      { p_status: "live", p_type: "back", p_category_id: "cat-edu", p_search: null, p_sort: "near_goal", p_limit: 6 },
      { p_status: "live", p_type: "give", p_category_id: null, p_search: null, p_sort: "near_goal", p_limit: 6 },
      { p_status: "live", p_type: null, p_category_id: null, p_search: null, p_sort: "near_goal", p_limit: 6 },
    ])

    // campaigns table read selects explicit non-PII columns and filters eq("status", "live").
    const campaignsRead = state.anonCalls.find((c) => c.target === "campaigns")
    const cols = String(op(campaignsRead, "select")?.[0])
    expect(cols).not.toMatch(/\*|organizer_id|review_note|story|summary/)
    expect(op(campaignsRead, "eq")).toEqual(["status", "live"])

    // Ranked: same category (live-1) -> same type (live-2) -> backfill (live-3); prelaunch-leak stripped.
    expect(items.map((item) => item.campaign.id)).toEqual(["live-1", "live-2", "live-3"])
    expect(items[0].campaign.organizer?.display_name).toBe("Quỹ Bản Mây")
    expect(items[0].raised).toBe(40_000_000)
    expect(items[0].people).toBe(10)
    expect(items[2].raised).toBe(90_000_000)
    expect(items[2].people).toBe(30)
  })

  it("queries only same-type and any-live buckets when current.categoryId is null", async () => {
    state.anonHandler = (call) => {
      if (call.target === "rpc:discover_campaigns") {
        return { data: [{ campaign_id: "live-1" }] }
      }
      if (call.target === "campaigns") {
        return { data: [candidate({ id: "live-1", slug: "live-1", category_id: null })] }
      }
      if (call.target === "public_campaigns") return { data: [] }
      if (call.target === "rpc:public_campaign_organizers") return { data: [] }
      return undefined
    }

    const items = await loadRelatedLiveCampaigns({ ...current, categoryId: null }, 3, NOW)
    expect(items).toHaveLength(1)
    const discoverCalls = state.anonCalls.filter((c) => c.target === "rpc:discover_campaigns")
    expect(discoverCalls.map((c) => op(c, "args")?.[0])).toEqual([
      { p_status: "live", p_type: "give", p_category_id: null, p_search: null, p_sort: "near_goal", p_limit: 6 },
      { p_status: "live", p_type: null, p_category_id: null, p_search: null, p_sort: "near_goal", p_limit: 6 },
    ])
  })

  it("skips backfill RPC calls when Stage 1 yields enough open live candidates, and recovers via Stage 2 if Stage 1 rows drop out", async () => {
    // 1) Happy path: Stage 1 has 5 open live candidates -> 1 discover_campaigns call only.
    state.anonHandler = (call) => {
      if (call.target === "rpc:discover_campaigns") {
        return {
          data: [
            { campaign_id: "c1" },
            { campaign_id: "c2" },
            { campaign_id: "c3" },
            { campaign_id: "c4" },
            { campaign_id: "c5" },
          ],
        }
      }
      if (call.target === "campaigns") {
        return { data: ["c1", "c2", "c3", "c4", "c5"].map((id) => candidate({ id, slug: id })) }
      }
      if (call.target === "public_campaigns") return { data: [] }
      if (call.target === "rpc:public_campaign_organizers") return { data: [] }
      return undefined
    }

    const happy = await loadRelatedLiveCampaigns(current, 3, NOW)
    expect(happy).toHaveLength(3)
    expect(state.anonCalls.filter((c) => c.target === "rpc:discover_campaigns")).toHaveLength(1)

    // 2) Recovery path: Stage 1 returned 5 IDs, but 4 expired / vanished before the campaigns fetch -> Stage 2 backfills!
    state.anonCalls.length = 0
    state.anonHandler = (call) => {
      if (call.target === "rpc:discover_campaigns") {
        const args = op(call, "args")?.[0] as { p_type: string | null; p_category_id: string | null }
        if (args.p_category_id === "cat-edu" && args.p_type === "give") {
          return {
            data: [
              { campaign_id: "s1-ok" },
              { campaign_id: "s1-gone-1" },
              { campaign_id: "s1-gone-2" },
              { campaign_id: "s1-gone-3" },
              { campaign_id: "s1-expired" },
            ],
          }
        }
        if (args.p_category_id === null && args.p_type === "give") {
          return { data: [{ campaign_id: "s2-1" }, { campaign_id: "s2-2" }] }
        }
        return { data: [] }
      }
      if (call.target === "campaigns") {
        const ids = op(call, "in")?.[1] as string[]
        if (ids.includes("s1-ok")) {
          return {
            data: [
              candidate({ id: "s1-ok", slug: "s1-ok" }),
              candidate({ id: "s1-expired", slug: "s1-expired", ends_at: "2026-12-01T00:00:00.000Z" }),
            ],
          }
        }
        return {
          data: [
            candidate({ id: "s2-1", slug: "s2-1", category_id: "cat-health" }),
            candidate({ id: "s2-2", slug: "s2-2", category_id: "cat-health" }),
          ],
        }
      }
      if (call.target === "public_campaigns") return { data: [] }
      if (call.target === "rpc:public_campaign_organizers") return { data: [] }
      return undefined
    }

    const recovered = await loadRelatedLiveCampaigns(current, 3, NOW)
    expect(recovered.map((i) => i.campaign.id)).toEqual(["s1-ok", "s2-1", "s2-2"])
  })

  it("returns empty without querying the DB for zero, negative, or NaN limits", async () => {
    expect(await loadRelatedLiveCampaigns(current, 0, NOW)).toEqual([])
    expect(await loadRelatedLiveCampaigns(current, -3, NOW)).toEqual([])
    expect(await loadRelatedLiveCampaigns(current, Number.NaN, NOW)).toEqual([])
    expect(state.anonCalls).toHaveLength(0)
  })

  it("fails open to an empty list when discover_campaigns or campaigns lookup errors", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {})
    try {
      state.anonHandler = () => ({ error: { code: "57014", message: "timeout" } })
      expect(await loadRelatedLiveCampaigns(current, 3, NOW)).toEqual([])
      expect(errorSpy).toHaveBeenCalled()

      errorSpy.mockClear()
      state.anonHandler = (call) => {
        if (call.target === "rpc:discover_campaigns") return { data: [{ campaign_id: "live-1" }] }
        if (call.target === "campaigns") return { error: { code: "XX000", message: "db error" } }
        return undefined
      }
      expect(await loadRelatedLiveCampaigns(current, 3, NOW)).toEqual([])
      expect(errorSpy).toHaveBeenCalledWith(
        "related campaigns: campaigns lookup failed",
        expect.objectContaining({ message: "db error" })
      )
    } finally {
      errorSpy.mockRestore()
    }
  })

  it("still renders related cards gracefully when secondary totals or organizer lookups fail", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {})
    try {
      state.anonHandler = (call) => {
        if (call.target === "rpc:discover_campaigns") return { data: [{ campaign_id: "live-1" }] }
        if (call.target === "campaigns") return { data: [candidate({ id: "live-1", slug: "live-1" })] }
        if (call.target === "public_campaigns") return { error: { code: "57014", message: "totals timeout" } }
        if (call.target === "rpc:public_campaign_organizers") {
          return { error: { code: "57014", message: "organizers timeout" } }
        }
        return undefined
      }

      const items = await loadRelatedLiveCampaigns(current, 3, NOW)
      expect(items).toHaveLength(1)
      expect(items[0]).toMatchObject({
        campaign: { id: "live-1", organizer: null },
        raised: 0,
        people: undefined,
      })
    } finally {
      errorSpy.mockRestore()
    }
  })

  it("retries discover_campaigns on transient socket drops and skips Postgres errors (DOS/Give#1589)", async () => {
    vi.useFakeTimers()
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {})
    try {
      let discoverAttempts = 0
      const socketErr = {
        code: "",
        message: "TypeError: fetch failed",
        details: "TypeError: fetch failed\n\nCaused by: SocketError: other side closed (UND_ERR_SOCKET)",
        hint: "",
      }
      state.anonHandler = (call) => {
        if (call.target === "rpc:discover_campaigns") {
          discoverAttempts += 1
          if (discoverAttempts === 1) return { data: null, error: socketErr }
          return { data: [{ campaign_id: "live-1" }] }
        }
        if (call.target === "campaigns") return { data: [candidate({ id: "live-1", slug: "live-1" })] }
        if (call.target === "public_campaigns") return { data: [] }
        if (call.target === "rpc:public_campaign_organizers") return { data: [] }
        return undefined
      }

      const pending = loadRelatedLiveCampaigns(current, 3, NOW)
      await vi.runAllTimersAsync()
      const items = await pending

      expect(discoverAttempts).toBeGreaterThanOrEqual(2)
      expect(items.map((i) => i.campaign.id)).toEqual(["live-1"])

      let pgAttempts = 0
      state.anonHandler = (call) => {
        if (call.target === "rpc:discover_campaigns") {
          pgAttempts += 1
          return { data: null, error: { code: "42501", message: "permission denied" } }
        }
        return undefined
      }
      const empty = await loadRelatedLiveCampaigns({ ...current, categoryId: null }, 3, NOW)
      expect(empty).toEqual([])
      // Backfill without category queries 2 buckets (current.type + all); each bucket must fail once without retrying.
      expect(pgAttempts).toBe(2)
    } finally {
      errorSpy.mockRestore()
      vi.useRealTimers()
    }
  })
})
