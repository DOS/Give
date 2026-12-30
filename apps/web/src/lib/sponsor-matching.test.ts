import { readFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

import { describe, expect, it, vi } from "vitest"

import { fakeDb, op, type Call } from "@/test/fake-db"

import {
  computePublicCsrShowcase,
  computeSponsorMatchPreview,
  formatSponsorMatchRatio,
  getSponsorMatchWindowState,
  isSponsorMatchOpen,
  listPublicCampaignSponsorMatches,
  parsePublicSponsorMatchRow,
  partitionSponsorMatches,
  sanitizeSponsorExternalUrl,
  sanitizeSponsorLogoUrl,
  SPONSOR_MATCH_BADGE_REVALIDATE_SECONDS,
  SPONSOR_MATCH_BATCH_CONCURRENCY,
  SPONSOR_MATCH_SHOWCASE_REVALIDATE_SECONDS,
  sponsorMatchStatusMeta,
  sponsorMonogram,
  summarizeCampaignSponsorMatchBadge,
  type PublicCampaignSponsorMatch,
} from "./sponsor-matching"
import {
  fetchPublicCampaignSponsorMatchesStrict,
  fetchPublicCsrShowcaseStrict,
  fetchPublicSponsorMatchBadgesStrict,
  filterSponsorMatchCandidateIds,
  listPublicSponsorMatchBadges,
  loadPublicCsrShowcase,
} from "./sponsor-matching.server"

const CAMPAIGN_ID = "33333333-3333-4333-8333-333333333333"
const MATCH_ID_1 = "11111111-1111-4111-8111-111111111111"
const MATCH_ID_2 = "22222222-2222-4222-8222-222222222222"

function rawRow(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: MATCH_ID_1,
    campaign_id: CAMPAIGN_ID,
    sponsor_name: "Công ty Cổ phần Ánh Dương",
    sponsor_tagline: "Chung tay xây dựng lớp học vùng cao",
    sponsor_website_url: "https://anhduong.vn/csr",
    sponsor_logo_url: "https://cdn.anhduong.vn/brand/logo.png",
    ratio_num: 1,
    ratio_den: 1,
    match_cap_vnd: "50000000",
    starts_at: "2026-11-01T00:00:00.000Z",
    ends_at: "2099-12-31T23:59:59.000Z",
    status: "active",
    eligible_community_vnd: "18000000",
    matched_commitment_vnd: "18000000",
    remaining_cap_vnd: "32000000",
    verified_amount_vnd: null,
    eligible_at_fulfillment_vnd: null,
    fulfilled_at: null,
    settlement_booked_at: null,
    ...overrides,
  }
}

describe("sanitizeSponsorExternalUrl (DOS/Give#490)", () => {
  it("accepts valid public https URLs up to 300 chars", () => {
    expect(sanitizeSponsorExternalUrl("https://anhduong.vn/csr?ref=give")).toBe("https://anhduong.vn/csr?ref=give")
    expect(sanitizeSponsorExternalUrl("  https://Example.COM/about  ")).toBe("https://example.com/about")
    expect(sanitizeSponsorExternalUrl("https://example.com:443/path")).toBe("https://example.com/path")
    expect(sanitizeSponsorExternalUrl("https://xn--vitnam-8va.vn/")).toBe("https://xn--vitnam-8va.vn/")
  })

  it.each([
    null,
    undefined,
    "",
    "   ",
    "http://anhduong.vn",
    "javascript:alert(1)",
    "data:text/html,<script>alert(1)</script>",
    "ftp://files.example.com",
    "https://localhost/test",
    "https://sub.localhost/test",
    "https://printer.local/test",
    "https://service.internal/test",
    "https://127.0.0.1/test",
    "https://10.0.0.1/test",
    "https://[::1]/test",
    "https://2130706433/test",
    "https://0x7f000001/test",
    "https://intranet/path",
    "https://user:pass@anhduong.vn/csr",
    "https://user@anhduong.vn/csr",
    "https://anhduong.vn:8443/csr",
    "https://anhduong.vn/a\nb",
    "https://anhduong.vn/a\x00b",
    "https://anhduong.vn/has space",
    `https://anhduong.vn/${"a".repeat(290)}`,
  ])("rejects unsafe or invalid website URL: %j", (bad) => {
    expect(sanitizeSponsorExternalUrl(bad)).toBeNull()
  })
})

describe("sanitizeSponsorLogoUrl (DOS/Give#490)", () => {
  it("accepts valid raster https logo URLs up to 500 chars", () => {
    const longPath = `https://cdn.anhduong.vn/assets/${"a".repeat(420)}.webp`
    expect(longPath.length).toBeGreaterThan(300)
    expect(longPath.length).toBeLessThanOrEqual(500)
    expect(sanitizeSponsorLogoUrl(longPath)).toBe(longPath)
    expect(sanitizeSponsorLogoUrl("https://cdn.anhduong.vn/logo.png?w=128")).toBe(
      "https://cdn.anhduong.vn/logo.png?w=128"
    )
  })

  it.each([
    "https://cdn.anhduong.vn/logo.svg",
    "https://cdn.anhduong.vn/logo.SVG?v=2",
    "https://cdn.anhduong.vn/logo.svgz",
    "https://cdn.anhduong.vn/logo.%73vg",
    "https://cdn.anhduong.vn/svg/brand-mark",
    "https://cdn.anhduong.vn/image?format=svg",
    "https://cdn.anhduong.vn/image?fm=svg&w=100",
    "https://cdn.anhduong.vn/f_svg/brand.png",
    "https://cdn.anhduong.vn/render?type=image/svg+xml",
    "http://cdn.anhduong.vn/logo.png",
    "https://127.0.0.1/logo.png",
    "https://localhost/logo.png",
    "https://user:pass@cdn.anhduong.vn/logo.png",
    `https://cdn.anhduong.vn/${"a".repeat(490)}.png`,
  ])("rejects SVG or unsafe logo URL: %j", (bad) => {
    expect(sanitizeSponsorLogoUrl(bad)).toBeNull()
  })
})

