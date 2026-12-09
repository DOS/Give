import { AsyncLocalStorage } from "node:async_hooks"
import { NextRequest } from "next/server"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { ORGANIZER_LEDGER_CSV_HEADERS } from "@/lib/organizer-dossier"
import { config, EMBED_HEADER, proxy } from "@/proxy"
import { fakeDb, op, type Call, type Handler } from "@/test/fake-db"

const state = vi.hoisted(() => ({
  handler: (() => undefined) as Handler,
  calls: [] as Call[],
  dbAsTokens: [] as (string | undefined)[],
  dbServiceCalls: 0,
}))

vi.mock("@/lib/supabase", () => ({
  dbAs: (token?: string) => {
    state.dbAsTokens.push(token)
    return fakeDb((call) => state.handler(call), state.calls)
  },
  dbService: () => {
    state.dbServiceCalls += 1
    throw new Error("dbService must never be called from /u/[handle]/ledger.csv")
  },
}))

const { dynamic, GET } = await import("./route")

const LIVE_ID = "22222222-2222-4222-8222-222222222222"
const USD_ID = "33333333-3333-4333-8333-333333333333"
const PRELAUNCH_ID = "44444444-4444-4444-8444-444444444444"

function makeRequest(handle = "quy-ban-may") {
  return new Request(`https://give.example/u/${handle}/ledger.csv`)
}

function defaultHandler(call: Call) {
  if (call.target === "rpc:public_organizer_profile") {
    return {
      data: [
        {
          handle: "quy-ban-may",
          display_name: "Quỹ Bản Mây",
          avatar_url: null,
          kind: "organization",
          verification_status: "verified",
          bio: "Bio",
          created_at: "2026-10-01T00:00:00.000Z",
          legal_name: "Bí Mật TNHH",
          phone: "0909888777",
          email: "secret@example.vn",
          user_id: "11111111-1111-4111-8111-111111111111",
        },
      ],
    }
  }
  if (call.target === "rpc:organizer_follower_count_by_handle") return { data: 42 }
  if (call.target === "rpc:list_organizer_public_campaigns") {
    return {
      data: [
        {
          id: LIVE_ID,
          slug: "xay-truong-ban-may",
          type: "give",
          title: '=HYPERLINK("http://evil","Xây trường")',
          goal_amount: 100_000_000,
          ends_at: "2026-12-31T00:00:00.000Z",
          status: "live",
          created_at: "2026-11-01T00:00:00.000Z",
        },
        {
          id: USD_ID,
          slug: "quy-usd",
          type: "give",
          title: "Quỹ USD",
          goal_amount: 10_000,
          ends_at: null,
          status: "closed",
          created_at: "2026-10-15T00:00:00.000Z",
        },
        {
          id: PRELAUNCH_ID,
          slug: "sap-ra-mat",
          type: "give",
          title: "Prelaunch hidden",
          goal_amount: 50_000_000,
          ends_at: null,
          status: "approved",
          created_at: "2026-11-20T00:00:00.000Z",
        },
      ],
    }
  }
  if (call.target === "public_campaigns") {
    return {
      data: [
        {
          id: LIVE_ID,
          type: "give",
          asset: "VND",
          goal_amount: 100_000_000,
          pledged_amount: 0,
          paid_amount: 55_000_000,
          disbursable_amount: 55_000_000,
          disbursed_amount: 20_000_000,
          refunded_amount: 0,
          unexplained_out_amount: 1,
          unexplained_out_count: 1,
          supporters_count: 30,
          other_in_amount: 5_000_000,
          refund_owed_amount: 0,
          backers_count: 0,
          payments_stopped_at: null,
          payments_stopped_note: null,
          own_transfer_amount: 0,
        },
        {
          id: USD_ID,
          type: "give",
          asset: "USD",
          goal_amount: 10_000,
          pledged_amount: 0,
          paid_amount: 2_000,
          disbursable_amount: 2_000,
          disbursed_amount: 0,
          refunded_amount: 0,
          unexplained_out_amount: 0,
          unexplained_out_count: 0,
          supporters_count: 4,
          other_in_amount: 0,
          refund_owed_amount: 0,
          backers_count: 0,
          payments_stopped_at: null,
          payments_stopped_note: null,
          own_transfer_amount: 0,
        },
      ],
    }
  }
  if (call.target === "campaign_impact_reports") return { data: [{ campaign_id: USD_ID }] }
  if (call.target === "rpc:public_campaign_statement_freshness") {
    return {
      data: [{ campaign_id: LIVE_ID, last_statement_at: "2026-12-08T09:00:00.000Z" }],
    }
  }
  return undefined
}

