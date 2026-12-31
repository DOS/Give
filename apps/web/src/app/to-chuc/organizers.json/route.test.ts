import { AsyncLocalStorage } from "node:async_hooks"
import { getPathMatch } from "next/dist/shared/lib/router/utils/path-match"
import { NextRequest } from "next/server"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import type { OrganizerDirectoryEntry, OrganizerDirectorySnapshot } from "@/lib/organizer-directory"
import { config, EMBED_HEADER, proxy } from "@/proxy"

import nextConfig from "../../../../next.config"

const state = vi.hoisted(() => ({
  snapshot: null as OrganizerDirectorySnapshot | null,
  throwError: null as unknown,
  loadCalls: 0,
}))

vi.mock("@/lib/organizer-directory", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/organizer-directory")>()
  return {
    ...actual,
    loadOrganizerDirectory: async () => {
      state.loadCalls += 1
      if (state.throwError) throw state.throwError
      return state.snapshot
    },
  }
})

const { dynamic, GET, HEAD } = await import("./route")

function makeEntry(overrides: Partial<OrganizerDirectoryEntry> = {}): OrganizerDirectoryEntry {
  return {
    handle: "quy-ban-may",
    displayName: "Quỹ Bản Mây",
    kind: "organization",
    verificationStatus: "verified",
    publicCampaignCount: 3,
    liveCampaignCount: 1,
    completedCampaignCount: 2,
    giveCampaignCount: 3,
    backCampaignCount: 0,
    totalVerifiedRaisedVnd: 150_000_000,
    totalDisbursedVnd: 120_000_000,
    totalExplainedOutVnd: 120_000_000,
    totalUnexplainedOutCount: 0,
    disbursementsExplainedPercent: 100,
    publishedImpactReportCount: 2,
    totalContributorsCount: 85,
    excludedNonVndCampaignCount: 0,
    ...overrides,
  }
}

async function resolveHeadersForPath(pathname: string): Promise<Map<string, string>> {
  const rules = (await nextConfig.headers?.()) ?? []
  const resolved = new Map<string, string>()
  for (const rule of rules) {
    const matcher = getPathMatch(rule.source)
    if (matcher(pathname)) {
      for (const header of rule.headers) {
        resolved.set(header.key.toLowerCase(), header.value)
      }
    }
  }
  return resolved
}

beforeEach(() => {
  state.snapshot = null
  state.throwError = null
  state.loadCalls = 0
})

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
})

