import { Window } from "happy-dom"
import { renderToStaticMarkup } from "react-dom/server"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { OpenLedgerSection } from "@/app/minh-bach/OpenLedgerSection"
import { fakeDb, op, type Call, type Handler } from "@/test/fake-db"

import type { CampaignStatus, Category, Db, PublicOrganizer } from "./campaigns"
import type { OpenLedgerCampaignMetaRow, OpenLedgerPublicCampaignRow } from "./open-transparency-ledger"

const state = vi.hoisted(() => ({
  handler: (() => undefined) as Handler,
  serviceHandler: (() => undefined) as Handler,
  calls: [] as Call[],
  serviceCalls: [] as Call[],
  dbAsArgs: [] as unknown[][],
  dbServiceCalled: false,
  allowDbService: false,
  throwOnDbAs: false,
  throwOnDbService: false,
  placeholderClient: false,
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
    const db = fakeDb((call) => state.handler(call), state.calls)
    if (state.placeholderClient) {
      return Object.assign(db, {
        supabaseUrl: "https://example.supabase.co",
        supabaseKey: "ci-placeholder",
      })
    }
    return db
  },
  dbService: () => {
    state.dbServiceCalled = true
    if (state.throwOnDbService) throw new Error("SUPABASE_SERVICE_ROLE_KEY is not set")
    if (!state.allowDbService) {
      throw new Error("dbService must never be called from open-transparency-ledger.ts")
    }
    const db = fakeDb((call) => state.serviceHandler(call), state.serviceCalls)
    if (state.placeholderClient) {
      return Object.assign(db, {
        supabaseUrl: "https://example.supabase.co",
        supabaseKey: "ci-placeholder",
      })
    }
    return db
  },
}))

const {
  buildOpenLedgerCsv,
  buildOpenLedgerJsonPayload,
  computeDisbursementsExplainedPercent,
  computeOpenLedgerRealtimeCoverage,
  computeOpenTransparencyLedger,
  computeRealtimeCoverageSharePercent,
  fetchOpenTransparencyLedger,
  formatVietnamIsoDate,
  loadOpenLedgerRealtimeCoverage,
  loadOpenTransparencyLedger,
  loadOpenTransparencyLedgerStrict,
  OPEN_LEDGER_CAMPAIGN_LIMIT,
  OPEN_LEDGER_CAMPAIGN_META_COLUMNS,
  OPEN_LEDGER_CSV_HEADERS,
  OPEN_LEDGER_PAGE_SIZE,
  OPEN_LEDGER_PUBLIC_CAMPAIGN_COLUMNS,
  OPEN_LEDGER_REVALIDATE_SECONDS,
  openLedgerCsvFilename,
} = await import("./open-transparency-ledger")

const { buildPublicTingeeRealtimeSummary, SAFE_MODE_TINGEE_SUMMARY } = await import("./tingee-public-copy")

const window = new Window()
const parser = new window.DOMParser()

function makePublicRow(overrides: Partial<OpenLedgerPublicCampaignRow> = {}): OpenLedgerPublicCampaignRow {
  return {
    id: "00000000-0000-4000-8000-000000000001",
    type: "give",
    status: "live",
    asset: "VND",
    goal_amount: 100_000_000,
    pledged_amount: 0,
    paid_amount: 0,
    other_in_amount: 0,
    disbursed_amount: 0,
    unexplained_out_amount: 0,
    unexplained_out_count: 0,
    refunded_amount: 0,
    refund_owed_amount: 0,
    supporters_count: 0,
    backers_count: 0,
    ...overrides,
  }
}

function makeMetaRow(overrides: Partial<OpenLedgerCampaignMetaRow> = {}): OpenLedgerCampaignMetaRow {
  return {
    id: "00000000-0000-4000-8000-000000000001",
    slug: "xay-truong-ban-may",
    title: "Xây trường Bản Mây",
    category_id: "cat-edu",
    status: "live",
    ends_at: "2026-12-31T16:59:59.000Z",
    created_at: "2026-11-01T00:00:00.000Z",
    ...overrides,
  }
}

function makeCategory(overrides: Partial<Category> = {}): Category {
  return {
    id: "cat-edu",
    slug: "giao-duc",
    name: "Giáo dục",
    description: null,
    icon: null,
    color: null,
    applies_to: "both",
    sort_order: 1,
    ...overrides,
  }
}

beforeEach(() => {
  state.calls.length = 0
  state.serviceCalls.length = 0
  state.dbAsArgs.length = 0
  state.dbServiceCalled = false
  state.allowDbService = false
  state.throwOnDbAs = false
  state.throwOnDbService = false
  state.placeholderClient = false
  state.handler = () => ({ data: [] })
  state.serviceHandler = () => ({ data: [] })
})

afterEach(() => {
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
})

