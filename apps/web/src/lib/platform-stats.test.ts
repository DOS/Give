import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { fakeDb, op, type Call, type Handler } from "@/test/fake-db"

import type { CampaignStatus, Db } from "./campaigns"
import type { PlatformCampaignStatsRow } from "./platform-stats"

const state = vi.hoisted(() => ({
  handler: (() => undefined) as Handler,
  calls: [] as Call[],
  dbAsArgs: [] as unknown[][],
  dbServiceCalled: false,
  throwOnDbAs: false,
  cacheConfigs: [] as { keyParts?: string[]; options?: { revalidate?: number | false; tags?: string[] } }[],
}))

vi.mock("next/cache", () => ({
  unstable_cache: <T extends (...args: unknown[]) => Promise<unknown>>(
    fn: T,
    keyParts?: string[],
    options?: { revalidate?: number | false; tags?: string[] }
  ) => {
    state.cacheConfigs.push({ keyParts, options })
    return fn
  },
}))

vi.mock("./supabase", () => ({
  dbAs: (...args: unknown[]) => {
    state.dbAsArgs.push(args)
    if (state.throwOnDbAs) throw new Error("NEXT_PUBLIC_SUPABASE_URL is not set")
    return fakeDb((call) => state.handler(call), state.calls)
  },
  dbService: () => {
    state.dbServiceCalled = true
    throw new Error("dbService must never be called from platform-stats.ts")
  },
}))

const {
  computePlatformStats,
  fetchPlatformStats,
  loadPlatformStats,
  PLATFORM_STATS_CAMPAIGN_LIMIT,
  PLATFORM_STATS_COLUMNS,
  PLATFORM_STATS_PAGE_SIZE,
  PLATFORM_STATS_REVALIDATE_SECONDS,
} = await import("./platform-stats")

function makeRow(overrides: Partial<PlatformCampaignStatsRow> = {}): PlatformCampaignStatsRow {
  return {
    id: "00000000-0000-4000-8000-000000000001",
    type: "give",
    status: "live",
    asset: "VND",
    paid_amount: 0,
    other_in_amount: 0,
    disbursed_amount: 0,
    unexplained_out_amount: 0,
    unexplained_out_count: 0,
    supporters_count: 0,
    backers_count: 0,
    ...overrides,
  }
}

beforeEach(() => {
  state.calls.length = 0
  state.dbAsArgs.length = 0
  state.dbServiceCalled = false
  state.throwOnDbAs = false
  state.handler = () => ({ data: [] })
})

afterEach(() => {
  vi.restoreAllMocks()
})

