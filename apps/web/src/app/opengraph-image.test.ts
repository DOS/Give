import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { PUBLIC_COVER_CACHE } from "@/lib/cover-route"
import type { PlatformStats } from "@/lib/platform-stats"

const state = vi.hoisted(() => ({
  stats: null as PlatformStats | null,
}))

vi.mock("@/lib/platform-stats", () => ({
  loadPlatformStats: vi.fn(async () => state.stats),
}))

const { default: HomeOpenGraphImage, contentType, dynamic, size } = await import("./opengraph-image")

function statsFixture(overrides: Partial<PlatformStats> = {}): PlatformStats {
  return {
    publicCampaignCount: 8,
    liveCampaignCount: 3,
    giveCampaignCount: 5,
    backCampaignCount: 3,
    totalVerifiedInflowVnd: 980_000_000,
    totalDisbursedVnd: 450_000_000,
    totalExplainedOutVnd: 450_000_000,
    totalUnexplainedOutCount: 0,
    disbursementsExplainedPercent: 100,
    totalSupportersCount: 210,
    totalBackersCount: 95,
    totalContributorsCount: 305,
    excludedNonVndCampaignCount: 0,
    isTruncated: false,
    ...overrides,
  }
}

beforeEach(() => {
  state.stats = statsFixture()
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe("HomeOpenGraphImage (/opengraph-image, DOS/Give#396)", () => {
  it("declares dynamic 1200x630 PNG route metadata", () => {
    expect(dynamic).toBe("force-dynamic")
    expect(size).toEqual({ width: 1200, height: 630 })
    expect(contentType).toBe("image/png")
  })

  it("renders a valid PNG with bundled Vietnamese font, public cache headers, and zero external fetches", async () => {
    const externalFetchUrls: string[] = []
    const fetchSpy = vi.fn(async (input: RequestInfo | URL) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url
      if (/^https?:\/\//i.test(url)) externalFetchUrls.push(url)
      throw new Error(`Blocked fetch in OG card test: ${url}`)
    })
    vi.stubGlobal("fetch", fetchSpy)

    const response = await HomeOpenGraphImage()
    expect(response.status).toBe(200)
    expect(response.headers.get("content-type")).toContain("image/png")
    expect(response.headers.get("cache-control")).toBe(PUBLIC_COVER_CACHE)
    expect(response.headers.get("x-content-type-options")).toBe("nosniff")

    const bytes = new Uint8Array(await response.arrayBuffer())
    expect(externalFetchUrls).toEqual([])
    expect(bytes.length).toBeGreaterThan(1000)
    expect(Array.from(bytes.slice(0, 8))).toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
  })

  it("renders a cacheable PNG with trust pillars when platform has zero public campaigns", async () => {
    state.stats = statsFixture({
      publicCampaignCount: 0,
      liveCampaignCount: 0,
      totalVerifiedInflowVnd: 0,
      totalDisbursedVnd: 0,
      totalExplainedOutVnd: 0,
      disbursementsExplainedPercent: null,
      totalContributorsCount: 0,
    })

    const response = await HomeOpenGraphImage()
    expect(response.status).toBe(200)
    expect(response.headers.get("cache-control")).toBe(PUBLIC_COVER_CACHE)
    const bytes = new Uint8Array(await response.arrayBuffer())
    expect(Array.from(bytes.slice(0, 4))).toEqual([0x89, 0x50, 0x4e, 0x47])
  })

  it("returns Cache-Control: no-store when platform stats fail to load so CDN never caches stale 0 ₫ fallback", async () => {
    state.stats = null

    const response = await HomeOpenGraphImage()
    expect(response.status).toBe(200)
    expect(response.headers.get("content-type")).toContain("image/png")
    expect(response.headers.get("cache-control")).toBe("no-store")
    expect(response.headers.get("x-content-type-options")).toBe("nosniff")

    const bytes = new Uint8Array(await response.arrayBuffer())
    expect(Array.from(bytes.slice(0, 4))).toEqual([0x89, 0x50, 0x4e, 0x47])
  })
})
