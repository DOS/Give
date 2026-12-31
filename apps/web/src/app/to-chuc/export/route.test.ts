import { AsyncLocalStorage } from "node:async_hooks"
import { getPathMatch } from "next/dist/shared/lib/router/utils/path-match"
import { NextRequest } from "next/server"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import type { OrganizerDirectoryEntry, OrganizerDirectorySnapshot } from "@/lib/organizer-directory"
import { ORGANIZER_DIRECTORY_CSV_HEADERS } from "@/lib/organizer-directory-export"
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
  vi.useRealTimers()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
})

describe("GET/HEAD /to-chuc/export (Give v120C, DOS/Give#1602)", () => {
  it("exports DDE-safe UTF-8 BOM RFC-4180 CSV with CDN cache, filename date in UTC+7, X-Robots-Tag: noindex, follow, zero PII, and zero Set-Cookie", async () => {
    expect(dynamic).toBe("force-dynamic")
    vi.useFakeTimers()
    vi.setSystemTime(new Date("2026-12-31T18:15:00.000Z")) // 2027-01-01 in Asia/Ho_Chi_Minh

    state.snapshot = {
      organizers: [
        {
          ...makeEntry({
            handle: "quy-formula",
            displayName: "=SUM(1,2) Quỹ Bản Mây",
            totalUnexplainedOutCount: 1,
          }),
          organizer_id: "internal-id",
          legal_name: "Private Legal Name",
          phone: "0912345678",
          email: "private@example.org",
        } as OrganizerDirectoryEntry,
      ],
      scannedCampaignCount: 5000,
      excludedNonVndCampaignCount: 0,
      isTruncated: true,
    }

    const res = await GET()
    expect(res.status).toBe(200)
    expect(state.loadCalls).toBe(1)
    expect(res.headers.get("content-type")).toBe("text/csv; charset=utf-8")
    expect(res.headers.get("content-disposition")).toBe('attachment; filename="give-nguoi-to-chuc-2027-01-01.csv"')
    expect(res.headers.get("cache-control")).toBe("public, s-maxage=300, stale-while-revalidate=600")
    expect(res.headers.get("x-content-type-options")).toBe("nosniff")
    expect(res.headers.get("x-robots-tag")).toBe("noindex, follow")
    expect(res.headers.get("x-give-truncated")).toBe("true")
    expect(res.headers.get("set-cookie")).toBeNull()

    const bytes = new Uint8Array(await res.arrayBuffer())
    expect([...bytes.slice(0, 3)]).toEqual([0xef, 0xbb, 0xbf])
    const body = new TextDecoder("utf-8", { ignoreBOM: true }).decode(bytes)
    const lines = body.slice(1).split("\r\n")
    expect(lines).toHaveLength(2)
    expect(lines[0]).toBe(ORGANIZER_DIRECTORY_CSV_HEADERS.join(","))
    expect(lines[1]).toContain('"\'=SUM(1,2) Quỹ Bản Mây"')
    expect(lines[1]).toContain("/u/quy-formula")
    expect(lines[1]).toContain(",150000000,120000000,120000000,1,99,")

    for (const forbidden of ["internal-id", "Private Legal Name", "0912345678", "private@example.org"]) {
      expect(body).not.toContain(forbidden)
    }
  })

  it("derives CSV filename from cached snapshot.generatedAt across midnight UTC+7 to match JSON exports", async () => {
    vi.useFakeTimers()
    // Wall clock is already 2027-01-01 in Asia/Ho_Chi_Minh, but cached snapshot is from 2026-12-31.
    vi.setSystemTime(new Date("2026-12-31T17:05:00.000Z"))
    state.snapshot = {
      organizers: [makeEntry()],
      scannedCampaignCount: 3,
      excludedNonVndCampaignCount: 0,
      isTruncated: false,
      generatedAt: "2026-12-31T16:59:59.000Z", // 2026-12-31T23:59:59+07:00
    }

    const getRes = await GET()
    expect(getRes.status).toBe(200)
    expect(getRes.headers.get("content-disposition")).toBe('attachment; filename="give-nguoi-to-chuc-2026-12-31.csv"')

    const headRes = await HEAD()
    expect(headRes.status).toBe(200)
    expect(headRes.headers.get("content-disposition")).toBe('attachment; filename="give-nguoi-to-chuc-2026-12-31.csv"')
  })

  it("supports HEAD with empty body and identical headers", async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date("2026-12-31T10:00:00.000Z"))
    state.snapshot = {
      organizers: [makeEntry()],
      scannedCampaignCount: 3,
      excludedNonVndCampaignCount: 0,
      isTruncated: false,
    }

    const res = await HEAD()
    expect(res.status).toBe(200)
    expect(res.headers.get("content-type")).toBe("text/csv; charset=utf-8")
    expect(res.headers.get("content-disposition")).toBe('attachment; filename="give-nguoi-to-chuc-2026-12-31.csv"')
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
    expect(getNull.headers.get("cache-control")).toBe("no-store")
    expect(getNull.headers.get("x-content-type-options")).toBe("nosniff")
    expect(getNull.headers.get("x-robots-tag")).toBe("noindex, nofollow")
    expect(getNull.headers.get("set-cookie")).toBeNull()
    expect(await getNull.text()).toBe("")

    const headNull = await HEAD()
    expect(headNull.status).toBe(503)
    expect(headNull.headers.get("cache-control")).toBe("no-store")
    expect(await headNull.text()).toBe("")

    state.throwError = new Error("upstream timeout")
    const getErr = await GET()
    expect(getErr.status).toBe(503)
    expect(getErr.headers.get("cache-control")).toBe("no-store")
    expect(await getErr.text()).toBe("")
    expect(errSpy).toHaveBeenCalledTimes(3)
  })

  it("bypasses proxy session refresh and excludes Speculation-Rules in next.config.ts", async () => {
    const fetchMock = vi.fn<typeof fetch>()
    vi.stubGlobal("fetch", fetchMock)
    vi.stubEnv("OIDC_ISSUER", "https://issuer.example/auth/v1")
    vi.stubEnv("OIDC_CLIENT_ID", "give")
    vi.stubEnv("OIDC_CLIENT_SECRET", "secret")

    for (const path of ["/to-chuc/export", "/to-chuc/export/"]) {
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

    expect(unstable_doesMiddlewareMatch({ config, url: "https://give.example/to-chuc/export" })).toBe(false)
    expect(unstable_doesMiddlewareMatch({ config, url: "https://give.example/to-chuc/export/" })).toBe(false)
    expect(unstable_doesMiddlewareMatch({ config, url: "https://give.example/to-chuc/export?v=1" })).toBe(false)
    expect(unstable_doesMiddlewareMatch({ config, url: "https://give.example/to-chuc/export/extra" })).toBe(true)
    expect(unstable_doesMiddlewareMatch({ config, url: "https://give.example/to-chuc/export-other" })).toBe(true)
    expect(unstable_doesMiddlewareMatch({ config, url: "https://give.example/To-Chuc/export" })).toBe(true)
  })
})
