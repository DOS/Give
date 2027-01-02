import { describe, expect, it } from "vitest"

import {
  buildExploreQuickFilterItems,
  buildExploreSearchHiddenInputs,
  countActiveTrustFilters,
  DEFAULT_EXPLORE_TRUST_FILTERS,
  exploreDiscoveryHref,
  filterCampaignsByTrustSignals,
  hasActiveSponsorMatch,
  hasActiveTrustFilter,
  parseExploreTrustFilters,
  resolveActiveExploreQuickFilter,
} from "./explore-filters"

describe("explore-filters Discovery 2.5 helpers (DOS/Give#1174)", () => {
  it("parses match and realtime flags strictly and falls back to false on unknown values", () => {
    expect(parseExploreTrustFilters({})).toEqual(DEFAULT_EXPLORE_TRUST_FILTERS)
    expect(parseExploreTrustFilters({ match: "1", realtime: "1" })).toEqual({ match: true, realtime: true })
    expect(parseExploreTrustFilters({ match: "TRUE", realtime: ["1", "0"] })).toEqual({ match: true, realtime: true })
    expect(parseExploreTrustFilters({ match: "0", realtime: "yes" })).toEqual({ match: false, realtime: false })
    expect(parseExploreTrustFilters({ match: "", realtime: undefined })).toEqual({ match: false, realtime: false })

    expect(hasActiveTrustFilter({ match: false, realtime: false })).toBe(false)
    expect(hasActiveTrustFilter({ match: true, realtime: false })).toBe(true)
    expect(countActiveTrustFilters({ match: false, realtime: false })).toBe(0)
    expect(countActiveTrustFilters({ match: true, realtime: false })).toBe(1)
    expect(countActiveTrustFilters({ match: true, realtime: true })).toBe(2)
  })

  it("builds canonical /chien-dich URLs preserving core discovery filters, trust params, and optional hash", () => {
    expect(exploreDiscoveryHref({})).toBe("/chien-dich")
    expect(exploreDiscoveryHref({ match: true })).toBe("/chien-dich?match=1")
    expect(exploreDiscoveryHref({ realtime: true })).toBe("/chien-dich?realtime=1")
    expect(exploreDiscoveryHref({ match: true, realtime: true })).toBe("/chien-dich?match=1&realtime=1")
    expect(
      exploreDiscoveryHref(
        {
          type: "give",
          category: "y-te",
          q: "bữa trưa",
          status: "ended",
          sort: "newest",
          page: 2,
          match: true,
          realtime: true,
        },
        "chien-dich-25"
      )
    ).toBe(
      "/chien-dich?type=give&category=y-te&q=b%E1%BB%AFa+tr%C6%B0a&status=ended&sort=newest&page=2&match=1&realtime=1#chien-dich-25"
    )
  })

  it("builds filter-preserving hidden search inputs omitting defaults", () => {
    expect(
      buildExploreSearchHiddenInputs({
        type: null,
        category: null,
        status: "live",
        sort: "featured",
        match: false,
        realtime: false,
      })
    ).toEqual([])

    expect(
      buildExploreSearchHiddenInputs({
        type: "give",
        category: "y-te",
        status: "ended",
        sort: "ending",
        match: true,
        realtime: true,
      })
    ).toEqual([
      { name: "type", value: "give" },
      { name: "category", value: "y-te" },
      { name: "status", value: "ended" },
      { name: "sort", value: "ending" },
      { name: "match", value: "1" },
      { name: "realtime", value: "1" },
    ])
  })

  it("filters campaigns in memory by active 1:1 sponsor match and <60s realtime signals", () => {
    const rows = [{ id: "c-active-both" }, { id: "c-active-match" }, { id: "c-exhausted-match" }, { id: "c-realtime" }]
    const sponsorMatches = new Map([
      ["c-active-both", { isActive: true }],
      ["c-active-match", { isActive: true }],
      ["c-exhausted-match", { isActive: false }],
    ])
    const realtimeCampaignIds = new Set(["c-active-both", "c-realtime"])

    expect(hasActiveSponsorMatch("c-active-match", sponsorMatches)).toBe(true)
    expect(hasActiveSponsorMatch("c-exhausted-match", sponsorMatches)).toBe(false)
    expect(hasActiveSponsorMatch("c-realtime", sponsorMatches)).toBe(false)

    expect(
      filterCampaignsByTrustSignals(rows, DEFAULT_EXPLORE_TRUST_FILTERS, { sponsorMatches, realtimeCampaignIds }).map(
        (r) => r.id
      )
    ).toEqual(["c-active-both", "c-active-match", "c-exhausted-match", "c-realtime"])

    expect(
      filterCampaignsByTrustSignals(
        rows,
        { match: true, realtime: false },
        { sponsorMatches, realtimeCampaignIds }
      ).map((r) => r.id)
    ).toEqual(["c-active-both", "c-active-match"])

    expect(
      filterCampaignsByTrustSignals(
        rows,
        { match: false, realtime: true },
        { sponsorMatches, realtimeCampaignIds }
      ).map((r) => r.id)
    ).toEqual(["c-active-both", "c-realtime"])

    expect(
      filterCampaignsByTrustSignals(rows, { match: true, realtime: true }, { sponsorMatches, realtimeCampaignIds }).map(
        (r) => r.id
      )
    ).toEqual(["c-active-both"])

    // Safe Mode: empty realtimeCampaignIds yields [] when realtime=1 is active.
    expect(
      filterCampaignsByTrustSignals(
        rows,
        { match: false, realtime: true },
        { sponsorMatches, realtimeCampaignIds: new Set() }
      )
    ).toEqual([])
  })

  it("resolves active Crowdfunding-First quick filter and builds canonical filter-preserving URLs (Give v141E, DOS/Give#1838)", () => {
    expect(resolveActiveExploreQuickFilter({ type: null, status: "live" })).toBe("all")
    expect(resolveActiveExploreQuickFilter({ type: "back", status: "live" })).toBe("crowdfunding")
    expect(resolveActiveExploreQuickFilter({ type: "give", status: "live" })).toBe("charity")
    expect(resolveActiveExploreQuickFilter({ type: null, status: "prelaunch" })).toBe("prelaunch")
    expect(resolveActiveExploreQuickFilter({ type: "back", status: "prelaunch" })).toBeNull()
    expect(resolveActiveExploreQuickFilter({ type: null, status: "ended" })).toBeNull()
    expect(resolveActiveExploreQuickFilter({ type: "back", status: "all" })).toBeNull()

    const defaultItems = buildExploreQuickFilterItems(
      { type: null, status: "live" },
      { type: null, category: null, q: null, status: "live", sort: "featured", match: false, realtime: false }
    )
    expect(defaultItems.map((i) => ({ key: i.key, label: i.label, href: i.href, active: i.active }))).toEqual([
      { key: "crowdfunding", label: "Dự án sáng tạo", href: "/chien-dich?type=back", active: false },
      { key: "prelaunch", label: "Sắp mở quỹ", href: "/chien-dich?status=prelaunch", active: false },
      { key: "charity", label: "Từ thiện minh bạch", href: "/chien-dich?type=give", active: false },
      { key: "all", label: "Tất cả", href: "/chien-dich", active: true },
    ])

    // Preserves compatible q, sort, match, realtime while clearing category/page and dropping
    // incompatible dead-end flags (`match=1` on back/prelaunch, `realtime=1` and highlight sorts on prelaunch).
    const filteredItems = buildExploreQuickFilterItems(
      { type: "give", status: "live" },
      {
        type: "give",
        category: "y-te",
        q: "boardgame",
        status: "live",
        sort: "almost_funded",
        page: 3,
        match: true,
        realtime: true,
      }
    )
    expect(filteredItems.map((i) => ({ key: i.key, href: i.href, active: i.active }))).toEqual([
      {
        key: "crowdfunding",
        href: "/chien-dich?type=back&q=boardgame&sort=almost_funded&realtime=1",
        active: false,
      },
      { key: "prelaunch", href: "/chien-dich?q=boardgame&status=prelaunch", active: false },
      {
        key: "charity",
        href: "/chien-dich?type=give&q=boardgame&sort=almost_funded&match=1&realtime=1",
        active: true,
      },
      { key: "all", href: "/chien-dich?q=boardgame&sort=almost_funded&match=1&realtime=1", active: false },
    ])

    // Non-highlight sorts (e.g. `newest`) stay intact on `prelaunch`, while `ending_soon` and `recently_audited` reset.
    const newestPrelaunch = buildExploreQuickFilterItems(
      { type: null, status: "prelaunch" },
      { type: null, category: null, q: null, status: "prelaunch", sort: "newest", match: false, realtime: false }
    ).find((i) => i.key === "prelaunch")
    expect(newestPrelaunch?.href).toBe("/chien-dich?status=prelaunch&sort=newest")
    expect(newestPrelaunch?.active).toBe(true)

    for (const highlightSort of ["ending_soon", "recently_audited"] as const) {
      const prelaunchItem = buildExploreQuickFilterItems(
        { type: null, status: "live" },
        {
          type: null,
          category: null,
          q: null,
          status: "live",
          sort: highlightSort,
          match: true,
          realtime: true,
        }
      ).find((i) => i.key === "prelaunch")
      expect(prelaunchItem?.href).toBe("/chien-dich?status=prelaunch")
    }
  })
})