describe("computeDisbursementsExplainedPercent & computeOpenTransparencyLedger (DOS/Give#429)", () => {
  it("handles empty state cleanly with null percentages and both type buckets", () => {
    const ledger = computeOpenTransparencyLedger({
      publicRows: [],
      metaById: new Map(),
      categories: [],
      organizersById: new Map(),
      publishedImpactReportIds: new Set(),
      generatedAt: "2026-12-08T18:00:00.000Z",
    })

    expect(ledger.isTruncated).toBe(false)
    expect(ledger.summary).toEqual({
      publicCampaignCount: 0,
      liveCampaignCount: 0,
      giveCampaignCount: 0,
      backCampaignCount: 0,
      totalVerifiedInflowVnd: 0,
      totalDisbursedVnd: 0,
      totalExplainedOutVnd: 0,
      totalUnexplainedOutVnd: 0,
      totalUnexplainedOutCount: 0,
      disbursementsExplainedPercent: null,
      totalRefundedVnd: 0,
      totalRefundOwedVnd: 0,
      totalSupportersCount: 0,
      totalBackersCount: 0,
      totalContributorsCount: 0,
      publishedImpactReportCount: 0,
      excludedNonVndCampaignCount: 0,
    })
    expect(ledger.byType.map((r) => [r.key, r.campaignCount, r.disbursementsExplainedPercent])).toEqual([
      ["give", 0, null],
      ["back", 0, null],
    ])
    expect(ledger.byCategory).toEqual([])
    expect(ledger.campaigns).toEqual([])
  })

  it("enforces honest VND math, 99% cap when unexplained_out_count > 0, and null when disbursed === 0", () => {
    expect(computeDisbursementsExplainedPercent(0, 0, 0)).toBeNull()
    expect(computeDisbursementsExplainedPercent(10_000_000, 10_000_000, 0)).toBe(100)
    expect(computeDisbursementsExplainedPercent(1_000_000_000, 999_999_999, 1)).toBe(99)
    expect(computeDisbursementsExplainedPercent(10_000_000, 10_000_000, 1)).toBe(99)
    expect(computeDisbursementsExplainedPercent(3, 2, 1)).toBe(66) // floored, never rounded up

    const edu = makeCategory({ id: "cat-edu", slug: "giao-duc", name: "Giáo dục" })
    const art = makeCategory({ id: "cat-art", slug: "nghe-thuat", name: "Nghệ thuật" })

    const ledger = computeOpenTransparencyLedger({
      publicRows: [
        makePublicRow({
          id: "c1",
          type: "give",
          status: "live",
          paid_amount: "75000000",
          other_in_amount: "5000000", // excluded from verified_inflow_vnd
          disbursed_amount: "20000000",
          unexplained_out_amount: "0",
          unexplained_out_count: "0",
          supporters_count: "40",
          backers_count: "99", // ignored for give
        }),
        makePublicRow({
          id: "c2",
          type: "give",
          status: "closed",
          paid_amount: 1_000_000,
          other_in_amount: 5_000_000, // anomaly clamped to 0 per campaign
          disbursed_amount: 100_000_000,
          unexplained_out_amount: 1, // tiny unexplained amount -> capped at 99%
          unexplained_out_count: 1,
          refunded_amount: 2_000_000,
          refund_owed_amount: 500_000,
          supporters_count: 10,
        }),
        makePublicRow({
          id: "c3",
          type: "back",
          status: "succeeded",
          goal_amount: 50_000_000,
          pledged_amount: 60_000_000,
          paid_amount: 55_000_000,
          other_in_amount: 5_000_000,
          disbursed_amount: 0,
          supporters_count: 88, // ignored for back
          backers_count: 25,
        }),
      ],
      metaById: new Map<string, OpenLedgerCampaignMetaRow>([
        ["c1", makeMetaRow({ id: "c1", slug: "truong-ban-may", title: "Trường Bản Mây", category_id: "cat-edu" })],
        [
          "c2",
          makeMetaRow({
            id: "c2",
            slug: "hoc-bong-vung-cao",
            title: "Học bổng vùng cao",
            category_id: "cat-edu",
            status: "closed",
          }),
        ],
        [
          "c3",
          makeMetaRow({
            id: "c3",
            slug: "sach-tranh-viet",
            title: "Sách tranh Việt",
            category_id: "cat-art",
            status: "succeeded",
          }),
        ],
      ]),
      categories: [edu, art],
      organizersById: new Map<string, PublicOrganizer>([
        [
          "c1",
          {
            display_name: "Quỹ Bản Mây",
            kind: "organization",
            verification_status: "verified",
            handle: "quy-ban-may",
          },
        ],
      ]),
      publishedImpactReportIds: new Set(["c2"]),
      generatedAt: "2026-12-08T18:00:00.000Z",
    })

    expect(ledger.summary).toMatchObject({
      publicCampaignCount: 3,
      liveCampaignCount: 1,
      giveCampaignCount: 2,
      backCampaignCount: 1,
      totalVerifiedInflowVnd: 120_000_000, // 70M + 0 + 50M
      totalDisbursedVnd: 120_000_000, // 20M + 100M
      totalExplainedOutVnd: 119_999_999,
      totalUnexplainedOutCount: 1,
      disbursementsExplainedPercent: 99,
      totalRefundedVnd: 2_000_000,
      totalRefundOwedVnd: 500_000,
      totalSupportersCount: 50,
      totalBackersCount: 25,
      totalContributorsCount: 75,
      publishedImpactReportCount: 1,
      excludedNonVndCampaignCount: 0,
    })

    // Type breakdown
    const giveRow = ledger.byType.find((r) => r.key === "give")
    const backRow = ledger.byType.find((r) => r.key === "back")
    expect(giveRow?.verifiedInflowVnd).toBe(70_000_000)
    expect(giveRow?.disbursementsExplainedPercent).toBe(99)
    expect(giveRow?.publishedImpactReportCount).toBe(1)
    expect(backRow?.verifiedInflowVnd).toBe(50_000_000)
    expect(backRow?.disbursementsExplainedPercent).toBeNull()

    // Category breakdown sorted by verifiedInflowVnd DESC
    expect(ledger.byCategory.map((c) => c.key)).toEqual(["giao-duc", "nghe-thuat"])
    expect(ledger.byCategory[0]?.verifiedInflowVnd).toBe(70_000_000)
    expect(ledger.byCategory[0]?.disbursementsExplainedPercent).toBe(99)
    expect(ledger.byCategory[1]?.verifiedInflowVnd).toBe(50_000_000)
    expect(ledger.byCategory[1]?.disbursementsExplainedPercent).toBeNull()

    // Campaign ordering: highest verifiedInflowVnd first
    expect(ledger.campaigns.map((c) => c.id)).toEqual(["c1", "c3", "c2"])
    expect(ledger.campaigns[0]?.organizerHandle).toBe("quy-ban-may")
    expect(ledger.campaigns[2]?.hasImpactReport).toBe(true)
  })

  it("strictly excludes non-public statuses on both public_campaigns and campaigns, missing metadata, and duplicate IDs", () => {
    const nonPublic: CampaignStatus[] = [
      "draft",
      "in_review",
      "changes_requested",
      "approved",
      "suspended",
      "cancelled",
    ]
    const publicRows: OpenLedgerPublicCampaignRow[] = [
      ...nonPublic.map((status, i) => makePublicRow({ id: `priv-view-${i}`, status, paid_amount: 50_000_000 })),
      makePublicRow({ id: "priv-meta", status: "live", paid_amount: 99_000_000 }),
      makePublicRow({ id: "missing-meta", status: "live", paid_amount: 88_000_000 }),
      makePublicRow({ id: "valid-1", status: "live", paid_amount: 10_000_000, supporters_count: 5 }),
      makePublicRow({ id: "valid-1", status: "live", paid_amount: 10_000_000, supporters_count: 5 }),
    ]
    const metaById = new Map<string, OpenLedgerCampaignMetaRow>([
      ...nonPublic.map(
        (status, i) =>
          [`priv-view-${i}`, makeMetaRow({ id: `priv-view-${i}`, slug: `p-${i}`, status: "live" })] as const
      ),
      ["priv-meta", makeMetaRow({ id: "priv-meta", slug: "priv-meta", status: "suspended" })],
      ["valid-1", makeMetaRow({ id: "valid-1", slug: "valid-1", status: "live", category_id: null })],
    ])

    const ledger = computeOpenTransparencyLedger({
      publicRows,
      metaById,
      categories: [],
      organizersById: new Map(),
      publishedImpactReportIds: new Set(),
    })

    expect(ledger.summary.publicCampaignCount).toBe(1)
    expect(ledger.summary.totalVerifiedInflowVnd).toBe(10_000_000)
    expect(ledger.campaigns.map((c) => c.id)).toEqual(["valid-1"])
    expect(ledger.byCategory).toHaveLength(1)
    expect(ledger.byCategory[0]).toMatchObject({ key: "uncategorized", label: "Chưa phân loại", campaignCount: 1 })
  })

  it("handles prototype-polluting category keys safely and excludes non-VND amounts from VND sums", () => {
    const protoCat = makeCategory({ id: "__proto__", slug: "constructor", name: "Proto Safe" })
    const ledger = computeOpenTransparencyLedger({
      publicRows: [
        makePublicRow({ id: "c-vnd", asset: "vnd", paid_amount: 15_000_000, supporters_count: 5 }),
        makePublicRow({ id: "c-usdc", asset: "USDC", paid_amount: 500, disbursed_amount: 200, supporters_count: 3 }),
      ],
      metaById: new Map([
        ["c-vnd", makeMetaRow({ id: "c-vnd", slug: "c-vnd", category_id: "__proto__" })],
        ["c-usdc", makeMetaRow({ id: "c-usdc", slug: "c-usdc", category_id: "__proto__" })],
      ]),
      categories: [protoCat],
      organizersById: new Map(),
      publishedImpactReportIds: new Set(),
    })

    expect(ledger.summary.publicCampaignCount).toBe(2)
    expect(ledger.summary.excludedNonVndCampaignCount).toBe(1)
    expect(ledger.summary.totalVerifiedInflowVnd).toBe(15_000_000)
    expect(ledger.summary.totalSupportersCount).toBe(8)
    expect(ledger.byCategory[0]?.key).toBe("constructor")
    expect(ledger.byCategory[0]?.excludedNonVndCampaignCount).toBe(1)

    const usdcRow = ledger.campaigns.find((c) => c.id === "c-usdc")
    expect(usdcRow?.asset).toBe("USDC")
    expect(usdcRow?.verifiedInflowVnd).toBeNull()
    expect(usdcRow?.disbursedVnd).toBeNull()
    expect(usdcRow?.disbursementsExplainedPercent).toBe(100)
  })

  it("serializes DDE-safe UTF-8 BOM CSV and zero-PII JSON snapshot with Vietnam date filename", () => {
    expect(formatVietnamIsoDate("2026-12-08T18:00:00.000Z")).toBe("2026-12-09")
    expect(openLedgerCsvFilename("2026-12-08T18:00:00.000Z")).toBe("give-transparency-ledger-2026-12-09.csv")

    const ledger = computeOpenTransparencyLedger({
      publicRows: [
        makePublicRow({
          id: "c-dde",
          paid_amount: 5_000_000,
          disbursed_amount: 2_000_000,
          supporters_count: 4,
        }),
      ],
      metaById: new Map([
        [
          "c-dde",
          makeMetaRow({
            id: "c-dde",
            slug: "dde-test",
            title: "=CMD|' /C calc'!A0",
            category_id: "cat-1",
          }),
        ],
      ]),
      categories: [makeCategory({ id: "cat-1", slug: "y-te", name: "\u200B+SUM(A1:A2)" })],
      organizersById: new Map([
        [
          "c-dde",
          {
            display_name: "@evil_org",
            kind: "organization",
            verification_status: "verified",
            handle: "evil-org",
          },
        ],
      ]),
      publishedImpactReportIds: new Set(),
      isTruncated: true,
      generatedAt: "2026-12-08T18:00:00.000Z",
    })

    const csv = buildOpenLedgerCsv(ledger)
    expect(csv.startsWith("\uFEFF")).toBe(true)
    const lines = csv.slice(1).split("\r\n")
    expect(lines[0]).toBe(OPEN_LEDGER_CSV_HEADERS.join(","))
    expect(lines[1]).toContain("'=CMD|' /C calc'!A0")
    expect(lines[1]).toContain("'\u200B+SUM(A1:A2)")
    expect(lines[1]).toContain("'@evil_org")
    expect(lines[1]).toContain(",/u/evil-org,")
    expect(lines[1]).toContain(",5000000,2000000,2000000,0,0,100,")

    const json = buildOpenLedgerJsonPayload(ledger)
    expect(json.truncated).toBe(true)
    expect(json.methodology.pii_included).toBe(false)
    expect(json.methodology.zero_custody).toBe(true)
    expect(json.campaigns[0]).not.toHaveProperty("organizer_id")
    expect(json.campaigns[0]).not.toHaveProperty("review_note")
    expect(json.campaigns[0]?.verified_inflow_vnd).toBe(5_000_000)
  })

  it("omits non-navigable or reserved organizer handles from CSV profile paths", () => {
    const ledger = computeOpenTransparencyLedger({
      publicRows: [makePublicRow({ id: "c-bad-handle" }), makePublicRow({ id: "c-reserved-handle" })],
      metaById: new Map([
        ["c-bad-handle", makeMetaRow({ id: "c-bad-handle", slug: "bad-handle" })],
        ["c-reserved-handle", makeMetaRow({ id: "c-reserved-handle", slug: "reserved-handle" })],
      ]),
      categories: [],
      organizersById: new Map([
        [
          "c-bad-handle",
          {
            display_name: "Bad Handle Org",
            kind: "organization",
            verification_status: "verified",
            handle: "../evil?x=1",
          },
        ],
        [
          "c-reserved-handle",
          {
            display_name: "Reserved Handle Org",
            kind: "organization",
            verification_status: "verified",
            handle: "admin",
          },
        ],
      ]),
      publishedImpactReportIds: new Set(),
      isTruncated: false,
      generatedAt: "2026-12-08T18:00:00.000Z",
    })

    const csv = buildOpenLedgerCsv(ledger)
    expect(csv).not.toContain("/u/../evil")
    expect(csv).not.toContain("/u/admin")
  })
})