describe("computeSponsorMatchPreview (DOS/Give#490)", () => {
  it("computes exact 1:1 matching and caps strictly at remainingCapVnd", () => {
    expect(computeSponsorMatchPreview(200_000, 5_000_000)).toEqual({
      donationVnd: 200_000,
      sponsorMatchVnd: 200_000,
      totalImpactVnd: 400_000,
      cappedByRemaining: false,
    })

    expect(computeSponsorMatchPreview(1_000_000, 350_000)).toEqual({
      donationVnd: 1_000_000,
      sponsorMatchVnd: 350_000,
      totalImpactVnd: 1_350_000,
      cappedByRemaining: true,
    })

    expect(computeSponsorMatchPreview(500_000, 0)).toEqual({
      donationVnd: 500_000,
      sponsorMatchVnd: 0,
      totalImpactVnd: 500_000,
      cappedByRemaining: true,
    })
  })

  it("uses integer floor math for custom ratios and clamps negative/NaN/Infinity inputs to 0", () => {
    // 1:2 ratio: floor(333 / 2) = 166
    expect(computeSponsorMatchPreview(333, 1_000_000, 1, 2)).toEqual({
      donationVnd: 333,
      sponsorMatchVnd: 166,
      totalImpactVnd: 499,
      cappedByRemaining: false,
    })

    // 2:1 ratio capped by remaining
    expect(computeSponsorMatchPreview(200_000, 300_000, 2, 1)).toEqual({
      donationVnd: 200_000,
      sponsorMatchVnd: 300_000,
      totalImpactVnd: 500_000,
      cappedByRemaining: true,
    })

    expect(computeSponsorMatchPreview(-50_000, 1_000_000)).toEqual({
      donationVnd: 0,
      sponsorMatchVnd: 0,
      totalImpactVnd: 0,
      cappedByRemaining: false,
    })

    expect(computeSponsorMatchPreview(Number.NaN, Number.POSITIVE_INFINITY)).toEqual({
      donationVnd: 0,
      sponsorMatchVnd: 0,
      totalImpactVnd: 0,
      cappedByRemaining: false,
    })

    expect(computeSponsorMatchPreview(100_000, -100)).toEqual({
      donationVnd: 100_000,
      sponsorMatchVnd: 0,
      totalImpactVnd: 100_000,
      cappedByRemaining: true,
    })

    expect(computeSponsorMatchPreview(100_000, 500_000, 1, 0)).toEqual({
      donationVnd: 100_000,
      sponsorMatchVnd: 0,
      totalImpactVnd: 100_000,
      cappedByRemaining: false,
    })
  })
})

describe("sponsorMonogram, formatSponsorMatchRatio, and sponsorMatchStatusMeta", () => {
  it("produces clean 1-2 uppercase initials safely for Vietnamese & Unicode strings", () => {
    expect(sponsorMonogram("Viettel")).toBe("V")
    expect(sponsorMonogram("Quỹ Ánh Dương")).toBe("QD")
    expect(sponsorMonogram("đồng hành xanh")).toBe("ĐX")
    expect(sponsorMonogram("  Công ty (ABC)  ")).toBe("CA")
    expect(sponsorMonogram("🌱 Bản Xanh")).toBe("BX")
    expect(sponsorMonogram("🌱")).toBe("🌱")
    expect(sponsorMonogram("𠀀 Quỹ Mùa Xuân")).toBe("𠀀X")
    expect(sponsorMonogram("   ")).toBe("DN")
  })

  it("formats ratios and returns clear Vietnamese status metadata", () => {
    expect(formatSponsorMatchRatio(1, 1)).toBe("1:1")
    expect(formatSponsorMatchRatio(2, 1)).toBe("2:1")
    expect(formatSponsorMatchRatio(0, -1)).toBe("1:1")

    expect(sponsorMatchStatusMeta("active")).toMatchObject({ label: "Đang tài trợ đối ứng 1:1", tone: "brand" })
    expect(sponsorMatchStatusMeta("paused")).toMatchObject({ label: "Tạm dừng nhận đối ứng", tone: "warning" })
    expect(sponsorMatchStatusMeta("closed_pending_transfer")).toMatchObject({
      label: "Đã chốt đợt · chờ doanh nghiệp chuyển khoản",
      tone: "info",
    })
    expect(sponsorMatchStatusMeta("fulfilled")).toMatchObject({ label: "Đã đối soát sao kê", tone: "brand" })
  })
})