describe("computePlatformStats (DOS/Give#376)", () => {
  it("returns deterministic zero/empty state with null disbursement percentage when no campaigns exist", () => {
    expect(computePlatformStats([])).toEqual({
      publicCampaignCount: 0,
      liveCampaignCount: 0,
      giveCampaignCount: 0,
      backCampaignCount: 0,
      totalVerifiedInflowVnd: 0,
      totalDisbursedVnd: 0,
      totalExplainedOutVnd: 0,
      totalUnexplainedOutCount: 0,
      disbursementsExplainedPercent: null,
      totalSupportersCount: 0,
      totalBackersCount: 0,
      totalContributorsCount: 0,
      excludedNonVndCampaignCount: 0,
      isTruncated: false,
    })
  })

  it("computes verified inflow (excluding other_in_amount), explained disbursements, percentage, and supporters/backers across public campaigns", () => {
    const result = computePlatformStats([
      makeRow({
        id: "c-give-live",
        type: "give",
        status: "live",
        paid_amount: "75000000", // string bigint from PostgREST
        other_in_amount: "5000000", // organizer top-up excluded
        disbursed_amount: "20000000",
        unexplained_out_amount: "0",
        unexplained_out_count: "0",
        supporters_count: "42",
        backers_count: "99", // ignored for give
      }),
      makeRow({
        id: "c-give-closed",
        type: "give",
        status: "closed",
        paid_amount: 100_000_000,
        other_in_amount: 0,
        disbursed_amount: 80_000_000,
        unexplained_out_amount: 10_000_000,
        unexplained_out_count: 2,
        supporters_count: 108,
      }),
      makeRow({
        id: "c-back-succeeded",
        type: "back",
        status: "succeeded",
        paid_amount: 55_000_000,
        other_in_amount: 5_000_000,
        disbursed_amount: 0,
        unexplained_out_amount: 0,
        unexplained_out_count: 0,
        supporters_count: 77, // ignored for back
        backers_count: 35,
      }),
      makeRow({
        id: "c-back-settling",
        type: "back",
        status: "settling",
        paid_amount: 10_000_000,
        other_in_amount: 0,
        disbursed_amount: 0,
        backers_count: 15,
      }),
      makeRow({
        id: "c-back-failed",
        type: "back",
        status: "failed",
        paid_amount: 0,
        disbursed_amount: 0,
        backers_count: 0,
      }),
    ])

    expect(result).toEqual({
      publicCampaignCount: 5,
      liveCampaignCount: 1,
      giveCampaignCount: 2,
      backCampaignCount: 3,
      totalVerifiedInflowVnd: 230_000_000, // 70M + 100M + 50M + 10M + 0
      totalDisbursedVnd: 100_000_000, // 20M + 80M
      totalExplainedOutVnd: 90_000_000, // 20M + 70M
      totalUnexplainedOutCount: 2,
      disbursementsExplainedPercent: 90,
      totalSupportersCount: 150, // 42 + 108
      totalBackersCount: 50, // 35 + 15
      totalContributorsCount: 200,
      excludedNonVndCampaignCount: 0,
      isTruncated: false,
    })
  })

  it("clamps per-campaign verified inflow >= 0 when other_in_amount exceeds paid_amount so one anomaly never reduces other campaigns", () => {
    const result = computePlatformStats([
      makeRow({
        id: "c-anomaly",
        paid_amount: 1_000_000,
        other_in_amount: 5_000_000,
      }),
      makeRow({
        id: "c-normal",
        paid_amount: 10_000_000,
        other_in_amount: 0,
      }),
    ])

    expect(result.totalVerifiedInflowVnd).toBe(10_000_000)
  })

  it("clamps per-campaign explained disbursements >= 0 when unexplained_out_amount exceeds disbursed_amount so one anomaly never reduces another campaign", () => {
    const result = computePlatformStats([
      makeRow({
        id: "c-out-anomaly",
        disbursed_amount: 2_000_000,
        unexplained_out_amount: 5_000_000,
        unexplained_out_count: 1,
      }),
      makeRow({
        id: "c-out-clean",
        disbursed_amount: 8_000_000,
        unexplained_out_amount: 0,
        unexplained_out_count: 0,
      }),
    ])

    expect(result.totalDisbursedVnd).toBe(10_000_000)
    expect(result.totalExplainedOutVnd).toBe(8_000_000)
    expect(result.disbursementsExplainedPercent).toBe(80)
  })

  it("never reports 100% when unexplained_out_count > 0 even if unexplained amount rounds to 100% or is 0", () => {
    const rounding = computePlatformStats([
      makeRow({
        id: "c-round",
        disbursed_amount: 1_000_000_000,
        unexplained_out_amount: 1,
        unexplained_out_count: 1,
      }),
    ])
    expect(rounding.disbursementsExplainedPercent).toBe(99)

    const zeroAmountWithCount = computePlatformStats([
      makeRow({
        id: "c-count-only",
        disbursed_amount: 10_000_000,
        unexplained_out_amount: 0,
        unexplained_out_count: 1,
      }),
    ])
    expect(zeroAmountWithCount.disbursementsExplainedPercent).toBe(99)

    const fullyExplained = computePlatformStats([
      makeRow({
        id: "c-clean",
        disbursed_amount: 10_000_000,
        unexplained_out_amount: 0,
        unexplained_out_count: 0,
      }),
    ])
    expect(fullyExplained.disbursementsExplainedPercent).toBe(100)
  })

  it("returns null disbursementsExplainedPercent when totalDisbursedVnd is 0 (never 0% or NaN)", () => {
    const result = computePlatformStats([
      makeRow({
        id: "c-no-spend",
        paid_amount: 50_000_000,
        disbursed_amount: 0,
      }),
    ])
    expect(result.disbursementsExplainedPercent).toBeNull()
  })

  it("excludes non-public statuses defensively and deduplicates duplicate campaign IDs", () => {
    const nonPublic: CampaignStatus[] = [
      "draft",
      "in_review",
      "changes_requested",
      "approved",
      "suspended",
      "cancelled",
    ]
    const rows: PlatformCampaignStatsRow[] = [
      ...nonPublic.map((status, idx) =>
        makeRow({
          id: `private-${idx}`,
          status,
          paid_amount: 99_000_000,
          disbursed_amount: 50_000_000,
          supporters_count: 10,
        })
      ),
      makeRow({ id: "c-pub", status: "live", paid_amount: 5_000_000, supporters_count: 3 }),
      makeRow({ id: "c-pub", status: "live", paid_amount: 5_000_000, supporters_count: 3 }),
      makeRow({ id: "", status: "live", paid_amount: 10_000_000, supporters_count: 4 }),
    ]

    const result = computePlatformStats(rows)
    expect(result.publicCampaignCount).toBe(1)
    expect(result.totalVerifiedInflowVnd).toBe(5_000_000)
    expect(result.totalSupportersCount).toBe(3)
  })

  it("excludes non-VND campaigns from VND sums while still counting them as public campaigns and contributors", () => {
    const result = computePlatformStats([
      makeRow({
        id: "c-vnd",
        asset: "vnd",
        paid_amount: 12_000_000,
        disbursed_amount: 6_000_000,
        supporters_count: 8,
      }),
      makeRow({
        id: "c-usdc",
        asset: "USDC",
        paid_amount: 500,
        disbursed_amount: 500,
        supporters_count: 4,
      }),
    ])

    expect(result.publicCampaignCount).toBe(2)
    expect(result.excludedNonVndCampaignCount).toBe(1)
    expect(result.totalVerifiedInflowVnd).toBe(12_000_000)
    expect(result.totalDisbursedVnd).toBe(6_000_000)
    expect(result.disbursementsExplainedPercent).toBe(100)
    expect(result.totalSupportersCount).toBe(12)
  })

  it("handles NaN, negative, null, and undefined numeric values safely", () => {
    const result = computePlatformStats([
      makeRow({
        id: "c-dirty",
        paid_amount: "not-a-number",
        other_in_amount: -500,
        disbursed_amount: Number.NaN,
        unexplained_out_amount: undefined,
        unexplained_out_count: null,
        supporters_count: -10,
      }),
    ])

    expect(result.totalVerifiedInflowVnd).toBe(0)
    expect(result.totalDisbursedVnd).toBe(0)
    expect(result.totalExplainedOutVnd).toBe(0)
    expect(result.totalUnexplainedOutCount).toBe(0)
    expect(result.totalSupportersCount).toBe(0)
    expect(result.disbursementsExplainedPercent).toBeNull()
  })
})

