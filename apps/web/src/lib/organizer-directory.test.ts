import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { fakeDb, op, type Call, type Handler } from "@/test/fake-db"

import type { CampaignStatus, Db, PublicOrganizer } from "./campaigns"
import type { OrganizerDirectoryCampaignRow } from "./organizer-directory"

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
    throw new Error("dbService must never be called from organizer-directory.ts")
  },
}))

const {
  buildOrganizerDirectoryJsonLd,
  computeOrganizerDirectory,
  DEFAULT_ORGANIZER_DIRECTORY,
  fetchOrganizerDirectory,
  filterAndSortOrganizers,
  loadOrganizerDirectory,
  normalizeOrganizerSearch,
  ORGANIZER_DIRECTORY_CAMPAIGN_LIMIT,
  ORGANIZER_DIRECTORY_COLUMNS,
  ORGANIZER_DIRECTORY_DISPLAY_PAGE_SIZE,
  ORGANIZER_DIRECTORY_MAX_PAGE,
  ORGANIZER_DIRECTORY_PAGE_SIZE,
  ORGANIZER_DIRECTORY_REVALIDATE_SECONDS,
  organizerDirectoryHref,
  parseOrganizerDirectoryFilters,
  sortOrganizers,
} = await import("./organizer-directory")

function makeCampaign(overrides: Partial<OrganizerDirectoryCampaignRow> = {}): OrganizerDirectoryCampaignRow {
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

function makeOrganizer(overrides: Partial<PublicOrganizer> = {}): PublicOrganizer {
  return {
    display_name: "Quỹ Bản Mây",
    kind: "organization",
    verification_status: "verified",
    handle: "quy-ban-may",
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

describe("computeOrganizerDirectory (DOS/Give#405)", () => {
  it("groups public campaigns by navigable handle with exact scorecard/platform-stats money semantics", () => {
    const campaigns: OrganizerDirectoryCampaignRow[] = [
      makeCampaign({
        id: "c1",
        type: "give",
        status: "live",
        paid_amount: "75000000", // string bigint from PostgREST
        other_in_amount: "5000000", // organizer top-up excluded
        disbursed_amount: "20000000",
        unexplained_out_amount: "0",
        unexplained_out_count: "0",
        supporters_count: "40",
        backers_count: "99",
      }),
      makeCampaign({
        id: "c2",
        type: "give",
        status: "closed",
        paid_amount: 100_000_000,
        other_in_amount: 0,
        disbursed_amount: 80_000_000,
        unexplained_out_amount: 10_000_000,
        unexplained_out_count: 2,
        supporters_count: 60,
      }),
      makeCampaign({
        id: "c3",
        type: "back",
        status: "succeeded",
        paid_amount: 55_000_000,
        other_in_amount: 5_000_000,
        disbursed_amount: 40_000_000,
        unexplained_out_amount: 0,
        unexplained_out_count: 0,
        supporters_count: 77,
        backers_count: 25,
      }),
    ]

    const orgs = new Map<string, PublicOrganizer>([
      ["c1", makeOrganizer({ handle: "quy-ban-may", display_name: "Quỹ Bản Mây", kind: "organization" })],
      ["c2", makeOrganizer({ handle: "quy-ban-may", display_name: "Quỹ Bản Mây", kind: "organization" })],
      ["c3", makeOrganizer({ handle: "minh-anh", display_name: "Minh Anh", kind: "individual" })],
    ])

    const snapshot = computeOrganizerDirectory(campaigns, orgs, new Set(["c2", "c3"]))
    expect(snapshot.scannedCampaignCount).toBe(3)
    expect(snapshot.excludedNonVndCampaignCount).toBe(0)
    expect(snapshot.isTruncated).toBe(false)
    expect(snapshot.organizers).toHaveLength(2)

    // Default sort is transparency: Minh Anh (100%) before Quỹ Bản Mây (90%)
    expect(snapshot.organizers[0]).toEqual({
      handle: "minh-anh",
      displayName: "Minh Anh",
      kind: "individual",
      verificationStatus: "verified",
      publicCampaignCount: 1,
      liveCampaignCount: 0,
      completedCampaignCount: 1,
      giveCampaignCount: 0,
      backCampaignCount: 1,
      totalVerifiedRaisedVnd: 50_000_000,
      totalDisbursedVnd: 40_000_000,
      totalExplainedOutVnd: 40_000_000,
      totalUnexplainedOutCount: 0,
      disbursementsExplainedPercent: 100,
      publishedImpactReportCount: 1,
      totalContributorsCount: 25,
      excludedNonVndCampaignCount: 0,
    })

    expect(snapshot.organizers[1]).toEqual({
      handle: "quy-ban-may",
      displayName: "Quỹ Bản Mây",
      kind: "organization",
      verificationStatus: "verified",
      publicCampaignCount: 2,
      liveCampaignCount: 1,
      completedCampaignCount: 1,
      giveCampaignCount: 2,
      backCampaignCount: 0,
      totalVerifiedRaisedVnd: 170_000_000, // 70M + 100M
      totalDisbursedVnd: 100_000_000, // 20M + 80M
      totalExplainedOutVnd: 90_000_000, // 20M + 70M
      totalUnexplainedOutCount: 2,
      disbursementsExplainedPercent: 90,
      publishedImpactReportCount: 1,
      totalContributorsCount: 100,
      excludedNonVndCampaignCount: 0,
    })
  })

  it("excludes non-public statuses, duplicate campaign IDs, and non-navigable/reserved/null handles", () => {
    const nonPublic: CampaignStatus[] = [
      "draft",
      "in_review",
      "changes_requested",
      "approved",
      "suspended",
      "cancelled",
    ]
    const campaigns: OrganizerDirectoryCampaignRow[] = [
      ...nonPublic.map((status, idx) =>
        makeCampaign({
          id: `priv-${idx}`,
          status,
          paid_amount: 99_000_000,
        })
      ),
      makeCampaign({ id: "c-null-handle", status: "live", paid_amount: 10_000_000 }),
      makeCampaign({ id: "c-reserved-handle", status: "live", paid_amount: 10_000_000 }),
      makeCampaign({ id: "c-invalid-handle", status: "live", paid_amount: 10_000_000 }),
      makeCampaign({ id: "c-upper-handle", status: "live", paid_amount: 10_000_000 }),
      makeCampaign({ id: "c-valid", status: "live", paid_amount: 15_000_000, supporters_count: 5 }),
      makeCampaign({ id: "c-valid", status: "live", paid_amount: 15_000_000, supporters_count: 5 }), // duplicate
      makeCampaign({ id: "", status: "live", paid_amount: 20_000_000 }),
    ]

    const orgs = new Map<string, PublicOrganizer>([
      ...nonPublic.map(
        (_, idx) =>
          [`priv-${idx}`, makeOrganizer({ handle: `private-org-${idx}`, display_name: `Private Org ${idx}` })] as const
      ),
      ["c-null-handle", makeOrganizer({ handle: null })],
      ["c-reserved-handle", makeOrganizer({ handle: "admin" })],
      ["c-invalid-handle", makeOrganizer({ handle: "bad--handle" })],
      ["c-upper-handle", makeOrganizer({ handle: "UpperCase" })],
      ["c-valid", makeOrganizer({ handle: "valid-org", display_name: "Valid Org" })],
    ])

    const snapshot = computeOrganizerDirectory(campaigns, orgs, new Set(["c-valid", "priv-0"]))
    expect(snapshot.organizers.map((o) => o.handle)).toEqual(["valid-org"])
    expect(snapshot.organizers[0]?.publicCampaignCount).toBe(1)
    expect(snapshot.organizers[0]?.totalVerifiedRaisedVnd).toBe(15_000_000)
    expect(snapshot.organizers[0]?.publishedImpactReportCount).toBe(1)
  })

  it("clamps per-campaign anomalies, caps explanation percent at 99% when unexplained_out_count > 0, and returns null when totalDisbursedVnd === 0", () => {
    const campaigns: OrganizerDirectoryCampaignRow[] = [
      // Org A: other_in > paid and unexplained_out > disbursed on one campaign must not bleed into clean campaign
      makeCampaign({
        id: "a1",
        paid_amount: 1_000_000,
        other_in_amount: 5_000_000,
        disbursed_amount: 2_000_000,
        unexplained_out_amount: 5_000_000,
        unexplained_out_count: 1,
      }),
      makeCampaign({
        id: "a2",
        paid_amount: 10_000_000,
        other_in_amount: 0,
        disbursed_amount: 8_000_000,
        unexplained_out_amount: 0,
        unexplained_out_count: 0,
      }),
      // Org B: tiny unexplained amount (99.9999%) must floor & cap at 99%
      makeCampaign({
        id: "b1",
        paid_amount: 1_000_000_000,
        disbursed_amount: 1_000_000_000,
        unexplained_out_amount: 1,
        unexplained_out_count: 1,
      }),
      // Org C: 0 unexplained amount but unexplained_out_count > 0 must cap at 99%
      makeCampaign({
        id: "c1",
        paid_amount: 10_000_000,
        disbursed_amount: 10_000_000,
        unexplained_out_amount: 0,
        unexplained_out_count: 1,
      }),
      // Org D: 0 disbursed -> null percentage (never 0% or NaN)
      makeCampaign({
        id: "d1",
        paid_amount: 50_000_000,
        disbursed_amount: 0,
      }),
    ]

    const orgs = new Map<string, PublicOrganizer>([
      ["a1", makeOrganizer({ handle: "org-a", display_name: "Org A" })],
      ["a2", makeOrganizer({ handle: "org-a", display_name: "Org A" })],
      ["b1", makeOrganizer({ handle: "org-b", display_name: "Org B" })],
      ["c1", makeOrganizer({ handle: "org-c", display_name: "Org C" })],
      ["d1", makeOrganizer({ handle: "org-d", display_name: "Org D" })],
    ])

    const byHandle = new Map(computeOrganizerDirectory(campaigns, orgs, new Set()).organizers.map((o) => [o.handle, o]))
    expect(byHandle.get("org-a")?.totalVerifiedRaisedVnd).toBe(10_000_000)
    expect(byHandle.get("org-a")?.totalDisbursedVnd).toBe(10_000_000)
    expect(byHandle.get("org-a")?.totalExplainedOutVnd).toBe(8_000_000)
    expect(byHandle.get("org-a")?.disbursementsExplainedPercent).toBe(80)

    expect(byHandle.get("org-b")?.disbursementsExplainedPercent).toBe(99)
    expect(byHandle.get("org-c")?.disbursementsExplainedPercent).toBe(99)
    expect(byHandle.get("org-d")?.disbursementsExplainedPercent).toBeNull()
  })

  it("excludes non-VND campaigns from VND sums while counting them in campaign totals and scope notes", () => {
    const campaigns: OrganizerDirectoryCampaignRow[] = [
      makeCampaign({ id: "c-vnd", asset: "vnd", paid_amount: 12_000_000, disbursed_amount: 6_000_000 }),
      makeCampaign({ id: "c-usdc", asset: "USDC", paid_amount: 500, disbursed_amount: 500 }),
    ]
    const orgs = new Map<string, PublicOrganizer>([
      ["c-vnd", makeOrganizer({ handle: "global-org", display_name: "Global Org" })],
      ["c-usdc", makeOrganizer({ handle: "global-org", display_name: "Global Org" })],
    ])

    const snapshot = computeOrganizerDirectory(campaigns, orgs, new Set())
    expect(snapshot.excludedNonVndCampaignCount).toBe(1)
    expect(snapshot.organizers[0]?.publicCampaignCount).toBe(2)
    expect(snapshot.organizers[0]?.excludedNonVndCampaignCount).toBe(1)
    expect(snapshot.organizers[0]?.totalVerifiedRaisedVnd).toBe(12_000_000)
    expect(snapshot.organizers[0]?.disbursementsExplainedPercent).toBe(100)
  })
})

describe("filter, search, sort & URL helpers (DOS/Give#405)", () => {
  it("parses and builds query params cleanly with safe defaults", () => {
    expect(parseOrganizerDirectoryFilters({})).toEqual(DEFAULT_ORGANIZER_DIRECTORY)
    expect(
      parseOrganizerDirectoryFilters({
        kind: "bogus",
        activity: "ended",
        verified: "0",
        q: "   @@@   ",
        sort: "unknown",
        page: "0",
      })
    ).toEqual(DEFAULT_ORGANIZER_DIRECTORY)

    expect(
      parseOrganizerDirectoryFilters({
        verified: "false",
      }).verified
    ).toBe(false)

    expect(
      parseOrganizerDirectoryFilters({
        verified: "true",
      }).verified
    ).toBe(true)

    expect(
      parseOrganizerDirectoryFilters({
        kind: "organization",
        activity: "live",
        verified: "1",
        q: "@quy-ban-may",
        sort: "raised",
        page: "999",
      })
    ).toEqual({
      kind: "organization",
      activity: "live",
      verified: true,
      q: "quy-ban-may",
      sort: "raised",
      page: ORGANIZER_DIRECTORY_MAX_PAGE,
    })

    expect(normalizeOrganizerSearch("Quỹ Bản Mây!!")).toBe("Quỹ Bản Mây")
    expect(normalizeOrganizerSearch("---")).toBeNull()
    expect(normalizeOrganizerSearch("@---")).toBeNull()
    expect(organizerDirectoryHref(DEFAULT_ORGANIZER_DIRECTORY)).toBe("/to-chuc")
    expect(organizerDirectoryHref({ verified: true })).toBe("/to-chuc?verified=1")
    expect(organizerDirectoryHref({ verified: false })).toBe("/to-chuc")
    expect(
      organizerDirectoryHref(
        { kind: "individual", activity: "live", q: "minh", sort: "live", page: 2 },
        "nguoi-to-chuc-25"
      )
    ).toBe("/to-chuc?kind=individual&activity=live&q=minh&sort=live&page=2#nguoi-to-chuc-25")
    expect(
      organizerDirectoryHref(
        { kind: "individual", activity: "live", verified: true, q: "minh", sort: "live", page: 2 },
        "nguoi-to-chuc-25"
      )
    ).toBe("/to-chuc?kind=individual&activity=live&verified=1&q=minh&sort=live&page=2#nguoi-to-chuc-25")
  })

  it("supports diacritic-insensitive search on displayName and handle, kind/activity filters, and all 4 sort modes", () => {
    const entries = computeOrganizerDirectory(
      [
        makeCampaign({
          id: "c1",
          status: "closed",
          paid_amount: 50_000_000,
          disbursed_amount: 50_000_000,
        }),
        makeCampaign({
          id: "c2",
          status: "live",
          paid_amount: 200_000_000,
          disbursed_amount: 100_000_000,
          unexplained_out_amount: 20_000_000,
          unexplained_out_count: 1,
        }),
        makeCampaign({
          id: "c3",
          status: "live",
          paid_amount: 10_000_000,
          disbursed_amount: 0,
        }),
        makeCampaign({
          id: "c4",
          status: "live",
          paid_amount: 5_000_000,
          disbursed_amount: 0,
        }),
        makeCampaign({
          id: "c5",
          status: "closed",
          paid_amount: 5_000_000,
          disbursed_amount: 0,
        }),
      ],
      new Map([
        ["c1", makeOrganizer({ handle: "quy-doan-ket", display_name: "Quỹ Đoàn Kết", kind: "organization" })],
        ["c2", makeOrganizer({ handle: "ban-may", display_name: "Quỹ Bản Mây", kind: "organization" })],
        ["c3", makeOrganizer({ handle: "lan-phuong", display_name: "Lan Phương", kind: "individual" })],
        ["c4", makeOrganizer({ handle: "lan-phuong", display_name: "Lan Phương", kind: "individual" })],
        ["c5", makeOrganizer({ handle: "lan-phuong", display_name: "Lan Phương", kind: "individual" })],
      ]),
      new Set(["c1"])
    ).organizers

    // Search with Vietnamese đ / diacritics folded
    expect(
      filterAndSortOrganizers(entries, { kind: null, activity: "all", q: "doan ket", sort: "transparency" }).map(
        (e) => e.handle
      )
    ).toEqual(["quy-doan-ket"])

    // Search by handle
    expect(
      filterAndSortOrganizers(entries, { kind: null, activity: "all", q: "lan-phuong", sort: "transparency" }).map(
        (e) => e.handle
      )
    ).toEqual(["lan-phuong"])

    // Punctuated display name matches normalized query (e.g. "TP.HCM" -> "TP HCM") and hyphen-only q does not match all
    const punctuated = computeOrganizerDirectory(
      [makeCampaign({ id: "c-hcm" })],
      new Map([
        [
          "c-hcm",
          makeOrganizer({
            handle: "ctd-tphcm",
            display_name: "Hội Chữ Thập Đỏ (TP.HCM)",
            verification_status: "unexpected" as unknown as PublicOrganizer["verification_status"],
          }),
        ],
      ]),
      new Set()
    ).organizers
    expect(punctuated[0]?.verificationStatus).toBe("unverified")
    expect(
      filterAndSortOrganizers(punctuated, {
        kind: null,
        activity: "all",
        q: normalizeOrganizerSearch("TP.HCM"),
        sort: "transparency",
      }).map((e) => e.handle)
    ).toEqual(["ctd-tphcm"])
    expect(
      filterAndSortOrganizers(punctuated, {
        kind: null,
        activity: "all",
        q: "---",
        sort: "transparency",
      })
    ).toEqual([])

    // Kind & activity filters
    expect(
      filterAndSortOrganizers(entries, { kind: "organization", activity: "live", q: null, sort: "transparency" }).map(
        (e) => e.handle
      )
    ).toEqual(["ban-may"])

    // Verified-only filter excludes unverified, pending, and rejected entries in memory (DOS/Give#1065)
    const mixedVerification = computeOrganizerDirectory(
      [makeCampaign({ id: "v1" }), makeCampaign({ id: "v2" }), makeCampaign({ id: "v3" }), makeCampaign({ id: "v4" })],
      new Map([
        ["v1", makeOrganizer({ handle: "da-xac-minh", display_name: "Đã Xác Minh", verification_status: "verified" })],
        ["v2", makeOrganizer({ handle: "cho-duyet", display_name: "Chờ Duyệt", verification_status: "pending" })],
        [
          "v3",
          makeOrganizer({ handle: "chua-xac-minh", display_name: "Chưa Xác Minh", verification_status: "unverified" }),
        ],
        ["v4", makeOrganizer({ handle: "bi-tu-choi", display_name: "Bị Từ Chối", verification_status: "rejected" })],
      ]),
      new Set()
    ).organizers

    expect(
      filterAndSortOrganizers(mixedVerification, {
        kind: null,
        activity: "all",
        verified: true,
        q: null,
        sort: "transparency",
      }).map((e) => e.handle)
    ).toEqual(["da-xac-minh"])

    expect(
      filterAndSortOrganizers(mixedVerification, {
        kind: null,
        activity: "all",
        verified: false,
        q: null,
        sort: "transparency",
      })
    ).toHaveLength(4)

    // All 4 sorts
    expect(sortOrganizers(entries, "transparency").map((e) => e.handle)).toEqual([
      "quy-doan-ket", // 100%
      "ban-may", // 80%
      "lan-phuong", // null
    ])
    expect(sortOrganizers(entries, "raised").map((e) => e.handle)).toEqual([
      "ban-may", // 200M
      "quy-doan-ket", // 50M
      "lan-phuong", // 20M
    ])
    expect(sortOrganizers(entries, "live").map((e) => e.handle)).toEqual([
      "lan-phuong", // 2 live
      "ban-may", // 1 live
      "quy-doan-ket", // 0 live
    ])
    expect(sortOrganizers(entries, "campaigns").map((e) => e.handle)).toEqual([
      "lan-phuong", // 3 campaigns
      "quy-doan-ket", // 1 campaign (1 completed)
      "ban-may", // 1 campaign (0 completed)
    ])
  })
})

describe("fetchOrganizerDirectory & loadOrganizerDirectory (DOS/Give#405)", () => {
  it("uses anonymous dbAs() only, explicit non-PII columns, public_campaign_organizers RPC, and published impact reports", async () => {
    state.handler = (call) => {
      if (call.target === "public_campaigns") {
        return {
          data: [
            makeCampaign({
              id: "c-1",
              paid_amount: 30_000_000,
              other_in_amount: 2_000_000,
              disbursed_amount: 10_000_000,
              supporters_count: 15,
            }),
          ],
        }
      }
      if (call.target === "rpc:public_campaign_organizers") {
        return {
          data: [
            {
              campaign_id: "c-1",
              display_name: "Quỹ Bản Mây",
              kind: "organization",
              verification_status: "verified",
              handle: "quy-ban-may",
            },
          ],
        }
      }
      if (call.target === "campaign_impact_reports") {
        return { data: [{ campaign_id: "c-1" }] }
      }
      return undefined
    }

    const snapshot = await loadOrganizerDirectory()

    expect(state.dbAsArgs).toEqual([[]])
    expect(state.dbServiceCalled).toBe(false)
    expect(state.calls.some((c) => c.target === "organizers")).toBe(false)

    const campaignsCall = state.calls.find((c) => c.target === "public_campaigns")
    expect(campaignsCall?.ops).toEqual([
      ["select", ORGANIZER_DIRECTORY_COLUMNS],
      ["in", "status", ["live", "settling", "succeeded", "failed", "closed"]],
      ["order", "id", { ascending: true }],
      ["range", 0, ORGANIZER_DIRECTORY_PAGE_SIZE - 1],
    ])
    expect(snapshot?.organizers).toHaveLength(1)
    expect(snapshot?.organizers[0]?.totalVerifiedRaisedVnd).toBe(28_000_000)
    expect(snapshot?.organizers[0]?.publishedImpactReportCount).toBe(1)
    expect(snapshot?.isTruncated).toBe(false)
    expect(snapshot?.generatedAt).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/)
  })

  it("paginates up to maxRows, handles PGRST103 cleanly, and marks isTruncated accurately", async () => {
    const exactRows = Array.from({ length: 4 }, (_, i) =>
      makeCampaign({
        id: `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`,
        paid_amount: 1_000_000,
      })
    )

    const buildDb = (dataset: OrganizerDirectoryCampaignRow[], pgrst103OutOfBounds = false) => {
      const calls: Call[] = []
      const db = fakeDb((call) => {
        if (call.target === "public_campaigns") {
          const [from, to] = (op(call, "range") as [number, number]) ?? [0, 1]
          if (pgrst103OutOfBounds && from >= dataset.length) {
            return { error: { code: "PGRST103", message: "Requested range not satisfiable" } }
          }
          return { data: dataset.slice(from, to + 1) }
        }
        if (call.target === "rpc:public_campaign_organizers") {
          const ids = ((op(call, "args")?.[0] as { p_campaign_ids?: string[] })?.p_campaign_ids ?? []) as string[]
          return {
            data: ids.map((id) => ({
              campaign_id: id,
              display_name: "Org",
              kind: "organization",
              verification_status: "verified",
              handle: "org-one",
            })),
          }
        }
        if (call.target === "campaign_impact_reports") return { data: [] }
        return undefined
      }, calls)
      return { db: db as unknown as Db, calls }
    }

    // Exact match with PGRST103 on probe -> not truncated
    const exact = buildDb(exactRows, true)
    const exactResult = await fetchOrganizerDirectory(exact.db, { pageSize: 2, maxRows: 4 })
    expect(exactResult.scannedCampaignCount).toBe(4)
    expect(exactResult.isTruncated).toBe(false)

    // Extra row beyond maxRows -> truncated = true
    const extra = buildDb(
      [...exactRows, makeCampaign({ id: "00000000-0000-4000-8000-000000000004", paid_amount: 1_000_000 })],
      false
    )
    const extraResult = await fetchOrganizerDirectory(extra.db, { pageSize: 2, maxRows: 4 })
    expect(extraResult.scannedCampaignCount).toBe(4)
    expect(extraResult.isTruncated).toBe(true)
  })

  it("chunks public_campaign_organizers RPC and impact reports in batches of <= 100 IDs", async () => {
    const rows = Array.from({ length: 205 }, (_, i) =>
      makeCampaign({ id: `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`, paid_amount: 100_000 })
    )
    const calls: Call[] = []
    const db = fakeDb((call) => {
      if (call.target === "public_campaigns") return { data: rows }
      if (call.target === "rpc:public_campaign_organizers") {
        const ids = ((op(call, "args")?.[0] as { p_campaign_ids?: string[] })?.p_campaign_ids ?? []) as string[]
        return {
          data: ids.map((id) => ({
            campaign_id: id,
            display_name: "Shared Org",
            kind: "organization",
            verification_status: "verified",
            handle: "shared-org",
          })),
        }
      }
      if (call.target === "campaign_impact_reports") return { data: [] }
      return undefined
    }, calls)

    const result = await fetchOrganizerDirectory(db as unknown as Db)
    const rpcCalls = calls.filter((c) => c.target === "rpc:public_campaign_organizers")
    expect(rpcCalls).toHaveLength(3)
    expect(
      rpcCalls.map((c) => ((op(c, "args")?.[0] as { p_campaign_ids?: string[] })?.p_campaign_ids ?? []).length)
    ).toEqual([100, 100, 5])
    expect(result.organizers[0]?.publicCampaignCount).toBe(205)
  })

  it("configures 300s unstable_cache with 5000 row cap and NEVER caches failed RPC/DB reads (fails open to null)", async () => {
    expect(ORGANIZER_DIRECTORY_PAGE_SIZE).toBe(1000)
    expect(ORGANIZER_DIRECTORY_CAMPAIGN_LIMIT).toBe(5000)
    expect(ORGANIZER_DIRECTORY_REVALIDATE_SECONDS).toBe(300)
    expect(ORGANIZER_DIRECTORY_DISPLAY_PAGE_SIZE).toBe(24)
    expect(state.cacheConfigs).toContainEqual({
      keyParts: ["give-organizer-directory-v2"],
      options: { revalidate: 300 },
    })

    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {})

    // 1) public_campaigns error -> rejects inside cache, loadOrganizerDirectory returns null
    state.handler = (call) => {
      if (call.target === "public_campaigns") return { error: { code: "57014", message: "timeout" } }
      return undefined
    }
    expect(await loadOrganizerDirectory()).toBeNull()

    // 2) public_campaign_organizers RPC error -> MUST throw (never cache empty directory!), returns null
    state.handler = (call) => {
      if (call.target === "public_campaigns") return { data: [makeCampaign({ id: "c-1" })] }
      if (call.target === "rpc:public_campaign_organizers") return { error: { code: "PGRST202", message: "rpc down" } }
      if (call.target === "campaign_impact_reports") return { data: [] }
      return undefined
    }
    expect(await loadOrganizerDirectory()).toBeNull()

    // 3) campaign_impact_reports error -> fails open to null without caching 0 counts
    state.handler = (call) => {
      if (call.target === "public_campaigns") return { data: [makeCampaign({ id: "c-1" })] }
      if (call.target === "rpc:public_campaign_organizers") {
        return {
          data: [
            {
              campaign_id: "c-1",
              display_name: "Org",
              kind: "organization",
              verification_status: "verified",
              handle: "org-one",
            },
          ],
        }
      }
      if (call.target === "campaign_impact_reports") return { error: { code: "57014", message: "timeout" } }
      return undefined
    }
    expect(await loadOrganizerDirectory()).toBeNull()

    // 4) dbAs() throws (missing env)
    state.throwOnDbAs = true
    expect(await loadOrganizerDirectory()).toBeNull()
    expect(warnSpy).toHaveBeenCalledTimes(4)
  })

  it("builds CollectionPage/ItemList JSON-LD with public profile fields only", () => {
    const entries = computeOrganizerDirectory(
      [makeCampaign({ id: "c1" }), makeCampaign({ id: "c2" })],
      new Map([
        ["c1", makeOrganizer({ handle: "quy-ban-may", display_name: "Quỹ Bản Mây", kind: "organization" })],
        ["c2", makeOrganizer({ handle: "minh-anh", display_name: "Minh Anh", kind: "individual" })],
      ]),
      new Set()
    ).organizers

    const jsonLd = buildOrganizerDirectoryJsonLd({ origin: "https://give.vn/", organizers: entries })
    expect(jsonLd).toEqual({
      "@context": "https://schema.org",
      "@type": "CollectionPage",
      name: "Người tổ chức minh bạch · Give",
      description: "Tìm kiếm, lọc và so sánh các tổ chức và cá nhân công khai sao kê minh bạch từng đồng trên Give.",
      url: "https://give.vn/to-chuc",
      mainEntity: {
        "@type": "ItemList",
        numberOfItems: 2,
        itemListElement: [
          {
            "@type": "ListItem",
            position: 1,
            url: "https://give.vn/u/minh-anh",
            item: {
              "@type": "Person",
              name: "Minh Anh",
              alternateName: "@minh-anh",
              url: "https://give.vn/u/minh-anh",
            },
          },
          {
            "@type": "ListItem",
            position: 2,
            url: "https://give.vn/u/quy-ban-may",
            item: {
              "@type": "Organization",
              name: "Quỹ Bản Mây",
              alternateName: "@quy-ban-may",
              url: "https://give.vn/u/quy-ban-may",
            },
          },
        ],
      },
    })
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
        if (call.target === "public_campaigns") return { data: [makeCampaign({ id: "c1" })] }
        if (call.target === "campaign_impact_reports") return { data: [] }
        if (call.target === "rpc:public_campaign_organizers") {
          organizerAttempts += 1
          if (organizerAttempts === 1) return { data: null, error: socketErr }
          return {
            data: [{ campaign_id: "c1", ...makeOrganizer({ handle: "quy-ban-may" }) }],
          }
        }
        return { data: [] }
      })

      const pending = fetchOrganizerDirectory(db as unknown as Db)
      await vi.runAllTimersAsync()
      const snapshot = await pending

      expect(organizerAttempts).toBe(2)
      expect(snapshot.organizers.map((o) => o.handle)).toEqual(["quy-ban-may"])

      let pgAttempts = 0
      const pgDb = fakeDb((call) => {
        if (call.target === "public_campaigns") return { data: [makeCampaign({ id: "c1" })] }
        if (call.target === "campaign_impact_reports") return { data: [] }
        if (call.target === "rpc:public_campaign_organizers") {
          pgAttempts += 1
          return { data: null, error: { code: "57014", message: "statement timeout" } }
        }
        return { data: [] }
      })
      await expect(fetchOrganizerDirectory(pgDb as unknown as Db)).rejects.toMatchObject({ code: "57014" })
      expect(pgAttempts).toBe(1)
    } finally {
      vi.useRealTimers()
    }
  })
})