describe("fetchOpenTransparencyLedger & loaders (DOS/Give#429)", () => {
  it("uses anonymous dbAs() only, explicit non-PII columns, and caches for 300s", async () => {
    expect(OPEN_LEDGER_PAGE_SIZE).toBe(1000)
    expect(OPEN_LEDGER_CAMPAIGN_LIMIT).toBe(5000)
    expect(OPEN_LEDGER_REVALIDATE_SECONDS).toBe(300)
    expect(OPEN_LEDGER_CAMPAIGN_META_COLUMNS).not.toContain("organizer_id")
    expect(OPEN_LEDGER_CAMPAIGN_META_COLUMNS).not.toContain("review_note")
    expect(state.cacheConfigs).toContainEqual({
      keyParts: ["give-open-transparency-ledger-v1"],
      options: { revalidate: 300 },
    })

    state.handler = (call) => {
      if (call.target === "public_campaigns") {
        return { data: [makePublicRow({ id: "c-1", paid_amount: 20_000_000, supporters_count: 7 })] }
      }
      if (call.target === "categories") {
        return { data: [makeCategory()] }
      }
      if (call.target === "campaigns") {
        return { data: [makeMetaRow({ id: "c-1" })] }
      }
      if (call.target === "rpc:public_campaign_organizers") {
        return {
          data: [
            {
              campaign_id: "c-1",
              display_name: "Quỹ Minh Bạch",
              kind: "organization",
              verification_status: "verified",
              handle: "quy-minh-bach",
            },
          ],
        }
      }
      if (call.target === "campaign_impact_reports") {
        return { data: [{ campaign_id: "c-1" }] }
      }
      return undefined
    }

    const ledger = await loadOpenTransparencyLedgerStrict()
    expect(state.dbAsArgs).toEqual([[]])
    expect(state.dbServiceCalled).toBe(false)

    const pcCall = state.calls.find((c) => c.target === "public_campaigns")
    expect(op(pcCall, "select")).toEqual([OPEN_LEDGER_PUBLIC_CAMPAIGN_COLUMNS])
    const metaCall = state.calls.find((c) => c.target === "campaigns")
    expect(op(metaCall, "select")).toEqual([OPEN_LEDGER_CAMPAIGN_META_COLUMNS])

    expect(ledger.summary.publicCampaignCount).toBe(1)
    expect(ledger.summary.totalVerifiedInflowVnd).toBe(20_000_000)
    expect(ledger.summary.publishedImpactReportCount).toBe(1)
    expect(ledger.isTruncated).toBe(false)
  })

  it("paginates deterministically and sets isTruncated only when rows exceed maxRows (handles PGRST103)", async () => {
    const makeDataset = (count: number) =>
      Array.from({ length: count }, (_, i) => ({
        pub: makePublicRow({
          id: `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`,
          paid_amount: 1_000_000,
        }),
        meta: makeMetaRow({
          id: `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`,
          slug: `campaign-${i}`,
          title: `Chiến dịch ${i}`,
        }),
      }))

    const run = async (count: number, maxRows: number, returnPgrst103 = false) => {
      const items = makeDataset(count)
      const db = fakeDb((call) => {
        if (call.target === "public_campaigns") {
          const [from, to] = (op(call, "range") as [number, number]) ?? [0, 999]
          if (returnPgrst103 && from >= items.length) {
            return { error: { code: "PGRST103", message: "Range not satisfiable" } }
          }
          return { data: items.slice(from, to + 1).map((x) => x.pub) }
        }
        if (call.target === "campaigns") {
          const ids = (op(call, "in")?.[1] as string[]) ?? []
          return { data: items.filter((x) => ids.includes(x.meta.id)).map((x) => x.meta) }
        }
        if (call.target === "categories") return { data: [makeCategory()] }
        if (call.target === "rpc:public_campaign_organizers") return { data: [] }
        if (call.target === "campaign_impact_reports") return { data: [] }
        return undefined
      })
      return fetchOpenTransparencyLedger(db as unknown as Db, { pageSize: 2, maxRows })
    }

    const exact = await run(4, 4, true)
    expect(exact.summary.publicCampaignCount).toBe(4)
    expect(exact.isTruncated).toBe(false)

    const truncated = await run(5, 4, false)
    expect(truncated.summary.publicCampaignCount).toBe(4)
    expect(truncated.isTruncated).toBe(true)
  })

  it("fails closed in strict loader (throws) and returns null in page loader on DB error", async () => {
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {})
    state.handler = () => ({ error: { code: "57014", message: "statement timeout" } })

    await expect(loadOpenTransparencyLedgerStrict()).rejects.toMatchObject({ code: "57014" })
    expect(await loadOpenTransparencyLedger()).toBeNull()
    expect(warnSpy).toHaveBeenCalledTimes(1)

    state.throwOnDbAs = true
    await expect(loadOpenTransparencyLedgerStrict()).rejects.toThrow("NEXT_PUBLIC_SUPABASE_URL")
    expect(await loadOpenTransparencyLedger()).toBeNull()

    state.throwOnDbAs = false
    state.placeholderClient = true
    state.calls.length = 0
    await expect(loadOpenTransparencyLedgerStrict()).rejects.toThrow("placeholder")
    expect(await loadOpenTransparencyLedger()).toBeNull()
    expect(state.calls).toHaveLength(0)
  })

  it("fails closed when rpc:public_campaign_organizers errors so degraded payloads are never cached", async () => {
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {})
    state.handler = (call) => {
      if (call.target === "public_campaigns") {
        return { data: [makePublicRow({ id: "c1", paid_amount: 10_000_000 })] }
      }
      if (call.target === "campaigns") {
        return { data: [makeMetaRow({ id: "c1", slug: "c1", title: "Chiến dịch 1" })] }
      }
      if (call.target === "categories") {
        return { data: [makeCategory()] }
      }
      if (call.target === "campaign_impact_reports") {
        return { data: [] }
      }
      if (call.target === "rpc:public_campaign_organizers") {
        return { error: { code: "PGRST500", message: "public_campaign_organizers rpc unavailable" } }
      }
      return undefined
    }

    await expect(loadOpenTransparencyLedgerStrict()).rejects.toMatchObject({
      code: "PGRST500",
    })
    expect(await loadOpenTransparencyLedger()).toBeNull()
    expect(warnSpy).toHaveBeenCalledTimes(1)
  })
})