describe("parsePublicSponsorMatchRow, partitionSponsorMatches, and listPublicCampaignSponsorMatches", () => {
  it("normalizes PostgREST stringified bigints and strips unsafe URLs", () => {
    const parsed = parsePublicSponsorMatchRow(
      rawRow({
        sponsor_website_url: "javascript:alert(1)",
        sponsor_logo_url: "https://cdn.anhduong.vn/logo.svg",
        verified_amount_vnd: "45000000",
        eligible_at_fulfillment_vnd: "48000000",
        status: "fulfilled",
        fulfilled_at: "2026-12-01T10:00:00.000Z",
        settlement_booked_at: "2026-12-01T08:00:00.000Z",
      })
    )

    expect(parsed).toEqual({
      id: MATCH_ID_1,
      campaign_id: CAMPAIGN_ID,
      sponsor_name: "Công ty Cổ phần Ánh Dương",
      sponsor_tagline: "Chung tay xây dựng lớp học vùng cao",
      sponsor_website_url: null,
      sponsor_logo_url: null,
      ratio_num: 1,
      ratio_den: 1,
      match_cap_vnd: 50_000_000,
      starts_at: "2026-11-01T00:00:00.000Z",
      ends_at: "2099-12-31T23:59:59.000Z",
      status: "fulfilled",
      eligible_community_vnd: 18_000_000,
      matched_commitment_vnd: 18_000_000,
      remaining_cap_vnd: 32_000_000,
      verified_amount_vnd: 45_000_000,
      eligible_at_fulfillment_vnd: 48_000_000,
      fulfilled_at: "2026-12-01T10:00:00.000Z",
      settlement_booked_at: "2026-12-01T08:00:00.000Z",
    })

    expect(parsePublicSponsorMatchRow(null)).toBeNull()
    expect(parsePublicSponsorMatchRow(rawRow({ status: "draft" }))).toBeNull()
    expect(parsePublicSponsorMatchRow(rawRow({ sponsor_name: "  " }))).toBeNull()

    // Null/malformed remaining_cap_vnd fails closed to 0 for donor flows while flagging remaining_cap_known: false (DOS/Give#955)
    expect(
      parsePublicSponsorMatchRow(
        rawRow({
          match_cap_vnd: "50000000",
          matched_commitment_vnd: "18000000",
          remaining_cap_vnd: null,
        })
      )
    ).toMatchObject({
      remaining_cap_vnd: 0,
      remaining_cap_known: false,
    })
    expect(
      parsePublicSponsorMatchRow(
        rawRow({
          match_cap_vnd: "50000000",
          matched_commitment_vnd: "18000000",
          remaining_cap_vnd: "not-a-number",
        })
      )
    ).toMatchObject({
      remaining_cap_vnd: 0,
      remaining_cap_known: false,
    })
    // Explicit 0 / "0" remaining_cap_vnd is preserved verbatim and stays known (remaining_cap_known omitted)
    const explicitZero = parsePublicSponsorMatchRow(
      rawRow({
        match_cap_vnd: "50000000",
        matched_commitment_vnd: "18000000",
        remaining_cap_vnd: "0",
      })
    )
    expect(explicitZero?.remaining_cap_vnd).toBe(0)
    expect(explicitZero?.remaining_cap_known).toBeUndefined()
  })

  it("partitions matches prioritizing open active > exhausted active > paused > closed_pending_transfer > fulfilled (DOS/Give#935)", () => {
    const fulfilled = parsePublicSponsorMatchRow(rawRow({ id: MATCH_ID_1, status: "fulfilled" }))!
    const active = parsePublicSponsorMatchRow(rawRow({ id: MATCH_ID_2, status: "active" }))!

    const result = partitionSponsorMatches([fulfilled, active])
    expect(result.primary?.id).toBe(MATCH_ID_2)
    expect(result.others.map((m) => m.id)).toEqual([MATCH_ID_1])
    expect(partitionSponsorMatches([])).toEqual({ primary: null, others: [] })

    const exhaustedActive = parsePublicSponsorMatchRow(
      rawRow({
        id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
        status: "active",
        match_cap_vnd: "50000000",
        matched_commitment_vnd: "50000000",
        remaining_cap_vnd: "0",
      })
    )!
    const openActive = parsePublicSponsorMatchRow(
      rawRow({
        id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
        status: "active",
        match_cap_vnd: "30000000",
        matched_commitment_vnd: "10000000",
        remaining_cap_vnd: "20000000",
      })
    )!
    const openActiveSecond = parsePublicSponsorMatchRow(
      rawRow({
        id: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
        status: "active",
        match_cap_vnd: "20000000",
        matched_commitment_vnd: "5000000",
        remaining_cap_vnd: "15000000",
      })
    )!
    const paused = parsePublicSponsorMatchRow(rawRow({ id: "dddddddd-dddd-4ddd-8ddd-dddddddddddd", status: "paused" }))!
    const closedPending = parsePublicSponsorMatchRow(
      rawRow({ id: "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee", status: "closed_pending_transfer" })
    )!

    // Mixed active rounds: prefers open active (remaining_cap_vnd > 0) even when exhausted active precedes it.
    const mixedActive = partitionSponsorMatches([exhaustedActive, openActive, openActiveSecond])
    expect(mixedActive.primary?.id).toBe(openActive.id)
    expect(mixedActive.others.map((m) => m.id)).toEqual([exhaustedActive.id, openActiveSecond.id])

    // Single exhausted active round still returns as primary.
    expect(partitionSponsorMatches([exhaustedActive])).toEqual({ primary: exhaustedActive, others: [] })

    // Exhausted active still ranks ahead of paused / closed_pending_transfer / fulfilled.
    const exhaustedVsNonActive = partitionSponsorMatches([fulfilled, closedPending, paused, exhaustedActive])
    expect(exhaustedVsNonActive.primary?.id).toBe(exhaustedActive.id)
    expect(exhaustedVsNonActive.others.map((m) => m.id)).toEqual([fulfilled.id, closedPending.id, paused.id])

    // Preserves paused > closed_pending_transfer > fulfilled when no active rounds exist.
    expect(partitionSponsorMatches([fulfilled, closedPending, paused]).primary?.id).toBe(paused.id)
    expect(partitionSponsorMatches([fulfilled, closedPending]).primary?.id).toBe(closedPending.id)
  })

  it("calls list_public_campaign_sponsor_matches RPC and degrades cleanly on error", async () => {
    const calls: Call[] = []
    const okDb = fakeDb(() => ({ data: [rawRow(), { bad: true }] }), calls)

    const matches = await listPublicCampaignSponsorMatches(okDb as never, CAMPAIGN_ID)
    expect(calls).toHaveLength(1)
    expect(calls[0].target).toBe("rpc:list_public_campaign_sponsor_matches")
    expect(op(calls[0], "args")).toEqual([{ p_campaign_id: CAMPAIGN_ID }])
    expect(matches).toHaveLength(1)
    expect(matches[0].match_cap_vnd).toBe(50_000_000)

    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {})
    try {
      const errDb = fakeDb(() => ({ error: { code: "57014", message: "timeout secret detail" } }))
      const fallback: PublicCampaignSponsorMatch[] = await listPublicCampaignSponsorMatches(errDb as never, CAMPAIGN_ID)
      expect(fallback).toEqual([])
      expect(errorSpy).toHaveBeenCalledWith("sponsor-matching: list_public_campaign_sponsor_matches failed", {
        code: "57014",
      })
    } finally {
      errorSpy.mockRestore()
    }
  })
})

