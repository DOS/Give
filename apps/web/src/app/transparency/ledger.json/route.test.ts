import { AsyncLocalStorage } from "node:async_hooks"
import { NextRequest } from "next/server"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { config, EMBED_HEADER, proxy } from "@/proxy"
import { fakeDb, type Call, type Handler } from "@/test/fake-db"

const state = vi.hoisted(() => ({
  handler: (() => undefined) as Handler,
  calls: [] as Call[],
  dbAsTokens: [] as (string | undefined)[],
  dbServiceCalls: 0,
}))

vi.mock("next/cache", () => ({
  unstable_cache: <T extends (...args: unknown[]) => Promise<unknown>>(fn: T) => fn,
}))

vi.mock("@/lib/supabase", () => ({
  dbAs: (token?: string) => {
    state.dbAsTokens.push(token)
    return fakeDb((call) => state.handler(call), state.calls)
  },
  dbService: () => {
    state.dbServiceCalls += 1
    throw new Error("dbService must never be called from /transparency/ledger.json")
  },
}))

const { dynamic, GET } = await import("./route")

beforeEach(() => {
  state.calls.length = 0
  state.dbAsTokens.length = 0
  state.dbServiceCalls = 0
  state.handler = () => ({ data: [] })
})

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
})

describe("GET /transparency/ledger.json (DOS/Give#429)", () => {
  it("returns open machine-readable JSON with honest VND math, zero PII, CDN cache headers, and zero Set-Cookie", async () => {
    expect(dynamic).toBe("force-dynamic")

    state.handler = (call) => {
      if (call.target === "public_campaigns") {
        return {
          data: [
            {
              id: "c-give",
              type: "give",
              status: "live",
              asset: "VND",
              goal_amount: 80_000_000,
              pledged_amount: 0,
              paid_amount: 45_000_000,
              other_in_amount: 5_000_000,
              disbursed_amount: 20_000_000,
              unexplained_out_amount: 0,
              unexplained_out_count: 1, // capped at 99% even when unexplained amount is 0
              refunded_amount: 0,
              refund_owed_amount: 0,
              supporters_count: 30,
              backers_count: 0,
            },
            {
              id: "c-back",
              type: "back",
              status: "succeeded",
              asset: "VND",
              goal_amount: 50_000_000,
              pledged_amount: 55_000_000,
              paid_amount: 50_000_000,
              other_in_amount: 0,
              disbursed_amount: 0,
              unexplained_out_amount: 0,
              unexplained_out_count: 0,
              refunded_amount: 0,
              refund_owed_amount: 0,
              supporters_count: 0,
              backers_count: 15,
            },
            {
              id: "c-prelaunch",
              type: "give",
              status: "approved",
              asset: "VND",
              paid_amount: 999_000_000,
              supporters_count: 100,
            },
          ],
        }
      }
      if (call.target === "campaigns") {
        return {
          data: [
            {
              id: "c-give",
              slug: "give-one",
              title: "Chiến dịch từ thiện",
              category_id: "cat-edu",
              status: "live",
              ends_at: null,
              created_at: "2026-11-01T00:00:00.000Z",
            },
            {
              id: "c-back",
              slug: "back-one",
              title: "Dự án sáng tạo",
              category_id: "cat-art",
              status: "succeeded",
              ends_at: null,
              created_at: "2026-11-02T00:00:00.000Z",
            },
          ],
        }
      }
      if (call.target === "categories") {
        return {
          data: [
            {
              id: "cat-edu",
              slug: "giao-duc",
              name: "Giáo dục",
              description: null,
              icon: null,
              color: null,
              applies_to: "both",
              sort_order: 1,
            },
            {
              id: "cat-art",
              slug: "nghe-thuat",
              name: "Nghệ thuật",
              description: null,
              icon: null,
              color: null,
              applies_to: "both",
              sort_order: 2,
            },
          ],
        }
      }
      if (call.target === "rpc:public_campaign_organizers") {
        return {
          data: [
            {
              campaign_id: "c-give",
              display_name: "Quỹ Minh Bạch",
              kind: "organization",
              verification_status: "verified",
              handle: "quy-minh-bach",
            },
          ],
        }
      }
      if (call.target === "campaign_impact_reports") {
        return { data: [{ campaign_id: "c-back" }] }
      }
      return undefined
    }

    const res = await GET()
    expect(res.status).toBe(200)
    expect(state.dbServiceCalls).toBe(0)
    expect(state.dbAsTokens).toEqual([undefined])

    expect(res.headers.get("content-type")).toBe("application/json; charset=utf-8")
    expect(res.headers.get("cache-control")).toBe("public, s-maxage=300, stale-while-revalidate=600")
    expect(res.headers.get("x-content-type-options")).toBe("nosniff")
    expect(res.headers.get("x-give-truncated")).toBe("false")
    expect(res.headers.get("set-cookie")).toBeNull()

    const payload = await res.json()
    expect(payload.schema_version).toBe("1.0")
    expect(payload.truncated).toBe(false)
    expect(payload.methodology).toMatchObject({
      zero_custody: true,
      pii_included: false,
    })
    expect(payload.summary).toMatchObject({
      public_campaign_count: 2,
      live_campaign_count: 1,
      give_campaign_count: 1,
      back_campaign_count: 1,
      total_verified_inflow_vnd: 90_000_000, // 40M + 50M (excludes prelaunch & other_in)
      total_disbursed_vnd: 20_000_000,
      total_unexplained_out_count: 1,
      disbursements_explained_percent: 99,
      total_contributors_count: 45,
      published_impact_report_count: 1,
    })
    expect(payload.by_type).toHaveLength(2)
    expect(payload.by_category.map((c: { category_slug: string }) => c.category_slug)).toEqual([
      "nghe-thuat",
      "giao-duc",
    ])
    expect(payload.campaigns.map((c: { id: string }) => c.id)).toEqual(["c-back", "c-give"])
    expect(payload.campaigns[0].disbursements_explained_percent).toBeNull()
    expect(payload.campaigns[1].disbursements_explained_percent).toBe(99)
    expect(JSON.stringify(payload)).not.toContain("c-prelaunch")
    expect(JSON.stringify(payload)).not.toContain("organizer_id")
    expect(JSON.stringify(payload)).not.toContain("review_note")
  })

  it("fails closed with 503 JSON error and Cache-Control: no-store on DB error", async () => {
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {})
    state.handler = () => ({ error: { code: "57014", message: "timeout" } })

    const res = await GET()
    expect(res.status).toBe(503)
    expect(res.headers.get("content-type")).toBe("application/json; charset=utf-8")
    expect(res.headers.get("cache-control")).toBe("no-store")
    expect(res.headers.get("x-content-type-options")).toBe("nosniff")
    expect(res.headers.get("set-cookie")).toBeNull()
    expect(await res.json()).toEqual({ error: "transparency_ledger_unavailable" })
    expect(errSpy).toHaveBeenCalledTimes(1)
  })

  it("bypasses OIDC session refresh and Set-Cookie in proxy.ts without exempting spoofed paths", async () => {
    const fetchMock = vi.fn<typeof fetch>()
    vi.stubGlobal("fetch", fetchMock)
    vi.stubEnv("OIDC_ISSUER", "https://issuer.example/auth/v1")
    vi.stubEnv("OIDC_CLIENT_ID", "give")
    vi.stubEnv("OIDC_CLIENT_SECRET", "secret")

    for (const path of ["/transparency/ledger.json", "/transparency/ledger.json/"]) {
      const response = await proxy(
        new NextRequest(`https://give.example${path}`, {
          headers: { cookie: "__Host-give_rt=rt-1", [EMBED_HEADER]: "1" },
        })
      )
      expect(fetchMock).not.toHaveBeenCalled()
      expect(response.cookies.getAll()).toEqual([])
      expect(response.headers.get("x-middleware-request-x-give-embed")).toBe("0")
    }

    ;(globalThis as { AsyncLocalStorage?: typeof AsyncLocalStorage }).AsyncLocalStorage ??= AsyncLocalStorage
    const { unstable_doesMiddlewareMatch } = await import("next/experimental/testing/server")

    expect(unstable_doesMiddlewareMatch({ config, url: "https://give.example/transparency/ledger.json" })).toBe(false)
    expect(unstable_doesMiddlewareMatch({ config, url: "https://give.example/transparency/ledger.json/" })).toBe(false)
    expect(unstable_doesMiddlewareMatch({ config, url: "https://give.example/transparency/ledger.json?v=1" })).toBe(
      false
    )

    expect(unstable_doesMiddlewareMatch({ config, url: "https://give.example/transparency/ledgerxjson" })).toBe(true)
    expect(unstable_doesMiddlewareMatch({ config, url: "https://give.example/transparency/ledger.json/extra" })).toBe(
      true
    )
    expect(unstable_doesMiddlewareMatch({ config, url: "https://give.example/transparency/ledger.json-other" })).toBe(
      true
    )
    expect(unstable_doesMiddlewareMatch({ config, url: "https://give.example/Transparency/ledger.json" })).toBe(true)
  })
})