describe("OpenLedgerSection UI rendering (DOS/Give#429)", () => {
  it("renders type & category breakdowns, CSV/JSON download controls, and truncation/non-VND disclosures", () => {
    const ledger = computeOpenTransparencyLedger({
      publicRows: [
        makePublicRow({
          id: "c1",
          type: "give",
          paid_amount: 50_000_000,
          disbursed_amount: 30_000_000,
          unexplained_out_amount: 3_000_000,
          unexplained_out_count: 1,
          supporters_count: 20,
        }),
        makePublicRow({
          id: "c2",
          type: "back",
          asset: "USDC",
          paid_amount: 100,
          backers_count: 5,
        }),
      ],
      metaById: new Map([
        ["c1", makeMetaRow({ id: "c1", slug: "c1", category_id: "cat-edu" })],
        ["c2", makeMetaRow({ id: "c2", slug: "c2", category_id: null })],
      ]),
      categories: [makeCategory()],
      organizersById: new Map(),
      publishedImpactReportIds: new Set(["c1"]),
      isTruncated: true,
      limit: 5000,
      generatedAt: "2026-12-08T18:00:00.000Z",
    })

    const html = renderToStaticMarkup(OpenLedgerSection({ ledger })).replace(/\u00a0/g, " ")
    const doc = parser.parseFromString(html, "text/html")

    expect(doc.querySelector('[data-open-ledger="live"]')).toBeTruthy()
    expect(doc.querySelector('a[href="/minh-bach/export"][download]')).toBeTruthy()
    expect(doc.querySelector('a[href="/minh-bach/ledger.json"]')).toBeTruthy()
    expect(doc.querySelector('[data-type-breakdown="give"]')?.textContent).toContain("50.000.000 ₫")
    expect(doc.querySelector('[data-type-breakdown="give"]')?.textContent).toContain("90%")
    expect(doc.querySelector('[data-type-breakdown="back"]')?.textContent).toContain("—")
    expect(doc.querySelector('[data-category-row="giao-duc"]')?.textContent).toContain("Giáo dục")
    expect(doc.querySelector('[data-category-row="uncategorized"]')?.textContent).toContain("Chưa phân loại")

    const disclosure = doc.querySelector("[data-open-ledger-disclosure]")?.textContent ?? ""
    expect(disclosure).toContain("5.000 chiến dịch công khai đầu tiên")
    expect(disclosure).toContain("1 chiến dịch dùng đơn vị tiền tệ khác")
    expect(doc.querySelectorAll("details")).toHaveLength(0)
  })

  it("renders unavailable notice without fabricating 0 ₫ when ledger is null", () => {
    const html = renderToStaticMarkup(OpenLedgerSection({ ledger: null })).replace(/\u00a0/g, " ")
    const doc = parser.parseFromString(html, "text/html")

    expect(doc.querySelector('[data-open-ledger="unavailable"]')).toBeTruthy()
    expect(doc.querySelector("[data-open-ledger-unavailable]")).toBeTruthy()
    expect(doc.querySelector("[data-open-ledger-types]")).toBeNull()
    expect(doc.querySelector("[data-open-ledger-categories]")).toBeNull()
    expect(html).not.toContain("0 ₫")
  })
})