describe("batch sponsor match badges & live CSR showcase (DOS/Give#901)", () => {
  it("filterSponsorMatchCandidateIds keeps only deduplicated sorted public give campaign IDs", () => {
    const ids = filterSponsorMatchCandidateIds([
      { id: "c-live-b", type: "give", status: "live" },
      { id: "c-back", type: "back", status: "live" },
      { id: "c-prelaunch", type: "give", status: "approved" },
      { id: "c-draft", type: "give", status: "draft" },
      { id: "c-suspended", type: "give", status: "suspended" },
      { id: "c-live-a", type: "give", status: "live" },
      { id: "c-live-b", type: "give", status: "live" },
      { id: "c-closed", type: "give", status: "closed" },
      { id: "  ", type: "give", status: "live" },
    ])
    // Preserves caller display order (c-live-b appeared first above).
    expect(ids).toEqual(["c-live-b", "c-live-a", "c-closed"])
    // Caps to maxIds in caller order so top visible cards are never evicted by lexicographic UUIDs.
    expect(
      filterSponsorMatchCandidateIds(
        [
          { id: "z-top-card", type: "give", status: "live" },
          { id: "m-second-card", type: "give", status: "live" },
          { id: "a-tail-card", type: "give", status: "live" },
        ],
        2
      )
    ).toEqual(["z-top-card", "m-second-card"])
    expect(filterSponsorMatchCandidateIds([{ id: "c-back", type: "back", status: "live" }])).toEqual([])
  })

  it("keeps sponsor-matching.ts client-bundle-safe and guards sponsor-matching.server.ts with server-only", () => {
    const dir = dirname(fileURLToPath(import.meta.url))
    const pureSource = readFileSync(join(dir, "sponsor-matching.ts"), "utf8")
    const serverSource = readFileSync(join(dir, "sponsor-matching.server.ts"), "utf8")

    expect(serverSource).toMatch(/^import "server-only"/m)
    expect(pureSource).not.toMatch(/next\/cache/)
    expect(pureSource).not.toMatch(/^\s*import\s+(?!type\b)[^;]*from\s+["']\.\/campaigns["']/m)
    expect(pureSource).not.toMatch(/import ["']server-only["']/)
  })

  it("summarizeCampaignSponsorMatchBadge computes active & fulfilled badge summaries accurately", () => {
    expect(summarizeCampaignSponsorMatchBadge([])).toBeNull()

    const active = parsePublicSponsorMatchRow(
      rawRow({ id: MATCH_ID_1, status: "active", sponsor_name: "Công ty Ánh Dương", match_cap_vnd: "50000000" })
    )!
    const fulfilled = parsePublicSponsorMatchRow(
      rawRow({
        id: MATCH_ID_2,
        status: "fulfilled",
        sponsor_name: "Tập đoàn Sao Mai",
        match_cap_vnd: "80000000",
        verified_amount_vnd: "75000000",
        eligible_at_fulfillment_vnd: "75000000",
        fulfilled_at: "2026-12-01T00:00:00.000Z",
      })
    )!

    // Active match takes priority; cap comes from active matches while sponsorCount counts distinct sponsors.
    expect(summarizeCampaignSponsorMatchBadge([fulfilled, active])).toEqual({
      ratioLabel: "1:1",
      maxCapVnd: 50_000_000,
      sponsorCount: 2,
      isActive: true,
    })

    // Fulfilled-only match marks isActive = false so discovery cards do not advertise an inactive match as live.
    expect(summarizeCampaignSponsorMatchBadge([fulfilled])).toEqual({
      ratioLabel: "1:1",
      maxCapVnd: 80_000_000,
      sponsorCount: 1,
      isActive: false,
    })

    // Exhausted active round (remaining_cap_vnd === 0) MUST NOT set isActive: true (DOS/Give#914).
    const exhaustedActive = parsePublicSponsorMatchRow(
      rawRow({
        id: MATCH_ID_1,
        status: "active",
        sponsor_name: "Công ty Ánh Dương",
        ratio_num: 2,
        ratio_den: 1,
        match_cap_vnd: "90000000",
        matched_commitment_vnd: "90000000",
        remaining_cap_vnd: "0",
      })
    )!
    expect(summarizeCampaignSponsorMatchBadge([exhaustedActive])).toEqual({
      ratioLabel: "2:1",
      maxCapVnd: 90_000_000,
      sponsorCount: 1,
      isActive: false,
    })

    // When an exhausted active round precedes a still-open active round, isActive is true and cap/ratio use the open round.
    const openActive = parsePublicSponsorMatchRow(
      rawRow({
        id: MATCH_ID_2,
        status: "active",
        sponsor_name: "Tập đoàn Sao Mai",
        ratio_num: 1,
        ratio_den: 1,
        match_cap_vnd: "30000000",
        matched_commitment_vnd: "10000000",
        remaining_cap_vnd: "20000000",
      })
    )!
    expect(summarizeCampaignSponsorMatchBadge([exhaustedActive, openActive])).toEqual({
      ratioLabel: "1:1",
      maxCapVnd: 30_000_000,
      sponsorCount: 2,
      isActive: true,
    })
  })

  it("fetchPublicCampaignSponsorMatchesStrict parses rows, skips blank IDs, and propagates RPC errors (DOS/Give#914)", async () => {
    const blankCalls: Call[] = []
    const blankDb = fakeDb(() => ({ data: [rawRow()] }), blankCalls)
    expect(await fetchPublicCampaignSponsorMatchesStrict(blankDb as never, "   ")).toEqual([])
    expect(blankCalls).toHaveLength(0)

    const okCalls: Call[] = []
    const okDb = fakeDb(() => ({ data: [rawRow(), { bad: true }] }), okCalls)
    const rows = await fetchPublicCampaignSponsorMatchesStrict(okDb as never, CAMPAIGN_ID)
    expect(okCalls).toHaveLength(1)
    expect(okCalls[0].target).toBe("rpc:list_public_campaign_sponsor_matches")
    expect(rows).toHaveLength(1)
    expect(rows[0].id).toBe(MATCH_ID_1)

    const errDb = fakeDb(() => ({ error: { code: "57014", message: "statement timeout" } }))
    await expect(fetchPublicCampaignSponsorMatchesStrict(errDb as never, CAMPAIGN_ID)).rejects.toMatchObject({
      code: "57014",
    })
  })

  it("listPublicSponsorMatchBadges skips DB on empty input, enforces concurrency cap <= 6, and fails closed on DB error", async () => {
    const emptyCalls: Call[] = []
    const emptyDb = fakeDb(() => ({ data: [] }), emptyCalls)
    expect((await listPublicSponsorMatchBadges(emptyDb as never, [], { useCache: false })).size).toBe(0)
    expect(emptyCalls).toHaveLength(0)

    // Verify bounded concurrency <= SPONSOR_MATCH_BATCH_CONCURRENCY (6) across 10 unique IDs + duplicates.
    let inFlight = 0
    let maxInFlight = 0
    const seenIds: string[] = []
    const ids = Array.from({ length: 10 }, (_, idx) => `00000000-0000-4000-8000-${String(idx + 1).padStart(12, "0")}`)
    const slowDb = {
      rpc: (_fn: string, args: { p_campaign_id: string }) => {
        inFlight += 1
        maxInFlight = Math.max(maxInFlight, inFlight)
        seenIds.push(args.p_campaign_id)
        return new Promise((resolve) => {
          setTimeout(() => {
            inFlight -= 1
            if (args.p_campaign_id === ids[0]) {
              resolve({ data: [rawRow({ campaign_id: ids[0], status: "active" })], error: null })
            } else {
              resolve({ data: [], error: null })
            }
          }, 5)
        })
      },
    }

    const badges = await listPublicSponsorMatchBadges(slowDb as never, [...ids, ids[0], ids[1]], { useCache: false })
    expect(seenIds).toHaveLength(10)
    expect(maxInFlight).toBeLessThanOrEqual(SPONSOR_MATCH_BATCH_CONCURRENCY)
    expect(badges.size).toBe(1)
    expect(badges.get(ids[0])).toEqual({
      ratioLabel: "1:1",
      maxCapVnd: 50_000_000,
      sponsorCount: 1,
      isActive: true,
    })

    // Strict fetcher MUST throw on DB error (preventing unstable_cache empty-map poisoning)
    // and short-circuit sibling workers instead of firing all remaining RPCs against a failing DB.
    const errCalls: Call[] = []
    const errDb = fakeDb(() => ({ error: { code: "57014", message: "statement timeout" } }), errCalls)
    await expect(fetchPublicSponsorMatchBadgesStrict(errDb as never, ids, { concurrency: 2 })).rejects.toMatchObject({
      code: "57014",
    })
    expect(errCalls.length).toBeLessThanOrEqual(2)

    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {})
    try {
      const degraded = await listPublicSponsorMatchBadges(errDb as never, [ids[0]], { useCache: false })
      expect(degraded.size).toBe(0)
      expect(errorSpy).toHaveBeenCalledWith("sponsor-matching: listPublicSponsorMatchBadges failed", {
        code: "57014",
      })
    } finally {
      errorSpy.mockRestore()
    }
  })

  it("registers compact SHA-256 unstable_cache key with 180s TTL and never caches transient DB errors", async () => {
    const cacheRegistrations: { keyParts?: string[]; revalidate?: number }[] = []
    let failNext = true
    vi.resetModules()
    vi.doMock("next/cache", () => ({
      unstable_cache: <T extends (...args: unknown[]) => Promise<unknown>>(
        fn: T,
        keyParts?: string[],
        options?: { revalidate?: number }
      ) => {
        cacheRegistrations.push({ keyParts, revalidate: options?.revalidate })
        return fn
      },
    }))

    try {
      const mod = await import("./sponsor-matching.server")
      const otherId = "44444444-4444-4444-8444-444444444444"
      const flakyDb = fakeDb(() => {
        if (failNext) return { error: { code: "57014", message: "transient" } }
        return { data: [rawRow({ campaign_id: CAMPAIGN_ID, status: "active" })] }
      })

      const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {})
      try {
        const failedResult = await mod.listPublicSponsorMatchBadges(flakyDb as never, [CAMPAIGN_ID, otherId])
        expect(failedResult.size).toBe(0)
      } finally {
        errorSpy.mockRestore()
      }

      failNext = false
      // Reversed order produces the exact same canonical cache-key digest.
      const recovered = await mod.listPublicSponsorMatchBadges(flakyDb as never, [otherId, CAMPAIGN_ID])
      expect(recovered.get(CAMPAIGN_ID)?.isActive).toBe(true)

      expect(cacheRegistrations).toHaveLength(2)
      expect(cacheRegistrations[0].revalidate).toBe(SPONSOR_MATCH_BADGE_REVALIDATE_SECONDS)
      expect(cacheRegistrations[0].keyParts?.[0]).toBe("give-public-sponsor-match-badges-v1")
      expect(cacheRegistrations[0].keyParts?.[1]).toMatch(/^[a-f0-9]{24}$/)
      expect(cacheRegistrations[1].keyParts?.[1]).toBe(cacheRegistrations[0].keyParts?.[1])
      expect(SPONSOR_MATCH_SHOWCASE_REVALIDATE_SECONDS).toBe(180)
    } finally {
      vi.doUnmock("next/cache")
      vi.resetModules()
    }
  })

  it("computePublicCsrShowcase & loadPublicCsrShowcase aggregate verified vs open totals honestly and fail closed on DB error", async () => {
    const activeMatch = parsePublicSponsorMatchRow(
      rawRow({
        id: MATCH_ID_1,
        campaign_id: "camp-active",
        sponsor_name: "Công ty Ánh Dương",
        status: "active",
        match_cap_vnd: "50000000",
        eligible_community_vnd: "20000000",
        matched_commitment_vnd: "20000000",
        remaining_cap_vnd: "30000000",
      })
    )!
    const fulfilledMatch = parsePublicSponsorMatchRow(
      rawRow({
        id: MATCH_ID_2,
        campaign_id: "camp-fulfilled",
        sponsor_name: "Tập đoàn Sao Mai",
        status: "fulfilled",
        match_cap_vnd: "40000000",
        eligible_community_vnd: "35000000",
        matched_commitment_vnd: "35000000",
        remaining_cap_vnd: "5000000",
        verified_amount_vnd: "35000000",
        eligible_at_fulfillment_vnd: "35000000",
        fulfilled_at: "2026-12-05T10:00:00.000Z",
      })
    )!

    const showcase = computePublicCsrShowcase([
      {
        campaign: {
          id: "camp-fulfilled",
          slug: "truong-hoc-vung-cao",
          title: "Xây trường vùng cao",
          type: "give",
          status: "succeeded",
          organizer: { display_name: "Quỹ Mùa Xuân", kind: "organization", verification_status: "verified" },
        },
        matches: [fulfilledMatch],
      },
      {
        campaign: {
          id: "camp-active",
          slug: "nuoc-sach-ban-lang",
          title: "Nước sạch bản làng",
          type: "give",
          status: "live",
          organizer: { display_name: "Quỹ Xanh", kind: "organization", verification_status: "verified" },
        },
        matches: [activeMatch],
      },
      {
        // Ignored: non-give campaign
        campaign: {
          id: "camp-back",
          slug: "du-an-back",
          title: "Dự án sáng tạo",
          type: "back",
          status: "live",
          organizer: null,
        },
        matches: [activeMatch],
      },
    ])

    // Active campaign is sorted before fulfilled campaign.
    expect(showcase.campaigns.map((c) => c.slug)).toEqual(["nuoc-sach-ban-lang", "truong-hoc-vung-cao"])
    expect(showcase.totals).toEqual({
      matchedCampaignCount: 2,
      activeCampaignCount: 1,
      totalMatchRounds: 2,
      distinctSponsorCount: 2,
      totalMatchCapVnd: 90_000_000,
      // Strictly verified bank-reconciled transfers ONLY (never includes uncommitted active caps).
      totalVerifiedMatchedVnd: 35_000_000,
      totalOpenCommitmentVnd: 20_000_000,
      totalEligibleCommunityVnd: 55_000_000,
    })

    // Honest empty state when 0 matches exist.
    const emptyShowcase = computePublicCsrShowcase([])
    expect(emptyShowcase.campaigns).toEqual([])
    expect(emptyShowcase.totals.matchedCampaignCount).toBe(0)
    expect(emptyShowcase.totals.totalVerifiedMatchedVnd).toBe(0)

    // Malformed fulfilled row with verified_amount_vnd: null routes into openCommitment so funds never vanish (DOS/Give#914).
    const malformedFulfilled = parsePublicSponsorMatchRow(
      rawRow({
        id: "66666666-6666-4666-8666-666666666666",
        campaign_id: "camp-malformed",
        sponsor_name: "Quỹ Minh Bạch",
        status: "fulfilled",
        match_cap_vnd: "30000000",
        eligible_community_vnd: "15000000",
        matched_commitment_vnd: "15000000",
        remaining_cap_vnd: "15000000",
        verified_amount_vnd: null,
        eligible_at_fulfillment_vnd: "20000000",
        fulfilled_at: "2026-12-06T10:00:00.000Z",
      })
    )!
    const malformedShowcase = computePublicCsrShowcase([
      {
        campaign: {
          id: "camp-malformed",
          slug: "quy-minh-bach",
          title: "Học bổng vùng cao",
          type: "give",
          status: "live",
          organizer: null,
        },
        matches: [malformedFulfilled, fulfilledMatch],
      },
    ])
    expect(malformedShowcase.campaigns).toHaveLength(1)
    expect(malformedShowcase.campaigns[0].totalVerifiedMatchedVnd).toBe(35_000_000)
    expect(malformedShowcase.campaigns[0].totalOpenCommitmentVnd).toBe(15_000_000)
    expect(malformedShowcase.totals.totalVerifiedMatchedVnd).toBe(35_000_000)
    expect(malformedShowcase.totals.totalOpenCommitmentVnd).toBe(15_000_000)
    // Uses eligible_community_vnd (15M) for unsettled row + eligible_at_fulfillment_vnd (35M) for reconciled row = 50M.
    expect(malformedShowcase.totals.totalEligibleCommunityVnd).toBe(50_000_000)

    // Strict showcase fetcher throws on RPC error; loadPublicCsrShowcase fails closed to null.
    const errDb = fakeDb((call) => {
      if (call.target === "rpc:discover_campaigns") return { error: { code: "08006", message: "connection failure" } }
      return undefined
    })
    await expect(fetchPublicCsrShowcaseStrict(errDb as never)).rejects.toMatchObject({ code: "08006" })

    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {})
    try {
      const degraded = await loadPublicCsrShowcase(() => errDb as never, { useCache: false })
      expect(degraded).toBeNull()
      expect(errorSpy).toHaveBeenCalledWith("sponsor-matching: loadPublicCsrShowcase failed", { code: "08006" })
    } finally {
      errorSpy.mockRestore()
    }
  })

  it("excludes active matches with remaining_cap_vnd === 0 from computePublicCsrShowcase totals.activeCampaignCount (DOS/Give#923)", () => {
    const exhaustedActive = parsePublicSponsorMatchRow(
      rawRow({
        id: MATCH_ID_1,
        campaign_id: "camp-exhausted",
        sponsor_name: "Công ty Ánh Dương",
        status: "active",
        match_cap_vnd: "50000000",
        eligible_community_vnd: "50000000",
        matched_commitment_vnd: "50000000",
        remaining_cap_vnd: "0",
      })
    )!
    const openActive = parsePublicSponsorMatchRow(
      rawRow({
        id: MATCH_ID_2,
        campaign_id: "camp-mixed",
        sponsor_name: "Tập đoàn Sao Mai",
        status: "active",
        match_cap_vnd: "30000000",
        eligible_community_vnd: "10000000",
        matched_commitment_vnd: "10000000",
        remaining_cap_vnd: "20000000",
      })
    )!

    // Exhausted-only active campaign is counted in matchedCampaignCount & openCommitment, NOT activeCampaignCount.
    const exhaustedOnly = computePublicCsrShowcase([
      {
        campaign: {
          id: "camp-exhausted",
          slug: "het-han-muc-doi-ung",
          title: "Chiến dịch đã kín hạn mức đối ứng",
          type: "give",
          status: "live",
          organizer: null,
        },
        matches: [exhaustedActive],
      },
    ])
    expect(summarizeCampaignSponsorMatchBadge([exhaustedActive])?.isActive).toBe(false)
    expect(exhaustedOnly.totals.matchedCampaignCount).toBe(1)
    expect(exhaustedOnly.totals.activeCampaignCount).toBe(0)
    expect(exhaustedOnly.totals.totalOpenCommitmentVnd).toBe(50_000_000)

    // Mixed campaign with an exhausted active round + an open active round counts as 1 active campaign,
    // picks the open active round as primaryMatch, and sorts ahead of the exhausted-only campaign (DOS/Give#935).
    const newerExhaustedActive = parsePublicSponsorMatchRow(
      rawRow({
        id: MATCH_ID_1,
        campaign_id: "camp-exhausted",
        sponsor_name: "Công ty Ánh Dương",
        status: "active",
        starts_at: "2026-12-10T00:00:00.000Z",
        match_cap_vnd: "50000000",
        eligible_community_vnd: "50000000",
        matched_commitment_vnd: "50000000",
        remaining_cap_vnd: "0",
      })
    )!
    const mixed = computePublicCsrShowcase([
      {
        campaign: {
          id: "camp-exhausted",
          slug: "het-han-muc-doi-ung",
          title: "Chiến dịch đã kín hạn mức đối ứng",
          type: "give",
          status: "live",
          organizer: null,
        },
        matches: [newerExhaustedActive],
      },
      {
        campaign: {
          id: "camp-mixed",
          slug: "con-han-muc-doi-ung",
          title: "Chiến dịch còn hạn mức đối ứng",
          type: "give",
          status: "live",
          organizer: null,
        },
        matches: [{ ...newerExhaustedActive, campaign_id: "camp-mixed" }, openActive],
      },
    ])
    expect(mixed.totals.matchedCampaignCount).toBe(2)
    expect(mixed.totals.activeCampaignCount).toBe(1)
    expect(mixed.totals.totalMatchCapVnd).toBe(130_000_000)
    expect(mixed.totals.totalOpenCommitmentVnd).toBe(110_000_000)
    expect(mixed.totals.totalVerifiedMatchedVnd).toBe(0)
    expect(mixed.campaigns.map((c) => c.slug)).toEqual(["con-han-muc-doi-ung", "het-han-muc-doi-ung"])
    expect(mixed.campaigns[0].primaryMatch.id).toBe(openActive.id)
    expect(mixed.campaigns[1].primaryMatch.id).toBe(newerExhaustedActive.id)
  })
})

describe("sponsor-match active time window enforcement (DOS/Give#1410)", () => {
  const STARTS_AT = "2026-01-01T00:00:00.000Z"
  const ENDS_AT = "2026-01-31T23:59:59.000Z"
  const ENDS_AT_MS = Date.parse(ENDS_AT)

  function makeWindowMatch(overrides: Record<string, unknown> = {}): PublicCampaignSponsorMatch {
    return parsePublicSponsorMatchRow(
      rawRow({
        starts_at: STARTS_AT,
        ends_at: ENDS_AT,
        status: "active",
        remaining_cap_vnd: "30000000",
        ...overrides,
      })
    )!
  }

  it("enforces all 5 clock boundaries plus malformed-date fail-closed semantics matching SQL <= p_ends_at", () => {
    const bounded = makeWindowMatch()
    const unbounded = makeWindowMatch({ ends_at: null })

    // 1. Before starts_at -> not_started / closed
    const beforeStart = Date.parse(STARTS_AT) - 1
    expect(getSponsorMatchWindowState(bounded, beforeStart)).toBe("not_started")
    expect(isSponsorMatchOpen(bounded, beforeStart)).toBe(false)
    expect(getSponsorMatchWindowState(unbounded, beforeStart)).toBe("not_started")
    expect(isSponsorMatchOpen(unbounded, beforeStart)).toBe(false)

    // 2. At starts_at and inside [starts_at, ends_at] -> open
    expect(getSponsorMatchWindowState(bounded, new Date(STARTS_AT))).toBe("open")
    expect(isSponsorMatchOpen(bounded, new Date(STARTS_AT))).toBe(true)
    const midWindow = "2026-01-15T12:00:00.000Z"
    expect(getSponsorMatchWindowState(bounded, midWindow)).toBe("open")
    expect(isSponsorMatchOpen(bounded, midWindow)).toBe(true)

    // 3. Exactly at ends_at -> STILL open (matching DB `bt.booked_at <= p_ends_at`)
    expect(getSponsorMatchWindowState(bounded, ENDS_AT_MS)).toBe("open")
    expect(isSponsorMatchOpen(bounded, ENDS_AT_MS)).toBe(true)

    // 4. 1ms after ends_at -> ended / closed
    expect(getSponsorMatchWindowState(bounded, ENDS_AT_MS + 1)).toBe("ended")
    expect(isSponsorMatchOpen(bounded, ENDS_AT_MS + 1)).toBe(false)

    // 5. ends_at = null -> open indefinitely from starts_at onward
    expect(getSponsorMatchWindowState(unbounded, "2099-01-01T00:00:00.000Z")).toBe("open")
    expect(isSponsorMatchOpen(unbounded, "2099-01-01T00:00:00.000Z")).toBe(true)

    // 6. Malformed dates or inverted window -> invalid / fail closed
    const badStart = { ...bounded, starts_at: "not-a-date" }
    const badEnd = { ...bounded, ends_at: "not-a-date" }
    const inverted = { ...bounded, starts_at: "2026-02-10T00:00:00.000Z", ends_at: "2026-02-01T00:00:00.000Z" }
    expect(getSponsorMatchWindowState(badStart, midWindow)).toBe("invalid")
    expect(isSponsorMatchOpen(badStart, midWindow)).toBe(false)
    expect(getSponsorMatchWindowState(badEnd, midWindow)).toBe("invalid")
    expect(isSponsorMatchOpen(badEnd, midWindow)).toBe(false)
    expect(getSponsorMatchWindowState(inverted, "2026-02-05T00:00:00.000Z")).toBe("invalid")
    expect(isSponsorMatchOpen(inverted, "2026-02-05T00:00:00.000Z")).toBe(false)
    expect(getSponsorMatchWindowState(bounded, Number.NaN)).toBe("invalid")
    expect(isSponsorMatchOpen(bounded, Number.NaN)).toBe(false)

    // Non-active status or zero cap stays closed even inside window
    expect(isSponsorMatchOpen(makeWindowMatch({ status: "paused" }), midWindow)).toBe(false)
    expect(isSponsorMatchOpen(makeWindowMatch({ remaining_cap_vnd: "0" }), midWindow)).toBe(false)
  })

  it("picks the open round as primary over expired or not-yet-started active rounds", () => {
    const now = "2026-02-05T00:00:00.000Z"
    const expiredActive = makeWindowMatch({
      id: MATCH_ID_1,
      sponsor_name: "Nhà tài trợ Hết Hạn",
      starts_at: "2026-01-01T00:00:00.000Z",
      ends_at: "2026-01-31T23:59:59.000Z",
      remaining_cap_vnd: "25000000",
    })
    const notStartedActive = makeWindowMatch({
      id: "88888888-8888-4888-8888-888888888883",
      sponsor_name: "Nhà tài trợ Sắp Mở",
      starts_at: "2026-03-01T00:00:00.000Z",
      ends_at: "2026-03-31T23:59:59.000Z",
      remaining_cap_vnd: "30000000",
    })
    const openActive = makeWindowMatch({
      id: MATCH_ID_2,
      sponsor_name: "Nhà tài trợ Đang Mở",
      starts_at: "2026-02-01T00:00:00.000Z",
      ends_at: "2026-02-28T23:59:59.000Z",
      remaining_cap_vnd: "15000000",
    })

    // Expired listed first -> open STILL wins
    const expiredAndOpen = partitionSponsorMatches([expiredActive, openActive], now)
    expect(expiredAndOpen.primary?.id).toBe(openActive.id)
    expect(expiredAndOpen.others.map((m) => m.id)).toEqual([expiredActive.id])

    // Not-started + expired + open -> open wins
    expect(partitionSponsorMatches([expiredActive, notStartedActive, openActive], now).primary?.id).toBe(openActive.id)

    // Scheduled active beats expired active when no open round exists
    expect(partitionSponsorMatches([expiredActive, notStartedActive], now).primary?.id).toBe(notStartedActive.id)
  })

  it("excludes expired and not-yet-started active rounds from summarizeCampaignSponsorMatchBadge and computePublicCsrShowcase", () => {
    const expiredActive = makeWindowMatch({
      id: MATCH_ID_1,
      campaign_id: "camp-expired",
      sponsor_name: "Công ty Hết Hạn",
      ratio_num: 2,
      ratio_den: 1,
      match_cap_vnd: "80000000",
      remaining_cap_vnd: "40000000",
    })
    const notStartedActive = makeWindowMatch({
      id: "88888888-8888-4888-8888-888888888884",
      campaign_id: "camp-future",
      sponsor_name: "Công ty Tương Lai",
      starts_at: "2026-03-01T00:00:00.000Z",
      ends_at: null,
      match_cap_vnd: "60000000",
      remaining_cap_vnd: "60000000",
    })
    const openActive = makeWindowMatch({
      id: MATCH_ID_2,
      campaign_id: "camp-mixed",
      sponsor_name: "Tập đoàn Đang Mở",
      starts_at: "2026-02-01T00:00:00.000Z",
      ends_at: "2026-02-28T23:59:59.000Z",
      ratio_num: 1,
      ratio_den: 1,
      match_cap_vnd: "30000000",
      remaining_cap_vnd: "20000000",
    })

    const afterExpiry = "2026-02-05T00:00:00.000Z"

    // Badge summary: expired or not-started alone -> isActive: false
    expect(summarizeCampaignSponsorMatchBadge([expiredActive], afterExpiry)?.isActive).toBe(false)
    expect(summarizeCampaignSponsorMatchBadge([notStartedActive], afterExpiry)?.isActive).toBe(false)
    // Exactly at ends_at -> isActive: true
    expect(summarizeCampaignSponsorMatchBadge([expiredActive], ENDS_AT_MS)?.isActive).toBe(true)
    // Mixed expired + open -> isActive: true using open round's ratio & cap
    expect(summarizeCampaignSponsorMatchBadge([expiredActive, openActive], afterExpiry)).toEqual({
      ratioLabel: "1:1",
      maxCapVnd: 30_000_000,
      sponsorCount: 2,
      isActive: true,
    })

    // CSR showcase with fixed clock: only camp-mixed counts as active and sorts first
    const showcase = computePublicCsrShowcase(
      [
        {
          campaign: {
            id: "camp-expired",
            slug: "het-han-doi-ung",
            title: "Chiến dịch hết hạn đợt đối ứng",
            type: "give",
            status: "live",
            organizer: null,
          },
          matches: [expiredActive],
        },
        {
          campaign: {
            id: "camp-future",
            slug: "sap-mo-doi-ung",
            title: "Chiến dịch sắp mở đợt đối ứng",
            type: "give",
            status: "live",
            organizer: null,
          },
          matches: [notStartedActive],
        },
        {
          campaign: {
            id: "camp-mixed",
            slug: "co-dot-dang-mo",
            title: "Chiến dịch có đợt đang mở",
            type: "give",
            status: "live",
            organizer: null,
          },
          matches: [{ ...expiredActive, campaign_id: "camp-mixed" }, openActive],
        },
      ],
      { now: afterExpiry }
    )
    expect(showcase.totals.matchedCampaignCount).toBe(3)
    expect(showcase.totals.activeCampaignCount).toBe(1)
    expect(showcase.campaigns[0].slug).toBe("co-dot-dang-mo")
    expect(showcase.campaigns[0].primaryMatch.id).toBe(openActive.id)

    // At exact ends_at, camp-expired IS still active
    const atExactEnd = computePublicCsrShowcase(
      [
        {
          campaign: {
            id: "camp-expired",
            slug: "het-han-doi-ung",
            title: "Chiến dịch đúng mốc kết thúc",
            type: "give",
            status: "live",
            organizer: null,
          },
          matches: [expiredActive],
        },
      ],
      { now: ENDS_AT_MS }
    )
    expect(atExactEnd.totals.activeCampaignCount).toBe(1)
  })
})
