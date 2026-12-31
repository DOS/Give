import { beforeEach, describe, expect, it, vi } from "vitest"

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
    throw new Error("dbService must never be called from /u/[handle]/dossier.json")
  },
}))

const { dynamic, GET, HEAD } = await import("./route")

const LIVE_ID = "22222222-2222-4222-8222-222222222222"
const USD_ID = "33333333-3333-4333-8333-333333333333"
const PRELAUNCH_ID = "44444444-4444-4444-8444-444444444444"

function makeRequest(handle = "quy-ban-may") {
  return new Request(`https://give.example/u/${handle}/dossier.json`)
}

function defaultHandler(call: Call) {
  if (call.target === "rpc:public_organizer_profile") {
    return {
      data: [
        {
          handle: "quy-ban-may",
          display_name: "Quỹ Bản Mây",
          avatar_url: "https://cdn.dos.me/avatars/ban-may.webp",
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
          title: "Xây trường Bản Mây",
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

describe("GET / HEAD /u/[handle]/dossier.json (DOS/Give#1614)", () => {
  it("returns zero-PII organizer dossier JSON with CDN headers, zero Set-Cookie, anonymous dbAs(), and <=99% cap", async () => {
    expect(dynamic).toBe("force-dynamic")

    const res = await GET(makeRequest("quy-ban-may"), { params: Promise.resolve({ handle: "quy-ban-may" }) })
    expect(res.status).toBe(200)
    expect(state.dbServiceCalls).toBe(0)
    expect(state.dbAsTokens).toEqual([undefined])

    expect(res.headers.get("content-type")).toBe("application/json; charset=utf-8")
    expect(res.headers.get("cache-control")).toBe("public, s-maxage=300, stale-while-revalidate=600")
    expect(res.headers.get("x-content-type-options")).toBe("nosniff")
    expect(res.headers.get("x-robots-tag")).toBe("noindex, nofollow")
    expect(res.headers.get("x-give-truncated")).toBe("false")
    expect(res.headers.get("set-cookie")).toBeNull()

    const bodyText = await res.text()
    expect(bodyText).not.toContain("Prelaunch hidden")
    expect(bodyText).not.toContain("Bí Mật TNHH")
    expect(bodyText).not.toContain("0909888777")
    expect(bodyText).not.toContain("secret@example.vn")
    expect(bodyText).not.toContain("11111111-1111-4111-8111-111111111111")

    const json = JSON.parse(bodyText)
    expect(json).toMatchObject({
      schema_version: "1.0",
      source: "give.public_campaigns",
      currency: "VND",
      truncated: false,
      excluded_non_vnd_campaign_count: 1,
      methodology: {
        zero_custody: true,
        pii_included: false,
      },
      summary: {
        total_verified_inflow_vnd: "50000000",
        total_disbursed_vnd: "20000000",
        total_explained_out_vnd: "19999999",
        total_unexplained_out_vnd: "1",
        total_unexplained_out_count: 1,
        disbursements_explained_percent: 99,
      },
    })
  })

  it("switches Cache-Control to no-store when any campaign has missing totals", async () => {
    state.handler = (call) => {
      if (call.target === "public_campaigns") {
        return { data: [] }
      }
      return defaultHandler(call)
    }

    const res = await GET(makeRequest("quy-ban-may"), { params: Promise.resolve({ handle: "quy-ban-may" }) })
    expect(res.status).toBe(200)
    expect(res.headers.get("cache-control")).toBe("no-store")
    const json = await res.json()
    expect(json.missing_totals_campaign_count).toBe(2)
    expect(json.caveats.has_missing_totals).toBe(true)
  })

  it("supports HEAD with identical headers and empty body", async () => {
    const res = await HEAD(makeRequest("quy-ban-may"), { params: Promise.resolve({ handle: "quy-ban-may" }) })
    expect(res.status).toBe(200)
    expect(res.headers.get("cache-control")).toBe("public, s-maxage=300, stale-while-revalidate=600")
    expect(res.headers.get("x-give-truncated")).toBe("false")
    expect(await res.text()).toBe("")
  })

  it.each(["Quy-Ban-May", "ab", "bad--slug", "admin", "campaigns", " quy-ban-may "])(
    "returns 404 no-store without touching DB for invalid, reserved, whitespace, or mixed-case handle '%s'",
    async (badHandle) => {
      const res = await GET(makeRequest(badHandle), { params: Promise.resolve({ handle: badHandle }) })
      expect(res.status).toBe(404)
      expect(res.headers.get("cache-control")).toBe("no-store")
      expect(res.headers.get("x-content-type-options")).toBe("nosniff")
      expect(res.headers.get("x-robots-tag")).toBe("noindex, nofollow")
      expect(state.calls).toHaveLength(0)
    }
  )

  it("returns 404 no-store for unknown organizer handle", async () => {
    state.handler = () => ({ data: [] })
    const res = await GET(makeRequest("khong-ton-tai"), { params: Promise.resolve({ handle: "khong-ton-tai" }) })
    expect(res.status).toBe(404)
    expect(res.headers.get("cache-control")).toBe("no-store")
  })

  it("sets X-Give-Truncated: true when organizer exceeds 1,000-campaign cap", async () => {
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
        const ids = (op(call, "in")?.[1] ?? []) as string[]
        return {
          data: ids.map((id) => ({
            id,
            type: "give",
            asset: "VND",
            goal_amount: 1000,
            pledged_amount: 0,
            paid_amount: 1000,
            disbursable_amount: 1000,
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
    const json = await res.json()
    expect(json.truncated).toBe(true)
  })

  it("fails closed 503 no-store on RPC error without fabricating 0 totals", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {})
    state.handler = (call) => {
      if (call.target === "rpc:public_organizer_profile") return defaultHandler(call)
      return { data: null, error: { code: "57014", message: "rpc timeout" } }
    }

    const res = await GET(makeRequest("quy-ban-may"), { params: Promise.resolve({ handle: "quy-ban-may" }) })
    expect(res.status).toBe(503)
    expect(res.headers.get("cache-control")).toBe("no-store")
    expect(res.headers.get("x-content-type-options")).toBe("nosniff")
    expect(res.headers.get("x-robots-tag")).toBe("noindex, nofollow")
    expect(await res.json()).toEqual({ error: "organizer_dossier_unavailable" })
    errorSpy.mockRestore()
  })
})
