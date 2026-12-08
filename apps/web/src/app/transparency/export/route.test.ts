import { AsyncLocalStorage } from "node:async_hooks"
import { NextRequest } from "next/server"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { OPEN_LEDGER_CSV_HEADERS } from "@/lib/open-transparency-ledger"
import { config, EMBED_HEADER, proxy } from "@/proxy"
import { fakeDb, op, type Call, type Handler } from "@/test/fake-db"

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
    throw new Error("dbService must never be called from /transparency/export")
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

describe("GET /transparency/export (DOS/Give#429)", () => {
  it("exports DDE-safe UTF-8 BOM RFC-4180 CSV with CDN cache headers, zero PII, and X-Give-Truncated", async () => {
    expect(dynamic).toBe("force-dynamic")

    state.handler = (call) => {
      if (call.target === "public_campaigns") {
        return {
          data: [
            {
              id: "c-live",
              type: "give",
              status: "live",
              asset: "VND",
              goal_amount: 100_000_000,
              pledged_amount: 0,
              paid_amount: 35_000_000,
              other_in_amount: 5_000_000,
              disbursed_amount: 10_000_000,
              unexplained_out_amount: 1,
              unexplained_out_count: 1,
              refunded_amount: 0,
              refund_owed_amount: 0,
              supporters_count: 18,
              backers_count: 0,
            },
            {
              id: "c-draft",
              type: "give",
              status: "draft",
              asset: "VND",
              paid_amount: 99_000_000,
              supporters_count: 99,
            },
          ],
        }
      }
      if (call.target === "campaigns") {
        return {
          data: [
            {
              id: "c-live",
              slug: "truong-ban-may",
              title: "=SUM(1,2) Trường Bản Mây",
              category_id: "cat-edu",
              status: "live",
              ends_at: "2026-12-31T00:00:00.000Z",
              created_at: "2026-11-01T00:00:00.000Z",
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
          ],
        }
      }
      if (call.target === "rpc:public_campaign_organizers") {
        return {
          data: [
            {
              campaign_id: "c-live",
              display_name: "@Quỹ Bản Mây",
              kind: "organization",
              verification_status: "verified",
              handle: "quy-ban-may",
            },
          ],
        }
      }
      if (call.target === "campaign_impact_reports") {
        return { data: [] }
      }
      return undefined
    }

    const res = await GET()
    expect(res.status).toBe(200)
    expect(state.dbServiceCalls).toBe(0)
    expect(state.dbAsTokens).toEqual([undefined])

    expect(res.headers.get("content-type")).toBe("text/csv; charset=utf-8")
    expect(res.headers.get("content-disposition")).toMatch(
      /^attachment; filename="give-transparency-ledger-\d{4}-\d{2}-\d{2}\.csv"$/
    )
    expect(res.headers.get("cache-control")).toBe("public, s-maxage=300, stale-while-revalidate=600")
    expect(res.headers.get("x-content-type-options")).toBe("nosniff")
    expect(res.headers.get("x-give-truncated")).toBe("false")
    expect(res.headers.get("set-cookie")).toBeNull()

    const bytes = new Uint8Array(await res.arrayBuffer())
    expect([...bytes.slice(0, 3)]).toEqual([0xef, 0xbb, 0xbf])
    const body = new TextDecoder("utf-8", { ignoreBOM: true }).decode(bytes)
    const lines = body.slice(1).split("\r\n")
    expect(lines).toHaveLength(2)
    expect(lines[0]).toBe(OPEN_LEDGER_CSV_HEADERS.join(","))
    expect(lines[1]).toContain('"\'=SUM(1,2) Trường Bản Mây"')
    expect(lines[1]).toContain("'@Quỹ Bản Mây")
    expect(lines[1]).toContain(",30000000,10000000,9999999,1,1,99,")
    expect(lines[1]).not.toContain("c-draft")
  })

  it("sets X-Give-Truncated: true when public_campaigns exceeds the 5,000-campaign cap", async () => {
    state.handler = (call) => {
      if (call.target === "public_campaigns") {
        const [from, to] = (op(call, "range") as [number, number]) ?? [0, 999]
        if (from === 5000 && to === 5000) return { data: [{ id: "c-extra" }] }
        const count = to - from + 1
        return {
          data: Array.from({ length: count }, (_, idx) => ({
            id: `c-${from + idx}`,
            type: "give",
            status: "live",
            asset: "VND",
            paid_amount: 1000,
          })),
        }
      }
      if (call.target === "campaigns") {
        const ids = (op(call, "in")?.[1] as string[]) ?? []
        return {
          data: ids.map((id) => ({
            id,
            slug: id,
            title: `Campaign ${id}`,
            category_id: null,
            status: "live",
            ends_at: null,
            created_at: null,
          })),
        }
      }
      if (call.target === "categories") return { data: [] }
      if (call.target === "rpc:public_campaign_organizers") return { data: [] }
      if (call.target === "campaign_impact_reports") return { data: [] }
      return undefined
    }

    const res = await GET()
    expect(res.status).toBe(200)
    expect(res.headers.get("x-give-truncated")).toBe("true")
  })

  it("fails closed with 503 and Cache-Control: no-store on DB error (never fabricates 0 ₫)", async () => {
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {})
    state.handler = () => ({ error: { code: "57014", message: "timeout" } })

    const res = await GET()
    expect(res.status).toBe(503)
    expect(res.headers.get("cache-control")).toBe("no-store")
    expect(res.headers.get("x-content-type-options")).toBe("nosniff")
    expect(res.headers.get("set-cookie")).toBeNull()
    expect(await res.text()).toBe("")
    expect(errSpy).toHaveBeenCalledTimes(1)
  })

  it("bypasses OIDC session refresh and Set-Cookie in proxy.ts without exempting sibling paths", async () => {
    const fetchMock = vi.fn<typeof fetch>()
    vi.stubGlobal("fetch", fetchMock)
    vi.stubEnv("OIDC_ISSUER", "https://issuer.example/auth/v1")
    vi.stubEnv("OIDC_CLIENT_ID", "give")
    vi.stubEnv("OIDC_CLIENT_SECRET", "secret")

    for (const path of ["/transparency/export", "/transparency/export/"]) {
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

    expect(unstable_doesMiddlewareMatch({ config, url: "https://give.example/transparency/export" })).toBe(false)
    expect(unstable_doesMiddlewareMatch({ config, url: "https://give.example/transparency/export/" })).toBe(false)
    expect(unstable_doesMiddlewareMatch({ config, url: "https://give.example/transparency/export?v=1" })).toBe(false)

    expect(unstable_doesMiddlewareMatch({ config, url: "https://give.example/transparency" })).toBe(true)
    expect(unstable_doesMiddlewareMatch({ config, url: "https://give.example/transparency/export/extra" })).toBe(true)
    expect(unstable_doesMiddlewareMatch({ config, url: "https://give.example/transparency/export-other" })).toBe(true)
    expect(unstable_doesMiddlewareMatch({ config, url: "https://give.example/Transparency/export" })).toBe(true)
  })
})