describe("GET/HEAD /to-chuc/organizers.json (Give v120C, DOS/Give#1602)", () => {
  it("returns schema 1.0 JSON with CDN cache, X-Robots-Tag: noindex, follow, X-Give-Truncated, zero PII, and zero Set-Cookie", async () => {
    expect(dynamic).toBe("force-dynamic")

    state.snapshot = {
      organizers: [
        {
          ...makeEntry(),
          organizer_id: "internal-id",
          legal_name: "Private Legal Name",
          phone: "0912345678",
          email: "private@example.org",
        } as OrganizerDirectoryEntry,
      ],
      scannedCampaignCount: 5000,
      excludedNonVndCampaignCount: 1,
      isTruncated: true,
    }

    const res = await GET()
    expect(res.status).toBe(200)
    expect(state.loadCalls).toBe(1)
    expect(res.headers.get("content-type")).toBe("application/json; charset=utf-8")
    expect(res.headers.get("cache-control")).toBe("public, s-maxage=300, stale-while-revalidate=600")
    expect(res.headers.get("x-content-type-options")).toBe("nosniff")
    expect(res.headers.get("x-robots-tag")).toBe("noindex, follow")
    expect(res.headers.get("x-give-truncated")).toBe("true")
    expect(res.headers.get("set-cookie")).toBeNull()

    const payload = await res.json()
    expect(payload.schema_version).toBe("1.0")
    expect(payload.truncated).toBe(true)
    expect(payload.scanned_campaign_count).toBe(5000)
    expect(payload.excluded_non_vnd_campaign_count).toBe(1)
    expect(payload.summary).toMatchObject({
      organizer_count: 1,
      verified_organizer_count: 1,
      total_verified_raised_vnd: 150_000_000,
      disbursements_explained_percent: 100,
    })
    expect(payload.organizers).toHaveLength(1)
    expect(payload.organizers[0]).toMatchObject({
      handle: "quy-ban-may",
      display_name: "Quỹ Bản Mây",
      profile_path: "/u/quy-ban-may",
    })

    const raw = JSON.stringify(payload)
    for (const forbidden of [
      "organizer_id",
      "internal-id",
      "legal_name",
      "Private Legal Name",
      "phone",
      "0912345678",
      "email",
      "private@example.org",
    ]) {
      expect(raw).not.toContain(forbidden)
    }
  })

  it("supports HEAD with empty body and identical headers", async () => {
    state.snapshot = {
      organizers: [makeEntry()],
      scannedCampaignCount: 3,
      excludedNonVndCampaignCount: 0,
      isTruncated: false,
    }

    const res = await HEAD()
    expect(res.status).toBe(200)
    expect(res.headers.get("content-type")).toBe("application/json; charset=utf-8")
    expect(res.headers.get("cache-control")).toBe("public, s-maxage=300, stale-while-revalidate=600")
    expect(res.headers.get("x-content-type-options")).toBe("nosniff")
    expect(res.headers.get("x-robots-tag")).toBe("noindex, follow")
    expect(res.headers.get("x-give-truncated")).toBe("false")
    expect(res.headers.get("set-cookie")).toBeNull()
    expect(await res.text()).toBe("")
  })

  it("fails closed with 503 + Cache-Control: no-store when loadOrganizerDirectory returns null or throws", async () => {
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {})

    state.snapshot = null
    const getNull = await GET()
    expect(getNull.status).toBe(503)
    expect(getNull.headers.get("content-type")).toBe("application/json; charset=utf-8")
    expect(getNull.headers.get("cache-control")).toBe("no-store")
    expect(getNull.headers.get("x-content-type-options")).toBe("nosniff")
    expect(getNull.headers.get("x-robots-tag")).toBe("noindex, nofollow")
    expect(getNull.headers.get("set-cookie")).toBeNull()
    expect(await getNull.json()).toEqual({ error: "organizer_directory_unavailable" })

    const headNull = await HEAD()
    expect(headNull.status).toBe(503)
    expect(headNull.headers.get("cache-control")).toBe("no-store")
    expect(headNull.headers.get("set-cookie")).toBeNull()
    expect(await headNull.text()).toBe("")

    state.throwError = new Error("upstream timeout")
    const getErr = await GET()
    expect(getErr.status).toBe(503)
    expect(getErr.headers.get("cache-control")).toBe("no-store")
    expect(await getErr.json()).toEqual({ error: "organizer_directory_unavailable" })
    expect(errSpy).toHaveBeenCalledTimes(3)
  })

  it("bypasses proxy session refresh and excludes Speculation-Rules in next.config.ts", async () => {
    const fetchMock = vi.fn<typeof fetch>()
    vi.stubGlobal("fetch", fetchMock)
    vi.stubEnv("OIDC_ISSUER", "https://issuer.example/auth/v1")
    vi.stubEnv("OIDC_CLIENT_ID", "give")
    vi.stubEnv("OIDC_CLIENT_SECRET", "secret")

    for (const path of ["/to-chuc/organizers.json", "/to-chuc/organizers.json/"]) {
      const response = await proxy(
        new NextRequest(`https://give.example${path}`, {
          headers: { cookie: "__Host-give_rt=rt-1", [EMBED_HEADER]: "1" },
        })
      )
      expect(fetchMock).not.toHaveBeenCalled()
      expect(response.cookies.getAll()).toEqual([])
      expect(response.headers.get("x-middleware-request-x-give-embed")).toBe("0")

      const headers = await resolveHeadersForPath(path)
      expect(headers.get("speculation-rules"), path).toBeUndefined()
      expect(headers.get("x-content-type-options"), path).toBe("nosniff")
    }

    ;(globalThis as { AsyncLocalStorage?: typeof AsyncLocalStorage }).AsyncLocalStorage ??= AsyncLocalStorage
    const { unstable_doesMiddlewareMatch } = await import("next/experimental/testing/server")

    expect(unstable_doesMiddlewareMatch({ config, url: "https://give.example/to-chuc/organizers.json" })).toBe(false)
    expect(unstable_doesMiddlewareMatch({ config, url: "https://give.example/to-chuc/organizers.json/" })).toBe(false)
    expect(unstable_doesMiddlewareMatch({ config, url: "https://give.example/to-chuc/organizers.json?v=1" })).toBe(
      false
    )
    expect(unstable_doesMiddlewareMatch({ config, url: "https://give.example/to-chuc/organizersxjson" })).toBe(true)
    expect(unstable_doesMiddlewareMatch({ config, url: "https://give.example/to-chuc/organizers.json/extra" })).toBe(
      true
    )
  })
})
