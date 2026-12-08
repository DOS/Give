import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { PUBLIC_COVER_CACHE } from "@/lib/cover-route"
import type { PlatformStats } from "@/lib/platform-stats"

const state = vi.hoisted(() => ({
  stats: null as PlatformStats | null,
}))

vi.mock("@/lib/platform-stats", () => ({
  loadPlatformStats: vi.fn(async () => state.stats),
}))

const { default: TransparencyOpenGraphImage, contentType, dynamic, size } = await import("./opengraph-image")

function statsFixture(overrides: Partial<PlatformStats> = {}): PlatformStats {
  return {
    publicCampaignCount: 15,
    liveCampaignCount: 6,
    giveCampaignCount: 10,
    backCampaignCount: 5,
    totalVerifiedInflowVnd: 2_450_000_000,
    totalDisbursedVnd: 1_900_000_000,
    totalExplainedOutVnd: 1_850_000_000,
    totalUnexplainedOutCount: 1,
    disbursementsExplainedPercent: 97,
    totalSupportersCount: 800,
    totalBackersCount: 150,
    totalContributorsCount: 950,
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

describe("TransparencyOpenGraphImage (/transparency/opengraph-image, DOS/Give#396)", () => {
  it("declares dynamic 1200x630 PNG route metadata", () => {
    expect(dynamic).toBe("force-dynamic")
    expect(size).toEqual({ width: 1200, height: 630 })
    expect(contentType).toBe("image/png")
  })

  it("renders a valid PNG with public cache headers and zero network fetches when stats load", async () => {
    const externalFetchUrls: string[] = []
    const fetchSpy = vi.fn(async (input: RequestInfo | URL) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url
      if (/^https?:\/\//i.test(url)) externalFetchUrls.push(url)
      throw new Error(`Blocked fetch in OG card test: ${url}`)
    })
    vi.stubGlobal("fetch", fetchSpy)

    const response = await TransparencyOpenGraphImage()
    expect(response.status).toBe(200)
    expect(response.headers.get("content-type")).toContain("image/png")
    expect(response.headers.get("cache-control")).toBe(PUBLIC_COVER_CACHE)
    expect(response.headers.get("x-content-type-options")).toBe("nosniff")

    const bytes = new Uint8Array(await response.arrayBuffer())
    expect(externalFetchUrls).toEqual([])
    expect(bytes.length).toBeGreaterThan(1000)
    expect(Array.from(bytes.slice(0, 8))).toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
  })

  it("returns Cache-Control: no-store on transient stats error so CDN never caches fallback cards", async () => {
    state.stats = null

    const response = await TransparencyOpenGraphImage()
    expect(response.status).toBe(200)
    expect(response.headers.get("content-type")).toContain("image/png")
    expect(response.headers.get("cache-control")).toBe("no-store")
    expect(response.headers.get("x-content-type-options")).toBe("nosniff")

    const bytes = new Uint8Array(await response.arrayBuffer())
    expect(Array.from(bytes.slice(0, 4))).toEqual([0x89, 0x50, 0x4e, 0x47])
  })
})