describe("fetchPlatformStats & loadPlatformStats (DOS/Give#376)", () => {
  it("uses anonymous dbAs() only, selects explicit non-PII columns on public_campaigns, and orders deterministically by id", async () => {
    state.handler = (call) => {
      if (call.target === "public_campaigns") {
        return {
          data: [
            makeRow({
              id: "00000000-0000-4000-8000-000000000001",
              paid_amount: 25_000_000,
              other_in_amount: 1_000_000,
              disbursed_amount: 10_000_000,
              unexplained_out_amount: 0,
              unexplained_out_count: 0,
              supporters_count: 12,
            }),
          ],
        }
      }
      return undefined
    }

    const stats = await loadPlatformStats()

    expect(state.dbAsArgs).toEqual([[]])
    expect(state.dbServiceCalled).toBe(false)
    expect(state.calls).toHaveLength(1)
    expect(state.calls[0]?.target).toBe("public_campaigns")
    expect(state.calls[0]?.ops).toEqual([
      ["select", PLATFORM_STATS_COLUMNS],
      ["in", "status", ["live", "settling", "succeeded", "failed", "closed"]],
      ["order", "id", { ascending: true }],
      ["range", 0, PLATFORM_STATS_PAGE_SIZE - 1],
    ])
    expect(stats?.totalVerifiedInflowVnd).toBe(24_000_000)
    expect(stats?.disbursementsExplainedPercent).toBe(100)
    expect(stats?.isTruncated).toBe(false)
  })

  it("paginates across multiple .range() pages and marks isTruncated only when rows exceed maxRows", async () => {
    const exactRows = Array.from({ length: 5 }, (_, i) =>
      makeRow({
        id: `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`,
        paid_amount: 1_000_000,
        supporters_count: 2,
      })
    )

    const runWithDataset = async (dataset: PlatformCampaignStatsRow[]) => {
      const calls: Call[] = []
      const db = fakeDb((call) => {
        if (call.target === "public_campaigns") {
          const [from, to] = (op(call, "range") as [number, number]) ?? [0, 999]
          return { data: dataset.slice(from, to + 1) }
        }
        return undefined
      }, calls)
      const result = await fetchPlatformStats(db as unknown as Db, { pageSize: 2, maxRows: 5 })
      return { result, calls }
    }

    // Exactly 5 rows (matches maxRows): probe at [5, 5] returns empty -> isTruncated = false
    const exact = await runWithDataset(exactRows)
    expect(exact.calls.map((c) => op(c, "range"))).toEqual([
      [0, 1],
      [2, 3],
      [4, 4],
      [5, 5],
    ])
    expect(exact.result.publicCampaignCount).toBe(5)
    expect(exact.result.totalVerifiedInflowVnd).toBe(5_000_000)
    expect(exact.result.isTruncated).toBe(false)

    // 6 rows (exceeds maxRows = 5): probe at [5, 5] finds a row -> isTruncated = true
    const extraRows = [
      ...exactRows,
      makeRow({ id: "00000000-0000-4000-8000-000000000005", paid_amount: 1_000_000, supporters_count: 2 }),
    ]
    const truncated = await runWithDataset(extraRows)
    expect(truncated.calls.map((c) => op(c, "range"))).toEqual([
      [0, 1],
      [2, 3],
      [4, 4],
      [5, 5],
    ])
    expect(truncated.result.publicCampaignCount).toBe(5)
    expect(truncated.result.totalVerifiedInflowVnd).toBe(5_000_000)
    expect(truncated.result.isTruncated).toBe(true)
  })

  it("caps default pagination at PLATFORM_STATS_CAMPAIGN_LIMIT (5000) and configures 300s unstable_cache", () => {
    expect(PLATFORM_STATS_PAGE_SIZE).toBe(1000)
    expect(PLATFORM_STATS_CAMPAIGN_LIMIT).toBe(5000)
    expect(PLATFORM_STATS_REVALIDATE_SECONDS).toBe(300)
    expect(state.cacheConfigs).toContainEqual({
      keyParts: ["give-platform-stats-v1"],
      options: { revalidate: 300 },
    })
  })

  it("treats PostgREST PGRST103 (range not satisfiable) on trailing page or truncation probe as end-of-data instead of failing", async () => {
    const rows = Array.from({ length: 4 }, (_, i) =>
      makeRow({
        id: `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`,
        paid_amount: 1_000_000,
      })
    )

    // Case 1: trailing page beyond exact pageSize multiple returns PGRST103
    const dbTrailing = fakeDb((call) => {
      const [from, to] = (op(call, "range") as [number, number]) ?? [0, 1]
      if (from >= rows.length) return { error: { code: "PGRST103", message: "Requested range not satisfiable" } }
      return { data: rows.slice(from, to + 1) }
    })
    const trailingResult = await fetchPlatformStats(dbTrailing as unknown as Db, { pageSize: 2, maxRows: 10 })
    expect(trailingResult.publicCampaignCount).toBe(4)
    expect(trailingResult.totalVerifiedInflowVnd).toBe(4_000_000)
    expect(trailingResult.isTruncated).toBe(false)

    // Case 2: [maxRows, maxRows] probe returns PGRST103 -> not truncated
    const dbProbe = fakeDb((call) => {
      const [from, to] = (op(call, "range") as [number, number]) ?? [0, 1]
      if (from >= rows.length) return { error: { code: "PGRST103", message: "Requested range not satisfiable" } }
      return { data: rows.slice(from, to + 1) }
    })
    const probeResult = await fetchPlatformStats(dbProbe as unknown as Db, { pageSize: 2, maxRows: 4 })
    expect(probeResult.publicCampaignCount).toBe(4)
    expect(probeResult.isTruncated).toBe(false)
  })

  it("fails open cleanly (returns null) when DB query returns an error or dbAs() throws", async () => {
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {})

    state.handler = () => ({ error: { code: "57014", message: "statement timeout" } })
    expect(await loadPlatformStats()).toBeNull()
    expect(warnSpy).toHaveBeenCalledTimes(1)

    state.throwOnDbAs = true
    expect(await loadPlatformStats()).toBeNull()
    expect(warnSpy).toHaveBeenCalledTimes(2)
  })
})