beforeEach(() => {
  state.calls.length = 0
  state.dbAsTokens.length = 0
  state.dbServiceCalls = 0
  state.handler = defaultHandler
})

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
})

describe("GET /u/[handle]/ledger.csv (DOS/Give#441)", () => {
  it("returns DDE-safe UTF-8 BOM CSV with CDN cache headers, zero Set-Cookie, zero PII, and honest VND math", async () => {
    expect(dynamic).toBe("force-dynamic")

    const res = await GET(makeRequest("quy-ban-may"), { params: Promise.resolve({ handle: "quy-ban-may" }) })
    expect(res.status).toBe(200)
    expect(state.dbServiceCalls).toBe(0)
    expect(state.dbAsTokens).toEqual([undefined])

    expect(res.headers.get("content-type")).toBe("text/csv; charset=utf-8")
    expect(res.headers.get("content-disposition")).toMatch(
      /^attachment; filename="give-organizer-ledger-quy-ban-may-\d{4}-\d{2}-\d{2}\.csv"$/
    )
    expect(res.headers.get("cache-control")).toBe("public, s-maxage=300, stale-while-revalidate=600")
    expect(res.headers.get("x-content-type-options")).toBe("nosniff")
    expect(res.headers.get("x-robots-tag")).toBe("noindex, nofollow")
    expect(res.headers.get("x-give-truncated")).toBe("false")
    expect(res.headers.get("set-cookie")).toBeNull()

    const bytes = new Uint8Array(await res.arrayBuffer())
    expect([...bytes.slice(0, 3)]).toEqual([0xef, 0xbb, 0xbf])
    const body = new TextDecoder("utf-8", { ignoreBOM: true }).decode(bytes)
    const lines = body.slice(1).split("\r\n")
    expect(lines).toHaveLength(3)
    expect(lines[0]).toBe(ORGANIZER_LEDGER_CSV_HEADERS.join(","))
    // Formula trigger neutralized; verified_inflow=50M, explained=19999999, unexplained=1, pct=99.
    expect(lines[1]).toContain(`"'=HYPERLINK(""http://evil"",""Xây trường"")"`)
    expect(lines[1]).toContain(",50000000,5000000,55000000,20000000,19999999,1,1,99,")
    // Non-VND row emits blank *_vnd columns (retaining currency-independent count) and has impact report "Có".
    expect(lines[2]).toContain(",USD,,,,,,,,,0,,,,,4,Có,")

    // Zero prelaunch or PII leaks.
    expect(body).not.toContain("Prelaunch hidden")
    expect(body).not.toContain("Bí Mật TNHH")
    expect(body).not.toContain("0909888777")
    expect(body).not.toContain("secret@example.vn")
    expect(body).not.toContain("11111111-1111-4111-8111-111111111111")
  })

  it.each(["Quy-Ban-May", "ab", "bad--slug", "admin", "campaigns", " quy-ban-may "])(
    "returns 404 with no-store without touching DB for invalid, reserved, whitespace, or mixed-case handle '%s'",
    async (badHandle) => {
      const res = await GET(makeRequest(badHandle), { params: Promise.resolve({ handle: badHandle }) })
      expect(res.status).toBe(404)
      expect(res.headers.get("cache-control")).toBe("no-store")
      expect(res.headers.get("x-content-type-options")).toBe("nosniff")
      expect(res.headers.get("x-robots-tag")).toBe("noindex, nofollow")
      expect(state.calls).toHaveLength(0)
    }
  )

  it("returns 404 with no-store for unknown organizer handle", async () => {
    state.handler = () => ({ data: [] })
    const res = await GET(makeRequest("khong-ton-tai"), { params: Promise.resolve({ handle: "khong-ton-tai" }) })
    expect(res.status).toBe(404)
    expect(res.headers.get("cache-control")).toBe("no-store")
  })

  it("sets X-Give-Truncated: true when organizer exceeds the 1,000-campaign cap", async () => {
    state.handler = (call) => {
      if (call.target === "rpc:public_organizer_profile") return defaultHandler(call)
      if (call.target === "rpc:organizer_follower_count_by_handle") return { data: 5 }
      if (call.target === "rpc:list_organizer_public_campaigns") {
        const { p_limit, p_offset } = (op(call, "args")?.[0] ?? {}) as { p_limit: number; p_offset: number }
        if (p_offset === 1000 && p_limit === 1) {
          return {
            data: [
              {
                id: "c-extra",
                slug: "c-extra",
                type: "give",
                title: "Extra",
                goal_amount: 1000,
                ends_at: null,
                status: "live",
                created_at: "2026-11-01T00:00:00.000Z",
              },
            ],
          }
        }
        return {
          data: Array.from({ length: p_limit }, (_, idx) => ({
            id: `c-${p_offset + idx}`,
            slug: `c-${p_offset + idx}`,
            type: "give",
            title: `Campaign ${p_offset + idx}`,
            goal_amount: 1000,
            ends_at: null,
            status: "live",
            created_at: "2026-11-01T00:00:00.000Z",
          })),
        }
      }
      if (call.target === "public_campaigns") {
        const ids = (op(call, "in")?.[1] as string[]) ?? []
        return {
          data: ids.map((id) => ({
            id,
            type: "give",
            asset: "VND",
            goal_amount: 1000,
            pledged_amount: 0,
            paid_amount: 500,
            disbursable_amount: 500,
            disbursed_amount: 0,
            refunded_amount: 0,
            unexplained_out_amount: 0,
            unexplained_out_count: 0,
            supporters_count: 1,
            other_in_amount: 0,
            refund_owed_amount: 0,
            backers_count: 0,
            payments_stopped_at: null,
            payments_stopped_note: null,
            own_transfer_amount: 0,
          })),
        }
      }
      if (call.target === "campaign_impact_reports") return { data: [] }
      if (call.target === "rpc:public_campaign_statement_freshness") return { data: [] }
      return undefined
    }

    const res = await GET(makeRequest("quy-ban-may"), { params: Promise.resolve({ handle: "quy-ban-may" }) })
    expect(res.status).toBe(200)
    expect(res.headers.get("x-give-truncated")).toBe("true")
  })

  it.each([
    "rpc:public_organizer_profile",
    "rpc:list_organizer_public_campaigns",
    "rpc:organizer_follower_count_by_handle",
    "public_campaigns",
    "campaign_impact_reports",
    "rpc:public_campaign_statement_freshness",
  ])("fails closed with 503 and Cache-Control: no-store when %s errors", async (failingTarget) => {
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {})
    state.handler = (call) => {
      if (call.target === failingTarget) return { error: { code: "57014", message: "timeout" } }
      return defaultHandler(call)
    }

    const res = await GET(makeRequest("quy-ban-may"), { params: Promise.resolve({ handle: "quy-ban-may" }) })
    expect(res.status).toBe(503)
    expect(res.headers.get("cache-control")).toBe("no-store")
    expect(res.headers.get("x-content-type-options")).toBe("nosniff")
    expect(res.headers.get("x-robots-tag")).toBe("noindex, nofollow")
    expect(res.headers.get("set-cookie")).toBeNull()
    expect(await res.text()).toBe("")
    expect(errSpy).toHaveBeenCalledTimes(1)
  })

  it("bypasses OIDC session refresh and Set-Cookie in proxy.ts while neutralizing spoofed x-give-embed and matching sibling paths", async () => {
    const fetchMock = vi.fn<typeof fetch>()
    vi.stubGlobal("fetch", fetchMock)
    vi.stubEnv("OIDC_ISSUER", "https://issuer.example/auth/v1")
    vi.stubEnv("OIDC_CLIENT_ID", "give")
    vi.stubEnv("OIDC_CLIENT_SECRET", "secret")

    for (const path of ["/u/quy-ban-may/ledger.csv", "/u/quy-ban-may/ledger.csv/"]) {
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

    expect(unstable_doesMiddlewareMatch({ config, url: "https://give.example/u/quy-ban-may/ledger.csv" })).toBe(false)
    expect(unstable_doesMiddlewareMatch({ config, url: "https://give.example/u/quy-ban-may/ledger.csv/" })).toBe(false)
    expect(unstable_doesMiddlewareMatch({ config, url: "https://give.example/u/quy-ban-may/ledger.csv?v=1" })).toBe(
      false
    )

    expect(unstable_doesMiddlewareMatch({ config, url: "https://give.example/u/quy-ban-may/report" })).toBe(true)
    expect(unstable_doesMiddlewareMatch({ config, url: "https://give.example/u/Quy-Ban-May/ledger.csv" })).toBe(true)
    expect(unstable_doesMiddlewareMatch({ config, url: "https://give.example/u/quy-ban-may/ledger.csv/extra" })).toBe(
      true
    )
    expect(unstable_doesMiddlewareMatch({ config, url: "https://give.example/me/ledger.csv" })).toBe(true)
  })
})