describe("M2 <60s realtime coverage in open-transparency-ledger (DOS/Give#893)", () => {
  it("computes honest floored realtime coverage shares and fails closed in Safe Mode", () => {
    expect(computeRealtimeCoverageSharePercent(4, 3, false)).toBeNull()
    expect(computeRealtimeCoverageSharePercent(0, 0, true)).toBeNull()
    expect(computeRealtimeCoverageSharePercent(4, 0, true)).toBe(0)
    expect(computeRealtimeCoverageSharePercent(4, 3, true)).toBe(75)
    expect(computeRealtimeCoverageSharePercent(1000, 999, true)).toBe(99)
    expect(computeRealtimeCoverageSharePercent(4, 4, true)).toBe(100)
    expect(computeRealtimeCoverageSharePercent(4, 10, true)).toBe(100)
    expect(computeRealtimeCoverageSharePercent(4, Number.NaN, true)).toBe(0)
    expect(computeRealtimeCoverageSharePercent(Number.POSITIVE_INFINITY, 3, true)).toBeNull()

    const campaigns = [
      { id: "c-live-1", status: "live" as const },
      { id: "c-live-2", status: "live" as const },
      { id: "c-live-3", status: "live" as const },
      { id: "c-closed", status: "closed" as const },
      { id: "c-draft", status: "draft" as const },
    ]

    const safe = computeOpenLedgerRealtimeCoverage({
      campaigns,
      realtimeSummary: SAFE_MODE_TINGEE_SUMMARY,
      realtimeCampaignIds: new Set(["c-live-1", "c-live-2", "c-closed", "c-draft"]),
    })
    expect(safe).toMatchObject({
      isRealtimeEnabled: false,
      enabledBankCount: 0,
      realAccountBankCount: 0,
      vaBankCount: 0,
      enabledBanks: [],
      liveCampaignCount: 3,
      realtimeLiveCampaignCount: 0,
      realtimeLiveCampaignSharePercent: null,
    })
    expect(safe.realtimeCampaignIds.size).toBe(0)

    const acbSummary = buildPublicTingeeRealtimeSummary({ configured: true, enabledBankBins: ["970416"] })
    const active = computeOpenLedgerRealtimeCoverage({
      campaigns,
      realtimeSummary: acbSummary,
      // Non-live & non-public IDs must never inflate live realtime coverage
      realtimeCampaignIds: new Set(["c-live-1", "c-live-2", "c-closed", "c-draft", "c-unknown"]),
    })
    expect(active).toMatchObject({
      isRealtimeEnabled: true,
      enabledBankCount: 1,
      realAccountBankCount: 1,
      vaBankCount: 0,
      liveCampaignCount: 3,
      realtimeLiveCampaignCount: 2,
      realtimeLiveCampaignSharePercent: 66,
    })
    expect(active.enabledBanks).toEqual([
      { bankBin: "970416", code: "ACB", name: "ACB", linkMode: "real_account", personalAccountOnly: false },
    ])
    expect([...active.realtimeCampaignIds]).toEqual(["c-live-1", "c-live-2"])
  })

  it("loads realtime coverage with 0 dbService calls in Safe Mode and queries only verified public live IDs when configured", async () => {
    const ledger = computeOpenTransparencyLedger({
      publicRows: [
        makePublicRow({ id: "c-live-1", status: "live", paid_amount: 10_000_000 }),
        makePublicRow({ id: "c-live-2", status: "live", paid_amount: 5_000_000 }),
        makePublicRow({ id: "c-closed-1", status: "closed", paid_amount: 20_000_000 }),
      ],
      metaById: new Map([
        ["c-live-1", makeMetaRow({ id: "c-live-1", slug: "live-1", status: "live" })],
        ["c-live-2", makeMetaRow({ id: "c-live-2", slug: "live-2", status: "live" })],
        ["c-closed-1", makeMetaRow({ id: "c-closed-1", slug: "closed-1", status: "closed" })],
      ]),
      categories: [],
      organizersById: new Map(),
      publishedImpactReportIds: new Set(),
      generatedAt: "2026-12-18T12:00:00.000Z",
    })

    // 1. Safe Mode: zero dbService calls
    vi.stubEnv("TINGEE_CLIENT_ID", "")
    vi.stubEnv("TINGEE_SECRET_TOKEN", "")
    const safeCoverage = await loadOpenLedgerRealtimeCoverage(ledger)
    expect(state.dbServiceCalled).toBe(false)
    expect(safeCoverage.isRealtimeEnabled).toBe(false)
    expect(safeCoverage.realtimeLiveCampaignCount).toBe(0)
    expect(safeCoverage.realtimeLiveCampaignSharePercent).toBeNull()

    // 2. Configured: queries account_bindings + tingee_links with ONLY public live IDs
    vi.stubEnv("TINGEE_CLIENT_ID", "tingee-client-test")
    vi.stubEnv("TINGEE_SECRET_TOKEN", "tingee-secret-test")
    vi.stubEnv("TINGEE_ENABLED_BANKS", "970416")
    state.allowDbService = true
    state.serviceHandler = (call) => {
      if (call.target === "account_bindings") {
        return {
          data: [
            { campaign_id: "c-live-1", receiving_account_id: "acct-1" },
            { campaign_id: "c-live-2", receiving_account_id: "acct-2" },
          ],
        }
      }
      if (call.target === "tingee_links") {
        return {
          data: [{ receiving_account_id: "acct-1", bank_bin: "970416" }],
        }
      }
      return { data: [] }
    }

    const activeCoverage = await loadOpenLedgerRealtimeCoverage(ledger)
    expect(state.dbServiceCalled).toBe(true)
    const bindingsCall = state.serviceCalls.find((c) => c.target === "account_bindings")
    expect(op(bindingsCall, "in")).toEqual(["campaign_id", ["c-live-1", "c-live-2"]])
    expect(activeCoverage).toMatchObject({
      isRealtimeEnabled: true,
      enabledBankCount: 1,
      liveCampaignCount: 2,
      realtimeLiveCampaignCount: 1,
      realtimeLiveCampaignSharePercent: 50,
    })

    const json = buildOpenLedgerJsonPayload(ledger, activeCoverage)
    expect(json.summary.realtime_live_campaign_count).toBe(1)
    expect(json.summary.realtime_live_campaign_share_percent).toBe(50)
    expect(json.realtime_reconciliation).toEqual({
      enabled: true,
      coverage_status: "available",
      sla_seconds: 60,
      enabled_bank_count: 1,
      real_account_bank_count: 1,
      va_bank_count: 0,
      enabled_banks: [
        { bank_bin: "970416", code: "ACB", name: "ACB", link_mode: "real_account", personal_account_only: false },
      ],
      live_campaign_count: 2,
      realtime_live_campaign_count: 1,
      realtime_live_campaign_share_percent: 50,
    })
    expect(json.campaigns.find((c) => c.id === "c-live-1")?.realtime_reconcile_enabled).toBe(true)
    expect(json.campaigns.find((c) => c.id === "c-live-2")?.realtime_reconcile_enabled).toBe(false)
    expect(json.campaigns.find((c) => c.id === "c-closed-1")?.realtime_reconcile_enabled).toBe(false)

    // 3. Fail-closed on PostgREST query error: marks coverageUnavailable (never caches or publishes false 0%)
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {})
    state.serviceHandler = () => ({ error: { code: "57014", message: "statement timeout" } })
    const queryDegraded = await loadOpenLedgerRealtimeCoverage(ledger)
    expect(queryDegraded.isRealtimeEnabled).toBe(true)
    expect(queryDegraded.coverageUnavailable).toBe(true)
    expect(queryDegraded.realtimeLiveCampaignCount).toBeNull()
    expect(queryDegraded.realtimeLiveCampaignSharePercent).toBeNull()
    const degradedJson = buildOpenLedgerJsonPayload(ledger, queryDegraded)
    expect(degradedJson.realtime_reconciliation.coverage_status).toBe("unavailable")
    expect(degradedJson.summary.realtime_live_campaign_count).toBeNull()
    expect(degradedJson.summary.realtime_live_campaign_share_percent).toBeNull()
    expect(degradedJson.campaigns.find((c) => c.id === "c-live-1")?.realtime_reconcile_enabled).toBeNull()
    expect(degradedJson.campaigns.find((c) => c.id === "c-closed-1")?.realtime_reconcile_enabled).toBe(false)

    // 4. Fail-closed on missing service key without throwing
    state.throwOnDbService = true
    const keyDegraded = await loadOpenLedgerRealtimeCoverage(ledger)
    expect(keyDegraded.isRealtimeEnabled).toBe(true)
    expect(keyDegraded.coverageUnavailable).toBe(true)
    expect(keyDegraded.realtimeLiveCampaignCount).toBeNull()
    expect(keyDegraded.realtimeLiveCampaignSharePercent).toBeNull()
    expect(errSpy).toHaveBeenCalled()
  })

  it("retries public_campaign_organizers on transient socket drops and skips Postgres errors (DOS/Give#1589)", async () => {
    vi.useFakeTimers()
    try {
      let organizerAttempts = 0
      const socketErr = {
        code: "",
        message: "TypeError: fetch failed",
        details: "TypeError: fetch failed\n\nCaused by: SocketError: other side closed (UND_ERR_SOCKET)",
        hint: "",
      }
      const db = fakeDb((call) => {
        if (call.target === "public_campaigns") return { data: [makePublicRow({ id: "c1" })] }
        if (call.target === "campaigns") return { data: [makeMetaRow({ id: "c1", slug: "c1", category_id: null })] }
        if (call.target === "categories") return { data: [] }
        if (call.target === "campaign_impact_reports") return { data: [] }
        if (call.target === "rpc:public_campaign_organizers") {
          organizerAttempts += 1
          if (organizerAttempts === 1) return { data: null, error: socketErr }
          return {
            data: [
              {
                campaign_id: "c1",
                display_name: "Quỹ Bản Mây",
                kind: "organization",
                verification_status: "verified",
                handle: "quy-ban-may",
              },
            ],
          }
        }
        return { data: [] }
      })

      const pending = fetchOpenTransparencyLedger(db as unknown as Db)
      await vi.runAllTimersAsync()
      const ledger = await pending

      expect(organizerAttempts).toBe(2)
      expect(ledger.campaigns[0].organizerDisplayName).toBe("Quỹ Bản Mây")

      let pgAttempts = 0
      const pgDb = fakeDb((call) => {
        if (call.target === "public_campaigns") return { data: [makePublicRow({ id: "c1" })] }
        if (call.target === "campaigns") return { data: [makeMetaRow({ id: "c1", slug: "c1", category_id: null })] }
        if (call.target === "categories") return { data: [] }
        if (call.target === "campaign_impact_reports") return { data: [] }
        if (call.target === "rpc:public_campaign_organizers") {
          pgAttempts += 1
          return { data: null, error: { code: "42501", message: "permission denied" } }
        }
        return { data: [] }
      })
      await expect(fetchOpenTransparencyLedger(pgDb as unknown as Db)).rejects.toMatchObject({ code: "42501" })
      expect(pgAttempts).toBe(1)
    } finally {
      vi.useRealTimers()
    }
  })
})
